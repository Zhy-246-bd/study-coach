import { getCurrentUser } from '@/lib/auth';
import { createMoment, myMoments, MOMENT_TTL_DAYS } from '@/lib/moments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 我的动态列表 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  return Response.json({
    moments: await myMoments(user.id),
    ttlDays: MOMENT_TTL_DAYS,
  });
}

/** 发一条动态 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    await createMoment(user.id, { text: body?.text, image: body?.image });
    return Response.json({ ok: true, moments: await myMoments(user.id), ttlDays: MOMENT_TTL_DAYS });
  } catch (err) {
    return Response.json({ error: err?.message || '发不出去' }, { status: 400 });
  }
}