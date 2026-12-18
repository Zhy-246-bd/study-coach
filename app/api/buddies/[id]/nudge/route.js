import { getCurrentUser } from '@/lib/auth';
import { sendNudge, listBuddyMessages, MESSAGE_KINDS } from '@/lib/buddy-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 给搭子发一个轻互动（拍一拍 / 点赞）。
 *
 * 存成一条聊天消息，所以对方在聊天里能看到，
 * 会话列表的最后一条也会变成它——和微信拍一拍一致。
 *
 * 请求：{ kind: 'poke' | 'like' }
 * 响应：{ messages, remaining }
 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const body = await request.json();
    const kind = String(body?.kind || '');

    if (!MESSAGE_KINDS.includes(kind) || kind === 'text') {
      return Response.json({ error: '只能拍一拍或点赞' }, { status: 400 });
    }

    const result = await sendNudge(user.id, id, kind);
    const messages = await listBuddyMessages(user.id, id);

    return Response.json({
      ok: true,
      remaining: result.remaining,
      messages,
      me: user.id,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '发送失败' }, { status: 400 });
  }
}