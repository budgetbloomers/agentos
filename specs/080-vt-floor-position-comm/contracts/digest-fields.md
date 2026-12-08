# Contract: VT digest fields (engine → Worker → page)

The Worker serves rows as published (`/api/portal/overview` for the agent, `/api/portal/vt/agent` for a TL or CM). It adds nothing and derives nothing. Its `frame()` in `worker/src/vt.mjs` is an ALLOW-LIST: `sheetAvg` had to be added to it (found at implementation, analysis I2), or the page would never receive it.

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
      "mtd": { "spd": 4.75, "current": 38, "workingDays": 8, "workedDays": 7, "daysOff": 1, "commSpd": 5.43, "fitDone": 22 },
      "position": { "team": { "pos": 11, "n": 22 }, "floor": { "pos": 14, "n": 28 }, "basis": "fitDone", "trend": { "dir": "up", "pct": 0.12 } },
      "positionWhy": null }
  ]
}
```

Guarantees:
- `position` is null when `positionWhy` is set: `'scheduling'` (Scheduling sub-campaign), `'nosheet'` (a seller with no commission sheet, e.g. no sub-campaign on the Agent List) or `'empty'` (no in-play sale on the floor this business month).
- `position.trend` is null until two weeks with a working day exist; `dir` is up/down/flat at the rule book's `position.trendBand` (7 %, as VAS).
- `mtd.commSpd` = `current ÷ workedDays`, where `workedDays` = `workingDays − daysOff` and `daysOff` counts working days the attendance register shows with no activity (rule `commission.spdDays = worked`). `daysOff` is null without a register. The calculator reads these; scoring keeps `mtd.spd`.
- The top `n` of `floor` equals the number of rows with a non-null `commPlan`.
