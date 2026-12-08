---
type: "query"
date: "2026-12-08T07:18:59.702217+00:00"
question: "Spec 080 change: VT agents' team/floor position, Where you stand, and the Projected Commission calculator on the workbook's SPD chain — what changed and what guards it?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["positionsFor", "trendFor", "sheetAverages", "vtComm", "vtStandHTML", "posBoxes", "frame"]
---

# Q: Spec 080 change: VT agents' team/floor position, Where you stand, and the Projected Commission calculator on the workbook's SPD chain — what changed and what guards it?

## Answer

Engine nicks_code/vt-engine.js: positionsFor (rank by mtd.fitDone, sellers = vtCommPlan != null, competition ties, positionWhy scheduling|empty), trendFor (newest week with wd>0 vs previous, per wd, band VT_RULES.position.trendBand 0.07), sheetAverages (per commPlan {n, fitDone}); digest() sets row.position/positionWhy and top-level sheetAvg. VT_COMM_RULES rows carry spd (workbook col A) + projection:'workbook-spd'; tools/gen-comm-model.mjs vtLines emits spd. Worker worker/src/vt.mjs frame() allow-list now carries sheetAvg (left out = never reaches the page). Page agent/vt-view.js: posBoxes in vtHead (Today + Projected Commission), scheduler line, vtStandHTML on Today; vtComm projects commCalc(plan, min(cd,dd), dd, spd*fitRate*cdEff) over the SHEET's DD (VT_COMM_RULES.dd=20), rungs looked up EPS=1e-9 early because 1.5*0.7*20=20.999..., gaps reported against true rungs, neededSalesPerDay = gap/rem/fitRate; ladder columns SPD/FPD/Fitments/Commission/After modifiers/Gap (fitments)/Gap (sales a day). Guards: verify-vt-position (E engine, C maths through real commCalc, P browser), verify-vt-portal B3b + frame checks, verify-comm-model §8 spd + §9 (needs the workbook).

## Outcome

- Signal: useful

## Source Nodes

- positionsFor
- trendFor
- sheetAverages
- vtComm
- vtStandHTML
- posBoxes
- frame