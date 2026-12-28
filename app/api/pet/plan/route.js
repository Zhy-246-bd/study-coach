import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan } from '@/lib/repo';
import { run } from '@/lib/db';
import { randomUUID } from 'node:crypto';
import {
  previewReschedule,
  previewTrim,
  previewLimitToday,
  previewMastered,
  previewSkipTask,
  previewDeadline,
  applyChange,
  undoChange,
  lastUndoable,
} from '@/lib/pet-exec';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 卷卷调整计划的接口。
 *
 * 分两步，绝不直接改：
 *   POST /api/pet/plan  {mode:'preview', type, planId, ...}  → 返回预览和影响
 *   POST /api/pet/plan  {mode:'apply', type, planId, preview} → 落库 + 可撤销
 *
 * 也支持直接撤销：
 *   POST /api/pet/plan  {mode:'undo', actionId?}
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

  const mode = body?.mode || 'preview';

  try {
    /* -------- 撤销 -------- */
    if (mode === 'undo') {
      const r = await undoChange(user.id, body.actionId);
      return Response.json({ ok: true, ...r });
    }

    /* -------- 落库：整体减负（多份计划一次确认、一次撤销） -------- */
    if (mode === 'apply' && body.type === 'trim_all') {
      const items = Array.isArray(body.preview?.items)
        ? body.preview.items
        : Array.isArray(body.preview?._trimAll?.items)
          ? body.preview._trimAll.items
          : [];
      if (!items.length) return Response.json({ error: '预览数据不完整' }, { status: 400 });

      const undoPlans = [];
      let firstPlanId = '';
      for (const item of items) {
        const pid = typeof item?.planId === 'string' ? item.planId : '';
        if (!pid || !item?.plan || !Array.isArray(item.plan.days)) continue;
        const record = await getPlan(user.id, pid);
        if (!record) continue;
        undoPlans.push({ planId: pid, before: record.plan });
        const clean = { ...item.plan };
        delete clean._trimAll;
        await updatePlan(user.id, pid, clean);
        if (!firstPlanId) firstPlanId = pid;
      }
      if (!undoPlans.length) return Response.json({ error: '没有可调整的计划' }, { status: 400 });

      const actionId = randomUUID();
      await run(
        `INSERT INTO pet_actions (id, user_id, kind, summary, undo, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          actionId,
          user.id,
          'trim_all',
          String(body.summary || '整体减负').slice(0, 500),
          JSON.stringify({ plans: undoPlans }),
          new Date().toISOString(),
        ],
      );
      return Response.json({
        ok: true,
        actionId,
        planId: firstPlanId,
        kind: 'trim_all',
        summary: body.summary || '',
      });
    }

    /* -------- 落库 -------- */
    if (mode === 'apply') {
      const planId = body.planId;
      if (!planId) return Response.json({ error: '缺少 planId' }, { status: 400 });

      // 预览是前端带回来的完整计划 JSON，落库前再校验一遍归属
      const record = await getPlan(user.id, planId);
      if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

      if (!body.preview || !Array.isArray(body.preview.days)) {
        return Response.json({ error: '预览数据不完整' }, { status: 400 });
      }

      const r = await applyChange({
        userId: user.id,
        planId,
        preview: body.preview,
        kind: body.type || 'change',
        summary: body.summary || '',
      });

      return Response.json({ ok: true, ...r });
    }

    /* -------- 预览 -------- */
    const type = body?.type;
    const planId = body?.planId;
    if (!planId) return Response.json({ error: '缺少 planId' }, { status: 400 });

    // 归属校验（preview* 内部也会查，这里先挡一层）
    const record = await getPlan(user.id, planId);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    let result;
    if (type === 'reschedule') {
      result = await previewReschedule({
        userId: user.id,
        planId,
        fromDate: body.fromDate,
        factor: Number(body.factor) || 1,
      });
    } else if (type === 'trim_hours') {
      result = await previewTrim({
        userId: user.id,
        planId,
        factor: Number(body.factor) || 0.7,
        fromDate: body.fromDate,
      });
    } else if (type === 'limit_today') {
      result = await previewLimitToday({
        userId: user.id,
        planId,
        minutes: Number(body.minutes) || 30,
      });
    } else if (type === 'mastered') {
      result = await previewMastered({
        userId: user.id,
        planId,
        keywords: body.keywords || [],
      });
    } else if (type === 'skip_task') {
      result = await previewSkipTask({
        userId: user.id,
        planId,
        date: body.date,
        index: Number(body.index) || 0,
      });
    } else if (type === 'set_deadline') {
      result = await previewDeadline({
        userId: user.id,
        planId,
        newEndDate: body.date || body.newEndDate,
      });
    } else {
      return Response.json({ error: `不支持的调整类型：${type}` }, { status: 400 });
    }

    return Response.json({
      ok: true,
      type: result.kind,
      planId,
      title: result.title,
      summary: result.summary,
      diff: result.diff,
      movedTo: result.movedTo || null,
      touched: result.touched || null,
      touchedCount: result.touchedCount ?? null,
      // 老的 preview* 返回 preview；新加的 skip/deadline 返回 plan
      preview: result.preview || result.plan,
      task: result.task || null,
      newEndDate: result.newEndDate || null,
      totalDays: result.totalDays ?? null,
    });
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 500;
    return Response.json({ error: err?.message || '操作失败' }, { status });
  }
}

/** 有没有可以撤销的调整 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const row = await lastUndoable(user.id);
  return Response.json({
    undoable: row ? { id: row.id, summary: row.summary, at: row.created_at } : null,
  });
}