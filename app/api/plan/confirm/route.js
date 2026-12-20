import { getCurrentUser } from '@/lib/auth';
import { savePlan, listPlansInRange } from '@/lib/repo';
import { takeDraft, consumeDraft, releaseDraft } from '@/lib/draft-store';
import { getDailyBudget, previewNewPlan, remainingPerDay } from '@/lib/budget';
import { expandPlan } from '@/lib/expand';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 确认草稿并落库。
 *
 * 关键设计：
 *   1. 不调用 AI —— 直接用草稿里那份 plan，用户看到的就是保存的
 *   2. 按最新已占时间重新校验冲突（用户可能在看预览时又建了别的计划）
 *   3. 需要压缩时只做**确定性重排**（按每日余量重新装箱）
 *   4. 草稿一次性，重复确认会被拒绝，不会重复落库
 *
 * body: { draftId, choice: 'as-is' | 'fit' }
 *   as-is : 照原样保存（即使超预算，用户已知情）
 *   fit   : 按每天的实际余量重排后再保存
 */
export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const { draftId, choice = 'as-is' } = body || {};

    if (!draftId || typeof draftId !== 'string') {
      return Response.json({ error: '缺少 draftId' }, { status: 400 });
    }
    if (!['as-is', 'fit'].includes(choice)) {
      return Response.json({ error: "choice 只能是 'as-is' 或 'fit'" }, { status: 400 });
    }

    // 1. 取草稿（校验归属、有效期、是否已用过）
    const taken = takeDraft(draftId, user.id);
    if (!taken.ok) {
      return Response.json({ error: taken.reason }, { status: 409 });
    }

    const { draft } = taken;
    let plan = draft.plan;

    // 2. 按**最新**的已占时间重新校验冲突
    //    （用户看预览的这几分钟里，可能又建了别的计划）
    const [existing, budget] = await Promise.all([
      listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
      getDailyBudget(user.id),
    ]);

    const freshConflict = previewNewPlan(existing, plan, budget);

    // 预算在预览之后变过 → 需要用户二次确认
    const budgetChanged = Number(draft.budget) !== Number(budget);
    if (budgetChanged && freshConflict && !freshConflict.ok && choice === 'as-is') {
      // 交还草稿：让用户重新决定后还能用同一份
      releaseDraft(draftId);
      return Response.json(
        {
          error: `每日总预算变成了 ${budget} 小时，这份计划现在会超额。请重新确认。`,
          requiresReconfirm: true,
          budget,
          conflict: freshConflict,
        },
        { status: 409 },
      );
    }

    // 3. 需要压缩时，只做确定性重排（不调 AI）
    if (choice === 'fit' && freshConflict && !freshConflict.ok) {
      const rooms = remainingPerDay(existing, plan, budget);
      const rebuilt = expandPlan({
        goal: plan.goal,
        points: plan.points,
        perDayCap: rooms,
      });
      plan = {
        ...plan,
        days: rebuilt.days,
        stats: rebuilt.stats,
        conflict_adjusted: true,
      };
    }

    // 4. 落库
    const goalInput = {
      ...plan.goal,
      title: plan.goal.title,
    };
    const id = await savePlan(user.id, goalInput, plan);

    // 5. 草稿作废（防止重复确认重复落库）
    consumeDraft(draftId);

    const finalConflict = previewNewPlan(
      await listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
      plan,
      budget,
    );

    return Response.json({
      id,
      plan,
      conflict: finalConflict,
      budget,
      applied_choice: choice,
      adjusted: plan.conflict_adjusted === true,
      // 放不下的内容要列出来
      unresolved: finalConflict.ok ? null : finalConflict.conflicts.slice(0, 10),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '确认失败' }, { status: 400 });
  }
}