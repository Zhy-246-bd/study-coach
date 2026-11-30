import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import SettingsClient from './settings-client';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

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

      <p className="pet-note" style={{ marginTop: 20 }}>
        更多设置（提醒时间、数据导出）以后再加。
      </p>
    </div>
  );
}
