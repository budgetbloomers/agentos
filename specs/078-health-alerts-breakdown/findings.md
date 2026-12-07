# Findings: Health Alerts Breakdown

## Live alerts (US2) — BLOCKED

The live alert list could not be read on 2026-12-07: the recipient sign-in token saved as the environment's network
secret for the Worker host is refused (HTTP 401 "not signed in"). Tasks T011–T015 stay open until it is replaced
(without the quote marks the browser console prints around it).

## Found in the code (no live data needed)

### help-center-unreachable / help-center-pipeline-missing rewrote the alert list every ten minutes
- **Verdict**: defect (noise, not a false alarm — the alert itself is real when it fires).
- **Cause**: both alerts set `since` to the CURRENT time (`worker/src/health.mjs`, the Help Center block in
  `evaluateFreshness`). The cron writes `kv:health-alerts` whenever `id + since + message` changes, so while either
  alert was active the row was rewritten on every tick, and "since" never meant since.
- **Fix**: `since: 'help-center'` — a tag, like `'rake'` / `'db'`; the time it became active is now `firstSeen`.
  A change in the error text still rewrites (the message is part of the comparison).
- **Guard**: `verify-health-list.mjs` §F "an unchanged tick writes NOTHING" — its empty fixture raises
  help-center-unreachable, and failed before the fix.
- **Owner**: none — fixed in code (spec 078).
