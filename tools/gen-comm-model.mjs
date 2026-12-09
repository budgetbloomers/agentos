#!/usr/bin/env node
/**
 * gen-comm-model.mjs — a month's commission brackets, generated FROM the workbooks (never retyped).
 *
 *   node tools/gen-comm-model.mjs November26          # reads reference/docs/*_November26.xlsx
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

export function readVas(file) {
  const wb = XLSX.readFile(file), out = { plans: {}, dd: {}, avg: {} };
  for (const s of wb.SheetNames) {
    const rows = sheetRows(wb, s), plan = VAS_PLAN(String(rows[0] && rows[0][0]) + ' ' + s);
    if (!plan) continue;
    out.dd[plan] = fact(rows, 'DD'); out.avg[plan] = fact(rows, 'Average Premium');
    out.plans[plan] = rows.filter((r) => typeof r[0] === 'number' && r.length >= 4)
      .map((r) => ({ spd: r[0], gwp: cents(r[2]), comm: cents(r[3]) }));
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

/* VEHICLE TRACKING (Matrix VT Comm Model_<tag>.xlsx, December 2026 on).
 *
 * The bracket key is FITMENTS, not a premium — that is the whole structural difference from VAS:
 *   FPD      = SPD × Fitment %   (=A6*$B$3)        Fitments = FPD × DD   (=B6*$B$2)
 * Both are live formulas and carry float dust (21 fitments reads 20.999999999999996), so they are taken at the cent.
 * Comm (column D) is a PASTED VALUE with no formula, so a bracket is READ as {fitments, comm} and never recomputed.
 *
 * Three modifiers, all worded "based on total comm earnings", so they SUM rather than compound:
 *     final = comm × (1 + optIn + referral + premiumFloor)
 *   · Ins Opt in    F7:G10, identical on all five sheets
 *   · Referral %    F13:G14, on Referrals_Exp and Digital_Exp only
 *   · Premium floor D2 (merged D2:D3) — on four sheets; Digital_Exp has NO D2, so Digital carries no floor.
 * The sheet writes "< 70%" then "71% - 85%", leaving 70–71% in no band; the calculator resolves that into the +5%
 * band (the penalty applies strictly UNDER 70%, as the VAS premium floor is also worded "under").
 * nicks_code/diagnostics/verify-comm-model.mjs §7 asserts every one of those facts straight off the cells. */
const VT_PLAN = (name) => /digital/i.test(name) ? 'VT_DIGITAL_EXP' : /referral/i.test(name) ? 'VT_REF_EXP'
  : /month 1/i.test(name) ? 'VT_PRED_M1' : /month 2/i.test(name) ? 'VT_PRED_M2'
  : /predictive/i.test(name) ? 'VT_PRED_EXP' : null;

export function readVt(file) {
  const wb = XLSX.readFile(file), out = { plans: {}, dd: {}, fitRate: {}, floor: {}, referral: {}, optIn: null };
  for (const s of wb.SheetNames) {
    const plan = VT_PLAN(s); if (!plan) continue;
    const ws = wb.Sheets[s], at = (a) => (ws[a] ? ws[a].v : undefined);
    out.dd[plan] = at('B2'); out.fitRate[plan] = at('B3');
    out.floor[plan] = at('D2') === undefined ? null : String(at('D2'));         // absent on Digital_Exp — no floor
    out.referral[plan] = at('F13') === undefined ? null : { under: 0.25, adj: at('G14') };
    out.optIn = out.optIn || [7, 8, 9, 10].map((r) => ({ label: String(at('F' + r)).trim(), adj: at('G' + r) }));
    const rows = [];
    for (let r = 6; r <= 40; r++) {
      if (typeof at('A' + r) !== 'number') break;
      rows.push({ spd: at('A' + r), fitments: cents(at('C' + r)), comm: cents(at('D' + r)) });
    }
    out.plans[plan] = rows;
  }
  return out;
}

/* SCHEDULING (spec 080, owner 2026-12-08): Matrix VT Scheduling Comm Model_<tag>.xlsx. Sheet "Scheduling Comm Model…":
 * D2 dialling days; rows from 4: F new scheduled per day, G = F × D2 (a live formula), H Commission, I "Comm - 80% +
 * Fitment Rate" (paid on top at an 80 %+ fitment rate), J = H + I. Sheet "Senior Scheduler…" E2:G4 = prize, 1st, 2nd.
 * A month with no Scheduling workbook takes the newest earlier one (December 2026 rolls November's). */
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const tagKey = (t) => { const m = /^([A-Za-z]+)(\d{2})$/.exec(t); return m ? +m[2] * 100 + MON.indexOf(m[1]) : -1; };
export function vtSchedFileFor(tag) {
  const want = tagKey(tag), re = /^Matrix VT Scheduling Comm Model_([A-Za-z]+\d{2})\.xlsx$/;
  const got = fs.readdirSync(DOCS).map((f) => re.exec(f)).filter((m) => m && tagKey(m[1]) > -1 && tagKey(m[1]) <= want)
    .sort((a, b) => tagKey(b[1]) - tagKey(a[1]))[0];
  return got ? path.join(DOCS, got[0]) : null;
}
export function readVtSched(file) {
  const wb = XLSX.readFile(file), at = (ws, a) => (ws && ws[a] ? ws[a].v : undefined);
  const main = wb.Sheets[wb.SheetNames.find((n) => /scheduling comm/i.test(n))], sen = wb.Sheets[wb.SheetNames.find((n) => /senior/i.test(n))];
  const dd = at(main, 'D2'), brackets = [];
  for (let r = 4; r <= 40 && typeof at(main, 'F' + r) === 'number'; r++) {
    const b = { perDay: at(main, 'F' + r), scheduled: Math.round(at(main, 'G' + r) * 100) / 100, comm: at(main, 'H' + r), bonus: at(main, 'I' + r) };
    if (Math.abs(at(main, 'J' + r) - (b.comm + b.bonus)) > 0.005) throw new Error('row ' + r + ': J is not H + I');
    if (b.bonus !== b.comm) throw new Error('row ' + r + ': the bonus is not the commission again — the +100 % modifier no longer models it');
    brackets.push(b);
  }
  const prizes = [2, 3, 4].map((r) => ({ label: String(at(sen, 'E' + r)).trim(), first: at(sen, 'F' + r), second: at(sen, 'G' + r) }));
  return { dd, brackets, prizes };
}
const PRIZE_KEYS = [{ k: 'fitRate', atLeast: 0.8 }, { k: 'fitted' }, { k: 'canRate', lower: true }];
const schedBlock = (sch, file) => `,
  sched:{ plan:'VT_SCHED', source:'${path.basename(file)}', dd:${sch.dd},
    brackets:[${sch.brackets.map((b) => `{perDay:${b.perDay},scheduled:${b.scheduled},comm:${b.comm},bonus:${b.bonus}}`).join(',')}],
    bonus:{ label:'Fitment rate 80%+ on your scheduled cases', atLeast:0.8, adj:1 },
    prizes:[${sch.prizes.map((p, i) => `{k:'${PRIZE_KEYS[i].k}',label:${JSON.stringify(p.label)},first:${p.first},second:${p.second}${PRIZE_KEYS[i].atLeast ? ',atLeast:' + PRIZE_KEYS[i].atLeast : ''}${PRIZE_KEYS[i].lower ? ',lower:true' : ''}}`).join(',')}] }`;

const VT_ORDER = ['VT_PRED_M1', 'VT_PRED_M2', 'VT_PRED_EXP', 'VT_REF_EXP', 'VT_DIGITAL_EXP'];
const vtLines = (key, list) => {
  const cells = list.map((b) => `{spd:${b.spd},fitments:${b.fitments},comm:${b.comm}}`), lines = [];
  for (let i = 0; i < cells.length; i += 3) lines.push(cells.slice(i, i + 3).join(','));
  return `    ${key}:[${lines.join(',\n        ')}]`;
};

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
  const ORDER = ['EXP_DOWNUP', 'M1', 'M2', 'EXP_COURTESY', 'EXP_CUDDLE'];
  console.log('// facts — VAS dialling days ' + JSON.stringify(vas.dd) + ', average premiums ' + JSON.stringify(vas.avg));
  if (mow) console.log('// facts — Motor Warranty dialling days ' + JSON.stringify(mow.dd) + ', FTC% ' + JSON.stringify(mow.ftc) + ', premium per collected policy ' + JSON.stringify(mow.premium));
  const all = [...ORDER.filter((k) => vas.plans[k]).map((k) => [k, vas.plans[k]]), ...(mow ? Object.entries(mow.plans) : [])];
  console.log('\n// ---- PULSE COMM_RULES.brackets ----');
  console.log(all.map(([k, l]) => pulseLines(k, l)).join(',\n'));
  console.log('\n// ---- app BRACKETS ----');
  console.log(all.map(([k, l]) => tsxBlock(k, l)).join('\n'));

  /* ---- Vehicle Tracking, when the month has a VT workbook ---- */
  const vtFile = path.join(DOCS, `Matrix VT Comm Model_${tag}.xlsx`);
  if (!fs.existsSync(vtFile)) console.log('\n// no VT workbook for ' + tag + ' (' + path.basename(vtFile) + ')');
  else {
  const vt = readVt(vtFile);
  const plans = VT_ORDER.filter((k) => vt.plans[k]);
  const month = `20${tag.slice(-2)}-${String(new Date(tag.replace(/\d+$/, '') + ' 1, 2000').getMonth() + 1).padStart(2, '0')}`;
  console.log('\n// facts — VT dialling days ' + JSON.stringify(vt.dd) + ', fitment % ' + JSON.stringify(vt.fitRate));
  console.log('// facts — Ins Opt in ' + JSON.stringify(vt.optIn));
  console.log('// facts — premium floor on ' + plans.filter((k) => vt.floor[k]).join(', ')
    + ' | NO floor on ' + (plans.filter((k) => !vt.floor[k]).join(', ') || 'none'));
  console.log('// facts — Referral % on ' + (plans.filter((k) => vt.referral[k]).join(', ') || 'none'));
  const schFile = vtSchedFileFor(tag), sch = schFile ? readVtSched(schFile) : null;
  console.log('// facts — Scheduling ' + (sch ? path.basename(schFile) + ', ' + sch.dd + ' dialling days' : 'NO Scheduling workbook on or before ' + tag));
  console.log('\n// ---- VT_COMM_RULES ----');
  console.log(`const VT_COMM_RULES={
  version:'${month}',            // Matrix VT Comm Model_${tag}.xlsx (reference/docs)
  dd:${vt.dd[plans[0]]},                        // the dialling days the thresholds were built on (the workbook's DD)
  projection:'workbook-spd',   // spec 080: projected fitments = SPD x fitment % x DD, as the sheet
  /* THE BRACKET KEY IS FITMENTS, not a premium: Fitments = SPD × fitment % × DD, and Comm is a pasted value in the
     workbook, so a bracket is read, never recomputed. */
  fitRate:{${plans.map((k) => `${k}:${vt.fitRate[k]}`).join(',')}${sch ? ',VT_SCHED:1' : ''}},
  /* The three modifiers all read "based on total comm earnings", so they SUM:
       final = comm × (1 + optIn + referral + premiumFloor)
     The opt-in penalty is strictly UNDER 70%; 70–85% takes the +5% band (the sheet's 70–71% gap, resolved). */
  optIn:{ plans:[${plans.map((k) => `'${k}'`).join(',')}], penaltyUnder:0.70, penalty:${vt.optIn[0].adj}, bands:[{upTo:0.85,adj:${vt.optIn[1].adj}},{upTo:0.95,adj:${vt.optIn[2].adj}},{upTo:1,adj:${vt.optIn[3].adj},open:true}] },
  referral:{ penaltyUnder:0.25, penalty:-0.2, plans:[${plans.filter((k) => vt.referral[k]).map((k) => `'${k}'`).join(',')}] },
  premiumFloor:{ penaltyUnder:189, penalty:-0.2, plans:[${plans.filter((k) => vt.floor[k]).map((k) => `'${k}'`).join(',')}] },
  brackets:{
${plans.map((k) => vtLines(k, vt.plans[k])).join(',\n')}${sch ? ',\n' + vtLines('VT_SCHED', sch.brackets.map((b) => ({ spd: b.perDay, fitments: b.scheduled, comm: b.comm }))) : ''}
  }${sch ? schedBlock(sch, schFile) : ''}
};`);
  console.log('\n// ---- VT bracket SPDs, for the comment column ----');
  for (const k of plans) console.log('// ' + k + ': ' + vt.plans[k].map((b) => `SPD ${b.spd}→${b.fitments} fit→R${b.comm}`).join(' | '));
  }
}
