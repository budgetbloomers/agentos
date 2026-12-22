/* REPUBLISH THE AGENT DIGEST FROM THE LIVE STATE — the bridge after a digest-shape change.
 *
 * Agent Analytics is a VIEW over VAS's data (Nick, 2026-08-26: "all the data should pull —
 * we are just giving the TL and agents separate views"). The digest normally republishes
 * within ~90s of a signed-in VAS session being open — but a change to the digest's SHAPE
 * (score, per-day rows, weeks) leaves the copy in Supabase in the old shape until someone
 * opens VAS on the new build, and every portal page depending on the new fields shows its
 * degrade text until then. Same gap tools/digest-backfill-tl.mjs bridged for `tl`.
 *
 * This closes it without waiting and without a second implementation of anything: it drives
 * the DEPLOYED build (site/pulse) headlessly over the live kv:vas-state, lets the real
 * engine build the real payload (agentDigestPayload — the same function the app publishes
 * with), and writes it where the Worker reads it, exactly as digest-backfill-tl.mjs writes.
 * Nothing here computes a figure.
 *
 *   node tools/digest-republish.mjs           # dry run: build + report, write nothing
 *   node tools/digest-republish.mjs --apply   # build + publish
 *
 * Since 2026-10-01 (spec 001-cm-view-signoff) it ALSO publishes the BILLING-MONTH digests the campaign managers
 * open — kv:agent-digest-cycle-YYYY-MM (26th of the month before to the 25th of YYYY-MM) for the last complete
 * cycle and the one in progress, built by the same engine through the period switch setPeriod(m,'cycle').
 * Browsers never publish a cycle, and this never touches the live kv:agent-digest from a cycle build.
 *
 * Since 2026-10-06 (spec 006-cm-custom-range) it ALSO builds the custom date ranges campaign managers ask for: the Worker
 * queues an unbuilt range in kv:cm-range-requests; this run builds each waiting one (and rebuilds one still filling)
 * through __mtd.setRange(from,to), publishes kv:agent-digest-range-… + kv:agent-reports-variance|leads-range-… with a
 * pointer {store, period, kind:'range'}, and writes {status:'built'|'refused', reason?} back to the request. Same rules as
 * the cycles: its own keys only, under --apply only, each range an island that can never fail the live publish.
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { responseText } from './kv-store.mjs';   // the VAS state is kept gzipped at rest (Spec Kit 031)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* playwright lives in nicks_code/diagnostics' node_modules — resolve it from
   there so this tool runs from anywhere without its own install. */
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'nicks_code', 'diagnostics', 'node_modules', 'playwright', 'index.mjs')).href);
const APPLY = process.argv.includes('--apply');
/* the billing-cycle definition is the Worker's (one definition, imported — never re-derived here) */
const { cyclesNow } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'cycle.mjs')).href);
/* …and the custom-range definition + queue rules are the Worker's too (spec 006) */
const { rangeOf, rangeFilling, queueList, settleQueue, RANGE_QUEUE_KEY } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'range.mjs')).href);
const movesFailed = new Set();   // months whose campaign-moves read threw — a cycle touching one is refused
/*CYCLE-JOBS-BEGIN*/
/* the two cycles a manager can open at nowMs: the last complete one, then the one in progress — each with the
   Storage name it publishes under and the calendar months whose campaign moves its days need */
const cycleJobsFor = (nowMs) => { const c = cyclesNow(nowMs);
  return [c.last, c.current].map((x) => ({ key: x.key, name: 'agent-digest-' + x.key, from: x.from, to: x.to, complete: x.complete,
    months: [...new Set([x.from.slice(0, 7), x.to.slice(0, 7)])] })); };
/* a cycle is only published WHOLE: refused (with the reason) when a campaign-moves read failed for either month it
   touches, or when the engine's data does not reach back to the cycle's start (first covered day more than 3 days
   after `from` — a weekend or a holiday may open it, a missing week may not). '' = fine. */
const cycleRefusal = (job, cp) => {
  const bad = job.months.filter((mo) => movesFailed.has(mo));
  if (bad.length) return 'the campaign-moves read failed for ' + bad.join(', ') + ' — its movers would be blended';
  const first = [...((cp && cp.dates) || [])].sort()[0];
  if (!first) return 'the payload carries no dates';
  const late = Math.round((Date.parse(first + 'T00:00:00Z') - Date.parse(job.from + 'T00:00:00Z')) / 86400000);
  return late > 3 ? 'its data starts ' + first + ', ' + late + ' days after the cycle begins (' + job.from + ') — the start is missing' : '';
};
/*CYCLE-JOBS-END*/
/*VT-JOBS-BEGIN*/
/* THE VEHICLE TRACKING DIGEST JOBS (spec 071, Phase E): the SAST business month in progress takes the live key
   kv:vt-digest (and its own history key once it has figures); the one just closed refreshes only its history key
   kv:vt-digest-cycle-YYYY-MM — its "(final)". cycleKeyOf / cycleRange are the Worker's (cycle.mjs, one definition). */
const vtJobsFor = (nowMs, cycleKeyOf, cycleRange) => {
  const cur = cycleRange(cycleKeyOf(new Date(nowMs + 2 * 3600000).toISOString().slice(0, 10)));
  const d = new Date(cur.from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1);
  const prev = cycleRange(cycleKeyOf(d.toISOString().slice(0, 10)));
  return [{ key: cur.key, from: cur.from, to: cur.to, live: true }, { key: prev.key, from: prev.from, to: prev.to, live: false }];
};
/* the keys one built VT digest is written under: live job → kv:vt-digest (+ its history key when not empty); the closed
   month → its history key only, and never an empty one (an empty month has nothing to keep) */
const vtKeysFor = (built) => (built.job.live ? ['vt-digest'] : []).concat(built.empty ? [] : ['vt-digest-' + built.job.key]);
/*VT-JOBS-END*/
/*RANGE-JOBS-BEGIN*/
/* THE CUSTOM RANGES THE CAMPAIGN MANAGERS ASKED FOR (spec 006-cm-custom-range, contract C5). The Worker queues a range in
   kv:cm-range-requests the first time a manager asks for it. This run builds every WAITING one (oldest ask first), then
   rebuilds every one still FILLING — its last day within the last 2 days, so its figures can still move (FR-008) — a
   refused one included, since the missing days may have landed since. Every entry is re-validated with the Worker's own
   rangeOf (the queue is never trusted): an invalid key or a duplicate is never built. At most RANGE_BUILDS_MAX builds and
   RANGE_BUDGET_MS of building per run — a burst waits for the next tick rather than overrunning this one. */
const RANGE_BUILDS_MAX = 8;
const RANGE_BUDGET_MS = 240000;
const monthsOf = (from, to) => { const out = [], d = new Date(from.slice(0, 7) + '-01T00:00:00Z');
  while (d.toISOString().slice(0, 7) <= to.slice(0, 7)) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() + 1); }
  return out; };
const rangeJobsFor = (requests, nowMs) => {
  const seen = new Set(), waiting = [], filling = [];
  for (const q of Array.isArray(requests) ? requests : []) {
    const r = q ? rangeOf(q.key, nowMs) : null;
    if (!r || seen.has(r.key)) continue;
    seen.add(r.key);
    const job = { key: r.key, name: 'agent-digest-' + r.key, from: r.from, to: r.to, label: r.label, at: String(q.at || ''), months: monthsOf(r.from, r.to),
      was: q.status || 'waiting' };   // 'built' = already published: a refused REBUILD must not flip it (rangeOutcome)
    if ((q.status || 'waiting') === 'waiting') waiting.push({ ...job, why: 'waiting' });
    else if (rangeFilling(r.to, nowMs)) filling.push({ ...job, why: 'filling' });
  }
  waiting.sort((a, b) => a.at.localeCompare(b.at));
  return [...waiting, ...filling].slice(0, RANGE_BUILDS_MAX);
};
/* a range is only published WHOLE. Refused — with a reason the manager reads on the page — when the engine has no rows
   for it, built a different window than asked (review 2026-10-06: a silent skip kept it "being built" for 7 days and took
   a build slot every run), or its first covered day is more than 3 days after `from` (a weekend or a holiday may open it,
   a missing week may not). '' = fine. */
const rangeRefusal = (job, cp) => {
  const none = 'There are no figures for ' + job.label + ' — nothing has been uploaded for those days yet.';
  if (!cp || cp.empty || !(cp.agents || []).length) return none;
  const pw = cp.period || {};
  if (pw.from !== job.from || pw.to !== job.to)
    return 'The engine built a different window (' + (pw.from || '?') + '–' + (pw.to || '?') + ') than ' + job.label + ' — the range was not built.';
  const first = [...(cp.dates || [])].sort()[0];
  if (!first) return none;
  const late = Math.round((Date.parse(first + 'T00:00:00Z') - Date.parse(job.from + 'T00:00:00Z')) / 86400000);
  return late > 3 ? 'The figures for ' + job.label + ' start on ' + first + ', ' + late + ' days after the range begins — the start of the range is missing, so it was not built. Pick a range that starts on or after ' + first + '.' : '';
};
/* what a refusal writes back: a range ALREADY PUBLISHED ('built') whose rebuild is refused keeps 'built' — its last good
   digest is still what the Worker serves, so "refused" would be untrue (null = write nothing); a waiting or refused range
   is recorded refused with the reason (review 2026-10-06) */
const rangeOutcome = (job, why) => (job.was === 'built' ? null : { key: job.key, status: 'refused', reason: why });
/* HELD, not refused: a failed campaign-moves read is this run's problem, not the range's — it waits for the next run */
const rangeHeld = (job) => { const bad = job.months.filter((mo) => movesFailed.has(mo));
  return bad.length ? 'the campaign-moves read failed for ' + bad.join(', ') + ' — its movers would be blended; it waits for the next run' : ''; };
/*RANGE-JOBS-END*/
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8')
  .split(/\r?\n/).filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };

/* ---- the live state, read-only ---- */
const st = await fetch(`${env.SUPABASE_URL}/storage/v1/object/raw/kv/vas-state`, { headers: H });
if (!st.ok) { console.error('cannot read vas-state: ' + st.status); process.exit(2); }
const blob = await responseText(st);
console.log('live state: ' + (blob.length / 1048576).toFixed(2) + ' MB');

/* ---- the deployed build, headless ---- */
const HTML = path.join(ROOT, 'site', 'pulse', 'index.html');
const SERVE = { '/': HTML, '/index.html': HTML };
const server = http.createServer((q, s) => { const p = SERVE[q.url.split('?')[0]];
  if (!p) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': 'text/html' }); fs.createReadStream(p).pipe(s); });
await new Promise(r => server.listen(8185, '127.0.0.1', r));
const b = await chromium.launch({ args: ['--js-flags=--max-old-space-size=8192'] });
const page = await b.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
/* 90 s, not the 30 s default (2026-11-09): the tick fires a minute after the laptop wakes, while Windows and OneDrive are
   still busy, and a 1 MB local page missed 30 s once and cost that run's publish. It loads in seconds otherwise. */
await page.goto('http://127.0.0.1:8185/index.html', { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForFunction(() => window.__mtd && window.__mtd.state(), null, { timeout: 30000 });
await page.evaluate(x => { const S = window.__mtd.state(); const o = JSON.parse(x);
  for (const k of Object.keys(o)) S[k] = o[k]; window.__mtd.rebuild(); }, blob);

/* ---- the roster of record ---- The blob's roster is whatever the last signed-in PULSE tab
   saved; the LIST is what /api/roster serves (kv:roster-current), which a headless publish
   (tools/publish-agent-list.mjs) or the other station may have moved on since. Adopt it the
   way PULSE's adoptRosterFromRecord does — same row mapping, same INGEST.roster, same
   fingerprint — so the digest never lags the list by "until someone opens PULSE". Nothing
   is written back to vas-state here; the next real PULSE session adopts and saves itself. */
const rc = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.kv:roster-current&select=value`, { headers: H });
if (rc.ok) {
  let rv = ((await rc.json())[0] || {}).value; if (typeof rv === 'string') { try { rv = JSON.parse(rv); } catch {} }
  if (rv && Array.isArray(rv.roster) && rv.roster.length) {
    /* THE LEAVERS COME WITH THE RECORD (rule departures, 2026-09-15). /api/roster serves them from
       agent_list_leavers(); this tool reads the same function so the digest credits a leaver's
       days to them the way an open PULSE tab does — otherwise Agent Analytics would lag the rule
       by "until someone opens PULSE", the exact gap this tool exists to close. */
    try {
      const lr = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/agent_list_leavers`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_days: 90 }) });
      if (lr.ok) rv.leavers = (await lr.json()).map((r) => ({ code: r.code, name: r.name || '', sf: r.sf || '', callx: r.callx || '', tl: r.tl || '',
        campaign: r.campaign || '', tenure: r.tenure || '', target: r.target, start: r.start_date || '', left: r.left_on }));
      else console.warn('leavers not fetched (HTTP ' + lr.status + ') — publishing without them');
    } catch (e) { console.warn('leavers not fetched (' + String(e && e.message || e) + ') — publishing without them'); }
    const adopted = await page.evaluate((j) => {
      const S = window.__mtd.state();
      const leaversMoved = Array.isArray(j.leavers) && typeof adoptLeavers === 'function' ? adoptLeavers(j.leavers) : false;
      /* THE LIST'S TARGETS FOR A LIST THE BLOB ALREADY HOLDS (Spec Kit 027, live 11 Oct). This reads kv:roster-current
         directly, so each row's Target is the raw cell (there is no list_target here); a blob whose history was
         recorded before 027 carries no targets, and an unchanged fingerprint used to return before anything was
         recorded — the published October digest stayed on the rule book (3/4/5). PULSE's own backfill re-records the
         record's month from the cells, exactly as a signed-in tab does on its next poll. Guarded for an older build. */
      const tb = typeof backfillListTargets === 'function'
        ? backfillListTargets({ as_of: j.as_of, roster: j.roster.map((a) => ({ ...a, list_target: ('list_target' in a) ? a.list_target : a.target })) }) : 0;
      if (!j.fingerprint || j.fingerprint === S.rosterFp) { if (leaversMoved || tb) window.__mtd.rebuild(); return { same: true, n: (S.roster || []).length, leavers: Object.keys(S.leavers || {}).length, targets: tb }; }
      const rows = j.roster.filter(a => a && String(a.code || '').trim() && String(a.name || '').trim())
        .map(a => ({ 'Employee Code': a.code, 'Agent Name': a.name, 'Sales Force': a.sf || a.name,
          'Team Leader': a.tl || '', 'Campaign': a.campaign || '', 'Tenure': a.tenure || '',
          'Call x': a.callx || '', 'Target': a.target, 'Start Date': a.start || '' }));
      if (!rows.length) return { refused: 'empty payload' };
      const before = (S.roster || []).length;
      const res = INGEST.roster(rows, 'Agent List — published' + (j.as_of ? ' as of ' + j.as_of : ''), null);
      if (!res || !(S.roster || []).length) return { refused: 'ingest refused', before };
      S.rosterFp = j.fingerprint; window.__mtd.rebuild();
      return { before, n: S.roster.length, as_of: j.as_of || null };
    }, rv);
    console.log('roster of record: ' + (adopted.same ? 'blob already on this list (' + adopted.n + ' agents' + (adopted.leavers != null ? ', ' + adopted.leavers + ' leavers known — off the reports' : '') + (adopted.targets ? ', list targets recorded for ' + adopted.targets + ' agent(s)' : '') + ')'
      : adopted.refused ? 'NOT adopted — ' + adopted.refused
      : 'adopted ' + adopted.n + ' agents (blob had ' + adopted.before + ')' + (adopted.as_of ? ' as of ' + adopted.as_of : '')));
  }
}

/*REFERRALS-INGEST-BEGIN*/
/* ---- the scheduled referrals (spec 002-live-month-sync-coaching, contract C3) ---- tools/sync-referrals.mjs files the
   HighLevel pull at 08:00 and 14:00 SAST as kv:referrals-latest. When it is NEWER than the state's own S.refs (a signed-in
   tab's manual sync wins if later) it goes into the headless engine through PULSE's own adoption — the same record
   mapping and INGEST.referrals as "Sync now" — and the model rebuilds. Nothing is saved: the next real PULSE session adopts
   the same pull itself. */
try {
  const rp = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.kv:referrals-latest&select=value`, { headers: H });
  const row = rp.ok ? (await rp.json())[0] : null;
  let rv = row && row.value; if (typeof rv === 'string') { try { rv = JSON.parse(rv); } catch { rv = null; } }
  let text = rv && rv.data ? String(rv.data) : '';
  if (!text && rv && rv.store) { const so = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${rv.store}`, { headers: H }); if (so.ok) text = await so.text(); }
  if (text) {
    const res = await page.evaluate((rec) => { const r = refsAdoptRecord(rec); if (r.adopted) window.__mtd.rebuild(); return r; }, JSON.parse(text));
    console.log('referrals of record: ' + (res.adopted ? 'adopted the ' + res.slot + ' pull from ' + res.pulled_at + ' (' + res.total + ' referrals, ' + res.agents + ' agents)' : 'not adopted — ' + res.reason));
  } else console.log('referrals of record: no scheduled pull on file yet');
} catch (e) { console.warn('referrals of record not read (' + String(e && e.message || e).slice(0, 120) + ') — publishing with the copy already in the state'); }
/*REFERRALS-INGEST-END*/

/* ---- the custom-range queue (spec 006-cm-custom-range) ---- read here, before the campaign moves, because a range's months
   need their moves too. Read-only: the outcomes go back after the builds, by compare-and-set, and only under --apply. A
   queue that cannot be read builds no range this run (said, never fatal). --month runs build no range, like the cycles. */
let rangeJobs = [];
if (!process.argv.some((a) => /^--month=/.test(a))) {
  try {
    const rq = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.${encodeURIComponent(RANGE_QUEUE_KEY)}&select=value,updated_at`, { headers: H });
    if (!rq.ok) throw new Error('HTTP ' + rq.status);
    const row = (await rq.json())[0];
    let qv = row && row.value; if (typeof qv === 'string') { try { qv = JSON.parse(qv); } catch { qv = null; } }
    rangeJobs = rangeJobsFor(queueList(qv), Date.now());
    console.log('custom ranges: ' + (rangeJobs.length ? rangeJobs.map((j) => j.key + ' (' + j.why + ')').join(', ') : 'none waiting or filling'));
  } catch (e) { console.warn('custom-range queue not read (' + String(e && e.message || e).slice(0, 120) + ') — no range is built this run'); rangeJobs = []; }
}

/* ---- the campaign moves (sprint 2026-09-29, item 2; D4) ---- An open PULSE tab asks the Worker's
   /api/campaign-moves with its session; this tool has no session, so it runs the SAME derivation
   (worker/src/moves.mjs, imported — never a second implementation) over the same dated agent_list
   snapshots with the service key, and hands the result to the engine exactly as syncCampaignMoves
   stores it. Without this a headless publish would blend every mover's month again. */
{
  const { campaignMoves } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'moves.mjs')).href);
  const DBr = { select: async (q) => { const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${q}`, { headers: H });
    if (!r.ok) throw new Error(q.split('?')[0] + ' → ' + r.status); return r.json(); } };
  const live = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);
  /* --history republishes past months too — they need their own moves or they revert to blended (review, 2026-09-29) */
  const back = (n) => { const d = new Date(live + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
  /* back(1) always: on the 1st the live month is empty and the month just closed is what publishes (rollover grace, 2026-10-01) */
  const want = [...new Set([live, back(1), (process.argv.find((a) => /^--month=\d{4}-\d{2}$/.test(a)) || '').slice(8),
    ...(process.argv.includes('--history') ? [back(2), back(3)] : []),
    /* …and both months of each billing cycle: a cycle spans two, and a mover's days in each follow that month's moves */
    ...cycleJobsFor(Date.now()).flatMap((j) => j.months),
    /* …and every month a queued custom range touches (spec 006) — up to four for a 93-day range */
    ...rangeJobs.flatMap((j) => j.months)].filter(Boolean))];
  for (const m of want) {
    try {
      const mv = await campaignMoves(DBr, m);
      await page.evaluate((x) => { const S = window.__mtd.state(); S.campaignMoves = S.campaignMoves || {};
        S.campaignMoves[x.month] = { agents: x.agents, at: x.updatedAt }; window.__mtd.rebuild(); }, mv);
      console.log('campaign moves ' + m + ': ' + Object.keys(mv.agents).length + ' mover(s)' + (Object.keys(mv.agents).length ? ' — ' + Object.keys(mv.agents).join(', ') : ''));
    } catch (e) { movesFailed.add(m); console.warn('campaign moves ' + m + ' not read (' + String(e && e.message || e) + ') — publishing with the copy already in the state'); }
  }
}

/* --month YYYY-MM builds a PAST month: the engine's own period switch, then the same
   payload function — the portal's month filter reads what this publishes. --history walks
   every month the sales data covers and publishes each, so the filter has a past to offer
   the day it ships. No flag = the live month, exactly as before. */
const argMonth = (process.argv.find(a => /^--month=\d{4}-\d{2}$/.test(a)) || '').slice(8);
const HISTORY = process.argv.includes('--history');
const buildFor = async (month) => {
  await page.evaluate((m) => { window.__mtd.setPeriod(m, 'calendar'); }, month);
  return await page.evaluate(() => JSON.stringify(agentDigestPayload()));
};
const monthsAvailable = await page.evaluate(() => {
  const S = window.__mtd.state(); const ms = new Set();
  for (const d in (S.sales || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) ms.add(d.slice(0, 7));
  return [...ms].sort();
});
console.log('months with sales data: ' + monthsAvailable.join(' '));

/* --qa-sales=FROM..TO --out=FILE (spec 039, 2026-10-28): sales per agent per day FOR THE QA TOOL, read from the engine's own
   books so they match VAS to the case — never a second sales rule. Per owner-day, `n` is NET (cases created that day still
   active — exactly what VAS counts); SALES MADE adds back the cases created that day that later cancelled (S.cancRows, dated
   by contract create date — what the engine's gross mode adds back). Owners resolve to a CB with the engine's resolveKey
   (aliases and all); the campaign is the Agent List segment in force that day (listSegAt). VT owners are on the roster too,
   so VT is included. Local-only, refuses --apply. */
{ const aq = (process.argv.find((a) => /^--qa-sales=\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(a)) || '').slice(11);
  if (aq) {
    const outI = process.argv.indexOf('--out'); const out = outI > 0 ? process.argv[outI + 1] : '';
    if (APPLY || !out) { console.error('--qa-sales is local-only: give --out <file> and never --apply'); process.exit(2); }
    const [from, to] = aq.split('..');
    const body = await page.evaluate((j) => {
      const S = window.__mtd.state(); const cells = {}; const unresolved = {}; const unresolvedDays = {};
      const add = (code, d, k, v) => { const key = code + '|' + d; (cells[key] = cells[key] || { code, day: d, net: 0, made: 0 })[k] += v; };
      for (const d in S.sales || {}) {
        if (d < j.from || d > j.to) continue;
        for (const ow in S.sales[d]) {
          const rec = S.sales[d][ow]; if (!rec || !rec.a) continue;
          const n = typeof rec.n === 'number' ? rec.n : Object.keys(rec.a).filter(saleUnit).length;
          if (!n) continue;
          const code = resolveKey(ow);
          if (!code) { unresolved[ow] = (unresolved[ow] || 0) + n; const u = (unresolvedDays[ow + '|' + d] = unresolvedDays[ow + '|' + d] || { net: 0, made: 0 }); u.net += n; u.made += n; continue; }
          add(code, d, 'net', n); add(code, d, 'made', n);
        }
      }
      const seen = new Set(); let cancUnres = 0;
      for (const k in S.cancRows || {}) {
        const r = S.cancRows[k]; if (!r || !r.d || r.d < j.from || r.d > j.to) continue;
        const unit = r.c || r.a; const ow = normName(r.owner); const uk = r.d + '|' + ow + '|' + unit;
        if (!unit || seen.has(uk)) continue; seen.add(uk);
        const code = resolveKey(ow);
        /* an off-list owner's cancelled case still adds to THEIR sales made — the sync may match them to the QA tool's CB */
        if (!code) { cancUnres++; const u = (unresolvedDays[ow + '|' + r.d] = unresolvedDays[ow + '|' + r.d] || { net: 0, made: 0 }); u.made += 1; continue; }
        add(code, r.d, 'made', 1);
      }
      /* the campaign a VAS agent's day counted under is the engine's OWN fact for that day (movers attributed exactly as
         VAS does); VT has no VAS facts, so it takes the Agent List segment in force that day */
      window.__mtd.setRange(j.from, j.to);
      const factCamp = {};
      for (const f of (window.__mtd.model().facts || [])) if (f.code && f.date && f.campaign) factCamp[f.code + '|' + f.date] = f.campaign;
      const byCode = Object.fromEntries((S.roster || []).map((a) => [a.code, a]));
      let rosterFallback = 0;
      const rows = Object.values(cells).map((c) => {
        const seg = (typeof listSegAt === 'function' && listSegAt(c.code, c.day)) || {};
        const a = byCode[c.code] || {};
        const fact = factCamp[c.code + '|' + c.day] || seg.campaign;
        if (!fact && a.campaign) rosterFallback++;   // no fact and no list segment that day: today's roster campaign, counted
        return { ...c, campaign: fact || a.campaign || '', name: a.name || '' };
      });
      /* the earliest day the engine holds sales for — the sync never zeroes a QA day older than what was looked at */
      const firstDay = Object.keys(S.sales || {}).filter((d) => Object.keys(S.sales[d] || {}).length).sort()[0] || '';
      return JSON.stringify({ from: j.from, to: j.to, rows, unresolved, unresolvedDays, cancUnresolved: cancUnres, rosterFallback, firstDay });
    }, { from, to });
    fs.writeFileSync(out, body);
    const pj = JSON.parse(body);
    const t = (k) => pj.rows.reduce((s, r) => s + r[k], 0);
    console.log(`qa-sales ${aq} → ${out} — ${pj.rows.length} agent-days · ${t('made')} sales made · ${t('net')} net · ${Object.keys(pj.unresolved).length} owner(s) on no roster (local only, nothing published)`);
    await b.close(); process.exit(0);
  } }

/* --range=FROM..TO --out=FILE (2026-10-28, the exec report's 25 Sep – 26 Oct window): the SAME engine run over any window,
   written to a local file and NEVER published — the CM custom-range keys stay owned by their queue. Refuses --apply. */
{ const ar = (process.argv.find((a) => /^--range=\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(a)) || '').slice(8);
  if (ar) {
    const outI = process.argv.indexOf('--out'); const out = outI > 0 ? process.argv[outI + 1] : '';
    if (APPLY || !out) { console.error('--range is local-only: give --out <file> and never --apply'); process.exit(2); }
    const [from, to] = ar.split('..');
    const body = await page.evaluate((j) => { window.__mtd.setRange(j.from, j.to); return JSON.stringify(agentDigestPayload()); }, { from, to });
    if (!body || body === 'null') { console.error('the engine has no rows for ' + ar); process.exit(3); }
    fs.writeFileSync(out, body);
    const pj = JSON.parse(body);
    console.log('range ' + ar + ' → ' + out + ' — ' + (pj.agents || []).length + ' agents, period ' + JSON.stringify(pj.period) + ' (local only, nothing published)');
    await b.close(); process.exit(0);
  } }

const jobs = [];   // [monthKeyOrNull, payload] — null key = the live kv:agent-digest
if (argMonth) {
  jobs.push([argMonth, await buildFor(argMonth)]);
} else if (HISTORY) {
  for (const m of monthsAvailable) jobs.push([m, await buildFor(m)]);
  jobs.push([null, await buildFor(monthsAvailable[monthsAvailable.length - 1])]);
} else {
  /* THE LIVE MONTH IS ALWAYS THE CURRENT MONTH (spec 002, C1). Until its first data lands the engine answers with the
     honest EMPTY payload (empty:true, null figures, the list's agents) — published live, so Agent Analytics says "No
     October figures yet" instead of keeping the month just closed on the live key. The month just closed no longer
     takes the live key: it is rebuilt once more and filed under its own history key as its FINAL. */
  const liveMonth = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);
  let payload0 = await page.evaluate(() => JSON.stringify(agentDigestPayload()));
  if ((((JSON.parse(payload0) || {}).period || {}).from || '').slice(0, 7) !== liveMonth) payload0 = await buildFor(liveMonth);   // the blob's own period may be another month
  /* --dump=<file> writes the live payload locally for inspection (dry run or not) — nothing else */
  const dumpTo = (process.argv.find((a) => a.startsWith('--dump=')) || '').slice(7);
  if (dumpTo) { fs.writeFileSync(dumpTo, payload0); console.log('payload written to ' + dumpTo); }
  const live0 = JSON.parse(payload0) || {};
  const m0 = (live0.period?.from || '').slice(0, 7);
  jobs.push([null, payload0]);
  if (live0.empty) {
    console.log('the live month ' + liveMonth + ' has no rows yet — publishing it EMPTY (' + (live0.agents || []).length + ' agents, null figures); the month just closed is filed as its (final)');
    const d = new Date(liveMonth + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
    const prev = d.toISOString().slice(0, 7);
    const prevBody = await buildFor(prev);
    const pj = JSON.parse(prevBody);
    if (pj && (pj.agents || []).length && !pj.empty) jobs.push([prev, prevBody]);   // agent-digest-<prev> — the portal's "(final)" link reads it
    else console.log('previous month ' + prev + ' has no rows — its history key is left as it is');
    await page.evaluate((m) => { window.__mtd.setPeriod(m, 'calendar'); }, liveMonth);   // back on the live month for the report builds below
  } else if (/^\d{4}-\d{2}$/.test(m0)) jobs.push([m0, payload0]);   // the live month IS its own history key
}
const payload = jobs.find(j => j[0] === null)?.[1] || jobs[0][1];
/* THE TEAM-LEADER REPORT KEYS (2026-09-21): kv:agent-reports-variance / -leads, built by the same
   engine over the same state, published beside the LIVE digest only (never for a history month).
   The leads book here is the vas-state copy of S.opencasesLM — the lake book as of the last PULSE
   session that adopted it (this tool has no session token, so syncLeadBookFromLake does not run). */
const reportJobs = [];
if (!argMonth && !HISTORY) {
  for (const kind of ['variance', 'leads']) {
    const body = await page.evaluate((k) => { const r = window.__mtd.reports && window.__mtd.reports(k); return r ? JSON.stringify(r) : ''; }, kind);
    if (!body) { console.log('report ' + kind + ': nothing to publish (no board/BI, or no case books in the state)'); continue; }
    const rj = JSON.parse(body);
    { const dp = (JSON.parse(payload) || {}).period || {}; if ((rj.period?.from || '') !== (dp.from || '') || (rj.period?.to || '') !== (dp.to || '')) { console.log('report ' + kind + ' is not the digest window — skipped'); continue; } }
    reportJobs.push([kind, body]);
    console.log('report ' + kind + ' built — ' + Object.keys(rj.agents || {}).length + ' agents, ' + Object.keys(rj.teams || {}).length + ' teams, ' + Math.round(body.length / 1024) + ' KB');
  }
}
/* ---- BILLING CYCLES (spec 001-cm-view-signoff) ---- built LAST: the period switch moves the engine off the live
   month, and the live digest + report keys above are already in hand. A cycle with no rows yet, or a payload that
   is not that whole cycle, is skipped and said so — never published thin. */
const cycleBuilt = [];
const errsBeforeCycles = errs.length;
if (!argMonth) {
  for (const job of cycleJobsFor(Date.now())) {
    /* each cycle is its own island: whatever goes wrong building one is logged and the run goes on — the live digest
       and the report keys never depend on a cycle succeeding */
    try {
      const body = await page.evaluate((mo) => { window.__mtd.setPeriod(mo, 'cycle'); return JSON.stringify(agentDigestPayload()); }, job.key.slice(6));
      const cp = JSON.parse(body);   // 'null' = the engine has no rows for it
      if (!cp || !(cp.agents || []).length) { console.log('cycle ' + job.key + ' skipped — no agents with rows in ' + job.from + '..' + job.to); continue; }
      if ((cp.period || {}).kind !== 'cycle' || cp.period.from !== job.from || cp.period.to !== job.to) {
        console.log('cycle ' + job.key + ' skipped — the engine built ' + JSON.stringify(cp.period) + ', not the cycle ' + job.from + '..' + job.to); continue; }
      const why = cycleRefusal(job, cp);
      if (why) { console.log('cycle ' + job.key + ' skipped — ' + why); continue; }
      cycleBuilt.push({ job, body, n: cp.agents.length, period: cp.period });
    } catch (e) { console.warn('cycle ' + job.key + ' skipped — the build failed (' + String(e && e.message || e).slice(0, 160) + ')'); continue; }
  }
  /* a page error raised while building a cycle must not abort the live publish below */
  if (errs.length > errsBeforeCycles) { console.warn('page errors during the cycle builds (ignored for the live digest): ' + errs.slice(errsBeforeCycles, errsBeforeCycles + 3).join(' | ')); errs.length = errsBeforeCycles; }
}
/* ---- CUSTOM RANGES (spec 006) ---- built LAST, like the cycles: __mtd.setRange moves the engine off the live month, and
   the live digest, the report keys and the cycles above are already in hand. Each range is its own island — whatever goes
   wrong is logged and the run goes on. A refusal (no rows / the start missing) is recorded with its reason for the
   manager; a held range (moves read failed) or one past this run's budget simply stays waiting for the next tick. */
const rangeBuilt = [], rangeResults = [];
const errsBeforeRanges = errs.length;
const rangeStarted = Date.now();
for (const job of rangeJobs) {
  try {
    if (Date.now() - rangeStarted > RANGE_BUDGET_MS) { console.log('range ' + job.key + ' left for the next run — this run\'s range budget (' + Math.round(RANGE_BUDGET_MS / 1000) + ' s) is spent'); continue; }
    const held = rangeHeld(job);
    if (held) { console.log('range ' + job.key + ' held — ' + held); continue; }
    const body = await page.evaluate((j) => { window.__mtd.setRange(j.from, j.to); return JSON.stringify(agentDigestPayload()); }, { from: job.from, to: job.to });
    const cp = JSON.parse(body);   // 'null' = the engine has no rows for it
    const why = rangeRefusal(job, cp);
    if (why) {
      const out = rangeOutcome(job, why);
      console.log('range ' + job.key + ' refused — ' + why + (out ? '' : ' (its published figures stay; the request stays built)'));
      if (out) rangeResults.push(out);
      continue;
    }
    /* a range is a range — even one that matches a billing month exactly (the engine marks that one kind:'cycle') */
    cp.period = { from: job.from, to: job.to, kind: 'range', key: job.key, label: job.label };
    const reports = [];
    for (const kind of ['variance', 'leads']) {
      const rb = await page.evaluate((k) => { const r = window.__mtd.reports && window.__mtd.reports(k); return r ? JSON.stringify(r) : ''; }, kind);
      if (!rb) { console.log('range ' + job.key + ' report ' + kind + ': nothing to publish (no board/BI, or no case books for those days)'); continue; }
      const rj = JSON.parse(rb);
      if ((rj.period || {}).from !== job.from || (rj.period || {}).to !== job.to) { console.log('range ' + job.key + ' report ' + kind + ' is not the range\'s window — skipped'); continue; }
      reports.push({ kind, body: rb });
    }
    rangeBuilt.push({ job, body: JSON.stringify(cp), n: cp.agents.length, reports });
  } catch (e) { console.warn('range ' + job.key + ' skipped — the build failed (' + String(e && e.message || e).slice(0, 160) + ')'); continue; }
}
/* a page error raised while building a range must not abort the live publish below either */
if (errs.length > errsBeforeRanges) { console.warn('page errors during the custom-range builds (ignored for the live digest): ' + errs.slice(errsBeforeRanges, errsBeforeRanges + 3).join(' | ')); errs.length = errsBeforeRanges; }
/* ---- THE VEHICLE TRACKING DIGEST (spec 071, Phase E, E2) ---- built in the SAME headless page, by the page's own
   VTPublish.buildDigest (the VT pages' model call), from the VT case book, the VT Agent List in force and the receipts
   read here with the service key — read-only. Two jobs: the business month in progress (the LIVE key; on the 26th that is
   a month with no data yet, published EMPTY — null figures, never zeros — so Agent Analytics says "No <Month> figures
   yet") and the one just closed (its history key, the "(final)"). Each is an island: a VT failure (the migrations not
   applied yet, a read that times out) is said and never touches the VAS publish. --no-vt skips it. */
const vtBuilt = [];
const errsBeforeVt = errs.length;
/* --history runs it too (2026-12-08): the GitHub tick — the one the Worker's cron asks for every 15 minutes — runs
   `--apply --history`, and with this block gated on !HISTORY a QA, dialler or register upload never reached a VT agent's
   QA / Talk / Attendance until the next VT upload or a local tick. The VT jobs are the business month and the one just
   closed, whatever --history did to the page's VAS period: vtVasInputs reads the stores over the VT window it is given. */
if (!argMonth && !process.argv.includes('--no-vt')) {
  const { cycleKeyOf, cycleRange } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'cycle.mjs')).href);
  const rpc = async (fn, args) => { const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    if (!r.ok) throw new Error(fn + ' HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120)); return r.json(); };
  for (const job of vtJobsFor(Date.now(), cycleKeyOf, cycleRange)) {
    try {
      const [book, roster] = await Promise.all([rpc('vt_book', { p_from: job.from }), rpc('vt_roster_at', { p_on: job.to })]);
      const rr = await fetch(`${env.SUPABASE_URL}/rest/v1/vt_uploads?select=kind,state,extract_on,committed_at&state=eq.committed&order=id.desc&limit=400`, { headers: H });
      const receipts = rr.ok ? await rr.json() : [];
      /* spec 074: the score's live inputs, read like the book (service key, read-only). Before migration-074 is applied both
         reads fail and the digest says so on the card (rule-book targets; "no dialled leads loaded") — never a nought. */
      const targets = await rpc('vt_targets_get', {}).then((v) => (v && v.rows) || [], (e) => { console.warn('vt targets not read — ' + String(e.message || e).slice(0, 120)); return []; });
      const leads = await rpc('vt_dialled_leads', { p_from: job.from, p_to: job.to }).then((v) => Object.fromEntries(((v && v.rows) || []).map((r) => [r.code, +r.leads || 0])),
        (e) => { console.warn('vt dialled leads not read — ' + String(e.message || e).slice(0, 120)); return null; });
      const body = await page.evaluate((a) => {
        if (!(window.VTPublish && window.VTEngine && window.VTStation)) return '';
        if (window.VTPages && window.VTPages.setScoreInputs) window.VTPages.setScoreInputs({ targets: a.targets, leads: { [a.key]: a.leads } });
        return JSON.stringify(window.VTPublish.buildDigest(window.VTEngine.bookFromRpc(a.book), window.VTStation.rosterFromRpc(a.roster), a.key, a.receipts));
      }, { book, roster, key: job.key, receipts, targets, leads });
      if (!body) { console.log('vt-digest ' + job.key + ' skipped — this build carries no VTPublish'); continue; }
      const d = JSON.parse(body);
      vtBuilt.push({ job, body, empty: d.empty === true, n: (d.agents || []).length });
      /* --vt-dump=<dir> (spec 077): the built VT digest saved locally for inspection, dry run or not — nothing else */
      const vtDumpTo = (process.argv.find((a) => a.startsWith('--vt-dump=')) || '').slice(10);
      if (vtDumpTo) { fs.mkdirSync(vtDumpTo, { recursive: true }); fs.writeFileSync(path.join(vtDumpTo, 'vt-digest-' + job.key + '.json'), body); }
      console.log('vt-digest ' + job.key + ' built — ' + (d.empty ? 'EMPTY, ' : '') + (d.agents || []).length + ' agents, ' + Math.round(body.length / 1024) + ' KB');
    } catch (e) { console.warn('vt-digest ' + job.key + ' skipped — ' + String(e && e.message || e).slice(0, 160)); }
  }
  /* THE KPIs READ WHILE THE VT UPLOADS ARE BEHIND (owner 2026-12-02: "the kpi need to read on the VT today as well"):
     when the live business month is stale, its four sales and fitment tiles carry the month just closed, final, as that
     month published them (VTEngine.withPrevious — the engine decides, this only hands it the two digests it built). */
  {
    const live = vtBuilt.find((v) => v.job.live), prev = vtBuilt.find((v) => !v.job.live);
    if (live && prev) {
      const VTE = (await import('node:module')).createRequire(import.meta.url)(path.join(ROOT, 'nicks_code', 'vt-engine.js'));
      const ld = JSON.parse(live.body);
      if (ld.period && ld.period.stale && typeof VTE.withPrevious === 'function') {
        live.body = JSON.stringify(VTE.withPrevious(ld, JSON.parse(prev.body)));
        console.log('vt-digest ' + live.job.key + ' is stale (newest upload ' + ld.period.newestOn + ') — its sales and fitment tiles carry ' + prev.job.key + ' (final)');
      }
    }
  }
  if (errs.length > errsBeforeVt) { console.warn('page errors during the VT builds (ignored for the VAS digest): ' + errs.slice(errsBeforeVt, errsBeforeVt + 3).join(' | ')); errs.length = errsBeforeVt; }
}
await b.close(); server.close();
if (errs.length) { console.error('page errors: ' + errs.slice(0, 3).join(' | ')); process.exit(1); }

const p = JSON.parse(payload) || { agents: [] };   // null = the engine has nothing to publish (no Agent List) → refused below
const withDays = p.agents.filter(a => a.days && a.days.length).length;
const withScore = p.agents.filter(a => a.score != null).length;
console.log(`digest built by the deployed engine: ${p.agents.length} agents · ${withScore} with a score · ${withDays} with day rows · ${(p.weeks || []).length} weeks · ${Math.round(payload.length / 1024)} KB` + (p.empty ? ' · EMPTY month (no figures yet)' : ''));
if (!p.agents.length) { console.error('empty digest — refusing.'); process.exit(1); }
/* an EMPTY month legitimately has no day rows and no scores; a month with data must carry both */
if (!p.empty && (!withDays || !withScore)) { console.error('the new fields are missing — is site/pulse the current build?'); process.exit(1); }
if (p.empty && p.agents.some((a) => a.sales != null || (a.days && a.days.length))) { console.error('an empty-month payload carries figures — refusing (absence is not a nought).'); process.exit(1); }

/* --out <file>: keep the built digest on disk, so a guard (verify-composite-recompute.mjs <file>) can
   prove a new build's numbers BEFORE anything is published (2026-09-28) */
{ const i = process.argv.indexOf('--out'); if (i > 0 && process.argv[i + 1]) { fs.writeFileSync(process.argv[i + 1], payload); console.log('digest written to ' + process.argv[i + 1]); } }
for (const c of cycleBuilt) console.log((APPLY ? 'will write ' : 'would write ') + 'kv:' + c.job.name + ' — cycle ' + c.period.from + '..' + c.period.to + ' (' + (c.job.complete ? 'complete' : 'in progress') + '), ' + c.n + ' agents, ' + Math.round(c.body.length / 1024) + ' KB');
for (const rb of rangeBuilt) console.log((APPLY ? 'will write ' : 'would write ') + 'kv:' + rb.job.name + ' — custom range ' + rb.job.from + '..' + rb.job.to + ' (' + rb.job.why + '), ' + rb.n + ' agents' + (rb.reports.length ? ' + ' + rb.reports.map((x) => x.kind).join(' + ') : ' (no report built)') + ', ' + Math.round(rb.body.length / 1024) + ' KB');
for (const x of rangeResults) console.log((APPLY ? 'will mark ' : 'would mark ') + x.key + ' ' + x.status + (x.reason ? ' — ' + x.reason : ''));
/* ---- THE LIVE KEY'S MONTH RULE — ROLLOVER GRACE (2026-10-01, kept by spec 002) ---- This tool writes Storage directly, so the Worker's 409 never
   sees it — it asks the SAME rule itself (worker/src/rules.mjs, imported): the current month always; the month
   just closed only while the live key does not already hold the current month; nothing older. A refused live
   write still files the month's own history key; the report keys follow the live key. Since spec 002 the tool no longer
   NEEDS the grace (the empty current month publishes), but the rule stays: an older month never takes the live key. */
const { liveDigestAllowed, digestSalesDays, coversFewerDays } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'rules.mjs')).href);
/*EMPTY-FENCE-BEGIN*/
/* Contract C2 (spec 002), mirrored from the Worker's `empty_over_data`: an EMPTY payload never replaces a NON-empty
   live digest of the SAME month (a stale tab or a tool run on an old state). `live` = {from, empty} as the live pointer
   states it. Another month (the rollover) or an empty live key is fine. */
const emptyOverData = (payloadIsEmpty, from, live) => !!(payloadIsEmpty && live && live.from
  && String(live.from).slice(0, 7) === String(from).slice(0, 7) && !live.empty);
/*EMPTY-FENCE-END*/
const liveStateNow = async () => {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.kv:agent-digest&select=value,updated_at`, { headers: H });
  if (!r.ok) throw new Error('live digest not read (HTTP ' + r.status + ')');
  const row = (await r.json())[0];
  if (!row) return { from: '', empty: false, days: null, value: null, rowAt: '' };                    // nothing has ever been live
  let v = row.value || {}; if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = {}; } }
  if (typeof v.period === 'string' && Number.isFinite(v.days)) return { from: v.period, empty: v.empty === true, days: v.days, value: v, rowAt: row.updated_at };   // stamped on the pointer since 2026-10-01 (empty since spec 002)
  let t = String(v.data || '');
  if (!t && v.store) { const s = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${v.store}`, { headers: H }); if (s.ok) t = await s.text(); }
  /* a row whose digest will not read is "could not tell", never "nothing live" — fail closed (review, 2026-10-01) */
  if (!t) throw new Error('the live digest has a row but its object did not read');
  const d = JSON.parse(t);
  return { from: String((d.period || {}).from || ''), empty: d.empty === true, days: digestSalesDays(d), value: v, rowAt: row.updated_at };
};
/* what a live write would do — said in the dry run too (a read-only look at the live pointer) */
const fenceVerdict = async (mk, body) => {
  if (mk) return { write: true, why: '' };
  const pj = JSON.parse(body);
  const from = String((pj.period || {}).from || '');
  const live = await liveStateNow();
  if (emptyOverData(!!pj.empty, from, live))
    return { write: false, why: 'live key NOT written — an empty ' + from.slice(0, 7) + ' may not replace the live ' + live.from.slice(0, 7) + ', which already has data (empty_over_data)' };
  const liveFrom = live.from;
  if (!liveDigestAllowed(from, liveFrom, Date.now()))
    return { write: false, why: 'live key NOT written — ' + (from || 'no period') + ' may not replace the live ' + (live.from || 'nothing') + ' (current month always wins; the month just closed only until it publishes)' };
  /* half-loaded figures wait, by the Worker's own rule (Spec Kit 086 R12). --allow-fewer-days: a person has checked them */
  const days = digestSalesDays(pj);
  if (!pj.empty && !process.argv.includes('--allow-fewer-days') && coversFewerDays(from, days, liveFrom, live.days))
    return { write: false, held: { at: (live.value.held && live.value.held.at) || new Date().toISOString(), days, live: live.days }, value: live.value, rowAt: live.rowAt,
      why: 'live key NOT written — it covers ' + days + ' sales days and the live one ' + live.days + ' (partial_month); agents keep the live figures' };
  return { write: true, why: '' };
};
const liveEmpty = jobs.some((j) => !j[0] && (JSON.parse(j[1]) || {}).empty);
const describe = (mk, body) => { const pj = JSON.parse(body); const per = pj.period ? pj.period.from + '..' + pj.period.to : '?';
  return mk ? 'kv:agent-digest-' + mk + (liveEmpty ? ' (final)' : '') + ' — ' + pj.agents.length + ' agents, ' + per
    : 'kv:agent-digest (LIVE) — ' + (pj.empty ? 'EMPTY ' : '') + pj.agents.length + ' agents, ' + per; };
/* THE VT KEYS' FENCE is the Worker's own rule (rules.mjs vtDigestFence) asked against each key's own pointer row — this tool
   writes Storage directly, so the Worker's 409 never sees it. A pointer that cannot be read refuses ("could not tell"). */
/* ORDERED AND COMPARE-AND-SET (spec 071 security review LOW-3, 2026-11-23) — the same rule as the Worker's POST /api/kv:
   the fence is asked with the key's pointer (vtPointerView: its month, agent count, as-at day and build time) as the REPUBLISH
   PATH ({tool:true} — the one writer that may refresh a closed month's "(final)"), so this tool never files older figures over
   newer ones; then the pointer is CLAIMED by a PATCH filtered on the updated_at it was read at (or created, when there was none)
   BEFORE the blob is written, and only then turned into the new version. A pointer that moved in between (a station published
   while this ran) is re-read and the fence asked again, up to three times; a claim that is never released expires after 2 min. */
const { vtDigestFence, vtPointerView } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'rules.mjs')).href);
/* the latest VT upload REVERT (migration-075): figures published before it were built from a book that held the reverted file,
   so the fence lets the corrected ones replace them (rules.mjs vtDigestFence opts.revertedAt). null = no revert ever. */
const VT_REVERTED_AT = await fetch(env.SUPABASE_URL + '/rest/v1/vt_uploads?state=eq.reverted&select=result', { headers: H })
  .then((r) => (r.ok ? r.json() : [])).then((rows) => rows.map((x) => (x.result && x.result.reverted_at) || '').filter(Boolean).sort().pop() || null, () => null);
const VT_CLAIM_TTL_MS = 120000;   // KV_WRITING_TTL_MS in worker/src/index.mjs
const vtRowOf = async (key) => {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.${encodeURIComponent('kv:' + key)}&select=value,updated_at`, { headers: H });
  if (!r.ok) throw new Error('kv:' + key + ' pointer not read (HTTP ' + r.status + ')');
  const row = (await r.json())[0]; if (!row) return { row: null, value: null, view: null, at: '' };
  let v = row.value || {}; if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = {}; } }
  return { row, value: v, view: vtPointerView(v), at: String(row.updated_at || '') };
};
const vtRules = (q, method, body, prefer) => fetch(`${env.SUPABASE_URL}/rest/v1/rules${q}`, { method, headers: { ...H, 'Content-Type': 'application/json', Prefer: prefer }, body: JSON.stringify(body) });
async function vtPublishOne(vb, key, apply) {
  const body = JSON.parse(vb.body);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const own = await vtRowOf(key);
    const liveKey = key === 'vt-digest' ? '' : (((await vtRowOf('vt-digest')).view) || {}).period || '';
    const f = vtDigestFence(key, body, own.view, Date.now(), { liveKey, tool: true, revertedAt: VT_REVERTED_AT });
    if (f.error) { console.log((apply ? '' : 'would NOT write ') + 'kv:' + key + ' NOT written — ' + f.error); return; }
    if (!apply) { console.log('would write kv:' + key + ' — Vehicle Tracking ' + vb.job.key + (vb.empty ? ' (EMPTY)' : '') + ', ' + vb.n + ' agents, ' + Math.round(vb.body.length / 1024) + ' KB'); return; }
    const pq = '?key=eq.' + encodeURIComponent('kv:' + key), mark = new Date().toISOString();
    let claimed = false;
    if (own.row) {   // the claim: only if the pointer is still the version read above and nobody holds a live claim
      const cutoff = new Date(Date.now() - VT_CLAIM_TTL_MS).toISOString();
      const c = await vtRules(pq + '&updated_at=eq.' + encodeURIComponent(own.at) + '&or=' + encodeURIComponent('(value->>writing.is.null,value->>writing.lt.' + cutoff + ')'),
        'PATCH', { value: { ...(own.value || {}), writing: mark } }, 'return=representation');
      if (!c.ok) throw new Error('claim failed: ' + c.status + ' ' + (await c.text()).slice(0, 160));
      claimed = ((await c.json()) || []).length > 0;
    } else {         // no row yet: a plain insert — a row created meanwhile makes it fail (409), never overwritten blind
      const c = await vtRules('', 'POST', [{ key: 'kv:' + key, value: { writing: mark }, updated_by: 'digest-republish', updated_at: mark }], 'return=minimal');
      claimed = c.ok;
    }
    if (!claimed) { console.log('kv:' + key + ' moved while this ran (version_conflict) — re-reading and asking the fence again (attempt ' + (attempt + 1) + ' of 3)'); continue; }
    const store = 'raw/kv/' + key;
    const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'x-upsert': 'true' }, body: vb.body });
    if (!put.ok) {
      try { const v = { ...(own.value || {}) }; delete v.writing; await vtRules(pq, 'PATCH', { value: own.row ? v : { writing: null } }, 'return=minimal'); } catch { /* the claim expires */ }
      throw new Error('storage write failed: ' + put.status + ' ' + (await put.text()).slice(0, 160));
    }
    const now = new Date().toISOString();
    const r = await vtRules(pq, 'PATCH', { value: { store, ...f.pointer, size: vb.body.length, updated_at: now }, updated_by: 'digest-republish', updated_at: now }, 'return=minimal');
    if (!r.ok) throw new Error('rules write failed: ' + r.status + ' ' + (await r.text()).slice(0, 160));
    console.log('published ' + key + ' — Vehicle Tracking ' + vb.job.key + (vb.empty ? ' (EMPTY)' : '') + ', ' + vb.n + ' agents');
    return;
  }
  console.error('kv:' + key + ' NOT published — it kept moving (version_conflict three times); the next run publishes it');
}
async function vtPublishAll(apply) {
  for (const vb of vtBuilt) for (const key of vtKeysFor(vb)) {
    try { await vtPublishOne(vb, key, apply); }
    catch (e) { console.error('kv:' + key + ' NOT published — ' + String(e && e.message || e)); }   // VT never fails the VAS publish
  }
}
if (!APPLY) {
  await vtPublishAll(false);
  for (const [mk, body] of jobs) {
    let v;
    try { v = await fenceVerdict(mk, body); } catch (e) { v = { write: false, why: 'live pointer not read (' + String(e && e.message || e).slice(0, 100) + ')' }; }
    console.log((v.write ? 'would write ' : 'would NOT write ') + describe(mk, body) + (v.write ? '' : ' — ' + v.why));
  }
  console.log('\ndry run — nothing written. Re-run with --apply to publish.'); process.exit(0); }

jobs.sort((a, b) => (a[0] ? 1 : 0) - (b[0] ? 1 : 0));   // the live month is decided first (--history builds it last)
let liveWritten = false, heldMonth = '';   // heldMonth: the live month's own history copy waits too
/* ---- publish exactly where the Worker reads (the backfill tool's write, verbatim) ---- */
for (const [mk, body] of jobs) {
  if (!mk) {
    const v = await fenceVerdict(null, body);
    if (!v.write) {
      console.log(v.why);
      if (v.held) {
        heldMonth = String((JSON.parse(body).period || {}).from || '').slice(0, 7);
        const h = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.kv:agent-digest${v.rowAt ? '&updated_at=eq.' + encodeURIComponent(v.rowAt) : ''}&${encodeURIComponent('value->>updated_at')}=${v.value.updated_at ? 'eq.' + encodeURIComponent(v.value.updated_at) : 'is.null'}`, { method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ value: { ...v.value, days: v.held.live, held: v.held } }) });
        if (!h.ok) console.error('the hold could not be recorded (HTTP ' + h.status + '): agents are not told an update is in progress');
      }
      continue;
    }
    liveWritten = true;
  }
  if (mk && mk === heldMonth) { console.log('agent-digest-' + mk + ' NOT written — held with the live figures'); continue; }
  const keyName = mk ? 'agent-digest-' + mk : 'agent-digest';
  const store = 'raw/kv/' + keyName;
  const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, {
    method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'x-upsert': 'true' }, body });
  if (!put.ok) { console.error(keyName + ' storage write failed: ' + put.status + ' ' + (await put.text()).slice(0, 200)); process.exit(1); }
  /* upsert, not PATCH: a month never published before has no row to patch. */
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?on_conflict=key`, {
    method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'kv:' + keyName, value: mk ? { store, updated_at: new Date().toISOString() }
      : { store, period: String((JSON.parse(body).period || {}).from || ''), days: digestSalesDays(JSON.parse(body)), ...(JSON.parse(body).empty ? { empty: true } : {}), updated_at: new Date().toISOString() } }]) });   // the live pointer carries its period — the Worker's fence reads it cheaply
  if (!r.ok) { console.error(keyName + ' rules write failed: ' + r.status + ' ' + (await r.text()).slice(0, 200)); process.exit(1); }
  const pj = JSON.parse(body);
  console.log('published ' + keyName + (pj.empty ? ' (EMPTY month)' : '') + ' — ' + pj.agents.length + ' agents, ' + (pj.period ? pj.period.from + '..' + pj.period.to : '?'));
}
for (const [kind, body] of reportJobs) {
  if (!liveWritten) { console.log('agent-reports-' + kind + ' not written — the live digest was not'); continue; }
  const keyName = 'agent-reports-' + kind, store = 'raw/kv/' + keyName;
  const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'x-upsert': 'true' }, body });
  if (!put.ok) { console.error(keyName + ' storage write failed: ' + put.status + ' ' + (await put.text()).slice(0, 200)); process.exit(1); }
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?on_conflict=key`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'kv:' + keyName, value: { store, updated_at: new Date().toISOString() } }]) });
  if (!r.ok) { console.error(keyName + ' rules write failed: ' + r.status + ' ' + (await r.text()).slice(0, 200)); process.exit(1); }
  console.log('published ' + keyName);
}
/* THE BILLING-CYCLE KEYS — their own names, never the live key; the pointer says what it is */
for (const c of cycleBuilt) {
  try {
  const keyName = c.job.name, store = 'raw/kv/' + keyName;
  const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'x-upsert': 'true' }, body: c.body });
  if (!put.ok) throw new Error(keyName + ' storage write failed: ' + put.status + ' ' + (await put.text()).slice(0, 200));
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?on_conflict=key`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'kv:' + keyName, value: { store, period: c.period.from, kind: 'cycle', updated_at: new Date().toISOString() } }]) });
  if (!r.ok) throw new Error(keyName + ' rules write failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
  console.log('published ' + keyName + ' — ' + c.n + ' agents, ' + c.period.from + '..' + c.period.to);
  } catch (e) { console.error('cycle ' + c.job.name + ' NOT published — ' + String(e && e.message || e)); }   // the live key is already written; one cycle failing never undoes it
}
/* THE CUSTOM-RANGE KEYS (spec 006) — their own names, never the live key; each pointer says what it is. Each range is its
   own island: a failed write is logged, its request is NOT marked built (it stays waiting for the next run) and the run goes
   on. The reports go first and the digest last — the digest is what makes a range "built" for the Worker. */
const putRangeKey = async (keyName, body, from) => {
  const store = 'raw/kv/' + keyName;
  const s = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'x-upsert': 'true' }, body });
  if (!s.ok) throw new Error(keyName + ' storage write failed: ' + s.status + ' ' + (await s.text()).slice(0, 200));
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?on_conflict=key`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ key: 'kv:' + keyName, value: { store, period: from, kind: 'range', updated_at: new Date().toISOString() } }]) });
  if (!r.ok) throw new Error(keyName + ' rules write failed: ' + r.status + ' ' + (await r.text()).slice(0, 200));
};
for (const rb of rangeBuilt) {
  try {
    for (const { kind, body } of rb.reports) await putRangeKey('agent-reports-' + kind + '-' + rb.job.key, body, rb.job.from);
    await putRangeKey(rb.job.name, rb.body, rb.job.from);
    rangeResults.push({ key: rb.job.key, status: 'built' });
    console.log('published ' + rb.job.name + ' — ' + rb.n + ' agents, ' + rb.job.from + '..' + rb.job.to + (rb.reports.length ? ' + ' + rb.reports.map((x) => x.kind).join(' + ') : ''));
  } catch (e) { console.error('range ' + rb.job.key + ' NOT published — ' + String(e && e.message || e)); }
}
/* every range's outcome back onto its request ({status:'built'|'refused', reason?, statusAt} — range.mjs settleQueue) by
   COMPARE-AND-SET on the queue row's updated_at: a manager's request queued while this ran is never overwritten — a lost
   race re-reads and re-applies (constitution VI). Failing here is said and left for the next run, never fatal. */
if (rangeResults.length) {
  try {
    const qk = encodeURIComponent(RANGE_QUEUE_KEY);
    let settled = false;
    for (let attempt = 0; attempt < 3 && !settled; attempt++) {
      const rq = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.${qk}&select=value,updated_at`, { headers: H });
      if (!rq.ok) throw new Error('queue not read (HTTP ' + rq.status + ')');
      const row = (await rq.json())[0];
      if (!row) { console.log('custom-range queue row is gone — no status to write'); break; }
      let qv = row.value; if (typeof qv === 'string') { try { qv = JSON.parse(qv); } catch { qv = null; } }
      const next = settleQueue(queueList(qv), rangeResults, Date.now());
      const at = new Date(Math.max(Date.now(), (Date.parse(row.updated_at) || 0) + 1)).toISOString();
      const w = await fetch(`${env.SUPABASE_URL}/rest/v1/rules?key=eq.${qk}&updated_at=eq.${encodeURIComponent(row.updated_at)}`, {
        method: 'PATCH', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ value: { v: 1, requests: next }, updated_by: 'digest-republish', updated_at: at }) });
      if (!w.ok) throw new Error('queue write failed: ' + w.status + ' ' + (await w.text()).slice(0, 200));
      settled = ((await w.json()) || []).length > 0;
      if (!settled) console.log('custom-range queue moved while this ran — re-reading (attempt ' + (attempt + 2) + ' of 3)');
    }
    console.log(settled ? 'custom-range queue: ' + rangeResults.map((x) => x.key + ' ' + x.status).join(', ')
      : 'custom-range queue NOT updated — it kept moving; the next run settles it');
  } catch (e) { console.error('custom-range queue NOT updated — ' + String(e && e.message || e)); }
}
await vtPublishAll(true);   // the Vehicle Tracking keys last: their own names, their own fence, never the VAS keys (spec 071)
console.log('done. The Worker edge/memory caches hold old copies for up to 5 minutes.');
