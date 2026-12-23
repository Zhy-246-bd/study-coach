import { getCurrentUser } from '@/lib/auth';
import {
  getSettings,
  setKVMany,
  normalizeSetting,
  WRITABLE_KEYS,
  DEFAULT_SETTINGS,
} from '@/lib/user-settings';
import { run } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/settings
 * 返回完整设置（含默认值）。给 Android / Web 设置页用。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const settings = await getSettings(user.id);
    return Response.json({ settings });
  } catch (err) {
    return Response.json({ error: err?.message || '读取失败' }, { status: 500 });
  }
}

/**
 * POST /api/settings
 * body: { 任意设置项: 新值 }  一次可改多个。
 *
 * 可写项见 WRITABLE_KEYS。会做类型与范围校验，
 * 镜像字段（daily_budget / show_task）同步更新到列里，
 * 保持老代码（budget.js / buddy-chat.js）读到的值一致。
 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求格式不对' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return Response.json({ error: '请求格式不对' }, { status: 400 });
  }

  const patch = {};
  for (const [key, raw] of Object.entries(body)) {
    if (!WRITABLE_KEYS.includes(key)) {
      return Response.json({ error: `不支持设置项：${key}` }, { status: 400 });
    }
    const r = normalizeSetting(key, raw);
    if (!r.ok) return Response.json({ error: r.error }, { status: 400 });
    patch[key] = r.value;
  }

  if (Object.keys(patch).length === 0) {
    return Response.json({ error: '没有要改的内容' }, { status: 400 });
  }

  try {
    await setKVMany(user.id, patch);

    // 镜像到列（老代码直接读列）
    const sets = [];
    const args = [];
    if ('daily_budget' in patch) {
      sets.push('daily_budget = ?');
      args.push(patch.daily_budget);
    }
    if ('show_task' in patch) {
      sets.push('show_task = ?');
      args.push(patch.show_task ? 1 : 0);
    }
    if (sets.length > 0) {
      args.push(new Date().toISOString(), user.id);
      await run(
        `UPDATE user_settings SET ${sets.join(', ')}, updated_at = ? WHERE user_id = ?`,
        args,
      );
    }

    const settings = await getSettings(user.id);
    return Response.json({ ok: true, settings });
  } catch (err) {
    return Response.json({ error: err?.message || '保存失败' }, { status: 500 });
  }
}
