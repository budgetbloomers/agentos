#!/usr/bin/env node
/**
 * verify-health-list.mjs — every alert readable, "active since", routine alerts snoozable (spec 078).
 *
 *   node nicks_code/diagnostics/verify-health-list.mjs [--only f|us1|us3]
 *
 *   F   · firstSeen carried across ticks, no write on a quiet tick, SNOOZABLE / NEVER_SNOOZE
 *   US1 · both banners (PULSE + Ops) list every alert in Chromium; the two banner blocks are identical
 *   US3 · snoozeUntil / mergeSnoozes / the snooze route (fake DB), and the Snooze button in both banners
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const H = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'health.mjs')).href);

const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg > 0 ? String(process.argv[onlyArg + 1] || '').toLowerCase() : '';
const want = (s) => !ONLY || ONLY === s;

let pass = 0, fail = 0;
const ok = (c, n, extra) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra !== undefined ? ' — ' + extra : '')); } };
const head = (t) => console.log('\n' + t);
const has = (name) => typeof H[name] !== 'undefined';

/* A fake DB: rows in `rules` keyed by key, every write recorded. Enough of worker/src/db.mjs for the code under test. */
function fakeDB(seed = {}) {
  const rows = new Map(Object.entries(seed).map(([k, v]) => [k, { key: k, value: v.value, updated_at: v.updated_at || '2026-12-01T00:00:00.000Z' }]));
  const writes = [];
  const keyOf = (p) => { const m = /key=eq\.([^&]+)/.exec(p); return m ? decodeURIComponent(m[1]) : null; };
  const verOf = (p) => { const m = /updated_at=eq\.([^&]+)/.exec(p); return m ? decodeURIComponent(m[1]) : null; };
  return {
    rows, writes,
    select: async (p) => {
      if (!p.startsWith('rules?')) return [];
      const m = /key=in\.\(([^)]*)\)/.exec(p);
      if (m) return decodeURIComponent(m[1]).split(',').map((k) => rows.get(k)).filter(Boolean);
      const k = keyOf(p); return k && rows.has(k) ? [rows.get(k)] : [];
    },
    insert: async (table, list, upsert) => {
      for (const r of list) {
        if (!upsert && rows.has(r.key)) { const e = new Error('duplicate key'); e.status = 409; throw e; }
        rows.set(r.key, { key: r.key, value: r.value, updated_at: r.updated_at }); writes.push({ op: 'insert', key: r.key });
      }
      return null;
    },
    updateReturning: async (p, patch) => {
      const k = keyOf(p), v = verOf(p), row = rows.get(k);
      if (!row || (v && row.updated_at !== v)) return [];
      const next = { ...row, ...patch }; rows.set(k, next); writes.push({ op: 'update', key: k }); return [next];
    },
    rpc: async () => null,
    storageGet: async () => null,
  };
}
const data = (row) => JSON.parse(row.value.data);

/* ───────────────────────────── F ───────────────────────────── */
if (want('f')) {
  head('F · FIRST SEEN, QUIET TICKS, WHICH ALERTS CAN BE SNOOZED');
  ok(has('carryFirstSeen'), 'carryFirstSeen is exported');
  if (has('carryFirstSeen')) {
    const prev = [{ id: 'a', firstSeen: '2026-12-01T08:00:00.000Z' }, { id: 'b' }];
    const cur = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const out = H.carryFirstSeen(prev, cur, '2026-12-07T10:00:00.000Z');
    ok(out[0].firstSeen === '2026-12-01T08:00:00.000Z', 'an alert still active keeps its first-seen time');
    ok(out[1].firstSeen === '2026-12-07T10:00:00.000Z', 'a pre-078 alert with no firstSeen gets now');
    ok(out[2].firstSeen === '2026-12-07T10:00:00.000Z', 'a new alert gets now');
    const back = H.carryFirstSeen([{ id: 'x', firstSeen: '2026-12-02T00:00:00.000Z' }], [], '2026-12-03T00:00:00.000Z');
    const again = H.carryFirstSeen(back, [{ id: 'x' }], '2026-12-04T00:00:00.000Z');
    ok(back.length === 0 && again[0].firstSeen === '2026-12-04T00:00:00.000Z', 'an alert that cleared and returned restarts its clock');
    ok(cur[0].firstSeen === undefined, 'the input alerts are not mutated');
  }

  ok(has('SNOOZABLE') && has('NEVER_SNOOZE'), 'SNOOZABLE and NEVER_SNOOZE are exported');
  if (has('SNOOZABLE') && has('NEVER_SNOOZE')) {
    const both = [...H.SNOOZABLE].filter((id) => H.NEVER_SNOOZE.has(id));
    ok(both.length === 0, 'the two lists are disjoint', both.join(','));
    for (const id of ['uploads-not-persisting', 'saves-failing', 'runner-silent', 'verification-failed'])
      ok(H.NEVER_SNOOZE.has(id) && !H.isSnoozable(id), 'outage alert ' + id + ' can never be snoozed');
    ok(H.isSnoozable('source-stale') && H.isSnoozable('vt-budget-missing'), 'routine alerts can be snoozed');
    ok(!H.isSnoozable('an-alert-nobody-decided-about'), 'an id on neither list cannot be snoozed (fail closed)');
    const src = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'health.mjs'), 'utf8') + fs.readFileSync(path.join(ROOT, 'worker', 'src', 'vt-health.mjs'), 'utf8');
    const raised = new Set([...src.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]));
    const unknown = [...H.SNOOZABLE, ...H.NEVER_SNOOZE].filter((id) => !raised.has(id));
    ok(unknown.length === 0, 'every listed id is one the code can raise', unknown.join(','));
  }

  /* the cron itself, against a fake DB: first tick writes, an unchanged tick writes nothing */
  const db = fakeDB();
  await H.runHealthChecks(db, {});
  const firstWrites = db.writes.filter((w) => w.key === H.ALERTS_KEY).length;
  const stored = db.rows.get(H.ALERTS_KEY);
  ok(firstWrites === 1 && stored, 'the first tick writes kv:health-alerts once');
  const alerts1 = stored ? data(stored).alerts : [];
  ok(alerts1.length > 0, 'the empty fixture raises at least one alert to test with', alerts1.length);
  ok(alerts1.every((a) => typeof a.firstSeen === 'string' && !isNaN(Date.parse(a.firstSeen))), 'every stored alert carries firstSeen');
  ok(alerts1.every((a) => typeof a.snoozable === 'boolean'), 'every stored alert carries snoozable');
  ok(stored && Object.keys(data(stored)).sort().join() === 'alerts,cadence,checked_at', 'the stored envelope is unchanged: {alerts, checked_at, cadence}');
  await H.runHealthChecks(db, {});
  ok(db.writes.filter((w) => w.key === H.ALERTS_KEY).length === 1, 'an unchanged tick writes NOTHING (firstSeen never forces a write)');
}

/* ───────────────────────────── US3 (pure + route) ───────────────────────────── */
if (want('us3')) {
  head('US3 · SNOOZE UNTIL SAST MIDNIGHT, MERGE, AND THE ROUTE');
  ok(has('snoozeUntil') && has('mergeSnoozes') && has('snoozeRoute') && H.SNOOZES_KEY === 'kv:health-snoozes', 'snoozeUntil, mergeSnoozes, snoozeRoute and SNOOZES_KEY exist');
  if (has('snoozeUntil')) {
    ok(H.snoozeUntil(Date.parse('2026-12-07T21:30:00Z')) === '2026-12-07T21:59:59.000Z', '23:30 SAST → 23:59:59 SAST the same day');
    ok(H.snoozeUntil(Date.parse('2026-12-07T22:10:00Z')) === '2026-12-08T21:59:59.000Z', '00:10 SAST → the end of THAT SAST day');
    ok(H.snoozeUntil(Date.parse('2026-12-07T06:00:00Z')) === '2026-12-07T21:59:59.000Z', '08:00 SAST → 23:59:59 SAST');
  }
  if (has('mergeSnoozes')) {
    const now = Date.parse('2026-12-07T10:00:00Z');
    const alerts = [{ id: 'source-stale', snoozable: true }, { id: 'saves-failing', snoozable: false }, { id: 'vt-upload-gap', snoozable: true }];
    const sn = { 'source-stale': { by: 'aarav', at: '2026-12-07T09:00:00Z', until: '2026-12-07T21:59:59.000Z' },
      'saves-failing': { by: 'aarav', at: '2026-12-07T09:00:00Z', until: '2026-12-07T21:59:59.000Z' },
      'vt-upload-gap': { by: 'nick', at: '2026-12-06T09:00:00Z', until: '2026-12-06T21:59:59.000Z' } };
    const m = H.mergeSnoozes(alerts, sn, now);
    ok(m[0].snoozed && m[0].snoozed.by === 'aarav' && m[0].snoozed.until === '2026-12-07T21:59:59.000Z', 'an unexpired snooze is attached as {by, until}');
    ok(!m[1].snoozed, 'a snooze on an outage alert is ignored');
    ok(!m[2].snoozed, 'an expired snooze is ignored');
    ok(H.mergeSnoozes(alerts, null, now).every((a) => !a.snoozed), 'no snoozes row → nothing snoozed');
  }
  if (has('snoozeRoute')) {
    const now = Date.parse('2026-12-07T10:00:00Z');
    const rec = { username: 'aarav' }, other = { username: 'cb123' };
    let db = fakeDB();
    let r = await H.snoozeRoute(db, other, { id: 'source-stale' }, now);
    ok(r.status === 403 && db.writes.length === 0, 'a non-recipient is refused (403) and nothing is written', r.status);
    r = await H.snoozeRoute(db, rec, {}, now);
    ok(r.status === 400, 'no id → 400', r.status);
    r = await H.snoozeRoute(db, rec, { id: 'Not An Id!' }, now);
    ok(r.status === 400, 'a malformed id → 400', r.status);
    for (const id of ['saves-failing', 'runner-silent', 'an-unknown-alert']) {
      r = await H.snoozeRoute(db, rec, { id }, now);
      ok(r.status === 409 && /cannot be snoozed/.test(r.body.error || ''), id + ' → 409 "cannot be snoozed"', r.status + ' ' + JSON.stringify(r.body));
    }
    r = await H.snoozeRoute(db, rec, { id: 'source-stale', by: 'someone-else' }, now);
    const s1 = r.body.snoozes && r.body.snoozes['source-stale'];
    ok(r.status === 200 && s1 && s1.by === 'aarav' && s1.until === '2026-12-07T21:59:59.000Z', 'a snooze is stored with `by` from the SESSION, until SAST midnight', JSON.stringify(r.body));
    ok(db.rows.has('kv:health-snoozes'), 'it lives in kv:health-snoozes');
    r = await H.snoozeRoute(db, { username: 'Nick' }, { id: 'vt-upload-gap' }, now + 60000);
    ok(r.status === 200 && Object.keys(r.body.snoozes).length === 2, 'a second recipient adds to the SAME shared row');
    r = await H.snoozeRoute(db, rec, { id: 'source-stale', undo: true }, now + 120000);
    ok(r.status === 200 && !r.body.snoozes['source-stale'] && r.body.snoozes['vt-upload-gap'], 'undo clears only that alert');
    /* expired entries are pruned on the next write */
    r = await H.snoozeRoute(db, rec, { id: 'coaching-stale' }, Date.parse('2026-12-08T08:00:00Z'));
    ok(r.status === 200 && !r.body.snoozes['vt-upload-gap'] && r.body.snoozes['coaching-stale'], 'yesterday\'s snooze is pruned on the next write');
    /* compare-and-set: the row changes between the read and the write */
    db = fakeDB({ 'kv:health-snoozes': { value: { data: '{}' }, updated_at: '2026-12-07T09:00:00.000Z' } });
    const realUpd = db.updateReturning;
    db.updateReturning = async (p, patch) => { db.rows.get('kv:health-snoozes').updated_at = '2026-12-07T09:59:00.000Z'; return realUpd(p, patch); };
    r = await H.snoozeRoute(db, rec, { id: 'source-stale' }, now);
    ok(r.status === 409 && r.body.error === 'changed' && r.body.snoozes, 'a lost compare-and-set → 409 {error:"changed", snoozes}', r.status + ' ' + JSON.stringify(r.body));
  }
}

/* ───────────────────────────── banners (US1 + US3) ───────────────────────────── */
const PULSE = path.join(ROOT, 'nicks_code', 'index.html');
const OPS = path.join(ROOT, 'Chatterbox_AgentOS_Analytics.html');
const BEGIN = '/* HEALTH-BANNER BEGIN (spec 078) */', END = '/* HEALTH-BANNER END */';
/* line endings are normalised: PULSE is saved with CRLF and Ops with LF, and that difference is the editor's, not the code's */
const block = (file) => { const s = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); const a = s.indexOf(BEGIN), b = s.indexOf(END); return a >= 0 && b > a ? s.slice(a, b + END.length) : null; };

if (want('us1') || want('us3')) {
  head('US1 · ONE BANNER BLOCK, BOTH APPS');
  const bp = block(PULSE), bo = block(OPS);
  ok(bp, 'PULSE carries the HEALTH-BANNER block');
  ok(bo, 'Ops carries the HEALTH-BANNER block');
  ok(bp && bo && bp === bo, 'the two blocks are identical apart from line endings (no drift)');
  for (const [label, f] of [['PULSE', PULSE], ['Ops', OPS]]) {
    const s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    ok((s.match(/HEALTH-BANNER BEGIN/g) || []).length === 1, label + ' has exactly one block');
    ok(!/function __healthPoll\(\)/.test(s.replace(bp || '\u0000', '')), label + ' has no second (old) banner outside the block');
  }
  const sitePulse = path.join(ROOT, 'site', 'pulse', 'index.html'), siteOps = path.join(ROOT, 'site', 'index.html');
  if (fs.existsSync(sitePulse) && fs.existsSync(siteOps)) {
    const fresh = (src, out) => fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs;
    if (fresh(PULSE, sitePulse) && fresh(OPS, siteOps)) {
      ok((fs.readFileSync(sitePulse, 'utf8').match(/HEALTH-BANNER BEGIN/g) || []).length === 1, 'the built site/pulse carries the block once');
      ok((fs.readFileSync(siteOps, 'utf8').match(/HEALTH-BANNER BEGIN/g) || []).length === 1, 'the built site/index carries the block once');
    } else console.log('  note the built site/ is older than its source — run node tools/prepare-site.js to check the build');
  }

  /* the block in a real browser, inside a bare page, against a stubbed Worker */
  let chromium = null;
  try { ({ chromium } = await import('playwright')); } catch (e) { try { const { createRequire } = await import('node:module'); ({ chromium } = createRequire(import.meta.url)('playwright')); } catch (e2) { /* not installed: the check below reports it */ } }
  if (!chromium) ok(false, 'Playwright is available for the banner checks');
  else if (bp) {
    const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(() => chromium.launch());   // the cloud container's browser, else Playwright's own
    const NOW = Date.parse('2026-12-07T10:00:00Z');
    const feed = {
      alerts: [
        { id: 'source-stale', severity: 'warning', message: 'Data is behind: <b>QA</b>', since: 'x', firstSeen: '2026-12-04T10:00:00.000Z', snoozable: true },
        { id: 'saves-failing', severity: 'critical', message: 'Saves are being refused', since: 'x', firstSeen: '2026-12-07T09:30:00.000Z', snoozable: false },
        { id: 'vt-upload-gap', severity: 'warning', message: 'No VT file since Friday', since: 'x', snoozable: true },
      ], checked_at: '2026-12-07T10:00:00.000Z', cadence: [] };
    const page = async (f, opts = {}) => {
      const p = await browser.newPage({ viewport: { width: opts.width || 1200, height: 800 } });
      const posts = [];
      const HOST = 'https://chatterbox-agentos-api.chatterbox-agentos.workers.dev';
      /* the test page is served FROM the Worker's origin, so the banner's absolute fetches are same-origin and need no CORS */
      await p.route((u) => u.origin === HOST, async (r) => {
        const req = r.request(), u = new URL(req.url());
        if (u.pathname === '/__test') return r.fulfill({ status: 200, contentType: 'text/html', body:
          '<!DOCTYPE html><html><body><div id="content" style="height:2000px">page</div><script>' +
          'Date.now=function(){return ' + NOW + '};sessionStorage.setItem("cbx_token","t");' +
          'window.setTimeout=function(f,ms){return 0};window.setInterval=function(){return 0};' +
          bp + '</script></body></html>' });
        if (u.pathname === '/api/kv' && u.searchParams.get('key') === 'health-alerts')
          return opts.error ? r.abort() : r.fulfill({ status: 200, contentType: 'text/plain', body: JSON.stringify(opts.feed || feed) });
        if (u.pathname === '/api/health/snooze') {
          posts.push({ method: req.method(), headers: req.headers(), body: req.postDataJSON() });
          if (opts.refuse) return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'This alert cannot be snoozed: test refusal.' }) });
          const sn = { [req.postDataJSON().id]: { by: 'aarav', at: '2026-12-07T10:00:00Z', until: '2026-12-07T21:59:59.000Z' } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, snoozes: sn }) });
        }
        return r.fulfill({ status: 404, body: '' });
      });
      await p.goto(HOST + '/__test');
      await p.evaluate(() => window.__healthPoll());
      await p.waitForTimeout(150);
      return { p, posts };
    };
    for (const [label] of [['PULSE+Ops (identical block)']]) {
      const { p } = await page(PULSE);
      const st = await p.evaluate(() => { const el = document.getElementById('cbxHealth'); return el ? { text: el.textContent, bg: el.style.background, pad: document.body.style.paddingBottom, h: el.offsetHeight } : null; });
      ok(st && /Saves are being refused/.test(st.text), label + ': the headline is the first CRITICAL alert', st && st.text);
      ok(st && /\(\+2 more\)/.test(st.text), label + ': the headline still counts the rest');
      ok(st && /127, 29, 29|#7f1d1d/i.test(st.bg), label + ': red while a critical alert is active', st && st.bg);
      ok(st && parseInt(st.pad, 10) >= st.h, label + ': the page reserves the banner height (25 Nov rule)');
      await p.click('#cbxHealth');
      const rows = await p.$$eval('#cbxHealthList [data-alert]', (els) => els.map((e) => ({ id: e.getAttribute('data-alert'), text: e.textContent })));
      ok(rows.length === 3, label + ': clicking the banner lists EVERY alert', rows.length);
      ok(rows[0] && rows[0].id === 'saves-failing', label + ': critical alerts are listed first');
      const ss = rows.find((r) => r.id === 'source-stale');
      ok(ss && /active since 2026-12-04 12:00 SAST/.test(ss.text) && /3 days/.test(ss.text), label + ': a row shows "active since" in SAST with its duration', ss && ss.text);
      const vg = rows.find((r) => r.id === 'vt-upload-gap');
      ok(vg && /since unknown/.test(vg.text), label + ': no firstSeen reads "since unknown", never "now"', vg && vg.text);
      ok(ss && /<b>QA<\/b>/.test(ss.text), label + ': messages are painted as text, never HTML');
      ok(rows.every((r) => /warning|critical/i.test(r.text)), label + ': every row names its severity');
      await p.close();
    }
    { const { p } = await page(PULSE, { feed: { alerts: [], cadence: [] } });
      ok(await p.evaluate(() => !document.getElementById('cbxHealth')), 'no alerts → no banner'); await p.close(); }
    { const { p } = await page(PULSE, { error: true });
      ok(await p.evaluate(() => !document.getElementById('cbxHealth')), 'feed unreachable → no banner and no popup'); await p.close(); }
    { const { p } = await page(PULSE, { width: 360 });
      await p.click('#cbxHealth');
      const sc = await p.evaluate(() => { const l = document.getElementById('cbxHealthList'); return l ? l.scrollWidth <= l.clientWidth + 1 : false; });
      ok(sc, 'on a 360 px phone the list needs no horizontal scrolling'); await p.close(); }

    if (want('us3')) {
      head('US3 · SNOOZE IN THE BANNER');
      const snoozedFeed = JSON.parse(JSON.stringify(feed));
      snoozedFeed.alerts[1].snoozed = null;
      snoozedFeed.alerts = snoozedFeed.alerts.filter((a) => a.id !== 'saves-failing');
      snoozedFeed.alerts[0].snoozed = { by: 'nick', until: '2026-12-07T21:59:59.000Z' };
      { const { p } = await page(PULSE, { feed: snoozedFeed });
        const st = await p.evaluate(() => document.getElementById('cbxHealth').textContent);
        ok(/No VT file since Friday/.test(st), 'the headline skips a snoozed alert', st);
        await p.click('#cbxHealth');
        const row = await p.$eval('#cbxHealthList [data-alert="source-stale"]', (e) => ({ text: e.textContent, op: getComputedStyle(e).opacity }));
        ok(/snoozed by nick until 23:59 SAST/i.test(row.text) && Number(row.op) < 1, 'a snoozed row is greyed with "snoozed by … until …"', JSON.stringify(row));
        ok(/Unsnooze/.test(row.text), 'a snoozed row offers Unsnooze');
        await p.close(); }
      { const allSnoozed = { alerts: [{ id: 'source-stale', severity: 'warning', message: 'late', firstSeen: '2026-12-07T08:00:00.000Z', snoozable: true, snoozed: { by: 'aarav', until: '2026-12-07T21:59:59.000Z' } }], cadence: [] };
        const { p } = await page(PULSE, { feed: allSnoozed });
        const st = await p.evaluate(() => { const el = document.getElementById('cbxHealth'); return { t: el.textContent, bg: el.style.background }; });
        ok(/1 snoozed/.test(st.t) && !/127, 29, 29|#7f1d1d/i.test(st.bg), 'all snoozed → amber "1 snoozed"', JSON.stringify(st));
        await p.close(); }
      { const { p, posts } = await page(PULSE);
        await p.click('#cbxHealth');
        const outage = await p.$eval('#cbxHealthList [data-alert="saves-failing"]', (e) => e.textContent);
        ok(!/Snooze/.test(outage), 'an outage alert has no Snooze button');
        await p.click('#cbxHealthList [data-alert="source-stale"] button');
        await p.waitForTimeout(150);
        ok(posts.length === 1 && posts[0].method === 'POST' && posts[0].body.id === 'source-stale' && !posts[0].body.by, 'Snooze POSTs {id} (never a `by`)', JSON.stringify(posts[0] && posts[0].body));
        const hk = posts[0] ? Object.keys(posts[0].headers).filter((k) => !/^(content-type|authorization|x-cbx-client|accept|user-agent|referer|origin|sec-|content-length)/i.test(k)) : ['?'];
        ok(hk.length === 0, 'no header beyond Content-Type / Authorization / X-Cbx-Client (CORS allow-list unchanged)', hk.join(','));
        ok(posts[0] && posts[0].headers['x-cbx-client'] === 'v5', 'the snooze carries X-Cbx-Client: v5');
        const row = await p.$eval('#cbxHealthList [data-alert="source-stale"]', (e) => e.textContent);
        ok(/snoozed by aarav/.test(row), 'after a snooze the row repaints from the stored state', row);
        await p.close(); }
      { const { p } = await page(PULSE, { refuse: true });
        await p.click('#cbxHealth');
        await p.click('#cbxHealthList [data-alert="source-stale"] button');
        await p.waitForTimeout(150);
        const row = await p.$eval('#cbxHealthList [data-alert="source-stale"]', (e) => e.textContent);
        ok(/test refusal/.test(row), 'a refused snooze shows the Worker\'s own words in the row', row);
        await p.close(); }
    }
    await browser.close();
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
