import { getCurrentUser } from '@/lib/auth';
import { sendBuddyMessage, listBuddyMessages, sendNudge } from '@/lib/buddy-chat';
import { markRead } from '@/lib/buddy-inbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/buddies/[id]/messages
 *   拉消息 + 顺手把这段聊天标为已读（用户打开聊天就是在看）
 */
export async function GET(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const { id } = await params;
    const messages = await listBuddyMessages(user.id, id);
    // 打开聊天即已读
    await markRead(user.id, id).catch(() => {});
    return Response.json({ messages, me: user.id });
  } catch (err) {
    return Response.json({ error: err?.message || '读不到消息' }, { status: 400 });
  }
}

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const { id } = await params;
    const body = await request.json();
    const kind = body?.kind;
    if (kind === 'poke' || kind === 'like') {
      await sendNudge(user.id, id, kind);
    } else {
      await sendBuddyMessage(user.id, id, body?.text);
    }
    const messages = await listBuddyMessages(user.id, id);
    await markRead(user.id, id).catch(() => {});
    return Response.json({ ok: true, messages, me: user.id });
  } catch (err) {
    return Response.json({ error: err?.message || '发送失败' }, { status: 400 });
  }
}

/** POST /api/buddies/[id]/messages?read=1  只标已读 */
export async function PUT(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  try {
    const { id } = await params;
    await markRead(user.id, id);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err?.message || '标记失败' }, { status: 400 });
  }
}
