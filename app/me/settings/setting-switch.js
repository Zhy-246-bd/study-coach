'use client';

import { useState } from 'react';
import { postJSON } from '@/lib/fetcher';

/**
 * 单个布尔设置开关（隐私项用）。
 * 改完立刻 POST /api/settings，失败回滚。
 */
export default function SettingSwitch({ field, initial }) {
  const [on, setOn] = useState(!!initial);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    const next = !on;
    setOn(next);
    setBusy(true);
    try {
      await postJSON('/api/settings', { [field]: next });
    } catch {
      setOn(!next);
    } finally {
      setBusy(false);
    }
  }

  return <input type="checkbox" checked={on} onChange={toggle} disabled={busy} />;
}
