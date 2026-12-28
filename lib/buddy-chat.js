// 搭子之间的一对一留言
import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';
import { setKV } from './user-settings.js';

/** 合法消息类型：普通留言、拍一拍、点赞 */
export const MESSAGE_KINDS = ['text', 'poke', 'like'];

async function isBuddy(a, b) {
  const rows = await all(
    `SELECT 1 AS x FROM buddies
     WHERE status = 'accepted'
       AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`,
    [a, b, b, a],
  );
  return rows.length > 0;
}

export async function sendBuddyMessage(fromId, toId, text) {
  const clean = String(text || '').trim().slice(0, 200);
  if (!clean) throw new Error('说点什么吧');
  if (!(await isBuddy(fromId, toId))) throw new Error('你们还不是搭子');

  const id = randomUUID();
  await run(
    `INSERT INTO buddy_messages (id, from_id, to_id, text, created_at, kind)
     VALUES (?, ?, ?, ?, ?, 'text')`,
    [id, fromId, toId, clean, new Date().toISOString()],
  );
  return id;
}

/**
 * 发一条互动消息（拍一拍 / 点赞）。
 *
 * 和普通留言存在同一张表里，所以对方在聊天里能看到，
 * 会话列表的"最后一条"也会变成它——和微信拍一拍的体验一致。
 *
 * 防刷屏：
 *   - 拍一拍：同一对搭子每天最多 3 次
 *   - 点赞：同一对搭子每天最多 1 次
 */
export async function sendNudge(fromId, toId, kind) {
  if (!MESSAGE_KINDS.includes(kind) || kind === 'text') {
    throw new Error('不支持的互动类型');
  }
  if (!(await isBuddy(fromId, toId))) throw new Error('你们还不是搭子');

  const today = new Date().toISOString().slice(0, 10);
  const limit = kind === 'poke' ? 3 : 1;

  const used = await all(
    `SELECT count(*) AS n FROM buddy_messages
     WHERE from_id = ? AND to_id = ? AND kind = ? AND substr(created_at, 1, 10) = ?`,
    [fromId, toId, kind, today],
  );
  const count = Number(used[0]?.n || 0);
  if (count >= limit) {
    throw new Error(
      kind === 'poke'
        ? `今天已经拍过 ${limit} 次了，明天再来`
        : '今天已经点过赞了',
    );
  }

  const id = randomUUID();
  await run(
    `INSERT INTO buddy_messages (id, from_id, to_id, text, created_at, kind)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, fromId, toId, kind === 'poke' ? '拍了拍你' : '给你点了个赞', new Date().toISOString(), kind],
  );
  return { id, remaining: limit - count - 1 };
}

export async function listBuddyMessages(a, b, limit = 60) {
  if (!(await isBuddy(a, b))) throw new Error('你们还不是搭子');
  const rows = await all(
    `SELECT id, from_id, to_id, text, created_at, kind FROM buddy_messages
     WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)
     ORDER BY created_at DESC LIMIT ?`,
    [a, b, b, a, limit],
  );
  return rows.map((r) => ({ ...r, kind: r.kind || 'text' })).reverse();
}

/* ---------------- 用户设置 ---------------- */

/** 是否允许搭子看见"刚完成的任务"。默认关，要用户自己开。 */
export async function getShowTask(userId) {
  const rows = await all('SELECT show_task FROM user_settings WHERE user_id = ?', [userId]);
  return rows.length ? Number(rows[0].show_task) === 1 : false;
}

export async function setShowTask(userId, on) {
  await run(
    `INSERT INTO user_settings (user_id, show_task, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET show_task = excluded.show_task,
                                        updated_at = excluded.updated_at`,
    [userId, on ? 1 : 0, new Date().toISOString()],
  );
  // 同步一份到 kv，保证 /api/settings 与隐私开关读到的值一致
  await setKV(userId, 'show_task', on === true);
}