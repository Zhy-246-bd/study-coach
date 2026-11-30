import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange, getCheckinsInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { parseIntent, recentPerformance, planDailyHours, alignDirection } from '@/lib/pet-agent';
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

    const currentForPrompt = plans.length
      ? Math.max(...plans.map((p) => {
          const days = (p.plan?.days || []).filter((d) => !d.disabled && d.date >= today);
          return days.length ? days.reduce((s, d) => s + (d.capacity_hours || 0), 0) / days.length : 0;
        }))
      : null;

    const parsed = await parseIntent({
      message,
      plans,
      perf,
      currentHours: currentForPrompt ? Math.round(currentForPrompt * 10) / 10 : null,
      history: Array.isArray(body?.history) ? body.history : [],
    });

    const reply = parsed.reply;
    const action = alignDirection(message, parsed.action, currentForPrompt);

    // 默认作用在"剩余天数最多"的那份计划上
    let target =
      plans.slice().sort((a, b) => (b.plan?.days?.length || 0) - (a.plan?.days?.length || 0))[0] || null;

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
      summary = `新建「${action.title}」：${action.total_days} 天，每天约 ${action.hours} 小时`;
      autoApply = true;
    }

    return Response.json({
      reply,
      action,
      summary,
      autoApply,
      perf,
      currentHours,
      target: target ? { id: target.id, title: target.title } : null,
      targets: deleteTargets.map((p) => ({ id: p.id, title: p.title })),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '没听懂，再说一次？' }, { status: 400 });
  }
}




