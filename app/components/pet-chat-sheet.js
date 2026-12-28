'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';

const PREVIEW_TYPES = ['reschedule', 'trim_hours', 'trim_all', 'limit_today', 'mastered', 'skip_task', 'set_deadline'];

export default function PetChatSheet({ open, onClose, myAvatar = '' }) {
  const router = useRouter();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(null);
  const [pendingPreview, setPendingPreview] = useState(null);
  const [undo, setUndo] = useState(null);
  /** 建计划草稿：服务端每轮返回，下一轮原样带回去 */
  const [planDraft, setPlanDraft] = useState(null);
  const [missing, setMissing] = useState([]);
  const boxRef = useRef(null);
  const fileRef = useRef(null);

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
    setMessages([
      { role: 'pet', text: '我在。有事直接说，改完能撤销。想加计划的话，把情况跟我说清楚就行，也可以直接发课件给我。' },
    ]);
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
  }, [messages, pending, pendingPreview, undo, open]);

  if (!open) return null;

  function buildHistory() {
    return messages
      .filter((m) => m.role === 'user' || m.role === 'pet')
      .slice(-6)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text }));
  }

  /** 服务端每轮都带回最新的计划草稿和还缺什么 */
  function applyDraft(res) {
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
    setPendingPreview(null);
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
      applyDraft(res);
      setMessages((m) => [...m, { role: 'pet', text: res.reply }]);
      if (res.settingsChanged) router.refresh();

      if (res.autoApply) {
        setMessages((m) => [...m, { role: 'pet', text: '好，我改一下…' }]);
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
        router.refresh();
      } else if (res.preview && res.action && PREVIEW_TYPES.includes(res.action.type)) {
        // 计划调整类：先让用户看预览，确认后走 /api/pet/plan
        setPendingPreview(res);
      } else if (res.summary) {
        setPending(res);
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  /** 上传课件：先解析出大纲，再带着大纲发给卷卷 */
  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length || busy || uploading) return;

    setBusy(true);
    setUploading(true);
    setPending(null);
    setPendingPreview(null);
    setUndo(null);
    setMessages((m) => [...m, { role: 'user', text: `+ ${files.map((f) => f.name).join('、')}` }]);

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
      applyDraft(r);
      setMessages((m) => [...m, { role: 'pet', text: r.reply }]);
      if (r.preview && r.action && PREVIEW_TYPES.includes(r.action.type)) {
        setPendingPreview(r);
      } else if (r.summary) {
        setPending(r);
      }
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message || '课件没读出来' }]);
    } finally {
      setBusy(false);
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function act(action, planId, okText, planIds) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await postJSON('/api/pet/act', { planId, planIds, action });
      setMessages((m) => [...m, { role: 'pet', text: r.message || okText }]);
      if (action?.type === 'create_plan') {
        // 建完了，草稿清空，下一份重新收集
        setPlanDraft(null);
        setMissing([]);
      }
      setPending(null);
      setUndo(null);
      try {
        localStorage.removeItem('pet_undo');
      } catch {
        /* 忽略 */
      }
      router.refresh();
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  /** 确认计划调整预览（重排/减负/压今天/跳过/改截止） */
  async function applyPreview() {
    const res = pendingPreview;
    if (!res || busy) return;
    setBusy(true);
    try {
      const planId = res.preview?.planId || res.target?.id;
      const r = await postJSON('/api/pet/plan', {
        mode: 'apply',
        type: res.action?.type,
        planId,
        summary: res.summary || '',
        preview: res.preview,
      });
      setMessages((m) => [
        ...m,
        { role: 'pet', text: r.summary ? `改好了：${r.summary}` : '改好了。' },
      ]);
      setUndo({
        planId,
        actionId: r.actionId,
        summary: r.summary || res.summary,
        kind: res.action?.type,
      });
      setPendingPreview(null);
    } catch (err) {
      setMessages((m) => [...m, { role: 'pet', text: err.message }]);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  function cancelPreview() {
    setPendingPreview(null);
    setMessages((m) => [...m, { role: 'pet', text: '那就不改了。' }]);
  }

  /** 撤销一次预览类调整（pet_actions 里保存的原计划） */
  async function undoPreview(entry) {
    if (!entry?.actionId || busy) return;
    setBusy(true);
    try {
      await postJSON('/api/pet/plan', { mode: 'undo', actionId: entry.actionId });
      setMessages((m) => [...m, { role: 'pet', text: '已经撤销了。' }]);
      setUndo(null);
      router.refresh();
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
          {messages.map((m, i) =>
            m.role === 'note' ? (
              <div key={i} className="sheet-note">
                {m.text}
              </div>
            ) : (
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
            ),
          )}

          {undo && (
            <div className="action-card">
              <p className="action-text">{undo.summary}</p>
              <div className="action-btns">
                <button
                  className="buddy-btn"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    undo.actionId
                      ? undoPreview(undo)
                      : act(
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

          {pendingPreview && (
            <div className="action-card">
              <p className="action-title">要这么做吗？</p>
              <p className="action-text">{pendingPreview.summary}</p>
              {pendingPreview.preview?.diff?.changedDays > 0 && (
                <p className="action-text" style={{ color: 'var(--muted)', fontSize: '12.5px' }}>
                  会改动 {pendingPreview.preview.diff.changedDays} 天
                  {Number.isFinite(pendingPreview.preview.diff.hoursAfter)
                    ? `，每天约 ${pendingPreview.preview.diff.hoursBefore} → ${pendingPreview.preview.diff.hoursAfter} 小时`
                    : ''}
                </p>
              )}
              <div className="action-btns">
                <button className="buddy-btn" type="button" onClick={cancelPreview} disabled={busy}>
                  算了
                </button>
                <button className="buddy-btn ok" type="button" onClick={applyPreview} disabled={busy}>
                  {busy ? '处理中…' : '确认'}
                </button>
              </div>
            </div>
          )}

          {pending && (
            <div className="action-card">
              <p className="action-text">{pending.summary}</p>
              <div className="action-btns">
                <button className="buddy-btn" type="button" onClick={cancelPending} disabled={busy}>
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

        {/* 发课件 + 建计划进度 */}
        <div className="sheet-tools">
          <button
            type="button"
            className="sheet-attach"
            onClick={() => fileRef.current?.click()}
            disabled={busy || uploading}
          >
            {uploading ? '正在读课件…' : '+ 发课件'}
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
            <span className="sheet-hint">还差：{missing.join('、')}</span>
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
            placeholder="说点什么"
            disabled={busy || uploading}
          />
          <button className="primary" type="submit" disabled={busy || uploading || !input.trim()}>
            发送
          </button>
        </form>
      </div>
    </div>
  );
}