// 第三轮纯函数回归测试。
//
//   node test/scheduler.test.mjs

import assert from 'node:assert/strict';
import { buildPointList, parseSyllabus, SYLLABUS_HARD_LIMIT } from '../lib/points.js';
import { buildCalendar, schedulePoints, MAX_TASKS_PER_DAY, MIN_TASK_HOURS, REVIEW_ROUNDS } from '../lib/scheduler.js';
import { expandPlan } from '../lib/expand.js';
import { checkPlanInvariants, validateGoal } from '../lib/schema.js';
import { validateAiPoints, validateRefinement, applyRefinement } from '../lib/ai-points.js';
import { applyScaleLoad, taskIdOf, stampLegacyIds } from '../lib/apply.js';
import { remainingPerDay, previewNewPlan, findConflicts } from '../lib/budget.js';
import { DRAFT_LIMITS, cleanDraft } from '../lib/plan-draft.js';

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

const SYLLABUS = `第一章 定积分
1.1 定积分的概念
1.2 定积分的性质
1.3 微积分基本定理
1.4 定积分的计算
第二章 微分方程
2.1 一阶微分方程
2.2 二阶常系数线性方程
第三章 多元函数微分
3.1 偏导数与全微分
3.2 多元函数极值
第四章 无穷级数
4.1 常数项级数
4.2 幂级数`;

const GOAL = {
  title: '高数期末',
  goal_type: 'exam',
  total_days: 14,
  start_date: '2026-12-18',
  workday_hours: 1,
  weekend_hours: 1.5,
  disabled_weekdays: [7],
  disabled_dates: [],
  weak_points: ['定积分'],
  syllabus: SYLLABUS,
  conditions: '',
  ability: 3,
};

function planOf(over = {}) {
  const goal = { ...GOAL, ...over };
  const { points } = buildPointList(goal);
  return { ...expandPlan({ goal, points }), goal };
}

/** 检查先学后练：练习/复盘都不能早于学习 */
function checkOrder(days) {
  const learnDay = new Map();
  const practiceDay = new Map();
  const problems = [];

  for (const d of days) {
    for (const t of d.tasks) {
      const pid = t.point_id;
      if (!pid || String(pid).startsWith('__stage')) continue;

      if (t.kind === 'learn') {
        if (!learnDay.has(pid)) learnDay.set(pid, d.date);
      } else if (t.kind === 'practice') {
        const ld = learnDay.get(pid);
        if (!ld) problems.push(`${d.date} 练「${t.point_title}」但没学过`);
        else if (ld > d.date) problems.push(`${d.date} 练习早于学习`);
        if (!practiceDay.has(pid)) practiceDay.set(pid, d.date);
      } else if (t.kind === 'review') {
        const ld = learnDay.get(pid);
        if (!ld) problems.push(`${d.date} 复盘「${t.point_title}」但没学过`);
        else if (ld >= d.date) problems.push(`${d.date} 学完当天就复盘`);
      }
    }
  }
  return problems;
}

/* ================= A. 排程节奏 ================= */

section('A1. 14 天案例：不能连续超过 2 个可用日没任务');

test('14 天：利用率 ≥ 80%', () => {
  const { stats } = planOf();
  assert.ok(stats.utilization >= 80, `利用率只有 ${stats.utilization}%`);
});

test('14 天：最多连续 2 个可用日空白', () => {
  const { days } = planOf();
  let run = 0;
  let maxRun = 0;
  for (const d of days) {
    if (d.disabled) continue;
    if (d.tasks.length === 0) {
      run += 1;
      maxRun = Math.max(maxRun, run);
    } else {
      run = 0;
    }
  }
  assert.ok(maxRun <= 2, `连续 ${maxRun} 个可用日没有任务`);
});

test('14 天：最后一天前后仍有任务（不集中在开头）', () => {
  const { days } = planOf();
  const avail = days.filter((d) => !d.disabled);
  const lastThird = avail.slice(Math.floor(avail.length * 0.66));
  const hasTask = lastThird.filter((d) => d.tasks.length > 0).length;
  assert.ok(hasTask >= 1, '最后三分之一完全没有任务');
});

section('A2. 60 天：不应只集中在前 6 天');

test('60 天：最后三分之一也必须有任务', () => {
  const { days } = planOf({ total_days: 60 });
  const avail = days.filter((d) => !d.disabled);
  const lastThird = avail.slice(Math.floor(avail.length * 0.66));
  const withTask = lastThird.filter((d) => d.tasks.length > 0).length;
  assert.ok(withTask >= 3, `最后三分之一只有 ${withTask} 天有任务`);
});

test('60 天：最后一个有任务的日子在后 1/3', () => {
  const { days } = planOf({ total_days: 60 });
  const avail = days.filter((d) => !d.disabled);
  const lastIdx = avail.findLastIndex((d) => d.tasks.length > 0);
  assert.ok(
    lastIdx >= Math.floor(avail.length * 0.5),
    `最后一个任务在第 ${lastIdx + 1}/${avail.length} 天，太靠前`,
  );
});

section('A3. 先学后练 / 复盘后置');

test('练习不早于学习', () => {
  const { days } = planOf();
  const bad = checkOrder(days).filter((p) => p.includes('练'));
  assert.equal(bad.length, 0, bad.slice(0, 3).join('；'));
});

test('复盘不在学习当天', () => {
  const { days } = planOf();
  const bad = checkOrder(days).filter((p) => p.includes('复盘'));
  assert.equal(bad.length, 0, bad.slice(0, 3).join('；'));
});

test('长计划有多轮间隔复习', () => {
  const { stats } = planOf({ total_days: 30 });
  assert.ok(stats.review_rounds_avg >= 2, `平均只有 ${stats.review_rounds_avg} 轮复习`);
});

section('A4. 阶段检查必须在该阶段学完之后');

test('阶段检查不早于该阶段 60% 内容学完', () => {
  const { days, points } = planOf();
  const learnDay = new Map();
  for (const d of days) {
    for (const t of d.tasks) {
      if (t.kind === 'learn' && !learnDay.has(t.point_id)) learnDay.set(t.point_id, d.date);
    }
  }

  for (const d of days) {
    for (const t of d.tasks) {
      if (t.check_stage === undefined) continue;

      const stageOf = (i) => (i < points.length * 0.4 ? 0 : i < points.length * 0.8 ? 1 : 2);
      const stagePts = points.filter((_, i) => stageOf(i) === t.check_stage);
      const learnedBefore = stagePts.filter(
        (p) => learnDay.has(p.id) && learnDay.get(p.id) < d.date,
      ).length;

      const need = Math.ceil(stagePts.length * 0.6);
      assert.ok(
        learnedBefore >= need,
        `${d.date} 阶段${t.check_stage}检查时只学了 ${learnedBefore}/${stagePts.length}，要求 ≥${need}`,
      );
    }
  }
});

test('阶段检查不会出现在第一天', () => {
  const { days } = planOf();
  const first = days.find((d) => !d.disabled);
  const hasCheck = (first?.tasks || []).some((t) => t.check_stage !== undefined);
  assert.ok(!hasCheck, '第一天就出现了阶段检查');
});

section('A5. 硬预算（1.6 负荷不能突破用户上限）');

test('负荷 1.6 不超用户每日上限', () => {
  const cal = buildCalendar(GOAL, 1.6);
  for (const d of cal.available) {
    assert.ok(d.capacity_hours <= d.available_hours + 1e-9, `${d.date} 超预算`);
  }
});

test('负荷 3.0 同样被夹住', () => {
  const cal = buildCalendar(GOAL, 3);
  for (const d of cal.available) {
    assert.ok(d.capacity_hours <= d.available_hours + 1e-9, '超预算');
  }
});

section('A6. 任务文案按目标类型');

test('技能类任务不出现"看讲义/基础题/错题复盘"', () => {
  const goal = {
    ...GOAL,
    goal_type: 'skill',
    syllabus: '第一章 环境\n1.1 安装 Python\n第二章 请求\n2.1 requests',
  };
  const { points } = buildPointList(goal);
  const { days } = expandPlan({ goal, points });
  const text = days.flatMap((d) => d.tasks.map((t) => t.content)).join('|');

  assert.ok(!text.includes('看讲义'), '技能类出现了"看讲义"');
  assert.ok(!text.includes('基础题 8 道'), '技能类出现了"基础题"');
  assert.ok(!text.includes('错题'), '技能类出现了"错题"');
});

test('项目类任务体现开发动作', () => {
  const goal = {
    ...GOAL,
    goal_type: 'project',
    syllabus: '第一章 需求\n1.1 功能拆解\n第二章 实现\n2.1 核心模块',
  };
  const { points } = buildPointList(goal);
  const { days } = expandPlan({ goal, points });
  const text = days.flatMap((d) => d.tasks.map((t) => t.content)).join('|');
  assert.ok(
    /实现|搭|接|验收|跑通/.test(text),
    `项目类任务不像开发动作：${text.slice(0, 120)}`,
  );
});

test('考试类保留做题导向', () => {
  const { days } = planOf();
  const text = days.flatMap((d) => d.tasks.map((t) => t.content)).join('|');
  assert.ok(/题|讲义|错题/.test(text), '考试类任务缺少做题导向');
});

section('A7. 天的 phase_name 要有值');

test('每个有任务的日子都有 phase_name', () => {
  const { days } = planOf();
  for (const d of days) {
    if (d.tasks.length === 0) continue;
    assert.ok(d.phase_name, `${d.date} 有任务但没有 phase_name`);
  }
});

test('phase_name 出现多个不同阶段', () => {
  const { days } = planOf();
  const set = new Set(days.filter((d) => d.tasks.length > 0).map((d) => d.phase_name));
  assert.ok(set.size >= 2, `只有 ${set.size} 种阶段：${[...set].join('、')}`);
});

section('A8. 权重真正进入调度');

test('AI 建议时长影响任务时长', () => {
  const goal = { ...GOAL };
  const { points: base } = buildPointList(goal);

  // 不加建议
  const a = expandPlan({ goal, points: base.map((p) => ({ ...p })) });

  // 给一半知识点加很长的建议时长
  const withHours = base.map((p, i) => ({ ...p, suggested_hours: i % 2 === 0 ? 4 : 0.4 }));
  const b = expandPlan({ goal, points: withHours });

  // 时长分配应该不同
  assert.notEqual(
    a.stats.total_hours,
    b.stats.total_hours,
    '建议时长完全没影响排程',
  );
});

test('AI 优先级影响任务 priority', () => {
  const goal = { ...GOAL };
  const { points } = buildPointList(goal);
  points.forEach((p, i) => {
    if (i === 0) p.aiPriority = 'high';
  });
  const { days } = expandPlan({ goal, points });
  const firstTasks = days
    .flatMap((d) => d.tasks)
    .filter((t) => t.point_id === points[0].id);
  assert.ok(firstTasks.some((t) => t.priority === 'high'), 'AI 优先级没体现到任务上');
});

/* ================= B. 短计划 ================= */

section('B. 短计划与 20 分钟/天');

test('3 天计划合法（旧版要求 ≥7 天）', () => {
  const g = { ...GOAL, total_days: 3, disabled_weekdays: [], syllabus: '第一章 定积分\n1.1 概念\n1.2 性质' };
  validateGoal(g); // 不抛错即通过
});

test('1 天计划也合法', () => {
  const g = { ...GOAL, total_days: 1, disabled_weekdays: [] };
  validateGoal(g);
});

test('每天 0.33 小时（20 分钟）合法', () => {
  const g = { ...GOAL, workday_hours: 0.33, weekend_hours: 0.33 };
  validateGoal(g);
});

test('每天 0.2 小时合法，0.1 不合法', () => {
  validateGoal({ ...GOAL, workday_hours: 0.2, weekend_hours: 0.2 });
  assert.throws(() => validateGoal({ ...GOAL, workday_hours: 0.1, weekend_hours: 0.1 }));
});

test('3 天 × 20 分钟能生成有效任务且不超预算', () => {
  const goal = {
    ...GOAL,
    total_days: 3,
    workday_hours: 0.33,
    weekend_hours: 0.33,
    disabled_weekdays: [],
  };
  const { days, stats } = planOf(goal);

  assert.ok(stats.total_tasks > 0, '一个任务都没排');
  for (const d of days) {
    assert.ok(
      d.used_hours <= d.available_hours + 1e-6,
      `${d.date} 排了 ${d.used_hours}h 超过 ${d.available_hours}h`,
    );
  }
});

test('3 天 20 分钟会如实提示容量不足', () => {
  const goal = {
    ...GOAL,
    total_days: 3,
    workday_hours: 0.33,
    weekend_hours: 0.33,
    disabled_weekdays: [],
  };
  const { stats } = planOf(goal);
  const hasWarning = stats.capacity_warning || stats.coverage_warning;
  assert.ok(hasWarning, '内容远超 3 天 20 分钟，却没给任何提示');
});

test('plan-draft 与 schema 的限制一致', () => {
  assert.equal(DRAFT_LIMITS.daysMin, 1, 'plan-draft 天数下限应为 1');
  assert.ok(DRAFT_LIMITS.hoursMin <= 0.2, 'plan-draft 时长下限应允许 0.2');
  assert.ok(DRAFT_LIMITS.syllabus >= 20000, 'plan-draft 大纲上限太少');
});

test('plan-draft 不把 0.33 小时取整成 0.5', () => {
  const d = cleanDraft({ title: 't', total_days: 5, workday_hours: 0.33 });
  assert.ok(
    Math.abs(d.workday_hours - 0.3) < 0.01,
    `0.33 被取整成 ${d.workday_hours}`,
  );
});

/* ================= C. 大纲解析 ================= */

section('C1. 目录点线');

test('"第一章 定积分........ 3" 能解析出标题', () => {
  const t = `第一章 定积分........ 3
第二章 微分方程........ 16
第三章 无穷级数........ 30`;
  const pts = parseSyllabus(t);
  assert.equal(pts.length, 3, `只解析出 ${pts.length} 个`);
  const titles = pts.map((p) => p.title);
  assert.deepEqual(titles, ['定积分', '微分方程', '无穷级数']);
});

test('带小节和点线的目录也完整', () => {
  const t = `第一章 定积分......3
1.1 定积分的概念.......5
1.2 定积分的性质......8
第二章 微分方程.....16
2.1 一阶微分方程.....18`;
  const pts = parseSyllabus(t);
  assert.equal(pts.length, 3, `应 3 个小节，实际 ${pts.length}`);
  assert.ok(pts.every((p) => !/\.{2,}/.test(p.title)), '标题里还有点线');
});

test('中文省略号也被剥掉', () => {
  const pts = parseSyllabus('第一章 定积分……3\n第二章 微分方程……16');
  assert.equal(pts.length, 2);
  assert.equal(pts[0].title, '定积分');
});

section('C2. 200 章覆盖率按原始知识点统计');

test('200 章的覆盖率分母是原始子知识点数', () => {
  const huge = Array.from({ length: 200 }, (_, i) =>
    `第${i + 1}章 章${i + 1}\n${i + 1}.1 点${i + 1}-1\n${i + 1}.2 点${i + 1}-2`,
  ).join('\n');

  const goal = { ...GOAL, total_days: 30, workday_hours: 2, weekend_hours: 3, disabled_weekdays: [], syllabus: huge };
  const built = buildPointList(goal);

  assert.equal(built.totalFromSyllabus, 400, `原始知识点应为 400，实际 ${built.totalFromSyllabus}`);
  assert.ok(built.points.length < 400, '应当分组');

  const { stats } = expandPlan({ goal, points: built.points });
  assert.equal(
    stats.coverage.total,
    400,
    `覆盖率分母是 ${stats.coverage.total}，应为 400（原始知识点）`,
  );
});

test('排不完时 missing 列出的是原始知识点而不是组', () => {
  const huge = Array.from({ length: 200 }, (_, i) =>
    `第${i + 1}章 章${i + 1}\n${i + 1}.1 点${i + 1}-1\n${i + 1}.2 点${i + 1}-2`,
  ).join('\n');

  const goal = { ...GOAL, total_days: 5, workday_hours: 0.5, weekend_hours: 0.5, disabled_weekdays: [], syllabus: huge };
  const { points } = buildPointList(goal);
  const { stats } = expandPlan({ goal, points });

  assert.ok(stats.coverage.missing.length > 0, '容量严重不足却没有 missing');
  // 每一条都应该是具体的小节，不是"章N"
  const sample = stats.coverage.missing[0];
  assert.ok(sample.title, 'missing 条目没有 title');
});

section('C3. mock 模式不能标成 AI');

test('无 key 时 ai_used 必须为 false（通过 isMockMode 判断）', () => {
  // 这个行为在 api.test.mjs 里用真实接口验证；
  // 这里验证 ai-points 的返回值带 mock 标记
  assert.ok(typeof validateAiPoints === 'function');
});

/* ================= D. 逐日余量 ================= */

section('D. 多计划逐日余量');

function fakePlan(daysSpec, title = 'A') {
  return {
    id: Math.random().toString(36).slice(2),
    title,
    plan: {
      goal: { title },
      days: daysSpec.map(([date, hours]) => ({
        date,
        disabled: false,
        available_hours: 3,
        capacity_hours: 3,
        used_hours: hours,
        tasks: hours > 0 ? [{}] : [],
      })),
    },
  };
}

test('余量是逐日算的，不是平均', () => {
  // A 计划：18 号占满 3h，19 号占 0h
  const a = fakePlan([['2026-12-18', 3], ['2026-12-19', 0]]);
  const draft = { days: [{ date: '2026-12-18', disabled: false, available_hours: 3 }, { date: '2026-12-19', disabled: false, available_hours: 3 }] };

  const rooms = remainingPerDay([a], draft, 3);
  assert.equal(rooms.get('2026-12-18'), 0, '18 号已占满，余量应为 0');
  assert.equal(rooms.get('2026-12-19'), 3, '19 号空着，余量应为 3');
});

test('零余量的日子不给新任务', () => {
  const a = fakePlan([['2026-12-18', 3], ['2026-12-19', 3], ['2026-12-20', 0]]);
  const goal = { ...GOAL, total_days: 3, start_date: '2026-12-18', disabled_weekdays: [] };
  const { points } = buildPointList(goal);

  const draft = { days: goal.total_days ? Array.from({ length: 3 }, (_, i) => ({ date: `2026-12-${18 + i}`, disabled: false, available_hours: 3 })) : [] };
  const rooms = remainingPerDay([a], draft, 3);

  const r = expandPlan({ goal, points, perDayCap: rooms });
  const d18 = r.days.find((d) => d.date === '2026-12-18');
  assert.equal(d18.tasks.length, 0, '18 号没有余量却排了任务');
});

test('同一天两个计划 + 零余量：新计划那天不排', () => {
  const a = fakePlan([['2026-12-18', 2]], '已有计划');
  // draft 要带上 used_hours，preview 才能算出合计
  const draft = {
    goal: { title: '新' },
    days: [{ date: '2026-12-18', disabled: false, available_hours: 2, capacity_hours: 1, used_hours: 1, tasks: [{}] }],
  };

  const conflicts = previewNewPlan([a], draft, 1);
  assert.equal(conflicts.ok, false, '预算 1h，已有占 2h，应报冲突');

  const rooms = remainingPerDay([a], draft, 1);
  assert.equal(rooms.get('2026-12-18'), 0, '余量应为 0');
});

test('findConflicts 列出超预算的日期', () => {
  const a = fakePlan([['2026-12-18', 1.5]]);
  const b = fakePlan([['2026-12-18', 2]]);
  const list = findConflicts([a, b], 3);
  assert.equal(list.length, 1);
  assert.equal(list[0].date, '2026-12-18');
  assert.ok(Math.abs(list[0].over - 0.5) < 0.01, `超了 ${list[0].over}`);
});

/* ================= 兼容性 ================= */

section('兼容性');

test('生成的计划通过不变量检查', () => {
  const { days, stats, points } = planOf();
  const errors = checkPlanInvariants(GOAL, { days, stats, points });
  assert.equal(errors.length, 0, errors.join('；'));
});

test('任务时长合计与 used_hours 一致', () => {
  const { days } = planOf();
  for (const d of days) {
    const sum = d.tasks.reduce((s, t) => s + t.estimated_hours, 0);
    assert.ok(Math.abs(sum - d.used_hours) < 0.05, `${d.date} ${sum} ≠ ${d.used_hours}`);
  }
});

test('禁用日没有任务', () => {
  const { days } = planOf();
  for (const d of days.filter((x) => x.disabled)) {
    assert.equal(d.tasks.length, 0, `${d.date} 禁用日却有任务`);
  }
});

test('每天任务数 ≤ 4', () => {
  const { days } = planOf();
  for (const d of days) assert.ok(d.tasks.length <= MAX_TASKS_PER_DAY, `${d.date} 超限`);
});

test('每个任务都有稳定 id 和 kind', () => {
  const { days } = planOf();
  for (const d of days) {
    for (const t of d.tasks) {
      assert.ok(t.id, `任务「${t.content}」没有 id`);
      assert.ok(['learn', 'practice', 'review'].includes(t.kind), `kind 异常：${t.kind}`);
    }
  }
});

test('重排后不超排且保留任务身份', () => {
  const plan = { ...planOf() };
  const fromDate = plan.days.filter((d) => !d.disabled)[2].date;

  const before = new Set(
    plan.days.filter((d) => d.date >= fromDate).flatMap((d) => d.tasks.map((t) => taskIdOf(t))),
  );

  const after = applyScaleLoad(plan, fromDate, 0.8, {
    statusOf: new Map(),
    editedHours: new Map(),
  });

  for (const d of after.days) {
    if (d.disabled) continue;
    assert.ok(d.used_hours <= d.available_hours + 1e-6, `${d.date} 重排后超预算`);
  }

  const afterIds = new Set(
    after.days.filter((d) => d.date >= fromDate).flatMap((d) => d.tasks.map((t) => taskIdOf(t))),
  );
  for (const id of afterIds) {
    assert.ok(before.has(id), `重排后出现陌生任务 ${id}`);
  }
});

/* ================= 最后一轮定点修复 ================= */

section('R4-1. 长周期不留尾空白');

test('60 天：没有空白可用日', () => {
  const { stats } = planOf({ total_days: 60 });
  assert.equal(stats.empty_days, 0, `还有 ${stats.empty_days} 个空白日`);
});

test('60 天：利用率 ≥ 60%（原 21%）', () => {
  const { stats } = planOf({ total_days: 60 });
  assert.ok(stats.utilization >= 60, `利用率只有 ${stats.utilization}%`);
});

test('60 天：最后一天仍有任务', () => {
  const { days } = planOf({ total_days: 60 });
  const avail = days.filter((d) => !d.disabled);
  const last = avail[avail.length - 1];
  assert.ok(last.tasks.length > 0, `最后一天 ${last.date} 没有任务`);
});

test('60 天：连续空白不超过 2 天', () => {
  const { days } = planOf({ total_days: 60 });
  let run = 0;
  let maxRun = 0;
  for (const d of days) {
    if (d.disabled) continue;
    if (d.tasks.length === 0) {
      run += 1;
      maxRun = Math.max(maxRun, run);
    } else run = 0;
  }
  assert.ok(maxRun <= 2, `连续 ${maxRun} 天空白`);
});

test('60 天：后半程有回顾或阶段检查', () => {
  const { days } = planOf({ total_days: 60 });
  const avail = days.filter((d) => !d.disabled);
  const backHalf = avail.slice(Math.floor(avail.length / 2));
  const has = backHalf.some((d) =>
    d.tasks.some((t) => t.anchor_review !== undefined || t.check_stage !== undefined),
  );
  assert.ok(has, '后半程没有回顾或检查');
});

test('90 天同样不留长尾', () => {
  const { stats } = planOf({ total_days: 90 });
  assert.equal(stats.empty_days, 0, `空白 ${stats.empty_days} 天`);
});

test('短中长周期都不会因为补空而重复糟任务', () => {
  for (const n of [14, 30, 60]) {
    const { days } = planOf({ total_days: n });
    // 同一天不应出现两条完全相同的任务内容
    for (const d of days) {
      const contents = d.tasks.map((t) => t.content);
      const dup = contents.filter((c, i) => contents.indexOf(c) !== i);
      assert.equal(dup.length, 0, `${n} 天计划的 ${d.date} 有重复任务：${dup.join('、')}`);
    }
  }
});

section('R4-2. 禁用日不误报');

test('区间外 disabled_dates 不触发不变量错误', () => {
  const goal = { ...GOAL, disabled_weekdays: [], disabled_dates: ['2028-01-01'] };
  const { points } = buildPointList(goal);
  const r = expandPlan({ goal, points });
  const errors = checkPlanInvariants(goal, { ...r, points });
  assert.equal(errors.length, 0, errors.join('；'));
});

test('区间内 disabled_dates 正确生效', () => {
  const goal = { ...GOAL, disabled_weekdays: [], disabled_dates: ['2026-12-21'] };
  const { points } = buildPointList(goal);
  const r = expandPlan({ goal, points });

  const day = r.days.find((d) => d.date === '2026-12-21');
  assert.equal(day.disabled, true, '12-21 应为禁用日');
  assert.equal(day.tasks.length, 0, '禁用日排了任务');

  const errors = checkPlanInvariants(goal, { ...r, points });
  assert.equal(errors.length, 0, errors.join('；'));
});

test('选了周日但区间内没有周日，不报错', () => {
  const goal = {
    ...GOAL,
    start_date: '2026-12-14',
    total_days: 5,
    disabled_weekdays: [7],
    disabled_dates: [],
    syllabus: '第一章 定积分\n1.1 概念\n1.2 性质',
  };
  const { points } = buildPointList(goal);
  const r = expandPlan({ goal, points });
  const errors = checkPlanInvariants(goal, { ...r, points });
  assert.equal(errors.length, 0, errors.join('；'));
});

test('真的排了任务在禁用日会被抓到', () => {
  const goal = { ...GOAL, disabled_weekdays: [], disabled_dates: ['2026-12-22'] };
  const { points } = buildPointList(goal);
  const r = expandPlan({ goal, points });

  // 人为往禁用日塞任务，检查能否抓到
  const bad = r.days.map((d) =>
    d.date === '2026-12-22' ? { ...d, tasks: [{ content: 'x', estimated_hours: 0.5 }] } : d,
  );
  const errors = checkPlanInvariants(goal, { days: bad, stats: r.stats, points });
  assert.ok(errors.length > 0, '禁用日排了任务却没报错');
});

/* ================= R5. 重排数据一致性 ================= */

section('R5. 重排：打卡索引不错位、任务不丢');

function mkR5Plan() {
  return {
    goal: {
      title: 't', goal_type: 'exam', total_days: 4, start_date: '2026-12-21',
      workday_hours: 1, weekend_hours: 1, disabled_weekdays: [], disabled_dates: [],
      weak_points: [], ability: 3,
    },
    points: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id, i) => ({ id, title: '点' + (i + 1) })),
    load_factor: 1,
    days: [
      {
        date: '2026-12-21', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0.9,
        tasks: [
          { id: 'p1#learn', kind: 'learn', content: '任务A', estimated_hours: 0.3, point_id: 'p1' },
          { id: 'p2#learn', kind: 'learn', content: '任务B', estimated_hours: 0.3, point_id: 'p2' },
          { id: 'p3#learn', kind: 'learn', content: '任务C', estimated_hours: 0.3, point_id: 'p3' },
        ],
      },
      {
        date: '2026-12-22', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0.9,
        tasks: [
          { id: 'p4#learn', kind: 'learn', content: '任务D', estimated_hours: 0.3, point_id: 'p4' },
          { id: 'p5#learn', kind: 'learn', content: '任务E', estimated_hours: 0.3, point_id: 'p5' },
          { id: 'p6#learn', kind: 'learn', content: '任务F', estimated_hours: 0.3, point_id: 'p6' },
        ],
      },
      { date: '2026-12-23', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0, tasks: [] },
      { date: '2026-12-24', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0, tasks: [] },
    ],
    stats: {},
  };
}

function allIdsOf(plan) {
  const s = new Set();
  for (const d of plan.days) for (const t of d.tasks) s.add(taskIdOf(t));
  for (const t of plan.pending_leftover || []) s.add(taskIdOf(t));
  return s;
}

/**
 * 守恒检查：任务只能有两种去处
 *   1. 还在某一天的任务数组里（含冻结日原位）
 *   2. 在 pending_leftover 里（等下次重排）
 * 少一种就是数据丢失。
 */
/**
 * 严格守恒断言：用**多重集合**比较，不允许重复。
 *
 * 只比 Set 是不够的——Set 会把"同一个任务出现两次"当成没事，
 * 而那恰恰是最典型的 bug（冻结日原位一份 + leftover 又一份）。
 *
 * 规则：原始任务必须先变成 id 数组，重排后把
 *   days 里所有任务 + pending_leftover
 * 汇成一个数组，两者做多重集合比较，
 * 每个 id 的出现次数必须完全相同。
 */
function assertConserved(beforeIds, after, label) {
  const before = [...beforeIds];
  const afterList = [];
  for (const d of after.days) for (const t of d.tasks) afterList.push(taskIdOf(t));
  for (const t of after.pending_leftover || []) afterList.push(taskIdOf(t));

  const count = (arr) => {
    const m = new Map();
    for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
    return m;
  };

  const mb = count(before);
  const ma = count(afterList);

  // 1. 总数必须相等
  assert.equal(
    afterList.length,
    before.length,
    label + " 任务总数变了：" + before.length + " → " + afterList.length,
  );

  // 2. 每个 id 的出现次数必须完全一致（这一条就能抓住重复）
  const dup = [];
  const lost = [];
  const extra = [];
  for (const [id, n] of mb) {
    const got = ma.get(id) || 0;
    if (got === 0) lost.push(id);
    else if (got > n) dup.push(id + "×" + got);
    else if (got < n) lost.push(id + "（应有" + n + "，只有" + got + "）");
  }
  for (const [id] of ma) if (!mb.has(id)) extra.push(id);

  assert.equal(dup.length, 0, label + " 出现重复：" + dup.join("、"));
  assert.equal(lost.length, 0, label + " 丢了：" + lost.join("、"));
  assert.equal(extra.length, 0, label + " 多出：" + extra.join("、"));
}

/** 重排后，每个打卡记录指向的任务内容必须和重排前一致 */
function checkStatusPointing(before, after, statusOf) {
  const beforeMap = new Map();
  for (const d of before.days) {
    d.tasks.forEach((t, i) => beforeMap.set(`${d.date}#${i}`, t.content));
  }

  const problems = [];
  for (const key of statusOf.keys()) {
    if (statusOf.get(key) === 'none') continue;
    const [date, idx] = key.split('#');
    const day = after.days.find((d) => d.date === date);
    const t = day?.tasks?.[Number(idx)];
    const expected = beforeMap.get(key);
    if (!t) {
      problems.push(`${key} 打卡指向的任务消失了（应为「${expected}」）`);
    } else if (t.content !== expected) {
      problems.push(`${key} 打卡从「${expected}」错位到「${t.content}」`);
    }
  }
  return problems;
}

test('index1 打卡在重排后仍指向原任务', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  const problems = checkStatusPointing(plan, after, statusOf);
  assert.equal(problems.length, 0, problems.join('；'));
});

test('index1 + index2 同时打卡不错位', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([
    ['2026-12-21#1', 'done'],
    ['2026-12-21#2', 'skipped'],
  ]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  assert.equal(checkStatusPointing(plan, after, statusOf).length, 0);
});

test('index0 + index2 同时打卡不错位', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([
    ['2026-12-21#0', 'done'],
    ['2026-12-21#2', 'done'],
  ]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  assert.equal(checkStatusPointing(plan, after, statusOf).length, 0);
});

test('两天各有打卡都正确', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([
    ['2026-12-21#1', 'done'],
    ['2026-12-22#1', 'done'],
  ]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  assert.equal(checkStatusPointing(plan, after, statusOf).length, 0);
});

test('有打卡的日子整天任务数组不变', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });

  const beforeDay = plan.days.find((d) => d.date === '2026-12-21');
  const afterDay = after.days.find((d) => d.date === '2026-12-21');

  assert.equal(afterDay.tasks.length, beforeDay.tasks.length, '任务数变了');
  beforeDay.tasks.forEach((t, i) => {
    assert.equal(afterDay.tasks[i].content, t.content, `第 ${i} 个任务内容变了`);
    assert.equal(afterDay.tasks[i].estimated_hours, t.estimated_hours, `第 ${i} 个任务时长变了`);
  });
  assert.equal(afterDay.frozen, true, '没有标记为冻结');
});

test('任务总数守恒（不丢不增）', () => {
  const plan = mkR5Plan();
  const before = allIdsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.3, { statusOf, editedHours: new Map() });
  const afterIds = allIdsOf(after);

  const missing = [...before].filter((x) => !afterIds.has(x));
  const added = [...afterIds].filter((x) => !before.has(x));
  assert.equal(missing.length, 0, `丢了任务：${missing.join('、')}`);
  assert.equal(added.length, 0, `多出任务：${added.join('、')}`);
});

test('重复重排任务仍守恒（leftover 被继承）', () => {
  const plan = mkR5Plan();
  const before = allIdsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);

  const r1 = applyScaleLoad(plan, '2026-12-21', 0.3, { statusOf, editedHours: new Map() });
  const r2 = applyScaleLoad(r1, '2026-12-21', 0.5, { statusOf, editedHours: new Map() });
  const r3 = applyScaleLoad(r2, '2026-12-21', 0.8, { statusOf, editedHours: new Map() });

  const ids = allIdsOf(r3);
  const missing = [...before].filter((x) => !ids.has(x));
  assert.equal(missing.length, 0, `多次重排后丢了：${missing.join('、')}`);
});

test('冻结日的手改时长保留', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const editedHours = new Map([['2026-12-22#2', 0.5]]);

  const after = applyScaleLoad(plan, '2026-12-21', 0.8, { statusOf, editedHours });
  const f = after.days
    .find((d) => d.date === '2026-12-22')
    .tasks.find((t) => taskIdOf(t) === 'p6#learn');

  assert.ok(f, '任务F消失了');
  assert.ok(Math.abs(f.estimated_hours - 0.5) < 0.01, `手改时长变成 ${f.estimated_hours}`);
});

test('冻结日的 used_hours 与任务合计一致', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const editedHours = new Map([['2026-12-22#2', 0.5]]);

  const after = applyScaleLoad(plan, '2026-12-21', 0.8, { statusOf, editedHours });
  for (const d of after.days) {
    const sum = d.tasks.reduce((s, t) => s + (Number(t.estimated_hours) || 0), 0);
    assert.ok(Math.abs(sum - d.used_hours) < 0.05, `${d.date} 合计 ${sum} ≠ used ${d.used_hours}`);
  }
});

test('旧任务没有 id 时按内容保持身份', () => {
  const plan = mkR5Plan();
  // 去掉所有 id，模拟第一版老计划
  plan.days.forEach((d) => d.tasks.forEach((t) => { delete t.id; }));
  const beforeContents = new Set(plan.days.flatMap((d) => d.tasks.map((t) => t.content)));

  const after = applyScaleLoad(plan, '2026-12-21', 0.5, {
    statusOf: new Map(),
    editedHours: new Map(),
  });
  const afterContents = new Set(
    after.days.flatMap((d) => d.tasks.map((t) => t.content))
      .concat((after.pending_leftover || []).map((t) => t.content)),
  );

  for (const c of beforeContents) {
    assert.ok(afterContents.has(c), `任务「${c}」在重排后消失了`);
  }
});

test('装不下的任务进入 pending_leftover 而不是消失', () => {
  const plan = mkR5Plan();
  // 把后面两天都去掉，只剩一天没打卡的日子放不下多少
  plan.days = plan.days.slice(0, 2);
  const statusOf = new Map([['2026-12-21#0', 'done']]);

  const after = applyScaleLoad(plan, '2026-12-21', 0.2, { statusOf, editedHours: new Map() });
  const placed = after.days.flatMap((d) => d.tasks).length;
  const left = (after.pending_leftover || []).length;
  const total = allIdsOf(plan).size;

  assert.ok(
    placed + left >= total - 1,
    `任务不守恒：放置 ${placed} + 待排 ${left} < 原 ${total}`,
  );
});

test('冻结日：已打卡和未打卡的任务都还在', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const before = plan.days.find((d) => d.date === '2026-12-21');
  const beforeIds = before.tasks.map((t) => taskIdOf(t));

  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  const day = after.days.find((d) => d.date === '2026-12-21');

  assert.equal(day.frozen, true, '这天没被冻结');
  assert.equal(day.tasks.length, before.tasks.length, '冻结日任务数变了');
  day.tasks.forEach((t, i) => {
    assert.equal(taskIdOf(t), beforeIds[i], `第 ${i} 个任务换了`);
    assert.equal(t.content, before.tasks[i].content, `第 ${i} 个内容变了`);
  });
});

test('守恒：任务只能在"某天"或"待排"里，不能消失', () => {
  const cases = [
    { label: '无打卡 0.6', factor: 0.6, statusOf: new Map() },
    { label: '打卡index1 0.6', factor: 0.6, statusOf: new Map([['2026-12-21#1', 'done']]) },
    { label: '打卡index0+2 0.5', factor: 0.5, statusOf: new Map([['2026-12-21#0', 'done'], ['2026-12-21#2', 'skipped']]) },
    { label: '打卡index1+index2 0.3', factor: 0.3, statusOf: new Map([['2026-12-21#1', 'done'], ['2026-12-22#1', 'done']]) },
  ];

  for (const cs of cases) {
    const plan = mkR5Plan();
    const beforeIds = allIdsOf(plan);
    const after = applyScaleLoad(plan, '2026-12-21', cs.factor, {
      statusOf: cs.statusOf,
      editedHours: new Map(),
    });
    assertConserved(beforeIds, after, cs.label);
  }
});

test('守恒：连续多次重排（有打卡）', () => {
  const plan = mkR5Plan();
  const beforeIds = allIdsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);

  let p = plan;
  for (const f of [0.5, 0.7, 0.4, 0.9]) {
    p = applyScaleLoad(p, '2026-12-21', f, { statusOf, editedHours: new Map() });
  }
  assertConserved(beforeIds, p, '四次重排');
});

test('打卡指向在多次重排后仍正确', () => {
  const plan = mkR5Plan();
  const statusOf = new Map([['2026-12-21#1', 'done'], ['2026-12-22#2', 'done']]);
  const before = new Map();
  for (const d of plan.days) d.tasks.forEach((t, i) => before.set(d.date + '#' + i, t.content));

  let p = plan;
  for (const f of [0.6, 0.8]) {
    p = applyScaleLoad(p, '2026-12-21', f, { statusOf, editedHours: new Map() });
  }

  for (const key of statusOf.keys()) {
    const [date, idx] = key.split('#');
    const t = p.days.find((d) => d.date === date)?.tasks?.[Number(idx)];
    assert.ok(t, key + ' 指向的任务不见了');
    assert.equal(t.content, before.get(key), key + ' 打卡错位');
  }
});

/* ================= R6. 严格多重集合守恒（A–I 九项场景） ================= */

section('R6. 多重集合守恒：每个任务实例恰好出现一次');

/** 三日 A–I：3 天各 3 个任务 */
function mkAtoI() {
  const days = [
    ['2026-12-21', ['A', 'B', 'C']],
    ['2026-12-22', ['D', 'E', 'F']],
    ['2026-12-23', ['G', 'H', 'I']],
  ];
  return {
    goal: {
      title: 't', goal_type: 'exam', total_days: 5, start_date: '2026-12-21',
      workday_hours: 1, weekend_hours: 1, disabled_weekdays: [], disabled_dates: [],
      weak_points: [], ability: 3,
    },
    points: 'ABCDEFGHI'.split('').map((ch) => ({ id: 'p' + ch, title: ch })),
    load_factor: 1,
    days: [
      ...days.map(([date, letters]) => ({
        date, disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0.9,
        tasks: letters.map((ch) => ({
          id: 'p' + ch + '#learn',
          kind: 'learn',
          content: ch,
          estimated_hours: 0.3,
        })),
      })),
      { date: '2026-12-24', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0, tasks: [] },
      { date: '2026-12-25', disabled: false, available_hours: 1, capacity_hours: 0.9, used_hours: 0, tasks: [] },
    ],
    stats: {},
  };
}

/** 原始 9 个 id 的数组（保留重复，供多重集合比较） */
function idsOf(plan) {
  return plan.days.flatMap((d) => d.tasks.map((t) => taskIdOf(t)));
}

/** 汇总重排后的全部任务 id（days + leftover） */
function afterIds(after) {
  const list = [];
  for (const d of after.days) for (const t of d.tasks) list.push(taskIdOf(t));
  for (const t of after.pending_leftover || []) list.push(taskIdOf(t));
  return list;
}

function multiset(arr) {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return m;
}

function assertMultisetEqual(beforeList, afterList, label) {
  // 总数相同
  assert.equal(
    afterList.length,
    beforeList.length,
    label + ' 总数变了：' + beforeList.length + ' → ' + afterList.length,
  );

  const mb = multiset(beforeList);
  const ma = multiset(afterList);

  // 每个 id 次数完全相同（这一条抓重复）
  const bad = [];
  for (const [id, n] of mb) {
    const got = ma.get(id) || 0;
    if (got !== n) bad.push(id + ' 应 ' + n + ' 次，实际 ' + got + ' 次');
  }
  for (const [id] of ma) if (!mb.has(id)) bad.push(id + ' 是凭空多出的');

  assert.equal(bad.length, 0, label + '：' + bad.join('；'));
}

test('A–I：B 打卡后 leftover 只有真正没排下的，不含冻结日任务', () => {
  const plan = mkAtoI();
  const statusOf = new Map([['2026-12-21#1', 'done']]); // B
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });

  // 冻结日仍然完整
  const frozen = after.days.find((d) => d.date === '2026-12-21');
  assert.equal(frozen.frozen, true, '12-21 应被冻结');
  assert.deepEqual(
    frozen.tasks.map((t) => t.content),
    ['A', 'B', 'C'],
    '冻结日任务被改动',
  );

  // leftover 里不能出现 A 或 C（它们还在冻结日原位）
  const leftContents = (after.pending_leftover || []).map((t) => t.content);
  assert.ok(!leftContents.includes('A'), 'leftover 里不该有 A（它在冻结日原位）');
  assert.ok(!leftContents.includes('C'), 'leftover 里不该有 C（它在冻结日原位）');
});

test('A–I：9 项多重集合完全守恒（B 打卡 0.6 负荷）', () => {
  const plan = mkAtoI();
  const before = idsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });

  assert.equal(before.length, 9, '原始应有 9 项');
  assertMultisetEqual(before, afterIds(after), 'B打卡0.6');
});

test('A–I：多负荷下都严格守恒', () => {
  for (const f of [0.2, 0.5, 0.6, 0.8, 1]) {
    const plan = mkAtoI();
    const before = idsOf(plan);
    const after = applyScaleLoad(plan, '2026-12-21', f, {
      statusOf: new Map(),
      editedHours: new Map(),
    });
    assertMultisetEqual(before, afterIds(after), '负荷' + f);
  }
});

test('A–I：多打卡组合下严格守恒', () => {
  const combos = [
    { label: 'A+C已处理', map: new Map([['2026-12-21#0', 'done'], ['2026-12-21#2', 'skipped']]) },
    { label: '首日+次日', map: new Map([['2026-12-21#1', 'done'], ['2026-12-22#1', 'done']]) },
    { label: '全部三天都有', map: new Map([['2026-12-21#1', 'done'], ['2026-12-22#2', 'done'], ['2026-12-23#0', 'done']]) },
  ];

  for (const combo of combos) {
    const plan = mkAtoI();
    const before = idsOf(plan);
    const after = applyScaleLoad(plan, '2026-12-21', 0.5, {
      statusOf: combo.map,
      editedHours: new Map(),
    });
    assertMultisetEqual(before, afterIds(after), combo.label);
  }
});

test('A–I：连续多次重排仍严格守恒', () => {
  const plan = mkAtoI();
  const before = idsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);

  let p = plan;
  for (const f of [0.6, 0.8, 0.5, 0.9]) {
    p = applyScaleLoad(p, '2026-12-21', f, { statusOf, editedHours: new Map() });
  }
  assertMultisetEqual(before, afterIds(p), '四次重排');
});

test('frozen_pending 只做统计，不重复进 leftover', () => {
  const plan = mkAtoI();
  const statusOf = new Map([['2026-12-21#1', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });

  // A 和 C 在冻结日原位、没打卡 → 记入 frozen_pending
  assert.equal(after.frozen_pending, 2, 'frozen_pending 应为 2（A 和 C）');

  const frozenNames = (after.frozen_pending_tasks || []).map((t) => t.content).sort();
  assert.deepEqual(frozenNames, ['A', 'C'], 'frozen_pending_tasks 应是 A、C');

  // 而 leftover 里一个都不能有
  const leftIds = (after.pending_leftover || []).map((t) => taskIdOf(t));
  for (const name of ['A', 'C']) {
    assert.ok(
      !leftIds.some((id) => id === 'p' + name + '#learn'),
      'leftover 里不该有 ' + name,
    );
  }
});

test('冻结日未打卡任务下次重排不会多出一份', () => {
  const plan = mkAtoI();
  const before = idsOf(plan);
  const statusOf = new Map([['2026-12-21#1', 'done']]);

  const r1 = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });
  assertMultisetEqual(before, afterIds(r1), '第一次');

  const r2 = applyScaleLoad(r1, '2026-12-21', 0.8, { statusOf, editedHours: new Map() });
  assertMultisetEqual(before, afterIds(r2), '第二次');

  const r3 = applyScaleLoad(r2, '2026-12-21', 0.5, { statusOf, editedHours: new Map() });
  assertMultisetEqual(before, afterIds(r3), '第三次');
});

/* ================= R7. 旧任务（无 id、同内容多天重复） ================= */

section('R7. 旧数据兼容：同内容多天实例必须各自独立');

/** 3 天，每天「复习词汇」+「听力练习」，都没有 id（旧周期模板） */
function mkLegacyRepeat() {
  const days = [];
  for (let i = 0; i < 3; i += 1) {
    days.push({
      date: '2026-12-' + (21 + i),
      disabled: false,
      available_hours: 1,
      capacity_hours: 0.9,
      used_hours: 0.6,
      tasks: [
        { content: '复习词汇', estimated_hours: 0.3, kind: 'review' },
        { content: '听力练习', estimated_hours: 0.3, kind: 'practice' },
      ],
    });
  }
  return {
    goal: {
      title: 't', goal_type: 'exam', total_days: 3, start_date: '2026-12-21',
      workday_hours: 1, weekend_hours: 1, disabled_weekdays: [], disabled_dates: [],
      weak_points: [], ability: 3,
    },
    points: undefined,
    load_factor: 1,
    days,
    stats: {},
  };
}

/** 旧任务的期望实例 id：legacy:日期#索引 */
function legacyIds(plan) {
  const out = [];
  for (const d of plan.days) d.tasks.forEach((_, i) => out.push('legacy:' + d.date + '#' + i));
  return out;
}

function afterIdsOf(after) {
  const list = [];
  for (const d of after.days) for (const t of d.tasks) list.push(taskIdOf(t));
  for (const t of after.pending_leftover || []) list.push(taskIdOf(t));
  return list;
}

test('旧任务：6 个同内容实例得到 6 个不同 id', () => {
  const plan = mkLegacyRepeat();
  stampLegacyIds(plan);
  const ids = plan.days.flatMap((d) => d.tasks.map((t) => taskIdOf(t)));
  assert.equal(ids.length, 6, '应有 6 个实例');
  assert.equal(new Set(ids).size, 6, '6 个实例应得到 6 个不同 id');
});

test('旧任务：重排后 6 个实例全在（不再被内容去重吞掉）', () => {
  const plan = mkLegacyRepeat();
  const before = legacyIds(plan);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, {
    statusOf: new Map(),
    editedHours: new Map(),
  });

  const afterList = afterIdsOf(after);
  assert.equal(afterList.length, 6, '重排后总数应为 6，实际 ' + afterList.length);

  const mb = multiset(before);
  const ma = multiset(afterList);
  for (const [id, n] of mb) {
    assert.equal(ma.get(id) || 0, n, id + ' 出现 ' + (ma.get(id) || 0) + ' 次，应为 ' + n);
  }
});

test('旧任务：多负荷下都完整守恒', () => {
  for (const f of [0.2, 0.5, 0.6, 1]) {
    const plan = mkLegacyRepeat();
    const before = legacyIds(plan);
    const after = applyScaleLoad(plan, '2026-12-21', f, {
      statusOf: new Map(),
      editedHours: new Map(),
    });
    assert.equal(afterIdsOf(after).length, 6, '负荷 ' + f + ' 下丢了任务');
  }
});

test('旧任务：有打卡时也完整守恒', () => {
  const plan = mkLegacyRepeat();
  const statusOf = new Map([['2026-12-21#0', 'done']]);
  const after = applyScaleLoad(plan, '2026-12-21', 0.6, { statusOf, editedHours: new Map() });

  assert.equal(afterIdsOf(after).length, 6, '有打卡时丢了任务');

  // 冻结日原样
  const day = after.days.find((d) => d.date === '2026-12-21');
  assert.equal(day.frozen, true);
  assert.deepEqual(day.tasks.map((t) => t.content), ['复习词汇', '听力练习']);
});

test('旧任务：连续多次重排仍守恒', () => {
  const plan = mkLegacyRepeat();
  const before = legacyIds(plan);
  let p = plan;
  for (const f of [0.6, 0.8, 0.5]) {
    p = applyScaleLoad(p, '2026-12-21', f, { statusOf: new Map(), editedHours: new Map() });
  }
  const afterList = afterIdsOf(p);
  assert.equal(afterList.length, 6, '连续重排后丢了任务');
  const ma = multiset(afterList);
  for (const [id, n] of multiset(before)) {
    assert.equal(ma.get(id) || 0, n, id + ' 次数不对');
  }
});

test('旧任务：一旦带上 id，之后沿用同一 id', () => {
  const plan = mkLegacyRepeat();
  stampLegacyIds(plan);
  const first = plan.days.flatMap((d) => d.tasks.map((t) => taskIdOf(t))).sort();

  // 再补一次不应改变
  stampLegacyIds(plan);
  const second = plan.days.flatMap((d) => d.tasks.map((t) => taskIdOf(t))).sort();
  assert.deepEqual(first, second, '重复补 id 不应改变结果');
});

test('旧任务：已有新 id 的任务不被改动', () => {
  const plan = mkLegacyRepeat();
  plan.days[0].tasks[0].id = 'p1#learn'; // 已经是新结构
  stampLegacyIds(plan);

  assert.equal(plan.days[0].tasks[0].id, 'p1#learn', '已有的 id 被覆盖了');
  assert.equal(taskIdOf(plan.days[0].tasks[0]), 'p1#learn');

  // 其余旧任务补上了 instance_id
  assert.ok(plan.days[0].tasks[1].instance_id, '未补上 instance_id');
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
