# Feature Specification: Health Alerts Breakdown

**Feature Branch**: `ccr-04debbd5-mvcshc`
**Created**: 2026-12-07
**Status**: Draft
## Clarifications

### Session 2026-12-07

- Q: How is the live alert list obtained? → A: Live access — allow the alert feed's host for this
  cloud environment and store a recipient's sign-in token as a network secret.
- Q: Can a red alert be snoozed? → A: Routine alerts can be snoozed for the rest of the day; outages never.
- Q: Scope? → A: All three — list every alert, a breakdown of each live one, fix false alarms with a guard.

**Input**: User description: "There are a lot of red alerts showing on my VAS tab and Vehicle Tracking tab that
are persistent — please break down each one and investigate."

Investigation so far: [alert-catalogue.md](./alert-catalogue.md) lists every alert the system can raise, what
makes it red, and what clears it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every active alert, not just the first (Priority: P1)

An alert recipient (Aarav, Nick, Barry) sees a red banner at the bottom of every page. Today it shows only the
first alert and "(+N more)"; the other alerts cannot be read anywhere. The recipient opens the banner and sees
every active alert: its severity, what it means in plain words, since when it has been active, and the one
action that clears it.

**Why this priority**: Without seeing all alerts, nothing else can be investigated or fixed — this is the
user's actual complaint.

**Independent Test**: With three active alerts (one critical, two warnings), a recipient can read all three,
each with its "since" time and clearing action, from any page of VAS Analytics or Vehicle Tracking.

**Acceptance Scenarios**:

1. **Given** 4 active alerts, **When** the recipient opens the banner, **Then** all 4 are listed, critical first.
2. **Given** an alert has been active for 3 days, **When** it is listed, **Then** it shows "active since" with
   the date and how long, so a persistent alert is obvious.
3. **Given** no active alerts, **When** any page loads, **Then** no banner shows.

---

### User Story 2 - A breakdown of each alert currently showing (Priority: P1)

For every alert that is live today, the recipient gets an investigation write-up: what triggered it, whether it
is a real problem or a false alarm, the root cause, and who must act (a person uploading a file, a setting, or a
code fix).

**Why this priority**: This is the explicit request ("break down each one and investigate").

**Independent Test**: Each live alert has a written finding with a verdict (real / false alarm / by design) and
an owner.

**Acceptance Scenarios**:

1. **Given** the live list of alerts, **When** the investigation is done, **Then** every alert has a verdict,
   cause and next action.
2. **Given** an alert is a false alarm caused by a code defect, **When** it is fixed, **Then** it clears on the
   next ten-minute check and a guard proves it does not return for the same condition.

---

### User Story 3 - Red means "act now", not "a file is a day late" (Priority: P2)

Alerts that only need a routine upload or entry (e.g. a VT file not yet uploaded, next month's budgets) do not
keep the whole banner red for days when the responsible person already knows: a recipient may snooze a
ROUTINE alert ("file late", "budgets missing") for the rest of the day; it returns the next day if still
unfixed. Outage-class alerts can never be snoozed.

**Why this priority**: Reduces alarm fatigue, but must never hide a real outage.

**Independent Test**: A routine "file late" alert can be handled per the chosen rule while an outage alert
(saves failing, runner silent) always stays red.

**Acceptance Scenarios**:

1. **Given** an outage-class alert (saves failing, uploads not persisting, runner silent), **When** any action is
   taken on the banner, **Then** it stays visible and red until the condition clears.

### Edge Cases

- An alert clears and returns within the hour — "active since" must restart, not show the old date.
- More alerts than fit on screen — the list scrolls; the bottom banner never covers page content (25 Nov fix).
- A recipient on a phone — the list is readable without horizontal scrolling.
- Non-recipients (agents, team leaders) never see alerts (unchanged).
- The alert feed cannot be read (network) — no banner, no error popup (unchanged).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The banner MUST let a recipient read every active alert, not only the first.
- **FR-002**: Each listed alert MUST show severity, plain-language message, "active since" (date and duration)
  and the action that clears it.
- **FR-003**: Critical alerts MUST be listed first; the banner colour rule stays (red only when a critical alert
  is active).
- **FR-004**: The system MUST record when each alert first became active, so persistence can be shown.
- **FR-005**: Every alert live at investigation time MUST receive a written finding: verdict (real / false alarm /
  by design), cause, owner and next action, stored with this spec.
- **FR-006**: Any alert found to be a false alarm from a defect MUST be fixed with a guard that reproduces the
  false condition first.
- **FR-007**: Outage-class alerts (uploads-not-persisting, saves-failing, runner-silent, verification-failed)
  MUST NOT be hideable by any user action.
- **FR-008**: Alerts MUST remain visible only to the existing health recipients.
- **FR-009**: The investigation MUST read the LIVE alert list directly (the cloud session is given network
  access to the alert feed and a recipient's sign-in token for it), not a description of the banner.
- **FR-010**: A recipient MUST be able to snooze a routine alert (source-stale, vt-upload-gap,
  vt-schedulers-stale, vt-budget-missing, referrals-slot-missed, coaching-stale and other "late" warnings)
  until the end of the SAST day; the snooze ends automatically and the alert returns if still active. A
  snoozed alert stays listed (greyed, "snoozed by <who> until <time>") — only the banner colour and headline
  ignore it. Snoozes are shared across the recipients and recorded (who, when, which alert).

### Key Entities

- **Alert**: id, severity (critical / warning), message, first-active time, clearing action, recipients.
- **Finding**: alert id, verdict, cause, owner, next action, date investigated.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A recipient can read 100% of active alerts from any page in under 10 seconds (one click).
- **SC-002**: 100% of alerts live on the investigation date have a written finding with a verdict and owner.
- **SC-003**: Every false-alarm alert found is gone within one ten-minute check after its fix, and stays gone.
- **SC-004**: Days per week with a red banner fall, with no outage going unseen.

## Assumptions

- "VAS tab" and "Vehicle Tracking tab" show the same suite-wide banner (it is one banner on every page), so
  this is one alert list, not two.
- "Red alerts" means the bottom health banner, not a page's own rule-check (V01–V26) results or the unsaved-work
  banner at the top.
- The alert conditions and wording stay as defined in the catalogue unless a finding shows a defect.
- Fixing a real problem behind an alert (e.g. uploading a missing file, entering budgets) is a human action this
  feature reports, not automates.
