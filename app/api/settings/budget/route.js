import { getCurrentUser } from '@/lib/auth';
import { getDailyBudget, setDailyBudget } from '@/lib/budget';
import { setKV } from '@/lib/user-settings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  try {
    return Response.json({ budget: await getDailyBudget(user.id) });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });
  try {
    const body = await request.json();
    const v = await setDailyBudget(user.id, body?.hours);
    // 同步一份到 kv，保证 /api/settings 读到的值一致
    await setKV(user.id, 'daily_budget', v);
    return Response.json({ budget: v });
  } catch (err) {
    return Response.json({ error: err?.message || '设置失败' }, { status: 400 });
  }
}
