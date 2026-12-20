import { all, run } from './db.js';

// 多个计划共享每天的总时间。
//
// 一个人一天能学的时间是有限的，如果同时跑"高数 + 英语 + 驾照"，
// 三个计划各排 1 小时，实际就是 3 小时，用户根本做不到。
//
// 这里负责：
//   1. 算某一天所有计划加起来要花多少时间
//   2. 跟用户设定的全局每日预算比较，超了就报警
//   3. 创建新计划前先预览冲突，让用户决定

/** 默认全局每日预算（小时）。用户没设时用它。 */
export const DEFAULT_DAILY_BUDGET = 3;

/** 读用户设定的每日总预算 */
export async function getDailyBudget(userId) {
  const rows = await all(
    'SELECT daily_budget FROM user_settings WHERE user_id = ?',
    [userId],
  );
  const v = Number(rows[0]?.daily_budget);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_DAILY_BUDGET;
}

/** 设置每日总预算（0.5–16 小时） */
export async function setDailyBudget(userId, hours) {
  const n = Number(hours);
  if (!Number.isFinite(n) || n < 0.5 || n > 16) {
    throw new Error('每日总预算要在 0.5–16 小时之间');
  }
  const v = Math.round(n * 10) / 10;
  await run(
    `INSERT INTO user_settings (user_id, daily_budget, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET daily_budget = excluded.daily_budget,
                                        updated_at = excluded.updated_at`,
    [userId, v, new Date().toISOString()],
  );
  return v;
}

/**
 * 把所有计划按日期汇总。
 *
 * @param {Array} plans  [{id, title, plan}]
 * @returns {Map<string, {hours, items: [{planId, title, hours}]}>}
 */
export function aggregateByDate(plans) {
  const map = new Map();

  for (const p of plans) {
    const days = p.plan?.days || [];
    for (const d of days) {
      if (!d.tasks?.length) continue;
      const hours = Number(d.used_hours) || 0;
      if (hours <= 0) continue;

      if (!map.has(d.date)) map.set(d.date, { hours: 0, items: [] });
      const entry = map.get(d.date);
      entry.hours = Math.round((entry.hours + hours) * 10) / 10;
      entry.items.push({ planId: p.id, title: p.title, hours });
    }
  }

  return map;
}

/**
 * 找出超过全局预算的日期。
 *
 * @param {Array} plans
 * @param {number} budget  每天总预算（小时）
 * @returns {Array<{date, hours, budget, over, items}>}
 */
export function findConflicts(plans, budget = DEFAULT_DAILY_BUDGET) {
  const agg = aggregateByDate(plans);
  const out = [];

  for (const [date, entry] of agg) {
    if (entry.hours > budget + 1e-9) {
      out.push({
        date,
        hours: entry.hours,
        budget,
        over: Math.round((entry.hours - budget) * 10) / 10,
        items: entry.items,
      });
    }
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/**
 * 算出新计划在每一天还能用多少时间。
 *
 * 关键：这是**逐日**算的，不是一个平均系数。
 * 平均系数没法保证每天都够——某几天已有计划占满了，余量就是 0，
 * 那几天必须一天新任务都不排。
 *
 * @param {Array} existing 已有计划
 * @param {object} draft   新计划的 plan
 * @param {number} budget  每天总预算
 * @returns {Map<string, number>} date → 剩余可用小时
 */
export function remainingPerDay(existing, draft, budget = DEFAULT_DAILY_BUDGET) {
  const agg = aggregateByDate(existing);
  const out = new Map();

  for (const d of draft.days || []) {
    if (d.disabled) {
      out.set(d.date, 0);
      continue;
    }
    const used = agg.get(d.date)?.hours || 0;
    // 余量 = 预算 − 已有计划占用；不低于 0
    const room = Math.max(0, budget - used);
    // 也不能超过新计划自己原本的每日上限
    const own = Number(d.available_hours) || 0;
    out.set(d.date, Math.round(Math.min(room, own) * 10) / 10);
  }

  return out;
}

/**
 * 检查一份已排好的计划在给定余量下是否成立，列出被挤掉的日期。
 */
export function checkAgainstRooms(days, rooms) {
  const over = [];
  for (const d of days) {
    const room = rooms.get(d.date);
    if (room === undefined) continue;
    if (d.used_hours > room + 1e-9) {
      over.push({ date: d.date, used: d.used_hours, room });
    }
  }
  return over;
}

/**
 * 创建新计划前的冲突预览。
 *
 * 只做预览，**不改动任何已有计划**。
 *
 * @param {Array} existing  已有计划
 * @param {object} draft    新计划的 plan 对象
 * @param {number} budget
 */
export function previewNewPlan(existing, draft, budget = DEFAULT_DAILY_BUDGET) {
  const draftEntry = { id: '__new__', title: draft.goal?.title || '新计划', plan: draft };
  const combined = [...existing, draftEntry];

  const agg = aggregateByDate(combined);
  const conflicts = [];

  for (const [date, entry] of agg) {
    if (entry.hours <= budget + 1e-9) continue;

    const newPart = entry.items.find((i) => i.planId === '__new__');
    // 只报"新计划参与其中"的日子，避免把旧计划之间的既有冲突算到新计划头上
    if (!newPart) continue;

    const others = entry.items.filter((i) => i.planId !== '__new__');
    conflicts.push({
      date,
      totalHours: entry.hours,
      budget,
      over: Math.round((entry.hours - budget) * 10) / 10,
      newPlanHours: newPart.hours,
      existingHours: Math.round(others.reduce((s, i) => s + i.hours, 0) * 10) / 10,
      existingPlans: others.map((i) => ({ title: i.title, hours: i.hours })),
      // 如果把这天的已有计划都算上，新计划最多还能排多少
      roomForNew: Math.round(Math.max(0, budget - others.reduce((s, i) => s + i.hours, 0)) * 10) / 10,
    });
  }

  conflicts.sort((a, b) => a.date.localeCompare(b.date));

  /* 建议：新计划的每日时长按剩余余量压缩 */
  const suggestion = conflicts.length > 0 ? buildSuggestion(conflicts, draft) : null;

  return {
    ok: conflicts.length === 0,
    budget,
    conflicts,
    suggestion,
    summary:
      conflicts.length === 0
        ? null
        : `有 ${conflicts.length} 天会超过你设定的每天 ${budget} 小时，最多的一天超了 ${Math.max(...conflicts.map((c) => c.over))} 小时。`,
  };
}

/**
 * 给出一个可执行的建议：把新计划每天的时间压到剩余余量。
 */
function buildSuggestion(conflicts, draft) {
  const rooms = conflicts.map((c) => c.roomForNew);
  const avgRoom = rooms.reduce((a, b) => a + b, 0) / rooms.length;

  // 新计划原来的平均每日时长
  const days = (draft.days || []).filter((d) => d.tasks?.length);
  const avgNew = days.length > 0
    ? days.reduce((s, d) => s + d.used_hours, 0) / days.length
    : 0;

  if (avgNew <= 0) return null;

  const factor = Math.min(1, avgRoom / avgNew);

  return {
    avgRoomHours: Math.round(avgRoom * 10) / 10,
    currentAvgHours: Math.round(avgNew * 10) / 10,
    factor: Math.round(factor * 100) / 100,
    text:
      factor >= 0.95
        ? '冲突不严重，可以照常安排。'
        : `如果把新计划每天压到约 ${Math.round(avgRoom * 10) / 10} 小时，就不会和已有计划撞车。`,
  };
}