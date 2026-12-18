// 构建完之后把 pdfjs 的 worker 复制到 Next 的服务端产物目录。
//
// 起因：pdf-parse 依赖 pdfjs，解析 PDF 时要动态加载 pdf.worker.mjs。
// 这个路径是运行时才算的，Next 的文件追踪认不出来，
// 部署到 Netlify 后报：
//   Setting up fake worker failed: Cannot find module '.../pdf.worker.mjs'
//
// Next 16 用 Turbopack，不认 webpack 配置，outputFileTracingIncludes 也不管用，
// 所以在 postbuild 阶段直接把文件摆到运行时期望的位置。

import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// 脚本本身在 scripts/ 下，项目根是它的上一级
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'lib', 'pdf.worker.mjs');

if (!existsSync(src)) {
  console.warn('[copy-pdf-worker] 找不到 lib/pdf.worker.mjs，跳过');
  process.exit(0);
}

// worker 会被放在这几个位置，覆盖不同部署形态：
//   .next/server/chunks/   —— Netlify 打包后模块所在的目录（报错里提到的位置）
//   .next/server/          —— 其他运行时可能去这里找
//   .next/server/lib/      —— 源码结构保留时
const targets = [
  join(root, '.next', 'server', 'chunks'),
  join(root, '.next', 'server'),
  join(root, '.next', 'server', 'lib'),
];

let copied = 0;
for (const dir of targets) {
  if (!existsSync(dir)) continue;
  try {
    copyFileSync(src, join(dir, 'pdf.worker.mjs'));
    copied += 1;
  } catch (err) {
    console.warn('[copy-pdf-worker] 复制到', dir, '失败:', err.message);
  }
}

console.log(`[copy-pdf-worker] 已复制到 ${copied} 个目录`);