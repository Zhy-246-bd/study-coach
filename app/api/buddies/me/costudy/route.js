import { getCurrentUser } from '@/lib/auth';
import { activeCoStudy } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/buddies/me/costudy  当前进行中的共同自习 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  return Response.json({ coStudy: await activeCoStudy(user.id).catch(() => null) });
}
