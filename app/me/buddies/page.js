import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming } from '@/lib/buddies';
import { conversationMeta } from '@/lib/buddy-inbox';
import { getShowTask } from '@/lib/buddy-chat';
import { ensureUserCode, getUserProfile } from '@/lib/repo';
import Avatar from '@/app/components/avatar';
import BuddyClient from './buddy-client';

export const dynamic = 'force-dynamic';

export default async function BuddiesPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [buddies, incoming, code, showTask, me] = await Promise.all([
    listBuddies(user.id),
    listIncoming(user.id),
    ensureUserCode(user.id),
    getShowTask(user.id),
    getUserProfile(user.id),
  ]);

  const meta = await conversationMeta(
    user.id,
    buddies.map((b) => b.userId),
  );

  const conversations = buddies
    .map((b) => ({ ...b, ...(meta.get(b.userId) || {}) }))
    .sort((a, b) => String(b.lastAt || '').localeCompare(String(a.lastAt || '')));

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习搭子</h1>
        </div>
      </header>

      <div className="card buddy-hero">
        <Link href="/me/profile" className="buddy-hero-ava" title="换个头像">
          <Avatar name={me?.nickname || code} src={me?.avatar || ''} size={52} />
        </Link>
        <div className="buddy-hero-main">
          <p className="buddy-hero-title">
            我的号码 <span className="buddy-hero-code">{code}</span>
          </p>
          <p className="buddy-hero-sub">
            念给同学，或者让他扫你的二维码，就能加你
          </p>
          <Link href="/me/moments" className="buddy-hero-moments">
            看看大家的日常 →
          </Link>
        </div>
      </div>

      <BuddyClient
        initial={{ conversations, incoming }}
        myCode={code}
        showTask={showTask}
      />
    </div>
  );
}
