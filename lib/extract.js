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

/**
 * pdf-parse v2 内部用了 canvas 相关的 Web API（DOMMatrix、Path2D 等）。
 * 浏览器和 Node 24+ 自带，但 Netlify 的函数运行时（Node 22）没有，
 * 直接 import 会抛 "ReferenceError: DOMMatrix is not defined"。
 *
 * 我们只提取文字，不需要真的画图，所以补一个最小实现占位即可。
 * 注意：必须在 import('pdf-parse') 之前执行。
 */
function ensurePdfDeps() {
  const g = globalThis;
  if (typeof g.DOMMatrix !== 'undefined') return;

  // 2D 仿射矩阵。只实现构造和最基本的乘法，
  // 够 pdf.js 解析文本层用；真正绘制才需要完整实现。
  class DOMMatrix {
    constructor(init) {
      const a = Array.isArray(init) ? init : [];
      this.a = a[0] ?? 1;
      this.b = a[1] ?? 0;
      this.c = a[2] ?? 0;
      this.d = a[3] ?? 1;
      this.e = a[4] ?? 0;
      this.f = a[5] ?? 0;
    }

    get is2D() {
      return true;
    }

    get isIdentity() {
      return this.a === 1 && this.b === 0 && this.c === 0 && this.d === 1 && this.e === 0 && this.f === 0;
    }

    multiply(o) {
      const m = new DOMMatrix();
      m.a = this.a * o.a + this.c * o.b;
      m.b = this.b * o.a + this.d * o.b;
      m.c = this.a * o.c + this.c * o.d;
      m.d = this.b * o.c + this.d * o.d;
      m.e = this.a * o.e + this.c * o.f + this.e;
      m.f = this.b * o.e + this.d * o.f + this.f;
      return m;
    }

    translate(x = 0, y = 0) {
      return this.multiply(new DOMMatrix([1, 0, 0, 1, x, y]));
    }

    scale(sx = 1, sy = sx) {
      return this.multiply(new DOMMatrix([sx, 0, 0, sy, 0, 0]));
    }

    invertSelf() {
      const { a, b, c, d, e, f } = this;
      const det = a * d - b * c || 1;
      this.a = d / det;
      this.b = -b / det;
      this.c = -c / det;
      this.d = a / det;
      this.e = (c * f - d * e) / det;
      this.f = (b * e - a * f) / det;
      return this;
    }

    static fromMatrix(o) {
      return new DOMMatrix([o.a, o.b, o.c, o.d, o.e, o.f]);
    }
  }

  if (typeof g.Path2D === 'undefined') {
    class Path2D {
      constructor() {}
      addPath() {}
      moveTo() {}
      lineTo() {}
      bezierCurveTo() {}
      quadraticCurveTo() {}
      closePath() {}
      rect() {}
    }
    g.Path2D = Path2D;
  }

  if (typeof g.ImageData === 'undefined') {
    class ImageData {
      constructor(data, width, height) {
        this.data = data;
        this.width = width;
        this.height = height ?? (width ? data.length / 4 / width : 0);
      }
    }
    g.ImageData = ImageData;
  }

  g.DOMMatrix = DOMMatrix;
}

/**
 * 把 pdfjs 的 worker 指到仓库里那份 lib/pdf.worker.mjs。
 *
 * 为什么需要这一步：pdfjs 默认按模块自己所在的位置推算 worker 路径，
 * 本地开发能算对，但 Netlify 用 esbuild 打包后模块都被平铺到
 * .next/server/chunks/，推算出来的路径根本不存在，PDF 解析直接失败：
 *   Setting up fake worker failed: Cannot find module '.../pdf.worker.mjs'
 *
 * 所以把 worker 复制进 lib/ 一起打包，再在运行时把几个可能的位置挨个试，
 * 哪个存在用哪个。找不到就退回默认行为，至少本地开发不受影响。
 */
async function pointWorkerToBundledCopy(PDFParse) {
  try {
    const { existsSync } = await import('node:fs');
    const { fileURLToPath, pathToFileURL } = await import('node:url');
    const { join, dirname, resolve } = await import('node:path');

    // 当前模块的位置：源码直跑时是 lib/extract.js，打包后是 chunks/xxx.js
    const here = dirname(fileURLToPath(import.meta.url));

    const candidates = [
      join(here, 'pdf.worker.mjs'), // 打包后与 chunk 同目录 / 源码直跑
      join(process.cwd(), 'lib', 'pdf.worker.mjs'), // 部署根目录还带源码时
      join(process.cwd(), '.next', 'server', 'lib', 'pdf.worker.mjs'),
      resolve(here, '..', 'lib', 'pdf.worker.mjs'),
      resolve(here, '..', '..', 'lib', 'pdf.worker.mjs'),
    ];

    const found = candidates.find((p) => {
      try {
        return existsSync(p);
      } catch {
        return false;
      }
    });

    if (found) {
      // Node 下 pdfjs 要 file:// URL；传 Windows 路径会被当成 c: 协议
      PDFParse.setWorker(pathToFileURL(found).href);
    }
  } catch {
    // 任何意外都退回默认，不影响其他功能
  }
}

export async function extractPdf(buffer) {
  ensurePdfDeps();
  // pdf-parse v2 用类式 API
  const { PDFParse } = await import('pdf-parse');

  // pdfjs 默认按模块相对路径找 worker，但 Next/Netlify 打包后会变成
  //   /var/task/.next/server/chunks/pdf.worker.mjs  （不存在）
  // 所以显式指定。pdf.worker.mjs 是复制到 lib/ 下的那份，
  // 跟着代码一起被打包，部署后一定在。
  await pointWorkerToBundledCopy(PDFParse);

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
