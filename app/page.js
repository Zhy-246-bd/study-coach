import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlans, listPlansInRange, getCheckinsInRange } from '@/lib/repo';
import { todayISO, formatDayLabel, buildToday } from '@/lib/today';
import { monthRange, buildMonthGrid } from '@/lib/calendar';
import { getProgress, countStreak, compareText, weekCompareText } from '@/lib/progress';
import { todayOverview } from '@/lib/study-time';
import { getDailyBudget } from '@/lib/budget';
import { parseDate, fmtDate, addDays } from '@/lib/dates';
import MonthCalendar from './components/month-calendar';
import TodayBoard from './today-board';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function Home({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const today = todayISO();
  const selected = typeof sp?.date === 'string' && DATE_RE.test(sp.date) ? sp.date : today;

  const [year, month] = selected.split('-').map(Number);
  const { start, end } = monthRange(year, month);

  const [plans, dayPlans, monthPlans, monthCheckins] = await Promise.all([
    listPlans(user.id, 5),
    listPlansInRange(user.id, selected, selected),
    listPlansInRange(user.id, start, end),
    getCheckinsInRange(user.id, start, end),
  ]);

  // 月历标记：每天有几个任务、完成了几个
  const marks = {};
  for (const p of monthPlans) {
    for (const d of p.plan.days || []) {
      if (d.disabled || !d.tasks?.length) continue;
      const cur = marks[d.date] || (marks[d.date] = { total: 0, done: 0 });
      cur.total += d.tasks.length;
    }
  }
  for (const c of monthCheckins) {
    if (c.status !== 'done') continue;
    if (marks[c.date]) marks[c.date].done += 1;
  }

  // 选中那天的打卡状态
  const checkinMap = {};
  for (const c of monthCheckins) {
    if (c.date === selected) checkinMap[`${c.goal_id}#${c.task_index}`] = c.status;
  }

  const view = buildToday(dayPlans, checkinMap, selected);
  const cells = buildMonthGrid(year, month, { selected, today, marks });
  const isToday = selected === today;

  // ---- 动力相关：投入时长、对比、连续天数 ----
  // 只在看"今天"时算，看历史日期时顶部那些对比没有意义
  let stats = null;
  if (isToday) {
    const progress = await getProgress(user.id, today, view.total);

    // 连续天数：用最近 60 天的完成日期算，和卷卷的口径保持一致
    const recentStart = fmtDate(addDays(parseDate(today), -60));
    const since60 = await getCheckinsInRange(user.id, recentStart, today);
    const doneDays = new Set(since60.filter((c) => c.status === 'done').map((c) => c.date));
    const streak = countStreak(doneDays, today);

    stats = {
      minutes: progress.today.minutes,
      done: progress.today.done,
      total: view.total,
      streak,
      compare: compareText(progress),
      weekCompare: weekCompareText(progress),
    };

    // ---- 今日目标与预算：全部按真实计划算，不再写死 1 小时 ----
    //
    // targetMinutes = 今天所有计划里"要做的任务"的预计时长之和。
    // 以前 stats 里没有这个字段，前端就回退成 60 分钟——
    // 于是无论计划多大，界面都显示"目标约 1 小时"。
    //
    // 注意字段名：buildToday 用的是驼峰 estimatedHours，
    // 不是数据库里的 estimated_hours。
    const plannedTasks = view.groups.flatMap((g) => g.tasks || []);
    const targetMinutes = Math.round(
      plannedTasks.reduce((s, t) => s + (Number(t.estimatedHours) || 0) * 60, 0),
    );

    // 今日多计划合计时长，与用户设定的每日总预算比较
    const budgetHours = await getDailyBudget(user.id).catch(() => 3);
    const overview = await todayOverview(user.id, today).catch(() => null);

    const planCount = new Set(view.groups.map((g) => g.planId ?? g.title)).size;

    stats = {
      ...stats,
      targetMinutes,
      planCount,
      // 已经实际投入的时间（按统一口径：已完成任务的真实用时 + 自由自习）
      actualMinutes: overview?.minutes ?? stats.minutes,
      taskMinutes: overview?.taskMinutes ?? 0,
      freeMinutes: overview?.freeMinutes ?? 0,
      budgetMinutes: Math.round(budgetHours * 60),
      plannedMinutes: targetMinutes,
      // 今天的任务预计合计是否已经超过用户设定的每日总预算
      overBudget: targetMinutes > budgetHours * 60 + 1,
    };
  }

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title brand-title">卷卷伴学</h1>
      </header>

      {/* 开始自习：放在最上方，最醒目的入口 */}
      <div className="cal-start-row top-start">
        <Link className="cal-start-focus" href="/focus">
          <span aria-hidden>▶</span> 开始自习
        </Link>
      </div>

      {/* 1. 今天做什么 */}
      <TodayBoard
        key={selected}
        groups={view.groups}
        total={view.total}
        dateLabel={formatDayLabel(selected)}
        date={selected}
        label={isToday ? '今天' : ''}
        hasPlans={plans.length > 0}
        stats={stats}
      />

      {!isToday && (
        <div className="view-day-bar">
          <span>正在看 {formatDayLabel(selected)}</span>
          <Link className="view-day-back" href="/">回到今天</Link>
        </div>
      )}

      {/* 2. 看别的日子 */}
      <section className="cal-block">
        <div className="section-head">
          <h2 className="section-title">换个日子看</h2>
          {!isToday && <span className="section-hint">正在看 {formatDayLabel(selected)}</span>}
        </div>
        <MonthCalendar year={year} month={month} cells={cells} />
      </section>
    </div>
  );
}
