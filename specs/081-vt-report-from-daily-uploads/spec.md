# Spec 081 — The VT Report builds every month from the daily uploads

**Status:** BUILT 2026-12-08 (not deployed), decisions D1–D2 taken 2026-12-08 · **Date:** 2026-12-08 · **Module:** Vehicle Tracking (CLAUDE.md non-negotiable 16) · **Extends:** spec 072 (VT Report), its 25 Nov amendment, and spec 073 (workbook parity)

## 1. Objective

The owner, 2026-12-08, looking at December's VT Report (Scheduler, Referring agent and Campaign all "—"; agent GWP R 0,00):

> "we are not going to be uploading the december master workbook, I gave you the november one so we can replicate all the formulas, layout, etc, so when we upload the bi and schedulers, we build the december then the next month and so on"

`Master November 2026 - VT Report.xlsx` is the **example of the output**, never a monthly input. From December on, the report must fill every column it can from the two daily files (BI Active, Scheduled & Missed). Where no daily file carries a fact, the report must say so in words, never show a guess.

**Already built (no work here).** The layout and formulas were replicated in specs 072 and 073: 8 tabs, an oracle of 3,508 cells, and the Hrs Ahead (col L) and Channel (col R) formulas. Status, sale day, seller and cancellation already come from the dailies. The gap is four **columns of data**. In the master these were TYPED IN by hand: the Schedulers Data sheet has formulas only in L and R.

## 2. What the daily files can and cannot give (measured 8 Dec)

The November master (3,010 cases) was joined on case number to the 10 Nov dailies: 1,106 cases in BI, 656 in Scheduled & Missed (S&M).

| Master column | Best daily source | Agreement | Verdict |
|---|---|---|---|
| C Agent | `Created By` (BI + S&M) | 1,106/1,106 on first name | **Already derived** (071 A10) |
| H Campaign/Partner (7 values) | BI `Source Partner` / S&M `Opportunity Source Partner` through a lookup table | **1,030/1,106 (93 %)** | **Derivable.** The only clash is "Panimax – New Sales": Predictive 267, Referral Agent 76. |
| E GWP (26 price points) | a price table keyed on BI `Product Bundle` (the case's first VT line, as the parser keeps it) | **1,032/1,104 (93.5 %)** on fitted cases, the best any per-bundle price can do | **Derivable for fitted cases.** It is not the BI Charge Amount (×1.15 matches only 30 %). S&M `Bundle Name` has 5 coarse names, so only 44 %: unfitted cases have no reliable GWP. |
| I Referring Agent (278 rows) | none | 0 | **No daily source.** It exists exactly on the 278 "Referral Agent" sales (278/278), so it also decides the Panimax split. |
| J Scheduler (6 people) | none. When the last editor (`Last Modified By` / `Fitment_Case_Created_By`) is a scheduler, it is the right one 231/359 (64 %), covering 21 % of cases | 64 % precision | **No daily source.** A 1-in-3 wrong scheduler would mis-pay Scheduling commission (spec 080). |

Spec 072's "the bundle does not determine GWP" was right per case ("Beam-e Budget" is both 99 and 199). The **most common price per bundle** is right 93.5 % of the time. That makes it a projection to label as one, never the booked figure.

## 3. Requirements

### R1 — Campaign from the partner (derived)
- Rule-book table `derived.campaignFromLeadSource`: the partner's existing lead source (`leadSources.map`) → master Campaign label, kept in `specs/vt_engine_rules.json` + `VT_RULES` with a dated `_changes[]` entry. `derived.referralCampaign` = "Referral Agent".
- "Panimax – New Sales" (D2): a `Referring Agent` on the row (R3) → **Referral Agent**. Otherwise the seller's VT sub-campaign on the Agent List in force that day (`vt_roster_at`) decides: Referral sub → **Referral Agent**, anything else → **Predictive**.
- An unknown partner is shown as its raw name under "Other", counted on the integrity panel, never dropped.
- `campaignRpt` from a master, if one is ever uploaded, still wins (migration-073 `coalesce`).

### R2 — GWP from a bundle price table (derived, fitted cases)
- Rule-book table `derived.bundleGwp`: BI Product Bundle → GWP (VAT-inclusive rand), the November majority price; the measurement is in `derived._basis`. `derived.gwpFromBundleStatuses` = [fitted].
- **Fitted GWP** uses it for every fitted case with no booked GWP. Total GWP covers unfitted cases only where the bundle is priced, and the page says how many are unpriced.
- Every derived figure is labelled "priced from the bundle list", and the integrity panel shows how many cases used it.
- A bundle missing from the table → GWP "—" and the bundle is named for the owner to price. Never 0, never a guess.

### R3 — Scheduler and Referring Agent from two new export columns (D1)
- The owner will have the Salesforce admin add **`Scheduled By`** and **`Referring Agent`** to the daily Scheduled & Missed export. The S&M parser reads both as OPTIONAL columns, matched by header name like every other column. A file without them still loads exactly as today.
- When present they fill `schedulerName/Cb` and `referringName/Cb` through the same name → CB resolution the Schedulers Data intake uses (Agent List names; an unresolved name is kept as text and flagged, never invented). A blank cell never erases a value an earlier file or a master set (`coalesce`).
- The scheduler's month (spec 080 `sched`) counts from these columns. `sched.loaded` becomes true once any case in the business month carries a scheduler from either source.
- The upload receipt says whether the file carried the two columns, so a missing column is visible on the day.
- Until a file carries them, the Scheduler and Referring agent columns read "not in the daily files". The scheduler pivots, the Scheduler Summary and the Senior Scheduler prizes say the same in one sentence.
- A scheduler's Agent Analytics stays as built in spec 080 (calculator waiting, QA / Talk / Attendance scored).

### R4 — Every month builds itself
- No master upload is required for any month. December, January and later build from the dailies alone through the same engine. The November master stays the oracle (`verify-vt-report-oracle`, `verify-vt-workbook-oracle`).
- The VT · Schedulers Data slot stays as an optional override. If a master is ever uploaded, its typed values win over every derived one.

## 4. Acceptance

1. **Campaign oracle:** built from the 10 Nov dailies with no master, the report's Campaign column equals the master's on at least 93 % of joined cases. Every disagreement is printed under DOCUMENTED DIFFERENCES (the 071 `doc()` mechanism).
2. **GWP oracle:** on the same build, derived GWP equals the master's on at least 93 % of fitted joined cases (measured 93.5 %). Fitted GWP for the cycle view is within the documented difference of R 383,206.
3. **December live:** after republishing, the December VT Report shows a Campaign on every case with a known partner and a Fitted GWP above R 0 for every agent with fitments. The Scheduler and Referring agent columns say "not in the daily files", never a blank "—" with no reason.
4. **New columns:** an S&M fixture with `Scheduled By` / `Referring Agent` fills scheduler and referrer, turns `sched.loaded` on for spec 080, and splits Panimax by the referring agent. The same file without the columns loads unchanged and its receipt says the columns are missing.
5. **Override:** the November master, re-applied in a test, still wins on all four columns (byte-identical November oracle).
6. **Isolation:** `verify-vt-vas-golden` and `verify-vt-isolation` are unchanged. The full `verify-vt-*` list in `specs/071-vehicle-tracking-analytics/deploy-checklist.md` passes.

## 5. How it is built and tested

- **Code:** `nicks_code/vt-engine.js` (derive inside `reportDerived()`, called by `dashFacts()`, the only place report columns are decided) and the two rule-book copies. Optional: page wording in `nicks_code/vt-dashboard.js`. No Worker change and no migration.
- **Style:** engine decides, page paints. Rule values live only in the rule book (`verify-vt-rules` fails on drift or a literal). ES5 in browser files.
- **Tests (TDD, RED first):**
  - New suite `verify-vt-report-dailies` (40 checks): the "dailies only" build with §4.1–4.2, the D1 fixtures, the override and the unpriced bundle.
  - `verify-vt-dashboard` gains the wording for §4.3.
  - `verify-vt-rules` covers the two new tables.
- **Commands:** `node nicks_code/diagnostics/verify-vt-report-oracle.mjs`, then the 071 checklist list. Then `node tools/prepare-site.js`, a Pages deploy, and `node tools/digest-republish.mjs --apply`, each only on the owner's go-ahead.

## 6. Boundaries

- **Always:** a derived value is labelled as derived. Every rule value carries a dated `_changes[]` entry. A master upload overrides.
- **Ask first:** any change to how Scheduling commission is paid. Re-pricing a bundle away from November's majority price.
- **Never:** guess a scheduler or a referring agent from a last-editor field. Use BI Charge Amount as GWP. Show 0 for a figure no file carries.

## 7. Decisions (owner, 2026-12-08)

- **D1 = Q1 (a).** Scheduler and Referring Agent come from two new columns the Salesforce admin adds to the daily Scheduled & Missed export (R3). The owner arranges the export change; until it lands both columns say "not in the daily files".
- **D2 = Q2.** Panimax – New Sales is split by the seller's VT sub-campaign (R1); a referring agent on the row wins.

The questions as asked:


- **Q1. Where does the scheduler (and the referring agent) come from from now on?** No daily file names them. Options:
  - (a) **Recommended:** ask the Salesforce admin to add `Scheduled By` and `Referring Agent` columns to the daily Scheduled & Missed export. The station then reads them exactly, the same as the master's columns J and I.
  - (b) Accept "last edited by a scheduler" as an estimate, about 2 in 3 right, labelled as an estimate and not used for commission.
  - (c) Leave both blank in words until a source exists.
- **Q2. Panimax – New Sales: Predictive or Referral?** Without a referring agent, the only other signal is the seller's VT sub-campaign on the Agent List: a seller on the Referral sub → Referral Agent, otherwise Predictive. Use that rule, or always Predictive?

## 8. Built 2026-12-08 (not deployed)

- **Measured on the dailies-only November build** (`verify-vt-report-dailies`): Campaign agrees on 1,739 of 1,756 joined cases (99.0 %); fitted GWP on 1,032 of 1,104 (93.5 %); 7 fitted cases were unpriced before Bike and Plant were added to the table.
- **Engine:** `parseSm` reads the two optional columns and warns when absent (`out.optional`); `applyObs` fills the scheduler (scheduling sub only) and the referrer, fill-only, so a master value or an earlier file is never overwritten; `merge` counts `schedulersSet` / `referrersSet` / `optionalColumns` and names `unmatchedSchedulers`; `reportDerived(row, status)` decides Campaign and GWP with a basis; `dashFacts` / `dashboard` carry `gwp.basis` and `gwp.unpricedBundles` and new words.
- **Pages:** the S&M receipt says whether the two columns were present; the VT Report's banner, GWP, pivot and summary notes no longer ask for a master workbook.
- **Known limit:** the scheduler is fill-only, so if a case is rebooked by a different scheduler the first one named stays. Change it only if the owner asks.
