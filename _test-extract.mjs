import AdmZip from 'adm-zip';
import { extractFromBuffer } from './lib/extract.js';

// 造一个没有目录、没有"第X章"的 PPT：每页第一行是标题
function makeSlides(titles) {
  const zip = new AdmZip();
  titles.forEach((t, i) => {
    const body = `这是第 ${i + 1} 页的正文，讲一些具体内容用来占位。`;
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    zip.addFile(`ppt/slides/slide${i + 1}.xml`, Buffer.from(xml, 'utf8'));
  });
  return zip.toBuffer();
}

// 情况 A：没有目录，只有标题
const a = await extractFromBuffer(
  makeSlides([
    '什么是数字经济',
    '数据的要素化',
    '平台经济的特征',
    '数字治理与安全',
    '案例分析：某制造企业',
    '期末复习要点',
  ]),
  'nocatalog.pptx',
);
console.log('【A 无目录】');
console.log('  方式:', a.method, '| 页数:', a.pages, '| 有目录页:', a.hasToc);
console.log('  猜出:', a.outline.join(' / '));

// 情况 B：有目录页 + 第X章
const b = await extractFromBuffer(
  makeSlides([
    '目录',
    '第一章 数字经济概述',
    '第二章 数据要素与确权',
    '第三章 平台经济与垄断',
    '第四章 数字治理与安全',
  ]),
  'withcatalog.pptx',
);
console.log('【B 有目录】');
console.log('  方式:', b.method, '| 有目录页:', b.hasToc);
console.log('  猜出:', b.outline.join(' / '));

// 情况 C：一页只有长正文（模拟没有标题的纯文字）
const c = await extractFromBuffer(
  makeSlides([
    '这节课我们主要讨论数字经济的定义、测度方法以及它与传统经济的区别，涉及很多具体细节内容需要展开说明。',
    '接下来讲数据作为生产要素的独特性，包括非竞争性、可复制性和边际成本递减等特征。',
  ]),
  'flat.pptx',
);
console.log('【C 纯长正文】');
console.log('  方式:', c.method, '→', c.method === 'none' ? '需要 AI 归纳' : c.outline.join(' / '));
