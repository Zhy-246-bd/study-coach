import { getCurrentUser } from '@/lib/auth';
import { setArchived, getPlan } from '@/lib/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 归档 / 取消归档：只标记，不删任何数据 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const { id } = await params;
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const body = await request.json().catch(() => ({}));
    const archived = body?.archived !== false; // 默认归档

    await setArchived(user.id, id, archived);
    return Response.json({ ok: true, id, archived });
  } catch (err) {
    return Response.json({ error: err?.message || '操作失败' }, { status: 400 });
  }
}