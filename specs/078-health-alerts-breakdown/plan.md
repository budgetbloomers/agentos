# Implementation Plan: Health Alerts Breakdown

**Branch**: `ccr-04debbd5-mvcshc` (spec dir 078-health-alerts-breakdown) | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/078-health-alerts-breakdown/spec.md`

## Summary

Recipients see one bottom banner on every page with only the first alert and "(+N more)". This feature
(1) records when each alert first became active, (2) lets the banner open into a list of every alert with
"active since", the clearing action and — for routine alerts — a shared "snooze until end of day", (3)
produces a written finding for every alert live today, and (4) fixes any false alarm behind a guard.
Approach: the cron keeps a `firstSeen` per alert id inside the existing `kv:health-alerts` value; snoozes
live in a new `kv:health-snoozes` row written only through a recipients-only Worker route; the Worker merges
snoozes into the recipients' read; both apps paint the same banner block (two copies, drift-guarded).

## Technical Context

**Language/Version**: Worker = ES modules on Cloudflare Workers; pages = ES5 inline script (no build step)
**Primary Dependencies**: none new (existing Worker `DB` helper over Supabase PostgREST)
**Storage**: Supabase `rules` table rows `kv:health-alerts` (extended) and `kv:health-snoozes` (new); no migration
**Testing**: `nicks_code/diagnostics/verify-*.mjs` (Node + Playwright Chromium) — new `verify-health-list.mjs`; existing `verify-store-freshness`, `verify-health-loud`, `verify-vt-health` must stay green
**Target Platform**: Cloudflare Worker (FREE plan: 10 ms CPU, 50 subrequests) + Pages (PULSE `nicks_code/index.html`, Ops `Chatterbox_AgentOS_Analytics.html`)
**Project Type**: web service + two single-file web apps
**Performance Goals**: list opens in one click with no extra network call (data already in the poll)
**Constraints**: zero extra subrequests on the cron's no-change tick; +1 select on the recipients' 3-minute poll; no new CORS header or method (POST only); `firstSeen` must not cause a write on an unchanged tick
**Scale/Scope**: ≤ ~40 alert ids, 4 recipients, 2 apps

## Constitution Check

| Principle | Verdict |
|-----------|---------|
| I. Engine decides, page paints | PASS — severity, snoozability, firstSeen and "snoozed" are decided in the Worker; the page only paints. |
| II. Absence is not a nought | PASS — an unreadable feed shows nothing, never "0 alerts"; a missing firstSeen reads "since unknown", never "now". |
| III. Agent List is the record | N/A |
| IV. Like for like | N/A |
| V. Locked down by default | PASS — alerts and the snooze route stay recipients-only, enforced in the Worker; messages pass through `textContent`/`esc()`. |
| VI. Saves acknowledged | PASS — snooze is compare-and-set, answered with the stored state; a failed snooze says so in the list, never a silent no-op. |
| VII. Every rule has a guard | PASS — `verify-health-list.mjs` written first (pure logic + both banners in Chromium + drift check of the two banner copies). |
| VIII. Graph first, memory kept | PASS — change notes per task; graph rebuilt by the Stop hook. |

No violations; Complexity Tracking empty. Re-checked after Phase 1 design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/078-health-alerts-breakdown/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── alert-catalogue.md          # every alert the code can raise (done)
├── findings.md                 # one finding per LIVE alert (needs the live feed)
├── contracts/health-api.md     # GET health-alerts (recipients) + POST /api/health/snooze
└── checklists/requirements.md
```

### Source Code (repository root)

```text
worker/src/health.mjs          # firstSeen carry-over, SNOOZABLE / NEVER_SNOOZE sets, mergeSnoozes()
worker/src/index.mjs           # recipients' GET merges snoozes; POST /api/health/snooze
nicks_code/index.html          # HEALTH-BANNER BEGIN/END block (__healthPoll → list + snooze)
Chatterbox_AgentOS_Analytics.html  # the same block, byte-identical
nicks_code/diagnostics/verify-health-list.mjs   # new guard (+ registered in .github/workflows/verify.yml)
```

**Structure Decision**: extend the existing sentinel and banner in place; no new table, no new app file.
The Ops app is not run through prepare-site's companion inliner, so the banner is shared as a marked block
held identical by the guard (the same pattern as COMPOSITE-CORE and SHARED-AUTH).

## Complexity Tracking

None.
