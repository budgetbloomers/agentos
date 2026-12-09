# Plan 082 — tick ↔ deploy sync (M1) and the referrals row guard (M2)

Spec: [spec.md](spec.md). Branch: `feat/railway-tick` (on top of the Railway move, commits efe323f + 14ed0c3).
Order: M2 first (tiny, independent, turns a red suite green), then M1 in thin slices. Each task ends green before the
next starts. Nothing is pushed, merged or deployed without Aarav's go-ahead.

## M2 — Referrals row guard (needs D2)

| # | Task | Acceptance | Verify |
|---|---|---|---|
| T1 | `verify-referrals-schedule.mjs:155` expects `{agent, cb, count, created, id, referrer}` (exact list); header `sync-referrals.mjs:17` names `cb` | the suite is 101/101; still exact (a stray field in the stub row makes it FAIL — tried once, then reverted) | `node verify-referrals-schedule.mjs`, `verify-referrals-cb`, `verify-referrals-paged` |
| T2 | floor exception E6: `node tools/floor-guard.mjs --hash-removed` → `.floor-accepted` entry + CONSTRAINTS.md row (accepted by Aarav, date, review 2027-03-01) | floor guard: only E6 as `[new-exception]` | `node tools/floor-guard.mjs` |

**Checkpoint A** — commit `fix(referrals): the row guard expects the cb field written since 16 Nov`.

## M1 — The tick runs the deployed engine (needs D1 = A)

| # | Task | Acceptance | Verify |
|---|---|---|---|
| T3 | **Test first:** `verify-engine-match.mjs` — fingerprint determinism, the `runSteps` gate (match / mismatch / no reading), the deploy-skill step | the new suite FAILS (nothing built yet) | run it: red |
| T4 | `tools/engine-match.mjs`: `fingerprintOf(dir, build)` — sorted file list under `site/`, each file's bytes with `build` blanked, SHA-256 over path + content; CLI mode prints live / local / last-tick and exits 1 on a difference | T3's fingerprint checks green; two `prepare-site` runs → same fingerprint, different `build.txt` | `verify-engine-match` §F |
| T5 | `prepare-site.js` writes `site/engine.txt` (after the consistency check, excluded from its own hash) | the file exists after a build; `verify-tick-014` / `verify-railway-tick` still green | build + suites |
| T6 | `tick-local.mjs` `runSteps`: after `prepare-site`, an engine gate → match: continue; mismatch: stamp `engine-match` failed with `live=<8> local=<8> runner=<host>` and stop; no reading: log and continue. The live origin comes from one constant (the Pages URL the smoke tests use), injectable for the test | T3's gate checks green; a stamped mismatch raises `verification-failed` in `health.mjs` (check its step filter covers `engine-match`; if not, extending it is an ask-first change per the spec) | `verify-engine-match` §G, `verify-tick-014`, `verify-health-list` |

**Checkpoint B** — all suites green; commit `feat(tick): never publish with an engine the site is not serving`.

| # | Task | Acceptance | Verify |
|---|---|---|---|
| T7 | `/deploy` skill: after the Pages deploy + digest republish, `railway up --service tick --ci -m <sha>` from the same tree, then `node tools/engine-match.mjs` | the skill names the step in that order (T3's text check green) | `verify-engine-match` §D |
| T8 | CI: add `verify-engine-match` to `.github/workflows/verify.yml` | listed | grep |

**Checkpoint C** — commit; ask Aarav to push/merge `feat/railway-tick` into `main`.

## Rollout (only on go-ahead — it is a deploy)

1. Deploy `main` the usual way (Pages first) — the live site starts serving `/engine.txt`.
2. `railway up --service tick --ci` from the same tree (the new T7 step).
3. `node tools/engine-match.mjs` → live = local; after the next quarter-hour the Railway tick's stamp matches too.
4. Watch one tick in Railway's log: `engine-match` ok, every step after it runs.
5. Expect the LAPTOP's fallback to refuse while its checkout is on `feature/vt-dashboard` — that is the guard working, and
   harmless (it only runs when Railway is silent). Moving that checkout to `main` (after its pre-existing uncommitted files
   are dealt with) makes it a valid fallback again.

## Risks

| Risk | Mitigation |
|---|---|
| A deploy and a tick overlap (Pages live, Railway not yet updated) | the guard stops that tick and raises the alert; it clears on the first tick after `railway up` (≤ 15 min) |
| The fingerprint covers something non-deterministic besides `BUILD` (e.g. a timestamp in a generated file) | T4's "two builds → same fingerprint" check finds it before anything ships |
| The live read fails for a reason other than "not deployed yet" | logged, the tick runs (no opinion without a reading); a persistent 404 after rollout is a failure (R2) |
