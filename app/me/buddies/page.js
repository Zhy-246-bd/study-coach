import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listBuddies, listIncoming } from '@/lib/buddies';
import { conversationMeta } from '@/lib/buddy-inbox';
import { ensureUserCode } from '@/lib/repo';
import BuddyClient from './buddy-client';

export const dynamic = 'force-dynamic';

export default async function BuddiesPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [buddies, incoming, code] = await Promise.all([
    listBuddies(user.id),
    listIncoming(user.id),
    ensureUserCode(user.id),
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

      <BuddyClient
        initial={{ conversations, incoming }}
        myCode={code}
      />
    </div>
  );
}
