// 搭子会话列表：最近一条消息 + 未读数
import { all, run } from './db.js';

export async function markRead(userId, otherId) {
  await run(
    `INSERT INTO buddy_reads (user_id, other_id, last_read_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, other_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
    [userId, otherId, new Date().toISOString()],
  );
}

export async function conversationMeta(userId, others) {
  const out = new Map();
  if (!others.length) return out;

  for (const other of others) {
    const lastRows = await all(
      `SELECT text, created_at, from_id FROM buddy_messages
       WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)
       ORDER BY created_at DESC LIMIT 1`,
      [userId, other, other, userId],
    );

    const readRows = await all(
      'SELECT last_read_at FROM buddy_reads WHERE user_id = ? AND other_id = ?',
      [userId, other],
    );
    const lastRead = readRows.length ? readRows[0].last_read_at : '';

    const unreadRows = await all(
      `SELECT count(*) AS n FROM buddy_messages
       WHERE from_id = ? AND to_id = ? AND created_at > ?`,
      [other, userId, lastRead || '1970-01-01T00:00:00.000Z'],
    );

    out.set(other, {
      lastText: lastRows.length ? lastRows[0].text : '',
      lastAt: lastRows.length ? lastRows[0].created_at : '',
      lastFromMe: lastRows.length ? lastRows[0].from_id === userId : false,
      unread: unreadRows[0]?.n || 0,
    });
  }

  return out;
}

// 全部会话的总未读数（给 tab 红点用）
export async function totalUnread(userId) {
  const rows = await all(
    `SELECT COUNT(*) AS n FROM buddy_messages m
     JOIN buddies b ON b.status = 'accepted'
       AND ((b.requester_id = ? AND b.addressee_id = m.from_id) OR (b.addressee_id = ? AND b.requester_id = m.from_id))
     LEFT JOIN buddy_reads r ON r.user_id = ? AND r.other_id = m.from_id
     WHERE m.to_id = ? AND m.created_at > COALESCE(r.last_read_at, '1970-01-01T00:00:00.000Z')`,
    [userId, userId, userId, userId],
  );
  return rows[0]?.n || 0;
}
