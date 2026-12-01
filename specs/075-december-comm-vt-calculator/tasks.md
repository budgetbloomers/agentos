---
description: "Task list — spec 075, December VAS commission model + Vehicle Tracking commission calculator"
---

# Tasks: December commission model (VAS) + Vehicle Tracking commission calculator

**Input**: `specs/075-december-comm-vt-calculator/` (spec.md, plan.md)

**Prerequisites**:
- Workbooks at `../reference/docs/Matrix_Vas_Comm_Model_December26.xlsx` and `../reference/docs/Matrix_VT_Comm_Model_December26.xlsx`.
- `nicks_code/diagnostics` deps installed (`npm --prefix nicks_code/diagnostics install`; this brings `xlsx`).

**Tests**: required. Constitution VII, "Every Rule Has a Guard": each rule lands with the suite that fails if it
drifts. Write each test first and see it fail.

**Organization**: by user story (US1 VAS December · US2 VT agent card · US3 stand-alone VT plans · US4 team-leader
view).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Confirm both December workbooks are in `../reference/docs/` under the names the generator expects (`Matrix_Vas_Comm_Model_December26.xlsx`, `Matrix_VT_Comm_Model_December26.xlsx`). Record their sha256 in `specs/075-december-comm-vt-calculator/plan.md` under "Key decisions" so a re-run proves it read the same files.
- [x] T002 [P] Research R1 (plan.md): check whether `model()` in `nicks_code/vt-engine.js` credits a fitted case to a seller whose roster campaign is not VT (a VAS agent). Use `graphify query "VT seller credit fitted case non-VT agent"` first. Write the answer, with file:line, into `specs/075-december-comm-vt-calculator/research.md` (create it). It decides T014.
- [x] T003 [P] Research R2 (plan.md): find how the comms-calc Vercel app is deployed from `agent/reference/original-index.tsx` (spec 040 §"One source for both calculators"). Write the exact steps into `specs/075-december-comm-vt-calculator/quickstart.md` (create it).

---

## Phase 2: Foundational (blocks every story)

**Purpose**: one generator that reads the workbooks correctly: visible sheets only, VAS and VT, and the R50 line.

- [x] T004 Write a failing test in `nicks_code/diagnostics/verify-comm-model.mjs`. It reads the December VAS workbook with `readVas()` and asserts:
  - the plans are exactly `M1, M2, EXP_COURTESY, EXP_CUDDLE`, with no `EXP_DOWNUP`, because that sheet's `workbook.xml` `state="hidden"`;
  - `perFitment === 50`;
  - `dd === 20`.

  Then run it and see it fail.
- [x] T005 Make T004 pass in `tools/gen-comm-model.mjs`:
  - parse `xl/workbook.xml` sheet `state` (through `XLSX.readFile(...).Workbook.Sheets[i].Hidden`) and skip hidden sheets in `readVas()`;
  - read the "Paid Per Fitment" row (label column A, value column C) into `out.perFitment`, refusing a value that differs between sheets;
  - `node tools/gen-comm-model.mjs December26` prints the PULSE and TSX shapes.
- [x] T006 Write a failing test in `nicks_code/diagnostics/verify-comm-model.mjs` for a new `readVt()`. For the December VT workbook it asserts:
  - plans are exactly `PRED_M1` (fitPct 0.7), `PRED_M2` (0.8), `PRED_EXP` (0.8), `REF_EXP` (0.8) and `DIG_EXP` (0.85),
    all five INCLUDING the three hidden Predictive sheets (Aarav 2026-12-01), with `dd 20`;
  - every bracket's `{spd, fpd, fitments, comm}` equals the sheet's A/B/C/D cells, `fpd = spd × fitPct` and `fitments = fpd × dd` to the cent (REF_EXP first row 2.5/2/40/2126.25; DIG_EXP first row 5/4.25/85/2500);
  - adjustments are parsed from columns F/G: opt-in `<70% −0.2, 71–85% +0.05, 86–95% +0.075 (the cell is 0.075; an early 2-decimal dump misread it as 0.08), 96–100% +0.10` on all five plans; referral `<25% −0.2` on REF_EXP and DIG_EXP only; the premium floor `{under:189, deduct:0.2}` (D2 text "…will be deducted") on PRED_M1/M2/EXP and REF_EXP, and NOT on DIG_EXP;
  - PRED_M1 first row is 1.5/1.05/21/1499.59 and PRED_EXP last row is 4/3.2/64/11424.
- [x] T007 Make T006 pass: add `readVt(file)` to `tools/gen-comm-model.mjs`.
  - Plan key: `Referrals_*` → `REF_<TENURE>`, `Digital_*` → `DIG_<TENURE>`, `Predictive_*` → `PRED_<TENURE>`, where TENURE is `M1`/`M2`/`EXP` from the sheet name ("Month 1" → M1, "Month 2" → M2, "Exp" → EXP). Record `{channel, tenure}` on each plan: the sheet name is the only source of a plan's tenure.
  - Read EVERY sheet, hidden or not (spec FR-007; VAS keeps skipping hidden ones).
  - Parse adjustments from the F/G block: the band text becomes `{min,max}` with gaps closed upward (spec Assumptions: <70 → [0,70); 71–85 → [70,85]; 86–95 → (85,95]; 96–100 → (95,100]), and the premium-floor sentence becomes `{under, deduct}`.
  - Add a `--vt` output that prints the VT rule-book JSON block.

**Checkpoint**: `node nicks_code/diagnostics/verify-comm-model.mjs` is green for both workbooks, and the generator output is ready to paste.

---

## Phase 3: User Story 1 — VAS agents see December's model (P1) 🎯 MVP

**Goal**: December is the current VAS model in PULSE, Agent Analytics and the stand-alone app; November and earlier months are unchanged; the R50 line shows.

**Independent test**: `verify-comm-model` (December to the cent, November pinned), `verify-agent-analytics` (Agent Analytics ≡ app), and a November agent-month showing the same figure before and after.

- [x] T008 [US1] Write failing tests in `nicks_code/diagnostics/verify-comm-model.mjs`:
  - PULSE `COMM_RULES.version === '2026-12'`, `perFitment === 50`, and its brackets equal T005's output to the cent with no `EXP_DOWNUP`;
  - `COMM_RULES_BY_MONTH['2026-11']` is a pinned November model whose brackets equal today's `COMM_RULES` (copy the current object before editing) INCLUDING `EXP_DOWNUP` and the three `MOW_*` plans;
  - December keeps the `MOW_*` plans and `premiumFloor` from November (spec FR-004).
- [x] T009 [US1] Make T008 pass in `nicks_code/index.html` (around L10351, `COMM_RULES`):
  - rename the current object to `COMM_RULES_2026_11` (version `'2026-11'`, comment: pinned 2026-12-01 by spec 075);
  - add a new `COMM_RULES` with version `'2026-12'`, the December brackets pasted from `node tools/gen-comm-model.mjs December26`, `perFitment:50`, and the `MOW_*` brackets + `premiumFloor` + `saleValues` carried forward;
  - add `'2026-11':COMM_RULES_2026_11` to `COMM_RULES_BY_MONTH` (L10438).

  Grep the dashboard rule-constants guard first (`node nicks_code/diagnostics/verify-rule-constants.mjs`) and keep it green.
- [x] T010 [P] [US1] Write a failing test in `nicks_code/diagnostics/verify-agent-analytics.mjs`. Over the existing plan × premium grid plus an R50 count (0, 1, 7, empty), `commCalc` in `agent/index.html` equals the stand-alone source `agent/reference/original-index.tsx`, including:
  - a `perFitment` line = 50 × count;
  - an empty count adds nothing and is labelled "not counted yet";
  - a December request for `EXP_DOWNUP` returns the "No December plan in the workbook" state, not a figure.
- [x] T011 [US1] Make T010 pass in `agent/index.html` (`commCalc` around L1015 and the Commission view):
  - read `rules.perFitment` (never a literal 50);
  - add the per-fitment line and its what-if input;
  - add the December label from `rules.version`;
  - add the "No December plan" state for a plan absent from `rules.brackets`.
- [x] T012 [US1] Make T010 pass in `agent/reference/original-index.tsx`:
  - December brackets (from the generator), `PER_FITMENT = 50`, the same per-fitment line and input;
  - Download/Upsell removed from December's picker;
  - the header reads "December 2026 — 20 working days".
- [x] T013 [US1] Republish locally and check no figure moved for an earlier month. Run:
  - `node nicks_code/diagnostics/verify-vt-vas-golden.mjs`;
  - `node nicks_code/diagnostics/verify-comm-model.mjs`;
  - `node nicks_code/diagnostics/verify-agent-analytics.mjs`.

  All must be green before US1 is called done.
- [x] T014 [US1] Per research R1 (T002), in `nicks_code/vt-engine.js`: if VAS sellers are credited with fitted cases, publish `perFitmentCount` per VAS CB in the VT digest and read it in `commCalc` (`agent/index.html`) in place of the what-if, with a test in `verify-agent-analytics.mjs`. If they are not credited, leave the what-if and record "no data source yet" in `research.md`.

**US1 done 2026-12-01.** T014: research R1 says no file credits a VT fitment to a VAS agent, so the count stays a what-if (no engine change). `perFitmentPlans` was added to the model so the R50 line appears only on the plans whose sheet carries it (not Motor Warranty).

**Checkpoint**: US1 is shippable alone. December VAS is live everywhere; November is unchanged.

---

## Phase 4: User Story 2 — a VT agent sees their projected commission (P1)

**Goal**: a Referral or Digital VT agent sees plan, projected fitments, bracket, next bracket, and commission before and after adjustments. Computed by the engine; the card paints it.

**Independent test**: `verify-vt-comm` (maths grid, adjustments, matching, missing inputs) and `verify-vt-portal` (the card renders the engine's numbers).

- [x] T015 [US2] Write failing tests in `nicks_code/diagnostics/verify-vt-rules.mjs`:
  - `specs/vt_engine_rules.json` has `commission.models['2026-12']` equal to `node tools/gen-comm-model.mjs December26 --vt`;
  - the `_changes[]` entry is dated 2026-12-01;
  - `VT_RULES.commission` in `nicks_code/vt-engine.js` is identical to it (drift);
  - `agent/vt-view.js` holds no commission literal (189, 0.2, 0.05, 0.075, 0.1, 50, 70, 85, 95, 25).
- [x] T016 [US2] Make T015 pass:
  - paste the generator's block into `specs/vt_engine_rules.json` under `commission.models` keyed `'2026-12'` (business month), with a dated `_changes[]` entry citing spec 075 and the source workbook;
  - copy the same block into `VT_RULES.commission` in `nicks_code/vt-engine.js`.
- [x] T017 [US2] Write a new failing suite, `nicks_code/diagnostics/verify-vt-comm.mjs`, for a pure `VTComm` in `nicks_code/vt-engine.js`:
  - (a) `planFor(agent)`:
    - predictive + M1/M2/EXP → PRED_M1/PRED_M2/PRED_EXP;
    - predictive with no known tenure → `{plan:null, reason:'tenure unknown'}`;
    - referral + EXP → REF_EXP and digital + EXP → DIG_EXP;
    - referral or digital + M1/M2 → `{plan:null, reason:'No commission plan for Month 1 on Referrals in the December workbook'}` (no fallback to the Exp sheet: the match is channel + tenure = sheet name, Aarav 2026-12-01);
    - scheduling → `{plan:null, pending:'scheduling', reason:'Commission plan not loaded yet'}`;
    - unknown → `{plan:null, reason}`.
  - (b) `project(fitted, elapsed, workingDays)` = fitted ÷ elapsed × workingDays; elapsed 0 → null, never 0.
  - (c) `commission(plan, projFit)` = projFit × bracket.comm ÷ bracket.fitments for the highest bracket reached, 0 below the first, top-bracket rate above the top. Every bracket's exact fitments returns its comm to the cent (REF_EXP 40 → 2126.25; DIG_EXP 85 → 2500).
  - (d) `adjust(plan, base, {optIn, referral, avgPremium})`:
    - additive factors;
    - REF_EXP 48 fitments, opt-in 90, referral 30 → 5024.25 × 1.075;
    - DIG_EXP 85, opt-in 65 → 2500 × 0.8, with no premium rule;
    - PRED_M1 28 fitments, opt-in 75, premium 180 → 2000 × (1 + 0.05 − 0.2), with no referral rule on Predictive;
    - REF_EXP premium 180 → −0.2;
    - each MISSING input applies nothing and is listed in `notApplied`;
    - band edges 69.9 / 70 / 85 / 85.1 / 95 / 95.1.
  - (e) an `applied[]` list naming each adjustment.
- [x] T018 [US2] Make T017 pass: implement `VTComm` (planFor / project / commission / adjust) in `nicks_code/vt-engine.js`. It reads only `VT_RULES.commission.models[cycleKey]`; the business month comes from the one cycle definition. Export it on the engine object for the page and the suite.
- [x] T019 [US2] Write a failing test in `nicks_code/diagnostics/verify-vt-digest.mjs`. For the fixture in `nicks_code/diagnostics/vt-digest-fixture.mjs`, each agent row in `digest()` carries `comm:{plan, reason?, fitted, projFit, bracket, next, base}`:
  - the values equal `VTComm` on that agent's MTD fitted and the model's working days;
  - a Predictive Month 1 agent carries PRED_M1 and a Scheduling agent carries `{plan:null, pending:'scheduling'}`;
  - adding `comm` leaves every score byte-identical (rating untouched).
- [x] T020 [US2] Make T019 pass: in `nicks_code/vt-engine.js` `model()` / `digestRow()`, attach `comm` per agent from `VTComm`, and publish `commission.models[cycleKey]` adjustments once at digest level (`digest().commRules`), not per agent.
- [x] T021 [US2] Write a failing test in `nicks_code/diagnostics/verify-vt-portal.mjs`. The VT portal payload served by `worker/src/vt.mjs` passes `comm` and `commRules` through unchanged (no arithmetic), and a non-VT agent's payload has neither.
- [x] T022 [US2] Make T021 pass in `worker/src/vt.mjs` (portal route): pass `row.comm` and `digest.commRules` through to the agent payload.
- [x] T023 [US2] Write a failing Playwright check in `nicks_code/diagnostics/verify-vt-comm.mjs` (page half, stubbed Worker like `verify-vt-portal`). For a fictional CB9101-style Referral agent:
  - the VT card shows the "Projected commission" block with plan, projected fitments, bracket, "N more fitments to R…", and commission before/after;
  - entering opt-in 90 and referral 30 changes the after-figure to exactly the engine's `adjust`;
  - empty inputs show "not applied yet";
  - a Predictive Month 2 agent sees PRED_M2's bracket and a Scheduling agent sees "Commission plan not loaded yet";
  - no VAS commission card is shown to a VT agent.
- [x] T024 [US2] Make T023 pass in `agent/vt-view.js`. Add the commission block to `cardHTML` and the what-if inputs. Call the inlined `VTComm.adjust` (the same source as the engine, inlined by `tools/prepare-site.js`'s generic inliner via `<script src="../nicks_code/vt-engine.js" data-inline>` or the existing VT include). Paint only, and label the block "Projection: what the December workbook would pay on your figures so far".

**Checkpoint**: US2 shippable. VT agents see their commission; VAS untouched (`verify-vt-vas-golden` green).

---

## Phase 5: User Story 3 — VT plans in the stand-alone calculator (P2)

**Goal**: the comms-calc app offers Referrals · Exp and Digital · Exp with fitments and adjustment inputs, and matches Agent Analytics.

- [x] T025 [US3] Write a failing test in `nicks_code/diagnostics/verify-agent-analytics.mjs`. For a grid of plan ∈ {PRED_M1, PRED_M2, PRED_EXP, REF_EXP, DIG_EXP} × fitments 0…200 step 1 × optIn {—, 60, 70, 85, 90, 99} × referral {—, 20, 30} × premium {—, 180, 200}:
  - the VT function in `agent/reference/original-index.tsx` equals `VTComm` to the cent;
  - its bracket table equals the VT rule book.
- [x] T026 [US3] Make T025 pass in `agent/reference/original-index.tsx`:
  - add a "Vehicle Tracking" section in the plan picker (PRED_M1, PRED_M2, PRED_EXP, REF_EXP, DIG_EXP) with VT_BRACKETS pasted from `gen-comm-model --vt`;
  - inputs: completed days, total days, fitments so far, opt-in %, referral %, average premium;
  - the same projection, bracket and adjustment logic as `VTComm`;
  - each adjustment shown on its own line.
- [ ] T027 [US3] Deploy the stand-alone app by the steps recorded in `quickstart.md` (T003). Check the deployed page reads "December 2026" and offers the five VT plans.

---

## Phase 6: User Story 4 — team leader sees an agent's VT commission (P3)

- [x] T028 [US4] Write a failing check in `nicks_code/diagnostics/verify-vt-comm.mjs` (page half): a VT team leader opening one of their agents' VT cards sees the same projected commission (base and after) as that agent's own view, for the same inputs.
- [x] T029 [US4] Make T028 pass in `agent/vt-view.js` (the team-leader card path). Reuse the US2 block; no second implementation.

---

## Phase 7: User Story 5 — Scheduling agents (P3, BLOCKED on the VT Scheduling workbook from Aarav)

- [ ] T033 [US5] When Aarav supplies the VT Scheduling workbook: copy it to `../reference/docs/` and record its sha256 in `plan.md` D6. Read every sheet (incl. Senior Scheduler), and add the shapes it uses to `readVt()` in `tools/gen-comm-model.mjs`, with failing tests first in `nicks_code/diagnostics/verify-comm-model.mjs`.
- [ ] T034 [US5] Add the Scheduling plans to `commission.models['2026-12']` in `specs/vt_engine_rules.json` and `VT_RULES` (dated `_changes[]`). Change `planFor` scheduling from `pending` to the plan by role/tenure, with tests in `nicks_code/diagnostics/verify-vt-comm.mjs` (Scheduling agent sees a figure; the "not loaded yet" state stays covered for a month with no Scheduling model).

---

## Phase 8: Polish & cross-cutting

- [x] T030 [P] Add `verify-vt-comm` to the credential-free suite list in `.github/workflows/verify.yml`, and to `specs/071-vehicle-tracking-analytics/deploy-checklist.md`'s VT guards list.
- [x] T031 [P] Update CLAUDE.md non-negotiable 16 (one sentence: VT commission model in the VT rule book, business-month keyed, `VTComm` the only maths, visible sheets only) and the comms-calculator note in spec 040's successor, through a `brain/Decisions/` page for a human to approve (the agent does not edit CLAUDE.md on its own initiative, per CONSTRAINTS.md).
- [x] T031b [P] Save the lookups that mattered: `graphify save-result --memory-dir brain/graph-memory …` (generator, `COMM_RULES` location, `VTComm`), plus one `brain/log.md` line.
- [ ] T032 Run `npm run check:full` (CONSTRAINTS.md) and the /deploy skill's checks. Then `node tools/prepare-site.js` and confirm `site/` builds with the VT card inlined. Deploy (Pages + digest republish) per the /deploy skill.

---

## Dependencies & execution order

- **Setup (T001–T003)**: T002 and T003 run in parallel.
- **Foundational (T004–T007)**: blocks every story. T004 → T005 and T006 → T007.
- **US1 (T008–T014)**: needs Phase 2. T010 can be written in parallel with T008/T009. T014 needs T002.
- **US2 (T015–T024)**: needs Phase 2. Independent of US1 except that both touch `verify-agent-analytics.mjs`; they edit different sections.
- **US3 (T025–T027)**: needs T016 (VT rule book) and T018 (`VTComm`).
- **US4 (T028–T029)**: needs US2.
- **US5 (T033–T034)**: needs US2, and is blocked until the VT Scheduling workbook arrives. Its "not loaded yet" state already ships with US2 (T017/T023).
- **Polish**: last.

### Parallel opportunities

- T002 ∥ T003.
- After Phase 2: US1 (T008–T013) ∥ US2 (T015–T018).
- T010 ∥ T008.
- T030 ∥ T031 ∥ T031b.

## Implementation strategy

1. **MVP = US1.** December VAS everywhere, November pinned. It is small, because the brackets are unchanged; it ships first.
2. **US2 next.** This is the new capability; it ships when `verify-vt-comm` and `verify-vt-vas-golden` are green.
3. **US3, then US4.**
4. Every story keeps all suites green. Nothing is merged with a red `verify-*`.
