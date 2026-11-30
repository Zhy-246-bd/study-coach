'use client';

import { useState } from 'react';

export default function QrDialog({ svg, code, name }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('');

  async function save() {
    try {
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();

      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });

      const size = 640;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);

      const png = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = png;
      a.download = `学习教练-${code}.png`;
      a.click();
      URL.revokeObjectURL(url);
      setSaved('已保存到相册/下载');
      setTimeout(() => setSaved(''), 3000);
    } catch {
      setSaved('保存失败，长按图片试试');
    }
  }

  return (
    <>
      <button className="id-qr" type="button" onClick={() => setOpen(true)} aria-label="我的二维码">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <path d="M3 11h8V3H3v8zm2-6h4v4H5V5zm8-2v8h8V3h-8zm6 6h-4V5h4v4zM3 21h8v-8H3v8zm2-6h4v4H5v-4zm13-2h-2v2h-2v-2h-2v-2h2v-2h2v2h2v2zm-4 4h2v2h-2v-2zm2 2h2v2h-2v-2zm-4-2h2v2h-2v-2zm2-4h2v2h-2v-2z" />
        </svg>
      </button>

      {open && (
        <div className="qr-mask" onClick={() => setOpen(false)} role="presentation">
          <div className="qr-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="我的二维码">
            <p className="qr-dialog-title">我的二维码</p>

            <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} />

            <p className="qr-dialog-name">{name}</p>
            <p className="qr-dialog-code">学习号 {code}</p>

            <div className="qr-dialog-btns">
              <button className="buddy-btn" type="button" onClick={() => setOpen(false)}>
                关闭
              </button>
              <button className="buddy-btn ok" type="button" onClick={save}>
                保存二维码
              </button>
            </div>

            {saved && <p className="qr-saved">{saved}</p>}
          </div>
        </div>
      )}
    </>
  );
}
