import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { plansWithProgress } from '@/lib/repo';
import { todayISO } from '@/lib/today';
import PlanList from './plan-list';

export const dynamic = 'force-dynamic';

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const today = todayISO();
  const plans = await plansWithProgress(user.id, today).catch(() => []);

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title">我的计划</h1>
        <Link className="btn-sm" href="/new">＋ 新建</Link>
      </header>

      <PlanList plans={plans} />
    </div>
  );
}