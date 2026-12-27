'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import PetScene from '@/app/pet/pet-scene';
import PetChatSheet from './pet-chat-sheet';

// 手机上 92，桌面上大一些
const getSize = () =>
  typeof window !== 'undefined' && window.innerWidth >= 900 ? 148 : 100;
const SIZE = 92;
const PAD = 8;

// 被戳时的反应（不走服务端，随手回一句）
const POKES = [
  '嗯？我在。',
  '别戳啦，痒。',
  '要打卡吗？',
  '我一直看着你呢。',
  '歇会儿也行。',
  '我在听。',
];

export default function PetWidget() {
  const path = usePathname() || '/';
  const [data, setData] = useState(null);
  const [pos, setPos] = useState(null);
  const [bubble, setBubble] = useState(false);
  const [size, setSize] = useState(92);
  const sizeRef = useRef(92);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  const [hovered, setHovered] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('chat') === '1') setSheetOpen(true);
    } catch {
      /* 忽略 */
    }
  }, []);


  const [reply, setReply] = useState('');
  const [poke, setPoke] = useState(0);
  const [dragging, setDragging] = useState(false);

  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const movedRef = useRef(0);
  const lastRef = useRef({ x: 0, y: 0, t: 0 });
  const motionRef = useRef({ v: 0 });
  // 气泡自动收起用的定时器，避免"说什么都同时存在"导致提前消失
  const bubbleTimer = useRef(null);

  // 新建/编辑计划页要填很多字段，浮在上面的卷卷会挡住输入框，
// 在窄屏（390px）上尤其明显。这些页面先收起来。
  // 设置页是表单页，浮着的卷卷会盖住右侧开关（免打扰/悬浮显示），就别显示了
  // 设置/专注页也收起（评审：设置和专注页自动收起）
  const hidden = path === '/login' || path === '/new' || path.startsWith('/edit') || path.startsWith('/me/settings') || path.startsWith('/focus');
  // 设置里关了「悬浮显示」就不显示
  const hiddenByFloat = data && data.pet_float === false;

  useEffect(() => {
    let alive = true;
    // 先读缓存（5 分钟内直接用，省掉一条 2 秒的请求；过期再拉）
    let fresh = false;
    try {
      const raw = localStorage.getItem('pet_cache_v1');
      if (raw) {
        const c = JSON.parse(raw);
        if (c && c.data && c.at && Date.now() - c.at < 5 * 60 * 1000) {
          setData(c.data);
          fresh = true;
        }
      }
    } catch { /* 忽略 */ }

    if (!fresh) {
      fetch('/api/pet')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive && d?.ok) {
            setData(d);
            try { localStorage.setItem('pet_cache_v1', JSON.stringify({ at: Date.now(), data: d })); } catch { /* 忽略 */ }
          }
        })
        .catch(() => {});
    }

    try {
      const saved = JSON.parse(localStorage.getItem('pet_pos') || 'null');
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) setPos(saved);
    } catch {
      /* 忽略 */
    }

    return () => {
      alive = false;
      if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    };
  }, []);

  // 打卡后刷新台词并跳一下
  useEffect(() => {
    const onRefresh = () => {
      fetch('/api/pet')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d?.ok) return;
          setData(d);
        })
        .catch(() => {});
    };
    window.addEventListener('pet:refresh', onRefresh);
    return () => window.removeEventListener('pet:refresh', onRefresh);
  }, []);

  // 刚打完卡：直接用服务端给的那句话，不再等 /api/pet
  useEffect(() => {
    const onReact = (e) => {
      const line = e?.detail?.line;
      if (!line) return;
      setReply(line);
      setPoke((n) => n + 1);
      setBubble(true);
      // 说的时候长一点，让人看得完
      const ms = Math.max(6000, line.length * 320);
      if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
      bubbleTimer.current = setTimeout(() => setBubble(false), ms);
    };
    window.addEventListener('pet:react', onReact);
    return () => window.removeEventListener('pet:react', onReact);
  }, []);

  // 页面开着的时候，卷卷自己找话说
  // 用 ref 存最近一次活动时间，避免因为 state 变化重建定时器把计时重置掉
  const lastActiveRef = useRef(Date.now());
  const dataRef = useRef(null);
  const bubbleRef = useRef(false);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    bubbleRef.current = bubble;
  }, [bubble]);

  useEffect(() => {
    if (hidden) return undefined;

    // 调试用：URL 带 ?petIdle=1 时把阈值缩短，方便验证主动开口真的会触发
    let idleThresholdMin = 45;
    let intervalMs = 60 * 1000;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('petIdle') === '1') {
        idleThresholdMin = Number(params.get('idleMin') || 1);
        intervalMs = 2000;
        lastActiveRef.current = Date.now() - idleThresholdMin * 60000;
      }
    } catch {
      /* 忽略 */
    }

    const bump = () => {
      lastActiveRef.current = Date.now();
    };
    ['mousemove', 'keydown', 'pointerdown', 'scroll'].forEach((ev) =>
      window.addEventListener(ev, bump, { passive: true }),
    );

    // 每分钟查一次：够密，人能感觉到"它注意到了"，又不至于刷屏
    const tick = setInterval(() => {
      // 页面在后台就不主动开口（也不调用接口）
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (bubbleRef.current || sheetOpen) return;

      const idleMin = (Date.now() - lastActiveRef.current) / 60000;
      const hour = new Date().getHours();
      const d = dataRef.current;

      let say = '';
      // 同一天同一种话只说一次，不然会烦
      const key0 = `pet-said-${new Date().toISOString().slice(0, 10)}`;
      const said = (() => {
        try {
          return JSON.parse(localStorage.getItem(key0) || '[]');
        } catch {
          return [];
        }
      })();
      const once = (id) => !said.includes(id);
      const mark = (id) => {
        said.push(id);
        try {
          localStorage.setItem(key0, JSON.stringify(said));
        } catch {
          /* 忽略 */
        }
      };

      if (idleMin >= idleThresholdMin && once('idle')) {
        say = '快一小时没动静了，卡在哪了？';
        mark('idle');
      } else if (hour >= 20 && d?.total > 0 && d?.done === 0 && once('evening')) {
        say = '今天还没开始，还来得及。';
        mark('evening');
      } else if (hour >= 22 && d?.total > 0 && d?.done > 0 && once('late')) {
        say = '这个点了，做完的就算数，剩下的明天也行。';
        mark('late');
      }

      if (say) {
        setReply(say);
        setBubble(true);
        lastActiveRef.current = Date.now();
        if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
        bubbleTimer.current = setTimeout(() => setBubble(false), 8000);
      }
    }, intervalMs);

    return () => {
      clearInterval(tick);
      ['mousemove', 'keydown', 'pointerdown', 'scroll'].forEach((ev) =>
        window.removeEventListener(ev, bump),
      );
    };
  }, [hidden, sheetOpen]);

  // 桌面端把卷卷放大
  useEffect(() => {
    const sync = () => setSize(getSize());
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);
  useEffect(() => {
    if (!pos) return;
    const onResize = () => {
      setPos((p) => {
        if (!p) return p;
        return {
          x: Math.min(Math.max(PAD, p.x), window.innerWidth - sizeRef.current - PAD),
          y: Math.min(Math.max(PAD, p.y), window.innerHeight - sizeRef.current - PAD),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pos]);

  function onPointerEnter(e) {
    if (dragging) return;
    setHovered(true);
    setPoke((n) => n + 1); // 复用"跳一下"的动画
  }

  function onPointerDown(e) {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    movedRef.current = 0;
    lastRef.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    motionRef.current.v = 0;
    box.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d) return;

    const now = performance.now();
    const dt = Math.max(16, now - lastRef.current.t);
    motionRef.current.v = (e.clientX - lastRef.current.x) / dt;
    lastRef.current = { x: e.clientX, y: e.clientY, t: now };

    movedRef.current += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    setDragging(true);
    setPos({
      x: Math.min(Math.max(PAD, e.clientX - d.dx), window.innerWidth - sizeRef.current - PAD),
      y: Math.min(Math.max(PAD, e.clientY - d.dy), window.innerHeight - sizeRef.current - PAD),
    });
  }

  function onPointerUp() {
    if (!dragRef.current) return;
    dragRef.current = null;
    motionRef.current.v = 0;
    setDragging(false);

    if (movedRef.current < 6) {
      // 点一下：跳一下，然后直接弹出对话框
      setPoke((n) => n + 1);
      setBubble(false);
      setSheetOpen(true);
    } else if (pos) {
      try {
        localStorage.setItem('pet_pos', JSON.stringify(pos));
      } catch {
        /* 忽略 */
      }
    }
  }

  if (hidden || hiddenByFloat) return null;

  const text = reply || data?.line || '';
  const style = pos ? { left: pos.x, top: pos.y } : undefined;

  return (
    <>
    <div
      ref={boxRef}
      className={`pet-widget ${pos ? 'moved' : ''} ${dragging ? 'dragging' : ''} ${
        hovered ? 'hovering' : ''
      }`}
      style={{ ...style, width: size, height: size }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {bubble && text && (
        <div className="pet-bubble">
          <p>{text}</p>
          <div className="pet-bubble-foot">
            <span>{data?.cn || '卷卷'}</span>
            <span className="pet-bubble-links">
              <Link href="/pet/chat">说句话</Link>
              <Link href="/pet">详情</Link>
            </span>
          </div>
        </div>
      )}

      <div className="pet-widget-canvas">
        <PetScene
          state={data?.state || 'normal'}
          interactive={false}
          pokeCount={poke}
          dragging={dragging}
          motionRef={motionRef}
        />
      </div>
    </div>

    <PetChatSheet open={sheetOpen} onClose={() => setSheetOpen(false)} myAvatar={data?.avatar || ''} />
    </>
  );
}




