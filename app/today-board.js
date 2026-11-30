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

export default function TodayBoard({ groups: initialGroups, total, dateLabel, date, label, hasPlans }) {
  const [groups, setGroups] = useState(initialGroups);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  const doneCount = useMemo(
    () => groups.reduce((s, g) => s + g.tasks.filter((t) => t.status === 'done').length, 0),
    [groups],
  );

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

    try {
      await postJSON(`/api/plans/${group.planId}/checkin`, {
        date,
        taskIndex: task.index,
        status: next,
        actualHours: next === 'done' ? task.estimatedHours : null,
      });

      // 告诉伴宠：数据变了
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pet:refresh', { detail: { status: next } }));
      }
    } catch (err) {
      setError(err.message);
      patch(group.planId, task.index, current);
    } finally {
      setPending('');
    }
  }

  return (
    <div className="card today">
      <div className="today-head">
        <div>
          {label && <span className="today-label">{label}</span>}
          <span className="today-date">{dateLabel}</span>
        </div>
        <span className="today-count">{doneCount} / {total} 完成</span>
      </div>

      {total > 0 && (
        <div className={`today-status ${doneCount > 0 ? 'ok' : ''}`}>
          <div className="ts-bar">
            <span style={{ width: `${total ? Math.round((doneCount / total) * 100) : 0}%` }} />
          </div>
          <p className="ts-text">
            {doneCount > 0
              ? `今天已打卡 · 完成 ${doneCount} 项`
              : '今天还没打卡 · 完成任意一项就算'}
          </p>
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

            {g.tasks.map((t) => (
              <div className={`task ${view(t.status)}`} key={t.index}>
                <button
                  type="button"
                  className={`status ${view(t.status)}`}
                  onClick={() => cycle(g, t)}
                  disabled={pending === `${g.planId}#${t.index}`}
                >
                  {LABEL[view(t.status)]}
                </button>
                <span className="content">{t.content}</span>
                <span className="hrs">{t.estimatedHours}h</span>
              </div>
            ))}
          </div>
        ))
      )}

      {error && <div className="error-inline">{error}</div>}
    </div>
  );
}



