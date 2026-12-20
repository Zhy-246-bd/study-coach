'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';
import { compressImage } from '@/lib/compress-image';
import Avatar from '@/app/components/avatar';
import TextBackdrop, { DEFAULT_BG, inkOf, TEXT_BACKGROUNDS } from './text-backdrop';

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
  const [bg, setBg] = useState(DEFAULT_BG);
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
        body: { text: text.trim(), image, bg: image ? '' : bg },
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

        {/* 纯文字时先看到成品的底纸预览 */}
        {!image && text.trim() && (
          <div className="composer-preview">
            <TextBackdrop bg={bg}>
              <p className="composer-preview-text" style={{ color: inkOf(bg) }}>
                {text}
              </p>
            </TextBackdrop>
          </div>
        )}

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

        {/* 纯文字时可选底纸，和抖音一样在底部排一排 */}
        {!image && (
          <div className="bg-picker">
            {TEXT_BACKGROUNDS.map((b) => (
              <button
                type="button"
                key={b.key}
                className={`bg-chip tb tb-${b.key} ${bg === b.key ? 'on' : ''}`}
                onClick={() => setBg(b.key)}
                title={b.name}
              >
                <span style={{ color: b.ink }}>字</span>
              </button>
            ))}
          </div>
        )}

        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
        <button type="button" className="moment-pick" onClick={() => fileRef.current?.click()}>
          {image ? '换一张图' : '加一张图'}
        </button>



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

/**
 * 全屏看某人的动态 —— 按抖音日常的版式：
 *   顶部一条细进度（几条动态就几段）
 *   左上是小头像 + 名字 + 相对时间
 *   图片铺满整个屏幕，文字叠在左下角
 *   底部左侧是观看人数，右侧是删除（自己的动态才有）
 *   点右侧三分之一区域翻到下一条，点左侧退回去
 */
function Viewer({ person, onClose, onDelete, isSelf }) {
  const [idx, setIdx] = useState(0);
  const list = person.moments || [];
  const m = list[Math.min(idx, list.length - 1)];

  useEffect(() => {
    if (!m || isSelf) return;
    // 停留超过 1 秒才算看过，划过去不算
    const timer = setTimeout(() => {
      fetch('/api/moments/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [m.id] }),
      }).catch(() => {});
    }, 1000);
    return () => clearTimeout(timer);
  }, [m?.id, isSelf]);

  if (!m) return null;

  const goNext = () => setIdx((i) => Math.min(list.length - 1, i + 1));
  const goPrev = () => setIdx((i) => Math.max(0, i - 1));

  return (
    <div className="dy-viewer">
      {/* 背景：有图用图虚化铺底；纯文字用底纸 */}
      {m.image ? (
        <div className="dy-bg" style={{ backgroundImage: `url(${m.image})` }} aria-hidden />
      ) : null}

      <div className="dy-top">
        <div className="dy-bars">
          {list.map((x, i) => (
            <span className={`dy-vb ${i <= idx ? 'on' : ''}`} key={x.id} />
          ))}
        </div>

        <div className="dy-head">
          <Avatar name={person.name} src={person.avatar} size={38} />
          <div className="dy-head-text">
            <span className="dy-name">{isSelf ? '我' : person.name}</span>
            <span className="dy-when">{leftText(m.hoursLeft)}</span>
          </div>
          {isSelf && (
            <button
              type="button"
              className="dy-del"
              onClick={async () => {
                await onDelete(m.id);
                setIdx(0);
              }}
            >
              删除
            </button>
          )}
          <button type="button" className="dy-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
      </div>

      {/* 左右点击区：左退右进 */}
      <button type="button" className="dy-hit left" onClick={goPrev} aria-label="上一条" />
      <button type="button" className="dy-hit right" onClick={goNext} aria-label="下一条" />

      <div className="dy-main">
        {m.image ? (
          <img className="dy-img" src={m.image} alt="" />
        ) : (
          <TextBackdrop bg={m.bg || DEFAULT_BG}>
            <p className="dy-text-big" style={{ color: inkOf(m.bg || DEFAULT_BG) }}>
              {m.text}
            </p>
          </TextBackdrop>
        )}
      </div>

      <div className="dy-bottom">
        {m.image && m.text && <p className="dy-caption">{m.text}</p>}

        <div className="dy-foot">
          <div className="dy-views">
            {m.viewers && m.viewers.length > 0 ? (
              <>
                <span className="dy-viewers">
                  {m.viewers.slice(0, 3).map((v) => (
                    <Avatar key={v.id} name={v.nickname || '?'} src={v.avatar} size={20} />
                  ))}
                </span>
                <span className="dy-viewcount">{m.views || m.viewers.length} 人看过</span>
              </>
            ) : (
              <span className="dy-viewcount">还没人看过</span>
            )}
          </div>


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
      <div className="moments-block">
        <div className="moments-row">
          {/* 我自己：没发过就显示一个"+" */}
          {mine.length > 0 ? (
            <button type="button" className="mp-item" onClick={() => open(people[0])}>
              <span className="mp-ring seen">
                <Avatar name="我" src={me.avatar} size={48} />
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
                    <Avatar name={b.name} src={b.avatar} size={48} />
                  </span>
                  <span className="mp-name">{b.name}</span>
                </button>
              );
            })}
        </div>
      </div>

      {mine.length > 0 && (
        <button type="button" className="moments-more" onClick={() => setComposing(true)}>
          + 再发一条
        </button>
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