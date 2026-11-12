import { randomUUID } from 'node:crypto';
import { all, run } from './db.js';

// libSQL 返回的行是普通对象，但统一展开一次，避免将来换驱动时出问题
const plain = (row) => ({ ...row });

/* ---------------- 计划 ---------------- */

export async function savePlan(input, plan) {
  const id = randomUUID();

  await run(
    `INSERT INTO goals (id, title, goal_type, start_date, total_days, input, plan, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      plan.goal.title,
      plan.goal.goal_type,
      plan.goal.start_date,
      plan.goal.total_days,
      JSON.stringify(input),
      JSON.stringify(plan),
      new Date().toISOString(),
    ],
  );

  return id;
}

export async function listPlans(limit = 20) {
  const rows = await all(
    `SELECT id, title, goal_type, start_date, total_days, created_at
     FROM goals ORDER BY created_at DESC LIMIT ?`,
    [limit],
  );
  return rows.map(plain);
}

export async function getPlan(id) {
  const rows = await all('SELECT * FROM goals WHERE id = ?', [id]);
  if (rows.length === 0) return null;

  const row = rows[0];
  return { id: row.id, plan: JSON.parse(row.plan), created_at: row.created_at };
}

/* ---------------- 打卡 ---------------- */

export async function getCheckins(goalId) {
  const rows = await all(
    'SELECT date, task_index, status, actual_hours FROM checkins WHERE goal_id = ? ORDER BY date',
    [goalId],
  );
  return rows.map(plain);
}

export async function upsertCheckin(goalId, { date, taskIndex, status, actualHours }) {
  await run(
    `INSERT INTO checkins (goal_id, date, task_index, status, actual_hours, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(goal_id, date, task_index)
     DO UPDATE SET status = excluded.status,
                   actual_hours = excluded.actual_hours,
                   updated_at = excluded.updated_at`,
    [goalId, date, taskIndex, status, actualHours ?? null, new Date().toISOString()],
  );

  return getCheckins(goalId);
}

export async function deleteCheckin(goalId, date, taskIndex) {
  await run('DELETE FROM checkins WHERE goal_id = ? AND date = ? AND task_index = ?', [
    goalId,
    date,
    taskIndex,
  ]);
  return getCheckins(goalId);
}

/* ---------------- 周报 ---------------- */

export async function saveReport(goalId, weekIndex, stats, report) {
  await run(
    `INSERT INTO reports (goal_id, week_index, stats, report, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(goal_id, week_index)
     DO UPDATE SET stats = excluded.stats,
                   report = excluded.report,
                   created_at = excluded.created_at`,
    [goalId, weekIndex, JSON.stringify(stats), JSON.stringify(report), new Date().toISOString()],
  );
}

export async function getReports(goalId) {
  const rows = await all(
    'SELECT week_index, stats, report, created_at FROM reports WHERE goal_id = ? ORDER BY week_index',
    [goalId],
  );

  return rows.map((row) => ({
    week_index: row.week_index,
    stats: JSON.parse(row.stats),
    report: JSON.parse(row.report),
    created_at: row.created_at,
  }));
}

/* ---------------- 重排 ---------------- */

export async function updatePlan(id, plan) {
  await run('UPDATE goals SET plan = ? WHERE id = ?', [JSON.stringify(plan), id]);
}

// 重排之后，未来那些任务的顺序变了，旧的打卡记录会对不上，必须清掉
export async function deleteCheckinsFrom(goalId, date) {
  await run('DELETE FROM checkins WHERE goal_id = ? AND date >= ?', [goalId, date]);
}
