---
type: "query"
date: "2026-12-01T06:06:26.786577+00:00"
question: "does the Coaching Hub PDF need to wait for images before html2canvas"
contributor: "graphify"
outcome: "dead_end"
source_nodes: ["pdf.ts"]
---

# Q: does the Coaching Hub PDF need to wait for images before html2canvas

## Answer

No: html2canvas waits for images itself (imageTimeout 15 s). A PDF taken on mount with the logo delayed 3 s still had it.

## Outcome

- Signal: dead_end

## Source Nodes

- pdf.ts