'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

const STAGE = 280; // 裁剪框边长（px）
const OUT = 160; // 输出头像边长

export default function ProfileEditor({ initialName, initialAvatar, bare = false }) {
  const [name, setName] = useState(initialName || '');
  const [avatar, setAvatar] = useState(initialAvatar || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // 裁剪
  const [crop, setCrop] = useState(null); // { src, imgW, imgH, baseScale }
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);
  const fileRef = useRef(null);

  const scale0 = crop ? (STAGE / Math.min(crop.imgW, crop.imgH)) * crop.baseScale : 1;
  const renderW = crop ? crop.imgW * scale0 * zoom : 0;
  const renderH = crop ? crop.imgH * scale0 * zoom : 0;

  function clampOff(x, y, w, h, z) {
    const maxX = Math.max(0, (crop.imgW * scale0 * z - STAGE) / 2);
    const maxY = Math.max(0, (crop.imgH * scale0 * z - STAGE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }

  function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setCrop({ src: reader.result, imgW: img.width, imgH: img.height, baseScale: 1 });
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      };
      img.onerror = () => setError('这张图打不开');
      img.src = reader.result;
    };
    reader.onerror = () => setError('读不了这张图');
    reader.readAsDataURL(file);
  }

  function onDown(e) {
    if (!crop) return;
    dragRef.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function onMove(e) {
    if (!dragRef.current || !crop) return;
    const next = { x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y };
    setOffset(clampOff(next.x, next.y, renderW, renderH, zoom));
  }

  function onUp() {
    dragRef.current = null;
  }

  function onZoom(z) {
    const nz = Math.min(3, Math.max(1, z));
    setZoom(nz);
    setOffset((o) => clampOff(o.x, o.y, renderW, renderH, nz));
  }

  async function confirmCrop() {
    if (!crop) return;
    const img = new Image();
    img.src = crop.src;
    await new Promise((r) => {
      img.onload = r;
      img.onerror = r;
    });

    // 屏幕位移 → 原图坐标
    const s = scale0 * zoom;
    const cx = crop.imgW / 2 - offset.x / s;
    const cy = crop.imgH / 2 - offset.y / s;
    const half = STAGE / 2 / s;
    const sw = Math.min(crop.imgW, half * 2);

    const canvas = document.createElement('canvas');
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, cx - half, cy - half, sw, sw, 0, 0, OUT, OUT);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setAvatar(dataUrl);
    setCrop(null);

    // 裁完直接存，不用再点保存
    setBusy(true);
    try {
      await requestJSON('/api/me/profile', { method: 'PATCH', body: { avatar: dataUrl } });
      setMsg('头像已保存');
      setTimeout(() => setMsg(''), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      await requestJSON('/api/me/profile', {
        method: 'PATCH',
        body: { nickname: name.trim() || undefined, avatar: avatar || undefined },
      });
      setMsg('已保存');
      setTimeout(() => setMsg(''), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-edit">
      <button type="button" className="avatar-pick" onClick={() => fileRef.current?.click()}>
        {avatar ? (
          <img src={avatar} alt="" />
        ) : (
          <span className="avatar-fallback">{name.slice(0, 1) || '我'}</span>
        )}
        <span className="avatar-tip">换头像</span>
      </button>

      <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />

      {!bare && <div className="nickname-row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 16))}
          placeholder="给自己起个名字"
          maxLength={16}
        />
        <button className="buddy-btn ok" type="button" onClick={save} disabled={busy}>
          {busy ? '保存中…' : '保存'}
        </button>
      </div>}

      {msg && <p className="buddy-msg">{msg}</p>}
      {error && <div className="error-inline">{error}</div>}

      {crop && (
        <div className="crop-mask">
          <div className="crop-card">
            <p className="crop-title">拖动调整位置，滑动缩放</p>

            <div
              className="crop-stage"
              style={{ width: STAGE, height: STAGE }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <img
                src={crop.src}
                alt=""
                draggable={false}
                style={{
                  width: renderW,
                  height: renderH,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
                }}
              />
              <span className="crop-ring" />
            </div>

            <input
              className="crop-zoom"
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={zoom}
              onChange={(e) => onZoom(Number(e.target.value))}
            />

            <div className="crop-btns">
              <button type="button" className="buddy-btn" onClick={() => setCrop(null)}>
                取消
              </button>
              <button type="button" className="buddy-btn ok" onClick={confirmCrop}>
                就用这块
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
