---
type: "query"
date: "2026-12-23T06:18:37.909150+00:00"
question: "Spec 087 R14: how does BI Inactive add a sale that was made and cancelled between two uploads?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["parseBiInactive", "merge", "monthTakesSales"]
---

# Q: Spec 087 R14: how does BI Inactive add a sale that was made and cancelled between two uploads?

## Answer

VTEngine.merge, kind bi_inactive (nicks_code/vt-engine.js): a case not in the book is added as status cancelled / reason deactivated, soldOn = contract create day (basis first_seen), firstSeen = file day so vt_upload_revert can undo it, no fittedOn and no charge. Proof needed: newestReceipt bi_fitted >= cancellation day; also a seller, and monthTakesSales. parseBiInactive reads created by / source partner / product bundle by name (rule book columns.biInactive.optional). No migration: 077 accepts it. Guard: verify-vt-bi-inactive R14.

## Outcome

- Signal: useful

## Source Nodes

- parseBiInactive
- merge
- monthTakesSales