# Contract: the VT agent payload the pages rely on

Routes (existing, unchanged auth): `GET /api/portal/overview` (a VT agent's own answer, `scorecard:'vt'`),
`GET /api/portal/vt/overview?cycle=` (a closed business month), `GET /api/portal/vt/agent?cb=` (a leader / manager
opening one agent — scoped by the Worker as today).

## Fields the pages may read

| Field | Source | Since | Used by |
|---|---|---|---|
| `period.{key,from,to,asOf}` | engine | 071 | both pages |
| `period.stale`, `period.newestOn` | engine | **075** | stale notice on both pages |
| `workingDays` | engine | 071 | calculator figures, hero |
| `vtComm` | engine (`VT_COMM_RULES`) | 2026-12-01 | calculator |
| `me.commPlan` | engine | 2026-12-01 | calculator, top list |
| `me.mtd.{fitDone,current,value,workingDays}` | engine | 071 | calculator figures |
| `me.today` (v2, see data-model.md) | engine | **075** | Today |
| `me.rating` | engine | 074 | rating card (unchanged) |
| `vtTop` | Worker | **075** | calculator top performers (VAS `top` stays absent on a VT answer) |
| `drivers` | engine | 071 | labels |

## Guarantees

- No key named `comm` on a VT answer (that is the VAS premium-keyed model) — `verify-vt-portal` asserts it.
- A null figure means "no data"; the page never prints it as 0.
- `vtTop` carries names only for the agent's own commission sheet, at most ten, never a team list.
- Nothing in the payload is a threshold the page applies: verdicts arrive as `status`.
