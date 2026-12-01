---
type: "query"
date: "2026-12-01T05:50:07.207456+00:00"
question: "where do the coaching forms that team leaders and campaign managers see live, and where are their colours"
contributor: "graphify"
outcome: "useful"
source_nodes: ["formBlank()", "hubTabUrl()"]
---

# Q: where do the coaching forms that team leaders and campaign managers see live, and where are their colours

## Answer

Not in agentos: Agent Analytics frames the Coaching Hub app (repo budgetbloomers/coaching-hub, ?theme=agentos; hubTabUrl() agent/index.html L5395). Document palette = .cb-doc in coaching-hub src/index.css (commit 75f6d1c, 2026-11-23); header/footer in src/components/FormLayout.tsx + src/views/ViewLayout.tsx. agent/index.html only holds the KPI forms (formBlank L3817).

## Outcome

- Signal: useful

## Source Nodes

- formBlank()
- hubTabUrl()