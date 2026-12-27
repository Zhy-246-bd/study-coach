// 客户端 GET 请求的轻量去重。
//
// 场景：底栏（tab-bar）和自习条（study-bar）都会轮询 /api/buddies，
// 同一时刻可能发两次同样的请求（线上那接口要 3 秒）。这里把 300ms 内的
// 同一 URL 合并成一次请求，并共享结果。

const inflight = new Map(); // url -> { promise, at }
const DEDUPE_MS = 300;

/**
 * fetch 一个 GET 接口；300ms 内同一 URL 的并发请求合并。
 * @param {string} url
 * @returns {Promise<any>} 解析后的 JSON（失败时抛错）
 */
export function fetchDeduped(url) {
  const now = Date.now();
  const hit = inflight.get(url);
  if (hit && now - hit.at < DEDUPE_MS) return hit.promise;

  const promise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .finally(() => {
      // 只在还是这一次请求时才清（防覆盖更新的另一个请求）
      const cur = inflight.get(url);
      if (cur && cur.promise === promise) inflight.delete(url);
    });

  inflight.set(url, { promise, at: now });
  return promise;
}
