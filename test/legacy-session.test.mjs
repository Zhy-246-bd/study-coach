// 旧版自习记录兼容的回归测试
//
// 场景：本轮之前写入的会话，没有 net_seconds 字段（或为 null）
// 要求：时长不能丢、暂停照扣、异常数据不炸统计
//
//   node test/legacy-session.test.mjs

import assert from 'node:assert/strict';
import { aggregate, sessionMinutes } from '../lib/study-time.js';

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; failures.push([name, e]); console.log(`  FAIL ${name}`); console.log(`       ${e.message}`); }
}
function section(t) { console.log(`\n=== ${t} ===`); }

const MIN = 60_000;

section('1. 旧记录：没有 net_seconds 字段');

test('字段完全不存在时按时间差算', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T10:45:00Z',
    // 没有 net_seconds，也没有 paused_ms
  };
  assert.equal(sessionMinutes(s), 45, `应算出 45 分钟，实际 ${sessionMinutes(s)}`);
});

test('net_seconds 为 null 时回退到时间差', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T11:00:00Z',
    net_seconds: null,
  };
  assert.equal(sessionMinutes(s), 60);
});

test('net_seconds 为 undefined 时回退', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T10:30:00Z',
    net_seconds: undefined,
  };
  assert.equal(sessionMinutes(s), 30);
});

section('2. 旧记录：paused_ms 缺失或异常');

test('旧记录有 paused_ms 时照扣', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T11:00:00Z',
    paused_ms: 20 * MIN,
  };
  assert.equal(sessionMinutes(s), 40);
});

test('paused_ms 为 null 当 0', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T10:30:00Z',
    paused_ms: null,
  };
  assert.equal(sessionMinutes(s), 30);
});

test('paused_ms 是字符串 "1200000" 也能识别', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T11:00:00Z',
    paused_ms: '1200000',
  };
  assert.equal(sessionMinutes(s), 40);
});

test('paused_ms 是负数（脏数据）当 0', () => {
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T10:30:00Z',
    paused_ms: -5000,
  };
  assert.equal(sessionMinutes(s), 30);
});

section('3. net_seconds = 0 是有效值');

test('net_seconds 为 0 时不回退到时间差', () => {
  // 这条会话全程暂停，净时长确实是 0。
  // 如果把它当"没有值"去算时间差，就会凭空多出 60 分钟。
  const s = {
    started_at: '2026-12-01T10:00:00Z',
    ended_at: '2026-12-01T11:00:00Z',
    net_seconds: 0,
    paused_ms: 60 * MIN,
  };
  assert.equal(sessionMinutes(s), 0, '净时长应是 0');
});

section('4. 旧记录混在新记录里，统计不能歪');

test('新旧混合聚合正确', () => {
  const stats = aggregate(
    [],
    [
      // 旧记录：没有 net_seconds，60 分钟
      { started_at: '2026-12-20T09:00:00Z', ended_at: '2026-12-20T10:00:00Z', task_id: null },
      // 新记录：有 net_seconds，实际 30 分钟（暂停了 30 分钟）
      {
        started_at: '2026-12-20T11:00:00Z',
        ended_at: '2026-12-20T12:00:00Z',
        net_seconds: 1800,
        paused_ms: 30 * MIN,
        task_id: null,
      },
    ],
  );
  // 1.0 + 0.5 = 1.5 小时
  assert.equal(stats.freeHours, 1.5, `应为 1.5 小时，实际 ${stats.freeHours}`);
});

test('旧记录挂机跨天仍被截断', () => {
  const s = {
    started_at: '2026-12-19T10:00:00Z',
    ended_at: '2026-12-20T10:00:00Z',
  };
  assert.equal(sessionMinutes(s) / 60, 8, '应截断到 8 小时');
});

section('5. 脏数据不炸');

test('end 早于 start 算 0', () => {
  const s = { started_at: '2026-12-01T11:00:00Z', ended_at: '2026-12-01T10:00:00Z' };
  assert.equal(sessionMinutes(s), 0);
});

test('时间格式错误算 0', () => {
  assert.equal(sessionMinutes({ started_at: 'not-a-date', ended_at: '2026-12-01T10:00:00Z' }), 0);
});

test('空对象算 0', () => {
  assert.equal(sessionMinutes({}), 0);
  assert.equal(sessionMinutes(null), 0);
});

console.log(`\n${'='.repeat(50)}`);
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail > 0) process.exit(1);