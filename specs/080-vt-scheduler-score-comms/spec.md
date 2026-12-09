# Spec 080 — VT Scheduling agents: a real score, a real calculator, no grey lists

**Status:** DRAFT — awaiting owner confirmation · **Date:** 2026-12-08 · **Module:** Vehicle Tracking (CLAUDE.md non-negotiable 16)

## 1. Objective

The owner opened a Scheduling agent's Agent Analytics (CB112, sub-campaign Scheduling) and found four things wrong:

| # | Owner said | What is actually happening (measured 8 Dec) |
|---|---|---|
| 1 | "remove all this" (the grey day list) | `notesHTML()` in `agent/vt-view.js` prints one line per day with no VT upload (8 days, 26 Nov – 7 Dec) on Today, My Progress and the team views. |
| 2 | "in my progress where is the agent score card" | The engine marks every Scheduling agent `rating.why = 'scheduling'` (rule book `teams.notRated`, "not rated in v1"), so the card says *"Scheduling agents are not rated yet"*. 6 of the 34 VT agents are Scheduling. |
| 3 | "why is the coms calculator not working" | `commPlan` is `null` for all 6 Scheduling agents: the generator only reads `Matrix VT Comm Model_<Month>26.xlsx`, which has no Scheduling sheet. A separate workbook, **`Matrix VT Scheduling Comm Model_November26.xlsx`** (reference/docs), was never read. |
| 4 | "I updated vehicle tracking, where is the data" | (a) No VT upload has committed since 7 Dec 14:44. Today's `BI Active 071226.xlsx` (06:58 SAST) went to the **VAS** station only; it never reached `vt_uploads`. (b) Even with it, a scheduler's tables are 0 by design: every sale is filed under the **selling** agent. |

**Owner decisions (8 Dec, this conversation):**
- D1 Score: *"Cases they scheduled"* — a scheduler is scored on the cases the Schedulers Data file names them on, plus QA, Talk Time and Attendance from the VAS files.
- D2 Commission: *"use the VT comms structure I gave you, and build the calculator out exactly like that for vehicle tracking"* — i.e. the Scheduling comm workbook, built like the existing VT/VAS calculator.
- D3 Grey lists: *"remove all the grey lists"*.

## 2. The data a scheduler can be measured on (the hard constraint)

- **Only the Schedulers Data file names the scheduler** (Master report, sheet "Schedulers Data", col J → `vt_cases.scheduler_cb`). November's file attributes 1,756 cases to six schedulers (CB112 = 422).
- The daily Scheduled & Missed "Created By" (col S) is the **seller** (39 Panimax users, 0 schedulers) — it cannot be used.
- **Consequence:** a December scheduler card and calculator have data only once a December Schedulers Data file is uploaded (`VT · Schedulers Data` slot; last one 25 Nov). Until then both say so in words — never a 0.

## 3. Requirements

### R1 — Remove the grey lists (D3)
- `notesHTML()` is no longer drawn on any Agent Analytics VT page (agent Today, My Progress; TL and CM views, `vt-view.js:229/186/313`). Both its kinds go: the per-day gap lines and the "figures start on …" line.
- The **stale-month notice** (`staleNoticeHTML`, "nothing uploaded for this business month yet") stays — it is a single sentence, not a list, and is the guard against painting rollover as zeros.
- PULSE's Upload Station gap line (`vt-pages.js:790`, staff only, tells the uploader which day to load) is **not** in scope.

### R2 — Scheduler score (D1, REVISED by the owner mid-build 2026-12-08: "not scheduler score, the agent score card like how it is in vas")
- Engine (`VTEngine`, rule book `specs/vt_engine_rules.json` + `VT_RULES`, dated `_changes[]`): `scheduling` leaves `teams.notRated`; new `rating.noOwnSales: ["scheduling"]`.
- A Scheduling agent gets the **standard agent score card** — the same VT/VAS composite through `CompositeCore.score`, the same card on My Progress. Their sales drivers (Fitment Rate, Target Achievement, Conversion) are **unmeasured, in words** ("a scheduler makes no sales of their own"), so the card renormalises over **QA 20 · Talk Time 5 · Attendance 5** (spec 077 windows). No scheduler-specific fitment driver.
- No VAS data yet → "Not rated yet … never a 0", in the scheduler's own words; never "Scheduling agents are not rated".
- Frozen months published before 080 keep their old "not rated in v1" wording (those digests still carry `why: 'scheduling'`).

### R3 — Scheduler commission calculator (D2)
- `tools/gen-comm-model.mjs` also reads `Matrix VT Scheduling Comm Model_<tag>.xlsx` → a new plan `VT_SCHED` inside the existing `@vt-comm` block (generated, never retyped). No December workbook exists: December rolls November (the VAS precedent), pinned and labelled "November's sheet".
- **Sheet "Scheduling Comm Model"** — bracket key = **new scheduled per day** (18 / 20 / 23 / 25 / 27, ×20 dialling days = 360 … 540 a month); payout = Commission (R500 … R1,500) **plus** the same amount again when the fitment rate on their scheduled cases is **≥ 80%** (col I "Comm – 80% + Fitment Rate"); Total = H + I (R1,000 … R3,000).
- Pace = scheduled so far ÷ working days elapsed (the VAS projection), bracket by per-day threshold; the page mirrors the VAS/VT calculator sections (hero, what-if +1/+2/+3 a day, the bracket table) through the existing `commCalc()` — never a second engine.
- **Sheet "Senior Scheduler"** — prizes, 1st/2nd: Highest Fitment Rate over 80% (R1,250 / R1,000), Highest fitments scheduled (R1,250 / R1,000), Lowest cancellation % (R1,000 / R750). Shown as a ranking among the Scheduling agents on the calculator page, labelled a projection.
- `vtTop` for a scheduler is the three Senior Scheduler prize boards (`vtTop.prizes[].board`), ranked by the Worker over the published `sched` rows; a measure with an "over 80%" bar ranks only those over it, and a scheduler not on a board still sees their own figure, unranked.
- **Built 2026-12-08 — two calls for the owner to confirm:** (a) `commCalc` pro-rates inside a bracket on that bracket's own rate, as on every VAS and VT sheet, so 21 a day (420) pays 420 × 750 ÷ 400 = R787.50 (R1,575 with the bonus), not a flat R750; (b) a case counts in the month by its **sale day** (Schedulers Data col B), because the merge reads col M "Date Scheduled" but stores no column for it — the book's `apptOn` is the Scheduled & Missed appointment day. Counting by col M needs a `vt_cases` column (a migration).
- No Schedulers Data for the month → the calculator says "waiting for the Schedulers Data upload" instead of "no commission sheet".

### R4 — "Where is the data" (no code; operating fact)
- Today's BI Active went to the VAS slot only; drop the same file on **VT · BI Active** (since 4ab2413 it is accepted, not "already uploaded") plus today's Scheduled & Missed, and a December **Schedulers Data** file for the scheduler figures.
- No new guard: the existing `vt-schedulers-stale` alert already fires.

## 4. Acceptance

1. No VT Agent Analytics page contains "No file carries a sale date" or the `vt-notes` card (agent, TL, CM).
2. With a fixture Schedulers Data naming CB9xxx as scheduler on N cases, F fitted: the scheduler's card shows a score out of 100, Fitment Rate = F/N, and no "not rated" sentence.
3. Without a Schedulers Data file in the month: Fitment Rate says it is waiting for the file; QA/Talk/Attendance still score; never a 0.
4. A scheduler at 21 scheduled/day (420) with fitment ≥ 80% projects R787.50 + R787.50 = R1,575 (commCalc pro-rates inside the R750 bracket — see R3 call (a)); at 79% projects R787.50; below 18/day projects R0 with the gap to the first bracket.
5. `verify-comm-model` oracle: every Scheduling bracket cell read back from the workbook; generated block unchanged by a second run.
6. VAS agents byte-identical (`verify-vt-vas-golden`); non-scheduler VT agents' scores unchanged (`verify-vt-rating` before/after on the live digest).

## 5. Tests (TDD — written first, RED, then GREEN)
`verify-vt-rating` (scheduler drivers, renormalisation, no-file state), `verify-comm-model` §10 (Scheduling oracle), `verify-vt-portal` (B2 rewritten: scheduler card + calculator; no grey list), `verify-vt-rules` (rule book drift), `verify-vt-vas-golden`, then the full `verify-vt-*` list in `specs/071-vehicle-tracking-analytics/deploy-checklist.md`.

## 6. Boundaries
- **Always:** engine decides, page paints; rule book + `VT_RULES` change together with a dated entry; comm model generated from the workbook.
- **Ask first:** any change to non-scheduler VT weights or windows; publishing the digest after deploy.
- **Never:** attribute a case to a scheduler from the S&M "Created By"; show a 0 for a missing file; touch VAS scoring.

## 7. Open questions for the owner
- Q1 **Schedulers Data for December:** it is the only file that names the scheduler. Can it be uploaded, and how often (monthly, or weekly so the card moves)? Without it the scheduler score runs on QA/Talk/Attendance only and the calculator waits.
- Q2 **"Date scheduled" (col M):** is it the day the booking was MADE or the appointment day? The bracket counts "new scheduled per day", so it should be the day booked. Default: col M = day booked.
- Q3 **Senior Scheduler:** do all six schedulers compete for those prizes, or only named senior schedulers? Default: all six, shown as a projection.
