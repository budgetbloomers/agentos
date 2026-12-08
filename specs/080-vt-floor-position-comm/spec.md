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
  - The reported failure was not reproduced (see Q3).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A VT agent sees where they stand, as a VAS agent does (Priority: P1)

A VT agent opens Today or Projected Commission. The header shows their position in their group and across the VT floor, as two boxes laid out like the VAS ones, and says what the ranking is based on.

**Why this priority**: It is the ask. VAS agents already see it, and VT agents should get the same page.

**Independent Test**: Sign in as a VT agent with figures this business month. Open Today, then Projected Commission. Both show "#N of M in <group>" and "#N of M on the VT floor" with the basis named. The positions match the engine's ordering of the published VT digest.

**Acceptance Scenarios**:

1. **Given** a VT agent with figures this business month, **When** they open Today, **Then** they see their position in their group and on the VT floor, with the number of people in each and the ranking basis named.
2. **Given** the same agent, **When** they open Projected Commission, **Then** the same two positions appear in the same place as on VAS.
3. **Given** two agents with equal figures, **When** positions are shown, **Then** both get the same position (a tie) and the next position is skipped, every time.
4. **Given** a VAS agent, **When** they open any page, **Then** nothing on their page changes.

---

### User Story 2 - A "Where you stand" card for VT (Priority: P2)

On Today, a VT agent gets the VAS "Where you stand" card in the same layout: the two positions, and how their group is averaging against them. Other agents' figures stay private apart from the named top performers, as on VAS.

**Why this priority**: It completes "like VAS" on Today. The header boxes alone (US1) already answer the question.

**Independent Test**: Today for a VT agent shows the card, worded for VT. No other agent's figures appear on it.

**Acceptance Scenarios**:

1. **Given** a VT agent in a group of more than one, **When** they open Today, **Then** the card shows their two positions and the group's average for the ranking measure, and how far ahead or behind they are.
2. **Given** a VT agent alone in their group, **When** they open Today, **Then** the card shows the floor position and says they are the only one in their group, with no average.

---

### User Story 3 - The VT commission calculator works for every VT agent (Priority: P1)

A VT agent opening Projected Commission always gets one of two things:
- a working calculator for their sheet, with every section filled in;
- a sentence saying why there is nothing to project.

**Why this priority**: The owner reports it is not working, and pay is the page agents care about most.

**Independent Test**: Every VT agent on the live business month is rendered. Each either shows the full calculator, with no blank figure and no page error, or shows the "no sheet" sentence.

**Acceptance Scenarios**:

1. **Given** any VT agent with a commission sheet, **When** they open Projected Commission, **Then** every section shows a figure: the hero, their figures, what-if, top performers and bracket gaps.
2. **Given** a VT agent whose sub-campaign has no sheet, **When** they open it, **Then** they read why, never a blank or broken page.
3. **Given** the failure the owner sees (Q3), **When** it is fixed, **Then** a check reproduces it on the old build and passes on the new one.

### Edge Cases

- **Not rated yet** (the 6 scheduling agents, or no figures yet this business month): the position reads "—" with the reason, never "0 of M" and never a guessed position.
- **Stale or empty business month** (rollover, no VT upload yet): no positions are shown and the page says why, as Today already does for stale months.
- **An agent who moved team or sub-campaign mid-month**: they are ranked in the group they are in now.
- **A team leader or campaign manager viewing a VT agent**: they see the same positions the agent sees.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every VT agent's published figures MUST carry their position in their group and on the VT floor, with each group's size. The positions are decided by the engine and the page only paints them (one number, one verdict).
- **FR-002**: The ranking basis MUST be named wherever a position is shown. [NEEDS CLARIFICATION: ranked by what? See Q2]
- **FR-003**: "Group" MUST mean one defined set of agents. [NEEDS CLARIFICATION: team, commission sheet or tenure? See Q1]
- **FR-004**: The positions MUST appear on Today and on Projected Commission for VT agents, in the same place and style as the VAS position boxes.
- **FR-005**: Today MUST carry a VT "Where you stand" card (US2) that shows no other agent's figures, apart from the named top performers.
- **FR-006**: Ties MUST share a position, and an agent with nothing to rank MUST show "—" with a reason.
- **FR-007**: The VT rating card's sentence "It is never a ranking against your colleagues" stays true of the SCORE, and MUST NOT be contradicted. The positions are a separate measure, labelled as such.
- **FR-008**: Projected Commission MUST render for every VT agent on the live business month, with a full calculator or a "why not" sentence, and no page error. [NEEDS CLARIFICATION: what does "not working" look like? See Q3]
- **FR-009**: VAS agents' pages and figures MUST be byte-identical before and after.

### Key Entities

- **VT position**: an agent's place within a set of agents for the business month to date (position, set size, basis, as-of date).
- **Group**: the set of agents a VT agent is compared with (see Q1).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of rated VT agents see both positions on Today and on Projected Commission, and every position matches the engine's published ordering.
- **SC-002**: 0 VT agents get a blank, broken or error page on Projected Commission across the whole live floor.
- **SC-003**: 0 changes to any VAS agent's page or figures.
- **SC-004**: An agent can answer "where am I on the floor and in my group?" from either page without opening another.

## Assumptions

- VT agents means the agents on the published VT digest (34 on 2026-12-08: 28 rated, 6 on scheduling).
- The window is the business month to date, the same window the commission page uses.
- The positions are computed where the digest is built, so Agent Analytics never ranks on its own.
- Other agents' names appear only where VAS already names them (Top performers).
