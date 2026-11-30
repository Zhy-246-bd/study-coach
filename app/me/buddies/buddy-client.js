'use client';

import Link from 'next/link';
import { useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

function timeAgo(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const diff = Date.now() - t;
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;

  const d = new Date(iso);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}-${d.getDate()}`;
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

const initial = (name) => (name || '?').trim().slice(0, 1).toUpperCase();

export default function BuddyClient({ initial: init, myCode }) {
  const [data, setData] = useState(init);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(init.conversations.length === 0);

  async function invite() {
    if (busy) return;
    setBusy('invite');
    setError('');
    setMsg('');
    try {
      const res = await requestJSON('/api/buddies', { method: 'POST', body: { phone } });
      setMsg(res.message || '邀请已发出');
      setPhone('');
      const fresh = await fetch('/api/buddies').then((r) => r.json());
      setData((d) => ({ ...d, incoming: fresh.incoming || d.incoming, outgoing: fresh.outgoing }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function decide(id, action) {
    setBusy(id);
    setError('');
    try {
      await requestJSON(`/api/buddies/${id}`, { method: 'PATCH', body: { action } });
      setData((d) => ({ ...d, incoming: d.incoming.filter((x) => x.id !== id) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      {data.incoming.length > 0 && (
        <div className="card inbox-block">
          <p className="setting-label">新的邀请</p>
          {data.incoming.map((b) => (
            <div className="conv-row" key={b.id}>
              <span className="conv-avatar">{initial(b.name)}</span>
              <span className="conv-main">
                <span className="conv-name">{b.name}</span>
                <span className="conv-sub">想加你当搭子</span>
              </span>
              <span className="conv-actions">
                <button className="buddy-btn ok" type="button" disabled={busy === b.id} onClick={() => decide(b.id, 'accept')}>
                  同意
                </button>
                <button className="buddy-btn" type="button" disabled={busy === b.id} onClick={() => decide(b.id, 'reject')}>
                  拒绝
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="card inbox-block">
        <div className="conv-head">
          <p className="setting-label" style={{ margin: 0 }}>搭子</p>
          <button className="add-btn" type="button" onClick={() => setAdding((v) => !v)}>
            {adding ? '收起' : '+ 添加'}
          </button>
        </div>

        {adding && (
          <div className="add-box">
            <p className="add-tip">我的号码 <b>{myCode}</b>，念给同学就能加你</p>
            <div className="add-row">
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 11))}
                placeholder="手机号或 6 位号码"
                inputMode="numeric"
              />
              <button
                className="buddy-btn ok"
                type="button"
                onClick={invite}
                disabled={busy === 'invite' || !(phone.length === 11 || phone.length === 6)}
              >
                {busy === 'invite' ? '发送中…' : '邀请'}
              </button>
            </div>
            {msg && <p className="buddy-msg">{msg}</p>}
            {error && <div className="error-inline">{error}</div>}
          </div>
        )}

        {data.conversations.length === 0 ? (
          <p className="buddy-empty">还没有搭子。点右上角加一个。</p>
        ) : (
          data.conversations.map((b) => (
            <Link className="conv-row conv-link" key={b.id} href={`/me/buddies/${b.userId}`}>
              <span className="conv-avatar">{initial(b.name)}</span>
              <span className="conv-main">
                <span className="conv-name">{b.name}</span>
                <span className="conv-sub">
                  {b.lastText
                    ? `${b.lastFromMe ? '我：' : ''}${b.lastText}`
                    : `今天 ${b.done}/${b.total} · 连续 ${b.streak} 天`}
                </span>
              </span>
              <span className="conv-side">
                <span className="conv-time">{timeAgo(b.lastAt)}</span>
                {b.unread > 0 && <span className="conv-badge">{b.unread > 99 ? '99+' : b.unread}</span>}
              </span>
            </Link>
          ))
        )}
      </div>

    </>
  );
}
