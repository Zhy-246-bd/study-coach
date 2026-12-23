// 卷卷的记忆。
//
// 分三类：
//   1. 对话历史（多轮上下文）
//   2. 学习偏好（常用时段、每天能学多久、爱怎么学）
//   3. 观察结论（薄弱点、拖沓的模式）
//
// 全部按 user_id 隔离。用户可以查看、逐条清除、整体关闭。

import { all, run } from './db.js';

/** 取第一行（没有就 null）。db.js 只导出 all/run，这里包一层。 */
async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || null;
}
import { randomUUID } from 'node:crypto';

/** 记忆条目上限，防止无限增长 */
const MAX_MEMORIES = 60;
/** 对话历史保留条数 */
const MAX_CHAT = 40;

export const MEMORY_KINDS = ['preference', 'weak', 'pattern', 'goal'];

/* ---------------- 开关 ---------------- */

/** 用户是否开启了记忆（默认开） */
export async function memoryEnabled(userId) {
  const row = await get(
    `SELECT value FROM user_settings WHERE user_id = ? AND key = 'pet_memory'`,
    [userId],
  ).catch(() => null);
  // 没有记录 = 默认开启
  return !row || row.value !== '0';
}

export async function setMemoryEnabled(userId, on) {
  const existing = await get(
    `SELECT key FROM user_settings WHERE user_id = ? AND key = 'pet_memory'`,
    [userId],
  ).catch(() => null);

  if (existing) {
    await run(
      `UPDATE user_settings SET value = ? WHERE user_id = ? AND key = 'pet_memory'`,
      [on ? '1' : '0', userId],
    );
  } else {
    await run(
      `INSERT INTO user_settings (user_id, key, value) VALUES (?, 'pet_memory', ?)`,
      [userId, on ? '1' : '0'],
    );
  }
}

/* ---------------- 记忆条目 ---------------- */

/**
 * 写一条记忆。
 *
 * 同样的 kind + text 只留一条（更新时间）；
 * 超过上限时删最旧的。
 */
export async function remember(userId, kind, text, opts = {}) {
  if (!(await memoryEnabled(userId))) return null;
  if (!MEMORY_KINDS.includes(kind)) return null;

  const t = String(text || '').trim().slice(0, 200);
  if (!t) return null;

  // 已经有同样的就不再重复写
  const dup = await get(
    `SELECT id FROM pet_memories WHERE user_id = ? AND kind = ? AND text = ?`,
    [userId, kind, t],
  ).catch(() => null);

  const now = new Date().toISOString();
  if (dup) {
    await run('UPDATE pet_memories SET updated_at = ?, weight = weight + 1 WHERE id = ?', [
      now,
      dup.id,
    ]);
    return dup.id;
  }

  const id = randomUUID();
  await run(
    `INSERT INTO pet_memories (id, user_id, kind, text, weight, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)`,
    [id, userId, kind, t, now, now],
  );

  // 超限就删最久没更新的
  const count = await get(
    'SELECT COUNT(*) AS n FROM pet_memories WHERE user_id = ?',
    [userId],
  ).catch(() => ({ n: 0 }));
  if ((count?.n || 0) > MAX_MEMORIES) {
    await run(
      `DELETE FROM pet_memories WHERE id IN (
         SELECT id FROM pet_memories WHERE user_id = ?
         ORDER BY updated_at ASC LIMIT ?
       )`,
      [userId, (count?.n || 0) - MAX_MEMORIES],
    );
  }

  return id;
}

/** 列出全部记忆（按权重和新鲜度排序） */
export async function listMemories(userId) {
  return all(
    `SELECT id, kind, text, weight, created_at, updated_at
     FROM pet_memories WHERE user_id = ?
     ORDER BY weight DESC, updated_at DESC`,
    [userId],
  ).catch(() => []);
}

/** 删一条 */
export async function forget(userId, id) {
  await run('DELETE FROM pet_memories WHERE id = ? AND user_id = ?', [id, userId]);
}

/** 全清 */
export async function forgetAll(userId) {
  await run('DELETE FROM pet_memories WHERE user_id = ?', [userId]);
  await run('DELETE FROM pet_chat WHERE user_id = ?', [userId]);
}

/** 拼成给模型看的一段文字 */
export async function memoryBrief(userId) {
  if (!(await memoryEnabled(userId))) return '';
  const rows = await listMemories(userId);
  if (rows.length === 0) return '';

  const label = { preference: '偏好', weak: '薄弱', pattern: '习惯', goal: '目标' };
  return rows
    .slice(0, 12)
    .map((r) => `- [${label[r.kind] || r.kind}] ${r.text}`)
    .join('\n');
}

/**
 * 从快照里自动提炼一些记忆。
 *
 * 只在数据足够时提炼，避免把噪音记成"规律"。
 */
export async function learnFromSensing(userId, sensing) {
  if (!(await memoryEnabled(userId))) return;
  if (!sensing?.ready) return;

  // 常用时段
  const top = (sensing.activeHours || [])[0];
  if (top && top.share >= 40) {
    await remember(userId, 'preference', `通常 ${top.hour}:00 前后学习`);
  }

  // 薄弱点（来自计划设置）
  for (const p of sensing.plans) {
    for (const w of (p.weakPoints || []).slice(0, 3)) {
      await remember(userId, 'weak', w);
    }
  }

  // 完成率的长期规律
  if (sensing.recent.due >= 14) {
    if (sensing.recent.rate < 40) {
      await remember(userId, 'pattern', '最近完成率偏低，任务排得偏满');
    } else if (sensing.recent.rate >= 80) {
      await remember(userId, 'pattern', '最近完成率不错，任务量合适');
    }
  }

  // 每天实际能学多久（用真实的每日计划时长估算）
  const perDay = sensing.plans
    .filter((p) => p.totalDays > 0)
    .map((p) => p.plannedHours / p.totalDays);
  if (perDay.length > 0) {
    const avg = perDay.reduce((s, v) => s + v, 0) / perDay.length;
    if (avg > 0) {
      await remember(userId, 'preference', `每天排大约 ${round1(avg)} 小时比较合适`);
    }
  }
}

/* ---------------- 对话历史 ---------------- */

export async function pushChat(userId, role, text, extra = {}) {
  const id = randomUUID();
  await run(
    `INSERT INTO pet_chat (id, user_id, role, text, extra, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, userId, role, String(text).slice(0, 4000), JSON.stringify(extra), new Date().toISOString()],
  );

  // 只留最近 N 条
  const count = await get('SELECT COUNT(*) AS n FROM pet_chat WHERE user_id = ?', [userId])
    .catch(() => ({ n: 0 }));
  if ((count?.n || 0) > MAX_CHAT) {
    await run(
      `DELETE FROM pet_chat WHERE id IN (
         SELECT id FROM pet_chat WHERE user_id = ? ORDER BY created_at ASC LIMIT ?
       )`,
      [userId, (count?.n || 0) - MAX_CHAT],
    );
  }
  return id;
}

export async function recentChat(userId, limit = 10) {
  const rows = await all(
    `SELECT role, text, extra, created_at FROM pet_chat
     WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit],
  ).catch(() => []);

  return rows.reverse().map((r) => ({
    role: r.role,
    text: r.text,
    extra: safeJSON(r.extra),
    at: r.created_at,
  }));
}

/* ---------------- 建议节流 ---------------- */

/** 记一条"这个建议说过了" */
export async function markSaid(userId, kind) {
  const key = `pet_said_${kind}`;
  const now = new Date().toISOString();
  const existing = await get(
    'SELECT key FROM user_settings WHERE user_id = ? AND key = ?',
    [userId, key],
  ).catch(() => null);

  if (existing) {
    await run('UPDATE user_settings SET value = ? WHERE user_id = ? AND key = ?', [
      now,
      userId,
      key,
    ]);
  } else {
    await run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [
      userId,
      key,
      now,
    ]);
  }
}

/** 读各类型上次说话的时刻 */export async function lastSaidMap(userId) {
  const rows = await all(
    `SELECT key, value FROM user_settings WHERE user_id = ? AND key LIKE 'pet_said_%'`,
    [userId],
  ).catch(() => []);

  const out = {};
  for (const r of rows) out[r.key.replace('pet_said_', '')] = r.value;
  return out;
}

/* ---------------- 免打扰 ---------------- */

/** 读免打扰设置；没设过用默认 */
export async function getQuiet(userId) {
  const row = await get(
    `SELECT value FROM user_settings WHERE user_id = ? AND key = 'pet_quiet'`,
    [userId],
  ).catch(() => null);

  if (!row) return { start: 23, end: 7 };
  const [s, e] = String(row.value).split('-').map(Number);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return { start: 23, end: 7 };
  return { start: s, end: e };
}

export async function setQuiet(userId, start, end) {
  const v = `${Number(start)}-${Number(end)}`;
  const existing = await get(
    `SELECT key FROM user_settings WHERE user_id = ? AND key = 'pet_quiet'`,
    [userId],
  ).catch(() => null);

  if (existing) {
    await run(`UPDATE user_settings SET value = ? WHERE user_id = ? AND key = 'pet_quiet'`, [
      v,
      userId,
    ]);
  } else {
    await run(`INSERT INTO user_settings (user_id, key, value) VALUES (?, 'pet_quiet', ?)`, [
      userId,
      v,
    ]);
  }
}

function safeJSON(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}