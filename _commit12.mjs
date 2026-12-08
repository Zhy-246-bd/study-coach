import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const msg = `feat: 新建计划页重排 + 输入框与标签明确区分 + 过滤 PDF 噪声行

- 表单拆成「1 学什么 / 2 你的情况 / 3 生成」三段，天数、时间、休息日收进折叠区
- 清掉预填的假数据（标题、薄弱点、描述），默认值是空
- 输入框改为白底 + 可见边框 + 聚焦高亮；标签加深加粗，与正文拉开层次
- 下拉框加箭头，避免和输入框混同
- 修正默认工时 3h/5h → 2h/3h
- 解析层加四道过滤：图表刻度（28.20）、百分比标注、页脚页码（-- 28 of 78 --）、纯符号行
- 提示词增加粒度规则：有大章小节时优先以大章为单位

实测你那份 78 页课件：改前混进 8 个数字，改后 35 条全是有意义的章节。`;

const file = path.join(os.tmpdir(), 'msg-form.txt');
fs.writeFileSync(file, msg, 'utf8');

try {
  execSync('git add -A', { stdio: 'pipe' });
  execSync(`git commit -F "${file}"`, { stdio: 'pipe' });
  console.log(execSync('git log --oneline -2', { encoding: 'utf8' }));
} catch (e) {
  console.log('提交失败:', ((e.stdout || '') + (e.stderr || '')).slice(0, 300));
}
