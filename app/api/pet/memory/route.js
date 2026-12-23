import { getCurrentUser } from '@/lib/auth';
import {
  memoryEnabled,
  setMemoryEnabled,
  listMemories,
  forget,
  forgetAll,
  getQuiet,
  setQuiet,
  recentChat,
} from '@/lib/pet-memory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 看记忆：有哪些条目、开关状态、免打扰时段 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const [on, memories, quiet, chat] = await Promise.all([
    memoryEnabled(user.id),
    listMemories(user.id),
    getQuiet(user.id),
    recentChat(user.id, 20),
  ]);

  const label = { preference: '偏好', weak: '薄弱', pattern: '习惯', goal: '目标' };

  return Response.json({
    enabled: on,
    quiet,
    memories: memories.map((m) => ({
      id: m.id,
      kind: m.kind,
      label: label[m.kind] || m.kind,
      text: m.text,
      weight: m.weight,
      at: m.updated_at,
    })),
    chatCount: chat.length,
  });
}

/**
 * 改记忆设置。
 *   {enabled: bool}           开关
 *   {quiet: {start, end}}     免打扰时段（小时，支持跨零点）
 *   {forget: id}              删一条
 *   {forgetAll: true}         全清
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

  try {
    if (typeof body?.enabled === 'boolean') {
      await setMemoryEnabled(user.id, body.enabled);
    }

    if (body?.quiet && Number.isFinite(Number(body.quiet.start)) && Number.isFinite(Number(body.quiet.end))) {
      const s = Math.min(23, Math.max(0, Math.round(Number(body.quiet.start))));
      const e = Math.min(23, Math.max(0, Math.round(Number(body.quiet.end))));
      await setQuiet(user.id, s, e);
    }

    if (body?.forget) {
      await forget(user.id, String(body.forget));
    }

    if (body?.forgetAll === true) {
      await forgetAll(user.id);
    }

    return Response.json({
      ok: true,
      enabled: await memoryEnabled(user.id),
      quiet: await getQuiet(user.id),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '操作失败' }, { status: 500 });
  }
}