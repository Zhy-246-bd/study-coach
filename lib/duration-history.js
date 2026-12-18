// 从历史打卡里算出"这个用户做某类任务实际要多久"。
//
// 有两类证据：
//   1. 真实用时（real_hours）：用户打卡后自己填的，最准
//   2. 手动改过时长（task_hours_edit）：用户觉得估得不对，主动改的
// 两者都会沉淀成"某类任务该给多少小时"，下次生成计划时直接用上。
//
// 纯函数，方便单测；不依赖数据库。

import { parseDate, fmtDate, addDays } from './dates.js';

/** 时长偏好的数据来源至少要这么多条，少于这个数就当没有——样本太小的平均值不可信 */
const MIN_SAMPLES = 3;

/** 单条记录最多影响多少（避免一次极端值把整体带偏） */
const CLAMP_RATIO = { min: 0.4, max: 2.5 };

/**
 * 从任务内容里提炼一个稳定的"类型标签"，用于跨任务匹配。
 *
 * 我们不指望精确匹配同一个任务——同一个知识点会写成不同句子。
 * 所以按"动作 + 知识点"归类：
 *   "1.1 随机事件·看讲义并做笔记" → learn:随机事件
 *   "随机事件基础题 8 道"        → practice:随机事件
 */
export function taskSignature(content) {
  const s = String(content || '').trim();
  if (!s) return '';

  // 动作词决定 kind；顺序有讲究，先匹配更具体的
  const kindRules = [
    [/看讲义|看教材|看视频|看课程|听讲|读教材|学新|理解概念|过一遍|回看|精读|通读/, 'learn'],
    [/错题|复盘|总结|查漏|整理|回顾/, 'review'],
    [
      /题|练习|刷题|做卷|模考|测试|背单词|背词|默写|听写|朗读|跟读|口语|写作|翻译|作文|听力/,
      'practice',
    ],
  ];

  let kind = '';
  for (const [re, k] of kindRules) {
    if (re.test(s)) {
      kind = k;
      break;
    }
  }
  if (!kind) return '';

  // 提炼知识点：去掉编号、动作词、数量词
  const topic = s
    .replace(/^\s*[\d.]+\s*/, '') // 开头的 1.1 / 2.3.1
    .replace(/第[一二三四五六七八九十]+[章节]/g, '')
    .replace(/看讲义并做笔记|看讲义|看教材|看视频|看课程|听讲|读教材|学新|理解概念|过一遍|回看|精读|通读/g, '')
    .replace(/错题|复盘|总结|查漏补缺|整理|回顾/g, '')
    .replace(/基础题|中等题|提高题|专项|练习|刷题|做卷|模考|测试|题/g, '')
    .replace(/背单词|背词|默写|听写|朗读|跟读|口语|写作|翻译|作文|听力/g, '')
    .replace(/\d+\s*道|\d+\s*个|\d+\s*页/g, '')
    .replace(/[·•、,，。:：()（）\s]/g, '')
    .slice(0, 12);

  return topic ? `${kind}:${topic}` : kind;
}

/**
 * 把一条历史记录折算成"实际用时 / 预估用时"的比例。
 * 只用真正完成了、并且两个数都有效的记录。
 */
function ratioOf(row) {
  const est = Number(row.estimated_hours);
  if (!Number.isFinite(est) || est <= 0) return null;

  // 优先用用户填的真实用时
  const real = Number(row.real_hours);
  if (Number.isFinite(real) && real > 0) {
    return { ratio: real / est, source: 'real' };
  }

  // 其次用"用户手动改过的时长"——他改了说明原估计不对
  const edited = Number(row.edited_hours);
  if (Number.isFinite(edited) && edited > 0 && edited !== est) {
    return { ratio: edited / est, source: 'edited' };
  }

  return null;
}

function clampRatio(r) {
  if (!Number.isFinite(r) || r <= 0) return null;
  return Math.min(CLAMP_RATIO.max, Math.max(CLAMP_RATIO.min, r));
}

/**
 * 汇总时长偏好。
 *
 * @param {Array} rows 每条形如
 *   { content, estimated_hours, real_hours?, edited_hours? }
 * @returns {{
 *   ok: boolean,            // 样本够不够
 *   samples: number,
 *   overallRatio: number,   // 全局：实际是预估的几倍（1.3 = 总是超时 30%）
 *   byKind: Record<string, {ratio:number, samples:number}>,
 *   bySignature: Record<string, {ratio:number, samples:number, hours:number}>,
 * }}
 */
export function summarizeDurationHistory(rows) {
  const list = Array.isArray(rows) ? rows : [];

  const byKind = {};
  const bySignature = {};
  let totalRatio = 0;
  let totalUsed = 0;

  for (const row of list) {
    const got = ratioOf(row);
    if (!got) continue;

    const ratio = clampRatio(got.ratio);
    if (ratio === null) continue;

    totalRatio += ratio;
    totalUsed += 1;

    const sig = taskSignature(row.content);
    if (!sig) continue;

    // 按类型（learn/practice/review）
    const kind = sig.split(':')[0];
    if (kind) {
      byKind[kind] = byKind[kind] || { sum: 0, samples: 0 };
      byKind[kind].sum += ratio;
      byKind[kind].samples += 1;
    }

    // 按"类型+知识点"
    bySignature[sig] = bySignature[sig] || { sum: 0, samples: 0, estSum: 0 };
    bySignature[sig].sum += ratio;
    bySignature[sig].samples += 1;
    bySignature[sig].estSum += Number(row.estimated_hours) || 0;
  }

  const round = (x) => Math.round(x * 100) / 100;

  const kindOut = {};
  for (const [k, v] of Object.entries(byKind)) {
    if (v.samples > 0) kindOut[k] = { ratio: round(v.sum / v.samples), samples: v.samples };
  }

  const sigOut = {};
  for (const [k, v] of Object.entries(bySignature)) {
    // 单个类型至少 2 条才用；否则一次偶然会把这类任务的时长带偏
    if (v.samples < 2) continue;
    sigOut[k] = {
      ratio: round(v.sum / v.samples),
      samples: v.samples,
      hours: round((v.estSum / v.samples) * (v.sum / v.samples)),
    };
  }

  return {
    ok: totalUsed >= MIN_SAMPLES,
    samples: totalUsed,
    overallRatio: totalUsed ? round(totalRatio / totalUsed) : 1,
    byKind: kindOut,
    bySignature: sigOut,
  };
}

/**
 * 按偏好修正一个任务的预估时长。
 *
 * 优先级：具体知识点 > 类型 > 全局。都没有就原样返回。
 */
export function applyDurationBias(task, history) {
  const hours = Number(task?.estimated_hours);
  if (!Number.isFinite(hours) || hours <= 0) return task;
  if (!history?.ok) return task;

  const sig = taskSignature(task.content);
  const kind = sig ? sig.split(':')[0] : task.kind;

  let ratio = null;
  let source = '';

  if (sig && history.bySignature?.[sig]?.hours) {
    // 具体类型有绝对时长时直接用，比比例更稳
    const h = history.bySignature[sig].hours;
    const next = Math.min(4, Math.max(0.5, Math.round(h * 10) / 10));
    return { ...task, estimated_hours: next, tuned: { source: 'signature', ratio: history.bySignature[sig].ratio } };
  }

  if (kind && history.byKind?.[kind]?.ratio) {
    ratio = history.byKind[kind].ratio;
    source = 'kind';
  } else if (history.overallRatio) {
    ratio = history.overallRatio;
    source = 'overall';
  }

  if (!ratio) return task;

  const next = Math.min(4, Math.max(0.5, Math.round(hours * ratio * 10) / 10));
  if (Math.abs(next - hours) < 0.1) return task;

  return { ...task, estimated_hours: next, tuned: { source, ratio } };
}

/** 给模型看的一段说明，讲清楚"这个人实际比预估慢还是快" */
export function durationHint(history) {
  if (!history?.ok) return '';

  const parts = [];
  const pct = Math.round((history.overallRatio - 1) * 100);

  if (Math.abs(pct) >= 10) {
    parts.push(
      pct > 0
        ? `这个人做完一个任务，实际用时通常比预估多 ${pct}%`
        : `这个人做完一个任务，实际用时通常比预估少 ${Math.abs(pct)}%`,
    );
  }

  const kindName = { learn: '看讲义这类学习任务', practice: '做题', review: '复盘整理' };
  for (const [k, v] of Object.entries(history.byKind || {})) {
    if (v.samples < 3) continue;
    const diff = Math.round((v.ratio - 1) * 100);
    if (Math.abs(diff) < 20) continue;
    parts.push(
      `${kindName[k] || k}：实际是预估的 ${v.ratio} 倍${diff > 0 ? '（偏乐观）' : '（可以在估长一点）'}`,
    );
  }

  if (!parts.length) return '';

  return `【他的真实节奏（来自 ${history.samples} 次打卡记录）】
${parts.map((p) => `- ${p}`).join('\n')}
排任务时请按这个真实节奏估时长，不要按理想状态估。`;
}

/**
 * 从数据库行里拼出 summarizeDurationHistory 需要的输入。
 *
 * @param {Array} plans       所有计划 [{ id, plan }]
 * @param {Array} checkins    所有打卡 [{ goal_id, date, task_index, status, real_hours }]
 * @param {Array} edits       手动改时长的记录（可选）
 */
export function buildHistoryRows(plans, checkins, edits = []) {
  // 先把每条打卡对应到它当时的任务内容与预估时长
  const taskIndex = new Map();
  for (const p of plans) {
    for (const day of p.plan?.days || []) {
      for (let i = 0; i < (day.tasks || []).length; i += 1) {
        const t = day.tasks[i];
        taskIndex.set(`${p.id}#${day.date}#${i}`, {
          content: t.content,
          estimated_hours: Number(t.estimated_hours) || 0,
        });
      }
    }
  }

  const editMap = new Map();
  for (const e of edits) {
    editMap.set(`${e.goal_id}#${e.date}#${e.task_index}`, Number(e.hours) || 0);
  }

  const rows = [];
  for (const c of checkins) {
    if (c.status !== 'done') continue;
    const key = `${c.goal_id}#${c.date}#${c.task_index}`;
    const t = taskIndex.get(key);
    if (!t) continue;

    rows.push({
      content: t.content,
      estimated_hours: t.estimated_hours,
      real_hours: c.real_hours,
      edited_hours: editMap.get(key),
    });
  }

  return rows;
}

export { MIN_SAMPLES };