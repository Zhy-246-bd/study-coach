import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getUserProfile } from '@/lib/repo';
import ProfileEditor from '../profile-editor';

export const dynamic = 'force-dynamic';

export default async function EditProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const profile = await getUserProfile(user.id);

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>编辑资料</h1>
        </div>
      </header>

      <div className="card me-card">
        <ProfileEditor
          initialName={profile?.nickname || user.username}
          initialAvatar={profile?.avatar || ''}
        />
      </div>

      <p className="pet-note" style={{ marginTop: 12 }}>
        头像点一下就能换，裁完立刻保存。
      </p>
    </div>
  );
}
