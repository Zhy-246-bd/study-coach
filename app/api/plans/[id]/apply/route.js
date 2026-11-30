import { getPlan, updatePlan, deleteCheckinsFrom } from '@/lib/repo';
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

    // 两种调用方式：
    //   load  = 目标负荷绝对值（0.5–1.3），推荐
    //   factor = 在现有基础上再乘（旧接口，周报建议用）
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

    const updated = applyScaleLoad(record.plan, fromDate, factor);
    await updatePlan(user.id, id, updated);
    await deleteCheckinsFrom(id, fromDate);

    const tomorrow = updated.days.find((d) => d.date === fromDate);
    return Response.json({
      plan: updated,
      from_date: fromDate,
      factor,
      load: updated.load_factor,
      tomorrow: tomorrow
        ? { date: tomorrow.date, tasks: tomorrow.tasks.length, hours: tomorrow.used_hours }
        : null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '重排失败' }, { status: 400 });
  }
}

