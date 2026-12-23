'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';
import { TRACKS, getAudio, stopMusic } from '@/lib/music';

/**
 * 专注页。
 *
 * 三种模式：
 *   free     自由自习
 *   task     对着某个具体任务专注（带任务名和目标时长）
 *   pomodoro 番茄钟，到点提醒
 *
 * 计时口径（前后端一致）：
 *   净学习 = now - startedAt - pausedMs
 * 前端只负责显示，**结束时的时长由服务端重算**，
 * 这样切后台、锁屏、刷新、改系统时间都不会产生虚假时长。
 */

const BACKDROPS = [
  { key: 'dawn', label: '晨雾' },
  { key: 'dusk', label: '暮色' },
  { key: 'forest', label: '林间' },
  { key: 'ink', label: '夜墨' },
];

const POMODORO_PRESETS = [25, 45, 60];

function two(n) {
  return String(n).padStart(2, '0');
}

export default function FocusClient({
  initialSession,
  todayMinutes: initToday,
  remaining: initRemaining,
  task = null,
}) {
  const router = useRouter();
  const params = useSearchParams();

  const [session, setSession] = useState(initialSession);
  const [today, setToday] = useState(initToday || 0);
  const [remaining, setRemaining] = useState(initRemaining || 0);
  const [now, setNow] = useState(() => Date.now());
  const [bg, setBg] = useState('dawn');
  const [track, setTrack] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);
  const [mates, setMates] = useState([]);

  // 暂停状态（以服务端为准，这里只放一份镜像方便渲染）
  const [pausedAt, setPausedAt] = useState(() =>
    initialSession?.paused && initialSession?.pausedAt
      ? new Date(initialSession.pausedAt).getTime()
      : null,
  );

  // 番茄钟
  const [pomodoroMin, setPomodoroMin] = useState(25);
  const [pomodoroOn, setPomodoroOn] = useState(false);
  const [pomodoroHit, setPomodoroHit] = useState(false);

  // 模式：有 task 参数就是任务模式
  const taskMode = Boolean(task && task.id && Number.isInteger(task.index));

  const sessionRef = useRef(session);
  sessionRef.current = session;

  /* ---------------- 时钟 ---------------- */

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /* ---------------- 背景记忆 ---------------- */

  useEffect(() => {
    const saved = localStorage.getItem('focus-bg');
    if (saved && BACKDROPS.some((b) => b.key === saved)) setBg(saved);
  }, []);

  function chooseBg(key) {
    setBg(key);
    try {
      localStorage.setItem('focus-bg', key);
    } catch {
      /* 隐私模式下不可写 */
    }
  }

  /* ---------------- 音乐 ---------------- */

  useEffect(() => {
    const a = getAudio();
    if (a) a.pause();
  }, []);

  function chooseTrack(t) {
    const a = getAudio();
    if (!a) return;
    if (track === t.key) {
      a.pause();
      setTrack('');
      return;
    }
    a.src = t.file;
    a.play()
      .then(() => setTrack(t.key))
      .catch(() => setError('这首放不出来，换一首试试'));
  }

  /* ---------------- 会话 ---------------- */

  const refresh = useCallback(async () => {
    try {
      const d = await fetch('/api/study-session').then((r) => r.json());
      setSession(d?.session || null);
      setToday(d?.todayMinutes || 0);
      setPausedAt(d?.session?.pausedAt ? new Date(d.session.pausedAt).getTime() : null);
    } catch {
      /* 网络抖动时保持原状 */
    }
  }, []);

  // 切后台再回来：立刻对一次时，避免显示停在后台前的时间
  useEffect(() => {
    function onVisible() {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'visible') {
        setNow(Date.now());
        refresh();
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  // 每分钟心跳
  useEffect(() => {
    if (!session) return undefined;
    const t = setInterval(() => {
      postJSON('/api/study-session', { action: 'ping' }).catch(() => {});
    }, 60_000);
    return () => clearInterval(t);
  }, [session]);

  // 搭子：谁也在学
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

  /* ---------------- 操作 ---------------- */

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', {
        action: 'start',
        mode: taskMode ? 'task' : pomodoroOn ? 'pomodoro' : 'free',
        taskId: taskMode ? task.id : undefined,
        taskDate: taskMode ? task.date : undefined,
        taskIndex: taskMode ? task.index : undefined,
        pomodoroMin: pomodoroOn ? pomodoroMin : undefined,
      });
      setSession(res.session);
      setPausedAt(null);
      setPomodoroHit(false);
      window.dispatchEvent(new CustomEvent('study:started'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function togglePause() {
    if (busy || !session) return;
    setBusy(true);
    setError('');
    try {
      const res = await postJSON('/api/study-session', {
        action: pausedAt ? 'resume' : 'pause',
      });
      setSession(res.session);
      setPausedAt(res.session?.pausedAt ? new Date(res.session.pausedAt).getTime() : null);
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
      stopMusic();
      setTrack('');
      setSession(null);
      setPausedAt(null);
      setToday(res.todayMinutes || 0);
      if (res.info || res.none === false) setSummary(res);
      else setSummary(res);
      window.dispatchEvent(new CustomEvent('study:ended'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- 计算显示 ---------------- */

  const elapsed = useMemo(() => {
    if (!session) return 0;
    const started = new Date(session.startedAt).getTime();
    const pausedMs = Number(session.pausedMs) || 0;
    // 暂停中：定格在暂停那一刻，不再往上走
    const endAt = pausedAt || now;
    return Math.max(0, Math.floor((endAt - started - pausedMs) / 1000));
  }, [session, now, pausedAt]);

  const hh = Math.floor(elapsed / 3600);
  const mm = Math.floor((elapsed % 3600) / 60);
  const ss = elapsed % 60;

  // 番茄钟倒计时
  const pomodoroLeft = session?.pomodoroMin
    ? Math.max(0, session.pomodoroMin * 60 - elapsed)
    : null;

  useEffect(() => {
    if (pomodoroLeft !== null && pomodoroLeft === 0 && !pomodoroHit) {
      setPomodoroHit(true);
      try {
        // 轻微震动 + 提示音，不用弹窗打断
        navigator.vibrate?.([120, 80, 120]);
      } catch {
        /* 有些浏览器不支持 */
      }
    }
  }, [pomodoroLeft, pomodoroHit]);

  const taskPct = task && Number(task.estimatedHours) > 0
    ? Math.min(100, Math.round((elapsed / (Number(task.estimatedHours) * 3600)) * 100))
    : null;

  /* ---------------- 渲染 ---------------- */

  return (
    <div className={`focus focus-${bg}`} data-task-mode={taskMode ? '1' : '0'}>
      <div className="focus-glow" aria-hidden />

      <header className="focus-top">
        <div className="focus-clock">
          <span className="fc-time">
            {two(new Date(now).getHours())}:{two(new Date(now).getMinutes())}
          </span>
          <span className="fc-date">
            {new Date(now).getMonth() + 1} 月 {new Date(now).getDate()} 日
          </span>
        </div>
        <button type="button" className="focus-exit" onClick={() => router.push('/')}>
          离开
        </button>
      </header>

      <main className="focus-main">
        {/* 任务模式：先亮出在做什么 */}
        {taskMode && (
          <div className="focus-task">
            <span className="ft-plan">{task.planTitle}</span>
            <span className="ft-title">{task.content}</span>
            {Number(task.estimatedHours) > 0 && (
              <span className="ft-est">预计 {Math.round(Number(task.estimatedHours) * 60)} 分钟</span>
            )}
          </div>
        )}

        {session ? (
          <>
            <p className={`focus-elapsed ${pausedAt ? 'paused' : ''}`}>
              {hh > 0 ? `${hh}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`}
            </p>

            {/* 暂停状态要一眼看出来 */}
            {pausedAt && <p className="focus-paused-tag">已暂停 · 这段时间不算学习</p>}

            {!pausedAt && pomodoroLeft !== null && (
              <p className={`focus-pomodoro ${pomodoroHit ? 'hit' : ''}`}>
                {pomodoroHit
                  ? `番茄钟到点了 · 这一轮 ${session.pomodoroMin} 分钟`
                  : `番茄钟还剩 ${Math.floor(pomodoroLeft / 60)}:${two(pomodoroLeft % 60)}`}
              </p>
            )}

            {!pausedAt && taskPct !== null && (
              <div className="focus-progress" aria-hidden>
                <span style={{ width: `${taskPct}%` }} />
              </div>
            )}

            <p className="focus-today">今天已学 {today} 分钟</p>
            {remaining > 0 && <p className="focus-remaining">还有 {remaining} 项没做</p>}
            {mates.length > 0 && (
              <p className="focus-mates">
                {mates.length === 1 ? `${mates[0].name} 也在学` : `还有 ${mates.length} 个人在学`}
              </p>
            )}

            <div className="focus-actions">
              <button
                type="button"
                className="focus-pause"
                onClick={togglePause}
                disabled={busy}
              >
                {pausedAt ? '继续' : '暂停'}
              </button>
              <button type="button" className="focus-end" onClick={end} disabled={busy}>
                {busy ? '…' : '结束'}
              </button>
            </div>
          </>
        ) : (
          <>
            {!taskMode && (
              <>
                <p className="focus-invite">坐下来，先把这一段时间给它</p>
                {remaining > 0 && <p className="focus-remaining">今天还有 {remaining} 项</p>}

                {/* 番茄钟开关 */}
                <div className="pomo-picker">
                  <button
                    type="button"
                    className={`pomo-toggle ${pomodoroOn ? 'on' : ''}`}
                    onClick={() => setPomodoroOn((v) => !v)}
                  >
                    番茄钟{pomodoroOn ? ' 开' : ' 关'}
                  </button>
                  {pomodoroOn && (
                    <div className="pomo-presets">
                      {POMODORO_PRESETS.map((m) => (
                        <button
                          type="button"
                          key={m}
                          className={`pomo-chip ${pomodoroMin === m ? 'on' : ''}`}
                          onClick={() => setPomodoroMin(m)}
                        >
                          {m} 分
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {taskMode && <p className="focus-invite">专心做这一项</p>}

            <button type="button" className="focus-start" onClick={start} disabled={busy}>
              {busy ? '…' : '开始'}
            </button>

            {today > 0 && <p className="focus-today">今天已学 {today} 分钟</p>}
          </>
        )}
      </main>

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
          {TRACKS.map((t) => (
            <button
              type="button"
              key={t.key}
              className={track === t.key ? 'fs-chip on' : 'fs-chip'}
              onClick={() => chooseTrack(t)}
              title={t.hint}
            >
              {t.name}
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
              {summary.tooShort
                ? '这一分钟还没坐满'
                : `这次学了 ${summary.minutes} 分钟`}
            </p>
            <p className="summary-sub">
              {summary.tooShort
                ? '不计入今天，重新开始就行'
                : summary.tasksDone > 0
                  ? `期间完成 ${summary.tasksDone} 项`
                  : '坐着也算数'}
            </p>
            {today > 0 && <p className="summary-today">今天累计 {today} 分钟</p>}
            <button
              type="button"
              className="primary summary-ok"
              onClick={() => {
                setSummary(null);
                router.push(taskMode ? `/plan/${task.id}` : '/');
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