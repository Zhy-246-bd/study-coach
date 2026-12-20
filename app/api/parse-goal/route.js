import { getCurrentUser } from '@/lib/auth';
import { chatJSON } from '@/lib/llm';
import { todayISO } from '@/lib/today';
import { parseDate, addDays } from '@/lib/dates';

export const runtime = 'nodejs';
export const maxDuration = 60;

const TYPES = ['exam', 'skill', 'project', 'other'];

function pickType(v) {
  const s = String(v || '').toLowerCase();
  if (TYPES.includes(s)) return s;
  return 'exam';
}

function validate(data) {
  if (!data || typeof data !== 'object') return { ok: false, errors: ['不是对象'] };

  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 16) : '';
  if (title.length < 2) return { ok: false, errors: ['title 至少 2 个字'] };

  const totalDays = Number(data.total_days);
  const days = Number.isFinite(totalDays) ? Math.min(120, Math.max(1, Math.round(totalDays))) : 30;

  const wh = Number(data.workday_hours);
  const workday = Number.isFinite(wh) ? Math.min(8, Math.max(0.2, Math.round(wh * 10) / 10)) : 2;

  const eh = Number(data.weekend_hours);
  const weekend = Number.isFinite(eh) ? Math.min(8, Math.max(0.2, Math.round(eh * 10) / 10)) : workday + 1;

  const weak = Array.isArray(data.weak_points)
    ? data.weak_points.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 20)).slice(0, 5)
    : [];

  return {
    ok: true,
    value: {
      title,
      goal_type: pickType(data.goal_type),
      description: typeof data.description === 'string' ? data.description.trim().slice(0, 120) : '',
      total_days: days,
      workday_hours: workday,
      weekend_hours: weekend,
      weak_points: weak,
      conditions: typeof data.conditions === 'string' ? data.conditions.trim().slice(0, 120) : '',
      syllabus: typeof data.syllabus === 'string' ? data.syllabus.trim().slice(0, 2000) : '',
      exam_date: typeof data.exam_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.exam_date) ? data.exam_date : '',
    },
  };
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const body = await request.json();
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length < 4) return Response.json({ error: '多说两句吧' }, { status: 400 });

    const today = todayISO();

    const result = await chatJSON({
      label: 'parse-goal',
      system: [
        '你是学习计划的助手。从用户的一段话里，提取出做计划需要的信息。',
        '输出 JSON：',
        '{"title":"计划名（≤12字，如「四级备考」「考研数学」）",',
        ' "goal_type":"exam|skill|project|other",',
        ' "description":"目标概述，一句，≤40字",',
        ' "total_days":天数,',
        ' "workday_hours":工作日每天小时, "weekend_hours":周末每天小时,',
        ' "weak_points":["薄弱点1","薄弱点2"],',
        ' "conditions":"他的条件：时间/资料限制/需要避开的，一句，≤60字",',
        ' "syllabus":"他提到的课程章节/教材目录/PPT 标题，原样保留，一行一条；没提就空字符串",',
        ' "exam_date":"YYYY-MM-DD 或 空字符串"}',
        '规则：',
        `· 今天日期是 ${today}。用户提到考试日期/还剩几周，就换算成 exam_date 和 total_days。`,
        '· 用户没说时间，就按 30 天、工作日 2 小时、周末 3 小时。',
        '· 用户说了每天多久，就用他的数字（"每天一小时"→1）。',
        '· 用户没提薄弱点就留空数组，不要编。',
        '· 用户提到时间限制、资料限制，写进 conditions。',
        '· 用户贴了章节/目录/大纲，原样放进 syllabus，不要改写、不要补充。',
        '· 不认识的细节不要瞎填。',
      ].join('\n'),
      user: `用户说：${text}`,
      validate,
      maxRepair: 1,
      mock: () => ({
        title: '新计划',
        goal_type: 'exam',
        description: text.slice(0, 40),
        total_days: 30,
        workday_hours: 2,
        weekend_hours: 3,
        weak_points: [],
        exam_date: '',
      }),
    });

    // 有考试日期就以它为准
    let totalDays = result.total_days;
    if (result.exam_date) {
      const diff = Math.round(
        (parseDate(result.exam_date).getTime() - parseDate(today).getTime()) / 86400000,
      );
      if (diff >= 1) totalDays = Math.min(120, diff);
    }

    return Response.json({
      ...result,
      total_days: totalDays,
      start_date: today,
      raw: text,
      _preview_end: addDays(parseDate(today), totalDays - 1) ? undefined : undefined,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '识别失败' }, { status: 400 });
  }
}
