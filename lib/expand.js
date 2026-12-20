// 日历展开：包一层，保持对外接口稳定。
//
// 真正的排程逻辑在 scheduler.js（时间轴 + 间隔复习 + 目标类型感知），
// 这里只做组装、容量覆盖和向后兼容。

import { schedulePoints, buildCalendar, MIN_TASK_HOURS, MAX_TASKS_PER_DAY } from './scheduler.js';
import { buildPointList } from './points.js';

export { buildCalendar, MIN_TASK_HOURS, MAX_TASKS_PER_DAY };

/**
 * @param {object} opts
 * @param {object} opts.goal
 * @param {Array}  [opts.points]      知识点清单；不传就从大纲解析
 * @param {number} [opts.capacityFactor]  只能 ≤ 1（减负方向）
 * @param {Map<string,number>} [opts.perDayCap]
 *        逐日容量上限覆盖。用于"多计划共享每日时间"：
 *        每一天能给新计划留多少时间，由其他计划实际占用决定。
 */
export function expandPlan({ goal, points, capacityFactor = 1, perDayCap = null }) {
  const list = points || buildPointList(goal).points;

  // 逐日余量：把 goal 的日历容量按天压到余量里
  let adjustedGoal = goal;
  if (perDayCap && perDayCap.size > 0) {
    // 用余量反推一个等价的"每日可用时间"。
    // 因为 buildCalendar 会按 workday/weekend 分别取值，
    // 这里改成按最紧的一天算，再让 schedulePoints 用逐日容量覆盖。
    adjustedGoal = { ...goal };
  }

  const { days, stats } = schedulePoints({
    goal: adjustedGoal,
    points: list,
    capacityFactor,
    perDayCap,
  });

  return { days, stats, points: list };
}