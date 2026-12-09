# Spec 082 — The tick runs the deployed engine, and the referrals guard tells the truth

**Status:** APPROVED 2026-12-09 — D1 = A (deploy routine + guard), D2 = E6 accepted (Aarav)
**Date:** 2026-12-09
**Asked:** "these two points use /addy-spec, spec it out and plan what we going to do for this" — the two open points left by
moving the scheduled tick to Railway (branch `feat/railway-tick`):
1. Railway runs the code last uploaded with `railway up`; nothing updates it when `main` is deployed.
2. `verify-referrals-schedule` has one red check, "the rows keep {id,created,agent,referrer,count}".

Two independent modules. Neither depends on the other; either can ship alone.

| Module | What | Size |
|---|---|---|
| **M1 — Tick ↔ deploy sync** | the tick only publishes with the engine that is deployed; the deploy routine updates Railway | small–medium |
| **M2 — Referrals row guard** | the stale assertion is brought up to the row shape the code has written since 16 Nov | tiny |

---

## M1 — The tick runs the deployed engine

### 1. Objective

Every 15 minutes the tick (Railway, with the laptop as fallback) rebuilds `site/` from the code it carries and republishes
the agent, VT and NBA digests **with that engine**. Agent Analytics paints those digests; VAS paints its own deployed
engine. If the two engines differ, the floor sees two numbers for one thing — non-negotiable 12, "one number, one verdict".

**The real risk is not "Railway is a version behind" — it is that a stale tick OVERWRITES fresh figures.** A deploy
republishes the digests with the new engine; the next tick (≤ 15 min later) republishes them with the old one. The laptop
has had the same hazard all along: it runs whatever its checkout holds (today `feature/vt-dashboard`, not `main`).

**Users:** campaign managers, team leaders and agents reading Agent Analytics (they must see the deployed engine's figures);
Aarav/Nick deploying (one routine, nothing extra to remember); the health-banner recipients (told when the tick is behind).

### 2. Requirements

- **R1 — An engine fingerprint.** `tools/prepare-site.js` writes `site/engine.txt`: a SHA-256 over every file it emits into
  `site/`, with the per-build stamp (`BUILD`, `Date.now().toString(36)`) blanked out, so the SAME source always gives the
  SAME fingerprint and any change to what is served changes it. `build.txt` is unchanged (the stale-tab guard keeps working).
- **R2 — The tick refuses a mismatched engine.** After its `prepare-site` step the tick fetches `/engine.txt` from the live
  Pages site and compares it with its own `site/engine.txt`.
  - Equal → the tick runs as today.
  - Different → it publishes NOTHING (no rake/relay/lake either — the whole tick stops) and stamps a failed step
    `engine-match` in `kv:jobs-status` with both fingerprints and which machine. The existing `verification-failed`
    health alert (critical, recipients only) raises it, and it clears itself on the next matching tick.
  - Live `/engine.txt` unreadable (network, or 404 before the first deploy carrying it) → the tick runs as today and says so
    in its log (no opinion without a reading — the sentinel doctrine of non-negotiable 14). Once a deploy carrying R1 is
    live, a 404 is a failure.
  - Applies to EVERY runner — Railway and the laptop fallback — because both run `tools/tick-local.mjs`.
- **R3 — The deploy routine updates Railway.** The `/deploy` skill (production) gains one step after the Pages deploy and
  the digest republish: `railway up --service tick --ci` from the SAME tree that built `site/`, so Railway's engine is
  byte-for-byte the deployed one even when a deploy ships uncommitted work (`--commit-dirty=true`, which has happened).
- **R4 — A check you can run.** `node tools/engine-match.mjs` prints the live fingerprint, the local one, and the one the
  last tick reported (from `kv:jobs-status`), and exits non-zero on any difference. The deploy skill runs it after
  `railway up` and the first Railway tick.

### 3. Options considered (decision D1)

| | **A — `railway up` in the deploy routine + the guard (recommended)** | **B — Railway follows GitHub `main`** |
|---|---|---|
| How Railway updates | the deploy step uploads the tree that was just deployed | every push to `main` rebuilds Railway |
| Engine = deployed engine? | **yes, by construction** — same tree, dirty or not | **no** — `main` is pushed before it is deployed (today `main` was pushed ~1 h before the deploy), and deploys have shipped uncommitted work |
| Needs | nothing new (the CLI is signed in on this PC) | the Railway GitHub app installed on the `budgetbloomers` org (owner, in a browser) |
| If someone forgets | the guard (R2) stops the tick and raises the alert within 15 min — no wrong figures published | the guard stops the tick after every push-before-deploy |

B stays possible later (for example Railway following a `deployed` branch the routine pushes), but only once every deploy
comes from a clean commit. **Recommendation: A.** The guard (R2) is wanted under either option.

### 4. Commands

```
node tools/prepare-site.js                      # now also writes site/engine.txt
node tools/engine-match.mjs                     # live vs local vs last tick; exit 1 on a difference
railway up --service tick --ci -m "<sha>"       # deploy step (R3), from the deploying tree
node nicks_code/diagnostics/verify-engine-match.mjs
```

### 5. Project structure

| File | Change |
|---|---|
| `tools/engine-match.mjs` | NEW — R4; exports `fingerprintOf(dir, build)` (pure), used by prepare-site and the tick |
| `tools/prepare-site.js` | R1: write `site/engine.txt` after the build-consistency check |
| `tools/tick-local.mjs` | R2: the `engine-match` gate after `prepare-site` in `runSteps` |
| `.claude/skills/deploy/SKILL.md` | R3: the Railway step; R4 in the post-deploy smoke |
| `nicks_code/diagnostics/verify-engine-match.mjs` | NEW — the guard (below) |
| `.github/workflows/verify.yml` | add the new suite |

### 6. Testing

`verify-engine-match.mjs` (no network; a stub fetch):
- the same source built twice gives the same fingerprint; a one-byte change in any emitted file changes it; `build.txt`'s
  stamp never does;
- `runSteps` with a matching fingerprint runs every step; with a different one runs NONE after `prepare-site` and stamps
  `engine-match` failed with both fingerprints; with the live read failing it runs and logs "no reading";
- the deploy skill names the Railway step after the Pages deploy (text check, like the existing skill guards).

Existing `verify-tick-014`, `verify-deps-guard` and `verify-railway-tick` stay green.

### 7. Boundaries

- **Always:** the tick never publishes with an engine that differs from the deployed one; the guard has no opinion without
  a reading; keys stay Railway variables (never in the repo, the image or a message).
- **Ask first:** connecting GitHub to Railway (option B); changing what the `verification-failed` alert covers; deploying.
- **Never:** make the guard "warn and publish anyway"; weaken an existing assertion to fit; let the laptop and Railway both
  be primary.

---

## M2 — The referrals row guard

### 1. Objective

`verify-referrals-schedule.mjs:155` asserts each stored referral row has exactly `{agent, count, created, id, referrer}`.
Since commit `dda2876` (2026-11-16, "match on HighLevel's CB Number, the name wins a clash") `tools/sync-referrals.mjs:131`
also writes `cb` — deliberately: a referral is matched on HighLevel's CB Number and the name wins a clash, guarded by
`verify-referrals-cb.mjs`. The suite has been red for three weeks for a reason that is not a bug, which trains everyone to
ignore it. The file's own header (`sync-referrals.mjs:17`) still documents the old shape.

### 2. Requirements

- **R5** — the assertion expects `{agent, cb, count, created, id, referrer}`: exactly the shape the tool writes, no looser
  (still an exact key list, so an unexpected or missing field still fails).
- **R6** — the header comment at `sync-referrals.mjs:17` names `cb` too.
- **R7** — the replaced `ok(` line is a floor-guard change: it goes through `.floor-accepted` with a CONSTRAINTS.md exception
  row (E6) that a human accepts. It is a correction, not a weakening — the new check is strictly the shape written.

### 3. Testing

`verify-referrals-schedule` 101/101; `verify-referrals-cb` and `verify-referrals-paged` unchanged and green; the floor guard
shows only the E6 entry as `[new-exception]`.

### 4. Boundaries

- **Never** loosen the check to "has at least these keys" — that would stop catching a dropped or renamed field.
- **Ask first:** the E6 exception (it is Aarav's to accept).

---

## Decisions

- **D1** — **A, decided by Aarav 2026-12-09**: `railway up` in the deploy routine + the engine guard.
- **D2** — **E6 accepted by Aarav 2026-12-09** for the one corrected referrals assertion (R7).
