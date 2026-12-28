import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming } from '@/lib/buddies';
import { conversationMeta } from '@/lib/buddy-inbox';
import { ensureUserCode, getUserProfile } from '@/lib/repo';
import Avatar from '@/app/components/avatar';
import BuddyCodeCopy from './buddy-code-copy';
import BuddyClient from './buddy-client';
import StudyingNow from './studying-now';
import CoStudyBar from './costudy-bar';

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


  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <h1 className="page-title">学习搭子</h1>
        </div>
      </header>

      <div className="card buddy-hero">
        <Link href="/me/profile/me" className="buddy-hero-ava" title="我的主页">
          <Avatar name={me?.nickname || code} src={me?.avatar || ''} size={52} />
        </Link>
        <div className="buddy-hero-main">
          <p className="buddy-hero-title">
            我的号码 <span className="buddy-hero-code">{code}</span>
            <BuddyCodeCopy code={code} />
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

      <CoStudyBar
        meId={user.id}
        names={Object.fromEntries(buddies.map((b) => [b.userId, b.name]))}
      />


      <BuddyClient initial={{ conversations, incoming }} myCode={code} />
    </div>
  );
}