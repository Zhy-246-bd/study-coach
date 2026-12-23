import { getCurrentUser } from '@/lib/auth';
import { getShowTask, setShowTask } from '@/lib/buddy-chat';
import { getKVAll, setKV } from '@/lib/user-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 隐私开关（搭子可见性）。
 *
 *   show_task     搭子能不能看到「我刚完成的任务」
 *   show_status   搭子能不能看到「我正在学 / 今日进度」
 *   show_hours    搭子能不能看到学习时长
 *
 * 默认：show_task 关；show_status / show_hours 开。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const kv = await getKVAll(user.id);
  return Response.json({
    showTask: await getShowTask(user.id),
    showStatus: kv.show_status !== false,
    showHours: kv.show_hours !== false,
  });
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    if (typeof body?.showTask === 'boolean') {
      await setShowTask(user.id, body.showTask);
    }
    const patch = {};
    if (typeof body?.showTask === 'boolean') patch.show_task = body.showTask;
    if (typeof body?.showStatus === 'boolean') patch.show_status = body.showStatus;
    if (typeof body?.showHours === 'boolean') patch.show_hours = body.showHours;
    if (Object.keys(patch).length > 0) {
      await setKV(user.id, 'show_task', patch.show_task ?? (await getShowTask(user.id)));
      if ('show_status' in patch) await setKV(user.id, 'show_status', patch.show_status);
      if ('show_hours' in patch) await setKV(user.id, 'show_hours', patch.show_hours);
    }

    const kv = await getKVAll(user.id);
    return Response.json({
      ok: true,
      showTask: await getShowTask(user.id),
      showStatus: kv.show_status !== false,
      showHours: kv.show_hours !== false,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '保存失败' }, { status: 400 });
  }
}
