````powershell
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

# EDIT THESE 3 VALUES ONLY
$RepoName = "failure-ledger-analyzer"
$GitHubOwner = "ragnarok268"
$XUrl = "https://x.com/EinherjarLabs"

$RepoUrl = "https://github.com/$GitHubOwner/$RepoName"
$IssuesUrl = "$RepoUrl/issues"

function Write-Utf8File {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Content
    )

    $fullPath = Join-Path (Get-Location).Path $Path
    $dir = Split-Path -Parent $fullPath

    if ($dir -and -not (Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($fullPath, $Content, $utf8NoBom)
}

$readme = @"
# Failure Ledger Analyzer

Failure Ledger Analyzer is a local-first MVP for quickly classifying weird AI or system issues into a small set of deterministic failure patterns.

It helps answer three practical questions fast:

- What likely failed?
- Why did it likely fail?
- What direction should I investigate next?

It is intentionally diagnostic-only. It does not connect to cloud services, store data in a database, or generate exact implementation steps.

## What The Tool Does

- Accepts structured issue input from a JSON file, stdin, or interactive prompts.
- Classifies the report into one of seven v1 failure classes.
- Produces structured JSON plus readable CLI output.
- Uses deterministic weighted rules only.
- Shows matched signals, ambiguity state, and confidence reasoning for debugging.

## What It Does Not Do

- It is not a full observability platform.
- It is not a hosted or cloud service.
- It does not auto-fix bugs.
- It does not provide stack-specific implementation steps, file edits, or patches.
- It does not use an LLM in v1.

This is the free diagnostic layer, not a full fix engine.

## Failure Classes

- `STATE_MISMATCH`: one part of the system reflects new state while another still behaves as if old state is true.
- `RETRY_DRIFT`: retries, replays, or duplicate attempts push the final outcome away from the intended single result.
- `TOOL_LOOP`: a planner, agent, or automation layer repeats the same step or tool without real progress.
- `STALE_CACHE`: stale or delayed read paths keep showing old data after the source of truth changed.
- `OUTPUT_MISMATCH`: output looks superficially valid but misses the real task or acceptance criteria.
- `CONFIG_DESYNC`: environments, versions, or flags disagree and produce different behavior.
- `OTHER`: evidence is too weak, mixed, or novel to force one of the current classes.

## Install

```bash
npm install
npm run build
````

## Usage

```bash
node dist/index.js analyze test/fixtures/state_mismatch.json
node dist/index.js analyze --stdin
node dist/index.js analyze --interactive
node dist/index.js run-fixtures
node dist/index.js explain-classes
```

## Example Input

```json
{
  "system": "payments + rate limiter",
  "context": "A user hit a billing hold and paid to clear it.",
  "problem": "Payment accepted but rate limit not cleared.",
  "observed_behavior": "The account page shows the payment succeeded, but API calls are still blocked and the service behaves like the old limit is active.",
  "expected_behavior": "Once payment is accepted, the account should be unblocked immediately.",
  "trigger": "After the payment confirmation event arrived.",
  "signals": [
    "accepted but blocked",
    "shows correct state but old behavior",
    "not synced"
  ]
}
```

## Example Output

The CLI returns:

* likely failure class
* confidence
* why it matched
* cause -> effect chain
* next investigation direction
* ambiguity state
* compact scoring context

## When This Helps But You're Still Stuck

If the tool pointed you in the right direction but you still have a real, production-impacting issue:

* Open an issue: $IssuesUrl
* X: $XUrl

I focus on real failure-pattern diagnosis, not general support.

## Repository

* Repo: $RepoUrl
* Issues: $IssuesUrl
* X: $XUrl
  "@

Write-Utf8File -Path "README.md" -Content $readme

Write-Host ""
Write-Host "README.md written successfully." -ForegroundColor Green
Write-Host "Repo URL: $RepoUrl" -ForegroundColor Cyan
Write-Host "Issues URL: $IssuesUrl" -ForegroundColor Cyan
Write-Host "X URL: $XUrl" -ForegroundColor Cyan

```
```
