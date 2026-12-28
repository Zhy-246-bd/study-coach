// 个人中心的真实统计。
//
// 口径与其它页面一致：任务实耗（real_hours 优先）+ 自由自习。
// 只统计 done 的打卡；挂在任务上的自习不重复计入自由自习。

import { all } from './db.js';
import { todayISO } from './today.js';
import { parseDate, fmtDate, addDays } from './dates.js';
import { countStreak } from './buddy-status.js';

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function minutesPair(totalMinutes) {
  const m = Math.max(0, Math.round(totalMinutes));
  return { minutes: m, hours: round1(m / 60) };
}

export async function buildProfileStats(userId) {
  const today = todayISO();

  // 计划
  const plans = await all(
    'SELECT id, title, start_date, total_days, archived_at, plan FROM goals WHERE user_id = ?',
    [userId],
  ).catch(() => []);

  const activePlans = plans.filter((p) => !p.archived_at);

  // 打卡
  const checkins = await all(
    `SELECT c.date, c.status, c.actual_hours, c.real_hours, c.goal_id
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id = ?`,
    [userId],
  ).catch(() => []);

  // 自由自习（没挂任务的会话）
  const sessions = await all(
    `SELECT started_at, ended_at, net_seconds, task_id, task_date
     FROM study_sessions WHERE user_id = ?`,
    [userId],
  ).catch(() => []);

  // ---- 每天的学习分钟（统一口径：任务实耗 + 自由自习）----
  const minutesByDate = new Map();
  const add = (date, mins) => {
    if (!date) return;
    minutesByDate.set(date, (minutesByDate.get(date) || 0) + mins);
  };

  let doneCount = 0;
  for (const c of checkins) {
    if (c.status !== 'done') continue;
    doneCount += 1;
    const h = Number(c.real_hours) || Number(c.actual_hours) || 0;
    // 只有任务实耗并入学习日历
    add(c.date, h * 60);
  }

  for (const s of sessions) {
    // 只算没挂任务的自由自习（挂任务的不重复计）
    if (s.task_id) continue;
    const date = s.task_date || (s.started_at || '').slice(0, 10);
    const sec = Number(s.net_seconds);
    const mins = Number.isFinite(sec) ? sec / 60 : 0;
    add(date, mins);
  }

  // 校准：分钟数取整到 1 分钟
  const calendar = {};
  for (const [d, v] of minutesByDate) calendar[d] = Math.round(v);

  // ---- 累计学习时长 ----
  const totalMinutes = Math.round([...minutesByDate.values()].reduce((a, b) => a + b, 0));

  // ---- 连续天数 ----
  const doneDays = new Set(checkins.filter((c) => c.status === 'done').map((c) => c.date));
  const streak = countStreak(doneDays, today);

  // ---- 最近 8 周日历（56 天，周日开始）----
  const weeks = [];
  const end = parseDate(today);
  // 找到这周的周日（today 往前推到周日）
  const dow = end.getDay(); // 0=周日
  const weekStart = addDays(end, -dow);
  const start = addDays(weekStart, -7 * 7);
  for (let i = 0; i < 56; i += 1) {
    const d = addDays(start, i);
    weeks.push({ date: fmtDate(d), minutes: calendar[fmtDate(d)] || 0 });
  }

  // ---- 最近 7 天趋势 ----
  const trend = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = fmtDate(addDays(parseDate(today), -i));
    trend.push({ date: d, minutes: calendar[d] || 0 });
  }

  // ---- 任务完成情况 ----
  // 总任务数：从各计划 plan.days 里数（当前计划内容）
  let totalTasks = 0;
  for (const p of plans) {
    try {
      const plan = JSON.parse(p.plan || '{}');
      for (const day of plan.days || []) totalTasks += (day.tasks || []).length;
    } catch { /* skip */ }
  }

  // 今日进度
  let todayTotal = 0;
  for (const p of activePlans) {
    try {
      const plan = JSON.parse(p.plan || '{}');
      const day = (plan.days || []).find((d) => d.date === today);
      todayTotal += (day?.tasks || []).length;
    } catch { /* skip */ }
  }
  const todayDone = checkins.filter((c) => c.date === today && c.status === 'done').length;

  // 近 7 天完成率
  const weekStartStr = fmtDate(addDays(parseDate(today), -6));
  const weekDone = checkins.filter((c) => c.status === 'done' && c.date >= weekStartStr && c.date <= today).length;

  // ---- 计划维度 ----
  const planSummaries = activePlans.map((p) => {
    let tasksCount = 0;
    try {
      const plan = JSON.parse(p.plan || '{}');
      for (const day of plan.days || []) tasksCount += (day.tasks || []).length;
    } catch { /* skip */ }
    const done = checkins.filter((c) => c.goal_id === p.id && c.status === 'done').length;
    return {
      id: p.id,
      title: p.title,
      total: tasksCount,
      done,
      percent: tasksCount ? Math.round((done / tasksCount) * 100) : 0,
    };
  });

  return {
    today,
    streak,
    plans: {
      total: plans.length,
      active: activePlans.length,
    },
    learning: {
      totalMinutes,
      totalHours: round1(totalMinutes / 60),
      ...minutesPair(totalMinutes),
      activeDays: [...minutesByDate.values()].filter((v) => v > 0).length,
    },
    tasks: {
      done: doneCount,
      total: totalTasks,
      percent: totalTasks ? Math.round((doneCount / totalTasks) * 100) : 0,
      todayDone,
      todayTotal,
      weekDone,
    },
    calendar,
    weeks,
    trend,
    planSummaries: planSummaries.sort((a, b) => b.percent - a.percent),
  };
}
