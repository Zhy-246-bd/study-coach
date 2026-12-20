'use client';

import { useEffect, useRef, useState } from 'react';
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
  const boxRef = useRef(null);

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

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
   * 双击头像拍一拍（微信的做法）。
   *
   * 自己双击自己的头像 = 自己拍了拍自己，对方也会看到；
   * 双击对方头像 = 拍了拍对方。
   */
  function onAvatarDouble(kind) {
    nudge(kind);
  }

  return (
    <div className="chat">
      <div className="chat-box buddy-thread" ref={boxRef}>
        {messages.length === 0 && (
          <p className="buddy-empty">还没聊过。双击头像可以拍一拍。</p>
        )}

        {messages.map((m) => {
          const mine = m.from_id === meId;
          const kind = m.kind || 'text';

          // 拍一拍 / 点赞不画气泡，居中显示一行灰字（微信的做法）
          if (kind === 'poke' || kind === 'like') {
            return (
              <div className="nudge-line" key={m.id}>
                {mine ? '你' : buddyName}
                {kind === 'poke' ? ' 拍了拍 ' : ' 给 '}
                {mine ? buddyName : '你'}
                {kind === 'like' ? ' 点了个赞' : ''}
              </div>
            );
          }

          return (
            <div key={m.id} className={`msg ${mine ? 'me' : 'pet'}`}>
              <span
                className="msg-ava"
                onDoubleClick={() => onAvatarDouble(mine ? 'poke' : 'poke')}
                title="双击拍一拍"
                role="button"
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
