import { getCurrentUser } from '@/lib/auth';
import { buddyDetail } from '@/lib/buddy-social';
import { momentsOf } from '@/lib/moments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/buddies/[id]/moments  看搭子的学习日常（仅搭子可见） */
export async function GET(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;
  try {
    await buddyDetail(user.id, id); // 不是搭子会抛错
    const map = await momentsOf([id], 20);
    return Response.json({ moments: map.get(id) || [] });
  } catch (err) {
    const status = err?.message === '你们还不是搭子' ? 404 : 400;
    return Response.json({ error: err?.message || '读取失败' }, { status });
  }
}
