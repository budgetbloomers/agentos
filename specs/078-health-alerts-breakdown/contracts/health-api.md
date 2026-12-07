# Contract: health alerts

## GET /api/kv?key=health-alerts (existing; recipients' answer extended)
Headers: `Authorization: Bearer <session>`, `X-Cbx-Client: v5`.
200 recipient: `{ alerts: [{id, severity, message, since, firstSeen, snoozable, snoozed?: {by, until}}], checked_at, cadence }`
200 non-recipient: `{ alerts: [], checked_at, cadence, recipients_only: true }` (unchanged)

## POST /api/health/snooze (new)
Body: `{ "id": "<alert id>" }` to snooze, `{ "id": "<alert id>", "undo": true }` to clear.
- 200 `{ ok: true, snoozes: {...} }` — the stored state after the write
- 400 `{ error }` — id missing/invalid
- 403 `{ error: "Not permitted." }` — not a health recipient
- 409 `{ error: "This alert cannot be snoozed: <reason>" }` — id not snoozable (outage alerts, unknown ids)
- 409 `{ error: "changed", snoozes }` — compare-and-set lost; client repaints from `snoozes`
Snoozing an id that is not currently active is allowed (it may be about to fire) but expires the same day.

## Banner (both apps, painted only)
- Headline + colour come from the first NON-snoozed alert (critical first); all snoozed → amber "N snoozed".
- Click opens the list: every alert, critical first, with severity, message, "active since <SAST> (<duration>)",
  and Snooze / Unsnooze where `snoozable`; snoozed rows grey with "snoozed by <who> until <time>".
- Never covers page content (keeps the 25 Nov padding rule).
