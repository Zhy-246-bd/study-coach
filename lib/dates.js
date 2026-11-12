// 日期只用 UTC 做算术，避免本地时区把日期推到前一天/后一天。

export function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new Error(`日期格式应为 YYYY-MM-DD，收到: ${s}`);
  }
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (fmtDate(date) !== s) throw new Error(`无效日期: ${s}`);
  return date;
}

export function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

export function addDays(d, n) {
  return new Date(d.getTime() + n * 86400000);
}

// ISO 星期：周一=1 ... 周日=7
export function isoWeekday(d) {
  return ((d.getUTCDay() + 6) % 7) + 1;
}

export const WEEKDAY_CN = {
  1: '周一', 2: '周二', 3: '周三', 4: '周四',
  5: '周五', 6: '周六', 7: '周日',
};
