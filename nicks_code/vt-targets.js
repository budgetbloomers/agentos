/* VT CYCLE TARGETS — the "Cycle targets" panel of the Vehicle Tracking Upload Station (Spec Kit 074).
 *
 * Owner, 2026-11-26: "make sure all the data in vehicle tracking is correct and its not static because data will be uploaded
 * everyday for VT". The one static thing left was each business month's targets: typed into the rule book, so December
 * (26 Nov – 25 Dec) began on November's numbers and every month needed a code edit. Now an uploader enters them here.
 *
 *   · WHAT: the Sales Review targets (headcount, sales and fitments per channel, fitment / cancelled / missed / scheduled %,
 *     dialing days), the rating's budgets (fitment % per sub-campaign and level, missed %, cancelled %), and the VT
 *     conversion target (% of leads dialled) the score needs.
 *   · WHERE: POST /api/vt/targets → vt_targets_put (migration-074), compare-and-set on the rev this page read — a stale rev is
 *     refused with the live row and the panel reloads it, never an overwrite. Upload Station access only (the Worker decides).
 *   · HOW IT APPLIES: VTPages.setScoreInputs → VTEngine.setCycleTargets; the VT pages re-model at once and the VT digest
 *     republishes (VTPages.republishNow), so Agent Analytics moves with it. A box left as it is keeps what is in force (the
 *     rule book, or the latest earlier month carried forward — named on every page). Nothing here computes a figure.
 *
 * Loads like its siblings: <script src="vt-targets.js" data-inline> in PULSE → window.VTTargets; require() in Node.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.VTTargets = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
'use strict';

function E() { return root.VTEngine || (typeof require === 'function' ? require('./vt-engine.js') : null); }
function ST() { return root.VTStation || (typeof require === 'function' ? require('./vt-pages.js') : null); }   // in Node the module IS the station API (its .Pages is VTPages)
function PG() { return root.VTPages || (typeof require === 'function' ? require('./vt-pages.js').Pages : null); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function sastToday() { return new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10); }

/* the fields, in the panel's order: [id, label, unit, section, path...]. pct = typed as a percentage, stored as a fraction (the
   rule book's own unit); pctRaw = the conversion target, which IS a percentage (the VAS card's unit); int = a whole number. */
var FIELDS = [
  ['convTarget', 'VT conversion target', 'pctRaw', 'conv'],
  ['fitDigital', 'Fitment % — Digital', 'pct', 'budgets', 'fitment', 'digital', '*'],
  ['fitReferral', 'Fitment % — Referral', 'pct', 'budgets', 'fitment', 'referral', '*'],
  ['fitPredExp', 'Fitment % — Predictive, Exp', 'pct', 'budgets', 'fitment', 'predictive', 'Exp'],
  ['fitPredM2', 'Fitment % — Predictive, M2', 'pct', 'budgets', 'fitment', 'predictive', 'M2'],
  ['fitPredM1', 'Fitment % — Predictive, M1', 'pct', 'budgets', 'fitment', 'predictive', 'M1'],
  ['missBud', 'Missed budget %', 'pct', 'budgets', 'missed', '*'],
  ['canBud', 'Cancelled budget %', 'pct', 'budgets', 'cancelled', '*'],
  ['srHead', 'Headcount (Sales Review)', 'int', 'cycleBudget', 'headcount'],
  ['srSalesLg', 'Sales — Lead Gen', 'int', 'cycleBudget', 'sales', 'lead_gen'],
  ['srSalesRef', 'Sales — Referral', 'int', 'cycleBudget', 'sales', 'referral'],
  ['srSalesPred', 'Sales — Predictive', 'int', 'cycleBudget', 'sales', 'predictive'],
  ['srFitLg', 'Fitments — Lead Gen', 'int', 'cycleBudget', 'fitments', 'lead_gen'],
  ['srFitRef', 'Fitments — Referral', 'int', 'cycleBudget', 'fitments', 'referral'],
  ['srFitPred', 'Fitments — Predictive', 'int', 'cycleBudget', 'fitments', 'predictive'],
  ['srFitRate', 'Fitment rate % (dashboard)', 'pct', 'cycleBudget', 'fitmentRate', '*'],
  ['srCan', 'Cancelled %', 'pct', 'cycleBudget', 'cancelledPct', '*'],
  ['srMiss', 'Missed %', 'pct', 'cycleBudget', 'missedPct', '*'],
  ['srSched', 'Scheduled %', 'pct', 'cycleBudget', 'scheduledPct', '*'],
  ['srDays', 'Dialing days', 'int', 'cycleBudget', 'dialingDays']
];
var T = { cycle: null, msg: null, err: false, busy: false };

function get(o, path) { for (var i = 0; i < path.length; i++) { if (o == null || typeof o !== 'object') return null; o = o[path[i]]; } return typeof o === 'number' ? o : null; }
function clone(v) { return v == null ? null : typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; }
/** what is in force for a cycle, field by field (as the panel shows it: percentages as percentages), and where it came from */
function fieldsFrom(cycleKey) {
  var e = E(), bud = e.budgetFor(cycleKey), cb = e.cycleBudgetFor(cycleKey), cv = e.convTargetFor(cycleKey), out = {};
  FIELDS.forEach(function (f) {
    var v = f[3] === 'conv' ? (cv ? cv.v : null) : get(f[3] === 'budgets' ? (bud && bud.b) : (cb && cb.b), f.slice(4));
    out[f[0]] = v == null ? null : f[2] === 'pct' ? Math.round(v * 10000) / 100 : v;
  });
  return { values: out, budgetCycle: bud ? bud.cycle : null, salesReviewCycle: cb ? cb.cycle : null, convCycle: cv ? cv.cycle : null };
}
function parse(raw) { var s = raw == null ? '' : String(raw).trim().replace(',', '.'); return s === '' ? null : Number(s); }
/** the targets to store from what was typed: {targets, errors}. A box left unchanged stores nothing. A TABLE is stored whole
 *  (an entered table replaces the rule book's for that month), so its other cells are copied from what is in force —
 *  changing only Digital's fitment keeps Referral's and Predictive's. A bad number is refused in words; nothing is sent. */
function bodyFrom(cycleKey, typed) {
  var cur = fieldsFrom(cycleKey).values, inForce = { budgets: E().budgetFor(cycleKey), cycleBudget: E().cycleBudgetFor(cycleKey) };
  var targets = {}, errors = [], changed = [];
  FIELDS.forEach(function (f) {
    var n = parse(typed[f[0]]);
    if (n == null || n === cur[f[0]]) return;
    if (!isFinite(n) || n < 0 || (f[2] !== 'int' && n > 100) || (f[2] === 'int' && n % 1 !== 0)) { errors.push(f[1] + ': "' + typed[f[0]] + '" is not a valid ' + (f[2] === 'int' ? 'whole number' : 'percentage (0–100)')); return; }
    if (f[0] === 'srDays' && (n < 1 || n > 31)) { errors.push('Dialing days must be between 1 and 31'); return; }
    changed.push([f, n]);
  });
  if (errors.length) return { targets: {}, errors: errors };
  changed.forEach(function (c) {
    var f = c[0], n = c[1];
    if (f[3] === 'conv') { targets.convTarget = n; return; }
    var sec = targets[f[3]] = targets[f[3]] || {};
    if (!(f[4] in sec)) sec[f[4]] = clone(inForce[f[3]] && inForce[f[3]].b ? inForce[f[3]].b[f[4]] : null);
    var val = f[2] === 'pct' ? Math.round(n * 100) / 10000 : n;
    if (f.length === 5) { sec[f[4]] = val; return; }
    var o = sec[f[4]] = (sec[f[4]] && typeof sec[f[4]] === 'object') ? sec[f[4]] : {};
    for (var i = 5; i < f.length - 1; i++) o = o[f[i]] = (o[f[i]] && typeof o[f[i]] === 'object') ? o[f[i]] : {};
    o[f[f.length - 1]] = val;
  });
  ['sales', 'fitments'].forEach(function (k) { var t = targets.cycleBudget && targets.cycleBudget[k];
    if (t && typeof t === 'object') t.total = ['lead_gen', 'referral', 'predictive'].reduce(function (a, ch) { return a + (+t[ch] || 0); }, 0); });
  return { targets: targets, errors: [] };
}

function cycles() { var P = E().periods, cur = P.cycleOf(sastToday()); return [cur, P.cycleOf(P.addDays(cur.to, 1))]; }
function monthWords(k) { var m = /^cycle-(\d{4})-(\d{2})$/.exec(k || ''); if (!m) return k || ''; return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1] + ' ' + m[1]; }
function liveRow(cycleKey) { var rows = (PG().scoreInputs(cycleKey) || {}).targets || []; for (var i = 0; i < rows.length; i++) if (rows[i].cycle_key === cycleKey) return rows[i]; return null; }
function paint() { if (typeof root.renderPage === 'function') root.renderPage(); }

function cardHtml() {
  var top = '<div class="card mt" id="vtTargets"><div class="cardhead"><div><h3>Vehicle Tracking — cycle targets</h3><div class="sub">Each business month\'s targets, entered here — no code change. They apply to the VT pages and to Agent Analytics at once.</div></div></div>';
  var pg = PG(); if (!pg || !pg.scoreInputs || !E()) return top + '<p class="note">The Vehicle Tracking pages are not loaded in this build.</p></div>';
  var cs = cycles(), k = T.cycle || cs[0].key, si = pg.scoreInputs(k);
  if (si.targets == null) { pg.loadScoreInputs(k).then(paint, paint); return top + '<p class="note">Reading the targets…</p></div>'; }
  var F = fieldsFrom(k), row = liveRow(k);
  var from = function (c) { return !c ? 'none on file' : c === k ? (row ? 'entered for this month' : 'this month\'s, from the rule book') : 'carried forward from ' + monthWords(c); };
  return top + '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:6px 0 10px">'
    + '<label>Business month <select id="vtTgtCycle" onchange="VTTargets.setCycle(this.value)">' + cs.map(function (c) {
      return '<option value="' + esc(c.key) + '"' + (c.key === k ? ' selected' : '') + '>' + esc(monthWords(c.key)) + ' (' + esc(c.from) + ' – ' + esc(c.to) + ')</option>'; }).join('') + '</select></label>'
    + '<span class="tiny2">' + (row ? 'Last saved by ' + esc(row.updated_by || '—') + ' on ' + esc(String(row.updated_at || '').slice(0, 16).replace('T', ' ')) + ' (version ' + esc(row.rev) + ')' : 'Nothing entered for ' + esc(monthWords(k)) + ' yet') + '</span>'
    + (si.errors && si.errors.targets ? '<span class="bad">The saved targets could not be read (' + esc(si.errors.targets) + '); the rule book\'s are shown.</span>' : '') + '</div>'
    + '<p class="note">In force now — rating budgets: <b>' + esc(from(F.budgetCycle)) + '</b>; Sales Review targets: <b>' + esc(from(F.salesReviewCycle)) + '</b>; conversion target: <b>' + esc(from(F.convCycle)) + '</b>.'
    + (F.convCycle ? '' : ' Until a conversion target is entered, Conversion is shown on each agent\'s card but not scored.') + ' A box left as it is keeps what is in force.</p>'
    + '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px 16px">'
    + FIELDS.map(function (f) { var v = F.values[f[0]];
      return '<label style="display:flex;justify-content:space-between;gap:8px;align-items:center"><span>' + esc(f[1]) + '</span><span style="white-space:nowrap"><input type="text" inputmode="decimal" style="width:7em;text-align:right" data-vtt="' + esc(f[0]) + '" aria-label="' + esc(f[1]) + '" value="' + esc(v == null ? '' : v) + '">'
        + (f[2] === 'int' ? '' : ' %') + '</span></label>'; }).join('') + '</div>'
    + '<div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn" id="vtTgtSave" onclick="VTTargets.save()"' + (T.busy ? ' disabled' : '') + '>' + (T.busy ? 'Saving…' : 'Save ' + esc(monthWords(k)) + ' targets') + '</button>'
    + (T.msg ? '<span role="status" class="' + (T.err ? 'bad' : 'good') + '">' + esc(T.msg) + '</span>' : '') + '</div></div>';
}
function setCycle(k) { T.cycle = k; T.msg = null; paint(); }
function typedNow() { var d = root.document, o = {}; if (!d) return o; FIELDS.forEach(function (f) { var el = d.querySelector('[data-vtt="' + f[0] + '"]'); if (el) o[f[0]] = el.value; }); return o; }
function api() { return { fetch: root.__vtFetch || undefined }; }
function reload() { return ST().call(api(), 'GET', '/api/vt/targets').then(function (r) { if (r.ok && r.j) PG().setScoreInputs({ targets: r.j.rows || [] }); }, function () { /* the panel says what happened */ }); }
/** save what was typed for the chosen month (compare-and-set). On success the pages re-model and the digest republishes. */
function save(typed) {
  var k = T.cycle || cycles()[0].key, b = bodyFrom(k, typed || typedNow());
  if (b.errors.length) { T.msg = b.errors.join(' · '); T.err = true; paint(); return Promise.resolve({ ok: false, errors: b.errors }); }
  if (!Object.keys(b.targets).length) { T.msg = 'Nothing changed — nothing was saved.'; T.err = false; paint(); return Promise.resolve({ ok: true, unchanged: true }); }
  var row = liveRow(k), merged = {}, a;
  if (row && row.targets) for (a in row.targets) merged[a] = row.targets[a];
  for (a in b.targets) {
    if (a === 'convTarget' || !merged[a] || typeof merged[a] !== 'object') merged[a] = b.targets[a];
    else { var m = {}; for (var x in merged[a]) m[x] = merged[a][x]; for (var y in b.targets[a]) m[y] = b.targets[a][y]; merged[a] = m; }
  }
  T.busy = true; T.msg = null; paint();
  return ST().call(api(), 'POST', '/api/vt/targets', { cycle: k, targets: merged, rev: row ? row.rev : 0 }).then(function (r) {
    T.busy = false;
    if (r.status === 409 && r.j && r.j.error === 'stale') {
      T.err = true; T.msg = 'Someone saved ' + monthWords(k) + '\'s targets while you were typing. Theirs are shown now — check them and save again.';
      return reload().then(function () { paint(); return { ok: false, stale: true }; });
    }
    if (!r.ok || !r.j || !r.j.ok) { T.err = true; T.msg = 'The targets were NOT saved (' + ((r.j && r.j.error) || 'HTTP ' + r.status) + '). Nothing changed.'; paint(); return { ok: false }; }
    T.err = false; T.msg = monthWords(k) + '\'s targets are saved (version ' + r.j.row.rev + ') and apply now.';
    return reload().then(function () { if (PG().republishNow) PG().republishNow(k); paint(); return { ok: true, row: r.j.row }; });
  }, function (e) { T.busy = false; T.err = true; T.msg = 'The targets were NOT saved: ' + String((e && e.message) || e); paint(); return { ok: false }; });
}

return { FIELDS: FIELDS, cardHtml: cardHtml, setCycle: setCycle, save: save, fieldsFrom: fieldsFrom, bodyFrom: bodyFrom, _state: T };
});
