#!/usr/bin/env node
/* verify-lake-load-092.mjs — the lake loader does no work for a store that has not changed (spec 092).
 *
 *   node nicks_code/diagnostics/verify-lake-load-092.mjs
 *
 * PGlite (in-process PostgreSQL, no network), fictional rows, the real loadAll()/afterLoad()/state functions.
 *   L1  new rows are counted from the insert itself — on plain and partitioned tables — and match what the table really gained
 *   L2  no statement counts a whole table
 *   L3  an unchanged store costs no query at all; a changed one is loaded; the lake ends exactly as a full load leaves it
 *   L4  the first run of a day does everything again, so a row lost from the lake comes back
 *   L5  a failed source is never remembered as loaded; a dry run remembers nothing
 *   L6  agent_day is refreshed only for the sources it is built from; the duplicate report runs once a day
 *   L7  state that cannot be read or written never stops a load
 */
import path from 'node:path'; import fs from 'node:fs'; import crypto from 'node:crypto'; import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const L = await import(pathToFileURL(path.join(ROOT, 'tools', 'lake-load.mjs')).href);
let pass = 0, fail = 0;
const ok = (m, c, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };
for (const f of ['readState', 'saveState', 'signatureOf', 'nextState', 'refreshNeeded', 'onFreshConnection']) if (typeof L[f] !== 'function') { console.log('  FAIL lake-load.mjs does not export ' + f + '()'); process.exit(1); }

const db = new PGlite();
/* the columns come from the loader's own mapping, so a new mapped column cannot be forgotten here */
const TYPES = { call_date: 'timestamptz', call_day: 'date', snapshot_date: 'date', attendance_date: 'date', deactivate_date: 'date', closed_at: 'timestamptz', length_in_sec: 'int' };
for (const [src, m] of Object.entries(L.MAP)) {
  const cols = Object.keys(m.row({})), keys = L.keyColsOf(m), by = { sf_open_cases: 'snapshot_date', vici_calls: 'call_date', sf_closed_cases: 'closed_at' }[m.table];
  await db.exec(`create table ${m.table} (${cols.map((c) => c + ' ' + (TYPES[c] || 'text')).join(', ')}, ${src === 'REFERRALS' ? 'synced_at' : 'loaded_at'} timestamptz not null default now(), primary key (${keys.join(', ')}))${by ? ` partition by range (${by})` : ''};
    ${by ? `create table ${m.table}_a partition of ${m.table} for values from ('2026-11-01') to ('2026-12-01'); create table ${m.table}_b partition of ${m.table} for values from ('2026-12-01') to ('2027-01-01');` : ''}`);
}
await db.exec(`create table rules (key text primary key, value jsonb not null, updated_at timestamptz default now(), updated_by text)`);

let sent = [];
const client = { query: async (t, p) => { sent.push(t); return db.query(t, p); } };
const store = {
  ATTENDANCE: [['2026-12-01', 'CB9101'], ['2026-12-01', 'CB9102']].map(([d, cb]) => ({ _d: d, employee_code: cb, status_code: '1' })),
  SF_OPEN_CASES: ['2026-11-30', '2026-12-01'].flatMap((d) => ['1', '2', '3'].map((n) => ({ _d: d, case_number: n, status: 'New' }))),
  VICI_CALL_REPORT: ['2026-11-30', '2026-12-01'].flatMap((d) => ['1', '2'].map((n) => ({ call_dt: d + ' 09:00:00', _d: d, user_raw: 'CB9101', lead_id: n, status: 'SALE', length_in_sec: '30' }))),
  REFERRALS: [{ contact_id: 'c1', ref_date: '2026-12-01' }],
};
let reads = [];
const readRows = async (src, seen) => { reads.push(src); if (!store[src]) return null; const text = JSON.stringify(store[src]), sig = L.signatureOf(text); return { sig, rows: sig === seen ? null : JSON.parse(text) }; };
const run = async (o = {}) => { sent = []; reads = []; const log = []; const r = await L.loadAll({ client, readRows, log: (x) => log.push(x), ...o }); return { ...r, log: log.join('\n'), sent: [...sent] }; };
const total = async (t) => (await db.query(`select count(*)::int n from ${t}`)).rows[0].n;
const tables = ['attendance', 'sf_open_cases', 'vici_calls', 'referrals'];
const totals = async () => { const o = {}; for (const t of tables) o[t] = await total(t); return o; };
const contents = async () => { const o = {}; for (const t of tables) o[t] = (await db.query(`select to_jsonb(x) - 'loaded_at' - 'synced_at' j from ${t} x order by 1`)).rows.map((r) => JSON.stringify(r.j)); return JSON.stringify(o); };

console.log('\nL1 + L2 · new rows come from the insert, not from counting tables');
let r = await run();
ok('an empty lake: every row is new (2 + 6 + 4 + 1)', r.grandOut === 13 && r.failed.length === 0, r.grandOut + ' ' + JSON.stringify(r.reasons));
ok('…per source, partitioned tables included', JSON.stringify(r.fresh) === JSON.stringify({ ATTENDANCE: 2, SF_OPEN_CASES: 6, VICI_CALL_REPORT: 4, REFERRALS: 1 }), JSON.stringify(r.fresh));
const first = r.signatures;
r = await run();
ok('the same rows sent again: none is new', r.grandOut === 0 && r.sent.some((q) => /^insert into sf_open_cases/.test(q)), String(r.grandOut));
store.SF_OPEN_CASES[5].status = 'Working'; store.SF_OPEN_CASES.push({ _d: '2026-12-01', case_number: '4', status: 'New' });
const before = await totals(); r = await run(); const after = await totals();
ok('one corrected row and one new row: exactly one is new, and the table grew by one', r.fresh.SF_OPEN_CASES === 1 && after.sf_open_cases - before.sf_open_cases === 1, JSON.stringify(r.fresh));
ok('…and the correction landed', (await db.query(`select status from sf_open_cases where snapshot_date='2026-12-01' and case_number='3'`)).rows[0].status === 'Working');
await db.exec('delete from sf_open_cases'); r = await run({ chunk: 2, only: 'SF_OPEN_CASES' });
ok('small batches add up to the same count', r.grandOut === 7, String(r.grandOut));
r = await run();
ok('no statement counts a whole table', !r.sent.some((q) => /^\s*select count\(\*\)[^;]*from \w+\s*$/i.test(q)), r.sent.map((q) => q.slice(0, 50)).join(' | '));

console.log('\nL3 · a store that has not changed costs nothing');
const seen = (await run()).signatures;
r = await run({ seen });
ok('nothing changed: not one query', r.sent.length === 0 && r.grandOut === 0 && r.failed.length === 0, String(r.sent.length));
ok('…every store was still looked at, and the log says why nothing was sent', reads.length >= 4 && (r.log.match(/unchanged since/g) || []).length === 4, r.log);
ok('…and what was loaded stays remembered', JSON.stringify(r.signatures) === JSON.stringify(seen));
store.VICI_CALL_REPORT.push({ call_dt: '2026-12-02 10:00:00', _d: '2026-12-02', user_raw: 'CB9102', lead_id: '9', status: 'NI', length_in_sec: '12' });
r = await run({ seen });
ok('one store changed: only that table is touched, and its new row is counted', r.grandOut === 1 && r.sent.length > 0 && r.sent.every((q) => /vici_calls/.test(q)), r.sent.map((q) => q.slice(0, 40)).join(' | '));
const loaded = r.signatures, skipping = await contents(); for (const t of tables) await db.exec('delete from ' + t); await run();
ok('the lake is identical to one built by a full load of the same stores', await contents() === skipping);
ok('the signature covers the loader itself, so a changed mapping is sent again', L.signatureOf('[1]') === crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'tools', 'lake-load.mjs'))).update('[1]').digest('hex'));
ok('the signature follows the content', L.signatureOf('[1]') === L.signatureOf('[1]') && L.signatureOf('[1]') !== L.signatureOf('[2]') && first.ATTENDANCE.length === 64);

console.log('\nL4 · once a day everything is checked again');
await L.saveState(client, { day: '2026-12-01', sources: loaded, auditDay: '2026-12-01' });
let st = await L.readState(client, '2026-12-01');
ok('later the same day: the stores loaded are remembered', Object.keys(loaded).length === 4 && Object.keys(loaded).every((k) => st.sources[k] === loaded[k]) && st.auditDay === '2026-12-01');
await db.exec(`delete from attendance where employee_code='CB9102'`);
st = await L.readState(client, '2026-12-02');
ok('a new day remembers none', JSON.stringify(st.sources) === '{}' && st.auditDay === '2026-12-01', JSON.stringify(st));
r = await run({ seen: st.sources });
ok('…so a row lost from the lake is put back', r.fresh.ATTENDANCE === 1 && await total('attendance') === 2, JSON.stringify(r.fresh));

console.log('\nL5 · only what really loaded is remembered');
const real = client.query, locked = async (t, p) => { if (/^insert into referrals/.test(t)) throw new Error('locked'); return real(t, p); };
client.query = locked; r = await run();
ok('a source that failed is not remembered, the others are', !('REFERRALS' in r.signatures) && 'ATTENDANCE' in r.signatures && r.failed.join() === 'REFERRALS', JSON.stringify(Object.keys(r.signatures)));
r = await run({ seen: { REFERRALS: 'older' } }); client.query = real;
ok('…even when an older copy of it had loaded', !('REFERRALS' in r.signatures));
r = await run({ dry: true });
ok('a dry run remembers nothing and writes nothing', Object.keys(r.signatures).length === 0 && !r.sent.some((q) => /^insert/.test(q)), JSON.stringify(r.signatures));

console.log('\nL6 · the work after the load');
const after6 = async (o) => { const q = []; const x = await L.afterLoad({ client: { query: async (s) => { q.push(s); return { rows: [] }; } }, aborted: '', dry: false, log: () => {}, ...o }); return { q: q.join(' | '), x }; };
let a = await after6({ grandOut: 5, fresh: { REFERRALS: 3, SF_INACTIVE: 2 }, audit: false });
ok('only referrals and deactivations were new: agent_day is not built from them, so it is not refreshed', a.q === '', a.q);
for (const s of ['ATTENDANCE', 'QA_EVALUATIONS', 'SF_OPEN_CASES', 'SF_CLOSED_CASES', 'VICI_CALL_REPORT']) { a = await after6({ grandOut: 1, fresh: { [s]: 1 }, audit: false }); ok(s + ' had a new row: agent_day is refreshed', /refresh materialized view concurrently agent_day/.test(a.q), a.q); }
const view = fs.readFileSync(path.join(ROOT, 'supabase', 'migration-027-lake-partitions.sql'), 'utf8').match(/create materialized view if not exists agent_day as([\s\S]*?)with no data/)[1];
ok('that list is what the view really reads', Object.entries(L.MAP).every(([s, m]) => new RegExp('from ' + m.table + '\\b').test(view) === L.AGENT_DAY_SOURCES.includes(s)));
a = await after6({ grandOut: 1, fresh: { VICI_CALL_REPORT: 1 }, audit: false });
ok('the duplicate report already ran today: not again', !/lake_duplicates/.test(a.q) && a.x.audited === false && /today/.test(a.x.auditNote), JSON.stringify(a.x));
a = await after6({ grandOut: 1, fresh: { REFERRALS: 1 }, audit: true });
ok('not yet today: it runs, and says so', /lake_duplicates/.test(a.q) && a.x.audited === true, JSON.stringify(a.x));
a = await after6({ grandOut: 0, fresh: {}, audit: true });
ok('nothing new: it waits for the first run that adds a row', a.q === '' && a.x.audited === false);

/* a refresh that did not go through is owed (review, 29 Dec): the retry finds the rows already there, so "new rows" alone never asks again */
ok('a load that added rows and then failed still owes the refresh', await (async () => { let k = 0; const c2 = { query: async (t, p) => { if (/^insert into attendance/.test(t) && ++k === 2) throw new Error('locked'); return db.query(t, p); } }; await db.exec('delete from attendance'); const x = await L.loadAll({ client: c2, readRows, only: 'ATTENDANCE', chunk: 1, log: () => {} }); return x.failed.join() === 'ATTENDANCE' && L.refreshNeeded(x.fresh, false); })());
ok('nothing new and nothing owed: no refresh', L.refreshNeeded({ REFERRALS: 4, ATTENDANCE: 0 }, false) === false);
a = await after6({ grandOut: 0, fresh: {}, audit: true, refreshDue: true });
ok('owed from an earlier run: refreshed although nothing is new, and no report', /refresh materialized view/.test(a.q) && !/lake_duplicates/.test(a.q), a.q);
const ns = L.nextState({ state: { sources: { ATTENDANCE: 'a', REFERRALS: 'r' }, auditDay: '2026-12-01' }, today: '2026-12-02', signatures: { VICI_CALL_REPORT: 'v' }, failed: ['REFERRALS'], audited: false, refreshDue: true });
ok('the record: the failed source is forgotten, the rest kept, the refresh owed', JSON.stringify(ns) === JSON.stringify({ day: '2026-12-02', sources: { ATTENDANCE: 'a', VICI_CALL_REPORT: 'v' }, auditDay: '2026-12-01', refreshDue: true }), JSON.stringify(ns));
await L.saveState(client, ns); ok('…and it is read back, on the next day too', (await L.readState(client, '2026-12-03')).refreshDue === true);
const mainSrc = fs.readFileSync(path.join(ROOT, 'tools', 'lake-load.mjs'), 'utf8'), at = (s) => mainSrc.indexOf(s);
/* a query timeout leaves the run's connection busy: what earlier sources added is recorded over a second one */
const calls = [], stub = (bad) => () => ({ on() {}, connect: async () => { calls.push('connect'); if (bad) throw new Error('no route'); }, end: async () => { calls.push('end'); } });
ok('after a timeout the record goes over a fresh connection, which is closed', await L.onFreshConnection(stub(false), async () => { calls.push('save'); }, () => {}) === true && calls.join() === 'connect,save,end', calls.join());
let unsaved = ''; ok('…and a record that cannot be written is said, never thrown', await L.onFreshConnection(stub(true), async () => {}, (s) => { unsaved = s; }) === false && /could not be saved/.test(unsaved), unsaved);
ok('the run does record after a timeout', /if \(!DRY && aborted\) await onFreshConnection\(/.test(fs.readFileSync(path.join(ROOT, 'tools', 'lake-load.mjs'), 'utf8')));
ok('the run records what it loaded before it starts the refresh', at('await record(false, due)') > 0 && at('await record(false, due)') < at('await afterLoad({ client'));

console.log('\nL7 · the memory is a shortcut, never a dependency');
const broken = { query: async () => { throw new Error('permission denied for table rules'); } }; const said = [];
st = await L.readState(broken, '2026-12-01', (x) => said.push(x));
ok('state that cannot be read = load everything, and say so', JSON.stringify(st.sources) === '{}' && /permission denied/.test(said.join()), said.join());
ok('state that cannot be written is a warning', await L.saveState(broken, { day: 'x', sources: {} }, (x) => said.push(x)).then(() => said.length === 2, () => false));
await db.exec(`update rules set value='"rubbish"' where key='kv:lake-load-state'`);
ok('state that makes no sense = load everything', JSON.stringify((await L.readState(client, '2026-12-01')).sources) === '{}');

await db.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
