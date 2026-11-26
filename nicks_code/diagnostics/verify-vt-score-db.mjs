#!/usr/bin/env node
/* verify-vt-score-db.mjs — migration-074 (Spec Kit 074): the VT score's two database inputs.
 *
 *   node nicks_code/diagnostics/verify-vt-score-db.mjs
 *
 * The migration runs VERBATIM in PGlite (in-process PostgreSQL, no network — nothing here can reach Supabase), on top of
 * the real vici_calls table (migration-010) and norm_cb (migration-014).
 *   S1  vt_dialled_leads counts UNIQUE leads per agent (a lead dialled twice is one), joins employee_code else the login,
 *       ignores blank lead ids and days outside the window, refuses an inverted or > 62-day window (null)
 *   S2  vt_targets_put is compare-and-set: a first write needs rev 0, each write bumps rev, a stale rev is refused WITH the
 *       live row and changes nothing; every accepted write is logged with before/after; bad cycle keys are refused
 *   S3  RLS on, no policies; anon/authenticated hold no table privilege and may EXECUTE none of the three functions
 */
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url';
import { splitSql, strip } from './usage-028-harness.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const ROOT = path.resolve(HERE, '..', '..');
const SQLF = (f) => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };
const eq = (m, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), m, 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const db = new PGlite();
await db.exec(`do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
  do $$ begin create role anon; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;`);
const pick = (file, re) => splitSql(SQLF(file)).filter((x) => re.test(strip(x)));
for (const st of [...pick('migration-010-source-tables.sql', /^create table if not exists vici_calls/i),
  ...pick('migration-014-agent-list-sync.sql', /^create or replace function norm_cb/i)]) await db.exec(st);
let bad = 0;
for (const st of splitSql(SQLF('migration-074-vt-score-inputs.sql'))) { try { await db.exec(st); } catch (e) { bad++; ok(false, 'statement applies: ' + strip(st).slice(0, 80), e.message); } }
ok(bad === 0, 'migration-074 applies statement by statement');
const one = async (q, p = []) => (await db.query(q, p)).rows[0];
const err = async (q, p = []) => { try { await db.query(q, p); return null; } catch (e) { return String(e.message || e); } };

console.log('\nS1 · unique dialled leads');
await db.exec(`insert into vici_calls (call_date, call_day, agent_login, lead_id, status, employee_code) values
  ('2026-11-26 08:00+02','2026-11-26','0123','L1','A','CB123'),
  ('2026-11-26 09:00+02','2026-11-26','0123','L1','B','CB123'),
  ('2026-11-27 09:00+02','2026-11-27','0123','L2','A','CB123'),
  ('2026-11-27 10:00+02','2026-11-27','0123','','A','CB123'),
  ('2026-11-27 10:00+02','2026-11-27','0456','L9','A',null),
  ('2026-11-27 11:00+02','2026-11-27','0456','L9','B',''),
  ('2026-11-20 11:00+02','2026-11-20','0123','L7','A','CB123')`);
const L = (await one(`select vt_dialled_leads('2026-11-26','2026-12-25') v`)).v;
eq('two agents, unique leads, blank ids and earlier days ignored', L.rows, [{ code: 'CB123', leads: 2 }, { code: 'CB456', leads: 1 }]);
eq('the window is echoed', [L.from, L.to], ['2026-11-26', '2026-12-25']);
eq('an inverted window answers null', (await one(`select vt_dialled_leads('2026-12-01','2026-11-01') v`)).v, null);
eq('a window over 62 days answers null', (await one(`select vt_dialled_leads('2026-01-01','2026-12-01') v`)).v, null);

console.log('\nS2 · targets: compare-and-set');
const put = async (c, t, r, u = 'tester') => (await one(`select vt_targets_put($1,$2::jsonb,$3,$4) v`, [c, JSON.stringify(t), r, u])).v;
const a = await put('cycle-2026-12', { convTarget: 0.08 }, 0);
ok(a.ok && a.row.rev === 1, 'a first write with rev 0 lands at rev 1', JSON.stringify(a));
const s = await put('cycle-2026-12', { convTarget: 0.5 }, 0);
ok(!s.ok && s.error === 'stale' && s.row.rev === 1 && s.row.targets.convTarget === 0.08, 'a second "first" write is refused as stale, with the live row', JSON.stringify(s));
const b = await put('cycle-2026-12', { convTarget: 0.09 }, 1);
ok(b.ok && b.row.rev === 2 && b.row.targets.convTarget === 0.09, 'a write against the current rev lands and bumps rev', JSON.stringify(b));
const c = await put('cycle-2026-12', { convTarget: 0.99 }, 1);
ok(!c.ok && c.error === 'stale', 'a write against an older rev is refused', JSON.stringify(c));
eq('…and changed nothing', (await one(`select targets->>'convTarget' v from vt_cycle_targets where cycle_key='cycle-2026-12'`)).v, '0.09');
eq('every accepted write is logged (before → after)', (await db.query(`select rev, before->>'convTarget' b, after->>'convTarget' a from vt_cycle_targets_log order by id`)).rows,
  [{ rev: 1, b: null, a: '0.08' }, { rev: 2, b: '0.08', a: '0.09' }]);
ok(/vt_targets_bad_cycle/.test(await err(`select vt_targets_put('2026-12', '{}'::jsonb, 0, 'x')`) || ''), 'a malformed cycle key is refused');
ok(/vt_targets_bad_body/.test(await err(`select vt_targets_put('cycle-2026-12', '[1]'::jsonb, 2, 'x')`) || ''), 'a non-object body is refused');
ok(/vt_targets_no_user/.test(await err(`select vt_targets_put('cycle-2026-12', '{}'::jsonb, 2, ' ')`) || ''), 'a write with no user is refused');
ok(/pg_advisory_xact_lock\(hashtext\('vt_cycle_targets:' \|\| p_cycle\)\)[\s\S]*select \* into cur/.test(SQLF('migration-074-vt-score-inputs.sql')),
  'two first saves of one cycle are serialised (advisory lock before the read — FOR UPDATE locks nothing while no row exists)');
const g = (await one(`select vt_targets_get() v`)).v;
eq('vt_targets_get lists every cycle', g.rows.map((r) => [r.cycle_key, r.rev]), [['cycle-2026-12', 2]]);

console.log('\nS3 · locked to the Worker');
const rls = (await db.query(`select relname, relrowsecurity from pg_class where relname in ('vt_cycle_targets','vt_cycle_targets_log')`)).rows;
ok(rls.length === 2 && rls.every((r) => r.relrowsecurity), 'row level security is on for both tables', JSON.stringify(rls));
eq('no policy exists', (await one(`select count(*)::int n from pg_policies where tablename like 'vt\\_cycle%'`)).n, 0);
const sigs = ['vt_dialled_leads(date,date)', 'vt_targets_get()', 'vt_targets_put(text,jsonb,integer,text)'];
for (const r of ['anon', 'authenticated']) {
  for (const sig of sigs) ok(!(await one(`select has_function_privilege('${r}', $1::regprocedure, 'execute') e`, [sig])).e, r + ' may not EXECUTE ' + sig);
  ok(!(await one(`select has_table_privilege('${r}', 'vt_cycle_targets', 'select') e`)).e, r + ' cannot read vt_cycle_targets');
}
for (const sig of sigs) ok((await one(`select has_function_privilege('service_role', $1::regprocedure, 'execute') e`, [sig])).e, 'service_role may EXECUTE ' + sig);

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
