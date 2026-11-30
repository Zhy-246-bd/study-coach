// 搭子之间的一对一留言
import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';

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
    'INSERT INTO buddy_messages (id, from_id, to_id, text, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, fromId, toId, clean, new Date().toISOString()],
  );
  return id;
}

export async function listBuddyMessages(a, b, limit = 60) {
  if (!(await isBuddy(a, b))) throw new Error('你们还不是搭子');
  const rows = await all(
    `SELECT id, from_id, to_id, text, created_at FROM buddy_messages
     WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)
     ORDER BY created_at DESC LIMIT ?`,
    [a, b, b, a, limit],
  );
  return rows.map((r) => ({ ...r })).reverse();
}
