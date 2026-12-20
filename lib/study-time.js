// 学习数据统计的唯一口径。
//
// 这一版修的四个老问题：
//   1. 用户填了"实际用时"（real_hours），统计却只看 actual_hours —— 真实时长被忽略
//   2. 改「未完成任务」的预计时长，也会让"今日投入"变大 —— 那根本没学过
//   3. 自由自习时长和任务打卡时长重复累计
//   4. 计划时长（estimated）和实际用时混在一起，看不出偏差
//
// 口径（全站统一）：
//   计划时长  = Σ 任务 estimated_hours        —— "打算做多少"
//   任务实耗  = Σ real_hours（没有则 actual_hours）—— "实际做了多少"
//   自由自习  = 没有关联任务的自习会话时长      —— "额外投入"
//   今日投入  = 任务实耗 + 自由自习            —— 只在 status='done' 时计入
//
// 关键约束：只有 done 的任务才计入任何"实际投入"。

import { all } from './db.js';

/* ---------------- 单条记录 ---------------- */

/**
 * 一条打卡记录的实际用时（小时）。
 *
 * 优先用 real_hours（用户填的真实用时），没有才退回 actual_hours。
 * 注意：actual_hours 是任务完成后记的估算，real_hours 是用户事后填的，
 * 后者更可信。
 */
export function hoursOfCheckin(row) {
  if (!row) return 0;
  const real = Number(row.real_hours);
  if (Number.isFinite(real) && real > 0) return real;
  const actual = Number(row.actual_hours);
  if (Number.isFinite(actual) && actual > 0) return actual;
  return 0;
}

/**
 * 只统计"已完成"的打卡。
 *
 * 未完成 / 跳过 / 推迟的记录不算学习投入——
 * 改这些任务的预计时长当然也不该让今日投入变大。
 */
export function doneOnly(rows) {
  return (rows || []).filter((r) => r.status === 'done');
}

/* ---------------- 聚合 ---------------- */

/**
 * 把打卡记录聚合成统计。
 *
 * @param {Array} checkins  打卡记录（含 date/status/actual_hours/real_hours）
 * @param {Array} sessions  自习会话（含 started_at/ended_at/task_id）
 * @param {object} opts
 * @param {string} [opts.from] 起始日期（含）
 * @param {string} [opts.to]   结束日期（含）
 */
export function aggregate(checkins, sessions, opts = {}) {
  const from = opts.from || null;
  const to = opts.to || null;

  const inRange = (date) => {
    if (from && date < from) return false;
    if (to && date > to) return false;
    return true;
  };

  const doneRows = doneOnly(checkins).filter((r) => inRange(r.date));

  /* 任务实耗 */
  let taskHours = 0;
  const byDate = new Map();
  const byKindPoint = new Map();

  for (const r of doneRows) {
    const h = hoursOfCheckin(r);
    taskHours += h;

    if (!byDate.has(r.date)) {
      byDate.set(r.date, { date: r.date, done: 0, taskHours: 0, freeHours: 0, planHours: 0 });
    }
    const day = byDate.get(r.date);
    day.done += 1;
    day.taskHours += h;
  }

  /* 自由自习：只算"没有关联任务"的会话，避免和任务打卡重复 */
  let freeHours = 0;
  for (const s of sessions || []) {
    if (s.task_id) continue; // 有关联任务的会话，时长已在打卡里
    if (!s.ended_at || !s.started_at) continue;

    const date = String(s.started_at).slice(0, 10);
    if (!inRange(date)) continue;

    const mins = (new Date(s.ended_at) - new Date(s.started_at)) / 60000;
    if (!Number.isFinite(mins) || mins <= 0) continue;

    const h = Math.round((mins / 60) * 100) / 100;
    freeHours += h;

    if (!byDate.has(date)) {
      byDate.set(date, { date, done: 0, taskHours: 0, freeHours: 0, planHours: 0 });
    }
    byDate.get(date).freeHours += h;
  }

  /* 计划时长：来自任务本身，不是打卡 */
  for (const r of checkins || []) {
    if (!inRange(r.date)) continue;
    const plan = Number(r.planned_hours);
    if (!Number.isFinite(plan) || plan <= 0) continue;
    if (!byDate.has(r.date)) {
      byDate.set(r.date, { date: r.date, done: 0, taskHours: 0, freeHours: 0, planHours: 0 });
    }
    byDate.get(r.date).planHours += plan;
  }

  const days = [...byDate.values()]
    .map((d) => ({
      ...d,
      taskHours: round1(d.taskHours),
      freeHours: round1(d.freeHours),
      planHours: round1(d.planHours),
      totalHours: round1(d.taskHours + d.freeHours),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    from,
    to,
    // 计划时长
    planHours: round1(days.reduce((s, d) => s + d.planHours, 0)),
    // 任务实耗
    taskHours: round1(taskHours),
    // 自由自习
    freeHours: round1(freeHours),
    // 今日/本期投入 = 任务实耗 + 自由自习
    totalHours: round1(taskHours + freeHours),
    doneCount: doneRows.length,
    activeDays: days.filter((d) => d.totalHours > 0).length,
    days,
    // 实际 vs 计划的偏差（只在有计划时长时有意义）
    deviationHours: round1(taskHours - days.reduce((s, d) => s + d.planHours, 0)),
  };
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/* ---------------- 数据读取 ---------------- */

/**
 * 读某人的全部统计数据。
 *
 * @param {string} userId
 * @param {object} opts
 * @param {string} [opts.planId]  只统计某个计划
 * @param {string} [opts.from]
 * @param {string} [opts.to]
 */
export async function loadStats(userId, opts = {}) {
  const params = [userId];
  let planFilter = '';

  if (opts.planId) {
    planFilter = ' AND g.id = ?';
    params.push(opts.planId);
  }

  const checkins = await all(
    `SELECT c.date, c.status, c.actual_hours, c.real_hours, c.task_index,
            c.goal_id, g.title AS plan_title
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ?${planFilter}
     ORDER BY c.date`,
    params,
  ).catch(() => []);

  const sessions = await all(
    `SELECT started_at, ended_at, task_id FROM study_sessions
     WHERE user_id = ? AND ended_at IS NOT NULL`,
    [userId],
  ).catch(() => []);

  return aggregate(checkins, sessions, { from: opts.from, to: opts.to });
}

/**
 * 今日概览：给首页用。
 *
 * 返回计划时长、实际投入、完成/剩余，全部按统一口径算。
 */
export async function todayOverview(userId, today) {
  const rows = await all(
    `SELECT c.date, c.status, c.actual_hours, c.real_hours
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ? AND c.date = ?`,
    [userId, today],
  ).catch(() => []);

  const sessions = await all(
    `SELECT started_at, ended_at, task_id FROM study_sessions
     WHERE user_id = ? AND ended_at IS NOT NULL
       AND date(started_at) = ?`,
    [userId, today],
  ).catch(() => []);

  const stats = aggregate(rows, sessions, { from: today, to: today });

  return {
    minutes: Math.round(stats.totalHours * 60),
    taskMinutes: Math.round(stats.taskHours * 60),
    freeMinutes: Math.round(stats.freeHours * 60),
    done: stats.doneCount,
  };
}