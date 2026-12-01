---
type: "query"
date: "2026-12-01T05:32:37.090815+00:00"
question: "does graphify index the inline JavaScript of the HTML apps"
contributor: "graphify"
outcome: "corrected"
correction: "index via .brain-src (npm run brain:update), open the .html at the same line"
source_nodes: ["brain-extract.mjs"]
---

# Q: does graphify index the inline JavaScript of the HTML apps

## Answer

Not natively: graphify update reads .js/.mjs/.sql/.md, not <script> in .html. tools/brain-extract.mjs copies inline scripts to .brain-src/<path>.js with other lines blanked, so graph line numbers equal the HTML's.

## Outcome

- Signal: corrected
- Correction: index via .brain-src (npm run brain:update), open the .html at the same line

## Source Nodes

- brain-extract.mjs