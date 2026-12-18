// 今日视图：把多个计划里"今天该做的事"汇到一起。
// 只做纯函数，数据由 repo 取。

import { parseDate, WEEKDAY_CN } from './dates.js';

export function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function formatDayLabel(iso) {
  const d = parseDate(iso);
  const weekday = WEEKDAY_CN[((d.getUTCDay() + 6) % 7) + 1];
  return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日 · ${weekday}`;
}

/**
 * @param plans   [{ id, title, plan }] 今天有安排的计划
 * @param checkins { "goalId#index": status }
 * @param today   YYYY-MM-DD
 */
export function buildToday(plans, checkins, today) {
  const items = [];

  for (const p of plans) {
    const day = p.plan?.days?.find((d) => d.date === today);
    if (!day || day.disabled || !day.tasks?.length) continue;

    items.push({
      planId: p.id,
      planTitle: p.title,
      phaseName: day.phase_name,
      capacityHours: day.capacity_hours,
      usedHours: day.used_hours,
      tasks: day.tasks.map((t, index) => ({
        index,
        content: t.content,
        estimatedHours: t.estimated_hours,
        priority: t.priority,
        // 学 / 练 / 复盘；老计划没有这个字段，界面会自动不显示标签
        kind: t.kind || null,
        status: checkins[`${p.id}#${index}`] || 'none',
      })),
    });
  }

  const total = items.reduce((s, g) => s + g.tasks.length, 0);
  const done = items.reduce((s, g) => s + g.tasks.filter((t) => t.status === 'done').length, 0);

  return { groups: items, total, done };
}
