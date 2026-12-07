# Quickstart: validate the health alerts breakdown

## Prerequisites
- `cd nicks_code/diagnostics && npm ci` (Playwright Chromium is preinstalled in the cloud container).

## Offline (no credentials)
1. `node nicks_code/diagnostics/verify-health-list.mjs` — expect all checks PASS:
   firstSeen kept across ticks / reset on return; no write on an unchanged tick; SNOOZABLE vs NEVER_SNOOZE
   (unknown id refused); snooze route: 403 non-recipient, 409 outage id, CAS conflict, expiry at SAST midnight;
   both banners in Chromium list every alert, colour ignores snoozed ones, nothing covered; the two banner
   blocks are byte-identical.
2. `node nicks_code/diagnostics/verify-store-freshness.mjs`, `verify-health-loud.mjs`, `verify-vt-health.mjs` — still PASS.
3. `node tools/check.mjs task` — clean.

## Live (after deploy, as a recipient)
1. `curl -H 'X-Cbx-Client: v5' https://chatterbox-agentos-api.chatterbox-agentos.workers.dev/api/kv?key=health-alerts`
   (token injected by the environment) — every alert carries `firstSeen` and `snoozable`.
2. Open VAS Analytics → click the banner → every alert listed with "active since".
3. Snooze one routine alert → banner recolours on every recipient's next poll (≤ 3 min); try an outage alert → refused in words.
4. Post-deploy smoke: `verify-cors-headers --live`, `verify-live-save --live`.
