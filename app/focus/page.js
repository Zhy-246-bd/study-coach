import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { listPlansInRange, getCheckinsInRange, getPlan } from '@/lib/repo';
import { currentSession, todayStudyMinutes } from '@/lib/study-session';
import { todayISO, buildToday } from '@/lib/today';
import FocusClient from './focus-client';

export const dynamic = 'force-dynamic';

export default async function FocusPage({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const sp = await searchParams;
  const today = todayISO();

  const [session, minutes, dayPlans, checkins] = await Promise.all([
    currentSession(user.id),
    todayStudyMinutes(user.id),
    listPlansInRange(user.id, today, today),
    getCheckinsInRange(user.id, today, today),
  ]);

  const map = {};
  for (const c of checkins) {
    if (c.date === today) map[`${c.goal_id}#${c.task_index}`] = c.status;
  }
  const view = buildToday(dayPlans, map, today);
  const all = view.groups.flatMap((g) => g.tasks);
  const remaining = all.filter((t) => t.status !== 'done').length;

  /* ---------- 任务模式：URL 带了 planId + index ---------- */
  //
  // 从首页「开始下一项」进来时会带这两个参数，专注页就显示
  // "正在做哪一项"，结束后可以直接跳回计划。
  let task = null;
  const planId = typeof sp?.planId === 'string' ? sp.planId : null;
  const index = Number.isInteger(Number(sp?.index)) ? Number(sp.index) : null;

  if (planId && index !== null) {
    try {
      const record = await getPlan(user.id, planId);
      if (record) {
        const day = (record.plan?.days || []).find((d) => d.date === today);
        const t = (day?.tasks || [])[index];
        if (t) {
          const group = view.groups.find((g) => g.planId === planId);
          task = {
            id: planId,
            index,
            // 任务属于计划里的哪一天。跨天计时时结算要用它，
            // 不能用"今天是几号"
            date: today,
            content: t.content,
            estimatedHours: Number(t.estimated_hours) || 0,
            planTitle: group?.planTitle || record.plan?.goal?.title || '计划',
          };
        }
      }
    } catch {
      // 拿不到就当普通自由自习
    }
  }

  return (
    <FocusClient
      initialSession={session}
      todayMinutes={minutes}
      remaining={remaining}
      task={task}
    />
  );
}