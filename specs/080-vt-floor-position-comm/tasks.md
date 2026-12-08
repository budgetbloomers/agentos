# Tasks: VT floor and team position; the VT commission calculator is the workbook

**Input**: `specs/080-vt-floor-position-comm/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md)
**Tests**: REQUIRED. Constitution VII: every rule ships with a `verify-*.mjs` written first, red on today's build, then green.
**Lookups**: graph first (`graphify explain "<symbol>"`); never read `agent/index.html` or `nicks_code/index.html` whole.

## Phase 1: Setup

- [X] T001 Confirm the baseline: run `node tools/prepare-site.js`, then `verify-vt-portal`, `verify-vt-rules`, `verify-vt-today`, `verify-vt-digest` and `verify-vt-vas-golden` (all in `nicks_code/diagnostics/`). Record the pass counts in `specs/080-vt-floor-position-comm/quickstart.md` under a "Baseline" line.

## Phase 2: Foundational (blocks US1–US3)

- [X] T002 Add the rule `commission.projection = "workbook-spd"` (SPD × sheet fitRate × sheet dd) with a dated `_changes[]` entry (2026-12-08, spec 080 Q9) to `specs/vt_engine_rules.json`, and the same value to `VT_RULES` in `nicks_code/vt-engine.js` (`verify-vt-rules` fails on drift).
- [X] T003 Add each bracket row's `spd` (the workbook's column A) to `VT_COMM_RULES.brackets[*][]` in `nicks_code/vt-engine.js` (inside `@vt-comm start/end`), and emit it from `tools/gen-comm-model.mjs`. Values: fitments ÷ (fitRate × 20) as `verify-comm-model.mjs` `VT_EXPECT` already lists them (e.g. Digital 5, 6, 6.5, 7, 7.5, 8, 9). Add `projection: 'workbook-spd'` to what `vtCommFor()` publishes.

## Phase 3: User Story 1 — position in team and on the VT floor (P1) 🎯 MVP

**Goal**: every selling VT agent sees "#pos of n in team" and "#pos of n on floor", by fitments done, on Today and Projected Commission.
**Independent test**: `node nicks_code/diagnostics/verify-vt-position.mjs` passes. It is red before T005.

- [X] T004 [US1] Write `nicks_code/diagnostics/verify-vt-position.mjs` (engine half plus a browser half modelled on `verify-vt-portal.mjs` `pageAs`). Assert:
  - `VTEngine.digest` rows carry `position {team:{pos,n}, floor:{pos,n}, basis:'fitDone'}` for sellers (`commPlan != null`).
  - Competition ties share a position (1, 1, 3).
  - A seller with 0 fitments is ranked.
  - Schedulers get `position:null, positionWhy:'scheduling'` and are not in any `n`.
  - Floor `n` = the seller count; team `n` = the sellers sharing the `tlCode`.
  - An empty month gives `position:null, positionWhy:'empty'`.
  - The boxes "#… OF … IN TEAM · BY FITMENTS" and "… ON FLOOR · BY FITMENTS" render in the VT head on Today and on Projected Commission; a Scheduling agent reads the "not ranked" line.
  - A VAS agent's page is unchanged.
- [X] T005 [US1] In `nicks_code/vt-engine.js` `digest()`, add `position` / `positionWhy` per row, computed over the model's agents before `compact`, using `mtd.fitDone`, sellers = `vtCommPlan(sub, tenure) != null`, and team = `tlCode`. Keep `emptyCyclePayload` rows position-free.
- [X] T006 [US1] In `agent/vt-view.js` `vtHead()`, paint two `.ac-box` boxes from `me.position` (VAS `agentHead` wording, "BY FITMENTS"). When `me.positionWhy === 'scheduling'`, add one line to `.ac-meta` instead. Make sure `calcHTML()`'s head (`vtComsTop`) shows the same boxes.
- [X] T007 [US1] Register `verify-vt-position` in `.github/workflows/verify.yml`.

## Phase 4: User Story 3 — the calculator is the workbook (P1)

**Goal**: projected fitments = `mtd.spd` × sheet fitRate × sheet dd. The ladder is in the workbook's columns; fitments done, waiting, missed and cancelled are shown beside it, not in it.
**Independent test**: `verify-vt-portal.mjs` §B3b. A Digital agent with SPD 4.75 reads FPD 4.04 → 80.75 fitments → R0 and "5.17 sales a day for the remaining 12 days (0.42 more than now)" to bracket 1 (maths: `verify-vt-position` §C). The table matches `vtComm.brackets` row for row.

- [X] T008 [US3] Extend `nicks_code/diagnostics/verify-vt-portal.mjs` §B3b (red first):
  - the hero and figures show SPD, FPD = SPD × fitRate, and projected fitments = FPD × `vtComm.dd`;
  - the ladder headers are `SPD · FPD · Fitments · Commission · After modifiers · Gap · Status`, and every row's SPD, fitments and commission equals the model;
  - the gap to the next bracket is stated in sales a day;
  - "Fitments done" is shown and labelled as not in the projection;
  - an agent with no SPD reads "—", never 0;
  - update the earlier B3b expectations that assumed fitments-done pacing.
- [X] T009 [US3] In `agent/vt-view.js` `commInputs()`, add `spd: m.spd`, and keep `fitments` (fitDone) for display only. In `vtComm()`:
  - call `commCalc(plan, cd, comm.dd, spd × fitRate × cd, extraSales, rules)` so the projection is FPD × dd (research R3);
  - keep the fresh-month baseline (no worked day, so one virtual day, as today);
  - return `spd`, `fpd`, `dd` on `r`, and per table row `spd` (from the model) and `gapSalesPerDay = gapPerDay ÷ fitRate`.
- [X] T010 [US3] In `agent/vt-view.js`, rewrite `vtHeroInner` / `vtComsFigures` to show the workbook chain: SPD → FPD → projected fitments (× dd) → bracket → after modifiers. Show fitments done, waiting (`mtd.scheduled`), missed and cancelled as a "not in the workbook projection" block. Name "the sheet is built on N dialling days".
- [X] T011 [US3] In `agent/vt-view.js` `vtLadderInner` / `vtComsTable`, use the columns `# · SPD · FPD · Fitments · Commission · After modifiers · Gap (fitments) · Gap (sales a day) · Status`. Rewrite the `.why` sentence for the workbook basis. No literal: every value comes from `vtComm` or `r`.
- [X] T012 [US3] In `agent/vt-view.js`, check the what-if (+1/+2/+3 sales a day) still reads correctly: per-sale = fitRate, so one extra sale a day adds fitRate × remaining days. Reword it in SPD terms.

## Phase 5: User Story 2 — "Where you stand" on Today (P2)

**Goal**: the VAS card on VT Today: the two positions, the trend, and the sheet average.
**Independent test**: `verify-vt-position.mjs` §US2.

- [X] T013 [US2] Add §US2 to `nicks_code/diagnostics/verify-vt-position.mjs` (red first):
  - the digest has `sheetAvg[plan] = {n, fitDone}`;
  - Today shows a card "Where you stand" with the `.rankrow` boxes;
  - the comparison line names the sheet average and ahead/behind;
  - no average when n ≤ 1;
  - the trend arrow appears only with two weeks of `weeks[].fitDone`;
  - no other individual's figure is shown.
- [X] T014 [US2] In `nicks_code/vt-engine.js` `digest()`, add the top-level `sheetAvg`: sellers grouped by commPlan, the mean `mtd.fitDone` to 1 decimal place, and `n`.
- [X] T015 [US2] In `agent/vt-view.js`, add `vtStandHTML(d, me, back)`, the VAS "Where you stand" layout (`.rankrow`/`.rank` classes, VAS sentence style, worded with `who(back)`). Insert it in the Today block (line ~603) after the tiles; it is not on a leader's view when `back`.

## Phase 6: Polish

- [X] T016 Run `node tools/prepare-site.js`, then every suite named in T001 plus `verify-vt-position`, `verify-vt-build` and `verify-vt-pages`. All must be green; record the counts in quickstart.md.
- [X] T019 Fix the `/speckit-analyze` findings (owner: "yes fix them all"): I1 the commission's SPD over days WORKED (`mtd.commSpd`/`workedDays`/`daysOff`, rule `commission.spdDays`, `nicks_code/vt-engine.js` + `specs/vt_engine_rules.json`, read by `agent/vt-view.js` `commInputs`); U1 `positionWhy 'nosheet'`; U2 the empty-month sentence (`POS_WHY`); C1 `noCommWhy`; I3 `trend: null` until two weeks; FR-007 guard; I2/T1/T2/S1 docs. Guard: `verify-vt-position` (E, C, P).
- [ ] T017 Live dry run: render the live VT payload through the built page (staff session, the quickstart step 5). Every seller has a position, `sheetAvg` covers each sheet, and each agent's projection = SPD × fitRate × 20.
- [X] T018 Write the `graphify save-result` note (files and functions changed, guards) and the `brain/log.md` line. Run `npm run brain:update` if the Stop hook could not.

## Dependencies

- T002–T003 block US3. T005 blocks T006. T014 blocks T015.
- US1 and US3 are independent of each other; US2 needs US1's `position`.

## Parallel opportunities

- After Phase 2, US1 (engine plus head) and US3 (calculator) touch different functions. They share only `agent/vt-view.js`, so run them in sequence in that file.
- T004 and T008 (tests) can be written in parallel [different files].

## Implementation strategy

MVP = US1 (positions). Then US3 (the workbook calculator, P1), then US2.
