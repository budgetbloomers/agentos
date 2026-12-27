#!/usr/bin/env node
/* audit-db-grants.mjs — can the public key touch anything in the database? (spec 090)
 *
 *   node tools/audit-db-grants.mjs [--env=<path to supabase.env>]
 *
 * READ-ONLY: one read-only transaction, always rolled back. It reads the catalog, then really tries each table and view AS
 * the anon and authenticated roles (`limit 0`: Postgres checks the permission, no row is returned). Prints names and
 * counts, never data. Covers schema public. Exit 0 = closed, 1 = something is open, or service_role
 * cannot read a table, use a sequence or run a function (writes are not judged: some tables are read-only by design), 2 = could not check.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envArg = process.argv.find((a) => a.startsWith('--env='));
const ROLES = ['anon', 'authenticated'];

export async function auditGrants(query) {
  const rels = (await query(`select c.oid::int as oid, c.relname, c.relkind::text as kind from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f') order by 2`)).rows;
  const open = [];
  for (const who of ROLES) {
    const t = await query(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f')
      and (has_table_privilege('${who}', c.oid, 'select, insert, update, delete, truncate, references, trigger')
        or has_any_column_privilege('${who}', c.oid, 'select, insert, update, references'))`);
    const s = await query(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace 
      and case when c.relkind = 'S' then has_sequence_privilege('${who}', c.oid, 'usage, select, update') end`);
    const f = await query(`select p.proname as relname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('${who}', p.oid, 'execute')`);
    for (const x of [...t.rows, ...s.rows, ...f.rows]) open.push(who + ':' + x.relname);
  }
  /* One round trip: 100-odd relations x 2 roles as separate statements took minutes against production. Each read runs in its
     own sub-transaction, so the role switch is undone whether it is refused or not. Any error but 42501 is raised, not hidden. */
  await query(`do $probe$
    declare who text; rel text; hit text := '';
    begin
      foreach who in array array['${ROLES.join("','")}'] loop
        for rel in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f') order by 1 loop
          begin
            execute format('set local role %I', who);
            execute format('select 1 from public.%I limit 0', rel);
            execute 'reset role';
            hit := hit || who || ':' || rel || ',';
          exception when insufficient_privilege then null;   -- refused: the answer we want (the sub-transaction restores the role)
          end;
        end loop;
      end loop;
      perform set_config('cbx.readable', hit, true);
    end $probe$`);
  const readable = (await query(`select current_setting('cbx.readable') as hit`)).rows[0].hit.split(',').filter(Boolean);
  const defaults = (await query(`select distinct d.defaclobjtype::text as typ, case a.grantee when 0 then 'public' else a.grantee::regrole::text end as who, d.defaclrole::regrole::text as by_role from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
    where d.defaclnamespace in (0, 'public'::regnamespace) and (a.grantee in ('anon'::regrole, 'authenticated'::regrole) or (a.grantee = 0 and d.defaclnamespace <> 0))`)).rows;
  const publicFn = (await query(`select not exists (select 1 from pg_default_acl d where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
    and not exists (select 1 from aclexplode(d.defaclacl) a where a.grantee = 0)) as open`)).rows[0].open;
  const service = (await query(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m')
      and not has_table_privilege('service_role', c.oid, 'select')
    union all select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and case when c.relkind = 'S' then not has_sequence_privilege('service_role', c.oid, 'usage') end
    union all select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and not has_function_privilege('service_role', p.oid, 'execute')`)).rows.map((r) => r.relname);
  return { relations: rels.length, open, readable, defaults: defaults.filter((d) => d.by_role === 'postgres').map((d) => d.who + ':' + d.typ), platformDefaults: defaults.filter((d) => d.by_role !== 'postgres').length, newFunctionsPublic: publicFn, serviceRoleMissing: service };
}
export const isClosed = (r) => !r.open.length && !r.readable.length && !r.defaults.length && !r.newFunctionsPublic && !r.serviceRoleMissing.length;

async function main() {
  const file = envArg ? path.resolve(envArg.slice(6)) : path.join(ROOT, 'supabase.env');
  const url = (/^SUPABASE_DB_URL=(.*)$/m.exec(fs.readFileSync(file, 'utf8')) || [])[1];
  if (!url) throw new Error('SUPABASE_DB_URL is not in the env file');
  const pg = createRequire(path.join(ROOT, 'nicks_code', 'diagnostics', 'node_modules', 'x.js'))('pg');
  const c = new pg.Client({ connectionString: url.trim(), ssl: { rejectUnauthorized: false }, statement_timeout: 30000 });
  await c.connect();
  try {
    await c.query('begin transaction read only');
    const r = await auditGrants((q) => c.query(q));
    const line = (label, a) => console.log((a.length ? 'OPEN  ' : 'ok    ') + label + ': ' + a.length + (a.length ? ' — ' + a.slice(0, 12).join(', ') + (a.length > 12 ? ', …' : '') : ''));
    console.log(r.relations + ' tables and views checked as ' + ROLES.join(' and '));
    line('privileges held', r.open); line('actually readable', r.readable); line('defaults for new objects', r.defaults);
    line('new functions open to everyone', r.newFunctionsPublic ? ['yes'] : []); line('objects the Worker role cannot use', r.serviceRoleMissing);
    if (r.platformDefaults) console.log('note  Supabase\'s own admin role keeps ' + r.platformDefaults + ' open defaults we cannot change: an object IT creates here would show above');
    console.log(isClosed(r) ? 'CLOSED' : 'NOT CLOSED');
    return isClosed(r) ? 0 : 1;
  } finally { await c.query('rollback').catch((e) => console.error('rollback: ' + e.message)); await c.end(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error('could not check: ' + e.message); process.exitCode = 2; });
}
