'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';
import { Ambience, SOUNDS } from '@/lib/ambience';

/**
 * 专注页：一个干净的自习空间。
 *
 * 设计意图：自习的时候不该看见任务列表、不该看见红点。
 * 屏幕上只留——现在几点、学了多久、还剩几项、谁也在学、结束。
 *
 * 背景是几套低饱和渐变，慢慢呼吸；环境音用 Web Audio 合成，
 * 不加载任何音频文件。
 */

const BACKDROPS = [
  { key: 'dawn', label: '晨雾' },
  { key: 'dusk', label: '暮色' },
  { key: 'forest', label: '林间' },
  { key: 'ink', label: '夜墨' },
];

function two(n) {
  return String(n).padStart(2, '0');
}

export default function FocusClient({ initialSession, todayMinutes: initToday, remaining: initRemaining }) {
  const router = useRouter();
  const [session, setSession] = useState(initialSession);
  const [today, setToday] = useState(initToday || 0);
  const [remaining] = useState(initRemaining || 0);
  const [now, setNow] = useState(new Date());
  const [bg, setBg] = useState('dawn');
  const [sound, setSound] = useState('');
  const [summary, setSummary] = useState(null);
  const [mates, setMates] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const amb = useRef(null);

  // 时钟
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // 音频引擎的生命周期跟着页面走
  useEffect(() => {
    amb.current = new Ambience();
    return () => {
      amb.current?.destroy();
      amb.current = null;
    };
  }, []);

  // 记住上次选的背景
  useEffect(() => {
    const saved = localStorage.getItem('focus-bg');
    if (saved && BACKDROPS.some((b) => b.key === saved)) setBg(saved);
  }, []);

  function chooseBg(key) {
    setBg(key);
    localStorage.setItem('focus-bg', key);
  }

  function chooseSound(key) {
    if (!amb.current) return;
    if (sound === key) {
      amb.current.stop();
      setSound('');
    } else {
      try {
        amb.current.play(key);
        setSound(key);
      } catch (err) {
        setError(err.message);
      }
    }
  }

  const loadMates = useCallback(async () => {
    try {
      const res = await fetch('/api/buddies').then((r) => r.json());
      setMates(
        (res?.buddies || [])
          .filter((b) => b.studying)
          .map((b) => ({ name: b.name, minutes: b.studying.minutes })),
      );
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    loadMates();
    const t = setInterval(loadMates, 30_000);
    return () => clearInterval(t);
  }, [session, loadMates]);

  // 每分钟心跳
  useEffect(() => {
    if (!session) return undefined;
    const t = setInterval(() => {
      postJSON('/api/study-session', { action: 'ping' }).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, [session]);

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', { action: 'start' });
      setSession(res.session);
      window.dispatchEvent(new CustomEvent('study:started'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', { action: 'end' });
      amb.current?.stop();
      setSound('');
      setSession(null);
      setToday(res.todayMinutes || 0);
      if (res.summary) setSummary(res.summary);
      window.dispatchEvent(new CustomEvent('study:ended'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const elapsed = session
    ? Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 1000))
    : 0;
  const hh = Math.floor(elapsed / 3600);
  const mm = Math.floor((elapsed % 3600) / 60);
  const ss = elapsed % 60;

  return (
    <div className={`focus focus-${bg}`}>
      <div className="focus-glow" aria-hidden />

      {/* 顶部：现在几点 + 退出 */}
      <header className="focus-top">
        <div className="focus-clock">
          <span className="fc-time">{two(now.getHours())}:{two(now.getMinutes())}</span>
          <span className="fc-date">
            {now.getMonth() + 1} 月 {now.getDate()} 日
          </span>
        </div>
        <button type="button" className="focus-exit" onClick={() => router.push('/')}>
          离开
        </button>
      </header>

      {/* 中间：要么"还没开始"，要么就是计时 */}
      <main className="focus-main">
        {session ? (
          <>
            <p className="focus-elapsed">
              {hh > 0 ? `${hh}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`}
            </p>
            <p className="focus-today">今天已学 {today} 分钟</p>

            {remaining > 0 && (
              <p className="focus-remaining">还有 {remaining} 项没做</p>
            )}

            {mates.length > 0 && (
              <p className="focus-mates">
                {mates.length === 1
                  ? `${mates[0].name} 也在学`
                  : `还有 ${mates.length} 个人在学`}
              </p>
            )}

            <button type="button" className="focus-end" onClick={end} disabled={busy}>
              {busy ? '…' : '结束自习'}
            </button>
          </>
        ) : (
          <>
            <p className="focus-invite">坐下来，先把这一段时间给它</p>
            {remaining > 0 && (
              <p className="focus-remaining">今天还有 {remaining} 项</p>
            )}
            <button type="button" className="focus-start" onClick={start} disabled={busy}>
              {busy ? '…' : '开始'}
            </button>
            {today > 0 && <p className="focus-today">今天已学 {today} 分钟</p>}
          </>
        )}
      </main>

      {/* 底部：背景与环境音 */}
      <footer className="focus-bottom">
        <div className="focus-picker">
          {BACKDROPS.map((b) => (
            <button
              type="button"
              key={b.key}
              className={`fb-dot focus-${b.key} ${bg === b.key ? 'on' : ''}`}
              onClick={() => chooseBg(b.key)}
              title={b.label}
              aria-label={b.label}
            />
          ))}
        </div>

        <div className="focus-sounds">
          {SOUNDS.map((s) => (
            <button
              type="button"
              key={s.key}
              className={`fs-chip ${sound === s.key ? 'on' : ''}`}
              onClick={() => chooseSound(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </footer>

      {error && (
        <div className="study-toast err" onClick={() => setError('')}>
          {error}
        </div>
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
            {today > 0 && <p className="summary-today">今天累计 {today} 分钟</p>}
            <button
              type="button"
              className="primary summary-ok"
              onClick={() => {
                setSummary(null);
                router.push('/');
              }}
            >
              好
            </button>
          </div>
        </div>
      )}
    </div>
  );
}