// 搭子的学习状态：今天做了多少、投入多久、最近 7 天趋势。
//
// 隐私原则：
//   - 只暴露"数量"和"时长"，不暴露计划名、不暴露历史记录
//   - "刚完成的任务"默认关闭，用户自己在设置里开
//   - 一次查出所有搭子的状态，避免 N+1 查询

import { all } from './db.js';
import { normalizePlanTasks } from './repo.js';
import { todayISO } from './today.js';
import { parseDate, fmtDate, addDays } from './dates.js';

/**
 * 批量取多个用户的今日状态 + 最近 7 天。
 *
 * @param {string[]} userIds 要查的用户
 * @returns {Map<string, BuddyStatus>}
 */
export async function buddyStatuses(userIds) {
  const out = new Map();
  if (!userIds.length) return out;

  const today = todayISO();
  const weekStart = fmtDate(addDays(parseDate(today), -6));
  const placeholders = userIds.map(() => '?').join(',');

  // 今天该做多少：从各人的计划里数（只算今天有安排的）
  const planRows = await all(
    `SELECT g.user_id, g.plan
     FROM goals g WHERE g.user_id IN (${placeholders})`,
    userIds,
  );

  // 今天的任务总数（按用户）
  const todayTotal = new Map();
  const lastTaskByUser = new Map();
  for (const row of planRows) {
    let plan;
    try {
      plan = normalizePlanTasks(JSON.parse(row.plan));
    } catch {
      continue;
    }
    for (const day of plan?.days || []) {
      if (day.date !== today) continue;
      const n = (day.tasks || []).length;
      todayTotal.set(row.user_id, (todayTotal.get(row.user_id) || 0) + n);
    }
  }

  // 近 7 天 + 今天的打卡
  const checkins = await all(
    `SELECT c.goal_id, g.user_id, c.date, c.task_index, c.status, c.actual_hours, c.real_hours, c.updated_at
     FROM checkins c JOIN goals g ON g.id = c.goal_id
     WHERE g.user_id IN (${placeholders}) AND c.date >= ? AND c.date <= ?`,
    [...userIds, weekStart, today],
  );

  // 按用户聚合
  for (const uid of userIds) {
    out.set(uid, {
      todayDone: 0,
      todayTotal: todayTotal.get(uid) || 0,
      todayHours: 0,
      week: [],
      lastAt: '',
      lastTask: '',
      streak: 0,
      totalDone: 0,
    });
  }

  const perUserDate = new Map(); // `${uid}#${date}` -> {done, hours}
  const doneDaysByUser = new Map(); // uid -> Set(date)

  for (const c of checkins) {
    const st = out.get(c.user_id);
    if (!st) continue;

    if (c.status === 'done') {
      st.totalDone += 1;

      const key = `${c.user_id}#${c.date}`;
      const cur = perUserDate.get(key) || { done: 0, hours: 0 };
      cur.done += 1;
      // 优先用真实用时；没有就用预估
      cur.hours += Number(c.real_hours) || Number(c.actual_hours) || 0;
      perUserDate.set(key, cur);

      if (c.date === today) {
        st.todayDone += 1;
        st.todayHours += Number(c.real_hours) || Number(c.actual_hours) || 0;
      }

      if (!doneDaysByUser.has(c.user_id)) doneDaysByUser.set(c.user_id, new Set());
      doneDaysByUser.get(c.user_id).add(c.date);

      // 最近一次打卡的时间（用来判断是否活跃，以及取"刚完成"）
      if (c.updated_at && c.updated_at > st.lastAt) {
        st.lastAt = c.updated_at;
        st.lastIndex = c.task_index;
        st.lastGoal = c.goal_id;
        st.lastDate = c.date;
      }
    }
  }

  // 拼最近 7 天 + 连续天数
  for (const uid of userIds) {
    const st = out.get(uid);
    st.todayHours = Math.round(st.todayHours * 10) / 10;

    for (let i = 6; i >= 0; i -= 1) {
      const date = fmtDate(addDays(parseDate(today), -i));
      const v = perUserDate.get(`${uid}#${date}`) || { done: 0, hours: 0 };
      st.week.push({ date, done: v.done });
    }

    st.streak = countStreak(doneDaysByUser.get(uid) || new Set(), today);
  }

  // 「刚完成的任务」：只有本人开了开关才填
  const optIns = await all(
    `SELECT user_id FROM user_settings WHERE show_task = 1 AND user_id IN (${placeholders})`,
    userIds,
  );
  const canShow = new Set(optIns.map((r) => r.user_id));

  // 隐私：show_status / show_hours（默认都开）。存在 kv 里。
  const kvRows = await all(
    `SELECT user_id, kv FROM user_settings WHERE user_id IN (${placeholders})`,
    userIds,
  ).catch(() => []);
  const kvByUser = new Map();
  for (const r of kvRows) {
    try {
      kvByUser.set(r.user_id, JSON.parse(r.kv || '{}'));
    } catch {
      kvByUser.set(r.user_id, {});
    }
  }

  for (const uid of userIds) {
    const st = out.get(uid);
    if (!st) continue;
    const kv = kvByUser.get(uid) || {};

    // 1) 能不能看到我的任务名
    if (!canShow.has(uid)) {
      st.lastTask = '';
    } else {
      st.lastTask = await taskContentAt(st.lastGoal, st.lastDate, st.lastIndex);
    }

    // 2) 能不能看到我的学习状态（今日进度 / 是否在学）
    if (kv.show_status === false) {
      st.todayDone = 0;
      st.todayTotal = 0;
      st.todayHours = 0;
      st.week = [];
      st.streak = 0;
      st.lastTask = '';
      st.statusHidden = true;
    } else {
      st.statusHidden = false;
    }

    // 3) 能不能看到我的时长（关了就只留完成数）
    if (kv.show_hours === false) {
      st.todayHours = 0;
      st.hoursHidden = true;
    } else {
      st.hoursHidden = false;
    }
  }

  return out;
}

async function taskContentAt(goalId, date, index) {
  if (!goalId || !date || index === undefined) return '';
  const rows = await all('SELECT plan FROM goals WHERE id = ?', [goalId]);
  if (!rows.length) return '';
  try {
    const plan = JSON.parse(rows[0].plan);
    const day = (plan?.days || []).find((d) => d.date === date);
    return day?.tasks?.[index]?.content || '';
  } catch {
    return '';
  }
}

/** 连续打卡天数：今天没打勾不算断 */
export function countStreak(doneDays, today) {
  const set = doneDays instanceof Set ? doneDays : new Set(doneDays);
  const shift = (iso, n) => fmtDate(addDays(parseDate(iso), n));

  let start = today;
  if (!set.has(today)) {
    start = shift(today, -1);
    if (!set.has(start)) return 0;
  }

  let n = 0;
  let cur = start;
  while (n < 366 && set.has(cur)) {
    n += 1;
    cur = shift(cur, -1);
  }
  return n;
}