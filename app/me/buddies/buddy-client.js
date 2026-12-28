'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';
import Avatar from '@/app/components/avatar';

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

/** 最近 7 天迷你柱状图 */
function WeekStrip({ week }) {
  const list = week || [];
  if (!list.length) return null;
  const max = Math.max(1, ...list.map((d) => d.done));

  return (
    <div className="buddy-week" aria-label="最近 7 天">
      {list.map((d) => (
        <span className="bw-col" key={d.date} title={`${d.date}：${d.done} 项`}>
          <i
            className={d.done > 0 ? 'has' : 'none'}
            style={{ height: d.done > 0 ? `${Math.max(18, (d.done / max) * 100)}%` : '3px' }}
          />
        </span>
      ))}
    </div>
  );
}

export default function BuddyClient({ initial: init, myCode }) {
  const [data, setData] = useState(init);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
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

  async function inviteCoStudy(userId) {
    setBusy(userId);
    setError('');
    try {
      await requestJSON(`/api/buddies/${userId}/costudy`, { method: 'POST', body: { action: 'invite' } });
      setMsg('已邀请一起自习');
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
      await requestJSON(`/api/buddies/${id}`, { method: 'POST', body: { action } });
      setData((d) => ({ ...d, incoming: d.incoming.filter((x) => x.id !== id) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function cancelInvite(id) {
    setBusy(id);
    setError('');
    try {
      await requestJSON(`/api/buddies/${id}/cancel`, { method: 'POST', body: {} });
      setData((d) => ({ ...d, outgoing: (d.outgoing || []).filter((x) => x.id !== id) }));
      setMsg('已撤回邀请');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const unreadTotal = (data.conversations || []).reduce((s, b) => s + (b.unread || 0), 0);
  const incomingCount = (data.incoming || []).length;

  return (
    <>
      {(unreadTotal > 0 || incomingCount > 0) && (
        <div className="buddy-summary">
          {incomingCount > 0 && <span className="bs-chip">待处理邀请 {incomingCount}</span>}
          {unreadTotal > 0 && <span className="bs-chip unread">未读消息 {unreadTotal}</span>}
        </div>
      )}
      {data.incoming.length > 0 && (
      <div className="card inbox-block">
          <p className="setting-label">有人想加你</p>
          {data.incoming.map((b) => (
            <div className="chat-row" key={b.id}>
              <Avatar name={b.name} size={38} />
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

      {(data.outgoing || []).length > 0 && (
        <div className="card inbox-block">
          <p className="setting-label">等待对方同意</p>
          {data.outgoing.map((b) => (
            <div className="chat-row" key={b.id}>
              <Avatar name={b.name} size={38} />
              <div className="chat-main">
                <p className="chat-name">{b.name}</p>
                <p className="chat-preview">还没回复</p>
              </div>
              <span className="conv-actions">
                <button
                  className="buddy-btn"
                  type="button"
                  disabled={busy === b.id}
                  onClick={() => cancelInvite(b.id)}
                >
                  撤回
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="card inbox-block">
        <div className="conv-head">
          <p className="setting-label" style={{ margin: 0 }}>我的搭子</p>
          <span className="conv-head-acts">
            <button
              type="button"
              className="add-btn"
              onClick={() => window.dispatchEvent(new Event('moments:compose'))}
            >
              + 发动态
            </button>
            <button className="add-btn" type="button" onClick={() => setAdding((v) => !v)}>
              {adding ? '收起' : '+ 加搭子'}
            </button>
          </span>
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
          <div className="buddy-list">
            {data.conversations.map((b) => {
              return (
                <div className="buddy-card" key={b.id}>
                  {/* 整张卡点进聊天（像抖音的消息列表）。
                      头像单独覆盖在上面，点它进主页——
                      不能用 <Link> 套 <Link>，所以头像用绝对定位 + 拦冒泡。 */}
                  <Link href={`/me/buddies/${b.userId}`} className="buddy-top">
                    <span className="buddy-ava-slot" aria-hidden>
                      {b.unread === 0 && null}
                    </span>

                    <div className="buddy-info">
                      <div className="buddy-name-row">
                        <span className="buddy-name">{b.name}</span>
                        {/* 对方正在自习时优先显示这个，比"今天 3/5"更有时效 */}
                        {b.studying ? (
                          <span className="studying-tag">
                            <i aria-hidden />
                            正在学 · {b.studying.minutes} 分钟
                          </span>
                        ) : b.streak > 0 ? (
                          <span className={`buddy-streak ${b.streak >= 7 ? 'hot' : ''}`}>
                            连续 {b.streak} 天
                          </span>
                        ) : null}
                      </div>

                      {/* 有进度才展开；一项都没做时收成一行，不占地方 */}
                      {b.done > 0 ? (
                        <>
                          <p className="buddy-line">
                            今天 <b>{b.done}</b>/{b.total || 0} 项
                            {b.hours > 0 && ` · 约 ${b.hours} 小时`}
                          </p>
                          <WeekStrip week={b.week} />
                        </>
                      ) : (
                        <p className="buddy-line quiet">
                          {b.total > 0 ? `今天还没开始 · 共 ${b.total} 项` : '今天没有安排任务'}
                        </p>
                      )}

                      {/* 只有对方开了隐私开关才会有值 */}
                      {b.lastTask && <p className="buddy-recent">刚完成：{b.lastTask}</p>}

                      {b.lastAt && (
                        <p className="buddy-when">最近一次打卡 {mounted ? timeAgo(b.lastAt) : ''}</p>
                      )}
                    </div>
                  </Link>

                  {/* 头像浮在卡片上，点它进主页 */}
                  <Link
                    href={`/me/buddies/${b.userId}/profile`}
                    className="buddy-ava-wrap buddy-ava-float"
                    title="看主页"
                  >
                    <Avatar name={b.name} src={b.avatar} size={40} />
                    {b.unread > 0 && (
                      <span className="chat-badge">{b.unread > 99 ? '99+' : b.unread}</span>
                    )}
                  </Link>

                  {/* 行内两个动作：一起学（邀请共同自习）+ 发消息（进聊天） */}
                  <div className="buddy-actions">
                    <button
                      type="button"
                      className="buddy-act"
                      onClick={() => inviteCoStudy(b.userId)}
                      title="邀请一起自习"
                    >
                      一起学
                    </button>
                    <Link className="buddy-act" href={`/me/buddies/${b.userId}`}>
                      发消息
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {error && <div className="error-inline">{error}</div>}
        {msg && !adding && <p className="buddy-msg">{msg}</p>}
      </div>
    </>
  );
}
