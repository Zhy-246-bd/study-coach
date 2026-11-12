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

1. 填目标 → 生成计划 → 存库 → 跳到计划页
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
│   ├── page.js                    # 首页（服务端）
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
goals(id, title, goal_type, start_date, total_days, input, plan, created_at)
checkins(goal_id, date, task_index, status, actual_hours, updated_at)
reports(goal_id, week_index, stats, report, created_at)
```

计划整体存 JSON，打卡和周报单独成表。

## 接口

| 方法 | 路径 | 作用 |
|---|---|---|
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

## 已知限制

- **装到手机需要 HTTPS**。手机通过局域网 `http://192.168.x.x:3000` 访问时，service worker 不会注册（非安全上下文），只能加一个普通快捷方式。要真正全屏安装，得先部署到 HTTPS 域名
- 「一键应用」会清空明天之后的打卡记录（任务顺序变了，旧标记会对错任务）
- 「推迟」只是标记，不会把任务自动挪到后一天
- 实际耗时默认等于预估耗时，还不能手动改
- 周报按自然周切（第 N 周 = 第 7N-6 天到第 7N 天），不是按周一到周日
- 没有用户系统，单用户，符合项目定位
- Turso 的远程路径没有在本机验证过（没有账号），本地 `file:` 路径是完整验证过的

## 下一步

1. 部署到 Vercel + Turso，拿到 HTTPS 地址（手机安装的前提）
2. 让「下周调整」能一键应用到计划（真正的自动纠偏）
3. 加一个「本周概览」首页，不用点进计划就能看到今天该做什么
