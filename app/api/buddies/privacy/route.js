import { getCurrentUser } from '@/lib/auth';
import { getShowTask, setShowTask } from '@/lib/buddy-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 隐私开关：是否让搭子看见"我刚完成的任务"。
 *
 * 默认关闭。打开后，搭子列表里会显示你最近完成的那一项名称，
 * 让对方知道你正在学什么；关掉就只显示数量和时长。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  return Response.json({ showTask: await getShowTask(user.id) });
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const on = body?.showTask === true;
    await setShowTask(user.id, on);
    return Response.json({ ok: true, showTask: on });
  } catch (err) {
    return Response.json({ error: err?.message || '保存失败' }, { status: 400 });
  }
}