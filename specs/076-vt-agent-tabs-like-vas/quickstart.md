# Quickstart: validate spec 076

From `agentos/`.

## Local (fictional data, nothing leaves the machine)

```sh
node tools/prepare-site.js
node nicks_code/diagnostics/verify-vt-portal.mjs        # new 076 section: tabs, card placement, links, coaching, leader overlay
node nicks_code/diagnostics/verify-vt-vas-golden.mjs    # VAS answer byte-identical
node nicks_code/diagnostics/verify-agent-analytics.mjs  # VAS agent page unchanged
node nicks_code/diagnostics/verify-vt-today.mjs
node nicks_code/diagnostics/verify-vt-rules.mjs         # no rule literal in vt-view.js
node tools/vt-verify.mjs                                # all VT suites
```

Expected: all pass, 0 failures.

## Live (after deploy, with go-ahead)

1. Worker: `cd worker && npx wrangler deploy`; Pages: `npx wrangler pages deploy site --project-name chatterbox-agentos --branch main --commit-dirty=true`.
2. Smoke: `node nicks_code/diagnostics/verify-cors-headers.mjs --live` and `verify-live-save.mjs --live`.
3. Minted-session check (scratchpad script, 5-minute `app_sessions` row deleted in `finally`, CB numbers only): one VT agent and one VAS agent — the two nav lists are equal; Today has no rating card; My Progress has rating, sessions, coaching; Links lists the same items.
4. Coverage: the 35-agent loop (scratchpad `vt-coverage.mjs`) extended to assert `links` and `coaching` on every VT agent's overview.
