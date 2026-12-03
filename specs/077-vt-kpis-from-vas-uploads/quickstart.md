# Quickstart: validate spec 077

From `agentos/`. Order matters — "do not break the current system".

## 1. Baseline (before any change)

```sh
node tools/prepare-site.js
node tools/vt-verify.mjs                                   # 17 VT suites incl. verify-vt-isolation
node nicks_code/diagnostics/verify-vt-portal.mjs
node nicks_code/diagnostics/verify-vt-vas-golden.mjs
node nicks_code/diagnostics/verify-agent-analytics.mjs
node nicks_code/diagnostics/verify-comm-model.mjs
```
Record counts in `specs/077-vt-kpis-from-vas-uploads/baseline.txt`.

## 2. After the change (local, fictional data)

Same commands: all green. Only assertions that encoded the old cut-off change, each with a comment naming spec 077.
New checks: VAS sessions after the VT end are scored for QA / Talk / Attendance; TA ignores them; no `through` → identical to before; `window.vasTo` printed on the card.

## 3. Live (only with the owner's go-ahead)

1. `node tools/prepare-site.js` (the tick republishes from LOCAL `site/pulse`).
2. `node tools/digest-republish.mjs` (dry run) → check the VT lines; then `--apply`. Expect `kv:vt-digest` (Dec) and `kv:vt-digest-cycle-2026-11` rebuilt.
3. Count check (scratchpad `vt-parts.mjs`, counts only): Dec QA / Talk / Attendance measured for ≥ 28 rated agents; Fitment / TA / Conversion unmeasured with "waiting for the Vehicle Tracking uploads".
4. Pages: `npx wrangler pages deploy site --project-name chatterbox-agentos --branch main --commit-dirty=true`; smoke `verify-cors-headers --live`, `verify-live-save --live`.
5. Minted-session check of one VT agent's My Progress (scratchpad `live-tabs-check.mjs` + driver figures); VAS digest unchanged (compare `kv:agent-digest` updatedAt/agents before and after — VAS publish is a separate job).
