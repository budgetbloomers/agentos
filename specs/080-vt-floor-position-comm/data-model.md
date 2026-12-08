# Data model: new published fields (VT digest)

## Agent row (`agents[]`), added

| Field | Type | Meaning |
|-------|------|---------|
| `position` | `{ team: {pos, n}, floor: {pos, n}, basis: 'fitDone' } \| null` | Sellers only. `pos` uses competition ranking (ties share). `n` counts sellers. |
| `positionWhy` | `'scheduling' \| 'nosheet' \| 'empty' \| null` | Why there is no position: Scheduling sub-campaign; a seller with no commission sheet; an empty month. |
| `position.trend` | `{dir, pct} \| null` | This week against last (fitments per working day); null until both weeks exist. |
| `mtd.workedDays`, `mtd.daysOff`, `mtd.commSpd` | numbers (`daysOff` null without a register) | The commission's sales a day over days WORKED (rule `commission.spdDays`). |

Existing fields read, unchanged: `mtd.spd` (scoring only), `mtd.current`, `mtd.workingDays`, `mtd.fitDone`, `tlCode`, `commPlan`, `weeks[]`.

## Digest top level, added

| Field | Type | Meaning |
|-------|------|---------|
| `sheetAvg` | `{ [plan]: { n, fitDone } }` | Mean fitments done of the sellers on each commission sheet. |

## Commission model (`vtComm`), changed

| Field | Change |
|-------|--------|
| `brackets[plan][]` | gains `spd` (the sheet's column A), beside `fitments` and `comm` |
| `projection` | new: `'workbook-spd'`, the rule the page follows (SPD × fitRate × dd) |

## Rules

- **Ties**: equal `fitDone` gives the same `pos`, and the next `pos` skips.
- A seller with 0 fitments is ranked (0 is a real figure with data loaded).
- `n` never counts schedulers.
- An empty or stale month gives no positions (`position: null`, `positionWhy: 'empty'`). The page says why.
