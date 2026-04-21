Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$rootPath = (Get-Location).Path

Write-Host ""
Write-Host "=== Public Repo Audit ===" -ForegroundColor Cyan
Write-Host "Root: $rootPath" -ForegroundColor DarkGray

$patterns = @(
    'C:\\Users\\',
    'Brandon Caylor',
    'Desktop\\',
    'Documents\\',
    '[A-Za-z]:\\',
    'Set-Location\s+"[A-Za-z]:\\',
    'cd\s+/d\s+"[A-Za-z]:\\',
    '\.tmp',
    'Start-Transcript',
    'YOUR_REPO',
    'New project'
)

Write-Host ""
Write-Host "[1/3] Scanning files..." -ForegroundColor Yellow

$files = Get-ChildItem -Recurse -File | Where-Object {
    $_.FullName -notmatch '\\node_modules\\|\\dist\\|\\.git\\'
}

$findings = @()

foreach ($file in $files) {
    try {
        $content = Get-Content $file.FullName -Raw -ErrorAction Stop
    } catch {
        continue
    }

    foreach ($pattern in $patterns) {
        if ($content -match $pattern) {
            $findings += "$($file.FullName): MATCH -> $pattern"
        }
    }
}

Write-Host ""
Write-Host "[2/3] Checking clutter..." -ForegroundColor Yellow

$clutter = @(Get-ChildItem -Recurse -Force -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -match 'node_modules|\.log|\.tmp|outputs'
})

Write-Host ""
Write-Host "[3/3] Checking package.json..." -ForegroundColor Yellow

$pkgWarn = @()

if (Test-Path "package.json") {
    $pkg = Get-Content package.json -Raw | ConvertFrom-Json

    if (-not $pkg.name) { $pkgWarn += "Missing name" }
    if (-not $pkg.version) { $pkgWarn += "Missing version" }
    if (-not $pkg.license) { $pkgWarn += "Missing license" }
} else {
    $pkgWarn += "No package.json found"
}

Write-Host ""
Write-Host "=== RESULTS ===" -ForegroundColor Cyan

if ($findings.Count -eq 0) {
    Write-Host "No path/personal leaks found" -ForegroundColor Green
} else {
    Write-Host "Potential issues:" -ForegroundColor Red
    $findings | Sort-Object -Unique | ForEach-Object { Write-Host $_ }
}

if (@($clutter).Count -gt 0) {
    Write-Host ""
    Write-Host "Clutter found:" -ForegroundColor Red
    $clutter | Select-Object -ExpandProperty FullName | ForEach-Object { Write-Host $_ }
}

if ($pkgWarn.Count -gt 0) {
    Write-Host ""
    Write-Host "package.json warnings:" -ForegroundColor Yellow
    $pkgWarn | ForEach-Object { Write-Host $_ }
}

Write-Host ""
Write-Host "Audit complete." -ForegroundColor Cyan