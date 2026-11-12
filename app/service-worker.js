'use client';

import { useEffect } from 'react';

export default function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    // 开发环境也注册，这样用 npm run dev 演示时也能「添加到主屏幕」
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 注册失败不影响正常使用，忽略
    });
  }, []);

  return null;
}
