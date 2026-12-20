'use client';

/**
 * 纯文字动态的"底纸"。
 *
 * 参照抖音文字动态：不是纯黑背景，而是给几套配色和图案，
 * 让一条文字也能有点样子。每套都是一个 key，存进 moments.bg。
 *
 * 全部用 CSS 画（渐变 + 重复径向渐变），不加载图片，
 * 所以不会增加请求，也不会糊。
 */

export const TEXT_BACKGROUNDS = [
  { key: 'dot-pink', name: '粉点', ink: '#241f1a' },
  { key: 'dot-blue', name: '蓝点', ink: '#1b2a33' },
  { key: 'paper', name: '米纸', ink: '#241f1a' },
  { key: 'mint', name: '薄荷', ink: '#1c2a22' },
  { key: 'night', name: '夜墨', ink: '#f2ece2' },
];

export const DEFAULT_BG = 'dot-pink';

/** 取某个 key 的墨色，文字颜色跟着底纸走 */
export function inkOf(key) {
  return (TEXT_BACKGROUNDS.find((b) => b.key === key) || TEXT_BACKGROUNDS[0]).ink;
}

export default function TextBackdrop({ bg = DEFAULT_BG, children }) {
  return (
    <div className={`tb tb-${bg}`}>
      {children}
    </div>
  );
}