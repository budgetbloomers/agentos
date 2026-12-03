# Feature Specification: Vehicle Tracking agent tabs, like VAS

**Feature Branch**: `076-vt-agent-tabs-like-vas`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "VT agent analytics tabs must be the same as vas agent analytics tabs, because right now the score (my progress is with today)" (owner, 2026-12-02)

## Context

A VAS agent's Agent Analytics has four tabs, in this order: **Today · Projected Commission · My Progress · Links**.
What each holds:

| VAS tab | What is on it |
|---|---|
| Today | who you are, the KPI tiles (with the drill-down), your number for today, last session and momentum, how you are tracking, a pointer to Projected Commission |
| Projected Commission | the commission calculator |
| My Progress | who you are · **Agent rating** (the score) · Your help requests · Next best action · Your last five sessions · Sales by session · Your support and coaching |
| Links | the systems the agent uses every day, each opening in a new tab |

A VT agent has three tabs: **Today · Projected Commission · My month**. Their score — the rating card with its
drivers, points, "How the score works" and "Ask your team leader" — sits on **Today**, under the KPI tiles, together
with their help requests. Their week-by-week and day-by-day figures are on **My month**. There is no My Progress tab
and no Links tab. So the same agent who would find their score on My Progress as a VAS agent finds it on Today as a
VT agent — the owner's "the score (my progress) is with today".

(Coaching is not a separate tab for a VAS agent; it is the "Your support and coaching" card on My Progress.)

## User Scenarios & Testing *(mandatory)*

### User Story 1 — A VT agent finds the same four tabs, in the same order, as a VAS agent (Priority: P1)

A VT agent opens Agent Analytics and sees Today · Projected Commission · My Progress · Links — the VAS agent's tabs,
named and ordered the same. The "My month" tab is gone; what it held now lives where VAS keeps it.

**Why this priority**: It is the request. Two agents on the same floor should not have to learn two layouts.

**Independent Test**: Sign in (by a minted test session) as a fictional VT agent and as a fictional VAS agent and compare
the two navigation lists.

**Acceptance Scenarios**:

1. **Given** a VT agent signs in, **When** the page loads, **Then** the tabs read Today · Projected Commission · My Progress · Links, in that order, exactly as for a VAS agent.
2. **Given** a VT agent who had bookmarked or last used "My month", **When** they return, **Then** they land on Today and the week-by-week and day-by-day figures are on My Progress.

---

### User Story 2 — The score is on My Progress, not on Today (Priority: P1)

A VT agent's Today shows only what a VAS agent's Today shows — who they are, the KPI tiles, their number for today, last
session and momentum, how they are tracking, and the pointer to Projected Commission. Their score — the rating card and
everything that goes with it — is on My Progress, laid out as the VAS My Progress is.

**Why this priority**: The owner's specific complaint: the score is on Today.

**Independent Test**: Open both tabs for a fictional VT agent and check which cards appear on each, against the VAS
agent's two tabs.

**Acceptance Scenarios**:

1. **Given** a VT agent on Today, **When** they read the page, **Then** there is no rating card and no help-requests list on it — the last card is the Projected Commission pointer, as on VAS.
2. **Given** a VT agent on My Progress, **When** they read the page, **Then** it shows, in the VAS order: who they are; the VT Agent rating (score, drivers, points, "How the score works", "Ask your team leader"); Your help requests; their sessions (the last worked sessions and the sales by session — what "My month" showed, week by week and day by day); and Your support and coaching.
3. **Given** the VT score is unrated yet (for example no sale in play this month), **When** the agent opens My Progress, **Then** it says so in words, as the VT card does today — never a 0.

---

### User Story 3 — My Progress carries the VT agent's own coaching and the same Links (Priority: P2)

A VT agent's My Progress shows their own coaching sessions in "Your support and coaching", as a VAS agent's does, and
the Links tab shows the same systems a VAS agent sees.

**Why this priority**: These complete "the same tabs"; the VT agent has neither today.

**Independent Test**: For a fictional VT agent with recorded coaching, open My Progress and Links and compare with a VAS
agent's.

**Acceptance Scenarios**:

1. **Given** a VT agent with coaching sessions recorded by their team leader, **When** they open My Progress, **Then** "Your support and coaching" lists them as it does for a VAS agent.
2. **Given** a VT agent with no coaching recorded, **When** they open My Progress, **Then** the card says so in words, as on VAS.
3. **Given** a VT agent opens Links, **When** the tab loads, **Then** they see the same links a VAS agent sees, each opening in a new tab.

---

### User Story 4 — The leader's view of a VT agent keeps working (Priority: P2)

A team leader or campaign manager who opens a VT agent still sees that agent's Today figures and score, worded about the
agent, without the agent's own buttons.

**Why this priority**: The move must not break coaching from these pages.

**Independent Test**: Open a fictional VT agent from a fictional team leader's view.

**Acceptance Scenarios**:

1. **Given** a leader opens a VT agent, **When** the view opens, **Then** it shows the agent's Today block and the agent's score, worded "they / their", with no "Ask" button.

---

### Edge Cases

- A Scheduling VT agent (unrated, no commission sheet): the four tabs are still there; My Progress says why there is no score; Projected Commission says there is no sheet.
- A VT business month with nothing uploaded yet: Today keeps its notice and its tiles; My Progress shows the score's own unrated message and the sessions say there is nothing counted yet — never zeros.
- A VT agent's coaching is held under their team leader in the Coaching Hub: it is still the agent's own sessions that are shown, as on VAS ("Coaching belongs to the agent's current team leader", CLAUDE.md NN12).
- A VT agent opening an older business month ("(final)"): the same four tabs, with that month's figures.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A VT agent's tabs MUST be Today · Projected Commission · My Progress · Links — the VAS agent's tabs, same names, same order. The "My month" tab MUST no longer appear.
- **FR-002**: A VT agent's Today MUST hold what a VAS agent's Today holds — who they are, the KPI tiles and their drill-down, the number for today, last session and momentum, tracking, the Projected Commission pointer — and MUST NOT hold the rating card or the help-requests list.
- **FR-003**: A VT agent's My Progress MUST hold, in the VAS My Progress order: who they are; the VT Agent rating (unchanged in content — score, drivers, points, "How the score works", the unscored information, "Ask your team leader"); Your help requests; their sessions (the week-by-week and day-by-day figures that "My month" held); and Your support and coaching.
- **FR-004**: The VAS My Progress "Next best action" card MUST NOT be invented for VT: the VT score has no next-best-action engine. Its place is held by the rating card's own "points available" guidance, which already names the driver with the most unclaimed points.
- **FR-005**: "Your support and coaching" on a VT agent's My Progress MUST list that agent's own coaching sessions, from the same source and with the same rules as the VAS card (the agent's own sessions; a submitted document's written content follows the existing rules).
- **FR-006**: A VT agent's Links tab MUST show the same links as a VAS agent's.
- **FR-007**: Every figure and verdict on the moved cards MUST be the one the engine already publishes — moving a card changes where it is, never what it says.
- **FR-008**: A leader's view of a VT agent MUST still show the agent's Today block and score, worded about the agent, without the agent's buttons.
- **FR-009**: VAS agents' pages MUST be unchanged.

### Key Entities

- **Agent tab set**: the ordered list of tabs an agent sees — the same four for VAS and VT agents.
- **VT agent's coaching sessions**: the coaching recorded for the agent, as the VAS card already reads it.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every VT agent, the tab list is identical to a VAS agent's — four tabs, same names, same order (35 of 35 live VT agents).
- **SC-002**: Zero VT agents see their score on Today; every rated VT agent sees it on My Progress.
- **SC-003**: Every card a VAS agent has on Today and on My Progress has a VT counterpart on the same tab (except Next best action, by FR-004), checked side by side in a real browser.
- **SC-004**: A VT agent with recorded coaching sees it on My Progress; one without sees the "none recorded" wording.
- **SC-005**: VAS agents' pages are byte-identical before and after (the stored VAS reference output).

## Assumptions

- The VAS agent's tabs are taken from the live code: Today · Projected Commission · My Progress · Links (Coaching is a card on My Progress, not a tab).
- "My month"'s week-by-week and day-by-day tables become the session part of My Progress, in the VAS position ("Your last five sessions" / "Sales by session"), keeping the VT columns.
- The VT rating card moves as it is; its content is not redesigned by this feature.
- Coaching for VT agents comes from the same Coaching Hub copy the VAS card reads; no new coaching source.
- Verification uses fictional agents and minted short-lived sessions only.
