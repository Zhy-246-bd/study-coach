import Link from 'next/link';
import { shiftMonth } from '@/lib/calendar';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

const pad2 = (n) => String(n).padStart(2, '0');

export default function MonthCalendar({ year, month, cells }) {
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);

  return (
    <div className="cal">
      <div className="cal-head">
        <Link className="cal-nav" href={`/?date=${prev.year}-${pad2(prev.month)}-01`} aria-label="上个月">
          ‹
        </Link>
        <span className="cal-title">{year} 年 {month} 月</span>
        <Link className="cal-nav" href={`/?date=${next.year}-${pad2(next.month)}-01`} aria-label="下个月">
          ›
        </Link>
      </div>

      <div className="cal-week">
        {WEEK.map((w) => <span key={w}>{w}</span>)}
      </div>

      <div className="cal-grid">
        {cells.map((c) => {
          const cls = [
            'cal-cell',
            c.inMonth ? '' : 'out',
            c.isToday ? 'today' : '',
            c.isSelected ? 'sel' : '',
          ].filter(Boolean).join(' ');

          return (
            <Link key={c.date} className={cls} href={`/?date=${c.date}`}>
              <span>{c.day}</span>
              {c.total > 0 && <i className={`dot ${c.done >= c.total ? 'full' : ''}`} />}
            </Link>
          );
        })}
      </div>

      <div className="cal-foot">
        <Link className="cal-today" href="/">回到今天</Link>
      </div>
    </div>
  );
}
