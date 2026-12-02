---

description: "Task list — Vehicle Tracking agent pages, like VAS (spec 075)"
---

# Tasks: Vehicle Tracking agent pages, like VAS

**Input**: Design documents from `specs/075-vt-agent-pages-like-vas/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/vt-agent-payload.md, quickstart.md

**Tests**: REQUIRED. Constitution Principle VII ("every rule and every fix ships with a `verify-*.mjs` suite written
first — red, then green"). Every test task below is written and run RED before its implementation task.

**Organization**: by user story (spec.md). All paths are relative to `agentos/`. Fictional agents only (CB91xx,
`nicks_code/diagnostics/vt-digest-fixture.mjs`); never sign in as a real agent.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different file, no dependency on an unfinished task
- **[Story]**: US1 calculator · US2 Today KPIs · US3 no contradictions · US4 leader view

---

## Phase 1: Setup

**Purpose**: record the starting point so every later change is measured against it

- [X] T001 Run the baseline and save the results to `specs/075-vt-agent-pages-like-vas/baseline.txt`: `node tools/vt-verify.mjs`, `node nicks_code/diagnostics/verify-vt-portal.mjs`, `node nicks_code/diagnostics/verify-vt-vas-golden.mjs`, `node nicks_code/diagnostics/verify-agent-analytics.mjs` — all must be green before any change
- [X] T002 [P] Write the VAS calculator section inventory to `specs/075-vt-agent-pages-like-vas/vas-sections.md`: for each of `comsTop`, `freshNoticeHTML`, `comsExplain`, `comsHero`/`comsHeroInner`/`freshHeroInner`, `comsFigures`/`figRowsInner`, `whatIfHTML`/`whatIfBody`, `topHTML`, `comsTableCard`/`toolBody` in `agent/index.html` list its outer element, CSS classes, headings and sentence patterns — the checklist the parity test (T009) asserts against

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the engine facts all three P1 stories read — the stale-data flag, correct ordinals, the rule-book `today` section

- [X] T003 Write RED tests in `nicks_code/diagnostics/verify-vt-today.mjs` (new section "G · freshness and wording"): (a) a model whose newest upload is before the cycle start has `period.stale === true` and `period.newestOn === asOf`; (b) one whose newest upload is inside the cycle has `stale === false`; (c) `emptyCyclePayload` carries `stale` too; (d) the conversion "scored from the month's Nth working day" reason reads 1st / 2nd / 3rd / 4th / 5th / 11th / 21st correctly
- [X] T004 Add `period.stale` and `period.newestOn` in `model()` (and pass through `digest()` / `emptyCyclePayload()`) in `nicks_code/vt-engine.js`: `stale = asOf < cycle.from`; data-model.md rule — "when `stale`, no month-to-date window is shown; every month-to-date figure is null (never 0)"
- [X] T005 Add an `ordinal(n)` helper and use it in `driverInputs` (the `conv` reason, currently `minD + 'th'`) in `nicks_code/vt-engine.js`
- [X] T006 Extend the `today` rule section in BOTH `specs/vt_engine_rules.json` and `VT_RULES.today` in `nicks_code/vt-engine.js`: `tiles: ["targetAch","fitted","fitRate","avgPremium","qa","attendance"]`, `binaryFloor: ["avgPremium"]`, actions + Help Center topics for `fitted` and `avgPremium`; dated `_changes[]` entry (2026-12-02, owner "today is not showing the kpi and today needs to be like vas"); `node nicks_code/diagnostics/verify-vt-rules.mjs` green

**Checkpoint**: T003 green; `verify-vt-rules`, `verify-vt-engine`, `verify-vt-digest` green.

---

## Phase 3: User Story 1 — the full VAS calculator for a VT agent (P1) 🎯 MVP

**Goal**: Projected Commission is the VAS calculator — same sections, order and look — on the VT model (paid on fitments), answering even with no worked day.

**Independent Test**: for a fictional agent on each of the 5 sheets, at no-worked-day / below-first-bracket / inside-a-bracket, every VAS section has its VT counterpart with the same classes, and every rand equals the workbook row (38/38 rungs).

### Tests for User Story 1 (write first, run RED)

- [X] T007 [P] [US1] Extend §9 of `nicks_code/diagnostics/verify-comm-model.mjs`: (a) `_vtComm` with `completedDays: 0` returns `newMonth` and, for VT_DIGITAL_EXP, `nextMove.nextComm === 2500` with a gap of 85 fitments and `ceil(85 / workingDays)` a day; same check for the first rung of all 5 sheets; (b) standing on every rung still pays it to the cent (38/38, existing); (c) `_whatIf(n)` for n = 1, 2, 3 adds `n × fitRate × remainingDays` fitments and scales rand by the modifier factor; (d) no what-if when `remainingDays === 0`
- [X] T008 [P] [US1] Add a "top performers" section to `nicks_code/diagnostics/verify-vt-portal.mjs` (where the agent answer is exercised; moved from verify-vt-worker, which covers intake only): the VT agent answer carries `vtTop` (never the VAS `top` key) = agents with the same `commPlan` and `fitments > 0`, ranked by fitments then sales, at most 10, `{pos, name, sub, fitments, sales, me}`, `myPos`, `n`, `basis`; no agent from another sheet; no team list; omitted for an agent with no plan; and still no `comm` key
- [X] T009 [US1] Add section "B3c · the calculator, side by side with VAS" to `nicks_code/diagnostics/verify-vt-portal.mjs`: for every row of `vas-sections.md` (T002) the VT page has the same element with the same classes in the same order; the figures card has NO input for fitments or days (read-only, as VAS); the what-if shows `+1 / +2 / +3 sales a day` pills and picking one moves the what-if figures; opt-in and (Referrals/Digital only) Referral % inputs exist; the ladder chips read Beat / You are here / Next up / To go; screenshot `scratch/vt/vt-agent-calc.png` and the VAS one beside it
- [X] T010 [US1] Add a no-worked-day case to B3c in `nicks_code/diagnostics/verify-vt-portal.mjs`: a fictional Digital agent with `mtd.workingDays 0` sees the hero "R2 500 — your first payout", "85 fitments", "about N a day", and never "nothing to project from"

### Implementation for User Story 1

- [X] T011 [US1] Give `vtComm()` the VAS new-month baseline in `agent/vt-view.js`: when `completedDays` is not > 0 run `commCalc(plan, 1, totalDays + 1, 0, extra, rules)` and set `newMonth` (research R2); expose `_whatIf` for T007
- [X] T012 [US1] Build `vtTop` in `worker/src/vt.mjs` (`agentBody`), mirroring `topPerformers()` in `worker/src/portal.mjs`: same commission sheet only, `fitments > 0`, by fitments then sales, top 10, `basis: 'fitments done, business month to date'`; the leader's name never travels
- [X] T013 [US1] Mirror the VAS header in `agent/vt-view.js`: `vtComsTop()` (`coms-top`, `coms-av`, "Projected Commission Calculator", name · code · Vehicle Tracking · sheet · month — working days) and `vtFreshNotice()` (shown when `newMonth`)
- [X] T014 [US1] Mirror the hero in `agent/vt-view.js`: `vtHeroInner()` — normal (`coms-hero` "Bracket you are on pace for", amount after modifiers + "bracket N · projected, not earned", line, `coms-split` gap to next bracket in fitments + "Get N more fitments per remaining day", what the next bracket adds, `coms-meter`), new month (VAS `freshHeroInner`: first payout, fitments it needs, about N a day, the climb line), and below the first bracket
- [X] T015 [US1] Mirror the explanation card in `agent/vt-view.js`: `vtComsExplain()` — "Two different things, both called commission", worded for fitments (what a fitment is, what a bracket is, Today vs this page)
- [X] T016 [US1] Mirror the figures card READ-ONLY in `agent/vt-view.js`: `vtComsFigures()` (`card figures`, "Your figures for …", rows: Sheet, Working days worked, Working days in the month, Fitments done; then average fitments a day, fitments projected, remaining days, `pace` bar) and the opt-in % / Referral % entries (Referral only where the sheet carries the rule) with their modifier table; remove the old "Extra sales a day" number box
- [X] T017 [US1] Mirror the what-if in `agent/vt-view.js`: `vtWhatIf()` — VAS `seg` pills `+1 / +2 / +3 sales a day` (default +1, `VT.extra`), body rows (fitments you would do, more than now by, bracket you would reach, commission after modifiers); hidden when no working days remain; pill clicks handled by the delegated click listener
- [X] T018 [US1] Mirror the top performers card in `agent/vt-view.js`: `vtTopHTML()` from `D.vtTop` — "Top performers — <sheet>", "top N by fitments done — you are #k of n", table `#, Agent, Sub-campaign, Fitments, Sales`, own row highlighted; nothing when `top` is absent
- [X] T019 [US1] Mirror the bracket gap analysis in `agent/vt-view.js`: `vtComsTable()` — "Bracket gap analysis", columns `#, Bracket fitments, Bracket commission (after modifiers), Fitment gap total, Fitment gap a remaining day, Status` with `chip2 beat|here|next|togo`, and the footnote naming the sheet
- [X] T020 [US1] Assemble `calcHTML()` in VAS order in `agent/vt-view.js` (head → fresh notice → explanation → hero → figures → what-if → top → ladder), keep the no-sheet and no-model messages, rebuild with `node tools/prepare-site.js`, run T007–T010 GREEN, and look at `vt-agent-calc.png` beside the VAS page

**Checkpoint**: US1 complete — the calculator stands on its own and passes T007–T010.

---

## Phase 4: User Story 2 — Today shows the KPIs from day one, like VAS (P1)

**Goal**: Today's six tiles carry month-to-date figures with target and verdict, like VAS; the rating card stays underneath with its own windows, each stated.

**Independent Test**: a fictional agent with month data has a figure on every tile whose KPI has data; one without data has NO DATA with a reason and no figure.

### Tests for User Story 2 (write first, run RED)

- [X] T021 [P] [US2] Rewrite sections A/D of `nicks_code/diagnostics/verify-vt-today.mjs` for tiles v2: six tiles in the order `targetAch, fitted, fitRate, avgPremium, qa, attendance`; each value month to date (QA = mean of evaluated calls on worked days in the cycle; Attendance = Σact ÷ Σemp ×100 in the cycle; Fitments done target = daily target × days × fitment budget; Average premium = fitted value ÷ units fitted vs the sheet's floor); data-model.md rules verbatim — "`status 'none'` ⇒ `value === null`; `status 'shown'` ⇒ `value !== null && target === null`"; Average premium is binary (pass at/over floor, focus under); a Digital agent's Average premium is `shown`; TL-help rules carried over
- [X] T022 [US2] Update B1b in `nicks_code/diagnostics/verify-vt-portal.mjs`: six tiles with the new labels, every tile whose KPI has data shows a figure (no "—"), a `shown` tile reads "shown, not scored" with no NO DATA pill, the tiles state "business month to date (from – to)" and the rating card still states its own windows

### Implementation for User Story 2

- [X] T023 [US2] Compute the month-to-date QA and attendance from the register and evaluations in `nicks_code/vt-engine.js` (`registerOf` rows in the cycle; `opts.vas.evals[code]` on worked days), null when there are none
- [X] T024 [US2] Rewrite `todayFor()` tiles as v2 in `nicks_code/vt-engine.js` per data-model.md (`k, value, target, unit, status, why, below, of, tlHelp, topic, action`; `today.window`), statuses from `tileStatus` / the binary floor rule, reasons in words with `ordinal()`
- [X] T025 [US2] Paint tiles v2 in `agent/vt-view.js` (`vtTiles`): units (`pct` / `count` / `rand`), the `shown` state as "shown, not scored", NO DATA with its reason and no figure, and a line naming the window; keep the drill-down (T024 fields)
- [X] T026 [US2] Add the window sentence to the rating card's intro in `agent/vt-view.js` so the two windows read as two windows (FR-014); rebuild and run T021–T022 GREEN

**Checkpoint**: US2 complete — Today shows the KPIs.

---

## Phase 5: User Story 3 — never contradict, never paint zeros (P1)

**Goal**: one target per page, windows that run forwards, and a plain notice when the newest VT upload predates the business month.

**Independent Test**: render both pages in each state (stale, just started, in progress, no target, joined mid-month) and find zero contradictions.

### Tests for User Story 3 (write first, run RED)

- [X] T027 [P] [US3] Add to `nicks_code/diagnostics/verify-vt-today.mjs`: `track.status === 'notStarted'` when a target exists and `daysDone === 0`; `today.window.from <= today.window.to` always and `today.window === null` when stale; when stale every tile is `none` with the reason "nothing uploaded for this business month yet"; `track.sales / track.target === track.pct` (existing)
- [X] T028 [US3] Add section "B5 · a stale month" to `nicks_code/diagnostics/verify-vt-portal.mjs` with a fixture whose newest upload is before the cycle start: both pages show one notice naming the newest date and saying nothing for this business month is uploaded; no text matches a window whose end precedes its start; no "we need a target on file" when a target exists; the calculator shows the new-month hero; screenshot `scratch/vt/vt-agent-stale.png`

### Implementation for User Story 3

- [X] T029 [US3] Add `track.status 'notStarted'` and the stale handling of `today` (window null, tiles none with the reason, number on the full month) in `nicks_code/vt-engine.js`
- [X] T030 [US3] Paint the stale notice at the top of Today and Projected Commission in `agent/vt-view.js` (from `period.stale` / `period.newestOn`), word the tracking card for `notStarted` ("no working day is counted yet — your target for the month is N"), and print windows only from `today.window`; rebuild and run T027–T028 GREEN

**Checkpoint**: US3 complete — the owner's five on-screen problems are each covered by a failing-then-passing check.

---

## Phase 6: User Story 4 — a leader sees the same pages (P2)

**Goal**: a team leader or campaign manager opening a VT agent sees the agent's Today figures, worded about the agent, without ask buttons.

**Independent Test**: open a fictional VT agent from a fictional leader and compare every figure with the agent's own page.

- [X] T031 [US4] Add to `nicks_code/diagnostics/verify-vt-portal.mjs`: the leader overlay (`[data-vtcb]` → `openAgent`) shows the agent's tiles, number and tracking with figures equal to the agent's own page, "their" wording, and no `[data-vtask]` / ask button (RED first)
- [X] T032 [US4] Render `todayTopHTML()` for `VT.detail` above the card in `openAgent()` in `agent/vt-view.js`, with the back wording and no ask buttons; run T031 GREEN

---

## Phase 7: Polish & cross-cutting

- [X] T033 [P] Run `node nicks_code/diagnostics/verify-vt-rules.mjs` (no rule literal in `agent/vt-view.js`) and `node nicks_code/diagnostics/verify-agent-analytics.mjs` (every colour token defined) — fix any finding
- [X] T034 Run the full sweep and compare with `baseline.txt`: `node tools/vt-verify.mjs`, `verify-vt-portal`, `verify-vt-views`, `verify-vt-worker`, `verify-vt-app`, `verify-vt-build`, `verify-vt-station`, `verify-vt-export`, `verify-vt-isolation`, `verify-vt-vas-golden`, `verify-vt-dashboard`, `verify-agent-analytics`, `verify-agent-card`, `verify-public-holidays`, `verify-drill` — all green, VAS golden unchanged
- [X] T035 [P] Add one sentence to `CLAUDE.md` non-negotiable 16 recording the VT Today v2 (month-to-date tiles, two windows) and the mirrored calculator (paid on fitments, read-only figures, entered opt-in / Referral %), and bump nothing in the constitution unless a principle changed
- [X] T036 Commit in conventional form (one commit per story where practical) on `feature/vt-dashboard`, ticking each finished task in `specs/075-vt-agent-pages-like-vas/tasks.md`
- [ ] T037 With the owner's go-ahead: deploy the Worker (`npx wrangler deploy` in `worker/`), then Pages (`node tools/prepare-site.js` + `npx wrangler pages deploy site --project-name chatterbox-agentos --branch main`), run `verify-cors-headers --live` and `verify-live-save --live`, republish (`node tools/digest-republish.mjs --apply`), and read back the live VT digest counts (no names) per quickstart.md §5

---

## Dependencies & Execution Order

### Phase dependencies

- Setup (T001–T002) → Foundational (T003–T006) → US1, US2, US3 → US4 → Polish
- US1, US2 and US3 all edit `agent/vt-view.js`, so in one pair of hands they run in order US1 → US2 → US3; their engine and test tasks can run beside each other

### Story dependencies

- **US1** needs T003–T006 (stale flag decides the new-month hero); independent of US2/US3
- **US2** needs T006 (tile set); independent of US1
- **US3** needs T004 and T024 (window and tiles exist to be checked)
- **US4** needs US2 (it shows the Today block)

### Within each story

Tests written and RED → engine → Worker → page → GREEN → look at the screenshot → commit.

## Parallel examples

```text
# After Phase 2, in parallel:
T007 verify-comm-model §9 (calculator maths)     T008 verify-vt-worker top list     T021 verify-vt-today tiles v2
# US1 engine/Worker work beside page work:
T012 worker/src/vt.mjs top list                   T011–T020 agent/vt-view.js (sequential, one file)
```

## Implementation strategy

1. **MVP = US1** (the calculator): Phases 1–3, then check against the VAS page side by side and stop for the owner's eye.
2. Add **US2** (Today KPIs) and **US3** (no contradictions) — together they close every problem in the owner's screenshot.
3. Add **US4**, polish, full sweep, deploy with go-ahead, republish, live read-back.

The live VT data gap (no upload since 10 Nov) is not a task: once T030 ships, the pages say it plainly, and they fill
in as the VT files are uploaded.
