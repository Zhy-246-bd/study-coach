import { getCurrentUser } from '@/lib/auth';
import { getPlan, updatePlan, deleteCheckinsFrom, savePlan, getCheckins, getHourEditsForUser } from '@/lib/repo';
import { applyScaleLoad, clampFactor } from '@/lib/apply';
import { generatePlan } from '@/lib/generate';
import { todayISO } from '@/lib/today';
import { planDailyHours } from '@/lib/pet-agent';
import { all, run } from '@/lib/db';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const action = body?.action || {};
    const planId = body?.planId;

    if (action.type === 'set_daily_hours') {
      const record = await getPlan(user.id, planId);
      if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

      const from = todayISO();
      const current = planDailyHours(record.plan, from);
      const targetHours = Number(action.hours);
      if (!Number.isFinite(targetHours) || current <= 0) {
        return Response.json({ error: '算不出该改多少' }, { status: 400 });
      }

      // 先备份，方便撤销
      await run(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [`plan_backup:${planId}`, JSON.stringify({ plan: record.plan, at: new Date().toISOString() })],
      );

      const factor = targetHours / current;

      // 读出打卡状态与手动时长，传入重排，避免丢失已完成的记录
      const [checkins, edits] = await Promise.all([
        getCheckins(planId),
        getHourEditsForUser(user.id),
      ]);
      const statusOf = new Map();
      for (const c of checkins) statusOf.set(`${c.date}#${c.task_index}`, c.status);
      const editedHours = new Map();
      for (const e of edits) {
        if (e.goal_id === planId) editedHours.set(`${e.date}#${e.task_index}`, Number(e.hours));
      }

      const updated = applyScaleLoad(record.plan, from, factor, { statusOf, editedHours });
      await updatePlan(user.id, planId, updated);

      const after = planDailyHours(updated, from);
      const firstDay = updated.days.find((d) => d.date === from);

      return Response.json({
        ok: true,
        undoable: true,
        planId,
        message: `改好了：每天约 ${after} 小时${
          firstDay ? `，${from} ${firstDay.tasks.length} 项` : ''
        }`,
      });
    }

    if (action.type === 'undo') {
      // 预览类调整（重排/减负/整体减负等）记录在 pet_actions，按 actionId 撤销
      if (action.actionId) {
        const { undoChange } = await import('@/lib/pet-exec');
        const r = await undoChange(user.id, action.actionId);
        return Response.json({
          ok: true,
          planId: r.planId || planId,
          message: '已经撤销，回到原来的安排',
        });
      }

      // 再先看是不是刚删掉的计划
      const { restoreDeletedPlan } = await import('@/lib/repo');
      const restored = await restoreDeletedPlan(user.id, planId);
      if (restored) {
        return Response.json({ ok: true, planId: restored, message: '刚刚删掉的那份已经还原回来了' });
      }

      const rows = await all('SELECT value FROM meta WHERE key = ?', [`plan_backup:${planId}`]);
      if (!rows.length) return Response.json({ error: '没有可撤销的改动' }, { status: 400 });

      const saved = JSON.parse(rows[0].value);
      const at = saved.at ? new Date(saved.at).getTime() : 0;
      if (!at || Date.now() - at > 24 * 3600 * 1000) {
        await run('DELETE FROM meta WHERE key = ?', [`plan_backup:${planId}`]);
        return Response.json({ error: '这次调整已经超过 24 小时，撤销不了了' }, { status: 400 });
      }
      await updatePlan(user.id, planId, saved.plan || saved);
      await run('DELETE FROM meta WHERE key = ?', [`plan_backup:${planId}`]);
      return Response.json({ ok: true, message: '已经撤销，回到原来的安排' });
    }

    if (action.type === 'create_plan') {
      const workdayHours = Number(action.workday_hours ?? action.hours) || 2;
      const weekendRaw = Number(action.weekend_hours);
      const weekendHours = Number.isFinite(weekendRaw)
        ? Math.min(12, Math.max(0.5, weekendRaw))
        : Math.min(6, workdayHours + 1);

      const input = {
        title: action.title,
        goal_type: action.goal_type || 'exam',
        description: action.description || '',
        total_days: Number(action.total_days) || 30,
        start_date: todayISO(),
        workday_hours: workdayHours,
        weekend_hours: weekendHours,
        disabled_weekdays: Array.isArray(action.disabled_weekdays)
          ? action.disabled_weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
          : [],
        weak_points: Array.isArray(action.weak_points) ? action.weak_points.slice(0, 5) : [],
        // 卷卷在对话里收到的课件大纲，原文交给排计划用
        syllabus: typeof action.syllabus === 'string' ? action.syllabus : '',
        ability: 3,
      };

      const plan = await generatePlan(input);
      const id = await savePlan(user.id, input, plan);

      return Response.json({
        ok: true,
        planId: id,
        undoable: true,
        message: `建好了：「${input.title}」${input.total_days} 天，每天约 ${input.workday_hours} 小时`,
      });
    }

    if (action.type === 'delete_plan') {
      const ids = Array.isArray(body?.planIds) ? body.planIds.filter(Boolean) : planId ? [planId] : [];
      if (!ids.length) return Response.json({ error: '缺少计划' }, { status: 400 });

      const { deletePlans } = await import('@/lib/repo');
      const n = await deletePlans(user.id, ids);
      return Response.json({
        ok: true,
        deleted: n,
        message: n ? `已删除 ${n} 份计划` : '没找到要删的计划',
      });
    }

    if (action.type === 'update_weak') {
      const record = planId ? await getPlan(user.id, planId) : null;
      const g = record?.plan?.goal || {};

      const input = {
        title: g.title || '新计划',
        goal_type: g.goal_type || 'exam',
        description: g.description || '',
        total_days: Number(g.total_days) || 30,
        start_date: todayISO(),
        workday_hours: Number(g.workday_hours) || 2,
        weekend_hours: Number(g.weekend_hours) || 3,
        disabled_weekdays: Array.isArray(g.disabled_weekdays) ? g.disabled_weekdays : [],
        weak_points: Array.isArray(action.weak_points) ? action.weak_points.slice(0, 5) : [],
        ability: Number(g.ability) || 3,
      };

      const plan = await generatePlan(input);
      const id = await savePlan(user.id, input, plan);

      return Response.json({
        ok: true,
        planId: id,
        message: `重新排好了一份，把「${input.weak_points.join('、')}」当重点`,
      });
    }

    return Response.json({ error: '这个动作我还不会做' }, { status: 400 });
  } catch (err) {
    return Response.json({ error: err?.message || '执行失败' }, { status: 400 });
  }
}


