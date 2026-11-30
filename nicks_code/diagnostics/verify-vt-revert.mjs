#!/usr/bin/env node
/* verify-vt-revert.mjs — removing one committed VT upload leaves the book exactly as if it had never been loaded (task C2).
 *
 *   node nicks_code/diagnostics/verify-vt-revert.mjs
 *
 * PGlite (in-process PostgreSQL, no network) with migrations 071, 072, 073 and 075 run verbatim, the real engine and the
 * real station merge. Two days of files go in the station's way (begin → stage → commit, receipts read before each merge);
 * the book is snapshotted; then a WRONG BI file — new cases AND changes to existing ones — is committed. The revert tool's
 * replay (the earlier files through the same merge) and plan feed vt_upload_revert, and the book must equal the snapshot:
 *   R1  fidelity: the replay equals the live book on every case the wrong file did not touch
 *   R2  the plan: the cases only the wrong file carried are deleted, the ones it changed are restored
 *   R3  applied: every case row and every event equals the snapshot; the receipt is 'reverted'; the revision moved on
 *   R4  refusals: a stale revision, an upload that is not the newest, a case set that does not match, a deleted case with
 *       another upload's history — each refused, nothing written
 *   R5  locked: anon / authenticated may not EXECUTE vt_upload_revert
 */
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { splitSql, strip } from './usage-028-harness.mjs';
import { biFile, smFile, ROSTER, xlsxBytes } from './vt-fixtures.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(import.meta.url);
const E = require(path.join(ROOT, 'nicks_code', 'vt-engine.js')), ST = require(path.join(ROOT, 'nicks_code', 'vt-pages.js'));
const { replay, planRevert, rowKey } = await import(pathToFileURL(path.join(ROOT, 'tools', 'vt-revert-upload.mjs')).href);
const SQLF = (f) => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };
const eq = (m, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), m, 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
const head = (t) => console.log('\n' + t);

const { PGlite } = await import(pathToFileURL(path.join(HERE, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js')).href);
const db = new PGlite();
await db.exec(`do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
  do $$ begin create role anon; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;`);
const pick = (file, re) => splitSql(SQLF(file)).filter((x) => re.test(strip(x)));
for (const st of [...pick('migration-020-publish-agent-list.sql', /^create table if not exists agent_list_raw|^create index if not exists agent_list_raw_asof_idx/i),
  ...pick('migration-018-team-leader-accounts.sql', /^create table if not exists team_leader_cbs/i),
  ...pick('migration-014-agent-list-sync.sql', /^create or replace function norm_cb/i)]) await db.exec(st);
await db.exec(`revoke execute on function norm_cb(text) from public; grant execute on function norm_cb(text) to service_role;`);
for (const f of ['migration-071-vt-facts.sql', 'migration-072-vt-roster-read.sql', 'migration-073-vt-schedulers.sql', 'migration-075-vt-upload-revert.sql', 'migration-076-vt-revert-delete-guard.sql']) {
  let bad = 0; for (const st of splitSql(SQLF(f))) { try { await db.exec(st); } catch (e) { bad++; ok(false, f + ' statement applies: ' + strip(st).slice(0, 70), e.message); } }
  ok(bad === 0, f + ' applies statement by statement');
}
const one = async (q, p = []) => (await db.query(q, p)).rows[0];
const all = async (q, p = []) => (await db.query(q, p)).rows;
const err = async (fn) => { try { await fn(); return null; } catch (e) { return String(e.message || e); } };
const NEEDS_USER = { vt_upload_stage: 4, vt_upload_commit: 8, vt_upload_abandon: 1 };
const rpc = async (fn, args) => (args = NEEDS_USER[fn] === args.length ? [...args, 'tester'] : args, await one(`select ${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) v`, args)).v;
await db.exec(`set vt.today = '2026-11-30'`);
await db.exec('set role service_role');
const SHA = (n) => String(n).padStart(2, '0').repeat(32);
const book = async () => E.bookFromRpc(await rpc('vt_book', [null, null]));
const receipts = () => all(`select id, sha256, kind, file_name, extract_on::text, cycle_key, state, quiet_day_ack from vt_uploads where state = 'committed' order by id`);
/* the station's order: book, then the receipts, then the merge (derived cancellation reads them) */
async function upload(sha, kind, aoa, on, name) {
  const parsed = kind === 'bi_fitted' ? E.parseBi(aoa) : E.parseSm(aoa);
  const bk = await book(), rc = await receipts();
  const plan = ST.planCommit(bk, parsed, { extractOn: on, roster: ROSTER, receipts: rc });
  const b = await rpc('vt_upload_begin', [sha, kind, name, on, E.periods.cycleOf(on).key, 'tester']);
  for (const [k, rows] of [['case', plan.cases], ['event', plan.events]]) for (const bt of ST.batches(rows, 50)) await rpc('vt_upload_stage', [b.id, k, bt.from, JSON.stringify(bt.rows)]);
  const c = plan.commit;
  await rpc('vt_upload_commit', [b.id, c.p_base_rev, JSON.stringify(c.p_counts), JSON.stringify(c.p_unmatched), JSON.stringify(c.p_warnings), c.p_quiet_ack, c.p_cases, c.p_events]);
  return b.id;
}
const caseRows = () => all('select * from vt_cases order by case_number');
const eventRows = () => all('select case_number::text, on_date::text, from_status, to_status, appt_on::text, upload_id::text, reason from vt_case_events order by case_number, on_date, to_status');
const snapCases = (rows) => rows.map((r) => ({ ...rowKey(r), last_upload: String(r.last_upload) }));

/* day 1 + day 2, the legitimate files */
const BI1 = biFile([{ cn: 91000001 }, { cn: 91000002, unit: 'BEAME', charge: 150.5 }, { cn: 91000003, inst: '2026-11-09' }]);
const SM1 = smFile([{ cn: 91000004, outcome: 'Scheduled Fitment' }, { cn: 91000005, outcome: 'Missed Fitment', appt: '2026-11-08' }, { cn: 91000006 }]);
const SM2 = smFile([{ cn: 91000004, outcome: 'Missed Fitment', appt: '2026-11-09' }, { cn: 91000006 }, { cn: 91000007 }]);
const files = [['bi_fitted', BI1, '2026-11-09', 'BI Active Fitted 091126.xlsx'], ['sched_missed', SM1, '2026-11-09', 'Scheduled & Missed 091126.xlsx'], ['sched_missed', SM2, '2026-11-10', 'Scheduled & Missed 101126.xlsx']];
const ids = []; for (let i = 0; i < files.length; i++) ids.push(await upload(SHA(i + 1), files[i][0], files[i][1], files[i][2], files[i][3]));
const before = { cases: snapCases(await caseRows()), events: await eventRows(), rev: (await one('select rev from vt_book_rev')).rev };
/* the WRONG file: new cases (91000100, 91000101) and an existing scheduled case (91000006) marked fitted */
const WRONG = biFile([{ cn: 91000100 }, { cn: 91000101 }, { cn: 91000006, inst: '2026-11-11' }]);
const wrongId = await upload(SHA(9), 'bi_fitted', WRONG, '2026-11-11', 'BI Active 111126.xlsx');
eq('the wrong file did land: two new cases and 91000006 now fitted', [(await caseRows()).length - before.cases.length, (await one(`select status from vt_cases where case_number = 91000006`)).status], [2, 'fitted']);

head('R1/R2 · the tool\'s replay and plan');
const earlier = (await receipts()).filter((u) => u.id < wrongId).map((u, i) => ({ receipt: u, buf: new Uint8Array(xlsxBytes(files[i][1])) }));
const { book: rb, lastBy } = await replay(earlier, async () => ROSTER);
const plan = planRevert({ liveRows: await caseRows(), liveEvents: await all('select case_number, upload_id from vt_case_events'), targetId: wrongId, replayBook: rb, lastBy });
ok(plan.faithful, 'R1 · the replay of the earlier files equals the live book on every case the wrong file did not touch', JSON.stringify(plan.mismatches.slice(0, 3)));
eq('R2 · delete the two cases only the wrong file carried; restore the one it changed', [plan.delete.sort(), plan.restore.map((r) => r.case_number)], [['91000100', '91000101'], ['91000006']]);
eq('R2 · …restored to its row before the wrong file (scheduled)', plan.restore[0].status, 'scheduled');

head('R4 · refusals (each writes nothing)');
const rev = (await one('select rev from vt_book_rev')).rev;
const call = (id, r, del, res) => err(() => rpc('vt_upload_revert', [id, r, del, JSON.stringify(res), 'tester']));
ok(/version_conflict/.test(await call(wrongId, rev - 1, plan.delete, plan.restore) || ''), 'a stale revision is refused');
ok(/revert_not_newest/.test(await call(ids[2], rev, [], []) || ''), 'an upload that is not the newest is refused');
ok(/revert_set_mismatch/.test(await call(wrongId, rev, plan.delete.slice(1), plan.restore) || ''), 'a case set that leaves a touched case behind is refused');
ok(/revert_delete_has_history/.test(await call(wrongId, rev, [...plan.delete, '91000006'], []) || ''), 'deleting a case that has another upload\'s history is refused');
/* review 30 Nov (migration-076): a case an EARLIER upload created and the wrong file only touched must never be deleted,
   even if it carries no other upload's event — here its history is removed inside a rolled-back transaction */
{ await db.exec('begin');
  await db.query('delete from vt_case_events where case_number = 91000006 and upload_id <> $1', [wrongId]);
  const e2 = await call(wrongId, rev, [...plan.delete, '91000006'], []);
  await db.exec('rollback');
  ok(/revert_delete_predates/.test(e2 || ''), 'deleting a case first seen before the wrong file (no other history left) is refused — it predates the upload', e2); }
eq('…and nothing was written', [(await one('select rev from vt_book_rev')).rev, (await caseRows()).length, (await one(`select state from vt_uploads where id = $1`, [wrongId])).state], [rev, before.cases.length + 2, 'committed']);

head('R3 · applied: the book is exactly as if the wrong file had never been loaded');
const res = await rpc('vt_upload_revert', [wrongId, rev, plan.delete, JSON.stringify(plan.restore), 'tester']);
eq('the answer counts what changed', [res.deleted, res.restored, res.rev], [2, 1, rev + 1]);
const afterCases = snapCases(await caseRows());
ok(JSON.stringify(afterCases) === JSON.stringify(before.cases), 'every case row equals the snapshot (every column, last_upload included)',
  JSON.stringify(afterCases.filter((r, i) => JSON.stringify(r) !== JSON.stringify(before.cases[i])).slice(0, 2)));
eq('every event equals the snapshot (the wrong file\'s are gone)', await eventRows(), before.events);
const rcp = await one(`select state, warnings from vt_uploads where id = $1`, [wrongId]);
ok(rcp.state === 'reverted' && /Reverted on .* SAST by tester: 2 cases removed, 1 restored/.test(JSON.stringify(rcp.warnings)), 'the receipt is marked reverted, with a dated note', JSON.stringify(rcp));
ok(!(await receipts()).some((u) => u.id === wrongId), '…and no longer counts as a committed upload (the thin-pull guard and the receipts list skip it)');

head('R5 · locked to the Worker');
await db.exec('reset role');
for (const r of ['anon', 'authenticated']) ok(!(await one(`select has_function_privilege('${r}', 'vt_upload_revert(bigint,bigint,bigint[],jsonb,text)', 'execute') e`)).e, r + ' may not EXECUTE vt_upload_revert');
ok((await one(`select has_function_privilege('service_role', 'vt_upload_revert(bigint,bigint,bigint[],jsonb,text)', 'execute') e`)).e, 'service_role may');

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
