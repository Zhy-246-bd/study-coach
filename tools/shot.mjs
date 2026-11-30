// 用 Chrome DevTools Protocol 截图：可以模拟真实手机宽度，也能整页截取。
// 用法：node tools/shot.mjs <url> <输出路径> [宽] [高] [mobile=1]

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;

const [url, out, w = '390', h = '844', mobile = '1', cookie = '', full = '1'] = process.argv.slice(2);
if (!url || !out) {
  console.error('用法: node tools/shot.mjs <url> <out.png> [width] [height] [mobile]');
  process.exit(1);
}

const width = Number(w);
const height = Number(h);
const isMobile = mobile === '1';

const profile = path.join(process.env.TEMP, `edge-cdp-${Date.now()}`);
const browser = spawn(
  EDGE,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--disable-extensions',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevtools() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  throw new Error('DevTools 端口没起来');
}

try {
  await waitForDevtools();

  // 新建一个标签页
  let target;
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
    target = await res.json();
  } catch {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`);
    target = await res.json();
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));

  await send('Page.enable');

  // 需要登录态时传入 "name=value"
  if (cookie) {
    await send('Network.enable');
    const idx = cookie.indexOf('=');
    const name = cookie.slice(0, idx);
    const value = cookie.slice(idx + 1);
    await send('Network.setCookie', { name, value, url });
  }
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: isMobile,
  });

  await send('Page.navigate', { url });
  // 本地页面已经构建好，4 秒足够完成渲染与字体加载
  await sleep(4000);

  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    // 整页截图会把 fixed 元素画在视口位置；要看首屏就传 full=0
    captureBeyondViewport: full === '1',
  });

  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(`saved ${out} (${width}x${height}, mobile=${isMobile})`);

  ws.close();
} finally {
  browser.kill();
}
