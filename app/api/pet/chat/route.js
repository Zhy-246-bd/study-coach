import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange, getCheckinsInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { parseIntent, recentPerformance, planDailyHours, alignDirection } from '@/lib/pet-agent';
import {
  cleanDraft,
  mergeDraft,
  missingFields,
  buildCreateAction,
  draftSummary,
} from '@/lib/plan-draft';
import { all } from '@/lib/db';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message) return Response.json({ error: '说点什么吧' }, { status: 400 });

    const today = todayISO();
    const start = fmtDate(addDays(parseDate(today), -6));

    const [plans, checkins] = await Promise.all([
      listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
      getCheckinsInRange(user.id, start, today),
    ]);

    const perf = recentPerformance(plans, checkins, today);

    // 算"现在每天几小时"要只看还在进行的计划——
    // 已结束的计划就算它还有 days，也不该算进当前负担里
    const runningForNow = plans.filter((p) =>
      (p.plan?.days || []).some((d) => !d.disabled && d.date >= today),
    );
    const currentForPrompt = runningForNow.length
      ? Math.max(...runningForNow.map((p) => {
          const days = (p.plan?.days || []).filter((d) => !d.disabled && d.date >= today);
          return days.length ? days.reduce((s, d) => s + (d.capacity_hours || 0), 0) / days.length : 0;
        }))
      : null;

    // 本轮上传的课件大纲（客户端先调 /api/parse-file 拿到 outlineText 再传过来）。
    // 空串表示没上传；非空则原文写进草稿的 syllabus。
    const incomingSyllabus =
      typeof body?.syllabus === 'string' ? body.syllabus.trim().slice(0, 2000) : '';

    // 取上一轮客户端保存的草稿（收集到一半的新计划信息），并合并本次上传的课件
    let draft = cleanDraft(body?.draft);
    if (incomingSyllabus) {
      draft = { ...draft, syllabus: incomingSyllabus };
      delete draft.syllabus_none;
    }

    const parsed = await parseIntent({
      message,
      plans,
      perf,
      currentHours: currentForPrompt ? Math.round(currentForPrompt * 10) / 10 : null,
      history: Array.isArray(body?.history) ? body.history : [],
      draft,
    });

    let reply = parsed.reply;
    let action = parsed.action;

    // 合并这一轮的草稿增量
    let merged = mergeDraft(draft, parsed.draftPatch || {});
    if (incomingSyllabus) {
      // 课件大纲以客户端原文为准，不让模型改写或缩略
      merged.syllabus = incomingSyllabus;
      delete merged.syllabus_none;
    }

    if (action.type === 'create_plan') {
      // 动作里带的字段也并进草稿（模型可能把完整信息写在 action 里）
      merged = mergeDraft(merged, cleanDraft(action));

      const missing = missingFields(merged);
      if (missing.length) {
        // 信息不全：绝不生成，改成问清缺的项
        action = { type: 'none' };
        reply = `先把这几件事定下来：${missing.map((m) => m.label).join('；')}。`;
      } else {
        action = buildCreateAction(merged);
      }
    } else if (action.type === 'none') {
      // 必填信息刚齐（这一轮补了字段 / 发了课件），或者用户说了"好/确认"，
      // 即使模型还想再问可选项（比如周末学多久），也直接进确认环节——
      // 后台会用默认值补周末，用户点"算了"就能拦住。
      const missing = missingFields(merged);
      const progressed =
        (parsed.draftPatch && Object.keys(parsed.draftPatch).length > 0) || !!incomingSyllabus;
      const confirmed =
        /^(好|好的|嗯|行|可以|确认|建吧|开始吧|就这样|按这个|没问题)/.test(message) ||
        /(建吧|开始建|就直接建|按这个建|没有要改|就这样|没问题|确认)/.test(message);
      if (missing.length === 0 && Object.keys(merged).length > 0 && (progressed || confirmed)) {
        action = buildCreateAction(merged);
      } else {
        action = alignDirection(message, action, currentForPrompt);
      }
    } else {
      // 其他动作保持原有方向纠正
      action = alignDirection(message, action, currentForPrompt);
    }

    // 默认作用在"剩余天数最多"的那份计划上。
    //
    // 必须排除已结束的计划：早年建的 30 天计划天数最多，
    // 但早就过了最后一天，调它的时长毫无意义（applyScaleLoad 会无事可做，
    // 接口直接报"算不出该改多少"）。
    const stillRunning = plans.filter((p) =>
      (p.plan?.days || []).some((d) => !d.disabled && d.date >= today),
    );
    const targetPool = stillRunning.length ? stillRunning : plans;
    let target =
      targetPool.slice().sort((a, b) => (b.plan?.days?.length || 0) - (a.plan?.days?.length || 0))[0] || null;

    // 撤销：找"最近一次"被改过的计划（按备份时间排序）
    let undoPlan = null;
    if (action.type === 'undo') {
      const rows = await all(
        "SELECT key, value FROM meta WHERE key LIKE 'plan_backup:%' OR key LIKE 'deleted_plan:%'",
      );
      const candidates = rows
        .map((r) => {
          try {
            const saved = JSON.parse(r.value);
            const id = r.key.replace('plan_backup:', '').replace('deleted_plan:', '');
            const at = saved.at ? new Date(saved.at).getTime() : 0;
            return { id, at };
          } catch {
            return null;
          }
        })
        .filter((x) => x && x.at && Date.now() - x.at < 24 * 3600 * 1000)
        .sort((a, b) => b.at - a.at);

      if (candidates.length) {
        const top = candidates[0];
        const live = plans.find((p) => p.id === top.id);
        if (live) {
          undoPlan = live;
        } else {
          // 已删除的计划：从快照里拿标题
          const snap = await all('SELECT value FROM meta WHERE key = ?', [`deleted_plan:${top.id}`]);
          let title = '刚删掉的计划';
          try {
            title = JSON.parse(snap[0].value)?.row?.title || title;
          } catch {
            /* 忽略 */
          }
          undoPlan = { id: top.id, title, deleted: true };
        }
      }
      target = undoPlan || null;
    }

    // 删除：可能是一份、几份，或全部
    let deleteTargets = [];
    if (action.type === 'delete_plan') {
      if (action.all) {
        deleteTargets = plans;
      } else if (action.titles?.length) {
        for (const t of action.titles) {
          const hit = plans.find((p) => p.title.includes(t) || t.includes(p.title));
          if (hit && !deleteTargets.some((x) => x.id === hit.id)) deleteTargets.push(hit);
        }
      } else if (action.title) {
        deleteTargets = plans.filter(
          (p) => p.title.includes(action.title) || action.title.includes(p.title),
        );
      }
      target = deleteTargets[0] || null;
    }

    const currentHours = target?.plan ? planDailyHours(target.plan) : 0;

    let summary = '';
    let autoApply = false;

    if (action.type === 'set_daily_hours' && target) {
      summary = `每天从 ${currentHours} 小时调整到 ${action.hours} 小时${
        perf.rate !== null ? `（最近 7 天完成率 ${perf.rate}%）` : ''
      }`;
      autoApply = true;
    } else if (action.type === 'update_weak') {
      summary = `按新的薄弱点重排一份计划：${action.weak_points.join('、')}`;
    } else if (action.type === 'undo') {
      summary = undoPlan
        ? undoPlan.deleted
          ? `把刚删掉的「${undoPlan.title}」还原回来？`
          : `撤销「${undoPlan.title}」上次的调整，回到改之前的样子？`
        : '最近没有可以撤销的调整';
    } else if (action.type === 'delete_plan') {
      if (!deleteTargets.length) {
        summary = `没找到要删的计划`;
      } else if (deleteTargets.length === 1) {
        summary = `删除「${deleteTargets[0].title}」？打卡记录会一起删掉，不能恢复`;
      } else {
        summary = `删除这 ${deleteTargets.length} 份计划？「${deleteTargets
          .slice(0, 3)
          .map((p) => p.title)
          .join('」「')}${deleteTargets.length > 3 ? '」等' : '」'}，打卡记录会一起删掉`;
      }
    } else if (action.type === 'create_plan') {
      summary = draftSummary(merged);
      // 建计划要花好一会儿，别自动执行——先让用户确认一遍
      autoApply = false;
    }

    return Response.json({
      reply,
      action,
      summary,
      autoApply,
      perf,
      currentHours,
      // 当前收集到的新计划草稿 + 还缺什么，客户端要原样存着下一轮带回来。
      // 没在收集计划时（草稿为空）不要返回"还缺 5 项"，免得界面一直挂着提示。
      draft: merged,
      missing: Object.keys(merged).length
        ? missingFields(merged).map((m) => m.label)
        : [],
      target: target ? { id: target.id, title: target.title } : null,
      targets: deleteTargets.map((p) => ({ id: p.id, title: p.title })),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '没听懂，再说一次？' }, { status: 400 });
  }
}




