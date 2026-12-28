'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';
import Avatar from '@/app/components/avatar';

const QUICK = ['还差一项啦', '我先开始了', '开搞', '歇会儿吧', '你进度好快'];

export default function BuddyChat({
  buddyId,
  meId,
  initial,
  myAvatar = '',
  buddyAvatar = '',
  buddyName = '对方',
  myName = '我',
}) {
  const [messages, setMessages] = useState(initial || []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [co, setCo] = useState({ coStudy: null, pending: [], outgoing: [] });
  const [coBusy, setCoBusy] = useState('');
  const boxRef = useRef(null);
  const router = useRouter();
  // 单击要等一会儿，确认不是双击再跳主页
  const clickTimer = useRef(null);

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  /** 拉和这个搭子的一起自习状态（发起的邀请 / 收到的邀请 / 进行中） */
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
      /* 忽略 */
    }
  }

  useEffect(() => {
    loadCo();
    const timer = setInterval(loadCo, 5000);
    return () => clearInterval(timer);
  }, []);

  /** 回应 / 结束 / 取消一起自习邀请 */
  async function coAction(action, inviteId) {
    if (coBusy) return;
    setCoBusy(action);
    setError('');
    try {
      const body = action === 'invite' ? { action } : { action, inviteId };
      await postJSON(`/api/buddies/${buddyId}/costudy`, body);
      await loadCo();
    } catch (err) {
      setError(err.message);
    } finally {
      setCoBusy('');
    }
  }

  // 每 4 秒拉一次新消息
  useEffect(() => {
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/buddies/${buddyId}/messages`).then((r) => r.json());
        if (!alive || !res?.messages) return;
        setMessages((prev) => (res.messages.length !== prev.length ? res.messages : prev));
      } catch {
        /* 忽略 */
      }
    }, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [buddyId]);

  async function send(value) {
    const msg = (value ?? text).trim();
    if (!msg || busy) return;
    setBusy(true);
    setError('');
    setText('');
    try {
      const res = await postJSON(`/api/buddies/${buddyId}/messages`, { text: msg });
      setMessages(res.messages || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  /** 拍一拍 / 点赞：像微信一样作为系统提示出现在对话里 */
  async function nudge(kind) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON(`/api/buddies/${buddyId}/nudge`, { kind });
      setMessages(res.messages || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  /**
   * 单击头像进主页；双击头像拍一拍（微信的做法）。
   * 单击延迟 260ms 触发，双击时取消跳转。
   */
  function onAvatarClick(mine) {
    if (clickTimer.current) return;
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      router.push(mine ? '/me/profile/me' : `/me/buddies/${buddyId}/profile`);
    }, 260);
  }

  function onAvatarDouble() {
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    nudge('poke');
  }

  const active = co.coStudy;
  const activeForThis = active && (active.from_id === buddyId || active.to_id === buddyId);
  const incoming = (co.pending || []).find((p) => p.fromId === buddyId);
  const outgoing = (co.outgoing || []).find((o) => o.toId === buddyId);

  return (
    <div className="chat">
      {(activeForThis || incoming || outgoing) && (
        <div className="chat-costudy">
          {activeForThis && (
            <div className="costudy-row">
              <span className="pt-main">正在和 {buddyName} 一起自习</span>
              <button
                className="nudge-btn"
                type="button"
                disabled={!!coBusy}
                onClick={() => coAction('end', active.id)}
              >
                {coBusy === 'end' ? '…' : '结束'}
              </button>
            </div>
          )}
          {incoming && (
            <div className="costudy-row">
              <span className="pt-main">{buddyName} 邀请你一起自习</span>
              <button
                className="nudge-btn"
                type="button"
                disabled={!!coBusy}
                onClick={() => coAction('decline', incoming.id)}
              >
                婉拒
              </button>
              <button
                className="nudge-btn solid"
                type="button"
                disabled={!!coBusy}
                onClick={() => coAction('accept', incoming.id)}
              >
                {coBusy === 'accept' ? '…' : '接受'}
              </button>
            </div>
          )}
          {outgoing && (
            <div className="costudy-row">
              <span className="pt-quiet">已邀请 {buddyName} 一起自习，等对方回应</span>
              <button className="nudge-btn" type="button" disabled={!!coBusy} onClick={loadCo}>
                刷新
              </button>
              <button
                className="nudge-btn"
                type="button"
                disabled={!!coBusy}
                onClick={() => coAction('cancel', outgoing.id)}
              >
                {coBusy === 'cancel' ? '…' : '取消邀请'}
              </button>
            </div>
          )}
        </div>
      )}
      <div className="chat-box buddy-thread" ref={boxRef}>
        {messages.length === 0 && (
          <p className="buddy-empty">还没聊过。点对方头像看主页，双击头像拍一拍。</p>
        )}

        {messages.map((m) => {
          const mine = m.from_id === meId;
          const kind = m.kind || 'text';

          // 拍一拍 / 点赞 / 一起自习邀请不画气泡，居中显示一行灰字（微信的做法）
          if (kind === 'poke' || kind === 'like' || kind === 'study') {
            return (
              <div className="nudge-line" key={m.id}>
                {kind === 'study' ? (
                  mine ? `你 邀请 ${buddyName} 一起自习` : `${buddyName} 邀请你一起自习`
                ) : (
                  <>
                    {mine ? '你' : buddyName}
                    {kind === 'poke' ? ' 拍了拍 ' : ' 给 '}
                    {mine ? buddyName : '你'}
                    {kind === 'like' ? ' 点了个赞' : ''}
                  </>
                )}
              </div>
            );
          }

          return (
            <div key={m.id} className={`msg ${mine ? 'me' : 'pet'}`}>
              <span
                className="msg-ava"
                onClick={() => onAvatarClick(mine)}
                onDoubleClick={onAvatarDouble}
                title="点头像看主页，双击拍一拍"
                role="button"
                style={{ cursor: 'pointer' }}
              >
                <Avatar
                  name={mine ? myName : buddyName}
                  src={mine ? myAvatar : buddyAvatar}
                  size={34}
                />
              </span>
              <div className={`bubble ${mine ? 'me' : 'pet'}`}>{m.text}</div>
            </div>
          );
        })}
      </div>

      {messages.length < 3 && (
        <div className="chat-suggest">
          {QUICK.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => send(q)} disabled={busy}>
              {q}
            </button>
          ))}
        </div>
      )}

      {error && <div className="error-inline">{error}</div>}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <button
          className="nudge-inline"
          type="button"
          onClick={() => nudge('poke')}
          disabled={busy}
          title="拍一拍"
        >
          拍
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 200))}
          placeholder="说点什么"
          disabled={busy}
        />
        <button className="primary" type="submit" disabled={busy || !text.trim()}>
          发送
        </button>
      </form>
    </div>
  );
}
