import { getCurrentUser } from '@/lib/auth';
import {
  currentSession,
  startSession,
  pingSession,
  pauseSession,
  resumeSession,
  endSession,
  todayStudyMinutes,
} from '@/lib/study-session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const [session, todayMinutes] = await Promise.all([
    currentSession(user.id).catch(() => null),
    todayStudyMinutes(user.id).catch(() => 0),
  ]);

  return Response.json({ session, todayMinutes });
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const action = body?.action || 'start';

    if (action === 'start') {
      const session = await startSession(user.id, {
        taskId: body.taskId,
        taskDate: body.taskDate,
        taskIndex: body.taskIndex,
        mode: body.mode,
        pomodoroMin: body.pomodoroMin,
      });
      return Response.json({ session, todayMinutes: await todayStudyMinutes(user.id) });
    }

    if (action === 'ping') {
      const session = await pingSession(user.id);
      return Response.json({ session });
    }

    if (action === 'pause') {
      const session = await pauseSession(user.id);
      return Response.json({ session });
    }

    if (action === 'resume') {
      const session = await resumeSession(user.id);
      return Response.json({ session });
    }

    if (action === 'end') {
      const result = await endSession(user.id);
      const todayMinutes = await todayStudyMinutes(user.id);
      return Response.json({ ...result, session: null, todayMinutes });
    }

    return Response.json({ error: `未知 action: ${action}` }, { status: 400 });
  } catch (err) {
    // 校验类错误带 status（400/404），其他算 500。
    // 这样前端能区分「参数不对」和「服务器炸了」
    const status = err?.status && Number.isInteger(err.status) ? err.status : 400;
    return Response.json({ error: err?.message || '操作失败' }, { status });
  }
}