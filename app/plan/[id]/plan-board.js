'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';

const LABEL = {
  none: '○ 未做',
  done: '✓ 完成',
  skipped: '– 跳过',
  pushed: '→ 推迟',
};

// 点一下循环：未做 → 完成 → 跳过 → 推迟 → 未做
const NEXT = {
  none: 'done',
  done: 'skipped',
  skipped: 'pushed',
  pushed: 'none',
};

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function weekIndexFor(plan, weeks) {
  const start = Date.parse(`${plan.goal.start_date}T00:00:00Z`);
  const today = Date.parse(`${todayISO()}T00:00:00Z`);
  const diff = Math.floor((today - start) / 86400000);
  return Math.min(weeks, Math.max(1, Math.floor(diff / 7) + 1));
}

export default function PlanBoard({ planId, plan, initialCheckins, initialReports }) {
  const [marks, setMarks] = useState(() => {
    const m = {};
    for (const c of initialCheckins) m[`${c.date}#${c.task_index}`] = c.status;
    return m;
  });
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  const weeks = Math.max(1, Math.ceil(plan.goal.total_days / 7));
  const [week, setWeek] = useState(() => {
    // 优先停在"已经有复盘"的最新一周，否则停在当前周
    const withReport = initialReports.map((r) => r.week_index).sort((a, b) => b - a)[0];
    return withReport || weekIndexFor(plan, weeks);
  });
  const [reports, setReports] = useState(() => {
    const m = {};
    for (const r of initialReports) m[r.week_index] = r;
    return m;
  });
  const [generating, setGenerating] = useState(false);
  const [reportError, setReportError] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');

  const total = useMemo(
    () => plan.days.reduce((s, d) => s + d.tasks.length, 0),
    [plan],
  );

  const done = useMemo(
    () => Object.values(marks).filter((s) => s === 'done').length,
    [marks],
  );

  async function cycle(day, index, task) {
    const key = `${day.date}#${index}`;
    const current = marks[key] || 'none';
    const status = NEXT[current];

    // 先更新界面，失败再回滚
    setMarks((m) => {
      const next = { ...m };
      if (status === 'none') delete next[key];
      else next[key] = status;
      return next;
    });

    setPending(key);
    setError('');

    try {
      const res = await fetch(`/api/plans/${planId}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: day.date,
          taskIndex: index,
          status,
          actualHours: status === 'done' ? task.estimated_hours : null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || '保存失败');
      }
    } catch (err) {
      setError(err.message);
      setMarks((m) => {
        const next = { ...m };
        if (current === 'none') delete next[key];
        else next[key] = current;
        return next;
      });
    } finally {
      setPending('');
    }
  }

  async function generateWeekReport() {
    setGenerating(true);
    setReportError('');

    try {
      const res = await fetch(`/api/plans/${planId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekIndex: week }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '生成失败');
      setReports((m) => ({ ...m, [data.weekIndex]: data }));
    } catch (err) {
      setReportError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const percent = total ? Math.round((done / total) * 100) : 0;
  const current = reports[week];

  async function applyAdjustment(factor) {
    const ok = window.confirm(
      `任务量 ×${factor} 会重排明天之后的计划，并清除未来的打卡记录。继续？`,
    );
    if (!ok) return;

    setApplying(true);
    setApplyError('');

    try {
      const res = await fetch(`/api/plans/${planId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ factor }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '重排失败');
      // 让服务端重新渲染，拿到新计划
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
      setApplying(false);
    }
  }

  return (
    <div className="wrap">
      <header className="head">
        <div>
          <Link className="back" href="/">← 返回</Link>
          <h1>{plan.goal.title}</h1>
          <p className="sub">
            {plan.goal.start_date} 起 · {plan.goal.total_days} 天 · {plan.available_days} 个学习日 ·{' '}
            {plan.goal.workday_hours}h/工作日 · {plan.goal.weekend_hours}h/周末
          </p>
        </div>
        <span className="badge">已完成 {done} / {total}</span>
      </header>

      <div className="card">
        <div className="progress"><div style={{ width: `${percent}%` }} /></div>
        <div className="stats" style={{ marginTop: '14px' }}>
          <div className="stat"><b>{percent}%</b><span>完成度</span></div>
          <div className="stat"><b>{plan.stats.total_tasks}</b><span>任务数</span></div>
          <div className="stat"><b>{plan.stats.total_hours.toFixed(1)} h</b><span>计划时长</span></div>
          <div className="stat"><b>{Math.round(plan.stats.utilization)}%</b><span>时间利用率</span></div>
        </div>
        <div className="phases">
          {plan.phases.map((p, i) => (
            <span className="phase-chip" key={p.phase_name}>
              {p.phase_name} · {plan.allocations[i]} 天
            </span>
          ))}
        </div>
      </div>

      {error && <div className="card error">{error}</div>}

      {/* ---------- 周报 ---------- */}
      <div className="card" style={{ marginTop: '16px' }}>
        <div className="report-head">
          <h2 className="h2" style={{ margin: 0 }}>周报复盘</h2>
          <div className="week-tabs">
            {Array.from({ length: weeks }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={`wd ${week === n ? 'on' : ''} ${reports[n] ? 'has-report' : ''}`}
                onClick={() => setWeek(n)}
              >
                第 {n} 周
              </button>
            ))}
          </div>
        </div>

        {current ? (
          <ReportBody data={current} />
        ) : (
          <p className="muted" style={{ marginTop: '12px' }}>
            第 {week} 周还没有复盘。生成后会基于这一周的打卡记录给结论和建议。
          </p>
        )}

        <div style={{ marginTop: '14px' }}>
          <button
            type="button"
            className="primary"
            style={{ maxWidth: '240px' }}
            onClick={generateWeekReport}
            disabled={generating}
          >
            {generating ? '复盘生成中…' : current ? '重新生成这一周' : '生成这一周复盘'}
          </button>
          {reportError && <div className="error-inline">{reportError}</div>}
        </div>

        {/* ---------- 一键应用 ---------- */}
        {current?.report?.action && (
          <div className="apply-box">
            <div>
              <b>建议：任务量 ×{current.report.action.factor}</b>
              {current.report.action.reason && <span className="muted"> — {current.report.action.reason}</span>}
            </div>
            <button
              type="button"
              className="primary"
              style={{ maxWidth: '190px' }}
              onClick={() => applyAdjustment(current.report.action.factor)}
              disabled={applying}
            >
              {applying ? '重排中…' : '应用到剩余计划'}
            </button>
          </div>
        )}

        <div className="apply-manual">
          <span className="muted">手动调整每日任务量（明天起，相对当前）：</span>
          {[0.6, 0.8, 1.2].map((f) => (
            <button
              key={f}
              type="button"
              className="wd"
              disabled={applying}
              onClick={() => applyAdjustment(f)}
            >
              ×{f}
            </button>
          ))}
        </div>

        {applyError && <div className="error-inline">{applyError}</div>}

        {plan.applied?.length > 0 && (
          <p className="muted" style={{ marginTop: '10px' }}>
            已调整 {plan.applied.length} 次，最近一次：
            {plan.applied[plan.applied.length - 1].note}（{plan.applied[plan.applied.length - 1].from_date} 起）
          </p>
        )}
      </div>

      <div className="days">
        {plan.days.map((day) => (
          <DayCard
            key={day.date}
            day={day}
            marks={marks}
            pending={pending}
            onCycle={cycle}
          />
        ))}
      </div>

      <p className="muted" style={{ marginTop: '20px' }}>
        点任务前的按钮切换状态：未做 → 完成 → 跳过 → 推迟 → 未做。标记会即时存进本地数据库。
      </p>
    </div>
  );
}

function ReportBody({ data }) {
  const { stats, report } = data;

  return (
    <div className="report">
      <div className="report-meta">
        第 {stats.week_index} 周 · {stats.week_start} ~ {stats.week_end}
      </div>

      <div className="report-stats">
        <span>到期 <b>{stats.due_tasks}</b></span>
        <span>完成 <b>{stats.done}</b>（{Math.round(stats.completion_rate * 100)}%）</span>
        <span>跳过 <b>{stats.skipped}</b></span>
        <span>推迟 <b>{stats.pushed}</b></span>
        <span>未标记 <b>{stats.untouched}</b></span>
      </div>

      <p className="report-summary">{report.summary}</p>

      {report.findings?.length > 0 && (
        <>
          <h3>发现</h3>
          <ul>{report.findings.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      )}

      {report.adjustments?.length > 0 && (
        <>
          <h3>下周调整</h3>
          <ul>{report.adjustments.map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      )}

      {report.encouragement && <p className="report-enc">{report.encouragement}</p>}
    </div>
  );
}

function DayCard({ day, marks, pending, onCycle }) {
  if (day.disabled) {
    return (
      <div className="day day--off">
        <div className="day-head">
          <span>{day.date.slice(5)} <em>{day.weekday_cn}</em></span>
        </div>
        <div className="phase">休息</div>
      </div>
    );
  }

  return (
    <div className="day">
      <div className="day-head">
        <span>{day.date.slice(5)} <em>{day.weekday_cn}</em></span>
        <span style={{ fontWeight: 400, color: 'var(--muted)' }}>
          {day.used_hours}/{day.capacity_hours}h
        </span>
      </div>
      <div className="phase">{day.phase_name}</div>

      {day.tasks.map((t, i) => {
        const key = `${day.date}#${i}`;
        const status = marks[key] || 'none';
        return (
          <div className={`task ${status}`} key={key}>
            <button
              type="button"
              className={`status ${status}`}
              onClick={() => onCycle(day, i, t)}
              disabled={pending === key}
            >
              {LABEL[status]}
            </button>
            <span className="content">{t.content}</span>
            <span className="hrs">{t.estimated_hours}h</span>
          </div>
        );
      })}
    </div>
  );
}
