// 学习报告的「AI 小结」。
//
// 输入是已经由代码算好的数字（buildProfileStats 的结果），模型只负责
// 把数字讲成人话：这周学得怎么样、下一步该干什么。
// 失败（无 key / 超时 / 校验不过）时退回规则生成的小结，报告照样能看。

import { chatJSON } from './llm.js';

const SYSTEM =
  '你是一个学习教练助手，说话具体、温和、不说空话。你只输出 JSON，不输出任何解释文字，不使用 markdown 代码块。';

function briefOf(stats, memories) {
  const s = stats || {};
  const learning = s.learning || {};
  const tasks = s.tasks || {};
  const lines = [];

  lines.push(`今日 ${s.today || ''}`);
  lines.push(`累计学习 ${learning.totalHours ?? 0} 小时（${learning.totalMinutes ?? 0} 分钟），有学习的天数 ${learning.activeDays ?? 0} 天`);
  lines.push(`连续学习 ${s.streak ?? 0} 天`);
  lines.push(`完成任务 ${tasks.done ?? 0}/${tasks.total ?? 0}（${tasks.percent ?? 0}%），今日 ${tasks.todayDone ?? 0}/${tasks.todayTotal ?? 0}，近 7 天完成 ${tasks.weekDone ?? 0} 项`);

  if (Array.isArray(s.planSummaries) && s.planSummaries.length) {
    lines.push('各计划完成度：');
    for (const p of s.planSummaries.slice(0, 6)) {
      lines.push(`- 「${p.title}」 ${p.done}/${p.total}（${p.percent}%）`);
    }
  }

  // 最近 7 天趋势
  const trend = Array.isArray(s.trend) ? s.trend : [];
  if (trend.length) {
    const total = trend.reduce((a, d) => a + (Number(d.minutes) || 0), 0);
    const active = trend.filter((d) => (Number(d.minutes) || 0) > 0).length;
    lines.push(`最近 7 天共学 ${Math.round(total)} 分钟，有 ${active} 天在学`);
  }

  if (Array.isArray(memories) && memories.length) {
    const weak = memories.filter((m) => m.kind === 'weak').map((m) => m.text).slice(0, 5);
    if (weak.length) lines.push(`薄弱点：${weak.join('、')}`);
    const pattern = memories.filter((m) => m.kind === 'pattern').map((m) => m.text).slice(0, 3);
    if (pattern.length) lines.push(`学习习惯：${pattern.join('；')}`);
  }

  return lines.join('\n');
}

function aiPrompt(stats, memories) {
  return `请根据下面的学习数据，写一份简短的「学习小结」。

【数据】
${briefOf(stats, memories)}

【要求】
1. summary：2–3 句总体评价。必须引用上面至少两个数字（时长、完成率、连续天数、最近 7 天等）。
2. highlights：1–3 条做得好的地方（基于数据，比如坚持了几天、某个计划完成度高）。
3. suggestions：1–3 条下一步建议，具体到能马上做，例如「明天先把 X 计划剩下的 3 项做完」。
4. 语气温和、鼓励但不空泛，不要「继续加油」这种话。
5. 只输出 JSON：
{"summary":"","highlights":[""],"suggestions":[""]}`;
}

function validateSummary(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { ok: false, errors: ['不是对象'] };
  const summary = String(obj.summary || '').trim();
  if (!summary) errors.push('summary 不能为空');
  if (summary.length > 300) errors.push('summary 太长');
  // 只接受字符串/数字，避免模型给对象导致显示 "[object Object]"
  const clean = (arr) =>
    Array.isArray(arr)
      ? arr
          .filter((x) => typeof x === 'string' || typeof x === 'number')
          .map((x) => String(x).trim())
          .filter(Boolean)
          .slice(0, 3)
      : [];
  const highlights = clean(obj.highlights);
  const suggestions = clean(obj.suggestions);
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      summary,
      highlights: highlights.map((x) => String(x).trim()),
      suggestions: suggestions.map((x) => String(x).trim()),
      source: obj.source === 'rule' ? 'rule' : 'ai',
    },
  };
}

/** 规则兜底：没有 AI 也能给一段像样的总结 */
function ruleSummary(stats) {
  const s = stats || {};
  const learning = s.learning || {};
  const tasks = s.tasks || {};
  const hours = learning.totalHours ?? 0;
  const done = tasks.done ?? 0;
  const total = tasks.total ?? 0;
  const rate = total ? Math.round((done / total) * 100) : 0;
  const streak = s.streak ?? 0;

  const summary = `累计学习 ${hours} 小时，完成任务 ${done}/${total}（${rate}%），连续学习 ${streak} 天。`;
  const highlights = [];
  if (streak >= 2) highlights.push(`连续学习 ${streak} 天，节奏在保持`);
  if (rate >= 50) highlights.push(`完成率 ${rate}%，超过一半的任务已完成`);
  if ((learning.activeDays ?? 0) >= 7) highlights.push(`有 ${learning.activeDays} 天在学，投入比较稳定`);

  const suggestions = [];
  if (total && rate < 50) suggestions.push('接下来先挑一项最简单的任务开始，把节奏找回来');
  else if (total) suggestions.push('保持现在的节奏，明天按计划继续');
  if ((learning.activeDays ?? 0) < 5) suggestions.push('试着每天固定留出一小段学习时间');

  return { summary, highlights, suggestions, source: 'rule' };
}

/**
 * 生成学习报告的小结（AI 优先，失败退回规则）。
 * @returns {Promise<{summary:string, highlights:string[], suggestions:string[], source:'ai'|'rule'}>}
 */
export async function buildReportSummary(stats, memories) {
  try {
    const ai = await chatJSON({
      label: '学习报告小结',
      system: SYSTEM,
      user: aiPrompt(stats, memories),
      validate: validateSummary,
      timeoutMs: 12000,
      mock: () => {
        const r = ruleSummary(stats);
        return { summary: r.summary, highlights: r.highlights, suggestions: r.suggestions, source: 'rule' };
      },
      maxRepair: 1,
    });
    if (ai && ai.summary) return ai;
  } catch (err) {
    console.warn('[学习报告] AI 小结失败，降级规则:', err?.message || err);
  }
  return ruleSummary(stats);
}
