import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getShowTask } from '@/lib/buddy-chat';
import SettingsClient from './settings-client';
import PrivacyToggle from './privacy-toggle';
import BudgetSetting from './budget-setting';
import { getDailyBudget } from '@/lib/budget';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const showTask = await getShowTask(user.id);
  const budget = await getDailyBudget(user.id).catch(() => 3);

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>设置</h1>
        </div>
      </header>

      <div className="card">
        <p className="setting-label">外观</p>
        <SettingsClient />
        <p className="setting-note">跟随系统时，会随手机的深色模式自动切换。</p>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <BudgetSetting initial={budget} />
      </div>`r`n`r`n      <div className="card" style={{ marginTop: 12 }}>
        <p className="setting-label">隐私</p>
        <PrivacyToggle initial={showTask} />
      </div>


    </div>
  );
}