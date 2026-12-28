'use client';

import { useMemo, useState } from 'react';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const pad2 = (n) => String(n).padStart(2, '0');

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

/** 计划详情里的月历：点一天看那天的安排 */
export default function PlanCalendar({ days, marks, selected, today, onPick }) {
  const byDate = useMemo(() => {
    const map = new Map();
    for (const d of days || []) map.set(d.date, d);
    return map;
  }, [days]);

  const [cursor, setCursor] = useState(() => (selected || today || '').slice(0, 7));
  const [y, m] = cursor.split('-').map(Number);

  const first = new Date(Date.UTC(y, m - 1, 1));
  const dow = (first.getUTCDay() + 6) % 7; // 周一=0
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1, 1 - dow + i));
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  });

  return (
    <div className="cal plan-cal">
      <div className="cal-head">
        <button type="button" className="cal-nav" aria-label="上个月" onClick={() => setCursor(shiftMonth(cursor, -1))}>
          ‹
        </button>
        <span className="cal-title">{y} 年 {m} 月</span>
        <button type="button" className="cal-nav" aria-label="下个月" onClick={() => setCursor(shiftMonth(cursor, 1))}>
          ›
        </button>
      </div>

      <div className="cal-week">
        {WEEK.map((w) => <span key={w}>{w}</span>)}
      </div>

      <div className="cal-grid">
        {cells.map((iso) => {
          const inMonth = iso.slice(0, 7) === cursor;
          const day = byDate.get(iso);
          const total = day?.tasks?.length || 0;
          let done = 0;
          for (let i = 0; i < total; i += 1) {
            if (marks?.[`${iso}#${i}`] === 'done') done += 1;
          }
          const cls = [
            'cal-cell',
            inMonth ? '' : 'out',
            iso === today ? 'today' : '',
            iso === selected ? 'sel' : '',
            day ? '' : 'cal-off',
          ].filter(Boolean).join(' ');

          return (
            <button type="button" key={iso} className={cls} onClick={() => onPick(iso)}>
              <span>{Number(iso.slice(8))}</span>
              {total > 0 && <i className={`dot ${done >= total ? 'full' : ''}`} />}
            </button>
          );
        })}
      </div>

      {selected !== today && (
        <div className="cal-foot">
          <button type="button" className="cal-today" onClick={() => onPick(today)}>
            回到今天
          </button>
        </div>
      )}
    </div>
  );
}
