// 编排层：目标 → 阶段 → 天数分配 → 模板 → 展开 → 校验。
// 任何一步 AI 失败都退到规则模板，保证演示现场永远有输出。

import {
  validateGoal, validateDetails, validateReport, checkPlanInvariants, ValidationError,
} from './schema.js';
import { buildCalendar, expandPlan } from './expand.js';
import { buildPointList } from './points.js';
import {
  aiGeneratePoints, aiRefinePoints, applyRefinement,
} from './ai-points.js';
import { detailsPrompt, reportPrompt } from './prompts.js';
import { chatJSON, providerInfo, getUsage } from './llm.js';
import { makeMockDetails, makeMockReport } from './mock.js';
import { deriveAction } from './report.js';

const SYSTEM = '你是一个严谨的学习规划助手。你只输出 JSON，不输出任何解释文字，不使用 markdown 代码块。所有数值必须是 JSON 数字类型。';

function collect(fn) {
  try {
    return { ok: true, value: fn() };
  } catch (err) {
    if (err instanceof ValidationError) return { ok: false, errors: err.errors };
    throw err;
  }
}

async function runStep({ label, user, validate, mock, accept = null }) {
  try {
    return await chatJSON({ label, system: SYSTEM, user, validate, mock, accept });
  } catch (err) {
    // 降级：宁可给一份规则生成的计划，也不要给用户一个白屏
    console.warn(`[降级] ${label}：${err.message}`);
    const obj = mock();
    const r = validate(obj);
    if (!r.ok) throw new Error(`${label} 降级后仍不合法：${(r.errors || []).join('；')}`);
    return r.value ?? obj;
  }
}

/**
 * 一天里有没有"学新内容"的任务。
 *
 * 允许最后一阶段（模考冲刺）只有练和复盘——那时候已经没有新内容要学了。
 * 其他阶段整天做题/复盘说明模型跳过了学习环节，让它重来。
 */
function lacksNewLearning(template, isFinalPhase) {
  if (isFinalPhase) return true;

  const days = template?.days || [];
  if (!days.length) return true;

  // 至少一半的天数要有 learn，避免"5 天里只有 1 天学"
  const withLearn = days.filter((d) =>
    (d.tasks || []).some((t) => t.kind === 'learn'),
  ).length;

  return withLearn >= Math.ceil(days.length / 2);
}

/**
 * 按用户真实节奏校正模板里每个任务的时长。
 *
 * 为什么要在这里做、而不是只靠提示词：
 * 模型经常忽略"按真实节奏估"的叮嘱，而时长偏了会直接影响
 * 每天的容量分配（排太满 → 做不完 → 越来越不想打开）。
 * 所以用规则兜底，保证一定生效。
 */
function tuneTemplateDuration(template, history, phase) {
  if (!history?.ok) return template;

  const days = (template.days || []).map((d) => ({
    ...d,
    tasks: (d.tasks || []).map((t) => {
      // 用 kind 兜底：模型没给 kind 时按内容猜
      const withKind = t.kind ? t : { ...t, kind: taskSignature(t.content).split(':')[0] || null };
      return applyDurationBias(withKind, history);
    }),
  }));

  return { ...template, days };
}

export async function generatePlan(rawGoal) {
  const goal = validateGoal(rawGoal);
  const calendar = buildCalendar(goal);
  const availableDays = calendar.available.length;

  if (availableDays < 1) {
    throw new Error('没有可用的学习日。请延长总天数，或减少禁用日。');
  }

  /* ---------- 第 1 步：得到知识点清单（AI 优先，规则兜底） ---------- */

  const parsed = buildPointList(goal);
  let points = parsed.points;
  let source = parsed.source; // 'syllabus' | 'fallback'
  let aiUsed = false;
  let aiError = '';

  if (source === 'syllabus') {
    // 有大纲：AI 只细化顺序/时长/优先级，不增删知识点
    try {
      const refined = await aiRefinePoints(goal, points, 40);
      applyRefinement(points, refined);
      // mock 模式下细化其实没发生，来源仍是"大纲原文"
      aiUsed = !refined.mock;
      if (refined.mock) aiError = '当前是规则模式（没有可用的 AI 配置）';
    } catch (err) {
      aiError = err.message;
      console.warn(`[降级] 大纲细化失败，按大纲原文顺序排：${err.message}`);
    }
  } else {
    // 没有大纲：让 AI 按目标类型造一份，而不是套通用六个词
    try {
      const ai = await aiGeneratePoints(goal);
      points = ai.points;
      // mock 时 ai.source 已经是 'fallback'
      source = ai.source === 'ai' ? 'ai' : 'fallback';
      aiUsed = ai.source === 'ai';
      if (!aiUsed) aiError = '当前是规则模式（没有可用的 AI 配置），按目标类型套用规则清单';
    } catch (err) {
      aiError = err.message;
      console.warn(`[降级] AI 生成知识点失败，用规则兜底：${err.message}`);
      source = 'fallback';
    }
  }

  /* ---------- 第 2 步：确定性排程 ---------- */

  const { days, stats, points: finalPoints } = expandPlan({ goal, points });

  const phases = buildPhases(finalPoints, availableDays);

  // 每个任务都带上它是怎么来的，页面可以展示
  const provenance = aiUsed
    ? source === 'syllabus'
      ? '大纲 + AI 细化顺序'
      : 'AI 生成知识点'
    : source === 'syllabus'
      ? '大纲原文（AI 未参与）'
      : '规则兜底';

  const plan = {
    goal,
    syllabus_source: source,
    points_source: provenance,
    ai_used: aiUsed,
    ai_error: aiError || null,
    points: finalPoints,
    phases,
    available_days: availableDays,
    days,
    stats,
    meta: {
      ...providerInfo(),
      generated_at: new Date().toISOString(),
      usage: getUsage(),
      no_syllabus: parsed.source === 'fallback',
      syllabus_raw_count: parsed.totalFromSyllabus,
      batches: parsed.batches || 1,
    },
  };

  const errors = checkPlanInvariants(goal, plan);
  if (errors.length) {
    throw new Error(`计划未通过不变量检查：\n- ${errors.join('\n- ')}`);
  }

  return plan;
}

/** 按 AI 给的顺序/时长铺一个展示用的阶段划分（不参与排程） */
function buildPhases(points, availableDays) {
  if (points.length === 0) return [];
  const third = Math.max(1, Math.ceil(points.length / 3));
  const names = ['基础梳理', '专项突破', '综合冲刺'];
  const out = [];

  for (let i = 0; i < 3; i += 1) {
    const slice = points.slice(i * third, (i + 1) * third);
    if (!slice.length) continue;
    out.push({
      phase_name: names[i],
      task_types: i === 0 ? ['学习', '练习'] : i === 1 ? ['学习', '练习', '复盘'] : ['练习', '复盘'],
      points: slice.map((p) => p.id),
      days: Math.round((availableDays * slice.length) / points.length),
    });
  }

  return out;
}

// 按需补充任务细节：只给前 count 天做，避免一次生成几百条把 token 烧穿。
export async function enrichDetails(plan, count = 1) {
  const targets = plan.days.filter((d) => d.tasks.length > 0).slice(0, count);

  for (const day of targets) {
    const details = await runStep({
      label: `${day.date} 任务细节`,
      user: detailsPrompt(plan.goal, day),
      validate: (raw) => collect(() => validateDetails(raw, day)),
      mock: () => makeMockDetails(day),
    });

    day.tasks = day.tasks.map((t, i) => ({ ...t, details: details[i] ?? null }));
  }

  return plan;
}

// 周报复盘：数字由 report.js 算好，模型只负责解释和给建议
export async function generateReport(plan, stats) {
  if (stats.due_tasks === 0) {
    return {
      summary: '这一周还没有到期的任务，等有了打卡记录再生成复盘。',
      findings: [],
      adjustments: [],
      encouragement: '',
      empty: true,
    };
  }

  const validated = await runStep({
    label: `第 ${stats.week_index} 周复盘`,
    user: reportPrompt(plan.goal, stats),
    validate: (raw) => collect(() => validateReport(raw)),
    mock: () => makeMockReport(stats),
  });

  // 模型没给动作时用规则补一个，保证"一键应用"总是可用
  return { ...validated, action: validated.action ?? deriveAction(stats) };
}
