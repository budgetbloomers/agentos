---
type: "query"
date: "2026-12-08T06:18:35.522731+00:00"
question: "How does a person accept an intended assertion removal in the floor guard?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["floor-guard", ".floor-accepted"]
---

# Q: How does a person accept an intended assertion removal in the floor guard?

## Answer

tools/floor-guard.mjs 2b: .floor-accepted lists '<path> <sha256-16 of trimmed removed line>  # why'; a match skips assertion-removed, any other removal still blocks; each new entry is itself a new-exception (NEEDS A HUMAN, PROJECT 3). 'node tools/floor-guard.mjs --hash-removed' prints entries for the current diff. Record the decision as an Exceptions row in CONSTRAINTS.md (E4 = spec 079, 2026-12-08).

## Outcome

- Signal: useful

## Source Nodes

- floor-guard
- .floor-accepted