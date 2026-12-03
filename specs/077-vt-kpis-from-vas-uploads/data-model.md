# Data model: VT agents' KPIs from the usual VAS uploads

No stored data changes. Three in-memory / payload additions.

| Where | Field | Type | Rule |
|---|---|---|---|
| `vtVasInputs(from,to,codes)` return (PULSE → engine) | `through` | `'YYYY-MM-DD'` \| `null` | newest day in [from, to], ≤ today SAST, on which `S.att`, `S.calls` or `S.evals` has any entry; `null` when none |
| `vasOf(...)` return (engine-internal) | `ta` | `{ n, sales }` | last `windowSessions` worked sessions with `d ≤` VT `asOf`; `n = 0` when none |
| digest `agents[].rating.window` | `vasTo` | `'YYYY-MM-DD'` \| `null` | the VAS end used for QA / Talk / Attendance; equals `window.to` when PULSE sent no `through` |

Unchanged: `period.asOf`, `period.stale`, `newestOn` (all VT-side), every driver's weight / target / points rule, `today` tiles, `vtComm`.

Driver reasons (`parts[].why`) — new text only when `period.stale` and the driver is unmeasured:
- `fitRate`, `targetAch`, `conv`: "waiting for the Vehicle Tracking uploads (newest <d MMM>)".
- `qa`, `talk`, `attendance`: unchanged reasons ("no worked session yet this month" now only when the VAS files truly have none).
