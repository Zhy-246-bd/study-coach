import { getCurrentUser } from '@/lib/auth';
import { computePetState, getPetLine } from '@/lib/pet';
import { getUserProfile } from '@/lib/repo';
import { todayISO } from '@/lib/today';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ ok: false }, { status: 401 });

  const stats = await computePetState(user.id, todayISO());
  const { line } = await getPetLine(user.id, stats);
  const profile = await getUserProfile(user.id);

  return Response.json({
    ok: true,
    state: stats.state,
    cn: stats.info.cn,
    line,
    avatar: profile?.avatar || '',
    nickname: profile?.nickname || '',
    streak: stats.streak,
    done: stats.todayDone,
    total: stats.todayTotal,
    left: Math.max(0, stats.todayTotal - stats.todayDone),
  });
}
