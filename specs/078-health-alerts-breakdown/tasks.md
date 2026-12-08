---
description: "Task list for 078 Health Alerts Breakdown"
---

# Tasks: Health Alerts Breakdown

**Input**: Design documents from `/specs/078-health-alerts-breakdown/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/health-api.md, quickstart.md

**Tests**: REQUIRED — constitution Principle VII (guard written first, red then green). All new checks live in
`nicks_code/diagnostics/verify-health-list.mjs`, sectioned per story so each story's checks can run alone
(`--only us1|us2|us3`).

**Before every task**: `graphify query|explain` first, read only the located lines (Principle VIII). After every
task: one `graphify save-result` change note (files, functions, guard).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Create the guard skeleton `nicks_code/diagnostics/verify-health-list.mjs` (imports `worker/src/health.mjs` pure exports, a PASS/FAIL counter, exit 1 on any FAIL, `--only us1|us2|us3` filter, Playwright Chromium helper for the banner checks with deviceScaleFactor 1)
- [X] T002 Register `verify-health-list.mjs` in `.github/workflows/verify.yml` beside `verify-store-freshness.mjs`

---

## Phase 2: Foundational (blocks US1 and US3)

- [X] T003 Write FAILING checks in `nicks_code/diagnostics/verify-health-list.mjs` §F for a pure `carryFirstSeen(prevAlerts, alerts, nowIso)`: an id present in prev keeps prev `firstSeen`; a new id gets `nowIso`; an id that left and returned gets the new time; a prev alert with no `firstSeen` (pre-078 value) gets `nowIso`
- [X] T004 Write FAILING checks §F for the write decision: `runHealthChecks` with an unchanged alert set must NOT write even though `firstSeen` is present (compare stays `id + since + message`) — use a fake `DB` recording inserts
- [X] T005 Implement `export function carryFirstSeen` in `worker/src/health.mjs` and call it in `runHealthChecks` just before the `changed` comparison (~L699–720), keeping the comparison and the stored envelope `{ alerts, checked_at, cadence }` unchanged; make T003–T004 pass
- [X] T006 Add `export const SNOOZABLE` and `export const NEVER_SNOOZE` (sets, exact ids from research.md R3) and stamp `snoozable: SNOOZABLE.has(id) && !NEVER_SNOOZE.has(id)` on every alert in `runHealthChecks` (`worker/src/health.mjs`); add §F checks: every NEVER_SNOOZE id is false, an unknown id is false, the two sets are disjoint, and every id in either set is one the code can raise (grep of `id: '…'` in health.mjs + vt-health.mjs)

**Checkpoint**: stored alerts carry `firstSeen` + `snoozable`; no extra write on a quiet tick; `verify-store-freshness`, `verify-health-loud`, `verify-vt-health` still PASS.

---

## Phase 3: User Story 1 — See every active alert, not just the first (P1) 🎯 MVP

**Goal**: the banner opens into a list of every alert, critical first, with "active since <SAST> (<duration>)" and the clearing action.
**Independent test**: `node nicks_code/diagnostics/verify-health-list.mjs --only us1` — with a stubbed feed of 1 critical + 2 warnings, both apps list all 3 in Chromium; no feed → no banner.

- [X] T007 [US1] Write FAILING Chromium checks §US1 in `nicks_code/diagnostics/verify-health-list.mjs` against `nicks_code/index.html` with `/api/kv?key=health-alerts` routed to a stub: headline is the first critical; clicking the banner shows every alert (count equals feed length), critical first; each row shows severity, message, "active since" in SAST with a duration ("3 days"), and "since unknown" when `firstSeen` is missing; empty feed → no `#cbxHealth`; feed error → no banner and no popup; page padding still reserves the banner height (25 Nov rule); messages rendered as text (a `<b>` in a message appears literally)
- [X] T008 [US1] Rewrite the banner in `nicks_code/index.html` (`__healthPoll`, ~L1978–2020) between `/* HEALTH-BANNER BEGIN (spec 078) */` and `/* HEALTH-BANNER END */`: keep the poll, endpoint, headers, colour rule and padding; add a click-to-open list panel (scrollable, max 60vh, readable on a 360 px wide phone without horizontal scroll), rows built with `textContent` only; make T007 pass for PULSE
- [X] T009 [US1] Copy the HEALTH-BANNER block byte-identical into `Chatterbox_AgentOS_Analytics.html` replacing its banner (~L6180–6220); extend T007 to run the same checks against the Ops page, and add a drift check: the text between the markers is identical in both files
- [X] T010 [US1] Run `node tools/prepare-site.js` and confirm the generated `site/index.html` and `site/pulse/index.html` contain the block once each (add as a §US1 check)

**Checkpoint**: MVP — every alert readable in one click on any page of both apps.

---

## Phase 4: User Story 2 — A breakdown of each alert currently showing (P1)

**Goal**: a written finding (verdict real / false alarm / by design, cause, owner, next action) for every LIVE alert.
**Independent test**: `findings.md` has one entry per id in the live feed read on the same day, each with all four fields.
**Blocked on**: a working recipient token in the environment's network secrets (401 on 2026-12-07).

- [X] T011 [US2] Read the live feed: `curl -s -H 'X-Cbx-Client: v5' 'https://chatterbox-agentos-api.chatterbox-agentos.workers.dev/api/kv?key=health-alerts'` → save to the scratchpad (never the repo — messages can carry names); stop and ask the user if not 200
- [X] T012 [US2] For each live alert id, trace its condition in `worker/src/health.mjs` / `worker/src/vt-health.mjs` (catalogue rows in `specs/078-health-alerts-breakdown/alert-catalogue.md`) and the data it read (job status, cadence, VT uploads, budgets — via the recipient-readable Worker routes only); classify verdict, cause, owner, next action
- [X] T013 [US2] Write `specs/078-health-alerts-breakdown/findings.md`: one section per alert id with severity, active since, verdict, cause (with `file:line`), owner, next action — code facts and counts only, no agent names, CB numbers or phone numbers (NN10)
- [X] T014 [US2] (one found in code already, fixed and guarded — help-center `since` = now rewrote the list every tick; see findings.md) For every finding with verdict "false alarm": add a FAILING §US2 check in `nicks_code/diagnostics/verify-health-list.mjs` that reproduces the false condition against the pure evaluator, fix the condition in `worker/src/health.mjs` or `worker/src/vt-health.mjs`, make it pass; record the fix in `findings.md` (one task per false alarm when the count is known — append them here)
- [X] T015 [US2] Add the dated outcome line to `brain/log.md` and refresh `brain/hot.md` if the state of play moved

**Checkpoint**: every live alert explained; false alarms fixed behind a guard.

---

## Phase 5: User Story 3 — Red means "act now": snooze routine alerts (P2)

**Goal**: a recipient snoozes a routine alert until 23:59:59 SAST; shared across recipients; outages never.
**Independent test**: `node nicks_code/diagnostics/verify-health-list.mjs --only us3` — route contract against the Worker with a fake `DB`, then both banners in Chromium.

- [X] T016 [P] [US3] Write FAILING §US3 pure checks for `export function snoozeUntil(atMs)` (= 23:59:59 SAST of that SAST day; 23:30 SAST → same day; 00:10 SAST → that day) and `export function mergeSnoozes(alerts, snoozes, nowMs)` (adds `snoozed:{by,until}` only for unexpired entries on `snoozable` alerts; ignores snoozes on NEVER_SNOOZE ids)
- [X] T017 [P] [US3] Write FAILING §US3 route checks per `contracts/health-api.md` for `POST /api/health/snooze` against `worker/src/index.mjs` with a fake `DB` and sessions: 403 non-recipient; 400 missing/invalid id; 409 "cannot be snoozed" for each NEVER_SNOOZE id and an unknown id; 200 returns stored state with `by` from the SESSION (a body `by` is ignored); `{undo:true}` clears; compare-and-set loss → 409 `{error:'changed', snoozes}`; expired entries pruned on write; the GET for a recipient carries `snoozed`, for a non-recipient stays `{alerts:[], recipients_only:true}`
- [X] T018 [US3] Implement `snoozeUntil`, `mergeSnoozes` and `SNOOZES_KEY = 'kv:health-snoozes'` in `worker/src/health.mjs`; make T016 pass
- [X] T019 [US3] Implement `POST /api/health/snooze` in `worker/src/index.mjs` (recipients via `HEALTH_RECIPIENTS`, compare-and-set on the row's `updated_at` as in the existing CAS routes, value `{ data: JSON.stringify({ "<id>": {by, at, until} }) }`) and merge snoozes into the recipients' `GET /api/kv?key=health-alerts` with ONE extra select; make T017 pass
- [X] T020 [US3] Write FAILING Chromium §US3 checks for both apps: banner colour/headline from the first NON-snoozed alert (critical first); all snoozed → amber "N snoozed"; snoozed rows greyed with "snoozed by <who> until <time>"; Snooze/Unsnooze shown only where `snoozable`; a refused snooze shows the Worker's words in the row; the request is POST with only `Content-Type` + `Authorization` + `X-Cbx-Client` (no new header)
- [X] T021 [US3] Implement Snooze/Unsnooze inside the HEALTH-BANNER block in `nicks_code/index.html`, copy it byte-identical to `Chatterbox_AgentOS_Analytics.html`; make T020 and the drift check pass

**Checkpoint**: routine alerts can be quieted for the day; outages always stay red.

---

## Phase 6: Polish & Cross-Cutting

- [X] T022 [P] Update CLAUDE.md non-negotiable 14(c) with one sentence: alerts carry `firstSeen`/`snoozable`, routine ones can be snoozed by recipients until SAST midnight via `kv:health-snoozes`, guarded by `verify-health-list.mjs` — and amend the constitution Principle VI in the same change (Governance rule)
- [X] T023 [P] Add a short "Reading the alert list" section to `specs/078-health-alerts-breakdown/quickstart.md` for the four recipients (open, read "active since", snooze)
- [ ] T024 (2026-12-07: `check.mjs task` run — verify-health-list 73/73; every other failure is the container: no cdnjs, no uploads/, no supabase.env, floor-guard's diff overflows execFileSync's 1 MB buffer; verify-save-acks fails identically without this change) Run `node tools/check.mjs task`, then `npm run check:full` before any deploy; all PASS
- [ ] T025 Deploy is Nick's call: Worker then Pages via `/deploy`; post-deploy smoke `verify-cors-headers --live` + `verify-live-save --live`; then the live steps in `quickstart.md`
- [X] T026 `graphify save-result` change note for the feature and `npm run brain:update`

---

## Dependencies & Execution Order

- Setup (T001–T002) → Foundational (T003–T006) → US1 (T007–T010) and US3 (T016–T021) — both need `firstSeen`/`snoozable`.
- US2 (T011–T015) depends only on a working token; it can run any time, in parallel with US1/US3. T014 may add guard sections, so commit it separately.
- US3's banner work (T020–T021) builds on US1's block (T008–T009).
- Polish after the stories you ship.

## Parallel Opportunities

- T016 and T017 (pure checks vs route checks) together.
- US2 (investigation) alongside any code phase.
- T022 and T023 together.

## Implementation Strategy

1. MVP = Setup + Foundational + US1: the banner lists every alert with "active since". Ship it first — it alone answers "what are all these red alerts".
2. US2 as soon as the token works: the findings, and a guard-backed fix per false alarm.
3. US3 last: snoozing, once the findings show which routine alerts are actually noisy.
