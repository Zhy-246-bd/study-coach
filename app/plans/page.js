import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlans } from '@/lib/repo';
import PlanList from './plan-list';

export const dynamic = 'force-dynamic';

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const plans = await listPlans(user.id);

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title">我的计划</h1>
        <Link className="btn-sm" href="/new">＋ 新建</Link>
      </header>

      {plans.length === 0 ? (
        <div className="card empty-card">
          <p className="empty-title">还没有计划</p>
          <p className="muted">说一个目标，三十秒后你就有一份每天照着做的安排。</p>
          <Link className="primary link-btn" href="/new">生成第一个计划</Link>
        </div>
      ) : (
        <PlanList plans={plans} />
      )}
    </div>
  );
}
