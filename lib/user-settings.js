// 用户设置（一个用户一行，存 user_settings 表）
//
// 表结构：user_id / show_task / daily_budget / kv(JSON) / updated_at
//
// 两套存储：
//   - 结构化的两个字段（show_task、daily_budget）留在列里，兼容旧代码
//   - 其余全部走 kv JSON（pet_memory、pet_quiet、pet_said_*、学习偏好、外观、隐私…）
//
// 需要「一个用户多个键值」的地方，**不要**去写 WHERE key = ...，
// 这张表没有 key 列。统一用这里的 getKV / setKV / getKVAll。

import { all, run } from './db.js';

/** 默认值：所有设置项在这里集中定义，读不到就用默认 */
export const DEFAULT_SETTINGS = {
  // 卷卷
  pet_memory: true,          // AI 记忆开关
  pet_quiet_start: 23,       // 免打扰开始（小时，0-23）
  pet_quiet_end: 7,          // 免打扰结束（支持跨零点）
  pet_proactive: true,       // 主动提醒开关
  pet_float: true,           // 悬浮显示开关
  // 学习偏好
  daily_budget: 3,           // 每日学习目标（小时）——镜像到 daily_budget 列
  remind_time: '09:00',      // 学习提醒时间 HH:MM
  focus_minutes: 25,         // 专注时长
  break_minutes: 5,          // 休息时长
  // 外观：只保留浅色 / 深色，不再跟随系统
  theme: 'light',            // light | dark
  // 隐私
  show_task: false,          // 搭子能否看到「刚完成的任务」——镜像到 show_task 列
  show_status: true,         // 搭子能否看到学习状态（是否在学）
  show_hours: true,          // 搭子能否看到学习时长
  // 账户
  nickname: '',
};

/** 还没写过的用户：返回 null */
async function rawKV(userId) {
  const rows = await all('SELECT kv FROM user_settings WHERE user_id = ?', [userId]).catch(() => []);
  if (!rows.length) return null;
  try {
    const v = JSON.parse(rows[0].kv || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

/** 读整份 kv（不存在给空对象） */
export async function getKVAll(userId) {
  return (await rawKV(userId)) || {};
}

/** 读单个键（带默认值） */
export async function getKV(userId, key) {
  const all = await getKVAll(userId);
  if (key in all) return all[key];
  return DEFAULT_SETTINGS[key];
}

/** 写单个键（值可以是任意 JSON 可序列化类型） */
export async function setKV(userId, key, value) {
  await setKVMany(userId, { [key]: value });
  return value;
}

/** 一次写多个键（同一个事务式 UPDATE，避免多次写） */
export async function setKVMany(userId, patch) {
  if (!patch || Object.keys(patch).length === 0) return;
  const cur = await getKVAll(userId);
  const next = { ...cur, ...patch };
  const now = new Date().toISOString();

  // 已有的行：只更新 kv
  const exists = await all('SELECT 1 AS x FROM user_settings WHERE user_id = ?', [userId]).catch(() => []);
  if (exists.length) {
    await run('UPDATE user_settings SET kv = ?, updated_at = ? WHERE user_id = ?', [
      JSON.stringify(next),
      now,
      userId,
    ]);
  } else {
    await run(
      `INSERT INTO user_settings (user_id, kv, updated_at) VALUES (?, ?, ?)`,
      [userId, JSON.stringify(next), now],
    );
  }
}

/** 删一个键（回退到默认） */
export async function deleteKV(userId, key) {
  const cur = await getKVAll(userId);
  if (!(key in cur)) return;
  delete cur[key];
  const now = new Date().toISOString();
  await run('UPDATE user_settings SET kv = ?, updated_at = ? WHERE user_id = ?', [
    JSON.stringify(cur),
    now,
    userId,
  ]);
}

/** 设置项白名单：只有这些键允许从接口写入（防止任意 JSON 注入） */
export const WRITABLE_KEYS = [
  'pet_memory',
  'pet_quiet_start',
  'pet_quiet_end',
  'pet_proactive',
  'pet_float',
  'daily_budget',
  'remind_time',
  'focus_minutes',
  'break_minutes',
  'theme',
  'show_task',
  'show_status',
  'show_hours',
];

/**
 * 校验并归一化一个设置项的值。返回 {ok, value} 或 {ok:false, error}。
 */
export function normalizeSetting(key, value) {
  switch (key) {
    case 'theme': {
      const v = String(value);
      // 兼容旧客户端：system 统一落到浅色
      if (v === 'system') return { ok: true, value: 'light' };
      if (!['light', 'dark'].includes(v)) return { ok: false, error: '主题只能是 light / dark' };
      return { ok: true, value: v };
    }
    case 'remind_time': {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(value));
      if (!m) return { ok: false, error: '提醒时间格式是 HH:MM' };
      const h = Number(m[1]); const mi = Number(m[2]);
      if (h < 0 || h > 23 || mi < 0 || mi > 59) return { ok: false, error: '提醒时间超出范围' };
      return { ok: true, value: `${String(h).padStart(2, '0')}:${m[2]}` };
    }
    case 'daily_budget': {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0.5 || n > 16) return { ok: false, error: '每日目标要在 0.5–16 小时之间' };
      return { ok: true, value: Math.round(n * 10) / 10 };
    }
    case 'pet_quiet_start':
    case 'pet_quiet_end': {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n) || n < 0 || n > 23) return { ok: false, error: '小时要在 0–23 之间' };
      return { ok: true, value: n };
    }
    case 'focus_minutes': {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n) || n < 5 || n > 180) return { ok: false, error: '专注时长要在 5–180 分钟之间' };
      return { ok: true, value: n };
    }
    case 'break_minutes': {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n) || n < 1 || n > 60) return { ok: false, error: '休息时长要在 1–60 分钟之间' };
      return { ok: true, value: n };
    }
    case 'pet_memory':
    case 'pet_proactive':
    case 'pet_float':
    case 'show_task':
    case 'show_status':
    case 'show_hours':
      return { ok: true, value: value === true || value === 1 || value === '1' || value === 'true' };
    default:
      return { ok: false, error: `未知设置项：${key}` };
  }
}

/**
 * 读一份完整设置（含默认值）+ 两个镜像列的现值。给 GET /api/settings 用。
 */
export async function getSettings(userId) {
  const kv = await getKVAll(userId);
  const out = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (k in kv) out[k] = kv[k];
  }
  // 镜像字段：列里的值优先（别的入口可能改过）
  const row = await all(
    'SELECT COALESCE(show_task, 0) AS show_task, COALESCE(daily_budget, 3) AS daily_budget FROM user_settings WHERE user_id = ?',
    [userId],
  ).catch(() => []);
  if (row.length) {
    out.show_task = Number(row[0].show_task) === 1;
    const b = Number(row[0].daily_budget);
    if (Number.isFinite(b) && b > 0) out.daily_budget = b;
  }
  // 旧的 system 设置统一归一成浅色
  if (out.theme !== 'dark') out.theme = 'light';
  return out;
}
