import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { buddyProfile } from '@/lib/buddies';
import { momentsOf } from '@/lib/moments';
import BuddyProfileActions from './profile-actions';

export const dynamic = 'force-dynamic';

export default async function BuddyProfilePage({ params }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  if (id === user.id) redirect('/me'); // 不能看自己的"搭子主页"

  const buddy = await buddyProfile(user.id, id);
  if (!buddy) notFound();

  const momentsMap = await momentsOf([id], 20).catch(() => new Map());
  const moments = momentsMap.get(id) || [];

  return (
    <div className="wrap">
      <header className="page-head">
        <Link className="back" href="/me/buddies">← 搭子</Link>
      </header>

      <BuddyProfileActions buddy={buddy} week={buddy.week} moments={moments} />
    </div>
  );
}