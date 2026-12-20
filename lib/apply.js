// 重排：基于"实际剩余任务队列"，保留任务身份。
//
// 第一轮的问题（验收方指出）：
//   - 按 point_id 筛选后**重新生成**任务，不是装箱原来的待办 →
//     跳过/推迟的任务 index 指向了新内容
//   - 用户手改的小时数被新任务替换
//   - 旧结构（无 point_id）的任务直接丢失
//
// 这一版的规则：
//   1. 每个任务有稳定 id（知识点#类型）。没有 id 的旧任务，用内容哈希兜底。
//   2. 有记录的任务（完成/跳过/推迟）**固定不动**，位置和内容都不变。
//   3. 未完成 / 推迟 / 逾期的任务，作为"待办池"重新装进剩余日子。
//   4. 手改时长跟着任务身份走，不因为重排丢失。
//   5. 旧结构任务优先保留原内容和时长。

import { expandPlan } from './expand.js';
import { buildCalendar, MIN_TASK_HOURS, MAX_TASKS_PER_DAY } from './scheduler.js';
import { round1 } from './schema.js';

export const MIN_LOAD = 0.1;
export const MAX_LOAD = 1.6;

export function clampFactor(factor) {
  const n = Number(factor);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(MAX_LOAD, Math.max(MIN_LOAD, n)) * 10) / 10;
}

/** 旧任务没有 id 时，用内容算一个稳定 id */
function contentKey(task) {
  const raw = String(task?.content || '').trim();
  let h = 0;
  for (let i = 0; i < raw.length; i += 1) h = (h * 31 + raw.charCodeAt(i)) | 0;
  return `c${Math.abs(h).toString(36)}`;
}

/** 取一个任务的稳定 id */
export function taskIdOf(task) {
  return task?.id || task?.task_key || task?.point_id
    ? task.id || task.task_key || `${task.point_id}#${task.kind || 'learn'}`
    : contentKey(task);
}

/**
 * 收集待办：所有"没有记录"的任务。
 *
 * 有记录（done / skipped / pushed）的一律视为已处理，不再重排。
 */
export function collectPending(plan, statusOf, editedHours, fromDate) {
  const pool = [];

  for (const d of plan.days) {
    if (d.date < fromDate) continue;

    (d.tasks || []).forEach((t, i) => {
      const key = `${d.date}#${i}`;
      const status = statusOf.get(key);

      // 有记录的不动
      if (status && status !== 'none') return;

      const id = taskIdOf(t);
      pool.push({
        ...t,
        id,
        // 手改过的时长优先
        estimated_hours: editedHours.get(key) ?? t.estimated_hours,
        origin_date: d.date,
      });
    });
  }

  return pool;
}

/**
 * 按新负荷重排未来的日子。
 *
 * @param {object} plan
 * @param {string} fromDate
 * @param {number} factor    只能 ≤ 1 的方向（减负）
 * @param {object} opts
 * @param {Map} opts.statusOf     `${date}#${index}` → status
 * @param {Map} opts.editedHours  `${date}#${index}` → hours
 */
export function applyScaleLoad(plan, fromDate, factor, opts = {}) {
  const statusOf = opts.statusOf || new Map();
  const editedHours = opts.editedHours || new Map();

  const currentLoad = Number(plan.load_factor) || 1;
  // 负荷只影响"每天排多少"，且不能超过用户写的上限
  const nextLoad = clampFactor(currentLoad * factor);

  /* 1. 待办池（保留原任务身份和手改时长） */
  const pending = collectPending(plan, statusOf, editedHours, fromDate);

  /* 2. 新日历（只到 fromDate 之后） */
  const cal = buildCalendar(plan.goal, nextLoad);
  const future = cal.available.filter((d) => d.date >= fromDate);

  if (future.length === 0) {
    // 没有未来日子了：什么都不改，告知用户
    return {
      ...plan,
      load_factor: nextLoad,
      pending_leftover: pending,
      applied: [
        ...(plan.applied || []),
        { at: new Date().toISOString(), from_date: fromDate, factor: nextLoad, note: '没有剩余日子可重排' },
      ],
    };
  }

  /* 3. 装箱：按原顺序把待办塞进未来日子 */
  const packed = future.map((d) => ({ ...d, tasks: [], used_hours: 0 }));
  const leftovers = [];
  const queue = [...pending];

  for (const day of packed) {
    let used = 0;
    const seen = new Set();

    while (queue.length > 0 && day.tasks.length < MAX_TASKS_PER_DAY) {
      const t = queue[0];
      // 同一天同一任务不重复
      if (seen.has(t.id)) {
        queue.shift();
        continue;
      }
      const h = Math.max(MIN_TASK_HOURS, Number(t.estimated_hours) || MIN_TASK_HOURS);
      if (used + h > day.capacity_hours + 1e-9) break;

      queue.shift();
      day.tasks.push({ ...t, estimated_hours: round1(h), carried: t.origin_date !== day.date });
      seen.add(t.id);
      used = round1(used + h);
    }

    day.used_hours = used;
  }

  leftovers.push(...queue);

  /* 4. 合并：过去的日子 + 有记录的日子原样保留，其余用新排的 */
  const futureByDate = new Map(packed.map((d) => [d.date, d]));

  const days = plan.days.map((d) => {
    if (d.date < fromDate) return d; // 过去完全不动

    // 这一天有没有"有记录的任务"？有的话保留这些任务的位置
    const frozen = [];
    const frozenIdx = new Set();
    (d.tasks || []).forEach((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      if (status && status !== 'none') {
        frozen.push({ ...t, frozen: true, origin_index: i });
        frozenIdx.add(i);
      }
    });

    if (frozen.length > 0) {
      // 有记录的保留原位，其余位置用重排结果填
      const repacked = futureByDate.get(d.date) || { ...d, tasks: [], used_hours: 0 };
      const merged = [...frozen];
      let used = frozen.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0);

      for (const t of repacked.tasks) {
        if (merged.length >= MAX_TASKS_PER_DAY) break;
        if (merged.some((x) => taskIdOf(x) === t.id)) continue;
        const h = Number(t.estimated_hours) || 0;
        if (used + h > d.capacity_hours + 1e-9) continue;
        merged.push(t);
        used = round1(used + h);
      }

      return { ...d, tasks: merged, used_hours: round1(used) };
    }

    const repacked = futureByDate.get(d.date);
    return repacked ? { ...d, tasks: repacked.tasks, used_hours: repacked.used_hours } : { ...d, tasks: [], used_hours: 0 };
  });

  const totalHours = round1(days.reduce((s, d) => s + d.used_hours, 0));
  const capacity = round1(days.reduce((s, d) => s + (d.disabled ? 0 : d.capacity_hours), 0));

  return {
    ...plan,
    load_factor: nextLoad,
    days,
    pending_leftover: leftovers,
    stats: {
      ...plan.stats,
      total_tasks: days.reduce((s, d) => s + d.tasks.length, 0),
      total_hours: totalHours,
      total_capacity: capacity,
      utilization: capacity > 0 ? Math.round((totalHours / capacity) * 100) : 0,
      // 放不下的要如实显示
      carryover_warning: leftovers.length > 0
        ? `还有 ${leftovers.length} 个任务没排下（约 ${round1(leftovers.reduce((s, t) => s + t.estimated_hours, 0))} 小时），可以延长天数或减少任务。`
        : null,
    },
    applied: [
      ...(plan.applied || []),
      {
        at: new Date().toISOString(),
        from_date: fromDate,
        factor: nextLoad,
        carried: pending.length,
        leftover: leftovers.length,
        note: `每日任务量 ×${nextLoad}，${pending.length} 个待办重新分配`,
      },
    ],
  };
}