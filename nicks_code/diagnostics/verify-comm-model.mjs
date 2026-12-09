/* verify-comm-model.mjs — the commission model is the WORKBOOK, month by month (2026-10-01; November + Motor Warranty 2026-11-03).
 *
 * Nick's monthly "Matrix Vas Comm Model_<Month>.xlsx" (and, from November, "Motor Warranty Comm Model_<Month>.xlsx") is the
 * record. PULSE publishes it to the agent page as COMM_RULES (the current month) and COMM_RULES_BY_MONTH (each past month
 * pinned to the model that was in force — a new workbook must never re-price a month already paid). This suite opens the
 * workbooks themselves (reference/docs/) and proves, for every plan and every row:
 *   1 the published bracket = the workbook's ex-VAT premium (VAS) / Net Premium Collected (Motor Warranty) and "Comm", to the cent
 *   2 the plan has exactly the workbook's number of rows
 *   3 November (current) → COMM_RULES; October → COMM_RULES_2026_10, pinned for September AND October (September has ridden
 *     the October model since its own was retired on 2026-10-01); July/August keep August's
 *   4 the dialling days the thresholds were built on match the workbook's DD (November = 20: 4 Nov is the elections holiday)
 *   5 per-plan sale values: Download / Upsell R40 ÷ 1.15; Motor Warranty FTC% × R425 per gross sale; and the R425 floor
 *
 * Its workbook readers are its OWN (not tools/gen-comm-model.mjs's) so a generator bug cannot pass its own check.
 * Run: node verify-comm-model.mjs   (no network)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const DOCS = path.join(ROOT, '..', 'reference', 'docs');
const XLSX = createRequire(import.meta.url)('xlsx');

let pass = 0, fail = 0;
const ok = (name, cond, note) => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (note ? ' — ' + note : '')); } };
const cents = (x) => Math.round(x * 100) / 100;

/* sheet title → plan key (the five "Matrix VAS" sheets) */
const PLAN_OF = (title) => /download|upsell/i.test(title) ? 'EXP_DOWNUP'
  : /cuddle/i.test(title) ? 'EXP_CUDDLE'
  : /exp/i.test(title) ? 'EXP_COURTESY'
  : /m2|month 2/i.test(title) ? 'M2'
  : /m1|month 1/i.test(title) ? 'M1' : null;
/* sheet name → plan key (the three Motor Warranty sheets: MOW_Month 1 / MOW_Month 2 / MOW_Exp) */
const MOW_OF = (name) => /exp/i.test(name) ? 'MOW_EXP' : /month 2/i.test(name) ? 'MOW_M2' : /month 1/i.test(name) ? 'MOW_M1' : null;

const rowsOf = (wb, s) => XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, blankrows: false, raw: true })
  .map((r) => r.filter((c) => c !== '' && c != null)).filter((r) => r.length);

function readModel(file) {
  const wb = XLSX.readFile(path.join(DOCS, file));
  const out = { plans: {}, dd: {}, avg: {} };
  for (const s of wb.SheetNames) {
    const rows = rowsOf(wb, s);
    const plan = PLAN_OF(String(rows[0] && rows[0][0]) + ' ' + s);
    if (!plan) continue;
    out.dd[plan] = (rows.find((r) => r[0] === 'DD') || [])[1];
    out.avg[plan] = (rows.find((r) => r[0] === 'Average Premium') || [])[1];
    out.plans[plan] = rows.filter((r) => typeof r[0] === 'number' && r.length >= 4)
      .map((r) => ({ spd: r[0], gwp: cents(r[2]), comm: cents(r[3]) }));
  }
  return out;
}

/* Motor Warranty: SPD | Gross Sales | Collected Policies | Net Premium Collected | Comm — gwp is Net Premium Collected */
function readMotorWarranty(file) {
  const wb = XLSX.readFile(path.join(DOCS, file));
  const out = { plans: {}, dd: {}, ftc: {}, perPolicy: {}, rule: {} };
  for (const s of wb.SheetNames) {
    const plan = MOW_OF(s); if (!plan) continue;
    const rows = rowsOf(wb, s);
    const ddRow = rows.find((r) => r[0] === 'DD') || [];
    out.dd[plan] = ddRow[1];
    out.rule[plan] = ddRow.slice(2).join(' ');                 // the rule sentence sits on the DD row
    out.ftc[plan] = (rows.find((r) => r[0] === 'FTC%') || [])[1];
    const brk = rows.filter((r) => typeof r[0] === 'number' && r.length >= 5);
    out.plans[plan] = brk.map((r) => ({ spd: r[0], gross: r[1], gwp: cents(r[3]), comm: cents(r[4]) }));
    out.perPolicy[plan] = brk.length ? brk[0][3] / brk[0][2] : null;
  }
  return out;
}

/* the PULSE objects, evaluated straight out of the page source */
const PULSE = fs.readFileSync(path.join(ROOT, 'nicks_code', 'index.html'), 'utf8');
function objAfter(marker) {
  const i = PULSE.indexOf(marker); if (i < 0) return null;
  const open = PULSE.indexOf('{', i); let d = 0, end = -1;
  for (let j = open; j < PULSE.length; j++) { if (PULSE[j] === '{') d++; else if (PULSE[j] === '}') { d--; if (d === 0) { end = j; break; } } }
  return PULSE.slice(open, end + 1);
}
// eslint-disable-next-line no-eval
const evalObj = (marker) => { const src = objAfter(marker); return src ? eval('(' + src + ')') : null; };
const CURRENT = evalObj('const COMM_RULES=');
const OCT = evalObj('const COMM_RULES_2026_10=');
const AUG = evalObj('const COMM_RULES_2026_08=');
const NOV = evalObj('const COMM_RULES_2026_11=');   // pinned 2026-12-01 when December became the current model
const SEPT_SRC = objAfter('const COMM_RULES_2026_09=');
const BY_MONTH_SRC = (PULSE.match(/const COMM_RULES_BY_MONTH=\{([^}]*)\}/) || [])[1] || '';
// eslint-disable-next-line no-new-func
const BY = new Function('COMM_RULES_2026_08', 'COMM_RULES_2026_10', 'COMM_RULES_2026_11', 'return {' + BY_MONTH_SRC + '};')(AUG, OCT, NOV);
const modelFor = (month) => BY[month] || CURRENT;

function compare(label, wbModel, published) {
  for (const plan of Object.keys(wbModel.plans)) {
    const want = wbModel.plans[plan], got = (published && published.brackets && published.brackets[plan]) || [];
    ok(label + ' ' + plan + ': ' + want.length + ' brackets, as the workbook', got.length === want.length, got.length + ' vs ' + want.length);
    const bad = want.filter((w, i) => !got[i] || Math.abs(got[i].gwp - w.gwp) > 0.005 || Math.abs(got[i].comm - w.comm) > 0.005)
      .map((w) => 'SPD ' + w.spd + ': want ' + w.gwp + '/' + w.comm);
    ok(label + ' ' + plan + ': every row to the cent', !bad.length, bad.slice(0, 3).join('; '));
  }
}

console.log('\n1–2 · a month keeps its own model — October pinned for September and October (2026-11-03)');
ok('no COMM_RULES_2026_09 object is left in PULSE (September\'s own model stays retired)', !SEPT_SRC);
ok('COMM_RULES_2026_10 exists and is the October model', OCT && OCT.version === '2026-10' && OCT.dd === 22, OCT && OCT.version);
ok('July and August still keep August\'s model', modelFor('2026-07') === AUG && modelFor('2026-08') === AUG && AUG.version === '2026-08', BY_MONTH_SRC);
ok('a September period resolves to the October model (as it has since 2026-10-01)', modelFor('2026-09').version === '2026-10');
ok('an October period resolves to the October model — November never re-prices it', modelFor('2026-10').version === '2026-10');
ok('COMM_RULES_2026_11 exists and is the November model', NOV && NOV.version === '2026-11' && NOV.dd === 20, NOV && NOV.version);
ok('a November period resolves to the PINNED November model — December never re-prices it (2026-12-01)', modelFor('2026-11') === NOV);
ok('a December period resolves to the current (December) model', modelFor('2026-12') === CURRENT);
compare('Oct (pinned)', readModel('Matrix Vas Comm Model_October26.xlsx'), OCT);
compare('Nov (pinned)', readModel('Matrix Vas Comm Model_November26.xlsx'), NOV);

console.log('\n3 · December (Matrix Vas Comm Model_December26.xlsx; Motor Warranty keeps November) is the current model');
const dec = readModel('Matrix Vas Comm Model_December26.xlsx');
const mow = readMotorWarranty('Motor Warranty Comm Model_November26.xlsx');
ok('COMM_RULES is the December model', CURRENT && CURRENT.version === '2026-12', CURRENT && CURRENT.version);
compare('Dec', dec, CURRENT);
/* A ROLL, NOT A RE-PRICE (2026-12-01): the December workbook equals November's cell for cell, so the pinned November
   model and the current December one must carry the same figures. If a corrected December workbook ever lands, this
   check fails loudly and the pin above keeps November where it was. */
{ const novWb = readModel('Matrix Vas Comm Model_November26.xlsx');
  const plans = Object.keys(dec.plans);
  const differ = plans.filter((p) => JSON.stringify(dec.plans[p]) !== JSON.stringify(novWb.plans[p]));
  ok('the December workbook equals November\'s, plan for plan', !differ.length && plans.length === Object.keys(novWb.plans).length, differ.join(', ') || plans.length + ' plans'); }
ok('the Motor Warranty workbook has its three plans (Month 1, Month 2, Exp)', ['MOW_M1', 'MOW_M2', 'MOW_EXP'].every((p) => (mow.plans[p] || []).length), Object.keys(mow.plans).join(','));
compare('Nov Motor Warranty', mow, CURRENT);
/* SPOT CELLS BY COORDINATE (review 2026-11-03): the row readers above share the generator's column choices, so a
   systematic misread (a wrong column) would pass both. These cells are read by ADDRESS, not by the row logic. */
{
  const cell = (file, sheet, addr) => { const ws = XLSX.readFile(path.join(DOCS, file)).Sheets[sheet]; return ws && ws[addr] ? ws[addr].v : undefined; };
  /* the VAS cells come from DECEMBER's workbook (the current model); Motor Warranty keeps November's, as COMM_RULES does */
  const V = 'Matrix Vas Comm Model_December26.xlsx', M = 'Motor Warranty Comm Model_November26.xlsx';
  const spots = [
    ['VAS M1 Courtesy row 6 (SPD 3)', cell(V, 'MatrixVAS Dec26_ M1 Courtesy', 'C6'), cell(V, 'MatrixVAS Dec26_ M1 Courtesy', 'D6'), CURRENT.brackets.M1[0]],
    ['VAS Exp Cuddle row 15 (SPD 15)', cell(V, 'MatrixVAS Dec26_ Exp Cuddle', 'C15'), cell(V, 'MatrixVAS Dec26_ Exp Cuddle', 'D15'), CURRENT.brackets.EXP_CUDDLE[9]],
    ['Motor Warranty Month 1 row 7 (SPD 1.5)', cell(M, 'MOW_Month 1', 'D7'), cell(M, 'MOW_Month 1', 'E7'), CURRENT.brackets.MOW_M1[1]],
    ['Motor Warranty Exp row 13 (SPD 5)', cell(M, 'MOW_Exp', 'D13'), cell(M, 'MOW_Exp', 'E13'), CURRENT.brackets.MOW_EXP[7]],
  ];
  for (const [label, gwp, comm, pub] of spots)
    ok('spot cell — ' + label + ': ' + cents(gwp) + ' / ' + cents(comm), typeof gwp === 'number' && typeof comm === 'number' && pub
      && Math.abs(pub.gwp - cents(gwp)) < 0.005 && Math.abs(pub.comm - cents(comm)) < 0.005, JSON.stringify(pub));
}

console.log('\n4 · dialling days');
ok('December VAS sheets are built on 20 dialling days', Object.values(dec.dd).every((d) => d === 20), JSON.stringify(dec.dd));
ok('November Motor Warranty sheets are built on 20 dialling days', Object.values(mow.dd).every((d) => d === 20), JSON.stringify(mow.dd));
ok('every Motor Warranty bracket\'s gross sales = SPD × 20', Object.values(mow.plans).every((l) => l.every((b) => Math.abs(b.gross - b.spd * 20) < 1e-9)));
ok('COMM_RULES records its dialling days (20)', CURRENT && CURRENT.dd === 20, CURRENT && CURRENT.dd);
ok('4 Nov 2026 (elections) is in MTD_RULES.extraHolidays — November\'s 21 weekdays less one = 20', /extraHolidays:\s*\[[^\]]*'2026-11-04'/.test(PULSE));

console.log('\n5 · sale values and the R425 rule');
ok('R89 plans: saleValue = 89 ÷ 1.15', CURRENT && Math.abs(CURRENT.saleValue - 89 / 1.15) < 1e-9 && dec.avg.M1 === 89);
ok('Download / Upsell: 40 ÷ 1.15, as its sheet', CURRENT && CURRENT.saleValues && Math.abs(CURRENT.saleValues.EXP_DOWNUP - dec.avg.EXP_DOWNUP / 1.15) < 1e-9, JSON.stringify(dec.avg));
for (const p of ['MOW_M1', 'MOW_M2', 'MOW_EXP']) {
  const want = mow.ftc[p] * mow.perPolicy[p];
  ok(p + ': one gross sale = FTC ' + mow.ftc[p] + ' × R' + mow.perPolicy[p] + ' = R' + want + ' of net premium', CURRENT.saleValues && Math.abs(CURRENT.saleValues[p] - want) < 1e-9, CURRENT.saleValues && CURRENT.saleValues[p]);
  const f = CURRENT.premiumFloor && CURRENT.premiumFloor[p];
  const m = /under\s*R\s*([\d.]+)\D+([\d.]+)\s*%/i.exec(mow.rule[p] || '');
  ok(p + ': premiumFloor matches the sheet\'s rule ("' + (mow.rule[p] || '').trim().slice(0, 60) + '") as a 20% deduction',
    !!f && !!m && f.under === parseFloat(m[1]) && Math.abs(f.keep - (1 - parseFloat(m[2]) / 100)) < 1e-9, JSON.stringify(f));
}
ok('no VAS plan carries a premium floor', !Object.keys(CURRENT.premiumFloor || {}).some((k) => !k.startsWith('MOW_')));

console.log('\n6 · commNow — the calculator is for the NEW month while the digest is still the closed one (2026-10-01)');
{
  const fm = PULSE.match(/function commNowFor\([^)]*\)\{[\s\S]*?\n\}/);
  ok('PULSE carries commNowFor(periodFrom, nowMs)', !!fm);
  ok('agentDigestPayload publishes commNow through it', /commNow\s*:\s*[^,\n]*commNowFor\(|\.\.\.\s*\(?\s*commNowFor\(|commNowFor\([^)]*\)[\s\S]{0,80}commNow/.test(PULSE));
  if (fm) {
    // eslint-disable-next-line no-new-func
    const commNowFor = new Function('COMM_RULES', 'COMM_RULES_BY_MONTH', fm[0] + '\nreturn commNowFor;')(CURRENT, BY);
    const NOV2 = Date.parse('2026-11-02T08:00:00Z'), OCT1 = Date.parse('2026-10-01T06:00:00Z'), OCT20 = Date.parse('2026-10-20T10:00:00Z');
    const a = commNowFor('2026-10-01', NOV2);
    ok('an October period built in November carries commNow for 2026-11', a && a.month === '2026-11', JSON.stringify(a && a.month));
    ok('…with the November model (version 2026-11, 20 dialling days, Motor Warranty included)', a && a.version === '2026-11' && a.dd === 20 && a.brackets && a.brackets.MOW_EXP && a.brackets.MOW_EXP.length === CURRENT.brackets.MOW_EXP.length, a && a.version);
    ok('a September period built in October carries the PINNED October model', (commNowFor('2026-09-01', OCT1) || {}).version === '2026-10');
    ok('a November period built in November carries NO commNow (normal months stay byte-identical)', commNowFor('2026-11-01', NOV2) === undefined);
    ok('an October period built in October carries none', commNowFor('2026-10-01', OCT20) === undefined);
    ok('the month is SAST, not UTC (23:30 UTC on 31 Oct is already 1 Nov)', (commNowFor('2026-10-01', Date.parse('2026-10-31T23:30:00Z')) || {}).month === '2026-11');
  }
}

/* ------------------------------------------------------------------------------------------------------------------
 * 7 · VEHICLE TRACKING (Matrix VT Comm Model_December26.xlsx) — the acceptance oracle for the VT calculator.
 *
 * The structural difference from VAS: the bracket key is FITMENTS, not an ex-VAT premium. The sheet derives them
 *   FPD      = SPD × Fitment %      (=A6*$B$3, a live formula)
 *   Fitments = FPD × DD             (=B6*$B$2, a live formula)
 * while Comm (column D) is a PASTED VALUE — no formula — so a bracket is read as {fitments, comm} and never
 * recomputed from the SPD. Both derived columns carry float dust (C6 = 20.999999999999996 for 21 fitments), so
 * everything is compared at the cent.
 *
 * Three modifiers, all worded "based on total comm earnings":
 *   · Ins Opt in   F7:G10 — identical on all five sheets
 *   · Referral %   F13:G14 — Referrals_Exp and Digital_Exp ONLY
 *   · Premium floor D2 (merged D2:D3) — on four sheets; Digital_Exp has NO D2 at all, so Digital has no floor.
 *     That last one is derived from an OMISSION, which is why it is asserted here rather than assumed.
 * ---------------------------------------------------------------------------------------------------------------- */
console.log('\n7 · Vehicle Tracking — the bracket key is FITMENTS, not premium');
const VT_OF = (name) => /digital/i.test(name) ? 'VT_DIGITAL_EXP' : /referral/i.test(name) ? 'VT_REF_EXP'
  : /month 1/i.test(name) ? 'VT_PRED_M1' : /month 2/i.test(name) ? 'VT_PRED_M2'
  : /predictive/i.test(name) ? 'VT_PRED_EXP' : null;

/* this suite's OWN reader, by cell address — it shares no code with tools/gen-comm-model.mjs */
function readVtHere(file) {
  const wb = XLSX.readFile(path.join(DOCS, file)), out = {};
  for (const s of wb.SheetNames) {
    const plan = VT_OF(s); if (!plan) continue;
    const ws = wb.Sheets[s], at = (a) => (ws[a] ? ws[a].v : undefined);
    const band = (r) => (at('F' + r) === undefined ? null : { label: String(at('F' + r)).trim(), adj: at('G' + r) });
    const rows = [];
    for (let r = 6; r <= 40; r++) {
      if (typeof at('A' + r) !== 'number') break;
      rows.push({ spd: at('A' + r), fitments: cents(at('C' + r)), comm: cents(at('D' + r)) });
    }
    out[plan] = {
      dd: at('B2'), fitRate: at('B3'), rows,
      floorNote: at('D2') === undefined ? null : String(at('D2')),
      optIn: [7, 8, 9, 10].map(band),
      referral: at('F13') === undefined ? null : { title: String(at('F13')).trim(), band: band(14) },
    };
  }
  return out;
}
const vt = readVtHere('Matrix VT Comm Model_December26.xlsx');
const VT_PLANS = ['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP', 'VT_DIGITAL_EXP'];
ok('the VT workbook has its five plans', VT_PLANS.every((p) => vt[p] && vt[p].rows.length), Object.keys(vt).join(', '));

/* the workbook's own figures, row for row — the table a VT bracket set must reproduce to the cent */
const VT_EXPECT = {
  VT_PRED_M1: { fitRate: 0.7, rows: [[1.5, 21, 1499.59], [1.75, 24.5, 1750], [2, 28, 2000], [2.25, 31.5, 2811.38],
    [2.5, 35, 4529.44], [2.75, 38.5, 5497.8], [3, 42, 6372.45], [3.5, 49, 8090.51], [4, 56, 9996]] },
  VT_PRED_M2: { fitRate: 0.8, rows: [[1.75, 28, 1749.3], [2, 32, 2142], [2.25, 36, 3213], [2.5, 40, 5176.5],
    [2.75, 44, 6283.2], [3, 48, 7282.8], [3.5, 56, 9246.3], [4, 64, 11424]] },
  VT_PRED_EXP: { fitRate: 0.8, rows: [[2, 32, 2142], [2.25, 36, 3213], [2.5, 40, 5176.5], [2.75, 44, 6283.2],
    [3, 48, 7282.8], [3.5, 56, 9246.3], [4, 64, 11424]] },
  VT_REF_EXP: { fitRate: 0.8, rows: [[2.5, 40, 2126.25], [2.75, 44, 3150], [3, 48, 5024.25], [3.5, 56, 6048],
    [4, 64, 7497], [4.5, 72, 9324], [5, 80, 12600]] },
  VT_DIGITAL_EXP: { fitRate: 0.85, rows: [[5, 85, 2500], [6, 102, 4000], [6.5, 110.5, 5500], [7, 119, 6750],
    [7.5, 127.5, 8000], [8, 136, 9500], [9, 153, 11250]] },
};
for (const p of VT_PLANS) {
  const got = vt[p] || { rows: [] }, want = VT_EXPECT[p];
  ok(p + ': 20 dialling days and fitment ' + (want.fitRate * 100) + '%', got.dd === 20 && got.fitRate === want.fitRate,
    'dd ' + got.dd + ', fitment ' + got.fitRate);
  ok(p + ': ' + want.rows.length + ' rows, every fitment and rand to the cent',
    got.rows.length === want.rows.length && want.rows.every((w, i) => got.rows[i]
      && got.rows[i].spd === w[0] && got.rows[i].fitments === w[1] && got.rows[i].comm === w[2]),
    got.rows.length + ' rows: ' + JSON.stringify(got.rows.slice(0, 2)));
  /* Fitments really is SPD × fitment% × DD — proven, not assumed, because the calculator keys on fitments */
  ok(p + ': fitments = SPD × fitment % × DD',
    got.rows.every((r) => Math.abs(r.fitments - r.spd * got.fitRate * got.dd) < 0.005));
}
/* the opt-in table, identical on all five sheets. The sheet writes "< 70%" then "71% - 85%", so 70–71% falls in no
   band; the calculator resolves it into the +5% band (the penalty applies strictly UNDER 70%, as the VAS/Motor
   Warranty premium floor is also written "under"). Asserted here so the gap is a recorded reading, not an accident. */
{
  const want = [['< 70%', -0.2], ['71% - 85%', 0.05], ['86% - 95%', 0.075], ['96% - 100%', 0.1]];
  const same = VT_PLANS.filter((p) => JSON.stringify((vt[p] || {}).optIn)
    === JSON.stringify(want.map(([label, adj]) => ({ label, adj }))));
  ok('Ins Opt in is the same four bands on all five sheets (−20 % / +5 % / +7.5 % / +10 %)', same.length === 5,
    'matched: ' + same.join(', ') + ' — got ' + JSON.stringify((vt.VT_PRED_M1 || {}).optIn));
}
/* the referral rule is ONE band, on two sheets */
{
  const withRef = VT_PLANS.filter((p) => (vt[p] || {}).referral);
  ok('Referral % is on Referrals_Exp and Digital_Exp only',
    JSON.stringify(withRef) === JSON.stringify(['VT_REF_EXP', 'VT_DIGITAL_EXP']), withRef.join(', '));
  ok('…and is a single band: under 25 % → −20 %', withRef.every((p) => vt[p].referral.band
    && /^<\s*25%$/.test(vt[p].referral.band.label) && vt[p].referral.band.adj === -0.2),
    JSON.stringify(withRef.map((p) => vt[p].referral.band)));
}
/* the premium floor, and the omission that matters */
{
  const withFloor = VT_PLANS.filter((p) => (vt[p] || {}).floorNote);
  ok('the R189 premium floor is written on the four Predictive/Referrals sheets',
    JSON.stringify(withFloor) === JSON.stringify(['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP']), withFloor.join(', '));
  ok('…as "under R189 → 20 % of total earnings deducted"', withFloor.every((p) =>
    /under\s*R?189/i.test(vt[p].floorNote) && /20%\s*of\s*total\s*earnings/i.test(vt[p].floorNote)),
    JSON.stringify((vt.VT_PRED_M1 || {}).floorNote));
  ok('Digital_Exp has NO premium floor (no D2 on that sheet) — an omission, so it is asserted, never assumed',
    !(vt.VT_DIGITAL_EXP || {}).floorNote, JSON.stringify((vt.VT_DIGITAL_EXP || {}).floorNote));
}
/* Comm is a pasted value, not a formula: a bracket is read, never recomputed. Checked on the raw cells. */
{
  const ws = XLSX.readFile(path.join(DOCS, 'Matrix VT Comm Model_December26.xlsx'), { cellFormula: true })
    .Sheets['Predictive_Month 1'];
  ok('FPD and Fitments are live formulas (=A6*$B$3, =B6*$B$2)',
    /A6\*\$B\$3/.test((ws.B6 || {}).f || '') && /B6\*\$B\$2/.test((ws.C6 || {}).f || ''),
    JSON.stringify([(ws.B6 || {}).f, (ws.C6 || {}).f]));
  ok('Comm is a PASTED VALUE — so the calculator reads the bracket and never derives it', !(ws.D6 || {}).f,
    JSON.stringify((ws.D6 || {}).f));
}

/* ------------------------------------------------------------------------------------------------------------------
 * 8 · the PUBLISHED VT model must be the workbook — VT_COMM_RULES in nicks_code/vt-engine.js.
 *
 * Same contract as COMM_RULES above: the workbook is the record, the code is a copy, and a cent of drift fails here.
 * It lives in the ENGINE (not agent/vt-view.js) because VT's rule is "the engine decides and every page paints", and
 * it is its OWN constant beside VT_RULES because a commission model has its own review cycle — exactly as COMM_RULES
 * sits beside MTD_RULES on the VAS side.
 * ---------------------------------------------------------------------------------------------------------------- */
console.log('\n8 · the published VT model (VT_COMM_RULES) is the December workbook');
{
  const VTSRC = fs.readFileSync(path.join(ROOT, 'nicks_code', 'vt-engine.js'), 'utf8');
  const braced = (s, re) => {
    const m = s.match(re); if (!m) return null;
    const open = s.indexOf('{', m.index); let d = 0;
    for (let j = open; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}') { d--; if (!d) return s.slice(open, j + 1); } }
    return null;
  };
  const src = braced(VTSRC, /\b(?:var|let|const)\s+VT_COMM_RULES\s*=/);
  // eslint-disable-next-line no-eval
  const VTC = src ? eval('(' + src + ')') : null;
  ok('vt-engine.js carries VT_COMM_RULES for December', !!VTC && VTC.version === '2026-12', VTC && VTC.version);
  if (VTC) {
    ok('VT_COMM_RULES.dd is the workbook\'s 20 dialling days', VTC.dd === 20, String(VTC.dd));
    ok('VT_COMM_RULES.projection is the workbook\'s own: workbook-spd (spec 080)', VTC.projection === 'workbook-spd', String(VTC.projection));
    for (const p of VT_PLANS) {
      const want = vt[p], got = (VTC.brackets || {})[p] || [];
      ok(p + ': published fitment % = the workbook\'s', (VTC.fitRate || {})[p] === want.fitRate,
        (VTC.fitRate || {})[p] + ' vs ' + want.fitRate);
      ok(p + ': published brackets = the workbook, fitment and rand for rand',
        got.length === want.rows.length && want.rows.every((r, i) => got[i]
          && cents(got[i].fitments) === r.fitments && cents(got[i].comm) === r.comm),
        got.length + ' vs ' + want.rows.length + ' rows');
      /* spec 080: the calculator projects from SALES a day, so each row carries the sheet's column A too */
      ok(p + ': every published bracket carries the workbook\'s SPD (column A)',
        got.length === want.rows.length && want.rows.every((r, i) => got[i] && got[i].spd === r.spd),
        JSON.stringify(got.map((b) => b.spd)) + ' vs ' + JSON.stringify(want.rows.map((r) => r.spd)));
    }
    /* the modifiers, and WHICH plans each one touches — the Digital omission is the one that would go unnoticed */
    ok('opt-in: a penalty strictly under 70 %, then +5 / +7.5 / +10 by upper bound',
      VTC.optIn && VTC.optIn.penaltyUnder === 0.70 && VTC.optIn.penalty === -0.2
      && JSON.stringify((VTC.optIn.bands || []).map((b) => [b.upTo, b.adj])) === JSON.stringify([[0.85, 0.05], [0.95, 0.075], [1, 0.1]]),
      JSON.stringify(VTC.optIn));
    ok('referral: under 25 % → −20 %, on Referrals and Digital only',
      VTC.referral && VTC.referral.penaltyUnder === 0.25 && VTC.referral.penalty === -0.2
      && JSON.stringify(VTC.referral.plans) === JSON.stringify(['VT_REF_EXP', 'VT_DIGITAL_EXP']),
      JSON.stringify(VTC.referral));
    ok('premium floor: under R189 → −20 %, and NOT on Digital (the workbook omits it there)',
      VTC.premiumFloor && VTC.premiumFloor.penaltyUnder === 189 && VTC.premiumFloor.penalty === -0.2
      && JSON.stringify(VTC.premiumFloor.plans) === JSON.stringify(['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP']),
      JSON.stringify(VTC.premiumFloor));
    /* the commission model's fitment % is NOT the scoring rule book's fitment budget: the two documents disagree on
       Referral (0.80 comm vs 0.85 budget) and Predictive M2 (0.80 vs 0.75) and have their own review cycles, like
       COMM_RULES beside MTD_RULES. Asserted so neither is ever "fixed" to match the other by accident. */
    ok('the comm fitment % is read from VT_COMM_RULES, never from the scoring budget',
      VTC.fitRate.VT_REF_EXP === 0.8 && VTC.fitRate.VT_PRED_M2 === 0.8,
      'referral ' + VTC.fitRate.VT_REF_EXP + ', predictive M2 ' + VTC.fitRate.VT_PRED_M2);
    /* a plan key per sub-campaign × tenure, and Scheduling deliberately has none (no December workbook) */
    const planOf = (VTSRC.match(/function vtCommPlan\([\s\S]{0,600}?\n\}/) || [])[0];
    ok('vt-engine.js carries vtCommPlan(sub, tenure)', !!planOf);
    if (planOf) {
      // eslint-disable-next-line no-new-func
      const f = new Function(planOf + '\nreturn vtCommPlan;')();
      const cases = [['predictive', 'M1', 'VT_PRED_M1'], ['predictive', 'M2', 'VT_PRED_M2'], ['predictive', 'Exp', 'VT_PRED_EXP'],
        ['referral', 'M1', 'VT_REF_EXP'], ['referral', 'Exp', 'VT_REF_EXP'], ['digital', 'M2', 'VT_DIGITAL_EXP'],
        ['scheduling', 'Exp', 'VT_SCHED'], ['', 'Exp', null]];
      const wrong = cases.filter(([s, t, want]) => f(s, t) !== want).map(([s, t, want]) => s + '/' + t + '→' + f(s, t) + ' want ' + want);
      ok('…mapping every sub-campaign × tenure, Scheduling to its own sheet (VT_SCHED, spec 080)', !wrong.length, wrong.join('; '));
      ok('…and every plan it can return has brackets published', cases.map(([s, t]) => f(s, t)).filter(Boolean)
        .every((p) => (VTC.brackets || {})[p] && VTC.brackets[p].length));
    }
    /* THE MODEL MUST TRAVEL. Agent Analytics loads agent/vt-view.js and NOT the engine, so a calculator there can
       only work if the digest carries the model and each agent's plan — and it must do so on an EMPTY cycle too,
       or the calculator is dead for the first days of every month, which is exactly when an agent opens it. */
    const VTE = createRequire(import.meta.url)(path.join(ROOT, 'nicks_code', 'vt-engine.js'));
    const empty = VTE.emptyCyclePayload('2026-12', {});
    ok('the digest publishes the model (an empty cycle too — the calculator works from day one)',
      !!empty.vtComm && empty.vtComm.version === '2026-12' && !!empty.vtComm.brackets, JSON.stringify(empty.vtComm && empty.vtComm.version));
    ok('…and it is the SAME object the engine resolves per cycle, never a second copy',
      empty.vtComm === VTE.VT_COMM_RULES && VTE.vtCommFor('2026-12') === VTE.VT_COMM_RULES);
    ok('a cycle with no pinned model falls back to the current one (nothing pinned yet — December is VT comm month 1)',
      VTE.vtCommFor('2027-06') === VTE.VT_COMM_RULES);
    ok('vt-engine.js exposes the published model so vt-view.js never needs the engine',
      VTE.VT_COMM_RULES === VTC || JSON.stringify(VTE.VT_COMM_RULES) === JSON.stringify(VTC));
  }
}

/* ------------------------------------------------------------------------------------------------------------------
 * 9 · the VT CALCULATOR pays the workbook's own figure — agent/vt-view.js driven by the REAL commCalc.
 *
 * The strongest oracle available: stand an agent exactly on a bracket (the sheet's own fitments over the sheet's own
 * 20 dialling days, every day worked) and the projection must be that bracket's rand to the cent. Pro-rata inside a
 * bracket collapses to the bracket amount at its own point, so every row of every plan is checkable, and it runs
 * through the commission maths agent/index.html actually ships rather than a copy of it.
 * ---------------------------------------------------------------------------------------------------------------- */
console.log('\n9 · the VT calculator (agent/vt-view.js) pays the workbook, through the real commCalc');
{
  const AGENT = fs.readFileSync(path.join(ROOT, 'agent', 'index.html'), 'utf8');
  const grab = (name) => (AGENT.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')) || [])[0];
  const srcCF = grab('commissionFor'), srcCC = grab('commCalc');
  ok('agent/index.html still carries commissionFor() and commCalc() for the VT calculator to reuse', !!srcCF && !!srcCC);
  const vm = await import('node:vm');
  const escF = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ctx = { num: (v, dp) => (v == null || isNaN(v) ? '—' : Number(v).toFixed(dp || 0)), R: String, esc: escF, ICON: {},
    TL_VIEWS: [], LIVE_SAFE_VIEWS: [], CM_VIEWS: [], MONTHS: ['Jan'], console, Math, isNaN, Number, String, JSON };
  ctx.window = ctx; vm.createContext(ctx);
  if (srcCF && srcCC) vm.runInContext(srcCF + '\n' + srcCC, ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'agent', 'vt-view.js'), 'utf8'), ctx);
  const V = ctx.VTView;
  ok('vt-view.js exposes the calculator for this check', !!V && typeof V._vtComm === 'function' && typeof V._optInAdj === 'function');

  if (V && V._vtComm) {
    const VTC2 = (() => { const VTE = createRequire(import.meta.url)(path.join(ROOT, 'nicks_code', 'vt-engine.js')); return VTE.VT_COMM_RULES; })();
    /* nothing measured and nothing typed → no modifier applies, so the projection is the bracket itself */
    /* spec 080: the calculator projects from SALES a day, as the workbook does, so an agent "on a bracket" sells that
       bracket's SPD (fitments ÷ fitment % ÷ DD) */
    const bare = (plan, fit) => ({ spd: fit / ((VTC2.fitRate[plan] || 1) * VTC2.dd), fitments: fit, completedDays: VTC2.dd, totalDays: VTC2.dd, referralPct: null, avgPremium: null });
    for (const p of VT_PLANS) {
      const rows = VTC2.brackets[p];
      const off = rows.map((b, i) => {
        const r = V._vtComm(p, VTC2, bare(p, b.fitments), 0, null);
        return r && Math.abs(r.gross - b.comm) < 0.005 && Math.abs(r.projection - b.comm) < 0.005
          ? null : 'row ' + (i + 1) + ' (' + b.fitments + ' fit) → ' + (r ? cents(r.projection) : 'null') + ' want ' + b.comm;
      }).filter(Boolean);
      ok(p + ': standing on each bracket pays that bracket, to the cent (' + rows.length + ' rows)', !off.length, off.slice(0, 3).join('; '));
    }
    /* the opt-in bands, including the sliver the sheet leaves between "<" and the first banded range */
    const band = (v) => V._optInAdj(VTC2.optIn, v);
    const bandCases = [[null, null], [0, -0.2], [0.5, -0.2], [0.699, -0.2], [0.70, 0.05], [0.71, 0.05], [0.85, 0.05],
      [0.851, 0.075], [0.95, 0.075], [0.951, 0.1], [1, 0.1], [1.2, 0.1]];
    const bandOff = bandCases.filter(([v, w]) => band(v) !== w).map(([v, w]) => v + '→' + band(v) + ' want ' + w);
    ok('opt-in bands: a penalty strictly under the threshold, the sliver above it takes the first positive band, and the top band is open',
      !bandOff.length, bandOff.join('; '));
    /* THE MODIFIERS SUM, THEY DO NOT COMPOUND. The workbook words all three "based on total comm earnings", and the
       worst case is the proof: +10 % − 20 % − 20 % is × 0.70, where compounding would give × 0.704. */
    {
      const inp = { spd: 40 / (VTC2.fitRate.VT_REF_EXP * VTC2.dd), fitments: 40, completedDays: VTC2.dd, totalDays: VTC2.dd, referralPct: 0.1, avgPremium: 100 };
      const r = V._vtComm('VT_REF_EXP', VTC2, inp, 0, 1);
      ok('Referrals with every modifier against them is × 0.70 — summed, not compounded (× 0.704 would be compounding)',
        r && Math.abs(r.factor - 0.70) < 1e-9, r && r.factor);
      ok('…and the paid figure is that factor on the bracket', r && Math.abs(r.projection - r.gross * 0.70) < 0.005);
    }
    /* Digital has NO premium floor, so the same bad premium costs it nothing */
    {
      const inp = { spd: 85 / (VTC2.fitRate.VT_DIGITAL_EXP * VTC2.dd), fitments: 85, completedDays: VTC2.dd, totalDays: VTC2.dd, referralPct: 0.1, avgPremium: 100 };
      const dig = V._vtComm('VT_DIGITAL_EXP', VTC2, inp, 0, 1);
      const pre = V._vtComm('VT_PRED_EXP', VTC2, { ...inp, spd: 32 / (VTC2.fitRate.VT_PRED_EXP * VTC2.dd), fitments: 32, referralPct: null }, 0, 1);
      ok('Digital: a premium under the floor costs nothing (its sheet has no floor) — opt-in + referral only, × 0.90',
        dig && Math.abs(dig.factor - 0.90) < 1e-9, dig && dig.factor);
      ok('Predictive: the same premium DOES bite — +10 % − 20 % = × 0.90, with no referral rule on that sheet',
        pre && Math.abs(pre.factor - 0.90) < 1e-9, pre && pre.factor);
      ok('…and a Predictive sheet is never given a referral modifier',
        pre && !pre.mods.some((m) => m.k === 'referral'), pre && pre.mods.map((m) => m.k).join(','));
    }
    /* AN ABSENCE IS NEVER A NOUGHT: an unmeasured modifier is left out of the sum, not counted as zero or as a penalty */
    {
      const r = V._vtComm('VT_PRED_EXP', VTC2, bare('VT_PRED_EXP', 32), 0, null);
      ok('an untyped opt-in is left OUT of the sum, never treated as 0 % (which would be the −20 % penalty)',
        r && r.factor === 1 && r.unmeasured >= 1 && r.mods[0].adj === null, r && JSON.stringify([r.factor, r.unmeasured]));
      const z = V._vtComm('VT_PRED_EXP', VTC2, bare('VT_PRED_EXP', 32), 0, 0);
      ok('…but a real 0 % opt-in IS the penalty — a nought typed is an outcome, not an absence',
        z && Math.abs(z.factor - 0.8) < 1e-9, z && z.factor);
    }
    /* the guards that keep the page alive: no sheet, no model, no worked day */
    ok('no plan → null, never a throw and never a zero', V._vtComm(null, VTC2, bare('x', 1), 0, null) === null);
    ok('no model published → null', V._vtComm('VT_PRED_EXP', null, bare('x', 1), 0, null) === null);
    /* spec 075 overturned "no worked day → null": that was the owner's "nothing to project from" screenshot. A month
       with no worked day now answers with its first payout (above); only a month with no working days at all has
       nothing to project over. */
    ok('no working days in the month at all → null (nothing to project over, so nothing is claimed)',
      V._vtComm('VT_PRED_EXP', VTC2, { fitments: 0, completedDays: 0, totalDays: 0, referralPct: null, avgPremium: null }, 0, null) === null);
    /* one extra sale a day adds exactly the sheet's fitment % of a fitment a day — the workbook's own FPD identity */
    {
      const inp = bare('VT_PRED_M1', 21);
      const a = V._vtComm('VT_PRED_M1', VTC2, { ...inp, completedDays: 10 }, 0, null);
      const b = V._vtComm('VT_PRED_M1', VTC2, { ...inp, completedDays: 10 }, 1, null);
      const want = VTC2.fitRate.VT_PRED_M1 * (VTC2.dd - 10);
      ok('the what-if adds SPD × fitment % × remaining days of fitments, not sales',
        a && b && Math.abs((b.whatIf.newPremium - a.metrics.premiumProjected) - want) < 1e-9,
        b && (b.whatIf.newPremium - a.metrics.premiumProjected) + ' want ' + want);
      /* spec 075 T007(c): the VAS what-if is +1 / +2 / +3 sales a day; each adds n × fitment share × remaining days
         of fitments */
      const off = [1, 2, 3].filter((n) => {
        const w = V._vtComm('VT_PRED_M1', VTC2, { ...inp, completedDays: 10 }, n, 1);
        return !w || Math.abs((w.whatIf.newPremium - w.metrics.premiumProjected) - n * VTC2.fitRate.VT_PRED_M1 * (VTC2.dd - 10)) > 1e-9;
      });
      ok('+1 / +2 / +3 sales a day each add n × fitment share × remaining days of fitments', !off.length, off.join(','));
    }
    /* spec 075 T007(a): A MONTH WITH NO WORKED DAY STILL ANSWERS — VAS calcRun's baseline (one virtual day with nothing
       done, over the month's working days + 1), so the hero can name the first payout and what it takes. On every sheet
       the first rung is the payout, its fitments are the whole gap, and the ask a day is spread over the month. */
    {
      const wrong = VT_PLANS.map((p) => {
        const r = V._vtComm(p, VTC2, { fitments: 0, completedDays: 0, totalDays: VTC2.dd, referralPct: null, avgPremium: null }, 0, null);
        const b0 = VTC2.brackets[p][0];
        if (!r) return p + ': null';
        if (!r.newMonth) return p + ': not flagged newMonth';
        if (!r.nextMove || Math.abs(r.nextMove.nextComm - b0.comm) > 0.005) return p + ': first payout ' + (r.nextMove && r.nextMove.nextComm) + ' want ' + b0.comm;
        if (Math.abs(r.nextMove.gap - b0.fitments) > 1e-9) return p + ': gap ' + r.nextMove.gap + ' want ' + b0.fitments;
        if (r.metrics.remainingDays !== VTC2.dd) return p + ': remaining ' + r.metrics.remainingDays + ' want ' + VTC2.dd;
        return null;
      }).filter(Boolean);
      ok('no worked day: every sheet names its first payout and the full fitments it takes, over the whole month (5 sheets)', !wrong.length, wrong.join('; '));
      const dg = V._vtComm('VT_DIGITAL_EXP', VTC2, { fitments: 0, completedDays: 0, totalDays: VTC2.dd, referralPct: null, avgPremium: null }, 0, null);
      ok('…Digital: R2 500 for 85 fitments, about 5 a day over 20 days (85 ÷ 20 rounded up)',
        dg && dg.nextMove && dg.nextMove.nextComm === 2500 && dg.nextMove.gap === 85 && Math.ceil(dg.nextMove.gap / dg.metrics.remainingDays) === 5,
        dg && JSON.stringify([dg.nextMove && dg.nextMove.nextComm, dg.nextMove && dg.nextMove.gap, dg.metrics.remainingDays]));
      ok('…and the projection on a month with nothing done is R0, never a guess', dg && dg.projection === 0, dg && String(dg.projection));
    }
    /* the page renders for a VT agent on every sheet, and says so plainly when there is nothing to price */
    if (V._calcHTML) {
      const me = { code: 'CB1', name: 'A', mtd: { fitDone: 40, workingDays: 10, sales: 50, current: 50, spd: 5, value: 12000 }, leads: { referral: { sales: 30 } }, commPlan: 'VT_REF_EXP' };
      const d = { vtComm: VTC2, workingDays: VTC2.dd, period: { key: '2026-12', from: '2026-11-26', to: '2026-12-25' } };
      V._setCalc(null, 0);
      const h = V._calcHTML(d, me);
      ok('the calculator renders for a VT agent and names the sheet it pays on', /Projected Commission Calculator/.test(h) && /Referrals/.test(h), h.slice(0, 120));
      ok('…shows the brackets in fitments and the modifier table', /Fitments/.test(h) && /Modifier/.test(h));
      ok('…and tells an untyped agent to type the opt-in rather than quietly penalising them', /not applied/.test(h));
      const noPlan = V._calcHTML(d, { ...me, commPlan: null });
      ok('an agent on a sub-campaign with no sheet is told so, not shown someone else\'s brackets',
        /no commission sheet/.test(noPlan) && !/Fitments<\/th>/.test(noPlan), noPlan.slice(0, 160));
      const noModel = V._calcHTML({ ...d, vtComm: null }, me);
      ok('no published model → words, never a blank or a zero', /has not been published/.test(noModel));
      /* the measured inputs really are read off the published row */
      const inp = V._commInputs(d, me);
      /* REFERRAL % IS NOT MEASURED. The workbook never says what it is a share OF, and the obvious measure (sales on
         referral leads) would read ~0 % for every Digital agent and ~100 % for every Referrals agent — fixed on both
         sheets the rule sits on. So it is typed, and an untyped value stays out of the sum. */
      ok('referral % is NOT measured — the workbook does not define it, so it is typed and left out until it is',
        inp.referralPct === null, String(inp.referralPct));
      const dg = V._vtComm('VT_DIGITAL_EXP', VTC2, { spd: 85 / (VTC2.fitRate.VT_DIGITAL_EXP * VTC2.dd), fitments: 85, completedDays: VTC2.dd, totalDays: VTC2.dd, referralPct: null, avgPremium: 100 }, 0, null);
      ok('a Digital agent with no referral typed is NOT docked 20 % — a guessed measure must never become a silent cut',
        dg && dg.factor === 1, dg && dg.factor);
      /* the referral box is offered only where the rule exists */
      V._setCalc(null, 0, null);
      const refPage = V._calcHTML(d, me), predPage = V._calcHTML(d, { ...me, commPlan: 'VT_PRED_EXP' });
      ok('the Referrals page offers a Referral % box', /data-vtcalc="referral"/.test(refPage));
      ok('a Predictive page does not — it cannot change what that agent is paid', !/data-vtcalc="referral"/.test(predPage));
      ok('average premium is the fitted value over the units fitted, VAT included as the floor is written',
        Math.abs(inp.avgPremium - 300) < 1e-9, String(inp.avgPremium));
    }
  }
}

/* ----------------------------------------------------------------------------------------------------------------
 * 10 · SCHEDULING (spec 080; owner 2026-12-08: "use the VT comms structure I gave you, and build the calculator out exactly
 * like that for vehicle tracking"). Matrix VT Scheduling Comm Model_November26.xlsx — the latest Scheduling workbook;
 * December has none, so November's sheet is the model in force (the VAS precedent: a month with no new sheet rolls).
 *   Sheet "Scheduling Comm Model": D2 dialling days; F new scheduled per day; G = F × D2 scheduled a month (a live
 *   formula); H Commission; I "Comm - 80% + Fitment Rate" (paid on top when the fitment rate on their scheduled cases is
 *   80 % or more); J = H + I. Sheet "Senior Scheduler": three prizes, 1st and 2nd.
 * ---------------------------------------------------------------------------------------------------------------- */
console.log('\n10 · Scheduling — the bracket key is CASES SCHEDULED, with the 80 % fitment bonus and the Senior Scheduler prizes');
{
  const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
  const SF = path.join(ROOT, '..', 'reference', 'docs', 'Matrix VT Scheduling Comm Model_November26.xlsx');
  ok('the Scheduling workbook is on file (reference/docs)', fs.existsSync(SF), SF);
  const VTE = createRequire(import.meta.url)(path.join(ROOT, 'nicks_code', 'vt-engine.js')), C = VTE.VT_COMM_RULES, S = C && C.sched;
  ok('VT_COMM_RULES carries a Scheduling plan (VT_SCHED) and its sched block', !!S && !!(C.brackets || {}).VT_SCHED, JSON.stringify(Object.keys(C || {})));
  ok('a Scheduling agent is priced on VT_SCHED (never "no sheet")', VTE.vtCommPlan('scheduling', 'Exp') === 'VT_SCHED' && VTE.vtCommPlan('scheduling', 'M1') === 'VT_SCHED');
  if (fs.existsSync(SF) && S) {
    const wb = XLSX.readFile(SF), main = wb.Sheets[wb.SheetNames.find((n) => /scheduling comm/i.test(n))], sen = wb.Sheets[wb.SheetNames.find((n) => /senior/i.test(n))];
    const at = (ws, a) => (ws && ws[a] ? ws[a].v : undefined);
    const dd = at(main, 'D2'), rows = [];
    for (let r = 4; r <= 40 && typeof at(main, 'F' + r) === 'number'; r++) rows.push({ perDay: at(main, 'F' + r), scheduled: cents(at(main, 'G' + r)), comm: at(main, 'H' + r), bonus: at(main, 'I' + r), total: at(main, 'J' + r) });
    ok('the sheet: ' + rows.length + ' brackets on ' + dd + ' dialling days', rows.length === 5 && dd === 20, JSON.stringify(rows));
    eq('VT_SCHED brackets = F (per day), G (scheduled a month) and H (commission), row for row', C.brackets.VT_SCHED, rows.map((x) => ({ spd: x.perDay, fitments: x.scheduled, comm: x.comm })));
    eq('sched.brackets carry the per-day key and the bonus (col I) as the workbook writes them', S.brackets, rows.map((x) => ({ perDay: x.perDay, scheduled: x.scheduled, comm: x.comm, bonus: x.bonus })));
    ok('every row: Total (J) = Commission (H) + bonus (I)', rows.every((x) => Math.abs(x.total - (x.comm + x.bonus)) < 0.005));
    ok('the bonus is the commission again on every row — so it is a +100 % modifier when the fitment rate is 80 %+',
      rows.every((x) => x.bonus === x.comm) && S.bonus && S.bonus.atLeast === 0.8 && S.bonus.adj === 1, JSON.stringify(S.bonus));
    ok('one scheduled case per "sale" (the what-if adds scheduled cases a day, not fitments)', C.fitRate.VT_SCHED === 1);
    eq('the dialling days the thresholds were built on', S.dd, dd);
    const prizes = [2, 3, 4].map((r) => ({ label: String(at(sen, 'E' + r)).trim(), first: at(sen, 'F' + r), second: at(sen, 'G' + r) }));
    eq('Senior Scheduler prizes: label, 1st and 2nd, off the sheet', S.prizes.map((p) => ({ label: p.label, first: p.first, second: p.second })), prizes);
    eq('…each prize ranks on its own measure', S.prizes.map((p) => [p.k, !!p.lower, p.atLeast == null ? null : p.atLeast]), [['fitRate', false, 0.8], ['fitted', false, null], ['canRate', true, null]]);
    ok('opt-in, referral and the premium floor are NOT on the Scheduling sheet', [C.optIn, C.referral, C.premiumFloor].every((t) => t && t.plans && t.plans.indexOf('VT_SCHED') === -1));
  }
  /* the calculator, through the real commCalc */
  const AGENT = fs.readFileSync(path.join(ROOT, 'agent', 'index.html'), 'utf8');
  const grab = (name) => (AGENT.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')) || [])[0];
  const vm = await import('node:vm');
  const escF = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ctx = { num: (v, dp) => (v == null || isNaN(v) ? '—' : Number(v).toFixed(dp || 0)), R: String, esc: escF, ICON: {},
    TL_VIEWS: [], LIVE_SAFE_VIEWS: [], CM_VIEWS: [], MONTHS: ['Jan'], console, Math, isNaN, Number, String, JSON };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(grab('commissionFor') + '\n' + grab('commCalc'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'agent', 'vt-view.js'), 'utf8'), ctx);
  const V = ctx.VTView;
  if (V && V._vtComm && S) {
    const at = (n, fr) => V._vtComm('VT_SCHED', C, { fitments: n, completedDays: 20, totalDays: 20, schedFitRate: fr }, 0, null);
    const off = C.brackets.VT_SCHED.map((b, i) => { const r = at(b.fitments, 0.5); return r && Math.abs(r.projection - b.comm) < 0.005 ? null : 'row ' + (i + 1) + ' → ' + (r && r.projection) + ' want ' + b.comm; }).filter(Boolean);
    ok('standing on each bracket with a fitment rate under 80 % pays that bracket (5 rows)', !off.length, off.join('; '));
    const r85 = at(420, 0.85), r79 = at(420, 0.79), rN = at(420, null);
    const pr = 420 * 750 / 400; /* commCalc pro-rates on the bracket's own rate, as on every VAS and VT sheet: 21 a day = R787.50 */
    ok('21 a day (420) with 85 % fitted: R787.50 + the same again = R1,575 — the bonus doubles it', r85 && Math.abs(r85.projection - 2 * pr) < 0.005 && Math.abs(r85.gross - pr) < 0.005, r85 && JSON.stringify([r85.gross, r85.projection]));
    ok('…at 79 %: R787.50, no bonus', r79 && Math.abs(r79.projection - pr) < 0.005, r79 && String(r79.projection));
    ok('…with no fitment rate measured: R787.50, the bonus "not applied" in words — never assumed either way', rN && Math.abs(rN.projection - pr) < 0.005 && rN.mods.length === 1 && rN.mods[0].k === 'fitBonus' && rN.mods[0].adj === null, rN && JSON.stringify(rN.mods));
    ok('the only modifier on the Scheduling sheet is the fitment bonus (no opt-in, referral or premium floor)', r85 && r85.mods.map((m) => m.k).join() === 'fitBonus');
    const r0 = at(300, 0.9);
    ok('below the first bracket (15 a day): R0, and the gap to 360 named', r0 && r0.projection === 0 && r0.nextMove && Math.abs(r0.nextMove.gap - 60) < 1e-9, r0 && JSON.stringify([r0.projection, r0.nextMove && r0.nextMove.gap]));
    const w = V._vtComm('VT_SCHED', C, { fitments: 180, completedDays: 10, totalDays: 20, schedFitRate: 0.9 }, 2, null);
    ok('+2 a day adds 2 × remaining days of SCHEDULED cases', w && Math.abs((w.whatIf.newPremium - w.metrics.premiumProjected) - 20) < 1e-9, w && String(w.whatIf.newPremium - w.metrics.premiumProjected));
    /* the page */
    const me = { code: 'CB1', name: 'A', sub: 'scheduling', commPlan: 'VT_SCHED', mtd: { workingDays: 10 }, sched: { loaded: true, scheduled: 230, fitted: 190, cancelled: 4, fitRate: 190 / 230, canRate: 4 / 230 } };
    const d = { vtComm: C, workingDays: 20, period: { key: 'cycle-2026-12', from: '2026-11-26', to: '2026-12-25' },
      vtTop: { plan: 'VT_SCHED', prizes: S.prizes.map((p) => ({ k: p.k, label: p.label, first: p.first, second: p.second, board: [{ pos: 1, name: 'A', value: 0.83, me: true }, { pos: 2, name: 'B', value: 0.81 }] })) } };
    V._setCalc(null, 0, null);
    const h = V._calcHTML(d, me), inp = V._commInputs(d, me);
    ok('commInputs: a scheduler\'s quantity is the cases they scheduled, and the bonus reads their own fitment rate', inp.fitments === 230 && Math.abs(inp.schedFitRate - 190 / 230) < 1e-9, JSON.stringify(inp));
    ok('the page: the Scheduling sheet, in scheduled cases, with the bonus row', /Projected Commission Calculator/.test(h) && /Scheduling/.test(h) && /scheduled/i.test(h) && /80/.test(h) && !/no commission sheet/.test(h), h.slice(0, 200));
    ok('…no opt-in or referral box (not on the Scheduling sheet)', !/data-vtcalc="optIn"/.test(h) && !/data-vtcalc="referral"/.test(h));
    ok('…the Senior Scheduler prizes, with where you stand', /Senior Scheduler/.test(h) && /Highest Fitment Rate over 80%/.test(h) && /Lowest Cancellation/.test(h), '');
    const wait = V._calcHTML(d, { ...me, sched: { loaded: false, scheduled: 0 } });
    ok('no Schedulers Data for the month → says it waits for that upload, never a R0 projection', /Schedulers Data/.test(wait) && /waiting/i.test(wait) && !/Bracket you are on pace for/.test(wait), wait.slice(0, 200));
  } else ok('vt-view.js calculator loads for §10', false);
}

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ====');
process.exitCode = fail ? 1 : 0;
