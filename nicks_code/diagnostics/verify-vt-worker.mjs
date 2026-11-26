#!/usr/bin/env node
/* verify-vt-worker.mjs — THE WORKER'S VT ROUTES, INTAKE HALF (Spec Kit 071, Phase C task C4; the portal half is Phase E).
 *
 * Drives the REAL Worker module (worker/src/index.mjs → vt.mjs) in-process against a stubbed Supabase that behaves like
 * PostgREST where it matters (an RPC that raises answers 400 with the message; 50 subrequests per invocation, as the
 * FREE plan). Nothing leaves the machine. Proves:
 *   W1  every /api/vt/* route answers only a staff session holding the Upload Station grant (canUpload); a portal role,
 *       a scoped session, a viewer without the grant and an outdated tab (writes) are refused — and reach no RPC
 *   W2  GET/POST /api/vt/book stream vt_book's body untouched (byte-identical), with p_from / p_also passed through
 *   W3  begin/stage/commit/abandon pass the body through; begin's uploaded-by is the SESSION user, never the client's
 *   W3b the session uploader is appended to stage/commit/abandon as the LAST key (a client p_user is overridden); a body
 *       that is not a JSON object is refused (review S-M3)
 *   W4  stage is capped at 512 KB, the book read at 256 KB, the other bodies at 64 KB (413); a body without a numeric
 *       length is refused (411); a body longer than it declared is counted and stopped at the cap (review S-M1, S-L2)
 *   W5  commit's version_conflict → 409 {error:'version_conflict'}; the opening-book-first refusal → 409 in words;
 *       every named refusal → 409 {error:code}; a check violation → 409 bad_row; any other RPC failure → 502 with a
 *       short stable code, the database's words only in the Worker log (review S-L1); begin busy → 409 (review D-H2)
 *   W6  GET /api/vt/uploads (≤ 100, newest first) and GET /api/vt/roster?on= (a date, else 400)
 *   W7  the four write routes are in GATED_WRITES; vt routes are not on the portal allow-list
 *   W8  CPU: handing a 0.6 MB and a 4 MB book to the browser costs the Worker well under the 10 ms FREE-plan budget,
 *       because nothing is parsed; a 480 KB stage call likewise; every route uses one subrequest beyond the session
 *
 *   node nicks_code/diagnostics/verify-vt-worker.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
process.env.TZ = 'UTC';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m + (d !== undefined ? ' — ' + d : '')); } };
const head = (t) => console.log('\n' + t);
const done = () => { console.log(`\n==== ${pass} passed, ${fail} failed ====`); process.exit(fail ? 1 : 0); };
const VT = path.join(ROOT, 'worker', 'src', 'vt.mjs');
ok(fs.existsSync(VT), 'worker/src/vt.mjs exists');
if (!fs.existsSync(VT)) done();
const ERRS = []; const err0 = console.error; console.error = (...a) => { ERRS.push(a.map(String).join(' ')); };
/* the router logs one cbx_heavy object per heavy request (Workers Logs); keep this suite's output to its checks */
const log0 = console.log; console.log = (...a) => { if (a.length === 1 && a[0] && typeof a[0] === 'object' && a[0].ev === 'cbx_heavy') return; log0(...a); };
const imp = (rel) => import(pathToFileURL(path.join(ROOT, 'worker', 'src', rel)).href);
const worker = (await imp('index.mjs')).default;
const vt = await imp('vt.mjs');
const INDEX = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'index.mjs'), 'utf8');
const PORTAL = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'portal.mjs'), 'utf8');

/* ── the stubbed Supabase ── */
const ENV = { SUPABASE_URL: 'http://stub.local', SUPABASE_SECRET_KEY: 'k' };
let BOOK_BYTES = { src: null, b: null };
let SESSION = null, sub = 0, rpcs = [], RPC_ANSWER = {}, BOOK_BODY = '{"rev":0,"cases":[],"events":[]}';
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
globalThis.fetch = async (u, o = {}) => {
  if (++sub > 50) throw new Error('Too many subrequests.');
  const url = new URL(String(u)), p = url.pathname, method = (o.method || 'GET').toUpperCase();
  if (p === '/rest/v1/app_sessions') return J(SESSION ? [SESSION] : []);
  if (p === '/rest/v1/kv_write_log' || p === '/rest/v1/usage_events') return J([]);
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = p.slice('/rest/v1/rpc/'.length);
    const body = o.body == null ? '' : typeof o.body === 'string' ? o.body : await new Response(o.body).text();
    rpcs.push({ fn, body });
    /* the database's bytes are encoded once, as PostgREST's would arrive: only the Worker's handling is measured */
    if (fn === 'vt_book') { if (BOOK_BYTES.src !== BOOK_BODY) BOOK_BYTES = { src: BOOK_BODY, b: new TextEncoder().encode(BOOK_BODY) };
      return new Response(BOOK_BYTES.b, { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    const a = RPC_ANSWER[fn];
    if (a && a.status) return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'Content-Type': 'application/json' } });
    return J(a || { ok: true, fn });
  }
  if (p === '/rest/v1/vt_uploads') { rpcs.push({ fn: 'select vt_uploads', body: url.search }); return J([{ id: 2, sha256: 'b'.repeat(64), kind: 'bi_fitted', state: 'committed' }]); }
  return new Response('', { status: 404 });
};
const userRow = (o = {}) => ({ user_id: 'u1', expires_at: '2099-01-01T00:00:00Z', scope: 'full',
  app_users: { username: 'uploader', full_name: 'Up Loader', role: 'exec', apps: ['vas'], tabs: { vas: ['data'] }, pii_unmask: false, active: true, cb: null, team: null, hub_ids: null, must_change_password: false, ...o } });
const ctx = { waitUntil: () => {} };
const call = async (method, pq, body, headers = {}) => {
  sub = 0; rpcs = [];
  const h = { Authorization: 'Bearer t', 'X-Cbx-Client': 'v5', ...headers };
  const init = { method, headers: h };
  if (body != null) { init.body = body; if (!('content-length' in headers)) h['Content-Length'] = String(Buffer.byteLength(body)); h['Content-Type'] = 'application/json'; }
  const r = await worker.fetch(new Request('https://api.local' + pq, init), ENV, ctx);
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
  return { status: r.status, t, j, rpcs: rpcs.slice(), subs: sub };
};

head('W1 · staff + Upload Station only');
const ROUTES = [['GET', '/api/vt/book?from=2026-10-26'], ['POST', '/api/vt/book', '{"p_from":"2026-10-26","p_also":[1]}'], ['POST', '/api/vt/upload/begin', '{"p_sha256":"' + 'a'.repeat(64) + '"}'],
  ['POST', '/api/vt/upload/stage', '{"p_id":1,"p_kind":"case","p_from_ord":0,"p_rows":[]}'], ['POST', '/api/vt/upload/commit', '{"p_id":1}'], ['POST', '/api/vt/upload/abandon', '{"p_id":1}'],
  ['GET', '/api/vt/uploads'], ['GET', '/api/vt/roster?on=2026-11-25']];
const WHO = [
  ['an agent (portal role)', userRow({ role: 'agent', apps: ['agent'], tabs: {} })],
  ['a team leader who also holds VAS without the Upload Station', userRow({ role: 'team_leader', apps: ['agent', 'vas'], tabs: { vas: ['mtd'] } })],
  ['a campaign manager', userRow({ role: 'campaign_manager', apps: ['agent', 'vas'], tabs: { vas: ['data'] } })],
  ['a viewer with VAS tabs but not the Upload Station', userRow({ role: 'viewer', tabs: { vas: ['mtd', 'weekly'] } })],
  ['a referrals-scoped session', { ...userRow(), scope: 'referrals' }]];
for (const [label, s] of WHO) {
  SESSION = s; const res = [];
  for (const [m, p, b] of ROUTES) res.push(await call(m, p, b));
  ok(res.every((r) => r.status === 403 || r.status === 401), label + ': every /api/vt route is refused', res.map((r) => r.status).join(','));
  ok(res.every((r) => r.rpcs.length === 0), label + ': ...and no RPC was called');
}
SESSION = userRow();
{ const res = []; for (const [m, p, b] of ROUTES) res.push(await call(m, p, b));
  ok(res.every((r) => r.status === 200), 'a staff session with the Upload Station grant reaches every route', res.map((r) => r.status).join(','));
  SESSION = userRow({ role: 'admin', apps: null, tabs: null }); const a = await call('GET', '/api/vt/uploads'); ok(a.status === 200, 'admin reaches them too'); SESSION = userRow(); }
/* READING THE VT PAGES IS NOT UPLOADING (24 Nov 2026 — the owner: "ashton, avesh, ryan and preshen" need access; ryan and
   preshen are campaign managers who hold VAS and were given the three VT pages, and every page read was refused 403).
   An account that holds the VAS app and a VT page (or is admin / exec, or has the Upload Station) may READ the book, the
   receipts and the roster; the merge read and all four write steps still need the Upload Station. */
{ const READS = ROUTES.filter(([m, p]) => m === 'GET'), WRITES = ROUTES.filter(([m]) => m === 'POST');
  const READERS = [
    ['a campaign manager holding VAS and the VT pages', userRow({ role: 'campaign_manager', apps: ['agent', 'vas'], tabs: { vas: ['mtd', 'vt_mtd', 'vt_weekly', 'vt_daily'] } })],
    ['a viewer holding one VT page and no Upload Station', userRow({ role: 'viewer', tabs: { vas: ['vt_daily'] } })],
    ['an exec whose VAS tabs do not include the Upload Station', userRow({ role: 'exec', tabs: { vas: ['mtd'] } })]];
  for (const [label, s] of READERS) {
    SESSION = s; const rd = [], wr = [];
    for (const [m, p, b] of READS) rd.push(await call(m, p, b));
    for (const [m, p, b] of WRITES) wr.push(await call(m, p, b));
    ok(rd.every((r) => r.status === 200), label + ': may READ the book, the receipts and the roster', rd.map((r) => r.status).join(','));
    ok(wr.every((r) => r.status === 403 && r.rpcs.length === 0), label + ': may NOT upload or run the merge read, and no RPC is called', wr.map((r) => r.status).join(','));
  }
  SESSION = { ...userRow({ role: 'viewer', tabs: { vas: ['vt_mtd'] } }), scope: 'referrals' };
  { const r = await call('GET', '/api/vt/book?from=2026-10-26'); ok(r.status === 403 || r.status === 401, 'a scoped session holding a VT page still reads nothing', r.status); }
  SESSION = userRow({ role: 'viewer', apps: ['ops'], tabs: { vas: ['vt_mtd'] } });
  { const r = await call('GET', '/api/vt/book?from=2026-10-26'); ok(r.status === 403, 'a VT page id without the VAS app reads nothing', r.status); }
  SESSION = userRow(); }
{ const r = await call('POST', '/api/vt/upload/begin', '{}', { 'X-Cbx-Client': 'v4' });
  ok(r.status === 409 && r.rpcs.length === 0, 'an outdated tab may not write (GATED_WRITES)', r.status); }
{ SESSION = null; const r = await call('GET', '/api/vt/book'); ok(r.status === 401, 'no session → 401', r.status); SESSION = userRow(); }

head('W2 · the book is streamed, never parsed');
BOOK_BODY = '{"rev":7,"openedOn":"2026-11-09","openingBookOn":null,"cases":[["90000001","fitted","2026-11-09",null,"unknown","2026-11-09","2026-11-09",null,"2026-11-09",["MXV"],100.00,"revx","alpha test","CB9101","exact",null,"Bundle Q","RevX"]],"events":[]}';
{ const r = await call('GET', '/api/vt/book?from=2026-10-26');
  ok(r.t === BOOK_BODY, 'GET /api/vt/book returns vt_book\'s body byte for byte (100.00 stays 100.00 — nothing re-serialised)');
  ok(r.rpcs[0].fn === 'vt_book' && JSON.parse(r.rpcs[0].body).p_from === '2026-10-26', 'from= is passed as p_from', r.rpcs[0] && r.rpcs[0].body);
  const n = await call('GET', '/api/vt/book'); ok(n.status === 200 && JSON.parse(n.rpcs[0].body).p_from === null, 'no from= → p_from null (the whole book)');
  const bad = await call('GET', '/api/vt/book?from=26-10-2026'); ok(bad.status === 400 && bad.rpcs.length === 0, 'a from= that is not YYYY-MM-DD → 400');
  const pb = '{"p_from":"2026-10-26","p_also":[90000001,90000002]}', p = await call('POST', '/api/vt/book', pb);
  ok(p.t === BOOK_BODY && p.rpcs[0].body === pb, 'POST /api/vt/book passes {p_from, p_also} through untouched and streams the answer'); }

head('W3 · the intake bodies pass through; uploaded-by is the session');
{ const b = { p_sha256: 'a'.repeat(64), p_kind: 'bi_fitted', p_file_name: 'BI Active Fitted 101126.xlsx', p_extract_on: '2026-11-10', p_cycle_key: 'cycle-2026-11', p_user: 'someone-else' };
  RPC_ANSWER.vt_upload_begin = { id: 5 };
  const r = await call('POST', '/api/vt/upload/begin', JSON.stringify(b)), sent = JSON.parse(r.rpcs[0].body);
  ok(r.status === 200 && r.j.id === 5, 'begin answers the RPC\'s value');
  ok(sent.p_user === 'uploader' && sent.p_sha256 === b.p_sha256 && sent.p_file_name === b.p_file_name, 'uploaded-by is the SESSION user, whatever the client says', JSON.stringify(sent));
  const st = '{"p_id":5,"p_kind":"case","p_from_ord":0,"p_rows":[{"case_number":"90000001"}]}';
  const s = await call('POST', '/api/vt/upload/stage', st);
  ok(s.status === 200 && s.rpcs[0].fn === 'vt_upload_stage' && s.rpcs[0].body === st.slice(0, -1) + ',"p_user":"uploader"}', 'stage passes its body through, only the SESSION uploader appended (S-M3)', s.rpcs[0] && s.rpcs[0].body.slice(-60));
  for (const fn of ['commit', 'abandon']) { const c = await call('POST', '/api/vt/upload/' + fn, '{"p_id":5}'); ok(c.status === 200 && c.rpcs[0].fn === 'vt_upload_' + fn && c.rpcs[0].body === '{"p_id":5,"p_user":"uploader"}', fn + ' passes through to vt_upload_' + fn + ' with the session uploader', c.rpcs[0] && c.rpcs[0].body); }
  { const c = await call('POST', '/api/vt/upload/commit', '{"p_id":5,"p_user":"someone-else"}');
    ok(c.status === 200 && JSON.parse(c.rpcs[0].body).p_user === 'uploader' && /"p_user":"uploader"\}$/.test(c.rpcs[0].body), 'a client-sent p_user is overridden: the session uploader is the LAST key (Postgres reads the last of two)', c.rpcs[0] && c.rpcs[0].body);
    const e = await call('POST', '/api/vt/upload/abandon', '{}'); ok(e.status === 200 && e.rpcs[0].body === '{"p_user":"uploader"}', 'an empty object still carries the uploader', e.rpcs[0] && e.rpcs[0].body);
    const n = await call('POST', '/api/vt/upload/stage', '[1,2]'); ok(n.status === 400 && n.rpcs.length === 0, 'a body that is not a JSON object is refused (400), nothing sent on', n.status); }
  const u = await call('POST', '/api/vt/upload/merge', '{}'); ok(u.status === 404 || u.status === 400, 'an unknown step is refused', u.status);
  const g = await call('GET', '/api/vt/upload/begin'); ok(g.status === 405 || g.status === 404, 'GET on a write route is refused', g.status); }

head('W4 · body caps');
{ const big = '{"p_id":5,"p_kind":"case","p_from_ord":0,"p_rows":["' + 'x'.repeat(512 * 1024) + '"]}';
  const r = await call('POST', '/api/vt/upload/stage', big); ok(r.status === 413 && r.rpcs.length === 0, 'a stage body over 512 KB → 413, nothing sent on', r.status);
  const fine = '{"p_rows":["' + 'x'.repeat(480 * 1024) + '"]}'; const f = await call('POST', '/api/vt/upload/stage', fine); ok(f.status === 200, 'a 480 KB stage body is accepted');
  const c = await call('POST', '/api/vt/upload/commit', '{"p_warnings":["' + 'x'.repeat(65 * 1024) + '"]}'); ok(c.status === 413 && c.rpcs.length === 0, 'a commit body over 64 KB → 413', c.status);
  const lie = await call('POST', '/api/vt/upload/stage', '{"p_id":5}', { 'content-length': '' }); ok(lie.status === 411 && lie.rpcs.length === 0, 'S-M1: a POST with no declared length is refused (411) before a byte is read', lie.status);
  const nan = await call('POST', '/api/vt/upload/commit', '{"p_id":5}', { 'content-length': 'abc' }); ok(nan.status === 411 && nan.rpcs.length === 0, 'S-M1: a non-numeric Content-Length is refused (411)', nan.status);
  const under = await call('POST', '/api/vt/upload/stage', '{"p_rows":["' + 'x'.repeat(600 * 1024) + '"]}', { 'content-length': '100' });
  ok(under.status === 413 && under.rpcs.length === 0, 'S-M1: a body longer than it declared is counted while read and stopped at the cap (413)', under.status);
  ok(vt.VT_BOOK_MAX === 256 * 1024, 'S-L2: the book read is capped at 256 KB (~20k case numbers in p_also)');
  const bk2 = await call('POST', '/api/vt/book', '{"p_also":[' + Array.from({ length: 20000 }, (_, i) => 90000000 + i).join(',') + ']}'); ok(bk2.status === 200, 'S-L2: a 20,000-case p_also (' + Math.round(bk2.rpcs[0] ? bk2.rpcs[0].body.length / 1024 : 0) + ' KB) is accepted', bk2.status);
  const bk3 = await call('POST', '/api/vt/book', '{"p_also":["' + 'x'.repeat(257 * 1024) + '"]}'); ok(bk3.status === 413, 'S-L2: a book request over 256 KB → 413', bk3.status); }

head('W5 · RPC refusals in words');
{ RPC_ANSWER.vt_upload_commit = { status: 400, body: { code: 'P0001', message: 'version_conflict: the book is at rev 8, this upload was merged on rev 7' } };
  const r = await call('POST', '/api/vt/upload/commit', '{"p_id":5,"p_base_rev":7}');
  ok(r.status === 409 && r.j.error === 'version_conflict', 'commit\'s version_conflict → 409 {error:"version_conflict"}', r.status + ' ' + r.t);
  RPC_ANSWER.vt_upload_commit = { status: 400, body: { code: 'P0001', message: 'opening_book_before_first_day: load the dating file after the first day\'s two files' } };
  const o = await call('POST', '/api/vt/upload/commit', '{"p_id":5}');
  ok(o.status === 409 && /first day/.test(o.j.error), 'a dating file before the first day → 409, in words', o.t);
  ok(/Schedulers Data/.test(o.j.error) && !/opening book/i.test(o.j.error), 'spec 072: those words name the Schedulers Data file, not the retired opening book', o.j.error);
  RPC_ANSWER.vt_upload_commit = { status: 500, body: { message: 'canceling statement due to statement timeout' } };
  const x = await call('POST', '/api/vt/upload/commit', '{"p_id":5}');
  ok(x.status === 502 && x.j.error === 'vt_commit_failed', 'any other failure → 502 with a short stable code naming the step', x.t);
  ok(!/timeout|canceling/.test(x.t), 'S-L1: the database words never reach the client', x.t);
  ok(ERRS.some((l) => /vt commit failed: 500 .*statement timeout/.test(l)), 'S-L1: ...they are logged server-side instead', ERRS.join(' | '));
  for (const code of ['not_owner', 'upload_too_large', 'too_many_uploads', 'bad_extract_on', 'bad_cycle_key', 'bad_date', 'bad_file_name', 'bad_user', 'duplicate_case', 'duplicate_event', 'bad_receipt', 'commit_too_large', 'bad_cancel']) {
    RPC_ANSWER.vt_upload_commit = { status: 400, body: { code: 'P0001', message: code + ': words' } };
    const c = await call('POST', '/api/vt/upload/commit', '{"p_id":5}');
    ok(c.status === 409 && c.j.error === code, 'the refusal ' + code + ' → 409 {error:"' + code + '"}', c.status + ' ' + c.t); }
  RPC_ANSWER.vt_upload_commit = { status: 400, body: { code: '23514', message: 'new row for relation "vt_cases" violates check constraint "vt_cases_seller_name_check"' } };
  const ck = await call('POST', '/api/vt/upload/commit', '{"p_id":5}');
  ok(ck.status === 409 && ck.j.error === 'bad_row' && ck.j.detail === 'vt_cases_seller_name_check', 'a check violation → 409 {error:"bad_row", detail:<constraint>} (S-L3)', ck.t);
  delete RPC_ANSWER.vt_upload_commit;
  RPC_ANSWER.vt_upload_begin = { busy: true, id: 5, since: '2026-11-23T08:00:00Z' };
  const bz = await call('POST', '/api/vt/upload/begin', '{"p_sha256":"' + 'a'.repeat(64) + '"}');
  ok(bz.status === 409 && bz.j.error === 'busy' && bz.j.id === 5, 'D-H2: begin on a live upload of the same bytes → 409 {error:"busy", id} (the station must not stage into it)', bz.status + ' ' + bz.t);
  RPC_ANSWER.vt_upload_begin = { id: 6 };
  const nb = await call('POST', '/api/vt/upload/begin', '{"p_sha256":"' + 'a'.repeat(64) + '"}'); ok(nb.status === 200 && nb.j.id === 6, '...a normal begin still answers its value');
  delete RPC_ANSWER.vt_upload_begin; }

head("W5b · spec 072 B4: the new kind rides the same three steps, with no new route and no new rule");
{ const SHA = 'c'.repeat(64);
  const steps = [];
  RPC_ANSWER.vt_upload_begin = { id: 77 };
  const b = await call('POST', '/api/vt/upload/begin', JSON.stringify({ p_sha256: SHA, p_kind: 'schedulers_data', p_file_name: 'Master November 2026 - VT Report.xlsx', p_extract_on: '2026-11-25', p_cycle_key: 'cycle-2026-11' }));
  steps.push(b.status);
  ok(b.status === 200 && b.rpcs.length === 1 && /vt_upload_begin/.test(b.rpcs[0].fn), 'begin with kind schedulers_data reaches vt_upload_begin, once', b.status + ' ' + JSON.stringify(b.rpcs.map((x) => x.fn)));
  ok(/"p_kind":"schedulers_data"/.test(b.rpcs[0].body), 'the kind is carried through to SQL unchanged (the Worker never parses or whitelists it)', b.rpcs[0].body.slice(0, 120));
  ok(/"p_user":"uploader"$|"p_user":"uploader"\}/.test(b.rpcs[0].body.replace(/\s/g, '')), 'and the session uploader is still appended as the body last key', b.rpcs[0].body.slice(-60));
  delete RPC_ANSWER.vt_upload_begin;
  const st = await call('POST', '/api/vt/upload/stage', JSON.stringify({ p_id: 77, p_kind: 'case', p_from_ord: 0, p_rows: [{ case_number: '90000001', scheduler_name: 'echo foxtrot', scheduler_cb: 'CB9104', gwp_rpt: 149, referring_name: null, referring_cb: null, campaign_rpt: 'Revx', result_rpt: 'fitted' }] }));
  steps.push(st.status);
  ok(st.status === 200 && /scheduler_name/.test(st.rpcs[0].body) && /gwp_rpt/.test(st.rpcs[0].body), 'the seven new case columns stage through untouched', st.status);
  ok(!/Customer|0820000001|0839999999/.test(st.rpcs[0].body), 'and no customer field is anywhere in what the Worker carries', st.rpcs[0].body.slice(0, 200));
  const cm = await call('POST', '/api/vt/upload/commit', JSON.stringify({ p_id: 77, p_base_rev: 7, p_counts: { cases: 3010 }, p_unmatched: [], p_warnings: [], p_quiet_ack: false, p_cases: 1, p_events: 0 }));
  steps.push(cm.status);
  ok(cm.status === 200 && /vt_upload_commit/.test(cm.rpcs[0].fn), 'commit answers the SQL value as before', cm.status);
  ok(JSON.stringify(steps) === '[200,200,200]', 'begin, stage and commit all answer 200 for the new kind', JSON.stringify(steps));
  const SRC = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'vt.mjs'), 'utf8');
  ok(!/schedulers_data/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')), 'B4: the Worker needs no code for the new kind at all - only its comment names it', 'found an executable mention');
  ok(/schedulers_data/.test(SRC), 'and the module header documents the kind for the next reader'); }

head('W6 · receipts and roster');
{ const r = await call('GET', '/api/vt/uploads?limit=500');
  ok(r.status === 200 && Array.isArray(r.j.uploads) && r.j.uploads[0].id === 2, 'GET /api/vt/uploads answers {uploads:[…]}');
  ok(/limit=100\b/.test(r.rpcs[0].body) && /order=id\.desc/.test(r.rpcs[0].body), 'the list is newest first and never more than 100 rows', r.rpcs[0].body);
  ok(!/sha256=|select=\*/.test(r.rpcs[0].body), 'it names its columns (no select=*)');
  RPC_ANSWER.vt_roster_at = { as_of: '2026-11-02', rows: [] };
  const ro = await call('GET', '/api/vt/roster?on=2026-11-25');
  ok(ro.status === 200 && ro.rpcs[0].fn === 'vt_roster_at' && JSON.parse(ro.rpcs[0].body).p_on === '2026-11-25' && ro.j.as_of === '2026-11-02', 'GET /api/vt/roster?on= calls vt_roster_at(p_on)');
  const bad = await call('GET', '/api/vt/roster'); ok(bad.status === 400 && bad.rpcs.length === 0, 'roster without on=YYYY-MM-DD → 400'); }

head('W6b · spec 074: dialled leads + cycle targets');
{ RPC_ANSWER.vt_dialled_leads = { from: '2026-11-26', to: '2026-12-25', rows: [{ code: 'CB1', leads: 9 }] };
  const l = await call('GET', '/api/vt/leads?from=2026-11-26&to=2026-12-25');
  ok(l.status === 200 && l.rpcs[0].fn === 'vt_dialled_leads' && JSON.parse(l.rpcs[0].body).p_from === '2026-11-26' && l.j.rows[0].leads === 9, 'GET /api/vt/leads calls vt_dialled_leads(p_from, p_to)');
  for (const q of ['', '?from=2026-11-26', '?from=2026-12-25&to=2026-11-26', '?from=x&to=y']) {
    const b = await call('GET', '/api/vt/leads' + q); ok(b.status === 400 && b.rpcs.length === 0, 'leads with a bad window (' + (q || 'none') + ') → 400'); }
  RPC_ANSWER.vt_targets_get = { rows: [{ cycle_key: 'cycle-2026-12', rev: 2, targets: { convTarget: 0.08 } }] };
  const g = await call('GET', '/api/vt/targets');
  ok(g.status === 200 && g.rpcs[0].fn === 'vt_targets_get' && g.j.rows[0].rev === 2, 'GET /api/vt/targets calls vt_targets_get');
  RPC_ANSWER.vt_targets_put = { ok: true, row: { cycle_key: 'cycle-2026-12', rev: 3 } };
  const p = await call('POST', '/api/vt/targets', JSON.stringify({ cycle: 'cycle-2026-12', targets: { convTarget: 0.09 }, rev: 2, p_user: 'someone-else' }));
  const pb = p.rpcs[0] && JSON.parse(p.rpcs[0].body);
  ok(p.status === 200 && p.rpcs[0].fn === 'vt_targets_put' && pb.p_cycle === 'cycle-2026-12' && pb.p_rev === 2 && pb.p_targets.convTarget === 0.09, 'POST /api/vt/targets calls vt_targets_put with the cycle, targets and rev read');
  ok(pb && pb.p_user === 'uploader', 'the writer is the SESSION user, never the body', pb && pb.p_user);
  RPC_ANSWER.vt_targets_put = { ok: false, error: 'stale', row: { rev: 4 } };
  const st = await call('POST', '/api/vt/targets', JSON.stringify({ cycle: 'cycle-2026-12', targets: {}, rev: 2 }));
  ok(st.status === 409 && st.j.error === 'stale' && st.j.row.rev === 4, 'a stale rev → 409 with the live row');
  for (const b of [{ cycle: '2026-12', targets: {}, rev: 0 }, { cycle: 'cycle-2026-12', targets: [], rev: 0 }, { cycle: 'cycle-2026-12', targets: {}, rev: -1 }, { cycle: 'cycle-2026-12', targets: {} }]) {
    const r = await call('POST', '/api/vt/targets', JSON.stringify(b)); ok(r.status === 400 && r.rpcs.length === 0, 'a malformed targets body is refused: ' + JSON.stringify(b)); }
  for (const t of [{ convTarget: 0 }, { convTarget: 500 }, { other: 1 }, { budgets: { fitment: { digital: { '*': 85 } } } }, { budgets: { fitment: { digital: { '*': '0.8' } } } },
    { cycleBudget: { sales: { lead_gen: 20.5 } } }, { budgets: { secret: { a: 1 } } }, { budgets: { fitment: [0.8] } }]) {
    const r = await call('POST', '/api/vt/targets', JSON.stringify({ cycle: 'cycle-2026-12', targets: t, rev: 0 }));
    ok(r.status === 400 && r.rpcs.length === 0 && /targets refused/.test(r.j.error), 'a target outside its shape is refused before the database: ' + JSON.stringify(t), r.j && r.j.error); }
  ok(vt.targetsProblem({ budgets: { fitment: { digital: { '*': 0.8 }, predictive: { Exp: 0.8, M1: 0.7 }, floor: 0.8 }, missed: { '*': 0.05 } }, cycleBudget: { sales: { lead_gen: 2100, total: 3064 }, dialingDays: 21, fitmentRate: { '*': 0.8 } }, convTarget: 8 }) === null,
    'a well-formed month of targets passes the shape check');
  const far = await call('GET', '/api/vt/leads?from=2026-01-01&to=2026-12-01');
  ok(far.status === 400 && far.rpcs.length === 0, 'a leads window over 62 days → 400 (never an empty answer that reads as "no leads")', far.status);
  const put = await call('PUT', '/api/vt/targets', '{}'); ok(put.status === 405 && put.rpcs.length === 0, 'PUT is not a route (POST only: PUT is outside the CORS allow-list)', put.status);
  SESSION = userRow({ role: 'viewer', tabs: { vas: ['vt_report'] } });
  const v = await call('POST', '/api/vt/targets', JSON.stringify({ cycle: 'cycle-2026-12', targets: {}, rev: 0 }));
  ok(v.status === 403 && v.rpcs.length === 0, 'a VT reader without the Upload Station may not write targets', v.status);
  SESSION = userRow();
  const old = await call('POST', '/api/vt/targets', JSON.stringify({ cycle: 'cycle-2026-12', targets: {}, rev: 0 }), { 'X-Cbx-Client': 'v1' });
  ok(old.status === 409 && old.rpcs.length === 0, 'an outdated tab may not write targets (GATED_WRITES)', old.status); }

head('W7 · gates in the router');
ok(INDEX.includes("'POST /api/vt/targets'"), 'GATED_WRITES holds POST /api/vt/targets (spec 074)');
for (const s of ['begin', 'stage', 'commit', 'abandon']) ok(INDEX.includes("'POST /api/vt/upload/" + s + "'"), 'GATED_WRITES holds POST /api/vt/upload/' + s);
ok(!/['"]\/api\/vt\//.test(PORTAL.slice(PORTAL.indexOf('PORTAL_ALLOWED'), PORTAL.indexOf('PORTAL_ALLOWED') + 6000)), 'no /api/vt intake route is on the portal allow-list');

head('W8 · CPU and subrequests');
/* process.cpuUsage ticks at ~15 ms on Windows, so each figure is the AVERAGE of 25 calls (the stub's own work included,
   so it is an upper bound on the Worker's share). LOAD-PROOF: process CPU also counts GC and V8's helper threads, so one
   batch on a busy machine can read high; each figure is the BEST of 3 batches (the bound is the 10 ms budget itself —
   a Worker that started parsing a 4 MB book would cost tens of ms in every batch, so the minimum still catches it). */
const avgCpu1 = async (mk, n = 25) => { const t0 = process.cpuUsage(); let last = null; for (let i = 0; i < n; i++) { sub = 0; rpcs = []; last = await worker.fetch(mk(), ENV, ctx); if (i < n - 1) await last.body?.cancel?.(); }
  const u = process.cpuUsage(t0); return { ms: (u.user + u.system) / 1000 / n, res: last }; };
const avgCpu = async (mk, n = 25) => { let best = Infinity, res = null;
  for (let b = 0; b < 3; b++) { if (res) await res.body?.cancel?.(); const r = await avgCpu1(mk, n); best = Math.min(best, r.ms); res = r.res; }
  return { ms: best, res }; };
{ const row = '["90000001","scheduled","2026-11-09","2026-11-09","first_seen","2026-11-09","2026-11-10","2026-11-12",null,["MXV"],null,"revx","alpha test","CB9101","exact","New","Bundle Q","RevX"]';
  for (const [label, n] of [['0.6 MB', 5000], ['4 MB', 33000]]) {
    BOOK_BODY = '{"rev":1,"cases":[' + Array(n).fill(row).join(',') + '],"events":[]}';
    const { ms, res } = await avgCpu(() => new Request('https://api.local/api/vt/book?from=2026-10-26', { headers: { Authorization: 'Bearer t', 'X-Cbx-Client': 'v5' } }));
    const subs = sub, body = await res.text();
    ok(body.length === BOOK_BODY.length, label + ' book (' + Math.round(BOOK_BODY.length / 1024) + ' KB) reaches the browser whole');
    /* the same body straight from the stub, with no Worker in between: what Node itself spends producing it */
    let stubMs = Infinity;
    for (let b = 0; b < 3; b++) { sub = 0; const t0 = process.cpuUsage(); for (let i = 0; i < 25; i++) { const r = await globalThis.fetch(ENV.SUPABASE_URL + '/rest/v1/rpc/vt_book', { method: 'POST', body: '{}' }); if (i < 24) await r.body.cancel(); else await r.text(); }
      const u = process.cpuUsage(t0); stubMs = Math.min(stubMs, (u.user + u.system) / 1000 / 25); }
    ok(ms - stubMs < 10, label + ' book: ' + ms.toFixed(2) + ' ms CPU per request, of which the stub itself ' + stubMs.toFixed(2) + ' ms; the Worker share is under the 10 ms budget (nothing is parsed)');
    ok(subs === 2, label + ' book: one subrequest beyond the session lookup', subs);
  }
  const st = '{"p_id":5,"p_kind":"case","p_from_ord":0,"p_rows":["' + 'x'.repeat(470 * 1024) + '"]}';
  const { ms, res } = await avgCpu(() => new Request('https://api.local/api/vt/upload/stage', { method: 'POST', body: st, headers: { Authorization: 'Bearer t', 'X-Cbx-Client': 'v5', 'Content-Type': 'application/json', 'Content-Length': String(st.length) } }));
  await res.text();
  ok(ms < 10, 'a 470 KB stage call: ' + ms.toFixed(2) + ' ms CPU per request, the stub reading the body included (passed through, not parsed)'); }
done();
