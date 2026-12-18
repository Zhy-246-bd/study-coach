import { generatePlan } from '@/lib/generate';
import { savePlan, listPlansInRange, getHourEditsForUser, getCheckinsForUser } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';
import {
  buildHistoryRows,
  summarizeDurationHistory,
} from '@/lib/duration-history';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();

    // 先算这个人的时长偏好：过去打卡时填的真实用时 + 手动改过的时长。
    // 数据不够时 history.ok 为 false，后面会自动不生效。
    let history = null;
    try {
      const [plans, checkins, edits] = await Promise.all([
        listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
        getCheckinsForUser(user.id),
        getHourEditsForUser(user.id),
      ]);
      const rows = buildHistoryRows(plans, checkins, edits);
      const summary = summarizeDurationHistory(rows);
      if (summary.ok) history = summary;
    } catch (err) {
      // 算偏好失败不该挡住生成——退化成"没有历史数据"
      console.warn('[plan] 读取时长历史失败:', err.message);
    }

    const plan = await generatePlan({ ...body, duration_history: history });
    const id = await savePlan(user.id, body, plan);

    return Response.json({
      id,
      plan,
      // 告诉前端这次有没有用上他的真实节奏，界面上可以说明
      tuned_by_history: history ? { samples: history.samples, ratio: history.overallRatio } : null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '生成失败' }, { status: 400 });
  }
}