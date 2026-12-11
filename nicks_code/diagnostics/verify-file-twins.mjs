#!/usr/bin/env node
/**
 * verify-file-twins.mjs — ONE upload-register entry per type + name, for every file type (2026-12-11).
 *
 *   node nicks_code/diagnostics/verify-file-twins.mjs
 *
 * verify-composite-score found four twins in the live register (an attendance export, an evaluations export, two
 * Open Cases books): two tabs saved the same upload at once and the compare-and-set merge (mergeStates) unioned the
 * two registers by hash / stamp, so the same file under two hashes or two stamps survived twice. The 21 Sep fix
 * collapsed twins for Agent List entries only, because dropping a DATED twin could leave days no entry claims. Now
 * every type collapses to the newer entry and the twin's days are folded into it — so nothing is orphaned and
 * "remove file" still clears every day either copy brought in. pruneDeadFiles heals saved state on every rebuild.
 *
 * Runs the REAL engine (nicks_code/index.html) headlessly.
 */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const { chromium } = await import(pathToFileURL(path.join(HERE, 'node_modules', 'playwright', 'index.mjs')).href);
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (d ? ' — ' + d : '')); } };

const HTML = path.join(ROOT, 'nicks_code', 'index.html');
const SERVE = { '/': HTML, '/index.html': HTML, '/xlsx.full.min.js': path.join(ROOT, 'site', 'xlsx.full.min.js') };
const server = http.createServer((q, s) => { const p = SERVE[q.url.split('?')[0]];
  if (!p || !fs.existsSync(p)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(p).pipe(s); });
await new Promise((r) => server.listen(8263, '127.0.0.1', r));
const b = await chromium.launch();
try {
  const page = await b.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 160)));
  await page.goto('http://127.0.0.1:8263/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mtd && window.__mtd.state(), null, { timeout: 30000 });

  const out = await page.evaluate(() => {
    const base = () => ({ sales: {}, calls: {}, att: {}, evals: {}, tracker: {}, map: {}, roster: [], rosterEffect: { at: '2026-12-01 08:00' }, leavers: {}, orgHist: {}, settings: {}, _rev: 1 });
    /* two tabs saved the same attendance export (different hash) and the same Open Cases book (no hash, two stamps);
       the older attendance copy also claims one day the newer does not */
    const mine = Object.assign(base(), { files: [
      { name: 'att.csv', type: 'attendance', at: '2026-12-01 05:11', hash: 'h-new', rows: 10, dates: ['2026-11-02', '2026-11-03'] },
      { name: 'SF Open 0112.csv', type: 'open cases (lead mgmt)', at: '2026-12-01 07:34', rows: 99, dates: [] },
      { name: 'evals.csv', type: 'evals', at: '2026-12-01 09:00', hash: 'e1', rows: 5, dates: ['2026-11-02'] } ] });
    const theirs = Object.assign(base(), { files: [
      { name: 'att.csv', type: 'attendance', at: '2026-12-01 05:10', hash: 'h-old', rows: 9, dates: ['2026-11-01', '2026-11-02'] },
      { name: 'SF Open 0112.csv', type: 'open cases (lead mgmt)', at: '2026-12-01 07:30', rows: 99, dates: [] },
      { name: 'other.csv', type: 'attendance', at: '2026-12-01 04:00', hash: 'h-x', rows: 3, dates: ['2026-11-04'] } ] });
    const merged = mergeStates(mine, theirs);
    const key = (f) => f.type + '|' + f.name;
    const count = (fs) => { const c = {}; fs.forEach((f) => { c[key(f)] = (c[key(f)] || 0) + 1; }); return c; };
    const mf = merged.files;
    /* the heal: a register saved with twins, through the real rebuild */
    const S0 = window.__mtd.state();
    const keep = S0.files, keepLM = S0.opencasesLM;
    S0.opencasesLM = { rows: [{ case: '1' }] };   // an Open Cases entry lives only while its book does
    S0.files = [
      { name: 'evals-x.csv', type: 'evals', at: '2026-11-11 18:01', hash: 'a', rows: 20187, dates: ['2026-11-10', '2026-11-11'] },
      { name: 'evals-x.csv', type: 'evals', at: '2026-11-11 18:02', hash: 'b', rows: 19867, dates: ['2026-11-10', '2026-11-11'] },
      { name: 'SF Open 3011.csv', type: 'open cases (lead mgmt)', at: '2026-11-30 06:22', rows: 7, dates: [] },
      { name: 'SF Open 3011.csv', type: 'open cases (lead mgmt)', at: '2026-11-30 06:23', rows: 7, dates: [] },
      { name: 'Agent List — published as of 2026-12-01', type: 'roster (agent list)', at: '2026-12-01 08:00', rows: 1, dates: [] } ];
    pruneDeadFiles();
    const healed = S0.files.map((f) => ({ ...f }));
    S0.files = keep; S0.opencasesLM = keepLM;
    return { mf: mf.map((f) => ({ ...f })), counts: count(mf), healed, healedCounts: count(healed) };
  });

  console.log('\nA · THE MERGE KEEPS ONE ENTRY PER TYPE + NAME');
  ok('no type + name appears twice after the merge', Object.values(out.counts).every((n) => n === 1), JSON.stringify(out.counts));
  const att = out.mf.find((f) => f.name === 'att.csv');
  ok('the attendance twin keeps the NEWER upload (its hash, rows and stamp)', att && att.hash === 'h-new' && att.rows === 10 && att.at === '2026-12-01 05:11', JSON.stringify(att));
  ok('…and claims every day either copy brought in (no orphaned day)', att && att.dates.join(',') === '2026-11-01,2026-11-02,2026-11-03', att && att.dates.join(','));
  const oc = out.mf.filter((f) => f.type === 'open cases (lead mgmt)');
  ok('the Open Cases twin (no hash) keeps one entry, the later stamp', oc.length === 1 && oc[0].at === '2026-12-01 07:34', JSON.stringify(oc));
  ok('different files of the same type are both kept', out.mf.some((f) => f.name === 'other.csv') && out.mf.some((f) => f.name === 'att.csv'));
  ok('a file only one side holds survives', out.mf.some((f) => f.name === 'evals.csv'));

  console.log('\nB · SAVED STATE HEALS ON THE NEXT REBUILD (pruneDeadFiles)');
  ok('no twin survives the rebuild', Object.values(out.healedCounts).every((n) => n === 1), JSON.stringify(out.healedCounts));
  const ev = out.healed.find((f) => f.name === 'evals-x.csv');
  ok('the evaluations twin keeps the newer upload', ev && ev.at === '2026-11-11 18:02' && ev.hash === 'b', JSON.stringify(ev));
  ok('the Open Cases twin keeps the newer stamp', (out.healed.find((f) => f.name === 'SF Open 3011.csv') || {}).at === '2026-11-30 06:23');
  ok('an entry without a twin is untouched', out.healed.some((f) => /^Agent List/.test(f.name)));

  ok('no page errors', errs.length === 0, errs.join(' | '));
} finally { await b.close(); server.close(); }
console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exitCode = fail ? 1 : 0;
