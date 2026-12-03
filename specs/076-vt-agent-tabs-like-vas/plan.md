# Implementation Plan: Vehicle Tracking agent tabs, like VAS

**Branch**: `076-vt-agent-tabs-like-vas` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/076-vt-agent-tabs-like-vas/spec.md`

## Summary

A VT agent's Agent Analytics gets the VAS agent's four tabs — Today · Projected Commission · My Progress · Links — with the
VAS split of content: the score (rating card) and help requests leave Today for My Progress; "My month"'s week and day
tables become the sessions part of My Progress; My Progress ends with the VAS "Your support and coaching" card; Links is the
VAS Links page. Two layers change:

1. **Page (`agent/vt-view.js`)** — `agentNav()` returns the VAS four tabs; `agentPage()` paints Today without the rating
   card / help list, and a new `progressHTML()` paints My Progress by REUSING the VAS card functions (`pgHead`, `pgMyHelp`,
   `pgCoaching`) around the VT rating card (`cardHTML`) and the VT week/day tables; Links calls the VAS `linksPage()`.
2. **Worker (`worker/src/portal.mjs`)** — the VT agent's live overview today carries neither `links` nor `coaching` (both are
   added only on the VAS agent branch of `overview()`). `overviewRequest` attaches them to the VT answer, with the same
   reads the VAS branch uses (`kv:agent-links`, `coachingFor(..., {withSessions:true})`). History months keep the live
   copies on the page.

No engine, rule-book, digest or database change. VAS pages unchanged.

## Technical Context

**Language/Version**: JavaScript — ES5-style browser script (`agent/vt-view.js`, inlined into `agent/index.html` by `tools/prepare-site.js`); ES modules on Cloudflare Workers (`worker/src/*.mjs`)

**Primary Dependencies**: none new. Reuses VAS functions already in `agent/index.html` (`pgHead`, `pgMyHelp`, `pgCoaching`, `linksPage`, `myHelpLoad`, `wireMyHelp`) and the Worker's `coachingFor` (portal.mjs)

**Storage**: N/A — reads `kv:agent-links` and the Coaching Hub copy exactly as the VAS agent answer does

**Testing**: Node + Playwright suites in `nicks_code/diagnostics/` — `verify-vt-portal.mjs` (extend), `verify-vt-vas-golden.mjs`, `verify-agent-analytics.mjs`, `verify-vt-today.mjs`, `verify-vt-rules.mjs`, `tools/vt-verify.mjs`; live check with a minted short-lived session (scratchpad pattern from spec 075)

**Target Platform**: Cloudflare Pages (`/agent/`) + Cloudflare Worker (FREE plan, 10 ms CPU)

**Project Type**: web application (static page + Worker API)

**Performance Goals**: no added CPU of note in the Worker — one extra KV row read and one `coachingFor` call, both already on every VAS agent's overview

**Constraints**: engine decides / page paints (no rule literal in vt-view.js — `verify-vt-rules`); VAS answer byte-identical (`verify-vt-vas-golden`); `vtComm`/`vtTop` keys never VAS `comm`/`top`; coaching rules unchanged (agents read their own sessions)

**Scale/Scope**: 35 live VT agents; one page module, one Worker branch

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Rule (CLAUDE.md / constitution) | How this plan holds it | Status |
|---|---|---|
| NN16 — VT is its own module; engine decides, page paints | All VT painting stays in `agent/vt-view.js`; no new figures, no rule literals; VAS card functions are called, not copied | PASS |
| NN16 — VAS answer byte-identical (`verify-vt-vas-golden`) | Worker change is inside the VT branch only (after `vtAgentOverview` returns a body); VAS branch untouched | PASS |
| NN12 — coaching: agents read their own sessions; leaders never read submitted text | `coachingFor` called with the agent's own row only, `withSessions:true`, no `leader` flag — exactly the VAS agent call | PASS |
| NN12 — one number, one verdict | The rating card moves unchanged (`cardHTML`); Today tiles unchanged | PASS |
| NN10 — PII / isolation: an agent never sees a colleague's figures | Links carry no person data; coaching is the agent's own row; group sessions already stripped of attendees by `coachingFor` | PASS |
| NN14 — browser behaviour proven in a browser | Real-Chromium checks in `verify-vt-portal` + a live minted-session check after deploy | PASS |
| Tests first | New assertions in `verify-vt-portal` written and failing before the page/Worker change | PASS |

No violations — Complexity Tracking left empty.

## Project Structure

### Documentation (this feature)

```text
specs/076-vt-agent-tabs-like-vas/
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── vt-agent-overview.md   # the Worker answer: + links, + coaching
│   └── vt-agent-tabs.md       # the page contract: tabs, card order per tab
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
agent/
├── vt-view.js           # agentNav(), agentPage(), new progressHTML(), askCycle() keeps live links/coaching
└── index.html           # unchanged (VAS functions reused as they are)
worker/src/
└── portal.mjs           # overviewRequest(): VT agent answer gains links + coaching
nicks_code/diagnostics/
├── verify-vt-portal.mjs # new section: tabs, card placement, links, coaching, leader overlay
└── verify-vt-vas-golden.mjs  # re-run, unchanged
CLAUDE.md                # NN16 paragraph: VT agent tabs = VAS tabs (spec 076)
```

**Structure Decision**: existing layout; two source files change (`agent/vt-view.js`, `worker/src/portal.mjs`) plus one test suite and the CLAUDE.md note.

## Complexity Tracking

None.
