// 学习搭子：双方同意后才能互相看到"完成率 + 连续天数"，看不到具体任务。
import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';
import { plain, findUserByCode } from './repo.js';
import { todayISO } from './today.js';
import { buddyStatuses } from './buddy-status.js';
import { studyStates } from './study-session.js';

const now = () => new Date().toISOString();

async function userByPhone(phone) {
  const rows = await all('SELECT id, username, phone FROM users WHERE phone = ? OR username = ?', [phone, phone]);
  return rows.length ? plain(rows[0]) : null;
}

async function pairBetween(a, b) {
  const rows = await all(
    `SELECT * FROM buddies
     WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
     LIMIT 1`,
    [a, b, b, a],
  );
  return rows.length ? plain(rows[0]) : null;
}

export async function requestBuddy(userId, phone) {
  const raw = String(phone || '').trim();
  const clean = raw.replace(/\D/g, '');

  let target = null;
  if (/^1[3-9]\d{9}$/.test(clean)) {
    target = await userByPhone(clean);
    if (!target) throw new Error('这个手机号还没有注册');
  } else if (/^\d{6}$/.test(clean)) {
    target = await findUserByCode(clean);
    if (!target) throw new Error('没有找到这个号码');
  } else {
    throw new Error('请输入 11 位手机号或 6 位号码');
  }
  if (target.id === userId) throw new Error('不能加自己');

  const exist = await pairBetween(userId, target.id);
  if (exist) {
    if (exist.status === 'accepted') throw new Error('你们已经是搭子了');
    // 对方先邀请了你 → 直接成为搭子
    if (exist.addressee_id === userId) {
      await run('UPDATE buddies SET status = ?, decided_at = ? WHERE id = ?', ['accepted', now(), exist.id]);
      return { status: 'accepted' };
    }
    throw new Error('已经发过邀请，等对方同意');
  }

  await run(
    'INSERT INTO buddies (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, ?, ?)',
    [randomUUID(), userId, target.id, 'pending', now()],
  );
  return { status: 'pending' };
}

export async function acceptBuddy(userId, id) {
  const rows = await all('SELECT * FROM buddies WHERE id = ?', [id]);
  if (!rows.length) throw new Error('邀请不存在');
  const row = plain(rows[0]);
  if (row.addressee_id !== userId) throw new Error('这不是给你的邀请');
  if (row.status !== 'pending') throw new Error('邀请已经处理过了');

  await run('UPDATE buddies SET status = ?, decided_at = ? WHERE id = ?', ['accepted', now(), id]);
}

export async function rejectBuddy(userId, id) {
  const rows = await all('SELECT * FROM buddies WHERE id = ?', [id]);
  if (!rows.length) throw new Error('邀请不存在');
  const row = plain(rows[0]);
  if (row.addressee_id !== userId && row.requester_id !== userId) throw new Error('无权处理');

  await run('DELETE FROM buddies WHERE id = ?', [id]);
}

export async function removeBuddy(userId, id) {
  const rows = await all('SELECT * FROM buddies WHERE id = ?', [id]);
  if (!rows.length) throw new Error('关系不存在');
  const row = plain(rows[0]);
  if (row.requester_id !== userId && row.addressee_id !== userId) throw new Error('无权删除');
  await run('DELETE FROM buddies WHERE id = ?', [id]);
}

// 一个搭子"能看到什么"：只有这两个数字 + 状态
/**
 * 单个搭子的主页数据。
 *
 * 比列表多给一些：最近 7 天的每日完成数、最近几项完成的任务类型分布。
 * 仍然不给计划名、不给历史任务内容（除了对方自己开的那个开关）。
 */
export async function buddyProfile(userId, otherId) {
  const rows = await all(
    `SELECT u.id, u.username, u.phone, u.nickname, u.avatar
     FROM buddies b
     JOIN users u ON u.id = ?
     WHERE b.status = 'accepted'
       AND ((b.requester_id = ? AND b.addressee_id = ?) OR (b.addressee_id = ? AND b.requester_id = ?))`,
    [otherId, userId, otherId, userId, otherId],
  );
  if (!rows.length) return null;

  const row = plain(rows[0]);
  const statusMap = await buddyStatuses([otherId]);
  const st = statusMap.get(otherId);
  const statusHidden = st?.statusHidden === true;
  const hoursHidden = st?.hoursHidden === true;

  return {
    userId: row.id,
    name: row.nickname || maskPhone(row.phone || row.username),
    avatar: row.avatar || '',
    done: statusHidden ? 0 : st?.todayDone || 0,
    total: statusHidden ? 0 : st?.todayTotal || 0,
    percent: statusHidden ? 0 : st?.todayTotal ? Math.round((st.todayDone / st.todayTotal) * 100) : 0,
    hours: statusHidden || hoursHidden ? 0 : st?.todayHours || 0,
    streak: statusHidden ? 0 : st?.streak || 0,
    week: statusHidden ? [] : st?.week || [],
    lastTask: statusHidden ? '' : st?.lastTask || '',
    lastAt: statusHidden ? '' : st?.lastAt || '',
    statusHidden,
    hoursHidden,
  };
}

export async function listBuddies(userId) {
  const rows = await all(
    `SELECT b.id, b.requester_id, b.addressee_id, b.status, b.created_at,
            u.id AS other_id, u.username AS other_name, u.phone AS other_phone,
            u.nickname AS other_nickname, u.avatar AS other_avatar
     FROM buddies b
     JOIN users u ON u.id = CASE WHEN b.requester_id = ? THEN b.addressee_id ELSE b.requester_id END
     WHERE b.status = 'accepted' AND (b.requester_id = ? OR b.addressee_id = ?)
     ORDER BY b.decided_at DESC`,
    [userId, userId, userId],
  );

  // 一次性把所有搭子的状态查出来，避免每个搭子各查一遍（N+1）
  const otherIds = rows.map((r) => plain(r).other_id);
  const [statusMap, studyingMap] = await Promise.all([
    buddyStatuses(otherIds),
    studyStates(otherIds),
  ]);

  const out = [];
  for (const r of rows) {
    const row = plain(r);
    const st = statusMap.get(row.other_id);
    const studying = studyingMap.get(row.other_id) || null;
    // 隐私：对方关了「学习状态」就看不到是否在学；
    //      关了「学习时长」就看不到小时数。
    const statusHidden = st?.statusHidden === true;
    const hoursHidden = st?.hoursHidden === true;

    out.push({
      id: row.id,
      userId: row.other_id,
      name: row.other_nickname || maskPhone(row.other_phone || row.other_name),
      // 对方设的头像；没设就是空字符串，前端退化成首字色块
      avatar: row.other_avatar || '',
      // 正在自习时给分钟数，否则 null。对方关了状态就永远 null
      studying: statusHidden ? null : studying ? { minutes: studying.minutes, paused: !!studying.paused } : null,
      // 今天进度与连续天数
      done: statusHidden ? 0 : st?.todayDone || 0,
      total: statusHidden ? 0 : st?.todayTotal || 0,
      percent: statusHidden ? 0 : st?.todayTotal ? Math.round((st.todayDone / st.todayTotal) * 100) : 0,
      hours: statusHidden || hoursHidden ? 0 : st?.todayHours || 0,
      streak: statusHidden ? 0 : st?.streak || 0,
      // 最近 7 天的完成数，画迷你柱状图
      week: statusHidden ? [] : st?.week || [],
      // 只有对方开了开关才有值
      lastTask: statusHidden ? '' : st?.lastTask || '',
      lastAt: statusHidden ? '' : st?.lastAt || '',
      // 告诉前端"对方隐藏了"，好显示一个「隐藏」占位
      statusHidden,
      hoursHidden,
    });
  }
  return out;
}

export async function listIncoming(userId) {
  const rows = await all(
    `SELECT b.id, b.created_at, u.username, u.phone
     FROM buddies b JOIN users u ON u.id = b.requester_id
     WHERE b.addressee_id = ? AND b.status = 'pending'
     ORDER BY b.created_at DESC`,
    [userId],
  );
  return rows.map((r) => {
    const row = plain(r);
    return { id: row.id, name: maskPhone(row.phone || row.username) };
  });
}

export async function listOutgoing(userId) {
  const rows = await all(
    `SELECT b.id, u.username, u.phone
     FROM buddies b JOIN users u ON u.id = b.addressee_id
     WHERE b.requester_id = ? AND b.status = 'pending'
     ORDER BY b.created_at DESC`,
    [userId],
  );
  return rows.map((r) => {
    const row = plain(r);
    return { id: row.id, name: maskPhone(row.phone || row.username) };
  });
}

// 138****8000
export function maskPhone(value) {
  const s = String(value || '');
  if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(-4)}`;
  return s;
}

