// 卷卷的「主动建议」AI 版。
//
// 分工：
//   - 规则引擎（pet-advice.js 的 pickSuggestion）决定「该不该说」和「说什么类型」
//     —— 免打扰、冷却、门槛、优先级都是确定性的事，规则更准，而且它决定了
//     这条建议带哪些可执行动作（actions）和数据（data）。
//   - AI 负责「怎么说」：把已经算好的快照 + 规则判定的类型给它，
//     让它写一条具体、有依据的 title / body / reason。
//   - 任何一步失败（超时、校验不过、无 key）→ 直接用规则版原文，不报错。
//
// 这样既保住了「去掉 AI 仍能正常用」，又让 AI 承担了主要表达。
// kind 与 actions 保持规则版，保证按钮语义与建议内容一致。

import { chatJSON } from './llm.js';
import { pickSuggestion, localHour, inQuietHours } from './pet-advice.js';

const SYSTEM =
  '你是一个学习教练助手，口吻温和、具体、不说空话。你只输出 JSON，不输出任何解释文字，不使用 markdown 代码块。';

/** 把 sensing 快照压缩成一段模型能读懂的文字（数字全由代码算好） */
function sensingBrief(sensing) {
  const today = sensing.today || {};
  const recent = sensing.recent || {};
  const lines = [];

  lines.push(`今天：${today.date || ''}，今日任务 ${today.done || 0}/${today.total || 0} 项`);
  if (recent && typeof recent === 'object') {
    const parts = [];
    if (recent.due != null) parts.push(`近 7 天到期 ${recent.due} 项`);
    if (recent.done != null) parts.push(`完成 ${recent.done} 项`);
    if (recent.rate != null) parts.push(`完成率 ${recent.rate}%`);
    if (recent.daysMissed) parts.push(`连续 ${recent.daysMissed} 天没动`);
    if (parts.length) lines.push(parts.join('，'));
  }
  if (sensing.nearestDeadline) {
    const d = sensing.nearestDeadline;
    lines.push(`最近截止：「${d.title}」还有 ${d.daysLeft} 天，剩 ${d.remainingTasks} 项`);
  }
  if (Array.isArray(sensing.plans)) {
    for (const p of sensing.plans) {
      lines.push(
        `- 计划「${p.title}」：完成 ${p.doneTasks}/${p.totalTasks}（${p.completionRate ?? 0}%），剩 ${p.remainingTasks} 项，还有 ${p.daysLeft} 天，逾期 ${p.overdueCount || 0} 项`,
      );
    }
  }
  if (sensing.focusing) lines.push('（用户当前正在专注学习中）');
  return lines.join('\n');
}

function advicePrompt(sensing, kindLabel) {
  return `你是学习教练「卷卷」，请根据下面用户的真实学习数据，写一条建议的文案。

【数据】
${sensingBrief(sensing)}

【这次要说的类型】${kindLabel}（类型由系统判定，你不能改，文案要贴着这个类型说）

【要求】
1. title：一句话标题，不超过 22 个字，直接说事（如「概率论还剩 5 天，进度落后」）。
2. body：1–2 句具体建议，必须引用上面的数字（完成率、剩余项数、天数等），不要说「加油」「继续努力」。
3. reason：为什么说这条（一句依据，引用数字）。
4. 语气温和、不指责；用户已经做得很好的时候要肯定。
5. 只输出 JSON：
{"title":"","body":"","reason":""}`;
}

/** 每种建议类型的中文说明（给模型看，别让它猜 kind 是什么意思） */
const KIND_LABEL = {
  deadline_risk: '临近截止，还有没做完的任务',
  overdue_pile: '有逾期堆着的任务',
  not_started: '今天还没开始学',
  low_rate: '连续几天完成率低',
  stage_review: '一个阶段做完，该复盘了',
  ahead: '提前完成了，可以往前提',
  pick_next: '今天在学，可以挑下一项',
};

function validateAdvice(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['不是对象'] };
  // 只接受字符串，避免模型给对象导致显示 "[object Object]"
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const body = typeof obj.body === 'string' ? obj.body.trim() : '';
  if (!title) errors.push('title 不能为空');
  if (title.length > 40) errors.push('title 太长');
  if (!body) errors.push('body 不能为空');
  if (body.length > 240) errors.push('body 太长');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      body,
      reason: typeof obj.reason === 'string' ? obj.reason.trim().slice(0, 120) : '',
      source: obj.source === 'rule' ? 'rule' : 'ai',
    },
  };
}

/**
 * AI 版建议。
 *
 * @param {object} sensing  buildSensing() 的结果
 * @param {object} opts     同 pickSuggestion（hour/quiet/lastSaid/ignoreCooldown）
 * @returns {Promise<object|null>}
 *   - 规则判定不该说 → null（与规则版一致）
 *   - AI 正常 → { ...规则版, title, body, reason, source:'ai' }
 *   - AI 失败 → { ...规则版, source:'rule' }
 */
export async function pickSuggestionAI(sensing, opts = {}) {
  if (!sensing || !sensing.hasAnyPlan) return null;

  // 1) 先做确定性判断：免打扰 / 专注
  const hour = opts.hour ?? localHour();
  const quiet = opts.quiet;
  if (!opts.ignoreCooldown) {
    if (inQuietHours(hour, quiet)) return null;
    if (sensing.focusing) return null;
  }

  // 2) 规则引擎先定「这条建议的 kind 和动作」
  const ruleAdvice = pickSuggestion(sensing, opts);
  if (!ruleAdvice) return null; // 规则认为现在没话可说

  // 3) 让 AI 重写文案（kind/actions/data 全部保留规则版）
  try {
    const ai = await chatJSON({
      label: '卷卷主动建议',
      system: SYSTEM,
      user: advicePrompt(sensing, KIND_LABEL[ruleAdvice.kind] || ruleAdvice.kind),
      validate: validateAdvice,
      timeoutMs: 10000,
      mock: () => ({
        title: ruleAdvice.title,
        body: ruleAdvice.body,
        reason: ruleAdvice.reason || '',
        source: 'rule',
      }),
      maxRepair: 1,
    });

    if (ai && ai.title && ai.body) {
      return {
        ...ruleAdvice,
        title: ai.title,
        body: ai.body,
        reason: ai.reason || ruleAdvice.reason || '',
        source: ai.source === 'rule' ? 'rule' : 'ai',
        at: new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('[卷卷建议] AI 失败，降级规则:', err?.message || err);
  }

  return { ...ruleAdvice, source: 'rule' };
}
