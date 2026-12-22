/**
 * PERSISTENCE HEALTH — the server notices what did NOT arrive.
 *
 * Phase 2 and 4 of specs/save-reliability-plan.md. Born from the 28–31 Aug
 * incident: a CORS preflight refusal meant every PULSE save died inside the
 * browser, so no server log could ever have shown it — the requests never
 * arrived. The one thing the server COULD have seen, and didn't look at, was
 * the shape of what it was receiving: raw files landing in the upload archive
 * every day while neither dashboard's state blob moved. That comparison is
 * what this module makes, every cron tick.
 *
 * DESIGN RULES, in order of importance:
 *   · The sentinel derives from ACTIVITY, never a schedule. The floor does not
 *     upload on Sundays; "state must move daily" would cry wolf weekly and be
 *     muted within a month. Files-arriving-while-state-freezes can never
 *     legitimately happen.
 *   · An alert must CLEAR ITSELF the tick after the condition ends. An alert
 *     that needs a human to dismiss it trains humans to dismiss alerts.
 *   · Everything here is best-effort and wrapped by the caller: the health
 *     checks must never be the thing that breaks the cron they ride on.
 *
 * evaluateFreshness() is a PURE function of timestamps so the logic is
 * testable without a database — verify-store-freshness.mjs feeds it fixtures.
 * Everything around it is plumbing.
 */

const HOUR = 3600000;
/* EVERY TIME A PERSON READS IN AN ALERT IS SOUTH AFRICAN TIME (Nick, 2026-09-08: "it needs to be CAT south african time"). SAST is UTC+2 with no daylight saving; the `since` fields stay ISO — they are for the machine. */
const sast = (ms) => new Date(+ms + 2 * HOUR).toISOString().slice(0, 16).replace('T', ' ') + ' SAST';

/* THE DAY EACH SOURCE SHOULD REACH RIGHT NOW (never-stale plan, Phase 2). The daily drop lands
   by 13:00 SAST carrying yesterday; there is no Sunday data. Mirrors expectedReach() in PULSE. */
import { expectedReachFor } from './rules.mjs';
import { gatherVt, evaluateVtHealth } from './vt-health.mjs';   // spec 071 F3: the Vehicle Tracking checks (silent until migration 071 is applied)
export { expectedReachFor };                              // lives in rules.mjs since 2026-09-07 (one source); re-exported for the suites
const SATURDAY_SOURCES = new Set(['sales', 'calls']);
/* The Help Center's HighLevel location, read once: {ok, status, help, assist, error}. `help` and
   `assist` say whether each pipeline exists (both self-provision on first use, so a missing one
   is a warning, not an outage); a non-2xx or a timeout is the outage. */
export async function probeHelpCenter(env) {
  if (!env || !env.HL_HELP_API_KEY || !env.HL_HELP_LOCATION_ID) return { ok: false, status: 0, error: 'HL_HELP_API_KEY / HL_HELP_LOCATION_ID not set' };
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort('timeout'), 10000);
  try {
    const r = await fetch('https://services.leadconnectorhq.com/opportunities/pipelines?locationId=' + env.HL_HELP_LOCATION_ID,
      { headers: { Authorization: 'Bearer ' + env.HL_HELP_API_KEY, Version: '2021-07-28' }, signal: ctl.signal });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    if (!r.ok) return { ok: false, status: r.status, error: t.slice(0, 120) };
    const names = ((j && j.pipelines) || []).map((p) => p.name);
    return { ok: true, status: r.status, help: names.includes('Agent Help Center'), assist: names.includes('Campaign Assistance') };
  } catch (e) {
    return { ok: false, status: 0, error: ctl.signal.aborted ? 'no answer within 10s' : String(e && e.message || e).slice(0, 120) };
  } finally { clearTimeout(timer); }
}
const SAST_WORKING = (nowMs) => { const s = new Date(nowMs + 2 * HOUR); const h = s.getUTCHours(), w = s.getUTCDay(); return w >= 1 && w <= 5 && h >= 6 && h < 20; };
const REACH_LABEL = { sales: 'Sales (BI Active cases)', calls: 'Calls (ViciDial)', attendance: 'Attendance register', qa: 'QA evaluations' };
export const ALERTS_KEY = 'kv:health-alerts';
/* THE HEALTH BANNER HAS FOUR READERS (Nick, 2026-09-15: "all these notifications must only be sent to aarav, nicholas and
   barry"; 'nick' is Nicholas's second login). Moved here from index.mjs in spec 078 — the snooze route needs it too. */
export const HEALTH_RECIPIENTS = new Set(['aarav', 'nicholas', 'nick', 'barry']);
export const SNOOZES_KEY = 'kv:health-snoozes';   // spec 078: {"<alert id>": {by, at, until}} — shared by the health recipients
/* THE ALERT LIST (Spec Kit 078, 2026-12-07 — Aarav: "a lot of red alerts … persistent, break down each one"). The banner
   showed only the first alert and "(+N more)". Every alert now carries firstSeen (when it became active — `since` is
   sometimes a tag, never a clock to show) and snoozable (decided HERE, painted by the page). A recipient may snooze a
   ROUTINE alert until 23:59:59 SAST; an outage never. An id on neither list is not snoozable: a new alert stays loud
   until somebody decides otherwise. Snoozing changes what is PAINTED, never what is detected — the cron never reads it. */
export const SNOOZABLE = new Set(['source-stale', 'vt-upload-gap', 'vt-schedulers-stale', 'vt-budget-missing', 'referrals-slot-missed',
  'coaching-stale', 'coaching-incomplete', 'agent-digest-stale', 'digest-behind-store', 'vas-state-stale', 'cb-config-stale',
  'agent-list-review', 'vt-unmatched', 'wimpy-board', 'wimpy-hl-stuck', 'wimpy-hl-not-configured']);
export const NEVER_SNOOZE = new Set(['vas-save-refused', 'uploads-not-persisting', 'saves-failing', 'runner-silent', 'verification-failed',
  'agent-digest-wrong-month', 'agent-list-not-published', 'database-size', 'rake-stuck', 'scheduled-step-failing']);
export const isSnoozable = (id) => SNOOZABLE.has(id) && !NEVER_SNOOZE.has(id);
/** Carry each still-active alert's firstSeen from the previous stored list; a new (or returning) alert starts now. Pure. */
export function carryFirstSeen(prevAlerts, alerts, nowIso) {
  const seen = new Map((prevAlerts || []).filter((a) => a && a.id && a.firstSeen).map((a) => [a.id, a.firstSeen]));
  return (alerts || []).map((a) => ({ ...a, firstSeen: seen.get(a.id) || nowIso, snoozable: isSnoozable(a.id) }));
}
/** 23:59:59 SAST of the SAST day `atMs` falls in, as ISO (UTC). SAST is UTC+2, no DST. */
export function snoozeUntil(atMs) {
  const day = new Date(atMs + 2 * HOUR).toISOString().slice(0, 10);
  return new Date(Date.parse(day + 'T23:59:59.000Z') - 2 * HOUR).toISOString();
}
const liveSnoozes = (snoozes, nowMs) => Object.fromEntries(Object.entries(snoozes && typeof snoozes === 'object' ? snoozes : {})
  .filter(([id, v]) => v && isSnoozable(id) && Date.parse(v.until) > nowMs));
/** Attach {by, until} to every alert with an unexpired snooze; outage alerts are never snoozed. Pure. */
export function mergeSnoozes(alerts, snoozes, nowMs) {
  const live = liveSnoozes(snoozes, nowMs);
  return (alerts || []).map((a) => live[a.id] ? { ...a, snoozed: { by: live[a.id].by, until: live[a.id].until } } : a);
}
const parseSmall = (v) => { try { return v && typeof v.data === 'string' ? JSON.parse(v.data) : (v && typeof v === 'object' ? v : {}); } catch (e) { return {}; } };
/**
 * POST /api/health/snooze — {id} snoozes until SAST midnight, {id, undo:true} clears. Recipients only; `by` comes from the
 * session, never the body; compare-and-set on the row's updated_at; expired entries pruned on every write.
 * @returns {{status:number, body:object}}
 */
export async function snoozeRoute(DB, user, body, nowMs, recipients = HEALTH_RECIPIENTS) {
  const who = String((user && user.username) || '').toLowerCase();
  if (!recipients.has(who)) return { status: 403, body: { error: 'Not permitted.' } };
  const id = String((body && body.id) || '');
  if (!/^[a-z0-9-]{1,60}$/.test(id)) return { status: 400, body: { error: 'Which alert? (id missing or not an alert id)' } };
  if (!isSnoozable(id)) return { status: 409, body: { error: 'This alert cannot be snoozed: ' + (NEVER_SNOOZE.has(id)
    ? 'it means something is broken right now, so it stays until it is fixed.' : 'nobody has decided it is routine.') } };
  const rows = await DB.select(`rules?key=eq.${encodeURIComponent(SNOOZES_KEY)}&select=value,updated_at`);
  const row = rows && rows[0];
  const next = liveSnoozes(row ? parseSmall(row.value) : {}, nowMs);
  if (body.undo) delete next[id];
  else next[id] = { by: who, at: new Date(nowMs).toISOString(), until: snoozeUntil(nowMs) };
  const stamp = new Date(Math.max(nowMs, row ? Date.parse(row.updated_at) + 1 : 0)).toISOString();
  const value = { data: JSON.stringify(next) };
  if (!row) {
    try { await DB.insert('rules', [{ key: SNOOZES_KEY, value, updated_by: who, updated_at: stamp }], false); }
    catch (e) { const again = await DB.select(`rules?key=eq.${encodeURIComponent(SNOOZES_KEY)}&select=value`);
      return { status: 409, body: { error: 'changed', snoozes: liveSnoozes(again && again[0] ? parseSmall(again[0].value) : {}, nowMs) } }; }
    return { status: 200, body: { ok: true, snoozes: next } };
  }
  const won = await DB.updateReturning(`rules?key=eq.${encodeURIComponent(SNOOZES_KEY)}&updated_at=eq.${encodeURIComponent(row.updated_at)}`,
    { value, updated_by: who, updated_at: stamp });
  if (!won || !won.length) {
    const again = await DB.select(`rules?key=eq.${encodeURIComponent(SNOOZES_KEY)}&select=value`);
    return { status: 409, body: { error: 'changed', snoozes: liveSnoozes(again && again[0] ? parseSmall(again[0].value) : {}, nowMs) } };
  }
  return { status: 200, body: { ok: true, snoozes: next } };
}
export const SIZE_KEY = 'kv:db-size-history';   // one database-size sample per SAST day (stability plan, 2026-10-26)
const REFERRAL_SLOTS = [8, 14];                          // SAST hours the local tick pulls referrals (spec 002 C3)

/* THE WIMPY KITCHEN BOARD (2026-11-24 — 15 cards sat in "New Order" all day and 21 never left "Order Processing", and
   nobody was told). The Wimpy service reads its own HighLevel board (wimpy-service/src/wimpy-board.mjs — the key lives
   there) at two slots after ordering closes at 10:30; this Worker's ten-minute tick is the clock that asks, because
   Vercel Hobby runs a cron once a day and anywhere within the hour. A slot is asked for during the hour after it starts,
   Monday to Friday, until a result for it is recorded (kv:wimpy-board-status): at most one call per tick, six per slot. */
export const WIMPY_BOARD_KEY = 'kv:wimpy-board-status';
export const WIMPY_BOARD_SLOTS = [['10:45', 645], ['12:00', 720]];   // [label, SAST minute] — the service's BOARD_SLOTS, same order
const BOARD_WINDOW_MIN = 60;
const boardRank = (slot) => WIMPY_BOARD_SLOTS.findIndex(([l]) => l === slot);
function boardClock(now) {
  const d = new Date(now + 2 * HOUR);
  return { day: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() >= 1 && d.getUTCDay() <= 5 };
}
/** Pure: the slot to ask the Wimpy service for now, or null. "status" = the last kv:wimpy-board-status (or null). */
export function wimpyBoardSlotDue(now, status) {
  const c = boardClock(now);
  if (!c.weekday) return null;
  const doneRank = status && status.day === c.day ? boardRank(status.slot) : -1;
  for (let i = WIMPY_BOARD_SLOTS.length - 1; i >= 0; i--) {
    const [label, start] = WIMPY_BOARD_SLOTS[i];
    if (c.min < start) continue;
    if (c.min >= start + BOARD_WINDOW_MIN) return null;   // this slot's hour is over — a later slot is not due yet
    return doneRank >= i ? null : label;
  }
  return null;
}
/** Pure: the ONE wimpy-board alert for now (or null). "expected" = the Worker has the secret to ask (else no opinion). */
export function evaluateWimpyBoard(status, now, expected) {
  if (!expected) return null;
  const c = boardClock(now);
  if (!c.weekday) return null;
  const today = status && status.day === c.day ? status : null;
  let last = -1;                                                       // the latest slot that has started today
  WIMPY_BOARD_SLOTS.forEach(([, start], i) => { if (c.min >= start) last = i; });
  if (last < 0) return null;
  const doneRank = today ? boardRank(today.slot) : -1;
  const [lastLabel, lastStart] = WIMPY_BOARD_SLOTS[last];
  const since = c.day + 'T' + lastLabel + ':00+02:00';
  /* the latest slot is overdue and never recorded: the check could not run (the service unreachable from here) */
  if (doneRank < last && c.min >= lastStart + BOARD_WINDOW_MIN)
    return { id: 'wimpy-board', severity: 'warning', since,
      message: 'Could not read the Wimpy kitchen board: the ' + lastLabel + ' SAST check did not run (the Wimpy service did not answer the Worker). '
        + 'Look at the Wimpy Pipeline in HighLevel for cards still in New Order or Order Processing. Check WIMPY_CRON_SECRET on the Worker and the Wimpy service log.' };
  if (!today || doneRank < 0) return null;                             // nothing recorded today yet (or the latest slot is still within its hour)
  const label = today.slot, sinceDone = c.day + 'T' + label + ':00+02:00';
  if (!today.ok) return { id: 'wimpy-board', severity: 'warning', since: sinceDone,
    message: 'Could not read the Wimpy kitchen board for the ' + label + ' SAST check (' + String(today.error || 'no reason given').slice(0, 140)
      + '). Nothing is known about cards still waiting — look at the Wimpy Pipeline in HighLevel.' };
  const n = Number(today.count) || 0;
  if (!n) return null;                                                 // the board is clean: the alert clears
  const list = (Array.isArray(today.cards) ? today.cards : []).map((x) => (x.cb ? String(x.cb).toUpperCase() : 'CB not known') + ' (' + x.at + (x.stage ? ', ' + x.stage : '') + ')');
  const stages = (today.stages || []).join(' or ') || 'New Order';
  return { id: 'wimpy-board', severity: 'warning', since: sinceDone,
    message: 'Wimpy kitchen board, ' + label + ' SAST check: ' + n + ' of today\'s order card' + (n === 1 ? ' is' : 's are') + ' still in ' + stages + ' — '
      + list.join(', ') + (n > list.length ? ' and ' + (n - list.length) + ' more' : '') + (today.truncated ? ' (the board had more cards than were read)' : '')
      + '. Move them on in HighLevel (Wimpy Pipeline); the board loads the newest cards first, so scroll down for the older ones.' };
}
/** Ask the Wimpy service for one slot (one subrequest). → the status it answers, or null (logged). Never throws. */
export async function kickWimpyBoard(env, wimpyUrl, slot) {
  if (!env || !env.WIMPY_CRON_SECRET || !wimpyUrl) return null;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const r = await fetch(String(wimpyUrl).replace(/\/+$/, '') + '/api/wimpy/cron/board?slot=' + encodeURIComponent(slot),
      { headers: { Authorization: 'Bearer ' + env.WIMPY_CRON_SECRET }, signal: ctrl.signal });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.slot !== slot) { console.warn('[health] the Wimpy board check answered ' + r.status); return null; }
    return j;
  } catch (e) { console.warn('[health] the Wimpy board check could not be reached: ' + String((e && e.message) || e).slice(0, 120)); return null; }
  finally { clearTimeout(timer); }
}

/**
 * The sentinel itself. Pure: timestamps in, alerts out.
 *
 * @param {object} t  {manifestAt, vasAt, opsAt, staffLoginRecent, now} — ISO
 *                    strings (or null) and a boolean; now is epoch ms.
 * @returns {array}   alert objects {id, severity, message, since}
 */
/** How fast the database grows and when it reaches the 6 GB line, from kv:db-size-history ({d: 'YYYY-MM-DD' SAST, b: bytes},
 *  one sample a day). Uses the oldest sample of the last 14 days; null until two different days exist. Pure. */
const DB_CRITICAL = 6 * 1073741824;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dbForecast(history, nowBytes, nowMs) {
  const samples = (Array.isArray(history) ? history : []).filter((s) => s && /^\d{4}-\d{2}-\d{2}$/.test(String(s.d)) && Number.isFinite(Number(s.b)));
  const since = nowMs - 14 * 86400000;
  const base = samples.map((s) => ({ t: Date.parse(s.d + 'T12:00:00+02:00'), b: Number(s.b) })).filter((s) => s.t >= since && s.t < nowMs).sort((a, b) => a.t - b.t)[0];
  if (!base || !Number.isFinite(nowBytes)) return null;
  const days = (nowMs - base.t) / 86400000;
  if (days < 1) return null;
  const perDay = (nowBytes - base.b) / days;
  if (!(perDay > 0)) return { perDay, daysToCritical: null, criticalDate: null };
  const daysToCritical = nowBytes >= DB_CRITICAL ? 0 : (DB_CRITICAL - nowBytes) / perDay;
  const at = new Date(nowMs + daysToCritical * 86400000 + 2 * HOUR);
  return { perDay, daysToCritical, criticalDate: at.getUTCDate() + ' ' + MONTHS[at.getUTCMonth()] };
}

export function evaluateFreshness(t) {
  const ms = (iso) => (iso ? Date.parse(iso) : 0);
  const now = t.now || Date.now();
  const manifest = ms(t.manifestAt), vas = ms(t.vasAt), ops = ms(t.opsAt);
  const alerts = [];

  /* THE INCIDENT'S SIGNATURE: files archived, neither state saved within the
     hour after. This is exactly what ran unseen for four days. */
  if (manifest && manifest - vas > HOUR && manifest - ops > HOUR) {
    alerts.push({
      id: 'uploads-not-persisting', severity: 'critical',
      message: 'Uploads are being archived but NEITHER dashboard has saved its state since '
        + sast(Math.max(vas, ops))
        + ' — saves may be silently failing for everyone. Check the browser console on an open tab, and run verify-live-save.mjs --live.',
      since: new Date(manifest).toISOString(),
    });
  }

  /* A SAVE THAT HAD LOST MOST OF THE STORE WAS REFUSED (Spec Kit 086 R9): the data is safe, but that person's upload is not in
     it. Over once anybody saves again, or after a day. */
  const sr = t.shrinkRefused, srAt = sr ? ms(sr.at) : 0;
  if (srAt && srAt > vas && now - srAt < 24 * HOUR) {
    const mb = (b) => Math.round(b / 1048576) + ' MB';
    alerts.push({
      id: 'vas-save-refused', severity: 'critical',
      message: 'A VAS save by ' + sr.by + ' was refused at ' + sast(srAt) + ': it held ' + mb(sr.to) + ' against ' + mb(sr.from)
        + ' in the database. Nothing was lost, but their upload is not stored. They need to reload VAS, wait for it to load, and upload again.',
      since: new Date(srAt).toISOString(),
    });
  }
  /* HALF-LOADED FIGURES ARE BEING HELD (Spec Kit 086 R12). */
  if (t.digestHeld && ms(t.digestHeld.at)) {
    alerts.push({
      id: 'agent-digest-held', severity: 'warning',
      message: 'New figures cover only ' + t.digestHeld.days + ' sales days of the month and the live ones ' + t.digestHeld.live
        + ', so agents still see the live ones (held since ' + sast(ms(t.digestHeld.at)) + '). Finish the uploads. If the smaller figures are right, run tools/digest-republish.mjs --apply --allow-fewer-days.',
      since: new Date(ms(t.digestHeld.at)).toISOString(),
    });
  }

  /* ABSOLUTE BACKSTOP, gated on people actually being signed in: a store that
     has not moved in 26 hours on a working day. Catches a freeze that starts
     on a day with no uploads at all. */
  /* OPENED SINCE ITS LAST SAVE, AND STILL NOT SAVED (2026-09-04). When the Worker stamps
     app opens (t.opened = {vas, ops} from kv:app-opened), the question is asked per app:
     was THIS dashboard opened after it last saved, and is that save now over 26 hours
     old? A dashboard nobody opened is quiet — the old rule fired "AgentOS Analytics has
     not saved despite staff signing in" over a VAS-only day. Without stamps (older
     Workers, the unit fixtures) the staff-sign-in rule stands. */
  const opened = (t.opened && typeof t.opened === 'object') ? t.opened : null;
  const usedSince = (app, savedAt) => opened ? (ms(opened[app]) > savedAt) : !!t.staffLoginRecent;
  /* …AND SOMETHING ARRIVED THAT IT SHOULD HAVE STORED (review 2026-11-30). Opening a dashboard and changing nothing
     leaves nothing to save — "cb-config-stale" fired after a quiet weekend for a look at the figures. The alert's own words
     are "if anyone uploaded in that time": so it fires only when the upload manifest moved after that dashboard's last
     save. No manifest stamp (older Workers, the unit fixtures) keeps the old rule. Every time is SAST (the open time was
     printed in UTC beside a SAST save time). */
  const uploadedSince = (savedAt) => !manifest || manifest > savedAt;
  const openedAt = (app) => (opened && ms(opened[app]) ? sast(ms(opened[app])) : String((opened && opened[app]) || '').slice(0, 16).replace('T', ' '));
  if (vas && now - vas > 26 * HOUR && usedSince('vas', vas) && uploadedSince(vas)) {
    alerts.push({
      id: 'vas-state-stale', severity: 'warning',
      message: 'PULSE has not saved its state since ' + sast(vas)
        + (opened ? ' although it was opened at ' + openedAt('vas') : ' despite staff signing in since')
        + (manifest ? ' and files were uploaded at ' + sast(manifest) : '')
        + ' — if anyone uploaded in that time, their work is not stored.',
      since: new Date(vas).toISOString(),
    });
  }
  if (ops && now - ops > 26 * HOUR && usedSince('ops', ops) && uploadedSince(ops)) {
    alerts.push({
      id: 'cb-config-stale', severity: 'warning',
      message: 'AgentOS Analytics has not saved its config since ' + sast(ops)
        + (opened ? ' although it was opened at ' + openedAt('ops') : ' despite staff signing in since')
        + (manifest ? ' and files were uploaded at ' + sast(manifest) : '')
        + '.',
      since: new Date(ops).toISOString(),
    });
  }
  /* THE AGENT DIGEST MUST BE THIS MONTH AND RECENT (audit, 2026-09-03). On 3 September
     every agent read August for hours because a VAS browser on a past month republished
     it; and the digest only moves while a VAS tab is open at all. Both are now visible:
     the wrong month is critical, a digest older than a day with staff signed in is a
     warning. `digestMonth` is the payload's own period month, `curMonth` the SAST month. */
  /* ROLLOVER GRACE (2026-10-01, rules.mjs liveDigestAllowed): the month just closed IS the right live digest
     until the new month has a day of data to show — until the day sources should have reached
     (expectedReachFor) falls inside the current month. Before that it is the correct state, not an alert. */
  const prevOf = (m) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
  const closedMonthInGrace = !!(t.digestMonth && t.curMonth && /^\d{4}-\d{2}$/.test(t.curMonth)
    && t.digestMonth === prevOf(t.curMonth) && expectedReachFor(now).slice(0, 7) !== t.curMonth);
  if (t.digestMonth && t.curMonth && t.digestMonth !== t.curMonth && !closedMonthInGrace) {
    alerts.push({
      id: 'agent-digest-wrong-month', severity: 'critical',
      message: 'The live agent digest is for ' + t.digestMonth + ' but the month is ' + t.curMonth
        + ' — every agent, team leader and campaign manager is reading last month. Run tools/digest-republish.mjs --apply.',
      since: t.digestAt || new Date(now).toISOString(),
    });
  }
  const dg = ms(t.digestAt);
  if (t.staffLoginRecent && dg && now - dg > 26 * HOUR) {
    alerts.push({
      id: 'agent-digest-stale', severity: 'warning',
      message: 'The agent digest was last published ' + sast(dg)
        + ' — nothing has republished it since (no VAS tab open?). Agents are reading yesterday. Run tools/digest-republish.mjs --apply.',
      since: new Date(dg).toISOString(),
    });
  }
  /* THE LIST, THE LOGINS AND THE CAMPAIGNS MUST AGREE (Nick, 2026-09-03: "so this never
     happens again"). agent_list_integrity is the database's own sentence-checks — list vs
     logins vs campaigns vs the roster of record. Any failing row means a person or a
     campaign the list names is missing, or one it dropped is still here. Critical when
     accounts, campaigns or the record disagree; a warning when a leader has no login (a
     human has to supply the CB number). `since` is fixed so a persisting condition is
     written once, not every tick. */
  /* SAVES THE CLIENTS REPORTED AS FAILED (2026-09-07). Three or more in an hour is a
     dashboard that cannot store what it holds — critical, and the alert names the keys
     and statuses so the reason is readable without asking anyone what the toast said. */
  const sf = Array.isArray(t.saveFailures) ? t.saveFailures : [];
  if (sf.length >= 3) {
    const by = {};
    for (const r of sf) { const k = (r.app || '?') + ' ' + (r.key || '?') + ' → ' + String(r.status || '?').slice(0, 60); by[k] = (by[k] || 0) + 1; }
    const oldest = sf.map((r) => Date.parse(r.at) || now).reduce((a, b) => Math.min(a, b), now);
    alerts.push({
      id: 'saves-failing', severity: 'critical',
      message: sf.length + ' cloud saves failed in the last hour, reported by the dashboards themselves: '
        + Object.entries(by).map(([k, n]) => k + (n > 1 ? ' ×' + n : '')).join('; ')
        + '. The data is queued in those tabs and retrying; see the save_failures table for the full reasons.',
      since: new Date(oldest).toISOString(),
    });
  }
  /* OPS MUST FOLLOW THE UPLOADS (never-stale plan, Phase 0, 2026-09-07). Ops ingests only
     when a tab is open and its relay's saves land; on 4–7 Sep nobody's did, and the Ops
     dashboard sat five days behind the archive with nothing on screen to say so. The
     manifest is the record of what was uploaded; the newest Ops fact store is the record of
     what Ops took. Thirty minutes apart, with uploads newer, is the gap — named in hours. */
  /* RETIRED 2026-09-18 — Nick: "stop this red banner, I don't want to see this anymore". With
     GitHub Actions off there is no runner to relay Ops between opens, so this was critical every
     morning until somebody happened to open Ops — and Ops relays itself within three minutes of
     being opened, so the banner asked the VAS reader to do something that happens by itself.
     The gap is still measured (opsFactsAt travels in the blob) for anyone who wants to look;
     it is no longer an alert. */
  /* THE RELAY SAYS IT RAN, NO STORE MOVED (2026-09-21). Not the retired banner: that fired whenever
     nobody had opened Ops. This fires only when the relay itself REPORTED a run after the newest
     upload and still no Ops fact store has been saved since two hours before that upload — the
     20–21 Sep signature (browser closed mid-loop on wire silence, audit "passed", seven files never
     decided, four stores three days stale, Courtesy's 17 Sep attendance one row). A warning, not a
     banner: the tick retries every 15 minutes and the fix is in the tool, not on the floor. */
  /* THE HELP CENTER ANSWERS (Nick, 2026-09-21). The probe above fails → every "Ask my team
     leader" and every "Ask the campaign manager" is a 502 right now; a missing pipeline only
     means the next request will re-create it. */
  if (t.helpCenter && !t.helpCenter.ok) {
    alerts.push({ id: 'help-center-unreachable', severity: 'critical',
      message: 'HighLevel is refusing the Help Center (' + (t.helpCenter.status ? 'HTTP ' + t.helpCenter.status + ': ' : '') + String(t.helpCenter.error || '').slice(0, 100)
        + ') — agents asking their team leader and team leaders asking the campaign manager get an error until this clears. Check the HL_HELP_API_KEY secret and the location in HighLevel.',
      since: 'help-center' });   // a TAG, not now (spec 078): a timestamp of now rewrote kv:health-alerts every tick; firstSeen carries the time
  } else if (t.helpCenter && t.helpCenter.ok && (!t.helpCenter.help || !t.helpCenter.assist)) {
    alerts.push({ id: 'help-center-pipeline-missing', severity: 'warning',
      message: 'The HighLevel location is missing the ' + [!t.helpCenter.help && '"Agent Help Center"', !t.helpCenter.assist && '"Campaign Assistance"'].filter(Boolean).join(' and ')
        + ' pipeline — the next request re-creates it, but any open requests it held are gone from the dashboards.',
      since: 'help-center' });
  }
  { const relay = t.jobs && t.jobs.steps && t.jobs.steps['ops-relay'];
    const relayAt = ms(relay && relay.ranAt), facts = ms(t.opsFactsAt);
    if (manifest && relayAt > manifest && facts && manifest - facts > 2 * HOUR && now - manifest > 2 * HOUR) {
      alerts.push({ id: 'ops-relay-no-store-moved', severity: 'warning',
        message: 'The Ops relay reported a run at ' + sast(relayAt) + ' but no Ops fact store has been saved since '
          + sast(facts) + ', while files were uploaded up to ' + sast(manifest)
          + ' — Ops is showing older figures than VAS. Run node tools/ops-relay.mjs --wait 540 and read its DEADLINE/FAILED lines.',
        since: new Date(manifest).toISOString() });
    } }
  /* THE DIGEST MUST FOLLOW THE STATE (same plan). PULSE saved — an upload landed or a rule
     changed — but the live agent digest did not republish within the half hour, so every
     agent, team leader and campaign manager is reading the state before the save. */
  const digestAt = ms(t.digestAt);
  if (vas && digestAt && vas - digestAt > 30 * 60000) {
    alerts.push({
      id: 'digest-behind-store', severity: 'warning',
      message: 'VAS Analytics saved at ' + sast(vas) + ' but the live agent digest was last published '
        + sast(digestAt) + ' — agents are reading the state before that save. Run tools/digest-republish.mjs --apply.',
      since: new Date(vas).toISOString(),
    });
  }
  /* THE SCHEDULED RUNNER (never-stale plan, Phase 1). Every step it runs writes kv:jobs-status.
     Never written = it has never run — say what unblocks it. Silent for 45 min in working hours
     = the scheduler itself has stopped. A verify step that failed in the last day = the nightly
     proof is red. `jobs` undefined = unreadable = no opinion; null = the row does not exist. */
  /* THERE IS NO SCHEDULED RUNNER TO BE SILENT (2026-09-16). GitHub Actions is off (billing; Nick will
     not pay) and the pipeline runs without one: in-page Rake, Worker-cron coaching, PULSE's own digest
     push, Ops relaying on open, the laptop tick when it is on. A "runner silent" banner would now be
     red every working day and say nothing anyone can act on. What still matters is said elsewhere:
     source-stale (the data itself is behind) and verification-failed (a proof went red). The two
     runner alerts return only when GITHUB_RUNNER=on is set on the Worker. */
  const runnerExpected = t.runnerExpected === true;
  if (runnerExpected && t.jobs === null) {
    alerts.push({ id: 'runner-never-ran', severity: 'warning',
      message: 'The scheduled runner has never reported. Digests, the Ops relay, the lake and coaching refresh only while somebody has a tab open or runs a tool. Add the three Supabase secrets on GitHub (specs/never-stale-data-plan.md, Phase 1) and it takes over.',
      since: 'plan' });
  } else if (t.jobs && t.jobs.steps) {
    const steps = Object.entries(t.jobs.steps);
    const newest = steps.map(([, v]) => ms(v.ranAt)).reduce((a, b) => Math.max(a, b), 0);
    if (runnerExpected && newest && SAST_WORKING(now) && now - newest > 45 * 60000) {
      alerts.push({ id: 'runner-silent', severity: 'critical',
        message: 'The scheduled runner has not reported since ' + sast(newest) + ' — nothing is republishing or relaying'
          + (t.jobs.lastRunner ? ' (the last tick came from ' + t.jobs.lastRunner + '; the local fallback on Aarav\'s machine takes over within 15 minutes when it is on)' : '') + '.'
          + (t.kick && t.kick.at ? ' The Worker asked GitHub to run it at ' + sast(Date.parse(t.kick.at)).slice(11) + ' (HTTP ' + t.kick.http + ')'
            + (t.kick.last_run && t.kick.last_run.conclusion !== 'success'
              ? '. GitHub says of run #' + t.kick.last_run.number + ': "' + (t.kick.last_run.reason || t.kick.last_run.conclusion) + '"'
                + (/payments|spending limit|billing/i.test(t.kick.last_run.reason || '') ? ' — a GitHub billing setting on the repository owner\'s account; nothing in the code can fix it.' : '.')
              : (t.kick.http === 204 ? '; if this stays red the run itself is failing — read its log.' : ' — the ask was refused; check GH_DISPATCH_TOKEN.')) : ' GitHub drops scheduled runs under load; the Worker re-asks for the tick by itself once the GH_DISPATCH_TOKEN secret is set on the Worker (cd worker && npx wrangler secret put GH_DISPATCH_TOKEN).'),
        since: new Date(newest).toISOString() });
    }
    const red = steps.filter(([k, v]) => /^verify/.test(k) && v.ok === false && now - ms(v.ranAt) < 24 * HOUR);
    if (red.length) {
      alerts.push({ id: 'verification-failed', severity: 'critical',
        message: 'The nightly verification is red: ' + red.map(([k, v]) => k + (v.note ? ' (' + String(v.note).slice(0, 80) + ')' : '')).join('; ') + '. A figure on screen may be wrong — read the run log before trusting today.',
        since: new Date(Math.min(...red.map(([, v]) => ms(v.ranAt)))).toISOString() });
    }
    /* ANY STEP THAT KEEPS FAILING IS SAID OUT LOUD (stability plan, 2026-10-26). Only verify* steps used to raise an alert,
       so the lake loader failing on every tick from 12 Oct to 26 Oct ("password authentication failed") was seen by nobody
       for two weeks while dialler calls and closed cases stopped at 10 Oct. A step failing 3 times running (job-status
       withStep counts them) or for 2 hours is an alert; a wrong database password says exactly where the fix goes. */
    const stuck = steps.filter(([k, v]) => !/^verify/.test(k) && v && v.ok === false && now - ms(v.ranAt) < 24 * HOUR
      && ((Number(v.fails) || 1) >= 3 || (v.failingSince && now - ms(v.failingSince) >= 2 * HOUR)));
    if (stuck.length) {
      const cred = stuck.some(([, v]) => /password authentication failed|28P01/i.test(String(v.note || '')));
      const startAt = Math.min(...stuck.map(([, v]) => ms(v.failingSince || v.ranAt)));
      alerts.push({ id: 'scheduled-step-failing', severity: cred || stuck.some(([k]) => /rake|lake/.test(k)) ? 'critical' : 'warning',
        message: 'A scheduled step keeps failing: ' + stuck.map(([k, v]) => k + ' (' + (Number(v.fails) || 1) + ' in a row since ' + sast(ms(v.failingSince || v.ranAt))
          + (v.note ? ' — ' + String(v.note).slice(0, 90) : '') + ')').join('; ') + '.'
          + (cred ? ' The database password the tools use is wrong or was changed: put the current one in SUPABASE_DB_URL in agentos/supabase.env on the machine that runs the tick (and in the GitHub secret), and the next tick catches up.'
            : ' Read reports/tick-local.log on the machine that runs the tick.'),
        since: new Date(startAt).toISOString() });
    }
  }
  /* SOURCES MUST REACH THE DAY THEY ARE DUE (never-stale plan, Phase 2). The digest carries the
     last day each source covers; the cadence table names who owns each drop. A source a day
     short at 15:00 is a missed upload with a name on it, not a mystery on Monday. */
  if (t.reach && typeof t.reach === 'object') {
    const cad = Object.fromEntries((Array.isArray(t.cadence) ? t.cadence : []).map((c) => [c.source, c]));
    const expFor = (k) => expectedReachFor(now, cad[k] && cad[k].saturday != null ? !!cad[k].saturday : SATURDAY_SOURCES.has(k));
    const late = [];
    for (const k of ['sales', 'calls', 'attendance', 'qa']) {
      const r = t.reach[k]; if (!r) continue;
      const exp = expFor(k);
      const days = Math.round((Date.parse(exp) - Date.parse(r)) / 86400000);
      if (days >= 1) late.push({ k, r, exp, days, owner: (cad[k] && cad[k].owner) || '' });
    }
    if (late.length) {
      alerts.push({ id: 'source-stale', severity: late.some((x) => x.days >= 2) ? 'critical' : 'warning',
        message: 'Data is behind where it should be: '
          + late.map((x) => (REACH_LABEL[x.k] || x.k) + ' reaches ' + x.r + ', expected ' + x.exp + ' (' + x.days + 'd short' + (x.owner ? ', owner ' + x.owner : '') + ')').join('; ')
          + '. Upload the missing day in either Upload Station.',
        since: late.map((x) => x.exp).sort()[0] });
    }
  }
  const integ = Array.isArray(t.integrity) ? t.integrity.filter((r) => r && r.failures > 0) : [];
  if (integ.length) {
    alerts.push({
      id: 'agent-list-out-of-sync', severity: integ.some((r) => r.severity === 'critical') ? 'critical' : 'warning',
      message: 'The Agent List, the logins and the campaigns disagree: '
        + integ.map((r) => r.check_name + ' (' + r.failures + (r.detail ? ': ' + r.detail : '') + ')').join('; ')
        + '. Re-upload the latest Agent List in either Upload Station; if it persists, run tools/dry-run-provision.mjs.',
      since: 'list',
    });
  }
  /* THE RAKE (Data Rake, Phase 1). A large file received but not picked up within an hour, a file that
     failed three times, or a message in the dead-letter queue is an alert — the station said
     "received", so somebody is waiting for those rows. */
  /* AN AGENT LIST UPLOADED BUT NOT PUBLISHED (2026-09-15). Five daily uploads (10–14 Sep) were
     refused by the publish — a legacy sheet duplicated a CB — and the only sign was a 20-second
     toast in the uploader's tab; the integrity view stayed green because everything downstream
     agreed with an 8 Sep record. Two signals, either raises: the newest Agent List in the archive
     is older than the roster of record's own upload stamp by more than the grace, or the Worker
     recorded a refusal since the last accepted publish (kv:roster-refused). The message names
     the reason, so the fix is on the sheet, not in a log. */
  if (t.roster) {
    const r = t.roster; const GRACE = 90 * 60000;
    const sast = (m) => new Date(m + 2 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' SAST';
    const newest = ms(r.newestListAt), published = ms(r.recordUploadedAt);
    const refused = r.refused && r.refused.at ? r.refused : null;
    const unpublished = newest && (!published || newest - published > GRACE) && now - newest > GRACE;
    if (refused || unpublished) {
      const why = refused ? ('The last publish was REFUSED' + (refused.stage ? ' at the ' + refused.stage + ' stage' : '')
          + (refused.file ? ' ("' + refused.file + '"' + (refused.actor ? ', uploaded by ' + refused.actor : '') + ')' : '')
          + ': ' + (refused.errors && refused.errors.length ? refused.errors.join('; ') : (refused.detail || 'no reason given')) + '.')
        : ('An Agent List archived at ' + sast(newest) + ' has not been published; the roster of record is still the list uploaded at ' + (published ? sast(published) : '(never)') + '.');
      alerts.push({ id: 'agent-list-not-published', severity: 'critical',
        message: 'The Agent List is NOT coming through: ' + why + ' Every login, campaign and team view is still on the previous list. Fix the sheet and upload it again in the Upload Station.',
        since: (refused && refused.at) || r.newestListAt });
    }
  }
  if (t.rake) {
    const k = t.rake; const bits = [];
    if (k.received_stuck > 0) bits.push(k.received_stuck + ' file' + (k.received_stuck === 1 ? '' : 's') + ' received over an hour ago and not picked up');
    if (k.loading_stalled > 0) bits.push(k.loading_stalled + ' load' + (k.loading_stalled === 1 ? '' : 's') + ' stopped halfway over 30 minutes ago (' + (k.stalled_names || []).slice(0, 3).join(', ') + ') — open the Upload Station in VAS and it reloads itself, or press "Load from here"');
    if (k.failed_24h > 0) bits.push(k.failed_24h + ' failed in the last day (' + (k.failed_names || []).slice(0, 3).join(', ') + ')');
    if (k.dlq_depth > 0) bits.push(k.dlq_depth + ' in the dead-letter queue');
    if (bits.length) alerts.push({ id: 'rake-stuck', severity: k.received_stuck > 0 || k.loading_stalled > 0 || k.dlq_depth > 0 ? 'critical' : 'warning',
      message: 'Large-file uploads need attention: ' + bits.join('; ') + '. Upload Station → Large files shows each one with its reason.', since: 'rake' });
  }
  /* A PUBLISH THAT REMOVED MANY PEOPLE OR A CAMPAIGN — published, and questioned for three days.
     The list wins (Nick: "I will always be changing the list"); this only asks a person to look. */
  /* OFF (Nick, 2026-09-18: "needs to stop now it is alarming"). A list that removes people is the list doing its job;
     the removal note stays on the record (kv:roster-current.review) for anyone who asks, and the Upload Station
     slot still shows the count. No banner. */
  if (false && t.roster && t.roster.review && t.roster.review.at && now - Date.parse(t.roster.review.at) < 72 * HOUR) {
    const v = t.roster.review;
    const who = (v.removed || []).slice(0, 8).map((a) => (a.name || a.code) + (a.tl ? ' (' + a.tl + ')' : '')).join(', ') + ((v.removed_n || 0) > 8 ? ' +' + (v.removed_n - 8) + ' more' : '');
    alerts.push({ id: 'agent-list-review', severity: 'warning',
      message: 'The Agent List published ' + (v.as_of ? 'as of ' + v.as_of : sast(Date.parse(v.at))) + (v.file ? ' ("' + v.file + '")' : '') + ' removed '
        + ((v.removed_n || 0) ? (v.removed_n + ' agent' + (v.removed_n === 1 ? '' : 's') + ': ' + who) : '')
        + ((v.campaigns_gone || []).length ? ((v.removed_n ? '; and ' : '') + 'the whole ' + v.campaigns_gone.join(', ') + ' campaign' + (v.campaigns_gone.length === 1 ? '' : 's')) : '')
        + '. Their days up to that list still count; if any of them should still be on the list, upload the corrected list.',
      since: v.at });
  }
  /* THE DISK (migration-041). 15 Sep: the database filled the disk and Postgres restarted with no
     warning anywhere. Warn at 4 GB, critical at 6 GB of an 8 GB disk; a table carrying more than
     two million dead tuples is the September open-cases partition all over again. */
  /* A SIZE CHECK THAT CANNOT BE READ IS NOT A HEALTHY DISK (stability plan, 2026-10-26): it used to turn into "no opinion",
     so the alert vanished exactly when the database was least able to answer. */
  if (t.dbUnreadable) alerts.push({ id: 'database-health-unreadable', severity: 'warning',
    message: 'The database size check could not be read, so a filling disk would go unseen. Check that db_health() still answers for the service key.', since: 'db' });
  /* SAY WHAT IS FILLING IT, HOW FAST, AND WHAT FIXES IT (stability plan, 2026-10-26). The old text told people to run VACUUM,
     which frees nothing when the bytes are live rows — on 26 Oct the 4.66 GB was the daily Open Cases copies (~490k rows each,
     ~14M rows). The alert now carries the growth per day and the date the 6 GB line is reached (from kv:db-size-history, one
     sample a day), names VACUUM only when dead rows are the cause, and also fires early when that date is under 3 weeks away. */
  if (t.db && t.db.db_bytes != null) {
    const GB = 1073741824;
    const gb = (n) => (n / GB).toFixed(2) + ' GB', mb = (n) => Math.round(n / 1048576) + ' MB';
    const f = dbForecast(t.dbHistory, t.db.db_bytes, now);
    const wal = t.db.wal_bytes != null && t.db.wal_bytes >= GB;
    const heavy = (t.db.dead_heavy || []).filter((x) => x && x.dead >= 2000000);
    const soon = !!(f && f.daysToCritical != null && f.daysToCritical <= 21);
    if (t.db.db_bytes >= 4 * GB || wal || heavy.length || soon) {
      const parts = ['The database is ' + gb(t.db.db_bytes) + ' of its 8 GB disk'
        + (f && f.perDay > 0 ? ', growing about ' + mb(f.perDay) + ' a day' : '')
        + (f && f.criticalDate ? (t.db.db_bytes >= 6 * GB ? '' : ' — at this rate it reaches the 6 GB danger line around ' + f.criticalDate) : '') + '.'];
      if (wal) parts.push('The write-ahead log is ' + gb(t.db.wal_bytes) + '.');
      if (heavy.length) parts.push(heavy.map((x) => x.table + ' carries ' + Math.round(x.dead / 1e6) + 'M dead rows').join(', ') + ' — run VACUUM (ANALYZE) on it; the weekly vacuum is Sunday 03:30 SAST.');
      else parts.push('This is live data, not waste, so VACUUM will not free it. The biggest grower is the daily Open Cases copy: apply the Open Cases retention in the stability plan (store agent rows only, archive old days, then drop them).');
      alerts.push({ id: 'database-size', severity: t.db.db_bytes >= 6 * GB || (f && f.daysToCritical != null && f.daysToCritical <= 7) ? 'critical' : 'warning',
        message: parts.join(' '), since: 'db' });
    }
  }
  /* THE COACHING HUB COPY IS REFRESHING (spec 001-cm-view-signoff, R7, 2026-10-01). kv:coaching sat on
     21 September for ten days because every refresh wave died on the Free plan's subrequest cap and the only
     trace was a console.warn — nobody was told, and the team leaders' coaching page, the campaign manager's and
     the agents' cards all read old sessions. `coachingAt` is kv:coaching's own fetchedAt, read from the rules ROW
     (never the 1.3 MB snapshot); null = the copy has never been taken. Absent key = a caller that does not
     check (the older fixtures) — no opinion. Working days only: the Hub is not touched on a Sunday, and the
     alert clears itself the tick the copy is fresh. The message carries the copy's timestamp and a coarse age
     (hours, then whole days) so a persisting alert is written once, not on every tick. */
  if ('coachingAt' in t && SAST_WORKING(now)) {
    const ca = ms(t.coachingAt);
    if (!ca || now - ca > 26 * HOUR) {
      const days = Math.floor((now - ca) / (24 * HOUR));
      alerts.push({
        id: 'coaching-stale', severity: 'warning',
        message: !ca
          ? 'The Coaching Hub copy has never been taken — team leaders and campaign managers have no coaching sessions to read. The refresh runs every 20 minutes; read kv:coaching-wave-log for what each attempt did.'
          : 'The Coaching Hub copy is more than 26 hours old (last refreshed ' + sast(ca) + (days >= 2 ? ', ' + days + ' days ago' : '')
            + ') — team leaders and campaign managers are reading older coaching sessions. The refresh runs every 20 minutes; read kv:coaching-wave-log for what each attempt did (a step that errors is named there).',
        since: ca ? new Date(ca).toISOString() : 'coaching',
      });
    }
  }
  /* A COPY THAT IS FRESH BUT MISSING PEOPLE (review fix, 2026-10-01). When some (collection, leader) pairs could not be
     read even after their retries, the snapshot is written anyway — with `incomplete` and `failedLeaders` on the
     kv:coaching ROW — and a fresh fetchedAt would otherwise make it look healthy while those leaders read "0 sessions".
     Not gated by working day (the data is wrong, not merely old); clears the tick a complete copy lands. The message is
     fixed text plus the names, so a persisting condition is written once. */
  const inc = Array.isArray(t.coachingIncomplete) ? t.coachingIncomplete : [];
  if (inc.length) {
    const names = inc.map((x) => (x && x.name) || String(x)).sort().join(', ');
    const ca2 = ms(t.coachingAt);
    alerts.push({
      id: 'coaching-incomplete', severity: 'warning',
      message: 'The Coaching Hub copy is incomplete: the sessions of ' + names + ' could not be read from the Hub, so their coaching reads as fewer sessions than they have (or none). The refresh retries every hour; read kv:coaching-wave-log for the failing step.',
      since: ca2 ? new Date(ca2).toISOString() : 'coaching',
    });
  }
  /* THE REFERRALS SYNC RUNS TWICE A DAY (spec 002-live-month-sync-coaching, contract C3, 2026-10-01). The local tick pulls
     HighLevel at 08:00 and 14:00 SAST every day and logs each attempt in kv:referrals-sync-log (entries {at, slot, ok, ...}).
     A slot is MISSED when it is more than two hours past and no ok entry exists at or after it (one late success satisfies
     every earlier slot of the day). `referralsLog` = those entries; absent/null/undefined = the log was never written
     (the feature is not live yet): no opinion. The earlier missed slot is the one named; the message is fixed text and
     `since` is the slot, so a persisting miss is written once and the alert clears itself the tick a run succeeds. */
  if (Array.isArray(t.referralsLog)) {
    const sastDay = new Date(now + 2 * HOUR);
    const dayStart = Date.UTC(sastDay.getUTCFullYear(), sastDay.getUTCMonth(), sastDay.getUTCDate()) - 2 * HOUR;   // 00:00 SAST today, as UTC ms
    const okAts = t.referralsLog.filter((e) => e && e.ok).map((e) => ms(e.at)).filter(Boolean);
    for (const hh of REFERRAL_SLOTS) {
      const slotMs = dayStart + hh * HOUR;
      if (now - slotMs <= 2 * HOUR || okAts.some((a) => a >= slotMs)) continue;
      const label = String(hh).padStart(2, '0') + ':00';
      alerts.push({
        id: 'referrals-slot-missed', severity: 'warning',
        message: 'The ' + label + ' SAST referrals refresh did not run or did not succeed — the referral counts agents and team leaders see are from an earlier pull. '
          + 'Read kv:referrals-sync-log for the failing step; run node tools/sync-referrals.mjs to refresh by hand.',
        since: new Date(slotMs).toISOString(),
      });
      break;
    }
  }
  /* WIMPY ORDER CARDS (Spec Kit 015, 2026-10-07; the writer moved to the Wimpy service, Spec Kit 018, 2026-10-09). The
     service's retry (wimpy-service/src/wimpy-hl.mjs retryDueOrders — Vercel Cron, or the container's timer) writes
     kv:wimpy-hl-status every run: counts only, no person in it. This Worker only READS it, so the alerts below keep
     reaching the same people. A row is `stuck` after 8 failed tries — the kitchen
     has that order (n8n), but its HighLevel card never arrived, so the person's My orders shows it as "not on the
     kitchen board yet" for ever. Pending/failed rows are being retried and raise nothing; an unconfigured HighLevel
     raises only while orders are waiting on it. `wimpyHl` absent = the cron has not run: no opinion. A ledger insert
     that failed (kv:wimpy-ledger-failed) means an order the person will never see in My orders — raised for 24 h. */
  const wh = t.wimpyHl && typeof t.wimpyHl === 'object' ? t.wimpyHl : null;
  if (wh) {
    const c = wh.counts || {};
    const stuckN = Number(c.stuck) || 0, waitingN = Number(c.pending) || 0;
    if (stuckN > 0) alerts.push({ id: 'wimpy-hl-stuck', severity: 'warning',
      message: stuckN + ' Wimpy order' + (stuckN === 1 ? '' : 's') + ' could not be put on the Wimpy HighLevel board after 8 tries — the kitchen got '
        + (stuckN === 1 ? 'it' : 'them') + ', but My orders shows ' + (stuckN === 1 ? 'it' : 'them') + ' as not on the kitchen board. Last error: '
        + String(wh.last_error || 'none recorded').slice(0, 160) + '. Fix the cause, then re-queue: update wimpy_orders set hl_state = \'pending\', hl_tries = 0, hl_next_at = now() where hl_state = \'stuck\'.',
      since: 'wimpy-hl' });
    if (wh.configured === false && waitingN > 0) alerts.push({ id: 'wimpy-hl-not-configured', severity: 'warning',
      message: waitingN + ' Wimpy order' + (waitingN === 1 ? ' is' : 's are') + ' waiting for a HighLevel card because WIMPY_HL_API_KEY / WIMPY_HL_LOCATION_ID are not set on the Wimpy service. '
        + 'Ordering works; My orders shows no kitchen stage until they are set (Vercel environment variables, or the container\'s .env — see wimpy-service/README.md).',
      since: 'wimpy-hl' });
  }
  const wl = t.wimpyLedgerFailed && typeof t.wimpyLedgerFailed === 'object' ? t.wimpyLedgerFailed : null;
  if (wl && wl.at && now - ms(wl.at) < 24 * HOUR) alerts.push({ id: 'wimpy-ledger-failed', severity: 'warning',
    message: 'A Wimpy order reached the kitchen but could not be recorded for My orders (' + sast(ms(wl.at)) + ': ' + String(wl.error || '').slice(0, 120)
      + ') — that person will not see it in their history. Check wimpy_orders (migration-055 applied?) and the Wimpy service log.',
    since: wl.at });
  /* the kitchen board (2026-11-24): one alert at most, cleared when the board is clean or the day turns */
  const wb = evaluateWimpyBoard(t.wimpyBoard && typeof t.wimpyBoard === 'object' ? t.wimpyBoard : null, now, !!t.wimpyBoardExpected);
  if (wb) alerts.push(wb);
  /* No alert about the start password: keeping it is allowed (Nick, 2026-09-08 — "only if they want
     to"). accounts_on_default_password remains the audit view for whoever asks. */
  return alerts;
}

/**
 * Run the sentinel against the live timestamps and keep kv:health-alerts in
 * step: written when the alerts change, cleared the tick the condition ends.
 * The value is stored as a legacy small row ({data}) so GET /api/kv serves it
 * to the apps' pollers directly with no Storage round-trip.
 */
export async function runHealthChecks(DB, opts = {}) {
  const rows = await DB.select(
    `rules?key=in.(${encodeURIComponent('kv:upload-manifest,kv:vas-state,kv:cb-config,kv:app-opened,kv:coaching,kv:referrals-sync-log,kv:wimpy-hl-status,kv:wimpy-ledger-failed,kv:wimpy-board-status,kv:vt-digest,kv:vt-trim-log,kv:vas-shrink-refused,' + SIZE_KEY)})&select=key,updated_at,value`);
  const at = {}; let opened = null;
  const sizeRow = ((rows || []).find((r) => r.key === SIZE_KEY) || {}).value || null;
  /* spec 015: the Wimpy cron's status and the last lost ledger row ride this same select — no extra subrequest */
  let shrinkRefused = null, digestHeld = null;   // Spec Kit 086
  let wimpyHl = null, wimpyLedgerFailed = null, wimpyBoard = null;
  const small = (v) => { try { return v && typeof v.data === 'string' ? JSON.parse(v.data) : (v && typeof v === 'object' ? v : null); } catch (e) { return null; } };
  for (const r of rows || []) {
    if (r.key === 'kv:wimpy-hl-status') wimpyHl = small(r.value);
    if (r.key === 'kv:vas-shrink-refused') shrinkRefused = small(r.value);
    if (r.key === 'kv:wimpy-ledger-failed') wimpyLedgerFailed = small(r.value);
    if (r.key === WIMPY_BOARD_KEY) wimpyBoard = small(r.value);
  }
  /* the kitchen board slot, when one is due (2026-11-24): ONE subrequest, twice a working day (retried on later ticks
     within the slot's hour if the service does not answer) — the answer is used at once, and the service has stored it */
  const wimpyBoardExpected = !!(opts.env && opts.env.WIMPY_CRON_SECRET && opts.wimpyUrl);
  if (wimpyBoardExpected) {
    const slot = wimpyBoardSlotDue(Date.now(), wimpyBoard);
    if (slot) { const got = await kickWimpyBoard(opts.env, opts.wimpyUrl, slot); if (got) wimpyBoard = got; }
  }
  /* kv:coaching rides the same select (its value is the small pointer {store,bytes,sessions,fetchedAt}) — no extra subrequest;
     coachingAt is null when the row is missing (the copy was never taken) */
  let coachingAt = null, coachingIncomplete = [];
  let referralsLog = null;   // null = kv:referrals-sync-log was never written: no opinion (spec 002 C3); rides this select, no extra subrequest
  for (const r of rows || []) { at[r.key] = r.updated_at;
    if (r.key === 'kv:referrals-sync-log') { try { const v = r.value && r.value.data ? JSON.parse(r.value.data) : r.value; referralsLog = Array.isArray(v && v.entries) ? v.entries : null; } catch (e) { referralsLog = null; } } if (r.key === 'kv:app-opened') opened = (r.value && typeof r.value === 'object') ? r.value : {};
    if (r.key === 'kv:coaching') { coachingAt = (r.value && r.value.fetchedAt) || null; coachingIncomplete = (r.value && Array.isArray(r.value.failedLeaders)) ? r.value.failedLeaders : []; } }

  /* Staff = a username that is not an agent's CB number. Filtered here rather
     than in PostgREST regex syntax so the query stays simple and indexable. */
  const logins = await DB.select(
    `auth_log?event=eq.login_ok&at=gt.${new Date(Date.now() - 26 * HOUR).toISOString()}&select=username&limit=500`)
    .catch(() => []);
  const staffLoginRecent = (logins || []).some((l) => !/^cb\d{1,5}$/i.test(String(l.username || '').trim()));

  /* the digest's OWN stamps — the rules row's updated_at does not move when the republish
     tool writes Storage directly, so read the payload (one small object every ten minutes) */
  let digestMonth = null, digestAt = null, reach = null, expectedReach = null;
  try {
    const dr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:agent-digest')}&select=value`);
    const v = dr && dr[0] && dr[0].value;
    digestHeld = (v && v.held) || null;
    let payload = v ? String(v.data || '') : '';
    if (!payload && v && v.store) payload = (await DB.storageGet('raw', String(v.store).replace(/^raw\//, ''))) || '';
    if (payload) { const d = JSON.parse(payload); digestMonth = String((d.period || {}).from || '').slice(0, 7) || null; digestAt = d.updatedAt || null; reach = d.dataReach || null; expectedReach = d.expectedReach || null; }
  } catch (e) { /* unreadable digest: the freshness alert has nothing to say; the portal will say plenty */ }
  const curMonth = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 7);
  /* the scheduled runner's own report (tools/job-status.mjs); null = row absent, undefined = unreadable */
  let jobs;
  try { const jr = await DB.select('rules?key=eq.' + encodeURIComponent('kv:jobs-status') + '&select=value');
    if (!jr || !jr.length) jobs = null; else { const v = jr[0].value || {}; jobs = v.steps ? v : (v.data ? JSON.parse(v.data) : null); } }
  catch (e) { jobs = undefined; }
  /* who owns each source's daily drop */
  let cadence = [];
  try { cadence = (await DB.select('source_cadence?select=source,owner,label,grace_hours,saturday')) || []; } catch (e) { cadence = []; }
  /* the rake's own health (migration-028): stuck, failed, dead-lettered */
  let rake = null;
  try { rake = await DB.rpc('rake_health', {}); } catch (e) { rake = null; }
  /* the disk (migration-041): size, WAL, dead tuples — the 15 Sep disk-full had no warning at all */
  let dbh = null, dbUnreadable = false;
  try { dbh = await DB.rpc('db_health', {}); } catch (e) { dbh = null; }
  if (!dbh || dbh.db_bytes == null) { dbh = null; dbUnreadable = true; }
  /* one size sample per SAST day (stability plan, 2026-10-26) — the growth rate and the date the 6 GB line is reached
     come from these; it rode the first select (kv:db-size-history), so a day that already has its sample costs nothing */
  let dbHistory = [];
  try { const v = sizeRow ? (typeof sizeRow.data === 'string' ? JSON.parse(sizeRow.data) : sizeRow) : null; dbHistory = Array.isArray(v && v.samples) ? v.samples : []; } catch (e) { dbHistory = []; }
  if (dbh) {
    const today = new Date(Date.now() + 2 * HOUR).toISOString().slice(0, 10);
    if (!dbHistory.length || dbHistory[dbHistory.length - 1].d !== today) {
      dbHistory = [...dbHistory.filter((s) => s && s.d !== today), { d: today, b: Number(dbh.db_bytes) }].slice(-30);
      try {
        await DB.insert('rules', [{ key: SIZE_KEY, value: { data: JSON.stringify({ samples: dbHistory }) }, updated_by: 'health-cron', updated_at: new Date().toISOString() }], true);
      } catch (e) { console.warn('[health] the database size sample could not be stored: ' + String((e && e.message) || e).slice(0, 120)); }
    }
  }
  /* the Worker's last ask for the GitHub tick (runner.mjs) — so the alert says what was already done */
  let kick = null;
  try { const kr = await DB.select('rules?key=eq.' + encodeURIComponent('kv:runner-kick') + '&select=value'); kick = kr && kr[0] && kr[0].value ? JSON.parse(kr[0].value.data || 'null') : null; } catch (e) { kick = null; }
  /* the newest Ops fact store — what Ops has actually taken from the archive */
  let opsFactsAt = null;
  try { const fr = await DB.select('rules?key=like.' + encodeURIComponent('kv:cb-facts-%') + '&select=key,updated_at&order=updated_at.desc&limit=20');
    for (const r of fr || []) { if (/SES_/.test(r.key)) continue; opsFactsAt = r.updated_at; break; } }
  catch (e) { opsFactsAt = null; }
  /* the database's own view of list ↔ logins ↔ campaigns; unreadable = no opinion, never a false alarm */
  let integrity = [];
  try { integrity = (await DB.select('agent_list_integrity?failures=gt.0&select=check_name,severity,failures,detail')) || []; }
  catch (e) { integrity = []; }
  /* what the dashboards could NOT save in the last hour, by their own report */
  let saveFailures = [];
  try { saveFailures = (await DB.select('save_failures?at=gte.' + new Date(Date.now() - HOUR).toISOString() + '&select=at,username,app,key,status&order=at.desc&limit=100')) || []; }
  catch (e) { saveFailures = []; }
  /* the Agent List: newest upload in the archive vs the roster of record, and any stored refusal */
  let roster = null;
  try {
    const rr = await DB.select('rules?key=in.(' + encodeURIComponent('kv:roster-current,kv:roster-refused,kv:upload-manifest') + ')&select=key,value');
    const byKey = {}; for (const r of rr || []) byKey[r.key] = r.value;
    const files = ((byKey['kv:upload-manifest'] || {}).files) || [];
    const newest = files.filter((f) => /agent list|matrix/i.test(String(f.n || f.name || ''))).map((f) => f.at).sort().pop() || null;
    const rec = byKey['kv:roster-current'] || {};
    const refused = byKey['kv:roster-refused'] ? (typeof byKey['kv:roster-refused'].data === 'string' ? JSON.parse(byKey['kv:roster-refused'].data) : byKey['kv:roster-refused']) : null;
    roster = { newestListAt: newest, recordUploadedAt: rec.uploaded_at || null, refused, review: rec.review || null };
  } catch (e) { roster = null; }
  /* ASKING FOR HELP MUST WORK (Nick, 2026-09-21: "always make sure if I ask the team leader for
     help or ask campaign manager it works"). Both legs live in one HighLevel location: the agent's
     "Agent Help Center" pipeline (help.mjs) and the team leader's "Campaign Assistance" pipeline
     (assist.mjs). Probe the location every sentinel run with the same key the requests use —
     a revoked key, a deleted location or a dead endpoint is then a banner before it is an
     agent's 502. Read-only: one GET, nothing minted. */
  /* `env` arrives in opts — this function has no env of its own. From 21 Sep (7f3398f) to
     22 Sep it read a bare `env`, threw ReferenceError on every tick, and the whole sentinel
     (freshness, list refusal, integrity) was silent for a day. verify-roster-propagation caught it. */
  const helpCenter = await probeHelpCenter(opts.env);
  let alerts = evaluateFreshness({
    shrinkRefused, digestHeld,
    helpCenter, coachingAt, coachingIncomplete, referralsLog, wimpyHl, wimpyLedgerFailed, wimpyBoard, wimpyBoardExpected,
    manifestAt: at['kv:upload-manifest'], vasAt: at['kv:vas-state'], opsAt: at['kv:cb-config'],
    staffLoginRecent, now: Date.now(), digestMonth, digestAt, curMonth, integrity, opened, saveFailures, opsFactsAt, jobs, cadence, reach, expectedReach, kick, rake, roster, db: dbh, dbUnreadable, dbHistory, runnerExpected: !!opts.runnerExpected,
  });
  /* VEHICLE TRACKING (spec 071, F3): its own module, its own try — a VT failure never costs the VAS alerts above, and before
     migration 071 is applied vt_uploads cannot be read, so it says nothing. kv:vt-digest and kv:vt-trim-log rode the first select. */
  try { alerts.push(...evaluateVtHealth(await gatherVt(DB, rows))); }
  catch (e) { console.warn('[health] VT checks failed: ' + String((e && e.message) || e).slice(0, 120)); }

  const prev = await DB.select(`rules?key=eq.${encodeURIComponent(ALERTS_KEY)}&select=value`).catch(() => null);
  let prevAlerts = [];
  try { prevAlerts = JSON.parse((prev && prev[0] && prev[0].value && prev[0].value.data) || '{}').alerts || []; } catch (e) {}

  /* Write when the alerts CHANGED — and once when the key does not exist yet, so
     "the sentinel is healthy" and "the sentinel never ran" stop looking identical.
     After that first write, a healthy tick costs one select and no write; checked_at
     is only refreshed when something changes, so the row's updated_at going stale
     for days while alerts sit empty is itself the sign to look at the cron. */
  alerts = carryFirstSeen(prevAlerts, alerts, new Date().toISOString());   // spec 078 — never part of `changed` below
  const neverWritten = !(prev && prev.length);
  /* the MESSAGE counts too (2026-09-08): a wording change — UTC → SAST — must reach the banner without waiting for an alert to come or go */
  let prevCadence = null;
  try { prevCadence = JSON.parse((prev && prev[0] && prev[0].value && prev[0].value.data) || '{}').cadence || null; } catch (e) {}
  const changed = neverWritten || JSON.stringify(alerts.map((a) => a.id + a.since + a.message))
    !== JSON.stringify(prevAlerts.map((a) => a.id + a.since + a.message))
    || JSON.stringify(prevCadence) !== JSON.stringify(cadence);
  if (changed) {
    await DB.insert('rules', [{ key: ALERTS_KEY,
      value: { data: JSON.stringify({ alerts, checked_at: new Date().toISOString(), cadence }) },
      updated_by: 'health-cron', updated_at: new Date().toISOString() }], true);
  }
  if (alerts.length) console.warn('[health] ' + alerts.map((a) => a.id).join(', ') + ' — ' + alerts[0].message);
  return { alerts, changed };
}

/**
 * DAILY STATE SNAPSHOTS — the recovery point this incident never had.
 *
 * The 28–31 Aug data came back only because the raw-file relay happens to
 * archive uploads; a loss in a store the relay does not cover would have been
 * permanent. One gzipped copy per store per day it changed, kept 30 days:
 * vas-state is ~0.6 MB compressed, so a month of both stores is ~20 MB.
 *
 * "First tick after the key changed today": snapshot exists for today → skip;
 * key not updated today (SAST) → nothing new to protect → skip. So the write
 * happens once, within ten minutes of the day's first successful save.
 */
export async function dailySnapshots(env, DB) {
  const sHdr = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
  const today = new Date(Date.now() + 2 * HOUR).toISOString().slice(0, 10);   // SAST, no DST
  const out = [];
  /* THE FACT STORES ARE SNAPSHOT TOO (2026-08-31). The two state blobs were the only
     things with a way back, and they are not where the uploaded source data lives: the nine
     cb-facts-* objects are 142 MB whose only copy was the live object — the very set the
     dedupe backfill rewrites. One cheap select finds the ones that actually changed today,
     so a quiet day still costs a single query and no copies. Fourteen days of history each,
     against thirty for the state blobs: they are larger, they change far less often, and a
     fortnight is well past the point anyone notices a bad upload. */
  const factKeys = [];
  try {
    /* SAST MIDNIGHT, EXPRESSED IN UTC. `today` is the SAST date (Date.now()+2h); pasting
       'T00:00:00Z' onto it asks for 02:00 SAST, so a store written between midnight and 2am
       fell before the cutoff all day and the next day's cutoff had already moved past it —
       a nightly two-hour window whose uploads were never snapshotted. */
    const since = new Date(Date.parse(today + 'T00:00:00Z') - 2 * HOUR).toISOString();
    const changed = await DB.select(
      `rules?key=like.${encodeURIComponent('kv:cb-facts-%')}&updated_at=gte.${since}&select=key`).catch(() => []);
    for (const r of (changed || [])) factKeys.push(String(r.key).replace(/^kv:/, ''));
  } catch { /* a failed lookup must not cost the state snapshots below */ }

  for (const key of ['vas-state', 'cb-config', ...factKeys]) {
    const keep = key.startsWith('cb-facts-') ? 14 : 30;
    const ptr = await DB.select(`rules?key=eq.${encodeURIComponent('kv:' + key)}&select=updated_at`).catch(() => null);
    const upd = ptr && ptr[0] && ptr[0].updated_at;
    if (!upd || new Date(Date.parse(upd) + 2 * HOUR).toISOString().slice(0, 10) !== today) continue;

    const snapPath = `raw/kv-history/${key}/${today}.json.gz`;
    const have = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${snapPath}`, { method: 'HEAD', headers: sHdr });
    if (have.ok) continue;                                   // today's copy already exists

    const src = await fetch(`${env.SUPABASE_URL}/storage/v1/object/raw/kv/${key}`, { headers: sHdr });
    if (!src.ok) continue;
    /* A STORE KEPT COMPRESSED (spec 013 — Ops' call store) is copied AS IT IS: compressing it again would make a
       snapshot that restore-state unpacks once and finds still gzip. Decided by the first bytes, streaming either way. */
    const rd = src.body.getReader();
    const first = await rd.read();
    const lead = first.value || new Uint8Array(0);
    const already = lead.length > 1 && lead[0] === 0x1f && lead[1] === 0x8b;
    const whole = new ReadableStream({
      start(c) { if (first.done) { c.close(); return; } if (lead.length) c.enqueue(lead); },
      async pull(c) { const n = await rd.read(); if (n.done) c.close(); else c.enqueue(n.value); },
    });
    const gz = already ? await new Response(whole).arrayBuffer()
      : await new Response(whole.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    const put = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${snapPath}`, {
      method: 'POST', headers: { ...sHdr, 'Content-Type': 'application/gzip', 'x-upsert': 'true' }, body: gz });
    if (put.ok) out.push(key + ' → ' + snapPath + ' (' + Math.round(gz.byteLength / 1024) + ' KB)');

    /* prune beyond 30 — list is newest-last by name because the name IS the date */
    const list = await fetch(`${env.SUPABASE_URL}/storage/v1/object/list/raw`, {
      method: 'POST', headers: { ...sHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: `kv-history/${key}/`, limit: 100, sortBy: { column: 'name', order: 'asc' } }) });
    if (list.ok) {
      const names = ((await list.json()) || []).map((o) => o.name).filter((n) => /\.json\.gz$/.test(n));
      for (const n of names.slice(0, Math.max(0, names.length - keep)))
        await fetch(`${env.SUPABASE_URL}/storage/v1/object/raw/kv-history/${key}/${n}`, { method: 'DELETE', headers: sHdr });
    }
  }
  return out;
}

/**
 * HYGIENE — probe keys and old write-log rows must never become the thing
 * that grows instead. Tests delete their own zz-* keys; this is the belt to
 * that braces (a test killed mid-run leaves its probe behind).
 */
export async function hygiene(env, DB) {
  const cutoff = new Date(Date.now() - 24 * HOUR).toISOString();
  const stale = await DB.select(`rules?key=like.${encodeURIComponent('kv:zz-%')}&updated_at=lt.${cutoff}&select=key`).catch(() => []);
  for (const r of stale || []) {
    const k = String(r.key).slice(3);
    await fetch(`${env.SUPABASE_URL}/storage/v1/object/raw/kv/${k}`, { method: 'DELETE',
      headers: { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY } }).catch(() => {});
    await DB.del(`rules?key=eq.${encodeURIComponent(r.key)}`).catch(() => {});
  }
  await DB.del(`kv_write_log?at=lt.${new Date(Date.now() - 90 * 24 * HOUR).toISOString()}`).catch(() => {});

  /* EXPIRED SESSIONS ARE NOT KEPT (audit, 2026-08-31). 436 of the 451 rows in
     app_sessions were already past their expiry: dead tokens that authenticate nobody but
     sit in the table growing, on a table that exists to answer "is this token still good".
     Sign-out and expiry are different things and neither was clearing them. A day of grace
     past expiry so a token that dies mid-request is still explainable in the log, then it
     goes. Deleting an EXPIRED row signs nobody out — the session was already over. The
     audit trail of who signed in when lives in auth_log, which this never touches. */
  await DB.del(`app_sessions?expires_at=lt.${new Date(Date.now() - 24 * HOUR).toISOString()}`).catch(() => {});

  return (stale || []).length;
}

/** One row per acknowledged write — called from the /api/kv POST handler. */
export function logKvWrite(DB, key, bytes, username) {
  return DB.insert('kv_write_log', [{ key, bytes, username: username || '' }]).catch(() => {});
}
