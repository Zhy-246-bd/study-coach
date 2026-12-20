'use client';

import { useState } from 'react';
import { postJSON } from '@/lib/fetcher';

const PRESETS = [1, 2, 3, 4, 6, 8];

/**
 * 全局每日总预算。
 *
 * 为什么需要它：一个人可能同时跑"高数 + 英语 + 驾照"三个计划，
 * 每个计划各排 1 小时，加起来就是 3 小时。这个值告诉系统
 * "我一天总共只有这么多时间"，创建新计划时会据此提示冲突。
 */
export default function BudgetSetting({ initial }) {
  const [value, setValue] = useState(initial ?? 3);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save(next) {
    if (busy) return;
    const v = Number(next);
    if (!Number.isFinite(v) || v < 0.5 || v > 16) {
      setMsg('要在 0.5–16 小时之间');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const r = await postJSON('/api/settings/budget', { hours: v });
      setValue(r.budget);
      setMsg(`已设为每天 ${r.budget} 小时`);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="budget-setting">
      <p className="setting-label">每天总共能学多久</p>
      <p className="setting-note">
        所有计划加起来的上限。创建新计划时会检查会不会超。
      </p>

      <div className="budget-row">
        {PRESETS.map((p) => (
          <button
            type="button"
            key={p}
            className={`budget-chip ${Number(value) === p ? 'on' : ''}`}
            onClick={() => save(p)}
            disabled={busy}
          >
            {p}h
          </button>
        ))}
      </div>

      <div className="budget-custom">
        <input
          type="number"
          step="0.5"
          min="0.5"
          max="16"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => save(value)}
        />
        <span>小时 / 天</span>
      </div>

      {msg && <p className="setting-note">{msg}</p>}
    </div>
  );
}