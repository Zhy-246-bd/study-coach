import { getCurrentUser } from '@/lib/auth';
import { getPlan, getCheckins } from '@/lib/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 取一条任务，供专注页/原生端做"任务专注"。
 *
 * 校验三件事（否则前端可以随便传个 id 来骗时长）：
 *   1. 计划必须属于当前用户
 *   2. 日期必须真实存在
 *   3. 任务序号必须落在当天任务范围内
 *
 * GET /api/tasks?planId=xxx&date=2026-12-20&index=2
 */
export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const planId = searchParams.get('planId');
  const date = searchParams.get('date');
  const indexRaw = searchParams.get('index');

  if (!planId || !date || indexRaw === null) {
    return Response.json({ error: '需要 planId、date、index' }, { status: 400 });
  }

  const index = Number(indexRaw);
  if (!Number.isInteger(index) || index < 0) {
    return Response.json({ error: 'index 必须是非负整数' }, { status: 400 });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: '日期格式应为 YYYY-MM-DD' }, { status: 400 });
  }

  try {
    // 1. 归属校验
    const record = await getPlan(user.id, planId);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    // 2. 日期必须真实存在
    const day = (record.plan?.days || []).find((d) => d.date === date);
    if (!day) return Response.json({ error: `计划里没有 ${date}` }, { status: 404 });

    // 3. 任务序号必须有效
    const tasks = day.tasks || [];
    const task = tasks[index];
    if (!task) {
      return Response.json(
        { error: `${date} 只有 ${tasks.length} 个任务，没有第 ${index} 个` },
        { status: 404 },
      );
    }

    // 当前打卡状态
    const checkins = await getCheckins(planId).catch(() => []);
    const hit = checkins.find((c) => c.date === date && c.task_index === index);

    return Response.json({
      task: {
        planId,
        planTitle: record.plan?.goal?.title || record.plan?.title || '计划',
        date,
        index,
        content: task.content,
        estimatedHours: Number(task.estimated_hours) || 0,
        kind: task.kind || null,
      },
      status: hit?.status || 'none',
      actualHours: hit?.actual_hours ?? null,
      realHours: hit?.real_hours ?? null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '查询失败' }, { status: 500 });
  }
}