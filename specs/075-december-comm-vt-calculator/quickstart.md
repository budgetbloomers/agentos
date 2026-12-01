# Quickstart — spec 075

## Regenerate a month's model from the workbooks
1. Put the workbooks in `../reference/docs/` under the generator's names (plan.md D6):
   - `Matrix Vas Comm Model_<Mon>26.xlsx`
   - `Matrix VT Comm Model_<Mon>26.xlsx`
2. `npm --prefix nicks_code/diagnostics install` (needed once, for `xlsx`).
3. `node tools/gen-comm-model.mjs December26` prints the VAS brackets in the PULSE `COMM_RULES` shape and the app
   `BRACKETS` shape, plus `perFitment`.
4. `node tools/gen-comm-model.mjs December26 --vt` prints the VT rule-book block
   (`commission.models['2026-12']`).
5. Paste each output into its file, then run:
   - `node nicks_code/diagnostics/verify-comm-model.mjs`
   - `node nicks_code/diagnostics/verify-vt-rules.mjs`
   - `node nicks_code/diagnostics/verify-vt-comm.mjs`
   - `node nicks_code/diagnostics/verify-agent-analytics.mjs`

## Deploy the stand-alone calculator (comms-calc)
1. Copy the two source files into the app repo:
   - `agent/reference/original-index.tsx` → `budgetbloomers/comms-calc` `src/routes/index.tsx`
   - `agent/reference/original-m0.tsx` → `src/routes/m0.tsx`
2. `npm ci && npm run build` in the app repo, then deploy the build the way the live app is hosted
   (comms-calc-five.vercel.app; whoever holds that Vercel project deploys it).
3. Check that the page header reads "December 2026" and the picker offers the Vehicle Tracking plans.
