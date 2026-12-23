import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming } from '@/lib/buddies';
import { conversationMeta } from '@/lib/buddy-inbox';
import { ensureUserCode, getUserProfile } from '@/lib/repo';
import { myMoments, momentsOf } from '@/lib/moments';
import Avatar from '@/app/components/avatar';
import MomentsClient from '../moments/moments-client';
import BuddyClient from './buddy-client';
import StudyingNow from './studying-now';

export const dynamic = 'force-dynamic';

export default async function BuddiesPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [buddies, incoming, code, me] = await Promise.all([
    listBuddies(user.id),
    listIncoming(user.id),
    ensureUserCode(user.id),
    getUserProfile(user.id),
  ]);

  const meta = await conversationMeta(
    user.id,
    buddies.map((b) => b.userId),
  );

  const conversations = buddies
    .map((b) => ({ ...b, ...(meta.get(b.userId) || {}) }))
    .sort((a, b) => {
      // 正在学习的优先展示，其次有未读的，再按最近消息
      const sa = a.studying ? 1 : 0;
      const sb = b.studying ? 1 : 0;
      if (sa !== sb) return sb - sa;
      const ua = a.unread || 0;
      const ub = b.unread || 0;
      if (ub !== ua) return ub - ua;
      return String(b.lastAt || '').localeCompare(String(a.lastAt || ''));
    });

  // 动态放在搭子页里，不和"我的"分成两个入口
  const [mine, momentMap] = await Promise.all([
    myMoments(user.id),
    momentsOf(buddies.map((b) => b.userId)),
  ]);

  const buddyMoments = buddies.map((b) => ({
    userId: b.userId,
    name: b.name,
    avatar: b.avatar,
    moments: momentMap.get(b.userId) || [],
  }));

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习搭子</h1>
        </div>
      </header>

      <div className="card buddy-hero">
        <Link href="/me/profile/me" className="buddy-hero-ava" title="我的主页">
          <Avatar name={me?.nickname || code} src={me?.avatar || ''} size={52} />
        </Link>
        <div className="buddy-hero-main">
          <p className="buddy-hero-title">
            我的号码 <span className="buddy-hero-code">{code}</span>
          </p>

        </div>
      </div>

      <StudyingNow
        initial={buddies
          .filter((b) => b.studying)
          .map((b) => ({
            userId: b.userId,
            name: b.name,
            avatar: b.avatar,
            minutes: b.studying.minutes,
          }))}
      />

      <div className="card moments-card">

        <MomentsClient
          me={{ id: user.id, avatar: me?.avatar || '', moments: mine }}
          buddies={buddyMoments}
        />
      </div>

      <BuddyClient initial={{ conversations, incoming }} myCode={code} />
    </div>
  );
}