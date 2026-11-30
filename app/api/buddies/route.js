import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming, listOutgoing, requestBuddy } from '@/lib/buddies';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const [buddies, incoming, outgoing] = await Promise.all([
    listBuddies(user.id),
    listIncoming(user.id),
    listOutgoing(user.id),
  ]);

  return Response.json({ buddies, incoming, outgoing });
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const { phone } = await request.json();
    const result = await requestBuddy(user.id, phone);
    return Response.json(result);
  } catch (err) {
    return Response.json({ error: err?.message || '邀请失败' }, { status: 400 });
  }
}
