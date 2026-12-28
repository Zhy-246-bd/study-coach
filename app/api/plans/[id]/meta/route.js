import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan } from '@/lib/repo';
import { run } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/plans/[id]/meta  { title }  修改计划标题 */
export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const body = await request.json().catch(() => ({}));
    const title = String(body?.title || '').trim().slice(0, 40);
    if (!title) return Response.json({ error: '计划标题不能为空' }, { status: 400 });

    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const plan = record.plan || {};
    plan.goal = plan.goal || {};
    plan.goal.title = title;

    await updatePlan(user.id, id, plan);
    await run('UPDATE goals SET title = ? WHERE id = ? AND user_id = ?', [title, id, user.id]);

    return Response.json({ ok: true, title });
  } catch (err) {
    return Response.json({ error: err?.message || '保存失败' }, { status: 400 });
  }
}
