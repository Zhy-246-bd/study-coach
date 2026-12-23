import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';

// libSQL 返回的行是普通对象，统一展开一次
export const plain = (row) => ({ ...row });

/* ---------------- 用户 ---------------- */

export async function createUser(username, passwordHash, phone = null) {
  const id = randomUUID();
  let code = null;
  for (let i = 0; i < 30; i += 1) {
    const candidate = String(Math.floor(100000 + Math.random() * 900000));
    const taken = await all('SELECT 1 AS x FROM users WHERE code = ?', [candidate]);
    if (!taken.length) { code = candidate; break; }
  }
  await run('INSERT INTO users (id, username, password_hash, phone, code, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    id,
    username,
    passwordHash,
    phone,
    code,
    new Date().toISOString(),
  ]);
  return id;
}

export async function findUserByUsername(username) {
  const rows = await all('SELECT id, username, password_hash, phone FROM users WHERE username = ?', [username]);
  return rows.length ? plain(rows[0]) : null;
}

// 手机号或老用户名都能登录
export async function getUserProfile(userId) {
  const rows = await all('SELECT id, username, phone, code, nickname, avatar FROM users WHERE id = ?', [userId]);
  return rows.length ? plain(rows[0]) : null;
}

export async function updateUserProfile(userId, { nickname, avatar }) {
  if (typeof nickname === 'string') {
    await run('UPDATE users SET nickname = ? WHERE id = ?', [nickname.trim().slice(0, 16), userId]);
  }
  if (typeof avatar === 'string') {
    await run('UPDATE users SET avatar = ? WHERE id = ?', [avatar, userId]);
  }
  return getUserProfile(userId);
}
// 给每个用户一个 6 位号码，方便口头加好友（手机号属于隐私）
export async function ensureUserCode(userId) {
  const rows = await all('SELECT code FROM users WHERE id = ?', [userId]);
  if (rows[0]?.code) return rows[0].code;

  for (let i = 0; i < 30; i += 1) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const taken = await all('SELECT 1 AS x FROM users WHERE code = ?', [code]);
    if (taken.length) continue;
    await run('UPDATE users SET code = ? WHERE id = ?', [code, userId]);
    return code;
  }
  throw new Error('生成号码失败，请重试');
}

export async function findUserByCode(code) {
  const rows = await all('SELECT id, username, phone, code FROM users WHERE code = ?', [code]);
  return rows.length ? plain(rows[0]) : null;
}
export async function findUserByAccount(account) {
  const rows = await all(
    'SELECT id, username, password_hash, phone FROM users WHERE phone = ? OR username = ? LIMIT 1',
    [account, account],
  );
  return rows.length ? plain(rows[0]) : null;
}

export async function countUsers() {
  const rows = await all('SELECT count(*) AS n FROM users');
  return Number(rows[0].n);
}

// 第一个注册的账号接管升级前留下的无主数据（当时还没有用户系统）
export async function claimOrphanGoals(userId) {
  await run('UPDATE goals SET user_id = ? WHERE user_id IS NULL', [userId]);
}

/* ---------------- 计划 ---------------- */

export async function savePlan(userId, input, plan) {
  const id = randomUUID();

  await run(
    `INSERT INTO goals (id, user_id, title, goal_type, start_date, total_days, input, plan, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      plan.goal.title,
      plan.goal.goal_type,
      plan.goal.start_date,
      plan.goal.total_days,
      JSON.stringify(input),
      JSON.stringify(plan),
      new Date().toISOString(),
    ],
  );

  return id;
}

export async function listPlans(userId, limit = 20) {
  const rows = await all(
    `SELECT id, title, goal_type, start_date, total_days, plan, offline, archived_at, created_at
     FROM goals WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit],
  );
  return rows.map((r) => plain(r));
}

/**
 * 计划列表用的统计：完成率、剩余天数、状态。
 *
 * 状态判定（按优先级）：
 *   archived  用户手动归档
 *   ended     已过截止日期
 *   done      全部任务已完成
 *   active    进行中
 *   upcoming  还没开始
 */
export async function plansWithProgress(userId, today, limit = 50) {
  const rows = await all(
    `SELECT id, title, goal_type, start_date, total_days, plan, offline, archived_at, created_at
     FROM goals WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit],
  );

  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const doneRows = await all(
    `SELECT goal_id, COUNT(*) AS n FROM checkins
     WHERE status = 'done' AND goal_id IN (${ph}) GROUP BY goal_id`,
    ids,
  ).catch(() => []);

  const doneMap = new Map(doneRows.map((r) => [r.goal_id, Number(r.n)]));

  return rows.map((r) => {
    const plan = normalizePlanTasks(safeParse(r.plan));
    const days = plan?.days || [];

    const totalTasks = days.reduce((s, d) => s + (d.tasks?.length || 0), 0);
    const doneCount = Math.min(totalTasks, doneMap.get(r.id) || 0);
    const rate = totalTasks > 0 ? Math.round((doneCount / totalTasks) * 100) : 0;

    const endDate = addDaysISO(r.start_date, (Number(r.total_days) || 1) - 1);

    // 剩余天数：从今天算到截止日
    const remainDays = Math.max(0, daysBetween(today, endDate));

    let status = 'active';
    if (r.archived_at) status = 'archived';
    else if (endDate < today) status = 'ended';
    else if (totalTasks > 0 && doneCount >= totalTasks) status = 'done';
    else if (r.start_date > today) status = 'upcoming';

    return {
      id: r.id,
      title: r.title,
      goal_type: r.goal_type,
      start_date: r.start_date,
      end_date: endDate,
      total_days: Number(r.total_days) || 0,
      created_at: r.created_at,
      archived_at: r.archived_at || null,
      total_tasks: totalTasks,
      done_tasks: doneCount,
      rate,
      remain_days: remainDays,
      status,
    };
  });
}

function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** 'YYYY-MM-DD' + n 天 */
function addDaysISO(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 两个日期相差几天（b - a） */
function daysBetween(a, b) {
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  return Math.round((db - da) / 86400000);
}

/** 归档 / 取消归档 */
export async function setArchived(userId, id, archived) {
  await run(
    'UPDATE goals SET archived_at = ? WHERE id = ? AND user_id = ?',
    [archived ? new Date().toISOString() : null, id, userId],
  );
}

// 带上 userId 查，是数据隔离的第一道防线
/**
 * 给计划里缺 `index` 的任务补上当天序号（按数组位置）。
 *
 * 历史遗留：scheduler 早期 push() 只写 id 不写 index，下游都用
 * `t.index ?? 0` 定位任务，导致所有任务都是 0 号、打勾一项全显示完成。
 * 旧数据没法重排，读出来时就地归一化，保证打卡/统计口径一致。
 * 幂等：已经有 index 的任务原样保留。
 */
export function normalizePlanTasks(plan) {
  if (!plan || !Array.isArray(plan.days)) return plan;
  for (const d of plan.days) {
    if (!Array.isArray(d.tasks)) continue;
    for (let i = 0; i < d.tasks.length; i += 1) {
      const t = d.tasks[i];
      if (t && t.index === undefined) t.index = i;
    }
  }
  return plan;
}
export async function getPlan(userId, id) {
  const rows = await all('SELECT * FROM goals WHERE id = ? AND user_id = ?', [id, userId]);
  if (rows.length === 0) return null;

  const row = rows[0];
  return { id: row.id, plan: normalizePlanTasks(JSON.parse(row.plan)), created_at: row.created_at };
}

// 今天落在计划区间内的计划（含计划本身，用于取当天的任务）
export async function listActivePlans(userId, today) {
  const rows = await all(
    `SELECT id, title, plan FROM goals
     WHERE user_id = ?
       AND archived_at IS NULL
       AND start_date <= ?
       AND date(start_date, '+' || (total_days - 1) || ' days') >= ?`,
    [userId, today, today],
  );
  return rows.map((row) => ({ id: row.id, title: row.title, plan: normalizePlanTasks(JSON.parse(row.plan)) }));
}

// 与给定区间有交集、属于该用户的计划（含计划本身）
export async function listPlansInRange(userId, start, end, opts = {}) {
  // includeArchived=true：统计和历史查看要看归档计划的数据；
  // 今日任务默认只看未归档的。
  const archivedFilter = opts.includeArchived ? '' : 'AND archived_at IS NULL';

  const rows = await all(
    `SELECT id, title, plan FROM goals
     WHERE user_id = ?
       ${archivedFilter}
       AND start_date <= ?
       AND date(start_date, '+' || (total_days - 1) || ' days') >= ?`,
    [userId, end, start],
  );
  return rows.map((row) => ({ id: row.id, title: row.title, plan: normalizePlanTasks(JSON.parse(row.plan)) }));
}

// 区间内的打卡记录（含日期，用于日历标记）
export async function getCheckinsInRange(userId, start, end, withMeta = false) {
  // withMeta=true 时多带 actual_hours / updated_at，
  // 用来算「今天投入多久」「最近做的是哪项」。默认不带，避免影响已有调用。
  const cols = withMeta
    ? 'c.goal_id, c.date, c.task_index, c.status, c.actual_hours, c.real_hours, c.updated_at'
    : 'c.goal_id, c.date, c.task_index, c.status';
  const rows = await all(
    `SELECT ${cols}
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.date >= ? AND c.date <= ?`,
    [userId, start, end],
  );
  return rows.map(plain);
}

// 某一天、该用户所有计划的打卡状态
export async function getCheckinMap(userId, date) {  const rows = await all(
    `SELECT c.goal_id, c.task_index, c.status
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.date = ?`,
    [userId, date],
  );

  const map = {};
  for (const row of rows) map[`${row.goal_id}#${row.task_index}`] = row.status;
  return map;
}

export async function updatePlan(userId, id, plan) {
  await run('UPDATE goals SET plan = ? WHERE id = ? AND user_id = ?', [
    JSON.stringify(plan),
    id,
    userId,
  ]);
}

/* ---------------- 删除 ---------------- */

// 只删属于该用户的计划，返回实际删除条数
export async function deletePlans(userId, ids) {
  const clean = [...new Set(ids.filter((x) => typeof x === 'string' && x))].slice(0, 100);
  if (clean.length === 0) return 0;

  const marks = clean.map(() => '?').join(',');
  const owned = await all(
    `SELECT * FROM goals WHERE user_id = ? AND id IN (${marks})`,
    [userId, ...clean],
  );
  // 删除前留快照，撤销时原样插回去
  for (const row of owned) {
    await run(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [`deleted_plan:${row.id}`, JSON.stringify({ row: { ...row }, at: new Date().toISOString() })],
    );
  }
  const goalIds = owned.map((r) => r.id);
  if (goalIds.length === 0) return 0;

  const m2 = goalIds.map(() => '?').join(',');
  await run(`DELETE FROM checkins WHERE goal_id IN (${m2})`, goalIds);
  await run(`DELETE FROM reports WHERE goal_id IN (${m2})`, goalIds);
  await run(`DELETE FROM goals WHERE id IN (${m2})`, goalIds);

  // 快照只留最近 20 条（撤销窗口），否则 meta 会越积越大：
  // 每条快照 ~100KB，删几十次会把数据库撑到几 MB。
  await pruneDeletedPlanSnapshots(20).catch(() => {});

  return goalIds.length;
}

/** 只保留最近 N 条 deleted_plan 快照 */
async function pruneDeletedPlanSnapshots(keep = 20) {
  const rows = await all(
    "SELECT key FROM meta WHERE key LIKE 'deleted_plan:%' ORDER BY rowid DESC",
    [],
  );
  const doomed = rows.slice(keep);
  for (const r of doomed) {
    await run('DELETE FROM meta WHERE key = ?', [r.key]);
  }
  return doomed.length;
}

// 把删掉的计划原样插回来
export async function restoreDeletedPlan(userId, planId) {
  const rows = await all('SELECT value FROM meta WHERE key = ?', [`deleted_plan:${planId}`]);
  if (!rows.length) return null;

  let snap;
  try {
    snap = JSON.parse(rows[0].value);
  } catch {
    return null;
  }
  const row = snap?.row;
  if (!row || row.user_id !== userId) return null;

  const exists = await all('SELECT 1 AS x FROM goals WHERE id = ?', [planId]);
  if (!exists.length) {
    await run(
      'INSERT INTO goals (id, user_id, title, goal_type, start_date, total_days, input, plan, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [row.id, row.user_id, row.title, row.goal_type, row.start_date, row.total_days, row.input, row.plan, row.created_at],
    );
  }

  await run('DELETE FROM meta WHERE key = ?', [`deleted_plan:${planId}`]);
  return row.id;
}

/* ---------------- 统计 ---------------- */

export async function getUserStats(userId) {
  const plans = await all('SELECT count(*) AS n FROM goals WHERE user_id = ?', [userId]);
  const checkins = await all(
    `SELECT count(*) AS n,
            sum(CASE WHEN c.status = 'done' THEN 1 ELSE 0 END) AS done
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ?`,
    [userId],
  );

  return {
    plans: Number(plans[0].n),
    checkins: Number(checkins[0].n),
    done: Number(checkins[0].done || 0),
  };
}

/* ---------------- 打卡 ---------------- */

export async function getCheckins(goalId) {
  const rows = await all(
    'SELECT date, task_index, status, actual_hours, real_hours FROM checkins WHERE goal_id = ? ORDER BY date',
    [goalId],
  );
  return rows.map(plain);
}

/** 记一条"用户把这项改成了多少小时" */
export async function recordHourEdit({ goalId, date, taskIndex, beforeHours, hours }) {
  await run(
    `INSERT INTO task_hour_edits (id, goal_id, date, task_index, before_hours, hours, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET hours = excluded.hours,
                                   before_hours = excluded.before_hours,
                                   updated_at = excluded.updated_at`,
    [
      `${goalId}#${date}#${taskIndex}`,
      goalId,
      date,
      taskIndex,
      beforeHours ?? null,
      hours,
      new Date().toISOString(),
    ],
  );
}

/** 某用户所有改时长的记录（用于算偏好） */
export async function getHourEditsForUser(userId) {
  const rows = await all(
    `SELECT e.goal_id, e.date, e.task_index, e.before_hours, e.hours
     FROM task_hour_edits e JOIN goals g ON g.id = e.goal_id
     WHERE g.user_id = ?`,
    [userId],
  );
  return rows.map(plain);
}

/**
 * 某用户全部打卡记录（含真实用时）。
 * 用来统计"他做这类任务实际要多久"，所以不限日期。
 */
export async function getCheckinsForUser(userId) {
  const rows = await all(
    `SELECT c.goal_id, c.date, c.task_index, c.status, c.real_hours
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.status = 'done'`,
    [userId],
  );
  return rows.map(plain);
}

export async function upsertCheckin(goalId, { date, taskIndex, status, actualHours, realHours }) {
  // realHours 为 undefined 表示"这次不改真实用时"（比如只是取消打卡）；
  // 传 null 表示"用户主动清空真实用时"。
  const keepReal = realHours === undefined;

  await run(
    keepReal
      ? `INSERT INTO checkins (goal_id, date, task_index, status, actual_hours, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(goal_id, date, task_index)
         DO UPDATE SET status = excluded.status,
                       actual_hours = excluded.actual_hours,
                       updated_at = excluded.updated_at`
      : `INSERT INTO checkins (goal_id, date, task_index, status, actual_hours, real_hours, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(goal_id, date, task_index)
         DO UPDATE SET status = excluded.status,
                       actual_hours = excluded.actual_hours,
                       real_hours = excluded.real_hours,
                       updated_at = excluded.updated_at`,
    keepReal
      ? [goalId, date, taskIndex, status, actualHours ?? null, new Date().toISOString()]
      : [goalId, date, taskIndex, status, actualHours ?? null, realHours ?? null, new Date().toISOString()],
  );

  return getCheckins(goalId);
}

export async function deleteCheckin(goalId, date, taskIndex) {
  await run('DELETE FROM checkins WHERE goal_id = ? AND date = ? AND task_index = ?', [
    goalId,
    date,
    taskIndex,
  ]);
  return getCheckins(goalId);
}

export async function deleteCheckinsFrom(goalId, date) {
  await run('DELETE FROM checkins WHERE goal_id = ? AND date >= ?', [goalId, date]);
}

/* ---------------- 周报 ---------------- */

export async function saveReport(goalId, weekIndex, stats, report) {
  await run(
    `INSERT INTO reports (goal_id, week_index, stats, report, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(goal_id, week_index)
     DO UPDATE SET stats = excluded.stats,
                   report = excluded.report,
                   created_at = excluded.created_at`,
    [goalId, weekIndex, JSON.stringify(stats), JSON.stringify(report), new Date().toISOString()],
  );
}

export async function getReports(goalId) {
  const rows = await all(
    'SELECT week_index, stats, report, created_at FROM reports WHERE goal_id = ? ORDER BY week_index',
    [goalId],
  );

  return rows.map((row) => ({
    week_index: row.week_index,
    stats: JSON.parse(row.stats),
    report: JSON.parse(row.report),
    created_at: row.created_at,
  }));
}





