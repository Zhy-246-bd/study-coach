import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getUserProfile } from '@/lib/repo';
import { listBuddies } from '@/lib/buddies';
import { myMoments, momentsOf, MOMENT_TTL_DAYS } from '@/lib/moments';
import MomentsClient from './moments-client';

export const dynamic = 'force-dynamic';

export default async function MomentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [profile, buddies] = await Promise.all([
    getUserProfile(user.id),
    listBuddies(user.id),
  ]);

  // 一次取出自己和所有搭子的动态，避免 N+1
  const buddyIds = buddies.map((b) => b.userId);
  const [mine, map] = await Promise.all([
    myMoments(user.id),
    momentsOf(buddyIds),
  ]);

  const buddyMoments = buddies.map((b) => ({
    userId: b.userId,
    name: b.name,
    avatar: b.avatar,
    moments: map.get(b.userId) || [],
  }));

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习动态</h1>
        </div>
      </header>

      <p className="moments-lead">
        发点学习中的事，{MOMENT_TTL_DAYS} 天后自动消失，只有搭子能看到。
      </p>

      <MomentsClient
        me={{ id: user.id, avatar: profile?.avatar || '', moments: mine }}
        buddies={buddyMoments}
      />
    </div>
  );
}