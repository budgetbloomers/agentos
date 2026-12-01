/* verify-vt-comm.mjs — the Vehicle Tracking commission calculator (spec 075, 2026-12-01).
 *
 * VTComm in nicks_code/vt-engine.js is the ONLY commission maths for VT; the card paints what it returns. This suite
 * holds it to the December VT workbook (VT_RULES.commission.models['cycle-2026-12']):
 *   A plan = the sheet whose channel AND tenure equal the agent's (Predictive Month 1 / Month 2 / Exp, Referrals Exp,
 *     Digital Exp). No fallback: a Month 1 agent on Referrals has no sheet; Scheduling is pending its own workbook.
 *   B projection = fitments so far ÷ working days elapsed × working days (the VAS calculator's projection, on fitments).
 *   C commission = projected fitments × the reached bracket's comm ÷ its fitments (VAS commissionFor, on fitments);
 *     R0 below the first bracket; the top bracket's rate above it. Every bracket's own fitments pay its comm exactly.
 *   D adjustments on total comm earnings, ADDED: opt-in (<70 −20 %, ≤85 +5 %, ≤95 +7.5 %, ≤100 +10 %, gaps closed
 *     upward), referral (<25 % −20 %, Referrals / Digital only), average premium under R189 −20 % ("…will be deducted",
 *     not on Digital). A MISSING input applies nothing and is listed — never read as 0.
 *   E a month with no model carries the latest earlier one forward, and says so.
 * Run: node verify-vt-comm.mjs   (no network)
 */
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const REPO = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const E = require(path.join(REPO, 'nicks_code', 'vt-engine.js'));

let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (d ? ' — ' + d : '')); } };
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.005;
const C = E.VTComm;
ok('vt-engine exports VTComm', !!C && ['modelFor', 'planFor', 'project', 'commission', 'adjust'].every((f) => typeof (C && C[f]) === 'function'));
if (!C) { console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ===='); process.exit(1); }
const M = C.modelFor('cycle-2026-12');
ok('modelFor(cycle-2026-12) is December\'s own model (not carried)', !!M && M.cycle === 'cycle-2026-12' && M.carried === false, JSON.stringify(M && { cycle: M.cycle, carried: M.carried }));
const P = (k) => M.model.plans[k];

console.log('\nA · plan = channel + tenure, exactly as the sheet names it');
const cases = [
  [{ sub: 'predictive', tenure: 'M1' }, 'PRED_M1'], [{ sub: 'predictive', tenure: 'Month 2' }, 'PRED_M2'], [{ sub: 'predictive', tenure: 'Exp' }, 'PRED_EXP'],
  [{ sub: 'predictive', tenure: 'EXP' }, 'PRED_EXP'], [{ sub: 'referral', tenure: 'Exp' }, 'REF_EXP'], [{ sub: 'digital', tenure: 'Exp' }, 'DIG_EXP'],
];
for (const [a, want] of cases) { const r = C.planFor(a, M.model); ok(a.sub + ' · ' + a.tenure + ' → ' + want, r.key === want, JSON.stringify(r)); }
{ const r = C.planFor({ sub: 'referral', tenure: 'M1' }, M.model);
  ok('referral · M1 has no sheet → no plan, the reason names tenure and channel (never the Exp sheet)', r.key === null && /Month 1/.test(r.reason) && /Referrals/.test(r.reason), JSON.stringify(r)); }
{ const r = C.planFor({ sub: 'digital', tenure: 'M2' }, M.model);
  ok('digital · M2 has no sheet → no plan, named', r.key === null && /Month 2/.test(r.reason) && /Digital/.test(r.reason), JSON.stringify(r)); }
{ const r = C.planFor({ sub: 'predictive', tenure: '' }, M.model);
  ok('predictive with no tenure on the roster → no plan, "tenure unknown" (never a guessed ladder)', r.key === null && /tenure/i.test(r.reason), JSON.stringify(r)); }
{ const r = C.planFor({ sub: 'scheduling', tenure: 'Exp' }, M.model);
  ok('scheduling → pending its own workbook: "Commission plan not loaded yet"', r.key === null && r.pending === 'scheduling' && /not loaded yet/.test(r.reason), JSON.stringify(r)); }
{ const r = C.planFor({ sub: 'other', tenure: 'Exp' }, M.model);
  ok('an unknown channel → no plan, named', r.key === null && typeof r.reason === 'string' && r.reason.length > 10, JSON.stringify(r)); }

console.log('\nB · projection on fitments');
ok('20 fitments in 10 of 20 working days → 40 projected', C.project(20, 10, 20) === 40);
ok('no working day elapsed → null, never 0', C.project(5, 0, 20) === null);
ok('a missing fitments figure → null', C.project(null, 5, 20) === null);
ok('the last working day projects what is done', C.project(37, 20, 20) === 37);

console.log('\nC · commission = projected fitments × the reached bracket\'s rate (VAS commissionFor, on fitments)');
for (const k of Object.keys(M.model.plans)) {
  const bad = P(k).brackets.filter((b) => !near(C.commission(P(k), b.fitments).comm, b.comm)).map((b) => b.fitments + '→' + C.commission(P(k), b.fitments).comm + ' not ' + b.comm);
  ok(k + ': each bracket\'s own fitments pay its commission exactly (' + P(k).brackets.length + ' brackets)', !bad.length, bad.join('; '));
}
ok('REF_EXP 40 fitments → R2,126.25; DIG_EXP 85 → R2,500; PRED_M1 28 → R2,000', near(C.commission(P('REF_EXP'), 40).comm, 2126.25) && near(C.commission(P('DIG_EXP'), 85).comm, 2500) && near(C.commission(P('PRED_M1'), 28).comm, 2000));
{ const r = C.commission(P('REF_EXP'), 42);
  ok('between brackets it is pro-rata at the reached bracket\'s rate: REF_EXP 42 → 2126.25 ÷ 40 × 42', near(r.comm, 2126.25 / 40 * 42) && r.bracket.fitments === 40 && r.next && r.next.fitments === 44, JSON.stringify(r)); }
{ const r = C.commission(P('REF_EXP'), 39);
  ok('below the first bracket → R0, with the first bracket as next (fitments to go = 1)', r.comm === 0 && r.bracket === null && r.next.fitments === 40, JSON.stringify(r)); }
{ const top = P('DIG_EXP').brackets.slice(-1)[0], r = C.commission(P('DIG_EXP'), top.fitments + 10);
  ok('above the top bracket the top rate continues (VAS does the same) and next is null', near(r.comm, top.comm / top.fitments * (top.fitments + 10)) && r.next === null, JSON.stringify(r)); }
ok('null projected fitments → null commission', C.commission(P('REF_EXP'), null) === null);

console.log('\nD · adjustments on total comm earnings — added; a missing input applies nothing');
{ const r = C.adjust(P('REF_EXP'), 5024.25, { optIn: 90, referral: 30 });
  ok('REF_EXP R5,024.25, opt-in 90 %, referral 30 % → × 1.075 (no referral deduction at ≥ 25 %)', near(r.total, 5024.25 * 1.075) && r.applied.map((a) => a.k).join(',') === 'optIn,referral' && r.notApplied.join(',') === 'avgPremium', JSON.stringify(r)); }
{ const r = C.adjust(P('DIG_EXP'), 2500, { optIn: 65 });
  ok('DIG_EXP R2,500, opt-in 65 % → × 0.8; referral not entered; no premium rule on Digital', near(r.total, 2000) && r.notApplied.join(',') === 'referral' && !r.applied.concat(r.notApplied.map((k) => ({ k }))).some((a) => a.k === 'avgPremium'), JSON.stringify(r)); }
{ const r = C.adjust(P('PRED_M1'), 2000, { optIn: 75, avgPremium: 180 });
  ok('PRED_M1 R2,000, opt-in 75 %, premium R180 → × (1 + 0.05 − 0.2) = R1,700; no referral rule on Predictive', near(r.total, 1700) && !r.applied.some((a) => a.k === 'referral') && !r.notApplied.includes('referral'), JSON.stringify(r)); }
{ const r = C.adjust(P('REF_EXP'), 3150, { optIn: 99, referral: 20, avgPremium: 200 });
  ok('REF_EXP opt-in 99 % (+10 %), referral 20 % (−20 %), premium R200 (no deduction) → × 0.9', near(r.total, 3150 * 0.9), JSON.stringify(r)); }
{ const r = C.adjust(P('REF_EXP'), 1000, {});
  ok('nothing entered → the commission unchanged, every rule listed as not applied', near(r.total, 1000) && r.applied.length === 0 && r.notApplied.join(',') === 'optIn,referral,avgPremium', JSON.stringify(r)); }
const edge = (v) => C.adjust(P('PRED_EXP'), 1000, { optIn: v }).total;
ok('opt-in band edges: 69.9 → 800 · 70 → 1050 · 85 → 1050 · 85.1 → 1075 · 95 → 1075 · 95.1 → 1100 · 100 → 1100',
  [[69.9, 800], [70, 1050], [85, 1050], [85.1, 1075], [95, 1075], [95.1, 1100], [100, 1100]].every(([v, w]) => near(edge(v), w)),
  [69.9, 70, 85, 85.1, 95, 95.1, 100].map((v) => v + ':' + edge(v)).join(' '));
ok('an opt-in over 100 % or below 0 is refused (not applied), never banded', C.adjust(P('PRED_EXP'), 1000, { optIn: 120 }).notApplied.includes('optIn') && C.adjust(P('PRED_EXP'), 1000, { optIn: -5 }).notApplied.includes('optIn'));
ok('referral edge: 24.9 % → −20 %, 25 % → none', near(C.adjust(P('DIG_EXP'), 1000, { referral: 24.9 }).total, 800) && near(C.adjust(P('DIG_EXP'), 1000, { referral: 25 }).total, 1000));
ok('premium edge: R188.99 → −20 %, R189 → none', near(C.adjust(P('PRED_M2'), 1000, { avgPremium: 188.99 }).total, 800) && near(C.adjust(P('PRED_M2'), 1000, { avgPremium: 189 }).total, 1000));
ok('a null base → null total', C.adjust(P('REF_EXP'), null, { optIn: 90 }).total === null);

console.log('\nE · a month with no model carries the latest earlier one forward, named');
{ const r = C.modelFor('cycle-2027-01');
  ok('cycle-2027-01 (no workbook yet) → December\'s model, carried', !!r && r.cycle === 'cycle-2026-12' && r.carried === true, JSON.stringify(r && { cycle: r.cycle, carried: r.carried })); }
ok('a month before any model → null (no commission shown, never invented)', C.modelFor('cycle-2026-10') === null);

console.log('\nG · one copy of the maths: the VT-COMM-CORE block is byte-identical in the engine and the card');
{
  const fs = await import('node:fs');
  const grab = (f) => { const t = fs.readFileSync(path.join(REPO, f), 'utf8'), i = t.indexOf('/* VT-COMM-CORE start'), j = t.indexOf('/* VT-COMM-CORE end */');
    return i > -1 && j > i ? t.slice(i, j) : null; };
  const eng = grab('nicks_code/vt-engine.js'), view = grab('agent/vt-view.js');
  ok('nicks_code/vt-engine.js carries the VT-COMM-CORE block', !!eng);
  ok('agent/vt-view.js carries the VT-COMM-CORE block', !!view);
  ok('the two blocks are byte-identical — copy the engine\'s block into the card when it changes', !!eng && eng === view);
  ok('the card computes the what-ifs only through VTCommCore.adjust (no second formula)', /VTCommCore\.adjust\(/.test(fs.readFileSync(path.join(REPO, 'agent/vt-view.js'), 'utf8').replace(view || '', '')));
}

console.log('\nF · the digest carries each agent\'s commission — the engine decides, the card paints (T019)');
{
  const FX = await import('./vt-digest-fixture.mjs');
  const strip = (d) => JSON.stringify(d.agents.map((x) => ({ code: x.code, rating: x.rating })));
  const D0 = FX.vtDigest();                                     // November business month: no commission model yet
  ok('no model for the cycle → the digest says so (comm.model null), and no agent row carries a figure', !!D0.vtComm && D0.vtComm.model === null
    && D0.agents.every((x) => x.comm && x.comm.base === undefined && /no commission workbook/i.test(x.comm.reason || '')), JSON.stringify(D0.vtComm));
  const DEC = E.VT_RULES.commission.models['cycle-2026-12'];
  E.VT_RULES.commission.models[FX.CYCLE] = DEC;               // lend December's model to the fixture's cycle (this process only)
  let D1; try { D1 = FX.vtDigest(); } finally { delete E.VT_RULES.commission.models[FX.CYCLE]; }
  ok('the digest names the model once (cycle, carried, source, the plans the card needs)', !!D1.vtComm && D1.vtComm.cycle === FX.CYCLE && D1.vtComm.carried === false
    && D1.vtComm.source === DEC.source && JSON.stringify(Object.keys(D1.vtComm.plans || {}).sort()) === JSON.stringify(Object.keys(DEC.plans).sort()), JSON.stringify(D1.vtComm && { cycle: D1.vtComm.cycle, carried: D1.vtComm.carried }));
  ok('adding commission moves no rating, driver or score (byte-identical)', strip(D0) === strip(D1));
  const by = Object.fromEntries(D1.agents.map((x) => [x.code, x]));
  const want = { CB9101: 'DIG_EXP', CB9105: 'DIG_EXP', CB9102: 'REF_EXP', CB9103: 'PRED_M1' };
  for (const [code, key] of Object.entries(want)) {
    const r = by[code], c = r && r.comm, plan = DEC.plans[key];
    if (!c) { ok(code + ' carries comm', false); continue; }
    const proj = C.project(r.mtd.fitDone, r.workingDays, c.workingDays), base = C.commission(plan, proj);
    ok(code + ' (' + r.sub + ' · ' + r.tenure + ') → ' + key + ': fitments done ' + c.fitted + ' in ' + c.elapsed + ' of ' + c.workingDays + ' days → ' + (proj == null ? '—' : proj.toFixed(2)) + ' projected → R' + (base ? base.comm.toFixed(2) : '—'),
      c.plan === key && c.fitted === r.mtd.fitDone && c.elapsed === r.workingDays && c.workingDays >= c.elapsed && Math.abs(c.projFit - proj) < 1e-6
      /* the digest publishes every number to six decimals (compact/six), so a rand figure travels to 1e-6, not 1e-9 */
      && (base ? Math.abs(c.base - base.comm) < 1e-6 && JSON.stringify(c.next) === JSON.stringify(base.next ? { spd: base.next.spd, fitments: base.next.fitments, comm: base.next.comm, toGo: Math.max(0, Math.ceil(base.next.fitments - r.mtd.fitDone)) } : null) : c.base === null), JSON.stringify(c));
  }
  ok('CB9104 (scheduling) is pending its own workbook — no figure', !!by.CB9104 && !!by.CB9104.comm && by.CB9104.comm.plan === null && by.CB9104.comm.pending === 'scheduling' && by.CB9104.comm.base === undefined, JSON.stringify(by.CB9104 && by.CB9104.comm));
  ok('CB9106 (digital · M1) and CB9107 (digital · M2) have no sheet — named, no figure', ['CB9106', 'CB9107'].every((k) => by[k] && by[k].comm && by[k].comm.plan === null && /on Digital/.test(by[k].comm.reason) && by[k].comm.base === undefined),
    JSON.stringify(['CB9106', 'CB9107'].map((k) => by[k] && by[k].comm)));
}

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ====');
process.exitCode = fail ? 1 : 0;
