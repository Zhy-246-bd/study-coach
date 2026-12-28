'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchDeduped } from '@/lib/fetch-dedupe';
import { usePathname } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';

/**
 * 自习条：跟着全站走的悬浮控件。
 *
 * 参照 Timing 自习室：
 *   - 没在学时是一个小按钮，点一下就进去
 *   - 在学时变成一条计时条，显示已学多久，可以随时结束
 *   - 每分钟给服务端发一次心跳，忘了点结束时 3 小时自动过期
 *   - 结束时弹一个小结
 *
 * 计时靠「开始时刻 + 当前时间」算，不靠 setInterval 累加——
 * 切后台再回来，时间不会停，也不会因为定时器被节流而变慢。
 */
export default function StudyBar() {
  const [session, setSession] = useState(null);
  const [todayMinutes, setTodayMinutes] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  /** 正在自习的搭子：[{ name, minutes }]，最多取前三个人 */
  const [mates, setMates] = useState([]);
  const pingRef = useRef(null);
  const path = usePathname() || '/';

  // 初次进入：先用上次缓存立刻显示，再后台问服务端（换页/刷新不该丢状态）
  useEffect(() => {
    let alive = true;
    // 缓存：上次的 session / todayMinutes，先画出来，别让按钮等 16 秒
    try {
      const raw = localStorage.getItem('study_session_cache');
      if (raw) {
        const c = JSON.parse(raw);
        if (c && typeof c === 'object') {
          setSession(c.session || null);
          setTodayMinutes(Number(c.todayMinutes) || 0);
          setReady(true);
        }
      }
    } catch { /* 忽略 */ }

    fetch('/api/study-session')
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        setSession(d?.session || null);
        setTodayMinutes(d?.todayMinutes || 0);
        try {
          localStorage.setItem('study_session_cache', JSON.stringify({
            session: d?.session || null,
            todayMinutes: d?.todayMinutes || 0,
          }));
        } catch { /* 忽略 */ }
      })
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  // 每秒刷新一次显示（只在有会话时才跑）
  useEffect(() => {
    if (!session) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [session]);

  // 每分钟心跳
  useEffect(() => {
    if (!session) return undefined;
    const ping = async () => {
      try {
        await postJSON('/api/study-session', { action: 'ping' });
      } catch {
        /* 心跳失败不打扰用户，下次再试 */
      }
    };
    pingRef.current = setInterval(ping, 60_000);
    return () => clearInterval(pingRef.current);
  }, [session]);

  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', { action: 'start' });
      setSession(res.session);
      setNow(Date.now());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const end = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', { action: 'end' });
      setSession(null);
      setTodayMinutes(res.todayMinutes || 0);
      if (res.summary) setSummary(res.summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // 自习中：每 30 秒看一下有哪些搭子也在学
  useEffect(() => {
    if (!session) {
      setMates([]);
      return undefined;
    }

    let alive = true;
    const check = async () => {
      // 页面在后台就不拉了，回来再拉
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetchDeduped('/api/buddies');
        if (!alive) return;
        const list = (res?.buddies || [])
          .filter((b) => b.studying)
          .map((b) => ({ name: b.name, minutes: b.studying.minutes }));
        setMates(list);
      } catch {
        /* 拿不到就当作没人在学，不打扰 */
      }
    };

    check();
    const t = setInterval(check, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [session]);

  // 别的地方（比如今天页）也能触发开始
  useEffect(() => {
    const onStart = () => start();
    window.addEventListener('study:start', onStart);
    return () => window.removeEventListener('study:start', onStart);
  }, [start]);

  // 别的地方（比如搭子页的"我也开始"）已经开始了，这里同步一下状态，
  // 不然底部还显示"开始自习"，点了会重复开一个会话
  useEffect(() => {
    const onStarted = async () => {
      try {
        const d = await fetch('/api/study-session').then((r) => r.json());
        setSession(d?.session || null);
        setNow(Date.now());
      } catch {
        /* 拿不到就算了 */
      }
    };
    window.addEventListener('study:started', onStarted);
    return () => window.removeEventListener('study:started', onStarted);
  }, []);

  if (!ready) return null;
  // 专注页里有自己的控制，不再叠加一条；
  // 新建计划页要填表单，底部浮条会盖住输入框
  if (path.startsWith('/focus') || path === '/new' || path.startsWith('/edit') || path.startsWith('/me/settings') || path === '/plans' || path.startsWith('/plans/') || path === '/me' || path === '/') return null;

  const elapsed = session ? Math.max(0, Math.floor((now - new Date(session.startedAt).getTime()) / 1000)) : 0;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');

  // 点条子进专注页，不直接开始——专注页里才是完整的学习空间
  const openFocus = () => {
    window.location.href = '/focus';
  };

  return (
    <>
      {error && (
        <div className="study-toast err" role="alert" onClick={() => setError('')}>
          {error}
        </div>
      )}

      {session ? (
        <div className={`study-bar on${path === '/' ? ' home' : ''}`}>
          <button type="button" className="sb-main" onClick={openFocus} title="进入专注页">
            <span className="sb-dot" aria-hidden />
            <span className="sb-time">{mm}:{ss}</span>
            <span className="sb-label">自习中</span>
            {/* 有人一起学的时候把名字带上，这是"一起"的关键 */}
            {mates.length > 0 && (
              <span className="sb-mates">
                {mates.length === 1
                  ? `${mates[0].name} 也在学`
                  : `还有 ${mates.length} 个人在学`}
              </span>
            )}
          </button>
          <button type="button" className="sb-end" onClick={end} disabled={busy}>
            {busy ? '…' : '结束'}
          </button>
        </div>
      ) : (
        <button type="button" className={`study-bar idle${path === '/' ? ' home' : ''}`} onClick={openFocus}>
          <span className="sb-icon" aria-hidden />
          <span className="sb-label">开始自习</span>
          {todayMinutes > 0 && <span className="sb-today">今天 {todayMinutes} 分钟</span>}
        </button>
      )}

      {summary && (
        <div className="sheet-mask" onClick={() => setSummary(null)} role="presentation">
          <div className="sheet summary-sheet" onClick={(e) => e.stopPropagation()}>
            <p className="summary-title">
              {summary.tooShort ? '这一分钟还没坐满' : `这次学了 ${summary.minutes} 分钟`}
            </p>
            <p className="summary-sub">
              {summary.tooShort
                ? '不算进今天，重新开始就行'
                : summary.tasksDone > 0
                  ? `期间完成 ${summary.tasksDone} 项`
                  : '坐着也算数，下次试试做一项'}
            </p>
            {todayMinutes > 0 && (
              <p className="summary-today">今天累计 {todayMinutes} 分钟</p>
            )}
            <button type="button" className="primary summary-ok" onClick={() => setSummary(null)}>
              好
            </button>
          </div>
        </div>
      )}
    </>
  );
}