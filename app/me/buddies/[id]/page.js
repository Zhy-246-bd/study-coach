import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies } from '@/lib/buddies';
import { listBuddyMessages } from '@/lib/buddy-chat';
import { markRead } from '@/lib/buddy-inbox';
import { getUserProfile } from '@/lib/repo';
import Avatar from '@/app/components/avatar';
import BuddyChat from './buddy-chat';

export const dynamic = 'force-dynamic';

export default async function BuddyChatPage({ params }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  const [buddies, me] = await Promise.all([listBuddies(user.id), getUserProfile(user.id)]);
  const buddy = buddies.find((b) => b.userId === id);
  if (!buddy) notFound();

  const messages = await listBuddyMessages(user.id, id);
  await markRead(user.id, id);

  // 今天有动静才展开进度条；一项没做就收成一行
  const started = buddy.done > 0;

  return (
    <div className="wrap chat-wrap">
      <header className="page-head chat-head">
        <Link className="back" href="/me/buddies">← 搭子</Link>
        <div className="chat-title-row">
          <Link href={`/me/buddies/${id}/profile`} className="chat-ava-link" title="看主页">
            <Avatar name={buddy.name} src={buddy.avatar} size={34} />
          </Link>
          <Link href={`/me/buddies/${id}/profile`} className="chat-name-link">
            <h1 className="page-title">{buddy.name}</h1>
          </Link>
          {buddy.streak > 0 && (
            <span className={`buddy-streak ${buddy.streak >= 7 ? 'hot' : ''}`}>
              连续 {buddy.streak} 天
            </span>
          )}
        </div>

        {started ? (
          <div className="chat-progress">
            <span className="cp-num">{buddy.done}/{buddy.total || 0}</span>
            <span className="cp-bar">
              <i style={{ width: `${Math.max(buddy.percent, 3)}%` }} />
            </span>
            {buddy.hours > 0 && <span className="cp-hours">约 {buddy.hours}h</span>}
          </div>
        ) : (
          <p className="chat-quiet">
            {buddy.total > 0 ? `今天还没开始 · 安排 ${buddy.total} 项` : '今天没有安排'}
          </p>
        )}
      </header>

      <BuddyChat
        buddyId={id}
        meId={user.id}
        initial={messages}
        myAvatar={me?.avatar || ''}
        buddyAvatar={buddy.avatar || ''}
        buddyName={buddy.name}
        myName={me?.nickname || '我'}
      />
    </div>
  );
}