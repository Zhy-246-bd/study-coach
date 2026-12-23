import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming, listOutgoing, requestBuddy } from '@/lib/buddies';
import { buddyHome } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/buddies
 * 搭子首页数据：搭子列表（正在学优先）+ 邀请（收到/发出）+ 未读数 + 我的搭子码。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const home = await buddyHome(user.id);
    return Response.json({
      code: home.code,
      buddies: home.buddies,
      incoming: home.incoming,
      outgoing: home.outgoing,
      studyingCount: home.studyingCount,
      unreadTotal: home.unreadTotal,
      coStudy: home.coStudy,
    });
  } catch (err) {
    // 兜底：退回旧实现（避免首页完全打不开）
    try {
      const [buddies, incoming, outgoing] = await Promise.all([
        listBuddies(user.id),
        listIncoming(user.id),
        listOutgoing(user.id),
      ]);
      return Response.json({ buddies, incoming, outgoing });
    } catch {
      return Response.json({ error: err?.message || '加载失败' }, { status: 500 });
    }
  }
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    // 支持手机号或 6 位搭子码（按搭子码查人）
    const target = body?.code || body?.phone;
    const result = await requestBuddy(user.id, target);
    return Response.json(result);
  } catch (err) {
    return Response.json({ error: err?.message || '邀请失败' }, { status: 400 });
  }
}
