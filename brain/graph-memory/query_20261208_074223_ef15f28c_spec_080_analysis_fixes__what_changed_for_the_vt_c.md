---
type: "query"
date: "2026-12-08T07:42:23.613952+00:00"
question: "Spec 080 analysis fixes: what changed for the VT commission's sales a day and the no-position reasons?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["trendFor", "positionsFor", "commInputs", "noCommWhy"]
---

# Q: Spec 080 analysis fixes: what changed for the VT commission's sales a day and the no-position reasons?

## Answer

nicks_code/vt-engine.js model(): mtd.daysOff (register working days with act 0 in [max(cycle from, start), asOf]), mtd.workedDays = workingDays - daysOff, mtd.commSpd = current/workedDays, rule VT_RULES.commission.spdDays='worked' (scoring mtd.spd untouched). positionsFor: positionWhy 'scheduling' | 'nosheet' | 'empty'. trendFor returns null until two weeks. agent/vt-view.js: commInputs reads commSpd/workedDays (clamped to workingDays), POS_WHY sentences in vtHead, noCommWhy in calcHTML, vtStandHTML hides a null trend. Guard: verify-vt-position (E worked days through vt-digest-fixture, C page inputs + noCommWhy, P nosheet + FR-007).

## Outcome

- Signal: useful

## Source Nodes

- trendFor
- positionsFor
- commInputs
- noCommWhy