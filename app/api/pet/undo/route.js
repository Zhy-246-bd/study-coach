import { getCurrentUser } from '@/lib/auth';
import { all } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 查询某份计划最近一次改动能不能撤销（24 小时内有效）
export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const planId = searchParams.get('planId');
  if (!planId) return Response.json({ available: false });

  const rows = await all('SELECT value FROM meta WHERE key = ?', [`plan_backup:${planId}`]);
  if (!rows.length) return Response.json({ available: false });

  try {
    const saved = JSON.parse(rows[0].value);
    const at = saved.at ? new Date(saved.at).getTime() : 0;
    if (!at || Date.now() - at > 24 * 3600 * 1000) return Response.json({ available: false });
    return Response.json({ available: true, at: saved.at });
  } catch {
    return Response.json({ available: false });
  }
}
