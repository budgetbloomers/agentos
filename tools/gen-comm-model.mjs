#!/usr/bin/env node
/**
 * gen-comm-model.mjs — a month's commission brackets, generated FROM the workbooks (never retyped).
 *
 *   node tools/gen-comm-model.mjs November26          # reads reference/docs/*_November26.xlsx
 *   node tools/gen-comm-model.mjs December26 --vt     # + the VT rule-book block from "Matrix VT Comm Model_December26.xlsx"
 *
 * SHEETS IN A MONTH'S MODEL (spec 075, 2026-12-01): VAS = the workbook's VISIBLE sheets only (December's hidden
 * "Nov26 Exp DownUp" is November's); VT = EVERY sheet, hidden or not (Aarav: the hidden Predictive sheets are in force).
 * "Paid Per Fitment" (every December VAS sheet, R50) → perFitment.
 *
 * Prints the bracket tables in the two shapes they are pasted into:
 *   · PULSE   nicks_code/index.html  COMM_RULES.brackets   ({gwp,comm} — 4 to a line)
 *   · the app agent/reference/original-index.tsx BRACKETS (one bracket a line, SPD noted) — the SAME file is the
 *             Vercel calculator's src/routes/index.tsx (spec 040)
 * and the facts the code records beside them (dialling days, average premiums, Motor Warranty FTC%).
 *
 * Matrix VAS sheet:      SPD | Total Premium | Total Premium ex vat | Comm        → gwp = ex-VAT premium
 * Motor Warranty sheet:  SPD | Gross Sales | Collected Policies | Net Premium Collected | Comm
 *                        → gwp = Net Premium Collected (collected × R425; the sheet adds no VAT), so one gross sale
 *                          is worth FTC% × 425 and pro-rata on premium is pro-rata on sales (spec 040 §3).
 * nicks_code/diagnostics/verify-comm-model.mjs re-reads the same workbooks and fails on any cent of drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, '..', 'reference', 'docs');
const XLSX = createRequire(path.join(ROOT, 'nicks_code', 'diagnostics', 'package.json'))('xlsx');
const cents = (x) => Math.round(x * 100) / 100;

const VAS_PLAN = (t) => /download|upsell/i.test(t) ? 'EXP_DOWNUP' : /cuddle/i.test(t) ? 'EXP_CUDDLE'
  : /exp/i.test(t) ? 'EXP_COURTESY' : /m2|month 2/i.test(t) ? 'M2' : /m1|month 1/i.test(t) ? 'M1' : null;
const MOW_PLAN = (t) => /exp/i.test(t) ? 'MOW_EXP' : /month 2/i.test(t) ? 'MOW_M2' : /month 1/i.test(t) ? 'MOW_M1' : null;

const sheetRows = (wb, s) => XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, blankrows: false, raw: true })
  .map((r) => r.filter((c) => c !== '' && c != null)).filter((r) => r.length);
const fact = (rows, label) => (rows.find((r) => r[0] === label) || [])[1];

const hiddenSheets = (wb) => new Set(((wb.Workbook && wb.Workbook.Sheets) || []).filter((x) => x.Hidden).map((x) => x.name));

export function readVas(file) {
  const wb = XLSX.readFile(file), hidden = hiddenSheets(wb), out = { plans: {}, dd: {}, avg: {}, perFitment: null };
  const perFit = new Set(); out.perFitmentPlans = [];
  for (const s of wb.SheetNames) {
    if (hidden.has(s)) continue;                       // a hidden sheet is not part of the month's VAS model
    const rows = sheetRows(wb, s), plan = VAS_PLAN(String(rows[0] && rows[0][0]) + ' ' + s);
    if (!plan) continue;
    out.dd[plan] = fact(rows, 'DD'); out.avg[plan] = fact(rows, 'Average Premium');
    const pf = fact(rows, 'Paid Per Fitment'); if (pf != null) { perFit.add(pf); out.perFitmentPlans.push(plan); }
    out.plans[plan] = rows.filter((r) => typeof r[0] === 'number' && r.length >= 4)
      .map((r) => ({ spd: r[0], gwp: cents(r[2]), comm: cents(r[3]) }));
  }
  if (perFit.size > 1) throw new Error('readVas: "Paid Per Fitment" differs between sheets: ' + [...perFit].join(', '));
  if (perFit.size === 1) out.perFitment = [...perFit][0];
  return out;
}

/* VT: one sheet per plan, named <Channel>_<Tenure> (Predictive_Month 1, Referrals_Exp, Digital_Exp …) — the sheet name
   is the ONLY source of a plan's channel and tenure (Aarav: "look at the comms structures for VT you will see the
   tenures"). Rows: SPD | FPD | Fitments | Comm under the DD (B2) and Fitment % (B3) facts; the adjustments sit in F/G;
   the premium rule is the sentence in D2. Every sheet is read, hidden or not. */
const VT_CHANNEL = { predictive: 'PRED', referral: 'REF', referrals: 'REF', digital: 'DIG' };
const VT_TENURE = (t) => /month\s*1\b/i.test(t) ? 'M1' : /month\s*2\b/i.test(t) ? 'M2' : /^exp/i.test(t) ? 'EXP' : null;
const band = (text, adj) => {                            // "< 70%" → lt 70 · "71% - 85%" → lte 85 (gaps close upward)
  const lt = /^<\s*([\d.]+)\s*%$/.exec(text), range = /^([\d.]+)\s*%\s*-\s*([\d.]+)\s*%$/.exec(text);
  if (lt) return { when: 'lt', at: +lt[1], adj };
  if (range) return { when: 'lte', at: +range[2], adj };
  throw new Error('readVt: unreadable band "' + text + '"');
};
export function readVt(file) {
  const wb = XLSX.readFile(file), hidden = hiddenSheets(wb), out = { source: path.basename(file), dd: null, plans: {} };
  for (const s of wb.SheetNames) {
    const m = /^([A-Za-z]+)_(.+)$/.exec(s.trim()), ch = m && VT_CHANNEL[m[1].toLowerCase()], tenure = m && VT_TENURE(m[2].trim());
    if (!ch || !tenure) continue;
    const ws = wb.Sheets[s], v = (a) => (ws[a] ? ws[a].v : undefined), r4 = (x) => Math.round(x * 1e4) / 1e4;
    const brackets = [];
    for (let r = 6; r <= 60; r++) if (typeof v('A' + r) === 'number' && typeof v('D' + r) === 'number')
      brackets.push({ spd: v('A' + r), fpd: r4(v('B' + r)), fitments: r4(v('C' + r)), comm: cents(v('D' + r)) });
    const adjust = {}; let block = null;
    for (let r = 1; r <= 60; r++) {
      const f = v('F' + r) == null ? null : String(v('F' + r)).trim(), g = v('G' + r);
      if (!f) continue;
      if (/ins opt in/i.test(f)) { block = 'optIn'; adjust.optIn = []; continue; }
      if (/referral %/i.test(f)) { block = 'referral'; adjust.referral = []; continue; }
      if (block && typeof g === 'number') adjust[block].push(band(f, g));
    }
    const rule = /under\s*R\s*([\d.]+)\D+([\d.]+)\s*%[^.]*deducted/i.exec(String(v('D2') || ''));
    if (rule) adjust.premiumFloor = { under: +rule[1], adj: -rule[2] / 100 };
    const key = ch + '_' + tenure;
    out.plans[key] = { channel: { PRED: 'predictive', REF: 'referral', DIG: 'digital' }[ch], tenure, sheet: s, hiddenInWorkbook: hidden.has(s),
      dd: v('B2'), fitPct: v('B3'), brackets, adjust };
    out.dd = out.dd == null ? v('B2') : out.dd;
    if (v('B2') !== out.dd) throw new Error('readVt: sheets disagree on DD (' + out.dd + ' vs ' + v('B2') + ' on ' + s + ')');
  }
  return out;
}

export function readMotorWarranty(file) {
  const wb = XLSX.readFile(file), out = { plans: {}, dd: {}, ftc: {}, premium: {} };
  for (const s of wb.SheetNames) {
    const plan = MOW_PLAN(s); if (!plan) continue;
    const rows = sheetRows(wb, s);
    out.dd[plan] = fact(rows, 'DD'); out.ftc[plan] = fact(rows, 'FTC%');
    const brk = rows.filter((r) => typeof r[0] === 'number' && r.length >= 5);
    out.plans[plan] = brk.map((r) => ({ spd: r[0], gross: r[1], gwp: cents(r[3]), comm: cents(r[4]) }));
    out.premium[plan] = brk.length ? cents(brk[0][3] / brk[0][2]) : null;   // net premium ÷ collected policies = R425
  }
  return out;
}

const pulseLines = (key, list) => {
  const cells = list.map((b) => `{gwp:${b.gwp},comm:${b.comm}}`), lines = [];
  for (let i = 0; i < cells.length; i += 4) lines.push(cells.slice(i, i + 4).join(','));
  return `    ${key}:[${lines.join(',\n        ')}]`;
};
const tsxBlock = (key, list) => `  ${key}: [\n` + list.map((b) => `    { gwp: ${b.gwp}, comm: ${b.comm} }, // SPD ${b.spd}`).join('\n') + '\n  ],';

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const tag = process.argv[2];
  if (!tag) { console.error('usage: node tools/gen-comm-model.mjs <MonthYY, e.g. November26>'); process.exit(2); }
  const vasFile = path.join(DOCS, `Matrix Vas Comm Model_${tag}.xlsx`);
  const mowFile = path.join(DOCS, `Motor Warranty Comm Model_${tag}.xlsx`);
  if (!fs.existsSync(vasFile)) { console.error('not found: ' + vasFile); process.exit(1); }
  const vas = readVas(vasFile), mow = fs.existsSync(mowFile) ? readMotorWarranty(mowFile) : null;
  if (process.argv.includes('--vt')) {
    const vtFile = path.join(DOCS, `Matrix VT Comm Model_${tag}.xlsx`);
    if (!fs.existsSync(vtFile)) { console.error('not found: ' + vtFile); process.exit(1); }
    const vt = readVt(vtFile);
    console.log(JSON.stringify({ source: vt.source, dd: vt.dd, plans: vt.plans }, null, 1));
    process.exit(0);
  }
  if (vas.perFitment != null) console.log('// facts — "Paid Per Fitment" → perFitment: ' + vas.perFitment + ', perFitmentPlans: ' + JSON.stringify(vas.perFitmentPlans));
  const ORDER = ['EXP_DOWNUP', 'M1', 'M2', 'EXP_COURTESY', 'EXP_CUDDLE'];
  console.log('// facts — VAS dialling days ' + JSON.stringify(vas.dd) + ', average premiums ' + JSON.stringify(vas.avg));
  if (mow) console.log('// facts — Motor Warranty dialling days ' + JSON.stringify(mow.dd) + ', FTC% ' + JSON.stringify(mow.ftc) + ', premium per collected policy ' + JSON.stringify(mow.premium));
  const all = [...ORDER.filter((k) => vas.plans[k]).map((k) => [k, vas.plans[k]]), ...(mow ? Object.entries(mow.plans) : [])];
  console.log('\n// ---- PULSE COMM_RULES.brackets ----');
  console.log(all.map(([k, l]) => pulseLines(k, l)).join(',\n'));
  console.log('\n// ---- app BRACKETS ----');
  console.log(all.map(([k, l]) => tsxBlock(k, l)).join('\n'));
}
