'use client';

import { useEffect, useRef, useState } from 'react';
import { postJSON } from '@/lib/fetcher';

const SUGGEST = [
  '任务太多了，轻松一点',
  '我每天只有一小时',
  '我想加一个复习计划',
  '我的四级薄弱点变成听力了',
];

export default function ChatClient() {
  const [messages, setMessages] = useState([
    { role: 'pet', text: '我在。有事直接说，改完你能撤销。想加计划的话，把情况跟我说清楚就行，也可以直接发课件给我。' },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [undo, setUndo] = useState(null);
  const [planDraft, setPlanDraft] = useState(null);
  const [missing, setMissing] = useState([]);
  const [uploading, setUploading] = useState(false);
  const boxRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, undo]);

  function buildHistory() {
    return messages
      .filter((m) => m.role === 'user' || m.role === 'pet')
      .slice(-6)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text }));
  }

  /** 服务端每次都会带回最新的计划草稿和还缺什么 */
  function applyResponse(res) {
    const d = res?.draft && typeof res.draft === 'object' ? res.draft : {};
    setPlanDraft(Object.keys(d).length ? d : null);
    setMissing(Array.isArray(res?.missing) ? res.missing : []);
  }

  async function send(text, extra = {}) {
    const msg = (text ?? input).trim();
    if (!msg || busy || uploading) return;

    setInput('');
    setBusy(true);
    setPending(null);
    setUndo(null);
    const history = buildHistory();
    setMessages((m) => [...m, { role: 'user', text: msg }]);

    try {
      const res = await postJSON('/api/pet/chat', {
        message: msg,
        history,
        draft: planDraft || undefined,
        syllabus: extra.syllabus || undefined,
      });
      applyResponse(res);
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

  /** 上传课件：先解析出大纲，再把大纲作为 syllabus 发给卷卷 */
  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length || busy || uploading) return;

    setBusy(true);
    setUploading(true);
    setPending(null);
    setUndo(null);
    setMessages((m) => [...m, { role: 'user', text: `📎 ${files.map((f) => f.name).join('、')}` }]);

    try {
      const fd = new FormData();
      for (const f of files) fd.append('file', f);

      const res = await fetch('/api/parse-file', { method: 'POST', body: fd }).then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok || data.error) throw new Error(data.error || '课件解析失败');
        return data;
      });

      const outlineText = (res.outlineText || (res.outline || []).join('\n')).trim();
      if (!outlineText) throw new Error('没从课件里读出章节，可以把目录直接打字发给我。');

      const count = res.count ?? res.outline?.length ?? 0;
      setMessages((m) => [
        ...m,
        { role: 'note', text: `已读取课件：${files.map((f) => f.name).join('、')}（${count} 条大纲）` },
      ]);

      const r = await postJSON('/api/pet/chat', {
        message: `我把课件发给你了：${files.map((f) => f.name).join('、')}。`,
        history: buildHistory(),
        draft: planDraft || undefined,
        syllabus: outlineText,
      });
      applyResponse(r);
      setMessages((m) => [...m, { role: 'pet', text: r.reply }]);
      if (r.summary) setPending(r);
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message || '课件没读出来' }]);
    } finally {
      setBusy(false);
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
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
      if (pending.action?.type === 'create_plan') {
        // 建完了，草稿清空，下一份重新收集
        setPlanDraft(null);
        setMissing([]);
      }
      setPending(null);
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  function cancelPending() {
    if (pending?.action?.type === 'create_plan') {
      setPlanDraft(null);
      setMissing([]);
    }
    setPending(null);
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
        {messages.map((m, i) =>
          m.role === 'note' ? (
            <div key={i} className="chat-notice">
              {m.text}
            </div>
          ) : (
            <div key={i} className={`bubble ${m.role === 'user' ? 'me' : 'pet'}`}>
              {m.text}
            </div>
          ),
        )}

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
              <button className="buddy-btn" type="button" onClick={cancelPending} disabled={busy}>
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
            <button key={s} type="button" className="chip" onClick={() => send(s)} disabled={busy}>
              {s}
            </button>
          ))}
        </div>
      )}

      {/* 课件上传 + 建计划进度提示 */}
      <div className="chat-tools">
        <button
          type="button"
          className="chip"
          onClick={() => fileRef.current?.click()}
          disabled={busy || uploading}
        >
          {uploading ? '正在读课件…' : '📎 发课件（.pptx / .pdf）'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".pptx,.pdf"
          multiple
          hidden
          onChange={(e) => uploadFiles(e.target.files)}
        />
        {planDraft && missing.length > 0 && (
          <span className="chat-notice">建计划还差：{missing.join('、')}</span>
        )}
      </div>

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
          disabled={busy || uploading}
        />
        <button className="primary" type="submit" disabled={busy || uploading || !input.trim()}>
          发送
        </button>
      </form>
    </div>
  );
}