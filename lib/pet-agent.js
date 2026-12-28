// 卷卷的"动手"能力：先算清用户最近的真实情况，再让 AI 决定怎么改。
// 关键：AI 不给倍数，只给"每天几个小时"这个人类单位。

import { chatJSON } from './llm.js';
import { parseDate, fmtDate, addDays } from './dates.js';
import { cleanDraft, missingFields } from './plan-draft.js';
import { todayISO } from './today.js';

export const ACTION_TYPES = [
  'none',
  'set_daily_hours',
  'update_weak',
  'create_plan',
  'delete_plan',
  'undo',
  'remember',
  'set_quiet',
  // 本轮新增：计划调整类。都是"先预览、用户确认后才落库"
  'reschedule',
  'trim_hours',
  'limit_today',
  'mastered',
  'analyze',
  'skip_task',
  'set_deadline',
];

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
  // 以真正排进日程的任务时长为准（used_hours），没有再退回容量
  const total = days.reduce(
    (s, d) => s + (Number(d.used_hours ?? d.capacity_hours) || 0),
    0,
  );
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
  const reply = typeof data.reply === 'string' ? data.reply.trim().slice(0, 200) : '';
  if (!reply) return { ok: false, errors: ['reply 不能为空'] };

  // 这一轮新确认的计划字段（草稿增量），交给路由合并
  const draftPatch = cleanDraft(data.draft);

  const a = data.action || {};
  const type = ACTION_TYPES.includes(a.type) ? a.type : 'none';

  if (type === 'set_daily_hours') {
    const h = Number(a.hours);
    if (!Number.isFinite(h) || h < 0.5 || h > 6) {
      return { ok: false, errors: ['hours 必须是 0.5–6 之间的数字'] };
    }
    const hours = Math.round(h * 2) / 2;
    const reason = typeof a.reason === 'string' ? a.reason.trim().slice(0, 40) : '';
    const plan = typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '';
    return { ok: true, value: { reply, action: { type, hours, reason, plan }, draftPatch } };
  }

  if (type === 'undo') {
    return { ok: true, value: { reply, action: { type }, draftPatch } };
  }

  if (type === 'delete_plan') {
    const all = a.all === true;
    const titles = Array.isArray(a.titles)
      ? a.titles.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, 10)
      : [];
    const title = typeof a.title === 'string' ? a.title.trim().slice(0, 30) : '';
    if (!all && !title && !titles.length) {
      return { ok: false, errors: ['delete_plan 需要 title / titles / all'] };
    }
    const action = { type, title };
    if (titles.length) action.titles = titles;
    if (all) action.all = true;
    return { ok: true, value: { reply, action, draftPatch } };
  }

  if (type === 'create_plan') {
    // 只做字段清洗，不在这里要求"必须齐全"——
    // 模型这一轮可能只补充了一部分信息；最终是否真的建，由路由判断草稿是否齐全。
    const draft = cleanDraft({ ...a });
    const action = {
      type,
      title: draft.title || '',
      total_days: draft.total_days,
      hours: draft.workday_hours,
      workday_hours: draft.workday_hours,
      weekend_hours: draft.weekend_hours,
      weak_points: draft.weak_points || [],
      weak_none: !!draft.weak_none,
      syllabus: draft.syllabus || '',
      syllabus_none: !!draft.syllabus_none,
      description: draft.description || '',
      goal_type: draft.goal_type,
      disabled_weekdays: draft.disabled_weekdays || [],
    };
    return { ok: true, value: { reply, action, draftPatch } };
  }

  if (type === 'update_weak') {
    const points = Array.isArray(a.weak_points)
      ? a.weak_points.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, 5)
      : [];
    if (!points.length) return { ok: false, errors: ['update_weak 需要 weak_points'] };
    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          weak_points: points,
        },
        draftPatch,
      },
    };
  }

  /* ---------------- 计划调整类 ---------------- */

  if (type === 'reschedule') {
    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          from: typeof a.from === 'string' ? a.from.trim().slice(0, 20) : '',
        },
        draftPatch,
      },
    };
  }

  if (type === 'trim_hours') {
    let factor = Number(a.factor);
    // 模型有时给百分比（50）而不是小数（0.5）
    if (Number.isFinite(factor) && factor > 1 && factor <= 100) factor /= 100;
    if (!Number.isFinite(factor) || factor <= 0) factor = 0.7;
    factor = Math.min(1, Math.max(0.2, factor));

    const planRaw = typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '';
    const all = a.all === true || /^(整体|全部|所有计划|所有|全都|每个计划)$/.test(planRaw);

    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: all ? '' : planRaw,
          factor,
          all,
        },
        draftPatch,
      },
    };
  }

  if (type === 'limit_today') {
    let minutes = Number(a.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) minutes = 30;
    minutes = Math.min(720, Math.max(5, Math.round(minutes)));

    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          minutes,
        },
        draftPatch,
      },
    };
  }

  if (type === 'mastered') {
    const keywords = Array.isArray(a.keywords)
      ? a.keywords.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, 6)
      : [];
    if (!keywords.length) {
      // 没说清楚是哪几章：不猜，让模型在 reply 里问
      return { ok: true, value: { reply, action: { type: 'none' }, draftPatch } };
    }
    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          keywords,
        },
        draftPatch,
      },
    };
  }

  if (type === 'analyze') {
    const d = Number(a.days);
    const days = [7, 30, 90].includes(d) ? d : 7;
    return { ok: true, value: { reply, action: { type, days }, draftPatch } };
  }

  if (type === 'skip_task') {
    // 跳过某一天的一项任务（或按内容匹配）
    const date = typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date.trim())
      ? a.date.trim()
      : '';
    const index = Number.isInteger(Number(a.index)) ? Number(a.index) : -1;
    const content = typeof a.content === 'string' ? a.content.trim().slice(0, 40) : '';
    if (!date || (index < 0 && !content)) {
      return { ok: false, errors: ['skip_task 需要 date 和 index 或 content'] };
    }
    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          date,
          index,
          content,
        },
        draftPatch,
      },
    };
  }

  if (type === 'set_deadline') {
    const end = typeof a.date === 'string' ? a.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return { ok: false, errors: ['set_deadline 需要 date（YYYY-MM-DD）'] };
    }
    return {
      ok: true,
      value: {
        reply,
        action: {
          type,
          plan: typeof a.plan === 'string' ? a.plan.trim().slice(0, 40) : '',
          date: end,
        },
        draftPatch,
      },
    };
  }

  if (type === 'remember') {
    const text = typeof a.text === 'string' ? a.text.trim().slice(0, 120) : '';
    if (!text) {
      return { ok: true, value: { reply, action: { type: 'none' }, draftPatch } };
    }
    const kind = ['preference', 'weak', 'pattern', 'goal'].includes(a.kind) ? a.kind : 'preference';
    return { ok: true, value: { reply, action: { type, kind, text }, draftPatch } };
  }

  if (type === 'set_quiet') {
    const toHour = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return Math.min(23, Math.max(0, Math.round(n)));
    };
    const start = toHour(a.start);
    const end = toHour(a.end);
    if (start === null && end === null) {
      return { ok: true, value: { reply, action: { type: 'none' }, draftPatch } };
    }
    const action = { type };
    if (start !== null) action.start = start;
    if (end !== null) action.end = end;
    return { ok: true, value: { reply, action, draftPatch } };
  }

  return { ok: true, value: { reply, action: { type: 'none' }, draftPatch } };
}

export async function parseIntent({
  message,
  plans,
  perf,
  currentHours = null,
  history = [],
  draft = {},
  memory = '',
  sensing = null,
}) {
  const today = todayISO();
  const planLines = plans
    .map((p) => {
      const g = p.plan?.goal || {};
      const weak = (g.weak_points || []).join('、') || '（未设置）';
      const end = g.start_date && g.total_days
        ? fmtDate(addDays(parseDate(g.start_date), Number(g.total_days) - 1))
        : '';
      const hasFuture = (p.plan?.days || []).some((d) => !d.disabled && d.date >= today);
      return `- 「${p.title}」共 ${g.total_days} 天，${g.start_date} 起${end ? `，到 ${end} 结束` : ''}；每天约 ${planDailyHours(p.plan, hasFuture ? today : null)} 小时；薄弱点：${weak}`;
    })
    .join('\n');

  const perfLine = perf.due
    ? `最近 7 天：到期 ${perf.due} 项，完成 ${perf.done} 项（完成率 ${perf.rate}%）；计划里每天约 ${perf.plannedPerDay} 小时，实际只做了 ${perf.actualPerDay} 小时/天`
    : '最近 7 天还没有可统计的任务';

  // 真实状态的浓缩。卷卷说数字时必须从这里取，不能自己编。
  const stateLine = sensing
    ? [
        `今天（${sensing.today.date}）：${sensing.today.total} 项任务，完成 ${sensing.today.done} 项，` +
          `实际学了 ${sensing.today.actualMinutes} 分钟（其中自由自习 ${sensing.today.freeMinutes} 分钟）`,
        sensing.today.tasks.length
          ? `今天的具体任务：${sensing.today.tasks
              .slice(0, 12)
              .map(
                (t) =>
                  `#${t.index}「${t.content}」${t.done ? '（已完成）' : ''}·${t.planTitle}`,
              )
              .join('；')}`
          : '',
        sensing.recent.due > 0
          ? `最近 7 天：到期 ${sensing.recent.due} 项，完成 ${sensing.recent.done} 项（${sensing.recent.rate}%）`
          : '',
        sensing.nearestDeadline
          ? `最近的截止：「${sensing.nearestDeadline.title}」还有 ${sensing.nearestDeadline.daysLeft} 天，` +
            `剩 ${sensing.nearestDeadline.remainingTasks} 项`
          : '',
        sensing.plans.length
          ? `每份计划：\n${sensing.plans
              .map(
                (p) =>
                  `  · ${p.title}：${p.doneTasks}/${p.totalTasks} 项（${p.completionRate}%），` +
                  `逾期 ${p.overdueCount} 项` +
                  (p.ended
                    ? '，已结束'
                    : p.daysLeft !== null
                      ? `，还剩 ${p.daysLeft} 天`
                      : ''),
              )
              .join('\n')}`
          : '',
        `每天的总预算：${sensing.budgetHours} 小时`,
        sensing.focusing ? '他现在正在专注（别催他）' : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const memoryLine = memory ? `你记得的这些（要自然地用上，别一条条念）：\n${memory}` : '';

  const recent = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : '卷卷'}：${m.text}`)
    .join('\n');

  const d = cleanDraft(draft);
  const missing = missingFields(d);
  const hasDraft = Object.keys(d).length > 0;

  const system = [
    '你是「卷卷」，一只住在用户手机里的猫头鹰，陪他学习。',
    '说话像一个了解他情况的朋友：温和、具体、不说教；一次说 1-3 句，句子短。',
    '别用「我在这儿陪着你」「慢慢来」这种安慰腔，也别每句都夸他。',
    '不要每句都搬数据；不要复读上一句；不要列 1234；不要用「加油」「冲鸭」这类空话。',
    '说到数字时只能用「他的真实状态」里给的数，不要自己算、不要估。没有的数就别说。',
    '他问什么就答什么，可以反问一句，也可以只是聊两句。',
    '你还能改他的计划，但只有这几种情况才动手：',
    '1) 他说任务太多/太少/每天只有几小时 → {"type":"set_daily_hours","hours":0.5-6,"plan":"计划名（说了就填）"}',
    '2) 他说薄弱点变了、某块更要紧 → {"type":"update_weak","plan":"计划名（说了就填）","weak_points":["..."]}',
    '3) 他要删计划 → 一个：{"type":"delete_plan","title":"计划名"}；多个：{"type":"delete_plan","titles":["A","B"]}；全删：{"type":"delete_plan","all":true}',
    '4) 他说撤销/恢复/退回上一步 → {"type":"undo"}',
    '5) 他说"记住…/记一下…/以后别忘了…" → {"type":"remember","kind":"preference|weak|pattern|goal","text":"要记住的短句"}',
    '6) 他说晚上/早上几点以后/以前不要提醒、别打扰 → {"type":"set_quiet","start":小时,"end":小时}（只说了开始或结束时间就只写那一个，另一个沿用现在的免打扰设置）',
    '',
    '【调整现有计划】除了上面的显式动作，你还得听懂下面这些话。',
    '这类 action 只"申请"，系统会把改动摊开给他看，他确认了才生效——',
    '所以你 reply 里说"我给你列出来看看"，不要说"已经改好了"。',
    '  → {"type":"reschedule","plan":"计划名或省略","from":"明天|今天|YYYY-MM-DD"}',
    '    触发：今天有事/临时没空/重新安排/往后挪/这几天先停一下',
    '    意思：剩下的任务往后重新排，已完成的和打过卡的一天都不动',
    '  → {"type":"trim_hours","plan":"...","factor":0.5-1,"all":false}',
    '    触发：最近太累/明天少一点/任务太多/减负/轻松点',
    '    factor 是他想要的量：说"少一半"就 0.5，"稍微少点"0.8，"大幅减"0.4',
    '    他说"整体/所有计划/都轻松点" → all:true，plan 留空；只照顾某个计划才填 plan',
    '    用户已经明确要减但没说程度（"整体缩一点""我要缩减计划"）→ 先按 factor 0.7 给预览，别反复追问；',
    '  → {"type":"limit_today","plan":"...","minutes":数字}',
    '    触发：我今天只有 30 分钟 / 今天只能学一小时',
    '    minutes 从"半小时"→30、"一小时"→60 这类换算',
    '  → {"type":"mastered","plan":"...","keywords":["章节或知识点"]}',
    '    触发：这几章我掌握了/这块不用再看了/换重点',
    '    keywords 用他原话里的名词，别自己编',
    '  → {"type":"analyze","days":7|30|90}',
    '    触发：帮我看看最近学得怎么样/分析一下/我哪里不行',
    '    这是纯分析，不改任何东西',
    '  → {"type":"skip_task","plan":"...","date":"YYYY-MM-DD","index":数字,"content":"任务名片段"}',
    '    触发：这项跳过/这项不做了/这个我不管',
    '    date + index 定位到那一天的那一项；不确定 index 时用 content 匹配（给一段任务名）',
    '    他说"今天第一项/第几项"时，按上面"今天的具体任务"里的 # 序号和内容来填，不要自己猜；',
    '    只说了任务名就留空 index，用 content。',
    '  → {"type":"set_deadline","plan":"...","date":"YYYY-MM-DD"}',
    '    触发：截止日期改到/延长到/提前到/改到某号结束',
    '    date 是新的截止日期；系统会按新天数重排未完成的任务，',
    '',
    '【什么时候用哪种】',
    '- 用户明确说出目标小时数（"改成 1 小时""每天学 2 小时"）→ 用 set_daily_hours，不要用 trim_hours；',
    '  "少一点/太累/减负/轻松点"这种没说具体小时数才用 trim_hours。',
    '  用户说"整体/所有计划/全都"时用 trim_hours 且 all:true，不要随便挑一份。',
    '- 已结束/已归档的计划不要再提"逾期/还剩多少"，也不要调整它们；除非用户明确问起。',
    '- 他只是问"怎么样"→ analyze；他要求改→ 对应的调整动作。',
    '- 他说"重新安排"但没说从哪天 → from 用"明天"，别默认今天就推翻。',
    '- 计划有几份时，plan 用他提到的名字；没提到就用今天有任务的那一份。',
    '- 说"这几章""这块"但没指明是哪几章 → 不要瞎猜，reply 里问一句，action 给 none。',
    '- 一次只做一个动作。他话里同时提了两件事，先做最明确的那件，另一件在 reply 里说等会儿再说。',
    '',
    '【反问之后必须动手】',
    '如果你上一轮反问了"哪份计划/减多少"，而用户这轮回答了，那就**必须给 action**，不能再问。',
    '比如上一轮问了"减哪份"，他说"减概率论，少一半"→ 直接 {"type":"trim_hours","plan":"概率论","factor":0.5}。',
    '反过来，他这轮只说了计划名没说程度 → trim_hours 的 factor 按 0.7；只说了程度没说计划 → 用今天有任务的那份。',
    '他说"整体/都/全部"时 → trim_hours 且 all:true，factor 没说按 0.7，别只回一句"想缩多少"。',
    '用户抱怨你刚才没改（"什么鬼/我说要缩减"）时，立刻按当前上下文给 action；整体就是 trim_hours all:true、factor 0.7。',
    '总之：他给了足够信息就动手，别为了保险反复确认。',
    '',
    '【计划名的匹配】plan 里写他一字不差说的那个词就够了（如"概率论"），系统会自己模糊匹配。不要补全成完整标题。',
    '',
    '【分析要具体】说到 analyze 时，reply 里必须带真实的数字：',
    '完成了几项/共几项、每天大概学多久、哪块拖得最多。不要说"你最近不错"这种。',
    '',
    '【新建计划】用户说想加/新建/再排一份计划时，必须先把情况摸清楚，不能直接开建。',
    '每一轮都对照下面的"草稿"，reply 里只问还缺的（一次最多 2-3 个，用平时说话的方式）：',
    ' - 学什么（title，≤20字）',
    ' - 总共多少天，或什么时候考试/截止（total_days，7-120）',
    ' - 每天能学多久（workday_hours，0.5-12；周末能多学可顺便问周末几小时，写 weekend_hours）',
    ' - 哪几块最薄弱/最想补（weak_points；用户说没有/差不多 → 顶层 draft 写 weak_none:true）',
    ' - 有没有课件或大纲（可以把 .pptx/.pdf 发来，系统会把大纲写进 syllabus；用户说没有 → draft 写 syllabus_none:true）',
    ' - 有没有固定不能学的日子（disabled_weekdays，1=周一…7=周日，可选）',
    '把本轮从用户话里新确认或更新的字段写进顶层 "draft"（只写变化的那几项，不要整份重写）。',
    '只要草稿还缺必填项，action 必须是 {"type":"none"}。',
    '用户说"你定/随便/直接建"时，缺的项给合理默认（天数 14 或 30、每天 1-2 小时；薄弱点和课件按没有处理），可以建。',
    '草稿齐了、并且用户确实要建 → action 用 {"type":"create_plan","title":"...","total_days":数字,"workday_hours":数字,"weekend_hours":数字,"weak_points":[...],"syllabus":"原文大纲","disabled_weekdays":[...]}；字段同时写进 draft 也可以。',
    '必填项齐了之后不要再拿可选项（周末学多久、固定休息日）一直追问；用户没说就按默认（周末=工作日+1），直接给 create_plan。用户回答"建吧/行/可以/没有要改的"时更不要再问，立即给 create_plan。',
    '课件大纲已经由系统原文写入草稿，不要改写或缩略它；收到课件时只需确认收到，并继续问还缺的项。',
    '创建前系统还会让用户确认一次，所以别说"已经建好了"。',
    '其余一律 {"type":"none"}。别为了显得有用就乱改。',
    'create_plan 的 title 用用户的话概括（如「概率论复习」）；用户没说完全时先问，不要默认 30 天/2 小时就动手（除非用户说"你定"）。',
    '输出 JSON：{"reply":"你说的话","action":{...},"draft":{本轮新确认的字段}}',
    '真要调 hours 时：完成率<40% 贴近他实际做到的时间；40-70% 打八折；85%以上且他想加量才加。',
    '方向必须顺着他的意思：说加量就更大，说太多就更小。',
    '不要替系统宣布结果：不要说「已经退回来了」「已经删掉了」这种话，只说你要做什么。执行由系统完成。',
  ].join('\n');

  const draftLine = hasDraft
    ? `当前正在收集的新计划草稿：${JSON.stringify(d)}\n${missing.length ? `还缺：${missing.map((x) => x.label).join('；')}` : '必填信息已经齐了。'}`
    : '当前没有在收集的新计划草稿。';

  const user = [
    recent ? `最近的对话：\n${recent}` : '',
    `用户刚说：${message}`,
    stateLine ? `他的真实状态：\n${stateLine}` : '',
    memoryLine,
    draftLine,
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
    mock: () => ({ reply: '我现在有点没听明白，你可以说「每天只能学一小时」或者「我想加一个复习计划」。', action: { type: 'none' }, draft: {} }),
    maxRepair: 1,
  });
}






