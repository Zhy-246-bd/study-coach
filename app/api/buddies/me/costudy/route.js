import { getCurrentUser } from '@/lib/auth';
import { activeCoStudy, incomingCoStudyInvites, outgoingCoStudyInvites } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/buddies/me/costudy
 * 当前共同自习状态 + 待处理的邀请。
 * - coStudy：双方已接受的进行中共同自习
 * - pending：别人发给我、等我回应的邀请
 * - outgoing：我发出的、等对方回应的邀请
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const [coStudy, pending, outgoing] = await Promise.all([
    activeCoStudy(user.id).catch(() => null),
    incomingCoStudyInvites(user.id).catch(() => []),
    outgoingCoStudyInvites(user.id).catch(() => []),
  ]);

  return Response.json({ coStudy, pending, outgoing });
}
