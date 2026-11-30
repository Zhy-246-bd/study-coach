import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlans, listPlansInRange, getCheckinsInRange } from '@/lib/repo';
import { todayISO, formatDayLabel, buildToday } from '@/lib/today';
import { monthRange, buildMonthGrid } from '@/lib/calendar';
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

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title">学习教练</h1>
      </header>

      {/* 1. 今天做什么 */}
      <TodayBoard
        key={selected}
        groups={view.groups}
        total={view.total}
        dateLabel={formatDayLabel(selected)}
        date={selected}
        label={isToday ? '今天' : ''}
        hasPlans={plans.length > 0}
      />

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
