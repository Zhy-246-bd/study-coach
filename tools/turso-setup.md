# 接 Turso（免费，15 分钟）

部署到 Netlify / Vercel 这类平台时，函数文件系统是只读的，SQLite 文件存不住。
Turso 提供托管的 libSQL（就是 SQLite），代码不用改，只要两个环境变量。

---

## 1. 注册

打开 https://turso.tech ，点 **Sign up**，用 GitHub 账号授权登录。

不需要信用卡。

---

## 2. 建库

控制台里点 **Create Database**（或 "New database"）：

| 字段 | 填什么 |
|---|---|
| Name | `study-coach` |
| Region / Location | **香港（hkg）** 或 **新加坡（sin）**，离国内最近 |
| Plan | Free |

建好后进这个库的详情页。

---

## 3. 复制连接地址

在库的详情页找 **URL**，形如：

```
libsql://study-coach-你的用户名.turso.io
```

记下来，这是 `TURSO_DATABASE_URL`。

---

## 4. 生成 token

同一个页面找 **Create Token**（或 Tokens → Create）：

- 名字随便填，比如 `netlify`
- 权限保持默认（读写）
- **token 只显示一次**，立刻复制

记下来，这是 `TURSO_AUTH_TOKEN`。

---

## 5. 本地先验证（重要）

不要等部署了才发现连不上。在项目目录执行：

```powershell
cd study-coach-app
node tools/test-turso.mjs "libsql://....turso.io" "你的token"
```

正常会输出：

```
1) 建表 / 连接
   表: checkins, goals, meta, reports, users
2) 写入
3) 读取
   ping = 2026-11-16T... ✅ 一致
✅ Turso 可用
```

> 这一步会自动在 Turso 上建表，所以第一次跑完，线上库就已经有结构了。

---

## 6. 填到部署平台

Netlify：Site settings → Environment variables，加这五个：

| 变量 | 值 |
|---|---|
| `TURSO_DATABASE_URL` | `libsql://...` |
| `TURSO_AUTH_TOKEN` | 上一步的 token |
| `LLM_API_KEY` | DeepSeek 的 key |
| `LLM_BASE_URL` | `https://api.deepseek.com/v1` |
| `LLM_MODEL` | `deepseek-chat` |

然后重新部署。

---

## 7. 本地开发不受影响

`.env.local` 里**不要**放 `TURSO_DATABASE_URL`，本地就继续用 `data/study.db` 这个文件。

只有在想连线上库调试时，才临时把它加进去。

---

## 注意事项

- 免费额度（500 个库、9GB 存储、每月 10 亿次读）对课程项目绰绰有余
- token 泄露了可以随时删掉重建
- 库建在新加坡/香港，国内访问延迟大约 50–150ms
- 换库以后 `meta` 表里的会话密钥会重新生成，所有人需要重新登录

---

## 如果本地跑不通验证脚本

国内网络对 `*.turso.io` 的 443 端口可能是阻断的（DNS 能解析，但 TCP 连不上）。

**这不是配置错误**，也不影响部署：

```
访客浏览器 → Netlify（境外）→ Turso   ← 走国际网络，正常
你的电脑   → Turso                    ← 被阻断，只影响本地测试
```

判断方法：把 token 拆开看 JWT 的 payload（base64url 解码第二段），确认：

- `a` 字段是 `rw`（读写权限）
- 没有 `exp` 字段（永不过期）或 `exp` 在未来

这两点对了，部署后就能用。

**注意**：本地 `.env.local` 不要放 Turso 的两个变量，否则本地开发也会去连被阻断的地址。

