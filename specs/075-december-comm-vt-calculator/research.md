# Research — spec 075

## R1 · Does the VT book credit a fitted case to a VAS agent? (T002, 2026-12-01) → **No**

`model()` in `nicks_code/vt-engine.js` (L1175–1191) resolves every case's seller against
`ros = rosterFor(roster, cyc.key)`, which is the **VT roster** for the business month (`vt_roster_at()`,
migration-072). A seller who is not on a VT campaign has no `byCode` entry, so `code` is `null` and the case is only
counted in `unmatchedNames` (L1200). No published payload credits a VT fitment to a VAS agent's CB.

**Decision (spec FR-005, plan D5):** the R50-per-fitment count is a **what-if input** on the VAS Commission card and
in the stand-alone calculator. An empty count adds nothing and is labelled "not counted yet". T014 records this and
changes no engine code. Crediting VAS sellers would need the VT roster join widened to the whole Agent List; that is
a VT-module change with its own spec, not part of this one.

## R2 · How does the stand-alone calculator get deployed? (T003, 2026-12-01)

- **The source of record** is `agent/reference/original-index.tsx` in this repo, together with
  `original-m0.tsx`. It is current through November: Download/Upsell, Motor Warranty, `PREMIUM_FLOOR`.
- **The `budgetbloomers/comms-calc` repo** (TanStack Start app, `src/routes/index.tsx`, one commit dated 1 Sep 2026)
  is still at **September**. It was never updated by spec 040. So the live app (comms-calc-five.vercel.app) is
  deployed by copying the AgentOS file in, not from that repo's `main`.
- Deploy steps: see `quickstart.md`.
