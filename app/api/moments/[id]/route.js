import { getCurrentUser } from '@/lib/auth';
import { deleteMoment, myMoments } from '@/lib/moments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 删自己的一条动态 */
export async function DELETE(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    await deleteMoment(user.id, id);
    return Response.json({ ok: true, moments: await myMoments(user.id) });
  } catch (err) {
    return Response.json({ error: err?.message || '删不掉' }, { status: 400 });
  }
}