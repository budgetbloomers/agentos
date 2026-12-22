---
type: "query"
date: "2026-12-22T22:55:19.993619+00:00"
question: "Why did some VT agents score near zero although the register marks them Present (spec 087 R13)?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["vtVasInputs", "resolveKey"]
---

# Q: Why did some VT agents score near zero although the register marks them Present (spec 087 R13)?

## Answer

vtVasInputs in nicks_code/index.html looked S.calls up by the raw code, but ViciDial zero-pads some logins; dialledTalkOf now resolves each login through resolveKey and takes the fuller of two diallers. Guard: verify-vt-pages P17.

## Outcome

- Signal: useful

## Source Nodes

- vtVasInputs
- resolveKey