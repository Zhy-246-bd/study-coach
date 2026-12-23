// 卷卷的「主动建议引擎」。
//
// 输入是 pet-sense.js 生成的真实快照，输出是一条建议（或没有）。
//
// 设计原则：
//   1. 一次只说一件事——挑当下最要紧的那件
//   2. 说得出「为什么」：建议后面跟一句依据，不空泛
//   3. 有门槛：数据不够就闭嘴，别硬凑
//   4. 有节流：同一类建议一天最多一次；免打扰时段不打扰
//   5. 能关：用户关掉就不生成

import { parseDate } from './dates.js';

/** 建议的触发类型，按优先级从高到低 */
export const SUGGESTION_KINDS = [
  'deadline_risk',   // 考试要到了，还有没覆盖的
  'overdue_pile',    // 逾期堆起来了
  'not_started',     // 今天还没开始
  'low_rate',        // 连着几天完成率低
  'stage_review',    // 阶段做完了，该复盘
  'ahead',           // 提前完成，可以往前推
  'pick_next',       // 挑下一项做
];

/** 每类建议的冷却时间（小时） */
const COOLDOWN_HOURS = {
  deadline_risk: 20,
  overdue_pile: 20,
  not_started: 6,
  low_rate: 20,
  stage_review: 23,
  ahead: 20,
  pick_next: 8,
};

/** 免打扰默认时段（本地时间） */
export const DEFAULT_QUIET = { start: 23, end: 7 };

/**
 * 判断现在是不是免打扰时段。
 *
 * 支持跨零点的区间，比如 23 → 7。
 */
export function inQuietHours(hour, quiet = DEFAULT_QUIET) {
  if (!quiet || quiet.start === quiet.end) return false;
  const { start, end } = quiet;
  if (start < end) return hour >= start && hour < end;
  // 跨零点
  return hour >= start || hour < end;
}

/** 本地小时（服务端按 UTC+8，和用户同区） */
export function localHour(now = new Date()) {
  return (now.getUTCHours() + 8) % 24;
}

/* ---------------- 各类建议的判断 ---------------- */

function deadlineRisk(s, today) {
  const near = s.nearestDeadline;
  // 没有截止很近的计划就直接跳过。
  // daysLeft 可能是 0（今天到期），不能用 !near.daysLeft 判断。
  if (!near || typeof near.daysLeft !== 'number') return null;
  if (near.daysLeft > 14 || near.remainingTasks === 0) return null;

  // nearestDeadline 只是精简对象，判断"哪块没覆盖"要看完整计划
  const p = s.plans?.find((x) => x.id === near.id) || near;

  // 剩多少任务 vs 剩多少天：每天要几项
  const perDay = p.remainingTasks / Math.max(1, p.daysLeft);
  if (perDay <= 1.5) return null; // 来得及，不用吓人

  // 哪些还没覆盖
  const missed = [];
  if (p.byKind.review.total > 0 && p.byKind.review.done === 0) missed.push('复盘');
  if (p.byKind.practice.total > 0 && p.byKind.practice.done === 0) missed.push('练习');
  if (p.byKind.learn.total > 0 && p.byKind.learn.done === 0) missed.push('新内容');

  // 今天就到期：不说"每天 57 项"这种废话，直接讲现实
  const isToday = p.daysLeft === 0;
  const title = isToday ? `「${p.title}」今天到期` : `「${p.title}」还有 ${p.daysLeft} 天`;
  const body = isToday
    ? `还剩 ${p.remainingTasks} 项没做。今天全做完不现实的话，把没做的顺延到后面，` +
      `或者干脆收尾——挂着一堆没做的只会更焦虑。`
    : `剩 ${p.remainingTasks} 项没做，平均每天要 ${perDay.toFixed(1)} 项。` +
      (missed.length > 0 ? `到现在${missed.join('、')}都还没开始。` : '');

  return {
    kind: 'deadline_risk',
    title,
    body,
    // 建议要可执行
    actions: isToday
      ? [
          { type: 'reschedule', label: '顺延到后面', payload: { planId: p.id } },
          { type: 'open_plan', label: '看看计划', payload: { planId: p.id } },
        ]
      : [
          { type: 'trim_hours', label: '减负一点', payload: { planId: p.id } },
          { type: 'open_plan', label: '看看计划', payload: { planId: p.id } },
        ],
    reason: isToday ? `今天到期，剩 ${p.remainingTasks} 项` : `${p.remainingTasks} 项 ÷ ${p.daysLeft} 天`,
    priority: 100 - p.daysLeft,
    data: { planId: p.id, daysLeft: p.daysLeft, remaining: p.remainingTasks },
    today,
  };
}

function overduePile(s, today) {
  const total = s.plans.reduce((n, p) => n + p.overdueCount, 0);
  if (total < 3) return null; // 一两个逾期很正常，不啰嗦

  const worst = s.plans.slice().sort((a, b) => b.overdueCount - a.overdueCount)[0];
  return {
    kind: 'overdue_pile',
    title: `有 ${total} 项逾期没做`,
    body: `「${worst.title}」积了 ${worst.overdueCount} 项。` +
      `要么补，要么把它们顺延到今天之后——继续挂着只会越滚越多。`,
    actions: [
      { type: 'reschedule', label: '顺延到今天之后', payload: { planId: worst.id } },
      { type: 'trim_hours', label: '减负一点', payload: { planId: worst.id } },
    ],
    reason: `逾期 ${total} 项`,
    priority: 90,
    data: { planId: worst.id, overdue: total },
    today,
  };
}

function notStarted(s, today) {
  const t = s.today;
  if (t.total === 0) return null;      // 今天本来就没任务
  if (t.done > 0) return null;          // 已经开始了
  if (s.focusing) return null;          // 正在专注，别打扰

  // 挑最适合先做的那一项：优先「学」，其次短的
  const first = t.tasks.slice().sort((a, b) => {
    const order = { learn: 0, practice: 1, review: 2 };
    const ka = order[a.kind] ?? 3;
    const kb = order[b.kind] ?? 3;
    if (ka !== kb) return ka - kb;
    return a.hours - b.hours;
  })[0];

  if (!first) return null;

  return {
    kind: 'not_started',
    title: '今天还没开始',
    body: `先做「${first.content}」，${Math.round(first.hours * 60)} 分钟。` +
      (t.total > 1 ? `今天一共 ${t.total} 项。` : ''),
    actions: [
      {
        type: 'focus_task',
        label: '就做这一项',
        payload: { planId: first.planId, date: today, index: first.index },
      },
    ],
    reason: `今天 ${t.total} 项，完成 0 项`,
    priority: 80,
    data: { planId: first.planId, index: first.index },
    today,
  };
}

function lowRate(s, today) {
  // 最近 7 天到期够多才有意义
  if (s.recent.due < 7) return null;
  if (s.recent.rate >= 50) return null;

  // 找出拉低完成率的计划
  const worst = s.plans
    .filter((p) => p.recent.due >= 3)
    .sort((a, b) => a.recent.rate - b.recent.rate)[0];
  if (!worst) return null;

  // 分析原因：是不是每天排太满
  const load = s.budgetHours;
  const plannedPerDay = worst.totalDays > 0 ? worst.plannedHours / worst.totalDays : 0;

  const cause = plannedPerDay > load * 1.2
    ? `每天排了 ${plannedPerDay.toFixed(1)} 小时，比你设的 ${load} 小时还多。`
    : worst.overdueCount > 2
      ? `已经有 ${worst.overdueCount} 项积下来了。`
      : '可能是每项任务本身定得偏重。';

  return {
    kind: 'low_rate',
    title: `最近 7 天做完了 ${s.recent.rate}%`,
    body: `「${worst.title}」这段拖得比较多。${cause}可以少排一点，先把节奏找回来。`,
    actions: [
      { type: 'trim_hours', label: '减负一点', payload: { planId: worst.id } },
      { type: 'analyze', label: '分析一下', payload: {} },
    ],
    reason: `完成率 ${s.recent.rate}%，到期 ${s.recent.due} 项`,
    priority: 70,
    data: { planId: worst.id, rate: s.recent.rate },
    today,
  };
}

function stageReview(s, today) {
  // 有计划的「学」部分做完了，但一次复盘都没做
  const p = s.plans.find(
    (x) => x.byKind.learn.total >= 5
      && x.byKind.learn.done === x.byKind.learn.total
      && x.byKind.review.done === 0,
  );
  if (!p) return null;

  return {
    kind: 'stage_review',
    title: '新内容学完了',
    body: `「${p.title}」的 ${p.byKind.learn.total} 项新内容都过了一遍，` +
      `但还没复盘过。趁记忆还热，花 20 分钟梳理一遍最划算。`,
    actions: [
      { type: 'open_plan', label: '看计划', payload: { planId: p.id } },
    ],
    reason: `学 ${p.byKind.learn.done}/${p.byKind.learn.total}，复盘 0`,
    priority: 60,
    data: { planId: p.id },
    today,
  };
}

function ahead(s, today) {
  const t = s.today;
  if (t.total === 0 || t.remaining > 0) return null;

  // 今天全做完了，看看有没有明天的事可以提上来
  const next = s.plans
    .filter((p) => p.remainingTasks > 0)
    .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999))[0];
  if (!next) return null;

  return {
    kind: 'ahead',
    title: '今天的做完了',
    body: `「${next.title}」还剩 ${next.remainingTasks} 项，` +
      (next.daysLeft !== null ? `${next.daysLeft} 天后到期。` : '') +
      `状态好的话可以往前推一点，之后轻松。`,
    actions: [
      { type: 'open_plan', label: '看计划', payload: { planId: next.id } },
    ],
    reason: `今天 ${t.done}/${t.total} 全完成`,
    priority: 50,
    data: { planId: next.id },
    today,
  };
}

function pickNext(s, today) {
  const t = s.today;
  if (t.remaining === 0) return null;
  const next = t.tasks.find((x) => !x.done);
  if (!next) return null;

  return {
    kind: 'pick_next',
    title: '接着做下一项',
    body: `「${next.content}」，${Math.round(next.hours * 60)} 分钟。还剩 ${t.remaining} 项。`,
    actions: [
      {
        type: 'focus_task',
        label: '开始',
        payload: { planId: next.planId, date: today, index: next.index },
      },
    ],
    reason: `还剩 ${t.remaining} 项`,
    priority: 40,
    data: { planId: next.planId, index: next.index },
    today,
  };
}

const GENERATORS = [
  deadlineRisk,
  overduePile,
  notStarted,
  lowRate,
  stageReview,
  ahead,
  pickNext,
];

/* ---------------- 对外入口 ---------------- */

/**
 * 根据快照算一条最该说的建议。
 *
 * @param {object} sensing  buildSensing() 的结果
 * @param {object} opts
 * @param {number} [opts.hour]        当前本地小时
 * @param {object} [opts.quiet]       免打扰时段
 * @param {object} [opts.lastSaid]    { kind: lastISO } 各类型上次说的时刻
 * @param {boolean} [opts.ignoreCooldown]  用户主动问的时候不看冷却
 * @returns {object|null}
 */
export function pickSuggestion(sensing, opts = {}) {
  if (!sensing || !sensing.hasAnyPlan) return null;

  const hour = opts.hour ?? localHour();
  const quiet = opts.quiet === undefined ? DEFAULT_QUIET : opts.quiet;

  // 免打扰时段不主动说话（用户主动问除外）
  if (!opts.ignoreCooldown && inQuietHours(hour, quiet)) return null;

  // 正在专注时不打扰
  if (!opts.ignoreCooldown && sensing.focusing) return null;

  const lastSaid = opts.lastSaid || {};
  const now = Date.now();

  for (const gen of GENERATORS) {
    let s;
    try {
      s = gen(sensing, sensing.today.date);
    } catch {
      continue;
    }
    if (!s) continue;

    // 冷却检查
    if (!opts.ignoreCooldown) {
      const last = lastSaid[s.kind];
      if (last) {
        const ageH = (now - new Date(last).getTime()) / 3600000;
        if (Number.isFinite(ageH) && ageH < (COOLDOWN_HOURS[s.kind] ?? 12)) continue;
      }
    }

    return { ...s, at: new Date().toISOString() };
  }

  return null;
}

/**
 * 给「今日建议」卡片用的：不考虑冷却和免打扰，
 * 因为这是用户主动打开的页面。
 */
export function todayAdvice(sensing) {
  return pickSuggestion(sensing, { ignoreCooldown: true });
}

/** 数据不足时给出的明确提示（AI 不可用/数据不够都走这里） */
export function insufficientDataHint(sensing) {
  if (!sensing?.hasAnyPlan) {
    return {
      kind: 'no_plan',
      title: '还没有学习计划',
      body: '先在「计划」页建一份，卷卷就能看着你的进度提建议了。',
      actions: [],
      reason: '',
      data: {},
    };
  }
  return {
    kind: 'no_data',
    title: '数据还不够',
    body: '完成几项任务之后，卷卷就能看出哪块该补、一天排多少合适。',
    actions: [],
    reason: '',
    data: {},
  };
}