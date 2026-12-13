# Spec 084 — Coaching Hub: every past form visible, three forms to create

Status: DRAFT, awaiting sign-off · Owner request 2026-12-13 · Repo that changes: `budgetbloomers/coaching-hub` (main = live, auto-deploys on Vercel). AgentOS itself does not change.

## Objective

> "for the coaching hub the user must be able to view the past forms, even if its the old ones, secondly the user must only be able to create a new form for formal, informal, coaching scorecard. for the qa coaches, must have access to the same and their coaching form"

Who it is for:
- **Team leaders** (the Coaching Hub tab in Agent Analytics = Hub *leader mode*).
- **QA coaches**: Tayrene, Beverlene, Beverly (`isQaCoach` in `src/data/access.ts`). This covers their AgentOS tab (manager mode) and their own Hub sign-in.
- Campaign managers Dalwin, Ryan and Preshen, and the plain Hub address, are **unchanged**. The only exception is D2, which applies to everyone.

## Decisions (owner, 2026-12-13)

| # | Question | Decision |
|---|----------|----------|
| D1 | Who is "the user" | Team leaders only. Managers keep every form they have today. |
| D2 | How far back "past forms" goes | Everything stored in the Hub. The `archivedAt` list filter is removed, so every saved record lists and opens, whatever its layout or type. The 111 records deleted in July 2026 (old Formal + Sales Observation, PDF only) are **out of scope**. |
| D3 | Drafts of types that can no longer be created | They can still be finished and submitted. Only "New" goes. |
| D4 | QA coaches and the KPI forms | Kept. QA coaches create Formal, Informal, Coaching Scorecard, the QA Coaching Document, and the VAS / VT / PIP KPI forms. |

## Create policy (the whole rule)

| Sidebar section (route · table) | Team leader (leader mode) | QA coach workspace | Other managers / plain Hub |
|------|---------------------------|--------------------|----------------------------|
| Formal Coaching (`formal-coaching` · `formalCoachingCalls`) | create | create | create |
| Informal Coaching (`informal-coaching` · `informalCoaching`) | create | create | create |
| Coaching Scorecard (`coaching-scorecard` · `qualityCoaching`) | create | create | create |
| Group Coaching (`group-coaching` · `groupCoaching`) | view + finish drafts | view + finish drafts | create |
| Quality Coaching (`quality-coaching` · `qualityAssuranceCoaching`) | view + finish drafts | view + finish drafts | create |
| Lead Management Coaching (`lead-management` · `leadManagementCoaching`) | hidden (unchanged, spec 035) | view + finish drafts | create |
| QA Coaching Document | n/a | create | n/a |
| VAS / VT / PIP KPI | n/a (unchanged) | create (D4) | create where granted today |

"View" means the section stays in the sidebar, its list shows every record (D2), and each record opens read-only and prints. Its "New …" button and `/new` route are gone for that user.

Note the naming trap: the **Coaching Scorecard** is stored in the table called `qualityCoaching`. The **Quality Coaching** section is `qualityAssuranceCoaching`. The restriction applies to `groupCoaching`, `qualityAssuranceCoaching` and `leadManagementCoaching` only.

## Acceptance criteria

1. **Leader mode.** The Group Coaching and Quality Coaching lists have no "New" button. Opening `…/group-coaching/new` or `…/quality-coaching/new` redirects to that section's list with a one-line reason.
2. **Leader mode.** Formal, Informal and Coaching Scorecard work exactly as now: New, save draft, submit lock.
3. **QA coach workspace.** Group, Quality and Lead Management lose New (as in 1). Formal, Informal, Scorecard, the QA Coaching Document and the KPI forms keep New.
4. **Server.** `create` in `groupCoaching`, `qualityAssuranceCoaching` and `leadManagementCoaching` refuses (as a `ConvexError` with a readable message) in either case:
   - the caller passes `leaderMode`;
   - the target `teamLeaderId` is a QA coach workspace.

   `update` and `submit` of an existing draft are not refused (D3).
5. **Every saved record.** Every record in `formalCoachingCalls` and `informalCoaching`, archived or not, appears in its list and opens. Records captured before 19 Nov show "—" for the sign dates, as they do today. This is the only place an archive filter exists.
6. **Dashboard and sidebar.** Counts include the previously archived records. The sidebar "New coaching" button and any dashboard quick-create links only point at forms that user may create.
7. **Nobody else changes.** Dalwin, Ryan and Preshen (manager mode) and the plain address see the same New buttons as before.
8. **AgentOS.** The coaching snapshot, signatures and drafts are unchanged, because `convex/coaching.ts` never read `archivedAt`. `verify-tl-hub` still passes.

## Commands

- Hub tests: `npm test` (node --test `tests/**/*.test.mjs`); build `npm run build`.
- Convex functions: `npx convex deploy` (key in git-ignored `agentos/coaching-hub.env`, working since 4 Dec).
- Frontend: push to `main`. Vercel builds it, and the commit author must be `budgetbloomers`, otherwise Vercel blocks the deploy.
- AgentOS guard after release: `node nicks_code/diagnostics/verify-tl-hub.mjs`, plus a real-browser check as one team leader, one QA coach and Dalwin.

## Project structure (Hub)

- New `src/data/createPolicy.ts`: `mayCreate(section, { leaderMode, qaCoach })` plus the table above. It is the ONLY place the rule lives on the page.
- New `convex/lib/createPolicy.ts`: the server copy for the three restricted tables. Convex cannot import from `src/`, so a test pins the two equal, in the same way the AgentOS drift guards do. The QA coach name list moves to a shared module, or is copied with the same drift test.
- Touched:
  - `src/components/SessionList.tsx` (New button);
  - `src/App.tsx` (a `RequireCreate` guard on the `/new` routes);
  - `src/components/Sidebar.tsx` ("New coaching" target);
  - `src/pages/Dashboard.tsx` (counts and quick-create links);
  - the `create` mutations in `convex/groupCoaching.ts`, `convex/qualityAssuranceCoaching.ts` and `convex/leadManagementCoaching.ts`;
  - the `list` queries of `convex/formalCoachingCalls.ts` and `convex/informalCoaching.ts` (drop the archive filter).

## Code style

Follow the Hub's existing patterns: name-matched access in `src/data/access.ts`, a `ConvexError` for refusals (as `assertLeaderMayWrite` in `convex/lib/submitState.ts`), and a dated comment quoting the owner at each rule.

## Testing strategy

- `tests/create-policy.test.mjs`: every cell of the policy table, both directions, and the drift check between the `src` and `convex` copies.
- Extend `tests/submit-state.test.mjs`: a draft of a restricted type stays updatable and submittable in leader mode.
- A list test: a record with `archivedAt` set is returned by `list`.
- After deploy, a real-browser smoke through the AgentOS tab as a team leader, a QA coach and Dalwin.

## Boundaries

- **Always:** the server refuses as well as the UI. Every past record stays readable. No record is deleted or rewritten.
- **Ask first:**
  - pushing to Hub `main` or running `npx convex deploy` (both are production);
  - clearing `archivedAt` in the data rather than in the query;
  - changing Lead Management visibility for team leaders.
- **Never:**
  - change the Agent Analytics coaching feed or the submit lock;
  - deploy the Hub from the stale `repos/coaching-hub-live`;
  - restore the July-deleted documents without their PDFs and a separate decision.

## Open item

**Lead Management for team leaders** stays hidden (Nick's spec 035 decision), so team leaders do NOT see their old Lead Management records. This is the default unless the owner says otherwise.
