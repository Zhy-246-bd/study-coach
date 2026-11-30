'use client';

import { useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/fetcher';

const QUICK = ['还差一项啦', '我先开始了', '今天一起加油', '歇会儿吧', '你进度好快'];

export default function BuddyChat({ buddyId, meId, initial }) {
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

  return (
    <div className="chat">
      <div className="chat-box buddy-thread" ref={boxRef}>
        {messages.length === 0 && (
          <p className="buddy-empty">还没有消息。说句话，或者点下面的短语。</p>
        )}

        {messages.map((m) => {
          const mine = m.from_id === meId;
          return (
            <div key={m.id} className={`msg ${mine ? 'me' : 'pet'}`}>
              <span className={`avatar ${mine ? 'me' : 'buddy'}`} aria-hidden />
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
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 200))}
          placeholder="跟搭子说点什么…"
          disabled={busy}
        />
        <button className="primary" type="submit" disabled={busy || !text.trim()}>
          发送
        </button>
      </form>
    </div>
  );
}
