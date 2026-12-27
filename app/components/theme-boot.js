'use client';
import { useEffect } from 'react';

/**
 * 主题引导（客户端）：在 hydration 之后设置 data-theme。
 *
 * 之前放在 <head> 的内联脚本里，hydration 前就改了 <html data-theme>，
 * React 19 对比 SSR 的 html 属性发现多了一个 data-theme → React 418。
 * 改到这里（useEffect）设置：SSR 与客户端首帧都不带 data-theme，一致。
 */
export default function ThemeBoot() {
  useEffect(() => {
    try {
      const q = new URLSearchParams(location.search).get('theme');
      const t = q || localStorage.getItem('theme') || 'system';
      const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    } catch {
      /* 忽略 */
    }
  }, []);
  return null;
}