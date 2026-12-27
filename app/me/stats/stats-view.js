'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

/**
 * 学习数据视图。
 *
 * 口径说明（页面上要写清楚，否则用户看不懂数字怎么来的）：
 *   计划时长 = 任务上标的预计时长
 *   任务实耗 = 完成后填的实际用时（没填就用估算）
 *   自由自习 = 没关联任务的专注时长
 *   总投入   = 任务实耗 + 自由自习（不会重复）
 *
 * 图表可点：点某一天看那天的明细。
 */
export default function StatsView({ stats, plans, planRows, ranges, current, today, weekCompare }) {
  const router = useRouter();
  const [picked, setPicked] = useState(null);

  const days = stats.days || [];
  const maxHours = Math.max(1, ...days.map((d) => d.totalHours));

  // 近 N 天完整序列（没有数据的日子补 0，条形图才不会跳）
  const series = useMemo(() => buildSeries(days, current.range), [days, current.range]);

  function navigate(next) {
    const q = new URLSearchParams();
    const p = next.planId !== undefined ? next.planId : current.planId;
    const r = next.range !== undefined ? next.range : current.range;
    if (p) q.set('plan', p);
    if (r) q.set('range', r);
    router.push(`/me/stats${q.toString() ? `?${q}` : ''}`);
  }

  const pickedDay = picked ? days.find((d) => d.date === picked) : null;

  return (
    <>
      {/* ---------- 筛选 ---------- */}
      <div className="filter-bar">
        <div className="filter-group">
          {ranges.map((r) => (
            <button
              type="button"
              key={r.key}
              className={`filter-chip ${current.range === r.key ? 'on' : ''}`}
              onClick={() => navigate({ range: r.key })}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {weekCompare && (
        <p className="stats-week-compare">{weekCompare}</p>
      )}

      {plans.length > 1 && (
        <div className="filter-bar">
          <div className="filter-group scroll">
            <button
              type="button"
              className={`filter-chip ${!current.planId ? 'on' : ''}`}
              onClick={() => navigate({ planId: '' })}
            >
              全部计划
            </button>
            {plans.slice(0, 12).map((p) => (
              <button
                type="button"
                key={p.id}
                className={`filter-chip ${current.planId === p.id ? 'on' : ''}`}
                onClick={() => navigate({ planId: p.id })}
              >
                {p.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ---------- 概要 ---------- */}
      <div className="card stats-card">
        <div className="stats-item">
          <b>{stats.totalHours}h</b>
          <span>总投入</span>
        </div>
        <div className="stats-item">
          <b>{stats.taskHours}h</b>
          <span>任务实耗</span>
        </div>
        <div className="stats-item">
          <b>{stats.freeHours}h</b>
          <span>自由自习</span>
        </div>
        <div className="stats-item">
          <b>{stats.doneCount}</b>
          <span>完成任务</span>
        </div>
      </div>

      <p className="stats-note">
        总投入 = 任务实耗 + 自由自习。只有标记完成的任务才算时长，改未完成任务的预计时长不影响统计。
      </p>

      {/* ---------- 学习时长趋势 ---------- */}
      <div className="card">
        <div className="section-head" style={{ marginBottom: 10 }}>
          <h2 className="section-title">学习时长趋势</h2>
          <span className="section-hint">{stats.activeDays} 天有学习</span>
        </div>

        {series.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>这段时间还没有学习记录。</p>
        ) : (
          <>
            <div className="chart-scroll">
              <div className="bar-chart" role="group" aria-label="每日学习时长">
                {series.map((d) => {
                  const h = Math.max(0, d.totalHours);
                  const heightPct = h > 0 ? Math.max(4, Math.round((h / maxHours) * 100)) : 0;
                  return (
                    <button
                      type="button"
                      className={`bar-col ${picked === d.date ? 'on' : ''}`}
                      key={d.date}
                      onClick={() => setPicked(picked === d.date ? null : d.date)}
                      title={`${d.date} · ${h}h`}
                    >
                      <span className="bar-stack">
                        <span
                          className="bar-fill task"
                          style={{ height: `${h > 0 ? Math.max(4, Math.round((d.taskHours / maxHours) * 100)) : 0}%` }}
                        />
                        <span
                          className="bar-fill free"
                          style={{ height: `${h > 0 ? Math.max(0, Math.round((d.freeHours / maxHours) * 100)) : 0}%` }}
                        />
                      </span>
                      <span className="bar-label">{d.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 点某天看明细 */}
            {pickedDay ? (
              <div className="day-detail">
                <div className="dd-head">
                  <b>{pickedDay.date}</b>
                  <button type="button" className="dd-close" onClick={() => setPicked(null)}>×</button>
                </div>
                <div className="dd-rows">
                  <span>任务实耗 <b>{pickedDay.taskHours}h</b></span>
                  <span>自由自习 <b>{pickedDay.freeHours}h</b></span>
                  <span>完成 <b>{pickedDay.done} 项</b></span>
                </div>
              </div>
            ) : (
              <p className="chart-hint">点任意柱子看那天的情况</p>
            )}
          </>
        )}
      </div>

      {/* ---------- 实际用时偏差 ---------- */}
      {planRows.length > 0 && (
        <div className="card">
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h2 className="section-title">计划执行情况</h2>
          </div>

          {planRows.map((p) => {
            // 每个计划用自己的数字，不能用全局 stats
            const taskH = p.taskHours || 0;
            const done = p.doneCount || 0;
            const pct = p.plannedHours > 0
              ? Math.min(100, Math.round((taskH / p.plannedHours) * 100))
              : 0;
            return (
              <div className="plan-exec" key={p.id}>
                <div className="pe-head">
                  <span className="pe-title">{p.title}</span>
                  <span className="pe-hours">
                    {taskH}h / 计划 {p.plannedHours}h
                  </span>
                </div>
                <div className="pe-bar">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="pe-meta">
                  <span>{p.totalTasks} 个任务</span>
                  <span>已完成 {done} 项</span>
                  {p.freeHours > 0 && <span>自由自习 {p.freeHours}h</span>}
                  {taskH > 0 && p.plannedHours > 0 && (
                    <span className={taskH > p.plannedHours ? 'over' : ''}>
                      实际 {pct}% 于计划
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {stats.totalHours === 0 && (
        <div className="card empty-card">
          <p className="empty-title">还没有学习记录</p>
          <p className="muted">完成一项任务，或者去专注一会儿，这里就有数据了。</p>
          <Link className="primary link-btn" href="/">回到今天</Link>
        </div>
      )}
    </>
  );
}

/**
 * 生成完整的日期序列（缺的日子补 0）。
 *
 * all → 只画有数据的日子（可能很长，横向滚动）
 * 固定天数 → 每天都画一根柱子
 */
function buildSeries(days, rangeKey) {
  const byDate = new Map((days || []).map((d) => [d.date, d]));

  if (rangeKey === 'all') {
    return (days || []).map((d) => ({
      ...d,
      label: d.date.slice(5).replace('-', '/'),
    }));
  }

  const n = Number(rangeKey) || 30;
  const out = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const hit = byDate.get(iso);
    out.push({
      date: iso,
      taskHours: hit?.taskHours || 0,
      freeHours: hit?.freeHours || 0,
      totalHours: hit?.totalHours || 0,
      done: hit?.done || 0,
      // 柱子太多时稀疏显示标签
      label: n > 31 ? (d.getDate() === 1 || i === 0 ? `${d.getMonth() + 1}月` : '') : String(d.getDate()),
    });
  }
  return out;
}