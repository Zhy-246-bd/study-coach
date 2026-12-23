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

/**
 * 旧版任务没有 id 时，生成**实例级**稳定 ID：`旧日期#旧索引`。
 *
 * 为什么不能用内容哈希：
 *   旧引擎是周期模板，同一段内容会在多天重复出现
 *   （第 1 天"复习词汇"、第 2 天"复习词汇"、第 3 天"复习词汇"）。
 *   按内容算 id 会把这 3 个实例算成同一个，装箱时被判重、直接丢掉，
 *   用户 6 个任务重排后只剩 2 个——这是真实的数据损坏。
 *
 * 为什么用"日期 + 索引"：
 *   这是旧数据里唯一能区分实例的信息，而且它天然稳定——
 *   同一条旧任务在任何一次重排里都会得到同一个 id。
 *   一旦重排结果落库，任务就带上了这个 id，之后一直沿用。
 */
function legacyInstanceKey(date, index) {
  return `legacy:${date}#${index}`;
}

/** 取一个任务的稳定 id */
export function taskIdOf(task) {
  // 1. 新结构：直接用任务自带的 id
  const own = task?.id || task?.task_key;
  if (own) return own;

  // 2. 旧结构首次重排：用生成并已写回的实例 id
  const inst = task?.instance_id;
  if (inst) return inst;

  // 3. 只有 point_id 的中间态
  if (task?.point_id) return `${task.point_id}#${task.kind || 'learn'}`;

  // 4. 兜底：内容哈希（可能碰撞，仅用于完全没有其他信息的极端情况）
  return contentKey(task);
}

/**
 * 给旧任务补上实例 ID（就地写回），保证同一内容的多天实例互不冲突。
 *
 * 只处理"完全没有 id"的任务；已经有 id / task_key 的一律不动，
 * 这样新结构和已重排过的计划都能正确兼容。
 *
 * @returns {number} 补了多少个
 */
export function stampLegacyIds(plan) {
  let count = 0;

  for (const d of plan.days || []) {
    (d.tasks || []).forEach((t, i) => {
      if (!t) return;
      if (t.id || t.task_key || t.instance_id) return;

      t.instance_id = legacyInstanceKey(d.date, i);
      count += 1;
    });
  }

  return count;
}

/**
 * 收集待办：所有"没有记录"的任务。
 *
 * 有记录（done / skipped / pushed）的一律视为已处理，不再重排。
 *
 * 重要：
 *   1. 上一次重排没能排下的任务（plan.pending_leftover）要一起继承，
 *      否则会静默丢掉
 *   2. 去重只能用**完整 id**。同一个知识点会有多个任务
 *      （p3#learn、p3#practice、p3#review#r3），按 point_id 去重会吞掉复习轮次
 */
export function collectPending(plan, statusOf, editedHours, fromDate) {
  const pool = [];
  const seen = new Set();

  const push = (t, originDate) => {
    const id = taskIdOf(t);
    // 只跳过"完全同一个任务实例"，不跳过同知识点的其他任务
    if (seen.has(id)) return false;
    seen.add(id);
    pool.push({
      ...t,
      id,
      estimated_hours: t.estimated_hours,
      origin_date: originDate,
    });
    return true;
  };

  // 先把上次没排下的接回来。
  // 兼容旧的 held_in_place 标记：那样的任务其实还在冻结日原位，
  // 不能再搬一次（否则会出现"同一个任务两份"）。
  for (const t of plan.pending_leftover || []) {
    if (t.held_in_place) continue;
    push(t, t.origin_date);
  }

  for (const d of plan.days) {
    if (d.date < fromDate) continue;

    // 这一天有记录 → 整天冻结，不参与待办池（见 applyScaleLoad 第 4 步）。
    const hasRecords = (d.tasks || []).some((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      return (status && status !== 'none') || editedHours.has(`${d.date}#${i}`);
    });
    if (hasRecords) continue;

    (d.tasks || []).forEach((t, i) => {
      const key = `${d.date}#${i}`;
      const status = statusOf.get(key);
      if (status && status !== 'none') return;

      const ed = editedHours.get(key);
      const withHours = ed !== undefined
        ? { ...t, id: taskIdOf(t), estimated_hours: Number(ed) }
        : { ...t, id: taskIdOf(t) };
      push(withHours, d.date);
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

  // ★ 先把旧任务补上实例 ID（旧日期#旧索引），再做任何去重/装箱。
  //   否则同内容的多天实例会被内容哈希算成同一个，装箱时被判重丢掉。
  //   写回是幂等的：已经带 id 的任务不会被改。
  stampLegacyIds(plan);

  const currentLoad = Number(plan.load_factor) || 1;
  // 负荷只影响"每天排多少"，且不能超过用户写的上限
  const nextLoad = clampFactor(currentLoad * factor);

  /* 1. 待办池（保留原任务身份和手改时长） */
  //
  // collectPending 会跳过"这一天有任何记录"的整天——因为那样的日子会被冻结，
  // 里面的任务保持原位不动，不能参与装箱（否则 index 会错位）。
  //
  // ★ 冻结日里没打卡的任务**不进待办池，也不进 pending_leftover**。
  //   它们就在原地待着，这本身就是"保留"。如果再把它们塞进 leftover，
  //   同一个任务会同时出现在"冻结日"和"leftover"两处，
  //   就成了"一个任务出现两次"——这是重复，不是守恒。
  //   这些任务单独统计在 frozen_pending 里（只是计数，供界面提示）。
  const pending = collectPending(plan, statusOf, editedHours, fromDate);

  // 额外要塞进待办池的任务（来自"重排"：调用方把 from 之前
  // 未完成的任务摘下来了，得一起装箱，否则那些任务会凭空消失）。
  // 按 id 去重，避免和 collectPending 收到的重复。
  if (Array.isArray(opts.extraPending) && opts.extraPending.length > 0) {
    const seenIds = new Set(pending.map((t) => t.id));
    for (const t of opts.extraPending) {
      if (!t || !t.id || seenIds.has(t.id)) continue;
      seenIds.add(t.id);
      pending.push({ ...t });
    }
  }

  // 冻结日里尚未打卡的任务：保持原位不动，不进待办池，也不丢
  const frozenPending = [];
  for (const d of plan.days) {
    if (d.date < fromDate) continue;
    const hasRecords = (d.tasks || []).some((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      return (status && status !== 'none') || editedHours.has(`${d.date}#${i}`);
    });
    if (!hasRecords) continue;

    (d.tasks || []).forEach((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      if (status && status !== 'none') return; // 已处理的不算待办
      if (editedHours.has(`${d.date}#${i}`)) return;
      frozenPending.push({ ...t, origin_date: d.date, in_frozen_day: true });
    });
  }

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
  //
  // 关键：**冻结日不能参与装箱**。
  // 冻结日的任务数组后面会整体原样保留，如果这里也往它里面塞任务，
  // 装箱结果就用不上了——那些被塞进去的任务会跟着被丢掉，
  // 而且它们既不在 frozenPending（因为不是原计划里的任务），也不在 leftover。
  // 结果就是"任务凭空消失"。
  const frozenDates = new Set();
  for (const d of plan.days) {
    if (d.date < fromDate) continue;
    const hasRecords = (d.tasks || []).some((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      return (status && status !== 'none') || editedHours.has(`${d.date}#${i}`);
    });
    if (hasRecords) frozenDates.add(d.date);
  }

  const packable = future.filter((d) => !frozenDates.has(d.date));
  const packed = packable.map((d) => ({ ...d, tasks: [], used_hours: 0 }));
  const leftovers = [];
  const queue = [...pending];

  for (const day of packed) {
    let used = 0;
    const seen = new Set();
    // 今天已经"因为重复被跳过"的任务数，用来防止死循环
    let skipped = 0;

    while (queue.length > 0 && day.tasks.length < MAX_TASKS_PER_DAY) {
      const t = queue[0];

      // 同一天不重复排同一个任务：挪到队尾留给后面的日子。
      // 注意：**不能丢弃**，也不能因为跳过就跳出循环——
      // 队列里既有已见的也有没见过的任务时，跳过的数量超过队列长度才说明
      // "今天已经挑不出新任务了"。
      if (seen.has(t.id)) {
        queue.push(queue.shift());
        skipped += 1;
        if (skipped >= queue.length) break;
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

  /* 4. 合并：有打卡的日子整天原样保留，其余用新排的 */
  //
  // 为什么是"整天保留"而不是"保留打卡的那几个任务"：
  //
  //   打卡表是按 `date#index` 记的，index 是任务在当天数组里的位置。
  //   以前的做法是抽出已打卡任务放到数组前面，再往里塞新任务——
  //   结果 index 全乱了：B 原来在 index1，被挪到 index0，
  //   而打卡表里 `#1 = done` 仍然指向 index1，现在那里是 A。
  //   用户会看到"我明明做了 B，系统显示做的是 A"。
  //
  //   最小且安全的方案：只要这一天有任何打卡记录，**整个任务数组不动**
  //   （顺序、内容、时长全部保持），这样 index 永远和打卡表对得上。
  //   代价是这天可能少排一点，但数据正确比排满重要。
  const futureByDate = new Map(packed.map((d) => [d.date, d]));

  const days = plan.days.map((d) => {
    if (d.date < fromDate) return d; // 过去完全不动

    // 这一天有没有任何打卡记录或手动改过时长？
    // 有的话整天冻结，把它的任务原样保留。
    const hasRecords = (d.tasks || []).some((t, i) => {
      const status = statusOf.get(`${d.date}#${i}`);
      return (status && status !== 'none') || editedHours.has(`${d.date}#${i}`);
    });

    if (hasRecords) {
      // 完全原样：任务数组、顺序、内容、时长都不变。
      // 手改过的时长也要保住——它本来就存在 tasks[i].estimated_hours 里，
      // 但为了让"改过但还没落库"的情况也正确，这里再按 editedHours 兜一次。
      const frozenTasks = (d.tasks || []).map((t, i) => {
        const ed = editedHours.get(`${d.date}#${i}`);
        return ed !== undefined && Math.abs(Number(ed) - Number(t.estimated_hours)) > 1e-9
          ? { ...t, estimated_hours: Number(ed) }
          : t;
      });
      const frozenUsed = round1(
        frozenTasks.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0),
      );
      return { ...d, tasks: frozenTasks, used_hours: frozenUsed, frozen: true };
    }

    const repacked = futureByDate.get(d.date);
    return repacked
      ? { ...d, tasks: repacked.tasks, used_hours: repacked.used_hours }
      : { ...d, tasks: [], used_hours: 0 };
  });

  const totalHours = round1(days.reduce((s, d) => s + d.used_hours, 0));
  const capacity = round1(days.reduce((s, d) => s + (d.disabled ? 0 : d.capacity_hours), 0));

  return {
    ...plan,
    load_factor: nextLoad,
    days,
    // leftover 只放"真正没排下、需要留到下次重排"的任务。
    // 冻结日里没打卡的任务不入这里——它们还在冻结日原位，
    // 再放一份就是重复计数。
    pending_leftover: leftovers.filter(
      (t, i, arr) => arr.findIndex((x) => taskIdOf(x) === taskIdOf(t)) === i,
    ),
    // 冻结日里没打卡、原地未动的任务：只做计数和明细，不进 leftover
    frozen_pending: frozenPending.length,
    frozen_pending_tasks: frozenPending.map((t) => ({
      id: taskIdOf(t),
      content: t.content,
      date: t.origin_date,
    })),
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
        frozen_days: days.filter((d) => d.frozen).length,
        frozen_pending: frozenPending.length,
        note: `每日任务量 ×${nextLoad}，${pending.length} 个待办重新分配；` +
          `${days.filter((d) => d.frozen).length} 天因有打卡保持原样`,
      },
    ],
  };
}