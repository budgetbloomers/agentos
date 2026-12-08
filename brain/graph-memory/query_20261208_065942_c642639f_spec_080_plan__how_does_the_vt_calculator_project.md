---
type: "query"
date: "2026-12-08T06:59:42.434856+00:00"
question: "Spec 080 plan: how does the VT calculator project like the commission workbook, and where do VT positions come from?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["commCalc", "vtComm", "digest", "vtTopPerformers"]
---

# Q: Spec 080 plan: how does the VT calculator project like the commission workbook, and where do VT positions come from?

## Answer

Workbook = SPD x sheet fitRate (B3) x DD (B2=20) -> bracket (col D) -> x(1+optIn+referral+floor) (tools/gen-comm-model.mjs readVt). Reuse engine mtd.spd (vt-engine.js L1222 rule spd = current/workingDays); feed commCalc so-far = spd*fitRate*completedDays with totalDays = vtComm.dd (agent/vt-view.js vtComm/commInputs ~L660-750). Positions: VTEngine.digest (vt-engine.js L1702) adds row.position {team,floor} by mtd.fitDone, sellers only (commPlan != null), competition ties, + top-level sheetAvg. Worker vt.mjs vtTopPerformers unchanged. Guards: new verify-vt-position, verify-vt-portal B3b, verify-vt-rules, verify-comm-model 8.

## Outcome

- Signal: useful

## Source Nodes

- commCalc
- vtComm
- digest
- vtTopPerformers