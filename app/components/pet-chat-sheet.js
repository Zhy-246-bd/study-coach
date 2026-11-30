'use client';

import { useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/fetcher';

export default function PetChatSheet({ open, onClose, myAvatar = '' }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [undo, setUndo] = useState(null);
  const boxRef = useRef(null);

  // 打开时看看有没有还能撤销的改动（存在本地，关掉也能恢复）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const saved = JSON.parse(localStorage.getItem('pet_undo') || 'null');
        if (!saved?.planId) return;
        const res = await fetch(`/api/pet/undo?planId=${saved.planId}`).then((r) => r.json());
        if (cancelled) return;
        if (res?.available) setUndo(saved);
        else localStorage.removeItem('pet_undo');
      } catch {
        /* 忽略 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (messages.length > 0) return;
    try {
      const saved = JSON.parse(localStorage.getItem('pet_chat_msgs') || 'null');
      if (Array.isArray(saved) && saved.length) {
        setMessages(saved);
        return;
      }
    } catch {
      /* 忽略 */
    }
    setMessages([{ role: 'pet', text: '我在。有事直接说，改完能撤销。' }]);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      if (messages.length > 1) {
        localStorage.setItem('pet_chat_msgs', JSON.stringify(messages.slice(-30)));
      }
    } catch {
      /* 忽略 */
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, undo, open]);

  if (!open) return null;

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

      if (res.autoApply) {
        setMessages((m) => [
          ...m,
          { role: 'pet', text: res.action.type === 'create_plan' ? '等我一下，正在排…' : '好，我改一下…' },
        ]);
        const r = await postJSON('/api/pet/act', { planId: res.target?.id, action: res.action });
        setMessages((m) => [...m, { role: 'pet', text: r.message }]);
        const entry = {
          planId: r.planId || res.target?.id,
          summary: res.summary,
          kind: res.action.type,
        };
        setUndo(entry);
        try {
          if (entry.kind === 'set_daily_hours') {
            localStorage.setItem('pet_undo', JSON.stringify(entry));
          }
        } catch {
          /* 忽略 */
        }
      } else if (res.summary) {
        setPending(res);
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function act(action, planId, okText, planIds) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await postJSON('/api/pet/act', { planId, planIds, action });
      setMessages((m) => [...m, { role: 'pet', text: r.message || okText }]);
      setPending(null);
      setUndo(null);
      try {
        localStorage.removeItem('pet_undo');
      } catch {
        /* 忽略 */
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-mask" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="和卷卷说话">
        <div className="sheet-head">
          <span>卷卷</span>
          <button type="button" className="sheet-close" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="sheet-body" ref={boxRef}>
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role === 'user' ? 'me' : 'pet'}`}>
              {m.role === 'user' ? (
                myAvatar ? (
                  <img className="avatar" src={myAvatar} alt="" />
                ) : (
                  <span className="avatar me" aria-hidden />
                )
              ) : (
                <img className="avatar" src="/pet-avatar.png" alt="" />
              )}
              <div className={`bubble ${m.role === 'user' ? 'me' : 'pet'}`}>{m.text}</div>
            </div>
          ))}

          {undo && (
            <div className="action-card">
              <p className="action-text">{undo.summary}</p>
              <div className="action-btns">
                <button
                  className="buddy-btn"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    act(
                      { type: undo.kind === 'create_plan' ? 'delete_plan' : 'undo' },
                      undo.planId,
                      '已撤销',
                    )
                  }
                >
                  撤销
                </button>
              </div>
            </div>
          )}

          {pending && (
            <div className="action-card">
              <p className="action-text">{pending.summary}</p>
              <div className="action-btns">
                <button className="buddy-btn" type="button" onClick={() => setPending(null)} disabled={busy}>
                  {pending.action?.type === 'undo' ? '不用了' : '算了'}
                </button>
                <button
                  className="buddy-btn ok"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    act(
                      pending.action,
                      pending.target?.id,
                      '好了',
                      pending.targets?.map((t) => t.id),
                    )
                  }
                >
                  {busy ? '处理中…' : pending.action?.type === 'undo' ? '撤销' : '确认'}
                </button>
              </div>
            </div>
          )}
        </div>

        <form
          className="sheet-input"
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
    </div>
  );
}
