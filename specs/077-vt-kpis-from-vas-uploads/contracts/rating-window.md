# Contract: the VT rating's two window ends

**Producer**: `VTEngine.model()` (`nicks_code/vt-engine.js`) given `opts.vas` from PULSE `vtVasInputs`.

**Consumers**: the VT digest (`kv:vt-digest`, `kv:vt-digest-cycle-*`) → Worker (passes rows through unchanged) → `agent/vt-view.js` (agent card, leader overlay, VT reports).

## Guarantees

1. `qa`, `talk`, `attendance` parts are computed from VAS rows with `d ≤ rating.window.vasTo`; `vasTo = min(vas.through, period.to)` when `vas.through` is set, else `period.asOf` (pre-077 behaviour, byte-for-byte).
2. `targetAch` counts only worked sessions with `d ≤ period.asOf`.
3. `fitRate`, `conv` unchanged in value.
4. An unmeasured part has `value: null`, `measured: false` and a non-empty `why`. No part is `measured: true` with a value derived from a missing file.
5. `rating.window = { from, to, vasTo, sessions }` — `to` is the VT end (unchanged meaning), `vasTo` new.
6. VAS digests, VAS state and the VAS agent answer are not touched.

## Example (fictional)

VT end 10 Nov, VAS files to 2 Dec, business month 26 Nov – 25 Dec:

```json
{ "window": { "from": "2026-11-26", "to": "2026-11-10", "vasTo": "2026-12-02", "sessions": ["2026-11-26","2026-11-27","2026-11-28","2026-12-01","2026-12-02"] },
  "parts": [
    { "k": "fitRate", "measured": false, "why": "waiting for the Vehicle Tracking uploads (newest 10 Nov)" },
    { "k": "targetAch", "measured": false, "why": "waiting for the Vehicle Tracking uploads (newest 10 Nov)" },
    { "k": "qa", "measured": true, "value": 91.2 },
    { "k": "talk", "measured": true, "value": 204.5 },
    { "k": "attendance", "measured": true, "value": 100 } ] }
```
