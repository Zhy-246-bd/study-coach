# 卷卷补齐 + 动力强化 —— 实施方案

> 目标：把卷卷从「角落里的装饰」变成「真的看着你学过什么」，并让努力变得看得见。
> 范围：网页版（安卓同步留到后面单独做）

---

## 一、先确认的现状（读代码得出，不是猜的）

### 1.1 卷卷现在能做什么

| 能力 | 实现位置 | 状态 |
|---|---|---|
| 根据数据算状态（精神/平常/蔫了/打瞌睡/等你回来） | `lib/pet.js` `computePetState` | ✅ 有 |
| 根据数据生成一句话（走 AI） | `lib/pet.js` `getPetLine` | ✅ 有 |
| 台词缓存（同一天同状态只调一次模型） | `getPetLine` 里的 `meta` 表 | ✅ 有 |
| 打卡后重新拉一次台词 + 跳一下 | `pet-widget.js` 监听 `pet:refresh` | ⚠️ 只是刷新，不知道你做了什么 |
| 3D 形象（清醒/睡觉两套） | `pet-scene.js` | ✅ 有 |
| 拖拽、点击说话 | `pet-widget.js` | ✅ 有 |

### 1.2 缺口（你指出的，确认存在）

| 缺口 | 证据 |
|---|---|
| **不会对"刚做完的这项"说话** | `computePetState` 只知道「今天 X/Y 项」，不知道是哪一项、什么内容 |
| **不知道过程** | 没有记录「几点做的」「这次花了多久」「今天第几项」 |
| **不会主动找你** | 只有打开页面才会拉 `/api/pet` |

### 1.3 打卡链路（关键事实）

```
today-board.js  cycle()
   → POST /api/plans/:id/checkin   { date, taskIndex, status, actualHours }
   → 成功后 dispatch window 事件 'pet:refresh' { detail: { status } }
   → pet-widget.js 收到事件 → 重新 fetch('/api/pet') → 换一句台词
```

**问题**：事件里只带了 `status`，没带「哪个计划、哪一项、任务内容」。
所以卷卷拿到新台词时，只知道「今天变成 2/5」，不知道你刚做完了什么。

---

## 二、卷卷补齐 —— 三件事

### 2.1 缺口一：即时反应（做完一项立刻说一句）

**要解决的问题**：你点完成 → 卷卷说一句「针对这一项」的话，而不是泛泛的今日台词。

**设计**：

新增接口 `POST /api/pet/react`

```
请求 body:
  planId      计划 id
  taskIndex   第几项
  taskTitle   任务内容（前端本来就有，直接传，省一次查库）
  planTitle   计划名
  actualHours 这次花了多久（前端传估计时长）
  status      'done' | 'skipped' | 'none'

返回:
  { ok: true, line: "..." }   一句话
```

**这句话怎么来**：

1. **先看是不是里程碑**（代码判断，不靠 AI）：
   - 今天第 1 项完成 → 「开工了」
   - 今天全部完成 → 「今天收工」
   - 连续第 7/14/30 天 → 「连续 N 天」
   - 取消打卡 → 「撤销了」
2. **不是里程碑 → 走 AI**，提示词里给足上下文：
   - 这项任务叫什么
   - 属于哪份计划
   - 今天第几项 / 还剩几项
   - 今天累计做了多久
   - 你这个计划的完成率
3. **AI 挂了 → 模板兜底**（每种情况 2–3 句，按任务名 hash 稳定选择）

**关键约束**（写进提示词）：
- 15–30 字，一句话
- 要**提到具体做了什么**，不能泛泛而谈
- 严禁「加油」「你真棒」「继续努力」
- 严禁重复今天已经说过的那句

**性能与超时**（已核对代码，修正过一版）：

`llm.js` 的 `chatText({ system, user, maxTokens, temperature })` **没有 timeout 参数**，
超时是全局的 `LLM_TIMEOUT_MS`（默认 90 秒）。直接改全局会影响生成计划这类长任务。

所以：**用 `Promise.race` 在调用方做超时**，不动 `llm.js`。

```js
const line = await Promise.race([
  chatText({ system, user, maxTokens: 40, temperature: 0.8 }),
  new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 3000)),
]).catch(() => '');
if (!line) 用模板兜底;
```

底层请求可能还在跑，但用户 3 秒内一定有结果。
（代价：极端情况下浪费一次 token，可接受。）

---

### 2.2 缺口二：记住过程

**要解决的问题**：卷卷能说出「你今天已经做了 3 项，43 分钟」，而不只是「3/5」。

#### 重要修正：先别急着建新表

复核代码时发现：**`checkins` 表已经有 `updated_at`，而且每次打卡都会更新**。

```sql
CREATE TABLE checkins (
  goal_id TEXT, date TEXT, task_index INTEGER,
  status TEXT, actual_hours REAL,
  updated_at TEXT NOT NULL,          -- ← 每次打卡都会写
  PRIMARY KEY (goal_id, date, task_index)
)
```

**已经能算出来的**（不需要新表）：

| 想要的数据 | 能否从 checkins 算 |
|---|---|
| 今天完成几项 | ✅ `WHERE date=? AND status='done'` |
| 今天投入多少小时 | ✅ `SUM(actual_hours)` |
| 几点做的 / 先后顺序 | ✅ `ORDER BY updated_at` |
| 最近做的是哪项 | ✅ 按 `updated_at DESC` 取第一条 |
| 连续天数 | ✅ 已有 `pet.js` 的 `streakFrom` |

**算不出来的只有一件**：取消打卡的历史
（`status='none'` 时直接删行，不留痕迹，所以无法知道「你以为做完了后来撤销」）。

**结论**：这一轮**先不建新表**，直接用 `checkins` 加 `actual_hours` + `updated_at`。
只有当确实需要「撤销历史」时，再加流水表。

#### 需要新增的查询

**注意**：现有的 `getCheckinsInRange` 只 SELECT 了 `goal_id, date, task_index, status`，
**没有 `actual_hours` 和 `updated_at`**，所以不能复用，要新写。

```js
// lib/progress.js（新增）
getTodayProgress(userId, today) → {
  doneCount, totalCount,
  minutes,                    // SUM(actual_hours) × 60
  firstAt, lastAt,            // MIN/MAX(updated_at)
  lastItem: { title, planTitle, at, hours },
}

getCompare(userId, today) → {
  yesterday: { done, minutes },
  sameWeekday: { done, minutes },   // 上周同一天
}
```

底层 SQL 大致是：

```sql
SELECT c.date, c.status, c.actual_hours, c.updated_at
FROM checkins c JOIN goals g ON g.id = c.goal_id
WHERE g.user_id = ? AND c.date IN (?, ?, ?) AND c.status = 'done'
```

一次查出今天 / 昨天 / 上周同一天三天的数据，避免三次往返。

**注意**：`actual_hours` 存的是**前端传的估计时长**（`task.estimatedHours`），
不是用户真实耗时。界面上要写「约」，不能写成精确值。

---

### 2.3 缺口三：主动开口

**要解决的问题**：你三天没来了，卷卷应该来找你，而不是等你打开。

**网页能做什么**（要说清楚限制）：

页面没打开时，纯前端做不了任何事。所以分两层：

**A. 页面打开着的时候**（真的能主动）

| 场景 | 触发 | 表现 |
|---|---|---|
| 你在页面待了很久没动 | 45 分钟无操作 | 卷卷气泡：「快一小时没动静了，卡在哪了？」 |
| 到了晚上还没打卡 | 20:00 后且今天 0 项 | 「今天还没开始，还来得及。」 |
| 刚打完卡 10 分钟 | 完成后 10 分钟 | 「刚才那项做完了，趁热再来一项？」 |
| 完成了一半 | 刚好过半 | 「过半了，剩 X 项。」 |

**B. 页面没打开**（提醒也做不到，除非上浏览器推送）

浏览器通知（Web Push）需要：
- Service Worker + 用户明确授权
- VAPID 密钥对
- 服务端定时任务

**这个先不做**，理由：复杂度高、浏览器支持参差、需要额外的推送服务。
在方案里标注为「暂不做，以免烂尾」。

**实际做法**：把「主动开口」做在页面内，
并且**把卷卷的台词改成"随时可要"**——增加一个小入口，点一下就知道今天怎么样。

---

## 三、动力强化 —— 前四项

### 3.1 时间投入可视化

**在哪看**：今天页，任务列表上方。

```
今天投入 43 分钟 · 其中数学 25 分钟，健身 18 分钟
[■■■■■■■■□□□□□□□□□□□□] 目标 1 小时
```

**数据来源**：`study_events` 的 `minutes` 之和（按 `hours × 60`）。

**没有流水时**：用 `checkins` 条数 × 当天任务的平均估计时长估算，并标注「（估算）」。

---

### 3.2 对比自己（不是和别人比）

**在哪看**：今天页，投入条下方一行小字。

如实显示，三种情况：

```
比昨天多做了 2 项 · 多投入 18 分钟
比昨天少 1 项
和昨天差不多
```

**对比上周同期**（同一周几）：

```
上周今天做了 3 项，这次做了 5 项
```

**重要**：**只和自己比，绝不出现任何别人的数据**（搭子里看得到对方，但这里不混）。

---

### 3.3 连续记录

**已有**：`computePetState` 算了 `streak`，卷卷的状态也是按它来的。

**缺的是"让用户看见"**。现在只有卷卷状态变了，用户不知道「我已经连续 5 天」。

**改法**：今天页顶部加一行

```
连续 5 天没断
```

**连续天数怎么算**（沿用现有逻辑，不新造）：
- 今天有打卡 → 从今天往前数
- 今天还没打卡 → 从昨天往前数（**今天还没打卡不算断**）

这条规则和 `pet.js` 里的 `streakFrom` 完全一致，直接复用，避免两个地方算出不同结果。

**特殊展示**：
- 连续 3 天：首次出现，颜色变暖
- 连续 7 / 14 / 30 天：多一行「比上次多坚持了 N 天」

---

### 3.4 完成仪式感

**改法**：点完成后，任务行有一个**明确的视觉变化** + 卷卷说一句。

现在的样子：圆圈变成 `✓ 完成`，灰一下。

改为：

```
点完成 →
  ├─ 这一行短暂高亮（暖色扫过，400ms）
  ├─ 文字加删除线并淡出
  ├─ 卷卷气泡弹出说一句（针对这项）
  └─ 今天页顶部的进度条 +1 格
```

**取消打卡**不庆祝，卷卷说一句轻的：「那项先放着。」

**注意**：动画要短（≤500ms），别做烟花特效——会显得幼稚，而且干扰下一个人。

---

## 四、改动清单（按文件）

### 新增文件

| 文件 | 作用 |
|---|---|
| `lib/progress.js` | 今天进度、对比昨天/上周（全部基于现有 checkins 表）|
| `lib/pet-react.js` | 即时反应的里程碑判断 + AI 提示词 + 模板兜底 |
| `app/api/pet/react/route.js` | 即时反应接口 |

### 修改文件

| 文件 | 改什么 |
|---|---|
| `app/api/plans/[id]/checkin/route.js` | 返回今天的进度（不用改表，数据现成）|
| `lib/pet.js` | 台词提示词里加入「今天已做几项、多长时间、刚做了什么」|
| `app/today-board.js` | 完成后调 `/api/pet/react`；事件带上任务信息；加投入条、对比行、连续行 |
| `app/page.js` | 服务端算好进度数据传给 `TodayBoard` |
| `app/components/pet-widget.js` | 接收 `pet:react` 事件显示这句话；页面内主动开口的定时器 |
| `app/globals.css` | 完成动画、投入条、连续徽章样式 |

**不动的**：`lib/db.js`（不需要新表）、`lib/llm.js`（超时在调用方做）

---

## 五、验证计划

| 验证项 | 怎么验 |
|---|---|
| 打卡后能算出投入时长 | 打一项，查 `SUM(actual_hours)` 是否为该项估计时长 |
| 即时反应（里程碑） | 今天第一项完成 → 返回「开工」类句子 |
| 即时反应（普通项） | 第二项完成 → 提到具体任务名 |
| 即时反应（AI 断线） | 临时把 key 改错 → 3 秒内返回兜底句，不报错 |
| 时间投入 | 做完 2 项 → 投入分钟数 = 两项估计时长之和 |
| 对比昨天 | 造昨天数据 → 显示「比昨天多/少 X」 |
| 连续天数 | 造连续 3 天数据 → 顶部显示「连续 3 天」 |
| 无历史数据 | 全新账号 → 不报错，显示「今天还没开始」 |
| 取消打卡 | 点两次 → 状态回落，进度同步减少 |

---

## 六、明确不做的（避免范围失控）

| 不做 | 原因 |
|---|---|
| Web Push 浏览器通知 | 要 Service Worker + VAPID + 定时任务，复杂度远超收益 |
| 任何排行榜、和别人比 | 你明确说过要「对比自己」 |
| 音效 | 网页上加音效体验差，且可能吓到人 |
| 安卓端同步 | 这轮只做网页版，安卓单独一轮 |
| 重做「今天只推一件事」 | 你已否决，改成自由选择 + 可跳过 |

---

## 七、开放问题（动手前需要确认）

1. **`actualHours` 现在传的是"估计时长"**（前端 `task.estimatedHours`）。
   用户实际花了多久并没有被记录。
   这轮是否要加"实际时长"填写？**我建议不加**——打卡越轻越好，用估计值即可，并在界面上写「约」。

2. **AI 超时设 3 秒**，超时用模板。可以接受吗？还是希望等久一点拿更好的话？

---

## 八、自检记录（写完后逐条对照代码核验）

写方案时假设了几件事，复核代码后发现三处不准，已在上文修正：

| # | 原假设 | 实际情况 | 修正 |
|---|---|---|---|
| 1 | `chatText` 支持传 timeout | ❌ 签名是 `{system, user, maxTokens, temperature}`，没有 timeout；超时是全局 `LLM_TIMEOUT_MS`（90 秒）| 改用 `Promise.race` 在调用方做 3 秒超时，不动 `llm.js` |
| 2 | `checkins` 没有时间戳，需要新建流水表 | ❌ **有 `updated_at`**，每次打卡都更新 | 取消新表，直接用 `checkins` |
| 3 | 可以复用 `getCheckinsInRange` 算进度 | ❌ 只 SELECT 了 `goal_id, date, task_index, status` | 新写查询，带 `actual_hours` 和 `updated_at` |

**另外确认的事实**（这些是对的）：

- `today-board.js` 打卡成功后 dispatch `pet:refresh`，`pet-widget.js` 监听并重新 fetch `/api/pet` ✅
- `checkins` 表的 `updated_at` 在 `upsertCheckin` 里每次写入 ✅
- `buildToday` 返回的 task 带 `estimatedHours`（来源 `t.estimated_hours`）✅
- `pet.js` 的 `streakFrom` 规则：今天没打卡不算断，从昨天往前数 ✅
- `lib/db.js` 用 `CREATE TABLE IF NOT EXISTS` 幂等建表 ✅

**结论**：方案可行，且比初版更轻（少建一张表）。