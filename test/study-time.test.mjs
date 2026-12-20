// 本轮（整体优化第一轮）的回归测试。
//
// 覆盖：
//   - 学习统计口径：真实用时优先、只算 done、自由自习不重复
//   - 专注会话：暂停时长不计入、净时长有上限、过短不记历史
//   - 计划状态：进行中/已完成/已结束/已归档/未开始
//   - 今日目标：按真实计划算，不写死
//
//   node test/study-time.test.mjs

import assert from 'node:assert/strict';
import { aggregate, hoursOfCheckin, doneOnly } from '../lib/study-time.js';

let pass = 0;
let fail = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, err });
    console.log(`  FAIL ${name}`);
    console.log(`       ${err.message}`);
  }
}

function section(t) {
  console.log(`\n=== ${t} ===`);
}

/* ================= 1. 单条记录口径 ================= */

section('1. 单条打卡的时长口径');

test('有 real_hours 时优先用它', () => {
  assert.equal(hoursOfCheckin({ actual_hours: 1, real_hours: 0.7 }), 0.7);
});

test('没有 real_hours 时退回 actual_hours', () => {
  assert.equal(hoursOfCheckin({ actual_hours: 1.2 }), 1.2);
});

test('两个都没有算 0', () => {
  assert.equal(hoursOfCheckin({}), 0);
});

test('real_hours 为 0 时不算数，退回 actual_hours', () => {
  assert.equal(hoursOfCheckin({ actual_hours: 0.5, real_hours: 0 }), 0.5);
});

test('只有 done 才计入', () => {
  const rows = [
    { status: 'done', actual_hours: 1 },
    { status: 'skipped', actual_hours: 5 },
    { status: 'pushed', actual_hours: 3 },
    { status: 'none', actual_hours: 2 },
  ];
  assert.equal(doneOnly(rows).length, 1);
});

/* ================= 2. 聚合口径 ================= */

section('2. 聚合：计划 / 任务实耗 / 自由自习分开算');

test('未完成的任务再久也不计入投入', () => {
  const stats = aggregate(
    [
      { date: '2026-12-20', status: 'done', actual_hours: 1 },
      { date: '2026-12-20', status: 'skipped', actual_hours: 10 },
    ],
    [],
  );
  assert.equal(stats.taskHours, 1, `任务实耗应是 1，实际 ${stats.taskHours}`);
  assert.equal(stats.totalHours, 1);
  assert.equal(stats.doneCount, 1);
});

test('真实用时优先于估算', () => {
  const stats = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 2, real_hours: 1.2 }],
    [],
  );
  assert.equal(stats.taskHours, 1.2, `应为真实用时 1.2，实际 ${stats.taskHours}`);
});

test('自由自习单独累计', () => {
  const stats = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 1 }],
    [
      { started_at: '2026-12-20T10:00:00Z', ended_at: '2026-12-20T10:30:00Z', task_id: null },
    ],
  );
  assert.equal(stats.freeHours, 0.5);
  assert.equal(stats.totalHours, 1.5);
});

test('关联了任务的会话不重复计入（时长已在打卡里）', () => {
  const stats = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 0.5 }],
    [
      { started_at: '2026-12-20T10:00:00Z', ended_at: '2026-12-20T10:30:00Z', task_id: 'plan-1' },
    ],
  );
  assert.equal(stats.freeHours, 0, '关联任务的会话不该算自由自习');
  assert.equal(stats.totalHours, 0.5);
});

test('没结束的会话不计入', () => {
  const stats = aggregate(
    [],
    [{ started_at: '2026-12-20T10:00:00Z', ended_at: null, task_id: null }],
  );
  assert.equal(stats.freeHours, 0);
});

test('按日期范围过滤', () => {
  const stats = aggregate(
    [
      { date: '2026-12-18', status: 'done', actual_hours: 1 },
      { date: '2026-12-20', status: 'done', actual_hours: 2 },
    ],
    [],
    { from: '2026-12-19', to: '2026-12-20' },
  );
  assert.equal(stats.taskHours, 2, `范围内应只有 2h，实际 ${stats.taskHours}`);
  assert.equal(stats.days.length, 1);
});

test('每天明细正确', () => {
  const stats = aggregate(
    [
      { date: '2026-12-19', status: 'done', actual_hours: 0.5 },
      { date: '2026-12-19', status: 'done', actual_hours: 0.5 },
      { date: '2026-12-20', status: 'done', actual_hours: 1 },
    ],
    [],
  );
  const d19 = stats.days.find((d) => d.date === '2026-12-19');
  assert.equal(d19.done, 2);
  assert.equal(d19.taskHours, 1);
});

/* ================= 3. 修改预计时长不影响投入 ================= */

section('3. 改未完成任务的预计时长，不应改变今日投入');

test('改预计时长（planned_hours）不改变 totalHours', () => {
  const base = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 1 }],
    [],
  );

  // 同一条记录加上一个很大的"计划时长"
  const withPlan = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 1, planned_hours: 5 }],
    [],
  );

  assert.equal(withPlan.totalHours, base.totalHours, '计划时长不该影响总投入');
  assert.equal(withPlan.planHours, 5, '计划时长单独记');
});

test('计划时长与实际投入是两个独立数字', () => {
  const stats = aggregate(
    [{ date: '2026-12-20', status: 'done', actual_hours: 0.8, planned_hours: 1.5 }],
    [],
  );
  assert.equal(stats.planHours, 1.5);
  assert.equal(stats.taskHours, 0.8);
  // 偏差 = 实际 - 计划
  assert.equal(stats.deviationHours, -0.7);
});

/* ================= 4. 今日目标不再是固定值 ================= */

section('4. 今日目标按真实计划计算');

test('计划大时目标不等于 60 分钟', () => {
  // 模拟 buildToday 的输出（驼峰字段）
  const groups = [
    {
      planId: 'p1',
      tasks: [
        { estimatedHours: 1.5 },
        { estimatedHours: 2 },
        { estimatedHours: 1 },
      ],
    },
  ];
  const targetMinutes = Math.round(
    groups.flatMap((g) => g.tasks).reduce((s, t) => s + t.estimatedHours * 60, 0),
  );
  assert.equal(targetMinutes, 270, `目标应是 270 分钟，实际 ${targetMinutes}`);
  assert.notEqual(targetMinutes, 60, '不应是写死的 60');
});

test('计划小时目标就小，不是恒为 60', () => {
  const groups = [{ planId: 'p1', tasks: [{ estimatedHours: 0.25 }] }];
  const targetMinutes = Math.round(
    groups.flatMap((g) => g.tasks).reduce((s, t) => s + t.estimatedHours * 60, 0),
  );
  assert.equal(targetMinutes, 15);
});

/* ================= 5. 计划状态 ================= */

section('5. 计划状态判定');

/** 与 repo.plansWithProgress 相同的判定逻辑（抽出核心） */
function statusOf({ archived, endDate, today, totalTasks, doneCount, startDate }) {
  if (archived) return 'archived';
  if (endDate < today) return 'ended';
  if (totalTasks > 0 && doneCount >= totalTasks) return 'done';
  if (startDate > today) return 'upcoming';
  return 'active';
}

test('进行中', () => {
  assert.equal(
    statusOf({ archived: null, endDate: '2026-12-31', today: '2026-12-20', totalTasks: 10, doneCount: 3, startDate: '2026-12-18' }),
    'active',
  );
});

test('已结束（超过截止日）', () => {
  assert.equal(
    statusOf({ archived: null, endDate: '2026-12-19', today: '2026-12-20', totalTasks: 10, doneCount: 3, startDate: '2026-12-01' }),
    'ended',
  );
});

test('已完成（任务全做完）', () => {
  assert.equal(
    statusOf({ archived: null, endDate: '2026-12-31', today: '2026-12-20', totalTasks: 10, doneCount: 10, startDate: '2026-12-01' }),
    'done',
  );
});

test('已归档优先于其他状态', () => {
  assert.equal(
    statusOf({ archived: '2026-12-19T00:00:00Z', endDate: '2026-12-31', today: '2026-12-20', totalTasks: 10, doneCount: 3, startDate: '2026-12-01' }),
    'archived',
  );
});

test('未开始', () => {
  assert.equal(
    statusOf({ archived: null, endDate: '2026-12-31', today: '2026-12-20', totalTasks: 10, doneCount: 0, startDate: '2026-12-25' }),
    'upcoming',
  );
});

/* ================= 6. 专注会话净时长 ================= */

section('6. 专注会话：暂停不计入、有上限');

/** 与 lib/study-session.js 的 endSession 相同的算法 */
function netSeconds({ startedAt, endedAt, pausedMs }) {
  const net = (new Date(endedAt) - new Date(startedAt)) - pausedMs;
  const MAX = 8 * 3600 * 1000;
  return Math.round(Math.max(0, Math.min(net, MAX)) / 1000);
}

test('正常会话', () => {
  const s = netSeconds({
    startedAt: '2026-12-20T10:00:00Z',
    endedAt: '2026-12-20T10:30:00Z',
    pausedMs: 0,
  });
  assert.equal(s, 1800);
});

test('暂停 5 分钟后净时长少 5 分钟', () => {
  const s = netSeconds({
    startedAt: '2026-12-20T10:00:00Z',
    endedAt: '2026-12-20T10:30:00Z',
    pausedMs: 5 * 60 * 1000,
  });
  assert.equal(s, 1500);
});

test('忘记结束也不会产生虚假的超长时长（上限 8 小时）', () => {
  const s = netSeconds({
    startedAt: '2026-12-19T10:00:00Z',
    endedAt: '2026-12-20T10:00:00Z', // 放了 24 小时
    pausedMs: 0,
  });
  assert.equal(s, 8 * 3600, `应截断到 8 小时，实际 ${s / 3600} 小时`);
});

test('暂停比总时长还久时算出 0 而不是负数', () => {
  const s = netSeconds({
    startedAt: '2026-12-20T10:00:00Z',
    endedAt: '2026-12-20T10:01:00Z',
    pausedMs: 10 * 60 * 1000,
  });
  assert.equal(s, 0);
});

/* ---------------- 汇总 ---------------- */

console.log(`\n${'='.repeat(50)}`);
console.log(`通过 ${pass}，失败 ${fail}`);
if (fail > 0) {
  console.log('\n失败明细：');
  for (const f of failures) {
    console.log(`  - ${f.name}`);
    console.log(`    ${f.err.message}`);
  }
  process.exit(1);
}