# Implementation Plan: VT agents' floor and team position; the VT commission calculator is the workbook

**Branch**: `ccr-04debbd5-mvcshc` (spec dir `080-vt-floor-position-comm`) | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/080-vt-floor-position-comm/spec.md`

## Summary

Two changes to the VT agent's pages in Agent Analytics, both VT-only:
- **Where you stand**: VT agents see where they stand, laid out like VAS. Each digest row gains a `position` (team and floor, by fitments done, sellers only, ties shared), and the digest gains sheet averages. The page paints the VAS position boxes on Today and Projected Commission, plus a VT "Where you stand" card on Today.
- **The calculator projects exactly as the VT commission workbook does**: SPD × the sheet's fitment % × the sheet's DD. It reads the engine's `mtd.commSpd` (this month's new sales ÷ days WORKED, rule `commission.spdDays`, analysis I1; scoring keeps `mtd.spd`, the figure behind Target Achievement), never fitments done, and shows the workbook's own columns: SPD → FPD → Fitments → Comm.

## Technical Context

**Language/Version**: JavaScript, written in ES5 for the in-page code and as ES modules for the Worker and tools; runs on Node 22 and Chromium.
**Primary Dependencies**:
- the VT engine (`nicks_code/vt-engine.js`, inlined in PULSE);
- the VT pages in Agent Analytics (`agent/vt-view.js`, inlined in `agent/index.html` by `tools/prepare-site.js`);
- `commCalc()` in `agent/index.html`, the VAS calculator's arithmetic, which the VT calculator already calls;
- the Worker (`worker/src/vt.mjs`, `portal.mjs`), which only serves rows.

**Storage**: the published VT digest (`kv:vt-digest`, `kv:vt-digest-cycle-*`). No new table, no migration.
**Testing**: the `nicks_code/diagnostics/verify-*.mjs` suites. A new suite, `verify-vt-position.mjs`; `verify-vt-portal.mjs` §B3b is extended for the calculator; `verify-vt-rules` and `verify-comm-model` §8 guard drift.
**Target Platform**: Agent Analytics (`/agent/`) in the browser; the engine runs in PULSE and in the headless digest republisher.
**Project Type**: an existing web app plus its engine (a single repository).
**Performance Goals**: the digest grows by about 2 small fields a row (34 rows), well under 1 KB. The Worker does no new work: it already sorts rows for `vtTop`.
**Constraints**:
- the engine decides and the page paints;
- no rule literal in `agent/vt-view.js` (`verify-vt-rules`);
- VAS output stays byte-identical (`verify-vt-vas-golden`);
- runs from `file://`;
- ES5 in the page.

**Scale/Scope**: 34 VT agents on the live business month (28 sellers, 6 schedulers) across 3 teams and 5 commission sheets.

## Constitution Check

| Principle | How this plan meets it |
|-----------|------------------------|
| I. Engine decides, page paints | `position` and `sheetAvg` are computed in `VTEngine.digest`. The projection's input, `mtd.spd`, is the engine's own rule `spd`, and the model's DD, fitment % and brackets come from `VT_COMM_RULES` (generated from the workbook). The page holds no threshold or bracket. The rule book gains `commission.projection: "workbook-spd"` with a dated `_changes[]` entry, in both copies. |
| II. Absence is not a nought | A Scheduling agent has `position: null`, with the reason `scheduling`. An agent with no worked day keeps VAS's one-virtual-day baseline (spec 075). A missing SPD reads "—" and says why (`noCommWhy`: "your sales a day is not in the figures yet"), never 0 fitments and never the wrong reason (analysis C1). |
| III. The Agent List is the record | The team is the agent's current team leader (`tlCode`) as the digest already resolves it. No new identity join. |
| IV. Like for like | The **score** is untouched. "Where you stand" compares like for like (same commission sheet). The floor position mixes sheets by the owner's choice (Q1 = team, floor = all sellers). It mirrors VAS's company-wide rank, is labelled "by fitments done", and is never used in a score. Recorded under Complexity Tracking. |
| V. Locked down | Positions travel inside the agent's own row; no colleague figure is added beyond the existing `vtTop` names. The Worker's role scoping is unchanged. |
| VI. Saves | Read-only feature: no new write path. |
| VII. Every rule has a guard | `verify-vt-position.mjs` is written first (red on today's build). `verify-vt-portal` B3b asserts the workbook chain. Both are registered in `verify.yml`. |
| VIII. Graph first, memory kept | Lookups go through the graph. A `save-result` note is written per change; `brain/log.md` is updated. |

**Gate: PASS**, with one recorded trade-off (below).

## Project Structure

### Documentation (this feature)

```text
specs/080-vt-floor-position-comm/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── digest-fields.md # the new digest fields
│   └── page.md          # what each page paints
└── checklists/requirements.md
```

### Source Code (repository root)

```text
nicks_code/vt-engine.js        # digest(): position per row + sheetAvg; VT_RULES.commission.projection
specs/vt_engine_rules.json     # the same rule + a dated _changes[] entry
agent/vt-view.js               # commInputs(): project from mtd.spd; ladder in the workbook's columns;
                               #   position boxes in the VT head (Today + Projected Commission); Where-you-stand card
nicks_code/diagnostics/verify-vt-position.mjs   # NEW
nicks_code/diagnostics/verify-vt-portal.mjs     # B3b: workbook chain, columns, R0-on-the-workbook example
.github/workflows/verify.yml                    # register verify-vt-position
```

**Structure Decision**: no new module. The engine gets the two published fields; the VT view gets the painting and its input switch. `worker/src/vt.mjs` serves the row as published; its `frame()` allow-list gains `sheetAvg` (found at implementation — analysis I2 — without it the field never reaches the page).

## Complexity Tracking

| Trade-off | Why needed | Simpler alternative rejected because |
|-----------|------------|-------------------------------------|
| A floor position across commission sheets (Principle IV reads like-for-like) | Owner, 2026-12-08: position "on the floor and in the group … like VAS"; VAS ranks company-wide | Ranking only within the sheet duplicates `vtTop.myPos` and is not what was asked. The comparison line stays like-for-like (same sheet). |
