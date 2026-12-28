import { listPlans, deletePlans, getCheckinsInRange } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  // Android 登录/同步时加 ?detail=1：一次把所有计划的完整内容和打卡都拿走，
  // 避免之前"列表 1 次 + 每份计划详情 N 次"导致的 20 秒慢加载。
  const detail = new URL(request.url).searchParams.get('detail') === '1';
  const [plans, checkins] = await Promise.all([
    listPlans(user.id, detail ? 100 : 20),
    detail
      ? getCheckinsInRange(user.id, '1970-01-01', '2999-12-31', true).catch(() => [])
      : Promise.resolve([]),
  ]);

  if (!detail) return Response.json({ plans });

  const byPlan = new Map();
  for (const c of checkins) {
    if (!byPlan.has(c.goal_id)) byPlan.set(c.goal_id, []);
    byPlan.get(c.goal_id).push({
      date: c.date,
      index: c.task_index,
      status: c.status,
    });
  }

  return Response.json({
    plans: plans.map((p) => ({ ...p, checkins: byPlan.get(p.id) || [] })),
  });
}

export async function DELETE(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求格式不对' }, { status: 400 });
  }

  const ids = Array.isArray(body?.ids) ? body.ids : [];
  if (ids.length === 0) {
    return Response.json({ error: '没有选中任何计划' }, { status: 400 });
  }

  const deleted = await deletePlans(user.id, ids);
  return Response.json({ deleted });
}
