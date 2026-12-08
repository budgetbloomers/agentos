# Contract: VT digest fields (engine → Worker → page)

The Worker serves rows as published (`/api/portal/overview` for the agent, `/api/portal/vt/agent` for a TL or CM). It adds nothing and derives nothing.

```json
{
  "sheetAvg": { "VT_DIGITAL_EXP": { "n": 22, "fitDone": 24.1 } },
  "vtComm": {
    "dd": 20,
    "projection": "workbook-spd",
    "fitRate": { "VT_DIGITAL_EXP": 0.85 },
    "brackets": { "VT_DIGITAL_EXP": [ { "spd": 5, "fitments": 85, "comm": 2500 } ] }
  },
  "agents": [
    { "code": "CB…", "commPlan": "VT_DIGITAL_EXP", "tlCode": "…",
      "mtd": { "spd": 4.75, "current": 38, "workingDays": 8, "fitDone": 22 },
      "position": { "team": { "pos": 11, "n": 22 }, "floor": { "pos": 14, "n": 28 }, "basis": "fitDone" },
      "positionWhy": null }
  ]
}
```

Guarantees:
- `position` is null when `positionWhy` is set.
- The top `n` of `floor` equals the number of rows with a non-null `commPlan`.
