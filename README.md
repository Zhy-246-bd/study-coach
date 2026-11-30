# 学习教练 · Web 应用

Next.js 前端 + 生成引擎 + 本地 SQLite 存储 + 打卡 + 周报复盘。

## 启动

```powershell
cd study-coach-app
npm run dev
```

打开 http://localhost:3000

> **用 npm，不要用 pnpm。** pnpm 的隔离式 `node_modules` 和 Next 的打包方式不兼容，会连续报
> `Cannot find module '@swc/helpers'` 和 `Cannot find module '@next/env'`。

需要 Node 22.5+（本机 v24）。SQLite 用的是 Node 内置的 `node:sqlite`，**不需要装任何原生依赖**。

## 环境变量

`.env.local`（已在 `.gitignore` 里）：

```
LLM_API_KEY=sk-...
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat

# 只有部署到 Vercel 才需要；本地留空即可
# TURSO_DATABASE_URL=libsql://你的库.turso.io
# TURSO_AUTH_TOKEN=
```

不放 key 也能启动，生成和复盘都会自动降级到内置规则模板。

## 数据库

统一用 `@libsql/client`：

- **本地**：`file:data/study.db`，零配置、离线可用
- **线上**：设了 `TURSO_DATABASE_URL` 就走 Turso，同样的 SQL，同一份代码

所以不存在"本地好了、线上挂了"的两套实现。

## 已经能做的事

0. **注册 / 登录**：每人一个账号，数据完全隔离
1. **今日视图 + 月历**：首页顶部是月历，点任意一天查看那天的任务；当天任务可直接打卡
2. 填目标 → 生成计划 → 存库 → 跳到计划页
2. 逐任务打卡：点一下循环 `未做 → 完成 → 跳过 → 推迟 → 未做`
3. 顶部进度条实时更新
4. 首页列出最近生成的计划
5. **周报复盘**：选第几周 → 生成 → 得到「总结 / 发现 / 下周调整 / 一句话」
6. 打卡和复盘都存在 SQLite，重启不丢
7. **一键应用建议**：复盘给出的「任务量 ×0.7」可以直接落到剩余计划上，代码确定性重排，不重新调模型
8. **PWA**：manifest + 图标 + service worker，手机可添加到主屏幕，全屏运行

## 周报是怎么算的

关键原则：**数字由代码算，模型只负责解释。**

`lib/report.js` 先算出这一周的真实指标：

- 到期任务数（只算今天及以前，未来的不算欠账）
- 完成 / 跳过 / 推迟 / 未标记
- 完成率、跳过率
- 计划时长 vs 实际完成时长
- 按阶段、按星期的完成分布
- 连续未完成的最长天数

然后 `reportPrompt` 把这些数字交给模型，要求它必须引用具体数字，并区分「排太满」和「执行不到位」。

## 一键应用是怎么做的

复盘给出的 `action` 只是一个系数，真正重排由 `lib/apply.js` 完成：

- **不调用模型**，用原有模板按新的「每日负荷」重新装箱，结果可复现
- 压缩的是**每天排多少**，不是每个任务多长——后者会让装箱器往同一天塞更多任务，总量几乎不降
- 只替换明天之后的日子，已经过去的不动
- 未来的打卡会清空，因为任务顺序变了

要不要减负，看的是**跳过率**而不是完成率：

- 大量任务「未标记」→ 人根本没来，减负没用
- 以「跳过」为主 → 任务排太满，才该减负

## 目录

```
study-coach-app/
├── app/
│   ├── page.js                    # 今天（服务端）
│   ├── today-board.js             # 今日任务 + 打卡（客户端）
│   ├── plans/page.js              # 我的计划
│   ├── new/page.js                # 新建计划
│   ├── me/page.js                 # 我的（统计 + 退出）
│   ├── components/
│   │   ├── tab-bar.js             # 移动端底部导航
│   │   └── desktop-nav.js         # 桌面端顶部导航
│   ├── plan-form.js               # 表单（客户端）
│   ├── manifest.js                # PWA manifest
│   ├── service-worker.js          # 注册 service worker
│   ├── plan/[id]/page.js          # 计划详情（服务端）
│   ├── plan/[id]/plan-board.js    # 日历 + 打卡 + 周报（客户端）
│   ├── globals.css                # 全部样式，无 Tailwind
│   └── api/
│       ├── plan/route.js                  # POST 生成并保存
│       ├── plans/route.js                 # GET 计划列表
│       ├── plans/[id]/checkin/route.js    # POST 打卡
│       └── plans/[id]/report/route.js     # POST 生成周报
├── lib/
│   ├── db.js                      # @libsql/client 连接 + 建表
│   ├── repo.js                    # 读写封装（全异步）
│   ├── report.js                  # 周报统计
│   └── （引擎 8 个文件）
├── public/
│   ├── icons/                     # PWA 图标（tools/make-icons.py 生成）
│   └── sw.js                      # service worker
├── tools/
│   ├── shot.mjs                   # CDP 截图脚本
│   └── make-icons.py              # 图标生成
├── shots/                         # 截图产物
└── data/study.db                  # 本地数据库，已 gitignore
```

## 数据表

```sql
users(id, username, password_hash, created_at)
meta(key, value)                      -- 存会话签名密钥
goals(id, user_id, title, goal_type, start_date, total_days, input, plan, created_at)
checkins(goal_id, date, task_index, status, actual_hours, updated_at)
reports(goal_id, week_index, stats, report, created_at)
```

计划整体存 JSON，打卡和周报单独成表，`goals.user_id` 决定数据归属。

## 接口

| 方法 | 路径 | 作用 |
|---|---|---|
| POST | `/api/auth/register` | `{ username, password }` |
| POST | `/api/auth/login` | `{ username, password }` |
| POST | `/api/auth/logout` | 清除会话 |
| POST | `/api/plan` | 生成计划并保存，返回 `{ id, plan }` |
| GET | `/api/plans` | 最近 20 个计划 |
| POST | `/api/plans/[id]/checkin` | `{ date, taskIndex, status, actualHours }` |
| POST | `/api/plans/[id]/report` | `{ weekIndex }` → `{ stats, report }` |
| POST | `/api/plans/[id]/apply` | `{ factor, fromDate? }` → 重排并返回新计划 |

## 已验证

- `next build` 通过，7 条路由全部编译
- 生成 → 存库 → 详情页 → 打卡 → 刷新后状态仍在
- 取消标记（`status: none`）能正确删除记录
- 周报：真实模型在「15 个到期任务、完成 4 个、跳过 2 个」的数据上，正确点出了
  「查漏补缺 0/9」是最大缺口、最长连续 4 天断档，并给出可执行的下周调整
- 周报持久化：重新打开详情页，服务端直接从库里渲染出上次的复盘
- 未来计划（任务都还没到期）→ 不调模型、不写库，返回友好提示
- 非法 `weekIndex` → 400；不存在的计划 → 404

### 认证与隔离（用两个账号交叉验证）

| 检查 | 结果 |
|---|---|
| 未登录访问首页 | 307 跳转到 `/login` |
| 注册 A / 注册 B | 都返回 200，各自拿到会话 |
| A 的计划数 | 1（第一个账号接管了升级前的旧数据） |
| B 的计划数 | 0 |
| B 访问 A 的计划页 | **404** |
| B 给 A 的计划打卡 | **404** |
| A 访问自己的计划页 | 200 |
| 密码错误 | 401 |

## 部署到 Vercel

1. 建库（需要 Turso 账号和 CLI）：

   ```bash
   turso db create study-coach
   turso db show study-coach --url        # 得到 libsql://...
   turso db tokens create study-coach     # 得到 token
   ```

2. 在 Vercel 项目的环境变量里填：

   | 变量 | 值 |
   |---|---|
   | `TURSO_DATABASE_URL` | `libsql://...` |
   | `TURSO_AUTH_TOKEN` | 上面生成的 token |
   | `LLM_API_KEY` | DeepSeek 的 key |
   | `LLM_BASE_URL` | `https://api.deepseek.com/v1` |
   | `LLM_MODEL` | `deepseek-chat` |

3. 部署，然后把函数区域改成 `hkg1`（香港），国内访问快很多。

> 没配 `TURSO_DATABASE_URL` 时，应用在 Vercel 上会直接报错，而不是静默失败——这是故意的。

## 认证是怎么做的

没有引入任何第三方库，全部用 Node 内置的 `crypto`：

- **密码**：`scryptSync` 加随机盐，存成 `scrypt:盐:哈希`，校验用 `timingSafeEqual`
- **会话**：HMAC-SHA256 签名的 httpOnly cookie，内容只有 `用户ID.过期时间`
- **签名密钥**：第一次启动时随机生成，存在 `meta` 表里，不用手动配置
- **密码错误**：用户不存在时也走一遍哈希校验，避免通过响应时间探测账号是否存在

数据隔离靠两层：查询带上 `user_id`，以及写操作前先 `getPlan(user.id, id)` 验证归属。

## 异常与空状态

| 情况 | 处理 |
|---|---|
| 网络断开 | 提示「网络好像断开了，检查一下连接再重试」，不暴露 `Failed to fetch` |
| 请求超时 | 90 秒后中止，提示「等太久了…点重试」 |
| 会话过期（401） | 自动跳转登录页 |
| 生成失败 | 错误提示旁出现「重试」按钮，不用自己再找一次 |
| 服务端 500 | 全局错误边界接住，显示中文兜底页 + 重试 |
| 地址不存在 | 自定义中文 404 页，带回到首页 |
| 表单非法 | 前端先拦：空目标、天数越界、时长越界、禁用 6 天 |
| 没有计划 / 今天没任务 / 没有周报 | 都有对应引导文案 |

统一封装在 `lib/fetcher.js`，所有客户端请求都走它。

## 已知限制

- **装到手机需要 HTTPS**。手机通过局域网 `http://192.168.x.x:3000` 访问时，service worker 不会注册（非安全上下文），只能加一个普通快捷方式。要真正全屏安装，得先部署到 HTTPS 域名
- 「一键应用」会清空明天之后的打卡记录（任务顺序变了，旧标记会对错任务）
- 「推迟」只是标记，不会把任务自动挪到后一天
- 实际耗时默认等于预估耗时，还不能手动改
- 周报按自然周切（第 N 周 = 第 7N-6 天到第 7N 天），不是按周一到周日
- 没有找回密码功能（忘了只能换账号）
- 会话 cookie 在 `http://` 下不带 `secure` 标记（否则用 IP 访问时登录不上），上 HTTPS 后应打开
- 换数据库会让 `meta` 表里的签名密钥丢失，所有人需要重新登录
- Turso 的远程路径没有在本机验证过（没有账号），本地 `file:` 路径是完整验证过的

## 下一步

1. 部署到 Vercel + Turso，拿到 HTTPS 地址（手机安装的前提）
2. 让「下周调整」能一键应用到计划（真正的自动纠偏）
3. 加一个「本周概览」首页，不用点进计划就能看到今天该做什么
