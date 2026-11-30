import { notFound, redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getPlan, getCheckins, getReports } from '@/lib/repo';
import { buildWeekStats } from '@/lib/report';
import PlanBoard from './plan-board';

export const dynamic = 'force-dynamic';

export default async function PlanPage({ params }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  // 带上 userId 查，别人的计划一律当不存在
  const record = await getPlan(user.id, id);
  if (!record) notFound();

  const [checkins, reports] = await Promise.all([getCheckins(id), getReports(id)]);

  // 数据变了 → 这一周的周报需要重算
  const staleWeeks = reports
    .filter((r) => {
      try {
        const fresh = buildWeekStats(record.plan, checkins, r.week_index);
        return fresh.signature !== r.stats?.signature;
      } catch {
        return false;
      }
    })
    .map((r) => r.week_index);

  return (
    <PlanBoard
      planId={record.id}
      plan={record.plan}
      initialCheckins={checkins}
      initialReports={reports}
      staleWeeks={staleWeeks}
    />
  );
}
