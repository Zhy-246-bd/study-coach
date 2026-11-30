import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd) => {
  try {
    return execSync(cmd, { stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    return (e.stdout || '') + (e.stderr || '');
  }
};

// 回到迭代二之前，并清空暂存区（工作区文件保留）
run('git reset --soft 40a0d2a');
run('git reset');
console.log('暂存区已清空，未跟踪文件数:', run('git status --porcelain').split('\n').filter(Boolean).length);

const base = path.join(os.tmpdir(), 'commitmsg2');
fs.mkdirSync(base, { recursive: true });

const commits = [
  {
    name: 'iter2',
    msg: `feat(迭代二): 多用户与手机号登录

- 注册/登录接口，scrypt 加盐哈希 + HMAC 签名的会话 cookie
- 所有计划按 user_id 隔离，查别人的计划一律当作不存在
- 登录页、退出登录、错误页与 404 页`,
    paths: ['app/api/auth', 'app/login', 'lib/auth.js', 'app/logout-button.js', 'app/error.js', 'app/not-found.js', '.gitignore'],
  },
  {
    name: 'iter3',
    msg: `feat(迭代三): 3D 伴宠卷卷 + 能动手的智能体

- 猫头鹰模型（醒着/睡着），状态由打卡数据算出，台词由 AI 生成并缓存
- 悬浮可拖拽宠物，点击弹出对话面板
- 智能体动作：调每天时长、改薄弱点重排、新建计划、删除计划（含批量）、撤销
- 改任务量直接生效并可在 24 小时内撤销；破坏性操作先确认`,
    paths: ['app/pet', 'app/components', 'lib/pet.js', 'lib/pet-agent.js', 'app/api/pet', 'public/models', 'public/pet-avatar.png', 'lib/llm.js'],
  },
  {
    name: 'iter4',
    msg: `feat(迭代四): 学习搭子（好友关系、聊天、二维码）

- 6 位学习号 / 手机号互加，同意后才互相可见
- 只看得到对方的完成率、连续天数，看不到具体任务
- 搭子间一对一留言，4 秒轮询、未读红点
- 我的二维码（服务端生成 SVG，可保存 PNG）、扫一扫加好友`,
    paths: ['app/api/buddies', 'lib/buddies.js', 'lib/buddy-chat.js', 'lib/buddy-inbox.js', 'app/me/buddies', 'app/me/qr', 'app/me/qr-dialog.js', 'app/me/scan'],
  },
  {
    name: 'iter5',
    msg: `feat(迭代五): 复盘图文化 + 按真实数据调整

- 周报改成一屏能读懂的图：完成率圆环、每天柱状图、计划/实际时长对比
- 数据指纹：打卡一变，周报自动重算，不用手点
- 调整任务量改为"每天几小时"，由完成率反推，不再用固定倍数
- 新建计划支持先说人话、AI 识别成字段；新增"条件/习惯"一栏
- 我的页面改版：头像裁剪、学习号、学习数据独立成页`,
    paths: ['app/page.js', 'app/today-board.js', 'app/plans', 'app/new', 'app/plan-form.js', 'app/plan/[id]', 'app/me', 'app/api/parse-goal', 'app/api/plans', 'lib/report.js', 'lib/apply.js', 'lib/calendar.js', 'lib/today.js', 'lib/prompts.js', 'lib/schema.js'],
  },
  {
    name: 'deploy',
    msg: `chore: 部署到 Netlify + Turso，修 Windows 构建的原生模块问题

- netlify.toml 接入 Next.js 运行时
- 远程库改用 @libsql/client/web（纯 HTTP），不再依赖平台相关的 .node
- 补充部署与隧道脚本说明`,
    paths: ['netlify.toml', 'lib/db.js', 'lib/repo.js', 'lib/fetcher.js', 'package.json', 'package-lock.json', 'README.md', 'tools', 'app/layout.js', 'app/globals.css', 'tunnel.cmd'],
  },
];

for (const c of commits) {
  for (const p of c.paths) run(`git add "${p}"`);
  const file = path.join(base, c.name + '.txt');
  fs.writeFileSync(file, c.msg, 'utf8');
  const staged = run('git diff --cached --name-only');
  if (!staged.trim()) {
    console.log(c.name, '→ 无改动');
    continue;
  }
  run(`git commit -F "${file}"`);
  console.log(c.name, '→', staged.split('\n').filter(Boolean).length, '个文件');
}

run('git add -A');
const rest = run('git diff --cached --name-only');
if (rest.trim()) {
  const file = path.join(base, 'rest.txt');
  fs.writeFileSync(file, 'chore: 其余配置与文档整理', 'utf8');
  run(`git commit -F "${file}"`);
  console.log('rest →', rest.split('\n').filter(Boolean).length, '个文件');
}

console.log('\n' + run('git log --oneline -12'));
