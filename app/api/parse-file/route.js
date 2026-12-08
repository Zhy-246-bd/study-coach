import { getCurrentUser } from '@/lib/auth';
import { extractFromBuffer } from '@/lib/extract';
import { chatJSON } from '@/lib/llm';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_FILES = 20;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024; // 40MB 总量

function chunkText(text) {
  const body = String(text || '').trim();
  if (body.length < 20) return [];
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
          '要求：4–10 条，每条是一个可复习的单元（不超过 20 字），用原文说法。',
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
  return all;
}

/** 归一化：去掉行首编号和空白，用于去重 */
function normalize(line) {
  return String(line || '')
    .replace(/^[\s\d一二三四五六七八九十.、．:：)）]+/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export async function POST(request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: '请先登录' }, { status: 401 });

  try {
    const form = await request.formData();
    const files = form.getAll('file').filter((f) => typeof f !== 'string');

    if (!files.length) return Response.json({ error: '没有收到文件' }, { status: 400 });
    if (files.length > MAX_FILES) {
      return Response.json({ error: `一次最多 ${MAX_FILES} 个文件` }, { status: 400 });
    }

    const total = files.reduce((s, f) => s + (f.size || 0), 0);
    if (total > MAX_TOTAL_BYTES) {
      return Response.json({ error: '文件总量太大（上限 40MB）' }, { status: 400 });
    }

    const results = [];

    for (const file of files) {
      const name = file.name || '未命名';
      try {
        const buffer = Buffer.from(await file.arrayBuffer());
        const parsed = await extractFromBuffer(buffer, name);

        let { outline, method } = parsed;
        if (method === 'none') {
          outline = await aiOutline(parsed.text);
          method = outline.length >= 2 ? 'ai' : 'none';
        }

        results.push({
          name,
          ok: outline.length > 0,
          pages: parsed.pages,
          method,
          outline,
        });
      } catch (err) {
        results.push({ name, ok: false, pages: 0, method: 'error', outline: [], error: err.message });
      }
    }

    // 合并 + 跨文件去重，保持上传顺序
    const seen = new Set();
    const merged = [];
    for (const r of results) {
      for (const line of r.outline) {
        const key = normalize(line).slice(0, 12);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(line);
      }
    }

    if (!merged.length) {
      return Response.json(
        {
          error:
            '都没读出章节结构。如果课件是扫描版/纯图片，可以把目录直接粘到大纲框里。',
          files: results.map(({ name, ok, outline, error }) => ({ name, ok, outline, error })),
        },
        { status: 400 },
      );
    }

    return Response.json({
      ok: true,
      files: results.map(({ name, ok, pages, method, outline, error }) => ({
        name,
        ok,
        pages,
        method,
        outline: outline.slice(0, 40),
        error,
      })),
      outline: merged,
      outlineText: merged.join('\n'),
      count: merged.length,
    });
  } catch (err) {
    return Response.json({ error: err?.message || '解析失败' }, { status: 400 });
  }
}
