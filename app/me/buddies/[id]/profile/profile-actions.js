'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';
import Avatar from '@/app/components/avatar';

/**
 * 搭子主页的互动区：拍一拍、点赞、发消息。
 *
 * 拍一拍和点赞都会进聊天记录（像微信），对方能看到。
 */

function WeekBars({ week }) {
  const list = week || [];
  if (!list.length) return null;
  const max = Math.max(1, ...list.map((d) => d.done));

  return (
    <div className="profile-week">
      {list.map((d) => {
        const h = d.done > 0 ? Math.max(10, Math.round((d.done / max) * 100)) : 3;
        return (
          <div className="pw-col" key={d.date}>
            <span className="pw-num">{d.done || ''}</span>
            <span className="pw-bar">
              <i className={d.done > 0 ? 'has' : 'none'} style={{ height: `${h}%` }} />
            </span>
            <span className="pw-day">{Number(d.date.slice(8))}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function BuddyProfileActions({ buddy, week, moments = [] }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [rest, setRest] = useState({ poke: null, like: null });

  // 共同自习状态：进行中 / 待我接受 / 等待对方
  const [co, setCo] = useState({ coStudy: null, pending: [], outgoing: [] });
  const [coBusy, setCoBusy] = useState('');

  async function loadCo() {
    try {
      const res = await fetch('/api/buddies/me/costudy').then((r) => r.json());
      if (res && !res.error) {
        setCo({
          coStudy: res.coStudy || null,
          pending: res.pending || [],
          outgoing: res.outgoing || [],
        });
      }
    } catch {
      /* 拿不到就保持原样 */
    }
  }

  useEffect(() => {
    loadCo();
    const t = setInterval(loadCo, 15000);
    return () => clearInterval(t);
  }, []);

  const active = co.coStudy;
  const activeForThis =
    active && (active.from_id === buddy.userId || active.to_id === buddy.userId);
  const incoming = co.pending.find((p) => p.fromId === buddy.userId);
  const outgoing = co.outgoing.find((o) => o.toId === buddy.userId);

  async function coAction(action, inviteId) {
    if (coBusy) return;
    setCoBusy(action);
    setError('');
    try {
      const body = action === 'invite' ? { action } : { action, inviteId };
      await requestJSON(`/api/buddies/${buddy.userId}/costudy`, { method: 'POST', body });
      setMsg(
        action === 'invite'
          ? '已邀请一起自习'
          : action === 'accept'
            ? '已开始一起自习'
            : action === 'decline'
              ? '已婉拒'
              : '共同自习结束',
      );
      await loadCo();
    } catch (err) {
      setError(err.message);
    } finally {
      setCoBusy('');
    }
  }

  async function nudge(kind) {
    if (busy) return;
    setBusy(kind);
    setError('');
    setMsg('');
    try {
      const res = await requestJSON(`/api/buddies/${buddy.userId}/nudge`, {
        method: 'POST',
        body: { kind },
      });
      setRest((s) => ({ ...s, [kind]: res.remaining }));
      setMsg(
        kind === 'poke'
          ? res.remaining > 0
            ? `拍了拍 ${buddy.name}，今天还能拍 ${res.remaining} 次`
            : `拍了拍 ${buddy.name}，今天不能再拍了`
          : `给 ${buddy.name} 点了个赞`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  const pokeSpent = rest.poke !== null && rest.poke <= 0;
  const likeSpent = rest.like !== null && rest.like <= 0;

  return (
    <>
      <div className="card profile-card">
        <div className="profile-top">
          <Avatar name={buddy.name} src={buddy.avatar} size={64} />
          <div className="profile-id">
            <h1 className="profile-name">{buddy.name}</h1>
            {buddy.streak > 0 ? (
              <span className={`buddy-streak ${buddy.streak >= 7 ? 'hot' : ''}`}>
                连续 {buddy.streak} 天
              </span>
            ) : (
              <span className="profile-nostreak">还没连起来</span>
            )}
          </div>
        </div>

        {/* 今天的状态 */}
        <div className="profile-today">
          {buddy.total > 0 ? (
            <>
              <div className="pt-line">
                <span className="pt-main">
                  今天 <b>{buddy.done}</b>/{buddy.total} 项
                </span>
                {buddy.hours > 0 && <span className="pt-hours">约 {buddy.hours} 小时</span>}
              </div>
              <div className="pt-bar">
                <i
                  style={{
                    // 做满了就铺满，别留一截空的看着像没完成
                    width:
                      buddy.percent >= 100
                        ? '100%'
                        : `${Math.max(buddy.percent, buddy.done > 0 ? 4 : 0)}%`,
                  }}
                />
              </div>
            </>
          ) : (
            <p className="pt-quiet">今天没有安排</p>
          )}
        </div>

        {/* 最近 7 天：一项都没有时整块不显示，免得摆一排空柱子 */}
        {week && week.some((d) => d.done > 0) ? (
          <div className="profile-week-block">
            <p className="pw-caption">最近 7 天</p>
            <WeekBars week={week} />
          </div>
        ) : (
          <p className="profile-none">最近 7 天还没动过</p>
        )}

        {buddy.lastTask && (
          <p className="profile-last">刚完成：{buddy.lastTask}</p>
        )}

        {/* 互动按钮 */}
        <div className="profile-actions">
          <button
            type="button"
            className={`nudge-btn ${pokeSpent ? 'spent' : ''}`}
            disabled={!!busy || pokeSpent}
            onClick={() => nudge('poke')}
          >
            拍一拍
            {rest.poke !== null && rest.poke > 0 && <span className="nudge-rest">{rest.poke}</span>}
          </button>

          <button
            type="button"
            className={`nudge-btn ${likeSpent ? 'spent' : ''}`}
            disabled={!!busy || likeSpent}
            onClick={() => nudge('like')}
          >
            赞一个
          </button>

          <Link className="nudge-btn solid" href={`/me/buddies/${buddy.userId}`}>
            发消息
          </Link>
        </div>

        {/* 一起学习：邀请 / 接受 / 结束共同自习 */}
        <div className="profile-actions" style={{ marginTop: 8 }}>
          {activeForThis ? (
            <>
              <span className="pt-main">一起自习中</span>
              <button
                type="button"
                className="nudge-btn"
                disabled={!!coBusy}
                onClick={() => coAction('end', active.id)}
              >
                {coBusy === 'end' ? '…' : '结束'}
              </button>
            </>
          ) : incoming ? (
            <>
              <span className="pt-main">{buddy.name} 邀请你一起自习</span>
              <button
                type="button"
                className="nudge-btn"
                disabled={!!coBusy}
                onClick={() => coAction('decline', incoming.id)}
              >
                婉拒
              </button>
              <button
                type="button"
                className="nudge-btn solid"
                disabled={!!coBusy}
                onClick={() => coAction('accept', incoming.id)}
              >
                接受
              </button>
            </>
          ) : outgoing ? (
            <span className="pt-quiet">已邀请一起自习，等对方回应</span>
          ) : (
            <button
              type="button"
              className="nudge-btn solid"
              disabled={!!coBusy}
              onClick={() => coAction('invite')}
            >
              {coBusy === 'invite' ? '…' : '一起学习'}
            </button>
          )}
        </div>

        {msg && <p className="buddy-msg">{msg}</p>}
        {error && <div className="error-inline">{error}</div>}
      </div>

      {/* TA 的日常 */}
      <div className="card profile-moments">
        <div className="pm-head">
          <p className="setting-label" style={{ margin: 0 }}>TA 的日常</p>
          <Link className="nudge-btn" href="/me/buddies">去发日常</Link>
        </div>
        {moments.length === 0 ? (
          <p className="pt-quiet">TA 还没发过日常</p>
        ) : (
          moments.map((m) => (
            <div key={m.id} className="moment-item">
              {m.image && <img className="moment-img" src={m.image} alt="" />}
              {m.text && <p className="moment-text">{m.text}</p>}
              {m.hoursLeft > 0 && (
                <p className="moment-meta">还剩 {Math.round(m.hoursLeft)} 小时</p>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
}