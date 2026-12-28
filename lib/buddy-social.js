// 搭子模块扩展：搭子码、邀请、共同自习、会话未读、学习动态聚合。
//
// 和 buddies.js 配合：buddies.js 处理关系 CRUD，这里处理
//   - 搭子码 / 我的搭子码
//   - 邀请的完整状态（收到 / 发出 / 撤回）
//   - 共同自习邀请（co-study）
//   - 搭子首页需要的聚合数据（未读、待处理、正在学优先）
//   - 搭子的公开学习记录（受隐私设置约束）

import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';
import { plain } from './repo.js';
import { listBuddies } from './buddies.js';
import { conversationMeta } from './buddy-inbox.js';
import { studyStates } from './study-session.js';
import { buddyStatuses } from './buddy-status.js';
import { getKVAll } from './user-settings.js';

/** 我的搭子码（6 位学习号） */
export async function myBuddyCode(userId) {
  const rows = await all('SELECT code FROM users WHERE id = ?', [userId]);
  return rows.length ? String(rows[0].code || '') : '';
}

/** 按搭子码查人（只给公开信息） */
export async function findByBuddyCode(code) {
  const clean = String(code || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(clean)) throw new Error('搭子码是 6 位数字');
  const rows = await all(
    'SELECT id, nickname, username, avatar, code, phone FROM users WHERE code = ?',
    [clean],
  );
  if (!rows.length) throw new Error('没有找到这个搭子码');
  const r = plain(rows[0]);
  return {
    userId: r.id,
    code: r.code,
    name: r.nickname || r.username,
    avatar: r.avatar || '',
  };
}

/* ---------------- 邀请：发出 / 收到 / 撤回 ---------------- */

export async function incomingInvites(userId) {
  const rows = await all(
    `SELECT b.id, b.created_at, u.id AS user_id, u.nickname, u.username, u.avatar, u.code
     FROM buddies b JOIN users u ON u.id = b.requester_id
     WHERE b.addressee_id = ? AND b.status = 'pending'
     ORDER BY b.created_at DESC`,
    [userId],
  );
  return rows.map((r) => {
    const x = plain(r);
    return {
      id: x.id,
      userId: x.user_id,
      name: x.nickname || x.username,
      avatar: x.avatar || '',
      code: x.code || '',
      at: x.created_at,
      dir: 'in',
    };
  });
}

export async function outgoingInvites(userId) {
  const rows = await all(
    `SELECT b.id, b.created_at, u.id AS user_id, u.nickname, u.username, u.avatar, u.code
     FROM buddies b JOIN users u ON u.id = b.addressee_id
     WHERE b.requester_id = ? AND b.status = 'pending'
     ORDER BY b.created_at DESC`,
    [userId],
  );
  return rows.map((r) => {
    const x = plain(r);
    return {
      id: x.id,
      userId: x.user_id,
      name: x.nickname || x.username,
      avatar: x.avatar || '',
      code: x.code || '',
      at: x.created_at,
      dir: 'out',
    };
  });
}

/**
 * 撤回自己发出的邀请（只有发起人能撤）。
 * 说明：rejectBuddy 也允许发起人调用，这里单独做一个语义清晰的方法。
 */
export async function cancelInvite(userId, id) {
  const rows = await all('SELECT * FROM buddies WHERE id = ?', [id]);
  if (!rows.length) throw new Error('邀请不存在');
  const row = plain(rows[0]);
  if (row.status !== 'pending') throw new Error('这份邀请已经处理过了');
  if (row.requester_id !== userId) throw new Error('只能撤回自己发出的邀请');
  await run('DELETE FROM buddies WHERE id = ?', [id]);
}

/* ---------------- 共同自习 ---------------- */

/**
 * 邀请搭子一起自习。
 * 用一个轻量的「共同自习邀请」记录存在 buddy_invites 表：
 *   kind = 'study'，status = pending / accepted / declined / ended
 * 对方接受后双方开始一个 co-study 状态，搭子首页会显示。
 */
export async function inviteCoStudy(userId, buddyUserId, opts = {}) {
  const buddy = await areBuddies(userId, buddyUserId);
  if (!buddy) throw new Error('你们还不是搭子');

  const existing = await all(
    `SELECT * FROM buddy_study_invites
     WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
       AND status = 'pending' LIMIT 1`,
    [userId, buddyUserId, buddyUserId, userId],
  );
  if (existing.length) throw new Error('已经发过共同自习邀请，等对方回应');

  const id = randomUUID();
  await run(
    `INSERT INTO buddy_study_invites (id, from_id, to_id, status, created_at)
     VALUES (?, ?, ?, 'pending', ?)`,
    [id, userId, buddyUserId, new Date().toISOString()],
  );

  // 顺手给对方一条互动消息，聊天里能看到
  await run(
    `INSERT INTO buddy_messages (id, from_id, to_id, text, created_at, kind)
     VALUES (?, ?, ?, ?, ?, 'study')`,
    [randomUUID(), userId, buddyUserId, '邀请你一起自习', new Date().toISOString()],
  );

  return { id };
}

/** 接受 / 拒绝共同自习邀请 */
export async function respondCoStudy(userId, inviteId, accept) {
  const rows = await all('SELECT * FROM buddy_study_invites WHERE id = ?', [inviteId]);
  if (!rows.length) throw new Error('邀请不存在');
  const row = plain(rows[0]);
  if (row.to_id !== userId) throw new Error('这不是给你的邀请');
  if (row.status !== 'pending') throw new Error('这份邀请已经处理过了');

  await run(
    'UPDATE buddy_study_invites SET status = ?, decided_at = ? WHERE id = ?',
    [accept ? 'accepted' : 'declined', new Date().toISOString(), inviteId],
  );
  return { id: inviteId, status: accept ? 'accepted' : 'declined' };
}

/** 当前进行中的共同自习（双方都接受且没结束） */
export async function activeCoStudy(userId) {
  const rows = await all(
    `SELECT * FROM buddy_study_invites
     WHERE status = 'accepted'
       AND (from_id = ? OR to_id = ?)
       AND ended_at IS NULL
     ORDER BY decided_at DESC LIMIT 1`,
    [userId, userId],
  );
  return rows.length ? plain(rows[0]) : null;
}

/** 结束共同自习 */
export async function endCoStudy(userId, inviteId) {
  const rows = await all('SELECT * FROM buddy_study_invites WHERE id = ?', [inviteId]);
  if (!rows.length) throw new Error('共同自习不存在');
  const row = plain(rows[0]);
  if (row.from_id !== userId && row.to_id !== userId) throw new Error('无权结束');
  await run('UPDATE buddy_study_invites SET ended_at = ? WHERE id = ?', [new Date().toISOString(), inviteId]);
  return { id: inviteId };
}

/** 取消自己发出、对方还没回应的共同自习邀请 */
export async function cancelCoStudy(userId, inviteId) {
  const rows = await all('SELECT * FROM buddy_study_invites WHERE id = ?', [inviteId]);
  if (!rows.length) throw new Error('邀请不存在');
  const row = plain(rows[0]);
  if (row.from_id !== userId) throw new Error('只有发起人可以取消邀请');
  if (row.status !== 'pending') throw new Error('对方已经回应了，无法取消');
  await run(
    "UPDATE buddy_study_invites SET status = 'canceled', decided_at = ? WHERE id = ?",
    [new Date().toISOString(), inviteId],
  );
  return { id: inviteId, status: 'canceled' };
}

/** 待我回应的共同自习邀请（对方发给我、还没处理） */
export async function incomingCoStudyInvites(userId) {
  const rows = await all(
    `SELECT i.id, i.from_id, i.to_id, i.created_at,
            u.nickname, u.username, u.avatar, u.code
     FROM buddy_study_invites i JOIN users u ON u.id = i.from_id
     WHERE i.status = 'pending' AND i.to_id = ?
     ORDER BY i.created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    fromId: r.from_id,
    toId: r.to_id,
    name: r.nickname || r.username || '搭子',
    avatar: r.avatar || '',
    code: r.code || '',
    createdAt: r.created_at,
  }));
}

/** 我发出、还在等对方回应的共同自习邀请 */
export async function outgoingCoStudyInvites(userId) {
  const rows = await all(
    `SELECT i.id, i.from_id, i.to_id, i.created_at,
            u.nickname, u.username, u.avatar, u.code
     FROM buddy_study_invites i JOIN users u ON u.id = i.to_id
     WHERE i.status = 'pending' AND i.from_id = ?
     ORDER BY i.created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    fromId: r.from_id,
    toId: r.to_id,
    name: r.nickname || r.username || '搭子',
    avatar: r.avatar || '',
    code: r.code || '',
    createdAt: r.created_at,
  }));
}

/* ---------------- 搭子首页聚合 ---------------- */

/**
 * 搭子首页的一整页数据。
 *
 * 正在学习的搭子排前面（按学习状态排序）。
 * 同时带上未读消息数、待处理邀请、共同自习状态。
 */
export async function buddyHome(userId) {
  // 先拿到搭子列表（后面几项依赖它的 userId）
  const [buddies, incoming, outgoing] = await Promise.all([
    listBuddies(userId).catch(() => []),
    incomingInvites(userId).catch(() => []),
    outgoingInvites(userId).catch(() => []),
  ]);

  // 用真实 ids 并行查一次（以前先用空数组查了一遍，白浪费 3 次跨洋查询）
  const ids = buddies.map((b) => b.userId);
  const [meta2, studying2, status2] = await Promise.all([
    conversationMeta(userId, ids).catch(() => new Map()),
    studyStates(ids).catch(() => new Map()),
    buddyStatuses(ids).catch(() => new Map()),
  ]);

  const list = buddies.map((b) => {
    const st = studying2.get(b.userId);
    const m = meta2.get(b.userId);
    const bs = status2.get(b.userId) || {};
    // 隐私：对方关了「学习状态」就看不到是否在学（含 studying）
    const statusHidden = b.statusHidden === true || bs.statusHidden === true;
    return {
      ...b,
      // 正在学习（已处理 stale），优先排前面；statusHidden 时强制 null
      studying: statusHidden || !st || st.stale ? null : { minutes: st.minutes, paused: !!st.paused },
      todayDone: statusHidden ? 0 : bs.todayDone || b.done || 0,
      todayTotal: statusHidden ? 0 : bs.todayTotal || b.total || 0,
      todayHours: statusHidden || b.hoursHidden ? 0 : (bs.todayHours ?? b.hours) || 0,
      streak: statusHidden ? 0 : bs.streak || b.streak || 0,
      statusHidden,
      lastText: m?.lastText || '',
      lastAt: m?.lastAt || '',
      lastFromMe: !!m?.lastFromMe,
      unread: m?.unread || 0,
    };
  });

  // 正在学习的优先，其次有未读的，再按最近消息
  list.sort((a, b) => {
    const sa = a.studying ? 1 : 0;
    const sb = b.studying ? 1 : 0;
    if (sa !== sb) return sb - sa;
    const ua = a.unread || 0;
    const ub = b.unread || 0;
    if (ub !== ua) return ub - ua;
    return String(b.lastAt || '').localeCompare(String(a.lastAt || ''));
  });

  const unreadTotal = list.reduce((s, b) => s + (b.unread || 0), 0);

  return {
    code: await myBuddyCode(userId),
    buddies: list,
    incoming,
    outgoing,
    studyingCount: list.filter((b) => b.studying).length,
    unreadTotal,
    coStudy: await activeCoStudy(userId).catch(() => null),
  };
}

/* ---------------- 搭子详情（含公开学习记录） ---------------- */

/**
 * 搭子详情：关系状态、隐私后的学习数据、最近公开记录。
 * 隐私：show_status 关 → 全部隐藏；show_hours 关 → 只隐藏时长。
 */
export async function buddyDetail(viewerId, buddyUserId) {
  const rows = await all(
    `SELECT b.id, b.status, b.created_at, u.id AS user_id, u.nickname, u.username, u.avatar, u.code
     FROM buddies b JOIN users u ON u.id = ?
     WHERE b.status = 'accepted'
       AND ((b.requester_id = ? AND b.addressee_id = ?) OR (b.addressee_id = ? AND b.requester_id = ?))`,
    [buddyUserId, viewerId, buddyUserId, viewerId, buddyUserId],
  );
  if (!rows.length) throw new Error('你们还不是搭子');
  const row = plain(rows[0]);

  const [stMap, statusMap, kv] = await Promise.all([
    studyStates([buddyUserId]).catch(() => new Map()),
    buddyStatuses([buddyUserId]).catch(() => new Map()),
    getKVAll(buddyUserId).catch(() => ({})),
  ]);

  const st = stMap.get(buddyUserId);
  const bs = statusMap.get(buddyUserId) || {};
  const statusHidden = bs.statusHidden === true || kv.show_status === false;
  const hoursHidden = bs.hoursHidden === true || kv.show_hours === false;

  return {
    buddyId: row.id,
    userId: row.user_id,
    name: row.nickname || row.username,
    avatar: row.avatar || '',
    code: row.code || '',
    since: row.created_at,
    studying: statusHidden || !st || st.stale ? null : { minutes: st.minutes, paused: !!st.paused },
    statusHidden,
    hoursHidden,
    todayDone: statusHidden ? 0 : bs.todayDone || 0,
    todayTotal: statusHidden ? 0 : bs.todayTotal || 0,
    todayHours: statusHidden || hoursHidden ? 0 : bs.todayHours || 0,
    streak: statusHidden ? 0 : bs.streak || 0,
    week: statusHidden ? [] : bs.week || [],
    lastTask: statusHidden ? '' : bs.lastTask || '',
    lastAt: statusHidden ? '' : bs.lastAt || '',
  };
}

async function areBuddies(a, b) {
  const rows = await all(
    `SELECT 1 AS x FROM buddies
     WHERE status = 'accepted'
       AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`,
    [a, b, b, a],
  );
  return rows.length > 0;
}
