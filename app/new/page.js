import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import PlanForm from '../plan-form';

export const dynamic = 'force-dynamic';

export default async function NewPlanPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  return (
    <div className="wrap">
      <header className="page-head">
        <h1 className="page-title">新建计划</h1>
        <Link className="btn-sm ghost" href="/plans">取消</Link>
      </header>

      <div className="card">
        <PlanForm />
      </div>
    </div>
  );
}
