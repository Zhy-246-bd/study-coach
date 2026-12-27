# UI 评审问题修复文档

> 依据：评审表（4 条，高/中优先级）+ 本地浏览器实测自查
> 自查方式：curl SSR HTML 对比 + 浏览器打开四页截图 + 源码审查

## 0. 自查结论（逐条核实）

| # | 评审问题 | 自查结果 | 证据 |
|---|---|---|---|
| 1 | 首页/计划/搭子/设置报 **React 418**（hydration mismatch） | **属实** | SSR `<html lang="zh-CN">` **没有** `data-theme`；`app/layout.js` 的 `<head>` 脚本在水合前给 `document.documentElement.dataset.theme` 赋值 → React 发现 html 属性与 SSR 不一致 → 418 |
| 2 | 设置页卷卷遮住「免打扰结束时间」「悬浮显示」开关 | **属实** | `.pet-widget` 宽屏 `right:24 bottom:24`、148×148、`position:fixed`、z-index 45；`hidden` 条件只有 `/login`、`/new`、`/edit*`，**settings 不在其中**；截图显示猫头鹰压在设置行右侧开关上 |
| 3a | 首页「开始下一项」入口没了，原位置只剩两条分隔线 | **属实** | 上一轮按用户要求删了「开始下一项」整块（Web `start-next` + Android 同名卡片）。评审要求**恢复一键开始入口**，但放到进度条下方、不占大块 |
| 3b | 进度提示仍贴着进度条 | **属实** | 截图：`.ts-text`（「还没开始，先挑一项做」）紧贴 `.ts-bar` 下沿 |
| 3c | 悬浮显示已开启但首页没看到卷卷 | **属实（两个问题）** | ① `pet-widget` **从不读 `pet_float`**（设置里开关是摆设）② 首页截图上猫头鹰没出现 / 出现时被「开始自习」按钮覆盖 |
| 4a | 搭子页有「一起学」「发消息」但没动态时大块只剩「发一条」 | **属实** | 截图：动态区卡片只有「+ 发一条」，下面是「我的搭子」 |
| 4b | 底栏已选中「搭子」，左上角仍显示「← 我的」 | **属实** | `app/me/buddies/page.js` 有 `← 我的` 返回链接，与底部 tab 重复 |

## 1. React 418（高）

**根因**：`app/layout.js` 的 `<head>` 内联脚本给 `document.documentElement.dataset.theme` 赋值，
而服务端 SSR 出的 `<html>` 没有该属性。

**修法**：
- 在 `<html>` 上**服务端也输出** `data-theme`（用 cookie 或默认值），或者在脚本里改成
  **不动 `<html>` 属性**而是用 CSS 变量挂在 `body`/根类上。
- 选型：简单可靠 → `<html suppressHydrationWarning>` **并且**服务端 `<html data-theme>`？
  `suppressHydrationWarning` 只抑制文本/属性差异的报警，**不能阻止整棵子系统重渲染**。
  更稳的做法：把主题脚本改成设置一个**不会与 SSR 冲突的属性**——即在 `<html>` 上用
  `data-theme` 但**服务端也渲染同一属性**（默认 `light`/`system`）。
  由于服务端读不到 localStorage，改为：SSR 输出 `data-theme="light"`，
  脚本在首帧前改成实际值 —— 仍是不一致。
  → 真正的解法：**别在 `<html>` 上加动态属性**。把主题挂在 `<body data-theme>`，
    并在 layout 的函数体里用 `<html suppressHydrationWarning>`；或把 `data-theme`
    写在 **`<body>`** 上由客户端设置、SSR 输出 `data-theme="system"`，
    但同样会不一致。
  → 业界标准做法：`<html lang="zh-CN" suppressHydrationWarning>`，因为 React 对
    `html`/`body` 的**属性差异**在 `suppressHydrationWarning` 下被忽略。
    但评审明确说 418 触发点还没定位，要「先排查四页共用的布局、主题初始化」。
  → 采用最稳的组合：
    1) `<html lang="zh-CN" suppressHydrationWarning>`
    2) 把 inline theme 脚本从 `<head>` 移到 React 渲染树**内**（`<body>` 内第一个
       `<script dangerouslySetInnerHTML>`），并只在 `useEffect` 里对 `dataset.theme`
       赋值（客户端才做），这样 SSR 与首帧都不带任何主题属性，水合后 React 用一个
       `useEffect` 设置 → 不会再 mismatch。
    3) 保留无闪烁：`<head>` 脚本只做「加 class」而不是设置 React 管理的属性？
       加 `class` 也会 mismatch。
    4) 最终取舍：**用 `<html suppressHydrationWarning>`** + 保留 head 脚本
       （Next.js 官方对 theme 的标准做法就是 suppressHydrationWarning）。
       再加 `data-theme` 的默认值在 `<html>` 上也输出，减少差异。
- 补充：`study-bar` 的 `useState(Date.now())`、`buddy-client` 的 `timeAgo()` 都用
  **时间**渲染，服务端渲染的时间点与浏览器不同 → 也会造成文本不一致 → 418。
  修法：把时间相关文本的渲染延后到 `useEffect` 里（`mounted` 状态），
  或渲染时用相对固定的文案。
  检查这些组件：
  - `app/components/study-bar.js`：初始 `ready=false` 时不渲染时间？→ 看代码
  - `app/me/buddies/buddy-client.js` 的 `timeAgo`：渲染在首次 → 需要 `mounted` 守卫
  - `app/me/moments/moments-client.js` 的 `isFresh`
  - `app/plans/plan-list.js` 有没有时间文案

## 2. 设置页卷卷遮挡（高）

**修法（二选一，取 A）**：
- **A. 设置页隐藏卷卷**：在 `pet-widget.js` 的 `hidden` 条件里加入 `/me/settings`。
  同时 `study-bar` 在设置页也隐藏（避免同样遮挡）。设置页是表单页，不需要卷卷。
- B. 给设置页底部加大 padding-bottom（`wrap` 已有 90/96px，但卷卷 148px 固定右下角
  会盖住中间行的开关）。**不可取**，因为卷卷是 fixed 定位，加 padding 只影响滚动到底。

**实现**：`hidden = path === '/login' || path === '/new' || path.startsWith('/edit') || path.startsWith('/me/settings')`
`study-bar` 同理（`/me/settings`）。保留完整立体形象（只在其它页显示）。

## 3. 首页（中）

**3a. 恢复一键开始入口，但不占大块**
- 在**进度条下方**加一行紧凑的「开始下一项」文字链接（或小按钮），
  而不是原来那块 100px 高的大卡片：
  `▶ 开始「第7天任务1」` —— 一行、12px、带下划线或轻量背景。
- 保留任务行内点击（点任务内容也能进专注）。

**3b. 进度提示与进度条拉开距离**
- `.ts-text` 的 `margin-top` 再加大（当前 10px，实测 6px 是因为还有一条覆盖规则；
  上一轮已删，现在应生效 10px）。复查是否还有别的规则覆盖，并调到 12px。

**3c. 卷卷显示条件（悬浮显示开关）**
- `pet-widget` 读 `/api/settings` 的 `pet_float`，为 `false` 时不渲染。
- 「开始自习」按钮与猫头鹰重叠：宽屏 `study-bar` 的 `bottom` 从 190px 调整，
  确保与 `.pet-widget`（bottom 24 + 148 高 = 172）不重叠 → 190 以上安全；
  再确认移动端（bottom 76px + 92 高）不重叠。
- 首页截图上猫头鹰没出现的原因：可能是 3D 模型加载慢（owl.glb 853KB）→ 加一个
  加载占位或缩小首屏体积；或检查 WebGL 是否被限制。

## 4. 搭子页（中）

**4a. 把「发布入口」并进列表标题栏**
- 去掉动态区那个只有「+ 发一条」的大卡片；把「+ 发一条」（发动态）和「+ 加搭子」
  一起放进「我的搭子」标题行右侧。
- 有动态时再显示动态列表。

**4b. 统一底栏入口和返回逻辑**
- 底栏已有「搭子」tab，**去掉左上角的「← 我的」**（保留标题）。
- 同理检查「计划/设置/我的」等页面的返回链接是否与底栏重复。

## 5. 验证清单

- [ ] 四页（今天/计划/搭子/设置）直接打开，**Console 无 React 418 报错**
- [ ] 设置页无卷卷遮挡（截图检查）
- [ ] 首页：进度条下方有紧凑「开始下一项」入口；进度提示与进度条间距 ≥ 12px
- [ ] 首页/搭子：卷卷可见，且不压「开始自习」按钮
- [ ] 搭子页：无「← 我的」；「+ 发一条」在标题行；无动态时不再有大块空白
- [ ] 两端（Web + Android）同步；`next build` 成功；220 项测试通过
