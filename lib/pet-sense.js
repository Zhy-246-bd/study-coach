// 卷卷的「感知层」。
//
// 卷卷要能像了解你情况的朋友一样说话，前提是它真的知道你现在的状态。
// 这个模块只做一件事：把用户真实的学习数据浓缩成一份**结构化快照**，
// 供建议引擎、聊天提示词、今日建议卡片共用。
//
// 原则：
//   - 所有数字都从数据库实数来，**不估算、不编造**
//   - 数据不足时明确标出来（ready: false），让上层知道"没法分析"
//   - 单计划快照 + 全局快照都提供，卷卷的问题经常是"这份计划怎么样"

import { all } from './db.js';
import { normalizePlanTasks } from './repo.js';
import { aggregate } from './study-time.js';
import { todayISO } from './today.js';
import { parseDate, fmtDate, addDays } from './dates.js';
import { getDailyBudget } from './budget.js';

/* ---------------- 单份计划的快照 ---------------- */

/**
 * 从一份计划的 plan JSON + 打卡记录算出它的状态。
 *
 * @param {object} plan      计划 JSON（含 days）
 * @param {Array}  checkins  该计划的打卡行 {date, task_index, status, actual_hours, real_hours}
 * @param {string} today
 */
export function summarizePlan(plan, checkins, today) {
  const days = plan?.days || [];
  const goal = plan?.goal || {};

  // 每天的任务
  const byDate = new Map();
  for (const d of days) {
    if (!d.tasks?.length) continue;
    byDate.set(d.date, d.tasks);
  }

  const statusOf = new Map();
  const actualOf = new Map();
  for (const c of checkins || []) {
    const key = `${c.date}#${c.task_index}`;
    statusOf.set(key, c.status);
    const real = Number(c.real_hours);
    const actual = Number(c.actual_hours);
    if (Number.isFinite(real) && real > 0) actualOf.set(key, real);
    else if (Number.isFinite(actual) && actual > 0) actualOf.set(key, actual);
  }

  let totalTasks = 0;
  let doneTasks = 0;
  let plannedHours = 0;
  let actualHours = 0;

  const overdue = [];      // 逾期未完成
  const todayTasks = [];   // 今天的任务
  const doneByKind = { learn: 0, practice: 0, review: 0 };
  const totalByKind = { learn: 0, practice: 0, review: 0 };

  for (const [date, tasks] of byDate) {
    for (const t of tasks) {
      const key = `${date}#${t.index ?? 0}`;
      totalTasks += 1;
      plannedHours += Number(t.estimated_hours) || 0;

      const kind = t.kind || 'learn';
      if (totalByKind[kind] !== undefined) totalByKind[kind] += 1;

      const done = statusOf.get(key) === 'done';
      if (done) {
        doneTasks += 1;
        // 实际用时优先，没有就退回预计时长
        const h = actualOf.get(key);
        actualHours += (h !== undefined ? h : Number(t.estimated_hours)) || 0;
        if (doneByKind[kind] !== undefined) doneByKind[kind] += 1;
      } else if (date < today) {
        overdue.push({
          date,
          index: t.index ?? 0,
          content: t.content,
          hours: Number(t.estimated_hours) || 0,
        });
      }

      if (date === today) {
        todayTasks.push({
          index: t.index ?? 0,
          content: t.content,
          hours: Number(t.estimated_hours) || 0,
          done,
          kind,
        });
      }
    }
  }

  const endDate = goal.start_date
    ? fmtDate(addDays(parseDate(goal.start_date), (Number(goal.total_days) || 1) - 1))
    : null;
  const daysLeftRaw = endDate
    ? Math.round((parseDate(endDate) - parseDate(today)) / 86400000)
    : null;
  const daysLeft = daysLeftRaw === null ? null : Math.max(0, daysLeftRaw);
  const ended = daysLeftRaw !== null && daysLeftRaw < 0;
  // 已经结束的计划不再把没做完的任务算成"逾期"，否则历史计划会一直催
  if (ended) overdue.length = 0;

  return {
    id: null, // 由调用方填
    title: goal.title || '',
    goalType: goal.goal_type || '',
    startDate: goal.start_date || null,
    endDate,
    daysLeft,
    ended,
    totalDays: Number(goal.total_days) || 0,
    totalTasks,
    doneTasks,
    remainingTasks: totalTasks - doneTasks,
    completionRate: totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0,
    plannedHours: round1(plannedHours),
    actualHours: round1(actualHours),
    todayTasks,
    overdue: overdue.slice(0, 10),
    overdueCount: overdue.length,
    weakPoints: goal.weak_points || [],
    // 各类任务的覆盖情况：卷卷要看"练了/复盘了没有"
    byKind: { learn: { done: doneByKind.learn, total: totalByKind.learn },
              practice: { done: doneByKind.practice, total: totalByKind.practice },
              review: { done: doneByKind.review, total: totalByKind.review } },
  };
}

/* ---------------- 最近 N 天的表现 ---------------- */

/**
 * 最近 N 天的完成情况。
 *
 * 只看"到期"的任务（日期 <= 今天），未来的不算没完成。
 */
export function recentPerformance(plan, checkins, today, days = 7) {
  const from = fmtDate(addDays(parseDate(today), -(days - 1)));
  const statusOf = new Map();
  for (const c of checkins || []) statusOf.set(`${c.date}#${c.task_index}`, c.status);

  let due = 0;
  let done = 0;
  const daily = [];

  for (const d of plan?.days || []) {
    if (d.date < from || d.date > today) continue;
    if (!d.tasks?.length) continue;
    const dayDue = d.tasks.length;
    const dayDone = d.tasks.filter((t) => statusOf.get(`${d.date}#${t.index ?? 0}`) === 'done').length;
    due += dayDue;
    done += dayDone;
    daily.push({ date: d.date, due: dayDue, done: dayDone });
  }

  return {
    days,
    from,
    to: today,
    due,
    done,
    rate: due > 0 ? Math.round((done / due) * 100) : 0,
    daily,
  };
}

/* ---------------- 全局快照（卷卷的主视图） ---------------- */

/**
 * 卷卷看到的完整世界。
 *
 * @param {string} userId
 * @param {object} opts
 * @param {string} [opts.planId]  只看某份计划
 */
export async function buildSensing(userId, opts = {}) {
  const today = todayISO();

  const goals = await all(
    `SELECT id, title, plan, archived_at FROM goals
     WHERE user_id = ? ORDER BY created_at DESC`,
    [userId],
  ).catch(() => []);

  // 归档的计划默认不看（它们不出现在今日任务里），
  // 但用户点名问的时候要看
  const visible = opts.planId
    ? goals.filter((g) => g.id === opts.planId)
    : goals.filter((g) => !g.archived_at);

  const checkins = await all(
    `SELECT goal_id, date, task_index, status, actual_hours, real_hours
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ?`,
    [userId],
  ).catch(() => []);

  const byPlan = new Map();
  for (const c of checkins) {
    if (!byPlan.has(c.goal_id)) byPlan.set(c.goal_id, []);
    byPlan.get(c.goal_id).push(c);
  }

  const plans = [];
  for (const g of visible) {
    let plan;
    try {
      plan = normalizePlanTasks(JSON.parse(g.plan));
    } catch {
      continue;
    }
    const rows = byPlan.get(g.id) || [];
    const s = summarizePlan(plan, rows, today);
    s.id = g.id;
    s.archived = Boolean(g.archived_at);
    s.recent = recentPerformance(plan, rows, today, 7);
    // 已经结束的计划不再进入卷卷当前状态的统计（逾期/剩余/待办都不催）
    if (s.ended && !opts.includeEnded) continue;
    plans.push(s);
  }

  // 今日汇总
  const todayAll = plans.flatMap((p) => p.todayTasks.map((t) => ({ ...t, planId: p.id, planTitle: p.title })));
  const todayDone = todayAll.filter((t) => t.done).length;

  // 今天的实际投入（统一口径）
  const todayRows = checkins.filter((c) => c.date === today);
  const todayStats = aggregate(todayRows.map((c) => ({ ...c, date: today })), [], {
    from: today,
    to: today,
  });

  // 自由自习（不属于任何任务）
  const freeSessions = await all(
    `SELECT started_at, ended_at, task_id, net_seconds, paused_ms FROM study_sessions
     WHERE user_id = ? AND ended_at IS NOT NULL AND task_id IS NULL`,
    [userId],
  ).catch(() => []);
  const allStats = aggregate([], freeSessions, { from: today, to: today });

  // 正在专注吗
  const running = await all(
    `SELECT id, started_at, paused_at, task_id, task_index, task_date
     FROM study_sessions WHERE user_id = ? AND ended_at IS NULL LIMIT 1`,
    [userId],
  ).catch(() => []);

  const budgetHours = await getDailyBudget(userId).catch(() => 3);

  // 数据够不够分析
  const hasAnyPlan = plans.length > 0;
  const hasAnyDone = plans.some((p) => p.doneTasks > 0);
  const recentDue = plans.reduce((s, p) => s + p.recent.due, 0);

  return {
    today,
    ready: hasAnyPlan && (hasAnyDone || recentDue > 0),
    hasAnyPlan,
    plans,
    today: {
      date: today,
      total: todayAll.length,
      done: todayDone,
      remaining: todayAll.length - todayDone,
      tasks: todayAll,
      // 计划时长 vs 实际投入
      plannedMinutes: Math.round(todayAll.reduce((s, t) => s + t.hours, 0) * 60),
      actualMinutes: Math.round((todayStats.taskHours + allStats.freeHours) * 60),
      taskMinutes: Math.round(todayStats.taskHours * 60),
      freeMinutes: Math.round(allStats.freeHours * 60),
    },
    recent: {
      due: recentDue,
      done: plans.reduce((s, p) => s + p.recent.done, 0),
      rate: recentDue > 0
        ? Math.round((plans.reduce((s, p) => s + p.recent.done, 0) / recentDue) * 100)
        : 0,
    },
    // 最高危的考试/截止
    nearestDeadline: plans
      .filter((p) => p.daysLeft !== null && !p.ended && p.daysLeft >= 0 && p.remainingTasks > 0)
      .sort((a, b) => a.daysLeft - b.daysLeft)[0] || null,
    budgetHours,
    focusing: running.length > 0
      ? {
          startedAt: running[0].started_at,
          paused: Boolean(running[0].paused_at),
          planId: running[0].task_id,
          taskIndex: running[0].task_index,
          taskDate: running[0].task_date,
        }
      : null,
    // 时间分布：什么时候在学
    activeHours: await activeHourBuckets(userId).catch(() => []),
  };
}

/**
 * 用户通常在几点学习。
 *
 * 用来做"常用学习时间"的记忆和个性化建议。
 */
async function activeHourBuckets(userId) {
  const rows = await all(
    `SELECT started_at FROM study_sessions
     WHERE user_id = ? AND ended_at IS NOT NULL
     ORDER BY started_at DESC LIMIT 200`,
    [userId],
  ).catch(() => []);

  const buckets = new Array(24).fill(0);
  for (const r of rows) {
    const d = new Date(r.started_at);
    if (Number.isNaN(d.getTime())) continue;
    // 用本地小时（服务端和用户同时区，这里按 UTC+8）
    const h = (d.getUTCHours() + 8) % 24;
    buckets[h] += 1;
  }

  // 只返回学得最多的三个时段，没有就空
  const total = buckets.reduce((s, v) => s + v, 0);
  if (total === 0) return [];

  return buckets
    .map((count, hour) => ({ hour, count }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((x) => ({ hour: x.hour, share: Math.round((x.count / total) * 100) }));
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}