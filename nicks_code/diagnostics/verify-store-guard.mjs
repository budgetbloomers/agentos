/* THE SERVER'S HALF OF SPEC KIT 086 (2026-12-22): a save that has lost most of the VAS store is refused and raised (R9), and
 * figures that suddenly cover fewer sales days are held while agents keep the last complete ones (R12). Drives the real
 * Worker module, the real rules, health and portal code against a stubbed Supabase. Fictional data; nothing leaves the machine. */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (x !== undefined ? '  — ' + JSON.stringify(x).slice(0, 300) : '')); } };

const log = console.log; console.log = (...a) => { if (!(a[0] && a[0].ev === 'cbx_heavy')) log(...a); };   // the Worker's own request log
const rules = {}, store = {}; let beforePatch = null;
const USER = { username: 'uploader', full_name: 'Up Loader', role: 'admin', apps: null, tabs: null, active: true, cb: null, team: null, hub_ids: null, must_change_password: false };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const buf = async (b) => (b == null ? Buffer.alloc(0) : typeof b === 'string' ? Buffer.from(b) : Buffer.from(await new Response(b).arrayBuffer()));
globalThis.fetch = async (u, o = {}) => {
  const url = String(u), m = (o.method || 'GET').toUpperCase();
  if (url.includes('/rest/v1/app_sessions')) return J([{ user_id: 'u1', expires_at: '2099-01-01T00:00:00Z', scope: 'full', app_users: USER }]);
  if (url.includes('/rest/v1/rules')) {
    const k = decodeURIComponent((/key=eq\.([^&]+)/.exec(url) || [])[1] || ''), list = decodeURIComponent((/key=in\.([^&]+)/.exec(url) || [])[1] || '').replace(/[()]/g, '').split(',').filter(Boolean);
    if (m === 'GET') return J((list.length ? list : [k]).filter((x) => rules[x]).map((x) => ({ key: x, ...rules[x] })));
    if (m === 'POST') { for (const r of JSON.parse(o.body)) rules[r.key] = { value: r.value, updated_at: r.updated_at }; return J([]); }
    if (m === 'PATCH') { if (beforePatch) { const f = beforePatch; beforePatch = null; f(); }
      const want = new URL(url).searchParams, row = rules[k] || {}, was = (row.value || {}).updated_at;   // PostgREST: a filter that does not match writes nothing
      if (want.has('updated_at') && want.get('updated_at') !== 'eq.' + row.updated_at) return J([]);
      if (want.has('value->>updated_at') && want.get('value->>updated_at') !== (was ? 'eq.' + was : 'is.null')) return J([]);
      if (!rules[k]) return J([]); Object.assign(rules[k], JSON.parse(o.body)); return J([{ key: k }]); }
    if (m === 'DELETE') { delete rules[k]; return J([]); }
  }
  if (url.includes('/rest/v1/')) return J([]);
  const i = url.indexOf('/storage/v1/object/');
  if (i > 0) { const p = decodeURIComponent(url.slice(i + 19)); if (m === 'POST') { store[p] = await buf(o.body); return J({ Key: p }); } return store[p] ? new Response(store[p]) : J({}, 404); }
  return J({}, 404);
};
const worker = (await imp('worker/src/index.mjs')).default, rulesMod = await imp('worker/src/rules.mjs'), health = await imp('worker/src/health.mjs'), portal = await imp('worker/src/portal.mjs');
const ENV = { SUPABASE_URL: 'http://stub.local', SUPABASE_SECRET_KEY: 'k' };
const post = async (q, body) => { const bg = []; const r = await worker.fetch(new Request('https://api.test/api/kv?key=' + q, { method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'text/plain', 'X-Cbx-Client': 'v5' }, body }), ENV, { waitUntil: (p) => bg.push(p) });
  await Promise.allSettled(bg); return { s: r.status, t: await r.text() }; };
const J0 = (r) => { const v = r && r.value; return v && typeof v.data === 'string' ? JSON.parse(v.data) : v; };

console.log('\nA · a save that lost most of the store (R9)');
const state = (kb) => JSON.stringify({ _rev: 1, files: [{ name: 'a' }], sales: { pad: 'x'.repeat(kb * 1024) } });
const save = (kb, more = '') => { const b = state(kb), gz = zlib.gzipSync(b); return post(`vas-state&files=1&size=${Buffer.byteLength(b)}&gz=${gz.length}${more}`, gz); };
ok((await save(2000)).s === 200, 'the first save lands'); const kept = store['raw/kv/vas-state'];
{ const r = await save(350);
  ok(r.s === 409 && /shrink_blocked/.test(r.t) && store['raw/kv/vas-state'] === kept, 'a save of 17% (22 December) is refused and the store is untouched', r);
  ok(/reload/i.test(r.t), 'in words the uploader can act on', r.t);
  const rec = J0(rules['kv:vas-shrink-refused']); ok(rec && rec.by === 'uploader' && rec.to < rec.from, 'the refusal is recorded', rec); }
{ const now = Date.now(), rec = { at: new Date(now - 6e4).toISOString(), by: 'uploader', from: 36500000, to: 6300000 };
  const ids = (x) => health.evaluateFreshness({ now, vasAt: new Date(now - 36e5).toISOString(), ...x }).filter((a) => a.id === 'vas-save-refused');
  const a = ids({ shrinkRefused: rec })[0]; ok(a && a.severity === 'critical' && /uploader/.test(a.message), 'a critical alert names who and what', a);
  ok(!health.isSnoozable('vas-save-refused'), 'it cannot be snoozed');
  ok(!ids({ shrinkRefused: rec, vasAt: new Date(now).toISOString() }).length && !ids({ shrinkRefused: { ...rec, at: new Date(now - 30 * 36e5).toISOString() } }).length, 'it clears on the next good save, or after a day'); }
ok((await save(1300)).s === 200, 'a normal morning save of 65% still lands (1 October)');
ok((await save(300, '&force=1')).s === 200, 'a deliberate clear (Danger zone) still works');

console.log('\nB · figures covering fewer sales days (R12)');
const month = new Date(Date.now() + 2 * 36e5).toISOString().slice(0, 7), end = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10);
const digest = (n, sales = n, stamp = '2026-01-01T0' + (n % 10) + ':00:00Z') => ({ v: 1, updatedAt: stamp, period: { from: month + '-01', to: end }, dates: [], agents: [{ code: 'CB9101', name: 'Test Agent', campaign: 'Courtesy', tl: 'Lead', sales, gwpEx: sales * 90, pctT: 1, act: n,
  days: Array.from({ length: n }, (_, i) => ({ d: month + '-' + String(i + 1).padStart(2, '0'), s: 1 })).concat([{ d: month + '-28', s: 0 }]) }], notCovered: [] });
const pub = (d, key = 'agent-digest') => post(key, JSON.stringify(d)); const live = () => JSON.parse(store['raw/kv/agent-digest']), ptr = () => rules['kv:agent-digest'].value;
ok(typeof rulesMod.digestSalesDays === 'function' && rulesMod.digestSalesDays(digest(6)) === 6, 'a day counts when somebody sold on it');
ok((await pub(digest(14))).s === 200 && ptr().days === 14, 'the live figures record the days they cover', ptr());
{ const r = await pub(digest(6)); ok(r.s === 409 && /partial_month/.test(r.t) && live().agents[0].sales === 14, 'from 14 days to 6: refused, the 14-day figures stay', r);
  ok(ptr().held && ptr().held.days === 6 && ptr().held.live === 14, 'the hold is recorded', ptr()); }
{ const r = await pub({ period: { from: month + '-01', to: end }, agents: {}, teams: {} }, 'agent-reports-variance'); ok(r.s === 409, 'the team leader reports wait with them', r); }
{ const DB = { select: async (q) => { const k = decodeURIComponent((/key=eq\.([^&]+)/.exec(q) || [])[1] || ''); return rules[k] ? [{ key: k, ...rules[k] }] : []; }, storageGet: async (b, p) => (store[b + '/' + p] || '').toString() };
  globalThis.__digestCaches = {}; const d = await portal.loadDigest(DB, null); ok(d && d.held && d.held.at, 'agents are told: the hold travels with the figures', d && d.held);
  const at = ptr().held.at, a = health.evaluateFreshness({ now: Date.now(), digestHeld: { at, days: 6, live: 14 } }).find((x) => x.id === 'agent-digest-held'); ok(a && /14/.test(a.message) && /6/.test(a.message), 'an alert is raised', a); }
{ const r = await pub(digest(6), 'agent-digest-' + month); ok(r.s === 409 && !store['raw/kv/agent-digest-' + month], 'the month\'s own copy waits too', r); }
ok((await pub(digest(6), 'agent-digest-2025-01')).s === 200, 'another month\'s copy does not');
ok((await pub(digest(13))).s === 200, 'one day fewer is allowed (a quiet day\'s only sale can cancel)');
ok(!ptr().held, 'and the hold ends with the next figures that land', ptr()); await pub(digest(14));
{ const p = { ...ptr() }; delete p.days; rules['kv:agent-digest'].value = p; globalThis.__digestCaches = {}; ok((await pub(digest(6))).s === 409, 'a live copy from before this rule is measured from its own figures'); }
{ await pub(digest(14)); const full = { store: 'raw/kv/agent-digest', period: month + '-01', days: 16, updated_at: 'tool-run' };
  beforePatch = () => { rules['kv:agent-digest'].value = full; };   // the scheduled job lands complete figures while this refusal is being recorded
  await pub(digest(6)); ok(ptr() === full, 'a hold never lands on top of newer figures', ptr()); }
ok((await pub(digest(16))).s === 200 && live().agents[0].sales === 16, 'fuller figures always land');

console.log('\nC · the scheduled job and the page use the same rule');
const tool = fs.readFileSync(path.join(ROOT, 'tools/digest-republish.mjs'), 'utf8'), page = fs.readFileSync(path.join(ROOT, 'agent/index.html'), 'utf8');
ok(/digestSalesDays/.test(tool) && /coversFewerDays/.test(tool) && /rules\.mjs/.test(tool), 'tools/digest-republish.mjs asks rules.mjs, never its own copy');
ok(tool.indexOf('jobs.sort(') > 0 && tool.indexOf('jobs.sort(') < tool.indexOf('for (const [mk, body] of jobs) {\n  if (!mk)'.replace('\n', tool.includes('\r\n') ? '\r\n' : '\n')), 'the tool decides the live month first, so its own copy can wait');
ok(/D\.held/.test(page) && /update in progress/i.test(page), 'the agent page says an update is in progress');
const lt = fs.readFileSync(path.join(ROOT, 'tools/publish-agent-list.mjs'), 'utf8');
ok(/APPLY && !asOf/.test(lt) && !/asOf = [^;]*new Date/.test(lt), 'the command-line list publish never assumes today');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
