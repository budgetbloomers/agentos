# Data Model: Health Alerts Breakdown

## Alert (stored in `kv:health-alerts` → `value.data`, JSON)
| Field | Type | Rule |
|-------|------|------|
| id | string | unchanged |
| severity | 'critical' \| 'warning' | unchanged |
| message | string | unchanged |
| since | string | unchanged (timestamp or tag) |
| firstSeen | ISO string | NEW — carried from the previous value while the id stays active; reset when it returns |
| snoozable | boolean | NEW — `SNOOZABLE.has(id)` (and never for NEVER_SNOOZE) |

Envelope: `{ alerts[], checked_at, cadence[] }` — unchanged.

## Snooze (stored in `kv:health-snoozes` → `value.data`, JSON object keyed by alert id)
| Field | Type | Rule |
|-------|------|------|
| by | string | the recipient's username, from the session (never the body) |
| at | ISO string | when set |
| until | ISO string | 23:59:59 SAST of `at`'s SAST day |

State: none → snoozed (POST) → expired (until passed; pruned on next write) or cleared (POST undo).
Only for `snoozable` ids. The alert itself still clears only when its condition ends.

## Recipient read (GET, merged by the Worker)
Each alert gains `snoozed: {by, until}` when an unexpired snooze exists for its id. Non-recipients: unchanged
(`alerts: []`).
