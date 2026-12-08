// 从课件/教材里把文本抠出来，并尽量猜出结构。
// 原则：解析在本地做（快、不花钱）；猜不出结构才交给 AI 归纳。

import AdmZip from 'adm-zip';

const MAX_TEXT = 60000; // 送给后续步骤的文本上限

function clean(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .trim();
}

/* ---------------- PPTX ---------------- */

export function extractPptx(buffer) {
  const zip = new AdmZip(buffer);
  const entries = zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    .sort((a, b) => {
      const na = Number(a.entryName.match(/slide(\d+)\.xml/)[1]);
      const nb = Number(b.entryName.match(/slide(\d+)\.xml/)[1]);
      return na - nb;
    });

  const slides = entries.map((e, i) => {
    const xml = e.getData().toString('utf8');
    const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) =>
      m[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"'),
    );
    const lines = runs.map(clean).filter(Boolean);
    return { index: i + 1, lines };
  });

  return { kind: 'pptx', slides };
}

/* ---------------- PDF ---------------- */

export async function extractPdf(buffer) {
  // pdf-parse v2 用类式 API
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: buffer });

  let text = '';
  let pages = 0;
  try {
    const result = await parser.getText();
    text = String(result.text || '');
    pages = result.total ?? result.pages?.length ?? 0;
  } finally {
    await parser.destroy?.();
  }

  const lines = text
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean);

  return { kind: 'pdf', pages, lines };
}

/* ---------------- 结构化线索 ---------------- */

const HEADING_PATTERNS = [
  /^第\s*[一二三四五六七八九十百零0-9]+\s*[章节讲部]\s*[、.．:：]?\s*\S+/,
  /^[一二三四五六七八九十]+\s*[、.．]\s*\S+/,
  /^\d+\s*[、.．]\s*\S+/,
  /^\d+(\.\d+){1,3}\s+\S+/,
  /^(chapter|unit|part|lesson)\s*\d+/i,
  /^(绪论|引言|导论|概述|总结|复习|习题|结语|参考文献|目录)/,
];

// 目录页的特征词
const TOC_WORDS = ['目录', '目 录', 'contents', 'content', '课程大纲', '教学大纲', '本章内容', '学习目标'];

export function looksLikeToc(line) {
  const s = line.toLowerCase();
  return TOC_WORDS.some((w) => s.includes(w));
}

// 强特征：出现就基本能断定是标题
const STRONG_HEADING = [
  /^第\s*[一二三四五六七八九十百零0-9]+\s*[章节讲部]/,
  /^(chapter|unit|part|lesson)\s*\d+/i,
  /^\d+(\.\d+){1,3}\s+\S+/,
];

/** 明显不是章节名的行：图表刻度、页脚页码、百分比、纯符号 */
export function looksLikeJunk(line) {
  const s = line.trim();
  if (s.length < 2) return true;

  // 纯数字/小数/百分比/符号：图表坐标轴刻度（28.20、3.57%、0）
  if (/^[\d\s.,%+\-—~/]+$/.test(s)) return true;

  // 以百分比开头的图表标注：3.57% ResNet 在 ImageNet...
  if (/^\d+(\.\d+)?\s*%/.test(s)) return true;

  // 页脚页码：-- 28 of 78 --、第 12 页、12/78
  if (/^-{0,2}\s*\d+\s*(of|\/)\s*\d+\s*-{0,2}$/i.test(s)) return true;
  if (/^第\s*\d+\s*页$/.test(s)) return true;

  // 至少要有 2 个中文或字母，否则不成词
  const words = s.replace(/[^\u4e00-\u9fa5a-zA-Z]/g, '');
  return words.length < 2;
}

export function guessOutline(lines) {
  const heads = [];
  for (const line of lines) {
    if (looksLikeJunk(line)) continue;
    const strong = STRONG_HEADING.some((re) => re.test(line));
    // 强特征允许长一点（英文标题常常 40+ 字符），弱特征仍然限长
    if (line.length > (strong ? 90 : 40)) continue;
    if (looksLikeToc(line) && line.length <= 6) continue; // "目录"本身不算一节
    if (HEADING_PATTERNS.some((re) => re.test(line))) {
      if (!heads.includes(line)) heads.push(line);
    }
    if (heads.length >= 40) break;
  }
  return heads;
}

/* ---------------- PPT 的"没有目录"兜底 ---------------- */

// 每一页的第一行通常就是标题
export function slideTitles(slides) {
  const titles = [];
  for (const s of slides) {
    const first = s.lines[0];
    if (!first) continue;
    if (first.length > 30) continue;
    if (looksLikeJunk(first)) continue;
    if (looksLikeToc(first) && first.length <= 6) continue;
    if (!titles.includes(first)) titles.push(first);
  }
  return titles;
}

/* ---------------- 组装 ---------------- */

export async function extractFromBuffer(buffer, fileName = '') {
  const name = fileName.toLowerCase();

  let parsed;
  if (name.endsWith('.pptx')) parsed = extractPptx(buffer);
  else if (name.endsWith('.pdf')) parsed = await extractPdf(buffer);
  else throw new Error('只支持 .pptx 和 .pdf');

  const lines =
    parsed.kind === 'pptx' ? parsed.slides.flatMap((s) => s.lines) : parsed.lines;

  if (!lines.length) {
    throw new Error(
      '这份文件里没有可提取的文字。如果是扫描版 PDF 或纯图片 PPT，需要手动把目录粘进来。',
    );
  }

  const text = lines.join('\n').slice(0, MAX_TEXT);

  // ① 结构性线索
  let outline = guessOutline(lines);
  let method = 'heading';

  // ② PPT：用每页第一行当标题
  if (outline.length < 2 && parsed.kind === 'pptx') {
    const titles = slideTitles(parsed.slides).filter((t) => t.length >= 2);
    if (titles.length >= 2) {
      outline = titles.slice(0, 40);
      method = 'slide-title';
    }
  }

  return {
    kind: parsed.kind,
    pages: parsed.kind === 'pdf' ? parsed.pages : parsed.slides.length,
    text,
    outline,
    method: outline.length >= 2 ? method : 'none', // none → 需要 AI 归纳
    hasToc: lines.some(looksLikeToc),
  };
}
