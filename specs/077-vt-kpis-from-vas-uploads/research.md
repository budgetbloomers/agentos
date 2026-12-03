# Research: VT agents' KPIs from the usual VAS uploads

Facts read from live data (counts only) and the code on 2026-12-03.

## R1 — Are VT agents in the VAS files?

- **Finding**: yes, by CB. Previous business month (`kv:vt-digest-cycle-2026-11`): QA measured 33/36, Talk 34/36, Attendance 36/36, real values (e.g. QA 87.4, talk 219 min, attendance 100). Current month Today tiles (same stores, read to the month's end): Attendance 34/34, QA 28/34.
- **Decision**: no new join (no name / user-group matching). CB stays the key.

## R2 — Why the current card is empty

- **Finding**: `VTEngine.model()` calls `vasOf(a.code, opts.vas, cyc.from, asOf, W.days)` with `asOf` = newest VT extract (10 Nov). `vasOf` keeps rows with `r.d <= asOf`; the Dec business month starts 26 Nov → zero rows → `V.n = 0` → "no worked session yet this month" for QA / Talk / Attendance (28/28 rated agents).
- **Decision**: give `vasOf` its own end: `vasTo = min(V.through, cyc.to)` when PULSE supplies `through`; otherwise `asOf` (today's behaviour).
- **Alternatives**: (a) pass `cyc.to` as the end — rejected: no date to show on the card, and a future-day register row (rosters filled ahead) could count; (b) compute the end in the engine from `V.days` — rejected: per-agent max, not the files' coverage; PULSE knows the stores.

## R3 — What `through` is

- **Decision**: in `vtVasInputs(from, to, codes)`, `through` = the newest date d in [from, to] for which any of `S.att[d]`, `S.calls[d]`, `S.evals[d]` has a key, and d ≤ today (SAST, PULSE's own today helper); `null` when none.
- **Rationale**: the files' coverage, not one agent's; a day with only a future roster row is not data.

## R4 — Target Achievement

- **Finding**: with `V.n > 0`, TA = `V.sales / (target × V.n)` where sales per day come from the VT day rows. VAS sessions after the VT end have no uploaded sales → TA would read low/0 (false nought).
- **Decision**: `vasOf` also returns `ta: { n, sales }` over the last `windowSessions` worked sessions with `d ≤ vtTo` (VT `asOf`). `driverInputs('targetAch')` uses `ta` when `ta.n > 0`; otherwise the existing month rule. When the period is stale the reason reads "waiting for the Vehicle Tracking uploads (newest <date>)".

## R5 — Fitment Rate and Conversion

- **Decision**: unchanged maths (VT files). Only the reason text changes when the period is stale and the driver is unmeasured: "waiting for the Vehicle Tracking uploads (newest <date>)". Conversion's existing reasons (no target, < convMinDataDays) stay when the period is not stale.

## R6 — Rule book / version

- **Decision**: add `rating.vasWindowEnd` (text: "QA, Talk Time and Attendance read the VAS register / dialler / QA files up to the newest day those files cover inside the business month (PULSE vtVasInputs.through), never cut at the newest VT upload; Target Achievement counts only worked sessions on days the VT files cover") to `specs/vt_engine_rules.json` and `VT_RULES`, with a `_changes[]` entry dated 2026-12-03 (spec 077). Keep `version: "vt-2.0"`.
- **Rationale**: weights, targets, points and window lengths are unchanged; the version string is asserted in 8 suites and travels in every digest — bumping it buys nothing and risks breakage.

## R7 — Republish

- **Finding**: `tools/digest-republish.mjs` VT-JOBS builds the live business month (`kv:vt-digest`) and the one just closed (`kv:vt-digest-cycle-YYYY-MM`) on every run, from the LOCAL built PULSE (`site/pulse`). So after `prepare-site`, one `--apply` run republishes Dec (live) and Nov (closed) with the fix; the tick keeps them fresh.

## R8 — Card wording

- **Decision**: `agent/vt-view.js` window sentence (~line 72) gains "QA, Talk Time and Attendance run to <window.vasTo>" when `vasTo` differs from `window.to`; the stale notice says the sales and fitment figures wait for the uploads while QA, Talk Time and Attendance are this month's. No figure computed in the page.
