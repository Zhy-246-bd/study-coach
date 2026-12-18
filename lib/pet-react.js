// 卷卷的即时反应：你点完一项，它针对"这一项"说一句话。
//
// 分两截：
//   1. 里程碑（第 1 项、全部完成、连续天数…）—— 代码判断，用固定句子，不调模型
//   2. 普通项 —— 调模型，5 秒超时，超时用模板
//
// 为什么要分开：里程碑是"确定要说的那种话"，让模型说反而会跑偏；
// 而且里程碑出现的时机最需要即时，不该等模型。

import { chatText } from './llm.js';

/**
 * 超时执行：到点就 reject，不等底层请求。
 *
 * llm.js 的 chatText 没有 timeout 参数（超时是全局 LLM_TIMEOUT_MS，默认 90 秒），
 * 改全局会影响生成计划这类长任务，所以在这里用 Promise.race 单独限时。
 * 超时的底层请求可能还在跑，但用户不用等——浪费一次 token 可以接受。
 */
const REACT_TIMEOUT_MS = 5000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      const t = setTimeout(() => reject(new Error('react-timeout')), ms);
      // node 环境下不要让定时器拖住进程
      if (typeof t.unref === 'function') t.unref();
    }),
  ]);
}

/* ---------------- 里程碑 ---------------- */

/**
 * 判断这次打卡是不是一个值得单独说的时刻。
 *
 * @param {object} ctx
 * @param {'done'|'undo'} ctx.kind     完成还是取消
 * @param {number} ctx.doneCount       今天完成了几项（含这一项）
 * @param {number} ctx.totalCount      今天一共几项
 * @param {number} ctx.streak          连续天数
 * @param {boolean} ctx.firstOfDay     是不是今天的第一项
 * @returns {string|null} 命中就返回类别，否则 null
 */
export function milestoneOf(ctx) {
  const { kind, doneCount, totalCount, streak, firstOfDay } = ctx;

  if (kind === 'undo') return 'undo';
  if (firstOfDay || doneCount === 1) return 'first';
  // doneCount 和 totalCount 来自不同的统计口径时（比如跨多个计划），
  // 只有 doneCount 确实达到 totalCount 才算"全做完"
  if (totalCount > 0 && doneCount === totalCount) return 'allDone';
  if (streak > 0 && [7, 14, 21, 30, 50, 100].includes(streak)) return 'streak';
  if (doneCount === 3) return 'third';
  if (totalCount > 0 && totalCount >= 4 && doneCount === Math.ceil(totalCount / 2)) return 'half';
  return null;
}

/* ---------------- 模板兜底 ---------------- */

const TEMPLATES = {
  undo: ['那项先放着。', '撤了就先歇会儿。', '好的，不算了。'],
  first: ['开工了。', '第一项完成了。', '今天动起来了。'],
  allDone: ['今天全做完了，收工。', '一项没剩，可以放松了。', '今天清空了。'],
  streak: ['连着 {streak} 天了。', '已经 {streak} 天没断。', '{streak} 天了，还稳。'],
  third: ['做完三项了。', '三项了，节奏起来了。', '已经三项。'],
  half: ['过半了，还剩 {left} 项。', '一半过去了。'],
  plain: [
    '{task}做完了。',
    '{task}，记下了。',
    '这项收了：{task}。',
    '{task}搞定。',
  ],
};

/** 同一件事同一天不会每次都换句子 */
function hashPick(list, seed) {
  if (!list.length) return '';
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 2147483647;
  return list[h % list.length];
}

/**
 * 模板兜底句。永远能返回一句非空的话。
 *
 * @param {object} ctx
 * @param {string} ctx.kind
 * @param {string} ctx.milestone   milestoneOf 的结果，可能为 null
 * @param {string} ctx.taskTitle
 * @param {number} ctx.streak
 * @param {number} ctx.left        今天还剩几项
 * @param {string} ctx.seed        用来稳定选句（一般用 日期+计划+序号）
 */
export function templateReact(ctx) {
  const { milestone, taskTitle, streak = 0, left = 0, seed = '' } = ctx;
  const list = TEMPLATES[milestone] || TEMPLATES.plain;
  const raw = hashPick(list, seed || String(taskTitle));

  return raw
    .replace('{task}', shortTitle(taskTitle))
    .replace('{streak}', String(streak))
    .replace('{left}', String(left));
}

/** 任务名太长会显得啰嗦，截短一点 */
function shortTitle(title) {
  const s = String(title || '').trim();
  if (!s) return '这项';
  // 取冒号/破折号前的部分，通常就是主干
  const head = s.split(/[：:·—\-（(]/)[0].trim();
  const use = head.length >= 4 ? head : s;
  return use.length > 12 ? `${use.slice(0, 12)}…` : use;
}

/* ---------------- AI ---------------- */

function reactPrompt(ctx) {
  const {
    taskTitle,
    planTitle,
    doneCount,
    totalCount,
    left,
    minutes,
    streak,
    gapDays,
    rate,
    milestone,
  } = ctx;

  const facts = [
    `你刚刚完成的任务：「${taskTitle}」`,
    planTitle ? `属于计划：「${planTitle}」` : '',
    `今天进度：${doneCount}/${totalCount} 项${left > 0 ? `，还剩 ${left} 项` : '，已经全做完'}`,
    minutes > 0 ? `今天累计投入约 ${minutes} 分钟` : '',
    streak > 0 ? `已经连续 ${streak} 天` : '',
    gapDays >= 2 ? `中间断了 ${gapDays - 1} 天，今天是重新开始` : '',
    rate !== null && rate !== undefined ? `这份计划的整体完成率 ${rate}%` : '',
    milestone === 'first' ? '这是今天的第一项' : '',
    milestone === 'third' ? '这是今天第三项，节奏刚起来' : '',
    milestone === 'half' ? '今天刚好过半' : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    system: [
      '你是「卷卷」，一只陪用户学习的猫头鹰。用户刚点完一项任务，你要说一句话。',
      '',
      '要求：',
      '- 12 到 26 个汉字，一句话，不要换行',
      '- 必须提到他刚做的这一项（可以用任务名里的关键词，不要整句复读任务名）',
      '- 像室友随口一句，不是教练在点评',
      '- 可以有观察、有情绪、有一点点调侃，但不要表演',
      '',
      '绝对禁止：',
      '- 「加油」「你真棒」「继续努力」「你可以的」「坚持就是胜利」这类空话',
      '- 「我在这儿陪着你」「慢慢来」「你已经很棒了」这类安慰腔',
      '- 编造数据（没给你的数字不要出现）',
      '- 感叹号超过一个',
      '- 列 1234，或者反问超过一句',
      '',
      '只输出这一句话本身：不要引号、不要解释、不要前缀。',
    ].join('\n'),
    user: facts,
  };
}

const OK_CHARS = /^[\u4e00-\u9fa5，。、…—？！：；“”‘’（）a-zA-Z0-9\s]+$/;

/** 清洗模型输出：去掉包裹、截断、过滤掉不合格的 */
function cleanLine(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().split('\n')[0].trim();
  s = s.replace(/^```[a-z]*\s*/i, '').replace(/```$/, '').trim();
  s = s.replace(/^["“'「『]|["”'」』]$/g, '').trim();
  s = s.replace(/^(卷卷|猫头鹰|我说)[:：]\s*/, '').trim();
  // 感叹号太多说明在表演
  if ((s.match(/！/g) || []).length > 1) return '';
  if (s.length < 6 || s.length > 40) return '';
  if (!OK_CHARS.test(s)) return '';
  return s;
}

/**
 * 生成一句即时反应。
 *
 * 一定返回非空字符串：模型挂了、超时了、输出不合格，都退到模板。
 *
 * @returns {Promise<{line: string, by: 'milestone'|'ai'|'template'}>}
 */
export async function reactToCheckin(ctx) {
  const milestone = milestoneOf(ctx);
  const base = {
    kind: ctx.kind,
    milestone,
    taskTitle: ctx.taskTitle,
    streak: ctx.streak,
    left: ctx.left,
    seed: ctx.seed || '',
  };

  // 里程碑和取消：不调模型，固定句式就够
  if (milestone && milestone !== 'plain') {
    return { line: templateReact(base), by: 'milestone' };
  }

  try {
    const { system, user } = reactPrompt({ ...ctx, milestone });
    const raw = await withTimeout(
      chatText({ system, user, maxTokens: 60, temperature: 0.8 }),
      REACT_TIMEOUT_MS,
    );
    const line = cleanLine(raw);
    if (line) return { line, by: 'ai' };
  } catch {
    // 超时或接口错误：落到模板
  }

  return { line: templateReact(base), by: 'template' };
}