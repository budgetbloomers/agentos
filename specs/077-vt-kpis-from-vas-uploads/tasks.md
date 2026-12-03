# Tasks: VT agents' KPIs from the usual VAS uploads

**Input**: `specs/077-vt-kpis-from-vas-uploads/` — plan.md, spec.md (+ Clarifications 2026-12-03), research.md, data-model.md, contracts/rating-window.md, quickstart.md

**Owner constraint**: "do not break the current system". Every change is backward compatible (no `through` → today's behaviour byte for byte), and every existing suite must stay green; an existing assertion may change ONLY where it encodes the old cut-off, with a `spec 077` comment saying why.

**Tests**: REQUIRED (test-first, project rule).

**Files that change**: `nicks_code/vt-engine.js`, `nicks_code/index.html` (`vtVasInputs` only), `specs/vt_engine_rules.json`, `agent/vt-view.js`, `nicks_code/diagnostics/verify-vt-rating.mjs`, `nicks_code/diagnostics/verify-vt-portal.mjs`, `CLAUDE.md`.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Record the baseline in `specs/077-vt-kpis-from-vas-uploads/baseline.txt` (counts only): `node tools/prepare-site.js`, `node tools/vt-verify.mjs` (17 suites), `verify-vt-portal.mjs`, `verify-vt-vas-golden.mjs`, `verify-agent-analytics.mjs`, `verify-comm-model.mjs`
- [X] T002 List in `specs/077-vt-kpis-from-vas-uploads/baseline.txt` every assertion in `nicks_code/diagnostics/` that mentions "no worked session yet this month" or calls `vasOf` (`grep -n`), so any later re-baseline is explained

---

## Phase 2: Foundational — the two window ends (blocks every story)

**Purpose**: contract `contracts/rating-window.md` guarantees 1, 2, 5. Backward compatible.

- [X] T003 Write failing tests in `nicks_code/diagnostics/verify-vt-rating.mjs`, new section `spec 077 · the VAS window end`, on fictional rows: (a) `E.vasOf(code, V, from, '2026-12-02', days, '2026-11-10')` — VAS rows on 26 Nov–2 Dec are the worked sessions (n = 5), QA / talk / attendance read from them, and `ta.n === 0`; (b) `E.vasOf` with the OLD five arguments returns what it returned before (`ta` aside); (c) `E.model(...)` with `opts.vas.through = '2026-12-02'` and a VT book whose newest extract is 10 Nov → `rating.window.vasTo === '2026-12-02'`, `window.to === '2026-11-10'`, QA / talk / attendance `measured: true`; (d) the same model WITHOUT `through` → every rating byte-identical to the pre-077 output
- [X] T004 In `nicks_code/vt-engine.js` `vasOf(code, V, from, asOf, days, vtTo)`: keep the 4th argument's meaning (VAS rows `r.d <= asOf`); add optional 6th `vtTo` (defaults to `asOf`); return `ta: { n, sales }` = the last `R.rating.windowSessions` rows with `act > 0` and `d <= vtTo`, sales summed from `days` as today
- [X] T005 In `nicks_code/vt-engine.js` `model()` (~line 1319): `var vasTo = opts.vas && opts.vas.through ? minD(opts.vas.through, cyc.to) : asOf;` call `vasOf(a.code, opts.vas, cyc.from, vasTo, W.days, asOf)`; pass `vasTo`, `stale` and `newestOn: asOf` into the rating ctx; in `rating()` set `base.window.vasTo = ctx.vasTo != null ? ctx.vasTo : (ctx.asOf || null)`
- [X] T006 In `nicks_code/index.html` `vtVasInputs(from,to,codes)` (VT-only; caller: `nicks_code/vt-pages.js` `vasFor`): compute `through` = the newest date d with `from <= d <= to` and d ≤ today SAST (reuse PULSE's SAST date if one exists, else `new Date(Date.now()+2*3600000).toISOString().slice(0,10)`) for which `S.att[d]`, `S.calls[d]` or `S.evals[d]` has any key; `null` when none; return it on BOTH return paths
- [X] T007 Run `verify-vt-rating.mjs` (T003 green) and `node tools/vt-verify.mjs` — all 17 suites green; any assertion that fails ONLY because it encoded the VT cut-off for VAS rows is re-baselined with a `spec 077` comment

**Checkpoint**: QA / Talk / Attendance read to the VAS end; nothing else moves.

---

## Phase 3: User Story 1 — QA, Talk Time and Attendance show real figures (P1) 🎯 MVP

**Goal**: a VT agent whose VAS rows run past the newest VT upload sees real QA / Talk / Attendance on My Progress.

**Independent test**: the portal fixture with a stale VT month and VAS rows inside it shows the three drivers measured on My Progress.

- [X] T008 [US1] In `nicks_code/diagnostics/verify-vt-portal.mjs` add block `B1c · spec 077 — QA, Talk Time and Attendance from the VAS uploads`: build a fictional stale business month (VT book newest extract before the month) with VAS rows for CB9101 inside the month and `through` set (reuse the B3c stale fixture's construction), publish it, open My Progress as `vtAgent`, assert the `qa`, `talk`, `attendance` rows show points and a figure and none says "no worked session yet this month" — must FAIL before T004–T006
- [X] T009 [US1] Add to B1c: a fictional agent with VAS sessions but no QA evaluation on them → the QA row says "no QA evaluation on your last worked sessions" and is unscored; the remaining drivers' effective weights add up
- [X] T010 [US1] Run `node tools/prepare-site.js` and `verify-vt-portal.mjs` — B1c green; `verify-vt-vas-golden.mjs` and `verify-agent-analytics.mjs` unchanged counts

---

## Phase 4: User Story 2 — VT-file KPIs wait in words, never 0 (P1)

**Goal**: Target Achievement uses only sessions the VT files cover; Fitment Rate / TA / Conversion say they wait for the VT uploads when the month is stale.

**Independent test**: in the stale fixture, `targetAch` is unmeasured with "waiting for the Vehicle Tracking uploads (newest 10 Nov)", never a value from VAS-only sessions.

- [X] T011 [US2] In `nicks_code/diagnostics/verify-vt-rating.mjs` add failing tests: (a) `targetAch` with `vasRow.ta.n === 0`, `vasRow.n === 5` and a stale ctx → `value: null`, not measured, `why` matches `/^waiting for the Vehicle Tracking uploads \(newest \d{1,2} [A-Z][a-z]{2}\)$/`; (b) with `ta.n === 3` → value = `ta.sales / (target × 3) × 100`; (c) `fitRate` and `conv` unmeasured in a stale month carry the same reason; their VALUES in a non-stale month are unchanged
- [X] T012 [US2] In `nicks_code/vt-engine.js` `driverInputs`: `targetAch` uses `V.ta` (`V.ta.n > 0` → `V.ta.sales / (a.target * V.ta.n) * 100`, window `'sessions'`), else the existing month rule; when `ctx.stale` and the driver has no evidence, `why = 'waiting for the Vehicle Tracking uploads' + (ctx.newestOn ? ' (newest ' + <D MMM> + ')' : '')` for `fitRate`, `targetAch`, `conv` (date built from the ISO string with the engine's existing formatter if one exists — no locale call)
- [X] T013 [US2] Run `verify-vt-rating.mjs`, `verify-vt-engine.mjs`, `verify-vt-oracle.mjs`, `verify-vt-periods.mjs` — green; re-baseline only cut-off assertions with a `spec 077` comment

---

## Phase 5: User Story 3 — the card says how far each source runs (P2)

**Goal**: "QA, Talk Time and Attendance run to <vasTo>" beside the VT dates; one date when equal.

**Independent test**: B1c's card text has both dates; the existing B1 fixture shows one.

- [X] T014 [US3] In `nicks_code/diagnostics/verify-vt-portal.mjs` B1c assert the card's window sentence contains `QA, Talk Time and Attendance run to` and the VAS date, and the VT date; and the existing B1 sentence (`26 Oct – 10 Nov`) still matches when `vasTo === window.to` — must FAIL first
- [X] T015 [US3] In `agent/vt-view.js` the window sentence (~line 72): when `w.vasTo && w.vasTo !== w.to` append `' QA, Talk Time and Attendance run to ' + esc(day(w.vasTo)) + '.'`; no date computed in the page
- [X] T016 [US3] In `agent/vt-view.js` `staleNoticeHTML`: when `d.me.rating.window.vasTo >= p.from`, say the sales and fitment figures wait for the Vehicle Tracking uploads while QA, Talk Time and Attendance are this month's; keep the existing sentence otherwise
- [X] T017 [US3] Run `verify-vt-rules.mjs` (no rule literal in `agent/vt-view.js`) and `verify-vt-portal.mjs` — green

---

## Phase 6: User Story 4 — leaders see the same figures (P2)

**Goal**: the leader's overlay shows the agent's card figures.

**Independent test**: B4 overlay for the B1c fixture agent shows the same QA / Talk / Attendance rows as the agent's My Progress.

- [X] T018 [US4] In `nicks_code/diagnostics/verify-vt-portal.mjs` add to B1c (as `tlOne`): the overlay `[data-vtcb="CB9101"]` rows `qa`, `talk`, `attendance` equal (text, "your"→"their" aside) the agent's own rows — expected to pass with no code change; fix `agent/vt-view.js` only if it fails

---

## Phase 7: Rule book, docs, polish

- [X] T019 [P] Add `rating.vasWindowEnd` (text in research.md R6) to `specs/vt_engine_rules.json` AND `VT_RULES` in `nicks_code/vt-engine.js` (identical), plus a `_changes[]` entry in the JSON `{ "date": "2026-12-03", "by": "Spec Kit 077", "key": "rating.vasWindowEnd", "from": null, "to": "<same text>", "why": "owner 2026-12-03: talk time, QA and attendance come from the VAS uploads as far as they run; fitment from the VT uploads" }`; keep `"version": "vt-2.0"`; run `verify-vt-rules.mjs`
- [X] T020 [P] Update `CLAUDE.md` NN16 after the spec 076 sentence: "**VAS-fed drivers run to the VAS files (Spec Kit 077, 2026-12-03):** QA, Talk Time and Attendance on the VT card read PULSE's register / dialler / QA stores up to `vtVasInputs.through` (the newest day those files cover in the business month), never cut at the newest VT upload; Target Achievement counts only sessions the VT files cover; Fitment Rate / TA / Conversion say "waiting for the Vehicle Tracking uploads" when the VT files are behind. Guarded by `verify-vt-rating` §077 and `verify-vt-portal` B1c."
- [X] T021 Full regression (quickstart §2): `node tools/prepare-site.js`, `tools/vt-verify.mjs`, `verify-vt-portal`, `verify-vt-vas-golden`, `verify-agent-analytics`, `verify-comm-model`; compare with `baseline.txt` — VAS counts identical, every suite green
- [X] T022 Dry-run the republish locally: `node tools/digest-republish.mjs` (NO `--apply`) — the VT lines show Dec (live) and Nov (closed) built, agent counts as before, no error
- [X] T023 Review the diff of `nicks_code/vt-engine.js`, `nicks_code/index.html` (`vtVasInputs` only), `agent/vt-view.js` with the `ecc:code-reviewer` agent; fix CRITICAL/HIGH
- [X] T024 Mark every task `[X]` in `specs/077-vt-kpis-from-vas-uploads/tasks.md` and report; live republish + Pages deploy + count check ONLY on the owner's go-ahead (quickstart §3)

---

## Dependencies & execution order

- Phase 1 → Phase 2 (engine + PULSE, blocks all) → US1 → US2 → US3 → US4 → Phase 7.
- US1 and US2 both edit `nicks_code/vt-engine.js` and the same test files — sequential.
- US3 edits `agent/vt-view.js` only; US4 is test-only.

## Parallel opportunities

- T019 (rule book) and T020 (CLAUDE.md) — different files, after Phase 2.

## Implementation strategy

- **MVP = Phase 2 + US1 + US2**: real QA / Talk / Attendance, and no false zeros for the VT-file KPIs — the owner's request.
- US3 makes the two dates visible; US4 pins the leader view.
- Nothing is published or deployed by these tasks without the go-ahead.
