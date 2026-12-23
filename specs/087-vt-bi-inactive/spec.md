# Spec 087: Vehicle Tracking takes three files, and BI Inactive brings the cancellations

**Status:** LIVE 2026-12-22 (migration-077 applied; Worker, Pages and Railway from f6e8b6c, engine 48fa484f) · **Module:** Vehicle Tracking only (`nicks_code/vt-engine.js` decides, `vt-pages.js` takes the files)
**Supersedes:** the paused `078-vt-two-file-station` draft (7 Dec), whose one owner answer is kept: "Schedulers Data adds them".

## The request, sharpened

> Audit every Vehicle Tracking upload end to end with real files. The VT Upload Station shows exactly three files: BI Active
> (fitted sales), BI Inactive (cancellations, new) and Schedulers Data (bookings, missed, scheduler, premium, sale date).
> A cancelled contract in BI Inactive marks its sale Cancelled on its own deactivation date, never counts twice, and never
> cancels a sale that is still active. Every file must load whatever its layout or name, say in plain words what it
> changed, and be safe to load twice or late. Measure Supabase first, then fix what is slow, with identical answers.
> No VAS figure may change. Spec, tests first, small commits; ask before the migration and the deploy.

## What the audit found (live book and receipts, 22 Dec, read-only)

| # | Finding | Evidence |
|---|---|---|
| A1 | No sale is Cancelled. Cancellation is only inferred on a day with both a BI file and a Scheduled & Missed file, and there has been no Scheduled & Missed since 7 Dec | 0 of 3,091 cases |
| A2 | The schedulers typed "Cancelled" on 235 sales. The book shows 123 as Scheduled, 103 as Missed, 9 as Fitted | `result_rpt` against `status` |
| A3 | 545 sales in the newest Schedulers Data were counted, then left out: only Scheduled & Missed could add an unfitted sale | receipt 10, `notInBook` |
| A4 | A BI file with no date in its name was filed as 22 Dec, though the 14 Dec file holds more cases | receipts 9 and 11 |
| A5 | 317 sales say Fitted on the sheet but not in the book. BI Active only exports the current sales month and the last November BI loaded is 10 Nov | receipts 2 and 6 |
| A6 | `vt_dialled_leads` takes 27 s on average (47 s worst) and is 39% of all database time | `pg_stat_statements`, 105 calls |
| A7 | `vt-upload-gap` complains for ever about a file the floor no longer sends | live alert |

## What a BI Inactive file is (five real samples)

- The same columns as BI Active, so **headers cannot tell them apart; the Contract Status column does** (every row Inactive).
- Two layouts. The older one has "Marketing Type" and no first "Unit Type", so every later column sits one place along: read **by name**.
- It can hold **no Vehicle Tracking line at all**. That is a normal day with no cancellation, not a bad file.
- 8–30% of its cases (VAS lines, same day) also have another contract still active: "listed" is not "cancelled".
- The newest contract date inside a BI file is its extract day, in every sample.

## Requirements

- **R1 Station.** Three cards: VT · BI Active, VT · BI Inactive, VT · Schedulers Data. A Scheduled & Missed file has no card; one dropped anyway still loads, so nothing old stops working.
- **R2 Which BI file.** Among files on the Vehicle Tracking side, a BI file whose rows are all Inactive is BI Inactive, whichever VT card it was dropped on; the uploader is told. The VAS cards are untouched.
- **R3 Cancelling.** A Vehicle Tracking case with an inactive line and no active line becomes `cancelled` / `deactivated`, dated its deactivation day (never before its last status day, never after the file's day).
  - It stays as it is, and is counted, when BI Active carried it on that day or later.
  - A case not in the book is counted and left alone: this file never adds a sale.
  - It changes nothing but the status: not the fitment date, price, seller or last-seen day.
- **R4 Coming back.** A later BI Active that carries the case makes it Fitted again. A BI Active older than the cancellation, or than the newest BI Inactive, does not. A sale typed or inferred Cancelled that BI Inactive also names is proven, so no later sheet brings it back.
- **R5 Schedulers Data adds the unfitted sales** (owner, 7 Dec). A case not in the book is added with its sale date, seller, appointment and Result, unless the Result is Fitted: that one is counted and left out until BI Active carries it. A sale of a closed business month is added only once that month's final BI Active is loaded; without its fitted sales the month's Fitment Rate would fall for want of a file (rehearsal on the live book: November 63% to 52%). An open case takes Result Scheduled, Missed or Cancelled (`reported`). A Fitted or deactivated case is never moved by the sheet, and a typed "Fitted" is never applied: BI Active decides fitments, and fitments pay commission.
- **R6 Only the newest sheet decides a status.** An older sheet loaded late still dates and names, and moves nothing. Of two sheets saved on the same day, the one loaded last stands, so a correction works. Without the receipts there is no proof, so the merge behaves exactly as before (old uploads replay identically).
- **R7 File day.** Date in the name; else the newest day inside the file when it is in the same business month as the day it was saved; else the saved day; else today. The receipt says which.
- **R8 Health and gaps.** Once a BI Inactive has been loaded, the watched files are BI Active and BI Inactive. Until then the old pair stands.
- **R9 Database (migration-077).** Kind `bi_inactive`; reason `reported`; each reason accepted only from the kind that can prove it; `bi_inactive` never opens the book. `vt_dialled_leads` gives identical answers, reads only the months asked for, cleans each agent code once and remembers a window closed for a week, for a day at a time (a newer one may still be waiting for dialler files). An upload that added sales can still be reverted. The never-used `vt_case_events_on_idx` goes.
- **R10 Isolation.** `vas-state` byte-identical; no customer field leaves the browser.
- **R11 One drop, one pass.** The three files may be dropped together in any order: the station takes BI Active, then Schedulers Data, then BI Inactive (by name, a hint only), so a sale that is new on the sheet and stopped the same day ends Cancelled. It reads the one sheet it recognised with raw values only (BI Active 2.6 s to 1.5 s, the master workbook 1.1 s to 0.3 s, identical rows), reads the Agent List and the book side by side, and publishes once when no drop is waiting, not once per file. A held publish counts as unsaved, and a refused last file never swallows it. `verify-vt-station` S14, S15.
- **R12 A BI Active that carries on is not a thin pull.** The export holds Salesforce's current sales month, and that restarted on 16 Dec 2026 (every daily file since 17 Dec), so 275 cases for 16 to 21 Dec were refused against 986 for 26 Nov on. A count below 90 % of the last file is now judged against the book: accepted when no day is missing between the newest fitment loaded and the file's first day (a Sunday or a public holiday is not missed) and the file carries 90 % of the fitments the book has for its own days. Otherwise it is refused as before, and the missing days are named. The retired Scheduled & Missed runs after BI Inactive in one drop, so nothing is guessed cancelled. `verify-vt-engine` R12, `verify-vt-station` R12.
- **R13 The dialler's code is the Agent List's code.** ViciDial writes some logins zero-padded (CB009 for CB9). The VT score's reader (`vtVasInputs`) looked them up as written, so three agents present all month read as absent, with no talk or QA. It now uses the VAS resolver (`resolveKey`) and the VAS rule for two diallers on one day (the fuller one). Guard: `verify-vt-pages` P17.

- **R14 A sale nobody saw** (owner, 23 Dec: "add the cancelled sales too"; replaces "this file never adds a sale" in R3). A sale made and cancelled between two uploads is in no BI Active file, so its cancellation was lost: both VT contracts on BI Inactive 21 Dec. BI Inactive now adds it as a Cancelled sale of its contract create day, with its seller. It counts as a sale, never as a fitment, and has no value, so it pays nothing. Schedulers Data still gives the true sale date. The proof that it was never live is a loaded BI Active of the cancellation day or later that does not carry it; without one the sale waits, and the next BI Inactive, which is cumulative, adds it. A closed month short of its final BI Active takes none (named on the receipt), nor does a line without a seller. A later BI Active that carries it makes it Fitted. No database change: migration-077 already takes it, and an upload can still be undone. `verify-vt-bi-inactive` R14.

## Commands

`node nicks_code/diagnostics/verify-vt-bi-inactive.mjs` (this spec) · every `verify-vt-*.mjs` (`verify-vt-build` alone: it writes `site/`) · `node tools/check.mjs fast` · `node tools/prepare-site.js`

## Boundaries

- **Always:** both copies of the rule book together, with a dated `_changes[]` entry; ES5 in browser files; fictional fixtures.
- **Ask first:** applying migration-077; deploying the Worker, Pages and Railway.
- **Never:** rewrite stored cases, events or receipts; apply a typed "Fitted"; edit an applied migration; commit a real file, name or CB.

## Order of release

Migration-077, then Worker, Pages and Railway. Before the migration a BI Inactive upload is refused by the database and nothing is saved.

## Known limits

- BI Inactive carries the current sales month only. A sale from an earlier month cancelled later needs that month's Inactive export.
- A unit fitted and later cancelled still counts as a fitment done on its day (rule `fitDoneKeepsInstall`, unchanged).
- A5 is fixed by an upload, not code: the full November BI Active export.
