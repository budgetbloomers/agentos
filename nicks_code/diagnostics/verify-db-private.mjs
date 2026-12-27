#!/usr/bin/env node
/* verify-db-private.mjs — migration-078 closes the database to the public key, and only to the public key (spec 090).
 *
 *   node nicks_code/diagnostics/verify-db-private.mjs
 *
 * PGlite (in-process PostgreSQL, no network) set up the way Supabase sets up a project: the three API roles and its default
 * grants. supabase/migration-078-private-by-default.sql, the rollback and tools/audit-db-grants.mjs run verbatim. Fictional rows.
 *   P1  the hole is real before it: anon reads past RLS through a view, and changes an account's role through one
 *   P2  after it: every table, view, materialized view, partition, sequence and function refuses anon and authenticated
 *   P3  service_role (the Worker) reads, writes, inserts through a sequence and runs functions exactly as before
 *   P4  objects made LATER (table, view, partition, function) start private, and service_role can use them
 *   P5  the self-check aborts the whole migration when something stays open, leaving nothing half-done
 *   P6  running it twice is harmless; the rollback puts back the old grants
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const { auditGrants, isClosed } = await import(pathToFileURL(path.join(ROOT, 'tools', 'audit-db-grants.mjs')).href);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const MIGRATION = read('supabase/migration-078-private-by-default.sql'), ROLLBACK = read('specs/090-private-by-default/rollback.sql');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };

/* a Supabase-shaped database: names from production, fictional rows */
async function project() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema extensions;
    grant usage on schema public, extensions to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant execute on functions to service_role;
    create table app_users (id bigserial primary key, username text, role text, must_change_password boolean);
    alter table app_users enable row level security;
    insert into app_users (username, role, must_change_password) values ('test.one', 'agent', true), ('test.two', 'agent', true);
    create view accounts_on_default_password as select username, role, must_change_password from app_users where must_change_password;
    create table vici_calls (day date, cb text) partition by range (day); alter table vici_calls enable row level security;
    create table vici_calls_p20261201 partition of vici_calls for values from ('2026-12-01') to ('2027-01-01');
    create materialized view agent_day as select username from app_users;
    create function norm_cb(t text) returns text language sql as $$ select upper(t) $$;
    revoke execute on function norm_cb(text) from public;`);
  return db;
}
const as = async (db, role, sql) => { await db.exec('begin; set local role ' + role); try { const r = await db.query(sql); return { rows: r.rows, n: r.affectedRows }; } catch (e) { return { denied: e.code === '42501', error: e.message }; } finally { await db.exec('rollback'); } };
const migrate = async (db, sql) => { try { await db.exec('begin'); await db.exec(sql); await db.exec('commit'); return null; } catch (e) { await db.exec('rollback'); return e.message; } };
const audit = async (db) => { await db.exec('begin'); try { return await auditGrants((q) => db.query(q)); } finally { await db.exec('rollback'); } };

console.log('\nP1 before the migration');
const db = await project();
ok((await as(db, 'anon', 'select * from app_users')).rows.length === 0, 'RLS keeps anon out of the accounts table itself');
ok((await as(db, 'anon', 'select * from accounts_on_default_password')).rows.length === 2, 'but the view hands anon both accounts');
ok((await as(db, 'anon', `update accounts_on_default_password set role = 'admin' where username = 'test.one'`)).n === 1, 'and lets anon change an account\'s role');
const before = await audit(db);
ok(!isClosed(before) && before.readable.includes('anon:accounts_on_default_password'), 'the audit tool reports it open');

console.log('\nP2 after the migration');
const err = await migrate(db, MIGRATION);
ok(err === null, 'migration-078 applies in one transaction', err);
for (const who of ['anon', 'authenticated']) {
  for (const o of ['app_users', 'accounts_on_default_password', 'vici_calls', 'vici_calls_p20261201', 'agent_day']) ok((await as(db, who, 'select * from ' + o)).denied === true, who + ' is refused on ' + o);
  ok((await as(db, who, `update accounts_on_default_password set role = 'admin'`)).denied === true, who + ' cannot change an account');
  ok((await as(db, who, `select nextval('app_users_id_seq')`)).denied === true, who + ' cannot use a sequence');
  ok((await as(db, who, `select norm_cb('cb1')`)).denied === true, who + ' cannot run a function');
}
const after = await audit(db);
ok(isClosed(after), 'the audit tool reports it closed', JSON.stringify(after));

console.log('\nP3 the Worker role is untouched');
ok((await as(db, 'service_role', 'select * from accounts_on_default_password')).rows?.length === 2, 'service_role reads the view');
ok((await as(db, 'service_role', `insert into app_users (username, role) values ('test.three', 'agent')`)).n === 1, 'service_role inserts through the sequence');
ok((await as(db, 'service_role', `update app_users set role = 'x' where username = 'test.one'`)).n === 1, 'service_role updates a table');
ok((await as(db, 'service_role', `select norm_cb('cb1') as v`)).rows?.[0]?.v === 'CB1', 'service_role runs a function');

console.log('\nP4 what is created later');
await db.exec(`create table later_t (id bigserial primary key, v text); create view later_v as select * from app_users;
  create table vici_calls_p20270101 partition of vici_calls for values from ('2027-01-01') to ('2027-02-01');
  create function later_f() returns int language sql as $$ select 1 $$; create function extensions.later_x() returns int language sql as $$ select 2 $$;`);
for (const o of ['select * from later_t', 'select * from later_v', 'select * from vici_calls_p20270101', 'select later_f()']) {
  ok((await as(db, 'anon', o)).denied === true, 'anon is refused: ' + o);
  ok(!(await as(db, 'service_role', o)).error, 'service_role may: ' + o);
}
ok(!(await as(db, 'service_role', 'select extensions.later_x()')).error, 'service_role can use a future extension function');
ok(isClosed(await audit(db)), 'still closed with the new objects in place');

console.log('\nP5 the self-check');
const db2 = await project();
await db2.exec('create role reports; grant reports to anon; grant select on agent_day to reports');   // access by role membership survives a plain revoke
const err2 = await migrate(db2, MIGRATION);
ok(/still open to the public roles: agent_day/.test(err2 || ''), 'an access path the revoke cannot reach aborts the migration, by name', err2);
ok((await as(db2, 'anon', 'select * from accounts_on_default_password')).rows?.length === 2, 'and nothing was left half-applied');

const db3 = await project();
await db3.exec('alter default privileges for role postgres grant select on tables to anon');   // a GLOBAL default: the per-schema revoke cannot reach it
ok(/new objects would still open to: anon:r/.test((await migrate(db3, MIGRATION)) || ''), 'a global default naming a public role aborts it too');
ok((await audit(db3)).defaults.includes('anon:r'), 'and the audit tool sees that default');

const db4 = await project(); await migrate(db4, MIGRATION);
const opens = async (sql) => { await db4.exec(sql); return audit(db4); };
ok((await opens('grant update (role) on accounts_on_default_password to anon')).open.includes('anon:accounts_on_default_password'), 'the audit tool sees a grant on one column');
await db4.exec('revoke all on accounts_on_default_password from anon');
ok(isClosed(await audit(db4)), 'and is closed again once it is revoked');
ok((await opens('alter default privileges for role postgres in schema public grant select on tables to public')).defaults.includes('public:r'), 'it sees a default open to everyone');
ok((await migrate(db4, MIGRATION)) === null && isClosed(await audit(db4)), 'which the migration removes');
ok((await opens('revoke execute on function norm_cb(text) from service_role')).serviceRoleMissing.includes('norm_cb'), 'it sees the Worker role losing a function');
const db5 = await project();
await db5.exec('revoke select on agent_day from service_role; grant select on agent_day to public');   // the Worker's only access is through PUBLIC
ok(/service_role would lose 1 grant/.test((await migrate(db5, MIGRATION)) || ''), 'the migration aborts when the Worker role would lose access it had through PUBLIC');

console.log('\nP6 twice, and undone');
ok((await migrate(db, MIGRATION)) === null, 'a second run is harmless');
ok((await migrate(db, ROLLBACK)) === null, 'the rollback applies');
const undone = await audit(db);
ok(undone.readable.includes('anon:accounts_on_default_password') && undone.defaults.length > 0 && undone.newFunctionsPublic, 'and puts the old grants and defaults back');
ok((await migrate(db, MIGRATION)) === null && isClosed({ ...(await audit(db)) }), 'and the migration closes it again');

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
