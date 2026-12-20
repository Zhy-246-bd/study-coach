import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan, recordHourEdit } from '@/lib/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 改单个任务的预估时长。
 *
 * 改完要保证三处一致：
 *   1. 任务自己的 estimated_hours
 *   2. 当天的 used_hours / capacity_hours
 *   3. 计划级的 total_hours / utilization（重新算一遍）
 *
 * 以前只改了任务和当天 capacity，计划统计还是旧的，页面上的总时长对不上。
 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const body = await request.json();
    const { date, taskIndex } = body;

    if (typeof date !== 'string' || !DATE_RE.test(date)) {
      return Response.json({ error: '日期格式应为 YYYY-MM-DD' }, { status: 400 });
    }
    if (!Number.isInteger(taskIndex)) {
      return Response.json({ error: 'taskIndex 必须是整数' }, { status: 400 });
    }

    const hours = Number(body.hours);
    if (!Number.isFinite(hours) || hours < 0.2 || hours > 8) {
      return Response.json({ error: '时长要在 0.2–8 小时之间' }, { status: 400 });
    }
    const rounded = Math.round(hours * 10) / 10;

    const plan = record.plan;
    const day = (plan.days || []).find((d) => d.date === date);
    if (!day) return Response.json({ error: `计划里没有 ${date} 这一天` }, { status: 400 });

    const task = (day.tasks || [])[taskIndex];
    if (!task) {
      return Response.json(
        { error: `${date} 只有 ${(day.tasks || []).length} 个任务，没有第 ${taskIndex} 个` },
        { status: 400 },
      );
    }

    // 不能把一天改到超出可用时间
    const others = (day.tasks || []).reduce(
      (s, t, i) => (i === taskIndex ? s : s + (Number(t.estimated_hours) || 0)),
      0,
    );
    const allowed = Math.max(0.2, (Number(day.available_hours) || 12) * 0.95);
    if (others + rounded > allowed + 1e-6) {
      return Response.json(
        {
          error:
            `${date} 已经排了 ${Math.round(others * 10) / 10} 小时，` +
            `这天总共只有 ${day.available_hours} 小时，改不到 ${rounded} 小时。`,
        },
        { status: 400 },
      );
    }

    const before = Number(task.estimated_hours) || 0;
    task.estimated_hours = rounded;

    // 当天统计跟着变
    day.used_hours = Math.round(
      (day.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0) * 10,
    ) / 10;
    day.capacity_hours = day.used_hours;

    // 计划级统计重算，保证和任务对得上
    const allHours = (plan.days || []).reduce(
      (s, d) => s + (Number(d.used_hours) || 0),
      0,
    );
    const totalCapacity = (plan.days || [])
      .filter((d) => !d.disabled)
      .reduce((s, d) => s + (Number(d.available_hours) || 0) * 0.95, 0);

    if (plan.stats) {
      plan.stats.total_hours = Math.round(allHours * 10) / 10;
      plan.stats.total_capacity = Math.round(totalCapacity * 10) / 10;
      plan.stats.utilization =
        totalCapacity > 0 ? Math.round((allHours / totalCapacity) * 100) : 0;
    }

    await updatePlan(user.id, id, plan);

    // 留一条偏好证据
    await recordHourEdit({
      goalId: id,
      date,
      taskIndex,
      beforeHours: before,
      hours: rounded,
    });

    return Response.json({
      ok: true,
      task: { date, index: taskIndex, content: task.content, hours: rounded, before },
      dayTotal: day.used_hours,
      planTotal: plan.stats?.total_hours ?? null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '改不了这个任务的时长' }, { status: 400 });
  }
}