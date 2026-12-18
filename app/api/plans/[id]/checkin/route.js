import { getPlan, upsertCheckin, deleteCheckin } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID = new Set(['done', 'skipped', 'pushed']);

/** 真实用时：0.1–12 小时；传 null 表示清空；不传表示不改 */
function parseRealHours(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(12, Math.max(0.1, Math.round(n * 10) / 10));
}

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    // 先确认这个计划属于当前用户，否则一律 404
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const body = await request.json();
    const { date, taskIndex, status, actualHours } = body;
    const realHours = parseRealHours(body.realHours);

    if (typeof date !== 'string' || !Number.isInteger(taskIndex)) {
      throw new Error('date 和 taskIndex 必填');
    }

    if (status === 'none') {
      return Response.json({ checkins: await deleteCheckin(id, date, taskIndex) });
    }

    if (!VALID.has(status)) {
      throw new Error(`status 只能是 done / skipped / pushed / none，收到 ${status}`);
    }

    const checkins = await upsertCheckin(id, { date, taskIndex, status, actualHours, realHours });
    return Response.json({ checkins });
  } catch (err) {
    return Response.json({ error: err?.message || '打卡失败' }, { status: 400 });
  }
}
