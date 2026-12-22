---
type: "query"
date: "2026-12-22T21:41:12.305203+00:00"
question: "Spec 087 R11: how does the Vehicle Tracking station take three files in one drop and publish once?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["handleFiles", "ingest", "publishHeld"]
---

# Q: Spec 087 R11: how does the Vehicle Tracking station take three files in one drop and publish once?

## Answer

index.html handleFiles orders a VT drop with VTStation.orderFiles (BI Active, Schedulers Data, BI Inactive), passes hold:true to ingest, and its finally calls VTStation.publishHeld when no drop is waiting. vt-pages.js sheetAoa reads only the recognised sheet (raw values); ingest reads the roster and the first book side by side. vt-publish.js keeps unsent work per business month (S.pending, held, failed), so one month's success never clears another's failure; onPageReady is skipped while a publish is on its way. Guards: verify-vt-station S14/S15, verify-vt-digest D9 R11.

## Outcome

- Signal: useful

## Source Nodes

- handleFiles
- ingest
- publishHeld