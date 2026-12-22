/* A PAGE NEVER SAVES OVER DATA IT HAS NOT LOADED, AND AN OLD AGENT LIST NEVER BECOMES TODAY'S (Spec Kit 086, 2026-12-22).
 * On 22 Dec a drop made one minute after sign-in replaced a 739-file store with 9 files: the store was still downloading,
 * the page judged its own near-empty copy newer (_rev) and saved it, with the right version, over everything. Then undated
 * old Agent Lists, loaded to repair it, were filed as that day's list.
 * Real Chromium, the real page from source, every request answered here (nothing leaves the machine). Fictional people. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const { chromium } = await import(pathToFileURL(path.join(HERE, 'node_modules', 'playwright', 'index.mjs')).href);
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (x !== undefined ? '  — ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400) : '')); } };
const FILES = { '/': 'nicks_code/index.html', '/xlsx.full.min.js': 'site/xlsx.full.min.js' };
for (const f of fs.readdirSync(path.join(ROOT, 'nicks_code'))) if (f.endsWith('.js')) FILES['/' + f] = 'nicks_code/' + f;
const srv = http.createServer((q, s) => { const f = FILES[q.url.split('?')[0]]; if (!f) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(fs.readFileSync(path.join(ROOT, f))); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + srv.address().port;

const agent = (n, o) => ({ code: 'CB91' + String(n).padStart(2, '0'), name: 'Test Agent' + n, sf: 'Test Agent' + n, tl: 'Lead One', campaign: 'Courtesy', tenure: 'Exp', callx: '', target: 6, start: '', ...o });
const FLOOR = Array.from({ length: 30 }, (_, i) => agent(i + 1));
const day = (i) => new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10);
/* the stored floor: 40 files, 40 attendance days */
const cloudState = (over) => ({ v: 1, _rev: Date.now() - 864e5, roster: FLOOR, rosterFp: 'list:good', rosterEffect: { hash: 'x', at: '2026-12-18 07:30', asOf: '2026-12-18', file: 'Matrix - Agent List.xlsx' },
  files: Array.from({ length: 40 }, (_, i) => ({ name: 'day' + i + '.csv', type: 'attendance', at: '2026-12-18 08:00', hash: 'h' + i, rows: 1, dates: [day(i)] })),
  att: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [day(i), { CB9101: 'P' }])),
  sales: {}, calls: {}, evals: {}, board: {}, tracker: {}, viciDays: {}, cancRows: {}, settings: {}, orgHist: {},
  leavers: {}, aliases: {}, relaySeen: {}, ...over });
const ATT = 'Employee Code,Employee Name,Employee Type,Date,Status\n' + FLOOR.slice(0, 5).map((a) => [a.code, a.name, 'Call Agent', '2026-12-21', 'P'].join(',')).join('\n');
const LIST = (rows) => 'Employee Code,Agent Name,Sales Force,Team Leader,Campaign,Tenure,Target,Start Date\n' + rows.map((a) => [a.code, a.name, a.sf, a.tl, a.campaign, a.tenure, a.target, ''].join(',')).join('\n');

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'X-Cbx-Version' };
const browser = await chromium.launch();
/* one page against its own fake store. gets: how each GET of the store answers, in turn (the last repeats) */
async function open({ gets, wait = true, local, ready = true }) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const w = { posts: [], roster: [], n: 0, errors: [] }; page.on('pageerror', (e) => w.errors.push(e.message));
  await page.addInitScript((l) => { sessionStorage.setItem('cbx_token', 'test-token'); if (l) localStorage.setItem('vas_mtd_tracker_v1', l); window.__hydRetryMs = 700; }, local || null);
  await page.route((u) => !String(u).startsWith(BASE), async (r) => {
    const q = r.request(), u = q.url();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    if (/key=vas-state(&|$)/.test(u) && q.method() === 'GET' && !/meta=1/.test(u)) {
      const g = gets[Math.min(w.n++, gets.length - 1)]; if (g.gate) await g.gate; if (g.ms) await new Promise((z) => setTimeout(z, g.ms));
      return r.fulfill({ status: g.status || 200, headers: { ...CORS, 'X-Cbx-Version': g.ver || 'V1' }, body: g.body }).catch(() => {});
    }
    if (/key=vas-state(&|$)/.test(u) && q.method() === 'POST') {
      let b = q.postDataBuffer(); if (b[0] === 0x1f) b = zlib.gunzipSync(b); const j = JSON.parse(b.toString());
      w.posts.push({ files: j.files.length, att: Object.keys(j.att || {}).length, names: j.files.map((f) => f.name), roster: j.roster, base: q.headers()['x-cbx-base'] });
      return r.fulfill({ status: 200, headers: { ...CORS, 'X-Cbx-Version': 'V' + (w.posts.length + 10) }, body: '{"ok":true}' });
    }
    if (/\/api\/roster/.test(u) && q.method() === 'POST') { w.roster.push(JSON.parse(q.postData())); return r.fulfill({ status: 200, headers: CORS, body: '{"accepted":true}' }); }
    if (/\/api\/upload-manifest/.test(u) && w.manifest) return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ files: w.manifest }) });
    if (/\/api\/upload-file/.test(u) && w.manifest) return r.fulfill({ status: 200, headers: CORS, body: w.file });
    return r.fulfill({ status: 404, headers: CORS, body: '{}' });
  });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mtd && window.__mtd.state());
  await page.evaluate(() => { window.__toasts = []; const t = window.toast; window.toast = function (m) { window.__toasts.push(String(m)); return t.apply(this, arguments); }; });
  if (wait) await page.waitForFunction(() => window.__vasHydrated, null, { timeout: 15000 });
  const drop = (name, text) => page.evaluate(([n, t]) => { window.__drop = handleFiles([new File([t], n, { type: 'text/csv' })], null); }, [name, text]);
  const dropDone = () => page.evaluate(() => window.__drop);
  const saved = async (ms = 9000) => { const t = Date.now(); while (!w.posts.length && Date.now() - t < ms) await page.waitForTimeout(100); await page.waitForTimeout(300); return w.posts.at(-1); };
  const toasts = () => page.evaluate(() => window.__toasts.join('\n'));
  const st = () => page.evaluate(() => { const s = window.__mtd.state(); return { files: s.files.length, roster: s.roster.length, exp: s.roster.filter((a) => a.tenure === 'Exp').length, hyd: !!window.__vasHydrated, ov: (s.settings || {}).rosterAsOf || '' }; });
  return { page, w, drop, dropDone, saved, toasts, st, close: () => ctx.close() };
}
const good = () => JSON.stringify(cloudState());
const section = async (name, fn) => { const log = console.log, lines = []; try { await fn(); } catch (e) { fail++; console.log('  FAIL ' + name + ' threw — ' + String(e && e.message || e).slice(0, 300)); } };

console.log('\nA · files dropped while the store is still loading (R6)');
await section('A', async () => {
  let go; const gate = new Promise((r) => { go = r; });
  const p = await open({ gets: [{ body: good(), gate }], wait: false });
  await p.drop('att 211226.csv', ATT); await p.page.waitForTimeout(1500);
  ok((await p.st()).files === 0 && !p.w.posts.length, 'nothing is read or saved before the store is in');
  ok(/still loading/i.test(await p.toasts()), 'the page says the files are waiting', await p.toasts());
  ok(await p.page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), 'closing the tab while files wait is challenged');
  go(); await p.dropDone(); const s = await p.saved();
  ok(s && s.files === 41 && s.att === 41 && s.names.includes('att 211226.csv'), 'then all 40 stored files are kept and the new one is added', s && { files: s.files, att: s.att });
  ok(s && s.base === 'V1', 'saved on the version it loaded', s && s.base); await p.close();
});
console.log('\nB · a newer copy on this device is merged, never pushed over the store (R7)');
await section('B', async () => {
  const local = cloudState({ _rev: Date.now(), files: [{ name: 'mine.csv', type: 'attendance', at: '2026-12-21 08:00', hash: 'mine', rows: 1, dates: ['2026-12-21'] }], att: { '2026-12-21': { CB9102: 'P' } } });
  const p = await open({ gets: [{ body: good() }], local: JSON.stringify(local) }); const s = await p.saved();
  ok(s && s.files === 41 && s.att === 41 && s.names.includes('mine.csv'), 'the save holds the store and the local file', s && { files: s.files, att: s.att });
  ok((await p.st()).files === 41, 'and so does the screen'); await p.close();
});
console.log('\nC · a store that does not read (R8)');
await section('C', async () => {
  const p = await open({ gets: [{ body: good().slice(0, 900), ver: 'V7' }, { body: good(), ver: 'V7' }], wait: false });
  await p.drop('att 211226.csv', ATT); await p.page.waitForTimeout(500);
  ok(!(await p.st()).hyd && !p.w.posts.length, 'the page is not marked as loaded and saves nothing');
  await p.page.waitForFunction(() => window.__vasHydrated, null, { timeout: 8000 }).catch(() => {}); await p.dropDone(); const s = await p.saved();
  ok(p.w.n >= 2 && s && s.files === 41, 'it reads again, then keeps everything', { gets: p.w.n, files: s && s.files }); await p.close();
});
await section('C2', async () => {
  const p = await open({ gets: [{ body: good(), ver: 'V1' }, { body: '{"files":[', ver: 'V2' }] });
  await p.page.evaluate(() => document.dispatchEvent(new Event('cbx-authed'))); await p.page.waitForTimeout(1200);
  ok(await p.page.evaluate(() => window.__vasBase) === 'V1', 'an unread copy never moves the version an open tab saves on'); await p.close();
});

const OLD = FLOOR.map((a, i) => (i < 8 ? { ...a, tenure: 'M2' } : a)).concat([31, 32, 33, 34].map((n) => agent(n)));
const NEXT = FLOOR.slice(0, 29).concat([agent(40, { tenure: 'M1' })]);
const LEAVERS = [31, 32, 33, 34].map((n) => ({ code: agent(n).code, name: agent(n).name, left: '2026-11-20' }));
const withLeavers = () => JSON.stringify(cloudState({ orgHist: Object.fromEntries(LEAVERS.map((l) => [l.code, [{ d: '2026-10-01', tl: 'Lead One', campaign: 'Courtesy', tenure: 'Exp' }]])) }));
const dlg = '#listCheck';
console.log('\nD · an Agent List with no date asks for it (R10)');
await section('D', async () => {
  const p = await open({ gets: [{ body: withLeavers() }] });
  await p.drop('Matrix - Agent List.csv', LIST(NEXT)); await p.page.waitForSelector(dlg, { timeout: 5000 });
  ok(await p.page.inputValue(dlg + ' input[type=date]') === '', 'the date starts empty, never on today');
  ok(await p.page.isDisabled('#listCheckLoad'), 'it cannot be loaded without one');
  const t = await p.page.textContent(dlg); ok(/1 added/.test(t) && /1 removed/.test(t), 'it shows who is added and removed', t);
  ok(!(await p.page.$('#listCheckSure')), 'an ordinary list needs no extra confirmation');
  await p.page.fill(dlg + ' input[type=date]', '2026-12-20'); await p.page.click('#listCheckLoad'); await p.dropDone(); await p.page.waitForTimeout(3600);
  ok(p.w.roster[0] && p.w.roster[0].as_of === '2026-12-20', 'the list is published under the date given', p.w.roster.map((r) => r.as_of));
  ok((await p.st()).roster === 30 && (await p.st()).ov === '', 'it is loaded, and the date is not left armed for the next list'); await p.close();
});
console.log('\nE · a list that looks older than the live one (R11)');
await section('E', async () => {
  const p = await open({ gets: [{ body: withLeavers() }] });
  await p.drop('Matrix - Agent List.csv', LIST(OLD)); await p.page.waitForSelector(dlg, { timeout: 5000 });
  const t = await p.page.textContent(dlg); ok(/looks older/i.test(t) && /8 /.test(t) && /4 /.test(t), 'it says why: 8 tenures go backwards, 4 leavers return', t);
  await p.page.fill(dlg + ' input[type=date]', '2026-12-21'); ok(await p.page.isDisabled('#listCheckLoad'), 'a date alone is not enough');
  await p.page.click('#listCheckCancel'); await p.dropDone(); await p.page.waitForTimeout(3600); const s = await p.st();
  ok(s.roster === 30 && s.exp === 30 && !p.w.roster.length && !p.w.posts.length, 'cancelled: nothing loaded, saved or published', s);
  await p.drop('Matrix - Agent List 2026-12-21.csv', LIST(OLD)); await p.page.waitForSelector(dlg, { timeout: 5000 });
  ok(!(await p.page.$(dlg + ' input[type=date]')), 'a date in the name is used, but an old-looking list still stops');
  await p.page.check('#listCheckSure'); await p.page.click('#listCheckLoad'); await p.dropDone(); await p.page.waitForTimeout(3600);
  ok(p.w.roster[0] && p.w.roster[0].as_of === '2026-12-21' && (await p.st()).roster === 34, 'confirmed on purpose, it loads', p.w.roster.length); await p.close();
});
await section('E2', async () => {
  const p = await open({ gets: [{ body: withLeavers() }] });
  await p.drop('Matrix - Agent List.csv', LIST(NEXT)); await p.page.waitForSelector(dlg, { timeout: 5000 });
  await p.page.fill(dlg + ' input[type=date]', '2026-11-16');
  ok(await p.page.isDisabled('#listCheckLoad') && /newer/i.test(await p.page.textContent(dlg)), 'a date before the live list is refused in words'); await p.page.click('#listCheckCancel');
  await p.dropDone(); await p.drop('Matrix - Agent List 2026-12-21.csv', LIST(NEXT)); await p.dropDone();
  ok((await p.st()).files === 41, 'a dated, ordinary list loads with no question'); await p.close();
});
await section('E3', async () => {
  const p = await open({ gets: [{ body: withLeavers() }] }); p.w.manifest = [{ h: 'relay1', n: 'Matrix - Agent List.csv', at: '2026-12-22T06:00:00Z' }]; p.w.file = LIST(OLD);
  await p.page.evaluate(() => syncUploadsFromStation()); await p.page.waitForTimeout(500);
  ok((await p.st()).roster === 30 && !(await p.page.$(dlg)) && !p.w.roster.length, 'a list relayed from the archive is never loaded: the published record is the list'); await p.close();
});
await browser.close(); srv.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exitCode = fail ? 1 : 0;
