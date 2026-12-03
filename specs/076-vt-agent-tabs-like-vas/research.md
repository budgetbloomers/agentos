# Research: Vehicle Tracking agent tabs, like VAS

All facts read from the code on 2026-12-03.

## R1 — What the VAS agent's tabs are

- **Decision**: Today · Projected Commission · My Progress · Links (`agent/index.html` ~4169: `['month','Today'],['calc','Projected Commission'],['progress','My Progress'],['links','Links']`, passed through `VTView.nav(...,'agent')`).
- **Rationale**: the live code is the authority; there is no Coaching tab — coaching is `pgCoaching()` ("Your support and coaching") on My Progress.
- **Alternatives**: a separate Coaching tab, as the request first named — rejected: it would make VT differ from VAS, the opposite of the request.

## R2 — VAS My Progress card order

- **Decision**: `progressPage(c) = pgHead() + pgRating() + pgMyHelp() + pgNBA() + pgRun() + pgSessions() + pgCoaching()` (`agent/index.html` ~7641). VT equivalent: `pgHead()` + VT rating (`cardHTML(d, me, false)`) + `pgMyHelp()` + VT sessions (the "My month" week and day tables) + `pgCoaching()`.
- **Rationale**: `pgHead`, `pgMyHelp`, `pgCoaching` read only `ME`, `MYHELP` and `D.coaching` — campaign-neutral, so the VT page calls them as they are (no copy, no drift). `pgRating`, `pgNBA`, `pgRun`, `pgSessions` read VAS fields (`ME.days`, NBA row, rating parts) that a VT payload does not carry — their VT counterparts are the VT rating card and the VT tables.
- **Alternatives**: rendering VT data into `pgSessions` — rejected: VT days have different columns (fitted, scheduled, missed); bending VAS functions to VT shapes breaks NN16.

## R3 — Next best action

- **Decision**: none for VT (spec FR-004). The VT rating card already names the driver with the most unclaimed points and offers "Ask <TL> to help with …".
- **Rationale**: VAS NBA is the NBA v3.0 ladder over VAS facts (`loadNba`); no VT ladder exists, and inventing one is engine work outside this request.

## R4 — Why the VT agent has no Links and no coaching today

- **Decision**: attach both in `worker/src/portal.mjs` `overviewRequest()`, right after `vtAgentOverview()` returns a VT body: `links` from `kv:agent-links` (`value.items`), `coaching` from `coachingFor(env, DB, [{code: cb, name}], {withSessions: true, period: body.period})`.
- **Rationale**: VAS `overview()` adds `links` and `coaching` only on its agent branch (portal.mjs ~1027–1029); `vtAgentOverview` returns before that branch. Doing it in portal.mjs (not vt.mjs) avoids the vt.mjs → portal.mjs import cycle the file already warns about, keeps vt.mjs pure, and needs `env` which only portal has. Both reads are already made on every VAS agent overview, so cost is known and within the FREE plan.
- **`digest` option**: omitted (`tlContext(undefined)` falls back to the leader accounts in `__cmCtx`) — the coach-is-your-TL label still works; passing the VT digest is not needed because coaching attribution is by CB.
- **Alternatives**: a new `/api/portal/vt/coaching` route — rejected: two round trips and a second auth path for what the VAS overview already does in one.

## R5 — History months ("(final)")

- **Decision**: `askCycle()` swaps `D` for `/api/portal/vt/overview?cycle=` answers, which carry no links/coaching. The page keeps the live month's `links` and `coaching` on the history `D` (copied from `VT.liveD`). Coaching is a 90-day window, not a month figure, so the live copy is the right one.
- **Alternatives**: adding links/coaching to `vtOverview` too — rejected: more Worker reads for the same data.

## R6 — Help requests

- **Decision**: `pgMyHelp()` moves to My Progress with the rating card; `agentPage()` keeps calling `myHelpLoad()` so it loads whichever tab opens first; `wireMyHelp()` must run after a VT render — check whether `shell()` already calls it; if not, call it from the VT page.
- **Rationale**: the VAS page shows help requests on My Progress only.

## R7 — Stored VIEW 'brief'

- **Decision**: the view guard becomes `['month','calc','progress','links']`; a stale `'brief'` falls to `'month'` (spec US1 scenario 2).

## R9 — Test fixtures (T002)

- `verify-vt-portal.mjs` runs the real Worker in-process (`vt-worker-harness.mjs`); `W.rules[key]` holding a plain object is
  served as `{data: JSON}` (the Hub snapshot's shape), `{__raw: v}` is served as `v` (needed for `kv:agent-links`, read as
  `value.items`). Both fixtures are set in `publish()` so every section sees them; `publish({coaching:false})` removes the
  Hub copy to prove the failure path; `globalThis.__coachCache` is reset there (getCoaching caches per isolate).
- `getCoaching` throws with no `kv:coaching` row → `coachingFor` returns `{error}` → the answer stays 200.

## R8 — Leader overlay

- **Decision**: unchanged — `openAgent()` already shows `todayTopHTML(…, true) + cardHTML(…, true)` (Today block + score, worded about the agent, no Ask button). FR-008 holds with no change; a test pins it.
