// 存储层：统一用 @libsql/client。
// 本地走 file:（零依赖、离线可用），线上走 Turso 的 HTTP 接口，同一份 SQL。
// 这样开发时和部署后跑的是同一套代码，不存在"本地好好的、线上挂了"。

import { createClient } from '@libsql/client';
import path from 'node:path';
import fs from 'node:fs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS goals (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    goal_type   TEXT NOT NULL,
    start_date  TEXT NOT NULL,
    total_days  INTEGER NOT NULL,
    input       TEXT NOT NULL,
    plan        TEXT NOT NULL,
    created_at  TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS checkins (
    goal_id      TEXT NOT NULL,
    date         TEXT NOT NULL,
    task_index   INTEGER NOT NULL,
    status       TEXT NOT NULL,
    actual_hours REAL,
    updated_at   TEXT NOT NULL,
    PRIMARY KEY (goal_id, date, task_index)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_checkins_goal ON checkins(goal_id)`,
  `CREATE TABLE IF NOT EXISTS reports (
    goal_id     TEXT NOT NULL,
    week_index  INTEGER NOT NULL,
    stats       TEXT NOT NULL,
    report      TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    PRIMARY KEY (goal_id, week_index)
  )`,
];

function resolveTarget() {
  const remote = process.env.TURSO_DATABASE_URL;
  if (remote) {
    return { url: remote, authToken: process.env.TURSO_AUTH_TOKEN };
  }

  // Vercel 的文件系统只读，没配 Turso 时退到 /tmp：
  // 能打开、能操作，但实例重启就没了。只用于"先看看能不能打开"。
  if (process.env.VERCEL) {
    console.warn('[db] 未配置 TURSO_DATABASE_URL，临时使用 /tmp，数据不会持久化');
    return { url: 'file:/tmp/study.db', authToken: undefined };
  }

  const dir = path.join(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'study.db').replace(/\\/g, '/');
  return { url: `file:${file}`, authToken: undefined };
}

async function createDb() {
  const { url, authToken } = resolveTarget();
  const client = createClient({ url, authToken });

  for (const sql of SCHEMA) {
    await client.execute(sql);
  }

  console.log(url.startsWith('file:') ? `[db] 本地文件 ${url.slice(5)}` : '[db] Turso 远程');
  return client;
}

// dev 热更新会反复执行模块，缓存住连接和建表
function getClient() {
  if (!globalThis.__studyCoachDb) {
    globalThis.__studyCoachDb = createDb();
  }
  return globalThis.__studyCoachDb;
}

export async function all(sql, args = []) {
  const client = await getClient();
  const result = await client.execute({ sql, args });
  return result.rows;
}

export async function run(sql, args = []) {
  const client = await getClient();
  await client.execute({ sql, args });
}

export function usingRemote() {
  return Boolean(process.env.TURSO_DATABASE_URL);
}
