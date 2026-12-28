'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { requestJSON } from '@/lib/fetcher';

export default function ScanPage() {
  const videoRef = useRef(null);
  const [status, setStatus] = useState('启动中…');
  const [result, setResult] = useState('');
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const stopRef = useRef(false);

  useEffect(() => {
    let stream = null;
    let timer = null;

    (async () => {
      if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
        setStatus('这个浏览器不支持扫码，请手动输入号码');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setStatus('把二维码放进框里');

        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => {
          if (stopRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (!codes?.length) return;
            const text = codes[0].rawValue || '';
            const m = text.match(/SC:(\d{6})/) || text.match(/(\d{6})/);
            if (!m) return;
            stopRef.current = true;
            setStatus('扫到了');
            setResult(m[1]);
            clearInterval(timer);
          } catch {
            /* 忽略单帧失败 */
          }
        }, 500);
      } catch {
        setStatus('打不开摄像头，请允许权限，或手动输入号码');
      }
    })();

    return () => {
      stopRef.current = true;
      if (timer) clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function invite(code) {
    const value = String(code || '').trim();
    if (!/^\d{6}$/.test(value)) {
      setError('需要 6 位号码');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await requestJSON('/api/buddies', { method: 'POST', body: { phone: value } });
      setStatus(res.message || '邀请已发出');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>扫一扫</h1>
        </div>
      </header>

      <div className="scan-box">
        <video ref={videoRef} className="scan-video" muted playsInline />
        <span className="scan-frame" />
      </div>

      <p className="scan-status">{status}</p>

      {result && (
        <button className="primary" type="button" disabled={busy} onClick={() => invite(result)}>
          {busy ? '发送中…' : `加好友（${result}）`}
        </button>
      )}

      {error && <div className="error-inline">{error}</div>}

      <div className="scan-manual">
        <p className="muted">或者手动输入对方的号码</p>
        <div className="add-row">
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="6 位号码"
            inputMode="numeric"
          />
          <button className="buddy-btn ok" type="button" disabled={busy} onClick={() => invite(manual)}>
            邀请
          </button>
        </div>
      </div>
    </div>
  );
}
