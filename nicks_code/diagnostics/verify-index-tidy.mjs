#!/usr/bin/env node
/* verify-index-tidy.mjs — migration-079 drops two redundant indexes; answers are the same and the reads still use an index (spec 091).
 *
 *   node nicks_code/diagnostics/verify-index-tidy.mjs
 *
 * PGlite (in-process PostgreSQL, no network), fictional rows. The indexes are created from the text of the migrations that made
 * them in production (027, 035); migration-079 and its rollback run verbatim.
 *   I1  only the two named indexes go, on the parents and on every partition; rows and answers are identical
 *   I2  five real query shapes still read by index on a small copy (production speed is checked after the change, not here)
 *   I3  a partition made later does not get the dropped index back, and does get the others
 *   I4  the self-check: with no other index on the day column, nothing is dropped
 *   I5  twice is harmless; the rollback restores the exact definitions
 *   I6  nothing in the repo filters on the dropped columns; migrations 056 and 057 (live since 9 Oct) are in the repo
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const MIGRATION = read('supabase/migration-079-index-tidy.sql'), ROLLBACK = read('specs/091-index-tidy/rollback.sql');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };

const indexSql = (file, table) => read(file).split('\n').filter((l) => new RegExp('^create index (if not exists )?\\w+\\s+on ' + table + ' ').test(l));
const VICI = indexSql('supabase/migration-027-lake-partitions.sql', 'vici_calls');
const OPEN = [...indexSql('supabase/migration-027-lake-partitions.sql', 'sf_open_cases'), ...indexSql('supabase/migration-035-lead-book.sql', 'sf_open_cases')];

async function lake(perDay = 600) {
  const db = new PGlite();
  await db.exec(`
    create table vici_calls (call_date timestamptz, call_day date, agent_login text, lead_id text, status text, user_group text, length_in_sec int, employee_code text,
      primary key (call_date, agent_login, lead_id, status)) partition by range (call_date);
    create table vici_calls_p20261101 partition of vici_calls for values from ('2026-11-01') to ('2026-12-01');
    create table vici_calls_p20261201 partition of vici_calls for values from ('2026-12-01') to ('2027-01-01');
    create table sf_open_cases (snapshot_date date, case_number text, employee_code text, owner_kind text, status text, loaded_at timestamptz,
      primary key (snapshot_date, case_number)) partition by range (snapshot_date);
    create table sf_open_cases_p20261101 partition of sf_open_cases for values from ('2026-11-01') to ('2026-12-01');
    create table sf_open_cases_p20261201 partition of sf_open_cases for values from ('2026-12-01') to ('2027-01-01');
    ${[...VICI, ...OPEN].join('\n')}
    insert into vici_calls select d + (n || ' seconds')::interval + interval '8 hours', d::date, 'CB' || 9100 + n % 40, 'L' || n, 'SALE', 'G' || n % 5, n % 300, 'CB' || 9100 + n % 40
      from generate_series('2026-11-02'::timestamptz, '2026-12-28', '1 day') d, generate_series(1, ${perDay}) n;
    insert into sf_open_cases select d::date, 'C' || n, case when n % 10 = 0 then 'CB' || 9100 + n % 40 end, case when n % 10 = 0 then 'agent' else 'queue' end, 'New', d
      from generate_series('2026-11-02'::timestamptz, '2026-12-28', '1 day') d, generate_series(1, ${perDay}) n;
    analyze;`);
  return db;
}
const migrate = async (db, sql) => { try { await db.exec('begin'); await db.exec(sql); await db.exec('commit'); return null; } catch (e) { await db.exec('rollback'); return e.message; } };
const indexes = async (db) => (await db.query(`select indexname n, indexdef d from pg_indexes where schemaname = 'public' order by 1`)).rows;
const onDropped = (r) => /\((call_day, user_group|snapshot_date, status)\)/.test(r.d);

/* the shapes production runs: tools/lake-load.mjs, lm_open_book_refresh, tools/open-cases-trim.mjs, vt_dialled_leads */
const QUERIES = {
  'loader: calls and seconds per day': `select call_day::text d, count(*)::int n, sum(length_in_sec)::bigint s from vici_calls where call_day = any('{2026-12-14,2026-12-15}'::date[]) group by 1 order by 1`,
  'VT: leads dialled in a few days': `select distinct employee_code, agent_login, lead_id from vici_calls where call_day between '2026-12-14' and '2026-12-15' order by 1, 2, 3`,
  'lead book: newest snapshot': `select max(snapshot_date)::text from sf_open_cases`,
  'lead book: last load of a day': `select max(loaded_at) from sf_open_cases where snapshot_date = '2026-12-28'`,
  'trim: one day of queue rows': `select case_number from sf_open_cases where snapshot_date = '2026-12-14' and owner_kind = 'queue' order by 1`,
};
const answers = async (db) => { const out = {}; for (const [k, q] of Object.entries(QUERIES)) out[k] = JSON.stringify((await db.query(q)).rows); return out; };

console.log('\nI1 what goes, and what stays');
ok(VICI.length === 3 && OPEN.length === 3, 'the index definitions come from migrations 027 and 035', VICI.length + ' + ' + OPEN.length);
const db = await lake();
const before = await indexes(db), said = await answers(db);
ok(before.filter(onDropped).length === 6, 'before: the two indexes exist on both parents and all four partitions', before.filter(onDropped).length);
const err = await migrate(db, MIGRATION);
ok(err === null, 'migration-079 applies in one transaction', err);
const after = await indexes(db);
ok(JSON.stringify(after) === JSON.stringify(before.filter((r) => !onDropped(r))), 'exactly those six are gone; every other index is untouched');
const now = await answers(db);
for (const k of Object.keys(QUERIES)) ok(now[k] === said[k] && now[k].length > 4, 'same answer — ' + k);

console.log('\nI2 still read by index');
for (const [k, q] of Object.entries(QUERIES)) {
  const plan = (await db.query('explain ' + q)).rows.map((r) => r['QUERY PLAN']).join('\n');
  ok(/Index/.test(plan) && !/Seq Scan/.test(plan), k, plan.slice(0, 300));
}

console.log('\nI3 partitions made later');
await db.exec(`create table vici_calls_p20270101 partition of vici_calls for values from ('2027-01-01') to ('2027-02-01');
  create table sf_open_cases_p20270101 partition of sf_open_cases for values from ('2027-01-01') to ('2027-02-01');`);
const later = (await indexes(db)).filter((r) => /p20270101/.test(r.n));
ok(later.length === 6 && !later.some(onDropped), 'January gets the other indexes and not the dropped ones', later.map((r) => r.n).join(', '));

console.log('\nI4 the self-check');
for (const [what, sql] of [
  ['vici_calls', 'drop index vici_day_idx'],
  ['sf_open_cases', 'drop index sfopen_owner_idx; drop index sfopen_snap_loaded_idx; alter table sf_open_cases drop constraint sf_open_cases_pkey'],
]) {
  const d = await lake(5); await d.exec(sql);
  const e = await migrate(d, MIGRATION);
  ok(/nothing was changed/.test(e || '') && e.includes(what), 'refuses when ' + what + ' has no other index on its day', e);
  const names = (await indexes(d)).map((r) => r.n);
  ok(names.includes('vici_group_idx') && names.includes('sfopen_status_idx'), 'and both indexes are still there');
}

console.log('\nI5 again, and back');
ok((await migrate(db, MIGRATION)) === null && JSON.stringify((await indexes(db)).filter((r) => !/p20270101/.test(r.n))) === JSON.stringify(after), 'a second run changes nothing');
const back = await migrate(db, ROLLBACK);
const defs = (rows) => rows.filter((r) => /^(vici_group_idx|sfopen_status_idx)$/.test(r.n)).map((r) => r.d).join('\n');
ok(back === null && defs(await indexes(db)) === defs(before), 'the rollback restores the exact definitions', back);
ok((await indexes(db)).filter(onDropped).length === 8, 'on every partition, January included');

console.log('\nI6 the repo');
const files = (dir, ext) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => ext.test(f) && !/^(verify|test)-/.test(f)).map((f) => dir + '/' + f);
const code = [...files('worker/src', /\.mjs$/), ...files('tools', /\.m?js$/)];
const uses = code.filter((f) => /user_group=(eq|in|like|ilike|neq)\.|where[^`;]*\buser_group\s*(=|in\b|like\b)|sf_open_cases\?[^`'"]*\bstatus=|from sf_open_cases[^`;]*\bwhere[^`;]*[^_.]\bstatus\s*(=|in\b)/i.test(read(f)));
ok(code.length > 60 && uses.length === 0, 'no Worker or tool filters on the dropped columns (' + code.length + ' files)', uses.join(', '));
ok(/create or replace function lake_pre_request\(\)/.test(read('supabase/migration-057-engine-views.sql')) && /function rake_finish_vici/.test(read('supabase/migration-056-intake-contracts.sql')), 'migrations 056 and 057 are in the repo');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
