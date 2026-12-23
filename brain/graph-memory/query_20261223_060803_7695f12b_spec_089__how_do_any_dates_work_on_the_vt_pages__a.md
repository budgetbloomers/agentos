---
type: "query"
date: "2026-12-23T06:08:03.858137+00:00"
question: "Spec 089: how do any dates work on the VT pages, and where are cancellations counted on their own day?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["rangeOf", "renderRange", "cancelledOn", "model"]
---

# Q: Spec 089: how do any dates work on the VT pages, and where are cancellations counted on their own day?

## Answer

VTEngine.rangeOf (nicks_code/vt-engine.js) turns From/To into dates (empty To = newest upload, max 93 days). model(opts.range) adds range / rangeDays / leadRange windows and canDone via cancelledOn(); without a range the model is unchanged. VTPages.renderRange (nicks_code/vt-pages.js) paints one view for vt_mtd and vt_report; the choice is S.ui.vt.r/rfrom/rto; VTDash.render hands over when VTPages.rangeChoice() is set. Digest and scores untouched. Guards: verify-vt-engine R089, verify-vt-pages P18.

## Outcome

- Signal: useful

## Source Nodes

- rangeOf
- renderRange
- cancelledOn
- model