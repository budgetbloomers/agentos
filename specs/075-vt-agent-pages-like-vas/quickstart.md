# Quickstart: proving the VT agent pages match VAS

All runs use the fictional floor (`nicks_code/diagnostics/vt-digest-fixture.mjs`, CB91xx) and never sign in as a
real agent. Run from `agentos/`.

## 1. Engine (pure, seconds)

```bash
node nicks_code/diagnostics/verify-vt-today.mjs      # tiles v2 month to date, stale flag, tracking state, ordinals
node nicks_code/diagnostics/verify-comm-model.mjs    # §9: 38/38 rungs, new-month hero, what-if pills, ladder
node nicks_code/diagnostics/verify-vt-rules.mjs      # rule book ⇔ VT_RULES, no literal in vt-view.js
```

Expected: all green. In particular: a Digital agent with no worked day gets a hero of R2 500 at 85 fitments; a stale
month gives every tile NO DATA and `today.window === null`; `track.sales / track.target === track.pct`.

## 2. Worker

```bash
node nicks_code/diagnostics/verify-vt-worker.mjs     # top: own sheet only, ≤10, by fitments, no team list
```

## 3. The pages in a real browser (side by side with VAS)

```bash
node tools/prepare-site.js
node nicks_code/diagnostics/verify-vt-portal.mjs     # B1b Today v2, B3b calculator, leader overlay, VAS parity
```

Expected: for each VAS calculator section (`coms-top`, hero, figures, what-if, top performers, bracket gap analysis)
the VT page has the same element with the same classes; screenshots in `nicks_code/diagnostics/scratch/vt/`
(`vt-agent-calc.png`, `vt-agent-today.png`, `vt-agent-stale.png`) are looked at, not only asserted.

## 4. VAS untouched

```bash
node nicks_code/diagnostics/verify-vt-vas-golden.mjs
node nicks_code/diagnostics/verify-agent-analytics.mjs
```

## 5. After deploy (Worker, then Pages, then republish)

```bash
node nicks_code/diagnostics/verify-cors-headers.mjs --live
node nicks_code/diagnostics/verify-live-save.mjs --live
node tools/digest-republish.mjs --apply
```

Then read back the live VT digest (counts only, no names): every agent has `today` v2; `period.stale` matches the
newest upload date; agents on a sheet have a `top` block. While no VT upload is inside the business month, expect
`stale: true` and the notice on both pages.
