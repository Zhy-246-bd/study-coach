@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo.
echo  ==========================================
echo    学习教练 · HTTPS 隧道
echo  ==========================================
echo.
echo  1. 先确认另一个窗口里 npm run dev 正在运行
echo  2. 下面出现的 "your url is: https://..." 就是手机地址
echo  3. 关掉本窗口 = 隧道断开，地址失效
echo  4. 每次重开，地址都会变
echo.

npx --yes localtunnel --port 3000

echo.
echo 隧道已退出。按任意键关闭。
pause >nul
