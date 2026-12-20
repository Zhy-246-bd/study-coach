// 第三轮接口回归测试。
//
// 覆盖验收方报告的具体失败数据：
//   - 14 天 5.5h / 47% 利用率 / 后 6 天空白
//   - 阶段检查排在第一天
//   - 3 天 20 分钟被 400 拒绝
//   - 目录点线解析为空
//   - 200 章覆盖率按组数统计
//   - mock 模式标成 AI
//   - 同一天两个计划 + 零余量
//
//   node test/api.test.mjs

const BASE = 'http://127.0.0.1:3000';
const ACCOUNT = { phone: '19900000003', password: 'test123456' };

let pass = 0;
let fail = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    fail += 1;
    failures.push({ name, err });
    console.log(`  FAIL ${name}`);
    console.log(`       ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}

function section(t) {
  console.log(`\n=== ${t} ===`);
}

let cookie = '';

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  for (const c of res.headers.getSetCookie?.() || []) {
    if (c.startsWith('sc_session=')) cookie = c.split(';')[0];
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, json };
}

async function ensureUser() {
  let r = await call('/api/auth/login', { method: 'POST', body: ACCOUNT });
  if (r.status === 200) return;
  await call('/api/auth/register', { method: 'POST', body: ACCOUNT });
  r = await call('/api/auth/login', { method: 'POST', body: ACCOUNT });
  if (r.status !== 200) throw new Error('测试账号登录失败');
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

function makeGoal(over = {}) {
  return {
    title: 'R3 回归·高数',
    goal_type: 'exam',
    total_days: 14,
    start_date: '2026-12-18',
    workday_hours: 1,
    weekend_hours: 1.5,
    disabled_weekdays: [7],
    weak_points: ['定积分'],
    syllabus: SYLLABUS,
    ability: 3,
    ...over,
  };
}

const created = [];

async function createPlan(goal) {
  const r = await call('/api/plan', { method: 'POST', body: goal });
  if (r.status !== 200) throw new Error(`生成失败 HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 250)}`);
  created.push(r.json.id);
  return r.json;
}

async function main() {
  console.log(`接口地址：${BASE}`);
  await ensureUser();
  console.log(`测试账号：${ACCOUNT.phone}`);

  /* ---------- A. 14 天排程 ---------- */

  section('A. 14 天高数：利用率/空白日/阶段检查');

  let p14 = null;

  await test('生成 14 天计划', async () => {
    p14 = await createPlan(makeGoal());
    assert(p14.plan, '没有 plan');
  });

  await test('利用率 ≥ 80%（报告中是 47%）', async () => {
    const u = p14.plan.stats.utilization;
    assert(u >= 80, `利用率只有 ${u}%`);
  });

  await test('没有连续 3 个以上可用日空白（报告后 6 天全空）', async () => {
    let run = 0;
    let maxRun = 0;
    for (const d of p14.plan.days) {
      if (d.disabled) continue;
      if (d.tasks.length === 0) {
        run += 1;
        maxRun = Math.max(maxRun, run);
      } else run = 0;
    }
    assert(maxRun <= 2, `连续 ${maxRun} 个可用日空白`);
  });

  await test('最后一天仍有任务', async () => {
    const avail = p14.plan.days.filter((d) => !d.disabled);
    const last = avail[avail.length - 1];
    assert(last.tasks.length > 0, '最后一个可用日没有任务');
  });

  await test('练习不早于学习', async () => {
    const learnDay = new Map();
    const bad = [];
    for (const d of p14.plan.days) {
      for (const t of d.tasks) {
        const pid = t.point_id;
        if (!pid || String(pid).startsWith('__stage')) continue;
        if (t.kind === 'learn' && !learnDay.has(pid)) learnDay.set(pid, d.date);
        if (t.kind === 'practice') {
          const ld = learnDay.get(pid);
          if (!ld) bad.push(`${d.date} 没学就练 ${t.point_title}`);
          else if (ld > d.date) bad.push(`${d.date} 练习早于学习`);
        }
      }
    }
    assert(bad.length === 0, bad.slice(0, 3).join('；'));
  });

  await test('阶段检查不在第一天（报告里的问题）', async () => {
    const first = p14.plan.days.find((d) => !d.disabled);
    const hasCheck = (first?.tasks || []).some((t) => t.check_stage !== undefined);
    assert(!hasCheck, '第一天就安排了阶段检查');
  });

  await test('有任务的日子都有 phase_name（报告里可能为空）', async () => {
    for (const d of p14.plan.days) {
      if (d.tasks.length === 0) continue;
      assert(d.phase_name, `${d.date} 有任务但 phase_name 为空`);
    }
  });

  /* ---------- B. 短计划 ---------- */

  section('B. 3 天 × 20 分钟（报告：真实接口返回 400）');

  await test('3 天 20 分钟能生成（不再是 400）', async () => {
    const r = await call('/api/plan', {
      method: 'POST',
      body: makeGoal({
        title: 'R3·三天临考',
        total_days: 3,
        workday_hours: 0.33,
        weekend_hours: 0.33,
        disabled_weekdays: [],
        syllabus: '第一章 定积分\n1.1 概念\n1.2 性质\n1.3 计算',
      }),
    });
    assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 250)}`);
    created.push(r.json.id);

    const plan = r.json.plan;
    assert(plan.stats.total_tasks > 0, '一个任务都没有');

    for (const d of plan.days) {
      assert(
        d.used_hours <= d.available_hours + 1e-6,
        `${d.date} 排了 ${d.used_hours}h 超过上限 ${d.available_hours}h`,
      );
    }
  });

  await test('3 天 20 分钟如实提示内容排不完', async () => {
    const r = await call(`/api/plans/${created[created.length - 1]}`);
    const s = r.json.plan.stats;
    assert(
      s.capacity_warning || s.coverage_warning || s.pressure_warning || s.review_warning,
      '内容远超容量，却没有任何提示',
    );
  });

  await test('1 天计划也能生成', async () => {
    const r = await call('/api/plan', {
      method: 'POST',
      body: makeGoal({
        title: 'R3·一天冲刺',
        total_days: 1,
        disabled_weekdays: [],
        syllabus: '第一章 定积分\n1.1 概念',
      }),
    });
    assert(r.status === 200, `HTTP ${r.status}`);
    created.push(r.json.id);
  });

  /* ---------- C. 大纲解析 ---------- */

  section('C. 目录点线与 200 章覆盖率');

  await test('带目录点线的大纲能解析（报告：返回空）', async () => {
    const r = await call('/api/plan', {
      method: 'POST',
      body: makeGoal({
        title: 'R3·点线目录',
        syllabus: `第一章 定积分........ 3
第二章 微分方程........ 16
第三章 无穷级数........ 30`,
        total_days: 14,
      }),
    });
    assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);

    const plan = r.json.plan;
    assert(plan.syllabus_source === 'syllabus', `来源是 ${plan.syllabus_source}，说明没解析出来`);

    const text = plan.days.flatMap((d) => d.tasks.map((t) => t.content)).join('|');
    for (const ch of ['定积分', '微分方程', '无穷级数']) {
      assert(text.includes(ch), `「${ch}」没有出现在任务里`);
    }
    created.push(r.json.id);
  });

  await test('200 章覆盖率按原始知识点统计（报告：34）', async () => {
    const huge = Array.from({ length: 200 }, (_, i) =>
      `第${i + 1}章 章${i + 1}\n${i + 1}.1 点${i + 1}-1\n${i + 1}.2 点${i + 1}-2`,
    ).join('\n');

    const r = await call('/api/plan', {
      method: 'POST',
      body: makeGoal({
        title: 'R3·200章',
        syllabus: huge,
        total_days: 30,
        workday_hours: 2,
        weekend_hours: 3,
        disabled_weekdays: [],
      }),
    });
    assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);

    const cov = r.json.plan.stats.coverage;
    assert(cov.total > 34, `覆盖率分母是 ${cov.total}，应该按原始知识点（400）算`);
    assert(cov.total >= 300, `覆盖率分母 ${cov.total} 太少`);
    created.push(r.json.id);
  });

  await test('排不完时 missing 是非空的具体知识点清单', async () => {
    const huge = Array.from({ length: 200 }, (_, i) => `第${i + 1}章 章${i + 1}\n${i + 1}.1 点${i + 1}`).join('\n');
    const r = await call('/api/plan', {
      method: 'POST',
      body: makeGoal({
        title: 'R3·排不完',
        syllabus: huge,
        total_days: 5,
        workday_hours: 0.5,
        weekend_hours: 0.5,
        disabled_weekdays: [],
      }),
    });
    assert(r.status === 200, `HTTP ${r.status}`);
    const cov = r.json.plan.stats.coverage;
    assert(cov.missing.length > 0, '排不完却没有 missing');
    assert(cov.missing[0].title, 'missing 条目没有具体名称');
    created.push(r.json.id);
  });

  /* ---------- C3. AI 来源标注 ---------- */

  section('C3. AI/规则来源标注真实');

  await test('来源标注与 mock 标记一致', async () => {
    const r = await call(`/api/plans/${p14.id}`);
    const plan = r.json.plan;
    const isMock = plan.meta?.mock === true;

    if (isMock) {
      assert(plan.ai_used === false, `mock 模式下 ai_used 应为 false，实际 ${plan.ai_used}`);
      assert(
        !/AI 生成|AI 细化/.test(plan.points_source || ''),
        `mock 模式下来源不应写 AI：${plan.points_source}`,
      );
    }
    // 来源字段必须存在且非空
    assert(plan.points_source, '没有 points_source');
  });

  /* ---------- D. 多计划冲突 ---------- */

  section('D. 多计划冲突：预览不落库');

  await test('预览模式不创建计划', async () => {
    const before = (await call('/api/plans')).json.plans.length;

    const r = await call('/api/plan', {
      method: 'POST',
      body: { ...makeGoal({ title: 'R3·预览不入库' }), preview: true },
    });
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.json.preview === true, '没有标记 preview');
    assert(r.json.id === undefined, '预览却返回了 id');

    const after = (await call('/api/plans')).json.plans.length;
    assert(after === before, `计划数从 ${before} 变成 ${after}，预览落库了`);
  });

  await test('预算设置能读写', async () => {
    const set = await call('/api/settings/budget', { method: 'POST', body: { hours: 1 } });
    assert(set.status === 200, `设置失败 ${set.status}`);
    assert(set.json.budget === 1, `设置后是 ${set.json.budget}`);

    const get = await call('/api/settings/budget');
    assert(get.json.budget === 1, `读回来是 ${get.json.budget}`);
  });

  await test('预算很小 + 已有计划占满时能报冲突', async () => {
    // 目前已有多个计划，预算设为 1h
    const r = await call('/api/plan', {
      method: 'POST',
      body: { ...makeGoal({ title: 'R3·冲突检测' }), preview: true },
    });
    assert(r.status === 200, `HTTP ${r.status}`);
    assert(r.json.conflict, '没有返回 conflict');
    assert(r.json.budget === 1, `预算应为 1，实际 ${r.json.budget}`);
    assert(r.json.conflict.ok === false, '已有计划占了 1h/天，新计划不可能不冲突');
    assert(r.json.conflict.conflicts.length > 0, '没有列出冲突的日期');
  });

  await test('恢复默认预算', async () => {
    const r = await call('/api/settings/budget', { method: 'POST', body: { hours: 3 } });
    assert(r.json.budget === 3);
  });

  /* ---------- E. 打卡与重排 ---------- */

  section('E. 打卡与重排兼容性');

  const dayWithTasks = p14.plan.days.filter((d) => d.tasks.length > 0);
  const d0 = dayWithTasks[0];

  await test('非法任务索引被拒绝', async () => {
    const r = await call(`/api/plans/${p14.id}/checkin`, {
      method: 'POST',
      body: { date: d0.date, taskIndex: 999, status: 'done' },
    });
    assert(r.status === 400, `应 400，实际 ${r.status}`);
  });

  await test('未来打卡后重排，任务内容不变', async () => {
    const target = dayWithTasks[Math.min(3, dayWithTasks.length - 1)];
    const content = target.tasks[0].content;
    const tid = target.tasks[0].id;

    const c = await call(`/api/plans/${p14.id}/checkin`, {
      method: 'POST',
      body: { date: target.date, taskIndex: 0, status: 'done' },
    });
    assert(c.status === 200, `打卡失败 ${c.status}`);

    const ap = await call(`/api/plans/${p14.id}/apply`, {
      method: 'POST',
      body: { load: 0.7, fromDate: dayWithTasks[1].date },
    });
    assert(ap.status === 200, `重排失败 ${ap.status}`);

    const after = await call(`/api/plans/${p14.id}`);
    const day = after.json.plan.days.find((d) => d.date === target.date);
    assert(
      day.tasks.some((t) => t.content === content || t.id === tid),
      `已完成的任务「${content}」被换掉了`,
    );
  });

  /* ---------- 清理 ---------- */

  section('清理');

  await test('删除所有测试计划', async () => {
    const r = await call('/api/plans', { method: 'DELETE', body: { ids: created } });
    assert(r.status === 200, `HTTP ${r.status}`);
  });

  await test('确认已清空', async () => {
    const r = await call('/api/plans');
    assert(r.json.plans.length === 0, `还剩 ${r.json.plans.length} 个计划`);
  });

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
}

main().catch((err) => {
  console.error('\n测试脚本异常：', err.message);
  process.exit(1);
});