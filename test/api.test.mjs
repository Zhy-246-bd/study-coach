// 最后一轮接口测试：草稿一致性、长周期、禁用日、临时账号清理。
//
// 关键：所有临时账号由 makeAccount 创建，finally 里**保证清理**。
//
//   node test/api.test.mjs

import { makeAccount, isServiceUp, BASE } from './account.mjs';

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
    title: 'R4 测试',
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

async function main() {
  if (!(await isServiceUp())) {
    throw new Error(`服务 ${BASE} 未启动`);
  }
  console.log(`接口地址：${BASE}`);

  // 用专用手机号，跑完必删
  const acct = await makeAccount('19900000099');
  console.log(`临时账号：${acct.phone}（测试结束会注销）`);

  let exitCode = 0;

  try {
    /* ---------- 1. 草稿机制 ---------- */

    section('1. 草稿：一次 AI，确认用同一份，不重复落库');

    let draft = null;

    await test('预览返回 draftId 且不落库', async () => {
      const before = (await acct.call('/api/plans')).json.plans.length;

      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: { ...makeGoal({ title: 'R4·草稿' }), preview: true },
      });
      assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);
      assert(r.json.draftId, '没有返回 draftId');
      assert(!r.json.id, '预览却返回了计划 id');
      draft = r.json;

      const after = (await acct.call('/api/plans')).json.plans.length;
      assert(after === before, `计划数 ${before} → ${after}，预览落库了`);
    });

    await test('确认后的计划与预览是同一份（任务内容逐条相同）', async () => {
      const saved = await acct.call('/api/plan/confirm', {
        method: 'POST',
        body: { draftId: draft.draftId, choice: 'as-is' },
      });
      assert(saved.status === 200, `HTTP ${saved.status}: ${JSON.stringify(saved.json).slice(0, 250)}`);
      acct.trackPlan(saved.json.id);

      // 逐条比对：日期、任务内容、时长
      const previewDays = draft.plan.days;
      const savedDays = saved.json.plan.days;

      assert(
        previewDays.length === savedDays.length,
        `天数不同：预览 ${previewDays.length}，保存 ${savedDays.length}`,
      );

      for (let i = 0; i < previewDays.length; i += 1) {
        const a = previewDays[i];
        const b = savedDays[i];
        assert(a.date === b.date, `第 ${i} 天日期不同`);
        assert(
          a.tasks.length === b.tasks.length,
          `${a.date} 任务数不同：预览 ${a.tasks.length}，保存 ${b.tasks.length}`,
        );
        for (let j = 0; j < a.tasks.length; j += 1) {
          assert(
            a.tasks[j].content === b.tasks[j].content,
            `${a.date} 第 ${j} 个任务内容不同：\n  预览「${a.tasks[j].content}」\n  保存「${b.tasks[j].content}」`,
          );
          assert(
            Math.abs(a.tasks[j].estimated_hours - b.tasks[j].estimated_hours) < 0.01,
            `${a.date} 第 ${j} 个任务时长不同`,
          );
        }
      }
    });

    await test('重复确认同一草稿被拒绝（不会重复落库）', async () => {
      const before = (await acct.call('/api/plans')).json.plans.length;

      const again = await acct.call('/api/plan/confirm', {
        method: 'POST',
        body: { draftId: draft.draftId, choice: 'as-is' },
      });
      assert(again.status === 409, `应 409，实际 ${again.status}`);

      const after = (await acct.call('/api/plans')).json.plans.length;
      assert(after === before, `重复确认导致计划数 ${before} → ${after}`);
    });

    await test('取消后没有新增计划', async () => {
      const before = (await acct.call('/api/plans')).json.plans.length;

      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: { ...makeGoal({ title: 'R4·取消' }), preview: true },
      });
      assert(r.status === 200);
      // 模拟用户点取消：不调 confirm

      const after = (await acct.call('/api/plans')).json.plans.length;
      assert(after === before, `取消后计划数 ${before} → ${after}`);
    });

    await test('不存在的 draftId 被拒绝', async () => {
      const r = await acct.call('/api/plan/confirm', {
        method: 'POST',
        body: { draftId: 'not-a-real-draft', choice: 'as-is' },
      });
      assert(r.status === 409 || r.status === 400, `应 4xx，实际 ${r.status}`);
    });

    await test('非法 choice 被拒绝', async () => {
      const p = await acct.call('/api/plan', {
        method: 'POST',
        body: { ...makeGoal({ title: 'R4·choice' }), preview: true },
      });
      const r = await acct.call('/api/plan/confirm', {
        method: 'POST',
        body: { draftId: p.json.draftId, choice: 'whatever' },
      });
      assert(r.status === 400, `应 400，实际 ${r.status}`);
    });

    /* ---------- 2. 长周期 ---------- */

    section('2. 长周期：60 天不留长尾空白');

    await test('60 天：没有空白可用日、末任务在截止前', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({ title: 'R4·60天', total_days: 60 }),
      });
      assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 200)}`);
      acct.trackPlan(r.json.id);

      const plan = r.json.plan;
      assert(plan.stats.empty_days === 0, `还有 ${plan.stats.empty_days} 个空白可用日`);
      assert(plan.stats.utilization >= 60, `利用率只有 ${plan.stats.utilization}%`);

      const avail = plan.days.filter((d) => !d.disabled);
      const lastWithTask = [...avail].reverse().find((d) => d.tasks.length > 0);
      const lastDay = avail[avail.length - 1];
      assert(
        lastWithTask.date === lastDay.date,
        `最后任务在 ${lastWithTask.date}，但计划到 ${lastDay.date} 才结束`,
      );
    });

    await test('60 天：有分布到后段的回顾/检查', async () => {
      const r = await acct.call('/api/plans/' + (await acct.call('/api/plans')).json.plans.find((p) => p.title.includes('60天')).id);
      const plan = r.json.plan;
      const avail = plan.days.filter((d) => !d.disabled);
      const backHalf = avail.slice(Math.floor(avail.length / 2));

      const hasReview = backHalf.some((d) =>
        d.tasks.some((t) => t.anchor_review !== undefined || t.check_stage !== undefined),
      );
      assert(hasReview, '后半程没有任何回顾或阶段检查');
    });

    await test('14 天不回归：利用率 ≥ 80%、无空白', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({ title: 'R4·14天' }),
      });
      assert(r.status === 200);
      acct.trackPlan(r.json.id);

      assert(r.json.plan.stats.utilization >= 80, `利用率 ${r.json.plan.stats.utilization}%`);
      assert(r.json.plan.stats.empty_days === 0, `空白 ${r.json.plan.stats.empty_days} 天`);
    });

    /* ---------- 3. 禁用日 ---------- */

    section('3. 禁用日不误报');

    await test('区间外 disabled_dates 不报错', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({
          title: 'R4·区间外禁用',
          disabled_weekdays: [],
          disabled_dates: ['2028-01-01'],
        }),
      });
      assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 300)}`);
      acct.trackPlan(r.json.id);
    });

    await test('区间内 disabled_dates 生效且不排任务', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({
          title: 'R4·区间内禁用',
          disabled_weekdays: [],
          disabled_dates: ['2026-12-21'],
        }),
      });
      assert(r.status === 200, `HTTP ${r.status}`);
      acct.trackPlan(r.json.id);

      const day = r.json.plan.days.find((d) => d.date === '2026-12-21');
      assert(day, '找不到 12-21');
      assert(day.disabled === true, '12-21 应为禁用日');
      assert(day.tasks.length === 0, '12-21 是禁用日却排了任务');
    });

    await test('没有出现被选中的星期几也不报错', async () => {
      // 5 天内没有周日，但 disabled_weekdays 选了周日
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({
          title: 'R4·无周日时段',
          start_date: '2026-12-14',
          total_days: 5,
          disabled_weekdays: [7],
          disabled_dates: [],
          syllabus: '第一章 定积分\n1.1 概念\n1.2 性质',
        }),
      });
      assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 300)}`);
      acct.trackPlan(r.json.id);
    });

    /* ---------- 4. 短计划不回归 ---------- */

    section('4. 短计划不回归');

    await test('3 天 20 分钟仍能生成', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({
          title: 'R4·三天20分',
          total_days: 3,
          workday_hours: 0.33,
          weekend_hours: 0.33,
          disabled_weekdays: [],
          syllabus: '第一章 定积分\n1.1 概念\n1.2 性质',
        }),
      });
      assert(r.status === 200, `HTTP ${r.status}`);
      acct.trackPlan(r.json.id);
      assert(r.json.plan.stats.total_tasks > 0, '没有任务');
    });

    /* ---------- 5. 预算与冲突 ---------- */

    section('5. 预算与草稿冲突');

    await test('预算设小时数后预览能检测冲突', async () => {
      // 先建一个占满 1h/天的计划
      const a = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({
          title: 'R4·占位A',
          total_days: 10,
          workday_hours: 1,
          weekend_hours: 1,
          disabled_weekdays: [],
          syllabus: '第一章 高数\n1.1 极限\n1.2 导数\n1.3 积分',
        }),
      });
      assert(a.status === 200, `HTTP ${a.status}`);
      acct.trackPlan(a.json.id);

      // 预算设 1h
      const b = await acct.call('/api/settings/budget', { method: 'POST', body: { hours: 1 } });
      assert(b.json.budget === 1, `预算 ${b.json.budget}`);

      // 预览第二个计划
      const p = await acct.call('/api/plan', {
        method: 'POST',
        body: {
          ...makeGoal({
            title: 'R4·冲突B',
            total_days: 10,
            workday_hours: 1,
            weekend_hours: 1,
            disabled_weekdays: [],
            syllabus: '第一章 英语\n1.1 词汇\n1.2 阅读',
          }),
          preview: true,
        },
      });
      assert(p.status === 200, `HTTP ${p.status}`);
      assert(p.json.conflict && p.json.conflict.ok === false, '没有检测到冲突');
      assert(p.json.conflict.conflicts.length > 0, '冲突列表为空');
    });

    await test('按余量确认后冲突消失', async () => {
      // 再预览一次拿草稿
      const p = await acct.call('/api/plan', {
        method: 'POST',
        body: {
          ...makeGoal({
            title: 'R4·按余量',
            total_days: 10,
            workday_hours: 1,
            weekend_hours: 1,
            disabled_weekdays: [],
            syllabus: '第一章 英语\n1.1 词汇\n1.2 阅读',
          }),
          preview: true,
        },
      });
      assert(p.status === 200);

      const c = await acct.call('/api/plan/confirm', {
        method: 'POST',
        body: { draftId: p.json.draftId, choice: 'fit' },
      });
      assert(c.status === 200, `HTTP ${c.status}: ${JSON.stringify(c.json).slice(0, 200)}`);
      acct.trackPlan(c.json.id);
      assert(c.json.adjusted === true, '没有做余量重排');

      // 保存后每篇都不超余量
      for (const d of c.json.plan.days) {
        if (d.disabled) continue;
        assert(d.used_hours <= d.budget_hours + 1e-6 || d.used_hours <= 1 + 1e-6,
          `${d.date} 排了 ${d.used_hours}h 超过预算 1h`);
      }
    });

    await test('恢复预算不报错', async () => {
      const r = await acct.call('/api/settings/budget', { method: 'POST', body: { hours: 3 } });
      assert(r.json.budget === 3);
    });

    /* ---------- 6. 旧接口兼容 ---------- */

    section('6. 旧接口兼容');

    await test('不带 preview 的直接创建仍可用', async () => {
      const r = await acct.call('/api/plan', {
        method: 'POST',
        body: makeGoal({ title: 'R4·旧接口', total_days: 7 }),
      });
      assert(r.status === 200, `HTTP ${r.status}`);
      assert(r.json.id, '旧接口没有返回计划 id');
      acct.trackPlan(r.json.id);
    });

  } finally {
    // 无论测试成功失败，都清理临时账号
    console.log('\n=== 清理临时账号 ===');
    const problems = await acct.cleanup();
    if (problems.length === 0) {
      console.log(`  ✅ 已注销 ${acct.phone} 并删除其全部数据`);
    } else {
      console.log(`  ⚠️ 清理未完全成功，需要手工处理 ${acct.phone}`);
    }
  }

  console.log(`\n${'='.repeat(50)}`);
  console.log(`通过 ${pass}，失败 ${fail}`);
  if (fail > 0) {
    console.log('\n失败明细：');
    for (const f of failures) {
      console.log(`  - ${f.name}`);
      console.log(`    ${f.err.message}`);
    }
    exitCode = 1;
  }
  process.exit(exitCode);
}

main().catch((err) => {
  console.error('\n测试脚本异常：', err.message);
  process.exit(1);
});