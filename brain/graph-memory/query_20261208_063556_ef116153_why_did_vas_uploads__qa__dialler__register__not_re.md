---
type: "query"
date: "2026-12-08T06:35:56.812655+00:00"
question: "Why did VAS uploads (QA, dialler, register) not refresh VT agent scores?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["vtVasInputs", "afterCommit", "onPageReady", "digest-republish"]
---

# Q: Why did VAS uploads (QA, dialler, register) not refresh VT agent scores?

## Answer

The VT digest is rebuilt only by (1) VTStation.afterCommit after a VT upload (nicks_code/vt-publish.js afterCommit), (2) onPageReady when a VT RECEIPT is newer than kv:vt-digest (VAS uploads never count), (3) tools/digest-republish.mjs on a tick. The GitHub tick runs '--apply --history' and the VT block was gated '!argMonth && !HISTORY' (L471) so it never built VT; fixed 2026-12-08 to '!argMonth && !--no-vt'. tick-local.mjs runs without --history and always built VT. GitHub Actions has not run since 2026-09-16 (billing), so VT-from-VAS freshness depends on the local tick. Guard: verify-vt-digest D6.

## Outcome

- Signal: useful

## Source Nodes

- vtVasInputs
- afterCommit
- onPageReady
- digest-republish