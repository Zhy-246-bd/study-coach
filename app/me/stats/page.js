import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { loadStats } from '@/lib/study-time';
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

  const allPlans = await listPlansInRange(user.id, '2000-01-01', '2099-12-31');

  // 每个计划的完成情况（用于"计划执行情况"）
  const planRows = allPlans
    .filter((p) => !planId || p.id === planId)
    .map((p) => {
      const days = p.plan?.days || [];
      const totalTasks = days.reduce((s, d) => s + (d.tasks?.length || 0), 0);
      const planTasks = days.reduce(
        (s, d) => s + (d.tasks || []).reduce((x, t) => x + (Number(t.estimated_hours) || 0), 0),
        0,
      );
      return {
        id: p.id,
        title: p.title,
        totalTasks,
        plannedHours: Math.round(planTasks * 10) / 10,
      };
    });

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
      />
    </div>
  );
}