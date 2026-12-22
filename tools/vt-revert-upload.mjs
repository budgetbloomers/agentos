#!/usr/bin/env node
/* VT-REVERT-UPLOAD — take ONE committed Vehicle Tracking upload out of the case book, exactly (task C2, 30 Nov 2026).
 *
 * Why: upload #6 "BI Active 281126.xlsx" was the VAS "BI Active" export (byte-for-byte the VAS station's file) loaded on the
 * VT slot; the owner confirmed the VT export is "BI Active Fitted". It created 159 cases dated 28 Nov and marked 166 fitted.
 *
 * How (no guessing): vt_cases holds only each case's CURRENT state, so the state before the upload is REBUILT — every
 * earlier committed upload's own source file (matched to its receipt by sha256) is replayed through the station's own merge
 * (VTStation.planCommit, the Agent List in force from vt_roster_at, the receipts as the station read them). The replay must
 * reproduce the live book EXACTLY for every case the target did not touch — if one differs, the tool refuses: the replay is
 * not the book, and nothing it says can be trusted. Then it reports, per case the target touched: DELETE (the replay never
 * had it) or RESTORE (to the replay's row), and the target's events to remove.
 *
 *   node tools/vt-revert-upload.mjs --upload 6 --files "<file>" "<file>" …          dry run (default): reads only
 *   node tools/vt-revert-upload.mjs --upload 6 --files … --apply --rev <book rev>   applies through vt_upload_revert (migration-075)
 *
 * Refuses unless: the target is the NEWEST committed upload (nothing later built on it), every earlier committed upload has
 * its file, and the fidelity check passes. Reads supabase.env; never prints a customer field (the book holds none).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const E = require(path.join(ROOT, 'nicks_code', 'vt-engine.js'));
const ST = require(path.join(ROOT, 'nicks_code', 'vt-pages.js'));
const XLSX = require(path.join(ROOT, 'nicks_code', 'diagnostics', 'node_modules', 'xlsx'));

/** the comparable form of one case row: the columns the station writes (caseRowToDb), normalised the way the database
 *  returns them (numbers, dates, nulls) — so a replay row and a live row compare by value */
export function rowKey(r) {
  const o = {};
  for (const [k, v] of Object.entries(r)) {
    if (['last_upload', 'rev', 'updated_at'].includes(k)) continue;
    if (v == null || v === '') { o[k] = null; continue; }
    if (k === 'case_number') { o[k] = String(v); continue; }
    if (['charge_ex', 'gwp_rpt'].includes(k)) { o[k] = Math.round(Number(v) * 100) / 100; continue; }
    if (Array.isArray(v)) { o[k] = v.map(String).sort(); continue; }
    /* a DATE read through a Postgres driver arrives as a Date at local midnight (REST sends 'YYYY-MM-DD'): same calendar day */
    if (v instanceof Date) { o[k] = v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0'); continue; }
    o[k] = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : v;
  }
  return o;
}
const same = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));

/** the replay: earlier uploads (receipt + bytes, in commit order) through the station's merge. Pure apart from rosterFor. */
export async function replay(earlier, rosterFor) {
  let book = E.emptyBook();
  const lastBy = {};                         // case number → the upload id that last wrote it in the replay
  for (let i = 0; i < earlier.length; i++) {
    const { receipt, buf } = earlier[i];
    const aoaAll = ST.workbookAoa(buf, XLSX), found = ST.kindOfSheets(aoaAll, null);
    if (!found) throw new Error('upload #' + receipt.id + ': the file is not a Vehicle Tracking file');
    if (receipt.kind === 'bi_inactive') found.kind = 'vtBiInactive';          // same columns as BI Active: the receipt says which (spec 087)
    const parsed = ST.parseFor(found.kind, aoaAll[found.sheet] || []);
    const cyc = E.periods.cycleByKey(receipt.cycle_key);
    const rv = await rosterFor(cyc.to), roster = Array.isArray(rv) ? rv : ST.rosterFromRpc(rv);   // vt_roster_at's answer, or a roster already parsed (the suite)
    /* a Schedulers Data loaded before spec 087 placed no sale; its receipt says so, and the replay must not either */
    const receiptsSoFar = found.kind === 'vtSchedulers' && !(receipt.counts && 'statusApplied' in receipt.counts) ? null : earlier.slice(0, i).map((x) => x.receipt);
    const plan = ST.planCommit(book, parsed, { extractOn: receipt.extract_on, roster, warnings: [], quietAck: !!receipt.quiet_day_ack, receipts: receiptsSoFar });
    for (const r of plan.cases) lastBy[String(r.case_number)] = receipt.id;
    book = plan.merged.book;
  }
  return { book, lastBy };
}

/** the plan: what removing the target changes, and whether the replay can be trusted (fidelity over untouched cases) */
export function planRevert({ liveRows, liveEvents, targetId, targetExtract, targetKind, replayBook, lastBy }) {
  const replayRows = {};
  for (const r of Object.values(replayBook.cases)) replayRows[String(r.caseNumber)] = rowKey(ST.caseRowToDb(r));
  const touched = liveRows.filter((r) => Number(r.last_upload) === Number(targetId));
  const touchedSet = new Set(touched.map((r) => String(r.case_number)));
  const mismatches = [];
  for (const r of liveRows) {
    const cn = String(r.case_number);
    if (touchedSet.has(cn)) continue;
    const want = replayRows[cn];
    if (!want) { mismatches.push({ case: cn, why: 'in the live book, not in the replay' }); continue; }
    const got = rowKey(r);
    if (!same(want, got)) mismatches.push({ case: cn, why: 'differs', fields: Object.keys(want).filter((k) => JSON.stringify(want[k]) !== JSON.stringify(got[k])) });
  }
  for (const cn of Object.keys(replayRows)) if (!liveRows.some((r) => String(r.case_number) === cn)) mismatches.push({ case: cn, why: 'in the replay, not in the live book' });
  const del = [], restore = [];
  /* a sale Schedulers Data ADDED is first seen on its sale day (spec 087): its opening event, from nothing, proves who created it */
  const opened = new Set(targetKind === 'schedulers_data' ? liveEvents.filter((e) => Number(e.upload_id) === Number(targetId) && e.from_status === null).map((e) => String(e.case_number)) : []);
  for (const r of touched) {
    const cn = String(r.case_number);
    /* a case the target CREATED was first seen on its extract day or later (review 30 Nov): one first seen earlier is not
       the target's to delete — the replay missed it, so the plan cannot be trusted (migration-076 refuses it too) */
    if (!replayRows[cn] && !opened.has(cn) && targetExtract && String(r.first_seen).slice(0, 10) < targetExtract) mismatches.push({ case: cn, why: 'would be deleted, but was first seen ' + String(r.first_seen).slice(0, 10) + ', before the target (' + targetExtract + ')' });
    else if (!replayRows[cn]) del.push(cn);
    else restore.push({ ...replayRows[cn], last_upload: lastBy[cn] ?? null });
  }
  const events = liveEvents.filter((e) => Number(e.upload_id) === Number(targetId)).length;
  return { faithful: mismatches.length === 0, mismatches, delete: del, restore, events, touched: touched.length };
}

async function main() {
  const args = process.argv.slice(2), flag = (k) => args.includes(k), val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const target = Number(val('--upload'));
  /* the files run from --files to the next flag (a value after --rev is not a file) */
  const fi = args.indexOf('--files'), files = [];
  if (fi >= 0) for (let i = fi + 1; i < args.length && !args[i].startsWith('--'); i++) files.push(args[i]);
  if (!(target > 0) || !files.length) { console.error('usage: node tools/vt-revert-upload.mjs --upload <id> --files <file> … [--apply --rev <n>]'); process.exit(2); }
  const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
  const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
  const get = async (p) => { const r = await fetch(env.SUPABASE_URL + '/rest/v1/' + p, { headers: H }); if (!r.ok) throw new Error(p.split('?')[0] + ' HTTP ' + r.status); return r.json(); };
  const rpc = async (fn, body) => { const r = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(fn + ' HTTP ' + r.status + ' ' + t.slice(0, 200)); return JSON.parse(t); };

  const receipts = (await get('vt_uploads?select=id,sha256,kind,file_name,extract_on,cycle_key,state,counts,quiet_day_ack,committed_at&state=eq.committed&order=id.asc'));
  const tgt = receipts.find((u) => u.id === target);
  if (!tgt) { console.error('refused: upload #' + target + ' is not a committed upload'); process.exit(1); }
  if (receipts[receipts.length - 1].id !== target) { console.error('refused: upload #' + target + ' is not the newest committed upload — a later one built on it (#' + receipts[receipts.length - 1].id + ')'); process.exit(1); }
  const bySha = {};
  for (const f of files) { const buf = fs.readFileSync(f); bySha[crypto.createHash('sha256').update(buf).digest('hex')] = { f, buf }; }
  const earlier = [];
  for (const u of receipts.filter((x) => x.id < target)) {
    const hit = bySha[u.sha256];
    if (!hit) { console.error('refused: no file given for upload #' + u.id + ' "' + u.file_name + '" (sha ' + u.sha256.slice(0, 16) + ')'); process.exit(1); }
    earlier.push({ receipt: u, buf: new Uint8Array(hit.buf) });
  }
  console.log('target   #' + tgt.id + ' ' + tgt.kind + ' "' + tgt.file_name + '" (' + tgt.extract_on + ')');
  console.log('replay   ' + earlier.map((x) => '#' + x.receipt.id + ' "' + x.receipt.file_name + '"').join(', '));
  const { book, lastBy } = await replay(earlier, (on) => rpc('vt_roster_at', { p_on: on }));
  /* PostgREST answers at most 1,000 rows a request: read in pages, in a fixed order, until a short page */
  const all = async (p, order) => { const out = []; for (let off = 0; ; off += 1000) { const page = await get(p + '&order=' + order + '&limit=1000&offset=' + off); out.push(...page); if (page.length < 1000) return out; } };
  const liveRows = await all('vt_cases?select=*', 'case_number.asc');
  const liveEvents = await all('vt_case_events?select=case_number,upload_id,on_date,from_status,to_status', 'case_number.asc,on_date.asc,to_status.asc');
  const rev = (await get('vt_book_rev?select=rev'))[0].rev;
  const p = planRevert({ liveRows, liveEvents, targetId: target, targetExtract: tgt.extract_on, targetKind: tgt.kind, replayBook: book, lastBy });
  console.log('live book: ' + liveRows.length + ' cases, rev ' + rev + ' · replay: ' + Object.keys(book.cases).length + ' cases');
  console.log('fidelity over the ' + (liveRows.length - p.touched) + ' cases #' + target + ' did not touch: ' + (p.faithful ? 'EXACT' : p.mismatches.length + ' DIFFER'));
  for (const m of p.mismatches.slice(0, 10)) console.log('   ' + m.case + ' — ' + m.why + (m.fields ? ': ' + m.fields.join(', ') : ''));
  console.log('#' + target + ' touched ' + p.touched + ' cases → delete ' + p.delete.length + ' (only #' + target + ' ever carried them), restore ' + p.restore.length + ' to the replay\'s row; remove ' + p.events + ' events');
  const statusBack = {}; for (const r of p.restore) statusBack[r.status] = (statusBack[r.status] || 0) + 1;
  console.log('restored statuses: ' + JSON.stringify(statusBack));
  if (!p.faithful) { console.error('refused: the replay does not reproduce the live book — nothing can be applied'); process.exit(1); }
  if (!flag('--apply')) { console.log('dry run — nothing written. To apply: --apply --rev ' + rev); return; }
  if (Number(val('--rev')) !== Number(rev)) { console.error('refused: --rev ' + val('--rev') + ' is not the live book revision ' + rev + ' (the book moved — run the dry run again)'); process.exit(1); }
  const res = await rpc('vt_upload_revert', { p_id: target, p_base_rev: rev, p_delete: p.delete.map(Number), p_restore: p.restore, p_user: 'vt-revert-upload' });
  console.log('applied: ' + JSON.stringify(res));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error('FAILED: ' + (e && e.message || e)); process.exit(1); });
