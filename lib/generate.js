// 编排层：目标 → 阶段 → 天数分配 → 模板 → 展开 → 校验。
// 任何一步 AI 失败都退到规则模板，保证演示现场永远有输出。

import {
  validateGoal, validatePhases, validateTemplate, validateDetails,
  validateReport, checkPlanInvariants, ValidationError,
} from './schema.js';
import { buildCalendar, expandPlan } from './expand.js';
import { allocateDays } from './allocate.js';
import { phasesPrompt, templatePrompt, detailsPrompt, reportPrompt } from './prompts.js';
import { chatJSON, providerInfo, getUsage } from './llm.js';
import { makeMockPhases, makeMockTemplate, makeMockDetails, makeMockReport } from './mock.js';
import { deriveAction } from './report.js';
import { taskSignature, applyDurationBias } from './duration-history.js';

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

  if (availableDays < 6) {
    throw new Error(`可用学习日只有 ${availableDays} 天，太少了。请延长总天数，或减少禁用日。`);
  }

  // 用这个人的历史打卡数据修正每个任务的预估时长。
  // 没有足够数据时 history.ok 为 false，下面所有修正自动跳过。
  const history = goal.duration_history || null;

  // 第 1 步：阶段划分（AI 出比例，代码算天数）
  const phases = await runStep({
    label: '阶段划分',
    user: phasesPrompt(goal, availableDays),
    validate: (raw) => collect(() => validatePhases(raw, availableDays)),
    mock: () => makeMockPhases(goal, availableDays),
  });

  const allocations = allocateDays(availableDays, phases.map((p) => p.weight));

  // 第 2 步：每个阶段一个节奏模板（AI 出节奏，代码排日期）
  const templates = [];
  for (let i = 0; i < phases.length; i++) {
    const phase = phases[i];
    const raw = await runStep({
      label: `「${phase.phase_name}」阶段模板`,
      user: templatePrompt(goal, phase, allocations[i], history),
      validate: (v) => collect(() => validateTemplate(v, phase)),
      mock: () => makeMockTemplate(phase, goal),
      // 整天都是做题/复盘就退回去重生成——新知识点没学就刷题是无效的
      accept: (value) => lacksNewLearning(value, i === phases.length - 1),
    });

    // 模型出完节奏后，用历史数据把时长按这个人的真实速度校正一遍。
    // 这是纯规则，不依赖模型是否听话。
    templates.push(tuneTemplateDuration(raw, history, phase));
  }

  // 第 3 步：确定性展开（装箱 + 禁用日 + 时长上限）
  const { days, stats } = expandPlan({ goal, phases, allocations, templates });

  const plan = {
    goal,
    phases,
    allocations,
    available_days: availableDays,
    templates,
    days,
    stats,
    meta: { ...providerInfo(), generated_at: new Date().toISOString(), usage: getUsage() },
  };

  const errors = checkPlanInvariants(goal, plan);
  if (errors.length) {
    throw new Error(`计划未通过不变量检查：\n- ${errors.join('\n- ')}`);
  }

  return plan;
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
