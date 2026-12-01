---
type: "query"
date: "2026-12-01T06:06:26.672907+00:00"
question: "how to render and check a Coaching Hub page offline without touching live data"
contributor: "graphify"
outcome: "useful"
source_nodes: ["FormLayout.tsx", "ViewLayout.tsx"]
---

# Q: how to render and check a Coaching Hub page offline without touching live data

## Answer

In /home/user/coaching-hub: VITE_CONVEX_URL=http://127.0.0.1:9 npx vite; set sessionStorage hub_session={leaderId,name} (UI gate only, passwords are server-side); /workspace/<id>/<doc>/new forms render; views and the QA document (RequireQaCoach queries Convex) do not — render FormLayout/ViewLayout in a throwaway harness.html instead. Compare .cb-doc outerHTML with a main worktree on another port for unchanged forms.

## Outcome

- Signal: useful

## Source Nodes

- FormLayout.tsx
- ViewLayout.tsx