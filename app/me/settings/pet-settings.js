'use client';

import { useEffect, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

/**
 * 卷卷设置（Web 端）：
 *   主动提醒 / 免打扰时段 / 悬浮显示 / AI 记忆 / 查看与清空记忆
 */
const HOURS = Array.from({ length: 24 }, (_, i) => i);

export default function PetSettings({ initial, memory }) {
  const [s, setS] = useState(initial || {});
  const [mem, setMem] = useState(memory || { enabled: true, memories: [], quiet: { start: 23, end: 7 } });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [pendingPatch, setPendingPatch] = useState(null);
  const [showMem, setShowMem] = useState(false);

  async function save(patch) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    setSaveErr('');
    setPendingPatch(null);
    try {
      const r = await requestJSON('/api/settings', { method: 'POST', body: patch });
      setS(r.settings || {});
      // 设置变了，卷卷/自习条的本地缓存要作废，否则新设置最多 5 分钟才生效
      try {
        localStorage.removeItem('pet_cache_v1');
        localStorage.removeItem('study_session_cache');
      } catch { /* 忽略 */ }
      setMsg('已保存 ✓');
      setTimeout(() => setMsg(''), 1800);
    } catch (err) {
      setSaveErr(err.message || '保存失败');
      setPendingPatch(patch);
    } finally {
      setBusy(false);
    }
  }

  async function forgetOne(id) {
    if (busy) return;
    setBusy(true);
    try {
      await requestJSON('/api/pet/memory', { method: 'POST', body: { forget: id } });
      setMem((m) => ({ ...m, memories: m.memories.filter((x) => x.id !== id) }));
    } catch (err) {
      setMsg(err.message || '删除失败');
    } finally {
      setBusy(false);
    }
  }

  async function forgetAll() {
    if (busy) return;
    setBusy(true);
    try {
      await requestJSON('/api/pet/memory', { method: 'POST', body: { forgetAll: true } });
      setMem((m) => ({ ...m, memories: [] }));
      setMsg('已清空记忆');
    } catch (err) {
      setMsg(err.message || '清空失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className="privacy-row">
        <span>
          <span className="privacy-title">主动提醒</span>
          <span className="privacy-desc">学得久了、该开始了会提醒你</span>
        </span>
        <input
          type="checkbox"
          checked={s.pet_proactive !== false}
          disabled={busy}
          onChange={(e) => save({ pet_proactive: e.target.checked })}
        />
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">免打扰时段</span>
          <span className="privacy-desc">这段时间内不主动提醒</span>
        </span>
        <span className="time-pick">
          <select
            value={s.pet_quiet_start ?? 23}
            disabled={busy}
            onChange={(e) => save({ pet_quiet_start: Number(e.target.value) })}
            aria-label="免打扰开始时间"
          >
            {HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
          <span className="time-sep">至</span>
          <select
            value={s.pet_quiet_end ?? 7}
            disabled={busy}
            onChange={(e) => save({ pet_quiet_end: Number(e.target.value) })}
            aria-label="免打扰结束时间"
          >
            {HOURS.map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
          </select>
        </span>
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">悬浮显示</span>
          <span className="privacy-desc">在首页、搭子页等显示；设置页和专注页会自动收起</span>
        </span>
        <input
          type="checkbox"
          checked={s.pet_float !== false}
          disabled={busy}
          onChange={(e) => save({ pet_float: e.target.checked })}
        />
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">AI 记忆</span>
          <span className="privacy-desc">让卷卷记住你的学习习惯</span>
        </span>
        <input
          type="checkbox"
          checked={s.pet_memory !== false}
          disabled={busy}
          onChange={(e) => {
            save({ pet_memory: e.target.checked });
            setMem((m) => ({ ...m, enabled: e.target.checked }));
          }}
        />
      </label>

      <div className="privacy-row" style={{ alignItems: 'flex-start' }}>
        <span>
          <span className="privacy-title">AI 记忆内容</span>
          <span className="privacy-desc">
            {mem.memories?.length ? `${mem.memories.length} 条` : '还没有记忆'}
          </span>
        </span>
        <button
          type="button"
          className="btn-ghost"
          disabled={busy}
          onClick={() => setShowMem((v) => !v)}
        >
          {showMem ? '收起' : '查看'}
        </button>
      </div>

      {showMem && (
        <div style={{ padding: '0 0 8px' }}>
          {mem.memories?.length === 0 && (
            <p className="setting-note">卷卷还没有记住什么。</p>
          )}
          {(mem.memories || []).map((m) => (
            <div key={m.id} className="privacy-row" style={{ padding: '6px 0' }}>
              <span>
                <span className="privacy-title" style={{ fontSize: 13 }}>{m.text}</span>
                <span className="privacy-desc">{m.label} · 权重 {m.weight}</span>
              </span>
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() => forgetOne(m.id)}
              >
                删除
              </button>
            </div>
          ))}
          {mem.memories?.length > 0 && (
            <button
              type="button"
              className="btn-ghost danger"
              disabled={busy}
              onClick={forgetAll}
              style={{ marginTop: 4 }}
            >
              清空全部记忆
            </button>
          )}
        </div>
      )}

      {mem.enabled === false && (
        <p className="setting-note">AI 记忆已关闭，卷卷不会记住新内容。</p>
      )}
      {msg && <div className="setting-note">{msg}</div>}
      {saveErr && (
        <div className="setting-note err">
          {saveErr}
          {pendingPatch && (
            <button type="button" className="retry-btn" onClick={() => save(pendingPatch)} disabled={busy}>
              重试
            </button>
          )}
        </div>
      )}
    </>
  );
}
