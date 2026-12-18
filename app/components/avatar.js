'use client';

/**
 * 头像：有图就显示图，没图用首字 + 按名字生成的稳定色块。
 *
 * 为什么要"按名字生成颜色"：
 * 所有人都用同一个灰色圆形占位是最典型的模板感。
 * 同一个名字永远得到同一个颜色，换页面不会变色。
 */

// 一组低饱和度、和整体米白底能共存的颜色。
// 顺序和取值是手动挑的，不是调色板随机取的——避免出现刺眼的纯红纯蓝。
const PALETTE = [
  { bg: '#d9e5ea', fg: '#1a5a72' }, // 冷青
  { bg: '#e8dcc8', fg: '#7a5f30' }, // 沙棕
  { bg: '#dfe3d5', fg: '#4d6338' }, // 苔绿
  { bg: '#e6d9dc', fg: '#7d4450' }, // 藕粉
  { bg: '#dde0e8', fg: '#465070' }, // 灰蓝
  { bg: '#ecdccc', fg: '#8a5330' }, // 陶土
  { bg: '#d8e3df', fg: '#356056' }, // 松绿
  { bg: '#e3dbe6', fg: '#5c4368' }, // 灰紫
];

function hashOf(text) {
  let h = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function colorFor(name) {
  return PALETTE[hashOf(name) % PALETTE.length];
}

export default function Avatar({ name, src, size = 38, className = '', ring = false }) {
  const letter = String(name || '?').trim().slice(0, 1).toUpperCase() || '?';
  const c = colorFor(name);
  const style = { width: size, height: size };

  if (src) {
    return (
      <span className={`av ${className} ${ring ? 'ring' : ''}`} style={style}>
        <img src={src} alt="" />
      </span>
    );
  }

  return (
    <span
      className={`av letter ${className} ${ring ? 'ring' : ''}`}
      style={{ ...style, background: c.bg, color: c.fg, fontSize: Math.round(size * 0.42) }}
      aria-hidden
    >
      {letter}
    </span>
  );
}