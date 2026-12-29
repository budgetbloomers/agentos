---
type: "query"
date: "2026-12-29T13:17:12.052452+00:00"
question: "What changed in tools/lake-load.mjs in spec 092?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["loadAll", "afterLoad"]
---

# Q: What changed in tools/lake-load.mjs in spec 092?

## Answer

A store whose signature equals the one loaded earlier the same SAST day is skipped (readState/saveState/nextState, rules key kv:lake-load-state); new rows are counted by the upsert's returning clause; agent_day is refreshed only when a feeding source gained a row or a refresh is owed (refreshNeeded, refreshDue); lake_duplicates runs once a day (afterLoad). Guard: nicks_code/diagnostics/verify-lake-load-092.mjs

## Outcome

- Signal: useful

## Source Nodes

- loadAll
- afterLoad