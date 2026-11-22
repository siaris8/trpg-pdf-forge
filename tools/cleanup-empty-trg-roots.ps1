# Remove empty TRPG roots and prune them from trpg-studio-roots.json.
# Default is dry-run; pass -Apply to delete.
param(
    [switch]$Apply,
    [string]$ProfileDir = (Join-Path $env:USERPROFILE '.dsh')
)

$ErrorActionPreference = 'Stop'
$rootsFile = Join-Path $ProfileDir 'trpg-studio-roots.json'
if (-not (Test-Path -LiteralPath $rootsFile)) {
    Write-Host "roots file not found: $rootsFile"
    exit 0
}

$data = Get-Content -LiteralPath $rootsFile -Raw -Encoding utf8 | ConvertFrom-Json
$projectRoots = @($data.projects)
$sheetRoots = @($data.sheets)
$all = @($projectRoots + $sheetRoots | Select-Object -Unique)
$removed = @()
$kept = @()

foreach ($root in $all) {
    if (-not (Test-Path -LiteralPath $root)) {
        Write-Host "MISSING  $root"
        $removed += $root
        continue
    }
    $entries = @(Get-ChildItem -LiteralPath $root -Force -ErrorAction SilentlyContinue)
    if ($entries.Count -eq 0) {
        Write-Host "EMPTY    $root"
        $removed += $root
        if ($Apply) {
            Remove-Item -LiteralPath $root -Force
        }
    } else {
        $kept += $root
    }
}

$nextProjects = @($projectRoots | Where-Object { $kept -contains $_ })
$nextSheets = @($sheetRoots | Where-Object { $kept -contains $_ })
if ($Apply) {
    $next = [ordered]@{
        version = 1
        projects = $nextProjects
        sheets = $nextSheets
    }
    $json = $next | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($rootsFile, $json + "`n", (New-Object System.Text.UTF8Encoding($false)))
}

Write-Host ""
Write-Host "empty/missing roots: $($removed.Count)"
Write-Host "kept roots:          $($kept.Count)"
Write-Host "mode:                $(if ($Apply) { 'APPLIED' } else { 'DRY-RUN (add -Apply)' })"
foreach ($root in $kept) { Write-Host "KEEP     $root" }
