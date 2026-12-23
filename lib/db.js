// 存储层：统一用 @libsql/client。
// 本地走 file:（零依赖、离线可用），线上走 Turso 的 HTTP 接口，同一份 SQL。

import path from 'node:path';
import fs from 'node:fs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS goals (
    id          TEXT PRIMARY KEY,
    user_id     TEXT,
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
    real_hours   REAL,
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
  `CREATE TABLE IF NOT EXISTS buddies (
    id           TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL,
    addressee_id TEXT NOT NULL,
    status       TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    decided_at   TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_buddies_pair ON buddies(requester_id, addressee_id)`,
  `CREATE INDEX IF NOT EXISTS idx_buddies_addr ON buddies(addressee_id)`,
  `CREATE TABLE IF NOT EXISTS buddy_messages (
    id         TEXT PRIMARY KEY,
    from_id    TEXT NOT NULL,
    to_id      TEXT NOT NULL,
    text       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'text'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_buddy_msg_pair ON buddy_messages(from_id, to_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS buddy_reads (
    user_id      TEXT NOT NULL,
    other_id     TEXT NOT NULL,
    last_read_at TEXT NOT NULL,
    PRIMARY KEY (user_id, other_id)
  )`,
  `CREATE TABLE IF NOT EXISTS buddy_study_invites (
    id         TEXT PRIMARY KEY,
    from_id    TEXT NOT NULL,
    to_id      TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    decided_at TEXT,
    ended_at   TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bsi_to ON buddy_study_invites(to_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_bsi_from ON buddy_study_invites(from_id, status)`,
];

function resolveTarget() {
  const remote = process.env.TURSO_DATABASE_URL;
  if (remote) {
    return { url: remote, authToken: process.env.TURSO_AUTH_TOKEN };
  }

  // 托管平台的文件系统只读，没配 Turso 时退到 /tmp
  if (process.env.VERCEL || process.env.NETLIFY) {
    console.warn('[db] 未配置 TURSO_DATABASE_URL，临时使用 /tmp，数据不会持久化');
    return { url: 'file:/tmp/study.db', authToken: undefined };
  }

  const dir = path.join(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'study.db').replace(/\\/g, '/');
  return { url: `file:${file}`, authToken: undefined };
}

// 老数据库补列：CREATE TABLE IF NOT EXISTS 不会给已存在的表加字段
async function ensureColumn(client, table, column, ddl) {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  const exists = info.rows.some((row) => row.name === column);
  if (!exists) {
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`[db] 迁移：${table} 增加 ${column}`);
  }
}

async function makeClient(url, authToken) {
  // 远程走 HTTP 客户端：不带原生 .node，serverless 才跑得起来
  if (/^(libsql|https?|wss):/.test(url)) {
    const { createClient } = await import('@libsql/client/web');
    return createClient({ url, authToken });
  }
  // 本地文件才用带原生模块的完整版
  const { createClient } = await import('@libsql/client');
  return createClient({ url, authToken });
}

async function createDb() {
  const { url, authToken } = resolveTarget();
  const client = await makeClient(url, authToken);

  for (const sql of SCHEMA) {
    await client.execute(sql);
  }
  await ensureColumn(client, 'goals', 'user_id', 'user_id TEXT');
  // 计划归档：非空表示已归档，列表里默认折叠
  await ensureColumn(client, 'goals', 'archived_at', 'archived_at TEXT');
  // 标记这份计划是不是离线（模型不可用时）生成的
  await ensureColumn(client, 'goals', 'offline', 'offline INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(client, 'users', 'phone', 'phone TEXT');
  await ensureColumn(client, 'users', 'code', 'code TEXT');
  await ensureColumn(client, 'users', 'nickname', 'nickname TEXT');
  await ensureColumn(client, 'users', 'avatar', 'avatar TEXT');

  // actual_hours 历史上存的是"任务预估时长"，不是真实耗时。
  // real_hours 单独存用户打卡后填的"实际用了多久"，
  // 这样两者不混，后续才能拿真实数据校准预估。
  await ensureColumn(client, 'checkins', 'real_hours', 'real_hours REAL');

  // 用户手动改过任务时长时留一条记录。
  // 计划本体里存的是"改后的值"，但如果用户之后又重建了计划，
  // 原值就找不回来了——这张表留下"他觉得该是多少"的证据，用来学偏好。
  await client.execute(`
    CREATE TABLE IF NOT EXISTS task_hour_edits (
      id         TEXT PRIMARY KEY,
      goal_id    TEXT NOT NULL,
      date       TEXT NOT NULL,
      task_index INTEGER NOT NULL,
      before_hours REAL,
      hours      REAL NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_task_hours_goal ON task_hour_edits(goal_id)`,
  );

  // 消息类型：text 普通留言 / poke 拍一拍 / like 给个赞。
  // 拍一拍、点赞都作为一条消息进聊天记录（像微信），所以沿用同一张表。
  await ensureColumn(client, 'buddy_messages', 'kind', "kind TEXT NOT NULL DEFAULT 'text'");

  // 用户级设置：目前用来存"是否允许搭子看见我刚完成的任务"。
  // 单独建表而不是复用 meta（meta 是全局键值，不适合放用户数据）。
  await client.execute(`
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id      TEXT PRIMARY KEY,
      show_task    INTEGER NOT NULL DEFAULT 0,
      daily_budget REAL NOT NULL DEFAULT 3,
      kv           TEXT NOT NULL DEFAULT '{}',
      updated_at   TEXT NOT NULL
    )
  `);

  // 多计划共享每天总时间：全局每日预算（小时）
  // 约定：ddl 里要带列名（和上面几行一致）
  await ensureColumn(client, 'user_settings', 'daily_budget', 'daily_budget REAL NOT NULL DEFAULT 3');

  // 通用设置键值（JSON 字符串）：
  //   pet_memory / pet_quiet / pet_said_<kind> / 以及设置页的学习偏好、外观、隐私、卷卷开关。
  // 说明：这张表是「一个用户一行」，不是 key/value 表。
  // 之前的 pet-memory.js 误把它当 key/value 用（SELECT ... WHERE key = ...），
  // 导致 no such column: key → /api/pet/memory 500。
  // 现在统一走 kv 这一列，由 lib/user-settings.js 封装读写。
  await ensureColumn(client, 'user_settings', 'kv', "kv TEXT NOT NULL DEFAULT '{}'");

  // 学习动态：像抖音"日常"，发文字/图片，7 天后自动看不到。
  // 不删数据，只在查询时按 created_at 过滤——万一以后要改周期，
  // 改一个常量就行，不用回补数据。
  await client.execute(`
    CREATE TABLE IF NOT EXISTS moments (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      text       TEXT NOT NULL DEFAULT '',
      image      TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_moments_user_time ON moments(user_id, created_at DESC)`,
  );

  // 谁看过哪条动态。用于"X 人看过"。
  // 同一个人看多次只算一次。
  await client.execute(`
    CREATE TABLE IF NOT EXISTS moment_views (
      moment_id  TEXT NOT NULL,
      viewer_id  TEXT NOT NULL,
      viewed_at  TEXT NOT NULL,
      PRIMARY KEY (moment_id, viewer_id)
    )
  `);

  // 纯文字动态的底纸样式。存一个 key（如 'dot-pink'），前端按 key 渲染。
  await ensureColumn(client, 'moments', 'bg', "bg TEXT NOT NULL DEFAULT ''");

  // 自习状态。一个用户同时只能有一个进行中的会话。
  // ended_at 为空表示还在学。
  await client.execute(`
    CREATE TABLE IF NOT EXISTS study_sessions (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at   TEXT,
      last_ping  TEXT NOT NULL,
      tasks_done INTEGER NOT NULL DEFAULT 0
    )
  `);

  // 专注自习增强：
  //   task_id / task_index  关联到具体学习任务（null = 自由自习）
  //   paused_ms             累计暂停时长（暂停期间不算学习）
  //   mode                  free | task | pomodoro
  //   pomodoro_min          番茄钟设定分钟数
  //   net_seconds           结束时算出的净学习秒数（服务端算，不信客户端）
  await ensureColumn(client, 'study_sessions', 'task_id', 'task_id TEXT');
  await ensureColumn(client, 'study_sessions', 'task_index', 'task_index INTEGER');
  await ensureColumn(client, 'study_sessions', 'paused_ms', 'paused_ms INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(client, 'study_sessions', 'paused_at', 'paused_at TEXT');
  await ensureColumn(client, 'study_sessions', 'mode', "mode TEXT NOT NULL DEFAULT 'free'");
  await ensureColumn(client, 'study_sessions', 'pomodoro_min', 'pomodoro_min INTEGER');
  await ensureColumn(client, 'study_sessions', 'net_seconds', 'net_seconds INTEGER');
  // 任务所属日期：任务专注时要记下「是计划里哪一天的第几项」，
  // 否则跨天结算时无法判断这段时长该算到哪天
  await ensureColumn(client, 'study_sessions', 'task_date', 'task_date TEXT');
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_sessions_user ON study_sessions(user_id, started_at DESC)`,
  );

  // ---------- 卷卷的记忆 ----------
  //
  // 按 user_id 隔离：每个账号只看得到自己的记忆和对话。
  await client.execute(
    `CREATE TABLE IF NOT EXISTS pet_memories (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      kind       TEXT NOT NULL,
      text       TEXT NOT NULL,
      weight     INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_pet_mem_user ON pet_memories(user_id, updated_at DESC)`,
  );

  await client.execute(
    `CREATE TABLE IF NOT EXISTS pet_chat (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      role       TEXT NOT NULL,
      text       TEXT NOT NULL,
      extra      TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )`,
  );
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_pet_chat_user ON pet_chat(user_id, created_at DESC)`,
  );

  // 卷卷执行过的计划调整，用于「撤销」
  await client.execute(
    `CREATE TABLE IF NOT EXISTS pet_actions (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      kind       TEXT NOT NULL,
      summary    TEXT NOT NULL,
      undo       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      undone_at  TEXT
    )`,
  );
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_pet_actions_user ON pet_actions(user_id, created_at DESC)`,
  );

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




