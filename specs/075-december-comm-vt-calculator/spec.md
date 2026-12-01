# Feature Specification: December commission model (VAS) and a Vehicle Tracking commission calculator

**Feature Branch**: `claude/eloquent-keller-0v1dm6`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "update the vas calculator with this latest commstructure and secondly for the vehicle tracking I want you to build out their calculator just like how vas is but with the vt comm structure" — with `Matrix_Vas_Comm_Model_December26.xlsx` and `Matrix_VT_Comm_Model_December26.xlsx` (copied to `../reference/docs/`).

## What the workbooks say *(context for reviewers)*

**VAS — December vs November (the model now live, spec 040).** The workbook's VISIBLE sheets are the December model:
Month 1 Courtesy, Month 2 Courtesy, Exp Courtesy and Exp Cuddle. Their brackets, commission amounts, R89 average
premium and DD 20 are identical to November's, to the cent. The fifth sheet, "MatrixVAS **Nov26**_ Exp DownUp"
(Download/Upsell), is **hidden** and still named November, so it is not part of December. **The one new item is a
line on every sheet: "Paid Per Fitment — 50".** No Motor Warranty workbook came with December.

**Vehicle Tracking — new to the calculators.** Five sheets, and **all five are December's VT model**. The three
Predictive sheets are hidden in the file, but Aarav decided on 2026-12-01 to use them, so every Predictive agent is
covered. Every bracket reads SPD → FPD (SPD × fitment %) → Fitments (FPD × DD 20) → Comm.

| Plan | Fitment % | Brackets (SPD → Comm) |
|---|---|---|
| **Referrals · Exp** (visible) | 80 % | 2.5 → 40 fitments → R2,126.25 … 5 → 80 → R12,600 (7 rows) |
| **Digital · Exp** (visible) | 85 % | 5 → 85 fitments → R2,500 … 9 → 153 → R11,250 (7 rows) |
| Predictive · Month 1 (hidden in file, in force) | 70 % | 1.5 → R1,499.59 … 4 → R9,996 (9 rows) |
| Predictive · Month 2 (hidden in file, in force) | 80 % | 1.75 → R1,749.30 … 4 → R11,424 (8 rows) |
| Predictive · Exp (hidden in file, in force) | 80 % | 2 → R2,142 … 4 → R11,424 (7 rows) |

Each sheet also adjusts **total comm earnings**:

- **Insurance opt-in %** (all five plans): below 70 % → −20 %; 71–85 % → +5 %; 86–95 % → +7.5 %; 96–100 % → +10 %.
- **Referral %** (Referrals · Exp and Digital · Exp only; the Predictive sheets do not carry it): below 25 % → −20 %.
- **Average premium** (the three Predictive sheets and Referrals · Exp; not Digital): "If Average Premium is under
  R189 then 20% of total earnings will be deducted", so the total is paid at 80 %.

## Clarifications

### Session 2026-12-01

The user: "All the answers are in the comms structure." Every answer below is read from the two workbooks: which
sheets are visible, and the full text of every cell.

- Q: Which plans make up December's model? → A: For VAS, the visible sheets: Month 1, Month 2 and Exp Courtesy, and
  Exp Cuddle. The hidden "Nov26 Exp DownUp" sheet is November's and stays in November's model. For VT, all five
  sheets.
- Q: The three Predictive sheets are hidden. Should Predictive agents be paid on them? → A: Yes (Aarav, 2026-12-01:
  "use them"). Predictive Month 1, Month 2 and Exp are December plans, matched by tenure, so every Predictive agent
  sees a figure.
- Q: How are Scheduling agents (incl. the Senior Scheduler) handled? → A: They get their own calculator, built from
  the VT Scheduling workbook Aarav will send (it is not in this workbook; November's came separately). Until it
  arrives, a Scheduling agent's card says "Commission plan not loaded yet". It never shows another channel's figure.
  User Story 5.
- Q: Which tenures does each VT plan cover? → A: The sheet names say it (Aarav: "look at the comms structures for VT
  you will see the tenures"): Predictive_Month 1, Predictive_Month 2, Predictive_Exp, Referrals_Exp, Digital_Exp. A
  plan is a channel + tenure. Referrals and Digital exist for Exp agents only, so a Month 1 or Month 2 agent on
  Referrals or Digital has no sheet. Their card says so and is flagged for a team leader. They are not priced on the
  Exp sheet.
- Q: What does the average-premium line do? → A: The full cell reads "If Average Premium is under R189 then 20% of
  total earnings will be deducted". It is a 20 % deduction from total commission, on every sheet that carries it.
  Digital · Exp does not carry it.
- Q: What do the opt-in and referral adjustments apply to? → A: "based on total comm earnings". Each is a percentage
  of the commission before adjustments, and they add.
- Q: How is VT commission worked out between brackets? → A: The VT sheets have exactly the VAS sheets' shape: a
  ladder of thresholds, each with a fixed commission amount and no formula. The request was "just like how VAS is",
  and VAS pays pro-rata at the reached bracket's rate (`commissionFor`). So VT does the same with fitments in place
  of premium.
- Q: What does "Paid Per Fitment — 50" pay a VAS agent? → A: Exactly what it says: R50 for each fitment credited to
  the agent, added to their projected VAS commission as its own line. It is read from the workbook, not typed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - VAS agents see December's model (Priority: P1)

A VAS agent opens Projected Commission in Agent Analytics in December, or opens the stand-alone commission
calculator. Both say "December 2026" and price their month on December's brackets. Any figure from an earlier month
still shows what that month paid.

**Why this priority**: It is the monthly upkeep the floor depends on, and it is the smallest change. The brackets
match November, so the risk is in the labelling, the month pinning and the new per-fitment line, not in the maths.

**Independent Test**: Load the December workbook through the generator. Every December bracket matches the workbook
to the cent. A November agent-month shows exactly the commission it showed before the change.

**Acceptance Scenarios**:

1. **Given** the December workbook, **When** the commission model is regenerated, **Then** every plan's brackets
   equal the workbook's rows to the cent, and the model is labelled December 2026 with 20 dialling days.
2. **Given** an agent viewing November in Agent Analytics, **When** the December model is live, **Then** their
   November projected commission is unchanged.
3. **Given** the stand-alone calculator, **When** an agent picks any VAS plan and enters the same premium as in
   Agent Analytics, **Then** both show the same commission.
4. **Given** the new "Paid Per Fitment — R50" line, **When** a VAS agent views their commission, **Then** it is
   applied as decided in FR-005.

---

### User Story 2 - A Vehicle Tracking agent sees their projected commission (Priority: P1)

A VT agent opens Agent Analytics. Today Projected Commission is hidden for them ("VT has its own comm workbooks,
not built"). December's model covers Predictive (by tenure), Referral and Digital agents. Scheduling follows in User Story 5. After this change they see a VT commission card:
- their plan (channel and tenure);
- their fitments this month, from the VT data they are already scored on;
- the bracket they are in and the next one;
- their projected commission before and after the adjustments.

**Why this priority**: It is the new capability asked for. VT agents are the only sellers with no view of what their
month is worth.

**Independent Test**: Use a fictional VT agent with known fitments, channel and tenure. The card shows the plan,
bracket and commission the workbook gives for those fitments, to the cent.

**Acceptance Scenarios**:

1. **Given** a Referral agent projected to 40 fitments this month, **When** they open the card, **Then** it names
   their plan (Referrals · Exp) and bracket (SPD 2.5, 40 fitments) and shows the workbook's commission for it,
   R2,126.25, worked out as in FR-008.
2. **Given** an agent whose fitments fall between two brackets, **When** they open the card, **Then** it shows how
   many more fitments reach the next bracket and what that bracket pays.
3. **Given** an agent below the first bracket, **When** they open the card, **Then** it shows R0 and the fitments
   needed to reach the first bracket. It never shows a negative or invented figure.
4. **Given** an agent's opt-in % (and referral % on the Referrals and Digital plans) and average premium,
   **When** these are entered, **Then** the card applies each sheet adjustment to the total and names every
   adjustment it applied.

---

### User Story 3 - Anyone can try the VT plans in the stand-alone calculator (Priority: P2)

A VT agent, team leader or manager opens the stand-alone commission calculator and finds the VT plans (Referrals ·
Exp, Digital · Exp, and Predictive Month 1 / Month 2 / Exp) next to the VAS ones. They enter SPD or fitments, opt-in %, referral % and average premium, and see the commission the
workbook gives.

**Why this priority**: The stand-alone calculator is how the floor checks "what if". Leaving VT out of it while
adding it to Agent Analytics would give the two calculators different answers.

**Independent Test**: For every VT plan and each bracket, enter the bracket's fitments with no adjustments. The
calculator shows that bracket's commission to the cent. With adjustments, the total moves by exactly the sheet's
percentage.

**Acceptance Scenarios**:

1. **Given** Referrals · Exp at 48 fitments with opt-in 90 % and referral 30 %, **When** calculated, **Then** the
   commission is the 48-fitment bracket (R5,024.25) × 1.075 (opt-in 86–95 %), with no referral deduction.
2. **Given** Digital · Exp at 85 fitments with opt-in 65 %, **When** calculated, **Then** the commission is
   R2,500 × 0.8, and no average-premium rule applies (the Digital sheet has none).
3. **Given** the same inputs, **When** entered in the stand-alone calculator and in Agent Analytics, **Then** both
   give the same figure.

---

### User Story 4 - Team leaders see their VT agents' projected commission (Priority: P3)

A VT team leader opens an agent's VT card and sees the same projected commission the agent sees.

**Why this priority**: It is useful, but the agent's own view and the stand-alone calculator come first.

**Independent Test**: The team leader's view of a VT agent shows the same commission figure as that agent's own
view.

**Acceptance Scenarios**:

1. **Given** a VT team leader viewing one of their agents, **When** the card renders, **Then** the projected
   commission equals the agent's own.

---

### User Story 5 - Scheduling agents see their commission (Priority: P3, waits on a workbook)

A Scheduling agent or Senior Scheduler opens Agent Analytics and sees a commission card built from the VT Scheduling
workbook, the same way the selling channels do.

**Why this priority**: Scheduling has its own workbook, which has not been supplied yet. Until it arrives the card
says so.

**Independent Test**: Before the workbook, every Scheduling agent's card reads "Commission plan not loaded yet".
After it is built, each Scheduling bracket equals the workbook to the cent.

**Acceptance Scenarios**:

1. **Given** no Scheduling workbook, **When** a Scheduling agent opens the card, **Then** it says "Commission plan
   not loaded yet" and shows no figure.
2. **Given** the Scheduling workbook is supplied, **When** the model is generated, **Then** its brackets equal the
   workbook's to the cent and the agent sees their projection.

---

### Edge Cases

- **Opt-in % on a band boundary.** The sheet lists "< 70 %", "71 % – 85 %", "86 % – 95 %" and "96 % – 100 %",
  which leaves gaps at 70–71 %, 85–86 % and 95–96 %. The calculator must place every value in exactly one band. See
  Assumptions.
- **No opt-in, referral or premium figure.** No VT file carries them, so they may be missing. A missing value is
  never read as 0 % and never triggers the −20 %. The card shows the commission before that adjustment and says it
  is not yet applied.
- **Adjustments together.** For example, opt-in +7.5 % and premium −20 %. See Assumptions for how they combine.
- **Scheduling before its workbook arrives**, or an unknown channel. The agent sees "Commission plan not loaded
  yet" (Scheduling) or "No commission plan for your channel" (unknown), never another channel's figure.
- **Tenure.** A plan is a channel + tenure, exactly as the sheets are named. A Month 1 or Month 2 agent on Referrals
  or Digital has no sheet. Their card reads "No commission plan for Month 1 on Referrals in the December workbook"
  and the case is flagged in the team leader's view, never priced on the Exp sheet.
- **An agent whose tenure is not on the roster**, on Predictive. Their card says the tenure is unknown and shows no
  figure, because guessing a tenure would guess the bracket ladder.
- **Download/Upsell agents in December.** Their sheet is hidden and still November's. A December agent on that plan
  sees "No December plan in the workbook", while November keeps paying them on November's sheet.
- **Month boundary.** The VT month is the business month (26th → 25th, spec 071); the VAS month is the calendar
  month. Each calculator uses its own month, and a December figure is never priced on November's model (or the
  reverse).
- **Fitments above the top bracket.** The calculator continues at the top bracket's rate (FR-008), exactly as VAS does.

## Requirements *(mandatory)*

### Functional Requirements

**VAS — December model**

- **FR-001**: The VAS commission model MUST be regenerated from the December workbook's VISIBLE sheets (M1, M2, Exp
  Courtesy, Exp Cuddle). Every bracket MUST equal the workbook's row to the cent, and no value may be retyped by hand.
  A hidden sheet is never part of the month's model.
- **FR-002**: The model MUST be labelled December 2026 with 20 dialling days, in Agent Analytics, PULSE and the
  stand-alone calculator.
- **FR-003**: November (and every earlier month) MUST keep the model in force for it. The December change must not
  move a single figure for an earlier month.
- **FR-004**: Motor Warranty MUST carry forward November's plans unchanged, because no December Motor Warranty
  workbook was supplied.
- **FR-005**: The "Paid Per Fitment — R50" line MUST add R50 × the fitments credited to the VAS agent to their
  projected VAS commission, shown as its own line. The R50 is read from the workbook. Where the data credits the
  agent with fitments (a fitted Vehicle Tracking case with the VAS agent as its seller), that count is used. Where no
  data source credits them, the agent may enter a count as a what-if, and a missing count adds nothing and is
  labelled "not counted yet".
- **FR-006**: The Agent Analytics Commission view and the stand-alone calculator MUST give the same VAS commission
  for the same plan and inputs.

**Vehicle Tracking — new calculator**

- **FR-007**: The VT plans MUST be generated from ALL the VT workbook's sheets (December: Predictive Month 1 /
  Month 2 / Exp, Referrals · Exp, Digital · Exp; hidden or not, Aarav 2026-12-01), with every bracket's SPD, FPD,
  fitments and commission equal to the workbook to the cent, and fitment % and DD taken from the sheet.
- **FR-008**: Commission MUST be computed the VAS way (see Clarifications), with fitments in place of premium: find the highest bracket whose fitments the agent's projected fitments reach, and pay
  projected fitments × that bracket's commission ÷ its fitments. Below the first bracket it pays R0. Above the top
  bracket it continues at the top bracket's rate. Like VAS, the projection is the month-to-date figure per worked
  day × the plan's dialling days.
- **FR-009**: The calculator MUST apply each sheet's own adjustments to total comm earnings, as that sheet lists
  them: insurance opt-in % on all five December plans; referral % on Referrals · Exp and Digital · Exp; and "under
  R189 … 20% … deducted" on the three Predictive plans and Referrals · Exp (not Digital · Exp). It MUST name each adjustment it applied.
- **FR-010**: Agent Analytics MUST show a VT agent their own VT projected commission:
  - plan, fitments month to date, the bracket reached and the next bracket;
  - commission before and after adjustments.

  It replaces today's hidden Projected Commission for VT agents. Fitments, channel and tenure MUST come from the VT
  data the agent is already scored on (business month to date), never recomputed on the page.
- **FR-011**: Opt-in %, referral % and average premium are not in any VT file. The agent MUST be able to enter them
  as what-if values. Values left empty MUST leave their adjustment unapplied, and the card MUST say so. An empty
  value is never treated as zero.
- **FR-012**: The stand-alone commission calculator MUST offer the month's VT plans next to the VAS plans, with inputs
  for SPD or fitments, opt-in %, referral % and average premium, and MUST give the same figure as Agent Analytics
  for the same inputs.
- **FR-013**: A VT team leader viewing one of their agents MUST see the same VT projected commission as the agent.
- **FR-014**: Each VT agent MUST be matched to the sheet whose channel AND tenure equal their roster sub-campaign and
  tenure (December: Predictive Month 1 / Month 2 / Exp, Referrals Exp, Digital Exp). No other mapping is allowed; a
  channel + tenure with no sheet is "no plan", with the reason named. A Scheduling agent waits for the
  Scheduling model (FR-018). An agent with no plan MUST see why, not a figure.
- **FR-018**: Scheduling agents (incl. Senior Scheduler) MUST get a commission calculator built from the VT
  Scheduling workbook when Aarav supplies it, under the same rules (generated, never retyped; a month prices on its
  own model). Until then their card says "Commission plan not loaded yet".
- **FR-015**: VT commission MUST NOT change any VAS figure, any VT score, or the VAS commission of a non-VT agent.
  Commission is shown, never scored.
- **FR-016**: Every commission figure on every surface MUST be labelled a projection: what the workbook would pay
  on the figures so far, not a payslip.

**Both**

- **FR-017**: The commission rule book MUST record each model with its month, source workbook and a dated change
  entry. A guard MUST fail if any calculator's brackets differ from the rule book, or the rule book from the
  workbook.

### Key Entities

- **Commission model (per month)**: version (YYYY-MM), dialling days, source workbook, plans. A month always prices
  on its own model.
- **VAS plan**: name, average premium, brackets (premium ex VAT → commission).
- **VT plan**: channel (Predictive, Referral, Digital; Scheduling when its workbook arrives), tenure (Month 1,
  Month 2, Exp), fitment %, DD, brackets
  (SPD → FPD → fitments → commission), and the adjustments that apply to it.
- **Adjustment**: input (opt-in %, referral %, average premium), its bands, and each band's effect on total comm
  earnings (−20 %, +5 %, +7.5 %, +10 %).
- **Projected commission (per agent, per month)**: plan, measure (premium for VAS, fitments for VT), bracket reached,
  next bracket, commission before adjustments, each adjustment applied, commission after.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every VAS and VT bracket in every calculator equals its workbook row to the cent (0 differences across
  December's 4 VAS and 5 VT plans). The hidden VAS Download/Upsell sheet is not in December's VAS model.
- **SC-004b**: Every VT agent whose channel + tenure has a sheet sees a projected commission figure. Every other
  agent sees the named reason (no sheet for that tenure, tenure unknown, or Scheduling not loaded yet). Every Scheduling agent sees "Commission plan not loaded yet" until the Scheduling workbook is built.
- **SC-002**: For every month before December, every agent's projected commission is identical before and after the
  change (0 changed figures).
- **SC-003**: For a grid covering every plan, every bracket and fitments or premium between brackets, Agent
  Analytics and the stand-alone calculator give identical commission (0 mismatches).
- **SC-004**: Every VT agent with a selling plan sees a VT projected commission card the first time they open Agent
  Analytics after release, and no VT agent sees the VAS commission card.
- **SC-005**: A VT agent can find the fitments needed for their next bracket in under 10 seconds.
- **SC-006**: No VAS figure, VAS score or VT score changes as a result of this feature (0 changes across the
  published digests).

## Assumptions

- **Adjustments add.** When several apply, each is a percentage of total comm earnings before any adjustment (the
  sheets' "based on total comm earnings"), and they add. For example, +7.5 % and −20 % gives × 0.875.
- **Opt-in bands have no gaps.** Below 70 % → −20 %; 70 % to 85 % → +5 %; above 85 % to 95 % → +7.5 %; above 95 % →
  +10 %. The sheet's printed gaps (70–71, 85–86, 95–96) are closed upward in favour of the agent.
- **Referral %** is the agent's referral rate, as the referral team already reports it. Below 25 % → −20 %;
  otherwise no change.
- **Cents.** Every bracket is stored to the cent, the rule spec 040 set for VAS. Four Predictive Month 1 commission
  cells carry formula fractions (e.g. R1,499.5874…), which round to R1,499.59, R2,811.38, R4,529.44 and R8,090.51.
- **Tenure** comes from the agent's roster tenure group (Month 1 / Month 2 / Exp), the same groups the VT rule book
  already keys targets by. A later workbook that adds, say, Referrals_Month 1 is picked up automatically, because the
  match is by sheet name.
- **R50 per fitment source.** The VT book records the seller of each fitted case. A VAS agent named as a seller is
  credited with that fitment, through the same CB-number join every other source uses (non-negotiable 7). Nothing
  is credited by name guessing.
- **DD 20 as given.** December 2026 has 21 weekdays once 16 and 25 December are excluded. The workbook's DD of 20 is
  used exactly as given for the brackets, and no holiday is invented to make the calendar match. Over the 26 Nov →
  25 Dec business month the count is exactly 20.
- **Surfaces.** The same places as the VAS calculator: Agent Analytics (agent and team-leader views), PULSE's
  commission model, and the stand-alone calculator app (comms-calc). Its source stays the single file spec 040
  made the source for both.
- **No new data feed.** VT fitments, channel and tenure come from the published VT digest (spec 071/074). Opt-in %,
  referral % and average premium are what-if inputs until a file carries them.
- **Labelling.** Commission is a projection on every surface (constitution I: the engine decides, the page paints).
  It is not payroll.
