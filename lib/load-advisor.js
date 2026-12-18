// 根据真实打卡数据，让 AI 给出「每天该学多久」的建议。
//
// 为什么要 AI：完成率、断档天数这些数字代码算得准，但"该降到多少"要考虑
// 用户的计划长度、剩下多少天、任务能不能压缩——这正是模型擅长的。
//
// 原则：
//   1. 数字全部由代码算好喂给模型，不让模型自己统计（它会算错）
//   2. 模型只输出一个 load 倍数和一个理由，范围由代码夹紧
//   3. 模型挂了就用规则兜底，绝不返回错误

import { chatJSON } from './llm.js';

// 注意：不要把 load 范围从 apply.js 里 import 进来。
// apply.js 被很多路由引用，这里再反向引用容易在打包时形成循环依赖，
// 表现为运行时 "Cannot access 'H' before initialization"。
// 直接定义一份，数值和 apply.js 保持一致。
const MIN_LOAD = 0.1;
const MAX_LOAD = 1.6;

const clamp = (x) => Math.min(MAX_LOAD, Math.max(MIN_LOAD, Math.round(x * 10) / 10));

/**
 * 规则兜底：不依赖模型也能给出一个合理建议。
 *
 * 逻辑：完成率越低就降得越多；连续没动说明排得太满。
 */
export function suggestByRule({ rate, daysMissed, currentLoad }) {
  if (!Number.isFinite(rate)) {
    return { load: currentLoad, reason: '还没有足够的打卡数据，先按现在的安排走。', byRule: true };
  }

  let target = currentLoad;

  if (rate >= 85) target = currentLoad * 1.1;
  else if (rate >= 70) target = currentLoad * 1.0;
  else if (rate >= 50) target = currentLoad * 0.85;
  else if (rate >= 25) target = currentLoad * 0.7;
  else target = currentLoad * 0.55;

  // 连续几天完全没动，再压一档
  if (daysMissed >= 3) target *= 0.85;

  const load = clamp(target);

  const reason =
    rate >= 85
      ? `最近完成率 ${rate}%，还有余力，可以稍微加一点。`
      : rate >= 50
        ? `最近完成率 ${rate}%，保持现在的量比较稳。`
        : `最近完成率只有 ${rate}%，${daysMissed >= 3 ? `而且连着 ${daysMissed} 天没动，` : ''}先把每天的量降下来。`;

  return { load, reason, byRule: true };
}

/**
 * 让 AI 给出建议。
 *
 * @param {object} input
 * @param {number} input.rate        最近 7 天完成率（%，可能为 null）
 * @param {number} input.due         最近 7 天到期任务数
 * @param {number} input.done        最近 7 天完成数
 * @param {number} input.daysMissed  连续没打卡的天数
 * @param {number} input.currentLoad 现在的负荷倍数
 * @param {number} input.planHours   现在每天排的小时数
 * @param {number} input.daysLeft    计划还剩多少天
 * @param {string} input.title       计划名
 */
export async function suggestLoad(input) {
  const {
    rate,
    due = 0,
    done = 0,
    daysMissed = 0,
    currentLoad = 1,
    planHours = 0,
    daysLeft = 0,
    title = '',
  } = input;

  // 完全没数据：不给建议，维持现状
  if (!Number.isFinite(rate) || due === 0) {
    return {
      ...suggestByRule({ rate: null, daysMissed, currentLoad }),
      hours: planHours,
    };
  }

  const fallback = () => suggestByRule({ rate, daysMissed, currentLoad });

  let result;
  try {
    result = await chatJSON({
      label: 'load-advisor',
      system: [
        '你在帮一个学生调整每天的学习任务量。',
        '给他的数字都是真实打卡记录算出来的，不要怀疑这些数字，也不要自己重新统计。',
        '你只需要判断：按他最近的实际完成情况，每天的学习量应该调成原来的几倍。',
        '',
        '倍数含义：',
        '- load 是相对"原始计划量"的倍数，1.0 就是原计划，0.7 是七成，1.3 是一点三倍',
        `- 允许范围 ${MIN_LOAD} 到 ${MAX_LOAD}，超出会被截断`,
        '',
        '判断原则：',
        '1. 完成率高（85% 以上）且还有剩余天数，可以小加到 1.05–1.15',
        '2. 完成率 50–85%，基本维持，微调即可',
        '3. 完成率低于 50%，往下调，越低降越多',
        '4. 连续两天以上完全没动，说明排得太满，要明显降下来',
        '5. 计划快结束了（剩余天数少）就别再降，宁可保持压力',
        '6. 一次调整幅度不要超过 40%，用户会受不了',
        '',
        '理由要说人话：不超过 30 个字，说清楚为什么，不要堆术语，不要说"根据数据分析"。',
        '输出 JSON：{"load": 数字, "reason": "理由"}',
      ].join('\n'),
      user: [
        `计划名：${title}`,
        `现在每天排 ${planHours} 小时，还剩 ${daysLeft} 天`,
        `现在负荷倍数：${currentLoad}`,
        '',
        '最近 7 天的情况：',
        `- 到期任务 ${due} 项，完成 ${done} 项，完成率 ${rate}%`,
        `- 连续 ${daysMissed} 天没有完成任何任务`,
      ].join('\n'),
      validate: (obj) => {
        const raw = Number(obj?.load);
        if (!Number.isFinite(raw)) return { ok: false, errors: ['load 必须是数字'] };
        // 一次最多变 40%
        const lo = Math.max(MIN_LOAD, currentLoad * 0.6);
        const hi = Math.min(MAX_LOAD, currentLoad * 1.4);
        const v = Math.min(hi, Math.max(lo, raw));
        const reason = typeof obj?.reason === 'string' ? obj.reason.trim().slice(0, 40) : '';
        return {
          ok: true,
          value: {
            load: clamp(v),
            reason: reason || '按最近的实际完成情况调整。',
            byRule: false,
          },
        };
      },
      mock: () => {
        const r = fallback();
        return { load: r.load, reason: r.reason };
      },
      maxRepair: 1,
    });
  } catch {
    result = fallback();
  }

  // 补上换算出的小时数，界面直接显示
  result.hours = Math.round(planHours * (result.load / (currentLoad || 1)) * 10) / 10;
  return result;
}