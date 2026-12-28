import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan, recordHourEdit } from '@/lib/repo';
import { run } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * 计划里某一天的任务增删改。
 *
 * POST { action: 'add' | 'update' | 'delete', date, taskIndex?, content?, hours?, priority? }
 *
 * 删任务时会把这项的打卡/改时长记录删掉，并把后面任务的序号往前挪一格，
 * 避免打卡记录错位到别的任务上。
 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '');
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const plan = record.plan;
    plan.days = Array.isArray(plan.days) ? plan.days : [];
    const date = String(body?.date || '');
    if (!DATE_RE.test(date)) return Response.json({ error: '日期格式应为 YYYY-MM-DD' }, { status: 400 });
    const day = plan.days.find((d) => d.date === date);
    if (!day) return Response.json({ error: `计划里没有 ${date} 这一天` }, { status: 400 });
    day.tasks = Array.isArray(day.tasks) ? day.tasks : [];

    if (action === 'add') {
      const content = String(body?.content || '').trim().slice(0, 100);
      if (!content) throw new Error('写一下任务内容');
      const hours = Number(body?.hours);
      if (!Number.isFinite(hours) || hours < 0.1 || hours > 8) throw new Error('时长要在 0.1–8 小时之间');

      const index = day.tasks.length;
      day.tasks.push({
        index,
        content,
        estimated_hours: round1(hours),
        priority: ['high', 'normal', 'low'].includes(body?.priority) ? body.priority : 'normal',
        kind: 'custom',
        id: `t-${Date.now()}-${index}`,
      });
      day.disabled = false;
      recompute(plan, day);
      await updatePlan(user.id, id, plan);
      return Response.json({ ok: true, plan });
    }

    if (action === 'update') {
      const index = Number(body?.taskIndex);
      if (!Number.isInteger(index) || index < 0 || index >= day.tasks.length) {
        return Response.json({ error: '找不到这项任务' }, { status: 400 });
      }
      const task = day.tasks[index];
      const content = body?.content != null ? String(body.content).trim().slice(0, 100) : task.content;
      if (!content) throw new Error('任务内容不能为空');
      const hours = body?.hours != null ? Number(body.hours) : Number(task.estimated_hours);
      if (!Number.isFinite(hours) || hours < 0.1 || hours > 8) throw new Error('时长要在 0.1–8 小时之间');

      const before = Number(task.estimated_hours) || 0;
      task.content = content;
      task.estimated_hours = round1(hours);
      if (['high', 'normal', 'low'].includes(body?.priority)) task.priority = body.priority;

      recompute(plan, day);
      await updatePlan(user.id, id, plan);

      if (Math.abs(before - task.estimated_hours) > 1e-6) {
        await recordHourEdit({
          goalId: id,
          date,
          taskIndex: index,
          beforeHours: before,
          hours: task.estimated_hours,
        }).catch(() => {});
      }
      return Response.json({ ok: true, plan });
    }

    if (action === 'delete') {
      const index = Number(body?.taskIndex);
      if (!Number.isInteger(index) || index < 0 || index >= day.tasks.length) {
        return Response.json({ error: '找不到这项任务' }, { status: 400 });
      }
      const removed = day.tasks.splice(index, 1)[0];
      day.tasks.forEach((t, i) => {
        t.index = i;
      });

      // 打卡记录跟着挪：先删被删任务的，再把后面的序号减 1
      await run('DELETE FROM checkins WHERE goal_id = ? AND date = ? AND task_index = ?', [id, date, index]);
      await run('UPDATE checkins SET task_index = task_index - 1 WHERE goal_id = ? AND date = ? AND task_index > ?', [
        id,
        date,
        index,
      ]);
      await run('DELETE FROM task_hour_edits WHERE goal_id = ? AND date = ? AND task_index = ?', [id, date, index]).catch(() => {});
      await run('UPDATE task_hour_edits SET task_index = task_index - 1 WHERE goal_id = ? AND date = ? AND task_index > ?', [
        id,
        date,
        index,
      ]).catch(() => {});

      recompute(plan, day);
      await updatePlan(user.id, id, plan);
      return Response.json({ ok: true, plan, removed: { content: removed?.content || '' } });
    }

    return Response.json({ error: '未知 action' }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err?.message || '操作失败' }, { status: 400 });
  }
}

/** 重算当天/整份计划的时长数字，保证列表、日历、报告都对得上 */
function recompute(plan, day) {
  day.used_hours = round1(
    (day.tasks || []).reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0),
  );
  day.capacity_hours = day.used_hours;

  const allHours = (plan.days || []).reduce((s, d) => s + (Number(d.used_hours) || 0), 0);
  const totalCapacity = (plan.days || [])
    .filter((d) => !d.disabled)
    .reduce((s, d) => s + (Number(d.available_hours || d.capacity_hours) || 0) * 0.95, 0);

  plan.stats = plan.stats || {};
  plan.stats.total_tasks = (plan.days || []).reduce(
    (s, d) => s + (d.disabled ? 0 : d.tasks?.length || 0),
    0,
  );
  plan.stats.total_hours = round1(allHours);
  plan.stats.total_capacity = round1(totalCapacity);
  plan.stats.utilization =
    totalCapacity > 0 ? Math.round((allHours / totalCapacity) * 100) : 0;
}
