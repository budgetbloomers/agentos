---
type: "query"
date: "2026-12-22T20:39:46.115700+00:00"
question: "Spec 087: how does Vehicle Tracking tell BI Active from BI Inactive, and what may each file change?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["biFileKind", "parseBiInactive", "sheetStatus", "monthTakesSales", "dayFor"]
---

# Q: Spec 087: how does Vehicle Tracking tell BI Active from BI Inactive, and what may each file change?

## Answer

vt-engine.js biFileKind() decides from the Contract Status column (headers are identical); parseBiInactive() reads by name because the export has two layouts; merge() kind bi_inactive only sets status/statusOn/cancelReason; sheetStatus() places unfitted sales from the newest Schedulers Data; monthTakesSales() holds closed months until their final BI Active; dayFor() in vt-pages.js dates undated files. SQL: supabase/migration-077-vt-bi-inactive.sql. Guard: nicks_code/diagnostics/verify-vt-bi-inactive.mjs.

## Outcome

- Signal: useful

## Source Nodes

- biFileKind
- parseBiInactive
- sheetStatus
- monthTakesSales
- dayFor