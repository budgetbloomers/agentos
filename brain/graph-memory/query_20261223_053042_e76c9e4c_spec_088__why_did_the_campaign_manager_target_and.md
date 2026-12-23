---
type: "query"
date: "2026-12-23T05:30:42.852909+00:00"
question: "Spec 088: why did the campaign manager target and the leader-page scores disagree with the agent card, and what changed?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["agg", "teamScoreOf", "placeNever"]
---

# Q: Spec 088: why did the campaign manager target and the leader-page scores disagree with the agent card, and what changed?

## Answer

The digest target is already month to date, but campaign.mjs agg() prorated it a second time (since 30 Aug, hidden at month end). Now targetMtd = target and targetMonth/gwpTMonth scale UP to the whole month (worker/src/campaign.mjs:502). Leader pages read the ladder score instead of the card: teamScoreOf (agent/index.html:2317) reads the VT card via VTView.scoreFor (agent/vt-view.js:1304), then the VAS card, a dash when the card is unrated, the ladder only with no card. VT unmatched alert: placeNever (worker/src/vt-health.mjs:145) looks sellers up over all accepted VT lists. Guards: verify-campaign-manager, verify-agent-analytics, verify-vt-portal, verify-vt-health. verify-vt-vas-golden G4 (campaign manager only) differs because vt-vas-golden.json was captured with the double proration; re-capture needs the owner's OK.

## Outcome

- Signal: useful

## Source Nodes

- agg
- teamScoreOf
- placeNever