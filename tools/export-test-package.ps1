#Requires -Version 5.1
<#
.SYNOPSIS
    导出 TRPG 翻译工坊的测试包（trpg-pdf-forge + sheet-demo-project + README-FIRST.txt）。

.DESCRIPTION
    从仓库根目录打包，产物放到仓库旁边的 releases\，旧包自动归档到 oldversion\。

    1. 从 trpg-pdf-forge/package.json 读版本号，作为包名的一部分。
    2. 清理 __pycache__ 等临时产物，避免打进压缩包。
    3. 默认先跑 node --test；不通过就不打包。
    4. 把 releases\ 里旧的 zip / .sha256 移入 oldversion\，保证每次更新都产出新包。
    5. 按原始测试包的目录结构打包，并生成 .sha256 校验文件。
    6. 用 npm pack 生成可直接安装的 tarball（local-mystery-atelier-ui-<版本>.tgz）及其 .sha256。

.PARAMETER WorkspaceRoot
    仓库根目录（含 trpg-pdf-forge、sheet-demo-project、README-FIRST.txt）。默认是本脚本所在目录的上级。

.PARAMETER OutputDir
    输出目录，默认 <仓库父目录>\releases。

.PARAMETER ArchiveDir
    旧压缩包归档目录，默认 <仓库父目录>\oldversion。

.PARAMETER SkipTests
    跳过测试直接打包（不建议）。

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\export-test-package.ps1
#>
[CmdletBinding()]
param(
    [string]$WorkspaceRoot = '',
    [string]$OutputDir = '',
    [string]$ArchiveDir = '',
    [string]$NodeExe,
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

function Write-Step([string]$Text) { Write-Host "`n== $Text ==" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  [OK] $Text" -ForegroundColor Green }
function Write-Info([string]$Text) { Write-Host "  $Text" -ForegroundColor Gray }

function Resolve-Node {
    param([string]$Explicit)
    if ($Explicit) {
        if (-not (Test-Path -LiteralPath $Explicit)) { throw "指定的 node 不存在：$Explicit" }
        return $Explicit
    }
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidate = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
    if (Test-Path -LiteralPath $candidate) { return $candidate }
    throw '找不到 node.exe，无法跑测试；可加 -SkipTests 或传 -NodeExe。'
}

function Clear-Transient {
    param([string]$Root)
    Get-ChildItem -LiteralPath $Root -Recurse -Directory -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -in @('__pycache__', '.pytest_cache') } |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force }
    Get-ChildItem -LiteralPath $Root -Recurse -File -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -in @('.DS_Store', 'Thumbs.db') -or $_.Extension -eq '.log' } |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }
}

function Clear-PackageNoise {
    param([string]$Root)
    # 测试或本机试跑可能在插件目录里留下 trpg-projects / trpg-sheets；它们不是插件内容。
    foreach ($name in @('trpg-projects', 'trpg-sheets', 'node_modules')) {
        $path = Join-Path $Root $name
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
}

if (-not $WorkspaceRoot) { $WorkspaceRoot = Split-Path -Path $PSScriptRoot -Parent }
$workspace = [System.IO.Path]::GetFullPath($WorkspaceRoot).TrimEnd('\')
$repoParent = Split-Path -Path $workspace -Parent
if (-not $OutputDir) { $OutputDir = Join-Path $repoParent 'releases' }
if (-not $ArchiveDir) { $ArchiveDir = Join-Path $repoParent 'oldversion' }
$OutputDir = [System.IO.Path]::GetFullPath($OutputDir).TrimEnd('\')
$ArchiveDir = [System.IO.Path]::GetFullPath($ArchiveDir).TrimEnd('\')

$plugin = Join-Path $workspace 'trpg-pdf-forge'
$sheetDemo = Join-Path $workspace 'sheet-demo-project'
$readmeFirst = Join-Path $workspace 'README-FIRST.txt'

Write-Step '预检'
Write-Info "仓库：$workspace"
Write-Info "输出：$OutputDir"
foreach ($required in @($plugin, $sheetDemo, $readmeFirst)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "缺少打包内容：$required" }
}
$pkg = Get-Content -LiteralPath (Join-Path $plugin 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
$version = $pkg.version
Write-Ok "版本：$version（$($pkg.name)）"

Write-Step '清理临时产物'
Clear-Transient -Root $plugin
Write-Ok '__pycache__ / .log / .DS_Store 已清理'

$node = Resolve-Node -Explicit $NodeExe

if (-not $SkipTests) {
    Write-Step '运行测试'
    Push-Location -LiteralPath $plugin
    try {
        $output = & $node --test 'test/*.test.mjs' 2>&1
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($code -ne 0) {
        $output | Select-Object -Last 40 | Out-Host
        throw "测试未通过（exit $code），未生成测试包。"
    }
    $output | Where-Object { $_ -match '^ℹ (tests|pass|fail)' } | ForEach-Object { Write-Info $_ }
    Write-Ok '测试通过'
}

Write-Step '归档旧压缩包'
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
New-Item -ItemType Directory -Force -Path $ArchiveDir | Out-Null
$previous = @(Get-ChildItem -LiteralPath $OutputDir -File -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like '*.zip' -or $_.Name -like '*.zip.sha256' -or $_.Name -like '*.tgz' -or $_.Name -like '*.tgz.sha256' })
foreach ($file in $previous) {
    Move-Item -LiteralPath $file.FullName -Destination (Join-Path $ArchiveDir $file.Name) -Force
    Write-Info "归档：$($file.Name)"
}
if ($previous.Count -eq 0) { Write-Info '没有旧压缩包需要归档' }

Write-Step '打包'
$date = Get-Date -Format 'yyyy-MM-dd'
$zipName = "TRPG-Studio-plugin-test-$date-v$version.zip"
$zipPath = Join-Path $OutputDir $zipName
if (Test-Path -LiteralPath $zipPath) {
    $zipName = "TRPG-Studio-plugin-test-$date-v$version-" + (Get-Date -Format 'HHmmss') + '.zip'
    $zipPath = Join-Path $OutputDir $zipName
}
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("trpg-test-package-" + (Get-Date -Format 'HHmmss'))
try {
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    Copy-Item -LiteralPath $plugin -Destination (Join-Path $stage 'trpg-pdf-forge') -Recurse -Force
    Copy-Item -LiteralPath $sheetDemo -Destination (Join-Path $stage 'sheet-demo-project') -Recurse -Force
    Copy-Item -LiteralPath $readmeFirst -Destination $stage -Force
    Clear-PackageNoise -Root (Join-Path $stage 'trpg-pdf-forge')
    Clear-Transient -Root $stage
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath -CompressionLevel Optimal -Force
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}

$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
$hashFile = "$zipPath.sha256"
Set-Content -LiteralPath $hashFile -Value ("{0}  {1}" -f $hash, $zipName) -Encoding ascii

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$entryCount = $zip.Entries.Count
$zip.Dispose()

Write-Step '打包可安装 bundle'
# 测试包是给人解压/分发的；要让 DSH 直接安装，必须是 npm pack 出来的 tarball
# （package/ 根下带 package.json，含 dsh.bundle.patch）。
$npm = Join-Path (Split-Path -Path $node -Parent) 'npm.cmd'
if (-not (Test-Path -LiteralPath $npm)) {
    $found = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $found) { throw '找不到 npm.cmd，无法生成可安装 bundle。' }
    $npm = $found.Source
}
Push-Location -LiteralPath $plugin
try {
    $packed = @(& $npm pack --pack-destination $OutputDir --silent 2>&1)
    $packCode = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($packCode -ne 0) {
    $packed | Select-Object -Last 20 | Out-Host
    throw "npm pack 失败（exit $packCode），未生成可安装 bundle。"
}
$tgzName = @($packed | Where-Object { $_ -match '\.tgz$' })[-1]
if (-not $tgzName) { throw 'npm pack 未报告 .tgz 文件名。' }
$tgzName = ([string]$tgzName).Trim()
$tgzPath = Join-Path $OutputDir $tgzName
$tgzHash = (Get-FileHash -LiteralPath $tgzPath -Algorithm SHA256).Hash
$tgzHashFile = "$tgzPath.sha256"
Set-Content -LiteralPath $tgzHashFile -Value ("{0}  {1}" -f $tgzHash, $tgzName) -Encoding ascii

$sizeMB = [math]::Round((Get-Item -LiteralPath $zipPath).Length / 1MB, 2)
$tgzSizeMB = [math]::Round((Get-Item -LiteralPath $tgzPath).Length / 1MB, 2)
Write-Step '完成'
Write-Ok "测试包：$zipPath"
Write-Info "条目 $entryCount 个，$sizeMB MB"
Write-Info "SHA-256：$hash"
Write-Info "校验文件：$hashFile"
Write-Info "可安装 bundle：$tgzPath"
Write-Info "$tgzSizeMB MB，SHA-256：$tgzHash"
Write-Info "旧包归档：$ArchiveDir"
