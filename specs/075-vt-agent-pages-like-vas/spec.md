# Feature Specification: Vehicle Tracking agent pages, like VAS

**Feature Branch**: `075-vt-agent-pages-like-vas`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "for agent analytics we need the full projected commission calculator like vas, and today is not showing the kpi and today needs to be like vas" (owner, 2026-12-02, with two screenshots of a live Vehicle Tracking agent, CB346 — Digital, experienced)

## Context: what the owner saw

A Vehicle Tracking (VT) agent opening Agent Analytics on 2 Dec 2026 saw:

**Projected Commission** — one sentence ("You have no worked day in this business month yet, so there is nothing to project from") and a bracket ladder whose every working column was a dash. The VAS agent's page, on the same day, shows a full calculator: the money they are on pace for (or, on a new month's first day, the first payout and what it takes), their real figures that they can edit to explore, a "what if you improve" section, the floor's top performers, and a bracket gap analysis.

**Today** — six tiles, five of them "—" / NO DATA, and a page that contradicted itself:

| On screen | Problem |
|---|---|
| "Your number for today: target of 150 sales … 8 a day … your daily target is 7,5" beside "How you are tracking: 0 of 0,0 sales — We need a target on file" | Two cards, one target, two answers |
| "Your target for the days worked so far (26 Nov – 10 Nov)" | A window that ends before it starts |
| "0 of 20 working days worked" with "figures to 10 Nov" | The month began on 26 Nov; the newest figures are from before it |
| Conversion "0,0%" above "NO DATA" | A figure and "no figure" on one tile |
| "scored from the month's 1th working day" | Wording |

The VAS Today tiles are month-to-date figures that carry a value from the first day (Target achieved, Premium written, Average sale, QA, Attendance, Referrals). The VT tiles were built to repeat the rating card's last-five-worked-day windows, so early in a month they have nothing to show.

**The cause underneath both pages**: the newest Vehicle Tracking upload is from 10 Nov. The business month the agent is in (26 Nov – 25 Dec) has no VT data at all, so every VT figure is either from before the month began or empty. Neither page says so.

## Clarifications

### Session 2026-12-02

- Q: On the Referrals and Digital sheets, what is "Referral %" a share of? → A: Follow the commission workbook's structure: Referral % is an INPUT the agent enters on the calculator, exactly as the opt-in % is — it is not measured from the uploads (owner: "follow the comms calc structure for the questions").
- Q: How should the VT calculator look? → A: Exactly like the VAS calculator — the same sections, order, look and behaviour, translated to fitments (owner: "calc must be like how it is in vas, the same look, etc").
- The remaining open points were resolved by the same direction, each following the VAS page: Today's tiles carry month-to-date figures (VAS: Today and the rating card are two windows); the tile set is the VAS set with its money tiles swapped for their VT counterparts; top performers follow the VAS top-performers list, within the same commission sheet.

## User Scenarios & Testing *(mandatory)*

### User Story 1 — A VT agent sees what they are on pace to earn, and how to earn more (Priority: P1)

A VT agent opens Projected Commission and gets the same calculator a VAS agent gets, on their own commission sheet: what they are on pace to earn this business month, the bracket that puts them in, what the next bracket pays and the fitments a day it takes, their real figures (fitments done, working days, read-only as on VAS), the opt-in and referral percentages they enter as the commission workbook does, a "what if you improve" section, the top performers on their sheet, and the full bracket ladder with where they stand on each rung. On a month with no worked day yet, the page still answers: the first payout on their sheet, the fitments it takes, and about how many a day.

**Why this priority**: Commission is the reason an agent opens the app. The page they have today answers nothing, and the VAS agent next to them has a full calculator.

**Independent Test**: Sign in (by a minted test session) as a fictional VT agent on each of the five commission sheets, at three moments — no worked day, mid-month below the first bracket, mid-month inside a bracket — and confirm every section of the VAS calculator is present and every rand figure equals the commission workbook's own row.

**Acceptance Scenarios**:

1. **Given** a VT agent on the Digital sheet with no worked day in the business month, **When** they open Projected Commission, **Then** the page shows the first payout on the Digital sheet (R2 500), the fitments it takes (85), and about how many fitments a day over the month's working days, instead of "nothing to project from".
2. **Given** a VT agent with fitments done and worked days, **When** they open Projected Commission, **Then** the hero shows the commission they are on pace for after modifiers, the bracket it lands in, and what the next bracket pays and the extra fitments a day it takes.
3. **Given** the agent enters their opt-in share or referral share, or picks +1 / +2 / +3 sales a day in the what-if, **When** the page recalculates, **Then** every figure on the page — hero, next bracket, what-if and ladder — moves together, while their real figures (fitments done, working days) stay read-only as on the VAS page.
4. **Given** an agent on any sheet, **When** they read the bracket ladder, **Then** each rung shows its fitments, what it pays before and after modifiers, and whether the agent has beaten it, is on it, it is the next target, or it is not reached, with the fitments still to go and per remaining day.
5. **Given** an agent whose sheet carries no premium floor (Digital), **When** they read the modifiers, **Then** the page says the floor does not apply to their sheet rather than hiding or applying it.
6. **Given** an agent on Scheduling (no commission sheet), **When** they open Projected Commission, **Then** the page says their campaign has no commission sheet this month and shows no one else's brackets.

---

### User Story 2 — A VT agent's Today shows their KPIs from the first day, like VAS (Priority: P1)

A VT agent opens Today and sees, like a VAS agent, KPI tiles that carry month-to-date figures — each with its value, its target, and ON TRACK / WATCH / FOCUS — then their number for today, their last session and momentum, how they are tracking, and a pointer to Projected Commission. The rating card stays underneath with its own windows, and the page says which window each part covers.

**Why this priority**: The owner's words — "today is not showing the kpi". A page of dashes does not tell an agent where they stand.

**Independent Test**: Load Today for a fictional VT agent with month-to-date data and confirm every tile carries a figure, a target and a verdict; load it for an agent with no data in the month and confirm every tile says why, with no zero shown as a result.

**Acceptance Scenarios**:

1. **Given** a VT agent with sales and fitments this business month, **When** they open Today, **Then** every tile shows a month-to-date figure, its target, and a verdict, in the VAS tile style.
2. **Given** a tile whose KPI genuinely has no data this month (for example QA with no evaluated call), **When** the agent reads it, **Then** it reads NO DATA with the reason, and shows no figure beside it.
3. **Given** a tile in WATCH or FOCUS, **When** the agent taps it, **Then** the drill-down shows the result, the target, what is driving it, what to do, and whether team-leader help is recommended — as on VAS.
4. **Given** the Today tiles (month to date) and the rating card (its own windows) disagree because they cover different days, **When** the agent reads both, **Then** each says which days it covers, so the difference is explained rather than contradictory.

---

### User Story 3 — No VT page ever contradicts itself or paints zeros for missing data (Priority: P1)

Whatever the state of the data — no upload since before the month began, a month just started, a month in progress — every number on Today and Projected Commission agrees with every other number on the same page, every date window runs forwards, and missing data reads as missing, never as zero.

**Why this priority**: The owner's screenshot shows a target of 150 and "we need a target on file" on one page. An agent cannot trust either.

**Independent Test**: Render both pages for a fictional agent in each data state and check: one target everywhere, sales over target equal the stated percentage, every window's start is on or before its end, and no zero appears where the source had no data.

**Acceptance Scenarios**:

1. **Given** the agent has a daily target and no worked day yet, **When** they read Today, **Then** "Your number for today" and "How you are tracking" quote the same target, and the tracking card says no working day is counted yet — never "we need a target on file".
2. **Given** the newest VT figures are from before the current business month began, **When** the agent opens either page, **Then** the page says plainly that Vehicle Tracking figures stop at that date, that nothing for this business month has been uploaded yet, and that the page fills in as uploads land — and shows no window ending before it starts.
3. **Given** a KPI shown but not scored (Conversion with no target), **When** the agent reads its tile, **Then** the tile shows the figure with "shown, not scored" and no NO DATA badge — a figure and "no figure" never share a tile.
4. **Given** any reason sentence that names a day of the month, **When** it is shown, **Then** the ordinal reads correctly (1st, 2nd, 3rd, 5th).

---

### User Story 4 — A team leader or campaign manager sees the same pages for a VT agent (Priority: P2)

A team leader or campaign manager who opens a VT agent from their view sees that agent's Today and Projected Commission exactly as the agent does, worded about the agent ("their"), without the agent's own "Ask your team leader" buttons.

**Why this priority**: Leaders coach from these pages; it follows the VAS behaviour but is not what the owner reported broken.

**Independent Test**: Open a fictional VT agent from a fictional team leader's view and compare every figure to the agent's own page.

**Acceptance Scenarios**:

1. **Given** a team leader opens a VT agent, **When** the agent's Today renders, **Then** every figure and verdict equals what the agent sees, the wording reads about the agent, and no "ask" button is shown.

---

### Edge Cases

- The agent has no daily target on the Agent List: the number for today and the tracking card both say a target is needed, once, and nothing else on the page claims a target.
- The agent joined mid-month: their working days, target and per-day figures count from their start date, as VAS does.
- The agent typed an opt-in or referral share and then cleared it: the modifier returns to "not applied", never to the 0% penalty.
- The month's working days are all counted: the number for today says the month is done and a fresh number arrives with the next business month.
- An agent moves between Vehicle Tracking and VAS in a month: each page uses the agent's scorecard for that month, never a mix.
- The top-performers list has fewer than ten agents on the sheet: it shows those there are, and says so; an agent alone on a sheet sees no list rather than themselves ranked first of one.
- Data arrives part-way through a business month after a gap: windows run from the month's start to the newest upload, and the stale-data notice disappears once the newest upload is inside the month.

## Requirements *(mandatory)*

### Functional Requirements

**Projected Commission — the full calculator**

- **FR-001**: The VT Projected Commission page MUST contain every section of the VAS calculator, in the same order: the identity strip, the page heading for the business month, the notice when the month has just changed, the explanation of what commission means here, the hero, the agent's figures, the what-if, the top performers, and the bracket gap analysis — and MUST look the same as the VAS calculator: the same visual components, layout, styling and sentence patterns, with only the unit translated (fitments where VAS says premium or sales).
- **FR-002**: The hero MUST always answer. With worked days it shows the commission the agent is on pace for after modifiers and the bracket it lands in. With no worked day it shows the first payout on the agent's sheet, the fitments it takes, and about how many fitments a day over the month's working days.
- **FR-003**: Every commission figure MUST come from the month's VT commission workbook (paid on fitments), with the three modifiers summed as the workbook words them, through the same commission arithmetic the VAS calculator uses.
- **FR-004**: The figures section MUST show the agent's real fitments done, working days so far and working days in the month READ-ONLY, exactly as the VAS figures card does (Nick, 2026-09-03, on VAS: "why are we giving them options to change figures, when we are stating to them 'your figures for 1–2 September'"); the agent's lever is the what-if (FR-005). Following the commission workbook's structure, the opt-in % and the Referral % (Referrals and Digital sheets only) are inputs the agent enters on the calculator — neither is measured from the uploads — and an input left empty leaves its modifier out of the sum rather than counting as 0%. Entered figures are never saved and never published.
- **FR-005**: The what-if section MUST offer the VAS choices (+1 / +2 / +3 sales a day) and show what each would add for the rest of the month, in fitments (one sale adds the sheet's fitment share of a fitment) and in rand after modifiers; like VAS, it is not shown when no working days remain.
- **FR-006**: The top-performers section MUST list up to ten VT agents on the same commission sheet, ranked by fitments done this business month, with the same visibility rules the VAS top-performers list follows.
- **FR-007**: The bracket gap analysis MUST show, for every rung on the agent's sheet: fitments, payout before and after modifiers, status (beaten / current / next target / not reached), fitments still to go measured against fitments actually done, and fitments per remaining day.
- **FR-008**: An agent on a sub-campaign with no commission sheet MUST be told so and shown no brackets.

**Today — KPIs like VAS**

- **FR-009**: The VT Today tiles MUST show month-to-date figures for the business month so far, each with its value, its target and a verdict (ON TRACK / WATCH / FOCUS / NO DATA), in the VAS tile style.
- **FR-010**: The tile set MUST be: Target achieved, Fitments done, Fitment rate, Average premium, QA score, Attendance — the VAS tile set with each VAS money tile replaced by its VT counterpart (fitments for premium written; average premium per unit fitted for average sale).
- **FR-011**: A tile whose KPI has no data in the window MUST read NO DATA with the reason and MUST NOT show a figure; a KPI shown but not scored MUST show its figure marked "shown, not scored" and MUST NOT show NO DATA.
- **FR-012**: Each tile verdict and its drill-down (result, target, what is driving it, what to do, team-leader help) MUST be decided by the engine and carried to the page; the page MUST NOT band, threshold or derive a verdict.
- **FR-013**: Today MUST keep, in the VAS order, the number for today, last session and momentum, how you are tracking, and the pointer to Projected Commission, with the VT rating card underneath.
- **FR-014**: The Today tiles and the rating card MUST each state the days they cover, so a difference between month-to-date and the card's own windows reads as two windows, not two answers.

**Every VT agent page — consistency**

- **FR-015**: Every figure that names a target, a sales count or a working-day count MUST agree with every other figure on the same page; the tracking card's sales over its target MUST equal its own stated percentage.
- **FR-016**: Every date window shown MUST start on or before it ends.
- **FR-017**: When the newest Vehicle Tracking upload is dated before the current business month began, both pages MUST say so in words — the date of the newest figures, that nothing for this business month has been uploaded yet, and that the page fills in as uploads land — and MUST NOT present the empty month as a month of zeros.
- **FR-018**: Reason sentences MUST use correct ordinals.
- **FR-019**: A team leader or campaign manager opening a VT agent MUST see the same figures and verdicts as the agent, worded about the agent, without the agent's ask buttons.
- **FR-020**: VAS agents' pages MUST be unchanged.

### Key Entities

- **VT agent's business-month figures**: sales made this business month, fitments done, fitment rate, average premium per unit fitted, QA, attendance, working days so far and in the month, daily target — month to date, from the newest upload.
- **VT commission sheet**: the month's workbook for the agent's sub-campaign and tenure — bracket rungs (fitments → payout), the fitment share, and which modifiers apply.
- **Data freshness**: the date of the newest Vehicle Tracking upload, set against the business month's start and end.
- **Tile verdict**: per KPI, the engine's band, the reason when there is no data, the action, and whether team-leader help is recommended.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every one of the five VT commission sheets, a fictional agent standing exactly on any rung is shown that rung's payout to the cent — 38 of 38 rungs.
- **SC-002**: On a month with no worked day, 100% of VT agents on a commission sheet see a non-empty hero naming their first payout, instead of "nothing to project from".
- **SC-003**: A VT agent with data in the business month sees a figure on every Today tile whose KPI has data — no dash where a value exists.
- **SC-004**: Across every page state tested (no upload in the month, month just started, month in progress, target missing, joined mid-month), zero contradictions: one target per page, sales over target equal to the stated percentage, and no window ending before it starts.
- **SC-005**: Every section of the VAS calculator and VAS Today has a VT counterpart on screen that looks the same — same components, layout and styling — checked section by section, side by side, in a real browser.
- **SC-006**: VAS agents' pages are identical before and after, checked against the stored VAS reference output.
- **SC-007**: The owner, looking at CB346's two pages after the next VT upload, sees no dash where a figure exists and no sentence that contradicts another.

## Assumptions

- The VT commission model is the December 2026 workbook already in the app (five sheets, paid on fitments, modifiers summed). Its structure decides the calculator's inputs: opt-in % and Referral % are entered by the agent, as in the workbook (owner, 2026-12-02).
- "Like VAS" means the same sections, order, look and behaviour, with each money figure translated to its VT counterpart (fitments for premium, average premium per unit fitted for average sale). Referrals are not a VT Today tile: in the commission structure Referral % is an entered input, not a measured figure, so there is nothing month-to-date to show.
- Today's tiles carry month-to-date windows, following the VAS rule that the Today tiles and the rating card are two windows, both true (owner direction, 2026-12-02: like VAS). The rating card keeps the windows it has now.
- Top performers follow the VAS top-performers list, ranked by fitments done (the unit VT commission is paid on) and compared only within the same commission sheet (like for like).
- The current state of the live data (no VT upload since 10 Nov) is an operational gap, not part of this feature; this feature makes the pages say so plainly and be correct once data lands.
- Pages are verified with fictional agents (CB91xx) and minted short-lived test sessions only, never by signing in as a real agent.
