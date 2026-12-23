#!/usr/bin/env node
/* verify-vt-bi-inactive.mjs — VEHICLE TRACKING TAKES THREE FILES (Spec 087, specs/087-vt-bi-inactive/).
 *
 * BI Active marks fitments, BI Inactive brings the cancellations, Schedulers Data adds the unfitted sales. FICTIONAL rows
 * only (vt-fixtures.mjs, CB91xx); the station runs in Node against a scripted Worker and the SQL in PGlite, so nothing
 * leaves the machine.
 *   P  parsing: both real layouts by column name, no VT line is a normal day, Active and Inactive told apart by content
 *   M  BI Inactive in the merge: cancels on its own day, once; never a live case, never a new sale; order does not matter
 *   R14 a sale made and cancelled between two uploads is added as a Cancelled sale, never as a fitment; only on proof
 *   S  Schedulers Data: adds unfitted sales, moves open cases, never a fitted one; only the newest sheet; no receipts = as before
 *   D  the file day: name, then the file's own newest day in the same business month, then the saved day
 *   I  the station: which card, which kind is committed, the receipt in words, no customer field sent
 *   H  the health alert and the page's gaps follow the three files once the first BI Inactive is in
 *   Q  migration-077 in PGlite: the kind, the reasons, who may give which, and the leads query's identical answers
 *
 *   node nicks_code/diagnostics/verify-vt-bi-inactive.mjs
 */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { biFile, biInactiveFile, schFile, xlsxBytes, serial, ROSTER, PII, BI_HDR } from './vt-fixtures.mjs';
import { splitSql, strip } from './usage-028-harness.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..'), require = createRequire(import.meta.url);
globalThis.self = globalThis;   // the station keeps its receipts on the page's global
const E = require(path.join(ROOT, 'nicks_code', 'vt-engine.js')), ST = require(path.join(ROOT, 'nicks_code', 'vt-pages.js'));
const XLSX = createRequire(path.join(HERE, 'node_modules', 'x.js'))('xlsx');
const RV = await import(pathToFileURL(path.join(ROOT, 'tools', 'vt-revert-upload.mjs')).href);
const H = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'vt-health.mjs')).href);
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + String(d).slice(0, 400) : '')); } };
const eq = (m, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), m, 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
const head = (t) => console.log('\n' + t);
const rc = (kind, on) => ({ kind, extract_on: on, state: 'committed' });
const X = 90870001, Y = 90870002, Z = 90870003;

head('P · parsing BI Inactive');
const inLine = (o) => ({ inst: '2026-12-08', deact: '2026-12-10', ...o });
for (const layout of ['new', 'old']) {
  const p = E.parseBiInactive(biInactiveFile([inLine({ cn: X }), inLine({ cn: X, unit: 'BEAME', deact: '2026-12-09' }), inLine({ cn: Y, unit: 'NOTVT' })], { layout }));
  eq(layout + ' layout: VT cases only, the first deactivation day, every row counted', [p.missing, Object.keys(p.cases), p.cases[X] && p.cases[X].deactivatedOn, p.rows, p.vtLines], [[], [String(X)], '2026-12-09', 3, 2]);
}
{ const p = E.parseBiInactive(biInactiveFile([inLine({ cn: Y, unit: 'NOTVT' })]));
  eq('no Vehicle Tracking line: no case and nothing missing', [p.missing, Object.keys(p.cases).length, p.rows], [[], 0, 1]); }
{ const a = biInactiveFile([inLine({ cn: X }), inLine({ cn: X, unit: 'BEAME', status: 'Active', deact: null })]);
  const p = E.parseBiInactive(a); eq('a case with another VT line still active in the same file is not a cancellation', [Object.keys(p.cases), p.partlyActive], [[], 1]); }
{ const a = biInactiveFile([inLine({ cn: X })]); a[0] = a[0].map((h) => (/deactivate/i.test(String(h)) ? 'Something Else' : h));
  ok(E.parseBiInactive(a).missing.includes('contract deactivate date'), 'a missing column is named'); }
eq('told apart by the Contract Status column', [E.biFileKind(biFile([{ cn: X }])), E.biFileKind(biInactiveFile([inLine({ cn: X })])), E.biFileKind(biInactiveFile([inLine({ cn: X })], { layout: 'old' })),
  E.biFileKind(biInactiveFile([])), E.biFileKind([BI_HDR])], ['active', 'inactive', 'inactive', 'inactive', null]);
{ const mixed = biFile([{ cn: X }, { cn: Y }]); mixed[1][1] = 'Inactive'; eq('an Active file with one inactive row stays BI Active', E.biFileKind(mixed), 'active'); }

head('M · BI Inactive in the merge');
const merge = (book, parsed, on, receipts) => E.merge(book, parsed, { extractOn: on, roster: ROSTER, receipts });
const biOn = (book, on, lines) => merge(book, E.parseBi(biFile(lines)), on, [rc('bi_fitted', on)]).book;
const inOn = (book, on, lines) => merge(book, E.parseBiInactive(biInactiveFile(lines)), on, []);
const B0 = biOn(E.emptyBook(), '2026-12-08', [{ cn: X, inst: '2026-12-08' }, { cn: Y, inst: '2026-12-08' }]);
{ const before = JSON.stringify(B0), m = inOn(B0, '2026-12-11', [inLine({ cn: X }), inLine({ cn: Z })]), r = m.book.cases[X];
  eq('the case is Cancelled on its deactivation day, with the reason', [r.status, r.statusOn, r.cancelReason], ['cancelled', '2026-12-10', 'deactivated']);
  eq('one event, and the counts say it', [m.events.length, m.events[0].from, m.events[0].reason, m.counts.toCancelled, m.counts.cancelledDeactivated], [1, 'fitted', 'deactivated', 1, 1]);
  const same = { ...r, status: 'fitted', statusOn: B0.cases[X].statusOn, cancelReason: null };
  eq('nothing but the status moved', same, B0.cases[X]);
  eq('a case that is not in the book is counted, never added', [m.counts.notInBook, !!m.book.cases[Z], m.counts['new']], [1, false, 0]);
  ok(JSON.stringify(m.book.cases[Y]) === JSON.stringify(B0.cases[Y]) && JSON.stringify(B0) === before, 'other cases and the input book are untouched');
  const again = inOn(m.book, '2026-12-12', [inLine({ cn: X })]);
  eq('the cumulative file next day cancels nothing twice', [again.events.length, again.cases.length, again.counts.alreadyCancelled], [0, 0, 1]);
  eq('a later BI Active that carries it again makes it Fitted', biOn(m.book, '2026-12-13', [{ cn: X }]).cases[X].status, 'fitted');
  eq('a BI Active older than the cancellation, loaded late, does not', biOn(m.book, '2026-12-09', [{ cn: X }]).cases[X].status, 'cancelled'); }
{ const act = (b) => biOn(b, '2026-12-11', [{ cn: X }]), ina = (b) => inOn(b, '2026-12-11', [inLine({ cn: X })]).book;
  eq('active and inactive on one day: it stays Fitted, whichever file is loaded first', [ina(act(B0)).cases[X].status, act(ina(B0)).cases[X].status], ['fitted', 'fitted']);
  eq('…and the receipt counts it', inOn(act(B0), '2026-12-11', [inLine({ cn: X })]).counts.stillActive, 1); }
eq('a deactivation dated after the file is held to the file day', inOn(B0, '2026-12-11', [inLine({ cn: X, deact: '2027-01-31' })]).book.cases[X].statusOn, '2026-12-11');
{ const RCA = [rc('bi_fitted', '2026-12-11')], P = (lines) => E.parseBiInactive(biInactiveFile(lines)), Zl = inLine({ cn: Z, inst: '2026-12-09', deact: '2026-12-10', seller: 'Alpha Test - Panimax', partner: 'RevX' });
  const m = merge(B0, P([Zl, inLine({ cn: Z, unit: 'BEAME', inst: '2026-12-09', deact: '2026-12-10' })]), '2026-12-11', RCA), r = m.book.cases[Z] || {};
  eq('R14 a sale no BI Active ever carried is added as a Cancelled sale, on its own days, with its seller', [r.status, r.cancelReason, r.soldOn, r.statusOn, r.sellerCb, r.leadSource, r.products], ['cancelled', 'deactivated', '2026-12-09', '2026-12-10', 'CB9101', 'revx', ['BEAME', 'MXV']]);
  eq('R14 one new sale, one cancellation, one event from nothing', [m.counts['new'], m.counts.toCancelled, m.counts.notInBook, m.events.length, m.events[0] && m.events[0].from], [1, 1, 0, 1, null]);
  const fl = (b, o) => E.model(b, ROSTER, { cycleKey: 'cycle-2026-12', asOf: '2026-12-11', ...o }), a0 = fl(B0).floor.mtd, a1 = fl(m.book).floor.mtd;
  eq('R14 it is one more sale and one more cancelled, and no fitment or value: nothing to be paid on', ['sales', 'cancelled', 'fitted', 'fitDone', 'value'].map((k) => a1[k] - a0[k]), [1, 1, 0, 0, 0]);
  eq('R14 it shows on its own cancellation day in any dates (spec 089)', [fl(m.book, { range: { from: '2026-12-10', to: '2026-12-10' } }).floor.range.canDone, fl(m.book, { range: { from: '2026-12-11', to: '2026-12-11' } }).floor.range.canDone], [1, 0]);
  const again = merge(m.book, P([Zl]), '2026-12-12', RCA); eq('R14 the cumulative file next day adds nothing twice', [again.counts['new'], again.events.length, again.counts.alreadyCancelled], [0, 0, 1]);
  const none = (what, lines, on, rcs) => { const x = merge(B0, P(lines), on, rcs); eq('R14 not added: ' + what, [x.counts['new'], x.counts.notInBook, !!x.book.cases[Z]], [0, 1, false]); return x; };
  none('no BI Active is loaded', [Zl], '2026-12-11', []); none('the newest BI Active is older than the cancellation, so it proves nothing', [Zl], '2026-12-11', [rc('bi_fitted', '2026-12-09')]);
  none('the line names no seller', [{ ...Zl, seller: '' }], '2026-12-11', RCA);
  const shut = none('a closed month without its final BI Active', [{ ...Zl, inst: '2026-11-20', deact: '2026-11-21' }], '2026-12-11', RCA); ok(shut.warnings.some((w) => /cycle-2026-11: 1/.test(w)), 'R14 and the receipt names that month', shut.warnings.join('|'));
  const un = merge(B0, P([{ ...Zl, seller: 'Nobody Listed' }]), '2026-12-11', RCA); eq('R14 a seller not on the list is added and named, credited to nobody', [un.unmatched.map((u) => u.cases), un.book.cases[Z].sellerCb], [[1], null]);
  eq('R14 a later BI Active that carries it makes it Fitted', biOn(m.book, '2026-12-14', [{ cn: Z, inst: '2026-12-12' }]).cases[Z].status, 'fitted'); }
{ const m = inOn(B0, '2026-12-11', []); eq('a file with no VT line changes nothing', [m.events.length, m.cases.length, m.counts.cases], [0, 0, 0]); }

head('S · Schedulers Data');
const sheet = (rows) => E.parseSchedulers(schFile(rows));
{ const RCA = [rc('bi_fitted', '2026-12-11')], m = merge(B0, E.parseBiInactive(biInactiveFile([inLine({ cn: Z, inst: '2026-12-09', deact: '2026-12-10', seller: 'Alpha Test' })])), '2026-12-11', RCA);
  const moved = merge(m.book, sheet([{ cn: Z, sold: '2026-12-08', result: 'Scheduled' }]), '2026-12-12', [rc('bi_fitted', '2026-12-11'), rc('bi_inactive', '2026-12-11')]).book.cases[Z];
  eq('R14 Schedulers Data gives it the true sale date, and it stays Cancelled', [moved.soldOn, moved.soldBasis, moved.status], ['2026-12-08', 'schedulers_data', 'cancelled']); }
const S1 = [{ cn: X, sold: '2026-12-07', result: 'Cancelled' }, { cn: 90870011, sold: '2026-12-09', result: 'Scheduled', appt: '2026-12-15' }, { cn: 90870012, sold: '2026-12-09', result: 'Missed' },
  { cn: 90870013, sold: '2026-12-10', result: 'Cancelled' }, { cn: 90870014, sold: '2026-12-10', result: 'Fitted' }, { cn: 90870015, sold: '2026-11-03', result: 'Cancelled' }];
const st = (b, cn) => b.cases[cn] && [b.cases[cn].status, b.cases[cn].cancelReason];
{ const old = merge(B0, sheet(S1), '2026-12-11'); eq('without the receipts nothing is added and no status moves (as before)', [old.events.length, old.counts.notInBook, old.counts['new']], [0, 5, 0]); }
const RC1 = [rc('bi_fitted', '2026-12-08'), rc('bi_fitted', '2026-11-25')];   // November's final BI Active is in
const m1 = merge(B0, sheet(S1), '2026-12-11', RC1);
{ const m = merge(B0, sheet(S1), '2026-12-11', [rc('bi_fitted', '2026-12-08'), rc('bi_fitted', '2026-11-10')]);
  eq('a closed month takes no unfitted sale until its final BI Active is in', [!!m.book.cases[90870015], m.counts.closedMonth, m.counts['new']], [false, 1, 3]);
  ok(m.warnings.some((w) => /cycle-2026-11: 1/.test(w) && /BI Active 251126/.test(w)), 'and the receipt names the month and the file to load', m.warnings.join('|')); }
eq('unfitted sales are added with the Result', [st(m1.book, 90870011), st(m1.book, 90870012), st(m1.book, 90870013)], [['scheduled', null], ['missed', null], ['cancelled', 'reported']]);
eq('a typed Fitted is never applied: it waits for BI Active', [st(m1.book, 90870014), m1.counts.waitingForBi], [undefined, 1]);
eq('a case BI Active fitted is never moved by the sheet', st(m1.book, X), ['fitted', null]);
{ const r = m1.book.cases[90870011]; eq('sale date, basis, seller, appointment and first/last seen', [r.soldOn, r.soldBasis, r.sellerCb, r.apptOn, r.firstSeen, r.lastSeen], ['2026-12-09', 'schedulers_data', 'CB9101', '2026-12-15', '2026-12-09', '2026-12-09']); }
eq('counts: four new, the typed Fitted left out', [m1.counts['new'], m1.counts.notInBook, m1.counts.cancelledReported], [4, 1, 2]);
{ const b = merge(m1.book, E.parseBi(biFile([{ cn: 90870011, seller: 'Other Person' }])), '2026-12-12', [rc('bi_fitted', '2026-12-12')]).book.cases[90870011];
  eq('a Created By that fits nobody never takes a sale from the seller on the sheet', [b.status, b.sellerCb], ['fitted', 'CB9101']); }
{ const day = (n) => ST.dayFor('vtSchedulers', 'sheet.xlsx', sheet(S1.slice(0, n)), '2026-12-15', '2026-12-15', [{ ...rc('schedulers_data', '2026-12-14'), id: 1, counts: { cases: 6 } }]).date;
  eq('an undated sheet at least as long as the last is not older than it; a shorter one is', [day(6), day(5)], ['2026-12-15', '2026-12-10']); }
{ const m = merge(m1.book, E.parseBi(biFile([{ cn: X }])), '2026-12-14', [rc('sched_missed', '2026-12-14'), rc('bi_inactive', '2026-12-11')]);
  eq('once BI Inactive is in use, absence never cancels', [m.counts.toCancelled, /BI Inactive/.test(m.cancel.note)], [0, true]); }
eq('a cancellation from a closed month settles in that month', m1.book.cases[90870015].statusOn, '2026-11-25');
{ const b = biOn(m1.book, '2026-12-10', [{ cn: 90870011 }, { cn: 90870013 }]);
  eq('BI Active fits an added sale, even a day behind the sheet, and a reported cancellation', [b.cases[90870011].status, b.cases[90870013].status], ['fitted', 'fitted']); }
{ const next = [{ cn: 90870011, sold: '2026-12-09', result: 'Cancelled' }, { cn: 90870012, sold: '2026-12-09', result: 'Scheduled' }, { cn: 90870013, sold: '2026-12-10', result: 'Scheduled' }];
  const m2 = merge(m1.book, sheet(next), '2026-12-14', [rc('schedulers_data', '2026-12-11')]);
  eq('the next sheet moves open cases and brings a reported cancellation back', [st(m2.book, 90870011), st(m2.book, 90870012), st(m2.book, 90870013)], [['cancelled', 'reported'], ['scheduled', null], ['scheduled', null]]);
  const late = merge(m2.book, sheet(S1), '2026-12-11', [rc('schedulers_data', '2026-12-14')]);
  eq('an older sheet loaded late moves no status', [late.events.length, late.counts['new'], late.counts.statusApplied], [0, 0, false]);
  ok(late.warnings.some((w) => /newer Schedulers Data/.test(w)), 'and says why', late.warnings.join('|'));
  const M = E.model(m2.book, ROSTER, {}); eq('the figures reach the sheet\'s own day', M.period.asOf, '2026-12-14'); }
{ const c = inOn(m1.book, '2026-12-12', [inLine({ cn: 90870011 })]).book, m = merge(c, sheet([{ cn: 90870011, sold: '2026-12-09', result: 'Scheduled' }]), '2026-12-14', [rc('schedulers_data', '2026-12-11')]);
  eq('a sale BI Inactive cancelled is not brought back by the sheet', st(m.book, 90870011), ['cancelled', 'deactivated']); }

head('O · files that arrive late, twice or corrected (code review, 22 Dec)');
{ const rowOf = (cn, sold, result) => sheet([{ cn, sold, result }]), dash = (b, on) => { const c = E.dashboard(b, ROSTER, { cycleKey: 'cycle-2026-12', asOf: on }).counts; return [c.scheduled, c.cancelled]; };
  const c1 = inOn(biOn(E.emptyBook(), '2026-12-03', [{ cn: X, inst: '2026-12-03' }]), '2026-12-10', [inLine({ cn: X, deact: '2026-12-05' })]).book;
  const bi = (on) => merge(c1, E.parseBi(biFile([{ cn: X }])), on, [rc('bi_inactive', '2026-12-10')]).book.cases[X].status;
  eq('a BI Active older than the BI Inactive that cancelled the sale never makes it Fitted; one of that day or later does', [bi('2026-12-08'), bi('2026-12-10'), bi('2026-12-11')], ['cancelled', 'fitted', 'fitted']);
  const s1 = merge(B0, rowOf(90870041, '2026-12-09', 'Scheduled'), '2026-12-22', RC1).book, late = inOn(s1, '2026-12-21', [inLine({ cn: 90870041, deact: '2026-12-15' })]).book;
  eq('a cancellation is never dated before the sale\'s last status day, and the report counts it', [late.cases[90870041].statusOn, dash(late, '2026-12-22')], ['2026-12-22', [0, 1]]);
  const typed = merge(B0, rowOf(90870042, '2026-12-09', 'Cancelled'), '2026-12-18', RC1).book, proven = inOn(typed, '2026-12-19', [inLine({ cn: 90870042 })]);
  eq('BI Inactive takes over a cancellation the schedulers typed, with no second event', [st(proven.book, 90870042), proven.events.length], [['cancelled', 'deactivated'], 0]);
  eq('so a later sheet cannot undo it', st(merge(proven.book, rowOf(90870042, '2026-12-09', 'Scheduled'), '2026-12-22', RC1).book, 90870042), ['cancelled', 'deactivated']);
  let b = merge(B0, rowOf(90870043, '2026-12-09', 'Scheduled'), '2026-12-18', RC1).book;
  for (const r of ['Cancelled', 'Scheduled']) b = merge(b, rowOf(90870043, '2026-12-09', r), '2026-12-19', RC1).book;
  b.events.sort((x, y) => x.caseNumber.localeCompare(y.caseNumber) || x.onDate.localeCompare(y.onDate) || x.to.localeCompare(y.to));   // the order vt_book returns
  eq('a sheet corrected on the same day: the report shows the corrected status', [st(b, 90870043), dash(b, '2026-12-19')], [['scheduled', null], [1, 0]]);
  const day = (saved) => ST.dayFor('vtSchedulers', 'sheet.xlsx', sheet(S1), '2026-12-15', saved, [{ ...rc('schedulers_data', '2026-12-10'), id: 1, counts: { cases: 6 } }]).date;
  eq('two sheets with the same newest sale day are told apart by the day they were saved', [day('2026-12-14'), day('2026-12-10')], ['2026-12-14', '2026-12-10']); }

head('D · the file day');
{ const day = (aoa, name, today, saved) => E.fileDay(name, E.parseBi(aoa).through, today, saved);
  const f = biFile([{ cn: X, inst: '2026-12-13' }, { cn: Y, unit: 'NOTVT', inst: '2026-12-14' }]);
  eq('the date in the name wins', day(f, 'BI Active 151226.xlsx', '2026-12-22', '2026-12-22').date, '2026-12-15');
  eq('no date in the name: the newest contract day in the whole file', [day(f, 'BI Active.xlsx', '2026-12-22', '2026-12-22').date, day(f, 'BI Active.xlsx', '2026-12-22', '2026-12-22').from], ['2026-12-14', 'contents']);
  eq('contents from another business month are not trusted: the saved day', day(f, 'BI Active.xlsx', '2027-01-08', '2027-01-07').date, '2027-01-07');
  eq('nothing to go on: today, said to be assumed', [E.fileDay('x.xlsx', null, '2026-12-22', null).date, E.fileDay('x.xlsx', null, '2026-12-22', null).from], ['2026-12-22', 'today']);
  eq('BI Inactive and Schedulers Data carry their newest day too', [E.parseBiInactive(biInactiveFile([inLine({ cn: X })])).through, sheet(S1).through], ['2026-12-10', '2026-12-10']); }

head('I · the station');
const cols = E.BOOK_COLS, dbCol = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const asRpc = (b, rev) => ({ rev, openedOn: b.openedOn, openingBookOn: b.openingBookOn, cases: Object.values(b.cases).map((r) => cols.map((k) => (r[k] === undefined ? null : r[k]))), events: b.events.map((e) => [e.caseNumber, e.onDate, e.from, e.to, e.apptOn, e.reason]) });
async function send(name, aoa, slot, { book = B0, uploads = [], sheetName = 'Export', found } = {}) {
  const calls = []; const J = (j) => ({ status: 200, ok: true, text: async () => JSON.stringify(j) });
  const fetch = async (u, o = {}) => { const p = new URL(u).pathname, body = o.body ? JSON.parse(o.body) : null; calls.push({ p, body, raw: o.body || '' });
    if (p === '/api/vt/uploads') return J({ uploads }); if (p === '/api/vt/roster') return J({ as_of: '2026-12-01', list_as_of: '2026-12-01', rows: [] });
    if (p === '/api/vt/book') return J(asRpc(book, 4)); if (p === '/api/vt/upload/begin') return J({ id: 9 }); return J(p.endsWith('commit') ? { rev: 5 } : { ok: true }); };
  const toasts = []; globalThis.toast = (m) => toasts.push(String(m)); globalThis.__vtReceipts = [];
  const buf = xlsxBytes(aoa, sheetName), hash = crypto.createHash('sha256').update(buf).digest('hex');
  const res = await ST.ingest(name, buf, hash, slot, found || { kind: 'vtBiFitted', sheet: sheetName }, { fetch, XLSX, now: Date.parse('2026-12-22T08:00:00Z'), fileMs: Date.parse('2026-12-22T07:00:00Z') });
  const at = (s) => (calls.find((c) => c.p.endsWith(s)) || {}).body;
  return { res, begin: at('begin'), commit: at('commit'), toasts, calls, lines: globalThis.__vtReceipts[0] ? ST.receiptLines(globalThis.__vtReceipts[0]) : [] };
}
const INA = biInactiveFile([inLine({ cn: X }), inLine({ cn: Z }), inLine({ cn: Y, unit: 'NOTVT' })]);
{ const r = await send('BI Inactive 111226.xlsx', INA, 'vtBiInactive');
  eq('committed as its own kind, on the day in its name', [r.res, r.begin && r.begin.p_kind, r.begin && r.begin.p_extract_on], [true, 'bi_inactive', '2026-12-11']);
  eq('one case and one event are sent', [r.commit && r.commit.p_cases, r.commit && r.commit.p_events], [1, 1]);
  ok(/Cancelled.*1/.test(r.lines.join('\n')) && /not in the book/.test(r.lines.join('\n')) && /VAS money unchanged/.test(r.lines.join('\n')), 'the receipt says what it cancelled and what it left alone', r.lines.join(' | '));
  const sent = r.calls.map((c) => c.raw).join('\n'); ok(!PII.some((x) => sent.includes(x)), 'no customer field is sent', PII.filter((x) => sent.includes(x)).join()); }
{ const r = await send('BI Inactive.xlsx', biInactiveFile([inLine({ cn: X })], { layout: 'old' }), 'vtBiFitted');
  eq('dropped on the BI Active card, in the old layout, with no date: still BI Inactive, on its own day', [r.begin && r.begin.p_kind, r.begin && r.begin.p_extract_on], ['bi_inactive', '2026-12-10']);
  ok(r.toasts.some((t) => /actually VT · BI Inactive/.test(t)), 'and the uploader is told', r.toasts.join('|')); }
{ const r = await send('BI Active 111226.xlsx', biFile([{ cn: X }]), 'vtBiInactive'); eq('a BI Active file on the BI Inactive card is BI Active', r.begin && r.begin.p_kind, 'bi_fitted'); }
{ const r = await send('BI Inactive 111226.xlsx', biInactiveFile([inLine({ cn: Y, unit: 'NOTVT' })]), 'vtBiInactive');
  ok(r.res === true && r.commit && r.commit.p_cases === 0 && /No Vehicle Tracking/.test(r.lines.join('\n')), 'a day with no VT cancellation loads, and says so', r.lines.join(' | ')); }
{ const r = await send('BI Inactive 111226.xlsx', [BI_HDR], 'vtBiInactive'); ok(r.res === false && !r.begin, 'an empty export with no filter line is refused, nothing begun'); }
{ const r = await send('BI Inactive 111226.xlsx', INA, 'vtBiInactive', { book: E.emptyBook() }); ok(r.res === false && !r.begin, 'on an empty book it is refused in words, nothing begun'); }
{ const r = await send('VT Scheduled Report (6am update).xlsx', schFile(S1), 'vtSchedulers', { sheetName: 'Schedulers Data', found: { kind: 'vtSchedulers', sheet: 'Schedulers Data' }, uploads: [rc('schedulers_data', '2026-12-05')] });
  eq('Schedulers Data adds its sales through the station, dated from its contents', [r.begin && r.begin.p_extract_on, r.commit && r.commit.p_events], ['2026-12-10', 3]);
  ok(/added/i.test(r.lines.join('\n')) && !/no status \(Fitted/.test(r.lines.join('\n')), 'its receipt describes what it did', r.lines.join(' | ')); }
{ const cards = [...ST.slotsHtml().matchAll(/data-vtslot="(\w+)"/g)].map((m) => m[1]), names = [...ST.slotsHtml().matchAll(/<div class="shead"><b>([^<]+)</g)].map((m) => m[1]);
  eq('three cards', [cards, names], [['vtBiFitted', 'vtBiInactive', 'vtSchedulers'], ['VT · BI Active', 'VT · BI Inactive', 'VT · Schedulers Data']]); }

head('H · health and gaps');
{ const up = (kind, d) => ({ kind, state: 'committed', extract_on: d, committed_at: d + 'T07:00:00Z', started_at: d + 'T06:59:00Z' }), now = Date.parse('2026-12-22T12:00:00Z');
  const gap = (u) => (H.evaluateVtHealth({ now, uploads: u, digest: null }).find((a) => a.id === 'vt-upload-gap') || {}).message || '';
  ok(/Scheduled & Missed/.test(gap([up('bi_fitted', '2026-12-22'), up('sched_missed', '2026-12-07')])), 'before the first BI Inactive the old pair is watched');
  eq('once BI Inactive is in use, Scheduled & Missed is never asked for', gap([up('bi_fitted', '2026-12-22'), up('sched_missed', '2026-12-07'), up('bi_inactive', '2026-12-22')]), '');
  ok(/BI Inactive file since Thu 17 Dec/.test(gap([up('bi_fitted', '2026-12-22'), up('bi_inactive', '2026-12-17')])), 'a missing BI Inactive is named', gap([up('bi_fitted', '2026-12-22'), up('bi_inactive', '2026-12-17')]));
  const g = E.uploadGaps([up('bi_fitted', '2026-12-17'), up('sched_missed', '2026-12-17'), up('bi_fitted', '2026-12-18'), up('bi_inactive', '2026-12-18'), up('bi_fitted', '2026-12-21')], { period: { from: '2026-11-26', asOf: '2026-12-21' } });
  eq('the page\'s gaps change over on the day of the first BI Inactive', g, [{ date: '2026-12-21', missing: ['BI Inactive'] }]); }

head('Q · migration-077');
const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const db = new PGlite(), SQLF = (f) => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8').replace(/\r\n/g, '\n');
await db.exec(`create role service_role bypassrls; create role anon; create role authenticated;`);
const pick = (file, re) => splitSql(SQLF(file)).filter((x) => re.test(strip(x)));
for (const s of [...pick('migration-010-source-tables.sql', /^create table if not exists vici_calls/i), ...pick('migration-014-agent-list-sync.sql', /^create or replace function norm_cb/i)]) await db.exec(s);
for (const f of ['migration-071-vt-facts.sql', 'migration-073-vt-schedulers.sql', 'migration-074-vt-score-inputs.sql', 'migration-075-vt-upload-revert.sql', 'migration-076-vt-revert-delete-guard.sql']) for (const s of splitSql(SQLF(f))) await db.exec(s);
await db.exec(`insert into vici_calls (call_date, call_day, agent_login, lead_id, status, employee_code)
  select ts, (ts at time zone 'Africa/Johannesburg')::date, a, l, 'A' || g, e from (select g, '2026-11-24 22:30+00'::timestamptz + (g * interval '97 minutes') ts, (array['0123','123','0456','VDAD',''])[1 + g % 5] a, (array['L1','L2','L3','','L5','L6','L7'])[1 + g % 7] l, (array['CB123','CB-123',null,'',' CB 456 '])[1 + (g / 3) % 5] e from generate_series(1, 700) g) x`);
const one = async (q, p = []) => (await db.query(q, p)).rows[0], err = async (f) => { try { await f(); return ''; } catch (e) { return String(e.message || e); } };
const WINS = [['2026-11-26', '2026-12-25'], ['2026-11-25', '2026-11-25'], ['2026-12-01', '2026-12-03'], ['2026-12-01', '2026-11-01'], ['2026-01-01', '2026-12-01']];
const leads = async () => { const o = []; for (const w of WINS) o.push((await one('select vt_dialled_leads($1,$2) v', w)).v); return o; };
const before = await leads(); let bad = '';
for (const s of splitSql(SQLF('migration-077-vt-bi-inactive.sql'))) { try { await db.exec(s); } catch (e) { bad = strip(s).slice(0, 80) + ' :: ' + e.message; break; } }
eq('migration-077 applies', bad, '');
ok(before[0].rows.length >= 2, 'the leads fixture has several agents', JSON.stringify(before[0]));
eq('vt_dialled_leads answers exactly as before, in every window', await leads(), before);
{ await db.exec(`insert into vici_calls (call_date, call_day, agent_login, lead_id, status, employee_code) values ('2026-12-02 08:00+02','2026-12-02','0123','NEWLEAD','A','CB123'), (now(), (now() at time zone 'Africa/Johannesburg')::date, '0123','TODAY1','A','CB123')`);
  const n = async (a, b) => { const v = (await one(`select vt_dialled_leads(${a},${b}) v`)).v; return (v.rows.find((r) => r.code === 'CB123') || {}).leads; };
  const cur = await n(`current_date - 3`, `current_date + 1`); await db.exec(`insert into vici_calls (call_date, call_day, agent_login, lead_id, status, employee_code) values (now(), (now() at time zone 'Africa/Johannesburg')::date, '0123','TODAY2','A','CB123')`);
  eq('an open window is always counted live', await n(`current_date - 3`, `current_date + 1`), cur + 1);
  await db.exec(`insert into vt_leads_cache (p_from, p_to, rows, built_at) values ('2026-01-01','2026-01-31','[{"code":"CB123","leads":77}]', now() - interval '2 hours'), ('2026-02-01','2026-02-28','[{"code":"CB123","leads":77}]', now() - interval '2 days')`);
  const late = `(now() at time zone 'Africa/Johannesburg')::date - 2`, was = (await n(late, late)) || 0;
  await db.exec(`insert into vici_calls (call_date, call_day, agent_login, lead_id, status, employee_code) values (now() - interval '2 days', ${late}, '0123','LATE1','A','CB123')`);
  eq('a dialler file that arrives after the window ended is still counted', await n(late, late), was + 1);
  eq('a window closed for a week is remembered for a day, then counted again', [await n(`'2026-01-01'::date`, `'2026-01-31'::date`), await n(`'2026-02-01'::date`, `'2026-02-28'::date`)], [77, undefined]); }
await db.exec(`set vt.today = '2026-12-22'`);
let hash = 0; const cyc = 'cycle-2026-12';
async function commit(kind, on, m) {
  const id = (await one('select vt_upload_begin($1,$2,$3,$4,$5,$6) v', [(++hash).toString(16).padStart(64, '0'), kind, kind + '.xlsx', on, cyc, 'tester'])).v.id;
  const cs = m.cases.map(ST.caseRowToDb), ev = m.events.map(ST.eventToDb), rev = (await one('select rev from vt_book_rev')).rev;
  if (cs.length) await db.query('select vt_upload_stage($1,$2,0,$3::jsonb,$4)', [id, 'case', JSON.stringify(cs), 'tester']);
  if (ev.length) await db.query('select vt_upload_stage($1,$2,0,$3::jsonb,$4)', [id, 'event', JSON.stringify(ev), 'tester']);
  return (await one('select vt_upload_commit($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,false,$6,$7,$8) v', [id, rev, JSON.stringify(m.counts), '[]', '[]', cs.length, ev.length, 'tester'])).v; }
const book = async () => E.bookFromRpc((await one('select vt_book(null) v')).v);
ok(/opening_book_before_first_day/.test(await err(() => commit('bi_inactive', '2026-12-08', { cases: [], events: [], counts: {} }))), 'BI Inactive cannot open an empty book');
await commit('bi_fitted', '2026-12-08', merge(E.emptyBook(), E.parseBi(biFile([{ cn: X, inst: '2026-12-08' }, { cn: Y, inst: '2026-12-08' }])), '2026-12-08', []));
await commit('schedulers_data', '2026-12-11', merge(await book(), sheet(S1), '2026-12-11', RC1));
await commit('bi_inactive', '2026-12-11', inOn(await book(), '2026-12-11', [inLine({ cn: Y })]));
{ const want = inOn(m1.book, '2026-12-11', [inLine({ cn: Y })]).book, got = await book(), pickRow = (b) => Object.keys(b.cases).sort().map((c) => cols.map((k) => { const v = b.cases[c][k]; return v == null ? null : k === 'chargeEx' || k === 'gwpRpt' ? +v : v; }));
  eq('three files through the real SQL give the engine\'s own book', pickRow(got), pickRow(want));
  const e = (b) => b.events.map((x) => [x.caseNumber, x.onDate, x.from, x.to, x.reason].join()).sort(); eq('and its events', e(got), e(want)); }
await commit('bi_inactive', '2026-12-12', { cases: [], events: [], counts: {} }); ok(true, 'a BI Inactive with nothing to cancel commits');
{ const base = await book(), m = merge(base, sheet([{ cn: 90870031, sold: '2026-12-10', result: 'Scheduled' }]), '2026-12-12', RC1), up = await commit('schedulers_data', '2026-12-12', m), rev = (await one('select rev from vt_book_rev')).rev;
  const planned = RV.planRevert({ liveRows: (await db.query('select * from vt_cases')).rows, liveEvents: (await db.query('select * from vt_case_events')).rows, targetId: up.upload, targetExtract: '2026-12-12', targetKind: 'schedulers_data', replayBook: base, lastBy: {} });
  eq('a sheet that added a sale sold before its own day is planned for removal', planned.delete, ['90870031']);
  const undone = (await one('select vt_upload_revert($1,$2,$3,$4::jsonb,$5) v', [up.upload, rev, [90870031], '[]', 'tester'])).v;
  eq('and can be undone in the database', [undone.deleted, !!(await book()).cases[90870031]], [1, false]); }
{ const base = await book(), N = 90870051, m = merge(base, E.parseBiInactive(biInactiveFile([inLine({ cn: N, inst: '2026-12-10', deact: '2026-12-11', seller: 'Alpha Test' })])), '2026-12-12', [rc('bi_fitted', '2026-12-12')]);
  const up = await commit('bi_inactive', '2026-12-12', m), got = (await book()).cases[N], rev = (await one('select rev from vt_book_rev')).rev;
  eq('R14 the database takes the added sale as it is', [got && got.status, got && got.soldOn, got && got.sellerCb], ['cancelled', '2026-12-10', 'CB9101']);
  const undone = (await one('select vt_upload_revert($1,$2,$3,$4::jsonb,$5) v', [up.upload, rev, [N], '[]', 'tester'])).v; eq('R14 and the upload can be undone', [undone.deleted, !!(await book()).cases[N]], [1, false]); }
{ const b = await book(), forged = (reason) => { const r = { ...b.cases[X], status: 'cancelled', statusOn: '2026-12-13', cancelReason: reason }; return { cases: [r], events: [{ caseNumber: String(X), onDate: '2026-12-13', from: 'fitted', to: 'cancelled', apptOn: null, reason }], counts: {} }; };
  ok(/bad_cancel/.test(await err(() => commit('bi_inactive', '2026-12-13', forged('reported')))) && /bad_cancel/.test(await err(() => commit('schedulers_data', '2026-12-13', forged('deactivated')))), 'each reason is accepted only from the file that can prove it'); }
{ const g = (await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vt\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)).rows;
  const t = await one(`select relrowsecurity r, has_table_privilege('anon','vt_leads_cache','select') a from pg_class where relname = 'vt_leads_cache'`);
  eq('no function or table is open to anon', [g.map((x) => x.proname), t], [[], { r: true, a: false }]); }
{ const M = SQLF('migration-077-vt-bi-inactive.sql'), C = E.VT_RULES.status.cancellation, want = C.reasons.concat(C.reported.reason).join();
  const lists = [...M.matchAll(/(?:cancel_reason|reason) in \(([^)]*)\)/g)].map((m) => m[1].replace(/['\s]/g, '')); ok(lists.length >= 2 && lists.every((l) => l === want), 'the SQL reasons are the rule book\'s', lists.join(' | ')); }

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
