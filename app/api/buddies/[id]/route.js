import { getCurrentUser } from '@/lib/auth';
import { acceptBuddy, rejectBuddy, removeBuddy } from '@/lib/buddies';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const body = await request.json().catch(() => ({}));
    const action = body?.action;

    if (action === 'accept') await acceptBuddy(user.id, id);
    else if (action === 'reject') await rejectBuddy(user.id, id);
    else return Response.json({ error: 'action 只能是 accept 或 reject' }, { status: 400 });

    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err?.message || '处理失败' }, { status: 400 });
  }
}

export async function DELETE(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    await removeBuddy(user.id, id);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err?.message || '删除失败' }, { status: 400 });
  }
}
