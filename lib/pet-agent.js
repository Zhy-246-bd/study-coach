// 卷卷的"动手"能力：先算清用户最近的真实情况，再让 AI 决定怎么改。
// 关键：AI 不给倍数，只给"每天几个小时"这个人类单位。

import { chatJSON } from './llm.js';
import { parseDate, fmtDate, addDays } from './dates.js';

export const ACTION_TYPES = ['none', 'set_daily_hours', 'update_weak', 'create_plan', 'delete_plan', 'undo'];

/** 最近 7 天的真实表现：到期多少项、完成多少项、每天平均几小时 */
export function recentPerformance(plans, checkins, today) {
  const start = fmtDate(addDays(parseDate(today), -6));

  let due = 0;
  let plannedHours = 0;
  for (const p of plans) {
    for (const d of p.plan?.days || []) {
      if (d.date < start || d.date > today) continue;
      if (d.disabled || !d.tasks?.length) continue;
      due += d.tasks.length;
      plannedHours += d.capacity_hours || 0;
    }
  }

  let done = 0;
  let doneHours = 0;
  for (const c of checkins) {
    if (c.status !== 'done' || c.date < start || c.date > today) continue;
    done += 1;
    doneHours += Number(c.actual_hours) || 0;
  }

  const days = 7;
  return {
    due,
    done,
    rate: due > 0 ? Math.round((done / due) * 100) : null,
    plannedPerDay: Math.round((plannedHours / days) * 10) / 10,
    actualPerDay: Math.round((doneHours / days) * 10) / 10,
  };
}

/** 一份计划"每天平均容量"；给 fromDate 就只算那天及以后 */
export function planDailyHours(plan, fromDate = null) {
  if (!plan || !Array.isArray(plan.days)) return 0;
  const days = plan.days.filter(
    (d) => !d.disabled && (!fromDate || d.date >= fromDate),
  );
  if (!days.length) return 0;
  const total = days.reduce((s, d) => s + (d.capacity_hours || 0), 0);
  return Math.round((total / days.length) * 10) / 10;
}

const UP = /加量|多一点|多点|多做|提高|加强|挑战|更紧/;
const DOWN = /太多|轻松|少一点|少点|减少|减负|累了|做不完|来不及|压?力/;

/**
 * 用代码保证方向：用户说加量就一定更大，说太多就一定更小。
 * 模型可能忽略提示词，这一步兜底。
 */
export function alignDirection(message, action, currentHours) {
  if (action?.type !== 'set_daily_hours') return action;
  const cur = Number(currentHours) || 0;
  if (cur <= 0) return action;

  const text = String(message || '');
  const up = UP.test(text) && !DOWN.test(text);
  const down = DOWN.test(text) && !UP.test(text);

  let hours = Number(action.hours) || cur;
  const hasNumber = /\d/.test(text);

  // 用户没说具体数字时，幅度限制在 0.5–1.5 倍之间，避免一次跳太猛
  if (up) {
    const max = hasNumber ? 6 : Math.min(6, cur * 1.5);
    hours = Math.min(max, Math.max(hours, cur * 1.1));
  }
  if (down) {
    const min = hasNumber ? 0.5 : Math.max(0.5, cur * 0.5);
    hours = Math.max(min, Math.min(hours, cur * 0.9));
  }

  return { ...action, hours: Math.round(hours * 2) / 2 };
}
function validate(data) {
  if (!data || typeof data !== 'object') return { ok: false, errors: ['不是对象'] };
  const reply = typeof data.reply === 'string' ? data.reply.trim().slice(0, 160) : '';
  if (!reply) return { ok: false, errors: ['reply 不能为空'] };

  const a = data.action || {};
  const type = ACTION_TYPES.includes(a.type) ? a.type : 'none';

  if (type === 'set_daily_hours') {
    const h = Number(a.hours);
    if (!Number.isFinite(h) || h < 0.5 || h > 6) {
      return { ok: false, errors: ['hours 必须是 0.5–6 之间的数字'] };
    }
    const hours = Math.round(h * 2) / 2;
    const reason = typeof a.reason === 'string' ? a.reason.trim().slice(0, 40) : '';
    return { ok: true, value: { reply, action: { type, hours, reason } } };
  }

  if (type === 'undo') {
    return { ok: true, value: { reply, action: { type } } };
  }

  if (type === 'delete_plan') {
    const title = typeof a.title === 'string' ? a.title.trim().slice(0, 30) : '';
    if (!title) return { ok: false, errors: ['delete_plan 需要 title'] };
    return { ok: true, value: { reply, action: { type, title } } };
  }

  if (type === 'create_plan') {
    const title = typeof a.title === 'string' ? a.title.trim().slice(0, 20) : '';
    if (title.length < 2) return { ok: false, errors: ['create_plan 需要一个 title'] };

    const totalDays = Number(a.total_days);
    const days = Number.isFinite(totalDays) ? Math.min(180, Math.max(3, Math.round(totalDays))) : 30;

    const hours = Number(a.hours);
    const perDay = Number.isFinite(hours) ? Math.min(8, Math.max(0.5, Math.round(hours * 2) / 2)) : 2;

    const weak = Array.isArray(a.weak_points)
      ? a.weak_points.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, 5)
      : [];

    const desc = typeof a.description === 'string' ? a.description.trim().slice(0, 80) : '';

    return { ok: true, value: { reply, action: { type, title, total_days: days, hours: perDay, weak_points: weak, description: desc } } };
  }

  if (type === 'update_weak') {
    const points = Array.isArray(a.weak_points)
      ? a.weak_points.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, 5)
      : [];
    if (!points.length) return { ok: false, errors: ['update_weak 需要 weak_points'] };
    return { ok: true, value: { reply, action: { type, weak_points: points } } };
  }

  return { ok: true, value: { reply, action: { type: 'none' } } };
}

export async function parseIntent({ message, plans, perf, currentHours = null, history = [] }) {
  const planLines = plans
    .map((p) => {
      const g = p.plan?.goal || {};
      const weak = (g.weak_points || []).join('、') || '（未设置）';
      return `- 「${p.title}」共 ${g.total_days} 天，${g.start_date} 起；每天约 ${planDailyHours(p.plan)} 小时；薄弱点：${weak}`;
    })
    .join('\n');

  const perfLine = perf.due
    ? `最近 7 天：到期 ${perf.due} 项，完成 ${perf.done} 项（完成率 ${perf.rate}%）；计划里每天约 ${perf.plannedPerDay} 小时，实际只做了 ${perf.actualPerDay} 小时/天`
    : '最近 7 天还没有可统计的任务';

  const recent = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : '卷卷'}：${m.text}`)
    .join('\n');

  const system = [
    '你是「卷卷」，一只住在用户手机里的猫头鹰，陪他学习。',
    '说话像一个了解他情况的朋友：温和、具体、不说教；一次说 1-3 句，句子短。',
    '别用「我在这儿陪着你」「慢慢来」这种安慰腔，也别每句都夸他。',
    '不要每句都搬数据；不要复读上一句；不要列 1234；不要用「加油」「冲鸭」这类空话。',
    '他问什么就答什么，可以反问一句，也可以只是聊两句。',
    '你还能改他的计划，但只有两种情况才动手：',
    '1) 他说任务太多/太少/每天只有几小时 → {"type":"set_daily_hours","hours":0.5-6}',
    '2) 他说薄弱点变了、某块更要紧 → {"type":"update_weak","weak_points":["..."]}',
    '3) 他要"加一个/新建/再排一份 …计划" → {"type":"create_plan","title":"计划名（≤12字）","total_days":数字,"hours":每天几小时,"weak_points":["..."]}',
    '4) 他要删计划 → 一个：{"type":"delete_plan","title":"计划名"}；多个：{"type":"delete_plan","titles":["A","B"]}；全删：{"type":"delete_plan","all":true}',
    '5) 他说撤销/恢复/退回上一步 → {"type":"undo"}',
    '**建计划之前必须先问清楚**：目标是什么（考试类型/分数）、总共多少天、每天能学多久、哪几块最薄弱、有没有固定不能学的日子。',
    '一次最多问 2-3 个问题，用平时说话的方式问。信息不够就只问、不建（返回 {"type":"none"}）。',
    '用户说"你定"或已经说全了，才可以直接建。',
    '其余一律 {"type":"none"}。别为了显得有用就乱改。',
    'create_plan：用户没说天数就按 30 天；没说每天多久就按 2 小时；title 用他的话概括（如「概率论复习」）。',
    '输出 JSON：{"reply":"你说的话","action":{"type":"none"}}',
    '真要调 hours 时：完成率<40% 贴近他实际做到的时间；40-70% 打八折；85%以上且他想加量才加。',
    '方向必须顺着他的意思：说加量就更大，说太多就更小。',
    '不要替系统宣布结果：不要说「已经退回来了」「已经删掉了」这种话，只说你要做什么。执行由系统完成。',
  ].join('\n');

  const user = [
    recent ? `最近的对话：\n${recent}` : '',
    `用户刚说：${message}`,
    perfLine,
    plans.length ? `他的计划：\n${planLines}` : '他还没有计划。',
  ]
    .filter(Boolean)
    .join('\n\n');

  return chatJSON({
    label: 'pet-agent',
    system,
    user,
    validate,
    mock: () => ({ reply: '我现在有点没听明白，你可以说「每天只能学一小时」或者「听力更要紧」。', action: { type: 'none' } }),
    maxRepair: 1,
  });
}






