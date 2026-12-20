import { getCurrentUser, destroySession } from '@/lib/auth';
import { all, run } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 注销当前账号，并删掉它的全部数据。
 *
 * 为什么需要：
 *   测试脚本会临时注册账号，跑完必须能干净地删掉，
 *   否则数据库里会留下一堆没人用的账号（前几轮就是这样）。
 *
 * 安全：
 *   - 只删当前登录者自己的数据
 *   - 有业务数据（计划）时要求显式传 force=true，
 *     避免误删真实用户
 */
export async function DELETE(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    let force = false;
    try {
      const body = await request.json();
      force = body?.force === true;
    } catch {
      // 没有 body 也允许
    }

    // 检查有没有业务数据
    const goals = await all('SELECT id FROM goals WHERE user_id = ?', [user.id]);
    if (goals.length > 0 && !force) {
      return Response.json(
        {
          error: `这个账号还有 ${goals.length} 份计划，删账号要先删计划，或者传 force:true`,
          plan_count: goals.length,
        },
        { status: 409 },
      );
    }

    // 按依赖顺序删
    const goalIds = goals.map((g) => g.id);
    for (const gid of goalIds) {
      await run('DELETE FROM checkins WHERE goal_id = ?', [gid]);
      await run('DELETE FROM task_hour_edits WHERE goal_id = ?', [gid]);
    }

    await run('DELETE FROM goals WHERE user_id = ?', [user.id]);
    await run('DELETE FROM user_settings WHERE user_id = ?', [user.id]);
    await run('DELETE FROM moments WHERE user_id = ?', [user.id]);
    await run('DELETE FROM moment_views WHERE viewer_id = ?', [user.id]);
    await run('DELETE FROM study_sessions WHERE user_id = ?', [user.id]);
    await run('DELETE FROM buddy_messages WHERE from_id = ? OR to_id = ?', [user.id, user.id]);
    await run('DELETE FROM users WHERE id = ?', [user.id]);

    await destroySession();

    return Response.json({ ok: true, deleted_plans: goalIds.length });
  } catch (err) {
    return Response.json({ error: err?.message || '注销失败' }, { status: 500 });
  }
}