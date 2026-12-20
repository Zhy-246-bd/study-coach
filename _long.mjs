import { buildPointList } from "./lib/points.js";
import { expandPlan } from "./lib/expand.js";
const SYL = `第一章 定积分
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
const goal = { title:"t", goal_type:"exam", total_days:60, start_date:"2026-12-18",
  workday_hours:1, weekend_hours:1.5, disabled_weekdays:[7], disabled_dates:[],
  weak_points:["定积分"], ability:3, syllabus:SYL };
const { points } = buildPointList(goal);
const r = expandPlan({ goal, points });
const avail = r.days.filter(d => !d.disabled);
let run = 0, maxRun = 0;
for (const d of avail) { if (d.tasks.length === 0) { run++; maxRun = Math.max(maxRun, run); } else run = 0; }
const lastTask = avail.filter(d => d.tasks.length > 0).pop();
console.log(`60天: ${r.stats.total_hours}/${r.stats.total_capacity}h ${r.stats.utilization}% 空白${r.stats.empty_days} 最长连续空白${maxRun} 末任务日${lastTask?.date}`);
console.log(`  阶段: learn=${r.stats.phases.learn_days} consolidate=${r.stats.phases.consolidate_days} sprint=${r.stats.phases.sprint_days}`);
r.days.filter(d=>!d.disabled).forEach((d,i) => {
  const ts = d.tasks.map(t => t.check_stage!==undefined ? "★检查" : (t.kind==="learn"?"学":t.kind==="practice"?"练":"复")).join(",");
  if (i < 20 || i > avail.length - 15) console.log(`  ${d.date} [${d.phase_name||"-"}] ${d.used_hours}/${d.capacity_hours}  ${ts||"(空)"}`);
});