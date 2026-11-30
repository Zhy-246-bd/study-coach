import { getPlan, getCheckins, saveReport } from '@/lib/repo';
import { buildWeekStats } from '@/lib/report';
import { generateReport } from '@/lib/generate';
import { getCurrentUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request, { params }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  const { id } = await params;

  try {
    const { weekIndex } = await request.json();
    if (!Number.isInteger(weekIndex) || weekIndex < 1) {
      throw new Error('weekIndex 必须是正整数');
    }

    const record = await getPlan(user.id, id);
    if (!record) {
      return Response.json({ error: '计划不存在' }, { status: 404 });
    }

    const stats = buildWeekStats(record.plan, await getCheckins(id), weekIndex);
    const report = await generateReport(record.plan, stats);

    if (!report.empty) await saveReport(id, weekIndex, stats, report);

    return Response.json({ weekIndex, stats, report });
  } catch (err) {
    return Response.json({ error: err?.message || '生成复盘失败' }, { status: 400 });
  }
}
