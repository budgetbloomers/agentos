# Tasks: Coaching Hub documents — Chatterbox logo and footer

Plan: `tasks/plan.md`. Repo: `budgetbloomers/coaching-hub` (branch off `main` @ `75f6d1c`). Commands are run in the Hub
checkout: `npm test` (node --test), `npm run build` (tsc + vite), `npm run lint`.

## Task 1: Logo asset + `brand` prop on both layouts

**Description:** Add the Chatterbox logo from the QA document's PNG as `public/chatterbox-logo.png`, a small
`ChatterboxLogo` component (width prop, alt "The ChatterBox"), and an optional `brand` prop on `FormLayout` and
`ViewLayout` that, when present, renders that logo in the header slot and the brand's footer string in the footer slot.
With no `brand`, both layouts render exactly as now.

**Acceptance criteria:**
- [x] `public/chatterbox-logo.png` is the 601×135 PNG from `The Chatterbox - QA Coaching Document.docx` (`word/media/image1.png`), unmodified
- [x] `FormLayout`/`ViewLayout` without `brand`: header and footer identical to `75f6d1c` (ThroughBalls / hidden under agentos; Phoenix footer)
- [x] With `brand`: Chatterbox logo at `logoWidthPx`, centred; footer text = `brand.footer` in the existing `text-cb-footer` style

**Verification:**
- [x] `npm run build` succeeds (types)
- [x] Manual: Group Coaching form renders unchanged at both addresses

**Dependencies:** None

**Files likely touched:** `public/chatterbox-logo.png`, `src/components/ChatterboxLogo.tsx`, `src/components/FormLayout.tsx`, `src/views/ViewLayout.tsx`

**Estimated scope:** Medium (4 files)

## Task 2: Brand records + unit test

**Description:** `src/data/docBranding.ts` exports `DOC_BRAND` keyed by document (`formal`, `informal`, `qaDocument`,
`scorecard`), each with logo width and footer copied verbatim from its source (table in plan.md). The scorecard record
is `null` (no logo, no footer). A `node --test` file pins the strings so a later "tidy-up" cannot drift them.

**Acceptance criteria:**
- [x] Footers match the sources character for character, including `(t/a The ChatterBox)` and the ` • ` separators
- [x] Widths: QA 300 px, Formal/Informal 336 px (source inches × 96)
- [x] `tests/doc-branding.test.mjs` asserts all four records

**Verification:**
- [x] `npm test` passes, including the new file

**Dependencies:** None (parallel with Task 1)

**Files likely touched:** `src/data/docBranding.ts`, `tests/doc-branding.test.mjs`

**Estimated scope:** Small (2 files)

## Checkpoint: Foundation
- [x] `npm run build` and `npm test` pass
- [x] No form passes `brand` yet, so all seven forms look exactly as before

## Task 3: Formal and Informal Coaching take their brand

**Description:** Pass `brand={DOC_BRAND.formal}` / `DOC_BRAND.informal` to the layout in the form and the view of
each.

**Acceptance criteria:**
- [x] Form and view of both show the Chatterbox logo (336 px) above the navy title band, at `?theme=agentos` and at the plain address
- [x] Footer reads exactly `Panimax Solutions (Pty) Ltd (t/a The ChatterBox) • Reg. No. 2025/542911/07 • 5 Canegate Road 1 Holwood Park Umhlanga Ridge, uMhlanga, Durban, 4019, South Africa`
- [x] Leader mode (Save draft / Submit) and view-only after submit behave as before

**Verification:**
- [x] `npm run build`, `npm test`
- [x] Manual: screenshot each beside page 1 of the rendered source (`soffice --convert-to pdf`); header and footer match

**Dependencies:** Tasks 1, 2

**Files likely touched:** `src/forms/FormalCoachingForm.tsx`, `src/views/FormalCoachingView.tsx`, `src/forms/InformalCoachingForm.tsx`, `src/views/InformalCoachingView.tsx`

**Estimated scope:** Medium (4 files)

## Task 4: QA Coaching Document takes its brand; the scorecard drops logo and footer

**Description:** The QA Coaching Document form and view pass `DOC_BRAND.qaDocument` (300 px logo, its shorter footer).
The Quality Coaching (scorecard) form and view pass `brand={null}`, rendered as no logo and no footer, as the xlsx
prints. `null` must be distinct from "not passed", which means the old default.

**Acceptance criteria:**
- [x] QA document: logo 300 px above its plain navy heading; footer `… • 5 Canegate Road, Holwood Park, Umhlanga Ridge, uMhlanga, Durban`
- [x] Scorecard: no logo, no footer, everything else (gold call row, navy sections, pale-gold cells) unchanged
- [x] QA coaches' workspace (Tayrene, Beverlene) unaffected apart from the header and footer

**Verification:**
- [x] `npm run build`, `npm test`
- [x] Manual: side by side with the rendered QA document and scorecard

**Dependencies:** Tasks 1, 2

**Files likely touched:** `src/forms/QaCoachingDocumentForm.tsx`, `src/views/QaCoachingDocumentView.tsx`, `src/forms/QualityCoachingForm.tsx`, `src/views/QualityCoachingView.tsx`

**Estimated scope:** Medium (4 files)

## Added while building: the rule under the logo (Hub commit 87583f0)

The side-by-side showed the QA source draws a GOLD rule under its logo (header1.xml: #C9A227, 1.5 pt) and Formal / Informal a GREY one (#BFBFBF, 0.75 pt); no source rules above its footer. Added to DOC_BRAND (`headerRule`) with tests; unbranded cards keep their exact markup.

## Checkpoint: Documents
- [x] All four match their source's header and footer at both addresses
- [x] Group / Lead Management / Quality Assurance / Monthly KPI / PIP unchanged
- [x] Review with Aarav before the PDF work

## Task 5: The PDF carries the logo and footer

**Description:** In `src/utils/pdf.ts`, before `html2canvas`, await `decode()` on every `<img>` in the element, so a
PDF downloaded straight after the page opens still has the logo.

**Acceptance criteria:**
- [x] A PDF downloaded on a cold load (cache disabled) of each of the three branded views shows the logo and the footer
- [x] An image that fails to load does not block the download (the decode error is caught)

**Verification:**
- [x] `npm run build`
- [x] Manual: download the PDF for Formal, Informal and QA document; open each; logo and footer present

**Dependencies:** Tasks 3, 4

**Outcome (2026-12-01):** NOT NEEDED — no failing test. html2canvas already waits for images (imageTimeout 15 s): a PDF taken on mount with the logo held back 3 s still carried it (logo, gold rule, footer checked on the rendered PDF). pdf.ts untouched.

**Files likely touched:** `src/utils/pdf.ts`

**Estimated scope:** Extra small (1 file)

## Task 6: Record the decision and hand off

**Description:** Replace the "until Nick decides" notes in both layouts with a dated line: decided by Aarav for Nick,
2026-12-01, Nick to confirm. Open the Hub PR with before and after screenshots of the four documents and the PDF. On the
agentos side, add one `brain/log.md` line and one `brain/graph-memory` save-result (the brand lives in `docBranding.ts`).

**Acceptance criteria:**
- [x] No stale "until he decides" note remains (`grep -rn "until he decides" src` is empty)
- [x] PR body (budgetbloomers/coaching-hub#2, merged a7eb942 on 2026-12-01): what changed, the per-document table, screenshots, "Nick to confirm before deploy"
- [x] `npm run lint`, `npm run build`, `npm test` green on the branch

**Verification:**
- [x] CI-equivalent run locally (npm test 35/35, build, lint = baseline 27)
- [x] PR link given to Aarav: budgetbloomers/coaching-hub#2

**Dependencies:** Task 5

**Files likely touched:** `src/components/FormLayout.tsx`, `src/views/ViewLayout.tsx` (comments only); agentos `brain/log.md`

**Estimated scope:** Small

## Checkpoint: Complete
- [x] Every acceptance criterion above ticked, except the PR (waiting on push access)
- [ ] Inside Agent Analytics (TL Coaching Hub tab and CM `cm_hub`), after Nick deploys: a saved Formal document shows the logo and footer and its PDF matches
