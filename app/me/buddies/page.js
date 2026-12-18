import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming } from '@/lib/buddies';
import { conversationMeta } from '@/lib/buddy-inbox';
import { getShowTask } from '@/lib/buddy-chat';
import { ensureUserCode } from '@/lib/repo';
import BuddyClient from './buddy-client';

export const dynamic = 'force-dynamic';

export default async function BuddiesPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [buddies, incoming, code, showTask] = await Promise.all([
    listBuddies(user.id),
    listIncoming(user.id),
    ensureUserCode(user.id),
    getShowTask(user.id),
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
        <img className="buddy-hero-owl" src="/pet-avatar.png" alt="" />
        <div className="buddy-hero-main">
          <p className="buddy-hero-title">
            我的号码 <span className="buddy-hero-code">{code}</span>
          </p>
          <p className="buddy-hero-sub">
            念给同学，或者让他扫你的二维码，就能加你
          </p>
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
