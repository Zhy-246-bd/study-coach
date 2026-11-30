// 模拟手机登录，观察跳转后的页面状态
// 用法：node tools/login-probe.mjs <baseUrl> [username] [password]

import { spawn } from 'node:child_process';
import fs from 'node:fs';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9339;
const [base = 'http://127.0.0.1:3000', username = 'bd', password = '123456'] = process.argv.slice(2);

const browser = spawn(
  EDGE,
  [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${process.env.TEMP}\\edge-login-${Date.now()}`,
    '--window-size=390,844',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break;
    } catch { /* 等浏览器起来 */ }
    await sleep(300);
  }

  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  const logs = [];

  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    const p = msg.params;
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push('[exception] ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    }
    if (msg.method === 'Network.loadingFailed') {
      logs.push(`[FAIL] ${p.errorText} ${p.type} blocked=${p.blockedReason || '-'}`);
    }
    if (msg.method === 'Network.responseReceived' && p.response.status >= 400) {
      const short = p.response.url.replace('https://donors-follows-land-feed.trycloudflare.com', '');
      logs.push(`[${p.response.status}] ${short.slice(0, 70)}`);
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const r = p.request;
      if (!/\.(js|css|png|woff2?|svg|ico|map)(\?|$)/.test(r.url)) {
        logs.push(`[req] ${r.method} ${r.url.replace('https://donors-follows-land-feed.trycloudflare.com', '')} cookie=${(r.headers?.Cookie || r.headers?.cookie || '-').slice(0, 30)}`);
      }
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  await send('Page.navigate', { url: `${base}/login` });
  await sleep(3000);

  const before = await send('Runtime.evaluate', {
    expression: `JSON.stringify({url: location.href, inputs: document.querySelectorAll('input').length, text: document.body.innerText.slice(0, 60)})`,
    returnByValue: true,
  });
  console.log('登录前:', before.result.value);

  // 填表并点击
  await send('Runtime.evaluate', {
    expression: `
      (() => {
        const set = (el, v) => {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(el, v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const inputs = document.querySelectorAll('input');
        set(inputs[0], ${JSON.stringify(username)});
        set(inputs[1], ${JSON.stringify(password)});
        const btn = document.querySelector('button[type="submit"]');
        if (btn) btn.click();
        return JSON.stringify({found: !!btn, values: [inputs[0].value, inputs[1].value]});
      })()
    `,
    returnByValue: true,
  }).then((r) => console.log('点击:', r.result.value));

  await sleep(5000);

  const after = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      url: location.href,
      title: document.title,
      inputs: document.querySelectorAll('input').length,
      bodyLen: document.body.innerText.length,
      text: document.body.innerText.replace(/\\s+/g,' ').slice(0, 120),
      cookie: document.cookie,
      hasCookie: document.cookie.includes('sc_session')
    })`,
    returnByValue: true,
  });
  console.log('登录后:', after.result.value);
  console.log('控制台:', logs.slice(-8).join('\n') || '(无输出)');

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(process.env.TEMP + '\\login-after.png', Buffer.from(shot.data, 'base64'));
  console.log('截图:', process.env.TEMP + '\\login-after.png');

  // 附加：长按计划列表，验证多选
  if (process.argv[5] === 'plans') {
    await send('Page.navigate', { url: `${base}/plans` });
    await sleep(2500);
    const pressed = await send('Runtime.evaluate', {
      expression: `(() => { const el = document.querySelector('.plan-row'); if (!el) return 'no-row'; el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return 'pressed'; })()`,
      returnByValue: true,
    });
    console.log('长按:', pressed.result.value);
    await sleep(900);
    const state = await send('Runtime.evaluate', {
      expression: `JSON.stringify({ bar: document.querySelector('.sel-bar')?.innerText.replace(/\\s+/g,' '), foot: document.querySelector('.sel-foot')?.innerText, selected: document.querySelectorAll('.plan-item.sel').length })`,
      returnByValue: true,
    });
    console.log('选择态:', state.result.value);
    const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(process.env.TEMP + '\\plans-select.png', Buffer.from(shot2.data, 'base64'));
    console.log('截图:', process.env.TEMP + '\\plans-select.png');
  }
} finally {
  browser.kill();
}
