'use client';

import { useEffect, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

/**
 * 学习偏好设置（Web 端）。
 *
 * 和 Android 设置页共用 /api/settings：
 *   每日学习目标 / 学习提醒时间 / 专注时长 / 休息时长
 */
export default function StudyPrefs({ initial }) {
  const [s, setS] = useState(initial || {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [pendingPatch, setPendingPatch] = useState(null);

  async function save(patch) {
    if (busy) return;
    setBusy(true);
    setMsg('');
    setSaveErr('');
    setPendingPatch(null);
    try {
      const r = await requestJSON('/api/settings', { method: 'POST', body: patch });
      setS(r.settings || {});
      // 设置变了，本地缓存作废（专注时长/每日目标会影响自习条显示）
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

  const [remind, setRemind] = useState(s.remind_time || '09:00');
  useEffect(() => { setRemind(s.remind_time || '09:00'); }, [s.remind_time]);

  return (
    <>
      <label className="privacy-row">
        <span>
          <span className="privacy-title">每日学习目标</span>
          <span className="privacy-desc">一天最多学多久（小时），排计划时会参考</span>
        </span>
        <span className="num-unit">
          <input
            type="number"
            min="0.5"
            max="16"
            step="0.5"
            value={s.daily_budget ?? 3}
            disabled={busy}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) save({ daily_budget: v });
            }}
          />
          <span className="unit">小时</span>
        </span>
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">学习提醒</span>
          <span className="privacy-desc">每天这个时间提醒一次</span>
        </span>
        <input
          type="time"
          value={remind}
          disabled={busy}
          onChange={(e) => {
            setRemind(e.target.value);
            save({ remind_time: e.target.value });
          }}
        />
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">专注时长</span>
          <span className="privacy-desc">一次专注多少分钟（5–180）</span>
        </span>
        <span className="num-unit">
          <input
          type="number"
          min="5"
          max="180"
          step="5"
          value={s.focus_minutes ?? 25}
          disabled={busy}
          style={{ width: 80 }}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) save({ focus_minutes: v });
          }}
        />
          <span className="unit">分钟</span>
        </span>
      </label>

      <label className="privacy-row">
        <span>
          <span className="privacy-title">休息时长</span>
          <span className="privacy-desc">专注之后休息几分钟（1–60）</span>
        </span>
        <span className="num-unit">
          <input
          type="number"
          min="1"
          max="60"
          step="1"
          value={s.break_minutes ?? 5}
          disabled={busy}
          style={{ width: 80 }}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) save({ break_minutes: v });
          }}
        />
          <span className="unit">分钟</span>
        </span>
      </label>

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
