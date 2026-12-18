import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import {
  getUserStats,
  listPlansInRange,
  getCheckinsInRange,
} from '@/lib/repo';
import { todayISO } from '@/lib/today';
import { buildStudyStats } from '@/lib/study-stats';
import { parseDate, fmtDate, addDays } from '@/lib/dates';

export const dynamic = 'force-dynamic';

/** 近 30 天，每 5 天标一个日期，避免横轴太挤 */
const LABEL_EVERY = 5;

export default async function StatsPage({ searchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const params = await searchParams;
  // 计划太多时（比如留了一堆测试计划），可以只看某一份
  const focusId = typeof params?.plan === 'string' ? params.plan : '';

  const today = todayISO();
  const start = fmtDate(addDays(parseDate(today), -400));

  const [base, allPlans, allCheckins] = await Promise.all([
    getUserStats(user.id),
    listPlansInRange(user.id, '2000-01-01', '2099-12-31'),
    getCheckinsInRange(user.id, start, today, true),
  ]);

  const plans = focusId ? allPlans.filter((p) => p.id === focusId) : allPlans;
  const checkins = focusId
    ? allCheckins.filter((c) => c.goal_id === focusId)
    : allCheckins;

  const stats = buildStudyStats(plans, checkins, today);

  const summary = [
    { label: '计划', value: base.plans },
    { label: '完成任务', value: base.done },
    { label: '累计投入', value: `${stats.totalHours}h` },
  ];

  // 计划筛选：只在有多个计划时显示，且最多列 8 个，免得变成一长串
  const focusOptions = allPlans.slice(0, 8);

  const maxDone = Math.max(1, ...stats.daily.map((d) => d.done));
  const hasDaily = stats.daily.some((d) => d.done > 0);

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>学习数据</h1>
        </div>
      </header>

      {/* ---------- 概要 ---------- */}
      <div className="card stats-card">
        {summary.map((it) => (
          <div className="stats-item" key={it.label}>
            <b>{it.value}</b>
            <span>{it.label}</span>
          </div>
        ))}
      </div>

      {focusOptions.length > 1 && (
        <div className="stats-filter">
          <Link
            className={`filter-chip ${!focusId ? 'on' : ''}`}
            href="/me/stats"
          >
            全部
          </Link>
          {focusOptions.map((p) => (
            <Link
              className={`filter-chip ${focusId === p.id ? 'on' : ''}`}
              href={`/me/stats?plan=${p.id}`}
              key={p.id}
            >
              {p.title || '未命名'}
            </Link>
          ))}
        </div>
      )}

      {!hasDaily ? (
        <div className="card empty-hint">
          <p className="empty-title">还没有学习记录</p>
          <p className="empty-desc">
            去「今天」打个勾，这里就会出现你的学习轨迹。
          </p>
          <Link className="primary inline-btn" href="/">去看看今天要做什么 →</Link>
        </div>
      ) : (
        <>
          {/* ---------- 近 30 天完成情况 ---------- */}
          <section className="card chart-card">
            <div className="chart-head">
              <h2 className="chart-title">近 30 天</h2>
              <span className="chart-sub">
                活跃 {stats.activeDays30} 天
                {stats.streak > 0 && ` · 连续 ${stats.streak} 天`}
              </span>
            </div>

            <div className="month-strip">
              {stats.daily.map((d, i) => {
                const pct = Math.round((d.done / maxDone) * 100);
                const showLabel = i % LABEL_EVERY === 0 || d.isToday;
                return (
                  <div className={`m-col ${d.isToday ? 'today' : ''} ${d.done === 0 ? 'zero' : ''}`} key={d.date}>
                    <span className="m-bar" title={`${d.date}：${d.done} 项${d.hours ? `，约 ${d.hours} 小时` : ''}`}>
                      {d.done > 0 && <i style={{ height: `${Math.max(8, pct)}%` }} />}
                    </span>
                    <span className="m-day">
                      {showLabel ? (d.isToday ? '今天' : d.date.slice(5)) : ''}
                    </span>
                  </div>
                );
              })}
            </div>

            <p className="chart-foot">
              最高的那天完成 {maxDone} 项
              {stats.bestDay && `（${stats.bestDay.date.slice(5)}）`}
            </p>
          </section>

          {/* ---------- 各计划完成率 ---------- */}
          {!focusId && stats.plans.length > 0 && (
            <section className="card chart-card">
              <div className="chart-head">
                <h2 className="chart-title">各计划完成率</h2>
                <span className="chart-sub">点一条看它的详情</span>
              </div>

              <div className="plan-bars">
                {stats.plans.map((p) => (
                  <Link className="plan-bar" href={`/me/stats?plan=${p.id}`} key={p.id}>
                    <span className="pb-name">{p.title}</span>
                    <span className="pb-track">
                      <i
                        className={p.rate >= 70 ? 'good' : p.rate >= 40 ? 'mid' : 'low'}
                        style={{ width: `${Math.max(p.rate, 2)}%` }}
                      />
                    </span>
                    <span className="pb-val">{p.rate}%</span>
                  </Link>
                ))}
              </div>

              <p className="chart-foot">
                完成率低于 40% 的计划，可能是排得太满——可以在计划页点「调整」减负。
              </p>
            </section>
          )}

          {/* ---------- 学习时段 ---------- */}
          {stats.timeOfDay.total > 0 && (
            <section className="card chart-card">
              <div className="chart-head">
                <h2 className="chart-title">通常在什么时间学</h2>
                <span className="chart-sub">{stats.timeOfDay.total} 次打卡</span>
              </div>

              <div className="tod-bars">
                {stats.timeOfDay.buckets.map((b) => (
                  <div className={`tod-row ${b.count === 0 ? 'zero' : ''}`} key={b.key}>
                    <span className="tod-label">{b.label}</span>
                    <span className="tod-track">
                      {b.count > 0 && <i style={{ width: `${Math.max(b.percent, 3)}%` }} />}
                    </span>
                    <span className="tod-val">{b.count ? `${b.percent}%` : ''}</span>
                  </div>
                ))}
              </div>

              <p className="chart-foot">
                按打卡记录的时间统计，能看出你哪个时段效率最高。
              </p>
            </section>
          )}
        </>
      )}

      <p className="pet-note" style={{ marginTop: 12 }}>
        从注册到现在累计的数字。投入时长按任务预估计算，所以是「约」。
      </p>
    </div>
  );
}