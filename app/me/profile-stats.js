import { buildProfileStats } from '@/lib/profile-stats';
import ProfileStatsCal from './profile-stats-cal';

/**
 * 个人中心统计（Web 端）：累计学习、任务完成、连续学习、学习日历。
 * 数据来自 lib/profile-stats（和 /api/me/stats 同一份）。
 */
export default async function ProfileStats({ userId }) {
  let s;
  try {
    s = await buildProfileStats(userId);
  } catch {
    return null;
  }
  if (!s) return null;

  const hours = s.learning?.hours ?? 0;
  const minutes = s.learning?.minutes ?? 0;
  const done = s.tasks?.done ?? 0;
  const total = s.tasks?.total ?? 0;
  const streak = s.streak ?? 0;
  const activeDays = s.learning?.activeDays ?? 0;
  const weeks = s.weeks || [];

  return (
    <div className="card profile-stats-card" style={{ marginTop: 12 }}>
      <div className="ps-grid">
        <div className="ps-cell">
          <span className="ps-label">累计学习</span>
          <b>{hours >= 1 ? hours.toFixed(1) : minutes} {hours >= 1 ? '小时' : '分钟'}</b>
        </div>
        <div className="ps-cell">
          <span className="ps-label">完成任务</span>
          <b>{done}/{total}</b>
        </div>
        <div className="ps-cell">
          <span className="ps-label">连续学习</span>
          <b>{streak} 天</b>
        </div>
        <div className="ps-cell">
          <span className="ps-label">有学习</span>
          <b>{activeDays} 天</b>
        </div>
      </div>

      {weeks.length > 0 && (
        <>
          <p className="setting-label" style={{ marginTop: 14 }}>最近 8 周</p>
          <ProfileStatsCal weeks={weeks} />
        </>
      )}
    </div>
  );
}
