// 「我的 → 学习数据」用的聚合统计。
//
// 全部基于真实打卡记录，不编数据：
//   - 近 30 天每天完成了多少项（看持续性、断档）
//   - 各计划完成率对比（看哪份拖后腿）
//   - 每日投入时长趋势（按任务预估时长累计，界面写"约"）
//   - 学习时段分布（一天里哪个时段最常打勾）
//
// 纯函数，输入是计划列表和打卡记录，方便单测。

import { parseDate, fmtDate, addDays } from './dates.js';

const round1 = (x) => Math.round(x * 10) / 10;

/** 连续打卡天数：今天没打勾不算断（当天还没结束） */
export function countStreak(doneDays, today) {
  const set = doneDays instanceof Set ? doneDays : new Set(doneDays);
  const shift = (iso, n) => fmtDate(addDays(parseDate(iso), n));

  let start = today;
  if (!set.has(today)) {
    // 今天还没打：从昨天往前数，不打断连续
    start = shift(today, -1);
    if (!set.has(start)) return 0;
  }

  let n = 0;
  let cur = start;
  // 上限一年，避免脏数据死循环
  while (n < 366 && set.has(cur)) {
    n += 1;
    cur = shift(cur, -1);
  }
  return n;
}

/**
 * 近 N 天每天完成了多少项。
 * @returns {Array<{date, done, hours, isToday, isFuture}>}
 */
export function dailyCompletion(checkins, today, days = 30) {
  const start = fmtDate(addDays(parseDate(today), -(days - 1)));

  const byDate = new Map();
  for (const c of checkins) {
    if (c.status !== 'done') continue;
    if (c.date < start || c.date > today) continue;
    const cur = byDate.get(c.date) || { done: 0, hours: 0 };
    cur.done += 1;
    cur.hours += Number(c.actual_hours) || 0;
    byDate.set(c.date, cur);
  }

  const out = [];
  for (let i = 0; i < days; i += 1) {
    const date = fmtDate(addDays(parseDate(start), i));
    const v = byDate.get(date) || { done: 0, hours: 0 };
    out.push({
      date,
      done: v.done,
      hours: round1(v.hours),
      isToday: date === today,
    });
  }
  return out;
}

/**
 * 各计划的完成率对比。
 * 只统计"今天之前已经到期"的任务，避免新计划被未来任务拉低。
 */
export function planComparison(plans, checkins, today) {
  const doneSet = new Set();
  for (const c of checkins) {
    if (c.status === 'done') doneSet.add(`${c.goal_id}#${c.date}#${c.task_index}`);
  }

  const out = [];
  for (const p of plans) {
    let due = 0;
    let done = 0;
    let hours = 0;

    for (const day of p.plan?.days || []) {
      if (day.date > today) continue; // 还没到期的不算
      for (let i = 0; i < (day.tasks || []).length; i += 1) {
        due += 1;
        if (doneSet.has(`${p.id}#${day.date}#${i}`)) {
          done += 1;
          hours += Number(day.tasks[i].estimated_hours) || 0;
        }
      }
    }

    if (due === 0) continue; // 还没开始的计划不参与对比

    out.push({
      id: p.id,
      title: p.title || '未命名',
      due,
      done,
      rate: Math.round((done / due) * 100),
      hours: round1(hours),
    });
  }

  return out.sort((a, b) => b.rate - a.rate);
}

/**
 * 学习时段分布：把一天分成 6 个时段，看打勾集中在哪儿。
 *
 * 只有 updated_at（最后一次点勾的时间）能反映"什么时候做的"，
 * 所以用它；没有时间戳的记录忽略。
 * 注意：updated_at 是 UTC，要按东八区换算成"本地几点"。
 */
export function timeOfDayDistribution(checkins) {
  const buckets = [
    { key: 'early', label: '清晨', range: '5–8 点', from: 5, to: 8, count: 0 },
    { key: 'morning', label: '上午', range: '8–12 点', from: 8, to: 12, count: 0 },
    { key: 'noon', label: '中午', range: '12–14 点', from: 12, to: 14, count: 0 },
    { key: 'afternoon', label: '下午', range: '14–18 点', from: 14, to: 18, count: 0 },
    { key: 'evening', label: '晚上', range: '18–22 点', from: 18, to: 22, count: 0 },
    { key: 'night', label: '深夜', range: '22–5 点', from: 22, to: 29, count: 0 },
  ];

  let total = 0;
  for (const c of checkins) {
    if (c.status !== 'done' || !c.updated_at) continue;

    const t = new Date(c.updated_at);
    if (Number.isNaN(t.getTime())) continue;

    // 服务器存 UTC，这里换算成北京时间（+8）再取小时
    const hour = (t.getUTCHours() + 8) % 24;

    const idx = buckets.findIndex((b) => {
      if (b.key === 'night') return hour >= 22 || hour < 5;
      return hour >= b.from && hour < b.to;
    });
    if (idx < 0) continue;
    buckets[idx].count += 1;
    total += 1;
  }

  return {
    total,
    buckets: buckets.map((b) => ({
      ...b,
      // 占比用百分比，界面直接显示宽度
      percent: total ? Math.round((b.count / total) * 100) : 0,
    })),
  };
}

/**
 * 一次算全。
 */
export function buildStudyStats(plans, checkins, today) {
  const doneAll = checkins.filter((c) => c.status === 'done');
  const doneDays = new Set(doneAll.map((c) => c.date));

  const daily = dailyCompletion(checkins, today, 30);
  const activeDays = daily.filter((d) => d.done > 0).length;
  const bestDay = daily.reduce((a, b) => (b.done > a.done ? b : a), daily[0] || { done: 0 });

  return {
    today,
    totalDone: doneAll.length,
    totalHours: round1(doneAll.reduce((s, c) => s + (Number(c.actual_hours) || 0), 0)),
    streak: countStreak(doneDays, today),
    activeDays30: activeDays,
    daily,
    bestDay: bestDay.done > 0 ? bestDay : null,
    plans: planComparison(plans, checkins, today),
    timeOfDay: timeOfDayDistribution(checkins),
  };
}