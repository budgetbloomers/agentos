# Research: Health Alerts Breakdown

## R1 — Where "active since" comes from
- Decision: the cron stores `firstSeen` per alert id in the `kv:health-alerts` value; an id present in the
  previous value keeps its firstSeen, a new id gets now; an id that disappears loses it (a return restarts the clock).
- Rationale: an alert's own `since` is sometimes a timestamp and sometimes a tag ('rake', 'db', 'wimpy-hl'), so
  it cannot be shown as a time. The previous value is already read each tick — no extra subrequest.
- The write decision (`changed`) keeps comparing id+since+message only, so firstSeen never causes a write.
- Alternatives: a history table (migration, more writes) — rejected.

## R2 — Where snoozes live
- Decision: new `rules` row `kv:health-snoozes` = `{ "<alert id>": {by, at, until} }`, written only by
  `POST /api/health/snooze` (recipients only), compare-and-set on `updated_at`; expired entries pruned on write.
- Rationale: shared across the four recipients (one person's snooze is everyone's, as the spec says); no migration.
- The cron does NOT read it: snoozing changes what is painted, never what is detected.

## R3 — Which alerts can be snoozed
- Decision: an allow-list `SNOOZABLE` in `worker/src/health.mjs` (source-stale, vt-upload-gap, vt-schedulers-stale,
  vt-budget-missing, referrals-slot-missed, coaching-stale, coaching-incomplete, agent-digest-stale,
  digest-behind-store, vas-state-stale, cb-config-stale, agent-list-review, vt-unmatched, wimpy-board,
  wimpy-hl-stuck, wimpy-hl-not-configured) and a deny-list `NEVER_SNOOZE` (uploads-not-persisting, saves-failing,
  runner-silent, verification-failed, agent-digest-wrong-month, agent-list-not-published, database-size,
  rake-stuck, scheduled-step-failing). An id on neither list is not snoozable (fail closed).
- Rationale: FR-007/FR-010; a new alert added later is unsnoozable until someone decides otherwise.

## R4 — Snooze length
- Decision: until 23:59:59 SAST of the day it was set (UTC+2, no DST — the existing `sast()` convention).

## R5 — One banner, two apps
- Decision: the banner block is copied byte-identical between `<!-- HEALTH-BANNER BEGIN/END -->`-style
  markers in both apps; `verify-health-list` fails on drift.
- Rationale: `tools/prepare-site.js` inlines companions only for nicks_code/agent/agent-preview, not the root Ops app.

## R6 — The live feed for findings
- Decision: findings are written from the live `GET /api/kv?key=health-alerts` read as a recipient
  (environment network secret for the Worker host, `X-Cbx-Client: v5` header).
- Status 2026-12-07: the saved token is refused (401); `findings.md` is blocked until it is replaced.

## R7 — CORS
- Decision: the new route is POST with `Content-Type: application/json` and `Authorization` — both already in
  the allow-list; no client header change, so no 24 h preflight risk (NN14a). `verify-cors-headers --live` still
  runs post-deploy.
