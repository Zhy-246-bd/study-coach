import { getCurrentUser } from '@/lib/auth';
import { markSeen } from '@/lib/moments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 记一次观看。前端停留超过 1 秒才调，划过去的算没看。
 * 同一个人看同一条多次只算一次。
 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const ids = Array.isArray(body?.ids) ? body.ids : body?.id ? [body.id] : [];
    const n = await markSeen(ids, user.id);
    return Response.json({ ok: true, marked: n });
  } catch (err) {
    return Response.json({ error: err?.message || '记不上' }, { status: 400 });
  }
}