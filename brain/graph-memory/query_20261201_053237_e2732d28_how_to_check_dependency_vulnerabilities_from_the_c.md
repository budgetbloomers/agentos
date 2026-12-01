---
type: "query"
date: "2026-12-01T05:32:37.193049+00:00"
question: "how to check dependency vulnerabilities from the cloud sandbox"
contributor: "graphify"
outcome: "dead_end"
source_nodes: ["check.mjs"]
---

# Q: how to check dependency vulnerabilities from the cloud sandbox

## Answer

osv-scanner fails: api.osv.dev is blocked by the network policy. npm audit --audit-level=high --package-lock-only in nicks_code/diagnostics works (registry reachable); xlsx is the one high (exception E2).

## Outcome

- Signal: dead_end

## Source Nodes

- check.mjs