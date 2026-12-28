'use client';

import { useState } from 'react';

function cellColor(min) {
  if (min <= 0) return 'rgba(60,60,67,0.12)';
  if (min < 15) return 'rgba(90,143,110,0.25)';
  if (min < 60) return 'rgba(90,143,110,0.45)';
  if (min < 120) return 'rgba(90,143,110,0.7)';
  return '#5a8f6e';
}

function prettyDate(iso) {
  const [, m, d] = iso.split('-');
  return `${Number(m)} 月 ${Number(d)} 日`;
}

function weekdayCn(iso) {
  // 用 UTC 避免时区把日期挪一天
  const [y, m, d] = iso.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=周日
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][w] || '';
}

/**
 * 最近 8 周学习日历（热力图 + 点格子看当天时长）。
 * 列 = 一周（周日在上），顶部标月份，左侧标星期。
 */
export default function ProfileStatsCal({ weeks }) {
  const [picked, setPicked] = useState(null);

  const cols = [];
  for (let i = 0; i < weeks.length; i += 7) cols.push(weeks.slice(i, i + 7));

  const monthLabels = cols.map((col, ci) => {
    const first = col[0]?.date || '';
    const prev = cols[ci - 1]?.[0]?.date || '';
    if (!first) return '';
    if (ci === 0 || first.slice(0, 7) !== prev.slice(0, 7)) {
      return `${Number(first.slice(5, 7))}月`;
    }
    return '';
  });

  return (
    <>
      <div className="ps-months" aria-hidden>
        <span className="ps-wd-spacer" />
        {cols.map((_, ci) => (
          <span className="ps-month" key={ci}>{monthLabels[ci]}</span>
        ))}
      </div>
      <div className="ps-cal">
        <div className="ps-wds" aria-hidden>
          {['日', '一', '二', '三', '四', '五', '六'].map((w) => (
            <span className="ps-wd" key={w}>{w}</span>
          ))}
        </div>
        {cols.map((col, ci) => (
          <div className="ps-col" key={ci}>
            {col.map((d) => (
              <button
                type="button"
                key={d.date}
                className={`ps-day${picked?.date === d.date ? ' on' : ''}`}
                style={{ background: cellColor(d.minutes) }}
                title={`${d.date} · ${d.minutes} 分钟`}
                aria-label={`${prettyDate(d.date)} ${weekdayCn(d.date)} ${d.minutes} 分钟`}
                onClick={() => setPicked(d)}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="ps-picked">
        {picked
          ? `${prettyDate(picked.date)} ${weekdayCn(picked.date)} · ${
              picked.minutes <= 0 ? '没有学习' : `学了 ${picked.minutes} 分钟`
            }`
          : '点一下格子，看当天学了多久'}
      </p>
    </>
  );
}
