import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { getUserStats } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const stats = await getUserStats(user.id);

  const items = [
    { label: '计划', value: stats.plans },
    { label: '完成任务', value: stats.done },
    { label: '打卡记录', value: stats.checkins },
  ];

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习数据</h1>
        </div>
      </header>

      <div className="card stats-card">
        {items.map((it) => (
          <div className="stats-item" key={it.label}>
            <b>{it.value}</b>
            <span>{it.label}</span>
          </div>
        ))}
      </div>

      <p className="pet-note" style={{ marginTop: 12 }}>
        从注册到现在累计的数字。
      </p>
    </div>
  );
}
