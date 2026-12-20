import { getCurrentUser } from '@/lib/auth';
import {
  currentSession,
  startSession,
  pingSession,
  endSession,
  todayStudyMinutes,
} from '@/lib/study-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 当前自习状态 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const session = await currentSession(user.id);
  return Response.json({ session, todayMinutes: await todayStudyMinutes(user.id) });
}

/**
 * 开始 / 心跳 / 结束，靠 action 区分。
 * 三个动作合并成一个路由，前端不用记三个地址。
 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || 'start');

    if (action === 'start') {
      const { session, resumed } = await startSession(user.id);
      return Response.json({ ok: true, session, resumed });
    }

    if (action === 'ping') {
      const session = await pingSession(user.id);
      return Response.json({ ok: true, session });
    }

    if (action === 'end') {
      const summary = await endSession(user.id);
      return Response.json({
        ok: true,
        summary,
        todayMinutes: await todayStudyMinutes(user.id),
      });
    }

    return Response.json({ error: 'action 只能是 start / ping / end' }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err?.message || '操作失败' }, { status: 400 });
  }
}