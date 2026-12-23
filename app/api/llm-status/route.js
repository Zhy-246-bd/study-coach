import { getCurrentUser } from '@/lib/auth';
import { providerInfo } from '@/lib/llm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 诊断：模型到底能不能用。
 *
 * 只回答"是 mock 还是真的接了模型"，绝不返回 key 本身。
 * 卷卷"给不出动作"最常见的原因就是服务端没拿到 key、
 * 静默走了模板，但界面上看不出来。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const info = providerInfo();
  const key = process.env.LLM_API_KEY;

  return Response.json({
    mock: info.mock,
    model: info.model,
    base: info.base,
    // 只报"有没有""多长""前缀几位"，泄露不了 key
    hasKey: Boolean(key),
    keyLength: key ? key.length : 0,
    keyPrefix: key ? `${key.slice(0, 5)}…` : null,
    envMockFlag: process.env.LLM_MOCK ?? null,
  });
}