# Research: Vehicle Tracking agent pages, like VAS

All decisions below were read off the existing code and the owner's direction ("follow the comms calc structure",
"calc must be like how it is in vas, the same look"). No open question remains.

## R1 — Mirror the VAS calculator, do not share it

- **Decision**: rebuild the VAS calculator's sections in `agent/vt-view.js` using the VAS page's own CSS classes
  (`coms-top`, `coms-av`, `coms-hero` `.lab/.amt/.line`, `coms-split`, `coms-meter`, `card figures`, `coms-rows`,
  `pace`, `seg`/`pill`, `tbl`, `chip2 beat|here|next|togo`) and its sentence patterns, with fitments where VAS says
  premium.
- **Rationale**: every VAS section reads VAS-only state — `calcMonth()`, `D.comm`, `ME.plan`, `saleFor()`, `R()`
  premium money, inputs `#cDays/#tDays/#cGwp`, `PLAN_LAB`. Making them unit-agnostic rewrites every VAS agent's page;
  FR-020 and `verify-vt-vas-golden` forbid that. Same pattern as the VT Today built on 2026-12-02 (shared classes,
  own renderer).
- **Alternatives**: a context object passed into the VAS functions (rejected: touches VAS); an iframe/embed of the
  VAS page (rejected: wrong model, wrong unit).

## R2 — The money stays one implementation; a new month gets VAS's baseline

- **Decision**: `vtComm()` keeps feeding `commCalc()` (fitments as the quantity, fitment share as the per-sale value).
  With no worked day it uses VAS `calcRun`'s baseline — one virtual day with nothing written over the month's
  working days + 1 — and flags `newMonth`, so the hero shows the first payout, the fitments it takes and about how
  many a day (VAS `freshHeroInner`).
- **Rationale**: `commCalc` refuses `cDays <= 0`; VAS solves exactly this case this way (agent/index.html `calcRun`).
- **Alternatives**: a separate "first bracket" sentence computed in the view (rejected: arithmetic in the page).

## R3 — The figures card is read-only; the lever is the what-if pills

- **Decision**: fitments done, working days worked and working days in the month are shown, not editable. The what-if
  is the VAS `+1 / +2 / +3 sales a day` pills, hidden when no working days remain. Opt-in % and Referral % stay as
  entries (the commission workbook's own inputs).
- **Rationale**: VAS removed editable figures on purpose (Nick, 2026-09-03). The spec's first draft said "editable";
  corrected in spec FR-004/FR-005.
- **Alternatives**: keep the VT number box for extra sales (rejected: not the VAS look).

## R4 — Today tiles are month-to-date, decided in the engine

- **Decision**: `todayFor` v2 computes each tile over the business month so far (cycle start → newest upload inside
  the month): Target achieved = sales a day ÷ daily target; Fitments done vs (daily target × days × fitment budget);
  Fitment rate vs the fitment budget; Average premium (fitted value ÷ units fitted, VAT-inclusive) vs the sheet's
  premium floor; QA = mean of evaluated calls on worked days this month vs the QA target; Attendance = Σ attended ÷
  Σ scheduled this month vs the attendance target.
- **Rationale**: the VAS rule "the rating row is the last five sessions and the checks are the whole month — two
  windows, both true" (CLAUDE.md NN12); the owner's "today is not showing the kpi". The rating card keeps its windows.
- **Alternatives**: keep tiles read off the card (rejected: dashes until the fifth worked day — the bug reported).

## R5 — Tile verdicts

- **Decision**: one rule for ratio tiles — ON TRACK at or over target, WATCH at or over `rating.floor` of it, FOCUS
  under, NO DATA with no value or no target. The Average premium tile is binary because its rule is (under the floor
  costs 20%): ON TRACK at or over the floor, FOCUS under; on a sheet with no floor (Digital) it shows the figure as
  "shown, not scored". Team-leader help keeps the 2026-12-02 rules (`VT_RULES.today.tlHelp`), now on the month-to-date
  figures; Fitments done shares Target achieved's sessions/pace rule.
- **Rationale**: no new number; `rating.floor` is already the rule book's "points start here".

## R6 — The stale-data flag

- **Decision**: the engine sets `period.stale = true` (with `newestOn`) when the newest upload is dated before the
  business month starts. Then: every month-to-date window is empty, every tile is NO DATA with "nothing uploaded for
  this business month yet", the number for today and the calculator use the new-month baseline (R2), and both pages
  show one notice naming the newest date. No window is printed whose end precedes its start.
- **Rationale**: FR-016/FR-017; live today (as of 10 Nov for a month starting 26 Nov).

## R7 — Top performers, built like VAS

- **Decision**: the Worker (`worker/src/vt.mjs`) attaches `vtTop` (never the VAS `top` key) to the agent answer: VT agents on the same commission
  sheet with fitments > 0, ranked by fitments done then sales, top 10, `{pos, name, sub, fitments, sales, me}`,
  `myPos`, `n`, `basis: 'fitments done, business month to date'` — the shape and privacy of `portal.mjs
  topPerformers`. No team list; the leader's name never travels.
- **Rationale**: VAS builds it in the Worker from the digest (Nick, 2026-09-15 / 09-21). A sort of ≤ ~50 rows is inside
  the FREE plan's CPU limit.

## R8 — The leader's view of a VT agent

- **Decision**: the existing overlay (`openAgent` → `/api/portal/vt/agent`) shows the agent's Today block (tiles,
  number, tracking) above the card, worded "their", without ask buttons — as VAS's leader drill-down shows the agent's
  KPIs without the calculator.
- **Rationale**: FR-019; mirrors VAS (`D.__back` branch shows `agentKpis` + hero, no ask buttons).

## Small fixes folded in

- "1th" → ordinal helper in the engine (`driverInputs` conversion reason).
- Tracking card with a target but no day counted says "no working day is counted yet", never "we need a target".
