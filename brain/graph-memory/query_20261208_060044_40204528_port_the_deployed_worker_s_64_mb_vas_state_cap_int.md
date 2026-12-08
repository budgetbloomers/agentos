---
type: "query"
date: "2026-12-08T06:00:44.496210+00:00"
question: "Port the deployed Worker's 64 MB vas-state cap into git (deploy 2026-12-08)"
contributor: "graphify"
outcome: "useful"
source_nodes: ["VAS_STATE_MAX", "KV_INFLATE_MAX"]
---

# Q: Port the deployed Worker's 64 MB vas-state cap into git (deploy 2026-12-08)

## Answer

worker/src/index.mjs: const VAS_STATE_MAX = 64 MB beside KV_INFLATE_MAX (~L88); the vas-state gzip path picks capNow = VAS_STATE_MAX only when the page declares gz+size, else KV_INFLATE_MAX (~L2146). Was live-only (deployed 2026-12-03), absent from every branch; a dry-run bundle diffed against the live bundle now differs only by spec 078. Guard: verify-cors-headers / verify-live-save --live.

## Outcome

- Signal: useful

## Source Nodes

- VAS_STATE_MAX
- KV_INFLATE_MAX