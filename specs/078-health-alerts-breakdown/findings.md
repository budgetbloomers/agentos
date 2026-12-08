# Findings: Health Alerts Breakdown

## Live alerts (US2) — read 2026-12-08 06:40 SAST

Read as a health recipient (`GET /api/kv?key=health-alerts`). Five alerts were live. **Every one is a true condition in
the data, not a false alarm** — none needs a code fix; each clears itself when its cause is fixed. Names are left out on
purpose (non-negotiable 10).

| Alert | Since | Verdict | Cause | What clears it | Snooze |
|-------|-------|---------|-------|----------------|--------|
| `agent-list-out-of-sync` | the list | True | One team leader on the latest Agent List has no login. Team leaders are reported, never invented (non-negotiable 13), so a person must create it | Create the team leader's account, then re-upload the latest Agent List | No (not on `SNOOZABLE`) |
| `vt-upload-gap` | 2026-12-07 | True | No VT · BI Active Fitted file for Mon 7 Dec (Scheduled & Missed for that day IS committed) | Load Mon 7 Dec's BI Active Fitted file on the Upload Station's VT slot | Yes |
| `vt-schedulers-stale` | 2026-11-26 | True | The newest VT · Schedulers Data sheet is Wed 25 Nov; the daily files have moved on | Upload a current Schedulers Data sheet | Yes |
| `vt-budget-missing` | 2026-11-26 | True — **it moves scores** | December's VT budgets were never entered, so every VT card scores Target Achievement against November's (each card says so; digest `rating.budgetCycle = cycle-2026-11`) | VAS Upload Station → "Vehicle Tracking — cycle targets" → enter December | Yes |
| `vt-unmatched` | 2026-11-26 | True | 140 of the month's VT sales (8%) name 21 sellers the Agent List cannot place, 18 of them leavers — those sales credit nobody | Expected for leavers; for the other 3, add or correct them on the Agent List | Yes |

The VT agent scores themselves were checked the same morning (digest rebuilt 06:30 by the office-PC tick; GitHub's tick
has not run since 2026-09-16): 34 VT agents, 28 rated, 6 waiting on scheduling; the VAS-fed drivers run to 2026-12-07
for all 34 (QA measured for 25, Talk 26, Attendance 28 — the gaps are agents with no worked session or no evaluation yet);
Conversion is unscored for all 28 because no VT conversion target is set (spec 074, by design).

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
