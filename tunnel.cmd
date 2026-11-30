@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo  ==========================================
echo    学习教练 · Cloudflare 隧道
echo  ==========================================
echo.
echo  1. 先确认另一个窗口里 npm run dev 正在运行
echo  2. 下面是分配给你的 https 地址，手机直接用
echo  3. 关掉本窗口 = 地址失效
echo  4. 每次重开地址都会变
echo.

tools\cloudflared.exe tunnel --url http://localhost:3000 --no-autoupdate

echo.
echo 隧道已退出。按任意键关闭。
pause >nul
