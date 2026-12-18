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
          <p className="setting-label">有人想加你</p>
          {data.incoming.map((b) => (
            <div className="chat-row" key={b.id}>
              <span className="chat-ava">{initial(b.name)}</span>
              <div className="chat-main">
                <p className="chat-name">{b.name}</p>
                <p className="chat-preview">想和你互相监督着学</p>
              </div>
              <span className="conv-actions">
                <button
                  className="buddy-btn ok"
                  type="button"
                  disabled={busy === b.id}
                  onClick={() => decide(b.id, 'accept')}
                >
                  同意
                </button>
                <button
                  className="buddy-btn"
                  type="button"
                  disabled={busy === b.id}
                  onClick={() => decide(b.id, 'reject')}
                >
                  拒绝
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="card inbox-block">
        <div className="conv-head">
          <p className="setting-label" style={{ margin: 0 }}>我的搭子</p>
          <button className="add-btn" type="button" onClick={() => setAdding((v) => !v)}>
            {adding ? '收起' : '+ 加搭子'}
          </button>
        </div>

        {adding && (
          <div className="add-box">
            <div className="add-row">
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 11))}
                placeholder="输入对方的手机号或 6 位号码"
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
          <div className="empty-owl">
            <img src="/pet-avatar.png" alt="" />
            <p>
              还没有搭子
              <br />
              加上一个，互相看得见对方今天做到哪
            </p>
          </div>
        ) : (
          <div className="chat-list">
            {data.conversations.map((b) => (
              <Link className="chat-row" key={b.id} href={`/me/buddies/${b.userId}`}>
                <span className="chat-ava">
                  {initial(b.name)}
                  {b.unread > 0 && (
                    <span className="chat-badge">{b.unread > 99 ? '99+' : b.unread}</span>
                  )}
                </span>
                <div className="chat-main">
                  <p className="chat-name">{b.name}</p>
                  <p className="chat-preview">
                    {b.lastText
                      ? `${b.lastFromMe ? '我：' : ''}${b.lastText}`
                      : `今天 ${b.done}/${b.total} · 连续 ${b.streak} 天`}
                  </p>
                </div>
                <span className="chat-time">{timeAgo(b.lastAt)}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
