'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Avatar from '@/app/components/avatar';

/**
 * 现在在学：搭子页顶部的一块。
 *
 * 只显示"此刻正在自习"的搭子，没有就整块不出现——
 * 空着摆一堆灰色头像是最没用的设计。
 *
 * 每 30 秒刷新一次；自己点"我也开始"就进入自习。
 */
export default function StudyingNow({ initial }) {
  const [list, setList] = useState(initial || []);
  const [busy, setBusy] = useState(false);
  const [selfStudying, setSelfStudying] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch('/api/buddies').then((r) => r.json());
        if (!alive) return;
        setList(
          (res?.buddies || [])
            .filter((b) => b.studying)
            .map((b) => ({ userId: b.userId, name: b.name, avatar: b.avatar, minutes: b.studying.minutes })),
        );
      } catch {
        /* 拿不到就保持原样 */
      }
    };
    const t = setInterval(check, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    fetch('/api/study-session')
      .then((r) => r.json())
      .then((d) => setSelfStudying(!!d?.session))
      .catch(() => {});
  }, []);

  async function join() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch('/api/study-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      setSelfStudying(true);
      // 通知底部的自习条：已经开始了，别再显示"开始自习"
      window.dispatchEvent(new CustomEvent('study:started'));
    } catch {
      /* 失败就让用户再点一次 */
    } finally {
      setBusy(false);
    }
  }

  async function inviteCoStudy(userId) {
    if (busy) return;
    setBusy(userId);
    try {
      await fetch(`/api/buddies/${userId}/costudy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'invite' }),
      });
    } catch { /* 失败可再点 */ } finally {
      setBusy('');
    }
  }
  if (list.length === 0) return null;

  return (
    <div className="card studying-now">
      <div className="sn-head">
        <span className="sn-title">现在在学</span>
        {!selfStudying && (
          <button type="button" className="sn-join" onClick={join} disabled={busy}>
            {busy ? '…' : '我也开始'}
          </button>
        )}
        {selfStudying && <span className="sn-self">你也在学</span>}
      </div>

      <div className="sn-list">
        {list.map((b) => (
          <div className="sn-item" key={b.userId}>
            <Link
              className="sn-link"
              href={`/me/buddies/${b.userId}/profile`}
              style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, textDecoration: 'none', color: 'inherit' }}
            >
              <Avatar name={b.name} src={b.avatar} size={30} />
              <span className="sn-name">{b.name}</span>
              <span className="sn-minutes">{b.minutes} 分钟</span>
              <span className="sn-dot" aria-hidden />
            </Link>
            <button
              type="button"
              className="sn-join"
              disabled={busy === b.userId}
              onClick={() => inviteCoStudy(b.userId)}
              title="邀请对方一起自习"
            >
              {busy === b.userId ? '…' : '一起'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}