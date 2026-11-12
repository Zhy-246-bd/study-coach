// 日历展开 + 任务装箱。
// 这是整个引擎里最"工程"的一层：模型只给"节奏模板"，具体落在哪天、会不会超时，
// 全部由这里确定性计算。

import {
  parseDate, fmtDate, addDays, isoWeekday, WEEKDAY_CN,
} from './dates.js';
import { round1 } from './schema.js';

const EPS = 1e-9;

// 每天真实可用时长打 95 折做 buffer，向下取整（宁可少排，不可超排）。
// capacityFactor 用来"减负"：<1 表示每天少排一点。
export function buildCalendar(goal, capacityFactor = 1) {
  const start = parseDate(goal.start_date);
  const disabledWeekdays = new Set(goal.disabled_weekdays);
  const disabledDates = new Set(goal.disabled_dates);

  const days = [];
  for (let i = 0; i < goal.total_days; i++) {
    const date = addDays(start, i);
    const iso = fmtDate(date);
    const weekday = isoWeekday(date);
    const disabled = disabledWeekdays.has(weekday) || disabledDates.has(iso);
    const available = weekday >= 6 ? goal.weekend_hours : goal.workday_hours;
    const capacity = Math.max(
      0.5,
      Math.floor(available * 0.95 * capacityFactor * 10 + 1e-9) / 10,
    );

    days.push({
      date: iso,
      weekday,
      weekday_cn: WEEKDAY_CN[weekday],
      disabled,
      available_hours: round1(available),
      capacity_hours: round1(capacity),
    });
  }

  return { days, available: days.filter((d) => !d.disabled) };
}

// 把一个阶段的模板"无限循环"成任务流，再按天装箱。
function makeTaskStream(template, phase) {
  let ci = 0;
  let ti = 0;
  let cycle = 1;

  return () => {
    if (ti >= template.days[ci].tasks.length) {
      ti = 0;
      ci = (ci + 1) % template.days.length;
      if (ci === 0) cycle++;
    }
    const t = template.days[ci].tasks[ti++];
    return { ...t, phase_name: phase.phase_name, cycle };
  };
}

export function expandPlan({ goal, phases, allocations, templates, capacityFactor = 1 }) {
  const cal = buildCalendar(goal, capacityFactor);

  const stats = {
    spill_events: 0,
    clamped_tasks: 0,
    dropped_tasks: 0,
    deduped_tasks: 0,
    empty_days: 0,
    total_tasks: 0,
    total_hours: 0,
    total_capacity: 0,
    utilization: 0,
  };

  // 先标记"每个可用日属于哪个阶段"——阶段是按可用学习日切的，不是按自然日。
  const phaseOfDate = new Map();
  let cursor = 0;
  for (let p = 0; p < phases.length; p++) {
    for (let k = 0; k < allocations[p]; k++) {
      phaseOfDate.set(cal.available[cursor + k].date, p);
    }
    cursor += allocations[p];
  }

  const streams = phases.map((ph, i) => makeTaskStream(templates[i], ph));
  const queues = phases.map(() => []);
  const days = [];

  for (const d of cal.days) {
    const p = phaseOfDate.get(d.date);

    // 禁用日：照样输出，只是没有任务（这样计划长度才等于总天数）
    if (p === undefined) {
      days.push({ ...d, phase_name: null, used_hours: 0, tasks: [] });
      continue;
    }

    const queue = queues[p];
    const nextTask = streams[p];
    const placed = [];
    let used = 0;

    // 能塞就塞，塞不下就留给下一天；同一天里重复的任务直接丢掉
    let guard = 0;
    for (;;) {
      if (++guard > 200) break;
      if (queue.length === 0) queue.push(nextTask());
      const t = queue[0];
      if (placed.some((p) => p.content === t.content)) {
        queue.shift();
        stats.deduped_tasks++;
        continue;
      }
      if (used + t.estimated_hours <= d.capacity_hours + EPS) {
        queue.shift();
        placed.push({ ...t });
        used += t.estimated_hours;
      } else {
        break;
      }
    }

    // 单个任务都比当天容量大：截断到上限，别让这天空着
    if (placed.length === 0 && queue.length > 0) {
      const t = queue.shift();
      const h = Math.max(0.5, Math.min(t.estimated_hours, d.capacity_hours));
      placed.push({ ...t, estimated_hours: round1(h), clamped: true });
      used = h;
      stats.clamped_tasks++;
    }

    if (queue.length > 0 && placed.length > 0) stats.spill_events++;
    if (placed.length === 0) stats.empty_days++;

    stats.total_tasks += placed.length;
    stats.total_hours += used;
    stats.total_capacity += d.capacity_hours;

    days.push({
      ...d,
      phase_name: phases[p].phase_name,
      used_hours: round1(used),
      tasks: placed,
    });
  }

  // 阶段结束时没排完的尾巴
  for (const q of queues) stats.dropped_tasks += q.length;

  stats.utilization = stats.total_capacity > 0
    ? Math.round((stats.total_hours / stats.total_capacity) * 100)
    : 0;

  return { days, stats };
}
