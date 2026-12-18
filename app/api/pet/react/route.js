import { getCurrentUser } from '@/lib/auth';
import { getPlan, getCheckinsInRange, listPlansInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { getProgress, countStreak } from '@/lib/progress';
import { reactToCheckin } from '@/lib/pet-react';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const maxDuration = 30;

/**
 * 打卡之后，让卷卷针对"刚做完的这一项"说一句话。
 *
 * POST /api/pet/react
 *   { planId, taskIndex, status: 'done' | 'none' }
 *
 * 返回：
 *   { ok, line, by }   by 说明是里程碑/模型/模板给的，便于排查
 *
 * 设计说明：
 *   - 任务名从服务端的计划里取，不信任前端传的文本（防止乱码/注入）
 *   - 模型最多等 5 秒，超时用模板，绝不返回错误让界面卡住
 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const planId = typeof body?.planId === 'string' ? body.planId : '';
    const taskIndex = Number(body?.taskIndex);
    const undone = body?.status === 'none';

    if (!planId || !Number.isInteger(taskIndex)) {
      return Response.json({ error: 'planId 和 taskIndex 必填' }, { status: 400 });
    }

    const record = await getPlan(user.id, planId);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const today = todayISO();
    const plan = record.plan;

    // 今天的任务清单（用来算总数、取任务名）
    const todayTasks = [];
    for (const d of plan.days || []) {
      if (d.date !== today || d.disabled || !d.tasks?.length) continue;
      d.tasks.forEach((t, i) => {
        todayTasks.push({ index: i, title: t.content || '', hours: t.estimated_hours || 0 });
      });
    }
    const total = todayTasks.length;

    // 取消打卡只需要一句轻的，不用算那么多
    if (undone) {
      return Response.json({
        ok: true,
        ...(await reactToCheckin({
          kind: 'undo',
          taskTitle: todayTasks.find((t) => t.index === taskIndex)?.title || '',
          planTitle: record.title || plan.goal?.title || '',
          doneCount: 0,
          totalCount: total,
          left: total,
          streak: 0,
          gapDays: 0,
          rate: null,
          seed: `${today}#${planId}#${taskIndex}`,
        })),
      });
    }

    // 今天已经完成了几项（含刚完成的这一项）
    const [progress, recent] = await Promise.all([
      getProgress(user.id, today, total),
      getCheckinsInRange(user.id, fmtDate(addDays(parseDate(today), -60)), today),
    ]);

    const doneDays = new Set(recent.filter((c) => c.status === 'done').map((c) => c.date));
    const streak = countStreak(doneDays, today);
    const gapDays = gapOf(doneDays, today, 400);

    const task = todayTasks.find((t) => t.index === taskIndex);

    // 关键：progress.today.done 是"所有计划"今天的完成数，
    // 而 total 只是"这一份计划"今天的任务数，两者不能混着用。
    // 所以这里单独算一次全局总数（所有计划今天该做几项）。
    const globalTotal = await countTodayTasksAllPlans(user.id, today);
    const globalDone = progress.today.done;

    const result = await reactToCheckin({
      kind: 'done',
      taskTitle: task?.title || '这一项',
      planTitle: record.title || plan.goal?.title || '',
      doneCount: globalDone,
      totalCount: globalTotal,
      left: Math.max(0, globalTotal - globalDone),
      minutes: progress.today.minutes,
      streak,
      gapDays,
      rate: overallRate(plan),
      seed: `${today}#${planId}#${taskIndex}`,
    });

    return Response.json({
      ok: true,
      ...result,
      progress: { ...progress.today, total: globalTotal },
    });
  } catch (err) {
    return Response.json({ error: err?.message || '说不出来' }, { status: 400 });
  }
}

/** 距上次打卡几天（今天有打卡就是 0） */
function gapOf(doneDays, today, max = 400) {
  const shift = (iso, n) => fmtDate(addDays(parseDate(iso), n));
  let gap = 0;
  while (gap < max && !doneDays.has(shift(today, -gap))) gap += 1;
  return gap;
}

/**
 * 今天所有计划一共要做的项数。
 *
 * react 接口需要"全局总数"来判断"今天是不是全做完了"，
 * 而单份计划的 total 不够用（用户可能同时有 12 份计划）。
 */
async function countTodayTasksAllPlans(userId, today) {
  const rows = await listPlansInRange(userId, today, today);
  let n = 0;
  for (const p of rows) {
    for (const d of p.plan.days || []) {
      if (d.date !== today || d.disabled || !d.tasks?.length) continue;
      n += d.tasks.length;
    }
  }
  return n;
}

/** 这份计划到目前为止的完成率（%），算不出返回 null */
function overallRate(plan) {
  let total = 0;
  for (const d of plan.days || []) {
    if (d.disabled || !d.tasks?.length) continue;
    total += d.tasks.length;
  }
  if (!total) return null;
  const done = Number(plan.done_tasks);
  if (!Number.isFinite(done)) return null;
  return Math.round((done / total) * 100);
}