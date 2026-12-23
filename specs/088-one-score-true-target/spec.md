# Spec 088: one score on every page, and a true target on the manager's page

Owner request (23 Dec): "go into the agent analytics for VT and VAS and make sure each tab is correct, the score is correct".
Every published score, driver, tile, lead count and month table was recomputed from the raw stores and matched. Two places
painted a different number.

## Requirements

- **R1 The manager's target is the target so far, once.** The digest's `target` is daily target x Employed Shifts, and Employed
  Shifts only counts days that have data, so it is already month to date. `campaign.mjs` `agg()` cut it again by dialling
  days / working days, so mid-month every campaign, team and the brief read too well (80 % shown as 112 % on day 15 of 21).
  `targetMtd` is now the digest's own figure. The team leader's page and the manager's page give one team the same percentage.
- **R2 "Month target" is the whole month's.** `kpis.sales.month`, a team's `targetMonth` and the GWP card's target are the
  target so far scaled up by working days / dialling days, the same scale the projection beside it uses. A GWP target typed
  in Settings is a month figure and is shown as typed.
- **R3 One score.** My Team, Team Results and an agent's drawer and drill-down show the score on the agent's own card: the
  VT rating for a Vehicle Tracking agent, the VAS composite for everyone else. The action ladder keeps its rule, reason and
  action; its own internal composite is no longer painted as the agent's score. With no published rating the page shows a dash,
  except where neither card exists, when the ladder's figure stands as before.
- **R4 A Vehicle Tracking leader's team target.** With no VAS target on the team, the card shows the VT team's sales against its
  VT target for the business month, from the VT digest, instead of "0 of 0".
- **R5 A leaver is not "on no Agent List".** The `vt-unmatched` alert looked back 45 days and compared whole names, so four
  leavers were reported as a name to fix. The ones it cannot place are looked up once more, by first and last name, on every
  accepted VT list, and counted with the leavers. Threshold, severity and who is credited are unchanged.
- **R6 "Where your time buys the most"** reads the same card (weakest driver, value, points). It multiplied a percentage by 100
  twice and printed "QA Score 4112%".

## Tests

`verify-campaign-manager` section B (R1, R2), `verify-agent-analytics` (R3, R6), `verify-vt-portal` B4 (R3, R4), `verify-vt-health` (R5).

## Boundaries

No rule book, engine, stored figure or migration changes. Deploy: Worker and Pages, after the owner's OK.
