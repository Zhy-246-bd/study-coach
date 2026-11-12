import { generatePlan } from '@/lib/generate';
import { savePlan } from '@/lib/repo';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  try {
    const body = await request.json();
    const plan = await generatePlan(body);
    const id = await savePlan(body, plan);
    return Response.json({ id, plan });
  } catch (err) {
    return Response.json({ error: err?.message || '生成失败' }, { status: 400 });
  }
}
