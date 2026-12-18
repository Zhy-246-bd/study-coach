'use client';

import Link from 'next/link';
import { useState } from 'react';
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

export default function BuddyClient({ initial: init, myCode, showTask: initShowTask }) {
  const [data, setData] = useState(init);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(init.conversations.length === 0);
  /** 每个搭子今天还剩几次拍一拍，本地记一下避免点了才报错 */
  const [nudgeState, setNudgeState] = useState({});
  const [showTask, setShowTaskState] = useState(!!initShowTask);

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
      await requestJSON(`/api/buddies/${id}`, { method: 'POST', body: { action } });
      setData((d) => ({ ...d, incoming: d.incoming.filter((x) => x.id !== id) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  /** 拍一拍 / 点赞：直接发，对方会在聊天里看到 */
  async function nudge(buddy, kind) {
    if (busy) return;
    const key = `${buddy.id}#${kind}`;
    setBusy(key);
    setError('');
    setMsg('');
    try {
      const res = await requestJSON(`/api/buddies/${buddy.userId}/nudge`, {
        method: 'POST',
        body: { kind },
      });

      // 记下剩余次数，用完后按钮变灰
      setNudgeState((s) => ({ ...s, [key]: res.remaining }));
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

  async function toggleShowTask() {
    const next = !showTask;
    setShowTaskState(next);
    try {
      await requestJSON('/api/buddies/privacy', { method: 'POST', body: { showTask: next } });
    } catch (err) {
      setShowTaskState(!next);
      setError(err.message);
    }
  }

  function restOf(buddy, kind) {
    const v = nudgeState[`${buddy.id}#${kind}`];
    return v === undefined ? null : v;
  }

  return (
    <>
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
          <div className="buddy-list">
            {data.conversations.map((b) => {
              const pokeRest = restOf(b, 'poke');
              const likeRest = restOf(b, 'like');
              const pokeDone = pokeRest !== null && pokeRest <= 0;
              const likeDone = likeRest !== null && likeRest <= 0;

              return (
                <div className="buddy-card" key={b.id}>
                  <div className="buddy-top">
                    <Link href={`/me/buddies/${b.userId}/profile`} className="buddy-ava-wrap">
                      <Avatar name={b.name} src={b.avatar} size={40} />
                      {b.unread > 0 && (
                        <span className="chat-badge">{b.unread > 99 ? '99+' : b.unread}</span>
                      )}
                    </Link>

                    <div className="buddy-info">
                      <div className="buddy-name-row">
                        {/* 名字和头像都能点进主页 */}
                        <Link href={`/me/buddies/${b.userId}/profile`} className="buddy-name">
                          {b.name}
                        </Link>
                        {b.streak > 0 && (
                          <span className={`buddy-streak ${b.streak >= 7 ? 'hot' : ''}`}>
                            连续 {b.streak} 天
                          </span>
                        )}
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
                          {b.total > 0 ? `今天还没开始 · 共 ${b.total} 项` : '今天没有安排'}
                        </p>
                      )}

                      {/* 只有对方开了隐私开关才会有值 */}
                      {b.lastTask && <p className="buddy-recent">刚完成：{b.lastTask}</p>}

                      {b.lastAt && (
                        <p className="buddy-when">最近一次打卡 {timeAgo(b.lastAt)}</p>
                      )}
                    </div>
                  </div>

                  <div className="buddy-actions">
                    <Link
                      className="nudge-btn"
                      href={`/me/buddies/${b.userId}/profile`}
                    >
                      主页
                    </Link>

                    <button
                      type="button"
                      className={`nudge-btn ${pokeDone ? 'spent' : ''}`}
                      disabled={!!busy || pokeDone}
                      onClick={() => nudge(b, 'poke')}
                      title={pokeDone ? '今天已经拍过 3 次了' : '拍一拍'}
                    >
                      👋 拍一拍
                      {pokeRest !== null && pokeRest > 0 && (
                        <span className="nudge-rest">{pokeRest}</span>
                      )}
                    </button>

                    <Link className="nudge-btn solid" href={`/me/buddies/${b.userId}`}>
                      聊天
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

      {/* 隐私开关 */}
      <div className="card inbox-block">
        <p className="setting-label" style={{ marginTop: 0 }}>隐私</p>
        <label className="privacy-row">
          <span>
            <span className="privacy-title">让搭子看到我刚完成的任务</span>
            <span className="privacy-desc">
              打开后对方能看到任务名称（如「整理第 3 章错题」）；关掉只显示数量和时长。
            </span>
          </span>
          <input type="checkbox" checked={showTask} onChange={toggleShowTask} />
        </label>
      </div>
    </>
  );
}