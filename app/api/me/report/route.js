import { getCurrentUser } from '@/lib/auth';
import { all } from '@/lib/db';
import { getSettings } from '@/lib/user-settings';
import { listMemories } from '@/lib/pet-memory';
import { buildProfileStats } from '@/lib/profile-stats';
import { buildReportSummary } from '@/lib/report-ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * GET /api/me/report
 *
 * 学习报告（HTML）——给人看的版本：概览卡片 + 学习日历热力图 +
 * 最近 14 天柱状图 + 各计划完成度条 + 卷卷记忆摘要。
 * 支持浏览器直接查看，Ctrl+P 可存 PDF。
 *
 * 原始 JSON 数据仍在 /api/me/export。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const [stats, settings, memories, plans] = await Promise.all([
      buildProfileStats(user.id).catch(() => null),
      getSettings(user.id).catch(() => ({})),
      listMemories(user.id).catch(() => []),
      all(
        `SELECT id, title, plan, created_at FROM goals WHERE user_id = ? AND archived_at IS NULL ORDER BY created_at`,
        [user.id],
      ).catch(() => []),
    ]);

    const summary = await buildReportSummary(stats, memories).catch(() => null);

    const html = renderReport({ user, stats, settings, memories, plans, summary });

    const today = stats?.today || new Date().toISOString().slice(0, 10);
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        // 以附件下载时也能直接保存；浏览器里打开则直接看
        'Content-Disposition': `inline; filename="study-coach-report-${today}.html"`,
      },
    });
  } catch (err) {
    return Response.json({ error: err?.message || '生成报告失败' }, { status: 500 });
  }
}

/* ---------------- 渲染 ---------------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtHours(minutes) {
  const m = Number(minutes) || 0;
  if (m >= 60) return `${(m / 60).toFixed(1)} 小时`;
  return `${Math.round(m)} 分钟`;
}

function heatColor(minutes) {
  const m = Number(minutes) || 0;
  if (m <= 0) return '#f1efe8';
  if (m < 20) return '#d6e4d2';
  if (m < 45) return '#b3d0ac';
  if (m < 90) return '#83b081';
  if (m < 150) return '#5a8f6e';
  return '#3b6b4d';
}

function renderReport({ user, stats, settings, memories, plans, summary }) {
  const s = stats || {};
  const learning = s.learning || {};
  const tasks = s.tasks || {};
  const calendar = s.calendar || {};
  const weeks = s.weeks || [];
  const trend = s.trend || [];
  const planSummaries = s.planSummaries || [];
  const today = s.today || '';
  const name = user.nickname || user.username || '同学';

  // ---- 12 周热力图（按周列）----
  const heatCells = weeks
    .map((d) => {
      const label = d.date.slice(5);
      const h = fmtHours(d.minutes);
      return `<div class="heat-cell" style="background:${heatColor(d.minutes)}" title="${esc(d.date)} · ${esc(h)}"></div>`;
    })
    .join('');

  // ---- 最近 14 天柱状图（从 calendar 取）----
  const days14 = [];
  {
    let dt = new Date(today || new Date().toISOString().slice(0, 10));
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(dt.getTime() - i * 86400000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days14.push({ date: key, minutes: Number(calendar[key]) || 0 });
    }
  }
  const maxDay = Math.max(1, ...days14.map((d) => d.minutes));
  const bars = days14
    .map((d) => {
      const h = Math.max(2, Math.round((d.minutes / maxDay) * 120));
      const label = d.date.slice(5).replace('-', '/');
      return `<div class="bar-col" title="${esc(d.date)} · ${esc(fmtHours(d.minutes))}">
        <div class="bar-value">${d.minutes >= 60 ? (d.minutes / 60).toFixed(1) + 'h' : d.minutes + 'm'}</div>
        <div class="bar" style="height:${h}px"></div>
        <div class="bar-label">${esc(label)}</div>
      </div>`;
    })
    .join('');

  // ---- 计划完成度条 ----
  const planBars = planSummaries
    .map((p) => {
      const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
      return `<div class="plan-row">
        <div class="plan-name">${esc(p.title)}</div>
        <div class="plan-bar"><span style="width:${pct}%"></span></div>
        <div class="plan-pct">${esc(p.done)}/${esc(p.total)} · ${pct}%</div>
      </div>`;
    })
    .join('');

  // ---- 卷卷记忆 ----
  const memByKind = { weak: [], pattern: [], goal: [], preference: [] };
  for (const m of memories || []) {
    const k = memByKind[m.kind] ? m.kind : 'preference';
    memByKind[k].push(m);
  }
  const kindName = { weak: '薄弱点', pattern: '习惯', goal: '目标', preference: '偏好' };
  const memBlocks = Object.entries(memByKind)
    .filter(([, arr]) => arr.length)
    .map(
      ([k, arr]) =>
        `<div class="mem-group"><span class="mem-kind">${kindName[k]}</span>${arr
          .map((m) => `<span class="mem-chip">${esc(m.text)}</span>`)
          .join('')}</div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>学习报告 · ${esc(name)} · ${esc(today)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 20px 60px; background: #f7f6f2; color: #1f251f;
    font-family: -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif; }
  .wrap { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  .sub { color: #5d665d; font-size: 13px; margin-bottom: 20px; }
  .cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 18px; }
  @media (min-width: 620px) { .cards { grid-template-columns: repeat(4, 1fr); } }
  .card { background: #fff; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
  .card .k { font-size: 12px; color: #5d665d; }
  .card .v { font-size: 20px; font-weight: 700; margin-top: 4px; white-space: nowrap; }
  .card .v small { font-size: 13px; font-weight: 500; color: #5d665d; }
  .panel { background: #fff; border-radius: 14px; padding: 16px 18px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
  .panel h2 { font-size: 15px; margin: 0 0 12px; }
  .heat-wrap { display: flex; gap: 4px; align-items: flex-start; }
  .heat-grid { display: grid; grid-auto-flow: column; grid-template-rows: repeat(7, 13px); gap: 3px; }
  .heat-cell { width: 13px; height: 13px; border-radius: 3px; }
  .heat-legend { display: flex; gap: 6px; align-items: center; font-size: 11px; color: #5d665d; margin-top: 8px; }
  .heat-legend i { width: 11px; height: 11px; border-radius: 2px; display: inline-block; }
  .bars { display: flex; gap: 5px; align-items: flex-end; height: 180px; padding-top: 18px; overflow-x: auto; }
  .bars::-webkit-scrollbar { height: 6px; }
  .bar-col { flex: 1 0 18px; min-width: 18px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; }
  .bar { width: 78%; background: #5a8f6e; border-radius: 4px 4px 0 0; min-height: 2px; }
  .bar-value { font-size: 9px; color: #5d665d; }
  .bar-label { font-size: 9px; color: #8a938a; }
  .plan-row { display: flex; align-items: center; gap: 10px; padding: 5px 0; }
  .plan-name { width: 150px; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .plan-bar { flex: 1; height: 8px; border-radius: 999px; background: #eee7db; overflow: hidden; }
  .plan-bar span { display: block; height: 100%; background: #5a8f6e; border-radius: 999px; }
  .plan-pct { width: 110px; text-align: right; font-size: 12px; color: #5d665d; }
  .ai-summary { font-size: 14px; line-height: 1.7; color: #1f251f; }
  .ai-list { margin-top: 10px; font-size: 13px; }
  .ai-list b { color: #3b6249; }
  .ai-list ul { margin: 4px 0 0; padding-left: 18px; line-height: 1.7; }
  .ai-source { margin-top: 10px; font-size: 11px; color: #8a938a; }
  .mem-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
  .mem-kind { font-size: 11px; font-weight: 600; color: #3b6249; background: #e2ede5; border-radius: 999px; padding: 2px 9px; }
  .mem-chip { font-size: 12px; background: #f5f2ea; border-radius: 999px; padding: 3px 10px; }
  .today-line { font-size: 13px; color: #5d665d; }
  .footer { font-size: 11px; color: #8a938a; margin-top: 22px; }
  @media print {
    body { background: #fff; padding: 0; }
    .panel, .card { box-shadow: none; border: 1px solid #e5e0d6; }
  }
</style>
</head>
<body>
<div class="wrap">
  <h1>学习报告</h1>
  <div class="sub">${esc(name)} · 生成于 ${esc(today)} · 卷卷伴学</div>

  <div class="cards">
    <div class="card"><div class="k">累计学习</div><div class="v">${esc(fmtHours(learning.totalMinutes))}</div></div>
    <div class="card"><div class="k">完成任务</div><div class="v">${esc(tasks.done ?? 0)}<small>/${esc(tasks.total ?? 0)}</small></div></div>
    <div class="card"><div class="k">连续学习</div><div class="v">${esc(s.streak ?? 0)}<small> 天</small></div></div>
    <div class="card"><div class="k">有学习</div><div class="v">${esc(learning.activeDays ?? 0)}<small> 天</small></div></div>
  </div>

  <div class="panel">
    <h2>今日 / 本周</h2>
    <div class="today-line">今日：完成 ${esc(tasks.todayDone ?? 0)}/${esc(tasks.todayTotal ?? 0)} 项 · 近 7 天完成 ${esc(tasks.weekDone ?? 0)} 项</div>
  </div>

  ${summary ? `<div class="panel">
    <h2>AI 小结</h2>
    <div class="ai-summary">${esc(summary.summary)}</div>
    ${summary.highlights && summary.highlights.length ? `<div class="ai-list"><b>做得好</b><ul>${summary.highlights.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${summary.suggestions && summary.suggestions.length ? `<div class="ai-list"><b>下一步</b><ul>${summary.suggestions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="ai-source">${summary.source === 'ai' ? '由 AI 生成' : 'AI 不可用时的规则小结'}</div>
  </div>` : ''}

  <div class="panel">
    <h2>学习日历（最近 8 周）</h2>
    <div class="heat-wrap"><div class="heat-grid">${heatCells}</div></div>
    <div class="heat-legend">
      少 <i style="background:#f1efe8"></i><i style="background:#d6e4d2"></i><i style="background:#b3d0ac"></i>
      <i style="background:#83b081"></i><i style="background:#5a8f6e"></i><i style="background:#3b6b4d"></i> 多
    </div>
  </div>

  <div class="panel">
    <h2>最近 14 天学习时长</h2>
    <div class="bars">${bars}</div>
  </div>

  <div class="panel">
    <h2>各计划完成度</h2>
    ${planBars || '<div class="today-line">还没有计划</div>'}
  </div>

  <div class="panel">
    <h2>卷卷记住的</h2>
    ${memBlocks || '<div class="today-line">卷卷还没有记住什么</div>'}
  </div>

  <div class="footer">此报告由卷卷伴学生成 · 原始数据可在设置里用「导出学习记录（JSON）」获取</div>
</div>
</body>
</html>`;
}
