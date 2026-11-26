#!/usr/bin/env node
/* verify-vt-targets.mjs — the VT "Cycle targets" panel (Spec Kit 074): a business month's targets entered in the app.
 *
 *   node nicks_code/diagnostics/verify-vt-targets.mjs
 *
 * Pure, in Node; the Worker is a stub (VTStation.call replaced), so nothing leaves the machine.
 *   T1  fieldsFrom: what is in force for a month, field by field, in the panel's units, and where it came from
 *       (November from the rule book; December carried forward, named)
 *   T2  bodyFrom: an unchanged box stores nothing; a changed cell stores its WHOLE table with the untouched cells copied
 *       from what is in force; percentages stored as fractions (the rule book's unit), the conversion target as a %;
 *       the Sales Review totals are the sum of the channels; a bad number is refused in words and nothing is stored
 *   T3  save: compare-and-set — a first save sends rev 0; the new rev applies at once (the engine reads the entered
 *       target) and the digest republish is asked for; a stale rev answers 409 and the panel reloads the live row, says so
 *       in words, and stores nothing; a failed save says "NOT saved"
 *   T4  the panel names where each target comes from, offers this month and next, and says Conversion is shown, not
 *       scored, until a conversion target is entered
 */
import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const E = require(path.join(ROOT, 'nicks_code', 'vt-engine.js'));
const ST = require(path.join(ROOT, 'nicks_code', 'vt-pages.js'));
const T = require(path.join(ROOT, 'nicks_code', 'vt-targets.js'));
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };
const eq = (m, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), m, 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
const NOV = 'cycle-2026-11', DEC = 'cycle-2026-12';
ST.Pages._reset();
ST.Pages.setScoreInputs({ targets: [] });

console.log('\nT1 · what is in force');
{ const f = T.fieldsFrom(NOV);
  eq('November: from the rule book, in the panel\'s units (fitment 85 %, missed 5 %, Sales Review totals)', [f.values.fitDigital, f.values.missBud, f.values.srSalesLg, f.values.srDays, f.values.convTarget], [85, 5, 2066, 22, null]);
  eq('…all from November', [f.budgetCycle, f.salesReviewCycle, f.convCycle], [NOV, NOV, null]);
  const d = T.fieldsFrom(DEC);
  eq('December: nothing entered — November carried forward, named', [d.budgetCycle, d.salesReviewCycle, d.values.fitDigital], [NOV, NOV, 85]); }

console.log('\nT2 · what is stored');
{ const cur = T.fieldsFrom(DEC).values;
  eq('every box left as it is → nothing stored', T.bodyFrom(DEC, { ...cur }).targets, {});
  const b = T.bodyFrom(DEC, { ...cur, fitDigital: '80', convTarget: '8,5', srSalesLg: '2100' });
  eq('no errors', b.errors, []);
  eq('fitment: the whole table, Digital changed (a fraction), the others copied from what is in force', b.targets.budgets.fitment,
    { ...E.VT_RULES.budgets[NOV].fitment, digital: { '*': 0.8 } });
  eq('the conversion target is stored as a percentage (8.5, a comma is a decimal point)', b.targets.convTarget, 8.5);
  eq('Sales Review sales: Lead Gen changed, the total is the sum of the channels', [b.targets.cycleBudget.sales.lead_gen, b.targets.cycleBudget.sales.total],
    [2100, 2100 + E.VT_RULES.cycleBudget[NOV].sales.referral + E.VT_RULES.cycleBudget[NOV].sales.predictive]);
  ok(!('missed' in b.targets.budgets) && !('fitments' in b.targets.cycleBudget), 'tables nobody touched are not stored (they keep following what is in force)');
  { const { targetsProblem } = await import(new URL('../../worker/src/vt.mjs', import.meta.url).href);
    const all = T.bodyFrom(DEC, Object.fromEntries(T.FIELDS.map((f) => [f[0], f[0] === 'convTarget' ? '7' : f[0] === 'srDays' ? '21' : f[2] === 'int' ? '100' : '50'])));
    eq('everything the panel can send passes the Worker\'s shape check (every box changed at once)', [all.errors, targetsProblem(all.targets)], [[], null]);
    eq('…and the edit above passes it too', targetsProblem(b.targets), null); }
  for (const [k, v, re] of [['fitDigital', '120', /percentage/], ['srSalesLg', '20.5', /whole number/], ['srDays', '40', /between 1 and 31/], ['canBud', 'abc', /percentage/], ['missBud', '-1', /percentage/]]) {
    const r = T.bodyFrom(DEC, { ...cur, [k]: v }); ok(r.errors.length === 1 && re.test(r.errors[0]) && !Object.keys(r.targets).length, 'refused in words, nothing stored: ' + k + ' = "' + v + '"', JSON.stringify(r)); } }

console.log('\nT3 · save: compare-and-set');
const calls = []; let ANSWER = null, ROWS = [];
ST.call = async (env, method, p, body) => { calls.push({ method, p, body });
  if (method === 'GET' && p === '/api/vt/targets') return { status: 200, ok: true, j: { rows: ROWS } };
  return ANSWER(body); };
let republished = null; ST.Pages.republishNow = (k) => { republished = k; return null; };
T.setCycle(DEC);
{ const cur = T.fieldsFrom(DEC).values;
  ANSWER = (body) => { ROWS = [{ cycle_key: DEC, targets: body.targets, rev: 1, updated_by: 'tester', updated_at: '2026-11-26T10:00:00Z' }]; return { status: 200, ok: true, j: { ok: true, row: ROWS[0] } }; };
  const r = await T.save({ ...cur, fitDigital: '80', convTarget: '8' });
  ok(r.ok && calls[0].method === 'POST' && calls[0].p === '/api/vt/targets' && calls[0].body.rev === 0 && calls[0].body.cycle === DEC, 'a first save POSTs {cycle, targets, rev: 0}', JSON.stringify(calls[0]));
  eq('…the saved targets apply at once: the engine reads December\'s entered fitment and conversion target', [E.budgetFor(DEC).cycle, E.budgetFor(DEC).b.fitment.digital['*'], E.convTargetFor(DEC)], [DEC, 0.8, { cycle: DEC, v: 8, fallback: false }]);
  eq('…and the digest republish is asked for', republished, DEC);
  ok(/saved \(version 1\) and apply now/.test(T._state.msg) && !T._state.err, 'the panel says it was saved, with the version', T._state.msg);
  calls.length = 0;
  const cur2 = T.fieldsFrom(DEC).values;
  eq('the panel now shows what was entered', [cur2.fitDigital, cur2.convTarget], [80, 8]);
  ANSWER = () => ({ status: 409, ok: false, j: { ok: false, error: 'stale', row: { rev: 2 } } });
  ROWS = [{ cycle_key: DEC, targets: { convTarget: 9 }, rev: 2, updated_by: 'someone', updated_at: '2026-11-26T10:05:00Z' }];
  const s = await T.save({ ...cur2, convTarget: '7' });
  ok(!s.ok && s.stale && calls[0].body.rev === 1, 'a save against an older version is refused (stale) — it sent the rev it read (1)', JSON.stringify(calls[0] && calls[0].body));
  ok(/Someone saved December 2026/.test(T._state.msg) && T._state.err, '…said in words', T._state.msg);
  eq('…and the live row is reloaded, never overwritten', E.convTargetFor(DEC), { cycle: DEC, v: 9, fallback: false });
  ANSWER = () => ({ status: 502, ok: false, j: { error: 'vt_targets_failed' } });
  const f = await T.save({ ...T.fieldsFrom(DEC).values, convTarget: '6' });
  ok(!f.ok && /NOT saved/.test(T._state.msg), 'a failed save says the targets were NOT saved', T._state.msg);
  const n = await T.save({ ...T.fieldsFrom(DEC).values });
  ok(n.ok && n.unchanged && /Nothing changed/.test(T._state.msg), 'nothing changed → nothing sent, said so', T._state.msg); }

console.log('\nT4 · the panel');
{ ST.Pages.setScoreInputs({ targets: [] }); T.setCycle(null);
  const h = T.cardHtml();
  ok(/cycle targets/.test(h) && /<select id="vtTgtCycle"/.test(h) && (h.match(/<option /g) || []).length === 2, 'the panel offers this business month and the next', h.slice(0, 160));
  ok(/conversion target: <b>none on file<\/b>/.test(h) && /Conversion is shown on each agent&#39;s card but not scored|Conversion is shown on each agent's card but not scored/.test(h), 'with no conversion target it says Conversion is shown, not scored');
  ok(T.FIELDS.every((f) => h.includes('data-vtt="' + f[0] + '"')), 'every field has its box (' + T.FIELDS.length + ')');
  ok(!/<script/i.test(h) && !/on(error|load)=/i.test(h), 'no script in the panel markup'); }

ST.Pages._reset();
console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
