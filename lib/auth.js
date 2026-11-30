// 认证：密码哈希 + 签名会话 cookie。
// 全部用 Node 内置 crypto，不引入任何第三方库。

import { cookies } from 'next/headers';
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';
import { all, run } from './db.js';

const COOKIE = 'sc_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 天

/* ---------------- 密码 ---------------- */

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${key}`;
}

export function verifyPassword(password, stored) {
  const [alg, salt, key] = String(stored).split(':');
  if (alg !== 'scrypt' || !salt || !key) return false;

  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, 'hex');
  if (derived.length !== expected.length) return false;

  return timingSafeEqual(derived, expected);
}

/* ---------------- 会话 ---------------- */

// 签名密钥存在库里，第一次启动时随机生成，不用手动配置
async function sessionSecret() {
  const rows = await all("SELECT value FROM meta WHERE key = 'session_secret'");
  if (rows.length > 0) return rows[0].value;

  const secret = randomBytes(32).toString('hex');
  await run("INSERT OR IGNORE INTO meta (key, value) VALUES ('session_secret', ?)", [secret]);

  const again = await all("SELECT value FROM meta WHERE key = 'session_secret'");
  return again[0].value;
}

function sign(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export async function createSession(userId) {
  const exp = Date.now() + MAX_AGE * 1000;
  const payload = `${userId}.${exp}`;
  const token = `${payload}.${sign(payload, await sessionSecret())}`;

  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE,
    // 注意：不加 secure，否则用 http://IP 访问时登录会失效
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(COOKIE);
}

export async function getCurrentUser() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [userId, exp, signature] = parts;
  const expected = sign(`${userId}.${exp}`, await sessionSecret());

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Number(exp) < Date.now()) return null;

  const rows = await all('SELECT id, username FROM users WHERE id = ?', [userId]);
  if (rows.length === 0) return null;

  return { id: rows[0].id, username: rows[0].username };
}
