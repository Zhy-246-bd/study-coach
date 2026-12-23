// 卷卷建议引擎的回归测试
//
// 重点：触发条件不能乱、免打扰要生效、数据不足要闭嘴
//
//   node test/pet-advice.test.mjs

import assert from 'node:assert/strict';
import { pickSuggestion, todayAdvice, inQuietHours, insufficientDataHint, SUGGESTION_KINDS } from '../lib/pet-advice.js';

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; failures.push([name, e]); console.log(`  FAIL ${name}`); console.log(`       ${e.message}`); }
}
function section(t) { console.log(`\n=== ${t} ===`); }

/** 造一个"什么都正常"的快照，各测试按需覆盖字段 */
function base(over = {}) {
  return {
    ready: true,
    hasAnyPlan: true,
    today: {
      date: '2026-12-21', total: 3, done: 1, remaining: 2,
      tasks: [
        { index: 0, content: '读第一章', hours: 0.5, done: true, kind: 'learn', planId: 'p1', planTitle: '概率论' },
        { index: 1, content: '做习题 1-10', hours: 1, done: false, kind: 'practice', planId: 'p1', planTitle: '概率论' },
        { index: 2, content: '复习错题', hours: 0.5, done: false, kind: 'review', planId: 'p1', planTitle: '概率论' },
      ],
      plannedMinutes: 120, actualMinutes: 30, taskMinutes: 30, freeMinutes: 0,
    },
    recent: { due: 10, done: 7, rate: 70 },
    nearestDeadline: null,
    budgetHours: 3,
    focusing: null,
    activeHours: [],
    plans: [{
      id: 'p1', title: '概率论', completionRate: 40, doneTasks: 4, totalTasks: 10,
      remainingTasks: 6, daysLeft: 20, endDate: '2027-01-10', overdueCount: 0,
      byKind: { learn: { done: 4, total: 5 }, practice: { done: 0, total: 3 }, review: { done: 0, total: 2 } },
      weakPoints: [], recent: { due: 10, done: 7, rate: 70 },
      totalDays: 30, plannedHours: 30,
    }],
    ...over,
  };
}

section('1. 免打扰时段');

test('23-7 时段：23 点算免打扰', () => {
  assert.equal(inQuietHours(23, { start: 23, end: 7 }), true);
});
test('23-7 时段：凌晨 3 点算免打扰', () => {
  assert.equal(inQuietHours(3, { start: 23, end: 7 }), true);
});
test('23-7 时段：早上 7 点不算', () => {
  assert.equal(inQuietHours(7, { start: 23, end: 7 }), false);
});
test('23-7 时段：中午 12 点不算', () => {
  assert.equal(inQuietHours(12, { start: 23, end: 7 }), false);
});
test('不跨零点的 1-6 时段', () => {
  assert.equal(inQuietHours(3, { start: 1, end: 6 }), true);
  assert.equal(inQuietHours(8, { start: 1, end: 6 }), false);
});
test('起止相同 = 不免打扰', () => {
  assert.equal(inQuietHours(3, { start: 0, end: 0 }), false);
});

section('2. 免打扰时段不主动说话');

test('夜间主动推送返回 null', () => {
  const s = pickSuggestion(base(), { hour: 2, quiet: { start: 23, end: 7 } });
  assert.equal(s, null);
});
test('白天正常返回建议', () => {
  const s = pickSuggestion(base(), { hour: 14, quiet: { start: 23, end: 7 } });
  assert.notEqual(s, null);
});
test('用户主动打开时不看免打扰', () => {
  const s = todayAdvice(base());
  assert.notEqual(s, null);
});

section('3. 正在专注时不打扰');

test('专注中主动推送返回 null', () => {
  const s = pickSuggestion(base({ focusing: { startedAt: '2026-12-21T10:00:00Z', paused: false } }), { hour: 14 });
  assert.equal(s, null);
});
test('主动打开时专注中也给建议', () => {
  const s = todayAdvice(base({ focusing: { startedAt: '2026-12-21T10:00:00Z' } }));
  assert.notEqual(s, null);
});

section('4. 数据不足要闭嘴');

test('没有计划返回 insufficientDataHint', () => {
  const h = insufficientDataHint({ hasAnyPlan: false, plans: [] });
  assert.equal(h.kind, 'no_plan');
});
test('有计划但没数据也给出提示', () => {
  const h = insufficientDataHint({ hasAnyPlan: true, ready: false, plans: [] });
  assert.equal(h.kind, 'no_data');
});
test('没有计划时 pickSuggestion 返回 null', () => {
  assert.equal(pickSuggestion({ hasAnyPlan: false, plans: [] }, { hour: 14 }), null);
});

section('5. 截止临近优先');

test('14 天内且每天要 1.5 项以上 → deadline_risk', () => {
  const s = base({
    nearestDeadline: { id: 'p1', title: '概率论', daysLeft: 3, remainingTasks: 20 },
    // deadlineRisk 会读 byKind 判断哪些部分还没覆盖
    // （plan 也要有同样的 byKind，实际数据里是同一份对象）
    plans: [{ ...base().plans[0], daysLeft: 3, remainingTasks: 20 }],
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.equal(r.kind, 'deadline_risk');
  assert.ok(r.body.includes('20'), '正文应带剩余项数');
});
test('每天都做也来得及时不吓人', () => {
  const s = base({
    nearestDeadline: { id: 'p1', title: '概率论', daysLeft: 10, remainingTasks: 8 }, // 每天 0.8 项
    today: { ...base().today, done: 1, total: 3, remaining: 2 },
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.notEqual(r.kind, 'deadline_risk');
});

section('6. 逾期堆积');

test('逾期 3 项以上才提醒', () => {
  const s = base({
    plans: [{ ...base().plans[0], overdueCount: 5 }],
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.equal(r.kind, 'overdue_pile');
});
test('逾期 2 项不啰嗦', () => {
  const s = base({ plans: [{ ...base().plans[0], overdueCount: 2 }] });
  const r = pickSuggestion(s, { hour: 14, lastSaid: { not_started: new Date().toISOString() } });
  assert.notEqual(r.kind, 'overdue_pile');
});

section('7. 今天还没开始');

test('今天 0 完成 → not_started，推荐最短的', () => {
  const s = base({
    today: { ...base().today, done: 0, remaining: 3 },
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.equal(r.kind, 'not_started');
  assert.ok(r.body.length > 0);
  assert.equal(r.actions[0].type, 'focus_task');
});
test('今天已经做了就不催', () => {
  const r = pickSuggestion(base(), { hour: 14 });
  assert.notEqual(r.kind, 'not_started');
});

section('8. 完成率低');

test('7 天完成率 < 50% → low_rate', () => {
  const s = base({
    recent: { due: 20, done: 5, rate: 25 },
    today: { ...base().today, done: 1, total: 3, remaining: 2 },
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.equal(r.kind, 'low_rate');
});
test('到期任务太少时不分析完成率', () => {
  const s = base({
    recent: { due: 3, done: 0, rate: 0 },
    today: { ...base().today, done: 0 },
  });
  const r = pickSuggestion(s, { hour: 14 });
  assert.notEqual(r.kind, 'low_rate');
});

section('9. 冷却');

test('刚说过同类建议不会再催', () => {
  const s = base({ today: { ...base().today, done: 0, remaining: 3 } });
  const recent = new Date(Date.now() - 60 * 1000).toISOString();
  const r = pickSuggestion(s, { hour: 14, lastSaid: { not_started: recent } });
  assert.notEqual(r.kind, 'not_started', '刚说过就不该再说');
});
test('隔久了可以再说', () => {
  const s = base({ today: { ...base().today, done: 0, remaining: 3 } });
  const old = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const r = pickSuggestion(s, { hour: 14, lastSaid: { not_started: old } });
  assert.equal(r.kind, 'not_started');
});

section('10. 每条建议都要有依据');

test('所有返回的建议都带 reason 和 actions', () => {
  const samples = [
    base({ nearestDeadline: { id: 'p1', title: 'A', daysLeft: 2, remainingTasks: 20 }, plans: [{ ...base().plans[0], daysLeft: 2, remainingTasks: 20 }] }),
    base({ plans: [{ ...base().plans[0], overdueCount: 6 }] }),
    base({ today: { ...base().today, done: 0 } }),
  ];
  for (const s of samples) {
    const r = pickSuggestion(s, { hour: 14 });
    assert.ok(r, '应有建议');
    assert.ok(typeof r.reason === 'string', '要有 reason');
    assert.ok(Array.isArray(r.actions), '要有 actions');
    assert.ok(SUGGESTION_KINDS.includes(r.kind), `kind 要在白名单里：${r.kind}`);
  }
});

console.log(`\n${'='.repeat(50)}`);
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail > 0) process.exit(1);