'use client';

import { useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

/**
 * 隐私开关：是否让搭子看到我刚完成的任务。
 *
 * 放在设置页里（不放搭子页），因为它是账号级设置，
 * 和"我允不允许给别人看"有关，不应该躺在某个功能页底部。
 */
export default function PrivacyToggle({ initial }) {
  const [on, setOn] = useState(!!initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function toggle() {
    if (busy) return;
    const next = !on;
    setOn(next); // 先改界面，失败再改回来
    setBusy(true);
    setError('');
    try {
      await requestJSON('/api/buddies/privacy', { method: 'POST', body: { showTask: next } });
    } catch (err) {
      setOn(!next);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className="privacy-row">
        <span>
          <span className="privacy-title">让搭子看到我刚完成的任务</span>
          <span className="privacy-desc">
            打开后对方能看到任务名称（如「整理第 3 章错题」）；关掉只显示数量和时长。
          </span>
        </span>
        <input type="checkbox" checked={on} onChange={toggle} disabled={busy} />
      </label>
      {error && <div className="error-inline">{error}</div>}
    </>
  );
}