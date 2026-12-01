---
type: "query"
date: "2026-12-01T05:32:36.996982+00:00"
question: "why does every edit to the dashboard get blocked by dashboard-guard"
contributor: "graphify"
outcome: "corrected"
correction: "pen3 is a live rule value (0 since 2026-09-11), not a literal 10"
source_nodes: ["dashboard-guard.js"]
---

# Q: why does every edit to the dashboard get blocked by dashboard-guard

## Answer

The guard looked for the literal pen3 cap 10; non-negotiable 3 set every penalty to 0 on 2026-09-11 ('pen3:0' in nbaThresholds, line 593). Fixed 2026-12-01: pen3 must exist and be <= 10.

## Outcome

- Signal: corrected
- Correction: pen3 is a live rule value (0 since 2026-09-11), not a literal 10

## Source Nodes

- dashboard-guard.js