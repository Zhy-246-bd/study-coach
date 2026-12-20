#!/usr/bin/env pwsh
# 直接跑原生单元测试。
#
# 为什么要这个脚本：
#   Gradle 的 testDebugUnitTest 在当前环境会失败，因为测试 worker 子进程
#   拿不到 classpath（ClassNotFoundException: GradleWorkerMain），
#   这是沙箱对子进程管道的限制，不是代码问题。
#   这里直接用 JUnitCore 跑已经编译好的测试类，结果一样可信。
#
# 用法：
#   1. 先确保测试类编译过：gradlew compileDebugUnitTestKotlin
#   2. .\run-unit-tests.ps1

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$jbr = "C:\Program Files\Android\Android Studio\jbr\bin\java.exe"

$testClasses = Join-Path $here "app\build\intermediates\built_in_kotlinc\debugUnitTest\compileDebugUnitTestKotlin\classes"
$mainClasses = Join-Path $here "app\build\intermediates\built_in_kotlinc\debug\compileDebugKotlin\classes"

if (-not (Test-Path $testClasses)) {
    Write-Host "测试类还没编译，先跑：" -ForegroundColor Yellow
    Write-Host "  `$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'; .\gradlew.bat compileDebugUnitTestKotlin"
    exit 1
}

# 从 Gradle 缓存里找依赖
function Find-Jar($pattern) {
    $hit = Get-ChildItem "$env:USERPROFILE\.gradle\caches\modules-2" -Recurse -Filter $pattern -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -notmatch "sources|javadoc" } | Select-Object -First 1
    if ($hit) { return $hit.FullName }
    return $null
}

$jars = @(
    (Find-Jar "junit-4*.jar"),
    (Find-Jar "hamcrest-core-*.jar"),
    (Find-Jar "kotlin-stdlib-2*.jar")
) | Where-Object { $_ }

$cp = (@($testClasses, $mainClasses) + $jars) -join ";"

$classes = @(
    "com.zhy.studycoach.data.FocusSessionMathTest",
    "com.zhy.studycoach.data.StreaksTest",
    "com.zhy.studycoach.notify.ReminderMessageTest"
)

Write-Host "运行 $($classes.Count) 个测试类..." -ForegroundColor Cyan
& $jbr "-Dfile.encoding=UTF-8" -cp $cp org.junit.runner.JUnitCore @classes
exit $LASTEXITCODE