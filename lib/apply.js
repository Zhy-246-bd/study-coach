// 把周报的建议真正落到计划上。
// 关键：这一步不调用模型——用原有模板、按新的"每日负荷"重新装箱，
// 所以结果可复现、可解释，也不会因为模型随机性把计划改乱。
//
// 注意：减负压的是"每天排多少"，不是"每个任务多长"。
// 如果只压缩单个任务时长，装箱器反而会往同一天塞更多任务，总量不降反升。

import { expandPlan } from './expand.js';
import { round1 } from './schema.js';

export const MIN_LOAD = 0.1;
export const MAX_LOAD = 1.6;

export function clampFactor(factor) {
  const n = Number(factor);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(MAX_LOAD, Math.max(MIN_LOAD, n)) * 10) / 10;
}

export function applyScaleLoad(plan, fromDate, factor) {
  const currentLoad = Number(plan.load_factor) || 1;
  const nextLoad = clampFactor(currentLoad * factor);

  const rebuilt = expandPlan({
    goal: plan.goal,
    phases: plan.phases,
    allocations: plan.allocations,
    templates: plan.templates,
    capacityFactor: nextLoad,
  });

  // 已经过去的日子保持原样，只替换 fromDate 及之后的部分
  const kept = plan.days.filter((d) => d.date < fromDate);
  const replaced = rebuilt.days.filter((d) => d.date >= fromDate);
  const days = [...kept, ...replaced];

  const totalHours = round1(days.reduce((s, d) => s + d.used_hours, 0));
  const capacity = round1(
    days.reduce((s, d) => s + (d.disabled ? 0 : d.capacity_hours), 0),
  );

  return {
    ...plan,
    load_factor: nextLoad,
    days,
    stats: {
      ...plan.stats,
      total_tasks: days.reduce((s, d) => s + d.tasks.length, 0),
      total_hours: totalHours,
      total_capacity: capacity,
      utilization: capacity > 0 ? Math.round((totalHours / capacity) * 100) : 0,
    },
    applied: [
      ...(plan.applied || []),
      {
        at: new Date().toISOString(),
        from_date: fromDate,
        factor: nextLoad,
        note: `每日任务量 ×${nextLoad}`,
      },
    ],
  };
}

