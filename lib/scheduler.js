// 排程核心 v3：时间轴倒推 + 多轮间隔复习 + 目标类型感知。
//
// v2 遗留并在这版修掉的问题：
//   1. 60 天计划只有前 18 天有任务，后 42 天空置 —— 学完知识点就没有后续了
//   2. 阶段检查排在第一天，那时该阶段还没学完
//   3. 没有多轮间隔复习（只有一轮"复盘"）
//   4. 任务文案一律"看讲义/基础题8道/错题复盘"，技能和项目类目标不合适
//   5. suggested_hours / priority 没有真正进入调度
//   6. 天的 phase_name 为空
//
// v3 的思路：
//   - 时间轴分三段：学习期（学知识）→ 巩固期（间隔复习）→ 冲刺期（综合检查）
//   - 复习有多个间隔：次日、3 天后、7 天后，对应"间隔重复"
//   - 阶段检查必须等该阶段内容学过至少 60% 才能出现
//   - 任务文案由目标类型决定（考试=做题，技能=写代码/做出来，项目=实现模块）
//   - 知识点权重 = AI 建议时长 × 优先级 × 薄弱点 × 难度

import { parseDate, fmtDate, addDays, isoWeekday, WEEKDAY_CN } from './dates.js';
import { round1 } from './schema.js';

const EPS = 1e-9;

export const MAX_TASKS_PER_DAY = 4;
export const MIN_TASK_HOURS = 0.2;

/** 间隔复习的轮次：距首次学习的天数 → 轮次名 */
export const REVIEW_ROUNDS = [
  { gap: 1, round: 1, label: '次日回顾' },
  { gap: 3, round: 2, label: '三天巩固' },
  { gap: 7, round: 3, label: '一周回看' },
  { gap: 14, round: 4, label: '两周夯实' },
  { gap: 21, round: 5, label: '三周查漏' },
];

/**
 * 锚点回顾：不管计划多长，这些位置的"相对时刻"都要有回顾。
 *
 * 这是修"内容少的长计划后半程全空"的关键：
 * 以前复习只在学完后的固定间隔内发生，学完就没了，
 * 60 天计划 1 月 9 日学完，之后 50 天全空。
 *
 * 现在按"距截止还有多久"倒着锚定：
 *   截止前 1/2、1/3、1/4 的位置，以及最后几天，都会安排精选回顾。
 */
const ANCHOR_FRACTIONS = [0.5, 1 / 3, 0.25, 0.12];

/* ---------------- 日历 ---------------- */

export function buildCalendar(goal, capacityFactor = 1) {
  const start = parseDate(goal.start_date);
  const disabledWeekdays = new Set(goal.disabled_weekdays || []);
  const disabledDates = new Set(goal.disabled_dates || []);

  const clamped = Math.min(1, Math.max(0.1, Number(capacityFactor) || 1));

  const days = [];
  for (let i = 0; i < goal.total_days; i += 1) {
    const date = addDays(start, i);
    const iso = fmtDate(date);
    const weekday = isoWeekday(date);
    const disabled = disabledWeekdays.has(weekday) || disabledDates.has(iso);
    const available = weekday >= 6 ? goal.weekend_hours : goal.workday_hours;

    const raw = available * 0.95 * clamped;
    const capacity = Math.max(MIN_TASK_HOURS, Math.floor(raw * 10 + 1e-9) / 10);

    days.push({
      date: iso,
      weekday,
      weekday_cn: WEEKDAY_CN[weekday],
      disabled,
      available_hours: round1(available),
      capacity_hours: round1(capacity),
      phase_name: null,
    });
  }

  return { days, available: days.filter((d) => !d.disabled) };
}

/* ---------------- 任务文案：按目标类型 ---------------- */

function truncate(s, n) {
  const str = String(s);
  return str.length <= n ? str : `${str.slice(0, n - 1)}…`;
}

/**
 * 按目标类型给知识点配三阶段的具体动作。
 *
 * 这是修"技能/项目也套考试模板"的地方：
 * 技能类要写"写一个脚本/跑通/存成 CSV"，项目类要"实现某模块/联调"。
 */
function actionsFor(goalType, point, ability) {
  const topic = point.label || point.title;
  const num = point.num ? `${point.num} ` : '';
  const beginner = (Number(ability) || 3) <= 2;

  const byType = {
    exam: {
      learn: `看讲义：${topic}`,
      practice: `做 8 道${topic}的基础题`,
      review: `重做${topic}错题`,
      transfer: `用${topic}解一道综合题`,
      check: '限时做一套综合卷',
    },
    skill: {
      learn: `${topic}：查资料并照着敲一遍示例`,
      practice: `独立写一遍${topic}的代码，跑通`,
      review: `不看资料重写${topic}，卡住的地方记下来`,
      transfer: `把${topic}用到自己的脚本里`,
      check: '从零写一个完整的小工具',
    },
    cert: {
      learn: `过一遍${topic}考点`,
      practice: `做${topic}的专项题 10 道`,
      review: `整理${topic}的易错点`,
      transfer: `做${topic}的真题模块`,
      check: '模拟一套完整真题',
    },
    project: {
      learn: `${topic}：确定要做什么、怎么验收`,
      practice: `实现${topic}这一块`,
      review: `检查${topic}的边界情况，补测试`,
      transfer: `把${topic}和已有部分接起来`,
      check: '端到端跑一遍整个流程',
    },
    other: {
      learn: `学习${topic}`,
      practice: `练习${topic}`,
      review: `回顾${topic}`,
      transfer: `把${topic}用起来`,
      check: '整体检查一遍',
    },
  };

  const a = byType[goalType] || byType.other;

  return {
    learn: truncate(num + a.learn, 46),
    practice: truncate(num + a.practice, 46),
    review: truncate(num + a.review, 46),
    transfer: truncate(num + a.transfer, 46),
    check: a.check,
    // 初学者给更细的提示
    hint: beginner ? '先照着做，别急着理解全部' : '',
  };
}

/* ---------------- 知识点权重 ---------------- */

/**
 * 算每个知识点的权重。权重越大，安排的轮次越多、时长越长。
 *
 * 来源：
 *   - AI 建议时长 suggested_hours
 *   - AI 优先级 aiPriority
 *   - 用户标的薄弱点
 *   - 知识点在清单里的位置（靠后的通常是综合内容，略重）
 */
function weightOf(point, goal, index, total) {
  const weakList = (goal.weak_points || []).map((s) => String(s).trim()).filter(Boolean);
  const label = `${point.label || ''}${point.title}${point.chapter}`;
  const isWeak = weakList.some((w) => label.includes(w));

  const prioMap = { high: 1.35, medium: 1, low: 0.8 };
  const prioW = prioMap[point.aiPriority] || 1;

  // AI 建议时长：以中位数归一，避免个别异常值把整份计划拉偏
  let aiW = 1;
  if (Number.isFinite(point.suggested_hours) && point.suggested_hours > 0) {
    aiW = Math.min(1.4, Math.max(0.7, point.suggested_hours));
  }

  const weakW = isWeak ? 1.5 : 1;
  const tailW = index >= total * 0.75 ? 1.1 : 1;

  return {
    weight: round1(aiW * prioW * weakW * tailW),
    isWeak,
  };
}

/* ---------------- 时间轴分段 ---------------- */

/**
 * 把可用日切成三段：学习期 / 巩固期 / 冲刺期。
 *
 * 比例按可用日数自适应：
 *   - 短计划（≤10 天）：学习 70%，巩固 20%，冲刺 10%
 *   - 长计划：学习 55%，巩固 30%，冲刺 15%
 *
 * 冲刺期至少留 1 天（考前综合），但计划很短时不强留。
 */
function splitPhases(availableDays) {
  const n = availableDays.length;
  if (n === 0) return { learn: 0, consolidate: 0, sprint: 0 };

  let sprint = n >= 5 ? Math.max(1, Math.round(n * 0.15)) : 0;
  let consolidate = n >= 6 ? Math.max(1, Math.round(n * (n > 12 ? 0.3 : 0.2))) : 0;
  // 至少 1 天学习期
  const learn = Math.max(1, n - sprint - consolidate);

  // 如果学习期被挤没了，先砍巩固
  if (learn + sprint + consolidate > n) {
    consolidate = Math.max(0, n - learn - sprint);
  }

  return {
    learn: Math.min(learn, n),
    consolidate,
    sprint,
  };
}

/* ---------------- 主排程 ---------------- */

export function schedulePoints({ goal, points, capacityFactor = 1, perDayCap = null }) {
  const cal = buildCalendar(goal, capacityFactor);

  // 逐日容量覆盖：多计划共享每日时间时，某些天可能一点余量都没有。
  // 那几天必须排 0，不能因为"平均下来够"就硬塞任务。
  let available = cal.available;
  if (perDayCap && perDayCap.size > 0) {
    const capped = [];
    for (const d of cal.days) {
      const room = perDayCap.get(d.date);
      if (room !== undefined) {
        const c = Number(room) || 0;
        // 余量不足一个最小任务时长时，这天就当没有容量
        const capacity = c >= MIN_TASK_HOURS ? Math.floor(c * 10 + 1e-9) / 10 : 0;
        capped.push({ ...d, capacity_hours: capacity, capped_by_budget: true });
      } else {
        capped.push(d);
      }
    }
    available = capped.filter((d) => !d.disabled && d.capacity_hours >= MIN_TASK_HOURS);
  }

  const emptyResult = (msg) => ({
    days: cal.days.map((d) => ({ ...d, used_hours: 0, tasks: [] })),
    stats: {
      total_tasks: 0,
      total_hours: 0,
      total_capacity: 0,
      utilization: 0,
      empty_days: 0,
      coverage: {
        total: points.length, covered: 0, rate: 0, learned: 0, practiced: 0, reviewed: 0,
        missing: points.map((p) => ({ id: p.id, title: p.label || p.title })),
        noPractice: [], noReview: [],
      },
      capacity_warning: msg,
    },
    points,
  });

  if (available.length === 0) return emptyResult('没有可用学习日：所有日期都被禁用。');

  const n = available.length;
  const split = splitPhases(available);
  const totalCapacity = available.reduce((s, d) => s + d.capacity_hours, 0);

  /* 1. 每个知识点算权重 → 决定学习时长和目标复习轮数 */
  const weeks = Math.max(1, Math.round(n / 7));
  const weighted = points.map((p, i) => {
    const { weight, isWeak } = weightOf(p, goal, i, points.length);
    // 长计划多复习几轮，短计划少复习
    let rounds = weeks >= 4 ? 3 : weeks >= 2 ? 2 : 1;
    if (isWeak) rounds = Math.min(3, rounds + 1);
    return { point: p, index: i, weight, isWeak, rounds };
  });

  const weightSum = weighted.reduce((s, w) => s + w.weight, 0) || 1;

  /* 2. 学习期每天推进知识点 */
  const learnEndIdx = Math.min(n - 1, split.learn - 1);
  const sprintStartIdx = Math.max(learnEndIdx + 1, n - split.sprint);

  // 单个任务不能超过最小日容量的 70%——否则日子长一点就会"排不下"，
  // 整个计划变成空白（这是 v3 初版踩过的坑）
  const minDayCap = Math.min(...available.map((d) => d.capacity_hours));
  const taskCap = Math.max(MIN_TASK_HOURS, round1(minDayCap * 0.7));

  // 每个知识点的状态
  const cycles = weighted.map((w, i) => {
    const raw = (totalCapacity / weightSum) * w.weight * 0.55; // 学习占 55%
    const baseHours = Math.max(MIN_TASK_HOURS, round1(Math.min(taskCap, raw)));
    return {
      ...w,
      stage: i < points.length * 0.4 ? 0 : i < points.length * 0.8 ? 1 : 2,
      actions: actionsFor(goal.goal_type, w.point, goal.ability),
      learnDay: -1,
      practiceDay: -1,
      reviewRounds: [], // 已完成的复习轮次
      done: 0,
      targetRounds: w.rounds,
      baseHours,
      transferDone: false,
    };
  });

  /* 3. 逐日排 */

  const byDate = new Map();
  const taskSeq = new Map(); // pointId → 已排的任务数，用于生成稳定 id

  const nextId = (cycle, kind) => {
    const key = `${cycle.point.id}#${kind}`;
    const cnt = (taskSeq.get(key) || 0) + 1;
    taskSeq.set(key, cnt);
    return cnt === 1 ? key : `${key}#r${cnt}`;
  };

  const push = (slot, cycle, kind, content, hours, extra = {}) => {
    const h = Math.max(MIN_TASK_HOURS, round1(hours));
    if (slot.used + h > slot.day.capacity_hours + EPS) return null;
    if (slot.tasks.length >= MAX_TASKS_PER_DAY) return null;

    const task = {
      id: nextId(cycle, kind),
      kind,
      content: truncate(content, 46),
      estimated_hours: h,
      priority: cycle.isWeak ? 'high' : 'medium',
      point_id: cycle.point.id,
      point_title: cycle.point.title,
      point_num: cycle.point.num || '',
      stage: cycle.stage,
      phase_name: slot.day.phase_name,
      ...extra,
    };
    slot.tasks.push(task);
    slot.used = round1(slot.used + h);
    return task;
  };

  /* --- 学习期 --- */
  let cursor = 0;

  // 先把每天都建好 slot 和阶段名，后面的巩固/冲刺期才能往里放东西
  for (let di = 0; di < n; di += 1) {
    const day = available[di];
    const inSprint = di >= sprintStartIdx;
    const inLearn = di <= learnEndIdx;

    day.phase_name = inSprint ? '考前冲刺' : inLearn ? '知识学习' : '间隔巩固';
    byDate.set(day.date, { day, tasks: [], used: 0 });
  }

  for (let di = 0; di < n; di += 1) {
    const day = available[di];
    const inLearn = di <= learnEndIdx;
    const slot = byDate.get(day.date);

    if (inLearn) {
      // 每天推进几个新知识点：按当天容量算，但不无限推。
      // 以前固定 1 个，导致学习期 8 天只能覆盖 8 个点，
      // 有 10 个知识点时最后 2 个永远排不上。
      const learnH = cycles[cursor]?.baseHours || 1;
      const maxNew = Math.max(1, Math.min(3, Math.floor(day.capacity_hours / Math.max(0.3, learnH))));
      let newToday = 0;

      while (cursor < cycles.length && newToday < maxNew) {
        const c = cycles[cursor];
        const learnH = c.baseHours;
        const practiceH = round1(c.baseHours * 0.8);

        const added = push(slot, c, 'learn', c.actions.learn, learnH, { phase_name: '知识学习' });
        if (!added) break;

        c.learnDay = di;
        c.done = Math.max(c.done, 1);

        // 当天有余量就练（这是"学完立刻用"，不是抢跑）
        if (slot.used + practiceH <= day.capacity_hours + EPS && slot.tasks.length < MAX_TASKS_PER_DAY) {
          push(slot, c, 'practice', c.actions.practice, practiceH, { phase_name: '知识学习' });
          c.practiceDay = di;
          c.done = Math.max(c.done, 2);
        }

        cursor += 1;
        newToday += 1;
      }
    }

    // 不管哪个阶段，都把"到期的复习"和"到期的练习"补上
    for (const c of cycles) {
      if (slot.tasks.length >= MAX_TASKS_PER_DAY) break;

      // 学了但还没练 → 隔天练
      if (c.done === 1 && di > c.learnDay) {
        const h = round1(c.baseHours * 0.8);
        const t = push(slot, c, 'practice', c.actions.practice, h, { phase_name: day.phase_name });
        if (t) {
          c.done = 2;
          c.practiceDay = di;
        }
        continue;
      }

      // 练了还没到复习轮次 → 按间隔安排
      if (c.done >= 2 && c.learnDay >= 0) {
        const elapsed = di - c.learnDay;
        const nextRound = REVIEW_ROUNDS.find(
          (r) => elapsed >= r.gap && !c.reviewRounds.includes(r.round),
        );
        if (nextRound && c.reviewRounds.length < c.targetRounds) {
          const h = round1(c.baseHours * 0.55);
          const t = push(slot, c, 'review', `${c.actions.review}（${nextRound.label}）`, h, {
            phase_name: day.phase_name,
            review_round: nextRound.round,
          });
          if (t) c.reviewRounds.push(nextRound.round);
        }
      }
    }
  }

  /* --- 巩固期 / 冲刺期：把没排完的复习和迁移补上 --- */
  for (let di = Math.max(0, learnEndIdx + 1); di < n; di += 1) {
    const day = available[di];
    const slot = byDate.get(day.date);
    if (!slot) continue;

    // 先补复习：优先补"复习轮次不够"且间隔已到的
    for (const c of cycles) {
      if (slot.tasks.length >= MAX_TASKS_PER_DAY) break;
      if (c.learnDay < 0) continue;
      if (c.reviewRounds.length >= c.targetRounds) continue;

      const elapsed = di - c.learnDay;
      // 取下一个尚未完成的轮次；如果间隔还没到，允许在巩固期"提前补"
      const nextRound = REVIEW_ROUNDS.find((r) => !c.reviewRounds.includes(r.round));
      if (!nextRound) continue;
      // 巩固期允许间隔不足，但不允许没有间隔（至少隔 1 天）
      if (elapsed < 1) continue;

      const h = round1(c.baseHours * 0.55);
      const t = push(slot, c, 'review', `${c.actions.review}（${nextRound.label}）`, h, {
        phase_name: day.phase_name,
        review_round: nextRound.round,
      });
      if (t) c.reviewRounds.push(nextRound.round);
    }

    // 还有余量 → 迁移应用（把知识点用到综合场景）
    for (const c of cycles) {
      if (slot.tasks.length >= MAX_TASKS_PER_DAY) break;
      if (c.learnDay < 0 || c.transferDone) continue;
      if (c.reviewRounds.length < c.targetRounds) continue; // 先把复习补完
      const h = round1(c.baseHours * 0.75);
      const t = push(slot, c, 'practice', c.actions.transfer, h, {
        phase_name: day.phase_name,
        transfer: true,
      });
      if (t) c.transferDone = true;
    }
  }

  /* --- 锚点回顾：把有意义的内容铺到时间轴后段 ---
   //
   // 内容少的长计划，学完之后只剩空日子。这里在归定的锚点位置
   // （截止前 1/2、1/3、1/4、1/8）安排"精选回顾"，覆盖已学内容的一部分，
   // 不是每天重复刷同一批题。
   */
  const allLearnedCycles = cycles.filter((c) => c.learnDay >= 0);
  if (allLearnedCycles.length > 0 && n >= 10) {
    const anchorIdxs = new Set();
    for (const f of ANCHOR_FRACTIONS) {
      const idx = Math.round((n - 1) * (1 - f));
      if (idx > 0 && idx < n) anchorIdxs.add(idx);
    }
    // 最后三个可用日也算考研关键期
    for (let k = 1; k <= 3; k += 1) {
      const idx = n - k;
      if (idx > 0) anchorIdxs.add(idx);
    }

    const anchorList = [...anchorIdxs].sort((a, b) => a - b);
    const reviewTypes = actionsFor(goal.goal_type, {}, goal.ability);

    anchorList.forEach((di, order) => {
      const day = available[di];
      const slot = byDate.get(day.date);
      if (!slot) return;
      if (slot.tasks.length >= MAX_TASKS_PER_DAY) return;

      const room = round1(day.capacity_hours - slot.used);
      if (room < MIN_TASK_HOURS) return;

      // 这一轮覆盖哪几个知识点：轮转分配，保证每个点都能被回顾到。
      // 容量大时多覆盖几个，别浪费当天的时间。
      const targetCount = Math.max(
        2,
        Math.min(
          allLearnedCycles.length,
          Math.round(day.capacity_hours / 0.6),
        ),
      );
      const picked = [];
      for (let k = 0; k < allLearnedCycles.length && picked.length < targetCount; k += 1) {
        const c = allLearnedCycles[(order * targetCount + k) % allLearnedCycles.length];
        if (!picked.includes(c)) picked.push(c);
      }
      if (picked.length === 0) return;

      const isLast = order === anchorList.length - 1;
      const label = isLast
        ? '考前总回顾'
        : day.phase_name === '考前冲刺'
          ? '冲刺精选回顾'
          : '阶段精选回顾';

      const sample = picked.map((c) => c.point.title).slice(0, 3).join('、');
      const h = round1(Math.min(room, Math.max(MIN_TASK_HOURS, 0.8)));

      slot.tasks.push({
        id: `__anchor_${order}#review`,
        kind: 'review',
        content: truncate(`${label}：${sample}${picked.length > 3 ? ' 等' : ''}`, 46),
        estimated_hours: h,
        priority: 'medium',
        anchor_review: order,
        phase_name: day.phase_name,
        point_id: `__anchor_${order}`,
        point_title: label,
        covers: picked.map((c) => c.point.title).slice(0, 8),
      });
      slot.used = round1(slot.used + h);
    });
  }

  /* --- 补空：锚点之间仍有整天空白时，补一次间隔复习 ---
   //
   // 原则：不为了填满而重复无意义任务。只在
   //   (1) 已经学过且练过的知识点存在
   //   (2) 这一天完全空着
   // 时才补一轮"间隔复习"，并把这一步标成 optional（可选加强），
   // 界面上会说明"这天本来可以休息"。
   */
  if (allLearnedCycles.length > 0) {
    const practiced = allLearnedCycles.filter((c) => c.done >= 2);
    let fillCursor = 0;

    for (let di = 0; di < n; di += 1) {
      const day = available[di];
      const slot = byDate.get(day.date);
      if (!slot || slot.tasks.length > 0) continue;
      if (practiced.length === 0) continue;

      const h = round1(Math.min(day.capacity_hours, Math.max(MIN_TASK_HOURS, 0.6)));
      const c = practiced[fillCursor % practiced.length];
      fillCursor += 1;

      slot.tasks.push({
        id: `__fill_${di}#review`,
        kind: 'review',
        content: truncate(`${c.actions.review}（可选加强）`, 46),
        estimated_hours: h,
        priority: 'low',
        optional: true,
        phase_name: day.phase_name,
        point_id: c.point.id,
        point_title: c.point.title,
      });
      slot.used = round1(slot.used + h);
    }
  }

  /* --- 阶段检查：该阶段内容必须"学过且练过"才安排 --- */
  const stageNames = ['基础阶段检查', '突破阶段检查', '冲刺阶段检查'];
  const submitCheck = actionsFor(goal.goal_type, {}, goal.ability).check;

  const makeCheck = (stageIdx, h, day, stageCycles) => ({
    id: `__stage_${stageIdx}#check`,
    kind: 'review',
    content: truncate(`${stageNames[stageIdx]}：${submitCheck}`, 46),
    estimated_hours: h,
    priority: 'medium',
    check_stage: stageIdx,
    stage: stageIdx,
    phase_name: day.phase_name,
    point_id: `__stage_${stageIdx}`,
    point_title: stageNames[stageIdx],
    covers: stageCycles.map((c) => c.point.title).slice(0, 6),
  });

  // 每个阶段最多一次检查。放置规则：
  //   1. 该阶段至少 60% 的知识点已经学过
  //   2. 检查日必须晚于该阶段最后一个学习日
  //   3. 优先放在巩固期/冲刺期，日历不够时才塞进学习期尾部
  const placedChecks = new Set();

  for (let stageIdx = 2; stageIdx >= 0; stageIdx -= 1) {
    const stageCycles = cycles.filter((c) => c.stage === stageIdx);
    if (stageCycles.length === 0) continue;

    const need = Math.ceil(stageCycles.length * 0.6);
    const learnedInStage = stageCycles.filter((c) => c.learnDay >= 0);
    if (learnedInStage.length < need) continue;

    // 该阶段最后一个学习日
    const lastLearnOfStage = Math.max(...learnedInStage.map((c) => c.learnDay));

    // 候选顺序：巩固/冲刺期 → 学习期末尾
    const order = [];
    for (let di = Math.max(lastLearnOfStage + 1, learnEndIdx + 1); di < n; di += 1) order.push(di);
    for (let di = lastLearnOfStage + 1; di < n; di += 1) {
      if (!order.includes(di)) order.push(di);
    }

    for (const di of order) {
      if (di <= lastLearnOfStage) continue; // 不允许和该阶段最后的学习同时

      const day = available[di];
      const slot = byDate.get(day.date);
      if (!slot) continue;
      if (slot.tasks.some((t) => t.check_stage !== undefined)) continue;

      const h = round1(Math.min(
        Math.max(MIN_TASK_HOURS, Math.min(1, day.capacity_hours * 0.8)),
        Math.max(MIN_TASK_HOURS, day.capacity_hours),
      ));

      // 情况 1：有空位，直接加
      const room = round1(day.capacity_hours - slot.used);
      if (room >= h && slot.tasks.length < MAX_TASKS_PER_DAY) {
        slot.tasks = [
          ...slot.tasks,
          makeCheck(stageIdx, h, day, stageCycles),
        ];
        slot.used = round1(slot.used + h);
        placedChecks.add(stageIdx);
        break;
      }

      // 情况 2：没空位，挤掉一个"复盘"或"练习"给检查让位
      // （但不能挤掉"学习"——那会破坏知识点覆盖）
      const pickVictim = () => {
        let idx = slot.tasks.findIndex(
          (t) => t.kind === 'review' && t.check_stage === undefined,
        );
        if (idx >= 0) return idx;
        return slot.tasks.findIndex((t) => t.kind === 'practice');
      };

      const victimIdx = pickVictim();
      if (victimIdx < 0) continue;

      const victim = slot.tasks[victimIdx];
      // 挤掉之后剩下的容量，就是检查能用的时长
      const freed = round1(slot.used - victim.estimated_hours);
      const avail = round1(day.capacity_hours - freed);
      if (avail < MIN_TASK_HOURS) continue;

      // 剩下的容量有多长就排多长，不强求 1 小时
      const checkH = round1(Math.min(avail, Math.max(MIN_TASK_HOURS, 1)));

      const next = slot.tasks.slice();
      next.splice(victimIdx, 1, makeCheck(stageIdx, checkH, day, stageCycles));
      slot.tasks = next;
      slot.used = round1(freed + checkH);
      placedChecks.add(stageIdx);
      break;
    }
  }

  /* 4. 组装回完整日历 */
  const days = cal.days.map((d) => {
    const slot = byDate.get(d.date);
    if (!slot) return { ...d, used_hours: 0, tasks: [] };
    // ★ 给每项任务补 index（当天序号）。
    //   打卡/改时长/统计/重排全部按 `date#index` 定位任务：
    //   checkins.task_index 存的就是这个序号。
    //   以前 push() 只写 id 不写 index，下游 `t.index ?? 0` 全部落到 0，
    //   结果打勾一项就显示"今天全做完"。
    const tasks = slot.tasks.map((t, i) => (t.index === undefined ? { ...t, index: i } : t));
    return { ...d, phase_name: slot.day.phase_name, used_hours: slot.used, tasks };
  });

  /* 5. 统计 */
  //
  // 覆盖率必须按"原始知识点"统计，不是按分组后的单元。
  // 一份 200 章的大纲被合并成 34 个单元时，覆盖率的分母应该是 400 个子知识点，
  // 否则用户看到 "34/34 = 100%" 会以为全排上了，实际只有 34 组。
  const learned = new Set();
  const practiced = new Set();
  const reviewed = new Set();

  for (const d of days) {
    for (const t of d.tasks) {
      const pid = t.point_id;
      if (!pid || String(pid).startsWith('__stage')) continue;
      if (t.kind === 'learn') learned.add(pid);
      if (t.kind === 'practice') practiced.add(pid);
      if (t.kind === 'review') reviewed.add(pid);
    }
  }

  /** 把一个分组单元展开成它的原始子知识点 */
  const childrenOf = (p) => (Array.isArray(p.children) && p.children.length
    ? p.children.map((c) => ({ id: c.id, num: c.num || '', title: c.title, chapter: c.chapter || p.label }))
    : [{ id: p.id, num: p.num || '', title: p.label || p.title, chapter: p.chapter }]);

  // 原始知识点全量（分母）
  const rawPoints = points.flatMap((p) => childrenOf(p));

  // 排上了的原始知识点（分子）
  const learnedRaw = [];
  const practicedRaw = [];
  const reviewedRaw = [];
  const missingRaw = [];

  for (const p of points) {
    const kids = childrenOf(p);
    const isLearned = learned.has(p.id);
    const isPracticed = practiced.has(p.id);
    const isReviewed = reviewed.has(p.id);

    for (const k of kids) {
      if (isLearned) learnedRaw.push(k);
      else missingRaw.push(k);
      if (isPracticed) practicedRaw.push(k);
      if (isReviewed) reviewedRaw.push(k);
    }
  }

  const noPractice = points.filter((p) => learned.has(p.id) && !practiced.has(p.id));
  const noReview = points.filter((p) => practiced.has(p.id) && !reviewed.has(p.id));

  const totalHours = round1(days.reduce((s, d) => s + d.used_hours, 0));
  const totalTasks = days.reduce((s, d) => s + d.tasks.length, 0);
  const emptyDays = days.filter((d) => !d.disabled && d.tasks.length === 0);

  const rawTotal = rawPoints.length;
  const rawCovered = learnedRaw.length;

  const stats = {
    total_tasks: totalTasks,
    total_hours: totalHours,
    total_capacity: round1(totalCapacity),
    utilization: totalCapacity > 0 ? Math.round((totalHours / totalCapacity) * 100) : 0,
    empty_days: emptyDays.length,
    coverage: {
      // 原始知识点口径
      total: rawTotal,
      covered: rawCovered,
      rate: rawTotal ? Math.round((rawCovered / rawTotal) * 100) : 0,
      learned: learnedRaw.length,
      practiced: practicedRaw.length,
      reviewed: reviewedRaw.length,
      // 分组单元口径（页面上说明"合并成 N 个学习单元"）
      units: points.length,
      units_learned: learned.size,
      missing: missingRaw,
      noPractice: noPractice.flatMap((p) => childrenOf(p).map((k) => ({ ...k, unit: p.label || p.title }))),
      noReview: noReview.flatMap((p) => childrenOf(p).map((k) => ({ ...k, unit: p.label || p.title }))),
    },
    phases: {
      learn_days: split.learn,
      consolidate_days: split.consolidate,
      sprint_days: split.sprint,
    },
    points_total: points.length,
    raw_points_total: rawTotal,
    review_rounds_avg: cycles.length
      ? round1(cycles.reduce((s, c) => s + c.reviewRounds.length, 0) / cycles.length)
      : 0,
  };

  if (missingRaw.length > 0) {
    const missingUnits = points.filter((p) => !learned.has(p.id));
    stats.coverage_warning =
      `有 ${missingRaw.length} 个知识点没排进计划（${missingUnits.length} 个学习单元，容量不够）：` +
      missingRaw.slice(0, 8).map((m) => m.title).join('、') +
      (missingRaw.length > 8 ? ` 等共 ${missingRaw.length} 个` : '');
    // 缺口小时数：让调用方（不变量检查、界面）知道这确实是容量不够造成的
    stats.shortfall_hours = cycles.length
      ? round1(
          missingUnits.reduce((s, p) => {
            const c = cycles.find((x) => x.point.id === p.id);
            return s + (c ? c.baseHours : MIN_TASK_HOURS);
          }, 0),
        )
      : round1(missingRaw.length * MIN_TASK_HOURS);
    stats.capacity_warning =
      `容量不够：${missingRaw.length} 个知识点没排上（约需 ${stats.shortfall_hours} 小时）。` +
      '可以延长总天数，或把每天的可学时间调长一些。';
  }

  if (noPractice.length > 0) {
    stats.practice_warning =
      `有 ${noPractice.length} 个知识点只排了学习、没排练习：` +
      noPractice.slice(0, 6).map((p) => p.label || p.title).join('、');
  }

  // 容量被压得很紧：任务是排上了，但每个知识点只够"学"一遍，
  // 没时间练和复习。这必须说出来，否则用户以为计划是完整的。
  if (missingRaw.length === 0 && points.length > 0) {
    const minTaskCount = 0.2; // 每个任务至少 0.2h
    const totalTaskHours = totalHours;
    const avgPerPoint = totalTaskHours / points.length;

    // 平均每个知识点不到 0.4 小时 → 只够看一眼，来不及练
    if (avgPerPoint < 0.4) {
      stats.pressure_warning =
        `时间很紧：平均每个知识点只有约 ${round1(avgPerPoint * 60)} 分钟，` +
        '基本只看得到一遍，没时间练习和复习。建议延长天数或每天多留一点时间。';
    }

    // 没有练习/复习的也要报
    if (noPractice.length > 0 && !stats.practice_warning) {
      stats.practice_warning =
        `有 ${noPractice.length} 个知识点只排了学习、没排练习。`;
    }
    if (noReview.length === points.length && points.length > 2) {
      stats.review_warning =
        '时间不够，所有知识点都没有安排复习。复习是记住的关键，建议把天数拉长。';
    }
  }

  // 长尾提示：内容少但天数多，告知用户后面是留给复习和检查的
  if (emptyDays.length > 0 && points.length > 0) {
    const perPoint = totalCapacity / points.length;
    if (perPoint > 2.5) {
      stats.spare_capacity_note =
        `这 ${points.length} 个知识点只需要约 ${round1(totalHours)} 小时，` +
        `你的计划里有 ${round1(totalCapacity)} 小时的可用时间。` +
        `多出来的部分留作自选复习或休息。`;
    }
  }

  return { days, stats, points };
}