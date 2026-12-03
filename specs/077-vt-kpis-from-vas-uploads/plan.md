# Implementation Plan: VT agents' KPIs from the usual VAS uploads

**Branch**: `077-vt-kpis-from-vas-uploads` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/077-vt-kpis-from-vas-uploads/spec.md`. Owner constraint for this plan: **"do not break the current system"**.

## Summary

The VT score's QA, Talk Time and Attendance already read the VAS register / dialler / QA stores through PULSE's
`vtVasInputs` (joined by CB — November proves it). The fault is one date: `VTEngine.model()` passes the **VT** `asOf`
(newest Vehicle Tracking upload, 10 Nov) to `vasOf()`, which drops every VAS day after it, so a business month that began
after the newest VT upload has no VAS sessions at all.

The fix is narrow:

1. `vtVasInputs` (PULSE) also returns `through` — the newest day its stores cover inside the window (≤ the month's end).
2. `vasOf()` reads the VAS rows up to that VAS end (`through`), not the VT `asOf`. QA, Talk Time, Attendance then use
   the last five worked sessions / scheduled shifts that exist. **Without `through` it behaves exactly as today** (old
   callers, tests, a build without the new PULSE function).
3. Target Achievement counts only the worked sessions on days the VT files cover (≤ VT `asOf`); with none it falls back
   to today's month rule, and when the month is stale it says it is waiting for the Vehicle Tracking uploads.
4. The rating window carries `vasTo`; the card says "QA, Talk Time and Attendance to <date>" beside the VT dates.
5. The rule book records the window end (`rating.vasWindowEnd`) in both copies with a dated `_changes[]` entry; the
   version string stays `vt-2.0` (nothing about weights, targets or points changes).

No Worker change, no database change, no VAS code path touched. The tick's headless republish already rebuilds the
live business month and the one just closed (November), so FR-009 needs no new job.

## Technical Context

**Language/Version**: JavaScript — ES5 engine (`nicks_code/vt-engine.js`, inlined into PULSE and Agent Analytics builds), PULSE (`nicks_code/index.html`), page (`agent/vt-view.js`)

**Primary Dependencies**: none new

**Storage**: N/A (reads PULSE's existing `S.att`, `S.calls`, `S.evals`)

**Testing**: `verify-vt-rating.mjs`, `verify-vt-engine.mjs`, `verify-vt-oracle.mjs`, `verify-vt-periods.mjs`, `verify-vt-portal.mjs`, `verify-vt-rules.mjs`, `verify-vt-isolation` (in `tools/vt-verify.mjs`), `verify-vt-vas-golden.mjs`, `verify-agent-analytics.mjs`, `verify-composite-core`

**Target Platform**: PULSE (browser + headless republish on the local tick), Agent Analytics page, Cloudflare Pages

**Project Type**: web application — pure engine + paint layer

**Performance Goals**: none new — one extra max-date scan over stores `vtVasInputs` already walks

**Constraints**: engine decides, page paints (NN16); VAS state byte-identical (`verify-vt-isolation`); VAS answer byte-identical (`verify-vt-vas-golden`); an absence is never a 0 (NN6); rule book + `VT_RULES` change together (`verify-vt-rules`)

**Scale/Scope**: 34 live VT agents; 2 business months republished

## Constitution Check

| Rule | How this plan holds it | Status |
|---|---|---|
| "Do not break the current system" (owner) | Backward compatible by construction: `vasOf` uses `through` only when PULSE sends it; every existing suite must pass unchanged except the assertions that encode the old cut-off, which are re-baselined with the reason; VAS paths untouched | PASS |
| NN16 — VT its own module; engine decides, page paints | The window end is decided in `vt-engine.js`; `vt-view.js` only prints `window.vasTo` | PASS |
| NN16 — rule book + `VT_RULES` together, dated `_changes[]` | `rating.vasWindowEnd` added to both, one dated entry | PASS |
| NN6 / NN12 — an absence is not a nought | A driver with no rows stays unmeasured with its reason; TA never counts sessions whose sales were never uploaded | PASS |
| NN12 — VAS rules for leave, holidays, Saturdays, QA | `vtVasInputs` already applies them (`attWeight`, `excusedShare`, `dataOnlyDay`); unchanged | PASS |
| NN11 — VAS figures unchanged | `vtVasInputs` is VT-only (callers: `vt-pages.js` `vasFor`); `verify-vt-isolation` + golden suites | PASS |
| Tests first | Failing engine + portal assertions before the change | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/077-vt-kpis-from-vas-uploads/
├── plan.md · research.md · data-model.md · quickstart.md
├── contracts/rating-window.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code

```text
nicks_code/index.html          # vtVasInputs: + through (VT-only function)
nicks_code/vt-engine.js        # vasOf(code, V, from, vasTo, vtTo, days); driverInputs TA + stale reasons; rating window.vasTo; VT_RULES.rating.vasWindowEnd + _changes
specs/vt_engine_rules.json     # rating.vasWindowEnd + dated _changes[] entry (same text)
agent/vt-view.js               # window sentence names the VAS end; stale notice wording
nicks_code/diagnostics/        # verify-vt-rating / verify-vt-engine / verify-vt-portal: new + re-baselined assertions
CLAUDE.md                      # NN16: one sentence (spec 077)
```

**Structure Decision**: existing files only; no new module.

## Risk register ("do not break the current system")

| Risk | Guard |
|---|---|
| VAS figures move | `vtVasInputs` is called only by the VT pages; `verify-vt-isolation` (vas-state byte-identical), `verify-vt-vas-golden`, `verify-agent-analytics` before/after |
| Old callers (tests, a stale build, the Agent Analytics build that inlines the engine without PULSE) | `through` optional → identical behaviour when absent; a test pins that |
| TA reads 0 for sessions after the VT upload | TA counts only sessions ≤ VT `asOf`; test with VAS sessions after the VT end |
| A history month changes score | Intended (FR-009), reported in the deploy note; commission unaffected (`vtComm` reads fitments only) |
| The tick republishes before Pages is deployed | The tick builds from LOCAL `site/pulse` — run `prepare-site` first, then republish once by hand, then deploy Pages; order written in quickstart |
| Digest size | No new per-day arrays; `window.vasTo` is one date per agent |

## Complexity Tracking

None.
