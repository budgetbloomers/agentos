# Spec 083 — Vehicle Tracking on the Campaign Manager view, and the new VT scorecard weights

Status: DRAFT — awaiting sign-off · Branch `feat/083-vt-cm-view` · Raised 11 Dec 2026 from two screenshots of Ryan
Govender's Agent Analytics view ("VT Campaign not selectable", "TL View: Fabian is not reflecting") and the client's new
VT scorecard weights.

## Root cause (measured 11 Dec 2026, live data)

Both screenshots have one cause. The Campaign Manager overview (`worker/src/campaign.mjs` `cmOverviewBody`) is built
only from the VAS agent digest's rows, and `effectiveCamps()` deliberately drops `vt` ("VT never carries digest rows, so
it never reaches a screen", spec 071 E6). VT got its own sidebar section ("Vehicle Tracking") instead.

- The campaign picker therefore lists Courtesy, Cuddle and Nesting only.
- The Agent List (`kv:roster-current`) holds `VT | Fabian Chetty = 22`, `VT | Ryan Govender = 11` and
  `VT | Renolan Pillay = 1`. Every one of Fabian's agents is on VT, so he has no row in the Team Leaders table.
- Nobody in `cm:assignments` owns VT, so `vtInScope()` already gives VT to every campaign manager. Access isn't the
  problem; only the overview leaves VT out.

| Module | What | Depends on |
|---|---|---|
| M1 | VT as a full campaign on the CM overview: picker, cards, brief, team leader rows | VT digest `tlAgg` (exists) |
| M2 | New VT scorecard weights from cycle 2026-12 | none |

Build order: M2 first (one rule-book change, its own proof), then M1. They don't touch the same code.

---

## M1 — Vehicle Tracking on the Campaign Manager overview

### 1. Objective

A campaign manager sees Vehicle Tracking where they see every other campaign: in the picker, with its own cards, and its
team leaders (Fabian, Ryan, Renolan) as rows in the Team Leaders table. The figures come from the published VT digest,
so the VT section in the sidebar and the overview never show two numbers for one thing.

### 2. Requirements (decided 11 Dec 2026)

- **R1 — Picker.** "Vehicle Tracking" is an option in the campaign picker whenever `vtInScope(ctx, user)` is true. The
  options are unchanged for a manager without VT in scope.
- **R2 — VT as a campaign (D1: full campaign).** Picking it shows the overview with VT figures. The Worker builds a
  `vt` campaign entry in the same shape as the others, from the VT digest the VT pages already read (`worker/src/vt.mjs`):
  - Sales vs target: VT sales in play against the cycle target.
  - Conversion, QA, attendance and talk time: the VT engine's own values.
  - Fitment rate: a new card, VT only.
  - GWP and GWP per sale: shown as "Not measured for Vehicle Tracking", never as 0.
  - The period line reads the VT business cycle (e.g. "26 Nov – 25 Dec 2026"), not the calendar month.
  - Brief and SLA cards: the same rules as other campaigns, over the VT rows.
- **R3 — VT team leaders (D2: own rows).** The VT entry's `teams` come from the VT digest's `tlAgg`, one row per VT
  leader, labelled "Vehicle Tracking · <leader>". On "All campaigns" these rows join the table. GWP and GWP per sale
  show "–" on VT rows, and a Fitment column is filled on VT rows only (blank on the others). A leader on two campaigns
  stays two rows: Ryan appears as a VT row, and on any VAS campaign he leads.
- **R4 — Totals stay apart (D3).** The "All campaigns" headline cards (sales, GWP, conversion and so on) keep summing
  Courtesy, Cuddle and Nesting only, because VT runs on the 26th-to-25th cycle and the others on the calendar month.
  - A "Vehicle Tracking this cycle" card shows the VT sales total on its own.
  - The team-leader counts ("6 team leaders · 54 agents") say what they include, e.g. "9 team leaders · 88 agents incl.
    Vehicle Tracking".
- **R5 — One number.** Every VT figure on the overview equals the same figure in the sidebar's VT Month to date for the
  same cycle. A proof checks this.
- **R6 — Pickers that VT can't follow.** Choosing VT with a calendar month, a custom range or a tenure the VT digest
  doesn't carry shows "Vehicle Tracking runs on its business cycle; showing <cycle>" instead of an empty or wrong page.
- **R7 — The EOD report** includes VT under its own heading when VT is selected or on "All campaigns".

### 3. Commands

```
node nicks_code/diagnostics/verify-cm-vt.mjs        # new: R1–R7 against a fixture VT digest + the live-shape payload
node nicks_code/diagnostics/verify-cm-view.mjs      # existing CM suite stays green
node nicks_code/diagnostics/verify-vt-portal.mjs    # existing VT scope suite (S7 pins the 'nobody owns VT' rule)
npm run check:full                                   # before deploy
```

### 4. Project structure

- `worker/src/campaign.mjs`: `cmOverviewBody` gains the `vt` entry (reads the VT digest passed in, never recomputes);
  "All campaigns" concatenates its `teams`.
- `worker/src/vt.mjs`: exports the per-leader rows (`tlAgg`) in the overview's team shape.
- Worker route that serves the CM overview: loads the VT digest for the same period when VT is in scope.
- `agent/index.html`: picker option, the Fitment column and card, "Not measured" cells, the cycle notice.
- No change to `effectiveCamps()`: VAS cards keep excluding VT.

### 5. Testing

- **Fixture:** a VT digest with three leaders, one of them also leading a VAS campaign. Check that the picker shows VT
  only when in scope; the VT entry's figures equal the digest's; the "All campaigns" headline totals are unchanged byte
  for byte; and VT rows show "–" for GWP.
- **Live (read-only):** Ryan's payload contains a `vt` entry with Fabian (22 agents), Ryan (11) and Renolan (1).
- **Browser:** sign in as a campaign manager, pick Vehicle Tracking, and check Fabian appears on "All campaigns".

### 6. Boundaries

- **Always:** VT figures come from the published VT digest. The page computes nothing.
- **Ask first:** adding VT into the "All campaigns" headline totals (D3 said no), or giving VT a GWP figure.
- **Never:** change `effectiveCamps()`'s VT drop (every VAS card would move); show a VT measure as 0 when it isn't measured.

---

## M2 — The new VT scorecard weights

### 1. Objective

The VT agent scorecard weights its six drivers the way the client asked, from the current business cycle.

| Driver | Now (vt-2.0) | New (vt-2.1) |
|---|---|---|
| Attendance | 5 | **20** |
| Target Achievement | 20 | **20** |
| Fitment Rate | 40 | **15** |
| QA Score | 20 | **15** |
| Conversion | 10 | **15** |
| Talk Time | 5 | **15** |
| Total | 100 | 100 |

### 2. Requirements (decided 11 Dec 2026)

- **R1 — From cycle 2026-12 (26 Nov – 25 Dec 2026), D4.** The new weights apply to cycle 2026-12 and every later
  cycle. They take effect when this is deployed and the digests are republished.
- **R2 — Closed cycles keep their scores.** The tick republishes `vt-digest-cycle-2026-11` on every run, so the weights
  are recorded per cycle in `specs/vt_engine_rules.json` (`rating.weightsByCycle`, cycles up to 2026-11 on vt-2.0),
  never as a plain overwrite. November's published scores must not change.
- **R3 — Nothing else moves:**
  - the bands (Elite 90, Strong 80, On track 70, Building 60);
  - the half-of-target floor and each driver's window;
  - renormalising when a driver isn't measured;
  - schedulers' own card (QA / Talk / Attendance, spec 080);
  - VAS agents' composite.
- **R4 — Recorded.** A `_changes` entry in the rule book (date, by, from, to, why: "client request 10 Dec 2026"), the
  version goes to `vt-2.1`, and `VT_RULES` in `nicks_code/vt-engine.js` changes in the same commit (CLAUDE.md
  non-negotiable 16: "change both"; `verify-vt-rules` fails on drift). Non-negotiable 16 states the vt-2.0 weights in
  words; that text is the owner's to update (agents don't edit CLAUDE.md), so the change report flags it.
- **R5 — Shown.** The agent's My Progress card and the VT pages print the new weights next to each driver (they read
  them from the rule book, so no page change is expected; a proof checks it).

### 3. Commands

```
node nicks_code/diagnostics/verify-vt-rating.mjs     # updated: new weights for 2026-12, old ones for 2026-11
node nicks_code/diagnostics/verify-vt-rules.mjs      # rule book ⇄ engine copy agree
node nicks_code/diagnostics/verify-vt-portal.mjs     # the card shows the weights it was scored on
```

### 4. Testing

- One hand-worked agent scored on both weight sets, with the expected points written in the test.
- An agent with an unmeasured driver: the score renormalises over the measured weights (the same rule as today).
- Cycle 2026-11 re-scored by today's engine gives exactly the published November scores.
- After deploy: list every agent's cycle-2026-12 score before and after, and give that list to the owner, because ranks
  will move (Fitment matters far less, Attendance and Talk Time far more).

### 5. Boundaries

- **Always:** the weights live in the rule book only.
- **Ask first:** changing a band or the floor; applying the weights to schedulers.
- **Never:** re-score a closed cycle.

---

## Decisions

| # | Question | Answer (11 Dec 2026) |
|---|---|---|
| D1 | What picking VT in the campaign picker does | A full campaign on the overview, with VT figures |
| D2 | VT team leaders on "All campaigns" | Their own VT rows; GWP "–", Fitment column for VT rows |
| D3 | VT in the "All campaigns" headline totals | No, kept apart; a separate VT card |
| D4 | When the new weights apply | Cycle 2026-12 onward; closed cycles keep their scores |

## Open points (not blocking)

- Ryan Govender is both a campaign manager and the Agent List's leader of 11 VT agents. His VT row shows his team as on
  the list. Whether that's right is the owner's call, not a code question.
