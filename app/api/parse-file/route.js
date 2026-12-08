import { getCurrentUser } from '@/lib/auth';
import { extractFromBuffer } from '@/lib/extract';
import { chatJSON } from '@/lib/llm';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_BYTES = 15 * 1024 * 1024;

// 没有可用的结构性线索时：让模型读文本，归纳出章节级大纲
function chunkText(text) {
  const body = String(text || '').trim();
  if (body.length < 20) return [];
  // 短文本一次发完，别切碎（切块太短会漏掉内容）
  if (body.length <= 20000) return [body];

  const parts = 3;
  const size = Math.ceil(body.length / parts);
  const out = [];
  for (let i = 0; i < parts; i += 1) {
    const piece = body.slice(i * size, (i + 1) * size).trim();
    if (piece.length > 200) out.push(piece);
  }
  return out;
}

function validate(data) {
  if (!data || typeof data !== 'object') return { ok: false, errors: ['不是对象'] };
  const topics = Array.isArray(data.topics)
    ? data.topics
        .filter((x) => typeof x === 'string' && x.trim())
        .map((x) => x.trim().slice(0, 30))
        .slice(0, 15)
    : [];
  if (topics.length < 2) return { ok: false, errors: ['topics 至少要 2 条'] };
  return { ok: true, value: { topics } };
}

async function aiOutline(text) {
  const chunks = chunkText(text);
  if (!chunks.length) return [];
  const all = [];

  for (const [i, chunk] of chunks.entries()) {
    try {
      const res = await chatJSON({
        label: `outline-${i}`,
        system: [
          '你在读一份课程课件/教材的文字。',
          '任务：列出这段内容讲了哪些知识点，用于排复习计划。',
          '输出 JSON：{"topics":["知识点1","知识点2"]}',
          '要求：',
          '· 4–10 条，每条是一个可复习的单元（词组，不超过 20 字）',
          '· 用原文里的说法，不要自己发挥',
          '· 不要写"本文介绍了""这部分主要讲"这种描述，只给知识点名',
        ].join('\n'),
        user: `内容片段 ${i + 1}/${chunks.length}：\n\n${chunk}`,
        validate,
        maxRepair: 1,
      });
      all.push(...res.topics);
    } catch (err) {
      console.warn('[outline] 片段失败:', err.message);
    }
  }

  const seen = new Set();
  const merged = [];
  for (const t of all) {
    const key = t.slice(0, 8);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(t);
  }
  return merged.slice(0, 20);
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') {
      return Response.json({ error: '没有收到文件' }, { status: 400 });
    }

    if (file.size > MAX_BYTES) {
      return Response.json({ error: '文件太大（上限 15MB）' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await extractFromBuffer(buffer, file.name || '');

    let { outline, method } = result;

    // 猜不出结构 → AI 读内容归纳
    if (method === 'none') {
      outline = await aiOutline(result.text);
      method = outline.length >= 2 ? 'ai' : 'none';
    }

    if (!outline.length) {
      return Response.json({
        error:
          '这份文件里没读出章节结构，也归纳不出知识点。可以把目录直接粘到大纲框里。',
        textPreview: result.text.slice(0, 300),
      }, { status: 400 });
    }

    return Response.json({
      ok: true,
      method,
      kind: result.kind,
      pages: result.pages,
      hasToc: result.hasToc,
      outline,
      outlineText: outline.join('\n'),
      textPreview: result.text.slice(0, 300),
    });
  } catch (err) {
    return Response.json({ error: err?.message || '解析失败' }, { status: 400 });
  }
}
