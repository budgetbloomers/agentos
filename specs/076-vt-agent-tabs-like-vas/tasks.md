# Tasks: Vehicle Tracking agent tabs, like VAS

**Input**: Design documents from `specs/076-vt-agent-tabs-like-vas/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/vt-agent-overview.md, contracts/vt-agent-tabs.md, quickstart.md

**Tests**: REQUIRED — the project rules are test-first; every behaviour below is asserted in `nicks_code/diagnostics/verify-vt-portal.mjs` before the code that makes it pass.

**Files that change**: `agent/vt-view.js`, `worker/src/portal.mjs`, `nicks_code/diagnostics/verify-vt-portal.mjs`, `CLAUDE.md`. `agent/index.html` is NOT edited (its VAS functions `pgHead`, `pgMyHelp`, `pgCoaching`, `linksPage`, `myHelpLoad`, `wireMyHelp` are called as they are).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Record the baseline: run `node tools/prepare-site.js`, then `node nicks_code/diagnostics/verify-vt-portal.mjs`, `verify-vt-vas-golden.mjs`, `verify-agent-analytics.mjs`, `verify-vt-today.mjs`, `verify-vt-rules.mjs`, and save the pass/fail counts to `specs/076-vt-agent-tabs-like-vas/baseline.txt` (counts only, no names)
- [X] T002 Read how `nicks_code/diagnostics/verify-vt-portal.mjs` builds the Worker `env` and database stub (top of file, `publish()`, `get()`, `pageAs()`) and how the Coaching Hub copy reaches `coachingFor` (`worker/src/coaching.mjs` `getCoaching`); add section R9 to `specs/076-vt-agent-tabs-like-vas/research.md` naming where a fictional coaching session and a fictional `kv:agent-links` row are seeded

---

## Phase 2: Foundational — the Worker sends links and coaching to a VT agent (blocks US1–US3)

**Purpose**: contract `contracts/vt-agent-overview.md`. Without it My Progress has no coaching card and Links is empty.

- [X] T003 Seed fixtures in `nicks_code/diagnostics/verify-vt-portal.mjs`: one fictional `kv:agent-links` row (`{items:[{title:'Fixture link',sub:'x',url:'https://example.test/',shot:''}]}`) and one fictional Hub coaching session for CB9101 plus one for a different fictional VT agent (CB9102), at the seeding point found in T002
- [X] T004 Write failing assertions in a new block `S8 · a VT agent's overview carries links and coaching (spec 076)` in `nicks_code/diagnostics/verify-vt-portal.mjs`: (a) `GET /api/portal/overview` as `vtAgent` → `links` deep-equals what the VAS agent gets at the same moment; (b) `coaching.agents.length === 1`, `coaching.agents[0].code === 'CB9101'`, CB9101's session present, CB9102's absent; (c) with the Hub stubbed to fail → status 200, `coaching.error` present, `me`/`vtComm` unchanged; (d) `GET /api/portal/vt/overview?cycle=…` has no `links`/`coaching` keys (route unchanged)
- [X] T005 Implement in `worker/src/portal.mjs` `overviewRequest()`: replace `if (vt) return vt;` with code that, when `vt.status === 200 && vt.body && vt.body.scorecard === 'vt'`, reads `kv:agent-links` exactly as `overview()` does (`value.items`, `[]` on any failure) and calls `coachingFor(env, DB, [{ code: vt.body.cb, name: vt.body.name }], { withSessions: true, period: vt.body.period })` (no `leader` flag, no `digest`), returning `{ ...vt, body: { ...vt.body, links, coaching } }`; do NOT touch `worker/src/vt.mjs` (import cycle — research R4)
- [X] T006 Run `verify-vt-portal.mjs` (S8 passes) and `verify-vt-vas-golden.mjs` (VAS answer byte-identical — contract guarantee 4)

**Checkpoint**: the VT agent payload carries `links` and the agent's own `coaching`.

---

## Phase 3: User Story 1 — the same four tabs (P1) 🎯 MVP

**Goal**: a VT agent's nav is Today · Projected Commission · My Progress · Links, like a VAS agent's.

**Independent test**: nav labels for `vtAgent` equal those of a VAS agent; a stored view `brief` opens Today.

- [X] T007 [US1] Rewrite block B3 in `nicks_code/diagnostics/verify-vt-portal.mjs` (`'B3 · the VT agent\'s nav and My month'` → `'B3 · the VT agent\'s nav — the VAS four tabs'`): assert the `.nav-item` texts are exactly `['Today','Projected Commission','My Progress','Links']` and equal a VAS agent page's list (open one with `pageAs`); no `My month`; `page.evaluate(() => { VIEW = 'brief'; render(); })` then `.vt-tiles` shows — must FAIL first
- [X] T008 [US1] In `agent/vt-view.js` `agentNav()` return `[['month','Today',ICON.month],['calc','Projected Commission',ICON.calc],['progress','My Progress',ICON.prog],['links','Links',ICON.links]]` (the VAS labels and icons, `agent/index.html` ~4169); change the guard in `agentPage()` to `['month','calc','progress','links']` so any other stored VIEW, `brief` included, falls to `month`
- [X] T009 [US1] In `agent/vt-view.js` `agentPage()` add `if (VIEW === 'links') body = (typeof linksPage === 'function' ? linksPage() : '')` BEFORE the `d.empty` branch (Links renders on an empty month too), with the subtitle `'The systems you use every day — each opens in a new tab.'` (the VAS line, `agent/index.html` ~6625)
- [X] T010 [US1] Run `verify-vt-portal.mjs` — B3 passes

**Checkpoint**: four tabs; Links works; My Progress tab exists (filled in US2).

---

## Phase 4: User Story 2 — the score on My Progress, not Today (P1)

**Goal**: Today = Today block only; My Progress = head · VT rating · help requests · sessions · coaching (contract `vt-agent-tabs.md`).

**Independent test**: Today has no `[data-vt="card"]` and no "Your help requests"; My Progress has the cards in contract order.

- [X] T011 [US2] In `nicks_code/diagnostics/verify-vt-portal.mjs` B1: before reading `[data-vt="card"]`, click the `My Progress` nav item via `page.evaluate` (as B3b does — `page.click` scrolls) and `settle(page)`; move the help-requests assertion (~line 395) to My Progress; add: on Today `!document.querySelector('[data-vt="card"]')` and no `Your help requests`; on My Progress these appear in order — head card (contains `CB9101` and `Vehicle Tracking`), `Agent rating`, `Your help requests`, `Your session brief — week by week`, `Day by day`, `Your support and coaching`; no `Next best action` — must FAIL first
- [X] T012 [US2] Update the B1 button assertion (~line 394): the three buttons stay `★ How the score works|Open my session brief|Ask … to help with …`; clicking `Open my session brief` keeps `VIEW === 'progress'` and brings `.vt-weeks` into the viewport
- [X] T013 [US2] In `agent/vt-view.js` add `function progressHTML(d, me)` = `notesHTML(d)` + `pgHead()` + `cardHTML(d, me, false)` + `pgMyHelp()` + `'<div class="card" id="vtSessions"><h2>Your session brief — week by week</h2><p class="why">Sales are counted on the day a case first appears in the uploads; statuses are as at the latest upload.</p>' + weekTable(d, me) + '</div><div class="card"><h2>Day by day</h2>' + dayTable(d, me) + '</div>'` + `pgCoaching()`; every VAS function guarded with `typeof … === 'function'`
- [X] T014 [US2] In `agent/vt-view.js` `agentPage()`: Today body becomes `staleNoticeHTML(d) + notesHTML(d) + todayTopHTML(d, me)` (rating card and `pgMyHelp()` removed); add `else if (VIEW === 'progress') body = staleNoticeHTML(d) + progressHTML(d, me)` after the `d.empty` branch (an empty month keeps `emptyHTML(d)` on Today and My Progress); delete the `VIEW === 'brief'` branch; keep the VT month subtitle `sub` on every tab except Links
- [X] T015 [US2] In `agent/vt-view.js` line ~149 change the card button `data-vtview="brief"` to `data-vtview="progress" data-vtscroll="vtSessions"`; in the click handler's `[data-vtview]` branch (~line 396), after `render()`, scroll `document.getElementById(b.getAttribute('data-vtscroll'))` into view when the attribute is set
- [X] T016 [US2] In `agent/vt-view.js` `agentPage()` after `shell(...)`: when `VIEW === 'progress' && !d.__back`, run the VAS lines from `agent/index.html` ~6673 — `if (!MYHELP) myHelpLoad(); else { wireMyHelp(); if (Date.now() - MYHELP_AT > 45000) myHelpLoad(); }` — guarded with `typeof`, because the VT render returns before the VAS wiring; remove the old unconditional `myHelpLoad()` call only if this covers every tab that shows help requests
- [X] T017 [US2] Run `verify-vt-rules.mjs` (no rule literal in `agent/vt-view.js`) and `verify-vt-portal.mjs` — B1, B1b, B3 pass

**Checkpoint**: score and help on My Progress; Today matches VAS Today.

---

## Phase 5: User Story 3 — coaching and Links match VAS (P2)

**Goal**: My Progress shows the agent's own coaching; Links shows the VAS links; both survive a "(final)" month.

**Independent test**: CB9101's fixture theme under "Your support and coaching", none of CB9102's; Links lists "Fixture link".

- [X] T018 [US3] Add block `B3d · My Progress coaching and Links (spec 076)` to `nicks_code/diagnostics/verify-vt-portal.mjs`: `Your support and coaching` reads `1 session in the last 90 days` with CB9101's fixture theme and nothing of CB9102's; Links `.links .lk` count equals the fixture items, first href `https://example.test/`, `target="_blank"`; a fictional VT agent with no session reads `0 sessions in the last 90 days` (VAS wording)
- [X] T019 [US3] In `agent/vt-view.js` `askCycle()`: before `D = r.json`, carry the live copies — `if (live.links && !r.json.links) r.json.links = live.links; if (live.coaching && !r.json.coaching) r.json.coaching = live.coaching;` (research R5); keep the current `VIEW` when it is one of the four tabs instead of forcing `'month'`
- [X] T020 [US3] Extend B3d: open the fixture's earlier business month (as the existing history tests do) and assert the four tabs, the coaching card on My Progress and the Links list are still there
- [X] T021 [US3] Run `verify-vt-portal.mjs` — B3d passes

---

## Phase 6: User Story 4 — the leader's view keeps working (P2)

**Goal**: a team leader / campaign manager opening a VT agent still sees the Today block + score, about the agent, no Ask.

**Independent test**: the `openAgent('CB9101')` overlay contains `.vt-tiles` and `[data-vt="card"]`, no `[data-vthelp]`.

- [X] T022 [US4] In `nicks_code/diagnostics/verify-vt-portal.mjs` B4 (leader) add: the overlay from `[data-vtcb="CB9101"]` contains `.vt-tiles`, `[data-vt="card"]`, "their"/"they" wording, no `[data-vthelp]`, no `Your help requests` — expected to PASS with no code change (research R8); if it fails, fix `openAgent()` in `agent/vt-view.js` only
- [X] T023 [US4] In `nicks_code/diagnostics/verify-vt-portal.mjs` B5 (campaign manager) add the same overlay assertion from the manager's VT tab

---

## Phase 7: Polish & cross-cutting

- [X] T024 Run the `quickstart.md` local set: `verify-vt-portal`, `verify-vt-vas-golden`, `verify-agent-analytics`, `verify-vt-today`, `verify-vt-rules`, `verify-comm-model`, `tools/vt-verify.mjs`; compare with `specs/076-vt-agent-tabs-like-vas/baseline.txt` — no new failures, VAS suites identical
- [X] T025 [P] Update `CLAUDE.md` non-negotiable 16 after the spec 075 sentences: "**The VT agent's TABS are the VAS tabs (Spec Kit 076, 2026-12-03 — owner: "VT agent analytics tabs must be the same as vas agent analytics tabs"):** Today · Projected Commission · My Progress · Links; the score and help requests are on My Progress with the week/day tables and the agent's own coaching; the Worker adds `links` + `coaching` to the VT agent overview (portal.mjs, never vt.mjs). Guarded by `verify-vt-portal` S8/B3/B3d."
- [X] T026 [P] In `nicks_code/diagnostics/verify-vt-portal.mjs` take `vt-agent-card.png` on My Progress and add `vt-agent-today.png` on Today
- [X] T027 Review the diff of `agent/vt-view.js` and `worker/src/portal.mjs` with the `ecc:code-reviewer` agent; fix CRITICAL/HIGH
- [X] T028 Mark every task `[X]` in `specs/076-vt-agent-tabs-like-vas/tasks.md` and report. Deploy (Worker, Pages, smoke, minted-session live check, 35-agent coverage extended for `links`/`coaching` — `quickstart.md` "Live") ONLY on the owner's go-ahead

---

## Dependencies & execution order

- Phase 1 → Phase 2 (Worker) → US1 → US2 → US3 → US4 → Polish.
- US1 and US2 both edit `agentPage()` in `agent/vt-view.js` — sequential. US3 needs Phase 2 (payload) and US2 (My Progress exists). US4 is test-only and can run any time after US2.
- All test edits are in one file (`verify-vt-portal.mjs`), so test tasks are sequential.

## Parallel opportunities

- T025 (`CLAUDE.md`) and T026 (screenshots) touch different files/sections — parallel.

## Implementation strategy

- **MVP = Phase 2 + US1 + US2**: four tabs, the score off Today onto My Progress — the request as the owner stated it.
- US3 completes parity (coaching, Links, history months); US4 pins the leader view.
- Nothing is deployed by these tasks; deploy only with the go-ahead.
