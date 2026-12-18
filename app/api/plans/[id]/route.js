import { getCurrentUser } from '@/lib/auth';
import { getPlan, getCheckinsInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 取一份计划的完整内容，给客户端做离线缓存用。
 *
 * 除了 plan 本身，还把打卡记录一起返回：
 * 手机断网时也要能显示"今天哪些打了勾"，所以两边一起拉。
 *
 * 打卡范围默认从计划开始日到结束日，可以用 ?from=&to= 覆盖。
 */
export async function GET(request, ctx) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await ctx.params;
  const record = await getPlan(user.id, id);
  if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

  const url = new URL(request.url);
  const plan = record.plan || {};

  // 默认区间：计划的首日到最后一日；拿不到就用最近一年
  const firstDay = plan.days?.[0]?.date;
  const lastDay = plan.days?.[plan.days.length - 1]?.date;
  const from = url.searchParams.get('from') || firstDay || fmtDate(addDays(parseDate(todayISO()), -365));
  const to = url.searchParams.get('to') || lastDay || todayISO();

  // getCheckinsInRange 是按用户查的，这里只留这份计划的
  const checkins = (await getCheckinsInRange(user.id, from, to, true))
    .filter((c) => c.goal_id === id)
    .map((c) => ({
      date: c.date,
      index: c.task_index,
      status: c.status,
      hours: c.actual_hours,
      realHours: c.real_hours ?? null,
      updatedAt: c.updated_at,
    }));

  return Response.json({
    id: record.id,
    title: record.title || plan.goal?.title || '',
    plan,
    checkins,
  });
}