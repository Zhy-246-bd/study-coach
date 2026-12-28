'use client';

import { useEffect, useState } from 'react';

const OPTIONS = [
  { key: 'light', label: '浅色' },
  { key: 'dark', label: '深色' },
];

/** 配色：暖纸（现在的陶土橙）/ 墨绿（早期那套 iOS 绿） */
const PALETTES = [
  { key: 'warm', label: '暖纸', dot: '#b8501f' },
  { key: 'green', label: '墨绿', dot: '#4c8c6b' },
];

function applyTheme(key) {
  document.documentElement.dataset.theme = key === 'dark' ? 'dark' : 'light';
}

function applyPalette(key) {
  // warm 是默认配色，不写属性；green 才加 data-palette
  if (key && key !== 'warm') document.documentElement.dataset.palette = key;
  else delete document.documentElement.dataset.palette;
}

export default function SettingsClient() {
  const [theme, setTheme] = useState('light');
  const [palette, setPalette] = useState('warm');

  useEffect(() => {
    const raw = localStorage.getItem('theme');
    // 旧的「跟随系统」统一落到浅色，并写回去避免下次再读
    const saved = raw === 'dark' ? 'dark' : 'light';
    if (raw && raw !== saved) {
      try {
        localStorage.setItem('theme', saved);
      } catch {
        /* 忽略 */
      }
    }
    setTheme(saved);
    applyTheme(saved);

    const savedPalette = localStorage.getItem('palette') || 'warm';
    setPalette(savedPalette);
    applyPalette(savedPalette);
  }, []);

  function choose(key) {
    setTheme(key);
    localStorage.setItem('theme', key);
    applyTheme(key);
  }

  function choosePalette(key) {
    setPalette(key);
    localStorage.setItem('palette', key);
    applyPalette(key);
  }

  return (
    <>
      <div className="segmented" role="radiogroup" aria-label="外观">
        {OPTIONS.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={theme === o.key}
            className={`seg ${theme === o.key ? 'on' : ''}`}
            onClick={() => choose(o.key)}
          >
            {o.label}
          </button>
        ))}
      </div>

      <div className="palette-row" role="radiogroup" aria-label="配色">
        {PALETTES.map((p) => (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={palette === p.key}
            className={`palette-chip ${palette === p.key ? 'on' : ''}`}
            onClick={() => choosePalette(p.key)}
          >
            <span className="palette-dot" style={{ background: p.dot }} />
            {p.label}
          </button>
        ))}
      </div>
    </>
  );
}