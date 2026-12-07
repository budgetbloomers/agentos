---
type: "query"
date: "2026-12-07T20:19:56.480068+00:00"
question: "change: spec 078 alert list — firstSeen, snoozes, shared banner block"
contributor: "graphify"
outcome: "useful"
source_nodes: ["runHealthChecks", "snoozeRoute", "__healthPoll"]
---

# Q: change: spec 078 alert list — firstSeen, snoozes, shared banner block

## Answer

worker/src/health.mjs: HEALTH_RECIPIENTS (moved from index.mjs), SNOOZES_KEY, SNOOZABLE/NEVER_SNOOZE/isSnoozable, carryFirstSeen, snoozeUntil, mergeSnoozes, snoozeRoute (after ALERTS_KEY ~L56); runHealthChecks calls carryFirstSeen before the changed compare; help-center alerts since='help-center' (was now → rewrote every tick). worker/src/index.mjs: POST /api/health/snooze before GET /api/kv; recipients' GET health-alerts merges snoozes (one select, key=in). Banner: HEALTH-BANNER BEGIN/END block byte-identical in nicks_code/index.html and Chatterbox_AgentOS_Analytics.html (__cbxHealthPaint/__cbxHealthRow/__cbxHealthSnooze/__healthPoll). Guard: nicks_code/diagnostics/verify-health-list.mjs (--only f|us1|us3), registered in .github/workflows/verify.yml. Env note: pinned Playwright 1.62.1 wants chromium_headless_shell-1234; cloud container has 1243 (symlink), and floor-guard execFileSync default maxBuffer overflows on large diffs.

## Outcome

- Signal: useful

## Source Nodes

- runHealthChecks
- snoozeRoute
- __healthPoll