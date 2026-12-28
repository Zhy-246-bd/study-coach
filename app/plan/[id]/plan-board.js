'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { postJSON, deleteJSON } from '@/lib/fetcher';
import ScheduleInfo from './schedule-info';
import PlanCalendar from './plan-calendar';

const LABEL = {
  none: '○ 未做',
  done: '✓ 完成',
};

// 历史数据里的 skipped / pushed 一律按"未做"看待
const view = (s) => (s === 'done' ? 'done' : 'none');

// 点一下：未做 ⇄ 完成
/** 自己选时间时的候选（小时） */
const HOUR_PRESETS = [0.5, 1, 1.5, 2, 3];

const NEXT = {
  none: 'done',
  done: 'none',
};

function levelName(load) {
  const v = Number(load) || 1;
  if (v <= 0.75) return '轻松';
  if (v <= 1.1) return '标准';
  return '加强';
}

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

/** 从 plan.days 兜底算 stats（DB 里读出的 plan 不一定带 stats） */
function ensurePlanStats(plan) {
  if (plan && plan.stats) return plan;
  const days = (plan && plan.days) || [];
  const totalTasks = days.reduce((s, d) => s + ((d.tasks || []).length), 0);
  const totalHours = days.reduce((s, d) => s + (d.tasks || []).reduce((x, t) => x + (Number(t.estimated_hours) || 0), 0), 0);
  const totalCapacity = days.reduce((s, d) => s + (Number(d.capacity_hours) || 0), 0);
  return {
    ...plan,
    stats: {
      total_tasks: totalTasks,
      total_hours: totalHours,
      total_capacity: totalCapacity,
      utilization: totalCapacity > 0 ? Math.round((totalHours / totalCapacity) * 100) : 0,
    },
  };
}

export default function PlanBoard({ planId, plan: rawPlan, initialCheckins, initialReports, staleWeeks = [] }) {
  const plan = ensurePlanStats(rawPlan);
  const [marks, setMarks] = useState(() => {
    const m = {};
    for (const c of initialCheckins) m[`${c.date}#${c.task_index}`] = c.status;
    return m;
  });
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const initialDay = useMemo(() => {
    const t = todayISO();
    const has = (plan.days || []).some((d) => d.date === t);
    return has ? t : plan.days?.[0]?.date || t;
  }, [plan]);
  const [selectedDate, setSelectedDate] = useState(initialDay);
  const [showAllDays, setShowAllDays] = useState(false);

  const weeks = Math.max(1, Math.ceil(plan.goal.total_days / 7));
  const [week, setWeek] = useState(() => {
    // 优先停在"已经有复盘"的最新一周，否则停在当前周
    return weekIndexFor(plan, weeks);
  });
  const [reports, setReports] = useState(() => {
    const m = {};
    for (const r of initialReports) m[r.week_index] = r;
    return m;
  });
  const [generating, setGenerating] = useState(false);
  const [reportError, setReportError] = useState('');
  const activeDays = plan.days.filter((d) => !d.disabled).length || 1;
  const avgHours = Math.round(((plan.stats?.total_capacity || 0) / activeDays) * 10) / 10;
  const [applying, setApplying] = useState(false);
  const [applyMsg, setApplyMsg] = useState('');

  useEffect(() => {
    try {
      const msg = sessionStorage.getItem('apply_msg');
      if (msg) {
        setApplyMsg(msg);
        sessionStorage.removeItem('apply_msg');
      }
    } catch { /* 忽略 */ }
  }, []);
  const [applyError, setApplyError] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(plan.goal.title || '');

  // ---- 每天学多久的建议 ----
  const [suggest, setSuggest] = useState(null);
  const [suggestLoading, setSuggestLoading] = useState(true);

  /**
   * 按"每天几小时"调整。
   *
   * 服务端只认 load 倍数，所以这里把目标小时数换算成倍数：
   *   新 load = 旧 load × (目标小时 / 现在小时)
   */
  async function applyHours(targetHours) {
    const curHours = avgHours || 0;
    const curLoad = Number(plan.load_factor) || 1;

    if (curHours <= 0) {
      setApplyError('还没排任务，算不了小时数');
      return;
    }

    const nextLoad = Math.round(curLoad * (targetHours / curHours) * 10) / 10;
    await applyAdjustment(null, Math.max(0.1, Math.min(1.6, nextLoad)));
  }

  const total = useMemo(
    () => plan.days.reduce((s, d) => s + d.tasks.length, 0),
    [plan],
  );

  const done = useMemo(
    () => Object.values(marks).filter((s) => s === 'done').length,
    [marks],
  );

  // 打开页面就去算一次建议；打卡数变了重算
  // 注意：这里必须写在 done 定义之后，否则会报
  // "Cannot access 'H' before initialization"
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      (async () => {
        if (cancelled) return;
        setSuggestLoading(true);
        try {
          const r = await fetch(`/api/plans/${planId}/suggest-load`, {
            credentials: 'include',
            cache: 'no-store',
          });
          const j = await r.json();
          if (cancelled) return;
          setSuggest(r.ok ? j : null);
        } catch {
          if (!cancelled) setSuggest(null);
        } finally {
          if (!cancelled) setSuggestLoading(false);
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [planId, done]);

  async function cycle(day, index, task) {
    const key = `${day.date}#${index}`;
    const current = marks[key] || 'none';
    const status = NEXT[view(current)] || 'done';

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
      await postJSON(`/api/plans/${planId}/checkin`, {
        date: day.date,
        taskIndex: index,
        status,
        actualHours: status === 'done' ? task.estimated_hours : null,
      });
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

      // 改的是正在看的这一周 → 过一会儿重算周报
      const wkStart = weekStartDate(plan, week);
      const wkEnd = weekEndDate(plan, week);
      if (wkStart && day.date >= wkStart && day.date <= wkEnd) {
        if (reportTimer.current) clearTimeout(reportTimer.current);
        reportTimer.current = setTimeout(() => {
          autoRef.current[week] = true;
          generateWeekReport();
        }, 2500);
      }
  }

  async function generateWeekReport() {
    setGenerating(true);
    setReportError('');

    try {
      const data = await postJSON(`/api/plans/${planId}/report`, { weekIndex: week });
      setReports((m) => ({ ...m, [data.weekIndex]: data }));
    } catch (err) {
      setReportError(err.message);
    } finally {
      setGenerating(false);
    }
  }

  // 这一周过完了就自动生成，不用手动点
  const autoRef = useRef({});
  const reportTimer = useRef(null);

  useEffect(() => {
    if (generating) return;
    if (autoRef.current[week]) return;

    const start = weekStartDate(plan, week);
    if (!start || start > todayStr()) return; // 还没开始的那一周不生成

    const existing = reports[week];
    const stale = staleWeeks.includes(week);
    if (existing) {
      const end = weekEndDate(plan, week);
      const ongoing = end >= todayStr();
      const age = Date.now() - new Date(existing.created_at || 0).getTime();
      // 数据变了一定重算；否则：已结束的周不动，本周超过 10 分钟才刷新
      if (!stale && (!ongoing || age < 10 * 60 * 1000)) return;
    }

    autoRef.current[week] = true;
    generateWeekReport();
  }, [week, reports, generating, staleWeeks]);

  const percent = total ? Math.round((done / total) * 100) : 0;
  const current = reports[week];

  async function applyAdjustment(factor, load) {
    const ok = window.confirm(
      load
        ? `把每日任务量设为「${levelName(load)}」？今天起的安排会重排，已打卡的天保持不动。`
        : `任务量 ×${factor} 会重排今天之后的计划，已打卡的天保持不动。继续？`,
    );
    if (!ok) return;

    setApplying(true);
    setApplyError('');

    try {
      const res = await postJSON(`/api/plans/${planId}/apply`, load ? { load } : { factor });
      try {
        sessionStorage.setItem(
          'apply_msg',
          res.tomorrow
            ? `已调整：${res.from_date} 起 每天约 ${res.tomorrow.hours} 小时（那天 ${res.tomorrow.tasks} 项）`
            : `已调整：从 ${res.from_date} 起生效`,
        );
      } catch { /* 忽略 */ }
      // 让服务端重新渲染，拿到新计划
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
      setApplying(false);
    }
  }

  async function saveTitle() {
    const title = titleDraft.trim();
    if (!title) return;
    try {
      await postJSON(`/api/plans/${planId}/meta`, { title });
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
    }
  }

  async function removePlan() {
    const ok = window.confirm(`删除「${plan.goal.title}」？计划里的打卡记录也会一起删掉，删了不能恢复。`);
    if (!ok) return;
    try {
      await deleteJSON('/api/plans', { ids: [planId] });
      window.location.href = '/plans';
    } catch (err) {
      setApplyError(err.message);
    }
  }

  async function addTask(day) {
    const content = window.prompt(`给 ${day.date} 加一项任务，内容：`);
    if (content === null || !content.trim()) return;
    const hoursText = window.prompt('预计时长（小时，0.1–8）', '0.5');
    if (hoursText === null) return;
    const hours = Number(hoursText);
    if (!Number.isFinite(hours) || hours < 0.1 || hours > 8) {
      setApplyError('时长要在 0.1–8 小时之间');
      return;
    }
    try {
      await postJSON(`/api/plans/${planId}/tasks`, {
        action: 'add',
        date: day.date,
        content: content.trim(),
        hours,
      });
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
    }
  }

  async function editTask(day, index, task) {
    const content = window.prompt('任务内容', task.content || '');
    if (content === null) return;
    const hoursText = window.prompt('预计时长（小时，0.1–8）', String(task.estimated_hours ?? 0.5));
    if (hoursText === null) return;
    const hours = Number(hoursText);
    if (!content.trim()) {
      setApplyError('任务内容不能为空');
      return;
    }
    if (!Number.isFinite(hours) || hours < 0.1 || hours > 8) {
      setApplyError('时长要在 0.1–8 小时之间');
      return;
    }
    try {
      await postJSON(`/api/plans/${planId}/tasks`, {
        action: 'update',
        date: day.date,
        taskIndex: index,
        content: content.trim(),
        hours,
      });
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
    }
  }

  async function deleteTask(day, index, task) {
    const ok = window.confirm(`删除任务「${task.content}」？这项的打卡记录也会一起删掉。`);
    if (!ok) return;
    try {
      await postJSON(`/api/plans/${planId}/tasks`, {
        action: 'delete',
        date: day.date,
        taskIndex: index,
      });
      window.location.reload();
    } catch (err) {
      setApplyError(err.message);
    }
  }

  const visibleDays = showAllDays
    ? plan.days
    : plan.days.filter((d) => d.date === selectedDate);

  return (
    <div className="wrap">
      <header className="head">
        <Link className="back" href="/">← 返回</Link>
        {editingTitle ? (
          <div className="title-edit-row">
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value.slice(0, 40))}
              placeholder="计划标题"
            />
            <button type="button" className="primary" onClick={saveTitle} disabled={!titleDraft.trim()}>
              保存
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setEditingTitle(false);
                setTitleDraft(plan.goal.title || '');
              }}
            >
              取消
            </button>
          </div>
        ) : (
          <div className="title-edit-row">
            <h1>{plan.goal.title}</h1>
            <button type="button" className="btn-ghost" onClick={() => setEditingTitle(true)}>
              改标题
            </button>
          </div>
        )}
        <p className="sub">
          {plan.goal.start_date} 起 · {plan.goal.total_days} 天 · {plan.available_days} 个学习日
          <br />
          工作日 {plan.goal.workday_hours}h · 周末 {plan.goal.weekend_hours}h
        </p>
      </header>

      <div className="card" id="adjust">{applyMsg && <div className="apply-msg">{applyMsg}</div>}
        <div className="progress"><div style={{ width: `${percent}%` }} /></div>
        <p className="progress-text">已完成 <b>{done}</b> / {total} · {percent}%</p>
        <div className="stats" style={{ marginTop: '12px' }}>
          <div className="stat"><b>{plan.stats.total_tasks}</b><span>任务数</span></div>
          <div className="stat"><b>{plan.stats.total_hours.toFixed(1)} h</b><span>计划时长</span></div>
          <div className="stat"><b>{Math.round(plan.stats.utilization)}%</b><span>时间利用率</span></div>
          {plan.stats.coverage && (
            <div className="stat">
              <b className={plan.stats.coverage.rate < 100 ? 'warn-num' : ''}>
                {plan.stats.coverage.covered}/{plan.stats.coverage.total}
              </b>
              <span>知识点覆盖</span>
            </div>
          )}
        </div>

        {/* 排程交代：容量不够、知识点没排全、只有学没有练，都如实说 */}
        {(plan.stats.coverage_warning ||
          plan.stats.capacity_warning ||
          plan.stats.practice_warning) && (
          <div className="plan-warnings">
            {plan.stats.capacity_warning && (
              <p className="warn-line">{plan.stats.capacity_warning}</p>
            )}
            {plan.stats.coverage_warning && (
              <p className="warn-line">{plan.stats.coverage_warning}</p>
            )}
            {plan.stats.practice_warning && (
              <p className="warn-line">{plan.stats.practice_warning}</p>
            )}
          </div>
        )}

        <div className="phases">
          {(plan.phases || []).map((p) => (
            <span className="phase-chip" key={p.phase_name}>
              {p.phase_name}
              {(p.points || []).length > 0 ? ` · ${p.points.length} 个知识点` : ''}
            </span>
          ))}
        </div>
      </div>

      {/* 排程说明：覆盖率、未安排清单、来源、预算 */}
      <ScheduleInfo plan={plan} conflict={plan.conflict} />

      {error && <div className="card error">{error}</div>}

      {!plan.goal.syllabus && (
        <div className="warn-inline" style={{ marginTop: '12px' }}>
          这份计划**没有课程大纲做依据**，具体章节是 AI 猜的。想让它贴合你的课，重新建一份并把教材目录粘进去。
        </div>
      )}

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

        {/* 每天学多久：先给系统建议，也可以自己选 */}
        <div className="load-box">
          <div className="load-head">
            <b>每天学多久</b>
            <span className="muted">现在约 {avgHours} 小时</span>
          </div>

          {suggestLoading && (
            <div className="load-suggest loading">
              <span className="spin" /> 正在看你的打卡记录…
            </div>
          )}

          {!suggestLoading && suggest && (
            <div className={`load-suggest ${suggest.enough ? '' : 'empty'}`}>
              {suggest.enough ? (
                <>
                  <div className="load-suggest-line">
                    建议改成 <b>{suggest.hours} 小时</b>
                    <span className="muted">
                      （现在 {suggest.current.hours} 小时）
                    </span>
                  </div>
                  <div className="load-reason">{suggest.reason}</div>
                  <div className="load-facts">
                    <span>最近 7 天到期 {suggest.stats.due} 项</span>
                    <span>完成 {suggest.stats.done} 项</span>
                    <span>完成率 {suggest.stats.rate}%</span>
                    {suggest.stats.daysMissed > 0 && (
                      <span className="warn">连续 {suggest.stats.daysMissed} 天没动</span>
                    )}
                    <span>还剩 {suggest.stats.daysLeft} 天</span>
                  </div>
                  <button
                    type="button"
                    className="primary load-accept"
                    disabled={applying}
                    onClick={() => applyAdjustment(null, suggest.load)}
                  >
                    {applying ? '重排中…' : `按建议改成 ${suggest.hours} 小时`}
                  </button>
                </>
              ) : (
                <div className="load-reason">{suggest.reason}</div>
              )}
            </div>
          )}

          {!suggestLoading && !suggest && (
            <div className="load-suggest empty">
              <div className="load-reason">没算出来建议，可以自己选一个。</div>
            </div>
          )}

          <details className="load-manual">
            <summary>我自己选时间</summary>
            <div className="load-presets">
              {HOUR_PRESETS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`wd ${Math.abs(avgHours - h) < 0.15 ? 'on' : ''}`}
                  disabled={applying}
                  onClick={() => applyHours(h)}
                >
                  {h}h
                </button>
              ))}
            </div>
            <p className="muted load-hint">
              选一个你每天真正拿得出来的时间，剩余的天会按这个量重排。
            </p>
          </details>
        </div>

        {applyError && <div className="error-inline">{applyError}</div>}

        {plan.applied?.length > 0 && (
          <p className="muted" style={{ marginTop: '10px' }}>
            已调整 {plan.applied.length} 次，最近一次：
            {plan.applied[plan.applied.length - 1].from_date} 起生效
          </p>
        )}
      </div>

      <PlanCalendar
        days={plan.days}
        marks={marks}
        selected={selectedDate}
        today={todayISO()}
        onPick={(d) => setSelectedDate(d)}
      />

      {plan.days.length > 1 && (
        <div className="plan-day-toggle">
          <button type="button" className="btn-ghost" onClick={() => setShowAllDays((v) => !v)}>
            {showAllDays ? '只看选中的这一天' : `查看全部 ${plan.days.length} 天`}
          </button>
        </div>
      )}

      <div className="days">
        {visibleDays.map((day) => (
          <DayCard
            key={day.date}
            day={day}
            marks={marks}
            pending={pending}
            onCycle={cycle}
            onAddTask={addTask}
            onEditTask={editTask}
            onDeleteTask={deleteTask}
          />
        ))}
      </div>
      {visibleDays.length === 0 && <p className="muted">这天不在这份计划里</p>}

      <div style={{ marginTop: '16px' }}>
        <button type="button" className="plan-danger" onClick={removePlan}>
          删除这份计划
        </button>
      </div>

      <p className="muted" style={{ marginTop: '20px' }}>
        点任务前的按钮：未做 ⇄ 完成；每项右边可以改/删，每天下面可以加任务。想改每天学多久，用上面的「每天学多久」。</p>
    </div>
  );
}

function Ring({ percent }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="ring" style={{ '--p': p }}>
      <span className="ring-num">{p}<i>%</i></span>
      <span className="ring-label">完成率</span>
    </div>
  );
}

function ReportBody({ data }) {
  const { stats, report } = data;
  const rate = Math.round((stats.completion_rate || 0) * 100);
  const planH = stats.planned_hours || 0;
  const doneH = stats.done_hours || 0;
  const maxH = Math.max(planH, doneH, 1);

  const days = stats.by_weekday || [];
  const today = stats.today || '';
  const level = (r) => (r >= 0.99 ? 'full' : r >= 0.5 ? 'half' : r > 0 ? 'little' : 'none');

  // 一天的柱子状态：已过且没做 / 已过部分完成 / 已完成 / 还没到
  const stateOf = (d) => {
    if (today && d.date && d.date > today) return 'future';
    if (d.tasks === 0) return 'rest';
    if (d.rate >= 0.99) return 'full';
    if (d.rate > 0) return 'half';
    return 'miss';
  };

  /**
   * 把"完成率"映射成柱高。
   * 直接按比例画时，完成 10% 的柱子只有 4px，看不出差别；
   * 所以给一点基础高度，让"做了但不多"也能看见。
   */
  const heightOf = (d) => {
    if (d.tasks === 0) return 0;
    if (d.done === 0) return 0;
    return Math.max(12, Math.round((d.done / d.tasks) * 100));
  };

  const summary = report.summary || '';
  const stop = summary.search(/[。！？]/);
  const lead = stop > -1 ? summary.slice(0, stop + 1) : summary;
  const rest = stop > -1 ? summary.slice(stop + 1).trim() : '';

  return (
    <div className="report">
      <div className="report-top">
        <Ring percent={rate} />
        <div className="report-facts">
          <p className="report-count"><b>{stats.done}</b><span> / {stats.due_tasks} 项</span></p>
          <p className="report-hours">计划 {planH}h · 实际 {doneH}h</p>
        </div>
      </div>

      <div className="strip-block">
        <p className="strip-caption">
          本周每天做了多少
          <span className="strip-legend">
            <i className="dot full" />做完
            <i className="dot half" />做了一部分
            <i className="dot miss" />没做
            <i className="dot future" />还没到
          </span>
        </p>
        <div className="week-strip">
          {days.map((d) => {
            const st = stateOf(d);
            return (
              <div className={`strip-col ${st}`} key={d.weekday}>
                <span className="strip-num">
                  {st === 'future' ? '' : d.tasks ? `${d.done}/${d.tasks}` : '—'}
                </span>
                <span
                  className="strip-bar"
                  title={
                    st === 'future'
                      ? `${d.weekday} 还没到`
                      : d.tasks
                        ? `${d.weekday}：完成 ${d.done}/${d.tasks} 项`
                        : `${d.weekday}：没有安排`
                  }
                >
                  <i style={{ height: `${heightOf(d)}%` }} />
                </span>
                <span className="strip-day">{d.weekday}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="hours-bars">
        <div className="hbar">
          <span className="hbar-label">计划</span>
          <span className="hbar-track"><i style={{ width: `${(planH / maxH) * 100}%` }} /></span>
          <span className="hbar-val">{planH}h</span>
        </div>
        <div className="hbar">
          <span className="hbar-label">实际</span>
          <span className="hbar-track"><i className="done" style={{ width: `${(doneH / maxH) * 100}%` }} /></span>
          <span className="hbar-val">{doneH}h</span>
        </div>
      </div>

      {lead && <p className="report-lead">{lead}</p>}

      {(rest || report.findings?.length > 0 || report.adjustments?.length > 0) && (
        <details className="report-more">
          <summary>看分析</summary>
          {rest && <p className="report-summary">{rest}</p>}

          {report.findings?.length > 0 && (
            <>
              <h3>发现</h3>
              <ul>{report.findings.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}

          {report.adjustments?.length > 0 && (
            <>
              <h3>下次调整</h3>
              <ul>{report.adjustments.map((x) => <li key={x}>{x}</li>)}</ul>
            </>
          )}
        </details>
      )}
    </div>
  );
}


function DayCard({ day, marks, pending, onCycle, onAddTask, onEditTask, onDeleteTask }) {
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
              {LABEL[view(status)]}
            </button>
            <span className="content">{t.content}</span>
            <span className="hrs">{t.estimated_hours}h</span>
            <button type="button" className="task-mini" onClick={() => onEditTask(day, i, t)}>改</button>
            <button type="button" className="task-mini danger" onClick={() => onDeleteTask(day, i, t)}>删</button>
          </div>
        );
      })}
      <button type="button" className="task-add" onClick={() => onAddTask(day)}>
        ＋ 添加任务
      </button>
    </div>
  );
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function weekStartDate(plan, week) {
  const start = plan?.goal?.start_date;
  if (!start) return '';
  const [y, m, d] = start.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + (week - 1) * 7);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function weekEndDate(plan, week) {
  const start = plan?.goal?.start_date;
  if (!start) return '';
  const [y, m, d] = start.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + (week - 1) * 7 + 6);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
