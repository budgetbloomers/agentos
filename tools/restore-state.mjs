#!/usr/bin/env node
/**
 * restore-state.mjs — put a state blob back the way it was on a given day.
 *
 *   node tools/restore-state.mjs                                   list snapshots
 *   node tools/restore-state.mjs --key vas-state --date 2026-08-27 show what would be restored
 *   node tools/restore-state.mjs --key vas-state --date 2026-08-27 --apply
 *   node tools/restore-state.mjs --key vas-state --file prepared.json --expect <live version> [--apply]
 *
 * Phase 4b of specs/save-reliability-plan.md. The Worker cron writes one
 * gzipped copy of vas-state and cb-config per day the key changed, to
 * raw/kv-history/<key>/<date>.json.gz, kept 30 days. This is the other half:
 * the way back. Without --apply it prints the plan and touches NOTHING.
 *
 * --apply is deliberately belt-and-braces:
 *   1. the CURRENT live blob is stashed to kv-history/<key>/pre-restore-<ts>
 *      first, so a restore is itself reversible;
 *   2. the store is claimed at the version just read, exactly as the Worker's save
 *      does it, so a save made meanwhile is never overwritten: this refuses;
 *   3. the copy goes in with a FRESH _rev and its size on the pointer (Spec Kit
 *      086) — with the old _rev an open tab saved its own copy over the restore.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { isGzip, storeText } from './kv-store.mjs';   // vas-state is kept gzipped at rest since Spec Kit 031

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* the environment wins, then supabase.env (a worktree and the Railway host have no such file) */
const env = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY };
if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY)
  for (const line of fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim()); if (m) env[m[1]] = m[2];
  }
const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
const STORE = env.SUPABASE_URL + '/storage/v1/object';

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const KEY = arg('key'), DATE = arg('date'), FILE = arg('file'), EXPECT = arg('expect'), APPLY = process.argv.includes('--apply');
/* thrown, never process.exit: exiting on top of an open fetch crashes Node on Windows with a misleading exit code */
class Refused extends Error {}
const refuse = (why) => { throw new Refused(why + ' — NOT restored, the live copy is untouched.'); };

const listSnaps = async (key) => {
  const r = await fetch(STORE + '/list/raw', { method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix: 'kv-history/' + key + '/', limit: 100, sortBy: { column: 'name', order: 'desc' } }) });
  if (!r.ok) return [];
  return ((await r.json()) || []).filter((o) => /\.json\.gz$/.test(o.name));
};

async function main() {
if (!KEY) {
  console.log('Snapshots on hand (the cron writes one per day the key changed, keeps 30):\n');
  for (const key of ['vas-state', 'cb-config']) {
    const snaps = await listSnaps(key);
    console.log('  ' + key + '  —  ' + (snaps.length ? snaps.length + ' snapshots' : 'none yet'));
    for (const s of snaps.slice(0, 10))
      console.log('    ' + s.name.replace('.json.gz', '').padEnd(28)
        + ((s.metadata && s.metadata.size) ? Math.round(s.metadata.size / 1024) + ' KB gz' : ''));
    if (snaps.length > 10) console.log('    … and ' + (snaps.length - 10) + ' more');
  }
  console.log('\nusage: node tools/restore-state.mjs --key vas-state --date YYYY-MM-DD [--apply]  (or --file <state.json> --expect <version>)');
  return;
}

if (!/^(vas-state|cb-config)$/.test(KEY)) refuse('key must be vas-state or cb-config');
if (!!DATE === !!FILE) refuse('give one of --date YYYY-MM-DD or --file <prepared state.json>');
if (DATE && !/^\d{4}-\d{2}-\d{2}$/.test(DATE)) refuse('--date must be YYYY-MM-DD');

const LIVE = STORE + '/raw/kv/' + KEY;
const PTR = env.SUPABASE_URL + '/rest/v1/rules?key=eq.' + encodeURIComponent('kv:' + KEY);
const readPointer = async () => {
  const q = await fetch(PTR + '&select=value,updated_at', { headers: H });
  if (!q.ok) refuse('could not read the version of ' + KEY + ' (HTTP ' + q.status + ')');
  return (await q.json())[0] || null;
};

/* ---- what goes back: a daily snapshot, or a file prepared from one (the snapshot plus the uploads made since) ---- */
let packed, label;
if (FILE) {
  if (!fs.existsSync(FILE)) refuse('no such file: ' + FILE);
  packed = fs.readFileSync(FILE); label = 'file ' + path.basename(FILE);
} else {
  const snapPath = `raw/kv-history/${KEY}/${DATE}.json.gz`;
  const r = await fetch(STORE + '/' + snapPath, { headers: H });
  if (!r.ok) refuse('No snapshot at ' + snapPath + ' (HTTP ' + r.status + '). Run with no arguments to list what exists');
  packed = Buffer.from(await r.arrayBuffer()); label = snapPath;
}
/* a snapshot of a store kept gzipped is that gzip copied as is (spec 013); unpacked once — and once more for a copy
   that was gzipped twice before 031 fixed the stash below */
let parsed = null;
try {
  let text = storeText(packed);
  if (isGzip(Buffer.from(text.slice(0, 2), 'latin1'))) text = storeText(zlib.gunzipSync(packed));
  parsed = JSON.parse(text);
} catch (e) { /* said below */ }

console.log('SOURCE ' + label + '  ·  ' + (packed.length / 1024).toFixed(0) + ' KB as kept');
if (!parsed || typeof parsed !== 'object') refuse('it does not parse as JSON');
if (KEY === 'vas-state' && !(Array.isArray(parsed.files) && parsed.files.length)) refuse('it is not a VAS state: it lists no uploaded files');
if (parsed.files) console.log('  ' + parsed.files.length + ' files in its registry, newest: '
  + (parsed.files.map((f) => f.at).sort().slice(-1)[0] || '?'));
if (parsed._rev) console.log('  state revision: ' + new Date(parsed._rev).toISOString());

const ptr = await readPointer();
const cur = await fetch(LIVE, { method: 'HEAD', headers: H });
console.log('\nLIVE ' + KEY + ': ' + (cur.ok
  ? (parseInt(cur.headers.get('content-length') || '0', 10) / 1048576).toFixed(2) + ' MB stored, version ' + (ptr ? ptr.updated_at : 'none')
  : 'missing (HTTP ' + cur.status + ')'));
if (EXPECT && (!ptr || ptr.updated_at !== EXPECT)) refuse('the store has moved on: expected version ' + EXPECT + ', it is ' + (ptr ? ptr.updated_at : 'none'));

if (!APPLY) {
  console.log('\n(plan only — nothing was changed. Add --apply to put this over the live blob;'
    + '\n the live blob is stashed to kv-history first, so the restore is itself reversible.)');
  return;
}

/* ---- apply: stash, CLAIM, write, release — the Worker's own compare-and-set (POST /api/kv), so a tab that saves
   meanwhile either wins and this refuses, or is told version_conflict. Never a blind overwrite (Spec Kit 086). ---- */
if (cur.ok) {
  const liveBody = Buffer.from(await (await fetch(LIVE, { headers: H })).arrayBuffer());
  const stash = `raw/kv-history/${KEY}/pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.json.gz`;
  /* the live store may already be gzip (kept as it arrives since 031): copied as is, never gzip of gzip */
  console.log('live store: ' + (liveBody.length / 1048576).toFixed(2) + ' MB stored, ' + (Buffer.byteLength(storeText(liveBody)) / 1048576).toFixed(2) + ' MB unpacked');
  const put = await fetch(STORE + '/' + stash, { method: 'POST',
    headers: { ...H, 'Content-Type': 'application/gzip', 'x-upsert': 'true' },
    body: isGzip(liveBody) ? liveBody : zlib.gzipSync(liveBody) });
  if (!put.ok) refuse('Could not stash the live blob (' + put.status + ')');
  console.log('\nstashed the live blob → ' + stash);
}

const patchPointer = async (filter, body) => {
  const q = await fetch(PTR + filter, { method: 'PATCH',
    headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(body) });
  return q.ok ? (await q.json()).length === 1 : false;
};
const WRITING_TTL_MS = 120000;   // the Worker's KV_WRITING_TTL_MS: an older claim belongs to a dead writer
const mark = new Date().toISOString();
if (ptr) {
  const cutoff = new Date(Date.now() - WRITING_TTL_MS).toISOString();
  const won = await patchPointer('&updated_at=eq.' + encodeURIComponent(ptr.updated_at)
    + '&or=' + encodeURIComponent('(value->>writing.is.null,value->>writing.lt.' + cutoff + ')'),
    { value: { ...ptr.value, writing: mark } });
  if (!won) refuse('somebody saved ' + KEY + ' while this ran, or is saving now. Run it again');
}

/* A FRESH _rev: an open tab keeps its own copy when its _rev is newer, and saves it over the restore. */
if (parsed._rev) parsed._rev = Date.now();
const text = JSON.stringify(parsed);
/* only the VAS state is kept gzipped: the Worker itself reads cb-config and expects plain JSON */
const gz = KEY === 'vas-state';
const w = await fetch(LIVE, { method: 'POST',
  headers: { ...H, 'Content-Type': gz ? 'application/octet-stream' : 'text/plain', 'x-upsert': 'true' }, body: gz ? zlib.gzipSync(text) : text });
if (!w.ok) {
  const why = 'restore write failed: ' + w.status + ' ' + (await w.text()).slice(0, 200);
  if (ptr) { const v = { ...ptr.value }; delete v.writing; await patchPointer('', { value: v }); }
  refuse(why);
}

/* move the version, so every open tab's freshness poll re-reads; `size` is what the Worker's shrink guard measures by */
const p = await fetch(env.SUPABASE_URL + '/rest/v1/rules', { method: 'POST',
  headers: { ...H, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
  body: JSON.stringify([{ key: 'kv:' + KEY, value: { store: 'raw/kv/' + KEY, ...(gz ? { size: Buffer.byteLength(text), gz: true } : {}) },
    updated_by: 'restore-state:' + (DATE || 'file'), updated_at: new Date().toISOString() }]) });
if (!p.ok) throw new Refused('the data was written but its VERSION COULD NOT BE MOVED (' + p.status + '): saves are held for two minutes, then open tabs may serve the old copy. Run the same command again.');
console.log('restored ' + KEY + ' from ' + label + '; its version has moved, so open tabs re-read it within minutes.');
}

try { await main(); }
catch (e) { console.error(e instanceof Refused ? e.message : e); process.exitCode = 1; }
