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
    `INSERT INTO moments (id, user_id, text, image, created_at) VALUES (?, ?, ?, ?, ?)`,
    [id, userId, text, image, new Date().toISOString()],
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
    `SELECT id, user_id, text, image, created_at FROM moments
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
        hoursLeft: hoursLeft(row.created_at),
      });
      out.set(row.user_id, list);
    }
  }
  return out;
}

/** 我自己的动态（含过期倒计时，过期的不返回） */
export async function myMoments(userId, limit = 30) {
  const map = await momentsOf([userId], limit);
  return map.get(userId) || [];
}