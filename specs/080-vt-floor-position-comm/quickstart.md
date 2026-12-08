# Quickstart: validating spec 080

Prerequisites:
- `nicks_code/diagnostics/node_modules` (run `npm ci` there);
- `node tools/prepare-site.js` (builds `site/agent/`).

1. **Positions**: `node nicks_code/diagnostics/verify-vt-position.mjs`. It fails on today's build and passes after.
   - Ties share a position.
   - Schedulers have none and don't count in `n`.
   - Team and floor sizes are right.
   - The boxes appear on Today and Projected Commission.
   - The Where-you-stand card compares with the agent's sheet.
   - A VAS agent's page is unchanged.
2. **Calculator**: `node nicks_code/diagnostics/verify-vt-portal.mjs`, §B3b.
   - A Digital agent with 4.75 SPD reads FPD 4.04 → 80.75 fitments → R0, and 5.17 sales a day for the remaining 12 days (0.42 more than now) to bracket 1 (`verify-vt-position` §C).
   - Every ladder row's SPD, fitments and commission equals the model.
3. **Drift**: `node nicks_code/diagnostics/verify-vt-rules.mjs`, then `verify-comm-model.mjs` (§8 needs the workbook from `../reference/docs`, so run it on the office machine).
4. **VAS untouched**: `node nicks_code/diagnostics/verify-vt-vas-golden.mjs`.
5. **Live check** (staff sign-in): `node tools/digest-republish.mjs --vt-dump=<dir>` (dry run).
   - Every seller has a position.
   - `sheetAvg` covers the 5 sheets.
   - Each agent's projection equals SPD × fitRate × 20.

## Baseline before spec 080 (T001, 2026-12-08)

`verify-vt-portal` 248 · `verify-vt-rules` 78 · `verify-vt-today` 73 · `verify-vt-digest` 142 · `verify-vt-vas-golden` 32 · `verify-vt-engine` 198 · `verify-vt-rating` 68 — all passing. `verify-comm-model` needs the commission workbook (not in the cloud container) and runs on the owner's machine.
