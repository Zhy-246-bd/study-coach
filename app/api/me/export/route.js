import { getCurrentUser } from '@/lib/auth';
import { all } from '@/lib/db';
import { getSettings } from '@/lib/user-settings';
import { listMemories } from '@/lib/pet-memory';
import { buildProfileStats } from '@/lib/profile-stats';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/me/export
 *
 * 导出「我的学习记录」——给用户自己的数据副本，JSON 格式。
 * 包含：计划（含任务）、打卡、自习记录、设置、卷卷记忆摘要、统计。
 *
 * 不含：密码哈希、会话 token、别人的数据。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const [plans, checkins, sessions, settings, memories, stats] = await Promise.all([
      all('SELECT id, title, plan, created_at, archived_at FROM goals WHERE user_id = ? ORDER BY created_at', [user.id]).catch(() => []),
      all(
        `SELECT c.date, c.task_index, c.status, c.actual_hours, c.real_hours, c.note
         FROM checkins c JOIN goals g ON g.id = c.goal_id
         WHERE g.user_id = ? ORDER BY c.date`,
        [user.id],
      ).catch(() => []),
      all(
        `SELECT started_at, ended_at, net_seconds, task_id, task_date, mode
         FROM study_sessions WHERE user_id = ? ORDER BY started_at`,
        [user.id],
      ).catch(() => []),
      getSettings(user.id).catch(() => ({})),
      listMemories(user.id).catch(() => []),
      buildProfileStats(user.id).catch(() => null),
    ]);

    const cleanPlans = plans.map((p) => {
      let plan = {};
      try { plan = JSON.parse(p.plan || '{}'); } catch { /* skip */ }
      return {
        id: p.id,
        title: p.title,
        createdAt: p.created_at,
        archived: !!p.archived_at,
        days: (plan.days || []).map((d) => ({
          date: d.date,
          tasks: (d.tasks || []).map((t) => ({
            index: t.index,
            content: t.content,
            hours: t.hours,
            priority: t.priority,
          })),
        })),
      };
    });

    const out = {
      exportedAt: new Date().toISOString(),
      app: 'study-coach',
      version: 1,
      user: {
        id: user.id,
        username: user.username,
        nickname: user.nickname || null,
        phone: user.phone ? `${String(user.phone).slice(0, 3)}****${String(user.phone).slice(-4)}` : null,
      },
      settings,
      stats,
      plans: cleanPlans,
      checkins: checkins.map((c) => ({
        date: c.date,
        taskIndex: c.task_index,
        status: c.status,
        actualHours: Number(c.actual_hours) || 0,
        realHours: c.real_hours != null ? Number(c.real_hours) : null,
      })),
      sessions: sessions.map((s) => ({
        startedAt: s.started_at,
        endedAt: s.ended_at,
        netSeconds: s.net_seconds != null ? Number(s.net_seconds) : null,
        taskId: s.task_id || null,
        taskDate: s.task_date || null,
        mode: s.mode || 'normal',
      })),
      petMemories: memories.map((m) => ({
        kind: m.kind,
        text: m.text,
        weight: m.weight,
        updatedAt: m.updated_at,
      })),
    };

    const body = JSON.stringify(out, null, 2);
    const fname = `study-coach-${stats?.today || new Date().toISOString().slice(0, 10)}.json`;

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fname}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return Response.json({ error: err?.message || '导出失败' }, { status: 500 });
  }
}
