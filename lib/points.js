// 大纲 → 知识点清单。
//
// 这一版修的：
//   1. 30 章大纲只留 24 章，最后 6 章被 slice 悄悄丢掉 → 不再截断
//   2. 无编号英文大纲（Variables and Types / Loops ...）被当成"没有大纲" → 支持
//   3. 200+ 章节要能完整保留，标记分组批次
//   4. 目录点线、页眉页码等噪声行要滤掉

/** 大纲硬上限：再长就明确报错，不静默截断 */
export const SYLLABUS_HARD_LIMIT = 50000;
/** 单批处理的知识点数（超过这个就分批，但**全部保留**） */
export const BATCH_SIZE = 40;

/* ---------------- 噪声过滤 ---------------- */

function isNoise(line) {
  if (/^[\d\s.·…\-—_|]+$/.test(line)) return true; // 纯页码/符号
  if (/^(目录|目\s*录|前言|序|序言|附录|致谢|参考文献|CONTENTS|Contents|Index|Preface|Appendix)$/i.test(line)) {
    return true;
  }
  if (/^第\s*\d+\s*页/.test(line)) return true;
  if (/^\d+\s*\/\s*\d+$/.test(line)) return true; // 12 / 340
  return false;
}

/**
 * 去掉目录里的引导点线和页码。
 *
 * "第一章 定积分........ 3" → "第一章 定积分"
 *
 * 注意顺序：**先剥点线再判噪声**。
 * 以前先判噪声，整行因为含 "......" 被当成噪声丢掉，
 * 结果一份标准目录解析出来是空数组。
 */
function stripDotLeaders(line) {
  let s = line;

  // 末尾的页码：点线后跟数字
  s = s.replace(/\s*[.·…\u2026]{2,}\s*\d*\s*$/g, '');
  // 中间的点线（少见但存在）
  s = s.replace(/[.·…\u2026]{3,}/g, ' ');
  // 中文省略号
  s = s.replace(/…+/g, ' ');
  // 破折号引导
  s = s.replace(/\s*[-—–]{2,}\s*\d*\s*$/g, '');

  return s.replace(/\s+/g, ' ').trim();
}

function cleanLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    // 先剥目录点线，再判噪声——顺序不能反
    .map((s) => stripDotLeaders(s))
    .filter(Boolean)
    .filter((s) => !isNoise(s));
}

/* ---------------- 标题识别 ---------------- */

const CHAPTER_RE = /^第\s*([一二三四五六七八九十百零\d]+)\s*[章节讲单元篇部]\s*(.*)$/;
const NUM_RE = /^(\d+(?:\.\d+)*)[.、:：\s]+\s*(.*)$/;
const CN_PAREN_RE = /^[（(]\s*([一二三四五六七八九十]+)\s*[)）]\s*(.*)$/;
const CN_NUM_RE = /^([一二三四五六七八九十]+)\s*[、.]\s*(.*)$/;
// 英文标题：Chapter 1 / Unit 2 / Section 3
const EN_HEAD_RE = /^(Chapter|Unit|Section|Part|Lesson|Module)\s+(\d+)[.:：\s]*(.*)$/i;

function parseHeading(line) {
  let m = line.match(CHAPTER_RE);
  if (m) return { level: 1, num: m[1], title: (m[2] || line).trim() };

  m = line.match(EN_HEAD_RE);
  if (m) return { level: 1, num: m[2], title: (m[3] || line).trim() };

  m = line.match(NUM_RE);
  if (m) {
    const depth = m[1].split('.').length;
    return { level: Math.min(3, depth), num: m[1], title: (m[2] || line).trim() };
  }

  m = line.match(CN_PAREN_RE);
  if (m) return { level: 1, num: m[1], title: (m[2] || line).trim() };

  m = line.match(CN_NUM_RE);
  if (m) return { level: 1, num: m[1], title: (m[2] || line).trim() };

  return null;
}

/** 英文行：首字母大写、多词、不含句号，视为标题 */
function looksLikeEnglishHeading(line) {
  if (!/^[A-Za-z]/.test(line)) return false;
  if (line.length < 2 || line.length > 60) return false;
  if (/[.!?]$/.test(line)) return false; // 整句不是标题
  const words = line.split(/\s+/);
  if (words.length > 8) return false;
  // 全小写的多半是正文
  const hasUpper = /[A-Z]/.test(line);
  return hasUpper;
}

/* ---------------- 解析 ---------------- */

/**
 * 大纲 → 有序知识点。**不截断**。
 *
 * 约定：章标题本身不算知识点（除非该章下面没有任何小节）。
 *
 * @returns {Array<{id, num, title, level, chapter, label, batch}>}
 */
export function parseSyllabus(text) {
  const lines = cleanLines(text);
  if (!lines.length) return [];

  const points = [];
  let chapter = '';
  let counter = 0;

  for (const line of lines) {
    const h = parseHeading(line);

    if (!h) {
      // 无编号但有意义的一行
      const bare = line.replace(/^[·•\-*\u3000\s]+/, '').trim();
      if (!bare) continue;

      const isCn = /[\u4e00-\u9fa5]/.test(bare);
      const isEn = looksLikeEnglishHeading(bare);

      if ((isCn && bare.length >= 2 && bare.length <= 60) || isEn) {
        counter += 1;
        points.push({
          id: `p${counter}`,
          num: '',
          title: bare.slice(0, 60),
          level: chapter ? 2 : 1,
          chapter: chapter || bare.slice(0, 60),
        });
      }
      continue;
    }

    if (h.level === 1) {
      chapter = h.title.slice(0, 60);
      counter += 1;
      points.push({
        id: `p${counter}`,
        num: h.num,
        title: h.title.slice(0, 60),
        level: 1,
        chapter: chapter,
        isChapter: true,
      });
      continue;
    }

    counter += 1;
    points.push({
      id: `p${counter}`,
      num: h.num,
      title: h.title.slice(0, 60),
      level: h.level,
      chapter: chapter || h.title.slice(0, 60),
    });
  }

  // 章标题只在该章确实有小节时移除
  const chaptersWithChildren = new Set(
    points.filter((p) => !p.isChapter && p.chapter).map((p) => p.chapter),
  );

  return points
    .filter((p) => !(p.isChapter && chaptersWithChildren.has(p.title)))
    .map((p, i) => {
      const own = p.chapter || '';
      const needChapter =
        own && own !== p.title && !p.title.includes(own) && !own.includes(p.title);
      return {
        ...p,
        label: needChapter ? `${own}·${p.title}` : p.title,
        // 分批序号：200+ 知识点时用于分批处理，但不丢弃任何一条
        batch: Math.floor(i / BATCH_SIZE),
      };
    });
}

/* ---------------- 无大纲兜底 ---------------- */

/**
 * 没有大纲时的确定性兜底清单。
 *
 * 不再是"固定六个泛泛词"：按目标类型给不同的可执行知识点。
 * AI 可用时会被 generate.js 里的 AI 结果替换。
 */
export function fallbackPoints(goal) {
  const weak = (goal.weak_points || []).filter(Boolean);
  const ability = Number(goal.ability) || 3;

  // 能力低就多给基础点，能力高就多点综合
  const deep = ability >= 4;

  const byType = {
    exam: [
      '考试范围与题型盘点',
      ...(weak.length ? weak.map((w) => `薄弱点攻坚：${w}`) : ['基础概念与定义']),
      '常考题型与解法套路',
      deep ? '综合题与压轴题' : '基础题巩固',
      '限时模拟一套',
      '错题重做与查漏',
    ],
    skill: [
      '工具与环境准备',
      '最小可运行示例',
      ...(weak.length ? weak.map((w) => `重点攻克：${w}`) : ['核心概念与常用操作']),
      '跟着做一个完整小项目',
      deep ? '性能与常见坑' : '常见错误与排查',
      '独立完成一个实战练习',
    ],
    cert: [
      '考纲与评分点梳理',
      ...(weak.length ? weak.map((w) => `薄弱模块：${w}`) : ['核心知识模块']),
      '高频考点专项',
      '模拟题一套',
      '错题与易混点整理',
      '考前串讲复盘',
    ],
    project: [
      '需求拆解与验收标准',
      '技术方案与结构设计',
      '搭骨架跑通最小闭环',
      ...(weak.length ? weak.map((w) => `重点模块：${w}`) : ['核心功能实现']),
      '边界情况与异常处理',
      '自测与交付整理',
    ],
    other: [
      '先摸清整体框架',
      ...(weak.length ? weak.map((w) => `重点：${w}`) : ['基础概念']),
      '动手做一遍',
      '复盘与查漏',
    ],
  };

  const titles = byType[goal.goal_type] || byType.other;

  return titles.map((title, i) => ({
    id: `f${i + 1}`,
    num: '',
    title,
    level: 1,
    chapter: title,
    label: title,
    batch: 0,
    merged: false,
    fallback: true,
  }));
}

/* ---------------- 清单构建 ---------------- */

/**
 * @returns {{points, source, totalFromSyllabus, batches}}
 */
export function buildPointList(goal) {
  const raw = String(goal.syllabus || '');

  if (raw.length > SYLLABUS_HARD_LIMIT) {
    throw new Error(
      `大纲太长（${raw.length} 字，上限 ${SYLLABUS_HARD_LIMIT} 字）。` +
        '请只粘贴章节目录，不要整本教材正文。',
    );
  }

  const parsed = parseSyllabus(raw);

  if (parsed.length === 0) {
    return {
      points: fallbackPoints(goal),
      source: 'fallback',
      totalFromSyllabus: 0,
      batches: 1,
    };
  }

  // 小节过多（比如一个章下 50 个小点）时按章合并，但不丢章
  const merged = mergeTooMany(parsed);

  return {
    points: merged,
    source: 'syllabus',
    totalFromSyllabus: parsed.length,
    batches: new Set(merged.map((p) => p.batch)).size,
  };
}

/**
 * 知识点的"章"太多、每个章又太碎时，按章合并成天级单元。
 *
 * 与第一版不同：**按章合并，绝不丢掉任何一章**。
 * 只有一章内部的细碎小节会被合并。
 */
function mergeTooMany(points, maxUnits = 36) {
  if (points.length <= maxUnits) return points;

  // 按章分组
  const byChapter = new Map();
  for (const p of points) {
    const key = p.chapter || p.title;
    if (!byChapter.has(key)) byChapter.set(key, []);
    byChapter.get(key).push(p);
  }

  // 章数本身在合理范围内：只合并每章内部的小节
  if (byChapter.size <= maxUnits) {
    const per = Math.max(1, Math.floor(maxUnits / byChapter.size));
    const out = [];
    for (const [name, list] of byChapter) {
      if (list.length <= per) {
        out.push({ ...list[0], label: name, title: name, merged: list.length > 1, count: list.length });
        continue;
      }
      const size = Math.ceil(list.length / per);
      for (let i = 0; i < list.length; i += size) {
        const chunk = list.slice(i, i + size);
        const suffix = per > 1 ? `（${Math.floor(i / size) + 1}）` : '';
        out.push({
          ...chunk[0],
          title: `${name}${suffix}`,
          label: `${name}${suffix}`,
          merged: chunk.length > 1,
          count: chunk.length,
          // 保留完整子知识点列表，界面上可以展开看
          children: chunk.map((c) => ({ id: c.id, num: c.num, title: c.title })),
        });
      }
    }
    return out;
  }

  // 章数本身就超过上限：把多出来的章合并进相邻的一块，仍然不丢章名
  const chapters = [...byChapter.entries()];
  const perGroup = Math.ceil(chapters.length / maxUnits);
  const out = [];

  for (let i = 0; i < chapters.length; i += perGroup) {
    const group = chapters.slice(i, i + perGroup);
    const first = group[0][1][0];
    const name = group.map(([n]) => n).join('、');
    out.push({
      ...first,
      title: name.slice(0, 60),
      label: name.slice(0, 60),
      merged: true,
      count: group.reduce((s, [, l]) => s + l.length, 0),
      children: group.flatMap(([, l]) =>
        l.map((c) => ({ id: c.id, num: c.num, title: c.title, chapter: c.chapter })),
      ),
    });
  }

  return out;
}