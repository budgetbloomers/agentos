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
const OLD = E.driversFor('cycle-2026-11'), NEW = E.driversFor('cycle-2026-12');
eq('cycle-2026-11 and earlier keep the vt-2.0 weights', OLD.map(d => [d.k, d.w]), [['fitRate', 40], ['targetAch', 20], ['qa', 20], ['conv', 10], ['talk', 5], ['attendance', 5]]);
eq('…as does every earlier cycle', E.driversFor('cycle-2026-10').map(d => d.w), [40, 20, 20, 10, 5, 5]);
eq('cycle-2026-12 on is vt-2.1, the client weights (spec 083)', NEW.map(d => [d.k, d.w]), [['fitRate', 15], ['targetAch', 20], ['qa', 15], ['conv', 15], ['talk', 15], ['attendance', 20]]);
eq('…and every later cycle', E.driversFor('cycle-2027-03').map(d => d.w), [15, 20, 15, 15, 15, 20]);
eq('weights total 100 both ways', [OLD.reduce((s, d) => s + d.w, 0), NEW.reduce((s, d) => s + d.w, 0)], [100, 100]);
ok('vt-2.0: Fitment Rate carried exactly the two GWP weights of the VAS card', part({ parts: OLD }, 'fitRate').w === COMP.drivers.filter(d => /^gwp/.test(d.k)).reduce((s, d) => s + d.w, 0));
ok('vt-2.0: every other VAS driver at its VAS weight', COMP.drivers.filter(d => !/^gwp/.test(d.k)).every(d => (part({ parts: OLD }, d.k) || {}).w === d.w));
ok('the labels, windows and notes are the same both ways (only w moves)', JSON.stringify(OLD.map(d => [d.k, d.label, d.dir, d.window])) === JSON.stringify(NEW.map(d => [d.k, d.label, d.dir, d.window])));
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
  const c = Core.score({ drivers: E.driversFor('cycle-2026-11'), floor: COMP.floor, bands: COMP.bands }, m, t, {});
  eq('CompositeCore.score on the same measures = the VT score, band and points', [c.score, c.band, c.parts.map(x => x.points)], [r.score, r.band, r.parts.map(p => p.points)]);
  const vasShaped = { ...COMP, drivers: [{ k: 'fitRate', w: 40, label: 'Fitment Rate' }, ...COMP.drivers.filter(d => !/^gwp/.test(d.k))] };
  const v = Core.score(vasShaped, m, t, {});
  eq('a VAS-shaped rule book (composite_rules.json, GWP swapped for fitment) scores the identical number', [v.score, v.band], [r.score, r.band]); }

console.log('\n== spec 083 · the client weights score December (the same measures, hand-worked) ==');
{ const V = vasData();
  const r = E.rating(agent({ sales: 40, current: 40, fitted: 34, missed: 0, scheduled: 6, fitDone: 34 }),
    { cycleKey: 'cycle-2026-12', vas: V, vasRow: E.vasOf('CB9101', V, '2026-10-26', '2026-11-03', dayRows), conv: { cycle: 'cycle-2026-12', v: 8 }, dataDays: 7 });
  /* fitment 85/85 → 15 · TA 92.3 % (floor 50 %: 0.846) → 16.9 · QA 81/90 (0.8) → 12 · conv 10/8 → 15 · talk 200/210 (0.905) → 13.6 · attendance 100 → 20 */
  eq('points per driver on vt-2.1', r.parts.map(p => [p.k, p.w, p.points]), [['fitRate', 15, 15], ['targetAch', 20, 16.9], ['qa', 15, 12], ['conv', 15, 15], ['talk', 15, 13.6], ['attendance', 20, 20]]);
  eq('score 92.5 (it was 92.4 on vt-2.0), Elite', [r.weightScored, r.score, r.band], [100, 92.5, 'Elite']);
  const n = full();
  eq('the SAME agent in cycle-2026-11 still scores 92.4 on vt-2.0 (a closed cycle never moves)', [n.score, part(n, 'fitRate').w, part(n, 'fitRate').points], [92.4, 40, 40]);
  const u = E.rating(agent({ sales: 40, current: 40, fitted: 34, missed: 0, scheduled: 6, fitDone: 34 }),
    { cycleKey: 'cycle-2026-12', vas: V, vasRow: E.vasOf('CB9101', V, '2026-10-26', '2026-11-03', dayRows), conv: null, dataDays: 7 });
  eq('no conversion target: Conversion unmeasured, the other 85 renormalise', [part(u, 'conv').measured, u.weightScored, u.score], [false, 85, Math.round((15 + 16.9 + 12 + 13.6 + 20) / 85 * 1000) / 10]); }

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
/* SPEC 080 (owner 2026-12-08: "the agent score card like how it is in vas"): a Scheduling agent gets the SAME card as every
   VT agent. They make no sales of their own, so the three sales drivers sit unmeasured in words and QA / Talk / Attendance
   carry the score, renormalised — the VAS doctrine for a driver with no data. */
{ const S0 = { sub: 'scheduling', role: 'Scheduling Agent', target: null, sales: 0, current: 0, fitted: 0, missed: 0, fitDone: 0 };
  const V = vasData();
  const s = E.rating(agent(S0), { ...C11, vas: V, vasRow: E.vasOf('CB9101', V, '2026-10-26', '2026-11-03', D.map((d) => ({ d, sales: 0 }))), conv: { cycle: 'cycle-2026-11', v: 8 }, dataDays: 7 });
  eq('a scheduler with VAS data is RATED on the standard card (never why "scheduling")', [s.rated, s.why, keys(s)], [true, null, ['fitRate', 'targetAch', 'qa', 'conv', 'talk', 'attendance']]);
  eq('…Fitment Rate, Target Achievement and Conversion unmeasured, in words', ['fitRate', 'targetAch', 'conv'].map(k => [part(s, k).measured, part(s, k).value, part(s, k).why]),
    ['fitRate', 'targetAch', 'conv'].map(() => [false, null, 'a scheduler makes no sales of their own']));
  eq('…QA, Talk Time and Attendance carry the score (30 points in play, renormalised to 100)', [part(s, 'qa').measured, part(s, 'talk').measured, part(s, 'attendance').measured, s.weightScored], [true, true, true, 30]);
  ok('…a score out of 100 and a band', typeof s.score === 'number' && s.score >= 0 && s.score <= 100 && !!s.band, JSON.stringify([s.score, s.band]));
  const s2 = E.rating(agent(S0), C11);
  eq('a scheduler with no VAS data either: not rated, nodata (never a 0)', [s2.rated, s2.why], [false, 'nodata']);
  ok('the rule book no longer keeps Scheduling off the card', E.VT_RULES.teams.notRated.indexOf('scheduling') === -1 && (E.VT_RULES.rating.noOwnSales || []).indexOf('scheduling') > -1); }
{ const n = E.rating(agent({ sales: 0, current: 0, fitted: 0, missed: 0, fitDone: 0 }), C11);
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

/* SPEC 077 — the VAS-fed drivers run to the VAS files (owner 2026-12-03: "we need the talk time, qa and attendance whats
   uploaded for vas to feed in for these agents scores because its there, the fitment you will get from the vt uploads").
   The live December card read "no worked session yet this month" for every agent because the VAS rows were cut at the
   newest VT upload (10 Nov), before the business month began. */
console.log('\n== spec 077 · the VAS window end ==');
{ const C12 = { cycleKey: 'cycle-2026-12' };
  const DEC = ['2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02'];
  const V = { ...VASCTX, days: { CB9101: DEC.map((d) => ({ d, emp: 1, act: 1, talk: 205 })) },
    evals: { CB9101: [{ d: '2026-12-01', s: 88 }, { d: '2026-12-02', s: 94 }] }, leads: { CB9101: 300 }, through: '2026-12-02' };
  const vtTo = '2026-11-10', noDays = [];
  /* (a) the VAS rows to 2 Dec are the sessions; no session sits on a day the VT files cover */
  const row = E.vasOf('CB9101', V, '2026-11-26', '2026-12-02', noDays, vtTo);
  eq('(a) the worked sessions are the VAS days to 2 Dec', row.sessions, DEC);
  eq('(a) QA, talk and attendance read from them', [row.qa.v, row.talkMin, row.act, row.emp], [91, 205, 5, 5]);
  eq('(a) Target Achievement has no session the VT files cover (ta.n 0)', row.ta && row.ta.n, 0);
  /* (b) the old five-argument call is unchanged */
  const old = E.vasOf('CB9101', vasData(), '2026-10-26', '2026-11-03', dayRows);
  eq('(b) the five-argument call returns what it returned before (sessions, QA, talk, attendance, sales)', [old.sessions, old.qa, old.talkMin, old.act, old.emp, old.sales],
    [D.slice(1), { v: 81, n: 2, fails: 0 }, 200, 5, 5, 30]);
  ok('(b) …and its ta is the same five sessions (vtTo defaults to the end)', old.ta && old.ta.n === 5 && old.ta.sales === 30, JSON.stringify(old.ta));
  /* (c) a rated agent in a stale month: QA / talk / attendance measured from the VAS files */
  const a = agent({ sales: 12, current: 0, fitted: 4, missed: 2, scheduled: 6, fitDone: 4 });
  const r = E.rating(a, { ...C12, vas: V, vasRow: row, vasTo: '2026-12-02', asOf: vtTo, stale: true, newestOn: vtTo, conv: null, dataDays: 0 });
  eq('(c) QA, Talk Time and Attendance measured', ['qa', 'talk', 'attendance'].map((k) => part(r, k).measured), [true, true, true]);
  eq('(c) their values come from the VAS rows', ['qa', 'talk', 'attendance'].map((k) => part(r, k).value), [91, 205, 100]);
  eq('(c) the window carries both ends', [r.window.to, r.window.vasTo], [vtTo, '2026-12-02']);
  /* (d) model(): through moves vasTo; without it, the pre-077 cut */
  const fx = await import('./vt-digest-fixture.mjs');
  const vasDec = { ...fx.VAS_FX, days: { ...fx.VAS_FX.days, CB9101: V.days.CB9101 } };
  const w1 = fx.vtDigest('cycle-2026-12', { vas: { ...vasDec, through: '2026-12-02' } }).agents.find((x) => x.code === 'CB9101').rating.window;
  const w0 = fx.vtDigest('cycle-2026-12', { vas: vasDec }).agents.find((x) => x.code === 'CB9101').rating.window;
  eq('(d) model with vas.through: window.vasTo = through, window.to = the VT end', [w1.vasTo, w1.to], ['2026-12-02', '2026-11-10']);
  ok('(d) model WITHOUT through: no vasTo at all — the rating is the pre-077 one', !('vasTo' in JSON.parse(JSON.stringify(w0))), JSON.stringify(w0));
  /* review 2026-12-03: without through, a stale month keeps the pre-077 reasons too (no "waiting" text) */
  { const r0 = fx.vtDigest('cycle-2026-12', { vas: vasDec }).agents.find((x) => x.code === 'CB9105').rating;
    ok('(d) …and a stale month without through keeps the pre-077 reasons (no "waiting for the Vehicle Tracking uploads")', !r0.parts.some((p) => /waiting for the Vehicle Tracking/.test(p.why || '')), JSON.stringify(r0.parts.map((p) => p.why))); }
  const w2 = fx.vtDigest('cycle-2026-12', { vas: { ...vasDec, through: '2027-01-15' } }).agents.find((x) => x.code === 'CB9101').rating.window;
  eq('(d) a through past the business month is capped at its last day', w2.vasTo, '2026-12-25');

  /* spec 077 US2 — the KPIs that need the VT files wait, in words, never a 0 */
  console.log('\n== spec 077 · the VT-file KPIs wait in words ==');
  const WAIT = /^waiting for the Vehicle Tracking uploads \(newest 10 Nov\)$/;
  ok('(US2a) Target Achievement with no session the VT files cover, in a stale month: unmeasured, waiting for the VT uploads',
    !part(r, 'targetAch').measured && part(r, 'targetAch').value == null && WAIT.test(part(r, 'targetAch').why), JSON.stringify(part(r, 'targetAch')));
  /* Fitment Rate with sales still in play from earlier months IS real VT data (the live December card had 24 such agents):
     it stays measured. Only with too few sales in play does it wait. */
  ok('(US2c) Fitment Rate with 12 sales in play (rollover) stays measured from the VT files', part(r, 'fitRate').measured && Math.abs(part(r, 'fitRate').value - 1 / 3) < 1e-9, JSON.stringify(part(r, 'fitRate')));
  { const few = E.rating(agent({ sales: 3, current: 0, fitted: 1, missed: 1, scheduled: 1, fitDone: 1 }), { ...C12, vas: V, vasRow: row, vasTo: '2026-12-02', asOf: vtTo, stale: true, newestOn: vtTo, conv: null, dataDays: 0 });
    ok('(US2c) Fitment Rate with too few sales in play, in a stale month: waiting for the VT uploads', !part(few, 'fitRate').measured && WAIT.test(part(few, 'fitRate').why), part(few, 'fitRate').why); }
  ok('(US2c) Conversion unmeasured in a stale month says the same', !part(r, 'conv').measured && WAIT.test(part(r, 'conv').why), part(r, 'conv').why);
  /* (US2b) sessions the VT files DO cover: TA = their sales ÷ (target × n) */
  const rb = E.rating(a, { ...C12, vas: V, vasRow: { ...row, ta: { n: 3, sales: 15 } }, vasTo: '2026-12-02', asOf: '2026-11-30', stale: false, newestOn: '2026-11-30', conv: null, dataDays: 3 });
  eq('(US2b) Target Achievement over the 3 sessions the VT files cover: 15 ÷ (6.5 × 3) = 76.9 %', Math.round(part(rb, 'targetAch').value * 10) / 10, 76.9);
  const full0 = full();
  eq('(US2c) a normal month: Fitment Rate and Conversion values unchanged (85 %, 10 %)', [Math.round(part(full0, 'fitRate').value * 1000) / 1000, part(full0, 'conv').value], [0.85, 10]); }

/* spec 080 slice 2 — a scheduler's own month (the cases the Schedulers Data file names them on) and the Senior
   Scheduler prize boards the Worker ranks from it. Owner 2026-12-08: "use the VT comms structure I gave you, and build
   the calculator out exactly like that for vehicle tracking". */
console.log('\n== spec 080 · the scheduler\'s month + the Senior Scheduler prizes ==');
{
  const fx = await import('./vt-digest-fixture.mjs'), ENG = fx.ENG, CY = 'cycle-2026-11', cyc = ENG.periods.cycleByKey(CY);
  const base = ENG.bookFromRpc(fx.bookRpc(cyc.from));
  const named = Object.values(base.cases).filter((c) => c.soldOn && c.soldOn >= cyc.from).sort((a, b) => (a.caseNumber < b.caseNumber ? -1 : 1)).slice(0, 20);
  const withSched = (codeFor) => { const b = JSON.parse(JSON.stringify(base)); named.forEach((c, i) => { const k = codeFor(i); if (k) b.cases[c.caseNumber].schedulerCb = k; }); return b; };
  const dig = (book) => ENG.digest(ENG.model(book, fx.ROSTER, { cycleKey: CY, aliases: {}, receipts: fx.FX.receipts }), { updatedAt: '2026-11-10T06:20:00Z' });
  const D1 = dig(withSched(() => 'CB9104')), s1 = D1.agents.find((a) => a.code === 'CB9104');
  const want = named.filter((c) => c.status === 'fitted' || (c.status === 'cancelled' && c.cancelReason === 'deactivated' && c.fittedOn)).length;
  ok('(080a) the scheduler row is priced on the Scheduling sheet', s1 && s1.commPlan === 'VT_SCHED', s1 && s1.commPlan);
  ok('(080a) sched = the 20 cases the Schedulers Data names them on, fitted counted off the book, rate = fitted ÷ scheduled',
    s1 && s1.sched && s1.sched.loaded === true && s1.sched.scheduled === 20 && s1.sched.fitted === want && Math.abs(s1.sched.fitRate - want / 20) < 1e-6, JSON.stringify(s1 && s1.sched));
  ok('(080a) a seller carries no sched block', D1.agents.filter((a) => a.sub !== 'scheduling').every((a) => !('sched' in a)));
  const D0 = dig(base), s0 = D0.agents.find((a) => a.code === 'CB9104');
  ok('(080b) no Schedulers Data for the month: loaded false, nothing scheduled, the rate unmeasured (null) — never 0 %',
    s0 && s0.sched && s0.sched.loaded === false && s0.sched.scheduled === 0 && s0.sched.fitRate === null, JSON.stringify(s0 && s0.sched));
  const D2 = dig(withSched((i) => (i < 10 ? 'CB9104' : null)));
  ok('(080b) the month is "loaded" by ANY scheduler-attributed sale; a scheduler named on none reads 0 scheduled, rate null',
    D2.agents.find((a) => a.code === 'CB9104').sched.scheduled === 10);
  /* the Worker's prize boards, over the published rows (a second fictional scheduler beside CB9104) */
  const { vtTopPerformers } = await import('../../worker/src/vt.mjs');
  const twin = { ...s1, code: 'CB9199', name: 'Twin Scheduler', sched: { loaded: true, scheduled: 30, fitted: 27, cancelled: 0, fitRate: 0.9, canRate: 0 } };
  const lowFit = { ...s1, code: 'CB9198', name: 'Low Scheduler', sched: { loaded: true, scheduled: 10, fitted: 5, cancelled: 3, fitRate: 0.5, canRate: 0.3 } };
  const mine = { ...s1, sched: { loaded: true, scheduled: 20, fitted: 17, cancelled: 1, fitRate: 0.85, canRate: 0.05 } };
  const d = { ...D1, vtComm: ENG.VT_COMM_RULES, agents: [mine, twin, lowFit, ...D1.agents.filter((a) => a.code !== 'CB9104')] };
  const T = vtTopPerformers(d, mine), P = (k) => T.prizes.find((p) => p.k === k);
  ok('(080c) vtTop for a scheduler is the three Senior Scheduler prizes, labelled from the sheet', T && T.plan === 'VT_SCHED' && T.prizes.length === 3
    && P('fitRate').label === 'Highest Fitment Rate over 80%' && P('fitRate').first === 1250 && P('canRate').second === 750, JSON.stringify(T && T.prizes.map((p) => p.label)));
  eq('(080c) Highest Fitment Rate over 80 %: only those over the bar, highest first', P('fitRate').board.map((x) => [x.pos, x.name, x.me]), [[1, 'Twin Scheduler', false], [2, mine.name, true]]);
  eq('(080c) Highest fitments scheduled: by fitted', P('fitted').board.map((x) => x.value), [27, 17, 5]);
  eq('(080c) Lowest cancellation %: LOWEST first', P('canRate').board.map((x) => x.value), [0, 0.05, 0.3]);
  const T2 = vtTopPerformers(d, lowFit);
  ok('(080c) a scheduler under the 80 % bar still sees where they stand (unranked, value shown)', T2.prizes[0].board.some((x) => x.me && x.pos === null && x.value === 0.5), JSON.stringify(T2.prizes[0].board));
  const seller = D1.agents.find((a) => a.commPlan === 'VT_PRED_EXP' && a.mtd && a.mtd.fitDone > 0);
  ok('(080c) a seller\'s vtTop is unchanged — the top ten on their own sheet', !seller || (vtTopPerformers(d, seller) || {}).floor, '');
}

finish();
