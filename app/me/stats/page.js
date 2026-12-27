import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { loadStats } from '@/lib/study-time';
import { getProgress, weekCompareText } from '@/lib/progress';
import { getDailyBudget } from '@/lib/budget';
import { parseDate, fmtDate, addDays } from '@/lib/dates';
import StatsView from './stats-view';

export const dynamic = 'force-dynamic';

/** 时间范围预设 */
const RANGES = [
  { key: '7', label: '近 7 天', days: 7 },
  { key: '30', label: '近 30 天', days: 30 },
  { key: '90', label: '近 90 天', days: 90 },
  { key: 'all', label: '全部', days: 400 },
];

export default async function StatsPage({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const params = await searchParams;
  const planId = typeof params?.plan === 'string' ? params.plan : '';
  const rangeKey = typeof params?.range === 'string' && RANGES.some((r) => r.key === params.range)
    ? params.range
    : '30';

  const range = RANGES.find((r) => r.key === rangeKey) || RANGES[1];

  const today = todayISO();
  const from = fmtDate(addDays(parseDate(today), -(range.days - 1)));

  // 同一个口径算：任务实耗 + 自由自习，只在 done 时计入
  const stats = await loadStats(user.id, {
    planId: planId || undefined,
    from,
    to: today,
  });

  // 统计要看已归档计划的历史数据
  const allPlans = await listPlansInRange(user.id, '2000-01-01', '2099-12-31', { includeArchived: true });

  // 每个计划的完成情况（用于"计划执行情况"）
  //
  // 关键：每个计划要**单独**统计自己的实际时长和完成数。
  // 之前这里只算了计划时长，实际时长用的是全局 stats.taskHours，
  // 于是所有计划显示的数字完全一样。
  const plansToShow = allPlans.filter((p) => !planId || p.id === planId);

  const planRows = await Promise.all(
    plansToShow.map(async (p) => {
      const days = p.plan?.days || [];
      const totalTasks = days.reduce((s, d) => s + (d.tasks?.length || 0), 0);
      const plannedHours = days.reduce(
        (s, d) => s + (d.tasks || []).reduce((x, t) => x + (Number(t.estimated_hours) || 0), 0),
        0,
      );

      // 这份计划在同一个时间范围内的独立统计
      const own = await loadStats(user.id, {
        planId: p.id,
        from,
        to: today,
      }).catch(() => null);

      return {
        id: p.id,
        title: p.title,
        totalTasks,
        plannedHours: Math.round(plannedHours * 10) / 10,
        taskHours: own?.taskHours || 0,
        freeHours: own?.freeHours || 0,
        doneCount: own?.doneCount || 0,
      };
    }),
  );

  // 「上周这时候」对比（从首页移到学习统计里）
  let weekCompare = null;
  try {
    const progress = await getProgress(user.id, today);
    weekCompare = weekCompareText(progress);
  } catch {
    weekCompare = null;
  }

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习数据</h1>
        </div>
      </header>

      <StatsView
        stats={stats}
        plans={allPlans.map((p) => ({ id: p.id, title: p.title }))}
        planRows={planRows}
        ranges={RANGES.map((r) => ({ key: r.key, label: r.label }))}
        current={{ planId, range: rangeKey }}
        today={today}
        weekCompare={weekCompare}
      />
    </div>
  );
}