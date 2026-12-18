// 「今天做得怎么样」的计算层。
//
// 数据全部来自现有 checkins 表，不新建表：
//   actual_hours  这一项估计要多久（前端传的是任务估计时长，不是真实耗时）
//   updated_at    最后一次点这个任务的时间
//
// 注意两点：
//   1. actual_hours 是估计值，界面上一律写"约"，不要当成精确值
//   2. 现有的 getCheckinsInRange 没有 select 这两列，所以这里单独查

import { all } from './db.js';
import { parseDate, fmtDate, addDays } from './dates.js';

const r1 = (x) => Math.round(x * 10) / 10;

/**
 * 把 checkins 的行聚合成"这一天做了多少"。
 * @param {Array} rows  [{ date, status, actual_hours, updated_at }]
 */
function summarize(rows) {
  const done = rows.filter((r) => r.status === 'done');
  const minutes = done.reduce((s, r) => s + (Number(r.actual_hours) || 0) * 60, 0);
  const times = done
    .map((r) => r.updated_at)
    .filter((t) => typeof t === 'string' && t)
    .sort();

  return {
    done: done.length,
    minutes: Math.round(minutes),
    firstAt: times[0] || null,
    lastAt: times[times.length - 1] || null,
  };
}

/**
 * 一次查出今天 / 昨天 / 上周同一天三天的情况。
 *
 * @returns {Promise<{
 *   today: {done, minutes, total, firstAt, lastAt},
 *   yesterday: {done, minutes},
 *   sameWeekday: {done, minutes},
 * }>}
 */
export async function getProgress(userId, today, todayTotal = 0) {
  const yesterday = fmtDate(addDays(parseDate(today), -1));
  const sameWeekday = fmtDate(addDays(parseDate(today), -7));

  let rows = [];
  try {
    rows = await all(
      `SELECT c.date, c.status, c.actual_hours, c.updated_at
       FROM checkins c JOIN goals g ON g.id = c.goal_id
       WHERE g.user_id = ? AND c.date IN (?, ?, ?)`,
      [userId, today, yesterday, sameWeekday],
    );
  } catch {
    // 表结构异常时不要让整个页面挂掉
    rows = [];
  }

  const pick = (date) => summarize(rows.filter((r) => r.date === date));

  const t = pick(today);
  const y = pick(yesterday);
  const w = pick(sameWeekday);

  return {
    today: {
      done: t.done,
      minutes: t.minutes,
      total: todayTotal,
      firstAt: t.firstAt,
      lastAt: t.lastAt,
    },
    yesterday: { done: y.done, minutes: y.minutes },
    sameWeekday: { done: w.done, minutes: w.minutes },
  };
}

/**
 * 连续打卡天数。
 *
 * 规则和 lib/pet.js 的 streakFrom 保持一致：
 * 今天有打卡就从今天往前数，今天还没打卡就从昨天往前数
 * —— 也就是说「今天还没打卡」不算断。
 *
 * @param {Set<string>} doneDays 有完成记录的日期集合
 */
export function countStreak(doneDays, today) {
  const shift = (iso, n) => fmtDate(addDays(parseDate(iso), n));
  let day = doneDays.has(today) ? today : shift(today, -1);
  let n = 0;
  while (doneDays.has(day) && n < 400) {
    n += 1;
    day = shift(day, -1);
  }
  return n;
}

/**
 * 对比昨天，给一句人话。
 * 没有任何数据时返回 null，界面就不显示这一行。
 */
export function compareText(progress) {
  const { today, yesterday } = progress;

  // 昨天压根没动过：不拿"0"去比，容易变成空泛的夸奖
  if (yesterday.done === 0 && yesterday.minutes === 0) {
    return today.done > 0 ? '昨天没动，今天开始了' : null;
  }
  if (today.done === 0) return null;

  const dDone = today.done - yesterday.done;
  const dMin = today.minutes - yesterday.minutes;

  if (dDone > 0) {
    return dMin > 0
      ? `比昨天多做了 ${dDone} 项 · 多约 ${dMin} 分钟`
      : `比昨天多做了 ${dDone} 项`;
  }
  if (dDone < 0) return `比昨天少做了 ${-dDone} 项`;
  if (Math.abs(dMin) >= 10) {
    return dMin > 0 ? `项数和昨天一样，多约 ${dMin} 分钟` : `项数和昨天一样，少约 ${-dMin} 分钟`;
  }
  return '和昨天差不多';
}

/** 对比上周同一天，给一句人话；没数据返回 null */
export function weekCompareText(progress) {
  const { today, sameWeekday } = progress;
  if (sameWeekday.done === 0 && today.done === 0) return null;
  if (sameWeekday.done === 0) return null;

  const d = today.done - sameWeekday.done;
  if (d > 0) return `上周这时候 ${sameWeekday.done} 项，这次 ${today.done} 项`;
  if (d < 0) return `上周这时候做了 ${sameWeekday.done} 项，这次 ${today.done} 项`;
  return `和上周这时候一样，都是 ${today.done} 项`;
}

/** 把分钟数说成人话：45 → "约 45 分钟"，90 → "约 1.5 小时" */
export function minutesText(minutes) {
  if (!minutes || minutes <= 0) return '0 分钟';
  if (minutes < 60) return `约 ${minutes} 分钟`;
  return `约 ${r1(minutes / 60)} 小时`;
}