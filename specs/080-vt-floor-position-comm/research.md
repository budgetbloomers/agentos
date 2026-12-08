# Research: VT floor position and the workbook calculator

## R1. What the workbook's projection is

- **Decision**: projected fitments = SPD × the sheet's fitment % (B3) × the sheet's DD (B2 = 20). Commission is the sheet's bracket row for that many fitments (column D, a pasted value), then `× (1 + opt-in + referral + premium floor)`.
- **Rationale**: the importer (`tools/gen-comm-model.mjs` `readVt`) and `verify-comm-model` §7–§8 document every cell: `FPD = A × $B$3`, `Fitments = FPD × $B$2`, and the modifiers "based on total comm earnings" summed. The owner: "build it out for them exactly like that" (spec Q9).
- **Alternatives considered**: fitments done paced over the month (today's build; it undercounts because installs lag); done + waiting + future pace (Q4–Q6, superseded).

## R2. Where the agent's SPD comes from

- **Decision**: the engine's `mtd.commSpd` (rule `commission.spdDays = worked`: this business month's new sales ÷ days WORKED — working days less register days with no activity). Superseded the first choice, `mtd.spd`, whose denominator is every working day since the agent's start, leave included (analysis I1, 2026-12-08). Scoring keeps `mtd.spd`.
- **Rationale**: this is one number with one verdict. It is already published, already behind Target Achievement, excludes sales carried over from last month (`current`), and matches the workbook's "sales per day". Live check, 2026-12-08: 4.75 for 38 new sales in 8 days.
- **Alternatives considered**: a second SPD in the page. Rejected: Principle I, and two SPDs on one screen could disagree.

## R3. Feeding the workbook into the existing arithmetic

- **Decision**: keep `commCalc()`, the VAS arithmetic already proven byte-equal. Give it, in its "so far" slot, `spd × fitRate × completedDays` (so its pace equals FPD), with `totalDays = model.dd` (the sheet's 20).
  - Its projection then equals FPD × DD, exactly the workbook.
  - Its gaps are in fitments, and the page also states them in sales a day (÷ fitment %), the workbook's own A column.
  - The +1/+2/+3 what-if is already in sales a day (per-sale = fitment %).
- **Rationale**: one calculator implementation, no second copy of the arithmetic.
- **Alternatives considered**: a new VT-only function. Rejected: it duplicates `commCalc`'s pro-rata and gap rules, which spec 075 kept on purpose.
- **Note**: DD comes from the sheet, not the calendar. When the business month has more or fewer working days than 20, the projection still uses the sheet's DD, as the workbook does. The page names it: "the sheet is built on 20 dialling days".

## R4. Bracket table in the workbook's columns

- **Decision**: the ladder shows SPD | FPD | Fitments | Comm | Comm after modifiers | gap | status.
  - SPD per row = fitments ÷ (fitment % × DD), computed in the engine.
  - To make it exact rather than derived, the model gains each row's `spd` from the sheet's A column. `tools/gen-comm-model.mjs` already reads it (`rows[].spd`); `VT_COMM_RULES.brackets[*][]` gains `spd`; `verify-comm-model` §8 checks it.
- **Rationale**: the agent can hold the page against the sheet, row for row.

## R5. Positions

- **Decision**: in `VTEngine.digest`, among SELLERS only (`commPlan != null`, i.e. not the Scheduling sub-campaign), rank by `mtd.fitDone` descending, with standard competition ties (1, 1, 3).
  - `position.team` = rank among sellers sharing the agent's `tlCode`, and `n` = that team's seller count.
  - `position.floor` = rank among all sellers, and `n` = the seller count.
  - Schedulers get `position: null, positionWhy: 'scheduling'`; a seller with no commission sheet gets `'nosheet'` (analysis U1).
- **Rationale**: Q1 (team), Q2 (fitments done), Q7 (schedulers out). The basis matches `vtTop` and what commission pays on.
- **Alternatives considered**: computing it in the Worker. Rejected: the engine decides, and the Worker stays a server of rows under the FREE-plan CPU limit.

## R6. Where-you-stand comparison

- **Decision**: a top-level `sheetAvg[plan] = { n, fitDone }`, the mean fitments done of sellers on that sheet.
  - The card says "Others on your sheet are averaging N fitments", ahead or behind.
  - It is omitted when n ≤ 1.
- **Trend**: this week's fitments against last week's, from the row's `weeks[]` (already published). It is shown only when both weeks exist: the engine publishes `trend: null` until then (analysis I3), and "from nothing last week" reads as climbing.
- **Badges**: none. There is no VT badge rule, and nothing is invented.
