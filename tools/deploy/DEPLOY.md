# 服务器部署步骤

## 一、买之前确认

| 项 | 选什么 |
|---|---|
| 产品 | **轻量应用服务器**（不要选"虚拟主机"） |
| 配置 | 2 核 2G，带宽 3M 以上 |
| 镜像 | Ubuntu 22.04 或 24.04 |
| 地域 | 国内，离你近的 |
| 时长 | 先买 1 个月试，稳定了再续 |

买的时候会让你设置 **root 密码**，记下来。

## 二、开端口（最容易忘的一步）

在云控制台找到 **防火墙 / 安全组**，添加一条规则：

```
协议：TCP
端口：3000
来源：0.0.0.0/0
```

不开这条，外面永远访问不到。

## 三、打包并上传

在你自己电脑上，项目根目录执行：

```powershell
cd study-coach-app
powershell -ExecutionPolicy Bypass -File tools\deploy\package.ps1
```

会生成 `study-coach-app.tar.gz`（不含 node_modules、数据库、截图）。

然后上传（把 IP 换成你的）：

```powershell
scp study-coach-app.tar.gz root@你的IP:/root/
```

会提示输入密码——就是买服务器时设的 root 密码。

## 四、在服务器上执行

用 SSH 连上去：

```powershell
ssh root@你的IP
```

第一次连会问 `yes/no`，输 `yes`。

连上后，逐条执行：

```bash
# 1. 装运行环境（Node 22 + pm2）
bash /root/setup-server.sh
```

> 如果提示找不到脚本，先把脚本传上去：
> `scp tools/deploy/setup-server.sh root@你的IP:/root/`

```bash
# 2. 解压项目
cd /root
tar -xzf study-coach-app.tar.gz
cd study-coach-app

# 3. 装依赖（用国内镜像，快）
npm install --registry=https://registry.npmmirror.com

# 4. 构建
npm run build

# 5. 启动并设置开机自启
pm2 start npm --name study-coach -- start
pm2 save
pm2 startup
```

`pm2 startup` 会打印一条命令，**复制它再执行一次**，开机自启才生效。

## 五、验证

浏览器打开：

```
http://你的IP:3000
```

能打开就成功了。

## 六、常用命令

```bash
pm2 status              # 看运行状态
pm2 logs study-coach    # 看日志
pm2 restart study-coach # 改完代码重启
pm2 stop study-coach    # 停止
```

## 七、以后更新代码

在本地重新打包上传，然后在服务器上：

```bash
cd /root/study-coach-app
tar -xzf /root/study-coach-app.tar.gz --strip-components=1
npm install --registry=https://registry.npmmirror.com
npm run build
pm2 restart study-coach
```

> 注意：数据库 `data/study.db` 在服务器上，重新解压不会覆盖它（打包时已排除）。

## 八、常见问题

| 现象 | 原因 |
|---|---|
| 浏览器转圈然后超时 | 安全组没开 3000 端口 |
| 502 / 无法访问 | pm2 里进程没起来，看 `pm2 logs` |
| 构建时内存不足 | 脚本里已自动加 2G swap，若仍失败可先 `pm2 stop` 再构建 |
| 页面能开但生成计划报错 | `.env.local` 里的 key 没带上，或没生效，`pm2 restart` 一次 |
| 改了代码没变化 | 忘了 `npm run build`，只 restart 不够 |
