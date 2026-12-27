import { durationHint } from './duration-history.js';

// 三个 Prompt 单独成文件：答辩时要展示的"我写的东西"就是这里。
// 原则：每一步只让模型做一件小事，且必须输出 JSON。

const GOAL_TYPE_CN = {
  exam: '考试类（期末、考研、考证）',
  skill: '技能类（学一门语言、工具、乐器）',
  cert: '认证类（需要刷题和模考）',
  project: '项目类（有明确交付物）',
  other: '其他',
};

const METHOD_HINT = {
  exam: '查漏补缺、模拟冲刺、复盘调整',
  skill: '基础入门、实战练习、作品输出',
  cert: '知识梳理、刷题强化、模考冲刺',
  project: '需求拆解、核心实现、联调交付',
  other: '准备、推进、收尾',
};

export function phasesPrompt(goal, availableDays) {
  return `你是学习规划专家。请把下面的目标划分为 2–4 个**连续**的执行阶段。

【目标信息】
- 类型：${GOAL_TYPE_CN[goal.goal_type]}
- 标题：${goal.title}
- 详情：${goal.description || '（未填写）'}
- 总跨度：${goal.total_days} 天，其中可用学习日 ${availableDays} 天
- 每天可用：工作日 ${goal.workday_hours} 小时 / 周末 ${goal.weekend_hours} 小时
- 薄弱点：${goal.weak_points.length ? goal.weak_points.join('、') : '（未填写）'}
- 用户条件/偏好：${goal.conditions || '（未填写）'}
- 自评能力：${goal.ability}/5
- 课程大纲/资料：${goal.syllabus ? `\n${goal.syllabus}` : '（用户没有提供，你不知道这门课具体教什么）'}

【方法论参考】
这类目标通常按「${METHOD_HINT[goal.goal_type]}」划分，但请根据上面的薄弱点和天数调整，不要照抄比例。

【硬约束】
1. 阶段数必须是 2–4 个
2. weight 之和必须等于 100
3. 每个阶段至少 3 天（可用学习日共 ${availableDays} 天）
4. task_types 是 1–5 个短标签，用于后面生成具体任务
5. 阶段名不超过 8 个字
6. 如果填了「用户条件/偏好」，阶段划分必须贴着它来；条件里排除的东西一律不要出现
7. **如果提供了「课程大纲/资料」，阶段必须按大纲里的真实章节/知识点划分，阶段名尽量用大纲里的原词**
8. **如果没提供大纲，不要编造具体章节名**，用通用手法（过知识点、刷题、模拟）划分阶段

只输出 JSON，不要任何解释、不要 markdown 代码块：
{"phases":[{"phase_name":"查漏补缺","weight":60,"task_types":["专项突破","错题重做"]}]}`;
}

export function templatePrompt(goal, phase, phaseDays, history = null) {
  const perDay = phaseDays > 0
    ? Math.round(((goal.workday_hours + goal.weekend_hours) / 2) * 0.7 * 10) / 10
    : 2;

  const paceHint = history ? durationHint(history) : '';

  return `你要为学习计划的「${phase.phase_name}」阶段设计一个**一周节奏模板**。

【阶段信息】
- 目标：${goal.title}（${GOAL_TYPE_CN[goal.goal_type]}）
- 详情：${goal.description || '（未填写）'}
- 阶段任务类型：${phase.task_types.join('、')}
- 用户薄弱点：${goal.weak_points.length ? goal.weak_points.join('、') : '（未填写）'}
- 用户条件/偏好：${goal.conditions || '（未填写）'}
- 自评能力：${goal.ability}/5（越低，任务要越细）
- 该阶段可用天数：${phaseDays} 天
- 课程大纲/资料：${goal.syllabus ? `\n${goal.syllabus}` : '（用户没有提供，不要编造具体章节名）'}
${paceHint}

【设计原则】
- 模板描述的是"一个周期内的学习节奏"，不是具体日期
- 每天 1–4 个任务，单个任务 0.5–4.0 小时
- 同一天任务总时长控制在 ${perDay} 小时左右（不要超过）
- 薄弱点相关任务优先级给 high
- 任务内容要具体到"做什么"，不要写"复习高数"这种空话
- **任务里出现的章节名/知识点名必须来自上面的「课程大纲/资料」**；没有大纲就用通用动作（背单词、刷真题、过讲义），不许编章节

【任务必须标注类型 kind，三类按顺序出现】
- learn（学）：看讲义/教材/视频，第一次接触某个知识点。**新知识点第一次出现必须是 learn**
- practice（练）：围绕刚学过的内容做题巩固，由易到难
- review（复盘）：整理错题、总结方法、查漏补缺

铁律：
- 不允许一整天全是 practice 或 review。每天至少要有一个 learn，除非这个阶段确实已经到了最后的纯模考冲刺
- 没学过就直接上题是无效的：题目前面必须出现过对应的 learn
- 一个知识点通常的节奏是 learn → practice → 隔天 review，不要跳步
- 复盘类任务不要占满一天，它是收尾不是主体

【粒度要求】
- 大纲里同时有大章（3.1）和小节（3.1.1）时，**优先用大章当一天的单元**，小节放进任务明细里，不要出现「3.1.1」这种碎任务

【硬约束】
1. cycle_days 是 4–6 的整数
2. days 数组长度必须等于 cycle_days
3. priority 只能是 high / medium / low
4. kind 只能是 learn / practice / review
5. content 不超过 30 个字

只输出 JSON，不要任何解释、不要 markdown 代码块：
{"cycle_days":5,"days":[{"tasks":[{"content":"定积分换元法·看第 5 章讲义","kind":"learn","estimated_hours":1,"priority":"high"},{"content":"换元法基础题 10 道","kind":"practice","estimated_hours":1.5,"priority":"high"},{"content":"整理昨天错题","kind":"review","estimated_hours":0.5,"priority":"low"}]}]}`;
}

export function detailsPrompt(goal, day) {
  const list = day.tasks.map((t, i) => `${i + 1}. ${t.content}（${t.estimated_hours}h，${t.priority}）`).join('\n');

  return `为下面这一天里的每个任务补充执行要点。

【背景】
- 目标：${goal.title}
- 日期：${day.date}（${day.weekday_cn}）
- 阶段：${day.phase_name}
- 用户薄弱点：${goal.weak_points.length ? goal.weak_points.join('、') : '（未填写）'}
- 用户条件/偏好：${goal.conditions || '（未填写）'}
- 课程大纲/资料：${goal.syllabus ? `\n${goal.syllabus}` : '（用户没有提供，不要编造具体章节名）'}

【当天的任务】
${list}

【要求】
- 每个任务给 1–3 条具体执行要点（怎么做，不是为什么做）
- 给 0–2 条资源类型建议（如"教材第 5 章例题""B 站 10 分钟讲解视频"）
- 如果有前置依赖，写一句；没有就留空字符串
- content 必须原样回填任务内容

只输出 JSON，不要任何解释、不要 markdown 代码块：
{"tasks":[{"content":"定积分换元法专项 20 题","points":["先做 5 道基础题找手感","错题标注卡在哪一步"],"resources":["教材第 5 章例题"],"prereq":""}]}`;
}

// 周报复盘：把已经算好的数字交给模型解释，不让它自己算
export function reportPrompt(goal, stats) {
  const phaseLines =
    stats.by_phase.map((p) => `- ${p.phase}：${p.done}/${p.tasks}（${Math.round(p.rate * 100)}%）`).join('\n') ||
    '-（无）';
  const weekdayLines =
    stats.by_weekday.map((w) => `${w.weekday} ${w.done}/${w.tasks}`).join('；') || '（无）';

  return `你是学习教练。请根据下面这一周的真实执行数据，写一份复盘。

【目标】
${goal.title}（${GOAL_TYPE_CN[goal.goal_type]}）
${goal.description || '（未填写）'}
薄弱点：${goal.weak_points.length ? goal.weak_points.join('、') : '（未填写）'}

【本周数据】第 ${stats.week_index} 周（${stats.week_start} ~ ${stats.week_end}）
- 到期任务：${stats.due_tasks} 个
- 完成 ${stats.done} 个（${Math.round(stats.completion_rate * 100)}%），跳过 ${stats.skipped} 个，推迟 ${stats.pushed} 个，未标记 ${stats.untouched} 个
- 计划时长 ${stats.planned_hours} 小时，实际完成 ${stats.done_hours} 小时
- 连续未完成最长 ${stats.longest_miss_streak} 天
- 分阶段：
${phaseLines}
- 分星期：${weekdayLines}
- 注意：上面没有的数字就是没有数据，不要写 "undefined" 或编造分星期数据；缺失时直接说该周没有分星期统计。

【要求】
1. summary：2–3 句。先说事实（完成率等数字），再说判断，不要空话。
2. findings：2–4 条具体发现。必须引用上面的数字或某个具体任务类型，不要泛泛而谈。
3. adjustments：1–3 条下周可执行的调整，要具体到"改成什么"，不要写"继续努力"。
4. encouragement：一句话，基于数据说，不要鸡汤。
5. 完成率低时，先判断是"任务排太满"还是"执行没到位"——两者的建议完全不同。
6. action：一个可执行的动作，系统会照着它自动重排剩余计划。
   - 判定"排太满"时给 {"type":"scale_load","factor":0.7,"reason":"一句原因"}，factor 取 0.5–1.2
   - 判定"执行没到位"或完成率已经不错时，action 给 null（不要瞎调）
   - factor 的含义是把每个任务的预估时长乘以这个系数，0.7 就是"任务量减三成"

只输出 JSON，不要任何解释、不要 markdown 代码块：
{"summary":"","findings":["",""],"adjustments":["",""],"encouragement":"","action":{"type":"scale_load","factor":0.7,"reason":""} 或 null}`;
}
