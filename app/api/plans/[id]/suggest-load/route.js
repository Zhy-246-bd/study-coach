import { createHash } from 'node:crypto';
import { getCurrentUser } from '@/lib/auth';
import { getPlan, getCheckinsInRange } from '@/lib/repo';
import { todayISO, buildWeekStats, currentWeek } from '@/lib/report';
import { suggestLoad } from '@/lib/load-advisor';
import { parseDate, fmtDate, addDays } from '@/lib/dates';
import { all, run } from '@/lib/db';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * 给出「每天该学多久」的建议。
 *
 * GET /api/plans/:id/suggest-load
 *
 * 返回：
 *   load      建议的负荷倍数（0.1–1.6）
 *   reason    一句话理由
 *   hours     换算成的小时数（四舍五入到 0.1）
 *   current   现在的倍数和小时数
 *   stats     用到的真实数字，界面上可以展开看
 *   enough    false 表示数据太少，不给建议
 */
export async function GET(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const record = await getPlan(user.id, id);
    if (!record) return Response.json({ error: '计划不存在' }, { status: 404 });

    const plan = record.plan;
    const today = todayISO();

    // 最近 7 天的打卡记录
    const start = fmtDate(addDays(parseDate(today), -6));
    const checkins = await getCheckinsInRange(user.id, start, today);

    // 用现有的周统计，保证数字和复盘页一致
    const week = currentWeek(plan);
    const stats = buildWeekStats(plan, checkins, week);

    // 连续没完成的天数
    const daysMissed = countMissedDays(plan, checkins, today);

    // 剩余天数
    const endDate = fmtDate(addDays(parseDate(plan.goal.start_date), plan.goal.total_days - 1));
    const rawLeft = Math.round(
      (parseDate(endDate).getTime() - parseDate(today).getTime()) / 86400000,
    );
    const daysLeft = Math.max(0, rawLeft);

    // 现在每天排多少小时
    const planHours = dailyHours(plan);
    const currentLoad = Number(plan.load_factor) || 1;

    // 数据不够就别瞎建议
    // 注意 buildWeekStats 的字段：due_tasks / done / completion_rate（0–1 的小数）
    const due = stats?.due_tasks || 0;
    const done = stats?.done || 0;
    const rateRaw = stats?.completion_rate ?? null;
    const rate = rateRaw === null ? null : Math.round(rateRaw * 100);
    const enough = due > 0 && daysLeft > 0;

    if (!enough) {
      return Response.json({
        enough: false,
        load: currentLoad,
        hours: planHours,
        reason:
          daysLeft <= 0
            ? '这份计划已经结束了。'
            : '最近一周没有到期的任务，先打几天卡再说。',
        current: { load: currentLoad, hours: planHours },
        stats: { due, done, rate, daysMissed, daysLeft },
      });
    }

    // 同一份数据只让 AI 说一次：否则每次进页面 AI 都可能给出不同建议
    const sig = createHash('sha1')
      .update(JSON.stringify({
        id,
        today,
        due,
        done,
        rate,
        daysMissed,
        daysLeft,
        currentLoad,
        planHours,
        title: plan.goal?.title || record.title || '',
      }))
      .digest('hex');
    const cacheKey = `load_suggest:${id}:${sig}`;

    try {
      const rows = await all('SELECT value FROM meta WHERE key = ?', [cacheKey]);
      if (rows.length > 0) {
        const cached = JSON.parse(rows[0].value);
        cached.current = { load: currentLoad, hours: planHours };
        cached.stats = { due, done, rate, daysMissed, daysLeft };
        return Response.json(cached);
      }
    } catch {
      /* 读缓存失败就现算 */
    }

    const sug = await suggestLoad({
      rate,
      due,
      done,
      daysMissed,
      currentLoad,
      planHours,
      daysLeft,
      title: plan.goal?.title || record.title || '',
    });

    const body = {
      enough: true,
      load: sug.load,
      hours: sug.hours,
      reason: sug.reason,
      byRule: !!sug.byRule,
      current: { load: currentLoad, hours: planHours },
      stats: { due, done, rate, daysMissed, daysLeft },
    };

    try {
      // 同一计划只留最新一条缓存，避免表越积越大
      await run('DELETE FROM meta WHERE key LIKE ?', [`load_suggest:${id}:%`]);
      await run(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [cacheKey, JSON.stringify(body)],
      );
    } catch {
      /* 写缓存失败不影响本次结果 */
    }

    return Response.json(body);
  } catch (err) {
    return Response.json({ error: err?.message || '算不出建议' }, { status: 400 });
  }
}

/** 现在平均每天排多少小时（只看今天及以后的学习日） */
function dailyHours(plan) {
  const today = todayISO();
  const future = (plan.days || []).filter(
    (d) => !d.disabled && d.date >= today && d.tasks?.length > 0,
  );
  if (!future.length) return 0;
  const sum = future.reduce((acc, d) => acc + (d.used_hours || 0), 0);
  return Math.round((sum / future.length) * 10) / 10;
}

/** 从今天往前数，连续多少天一项任务都没完成 */
function countMissedDays(plan, checkins, today) {
  const doneSet = new Set(
    checkins.filter((c) => c.status === 'done').map((c) => c.date),
  );

  let missed = 0;
  for (let i = 0; i < 30; i++) {
    const date = fmtDate(addDays(parseDate(today), -i));
    const day = (plan.days || []).find((d) => d.date === date);
    // 没有任务的日子不算断档（休息日）
    if (!day || day.disabled || !day.tasks?.length) continue;
    if (doneSet.has(date)) break;
    missed += 1;
  }
  return missed;
}