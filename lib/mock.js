// 规则模板：没有 API key 时的替代品，也是 AI 失败时的降级方案。
// 用固定种子的伪随机，保证同一个目标每次跑出来一样，方便测试复现。

const PHASE_PLANS = {
  exam: [
    { phase_name: '查漏补缺', weight: 60, task_types: ['专项突破', '错题重做'] },
    { phase_name: '模拟冲刺', weight: 25, task_types: ['限时套卷', '错题回看'] },
    { phase_name: '复盘调整', weight: 15, task_types: ['全真模拟', '错题整理'] },
  ],
  skill: [
    { phase_name: '基础入门', weight: 40, task_types: ['概念学习', '跟做练习'] },
    { phase_name: '实战练习', weight: 40, task_types: ['独立作业', '项目片段'] },
    { phase_name: '作品输出', weight: 20, task_types: ['完整作品', '复盘打磨'] },
  ],
  cert: [
    { phase_name: '知识梳理', weight: 50, task_types: ['过教材', '做笔记'] },
    { phase_name: '刷题强化', weight: 35, task_types: ['章节题', '错题本'] },
    { phase_name: '模考冲刺', weight: 15, task_types: ['整套模考', '计时训练'] },
  ],
  project: [
    { phase_name: '需求拆解', weight: 20, task_types: ['调研', '拆任务'] },
    { phase_name: '核心实现', weight: 50, task_types: ['写代码', '联调'] },
    { phase_name: '交付收尾', weight: 30, task_types: ['测试', '写文档'] },
  ],
  other: [
    { phase_name: '准备', weight: 30, task_types: ['收集资料', '定框架'] },
    { phase_name: '推进', weight: 50, task_types: ['执行', '阶段检查'] },
    { phase_name: '收尾', weight: 20, task_types: ['整理', '复盘'] },
  ],
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeMockPhases(goal, availableDays) {
  const base = PHASE_PLANS[goal.goal_type] ?? PHASE_PLANS.other;

  // 可用天数不够就减阶段，保证每阶段至少 3 天
  const maxPhases = Math.max(2, Math.floor(availableDays / 3));
  const list = base.slice(0, Math.min(base.length, maxPhases));

  const sum = list.reduce((s, p) => s + p.weight, 0);
  return {
    phases: list.map((p) => ({
      ...p,
      weight: Math.round((p.weight * 100 / sum) * 100) / 100,
    })),
  };
}

export function makeMockTemplate(phase, goal) {
  const random = rng(hash(`${phase.phase_name}|${goal.title}`));
  const cycleDays = 5;
  const hourPool = [0.5, 1, 1.5];
  const qualifiers = ['基础', '错题', '提速', '综合', '复盘'];
  // 学习类型也要按 learn → practice → review 的节奏出现，
  // 否则降级出来的计划会全是"复盘错题"。
  const kindCycle = ['learn', 'practice', 'practice', 'review', 'learn', 'practice', 'review'];
  let seq = 0;

  const days = [];
  for (let d = 0; d < cycleDays; d++) {
    const taskCount = 2 + (random() < 0.25 ? 1 : 0); // 2 个，偶尔 3 个
    const tasks = [];
    for (let k = 0; k < taskCount; k++) {
      const type = phase.task_types[(d + k) % phase.task_types.length];
      const topic = goal.weak_points.length
        ? goal.weak_points[(d + k) % goal.weak_points.length]
        : goal.title;
      // 每天的第一个任务固定是「学」，保证有新内容输入
      const kind = k === 0 ? 'learn' : kindCycle[(d + k) % kindCycle.length];
      tasks.push({
        content: `${type}·${topic}·${qualifiers[seq++ % qualifiers.length]}`.slice(0, 28),
        kind,
        estimated_hours: hourPool[Math.floor(random() * hourPool.length)],
        priority: k === 0 ? 'high' : 'medium',
      });
    }
    days.push({ tasks });
  }

  return { cycle_days: cycleDays, days };
}

export function makeMockDetails(day) {
  return day.tasks.map((t) => {
    const topic = t.content.includes('·') ? t.content.split('·').pop() : t.content;
    return {
      content: t.content,
      points: [
        `先花 5 分钟回顾「${topic}」的核心定义或公式`,
        '做完立刻标注卡住的那一步，不要回头重做',
      ],
      resources: ['教材对应章节例题'],
      prereq: '',
    };
  });
}

// 规则版复盘：没有 key 或模型失败时的兜底，也用来验证 UI
export function makeMockReport(stats) {
  if (stats.due_tasks === 0) {
    return {
      summary: '这一周还没有到期任务，暂时没有可复盘的数据。',
      findings: ['本周没有到期的打卡记录。'],
      adjustments: ['先按计划完成几天，再来生成复盘。'],
      encouragement: '',
    };
  }

  const pct = Math.round(stats.completion_rate * 100);
  const findings = [`本周到期 ${stats.due_tasks} 个任务，完成 ${stats.done} 个，完成率 ${pct}%。`];

  const worst = [...stats.by_phase].sort((a, b) => a.rate - b.rate)[0];
  if (worst && worst.rate < 0.6) {
    findings.push(`「${worst.phase}」只有 ${Math.round(worst.rate * 100)}% 完成，是本周最弱的一环。`);
  }

  if (stats.skipped > 0) {
    findings.push(`跳过 ${stats.skipped} 个任务，跳过率 ${Math.round(stats.skip_rate * 100)}%。`);
  }
  if (stats.longest_miss_streak >= 2) {
    findings.push(`最长连续 ${stats.longest_miss_streak} 天没有完成任何任务。`);
  }

  const adjustments = [];
  if (pct < 50) adjustments.push('把每天的任务量下调约三分之一，先保证能完成。');
  else if (pct < 80) adjustments.push('任务量不变，把最难的那一项挪到精力最好的时段。');
  else adjustments.push('完成率不错，下周给薄弱点多加 30 分钟。');

  if (stats.skipped > stats.done) {
    adjustments.push('被跳过的任务改成更小的颗粒度，比如把"做 10 题"拆成"做 5 题"。');
  }

  return {
    summary: `本周到期 ${stats.due_tasks} 个任务，完成 ${stats.done} 个（${pct}%）。${
      pct < 60 ? '整体偏慢，更像是排得太满，而不是不想做。' : '节奏基本跟上了。'
    }`,
    findings: findings.slice(0, 4),
    adjustments: adjustments.slice(0, 3),
    encouragement:
      pct >= 80 ? '保持这个节奏，下周把薄弱点再压一压。' : '先把每天的最小任务做完，比一次做很多更有用。',
    action:
      pct < 80
        ? {
            type: 'scale_load',
            factor: pct < 50 ? 0.7 : 0.9,
            reason: `完成率 ${pct}%，任务量偏大，建议减负后重排。`,
          }
        : null,
  };
}
