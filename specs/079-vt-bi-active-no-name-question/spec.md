# Spec 079 — The VT BI slot takes "BI Active" without asking about "Fitted"

Status: AWAITING OWNER CONFIRMATION · Date: 2026-12-07 · Delta on spec 071 task C1 (30 Nov 2026) and rule book vt-1.3 (incident 2026-11-24)

## Objective

Owner, 2026-12-07: *"make it not ask about Fitted for BI Active"* — after confirming the Vehicle Tracking BI file is the daily
**"BI Active ddmmyy.xlsx"** export (the same bytes the VAS station loads each morning; 45 columns, VT lines BEAME / MXV /
Matrix Vision, business month to date). Since 30 Nov a BI file whose name lacks "Fitted" was HELD on the VT slot with the
question *"… does not say "Fitted" in its name … Yes, it is the Vehicle Tracking BI Active Fitted export — load it"*. That
question goes.

## What changes

| # | Where | Before | After |
|---|---|---|---|
| 1 | `nicks_code/vt-pages.js` `ingest` | BI file without "Fitted" in its name on the VT BI slot → held, asked, nothing sent until "Yes" | Loads straight away, like a "Fitted" name. No question, no receipt warning. |
| 2 | Same, a drop with no slot inside the Vehicle Tracking station | Held and asked | Loads straight away (the VT station is the uploader's declaration, as the slot is) |
| 3 | Slot help text (VT · BI Active Fitted card) | "The daily BI Active Fitted export" | Names the file as it arrives: "The daily BI Active export (BI Active ddmmyy.xlsx)" |

**Unchanged on purpose** (the 24 Nov incident guard stays): on the **VAS** station a "BI Active" file is still VAS money; a
"Fitted"-named file on the VAS BI slot is still refused; the thin-pull guard (a much smaller file than the last) still asks;
Vehicle Tracking's own duplicate check still skips a file it already has; spec 078 (two-file station) is separate and paused.

## Acceptance criteria

1. "BI Active 061226.xlsx" dropped on VT · BI Active Fitted loads with no question (one VT commit), its receipt carries no "name does not say Fitted" warning.
2. The same with no slot inside the Vehicle Tracking station.
3. "BI Active 061226.xlsx" on the VAS BI slot / in a VAS bulk drop is VAS exactly as before (verify-vt-bi-two-files A + E unchanged).
4. "BI Active Fitted …" on the VAS BI slot is still refused (C).
5. verify-vt-bi-two-files D1/D2/H updated to the new rule; verify-vt-station, -station-fixes, -isolation, -app green.

## Commands

`node nicks_code/diagnostics/verify-vt-bi-two-files.mjs` · `node tools/prepare-site.js` · deploy: `npx wrangler pages deploy site --project-name chatterbox-agentos --branch main` + `verify-cors-headers --live` + `verify-live-save --live` (owner go-ahead).

## Boundaries

- Always: VAS station behaviour and every VAS figure unchanged.
- Ask first: the production deploy.
- Never: rewrite stored VT receipts or cases.

## Data check on 2026-12-07 (the second half of the request — read-only, no change made)

- Receipt 8 "BI Active 061226.xlsx" committed 16:44 SAST (555 cases, extract 6 Dec); the VT figures agents / TLs / CM read were republished 9 s later.
- `verify-vt-tabs --live` 45/45 and `verify-vt-sheets --live` 46/46: every VT page renders and equals the engine over the live book.
- **Sale days are not true sale days:** all 941 business-month sales are dated 6 Dec (529) or 7 Dec (412) — the day each was first
  seen — because no daily file came between 10 Nov and 6 Dec and the Schedulers Data sheet is from 25 Nov. Month totals are right
  (524 fitted · 285 scheduled · 132 missed); the Daily and Weekly views and every "per working day" figure are not, until the
  current master VT report (Schedulers Data) is uploaded — it sets each case's true sale date.
- Live alerts: Schedulers Data 7 working days behind (critical) · December budgets not entered · 140 sales (8%) by 21 sellers not on the Agent List · no BI file for 7 Dec yet.
