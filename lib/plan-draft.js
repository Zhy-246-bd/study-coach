// 卷卷建计划的"草稿"：把多轮对话里收集到的信息拼起来，
// 缺什么就列出来，齐了才允许真正生成计划。
//
// 纯函数，方便单测；前后端共用同一套字段口径。

const GOAL_TYPES = ['exam', 'skill', 'cert', 'project', 'other'];

export const DRAFT_LIMITS = {
  title: 30,
  description: 200,
  weakPoint: 20,
  weakList: 5,
  syllabus: 20000,
  daysMin: 1,
  daysMax: 120,
  hoursMin: 0.2,
  hoursMax: 12,
};

function n(v) {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

function halfHour(v) {
  // 保留一位小数：20 分钟 = 0.3 小时，不能用 0.5 的粒度
  return Math.round(v * 10) / 10;
}

/**
 * 把任意输入清洗成合法草稿字段。
 * 不合法的字段直接丢掉（宁可再问一次，也不要把坏数据带进排计划）。
 */
export function cleanDraft(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};

  if (typeof raw.title === 'string' && raw.title.trim()) {
    out.title = raw.title.trim().slice(0, DRAFT_LIMITS.title);
  }
  if (typeof raw.goal_type === 'string' && GOAL_TYPES.includes(raw.goal_type)) {
    out.goal_type = raw.goal_type;
  }
  if (typeof raw.description === 'string' && raw.description.trim()) {
    out.description = raw.description.trim().slice(0, DRAFT_LIMITS.description);
  }

  const days = n(raw.total_days);
  if (days !== null && days >= DRAFT_LIMITS.daysMin && days <= DRAFT_LIMITS.daysMax) {
    out.total_days = Math.round(days);
  }

  const wd = n(raw.workday_hours ?? raw.hours);
  if (wd !== null && wd >= DRAFT_LIMITS.hoursMin && wd <= DRAFT_LIMITS.hoursMax) {
    out.workday_hours = halfHour(wd);
  }
  const we = n(raw.weekend_hours);
  if (we !== null && we >= DRAFT_LIMITS.hoursMin && we <= DRAFT_LIMITS.hoursMax) {
    out.weekend_hours = halfHour(we);
  }

  if (Array.isArray(raw.weak_points)) {
    const list = raw.weak_points
      .filter((s) => typeof s === 'string' && s.trim())
      .map((s) => s.trim().slice(0, DRAFT_LIMITS.weakPoint))
      .slice(0, DRAFT_LIMITS.weakList);
    if (list.length) out.weak_points = list;
  }
  if (raw.weak_none === true) out.weak_none = true;

  if (typeof raw.syllabus === 'string' && raw.syllabus.trim()) {
    out.syllabus = raw.syllabus.trim().slice(0, DRAFT_LIMITS.syllabus);
  }
  if (raw.syllabus_none === true) out.syllabus_none = true;

  if (Array.isArray(raw.disabled_weekdays)) {
    const list = raw.disabled_weekdays
      .map(Number)
      .filter((x) => Number.isInteger(x) && x >= 1 && x <= 7);
    if (list.length && list.length < 6) {
      out.disabled_weekdays = [...new Set(list)].sort((a, b) => a - b);
    }
  }

  return out;
}

/**
 * 合并两轮草稿。patch 是这一轮刚刚提到的信息。
 *
 * 几条规则：
 *  - 用户/模型新说了薄弱点 → weak_none 作废
 *  - 新说了课件大纲 → syllabus_none 作废
 *  - 已经有课件大纲时，不让模型改写/缩略它（原文更有用）
 */
export function mergeDraft(baseRaw, patchRaw) {
  const base = cleanDraft(baseRaw);
  const patch = cleanDraft(patchRaw);
  const out = { ...base };

  for (const [k, v] of Object.entries(patch)) {
    if (k === 'syllabus') {
      // 已经有一份课件大纲了，就以它为准（只允许通过单独的 syllabus 参数更新）
      if (base.syllabus && v !== base.syllabus) continue;
      out.syllabus = v;
      delete out.syllabus_none;
      continue;
    }
    if (k === 'weak_points') {
      out.weak_points = v;
      delete out.weak_none;
      continue;
    }
    if (k === 'weak_none') {
      out.weak_none = true;
      delete out.weak_points;
      continue;
    }
    if (k === 'syllabus_none') {
      out.syllabus_none = true;
      delete out.syllabus;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/** 还缺哪些必填信息；齐了返回 [] */
export function missingFields(draftRaw) {
  const d = cleanDraft(draftRaw);
  const missing = [];

  if (!d.title) missing.push({ key: 'title', label: '学什么（计划名/目标）' });
  if (!d.total_days) missing.push({ key: 'total_days', label: '总共多少天（或什么时候考试）' });
  if (!d.workday_hours) missing.push({ key: 'workday_hours', label: '每天能学多久' });
  if (!d.weak_points?.length && !d.weak_none) {
    missing.push({ key: 'weak', label: '哪几块最薄弱（没有就说没有）' });
  }
  if (!d.syllabus && !d.syllabus_none) {
    missing.push({ key: 'syllabus', label: '有没有课件或大纲（可以把 .pptx/.pdf 发给我）' });
  }
  return missing;
}

export function isComplete(draftRaw) {
  return missingFields(draftRaw).length === 0;
}

/** 把草稿拼成 create_plan 动作，给 /api/pet/act 用 */
export function buildCreateAction(draftRaw) {
  const d = cleanDraft(draftRaw);
  const hours = d.workday_hours ?? 2;
  return {
    type: 'create_plan',
    title: d.title,
    goal_type: d.goal_type || 'exam',
    description: d.description || '',
    total_days: d.total_days,
    hours,
    workday_hours: hours,
    weekend_hours: d.weekend_hours ?? Math.min(6, hours + 1),
    weak_points: d.weak_none ? [] : d.weak_points || [],
    weak_none: !!d.weak_none,
    syllabus: d.syllabus_none ? '' : d.syllabus || '',
    syllabus_none: !!d.syllabus_none,
    disabled_weekdays: d.disabled_weekdays || [],
  };
}

/** 确认卡片上显示的一句话 */
export function draftSummary(draftRaw) {
  const d = cleanDraft(draftRaw);
  const parts = [`新建「${d.title}」：${d.total_days} 天，每天约 ${d.workday_hours} 小时`];
  if (d.weak_points?.length) parts.push(`薄弱点：${d.weak_points.join('、')}`);
  if (d.syllabus) parts.push('已附课件大纲');
  if (d.disabled_weekdays?.length) parts.push(`每周固定休息 ${d.disabled_weekdays.join('、')}`);
  return parts.join('；');
}
