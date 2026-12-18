// 校验层 = 项目的"规则引擎"。
// 所有 AI 输出都必须先过这里，过不去就打回重生成。
// 这里不依赖任何第三方库，规则写得越直白，答辩时越好讲。

import { parseDate, fmtDate } from './dates.js';

export class ValidationError extends Error {
  constructor(errors) {
    const list = Array.isArray(errors) ? errors : [errors];
    super(list.join('；'));
    this.name = 'ValidationError';
    this.errors = list;
  }
}

export const round1 = (x) => Math.round(x * 10) / 10;

const GOAL_TYPES = ['exam', 'skill', 'cert', 'project', 'other'];

function unwrapArray(raw, key) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    if (Array.isArray(raw[key])) return raw[key];
    const found = Object.values(raw).find(Array.isArray);
    if (found) return found;
  }
  return null;
}

function normalizePriority(p) {
  const map = { high: 'high', medium: 'medium', low: 'low', 高: 'high', 中: 'medium', 低: 'low' };
  return map[String(p).trim()] ?? null;
}

/**
 * 任务类型：学新内容 / 练习 / 复盘。
 *
 * 三类必须按顺序出现——新知识点要先看讲义再做题，
 * 不然整份计划会变成"天天复盘错题"却没有输入。
 * 模型没给就返回 null，由调用方决定兜底成什么。
 */
export const TASK_KINDS = ['learn', 'practice', 'review'];

export function normalizeKind(k) {
  const s = String(k ?? '').trim().toLowerCase();
  const map = {
    learn: 'learn',
    study: 'learn',
    学: 'learn',
    学习: 'learn',
    新学: 'learn',
    practice: 'practice',
    drill: 'practice',
    练: 'practice',
    练习: 'practice',
    做题: 'practice',
    review: 'review',
    recap: 'review',
    复盘: 'review',
    复习: 'review',
    错题: 'review',
  };
  return map[s] ?? null;
}

/* ---------------- 输入 ---------------- */

export function validateGoal(raw) {
  if (!raw || typeof raw !== 'object') throw new ValidationError('目标输入必须是一个对象');
  const errors = [];

  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) errors.push('title 不能为空');

  if (!GOAL_TYPES.includes(raw.goal_type)) {
    errors.push(`goal_type 必须是 ${GOAL_TYPES.join(' / ')} 之一`);
  }

  const totalDays = raw.total_days;
  if (!Number.isInteger(totalDays) || totalDays < 7 || totalDays > 120) {
    errors.push('total_days 必须是 7–120 之间的整数');
  }

  let startDate = '';
  try {
    startDate = fmtDate(parseDate(raw.start_date));
  } catch (err) {
    errors.push(err.message);
  }

  const hours = {};
  for (const k of ['workday_hours', 'weekend_hours']) {
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.5 || v > 12) {
      errors.push(`${k} 必须是 0.5–12 之间的数字`);
    } else {
      hours[k] = v;
    }
  }

  const disabledWeekdays = Array.isArray(raw.disabled_weekdays) ? raw.disabled_weekdays : [];
  if (disabledWeekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
    errors.push('disabled_weekdays 必须是 1–7 的整数（周一=1，周日=7）');
  }
  if (disabledWeekdays.length >= 6) {
    errors.push('不能禁用 6 天及以上，否则没有可用的学习日');
  }

  const disabledDates = Array.isArray(raw.disabled_dates) ? raw.disabled_dates : [];
  const normalizedDisabledDates = [];
  for (const d of disabledDates) {
    try {
      normalizedDisabledDates.push(fmtDate(parseDate(d)));
    } catch (err) {
      errors.push(`disabled_dates 里的 ${d} 不合法`);
    }
  }

  const weakPoints = Array.isArray(raw.weak_points)
    ? raw.weak_points.filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim()).slice(0, 10)
    : [];

  const ability = raw.ability ?? 3;
  if (!Number.isInteger(ability) || ability < 1 || ability > 5) {
    errors.push('ability 必须是 1–5 的整数');
  }

  if (errors.length) throw new ValidationError(errors);

  return {
    title: title.slice(0, 40),
    goal_type: raw.goal_type,
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : '',
    total_days: totalDays,
    start_date: startDate,
    workday_hours: hours.workday_hours,
    weekend_hours: hours.weekend_hours,
    disabled_weekdays: [...new Set(disabledWeekdays)].sort(),
    disabled_dates: [...new Set(normalizedDisabledDates)],
    weak_points: weakPoints,
    conditions: typeof raw.conditions === 'string' ? raw.conditions.trim().slice(0, 200) : '',
    syllabus: typeof raw.syllabus === 'string' ? raw.syllabus.trim().slice(0, 2000) : '',
    ability,
    // 时长偏好（由路由算好后传进来），不参与校验，原样带下去给生成器用
    duration_history: raw.duration_history ?? null,
  };
}

/* ---------------- AI 输出 ---------------- */

export function validatePhases(raw, availableDays) {
  const list = unwrapArray(raw, 'phases');
  if (!list) throw new ValidationError('阶段划分必须是数组，或形如 {"phases": [...]}');

  const errors = [];
  if (list.length < 2 || list.length > 4) {
    errors.push(`阶段数必须是 2–4 个，当前 ${list.length} 个`);
  }
  if (availableDays < 3 * Math.max(list.length, 1)) {
    errors.push(`可用学习日只有 ${availableDays} 天，撑不起 ${list.length} 个阶段（每阶段至少 3 天）`);
  }

  let sum = 0;
  const phases = list.map((p, i) => {
    const name = typeof p?.phase_name === 'string' ? p.phase_name.trim() : '';
    if (!name) errors.push(`第 ${i + 1} 个阶段缺少 phase_name`);

    const weight = typeof p?.weight === 'number' ? p.weight : NaN;
    if (!Number.isFinite(weight) || weight <= 0) {
      errors.push(`阶段「${name || i + 1}」的 weight 必须是正数`);
    } else {
      sum += weight;
    }

    const types = Array.isArray(p?.task_types)
      ? p.task_types.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 10))
      : [];
    if (types.length < 1 || types.length > 5) {
      errors.push(`阶段「${name || i + 1}」的 task_types 需要 1–5 个短标签`);
    }

    return { phase_name: name.slice(0, 20), weight, task_types: types };
  });

  if (phases.length >= 2 && Math.abs(sum - 100) > 0.5) {
    errors.push(`阶段权重之和必须等于 100，当前 ${sum.toFixed(1)}`);
  }
  if (errors.length) throw new ValidationError(errors);

  const scale = 100 / sum;
  return phases.map((p) => ({ ...p, weight: round1(p.weight * scale * 100) / 100 }));
}

export function validateTemplate(raw, phase) {
  const days = unwrapArray(raw, 'days');
  if (!days) throw new ValidationError('模板必须包含 days 数组');

  const errors = [];
  const cycleDays =
    raw && !Array.isArray(raw) && Number.isInteger(raw.cycle_days) ? raw.cycle_days : days.length;

  if (cycleDays < 1 || cycleDays > 7) errors.push('cycle_days 必须是 1–7');
  if (days.length !== cycleDays) {
    errors.push(`days 长度(${days.length})必须等于 cycle_days(${cycleDays})`);
  }

  const out = days.map((d, i) => {
    const tasks = Array.isArray(d?.tasks) ? d.tasks : [];
    if (tasks.length < 1 || tasks.length > 4) {
      errors.push(`「${phase.phase_name}」第 ${i + 1} 个模板日需要 1–4 个任务，当前 ${tasks.length}`);
    }
    return {
      tasks: tasks.map((t, j) => {
        const content = typeof t?.content === 'string' ? t.content.trim() : '';
        if (!content) errors.push(`「${phase.phase_name}」第 ${i + 1} 天第 ${j + 1} 个任务缺少 content`);

        let h = typeof t?.estimated_hours === 'number' ? t.estimated_hours : NaN;
        if (!Number.isFinite(h) || h < 0.5 || h > 4) {
          errors.push(`任务「${content || j + 1}」的 estimated_hours 必须在 0.5–4.0 之间`);
          h = 1;
        }

        const priority = normalizePriority(t?.priority);
        if (!priority) errors.push(`任务「${content || j + 1}」的 priority 必须是 high/medium/low`);

        return {
          content: content.slice(0, 60),
          estimated_hours: round1(h),
          priority: priority || 'medium',
          // 学 / 练 / 复盘：决定界面标签颜色，也用来校验一天有没有"只做题不学新内容"
          kind: normalizeKind(t?.kind),
        };
      }),
    };
  });

  if (errors.length) throw new ValidationError(errors);
  return { cycle_days: cycleDays, days: out };
}

export function validateDetails(raw, day) {
  const list = unwrapArray(raw, 'tasks');
  if (!list) throw new ValidationError('任务细节必须是数组，或形如 {"tasks": [...]}');

  const errors = [];
  if (list.length !== day.tasks.length) {
    errors.push(`需要为当天 ${day.tasks.length} 个任务各给一条细节，当前 ${list.length} 条`);
  }

  const out = list.map((d, i) => {
    const points = Array.isArray(d?.points) ? d.points.filter((x) => typeof x === 'string').slice(0, 4) : [];
    const resources = Array.isArray(d?.resources) ? d.resources.filter((x) => typeof x === 'string').slice(0, 3) : [];
    if (points.length < 1) errors.push(`第 ${i + 1} 个任务的 points 至少要有 1 条`);
    return {
      content: typeof d?.content === 'string' ? d.content.trim().slice(0, 60) : day.tasks[i]?.content ?? '',
      points,
      resources,
      prereq: typeof d?.prereq === 'string' ? d.prereq.trim().slice(0, 60) : '',
    };
  });

  if (errors.length) throw new ValidationError(errors);
  return out;
}

/* ---------------- 最终产物 ---------------- */

// 对展开后的计划做不变量检查。这些是"代码保证"的部分，不依赖模型自觉。
export function checkPlanInvariants(goal, plan) {
  const errors = [];
  if (plan.days.length !== goal.total_days) {
    errors.push(`计划天数 ${plan.days.length} 与总天数 ${goal.total_days} 不一致`);
  }

  const disabledWeekdays = new Set(goal.disabled_weekdays);
  const disabledDates = new Set(goal.disabled_dates);

  for (const d of plan.days) {
    if (d.disabled && d.tasks.length > 0) {
      errors.push(`${d.date}（${d.weekday_cn}）是禁用日，却排了 ${d.tasks.length} 个任务`);
    }
    if (!d.disabled && d.used_hours > d.capacity_hours + 1e-6) {
      errors.push(`${d.date} 实际 ${d.used_hours}h 超过上限 ${d.capacity_hours}h`);
    }
    for (const t of d.tasks) {
      if (t.estimated_hours < 0.5 || t.estimated_hours > 4) {
        errors.push(`${d.date} 的任务「${t.content}」时长 ${t.estimated_hours}h 越界`);
      }
    }
  }

  if (!errors.length) {
    const totalTasks = plan.days.reduce((s, d) => s + d.tasks.length, 0);
    if (totalTasks === 0) errors.push('生成的计划里一个任务都没有');
  }

  // 防御性：确认禁用日集合确实被用上了
  const hasDisabled = plan.days.some((d) => d.disabled);
  if (!hasDisabled && (disabledWeekdays.size || disabledDates.size)) {
    errors.push('输入里有禁用日，但计划里没有任何禁用日（日期计算可能出错）');
  }

  return errors;
}

/* ---------------- 周报 ---------------- */

// 动作是"可执行"的部分，格式错了就丢掉，不因此让整份复盘作废
function sanitizeAction(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.type !== 'scale_load') return null;

  const factor = Number(raw.factor);
  if (!Number.isFinite(factor)) return null;

  const clamped = Math.round(Math.min(1.2, Math.max(0.5, factor)) * 10) / 10;
  const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 80) : '';

  return { type: 'scale_load', factor: clamped, reason };
}

export function validateReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('复盘结果必须是一个 JSON 对象');
  }

  const errors = [];
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  if (summary.length < 10) errors.push('summary 至少要有一句完整的话');

  const pick = (arr, max) =>
    Array.isArray(arr)
      ? arr.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 120)).slice(0, max)
      : [];

  const findings = pick(raw.findings, 4);
  if (findings.length < 1) errors.push('findings 至少要有 1 条');

  const adjustments = pick(raw.adjustments, 3);
  if (adjustments.length < 1) errors.push('adjustments 至少要有 1 条');

  const encouragement = typeof raw.encouragement === 'string' ? raw.encouragement.trim().slice(0, 60) : '';

  if (errors.length) throw new ValidationError(errors);

  return {
    summary: summary.slice(0, 300),
    findings,
    adjustments,
    encouragement,
    action: sanitizeAction(raw.action),
  };
}
