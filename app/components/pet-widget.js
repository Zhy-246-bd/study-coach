'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import PetScene from '@/app/pet/pet-scene';
import PetChatSheet from './pet-chat-sheet';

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
  const [sheetOpen, setSheetOpen] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('chat') === '1');
  const [reply, setReply] = useState('');
  const [poke, setPoke] = useState(0);
  const [dragging, setDragging] = useState(false);

  const boxRef = useRef(null);
  const dragRef = useRef(null);
  const movedRef = useRef(0);
  const lastRef = useRef({ x: 0, y: 0, t: 0 });
  const motionRef = useRef({ v: 0 });

  const hidden = path === '/login';

  useEffect(() => {
    let alive = true;
    fetch('/api/pet')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.ok) {
          setData(d);
        }
      })
      .catch(() => {});

    try {
      const saved = JSON.parse(localStorage.getItem('pet_pos') || 'null');
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) setPos(saved);
    } catch {
      /* 忽略 */
    }

    return () => {
      alive = false;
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
          setReply('');
          setPoke((n) => n + 1);
          setBubble(true);
          setTimeout(() => setBubble(false), 6000);
        })
        .catch(() => {});
    };
    window.addEventListener('pet:refresh', onRefresh);
    return () => window.removeEventListener('pet:refresh', onRefresh);
  }, []);
  useEffect(() => {
    if (!pos) return;
    const onResize = () => {
      setPos((p) => {
        if (!p) return p;
        return {
          x: Math.min(Math.max(PAD, p.x), window.innerWidth - SIZE - PAD),
          y: Math.min(Math.max(PAD, p.y), window.innerHeight - SIZE - PAD),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pos]);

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
      x: Math.min(Math.max(PAD, e.clientX - d.dx), window.innerWidth - SIZE - PAD),
      y: Math.min(Math.max(PAD, e.clientY - d.dy), window.innerHeight - SIZE - PAD),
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

  if (hidden) return null;

  const text = reply || data?.line || '';
  const style = pos ? { left: pos.x, top: pos.y } : undefined;

  return (
    <>
    <div
      ref={boxRef}
      className={`pet-widget ${pos ? 'moved' : ''} ${dragging ? 'dragging' : ''}`}
      style={style}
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




