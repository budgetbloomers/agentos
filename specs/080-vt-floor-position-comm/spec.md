# Feature Specification: VT agents see their position on the floor and in their group; the VT commission calculator works

**Feature Branch**: `ccr-04debbd5-mvcshc`
**Created**: 2026-12-08
**Status**: Draft
**Input**: User description: "the VT agents scorecard, it needs to be like vas showing their postion on the floor and in the group, like how its on today and the comms calculator, look at the comms calculator not workign as well"

## Context (what is there today)

- **VAS agents** see where they stand in two places:
  - Today and Projected Commission open with a header carrying two position boxes, "#N of M in team" and "#N of M on floor", both ranked by premium written.
  - Today also has a "Where you stand" card: "N of M in your team", "N of M across the floor", a trend and badges.
- **VT agents** (specs 075/076) have the same four tabs, but no position anywhere on Today or on their score.
  - The only position a VT agent sees is on Projected Commission's "Top performers" card, ranked by fitments done.
  - That ranking is only within their own commission sheet. For example, Digital has 22 agents, and an agent is told they are 11th.
  - The VT rating card says outright: "It is never a ranking against your colleagues."
- **Projected Commission (VT)**, checked on 2026-12-08 against the live business month in a real browser:
  - The calculator renders for an agent with a commission sheet: hero, figures, what-if, top performers and bracket gaps.
  - For an agent whose sub-campaign has no sheet (the 6 Scheduling agents), it says so in words.
  - No page error was seen, and the related suites pass (verify-vt-portal 248/248, verify-vt-today 73/73).
  - Digital's first bracket is 85 fitments in the business month. So, by the workbook, most Digital agents are projected below bracket 1 and see "R0 below the first bracket".
  - **Root cause of "R0 / wrong amount" (found 2026-12-08)**: the calculator projects from fitments done so far, and installs lag sales by days. Example: 56 sales and 22 fitted after 8 days projects to 55 fitments (R0), but the workbook's own basis (85% of sales fitted) gives 119. 14 of the 28 agents on a sheet see R0 only because of this.

## Clarifications

### Session 2026-12-08

- Q1: Which group is a VT agent ranked in? → A: **their team** (under their team leader), as on VAS.
- Q2: What is the ranking basis? → A: **fitments done**, business month to date: what VT commission pays on, and what Top performers already uses.
- Q3: What goes wrong on the commission calculator? → A: **it shows R0 or a wrong amount**.
- Q4: How should it project? → A: **fitments done + sales still waiting to be fitted (not cancelled; missed counts, see Q6) counted at the sheet's fitment rate**, paced over the month. (Refined by Q5.)
- Q5: How are projected fitments built, given that carried-over sales must not be paced as if repeated daily? → A: **fitted so far + waiting × sheet rate + the agent's own new-sales pace for the remaining working days × sheet rate**. Each part is shown on the page.
- Q6: Do sales with a MISSED install appointment count toward projected fitments? → A: **yes, as still waiting, at the sheet's fitment rate**: a missed appointment is often rebooked. Only cancelled sales add nothing.
- Q7: Are the Scheduling agents in the fitments ranking? → A: **no**. Only selling agents (Digital, Referral, Predictive) are ranked, and team and floor sizes count sellers only. A Scheduling agent sees no position and a sentence saying why.
- Q8: On the VT "Where you stand" card, who is an agent's fitments compared with? → A: **agents on the same commission sheet** (e.g. Digital Exp, Predictive M1), who work to the same brackets. This mirrors VAS's campaign + tenure comparison.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A VT agent sees where they stand, as a VAS agent does (Priority: P1)

A VT agent opens Today or Projected Commission. The header shows their position in their group and across the VT floor, as two boxes laid out like the VAS ones, and says what the ranking is based on.

**Why this priority**: It is the ask. VAS agents already see it, and VT agents should get the same page.

**Independent Test**: Sign in as a VT agent with figures this business month. Open Today, then Projected Commission. Both show "#N of M in <group>" and "#N of M on the VT floor" with the basis named. The positions match the engine's ordering of the published VT digest.

**Acceptance Scenarios**:

1. **Given** a VT agent with figures this business month, **When** they open Today, **Then** they see their position in their team and on the VT floor by fitments done, with the number of people in each.
2. **Given** the same agent, **When** they open Projected Commission, **Then** the same two positions appear in the same place as on VAS.
3. **Given** a team of 5 sellers and 6 Scheduling agents, **When** a seller opens Today, **Then** their team position reads "of 5".
4. **Given** two agents with equal figures, **When** positions are shown, **Then** both get the same position (a tie) and the next position is skipped, every time.
5. **Given** a VAS agent, **When** they open any page, **Then** nothing on their page changes.

---

### User Story 2 - A "Where you stand" card for VT (Priority: P2)

On Today, a VT agent gets the VAS "Where you stand" card in the same layout: the two positions, and how agents on their own commission sheet are averaging in fitments against them. Other agents' figures stay private apart from the named top performers, as on VAS.

**Why this priority**: It completes "like VAS" on Today. The header boxes alone (US1) already answer the question.

**Independent Test**: Today for a VT agent shows the card, worded for VT. No other agent's figures appear on it.

**Acceptance Scenarios**:

1. **Given** a VT agent on a sheet with more than one agent, **When** they open Today, **Then** the card shows their two positions and the average fitments of agents on the same sheet, and how far ahead or behind they are.
2. **Given** a VT agent alone on their sheet (e.g. the only Predictive M2 agent), **When** they open Today, **Then** the card shows both positions and no average line.

---

### User Story 3 - The VT commission calculator projects what the agent will be paid (Priority: P1)

A VT agent opening Projected Commission always gets one of two things:
- a working calculator for their sheet, with every section filled in;
- a sentence saying why there is nothing to project.

**Why this priority**: The owner reports it is not working, and pay is the page agents care about most.

**Independent Test**: Every VT agent on the live business month is rendered. Each either shows the full calculator, with no blank figure and no page error, or shows the "no sheet" sentence.

**Acceptance Scenarios**:

1. **Given** any VT agent with a commission sheet, **When** they open Projected Commission, **Then** every section shows a figure: the hero, their figures, what-if, top performers and bracket gaps.
2. **Given** a VT agent whose sub-campaign has no sheet, **When** they open it, **Then** they read why, never a blank or broken page.
3. **Given** a Digital (85%) agent after 8 of 20 days with 22 fitted, 23 still waiting to be fitted and 38 new sales this month, **When** they open Projected Commission, **Then** the projection is 22 + 23 × 0.85 + 12 × 4.75 × 0.85 ≈ 90 fitments (22 fitted, 23 waiting with no missed appointments in this example, 38 new sales in 8 days = 4.75 a day, 12 days left), and bracket 1 is shown, not R0. A check fails on the old projection and passes on the new one.
4. **Given** a sale whose install appointment was missed, **When** projecting, **Then** it counts as waiting at the sheet's rate. **Given** a cancelled sale, **Then** it adds nothing.
5. **Given** the calculator, **When** it shows the projection, **Then** it says in words what it counts ("fitted so far, plus N sales waiting to be fitted counted at the sheet's X%").

### Edge Cases

- **Scheduling agents** are not ranked: they see a sentence saying why (they book installs, they don't sell), never "0 of M".
- **A seller with no figures yet this business month** is ranked at 0 fitments with everyone else, and ties at the bottom share one position.
- **Stale or empty business month** (rollover, no VT upload yet): no positions are shown and the page says why, as Today already does for stale months.
- **An agent who moved team or sub-campaign mid-month**: they are ranked in the group they are in now.
- **A team leader or campaign manager viewing a VT agent**: they see the same positions the agent sees.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every VT agent's published figures MUST carry their position in their group and on the VT floor, with each group's size. The positions are decided by the engine and the page only paints them (one number, one verdict).
- **FR-002**: The ranking basis is **fitments done, business month to date**, and it MUST be named wherever a position is shown ("by fitments done").
- **FR-003**: "Group" means the agent's **team** (their current team leader), and the floor means **every selling agent on the VT digest** (Digital, Referral, Predictive). Scheduling agents are not ranked and do not count in either size.
- **FR-004**: The positions MUST appear on Today and on Projected Commission for VT agents, in the same place and style as the VAS position boxes.
- **FR-005**: Today MUST carry a VT "Where you stand" card (US2) comparing the agent's fitments with the average of agents on the same commission sheet. It shows no other individual's figures, apart from the named top performers; the engine publishes the sheet averages.
- **FR-006**: Ties MUST share a position. A Scheduling agent MUST see a reason instead of a position.
- **FR-007**: The VT rating card's sentence "It is never a ranking against your colleagues" stays true of the SCORE, and MUST NOT be contradicted. The positions are a separate measure, labelled as such.
- **FR-008**: Projected Commission MUST render for every VT agent on the live business month, with a full calculator or a "why not" sentence, and no page error.
- **FR-010**: The projected fitments MUST be fitments done + (sales still waiting to be fitted × the sheet's fitment rate) + (the agent's new sales this business month ÷ days worked × remaining working days × the sheet's fitment rate). Sales carried over from an earlier month count only through "waiting", never through the pace. "Waiting" means scheduled or missed (a missed appointment may be rebooked); cancelled sales add nothing. The bracket, the gap and the what-if all work from that projection.
- **FR-011**: The engine decides the projection and its parts and publishes them (fitted, waiting, rate, projection). The page only paints them and says what was counted.
- **FR-012**: The ranking by fitments done uses fitments done (actual), never the projection: a position reflects what has happened.
- **FR-009**: VAS agents' pages and figures MUST be byte-identical before and after.

### Key Entities

- **VT position**: an agent's place within a set of agents for the business month to date (position, set size, basis, as-of date).
- **Group**: the agent's team, counting selling agents only; the floor is every selling agent on the VT digest.
- **Commission projection**: fitted so far, sales waiting to be fitted, the sheet's fitment rate, days worked and working days, giving the projected fitments.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of selling VT agents see both positions on Today and on Projected Commission, and every position matches the engine's published ordering.
- **SC-002**: 0 VT agents get a blank, broken or error page on Projected Commission across the whole live floor.
- **SC-003**: 0 changes to any VAS agent's page or figures.
- **SC-005**: An agent whose sales are on pace for a bracket under the sheet's fitment rate is shown that bracket, not R0, even when installs lag. Checked on the live month of 2026-12-08, where 14 of 28 agents were shown R0.
- **SC-004**: An agent can answer "where am I on the floor and in my group?" from either page without opening another.

## Assumptions

- VT agents means the agents on the published VT digest (34 on 2026-12-08: 28 rated, 6 on scheduling).
- The window is the business month to date, the same window the commission page uses.
- The positions are computed where the digest is built, so Agent Analytics never ranks on its own.
- Other agents' names appear only where VAS already names them (Top performers).
- Sales still waiting at the end of the business month may be fitted after it closes. The projection counts them at the sheet's rate anyway, and the page says the bracket depends on installs landing by the 25th.
- Fitments done count by the day the unit was fitted (the rule book's `fitDone`), so a sale carried over from last month and fitted this month counts this month, in the position and in the commission.
- The VAS card's trend arrow and badges are carried over only where a VT measure exists for them (trend = fitments this week against last week); nothing is invented to fill a VAS slot.
