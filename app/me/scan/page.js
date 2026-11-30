import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import ScanClient from './scan-client';

export const dynamic = 'force-dynamic';

export default async function ScanPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return <ScanClient />;
}
