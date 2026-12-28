'use client';

import { useEffect, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

/**
 * 一起学习（共同自习）的顶部提示条。
 * 没有进行中的自习、也没有待处理/发出的邀请时整块不显示。
 */
export default function CoStudyBar({ meId, names = {} }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    try {
      const res = await fetch('/api/buddies/me/costudy').then((r) => r.json());
      if (res && !res.error) setData(res);
    } catch {
      /* 拿不到就保持原样 */
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  async function act(action, inviteId, userId) {
    if (busy) return;
    setBusy(action);
    setMsg('');
    try {
      await requestJSON(`/api/buddies/${userId}/costudy`, {
        method: 'POST',
        body: action === 'invite' ? { action } : { action, inviteId },
      });
      setMsg(
        action === 'accept'
          ? '已开始一起自习'
          : action === 'decline'
            ? '已婉拒'
            : action === 'end'
              ? '共同自习结束'
              : '已邀请',
      );
      await load();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy('');
    }
  }

  if (!data) return null;
  const active = data.coStudy;
  const pending = data.pending || [];
  const outgoing = data.outgoing || [];
  if (!active && pending.length === 0 && outgoing.length === 0) return null;

  const activeOther = active ? (active.from_id === meId ? active.to_id : active.from_id) : '';

  return (
    <div className="card costudy-card">
      <p className="setting-label" style={{ marginTop: 0 }}>一起学习</p>
      {active && (
        <div className="costudy-row">
          <span className="pt-main">正在和 {names[activeOther] || '搭子'} 一起自习</span>
          <button
            type="button"
            className="nudge-btn"
            disabled={!!busy}
            onClick={() => act('end', active.id, activeOther)}
          >
            {busy === 'end' ? '…' : '结束'}
          </button>
        </div>
      )}
      {pending.map((p) => (
        <div className="costudy-row" key={p.id}>
          <span className="pt-main">{p.name} 邀请你一起自习</span>
          <button
            type="button"
            className="nudge-btn"
            disabled={!!busy}
            onClick={() => act('decline', p.id, p.fromId)}
          >
            婉拒
          </button>
          <button
            type="button"
            className="nudge-btn solid"
            disabled={!!busy}
            onClick={() => act('accept', p.id, p.fromId)}
          >
            接受
          </button>
        </div>
      ))}
      {outgoing.map((o) => (
        <div className="costudy-row" key={o.id}>
          <span className="pt-quiet">已邀请 {o.name} 一起自习，等对方回应</span>
        </div>
      ))}
      {msg && <p className="buddy-msg">{msg}</p>}
    </div>
  );
}
