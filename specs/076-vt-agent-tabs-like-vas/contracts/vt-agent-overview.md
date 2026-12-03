# Contract: VT agent overview gains `links` and `coaching`

**Route**: `GET /api/portal/overview` (no `month`), role `agent`, CB on the live VT digest.

**Before (spec 075)**: body = `agentBody(...)` — no `links`, no `coaching`.

**After (spec 076)**: body = the same object plus

```json
{
  "links":    [{ "title": "…", "sub": "…", "url": "https://…", "shot": "data:image/jpeg;base64,…" }],
  "coaching": { "windowDays": 90, "cx": { }, "agents": [{ "code": "CB9101", "name": "…", "count": 0, "sessions": [], "themes": [] }] }
}
```

Guarantees:
1. `coaching.agents` holds exactly one row, the caller's own CB — never a colleague (isolation test).
2. `links` is identical to what a VAS agent receives at the same moment.
3. A Coaching Hub failure gives `coaching.error`; status stays 200 and the rest of the body is unchanged.
4. VAS agents, team leaders and campaign managers: response byte-identical to before (`verify-vt-vas-golden`).
5. `/api/portal/vt/overview?cycle=…` is unchanged.
