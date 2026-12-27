'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { postJSON } from '@/lib/fetcher';

const LABEL = {
  none: '○ 未做',
  done: '✓ 完成',
};

// 历史数据里的 skipped / pushed 一律按"未做"看待
const view = (s) => (s === 'done' ? 'done' : 'none');

/** 任务类型标签：学 / 练 / 复盘 */
const KIND = { learn: '学', practice: '练', review: '复盘' };

// 只保留两态：点一下 = 打卡，再点一下 = 取消
const NEXT = {
  none: 'done',
  done: 'none',
  skipped: 'none',
  pushed: 'none',
};

/** 45 分钟说成"约 45 分钟"，90 分钟说成"约 1.5 小时" */
function minutesText(minutes) {
  if (!minutes || minutes <= 0) return '0 分钟';
  if (minutes < 60) return `约 ${minutes} 分钟`;
  return `约 ${Math.round((minutes / 60) * 10) / 10} 小时`;
}

export default function TodayBoard({
  groups: initialGroups,
  total,
  dateLabel,
  date,
  label,
  hasPlans,
  stats,
}) {
  const [groups, setGroups] = useState(initialGroups);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  // 刚刚完成的那一项，用来做高亮动画
  const [justDone, setJustDone] = useState('');
  // 今天累计投入的分钟数（打卡后本地累加，不用等刷新）
  const [minutes, setMinutes] = useState(stats?.minutes || 0);

  /** 正在改时长的任务：{ planId, index, content, hours } */
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null); // 任务详情弹层：{ g, t }
  /** 刚打完卡、等着问"实际用了多久"的任务 */
  const [askingTime, setAskingTime] = useState(null);

  function applyHours(planId, index, hours) {
    setGroups((gs) =>
      gs.map((g) =>
        g.planId !== planId
          ? g
          : { ...g, tasks: g.tasks.map((t) => (t.index === index ? { ...t, estimatedHours: hours } : t)) },
      ),
    );
  }

  async function saveHours(planId, index, hours) {
    const before = editing?.hours;
    setEditing(null);
    applyHours(planId, index, hours);

    // 改时长会影响"今天投入"的统计口径：已完成的按新值重算
    if (before && Number(before) > 0) {
      const delta = Math.round((hours - Number(before)) * 60);
      setMinutes((m) => Math.max(0, m + delta));
    }

    try {
      await postJSON(`/api/plans/${planId}/task-hours`, { date, taskIndex: index, hours });
    } catch (err) {
      setError(err.message || '时长没改成');
      if (before) applyHours(planId, index, before);
    }
  }

  async function saveRealHours(planId, index, hours) {
    const target = askingTime;
    setAskingTime(null);
    try {
      await postJSON(`/api/plans/${planId}/checkin`, {
        date,
        taskIndex: index,
        status: 'done',
        actualHours: target?.estimatedHours ?? null,
        realHours: hours,
      });
    } catch (err) {
      setError(err.message || '真实用时没存上');
    }
  }

  const doneCount = useMemo(
    () => groups.reduce((s, g) => s + g.tasks.filter((t) => t.status === 'done').length, 0),
    [groups],
  );

  const streak = stats?.streak || 0;

  function patch(planId, index, status) {
    setGroups((gs) =>
      gs.map((g) =>
        g.planId !== planId
          ? g
          : { ...g, tasks: g.tasks.map((t) => (t.index === index ? { ...t, status } : t)) },
      ),
    );
  }

  async function cycle(group, task) {
    const key = `${group.planId}#${task.index}`;
    const current = task.status;
    const next = NEXT[current];

    patch(group.planId, task.index, next);
    setPending(key);
    setError('');

    // 本地先更新投入时长，别等接口回来
    const hours = Number(task.estimatedHours) || 0;
    if (next === 'done') {
      setMinutes((m) => m + Math.round(hours * 60));
      setJustDone(key);
      setTimeout(() => setJustDone(''), 700);
    } else if (current === 'done') {
      setMinutes((m) => Math.max(0, m - Math.round(hours * 60)));
    }

    try {
      await postJSON(`/api/plans/${group.planId}/checkin`, {
        date,
        taskIndex: task.index,
        status: next,
        actualHours: next === 'done' ? task.estimatedHours : null,
      });

      // 刚打完卡：问一句"实际用了多久"。不打扰取消打卡的情况。
      if (next === 'done') {
        setAskingTime({
          planId: group.planId,
          index: task.index,
          content: task.content,
          estimatedHours: Number(task.estimatedHours) || 0,
        });
      }

      // 让卷卷针对这一项说一句
      try {
        const res = await postJSON('/api/pet/react', {
          planId: group.planId,
          taskIndex: task.index,
          status: next,
        });
        if (res?.line && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('pet:react', {
              detail: { line: res.line, kind: next, taskTitle: task.content },
            }),
          );
        }
      } catch {
        // 卷卷说不出话不影响打卡本身
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pet:refresh', { detail: { status: next } }));
      }
    } catch (err) {
      setError(err.message);
      patch(group.planId, task.index, current);
      // 回滚投入时长
      if (next === 'done') setMinutes((m) => Math.max(0, m - Math.round(hours * 60)));
      else if (current === 'done') setMinutes((m) => m + Math.round(hours * 60));
    } finally {
      setPending('');
    }
  }

  // 目标时长来自真实计划（今天所有任务的预计时长之和），
  // 不再回退成 60 分钟。计划为空时 target=0，就不显示这一块。
  const target = Number(stats?.targetMinutes) || 0;
  const actual = Number(stats?.actualMinutes ?? minutes) || 0;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  // 实际投入 vs 计划：只做一句文字说明，不做第二条进度条——
  // 时长会超出计划（做得比预计久），进度条满了但任务没做完会让人困惑
  const overPlan = target > 0 && actual > target * 1.05;



  const overBudget = Boolean(stats?.overBudget);
  const budgetMinutes = Number(stats?.budgetMinutes) || 0;
  const planCount = Number(stats?.planCount) || 0;


  return (
    <div className="card today">
      <div className="today-head">
        <div>
          {label && <span className="today-label">{label}</span>}
          <span className="today-date">{dateLabel}</span>
          {streak > 0 && (
            <span className={`streak-badge ${streak >= 3 ? 'hot' : ''}`}>
              连续 {streak} 天
            </span>
          )}
        </div>
        <span className="today-count">{doneCount} / {total} 完成</span>
      </div>

      {total > 0 && (
        <div className={`today-status ${doneCount > 0 ? 'ok' : ''}`}>
          <div className="ts-bar">
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="ts-text">
            {doneCount > 0
              ? `${doneCount === total ? '全做完了' : `做了 ${doneCount} 项，还剩 ${total - doneCount} 项`}`
              : '还没开始，先挑一项做'}
          </p>
          
        </div>
      )}

      {/* 今日计划时长 / 实际投入 */}
      {total > 0 && stats && target > 0 && (
        <div className="effort-block">
          <div className="effort-line">
            <span className="effort-label">今天投入</span>
            <span className="effort-value">{minutesText(actual)}</span>
            <span className="effort-target">
              计划 {minutesText(target)}
            </span>
          </div>

          {/* 任务实耗和自由自习分开说，避免用户以为重复算 */}
          {(stats.freeMinutes > 0 || stats.taskMinutes > 0) && (
            <p className="effort-split">
              {stats.taskMinutes > 0 && <>任务 {minutesText(stats.taskMinutes)}</>}
              {stats.taskMinutes > 0 && stats.freeMinutes > 0 && ' · '}
              {stats.freeMinutes > 0 && <>自习 {minutesText(stats.freeMinutes)}</>}
              {overPlan && <> · 比计划多花了一些</>}
            </p>
          )}

          {(stats.compare || stats.weekCompare) && (
            <p className="effort-compare">
              {stats.compare}
              {stats.compare && stats.weekCompare ? ' · ' : ''}
              {stats.weekCompare}
            </p>
          )}
        </div>
      )}

      {/* 多计划合计超过每日总预算时明确提示 */}
      {overBudget && (
        <div className="budget-warn">
          <p>
            今天 {planCount > 1 ? `${planCount} 个计划加起来` : '计划'}要
            {minutesText(target)}，超过你设的每天 {minutesText(budgetMinutes)}。
          </p>
          <Link href="/me/settings" className="budget-warn-link">调整每天能学的时间</Link>
        </div>
      )}


      {total === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          {hasPlans ? '今天空着，歇会儿也行。' : '还没有计划，先在下面建一个。'}
        </p>
      ) : (
        groups.map((g) => (
          <div className="today-group" key={g.planId}>
            <div className="today-plan">
              <span>{g.planTitle}{g.phaseName ? ` · ${g.phaseName}` : ''}</span>
              <span className="today-links">
                <Link href={`/plan/${g.planId}#adjust`}>调整</Link>
                <Link href={`/plan/${g.planId}`}>查看计划 →</Link>
              </span>
            </div>

            {g.tasks.map((t) => {
              const key = `${g.planId}#${t.index}`;
              const flash = justDone === key;
              const kind = KIND[t.kind] || null;
              return (
                <div
                  className={`task ${view(t.status)} ${flash ? 'just-done' : ''}`}
                  key={t.index}
                >
                  <button
                    type="button"
                    className={`status-check ${view(t.status)}`}
                    onClick={() => cycle(g, t)}
                    disabled={pending === key}
                    aria-label={view(t.status) === 'done' ? '取消完成' : '标记完成'}
                    title={view(t.status) === 'done' ? '取消完成' : '标记完成'}
                  >
                    {view(t.status) === 'done' ? '✓' : ''}
                  </button>
                  <button
                    type="button"
                    className="content content-btn"
                    onClick={() => setDetail({ g, t })}
                    title="查看详情"
                  >
                    {kind && <span className={`kind-tag ${t.kind}`}>{kind}</span>}
                    {t.content}
                  </button>
                  <button
                    type="button"
                    className="hrs-edit"
                    onClick={() => setEditing({ planId: g.planId, index: t.index, content: t.content, hours: t.estimatedHours })}
                    title="点击修改时长"
                    disabled={pending === key}
                  >
                    {t.estimatedHours * 60 >= 60
                      ? (Number.isInteger(t.estimatedHours) ? `${t.estimatedHours} 小时` : `${Math.round(t.estimatedHours * 60)} 分钟`)
                      : `${Math.round(t.estimatedHours * 60)} 分钟`}
                    <span className="hrs-pen" aria-hidden>✎</span>
                  </button>
                </div>
              );
            })}
          </div>
        ))
      )}

      {detail && (
        <div className="sheet-mask" onClick={() => setDetail(null)} role="presentation">
          <div className="sheet task-detail" onClick={(e) => e.stopPropagation()}>
            <p className="detail-title">{detail.t.content}</p>
            <p className="detail-meta">
              {detail.g.planTitle}{detail.g.phaseName ? ` · ${detail.g.phaseName}` : ''}
            </p>
            <div className="detail-rows">
              <div className="detail-row"><span>日期</span><b>{date}</b></div>
              <div className="detail-row"><span>类型</span><b>{KIND[detail.t.kind] || '未分类'}</b></div>
              <div className="detail-row"><span>预估时长</span><b>{minutesText(Math.round((Number(detail.t.estimatedHours) || 0) * 60))}</b></div>
              <div className="detail-row"><span>状态</span><b>{view(detail.t.status) === 'done' ? '已完成' : '未完成'}</b></div>
            </div>
            <div className="detail-actions">
              <button type="button" className="primary" onClick={() => { setDetail(null); setEditing({ planId: detail.g.planId, index: detail.t.index, content: detail.t.content, hours: detail.t.estimatedHours }); }}>
                改时长
              </button>
              <button type="button" className="ghost" onClick={() => setDetail(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {error && <div className="error-inline">{error}</div>}

      {editing && (
        <HourPicker
          title="这项大概要多久？"
          hint={editing.content}
          value={editing.hours}
          presets={[0.5, 1, 1.5, 2, 3]}
          onPick={(h) => saveHours(editing.planId, editing.index, h)}
          onClose={() => setEditing(null)}
        />
      )}

      {askingTime && (
        <HourPicker
          title="实际用了多久？"
          hint={`${askingTime.content}（原本估 ${askingTime.estimatedHours} 小时）`}
          value={null}
          presets={[0.3, 0.5, 1, 1.5, 2, 3]}
          extraLabel="比预估的久"
          onPick={(h) => saveRealHours(askingTime.planId, askingTime.index, h)}
          onClose={() => setAskingTime(null)}
        />
      )}
    </div>
  );
}

/**
 * 时长选择面板。
 *
 * 两个地方复用：改任务预估时长、打卡后问真实用时。
 * 都能一键跳过——不想填就别填，不影响打卡。
 */
function HourPicker({ title, hint, value, presets, extraLabel, onPick, onClose }) {
  const [custom, setCustom] = useState('');
  const [showCustom, setShowCustom] = useState(false);

  function submitCustom() {
    const n = Number(custom);
    if (!Number.isFinite(n) || n <= 0) return;
    onPick(Math.min(8, Math.round(n * 10) / 10));
  }

  return (
    <div className="sheet-mask" onClick={onClose} role="presentation">
      <div className="sheet hour-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-head">
          <span>{title}</span>
          <button type="button" className="sheet-close" onClick={onClose}>
            跳过
          </button>
        </div>

        <p className="hour-hint">{hint}</p>

        <div className="hour-presets">
          {presets.map((h) => (
            <button
              key={h}
              type="button"
              className={`hour-chip ${Number(value) === h ? 'on' : ''}`}
              onClick={() => onPick(h)}
            >
              {h < 1 ? `${Math.round(h * 60)} 分钟` : `${h} 小时`}
            </button>
          ))}
          <button type="button" className="hour-chip" onClick={() => setShowCustom(true)}>
            其他…
          </button>
        </div>

        {showCustom && (
          <div className="hour-custom">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min="0.1"
              max="8"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="小时，如 1.5"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitCustom();
              }}
            />
            <button type="button" className="primary" onClick={submitCustom} disabled={!custom}>
              确定
            </button>
          </div>
        )}

        {extraLabel && (
          <p className="hour-foot">
            估得不准？填真实用时能帮以后排得更贴合。不想填直接跳过。
          </p>
        )}
      </div>
    </div>
  );
}