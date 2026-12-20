import { generatePlan } from '@/lib/generate';
import { savePlan, listPlansInRange, getHourEditsForUser, getCheckinsForUser } from '@/lib/repo';
import { getCurrentUser } from '@/lib/auth';
import {
  buildHistoryRows,
  summarizeDurationHistory,
} from '@/lib/duration-history';
import { getDailyBudget, previewNewPlan } from '@/lib/budget';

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

    let plan = await generatePlan({ ...body, duration_history: history });

    // 多计划共享每天总时间：先预览冲突，不改动任何已有计划
    let conflict = null;
    let budget = 3;
    try {
      budget = await getDailyBudget(user.id);
      const existing = await listPlansInRange(user.id, '2000-01-01', '2099-12-31');
      conflict = previewNewPlan(existing, plan, budget);
    } catch (err) {
      console.warn('[plan] 冲突预览失败:', err.message);
    }

    /* ---------- 预览模式：不落库 ---------- */
    // 用户要先看到"这份计划和已有计划撞不撞车"再决定，
    // 所以 conflict 不为空时必须二次确认才保存。
    const previewOnly = body.preview === true;
    if (previewOnly) {
      return Response.json({
        preview: true,
        plan,
        conflict,
        budget,
        tuned_by_history: history
          ? { samples: history.samples, ratio: history.overallRatio }
          : null,
      });
    }

    // 用户明确说"按每天的余量压缩"：重新按每一天的剩余容量排
    if (body.acceptConflicts === false && conflict && !conflict.ok) {
      const { expandPlan } = await import('@/lib/expand');
      const { remainingPerDay } = await import('@/lib/budget');

      const existing = await listPlansInRange(user.id, '2000-01-01', '2099-12-31');
      const rooms = remainingPerDay(existing, plan, budget);

      // 用每一天的真实余量重建：先把每天可用时间改成余量
      const adjustedGoal = { ...plan.goal };
      const rebuilt = expandPlan({
        goal: adjustedGoal,
        points: plan.points,
        perDayCap: rooms,
      });

      plan = { ...plan, days: rebuilt.days, stats: rebuilt.stats, conflict_adjusted: true };

      // 重新检查一次，把仍然放不下的列出来
      conflict = previewNewPlan(existing, plan, budget);
      if (!conflict.ok) {
        conflict.unresolved = true;
      }
    }

    const id = await savePlan(user.id, body, plan);

    return Response.json({
      id,
      plan,
      conflict,
      budget,
      // 告诉前端这次有没有用上他的真实节奏，界面上可以说明
      tuned_by_history: history ? { samples: history.samples, ratio: history.overallRatio } : null,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '生成失败' }, { status: 400 });
  }
}