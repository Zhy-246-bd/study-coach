import { getCurrentUser } from '@/lib/auth';
import { buildSensing } from '@/lib/pet-sense';
import { todayAdvice, insufficientDataHint, pickSuggestion } from '@/lib/pet-advice';
import { pickSuggestionAI } from '@/lib/pet-advice-ai';
import { memoryEnabled, lastSaidMap, getQuiet, markSaid, learnFromSensing } from '@/lib/pet-memory';
import { getKVAll } from '@/lib/user-settings';
import { lastUndoable } from '@/lib/pet-exec';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 卷卷看到的"世界" + 一条最该说的建议。
 *
 * GET /api/pet/advice            今日建议（不看冷却，用户主动打开）
 * GET /api/pet/advice?proactive=1 主动推送（看冷却和免打扰）
 */
export async function GET(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const proactive = searchParams.get('proactive') === '1';
  const planId = searchParams.get('planId') || undefined;

  try {
    const sensing = await buildSensing(user.id, { planId: planId || undefined });

    // 顺手从数据里学一点（不阻塞返回）
    learnFromSensing(user.id, sensing).catch(() => {});

    let advice = null;
    if (sensing.ready) {
      if (proactive) {
        // 设置里关了「主动提醒」就不主动说话
        const settings = await getKVAll(user.id).catch(() => ({}));
        const proactiveOn = settings.pet_proactive !== false;
        if (proactiveOn) {
          const [quiet, lastSaid] = await Promise.all([
            getQuiet(user.id),
            lastSaidMap(user.id),
          ]);
          // AI 说「说什么」，规则决定「该不该说」；AI 失败自动降级规则
          advice = await pickSuggestionAI(sensing, { quiet, lastSaid });
          if (advice) markSaid(user.id, advice.kind).catch(() => {});
        }
      } else {
        // 用户主动打开「今日建议」：不看冷却，优先用 AI 说
        advice = await pickSuggestionAI(sensing, { ignoreCooldown: true });
        // 极少数情况 AI 没给建议，仍然退回规则版兜底
        if (!advice) advice = todayAdvice(sensing);
      }
    } else {
      advice = insufficientDataHint(sensing);
    }

    const undoable = await lastUndoable(user.id).catch(() => null);

    return Response.json({
      sensing: {
        ready: sensing.ready,
        hasAnyPlan: sensing.hasAnyPlan,
        today: sensing.today,
        recent: sensing.recent,
        nearestDeadline: sensing.nearestDeadline,
        budgetHours: sensing.budgetHours,
        focusing: sensing.focusing,
        plans: sensing.plans.map((p) => ({
          id: p.id,
          title: p.title,
          completionRate: p.completionRate,
          doneTasks: p.doneTasks,
          totalTasks: p.totalTasks,
          remainingTasks: p.remainingTasks,
          daysLeft: p.daysLeft,
          endDate: p.endDate,
          overdueCount: p.overdueCount,
        })),
      },
      advice,
      undoable: undoable
        ? { id: undoable.id, summary: undoable.summary, at: undoable.created_at }
        : null,
      memoryOn: await memoryEnabled(user.id),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '读取失败' }, { status: 500 });
  }
}