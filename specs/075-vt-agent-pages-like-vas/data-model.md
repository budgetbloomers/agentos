# Data model: Vehicle Tracking agent pages, like VAS

Everything below travels on the VT digest (built by `VTEngine.digest`, published by `tools/digest-republish.mjs`)
or is attached by the Worker to the agent's answer. No table, no migration. Fictional values only.

## `period.stale` (engine, digest top level)

| Field | Type | Meaning |
|---|---|---|
| `period.stale` | boolean | true when the newest VT upload is dated before `period.from` |
| `period.newestOn` | `YYYY-MM-DD` | date of the newest upload the figures come from (= `asOf` today) |

Rule: when `stale`, no month-to-date window is shown; every month-to-date figure is null (never 0).

## `today` v2 (engine, per agent row)

```text
today = {
  window:  { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD' } | null,   // business month so far; null when stale; from ≤ to always
  tiles:   [ Tile × 6 ],                                       // order: targetAch, fitted, fitRate, avgPremium, qa, attendance
  number:  { target, perDayTarget, sales, daysDone, daysTotal, daysLeft, need, perDay, reached },   // as 2026-12-02
  track:   { sales, target, pct, status: 'pass'|'watch'|'focus'|'none'|'notStarted' },
  last, streak, best, register                                  // as 2026-12-02
}
Tile = {
  k, value, target,            // month to date; value null = no data
  unit: 'pct'|'count'|'rand',
  status: 'pass'|'watch'|'focus'|'none'|'shown',   // 'shown' = figure without a target (e.g. Digital average premium)
  why,                         // reason when status 'none' (words, correct ordinals)
  below, of, tlHelp, topic, action                 // drill-down, as 2026-12-02
}
```

Validation: `status 'none'` ⇒ `value === null`; `status 'shown'` ⇒ `value !== null && target === null`;
`track.status 'notStarted'` when a target exists and `daysDone === 0`; `track.sales / track.target === track.pct`.

## `vtTop` (Worker, on the agent's answer — never the VAS `top` key)

```text
vtTop = { floor: [ { pos, name, sub, fitments, sales, me } × ≤10 ], myPos, n, plan, basis }
```

Scope: VT agents with the same `commPlan` as the signed-in agent, `fitments > 0`. Omitted when the agent has no plan
or no one on the sheet has fitments.

## Calculator view state (page only, never saved)

| Field | Default | Note |
|---|---|---|
| `VT.optIn` | null | entered %, null = modifier left out |
| `VT.referral` | null | entered %, Referrals and Digital sheets only |
| `VT.extra` | 1 | the what-if pill selected (+1 / +2 / +3), as VAS `EXTRA` |
