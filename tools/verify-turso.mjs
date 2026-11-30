// 从 .turso.env 读取凭据并验证 Turso 连接。
// 凭据不经过命令行参数，也不会被打印出来。

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const file = path.join(root, '.turso.env');

if (!fs.existsSync(file)) {
  console.error('找不到 .turso.env');
  process.exit(1);
}

const env = {};
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z_]+)\s*=\s*(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '').trim();
}

const url = env.TURSO_DATABASE_URL;
const token = env.TURSO_AUTH_TOKEN;

console.log('读到配置：');
console.log('  URL  :', url ? `${url.slice(0, 22)}…（${url.length} 字符）` : '❌ 空');
console.log('  TOKEN:', token ? `${token.slice(0, 6)}…（${token.length} 字符）` : '❌ 空');

if (!url || !token) {
  console.error('\n❌ 两个值都要填。用记事本打开 .turso.env，等号后面不要留空。');
  process.exit(1);
}
if (!url.startsWith('libsql://') && !url.startsWith('https://')) {
  console.error('\n❌ URL 应该以 libsql:// 开头，当前是:', url.slice(0, 12));
  process.exit(1);
}

process.env.TURSO_DATABASE_URL = url;
process.env.TURSO_AUTH_TOKEN = token;

const { all, run } = await import('../lib/db.js');

console.log('\n1) 连接并建表');
const tables = await all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
console.log('   表:', tables.map((t) => t.name).join(', '));

console.log('\n2) 写入');
const stamp = new Date().toISOString();
await run(
  "INSERT INTO meta (key, value) VALUES ('ping', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  [stamp],
);

console.log('\n3) 读取');
const rows = await all("SELECT value FROM meta WHERE key = 'ping'");
const ok = rows[0]?.value === stamp;
console.log('   ping =', rows[0]?.value, ok ? '✅ 一致' : '❌ 不一致');

console.log('\n4) 延迟测试（连写 5 次取平均）');
const t0 = Date.now();
for (let i = 0; i < 5; i++) {
  await run("UPDATE meta SET value = ? WHERE key = 'ping'", [new Date().toISOString()]);
}
console.log(`   平均每次 ${Math.round((Date.now() - t0) / 5)} ms`);

if (!ok) process.exit(1);
console.log('\n✅ Turso 可用。27 号额度恢复后，把这两个值填到 Netlify 就能部署。\n');
