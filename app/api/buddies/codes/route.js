import { getCurrentUser } from '@/lib/auth';
import { findByBuddyCode, myBuddyCode } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/buddies/codes?code=123456   按搭子码查人（只给公开信息）
 * GET /api/buddies/codes              返回我的搭子码
 */
export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');

  try {
    if (code) {
      const target = await findByBuddyCode(code);
      return Response.json({ found: true, user: target });
    }
    return Response.json({ myCode: await myBuddyCode(user.id) });
  } catch (err) {
    return Response.json({ error: err?.message || '查不到' }, { status: 404 });
  }
}
