// 把打卡记录汇总成"可复盘的数字"。
// 这一层不碰 AI：完成率、跳过率、断档天数、按阶段/按星期的分布，
// 全部由代码算准，模型只负责解释这些数字。

import { parseDate, fmtDate, addDays } from './dates.js';

const r1 = (x) => Math.round(x * 10) / 10;

export function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function totalWeeks(plan) {
  return Math.max(1, Math.ceil(plan.goal.total_days / 7));
}

export function weekRange(plan, weekIndex) {
  const start = addDays(parseDate(plan.goal.start_date), (weekIndex - 1) * 7);
  return { start: fmtDate(start), end: fmtDate(addDays(start, 6)) };
}

export function currentWeek(plan) {
  const diff = Math.floor(
    (parseDate(todayISO()).getTime() - parseDate(plan.goal.start_date).getTime()) / 86400000,
  );
  return Math.min(totalWeeks(plan), Math.max(1, Math.floor(diff / 7) + 1));
}

export function buildWeekStats(plan, checkins, weekIndex) {  const marks = new Map();
  for (const c of checkins) marks.set(`${c.date}#${c.task_index}`, c.status);

  const { start, end } = weekRange(plan, weekIndex);
  const today = todayISO();

  // 只看这一周里、真正有任务的学习日
  const days = plan.days.filter(
    (d) => !d.disabled && d.tasks.length > 0 && d.date >= start && d.date <= end,
  );

  // 数据指纹：任务清单 + 每项状态，用来判断周报有没有过期
  const sigParts = [];
  for (const day of days) {
    day.tasks.forEach((task, i) => {
      sigParts.push(`${day.date}#${i}:${marks.get(`${day.date}#${i}`) || 'none'}:${task.content}`);
    });
  }
  const signature = sigParts.join('|');

  let weekTasks = 0;
  let dueTasks = 0;
  let done = 0;
  let skipped = 0;
  let pushed = 0;
  let untouched = 0;
  let plannedHours = 0;
  let doneHours = 0;
  let streak = 0;
  let longestStreak = 0;

  const phases = new Map();
  const weekdays = new Map();

  for (const day of days) {
    const due = day.date <= today;
    let dayDone = 0;
    let dayDue = 0;

    day.tasks.forEach((task, i) => {
      weekTasks++;
      if (!due) return;

      const status = marks.get(`${day.date}#${i}`) || 'none';
      dueTasks++;
      dayDue++;
      plannedHours += task.estimated_hours;

      const p = phases.get(day.phase_name) || { phase: day.phase_name, tasks: 0, done: 0 };
      // 带上日期，前端才能区分"已经过去的日子"和"还没到的日子"——
      // 否则这周只过了 4 天时，周末两天会被误显示成"没做"
      const w = weekdays.get(day.weekday_cn) || {
        weekday: day.weekday_cn,
        date: day.date,
        tasks: 0,
        done: 0,
      };
      p.tasks++;
      w.tasks++;

      if (status === 'done') {
        done++;
        dayDone++;
        doneHours += task.estimated_hours;
        p.done++;
        w.done++;
      } else if (status === 'skipped') {
        skipped++;
      } else if (status === 'pushed') {
        pushed++;
      } else {
        untouched++;
      }

      phases.set(day.phase_name, p);
      weekdays.set(day.weekday_cn, w);
    });

    if (due && dayDue > 0) {
      if (dayDone === 0) {
        streak++;
        longestStreak = Math.max(longestStreak, streak);
      } else {
        streak = 0;
      }
    }
  }

  return {
    week_index: weekIndex,
    signature,
    week_start: start,
    week_end: end,
    week_tasks: weekTasks,
    due_tasks: dueTasks,
    done,
    skipped,
    pushed,
    untouched,
    completion_rate: dueTasks ? Math.round((done / dueTasks) * 100) / 100 : 0,
    skip_rate: dueTasks ? Math.round((skipped / dueTasks) * 100) / 100 : 0,
    planned_hours: r1(plannedHours),
    done_hours: r1(doneHours),
    longest_miss_streak: longestStreak,
    by_phase: [...phases.values()].map((p) => ({
      ...p,
      rate: p.tasks ? Math.round((p.done / p.tasks) * 100) / 100 : 0,
    })),
    by_weekday: [...weekdays.values()].map((w) => ({
      ...w,
      rate: w.tasks ? Math.round((w.done / w.tasks) * 100) / 100 : 0,
    })),
    // 今天日期，前端用来把"还没到的日子"画成灰色
    today: fmtDate(new Date()),
  };
}

// 规则兜底：模型没给动作时，按数据给一个可执行建议。
// 关键是要分清两种"没完成"：
//   - 大量任务根本没标记 → 人没来，减负没用，应该先解决"打开它"的问题
//   - 以"跳过"为主 → 任务排太满，减负才是对的
export function deriveAction(stats) {
  if (!stats.due_tasks) return null;

  const rate = stats.completion_rate;
  if (rate >= 0.75) return null;

  const idleRatio = stats.untouched / stats.due_tasks;
  if (idleRatio > 0.5) return null;

  if (stats.skip_rate < 0.15) return null;

  const factor = rate < 0.4 ? 0.7 : rate < 0.6 ? 0.8 : 0.9;

  return {
    type: 'scale_load',
    factor,
    reason: `跳过率 ${Math.round(stats.skip_rate * 100)}%，每日任务量降到 ${Math.round(factor * 100)}% 更可持续。`,
  };
}
