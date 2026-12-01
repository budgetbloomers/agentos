# Implementation Plan: December commission model (VAS) + Vehicle Tracking commission calculator

**Branch**: `claude/eloquent-keller-0v1dm6` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

## Summary

There are three changes, and each follows spec 040's rule: brackets are **generated from the workbook, never retyped**.

1. **December VAS model.** The workbook's four visible sheets become `COMM_RULES` (version `2026-12`). November is
   pinned as `COMM_RULES_2026_11`, so a paid month never moves. The new "Paid Per Fitment R50" line becomes a
   `perFitment` value that adds R50 × the fitments credited to the agent.
2. **A VT commission model.** It lives in the **VT rule book**, because VT is its own module (non-negotiable 16).
   `VTEngine` attaches each agent's plan, projected fitments and commission, and the agent's VT card paints them.
   The page computes nothing (constitution I).
3. **The stand-alone calculator.** `agent/reference/original-index.tsx`, the source shared with the Vercel
   comms-calc app, gets December plus the five VT plans. The same maths runs on both surfaces, and a guard proves
   they agree.

## Technical Context

**Language/Version**: browser JavaScript (ES5-style inline scripts, run from `file://`), Node 22 ESM tools, TSX for
the stand-alone app

**Primary Dependencies**: none new. The workbook reader is `xlsx`, already in `nicks_code/diagnostics`

**Storage**: none new. The VAS model travels in the VAS digest's `comm` block (already); the VT model travels in the
VT digest (`kv:vt-digest`), per agent

**Testing**: `nicks_code/diagnostics/verify-*.mjs` (node, plus Playwright where a page is driven)

**Target Platform**: PULSE (`nicks_code/index.html`), Agent Analytics (`agent/index.html` + `agent/vt-view.js`), the
Worker portal (`worker/src/portal.mjs`, `worker/src/vt.mjs`), and the comms-calc app

**Constraints**:
- Every bracket equals its workbook row to the cent.
- A hidden sheet is never in a month's model.
- No VAS or VT score moves (`verify-vt-vas-golden`).
- No page literal: rules are read, not copied.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I. The Engine Decides, the Page Paints | VT commission is computed in `VTEngine` and VAS commission by the existing `commCalc` port, with a guard proving the two calculators agree. `vt-view.js` only paints. |
| II. One Money Model; an Absence Is Not a Nought | An opt-in %, referral %, premium or R50 count that is missing never applies an adjustment and is never read as 0; the card says "not counted yet". |
| III. The Agent List Is the Record | VT plan = the agent's roster sub-campaign. R50 fitments are credited through the CB join, never by name guessing. |
| IV. Like for Like | A month prices on its own model (month pinning), and VT stays a business month (26th → 25th). |
| VII. Every Rule Has a Guard | The workbook → rule book → each calculator chain is guarded to the cent, plus drift guards (VT rule book ↔ `VT_RULES`) and the VAS golden. |

No violations.

## Key decisions

- **D1. Sheets in the model.**
  - **VAS: visible sheets only.** The generator reads each sheet's `state` and skips `hidden` ones. December is M1,
    M2, EXP_COURTESY and EXP_CUDDLE; `EXP_DOWNUP` (hidden, still named Nov26) stays in November's pinned model only.
  - **VT: every sheet, hidden or not** (Aarav, 2026-12-01). December is PRED_M1, PRED_M2, PRED_EXP, REF_EXP and
    DIG_EXP.
  - **Scheduling:** a separate workbook (User Story 5), generated the same way when supplied.
- **D2. VT model location.** `specs/vt_engine_rules.json` gets `commission.models['2026-12']` with a dated
  `_changes[]` entry, and `VT_RULES` in `nicks_code/vt-engine.js` gets the same block (drift-checked by
  `verify-vt-rules`).
  - Each model holds:
    - `dd`;
    - plans `{PRED_M1:{channel:'predictive', tenure:'M1', fitPct:0.7, brackets:[{spd,fpd,fitments,comm}…]}, …,
      REF_EXP:{channel:'referral', tenure:'EXP', fitPct:0.8, …}, DIG_EXP:{…}}`;
    - `planMatch` (predictive → by tenure, referral / digital → their EXP plan, scheduling → `pending`);
    - `adjust` (opt-in bands, referral band, premium floor), each listing the plans it applies to.
  - The model is keyed by **business month**, the VT digest's own month.
- **D3. VT maths** = `commissionFor` with fitments in place of premium:
  - `projFit = fitted MTD ÷ workingDaysElapsed × workingDays`;
  - `comm = projFit × bracket.comm ÷ bracket.fitments`, where the bracket is the highest one whose fitments ≤ `projFit`;
  - then `× (1 + Σ applied adjustments)`.
- **D4. Inputs not in any file.** Opt-in %, referral % and average premium are what-if inputs on the card. The engine
  publishes the bands, and the card applies the published bands through one shared pure function
  (`VTComm.adjust`, the same source inlined in both places), so nothing on the page is a literal.
- **D5. R50 per fitment.** `COMM_RULES.perFitment = 50` (read from the workbook). The credited count is the VT book's
  fitted cases whose seller resolves to the VAS agent's CB (research R1); otherwise it is a what-if input.

- **D6. Source workbooks** (T001, 2026-12-01). They are kept in `../reference/docs/`, outside git (raw files never
  enter the repo), under the names the generator reads. Their sha256 values:
  - `Matrix Vas Comm Model_December26.xlsx`: `f2244fa17e13b9674d11acc311e7653327a475f2296e32d711378e0c6c90664a`
  - `Matrix VT Comm Model_December26.xlsx`: `5ba59924e60c2fa410095bbbc31ea2e0eae9bfc5257dfa67b3e85936523ea96e`

  Both are byte-identical to the files Aarav uploaded. A fresh cloud session has no `../reference/`, so copy the two
  uploads back under these names before running the generator or `verify-comm-model`.

## Research (resolve before or while doing the matching task)

- **R1.** Does `VTEngine.model` credit a fitted case to a seller who is not on a VT campaign (a VAS agent)? If yes,
  publish `fitments` for those agents to the VAS side. If no, R50 is a what-if input only, labelled "not counted
  yet".
- **R2.** Where does the comms-calc Vercel app get deployed from? Spec 040 says `agent/reference/original-index.tsx`
  is copied to the app's `src/routes/index.tsx`. Record the exact steps in `quickstart.md`.

## Project Structure (files touched)

```text
tools/gen-comm-model.mjs                       # + hidden-sheet skip, + readVt(), + perFitment; prints PULSE / TSX / VT-rule-book shapes
nicks_code/index.html                          # COMM_RULES → 2026-12 (+perFitment); COMM_RULES_2026_11 pinned; COMM_RULES_BY_MONTH['2026-11']
specs/vt_engine_rules.json                     # commission.models['2026-12'] + _changes[] entry
nicks_code/vt-engine.js                        # VT_RULES.commission (copy); VTComm (pure: plan match, projection, bracket, adjust); per-agent `comm` in model + digest
worker/src/vt.mjs                              # pass agent `comm` through the VT portal payload (no arithmetic)
agent/vt-view.js                               # VT commission card (paint only) + what-if inputs; team-leader view of an agent
agent/index.html                               # VAS card: December label, R50 line, Download/Upsell December message
agent/reference/original-index.tsx             # stand-alone app: December + REF_EXP / DIG_EXP + R50 + adjustments
nicks_code/diagnostics/verify-comm-model.mjs   # December VAS + VT to the cent; hidden sheets absent; November pinned
nicks_code/diagnostics/verify-vt-comm.mjs      # NEW: VT maths grid, adjustments, plan matching, missing inputs, card equivalence
nicks_code/diagnostics/verify-agent-analytics.mjs  # commCalc ≡ original-index.tsx incl. R50; VT card renders for a VT agent
```
