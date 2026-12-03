# Implementation Plan: Vehicle Tracking agent pages, like VAS

**Branch**: `075-vt-agent-pages-like-vas` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/075-vt-agent-pages-like-vas/spec.md`

## Summary

A VT agent's Projected Commission page becomes the full VAS calculator, and their Today becomes the VAS Today with
month-to-date KPI tiles — same sections, same look, same behaviour, on the VT commission model (paid on fitments).
Both pages stop contradicting themselves and say plainly when the newest VT upload is from before the business month.

Approach (research.md): the VAS calculator is welded to VAS state (`calcMonth()`, `D.comm`, premium money, input ids),
so it is **mirrored** in `agent/vt-view.js` with the VAS page's own CSS classes and sentence patterns rather than
shared — sharing would mean rewriting a VAS page that must stay byte-identical. The money stays one implementation:
`vtComm()` already runs the VAS `commCalc()`, and gains VAS's "new month" baseline (one virtual day) so the hero
answers with no worked day. Every judgement — month-to-date tile figures and verdicts, the stale-data flag, the
tracking state — is decided in `nicks_code/vt-engine.js` and travels on the digest. The top-performers list is built
in the Worker exactly as the VAS one is (`portal.mjs topPerformers`), from the VT digest, within the agent's sheet.

## Technical Context

**Language/Version**: ES5 JavaScript in the pages (no build step); Node ESM for the Worker and tools

**Primary Dependencies**: none new. Engine `nicks_code/vt-engine.js` (UMD: PULSE + Node), view `agent/vt-view.js`
(inlined into `agent/index.html` by `tools/prepare-site.js`), Worker `worker/src/vt.mjs`

**Storage**: none new. The VT digest (`kv:vt-digest`, `kv:vt-digest-cycle-*`) gains fields; no table, no migration

**Testing**: `nicks_code/diagnostics/verify-*.mjs` — Node suites (pure) + Playwright (real Chromium) for pages

**Target Platform**: Agent Analytics in a browser at `/agent/` (Cloudflare Pages); Worker on Cloudflare FREE plan

**Project Type**: single-file web app + Worker + engine module

**Performance Goals**: no measurable change — the Worker's added work is one sort of ≤ ~50 digest rows per request
(well inside 10 ms CPU), the digest grows by a few hundred bytes per agent

**Constraints**: engine decides / page paints (no rule literal in `vt-view.js`, guarded); VAS pages byte-identical
(`verify-vt-vas-golden`); every colour token defined (`verify-agent-analytics`); fictional agents only in tests

**Scale/Scope**: ~35 VT agents, 5 commission sheets (38 rungs), 2 pages, 1 leader overlay

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design — still passes.*

| Principle | How this plan meets it |
|---|---|
| I. Engine decides, page paints | Tile figures, verdicts, tracking state, stale flag and the daily number are computed in `vt-engine.js`; the calculator's money runs through the shipped `commCalc()`; `vt-view.js` only words and lays out. New thresholds go in `VT_RULES.today` + `specs/vt_engine_rules.json` with a dated `_changes[]` entry. |
| II. An absence is not a nought | A KPI with no data in the window is NO DATA with its reason and no figure; a stale month says "nothing uploaded for this business month" instead of painting zeros; an empty opt-in / referral entry leaves its modifier out of the sum. |
| III. The Agent List is the record | Plan, target, tenure and team leader come from the VT roster as today; nothing new is joined. |
| IV. Like for like | Top performers are ranked within the agent's own commission sheet only. |
| V. Locked down | The top list is built by the Worker for the signed-in agent's sheet only, names exactly as the VAS list does (Nick, 2026-09-15/21), no team list; leaders see agents only through the existing scoped `/api/portal/vt/agent`. |
| VI. Saves | Nothing is saved; entered figures are view state only. |
| VII. Every rule has a guard | `verify-vt-today` and `verify-comm-model` §9 extended first (red), `verify-vt-portal` drives both pages in Chromium side by side with VAS, `verify-vt-worker` covers the top list; all registered in `tools/vt-verify.mjs` and `verify.yml`. |

No violation is unjustified; the one deliberate duplication is recorded under Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/075-vt-agent-pages-like-vas/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0 — decisions
├── data-model.md        # Phase 1 — payload shapes
├── quickstart.md        # Phase 1 — how to prove it works
├── contracts/
│   └── vt-agent-payload.md
└── tasks.md             # /speckit-tasks (not created here)
```

### Source Code (repository root: `agentos/`)

```text
nicks_code/vt-engine.js            # todayFor v2 (month-to-date tiles), period.stale, tracking state, ordinals
specs/vt_engine_rules.json         # today.tiles set + floor tile rule (+ dated _changes) — mirrored in VT_RULES
worker/src/vt.mjs                  # top: the agent's sheet's top 10 by fitments (mirror of portal.mjs topPerformers)
agent/vt-view.js                   # the VAS calculator, mirrored (comsTop … toolBody); Today tiles v2; stale notice;
                                   #   leader overlay shows Today + card
agent/index.html                   # untouched (VAS byte-identical)
nicks_code/diagnostics/
  verify-vt-today.mjs              # tiles v2, stale, tracking state, ordinals
  verify-comm-model.mjs            # §9: new-month hero, read-only figures, what-if pills, ladder
  verify-vt-portal.mjs             # Chromium: both pages, side-by-side section parity with VAS, leader overlay
  verify-vt-worker.mjs             # the top list: sheet-scoped, ≤10, ranked by fitments, no team list
tools/vt-verify.mjs, .github/workflows/verify.yml   # suite lists (already carry the suites above)
```

**Structure Decision**: the existing VT module layout (CLAUDE.md non-negotiable 16) — engine, Worker module, view —
with no new file outside the tests.

## Phases

**Phase 0 — research.md**: eight decisions (mirror vs share, new-month baseline, read-only figures, month-to-date
tiles, tile set and verdicts, stale flag, top list, leader view). No NEEDS CLARIFICATION remains.

**Phase 1 — design**: data-model.md (the `today` v2 shape, `period.stale`, the `top` block), contracts
(the agent payload fields the page may rely on), quickstart.md (fictional-floor runs that prove every acceptance
scenario, plus the live read-back after deploy).

**Order of work for /speckit-tasks** (each red first): engine (tiles v2, stale, tracking state, ordinal) → rule book
→ Worker top list → calculator mirror (hero incl. new month, figures, what-if pills, top, ladder) → Today v2 page →
leader overlay → side-by-side browser parity → full sweep → deploy (Pages + Worker) → smoke → republish → live read.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| The VAS calculator's layout code is mirrored in `vt-view.js` (~250 lines) rather than shared | FR-020 / `verify-vt-vas-golden`: VAS pages must not change by a byte; CLAUDE.md NN16: VT is its own module | Sharing means rewriting `comsHeroInner`, `comsFigures`, `toolBody`, `whatIfHTML`, `topHTML` to take a unit-agnostic context — every VAS agent's page changes, for a second campaign's sake. The arithmetic is NOT duplicated: both run `commCalc()`. Parity is enforced by a side-by-side browser test instead (SC-005). |
