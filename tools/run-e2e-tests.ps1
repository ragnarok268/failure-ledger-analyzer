$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=== E2E TEST START ===" -ForegroundColor Cyan

# ---- ENV ----
Write-Host ""
Write-Host "[ENV]" -ForegroundColor Yellow

node -v
if ($LASTEXITCODE -ne 0) { throw "Node failed" }

npm -v
if ($LASTEXITCODE -ne 0) { throw "npm failed" }

# ---- INSTALL ----
Write-Host ""
Write-Host "[INSTALL]" -ForegroundColor Yellow

npm install
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }

# ---- BUILD ----
Write-Host ""
Write-Host "[BUILD]" -ForegroundColor Yellow

npm run build
if ($LASTEXITCODE -ne 0) { throw "build failed" }

# ---- TEST ----
Write-Host ""
Write-Host "[TEST]" -ForegroundColor Yellow

npm test
if ($LASTEXITCODE -ne 0) { throw "tests failed" }

# ---- BASIC RUN ----
Write-Host ""
Write-Host "[BASIC RUN]" -ForegroundColor Yellow

node dist/index.js analyze test/fixtures/state_mismatch.json
if ($LASTEXITCODE -ne 0) { throw "basic run failed" }

# ---- FIXTURE CHECK ----
Write-Host ""
Write-Host "[FIXTURE CHECK]" -ForegroundColor Yellow

node dist/index.js run-fixtures
if ($LASTEXITCODE -ne 0) { throw "fixture run failed" }

# ---- STDIN TEST ----
Write-Host ""
Write-Host "[STDIN TEST]" -ForegroundColor Yellow

$json = @'
{"system":"billing-ai","context":"limit reached","problem":"paid but still blocked","observed_behavior":"still denied","expected_behavior":"access restored","trigger":"payment","signals":["accepted but still blocked"]}
'@

$tempFile = Join-Path $PWD ".tmp-e2e-stdin.json"
Set-Content -Path $tempFile -Value $json -Encoding UTF8

Get-Content $tempFile -Raw | node dist/index.js analyze --stdin
if ($LASTEXITCODE -ne 0) { throw "stdin test failed" }

Remove-Item $tempFile -Force

Write-Host ""
Write-Host "=== ALL TESTS PASSED ===" -ForegroundColor Green