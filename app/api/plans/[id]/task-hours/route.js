import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan, recordHourEdit } from '@/lib/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 改单个任务的预估时长。
 *
 * 场景：模型估的时长不合实际，用户自己更清楚。
 * 改完立刻生效，之后生成或调整计划时会沿用这个值。
 *
 * 请求：{ date: 'YYYY-MM-DD', taskIndex: 0, hours: 1.5 }
 * 响应：{ ok: true, task, dayTotal }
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

    if (typeof date !== 'string' || !Number.isInteger(taskIndex)) {
      throw new Error('date 和 taskIndex 必填');
    }

    const hours = Number(body.hours);
    if (!Number.isFinite(hours) || hours < 0.1 || hours > 8) {
      throw new Error('时长要在 0.1–8 小时之间');
    }
    // 0.1 小时的精度够了，避免 1.4999999 这种脏数据
    const rounded = Math.round(hours * 10) / 10;

    const plan = record.plan;
    const day = (plan.days || []).find((d) => d.date === date);
    if (!day) throw new Error('没有这一天的安排');

    const task = (day.tasks || [])[taskIndex];
    if (!task) throw new Error('没有这个任务');

    const before = task.estimated_hours;
    task.estimated_hours = rounded;

    // 当天的容量跟着变，否则"今天该学多久"会和任务对不上
    const dayTotal = Math.round(
      day.tasks.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0) * 10,
    ) / 10;
    day.capacity_hours = dayTotal;

    await updatePlan(user.id, id, plan);

    // 留一条偏好证据：用户认为这类任务该是多久
    await recordHourEdit({
      goalId: id,
      date,
      taskIndex,
      beforeHours: Number(before) || null,
      hours: rounded,
    });

    return Response.json({
      ok: true,
      task: {
        date,
        index: taskIndex,
        content: task.content,
        hours: rounded,
        before,
      },
      dayTotal,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '改不了这个任务的时长' }, { status: 400 });
  }
}