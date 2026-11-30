'use client';

import { useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/fetcher';

const SUGGEST = [
  '任务太多了，轻松一点',
  '我每天只有一小时',
  '我想加量',
  '我的四级薄弱点变成听力了',
];

export default function ChatClient() {
  const [messages, setMessages] = useState([
    { role: 'pet', text: '我在。有事直接说，改完你能撤销。' },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [undo, setUndo] = useState(null);
  const boxRef = useRef(null);

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, undo]);

  async function send(text) {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;

    setInput('');
    setBusy(true);
    setPending(null);
    setUndo(null);
    const history = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: msg }]);

    try {
      const res = await postJSON('/api/pet/chat', { message: msg, history });
      setMessages((m) => [...m, { role: 'pet', text: res.reply }]);

      // 调整任务量：直接生效，给撤销
      if (res.autoApply && res.action?.type === 'set_daily_hours') {
        const r = await postJSON('/api/pet/act', {
          planId: res.target?.id,
          action: res.action,
        });
        setMessages((m) => [...m, { role: 'pet', text: r.message }]);
        setUndo({ planId: res.target?.id, summary: res.summary, perf: res.perf });
      } else if (res.summary) {
        setPending(res);
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      const r = await postJSON('/api/pet/act', {
        planId: pending.target?.id,
        action: pending.action,
      });
      setMessages((m) => [...m, { role: 'pet', text: r.message }]);
      setPending(null);
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function doUndo() {
    if (!undo || busy) return;
    setBusy(true);
    try {
      const r = await postJSON('/api/pet/act', { planId: undo.planId, action: { type: 'undo' } });
      setMessages((m) => [...m, { role: 'pet', text: r.message }]);
      setUndo(null);
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-box" ref={boxRef}>
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role === 'user' ? 'me' : 'pet'}`}>
            {m.text}
          </div>
        ))}

        {undo && (
          <div className="action-card">
            <p className="action-text">{undo.summary}</p>
            <div className="action-btns">
              <button className="buddy-btn" type="button" onClick={doUndo} disabled={busy}>
                {busy ? '撤销中…' : '撤销'}
              </button>
            </div>
          </div>
        )}

        {pending && (
          <div className="action-card">
            <p className="action-title">要这么做吗？</p>
            <p className="action-text">{pending.summary}</p>
            <div className="action-btns">
              <button className="buddy-btn" type="button" onClick={() => setPending(null)} disabled={busy}>
                算了
              </button>
              <button className="buddy-btn ok" type="button" onClick={confirm} disabled={busy}>
                {busy ? '处理中…' : '确认'}
              </button>
            </div>
          </div>
        )}
      </div>

      {messages.length <= 2 && (
        <div className="chat-suggest">
          {SUGGEST.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="跟卷卷说点什么…"
          disabled={busy}
        />
        <button className="primary" type="submit" disabled={busy || !input.trim()}>
          发送
        </button>
      </form>
    </div>
  );
}
