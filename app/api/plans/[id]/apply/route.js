import { getPlan, updatePlan, getCheckins, getHourEditsForUser } from '@/lib/repo';
import { applyScaleLoad, clampFactor } from '@/lib/apply';
import { todayISO } from '@/lib/report';
import { parseDate, fmtDate, addDays } from '@/lib/dates';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const body = await request.json();

    const record = await getPlan(user.id, id);
    if (!record) {
      return Response.json({ error: '计划不存在' }, { status: 404 });
    }

    const currentLoad = Number(record.plan.load_factor) || 1;

    const rawLoad = Number(body.load);
    const rawFactor = Number(body.factor);
    if (!Number.isFinite(rawLoad) && !Number.isFinite(rawFactor)) {
      throw new Error('缺少 load 或 factor');
    }

    const factor = Number.isFinite(rawLoad)
      ? clampFactor(rawLoad) / currentLoad
      : clampFactor(rawFactor);

    const { goal } = record.plan;
    const endDate = fmtDate(addDays(parseDate(goal.start_date), goal.total_days - 1));

    const fromDate = typeof body.fromDate === 'string'
      ? body.fromDate
      : fmtDate(addDays(parseDate(todayISO()), 1));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) throw new Error('fromDate 格式应为 YYYY-MM-DD');
    if (fromDate > endDate) throw new Error('计划已经结束，没有需要重排的日子');

    // 读出所有打卡状态与用户手动改过的时长。
    // 以前这里会 deleteCheckinsFrom(fromDate)，把重排起点之后的打卡全删掉，
    // 包括已经完成的任务——这是数据丢失。现在一条都不删。
    const [checkins, edits] = await Promise.all([
      getCheckins(id),
      getHourEditsForUser(user.id),
    ]);

    const statusOf = new Map();
    for (const c of checkins) {
      statusOf.set(`${c.date}#${c.task_index}`, c.status);
    }

    const editedHours = new Map();
    for (const e of edits) {
      if (e.goal_id !== id) continue;
      editedHours.set(`${e.date}#${e.task_index}`, Number(e.hours));
    }

    const updated = applyScaleLoad(record.plan, fromDate, factor, {
      statusOf,
      editedHours,
    });

    await updatePlan(user.id, id, updated);

    const first = updated.days.find((d) => d.date === fromDate);
    return Response.json({
      plan: updated,
      from_date: fromDate,
      factor,
      load: updated.load_factor,
      kept_checkins: statusOf.size,
      tomorrow: first
        ? { date: first.date, tasks: first.tasks.length, hours: first.used_hours }
        : null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '重排失败' }, { status: 400 });
  }
}