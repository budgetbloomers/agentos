---
type: "query"
date: "2026-12-07T19:54:42.661707+00:00"
question: "where are health alerts raised and how does the red banner show them"
contributor: "graphify"
outcome: "useful"
source_nodes: ["evaluateFreshness", "__healthPoll"]
---

# Q: where are health alerts raised and how does the red banner show them

## Answer

Raised in worker/src/health.mjs (evaluateFreshness + checks L150-565) and worker/src/vt-health.mjs (L160-250); stored kv:health-alerts; served only to HEALTH_RECIPIENTS (worker/src/index.mjs L310, gate L2004). Painted by __healthPoll in nicks_code/index.html ~L1986: one bottom banner on every page, first alert text + '(+N more)', red only if a critical. Catalogue: specs/078-health-alerts-breakdown/alert-catalogue.md. Worker auth accepts cookie cbx_session or Bearer (auth.mjs session() L348); X-Cbx-Client: v5 header required else 426.

## Outcome

- Signal: useful

## Source Nodes

- evaluateFreshness
- __healthPoll