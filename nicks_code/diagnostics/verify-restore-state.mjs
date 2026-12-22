/* THE RESTORE TOOL MUST WIN AGAINST AN OPEN TAB (Spec Kit 086, R2–R3, 2026-12-22).
 * tools/restore-state.mjs used to put a snapshot back with its OLD _rev and a pointer without a size: an open VAS tab,
 * whose own _rev was newer, then saved its half-empty copy over the restore, and the Worker's guards had no size to
 * compare against. This runs the real tool as a process against a fake Supabase on 127.0.0.1. Fictional data only. */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOL = path.join(ROOT, 'tools', 'restore-state.mjs');
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (extra ? '  — ' + extra : '')); } };

const OLD_REV = Date.parse('2026-01-05T06:00:00Z');
const state = (n, rev) => ({ _rev: rev, files: Array.from({ length: n }, (_, i) => ({ name: 'f' + i + '.csv', at: '2026-01-05T06:00:00Z' })), sales: { '2026-01-02': { CB9101: { n } } } });
const SNAP = 'raw/kv-history/vas-state/2026-01-05.json.gz', LIVE = 'raw/kv/vas-state';

let objects, row, onWrite, failWrite;
const reset = () => {
  objects = { [SNAP]: zlib.gzipSync(JSON.stringify(state(50, OLD_REV))), [LIVE]: zlib.gzipSync(JSON.stringify(state(3, OLD_REV + 9e6))) };
  row = { key: 'kv:vas-state', value: { store: LIVE, size: 400, gz: true }, updated_at: '2026-01-06T06:00:00+00:00' };
  onWrite = null; failWrite = false;
};
const readBody = (q) => new Promise((r) => { const c = []; q.on('data', (d) => c.push(d)); q.on('end', () => r(Buffer.concat(c))); });
const srv = http.createServer(async (q, s) => {
  const u = new URL(q.url, 'http://x'); const body = await readBody(q);
  const send = (code, b, h) => { s.writeHead(code, h || { 'Content-Type': 'application/json' }); s.end(b); };
  if (u.pathname.startsWith('/storage/v1/object/')) {
    const k = decodeURIComponent(u.pathname.slice('/storage/v1/object/'.length));
    if (q.method === 'POST') {
      if (k === LIVE && failWrite) return send(500, '{"error":"disk"}');
      objects[k] = body; if (onWrite) onWrite(k); return send(200, '{}');
    }
    if (!objects[k]) return send(404, '{}');
    return send(200, q.method === 'HEAD' ? undefined : objects[k], { 'Content-Length': objects[k].length, 'Last-Modified': 'Tue, 06 Jan 2026 06:00:00 GMT' });
  }
  if (u.pathname === '/rest/v1/rules') {
    if (q.method === 'GET') return send(200, JSON.stringify(row ? [row] : []));
    if (q.method === 'PATCH') {
      const at = (u.searchParams.get('updated_at') || '').replace(/^eq\./, '');
      if (at && at !== row.updated_at) return send(200, '[]');
      const mark = (u.searchParams.get('value->>writing') || '').replace(/^eq\./, '');
      if (mark && row.value.writing !== mark) return send(200, '[]');
      if (u.searchParams.get('or') && row.value.writing && Date.now() - Date.parse(row.value.writing) < 120000) return send(200, '[]');
      row = { ...row, ...JSON.parse(body.toString()) }; return send(200, JSON.stringify([row]));
    }
    if (q.method === 'POST') { row = { ...row, ...JSON.parse(body.toString())[0] }; return send(201, ''); }
  }
  send(404, '{}');
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const env = { ...process.env, SUPABASE_URL: 'http://127.0.0.1:' + srv.address().port, SUPABASE_SECRET_KEY: 'test-key' };
const run = (...a) => new Promise((r) => { const p = spawn(process.execPath, [TOOL, ...(a.includes('--key') ? [] : ['--key', 'vas-state']), ...a], { env, cwd: ROOT }); let out = '';
  p.stdout.on('data', (d) => out += d); p.stderr.on('data', (d) => out += d); p.on('close', (code) => r({ code, out })); });
const live = () => { const b = objects[LIVE]; return JSON.parse((b[0] === 0x1f ? zlib.gunzipSync(b) : b).toString()); };
const stashes = () => Object.keys(objects).filter((k) => /pre-restore/.test(k));

console.log('\nA · plan only');
reset(); { const before = objects[LIVE], r = await run('--date', '2026-01-05');
  ok(r.code === 0 && objects[LIVE] === before && row.updated_at === '2026-01-06T06:00:00+00:00' && !stashes().length, 'without --apply nothing is written', r.out.slice(-200)); }

console.log('\nB · a restore beats an open tab');
reset(); { const t0 = Date.now(), r = await run('--date', '2026-01-05', '--apply');
  ok(r.code === 0 && live().files.length === 50, 'the snapshot is live', r.out.slice(-200));
  ok(live()._rev >= t0, 'its _rev is fresh, so a tab opened earlier adopts it', String(live()._rev));
  const plain = Buffer.byteLength(JSON.stringify(live()));
  ok(row.value.size === plain && row.value.gz === true && row.value.store === LIVE, 'the pointer carries the unpacked size and gz', JSON.stringify(row.value));
  ok(!row.value.writing && Date.parse(row.updated_at) >= t0, 'the claim is released and the version has moved');
  ok(stashes().length === 1 && JSON.parse(zlib.gunzipSync(objects[stashes()[0]])).files.length === 3, 'the replaced store is stashed first'); }

console.log('\nC · somebody saves while it runs');
reset(); { onWrite = (k) => { if (/pre-restore/.test(k)) row = { ...row, updated_at: '2026-01-06T06:00:09+00:00' }; };
  const before = objects[LIVE], r = await run('--date', '2026-01-05', '--apply');
  ok(r.code === 1 && /NOT restor/i.test(r.out) && objects[LIVE] === before && row.updated_at === '2026-01-06T06:00:09+00:00', 'refused, their save is untouched', r.out.slice(-200)); }
reset(); { row.value = { ...row.value, writing: new Date().toISOString() }; const before = objects[LIVE], r = await run('--date', '2026-01-05', '--apply');
  ok(r.code === 1 && /NOT restor/i.test(r.out) && objects[LIVE] === before, 'refused while a save is in flight'); }

console.log('\nD · the write fails');
reset(); { failWrite = true; const r = await run('--date', '2026-01-05', '--apply');
  ok(r.code === 1 && /NOT restor/i.test(r.out) && !row.value.writing && row.updated_at === '2026-01-06T06:00:00+00:00', 'reported as failed and the claim is released', JSON.stringify(row)); }

console.log('\nE · a prepared file (the snapshot plus the day\'s uploads)');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-086-'));
const good = path.join(dir, 'good.json'), bad = path.join(dir, 'bad.json'), notState = path.join(dir, 'other.json');
fs.writeFileSync(good, JSON.stringify(state(57, OLD_REV))); fs.writeFileSync(bad, '{"files":['); fs.writeFileSync(notState, '{"a":1}');
reset(); { const r = await run('--file', good); ok(r.code === 0 && live().files.length === 3, 'plan only by default'); }
{ const r = await run('--file', good, '--apply'); ok(r.code === 0 && live().files.length === 57, 'applied through the same stash and claim', r.out.slice(-200)); }
reset(); for (const f of [bad, notState]) { const b = objects[LIVE], r = await run('--file', f, '--apply'); ok(r.code === 1 && /NOT restor/i.test(r.out) && objects[LIVE] === b, path.basename(f) + ' is refused'); }
{ const b = objects[LIVE], r = await run('--file', good, '--date', '2026-01-05', '--apply'); ok(r.code === 1 && /NOT restor/i.test(r.out) && objects[LIVE] === b, '--file and --date together are refused'); }
{ const b = objects[LIVE], r = await run('--file', good, '--expect', '2026-01-01T00:00:00+00:00', '--apply'); ok(r.code === 1 && /NOT restor/i.test(r.out) && objects[LIVE] === b, '--expect refuses when the store is not the version the file was built from'); }
fs.rmSync(dir, { recursive: true });
console.log('\nF · cb-config stays plain (the Worker reads it itself)');
{ const K = 'raw/kv/cb-config'; objects = { [K]: Buffer.from('{"a":1}'), 'raw/kv-history/cb-config/2026-01-05.json.gz': zlib.gzipSync('{"a":2}') };
  row = { key: 'kv:cb-config', value: { store: K }, updated_at: '2026-01-06T06:00:00+00:00' };
  const r = await run('--key', 'cb-config', '--date', '2026-01-05', '--apply');
  ok(r.code === 0 && objects[K].toString() === '{"a":2}' && !row.value.gz, 'restored as plain JSON', r.out.slice(-200)); }
srv.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
