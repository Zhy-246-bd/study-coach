import { notFound } from 'next/navigation';
import { getPlan, getCheckins, getReports } from '@/lib/repo';
import PlanBoard from './plan-board';

export const dynamic = 'force-dynamic';

export default async function PlanPage({ params }) {
  const { id } = await params;
  const record = await getPlan(id);
  if (!record) notFound();

  const [checkins, reports] = await Promise.all([getCheckins(id), getReports(id)]);

  return (
    <PlanBoard
      planId={record.id}
      plan={record.plan}
      initialCheckins={checkins}
      initialReports={reports}
    />
  );
}
