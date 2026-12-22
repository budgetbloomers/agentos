---
type: "query"
date: "2026-12-22T22:33:38.212546+00:00"
question: "Spec 087 R12: when is a short BI Active accepted instead of refused as a thin pull?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["continuesBi", "guardUpload", "ingest"]
---

# Q: Spec 087 R12: when is a short BI Active accepted instead of refused as a thin pull?

## Answer

vt-engine.js continuesBi(book, parsed) is asked by vt-pages.js ingest only after guardUpload refuses a BI file inside a month: accepted when no working day or Saturday is missing between the newest fitment in the book and parsed.from, and the file carries thinBiShare of the book's fitments in its own days. orderFiles puts Scheduled & Missed after BI Inactive. Guards: verify-vt-engine R12, verify-vt-station R12.

## Outcome

- Signal: useful

## Source Nodes

- continuesBi
- guardUpload
- ingest