# Feature Specification: VT agents' KPIs from the usual VAS uploads

**Feature Branch**: `077-vt-kpis-from-vas-uploads`

**Created**: 2026-12-03

**Status**: Draft

**Input**: Owner, 2026-12-03: "the data for the kpi in my progress for the vt agents are 0, its will come from the usual files uploaded in vas like the qa evaluations etc, investigate those files and the agents stats can be pulled from there"

## What the investigation found (live data, 3 Dec 2026 — counts only)

| Question | Answer |
|---|---|
| Do VT agents appear in the usual VAS files? | **Yes**, under their CB number. The previous business month (26 Oct – 25 Nov) proves the join: QA was measured for 33 of 36 rated VT agents, Talk Time for 34, Attendance for 36, all from the VAS QA evaluations, dialler and attendance register. |
| Is there VAS data for VT agents in the current business month (26 Nov – 25 Dec)? | **Yes.** The Today tiles, which read the same files, already show Attendance for 34 of 34 VT agents and QA for 28 of 34. |
| Then why does My Progress show nothing? | The score card counts the VAS sessions only **up to the newest Vehicle Tracking upload**, which is still **10 Nov** — before this business month began. So it finds no session and every VAS-fed KPI reads "no worked session yet this month" for all 28 rated agents. The VAS data is there; the score card cuts it off at the wrong date. |
| Which KPIs can the VAS files supply? | **QA, Talk Time, Attendance** — entirely. |
| Which KPIs cannot? | **Fitment Rate, Target Achievement, Conversion** need sales and fitments, and those exist only in the Vehicle Tracking files (BI Active Fitted, Scheduled & Missed). No VT file has been uploaded since 10 Nov, so these stay unmeasured until those uploads resume — said in words, never as 0. |

The previous month has the same cut-off: its QA, Talk Time and Attendance stop at 10 Nov although the VAS files run to 25 Nov.

## Clarifications

### Session 2026-12-03

- Q: Where does each VT KPI come from? → A (owner): "we need the talk time, qa and attendance whats uploaded for vas to feed in for these agents scores because its there, the fitment you will get from the vt uploads". Talk Time, QA and Attendance = the VAS uploads (dialler, QA evaluations, attendance register), as far as those uploads run; Fitment (and the sales-based Target Achievement and Conversion) = the Vehicle Tracking uploads only (FR-001, FR-003, FR-004).

## User Scenarios & Testing *(mandatory)*

### User Story 1 — A VT agent's QA, Talk Time and Attendance show their real figures (Priority: P1)

A VT agent opens My Progress and their score shows QA, Talk Time and Attendance from the QA evaluations, the dialler and
the attendance register — the same files, the same windows (last five worked sessions; last five scheduled shifts) and
the same rules a VAS agent's card uses — up to the newest day those files cover, whatever the state of the Vehicle
Tracking uploads.

**Why this priority**: It is the complaint. The data is uploaded every day; the card ignores it.

**Independent Test**: For a VT agent with register, dialler and QA rows in this business month, the three drivers on My Progress equal the figures computed from those files with the VAS rules.

**Acceptance Scenarios**:

1. **Given** a VT agent with worked sessions and QA evaluations in the VAS files this business month and no VT upload since before the month began, **When** they open My Progress, **Then** QA, Talk Time and Attendance show real figures with points, and none says "no worked session yet this month".
2. **Given** a VT agent with sessions but no QA evaluation on their last five worked sessions, **When** they open My Progress, **Then** QA says so in words and is not scored; the other drivers carry its weight.
3. **Given** a VAS agent, **When** they open their page, **Then** nothing about their card changes.

---

### User Story 2 — Figures that need the VT files say so, never 0 (Priority: P1)

Fitment Rate, Target Achievement and Conversion come from the Vehicle Tracking files. When those files are behind, these
drivers say in words that they are waiting for the Vehicle Tracking uploads, and the score is built from the drivers that
do have data — never a 0 for a missing file, and never a Target Achievement worked out against days whose sales were never
uploaded.

**Why this priority**: Moving the VAS window forward must not create false zeros — counting sessions from the VAS files
against sales that only reach 10 Nov would read as an agent who sold nothing.

**Independent Test**: With VAS sessions after the newest VT upload, Target Achievement counts only sessions on days a VT upload covers; with none, it reads "not measured" with the reason.

**Acceptance Scenarios**:

1. **Given** the newest VT upload is before this business month, **When** a VT agent opens My Progress, **Then** Fitment Rate, Target Achievement and Conversion each say they are waiting for the Vehicle Tracking uploads (named, with the date of the newest one), and the score is out of the drivers that are measured.
2. **Given** VT uploads cover part of the month, **When** Target Achievement is worked out, **Then** it uses only worked sessions on days the VT files cover.

---

### User Story 3 — The card says how far each source runs (Priority: P2)

The score card names the date each part runs to — e.g. "QA, Talk Time and Attendance to Tue 2 Dec; sales and fitments to
Mon 10 Nov" — so an agent and their team leader can see why some drivers have figures and others wait.

**Why this priority**: Two sources running to two different dates is true and must not look like a contradiction.

**Independent Test**: The card's window sentence carries both dates from the published figures.

**Acceptance Scenarios**:

1. **Given** the VAS files run to 2 Dec and the VT files to 10 Nov, **When** the agent reads the card, **Then** both dates are stated.
2. **Given** both sources run to the same day, **When** the agent reads the card, **Then** one date is stated.

---

### User Story 4 — Team leaders and the campaign manager see the same figures (Priority: P2)

A team leader or campaign manager opening a VT agent, and the VT reports, show the same driver figures as the agent's own
card.

**Independent Test**: The leader's overlay for a VT agent shows the same QA / Talk Time / Attendance as the agent's My Progress.

**Acceptance Scenarios**:

1. **Given** a leader opens a VT agent, **When** the overlay shows the score, **Then** each driver equals the agent's own card.

---

### Edge Cases

- An agent on the VT roster who is in none of the VAS files (new starter, wrong CB on the register): those drivers stay "not measured" with the reason, never 0.
- A VAS file that has not been uploaded at all for the month (e.g. no QA file yet): the driver says the file is missing.
- Leave, public holidays and Saturdays: the VAS rules already decide them (data-only days, excused leave) and apply unchanged.
- A VT agent who also has a VAS digest row (moved campaign): the VT card follows the Agent List's current campaign, as today.
- A previous business month: rebuilt with the same rule, so its QA, Talk Time and Attendance run to the month's last day (25 Nov) instead of stopping at 10 Nov.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: QA, Talk Time and Attendance on a VT agent's score MUST be computed from the VAS QA evaluations, dialler and attendance register over the business month **up to the newest day those files cover**, independent of the newest Vehicle Tracking upload.
- **FR-002**: Those three drivers MUST use the VAS card's own windows and rules (last five worked sessions; last five scheduled shifts; leave, holidays, Saturdays and QA rules unchanged) and the targets from the VAS rule book.
- **FR-003**: Target Achievement MUST count only worked sessions on days the Vehicle Tracking files cover; with none it MUST read "not measured" with the reason in words.
- **FR-004**: Fitment Rate and Conversion MUST stay on the Vehicle Tracking files; when those are behind, each MUST say so in words naming the newest VT upload date — never 0.
- **FR-005**: The score card MUST state the date the VAS-fed drivers run to and the date the VT-fed drivers run to (one date when they are the same).
- **FR-006**: An unmeasured driver MUST leave the score and the others MUST share its weight (existing rule); no driver may be scored from a missing file.
- **FR-007**: The leader's and campaign manager's views of a VT agent, and the VT reports, MUST show the same driver figures as the agent's card.
- **FR-008**: VAS agents' cards, digests and reports MUST be unchanged.
- **FR-009**: The current business month and the previous one MUST be republished with this rule.

### Key Entities

- **VAS-side window end**: the newest day the VAS register / dialler / QA files cover — decides how far QA, Talk Time and Attendance run.
- **VT-side window end**: the newest day the Vehicle Tracking files cover — decides how far sales, fitments, Target Achievement, Fitment Rate and Conversion run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the current business month, every rated VT agent with worked sessions in the VAS files shows a real Talk Time and Attendance figure on My Progress (today: 0 of 28; expected: every agent with register/dialler rows — at least 28).
- **SC-002**: Every rated VT agent with a QA evaluation on their last five worked sessions shows a real QA figure (the Today tiles already find QA for 28 of 34).
- **SC-003**: Zero drivers read 0 because a file is missing; every unmeasured driver gives its reason in words.
- **SC-004**: For a sample agent, each of QA, Talk Time and Attendance equals the figure computed by hand from the uploaded files with the VAS rules.
- **SC-005**: VAS agents' published figures are identical before and after.

## Assumptions

- The CB number is the join key; the investigation found it already matches (33–36 of 36 VT agents in November). No name or user-group matching is added.
- Sales and fitments for VT agents exist only in the Vehicle Tracking files; this feature does not try to derive them from VAS files. The owner's action to restore Fitment Rate, Target Achievement and Conversion is to upload the VT files from 11 Nov onward.
- Rebuilding the previous business month (FR-009) changes its QA, Talk Time and Attendance to cover the whole month; commission does not depend on the score, so no pay figure moves.
- Verification uses fictional agents locally and counts only (no names) on live data.
