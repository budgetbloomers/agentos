# Spec 084 — tasks

**Status 2026-12-13:** T1–T6 BUILT on Hub branch `feat/084-create-policy`, commit `cd2291b`, NOT pushed or deployed. Hub tests 50/50; build, lint and Convex type check are clean; a local browser check in three modes passed 24/24 (team leader, QA coach Tayrene, Dalwin). Two changes from the plan:
- **One copy of the rule, not two.** The page already imports from `convex/`, so `convex/lib/createPolicy.ts` serves both, and the QA coach list moved there. No drift test is needed.
- **No new `leaderMode` argument on create.** Leader mode is read from `submitted`, which only the leader-mode page sends. The Convex and page deploys can therefore go in either order.

**Release 2026-12-13: COMPLETE.** Page live (Hub main `cd2291b`, bindings `094ff9e`); `npx convex deploy` done. Live checks: browser 24/24, the server refuses a team leader draft and a QA coach start of Group Coaching in words, verify-tl-hub 48/48. T7 count: 0 archived of 465 Formal / 178 Informal, because the 4 Dec un-archive already showed them all, so the list change is preventive.

Work happens in a fresh clone of `budgetbloomers/coaching-hub` on branch `feat/084-create-policy`. Commits are authored as `budgetbloomers`, otherwise Vercel blocks the deploy. Each task ends green on `npm test` and `npm run build`.

## Phase 1: the rule (no visible change)

- **T1 — Policy module + tests (RED → GREEN).** Write `tests/create-policy.test.mjs` first, covering every cell of the spec table:
  - leader mode: only formal, informal and scorecard;
  - QA coach: the same plus the QA doc and the KPI forms;
  - everyone else: unchanged.

  Then add `src/data/createPolicy.ts` with `mayCreate(section, {leaderMode, qaCoach})`.
  *Verify:* the test fails before the module exists and passes after.
- **T2 — Server copy + drift test.**
  - Add `convex/lib/createPolicy.ts` (the restricted sections, the QA coach names, and `assertMayCreate(ctx, teamLeaderId, leaderMode)`).
  - Extend the test so the `src` and `convex` copies must match.

  *Verify:* deliberately editing one copy fails the test.

## Phase 2: the server refuses (deploy-safe on its own)

- **T3 — Guard the three `create` mutations** in `groupCoaching`, `qualityAssuranceCoaching` and `leadManagementCoaching`:
  - accept an optional `leaderMode`;
  - call `assertMayCreate`;
  - leave `update` and `submit` untouched (D3).

  *Verify:*
  - a unit test of `assertMayCreate`;
  - the submit-state test proves a draft is still updatable in leader mode.
- **T4 — Drop the archive filter** from `formalCoachingCalls.list` and `informalCoaching.list`. Add a test that an `archivedAt` record is listed.
  *Verify:* the test passes, and the dashboard counts read the same lists.

## Phase 3: the page follows the rule

- **T5 — New button and route guard.**
  - `SessionList` hides "New …" when `mayCreate` is false.
  - A `RequireCreate` wrapper on every `/new` route redirects to the list with a one-line reason.
  - The three restricted forms pass `leaderMode` on create.
- **T6 — Sidebar + dashboard.** "New coaching" and any dashboard quick-create link offer only creatable forms. Counts include the previously archived records.
  *Verify T5 + T6:* local `npm run dev` checks with `?leader=<TL id>`, `?manager=<Tayrene id>` and `?manager=<Dalwin id>`, each against the spec's acceptance criteria 1–3 and 6–7.

## Phase 4: release (needs the owner's OK; production)

- **T7 — Count before.** Read-only: count the records per table, and how many carry `archivedAt`. This is the expected jump in the lists after T4.
- **T8 — `npx convex deploy`** (server first, because the old page still works against the new server).
- **T9 — Push to `main`.** Vercel builds it. Then list the deployments and confirm the new one is READY with the expected bundle.
- **T10 — Smoke** in a real browser through the AgentOS Coaching Hub tab, as one team leader, one QA coach and Dalwin. Then `node nicks_code/diagnostics/verify-tl-hub.mjs` and `verify-cm-live --live`.
- **T11 — Record it.** Update the memory note `coaching-hub-live-source`, and the brain note via graphify save-result.

## Checkpoints

- After T4: every test is green, and nothing a user sees has changed yet.
- After T6: browser-checked locally in all three modes.
- After T10: live and verified.

## Risks

- **The Scorecard/Quality naming trap:** the Scorecard is stored in `qualityCoaching`. The T1 tests name both the route and the table.
- **The server check trusts `leaderMode`**, which the client declares (the same fence as spec 035). The QA-coach half is decided server-side from the workspace name, so it holds even without the flag.
- **The old page stays cached in an open tab after T8.** A team leader on the cached page can still press New on a restricted form, and now gets the server's readable refusal. That is acceptable.
