'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { deleteJSON, postJSON } from '@/lib/fetcher';

const STATUS_LABEL = {
  active: '进行中',
  done: '已完成',
  ended: '已结束',
  archived: '已归档',
  upcoming: '未开始',
};

/**
 * 计划列表。
 *
 * 手机上每张卡片要能一眼看到：还剩多少天、做到哪了、现在是什么状态。
 * 管理入口（编辑/归档/删除）放在卡片内的「管理」展开区，
 * 不额外弹窗——小屏上弹窗容易挡住内容。
 */
export default function PlanList({ plans }) {
  const router = useRouter();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openMenu, setOpenMenu] = useState(null); // 当前展开管理的计划 id
  const [showArchived, setShowArchived] = useState(false);
  // 已结束默认折叠（点标题展开）
  const [collapsed, setCollapsed] = useState(() => new Set(['ended']));
  const toggleGroup = (st) => setCollapsed((c) => {
    const n = new Set(c);
    if (n.has(st)) n.delete(st); else n.add(st);
    return n;
  });

  const timer = useRef(null);
  const ignoreUntil = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const visible = plans.filter((p) => (showArchived ? true : p.status !== 'archived'));
  const archivedCount = plans.filter((p) => p.status === 'archived').length;

  function pressStart(id) {
    if (selecting) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      ignoreUntil.current = Date.now() + 500;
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
    if (selected.size === visible.length) exitSelection();
    else setSelected(new Set(visible.map((p) => p.id)));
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

  async function removeOne(id, title) {
    const ok = window.confirm(`删除「${title}」？\n打卡记录会一起删掉，无法恢复。`);
    if (!ok) return;

    setBusy(true);
    setError('');
    try {
      await deleteJSON('/api/plans', { ids: [id] });
      setOpenMenu(null);
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive(id, archived) {
    setBusy(true);
    setError('');
    try {
      await postJSON(`/api/plans/${id}/archive`, { archived });
      setOpenMenu(null);
      router.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (plans.length === 0) {
    return (
      <div className="card empty-card">
        <p className="empty-title">还没有计划</p>
        <p className="muted">说一个目标，三十秒后你就有一份每天照着做的安排。</p>
        <Link className="primary link-btn" href="/new">生成第一个计划</Link>
      </div>
    );
  }

  // 按状态分组：进行中 / 未开始 / 已完成 / 已到期 / 已归档
  const STATUS_ORDER = ['active', 'upcoming', 'done', 'ended', 'archived'];
  const grouped = STATUS_ORDER
    .map((st) => ({ st, list: visible.filter((x) => x.status === st), label: STATUS_LABEL[st] || st }))
    .filter((g) => g.list.length > 0);

  return (
    <>
      {selecting ? (
        <div className="sel-bar">
          <span>已选 {selected.size} 项</span>
          <div className="sel-actions">
            <button type="button" onClick={selectAll}>
              {selected.size === visible.length ? '取消全选' : '全选'}
            </button>
            <button type="button" onClick={exitSelection}>取消</button>
          </div>
        </div>
      ) : (
        <div className="list-tools">
          <span className="list-hint" aria-hidden="true"></span>
          <button
            type="button"
            className="list-multi-btn"
            onClick={() => { setSelecting(true); setSelected(new Set()); }}
          >
            多选
          </button>
        </div>
      )}

      {error && <p className="form-error">{error}</p>}

      {grouped.map((g) => {
        const isCollapsed = collapsed.has(g.st) && !selecting;
        const foldable = g.st === 'ended';
        return (
        <li key={g.st} className="plan-group">
          {foldable ? (
            <button type="button" className="plan-group-title group-toggle-row" onClick={() => toggleGroup(g.st)} aria-expanded={!isCollapsed}>
              <span>{g.label} · {g.list.length}</span>
              <span className="group-caret">{isCollapsed ? '▸' : '▾'}</span>
            </button>
          ) : (
            <p className="plan-group-title">{g.label} · {g.list.length}</p>
          )}
          {!isCollapsed && (
          <ul className="plan-list">
            {g.list.map((p) => {
              const isOn = selected.has(p.id);
              const menuOpen = openMenu === p.id;

              const press = selecting
                ? {}
                : {
                    onTouchStart: () => pressStart(p.id),
                    onTouchEnd: pressEnd,
                    onTouchMove: pressEnd,
                    onMouseDown: () => pressStart(p.id),
                    onMouseUp: pressEnd,
                    onMouseLeave: pressEnd,
                    onContextMenu: (e) => e.preventDefault(),
                  };

              return (
                <li key={p.id} className={`plan-card ${isOn ? 'sel' : ''} st-${p.status}`} {...press}>
                  <div className="pc-top">
                    {selecting ? (
                      <button type="button" className="pc-check" onClick={() => toggle(p.id)}>
                        {isOn ? '✓' : ''}
                      </button>
                    ) : null}

                    <Link className="pc-main" href={`/plan/${p.id}`}>
                      <div className="pc-head">
                        <span className="pc-title">{p.title}</span>
                        <span className={`pc-status st-${p.status}`}>
                          {STATUS_LABEL[p.status] || p.status}
                        </span>
                        {!selecting && (
                          <button
                            type="button"
                            className="pc-more"
                            aria-label="管理"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setOpenMenu(menuOpen ? null : p.id);
                            }}
                          >
                            ⋯
                          </button>
                        )}
                      </div>

                      <div className="pc-progress">
                        <span className="pc-bar">
                          <span style={{ width: `${p.rate}%` }} />
                        </span>
                        <span className="pc-pct">{p.rate}%</span>
                      </div>

                      <div className="pc-meta">
                        <span>{p.done_tasks}/{p.total_tasks} 项</span>
                        <span className="pc-dot">·</span>
                        <span>
                          {p.status === 'ended' || p.status === 'archived'
                            ? `${p.end_date} 截止`
                            : p.remain_days > 0
                              ? `还剩 ${p.remain_days} 天`
                              : '今天到期'}
                        </span>
                      </div>
                    </Link>

                  </div>

                  {menuOpen && !selecting && (
                    <div className="pc-menu">
                      <Link href={`/plan/${p.id}`} className="pc-menu-item">查看计划</Link>
                      <button
                        type="button"
                        className="pc-menu-item"
                        disabled={busy}
                        onClick={() => toggleArchive(p.id, p.status !== 'archived')}
                      >
                        {p.status === 'archived' ? '取消归档' : '归档'}
                      </button>
                      <button
                        type="button"
                        className="pc-menu-item danger"
                        disabled={busy}
                        onClick={() => removeOne(p.id, p.title)}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </li>
              );

            })}
          </ul>
          )}
        </li>
      );})}

      {archivedCount > 0 && (
        <button
          type="button"
          className="archive-toggle"
          onClick={() => setShowArchived((v) => !v)}
        >
          {showArchived ? '收起已归档' : `查看已归档（${archivedCount}）`}
        </button>
      )}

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