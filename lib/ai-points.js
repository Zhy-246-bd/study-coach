// AI 个性化：生成 / 细化知识点与任务。
//
// 这一版修的：
//   1. 没有大纲时完全不调 AI，所有目标都套同一组泛泛词（"Python 爬虫也给真题演练"）
//   2. 有大纲时 AI 不能改内容，只能排序，浪费了它的能力
//   3. AI 返回重复 ID / 漏 ID / 顺序错乱时没有校验
//   4. 没有"来源"标记，用户不知道这份计划是 AI 出的还是规则兜底

import { chatJSON, isMockMode } from './llm.js';
import { fallbackPoints } from './points.js';

const SYSTEM =
  '你是一个严谨的学习规划助手。你只输出 JSON，不输出任何解释文字，不使用 markdown 代码块。所有数值必须是 JSON 数字类型。';

export const MAX_AI_POINTS = 60;

/* ---------------- 无大纲：AI 造知识点 ---------------- */

function goalBrief(goal) {
  const lines = [
    `- 目标：${goal.title}`,
    `- 类型：${goalLabel(goal.goal_type)}`,
  ];
  if (goal.description) lines.push(`- 详情：${goal.description}`);
  if (goal.weak_points?.length) lines.push(`- 薄弱点：${goal.weak_points.join('、')}`);
  if (goal.conditions) lines.push(`- 条件/偏好：${goal.conditions}`);
  lines.push(`- 自评能力：${goal.ability}/5（1=完全新手，5=很熟）`);
  lines.push(`- 可用总天数：${goal.total_days} 天`);
  lines.push(
    `- 每天可用：工作日 ${goal.workday_hours}h，周末 ${goal.weekend_hours}h`,
  );
  return lines.join('\n');
}

function goalLabel(t) {
  return {
    exam: '考试备考（期末/考研/考证）',
    skill: '技能学习（要能动手做出东西）',
    cert: '资格认证',
    project: '项目开发',
    other: '其他',
  }[t] || '其他';
}

/** 不同目标类型的知识点风格提示 */
function styleHint(type, ability) {
  const beginner = ability <= 2;
  const byType = {
    exam: `这是备考。知识点应该是教材章节或考点模块，不要出现"刷真题"这种整体动作（那是阶段检查）。
${beginner ? '学习者基础弱，请把章节切细一些，先补基础概念。' : '学习者有基础，可以包含综合题型。'}`,
    skill: `这是学一门技能。知识点应该是可操作的技能单元（工具怎么用、某类效果怎么做、某类问题怎么排），
最后要能独立做出一个东西。不要用"第一章、第二章"这种教材口吻。`,
    cert: `这是考证。知识点应对应考纲模块与评分点，**不要**出现"刷真题"作为知识点。`,
    project: `这是做项目。知识点应该是开发阶段（需求拆解、结构设计、某个模块实现、联调、交付），
每个都要能直接动手做。`,
    other: '按用户描述的实际内容拆成可执行的单元。',
  };
  return byType[type] || byType.other;
}

/**
 * 让模型生成知识点清单。
 *
 * @returns {Promise<{points, source}>}
 *   source: 'ai' | 'fallback'
 */
export async function aiGeneratePoints(goal) {
  const user = `根据下面的目标，列出这个学习者真正需要掌握的**知识点单元**。

【目标信息】
${goalBrief(goal)}

【风格要求】
${styleHint(goal.goal_type, goal.ability)}

【硬性规则】
1. 列出 6–20 个知识点，**按学习先后排序**（先基础后进阶）
2. 每个知识点是一个"一次能学完"的单元，不要太大也不要太碎
3. title 不超过 20 个字，必须是具体内容，不能是"学习基础知识"这种空话
4. 重复的薄弱点不需要单独成点，但要排在更靠前的位置
5. 不要输出"复习""刷题""总结"这类整体动作

只输出 JSON：
{"points":[{"id":"k1","title":"变量与类型","reason":"后续一切的基础","priority":"high"}]}`;

  const result = await chatJSON({
    label: '知识点生成',
    system: SYSTEM,
    user,
    validate: validateAiPoints,
    // 这个兜底只在 mock 模式/彻底失败时用；正常由调用方接住异常
    mock: () => {
      const pts = fallbackPoints(goal).map((p, i) => ({
        id: `k${i + 1}`,
        title: p.title,
        reason: '',
        priority: 'medium',
      }));
      return { points: pts };
    },
    maxRepair: 2,
  });

  return {
    points: result.points.map((p, i) => ({
      id: p.id,
      num: '',
      title: p.title,
      level: 1,
      chapter: p.title,
      label: p.title,
      batch: 0,
      aiReason: p.reason || '',
      aiPriority: p.priority || 'medium',
      order: i,
    })),
    // mock 模式下内容其实是规则模板，不能标成 AI
    source: isMockMode() ? 'fallback' : 'ai',
  };
}

/** 校验 AI 返回的知识点：数量、重复、空标题 */
export function validateAiPoints(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.points) ? raw.points : null;
  if (!list) return { ok: false, errors: ['缺少 points 数组'] };

  const errors = [];
  const seen = new Set();
  const out = [];

  for (const [i, p] of list.entries()) {
    const title = typeof p?.title === 'string' ? p.title.trim() : '';
    if (!title) {
      errors.push(`第 ${i + 1} 个知识点没有 title`);
      continue;
    }
    if (title.length > 30) {
      errors.push(`「${title}」标题太长（${title.length} 字，上限 30）`);
      continue;
    }
    const id = typeof p?.id === 'string' && p.id.trim() ? p.id.trim() : `k${i + 1}`;
    if (seen.has(id)) {
      errors.push(`id 重复：${id}`);
      continue;
    }
    seen.add(id);
    out.push({
      id,
      title,
      reason: typeof p?.reason === 'string' ? p.reason.slice(0, 60) : '',
      priority: ['high', 'medium', 'low'].includes(p?.priority) ? p.priority : 'medium',
    });
  }

  if (out.length < 4) errors.push(`知识点太少（${out.length} 个，至少 4 个）`);
  if (out.length > MAX_AI_POINTS) errors.push(`知识点太多（${out.length} 个，上限 ${MAX_AI_POINTS}）`);
  if (errors.length) return { ok: false, errors };

  return { ok: true, value: { points: out } };
}

/* ---------------- 有大纲：AI 细化 ---------------- */

/**
 * 让模型在不增删知识点的前提下，给出顺序、时长、依赖、优先级。
 *
 * 分批处理：知识点超过 BATCH_SIZE 时分多次调用，保证 200+ 条也处理得完。
 */
export async function aiRefinePoints(goal, points, batchSize = 40) {
  const byId = new Map(points.map((p) => [p.id, p]));
  const order = [];
  const hours = {};
  const priority = {};

  for (let i = 0; i < points.length; i += batchSize) {
    const batch = points.slice(i, i + batchSize);
    const list = batch
      .map((p) => `[${p.id}] ${p.num ? `${p.num} ` : ''}${p.label || p.title}`)
      .join('\n');

    const user = `下面是已经确定的知识点清单。**不要增删，不要改 title**，只做三件事：
1. 给出这部分的学习顺序（按依赖关系）
2. 给每个知识点建议总学习时长（小时，0.3–4）
3. 标出优先级（high 表示薄弱或关键前置）

【目标】${goal.title}（${goalLabel(goal.goal_type)}）
【薄弱点】${goal.weak_points?.length ? goal.weak_points.join('、') : '（无）'}
【每天的可用时长】工作日 ${goal.workday_hours}h，周末 ${goal.weekend_hours}h
【本批知识点（共 ${batch.length} 个，全清单 ${points.length} 个）】
${list}

只输出 JSON，order 必须包含本批全部 ID：
{"order":["${batch[0]?.id || 'p1'}"],"hours":{"${batch[0]?.id || 'p1'}:0.8},"priority":{"${batch[0]?.id || 'p1'}:"high"}}`;

    const raw = await chatJSON({
      label: `知识点细化（第 ${Math.floor(i / batchSize) + 1} 批）`,
      system: SYSTEM,
      user,
      validate: (r) => validateRefinement(r, batch.map((p) => p.id)),
      mock: () => ({ order: batch.map((p) => p.id), hours: {}, priority: {} }),
      maxRepair: 1,
      // 部分批次失败不应让整份计划失败，由调用方决定
    });

    order.push(...raw.order);
    Object.assign(hours, raw.hours || {});
    Object.assign(priority, raw.priority || {});
  }

  return { order, hours, priority, byId, mock: isMockMode() };
}

/**
 * 校验细化结果：
 *   - order 必须包含本批全部 ID（不能漏）
 *   - 不能出现本批以外的 ID（不能塞新的）
 *   - 不能重复
 *   - 时长在 0.3–4 之间
 */
export function validateRefinement(raw, expectedIds) {
  const errors = [];
  const expected = new Set(expectedIds);

  const order = Array.isArray(raw?.order) ? raw.order.filter((x) => typeof x === 'string') : [];
  const seen = new Set();

  for (const id of order) {
    if (!expected.has(id)) {
      errors.push(`order 里出现了不属于本批的 ID：${id}`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`order 里 ID 重复：${id}`);
      continue;
    }
    seen.add(id);
  }

  const missing = expectedIds.filter((id) => !seen.has(id));
  if (missing.length > 0) {
    errors.push(`order 缺少 ${missing.length} 个知识点：${missing.slice(0, 5).join('、')}`);
  }

  const hours = {};
  if (raw?.hours && typeof raw.hours === 'object') {
    for (const [k, v] of Object.entries(raw.hours)) {
      if (!expected.has(k)) continue;
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0.3 && n <= 4) hours[k] = Math.round(n * 10) / 10;
    }
  }

  const prio = {};
  if (raw?.priority && typeof raw.priority === 'object') {
    for (const [k, v] of Object.entries(raw.priority)) {
      if (!expected.has(k)) continue;
      if (['high', 'medium', 'low'].includes(v)) prio[k] = v;
    }
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { order, hours, priority: prio } };
}

/**
 * 把细化结果应用到知识点上。
 * 关键：**集合完全不变**，只调整顺序和附加建议。
 */
export function applyRefinement(points, refined) {
  const byId = new Map(points.map((p) => [p.id, p]));

  const ordered = (refined.order || []).map((id) => byId.get(id)).filter(Boolean);
  const orderSet = new Set(refined.order || []);
  const rest = points.filter((p) => !orderSet.has(p.id));

  const merged = [...ordered, ...rest];

  // 防御：如果还有漏掉的，从原数组补回来，绝不丢点
  for (const p of points) {
    if (!merged.find((x) => x.id === p.id)) merged.push(p);
  }

  for (const p of merged) {
    const h = refined.hours?.[p.id];
    if (Number.isFinite(h)) p.suggested_hours = h;
    const pr = refined.priority?.[p.id];
    if (pr) p.aiPriority = pr;
  }

  // 就地改顺序，保持引用不变
  points.length = 0;
  points.push(...merged);
  return points;
}