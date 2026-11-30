// 月历网格：按周一起始，只保留实际需要的行数。

import { parseDate, fmtDate, addDays } from './dates.js';

export function monthRange(year, month) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    start: `${year}-${String(month).padStart(2, '0')}-01`,
    end: `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

export function shiftMonth(year, month, delta) {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/**
 * @param marks  { "2026-11-16": { total, done } }
 */
export function buildMonthGrid(year, month, { selected, today, marks }) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // 周一 = 0
  const { daysInMonth } = monthRange(year, month);

  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const gridStart = addDays(first, -offset);

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const d = addDays(gridStart, i);
    const iso = fmtDate(d);
    const m = d.getUTCMonth() + 1;
    const y = d.getUTCFullYear();
    const mark = marks[iso];

    cells.push({
      date: iso,
      day: d.getUTCDate(),
      inMonth: m === month && y === year,
      total: mark?.total ?? 0,
      done: mark?.done ?? 0,
      isToday: iso === today,
      isSelected: iso === selected,
    });
  }

  return cells;
}
