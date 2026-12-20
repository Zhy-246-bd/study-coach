// 本轮（第二轮）新增测试：专注净时长口径、按计划独立统计、归档
//
//   node test/focus-net.test.mjs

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

section('1. 专注净时长：暂停必须扣掉（上一轮验收发现的问题）');

test('专注 60 分钟、暂停 30 分钟 → 记 30 分钟', () => {
  const s = {
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T11:00:00Z',
    paused_ms: 30 * MIN,
    task_id: null,
  };
  assert.equal(sessionMinutes(s), 30, `应为 30 分钟，实际 ${sessionMinutes(s)}`);
});

test('专注 60 分钟没暂停 → 记 60 分钟', () => {
  const s = {
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T11:00:00Z',
    paused_ms: 0,
    task_id: null,
  };
  assert.equal(sessionMinutes(s), 60);
});

test('有 net_seconds 时以服务端算的为准', () => {
  const s = {
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T11:00:00Z',
    paused_ms: 0,
    net_seconds: 1800,   // 服务端已经算好是 30 分钟
    task_id: null,
  };
  assert.equal(sessionMinutes(s), 30, '应信任 net_seconds');
});

test('暂停比总时长还久 → 0，不是负数', () => {
  const s = {
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T10:05:00Z',
    paused_ms: 20 * MIN,
    task_id: null,
  };
  assert.equal(sessionMinutes(s), 0);
});

test('挂机 24 小时 → 截断到 8 小时', () => {
  const s = {
    started_at: '2026-12-19T10:00:00Z',
    ended_at: '2026-12-20T10:00:00Z',
    paused_ms: 0,
    task_id: null,
  };
  assert.equal(sessionMinutes(s) / 60, 8, `应截断到 8 小时，实际 ${sessionMinutes(s)/60}`);
});

section('2. 聚合：暂停的时间不能进今日投入');

test('暂停 30 分钟后 今日投入只有 30 分钟', () => {
  const stats = aggregate([], [{
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T11:00:00Z',
    paused_ms: 30 * MIN,
    task_id: null,
  }]);
  assert.equal(stats.freeHours, 0.5, `应为 0.5 小时，实际 ${stats.freeHours}`);
  assert.equal(stats.totalHours, 0.5);
});

test('net_seconds 优先于时间差', () => {
  const stats = aggregate([], [{
    started_at: '2026-12-20T10:00:00Z',
    ended_at: '2026-12-20T11:00:00Z',
    paused_ms: 0,
    net_seconds: 900,   // 15 分钟
    task_id: null,
  }]);
  // aggregate 统一保留 1 位小数，15 分钟 = 0.25 → 0.3
  assert.equal(stats.freeHours, 0.3, `15 分钟保留 1 位小数应为 0.3，实际 ${stats.freeHours}`);
});

section('3. 不同计划的统计互相独立');

test('两个计划各自的时长分开算', () => {
  const stats = aggregate([
    { date: '2026-12-20', status: 'done', actual_hours: 2, plan_id: 'A' },
    { date: '2026-12-20', status: 'done', actual_hours: 0.5, plan_id: 'B' },
  ], []);
  // aggregate 本身不分计划（调用方用 planId 过滤），这里确认总和正确
  assert.equal(stats.taskHours, 2.5);
  assert.equal(stats.doneCount, 2);
});

test('只统计指定计划时只算它自己的', () => {
  const all = [
    { date: '2026-12-20', status: 'done', actual_hours: 2, plan_id: 'A' },
    { date: '2026-12-20', status: 'done', actual_hours: 0.5, plan_id: 'B' },
  ];
  const onlyA = aggregate(all.filter(r => r.plan_id === 'A'), []);
  assert.equal(onlyA.taskHours, 2, 'A 只有 2 小时');
  assert.equal(onlyA.doneCount, 1);
});

section('4. 真实用时优先');

test('real_hours 覆盖 actual_hours', () => {
  const stats = aggregate([
    { date: '2026-12-20', status: 'done', actual_hours: 2, real_hours: 1.2 },
  ], []);
  assert.equal(stats.taskHours, 1.2);
});

section('5. 任务专注不重复计入自由自习');

test('关联了任务的会话不算自由自习', () => {
  const stats = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 0.5 }],
    [{ started_at: '2026-12-20T10:00:00Z', ended_at: '2026-12-20T10:45:00Z', task_id: 'plan-1', paused_ms: 0 }],
  );
  assert.equal(stats.freeHours, 0, '任务专注不能算成自由自习');
  assert.equal(stats.totalHours, 0.5);
});

console.log(`\n${'='.repeat(50)}`);
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail > 0) process.exit(1);