---
type: "query"
date: "2026-12-01T05:32:36.900964+00:00"
question: "where is the Ops composite score computed"
contributor: "graphify"
outcome: "useful"
source_nodes: ["acComposite()", "cfTier()"]
---

# Q: where is the Ops composite score computed

## Answer

acComposite() in Chatterbox_AgentOS_Analytics.html L4513 (graph: .brain-src copy, same line); calls cfTier(); called by agentOpen() and build(). One graphify explain replaced a grep over a 6k-line file.

## Outcome

- Signal: useful

## Source Nodes

- acComposite()
- cfTier()