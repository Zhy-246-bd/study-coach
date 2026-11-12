import { getPlan, updatePlan, deleteCheckinsFrom } from '@/lib/repo';
import { applyScaleLoad, clampFactor } from '@/lib/apply';
import { todayISO } from '@/lib/report';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const { id } = await params;

  try {
    const body = await request.json();

    const rawFactor = Number(body.factor);
    if (!Number.isFinite(rawFactor)) throw new Error('factor 必须是数字');
    const factor = clampFactor(rawFactor);

    const record = await getPlan(id);
    if (!record) {
      return Response.json({ error: '计划不存在' }, { status: 404 });
    }

    const { goal } = record.plan;
    const endDate = fmtDate(addDays(parseDate(goal.start_date), goal.total_days - 1));

    // 默认从明天开始改，今天的任务不动
    const fromDate = typeof body.fromDate === 'string'
      ? body.fromDate
      : fmtDate(addDays(parseDate(todayISO()), 1));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) throw new Error('fromDate 格式应为 YYYY-MM-DD');
    if (fromDate > endDate) throw new Error('计划已经结束，没有需要重排的日子');

    const updated = applyScaleLoad(record.plan, fromDate, factor);
    await updatePlan(id, updated);
    await deleteCheckinsFrom(id, fromDate);

    return Response.json({ plan: updated, from_date: fromDate, factor });
  } catch (err) {
    return Response.json({ error: err?.message || '重排失败' }, { status: 400 });
  }
}
