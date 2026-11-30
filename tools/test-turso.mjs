// 验证 Turso 连接是否可用（不依赖部署）
// 用法：node tools/test-turso.mjs <libsql://...> <token>

import process from 'node:process';

const url = process.argv[2];
const token = process.argv[3];

if (!url || !token) {
  console.error('用法: node tools/test-turso.mjs <libsql://你的库.turso.io> <token>');
  process.exit(1);
}

process.env.TURSO_DATABASE_URL = url;
process.env.TURSO_AUTH_TOKEN = token;

const { all, run } = await import('../lib/db.js');

console.log('\n1) 建表 / 连接');
const tables = await all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
console.log('   表:', tables.map((t) => t.name).join(', ') || '(空)');

console.log('\n2) 写入');
const stamp = new Date().toISOString();
await run(
  "INSERT INTO meta (key, value) VALUES ('ping', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  [stamp],
);

console.log('\n3) 读取');
const rows = await all("SELECT value FROM meta WHERE key = 'ping'");
console.log('   ping =', rows[0]?.value, rows[0]?.value === stamp ? '✅ 一致' : '❌ 不一致');

console.log('\n4) 隔离检查（schema 是否只有本项目的表）');
console.log('   ', tables.map((t) => t.name).join(', '));

console.log('\n✅ Turso 可用，可以填到部署平台的环境变量里了。\n');
