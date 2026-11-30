import { listPlans, deletePlans } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  return Response.json({ plans: await listPlans(user.id) });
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
