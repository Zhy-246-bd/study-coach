import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getUserStats, ensureUserCode, getUserProfile } from '@/lib/repo';
import LogoutButton from '../logout-button';
import ProfileEditor from './profile-editor';
import ProfileStats from './profile-stats';

export const dynamic = 'force-dynamic';

function QrIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
      <path d="M13.5 13.5h3v3h-3zM20 13.5v7h-3.5" strokeLinejoin="round" />
    </svg>
  );
}


export default async function MePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [stats, code, profile] = await Promise.all([
    getUserStats(user.id),
    ensureUserCode(user.id),
    getUserProfile(user.id),
  ]);

  const name = profile?.nickname || user.username;

  return (
    <div className="wrap me-wrap">

      <div className="hero">
        <div className="hero-row">
          <div className="hero-avatar">
            <ProfileEditor initialName={name} initialAvatar={profile?.avatar || ''} bare />
          </div>

          <div className="hero-info">
            <h1 className="hero-name">{name}</h1>
            <p className="hero-id">
              学习号 {code}
            </p>
          </div>
        </div>
      </div>

      <ProfileStats userId={user.id} />

      <div className="card group">
        <Link className="setting-row" href="/me/profile">
          <span>编辑资料</span>
          <span className="chev">›</span>
        </Link>
        <Link className="setting-row" href="/me/stats">
          <span>学习数据</span>
          <span className="row-tail">
            {stats.plans} 份计划
            <span className="chev">›</span>
          </span>
        </Link>
        <Link className="setting-row" href="/me/settings">
          <span>设置</span>
          <span className="chev">›</span>
        </Link>
      </div>

      <div className="card group">
        <LogoutButton username={user.username} showName={false} />
      </div>
    </div>
  );
}
