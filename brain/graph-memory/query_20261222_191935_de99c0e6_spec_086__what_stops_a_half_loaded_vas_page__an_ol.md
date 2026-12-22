---
type: "query"
date: "2026-12-22T19:19:35.690071+00:00"
question: "Spec 086: what stops a half-loaded VAS page, an old Agent List or half-loaded figures from replacing good data?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["coversFewerDays", "digestSalesDays", "listCheck", "bulkLoadAll"]
---

# Q: Spec 086: what stops a half-loaded VAS page, an old Agent List or half-loaded figures from replacing good data?

## Answer

nicks_code/index.html: __takeMerged/hydrate/storeLoaded (files wait for the store; newer local data is merged), listCheck/askListDay/LIST_OLD_SIGNS (undated or old Agent List asks), send() posts the live digest first and reports + month copy only when it is not partial_month. Chatterbox_AgentOS_Analytics.html: listReview/listNotReady/confirmLoad, bulkLoadAll sends a list through its own dialog. worker/src/index.mjs POST /api/kv: shrink_blocked under VAS_MIN_KEEP_SHARE (50%), partial_month via rules.mjs digestSalesDays/coversFewerDays (PARTIAL_DAYS 2), held on the pointer. health.mjs alerts vas-save-refused, agent-digest-held. tools/digest-republish.mjs same rule, --allow-fewer-days. tools/restore-state.mjs fresh _rev + claim. Guards: verify-store-overwrite, verify-store-guard, verify-ops-list-day, verify-restore-state, verify-vas-sweep-014 V6.

## Outcome

- Signal: useful

## Source Nodes

- coversFewerDays
- digestSalesDays
- listCheck
- bulkLoadAll