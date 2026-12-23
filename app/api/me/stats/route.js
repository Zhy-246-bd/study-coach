import { getCurrentUser } from '@/lib/auth';
import { buildProfileStats } from '@/lib/profile-stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/me/stats
 *
 * 个人中心的真实统计：学习日历、累计学习时长、任务完成、连续天数。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    return Response.json(await buildProfileStats(user.id));
  } catch (err) {
    return Response.json({ error: err?.message || '统计失败' }, { status: 500 });
  }
}