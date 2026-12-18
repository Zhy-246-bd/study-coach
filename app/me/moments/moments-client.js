'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';
import { compressImage } from '@/lib/compress-image';
import Avatar from '@/app/components/avatar';

/**
 * 学习动态。
 *
 * 交互参照抖音「日常」：
 *   - 顶部一排人人看得懂的圆圈，有未读的带一圈高亮边
 *   - 点开某个人的圆圈，全屏看他的动态（左右切换）
 *   - 自己发的一条也在这排里，位置最靠前
 *   - 动态 7 天后自动过期，界面会显示"还剩 X 小时"
 */

const RING_MS = 24 * 3600 * 1000; // 24 小时内的算"未看"

function isFresh(createdAt) {
  return Date.now() - new Date(createdAt).getTime() < RING_MS;
}

function leftText(hours) {
  if (!hours) return '即将过期';
  if (hours < 1) return `还剩 ${Math.max(1, Math.round(hours * 60))} 分钟`;
  if (hours < 24) return `还剩 ${Math.round(hours)} 小时`;
  return `还剩 ${Math.round(hours / 24)} 天`;
}

/** 发动态的弹层 */
function Composer({ onClose, onPosted }) {
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  async function pick(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError('');
    try {
      setImage(await compressImage(f));
    } catch (err) {
      setError(err.message);
    }
    e.target.value = '';
  }

  async function submit() {
    if (busy) return;
    if (!text.trim() && !image) {
      setError('写点什么，或者放张图');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await requestJSON('/api/moments', {
        method: 'POST',
        body: { text: text.trim(), image },
      });
      onPosted(res.moments || []);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-mask" onClick={onClose} role="presentation">
      <div className="sheet moment-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <span>发个动态</span>
          <button type="button" className="sheet-close" onClick={onClose}>
            取消
          </button>
        </div>

        <textarea
          className="moment-input"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 200))}
          placeholder="今天学得怎么样？"
          rows={4}
          autoFocus
        />

        {image && (
          <div className="moment-preview">
            <img src={image} alt="" />
            <button type="button" className="moment-remove" onClick={() => setImage('')}>
              ×
            </button>
          </div>
        )}

        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
        <button type="button" className="moment-pick" onClick={() => fileRef.current?.click()}>
          {image ? '换一张图' : '📷 加一张图'}
        </button>

        <p className="moment-hint">7 天后自动过期，只有你的搭子能看到。</p>

        {error && <div className="error-inline">{error}</div>}

        <button
          type="button"
          className="primary moment-submit"
          onClick={submit}
          disabled={busy || (!text.trim() && !image)}
        >
          {busy ? '发送中…' : '发布'}
        </button>
      </div>
    </div>
  );
}

/** 全屏看某人的动态 */
function Viewer({ person, onClose, onDelete, isSelf }) {
  const [idx, setIdx] = useState(0);
  const list = person.moments || [];
  const m = list[Math.min(idx, list.length - 1)];

  if (!m) return null;

  return (
    <div className="viewer-mask" onClick={onClose} role="presentation">
      <div className="viewer" onClick={(e) => e.stopPropagation()}>
        <div className="viewer-head">
          <Avatar name={person.name} src={person.avatar} size={34} />
          <span className="viewer-name">{isSelf ? '我' : person.name}</span>
          <span className="viewer-left">{leftText(m.hoursLeft)}</span>
          <button type="button" className="viewer-close" onClick={onClose}>
            ×
          </button>
        </div>

        {/* 进度条：几条动态就几段 */}
        <div className="viewer-bars">
          {list.map((x, i) => (
            <span className={`vb ${i <= idx ? 'on' : ''}`} key={x.id} />
          ))}
        </div>

        <div className="viewer-body">
          {m.image && <img className="viewer-img" src={m.image} alt="" />}
          {m.text && <p className="viewer-text">{m.text}</p>}
        </div>

        <div className="viewer-foot">
          <div className="viewer-nav">
            {idx > 0 && (
              <button type="button" onClick={() => setIdx((i) => i - 1)}>
                ← 上一条
              </button>
            )}
            {idx < list.length - 1 && (
              <button type="button" onClick={() => setIdx((i) => i + 1)}>
                下一条 →
              </button>
            )}
          </div>
          {isSelf && (
            <button
              type="button"
              className="viewer-del"
              onClick={async () => {
                await onDelete(m.id);
                setIdx(0);
              }}
            >
              删除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MomentsClient({ me, buddies }) {
  const [mine, setMine] = useState(me.moments || []);
  const [composing, setComposing] = useState(false);
  const [watching, setWatching] = useState(null);
  const [error, setError] = useState('');

  // 已看过的记录（本地记，刷新后重新算——不追求精确，够用）
  const [seen, setSeen] = useState({});

  const people = [
    { id: me.id, name: '我', avatar: me.avatar, moments: mine, self: true },
    ...buddies
      .filter((b) => b.moments && b.moments.length > 0)
      .map((b) => ({ id: b.userId, name: b.name, avatar: b.avatar, moments: b.moments, self: false })),
  ];

  function open(p) {
    setSeen((s) => ({ ...s, [p.id]: true }));
    setWatching(p);
  }

  async function del(id) {
    try {
      const res = await requestJSON(`/api/moments/${id}`, { method: 'DELETE' });
      setMine(res.moments || []);
      setWatching(null);
    } catch (err) {
      setError(err.message);
    }
  }

  const noOne = people.length === 1 && mine.length === 0;

  return (
    <>
      <div className="card moments-card">
        <p className="moments-caption">日常 · 7 天后消失</p>

        <div className="moments-row">
          {/* 我自己：没发过就显示一个"+" */}
          {mine.length > 0 ? (
            <button type="button" className="mp-item" onClick={() => open(people[0])}>
              <span className="mp-ring">
                <Avatar name="我" src={me.avatar} size={54} />
              </span>
              <span className="mp-name">我</span>
            </button>
          ) : (
            <button type="button" className="mp-item" onClick={() => setComposing(true)}>
              <span className="mp-ring add">
                <span className="mp-plus">+</span>
              </span>
              <span className="mp-name">发一条</span>
            </button>
          )}

          {buddies
            .filter((b) => b.moments && b.moments.length > 0)
            .map((b) => {
              const fresh = b.moments.some((m) => isFresh(m.createdAt));
              const unseen = fresh && !seen[b.userId];
              return (
                <button
                  type="button"
                  className="mp-item"
                  key={b.userId}
                  onClick={() =>
                    open({ id: b.userId, name: b.name, avatar: b.avatar, moments: b.moments, self: false })
                  }
                >
                  <span className={`mp-ring ${unseen ? 'new' : 'seen'}`}>
                    <Avatar name={b.name} src={b.avatar} size={54} />
                  </span>
                  <span className="mp-name">{b.name}</span>
                </button>
              );
            })}
        </div>

        {noOne && (
          <p className="moments-empty">
            还没人发过。发一条，你的搭子能看 7 天。
          </p>
        )}
      </div>

      {mine.length > 0 && (
        <div className="moments-actions">
          <button type="button" className="nudge-btn" onClick={() => setComposing(true)}>
            + 再发一条
          </button>
          <Link className="nudge-btn" href="/me/buddies">
            去找搭子
          </Link>
        </div>
      )}

      {error && <div className="error-inline">{error}</div>}

      {composing && <Composer onClose={() => setComposing(false)} onPosted={setMine} />}

      {watching && (
        <Viewer
          person={watching}
          isSelf={watching.self}
          onClose={() => setWatching(null)}
          onDelete={del}
        />
      )}
    </>
  );
}