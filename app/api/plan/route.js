import { generatePlan } from '@/lib/generate';
import { savePlan } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const plan = await generatePlan(body);
    const id = await savePlan(user.id, body, plan);
    return Response.json({ id, plan });
  } catch (err) {
    return Response.json({ error: err?.message || '生成失败' }, { status: 400 });
  }
}
