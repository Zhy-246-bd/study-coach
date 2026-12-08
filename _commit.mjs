import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const msg = `feat: 生成计划必须基于真实课程大纲，没有大纲就不编章节

- schema 新增 syllabus 字段（最多 2000 字）
- 三处提示词都带上大纲，并约束：章节名必须来自大纲，没有大纲只能用通用动作
- 新建表单新增大纲输入框；为空时明示「生成的是通用节奏」
- 智能识别会把用户贴的目录原样收进 syllabus
- 计划页在没有大纲时显示提示横幅`;

const file = path.join(os.tmpdir(), 'commitmsg-syllabus.txt');
fs.writeFileSync(file, msg, 'utf8');

try {
  execSync('git add -A', { stdio: 'pipe' });
  const out = execSync(`git commit -F "${file}"`, { stdio: 'pipe', encoding: 'utf8' });
  console.log(out.split('\n').slice(0, 3).join('\n'));
} catch (e) {
  console.log('提交失败:', (e.stdout || '') + (e.stderr || ''));
}
console.log(execSync('git log --oneline -3', { encoding: 'utf8' }));
