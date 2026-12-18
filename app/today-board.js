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

  const target = stats?.targetMinutes || 60;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  const timePct = Math.min(100, Math.round((minutes / target) * 100));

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
              ? `今天已打卡 · 完成 ${doneCount} 项`
              : '今天还没打卡 · 完成任意一项就算'}
          </p>
        </div>
      )}

      {/* 投入时长 + 对比 */}
      {total > 0 && stats && (
        <div className="effort-block">
          <div className="effort-line">
            <span className="effort-label">今天投入</span>
            <span className="effort-value">{minutesText(minutes)}</span>
            <span className="effort-target">目标约 {Math.round(target / 60)} 小时</span>
          </div>
          <div className="effort-bar">
            <span style={{ width: `${timePct}%` }} />
          </div>
          {(stats.compare || stats.weekCompare) && (
            <p className="effort-compare">
              {stats.compare}
              {stats.compare && stats.weekCompare ? ' · ' : ''}
              {stats.weekCompare}
            </p>
          )}
        </div>
      )}

      {total === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          {hasPlans ? '今天没有安排，休息一下。' : '还没有计划，先在下面生成一个。'}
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
              return (
                <div
                  className={`task ${view(t.status)} ${flash ? 'just-done' : ''}`}
                  key={t.index}
                >
                  <button
                    type="button"
                    className={`status ${view(t.status)}`}
                    onClick={() => cycle(g, t)}
                    disabled={pending === key}
                  >
                    {LABEL[view(t.status)]}
                  </button>
                  <span className="content">{t.content}</span>
                  <span className="hrs">{t.estimatedHours}h</span>
                </div>
              );
            })}
          </div>
        ))
      )}

      {error && <div className="error-inline">{error}</div>}
    </div>
  );
}