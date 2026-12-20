// 学习动态：像抖音"日常"，发文字或图片，7 天后自动看不到。
//
// 设计取舍：
//   - 过期不删数据，查询时按 created_at 过滤。改周期只要改 MOMENT_TTL_DAYS。
//   - 图片存 base64（和头像一致的做法），限制比头像严，因为动态图片会更多。
//   - 只能看自己和搭子的动态，别人的一律查不到。

import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';
import { plain } from './repo.js';

/** 动态存活天数 */
export const MOMENT_TTL_DAYS = 7;

const MAX_TEXT = 200;
const MAX_IMAGE_BYTES = 600_000; // base64 后约 450KB 原图

function cutoffISO() {
  const d = new Date(Date.now() - MOMENT_TTL_DAYS * 24 * 3600 * 1000);
  return d.toISOString();
}

/** 还有多久过期（小时），用来显示"还剩 X 小时" */
export function hoursLeft(createdAt) {
  const expiresAt = new Date(createdAt).getTime() + MOMENT_TTL_DAYS * 24 * 3600 * 1000;
  const left = expiresAt - Date.now();
  return left > 0 ? Math.round((left / 3600_000) * 10) / 10 : 0;
}

/**
 * 发一条动态。
 *
 * @param {string} userId
 * @param {{text?: string, image?: string}} input
 */
export async function createMoment(userId, input) {
  const text = String(input?.text || '').trim().slice(0, MAX_TEXT);
  const image = typeof input?.image === 'string' ? input.image : '';
  // 底纸只对纯文字有意义；有图时清空
  const bg = image ? '' : String(input?.bg || 'dot-pink').slice(0, 20);

  if (!text && !image) throw new Error('写点什么，或者放张图');

  if (image) {
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(image)) {
      throw new Error('图片格式不对，只支持 jpg / png / webp');
    }
    if (image.length > MAX_IMAGE_BYTES) {
      throw new Error('图片太大了，换一张小点的');
    }
  }

  const id = randomUUID();
  await run(
    `INSERT INTO moments (id, user_id, text, image, created_at, bg) VALUES (?, ?, ?, ?, ?, ?)`,
    [id, userId, text, image, new Date().toISOString(), bg],
  );
  return id;
}

/** 删自己的动态 */
export async function deleteMoment(userId, id) {
  await run('DELETE FROM moments WHERE id = ? AND user_id = ?', [id, userId]);
}

/**
 * 取一批人的动态（只返回还没过期的）。
 *
 * @param {string[]} userIds
 * @param {number} limit 每人最多取几条
 */
export async function momentsOf(userIds, limit = 20) {
  if (!userIds.length) return new Map();

  const placeholders = userIds.map(() => '?').join(',');
  const rows = await all(
    `SELECT id, user_id, text, image, created_at, bg FROM moments
     WHERE user_id IN (${placeholders}) AND created_at > ?
     ORDER BY created_at DESC`,
    [...userIds, cutoffISO()],
  );

  const out = new Map();
  for (const r of rows) {
    const row = plain(r);
    const list = out.get(row.user_id) || [];
    if (list.length < limit) {
      list.push({
        id: row.id,
        text: row.text,
        image: row.image,
        createdAt: row.created_at,
        bg: row.bg || 'dot-pink',
        hoursLeft: hoursLeft(row.created_at),
      });
      out.set(row.user_id, list);
    }
  }

  // 一次性把观看人数与最近观看者带上，界面不用再发请求
  const ids = [...out.values()].flat().map((m) => m.id);
  if (ids.length) {
    const counts = await viewCounts(ids);
    for (const list of out.values()) {
      for (const m of list) {
        m.views = counts.get(m.id) || 0;
        m.viewers = m.views > 0 ? await viewersOf(m.id, 3) : [];
      }
    }
  }

  return out;
}

/** 我自己的动态（含过期倒计时，过期的不返回） */
export async function myMoments(userId, limit = 30) {
  const map = await momentsOf([userId], limit);
  return map.get(userId) || [];
}

/* ---------------- 观看记录 ---------------- */

/**
 * 记一次观看。
 *
 * 同一个人看多次只记一次（主键去重），所以"X 人看过"是人数不是次数。
 * 自己看自己的不算。
 */
export async function markSeen(momentIds, viewerId) {
  const ids = (Array.isArray(momentIds) ? momentIds : [momentIds]).filter(Boolean);
  if (!ids.length) return 0;

  let n = 0;
  for (const id of ids) {
    // 只给还没过期的动态记
    const own = await all(
      'SELECT user_id FROM moments WHERE id = ? AND created_at > ?',
      [id, cutoffISO()],
    );
    if (!own.length) continue;
    const owner = own[0].user_id;
    if (owner === viewerId) continue; // 自己看自己不算

    await run(
      `INSERT INTO moment_views (moment_id, viewer_id, viewed_at) VALUES (?, ?, ?)
       ON CONFLICT(moment_id, viewer_id) DO UPDATE SET viewed_at = excluded.viewed_at`,
      [id, viewerId, new Date().toISOString()],
    );
    n += 1;
  }
  return n;
}

/** 取若干条动态的观看人数，返回 Map<momentId, count> */
export async function viewCounts(momentIds) {
  const ids = (momentIds || []).filter(Boolean);
  const out = new Map();
  if (!ids.length) return out;

  const placeholders = ids.map(() => '?').join(',');
  const rows = await all(
    `SELECT moment_id, count(*) AS n FROM moment_views
     WHERE moment_id IN (${placeholders}) GROUP BY moment_id`,
    ids,
  );
  for (const r of rows) out.set(r.moment_id, Number(r.n));
  return out;
}

/** 看过某条动态的人（头像用），最多取 4 个 */
export async function viewersOf(momentId, limit = 4) {
  const rows = await all(
    `SELECT u.id, u.nickname, u.avatar
     FROM moment_views v JOIN users u ON u.id = v.viewer_id
     WHERE v.moment_id = ?
     ORDER BY v.viewed_at DESC LIMIT ?`,
    [momentId, limit],
  );
  return rows.map((r) => ({ id: r.id, nickname: r.nickname || '', avatar: r.avatar || '' }));
}