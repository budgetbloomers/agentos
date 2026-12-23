#!/usr/bin/env node
/* verify-vt-portal.mjs — VEHICLE TRACKING IN AGENT ANALYTICS, end to end (Spec Kit 071, Phase E, E0/E5–E9; US2–US4).
 *
 * WORKER HALF — the REAL Worker in-process (vt-worker-harness.mjs) over a fictional VAS digest and a fictional VT digest
 * (vt-digest-fixture.mjs, CB91xx / CB92xx, invented names):
 *   S1  which card: a CB on the published VT digest → scorecard:'vt' (its own row, no VAS checks / drill / commission);
 *       a VAS agent → the VAS answer; with NO VT digest a VT agent gets the "different scheme" notice (the notReported fix:
 *       before = vt-notreported-before.json, captured from the pre-Phase-E Worker)
 *   S2  scopes from the SESSION: an agent reads only their own row (a ?cb= is ignored); a team leader only their team (by
 *       the list's leader CB or name); a manager only with VT in scope (vtInScope); staff everything; a viewer, a wimpy-
 *       and a referrals-scoped session are refused
 *   S3  floor.unmatched.names (Salesforce spellings) travel to staff only
 *   S4  /api/portal/vt/agent?cb=: a leader opens their own agent, never another team's (403, nothing said); an agent never
 *   S5  /api/portal/tl/reports?kind=vt-mtd|vt-weekly|vt-daily, ?cycle= history, bad input → 400
 *   S6  cost: one subrequest per key per isolate-minute; the warm answer is sliced, never recomputed (CPU measured)
 * PAGE HALF — the BUILT Agent Analytics page (site/agent/index.html, rebuilt first) in Chromium, every /api/** call
 * answered by the same in-process Worker (the HighLevel help list is the one canned answer):
 *   B1  the VT agent card: score, band, "n of m drivers", every driver row (value of target, two-shade bar, points / max,
 *       pill), the two driver rows (vt-1.2), the unscored "For your information" block with no pill, the tip boxes, the composite line, the three buttons, "Your help requests"
 *   B2  honest states: not rated yet (no score), scheduler (message + team scheduling speed), driver not measured
 *       (renormalised, said in words), the missing day's upload, the month that began before the first upload (opening
 *       book), the empty month with "<Month> (final)" and back
 *   B3  the VT agent's nav = the VAS four tabs (spec 076): Today · Projected Commission · My Progress · Links; the score,
 *       help requests, week/day tables and coaching on My Progress; B3d coaching + Links, also on a "(final)" month
 *   S8  (spec 076) the VT agent overview carries links + the agent's OWN coaching; the history route does not
 *   B4  the VT team leader: Team Results rows paint VT figures (not "Not reported"), the VT card opens, the three VT
 *       report tabs equal the digest, export = the screen (file name TL VT <report> - <team> - <period>.xlsx)
 *   B5  the campaign manager: the Vehicle Tracking tab (floor, sub-campaigns, lead sources, agents), no unmatched names
 *   B6  a VAS agent's page is the same with and without a VT digest
 *   B7  no page errors; screenshots (fictional data) in diagnostics/scratch/vt/
 *
 *   node nicks_code/diagnostics/verify-vt-portal.mjs [--no-build] [--worker-only]
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { workerHarness, userRow } from './vt-worker-harness.mjs';
import { vtDigest, vasDigest, ENG, ROSTER, CYCLE } from './vt-digest-fixture.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SHOTS = path.join(HERE, 'scratch', 'vt'); fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const out0 = console.log, err0 = console.error, warn0 = console.warn;
const say = (...a) => out0(...a);
const ok = (c, m, d) => { if (c) { pass++; say('  ok   ' + m); } else { fail++; say('  FAIL ' + m + (d !== undefined ? ' — ' + String(d).slice(0, 300) : '')); } };
const head = (t) => say('\n' + t);
console.log = (...a) => { if (a.length === 1 && a[0] && typeof a[0] === 'object') return; out0(...a); };
console.error = () => {}; console.warn = () => {};
const NOW = Date.parse('2026-11-10T08:00:00Z'); const realNow = Date.now.bind(Date);
Date.now = () => NOW;

const W = await workerHarness();
const VT = vtDigest(), VTOCT = (() => { const d = vtDigest('cycle-2026-10'); return d; })();
const U = {
  vtAgent: userRow({ username: 'cb9101', role: 'agent', cb: 'CB9101', full_name: 'Alpha Test' }),
  vtSched: userRow({ username: 'cb9104', role: 'agent', cb: 'CB9104', full_name: 'Echo Foxtrot' }),
  vtNone: userRow({ username: 'cb9106', role: 'agent', cb: 'CB9106', full_name: 'India Juliet' }),
  vtNew: userRow({ username: 'cb9107', role: 'agent', cb: 'CB9107', full_name: 'Lima Two' }),
  vasAgent: userRow({ username: 'cb9201', role: 'agent', cb: 'CB9201', full_name: 'Kilo Lima' }),
  tlOne: userRow({ username: 'leaderone', role: 'team_leader', cb: 'CB9190', team: 'Leader One', full_name: 'Leader One' }),
  tlTwoByName: userRow({ username: 'leadertwo', role: 'team_leader', cb: null, team: 'Leader Two', full_name: 'Leader Two' }),
  tlVas: userRow({ username: 'leadervas', role: 'team_leader', cb: 'CB9290', team: 'Leader Vas', full_name: 'Leader Vas' }),
  cm: userRow({ username: 'dalwin', role: 'campaign_manager', full_name: 'Fictional Manager' }),
  cmOut: userRow({ username: 'ryan', role: 'campaign_manager', full_name: 'Other Manager' }),
  admin: userRow({ username: 'boss', role: 'admin', apps: ['vas', 'agent'], tabs: { vas: '*' }, full_name: 'Boss' }),
  viewer: userRow({ username: 'view', role: 'viewer', apps: ['vas'], tabs: { vas: ['mtd'] }, full_name: 'Viewer' }),
  wimpy: userRow({ username: 'cb9101', role: 'agent', cb: 'CB9101', scope: 'wimpy' }),
  refs: userRow({ username: 'boss', role: 'admin', scope: 'referrals' }),
};
/* spec 076 fixtures: the Links list and a Coaching Hub copy, both fictional. CB9101 has one coded session, CB9102 one —
   CB9101's own answer must carry its own and never CB9102's. A plain object is served as {data: JSON} (the Hub snapshot's
   shape); the links row is read as value.items, so it goes in raw. */
const LINKS = { items: [{ title: 'Fixture link', sub: 'A fictional system', url: 'https://example.test/', shot: '' }] };
const coachSes = (id, date, cb, name) => ({ id, type: 'Formal Coaching', typeLabel: 'Formal Coaching', date, cb, agentName: name, hubTeamLeader: 'Leader One', hubTeamLeaderId: 'hub-one',
  clusters: [{ clusterKey: 'gap.customer_verification', family: 'gap' }], supportProvided: 'Fixture support note' });
const COACH = { fetchedAt: '2026-11-10T06:00:00.000Z', hub: 'x', leaders: [], errors: [], by: 'test',
  sessions: [coachSes('c1', '2026-11-05', 'CB9101', 'Alpha Test'), coachSes('c2', '2026-11-06', 'CB9102', 'Other Fixture')] };
const ASSIGN_VT = { dalwin: { name: 'Fictional Manager', campaigns: ['courtesy', 'cuddle', 'nesting'] }, ryan: { name: 'Other Manager', campaigns: ['courtesy'] }, preshen: { name: 'Third', campaigns: ['vt'] } };
function publish(o = {}) {
  W.rules = { 'kv:agent-digest': vasDigest() };
  if (o.vt !== false) { W.rules['kv:vt-digest'] = o.live || VT; W.rules['kv:vt-digest-cycle-2026-11'] = VT; W.rules['kv:vt-digest-cycle-2026-10'] = VTOCT; }
  if (o.assign) W.rules['cm:assignments'] = o.assign;
  W.rules['kv:agent-links'] = { __raw: LINKS };
  if (o.coaching !== false) W.rules['kv:coaching'] = COACH;
  globalThis.__coachCache = null;
  W.tables = { active_campaigns: [{ key: 'courtesy', label: 'Courtesy' }, { key: 'VT', label: 'VT' }] };
  globalThis.__digestCaches = {}; globalThis.__vtDigestCaches = {}; globalThis.__vtPointerCache = null; globalThis.__vtCycles = null; globalThis.__cmCtx = null;
}
const get = async (u, p) => { globalThis.__cmCtx = null; return W.call(u, 'GET', p); };
const codesIn = (t) => [...new Set((String(t).match(/CB9\d{3}/g) || []))].sort();

head('S1 · which card');
publish();
let r = await get(U.vtAgent, '/api/portal/overview');
ok(r.status === 200 && r.j.scorecard === 'vt' && r.j.me && r.j.me.code === 'CB9101', 'a VT agent (CB on the published VT digest) → scorecard:\'vt\', their own row', r.t.slice(0, 160));
ok(r.j.me && !r.j.me.checks && !r.j.me.drill && !('comm' in r.j) && !('nba' in r.j) && !('top' in r.j), 'no VAS checks, drill-down, commission, NBA or top performers on a VT answer');
/* the VT commission model travels under its OWN key (2026-12-01). It is keyed on fitments, where the VAS model `comm`
   is keyed on premium, so sharing a name would let VAS code read a VT bracket's missing .gwp as undefined. */
/* spec 075 T008 — TOP PERFORMERS, built like the VAS list (portal.mjs topPerformers): the agent's own commission
   sheet only, fitments > 0, ranked by fitments then sales, at most ten, named, no team list. */
{
  const T = r.j.vtTop, plan = r.j.me && r.j.me.commPlan, byName = {};
  (VT.agents || []).forEach((a) => { byName[a.name || a.code] = a; });
  const fit = (a) => ((a && a.mtd) || {}).fitDone || 0, sal = (a) => ((a && a.mtd) || {}).current || 0;
  const pool = (VT.agents || []).filter((a) => a.commPlan === plan && fit(a) > 0)
    .sort((x, y) => fit(y) - fit(x) || sal(y) - sal(x));
  ok(!!T && T.plan === plan && Array.isArray(T.floor), 'the VT answer carries top performers for the agent\'s own sheet', JSON.stringify(T && { plan: T.plan, n: T.n }));
  if (T && T.floor) {
    ok(T.floor.length <= 10 && T.floor.every((x, i) => x.pos === i + 1), 'at most ten, numbered 1…n', T.floor.length);
    ok(T.floor.every((x) => byName[x.name] && byName[x.name].commPlan === plan && x.fitments > 0), 'every row is on the same sheet with fitments done (like for like)',
      T.floor.map((x) => x.name + ':' + (byName[x.name] || {}).commPlan).join(', '));
    ok(JSON.stringify(T.floor.map((x) => x.fitments)) === JSON.stringify(pool.slice(0, 10).map(fit)), 'ranked by fitments done, then sales', T.floor.map((x) => x.fitments).join(','));
    const mine = pool.findIndex((a) => a.code === 'CB9101');
    ok(T.n === pool.length && T.myPos === (mine >= 0 ? mine + 1 : null), 'n and the agent\'s own position', JSON.stringify([T.n, T.myPos, pool.length, mine]));
    ok(!('team' in T) && !/leader/i.test(JSON.stringify(T)) && /fitments/i.test(T.basis || ''), 'no team list, no leader name, basis named', T.basis);
  }
}
ok(r.j.vtComm && r.j.vtComm.brackets && r.j.me && r.j.me.commPlan && r.j.vtComm.brackets[r.j.me.commPlan],
  'the VT answer carries its own commission model (vtComm) and the agent\'s plan, never under the VAS key', JSON.stringify([!!r.j.vtComm, r.j.me && r.j.me.commPlan]));
/* spec 080: where the agent stands travels — their own position on their own row, the per-sheet means in the frame
   (the frame is an allow-list, so a field left out of it never reaches the page) */
ok(r.j.me && r.j.me.position && r.j.me.position.team && r.j.me.position.floor && r.j.me.position.basis === 'fitDone',
  'the agent\'s own row carries their team and floor position by fitments (spec 080)', JSON.stringify(r.j.me && r.j.me.position));
ok(r.j.sheetAvg && r.j.me && r.j.sheetAvg[r.j.me.commPlan] && typeof r.j.sheetAvg[r.j.me.commPlan].fitDone === 'number'
  && Object.values(r.j.sheetAvg).every((g) => Object.keys(g).sort().join() === 'fitDone,n'),
  'the frame carries each sheet\'s mean fitments and head count — numbers only, nobody named (spec 080)', JSON.stringify(r.j.sheetAvg));
ok(JSON.stringify(codesIn(r.t)) === '["CB9101","CB9190"]', 'the answer names nobody else (only their own CB and their leader\'s)', JSON.stringify(codesIn(r.t)));
ok(!r.j.floor && !r.j.tlAgg && !r.j.agents && !/nobody on the list/i.test(r.t), 'no floor, team blocks, other rows or unmatched names');
ok(r.j.drivers.length === 6 && r.j.dayCols && r.j.minima && Array.isArray(r.j.cycles), 'the dictionary travels: drivers, dayCols, minima, the published months');
r = await get(U.vtSched, '/api/portal/overview');
ok(r.j.scorecard === 'vt' && r.j.me.sub === 'scheduling' && r.j.me.rating.why !== 'scheduling', 'a scheduler: the VT answer on the standard card, never "why scheduling" (spec 080)', JSON.stringify(r.j.me && r.j.me.rating && [r.j.me.rating.rated, r.j.me.rating.why]));
r = await get(U.vasAgent, '/api/portal/overview');
ok(r.status === 200 && !r.j.scorecard && r.j.me && r.j.me.code === 'CB9201' && r.j.me.checks, 'a VAS agent → the VAS answer (checks and all)');
const before = JSON.parse(fs.readFileSync(path.join(HERE, 'vt-notreported-before.json'), 'utf8'));
publish({ vt: false });
r = await get(U.vtAgent, '/api/portal/overview');
ok(before.status === 200 && before.notReported === null && before.me && before.me.covered === false && before.me.why === 'campaign', 'BEFORE (pre-Phase-E Worker): a VT agent got notReported:null and an empty VAS row → an empty VAS card', JSON.stringify(before.notReported));
ok(r.status === 200 && !r.j.scorecard && r.j.notReported && r.j.notReported.why === 'campaign' && r.j.notReported.campaign === 'VT', 'NOW, with no VT digest: the "different scheme" notice (notReported.why campaign)', JSON.stringify(r.j.notReported));
r = await get(userRow({ username: 'cb9203', role: 'agent', cb: 'CB9203' }), '/api/portal/overview');
ok(r.j.notReported === null, 'a VAS agent with no data (why:\'nodata\') is unchanged: notReported stays null', JSON.stringify(r.j.notReported));

head('S2 · scopes come from the session');
publish({ assign: ASSIGN_VT });
r = await get(U.vtAgent, '/api/portal/vt/overview?cb=CB9102');
ok(r.status === 200 && r.j.scope === 'agent' && r.j.me.code === 'CB9101' && JSON.stringify(codesIn(r.t)) === '["CB9101","CB9190"]', 'an agent: their own row, whatever ?cb= says');
r = await get(U.tlOne, '/api/portal/vt/overview');
ok(r.status === 200 && r.j.scope === 'team' && JSON.stringify(r.j.agents.map((a) => a.code).sort()) === '["CB9101","CB9105","CB9106","CB9107"]', 'a team leader (list leader CB9190): exactly their four agents', r.j.agents && r.j.agents.map((a) => a.code).join(','));
ok(r.j.tlAgg.length === 1 && r.j.tlAgg[0].tlCode === 'CB9190' && r.j.subAgg === null && r.j.leadAgg === null && r.j.floor === null, 'their own team block only — no floor, sub-campaign or lead-source blocks');
ok(!codesIn(r.t).some((c) => ['CB9102', 'CB9103', 'CB9104', 'CB9191', 'CB9192'].includes(c)), 'no other team\'s CB anywhere in the answer', codesIn(r.t).join(','));
r = await get(U.tlTwoByName, '/api/portal/vt/overview');
ok(r.status === 200 && JSON.stringify(r.j.agents.map((a) => a.code).sort()) === '["CB9102","CB9104"]', 'a team leader matched by the list\'s leader NAME (no CB on the account): their team only');
r = await get(U.tlVas, '/api/portal/vt/overview');
ok(r.status === 200 && r.j.none === true && !r.j.agents, 'a VAS team leader: none (nothing VT, nothing named)');
r = await get(U.cm, '/api/portal/vt/overview');
ok(r.status === 200 && r.j.none === true, 'a manager not assigned VT while another manager is: none (vtInScope)');
r = await get(userRow({ username: 'preshen', role: 'campaign_manager' }), '/api/portal/vt/overview');
ok(r.status === 200 && r.j.scope === 'campaign' && r.j.agents.length === VT.agents.length && r.j.floor && r.j.subAgg && r.j.leadAgg, 'the manager assigned VT: the whole VT floor');
publish();   // the default assignments: nobody holds VT, the list carries it → every manager (the new-campaign rule)
r = await get(U.cm, '/api/portal/vt/overview');
ok(r.status === 200 && r.j.scope === 'campaign', 'nobody assigned VT and the list carries it → every campaign manager has it (effectiveCamps\' rule, without the drop)');
r = await get(U.viewer, '/api/portal/vt/overview');
ok(r.status === 403, 'a viewer (staff role, not a portal or admin/exec role) → 403', r.status);
r = await get(U.wimpy, '/api/portal/vt/overview'); ok(r.status === 403, 'a wimpy-scoped session → 403', r.status);
r = await get(U.wimpy, '/api/portal/overview'); ok(r.status === 403, '…and on the overview too', r.status);
r = await get(U.refs, '/api/portal/vt/overview'); ok(r.status === 403, 'a referrals-scoped session → 403', r.status);
r = await get(U.admin, '/api/portal/vt/overview');
ok(r.status === 200 && r.j.scope === 'all' && r.j.staff === true && r.j.agents.length === VT.agents.length, 'admin: everything');

head('S3 · unmatched sellers\' names are staff material');
ok(r.j.floor.unmatched.names && r.j.floor.unmatched.names.length === 1, 'admin sees the Salesforce spelling');
r = await get(U.cm, '/api/portal/vt/overview');
ok(r.j.floor.unmatched.sellers === 1 && !('names' in r.j.floor.unmatched) && !/nobody on the list/i.test(r.t), 'a campaign manager gets the count, never the names');

head('S4 · one VT agent, opened by a leader');
r = await get(U.tlOne, '/api/portal/vt/agent?cb=CB9105');
ok(r.status === 200 && r.j.scope === 'agent-detail' && r.j.me.code === 'CB9105' && r.j.scorecard === 'vt', 'Leader One opens their own agent CB9105');
r = await get(U.tlOne, '/api/portal/vt/agent?cb=CB9102');
ok(r.status === 403 && !/Bravo/.test(r.t), 'Leader One asking for another team\'s CB9102 → 403, nothing about the agent', r.t);
r = await get(U.tlOne, '/api/portal/vt/agent?cb=CB9999'); ok(r.status === 403, 'a CB on no list → the same 403 (existence not revealed)');
r = await get(U.vtAgent, '/api/portal/vt/agent?cb=CB9101'); ok(r.status === 403, 'an agent never drills (even into themselves)');
r = await get(U.cm, '/api/portal/vt/agent?cb=CB9103'); ok(r.status === 200 && r.j.me.code === 'CB9103', 'a manager with VT in scope opens any VT agent');
r = await get(U.tlOne, '/api/portal/vt/agent'); ok(r.status === 400, 'no cb → 400');

head('S5 · the reports route and the history months');
for (const k of ['vt-mtd', 'vt-weekly', 'vt-daily']) {
  r = await get(U.tlOne, '/api/portal/tl/reports?kind=' + k);
  ok(r.status === 200 && r.j.kind === k && r.j.scope === 'team' && r.j.agents.length === 4, 'tl/reports?kind=' + k + ': the leader\'s team slice');
}
r = await get(U.vtAgent, '/api/portal/tl/reports?kind=vt-mtd'); ok(r.status === 403, 'an agent → 403 on the VT reports');
r = await get(U.tlOne, '/api/portal/tl/reports?kind=vt-nope'); ok(r.status === 400, 'an unknown VT kind → 400');
r = await get(U.tlVas, '/api/portal/tl/reports?kind=variance'); ok(r.status === 404 || r.status === 200, 'the VAS kinds still go to the VAS handler (variance: ' + r.status + ')');
r = await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-2026-10');
ok(r.status === 200 && r.j.period.key === 'cycle-2026-10' && r.j.me.code === 'CB9101', 'a past business month: its history key is served (cycle-2026-10)');
r = await get(U.vtAgent, '/api/portal/vt/overview?cycle=2026-10'); ok(r.status === 400, 'a malformed cycle → 400');
r = await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-2026-08');
ok(r.status === 200 && r.j.none === true && r.j.published === false, 'an unpublished month: none, published:false — never another month\'s figures');

head('S6 · cost');
publish();
globalThis.__vtDigestCaches = {}; globalThis.__vtPointerCache = null;
r = await get(U.vtAgent, '/api/portal/vt/overview');
const coldSubs = r.subs;
/* CPU PER CALL, AVERAGED AND LOAD-PROOF. process.cpuUsage ticks at ~15.6 ms on Windows, so ONE call read 0 or ~16 ms
   against the 10 ms line — the check failed whenever a tick landed inside it (it "failed once under full-run load").
   Each batch is the average of 40 warm calls, and the figure is the BEST of 3 batches (GC and V8 helper threads count
   as process CPU, so one batch on a busy machine reads high). A warm overview that re-read or re-parsed the digest per
   request would still cost more than the line in every batch. */
const cpuPerCall = async (who, route, n = 40) => { let best = Infinity, last = null;
  for (let b = 0; b < 3; b++) { const c = process.cpuUsage(); for (let i = 0; i < n; i++) last = await get(who, route); const u = process.cpuUsage(c); best = Math.min(best, (u.user + u.system) / 1000 / n); }
  return { ms: best, r: last }; };
let cpuMs; ({ ms: cpuMs, r } = await cpuPerCall(U.vtAgent, '/api/portal/vt/overview'));
ok(r.subs <= coldSubs && r.subs <= 4, 'a warm VT overview: ' + r.subs + ' subrequests (cold ' + coldSubs + ') — the digest is read once a minute per isolate', r.subs);
ok(cpuMs < 10, 'a warm VT overview costs ' + cpuMs.toFixed(2) + ' ms of CPU a call here (best of 3 × 40 calls, harness included) — under the FREE plan\'s 10 ms', cpuMs);
const VTSRC = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'vt.mjs'), 'utf8');
ok(!/vt_book|VTEngine|model\(/.test(VTSRC.slice(VTSRC.indexOf('portal half (Phase E) below this line'))), 'the portal half never reads the case book or calls the engine (no recomputation)');
const PORTAL = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'portal.mjs')).href);
ok(PORTAL.PORTAL_ALLOWED.has('/api/portal/vt/overview') && PORTAL.PORTAL_ALLOWED.has('/api/portal/vt/agent') && !PORTAL.PORTAL_ALLOWED.has('/api/vt/book'), 'PORTAL_ALLOWED: the two VT portal reads, never an intake route');

/* ======================= S7 · the Phase E security review fixes (2026-11-23) ======================= */
head('S7 · security review: a bad VT digest, history lookups, both digests, VT-only leaders, the page\'s own escaping');
const RULES = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'rules.mjs')).href);
const VTP = '/storage/v1/object/raw/kv/vt-digest';
const stored = (d, extra = {}) => { const s = JSON.stringify(d); W.rules['kv:vt-digest'] = { __raw: { store: 'raw/kv/vt-digest', ...RULES.vtDigestFence('vt-digest', d, null, NOW).pointer, size: s.length, ...extra } }; W.storage = { [VTP]: s }; };
const fresh = () => { globalThis.__digestCaches = {}; globalThis.__vtDigestCaches = {}; globalThis.__vtPointerCache = null; globalThis.__vtCycles = null; };
// H2d — an over-cap or unparsable VT digest is "not published": a VT agent gets the honest notice, never an error
for (const [what, setup] of [['over the 2 MB cap', () => { publish(); stored(VT, { size: RULES.VT_DIGEST_MAX + 1 }); }],
  ['that does not parse', () => { publish(); W.rules['kv:vt-digest'] = { __raw: { store: 'raw/kv/vt-digest', period: CYCLE, kind: 'vt' } }; W.storage = { [VTP]: '{"scorecard":"vt","agents":[{' }; }]]) {
  setup(); fresh();
  r = await get(U.vtAgent, '/api/portal/overview');
  ok(r.status === 200 && !r.j.scorecard && r.j.notReported && r.j.notReported.why === 'campaign', 'H2d a VT digest ' + what + ': the VT agent gets the VAS answer\'s "different scheme" notice (200, no error)', r.status + ' ' + r.t.slice(0, 120));
  const s0 = W.log.length; r = await get(U.vtAgent, '/api/portal/overview');
  ok(!W.log.slice(s0).some((l) => l.includes(VTP)), 'H2d …and the bad copy is not re-read on the next request (cached as "not published" for the minute)');
  r = await get(U.tlOne, '/api/portal/vt/overview');
  ok(r.status === 200 && r.j.none === true && r.j.published === false, 'H2d …a team leader\'s VT view says "not published"', r.t.slice(0, 120));
}
// the measured cost of a VAS agent's overview beside a published VT digest (the pointer decides; the blob is never read)
publish(); stored(VT); fresh();
r = await get(U.vasAgent, '/api/portal/overview');
const vasCold = r.subs, vasColdBlob = W.log.slice(-r.subs).some((l) => l.includes(VTP));
ok(r.status === 200 && !r.j.scorecard && !vasColdBlob, 'H2 a VAS agent\'s overview reads the VT POINTER only, never the VT digest blob (cold: ' + vasCold + ' subrequests in all)');
/* averaged over 40 calls — process.cpuUsage ticks at ~15.6 ms on Windows, so one call reads 0 or 16 */
let vasWarmMs; ({ ms: vasWarmMs, r } = await cpuPerCall(U.vasAgent, '/api/portal/overview'));   // best of 3 × 40 calls (see S6)
const VTS = JSON.stringify(VT), t1 = process.hrtime.bigint(); for (let i = 0; i < 20; i++) JSON.parse(VTS); const vtParseMs = Number(process.hrtime.bigint() - t1) / 1e6 / 20;
say('       measured: VAS agent overview, warm, VT digest published — ' + r.subs + ' subrequests, ' + vasWarmMs.toFixed(2) + ' ms CPU a call (harness included); the VT parse it no longer pays when cold: ' + vtParseMs.toFixed(2) + ' ms (' + Math.round(VTS.length / 1024) + ' KB)');
ok(vasWarmMs < 10, 'H2 a warm VAS agent overview beside a VT digest: ' + vasWarmMs.toFixed(2) + ' ms CPU a call, under the 10 ms line', vasWarmMs);
r = await get(U.vtAgent, '/api/portal/overview');
ok(r.status === 200 && r.j.scorecard === 'vt' && r.j.me.code === 'CB9101', 'H2 a VT agent on the pointer\'s roster index still gets the VT card from the stored digest');
// LOW-1 — ?cycle= only looks up a published month; the cache is bounded
publish(); fresh();
const l0 = W.log.length;
r = await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-2025-03');
ok(r.status === 200 && r.j.none === true && r.j.published === false && !W.log.slice(l0).some((l) => /vt-digest-cycle-2025-03/.test(decodeURIComponent(l))), 'LOW-1 an unpublished cycle answers "not published" without a database lookup of that key');
r = await get(U.tlOne, '/api/portal/vt/agent?cb=CB9105&cycle=cycle-2025-03'); ok(r.status === 404, 'LOW-1 …the drill-down too (404 not published)', r.status);
for (let y = 2000; y < 2040; y++) await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-' + y + '-01');
ok(Object.keys(globalThis.__vtDigestCaches || {}).length <= 1, 'LOW-1 forty unknown cycles add nothing to the per-isolate cache (' + Object.keys(globalThis.__vtDigestCaches || {}).length + ' key)');
{ const VTM = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'vt.mjs')).href); fresh();
  const DBS = { select: async () => [], storageGet: async () => null };
  for (let m = 1; m <= 12; m++) await VTM.loadVtDigest(DBS, 'cycle-2026-' + String(m).padStart(2, '0'));
  ok(Object.keys(globalThis.__vtDigestCaches).length <= 8, 'LOW-1 the digest cache itself is bounded: twelve months read → ' + Object.keys(globalThis.__vtDigestCaches).length + ' kept (≤ 8, oldest dropped)'); }
r = await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-2026-10'); ok(r.status === 200 && r.j.period.key === 'cycle-2026-10', 'LOW-1 a published history month still serves');
// LOW-4 — a CB on BOTH digests; ?month= for a VT agent
publish();
const BOTH = JSON.parse(JSON.stringify(VT)); BOTH.agents.push({ ...JSON.parse(JSON.stringify(VT.agents[0])), code: 'CB9201', name: 'Kilo Lima', tl: 'Leader One', tlCode: 'CB9190' });
W.rules['kv:vt-digest'] = BOTH; W.rules['kv:agent-digest-2026-11'] = vasDigest(); fresh();
r = await get(U.vasAgent, '/api/portal/overview');
ok(r.status === 200 && r.j.scorecard === 'vt' && r.j.me.code === 'CB9201', 'LOW-4 a CB on both digests: the live overview is the VT card (the Agent List has them on the VT sheet now)');
r = await get(U.vasAgent, '/api/portal/overview?month=2026-11');
ok(r.status === 200 && !r.j.scorecard && r.j.me && r.j.me.code === 'CB9201' && r.j.me.checks, 'LOW-4 …and ?month=2026-11 is their VAS history (the VAS row, checks and all)');
r = await get(U.tlVas, '/api/portal/agent?cb=CB9201');
ok(r.status === 200 && !r.j.scorecard && r.j.me && r.j.me.code === 'CB9201', 'LOW-4 …their VAS team leader still drills into the VAS row');
r = await get(U.admin, '/api/portal/overview?month=2026-11');
ok(r.status === 200 && Array.isArray(r.j.agents) && r.j.agents.some((a) => a.code === 'CB9201'), 'LOW-4 …staff still read the VAS month with them on it');
r = await get(U.vtAgent, '/api/portal/overview?month=2026-11');
ok(r.status === 200 && !r.j.scorecard && r.j.notReported && r.j.notReported.why === 'campaign', 'LOW-4 ?month= for a VT agent: that month\'s VAS answer — the "different scheme" notice (their VT history is ?cycle=)', r.t.slice(0, 140));
// the VT-only team leader (no VAS row at all)
publish(); fresh();
const tlThree = userRow({ username: 'leaderthree', role: 'team_leader', cb: 'CB9192', team: 'Leader Three', full_name: 'Leader Three' });
r = await get(tlThree, '/api/portal/overview');
ok(r.status === 200 && Array.isArray(r.j.agents) && r.j.agents.some((a) => a.code === 'CB9103' && a.covered === false), 'VT-only team leader (Leader Three, no VAS row): their team page, the VT agent listed (was 409 "No agents are currently assigned…")', r.status + ' ' + r.t.slice(0, 160));
ok(!codesIn(r.t).some((c) => ['CB9101', 'CB9102', 'CB9104', 'CB9105', 'CB9201', 'CB9202'].includes(c)), 'VT-only team leader: nobody else\'s CB in the answer', codesIn(r.t).join(','));
r = await get(tlThree, '/api/portal/vt/overview'); ok(r.status === 200 && r.j.scope === 'team' && r.j.agents.length === 1 && r.j.agents[0].code === 'CB9103', '…and their VT team view');
publish({ vt: false }); fresh();
r = await get(tlThree, '/api/portal/overview'); ok(r.status === 409, 'with no VT digest the VAS 409 stands for them (nothing to show)', r.status);
// vtInScope pinned (NOT a bug — effectiveCamps' new-campaign rule of 3 Sep, without the VT drop)
const CAMP = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'campaign.mjs')).href);
const ctxA = { assign: { dalwin: { campaigns: ['courtesy'] }, ryan: { campaigns: ['cuddle'] } }, campaigns: [{ key: 'courtesy' }, { key: 'VT', label: 'VT' }] };
ok(CAMP.vtInScope(ctxA, 'dalwin') && CAMP.vtInScope(ctxA, 'ryan'), 'vtInScope: nobody owns VT and the list carries it → every assigned manager has it (the 3 Sep new-campaign rule)');
ok(!CAMP.vtInScope({ ...ctxA, assign: { ...ctxA.assign, preshen: { campaigns: ['vt'] } } }, 'dalwin') && CAMP.vtInScope({ ...ctxA, assign: { ...ctxA.assign, preshen: { campaigns: ['vt'] } } }, 'preshen'), 'vtInScope: once a manager is assigned VT, only they have it');
ok(!CAMP.vtInScope(ctxA, 'stranger') && !CAMP.vtInScope({ ...ctxA, campaigns: [{ key: 'courtesy' }] }, 'dalwin'), 'vtInScope: no assignment row → nothing; the list carries no VT → nothing');
ok(!CAMP.effectiveCamps(ctxA, 'dalwin').includes('vt'), 'effectiveCamps still drops VT for every VAS card');
// LOW-2 — the page escapes a row class and whitelists the day columns (agent/vt-view.js in a VM)
{
  const vm = await import('node:vm');
  const escF = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ctx = { num: (v) => String(v), R: (v) => String(v), esc: escF, ICON: {}, TL_VIEWS: [], LIVE_SAFE_VIEWS: [], CM_VIEWS: [], console };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'agent', 'vt-view.js'), 'utf8'), ctx);
  const V = ctx.VTView;
  ok(V && typeof V._table === 'function' && typeof V._dayRow === 'function', 'LOW-2 vt-view.js exposes _table / _dayRow for this check');
  if (V && V._table) {
    const h = V._table([['A', 'x']], [{ x: 1, __cls: 'totrow" onmouseover="alert(1)' }, { x: 2, __cls: 'totrow' }], 'c');
    ok(!/onmouseover=/.test(h) && /class="totrow"/.test(h), 'LOW-2 a row class is whitelisted: an injected attribute never reaches the HTML, a real class does', h.slice(0, 200));
    const o = V._dayRow({ dayCols: ['d', 'sales', '__proto__', 'x"y', 'constructor'] }, ['2026-11-02', 3, { polluted: true }, 5, 9]);
    ok(o.d === '2026-11-02' && o.sales === 3 && !('x"y' in o) && o.polluted === undefined && ({}).polluted === undefined && Object.getPrototypeOf(o) === null,
      'LOW-2 day columns are whitelisted names on a prototype-free object (no __proto__, no odd keys)', JSON.stringify(Object.keys(o)));
  }
}

/* S8 · SPEC 076 — the VT agent's answer carries the Links list and the agent's OWN coaching, exactly as the VAS agent's
   answer does (portal.mjs overview(), agent branch); the history route is unchanged. */
head('S8 · a VT agent\'s overview carries links and coaching (spec 076)');
{
  publish();
  const v = await get(U.vtAgent, '/api/portal/overview'), a = await get(U.vasAgent, '/api/portal/overview');
  ok(v.status === 200 && v.j.scorecard === 'vt' && Array.isArray(v.j.links) && JSON.stringify(v.j.links) === JSON.stringify(a.j.links) && v.j.links.length === 1,
    'links: the same list a VAS agent gets', JSON.stringify([v.j.links, a.j.links && a.j.links.length]).slice(0, 200));
  const co = v.j.coaching || {}, rows = co.agents || [];
  ok(rows.length === 1 && rows[0].code === 'CB9101' && rows[0].count === 1 && (rows[0].sessions || []).length === 1 && rows[0].sessions[0].id === 'c1',
    'coaching: one row, the agent\'s own, with their own session', JSON.stringify(rows.map((r) => [r.code, r.count])));
  ok(!/c2|Other Fixture|CB9102/.test(JSON.stringify(co)), 'coaching: nothing of a colleague\'s session');
  publish({ coaching: false });
  const f = await get(U.vtAgent, '/api/portal/overview');
  ok(f.status === 200 && f.j.scorecard === 'vt' && f.j.coaching && f.j.coaching.error && f.j.me && f.j.vtComm, 'with no Hub copy: 200, coaching.error said, the card and the model still there',
    String(JSON.stringify(f.j.coaching)).slice(0, 160));
  publish();
  const h = await get(U.vtAgent, '/api/portal/vt/overview?cycle=cycle-2026-10');
  ok(h.status === 200 && h.j.scorecard === 'vt' && !('links' in h.j) && !('coaching' in h.j), 'the history route is unchanged (no links, no coaching)', Object.keys(h.j || {}).join(','));
}

if (process.argv.includes('--worker-only')) { say(`\n==== ${pass} passed, ${fail} failed ====`); process.exit(fail ? 1 : 0); }

/* ============================== PAGE HALF ============================== */
if (!process.argv.includes('--no-build')) {
  const b = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'prepare-site.js')], { cwd: ROOT, encoding: 'utf8' });
  ok(b.status === 0 && /Build consistency verified/.test(b.stdout), 'the site builds (tools/prepare-site.js)', (b.stderr || b.stdout).slice(-300));
}
const BUILT = fs.readFileSync(path.join(ROOT, 'site', 'agent', 'index.html'), 'utf8');
ok(/\/\* inlined vt-view\.js/.test(BUILT) && !/<script\b[^>]*\bdata-inline\b/i.test(BUILT), 'the built Agent Analytics carries vt-view.js inlined, no data-inline tag left');
Date.now = realNow;   // the browser has its own clock; the Worker's fence is not on this path
const { chromium } = await import(pathToFileURL(path.join(HERE, 'node_modules', 'playwright', 'index.mjs')).href);
const SERVE = { '/agent/': 'site/agent/index.html', '/agent/index.html': 'site/agent/index.html', '/xlsx.full.min.js': 'site/xlsx.full.min.js' };
const server = http.createServer((q, s) => { const rel = SERVE[q.url.split('?')[0]]; const p = rel && path.join(ROOT, rel);
  if (!p || !fs.existsSync(p)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(p).pipe(s); });
await new Promise((res) => server.listen(8291, '127.0.0.1', res));
const browser = await chromium.launch();
const TOKENS = {}; Object.entries(U).forEach(([k, v]) => { TOKENS['tok-' + k] = v; });
const HELP_MINE = { requests: [{ id: 'h1', category: 'Explain my result', created: '2026-11-09T09:00:00Z', stage: 'New', closed: false }] };
async function pageAs(who, viewport = { width: 1400, height: 1000 }) {
  const page = await browser.newPage({ viewport });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200)));
  await page.route('**/api/**', async (route) => {
    const q = route.request(), u = new URL(q.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/api/portal/help/mine') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(HELP_MINE) });
    const tok = String(q.headers()['authorization'] || '').replace(/^Bearer\s+/, '');
    const user = TOKENS[tok] || null; globalThis.__cmCtx = null;
    const res = await W.call(user, q.method(), u.pathname + u.search, q.postData() || undefined);
    await route.fulfill({ status: res.status, headers: cors, contentType: 'application/json', body: res.t });
  });
  await page.addInitScript((t) => { sessionStorage.setItem('cbx_agent_token', t); }, 'tok-' + who);
  /* test instrumentation only: count the page's fetches in flight, so settle() knows when its reads have landed */
  await page.addInitScript(() => { const f = window.fetch; window.__inflight = 0;
    window.fetch = function () { window.__inflight++; return f.apply(this, arguments).finally(() => { setTimeout(() => { window.__inflight--; }, 0); }); }; });
  await page.goto('http://127.0.0.1:8291/agent/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.D && document.querySelector('.main'), null, { timeout: 30000 }).catch(() => {});
  await settle(page);
  return { page, errs };
}
/* SETTLE, NOT SLEEP. The browser checks used fixed pauses (600 ms after load, 150–400 ms after a click or render), so a
   busy machine read the page before its fetch landed or its render ran. settle() waits for the page's own quiet state:
   no fetch in flight (counted by the init script above) and the document unchanged across three consecutive frames.
   Under load the frames slow down with everything else, so it waits longer exactly when it must. */
const settle = (page) => page.evaluate(() => new Promise((done, fail) => {
  const t0 = Date.now(); let last = null, quiet = 0;
  const tick = () => { const h = window.__inflight ? null : document.body.innerHTML;
    if (h !== null && h === last) quiet++; else quiet = 0;
    last = h; if (quiet >= 3) return done(true);
    if (Date.now() - t0 > 30000) return fail(new Error('the page never settled (30 s)'));
    requestAnimationFrame(() => setTimeout(tick, 0)); };
  tick(); }));
const txt = (page, sel = '#root') => page.evaluate((s) => (document.querySelector(s) || {}).innerText || '', sel).then((t) => t.replace(/\s+/g, ' '));
const nf = (v, d) => new Intl.NumberFormat('en-ZA', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const allErrs = [];

head('B1 · the VT agent card (CB9101)');
publish();
{ const { page, errs } = await pageAs('vtAgent');
  const me = VT.agents.find((a) => a.code === 'CB9101'), rt = me.rating;
  /* SPEC 076 — the score lives on My Progress, as on VAS (owner 2026-12-02: "VT agent analytics tabs must be the same as
     vas agent analytics tabs, because right now the score (my progress is with today)"). Today holds the Today block only. */
  const goTab = async (re) => { await page.evaluate((s) => { const n = [...document.querySelectorAll('.nav-item')].find((x) => new RegExp(s).test(x.textContent.trim())); if (n) n.click(); }, re); await settle(page); };
  await goTab('Today$');
  ok(await page.evaluate(() => !!document.querySelector('.vt-today') && !document.querySelector('[data-vt="card"]')), 'spec 076: Today has the Today block and NO rating card');
  ok(!/Your help requests/.test(await txt(page)), 'spec 076: no help requests on Today (they are on My Progress, as on VAS)');
  await goTab('My Progress');
  { const order = await page.evaluate(() => {
      const t = document.getElementById('root').innerText;
      return ['CB9101', 'Agent rating', 'Your help requests', 'Your session brief — week by week', 'Day by day', 'Your support and coaching'].map((s) => t.indexOf(s)); });
    ok(order.every((i) => i >= 0) && order.every((i, k) => !k || i > order[k - 1]), 'spec 076: My Progress = who you are · Agent rating · help requests · week by week · day by day · support and coaching, in that order', JSON.stringify(order));
    ok(!/Next best action/.test(await txt(page)) && await page.evaluate(() => !document.querySelector('.vt-today')), 'spec 076: no Next best action (FR-004) and no Today block on My Progress'); }
  const card = await page.evaluate(() => { const c = document.querySelector('[data-vt="card"]'); if (!c) return null;
    return { score: (c.querySelector('.pg-score b') || {}).textContent, verdict: (c.querySelector('.pg-verdict') || {}).textContent, why: (c.querySelector('.why') || {}).textContent,
      rows: [...c.querySelectorAll('.pg-row')].map((r) => ({ k: r.dataset.k, t: r.innerText.replace(/\s+/g, ' '), solid: !!r.querySelector('i.solid'), pale: !!r.querySelector('i.pale'), ok: r.querySelector('.pg-bar2') && r.querySelector('.pg-bar2').className })),
      tips: [...c.querySelectorAll('.vt-tip .t')].map((x) => x.textContent), tally: (c.querySelector('.pg-tally') || {}).textContent, btns: [...c.querySelectorAll('.pg-btns button')].map((b) => b.textContent),
      tiny: [...c.querySelectorAll(':scope > .tiny2')].map((x) => x.textContent).join(' '),
      info: c.querySelector('[data-vt="info"]') ? { t: c.querySelector('[data-vt="info"]').innerText.replace(/\s+/g, ' '), chips: c.querySelectorAll('[data-vt="info"] .chip2, [data-vt="info"] .pg-bar2, [data-vt="info"] .pg-chip').length,
        rows: [...c.querySelectorAll('[data-vt="info"] .vt-info-row')].map((r) => ({ k: r.dataset.k, t: r.innerText.replace(/\s+/g, ' ') })), inDrv: !!c.querySelector('.pg-drv [data-vt="info"]') } : null }; });
  ok(!!card, 'the card renders');
  ok(card && card.score === nf(rt.adj, 1), 'score = the engine\'s (' + nf(rt.adj, 1) + ' out of 100)', card && card.score);
  ok(card && card.verdict.startsWith(rt.band) && (!rt.nextBand || card.verdict.includes(nf(rt.nextBand.gap, 1) + ' points from ' + rt.nextBand.label)), 'tier and the gap to the next tier are the engine\'s', card && card.verdict);
  ok(card && card.why.includes(rt.onTarget + ' of your ' + rt.measuredCount + ' drivers are at target') && rt.measuredCount === rt.parts.filter((p) => p.measured).length && rt.measuredCount >= 5, '"n of your m drivers are at target" from the engine (vt-2.0: five measured — Conversion is shown, not scored, with no target on file)', card && card.why);
  /* spec 080 (owner on CB112, 2026-12-08: "the socre is not adding up"): the card paints EFFECTIVE weights and points, each
     rounded to 0.1 by largest remainder so the rows add to 100 and to the score — computed here independently of the page */
  const tenths = (vals, total) => { const t = Math.round(total * 10), fl = vals.map((v) => Math.floor(v * 10 + 1e-9)); const rem = t - fl.reduce((a, b) => a + b, 0);
    const ord = vals.map((v, i) => ({ i, f: v * 10 - Math.floor(v * 10 + 1e-9) })).sort((a, b) => rem >= 0 ? b.f - a.f : a.f - b.f);
    for (let j = 0; j < Math.abs(rem) && ord.length; j++) fl[ord[j % ord.length].i] += rem > 0 ? 1 : -1; return fl.map((v) => v / 10); };
  const effOf = (r) => { const m = r.parts.filter((p) => p.measured && !p.noSales), ws = r.weightScored; const W = tenths(m.map((p) => p.w * 100 / ws), 100);
    const raw = m.map((p) => p.points * 100 / ws), Pt = tenths(raw, raw.reduce((a, b) => a + b, 0)); return Object.fromEntries(m.map((p, i) => [p.k, { ...p, w: W[i], points: Math.min(Pt[i], W[i]) }])); };
  const fW = (w) => nf(w, w % 1 ? 1 : 0);
  const EFF = effOf(rt);
  const left = (p) => p.measured ? Math.max(0, Math.round((EFF[p.k].w - EFF[p.k].points) * 10) / 10) : 0;   // points left out of the KPI's OWN (effective) weight
  const wk = rt.parts.filter((p) => p.measured && left(p) > 0).sort((a, b) => left(b) - left(a))[0];
  ok(card && card.why.includes('The most points sitting unclaimed are in ' + VT.drivers.find((d) => d.k === wk.k).label + ' — ' + nf(left(wk), 1) + ' of its ' + fW(EFF[wk.k].w)), 'the most unclaimed points, out of that KPI\'s own weight', card && card.why);
  ok(card && /business month to date \(26 Oct – 10 Nov\)/.test(card.tiny) && /never a ranking against your colleagues/.test(card.tiny), 'the window sentence: your business month to date (26 Oct – 10 Nov), never a ranking', card && card.tiny.slice(0, 200));
  ok(card && JSON.stringify(card.rows.map((x) => x.k)) === '["fitRate","targetAch","qa","conv","talk","attendance"]', 'the six vt-2.0 driver rows (the VAS KPIs, Fitment in place of GWP), no GWP, Missed Rate or Fitted vs target row', card && card.rows.map((x) => x.k).join(','));
  for (const p of rt.parts.filter((x) => !x.measured)) {
    const row = card && card.rows.find((x) => x.k === p.k);
    ok(row && !/pts/.test(row.t) && !/At target|To go/.test(row.t) && (p.shownOnly ? /shown, not scored/.test(row.t) : /not measured/.test(row.t)), p.k + ': unscored — "' + (p.shownOnly ? 'shown, not scored' : 'not measured') + '", no points out of anything, no pill (spec 080: an unscored row carries no weight)', row && row.t);
  }
  { const cv = card && card.rows.find((x) => x.k === 'conv');
    ok(cv && /[0-9][.,][0-9]%/.test(cv.t) && /shown, not scored/.test(cv.t) && /Conversion is shown but not scored yet \(no VT conversion target/.test(card.tiny), 'Conversion with no target on file: its figure is shown, not scored, and the reason is said above the rows', cv && cv.t); }
  for (const p of rt.parts.filter((x) => x.measured)) {
    const row = card && card.rows.find((x) => x.k === p.k); const lab = VT.drivers.find((d) => d.k === p.k).label;
    const pill = p.onTarget ? 'At target' : (p.dir === 'lower' ? 'Too high' : 'To go');
    ok(row && row.t.startsWith(lab) && row.t.includes(nf(EFF[p.k].points, 1) + ' / ' + fW(EFF[p.k].w) + ' pts') && row.t.includes(pill), p.k + ': label, points / max and the pill (' + pill + ') are the engine\'s verdict', row && row.t);
    ok(row && row.ok.includes(p.onTarget ? 'ok' : 'short') && row.pale === (p.att > 0) && row.solid === (p.att * 100 > 50), p.k + ': the two-shade bar changes shade at half of target', row && JSON.stringify(row));
  }
  ok(card && /changes shade at half of your target/.test(card.tiny) && !/lower is better/i.test(card.tiny), 'the footnote: shade at half of target, and no lower-is-better sentence (no scored driver is lower-is-better)', card && card.tiny);
  const inf = card && card.info, ix = rt.info || {}, pc = (v) => nf(v * 100, 1) + '%';
  ok(inf && /For your information — not part of your score/.test(inf.t) && !inf.inDrv, 'the unscored block sits under the driver rows: "For your information — not part of your score"', inf && inf.t);
  ok(inf && JSON.stringify(inf.rows.map((r) => r.k)) === '["missed","cancelled","fitDone"]', 'it shows Missed, Cancelled and Fitments done this month', inf && inf.rows.map((r) => r.k).join(','));
  const ir = (k) => (inf && inf.rows.find((r) => r.k === k) || {}).t || '';
  ok(ir('missed').startsWith('Missed ' + nf(ix.missed, 0)) && ir('missed').includes(pc(ix.missRate) + ' of your sales') && ir('missed').includes('budget ' + pc(ix.missBudget)), 'Missed: the engine\'s count and % of sales beside the ' + pc(ix.missBudget) + ' budget', ir('missed'));
  ok(ir('cancelled').startsWith('Cancelled ' + nf(ix.cancelled, 0)) && ir('cancelled').includes(pc(ix.canRate) + ' of your sales') && ir('cancelled').includes('budget ' + pc(ix.canBudget)), 'Cancelled: the engine\'s count and % of sales beside the ' + pc(ix.canBudget) + ' budget', ir('cancelled'));
  ok(ir('fitDone') === 'Fitments done this month ' + nf(ix.fitDone, 0), 'Fitments done this month: the engine\'s count', ir('fitDone'));
  ok(inf && inf.chips === 0 && !/At target|To go|Too high|pts/.test(inf.t), 'no pill, bar or points on an unscored line (it must not look like a verdict)', inf && inf.t);
  const tipsWant = rt.parts.filter((p) => p.measured && left(p) > 0.2).sort((a, b) => left(b) - left(a)).slice(0, 3).map((p) => VT.drivers.find((d) => d.k === p.k).label + ' · ' + nf(left(p), 1) + ' points available');
  ok(card && JSON.stringify(card.tips) === JSON.stringify(tipsWant), 'the "points available" tip boxes are the engine\'s biggest unclaimed', card && card.tips.join(' | '));
  { const E = Object.values(EFF), sumP = Math.round(E.reduce((t, p) => t + p.points, 0) * 10) / 10, sumW = Math.round(E.reduce((t, p) => t + p.w, 0) * 10) / 10;
  const want = E.map((p) => VT.drivers.find((d) => d.k === p.k).label + ' ' + nf(p.points, 1)).join('  +  ') + '  =  ' + nf(rt.adj, 1) + ' out of 100';
  ok(card && card.tally.startsWith(want) && Math.abs(sumP - rt.adj) < 0.051 && sumW === 100 && rt.parts.reduce((t, p) => t + p.w, 0) === 100,
    'the tally: each measured KPI points, added, = the score out of 100; the effective weights add to 100 (spec 080)', card && card.tally + ' | want ' + want); }
  ok(card && card.btns.join('|') === '★ How the score works|Open my session brief|Ask Leader to help with ' + VT.drivers.find((d) => d.k === rt.weakest).label.toLowerCase(), 'the three buttons, the help one naming the leader and the weakest driver', card && card.btns.join('|'));
  ok(/Your help requests/.test(await txt(page)) && /Explain my result/.test(await txt(page)), '"Your help requests" shows below the card');
  await page.screenshot({ path: path.join(SHOTS, 'vt-agent-card.png'), fullPage: true });

  /* B1b · TODAY, LIKE THE VAS TODAY (owner 2026-12-02: "yes build it out like the vas today"). Everything below is checked
     against the engine's own me.today — the page decides nothing, so a pill or a sentence the engine did not send fails. */
  head('B1b · the VT agent\'s Today — tiles, drill-down, number for today, tracking');
  await goTab('Today$');
  {
    const TD = me.today || {}, PILL = { pass: 'ON TRACK', watch: 'WATCH', focus: 'FOCUS', none: 'NO DATA', shown: 'NOT SCORED' };
    const LAB = { targetAch: 'TARGET ACHIEVED', fitted: 'FITMENTS DONE', fitRate: 'FITMENT RATE', avgPremium: 'AVERAGE PREMIUM', qa: 'QA SCORE', attendance: 'ATTENDANCE' };
    ok(!!TD.tiles && TD.tiles.length === rt.parts.length, 'the digest carried today, one tile per driver', JSON.stringify(TD.tiles && TD.tiles.length));
    const ui = await page.evaluate(() => {
      const root = document.querySelector('.vt-today'); if (!root) return null;
      return { head: (root.querySelector('.ac-head') || {}).innerText || '',
        tiles: [...root.querySelectorAll('.vt-tiles .ac-tile')].map((t) => ({ pill: (t.querySelector('.pill') || {}).textContent, lab: (t.querySelector('.ac-lab') || {}).textContent, drill: t.getAttribute('data-drill') })),
        text: root.innerText.replace(/\s+/g, ' '), verdict: (root.querySelector('.vt-track .verdict') || {}).className || '',
        ptr: !!root.querySelector('[data-vtview="calc"]'),
        order: [...document.querySelectorAll('#root .vt-today, #root [data-vt="card"]')].map((n) => n.className.includes('vt-today') ? 'today' : 'card') };
    });
    ok(!!ui, 'Today renders the VAS-style block');
    if (ui) {
      ok(JSON.stringify(ui.order) === '["today"]', 'spec 076: Today is the Today block alone — the rating card is on My Progress', JSON.stringify(ui.order));
      ok(ui.head.includes('Alpha Test') && ui.head.includes('CB9101') && /Vehicle Tracking/.test(ui.head), 'the head: name, code, Vehicle Tracking', ui.head.slice(0, 160));
      const pills = ui.tiles.map((t) => t.pill), want = TD.tiles.map((t) => PILL[t.status]);
      ok(JSON.stringify(pills) === JSON.stringify(want), 'every tile\'s pill is the engine\'s verdict, in the card\'s order', pills.join(',') + ' vs ' + want.join(','));
      const lab = ui.tiles.map((t) => t.lab), wantLab = TD.tiles.map((t) => LAB[t.k]);
      ok(JSON.stringify(lab) === JSON.stringify(wantLab), 'tiles carry the VAS-style month-to-date labels (spec 075)', lab.join(' | '));
      /* spec 075 T022 — "today is not showing the kpi": every tile whose KPI has data shows its figure, a NO DATA tile shows
         none, a figure with no target says NOT SCORED (never NO DATA), and the tiles name the days they cover */
      const big = await page.evaluate(() => [...document.querySelectorAll('.vt-tiles .ac-tile .ac-big')].map((b) => b.textContent.trim()));
      ok(TD.tiles.every((t, i) => (t.value != null) === (big[i] !== '—')), 'a figure on every tile whose KPI has data, a dash only where there is none', big.join(' | '));
      ok(TD.tiles.every((t, i) => t.status !== 'shown' || ui.tiles[i].pill === 'NOT SCORED'), 'a figure with no target reads NOT SCORED, never NO DATA', JSON.stringify(ui.tiles.map((t) => t.pill)));
      const winLine = await page.evaluate(() => (document.querySelector('.vt-window') || {}).textContent || '');
      ok(!!TD.window && /business month to date/.test(winLine) && /own windows/.test(winLine), 'the tiles say they are the business month to date, and that the rating has its own windows', winLine);
      const tappable = ui.tiles.filter((t) => t.drill).map((t) => t.drill), wantTap = TD.tiles.filter((t) => t.status === 'watch' || t.status === 'focus').map((t) => t.k);
      ok(JSON.stringify(tappable) === JSON.stringify(wantTap), 'only WATCH and FOCUS tiles open a drill-down (as on VAS)', tappable.join(',') + ' vs ' + wantTap.join(','));
      const N = TD.number || {};
      const numOk = N.target == null ? /need a target on file/.test(ui.text)
        : !(N.daysLeft > 0) ? /working days are counted/.test(ui.text)
        : N.reached ? /Target reached/.test(ui.text)
        : ui.text.includes('you need about ' + nf(N.perDay, 0) + ' a day') && ui.text.includes(nf(N.daysLeft, 0) + ' working day');
      ok(numOk, '"Your number for today" says the engine\'s number', JSON.stringify(N));
      const vcls = { pass: 'good', watch: 'mid', focus: 'go', none: 'go' }[(TD.track || {}).status || 'none'];
      ok(ui.verdict.includes(vcls), 'the tracking verdict is the engine\'s track.status', (TD.track || {}).status + ' → ' + ui.verdict);
      /* ONE NUMBER ON ONE CARD: "N of T sales" must BE the percentage beside it (the first build showed 29 of 71.5 beside
         35 %, rollover sales on one side and this month's on the other), and a bar above 0 % must actually paint (the first
         build filled it with var(--grad), a token defined nowhere, so it was invisible) */
      const TR = TD.track || {};
      ok(TR.pct == null || TR.target == null || Math.abs(TR.sales / TR.target - TR.pct) < 0.005, 'the strip\'s sales ÷ its target equal its own percentage', JSON.stringify(TR));
      const fill = await page.evaluate(() => { const i = document.querySelector('.vt-track .track i'); if (!i) return null; const cs = getComputedStyle(i); return { w: i.getBoundingClientRect().width, bg: cs.backgroundColor }; });
      ok(!(TR.pct > 0) || (fill && fill.w > 0 && fill.bg && fill.bg !== 'rgba(0, 0, 0, 0)' && fill.bg !== 'transparent'), 'a bar above 0 % is painted, in a real colour', JSON.stringify(fill));
      ok(ui.ptr === !!(me.commPlan && VT.vtComm), 'a pointer to Projected Commission when the agent is on a sheet', String(ui.ptr));
      if (TD.last) ok(ui.text.includes('Your last session') && /Momentum|You are on a run/.test(ui.text), 'last session and momentum show when the register has worked days');
      else ok(!ui.text.includes('Your last session'), 'no register → no invented last session (an unknown, never a nought)');
      /* the drill-down, on the first tile that needs attention */
      const first = TD.tiles.find((t) => t.status === 'watch' || t.status === 'focus');
      if (first) {
        await page.click('.vt-tiles .ac-tile[data-drill="' + first.k + '"]'); await settle(page);
        const dr = await txt(page, '#drillOv');
        ok(dr.toUpperCase().includes(LAB[first.k]) && dr.includes(first.status === 'focus' ? 'below target' : 'needs watching'), 'the drill-down names the KPI and its state', dr.slice(0, 120));
        ok(!first.action || dr.includes(first.action), 'it shows the rule book\'s action for that KPI', first.action);
        ok(dr.toLowerCase().includes('team leader help: ' + (first.tlHelp ? 'recommended' : 'not needed yet')), 'team-leader help is the engine\'s verdict', String(first.tlHelp));
        ok(/Ask .* (for help with this|anyway)/.test(dr), 'and offers to ask the team leader');
        await page.screenshot({ path: path.join(SHOTS, 'vt-agent-today-drill.png') });
        await page.evaluate(() => { const o = document.getElementById('drillOv'); if (o) o.remove(); });
      } else ok(true, 'no tile needs attention on this fixture — nothing to drill into');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, 'vt-agent-today.png'), fullPage: true });
    }
  }
  await goTab('My Progress');
  /* "Open my session brief" (spec 076): the brief is on the same page now — the button keeps My Progress and brings the
     week-by-week table into view */
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-vt="card"] .pg-btns button')].find((x) => /session brief/.test(x.textContent)); if (b) b.click(); }); await settle(page);
  { const s = await page.evaluate(() => { const w = document.querySelector('.vt-weeks'); const r = w && w.getBoundingClientRect(); return { view: VIEW, top: r ? r.top : null, h: innerHeight }; });
    ok(s.view === 'progress' && s.top != null && s.top >= -5 && s.top < s.h, '"Open my session brief" stays on My Progress and scrolls the week-by-week table into view', JSON.stringify(s)); }
  await page.click('[data-vthow]'); await settle(page);
  const how = await txt(page, '#vtOv');
  ok(VT.drivers.every((d) => how.includes(d.label + ' — ' + d.w + ' points')) && /half of the target/.test(how) && /never ranked/.test(how) && how.includes('at least ' + VT.minima.cases + ' sales'), '"How the score works" explains the VT score in words, from the payload', how.slice(0, 200));
  ok(/A cancelled sale/.test(how) && /A cancelled sale is still a sale; it is not fitted, so it lowers your Fitment Rate/.test(how) && /no cancellation driver/.test(how), '"How the score works" says what happens to a cancelled sale (still a sale, not fitted, so it lowers Fitment Rate; not scored)', how.slice(-400));
  ok(/built from 6 drivers/.test(how) && /same measures a VAS agent is scored on, with fitment in place of GWP/.test(how) && /last five worked days/.test(how) && /Every outcome counts once/.test(how) && /take points off twice/.test(how) && !/Missed Rate|Fitted vs target/.test(how),
    '"How the score works": 6 drivers, the VAS measures with fitment in place of GWP, the VAS windows, every outcome counts once', how.slice(0, 400));
  await page.evaluate(() => document.getElementById('vtOv').remove());
  await page.click('[data-vthelp]'); await settle(page);
  ok(await page.evaluate(() => !!document.getElementById('helpOv') && /Send to Leader/.test(document.getElementById('helpOv').textContent)), 'Ask the team leader opens the Help Center form addressed to their leader');
  await page.evaluate(() => document.getElementById('helpOv').remove());

  head('B3 · the VT agent\'s nav — the VAS four tabs (spec 076)');
  /* SPEC 076: the VT agent's tabs ARE the VAS agent's tabs — same labels, same order. "My month" is gone (its tables are on
     My Progress). Compared with a VAS agent's real page, not with a list typed here. The icon is stripped off each label. */
  const navOf = (p) => p.evaluate(() => [...document.querySelectorAll('.nav-item')].map((n) => n.textContent.replace(/^[^A-Za-z]+/, '').trim()));
  const nav = await navOf(page);
  { const vp = await pageAs('vasAgent'); const vasNav = await navOf(vp.page);
    allErrs.push(...vp.errs); await vp.page.close();
    ok(JSON.stringify(nav) === JSON.stringify(['Today', 'Projected Commission', 'My Progress', 'Links']) && JSON.stringify(nav) === JSON.stringify(vasNav),
      'nav: Today · Projected Commission · My Progress · Links — identical to a VAS agent\'s', nav.join(',') + ' vs VAS ' + vasNav.join(',')); }
  await page.evaluate(() => { VIEW = 'brief'; render(); }); await settle(page);
  ok(await page.evaluate(() => VIEW === 'month' && !!document.querySelector('.vt-tiles')), 'a stored "My month" view (brief) opens Today');

  /* B3b · PROJECTED COMMISSION IS THE VAS CALCULATOR (spec 075, T009/T010; owner 2026-12-02: "we need the full
     projected commission calculator like vas" · "calc must be like how it is in vas, the same look"). Every section of
     specs/075-vt-agent-pages-like-vas/vas-sections.md must be on the page, in the VAS order, with the VAS classes; the
     maths is proven in verify-comm-model §9 (38/38 rungs), so this checks the page and what the agent can do on it. */
  head('B3b · the VT agent\'s Projected Commission — the VAS calculator, on fitments');
  await page.evaluate(() => { const n = [...document.querySelectorAll('.nav-item')].find((x) => /Projected Commission/.test(x.textContent)); if (n) n.click(); });
  await settle(page);
  {
    const plan = (VT.agents.find((a) => a.code === 'CB9101') || {}).commPlan;
    const model = VT.vtComm || {};
    ok(!!plan && !!model.brackets && !!model.brackets[plan], 'the digest carried the model and this agent\'s plan to the page', plan + ' / ' + model.version);
    const ui = await page.evaluate(() => {
      const root = document.querySelector('#root');
      const heads = [...root.querySelectorAll('h1, h2, .coms-hero')];
      const at = (re) => heads.findIndex((h) => !h.classList.contains('coms-hero') && re.test(h.textContent.trim()));
      const card = (re) => { const h = [...root.querySelectorAll('h2')].find((x) => re.test(x.textContent.trim())); return h ? h.closest('.card') : null; };
      const fig = root.querySelector('.card.figures'), wi = card(/^What if you improve/), top = card(/^Top performers/), lad = card(/^Bracket gap analysis/);
      return {
        order: [at(/^Projected Commission Calculator$/), at(/^Two different things, both called commission$/), heads.indexOf(root.querySelector('.coms-hero')),
          at(/^Your figures for/), at(/^What if you improve$/), at(/^Top performers/), at(/^Bracket gap analysis$/)],
        top: !!root.querySelector('.coms-top .coms-av') && !!root.querySelector('.coms-top .meta'),
        hero: ['.coms-hero .lab', '.coms-hero .amt', '.coms-hero .line'].every((s) => !!root.querySelector(s)),
        heroLab: (root.querySelector('.coms-hero .lab') || {}).textContent || '', heroAmt: (root.querySelector('.coms-hero .amt') || {}).textContent || '',
        figRows: fig ? fig.querySelectorAll('.coms-rows > div').length : 0, pace: !!(fig && fig.querySelector('.pace i')),
        figInputs: fig ? [...fig.querySelectorAll('input')].map((i) => i.getAttribute('data-vtcalc') || i.id || 'unnamed') : null,
        pills: wi ? [...wi.querySelectorAll('#wpills .pill')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '*' : '')) : null,
        wout: wi ? (wi.querySelector('#wout') || {}).innerText || '' : '',
        topRows: top ? top.querySelectorAll('table.tbl tbody tr').length : null,
        ladRows: lad ? lad.querySelectorAll('table.tbl tbody tr').length : 0,
        chips: lad ? [...lad.querySelectorAll('span.chip2')].map((c) => c.className.replace('chip2', '').trim()) : [],
        text: root.innerText.replace(/\s+/g, ' ') };
    });
    ok(ui.order.every((i) => i >= 0) && ui.order.every((v, i, a) => i === 0 || v > a[i - 1]),
      'every VAS section is on the page, in the VAS order (header → explanation → hero → figures → what-if → top → ladder)', JSON.stringify(ui.order));
    ok(ui.top, 'the header is the VAS identity bar (coms-top, avatar, meta)');
    ok(ui.hero && /Bracket you are on pace for|Projected commission/.test(ui.heroLab) && /R/.test(ui.heroAmt), 'the hero is the VAS hero (lab · amount · line)', ui.heroLab + ' | ' + ui.heroAmt);
    ok(ui.figRows >= 4 && ui.pace, 'the figures card shows the real figures and the working-day pace bar', String(ui.figRows));
    const allowed = ['optIn', 'referral'];
    ok(Array.isArray(ui.figInputs) && ui.figInputs.every((k) => allowed.includes(k)),
      'the figures are READ-ONLY, as on VAS — the only entries are the workbook\'s own opt-in % and Referral %', JSON.stringify(ui.figInputs));
    ok(!!ui.figInputs && ui.figInputs.includes('optIn') && ui.figInputs.includes('referral') === !!(model.referral && model.referral.plans.includes(plan)),
      'opt-in % always; Referral % only on a sheet that carries the referral rule', JSON.stringify(ui.figInputs));
    ok(!/data-vtcalc="extra"/.test(await page.content()), 'the old "extra sales a day" number box is gone');
    ok(JSON.stringify(ui.pills) === JSON.stringify(['+1 sale a day*', '+2 sales a day', '+3 sales a day']), 'the what-if is the VAS +1 / +2 / +3 pills, +1 chosen', JSON.stringify(ui.pills));
    if (ui.pills) {
      await page.click('#wpills .pill[data-n="3"]'); await settle(page);
      const w3 = await page.evaluate(() => { const on = document.querySelector('#wpills .pill.on'); return { t: (document.querySelector('#wout') || {}).innerText || '', on: on ? on.getAttribute('data-n') : null }; });
      ok(w3.on === '3' && w3.t !== ui.wout && /fitments/i.test(w3.t), 'picking +3 moves the what-if, in fitments', JSON.stringify([w3.on, w3.t.slice(0, 80)]));
      await page.click('#wpills .pill[data-n="1"]'); await settle(page);
    }
    ok(ui.topRows === null || (ui.topRows > 0 && ui.topRows <= 10), 'top performers: up to ten rows from the agent\'s sheet', String(ui.topRows));
    ok(ui.ladRows === model.brackets[plan].length, 'the bracket gap analysis has one row per rung on the sheet', ui.ladRows + ' vs ' + model.brackets[plan].length);
    ok(ui.chips.length === ui.ladRows && ui.chips.every((c) => ['beat', 'here', 'next', 'togo'].includes(c)), 'each rung carries the VAS status chip', ui.chips.join(','));
    const miss = (model.brackets[plan] || []).filter((b) => !ui.text.includes(nf(b.fitments, 2)));
    ok(!miss.length, 'every rung on the agent\'s sheet is shown, in fitments', miss.map((b) => b.fitments).join(', '));
    ok(/fitments/i.test(ui.text) && !/nothing to project from/i.test(ui.text), 'it speaks in fitments and never says "nothing to project from"');
    /* spec 080 US3: THE WORKBOOK'S CHAIN — SPD × the sheet's fitment % × the sheet's DD, never fitments done paced */
    {
      const me = VT.agents.find((a) => a.code === 'CB9101') || {}, m = me.mtd || {}, fr = model.fitRate[plan];
      const chain = await page.evaluate(() => ({
        heads: [...document.querySelectorAll('.vt-ladder-tbl thead th')].map((t) => t.textContent.trim()),
        rows: [...document.querySelectorAll('.card.figures .vt-chain > div')].map((d) => d.innerText.replace(/\s+/g, ' ')),
        unproj: [...document.querySelectorAll('.card.figures .vt-unproj > div span')].map((d) => d.textContent.trim()),
        hero: (document.querySelector('#comsHero') || {}).innerText || '' }));
      ok(JSON.stringify(chain.heads) === JSON.stringify(['#', 'SPD', 'FPD', 'Fitments', 'Commission', 'After modifiers', 'Gap (fitments)', 'Gap (sales a day)', 'Status']),
        'the ladder carries the workbook\'s own columns: SPD · FPD · Fitments · Commission, then the gaps in fitments and in sales a day', JSON.stringify(chain.heads));
      const proj = m.spd * fr * model.dd;
      ok(chain.rows.length === 4 && chain.rows[0].includes(nf(m.spd, 2)) && chain.rows[1].includes(nf(m.spd * fr, 2)) && chain.rows[2].includes(nf(proj, 1)),
        'the figures show the chain: sales a day ' + nf(m.spd, 2) + ' → fitments a day → ' + nf(proj, 1) + ' projected over the sheet\'s ' + model.dd + ' days', JSON.stringify(chain.rows));
      ok(/dialling days your sheet is built on/.test(chain.hero) && chain.hero.includes(nf(proj, 1)), 'the hero names the projection and the sheet\'s dialling days', chain.hero.slice(0, 240));
      ok(JSON.stringify(chain.unproj) === JSON.stringify(['Fitments done', 'Waiting to be fitted', 'Missed', 'Cancelled']),
        'fitments done, waiting, missed and cancelled are shown — and said to be outside the workbook projection', JSON.stringify(chain.unproj));
      ok(/not in the workbook projection/i.test(ui.text), '…in those words');
    }
    /* the entered opt-in moves the money by the model's own band (the workbook's input, empty until entered) */
    const box = await page.evaluate(() => { const i = document.querySelector('[data-vtcalc="optIn"]'); return i ? i.value : null; });
    ok(box === '', 'the opt-in box starts empty — the agent enters it, it is in no VT file', JSON.stringify(box));
    await page.evaluate(() => { const i = document.querySelector('[data-vtcalc="optIn"]'); if (i) { i.value = '100'; i.dispatchEvent(new Event('change', { bubbles: true })); } });
    await settle(page);
    const topBand = (model.optIn && model.optIn.bands || []).slice(-1)[0];
    const optRow = await page.evaluate(() => { const r = document.querySelector('.vt-mods tbody tr'); return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
    ok(!!topBand && /Ins Opt in/.test(optRow) && optRow.includes('+' + nf(topBand.adj * 100, 1) + '%') && !/not applied/.test(optRow),
      'entering a full opt-in applies the model\'s top band on the opt-in row', optRow);
    await page.screenshot({ path: path.join(SHOTS, 'vt-agent-calc.png'), fullPage: true });
    await page.evaluate(() => { const i = document.querySelector('[data-vtcalc="optIn"]'); if (i) { i.value = ''; i.dispatchEvent(new Event('change', { bubbles: true })); } });
    await settle(page);

    /* INTERACTIVE LIKE VAS (owner 2026-12-02: "VT calc must be interative like vas"). VAS wires its controls with
       wireTool/refreshTool: a keystroke or a click redraws the hero, the what-if and the ladder IN PLACE — the page does
       not re-render, does not jump, and the box being typed in keeps its focus. Proven here with real key presses. */
    const live = await page.evaluate(() => { const top = document.querySelector('.coms-top'); if (top) top.setAttribute('data-mark', 'kept');
      window.scrollTo(0, 500); return window.scrollY; });
    const heroBefore = await page.evaluate(() => (document.querySelector('#comsHero') || {}).innerText || '');
    await page.click('[data-vtcalc="optIn"]', { clickCount: 3 }); await page.keyboard.press('Backspace');
    await page.keyboard.type('100', { delay: 30 });
    const typed = await page.evaluate(() => { const a = document.activeElement, top = document.querySelector('.coms-top');
      return { focus: !!a && a.getAttribute && a.getAttribute('data-vtcalc'), val: a && a.value, kept: !!top && top.getAttribute('data-mark') === 'kept',
        y: window.scrollY, hero: (document.querySelector('#comsHero') || {}).innerText || '',
        opt: ((document.querySelector('.vt-mods tbody tr') || {}).innerText || '').replace(/\s+/g, ' ') }; });
    ok(typed.focus === 'optIn' && typed.val === '100', 'typing in the opt-in box keeps the box focused, key after key (no re-render under the cursor)', JSON.stringify([typed.focus, typed.val]));
    ok(typed.kept && Math.abs(typed.y - live) < 2, 'the page updates in place — no full re-render, no jump to the top', JSON.stringify([typed.kept, live, typed.y]));
    ok(/\+10,0%/.test(typed.opt) && typed.hero !== heroBefore, 'the modifier table and the hero move as you type, before you leave the box', typed.opt + ' | ' + typed.hero.slice(0, 120));
    /* the pill is clicked from inside the page: Playwright's page.click() first scrolls the button into view, which would
       measure the test tool, not the page */
    const w0 = await page.evaluate(() => ({ w: (document.querySelector('#wout') || {}).innerText || '', y: window.scrollY }));
    const piled = await page.evaluate(() => { document.querySelector('#wpills .pill[data-n="2"]').click();
      const top = document.querySelector('.coms-top'), on = document.querySelector('#wpills .pill.on');
      return { kept: !!top && top.getAttribute('data-mark') === 'kept', y: window.scrollY, on: on && on.getAttribute('data-n'), w: (document.querySelector('#wout') || {}).innerText || '' }; });
    ok(piled.kept && piled.on === '2' && piled.w !== w0.w && Math.abs(piled.y - w0.y) < 2, 'a what-if pill updates the what-if in place, like VAS (no re-render, no jump)', JSON.stringify([piled.kept, piled.on, w0.y, piled.y]));
    await page.click('#wpills .pill[data-n="1"]');
    await page.evaluate(() => { const i = document.querySelector('[data-vtcalc="optIn"]'); if (i) { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); } window.scrollTo(0, 0); });
    await settle(page);

    /* T010 · A MONTH WITH NO WORKED DAY (the owner's screenshot): the page paints whatever payload it gets, so the
       agent's row is given no worked day and nothing done, and the hero must name the first payout instead of
       "nothing to project from". */
    const b0 = model.brackets[plan][0];
    const fresh = await page.evaluate(() => {
      const keep = JSON.stringify(D.me.mtd); D.me.mtd.workingDays = 0; D.me.mtd.fitDone = 0; D.me.mtd.current = 0; render();
      const t = document.querySelector('#root').innerText.replace(/\s+/g, ' '), amt = (document.querySelector('.coms-hero .amt') || {}).textContent || '';
      D.me.mtd = JSON.parse(keep); render();
      return { t, amt, days: D.workingDays };
    });
    ok(/your first payout/i.test(fresh.amt) && fresh.amt.replace(/[^0-9]/g, '').startsWith(String(b0.comm)), 'no worked day: the hero is the first payout on the sheet (' + b0.comm + ')', fresh.amt);
    ok(fresh.t.includes(nf(b0.fitments, 0) + ' fitments') && fresh.t.includes('about ' + nf(Math.ceil(b0.fitments / fresh.days), 0) + ' a day'),
      '…the fitments it takes and about how many a day over the month', fresh.t.slice(0, 400));
    /* spec 080: spread over the SHEET'S dialling days (the workbook's DD), never the business month's working days */
    ok(fresh.t.includes('about ' + nf(Math.ceil(b0.fitments / model.dd), 0) + ' a day') && fresh.t.includes(nf(model.dd, 0) + ' dialling days your sheet is built on'),
      '…spread over the sheet\'s ' + model.dd + ' dialling days', fresh.t.slice(0, 400));
    ok(!/nothing to project from/i.test(fresh.t) && /has just started/.test(fresh.t), '…with the VAS "has just started" notice, never "nothing to project from"');
  }

  /* B3c · A STALE BUSINESS MONTH (spec 075 US3, T028) — the live state the owner saw on 2 Dec: the newest VT upload
     (10 Nov) predates the business month (26 Nov – 25 Dec). The page is handed the ENGINE's own December row for this
     agent, so what is checked is exactly what the engine publishes, painted. */
  head('B3c · a stale business month — the newest upload predates it');
  {
    const DEC = vtDigest('cycle-2026-12'), row = (DEC.agents || []).find((a) => a.code === 'CB9101');
    ok(!!row && DEC.period.stale === true, 'the fixture\'s December month is stale (newest upload 10 Nov, month from 26 Nov)', JSON.stringify(DEC.period));
    const show = (view) => page.evaluate(({ p, me, wd, v }) => {
      window.__keepD = window.__keepD || D;
      D = Object.assign({}, window.__keepD, { period: p, me: me, workingDays: wd, workingDaysElapsed: 0, empty: false, vtTop: undefined });
      VIEW = v; render();
      return { t: document.querySelector('#root').innerText.replace(/\s+/g, ' '), shell: document.body.innerText.replace(/\s+/g, ' '),
        pills: [...document.querySelectorAll('.vt-tiles .ac-tile .pill')].map((x) => x.textContent.trim()) };
    }, { p: DEC.period, me: row, wd: DEC.workingDays, v: view });
    const today = await show('month');
    ok(/Vehicle Tracking figures stop at 10 Nov/.test(today.t) && /nothing for this business month has been uploaded yet/i.test(today.t),
      'Today says plainly: figures stop at 10 Nov, nothing for this business month uploaded yet', today.t.slice(0, 300));
    ok(!/26 Nov – 10 Nov/.test(today.shell), 'no window that ends before it starts ("26 Nov – 10 Nov") anywhere on the page');
    ok(!/0 of 0,0 sales/.test(today.t), 'no "0 of 0,0 sales" strip on a month with nothing counted', today.t.slice(0, 200));
    ok(!/need a target on file/.test(today.t) && /no working day is counted yet/i.test(today.t),
      'the tracking card says no working day is counted yet — never "we need a target on file" when there is a target');
    ok(today.pills.length === 6 && today.pills.every((p) => p === 'NO DATA'), 'every tile is NO DATA — no rollover figure, no zero', today.pills.join(','));
    await page.screenshot({ path: path.join(SHOTS, 'vt-agent-stale.png'), fullPage: true });
    /* the KPIs still read (owner 2026-12-02: "the kpi need to read on the VT today as well"): the publisher attaches the
       month just closed (VTEngine.withPrevious), so the four sales and fitment tiles show its final figures, labelled */
    const DECP = ENG.withPrevious(DEC, VT), rowP = DECP.agents.find((a) => a.code === 'CB9101');
    const withPrev = await page.evaluate(({ p, me, wd }) => {
      D = Object.assign({}, window.__keepD, { period: p, me: me, workingDays: wd, workingDaysElapsed: 0, empty: false, vtTop: undefined });
      VIEW = 'month'; render();
      const tiles = [...document.querySelectorAll('.vt-tiles .ac-tile')].map((t) => ({ big: (t.querySelector('.ac-big') || {}).textContent.trim(),
        pill: (t.querySelector('.pill') || {}).textContent.trim(), sub: (t.querySelector('.ac-sub') || {}).textContent, drill: t.getAttribute('data-drill') }));
      return { tiles, line: (document.querySelector('.vt-window') || {}).textContent || '' };
    }, { p: DECP.period, me: rowP, wd: DECP.workingDays });
    const four = withPrev.tiles.slice(0, 4), prevT = rowP.today.prev.tiles;
    ok(four.every((t, i) => t.big !== '—' && t.pill !== 'NO DATA' && /November 2026 \(final\)/.test(t.sub) && !t.drill),
      'stale month: the four sales and fitment tiles read November (final) — a figure, its verdict, labelled, no drill on a closed month', JSON.stringify(four.map((t) => [t.big, t.pill])));
    ok(four.every((t, i) => t.pill === ({ pass: 'ON TRACK', watch: 'WATCH', focus: 'FOCUS', none: 'NO DATA', shown: 'NOT SCORED' })[prevT[i].status]),
      '…with exactly the verdicts November published', four.map((t) => t.pill).join(','));
    ok(/November 2026 \(final\)/.test(withPrev.line) && /until/.test(withPrev.line), 'the line above the tiles says which month the sales and fitment tiles are, and until when', withPrev.line);
    await page.screenshot({ path: path.join(SHOTS, 'vt-agent-stale-prev.png'), fullPage: true });
    const calc = await show('calc');
    ok(/Vehicle Tracking figures stop at 10 Nov/.test(calc.t), 'Projected Commission says it too');
    ok(/your first payout/i.test(calc.t) && !/nothing to project from/i.test(calc.t), '…and its hero names the first payout on the sheet', calc.t.slice(0, 300));
    await page.evaluate(() => { D = window.__keepD; delete window.__keepD; VIEW = 'month'; render(); });
    await settle(page);
  }
  await goTab('My Progress');
  const wk1 = await page.evaluate(() => [...document.querySelectorAll('.vt-weeks tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ')));
  const weeksWant = me.weeks.filter((w) => w.from <= VT.period.asOf);
  ok(wk1.length === weeksWant.length && wk1[0].includes(nf(weeksWant[weeksWant.length - 1].sales, 0)), 'My Progress sessions: one row per week so far, newest first, the engine\'s weekly figures', wk1.join(' / '));
  const dy = await page.evaluate(() => document.querySelectorAll('.vt-days tbody tr').length);
  ok(dy === me.days.length, 'My Progress sessions: one row per day of the business month so far', dy + ' vs ' + me.days.length);

  /* B3d · SPEC 076 — My Progress carries the agent's own coaching and Links is the VAS Links page; both survive a
     "(final)" business month (the history answer carries neither — the page keeps the live copies). */
  head('B3d · My Progress coaching and Links (spec 076)');
  const coachCard = () => page.evaluate(() => { const h = [...document.querySelectorAll('#root h2')].find((x) => /Your support and coaching/.test(x.textContent)); return h ? h.parentElement.innerText.replace(/\s+/g, ' ') : ''; });
  const linksOf = () => page.evaluate(() => [...document.querySelectorAll('#root .links .lk')].map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), t: a.innerText.replace(/\s+/g, ' ') })));
  { const c = await coachCard();
    ok(/1 session in the last 90 days/.test(c) && !/Other Fixture|Fixture support note/.test(c), '"Your support and coaching": the agent\'s own session, nothing of a colleague\'s (VAS wording)', c.slice(0, 200)); }
  await goTab('Links');
  { const L = await linksOf();
    ok(L.length === LINKS.items.length && L[0].href === 'https://example.test/' && L[0].target === '_blank' && /Fixture link/.test(L[0].t), 'Links: the VAS Links page, the same items, each opening in a new tab', JSON.stringify(L)); }
  /* the page's own "(final)" path: a [data-vtcycle] click goes through askCycle (vt-view.js's delegated handler) */
  const pickCycle = (k) => page.evaluate((key) => { const b = document.createElement('button'); b.setAttribute('data-vtcycle', key); document.body.appendChild(b); b.click(); b.remove(); }, k);
  await pickCycle('cycle-2026-10');
  await page.waitForFunction(() => D && D.period && D.period.key === 'cycle-2026-10', null, { timeout: 15000 }).catch(() => {});
  await settle(page);
  { const nav2 = await navOf(page);
    const L = await linksOf();
    ok(await page.evaluate(() => D.period.key) === 'cycle-2026-10' && JSON.stringify(nav2) === JSON.stringify(['Today', 'Projected Commission', 'My Progress', 'Links']) && L.length === LINKS.items.length,
      'an earlier business month ("(final)"): the same four tabs, and Links still lists the links', JSON.stringify([nav2, L.length])); }
  await goTab('My Progress');
  ok(/1 session in the last 90 days/.test(await coachCard()), 'an earlier business month: My Progress still shows the agent\'s coaching');
  await pickCycle(''); await settle(page);
  allErrs.push(...errs); await page.close(); }

/* B1c · SPEC 077 — QA, Talk Time and Attendance from the VAS uploads (owner 2026-12-03: "we need the talk time, qa and
   attendance whats uploaded for vas to feed in for these agents scores because its there, the fitment you will get from the
   vt uploads"). A stale business month (newest VT upload 10 Nov, month from 26 Nov) whose VAS register / dialler / QA rows
   run to 2 Dec: the card scores those three from the VAS files and the VT-file KPIs wait, in words. */
head('B1c · spec 077 — QA, Talk Time and Attendance from the VAS uploads');
{
  const fx = await import('./vt-digest-fixture.mjs');
  const DECD = ['2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02'];
  const VASDEC = { ...fx.VAS_FX, through: '2026-12-02',
    days: { ...fx.VAS_FX.days, CB9101: DECD.map((d) => ({ d, emp: 1, act: 1, talk: 205 })), CB9105: DECD.map((d) => ({ d, emp: 1, act: 1, talk: 190 })) },
    evals: { ...fx.VAS_FX.evals, CB9101: [{ d: '2026-12-01', s: 88, fail: false }, { d: '2026-12-02', s: 94, fail: false }], CB9105: [] } };
  const DEC77 = fx.vtDigest('cycle-2026-12', { vas: VASDEC });
  const r1 = DEC77.agents.find((a) => a.code === 'CB9101').rating, r5 = DEC77.agents.find((a) => a.code === 'CB9105').rating;
  const pk = (r, k) => r.parts.find((p) => p.k === k) || {};
  ok(DEC77.period.stale && r1.window.vasTo === '2026-12-02' && r1.window.to === '2026-11-10', 'the fixture month is stale (VT to 10 Nov) and the VAS files run to 2 Dec', JSON.stringify(r1.window));
  ok(r1.rated && ['qa', 'talk', 'attendance'].every((k) => pk(r1, k).measured), 'CB9101 is rated: QA, Talk Time and Attendance measured from the VAS files', JSON.stringify(r1.parts.map((p) => [p.k, p.measured, p.why])));
  ok(['targetAch', 'conv'].every((k) => !pk(r1, k).measured && /^waiting for the Vehicle Tracking uploads \(newest 10 Nov\)$/.test(pk(r1, k).why)), 'Target Achievement and Conversion wait for the VT uploads, in words (never 0)',
    JSON.stringify(['targetAch', 'conv'].map((k) => [pk(r1, k).value, pk(r1, k).why])));
  ok(!pk(r5, 'qa').measured && pk(r5, 'qa').why === 'no QA evaluation on your last worked sessions' && pk(r5, 'talk').measured && pk(r5, 'attendance').measured,
    'CB9105: sessions but no QA evaluation on them — QA says so, Talk Time and Attendance still measured', JSON.stringify(r5.parts.map((p) => [p.k, p.measured, p.why])));
  ok(Math.abs(r5.parts.reduce((t, p) => t + (p.weff || 0), 0) - 100) < 0.2, 'CB9105: the measured drivers\' effective weights add to 100 (QA\'s weight shared)', r5.parts.map((p) => p.weff).join(','));
  publish({ live: DEC77 });
  const { page, errs } = await pageAs('vtAgent');
  await page.evaluate(() => { VIEW = 'progress'; render(); }); await settle(page);
  const rowsOf = (pg, sel) => pg.evaluate((s) => Object.fromEntries([...document.querySelectorAll(s + ' [data-vt="card"] .pg-row')].map((r) => [r.dataset.k, r.innerText.replace(/\s+/g, ' ')])), sel);
  const mine = await rowsOf(page, '#root');
  ok(['qa', 'talk', 'attendance'].every((k) => /\d[.,]\d \/ \d+(?:[.,]\d)? pts/.test(mine[k] || '') && !/no worked session yet/.test(mine[k] || '')), 'My Progress: QA, Talk Time and Attendance show points and a figure', JSON.stringify(mine));
  const t = await txt(page);
  ok(/QA, Talk Time and Attendance run to 2 Dec/.test(t), 'the card says how far the VAS files run ("QA, Talk Time and Attendance run to 2 Dec")', (t.match(/Fitment Rate and Conversion are[^.]*\.[^.]*\.[^.]*\./) || [''])[0]);
  ok(/sales and fitment figures wait for the Vehicle Tracking uploads/.test(t) && /QA, Talk Time and Attendance are this month/.test(t), 'the stale notice says the sales and fitment figures wait, QA / Talk / Attendance are this month\'s', (t.match(/Nothing uploaded for this business month yet.{0,400}/) || [''])[0]);
  allErrs.push(...errs); await page.close();
  /* US4: the leader's overlay paints the same rows */
  const L = await pageAs('tlOne');
  await L.page.waitForFunction(() => window.VTView && window.VTView.state().team, null, { timeout: 30000 }).catch(() => {});
  await L.page.evaluate(() => { VIEW = 'results'; render(); }); await settle(L.page);
  await L.page.click('button[data-vtcb="CB9101"]'); await settle(L.page);
  const theirs = await rowsOf(L.page, '#vtOv');
  const pts = (s) => ((s || '').match(/\d[.,]\d \/ \d+(?:[.,]\d)? pts/) || [''])[0];
  ok(['qa', 'talk', 'attendance'].every((k) => pts(theirs[k]) && pts(theirs[k]) === pts(mine[k])), 'the leader\'s overlay shows the same QA / Talk Time / Attendance points as the agent\'s card', JSON.stringify(['qa', 'talk', 'attendance'].map((k) => [pts(mine[k]), pts(theirs[k])])));
  allErrs.push(...L.errs); await L.page.close();
  publish();
}

head('B2 · honest states');
const toProgress = async (p) => { await p.evaluate(() => { VIEW = 'progress'; render(); }); await settle(p); };
{ const { page, errs } = await pageAs('vtSched');
  await toProgress(page);   // spec 076: the score is on My Progress
  const t = await txt(page);
  /* spec 080 (owner: "the agent score card like how it is in vas"): the standard card — a score when QA / Talk / Attendance
     have data, else the scheduler's own not-yet words; never the old "Scheduling agents are not rated" message */
  ok(!/Scheduling agents are not rated/.test(t) && ((await page.$('.pg-score')) !== null || /As a scheduler you are scored on your QA, Talk Time and Attendance/.test(t)), 'a scheduler: the standard agent card (a score, or the scheduler\'s not-yet words)', t.slice(0, 300));
  ok(!/your rating appears with your first sale/i.test(t), '…never told to wait for a first sale they will never make');
  /* spec 080 round 2 (owner on CB112, 2026-12-08: "there is all 0,, and the socre is not adding up … the commission calculcator
     must be interactive like vas analytics"). The fixture has no Schedulers Data, so every scheduler figure WAITS — in words. */
  const me4 = VT.agents.find((x) => x.code === 'CB9104');
  ok(me4 && me4.sched && me4.sched.loaded === false, 'fixture: the scheduler has no Schedulers Data this month (sched.loaded false)', JSON.stringify(me4 && me4.sched));
  if (await page.$('.pg-score')) ok(/As a scheduler you make no sales of your own/.test(t) && !/Fitment Rate[^/]*\/ 40 pts/.test(t), 'the scheduler card names the sales KPIs it leaves out and paints no nominal 40', t.slice(0, 600));
  /* owner, 8 Dec: "I want these kpi for the score currently some are not showing" — all six rows, as in How the score works */
  { /* a FICTIONAL rated scheduler (QA 20 / Talk 5 / Attendance 5 in play, Talk below half its target), painted by the page's own card */
    const rk = await page.evaluate(() => { const ns = (k, w) => ({ k, w, measured: false, noSales: true, value: null, target: null, points: null, why: 'a scheduler makes no sales of their own' });
      const me = { code: 'CB9104', sub: 'scheduling', rating: { rated: true, adj: 83.3, band: 'Good', weightScored: 30, onTarget: 2, measuredCount: 3, window: { sessions: ['2026-11-02', '2026-11-03'], vasTo: '2026-11-10' },
        parts: [ns('fitRate', 40), ns('targetAch', 20), { k: 'qa', w: 20, measured: true, value: 99, target: 90, points: 20, att: 1.1, onTarget: true, dir: 'higher' }, ns('conv', 10),
          { k: 'talk', w: 5, measured: true, value: 97, target: 210, points: 0, att: 0.46, onTarget: false, dir: 'higher' }, { k: 'attendance', w: 5, measured: true, value: 100, target: 95, points: 5, att: 1.05, onTarget: true, dir: 'higher' }] } };
      const host = document.createElement('div'); host.innerHTML = window.VTView._cardHTML(Object.assign({}, window.VTView.state().team || {}, D), me, false);
      return [...host.querySelectorAll('.pg-row')].map((r) => [r.dataset.k, r.textContent.replace(/\s+/g, ' ')]); });
    ok(JSON.stringify(rk.map((x) => x[0])) === '["fitRate","targetAch","qa","conv","talk","attendance"]' && rk.filter((x) => /makes no sales of their own/.test(x[1]) && /not measured/.test(x[1]) && !/pts/.test(x[1])).length === 3,
      'the scheduler card shows all six KPIs; Fitment Rate, Target Achievement and Conversion say why they carry no points', JSON.stringify(rk)); }
  ok(/Your bookings — week by week/.test(t) && /None has been uploaded for/.test(t) && !(await page.$('.vt-weeks, .vt-days')), 'My Progress: one waiting sentence for the bookings, no table of noughts', t.slice(-900));
  await page.evaluate(() => { VIEW = 'month'; render(); }); await settle(page);
  const td = await txt(page);
  ok(/SCHEDULED THIS MONTH/.test(td) && !/SALES THIS MONTH/.test(td), 'Today: the header box is cases scheduled, not sales', td.slice(0, 400));
  ok(/TALK TIME/.test(td) && /QA SCORE/.test(td) && !/CASES SCHEDULED|FITTED (YOUR BOOKINGS)/.test(td) && !/TARGET ACHIEVED|AVERAGE PREMIUM/.test(td), 'Today: QA, Talk time and Attendance tiles; no booking tiles while waiting, no seller tiles (owner: "add talk time … remove the ones that are not there")', td.slice(0, 900));
  ok(!/For your information — not part of your score/.test(t) && !/Fitment Rate and Conversion are your business month/.test(t), 'the scheduler card carries no seller-only lines (missed / cancelled / fitments, the fitment window)');
  ok(/only the Schedulers Data file says who scheduled a case/.test(td) && /it is not 0/.test(td), 'Today: the number for today waits for the Schedulers Data, in words — never 0');
  ok(/Waiting for the Schedulers Data upload/.test(td), 'Today: the tracking strip waits too');
  await page.evaluate(() => { VIEW = 'calc'; render(); }); await settle(page);
  const c1 = await txt(page);
  ok(/waiting for your count/.test(c1) && (await page.$('#comsHero')) && (await page.$$('#wpills .pill')).length >= 3, 'Projected Commission waiting: still a calculator — hero + the +1/+2/+3 pills', c1.slice(0, 600));
  ok(/Worked from the start of/.test(c1) && !/has just started/.test(c1), 'the waiting hero says it works from the start of the month (not "has just started")');
  const out1 = await page.evaluate(() => (document.getElementById('wout') || {}).textContent || '');
  await page.click('#wpills .pill[data-n="3"]'); await settle(page);
  const out3 = await page.evaluate(() => (document.getElementById('wout') || {}).textContent || '');
  ok(out1 && out3 && out1 !== out3 && /scheduled/.test(out3) && !/fitment/i.test(out3), 'clicking +3 redraws the what-if in place, in scheduled cases (interactive like VAS)', out3.slice(0, 200));
  allErrs.push(...errs); await page.close(); }
{ const { page, errs } = await pageAs('vtNone');
  await toProgress(page);   // spec 076: the score is on My Progress
  const t = await txt(page);
  ok(/Not rated yet/.test(t) && !(await page.$('.pg-score')) && !/0,0 out of 100|\b0 out of 100/.test(t), 'no in-play sales: "Not rated yet" — never a 0 score');
  ok(/0 sessions in the last 90 days/.test(t), 'spec 076: an agent with no coaching recorded — the VAS card says so in words (0 sessions in the last 90 days)', t.slice(-300));
  allErrs.push(...errs); await page.close(); }
{ const { page, errs } = await pageAs('vtNew');
  await toProgress(page);   // spec 076: the score is on My Progress
  const a = VT.agents.find((x) => x.code === 'CB9107');
  const t = await txt(page);
  ok(a.rating.unmeasured.length === 5 && /Target Achievement is not measured yet \(fewer than 5 tracked working days\)/.test(t) && /QA Score is not measured yet \(no worked session yet this month\)/.test(t) && /your other driver carries its weight/.test(t),
    'drivers not measured (a new starter with no register, dialler or QA rows yet): each said in words, renormalised', t.slice(0, 400));
  const rows = await page.evaluate(() => [...document.querySelectorAll('.pg-row')].map((r) => r.innerText.replace(/\s+/g, ' ')));
  ok(rows.filter((x) => /not measured/.test(x)).length === 5 && rows.some((x) => /^Fitment Rate/.test(x) && x.includes('/ 100 pts')) && a.rating.weightScored === 40, 'each unmeasured row says "not measured"; Fitment Rate is the only KPI in play, so it carries all 100 (its 40 renormalised — spec 080)', rows.join(' / '));
  ok(!/no BI Active Fitted or Scheduled & Missed upload|No file carries a sale date/.test(t) && !(await page.$('.vt-notes')), 'spec 080: no grey list of missing days on the agent\'s page (owner: "remove all the grey lists")');
  allErrs.push(...errs); await page.close(); }
{ publish({ live: { ...VT, trackFrom: '2026-11-02' } });
  const { page, errs } = await pageAs('vtAgent');
  await toProgress(page);   // spec 076: the score is on My Progress
  ok(!/figures start on Mon 2 Nov/.test(await txt(page)) && !(await page.$('.vt-notes')), 'spec 080: no grey "figures start on" note either');
  allErrs.push(...errs); await page.close(); }
{ const DEC = ENG.digest(ENG.model(ENG.emptyBook(), ROSTER, { cycleKey: 'cycle-2026-12', asOf: '2026-11-27' }), { updatedAt: '2026-11-26T06:00:00Z' });
  publish({ live: DEC });
  const { page, errs } = await pageAs('vtAgent');
  await toProgress(page);   // spec 076: the score is on My Progress
  const t = await txt(page);
  ok(DEC.empty === true && /No December 2026 figures yet/.test(t) && !(await page.$('.pg-score')), 'the empty month: "No December 2026 figures yet", no score', t.slice(0, 200));
  /* spec 076 review: on the first days of a business month My Progress still carries what VAS always shows there — who
     you are, your help requests (an open one must still be closable) and your coaching */
  ok(/CB9101/.test(t) && /Your help requests/.test(t) && /Your support and coaching/.test(t), 'spec 076: an empty month\'s My Progress still shows who you are, your help requests and your coaching', t.slice(0, 300));
  const fin = await page.$('[data-vtcycle="cycle-2026-11"]');
  ok(!!fin && /November 2026 \(final\)/.test(await fin.innerText()), '…with a "November 2026 (final)" link');
  if (fin) { await fin.click(); await settle(page); }
  ok(!!(await page.$('.pg-score')) && /Back to December 2026/.test(await txt(page)), 'the link opens November\'s card, with "Back to December 2026"');
  await page.click('[data-vtcycle=""]').catch(() => {}); await settle(page);
  ok(/No December 2026 figures yet/.test(await txt(page)), '…and back');
  allErrs.push(...errs); await page.close(); }

head('B4 · the VT team leader (Leader One)');
publish();
{ const { page, errs } = await pageAs('tlOne');
  await page.waitForFunction(() => window.VTView && window.VTView.state().team, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { VIEW = 'results'; render(); }); await settle(page);
  const vrows = await page.evaluate(() => [...document.querySelectorAll('tr.vt-teamrow')].map((r) => r.dataset.vtrow));
  ok(JSON.stringify(vrows.sort()) === '["CB9101","CB9106"]' && !/Not reported on this page/.test(await txt(page)), 'Team Results: the VT agents on the VAS list paint their VT figures, never "Not reported"', vrows.join(','));
  await page.click('button[data-vtcb="CB9101"]'); await settle(page);
  const ov = await txt(page, '#vtOv');
  ok(/Agent rating/.test(ov) && ov.includes(nf(VT.agents.find((a) => a.code === 'CB9101').rating.adj, 1)) && !/Ask Leader/.test(ov), 'Open VT card: the agent\'s VT card (no "Ask" button on a leader\'s view)', ov.slice(0, 120));
  /* spec 076 US4: moving the agent's score to My Progress leaves the leader's view as it was — Today block + score in one
     overlay, no help button, not the agent's help requests */
  ok(await page.evaluate(() => { const o = document.getElementById('vtOv'); return !!o && !!o.querySelector('.vt-tiles') && !!o.querySelector('[data-vt="card"]') && !o.querySelector('[data-vthelp]'); })
    && !/Your help requests/.test(ov), 'spec 076: the leader\'s overlay still holds the Today tiles and the score, with no help button and no help requests');
  /* spec 075 US4 (T031): the leader sees the agent's Today block too — the same figures and verdicts the agent sees,
     worded about the agent, with no ask button, no drill-down tap and no commission link (those are the agent's) */
  {
    const L = await page.evaluate(() => { const o = document.getElementById('vtOv'); if (!o) return null;
      return { today: !!o.querySelector('.vt-today'), pills: [...o.querySelectorAll('.vt-tiles .ac-tile .pill')].map((x) => x.textContent.trim()),
        ask: o.querySelectorAll('[data-vtask], [data-vthelp]').length, tap: o.querySelectorAll('.vt-tiles .ac-tile[data-drill]').length,
        ptr: !!o.querySelector('[data-vtview="calc"]'), t: o.innerText.replace(/\s+/g, ' ') }; });
    const want = (VT.agents.find((a) => a.code === 'CB9101').today.tiles || []).map((t) => ({ pass: 'ON TRACK', watch: 'WATCH', focus: 'FOCUS', none: 'NO DATA', shown: 'NOT SCORED' })[t.status]);
    ok(!!L && L.today, 'the leader\'s view of a VT agent shows the agent\'s Today block above the card');
    ok(!!L && JSON.stringify(L.pills) === JSON.stringify(want), '…with the agent\'s own verdicts, tile for tile', L && L.pills.join(','));
    ok(!!L && L.ask === 0 && L.tap === 0 && !L.ptr, '…and no ask button, no drill-down tap, no commission link (they are the agent\'s)', L && JSON.stringify([L.ask, L.tap, L.ptr]));
    ok(!!L && !/you need about|Your last session|your daily target/.test(L.t) && /they need about|their daily target|Their last session/.test(L.t),
      '…worded about the agent ("they" / "their"), never "you"', L && L.t.slice(0, 260));
  }
  /* spec 088 R3/R4: the leader's My Team, Team Results and drill-down show the agent's own VT score, never the ladder's
     internal composite (it read 87 beside a card of 61,1), and the team card is the VT target, never "0 of 0" */
  { const own = VT.agents.find((a) => a.code === 'CB9101').rating;
    const S = await page.evaluate(() => {
      const keep = [D.nba, D.totals]; D.totals = { sales: 0, target: 0, pctT: null };
      const row = (cb, adj) => ({ cb, name: cb, campaign: 'VT', group: 'EXP - VT', nba: { lvl: 2, code: 'R6', label: 'Low Sales Achievement', reason: 'r', action: 'a' },
        composite: { adj, raw: adj, pen: 0 }, r2a: { fails: 0, tier: 'Tier 0' }, twoCheck: { status: 'Both Pass' }, stats: {}, driver: { key: 'talk', label: 'Ladder Driver', points: 4.7 } });
      D.nba = { updatedAt: '2026-11-24T06:00:00Z', period: { from: '2026-11-01', to: '2026-11-24' }, workDays: 17, agents: [row('CB9101', 12.3)] };
      const text = (h) => { const e = document.createElement('div'); e.innerHTML = h; return e.textContent.replace(/\s+/g, ' '); };
      const o = { one: teamScoreOf(D.nba.agents[0]), my: text(pageMyTeam()), res: text(pageTeamResults()) };
      D.nba = keep[0]; D.totals = keep[1]; return o; });
    ok(S.one === own.adj, 'the leader reads the VT card\'s score', S.one + ' vs ' + own.adj);
    ok(S.my.includes('Agent rating: ' + nf(own.adj, 0) + ' out of 100') && !/Ladder Driver/.test(S.my), 'My Team: "Agent rating" is that score and names that card\'s driver', S.my.slice(0, 500));
    { const w = VT.drivers.find((d) => d.k === own.weakest);
      ok(!!w && S.my.includes('most points available in ' + w.label) && S.res.includes(w.label), '…by the card\'s own name for it', w && w.label); }
    ok(S.res.includes(nf(own.adj, 0)) && !/Average composite/.test(S.res) && !/12,3/.test(S.res), 'Team Results: the same score in the list and in the average', S.res.slice(0, 400));
    const tl = VT.tlAgg.find((x) => x.tlCode === 'CB9190'), tg = tl.agents ? VT.agents.filter((a) => a.tlCode === 'CB9190' && a.target > 0) : [];
    const want = tg.reduce((n, a) => n + a.target * a.workingDays, 0);
    ok(want > 0 && !/Team target 0 of 0/.test(S.my) && S.my.includes(' of ' + nf(want, 0)), 'the team card is the VT target so far', want + ' | ' + S.my.slice(0, 200)); }
  await page.evaluate(() => document.getElementById('vtOv').remove());
  const navs = await page.evaluate(() => { VIEW = 'mtd_team'; render(); return [...document.querySelectorAll('[data-report]')].map((b) => b.textContent); });
  ok(['VT Month to date', 'VT Weekly', 'VT Daily'].every((x) => navs.includes(x)) && navs.includes('Month to date'), 'Reports: the VAS tabs AND VT Month to date / VT Weekly / VT Daily', navs.join(','));
  for (const [view, v] of [['vt_mtd_team', 'mtd'], ['vt_weekly_team', 'weekly'], ['vt_daily_team', 'daily']]) {
    await page.evaluate((x) => { VIEW = x; render(); }, view); await settle(page);
    const tb = await page.evaluate(() => { const t = document.querySelector('table.vt-rep'); if (!t) return null;
      const h = [...t.querySelectorAll('thead th')].map((x) => x.textContent); return { h, rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim())) }; });
    const team = VT.agents.filter((a) => a.tlCode === 'CB9190');
    ok(tb && tb.rows.length === team.length + 1 && tb.rows[tb.rows.length - 1][0] === 'Leader One total', view + ': the team\'s ' + team.length + ' agents + the team total', tb && tb.rows.map((r) => r[0]).join(','));
    const si = tb ? tb.h.indexOf('Sales') : -1, a1 = team.find((a) => a.code === 'CB9101');
    const w = v === 'mtd' ? a1.mtd : v === 'weekly' ? a1.weeks.filter((x) => x.from <= VT.period.asOf).slice(-1)[0] : (() => { const c = a1.days[a1.days.length - 1]; return Object.fromEntries(VT.dayCols.map((k, i) => [k, c[i]])); })();
    const ar = tb && tb.rows.find((r) => r[0] === 'Alpha Test');
    ok(ar && ar[si] === nf(w.sales, 0) && ar[tb.h.indexOf('Fitted')] === nf(w.fitted, 0), view + ': Alpha Test\'s sales and fitted are the digest\'s', ar && ar.join(' | '));
    if (v === 'mtd') ok(ar && ar[tb.h.indexOf('Cancelled')] === nf(w.cancelled, 0) && ar[tb.h.indexOf('Rating')] === nf(a1.rating.adj, 1) + ' · ' + a1.rating.band, 'mtd: Cancelled is the digest\'s count (a real 0, never "—" — derived cancellation), the rating column', ar && ar.join(' | '));
    ok(ar && tb.h.includes('Cancelled %') && ar[tb.h.indexOf('Cancelled %')] === nf(w.canRate * 100, 1) + '%', view + ': Cancelled % is the digest\'s cancelled ÷ sales', ar && ar.join(' | '));
    await page.evaluate(() => { window.XLSX.writeFile = () => {}; });
    await page.click('[data-vtexport]'); await settle(page);
    const ex = await page.evaluate(() => window.__vtLastExport);
    const label = { mtd: 'Month to date', weekly: 'Weekly', daily: 'Daily' }[v];
    ok(ex && ex.name.startsWith('TL VT ' + label + ' - Leader One - ') && ex.name.endsWith('.xlsx') && ex.sheets.length === 1, view + ': export "' + (ex && ex.name) + '" (TL VT <report> - <team> - <period>.xlsx), one sheet');
    ok(ex && tb && ex.sheets[0].aoa.length === tb.rows.length + 1 && ex.sheets[0].aoa.slice(1).every((row, i) => row[0] === tb.rows[i][0] && (typeof row[4] === 'number' ? nf(row[4], 0) : row[4]) === tb.rows[i][3]), view + ': the workbook rows are the screen\'s rows (agent, sales)');
    if (v === 'mtd') await page.screenshot({ path: path.join(SHOTS, 'vt-tl-view.png'), fullPage: true });
  }
  allErrs.push(...errs); await page.close(); }

head('B5 · the campaign manager');
{ const { page, errs } = await pageAs('cm');
  await page.waitForFunction(() => window.VTView && window.VTView.state().team, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { render(); }); await settle(page);
  const nav = await page.evaluate(() => [...document.querySelectorAll('.nav-item')].map((n) => n.textContent.trim()));
  ok(nav.some((x) => /Vehicle Tracking/.test(x)) && nav.some((x) => /Campaign$/.test(x)), 'the manager\'s nav: Vehicle Tracking beside the VAS campaign tabs', nav.join(','));
  await page.evaluate(() => { VIEW = 'cm_vt'; render(); }); await settle(page);
  const t = await txt(page);
  ok(/Cancellation rate/.test(t) && t.includes(nf(VT.floor.mtd.cancelled, 0) + ' cancelled') && !/Cancelled includes sales that dropped out of both daily files/.test(t) && !(await page.$('.vt-states')), 'the VT campaign view: a Cancellation rate tile beside its budget, and no grey list (spec 080)');
  ok(/In-play sales/.test(t) && t.includes(nf(VT.floor.mtd.sales, 0)) && /Sub-campaigns/.test(t) && /Digital/.test(t) && /Predictive/.test(t) && /Referral/.test(t) && /Lead sources/.test(t) && /Lead Gen \(group\)/.test(t), 'the VT campaign view: floor tiles, sub-campaigns, lead sources (Lead Gen group)', t.slice(0, 200));
  ok(/Unmatched sellers \(1\)/.test(t) && !/nobody on the list/i.test(t), 'unmatched sellers: the count, never the names');
  const rows = await page.evaluate(() => document.querySelectorAll('table.vt-rep tbody tr').length);
  ok(rows === VT.agents.length + VT.tlAgg.length + 2, 'every VT agent, each team total, unmatched and the floor total', rows);
  /* spec 076 US4: the manager opening a VT agent gets the same overlay a leader does */
  await page.evaluate(() => { const b = document.querySelector('table.vt-rep button[data-vtcb="CB9101"]'); if (b) b.click(); });
  await page.waitForFunction(() => { const o = document.getElementById('vtOv'); return o && o.querySelector('[data-vt="card"]'); }, null, { timeout: 15000 }).catch(() => {});
  { const m = await page.evaluate(() => { const o = document.getElementById('vtOv'); return o ? { tiles: !!o.querySelector('.vt-tiles'), card: !!o.querySelector('[data-vt="card"]'), ask: !!o.querySelector('[data-vthelp]'), help: /Your help requests/.test(o.innerText) } : null; });
    ok(m && m.tiles && m.card && !m.ask && !m.help, 'spec 076: the manager\'s overlay for a VT agent — Today tiles and the score, no help button, no help requests', JSON.stringify(m)); }
  await page.evaluate(() => { const o = document.getElementById('vtOv'); if (o) o.remove(); });
  await page.screenshot({ path: path.join(SHOTS, 'vt-cm-view.png'), fullPage: true });
  await page.evaluate(() => { VIEW = 'cm_vt_weekly'; render(); }); await settle(page);
  ok(await page.$('table.vt-rep[data-vtrep="weekly"]') !== null, 'the Weekly sub-tab renders');
  await page.evaluate(() => { VIEW = 'cm'; render(); }); await settle(page);
  ok(!(await page.$('table.vt-rep')) && /Sales this month so far/.test(await txt(page)), 'the VAS Campaign tab is the VAS one (its own tiles, no VT table)');
  allErrs.push(...errs); await page.close(); }

head('B6 · a VAS agent\'s page is unchanged by a VT digest');
async function vasHtml(vt) { publish({ vt }); const { page, errs } = await pageAs('vasAgent'); allErrs.push(...errs);
  const h = await page.evaluate(() => { VIEW = 'progress'; render(); const p = document.getElementById('root').innerHTML; VIEW = 'month'; render(); return p + '|' + document.getElementById('root').innerHTML; }); await page.close(); return h; }
const v0 = await vasHtml(false), v1 = await vasHtml(true);
ok(v0.length > 1000 && v0 === v1, 'Today and My Progress are identical with and without a VT digest (' + v0.length + ' chars)');
ok(/class="pg-score/.test(v0) && !/data-vt="card"/.test(v1), 'the VAS card is the VAS card (no VT card)');

head('B7 · page errors and screenshots');
ok(allErrs.length === 0, 'no page errors', [...new Set(allErrs)].slice(0, 3).join(' | '));
say('  screenshots: ' + ['vt-agent-card', 'vt-tl-view', 'vt-cm-view'].map((x) => path.join(SHOTS, x + '.png')).join(' · '));
await browser.close(); server.close();
console.error = err0; console.warn = warn0;
say(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
