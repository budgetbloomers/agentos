/**
 * rules.mjs — the rule-book constants and derivations the Worker and the tools share.
 *
 * ONE NUMBER, ONE VERDICT (specs/agent-view-consistency-plan.md, 2026-09-07). The R99 floor's
 * ex-VAT twin had drifted in three copies (PULSE, Ops, the agent page: 86,08 vs 86,0869), so an
 * agent exactly at the floor read "At target" in one row and "to go" in the next. Every
 * comparison an agent sees is now DECIDED here or in the PULSE engine and travels as a verdict;
 * the pages paint it. Nothing in agent/index.html or portal.mjs divides by VAT any more —
 * verify-rule-constants fails on the literal.
 */
import { cycleKeyOf, cycleRange } from './cycle.mjs';   // the business month (26th–25th), spec 071's VT fence
export const VAT = 1.15;                                   // mirror of specs/mtd_engine_rules.json vat_multiplier
export const DEFAULT_THRESHOLDS = { gwpFloor: 99, targetAch: 100 };   // NBA_THRESHOLDS: Check 1 floor (R incl), Check 2 line (%)

/** R99 incl → the cent Salesforce books ex VAT (86,08), never the raw quotient (86,0869). */
export function gwpFloorEx(floorIncl) {
  const f = floorIncl != null ? +floorIncl : DEFAULT_THRESHOLDS.gwpFloor;
  return Math.floor(f / VAT * 100) / 100;
}

/** thresholds as the pages receive them: the incl floor AND its floored ex-VAT twin. */
export function withFloorEx(th) {
  const t = Object.assign({}, DEFAULT_THRESHOLDS, th || {});
  t.gwpFloorEx = gwpFloorEx(t.gwpFloor);
  return t;
}

/** The two checks on every sale, decided once. row = a digest agent row (aveG ex VAT, pctT ratio). */
export function checksFor(row, th) {
  const t = withFloorEx(th);
  const aveG = row && row.aveG != null ? +row.aveG : null;
  const pct = row && row.pctT != null ? Math.round(+row.pctT * 10000) / 100 : null;
  const line = +t.targetAch;
  return {
    value: { aveG, floorEx: t.gwpFloorEx, floorIncl: +t.gwpFloor, pass: aveG != null ? aveG >= t.gwpFloorEx : null },
    volume: { pct, line, pass: pct != null ? pct >= line : null },
    basis: 'ex VAT vs ex VAT; floor floored to the cent Salesforce books',
  };
}

/* THE LIVE DIGEST AT MONTH ROLLOVER (2026-10-01). The live key is the current SAST month (3 Sep: an
   August browser overwrote September) — but on the 1st the new month has no data, and the fence froze
   agents on the last copy of the closed month ("1–29 September" on 1 October, the final day never shown).
   So the PREVIOUS month may write the live key while the key does not already hold the current month;
   nothing older ever; the current month always wins. periodFrom / liveFrom: 'YYYY-MM-DD' (liveFrom '' when
   nothing is live). Used by the Worker's 409, the republish tool, and mirrored in PULSE (liveDigestMonthOk). */
export function liveDigestAllowed(periodFrom, liveFrom, nowMs) {
  const m = String(periodFrom || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return false;
  const cur = new Date(nowMs + 2 * 3600000).toISOString().slice(0, 7);
  if (m === cur) return true;
  const d = new Date(cur + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
  const prev = d.toISOString().slice(0, 7);
  return m === prev && String(liveFrom || '').slice(0, 7) !== cur;
}

/* AN EMPTY MONTH NEVER REPLACES A NON-EMPTY ONE (spec 002-live-month-sync-coaching, contract C2, 2026-10-01).
   The live key now takes the CURRENT month even before its first data (an honest `empty:true` payload). The
   one thing that must never happen is that payload landing over the same month's real figures (a stale tab,
   the tool on an old state). payloadEmpty: the incoming payload says `empty:true`; liveFrom / liveEmpty: the
   period and the `empty` stamp the live pointer row carries ('' / undefined when nothing is live or the row
   predates the stamp — an unstamped row is treated as NOT empty, the safe side). true = refuse (409
   empty_over_data). Used by the Worker's POST /api/kv; the republish tool mirrors it. */
export function emptyOverData(payloadEmpty, periodFrom, liveFrom, liveEmpty) {
  if (payloadEmpty !== true) return false;
  const m = String(periodFrom || '').slice(0, 7), l = String(liveFrom || '').slice(0, 7);
  if (!m || m !== l) return false;
  return liveEmpty !== true;
}

/* HALF-LOADED FIGURES ARE NOT PUBLISHED (Spec Kit 086 R12, 2026-12-22). While the VAS store was being rebuilt, each upload
   published what little was loaded: agents on R7,700 read R0, then R4,500, then climbed back. A digest that covers fewer
   sales days of the SAME month than the live one is held and the live one stays. One day fewer is let through: a quiet
   Sunday's only sale can cancel. digestSalesDays: the days on which anybody on the digest sold. Asked by the Worker's
   POST /api/kv and by tools/digest-republish.mjs. */
export const PARTIAL_DAYS = 2;
export function digestSalesDays(body) {
  const days = new Set();
  for (const a of (body && Array.isArray(body.agents) ? body.agents : [])) for (const x of (a && Array.isArray(a.days) ? a.days : [])) if (x && x.d && x.s > 0) days.add(x.d);
  return days.size;
}
export function coversFewerDays(periodFrom, days, liveFrom, liveDays) {
  const m = String(periodFrom || '').slice(0, 7);
  return !!m && m === String(liveFrom || '').slice(0, 7) && Number.isFinite(liveDays) && liveDays - days >= PARTIAL_DAYS;
}

/* A SAVE THAT LOST MOST OF THE STORE (Spec Kit 086 R9). The 22 Dec overwrite kept 17% of it. Half, not the 70% first
   proposed: of 1,188 saves since 24 Sep, normal morning saves went as low as 65% of the one before. */
export const VAS_MIN_KEEP_SHARE = 0.5;

/* THE REFERRALS SNAPSHOT IS STAFF MATERIAL (spec 002, contract C3). GET /api/kv?key=referrals-latest carries
   every agent's referral counts; PULSE (staff) adopts it. Agents, team leaders and campaign managers must
   never read it — whatever management app a portal login also holds — and a wimpy-scoped session reaches
   nothing. Pure so the suite can pin it. */
/* An ALLOW-list (review L4): the staff roles app_users carries (migration-003: admin / exec / tl / qa / viewer — `tl` is the
   management Ops role, NOT the portal's team_leader). A role added later is closed here until somebody opens it on purpose. */
export const STAFF_ROLES = new Set(['admin', 'exec', 'tl', 'qa', 'viewer']);
const PORTAL_ONLY_ROLES = new Set(['agent', 'team_leader', 'campaign_manager']);
/** A normal password session. Any other scope (wimpy, referrals) is a narrow one and reaches nothing staff-only. */
export const isFullScope = (user) => !!user && (!user.scope || user.scope === 'full');

/* A /api/kv KEY IS A PLAIN NAME (Spec Kit 014, W1, 2026-10-07). The key becomes a Storage path (`raw/kv/<key>`) and the
   runtime normalises that URL: `zzz/../agent-digest` slipped past the digest guards (the guard pattern never matched it)
   and wrote the LIVE digest blob; a DELETE could remove objects outside raw/kv. So GET, POST and DELETE refuse anything
   but letters, digits and . _ : - (starting with a letter or digit, ≤ 200 long) and any '..' — before the key is used.
   Every key the apps, tools and probes use passes (agent-digest-range-…, cb-facts-*, help-contact:CB12 …). */
const KV_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
export const kvKeyValid = (key) => typeof key === 'string' && KV_KEY.test(key) && !key.includes('..');
export function referralsReadAllowed(user) {
  return isFullScope(user) && STAFF_ROLES.has(user.role);
}
/* WHO MAY READ A VT DIGEST THROUGH GET /api/kv (review M3, 2026-11-23). The raw digest carries floor.unmatched.names (Salesforce
   spellings of people not on the Agent List — staff material) and every VT agent's row; the portal routes slice it per session.
   Mirrors referralsReadAllowed (a full-scope session with a staff role from the allow-list — never agent / team_leader /
   campaign_manager, whatever management app they also hold) and narrows it: admin or exec, a staff account holding the VAS app
   with at least one page (every VT page lives there), or the Upload Station (the publisher's own compare-and-set read).
   Reads of every other key are untouched. */
export function vtDigestReadAllowed(user) {
  if (!referralsReadAllowed(user)) return false;
  if (user.role === 'admin' || user.role === 'exec' || canUpload(user)) return true;
  const apps = Array.isArray(user.apps) ? user.apps : [];
  const t = user.tabs && typeof user.tabs === 'object' ? user.tabs.vas : null;
  return apps.includes('vas') && (t === '*' || (Array.isArray(t) && t.length > 0));
}

/* WHO MAY WRITE THE DIGEST AND REFERRAL KEYS (review M1, 2026-10-01). POST/DELETE /api/kv was open to any session that
   gets past the portal lockdown — which a team leader or campaign manager who also holds a management app does. The
   live digest is every agent's page; referrals are every agent's counts. Portal roles and scoped sessions are refused
   for these keys whatever apps they hold; the staff roles keep writing exactly as before. Other keys are untouched.
   SPEC 006 (custom ranges): a range's digest (agent-digest-range-…, already covered) AND its two report keys
   (agent-reports-variance|leads-range-YYYY-MM-DD-YYYY-MM-DD) and the request queue (cm-range-requests) are staff-written
   only too — only the engine's publisher writes figures, and the Worker writes the queue itself, never through /api/kv. */
/* SPEC 071 (Phase E): the Vehicle Tracking digest — kv:vt-digest (live business month) and kv:vt-digest-cycle-YYYY-MM —
   is every VT agent's card, so it is staff-written only like the VAS digest. The whole vt-digest family is guarded; the
   fence (vtDigestFence below) refuses any vt-digest name that is not one of those two shapes. */
const GUARDED_KV = /^(agent-digest(-[a-z0-9-]+)?|vt-digest(-[a-z0-9-]+)?|agent-reports-(variance|leads)(-range-[0-9-]+)?|cm-range-requests|referrals-latest|referrals-sync-log)$/;
export const isGuardedKvKey = (key) => GUARDED_KV.test(String(key || ''));
/* KEYS ONLY THE WORKER WRITES (stability plan, 2026-10-26). health-alerts is the banner every admin reads; the cron writes
   it straight to the database. Through /api/kv any staff session could overwrite or clear it — fake or hide an outage. */
const SYSTEM_KV = /^(health-alerts|db-size-history)$/;
export const isSystemKvKey = (key) => SYSTEM_KV.test(String(key || ''));
/* THE VT DIGEST IS AN UPLOAD STATION WRITE (spec 071 Phase E security review H1, 2026-11-23). It decides who gets the VT card
   and every VT rating, so "any staff role" is too wide: writing or deleting any vt-digest* key needs canUpload (admin, or the
   VAS Upload Station 'data' / Ops 'uploads' tab, or '*'). Every other key keeps its rule byte for byte — the VAS digest's
   wider staff rule is a separate, known audit item. */
export function kvWriteAllowed(key, user) {
  if (!user) return false;
  if (isSystemKvKey(key)) return false;
  if (isVtDigestKey(key)) return canUpload(user);
  if (!isGuardedKvKey(key)) return true;
  return isFullScope(user) && !PORTAL_ONLY_ROLES.has(user.role);
}

/* THE UPLOAD STATION IS A GRANT THE SERVER CHECKS (stability plan, 2026-10-26: "check app permissions on the server").
   Until now the routes that load, replace or delete data only refused the portal roles, so EVERY other session — a viewer
   with three VAS tabs, HR with Ops' Workforce — could wipe every BI row, delete any stored file (the whole VAS state
   included) or publish an Agent List. The tab grants lived only in the browser (auth-gate.js allowedTabs).
   The rule is the browser's, read the same way: admin sees every tab; anyone else needs the app AND, in that app's tab
   list, '*' or one of its Upload Station pages — VAS 'data' (Upload Station), Ops 'uploads' / 'sess_uploads'. The people
   who upload today (nicholas, nick, the exec accounts with '*', ashton with vas:*) keep doing so unchanged. */
const UPLOAD_TABS = { vas: ['data'], ops: ['uploads', 'sess_uploads'] };
export function canUpload(user) {
  if (!isFullScope(user) || PORTAL_ONLY_ROLES.has(user.role)) return false;
  if (user.role === 'admin') return true;
  const apps = Array.isArray(user.apps) ? user.apps : [];
  const tabs = user.tabs && typeof user.tabs === 'object' ? user.tabs : {};
  return Object.entries(UPLOAD_TABS).some(([app, ids]) => {
    const t = Array.isArray(tabs[app]) ? tabs[app] : [];
    return apps.includes(app) && (t.includes('*') || ids.some((i) => t.includes(i)));
  });
}
/* WHO MAY READ THE VEHICLE TRACKING BOOK (24 Nov 2026). The three VT pages in VAS Analytics (vt_mtd / vt_weekly / vt_daily)
   paint VTEngine.model() over the book, the receipts and the roster — so READING those is what a VT page grant means, and
   it must not need the Upload Station: ryan and preshen (campaign managers who hold VAS) were granted the pages and every
   read answered 403. A full-scope session may read when it could upload anyway, or is admin / exec, or holds the VAS app
   with '*' or at least one VT page. Role is NOT the test here (a campaign manager who was deliberately given a VT page in
   VAS reads it); a portal-only account never has the VAS app, and a scoped session is refused first. Writing is unchanged:
   every upload step and the station's merge read still need canUpload. */
const VT_PAGE_TABS = ['vt_mtd', 'vt_weekly', 'vt_daily'];
export function vtReadAllowed(user) {
  if (!user || !isFullScope(user)) return false;
  if (canUpload(user) || user.role === 'admin' || user.role === 'exec') return true;
  const apps = Array.isArray(user.apps) ? user.apps : [];
  const t = user.tabs && typeof user.tabs === 'object' && Array.isArray(user.tabs.vas) ? user.tabs.vas : [];
  return apps.includes('vas') && (t.includes('*') || VT_PAGE_TABS.some((i) => t.includes(i)));
}

/* EMPTINESS IS DERIVED, NEVER TRUSTED (review M1). The `empty:true` flag decides whether a payload may be refused by the
   empty_over_data fence and what the pointer is stamped, so it cannot be the client's say-so. An agent-digest body:
   no agents → 'empty_digest'; flagged empty but an agent carries a figure (sales / gwpEx / pctT / act not null) →
   'bad_empty'; otherwise empty = every agent's four figures are null, whatever the flag says. A real 0 is a figure. */
const EMPTY_FIGURES = ['sales', 'gwpEx', 'pctT', 'act'];
export function digestEmptiness(body) {
  const agents = body && Array.isArray(body.agents) ? body.agents : [];
  if (!agents.length) return { error: 'empty_digest' };
  const hasFigures = agents.some((a) => a && EMPTY_FIGURES.some((k) => a[k] != null));
  if (body.empty === true && hasFigures) return { error: 'bad_empty' };
  return { empty: !hasFigures };
}

const HOUR = 3600000;
/** The day each source should reach right now (SAST): yesterday after 13:00, no Sunday; Saturday only for sources that dial. Mirror of expectedReach() in PULSE. */
export function expectedReachFor(nowMs, saturday = true) {
  const sast = new Date(nowMs + 2 * HOUR);
  const d = new Date(Date.UTC(sast.getUTCFullYear(), sast.getUTCMonth(), sast.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - (sast.getUTCHours() >= 13 ? 1 : 2));
  while (d.getUTCDay() === 0 || (!saturday && d.getUTCDay() === 6)) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/* ================= THE VEHICLE TRACKING DIGEST FENCE (spec 071, Phase E, FR-050) =================
   The VT digest is a BUSINESS MONTH (26th → 25th, keyed by the month it ends in — cycle.mjs is the one definition), so its
   fence is the VAS digest's fence moved onto that calendar, rule for rule:
     · the live key kv:vt-digest holds the CURRENT SAST business month — or the one just closed while the live key does not
       already hold the current one (the rollover grace); nothing older, nothing in the future;
     · a history key kv:vt-digest-cycle-YYYY-MM holds exactly that business month, never a future one;
     · the payload is the WHOLE business month (period.from = the 26th, period.to = the 25th) — never a slice;
     · an empty payload never replaces a non-empty one of the same business month (emptiness derived, never trusted).
   Pure: the Worker's POST /api/kv and tools/digest-republish.mjs both ask these. */
const VT_LIVE_KEY = 'vt-digest';
/* THE VT DIGEST'S SIZE CAP (review H2, 2026-11-23). A real business month is ~260 KB raw; 2 MB decoded is ~8x that. A body over
   it is refused at POST (plain or gzip — decided before it is unpacked past the line), its stored size is stamped on the pointer,
   and the Worker's reader never parses a stored digest over it (vt.mjs loadVtDigest): a multi-MB parse would spend the FREE
   plan's 10 ms of CPU on every overview that reads it, and that kill cannot be caught. */
export const VT_DIGEST_MAX = 2 * 1024 * 1024;
const vtCode = (v) => { const d = String(v == null ? '' : v).toUpperCase().replace(/[^0-9]/g, ''); return d ? 'CB' + String(parseInt(d, 10)) : ''; };
const VT_CYCLE_KEY = /^vt-digest-(cycle-\d{4}-(0[1-9]|1[0-2]))$/;
export const isVtDigestKey = (key) => /^vt-digest(-|$)/.test(String(key || ''));
export const vtCycleOfDay = (dayIso) => cycleKeyOf(dayIso);   // cycle.mjs is the one definition of the business month
const prevCycle = (key) => { const r = cycleRange(key); const d = new Date(r.from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return cycleKeyOf(d.toISOString().slice(0, 10)); };
const cycleDays = (key) => cycleRange(key);
/** may a payload of business month `periodKey` take the LIVE key, given what the live key holds (`liveKey`, '' = nothing)? */
export function liveVtDigestAllowed(periodKey, liveKey, nowMs) {
  if (!/^cycle-\d{4}-\d{2}$/.test(String(periodKey || ''))) return false;
  const cur = vtCycleOfDay(new Date(nowMs + 2 * 3600000).toISOString().slice(0, 10));
  if (periodKey === cur) return true;
  return periodKey === prevCycle(cur) && String(liveKey || '') !== cur;
}
/** emptiness DERIVED from the body: {error} | {empty:boolean, agents:n}. A VT digest says scorecard:'vt'; empty = no in-play sale
 *  anywhere. A payload is non-empty only with at least one agent row (review H2a): no agent rows is the engine's emptyCyclePayload
 *  (the rollover) — it carries no figure at all, so one that claims floor sales with no agent row is refused (empty_digest). */
export function vtDigestEmptiness(body) {
  if (!body || body.scorecard !== 'vt' || !Array.isArray(body.agents)) return { error: 'not_vt_digest' };
  const sold = (w) => !!(w && Number(w.sales) > 0);
  const n = body.agents.filter((a) => a && typeof a === 'object').length;
  if (!n) return sold(body.floor && body.floor.mtd) ? { error: 'empty_digest' } : { empty: true, agents: 0 };
  const hasFigures = sold(body.floor && body.floor.mtd) || body.agents.some((a) => a && sold(a.mtd));
  if (body.empty === true && hasFigures) return { error: 'bad_empty' };
  return { empty: !hasFigures, agents: n };
}
/** the whole fence for one POST: {status, error} to refuse, or {pointer} (what the pointer row is stamped with).
 *  live = the pointer row of the key being written ({period, empty} or null). Asked with the key's OWN pointer: the live key
 *  and each history key are separate rows, and "empty over data" is about the row being replaced.
 *  live may also carry {agents, asOf, updatedAt} (vtPointerView). opts.liveKey = the business month the LIVE key holds ('' =
 *  nothing; asked by the Worker for a closed month's history key); opts.tool = the republish tool's path (tools/digest-republish).
 *  SECURITY REVIEW FIXES (2026-11-23):
 *    · ORDER (M1): for the same business month, a payload older than the stored one — (period.asOf, updatedAt), compared in that
 *      order — is 409 newer_published. A stale tab rebuilds with a fresh updatedAt, but its book's as-at day is older; a retry
 *      carries its original updatedAt. The same (asOf, updatedAt) is the same digest again and passes (an idempotent resend).
 *      A pointer without the stamps (written before this fix) has nothing to compare and does not block.
 *    · A CLOSED MONTH'S HISTORY KEY (M1): through /api/kv it takes its own month while that month is current, or the month just
 *      closed while the live key does not hold the current one yet — the same rollover grace as the live key; nothing older.
 *      The republish tool (opts.tool) may refresh a closed month's "(final)" — the plan's path — still ordered, never empty.
 *    · NO AGENT ROWS (H2a): never on a history key; never over a same-month pointer that listed agents (a pointer with no agent
 *      count is read as "listed agents" — the safe side). */
export function vtDigestFence(key, body, live, nowMs, opts) {
  opts = opts || {};
  const k = String(key || '');
  const hist = VT_CYCLE_KEY.exec(k);
  if (k !== VT_LIVE_KEY && !hist) return { status: 400, error: 'bad_vt_key: the Vehicle Tracking digest is kv:vt-digest or kv:vt-digest-cycle-YYYY-MM' };
  const em = vtDigestEmptiness(body);
  if (em.error) return { status: 400, error: em.error };
  const p = (body && body.period) || {}, pk = String(p.key || '');
  if (!/^cycle-\d{4}-(0[1-9]|1[0-2])$/.test(pk)) return { status: 400, error: 'bad_period: a VT digest names its business month (period.key cycle-YYYY-MM)' };
  const days = cycleDays(pk);
  if (p.from !== days.from || p.to !== days.to) return { status: 409, error: 'not_whole_cycle: a VT digest is the whole business month ' + days.from + ' → ' + days.to + ', got ' + p.from + ' → ' + p.to };
  const cur = vtCycleOfDay(new Date(nowMs + 2 * 3600000).toISOString().slice(0, 10));
  if (pk > cur) return { status: 409, error: 'future_cycle: ' + pk + ' has not started (the current business month is ' + cur + ')' };
  if (hist && hist[1] !== pk) return { status: 409, error: 'wrong_cycle: ' + k + ' may only hold ' + hist[1] + ', got ' + pk };
  const liveKey = live && typeof live.period === 'string' ? live.period : '';
  if (!hist && !liveVtDigestAllowed(pk, liveKey, nowMs))
    return { status: 409, error: 'stale_cycle: the live Vehicle Tracking digest is the current business month (' + cur + ') — or the one just closed until ' + cur + ' publishes; got ' + pk + '. Publish it under kv:vt-digest-' + pk + ' instead.' };
  if (hist && em.agents === 0)
    return { status: 409, error: 'empty_history: ' + k + ' is a business month\'s final copy; a payload with no agent rows is never filed there.' };
  if (hist && pk !== cur && !opts.tool && !liveVtDigestAllowed(pk, String(opts.liveKey || ''), nowMs))
    return { status: 409, error: 'closed_cycle: ' + pk + ' is closed (the current business month ' + cur + ' is live); its final copy is refreshed only by the republish tool.' };
  /* A REVERT INVALIDATES WHAT WAS PUBLISHED BEFORE IT (30 Nov 2026, migration-075): figures built from a book that still held
     a now-reverted upload are not "newer" — they are wrong. The republish tool passes the latest revert time; a live copy
     built before it may be replaced by the corrected figures, even as at an earlier day or empty. The Worker never passes
     it, so a browser tab keeps the ordering rules; once the tool has written, they apply again. */
  const predatesRevert = !!(opts.revertedAt && live && live.updatedAt && String(live.updatedAt) < String(opts.revertedAt));
  const same = !!(live && liveKey === pk) && !predatesRevert;
  if (em.empty && same && live.empty !== true)
    return { status: 409, error: 'empty_over_data: ' + k + ' already holds ' + pk + ' figures; an empty payload never replaces them.' };
  if (em.agents === 0 && same && live.agents !== 0)
    return { status: 409, error: 'empty_over_data: ' + k + ' already lists ' + pk + '\'s agents; a payload with no agent rows never replaces it.' };
  const asOf = String(p.asOf || ''), upd = String((body && body.updatedAt) || '');
  if (same && (live.asOf || live.updatedAt)) {
    const la = String(live.asOf || ''), lu = String(live.updatedAt || '');
    if (asOf < la || (asOf === la && upd < lu))
      return { status: 409, error: 'newer_published: newer Vehicle Tracking figures are already published for ' + pk + ' (as at ' + (la || 'no day yet') + ', built ' + (lu || '?') + '); this copy (as at ' + (asOf || 'no day yet') + ', built ' + (upd || '?') + ') is older and was not stored. Re-read the page.' };
  }
  /* the live pointer carries the VT roster index: a VAS agent's overview decides "not a VT agent" from it, never reading the digest */
  const codes = hist ? null : [...new Set(body.agents.map((a) => vtCode(a && a.code)).filter(Boolean))];
  return { pointer: { period: pk, ...(em.empty ? { empty: true } : {}), kind: 'vt', agents: em.agents, asOf: asOf || null, updatedAt: upd || null, ...(codes ? { codes } : {}) } };
}
/** the fence's view of a stored pointer row's value: {period, empty, agents?, asOf, updatedAt}, or null (no row). A row written
 *  before the period stamp reads as "holding data" (period '', the safe side). One reading for the Worker and the republish tool. */
export function vtPointerView(v) {
  if (!v) return null;
  if (typeof v.period !== 'string') return { period: '', empty: false };
  return { period: v.period, empty: v.empty === true, ...(Number.isFinite(v.agents) ? { agents: v.agents } : {}),
    asOf: typeof v.asOf === 'string' ? v.asOf : '', updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : '' };
}
