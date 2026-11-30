# 固定域名（Cloudflare 命名隧道）

买完域名后照着做，全程免费，不需要服务器、不需要备案。

> 前提：域名已解析到 Cloudflare（把域名商后台的 NS 改成 Cloudflare 给的两个地址）。
> 指向境外接入，不需要 ICP 备案。若改指向国内服务器，则必须备案。

---

## 1. 登录并授权

```powershell
cd study-coach-app
.\tools\cloudflared.exe tunnel login
```

浏览器会打开，选中你的域名，点 Authorize。

---

## 2. 建隧道

```powershell
.\tools\cloudflared.exe tunnel create study-coach
```

输出里会有一串 UUID（形如 `8f3a...-...`），记下来。

---

## 3. 绑定子域名

把 `study` 换成你想要的子域名，把 `<UUID>` 换成上一步的。

```powershell
.\tools\cloudflared.exe tunnel route dns <UUID> study.你的域名.com
```

---

## 4. 写配置文件

在 `C:\Users\<你>\.cloudflared\config.yml`（目录不存在就新建）：

```yaml
tunnel: <UUID>
credentials-file: C:\Users\<你>\.cloudflared\<UUID>.json

ingress:
  - hostname: study.你的域名.com
    service: http://localhost:3000
  - service: http_status:404
```

---

## 5. 启动

```powershell
.\tools\cloudflared.exe tunnel run study-coach
```

然后访问 `https://study.你的域名.com`。

---

## 日常使用

答辩或演示前，开两个窗口：

1. `npm run dev`
2. `.\tools\cloudflared.exe tunnel run study-coach`

地址永远不变，手机上装好的图标也一直有效。

---

## 换成后台常驻（可选）

开机自动跑，不用每次手动开：

```powershell
.\tools\cloudflared.exe service install
```

装成 Windows 服务后，电脑一开就自动连上。卸载：`cloudflared service uninstall`。

---

## 常见问题

| 现象 | 原因 |
|---|---|
| `tunnel login` 打不开浏览器 | 手动复制终端里的链接 |
| 访问返回 502 | 本地的 `npm run dev` 没开，或端口不是 3000 |
| 域名打不开 | NS 还没生效，等一会儿；或 DNS 里没生成 CNAME |
| 证书错误 | Cloudflare 的 SSL 模式设成 `Full`，不要用 `Flexible` |
