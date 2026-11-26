# Plan 074 — VT agent score on the VAS KPIs (GWP out, Fitment in), and VT targets that never go stale

**Owner decisions, 26 Nov 2026:** "remove gwp for the score and replace it with fitment". Questions 4 and 5 unanswered →
defaults: December carries November's budgets forward, labelled, until entered in the app; Conversion = VT sales ÷ unique
leads the agent dialled on ViciDial.

## The VT score (rule book vt-2.0)

| KPI | Weight | Value | Target | Window |
|---|---|---|---|---|
| **Fitment Rate** | **40** (the two GWP KPIs' 25 + 15) | fitted ÷ sales in play | `budget.fitment[sub][tenure]` | month to date (as today) |
| Target Achievement | 20 | sales ÷ (daily target × worked days) × 100 | 100 (VAS `targets.targetAch`) | last 5 worked sessions |
| QA Score | 20 | average QA score, critical fail = 0 | VAS `targets.qa` | last 5 worked sessions |
| Conversion | 10 | sales ÷ unique dialled leads × 100 | **VT conversion target, set in the targets panel** — none on file ⇒ shown, not scored | month to date; shown-not-scored before the VAS `convMinDataDays` (1 since 7 Sep) |
| Talk Time | 5 | talk minutes per worked day | VAS `targets.talk` | last 5 worked sessions |
| Attendance | 5 | actual ÷ employed over scheduled shifts | VAS `targets.attendance` | last 5 scheduled shifts |

One Fitment KPI, not two: Fitment Rate + Total Fitments would double count — the rule Barry set on 24 Nov.
Same floor (50 %), same points curve, same renormalisation over measured KPIs, same R2A deduction, same bands as VAS.

**One scoring function.** `nicks_code/composite-core.js` (new, pure): drivers + measures + targets + rules → parts, score,
band, next band. PULSE's `compositeFor` calls it for its last step (behaviour identical — the VAS card suites prove it);
the VT rating calls it too.

**VT day rows** use PULSE's own helpers on PULSE's own stores, with the dialler rule an unnamed campaign gets:
`attWeight`, `dataOnlyDay`, `excusedShare` on `S.att`; talk from `S.calls`; QA from `S.evals`; sales from the VT book.
Unique dialled leads come from the dialler lake through a new read-only RPC `vt_dialled_leads(from, to)`.

## Live targets (vt-targets-live)

`vt_cycle_targets` (migration-074): one row per cycle, `targets jsonb`, `rev`, `updated_by/at`; RLS on, no anon.
Worker `GET /api/vt/targets` (VT readers) · `POST /api/vt/targets` (Upload Station, compare-and-set on `rev`; POST not PUT — PUT is not in the CORS allow-list and a cached preflight lasts 24 h).
`VTEngine.setCycleTargets(map)`: an entered cycle wins; a cycle with none carries the latest earlier one forward,
labelled (as today). PULSE loads them before modelling; the VT Upload Station gets a "Cycle targets" panel.

## Freshness (vt-freshness)

`verify-vt-agent-card.mjs` (nightly): every VT agent's published card = the engine's recomputation over the live book;
fails if the digest is older than the last VT upload or the current cycle has no targets entered. Worker health: alert
when no VT daily file has landed for 2 working days.

## Order

1. composite-core + PULSE refactor (VAS unchanged, proved) → 2. VT rule book vt-2.0 + rating on the core →
3. VT day rows + leads RPC → 4. digest + Agent Analytics card → 5. targets table / Worker / panel →
6. freshness guard + alert → 7. all suites, deploy (Worker, migration, Pages), live smoke.
