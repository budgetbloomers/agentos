# Tasks: Coaching Hub documents — Chatterbox logo and footer

Plan: `tasks/plan.md`. Repo: `budgetbloomers/coaching-hub` (branch off `main` @ `75f6d1c`). Commands are run in the Hub
checkout: `npm test` (node --test), `npm run build` (tsc + vite), `npm run lint`.

## Task 1: Logo asset + `brand` prop on both layouts

**Description:** Add the Chatterbox logo from the QA document's PNG as `public/chatterbox-logo.png`, a small
`ChatterboxLogo` component (width prop, alt "The ChatterBox"), and an optional `brand` prop on `FormLayout` and
`ViewLayout` that, when present, renders that logo in the header slot and the brand's footer string in the footer slot.
With no `brand`, both layouts render exactly as now.

**Acceptance criteria:**
- [ ] `public/chatterbox-logo.png` is the 601×135 PNG from `The Chatterbox - QA Coaching Document.docx` (`word/media/image1.png`), unmodified
- [ ] `FormLayout`/`ViewLayout` without `brand`: header and footer identical to `75f6d1c` (ThroughBalls / hidden under agentos; Phoenix footer)
- [ ] With `brand`: Chatterbox logo at `logoWidthPx`, centred; footer text = `brand.footer` in the existing `text-cb-footer` style

**Verification:**
- [ ] `npm run build` succeeds (types)
- [ ] Manual: Group Coaching form renders unchanged at both addresses

**Dependencies:** None

**Files likely touched:** `public/chatterbox-logo.png`, `src/components/ChatterboxLogo.tsx`, `src/components/FormLayout.tsx`, `src/views/ViewLayout.tsx`

**Estimated scope:** Medium (4 files)

## Task 2: Brand records + unit test

**Description:** `src/data/docBranding.ts` exports `DOC_BRAND` keyed by document (`formal`, `informal`, `qaDocument`,
`scorecard`), each with logo width and footer copied verbatim from its source (table in plan.md). The scorecard record
is `null` (no logo, no footer). A `node --test` file pins the strings so a later "tidy-up" cannot drift them.

**Acceptance criteria:**
- [ ] Footers match the sources character for character, including `(t/a The ChatterBox)` and the ` • ` separators
- [ ] Widths: QA 288 px, Formal/Informal 320 px (source inches × 96)
- [ ] `tests/doc-branding.test.mjs` asserts all four records

**Verification:**
- [ ] `npm test` passes, including the new file

**Dependencies:** None (parallel with Task 1)

**Files likely touched:** `src/data/docBranding.ts`, `tests/doc-branding.test.mjs`

**Estimated scope:** Small (2 files)

## Checkpoint: Foundation
- [ ] `npm run build` and `npm test` pass
- [ ] No form passes `brand` yet, so all seven forms look exactly as before

## Task 3: Formal and Informal Coaching take their brand

**Description:** Pass `brand={DOC_BRAND.formal}` / `DOC_BRAND.informal` to the layout in the form and the view of
each.

**Acceptance criteria:**
- [ ] Form and view of both show the Chatterbox logo (320 px) above the navy title band, at `?theme=agentos` and at the plain address
- [ ] Footer reads exactly `Panimax Solutions (Pty) Ltd (t/a The ChatterBox) • Reg. No. 2025/542911/07 • 5 Canegate Road 1 Holwood Park Umhlanga Ridge, uMhlanga, Durban, 4019, South Africa`
- [ ] Leader mode (Save draft / Submit) and view-only after submit behave as before

**Verification:**
- [ ] `npm run build`, `npm test`
- [ ] Manual: screenshot each beside page 1 of the rendered source (`soffice --convert-to pdf`); header and footer match

**Dependencies:** Tasks 1, 2

**Files likely touched:** `src/forms/FormalCoachingForm.tsx`, `src/views/FormalCoachingView.tsx`, `src/forms/InformalCoachingForm.tsx`, `src/views/InformalCoachingView.tsx`

**Estimated scope:** Medium (4 files)

## Task 4: QA Coaching Document takes its brand; the scorecard drops logo and footer

**Description:** The QA Coaching Document form and view pass `DOC_BRAND.qaDocument` (288 px logo, its shorter footer).
The Quality Coaching (scorecard) form and view pass `brand={null}`, rendered as no logo and no footer, as the xlsx
prints. `null` must be distinct from "not passed", which means the old default.

**Acceptance criteria:**
- [ ] QA document: logo 288 px above its plain navy heading; footer `… • 5 Canegate Road, Holwood Park, Umhlanga Ridge, uMhlanga, Durban`
- [ ] Scorecard: no logo, no footer, everything else (gold call row, navy sections, pale-gold cells) unchanged
- [ ] QA coaches' workspace (Tayrene, Beverlene) unaffected apart from the header and footer

**Verification:**
- [ ] `npm run build`, `npm test`
- [ ] Manual: side by side with the rendered QA document and scorecard

**Dependencies:** Tasks 1, 2

**Files likely touched:** `src/forms/QaCoachingDocumentForm.tsx`, `src/views/QaCoachingDocumentView.tsx`, `src/forms/QualityCoachingForm.tsx`, `src/views/QualityCoachingView.tsx`

**Estimated scope:** Medium (4 files)

## Checkpoint: Documents
- [ ] All four match their source's header and footer at both addresses
- [ ] Group / Lead Management / Quality Assurance / Monthly KPI / PIP unchanged
- [ ] Review with Aarav before the PDF work

## Task 5: The PDF carries the logo and footer

**Description:** In `src/utils/pdf.ts`, before `html2canvas`, await `decode()` on every `<img>` in the element, so a
PDF downloaded straight after the page opens still has the logo.

**Acceptance criteria:**
- [ ] A PDF downloaded on a cold load (cache disabled) of each of the three branded views shows the logo and the footer
- [ ] An image that fails to load does not block the download (the decode error is caught)

**Verification:**
- [ ] `npm run build`
- [ ] Manual: download the PDF for Formal, Informal and QA document; open each; logo and footer present

**Dependencies:** Tasks 3, 4

**Files likely touched:** `src/utils/pdf.ts`

**Estimated scope:** Extra small (1 file)

## Task 6: Record the decision and hand off

**Description:** Replace the "until Nick decides" notes in both layouts with a dated line: decided by Aarav for Nick,
2026-12-01, Nick to confirm. Open the Hub PR with before and after screenshots of the four documents and the PDF. On the
agentos side, add one `brain/log.md` line and one `brain/graph-memory` save-result (the brand lives in `docBranding.ts`).

**Acceptance criteria:**
- [ ] No stale "until he decides" note remains (`grep -rn "until he decides" src` is empty)
- [ ] PR body: what changed, the per-document table, screenshots, "Nick to confirm before deploy"
- [ ] `npm run lint`, `npm run build`, `npm test` green on the branch

**Verification:**
- [ ] CI-equivalent run locally; PR link given to Aarav

**Dependencies:** Task 5

**Files likely touched:** `src/components/FormLayout.tsx`, `src/views/ViewLayout.tsx` (comments only); agentos `brain/log.md`

**Estimated scope:** Small

## Checkpoint: Complete
- [ ] Every acceptance criterion above ticked
- [ ] Inside Agent Analytics (TL Coaching Hub tab and CM `cm_hub`), after Nick deploys: a saved Formal document shows the logo and footer and its PDF matches
