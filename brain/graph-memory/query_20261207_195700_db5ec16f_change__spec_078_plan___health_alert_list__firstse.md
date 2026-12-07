---
type: "query"
date: "2026-12-07T19:57:00.896801+00:00"
question: "change: spec 078 plan — health alert list, firstSeen, snoozes"
contributor: "graphify"
outcome: "useful"
source_nodes: ["runHealthChecks", "__healthPoll"]
---

# Q: change: spec 078 plan — health alert list, firstSeen, snoozes

## Answer

Plan in specs/078-health-alerts-breakdown/plan.md. Touch points: worker/src/health.mjs runHealthChecks write-back (~L699-720, changed = id+since+message; carry firstSeen without causing writes), index.mjs GET /api/kv health-alerts gate (~L2004, HEALTH_RECIPIENTS L310), banners __healthPoll in nicks_code/index.html ~L1986 and Chatterbox_AgentOS_Analytics.html ~L6188 (Ops not inlined by prepare-site — drift-guarded copy). Guards: new verify-health-list.mjs; existing verify-store-freshness, verify-health-loud, verify-vt-health.

## Outcome

- Signal: useful

## Source Nodes

- runHealthChecks
- __healthPoll