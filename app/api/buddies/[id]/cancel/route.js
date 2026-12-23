import { getCurrentUser } from '@/lib/auth';
import { cancelInvite } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/buddies/[id]/cancel  撤回自己发出的邀请 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  const { id } = await params;
  try {
    await cancelInvite(user.id, id);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err?.message || '撤回失败' }, { status: 400 });
  }
}
