/**
 * Chatterbox AgentOS — API Worker
 * Auth + shared app state (kv) + Tracker EOD rows + BI money rows + /api/ask.
 * Data: Supabase (service key as secret). AI: Workers AI (see DEFAULT_MODEL below).
 * IRON RULE: the LLM explains numbers, it never computes them.
 */
import { db } from './db.mjs';
import { signinClient } from './signin-client.mjs';
import { login, completeTotp, logout, session, hashPassword, changePassword } from './auth.mjs';
import { verifyTurnstile } from './twofa.mjs';
import { retrieveKB } from './kb.mjs';
import { getCoaching, rollUp, sessionsForAgent, withinWindow, snapshotCoachingWave } from './coaching.mjs';
import { PORTAL_ROLES, PORTAL_ALLOWED, loadDigest, reportsRequest, listDigestMonths, overview, overviewRequest, cmVtOption, cmCoaching, coachingOthers, agentDetail, normCb } from './portal.mjs';
import { helpRequest, helpList, helpDetail, helpStage, actionsList, actionSet, failsList, failSet, failDetail, syncCoaching, helpMine, helpCloseOwn, helpConfirm, helpPulse } from './help.mjs';
import { campaignMoves, setCampaignMove } from './moves.mjs';
import { digestSalesDays, coversFewerDays, VAS_MIN_KEEP_SHARE, liveDigestAllowed, emptyOverData, referralsReadAllowed, kvWriteAllowed, digestEmptiness, kvKeyValid, isFullScope, canUpload, isVtDigestKey, vtDigestFence, vtDigestReadAllowed, VT_DIGEST_MAX } from './rules.mjs';   // the live digest's month rule, incl. the rollover grace (2026-10-01)
import { hubIdsOf, coachingList, coachingCreate, kpiList, kpiWrite, COACH_TABLES, KPI_TITLES } from './hubs.mjs';
import { draftsGet, draftsPost } from './drafts.mjs';
import { loadCmContext, eodMarkdown, cmOverviewBody, cmSettingsBody, cmSettingsApply, rosterTargets, listTargetGroups, listTargetGroupValues } from './campaign.mjs';
import { syncAgentLogins, syncTeamLeaders, syncCampaigns, publishAgentList } from './provision.mjs';
import { runHealthChecks, dailySnapshots, hygiene, logKvWrite, HEALTH_RECIPIENTS, SNOOZES_KEY, ALERTS_KEY, mergeSnoozes, snoozeRoute } from './health.mjs';
import { kickRunner } from './runner.mjs';
import { manifestAdd, reconcileManifest, sweepPendingUploads } from './manifest.mjs';
import { assistCreate, assistList, assistDetail, assistAct } from './assist.mjs';
import { usageTracker, recordOpen, recordAsk, pageOf, appFromPage } from './usage.mjs';   // the usage report (Spec Kit 028)
import { askLabeller } from './topics.mjs';   // one topic per help ask / CM request, after the answer (Spec Kit 029)
import { SUMMARY_MAX, summaryProblem, vasMonths, promptSafe, vasWriteAllowed } from './vas-summary.mjs';   // the Worker's small copy of the VAS state (Spec Kit 031)
import { vtIntakeRoute, vtPortalRoute, vtKvFence } from './vt.mjs';   // Vehicle Tracking: intake (Spec Kit 071, Phase C) + portal slices and the digest fence (Phase E)

// Hermes 2 Pro was deprecated 2026-05-30. Default: Llama 4 Scout (131k context —
// fits the entire software's digests without truncation). Fallback: Llama 3.3 70B.
// Swap without redeploy by setting rule 'ai_model' -> {"value":"@cf/..."}.
const DEFAULT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const FALLBACK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

// The framework the assistant actually knows (NBA Scoring Framework v3.0).
const KB = `THE CHATTERBOX — NBA SCORING FRAMEWORK v3.0 (reference knowledge).

TWO-CHECK SALES RULE (VALUE is checked before VOLUME):
- Check 1 VALUE: GWP per sale >= R99. Check 2 VOLUME: daily sales vs the agent's tenure target.
- PASS/PASS = On Target. FAIL/PASS = Value Issue (coach product mix & upselling). PASS/FAIL = Volume Issue (coach activity, pipeline, closing). FAIL/FAIL = Both Issues (value coaching takes priority).

TENURE DAILY SALES TARGETS: M1=3, M2=4, EXP-Courtesy=5, EXP-Cuddle=8. GWP/sale target is R99 for everyone.

DECISION LADDER — exactly ONE primary NBA per agent, checked top to bottom, first trigger wins:
LEVEL 1 Protect the Business (P1): R1 Zero Attendance (attended no scheduled days); R2 Critical QA Failure (QA < 80%); R2A-3 Critical Compliance Fail (>=4 critical fails OR CFR >= 30%); R3 Attendance Risk (attendance < 80%).
LEVEL 2 Protect the Revenue (P2): R2A-2 Compliance Risk (2-3 fails OR CFR 10-<30%); R4 GWP Value Failure (GWP/sale < R99); R4A Critical Sales-Volume Failure (value clears R99 but sales < 70% of target); R5 Moderate QA Risk (QA 80-89%); R6 Low Sales Achievement (sales 70-89% of target).
LEVEL 3 Improve the Skill (P3): R7 Critical Conversion Failure (conversion below tenure target); R8 Talk Time Below Target (< 150 min/day); R2A-1 Compliance Note (exactly 1 fail AND CFR < 10% — a logged coaching note, NEVER surfaced as a primary NBA).
LEVEL 4 Develop & Recognise (P4): R9 Developing Performer (90-99% of target, all other metrics in range); R10 Strong/Elite Performer (meeting or exceeding all key targets).

GRADUATED CRITICAL-FAIL RULE (R2A): CFR = critical fails / audited calls x 100. The tier is the HIGHER of the count band and the rate band.
- R2A-3: >=4 fails OR CFR >= 30%  ->  -10 composite, Elite BLOCKED, P1 48h compliance review, audit each fail, daily monitoring 10 days.
- R2A-2: 2-3 fails OR CFR 10-<30%  ->  -5 composite, Elite BLOCKED, P2 structured compliance coaching within 5 days, root-cause review, raised audit cadence.
- R2A-1: exactly 1 fail AND CFR < 10%  ->  -2 composite, Elite RETAINED, logged coaching note only.
- Tier 0: 0 fails. The penalty is CAPPED at -10 (never per-fail multipliers; a fail already auto-zeros its call inside QA).
HOW AN R2A FLAG CLEARS: R2A is re-evaluated every period. An R2A-2 flag clears when the agent's critical-fail position drops below the R2A-2 trigger in the next audit window — i.e. back to 0-1 fails AND CFR < 10% (Tier 0 or R2A-1). In practice: take no new critical fails, complete the 5-day structured compliance coaching and root-cause review, and pass the raised-cadence re-audits so CFR falls under 10%. If fails instead reach 4+ or CFR 30%+, it ESCALATES to R2A-3 (Elite stays blocked until cleared).

COMPOSITE SCORE (max 100). Weights: Avg GWP/Sale (Value) 25, Target Achievement (Volume) 20, QA 20, Total GWP peer-percentile 15, Conversion 10, Talk Time 5, Attendance 5. The critical-fail penalty is applied AFTER the weighted sum and reported as 'Adj'. Cancellations and Avg Attempts per Unique Lead are diagnostics only — never scored. All comparisons are within the agent's own tenure group.`;
// The software itself — apps, tabs, and the Manual tab's content — so the
// assistant can answer "how do I use this" and "what does X tab / colour mean".
const SOFTWARE_GUIDE = `THE CHATTERBOX AGENTOS — THE SOFTWARE ITSELF.
The AgentOS is one suite with two analytics apps, switched with the [Ops Analytics | VAS Analytics] toggle at the top. Users log in each time a tab opens; each user sees only the tabs they have permission for. Both apps share: the same logo, a Data Trust bar (source freshness — read it before trusting any number), an Upload Station, clickable agent names that open a full agent card with AI coaching, and this Ask AgentOS chat widget (bottom-right).

OPS ANALYTICS TABS:
- Command: Executive (command centre: production, quality, people, one controlled view) · Visual Brain (the floor as a living graph — agents, teams, campaigns, NBA rules coloured by priority; hover for info, it cannot be clicked).
- Sales Ops: Sales Production (dialler activity, activations, case pipeline) · Lead Management (per-agent funnel: open attempts, closures, conversion, cancellations — the daily lead report, live) · Session Dashboard (intraday snapshots per session).
- Quality & Risk: QA & Compliance (clean-sale control: pass rates, critical fails, coaching) · QA Agent Performance (the assessors' own output) · Agent Discipline (offenses, stage ladder, SLA breaches).
- People: Team Leader View (TL leaderboard, dual-check fleet, coaching tables — NBA v3.0) · Workforce (attendance/availability) · Agent Performance (per-agent scorecard: productivity × quality × attendance) · Manual (how to read the analytics — content below).
- Data: Upload Station (manual source uploads, validation, batch audit, exceptions) · Session Uploads (intraday snapshot slots 08:00/10:00/12:00/15:00/16:30) · Dictionary, Rules & Thresholds (every KPI definition, RAG threshold and rule — live-editable) · Training Guide (run the system in 20 min/week).

VAS ANALYTICS TABS: Dashboard · Month to Date · Weekly Reports · Daily Reports · Workforce · Agent Performance · Leaderboards · Coaching · Manual · Open Cases · Upload Station · Adjustments · Settings.

THE MANUAL TAB (both apps carry this content):
1. READ THE COLOURS FIRST — one traffic-light system everywhere: GREEN = on target (metric at or better than goal). AMBER = watch (slipping toward a problem). RED = act (below target; needs an owner and an action today). GREY = informational, no target set. Every KPI card shows value, target (e.g. "target >= 90%"), a trend arrow vs the previous period and a mini-sparkline; click a KPI for its full definition.
2. THE RULES BEHIND THE SCORES — the NBA v3.0 framework (two-check rule, decision ladder, R2A, composite — full detail in the framework section of this prompt).
3. HOW TO USE THE SOFTWARE — (a) check the Data Trust bar first: green fresh, amber/red stale — a chart on stale data is a confident wrong answer; (b) upload exports in the Upload Station — type auto-detected from headers, rejected rows logged with reasons, never silently dropped; (c) set filters and date range in the top bar — everything re-windows; (d) click any agent's name to open their full card: framework score, primary NBA, composite breakdown, graphs, peer comparison, AI coaching; (e) Ask AgentOS (this chat) answers about the numbers, the framework and the business — it never invents figures.
4. THE WEEKLY RHYTHM — daily: the system assigns one NBA per agent. Monday: the Team Leader confirms data, sets owners and due dates. During the week: coaching happens. Next review: clear the NBA if resolved, escalate if not. If a red number has no owned action, the system has failed.`;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
/* How long a compare-and-set writer's claim on a kv pointer stands before readers and other
   writers treat it as abandoned (the /api/kv CAS path, 2026-09-14). A fact-store upload is
   seconds; two minutes is a dead Worker, not a slow one. */
const KV_WRITING_TTL_MS = 120000;
const SHRINK_KEY = 'kv:vas-shrink-refused';   // the last VAS save refused for losing most of the store (health.mjs raises it)
/* THE LINE PAST WHICH A SAVE IS NOT UNPACKED (spec 013): the Worker's memory is ~128 MB; 32 MiB catches Ops' call store
   (132.7 MB). Since spec 031 vas-state is never unpacked at all (it is kept as it arrives), so the line applies to the
   other keys only. */
const KV_INFLATE_MAX = 32 * 1048576;
/* vas-state alone may unpack to 64 MB when the page declares both sizes (gz + size): it is streamed and checked
   against the trailer, never inflated whole here. Ported from the deployed Worker so a deploy from git keeps it. */
const VAS_STATE_MAX = 64 * 1048576;
/* Unpack only the START of a gzip body — enough to see its first characters — and stop. A corrupt gzip throws here.
   ONLY THE FIRST 16 KB GO IN (Spec Kit 031). Handing the unpacker the whole body let it inflate far more than the one
   chunk read back — a 1.5 MB VAS save is 20 MB unpacked. 16 KB of gzip is at most a few hundred KB of text. */
const GZIP_SNIFF_BYTES = 16384;
async function gzipStart(buf) {
  try {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const rd = new Blob([u8.subarray(0, GZIP_SNIFF_BYTES)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const dec = new TextDecoder(); let text = '';
    while (!text.trim() && text.length < 4096) { const n = await rd.read(); if (n.done) break; text += dec.decode(n.value, { stream: true }); }
    rd.cancel().catch(() => {});
    return { text };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}
/* THE UNPACKED SIZE WITHOUT UNPACKING (Spec Kit 031): gzip's trailer ends with ISIZE, the unpacked length mod 2^32,
   little-endian. Plausible only between (compressed − 1 KB) — gzip never shrinks a body by more than its headers — and
   1,100 × compressed (deflate's ceiling is ~1,032:1). Anything else is a truncated or garbled upload: null. */
function gzipIsize(u8) {
  if (u8.length < 18) return null;
  const n = (u8[u8.length - 4] | (u8[u8.length - 3] << 8) | (u8[u8.length - 2] << 16) | (u8[u8.length - 1] << 24)) >>> 0;
  return n >= u8.length - 1024 && n <= u8.length * 1100 ? n : null;
}

/* ONE LINE PER HEAVY REQUEST (Spec Kit 031, 2026-10-11 — Nick: "I get a lot of notification didnt reach the server, is
   something wrong with supabase or agent os"). Cloudflare killed 102 requests for exceeding resources on 9 Oct and
   nothing named them. Workers Logs (wrangler.toml [observability]) indexes the fields of a logged object, so each heavy
   route writes one: route, method, key, request bytes (the Content-Length header — no body is read), status, wall time,
   and on a refusal the first words of the answer (error answers are small JSON). A request Cloudflare KILLS writes no
   line of ours — its invocation log carries outcome = exceededResources and the URL; runbook.md queries both. */
const HEAVY_KV_GET = /^(vas-state|cb-facts-.+)$/;
function heavyRoute(method, path, url) {
  if (path === '/api/kv') {
    if (method === 'POST') return true;
    return method === 'GET' && HEAVY_KV_GET.test(url.searchParams.get('key') || '') && !url.searchParams.get('meta');
  }
  return path.startsWith('/api/upload-archive') || path === '/api/upload-file' || path === '/api/rake/page' || path.startsWith('/api/bi') || path.startsWith('/api/vt/');
}
async function heavyLog(req, res, t0) {
  try {
    const url = new URL(req.url);
    if (!heavyRoute(req.method, url.pathname, url)) return;
    const line = { ev: 'cbx_heavy', route: url.pathname, method: req.method, key: url.searchParams.get('key') || '',
      req_bytes: Number(req.headers.get('content-length')) || 0, status: res.status, ms: Date.now() - t0 };
    /* the reason is a SHORT CODE — the error's words up to its first colon ("wipe_blocked", "version_conflict"), or its
       first two words when it has none — never the message, which can name a file or an agent (review, 031) */
    if (res.status >= 400 && /json/.test(res.headers.get('content-type') || '')) {
      let e = ''; try { e = String((JSON.parse(await res.clone().text()) || {}).error || ''); } catch (x) { e = 'unreadable answer'; }
      line.reason = (e.includes(':') ? e.split(':')[0] : e.split(/\s+/).slice(0, 2).join(' ')).replace(/[^\w .\-]/g, '').slice(0, 40);
    }
    console.log(line);
  } catch (e) { /* a log line must never cost the request its answer */ }
}

/* EVERY UNPACK HERE COUNTS ITS BYTES AND STOPS AT A CAP (review F1, 031). A gzip's trailer can say anything; a few KB can
   unpack to gigabytes. countCap() passes bytes through until `cap`, then errors the stream — the reader gets
   {error:'too_large'} and nothing past the cap is ever held. */
function countCap(cap, seen) {
  let n = 0;
  return new TransformStream({ transform(c, k) { n += c.byteLength; if (seen) seen(c); if (n > cap) k.error(new Error('too_large')); else k.enqueue(c); } });
}
/* A gzip from a tab that declared nothing (a page cached from before 031): checked the OLD way — unpacked in full, once,
   streaming, under the cap — but nothing is kept: only the byte count and the first and last non-blank characters
   (a JSON object starts with { and ends with }). Old cost, old tabs only; current pages declare &gz= / &size=. */
async function gzipEnvelope(u8, cap) {
  let first = 0, last = 0;
  const seen = (c) => { for (let i = 0; i < c.length; i++) { const b = c[i]; if (b !== 0x20 && b !== 0x0a && b !== 0x0d && b !== 0x09) { if (!first) first = b; last = b; } } };
  try {
    const rd = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(countCap(cap, seen)).getReader();
    let size = 0;
    for (;;) { const n = await rd.read(); if (n.done) break; size += n.value.byteLength; }
    return { size, object: first === 0x7b && last === 0x7d };
  } catch (e) {
    const m = String((e && e.message) || e);
    return { error: /too_large/.test(m) ? 'too_large' : m };
  }
}
/* a plain body is a JSON object: first and last non-blank bytes are { and } (no parse) */
function plainIsObject(u8) {
  let i = 0, j = u8.length - 1;
  const blank = (b) => b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09;
  while (i < u8.length && blank(u8[i])) i++;
  while (j > i && blank(u8[j])) j--;
  return u8[i] === 0x7b && u8[j] === 0x7d;
}

/* THE WORKER'S OWN VIEW OF THE VAS STATE (Spec Kit 031). Three routes read kv:vas-state for themselves — the roster
   derivation (before any list is published), /api/campaign-stats and the AI's VAS block — and each parsed the WHOLE
   20 MB state: ~430 ms of CPU against the free plan's 10 ms, on every AI question. PULSE (the engine) writes a small
   side-copy after every acknowledged save, kv:vas-summary {state_version, roster, files, map, calls, months}
   (vas-summary.mjs says what it may hold — checked again HERE, so a copy planted by any other route is ignored).
     · the summary is for the state's current version → it is used;
     · it is valid but BEHIND (an old tab or a pagehide save moved the state on, a push failed) → it is still used,
       flagged stale:true — never the whole-state parse that got requests killed (review F2); the page catches it up;
     · there is no valid summary at all → the whole state, unpacked by streaming under KV_INFLATE_MAX. */
const sameStamp = (a, b) => !!a && !!b && (a === b || (Date.parse(a) === Date.parse(b) && !isNaN(Date.parse(a))));
/* A STORED OBJECT, READ ONLY FAR ENOUGH TO SEE WHETHER IT IS GZIP (spec 094). The rest is joined up by the runtime, never
   by us: until 29 Dec 2026 every chunk was read and queued again in JavaScript, which ran past the free plan's 10 ms of CPU
   on any store over about 1.5 MB — Cloudflare stopped it part-way and the browser held a 200 with the end missing. A line
   that drops still reaches the reader as an error (pipeTo aborts the other side). Node has no IdentityTransformStream; the
   bare TransformStream is the same thing there, and is only ever used by the tests. */
async function openStored(source) {
  const rd = source.getReader(), start = [];
  let size = 0, done = false;
  while (size < 2 && !done) { const n = await rd.read(); done = n.done; if (n.value && n.value.length) { start.push(n.value); size += n.value.length; } }
  rd.releaseLock();
  const lead = start.length === 1 ? start[0] : new Uint8Array(start.flatMap((c) => [...c]));   // more than one piece only when the first was a single byte
  const { readable, writable } = new (globalThis.IdentityTransformStream || TransformStream)();
  const join = async () => {
    const w = writable.getWriter();
    if (lead.length) await w.write(lead);
    if (done) { await w.close(); return; }
    w.releaseLock();
    await source.pipeTo(writable);
  };
  join().catch(() => {});   // the reader has already been told: either side failing errors the other
  return { gz: lead.length > 1 && lead[0] === 0x1f && lead[1] === 0x8b, body: readable };
}
async function storedText(env, store, cap) {
  const sr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY } });
  if (!sr.ok) return { status: sr.status };
  const { gz, body } = await openStored(sr.body);
  try { return { text: await new Response((gz ? body.pipeThrough(new DecompressionStream('gzip')) : body).pipeThrough(countCap(cap))).text() }; }
  catch (e) { return /too_large/.test(String((e && e.message) || e)) ? { status: 413, tooLarge: true } : { status: 500 }; }
}
async function vasView(env, DB) {
  const r = await DB.select(`rules?key=eq.${encodeURIComponent('kv:vas-state')}&select=value,updated_at`);
  if (!r || !r.length) return { error: 'no vas-state uploaded yet', status: 404 };
  const at = r[0].updated_at || '';
  try {
    const sr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:vas-summary')}&select=value`);
    const sv = sr && sr[0] && sr[0].value;
    if (sv && sv.store) {
      const got = await storedText(env, sv.store, SUMMARY_MAX);
      let s = null; try { s = got.text ? JSON.parse(got.text) : null; } catch (e) { s = null; }
      const problem = s ? summaryProblem(s) : 'unreadable';
      if (!problem) {
        const stale = !sameStamp(String(s.state_version), at);
        if (stale) console.warn('vasView: summary behind the state — served flagged stale');
        return { roster: s.roster, files: s.files, map: s.map, calls: s.calls, months: s.months, updated_at: at, source: 'summary', ...(stale ? { stale: true } : {}) };
      }
      console.warn('vasView: summary rejected (' + problem + ') — reading the whole state');
    } else console.warn('vasView: no summary yet — reading the whole state');
  } catch (e) { console.warn('vasView: summary unreadable — reading the whole state'); }
  const v = r[0].value || {};
  let S;
  try {
    if (v.store) {
      const got = await storedText(env, v.store, KV_INFLATE_MAX);
      if (got.text == null) return { error: got.tooLarge ? 'state too large to read here' : 'state blob unreadable: ' + got.status, status: got.status || 500 };
      S = JSON.parse(got.text);
    } else S = JSON.parse(String(v.data || '{}'));
  } catch (e) { return { error: 'state blob is not JSON', status: 500 }; }
  return { roster: Array.isArray(S.roster) ? S.roster : [], files: Array.isArray(S.files) ? S.files : [], map: S.map || {}, calls: S.calls || {}, months: vasMonths(S), updated_at: at, source: 'state' };
}

/* ARCHIVE NAMES (the relay): what the station calls a file, made safe for a storage path — the same rule on every route */
const archiveName = (s) => String(s || '').replace(/[^\w .()\-\[\]]/g, '_').slice(0, 120);
const ARCHIVE_MAX = 30 * 1048576;
/* PENDING ARCHIVE UPLOADS (review F3): raw/pending-uploads/<owner>@<hash16>-<rand>-<name>. The owner (the session's
   username, made path-safe) lets /start count a person's unfinished uploads and lets /complete refuse anyone else's. */
const PENDING_DIR = 'pending-uploads';
const PENDING_PER_USER = 5;
/* STORAGE REFUSES A KEY WITH `~` OR `[ ]` ("InvalidKey" — caught by the live probe on release, 11 Oct): the owner is
   separated by `@` (archiveOwner never leaves one) and brackets in the pending name become `_` (same length). */
const PENDING_SEP = '@';
const pendingName = (n) => String(n).replace(/[[\]]/g, '_');
const archiveOwner = (u) => String(u || 'unknown').toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 40) || 'unknown';
const objUrl = (env, p) => `${env.SUPABASE_URL}/storage/v1/object/${p.split('/').map(encodeURIComponent).join('/')}`;
/* POSTGREST ANSWERS AT MOST 1000 ROWS (Supabase max-rows) — a single `limit=20000` read silently returned the first 1000,
   so /api/agent-signins read "signed in on no days" for every later day (Spec Kit 014, W2). Pages of 1000 (moves.mjs does
   the same) ordered on a unique tiebreak, until a short page, the caller's `limit`, or the page budget (maxPages).
   `more` = the budget ran out before the rows did — the caller must SAY so, never pass a partial count off as whole.
   THE PAGE BUDGET (014 review W-R1). The 50-subrequest cap is not the binding limit on the FREE plan — its 10 ms of CPU
   is: every page is JSON the isolate parses. 12 pages of sign-ins (12,000 rows) is four times a real month (~3,000);
   select=* BI rows are wide, so GET /api/bi reads 5 pages (5,000 rows) per request and the caller carries on from
   next_offset. */
const PG_PAGE = 1000;
const PG_MAX_PAGES = 12;
const BI_GET_MAX_PAGES = 5;
async function selectPaged(DB, q, { limit = Infinity, maxPages = PG_MAX_PAGES, offset = 0 } = {}) {
  const rows = [];
  for (let p = 0; p < maxPages && rows.length < limit; p++) {
    const take = Math.min(PG_PAGE, limit - rows.length);
    const got = (await DB.select(q + '&limit=' + take + '&offset=' + (offset + rows.length))) || [];
    for (const r of got) rows.push(r);
    if (got.length < take) return { rows, more: false };
  }
  return { rows, more: rows.length < limit };
}
/* POST /api/bi writes in 800-row chunks after three calls (session, batch row, span delete), keeps two for removing a
   failed batch (W3) and one spare (014 review W-R2: the old 50 − 4 − 2 used all 50 when the last chunk failed):
   44 chunks = 35,200 rows; the largest real month-end file is 32,924 (42 chunks). The duplicate check is not in that
   count: when the body carries a batch row with a file hash, the batch insert IS the check (unique index
   batches_source_filehash_uq, migration-007) and the lookup runs only after a conflict, to name the earlier batch.
   A body needing more chunks cannot finish inside 50 subrequests — the cap would kill the cleanup with it — so it is
   refused before anything is written. */
const BI_CHUNK = 800;
const BI_MAX_CHUNKS = 50 - 3 - 2 - 1;
/** Remove a failed load's batch row so the same file can be uploaded again (W3). Its partial rows go first — they
    reference the batch (bi_active_cases_batch_id_fkey) — and the answer says what happened, including when it could not. */
async function removeFailedBiBatch(DB, batchId, span) {
  const id = encodeURIComponent(batchId);
  try { await DB.del('bi_active_cases?batch_id=eq.' + id); }
  catch (e) { /* e.g. the table is missing (no_table): the batch delete below says whether it mattered */ }
  try {
    await DB.del('batches?batch_id=eq.' + id);
    return { batch_removed: true, message: 'The load failed part-way, so its batch record (' + batchId + ') was removed — upload the same file again; until then ' + span + ' is incomplete.' };
  } catch (e) {
    return { batch_removed: false, message: 'The load failed part-way and its batch record (' + batchId + ') could NOT be removed (' + String((e && e.message) || e).slice(0, 120) + ') — a re-upload of this file will be skipped as already loaded until it is deleted.' };
  }
}
const REVIEW_REMOVALS = 5;
const COACHING_CRON = "3,23,43 * * * *";                 // the coaching-wave trigger (wrangler.toml crons) — its own invocation, its own subrequest budget
const TICK_CRON = '*/10 * * * *';
/* THE WIMPY LUNCH APP IS ITS OWN SERVICE (Spec Kit 018, 2026-10-09; Nick: "remove it from vas analytics and put that on
   vercel"). Its sign-in, menu, order, HighLevel ledger and retry run in wimpy-service/ (Vercel, or a container). This
   Worker answers 410 with the address on every former Wimpy route and refuses a wimpy-scoped session everywhere; the
   Wimpy retry that rode the coaching trigger at :07/:27/:47 (spec 015 R11) left with it, so two triggers again. The
   health alerts for the keys the service writes (kv:wimpy-hl-status, kv:wimpy-ledger-failed) stay in health.mjs.
   ONE address, written here, in site/_redirects and on the VAS Apps card — verify-wimpy-removal checks they agree. */
const WIMPY_URL = 'https://phoenix-wimpy.vercel.app';
/* WHICH TRIGGER IS THIS? AN EXPLICIT MATCH (spec 015, 2026-10-07). Until then anything that was not the tick ran the
   coaching wave — fine with two triggers, wrong with three, and a trigger added later would silently do the same.
   Matched on the minute field as a SET (whitespace and order forgiven — the 17 Sep "strict compare never matched" worry),
   the other four fields must be `*`; anything else is 'unknown', logged by name and run as the coaching wave (the old
   fallback — see scheduled()). No cron string at all (a hand-run scheduled(), as the roster suites do) is the tick. */
function cronKind(expr) {
  const s = String(expr || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'tick';
  const minutes = (e) => { const f = e.split(' '); return f.length === 5 && f.slice(1).every((x) => x === '*') ? f[0].split(',').sort().join(',') : null; };
  const m = minutes(s);
  if (m !== null) for (const [kind, e] of [['tick', TICK_CRON], ['coaching', COACHING_CRON]]) if (m === minutes(e)) return kind;
  return 'unknown';
}
/* who sees the health banner (Nick, 2026-09-15) — `nick` is Nicholas's second admin login */
/* HEALTH_RECIPIENTS lives in health.mjs since spec 078 (the snooze route needs it too) */                              // a publish removing this many agents gets a review note (never a refusal)

/* WHAT TRAVELS WITH THE ROSTER (2026-09-15). The Agent List names agents; two other things
   belong to the same record and are served beside it on every /api/roster answer:
     · leaders — team_leader_cbs (migration-018/040): the leaders' CB numbers, campaign, manager,
       so a leader dialling under their code is classed as a leader, never as a missing agent;
     · leavers — agent_list_leavers() (migration-041): everyone on a list in the last 90 days who
       is NOT on the current one, with the date of the first list that stopped naming them. The
       apps keep a leaver's facts attributed up to that date (Nick, 15 Sep: the 17 agents the
       14 Sep list removed had 49 sales and 205 h of talk credited to nobody). The archive says
       who left and when; no browser derives it. */
async function rosterExtras(DB) {
  /* A FAILED LOOKUP IS NOT AN EMPTY ANSWER (review, 2026-09-21). `.catch(() => null) || []` made a
     broken function indistinguishable from "nobody left / no aliases" — the exact silent shape the
     aliases exist to end. Each failure is logged and named in `degraded[]`, which travels with the
     payload so PULSE can say "the archive did not answer" instead of quietly resolving nothing. */
  const degraded = [];
  const ask = async (what, p) => { try { return (await p) || []; } catch (e) { degraded.push(what); console.error('rosterExtras ' + what + ' failed: ' + (e && e.message || e)); return []; } };
  const leaders = (await ask('leaders', DB.select('team_leader_cbs?select=leader_name,employee_code,campaign,manager,on_list_as_of')))
    .filter((l) => l && l.employee_code).map((l) => ({ name: l.leader_name, cb: normCb(l.employee_code), campaign: l.campaign || '', manager: l.manager || '', on_list_as_of: l.on_list_as_of || '' }));
  const leavers = (await ask('leavers', DB.rpc('agent_list_leavers', { p_days: 90 })))
    .filter((r) => r && r.code && r.left_on).map((r) => ({ code: String(r.code).toUpperCase(), name: r.name || '', sf: r.sf || '', callx: r.callx || '',
      tl: r.tl || '', campaign: r.campaign || '', tenure: r.tenure || '', target: r.target, start: r.start_date || '', last_on: r.last_on, left: r.left_on }));
  /* · aliases — agent_list_aliases() (migration-044, 2026-09-21): every earlier spelling of a code
       on the current list. The 18 Sep list re-typed twelve names and Salesforce kept the old ones,
       so ~206 September sales were credited to nobody; PULSE resolves an Owner through these when
       no live name matches. Reported, never invented: only spellings a list actually carried. */
  const aliases = (await ask('aliases', DB.rpc('agent_list_aliases', { p_days: 180 })))
    .filter((r) => r && r.code && r.name).map((r) => ({ code: normCb(r.code) || String(r.code).toUpperCase(), name: String(r.name), last_on: r.last_on || '' }));
  return { leaders, leavers, aliases, degraded };
}


/* ============ ONE ROSTER, EVERY STORE — the sync spine ============================
   Nick, 2026-08-28: "when I upload in the upload station in vas, ops must automatically
   update — make this never happen again." It had happened because Ops keeps its own copy
   of the Agent List and only re-ingested when a HUMAN OPENED OPS, so a list uploaded in
   VAS could sit unseen there for days (26-Aug list still showing Renolan/Grp13 on 28-Aug).

   This function is the single place that: builds the roster payload, refreshes the
   agent->team authorisation map, and MIRRORS the roster into Ops' own fact store. It is
   called from THREE independent triggers so no single hop can lose an update:
     1. GET /api/roster        — any dashboard polling (and PULSE's ?fresh=1 ping on upload)
     2. the CRON schedule      — every 10 minutes, whether or not anything is open
     3. POST /api/kv agent-digest — the digest push that follows every roster ingest
   Each write is fingerprint-gated, so repeat calls cost one small select and nothing else. */
/* THE MIRROR AND THE AUTHORISATION FLOOR, shared by both roster paths. Extracted
   2026-08-28 when the roster gained a second publisher: whichever app's list wins,
   Ops' boot copy and kv:agent-teams must follow the SAME payload, or the app that
   did not upload keeps painting yesterday's leaders. `roster` is payload.roster. */
async function mirrorRoster(env, DB, payload, who) {
  const roster = (payload && payload.roster) || [];
  /* AGENT-TEAMS SELF-REFRESH (Nick, 2026-08-27: "everytime the agent list is uploaded
     data must change"). kv:agent-teams is the portal's authorisation floor — merged in
     wherever the digest lacks a tl (portal.mjs loadDigest). It used to be written only
     by tools/provision-agent-logins.mjs, a hand-run tool, so a reorganised floor kept
     an old map until someone remembered to run it. Now the map follows the roster:
     whenever the fingerprint moves, it is rewritten from the same rows this payload
     serves. The provisioning tool's remaining job is LOGINS only. Best-effort — a
     failed write must never break /api/roster itself. */
  /* Compared against the STORED row's fingerprint, not isolate memory (adversarial
     review, 2026-08-27): a long-lived isolate whose memory matched could skip a
     needed write after an A→B→A roster revert. This path already paid for a
     multi-MB state download; one tiny select per uncached build (≤ every 120s)
     is noise, and the DB is the only truth worth trusting. */
  try {
    const cur = await DB.select(`rules?key=eq.${encodeURIComponent('kv:agent-teams')}&select=value`).catch(() => null);
    const dbFp = cur && cur[0] && cur[0].value && cur[0].value.fingerprint;
    /* `&& roster.length` matters as much here as it does on the mirror below: an empty
       or failed roster parse would otherwise write teams:{} and flatten the portal's
       authorisation floor (audit round 6, second pass). */
    if (dbFp !== payload.fingerprint && roster.length) {
      const teams = {}; for (const a of roster) if (a.code && a.tl) teams[a.code] = a.tl;
      await DB.insert('rules', [{ key: 'kv:agent-teams',
        value: { teams, fingerprint: payload.fingerprint, source: 'roster-sync', updated_at: new Date().toISOString() },
        updated_by: who || 'roster-sync', updated_at: new Date().toISOString() }], true);
    }
  } catch (e) {}

  /* ---- MIRROR THE ROSTER INTO OPS' OWN STORE (Nick, 2026-08-28) ----------------
     "this morning a new agent list was uploaded — agents were still in renolan and
     still grp13 when they had a new team leader and in m0."  Root cause: Ops keeps
     its own Agent List and only re-ingests when a HUMAN OPENS OPS. Nick uploads in
     VAS, so Ops sat on the 26-Aug list for two days — showing the old leader and the
     old tenure — and everything Ops publishes went with it. Its sync is correct when
     it runs (proven); it simply was not running.
     So the stored copy Ops PAINTS FROM on boot is kept current here, from the very
     roster this endpoint already serves. This is a mirror, not a second parser: the
     fields are copied across, nothing is derived. Ops still re-ingests through its
     own applyLoad on boot (non-negotiable 11) and that remains the authority for
     identity — this only guarantees the first frame is not two days old.
     Written only when the roster actually changed, and best-effort: a failure here
     must never break /api/roster itself. */
  try {
    const mirRow = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-mirror-fp')}&select=value`).catch(() => null);
    const mirFp = mirRow && mirRow[0] && mirRow[0].value && mirRow[0].value.fingerprint;
    if (mirFp !== payload.fingerprint && roster.length) {
      const norm = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const rows = roster.map((a) => ({
        cb_code: a.code, cb_norm: norm(a.code), agent_name: a.name,
        team_leader: a.tl, queue: a.campaign, tenure: a.tenure,
        callx_alias: a.callx || '-', sf_name: a.sf || a.name,
        target: a.target, start_date: a.start || null,
        _d: null, _batch: 'VASMIRROR',
      }));
      const objPath = 'raw/kv/cb-facts-AGENT_LIST';
      const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${objPath}`, {
        method: 'POST',
        headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'text/plain', 'x-upsert': 'true' },
        body: JSON.stringify(rows),
      });
      if (put.ok) {
        await DB.insert('rules', [
          { key: 'kv:cb-facts-AGENT_LIST', value: { store: objPath }, updated_by: 'roster-mirror', updated_at: new Date().toISOString() },
          { key: 'kv:roster-mirror-fp', value: { fingerprint: payload.fingerprint, n: rows.length, as_of: payload.as_of, updated_at: new Date().toISOString() }, updated_by: 'roster-mirror', updated_at: new Date().toISOString() },
        ], true);
      }
    }
  } catch (e) {}
}

async function rosterSync(env, DB, { fresh = false, who = 'roster-sync' } = {}) {
        /* short per-isolate cache (review, 2026-08-26): every open dashboard polls this
           every 10 min, and each uncached hit downloads + parses the multi-MB vas-state
           blob. Two minutes of staleness is invisible at a 10-minute poll cadence. */
        /* ?fresh=1 bypasses the isolate cache — PULSE pings this immediately after a roster
           ingest so the mirror below is written at once rather than up to two minutes later. */
        const rc = globalThis.__rosterCache;
        if (rc && Date.now() - rc.t < 120000 && !fresh) return rc.payload;
        /* THE ROSTER OF RECORD COMES FIRST (2026-08-28). This function also writes the Ops
           boot mirror and the portal's authorisation floor, so if it kept deriving from
           kv:vas-state it would quietly overwrite a list published from Ops with VAS's
           older one — the exact drift this whole change exists to end. When a record
           exists it IS the roster; the derivation below remains for the period before the
           first list is posted. */
        /* A SEEDED RECORD IS NOT A PUBLISHED ONE (audit, 2026-08-28). The cron seeds
           kv:roster-current from this very derivation so the record path is live before
           anyone uploads — but that seed is a COPY of kv:vas-state, not a list somebody
           published, and it was outranking the thing it was copied from: once seeded, a
           roster change in PULSE could never reach Ops again until a POST happened to
           succeed. A failed publish pinned the whole suite on a stale list with no way
           back, which is the exact fault this design exists to end. So a record wins only
           when it was PUBLISHED; a seed keeps tracking the derivation below and is
           rewritten whenever that moves. Guarded by verify-roster-propagation.mjs. */
        let seeded = null;
        {
          /* A READ THAT FAILS IS NOT "NO RECORD" (2026-09-21). Swallowing it here fell through to
             the vas-state derivation below, which carries a different fingerprint and so re-mirrored
             Ops' Agent List and the portal's agent-teams floor from VAS state instead of the
             published record — silently, for up to the cache's two minutes. Keep the cached roster
             if there is one, else answer with the error; never derive. */
          let cr = null;
          try { cr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-current')}&select=value,updated_at`); }
          catch (e) {
            console.warn('rosterSync: roster-current read failed — not deriving from vas-state', String(e && e.message || e));
            return rc ? rc.payload : { error: 'roster of record unreadable: ' + String(e && e.message || e), status: 503 };
          }
          const rec = cr && cr[0] && cr[0].value;
          if (rec && Array.isArray(rec.roster) && rec.roster.length && rec.source === 'seed') seeded = { rec, at: cr[0].updated_at || '' };
          else if (rec && Array.isArray(rec.roster) && rec.roster.length) {
            const payload = { fingerprint: rec.fingerprint, n: rec.roster.length, as_of: rec.as_of || '',
              file: rec.file || '', source: rec.source || '', uploaded_by: rec.uploaded_by || '',
              uploaded_at: rec.uploaded_at || '', state_updated_at: cr[0].updated_at || '', roster: rec.roster };
            globalThis.__rosterCache = { t: Date.now(), payload };
            await mirrorRoster(env, DB, payload, who);
            return payload;
          }
        }
        /* the engine's small summary when it is current, else the whole state (Spec Kit 031, vasView) */
        const S = await vasView(env, DB);
        if (S.error) return S;
        const roster = (S.roster || []).map(a => ({ code: a.code, name: a.name || '', tl: a.tl || '', campaign: a.campaign || '',
          tenure: a.tenure || '', callx: a.callx || '', sf: a.sf || '', target: a.target || null, start: a.start || '' }));
        let h = 0x811c9dc5;   // FNV-1a over sorted rows: stable across roster order
        for (const s of roster.map(a => [a.code, a.name, a.tl, a.campaign, a.tenure, a.callx, a.sf, a.target, a.start].join('|')).sort())
          for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
        const files = (S.files || []).filter(f => /^roster/.test(f.type || ''));
        const asOf = files.map(f => f.asOf || '').filter(Boolean).sort().pop() || '';
        const payload = { fingerprint: 'vas:' + h.toString(16), n: roster.length, as_of: asOf,
          file: (files[0] && files[0].name) || '', state_updated_at: S.updated_at || '', roster };
        globalThis.__rosterCache = { t: Date.now(), payload };
        /* Keep a stale SEED in step with what it was seeded from. Without this the record
           would still be serving the old roster to anything that reads it directly (the
           GET route's own record branch, PULSE's adoptRosterFromRecord), while the mirror
           below carried the new one — two answers to "who is on the list". */
        if (seeded && seeded.rec.fingerprint !== payload.fingerprint && roster.length) {
          const now = new Date().toISOString();
          await DB.insert('rules', [{ key: 'kv:roster-current', updated_by: 'seed-refresh', updated_at: now,
            value: { v: 1, fingerprint: payload.fingerprint, as_of: asOf, n: roster.length, roster,
              file: payload.file, source: 'seed', uploaded_by: 'seed-refresh', uploaded_at: now,
              replaced: { fingerprint: seeded.rec.fingerprint, as_of: seeded.rec.as_of || '', at: seeded.at } } }], true);
        }
  await mirrorRoster(env, DB, payload, who);
  return payload;
}

/* WHICH DASHBOARD WAS ACTUALLY OPENED, AND WHEN (2026-09-04). The freshness sentinel used to
   infer "somebody used Ops" from any staff sign-in, so a VAS-only day raised "AgentOS
   Analytics has not saved its config despite staff signing in" — a red banner over a
   dashboard nobody had opened. A boot is unmistakable (PULSE pulls vas-state; Ops asks
   kv-meta for its cb-facts- stores), so each is stamped here into ONE small row,
   kv:app-opened {vas, ops}, at most once per ten minutes per app, off the request path.
   The sentinel then asks the right question: opened since its last save, and still not
   saved 26 hours on. */
const OPEN_STAMP_MS = 10 * 60000;
function stampAppOpen(DB, ctx, app) {
  const mem = (globalThis.__appOpened = globalThis.__appOpened || {});
  const now = Date.now();
  if (mem[app] && now - mem[app] < OPEN_STAMP_MS) return;
  mem[app] = now;
  const work = (async () => {
    const cur = await DB.select(`rules?key=eq.${encodeURIComponent('kv:app-opened')}&select=value`).catch(() => null);
    const v = Object.assign({}, (cur && cur[0] && cur[0].value) || {});
    v[app] = new Date(now).toISOString();
    await DB.insert('rules', [{ key: 'kv:app-opened', value: v, updated_by: 'open-stamp', updated_at: v[app] }], true);
  })().catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(work);
}

/* WHO IS LOCKED TO THE PORTAL (2026-09-07). The lockdown used to key on the role name alone,
   so a campaign manager — a PORTAL role, because the Campaign Manager view lives in Agent
   Analytics — was refused /api/kv, /api/roster and every other management route even when
   Nick had granted them Ops and VAS Analytics: Dalwin signed in and PULSE sat on "Loading
   your data from Supabase…" forever (the 403s never reach the screen). The lock now follows
   the GRANT: a portal role with no management app is locked exactly as before (every agent,
   every team leader), while one that has been given 'ops' or 'vas' is a manager
   who also has a portal view. Deny-by-default is unchanged — the allow-list still decides
   which routes a locked user may call. */
/* 'tracker' left with the old tracker app (spec 071, Phase A). tools/vt-grant-tabs.mjs grants 'vas' + the VT tabs
   to every former tracker holder FIRST, so no account turns portal-only on this deploy. */
const MANAGEMENT_APPS = new Set(['ops', 'vas']);
function portalOnly(user) {
  if (!user || !PORTAL_ROLES.has(user.role)) return false;
  const apps = Array.isArray(user.apps) ? user.apps : [];
  return !apps.some((a) => MANAGEMENT_APPS.has(String(a)));
}
/* the answer every load / replace / delete route gives a session without the Upload Station (rules.mjs canUpload) */
const NO_UPLOAD = () => json({ error: 'Not permitted — this needs Upload Station access.' }, 403);

export default {
  /* THE SAFETY NET (Nick, 2026-08-28: "make this never happen again"). Every ten minutes,
     with nothing open anywhere, the roster is re-synced into Ops' store and the agent->team
     map. The browser triggers stay — this exists so that a missed ping, a closed laptop or a
     failed request can never again leave one app running on a different Agent List from the
     others. Fingerprint-gated: when nothing changed it is one small select and no writes. */
  async scheduled(event, env, ctx) {
    const DB = db(env);
    /* THE COACHING WAVE HAS ITS OWN TRIGGER (2026-09-16). Inside the ten-minute tick it failed every
       time: the roster sync and the health checks had already spent most of the Free plan's 50
       subrequests, and the wave's 29 Convex calls tipped it over — silently, because the tick
       caught the error and `wrangler tail` redacts the message. Run by hand it works (three waves,
       1,022 sessions). A second cron expression gets a second invocation with its own budget. */
    /* WHICH TRIGGER IS THIS? cronKind() above — tick, coaching, wimpy, or unknown (spec 015: it used to be "the tick,
       or else the coaching wave"). Every scheduled event is also stamped to kv:cron-log so the next such question is a
       read; `tick` stays in the stamp beside `kind` for whoever reads the older shape. */
    const cronStr = String(event.cron || '').replace(/\s+/g, ' ').trim();
    const kind = cronKind(cronStr);
    const isTick = kind === 'tick';
    ctx.waitUntil(DB.insert('rules', [{ key: 'kv:cron-log', value: { last: cronStr, at: new Date().toISOString(), tick: isTick, kind }, updated_by: 'cron', updated_at: new Date().toISOString() }], true).catch(() => {}));
    /* An UNKNOWN trigger keeps the pre-015 fallback — the coaching wave (review, 2026-10-07): on 17 Sep the strict compare
       never matched what Cloudflare handed over and the wave only ran because "not the tick" fell through to it. Doing
       nothing would silently stop the coaching snapshot on the next such surprise; the Wimpy retry is never a fallback. */
    if (kind === 'unknown')
      console.warn('[cron] unknown trigger "' + cronStr + '" — running the coaching wave as the fallback (known: ' + TICK_CRON + ' · ' + COACHING_CRON + ')');
    if (kind === 'coaching' || kind === 'unknown') {
      ctx.waitUntil((async () => {
        try { const cw = await snapshotCoachingWave(env, DB); console.info('[cron:coaching] ' + JSON.stringify(cw)); }
        catch (e) { console.warn('[cron:coaching] failed: ' + (e && e.message || e)); }
      })());
      return;
    }
    ctx.waitUntil((async () => {
      try {
        const p = await rosterSync(env, DB, { fresh: true, who: 'cron' });
        if (p && p.error) console.warn('[cron] roster sync: ' + p.error);
        else console.info('[cron] roster synced — ' + (p && p.n) + ' agents, fingerprint ' + (p && p.fingerprint));
        /* SEED THE ROSTER OF RECORD, ONCE, WITH NOBODY PRESENT (2026-08-28).
           kv:roster-current is created by whichever station next publishes a list — which
           means the new single-source path stays dormant until somebody happens to upload.
           That is the same "waiting for a human" weakness the whole change exists to
           remove, so the cron adopts what is already being served: the roster this sync
           just built, unchanged, moved into the record where both apps read it. Written
           ONLY when no record exists — a published list is never overwritten by a
           derivation — and a later list still supersedes it by date, as normal. */
        if (p && !p.error && Array.isArray(p.roster) && p.roster.length && !/^list:/.test(String(p.fingerprint || ''))) {
          const have = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-current')}&select=value`).catch(() => null);
          if (!(have && have[0] && have[0].value && (have[0].value.roster || []).length)) {
            /* KEEP THE FINGERPRINT THE SYNC JUST PRODUCED. Re-hashing the same rows under a
               different prefix gave the record `list:e0f9e8b3` while the mirror carried
               `vas:e0f9e8b3` — the same hash, judged unequal, so the mirror rewrote itself
               on every cron tick for ever. The seed IS the derived roster; it should say so.
               A genuine publish still arrives as `list:` and correctly forces a rewrite. */
            const now = new Date().toISOString();
            await DB.insert('rules', [{ key: 'kv:roster-current', updated_by: 'cron-seed', updated_at: now,
              value: { v: 1, fingerprint: p.fingerprint, as_of: p.as_of || '', n: p.roster.length,
                roster: p.roster, file: p.file || '', source: 'seed', uploaded_by: 'cron-seed',
                uploaded_at: now, replaced: null } }], true);
            globalThis.__rosterCache = null;
            console.info('[cron] roster of record seeded — ' + p.roster.length + ' agents, as of ' + (p.as_of || 'unknown'));
          }
        }
        /* LOGINS FOLLOW THE LIST (Nick, 2026-08-30). Anyone new on the Agent List
           gets an account they can sign in with; anyone no longer on it has theirs
           removed, so nothing accumulates. Gated on the roster FINGERPRINT, so a
           stable list costs one small select and this does nothing 143 ticks out of
           144. Every guard inside fails closed — see provision.mjs. */
        if (p && !p.error && Array.isArray(p.roster) && p.roster.length) {
          try {
            const g = await syncAgentLogins(DB, p.roster, p.fingerprint, { asOf: p.as_of, actor: 'cron' });
            if (g.skipped === 'unchanged') { /* the ordinary case: say nothing */ }
            else if (g.skipped) console.warn('[cron] agent logins NOT synced — ' + g.skipped + ' ' + JSON.stringify(g));
            else if (g.status === 'SUCCESS') {
              const n = (k) => (g[k] || []).length;
              console.info('[cron] agent list synced — +' + n('created') + ' created, ' + n('updated')
                + ' updated, -' + n('removed') + ' removed (' + g.agents_before + ' → ' + g.agents_after
                + ' accounts, ' + g.on_list + ' on the list)'
                + (n('created') ? ' new: ' + g.created.map((c) => c.cb).join(',') : '')
                + (n('removed') ? ' gone: ' + g.removed.map((c) => c.cb).join(',') : ''));
              /* Team leaders cannot be provisioned from a list that has no leader
                 rows and no leader CB numbers, so they are REPORTED rather than
                 invented. Silence here would let a leader with no login stay
                 unnoticed for weeks, which is exactly what happened to Hezron. */
              const L = g.leaders || {};
              if ((L.unrepresented || []).length)
                console.warn('[cron] team leaders on the list with NO account: ' + L.unrepresented.join(', '));
              if ((L.orphaned || []).length)
                console.warn('[cron] team leader accounts leading nobody on the list: '
                  + L.orphaned.map((o) => o.username + ' (' + o.name + ')').join(', '));
            }
            /* Never silently: a refusal or a validation failure is the whole point
               of having guards, and it must be visible in the log with its reason. */
            else console.warn('[cron] agent list NOT synced — ' + g.status + ': '
              + (g.detail || '') + ' ' + JSON.stringify(g.errors || g.reason || ''));
          } catch (e) { console.warn('[cron] agent login sync failed: ' + (e && e.message || e)); }

          /* CAMPAIGNS FOLLOW THE SAME LIST (Nick, 2026-09-03). A campaign named on the
             list for the first time is CREATED and named here so somebody sets its
             targets and owner; one no agent carries is DELETED (Nick, 2026-09-03). */
          try {
            const k = await syncCampaigns(DB, { actor: 'cron' });
            const n = (x) => (k[x] || []).length;
            if (k.status === 'SUCCESS' && (n('created') || n('deleted')))
              console.info('[cron] campaigns synced — +' + n('created') + ' created, -' + n('deleted') + ' deleted'
                + (n('created') ? ' NEW (needs targets + owner): ' + k.created.map((c) => c.label + ' (' + c.agents + ')').join(', ') : '')
                + (n('deleted') ? ' gone: ' + k.deleted.map((c) => c.label).join(', ') : ''));
            else if (k.status && k.status !== 'SUCCESS')
              console.warn('[cron] campaigns NOT synced — ' + k.status + ': ' + (k.detail || ''));
          } catch (e) { console.warn('[cron] campaign sync failed: ' + (e && e.message || e)); }

          /* LEADERS FOLLOW THE SAME LIST. Cheap when nothing has moved: one query over
             the current list and the leader accounts, no writes. */
          try {
            const t = await syncTeamLeaders(DB, { actor: 'cron' });
            const n = (k) => (t[k] || []).length;
            if (t.status === 'SUCCESS' && (n('created') || n('removed')))
              console.info('[cron] team leaders synced — +' + n('created') + ' created, -' + n('removed') + ' removed'
                + (n('created') ? ' new: ' + t.created.map((c) => c.username).join(',') : '')
                + (n('removed') ? ' gone: ' + t.removed.map((c) => c.username).join(',') : ''));
            else if (t.status && t.status !== 'SUCCESS')
              console.warn('[cron] team leaders NOT synced — ' + t.status + ': ' + (t.detail || ''));
            /* A leader on the list with no CB on file cannot be provisioned and must not
               vanish into a log nobody reads — this is how Hezron Pillay stayed invisible. */
            if ((t.unrepresented || []).length)
              console.warn('[cron] team leaders on the list with NO CB on file: ' + t.unrepresented.join(', '));
          } catch (e) { console.warn('[cron] team leader sync failed: ' + (e && e.message || e)); }
        }
      } catch (e) { console.warn('[cron] roster sync failed: ' + (e && e.message || e)); }

      /* PERSISTENCE HEALTH (save-reliability-plan P2/P4, after the 28–31 Aug silent
         save loss). Three independent jobs, each in its own try so one failure can
         never take the others — or the roster sync above — down with it:
           · the freshness sentinel: uploads arriving while neither state saves is
             the incident's signature, and it becomes an admin banner in both apps
             within one tick of starting;
           · daily gzipped snapshots of the two state blobs — the recovery point the
             incident never had (its data survived only because the raw-file relay
             happens to archive uploads);
           · hygiene: orphaned zz-* probe keys and write-log rows past 90 days. */
      try { await runHealthChecks(DB, { runnerExpected: env.GITHUB_RUNNER === 'on', env, wimpyUrl: WIMPY_URL }); }   // wimpyUrl: the kitchen board check (2026-11-24)
      catch (e) { console.warn('[cron] health checks failed: ' + (e && e.message || e)); }
      /* THE GITHUB KICK IS OFF (Nick, 2026-09-16: "my email keeps getting github emails saying failed …
         I dont want to be on any paid plans"). Every ask produced a billing-refused run and an email
         to Nick — nine on the morning of the 16th alone. kickRunner stays in runner.mjs for the day
         the account is unblocked; until then nothing here asks GitHub for anything. */
      if (env.GITHUB_RUNNER === 'on') {
        try { await kickRunner(env, DB); }
        catch (e) { console.warn('[cron] runner kick failed: ' + (e && e.message || e)); }
      }
      /* the coaching snapshot runs on its own cron trigger (COACHING_CRON above) — see scheduled() */
      try {
        const snaps = await dailySnapshots(env, DB);
        if (snaps.length) console.info('[cron] state snapshots: ' + snaps.join('; '));
      } catch (e) { console.warn('[cron] snapshots failed: ' + (e && e.message || e)); }
      try { await hygiene(env, DB); }
      catch (e) { console.warn('[cron] hygiene failed: ' + (e && e.message || e)); }
      /* a blob in raw/uploads/ the manifest does not know is re-added (2026-09-08: the lost ViciDial report) */
      try { const m = await reconcileManifest(env, DB); if (m.repaired.length) console.info('[cron] manifest repaired: ' + m.repaired.join('; ')); }
      catch (e) { console.warn('[cron] manifest reconcile failed: ' + (e && e.message || e)); }
      /* archive uploads that never completed (Spec Kit 031): two subrequests, oldest first, older than an hour */
      try { const p = await sweepPendingUploads(env); if (p.deleted.length || p.error) console.info('[cron] pending uploads swept: ' + p.deleted.length + (p.error ? ' (' + p.error + ')' : '')); }
      catch (e) { console.warn('[cron] pending sweep failed: ' + (e && e.message || e)); }
    })());
  },
  async fetch(req, env, ctx) {
    // CORS: the suite (pages.dev + preview subdomains) may call this API.
    const origin = req.headers.get('origin') || '';
    const okOrigin = origin === 'https://chatterbox-agentos.pages.dev' || /^https:\/\/[a-z0-9-]+\.chatterbox-agentos\.pages\.dev$/.test(origin);
    /* X-Cbx-Version is EXPOSED so a page can read the version stamp off a /api/kv response —
       a response header not named here is invisible to the page, the read-side twin of the
       Content-Encoding lesson below (2026-09-14, the fact-store lost-update fix). */
    const cors = okOrigin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Vary': 'Origin', 'Access-Control-Expose-Headers': 'X-Cbx-Version' } : {};
    /* EVERY HEADER A CLIENT SENDS MUST BE NAMED HERE. Content-Encoding was not, and
       PULSE's gzipped state save (28 Aug) set it — so for four days the browser refused
       to send the request at all and the whole floor's uploads stopped reaching the
       database, with "Cloud save failed (network)" as the only symptom. Content-Encoding
       is not CORS-safelisted; nor are most custom headers. Anything a client adds to a
       write belongs in this list, and diagnostics/verify-cors-headers.mjs fails if a
       client starts sending one that is missing.
       Note the cache: Access-Control-Max-Age keeps a browser on the previous answer for
       24 hours, so widening this list cannot rescue a client already being refused —
       the client must also stop sending the header. Both were done. */
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Cbx-Client,Content-Encoding,X-Cbx-Base', 'Access-Control-Max-Age': '86400' } });
    const t0 = Date.now();
    const res = await this.handle(req, env, ctx);
    await heavyLog(req, res, t0);   // one line per heavy request (Spec Kit 031)
    const h = new Headers(res.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v);
    /* a body that is ALREADY gzip (a large store kept compressed, spec 013) must go out as it is: without 'manual' the
       runtime would compress it a second time on top of the Content-Encoding it carries */
    return new Response(res.body, { status: res.status, headers: h, ...(h.get('Content-Encoding') ? { encodeBody: 'manual' } : {}) });
  },

  async handle(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname;
    const DB = db(env);
    /* THE USAGE REPORT (Spec Kit 028): track(user, event) writes one usage_events row via ctx.waitUntil — never awaited,
       failures dropped. Built HERE because the campaign-manager block below names its own context `ctx`. */
    /* …and (Spec Kit 029) a help ask or CM request is then labelled with ONE topic by Workers AI — the same models as
       /api/ask, inside the same waitUntil, after the answer; it never delays or fails the ask (worker/src/topics.mjs). */
    const track = usageTracker(DB, ctx, { label: askLabeller(env, DB, { models: [DEFAULT_MODEL, FALLBACK_MODEL] }) });
    try {
      // ---------- version gate (ONE check; was copy-pasted 8×) ----------
      // Outdated app copies (old tabs / bookmarked preview URLs) show stale ghost
      // data, and used to bulk-repush stale caches and resurrect wiped data. Refuse
      // to authenticate them, and refuse their writes — read-only until refreshed.
      const stale = req.headers.get('x-cbx-client') !== 'v5';
      const OUTDATED = { error: 'This tab is an OUTDATED copy of AgentOS. Close it, go to https://chatterbox-agentos.pages.dev and press Ctrl+Shift+R.' };
      const GATED_WRITES = ['POST /api/kv', 'DELETE /api/kv', 'POST /api/eod', 'POST /api/bi', 'DELETE /api/bi', 'POST /api/bi/raw',
        'POST /api/vt/upload/begin', 'POST /api/vt/upload/stage', 'POST /api/vt/upload/commit', 'POST /api/vt/upload/abandon',   // VT intake (spec 071)
        'POST /api/vt/targets'];   // VT cycle targets (spec 074)

      // ---------- auth ----------
      if (stale && (path === '/api/me' || (path === '/api/login' && req.method === 'POST'))) return json(OUTDATED, 426);
      if (path === '/api/login' && req.method === 'POST') {
        const lb = await req.json();
        /* HUMAN CHECK (Cloudflare Turnstile): login() runs it for the management-suite staff roles only, before any
           password work. Dark until TURNSTILE_SECRET is set — verifyTurnstile() skips cleanly when unset. */
        const turnstile = () => verifyTurnstile(env, lb && (lb['cf-turnstile-response'] || lb.turnstile), req.headers.get('cf-connecting-ip') || '');
        /* WHICH BROWSER, PAGE AND TYPING FACTS (10 Nov 2026, worker/src/signin-client.mjs): this one client sends them as
           x-cbx-signin, and migration-070's column default copies them onto every auth_log row of this sign-in. */
        const LDB = db(env, { 'x-cbx-signin': signinClient(req.headers.get('user-agent'), lb) });
        const r = await login(LDB, req, lb, ctx, { enforce: env.TWOFA_ENFORCE, exempt: env.TWOFA_EXEMPT, turnstile });   // ctx: audit writes finish after the response; enforce: 2FA rollout switch; exempt: named test accounts that skip the second step
        if (!r.ok) return json(r.human_check ? { error: r.error, human_check: true } : { error: r.error }, r.status);   // human_check: Agent Analytics shows the widget only when asked
        /* SECOND STEP for the AgentOS management suite: the password is proven but NO token is issued
           yet — the page completes /api/login/totp with the authenticator code. Agent Analytics / the
           hubs never reach this branch (login() only sets twofa for TWOFA_ROLES). */
        if (r.twofa) return json({ twofa: r.twofa, challenge: r.challenge, secret: r.secret, otpauth: r.otpauth, recovery_codes: r.recovery_codes });
        /* the sign-in itself reaches the usage report through auth_log's trigger; what only this route knows is WHICH
           app it happened in (the page sends `page`) — recorded as that app's first open */
        recordOpen(track, { user_id: r.user_id, username: r.user.username, role: r.user.role, team: r.user.team }, lb && lb.page, 'login');
        // token also in body: cross-origin pages use Bearer (cookie is same-origin only)
        return json({ user: r.user, token: r.token });
      }
      /* The sign-in page's public settings: the Turnstile SITE key (public by design — it is in every page that shows
         the widget). Served here so the human check is switched on/off with Worker settings alone, no page redeploy. */
      if (path === '/api/login-config' && req.method === 'GET')
        return json({ turnstile_sitekey: env.TURNSTILE_SITEKEY || '' });
      if (path === '/api/login/totp' && req.method === 'POST') {
        const b = await req.json();
        const r = await completeTotp(db(env, { 'x-cbx-signin': signinClient(req.headers.get('user-agent'), { page: b && b.page }) }), req, b, ctx);   // consumes the challenge, verifies the code, mints the session
        if (!r.ok) return json({ error: r.error }, r.status);
        recordOpen(track, { user_id: r.user_id, username: r.user.username, role: r.user.role, team: r.user.team }, b && b.page, 'login');
        return json({ user: r.user, token: r.token });
      }
      /* WIMPY ORDERING LEFT THIS WORKER (Spec Kit 018, 2026-10-09): the sign-in, the menu, the order, My orders and the
         retry all live in wimpy-service/ at WIMPY_URL. Every former route — with or without a session, whatever the
         method — answers 410 in words, so a cached old page fails by naming the new address. */
      if (path.startsWith('/api/wimpy/') || path.startsWith('/api/portal/wimpy/'))
        return json({ error: 'Wimpy ordering has moved to its own app — open ' + WIMPY_URL + ' and sign in with your CB number and password.' }, 410);

      // Referrals-pipe health: NO auth and NO data — booleans and counts only, so the
      // route/secrets/HighLevel legs can each be verified when the column reads 0.
      if (path === '/api/referrals/health') {
        const out = { route: true, hl_key: !!env.HL_API_KEY, hl_location: !!env.HL_LOCATION_ID };
        if (out.hl_key && out.hl_location) {
          try {
            const H = { Authorization: 'Bearer ' + env.HL_API_KEY, Version: '2021-07-28', Accept: 'application/json' };
            const r = await fetch(`https://services.leadconnectorhq.com/contacts/?locationId=${env.HL_LOCATION_ID}&limit=1`, { headers: H });
            out.hl_status = r.status;
            if (r.ok) { const d = await r.json(); out.hl_total = (d.meta && d.meta.total) || (d.contacts || []).length; }
            const cf = await fetch(`https://services.leadconnectorhq.com/locations/${env.HL_LOCATION_ID}/customFields`, { headers: H });
            out.hl_fields_status = cf.status;
            if (cf.ok) out.hl_fields = ((await cf.json()).customFields || []).length;
          } catch (e) { out.hl_error = String(e.message || e).slice(0, 200); }
        }
        const first = globalThis.__hlPages && globalThis.__hlPages['|'];   // the first page of the paged pull
        out.cache = first ? { age_s: Math.round((Date.now() - first.t) / 1000), rows: (first.d.rows || []).length } : null;
        return json(out);
      }

      const user = await session(DB, req);
      /* A WIMPY-SCOPED SESSION REACHES NOTHING HERE ANY MORE (Spec Kit 018, 2026-10-09). Until the move, /api/me and
         /api/logout answered one so the Wimpy page could show a name and sign out; the Wimpy service does both itself
         now, and the only session this Worker has any business with is a full one (or the referrals pull's). Refused
         above /api/me, above the agent-digest route, above the gate — every route alike. */
      if (user && user.scope === 'wimpy')
        return json({ error: 'This sign-in is for Wimpy orders only — open ' + WIMPY_URL + '.' }, 403);
      /* token_hash is the exact value stored in app_sessions — it identifies the live
         session and has no use in a browser, so it is stripped here rather than shipped
         into window.CBX_USER (audit round 4, 2026-08-28). */
      if (path === '/api/me') { if (!user) return json({ error: 'not signed in' }, 401);
        recordOpen(track, user, pageOf(req, url), 'boot');   // auth-gate's boot: one open per person × app per minute
        const { token_hash, ...safe } = user; return json({ user: safe }); }
      if (path === '/api/logout' && req.method === 'POST') { await logout(DB, user); return json({ ok: true }); }

      /* ---------- Agent Analytics: the ONE route the share link can reach ----------
         /agent/ is sent to the whole floor as a single link. Agents do not have accounts
         and are never asked for a password — Nick's call: a password is the thing that
         stops people looking, and a page nobody opens motivates nobody. So this route
         authorises on the LINK KEY, and sits above the session gate. Staff already signed
         in reach it on their session instead, which is how the app switcher works.

         THE BOUNDARY IS THIS HANDLER. The key unlocks nothing else: every route below
         still demands a session, so a link holder gets 401 from /api/kv, /api/bi,
         /api/eod, /api/ask and the rest. What it returns is not the dataset — it is the
         agent-safe digest PULSE publishes (see "AGENT ANALYTICS — THE DIGEST" in
         nicks_code/index.html): no case rows, no contact details, no coaching, nothing
         from Ops.

         KNOWN AND ACCEPTED: anyone holding the link can look up any colleague on the
         roster. That is the trade for zero-friction access. Rotating the key in `rules`
         (tools/agent-link.mjs --rotate) kills every outstanding link at once. */
      if (path === '/api/agent-digest' && req.method === 'GET') {
        /* THE PASSWORDLESS SHARE LINK IS RETIRED (Nick, 2026-08-24).
           This route used to authorise on `?k=<agent_link_key>` so the whole floor
           could open /agent/ with no password. Agent Analytics now signs people in
           with a CB number, and the security model that requires — an agent sees
           only their own figures — cannot hold while a single shared link still
           returns the entire 130-agent digest to anyone holding it.
           So the key no longer authorises anything, and `?k=` is ignored. Staff
           sessions keep working (that is what the app switcher uses); a link
           holder now gets the 401 below and the page shows the sign-in screen.
           tools/agent-link.mjs --rotate was run at the same time, so no
           outstanding link resolves either. */
        if (!user) return json({ error: 'Please sign in with your CB number.' }, 401);
        /* AND THE ROLE LOCKDOWN, RESTATED HERE ON PURPOSE.
           This handler sits ABOVE the session gate — it has to, because it used to
           authorise link holders who had no session — which means the central
           lockdown further down never sees it. Without this line an agent's own
           valid session walks straight into the whole 130-agent digest: every
           colleague's name, premium and commission. Caught by the live section of
           verify-agent-portal.mjs, which is exactly why that section exists.
           Any future route placed above the gate needs this same line. */
        if (portalOnly(user)) return json({ error: 'Not permitted.' }, 403);
        /* …AND THE SCOPE FENCES, for the same reason (Spec Kit 014, W4): the wimpy and referrals fences below never see
           this route, so a Wimpy sign-in on a staff account read the whole digest. Only a full session reads it. */
        if (!isFullScope(user)) return json({ error: 'Not permitted.' }, 403);

        // Edge-cached: hundreds of agents share one 5-minute copy, so Supabase sees
        // ~1 read per 5 minutes however many people open the link at once.
        const cache = caches.default;
        const ck = new Request(new URL('/__agent-digest', url.origin).toString(), { method: 'GET' });
        const hit = await cache.match(ck);
        if (hit) return hit;

        const r = await DB.select(`rules?key=eq.${encodeURIComponent('kv:agent-digest')}&select=value`);
        const v = r?.[0]?.value || {};
        let payload = String(v.data || '');
        if (!payload && v.store) payload = (await DB.storageGet('raw', v.store.replace(/^raw\//, ''))) || '';
        if (!payload) return json({ error: 'Nothing has been published yet. Check again a little later.' }, 404);
        const out = new Response(payload, { status: 200, headers: {
          'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
        ctx.waitUntil(cache.put(ck, out.clone()));
        return out;
      }

      // Everything below requires a session.
      if (!user) return json({ error: 'Sign in required.' }, 401);

      /* ---------- SESSION SCOPES ----------
         A wimpy-scoped session was refused above, straight after the session read (Spec Kit 018): it reaches nothing
         here at all. A REFERRALS-SCOPED SESSION (review L2, spec 002): minted by tools/sync-referrals.mjs for the
         scheduled pull, it may call GET /api/referrals and NOTHING else — whatever role the account behind it has. */
      if (user.scope === 'referrals' && !(path === '/api/referrals' && req.method === 'GET'))
        return json({ error: 'This sign-in is for the referrals pull only.' }, 403);

      /* ---------- AGENT ANALYTICS ROLE LOCKDOWN ----------
         THIS MUST STAY THE FIRST THING AFTER THE SESSION CHECK. Before agents
         had logins, every route below this line answered ANY valid session —
         which was safe only because the only sessions that existed belonged to
         management. Issuing ~130 agent logins without this block would hand
         every agent /api/kv, and /api/kv alone returns the entire 16.6 MB
         vas-state: every colleague's money, case rows and contact details.

         It is an ALLOW-LIST, deliberately. Deny-by-default means a route added
         to this Worker next month is closed to agents until somebody opens it
         on purpose — the opposite polarity (a deny-list) fails open, silently,
         exactly once, and that once is a POPIA incident. */
      if (portalOnly(user) && !PORTAL_ALLOWED.has(path))
        return json({ error: 'Not permitted.' }, 403);

      /* The campaign-manager context (assignments, SLA rules, blockage table,
         team-leader codes) — loaded once per request, read synchronously by
         authorise(). Team leaders need it too: their raise/confirm routes read
         the blockage table and SLA targets. */
      if ((user.role === 'campaign_manager' || user.role === 'team_leader' || user.role === 'admin' || user.role === 'exec')
          && (path.startsWith('/api/portal/cm/') || path === '/api/portal/cm-coaching' || path === '/api/portal/overview' || path === '/api/portal/agent'
            || path.startsWith('/api/portal/vt/') || (path === '/api/portal/tl/reports' && /^vt-/.test(url.searchParams.get('kind') || '')))) {   // spec 071: VT in a manager's scope
        try { await loadCmContext(DB); }
        catch (e) { if (user.role === 'campaign_manager') return json({ error: 'Could not load campaign assignments: ' + String(e.message || e).slice(0, 160) }, 503); }
      }

      // Write gate stays BELOW the session check — exactly where the six copies sat,
      // so a signed-out stale tab still gets 401 first, as it does today.
      if (stale && GATED_WRITES.includes(req.method + ' ' + path))
        return json({ error: 'Outdated app version — press Ctrl+Shift+R to refresh, then retry.' }, 409);

      /* ---------- PER-ACCOUNT THEME (Nick, 2026-08-30) ----------
         The suite still wears one skin; this is a personal override of it, stored
         on the account so it follows the person to whatever machine they sign in
         on. Two values only — the two the stylesheets actually define — because a
         value the apps cannot render is worse than no value at all.

         It is deliberately NOT on PORTAL_ALLOWED: Agent Analytics has no dark
         palette, so an agent saving 'dark' would get a light page and a stored
         lie. The lockdown refuses them here, which is the honest answer until
         that app has a dark skin of its own. */
      if (path === '/api/theme' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const t = String(b.theme || '');
        if (t !== 'light' && t !== 'dark') return json({ error: 'Theme must be light or dark.' }, 400);
        await DB.update(`app_users?username=eq.${encodeURIComponent(user.username)}`, { theme: t });
        return json({ ok: true, theme: t });
      }

      /* ---------- Agent Analytics portal ---------- */
      /* RUN ONE COACHING WAVE BY HAND AND SAY WHAT HAPPENED (2026-09-16) — the cron's warnings are
         redacted in `wrangler tail`, so a failing wave was invisible. Admin only. */
      if (path === '/api/coaching/wave' && user && user.role === 'admin') {
        try { const r = await snapshotCoachingWave(env, DB); return json({ ok: true, result: r }); }
        catch (e) { return json({ ok: false, error: String(e && e.message || e), stack: String(e && e.stack || '').split('\n').slice(0, 4) }, 200); }
      }
      if (path === '/api/portal/me' && req.method === 'GET') {
        recordOpen(track, user, pageOf(req, url), 'boot');   // Agent Analytics' boot
        return json({ user: { username: user.username, name: user.full_name || user.username,
          role: user.role, cb: normCb(user.cb), team: user.team || '' } });
      }
      /* VEHICLE TRACKING IN AGENT ANALYTICS (spec 071, Phase E): /api/portal/vt/overview, /api/portal/vt/agent and the
         VT kinds of /api/portal/tl/reports — slices of the PUBLISHED VT digest, scoped from the session (vt.mjs vtScope). */
      if (path === '/api/portal/vt/overview' || path === '/api/portal/vt/agent' || (path === '/api/portal/tl/reports' && /^vt-/.test(url.searchParams.get('kind') || ''))) {
        const vr = await vtPortalRoute(req, url, DB, user, globalThis.__cmCtx || null);
        return vr ? json(vr.body, vr.status) : json({ error: 'Unknown Vehicle Tracking route.' }, 404);
      }
      if (path === '/api/portal/overview' && req.method === 'GET') {
        /* ?month=YYYY-MM opens a published past month; anything else is the live digest — for agents and team leaders,
           exactly as before. For a CAMPAIGN MANAGER the page also sends ?period= (current | YYYY-MM | cycle-YYYY-MM |
           range-YYYY-MM-DD-YYYY-MM-DD — spec 006: an unbuilt range is queued in kv:cm-range-requests and answers 404 range_building)
           and ?tenure= (all | M0 | M1 | M2 | Exp | unset); both are validated and applied in portal.mjs
           overviewRequest and ignored for every other role (spec 001-cm-view-signoff, contract C2). */
        /* For a campaign manager the assistance half is fetched here and handed in — portal.mjs must not import
           assist.mjs (assist imports authorise from portal.mjs; a cycle fails at parse). HighLevel down → the sales
           half still renders and the page says the register is unreachable. */
        const r = await overviewRequest(env, DB, user, {
          month: url.searchParams.get('month') || '', period: url.searchParams.get('period') || '', tenure: url.searchParams.get('tenure') || '' }, {
          getAssist: async (digest) => {
            try { const a = await assistList(env, DB, user, digest, globalThis.__cmCtx || {});
              return a.status === 200 ? a.body : { error: (a.body && a.body.error) || 'Assistance unreachable.' }; }
            catch (e) { return { error: String(e.message || e).slice(0, 200) }; }
          } });
        return json(r.body, r.status);
      }
      /* THE CAMPAIGN MANAGER'S VIEW OF HIS TEAM LEADERS' COACHING (spec 001-cm-view-signoff, contract C3). Manager only
         (portal.mjs answers 403 to every other role) and scoped to the leaders of the manager's own campaigns. */
      if (path === '/api/portal/cm-coaching' && req.method === 'GET') {
        const digest = await loadDigest(DB, null);
        if (!digest) return json({ error: 'Nothing has been published yet. Check again a little later.' }, 404);
        const r = await cmCoaching(env, DB, user, digest, { tl: url.searchParams.get('tl') || '', period: url.searchParams.get('period') || '' });
        return json(r.body, r.status);
      }
      /* ---------- NIKOLA — the assistant, scoped to the caller ----------
         One fact, one explanation, one next action, about the caller's own
         results only. It is built on the SAME payload /api/portal/overview
         returns, so it cannot discuss a colleague for the simple reason that it
         is never shown one — the scoping is the existing authorise(), not a
         sentence in a prompt asking the model to behave.

         THE IRON RULE: the model explains numbers, it never computes them. It is
         told to quote only the figures it is given and to refuse rather than
         estimate, and the page prints those same figures beside the answer so a
         wrong sentence cannot become a wrong number. */
      if (path === '/api/portal/ask' && req.method === 'POST') {
        const ks = await DB.select('rules?key=eq.ai_kill_switch&select=value');
        if (!ks?.[0]?.value?.enabled) return json({ answer: 'Nikola is switched off at the moment. Everything else on this page still works.' });
        const digest = await loadDigest(DB);
        if (!digest) return json({ error: 'Nothing has been published yet.' }, 404);
        const r = await overview(env, DB, user, digest);
        if (r.status !== 200) return json(r.body, r.status);

        const b = await req.json().catch(() => ({}));
        const q = String(b.q || b.question || '').slice(0, 500);
        if (!q) return json({ error: 'Ask a question first.' }, 400);

        /* Only the figures — never the coaching free text, which carries customer
           detail and belongs on the page that already shows it, not in a prompt. */
        const slim = JSON.stringify({
          period: r.body.period, workingDays: r.body.workingDays,
          me: r.body.me || null, peers: r.body.peers || null,
          team: r.body.team || null, totals: r.body.totals || null,
          agents: (r.body.agents || []).map((a) => ({ name: a.name, code: a.code, sales: a.sales,
            target: a.target, pctT: a.pctT, gwpEx: a.gwpEx, qa: a.qa, att: a.att, ref: a.ref })),
          coaching: r.body.coaching ? { sessions: r.body.coaching.totals?.sessions,
            agentsWithCoaching: r.body.coaching.totals?.agents, byType: r.body.coaching.byType } : null,
        }).slice(0, 24000);

        const who = user.role === 'team_leader' ? 'a team leader, about their own team'
          : (user.role === 'agent' ? 'an agent, about their own results' : 'a manager previewing the page');
        const sys = 'You are Nikola, the assistant inside Chatterbox Agent Analytics. You are speaking to '
          + who + '.\n'
          + 'ANSWER IN THIS SHAPE: one fact, one short explanation, one next action. Three or four sentences, no more.\n'
          + 'THE IRON RULE: you EXPLAIN numbers, you never CALCULATE them. Quote only figures that appear in the DATA below, '
          + 'verbatim. Never add, average, project or estimate. If the answer needs a figure that is not there, say plainly '
          + 'which figure is missing instead of working one out.\n'
          + 'You can only see this person\'s own data. If asked about anyone outside it, say that you can only see their own '
          + 'results and stop — do not speculate.\n'
          + 'Money is South African rand. Write plainly, no jargon, no acronym they have not been taught: "GWP" is fine, '
          + '"pctT", "composite" and "R2A" are not. Never frame anything as failure; say what would move it.\n'
          + 'DATA (this is everything you can see):\n' + slim;

        const mrow = await DB.select('rules?key=eq.ai_model&select=value');
        let model = (mrow?.[0]?.value?.value) || DEFAULT_MODEL;
        let ai;
        try {
          ai = await env.AI.run(model, { messages: [{ role: 'system', content: sys }, { role: 'user', content: q }], max_tokens: 320 });
        } catch (e) {
          /* THE DAILY AI ALLOWANCE IS A REAL, RECURRING STATE, NOT A CRASH.
             Workers AI on the free plan stops at 10,000 neurons a day and throws
             4006. Letting that fall through to the generic 500 tells the agent
             "server error", which reads as the whole page being broken when the
             figures above it are perfectly fine. Say what happened. */
          const msg = String(e && (e.message || e));
          if (/4006|neurons|daily free allocation/i.test(msg))
            return json({ answer: 'Nikola has used up today’s question allowance and will be back tomorrow. '
              + 'Every figure on your other tabs is unaffected.', basis: 'Daily AI allowance reached' });
          try {
            model = FALLBACK_MODEL;
            ai = await env.AI.run(model, { messages: [{ role: 'system', content: sys }, { role: 'user', content: q }], max_tokens: 320 });
          } catch (e2) {
            const m2 = String(e2 && (e2.message || e2));
            if (/4006|neurons|daily free allocation/i.test(m2))
              return json({ answer: 'Nikola has used up today’s question allowance and will be back tomorrow. '
                + 'Every figure on your other tabs is unaffected.', basis: 'Daily AI allowance reached' });
            return json({ error: 'Nikola could not answer just now. Everything else on this page is unaffected.' }, 502);
          }
        }
        const answer = (ai && (ai.response || ai.result || '')) || '';
        if (!answer) return json({ error: 'Nikola could not answer that just now.' }, 502);
        recordAsk(DB, ctx, user, { question: q, answer, model, app: 'agent' });   // ask_log + the usage report, after the answer
        return json({ answer, basis: 'From your own published figures · ' + (r.body.period?.from || '') + ' to ' + (r.body.period?.to || '') });
      }

      /* ---------- THE TWO HUBS, PROXIED ----------
         The browser never reaches Convex. Neither hub authenticates: every one of
         their functions takes the leader's id as an argument, so a caller who
         supplies a different id reads and writes a different leader's records.
         The id here comes from app_users.hub_ids on the SESSION, so there is no
         request shape in which a team leader could ask for someone else's. */
      if (path === '/api/portal/hub/coaching') {
        const h = hubIdsOf(user);
        if (h.error) return json({ error: h.error }, h.status);
        try {
          if (req.method === 'GET') {
            /* THE LIVE LIST IS UNCHANGED (Convex, the leader's own profile). spec 002 C4 adds, from the kv:coaching snapshot,
               `others` — sessions on THIS leader's agents logged under another Hub profile (Dalwin's lead management) — and
               `coachingAt`, the copy's age stamp. A snapshot or digest failure is said (others: null + othersError) and never
               costs the leader their live list. */
            const live = await coachingList(h.ids);
            let extra;
            try {
              const dg = await loadDigest(DB, null);
              extra = dg ? await coachingOthers(env, DB, user, dg, { days: url.searchParams.get('days') || '', from: url.searchParams.get('from') || '', to: url.searchParams.get('to') || '' })
                : { others: null, coachingAt: null, othersError: 'Nothing has been published yet, so the Agent List is not known.' };
            } catch (e) { extra = { others: null, coachingAt: null, othersError: String((e && e.message) || e).slice(0, 160) }; }
            return json({ ...live, ...extra });
          }
          if (req.method === 'POST') {
            const r = await coachingCreate(h.ids, user, await req.json().catch(() => ({})));
            return json(r, r.error ? (r.status || 400) : 200);
          }
        } catch (e) {
          return json({ error: 'The Coaching Hub could not be reached: ' + String(e.message || e).slice(0, 200) }, 502);
        }
        return json({ error: 'Method not allowed.' }, 405);
      }
      /* COACHING DRAFTS (spec 004, 2026-10-05). A team leader's unfinished coaching documents, kept by the Worker until
         Submit sends them to the Hub (drafts.mjs). The same gate as the Hub routes; the owner is the session's user id. */
      if (path === '/api/portal/hub/coaching/drafts') {
        const h = hubIdsOf(user);
        if (h.error) return json({ error: h.error }, h.status);
        try {
          if (req.method === 'GET') { const r = await draftsGet(DB, user, { id: url.searchParams.get('id') || '' }); return json(r.body, r.status); }
          if (req.method === 'POST') { const r = await draftsPost(DB, user, h.ids, await req.json().catch(() => ({}))); return json(r.body, r.status); }
        } catch (e) {
          return json({ error: 'Your drafts could not be reached: ' + String(e.message || e).slice(0, 200) }, 502);
        }
        return json({ error: 'Method not allowed.' }, 405);
      }
      if (path === '/api/portal/hub/kpi') {
        const h = hubIdsOf(user);
        if (h.error) return json({ error: h.error }, h.status);
        try {
          if (req.method === 'GET') return json({ ...(await kpiList(h.ids)), titles: KPI_TITLES });
          if (req.method === 'POST') {
            const r = await kpiWrite(h.ids, await req.json().catch(() => ({})));
            return json(r, r.error ? (r.status || 400) : 200);
          }
        } catch (e) {
          return json({ error: 'The KPI Hub could not be reached: ' + String(e.message || e).slice(0, 200) }, 502);
        }
        return json({ error: 'Method not allowed.' }, 405);
      }

      /* ---------- Agent Help Center — HighLevel-backed (help.mjs) ---------- */
      if (path.startsWith('/api/portal/help/')) {
        const digest = await loadDigest(DB);
        if (!digest) return json({ error: 'Nothing has been published yet.' }, 404);
        let r;
        const said = (ev) => track(user, ev);   // the usage report: asks and stage moves (Spec Kit 028)
        try {
          if (path === '/api/portal/help/request' && req.method === 'POST') r = await helpRequest(env, DB, user, digest, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/help/list' && req.method === 'GET') r = await helpList(env, DB, user, digest);
          else if (path === '/api/portal/help/detail' && req.method === 'GET') r = await helpDetail(env, DB, user, digest, url.searchParams.get('id') || '');
          else if (path === '/api/portal/help/stage' && req.method === 'POST') r = await helpStage(env, DB, user, digest, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/help/actions' && req.method === 'GET') r = await actionsList(env, DB, user, digest);
          else if (path === '/api/portal/help/action' && req.method === 'POST') r = await actionSet(env, DB, user, digest, await req.json().catch(() => ({})));
          else if (path === '/api/portal/help/fails' && req.method === 'GET') r = await failsList(env, DB, user, digest);
          else if (path === '/api/portal/help/fail-detail' && req.method === 'GET') r = await failDetail(env, DB, user, digest, { cb: url.searchParams.get('cb') || '', theme: url.searchParams.get('theme') || '' });
          else if (path === '/api/portal/help/fail' && req.method === 'POST') r = await failSet(env, DB, user, digest, await req.json().catch(() => ({})));
          else if (path === '/api/portal/help/sync-coaching' && req.method === 'POST') r = await syncCoaching(env, DB, user, digest, await req.json().catch(() => ({})));
          else if (path === '/api/portal/help/mine' && req.method === 'GET') r = await helpMine(env, DB, user, digest);
          else if (path === '/api/portal/help/close' && req.method === 'POST') r = await helpCloseOwn(env, DB, user, digest, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/help/confirm' && req.method === 'POST') r = await helpConfirm(env, DB, user, digest, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/help/pulse' && req.method === 'GET') r = await helpPulse(env, DB, user, digest);
          else r = { status: 404, body: { error: 'Unknown help route.' } };
        } catch (e) { r = { status: 502, body: { error: 'HighLevel did not answer: ' + String(e.message || e).slice(0, 160) } }; }
        return json(r.body, r.status);
      }

      /* ---------- CAMPAIGN ASSISTANCE — team leader → campaign manager ---------- */
      if (path.startsWith('/api/portal/cm/')) {
        const digest = await loadDigest(DB);
        if (!digest) return json({ error: 'Nothing has been published yet.' }, 404);
        const ctx = globalThis.__cmCtx || await loadCmContext(DB);
        try {
          let r = { status: 404, body: { error: 'Unknown route.' } };
          /* THE TARGET SETTINGS — campaign managers for their own campaigns, admin
             for all. Everyone else is refused before a byte of settings leaves. */
          if (path === '/api/portal/cm/settings') {
            if (user.role !== 'campaign_manager' && user.role !== 'admin')
              return json({ error: 'Target settings are a campaign manager page.' }, 403);
            const auth2 = { role: user.role, username: user.username };
            if (req.method === 'GET') {
              /* the current Agent List's targets per campaign|tenure (Spec Kit 027) — shown beside the rule book, so
                 "inherited" names what the floor is actually measured on. One read; a failed read shows the rule book. */
              const lr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-current')}&select=value`).catch(() => null);
              const lrec = lr && lr[0] && lr[0].value;
              r = cmSettingsBody(digest, auth2, ctx, listTargetGroups(lrec && Array.isArray(lrec.roster) ? lrec.roster : []));
            }
            else if (req.method === 'POST') r = await cmSettingsApply(DB, auth2, ctx, await req.json().catch(() => ({})));
            if (r && r.error && r.status) r = { status: r.status, body: { error: r.error } };
            return json(r.body, r.status);
          }
          const said = (ev) => track(user, ev);   // the usage report (Spec Kit 028); `ctx` here is the CM context, not the Worker's
          if (path === '/api/portal/cm/request' && req.method === 'POST') r = await assistCreate(env, DB, user, digest, ctx, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/cm/assist' && req.method === 'GET') r = await assistList(env, DB, user, digest, ctx);
          else if (path === '/api/portal/cm/detail' && req.method === 'GET') r = await assistDetail(env, DB, user, digest, ctx, url.searchParams.get('id') || '');
          else if (path === '/api/portal/cm/act' && req.method === 'POST') r = await assistAct(env, DB, user, digest, ctx, await req.json().catch(() => ({})), said);
          else if (path === '/api/portal/cm/eod' && req.method === 'GET') {
            if (user.role !== 'campaign_manager' && user.role !== 'admin' && user.role !== 'exec')
              return json({ error: 'The end-of-day pack is a campaign manager export.' }, 403);
            const a = await assistList(env, DB, user, digest, ctx).catch(() => null);
            const assist = a && a.status === 200 ? a.body : { error: 'unreachable' };
            const ov = await overview(env, DB, user, digest, null, { assist, vt: await cmVtOption(DB, user, { kind: 'current' }) });   // spec 083: VT in the pack
            if (ov.status !== 200 || !ov.body.cm) return json({ error: 'Could not build the pack.' }, 500);
            r = { status: 200, body: { markdown: eodMarkdown(ov.body.cm, assist, user.full_name || user.username) } };
          }
          return json(r.body, r.status);
        } catch (e) {
          /* NEVER THE RAW BODY (review, 2026-09-21): an hl() error message carries up to 160 chars of
             HighLevel's response — contact ids, duplicate-contact details — and it went to whichever
             browser asked. A client-shaped HighLevel answer (4xx) is named in plain words; anything
             else is logged here and summarised there. */
          const msg = String(e && e.message || e);
          console.error('portal/cm ' + path + ' failed: ' + msg.slice(0, 300));
          const st = e && e.status;
          if (st >= 400 && st < 500) return json({ error: 'HighLevel refused that (' + st + ') — refresh your requests and try again; if it keeps happening tell Aarav.' }, 409);
          return json({ error: /HighLevel/.test(msg) ? 'HighLevel did not answer in time — try again in a moment.' : msg.slice(0, 200) }, 502);
        }
      }

      /* THE TEAM LEADER'S VARIANCE / LEAD MANAGEMENT SLICE (2026-09-21). authorise() needs the digest
         (that is where the team's codes live); the report key is loaded lazily, never on the overview.
         ?period=range-… (spec 006, contract C4): a campaign manager's custom range — that range's digest scopes the
         slice and its own report key is served (portal.mjs reportsRequest; 403 for any other role). */
      if (path === '/api/portal/tl/reports' && req.method === 'GET') {
        const r = await reportsRequest(DB, user, { kind: url.searchParams.get('kind') || '', period: url.searchParams.get('period') || '' });
        return json(r.body, r.status);
      }

      if (path === '/api/portal/agent' && req.method === 'GET') {
        const digest = await loadDigest(DB, /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : null);
        if (!digest) return json({ error: 'Nothing has been published yet. Check again a little later.' }, 404);
        const r = await agentDetail(env, DB, user, digest, url.searchParams.get('cb'));
        return json(r.body, r.status);
      }

      /* ---------- COACHING HUB (management) ----------
         The two routes PULSE and Ops have been calling since the coaching layer
         shipped. They did not exist: an unknown path fell through to the session
         gate above and answered {"error":"Sign in required."} with 401 —
         identical to a genuine auth failure, which is why this read as an
         expired token for weeks. Both apps catch it and print "Coaching Hub
         unavailable right now."

         Staff only. Portal roles never reach here (the lockdown above), which is
         intentional: /api/coaching/summary is the whole floor. An agent's own
         coaching arrives already scoped inside /api/portal/overview. */
      if (path === '/api/coaching' && req.method === 'GET') {
        const cb = normCb(url.searchParams.get('cb'));
        if (!cb) return json({ error: 'No agent specified.' }, 400);
        try {
          const hub = await getCoaching(env, DB);
          const { sessions, matchedBy } = sessionsForAgent(hub.sessions, cb, url.searchParams.get('name') || '');
          /* `unresolved` (Ops reads it) says the sessions were found by NAME, not
             by CB number — the join is a guess and the drill-down should say so
             rather than present it as certain. */
          return json({ cb, sessions, matchedBy, unresolved: matchedBy === 'name',
            fetchedAt: hub.fetchedAt, stale: !!hub.stale });
        } catch (e) {
          /* 502, not an empty list. "No coaching for this agent" and "the Hub is
             unreachable" must never look the same to a team leader. */
          return json({ error: 'Coaching Hub unreachable: ' + String(e.message || e).slice(0, 200) }, 502);
        }
      }
      if (path === '/api/coaching/summary' && req.method === 'GET') {
        try {
          const hub = await getCoaching(env, DB);
          const hubWindowed = withinWindow(hub.sessions, 90);   // "last 90 days" must actually mean it
          const digest = await loadDigest(DB);
          const roster = digest
            ? [...(digest.agents || []).map(a => ({ code: a.code, name: a.name, tl: a.tl || '' })),
               ...(digest.notCovered || []).map(a => ({ code: a.code, name: a.name, tl: a.tl || '' }))]
            : [];
          /* Roll up per ROSTER agent, so the org-wide view is the org chart's
             view. Hub records whose CB is not on the current roster are leavers
             and historical rows: counted in `offRoster` so the number is
             honest, never folded into a named agent. */
          const onRoster = new Set(roster.map(r => r.code));
          const agents = roster.map(r => {
            const { sessions, matchedBy } = sessionsForAgent(hub.sessions, r.code, r.name);
            return { code: r.code, name: r.name, tl: r.tl, sessions: sessions.length,
              last: sessions.length ? sessions[0].date : '', themes: rollUp(sessions), matchedBy };
          }).filter(a => a.sessions);
          const offRoster = hubWindowed.filter(s => !s.cb || !onRoster.has(s.cb)).length;
          return json({
            totals: {
              sessions: hubWindowed.length,
              scored: agents.reduce((n, a) => n + a.themes.reduce((m, t) => m + t.scored, 0), 0),
              agents: agents.length,
              offRoster,
            },
            agents, themes: rollUp(hubWindowed),
            leaders: hub.leaders, fetchedAt: hub.fetchedAt, stale: !!hub.stale, hubErrors: hub.errors || [],
          });
        } catch (e) {
          return json({ error: 'Coaching Hub unreachable: ' + String(e.message || e).slice(0, 200) }, 502);
        }
      }

      if (path === '/api/password' && req.method === 'POST') {
        /* the rule lives in auth.mjs (changePassword) so verify-login-lockout can drive it against a mocked DB */
        const out = await changePassword(DB, user, await req.json().catch(() => ({})), req, ctx);
        return json(out.body, out.status);
      }

      /* The shareable link, for staff to copy out of Agent Analytics. Below the session
         gate, so only signed-in staff ever see the key — an agent arriving on the link
         has no session and never gets this far. Mints one on first ask so the feature
         cannot sit silently broken waiting for someone to run a script. */
      if (path === '/api/agent-link' && req.method === 'GET') {
        const r = await DB.select(`rules?key=eq.agent_link_key&select=value`);
        let key = String(r?.[0]?.value?.key || '');
        if (!key || url.searchParams.get('rotate')) {
          const b = new Uint8Array(24); crypto.getRandomValues(b);
          key = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          await DB.insert('rules', [{ key: 'agent_link_key', value: { key, issued: new Date().toISOString() },
            updated_by: user.username, updated_at: new Date().toISOString() }], true);
        }
        return json({ key });
      }

      // ---------- campaign stats: Agent List (CB number) → Cuddle/Courtesy attribution ----------
      // Nick, 2026-08-17: "create me a tool on the backend where when you upload the agent
      // list it identifies who is in cuddle and courtesy, and then it shows the correct
      // stats". The Worker JOINS, it never invents: classification is the roster campaign
      // (Agent List Que column) keyed on CB number; dialler logins resolve exactly like the
      // app (manual map override → CB code, zero-padding stripped → roster name). Reads the
      // SAME vas-state blob the app persists, so this can never disagree with the screen.
      // Per campaign it also names the roster CBs the dialler has NEVER seen — when Cuddle
      // reads zero, this is the list that proves the export was pulled without that floor.
      if (path === '/api/campaign-stats' && req.method === 'GET') {
        /* roster, map and calls from the engine's summary while it is current, else the whole state (Spec Kit 031) */
        const S = await vasView(env, DB);
        if (S.error) return json({ error: S.error }, S.status || 500);
        const normName = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const cbOf = s => { const m = String(s || '').toUpperCase().match(/CB\s*-?\s*0*(\d+)/); return m ? 'CB' + parseInt(m[1], 10) : null; };
        const byCode = {}, byName = {};
        for (const a of (S.roster || [])) { byCode[a.code] = a; for (const n of [a.name, a.callx, a.sf]) { const k = normName(n); if (k) byName[k] = a; } }
        const resolve = k => {
          if (S.map && S.map[k] !== undefined) return S.map[k] === '__ignore__' ? null : (byCode[S.map[k]] || null);
          if (byCode[k]) return byCode[k];
          const z = cbOf(k); if (z && byCode[z]) return byCode[z];
          return byName[normName(k)] || null;
        };
        const days = {}, seenByCamp = {};
        for (const d of Object.keys(S.calls || {}).sort()) {
          const day = days[d] = {};
          for (const k in S.calls[d]) {
            const b = S.calls[d][k];
            const a = resolve(k);
            const camp = a ? (a.campaign || '?') : 'unmatched';
            const c = day[camp] = day[camp] || { agents: 0, talk_secs: 0, calls: 0, dialler_sales: 0 };
            c.agents++; c.talk_secs += b.talk || 0; c.calls += b.calls || 0; c.dialler_sales += b.saleD || 0;
            if (a) (seenByCamp[camp] = seenByCamp[camp] || new Set()).add(a.code);
          }
        }
        const nDays = Object.keys(days).length;
        const campaigns = {};
        for (const a of (S.roster || [])) {
          const c = campaigns[a.campaign] = campaigns[a.campaign] || { agents_on_roster: 0, agents_seen_in_dialler: 0, covered_days: 0, talk_secs: 0, dialler_sales: 0, missing_cbs: [] };
          c.agents_on_roster++;
          if (seenByCamp[a.campaign] && seenByCamp[a.campaign].has(a.code)) c.agents_seen_in_dialler++;
          else c.missing_cbs.push(a.code + ' ' + (a.name || ''));
        }
        for (const d in days) for (const camp in days[d]) {
          if (!campaigns[camp]) continue;
          campaigns[camp].covered_days++;
          campaigns[camp].talk_secs += days[d][camp].talk_secs;
          campaigns[camp].dialler_sales += days[d][camp].dialler_sales;
        }
        for (const camp of ['Cuddle', 'Courtesy']) if (campaigns[camp])
          campaigns[camp].verdict = campaigns[camp].covered_days * 2 >= nDays
            ? 'OK — day-level dialler coverage on at least half the days'
            : 'FAIL (VR16) — ' + campaigns[camp].covered_days + '/' + nDays + ' dialler days. ' + (camp === 'Cuddle'
              ? 'Pull EXPORT_CALL_REPORT with user groups Renolan_Matrix_WC + Sharoma_Matrix_WC ticked (or all groups); a single-day "Vici - Cuddle Agents" export per past day also counts.'
              /* CallX retired 1 Sep 2026 (no more data — Nick, 2026-10-27): Courtesy dials on ViciDial too */
              : 'Pull EXPORT_CALL_REPORT with every user group ticked (Courtesy dials on ViciDial since 1 Sep 2026 — CallX is retired).');
        return json({ state_updated_at: S.updated_at || '', source: S.source, ...(S.stale ? { stale: true } : {}), dialler_days: nDays, campaigns, days });
      }

      // ---------- roster: the Agent List as PULSE holds it — the sync spine for AgentOS ----------
      // The two dashboards keep separate stores, and the Agent List arrives through the VAS
      // Upload Station — which left AgentOS on a 13 Aug list while PULSE held 26 Aug (Nikita's
      // dissolved team, four Nesting→Courtesy movers, 52 joiners never appearing). This serves
      // PULSE's live roster in a payload small enough for AgentOS to check on every boot. The
      // fingerprint is order-independent and moves ONLY when a roster field changes — never on
      // the constant vas-state saves — so the client can compare cheaply and skip re-ingesting.
      /* THE CAMPAIGNS THE LIST CURRENTLY NAMES (migration-019). Read from the table the
         sync maintains, never from a hardcoded set — any app that needs "which campaigns
         exist" asks here. */
      /* CAMPAIGN MOVES BY EFFECTIVE DATE (sprint 2026-09-29, item 2; D4) — the movers of a month and the
         day each move took effect, from the dated Agent List snapshots (moves.mjs). PULSE reads it to
         split a mover's month; an admin can set the true day. Management apps only (not in PORTAL_ALLOWED). */
      if (path === '/api/campaign-moves' && req.method === 'GET') {
        const m = url.searchParams.get('month') || new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(m)) return json({ error: 'month must be YYYY-MM' }, 400);
        try { return json(await campaignMoves(DB, m)); }
        catch (e) { return json({ error: 'campaign moves unavailable: ' + String(e.message || e).slice(0, 160) }, 502); }
      }
      if (path === '/api/campaign-moves' && req.method === 'POST') {
        const r = await setCampaignMove(DB, user, await req.json().catch(() => ({})));
        return json(r.body, r.status);
      }
      if (path === '/api/campaigns' && req.method === 'GET') {
        const rows = await DB.select('active_campaigns?select=key,label,agents,first_seen,last_seen').catch(() => null);
        if (!rows) return json({ error: 'campaigns unavailable' }, 502);
        return json({ campaigns: rows, n: rows.length });
      }
      if (path === '/api/roster' && req.method === 'GET') {
        /* THE ROSTER OF RECORD WINS IF THERE IS ONE. Until 2026-08-28 this route derived
           the roster from kv:vas-state, which meant only the VAS app could ever publish
           one: an Agent List uploaded in Ops had no way to tell anybody, and the two
           dashboards drifted apart until someone happened to re-upload in VAS. Either app
           now POSTs the list it ingests to kv:roster-current, and this serves that. The
           old derivation stays as the fallback so nothing breaks before the first POST. */
        /* ...but a SEEDED record is skipped here for the same reason rosterSync skips it:
           it is a copy of the derivation, not a published list, so serving it would answer
           this route from a snapshot that can no longer move. Falling through re-derives
           and refreshes the seed in one go. */
        /* THE TARGET SERVED FOLLOWS THE ONE CHAIN (Nick, 2026-09-01: a target Dalwin sets "must change on the
           dashboard as well"; Spec Kit 027, 2026-10-11: the Agent List's Target column is the authority). Every row is
           resolved by rosterTargets(): target = cm:targets override → the list's own cell → the salesTargetMatrix,
           for the list's month (targets_from) and after; rule_target = the chain without the cell, for months before
           it; list_target = the cell itself, which PULSE records in its month history. The stored list is untouched.
           targets_rev moves whenever the served targets can move without a new list (an override change), so Ops
           re-syncs on it. */
        const tctx = globalThis.__cmCtx || await loadCmContext(DB).catch(() => null);
        const applyTargets = (rows) => rosterTargets(tctx, rows || []);
        const tstamp = (tctx && tctx.targets && tctx.targets.stamp) || '';
        const trev = 'l1|' + tstamp;
        const cur = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-current')}&select=value,updated_at`).catch(() => null);
        const rec = cur && cur[0] && cur[0].value;
        /* THE LEADERS' CB NUMBERS TRAVEL WITH THE ROSTER (2026-09-15). The Agent List names a
           leader and never carries their code; team_leader_cbs (migration-018) does. ViciDial
           logs a leader who dials under that code, so a page that only knows leaders by NAME
           filed six of them under "dialler logins the Agent List does not know" — the one bucket
           that tells a person to act. Served here so both apps can class a leader's login as a
           leader, never as a missing agent. */
        const { leaders, leavers, aliases, degraded } = await rosterExtras(DB);
        if (rec && Array.isArray(rec.roster) && rec.roster.length && rec.source !== 'seed') {
          return json({ fingerprint: rec.fingerprint, n: rec.roster.length, as_of: rec.as_of || '',
            file: rec.file || '', source: rec.source || '', uploaded_by: rec.uploaded_by || '',
            uploaded_at: rec.uploaded_at || '', state_updated_at: (cur[0].updated_at || ''),
            targets_stamp: tstamp, targets_rev: trev, targets_from: String(rec.as_of || '').slice(0, 7), target_groups: listTargetGroupValues(rec.roster), roster: applyTargets(rec.roster), leaders, leavers, aliases, extras_degraded: degraded, renamed: rec.renamed || [], review: rec.review || null });
        }
        const payload = await rosterSync(env, DB, { fresh: !!url.searchParams.get('fresh'), who: user && user.username });
        if (payload && payload.error) return json({ error: payload.error }, payload.status || 500);
        if (payload && Array.isArray(payload.roster)) { payload.roster = applyTargets(payload.roster); payload.targets_stamp = tstamp; payload.targets_rev = trev; payload.targets_from = String(payload.as_of || '').slice(0, 7); payload.target_groups = listTargetGroupValues(payload.roster.map((r) => ({ ...r, target: r.list_target }))); /* the cells, not the served targets */ payload.leaders = leaders; payload.leavers = leavers; payload.aliases = aliases; payload.extras_degraded = degraded; }
        return json(payload);
      }

      /* THE CAMPAIGN TARGET OVERRIDES, for the apps' engines (PULSE overlays them on
         its salesTargetMatrix at its one target choke point). Override map only —
         each engine keeps its own rule-book base, so this can never smuggle in a
         different default. Any signed-in session may read it: targets are printed
         on every agent's own card, they are not a secret. */
      if (path === '/api/cm-targets' && req.method === 'GET') {
        const c2 = globalThis.__cmCtx || await loadCmContext(DB).catch(() => null);
        const t2 = (c2 && c2.targets) || {};
        return json({ matrix: t2.matrix || {}, gwpMonth: t2.gwpMonth || {}, stamp: t2.stamp || '' });
      }

      /* PUBLISH AN AGENT LIST FROM EITHER APP (Nick, 2026-08-28: "the list changes
         constantly and is not updating, sometimes leaving old team leaders and agents").

         The Agent List is the source of truth for every cross-source join, and it had
         exactly one publisher. Whichever station a list is dropped into now posts it
         here, and this decides — once, on the server — which list the whole suite is on.

         THE RULES, in order, and all of them refusals rather than overwrites:
           · a list with no rows is never stored (it would flatten the floor)
           · a LATER as_of always wins
           · the SAME as_of wins only if it is genuinely different and newer by upload
             time — so re-opening a tab cannot re-publish an old list over a new one
           · an EARLIER as_of is refused and says so, rather than silently losing
         The caller is told which happened, so the station can say it out loud instead of
         leaving two dashboards quietly disagreeing. */
      if (path === '/api/roster' && req.method === 'POST') {
        /* PUBLISHING THE LIST IS A MANAGEMENT ACTION (security review, 2026-09-22). The Upload
           Station is hidden from campaign managers in the UI, but a manager holding the vas app
           passed the portal gate and could post a list straight at the API — creating and
           removing logins, and re-pointing a leader's team. The role decides here, not the page. */
        if (user && PORTAL_ROLES.has(user.role))
          return json({ error: 'Publishing the Agent List is a management action — it belongs to the Upload Station accounts.' }, 403);
        if (!canUpload(user)) return NO_UPLOAD();   // and only the accounts that hold the Upload Station (stability plan, 2026-10-26)
        let body = null;
        try { body = await req.json(); } catch { return json({ error: 'json body required' }, 400); }
        /* THE FILE IS THE RECORD (Nick, 2026-09-03: "so this never happens again"). The
           station used to post the roster IT had derived — and PULSE's off-campaign guard
           had been dropping the "Download & Test" rows before they ever got here, for weeks,
           with nothing downstream able to know. Now the station posts EVERY row of EVERY
           sheet, unclassified (`rows`), and Postgres derives the roster, creates the logins,
           the leader views and the campaigns and removes the ones that are gone — in ONE
           transaction (publish_agent_list, migration-020). What comes back is the roster the
           whole suite adopts; what the browser thought no longer matters. The legacy
           `roster` shape (older tabs, tools) is accepted as already-classified rows. */
        const raw = Array.isArray(body && body.rows) ? body.rows
          : Array.isArray(body && body.roster) ? body.roster.map((a) => Object.assign({ sheet: '' }, a)) : null;
        if (!raw) return json({ error: 'rows[] required' }, 400);
        if (!raw.length) return json({ accepted: false, reason: 'empty file — never stored' }, 200);
        const asOf = /^\d{4}-\d{2}-\d{2}$/.test(String(body.as_of || '')) ? String(body.as_of) : '';
        const actor = (user && user.username) || 'roster-post';
        const now = new Date().toISOString();
        const prevR = await DB.select(`rules?key=eq.${encodeURIComponent('kv:roster-current')}&select=value`).catch(() => null);
        const prev = prevR && prevR[0] && prevR[0].value;
        /* an EARLIER as_of is refused BEFORE anything is derived or written — an older list
           must never reconcile anyone's login, even for a moment */
        if (prev && prev.as_of && asOf && asOf < prev.as_of)
          return json({ accepted: false, reason: 'an older list never replaces a newer one',
            fingerprint: prev.fingerprint, as_of: prev.as_of, yours: asOf });
        /* PLAN: derive the roster, nothing written */
        /* A REFUSAL IS RECORDED, NOT JUST ANSWERED (2026-09-15). Five daily lists were refused in
           a row and nobody knew: the reply went to one tab as a toast. kv:roster-refused holds the
           last refusal — file, uploader, stage, the named errors — until a publish is accepted;
           the health cron turns it into the agent-list-not-published alert in both apps. */
        const namedErrors = (p) => { const out = []; const walk = (v) => { if (!v) return; if (typeof v === 'string') out.push(v);
            else if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'object') { if (v.cb && v.names) out.push(v.cb + ' appears ' + (v.n || v.names.length) + ' times as ' + v.names.map((s) => '"' + s + '"').join(' and ')); else if (v.errors) walk(v.errors); } };
          walk(p && p.agents && p.agents.errors); walk(p && p.errors); return out.slice(0, 6); };
        const recordRefusal = async (p, reason) => {
          const rec = { at: now, file: String(body.file || '').slice(0, 120), actor, stage: (p && p.stage) || 'agents', reason,
            detail: (p && p.detail) || '', errors: namedErrors(p) };
          await DB.insert('rules', [{ key: 'kv:roster-refused', value: { data: JSON.stringify(rec) }, updated_by: actor, updated_at: now }], true).catch(() => {});
          return rec;
        };
        /* A DATABASE ERROR IS NOT AN ANSWER (spec 010, 2026-10-07). The 7 Oct list's publish THREW — an error
           status went back, no refusal was stored, nothing retried, and four minutes later the uploader's page
           re-adopted the 6 Oct record (Hezron's team back, 35 moves undone). publish_agent_list is one
           all-or-nothing transaction, so running it again is safe: a thrown call is tried once more, and a second
           throw becomes a refusal like any other — stored, named in the health alert, answered in words. A
           refusal the database GIVES is returned as it is: retrying cannot change it. */
        const publishOrFailed = async (opts) => {
          try { return await publishAgentList(DB, raw, opts); }
          catch (e1) {
            await new Promise((r) => setTimeout(r, 1500));
            try { return await publishAgentList(DB, raw, opts); }
            catch (e2) { return { status: 'FAILED', stage: 'server', reason: 'the database did not answer the publish (tried twice)',
              detail: String((e2 && e2.message) || e2).slice(0, 300) }; }
          }
        };
        const plan = await publishOrFailed({ asOf, actor, planOnly: true });
        if (!plan || (plan.status !== 'PLAN' && plan.status !== 'NEEDS_HASHES')) {
          const reason = (plan && (plan.reason || plan.status)) || 'the publish returned nothing';
          const refusal = await recordRefusal(plan, reason);
          return json({ accepted: false, reason, stage: plan && plan.stage, detail: plan && plan.detail, errors: refusal.errors, publish: plan }, 200);
        }
        const clean = Array.isArray(plan.roster) ? plan.roster : [];
        if (!clean.length) return json({ accepted: false, reason: 'no agent rows in the file — never stored', publish: plan }, 200);
        const fnv = (strs) => { let h = 0x811c9dc5; for (const s of strs.slice().sort()) for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
        const fp = 'list:' + fnv(clean.map((a) => [a.code, a.name, a.tl, a.campaign, a.tenure, a.callx, a.sf, a.target, a.start].join('|')));   // same FNV-1a the GET fingerprint uses
        /* THE LEADERS' SHEET IS PART OF THE LIST (migration-040) BUT NOT OF THE AGENT FINGERPRINT
           (2026-09-15). Folding leader rows into fp made every post that carried NO sheet — Ops,
           a tab posting its classified roster — a "different" list from the same file with the
           sheet, and the record flip-flopped between two fingerprints on every post, re-running
           the syncs each time. The agents' fingerprint is the list's identity; the leaders travel
           as their own signature, and a post is identical only when the agents match AND it either
           brought no sheet or brought the same sheet as the record holds. */
        const leaderRows = raw.filter((r) => r && r.role === 'leader').map((r) => ['L', normCb(r.code), r.name, r.campaign, r.manager, r.callx].join('|'));
        const leadersSig = leaderRows.length ? 'tl:' + fnv(leaderRows) : '';
        if (prev && prev.fingerprint === fp && (!leadersSig || leadersSig === (prev.leaders_sig || '')))
          return json({ accepted: false, reason: 'identical list already published', fingerprint: fp, as_of: prev.as_of || '',
            on_file: plan.on_file, dropped: plan.dropped || [] });
        /* APPLY: logins, leader views, campaigns — all or nothing */
        const out = await publishOrFailed({ asOf, actor, fingerprint: fp });
        if (!out || out.status !== 'SUCCESS') {
          const reason = (out && (out.reason || out.status)) || 'the publish returned nothing';
          const refusal = await recordRefusal(out, reason);
          return json({ accepted: false, reason, stage: out && out.stage, detail: out && out.detail, errors: refusal.errors,
            on_file: out && out.on_file, dropped: (out && out.dropped) || [], publish: out }, 200);
        }
        await DB.del('rules?key=eq.' + encodeURIComponent('kv:roster-refused')).catch(() => {});   // accepted: the refusal is over
        /* A BIG REMOVAL IS PUBLISHED AND THEN QUESTIONED (2026-09-15). The list is the record and
           it always wins — but a list that drops many people, or a whole campaign, deserves a second
           look by a person: the only guard before this was the 25 % cap on login removals, which a
           17-agent drop on a 146-agent list sails under. The review is a NOTE on the record — who
           left, which campaigns went — that the health cron shows as a banner for three days and
           the next publish replaces. Nothing is refused by it. */
        let review = null;
        /* A RENAMED CODE IS NAMED (2026-09-21). The 18 Sep list re-spelt twelve agents and nobody knew
           until their sales read 0 four days later. Same code, different name → listed on the record
           and in the reply so both stations can say so at upload time. Never a refusal: the list is
           the record; the archive keeps the old spelling (agent_list_aliases) so nothing is lost. */
        const renamed = [];
        if (prev && Array.isArray(prev.roster) && prev.roster.length) {
          const norm = (v) => String(v == null ? '' : v).toLowerCase().replace(/[^a-z]/g, '');
          const was = new Map(prev.roster.filter((a) => a && a.code).map((a) => [normCb(a.code), a]));
          for (const a of clean) { const p = was.get(normCb(a.code)); if (!p) continue;
            if (norm(p.name) !== norm(a.name) || norm(p.sf || p.name) !== norm(a.sf || a.name)) renamed.push({ code: normCb(a.code), from: p.name || '', to: a.name || '' }); }
        }
        if (prev && Array.isArray(prev.roster) && prev.roster.length) {
          const nowCodes = new Set(clean.map((a) => normCb(a.code)));
          const removed = prev.roster.filter((a) => a && !nowCodes.has(normCb(a.code))).map((a) => ({ code: a.code, name: a.name || '', tl: a.tl || '', campaign: a.campaign || '' }));
          const nowCamps = new Set(clean.map((a) => a.campaign).filter(Boolean));
          const campaignsGone = [...new Set(prev.roster.map((a) => a && a.campaign).filter(Boolean))].filter((c) => !nowCamps.has(c));
          if (removed.length >= REVIEW_REMOVALS || campaignsGone.length)
            review = { at: now, as_of: asOf, file: String(body.file || '').slice(0, 120), by: actor, removed: removed.slice(0, 60), removed_n: removed.length, campaigns_gone: campaignsGone };
        }
        const rec = { v: 1, fingerprint: fp, leaders_sig: leadersSig || (prev && prev.fingerprint === fp ? (prev.leaders_sig || '') : ''), as_of: asOf, n: clean.length, roster: clean,
          on_file: out.on_file, dropped: (out.dropped || []).length,
          file: String(body.file || '').slice(0, 120), source: String(body.source || '').slice(0, 16),
          uploaded_by: actor, uploaded_at: now, review, renamed: renamed.slice(0, 60),
          replaced: prev ? { fingerprint: prev.fingerprint, as_of: prev.as_of || '', at: prev.uploaded_at || '' } : null };
        await DB.insert('rules', [{ key: 'kv:roster-current', value: rec, updated_by: actor, updated_at: now }], true);
        globalThis.__rosterCache = null;                      // the GET must not serve the previous list
        globalThis.__cmCtx = null;                            // campaigns may have come or gone; the CM context must see it now
        /* MIRROR BEFORE ANSWERING (see the GET): the Ops boot copy and the portal's
           authorisation map are current when this returns. Reported, never fatal. */
        let mirrored = true;
        try { await rosterSync(env, DB, { fresh: true, who: 'roster-post' }); }
        catch (e) { mirrored = false; }
        /* THE ANSWER IS THE RECORD (one classifier, 2026-09-15): the station that posted the raw rows
           adopts the roster, the leaders and the leavers exactly as served to everyone else. */
        const extras = await rosterExtras(DB).catch((e) => { console.error('rosterExtras failed: ' + (e && e.message || e)); return { leaders: [], leavers: [], aliases: [], degraded: ['leaders', 'leavers', 'aliases'] }; });
        /* DID IT LEAVE THE FLOOR IN STEP? (spec 011, 2026-10-07: "make sure it correctly creates, or deletes tl and
           campaigns and agents"). The answer used to say what CHANGED, never whether the result now matches the list.
           The database's own integrity view (agent list ⇔ agent logins ⇔ leader logins ⇔ campaigns) is the authority;
           a read that fails says so — it is never reported as "in step". One extra call, accepted publishes only. */
        let integrity;
        try {
          const ir = await DB.select('agent_list_integrity?select=check_name,failures,severity');
          const failures = (ir || []).filter((r) => +r.failures > 0).map((r) => ({ check: r.check_name, n: +r.failures, severity: r.severity }));
          integrity = { in_step: failures.length === 0, failures };
        } catch (e) { integrity = { in_step: null, failures: [], error: String((e && e.message) || e).slice(0, 200) }; }
        return json({ accepted: true, fingerprint: fp, as_of: asOf, n: clean.length, on_file: out.on_file, roster: clean, integrity,
          dropped: out.dropped || [], blank_campaign: out.blank_campaign || [], campaigns_on_list: out.campaigns_on_list || [],
          mirrored, replaced: rec.replaced, sync: out.agents, leaders: out.leaders, campaigns: out.campaigns,
          review, renamed, record_leaders: extras.leaders, leavers: extras.leavers, aliases: extras.aliases || [], extras_degraded: extras.degraded || [] });
      }

      // ---------- upload relay: one Upload Station feeds BOTH dashboards ----------
      // The VAS Upload Station archives every raw file it successfully ingests (POST
      // below); AgentOS Analytics pulls unseen files from the manifest and runs them
      // through ITS OWN detect/parse/load pipeline. The raw bytes travel, never derived
      // rows — PULSE aggregates at ingest (per-day call buckets, QA subsets), so a
      // state-derived sync would silently strip columns the other app needs (QA coaching
      // categories, per-call rows, BI charge detail). Each app keeps its own parser;
      // nothing is implemented twice; an upload happens once.
      /* THE ARCHIVE GOES STRAIGHT TO STORAGE (Spec Kit 031, 2026-10-11). Every raw file the stations archive — 7–9 a day,
         up to 15 MB each — used to be relayed THROUGH this Worker, a whole file in its memory per request on the very
         mornings it was being killed for exceeding resources. Now: `start` mints a signed upload URL for ONE pending path
         (the large-file pattern below), the browser PUTs the bytes to Storage itself, and `complete` checks the object
         arrived whole (its size), moves it to raw/uploads/<hash16>-<name> — exactly where the relay and Ops read it —
         and records it in the manifest atomically (migration-024). A PUT that never finishes leaves no object; one that
         finishes without `complete` sits under pending-uploads/, which nothing reads: no half-file is ever "archived".
         POST /api/upload-archive below stays for tabs on an older build (one release). */
      if (path === '/api/upload-archive/start' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json().catch(() => ({}));
        const name = archiveName(b.name), hash = String(b.hash || ''), size = Number(b.size || 0);
        if (!name || !/^[0-9a-f]{8,64}$/i.test(hash)) return json({ error: 'name and hash required' }, 400);
        if (!(size > 0)) return json({ error: 'size required' }, 400);
        if (size > ARCHIVE_MAX) return json({ error: 'file exceeds the 30 MB relay cap — upload it in the other dashboard by hand' }, 413);
        const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
        /* A PERSON'S PENDING UPLOADS ARE CAPPED (review F3): the pending path names its owner, so one listing counts what
           this person has sent that was never completed (the tick sweeps anything older than an hour). */
        const owner = archiveOwner(user.username);
        const lr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/list/raw`, { method: 'POST', headers: H,
          body: JSON.stringify({ prefix: PENDING_DIR, search: owner + PENDING_SEP, limit: PENDING_PER_USER + 1 }) });
        const mine = lr.ok ? ((await lr.json().catch(() => [])) || []).filter((o) => o && String(o.name || '').startsWith(owner + PENDING_SEP)) : [];
        if (mine.length >= PENDING_PER_USER)
          return json({ error: 'too_many_pending: ' + mine.length + ' of your archive uploads never finished — wait a few minutes and try again' }, 429);
        const rnd = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => (x % 36).toString(36)).join('');
        const pendingPath = PENDING_DIR + '/' + owner + PENDING_SEP + hash.slice(0, 16) + '-' + rnd + '-' + pendingName(name);
        const sign = await fetch(`${env.SUPABASE_URL}/storage/v1/object/upload/sign/raw/${pendingPath.split('/').map(encodeURIComponent).join('/')}`, {
          method: 'POST', headers: H, body: '{}' });
        if (!sign.ok) return json({ error: 'could not sign an upload: ' + sign.status + ' ' + (await sign.text()).slice(0, 120) }, 502);
        const sj = await sign.json();
        return json({ upload_url: `${env.SUPABASE_URL}/storage/v1${sj.url}`, path: pendingPath, expires_in: 7200 });
      }
      if (path === '/api/upload-archive/complete' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json().catch(() => ({}));
        const name = archiveName(b.name), hash = String(b.hash || ''), size = Number(b.size || 0), pend = String(b.path || '');
        if (!name || !/^[0-9a-f]{8,64}$/i.test(hash) || !(size > 0)) return json({ error: 'name, hash and size required' }, 400);
        if (size > ARCHIVE_MAX) return json({ error: 'file exceeds the 30 MB relay cap — upload it in the other dashboard by hand' }, 413);   // the signed PUT itself does not cap
        /* ONLY A PATH `start` COULD HAVE MINTED FOR THIS PERSON: pending-uploads/<owner>@<hash16>-<8 chars>-<name>, exactly —
           never any other object, never another person's upload */
        const pre = PENDING_DIR + '/' + archiveOwner(user.username) + PENDING_SEP + hash.slice(0, 16) + '-';
        if (!pend.startsWith(pre) || pend.length !== pre.length + 9 + name.length || !/^[0-9a-z]{8}-$/.test(pend.slice(pre.length, pre.length + 9)) || pend.slice(pre.length + 9) !== pendingName(name))
          return json({ error: 'not an archive upload path' }, 400);
        const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
        const info = await fetch(objUrl(env, 'info/raw/' + pend), { headers: H });
        if (!info.ok) return json({ error: 'The file did not finish uploading to storage — nothing was archived. It will be tried again.' }, 409);
        const meta = await info.json().catch(() => ({}));
        const got = Number(meta.size != null ? meta.size : (meta.metadata && meta.metadata.size));
        /* the size is the only proof the file arrived whole: no size, or the wrong one, and nothing is archived (review F4) */
        if (!Number.isFinite(got) || got !== size) {
          await fetch(objUrl(env, 'raw/' + pend), { method: 'DELETE', headers: H }).catch(() => {});
          return json({ error: 'The file could not be confirmed complete (' + (Number.isFinite(got) ? got + ' of ' + size + ' bytes' : 'storage gave no size') + ') — nothing was archived. It will be tried again.' }, 409);
        }
        const dest = 'uploads/' + hash.slice(0, 16) + '-' + name;
        const mv = await fetch(`${env.SUPABASE_URL}/storage/v1/object/move`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
          body: JSON.stringify({ bucketId: 'raw', sourceKey: pend, destinationKey: dest }) });
        if (!mv.ok) {
          /* the same bytes were archived before (the destination exists): the pending copy goes, the manifest decides */
          const there = await fetch(objUrl(env, 'info/raw/' + dest), { headers: H });
          if (!there.ok) return json({ error: 'archive move failed: ' + mv.status + ' ' + (await mv.text()).slice(0, 120) }, 502);
          await fetch(objUrl(env, 'raw/' + pend), { method: 'DELETE', headers: H }).catch(() => {});
        }
        const added = await manifestAdd(DB, { name, hash, size, actor: user.username });
        if (added === 'dupe') return json({ ok: true, dupe: true });
        return json({ ok: true, archived: 'raw/' + dest });
      }
      if (path === '/api/upload-archive' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const name = archiveName(url.searchParams.get('name'));
        const hash = String(url.searchParams.get('hash') || '');
        if (!name || !/^[0-9a-f]{8,64}$/i.test(hash)) return json({ error: 'name and hash required' }, 400);
        const buf = await req.arrayBuffer();
        if (!buf.byteLength) return json({ error: 'empty body' }, 400);
        if (buf.byteLength > ARCHIVE_MAX) return json({ error: 'file exceeds the 30 MB relay cap — upload it in the other dashboard by hand' }, 413);
        /* THE MANIFEST IS APPENDED ATOMICALLY (2026-09-08, migration-024). The old read-modify-write
           here lost the ViciDial call report when five files landed in the same five seconds, and
           its own comment had called that a "KNOWN LIMIT" since August. upload_manifest_add() runs
           as one statement under the row lock; the cron's reconcileManifest() re-adds any blob the
           manifest is ever found not to know. The stations read the manifest before posting, so a
           re-upload of archived bytes never sends its body; a race that slips past that check
           is answered with 'dupe' here. */
        const store = 'raw/uploads/' + hash.slice(0, 16) + '-' + name;
        const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, {
          method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' }, body: buf })
        if (!put.ok) return json({ error: 'archive write failed: ' + put.status }, 500);
        const added = await manifestAdd(DB, { name, hash, size: buf.byteLength, actor: user.username });
        if (added === 'dupe') return json({ ok: true, dupe: true });
        return json({ ok: true, archived: store });
      }
      /* THE LARGE-FILE PATH (Data Rake, Phase 1 — Nick, 2026-09-08). A 500 MB export cannot pass
         through this Worker (100 MB body cap) or through a browser's parser at all. So the station
         asks for a SIGNED UPLOAD URL scoped to one object path, PUTs the bytes straight to Storage,
         and tells us when it is done; we record the file and put one message on the ingest queue.
         The runner (tools/rake.mjs) does everything after that. The service key never leaves here:
         the signed URL is the only thing the browser holds, it names one path, and it expires. */
      if (path === '/api/upload/large/start' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json().catch(() => ({}));
        const name = String(b.name || '').replace(/[^\w .()\-\[\]]/g, '_').slice(0, 120);
        const size = Number(b.size || 0);
        if (!name) return json({ error: 'name required' }, 400);
        if (!(size > 0) || size > 5 * 1024 * 1024 * 1024) return json({ error: 'size must be between 1 byte and 5 GB' }, 400);
        const d = new Date(); const day = d.toISOString().slice(0, 10).split('-');
        const rows = await DB.insert('upload_files', [{ file_name: name, bytes: size, storage_bucket: 'raw-uploads', storage_path: 'pending', uploaded_by: user.username }], false, true).catch(() => null);
        const id = rows && rows[0] && rows[0].id; if (!id) return json({ error: 'could not record the file' }, 500);
        const objectPath = `${day[0]}/${day[1]}/${day[2]}/${id}-${name}`;
        await DB.update(`upload_files?id=eq.${id}`, { storage_path: objectPath });
        const sign = await fetch(`${env.SUPABASE_URL}/storage/v1/object/upload/sign/raw-uploads/${objectPath.split('/').map(encodeURIComponent).join('/')}`, {
          method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' }, body: '{}' });
        if (!sign.ok) return json({ error: 'could not sign an upload: ' + sign.status + ' ' + (await sign.text()).slice(0, 120) }, 502);
        const sj = await sign.json();
        return json({ id, upload_url: `${env.SUPABASE_URL}/storage/v1${sj.url}`, token: sj.token, path: objectPath, expires_in: 7200 });
      }
      if (path === '/api/upload/large/complete' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json().catch(() => ({}));
        const id = String(b.id || ''); if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'id required' }, 400);
        const rows = await DB.select(`upload_files?id=eq.${id}&select=id,storage_path,status,uploaded_by`);
        const f = rows && rows[0]; if (!f) return json({ error: 'unknown upload' }, 404);
        if (f.uploaded_by !== user.username && user.role !== 'admin') return json({ error: 'Not your upload.' }, 403);
        /* the object must exist before it is queued — a cancelled PUT leaves a row that says so */
        const info = await fetch(`${env.SUPABASE_URL}/storage/v1/object/info/raw-uploads/${f.storage_path.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY } });
        if (!info.ok) { await DB.update(`upload_files?id=eq.${id}`, { status: 'failed', error: 'upload never completed (object not found in storage)' }); return json({ error: 'The file did not finish uploading. Try again.' }, 409); }
        const meta = await info.json().catch(() => ({}));
        await DB.update(`upload_files?id=eq.${id}`, { bytes: Number(meta.size || (meta.metadata && meta.metadata.size) || b.size || 0) || null, status: 'received' });
        const msg = await DB.rpc('rake_enqueue', { p_file_id: id }).catch((e) => ({ error: String(e && e.message || e) }));
        return json({ ok: true, id, queued: msg && !msg.error, message: 'Received. The runner picks it up within fifteen minutes; progress shows below and in Settings → Scheduled jobs.' });
      }
      /* THE IN-PAGE RAKE (migration-042, 2026-09-15 — Nick: "i am not going to pay for github so make
         sure it works"). The uploading browser parses the large file and loads it through five SQL
         functions; this route is a pass-through — the request body IS the function's parameters, and
         it is streamed to PostgREST untouched, so a 10 MB slice of rows costs this Worker no CPU. */
      if (path === '/api/rake/page' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const fn = String(url.searchParams.get('fn') || '');
        if (!/^(begin|stage|merge|finish|abandon)$/.test(fn)) return json({ error: 'unknown step' }, 400);
        const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/rake_page_${fn}`, {
          method: 'POST', body: req.body,
          headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' },
        });
        const t = await r.text();
        if (!r.ok) return json({ error: 'load step ' + fn + ' failed: ' + r.status + ' ' + t.slice(0, 200) }, 502);
        return new Response(t, { status: 200, headers: { 'Content-Type': 'application/json' } });   // CORS is applied to every response on the way out
      }
      /* VEHICLE TRACKING (Spec Kit 071): the case book and the three-step upload, passed through to SQL unparsed —
         worker/src/vt.mjs. Staff with the Upload Station only (canUpload); portal roles are refused above (allow-list). */
      if (path.startsWith('/api/vt/')) { const vr = await vtIntakeRoute(req, url, env, user); if (vr) return vr; }
      /* LOAD A STORED FILE FROM ANY TAB (2026-09-15). A tab that closes mid-load, or an upload made
         while the page could not load, leaves the bytes in storage and the record waiting. Any
         management tab can now pull the object through a short-lived signed URL and run the same
         in-page loader — nothing waits for a runner. */
      if (path === '/api/upload/large/retry' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json().catch(() => ({}));
        const id = String(b.id || ''); if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'id required' }, 400);
        const rows = await DB.select(`upload_files?id=eq.${id}&select=id,file_name,storage_bucket,storage_path,status,bytes,validated_at,received_at`);
        const f = rows && rows[0]; if (!f) return json({ error: 'unknown upload' }, 404);
        if (f.status === 'loaded') return json({ error: 'already loaded' }, 409);
        const busySince = Date.parse(f.validated_at || f.received_at || 0);
        if (f.status === 'loading' && Date.now() - busySince < 30 * 60000) return json({ error: 'a tab is still loading this file — wait a few minutes' }, 409);
        /* a stale 'loading' claim is released so begin can claim it again */
        if (f.status === 'loading') await DB.rpc('rake_page_abandon', { p_file: id, p_error: 'reloaded from another tab' }).catch(() => {});
        const sign = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/${f.storage_bucket}/${f.storage_path.split('/').map(encodeURIComponent).join('/')}`, {
          method: 'POST', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 3600 }) });
        if (!sign.ok) return json({ error: 'could not sign a download: ' + sign.status }, 502);
        const sj = await sign.json();
        return json({ id, name: f.file_name, bytes: f.bytes, download_url: `${env.SUPABASE_URL}/storage/v1${sj.signedURL || sj.signedUrl || ''}` });
      }
      if (path === '/api/upload/large/status' && req.method === 'GET') {
        if (portalOnly(user)) return json({ error: 'Not permitted.' }, 403);
        const rows = await DB.select(`upload_files?select=id,file_name,source,status,bytes,rows_in,rows_loaded,rows_rejected,error,received_at,validated_at,loaded_at,uploaded_by&order=received_at.desc&limit=25`).catch(() => []);
        const health = await DB.rpc('rake_health', {}).catch(() => null);
        return json({ files: rows || [], health });
      }
      /* ---------- THE LEAD MANAGEMENT BOOK, FROM THE LAKE (2026-09-10; migration-035) ----------
         The Salesforce Open Cases export is ~94 MB / 487,000 rows since 8 Sep, so it takes the
         large-file path and never reaches the in-page parser that used to fill PULSE's
         S.opencasesLM — the Lead Management tab sat on the 6 Sep pull while the lake moved every
         morning. tools/rake.mjs rebuilds lm_open_book_cache after each load; this serves it.
         ?meta=1 is the cheap freshness poll (no rows); the full call is ~8 MB of agent-owned
         rows {k,o,s,d} which the page resolves through its own Agent List, as it did the file.
         Management only: the book is every agent's case list. */
      if (path === '/api/lead-book' && req.method === 'GET') {
        if (portalOnly(user)) return json({ error: 'Not permitted.' }, 403);
        const fn = url.searchParams.get('meta') ? 'lm_open_book_meta' : 'lm_open_book';
        const out = await DB.rpc(fn, {}).catch((e) => ({ error: String((e && e.message) || e).slice(0, 200) }));
        if (!out || out.error) return json({ error: (out && out.error) || 'lead book unavailable' }, 502);
        return json(out, 200, { 'Cache-Control': 'no-store' });
      }
      if (path === '/api/upload-manifest' && req.method === 'GET') {
        const mr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:upload-manifest')}&select=value,updated_at`);
        return json({ files: (mr && mr[0] && mr[0].value && mr[0].value.files) || [], updated_at: (mr && mr[0] && mr[0].updated_at) || '' });
      }
      if (path === '/api/upload-file' && req.method === 'GET') {
        const hash = String(url.searchParams.get('hash') || '');
        const mr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:upload-manifest')}&select=value`);
        const f = ((mr && mr[0] && mr[0].value && mr[0].value.files) || []).find(x => x.h === hash);
        if (!f) return json({ error: 'not in the manifest' }, 404);
        const store = 'raw/uploads/' + f.h.slice(0, 16) + '-' + f.n;
        const sr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${store}`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY } });
        if (!sr.ok) return json({ error: 'file unreadable: ' + sr.status }, 404);
        return new Response(sr.body, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'X-Cbx-Name': encodeURIComponent(f.n) } });
      }

      // ---------- referrals: live pull from HighLevel (LeadConnector v2) ----------
      // The HL key is a Worker secret (HL_API_KEY + HL_LOCATION_ID) — it must never reach
      // the browser. One contact = one referrer; the referred people sit in the base block
      // plus "Referral 2..5", so each row's count = filled blocks (totals exceed rows by
      // design). Both dashboards ingest these rows through their normal upload pipeline —
      // the Worker only fetches and shapes, it never computes report numbers.
      if (path === '/api/referrals' && req.method === 'GET') {
        if (!env.HL_API_KEY || !env.HL_LOCATION_ID) return json({ error: 'HighLevel is not configured — set Worker secrets HL_API_KEY and HL_LOCATION_ID.' }, 503);
        /* PAGED (3 Nov 2026). One call used to walk EVERY HighLevel contact page — 100 a fetch — and the free plan
           allows 50 external subrequests per invocation. At 4,829 contacts (49 pages + custom fields + the session
           lookup) it went over and every pull answered 500. Now one call walks at most HL_PAGES_PER_CALL pages and
           hands back `next` (HighLevel's own startAfterId/startAfter cursor); the caller asks again until next is
           null. Callers must say paged=1 — an out-of-date page that does not loop gets told to reload instead of
           silently publishing the first slice as if it were everything. */
        if (url.searchParams.get('paged') !== '1')
          return json({ error: 'This page is out of date — reload it, then sync referrals again.' }, 409);
        const HL_PAGES_PER_CALL = 20;   // 2,000 contacts ≈ 23 subrequests a call, well under the 50
        const after = String(url.searchParams.get('after') || '').replace(/[^\w-]/g, '').slice(0, 64);
        const afterT = String(url.searchParams.get('afterT') || '').replace(/\D/g, '').slice(0, 16);
        const now = Date.now();
        const pageKey = after + '|' + afterT;
        const cached = globalThis.__hlPages && globalThis.__hlPages[pageKey];
        if (!url.searchParams.get('fresh') && cached && now - cached.t < 600000)
          return json(cached.d, 200, { 'X-Cbx-Cache': 'hit' });
        const H = { Authorization: 'Bearer ' + env.HL_API_KEY, Version: '2021-07-28', Accept: 'application/json' };
        const base = 'https://services.leadconnectorhq.com';
        const hl = async (q) => { const r = await fetch(base + q, { headers: H }); if (!r.ok) throw new Error('HighLevel ' + q.split('?')[0] + ' → ' + r.status); return r.json(); };
        try {
        const cf = await hl(`/locations/${env.HL_LOCATION_ID}/customFields`);
        const fieldName = {}; (cf.customFields || []).forEach(f => fieldName[f.id] = f.name);
        const fids = n => Object.keys(fieldName).filter(id => fieldName[id] === n);
        const AGENT = fids('Agent Name');
        /* "CB Number" (on the form since 9 Nov 2026) is the agent's own code — exact where the free-text name is a guess.
           Sent as-is when it is a well-formed CB; the consumers decide it against the Agent List (name wins a clash). */
        const CBNUM = fids('CB Number');
        const cbOfField = (c) => { const m = /^CB(\d{1,4})$/.exec(fval(c, CBNUM).toUpperCase().replace(/[^A-Z0-9]/g, '')); return m ? 'CB' + parseInt(m[1], 10) : ''; };
        const BLOCKS = [
          ['Full Name and Surname', 'Referral Contact Number'],
          ['Referral 2 Full Name', 'Referral 2 Contact Number'],
          ['Referral 3 Full Name', 'Referral 3 Contact Number'],
          ['Referral 4 Full Name', 'Referral 4 Contact Number'],
          ['Referral 5 Full Name', 'Referral 5 Contact Number'],
        ].map(pair => pair.flatMap(fids));
        const contacts = []; let said = after || null, sa = afterT || null, pages = 0, next = null;
        for (;;) {
          let q = `/contacts/?locationId=${env.HL_LOCATION_ID}&limit=100`;
          if (said) q += `&startAfterId=${said}&startAfter=${sa}`;
          const r = await hl(q);
          const batch = r.contacts || [];
          contacts.push(...batch);
          if (batch.length < 100) break;
          said = (r.meta && r.meta.startAfterId) || batch[batch.length - 1].id;
          sa = (r.meta && r.meta.startAfter) || new Date(batch[batch.length - 1].dateAdded || 0).getTime();
          if (++pages >= HL_PAGES_PER_CALL) { next = { after: String(said), afterT: String(sa) }; break; }
        }
        const fval = (c, ids) => { for (const f of (c.customFields || [])) if (ids.includes(f.id) && String(f.value ?? '').trim() !== '') return String(f.value).trim(); return ''; };
        const rows = [];
        for (const c of contacts) {
          let n = BLOCKS.filter(ids => fval(c, ids) !== '').length;
          if (!n && (c.tags || []).some(t => /referral/i.test(t))) n = 1;   // tagged referral with empty blocks still counts once
          if (!n) continue;
          rows.push({ id: c.id, created: String(c.dateAdded || '').slice(0, 10), agent: fval(c, AGENT), referrer: c.contactName || '', count: n, cb: cbOfField(c) });
        }
        const d = { rows, contacts: contacts.length, pulled_at: new Date().toISOString(), next };
        globalThis.__hlPages = globalThis.__hlPages || {};
        globalThis.__hlPages[pageKey] = { t: now, d };
        return json(d, 200, { 'X-Cbx-Cache': 'miss' });
        } catch (e) {
          // say WHY in the answer (a HighLevel status, or a platform limit) — a bare 500 cost a day to diagnose
          return json({ error: 'Referrals pull failed: ' + String((e && e.message) || e).slice(0, 200) }, 502);
        }
      }

      // ---------- shared app state (multi-user persistence for both dashboards) ----------
      // Stored in the rules table under 'kv:' keys (no DDL needed). Last write wins.
      // kv v2 — big-data safe. Payloads live in Supabase STORAGE (streamed
      // through, no JSON parsing — a multi-MB upload costs ~zero Worker CPU);
      // the rules row holds only a pointer + updated_at for newest-wins sync.
      /* BULK FRESHNESS (perf audit, 2026-08-27): every source's updated_at in ONE
         request, so the Ops boot can skip re-downloading the ~154 MB of fact blobs
         that have not changed since its local snapshot. Same data the per-key
         ?meta beacon serves, without 15 round-trips. Staff only — the deny-by-default
         portal lockdown already refuses agent/team_leader here. */
      if (path === '/api/kv-meta' && req.method === 'GET') {
        const prefix = String(url.searchParams.get('prefix') || '').replace(/[^\w:.-]/g, '').slice(0, 40);
        if (!prefix) return json({ error: 'prefix required' }, 400);
        if (/^cb-/.test(prefix)) stampAppOpen(DB, ctx, 'ops');           // the Ops boot
        else if (/^vas/.test(prefix)) stampAppOpen(DB, ctx, 'vas');
        const rows = await DB.select(`rules?key=like.${encodeURIComponent('kv:' + prefix + '%')}&select=key,updated_at`);
        const keys = {}; for (const r of rows || []) keys[String(r.key).slice(3)] = r.updated_at || '';
        return json({ keys });
      }
      /* WEEKDAY SIGN-INS PER AGENT (Nick, 2026-08-28) — the source for the composite
         score's 5-point sign-in bonus. Nothing new is tracked: every successful login
         already writes a `login_ok` row to auth_log, and agents sign in with their CB
         number, so agent sign-ins are already distinguishable from staff ones.

         THE WEEKDAY IS DECIDED IN JOHANNESBURG, NOT IN UTC. auth_log.at is stored UTC;
         an agent signing in at 01:00 on Monday in Durban is 23:00 Sunday in UTC, and
         reading the weekday off the raw timestamp would pay them nothing for it. The
         window is widened by a day at each end for the same reason, then trimmed after
         the shift so a sign-in on the boundary is not lost.

         Staff only, like every other analytics route — the portal lockdown refuses
         agent and team_leader tokens here, so one agent can never enumerate another's
         sign-in history. */
      if (path === '/api/agent-signins' && req.method === 'GET') {
        const clean = (s) => String(s || '').slice(0, 10).replace(/[^\d-]/g, '');
        const from = clean(url.searchParams.get('from')), to = clean(url.searchParams.get('to'));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
          return json({ error: 'from and to required as YYYY-MM-DD' }, 400);
        const TZ = 2;                                        // Africa/Johannesburg, no DST
        const shift = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000)
          .toISOString().slice(0, 10);
        const { rows, more } = await selectPaged(DB,
          `auth_log?event=eq.login_ok&at=gte.${shift(from, -1)}T00:00:00Z&at=lte.${shift(to, 1)}T23:59:59Z` +
          `&select=username,at&order=at.asc,id.asc`);   // paged past the 1000-row cap (W2)
        const days = {}, seen = new Set();
        for (const r of rows || []) {
          const u = String(r.username || '').trim().toUpperCase();
          if (!/^CB\d{1,5}$/.test(u)) continue;              // agents only; staff logins are not scored
          const local = new Date(Date.parse(r.at) + TZ * 3600000);
          const d = local.toISOString().slice(0, 10);
          if (d < from || d > to) continue;                  // trim the widened edges
          const dow = local.getUTCDay();                     // already shifted, so this is the SAST weekday
          if (dow === 0 || dow === 6) continue;              // weekdays only
          const k = u + '|' + d; if (seen.has(k)) continue;  // one day pays once, however many sign-ins
          seen.add(k);
          (days[u] = days[u] || []).push(d);
        }
        /* WHO EVEN HAS A LOGIN. "Signed in on no days" and "has no account to sign in
           with" are different facts and the score must not confuse them: an agent we
           have never provisioned — Hezron today — has to read as UNMEASURED, not as
           five points lost for our own backlog. Only app_users can answer that, so it
           travels with the counts. */
        const users = (await selectPaged(DB, `app_users?select=username&order=id.asc`, { maxPages: 3 })).rows;   // ≤ 3 pages: 1 + 12 + 3 subrequests
        const provisioned = [];
        for (const u of users || []) {
          const n = String(u.username || '').trim().toUpperCase();
          if (/^CB\d{1,5}$/.test(n)) provisioned.push(n);
        }
        /* truncated: the window held more sign-ins than one request may read — the days above are a floor, not the count */
        return json({ from, to, tz: 'Africa/Johannesburg', weekdaysOnly: true, days, provisioned, ...(more ? { truncated: true } : {}) });
      }
      /* A REFUSED SAVE REPORTS ITSELF (2026-09-07). Nick's Ops tab said "2 items NOT saved"
         all morning and the server had no trace: a refused or failed request is not a write,
         so kv_write_log — the record of what ARRIVED — could not see it, and the toast with
         the status code lived twelve seconds. Both dashboards now post the key, the status
         and the build here from their failure branch; the health cron alerts on a cluster. */
      if (path === '/api/save-fail' && req.method === 'POST') {
        let b = null; try { b = await req.json(); } catch { return json({ error: 'json body required' }, 400); }
        const row = { username: (user && user.username) || '', app: String(b.app || '').slice(0, 8), key: String(b.key || '').slice(0, 80),
          status: String(b.status || '').slice(0, 300), detail: String(b.detail || '').slice(0, 300), build: String(b.build || '').slice(0, 16),
          ua: String(req.headers.get('user-agent') || '').slice(0, 200) };
        console.warn('[save-fail] ' + row.username + ' ' + row.app + ' ' + row.key + ' → ' + row.status);
        try { await DB.insert('save_failures', [row]); } catch (e) { /* the report must never fail the client's retry loop */ }
        return json({ ok: true });
      }
      /* SNOOZE A ROUTINE ALERT UNTIL SAST MIDNIGHT (spec 078) — recipients only, decided in health.mjs snoozeRoute */
      if (path === '/api/health/snooze' && req.method === 'POST') {
        const sr = await snoozeRoute(DB, user, await req.json().catch(() => ({})), Date.now());
        return json(sr.body, sr.status);
      }
      if (path === '/api/kv' && req.method === 'GET') {
        const key = url.searchParams.get('key') || '';
        if (!kvKeyValid(key)) return json({ error: key ? 'invalid key: a plain name only (letters, digits . _ : -)' : 'key required' }, 400);   // W1, spec 014
        /* THE HEALTH BANNER HAS THREE READERS (Nick, 2026-09-15: "all these notifications must only be
           sent to aarav, nicholas and barry"). Every open PULSE and Ops tab polls this key; anyone else
           now receives an empty alert list — the cadence still travels, since the Upload Station's
           "expected by" strip is not a notification. The sentinel itself keeps writing for everyone. */
        if (key === 'health-alerts' && !HEALTH_RECIPIENTS.has(String((user && user.username) || '').toLowerCase())) {
          const hr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:health-alerts')}&select=value,updated_at`).catch(() => null);
          let cad = [], at = '';
          try { const v = JSON.parse((hr && hr[0] && hr[0].value && hr[0].value.data) || '{}'); cad = v.cadence || []; at = v.checked_at || ''; } catch (e) {}
          return new Response(JSON.stringify({ alerts: [], checked_at: at, cadence: cad, recipients_only: true }),
            { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Cbx-Version': (hr && hr[0] && hr[0].updated_at) || '' } });
        }
        /* THE REFERRALS SNAPSHOT IS STAFF-ONLY (spec 002 C3): every agent's referral counts. PULSE reads it; a portal role never does,
           even one that also holds a management app (portalOnly() above only closes portal-only logins). */
        if (key === 'referrals-latest' && !referralsReadAllowed(user)) return json({ error: 'Not permitted.' }, 403);
        /* THE RAW VT DIGEST IS STAFF MATERIAL (spec 071 review M3): it carries floor.unmatched.names and every VT row; a portal role
           reads its own slice through /api/portal/vt/*, never this key — whatever management app it also holds (rules.mjs). */
        if (isVtDigestKey(key) && !vtDigestReadAllowed(user)) return json({ error: 'Not permitted.' }, 403);
        if (key === 'vas-state' && !url.searchParams.get('meta')) stampAppOpen(DB, ctx, 'vas');   // the PULSE boot
        else if (key === 'cb-config' && !url.searchParams.get('meta')) stampAppOpen(DB, ctx, 'ops');
        /* A RECIPIENT'S ALERT LIST CARRIES THE SHARED SNOOZES (spec 078): ONE select for both rows, merged here so the page only
           paints — snoozing never changes what the cron detects. Same shape and headers as the stored row otherwise. */
        if (key === 'health-alerts' && !url.searchParams.get('meta')) {
          const hr = await DB.select(`rules?key=in.(${encodeURIComponent(ALERTS_KEY + ',' + SNOOZES_KEY)})&select=key,value,updated_at`);
          const ar = (hr || []).find((x) => x.key === ALERTS_KEY), sr = (hr || []).find((x) => x.key === SNOOZES_KEY);
          if (!ar) return json({ found: false }, 404, { 'X-Cbx-Version': 'none' });
          let v = {}, sn = {};
          try { v = JSON.parse((ar.value && ar.value.data) || '{}'); } catch (e) { /* unreadable alerts row: serve none */ }
          try { sn = JSON.parse((sr && sr.value && sr.value.data) || '{}'); } catch (e) { /* unreadable snoozes row: none apply */ }
          v.alerts = mergeSnoozes(v.alerts || [], sn, Date.now());
          return new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8',
            'X-Cbx-Version': (ar.updated_at || '') + '|' + ((sr && sr.updated_at) || '') } });
        }
        const r = await DB.select(`rules?key=eq.${encodeURIComponent('kv:' + key)}&select=value,updated_at`);
        if (!r || !r.length) return json({ found: false }, 404, { 'X-Cbx-Version': 'none' });
        // meta mode: freshness beacon only — lets open tabs poll for other users'
        // uploads cheaply (no payload streamed) and re-pull when it changes.
        if (url.searchParams.get('meta')) return json({ found: true, updated_at: r[0].updated_at || '',
          ...(key === 'vas-summary' ? { state_version: String((r[0].value && r[0].value.state_version) || '') } : {}) });   // which state the summary describes (031)
        const v = r[0].value || {};
        /* A WRITE IN FLIGHT IS NOT READABLE (2026-09-14). A compare-and-set writer (below) marks the
           pointer `writing` before it uploads the blob, and clears it — with the new version — only
           once the blob is in place. Serving the blob in between would hand a reader the OLD bytes
           under whatever stamp it sees, and a writer working from that copy would later win a
           compare-and-set it should have lost. So the reader is asked to come back in a moment.
           A mark older than the TTL is a writer that died mid-way and is ignored. */
        if (v.writing && Date.now() - Date.parse(v.writing) < KV_WRITING_TTL_MS)
          return json({ error: 'write_in_progress', retry_in_ms: 1500 }, 425, { 'Retry-After': '2' });
        const hs = { 'Content-Type': 'text/plain; charset=utf-8', 'X-Cbx-Version': r[0].updated_at || '' };
        if (v.store) { // payload in Storage — stream it straight through
          const sr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${v.store}`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY } });
          if (!sr.ok) return json({ found: false }, 404);
          /* A STORE KEPT COMPRESSED (spec 013) goes out compressed, labelled so the browser unpacks it. Decided by the
             stored BYTES (the first chunk), never by a flag — a tool that rewrote the store plain is read correctly too. */
          const { gz, body: stored } = await openStored(sr.body);
          return gz ? new Response(stored, { status: 200, headers: { ...hs, 'Content-Encoding': 'gzip' }, encodeBody: 'manual' })
            : new Response(stored, { status: 200, headers: hs });
        }
        return new Response(String(v.data ?? ''), { status: 200, headers: hs }); // legacy small row
      }
      if (path === '/api/kv' && req.method === 'POST') {
        const qk = url.searchParams.get('key');
        if (!kvKeyValid(qk)) return json({ error: qk ? 'invalid key: a plain name only (letters, digits . _ : -)' : 'key required' }, 400);   // W1: never a path
        /* the digest, report and referral keys are staff-written only (review M1) — a team leader or campaign manager that also holds a management app is refused */
        if (!kvWriteAllowed(qk, user)) return json({ error: 'Not permitted.' }, 403);
        /* THE VT DIGEST IS WRITTEN BY COMPARE-AND-SET ONLY (spec 071 review M1): the publisher reads the key's version (?meta=1)
           and sends it as X-Cbx-Base, so two tabs, a retry or a slow station can never silently overwrite each other — the loser
           is told version_conflict, re-reads and asks the fence again (which also refuses older figures, rules.mjs). */
        const isVt = isVtDigestKey(qk);
        if (isVt && req.headers.get('X-Cbx-Base') == null)
          return json({ error: 'base_required: a Vehicle Tracking digest is written by compare-and-set — send X-Cbx-Base (the version from GET /api/kv?key=' + qk + '&meta=1, or none)' }, 428);
        // raw mode: body is the payload itself, streamed into Storage. A Storage
        // refusal (e.g. bucket missing) fails loudly — that is a misconfiguration
        // to fix, not to paper over with an inline-row fallback.
        const objPath = 'raw/kv/' + qk;
        /* SERVER-SIDE WIPE GUARD (17 Aug incident, twice in one hour). A tab running an old
           build and holding an empty state pushed 20KB of nothing over 1.08MB of uploads —
           and re-pushed it minutes after the blob was restored, because client-side guards
           cannot reach a zombie tab that never reloads. The server is the one place every
           tab must pass through: a drastic shrink of the state blob (new body under a tenth
           of the stored copy, and small in absolute terms) is refused with 409 unless the
           client explicitly declares the clear (?force=1, sent by the Danger-zone action in
           current builds). Old tabs surface the 409 through their existing "Cloud save
           failed" toast — loud, and harmless. */
        /* GZIPPED UPLOADS (perf, 2026-08-28). Browsers compress downloads but never request
           BODIES, so every save pushed the whole state uncompressed — 8.8 MB of VAS state
           over a South African upload link after every change, and PULSE state is ~90%
           repetitive case rows, so it compresses about ten to one. The client may now send
           `Content-Encoding: gzip`; it is decompressed HERE, so what lands in Storage is
           exactly the same plain JSON as before and every other reader (the roster mirror,
           the other dashboards, the maintenance scripts) is untouched. A client that cannot
           compress simply omits the header and takes the old path. */
        let body;
        let gzRaw = null, gzSize = 0;   // a store too big to unpack, kept compressed (spec 013)
        let rawBytes = null;            // a plain vas-state kept as its bytes, never decoded (spec 031)
        /* THE VAS STATE IS KEPT AS IT ARRIVES (Spec Kit 031, 2026-10-11). Every VAS save — ~20 MB unpacked, 20–25 a day —
           was unpacked whole here and re-sent to Storage as text: the CPU and memory behind the 102 requests Cloudflare
           killed on 9 Oct. PULSE sends it gzipped; it is now stored as those bytes (the GET below already serves a gzip
           store with Content-Encoding: gzip, which the browser unpacks), and a plain body from an old tab is stored as
           its bytes. Nothing unpacks it on this path. The checks that read the body are kept, cheaply:
             · is it gzip / JSON — the first 16 KB only (gzipStart);
             · its unpacked size — the gzip trailer (gzipIsize), which the wipe guard below compares;
             · an empty state — PULSE declares &files=<n>, trusted only to REFUSE (files=0 without force → 409).
           The Worker's own readers of the state use the engine's summary (vasView).
           REVIEW (round 2): the unpacked size is capped as before (KV_INFLATE_MAX → 413); a gzip that DECLARES nothing
           (a page cached from before 031) is checked the old way — unpacked in full, streaming, under the cap, kept only
           as a byte count and its first/last characters (gzipEnvelope) — and a plain body must be a JSON object. */
        const keepAsSent = qk === 'vas-state';
        /* WHO MAY WRITE THE VAS STATE AND ITS SUMMARY (review F1.3/F2): admin, or a full session holding the VAS app —
           every real writer of the last 30 days (vas-summary.mjs vasWriteAllowed names them). */
        if ((keepAsSent || qk === 'vas-summary') && !vasWriteAllowed(user)) return json({ error: 'Not permitted.' }, 403);
        if (keepAsSent && url.searchParams.get('files') === '0' && !url.searchParams.get('force'))
          return json({ error: 'empty_state: refusing to replace the VAS state with one that holds no uploaded files. If this clear is deliberate, use the app\'s Danger zone.' }, 409);
        {
          /* Decided by the BYTES, not by the header. Some edges decompress a gzipped request
             body before it reaches the Worker and some pass it through, so trusting
             Content-Encoding would corrupt the store in whichever case guessed wrong — and a
             corrupted vas-state is the whole floor's data. The gzip magic number (1f 8b) is
             unambiguous, and plain JSON can never start with it. */
          const buf = await req.arrayBuffer();
          const u8 = new Uint8Array(buf);
          if (keepAsSent && u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
            const isize = gzipIsize(u8);
            if (isize == null) return json({ error: 'could not decompress the upload: its gzip trailer does not fit its length (truncated or garbled)' }, 400);
            /* NOTHING UNPACKS THE WHOLE BODY, SO NOTHING CHECKS ITS CRC — the page therefore declares what it sent
               (review, 031): &gz=<compressed bytes> and &size=<unpacked bytes>. Trusted only to REFUSE: a body shorter
               than declared, or a trailer that disagrees with the size the page compressed, is a 400 — never stored. */
            const declGz = url.searchParams.get('gz'), declSize = url.searchParams.get('size');
            if (declGz != null && Number(declGz) !== u8.length)
              return json({ error: 'the upload arrived incomplete: ' + u8.length + ' of ' + declGz + ' bytes' }, 400);
            if (declSize != null && Number(declSize) !== isize)
              return json({ error: 'could not decompress the upload: its gzip trailer says ' + isize + ' bytes, the page compressed ' + declSize }, 400);
            const capNow = declGz != null && declSize != null ? VAS_STATE_MAX : KV_INFLATE_MAX;
            if (isize > capNow)
              return json({ error: 'too large: vas-state would unpack to ' + Math.round(isize / 1048576) + ' MB, over the ' + Math.round(capNow / 1048576) + ' MB the server accepts' }, 413);
            if (declGz != null && declSize != null) {
              /* a current page: the cheap path — the first 16 KB say it is JSON, the declarations vouch for the rest */
              const start = await gzipStart(u8);
              if (start.error) return json({ error: 'could not decompress the upload: ' + start.error }, 400);
              if (!/^\s*\{/.test(start.text)) return json({ error: 'not JSON: the VAS state is a JSON object' }, 400);
            } else {
              /* an old tab: the old cost, once, under the cap — and the body must really be an object */
              const env0 = await gzipEnvelope(u8, KV_INFLATE_MAX);
              if (env0.error === 'too_large') return json({ error: 'too large: vas-state unpacks past the ' + Math.round(KV_INFLATE_MAX / 1048576) + ' MB the server accepts' }, 413);
              if (env0.error) return json({ error: 'could not decompress the upload: ' + env0.error }, 400);
              if (!env0.object) return json({ error: 'not JSON: the VAS state is a JSON object' }, 400);
              if (env0.size !== isize) return json({ error: 'could not decompress the upload: its gzip trailer does not match its contents' }, 400);
            }
            gzRaw = u8; gzSize = isize; body = '';
          } else if (keepAsSent) {
            if (u8.length > KV_INFLATE_MAX) return json({ error: 'too large: vas-state is over the ' + Math.round(KV_INFLATE_MAX / 1048576) + ' MB the server accepts' }, 413);
            if (!plainIsObject(u8)) return json({ error: 'not JSON: the VAS state is a JSON object' }, 400);
            rawBytes = u8; body = '';
          } else if (qk === 'vas-summary' && ((u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) ? ((gzipIsize(u8) ?? Infinity) > SUMMARY_MAX) : u8.length > SUMMARY_MAX)) {
            return json({ error: 'too large: a VAS summary is at most ' + Math.round(SUMMARY_MAX / 1048576) + ' MB' }, 413);
          } else if (isVt && ((u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) ? ((gzipIsize(u8) ?? Infinity) > VT_DIGEST_MAX) : u8.length > VT_DIGEST_MAX)) {
            /* THE VT DIGEST'S CAP (spec 071 review H2b): decided from the byte length or the gzip trailer, before anything is unpacked;
               a trailer that lies is caught by the counted unpack below (countCap at the same line) */
            return json({ error: 'too large: a Vehicle Tracking digest is at most ' + Math.round(VT_DIGEST_MAX / 1048576) + ' MB unpacked (a business month is about 0.3 MB) — this one was not stored' }, 413);
          } else if (u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
            /* A STORE TOO BIG TO UNPACK IS KEPT COMPRESSED (Spec Kit 013, 2026-10-07). Ops' ViciDial store — a row per
               call — reached 132.7 MB, and unpacking the whole of it here ran out of memory ("Memory limit exceeded
               before EOF"): no ViciDial save landed after 28 Sep, and every relay cycle failed the same save again.
               The unpacked size is in the gzip trailer (ISIZE, last four bytes), so it is known WITHOUT unpacking. Past
               the line, only the first chunk is unpacked — enough to know it is JSON — and the bytes are stored as
               they came; the GET below sends them on with Content-Encoding: gzip and the browser unpacks them. Only
               the Ops fact stores (cb-facts-*) may be kept that way: every other key is read by this Worker. */
            const isize = u8.length >= 18 ? ((u8[u8.length - 4] | (u8[u8.length - 3] << 8) | (u8[u8.length - 2] << 16) | (u8[u8.length - 1] << 24)) >>> 0) : 0;
            if (isize > KV_INFLATE_MAX) {
              if (!/^cb-facts-/.test(qk))
                return json({ error: 'too large: ' + qk + ' would unpack to ' + Math.round(isize / 1048576) + ' MB, over the ' + Math.round(KV_INFLATE_MAX / 1048576) + ' MB the server reads' }, 413);
              const start = await gzipStart(buf);
              if (start.error) return json({ error: 'could not decompress the upload: ' + start.error }, 400);
              if (!/^\s*[\[{]/.test(start.text)) return json({ error: 'not JSON: a compressed store must hold a JSON array or object' }, 400);
              gzRaw = u8; gzSize = isize; body = '';
            } else {
              try {
                /* counted and capped (review F1d): a trailer can lie, so the unpack stops at the line it claims to be under */
                body = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(countCap(qk === 'vas-summary' ? SUMMARY_MAX : isVt ? VT_DIGEST_MAX : KV_INFLATE_MAX))).text();
              } catch (e) {
                if (/too_large/.test(String((e && e.message) || e))) return json({ error: 'too large: ' + (isVt ? 'a Vehicle Tracking digest is at most ' + Math.round(VT_DIGEST_MAX / 1048576) + ' MB unpacked — ' + qk + ' unpacks past it and was not stored' : qk + ' unpacks past what the server reads') }, 413);
                return json({ error: 'could not decompress the upload: ' + (e && e.message || e) }, 400);
              }
            }
          } else body = new TextDecoder().decode(buf);
        }
        /* THE LIVE AGENT DIGEST MUST BE THE CURRENT MONTH (Nick, 2026-09-03). A PULSE tab
           reviewing a past month republished it as kv:agent-digest, and every agent's
           Today page read August on 3 September. The publisher now fences itself, but a
           tab on an older build cannot be fixed from here — so the server refuses the
           write too: a live-key payload whose period is not the current SAST month is
           409'd. History keys (agent-digest-YYYY-MM) are untouched; the republish tool
           writes Storage directly and is unaffected. */
        /* THE SUMMARY IS CHECKED BEFORE IT IS STORED (review F2, 031): its shape (vas-summary.mjs), and that it describes
           the state AS IT IS NOW — a summary for an older version (two quick saves landing out of order, a tab that fell
           behind) is 409 stale_summary, so it can never overwrite a newer one. Its pointer carries state_version, which
           the ?meta=1 poll returns so a page can see the summary is behind and catch it up. */
        let summaryOf = null;
        if (qk === 'vas-summary') {
          let sj = null; try { sj = JSON.parse(body); } catch (e) { return json({ error: 'bad_summary: not JSON' }, 400); }
          const problem = summaryProblem(sj);
          if (problem) return json({ error: 'bad_summary: ' + problem }, 400);
          const sr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:vas-state')}&select=updated_at`);
          const stateAt = (sr && sr[0] && sr[0].updated_at) || '';
          if (!sameStamp(String(sj.state_version), stateAt)) return json({ error: 'stale_summary: it describes another version of the VAS state', current: stateAt }, 409);
          summaryOf = String(sj.state_version);
        }
        /* a Vehicle Tracking digest (scorecard:'vt') never lands on any VAS digest or report key (spec 071): its rows carry no VAS
           figure, so the VAS emptiness rule would read it as an empty month and the rollover grace could let it in.
           REVIEW M2 (2026-11-23): decided from the PARSED body wherever the key sits — for the live keys the fence below parses
           anyway, so the body is parsed ONCE here and that object is reused. A history / range key is not parsed today (a VAS month
           is ~1 MB and a parse would put its publish near the 10 ms CPU line), so its body is scanned for the key/value pair
           instead — any order, any whitespace; no VAS payload carries a "scorecard" key. */
        const vasFenced = qk === 'agent-digest' || /^agent-reports-(variance|leads)$/.test(qk);   // the report keys are fenced to the live month too (2026-09-21)
        let pj0;   // undefined = not JSON
        if (vasFenced) { try { pj0 = JSON.parse(body); } catch (e) { pj0 = undefined; } }
        if (vasFenced ? !!(pj0 && typeof pj0 === 'object' && pj0.scorecard === 'vt')
          : /^agent-(digest|reports)/.test(qk) && /"scorecard"\s*:\s*"vt"/.test(String(body || '')))
          return json({ error: 'vt_payload: a Vehicle Tracking digest goes to kv:vt-digest, never to ' + qk }, 400);
        let digestFrom = null;   // the live digest's period, stamped on its pointer row below (rollover grace)
        let digestDays = null;   // the sales days the live digest covers, stamped beside `period` (Spec Kit 086 R12)
        let digestEmpty = false;   // an `empty:true` payload (spec 002 C2): its pointer row is stamped `empty` beside `period`
        if (vasFenced) {
          let from = '', payloadEmpty = false;
          let pj = null;
          try { if (pj0 === undefined) throw new Error('not JSON'); pj = pj0; from = String((pj.period || {}).from || ''); }
          catch (e) { return json({ error: 'agent-digest body is not JSON with a period' }, 400); }          /* EMPTINESS IS DERIVED HERE, never taken from the client's flag (review M1): no agents → 400 empty_digest; flagged empty
             over figures → 400 bad_empty; unflagged with every figure null → empty all the same. The pointer stamp uses this value. */
          if (qk === 'agent-digest') {
            const em = digestEmptiness(pj);
            if (em.error) return json({ error: em.error }, 400);
            payloadEmpty = em.empty;
          }
          const cur = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);
          /* ROLLOVER GRACE (2026-10-01, rules.mjs liveDigestAllowed): the closed month may stay live until the
             current month publishes. What the live key holds is read only when it matters, FRESH (never a
             60 s-old cached copy), cheaply (the period stamped on the pointer row; the whole digest only for a
             row written before the stamp existed) — and a failed read REFUSES: "could not tell" must never
             read as "nothing is live", or a September tab lands over October on one Storage blip (review). */
          /* EMPTY OVER DATA (spec 002 C2, 2026-10-01): an `empty:true` payload for the CURRENT month is allowed — except over
             a non-empty digest of the same month. So an empty payload reads what is live too, even when it is this month. */
          let liveFrom = '', liveEmpty = false;
          if (from.slice(0, 7) !== cur || payloadEmpty) {
            try {
              const row = ((await DB.select('rules?key=eq.' + encodeURIComponent('kv:agent-digest') + '&select=value')) || [])[0];
              const v = (row && row.value) || null;
              if (v && typeof v.period === 'string') { liveFrom = v.period; liveEmpty = v.empty === true; }
              else if (v) {
                if (globalThis.__digestCaches) delete globalThis.__digestCaches['kv:agent-digest'];
                const live = await loadDigest(DB);   // storageGet answers null on ANY failure — a row with no readable digest is "could not tell"
                if (!live) throw new Error('the live digest has a row but its object did not read');
                liveFrom = String((live.period || {}).from || ''); liveEmpty = live.empty === true;
              }
            } catch (e) {
              return json({ error: 'live digest not readable — a ' + (from.slice(0, 7) || 'dateless') + ' digest is refused until it is (' + String(e && e.message || e).slice(0, 120) + ')' }, 503);
            }
          }
          if (!liveDigestAllowed(from, liveFrom, Date.now()))
            return json({ error: 'stale_month: the live agent digest must be the current month (' + cur + ') — or the month just closed until ' + cur + ' publishes; got ' + (from || 'no period') + '. Publish it under its own agent-digest-YYYY-MM key instead.' }, 409);
          if (emptyOverData(payloadEmpty, from, liveFrom, liveEmpty))
            return json({ error: 'empty_over_data', message: 'The live agent digest already holds ' + liveFrom.slice(0, 7) + ' figures; an empty month payload never replaces them.' }, 409);
          /* HALF-LOADED FIGURES WAIT (Spec Kit 086 R12): the live digest stays, its pointer says a hold is on (agents read "update
             in progress", the health cron raises it), and the team leader reports wait with it. The next digest that covers the
             days replaces the pointer and so ends the hold. A failed read REFUSES, as above. */
          if (!payloadEmpty) {
            const dk = 'rules?key=eq.' + encodeURIComponent('kv:agent-digest');
            let v = null, was = null, rowAt = '';
            try {
              const row = ((await DB.select(dk + '&select=value,updated_at')) || [])[0] || {};
              v = row.value || null; rowAt = row.updated_at || '';
              if (v && qk === 'agent-digest') {
                if (Number.isFinite(v.days)) was = { from: v.period, days: v.days };
                else { const d = await loadDigest(DB); if (!d) throw new Error('the live digest has a row but its object did not read'); was = { from: (d.period || {}).from, days: digestSalesDays(d) }; }
              }
            } catch (e) { return json({ error: 'live digest not readable — nothing is published over it until it is (' + String(e && e.message || e).slice(0, 120) + ')' }, 503); }
            if (qk !== 'agent-digest') {
              if (v && v.held && String(v.period || '').slice(0, 7) === from.slice(0, 7)) return json({ error: 'partial_month: the live figures are held until the uploads are complete; the reports wait with them' }, 409);
            } else {
              digestDays = digestSalesDays(pj);
              if (was && coversFewerDays(from, digestDays, was.from, was.days)) {
                /* only over the pointer that was judged: the Worker's publish moves the row's updated_at, the scheduled job's the value's own */
                await DB.update(dk + (rowAt ? '&updated_at=eq.' + encodeURIComponent(rowAt) : '') + '&' + encodeURIComponent('value->>updated_at') + '=' + (v.updated_at ? 'eq.' + encodeURIComponent(v.updated_at) : 'is.null'), { value: { ...v, days: was.days, held: { at: (v.held && v.held.at) || new Date().toISOString(), days: digestDays, live: was.days } } });
                if (globalThis.__digestCaches) delete globalThis.__digestCaches['kv:agent-digest'];
                return json({ error: 'partial_month: these figures cover ' + digestDays + ' sales days and the live ones ' + was.days + '. The live ones stay until the uploads are complete.' }, 409);
              }
            }
          }
          if (qk === 'agent-digest') { digestFrom = from; digestEmpty = payloadEmpty; }
        }
        /* THE LIVE MONTH'S OWN COPY WAITS WITH IT (Spec Kit 086 R12): agent-digest-YYYY-MM is what "past months" opens. Decided from
           the pointer, never by parsing this body (the CPU line above); the page sends it only after the live answer. */
        if (/^agent-digest-\d{4}-\d{2}$/.test(qk)) {
          let v = null;
          try { v = (((await DB.select('rules?key=eq.' + encodeURIComponent('kv:agent-digest') + '&select=value')) || [])[0] || {}).value || null; }
          catch (e) { return json({ error: 'live digest not readable — the month\'s copy is refused until it is (' + String(e && e.message || e).slice(0, 120) + ')' }, 503); }
          if (v && v.held && String(v.period || '').slice(0, 7) === qk.slice(-7)) return json({ error: 'partial_month: the live figures are held until the uploads are complete; this month\'s copy waits with them' }, 409);
        }
        /* THE VEHICLE TRACKING DIGEST FENCE (spec 071, FR-050): kv:vt-digest is the CURRENT SAST business month (26th–25th,
           rollover grace), kv:vt-digest-cycle-YYYY-MM exactly that month, the whole month only, an empty payload never over
           data — the VAS fence on the VT calendar (rules.mjs vtDigestFence). Staff-only via GUARDED_KV above. */
        let vtPointer = null;
        if (isVtDigestKey(qk)) {
          const f = await vtKvFence(DB, qk, body, Date.now(), vtDigestFence);
          if (f.error) return json({ error: f.error }, f.status);
          vtPointer = f.pointer;
        }
        /* the size the wipe guard and the write log speak in: UNPACKED bytes — from the gzip trailer for a compressed
           body (spec 013/031), the byte length for one kept as sent, the text length otherwise (as before) */
        const newSize = gzRaw ? gzSize : rawBytes ? rawBytes.length : body.length;
        if (qk === 'vas-state' && !url.searchParams.get('force')) {
          /* THE STORED SIZE, UNPACKED (spec 031): a state kept compressed is ~1.5 MB of object for ~20 MB of data, so the
             object's length is not comparable — its pointer carries `size`. A pointer without one (written before 031,
             or by a tool) is measured by the object's length, as before. */
          let cur = 0, known = false;
          try {
            const pr = await DB.select('rules?key=eq.' + encodeURIComponent('kv:vas-state') + '&select=value');
            const ps = pr && pr[0] && pr[0].value && pr[0].value.size;
            if (Number.isFinite(+ps) && +ps > 0) { cur = +ps; known = true; }
          } catch (e) { /* fall through to the object's own length */ }
          if (!known && newSize < 120000) {
            const head = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${objPath}`, {
              method: 'HEAD', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY },
            });
            if (head.ok) cur = parseInt(head.headers.get('content-length') || '0', 10);
          }
          if (newSize < 120000 && cur > newSize * 10) {
            return json({ error: 'wipe_blocked: refusing to replace ' + cur + 'B of stored data with ' + newSize + 'B. If this clear is deliberate, use the app\'s Danger zone.' }, 409);
          }
          /* MOST OF THE STORE IS MISSING FROM THIS SAVE (Spec Kit 086 R9, 2026-12-22): 6.4 MB went over 36.5 MB with the
             right version, and the guard above only looks under 120 KB. Refused, recorded, raised by the health cron. */
          if (known && newSize < cur * VAS_MIN_KEEP_SHARE) {
            const at = new Date().toISOString();
            await DB.insert('rules', [{ key: SHRINK_KEY, value: { data: JSON.stringify({ at, by: user.username, from: cur, to: newSize }) }, updated_by: user.username, updated_at: at }], true)
              .catch((e) => console.error('the refused save could not be recorded: ' + String((e && e.message) || e).slice(0, 160)));
            return json({ error: 'shrink_blocked: this save holds far less than the database (' + Math.round(newSize / 1048576) + ' MB against ' + Math.round(cur / 1048576) + ' MB), so it was not stored. Reload the page and upload again. If this clear is deliberate, use the app\'s Danger zone.' }, 409);
          }
        }
        /* COMPARE-AND-SET (2026-09-14 — the Ops fact-store lost update). Every Ops session — a
           browser tab, the headless relay in GitHub Actions — merges a file into the copy of a
           store it loaded at boot and writes the WHOLE store back. Two sessions, two boots, one
           key: the second save silently dropped whatever the first had loaded. Found in the audit:
           ViciDial lost 27–29 Aug and 3 Sep (19,121 rows the batch audit says were loaded) that way.
           A client that sends `X-Cbx-Base: <version it last read>` now gets the write only if that
           is still the current version, and 409 version_conflict otherwise — it then reloads and
           replays its own batches on top. `none` means "I read that there was no row".
           Atomicity: the pointer row is CLAIMED first — one PATCH whose filter is the base version
           and "not already being written" — so of two writers with the same base exactly one
           proceeds; the blob is uploaded second; the claim is turned into the new version third.
           Readers of a claimed pointer are told to retry (GET above), so the blob is never served
           under a stamp it does not belong to. A dead writer's claim expires after KV_WRITING_TTL_MS.
           Clients that send no base — PULSE, the tools — keep the plain upsert path below. */
        const base = req.headers.get('X-Cbx-Base');
        const pk = 'rules?key=eq.' + encodeURIComponent('kv:' + qk);
        let claimed = null;
        if (base != null) {
          const cur = await DB.select(pk + '&select=value,updated_at');
          const row = cur && cur[0];
          const curAt = row ? String(row.updated_at || '') : '';
          if ((base === 'none') !== !row || (row && base !== curAt))
            return json({ error: 'version_conflict', current: curAt || 'none' }, 409);
          const mark = new Date().toISOString();
          if (row) {
            const busy = row.value && row.value.writing && Date.now() - Date.parse(row.value.writing) < KV_WRITING_TTL_MS;
            if (busy) return json({ error: 'version_conflict', current: curAt, reason: 'write_in_progress' }, 409);
            /* the claim does not move the version, so the filter must ALSO say "nobody holds a
               live claim" — or two writers that read the same base would both match it (proved
               live on the probe key, 2026-09-14: 200/200). A claim past the TTL counts as free. */
            const cutoff = new Date(Date.now() - KV_WRITING_TTL_MS).toISOString();
            const won = await DB.updateReturning(pk + '&updated_at=eq.' + encodeURIComponent(curAt)
                + '&or=' + encodeURIComponent('(value->>writing.is.null,value->>writing.lt.' + cutoff + ')'),
              { value: { ...(row.value || {}), writing: mark } });
            if (!won || !won.length) return json({ error: 'version_conflict', current: 'changed' }, 409);
          } else {
            try { await DB.insert('rules', [{ key: 'kv:' + qk, value: { writing: mark }, updated_by: user.username, updated_at: mark }], false); }
            catch (e) { return json({ error: 'version_conflict', current: 'created' }, 409); }   // somebody created it first
          }
          claimed = mark;
        }
        const sr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${objPath}`, {
          method: 'POST',
          headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': gzRaw ? 'application/octet-stream' : 'text/plain', 'x-upsert': 'true' },
          body: gzRaw || rawBytes || body,
        });
        if (!sr.ok) {
          if (claimed) { try { const cur = await DB.select(pk + '&select=value'); const v = { ...((cur && cur[0] && cur[0].value) || {}) }; delete v.writing; await DB.update(pk, { value: v }); } catch (e) {} }
          return json({ error: 'store failed: ' + sr.status + ' ' + (await sr.text()).slice(0, 150) }, 500);
        }
        const newAt = new Date().toISOString();
        /* the VAS state's pointer carries its unpacked size (the wipe guard's yardstick) and, when kept compressed, gz:true */
        const pointer = digestFrom ? { store: objPath, period: digestFrom, ...(digestDays != null ? { days: digestDays } : {}), ...(digestEmpty ? { empty: true } : {}) }
          : vtPointer ? { store: objPath, ...vtPointer, size: newSize }   // the VT digest's pointer: its business month, order stamps, roster index and stored size (spec 071, review H2/M1)
          : keepAsSent ? { store: objPath, size: newSize, ...(gzRaw ? { gz: true } : {}) }
          : summaryOf ? { store: objPath, state_version: summaryOf } : { store: objPath };
        await DB.insert('rules', [{ key: 'kv:' + qk, value: pointer, updated_by: user.username, updated_at: newAt }], true);
        /* the version the client should hold from now on — as the database renders it, which is
           what every later compare is made against */
        let newVer = newAt;
        if (claimed) { try { const vr = await DB.select(pk + '&select=updated_at'); newVer = (vr && vr[0] && vr[0].updated_at) || newAt; } catch (e) {} }
        /* THE PORTAL'S COPY IS DROPPED THE MOMENT A NEW DIGEST LANDS (2026-09-11). loadDigest() keeps a
           60 s copy per isolate so a floor of agents does not read Storage on every open; a team
           leader's Refresh a few seconds after a VAS upload used to get the old copy from it. Only
           this isolate's copy can be dropped — another isolate's ages out inside the minute. */
        if (/^agent-digest(-\d{4}-\d{2})?$/.test(qk) && globalThis.__digestCaches) delete globalThis.__digestCaches['kv:' + qk];
        if (/^agent-reports-(variance|leads)$/.test(qk) && globalThis.__reportCaches) delete globalThis.__reportCaches['kv:' + qk];
        /* THE AGENT→TEAM MAP FOLLOWS THE DIGEST (audit round 3, 2026-08-27). It is the
           authorisation FLOOR for team-leader scoping, and refreshing it only from
           /api/roster left it stale whenever nobody happened to open Ops — measured: it
           still named the previous leader for seven agents a day after they moved. The
           digest is pushed by PULSE on every roster upload and carries the period-correct
           `tl` per agent, so rebuilding the map here refreshes it at the exact moment the
           roster changes. Only rows that actually carry a tl are written — a digest that
           omits one must never blank an existing mapping. Best-effort: a failure here can
           never fail the upload the user is waiting on. */
        if (qk === 'agent-digest') {
          try {
            const d = JSON.parse(body);
            const teams = {};
            for (const a of [...(d.agents || []), ...(d.notCovered || [])])
              if (a && a.code && a.tl) teams[a.code] = a.tl;
            if (Object.keys(teams).length) {
              const cur = await DB.select(`rules?key=eq.${encodeURIComponent('kv:agent-teams')}&select=value`).catch(() => null);
              const prev = (cur && cur[0] && cur[0].value && cur[0].value.teams) || {};
              const merged = { ...prev, ...teams };
              if (JSON.stringify(merged) !== JSON.stringify(prev))
                await DB.insert('rules', [{ key: 'kv:agent-teams',
                  value: { teams: merged, source: 'agent-digest', updated_at: new Date().toISOString() },
                  updated_by: user.username, updated_at: new Date().toISOString() }], true);
            }
          } catch (e) {}
        }
        /* THE WRITE LOG (save-reliability-plan P2a). The rules pointer holds only the
           LATEST write; this row is the history, so "when exactly did saves stop" is a
           query rather than an archaeology dig through Storage timestamps. Deferred and
           best-effort — logging must never slow or fail the save it records. */
        ctx.waitUntil(logKvWrite(DB, qk, newSize, user && user.username));
        return json({ ok: true, version: newVer }, 200, { 'X-Cbx-Version': newVer });
      }
      // Real delete (Upload Station "Delete file"): remove BOTH the Storage object and the
      // pointer row, so the source is gone from the database — not just cleared to empty.
      if (path === '/api/kv' && req.method === 'DELETE') {
        const qk = url.searchParams.get('key');
        if (!kvKeyValid(qk)) return json({ error: qk ? 'invalid key: a plain name only (letters, digits . _ : -)' : 'key required' }, 400);   // W1: never a path
        if (!kvWriteAllowed(qk, user)) return json({ error: 'Not permitted.' }, 403);   // same fence as the POST (review M1)
        if (!canUpload(user)) return NO_UPLOAD();   // deleting a stored file is the Upload Station's job (stability plan, 2026-10-26)
        await fetch(`${env.SUPABASE_URL}/storage/v1/object/raw/kv/${qk}`, {
          method: 'DELETE', headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY },
        }).catch(() => {});                                    // ignore if there was no Storage object
        await DB.del(`rules?key=eq.${encodeURIComponent('kv:' + qk)}`);
        return json({ ok: true, deleted: qk });
      }

      // ---------- daily_eod rows (one row per date) — DORMANT since spec 071 ----------
      // The Tracker app that called this was removed (spec 071, Phase A). The route, its GATED_WRITES entry and the
      // table stay so no data is deleted (D9); dropping them is a later, separate owner decision.
      // Row-level storage: per-date upserts mean two users editing DIFFERENT
      // dates can never clobber each other.
      // The 503 below was load-bearing for the removed tracker page's hydrate() (it fell back to its kv blob).
      if (path === '/api/eod' && req.method === 'GET') {
        try {
          const rows = await DB.select('daily_eod?select=*&order=eod_date.asc');
          return json({ rows: rows || [] });
        } catch (e) { return json({ error: 'no_table', detail: String(e.message || e).slice(0, 120) }, 503); }
      }
      if (path === '/api/eod' && req.method === 'POST') {
        const b = await req.json(); // {date, employed, present, afrilead, jag, vt, gwp, target} or {date, delete:true}
        if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return json({ error: 'valid date required' }, 400);
        if (b.delete) { await DB.del(`daily_eod?eod_date=eq.${b.date}`); return json({ ok: true, deleted: b.date }); }
        await DB.insert('daily_eod', [{
          eod_date: b.date,
          employed: b.employed ?? null, present: b.present ?? null,
          afrilead: b.afrilead ?? null, jag: b.jag ?? null, vt: b.vt ?? null,
          gwp: b.gwp ?? null, target: b.target ?? null,
          updated_by: user.username, updated_at: new Date().toISOString(),
        }], true);
        return json({ ok: true, date: b.date });
      }

      // ---------- Power BI - Active Cases: THE money rows (migration-005) ----------
      // Row-level storage, not the kv JSON blob: a blob cannot be filtered in SQL,
      // and this file is the money. The app keeps its own copy either way, so
      // figures never depend on this.
      if (path === '/api/bi' && req.method === 'GET') {
        const from = url.searchParams.get('from'), to = url.searchParams.get('to');
        const lim = Math.min(Number(url.searchParams.get('limit')) || 20000, 50000);
        const off = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
        let q = 'bi_active_cases?select=*';
        if (/^\d{4}-\d{2}-\d{2}$/.test(from || '')) q += `&contract_create_date=gte.${from}`;
        if (/^\d{4}-\d{2}-\d{2}$/.test(to || '')) q += `&contract_create_date=lte.${to}`;
        q += '&order=contract_create_date.asc,id.asc';
        /* paged past the 1000-row cap (W2), 5 pages a request (W-R1); past that the answer says where to carry on (offset=next_offset) */
        const { rows, more } = await selectPaged(DB, q, { limit: lim, offset: off, maxPages: BI_GET_MAX_PAGES });
        return json({ rows, ...(more ? { truncated: true, next_offset: off + rows.length } : {}) });
      }
      // Deleting the Power BI source also clears its queryable rows (the kv blob is
      // removed separately via DELETE /api/kv). The raw monthly archive in the
      // bi-reports bucket is kept as the audit trail (R-FMT-06 traceability).
      if (path === '/api/bi' && req.method === 'DELETE') {
        if (!canUpload(user)) return NO_UPLOAD();   // wipes EVERY money row — it had no check at all (stability plan, 2026-10-26)
        // rows first (FK), then the batch records — so a later re-upload of the same
        // file is allowed again (its file_hash is no longer on record).
        await DB.del('bi_active_cases?id=gt.0');
        await DB.del('batches?source_type=eq.BI_ACTIVE_CASES');
        return json({ ok: true });
      }
      if (path === '/api/bi' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const b = await req.json();                       // {batch, rows:[ table-shaped ]}
        const rows = Array.isArray(b.rows) ? b.rows : [];
        if (!rows.length) return json({ error: 'rows required' }, 400);

        // IDEMPOTENCY — the same file must never load twice, no matter who uploads it or
        // how many times (a colleague re-uploading, a double-click, or two uploads
        // racing). file_hash identifies the file; a partial unique index on
        // (source_type, file_hash) enforces it even under concurrency (migration-007).
        // This fast check catches the common case; the unique-index catch below closes
        // the race. Months still ACCUMULATE — a genuinely new file (different hash, e.g.
        // next month or a correction) is not skipped; it loads and replaces its own span.
        // W-R2 (014 review): when a batch row WILL be written, its insert is the check (the unique index refuses a second
        // row with this hash) — the up-front select ran only to save work and cost the subrequest the cleanup needs.
        const fileHash = String(b.batch?.file_hash ?? '').trim();
        const batchId = b.batch?.batch_id ? String(b.batch.batch_id) : '';
        const ALREADY = 'This exact file is already loaded — skipped to avoid duplication.';
        const loadedAs = async () => {                    // the batch already holding this file, '' when none
          if (!fileHash) return '';
          const dup = await DB.select(`batches?source_type=eq.BI_ACTIVE_CASES&file_hash=eq.${encodeURIComponent(fileHash)}&select=batch_id&limit=1`);
          return dup && dup.length ? String(dup[0].batch_id) : '';
        };
        if (fileHash && !batchId) {
          const was = await loadedAs();
          if (was) return json({ ok: true, skipped: true, reason: ALREADY, batch_id: was });
        }

        // The file is authoritative ONLY for the span of sale dates it actually
        // carries. Months accumulate — see migration-005 header (deviates from
        // pack R-ING-BI-06 by decision, because this file is uploaded monthly).
        let mn = null, mx = null;
        for (const r of rows) {
          const d = r.contract_create_date;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) continue;
          if (!mn || d < mn) mn = d;
          if (!mx || d > mx) mx = d;
        }
        if (!mn || !mx) return json({ error: 'no valid contract_create_date in rows' }, 400);
        const chunks = Math.ceil(rows.length / BI_CHUNK);
        if (chunks > BI_MAX_CHUNKS)
          return json({ error: 'too_many_rows', detail: rows.length + ' rows need ' + chunks + ' writes; one request can make ' + BI_MAX_CHUNKS + ' (' + (BI_MAX_CHUNKS * BI_CHUNK) + ' rows). Nothing was written — send the file in smaller parts.' }, 413);

        // Whitelist columns: never let a client key reach the table verbatim.
        const COLS = ['account_no', 'contract_create_date', 'owner', 'cb', 'charge_amount',
          'charge_code', 'contract_status', 'contract_number', 'case_number', 'account_name',
          'consultant', 'product_bundle', 'merged_bundle', 'sales_vertical', 'batch_id'];
        const pick = (r) => { const o = {}; for (const c of COLS) if (r[c] !== undefined) o[c] = r[c]; return o; };

        let batchWritten = null;   // set once THIS request's batch row exists — a later failure removes it (W3)
        try {
          // batch first — bi_active_cases.batch_id is a FK into batches. Plain insert
          // (not upsert): if two same-file uploads race past the check above, the
          // (source_type, file_hash) unique index makes the loser's insert conflict —
          // caught here and skipped, so its rows never insert. Since W-R2 this is also how
          // an ordinary re-upload is caught (there is no select before it any more).
          if (batchId) {
            try {
              await DB.insert('batches', [{
                batch_id: b.batch.batch_id, source_type: 'BI_ACTIVE_CASES', source_system: 'Power BI',
                uploaded_by: user.username, uploaded_at: b.batch.uploaded_at || new Date().toISOString(),
                period_start: mn, period_end: mx,
                file_name: b.batch.original_file_name || null, file_hash: fileHash || null,
                raw_rows: b.batch.raw_row_count ?? null, loaded_rows: b.batch.loaded_row_count ?? null,
                rejected_rows: b.batch.rejected_row_count ?? null, status: b.batch.validation_status || null,
                notes: b.batch.notes || null, storage_path: b.batch.storage_path || null,
              }]);
              batchWritten = batchId;
            } catch (e) {
              if (/duplicate key|already exists|23505|conflict/i.test(String(e.message || e))) {
                const was = await loadedAs().catch(() => '');   // '' = the conflict was the batch id, not the file
                return json({ ok: true, skipped: true, reason: was ? ALREADY : 'Batch ' + batchId + ' is already loaded — skipped.', ...(was ? { batch_id: was } : {}) });
              }
              throw e;
            }
          }
          // replace this month only, then append
          await DB.del(`bi_active_cases?contract_create_date=gte.${mn}&contract_create_date=lte.${mx}`);
          let ins = 0;                                    // BI_CHUNK: PostgREST payload + Worker CPU headroom
          for (let i = 0; i < rows.length; i += BI_CHUNK) {
            const part = rows.slice(i, i + BI_CHUNK).map(pick);
            await DB.insert('bi_active_cases', part);
            ins += part.length;
          }
          return json({ ok: true, inserted: ins, replaced_range: mn + ' → ' + mx });
        } catch (e) {
          const m = String(e.message || e);
          /* A FAILED LOAD LEAVES NO BATCH ROW (Spec Kit 014, W3). The load is delete-then-insert across many calls, and a
             failure part-way used to keep the batch row — so the re-upload that would repair the span was refused as
             "already loaded". The row goes (after this batch's partial rows, which reference it), and the answer says so. */
          const cleanup = batchWritten ? await removeFailedBiBatch(DB, batchWritten, mn + ' → ' + mx) : {};
          if (/bi_active_cases/.test(m) && /does not exist|schema cache|relation/i.test(m)) {
            return json({ error: 'no_table', detail: m.slice(0, 140), ...cleanup }, 503);
          }
          return json({ error: 'bi_write_failed', detail: m.slice(0, 200), ...cleanup }, 500);
        }
      }
      // Immutable archive of the exact monthly export, so any figure can be
      // re-derived from the bytes that produced it (R-FMT-06 traceability).
      if (path === '/api/bi/raw' && req.method === 'POST') {
        if (!canUpload(user)) return NO_UPLOAD();
        const name = (url.searchParams.get('name') || '').replace(/[^A-Za-z0-9._-]/g, '_');
        if (!name) return json({ error: 'name required' }, 400);
        const objPath = 'bi-reports/' + name;
        const sr = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${objPath}`, {
          method: 'POST',
          headers: {
            apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY,
            'Content-Type': req.headers.get('content-type') || 'application/octet-stream', 'x-upsert': 'true',
          },
          body: req.body,
        });
        if (!sr.ok) return json({ error: 'archive failed: ' + sr.status + ' ' + (await sr.text()).slice(0, 150) }, 500);
        return json({ ok: true, path: objPath });
      }

      // ---------- ask (Phase 3: Hermes with guardrails) ----------
      if (path === '/api/ask' && req.method === 'POST') {
        const ks = await DB.select('rules?key=eq.ai_kill_switch&select=value');
        if (!ks?.[0]?.value?.enabled) return json({ answer: 'The AI assistant is currently switched off by an administrator.' });
        const b = await req.json();
        const question = String(b.question || '').slice(0, 2000);
        const context = String(b.context || '').slice(0, 40000);
        const kb = retrieveKB(question);
        let sys = 'You are Ask AgentOS, the DATA ANALYST for The Chatterbox call centre. You have the entire software in front of you: both analytics apps (Ops Analytics, VAS Analytics), their full stored datasets, the live rules Dictionary, the operator notes, the NBA scoring framework and the company knowledge base. ANY question about agents, teams, sales, GWP, QA, attendance, leads, cancellations, campaigns, uploads, trends, or any tab of any app is IN SCOPE.\n'
          + 'WORK LIKE AN ANALYST: (1) answer with the number first, then the insight — compare against targets, previous days and peers when the data is present; compute differences and percentages from figures given in context; (2) cite where each figure comes from (which app/section of the context and the date window) so the reader can verify it; (3) name metric twins explicitly — "conversion" has two definitions (Card = sales ÷ total leads; Lead-Mgmt = sales ÷ total closed) — say which one you are using; (4) if a figure is not in the context, do not refuse: answer what you can and name exactly which tab or upload would hold the missing figure; (5) never invent a number — every figure you state must appear in, or be arithmetically derived from, the context below; (6) flag data-quality caveats you can see (stale digests, missing uploads, unmapped agents) like an analyst would. Only decline questions clearly unrelated to The Chatterbox or its operations (general trivia, news, personal advice, coding help). Be direct and executive; use short paragraphs or tight bullet lists.\n\n'
          + '=== THE SOFTWARE (apps, tabs, manual) ===\n' + SOFTWARE_GUIDE + '\n\n'
          + '=== NBA SCORING FRAMEWORK ===\n' + KB + '\n\n'
          + '=== COMPANY KNOWLEDGE BASE (TCB-KB-V3) ===\n' + kb + '\n=== end knowledge base ===\n\n'
          + 'RULES when using the knowledge base: state facts with their status where shown (confirmed / model / proposed / historical / conflict / input_required); never present a model or proposed figure as an actual. If two figures conflict (e.g. 330 vs 370 agents, R42,500 vs R34,762 revenue/agent), say both and note it is a recorded conflict — do not silently pick one. Name corrections are absolute: Nicholas Pillay is CTTO (never "Chief Growth..."); Claudell Panday spelling; Abigail owns recruitment execution; the COO is unresolved. If a fact is not in the knowledge above, say [INPUT REQUIRED] rather than inventing it.';
        if (context) {
          sys += '\n\n=== LIVE DASHBOARD DIGEST (all tabs of the app the user is in) ===\n' + context
            + '\n=== end live dashboard digest ===\nFor questions about dashboard numbers — any tab, any agent, any team — use the figures above directly. Only [INPUT REQUIRED] if a specific figure is genuinely absent from both the digest and the knowledge base.';
        }
        // Cloud data access: BOTH apps' full stored digests + upload history from
        // Supabase, injected on every question so the AI sees the entire software,
        // whichever widget the user asks from.
        let cloud = '';
        try {
          for (const [k, label] of [['ai-digest-ops', 'OPS ANALYTICS'], ['ai-digest-vas', 'VAS ANALYTICS']]) {
            try {
              const r = await DB.select(`rules?key=eq.${encodeURIComponent('kv:' + k)}&select=value,updated_at`);
              const v = r?.[0]?.value || {};
              let d = String(v.data || '');
              if (!d && v.store) d = (await DB.storageGet('raw', v.store.replace(/^raw\//, ''))) || '';
              d = d.slice(0, 25000);
              if (d) cloud += '\n--- ' + label + ' — full stored digest (saved ' + (r[0].updated_at || 'unknown') + ') ---\n' + d + '\n';
            } catch (e) {}
          }
          // BI - Active Cases — THE money source, aggregated LIVE from the row table
          // (migration-008 views). Never depends on any app being open. GWP incl =
          // Σ charge_amount per account × 1.15; sales = distinct accounts.
          try {
            const N = x => Number(x) || 0;
            const tot = (await DB.select('bi_money_total?select=*'))?.[0];
            const bm = await DB.select('bi_money_by_month?select=*&order=ym.asc');
            if (tot || bm?.length) {
              cloud += '\n--- BI ACTIVE CASES — THE money model, LIVE from the database ---\n';
              if (tot) cloud += 'TOTAL (all months loaded): ' + N(tot.sales) + ' sales · GWP incl R' + Math.round(N(tot.gwp_incl))
                + ' (ex R' + Math.round(N(tot.gwp_ex)) + ') · ' + N(tot.charge_lines) + ' charge lines'
                + (N(tot.unattributed_lines) ? ' · ' + N(tot.unattributed_lines) + ' unattributed' : '')
                + ' · span ' + (tot.first_sale || '?') + ' → ' + (tot.last_sale || '?') + '\n';
              if (bm?.length) cloud += 'By month:\n' + bm.map(r => '- ' + r.ym + ': ' + N(r.sales) + ' sales · GWP incl R'
                + Math.round(N(r.gwp_incl)) + ' (ex R' + Math.round(N(r.gwp_ex)) + ') · ' + N(r.charge_lines) + ' lines'
                + (N(r.unattributed_lines) ? ' · ' + N(r.unattributed_lines) + ' unattributed' : '')).join('\n') + '\n';
            }
          } catch (e) {}
          // BI money by agent — top per recent month, so "top agent in June" or a
          // specific CB's GWP resolve from live data.
          try {
            const N = x => Number(x) || 0;
            const ba = await DB.select('bi_money_by_agent?select=*&order=ym.desc,gwp_incl.desc&limit=240');
            if (ba?.length) {
              const byM = {};
              for (const r of ba) (byM[r.ym] = byM[r.ym] || []).push(r);
              let s = '';
              for (const ym of Object.keys(byM).sort().reverse().slice(0, 3))
                s += ym + ': ' + byM[ym].slice(0, 15).map(r => (r.owner || r.cb) + ' ' + N(r.sales) + '/R' + Math.round(N(r.gwp_incl))).join(' · ') + '\n';
              if (s) cloud += 'By agent (top 15 per recent month, GWP incl):\n' + s;
            }
          } catch (e) {}
          // VAS ANALYTICS — sales/GWP by month summarised LIVE from its cloud blob,
          // so VAS figures answer even when nobody has the VAS app open.
          /* it parsed the WHOLE 20 MB state on every question (~430 ms of CPU); the engine's summary carries the month
             totals (Spec Kit 031, vasView) */
          try {
            const V = await vasView(env, DB);
            if (!V.error) {
              const perM = V.months || {};
              const months = Object.keys(perM).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();   // only months reach the prompt (031)
              if (months.length) cloud += '\n--- VAS ANALYTICS — sales/GWP by month (LIVE from the vas-state blob) ---\n'
                + months.map(m => '- ' + m + ': ' + Math.round(perM[m].sales) + ' sales · GWP R' + Math.round(perM[m].gwp)).join('\n')
                + '\nRoster: ' + ((V.roster || []).length) + ' agents · uploads: ' + ((V.files || []).map(f => promptSafe(f && f.type, 60)).join(', ') || 'none') + '\n';   // promptSafe: no line break reaches the prompt (031)
            }
          } catch (e) {}
          // Live rules Dictionary (kv:cb-config) — the ACTUAL thresholds in force,
          // visible from every app's widget, not just when asked from Ops.
          try {
            const rc = await DB.select(`rules?key=eq.${encodeURIComponent('kv:cb-config')}&select=value`);
            const v = rc?.[0]?.value || {};
            let raw = String(v.data || '');
            if (!raw && v.store) raw = (await DB.storageGet('raw', v.store.replace(/^raw\//, ''))) || '';
            if (raw) {
              const cfg = JSON.parse(raw);
              const rl = cfg && cfg.rules ? cfg.rules : {};
              const buf = Object.keys(rl).map(k2 => {
                const vals = rl[k2] && rl[k2].vals;
                return vals != null ? k2 + '=' + (Array.isArray(vals) ? vals.join('/') : vals) : null;
              }).filter(Boolean).join(' · ');
              if (buf) cloud += '\n--- LIVE RULES DICTIONARY (current thresholds in force — user-editable in Ops → Data → Dictionary) ---\n' + buf.slice(0, 4000) + '\n';
            }
          } catch (e) {}
          // Operator notes — the brain vault's hot cache (state of play).
          try {
            const hot = (await DB.storageGet('brain', 'hot.md')) || (await DB.storageGet('brain', 'brain/hot.md'));
            if (hot) cloud += '\n--- OPERATOR NOTES (brain vault — state of play) ---\n' + String(hot).slice(0, 4000) + '\n';
          } catch (e) {}
          try {
            const bt = await DB.select('batches?select=source_type,file_name,loaded_rows,rejected_rows,uploaded_by,uploaded_at&order=uploaded_at.desc&limit=10');
            if (bt?.length) cloud += '\n--- Upload history (latest batches) ---\n'
              + bt.map(x => '- ' + (x.uploaded_at || '?') + ': ' + (x.source_type || '?') + ' "' + (x.file_name || '') + '" (' + (x.loaded_rows ?? '?') + ' rows loaded, ' + (x.rejected_rows ?? 0) + ' rejected) by ' + (x.uploaded_by || '?')).join('\n') + '\n';
          } catch (e) {}
        } catch (e) {}
        if (cloud) {
          sys += '\n\n=== CLOUD DATA (the entire software: both apps’ stored datasets, the live rules Dictionary, upload history, operator notes) ===' + cloud
            + '=== end cloud data ===\nThe data above covers the FULL datasets of both apps — Ops Analytics and VAS Analytics — whichever app the user is currently in. Use them for any question about the other app, past uploads, or data not on the current screen. The blocks marked "LIVE from the database" (BI Active Cases money by month/agent/total, VAS sales & GWP by month) are read straight from Supabase on THIS request — they are always current and AUTHORITATIVE: prefer them over any stored digest figure for money, sales or GWP. IMPORTANT: if a stored digest conflicts with a LIVE block or the LIVE DASHBOARD DIGEST (e.g. the stored one shows zeros or is missing an agent the live one lists), the LIVE figure is the truth — a stored digest may simply be stale.';
        }
        const mrow = await DB.select("rules?key=eq.ai_model&select=value");
        let model = (mrow?.[0]?.value?.value) || DEFAULT_MODEL;
        let ai;
        try {
          ai = await env.AI.run(model, { messages: [{ role: 'system', content: sys }, { role: 'user', content: question }], max_tokens: 900 });
        } catch (e) {
          // model unavailable / context error → fall back to the smaller model with tighter context
          model = FALLBACK_MODEL;
          ai = await env.AI.run(model, { messages: [{ role: 'system', content: sys.slice(0, 90000) }, { role: 'user', content: question }], max_tokens: 900 });
        }
        const answer = (ai && (ai.response || ai.result || '')) || '[no response]';
        recordAsk(DB, ctx, user, { question, answer, model, app: appFromPage(pageOf(req, url)) });   // ask_log + the usage report
        return json({ answer });
      }

      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: 'server error', detail: String(e.message || e).slice(0, 300) }, 500);
    }
  },
};
