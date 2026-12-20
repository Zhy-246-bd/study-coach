'use client';

import { useState } from 'react';

/**
 * 排程说明卡片：让用户看明白这份计划到底能不能执行。
 *
 * 展示四件事：
 *   1. 这份计划从哪来（大纲 / AI / 规则兜底）
 *   2. 知识点覆盖到哪一步（学了 / 练了 / 复盘了 / 没排）
 *   3. 没排进去的具体是哪些，能展开看
 *   4. 每天的时间预算和实际排了多少
 */
export default function ScheduleInfo({ plan, conflict }) {
  const [openMissing, setOpenMissing] = useState(false);
  const [openPhases, setOpenPhases] = useState(false);

  const stats = plan.stats || {};
  const cov = stats.coverage || {};

  const sourceLabel = plan.points_source || '未知来源';
  const aiOk = plan.ai_used;

  // 知识点总数：优先用清单长度
  const totalPoints = plan.points?.length || cov.total || 0;

  const missing = cov.missing || [];
  const noPractice = cov.noPractice || [];
  const noReview = cov.noReview || [];

  return (
    <div className="card sched-card">
      <div className="sched-head">
        <span className="sched-title">这份计划怎么排的</span>
        <span className={`sched-src ${aiOk ? 'ai' : 'rule'}`}>{sourceLabel}</span>
      </div>

      {/* 覆盖率：学习 / 练习 / 复盘 三段 */}
      {totalPoints > 0 && (
        <>
          <div className="sched-bars">
            <Bar label="学了" value={cov.learned || 0} total={totalPoints} tone="learn" />
            <Bar label="练了" value={cov.practiced || 0} total={totalPoints} tone="practice" />
            <Bar label="复盘了" value={cov.reviewed || 0} total={totalPoints} tone="review" />
          </div>
          <p className="sched-sum">
            共 {totalPoints} 个知识点，
            {missing.length === 0 ? (
              <b>全部排进了计划</b>
            ) : (
              <>
                <b className="warn-num">{missing.length} 个没排上</b>
              </>
            )}
          </p>
        </>
      )}

      {/* 没排上的清单，可展开 */}
      {missing.length > 0 && (
        <div className="sched-missing">
          <button type="button" className="sched-toggle" onClick={() => setOpenMissing((v) => !v)}>
            {openMissing ? '收起' : '看看是哪些'}（{missing.length}）
          </button>
          {openMissing && (
            <ul className="sched-list">
              {missing.map((m) => (
                <li key={m.id}>
                  {m.num ? `${m.num} ` : ''}
                  {m.title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 有学没练的点 */}
      {noPractice.length > 0 && (
        <p className="sched-note">
          {noPractice.length} 个知识点只安排了学习、没排练习：
          {noPractice.slice(0, 4).map((p) => p.title).join('、')}
          {noPractice.length > 4 ? ' 等' : ''}
        </p>
      )}

      {/* 时间预算 */}
      <div className="sched-budget">
        <span>
          每天可用 工作日 {plan.goal.workday_hours}h / 周末 {plan.goal.weekend_hours}h
        </span>
        <span>
          已排 {stats.total_hours}h / 上限 {stats.total_capacity}h（{stats.utilization}%）
        </span>
      </div>

      {/* 阶段 */}
      {(plan.phases || []).length > 0 && (
        <div className="sched-phases">
          <button type="button" className="sched-toggle" onClick={() => setOpenPhases((v) => !v)}>
            {openPhases ? '收起阶段' : '看阶段'}
          </button>
          {openPhases && (
            <div className="phase-list">
              {(plan.phases || []).map((p) => {
                const ids = new Set(p.points || []);
                const days = (plan.days || []).filter((d) =>
                  d.tasks?.some((t) => ids.has(t.point_id)),
                );
                return (
                  <div className="phase-row" key={p.phase_name}>
                    <span className="phase-name">{p.phase_name}</span>
                    <span className="phase-meta">
                      {ids.size} 个知识点 · {days.length} 天
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 任务类别图例 */}
      <div className="sched-kinds">
        <span className="kind-dot learn" /> 学
        <span className="kind-dot practice" /> 练
        <span className="kind-dot review" /> 复盘
      </div>

      {/* 多计划冲突 */}
      {conflict && !conflict.ok && (
        <div className="sched-conflict">
          <b>和已有计划撞车了</b>
          <p>{conflict.summary}</p>
          {conflict.suggestion && <p className="muted">{conflict.suggestion.text}</p>}
        </div>
      )}

      {/* AI 失败要如实说 */}
      {plan.ai_error && (
        <p className="sched-note">
          AI 这次没成功（{plan.ai_error.slice(0, 50)}），已按规则生成。
        </p>
      )}
    </div>
  );
}

function Bar({ label, value, total, tone }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="sbar">
      <span className="sbar-label">{label}</span>
      <span className="sbar-track">
        <span className={`sbar-fill ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="sbar-num">
        {value}/{total}
      </span>
    </div>
  );
}