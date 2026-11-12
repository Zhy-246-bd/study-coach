// 最小可用的 service worker：让浏览器认为这是可安装的 PWA。
// 策略刻意保守——只对页面跳转做「网络优先、断网回退缓存」，
// 静态资源交给浏览器自己的 HTTP 缓存，避免和 Next 的版本管理打架。

const CACHE = 'study-coach-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', '/icons/icon-192.png']))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.mode !== 'navigate') return;

  event.respondWith(
    fetch(request).catch(() => caches.match('/').then((hit) => hit || Response.error())),
  );
});
