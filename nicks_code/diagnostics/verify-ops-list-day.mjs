/* verify-ops-list-day.mjs — an Agent List loaded in the Ops Upload Station says its day, and an old one stops (Spec Kit 086 R10-R11).
 * The same rule as the VAS station (verify-store-overwrite): Ops dated every list with the upload day, so an October list dropped
 * there could replace today's floor. Real Chromium, the real source page, fictional agents, every request stubbed.
 *   node nicks_code/diagnostics/verify-ops-list-day.mjs */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(D, '..', '..');
const { chromium } = await import(pathToFileURL(path.join(D, 'node_modules', 'playwright', 'index.mjs')).href);
let pass = 0, fail = 0;
const ok = (c, m, d) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m + (c || d === undefined ? '' : ' — ' + JSON.stringify(d))); };
const TODAY = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10), OLD = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
const b = await chromium.launch(), page = await b.newPage(), posts = [];
await page.route('**/*', (r) => { const u = r.request().url();
  if (u.startsWith('file:')) return r.continue();
  if (/\/api\/roster/.test(u) && r.request().method() === 'POST') { posts.push(JSON.parse(r.request().postData())); return r.fulfill({ json: { accepted: true, n: 4 }, headers: { 'Access-Control-Allow-Origin': '*' } }); }
  return r.abort(); });
await page.goto(pathToFileURL(path.join(ROOT, 'Chatterbox_AgentOS_Analytics.html')).href, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => typeof openUploadModal === 'function' && typeof state === 'object');
await page.evaluate(() => { try { sessionStorage.setItem('cbx_token', 't'); } catch (e) { /* file: */ } });

/* the live list: CB9001-9004, all experienced; CB9011-9013 left before it */
const open = (name, rows) => page.evaluate(([n, rs, asOf]) => {
  const raw = (a) => ({ 'Employee Code': a[0], 'Agent Name': 'Agent ' + a[0], 'Team Leader': 'Leader One', Campaign: 'Cuddle', Tenure: a[1], 'Call x': '', 'Sales Force': '', Target: '5', 'Start Date': '' });
  state.facts.AGENT_LIST = ['CB9001', 'CB9002', 'CB9003', 'CB9004'].map((c) => ({ cb_code: c, cb_norm: c, agent_name: 'Agent ' + c, team_leader: 'Leader One', queue: 'Cuddle', tenure: 'EXP' }));
  window.__rosterServed = { as_of: asOf, leavers: ['CB9011', 'CB9012', 'CB9013'] };
  const data = rs.map(raw); closeModal();
  pendingUpload = { srcKey: 'AGENT_LIST', file: new File(['x'], n), parsed: { data, headers: Object.keys(data[0]), textHash: n + Math.random() }, hv: { ok: true, missingReq: [], missing: [], extra: [] }, dupe: null };
  openUploadModal();
}, [name, rows, OLD.slice(0, 8) + '01']);
const st = () => page.evaluate(() => ({ day: !!document.querySelector('#upAsOf'), sure: !!document.querySelector('#upSure'), off: document.querySelector('#confirmLoad').disabled, text: document.querySelector('.modal-h').parentElement.textContent }));
const load = async () => { posts.length = 0; await page.evaluate(() => confirmLoad()); await page.waitForTimeout(150); return posts[0] || null; };
const same = [['CB9001', 'EXP'], ['CB9002', 'EXP'], ['CB9003', 'EXP'], ['CB9005', 'M1']];

await open('Matrix - Agent List.xlsx', same); let s = await st();
ok(s.day && s.off, 'a list with no date in its name asks which day it is for', s);
ok(!s.sure, 'an ordinary list is not called old');
ok(!(await load()), 'and nothing is published until the day is given', posts);
await page.fill('#upAsOf', TODAY); ok(!(await st()).off, 'with the day given it can be loaded');
let p = await load(); ok(p && p.as_of === TODAY, 'it is published under the day the person gave', p && p.as_of);
await open('Matrix - Agent List.xlsx', same); await page.fill('#upAsOf', '2020-01-01'); ok((await st()).off, 'a day before the live list is refused');
await open('Agent List ' + TODAY + '.xlsx', same); s = await st(); ok(!s.off, 'a dated name needs no question', s);
p = await load(); ok(p && p.as_of === TODAY, 'and is published under that date', p && p.as_of);
await open('Agent List ' + TODAY + '.xlsx', [['CB9001', 'M1'], ['CB9002', 'EXP'], ['CB9003', 'EXP']]); s = await st();
ok(s.sure && s.off && /older/i.test(s.text), 'an agent going back to an earlier tenure stops the load', s);
await open('Agent List ' + TODAY + '.xlsx', [...same, ['CB9011', 'EXP'], ['CB9012', 'EXP'], ['CB9013', 'EXP']]); s = await st();
ok(s.sure && s.off, 'three leavers coming back stops it too', s);
ok(!(await load()), 'and it is not published without the confirmation');
await page.check('#upSure'); ok(!(await st()).off, 'ticking the box lets it through'); ok(!!(await load()), 'and then it is published');
/* several files at once: the list still gets its own question, and the other files load either way */
const bulk = () => page.evaluate(() => {
  const list = { 'Employee Code': 'CB9001', 'Agent Name': 'Agent CB9001', 'Team Leader': 'Leader One', Campaign: 'Cuddle', Tenure: 'EXP', 'Call x': '', 'Sales Force': '', Target: '5', 'Start Date': '' };
  closeModal(); state.batches = []; window.__loaded = []; const was = window.__applyWas || (window.__applyWas = applyLoad); applyLoad = (k, ...a) => { window.__loaded.push(k); return k === 'AGENT_LIST' ? was(k, ...a) : { loaded: 1, rejects: 0, batch: {} }; };
  pendingBulk = [{ file: new File(['x'], 'Matrix - Agent List.xlsx'), src: 'AGENT_LIST', parsed: { data: [list], headers: Object.keys(list), textHash: 'b' + Math.random() } },
    { file: new File(['x'], 'qa.csv'), src: 'QA_EVALUATIONS', parsed: { data: [{}], headers: [], textHash: 'q' + Math.random() } }];
  return bulkLoadAll();
});
posts.length = 0; await bulk(); s = await st().catch(() => ({}));
ok(s.day && s.off && !posts.length, 'a list dropped with other files asks for its day too', s);
if (s.day) { await page.fill('#upAsOf', TODAY); await page.evaluate(() => confirmLoad()); await page.waitForTimeout(300); }
ok(posts[0] && posts[0].as_of === TODAY, 'and is published', posts.length);
ok((await page.evaluate(() => window.__loaded.join())) === 'AGENT_LIST,QA_EVALUATIONS', 'then the other files load', await page.evaluate(() => window.__loaded));
posts.length = 0; await bulk(); await page.evaluate(() => [...document.querySelectorAll('.modal-foot .btn')].find((x) => /Cancel|Skip/.test(x.textContent)).click()); await page.waitForTimeout(300);
ok(!posts.length && (await page.evaluate(() => window.__loaded.join())) === 'QA_EVALUATIONS', 'skipping the list loads only the others', await page.evaluate(() => window.__loaded));
await page.evaluate(() => { closeModal(); pendingUpload = { srcKey: 'REFERRALS', file: new File(['x'], 'r.csv'), parsed: { data: [{ a: 1 }], headers: ['a'], textHash: 'r' }, hv: { ok: true, missingReq: [], missing: [], extra: [] }, dupe: null }; openUploadModal(); });
s = await st(); ok(!s.day && !s.off, 'every other upload is unchanged', s);
await b.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exitCode = fail ? 1 : 0;
