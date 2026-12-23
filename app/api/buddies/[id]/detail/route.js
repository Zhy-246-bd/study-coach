import { getCurrentUser } from '@/lib/auth';
import { buddyDetail } from '@/lib/buddy-social';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/buddies/[id]/detail  搭子详情（受隐私设置约束） */
export async function GET(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  const { id } = await params;
  try {
    const detail = await buddyDetail(user.id, id);
    return Response.json(detail);
  } catch (err) {
    const status = err?.message === '你们还不是搭子' ? 404 : 400;
    return Response.json({ error: err?.message || '读取失败' }, { status });
  }
}
