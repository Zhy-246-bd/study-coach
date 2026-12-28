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

  const marks = others.map(() => '?').join(',');

  // 之前每个搭子串行查 3 次（最后消息 / 已读 / 未读），搭子多了很慢。
  // 现在两条聚合查询并行搞定。
  const [lastRows, unreadRows] = await Promise.all([
    all(
      `SELECT other, text, created_at, from_id FROM (
         SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other,
                text, created_at, from_id,
                ROW_NUMBER() OVER (
                  PARTITION BY CASE WHEN from_id = ? THEN to_id ELSE from_id END
                  ORDER BY created_at DESC
                ) AS rn
         FROM buddy_messages
         WHERE (from_id = ? AND to_id IN (${marks}))
            OR (to_id = ? AND from_id IN (${marks}))
       ) WHERE rn = 1`,
      [userId, userId, userId, ...others, userId, ...others],
    ).catch(() => []),
    all(
      `SELECT m.from_id AS other, COUNT(*) AS n
       FROM buddy_messages m
       LEFT JOIN buddy_reads r ON r.user_id = ? AND r.other_id = m.from_id
       WHERE m.to_id = ? AND m.from_id IN (${marks})
         AND m.created_at > COALESCE(r.last_read_at, '1970-01-01T00:00:00.000Z')
       GROUP BY m.from_id`,
      [userId, userId, ...others],
    ).catch(() => []),
  ]);

  const lastBy = new Map(lastRows.map((r) => [r.other, r]));
  const unreadBy = new Map(unreadRows.map((r) => [r.other, Number(r.n) || 0]));

  for (const other of others) {
    const last = lastBy.get(other);
    out.set(other, {
      lastText: last?.text || '',
      lastAt: last?.created_at || '',
      lastFromMe: !!last && last.from_id === userId,
      unread: unreadBy.get(other) || 0,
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
