// 伴宠「卷卷」：把打卡记录翻译成状态，再让它说一句话。
// 状态由代码算，话由 AI 说——两者分开，才解释得清。

import { all, run } from './db.js';
import { getCheckinsInRange, listPlansInRange } from './repo.js';
import { chatText } from './llm.js';
import { parseDate, fmtDate, addDays } from './dates.js';

export const STATE_INFO = {
  happy: { cn: '精神', model: 'awake', desc: '连续打卡 3 天以上' },
  normal: { cn: '平常', model: 'awake', desc: '连续打卡 1–2 天' },
  droopy: { cn: '蔫了', model: 'awake', desc: '断了一两天' },
  sleepy: { cn: '打瞌睡', model: 'sleep', desc: '断了三四天' },
  waiting: { cn: '等你回来', model: 'sleep', desc: '断了七天以上' },
  empty: { cn: '刚认识', model: 'awake', desc: '还没有计划' },
};

const shift = (iso, n) => fmtDate(addDays(parseDate(iso), n));

function streakFrom(doneDays, today) {
  let day = doneDays.has(today) ? today : shift(today, -1);
  let n = 0;
  while (doneDays.has(day) && n < 400) {
    n += 1;
    day = shift(day, -1);
  }
  return n;
}

function gapFrom(doneDays, today) {
  let gap = 0;
  while (gap < 400 && !doneDays.has(shift(today, -gap))) gap += 1;
  return gap;
}

/**
 * 计算当前状态。返回的是"事实"，不含任何文案。
 */
export async function computePetState(userId, today) {
  const start = shift(today, -60);
  const [checkins, dayPlans] = await Promise.all([
    // withMeta=true：需要 actual_hours 和 updated_at 来算投入时长、最近做了什么
    getCheckinsInRange(userId, start, today, true),
    listPlansInRange(userId, today, today),
  ]);

  // 今天应该做的任务
  const todayTasks = [];
  for (const p of dayPlans) {
    for (const d of p.plan.days || []) {
      if (d.date !== today || d.disabled || !d.tasks?.length) continue;
      d.tasks.forEach((t, i) => {
        todayTasks.push({ key: `${p.id}#${i}`, title: t.content, plan: p.title, planId: p.id, index: i });
      });
    }
  }

  const doneDays = new Set();
  const doneToday = new Set();
  for (const c of checkins) {
    if (c.status !== 'done') continue;
    doneDays.add(c.date);
    if (c.date === today) doneToday.add(`${c.goal_id}#${c.task_index}`);
  }

  const streak = streakFrom(doneDays, today);
  const gap = gapFrom(doneDays, today);
  const missed = Math.max(0, gap - 1);

  let state;
  if (todayTasks.length === 0 && doneDays.size === 0) state = 'empty';
  else if (gap >= 8) state = 'waiting';
  else if (gap >= 4) state = 'sleepy';
  else if (gap >= 2) state = 'droopy';
  else state = streak >= 3 ? 'happy' : 'normal';

  const remaining = todayTasks.filter((t) => !doneToday.has(t.key));

  // 按计划汇总今天：每份计划各剩几项
  const byPlan = new Map();
  for (const p of dayPlans) byPlan.set(p.id, { title: p.title, total: 0, done: 0 });
  for (const t of todayTasks) {
    const rec = byPlan.get(t.planId);
    if (!rec) continue;
    rec.total += 1;
    if (doneToday.has(t.key)) rec.done += 1;
  }
  const planBreakdown = [...byPlan.values()].filter((p) => p.total > 0);

  // 同样的"1/4"，可能是完全不同的四项，所以把组合也算进缓存键
  const sigSource = todayTasks
    .map((task) => `${task.key}:${doneToday.has(task.key) ? 1 : 0}`)
    .sort()
    .join('|');
  let signature = 0;
  for (let i = 0; i < sigSource.length; i += 1) {
    signature = (signature * 31 + sigSource.charCodeAt(i)) % 2147483647;
  }

  // 最近 7 天：有没有完成过任务
  const week = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = shift(today, -i);
    week.push({ date: d, done: doneDays.has(d), isToday: i === 0 });
  }

  // ---- 过程信息：做了多久、最近做的是哪项、几点开始的 ----
  // 这些让卷卷能说出"你今天已经做了 43 分钟"，而不是只会报数
  const todayDoneTasks = todayTasks.filter((t) => doneToday.has(t.key));
  const doneHours = checkins
    .filter((c) => c.date === today && c.status === 'done')
    .reduce((s, c) => s + (Number(c.actual_hours) || 0), 0);

  // 最近完成的一项：checkins 里带 updated_at 的那条
  const latest = checkins
    .filter((c) => c.date === today && c.status === 'done' && c.updated_at)
    .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
    .pop();
  const lastTitle = latest
    ? todayTasks.find((t) => t.key === `${latest.goal_id}#${latest.task_index}`)?.title || ''
    : '';

  const startedAt = latest
    ? checkins
        .filter((c) => c.date === today && c.status === 'done' && c.updated_at)
        .map((c) => String(c.updated_at))
        .sort()[0]
    : null;

  return {
    today,
    state,
    info: STATE_INFO[state],
    streak,
    gap,
    missed,
    todayTotal: todayTasks.length,
    todayDone: doneToday.size,
    remainingTitles: remaining.slice(0, 3).map((t) => t.title),
    planTitles: [...new Set(dayPlans.map((p) => p.title))].slice(0, 3),
    planBreakdown,
    signature,
    week,
    // 过程信息
    minutes: Math.round(doneHours * 60),
    lastTitle,
    startedAt: startedAt ? String(startedAt).slice(11, 16) : '',
    doneTaskCount: todayDoneTasks.length,
  };
}

/* ---------------- 台词 ---------------- */

const TEMPLATES = {
  happy: [
    '你连着来了 {streak} 天，我精神得很。',
    '今天还剩 {left} 项，慢慢来。',
    '这几天你都在，我记着呢。',
  ],
  normal: ['今天也来了，我在这儿。', '还剩 {left} 项，不急。', '我在旁边待着，你忙你的。'],
  droopy: [
    '昨天没等到你……不过我还是在。',
    '我有点没精神，你回来了就好。',
    '歇一天没关系，明天还来吗？',
  ],
  sleepy: ['我眯一会儿，你回来记得叫我。', '好久没听见你翻书的声音了。', '我有点困，但没走远。'],
  waiting: ['窗还开着，我一直在看那边。', '不管多久，我都在这儿。', '你回来的时候，我一下就醒。'],
  empty: ['先给我一个目标吧，我陪你排。', '还没有计划，我们从头开始。'],
};

export function templateLine(stats) {
  const list = TEMPLATES[stats.state] || TEMPLATES.normal;
  // 用日期做稳定选择，同一天刷新不会变
  const seed = parseDate(stats.today).getTime() / 86400000;
  const pick = list[Math.floor(seed) % list.length];
  return pick
    .replace('{streak}', String(stats.streak))
    .replace('{left}', String(Math.max(0, stats.todayTotal - stats.todayDone)));
}

function linePrompt(stats) {
  const plans = stats.planBreakdown || [];
  const planLines = plans.map(
    (p) => `- 「${p.title}」今天 ${p.total} 项，已完成 ${p.done} 项`,
  );

  const facts = [
    `今天日期：${stats.today}`,
    `状态：${stats.info.cn}（${stats.info.desc}）`,
    `连续打卡：${stats.streak} 天`,
    `距上次打卡：${stats.gap} 天`,
    `今天一共 ${stats.todayTotal} 项，已完成 ${stats.todayDone} 项，分布在 ${plans.length} 份计划里：`,
    ...planLines,
    // 过程信息：做了什么、花了多久、什么时候做的
    stats.lastTitle ? `最近做完的是：「${stats.lastTitle}」` : '',
    stats.minutes > 0 ? `今天累计投入约 ${stats.minutes} 分钟` : '',
    stats.startedAt ? `今天第一项是在 ${stats.startedAt} 做的` : '',
    stats.remainingTitles.length
      ? `剩下比较靠前的几项：${stats.remainingTitles.join('；')}`
      : '今天的任务都做完了',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    system:
      '你是「卷卷」，一只陪用户学习的猫头鹰。你要说一句话，15 到 30 个汉字。\n' +
      '风格：安静、具体、不催促、不说教。像坐在旁边的朋友，不是教练。\n' +
      '禁止：加油、冲鸭、你可以的这类空话；禁止编造数据；禁止用感叹号堆情绪。\n' +
      '禁止「我在这儿陪着」「慢慢来就好」「你已经很棒了」这类安慰腔——像室友随口一句话。\n' +
      '如果今天有多份计划，不要只盯着一份说——可以整体讲，也可以只点一项，但语气要让对方感觉这是众多任务里的一项。\n' +
      '只输出这一句话本身：不要引号、不要解释、不要换行、不要前缀。',
    user: facts,
  };
}

export function buildPetPrompt(stats) {
  return linePrompt(stats);
}

const LINE_RE = /[\u4e00-\u9fa5，。、…—？！：；“”‘’（）\s0-9]/;

function cleanLine(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().split('\n')[0].trim();
  s = s.replace(/^```[a-z]*\s*/i, '').replace(/```$/, '').trim();
  s = s.replace(/^["“'「『]|["”'」』]$/g, '').trim();
  s = s.replace(/^(卷卷|猫头鹰|我说)[:：]\s*/, '').trim();
  if (s.length < 6 || s.length > 40) return '';
  if (!LINE_RE.test(s)) return '';
  return s;
}

/**
 * 生成（并缓存）今天的话。同一用户、同一天、同一状态只调一次模型。
 */
export async function getPetLine(userId, stats) {
  const key = `pet_line:${userId}:${stats.today}:${stats.state}:${stats.todayDone}/${stats.todayTotal}:${stats.signature ?? 0}`;
  try {
    const rows = await all('SELECT value FROM meta WHERE key = ?', [key]);
    if (rows[0]?.value) return { line: rows[0].value, cached: true };
  } catch {
    // 缓存表出问题就跳过
  }

  let line = '';
  try {
    const { system, user } = linePrompt(stats);
    const raw = await chatText({ system, user });
    line = cleanLine(raw);
  } catch {
    line = '';
  }
  if (!line) line = templateLine(stats);

  try {
    await run(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, line],
    );
  } catch {
    // 缓存写失败不影响返回
  }

  return { line, cached: false };
}






