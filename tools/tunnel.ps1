# 一键重开隧道：杀掉旧的、开新的、把网址写到桌面并自动打开
# 用法：双击 "隧道.cmd"

$ErrorActionPreference = 'SilentlyContinue'
$exe = Join-Path $PSScriptRoot 'cloudflared.exe'

if (-not (Test-Path $exe)) {
  Write-Host "找不到 cloudflared.exe，请确认它在 $PSScriptRoot 里" -ForegroundColor Red
  Read-Host "按回车退出"
  exit 1
}

# 本机服务没跑的话提示一下
$up = $false
try {
  $r = Invoke-WebRequest 'http://127.0.0.1:3000/login' -UseBasicParsing -TimeoutSec 3
  $up = $r.StatusCode -eq 200
} catch { }

if (-not $up) {
  Write-Host "注意：本地 3000 端口没起来，网页会打不开。" -ForegroundColor Yellow
  Write-Host "先运行 npm run start（在 study-coach-app 目录）" -ForegroundColor Yellow
  Write-Host ""
}

Write-Host "关闭旧隧道…"
Get-Process cloudflared | Stop-Process -Force
Start-Sleep -Seconds 2

$log = Join-Path $env:TEMP 'cloudflared-current.log'
Remove-Item $log -Force

Write-Host "正在创建新隧道…"
$p = Start-Process -FilePath $exe `
  -ArgumentList 'tunnel', '--url', 'http://localhost:3000', '--no-autoupdate', '--protocol', 'http2' `
  -RedirectStandardError $log -PassThru -WindowStyle Hidden

$url = $null
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  if (Test-Path $log) {
    $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value; break }
  }
}

if (-not $url) {
  Write-Host "没拿到地址，看日志：$log" -ForegroundColor Red
  Read-Host "按回车退出"
  exit 1
}

# 等它真的能访问
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
  try {
    $t = Invoke-WebRequest "$url/login" -UseBasicParsing -TimeoutSec 8
    if ($t.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
  Start-Sleep -Seconds 1
}

$file = Join-Path ([Environment]::GetFolderPath('Desktop')) '学习教练-网址.txt'
"$url" | Set-Content -LiteralPath $file -Encoding utf8

Write-Host ""
Write-Host "网址：$url" -ForegroundColor Green
Write-Host "已保存到桌面：学习教练-网址.txt"
Write-Host ""
if ($ok) { Write-Host "✓ 已连通" -ForegroundColor Green } else { Write-Host "⚠ 暂时连不上，等十几秒再刷新" -ForegroundColor Yellow }

Start-Process $url
Write-Host ""
Write-Host "（这个窗口可以关掉，隧道在后台继续跑；断了就再双击一次）"
Start-Sleep -Seconds 3

