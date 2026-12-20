import { getPlan, upsertCheckin, deleteCheckin } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID = new Set(['done', 'skipped', 'pushed']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 真实用时：0.1–12 小时；传 null 表示清空；不传表示不改。非法值直接报错 */
function parseRealHours(v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.1 || n > 12) {
    throw new Error('真实用时要填 0.1–12 小时之间');
  }
  return Math.round(n * 10) / 10;
}

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    // 1. 计划必须属于当前用户
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const body = await request.json();
    const { date, taskIndex, status, actualHours } = body;

    // 2. 日期格式与范围
    if (typeof date !== 'string' || !DATE_RE.test(date)) {
      return Response.json({ error: '日期格式应为 YYYY-MM-DD' }, { status: 400 });
    }

    const day = (record.plan?.days || []).find((d) => d.date === date);
    if (!day) {
      return Response.json({ error: `计划里没有 ${date} 这一天` }, { status: 400 });
    }

    // 3. 任务索引必须真实存在
    if (!Number.isInteger(taskIndex)) {
      return Response.json({ error: 'taskIndex 必须是整数' }, { status: 400 });
    }
    const taskCount = day.tasks?.length || 0;
    if (taskIndex < 0 || taskIndex >= taskCount) {
      return Response.json(
        { error: `${date} 只有 ${taskCount} 个任务，没有第 ${taskIndex} 个` },
        { status: 400 },
      );
    }

    // 4. 状态
    if (status === 'none') {
      return Response.json({ checkins: await deleteCheckin(id, date, taskIndex) });
    }
    if (!VALID.has(status)) {
      return Response.json(
        { error: `status 只能是 done / skipped / pushed / none，收到 ${status}` },
        { status: 400 },
      );
    }

    // 5. 打卡时长必须是合理数值
    let hours = null;
    if (status === 'done') {
      const t = day.tasks[taskIndex];
      const est = Number(t.estimated_hours) || 0;
      if (actualHours !== undefined && actualHours !== null) {
        const n = Number(actualHours);
        if (!Number.isFinite(n) || n <= 0 || n > 12) {
          return Response.json({ error: '打卡时长要在 0–12 小时之间' }, { status: 400 });
        }
        hours = Math.round(n * 10) / 10;
      } else {
        hours = est;
      }
    }

    const realHours = parseRealHours(body.realHours);

    const checkins = await upsertCheckin(id, {
      date,
      taskIndex,
      status,
      actualHours: hours,
      realHours,
    });
    return Response.json({ checkins });
  } catch (err) {
    return Response.json({ error: err?.message || '打卡失败' }, { status: 400 });
  }
}