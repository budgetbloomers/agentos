/* VT AGENT RATING — rule book vt-2.0 (Spec Kit 074; 071 §6 before it). Fictional agents only (CB91xx).
 *
 * Owner, 2026-11-26: "the kpi must be the same as the agent from vas analytics" and "remove gwp for the score and replace
 * it with fitment". So a VT agent is scored on the VAS composite's drivers, with both GWP KPIs replaced by ONE Fitment Rate
 * carrying their 40 (25 + 15): Fitment Rate 40 · Target Achievement 20 · QA 20 · Conversion 10 · Talk Time 5 · Attendance 5.
 *   - ONE FUNCTION: the VT score equals CompositeCore.score — the VAS card's own — on the same measures and targets, and a
 *     VAS-shaped rule book (composite_rules.json, GWP swapped for fitment) gives the identical number;
 *   - the VAS windows: Fitment Rate + Conversion month to date; Target Achievement, QA, Talk Time over the last 5 worked
 *     sessions; Attendance over the last 5 SCHEDULED shifts (a shift with no work counts against it);
 *   - Conversion = sales this month ÷ unique leads dialled: shown, not scored, before the VAS minimum data days or with no
 *     VT conversion target; unmeasured (in words) with no leads loaded or more sales than leads;
 *   - with no VAS-side data the four VAS drivers are unmeasured, in words, and Target Achievement falls back to the month;
 *   - every outcome counts once: a missed or cancelled sale moves the score ONLY through Fitment Rate;
 *   - cycle targets entered in the app win for their cycle, carry forward named, and clear back to the rule book;
 *   - the lower-is-better path (ctx.drivers only), Scheduling not rated, no in-play case not rated, no target unmeasured.
 *
 * Run:  node verify-vt-rating.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const REPO = process.env.AGENTOS || decodeURIComponent(new URL('../..', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
const ENGINE = path.join(REPO, 'nicks_code', 'vt-engine.js');
let pass = 0, fail = 0; const failures = [];
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; failures.push(n + (d ? ' — ' + d : '')); console.log('  FAIL ' + n + (d ? ' — ' + d : '')); } };
const eq = (n, got, exp) => ok(n, JSON.stringify(got) === JSON.stringify(exp), 'expected ' + JSON.stringify(exp) + ' got ' + JSON.stringify(got));
const finish = () => { console.log(`\n${pass} passed, ${fail} failed`); failures.forEach(f => console.log('  · ' + f)); process.exit(fail ? 1 : 0); };

if (!fs.existsSync(ENGINE)) { ok('nicks_code/vt-engine.js exists', false, 'missing'); finish(); }
const E = require(ENGINE);
const Core = require(path.join(REPO, 'nicks_code', 'composite-core.js'));
const COMP = JSON.parse(fs.readFileSync(path.join(REPO, 'specs', 'composite_rules.json'), 'utf8'));

function agent({ code = 'CB9101', sub = 'digital', tenure = 'Exp', role = 'Sales Agent', target = 6.5,
                 wd = 11, tracked = wd, sales, current, fitted, missed, scheduled = 0, cancelled = 0, fitDone }) {
  const mtd = E.rates({ sales, current, rollover: sales - current, fitted, missed, scheduled, cancelled, fitDone }, wd);
  return { code, sub, tenure, role, target, workingDays: wd, trackedDays: tracked, mtd };
}
const part = (r, k) => r.parts.find(p => p.k === k);
const keys = (r) => r.parts.map(p => p.k);
const C11 = { cycleKey: 'cycle-2026-11' };
const VASCTX = { targets: COMP.targets, convMinDataDays: 5 };
const D = ['2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03'];
/* five worked sessions (the 27th is outside the last five), 200 talk minutes each, 6 sales a day */
const vasData = (o = {}) => ({ ...VASCTX,
  days: { CB9101: o.days || D.map((d) => ({ d, emp: 1, act: 1, talk: 200 })) },
  evals: { CB9101: o.evals || [{ d: '2026-11-03', s: 81 }, { d: '2026-11-02', s: 81 }, { d: '2026-10-27', s: 10 }] },
  leads: 'leads' in o ? o.leads : { CB9101: 400 } });
const dayRows = D.map((d) => ({ d, sales: 6 }));
const full = (o = {}, a = {}) => {
  const V = vasData(o);
  return E.rating(agent({ sales: 40, current: 40, fitted: 34, missed: 0, scheduled: 6, fitDone: 34, ...a }),
    { ...C11, vas: V, vasRow: E.vasOf('CB9101', V, '2026-10-26', '2026-11-03', dayRows), conv: 'conv' in o ? o.conv : { cycle: 'cycle-2026-11', v: 8 }, dataDays: 'dataDays' in o ? o.dataDays : 7 });
};

console.log('\n== the rule book: the VAS drivers, GWP replaced by ONE Fitment Rate ==');
eq('drivers and weights (vt-2.0)', E.VT_RULES.rating.drivers.map(d => [d.k, d.w]), [['fitRate', 40], ['targetAch', 20], ['qa', 20], ['conv', 10], ['talk', 5], ['attendance', 5]]);
eq('weights total 100', E.VT_RULES.rating.drivers.reduce((s, d) => s + d.w, 0), 100);
ok('Fitment Rate carries exactly the two GWP weights of the VAS card', part({ parts: E.VT_RULES.rating.drivers }, 'fitRate').w === COMP.drivers.filter(d => /^gwp/.test(d.k)).reduce((s, d) => s + d.w, 0));
ok('every other VAS driver is here at its VAS weight', COMP.drivers.filter(d => !/^gwp/.test(d.k)).every(d => (part({ parts: E.VT_RULES.rating.drivers }, d.k) || {}).w === d.w));
ok('no GWP, Missed, Fitted vs target or Cancellation driver', !E.VT_RULES.rating.drivers.some(d => /gwp|miss|cancel/i.test(d.k + d.label) || d.k === 'fitted'));
eq('bands are the VAS bands', E.VT_RULES.rating.bands, COMP.bands.map(b => ({ label: b.label, min: b.min })));
eq('the window is the VAS one (5 sessions)', E.VT_RULES.rating.windowSessions, COMP.windowSessions);

console.log('\n== a full VT card: six drivers measured ==');
{ const r = full();
  eq('all six measured', r.parts.map(p => p.measured), [true, true, true, true, true, true]);
  eq('the sessions are the last five worked days', r.window.sessions, D.slice(1));
  const fr = part(r, 'fitRate'), ta = part(r, 'targetAch'), qa = part(r, 'qa'), cv = part(r, 'conv'), tk = part(r, 'talk'), at = part(r, 'attendance');
  eq('Fitment Rate 85 % vs the 85 % budget → 40 / 40', [Math.round(fr.value * 1000) / 1000, fr.target, fr.points], [0.85, 0.85, 40]);
  eq('Target Achievement: 30 sales over 5 sessions at 6.5 a day = 92.3 % → 16.9 / 20', [Math.round(ta.value * 10) / 10, ta.target, ta.points], [92.3, 100, 16.9]);
  eq('QA: the two evaluations on the last five sessions (81) vs 90 → 16 / 20 (an evaluation outside the window is ignored)', [qa.value, qa.target, qa.points], [81, COMP.targets.qa, 16]);
  eq('Conversion: 40 sales ÷ 400 leads = 10 % vs 8 % → 10 / 10', [cv.value, cv.target, cv.points], [10, 8, 10]);
  eq('Talk Time: 200 min per worked day vs 210 → 4.5 / 5', [tk.value, tk.target, tk.points], [200, COMP.targets.talk, 4.5]);
  eq('Attendance: 5 of 5 scheduled shifts = 100 % → 5 / 5', [at.value, at.points], [100, 5]);
  eq('score = Σ points (weight scored 100), Elite', [r.weightScored, r.score, r.band], [100, 92.4, 'Elite']);

  console.log('\n== ONE FUNCTION: the VAS card\'s CompositeCore gives the same number ==');
  const m = {}, t = {}; r.parts.forEach(p => { m[p.k] = p.value; t[p.k] = p.target; });
  const c = Core.score({ drivers: E.VT_RULES.rating.drivers, floor: COMP.floor, bands: COMP.bands }, m, t, {});
  eq('CompositeCore.score on the same measures = the VT score, band and points', [c.score, c.band, c.parts.map(x => x.points)], [r.score, r.band, r.parts.map(p => p.points)]);
  const vasShaped = { ...COMP, drivers: [{ k: 'fitRate', w: 40, label: 'Fitment Rate' }, ...COMP.drivers.filter(d => !/^gwp/.test(d.k))] };
  const v = Core.score(vasShaped, m, t, {});
  eq('a VAS-shaped rule book (composite_rules.json, GWP swapped for fitment) scores the identical number', [v.score, v.band], [r.score, r.band]); }

console.log('\n== the windows ==');
{ const days = D.map((d, i) => ({ d, emp: 1, act: i === 5 ? 0 : 1, talk: i === 5 ? 0 : 200 }));
  const r = full({ days });
  eq('a scheduled shift with no work: attendance 4 of 5 = 80 %', part(r, 'attendance').value, 80);
  eq('…and the worked-session window steps back over it', r.window.sessions, D.slice(0, 5)); }
{ const r = full({ days: D.map((d) => ({ d, emp: 0, act: 0, talk: 0 })) });
  eq('no scheduled shift and no worked session: attendance, talk, QA unmeasured, in words', [part(r, 'attendance').why, part(r, 'talk').why, part(r, 'qa').why],
    ['no scheduled shift yet this month', 'no worked session yet this month', 'no worked session yet this month']);
  eq('…Target Achievement falls back to the month', part(r, 'targetAch').window, 'month'); }

console.log('\n== Conversion ==');
{ const r = full({ dataDays: 3 }), c = part(r, 'conv');
  eq('before the VAS minimum data days: shown (10 %), not scored, says why', [c.measured, c.shownOnly, c.value, /scored from/.test(c.why)], [false, true, 10, true]);
  eq('…the other five renormalise (weight scored 90)', r.weightScored, 90); }
{ const c = part(full({ conv: null }), 'conv');
  eq('no VT conversion target: shown, not scored, says so', [c.measured, c.shownOnly, c.target, c.why], [false, true, null, 'no VT conversion target has been set for this month']); }
{ const c = part(full({ leads: null }), 'conv');
  eq('no dialled leads loaded: unmeasured, never 0 %', [c.measured, c.value, c.why], [false, null, 'no dialled leads loaded']); }
{ const c = part(full({ leads: { CB9101: 20 } }), 'conv');
  ok('more sales than leads dialled: unmeasured, in words', !c.measured && c.value == null && /more sales \(40\) than leads dialled \(20\)/.test(c.why), c.why); }
{ const c = part(full({ leads: { CB9101: 400 } }, { sales: 40, current: 0 }), 'conv');
  eq('leads but no sales this month IS 0 %, scored', [c.measured, c.value, c.points], [true, 0, 0]); }

console.log('\n== no VAS-side data ==');
{ const r = E.rating(agent({ sales: 40, current: 40, fitted: 34, missed: 0, fitDone: 34 }), C11);
  eq('QA, Conversion, Talk, Attendance unmeasured, in words', ['qa', 'conv', 'talk', 'attendance'].map(k => part(r, k).why),
    ['no QA data loaded', 'no dialled leads loaded', 'no dialler data loaded', 'no attendance register loaded']);
  eq('Target Achievement from the month (sales per working day ÷ target)', [part(r, 'targetAch').window, part(r, 'targetAch').measured], ['month', true]);
  eq('scored over Fitment + Target Achievement (60), renormalised to 100', [r.weightScored, part(r, 'fitRate').weff, part(r, 'targetAch').weff], [60, 66.7, 33.3]); }

console.log('\n== every outcome counts once ==');
{ const s3 = full({}, { fitted: 34, missed: 0, scheduled: 6 }), s6 = full({}, { fitted: 31, missed: 3, scheduled: 6 });
  const moved = s3.parts.filter((p, i) => p.points !== s6.parts[i].points).map(p => p.k);
  eq('three missed sales move only Fitment Rate', moved, ['fitRate']);
  const c1 = full({}, { fitted: 33, cancelled: 1, scheduled: 6 });
  eq('a cancellation moves only Fitment Rate', s3.parts.filter((p, i) => p.points !== c1.parts[i].points).map(p => p.k), ['fitRate']);
  ok('missed / cancelled / fitments done are shown unscored (rating.info)', 'missed' in s6.info && 'cancelled' in s6.info && 'fitDone' in s6.info && !keys(s6).some(k => /miss|cancel/.test(k))); }

console.log('\n== evidence, targets, who is rated ==');
{ const r = full({}, { target: null });
  eq('no target ("-") → Target Achievement unmeasured, never 0', [part(r, 'targetAch').measured, part(r, 'targetAch').why], [false, 'no target']); }
{ const r = full({}, { sales: 3, current: 3, fitted: 3, fitDone: 3, scheduled: 0 });
  eq('fewer than 5 sales in play → Fitment Rate shown, not scored', [part(r, 'fitRate').measured, part(r, 'fitRate').why], [false, 'fewer than 5 sales in play']); }
{ const s = E.rating(agent({ sub: 'scheduling', role: 'Scheduling Agent', target: null, sales: 0, current: 0, fitted: 0, missed: 0, fitDone: 0 }), C11);
  eq('Scheduling agents are not rated', [s.rated, s.why], [false, 'scheduling']);
  const n = E.rating(agent({ sales: 0, current: 0, fitted: 0, missed: 0, fitDone: 0 }), C11);
  eq('no in-play case → not rated', [n.rated, n.why], [false, 'nodata']); }
{ const LOWER = { cycleKey: 'cycle-2026-11', drivers: [{ k: 'missRate', label: 'Missed Rate', w: 100, dir: 'lower', note: '' }] };
  const r = E.rating(agent({ sales: 20, current: 20, fitted: 20, missed: 0, fitDone: 20 }), LOWER);
  eq('lower-is-better (ctx.drivers only): no misses = full points', [part(r, 'missRate').points, r.score], [100, 100]);
  const r2 = E.rating(agent({ sales: 20, current: 20, fitted: 10, missed: 2, fitDone: 10 }), LOWER);
  eq('…10 % missed against 5 % = half of target = 0 points', [part(r2, 'missRate').points], [0]); }

console.log('\n== cycle targets entered in the app ==');
{ const before = E.budgetFor('cycle-2026-12');
  eq('no entry: December carries November forward', before.cycle, 'cycle-2026-11');
  E.setCycleTargets([{ cycle_key: 'cycle-2026-12', rev: 1, updated_by: 'tester', targets: { budgets: { fitment: { '*': 0.5 } }, convTarget: 6 } }]);
  const b = E.budgetFor('cycle-2026-12');
  eq('an entered cycle wins for its own month', b.cycle, 'cycle-2026-12');
  eq('…its entered table replaces the rule book\'s; the rest stays', [b.b.fitment['*'], b.b.missed['*']], [0.5, E.VT_RULES.budgets['cycle-2026-11'].missed['*']]);
  eq('conversion target for the cycle', E.convTargetFor('cycle-2026-12'), { cycle: 'cycle-2026-12', v: 6, fallback: false });
  eq('…carried forward, named', E.convTargetFor('cycle-2027-01'), { cycle: 'cycle-2026-12', v: 6, fallback: true });
  eq('…never backwards', E.convTargetFor('cycle-2026-11'), null);
  const r = E.rating(agent({ sales: 40, current: 40, fitted: 20, missed: 0, fitDone: 20 }), { cycleKey: 'cycle-2026-12' });
  eq('the rating reads the entered fitment target and names the cycles used', [part(r, 'fitRate').target, r.budgetCycle, r.convTargetCycle], [0.5, 'cycle-2026-12', 'cycle-2026-12']);
  E.setCycleTargets([{ cycle_key: 'bad', targets: {} }, { cycle_key: 'cycle-2026-13', targets: {} }, { cycle_key: 'cycle-2026-12', targets: null }]);
  eq('malformed rows are ignored', Object.keys(E.cycleTargets()), []);
  E.setCycleTargets([]);
  eq('cleared: back to the rule book', E.budgetFor('cycle-2026-12').cycle, 'cycle-2026-11'); }
{ const r = E.rating(agent({ sales: 20, current: 20, fitted: 15, missed: 1, fitDone: 15 }), { cycleKey: 'cycle-2026-10' });
  eq('a cycle before any budget: Fitment Rate unmeasured, says why', [part(r, 'fitRate').measured, part(r, 'fitRate').why], [false, 'no fitment budget']); }

finish();
