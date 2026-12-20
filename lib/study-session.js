// 「一起学」：自由自习状态。参照 Timing 自习室——点开始就进学习状态，想停就停。
//
// 设计取舍：
//   - 不做计时器精度要求，前端每秒走表，服务端只管开始/心跳/结束三个时刻
//   - 一个人同时只有一个进行中的会话
//   - 超过 STALE_HOURS 没有心跳的会话视为已过期（忘了点结束），
//     不让它一直挂着"正在自习"
//   - 搭子只能看到"是否在学 + 学了多久"，看不到在学什么

import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';
import { plain } from './repo.js';

/** 心跳断了多久算过期 */
const STALE_HOURS = 3;

function staleBefore() {
  return new Date(Date.now() - STALE_HOURS * 3600 * 1000).toISOString();
}

/** 进行中的会话（已过期的顺手收掉） */
export async function currentSession(userId) {
  const rows = await all(
    `SELECT id, user_id, started_at, last_ping, tasks_done FROM study_sessions
     WHERE user_id = ? AND ended_at IS NULL AND last_ping > ?
     ORDER BY started_at DESC LIMIT 1`,
    [userId, staleBefore()],
  );
  if (!rows.length) return null;
  const r = plain(rows[0]);
  return {
    id: r.id,
    startedAt: r.started_at,
    minutes: Math.max(0, Math.round((Date.now() - new Date(r.started_at).getTime()) / 60000)),
    tasksDone: Number(r.tasks_done) || 0,
  };
}

/**
 * 开始自习。
 * 已经在学的话直接返回已有的，不重复开一个。
 */
export async function startSession(userId) {
  const existing = await currentSession(userId);
  if (existing) return { session: existing, resumed: true };

  const id = randomUUID();
  const now = new Date().toISOString();
  await run(
    `INSERT INTO study_sessions (id, user_id, started_at, last_ping, tasks_done)
     VALUES (?, ?, ?, ?, 0)`,
    [id, userId, now, now],
  );
  return { session: { id, startedAt: now, minutes: 0, tasksDone: 0 }, resumed: false };
}

/** 心跳：更新最后活跃时间（前端每分钟一次） */
export async function pingSession(userId) {
  const s = await currentSession(userId);
  if (!s) return null;
  await run('UPDATE study_sessions SET last_ping = ? WHERE id = ?', [
    new Date().toISOString(),
    s.id,
  ]);
  return s;
}

/**
 * 结束自习，返回这次的小结。
 *
 * 小于 1 分钟的会话不进历史（多半是误点），但仍然返回一个小结，
 * 前端说一句实话就行——比什么都不弹更让人心里有底。
 */
export async function endSession(userId) {
  const rows = await all(
    `SELECT id, started_at, tasks_done FROM study_sessions
     WHERE user_id = ? AND ended_at IS NULL
     ORDER BY started_at DESC LIMIT 1`,
    [userId],
  );
  if (!rows.length) return null;

  const r = plain(rows[0]);
  const now = new Date().toISOString();
  const minutes = Math.max(0, Math.round((Date.now() - new Date(r.started_at).getTime()) / 60000));

  if (minutes < 1) {
    // 太短，删掉不进历史，但告诉前端"这次没满一分钟"
    await run('DELETE FROM study_sessions WHERE id = ?', [r.id]);
    return { minutes: 0, tasksDone: 0, tooShort: true };
  }

  await run('UPDATE study_sessions SET ended_at = ?, last_ping = ? WHERE id = ?', [
    now,
    now,
    r.id,
  ]);

  return { minutes, tasksDone: Number(r.tasks_done) || 0, tooShort: false };
}

/**
 * 给一组人算"在不在学"。给搭子列表用。
 * @returns {Map<userId, {minutes:number} | null>}
 */
export async function studyStates(userIds) {
  const out = new Map();
  if (!userIds || !userIds.length) return out;

  const placeholders = userIds.map(() => '?').join(',');
  const rows = await all(
    `SELECT user_id, started_at FROM study_sessions
     WHERE user_id IN (${placeholders}) AND ended_at IS NULL AND last_ping > ?`,
    [...userIds, staleBefore()],
  );

  for (const r of rows) {
    out.set(r.user_id, {
      minutes: Math.max(0, Math.round((Date.now() - new Date(r.started_at).getTime()) / 60000)),
    });
  }
  return out;
}

/** 今天一共自习了多久（用于小结里的"今天累计"） */
export async function todayStudyMinutes(userId) {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  const rows = await all(
    `SELECT started_at, ended_at FROM study_sessions
     WHERE user_id = ? AND started_at >= ? AND ended_at IS NOT NULL`,
    [userId, dayStart.toISOString()],
  );

  let total = 0;
  for (const r of rows) {
    const ms = new Date(r.ended_at).getTime() - new Date(r.started_at).getTime();
    if (ms > 0) total += ms / 60000;
  }
  return Math.round(total);
}