// 卷卷的「执行层」：把用户的自然语言需求落到真实计划上。
//
// 六类操作：
//   reschedule   重排剩余任务（今天有事 / 顺延）
//   trim_hours   减负（明天少一点 / 最近太累）
//   limit_today  今天只有 N 分钟
//   mastered     这几章已经掌握了
//   analyze      分析最近一周
//   create_plan  根据课件建计划（走原有的建计划流程）
//
// 铁律：
//   1. 重排必须复用 lib/apply.js 的 applyScaleLoad —— 它已经处理好了
//      已完成任务、历史打卡、手动改过的时长（冻结日）
//   2. 任何改动**先算预览**，用户确认后才落库
//   3. 每次落库都写一条 pet_actions，带完整的撤销信息
//   4. 涉及改计划、重排、归档、删除的，都必须经过确认

import { all, run } from './db.js';
import { normalizePlanTasks } from './repo.js';

/** 取第一行（没有就 null）。db.js 只导出 all/run，这里包一层。 */
async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || null;
}
import { randomUUID } from 'node:crypto';
import { applyScaleLoad, taskIdOf } from './apply.js';
import { todayISO } from './today.js';
import { parseDate, fmtDate, addDays } from './dates.js';

/* ---------------- 计划读写 ---------------- */

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

async function loadPlan(userId, planId) {
  const row = await get(
    'SELECT id, title, plan FROM goals WHERE id = ? AND user_id = ?',
    [planId, userId],
  );
  if (!row) throw Object.assign(new Error('计划不存在'), { status: 404 });

  let plan;
  try {
    plan = normalizePlanTasks(JSON.parse(row.plan));
  } catch {
    throw Object.assign(new Error('计划数据损坏'), { status: 500 });
  }
  return { id: row.id, title: row.title, plan };
}

async function savePlan(userId, planId, plan) {
  // goals 表的 total_days 列是列表/详情读的（不解析 plan 时），
  // 改截止日期/重排后要同步，否则列表里天数还是旧的。
  const totalDays = Number(plan.goal?.total_days) || Number(plan.total_days) || null;
  if (totalDays) {
    await run('UPDATE goals SET plan = ?, total_days = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(plan),
      totalDays,
      planId,
      userId,
    ]);
  } else {
    await run('UPDATE goals SET plan = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(plan),
      planId,
      userId,
    ]);
  }
}

async function checkinStatus(planId) {
  const rows = await all(
    'SELECT date, task_index, status FROM checkins WHERE goal_id = ?',
    [planId],
  ).catch(() => []);

  // applyScaleLoad 要的是 Map（date#index → status），不是函数。
  const m = new Map();
  for (const r of rows) m.set(`${r.date}#${r.task_index}`, r.status);
  return m;
}

async function editedHours(planId) {
  const rows = await all(
    'SELECT date, task_index, hours FROM task_hour_edits WHERE goal_id = ?',
    [planId],
  ).catch(() => []);

  const m = new Map();
  for (const r of rows) m.set(`${r.date}#${r.task_index}`, Number(r.hours));
  return m;
}

/* ---------------- 预览：算清影响 ---------------- */

/**
 * 对比改动前后，给出人话版的说明。
 *
 * 这是用户点确认前看到的东西，必须具体：
 * 从哪天开始、每天几项、哪天变了、哪些地方没动。
 */
function diffPlans(before, after, fromDate, today) {
  const beforeDays = new Map((before.days || []).map((d) => [d.date, d]));
  const afterDays = new Map((after.days || []).map((d) => [d.date, d]));

  const changed = [];
  const frozen = [];

  for (const [date, a] of afterDays) {
    if (date < fromDate) continue; // 过去的不看
    const b = beforeDays.get(date);

    const beforeCount = (b?.tasks || []).length;
    const afterCount = (a.tasks || []).length;
    const beforeHours = round1((b?.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0));
    const afterHours = round1((a.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0));

    if (b?.frozen) {
      frozen.push({ date, count: afterCount });
      continue;
    }

    if (beforeCount !== afterCount || Math.abs(beforeHours - afterHours) > 0.05) {
      changed.push({
        date,
        beforeCount,
        afterCount,
        beforeHours,
        afterHours,
      });
    }
  }

  // 从哪天开始变
  const firstChange = changed.length > 0 ? changed[0].date : null;
  const totalBefore = changed.reduce((s, c) => s + c.beforeHours, 0);
  const totalAfter = changed.reduce((s, c) => s + c.afterHours, 0);

  return {
    fromDate,
    firstChange,
    changedDays: changed.length,
    // 只列最靠前的几天，别糊一屏
    sample: changed.slice(0, 5),
    frozenDays: frozen.length,
    hoursBefore: round1(totalBefore),
    hoursAfter: round1(totalAfter),
    hoursDelta: round1(totalAfter - totalBefore),
  };
}

/* ---------------- 重排 / 减负 ---------------- */

/**
 * 重排剩余任务。
 *
 * @param {object} args
 * @param {string} args.userId
 * @param {string} args.planId
 * @param {string} [args.fromDate]  从哪天开始重排（默认明天）
 * @param {number} [args.factor]    时长系数（0.2-1）。1 = 原样只挪位置
 */
export async function previewReschedule({ userId, planId, fromDate, factor = 1 }) {
  const { plan, title } = await loadPlan(userId, planId);
  const today = todayISO();
  const from = fromDate || fmtDate(addDays(parseDate(today), 1));

  const statusOf = await checkinStatus(planId);
  const edited = await editedHours(planId);

  // 「重新安排」的真实语义：把 from 之前还没做的事挪到 from 之后。
  //
  // applyScaleLoad 只做"负载缩放 + 重新装箱"，它不会主动把今天的任务
  // 挪到明天——除非今天不再是可用的日子。所以这里把 from 之前
  // 那些**还有未完成任务**的日子临时标成 disabled，
  // 让排程引擎把它们当作"这天不学"，任务自然就被装到后面去。
  //
  // 只标 from 之前的：
  //   - 打过卡的日子会被冻结，本来就动不了
  //   - from 当天及以后是"要放任务的池子"，不能关
  const working = JSON.parse(JSON.stringify(plan));
  const movedFrom = [];
  const extracted = []; // 从 from 之前摘下来的任务

  for (const d of working.days || []) {
    if (d.date >= from) break;
    const undone = (d.tasks || []).filter((t, i) => {
      const s = statusOf.get(`${d.date}#${t.index ?? i}`);
      return s !== 'done';
    });
    if (undone.length === 0) continue;

    // 有打卡或手动改过时长的日子已经冻结，不动它
    const frozen = (d.tasks || []).some((t, i) => {
      const s = statusOf.get(`${d.date}#${t.index ?? i}`);
      return (s && s !== 'none') || edited.has(`${d.date}#${t.index ?? i}`);
    });
    if (frozen) continue;

    movedFrom.push({ date: d.date, count: undone.length });

    // 关键：applyScaleLoad 的 collectPending 只看 fromDate 之后的待办，
    // 所以这里必须自己把 from 之前的未完成任务摘出来，
    // 再把它们塞回待办池。只把日子标成 disabled 是没用的——
    // 那天的 tasks 数组还在，引擎不会去动它。
    const undoneSet = new Set(undone);
    d.tasks = (d.tasks || []).filter((t) => !undoneSet.has(t));
    d.used_hours = round1(
      (d.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0),
    );

    for (const t of undone) {
      extracted.push({ ...t, origin_date: d.date });
    }
  }

  const next = applyScaleLoad(working, from, factor, {
    statusOf,
    editedHours: edited,
    // 把摘下来的任务交给引擎一起装箱
    extraPending: extracted,
  });

  const diff = diffPlans(plan, next, from, today);

  return {
    kind: 'reschedule',
    title,
    planId,
    fromDate: from,
    factor,
    preview: next,
    diff,
    movedFrom,
    summary: summarizeReschedule(diff, movedFrom, from),
  };
}

function summarizeReschedule(diff, movedFrom, from) {
  const totalMoved = movedFrom.reduce((s, x) => s + x.count, 0);

  if (totalMoved === 0) {
    return `${from} 之前没有没做完的任务，不用挪。`;
  }

  const dayLabel = movedFrom.length === 1
    ? movedFrom[0].date === from
      ? from
      : movedFrom[0].date
    : `${movedFrom[0].date} 等 ${movedFrom.length} 天`;

  if (diff.changedDays === 0) {
    return `要把 ${dayLabel} 的 ${totalMoved} 项挪到 ${from} 之后，但后面几天已经排满了，挪不开。`;
  }

  return `${dayLabel} 的 ${totalMoved} 项挪到 ${from} 之后，` +
    `有 ${diff.changedDays} 天的安排跟着变` +
    (diff.frozenDays > 0 ? `，打过卡的 ${diff.frozenDays} 天不动` : '') +
    '。已完成的和补过卡的都保留原样。';
}

function summarizeDiff(diff, factor) {
  if (diff.changedDays === 0) {
    return '看了下，这样排已经是最紧的了，没什么可调整的。';
  }

  const parts = [];
  parts.push(`从 ${diff.firstChange} 起，有 ${diff.changedDays} 天的安排会变`);

  if (Math.abs(diff.hoursDelta) > 0.05) {
    parts.push(
      diff.hoursDelta < 0
        ? `每天少排 ${Math.abs(round1(diff.hoursDelta / Math.max(1, diff.changedDays)))} 小时左右`
        : `每天多排 ${round1(diff.hoursDelta / Math.max(1, diff.changedDays))} 小时左右`,
    );
  } else if (factor !== 1) {
    parts.push(`任务量调到原来的 ${Math.round(factor * 100)}%`);
  } else {
    parts.push('任务往后挪，总量不变');
  }

  if (diff.frozenDays > 0) {
    parts.push(`已经打过卡的 ${diff.frozenDays} 天原样不动`);
  }

  return `${parts.join('，')}。`;
}

/**
 * 减负：把每天的时长降到 factor。
 *
 * 和重排的区别：
 *   - 减负是"少排一点"，factor < 1
 *   - 重排是"换个时间"，factor 通常 = 1
 * 实现上都走 applyScaleLoad，保证口径一致。
 */
export async function previewTrim({ userId, planId, factor, fromDate }) {
  const f = Math.min(1, Math.max(0.2, Number(factor) || 0.7));
  const r = await previewReschedule({ userId, planId, fromDate: fromDate || todayISO(), factor: f });
  return {
    ...r,
    kind: 'trim_hours',
    summary: `从今天起每天的量降到 ${Math.round(f * 100)}%。` +
      (r.diff.frozenDays > 0 ? `已经打过卡的 ${r.diff.frozenDays} 天不动。` : ''),
  };
}

/* ---------------- 今天只有 N 分钟 ---------------- */

/**
 * 今天只剩 N 分钟：把今天放不下的任务顺延。
 *
 * 不删任务——挪到后面几天，不丢东西。
 */
export async function previewLimitToday({ userId, planId, minutes }) {
  const { plan, title } = await loadPlan(userId, planId);
  const today = todayISO();
  const statusOf = await checkinStatus(planId);

  const day = (plan.days || []).find((d) => d.date === today);
  if (!day || !day.tasks?.length) {
    return {
      kind: 'limit_today',
      title,
      planId,
      preview: plan,
      diff: zeroDiff(today),
      summary: '今天这份计划本来就没有任务。',
    };
  }

  const budgetH = Math.max(0.1, Number(minutes) / 60);

  // 已完成的保留，未完成的按"短的优先装进预算"
  const keep = [];
  const moving = [];
  let used = 0;
  let doneHours = 0;

  const undone = day.tasks
    .map((t, i) => ({ t, i }))
    .filter(({ t, i }) => statusOf.get(`${today}#${t.index ?? i}`) !== 'done')
    // 短的先放，能在有限时间里多做几项
    .sort((a, b) => (Number(a.t.estimated_hours) || 0) - (Number(b.t.estimated_hours) || 0));

  const doneTasks = day.tasks.filter((t, i) => statusOf.get(`${today}#${t.index ?? i}`) === 'done');
  for (const t of doneTasks) {
    keep.push(t);
    doneHours += Number(t.estimated_hours) || 0;
  }
  // 已经做完的不再占用"今天还能学多久"的预算，预算只算还没做的

  for (const { t } of undone) {
    const h = Number(t.estimated_hours) || 0;
    if (used + h <= budgetH + 0.001) {
      keep.push(t);
      used += h;
    } else {
      moving.push(t);
    }
  }

  // 保持原来的顺序，避免索引意义混乱
  keep.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  if (moving.length === 0) {
    return {
      kind: 'limit_today',
      title,
      planId,
      preview: plan,
      diff: zeroDiff(today),
      summary:
        undone.length === 0
          ? '今天的任务已经全部完成了，不用再挪。'
          : `今天${doneTasks.length > 0 ? `已完成 ${doneTasks.length} 项保留，剩下` : '剩下'} ${undone.length} 项加起来 ${round1(used)} 小时，${minutes} 分钟够用，不用挪。`,
    };
  }

  // 顺延：放到后面第一个还有位置的日子
  const movedTo = [];
  const laterDays = (plan.days || []).filter((d) => d.date > today && !d.disabled);
  const lastDate = plan.days?.[plan.days.length - 1]?.date;

  for (const t of moving) {
    // 找第一个还能塞下的日子
    const target = laterDays
      .filter((d) => (d.used_hours || 0) + (Number(t.estimated_hours) || 0) <= (d.capacity_hours || 99))
      .sort((a, b) => a.date.localeCompare(b.date))[0]
      || laterDays[0]
      || null;

    if (target) {
      target.tasks = target.tasks || [];
      target.tasks.push(t);
      target.used_hours = round1((target.used_hours || 0) + (Number(t.estimated_hours) || 0));
      movedTo.push({ to: target.date, content: t.content });
    } else if (lastDate) {
      const extra = { date: fmtDate(addDays(parseDate(lastDate), 1)), tasks: [t], disabled: false };
      plan.days.push(extra);
      laterDays.push(extra);
      movedTo.push({ to: extra.date, content: t.content });
    }
  }

  day.tasks = keep;
  day.used_hours = round1(doneHours + used);

  return {
    kind: 'limit_today',
    title,
    planId,
    preview: plan,
    diff: {
      ...zeroDiff(today),
      changedDays: 1,
      firstChange: today,
      sample: [{
        date: today,
        beforeCount: day.tasks.length + moving.length,
        afterCount: day.tasks.length,
        beforeHours: round1(doneHours + used + moving.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0)),
        afterHours: round1(doneHours + used),
      }],
    },
    movedTo,
    summary:
      `今天${doneTasks.length > 0 ? `已完成 ${doneTasks.length} 项保留，再做` : '只做'} ` +
      `${keep.length - doneTasks.length} 项（${round1(used)} 小时），` +
      `另外 ${moving.length} 项挪到 ${movedTo[0]?.to || '后面'} 之后，一项都不会丢。`,
  };
}

function zeroDiff(date) {
  return {
    fromDate: date,
    firstChange: null,
    changedDays: 0,
    sample: [],
    frozenDays: 0,
    hoursBefore: 0,
    hoursAfter: 0,
    hoursDelta: 0,
  };
}

/* ---------------- 已经掌握了 ---------------- */

/**
 * 把知识点标为已掌握：相应任务缩到最小，把精力留给别的。
 *
 * 不删除任务——用户可能还想扫一眼，只是不必再花那么多时间。
 */
export async function previewMastered({ userId, planId, keywords }) {
  const { plan, title } = await loadPlan(userId, planId);
  const today = todayISO();
  const statusOf = await checkinStatus(planId);

  const kws = (keywords || []).map((k) => String(k).trim()).filter(Boolean);
  if (kws.length === 0) {
    throw Object.assign(new Error('要告诉我是哪几块掌握了'), { status: 400 });
  }

  const touched = [];
  const MIN_H = 0.2;

  for (const day of plan.days || []) {
    if (day.date < today) continue; // 只动今天及以后
    if (day.frozen) continue;
    for (const t of day.tasks || []) {
      const content = String(t.content || '');
      if (!kws.some((k) => content.includes(k))) continue;
      if (statusOf.get(`${day.date}#${t.index ?? 0}`) === 'done') continue;

      const before = Number(t.estimated_hours) || 0;
      if (before <= MIN_H) continue;

      t.estimated_hours = MIN_H;
      day.used_hours = round1(
        (day.tasks || []).reduce((s, x) => s + (Number(x.estimated_hours) || 0), 0),
      );
      touched.push({ date: day.date, content, before, after: MIN_H });
    }
  }

  const diff = {
    fromDate: today,
    firstChange: touched[0]?.date || null,
    changedDays: new Set(touched.map((x) => x.date)).size,
    sample: [],
    frozenDays: 0,
    hoursBefore: round1(touched.reduce((s, x) => s + x.before, 0)),
    hoursAfter: round1(touched.reduce((s, x) => s + x.after, 0)),
    hoursDelta: 0,
  };
  diff.hoursDelta = round1(diff.hoursAfter - diff.hoursBefore);

  return {
    kind: 'mastered',
    title,
    planId,
    preview: plan,
    diff,
    touched: touched.slice(0, 10),
    touchedCount: touched.length,
    summary: touched.length === 0
      ? `没找到和「${kws.join('、')}」对得上的任务。`
      : `有 ${touched.length} 项和「${kws.join('、')}」相关，时长从 ` +
        `${round1(diff.hoursBefore)} 小时缩到 ${round1(diff.hoursAfter)} 小时，` +
        `省下的时间会自动留给其他内容。`,
  };
}

/* ---------------- 落库 + 撤销 ---------------- */

/**
 * 确认执行：写入计划，并记一条可撤销的操作。
 *
 * @param {object} args
 * @param {string} args.userId
 * @param {string} args.planId
 * @param {object} args.preview   previewXxx 返回的 preview 计划
 * @param {string} args.kind
 * @param {string} args.summary
 */
export async function applyChange({ userId, planId, preview, kind, summary }) {
  const { plan: before } = await loadPlan(userId, planId);

  // 先备份原计划，撤销时直接还原
  const actionId = randomUUID();
  await run(
    `INSERT INTO pet_actions (id, user_id, kind, summary, undo, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actionId,
      userId,
      kind,
      String(summary || '').slice(0, 500),
      JSON.stringify({ planId, before }),
      new Date().toISOString(),
    ],
  );

  await savePlan(userId, planId, preview);

  return { actionId, planId, kind, summary };
}

/** 撤销最近一次（或指定 id 的）调整 */
export async function undoChange(userId, actionId) {
  const row = actionId
    ? await get(
        'SELECT id, undo, created_at FROM pet_actions WHERE id = ? AND user_id = ? AND undone_at IS NULL',
        [actionId, userId],
      )
    : await get(
        `SELECT id, undo, created_at FROM pet_actions
         WHERE user_id = ? AND undone_at IS NULL
         ORDER BY created_at DESC LIMIT 1`,
        [userId],
      );

  if (!row) throw Object.assign(new Error('没有可以撤销的调整'), { status: 404 });

  let undo;
  try {
    undo = JSON.parse(row.undo);
  } catch {
    throw Object.assign(new Error('撤销数据损坏'), { status: 500 });
  }

  // 支持一次动作改多份计划（例如"整体减负"）
  const restoreList =
    Array.isArray(undo.plans) && undo.plans.length
      ? undo.plans
      : undo.before && undo.planId
        ? [{ planId: undo.planId, before: undo.before }]
        : [];
  if (!restoreList.length) {
    throw Object.assign(new Error('撤销数据损坏'), { status: 500 });
  }

  for (const item of restoreList) {
    if (!item?.planId || !item?.before) continue;
    await run('UPDATE goals SET plan = ? WHERE id = ? AND user_id = ?', [
      JSON.stringify(item.before),
      item.planId,
      userId,
    ]);
    // 一起把 total_days 列恢复（改截止日期类操作会改它）
    const beforeTotal = Number(item.before?.goal?.total_days) || Number(item.before?.total_days) || null;
    if (beforeTotal) {
      await run('UPDATE goals SET total_days = ? WHERE id = ? AND user_id = ?', [
        beforeTotal,
        item.planId,
        userId,
      ]);
    }
  }
  await run('UPDATE pet_actions SET undone_at = ? WHERE id = ?', [new Date().toISOString(), row.id]);

  return { restored: true, planId: restoreList[0].planId, actionId: row.id };
}

/** 最近一次可撤销的调整 */
export async function lastUndoable(userId) {
  return get(
    `SELECT id, kind, summary, created_at FROM pet_actions
     WHERE user_id = ? AND undone_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [userId],
  ).catch(() => null);
}

/* ---------------- 跳过任务 ---------------- */

/**
 * 跳过某个任务。
 *
 * 做法：把预计时长降为 0，并打上 skipped 标记。
 * 这样它不进「待办池」（collectPending 只收未打卡且非空的），
 * 也不会被算进今天的目标时长。
 */
export async function previewSkipTask({ userId, planId, date, index }) {
  const { plan, title } = await loadPlan(userId, planId);
  const day = (plan.days || []).find((d) => d.date === date);
  if (!day) throw Object.assign(new Error('没有这一天的安排'), { status: 404 });

  const task = (day.tasks || []).find((t) => (t.index ?? 0) === index);
  if (!task) throw Object.assign(new Error('没有这一项任务'), { status: 404 });

  const statusOf = await checkinStatus(planId);
  if (statusOf.get(`${date}#${index}`) === 'done') {
    throw Object.assign(new Error('这项已经完成了，不能跳过'), { status: 400 });
  }

  const before = Number(task.estimated_hours) || 0;
  const next = JSON.parse(JSON.stringify(plan));
  const d2 = (next.days || []).find((d) => d.date === date);
  const t2 = (d2.tasks || []).find((t) => (t.index ?? 0) === index);
  if (!t2) throw new Error('任务丢失');

  t2.estimated_hours = 0;
  t2.skipped = true;
  d2.used_hours = round1((d2.tasks || []).reduce((s, x) => s + (Number(x.estimated_hours) || 0), 0));

  return {
    plan: next,
    diff: {
      fromDate: date,
      firstChange: date,
      changedDays: 1,
      sample: [{ date, before, after: 0, content: task.content }],
      frozenDays: 0,
      hoursBefore: round1(before),
      hoursAfter: 0,
      hoursDelta: round1(-before),
    },
    summary: `跳过「${String(task.content || '').slice(0, 24)}」`,
    task: { date, index, content: task.content },
    title,
  };
}

/* ---------------- 改截止日期 ---------------- */

/**
 * 改截止日期：按新天数重新把未完成任务均匀排到未来。
 *
 * 已完成（有打卡）的日子继续冻结不动；今天之前的也保持原样。
 */
export async function previewDeadline({ userId, planId, newEndDate }) {
  const { plan, title } = await loadPlan(userId, planId);
  const start = String(plan.start_date || plan.goal?.start_date || '').slice(0, 10);
  if (!start) throw Object.assign(new Error('计划没有开始日期'), { status: 400 });

  const end = String(newEndDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    throw Object.assign(new Error('日期格式是 YYYY-MM-DD'), { status: 400 });
  }

  const totalDays = Math.round((new Date(end) - new Date(start)) / 86400000) + 1;
  if (!Number.isFinite(totalDays) || totalDays < 1) {
    throw Object.assign(new Error('截止日期不能早于开始日期'), { status: 400 });
  }
  if (totalDays > 365) throw Object.assign(new Error('计划最长 365 天'), { status: 400 });

  const today = todayISO();
  const statusOf = await checkinStatus(planId);
  const edited = await editedHours(planId);

  const isFrozen = (d) => (d.tasks || []).some((t, i) => {
    const key = `${d.date}#${t.index ?? i}`;
    const s = statusOf.get(key);
    return (s && s !== 'none') || edited.has(key);
  });

  // 冻结的日子 + 今天之前的 = 保持原样
  const keep = (plan.days || []).filter((d) => d.date < today || isFrozen(d));
  const keepByDate = new Map(keep.map((d) => [d.date, d]));

  // 待办池：今天起、未完成、未被跳过的任务
  const pending = [];
  for (const d of plan.days || []) {
    if (d.date < today) continue;
    if (isFrozen(d)) continue;
    (d.tasks || []).forEach((t, i) => {
      const key = `${d.date}#${t.index ?? i}`;
      const s = statusOf.get(key);
      if (s === 'done' || s === 'skip') return;
      if (t.skipped) return;
      const h = edited.has(key) ? Number(edited.get(key)) : Number(t.estimated_hours) || 0;
      if (h <= 0) return;
      pending.push({ ...t, id: taskIdOf(t), estimated_hours: h });
    });
  }

  // 新日期序列
  const allDates = [];
  const startD = new Date(start);
  for (let i = 0; i < totalDays; i += 1) {
    allDates.push(new Date(startD.getTime() + i * 86400000).toISOString().slice(0, 10));
  }

  // 每天能排多少：按剩余任务总时长 / 剩余天数
  const freeDates = allDates.filter((d) => !keepByDate.has(d));
  const totalPendingH = pending.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0);
  const dayCap = freeDates.length > 0 ? Math.max(0.5, totalPendingH / freeDates.length) : totalPendingH;

  const newDays = [];
  let idx = 0;
  for (const date of allDates) {
    if (keepByDate.has(date)) {
      newDays.push(keepByDate.get(date));
      continue;
    }
    const tasks = [];
    let used = 0;
    let dayIdx = 0;
    while (idx < pending.length) {
      const t = pending[idx];
      const h = Number(t.estimated_hours) || 0.5;
      if (tasks.length > 0 && used + h > dayCap + 1e-9) break;
      tasks.push({ ...t, index: dayIdx });
      used += h;
      dayIdx += 1;
      idx += 1;
    }
    newDays.push({ date, tasks, used_hours: round1(used) });
  }

  // 剩余没装下的（极端情况）放到最后一天
  if (idx < pending.length) {
    const last = newDays[newDays.length - 1];
    if (last) {
      let di = (last.tasks || []).length;
      while (idx < pending.length) {
        last.tasks.push({ ...pending[idx], index: di });
        di += 1;
        idx += 1;
      }
      last.used_hours = round1((last.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0));
    }
  }

  const next = {
    ...plan,
    days: newDays,
    total_days: totalDays,
    end_date: end,
    // goal 里也存一份（列表/详情读的是 goal.total_days）
    goal: { ...(plan.goal || {}), total_days: totalDays, end_date: end },
  };

  const beforeHours = round1((plan.days || []).reduce((s, d) => s + (Number(d.used_hours) || 0), 0));
  const afterHours = round1(newDays.reduce((s, d) => s + (Number(d.used_hours) || 0), 0));

  return {
    plan: next,
    diff: {
      fromDate: today,
      firstChange: freeDates[0] || today,
      changedDays: newDays.length - keep.length,
      sample: newDays.slice(0, 5).map((d) => ({
        date: d.date,
        hours: round1((d.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0)),
      })),
      frozenDays: keep.filter((d) => d.date >= today).length,
      hoursBefore: beforeHours,
      hoursAfter: afterHours,
      hoursDelta: round1(afterHours - beforeHours),
    },
    summary: `截止日期改为 ${end}（共 ${totalDays} 天）`,
    title,
    newEndDate: end,
    totalDays,
  };
}
