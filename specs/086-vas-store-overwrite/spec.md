# Spec 086: The VAS store can no longer be overwritten by a half-loaded page, or re-dated by an old Agent List

**Status:** APPROVED 2026-12-22. `recover` R2–R4 done 20:38 SAST (747 files live). R3 and R6–R12 are LIVE since about 22:00 SAST from `feat/086-store-overwrite` (not yet merged to `main`). The Agent List of record (R5) was published on
22 Dec with the one-off limit: 83 agents, logins and campaigns in step with the list.
**Date:** 2026-12-22
**Asked:** two floor complaints relayed by Avesh at 16:14 SAST:
1. "agents saw 8k comm yesterday on Cuddles, today it shows 5k"
2. "a team leader on VAS can view stats for VT agents but not VAS agents"

All times are SAST. No agent is named here (non-negotiable 10).

## What happened

| Time, 22 Dec | Event | Evidence |
|---|---|---|
| 08:41:06 | The uploader signs in to VAS and drops the day's files within the same minute | `auth_log`; file stamps in the 22 Dec snapshot |
| 08:42:06 | The first save replaces the 36.5 MB store with 6.4 MB: 739 files → 9, sales days 143 → 6, call days 115 → 1 | `kv_write_log`; 21 and 22 Dec snapshots |
| 08:52–17:50 | Old files are re-uploaded to rebuild the store, old Agent Lists included | `kv_write_log`, file register |
| 10:09 | An old list removes one team leader's login; 14 failed sign-ins follow, 13:23–13:34 | `agent_sync_logs`, `auth_log` |
| 14:11 | Another old list re-creates that login | `agent_sync_logs` |
| 14:33 | An older list makes that VAS leader a VT leader | `agent_sync_logs` |
| 16:10 | The leader signs in and sees VT agents only | `auth_log` |

### Root cause 1: the store was overwritten

`hydrate()` in `nicks_code/index.html` downloads the store after sign-in. If files are dropped before the download ends, the
page's near-empty copy has the newer `_rev`, so `hydrate()` keeps it and saves it over the store. The save carries the correct
version, so the Worker's compare-and-set accepts it. The Worker's wipe guard only looks at saves under 120 KB.

Reproduced offline in the real page against the real 21 Dec store: early upload → 9 files, 6 sales days, 1 call day, 6.4 MB
saved, the same as the incident. Control (upload after the download) → 748 files saved, nothing lost.

A second path has the same effect: if the downloaded store does not parse, the page marks itself as loaded and may save.
The timing and the matching reproduction point to the first path; the logs cannot fully exclude the second. Both are fixed.

### Root cause 2: an old Agent List was filed as today's

A list with no date in its filename is dated today. The list live as "22 Dec" matches the 16–17 Nov lists on 111 of 115
people (agent, campaign, leader and tenure), and the 18 Dec list on 52.

### What the floor saw

- **Commission.** Replaying the engine over the files loaded at each moment, Cuddle agents on about R7,700 on 21 Dec read
  R0 around 09:00 and about R4,500 around 09:12, then recovered by about 09:41. This fits the complaint. It is a
  reconstruction: screens are not recorded and the message names no agent.
- **Team leader.** The leader's team is whatever the list says, so an old list gave them their old VT team.

### Still wrong now

- 5 Cuddle agents are on Courtesy commission. Together they read about R10,000 too high and will drop when corrected.
- 32 people who are not on the 18 Dec list have active logins again. One current leader has no login.
- Missing history: 88 sales days (27 Jul–25 Oct, and 1 in Nov), 85 call days, 67 Manual Stats days, most closed cases.
- December sales are back to within about 0.5% of yesterday's store for 1–20 Dec.

## Capability map

| Module | Responsibility | Depends on |
|---|---|---|
| `recover` | Put the good data and the right Agent List back | none |
| `safe-save` | A page can never save over data it has not loaded | none |
| `list-date` | An old Agent List cannot become today's list unnoticed | none |
| `hold-partial` | Half-loaded figures are not published to agents | `safe-save` |

Order: `recover` first, then `safe-save` + `list-date`, then `hold-partial`.

## Requirements

### `recover`
- **R1** Uploading stops and every VAS tab is closed before the restore.
- **R2** Restore the 21 Dec 08:10 snapshot. The live store is stashed first, so this is reversible.
- **R3** `tools/restore-state.mjs` stamps a fresh `_rev` and the pointer's `size`. Today it keeps the old `_rev`, and an open
  tab then saves over the restore (reproduced; a fresh stamp prevents it).
- **R4** Re-upload the 22 Dec files, the 18 Dec Manual Stats and the correct Agent List. Changes saved between 08:10 and 14:06
  on 21 Dec are in no snapshot and must be loaded again.
- **R5** Going from 115 to 83 people removes 28%, over the 25% limit in `sync_agent_list()`, which would refuse the whole
  list. Use a one-off, owner-approved higher limit for this list only. The standing limit stays 25%.

### `safe-save`
- **R6** Files dropped before the store has loaded wait, with a visible message, and are read once it has.
- **R7** `hydrate()` never pushes a local copy over the store. A newer local copy is merged with `mergeStates()`, then saved.
- **R8** A store that does not parse is retried. The page is not marked as loaded and cannot save.
- **R9** The Worker refuses a `vas-state` save that is under 50% of the stored `size` unless it is a deliberate clear
  (`force=1`), answers in plain words, and raises a critical health alert.

### `list-date`
- **R10** A list with no date in its filename asks for its date. It is never silently dated today. This holds in both Upload Stations and in
  `tools/publish-agent-list.mjs`.
- **R11** A list that looks older than the live one (tenure going backwards, or leavers returning) stops and shows what would
  change: people added and removed, leaders and campaigns moved. Applying it needs a deliberate confirmation.

### `hold-partial`
- **R12** If a new digest covers two or more fewer sales days of the same month than the live one, the live one stays, agents see "Figures
  as of <time>, update in progress", and a health alert is raised.

## Success criteria

1. After `recover`: at least 739 files and 143 sales days; the VAS leader sees their VAS team; only people on the correct
   list have logins; the 5 agents are on Cuddle commission.
2. The offline reproduction saves the full store plus the new files, never fewer. It fails on today's code first.
3. The same upload through an unparseable store saves nothing until a good read.
4. A 6.4 MB save over a 36.5 MB store is refused, and a deliberate clear still works.
5. Loading a mid-November list in December changes nothing until it is confirmed.
6. Dropping from 14 to 6 sales days does not change what agents see.

## Commands

```
Build:    node tools/prepare-site.js
Test:     node nicks_code/diagnostics/verify-store-overwrite.mjs     (R6-R8, R10-R11 in VAS)
          node nicks_code/diagnostics/verify-store-guard.mjs         (R9, R12)
          node nicks_code/diagnostics/verify-ops-list-day.mjs        (R10-R11 in Ops)
          node nicks_code/diagnostics/verify-restore-state.mjs       (R3)
          node nicks_code/diagnostics/verify-agent-list.mjs
          node nicks_code/diagnostics/verify-save-acks.mjs
Full:     npm run check:full
Restore:  node tools/restore-state.mjs --key vas-state --date 2026-12-21          (plan only)
          node tools/restore-state.mjs --key vas-state --date 2026-12-21 --apply  (after R3, owner approval)
```

## Project structure

- `nicks_code/index.html`: `hydrate()`, the drop handler, `rosterAsOf()`, `INGEST.roster`
- `worker/src/index.mjs`: the `/api/kv` save guard; `worker/src/health.mjs`: the alerts
- `agent/index.html`: the "update in progress" line
- `tools/restore-state.mjs`, `tools/digest-republish.mjs`
- `nicks_code/diagnostics/verify-store-overwrite.mjs`: the new guard

## Code style

Follow the file being edited. Guards say what was refused and why, in words the uploader can act on:

```js
if (newSize < storedSize * VAS_MIN_KEEP_SHARE && !force)
  return json({ error: 'shrink_blocked: this save holds far less than the database. Reload the page and upload again.' }, 409);
```

## Testing strategy

- Tests first. The overwrite is proven in a real Chromium page with a delayed store, all network mocked (non-negotiable 14).
- Fixtures are fictional; no snapshot of real data is committed.
- After a deploy: the live save smoke from the `/deploy` skill, then one real upload checked against the write log.

## Boundaries

- **Always:** stash before a restore; show the plan before `--apply`; update Railway after a deploy (spec 082).
- **Ask first:** the production restore, the one-off deletion limit, any deploy, any migration.
- **Never:** raise the standing 25% limit, weaken an existing guard or test, or change a commission rule to hide a drop.

## Open questions

1. **Which Agent List is correct today?** Answered 22 Dec: the 83-person file uploaded on 18 Dec and again at 08:42 today.
2. **Did any of the five agents really move from Cuddle to Courtesy?** Answered by that list: no.
3. **Is 70% the right limit in R9?** No, it is 50%. Of 1,188 saves since 24 Sep, normal morning saves went
   as low as 65% of the one before; the 22 Dec overwrite kept 17%.
4. **Why two sales days in R12, not one?** A quiet day's only sale can cancel, which is a correct drop of one day. A genuine
   larger drop is published with `tools/digest-republish.mjs --apply --allow-fewer-days`.
