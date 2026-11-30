import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies } from '@/lib/buddies';
import { listBuddyMessages } from '@/lib/buddy-chat';
import { markRead } from '@/lib/buddy-inbox';
import BuddyChat from './buddy-chat';

export const dynamic = 'force-dynamic';

export default async function BuddyChatPage({ params }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  const buddies = await listBuddies(user.id);
  const buddy = buddies.find((b) => b.userId === id);
  if (!buddy) notFound();

  const messages = await listBuddyMessages(user.id, id);
  await markRead(user.id, id);

  return (
    <div className="wrap chat-wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me/buddies">← 搭子</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>{buddy.name}</h1>
        </div>
      </header>

      <div className="card buddy-stat-card">
        <div className="buddy-stat">
          <b>{buddy.percent}%</b>
          <span>今日完成</span>
        </div>
        <div className="buddy-stat">
          <b>{buddy.done}/{buddy.total}</b>
          <span>项数</span>
        </div>
        <div className="buddy-stat">
          <b>{buddy.streak}</b>
          <span>连续天数</span>
        </div>
      </div>

      <BuddyChat buddyId={id} meId={user.id} initial={messages} />
    </div>
  );
}
