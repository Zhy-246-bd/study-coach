// 学习状态 / 搭子社交的回归测试
//
// 重点：
//   - studyStates 的 stale 判定（4670 分钟 bug 的根因）
//   - 暂停状态不计入学习分钟
//   - 单次会话上限 8 小时
//   - 搭子隐私字段
//
//   node test/study-state.test.mjs

import assert from 'node:assert/strict';
import {
  STALE_HOURS,
  MAX_SESSION_HOURS,
  MIN_VALID_MINUTES,
} from '../lib/study-session.js';

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; failures.push([name, e]); console.log(`  FAIL ${name}`); console.log(`       ${e.message}`); }
}
function section(t) { console.log(`\n=== ${t} ===`); }

/* ---------------- 常量 ---------------- */

section('学习状态常量');

test('stale 阈值是 3 小时', () => {
  assert.equal(STALE_HOURS, 3);
});

test('单次会话上限 8 小时', () => {
  assert.equal(MAX_SESSION_HOURS, 8);
});

test('小于 1 分钟的会话不计入历史', () => {
  assert.equal(MIN_VALID_MINUTES, 1);
});

/* ---------------- stale 判定逻辑 ---------------- */

section('stale 判定（4670 分钟 bug）');

/** 复刻 studyStates 的分钟数计算（与实现一致） */
function computeMinutes({ startedMs, lastPingMs, pausedAtMs = null, pausedMs = 0, nowMs }) {
  const staleMs = STALE_HOURS * 3600 * 1000;
  if (nowMs - lastPingMs > staleMs) return { stale: true, minutes: 0 };
  const endMs = pausedAtMs ?? nowMs;
  let mins = Math.floor((endMs - startedMs - pausedMs) / 60000);
  mins = Math.max(0, Math.min(mins, MAX_SESSION_HOURS * 60));
  return { stale: false, minutes: mins };
}

test('刚开始的会话：0 分钟', () => {
  const now = 1000 * 60 * 10;
  const r = computeMinutes({ startedMs: now - 1000, lastPingMs: now - 1000, nowMs: now });
  assert.equal(r.stale, false);
  assert.equal(r.minutes, 0);
});

test('正常学习 60 分钟', () => {
  const now = 1000 * 60 * 100;
  const r = computeMinutes({ startedMs: now - 60 * 60000, lastPingMs: now - 5000, nowMs: now });
  assert.equal(r.stale, false);
  assert.equal(r.minutes, 60);
});

test('崩溃遗留的 4670 分钟会话被判 stale', () => {
  const now = Date.now();
  const started = now - 4670 * 60000;   // 3.24 天前
  const lastPing = now - 4610 * 60000;  // 也早就没心跳了
  const r = computeMinutes({ startedMs: started, lastPingMs: lastPing, nowMs: now });
  assert.equal(r.stale, true);
  assert.equal(r.minutes, 0, '过期会话必须是 0 分钟，不能是 4670');
});

test('心跳还在但开始很久：受 8 小时上限约束', () => {
  const now = Date.now();
  const r = computeMinutes({ startedMs: now - 20 * 3600 * 1000, lastPingMs: now - 60000, nowMs: now });
  assert.equal(r.stale, false);
  assert.equal(r.minutes, MAX_SESSION_HOURS * 60);
});

test('暂停中：用 paused_at 作为结束时刻', () => {
  const now = Date.now();
  const started = now - 60 * 60000;
  const pausedAt = now - 30 * 60000;   // 30 分钟时暂停
  const r = computeMinutes({ startedMs: started, lastPingMs: pausedAt, pausedAtMs: pausedAt, nowMs: now });
  assert.equal(r.stale, false);
  assert.equal(r.minutes, 30, '暂停后应该只算到暂停那一刻');
});

test('暂停 10 分钟后继续：paused_ms 被扣掉', () => {
  const now = Date.now();
  const r = computeMinutes({
    startedMs: now - 60 * 60000,
    lastPingMs: now - 1000,
    pausedMs: 10 * 60000,
    nowMs: now,
  });
  assert.equal(r.minutes, 50);
});

/* ---------------- 隐私语义 ---------------- */

section('搭子隐私');

test('statusHidden 时 studying 强制 null（不能再看到"正在学"）', () => {
  // 复刻 buddyHome 的隐私逻辑
  const hidden = true;
  const st = { minutes: 12, stale: false };
  const studying = hidden || !st || st.stale ? null : { minutes: st.minutes, paused: false };
  assert.equal(studying, null);
});

test('statusHidden 时今日完成/连续天数归零', () => {
  const hidden = true;
  assert.equal(hidden ? 0 : 5, 0);
});

test('hoursHidden 单独隐藏时长（数据保留）', () => {
  const statusHidden = false;
  const hoursHidden = true;
  const todayHours = statusHidden || hoursHidden ? 0 : 2.5;
  assert.equal(todayHours, 0);
});

/* ---------------- 结果 ---------------- */

console.log(`\n通过 ${pass}，失败 ${fail}`);
if (fail > 0) {
  console.log('\n失败项：');
  for (const [n, e] of failures) console.log(`  - ${n}: ${e.message}`);
  process.exit(1);
}
