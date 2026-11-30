# Package the project into a tar.gz for uploading to a server.
# Usage: powershell -ExecutionPolicy Bypass -File tools\deploy\package.ps1

$ErrorActionPreference = 'Stop'

$project = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$parent = Split-Path $project -Parent
$target = Join-Path $parent 'study-coach-app.tar.gz'

if (Test-Path $target) { Remove-Item $target -Force }

Push-Location $parent
try {
    tar -czf 'study-coach-app.tar.gz' `
        --exclude 'study-coach-app/node_modules' `
        --exclude 'study-coach-app/.next' `
        --exclude 'study-coach-app/data' `
        --exclude 'study-coach-app/shots' `
        --exclude 'study-coach-app/.npm-cache' `
        --exclude 'study-coach-app/.git' `
        --exclude 'study-coach-app/tools/cloudflared.exe' `
        'study-coach-app'
}
finally {
    Pop-Location
}

$size = [math]::Round((Get-Item $target).Length / 1MB, 1)
Write-Host ""
Write-Host "Done: $target ($size MB)" -ForegroundColor Green
Write-Host ""
Write-Host "Next:"
Write-Host "  scp `"$target`" root@YOUR_IP:/root/"
Write-Host ""
Write-Host "NOTE: the package contains .env.local (API key). Keep it private." -ForegroundColor Yellow
