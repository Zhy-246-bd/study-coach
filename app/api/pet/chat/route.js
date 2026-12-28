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
import { all, run } from '@/lib/db';
import { parseDate, fmtDate, addDays } from '@/lib/dates';
import { buildSensing } from '@/lib/pet-sense';
import {
  memoryBrief,
  recentChat,
  pushChat,
  remember,
  learnFromSensing,
  memoryEnabled,
  getQuiet,
  setQuiet,
} from '@/lib/pet-memory';
import {
  previewReschedule,
  previewTrim,
  previewLimitToday,
  previewMastered,
  previewSkipTask,
  previewDeadline,
  lastUndoable,
} from '@/lib/pet-exec';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message) return Response.json({ error: '说点什么吧' }, { status: 400 });
    // 客户端限 200 字，服务端再兜一层：防止网上直接调接口塞超长文本
    // 拖慢 LLM（也避免 prompt 被撑爆导致响应超时）。
    if (message.length > 2000) {
      return Response.json({ error: '消息太长了，控制在 2000 字以内' }, { status: 400 });
    }

    const today = todayISO();
    const start = fmtDate(addDays(parseDate(today), -6));

    const [plans, checkins] = await Promise.all([
      listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
      getCheckinsInRange(user.id, start, today),
    ]);

    // 已经过了截止日期的计划不再参与卷卷的统计/调整，避免一直催历史计划
    const planEnded = (p) => {
      const g = p.plan?.goal || {};
      if (!g.start_date || !g.total_days) return false;
      const end = fmtDate(addDays(parseDate(g.start_date), Number(g.total_days) - 1));
      return end < today;
    };
    const livePlans = plans.filter((p) => !planEnded(p));
    const liveIds = new Set(livePlans.map((p) => p.id));
    const perf = recentPerformance(
      livePlans,
      checkins.filter((c) => liveIds.has(c.goal_id)),
      today,
    );

    // 今天各计划已经完成了哪些任务：用于给"今天剩下的任务"挑对计划
    const doneTodayByPlan = new Map();
    for (const c of checkins) {
      if (c.date !== today || c.status !== 'done') continue;
      if (!doneTodayByPlan.has(c.goal_id)) doneTodayByPlan.set(c.goal_id, new Set());
      doneTodayByPlan.get(c.goal_id).add(Number(c.task_index));
    }
    const hasUndoneToday = (p) => {
      const done = doneTodayByPlan.get(p.id) || new Set();
      return (p.plan?.days || []).some(
        (d) =>
          d.date === today &&
          (d.tasks || []).some((t, i) => !done.has(Number(t.index ?? i))),
      );
    };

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

    // 卷卷看到的真实状态 + 它记住的事。
    // 任一拿不到都降级处理——记忆模块挂了也不能聊不了天。
    const context = {
      sensing: await buildSensing(user.id).catch(() => null),
      memory: await memoryBrief(user.id).catch(() => ''),
    };

    // 先把用户这句存进对话历史（下一轮就有上下文了）
    pushChat(user.id, 'user', message).catch(() => {});

    const parsed = await parseIntent({
      message,
      plans,
      perf,
      currentHours: currentForPrompt ? Math.round(currentForPrompt * 10) / 10 : null,
      history: Array.isArray(body?.history) ? body.history : [],
      draft,
      memory: context.memory,
      sensing: context.sensing,
    });

    let reply = parsed.reply;
    let action = parsed.action;

    // "整体减" 兜底：AI 有时只会反问或回一句，这里明确识别为"所有进行中的计划"
    const history = Array.isArray(body?.history) ? body.history : [];
    const lastPetText = [...history].reverse().find((m) => m.role !== 'user')?.text || '';
    const namedInMessage = plans.some((p) => p.title && message.includes(p.title));
    const saysAll = /整体|所有计划|全部计划|全都|每个计划/.test(message) && !namedInMessage;
    if (
      action.type === 'none' &&
      saysAll &&
      /(减|轻|少|缩|任务多|轻松|累)/.test(message + lastPetText)
    ) {
      action = { type: 'trim_hours', plan: '', factor: 0.7, all: true };
      reply = '好，整体先减一点，我算一下给你看。';
    }
    if (
      action.type === 'trim_hours' &&
      !action.all &&
      !action.plan &&
      (saysAll ||
        (/整体/.test(lastPetText) &&
          !namedInMessage &&
          /(少|轻|减|缩|一半|稍微|大幅|再)/.test(message)))
    ) {
      action = { ...action, all: true, plan: '', factor: Number(action.factor) || 0.7 };
    }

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
    // 默认作用在还在进行的计划上；不再把已结束的计划当调整目标
    const targetPool = stillRunning;
    let target =
      targetPool.slice().sort((a, b) => (b.plan?.days?.length || 0) - (a.plan?.days?.length || 0))[0] || null;

    // 改每天时长 / 换薄弱点：用户点名了哪份就选哪份（只在进行的计划里）
    if (['set_daily_hours', 'update_weak'].includes(action.type)) {
      const byName = action.plan
        ? stillRunning.find((p) => p.title.includes(action.plan) || action.plan.includes(p.title))
        : null;
      const byMessage = stillRunning.find((p) => p.title && message.includes(p.title));
      if (byName) target = byName;
      else if (byMessage) target = byMessage;
    }

    // 撤销：找"最近一次"被改过的计划（按备份时间排序）
    let undoPlan = null;
    if (action.type === 'undo') {
      let metaAt = 0;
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
        metaAt = top.at;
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

      // 卷卷对话里确认的预览类调整记在 pet_actions；和上面的备份取更近的一条
      const last = await lastUndoable(user.id).catch(() => null);
      const lastAt = last?.created_at ? new Date(last.created_at).getTime() : 0;
      if (last && lastAt > metaAt) {
        undoPlan = { id: last.id, title: last.summary || '上次调整', petAction: true };
      }
      target = undoPlan || null;
    }

    if (action.type === 'undo' && undoPlan?.petAction) {
      action = { ...action, actionId: undoPlan.id };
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

    const currentHours = target?.plan ? planDailyHours(target.plan, today) : 0;

    // 只要求"每天几小时/薄弱点"这类动作：没有进行中的计划就直说，别给空动作
    if (!target && ['set_daily_hours', 'update_weak'].includes(action.type)) {
      reply = '你现在没有还在进行的计划，先新建一份或者恢复一份再调吧。';
      action = { type: 'none' };
    }

    let summary = '';
    let autoApply = false;
    let settingsChanged = false;

    /* ---------- 记忆 / 免打扰：直接落库，不需要计划确认 ---------- */
    if (action.type === 'remember') {
      const kind = ['preference', 'weak', 'pattern', 'goal'].includes(action.kind)
        ? action.kind
        : 'preference';
      const text = String(action.text || '').trim().slice(0, 120);
      if (text) {
        const on = await memoryEnabled(user.id).catch(() => true);
        if (!on) {
          reply = '你在设置里关了「卷卷的记忆」，这句我先不记。';
        } else {
          await remember(user.id, kind, text).catch(() => {});
          reply = '记下了。';
        }
        summary = `记住了：${text}`;
      }
      action = { type: 'none' };
    } else if (action.type === 'set_quiet') {
      const cur = await getQuiet(user.id).catch(() => ({ start: 23, end: 7 }));
      const start = Number.isFinite(action.start) ? action.start : cur.start;
      const end = Number.isFinite(action.end) ? action.end : cur.end;
      await setQuiet(user.id, start, end).catch(() => {});
      // 旧的免打扰记录删掉，别让记忆里同时存在两个时段
      await run(
        "DELETE FROM pet_memories WHERE user_id = ? AND kind = 'preference' AND text LIKE '晚上 % 点不要提醒'",
        [user.id],
      ).catch(() => {});
      await remember(user.id, 'preference', `晚上 ${start} 点到早上 ${end} 点不要提醒`).catch(() => {});
      reply = `好，${start}:00 到 ${end}:00 不提醒你。`;
      summary = `免打扰 ${start}:00–${end}:00`;
      settingsChanged = true;
      action = { type: 'none' };
    }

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
          : undoPlan.petAction
            ? `撤销上次调整（${undoPlan.title}）？`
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

    /* ---------- 计划调整类动作 ----------
     *
     * 这几个动作一律**先算预览**，把改了什么、影响哪几天摊给用户看，
     * 他点确认才落库。所以 autoApply 全部为 false。
     */
    let preview = null;
    if (['reschedule', 'trim_hours', 'limit_today', 'mastered', 'analyze', 'skip_task', 'set_deadline'].includes(action.type)) {
      autoApply = false;

      // 选目标计划：优先用户点名的那份（只在进行中的计划里找）
      // limit_today / reschedule 如果用户根本没提计划名，AI 往往会自己挑一份；
      // 这时用下面的"今天还有未完成任务"来选，避免挑到已做完的计划
      const planMentioned =
        (action.plan && message.includes(action.plan)) ||
        livePlans.some((p) => p.title && message.includes(p.title));
      const allowAiPlan =
        !['limit_today', 'reschedule'].includes(action.type) || planMentioned;
      const named = action.plan && allowAiPlan
        ? stillRunning.find((p) => p.title.includes(action.plan) || action.plan.includes(p.title))
        : null;
      const withToday = livePlans.filter((p) =>
        (p.plan?.days || []).some((d) => d.date === today && (d.tasks || []).length > 0),
      );
      const undoneToday = withToday.filter((p) => hasUndoneToday(p));
      // "今天剩下的任务/只有30分钟"：优先挑今天还有没做完任务的计划，
      // 否则会挑到今天已全部做完的那份，白白返回"没有可挪的"
      const pool =
        !named && ['limit_today', 'reschedule'].includes(action.type) && undoneToday.length
          ? undoneToday
          : (withToday.length ? withToday : stillRunning);
      const auto = pool.slice().sort((a, b) => (a.plan?.days?.length || 0) - (b.plan?.days?.length || 0))[0];
      let picked = named || auto || null;

      // "今天只有 30 分钟"这类：如果他点名/模型挑的计划今天根本没任务，
      // 换一份今天有任务的计划，否则只会得到一句"今天这份计划本来就没有任务"
      if (action.type === 'limit_today') {
        const hasTodayTasks = (p) =>
          (p.plan?.days || []).some((d) => d.date === today && (d.tasks || []).length > 0);
        if (!picked || !hasTodayTasks(picked)) {
          picked = pool.find(hasTodayTasks) || picked;
        }
      }
      // 让返回的 target 和真正预览的计划一致（客户端此前只认 preview.planId）
      target = picked || target;

      // 今天还有别的计划也有任务时，不要把"只压了其中一份"说成"今天的都调了"
      if (
        !planMentioned &&
        picked &&
        ['limit_today', 'reschedule'].includes(action.type) &&
        undoneToday.length > 1
      ) {
        reply =
          action.type === 'limit_today'
            ? `今天只有 ${Number(action.minutes) || 30} 分钟的话，我先压「${picked.title}」今天的任务，其他计划今天先不动。`
            : `我先重新安排「${picked.title}」今天剩下的任务，其他计划今天先不动。`;
      }

      try {
        if (action.type === 'analyze') {
          // 纯分析：不改计划，只把真实数字整理出来交给前端渲染
          const days = [7, 30, 90].includes(Number(action.days)) ? Number(action.days) : 7;
          preview = {
            type: 'analyze',
            days,
            sensing: context.sensing
              ? {
                  today: context.sensing.today,
                  recent: context.sensing.recent,
                  plans: context.sensing.plans.map((p) => ({
                    title: p.title,
                    completionRate: p.completionRate,
                    doneTasks: p.doneTasks,
                    totalTasks: p.totalTasks,
                    overdueCount: p.overdueCount,
                    daysLeft: p.daysLeft,
                  })),
                }
              : null,
          };
          summary = '';
        } else if (
          action.type === 'trim_hours' &&
          (action.all === true || /整体|全部|所有计划/.test(action.plan || ''))
        ) {
          // 整体减负：对所有还在进行的计划各算一份预览，能减的合并成一个确认
          const f = Math.min(1, Math.max(0.2, Number(action.factor) || 0.7));
          const items = [];
          for (const p of stillRunning) {
            try {
              const r = await previewTrim({ userId: user.id, planId: p.id, factor: f });
              if ((r.diff?.changedDays || 0) > 0) {
                items.push({ planId: p.id, title: r.title, plan: r.preview, diff: r.diff, summary: r.summary });
              }
            } catch {
              /* 某一份算不出来不影响其他 */
            }
          }

          if (!items.length) {
            reply =
              '整体算下来这次没减动：能调整的任务已经是最小 0.5 小时，或者都打过卡了。' +
              '可以试试跳过几项任务，或者把计划缩短几天。';
            action = { type: 'none' };
            summary = '';
            preview = null;
          } else {
            const skipped = stillRunning.filter((p) => !items.some((i) => i.planId === p.id));
            const totalDays = items.reduce((s, i) => s + (Number(i.diff?.changedDays) || 0), 0);
            const sum = (field) =>
              Math.round(items.reduce((s, i) => s + (Number(i.diff?.[field]) || 0), 0) * 10) / 10;
            const first = items[0];
            const planWithItems = {
              ...first.plan,
              _trimAll: {
                factor: f,
                items: items.map((i) => ({ planId: i.planId, plan: i.plan })),
              },
            };
            preview = {
              type: 'trim_all',
              planId: first.planId,
              title: `${items.length} 份计划`,
              diff: {
                fromDate: today,
                firstChange: items.map((i) => i.diff?.firstChange).filter(Boolean).sort()[0] || null,
                changedDays: totalDays,
                frozenDays: items.reduce((s, i) => s + (Number(i.diff?.frozenDays) || 0), 0),
                hoursBefore: sum('hoursBefore'),
                hoursAfter: sum('hoursAfter'),
                hoursDelta: Math.round((sum('hoursAfter') - sum('hoursBefore')) * 10) / 10,
                sample: items.flatMap((i) => (i.diff?.sample || []).slice(0, 2)).slice(0, 5),
              },
              plan: planWithItems,
              items: items.map((i) => ({
                planId: i.planId,
                title: i.title,
                plan: i.plan,
                diff: i.diff,
              })),
              factor: f,
            };
            action = { type: 'trim_all', all: true, factor: f };
            summary =
              `整体每天任务量降到 ${Math.round(f * 100)}%：会调整 ${items
                .map((i) => `「${i.title}」`)
                .join('')}，共 ${totalDays} 天。` +
              (skipped.length
                ? ` ${skipped.map((p) => `「${p.title}」`).join('')} 已经是最小任务量或打过卡，这次不动。`
                : '');
            if (skipped.length) {
              reply = `${reply}（${skipped.map((p) => `「${p.title}」`).join('')} 已经是最小任务量或打过卡，这次不动）`;
            }
            target = stillRunning.find((p) => p.id === first.planId) || target;
          }
        } else if (!picked) {
          reply = '你还没有可以调整的计划。';
          action = { type: 'none' };
        } else if (action.type === 'reschedule') {
          // from 可能是"明天"/"今天"/具体日期
          let fromDate;
          if (/明天/.test(action.from || '')) fromDate = fmtDate(addDays(parseDate(today), 1));
          else if (/今天/.test(action.from || '')) fromDate = today;
          else if (/^\d{4}-\d{2}-\d{2}$/.test(action.from || '')) fromDate = action.from;

          const r = await previewReschedule({
            userId: user.id,
            planId: picked.id,
            fromDate,
            factor: 1,
          });
          preview = { type: 'reschedule', planId: picked.id, title: r.title, diff: r.diff, plan: r.preview };
          summary = r.summary;
        } else if (action.type === 'trim_hours') {
          const f = Math.min(1, Math.max(0.2, Number(action.factor) || 0.7));
          const r = await previewTrim({ userId: user.id, planId: picked.id, factor: f });
          preview = { type: 'trim_hours', planId: picked.id, title: r.title, diff: r.diff, plan: r.preview, factor: f };
          summary = r.summary;
        } else if (action.type === 'limit_today') {
          const minutes = Math.min(720, Math.max(5, Number(action.minutes) || 30));
          const r = await previewLimitToday({ userId: user.id, planId: picked.id, minutes });
          preview = {
            type: 'limit_today',
            planId: picked.id,
            title: r.title,
            diff: r.diff,
            plan: r.preview,
            movedTo: r.movedTo || null,
            minutes,
          };
          summary = r.summary;
        } else if (action.type === 'mastered') {
          const keywords = Array.isArray(action.keywords)
            ? action.keywords.filter((k) => typeof k === 'string' && k.trim()).slice(0, 6)
            : [];
          if (keywords.length === 0) {
            reply = '是哪几章？说一下大概的名字，我照着找。';
            action = { type: 'none' };
          } else {
            const r = await previewMastered({ userId: user.id, planId: picked.id, keywords });
            preview = {
              type: 'mastered',
              planId: picked.id,
              title: r.title,
              diff: r.diff,
              plan: r.preview,
              keywords,
              touched: r.touched,
              touchedCount: r.touchedCount,
            };
            summary = r.summary;
          }
        } else if (action.type === 'skip_task') {
          // 定位到那一天的那一项：有 index 用 index，否则用 content 匹配
          const p2 = picked.plan;
          const day = (p2.days || []).find((d) => d.date === action.date);
          let target = null;
          if (day) {
            if (action.index >= 0) {
              target = (day.tasks || []).find((t) => (t.index ?? 0) === action.index);
            } else if (action.content) {
              target = (day.tasks || []).find((t) => String(t.content || '').includes(action.content));
            }
          }
          if (!target) {
            reply = '没找到那一天的这一项，说清楚是哪天的哪项？';
            action = { type: 'none' };
          } else {
            const idx = target.index ?? 0;
            const r = await previewSkipTask({ userId: user.id, planId: picked.id, date: action.date, index: idx });
            preview = {
              type: 'skip_task',
              planId: picked.id,
              title: r.title,
              diff: r.diff,
              plan: r.plan,
              task: r.task,
            };
            summary = r.summary;
          }
        } else if (action.type === 'set_deadline') {
          const r = await previewDeadline({ userId: user.id, planId: picked.id, newEndDate: action.date });
          preview = {
            type: 'set_deadline',
            planId: picked.id,
            title: r.title,
            diff: r.diff,
            plan: r.plan,
            newEndDate: r.newEndDate,
            totalDays: r.totalDays,
          };
          summary = r.summary;
        }
      } catch (e) {
        // 算不出来就说清楚，别让用户以为改好了
        reply = e?.message || '这个调整没算出来，换个说法试试？';
        action = { type: 'none' };
        summary = '';
        preview = null;
      }
    }

    // 预览算出来"没有变化"时，别让 AI 说"已经排好了"
    if (preview && preview.diff && preview.diff.changedDays === 0 && summary) {
      reply =
        action.type === 'trim_hours'
          ? '这份计划减不动了：能调的日子已经打过卡，或者剩下的任务已经是最小 0.5 小时。可以跟我说「整体少一点」，或者先跳过几项任务。'
          : summary;
      action = { type: 'none' };
      summary = '';
      preview = null;
    }

    // 用户明确说"不建了"：清掉建计划草稿，别下一轮又追着问
    if (
      action.type === 'none' &&
      Object.keys(merged).length > 0 &&
      /(不建|取消建|别建|不创建|先不生成)/.test(message)
    ) {
      merged = {};
    }

    // 把卷卷的回复也存进对话历史
    pushChat(user.id, 'pet', reply, { action: action.type }).catch(() => {});

    // 从这一轮里学点记忆：用户明确说了偏好就记下来
    if (action.type === 'trim_hours' || action.type === 'trim_all') {
      remember(user.id, 'preference', '想要更轻的任务量').catch(() => {});
    } else if (action.type === 'mastered') {
      for (const k of action.keywords || []) {
        remember(user.id, 'goal', `已掌握：${k}`).catch(() => {});
      }
    } else if (action.type === 'limit_today') {
      remember(user.id, 'pattern', `有时一天只有 ${action.minutes || 30} 分钟`).catch(() => {});
    }

    // 顺手用真实数据刷新一遍记忆
    if (context.sensing) learnFromSensing(user.id, context.sensing).catch(() => {});

    return Response.json({
      reply,
      action,
      summary,
      autoApply,
      settingsChanged,
      preview,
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




