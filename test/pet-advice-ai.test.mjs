// 卷卷建议 AI 版的回归测试
//
// 重点：AI 不可用（无 key / mock 模式）时必须降级到规则版，且字段齐全、
//       kind 与规则版一致（actions 语义不跑偏）。
//
//   node test/pet-advice-ai.test.mjs

import assert from 'node:assert/strict';

// 强制 mock 模式：不依赖外网、不消耗配额
process.env.LLM_MOCK = '1';
delete process.env.LLM_API_KEY;

const { pickSuggestionAI } = await import('../lib/pet-advice-ai.js');
const { pickSuggestion } = await import('../lib/pet-advice.js');

let pass = 0;
let fail = 0;
const failures = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      // 异步单独处理
      failures.push([name, new Error('这是异步测试，见下方 await')]);
      return;
    }
    pass++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    fail++;
    failures.push([name, e]);
    console.log(`  FAIL ${name}`);
    console.log(`       ${e.message}`);
  }
}
async function testAsync(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    fail++;
    failures.push([name, e]);
    console.log(`  FAIL ${name}`);
    console.log(`       ${e.message}`);
  }
}
function section(t) {
  console.log(`\n=== ${t} ===`);
}

function base(over = {}) {
  return {
    ready: true,
    hasAnyPlan: true,
    today: {
      date: '2026-12-21',
      total: 3,
      done: 1,
      remaining: 2,
      tasks: [
        { index: 0, content: '读第一章', hours: 0.5, done: true, kind: 'learn', planId: 'p1', planTitle: '概率论' },
        { index: 1, content: '做习题 1-10', hours: 0.5, done: false, kind: 'practice', planId: 'p1', planTitle: '概率论' },
        { index: 2, content: '复习第一章', hours: 0.5, done: false, kind: 'review', planId: 'p1', planTitle: '概率论' },
      ],
    },
    recent: { days: 7, due: 21, done: 3, rate: 14 },
    nearestDeadline: { id: 'p1', title: '概率论', daysLeft: 5, remainingTasks: 20 },
    plans: [
      {
        id: 'p1',
        title: '概率论',
        doneTasks: 9,
        totalTasks: 44,
        remainingTasks: 35,
        completionRate: 20,
        daysLeft: 5,
        overdueCount: 0,
        byKind: {
          learn: { total: 10, done: 5 },
          practice: { total: 20, done: 4 },
          review: { total: 14, done: 0 },
        },
      },
    ],
    focus: false,
    ...over,
  };
}

section('AI 不可用时降级到规则');
await testAsync('mock 模式返回建议且字段齐全', async () => {
  const s = base();
  const r = await pickSuggestionAI(s, { hour: 14 });
  assert.ok(r, '应有建议');
  assert.equal(typeof r.title, 'string');
  assert.equal(typeof r.body, 'string');
  assert.ok(r.title.length > 0);
  assert.ok(r.body.length > 0);
  assert.ok(Array.isArray(r.actions), 'actions 要是数组');
  assert.ok(r.kind, 'kind 要有');
});

await testAsync('AI 的 kind 与规则版一致（actions 语义不跑偏）', async () => {
  const s = base();
  const rule = pickSuggestion(s, { hour: 14 });
  const ai = await pickSuggestionAI(s, { hour: 14 });
  assert.ok(rule, '规则应给建议');
  assert.ok(ai, 'AI 路径应给建议');
  assert.equal(ai.kind, rule.kind, 'kind 必须与规则一致');
  assert.deepEqual(ai.actions, rule.actions, 'actions 必须与规则一致');
});

await testAsync('没有计划时返回 null（不该说）', async () => {
  const r = await pickSuggestionAI(base({ hasAnyPlan: false }), { hour: 14 });
  assert.equal(r, null);
});

await testAsync('免打扰时段不主动说话', async () => {
  const r = await pickSuggestionAI(base(), { hour: 2, quiet: { start: 23, end: 7 } });
  assert.equal(r, null);
});

await testAsync('正在专注时被打扰（非 ignoreCooldown）', async () => {
  const r = await pickSuggestionAI(base({ focusing: true }), { hour: 14 });
  assert.equal(r, null);
});

console.log(`\n${'='.repeat(50)}`);
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail > 0) process.exit(1);
