'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { deleteJSON } from '@/lib/fetcher';

export default function PlanList({ plans }) {
  const router = useRouter();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const timer = useRef(null);
  const ignoreUntil = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  function pressStart(id) {
    if (selecting) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      ignoreUntil.current = Date.now() + 500; // 长按后的这次点击不算"选择"
      setSelecting(true);
      setSelected(new Set([id]));
      if (navigator.vibrate) navigator.vibrate(15);
    }, 450);
  }

  function pressEnd() {
    clearTimeout(timer.current);
  }

  function toggle(id) {
    if (Date.now() < ignoreUntil.current) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    if (next.size === 0) setSelecting(false);
  }

  function exitSelection() {
    setSelecting(false);
    setSelected(new Set());
    setError('');
  }

  function selectAll() {
    if (selected.size === plans.length) exitSelection();
    else setSelected(new Set(plans.map((p) => p.id)));
  }

  async function removeSelected() {
    const ids = [...selected];
    if (ids.length === 0 || busy) return;

    const ok = window.confirm(
      `删除 ${ids.length} 个计划？\n打卡记录和周报会一起删掉，无法恢复。`,
    );
    if (!ok) return;

    setBusy(true);
    setError('');
    try {
      await deleteJSON('/api/plans', { ids });
      exitSelection();
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {selecting ? (
        <div className="sel-bar">
          <span>已选 {selected.size} 项</span>
          <div className="sel-actions">
            <button type="button" onClick={selectAll}>
              {selected.size === plans.length ? '取消全选' : '全选'}
            </button>
            <button type="button" onClick={exitSelection}>取消</button>
          </div>
        </div>
      ) : (
        <p className="list-hint">长按任意计划可以多选</p>
      )}

      {error && <p className="form-error">{error}</p>}

      <ul className="plan-list">
        {plans.map((p) => {
          const isOn = selected.has(p.id);
          const press = {
            onTouchStart: () => pressStart(p.id),
            onTouchEnd: pressEnd,
            onTouchMove: pressEnd,
            onMouseDown: () => pressStart(p.id),
            onMouseUp: pressEnd,
            onMouseLeave: pressEnd,
            onContextMenu: (e) => e.preventDefault(),
          };

          return (
            <li key={p.id} className={`plan-item ${isOn ? 'sel' : ''}`} {...press}>
              {selecting ? (
                <button type="button" className="plan-row" onClick={() => toggle(p.id)}>
                  <span className="plan-check">{isOn ? '✓' : ''}</span>
                  <span className="plan-body">
                    <span className="plan-name">{p.title}</span>
                    <span className="plan-meta">{p.start_date} · {p.total_days} 天</span>
                  </span>
                </button>
              ) : (
                <Link className="plan-row" href={`/plan/${p.id}`}>
                  <span className="plan-body">
                    <span className="plan-name">{p.title}</span>
                    <span className="plan-meta">{p.start_date} · {p.total_days} 天</span>
                  </span>
                </Link>
              )}
            </li>
          );
        })}
      </ul>

      {selecting && (
        <div className="sel-foot">
          <button
            type="button"
            className="danger"
            onClick={removeSelected}
            disabled={busy || selected.size === 0}
          >
            {busy ? '删除中…' : `删除 ${selected.size} 个计划`}
          </button>
        </div>
      )}
    </>
  );
}
