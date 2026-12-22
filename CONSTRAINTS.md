# Constraints

Last reviewed: 2026-12-01 by Aarav (set up with `/constraints`; every answer was the recommended default).

This file is the record of the bar. `tools/check.mjs` and the hooks in `.claude/hooks/` mirror it;
if they drift, this file wins. The business rules themselves stay in CLAUDE.md "Non-negotiables" —
this file says how a change is CHECKED, not what the numbers mean.

**Read this before writing code. Never weaken it — a threshold, a test, a check, an exception — to
make a change pass.** Fix the code, or ask a human for a tracked exception.

## The loop (one prompt → harness → memory → self check → loop → improves itself)

| Step | What it is here | Where |
|------|-----------------|-------|
| One prompt | The person asks once; the harness carries the rest. | — |
| Harness | CLAUDE.md (rules) + this file (the bar) + skills + hooks. | `.claude/` |
| Memory | `brain/` (notes, hot.md, log.md) indexed with the code by graphify. Query the graph before grep or reading big files. | `graphify-out/` (rebuilt), `brain/` (committed) |
| Self check | `node tools/check.mjs task` at the end of every turn that changed files. Secrets on every edit; dashboard invariants on every dashboard edit. | Stop + PostToolUse hooks |
| Loop | A block sends the agent back to fix it, at most 3 times in a row, then hands back to the person with the failures listed. | `.claude/hooks/stop-loop.js` |
| Improves itself | After a clean check the graph is rebuilt and `graphify reflect` turns `brain/graph-memory/` into `brain/LESSONS.md`, which the next session reads at start. Lessons are automatic; **rule changes are only proposed** (a page in `brain/Decisions/`), a human approves them. | `tools/brain-build.mjs` |

## Floor (always enforced, blocks)

Checked by `node tools/floor-guard.mjs` on the diff from the branch point with `main` (added and
removed lines, untracked files). Exit 0 clean, 1 violation, 2 could not run, and a 2 never counts as clean.

- No new suppression comments: `@ts-ignore`, `eslint-disable`, `nosemgrep`, `gitleaks:allow`, `istanbul ignore`, and the rest
- No unimplemented stubs: a "not implemented" throw, an empty `catch {}`, a new `TODO` in code
- No skipped or deleted tests: `.skip`/`.todo` added, a `nicks_code/diagnostics/verify-*.mjs` or `wimpy-service/test/*` deleted, an `ok(`/`check(`/`assert` line removed from a suite that stayed
- No suite dropped from the verify workflow's run list (`.github/workflows/verify.yml`)
- No rule book edited without a date: a `specs/*rules*.json` change must add a dated `_changes[]` line (non-negotiables 12 and 16)
- No secrets in source: gitleaks, values always redacted (`--redact`)
- Dashboard invariants hold after every dashboard edit (`.claude/hooks/dashboard-guard.js`)
- This file does not get weakened to make a change pass: a lowered threshold, a removed rule or a new exception row is reported

A new exception (a row below, a `.gitleaksignore` fingerprint, a `.constraintsignore` path) does not loop
the agent. It goes to a human, because only a human can decide it.

## Enforced with numbers

| Dimension | Rule | Checked by | Runs at | Why this |
|-----------|------|-----------|---------|----------|
| Secrets | 0 findings, values redacted | `gitleaks dir <file> --redact` | every edit (one file), every task end (changed files) | External ruleset; a leaked Supabase service key is a POPIA incident, not a bug |
| Syntax | 0 parse errors in changed `.js/.mjs/.cjs` | `node --check <file>` | task end | The apps run from `file://` with no build step to catch it |
| Dashboard invariants | 0 broken (composite weights sum to 100, `cfTier`/`acNBA`/`normCB`/`maskName` present, `pen3` ≤ 10) | `.claude/hooks/dashboard-guard.js` | every dashboard edit | CLAUDE.md non-negotiables 1–4, 7, 10 |
| Floor | 0 violations | `node tools/floor-guard.mjs` | task end | Catches the cheapest routes to green |
| Related suites | 0 failures in the `verify-*.mjs` suites that name a changed file | `node tools/check.mjs task` | task end, 90 s budget; the rest move to `check:full` | The 179 suites are this project's tests; running only the related ones keeps the loop under 90 s |
| All workflow suites | 0 failures | `node tools/check.mjs full` | before a deploy (CI is manual-only: Actions billing is blocked) | The `/deploy` gate |
| Dependencies | nothing at high or critical in `nicks_code/diagnostics` | `npm audit --audit-level=high --package-lock-only` (via `check:full`) | before a deploy | External database. `osv-scanner` is the preferred tool, but `api.osv.dev` is blocked in the cloud sandbox |

related-suites-block-from: 2026-12-15

Until that date a related-suite failure is a warning (W1). From that date it blocks the loop.

Commands: `npm run check:fast` (seconds: floor, secrets, syntax) · `npm run check:task` (≤ 90 s) ·
`npm run check:full` (minutes) · `npm run check:guard` (floor only, human-readable) · `npm run brain:update`.

## Measured, not yet enforced (ratchets)

| ID | Metric | Today (2026-12-01) | Direction |
|----|--------|-------|-----------|
| R1 | `verify-*.mjs` suites on disk | 179 | must not fall |
| R2 | Suites in the verify workflow run list | 89 | must not fall |
| R3 | Secret findings in the whole tree, outside the tracked fakes | 0 | must not grow |
| R4 | Brain graph size (`graphify update .`) | 12,206 nodes / 19,550 edges | orientation only: a sharp drop means files fell out of the index |

## Exceptions

| ID | Rule | Path | Reason | Owner | Expires |
|----|------|------|--------|-------|---------|
| E1 | Secrets | `nicks_code/diagnostics/verify-usage-029.mjs:434`, `verify-tick-014.mjs:533` (`.gitleaksignore`) | Test fakes: a literal `tok-SECRET-123` and a hand-made JWT whose payload is only `{"role":"service_role"}`, with no project ref. Fix: build both at runtime like the neighbouring `'sb_secret_' + 'Q7'.repeat(16)` | Aarav | 2027-03-01 |
| E2 | Dependencies | `nicks_code/diagnostics` → `xlsx` (high, no fix on npm) | Dev-only test harness dependency; SheetJS stopped publishing to npm. Fix: pin the vendor tarball `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`. npm-audit-exception: xlsx | Aarav | 2027-03-01 |
| E3 | Floor patterns | `tools/floor-guard.mjs`, `.claude/skills/` (`.constraintsignore`) | The guard must spell out the patterns it bans; the vendored skills document them | Aarav | 2027-03-01 |
| E4 | No assertion removed | `.floor-accepted` (7 lines: `verify-vt-engine.mjs:305`, `verify-vt-station.mjs:181,193,198,204,208,214`) | Spec 079 dropped the "does not say Fitted" question on purpose; the old checks were replaced by checks that the question is gone. Accepted by Aarav 2026-12-08. Entries match one exact line each and become no-ops once spec 079 is on main | Aarav | 2027-03-01 |
| E5 | No assertion removed | `.floor-accepted` (21 lines: `verify-comm-model.mjs:366`, `verify-vt-dashboard.mjs:545,546,548`, `verify-vt-digest.mjs:177`, `verify-vt-pages.mjs:266,267`, `verify-vt-portal.mjs` ×12, `verify-vt-report-oracle.mjs:225`, `verify-vt-today.mjs:35`) | Specs 080 (schedulers get the standard score card, Talk time tile and VT_SCHED commission) and 081 (the VT Report builds from the daily uploads, no master workbook) changed the behaviour those lines asserted; each was replaced by a check of the new behaviour, and every suite passes. Accepted by Aarav 2026-12-09 ("approve them and merge it"). Entries match one exact line each and become no-ops once on main | Aarav | 2027-03-01 |
| E6 | No assertion removed | `.floor-accepted` (1 line: `verify-referrals-schedule.mjs:155`) | Spec 082 M2: the stored referral row has carried `cb` since dda2876 (2026-11-16; a referral matches on HighLevel's CB Number, the name winning a clash, guarded by verify-referrals-cb), so the old exact-key check failed on correct output for three weeks. Replaced by the same EXACT key list with `cb` added, so a dropped, renamed or stray field still fails. Accepted by Aarav 2026-12-09 | Aarav | 2027-03-01 |
| E7 | No assertion removed | `.floor-accepted` (5 lines: `verify-vt-rating.mjs:61,62`, `verify-vt-rules.mjs:62,65,71`) | Spec 083 M2: the client's VT scorecard weights (Attendance 20, Target 20, Fitment 15, QA 15, Conversion 15, Talk 15; rule book vt-2.1) apply from cycle-2026-12; closed cycles keep vt-2.0 through `rating.weightsByCycle`. The lines pinned the vt-2.0 weights and version; each was replaced by checks of vt-2.1, of vt-2.0 still scoring cycle-2026-11 (92.4 unchanged), of every weight set totalling 100 and of the dated `_changes` entry, and every suite passes. Accepted by Aarav 2026-12-11 | Aarav | 2027-03-01 |
| E8 | No assertion removed | `.floor-accepted` (3 lines: `verify-vt-app.mjs:236`, `verify-vt-rules.mjs:98`, `verify-vt-station.mjs:300`) | Spec 087: the station's three cards are BI Active, BI Inactive and Schedulers Data, and Schedulers Data now adds the unfitted sales and their status. The lines pinned the old card list (Scheduled & Missed) and "the Result is never applied"; each was replaced by a check of the new cards or of the new rule (a typed Fitted is still never applied, `verify-vt-bi-inactive` S), and every suite passes. Accepted by the owner 2026-12-23 | Owner | 2027-03-01 |
| W1 | Related suites block | all | Warn-only for two weeks while the suite-to-file matching is trusted (`related-suites-block-from` above) | Aarav | 2026-12-15 |
