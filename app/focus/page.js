import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange, getCheckinsInRange } from '@/lib/repo';
import { currentSession, todayStudyMinutes } from '@/lib/study-session';
import { todayISO, buildToday } from '@/lib/today';
import FocusClient from './focus-client';

export const dynamic = 'force-dynamic';

export default async function FocusPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const today = todayISO();

  const [session, minutes, dayPlans, checkins] = await Promise.all([
    currentSession(user.id),
    todayStudyMinutes(user.id),
    listPlansInRange(user.id, today, today),
    getCheckinsInRange(user.id, today, today),
  ]);

  // 今天还剩几项没做——专注页上不列任务，只报个数
  const map = {};
  for (const c of checkins) {
    if (c.date === today) map[`${c.goal_id}#${c.task_index}`] = c.status;
  }
  const view = buildToday(dayPlans, map, today);
  const all = view.groups.flatMap((g) => g.tasks);
  const remaining = all.filter((t) => t.status !== 'done').length;

  return (
    <FocusClient
      initialSession={session}
      todayMinutes={minutes}
      remaining={remaining}
    />
  );
}