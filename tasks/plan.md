# Implementation Plan: Coaching Hub documents — Chatterbox logo and footer, as printed on the source documents

Source: Aarav, 2026-12-01 — "for the coaching hub on the agentos the form, customize the color scheme to these colors,
exactly how it is on the docs and excel", with four source files:
`The Chatterbox - QA Coaching Document.docx`, `Formal_Coaching_Form.docx`, `Informal_Coaching.docx`, `Coaching_Scorecard_v1.xlsx`.

**Code lives in `budgetbloomers/coaching-hub`** (the Hub that Agent Analytics frames under `?theme=agentos`, CLAUDE.md
"frame-src" / Spec Kit 033 and 035). Nothing in this repo (agentos) changes. Work on a new Hub branch off `main`
(`75f6d1c`); Nick deploys the Hub (Vercel).

## Overview

The colour scheme is **already done and live** (Aarav confirmed 2026-12-01). Hub commit `75f6d1c` (2026-11-23) read the
same four files and gave the document card (`.cb-doc` in FormLayout / ViewLayout, so form, view and PDF) their exact
palette: Calibri, navy `#1B2A49` title band and labels, gold `#C9A227` rules, pale `#EEF1F7` / `#F3F5F9` cells,
`#C9CFDD` lines, and the scorecard's gold call row and pale-gold `#FBF3D5` score cells. The values re-extracted from the
uploads on 2026-12-01 are identical.

What is still NOT as on the documents is the **header logo and the footer**, which that commit left out on purpose
"until Nick decides" (comment in `FormLayout.tsx:56` and `ViewLayout.tsx:57`). Aarav decided 2026-12-01: use both as the
documents print them. That is this plan.

| Source document | Hub form / view | Logo in the source | Footer in the source (verbatim) |
|---|---|---|---|
| QA Coaching Document | `QaCoachingDocumentForm` / `View` | CHATTERBOX, 601×135 px PNG, printed 3.125 in wide (300 px) | `Panimax Solutions (Pty) Ltd (t/a The ChatterBox) • Reg. No. 2025/542911/07 • 5 Canegate Road, Holwood Park, Umhlanga Ridge, uMhlanga, Durban` |
| Formal Coaching | `FormalCoachingForm` / `View` | CHATTERBOX, 601×135 px, printed 3.5 in wide (336 px) | `Panimax Solutions (Pty) Ltd (t/a The ChatterBox) • Reg. No. 2025/542911/07 • 5 Canegate Road 1 Holwood Park Umhlanga Ridge, uMhlanga, Durban, 4019, South Africa` |
| Informal Coaching | `InformalCoachingForm` / `View` | same as Formal | same as Formal |
| Coaching Scorecard (xlsx) | `QualityCoachingForm` / `View` | none | none |

The Hub shows today: no logo under `?theme=agentos` (ThroughBalls hidden, Nick 2026-10-13), the ThroughBalls logo at the
plain address, and `… t/a The ChatterBox • Reg. No. … • 203 Sunford Drive, Phoenix, South Africa` on every document.

## Architecture decisions

- **Per-document branding, opt-in.** FormLayout and ViewLayout take an optional `brand` prop
  (`{ logo: "chatterbox", logoWidthPx, footer }`). Without it they render exactly as today, so Group Coaching, Lead
  Management, Quality Assurance and the KPI forms (Aarav: leave them) are byte-for-byte unchanged.
- **One file holds the four brand records** (`src/data/docBranding.ts`), footer strings copied verbatim from the
  sources, including their differences (the QA document's shorter address). "Exactly as on the docs" means not
  normalising them into one string.
- **The Chatterbox logo shows at every address** on these four documents. They are Chatterbox documents; Nick's
  2026-10-13 rule removed the *ThroughBalls* logo under the AgentOS theme, which stays removed. The app chrome
  (sidebar, buttons, page) is untouched: Aarav chose "forms only".
- **Logo asset:** the lossless PNG from the QA document (`word/media/image1.png`, 601×135), saved as
  `public/chatterbox-logo.png`. It is same-origin, so `html2canvas` puts it in the PDF without tainting the canvas.
  Width follows the source: 3.125 in → 300 px (QA) and 3.5 in → 336 px (Formal, Informal), at 96 px per inch (corrected while building: the first draft misread the EMU values).
- **The scorecard keeps no logo and no footer**, because the xlsx prints neither. This is the literal reading of "exactly"; see Open questions.

## Status (2026-12-01)

Shipped 2026-12-01: budgetbloomers/coaching-hub#2 merged to main as `a7eb942` after the /ship review (code review APPROVE, security clean, +3 tests → 38). Production deploy is Vercel project aaravs-projects/coaching-hub — confirm it on the live Hub. Task 5 needed no code (html2canvas already waits for images). Added during the build: the rule under each logo, as the source draws it.

## Task list

### Phase 1: Foundation
- [x] Task 1: Logo asset + `brand` prop on both layouts (defaults unchanged)
- [x] Task 2: `docBranding.ts` brand records + unit test

### Checkpoint: Foundation
- [x] `npm run build` and `npm test` pass in coaching-hub; the seven forms render exactly as before (no brand passed yet) — DOM of all seven cards identical to main at both addresses

### Phase 2: The four documents
- [x] Task 3: Formal + Informal Coaching (form + view) take their brand
- [x] Task 4: QA Coaching Document takes its brand; Coaching Scorecard drops logo and footer

### Checkpoint: Documents
- [x] Each of the four, at `?theme=agentos` and at the plain address, matches its source's header and footer
  side by side (rendered source vs screenshot)

### Phase 3: PDF and hand-off
- [x] Task 5: The downloaded PDF carries the logo and footer (wait for the image before capture)
- [x] Task 6: Remove the "until Nick decides" notes; record the decision; branch + PR for Nick to deploy

### Checkpoint: Complete
- [ ] All acceptance criteria met, `npm run lint`, `npm run build` and `npm test` green
- [ ] Inside Agent Analytics (TL Coaching Hub tab and CM `cm_hub`), a saved document shows the logo and footer and its PDF matches
- [ ] Reviewed by Aarav; Nick confirms before deploy

Details of every task: `tasks/todo.md`.

## Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| The logo or address reverses a call Nick reserved ("until he decides") | Med | Recorded as decided by Aarav for Nick, the same pattern as D4 in CLAUDE.md; the PR names it and Nick confirms before he deploys |
| `html2canvas` captures before the logo has loaded, so the PDF is missing the logo | Med | Task 5 awaits `img.decode()` for every image in the element before capture; verified on a cold load |
| A layout change shifts the four forms' other content | Low | The brand prop only swaps the header and footer blocks; Checkpoint 1 compares untouched forms before and after |
| Old submitted documents re-render with the new footer | Low | Wanted: the footer is the company's details, not record data. Nothing is stored per record |
| Logo blurry on high-DPI screens and the 2× PDF capture (601 px source shown at 336 px) | Low | 601 px covers 336 px at 1.8×. Ask for a larger original only if it looks soft |

## Open questions

- **The Coaching Scorecard** prints no logo or footer in the xlsx. The plan takes that literally: no logo, no footer, so
  it loses the Phoenix footer it shows today. If you'd rather it match the Formal and Informal documents, it is a
  one-line change in Task 4.
- **The QA document's address** omits "1", "4019" and "South Africa" that Formal and Informal carry. The plan copies
  each verbatim. Say if you want one corrected address on all three instead.
