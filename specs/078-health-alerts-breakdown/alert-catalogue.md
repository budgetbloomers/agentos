# Alert catalogue — every alert the bottom banner can show

Investigation for spec 078 (2026-12-07). Source: `worker/src/health.mjs` (`evaluateFreshness` and the
checks after it) and `worker/src/vt-health.mjs`; painted by `__healthPoll` in `nicks_code/index.html`
(~L1986). Code facts only — the LIVE list was not readable from the cloud session (Worker host blocked,
and alerts are served only to the four health recipients).

## How the banner works (why it looks the way it does)

- ONE banner, fixed at the bottom of EVERY page of every app — the same banner on the VAS tab and the
  Vehicle Tracking tab. It is not tab-specific.
- It shows ONLY the first alert's text, then "(+N more)". The other N alerts cannot be read anywhere on
  the page. Critical alerts sort first.
- RED = at least one `critical`; AMBER = warnings only (Nick, 2026-09-18).
- Seen only by the health recipients (`HEALTH_RECIPIENTS`, worker/src/index.mjs L310 — four usernames).
- "Persistent" is by design: an alert clears itself only when the cron (every ten minutes) finds the
  condition gone. There is no dismiss/acknowledge.

## Alerts that can paint the banner RED (critical)

| Id | Fires when | Clears when |
|----|-----------|-------------|
| uploads-not-persisting | files keep arriving but neither app has saved its state | an app saves |
| saves-failing | saves are being refused | saves succeed again |
| agent-digest-wrong-month | the live agent digest is for a past month | engine publishes the current month |
| runner-silent | the scheduled runner (GitHub) has stopped reporting | runner reports again |
| verification-failed | a nightly `verify-*` run is red | next run is green |
| scheduled-step-failing | a step fails repeatedly — critical if credentials or Rake/lake | the step succeeds |
| source-stale | an expected data source is 2+ days late (1 day = amber) | the file is uploaded |
| agent-list-out-of-sync | list ↔ logins ↔ campaigns disagree (critical rows) | integrity view is clean |
| agent-list-not-published | the latest Agent List upload was refused | a valid list is published |
| rake-stuck | a large-file upload is stuck / stalled / dead-lettered | Upload Station → Large files cleared |
| help-center-unreachable | HighLevel refuses the Help Center | HighLevel answers |
| database-size | database ≥ 6 GB or ≤ 7 days from critical | size drops |
| vt-upload-gap | a VT daily file kind missing on 2+ working days (1 = amber) | the files are uploaded |
| vt-schedulers-stale | Schedulers Data sheet 5+ working days behind (1–4 = amber) | a newer sheet is uploaded |
| vt-budget-missing | NO VT budgets exist at all (only last month's = amber) | targets entered in Upload Station |

## Warnings (amber; they show as "+N more" behind a red one)

vas-state-stale, cb-config-stale, agent-digest-stale, digest-behind-store, ops-relay-no-store-moved,
runner-never-ran, help-center-pipeline-missing, agent-list-review, database-health-unreadable,
coaching-stale, coaching-incomplete, referrals-slot-missed, vt-digest-stale, vt-staging-stuck,
vt-db-size, vt-unmatched, wimpy-board, wimpy-hl-stuck, wimpy-hl-not-configured, wimpy-ledger-failed.

## Likely persistent ones (to confirm against the live list)

Alerts that only a human action clears stay up until someone acts: source-stale / vt-upload-gap /
vt-schedulers-stale (a file not uploaded), vt-budget-missing (targets not entered),
agent-list-not-published (a bad sheet), rake-stuck (a stuck large file), runner-silent /
scheduled-step-failing (GitHub runner or its secrets). The December VT rollover makes vt-budget-missing
and vt-upload-gap especially likely now.
