import { getCurrentUser } from '@/lib/auth';
import { sendBuddyMessage, listBuddyMessages } from '@/lib/buddy-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const { id } = await params;
    const messages = await listBuddyMessages(user.id, id);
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
    await sendBuddyMessage(user.id, id, body?.text);
    const messages = await listBuddyMessages(user.id, id);
    return Response.json({ ok: true, messages, me: user.id });
  } catch (err) {
    return Response.json({ error: err?.message || '发送失败' }, { status: 400 });
  }
}
