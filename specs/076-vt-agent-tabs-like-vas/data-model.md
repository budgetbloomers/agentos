# Data model: Vehicle Tracking agent tabs, like VAS

No stored data changes. Two payload additions and one page-state rule.

## VT agent overview (`GET /api/portal/overview`, VT agent, live month)

Existing body (`worker/src/vt.mjs` `agentBody`): `scorecard:'vt'`, `period`, `me`, `vtComm`, `vtTop?`, `cycles`, … — unchanged.

Added (spec 076):

| Field | Type | Source | Rule |
|---|---|---|---|
| `links` | array of `{title, sub, url, shot}` | `rules` row `kv:agent-links` → `value.items` | same as the VAS agent answer; `[]` when unreadable, never an error |
| `coaching` | object (`coachingFor` shape: `{fetchedAt, stale, windowDays, cx, agents:[{code, name, sessions, count, byType, lmCount, last, themes…}] …}`) | `coachingFor(env, DB, [{code, name}], {withSessions:true, period})` | the agent's OWN row only; no `leader` flag (agents read their own sessions); Hub failure travels as `coaching.error`, page still renders |

Not added to `/api/portal/vt/overview?cycle=` (history) — the page carries the live copies across (research R5).

## Agent tab set (page)

| key | label | VT content |
|---|---|---|
| `month` | Today | stale notice · notes · `todayTopHTML` (head, tiles, number, momentum, tracking, commission pointer) |
| `calc` | Projected Commission | unchanged (spec 075) |
| `progress` | My Progress | `pgHead` · VT rating `cardHTML` · `pgMyHelp` · sessions (week table, day table) · `pgCoaching` |
| `links` | Links | `linksPage()` (VAS) |

Validation: any other stored `VIEW` (incl. the retired `brief`) → `month`. Empty month: Today and My Progress show `emptyHTML`; Projected Commission and Links still render.
