# VAS calculator — section inventory (T002)

Read from `agent/index.html` (`comsPage`, build `mx5o4uqy`). The VT calculator (`agent/vt-view.js calcHTML`) must
render the same sections, in this order, with these classes; only the unit changes (fitments where VAS says premium /
GWP / sales-worth). `verify-vt-portal` B3c asserts this table.

| # | VAS function | Outer element / classes | Heading or label | Sentence pattern (VAS) → VT |
|---|---|---|---|---|
| 1 | `comsTop` | `div.coms-top` › `div.coms-av` (initials, hue by code) + `h1` + `div.meta` › `span`× | h1 "Projected Commission Calculator" | meta: name · code · campaign · "<period> — N working days" → name · code · Vehicle Tracking · <sheet> · "<month> — N working days" |
| 2 | `freshNoticeHTML` (new month only) | `div.card` › `h2` + `p.why` | "Projected commission — <month>" | "<month> has just started. No <month> sales are in yet, so this page projects <month> from the start, on <month>'s commission table and its N working days. The figures update as <month>'s uploads land." |
| 3 | `comsExplain` | `div.card` (dashed) › `h2` + `p.why`×2 + `div.tiny2` | "Two different things, both called commission" | premium / GWP / bracket → fitment / fitments / bracket |
| 4 | `comsHero` / `comsHeroInner` | `div.coms-hero#comsHero` › `div.lab` + `div.amt.num` (› `small`) + `div.line` + `div.coms-split` › 2× (`div.k`, `div.v.num`, `div.s`, one with `div.coms-meter › i`) | lab "Bracket you are on pace for" | amt "<R> · bracket N · projected, not earned" or "below the first bracket"; split: "Gap to the next bracket" / "What the next bracket adds" |
| 4b | `freshHeroInner` (new month) | inside `div.coms-hero` › `div.lab` + `div.amt.num › small` + `div.line` + climb + `div.s` | lab "Projected commission — <month>" | amt "<first payout> · your first payout in <month>"; line "It needs <gap> … about N sales, about N a day across the N working days" → fitments |
| 5 | `comsFigures` / `figRowsInner` | `div.card.figures` › `h2` + `p.why` + `div.coms-rows` (› `div` › `span` + `b.num`)× + `div#figRows` › `div.coms-rows` + `div.pace › i` + `div.tiny2` | "Your figures for <period>" | READ-ONLY rows: Plan; Working days worked; Working days in <month>; Premium written → Fitments done; then average a day, projected, remaining days |
| 6 | `whatIfHTML` / `whatIfBody` | `div.card` › `h2` + `div.seg#wpills` › `button.pill[data-n]` (1,2,3; `.on` = selected, default 1) + `div#wout` › `div.coms-rows` + `p.why` + `div.tiny2` | "What if you improve" | rows: premium you would write / more than now by / bracket it reaches → fitments; hidden when no working days remain |
| 7 | `topHTML` | `div.card` › `h2` + `p.why` + `div.scroller › table.tbl` (own row highlighted, "(you)") | "Top performers — <campaign>" | "<campaign>'s top N by premium written — you are #k of n" → by fitments done; columns #, Agent, Campaign, Sales, Premium → #, Agent, Sub-campaign, Fitments, Sales |
| 8 | `comsTableCard` / `toolBody` | `div.card` › `h2` + `p.why` + `div#toolOut › div.scroller › table.tbl` (rows `tr.<status>`, `span.chip2.beat|here|next|togo › i`) + `div.tiny2` | "Bracket gap analysis" | columns: #, Bracket GWP, Bracket commission, GWP gap total, GWP gap a remaining day, Status → fitments; chips Beat / You are here / Next up / To go |

VT additions the VAS page does not have (the commission workbook's own inputs — owner 2026-12-02): opt-in % and,
on the Referrals and Digital sheets, Referral % entries with the modifier table, inside the figures card (5).
