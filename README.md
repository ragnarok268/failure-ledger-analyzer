# failure-ledger-analyzer

Failure Ledger Analyzer is a local-first CLI for classifying weird AI and system failures into a small set of diagnostic patterns.

Repo: [github.com/ragnarok268/failure-ledger-analyzer](https://github.com/ragnarok268/failure-ledger-analyzer)

## What It Does

- Takes structured issue input from a file, stdin, or interactive prompts
- Classifies likely failure patterns with deterministic rules
- Explains the likely cause in plain English
- Shows confidence, matched signals, and a simple investigation direction
- Works locally with JSON files only

## What It Does Not Do

- It is not a hosted service
- It is not a full observability platform
- It does not auto-fix bugs
- It does not generate stack-specific implementation steps
- It does not use an LLM in v1

## Install

```bash
npm install
npm run build
```

## Basic Usage

```bash
npm run analyze:example
node dist/index.js analyze test/fixtures/state_mismatch.json
node dist/index.js analyze --stdin
node dist/index.js analyze --interactive
node dist/index.js explain-classes
node dist/index.js run-fixtures
```

## Example Input

```json
{
  "system": "api-auth",
  "context": "user logs in successfully but authorization state does not update everywhere",
  "problem": "login succeeds but the app still behaves like the user is not fully signed in",
  "observed_behavior": "the session is created and the UI shows the user as logged in, but protected routes still deny access",
  "expected_behavior": "after login, both the displayed session state and route authorization state should allow dashboard access",
  "trigger": "login event",
  "signals": [
    "authenticated but blocked",
    "shows logged in but behaves logged out",
    "correct state but old behavior",
    "auth state not synced across layers"
  ]
}
```

## Failure Classes

- `STATE_MISMATCH`: one layer updates, another still enforces old truth
- `RETRY_DRIFT`: retries or replays create duplicate or diverging outcomes
- `TOOL_LOOP`: the system repeats the same step without progress
- `STALE_CACHE`: user-visible reads stay old after fresh writes
- `OUTPUT_MISMATCH`: output looks valid but misses the real task
- `CONFIG_DESYNC`: local, staging, or production runtime settings diverge
- `OTHER`: the evidence is too weak or too mixed to force a class

## Contact

For real, higher-impact issues:

- Issues: [https://github.com/ragnarok268/failure-ledger-analyzer/issues](https://github.com/ragnarok268/failure-ledger-analyzer/issues)
- X: [https://x.com/EinherjarLabs](https://x.com/EinherjarLabs)

If you open an issue, include the input, the tool output, and the impact.
