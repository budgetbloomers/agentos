---
type: "query"
date: "2026-12-29T14:20:41.553856+00:00"
question: "Why did GET /api/kv return a store with the end missing (spec 094)?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["openStored", "storedText"]
---

# Q: Why did GET /api/kv return a store with the end missing (spec 094)?

## Answer

The hand-over re-queued every chunk in JavaScript and hit the free plan's CPU limit (outcome exceededCpu) after the 200 was sent. worker/src/index.mjs openStored() now reads only the first two bytes and lets the runtime pipe the rest; used by GET /api/kv and storedText(). Guard: verify-kv-large-store section H.

## Outcome

- Signal: useful

## Source Nodes

- openStored
- storedText