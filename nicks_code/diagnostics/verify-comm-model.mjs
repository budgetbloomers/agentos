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
 * DECEMBER (spec 075, 2026-12-01): December is the current model and November is pinned. Only a workbook's VISIBLE
 * sheets are a month's VAS model; December's hidden "Nov26 Exp DownUp" stays November's. Every sheet carries
 * "Paid Per Fitment 50" → COMM_RULES.perFitment. The VT workbook (all five sheets, the three Predictive ones hidden
 * but in force, Aarav 2026-12-01) → the VT rule book's commission.models['2026-12'], to the cent.
 * A workbook that is not in ../reference/docs (a fresh cloud session) makes its section say COULD NOT RUN and
 * count as neither pass nor fail; the exit code is then 2 when nothing else failed, so it never reads as clean.
 *
 * Its workbook readers are its OWN (not tools/gen-comm-model.mjs's) so a generator bug cannot pass its own check;
 * section 7 then runs the generator and holds it to these readers.
 * Run: node verify-comm-model.mjs   (no network)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const DOCS = path.join(ROOT, '..', 'reference', 'docs');
const XLSX = createRequire(import.meta.url)('xlsx');

let pass = 0, fail = 0, cantRun = 0;
const have = (file) => fs.existsSync(path.join(DOCS, file));
/* run a section only when its workbooks are on disk; otherwise say so, loudly, and count it as could-not-run */
const need = (files, label, fn) => {
  const missing = files.filter((f) => !have(f));
  if (missing.length) { cantRun++; console.log('  COULD NOT RUN ' + label + ' — not in ../reference/docs: ' + missing.join(', ')); return; }
  fn();
};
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

const hiddenOf = (wb) => Object.fromEntries(((wb.Workbook && wb.Workbook.Sheets) || []).map((x) => [x.name, !!x.Hidden]));
function readModel(file, { visibleOnly = false } = {}) {
  const wb = XLSX.readFile(path.join(DOCS, file)), hid = hiddenOf(wb);
  const out = { plans: {}, dd: {}, avg: {}, perFitment: {}, hiddenPlans: [] };
  for (const s of wb.SheetNames) {
    const rows = rowsOf(wb, s);
    if (visibleOnly && hid[s]) { const hp = PLAN_OF(String(rows[0] && rows[0][0]) + ' ' + s); if (hp) out.hiddenPlans.push(hp); continue; }
    const plan = PLAN_OF(String(rows[0] && rows[0][0]) + ' ' + s);
    if (!plan) continue;
    out.dd[plan] = (rows.find((r) => r[0] === 'DD') || [])[1];
    out.avg[plan] = (rows.find((r) => r[0] === 'Average Premium') || [])[1];
    out.perFitment[plan] = (rows.find((r) => r[0] === 'Paid Per Fitment') || [])[1];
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

/* VT: SPD | FPD | Fitments | Comm, Fitment % and DD above, the adjustment blocks in F/G, the premium rule in D2.
   Read by CELL ADDRESS, independently of the generator. Every sheet, hidden or not (spec 075 FR-007). */
const VT_KEY = (name) => {
  const ch = /^predictive/i.test(name) ? 'PRED' : /^referral/i.test(name) ? 'REF' : /^digital/i.test(name) ? 'DIG' : null;
  const t = /month\s*1/i.test(name) ? 'M1' : /month\s*2/i.test(name) ? 'M2' : /exp/i.test(name) ? 'EXP' : null;
  return ch && t ? ch + '_' + t : null;
};
function readVtWorkbook(file) {
  const wb = XLSX.readFile(path.join(DOCS, file)), hid = hiddenOf(wb), out = { plans: {} };
  for (const s of wb.SheetNames) {
    const key = VT_KEY(s), ws = wb.Sheets[s]; if (!key) continue;
    const v = (a) => (ws[a] ? ws[a].v : undefined), brackets = [];
    for (let r = 6; r <= 40; r++) if (typeof v('A' + r) === 'number' && typeof v('D' + r) === 'number')
      brackets.push({ spd: v('A' + r), fpd: Math.round(v('B' + r) * 1e4) / 1e4, fitments: Math.round(v('C' + r) * 1e4) / 1e4, comm: cents(v('D' + r)) });
    const fg = []; for (let r = 1; r <= 40; r++) if (v('F' + r) != null) fg.push([String(v('F' + r)).trim(), v('G' + r)]);
    out.plans[key] = { sheet: s, hidden: !!hid[s], dd: v('B2'), fitPct: v('B3'), rule: String(v('D2') || ''), brackets, fg };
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
const NOV = evalObj('const COMM_RULES_2026_11=');
const AUG = evalObj('const COMM_RULES_2026_08=');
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
ok('a November period resolves to the PINNED November model — December never re-prices it', !!NOV && modelFor('2026-11') === NOV, BY_MONTH_SRC);
ok('a December period resolves to the current (December) model', modelFor('2026-12') === CURRENT);
need(['Matrix Vas Comm Model_October26.xlsx'], 'Oct (pinned) vs its workbook', () => compare('Oct (pinned)', readModel('Matrix Vas Comm Model_October26.xlsx'), OCT));
/* November as it was on 2026-12-01 when it was pinned (spec 075): the fingerprint of the whole object, so the pin is
   proven even where the November workbook is not on disk. Any change to a November bracket, sale value, floor or DD
   changes it. */
{
  const fp = NOV && createHash('sha1').update(JSON.stringify({ version: NOV.version, dd: NOV.dd, saleValue: NOV.saleValue, saleValues: NOV.saleValues, premiumFloor: NOV.premiumFloor, brackets: NOV.brackets })).digest('hex');
  ok('COMM_RULES_2026_11 is November exactly as pinned on 2026-12-01 (fingerprint e945ad62…)', fp === 'e945ad628db5736058ca366bc5e78f3776ba2ddc', fp);
}

console.log('\n3 · November (Matrix Vas + Motor Warranty Comm Model_November26.xlsx) — pinned as COMM_RULES_2026_11');
ok('COMM_RULES_2026_11 is the November model', NOV && NOV.version === '2026-11' && NOV.dd === 20, NOV && NOV.version);
const NOVF = ['Matrix Vas Comm Model_November26.xlsx', 'Motor Warranty Comm Model_November26.xlsx'];
let nov = null, mow = null;
need(NOVF, 'November workbooks vs the pinned model (sections 3–5)', () => {
nov = readModel('Matrix Vas Comm Model_November26.xlsx');
mow = readMotorWarranty('Motor Warranty Comm Model_November26.xlsx');
compare('Nov', nov, NOV);
ok('the Motor Warranty workbook has its three plans (Month 1, Month 2, Exp)', ['MOW_M1', 'MOW_M2', 'MOW_EXP'].every((p) => (mow.plans[p] || []).length), Object.keys(mow.plans).join(','));
compare('Nov Motor Warranty', mow, NOV);
/* SPOT CELLS BY COORDINATE (review 2026-11-03): the row readers above share the generator's column choices, so a
   systematic misread (a wrong column) would pass both. These cells are read by ADDRESS, not by the row logic. */
{
  const cell = (file, sheet, addr) => { const ws = XLSX.readFile(path.join(DOCS, file)).Sheets[sheet]; return ws && ws[addr] ? ws[addr].v : undefined; };
  const V = 'Matrix Vas Comm Model_November26.xlsx', M = 'Motor Warranty Comm Model_November26.xlsx';
  const spots = [
    ['VAS M1 Courtesy row 6 (SPD 3)', cell(V, 'MatrixVAS Nov26_ M1 Courtesy', 'C6'), cell(V, 'MatrixVAS Nov26_ M1 Courtesy', 'D6'), NOV.brackets.M1[0]],
    ['VAS Exp Cuddle row 15 (SPD 15)', cell(V, 'MatrixVAS Nov26_ Exp Cuddle', 'C15'), cell(V, 'MatrixVAS Nov26_ Exp Cuddle', 'D15'), NOV.brackets.EXP_CUDDLE[9]],
    ['Motor Warranty Month 1 row 7 (SPD 1.5)', cell(M, 'MOW_Month 1', 'D7'), cell(M, 'MOW_Month 1', 'E7'), NOV.brackets.MOW_M1[1]],
    ['Motor Warranty Exp row 13 (SPD 5)', cell(M, 'MOW_Exp', 'D13'), cell(M, 'MOW_Exp', 'E13'), NOV.brackets.MOW_EXP[7]],
  ];
  for (const [label, gwp, comm, pub] of spots)
    ok('spot cell — ' + label + ': ' + cents(gwp) + ' / ' + cents(comm), typeof gwp === 'number' && typeof comm === 'number' && pub
      && Math.abs(pub.gwp - cents(gwp)) < 0.005 && Math.abs(pub.comm - cents(comm)) < 0.005, JSON.stringify(pub));
}

console.log('\n4 · dialling days');
ok('November VAS sheets are built on 20 dialling days', Object.values(nov.dd).every((d) => d === 20), JSON.stringify(nov.dd));
ok('November Motor Warranty sheets are built on 20 dialling days', Object.values(mow.dd).every((d) => d === 20), JSON.stringify(mow.dd));
ok('every Motor Warranty bracket\'s gross sales = SPD × 20', Object.values(mow.plans).every((l) => l.every((b) => Math.abs(b.gross - b.spd * 20) < 1e-9)));
ok('COMM_RULES_2026_11 records its dialling days (20)', NOV && NOV.dd === 20, NOV && NOV.dd);
ok('4 Nov 2026 (elections) is in MTD_RULES.extraHolidays — November\'s 21 weekdays less one = 20', /extraHolidays:\s*\[[^\]]*'2026-11-04'/.test(PULSE));

console.log('\n5 · sale values and the R425 rule');
ok('R89 plans: saleValue = 89 ÷ 1.15', NOV && Math.abs(NOV.saleValue - 89 / 1.15) < 1e-9 && nov.avg.M1 === 89);
ok('Download / Upsell: 40 ÷ 1.15, as its sheet', NOV && NOV.saleValues && Math.abs(NOV.saleValues.EXP_DOWNUP - nov.avg.EXP_DOWNUP / 1.15) < 1e-9, JSON.stringify(nov.avg));
for (const p of ['MOW_M1', 'MOW_M2', 'MOW_EXP']) {
  const want = mow.ftc[p] * mow.perPolicy[p];
  ok(p + ': one gross sale = FTC ' + mow.ftc[p] + ' × R' + mow.perPolicy[p] + ' = R' + want + ' of net premium', NOV.saleValues && Math.abs(NOV.saleValues[p] - want) < 1e-9, NOV.saleValues && NOV.saleValues[p]);
  const f = NOV.premiumFloor && NOV.premiumFloor[p];
  const m = /under\s*R\s*([\d.]+)\D+([\d.]+)\s*%/i.exec(mow.rule[p] || '');
  ok(p + ': premiumFloor matches the sheet\'s rule ("' + (mow.rule[p] || '').trim().slice(0, 60) + '") as a 20% deduction',
    !!f && !!m && f.under === parseFloat(m[1]) && Math.abs(f.keep - (1 - parseFloat(m[2]) / 100)) < 1e-9, JSON.stringify(f));
}
ok('no VAS plan carries a premium floor', !Object.keys(NOV.premiumFloor || {}).some((k) => !k.startsWith('MOW_')));

});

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
    ok('…with the (pinned) November model (version 2026-11, 20 dialling days, Motor Warranty included)', a && a.version === '2026-11' && a.dd === 20 && a.brackets && a.brackets.MOW_EXP && !!NOV && a.brackets.MOW_EXP.length === NOV.brackets.MOW_EXP.length, a && a.version);
    const DEC2 = Date.parse('2026-12-02T08:00:00Z');
    ok('a November period built in December carries commNow for 2026-12 with the December model', (commNowFor('2026-11-01', DEC2) || {}).version === '2026-12');
    ok('a September period built in October carries the PINNED October model', (commNowFor('2026-09-01', OCT1) || {}).version === '2026-10');
    ok('a November period built in November carries NO commNow (normal months stay byte-identical)', commNowFor('2026-11-01', NOV2) === undefined);
    ok('an October period built in October carries none', commNowFor('2026-10-01', OCT20) === undefined);
    ok('the month is SAST, not UTC (23:30 UTC on 31 Oct is already 1 Nov)', (commNowFor('2026-10-01', Date.parse('2026-10-31T23:30:00Z')) || {}).month === '2026-11');
  }
}

console.log('\n7 · December (Matrix Vas Comm Model_December26.xlsx) is the current VAS model — visible sheets only (spec 075)');
const DECV = 'Matrix Vas Comm Model_December26.xlsx';
ok('COMM_RULES is the December model (version 2026-12, 20 dialling days)', CURRENT && CURRENT.version === '2026-12' && CURRENT.dd === 20, CURRENT && CURRENT.version);
need([DECV], 'December VAS workbook vs COMM_RULES', () => {
  const dec = readModel(DECV, { visibleOnly: true });
  ok('the December model is the four visible sheets: M1, M2, EXP_COURTESY, EXP_CUDDLE', JSON.stringify(Object.keys(dec.plans).sort()) === JSON.stringify(['EXP_COURTESY', 'EXP_CUDDLE', 'M1', 'M2']), Object.keys(dec.plans).join(','));
  ok('the hidden "Nov26 Exp DownUp" sheet is the one left out', JSON.stringify(dec.hiddenPlans) === '["EXP_DOWNUP"]', JSON.stringify(dec.hiddenPlans));
  compare('Dec', dec, CURRENT);
  ok('COMM_RULES carries no EXP_DOWNUP in December (it stays in November\'s pinned model)', CURRENT && CURRENT.brackets && !CURRENT.brackets.EXP_DOWNUP && !!(NOV && NOV.brackets && NOV.brackets.EXP_DOWNUP));
  const pf = [...new Set(Object.values(dec.perFitment))];
  ok('every December sheet says "Paid Per Fitment" ' + pf.join('/') + ' and COMM_RULES.perFitment is that value', pf.length === 1 && typeof pf[0] === 'number' && CURRENT.perFitment === pf[0], JSON.stringify({ sheets: dec.perFitment, published: CURRENT && CURRENT.perFitment }));
  const carrying = Object.keys(dec.perFitment).filter((k) => typeof dec.perFitment[k] === 'number').sort();
  ok('COMM_RULES.perFitmentPlans = exactly the plans whose sheet carries the line (' + carrying.join(', ') + '); Motor Warranty has none', JSON.stringify((CURRENT.perFitmentPlans || []).slice().sort()) === JSON.stringify(carrying), JSON.stringify(CURRENT.perFitmentPlans));
  ok('December sheets are built on 20 dialling days at R89', Object.values(dec.dd).every((d) => d === 20) && Object.values(dec.avg).every((a) => a === 89), JSON.stringify({ dd: dec.dd, avg: dec.avg }));
});
ok('Motor Warranty is carried forward unchanged into December (no December workbook)', !!CURRENT && !!NOV && JSON.stringify(['MOW_M1', 'MOW_M2', 'MOW_EXP'].map((k) => CURRENT.brackets[k])) === JSON.stringify(['MOW_M1', 'MOW_M2', 'MOW_EXP'].map((k) => NOV.brackets[k]))
  && JSON.stringify(CURRENT.premiumFloor) === JSON.stringify(NOV.premiumFloor) && CURRENT.saleValue === NOV.saleValue
  && ['MOW_M1', 'MOW_M2', 'MOW_EXP'].every((k) => CURRENT.saleValues && CURRENT.saleValues[k] === NOV.saleValues[k]));

console.log('\n8 · the generator (tools/gen-comm-model.mjs) reads the December workbooks as these readers do');
const DECT = 'Matrix VT Comm Model_December26.xlsx';
const GEN = await import(path.join(ROOT, 'tools', 'gen-comm-model.mjs'));
need([DECV], 'generator · December VAS', () => {
  const g = GEN.readVas(path.join(DOCS, DECV));
  ok('readVas skips the hidden sheet: plans are M1, M2, EXP_COURTESY, EXP_CUDDLE', JSON.stringify(Object.keys(g.plans).sort()) === JSON.stringify(['EXP_COURTESY', 'EXP_CUDDLE', 'M1', 'M2']), Object.keys(g.plans).join(','));
  ok('readVas reads "Paid Per Fitment" as perFitment 50', g.perFitment === 50, g.perFitment);
});
need([DECT], 'generator · December VT', () => {
  const g = typeof GEN.readVt === 'function' ? GEN.readVt(path.join(DOCS, DECT)) : null, w = readVtWorkbook(DECT);
  ok('the generator exports readVt()', !!g);
  if (!g) return;
  const want = ['DIG_EXP', 'PRED_EXP', 'PRED_M1', 'PRED_M2', 'REF_EXP'];
  ok('readVt reads all five sheets, the three hidden Predictive ones included', JSON.stringify(Object.keys(g.plans).sort()) === JSON.stringify(want), Object.keys(g.plans).join(','));
  const meta = { PRED_M1: ['predictive', 'M1', 0.7], PRED_M2: ['predictive', 'M2', 0.8], PRED_EXP: ['predictive', 'EXP', 0.8], REF_EXP: ['referral', 'EXP', 0.8], DIG_EXP: ['digital', 'EXP', 0.85] };
  for (const k of want) {
    const p = g.plans[k] || {}, wb = w.plans[k];
    ok(k + ': channel ' + meta[k][0] + ', tenure ' + meta[k][1] + ' (from the sheet name), fitment ' + meta[k][2] + ', DD 20', p.channel === meta[k][0] && p.tenure === meta[k][1] && p.fitPct === meta[k][2] && p.fitPct === wb.fitPct && p.dd === 20 && wb.dd === 20, JSON.stringify({ channel: p.channel, tenure: p.tenure, fitPct: p.fitPct, dd: p.dd }));
    ok(k + ': ' + wb.brackets.length + ' brackets {spd, fpd, fitments, comm}, every cell to the cent', JSON.stringify(p.brackets) === JSON.stringify(wb.brackets), JSON.stringify((p.brackets || []).slice(0, 2)) + ' vs ' + JSON.stringify(wb.brackets.slice(0, 2)));
    ok(k + ': fpd = SPD × fitment % and fitments = fpd × DD on every row', wb.brackets.every((b) => Math.abs(b.fpd - b.spd * wb.fitPct) < 1e-6 && Math.abs(b.fitments - b.spd * wb.fitPct * wb.dd) < 1e-6));
    const optIn = [{ when: 'lt', at: 70, adj: -0.2 }, { when: 'lte', at: 85, adj: 0.05 }, { when: 'lte', at: 95, adj: 0.075 }, { when: 'lte', at: 100, adj: 0.1 }];
    ok(k + ': insurance opt-in bands <70 −20 % · ≤85 +5 % · ≤95 +7.5 % · ≤100 +10 % (the sheet\'s gaps closed upward)', JSON.stringify(p.adjust && p.adjust.optIn) === JSON.stringify(optIn), JSON.stringify(p.adjust && p.adjust.optIn));
    const hasRef = wb.fg.some(([f]) => /referral %/i.test(f));
    ok(k + ': referral band ' + (hasRef ? '<25 % −20 % (the sheet carries it)' : 'absent (the sheet does not carry it)'), hasRef ? JSON.stringify(p.adjust.referral) === JSON.stringify([{ when: 'lt', at: 25, adj: -0.2 }]) : !(p.adjust && p.adjust.referral), JSON.stringify(p.adjust && p.adjust.referral));
    const m = /under\s*R\s*([\d.]+)\D+([\d.]+)\s*%[^.]*deducted/i.exec(wb.rule);
    ok(k + ': premium rule ' + (m ? 'under R' + m[1] + ' → −' + m[2] + ' % ("…will be deducted")' : 'absent (no D2 sentence)'), m ? JSON.stringify(p.adjust.premiumFloor) === JSON.stringify({ under: +m[1], adj: -m[2] / 100 }) : !(p.adjust && p.adjust.premiumFloor), JSON.stringify(p.adjust && p.adjust.premiumFloor));
  }
  ok('spot cells by address — PRED_M1 row 6 1.5/1.05/21/1499.59; REF_EXP row 6 2.5/2/40/2126.25; DIG_EXP row 12 9/7.65/153/11250',
    JSON.stringify(w.plans.PRED_M1.brackets[0]) === JSON.stringify({ spd: 1.5, fpd: 1.05, fitments: 21, comm: 1499.59 })
    && JSON.stringify(w.plans.REF_EXP.brackets[0]) === JSON.stringify({ spd: 2.5, fpd: 2, fitments: 40, comm: 2126.25 })
    && JSON.stringify(w.plans.DIG_EXP.brackets[w.plans.DIG_EXP.brackets.length - 1]) === JSON.stringify({ spd: 9, fpd: 7.65, fitments: 153, comm: 11250 }));
});

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed' + (cantRun ? ', ' + cantRun + ' section(s) COULD NOT RUN (workbooks missing) — not clean' : '') + ' ====');
process.exitCode = fail ? 1 : cantRun ? 2 : 0;
