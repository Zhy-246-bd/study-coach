import { getCurrentUser } from '@/lib/auth';
import { inviteCoStudy, respondCoStudy, activeCoStudy, endCoStudy, cancelCoStudy } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/buddies/[id]/costudy  当前共同自习状态
 * POST { action: 'invite' }      发起共同自习邀请
 * POST { action: 'accept' | 'decline' }  回应邀请（id 传 invite id）
 * POST { action: 'end' }         结束共同自习
 * POST { action: 'cancel' }      取消自己发出的、还没回应的邀请
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  return Response.json({ coStudy: await activeCoStudy(user.id).catch(() => null) });
}

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  const { id } = await params; // 搭子 userId

  try {
    const body = await request.json().catch(() => ({}));
    const action = body?.action || 'invite';

    if (action === 'invite') {
      const r = await inviteCoStudy(user.id, id);
      return Response.json({ ok: true, ...r });
    }
    if (action === 'accept' || action === 'decline') {
      const inviteId = body?.inviteId;
      if (!inviteId) return Response.json({ error: '缺少 inviteId' }, { status: 400 });
      const r = await respondCoStudy(user.id, inviteId, action === 'accept');
      return Response.json({ ok: true, ...r });
    }
    if (action === 'end') {
      const inviteId = body?.inviteId;
      if (!inviteId) return Response.json({ error: '缺少 inviteId' }, { status: 400 });
      const r = await endCoStudy(user.id, inviteId);
      return Response.json({ ok: true, ...r });
    }
    if (action === 'cancel') {
      const inviteId = body?.inviteId;
      if (!inviteId) return Response.json({ error: '缺少 inviteId' }, { status: 400 });
      const r = await cancelCoStudy(user.id, inviteId);
      return Response.json({ ok: true, ...r });
    }
    return Response.json({ error: '未知 action' }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err?.message || '操作失败' }, { status: 400 });
  }
}
