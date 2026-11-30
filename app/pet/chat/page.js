import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import ChatClient from './chat-client';

export const dynamic = 'force-dynamic';

export default async function PetChatPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  return (
    <div className="wrap chat-wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/pet">← 卷卷</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>跟卷卷说</h1>
        </div>
      </header>

      <ChatClient />

    </div>
  );
}
