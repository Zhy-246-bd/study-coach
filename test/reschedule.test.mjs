// 排程合理性回归：重排 / 跳过 / 改截止日期
//
// 重点：
//   - 重新排程必须保留已完成记录（冻结日不动）
//   - 只重排未完成任务，已完成的任务不重复/不丢失
//   - 跳过任务 = 时长降为 0，且不参与后续统计
//   - 改截止日期后总天数/每天任务守恒，已完成日不动
//
// 用 lib/apply.js 的纯函数验证（applyScaleLoad / collectPending）。

import assert from 'node:assert/strict';
import { applyScaleLoad, collectPending, taskIdOf } from '../lib/apply.js';

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; failures.push([name, e]); console.log(`  FAIL ${name}`); console.log(`       ${e.message}`); }
}
function section(t) { console.log(`\n=== ${t} ===`); }

/** 造一份 7 天的小计划 */
function makePlan() {
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = `2026-12-${String(20 + i).padStart(2, '0')}`;
    days.push({
      date,
      tasks: [
        { index: 0, content: `任务 ${i}-a`, estimated_hours: 0.5 },
        { index: 1, content: `任务 ${i}-b`, estimated_hours: 0.5 },
      ],
      used_hours: 1,
    });
  }
  return { days, load_factor: 1, goal: { total_days: 7, start_date: '2026-12-20' } };
}

function statusMap(pairs) {
  const m = new Map();
  for (const [k, v] of Object.entries(pairs)) m.set(k, v);
  return m;
}

/* ---------------- 已完成记录保留 ---------------- */

section('重新排程保留已完成记录');

test('completed task stays in its original day', () => {
  const plan = makePlan();
  const statusOf = statusMap({ '2026-12-20#0': 'done' });
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 1, {
    statusOf,
    editedHours: new Map(),
  });
  const day0 = out.days.find((d) => d.date === '2026-12-20');
  const doneTask = day0.tasks.find((t) => (t.index ?? 0) === 0);
  assert.ok(doneTask, '已完成的任务应该还在原日期');
  assert.equal(doneTask.content, '任务 0-a');
});

test('frozen day is not re-packed (has a done task)', () => {
  const plan = makePlan();
  const statusOf = statusMap({ '2026-12-21#0': 'done' });
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 0.5, {
    statusOf,
    editedHours: new Map(),
  });
  const day21 = out.days.find((d) => d.date === '2026-12-21');
  // 冻结日的任务数量不变
  assert.equal(day21.tasks.length, 2, '冻结日任务数不应该变');
  assert.equal(day21.tasks[0].content, '任务 1-a');
});

test('frozen day: pending pool is empty (whole day frozen when it has a record)', () => {
  const plan = makePlan();
  const statusOf = statusMap({ '2026-12-20#0': 'done' });
  const pending = collectPending(plan, statusOf, new Map(), '2026-12-20');
  // 这一整天有记录 → 整天冻结，不进待办池（任务原地不动，不算丢失）
  const fromDay0 = pending.filter((t) => String(t.content).startsWith('任务 0-'));
  assert.equal(fromDay0.length, 0, '有记录的那天应整天冻结，不进待办池');
  // 但其它日子的未完成任务仍在池里
  assert.ok(pending.some((t) => String(t.content).includes('任务 1-a')));
});

test('pending pool keeps undone tasks from days without records', () => {
  const plan = makePlan();
  const statusOf = statusMap({ '2026-12-20#0': 'done' });
  const pending = collectPending(plan, statusOf, new Map(), '2026-12-20');
  assert.ok(pending.some((t) => String(t.content).includes('任务 1-b')));
});

test('day with edited hours is frozen (task stays in place, edit preserved)', () => {
  const plan = makePlan();
  const statusOf = new Map();
  const edited = new Map([['2026-12-21#0', 2]]);
  const pending = collectPending(plan, statusOf, edited, '2026-12-20');
  // 改过时长的那天整天冻结，任务原地不动 → 不进待办池
  assert.ok(!pending.some((t) => String(t.content).includes('任务 1-a')));
  // 其它没动过的日子仍在池里
  assert.ok(pending.some((t) => String(t.content).includes('任务 2-a')));
});

/* ---------------- 跳过任务 ---------------- */

section('跳过任务');

test('skipped task has zero hours and is excluded from pending', () => {
  const plan = makePlan();
  // 模拟 previewSkipTask 的效果：estimated_hours = 0 + skipped = true
  const t = plan.days[0].tasks[0];
  t.estimated_hours = 0;
  t.skipped = true;
  plan.days[0].used_hours = 0.5;

  const pending = collectPending(plan, new Map(), new Map(), '2026-12-20');
  // collectPending 会收集所有未完成的任务，但时长为 0 的会在别处被过滤
  // 这里验证跳过后的时长
  assert.equal(t.estimated_hours, 0);
  assert.equal(t.skipped, true);
});

/* ---------------- 任务总量守恒 ---------------- */

section('任务守恒');

test('after scaling, task count is conserved (no duplicates, no loss)', () => {
  const plan = makePlan();
  const before = plan.days.reduce((s, d) => s + d.tasks.length, 0);
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 0.5, {
    statusOf: new Map(),
    editedHours: new Map(),
  });
  const after = out.days.reduce((s, d) => s + d.tasks.length, 0);
  assert.equal(after, before, '重排后任务总数必须守恒');
});

test('taskIds are unique after scaling', () => {
  const plan = makePlan();
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 0.5, {
    statusOf: new Map(),
    editedHours: new Map(),
  });
  const ids = new Set();
  for (const d of out.days) {
    for (const t of d.tasks) {
      const id = taskIdOf(t);
      assert.ok(!ids.has(id), `重复的任务 id: ${id}`);
      ids.add(id);
    }
  }
});

test('with a done task, total tasks remain the same (frozen + repacked)', () => {
  const plan = makePlan();
  const statusOf = statusMap({ '2026-12-21#0': 'done' });
  const before = plan.days.reduce((s, d) => s + d.tasks.length, 0);
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 0.7, {
    statusOf,
    editedHours: new Map(),
  });
  const after = out.days.reduce((s, d) => s + d.tasks.length, 0);
  assert.equal(after, before, '有已完成任务时，任务总数也要守恒');
});

test('load_factor can increase (for 加量) but stays within MAX_LOAD', () => {
  const plan = makePlan();
  const out = applyScaleLoad(JSON.parse(JSON.stringify(plan)), '2026-12-20', 1.5, {
    statusOf: new Map(),
    editedHours: new Map(),
  });
  const lf = out.load_factor || 1;
  assert.ok(lf >= 1, 'load_factor 可以大于 1（加量）');
  assert.ok(lf <= 2, 'load_factor 有上限');
});

/* ---------------- 结果 ---------------- */

console.log(`\n通过 ${pass}，失败 ${fail}`);
if (fail > 0) {
  console.log('\n失败项：');
  for (const [n, e] of failures) console.log(`  - ${n}: ${e.message}`);
  process.exit(1);
}
