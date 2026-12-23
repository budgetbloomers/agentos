/* VT VIEW — Vehicle Tracking in Agent Analytics (Spec Kit 071, Phase E, tasks E7–E8; spec US2–US4).
 *
 * THE ENGINE DECIDES, THE PAGE PAINTS. Every figure and every verdict here is a field of the published VT digest
 * (nicks_code/vt-engine.js digest(), served scoped by worker/src/vt.mjs): the rating, each driver's value, target,
 * attainment, points, effective weight, points available and At-target verdict, the band and the gap to the next band,
 * the weakest driver, the missing days. This file formats them and lays them out in the VAS card's own classes
 * (pg-score, pg-row, pg-bar2, chip2, pg-card, pg-tally) so a VT agent's card IS the VAS card with VT drivers. No rule
 * literal lives here (verify-vt-rules): weights, minima and the half-of-target floor come from the payload.
 *
 * WHO SEES WHAT
 *   a VT agent (D.scorecard === 'vt')  → Today: the VT rating card + "Your help requests"; My month: weeks and days.
 *       Hidden for a VT agent, because they have no VT meaning: Projected Commission (the VAS commission plans; VT has its
 *       own comm workbooks, not built), Links (the VAS floor's systems), the VAS session tiles / two checks / NBA ladder /
 *       top performers / campaign split (VAS money, R2A and dialler figures the VT files do not carry).
 *   a VT team leader → the VT rows on Team Results (instead of "Not reported on this page"), a VT card per agent, and the
 *       Reports tabs VT Month to date / VT Weekly / VT Daily with .xlsx export.
 *   a campaign manager with VT in scope → a "Vehicle Tracking" tab: floor, sub-campaigns, lead sources, team leaders,
 *       agents, Hrs Ahead, for Month to date / Weekly / Daily, with .xlsx export.
 * The hooks in agent/index.html are one line each (search "VTView"); everything else is here. Inlined at build by
 * tools/prepare-site.js (data-inline), loaded as a classic script from file://.
 */
(function () {
'use strict';
var VT = { team: null, teamAt: 0, busy: false, cycle: '', day: '', week: '', detail: null, optIn: null, referral: null, extra: 1 };
var TL_TABS = [['vt_mtd_team', 'VT Month to date', 'mtd'], ['vt_weekly_team', 'VT Weekly', 'weekly'], ['vt_daily_team', 'VT Daily', 'daily']];
var CM_TABS = [['cm_vt', 'Month to date', 'mtd'], ['cm_vt_weekly', 'Weekly', 'weekly'], ['cm_vt_daily', 'Daily', 'daily']];
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
var SUBS = { digital: 'Digital', predictive: 'Predictive', referral: 'Referral', scheduling: 'Scheduling' };

/* ---------------------------------------------------------------- formatting only ---- */
function n0(v) { return num(v, 0); }
function n1(v) { return num(v, 1); }
function n2(v) { return num(v, 2); }
function p1(v) { return v == null || isNaN(v) ? '—' : num(v * 100, 1) + '%'; }
function rv(v) { return R(v, 2); }
function day(d) { return d ? (+d.slice(8, 10)) + ' ' + MONTHS[+d.slice(5, 7) - 1].slice(0, 3) : '—'; }
function dayName(d) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T00:00:00Z').getUTCDay()] + ' ' + day(d); }
function monthOf(key) { return key ? MONTHS[+String(key).slice(11, 13) - 1] + ' ' + String(key).slice(6, 10) : ''; }
function subLabel(s) { return SUBS[s] || (s ? String(s) : 'No sub-campaign'); }
function isVt(d) { return !!(d && d.scorecard === 'vt'); }
function drv(d, k) { var l = (d && d.drivers) || []; for (var i = 0; i < l.length; i++) if (l[i].k === k) return l[i]; return { k: k, label: k, w: null, dir: 'higher', note: '' }; }
/* the digest's day rows are columnar (dayCols): back into objects, by name — values carried, nothing computed.
   The names come from the payload, so only plain field names are taken (security review LOW-2): letters and digits, starting
   with a letter, onto an object with no prototype — never __proto__ or a name the page would not read. */
var COL_NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
function dayRow(d, cells) {
  if (!Array.isArray(cells)) return cells || null;
  var o = Object.create(null);
  (d.dayCols || []).forEach(function (k, i) { if (typeof k === 'string' && COL_NAME.test(k) && k !== 'constructor') o[k] = cells[i]; });
  return o;
}
/* a row's class is one of the page's own names (security review LOW-2): anything else is dropped, never written into class="" */
var CLS_NAME = /^[a-z][a-z0-9_-]{0,39}( [a-z][a-z0-9_-]{0,39}){0,3}$/;
function clsAttr(c) { return c && CLS_NAME.test(String(c)) ? ' class="' + esc(c) + '"' : ''; }
function daysOf(d, obj) { return ((obj && obj.days) || []).map(function (c) { return dayRow(d, c); }); }
/* each driver in its own unit, as the engine sends it (vt-2.0, spec 074): Fitment Rate a fraction; Target Achievement, QA,
   Conversion and Attendance already in percent (the VAS card's units); Talk Time in minutes per worked day */
var PCT_ALREADY = { targetAch: 1, qa: 1, conv: 1, attendance: 1 };
function fmtIn(k, v) {
  if (v == null) return null;
  return PCT_ALREADY[k] ? num(v, 1) + '%' : k === 'talk' ? n0(v) + ' min' : k === 'fitted' ? n0(v) : p1(v);
}
/* each KPI is shown out of its own weight — 40 + 20 + 20 + 10 + 5 + 5 = 100 (owner, 2026-11-27: "create the score so all of
   the kpi add to 100 not just fitment"), exactly as the VAS card shows its rows. A KPI with no data yet is left out of the
   score (the owner's choice that day, as on the VAS card): the score is the points earned out of the points in play. */
function left(p) { return p.measured ? Math.max(0, Math.round((p.w - p.points) * 10) / 10) : 0; }
/* THE CARD ADDS UP, LIKE VAS (spec 080; owner on CB112's card, 2026-12-08: "the socre is not adding up, how is it 90 but
   not plusing the metrics"). The VAS card shows each KPI at its EFFECTIVE weight (perfParts), so the rows add up to the
   score. This card showed the nominal 40/20/20/10/5/5 and "25 of the 30 points in play = 83.3" — true, but a scheduler
   read QA 20 + Talk 0 + Attendance 5 beside 83.3. Each measured KPI is now shown at the engine's effective weight
   (weff = w ÷ weightScored × 100) and points, rounded so the shown rows sum EXACTLY to 100 and to the score (largest
   remainder — 66.7 + 16.7 would otherwise print 83.4 against 83.3). A scheduler's three sales KPIs (noSales) are not on
   the bars at all: they make no sales, which one sentence says. Pure presentation: every figure is the engine's. */
function tenths(vals, total) {
  var t = Math.round(total * 10), fl = vals.map(function (v) { return Math.floor(v * 10 + 1e-9); });
  var rem = t - fl.reduce(function (s, v) { return s + v; }, 0);
  var order = vals.map(function (v, i) { return { i: i, f: v * 10 - Math.floor(v * 10 + 1e-9) }; }).sort(function (a, b) { return rem >= 0 ? b.f - a.f : a.f - b.f; });
  for (var j = 0; j < Math.abs(rem) && order.length; j++) fl[order[j % order.length].i] += rem > 0 ? 1 : -1;
  return fl.map(function (v) { return v / 10; });
}
function effParts(r) {
  /* every driver keeps its row (owner, 8 Dec, on the "How the score works" list: "I want these kpi for the score currently
     some are not showing") — a scheduler's sales drivers stay on the card, unmeasured, with the reason in words */
  var ps = (r.parts || []), ws = r.weightScored || 0;
  var m = ps.filter(function (p) { return p.measured; });
  if (!ws || !m.length) return ps;
  var raw = m.map(function (p) { return p.points * 100 / ws; });
  var W = tenths(m.map(function (p) { return p.w * 100 / ws; }), 100), P = tenths(raw, raw.reduce(function (s, v) { return s + v; }, 0)), i = 0;
  return ps.map(function (p) { if (!p.measured) return p; var q = {}; for (var k in p) q[k] = p[k]; q.wNominal = p.w; q.w = W[i]; q.points = Math.min(P[i], W[i]); i++; return q; });
}
function fmtW(w) { return num(w, w % 1 ? 1 : 0); }
function fmtDrv(p) { var t = fmtIn(p.k, p.value); return t == null ? '—' : t; }
function fmtTgt(p) { var t = fmtIn(p.k, p.target); return t == null ? 'no target' : t; }
/* the window each driver covers, in words (the VAS card's windows) */
/* a scheduler's window sentence names only the three KPIs they are scored on */
function schedWinWords(r) {
  var w = r.window || {}, s = w.sessions || [];
  return 'QA and Talk Time are your last ' + (s.length ? n0(s.length) + ' worked day' + (s.length === 1 ? '' : 's') + ' (' + esc(day(s[0])) + ' – ' + esc(day(s[s.length - 1])) + ')' : 'worked days')
    + '; Attendance your last scheduled shifts' + (w.vasTo ? ', from the VAS uploads to ' + esc(day(w.vasTo)) : '') + '. Talk Time starts scoring at half of its target.';
}
function winWords(r) {
  var w = r.window || {}, s = w.sessions || [];
  /* spec 077: when the VT files stop before the business month began, there is no "month to date" range to print (it read
     "26 Nov – 10 Nov") — say what it waits for instead; and say how far the VAS files run when that is further */
  var vt = w.to && w.from && w.to >= w.from ? '(' + esc(day(w.from)) + ' – ' + esc(day(w.to)) + ')'
    : '— waiting for the Vehicle Tracking uploads' + (w.to ? ' (newest ' + esc(day(w.to)) + ')' : '');
  return 'Fitment Rate and Conversion are your business month to date ' + vt + '; Target Achievement, QA and Talk Time are your last '
    + (s.length ? n0(s.length) + ' worked day' + (s.length === 1 ? '' : 's') + ' (' + esc(day(s[0])) + ' – ' + esc(day(s[s.length - 1])) + ')' : 'worked days')
    + '; Attendance your last scheduled shifts.'
    + (w.vasTo && w.vasTo !== w.to ? ' QA, Talk Time and Attendance run to ' + esc(day(w.vasTo)) + ', from the VAS uploads.' : '');
}

/* ---------------------------------------------------------------- the rating card ---- */
/* r = me.rating (the engine's), d = the payload (drivers, minima, period). back = a leader's drill-down (no "Ask" button). */
function cardHTML(d, me, back) {
  var r = me && me.rating, h = '<div class="card vt-card" data-vt="card"><h2>Agent rating</h2>';
  if (!r) return h + '<p class="why">Your Vehicle Tracking rating has not been published yet.</p></div>';
  if (r.why === 'scheduling') return h + '<p class="why vt-sched">Scheduling agents are not rated yet: the uploads do not say which scheduler handled a sale.'
    + ' You are listed with your team, and your team\'s scheduling speed is below as context.</p>' + hrsHTML(d) + '</div>';
  /* spec 080: a scheduler makes no sales, so "appears with your first sale" would never come true — say what it waits for */
  if (!r.rated && me.sub === 'scheduling') return h + '<p class="why vt-notyet">Not rated yet. As a scheduler you are scored on your QA, Talk Time and Attendance, and none of them has data for this business month yet — never a 0.'
    + ' Your rating appears once your first worked day is loaded.</p>' + helpBtns(d, me, back, null) + '</div>';
  if (!r.rated) return h + '<p class="why vt-notyet">Not rated yet. You have no Vehicle Tracking sales in play in your business month so far, so there is nothing to rate — never a 0.'
    + ' Your rating appears with your first sale.</p>' + helpBtns(d, me, back, null) + '</div>';
  var F = (d.minima && d.minima.floor != null ? d.minima.floor : null), floorPct = F == null ? null : F * 100;
  var cls = r.adj >= 80 ? 'good' : r.adj >= 65 ? 'mid' : 'low', EP = effParts(r), noSales = (r.parts || []).filter(function (p) { return p.noSales; });
  h += '<div class="pg-score ' + cls + '"><b class="num">' + num(r.adj, 1) + '</b><small>out of 100</small></div>';
  h += '<h3 class="pg-verdict">' + esc(r.band || '') + (r.nextBand ? ' — ' + num(r.nextBand.gap, 1) + ' points from ' + esc(r.nextBand.label) : '') + '</h3>';
  var wk = null; EP.forEach(function (p) { if (p.measured && left(p) > 0 && (!wk || left(p) > left(wk))) wk = p; });
  h += '<p class="why">' + n0(r.onTarget) + ' of your ' + n0(r.measuredCount) + ' drivers are at target.'
    + (wk ? ' The most points sitting unclaimed are in <b>' + esc(drv(d, wk.k).label) + '</b> — ' + num(left(wk), 1) + ' of its ' + fmtW(wk.w) + '.' : '') + '</p>'
    + (noSales.length ? '<p class="why vt-nosales">As a scheduler you make no sales of your own, so ' + noSales.map(function (p) { return esc(drv(d, p.k).label); }).join(', ').replace(/, ([^,]*)$/, ' and $1')
      + ' are not part of your score. Your ' + EP.filter(function (p) { return p.measured; }).map(function (p) { return esc(drv(d, p.k).label); }).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' share the 100 points.</p>' : '');
  var un = EP.filter(function (p) { return !p.measured && !p.shownOnly && !p.noSales; });   // noSales rows are explained once, above
  var shownOnly = EP.filter(function (p) { return p.shownOnly; });
  /* a scheduler's card names only what they are scored on (owner, 8 Dec: "remove the ones that are not there") */
  if (noSales.length) h += '<div class="tiny2" style="margin-top:4px">' + schedWinWords(r) + ' Each is against the VAS target. It is never a ranking against your colleagues.'
    + (un.length ? ' ' + un.map(function (p) { return esc(drv(d, p.k).label) + ' is not measured yet (' + esc(p.why || 'no value yet') + ')'; }).join('; ') + ', so it carries none of your points.' : '') + '</div>';
  else h += '<div class="tiny2" style="margin-top:4px">Your rating uses the same measures as a VAS agent\'s, with fitment in place of GWP. ' + winWords(r)
    + ' Each is against the target for your sub-campaign and level. It is never a ranking against your colleagues.'
    + (r.budgetCycle && d.period && r.budgetCycle !== d.period.key ? ' The fitment target and the budgets below are ' + esc(monthOf(r.budgetCycle)) + '\'s: this business month\'s budget is not loaded yet.' : '')
    + shownOnly.map(function (p) { return ' ' + esc(drv(d, p.k).label) + ' is shown but not scored yet (' + esc(p.why || 'no target') + ').'; }).join('')
    + (r.convTargetCycle && d.period && r.convTargetCycle !== d.period.key ? ' The conversion target is ' + esc(monthOf(r.convTargetCycle)) + '\'s.' : '')
    + (un.length ? ' ' + un.map(function (p) { return esc(drv(d, p.k).label) + ' is not measured yet (' + esc(p.why || 'no value yet') + ')'; }).join('; ')
      + (un.length === 1 ? ', so it carries' : ', so they carry') + ' none of your points rather than counting against you; '
      + (EP.length - un.length === 1 ? 'your other driver carries its weight.' : 'the other drivers share its weight.') : '') + '</div>';
  h += '<div class="pg-drv">' + EP.map(function (p) { return rowHTML(d, p, floorPct); }).join('') + '</div>';
  if (!noSales.length) h += infoHTML(r.info);   // Missed / Cancelled / Fitments done are a seller's figures — a scheduler has none
  h += '<div class="tiny2" style="margin-top:6px">Each bar changes shade at half of your target. Points only start there, so the solid part is what you are being paid for.'
    + ((r.parts || []).some(function (p) { return p.dir === 'lower'; }) ? ' On ' + esc(drv(d, (r.parts.filter(function (p) { return p.dir === 'lower'; })[0] || {}).k).label) + ' lower is better: the bar fills as your figure comes DOWN to its target, and it is full at the target or below.' : '') + '</div>';
  var lev = EP.filter(function (p) { return p.measured && left(p) > 0.2; }).sort(function (a, b) { return left(b) - left(a); }).slice(0, 3);
  if (lev.length) h += '<div class="pg-cards">' + lev.map(function (p) {
    var lab = drv(d, p.k).label;
    return '<div class="pg-card vt-tip"><div class="t">' + esc(lab) + ' · ' + num(left(p), 1) + ' points available</div><p>'
      + (p.dir === 'lower' ? 'You are at ' + fmtDrv(p) + ' against a ceiling of ' + fmtTgt(p) + '. Bringing it down to ' + fmtTgt(p) + ' or below pays the full '
        : 'You are at ' + fmtDrv(p) + ' against ' + fmtTgt(p) + '. Reaching it pays the full ') + fmtW(p.w) + ' points for this row.</p></div>';
  }).join('') + '</div>';
  /* the tally is the rows themselves, added up — the shown points sum to the score by construction (effParts) */
  var M = EP.filter(function (p) { return p.measured; });
  h += '<div class="pg-tally">' + M.map(function (p) { return esc(drv(d, p.k).label) + ' ' + num(p.points, 1); }).join('  +  ') + '  =  ' + num(r.adj, 1) + ' out of 100</div>'
    + ((r.weightScored || 0) < 100 && !noSales.length ? '<div class="tiny2" style="text-align:right">The KPIs with no data yet are left out, and the others share their weight — so each one above is out of its share of 100.</div>' : '');
  return h + helpBtns(d, me, back, wk) + '</div>';
}
function rowHTML(d, p, floorPct) {
  var lab = drv(d, p.k).label, lower = p.dir === 'lower';
  var att = p.att == null ? 0 : Math.max(0, Math.min(100, p.att * 100)), F = floorPct == null ? 0 : floorPct;
  var pale = Math.min(att, F), solid = Math.max(0, att - F);
  var bar = p.measured ? '<span class="pg-bar2 ' + (p.onTarget ? 'ok' : 'short') + '"><i class="pale" style="width:' + pale + '%"></i>'
    + (solid > 0 ? '<i class="solid" style="left:' + F + '%;width:' + solid + '%"></i>' : '') + (att < F ? '<u class="tick" style="left:' + F + '%"></u>' : '') + '</span>'
    : '<span class="pg-bar2"></span>';
  /* nothing to show yet: say why in the value's place, never "— of no target" */
  var v = (p.value == null && !p.measured)
    ? '<span class="pg-v"><small>' + esc(p.why || 'no value yet') + '</small></span>'
    : '<span class="pg-v num">' + fmtDrv(p) + ' <small>' + (lower ? (p.target == null ? '' : 'max ' + fmtTgt(p)) : 'of ' + fmtTgt(p)) + '</small></span>';
  var pill = p.measured ? (p.onTarget ? '<span class="chip2 beat"><i></i>At target</span>' : '<span class="chip2 togo"><i></i>' + (lower ? 'Too high' : 'To go') + '</span>') : '';
  return '<div class="pg-row" data-k="' + esc(p.k) + '"><span class="pg-l">' + esc(lab) + (lower ? ' <small class="vt-lower">lower is better</small>' : '') + '</span>' + v + bar
    + '<span class="pg-chip">' + (p.measured ? '<b class="num">' + num(p.points, 1) + '</b> <small>/ ' + fmtW(p.w) + ' pts</small> '
      : '<b class="num">—</b> <small>' + (p.shownOnly ? '<span title="' + esc(p.why || '') + '">shown, not scored</span>' : 'not measured') + '</small> ') + pill + '</span></div>';
}
/* the unscored figures (vt-1.2): shown so nothing is hidden, with no pill, no bar and no points — an unscored figure must
   not look like a verdict. A missed or cancelled sale is a sale not fitted, so it already counts in Fitment Rate, once. */
function infoHTML(x) {
  if (!x) return '';
  var line = function (k, label, val, note) { return '<div class="vt-info-row" data-k="' + esc(k) + '" style="display:flex;justify-content:space-between;gap:12px;padding:4px 0"><span class="pg-l">' + esc(label) + '</span> <span class="pg-v num">' + val + (note ? ' <small>' + note + '</small>' : '') + '</span></div>'; };
  var pct = function (n, rate, bud) { return n0(n) + ' <small>(' + p1(rate) + ' of your sales' + (bud != null ? ', budget ' + p1(bud) : '') + ')</small>'; };
  return '<div class="vt-info" data-vt="info" style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line,#ddd)"><div class="tiny2"><b>For your information — not part of your score</b></div>'
    + line('missed', 'Missed', pct(x.missed, x.missRate, x.missBudget), '')
    + line('cancelled', 'Cancelled', pct(x.cancelled, x.canRate, x.canBudget), '')
    + line('fitDone', 'Fitments done this month', n0(x.fitDone), '')
    + '<div class="tiny2">A missed or cancelled sale is a sale that is not fitted, so it already lowers your Fitment Rate. It is not taken off a second time.</div></div>';
}
function helpBtns(d, me, back, wk) {
  return '<div class="pg-btns"><button class="btn2 jbtn" data-vthow="1">★ How the score works</button>'
    + (back ? '' : '<button class="btn2" data-vtview="progress" data-vtscroll="vtSessions">Open my session brief</button>'
      + '<button class="btn2 primary" data-vthelp="1">Ask ' + esc(firstName((me && me.tl) || '') || 'your team leader') + (wk ? ' to help with ' + esc(drv(d, wk.k).label.toLowerCase()) : ' for help') + '</button>') + '</div>';
}
function hrsHTML(d) {
  var t = d.teamHrs, h = t && t.hrsAhead; if (!h) return '';
  var B = [['h24', '24 h'], ['h48', '48 h'], ['h72', '72 h'], ['h72pIn', '72+ in cycle'], ['h72pOut', '72+ out cycle'], ['past', 'Past due']];
  return '<div class="scroller"><table class="tbl vt-hrs"><thead><tr><th class="l">' + esc(t.tl || 'Your team') + ' — open Scheduled</th>' + B.map(function (b) { return '<th>' + b[1] + '</th>'; }).join('') + '</tr></thead><tbody>'
    + '<tr><td class="l">' + n0(h.total) + ' booked</td>' + B.map(function (b) { return '<td class="num">' + n0(h[b[0]]) + (h.share && h.share[b[0]] != null ? ' <span class="sub2">' + p1(h.share[b[0]]) + '</span>' : '') + '</td>'; }).join('') + '</tr></tbody></table></div>';
}
function emptyHTML(d) {
  var prev = (d.cycles || []).filter(function (k) { return d.period && k < d.period.key; })[0];
  return '<div class="card vt-empty"><h2>Agent rating</h2><p class="why">No ' + esc(monthOf(d.period && d.period.key)) + ' figures yet — the first day lands after tomorrow morning\'s uploads.</p>'
    + (prev ? '<button class="btn2" data-vtcycle="' + esc(prev) + '">' + esc(monthOf(prev)) + ' (final)</button>' : '') + '</div>';
}

/* ---------------------------------------------------------------- the agent's own page ---- */
/* THE VAS AGENT'S TABS (Spec Kit 076, 2026-12-03 — owner: "VT agent analytics tabs must be the same as vas agent analytics
   tabs, because right now the score (my progress is with today)"): the labels and icons of agent/index.html's agent nav. */
var AGENT_VIEWS = ['month', 'calc', 'progress', 'links'];
function agentNav() { return [['month', 'Today', ICON.month], ['calc', 'Projected Commission', ICON.calc], ['progress', 'My Progress', ICON.prog], ['links', 'Links', ICON.links]]; }
/* My Progress, in the VAS card order (agent/index.html progressPage): who you are · the score · your help requests · your
   sessions · your support and coaching. pgHead / pgMyHelp / pgCoaching are the VAS cards themselves (they read ME, MYHELP and
   D.coaching, nothing VAS-only). The VT score and the VT session tables stand where the VAS ones stand; there is no Next best
   action — no VT ladder exists, and the score's "points available" boxes already name where the points are (FR-004). */
function progressHTML(d, me) {
  if (me.sub === 'scheduling' && me.sched) return (typeof pgHead === 'function' ? pgHead() : '') + cardHTML(d, me, false) + (typeof pgMyHelp === 'function' ? pgMyHelp() : '')
    + schedTablesHTML(d, me) + (typeof pgCoaching === 'function' ? pgCoaching() : '');
  return (typeof pgHead === 'function' ? pgHead() : '') + cardHTML(d, me, false) + (typeof pgMyHelp === 'function' ? pgMyHelp() : '')
    + '<div class="card" id="vtSessions"><h2>Your session brief — week by week</h2><p class="why">Sales are counted on the day a case first appears in the uploads; statuses are as at the latest upload.</p>' + weekTable(d, me) + '</div>'
    + '<div class="card"><h2>Day by day</h2>' + dayTable(d, me) + '</div>'
    + (typeof pgCoaching === 'function' ? pgCoaching() : '');
}
/* spec 080: a scheduler's week-by-week and day-by-day are THEIR BOOKINGS (sched.byWeek / byDay — the engine's), not the
   seller's sales columns, which for a scheduler are 0 by definition. Without a Schedulers Data file for the month there
   is nothing to tabulate, and the page says so once instead of drawing a grid of noughts. */
function schedTablesHTML(d, me) {
  var sc = me.sched || {}, mon = monthOf(d.period && d.period.key), to = d.period && (d.period.asOf || d.period.to);
  if (!sc.loaded) return '<div class="card" id="vtSessions"><h2>Your bookings — week by week</h2><p class="why">Your bookings are read from the <b>Schedulers Data</b> file, the only one that names who scheduled a case. None has been uploaded for '
    + esc(mon) + ' yet, so there is nothing to show here — your count is not known, not 0. It fills in once your team leader loads the ' + esc(mon) + ' Schedulers Data.</p></div>';
  var cols = [['Scheduled', 'scheduled'], ['Fitted', 'fitted'], ['Cancelled', 'cancelled'], ['Fitted %', 'fitRate', p1], ['Cancelled %', 'canRate', p1]];
  var weeks = (sc.byWeek || []).filter(function (w) { return !to || w.from <= to; }).slice().reverse();
  var days = (sc.byDay || []).filter(function (x) { return x.scheduled > 0; }).slice().reverse();
  return '<div class="card" id="vtSessions"><h2>Your bookings — week by week</h2><p class="why">The cases the Schedulers Data names you on, by the day each was sold; statuses are as at the latest upload.</p>'
    + table([['Week', function (w) { return esc(day(w.from) + ' – ' + day(w.to)); }]].concat(cols), weeks, 'vt-weeks') + '</div>'
    + '<div class="card"><h2>Day by day</h2>' + (days.length ? table([['Day', function (x) { return esc(dayName(x.d)); }]].concat(cols), days, 'vt-days')
      : '<p class="why">No booking of yours is in the file for this business month yet.</p>') + '</div>';
}
function weekTable(d, me) {
  var cols = [['Week', function (w) { return esc(w.label || (day(w.from) + ' – ' + day(w.to))); }], ['Sales', 'sales'], ['Fitted', 'fitted'], ['Scheduled', 'scheduled'], ['Missed', 'missed'],
    ['Cancelled', 'cancelled'], ['Fitted %', 'fitRate', p1], ['Missed %', 'missRate', p1], ['Cancelled %', 'canRate', p1], ['Fitments done', 'fitDone'], ['Working days', 'wd'], ['SPD', 'spd', n2], ['Target SPD', 'target', n2], ['% to target', 'toTarget', p1]];
  var weeks = (me.weeks || []).filter(function (w) { return d.period && w.from <= (d.period.asOf || d.period.to); });
  return table(cols, weeks.slice().reverse(), 'vt-weeks');
}
function dayTable(d, me) {
  var cols = [['Day', function (x) { return esc(dayName(x.d)); }], ['Sales', 'sales'], ['Fitted', 'fitted'], ['Scheduled', 'scheduled'], ['Missed', 'missed'], ['Cancelled', 'cancelled'],
    ['Fitments done', 'fitDone'], ['Missed appointments', 'missAppt'], ['Due to fit', 'due'], ['Fitted value', 'value', rv]];
  return table(cols, daysOf(d, me).slice().reverse(), 'vt-days');
}
function table(cols, rows, cls) {
  return '<div class="scroller"><table class="tbl ' + cls + '"><thead><tr>' + cols.map(function (c, i) { return '<th' + (i ? '' : ' class="l"') + '>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>'
    + rows.map(function (r) { return '<tr' + clsAttr(r.__cls) + '>' + cols.map(function (c, i) { return '<td class="' + (i ? 'num' : 'l') + '">' + cell(c, r) + '</td>'; }).join('') + '</tr>'; }).join('')
    + '</tbody></table></div>';
}
function cell(c, r) { if (typeof c[1] === 'function') return c[1](r); var v = r ? r[c[1]] : null; return (c[2] || n0)(v == null ? null : v); }
function agentPage() {
  var d = D, me = d.me || {};
  ME = { code: me.code, name: me.name, tl: me.tl, campaign: 'Vehicle Tracking', tenure: me.tenure };   // the Help Center reads ME
  if (AGENT_VIEWS.indexOf(VIEW) < 0) VIEW = 'month';   // a stored "My month" (brief) opens Today
  if (typeof MYHELP !== 'undefined' && !MYHELP && !d.__back && typeof myHelpLoad === 'function') myHelpLoad();
  var sub = d.empty ? 'Vehicle Tracking · ' + esc(monthOf(d.period && d.period.key)) + ' — no figures yet.'
    : 'Vehicle Tracking · your business month ' + esc(day(d.period && d.period.from)) + ' – ' + esc(day(d.period && d.period.to))
      + (d.period && d.period.stale ? ' — nothing uploaded for it yet.' : ', figures to ' + esc(day(d.period && d.period.asOf)) + '.');
  if (VT.back && d.period && d.period.key === VT.back) { VT.back = ''; VT.liveD = null; }   // the agent refresh brought the live month back
  var back = VT.back ? '<div class="card vt-back"><button class="btn2" data-vtcycle="">Back to ' + esc(monthOf(VT.back)) + '</button></div>' : '';
  var body;
  /* the calculator works on an empty month too: the brackets and the sheet are the thing an agent
     wants to see on the 1st, and emptyCyclePayload publishes the model precisely so it can. */
  if (VIEW === 'links') { sub = 'The systems you use every day — each opens in a new tab.'; body = typeof linksPage === 'function' ? linksPage() : ''; }
  else if (VIEW === 'calc') body = staleNoticeHTML(d) + calcHTML(d, me);
  /* My Progress on an empty month still carries what VAS always shows there — who you are, your help requests (an open one
     must stay closable on the 26th) and your coaching; only the figures wait (spec 076 review) */
  else if (VIEW === 'progress') body = staleNoticeHTML(d) + (d.empty
    ? (typeof pgHead === 'function' ? pgHead() : '') + emptyHTML(d) + (typeof pgMyHelp === 'function' ? pgMyHelp() : '') + (typeof pgCoaching === 'function' ? pgCoaching() : '')
    : progressHTML(d, me));
  else if (d.empty) body = emptyHTML(d);
  else body = staleNoticeHTML(d) + todayTopHTML(d, me);   // Today = the Today block only, as on VAS (spec 076)
  shell(esc(greeting()) + ', ' + esc(firstName(d.name || me.name)), sub, back + body, VIEW);
  /* the help-request buttons are wired by the VAS page only on its own render, which a VT page never reaches — the same
     three lines here (agent/index.html, VIEW==="progress") */
  if (VIEW === 'progress' && !d.__back && typeof MYHELP !== 'undefined' && typeof wireMyHelp === 'function') {
    if (MYHELP) { wireMyHelp(); if (Date.now() - MYHELP_AT > 45000) myHelpLoad(); }
  }
}

/* ---------------------------------------------------------------- the leader's and manager's figures ---- */
var COLS_ALL = [['Sales', 'sales'], ['Current', 'current', null, 'mtd'], ['Rollover', 'rollover', null, 'mtd'], ['Fitted', 'fitted'], ['Scheduled', 'scheduled'], ['Missed', 'missed'],
  ['Cancelled', 'cancelled'], ['Fitted %', 'fitRate', p1], ['Missed %', 'missRate', p1], ['Scheduled %', 'schedRate', p1], ['Cancelled %', 'canRate', p1], ['Cancellation budget %', 'canBudget', p1, 'mtd'], ['Fitments done', 'fitDone'],
  ['Missed appointments', 'missAppt'], ['Due to fit', 'due'], ['Working days', 'workingDays', null, 'mtd'], ['Working days', 'wd', null, 'weekly'],
  ['SPD', 'spd', n2, 'mtd weekly'], ['Target SPD', 'target', n2], ['% to target', 'toTarget', p1, 'mtd weekly'], ['Fitted value (incl VAT)', 'value', rv]];
function colsFor(view) { return COLS_ALL.filter(function (c) { return !c[3] || c[3].indexOf(view) >= 0; }); }
/* the window of an agent row / aggregate for a view: MTD, the chosen week, the chosen day */
function winOf(d, obj, view) {
  if (!obj) return null;
  if (view === 'mtd') return obj.mtd || null;
  if (view === 'weekly') { var w = (obj.weeks || []).filter(function (x) { return x.k === weekKey(d); })[0]; return w || null; }
  var days = daysOf(d, obj), k = dayKey(d); for (var i = 0; i < days.length; i++) if (days[i] && days[i].d === k) { var x = Object.assign({}, days[i]); x.target = obj.target != null ? obj.target : (obj.mtd && obj.mtd.target); return x; }
  return null;
}
function weekKey(d) { var ws = (d.weeks || []).filter(function (w) { return w.from <= ((d.period && d.period.asOf) || ''); }); var k = VT.week; return ws.some(function (w) { return w.k === k; }) ? k : (ws.length ? ws[ws.length - 1].k : ''); }
function dayKey(d) { var ds = d.dates || []; return ds.indexOf(VT.day) >= 0 ? VT.day : ds[ds.length - 1]; }
function ratingText(a) { var r = a.rating || {}; return r.why === 'scheduling' ? 'not rated in v1' : r.rated ? num(r.adj, 1) + ' · ' + r.band : 'not rated yet'; }
/* the Rating column's tooltip, from the payload's drivers (no rule literal here) */
function ratingTip(d) {
  var ds = (d && d.drivers) || [];
  return 'Out of 100: ' + ds.map(function (x) { return x.label + ' ' + x.w + ' points'; }).join(' + ') + '. Missed, Cancelled and Fitments done are shown as columns, not scored: a missed or cancelled sale is a sale not fitted, so it already lowers Fitment Rate.';
}
/* one report as data: the screen AND the export walk it (the house rule — the workbook never carries a column the screen does not) */
function report(d, view, scope) {
  var cols = colsFor(view), rows = [];
  var agents = (d.agents || []).slice().sort(function (x, y) { return String(x.tl).localeCompare(String(y.tl)) || String(x.sub).localeCompare(String(y.sub)) || String(x.name).localeCompare(String(y.name)); });
  agents.forEach(function (a) { rows.push({ label: a.name || a.code, code: a.code, tl: a.tl, sub: subLabel(a.sub), w: winOf(d, a, view), rating: view === 'mtd' ? ratingText(a) : null }); });
  var totals = (d.tlAgg || []).map(function (t) { return { label: t.tl + ' total', tl: t.tl, sub: (t.subs || []).map(subLabel).join(', '), w: winOf(d, t, view), cls: 'totrow' }; });
  if (scope !== 'team' && d.floor) {
    var un = d.floor.unmatched;
    if (un && un.sellers && view === 'mtd') totals.push({ label: 'Unmatched sellers (' + n0(un.sellers) + ')', tl: '', sub: '', w: { sales: un.cases }, cls: 'totrow' });
    totals.push({ label: 'Floor total', tl: '', sub: '', w: winOf(d, d.floor, view), cls: 'totrow' });
  }
  return { cols: cols, rows: rows, totals: totals, view: view, ratingTip: ratingTip(d) };
}
function reportTable(rep, scope) {
  var head = ['Agent', 'Team leader', 'Sub-campaign'].concat(rep.cols.map(function (c) { return c[0]; })).concat(rep.view === 'mtd' ? ['Rating'] : []);
  var line = function (r) { return '<tr' + clsAttr(r.cls) + (r.code ? ' data-vtcb="' + esc(r.code) + '"' : '') + '><td class="l">' + (r.code ? '<button class="lnk" data-vtcb="' + esc(r.code) + '">' + esc(r.label) + '</button>' : '<b>' + esc(r.label) + '</b>') + '</td>'
    + '<td class="l">' + esc(r.tl || '') + '</td><td class="l">' + esc(r.sub || '') + '</td>' + rep.cols.map(function (c) { return '<td class="num">' + cell(c, r.w || {}) + '</td>'; }).join('')
    + (rep.view === 'mtd' ? '<td class="l">' + esc(r.rating || '') + '</td>' : '') + '</tr>'; };
  return '<div class="scroller"><table class="tbl vastbl vt-rep" data-vtrep="' + rep.view + '"><thead><tr>' + head.map(function (h, i) { return '<th' + (i < 3 ? ' class="l"' : '') + (h === 'Rating' && rep.ratingTip ? ' title="' + esc(rep.ratingTip) + '" data-vt="rating-th"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>'
    + rep.rows.map(line).join('') + rep.totals.map(line).join('') + '</tbody></table></div>';
}
function aggTable(d, title, items) {
  var cols = colsFor('mtd').filter(function (c) { return c[1] !== 'workingDays'; });
  return '<div class="card"><h3>' + esc(title) + '</h3>' + table([[title, function (r) { return esc(r.name); }]].concat(cols.map(function (c) { return [c[0], function (r) { return cell(c, r.w || {}); }]; })),
    items.map(function (it) { return { name: it.name, w: it.obj && it.obj.mtd, __cls: it.cls || '' }; }), 'vt-agg') + '</div>';
}
function hrsTable(d, scope) {
  var B = [['h24', '24 h'], ['h48', '48 h'], ['h72', '72 h'], ['h72pIn', '72+ in cycle'], ['h72pOut', '72+ out cycle'], ['past', 'Past due']], bud = (d.budgets && d.budgets.hrsShare) || {};
  var items = (d.tlAgg || []).map(function (t) { return { name: t.tl + ' (team)', h: t.hrsAhead }; });
  if (scope !== 'team') { Object.keys(SUBS).forEach(function (s) { if (d.subAgg && d.subAgg[s]) items.push({ name: SUBS[s] + ' (sub-campaign)', h: d.subAgg[s].hrsAhead }); }); if (d.floor) items.push({ name: 'Floor', h: d.floor.hrsAhead }); }
  return '<div class="card"><h3>Hrs Ahead — open Scheduled cases</h3><p class="why">Each share sits beside its scheduling budget. Teams' + (scope === 'team' ? '' : ', sub-campaigns and the floor') + ' only — it is the schedulers\' queue, not a seller\'s figure.</p>'
    + table([['Level', function (r) { return esc(r.name); }], ['Open scheduled', function (r) { return n0(r.h && r.h.total); }]].concat(B.map(function (b) {
      return [b[1], function (r) { var h = r.h || {}; return n0(h[b[0]]) + ' <span class="sub2">' + p1(h.share && h.share[b[0]]) + (bud[b[0]] != null ? ' / ' + p1(bud[b[0]]) : '') + '</span>'; }]; })), items, 'vt-hrsrep') + '</div>';
}
function pickers(d, view) {
  var cyc = '<select class="ctrl" data-vtpick="cycle"><option value="">' + esc(monthOf(d.period && d.period.key)) + (VT.cycle ? '' : ' (live)') + '</option>'
    + (d.cycles || []).filter(function (k) { return !d.period || k !== d.period.key; }).map(function (k) { return '<option value="' + esc(k) + '">' + esc(monthOf(k)) + ' (final)</option>'; }).join('') + '</select>';
  if (VT.cycle) cyc = '<select class="ctrl" data-vtpick="cycle"><option value="">Back to the live month</option><option value="' + esc(VT.cycle) + '" selected>' + esc(monthOf(VT.cycle)) + '</option></select>';
  var extra = '';
  if (view === 'weekly') extra = '<select class="ctrl" data-vtpick="week">' + (d.weeks || []).filter(function (w) { return w.from <= ((d.period && d.period.asOf) || ''); }).map(function (w) { return '<option value="' + esc(w.k) + '"' + (w.k === weekKey(d) ? ' selected' : '') + '>Week of ' + esc(w.label) + '</option>'; }).join('') + '</select>';
  if (view === 'daily') extra = '<select class="ctrl" data-vtpick="day">' + (d.dates || []).slice().reverse().map(function (x) { return '<option value="' + esc(x) + '"' + (x === dayKey(d) ? ' selected' : '') + '>' + esc(dayName(x)) + '</option>'; }).join('') + '</select>';
  return cyc + extra;
}
function toolbar(tabs, active, d, view) {
  return '<div class="rep-bar"><div class="seg" id="reportTabs" role="tablist">' + tabs.map(function (t) { return '<button class="pill' + (t[0] === active ? ' on' : '') + '" role="tab" data-report="' + t[0] + '">' + esc(t[1]) + '</button>'; }).join('') + '</div>'
    + '<div class="rep-tools">' + pickers(d, view) + '<span class="rep-stamp">Published ' + esc(stampOf(d)) + '</span><button class="btn2" data-vtexport="' + active + '">&#8595; Export</button></div></div>';
}
function stampOf(d) { try { return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d.updatedAt)); } catch (e) { return '—'; } }
function tabsForTeam() { return typeof visibleReportTabs === 'function' ? visibleReportTabs() : TL_TABS; }   // the VAS tabs + the VT ones (the hook below appends them)
function teamPage(view) {
  var d = VT.team, t = TL_TABS.filter(function (x) { return x[0] === view; })[0], v = t[2];
  if (!d) { shell(esc(greeting()) + ', ' + esc(firstName(D.name)), 'Vehicle Tracking', '<div class="card"><p class="why">Reading the Vehicle Tracking figures…</p></div>', 'reports'); ensureScope(true); return; }
  var body = d.empty ? toolbar(tabsForTeam(), view, d, v) + emptyHTML(d)
    : toolbar(tabsForTeam(), view, d, v) + '<div class="card"><h3>' + esc(d.team || 'Your team') + ' — ' + esc(t[1]) + '</h3>' + reportTable(report(d, v, 'team'), 'team') + '</div>' + (v === 'mtd' ? hrsTable(d, 'team') : '');
  shell(esc(greeting()) + ', ' + esc(firstName(D.name)), 'Your team\'s Vehicle Tracking ' + esc(t[1].replace(/^VT /, '').toLowerCase()) + ' — ' + esc(monthOf(d.period && d.period.key)) + ', business month ' + esc(day(d.period && d.period.from)) + ' – ' + esc(day(d.period && d.period.to)) + '.', body, 'reports');
  wireAll();
}
function cmPage(view) {
  var d = VT.team, t = CM_TABS.filter(function (x) { return x[0] === view; })[0], v = t[2];
  if (!d) { shell('Vehicle Tracking', '', '<div class="card"><p class="why">Reading the Vehicle Tracking figures…</p></div>', view); ensureScope(true); return; }
  var fl = d.floor && d.floor.mtd, body;
  if (d.empty) body = toolbar(CM_TABS, view, d, v) + emptyHTML(d);
  else {
    var tiles = '<div class="kpi-grid">' + kpi('🚗', 'var(--blue-soft)', 'In-play sales', n0(fl && fl.sales), '', 'Current ' + n0(fl && fl.current) + ' · rollover ' + n0(fl && fl.rollover))
      + kpi('🔧', 'var(--green-soft)', 'Fitted rate', p1(fl && fl.fitRate), '', n0(fl && fl.fitted) + ' fitted · ' + n0(fl && fl.fitDone) + ' fitments done')
      + kpi('⏰', 'var(--amber-soft)', 'Missed rate', p1(fl && fl.missRate), '', n0(fl && fl.missed) + ' missed · lower is better')
      + kpi('✖', 'var(--amber-soft)', 'Cancellation rate', p1(fl && fl.canRate), '', n0(fl && fl.cancelled) + ' cancelled · budget ' + p1(fl && fl.canBudget) + ' · lower is better')
      + kpi('🎯', 'var(--blue-soft)', '% to target', p1(fl && fl.toTarget), '', 'SPD ' + n2(fl && fl.spd) + ' against ' + n2(fl && fl.target)) + '</div>';
    var subs = Object.keys(SUBS).filter(function (s) { return d.subAgg && d.subAgg[s]; }).map(function (s) { return { name: SUBS[s], obj: d.subAgg[s] }; }).concat([{ name: 'Floor total', obj: d.floor, cls: 'totrow' }]);
    var leads = Object.keys(d.leadAgg || {}).sort(function (a, b) { return (!!d.leadAgg[a].members - !!d.leadAgg[b].members) || String(d.leadAgg[a].label).localeCompare(d.leadAgg[b].label); })
      .map(function (k) { return { name: d.leadAgg[k].label + (d.leadAgg[k].members ? ' (group)' : ''), obj: d.leadAgg[k], cls: d.leadAgg[k].members ? 'totrow' : '' }; });
    body = toolbar(CM_TABS, view, d, v) + (v === 'mtd' ? tiles : '')
      + (v === 'mtd' ? aggTable(d, 'Sub-campaigns', subs) + aggTable(d, 'Lead sources', leads) : '')
      + '<div class="card"><h3>Agents and team leaders — ' + esc(t[1]) + '</h3>' + reportTable(report(d, v, 'campaign'), 'campaign') + '</div>' + (v === 'mtd' ? hrsTable(d, 'campaign') : '');
  }
  shell('Vehicle Tracking', esc(D.name || '') + ' · Campaign Manager · ' + esc(monthOf(d.period && d.period.key)) + ' business month ' + esc(day(d.period && d.period.from)) + ' – ' + esc(day(d.period && d.period.to)), body, 'cm_vt');
  wireAll();
}

/* ---------------------------------------------------------------- export (.xlsx), the screen's own rows ---- */
function exportReport(which) {
  var d = VT.team, tab = TL_TABS.concat(CM_TABS).filter(function (t) { return t[0] === which; })[0];
  if (!d || !tab || !window.XLSX) { toast(!window.XLSX ? 'Spreadsheet library not loaded — refresh and retry' : 'Nothing to export yet'); return null; }
  var rep = report(d, tab[2], CM_TABS.indexOf(tab) >= 0 ? 'campaign' : 'team');
  var head = ['Agent', 'CB', 'Team leader', 'Sub-campaign'].concat(rep.cols.map(function (c) { return c[0]; })).concat(rep.view === 'mtd' ? ['Rating'] : []);
  var val = function (c, w) { var v = w ? w[c[1]] : null; return typeof v === 'number' && isFinite(v) ? v : '—'; };
  var aoa = [head].concat(rep.rows.concat(rep.totals).map(function (r) { return [r.label, r.code || '', r.tl || '', r.sub || ''].concat(rep.cols.map(function (c) { return val(c, r.w); })).concat(rep.view === 'mtd' ? [r.rating || ''] : []); }));
  var per = rep.view === 'weekly' ? 'week of ' + weekKey(d) : rep.view === 'daily' ? dayKey(d) : monthOf(d.period && d.period.key);
  var label = { mtd: 'Month to date', weekly: 'Weekly', daily: 'Daily' }[rep.view];
  var name = ('TL VT ' + label + ' - ' + (d.team || 'Vehicle Tracking') + ' - ' + per).replace(/[\\\/:*?"<>|]+/g, '-') + '.xlsx';
  var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), ('VT ' + label).slice(0, 31));
  window.__vtLastExport = { name: name, sheets: [{ name: ('VT ' + label).slice(0, 31), aoa: aoa }] };
  XLSX.writeFile(wb, name); toast('Vehicle Tracking ' + label + ' exported (.xlsx)');
  return window.__vtLastExport;
}

/* ---------------------------------------------------------------- loading + the overlays ---- */
function teamScope() { return !!(D && !D.me && !isVt(D) && (D.role === 'team_leader' || D.scope === 'team' || D.scope === 'all' || D.scope === 'campaign')); }
function ensureScope(force) {
  if (VT.busy || !teamScope() || (!force && VT.teamAt && Date.now() - VT.teamAt < 120000)) return;   // once per 2 minutes, with or without VT rows (a VAS leader is asked once, not on every render)
  VT.busy = true;
  api('/api/portal/vt/overview' + (VT.cycle ? '?cycle=' + encodeURIComponent(VT.cycle) : '')).then(function (r) {
    VT.busy = false; VT.teamAt = Date.now();
    var had = !!VT.team;
    VT.team = r.ok && r.json && r.json.scorecard === 'vt' && (r.json.agents || []).length ? r.json : null;
    if (VT.team || had) render();
  }, function () { VT.busy = false; });
}
function overlay(html) {
  var old = document.getElementById('vtOv'); if (old) old.remove();
  var ov = document.createElement('div'); ov.className = 'help-ov'; ov.id = 'vtOv';
  ov.innerHTML = '<div class="help-box" style="max-width:900px"><div class="help-h" style="display:flex;justify-content:space-between;align-items:center"><b>Vehicle Tracking</b><button class="help-x" id="vtOvX">✕</button></div>' + html + '</div>';
  document.body.appendChild(ov);
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
  document.getElementById('vtOvX').onclick = function () { ov.remove(); };
  return ov;
}
function howHTML(d) {
  var m = d.minima || {}, ds = d.drivers || [];
  return '<div class="vt-how"><p class="why">Your Vehicle Tracking rating is out of 100 and is built from ' + n0(ds.length) + ' drivers, each worth a share of the points:</p><ul>'
    + ds.map(function (x) { return '<li><b>' + esc(x.label) + '</b> — ' + n0(x.w) + ' points. ' + esc(x.note || '') + (x.dir === 'lower' ? ' Lower is better: you reach its target by coming in at or under it.' : '') + '</li>'; }).join('') + '</ul>'
    + '<p class="why">Every outcome counts once. Once a sale is booked it ends up fitted or not, so a missed or cancelled sale lowers your Fitment Rate and nothing else. Your missed and cancelled sales and your fitments done are shown under the drivers for your information, but they are not scored on their own: scoring them as well would take points off twice for the same sale.</p>'
    + '<p class="why">Each driver compares your own figure with your own target. Points start once you are at half of the target and grow until you reach it; at or past the target you get the driver\'s full points. The score is the points you have earned out of the points that could be earned.</p>'
    + '<p class="why">These are the same measures a VAS agent is scored on, with fitment in place of GWP, scored the same way. Fitment Rate and Conversion are worked out over your business month to date — the whole month, because a sale is usually fitted a few days after it is made. Target Achievement, QA and Talk Time are your last five worked days, and Attendance your last five scheduled shifts, exactly as on a VAS card.'
    + ' Fitment Rate needs at least ' + n0(m.cases) + ' sales in play; a driver with nothing to measure yet (no QA evaluation, no dialler or register day, no conversion target for the month) is shown but not scored, and the others share its weight — it never counts against you. There are no penalties, and you are never ranked against your colleagues.</p>'
    + '<p class="why">A cancelled sale: when the BI Inactive file shows its contract was cancelled, or the schedulers mark it Cancelled, it counts as Cancelled from that day. (Before BI Inactive was loaded, a Scheduled or Missed sale in neither of a day\'s two files counted as Cancelled.) A cancelled sale is still a sale; it is not fitted, so it lowers your Fitment Rate. It still counts in your sales per day, and it is no longer a Missed (or Scheduled) case. Cancellations are shown, not scored: there is no cancellation driver. If a later file carries the sale again, it goes back to that file\'s status.</p></div>';
}
function openAgent(cb) {
  var ov = overlay('<p class="why">Reading the Vehicle Tracking card…</p>');
  api('/api/portal/vt/agent?cb=' + encodeURIComponent(cb) + (VT.cycle ? '&cycle=' + encodeURIComponent(VT.cycle) : '')).then(function (r) {
    if (!document.body.contains(ov)) return;
    var box = ov.querySelector('.help-box');
    if (!r.ok) { box.insertAdjacentHTML('beforeend', '<p class="why">' + esc((r.json && r.json.error) || 'This card could not be read.') + '</p>'); return; }
    VT.detail = r.json;
    box.innerHTML = box.firstChild.outerHTML + '<h3>' + esc(r.json.me && r.json.me.name) + ' <span class="sub2">' + esc(r.json.me && r.json.me.code) + ' · ' + esc(subLabel(r.json.me && r.json.me.sub)) + '</span></h3>' + todayTopHTML(r.json, r.json.me, true) + cardHTML(r.json, r.json.me, true);
    box.querySelector('#vtOvX').onclick = function () { ov.remove(); };
  });
}
function wireAll() {
  if (typeof wireShell === 'function') { /* shell() already wired the frame */ }
  if (typeof wireReports === 'function') wireReports();
  Array.prototype.forEach.call(document.querySelectorAll('[data-vtpick]'), function (s) {
    s.onchange = function () { var k = s.getAttribute('data-vtpick');
      if (k === 'cycle') { VT.cycle = s.value; VT.team = null; ensureScope(true); render(); } else { VT[k] = s.value; render(); } };
  });
}
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', function (e) {
  var t = e.target && e.target.closest ? e.target : null; if (!t) return;
  var b = t.closest('[data-vthow]'); if (b) { overlay(howHTML(VT.detail && document.getElementById('vtOv') ? VT.detail : (isVt(D) ? D : VT.team || D))); return; }
  b = t.closest('[data-vthelp]'); if (b) { if (typeof openHelp === 'function') openHelp(); return; }
  /* the Today tiles and their drill-down (2026-12-02). Only on a VT agent's page: the VAS tiles keep wireDrill(). */
  b = t.closest('.vt-tiles .ac-tile[data-drill]'); if (b && isVt(D)) { e.stopPropagation(); openVtDrill(b.getAttribute('data-drill')); return; }
  /* the what-if pills (spec 075): VAS wires its own with wireWhatIf(); a VT agent's page is drawn by shell() and never
     runs it, so they are delegated here — only on a VT agent's page */
  b = t.closest('#wpills .pill'); if (b && isVt(D)) { VT.extra = parseInt(b.getAttribute('data-n'), 10) || 1; vtCalcRefresh(); return; }
  b = t.closest('[data-vtask]'); if (b) { var ov = document.getElementById('drillOv'); if (ov) ov.remove(); if (typeof openHelp === 'function') openHelp(b.getAttribute('data-vtask')); return; }
  b = t.closest('[data-vtview]'); if (b) { VIEW = b.getAttribute('data-vtview'); render();
    var sc = b.getAttribute('data-vtscroll'), el = sc && document.getElementById(sc); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); return; }
  b = t.closest('[data-vtexport]'); if (b) { exportReport(b.getAttribute('data-vtexport')); return; }
  b = t.closest('[data-vtcycle]'); if (b) { askCycle(b.getAttribute('data-vtcycle')); return; }
  b = t.closest('button[data-vtcb]'); if (b) { e.stopPropagation(); openAgent(b.getAttribute('data-vtcb')); }
}, true);
/* the two typed figures on the Projected Commission page. DELEGATED, like the click handler above, because the agent
   page is drawn by shell() and never runs wireAll() — an onchange assigned at render would simply never exist. They
   are view state, never saved and never published: the opt-in share is in no VT file, and "extra sales a day" is a
   what-if, not a fact. A cleared opt-in box goes back to null — unmeasured — and never to a nought, because a typed
   0 % is the −20 % penalty and an empty box is not. */
function setCalc(el) {
  var k = el.getAttribute('data-vtcalc'), raw = String(el.value).trim();
  if (k === 'optIn' || k === 'referral') VT[k] = raw === '' || isNaN(+raw) ? null : Math.max(0, +raw) / 100;
  else VT.extra = raw === '' || isNaN(+raw) ? 0 : Math.max(0, Math.round(+raw));
  vtCalcRefresh();   // in place, like VAS — never a full re-render under the agent's cursor
}
/* live as the agent types, as VAS wireTool listens on 'input' — not only when the box is left ('change' below) */
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('input', function (e) {
  var t = e.target; if (t && t.getAttribute && t.getAttribute('data-vtcalc')) setCalc(t);
}, true);
/* a tile is a button for the keyboard too, as on the VAS page (Enter or Space opens the drill-down) */
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('keydown', function (e) {
  var t = e.target; if (!t || !t.closest || (e.key !== 'Enter' && e.key !== ' ')) return;
  var b = t.closest('.vt-tiles .ac-tile[data-drill]'); if (!b || !isVt(D)) return;
  e.preventDefault(); openVtDrill(b.getAttribute('data-drill'));
}, true);
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('change', function (e) {
  var t = e.target; if (t && t.getAttribute && t.getAttribute('data-vtcalc')) setCalc(t);
}, true);
/* the agent's "(final)" link and "Back to …": the history key of a closed business month, then the live one */
function askCycle(key) {
  if (!isVt(D)) { VT.cycle = key || ''; VT.team = null; ensureScope(true); render(); return; }
  var live = VT.liveD || D;
  if (!key) { if (VT.liveD) { D = VT.liveD; VT.liveD = null; VT.back = ''; } render(); return; }
  api('/api/portal/vt/overview?cycle=' + encodeURIComponent(key)).then(function (r) {
    if (!r.ok || !r.json || r.json.scorecard !== 'vt') { toast((r.json && r.json.error) || 'Those figures are not published.'); return; }
    /* spec 076: the history answer carries no Links and no coaching (coaching is a 90-day window, not a month figure) —
       the live copies stay on the page, so My Progress and Links read the same on a "(final)" month */
    if (live.links && !r.json.links) r.json.links = live.links;
    if (live.coaching && !r.json.coaching) r.json.coaching = live.coaching;
    VT.liveD = live; VT.back = live.period && live.period.key; D = r.json; if (AGENT_VIEWS.indexOf(VIEW) < 0) VIEW = 'month'; render();
  });
}

/* ---------------------------------------------------------------- the hooks agent/index.html calls ---- */
TL_TABS.forEach(function (t) { if (TL_VIEWS.indexOf(t[0]) < 0) TL_VIEWS.push(t[0]); if (LIVE_SAFE_VIEWS.indexOf(t[0]) < 0) LIVE_SAFE_VIEWS.push(t[0]); });
CM_TABS.forEach(function (t) { if (CM_VIEWS.indexOf(t[0]) < 0) CM_VIEWS.push(t[0]); });
/* ---------------------------------------------------------------- Today (owner 2026-12-02) ----
 * "yes build it out like the vas today". The VAS Today, piece for piece, in the VAS page's own markup: who you are,
 * the KPI tiles with ON TRACK / WATCH / FOCUS and a drill-down, your number for today, your last session and momentum,
 * how you are tracking, and a pointer to Projected Commission. Then the VT rating card, as before.
 *
 * EVERY JUDGEMENT IS THE ENGINE'S (me.today, VTEngine.todayFor): which band a tile is in, whether team-leader help is
 * recommended and why, the daily ask, the run, the tracking verdict. A tile is read off the rating card beneath it, so
 * the two can never disagree. This file words them and holds no band, no threshold and no rule (verify-vt-rules). */
var WIN_WORDS = { month: 'business month to date', sessions: 'your last worked days', shifts: 'your last scheduled shifts' };
function partOf(me, k) { return ((me.rating && me.rating.parts) || []).filter(function (p) { return p.k === k; })[0] || null; }
function drvLabel(d, k) { return ((d.drivers || []).filter(function (x) { return x.k === k; })[0] || {}).label || k; }
function vtHead(d, me) {
  var r = me.rating || {}, t = me.today || {}, n = t.number || {};
  return '<div class="ac-head"><div style="flex:1;min-width:220px">'
    + '<div class="ac-nm">' + esc(me.name || d.name || '') + ' <span class="ac-cd">' + esc(me.code || '') + '</span></div>'
    + '<div class="ac-meta">Vehicle Tracking' + (me.sub ? ' · ' + esc(subLabel(me.sub)) : '') + (me.tenure ? ' · ' + esc(me.tenure) : '')
    + (me.tl ? ' · Team leader: ' + esc(me.tl) : '') + ' · ' + esc(day(d.period && d.period.from)) + ' – ' + esc(day(d.period && d.period.to))
    + (n.daysTotal != null ? ' · ' + n0(n.daysDone) + ' of ' + n0(n.daysTotal) + ' working days worked' : '') + '</div>'
    + (POS_WHY[me.positionWhy] ? '<div class="ac-meta vt-nopos">' + esc(POS_WHY[me.positionWhy](d)) + '</div>' : '') + '</div>'
    + posBoxes(me)
    + (r.rated ? '<div class="ac-box"><div class="v">' + esc(n1(r.adj)) + '</div><div class="k">OUT OF 100' + (r.band ? ' · ' + esc(String(r.band).toUpperCase()) : '') + '</div></div>' : '')
    /* spec 080: a scheduler's box is their scheduled cases (— while the Schedulers Data is missing), never "0 sales" */
    + (n.unit === 'scheduled' ? '<div class="ac-box"><div class="v">' + (n.sales == null ? '—' : esc(n0(n.sales))) + '</div><div class="k">SCHEDULED THIS MONTH</div></div>'
      : '<div class="ac-box"><div class="v">' + esc(n0(n.sales)) + '</div><div class="k">SALES THIS MONTH</div></div>')
    + '</div>';
}
/* why there is no position (the engine's positionWhy), in words — never a blank or a "0 of M" */
var POS_WHY = {
  scheduling: function () { return 'Schedulers book installs, so they are not ranked on fitments.'; },
  nosheet: function () { return 'Your sub-campaign has no commission sheet, so you are not ranked on fitments. Your team leader can check your sub-campaign on the Agent List.'; },
  empty: function (d) { return 'No ' + monthOf(d && d.period && d.period.key) + ' fitments are in yet, so nobody is ranked yet.'; }
};
/* where the agent stands (spec 080): the VAS agentHead boxes, by FITMENTS — the engine ranked, this only paints */
function posBoxes(me) {
  var P = me.position; if (!P || !P.team || !P.floor) return '';
  var box = function (x, where) { return x && x.pos ? '<div class="ac-box vt-pos"><div class="v">#' + n0(x.pos) + '</div><div class="k">OF ' + n0(x.n) + ' ' + where + ' · BY FITMENTS</div></div>' : ''; };
  return box(P.team, 'IN TEAM') + box(P.floor, 'ON FLOOR');
}
/* "Where you stand" on Today (spec 080 US2): the VAS standHTML card, by fitments done. Colleagues are never named; the
   comparison is the anonymous mean of the sellers on the agent's OWN commission sheet (the engine's sheetAvg), left
   out when nobody else is on it. The trend is the engine's verdict (rule `position.trendBand`). */
function vtStandHTML(d, me, back) {
  var P = me.position; if (back || !P || !P.team || !P.floor) return '';
  var t = P.trend ? P.trend.dir || 'flat' : null, tl = { up: 'Climbing', down: 'Off last week\'s pace', flat: 'Steady' }[t] || 'Steady', ti = { up: '▲', down: '▼', flat: '▬' }[t] || '▬';
  var g = me.commPlan && d.sheetAvg ? d.sheetAvg[me.commPlan] : null, mine = (me.mtd && me.mtd.fitDone) || 0, cmp = '';
  if (g && g.n > 1) {
    var diff = Math.round((mine - g.fitDone) * 10) / 10, abs = Math.abs(diff), f = function (v) { return v % 1 ? n1(v) : n0(v); };
    cmp = '<p class="why vt-stand-avg" style="margin:14px 0 0">Others on your sheet (' + esc(planLabel(me.commPlan)) + ') are averaging ' + f(g.fitDone) + ' ' + fitWord(g.fitDone) + ' this month. '
      + (diff >= 0 ? 'You are <b style="color:var(--green)">' + f(abs) + ' ahead</b> of that.' : 'You are ' + f(abs) + ' off that pace — very catchable.') + '</p>';
  }
  return '<div class="card vt-stand"><h2>Where you stand</h2>'
    + '<p class="why">Your position by fitments done this business month, among the agents on a commission sheet. Everyone else\'s figures stay private.</p>'
    + '<div class="rankrow">'
    + '<div class="rank"><div class="pos num">' + n0(P.team.pos) + '<small> of ' + n0(P.team.n) + '</small></div><div class="lab">in your team</div></div>'
    + '<div class="rank"><div class="pos num">' + n0(P.floor.pos) + '<small> of ' + n0(P.floor.n) + '</small></div><div class="lab">across the VT floor</div></div>'
    + '</div>' + (t ? '<div class="trend ' + esc(t) + '">' + ti + ' ' + esc(tl) + '</div>' : '') + cmp + '</div>';
}
/* the six month-to-date tiles (spec 075): the VAS tile set with its money tiles swapped for VT's */
var TILE_LABELS = { targetAch: 'Target achieved', fitted: 'Fitments done', fitRate: 'Fitment rate', avgPremium: 'Average premium', qa: 'QA score', attendance: 'Attendance',
  /* spec 080: a scheduler's own month (today.schedTiles) */
  scheduled: 'Cases scheduled', schedFitted: 'Fitted (your bookings)', schedFitRate: 'Fitment rate (your bookings)', schedCanRate: 'Cancelled (your bookings)', talk: 'Talk time' };
var SCHED_TILES = { scheduled: 1, schedFitted: 1, schedFitRate: 1, schedCanRate: 1, talk: 1 };
function tileLabel(k) { return TILE_LABELS[k] || k; }
function tileFmt(t, v) { return v == null ? null : t.unit === 'pct' ? num(v, 1) + '%' : t.unit === 'rand' ? moneyR(v) : t.unit === 'min' ? n0(v) + ' min' : n0(v); }
/* a leader's view of an agent (back) reads about the agent: "they / their", never "you" (spec 075 FR-019) */
function who(back) { return back ? { you: 'they', You: 'They', your: 'their', Your: 'Their', them: 'them' } : { you: 'you', You: 'You', your: 'your', Your: 'Your', them: 'you' }; }
function vtTiles(d, me, back) {
  var td = me.today || {}, tiles = td.tiles || [], w = td.window, P = who(back);
  if (!tiles.length || typeof acTile !== 'function') return '';
  /* THE KPIs READ WHILE THE VT UPLOADS ARE BEHIND (owner 2026-12-02: "the kpi need to read on the VT today as well"): in a
     stale month the engine attaches the month just closed (today.prev) for the four sales and fitment tiles; they show
     its final figures and verdicts, labelled, and do not drill (a closed month's tile is not something to act on today).
     QA and Attendance are always this month's — they read the attendance register, not the VT uploads. */
  var prev = d.period && d.period.stale && td.prev, pm = prev ? monthOf(prev.key) : '', fromPrev = {};
  if (prev) (prev.tiles || []).forEach(function (x) { fromPrev[x.k] = x; });
  /* the two windows, said out loud (FR-014): these tiles are the month so far; the rating card keeps its own */
  var line = prev
    ? 'Sales and fitment tiles show ' + esc(pm) + ' (final) — the newest Vehicle Tracking figures — until ' + esc(monthOf(d.period.key)) + '’s uploads land. '
      + 'QA and Attendance are this business month' + (w ? ' (' + esc(day(w.from)) + ' – ' + esc(day(w.to)) + ')' : '') + ', from the attendance register.'
    : w ? 'These tiles are ' + P.your + ' business month to date (' + esc(day(w.from)) + ' – ' + esc(day(w.to))
      + '). ' + P.Your + ' rating further down uses its own windows, named on the card.' : 'Nothing is counted for this business month yet.';
  return '<p class="why vt-window">' + line + '</p>'
    + '<div class="ac-tiles vt-tiles">' + tiles.map(function (t0) {
      var old = fromPrev[t0.k], t = old || t0, val = tileFmt(t, t.value);
      var sub = old ? esc(pm) + ' (final) · ' + (t.status === 'none' ? (t.why || 'no figure') : t.status === 'shown' ? 'not scored' : 'target ' + tileFmt(t, t.target))
        : t.status === 'none' ? 'No figure yet — ' + (t.why || 'nothing to measure')
        : t.status === 'shown' ? 'Shown, not scored — ' + (t.k === 'avgPremium' ? 'your commission sheet carries no premium floor' : 'no target is set')
        : 'Target ' + tileFmt(t, t.target) + ' · business month to date';
      /* a scheduler's booking tiles do not open the sales drill-down (it words sales and sessions) */
      var h = acTile(tileLabel(t.k).toUpperCase(), esc(val == null ? '—' : val), sub, t.status === 'shown' ? 'none' : t.status, back || old || SCHED_TILES[t.k] ? null : t.k);
      /* acTile knows four pills; a figure with no target must not wear NO DATA (a figure and "no figure" never share a tile) */
      return t.status === 'shown' ? h.replace('>NO DATA<', '>NOT SCORED<') : h;
    }).join('') + '</div>';
}
/* "Your number for today" — the VAS card's own sentences, on the engine's number */
function vtNumberHTML(d, me, back) {
  var t = me.today || {}, n = t.number || {}, mon = monthOf(d.period && d.period.key), P = who(back);
  var h = '<div class="card"><h2>' + P.Your + ' number for today</h2>';
  if (n.unit === 'scheduled') return h + schedNumberWords(n, mon, P) + '</div>';
  if (n.target == null) h += '<p class="why">We need a target on file before we can work out ' + P.your + ' number.' + (back ? '' : ' Ask your team leader.') + '</p>';
  else if (!(n.daysLeft > 0)) h += '<p class="why">' + esc(mon) + '\'s working days are counted — <b>' + n0(n.sales) + ' of ' + n0(n.target) + ' sales</b>. A fresh number arrives with the new business month.</p>';
  else if (n.reached) h += '<p class="why"><b>Target reached</b> — ' + n0(n.sales) + ' of ' + n0(n.target) + ' sales for ' + esc(mon) + ', with '
    + n0(n.daysLeft) + ' working day' + (n.daysLeft === 1 ? '' : 's') + ' still to go. Every sale from here is upside.</p>';
  else h += '<p class="why">To reach ' + P.your + ' ' + esc(mon) + ' target of <b>' + n0(n.target) + ' sales</b> ' + P.you + ' need about <b>' + n0(n.perDay) + ' a day</b> over the <b>'
    + n0(n.daysLeft) + ' working day' + (n.daysLeft === 1 ? '' : 's') + ' left</b>. ' + P.You + ' have <b>' + n0(n.sales) + '</b> so far from ' + n0(n.daysDone)
    + ' day' + (n.daysDone === 1 ? '' : 's') + ' — ' + P.your + ' daily target is ' + n1(n.perDayTarget) + '.</p>';
  h += '</div>';
  var cells = [];
  if (t.last) {
    cells.push('<div class="pg-card"><div class="t">' + P.Your + ' last session · ' + esc(day(t.last.d)) + '</div>' + n0(t.last.sales) + ' sale' + (t.last.sales === 1 ? '' : 's') + ' '
      + (t.last.hit ? '<span class="chip2 beat"><i></i>Target hit</span>' : '<span class="chip2 next"><i></i>Short of target</span>') + '</div>');
    var s = t.streak || 0;
    cells.push('<div class="pg-card"><div class="t">' + (s >= 2 ? P.You + ' are on a run' : 'Momentum') + '</div>'
      + (s >= 2 ? n0(s) + ' sessions in a row on target — one more today keeps it alive.'
        : s === 1 ? P.Your + ' last session (' + esc(day(t.last.d)) + ') hit target — make it two in a row today.'
        : P.Your + ' last session (' + esc(day(t.last.d)) + ') was short of target — one on-target session today starts a new run.')
      + (t.best ? '<div class="tiny2">Best day this month: ' + n0(t.best.sales) + ' sales (' + esc(day(t.best.d)) + ') — a good day to beat it.</div>' : '') + '</div>');
  } else if (t.register === false && t.best) {
    cells.push('<div class="pg-card"><div class="t">Momentum</div>' + P.Your + ' sessions are read from the attendance register, which has not reached this page yet.'
      + '<div class="tiny2">Best day this month: ' + n0(t.best.sales) + ' sales (' + esc(day(t.best.d)) + ').</div></div>');
  }
  return h + (cells.length ? '<div class="pg-cards vt-momentum" style="margin-top:0;margin-bottom:16px">' + cells.join('') + '</div>' : '');
}
/* "How you are tracking" — the VAS strip; the verdict is the engine's track.status */
/* THE STALE NOTICE (spec 075 FR-017): when the newest VT upload predates the business month, both pages say so in words
   rather than painting the empty month as zeros — the live state the owner saw on 2 Dec (figures to 10 Nov for a month
   that began on 26 Nov). The engine decides it (period.stale); this only words it. */
function staleNoticeHTML(d) {
  var p = d.period || {};
  if (!p.stale) return '';
  var head = p.newestOn ? 'Vehicle Tracking figures stop at <b>' + esc(day(p.newestOn)) + '</b>, before your business month began on ' + esc(day(p.from)) + '. '
    : 'No Vehicle Tracking upload has reached your business month (from ' + esc(day(p.from)) + ') yet. ';
  /* spec 077: the VAS files DO run into this month — say which figures wait and which are this month's */
  var vw = d.me && d.me.rating && d.me.rating.window, vasLive = !!(vw && vw.vasTo && vw.vasTo >= p.from), prev = d.me && d.me.today && d.me.today.prev;
  if (vasLive) return '<div class="card vt-stale"><h2>Nothing uploaded for this business month yet</h2><p class="why">' + head
    + 'The sales and fitment figures wait for the Vehicle Tracking uploads' + (prev ? ' — until they land, those below are ' + esc(monthOf(prev.key)) + ' (final)' : '')
    + '. QA, Talk Time and Attendance are this month’s, from the VAS uploads to ' + esc(day(vw.vasTo)) + '.</p></div>';
  return '<div class="card vt-stale"><h2>Nothing uploaded for this business month yet</h2><p class="why">'
    + head
    + 'Nothing for this business month has been uploaded yet' + (d.me && d.me.today && d.me.today.prev
      ? ', so the sales and fitment figures below are ' + esc(monthOf(d.me.today.prev.key)) + ' (final) until this month’s uploads land.'
      : ', so the figures below start from the beginning and fill in as the uploads land.') + '</p></div>';
}
/* spec 080: a scheduler's number — scheduled cases to the next Scheduling bracket (the engine's number) */
function schedNumberWords(n, mon, P) {
  if (n.waiting) return '<p class="why">' + P.Your + ' number is in <b>cases scheduled</b>, and only the <b>Schedulers Data</b> file says who scheduled a case. None has been uploaded for '
    + esc(mon) + ' yet, so ' + P.your + ' count is not known — it is not 0. The Scheduling sheet\'s first bracket is <b>' + n0(n.target) + ' scheduled</b> ('
    + n0(n.perDayTarget) + ' a day).</p>';
  if (n.top) return '<p class="why"><b>Top bracket reached</b> — ' + n0(n.sales) + ' scheduled for ' + esc(mon) + '. Every booking from here protects it.</p>';
  if (!(n.daysLeft > 0)) return '<p class="why">' + esc(mon) + '\'s working days are counted — <b>' + n0(n.sales) + ' scheduled</b>.</p>';
  return '<p class="why">To reach the next Scheduling bracket — <b>' + n0(n.target) + ' scheduled</b>, which pays ' + esc(moneyR(n.bracketComm)) + ' — ' + P.you + ' need about <b>'
    + n0(n.perDay) + ' a day</b> over the <b>' + n0(n.daysLeft) + ' working day' + (n.daysLeft === 1 ? '' : 's') + ' left</b>. ' + P.You + ' have <b>' + n0(n.sales) + '</b> so far.</p>';
}
function vtTrackHTML(d, me, back) {
  if (((me.today || {}).track || {}).unit === 'scheduled') return schedTrackHTML(d, me, back);
  var P = who(back), td = me.today || {}, tr = td.track || {}, w = td.window, p = tr.pct, bar = Math.max(0, Math.min(100, (p || 0) * 100)), short = Math.max(0, Math.ceil((tr.target || 0) - (tr.sales || 0)));
  var mt = (td.number || {}).target;
  var words = { none: ['We need a target on file before we can track this.', 'go'], pass: [P.You + ' are over target. Everything from here is upside.', 'good'],
    notStarted: ['No working day is counted yet this business month' + (mt != null ? ' — ' + P.your + ' target for the month is ' + n0(mt) + ' sales.' : '.'), 'go'],
    watch: ['Nearly there — ' + n0(short) + ' more sales gets ' + P.them + ' to target.', 'mid'], focus: ['Room to push — ' + n0(short) + ' more sales gets ' + P.them + ' to target.', 'go'] }[tr.status || 'none'];
  /* the window is the ENGINE's (today.window): it is null when nothing in the month is counted, so this page can no longer
     print a window that ends before it starts — the owner's screenshot read "26 Nov – 10 Nov" */
  return '<div class="card vt-track"><h2>How you are tracking — ' + esc(monthOf(d.period && d.period.key)) + ' to date</h2>'
    + '<p class="why">' + (w ? P.Your + ' target for the days worked so far (' + esc(day(w.from)) + ' – ' + esc(day(w.to)) + '), and how close you are to it. Today\'s sales are not in yet.'
      : 'Nothing in this business month is counted yet, so there is nothing to track against ' + P.your + ' target so far.') + '</p>'
    /* with nothing counted there is no strip to draw — "0 of 0,0 sales" above "your target for the month is 130" was one
       card contradicting itself, so a not-started card is its sentence alone */
    + (!w || tr.status === 'notStarted'
      ? '<div class="verdict ' + words[1] + '">' + esc(words[0]) + '</div></div>'
      : '<div class="prog"><div class="top"><b>' + n0(tr.sales) + ' of ' + (tr.target == null ? '—' : esc(n1(tr.target))) + ' sales</b><span>' + (p == null ? '' : p1(p) + ' of target') + '</span></div>'
        /* the fill colour follows the engine's verdict, in tokens the page defines. The first build used a gradient token
           defined nowhere in the suite, so the bar was invisible at 35 % (verify-agent-analytics now fails on that). */
        + '<div class="track"><i style="width:' + bar.toFixed(1) + '%;background:' + ({ pass: 'var(--green)', watch: 'var(--amber)', focus: 'var(--blue)' }[tr.status] || 'var(--muted)') + '"></i></div>'
        + '<div class="verdict ' + words[1] + '">' + esc(words[0]) + '</div></div></div>');
}
/* spec 080: a scheduler's tracking strip — scheduled against the first bracket's daily pace (the engine's verdict) */
function schedTrackHTML(d, me, back) {
  var P = who(back), td = me.today || {}, tr = td.track || {}, n = td.number || {}, mon = monthOf(d.period && d.period.key);
  var h = '<div class="card vt-track"><h2>How you are tracking — ' + esc(mon) + ' to date</h2>';
  if (tr.status === 'waiting') return h + '<p class="why">Waiting for the Schedulers Data upload for ' + esc(mon) + ' — it is the only file that names who scheduled each case, so there is nothing to track yet.</p></div>';
  if (tr.status === 'notStarted' || tr.target == null) return h + '<p class="why">No working day is counted yet this business month.</p></div>';
  var p = tr.pct, bar = Math.max(0, Math.min(100, (p || 0) * 100)), short = Math.max(0, Math.ceil(tr.target - tr.sales));
  var words = { pass: [P.You + ' are ahead of the first bracket\'s pace.', 'good'], watch: ['Nearly on pace — ' + n0(short) + ' more bookings gets ' + P.them + ' there.', 'mid'],
    focus: ['Room to push — ' + n0(short) + ' more bookings gets ' + P.them + ' to the first bracket\'s pace.', 'go'], none: ['', 'go'] }[tr.status] || ['', 'go'];
  return h + '<p class="why">' + P.Your + ' bookings so far against the Scheduling sheet\'s first bracket (' + n0(n.perDayTarget) + ' a day × ' + n0(n.daysDone) + ' days worked).</p>'
    + '<div class="prog"><div class="top"><b>' + n0(tr.sales) + ' of ' + n0(tr.target) + ' scheduled</b><span>' + (p == null ? '' : p1(p) + ' of pace') + '</span></div>'
    + '<div class="track"><i style="width:' + bar.toFixed(1) + '%;background:' + ({ pass: 'var(--green)', watch: 'var(--amber)', focus: 'var(--blue)' }[tr.status] || 'var(--muted)') + '"></i></div>'
    + '<div class="verdict ' + words[1] + '">' + esc(words[0]) + '</div></div></div>';
}
function vtCommPointer(d, me) {
  if (!me.commPlan || !d.vtComm) return '';
  return '<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">'
    + '<span class="why" style="margin:0">Your projected commission for ' + esc(monthOf(d.period && d.period.key)) + ' — and what would change it — is on the Projected Commission tab.</span>'
    + '<button class="btn2 primary" data-vtview="calc">Open Projected Commission</button></div>';
}
function todayTopHTML(d, me, back) {
  if (!me.today) return '';
  return '<div class="vt-today">' + vtHead(d, me) + vtTiles(d, me, back) + vtNumberHTML(d, me, back) + vtTrackHTML(d, me, back) + vtStandHTML(d, me, back) + (back ? '' : vtCommPointer(d, me)) + '</div>';
}
/* the drill-down: the VAS overlay's own markup, worded from the engine's tile */
function vtDrillHTML(k) {
  var d = D, me = (d && d.me) || {}, t = (((me.today || {}).tiles) || []).filter(function (x) { return x.k === k; })[0];
  if (!t || (t.status !== 'watch' && t.status !== 'focus')) return '';
  var tl = me.tl ? firstName(me.tl) : 'your team leader', back = !!d.__back, your = back ? 'their' : 'your';
  var drivers = [];
  if (t.below > 0 && t.of) drivers.push((k === 'attendance' ? 'Absent on ' : 'Below target in ') + n0(t.below) + ' of ' + your + ' last ' + n0(t.of) + (k === 'attendance' ? ' scheduled shift' : ' worked session') + (t.of === 1 ? '' : 's') + '.');
  if (t.help && t.help.rule === 'pace') drivers.push('Closing the gap needs well above ' + your + ' current daily pace.');
  if (t.help && t.help.rule === 'qa') drivers.push((back ? 'Their' : 'Your') + ' QA average is in the lowest band.');
  if (t.status === 'focus' && (!t.help || t.help.rule === 'focus')) drivers.push('Below the point where this KPI starts earning points on ' + your + ' card.');
  if (!drivers.length) drivers.push('Below target for ' + (WIN_WORDS[t.window] || 'this window') + '.');
  var ask = back ? '' : '<button class="btn2 ' + (t.tlHelp ? 'primary' : '') + '" data-vtask="' + esc(t.topic || 'Something else') + '">'
    + (t.tlHelp ? 'Ask ' + esc(tl) + ' for help with this' : 'Ask ' + esc(tl) + ' anyway') + '</button>';
  return '<div class="help-box drill-box vt-drill"><div class="help-h"><b>' + esc(tileLabel(k)) + ' — ' + (t.status === 'focus' ? 'below target' : 'needs watching') + '</b><button class="help-x" id="drillX">✕</button></div>'
    + '<div class="drill-row"><span>' + (back ? 'Result' : 'Your result') + '</span><b>' + esc(tileFmt(t, t.value) || '—') + '</b></div>'
    + '<div class="drill-row"><span>Target</span><b>' + esc(tileFmt(t, t.target) || '—') + '</b></div>'
    + '<div class="drill-sec"><div class="t">What is driving it</div>' + drivers.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</div>'
    + (t.action ? '<div class="drill-sec"><div class="t">What to do</div><p>' + esc(t.action) + '</p></div>' : '')
    + '<div class="drill-sec"><div class="t">Team leader help: ' + (t.tlHelp ? 'recommended' : 'not needed yet') + '</div><p>'
    + (t.tlHelp ? (t.help && t.help.rule === 'sessions' ? 'It has been below target in most of ' + your + ' recent sessions — a conversation will move it faster.'
        : t.help && t.help.rule === 'pace' ? 'The gap is bigger than ' + your + ' current pace can close on its own.'
        : t.help && t.help.rule === 'qa' ? 'Quality this low is best fixed with a call review together.'
        : 'This KPI is earning nothing on ' + your + ' card yet — a conversation will move it faster.')
      : 'Try the step above first; you can still ask at any time.') + '</p><div class="help-foot">' + ask + '</div></div></div>';
}
function openVtDrill(k) {
  var old = document.getElementById('drillOv'); if (old) old.remove();
  var h = vtDrillHTML(k); if (!h) return;
  var ov = document.createElement('div'); ov.className = 'help-ov'; ov.id = 'drillOv'; ov.innerHTML = h;
  document.body.appendChild(ov);
  var x = document.getElementById('drillX'); if (x) x.onclick = function () { ov.remove(); };
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
}

/* ---------------------------------------------------------------- Projected Commission (VT) ----
 * THE MODEL TRAVELS, THE PAGE PAINTS. Every figure here comes from the digest's `comm` block
 * (VT_COMM_RULES, generated from Matrix VT Comm Model_December26.xlsx) and the agent's own published
 * row. This file holds no bracket, no percentage and no threshold — verify-vt-rules enforces that.
 *
 * THE BRACKET KEY IS FITMENTS, not a premium. commCalc() in agent/index.html is unit-agnostic
 * arithmetic — a quantity, the bracket it reaches, pro-rata on that bracket's rate — so the VT
 * calculator hands it fitments as the quantity and the plan's fitment % as the per-sale quantity,
 * and inherits the maths already proven byte-equal to the Vercel app rather than growing a second
 * copy of it. Its two deliberate "bug-looking" choices (the gap measured against the ACTUAL figure
 * written so far, and pro-rata inside a bracket rather than the flat bracket amount) are therefore
 * the VT answers too, and must not be "tidied" here either.
 *
 * The three modifiers all read "based on total comm earnings" in the workbook, so they SUM:
 *     final = comm × (1 + optIn + referral + premiumFloor)
 * Two of the three are MEASURED from the published row; the opt-in share is in no VT file at all, so
 * it is the one figure the agent types. An unmeasured modifier is left OUT of the sum and said so on
 * screen — an absence is never a nought, which is this suite's oldest rule. */
function moneyR(v) { return v == null || isNaN(v) ? '—' : 'R' + num(Math.round(v), 0); }

/* the modifier inputs, measured wherever the published row holds them */
function commInputs(d, me) {
  var m = (me && me.mtd) || {};
  /* spec 080: a scheduler is paid on the cases THEY scheduled (Schedulers Data), and the bonus reads the fitment rate
     on those cases — never their own sales, which they do not make */
  if (me && me.commPlan === 'VT_SCHED') {
    var sc = me.sched || {};
    return { fitments: sc.loaded ? (sc.scheduled || 0) : null, completedDays: m.workingDays == null ? null : m.workingDays,
      totalDays: d.workingDays == null ? null : d.workingDays, referralPct: null, avgPremium: null,
      schedFitRate: sc.fitRate == null ? null : sc.fitRate };
  }
  return {
    /* THE WORKBOOK PROJECTS FROM SALES A DAY (spec 080, rule book commission.projection = workbook-spd): SPD × the
       sheet's fitment % × the sheet's DD. mtd.spd is the engine's own figure (this business month's new sales ÷ the
       working days counted) — rollover is not a new sale. Fitments done lag the sale by the install queue, so they
       are shown, never projected from. */
    /* over days WORKED (rule commission.spdDays, published as commSpd / workedDays); an older payload without them
       falls back to the scoring SPD over working days */
    spd: m.workingDays === 0 ? 0 : m.commSpd !== undefined ? m.commSpd : (m.spd == null ? null : m.spd),
    daysOff: m.daysOff == null ? null : m.daysOff,
    fitments: m.fitDone == null ? null : m.fitDone,
    waiting: m.scheduled == null ? null : m.scheduled, missed: m.missed == null ? null : m.missed, cancelled: m.cancelled == null ? null : m.cancelled,
    /* days worked can never exceed the working days counted, so the smaller wins */
    completedDays: m.workedDays != null ? (m.workingDays != null ? Math.min(m.workedDays, m.workingDays) : m.workedDays) : (m.workingDays == null ? null : m.workingDays),
    totalDays: d.workingDays == null ? null : d.workingDays,
    /* REFERRAL % IS NOT MEASURED, deliberately (2026-12-01). The workbook writes "Referral % (based on total comm
       earnings) < 25% → −20%" and never says what the share is OF. The obvious measure — this agent's sales that came
       in on referral leads — degenerates on exactly the two sheets the rule sits on: a Digital agent works digital
       leads and would read ~0 % and lose 20 % every month, while a Referrals agent's sales are ALL referral leads and
       would never lose anything. A rule that is fixed on both sheets it applies to is not the rule that was meant (the
       suite's own "referring agent" — referrals an agent GENERATES — is the likelier reading). So until the owner
       defines it, the agent types it like the opt-in share, and an untyped value stays out of the sum: a guessed
       measure here would be a silent 20 % cut to every Digital agent, which is the one thing this page must not do. */
    referralPct: null,
    /* average premium per unit FITTED. mtd.value is already grossed to VAT-inclusive by the engine and
       the workbook writes its floor as a plain rand figure, so the two are on the same basis — the VAS
       money floor taught this suite never to compare an inclusive threshold against an ex-VAT figure. */
    avgPremium: m.fitDone ? m.value / m.fitDone : null
  };
}
/* the opt-in table: a penalty strictly UNDER its threshold, then positive bands by upper bound. The
   workbook writes a "<" band then a banded range starting a point higher, so the sliver between them
   sits in no band; it takes the first positive band, and the last band is open at the top so an
   over-100 % share never falls through. */
function optInAdj(t, v) {
  if (!t || v == null || isNaN(v)) return null;
  if (v < t.penaltyUnder) return t.penalty;
  var bs = t.bands || [];
  for (var i = 0; i < bs.length; i++) if (bs[i].open || v <= bs[i].upTo) return bs[i].adj;
  return bs.length ? bs[bs.length - 1].adj : null;
}
function underAdj(t, v) { return !t || v == null || isNaN(v) ? null : (v < t.penaltyUnder ? t.penalty : 0); }
function appliesTo(t, plan) { return !!t && (!t.plans || t.plans.indexOf(plan) > -1); }

/* every modifier for this plan, each one said out loud: measured or typed, applied or not, and why */
function commMods(comm, plan, inp, optIn) {
  var out = [];
  /* spec 080: the Scheduling sheet has ONE modifier — col I pays the commission again at an 80 %+ fitment rate */
  if (plan === 'VT_SCHED' && comm.sched) {
    var B = comm.sched.bonus || {}, fr = inp.schedFitRate;
    return [{ k: 'fitBonus', label: B.label || 'Fitment rate 80%+', value: fr, shown: p1(fr),
      adj: fr == null ? null : (fr >= B.atLeast ? B.adj : 0),
      why: fr == null ? 'None of your scheduled cases has an outcome yet, so the bonus is not applied — it is not counted as missed either.'
        : (fr >= B.atLeast ? 'Fitted ÷ scheduled on your own scheduled cases is ' + p1(B.atLeast) + ' or more, so the sheet pays your commission again.'
          : 'Fitted ÷ scheduled on your own scheduled cases is under ' + p1(B.atLeast) + ', so the bonus is not paid yet.') }];
  }
  if (appliesTo(comm.optIn, plan)) out.push({ k: 'optIn', label: (comm.optIn && comm.optIn.label) || 'Ins Opt in', typed: true,
    value: optIn, shown: p1(optIn), adj: optInAdj(comm.optIn, optIn),
    why: optIn == null ? 'An input on your commission sheet — enter it to see its effect. Left out of the sum until you do.' : 'As you entered it.' });
  if (appliesTo(comm.referral, plan)) out.push({ k: 'referral', label: (comm.referral && comm.referral.label) || 'Referral %', typed: true,
    value: inp.referralPct, shown: p1(inp.referralPct), adj: underAdj(comm.referral, inp.referralPct),
    why: inp.referralPct == null ? 'An input on your commission sheet — enter it to see its effect. Left out of the sum until you do.' : 'As you entered it.' });
  if (appliesTo(comm.premiumFloor, plan)) out.push({ k: 'floor', label: (comm.premiumFloor && comm.premiumFloor.label) || 'Average premium',
    value: inp.avgPremium, shown: moneyR(inp.avgPremium), adj: underAdj(comm.premiumFloor, inp.avgPremium),
    why: inp.avgPremium == null ? 'No unit is fitted yet this month, so there is no average premium to test.' : 'Measured over the units fitted this month, VAT included.' });
  else out.push({ k: 'floor', label: 'Average premium', value: inp.avgPremium, shown: moneyR(inp.avgPremium), adj: null, noFloor: true,
    why: 'Your sheet carries no premium floor, so this never changes your commission. It is shown because the other sheets do have one.' });
  return out;
}

/* vtComm(): the whole projection for one plan. Returns null — never throws, never a zero — when the
   agent is on no sheet, the model has not been published, or there is no worked day to project from. */
function vtComm(plan, comm, inp, extraSales, optIn) {
  if (!plan || !comm || !comm.brackets || !comm.brackets[plan] || !comm.brackets[plan].length) return null;
  var fitRate = (comm.fitRate || {})[plan];
  if (fitRate == null || typeof commCalc !== 'function') return null;
  /* THE WORKBOOK'S OWN CHAIN (spec 080): FPD = SPD × fitment %, Fitments = FPD × DD, Comm from the bracket.
     commCalc() projects so-far ÷ days × total days, so it is handed the sheet's fitments so far (SPD × fitment % ×
     the days counted, capped at the sheet's DD) over the sheet's DD: its projection is then exactly SPD × fitment %
     × DD, its gap counts from those fitments, and one more sale a day adds the fitment % of a fitment a day — the
     sheet's FPD identity. The days are the SHEET'S dialling days (VT_COMM_RULES.dd), never the business month's. */
  /* A RUNG IS REACHED WITHIN A BILLIONTH OF A FITMENT. The chain carries float dust — 1.5 × 0.7 × 20 is
     20.999999999999996, as the workbook's own C6 is — and commissionFor() pays the rate of the rung reached on the whole
     projection, so an agent selling exactly a rung's SPD would be paid the rung below. The lookup takes each rung a
     billionth early; every gap shown is put back against the TRUE rung below. */
  var EPS = 1e-9, rules = { saleValue: fitRate, brackets: {} };
  rules.brackets[plan] = comm.brackets[plan].map(function (b) { return { gwp: b.fitments - EPS, comm: b.comm }; });
  /* A MONTH WITH NO WORKED DAY STILL ANSWERS (spec 075 — the owner's screenshot read "nothing to project from").
     commCalc refuses cDays <= 0, so this is VAS calcRun's own baseline: ONE virtual day with nothing done over the
     sheet's days + 1 — projection 0, remaining days = the whole sheet, every rung's gap = its full fitments —
     which lets the hero name the first payout and what it takes, as VAS freshHeroInner does. */
  var cd = parseFloat(inp.completedDays), dd = parseFloat(comm.dd != null ? comm.dd : inp.totalDays), fresh = !(cd > 0);
  if (!(dd > 0)) return null;                                              // no days at all: nothing to project over
  if (inp.totalDays != null && !(parseFloat(inp.totalDays) > 0)) return null;  // a business month with no working days: nothing to claim
  /* the Scheduling sheet (spec 080 schedulers) is handed what is DONE — cases scheduled so far — not a sales-a-day
     figure; its chain is the same (per day × fitRate 1 × DD), so its per-day is what is done ÷ the days counted */
  var spdIn = inp.spd != null ? inp.spd : (plan === 'VT_SCHED' && inp.fitments != null && cd > 0 ? parseFloat(inp.fitments) / fitRate / Math.min(cd, dd) : null);
  var spd = fresh ? 0 : parseFloat(spdIn);
  if (!fresh && (isNaN(spd) || spd < 0)) return null;                      // days worked but no sales-a-day figure: claim nothing
  var cdEff = fresh ? 0 : Math.min(cd, dd);
  var base = fresh ? commCalc(plan, 1, dd + 1, 0, extraSales || 0, rules)
    : commCalc(plan, cdEff, dd, spd * fitRate * cdEff, extraSales || 0, rules);
  if (!base) return null;
  var mods = commMods(comm, plan, inp, optIn);
  var applied = mods.filter(function (m) { return m.adj != null; });
  var adj = applied.reduce(function (s, m) { return s + m.adj; }, 0);
  var f = 1 + adj, sc = function (v) { return v == null ? null : v * f; };
  var r = { plan: plan, fitRate: fitRate, mods: mods, adj: adj, factor: f, newMonth: fresh,
    spd: spd, fpd: spd * fitRate, dd: dd, daysCounted: cdEff, fitDone: inp.fitments,
    metrics: base.metrics, gross: base.projection, projection: sc(base.projection),
    nextTarget: base.nextTarget,
    /* a modifier that applies to this sheet but has nothing to measure is the one worth naming; the
       premium floor Digital simply does not have is not "unmeasured", it is absent by design. */
    unmeasured: mods.filter(function (m) { return m.adj == null && !m.noFloor; }).length };
  /* the modifiers scale a commission, so they scale every commission on the page — including the
     differences, which stay differences because both their terms carry the same factor. */
  var rem = base.metrics.remainingDays, perDay = function (g) { return rem > 0 ? g / rem : null; };
  var nmGap = base.nextMove ? base.nextMove.gap + EPS : null;
  r.nextMove = base.nextMove ? { nextComm: sc(base.nextMove.nextComm), gap: nmGap,
    neededPerDay: perDay(nmGap), extraComm: sc(base.nextMove.extraComm),
    /* the same ask in the unit an agent controls: sales a day (a sale is the fitment % of a fitment) */
    neededSalesPerDay: rem > 0 ? nmGap / rem / fitRate : null } : null;
  r.whatIf = base.whatIf ? { newPremium: base.whatIf.newPremium, newComm: sc(base.whatIf.newComm),
    extraVsCurrent: sc(base.whatIf.extraVsCurrent) } : null;
  r.table = (base.table || []).map(function (t, i) {
    var b = comm.brackets[plan][i] || {}, g = t.gwpGapTotal + EPS;
    return { spd: b.spd == null ? null : b.spd, fpd: b.spd == null ? null : b.spd * fitRate, fitments: b.fitments, comm: t.comm, paid: sc(t.comm),
      gapTotal: g, gapPerDay: perDay(g), gapSalesPerDay: rem > 0 ? g / rem / fitRate : null, status: t.status };
  });
  return r;
}

var PLAN_LABELS = { VT_PRED_M1: 'Predictive, month 1', VT_PRED_M2: 'Predictive, month 2', VT_PRED_EXP: 'Predictive, experienced',
  VT_REF_EXP: 'Referrals', VT_DIGITAL_EXP: 'Digital', VT_SCHED: 'Scheduling' };
function planLabel(p) { return PLAN_LABELS[p] || p; }
/* ---------------------------------------------------------------- the VAS calculator, mirrored (spec 075) ----
 * Owner, 2026-12-02: "we need the full projected commission calculator like vas" · "calc must be like how it is in vas,
 * the same look". Every section of the VAS page (agent/index.html comsPage — the inventory is
 * specs/075-vt-agent-pages-like-vas/vas-sections.md) in the same order, with the VAS page's own classes and sentence
 * patterns; only the unit changes, because VT commission is paid on FITMENTS. It is mirrored rather than shared
 * because the VAS functions read VAS-only state (calcMonth, D.comm, premium money) and the VAS page must not move by a
 * byte (verify-vt-vas-golden). The arithmetic is NOT mirrored: vtComm() runs the VAS commCalc().
 *
 * As on VAS, the agent's figures are READ-ONLY (Nick, 2026-09-03: "why are we giving them options to change figures");
 * the lever is the +1 / +2 / +3 what-if. The opt-in % and Referral % are the commission workbook's own inputs, so they
 * are entered here — and an empty one is left out of the sum, never counted as 0 %. */
var CHIP = { beat: ['beat', 'Beat'], current: ['here', 'You are here'], next_target: ['next', 'Next up'], not_reached: ['togo', 'To go'] };
/* a rung is reached within a billionth of a fitment — the chain's float dust, see vtComm */
function reaches(v, rung) { return v >= rung - 1e-9; }
function fitWord(n) { return n === 1 ? 'fitment' : 'fitments'; }
function vtAvatar(me) {
  var h = typeof hue === 'function' ? hue(me.code || '') : 0, ini = typeof initials === 'function' ? initials(me.name || '') : '';
  return '<div class="coms-av" style="background:hsl(' + h + ',58%,42%)">' + esc(ini) + '</div>';
}
/* 1 · the identity bar (VAS comsTop) */
function vtComsTop(d, me, plan, inp) {
  return '<div class="coms-top">' + vtAvatar(me) + '<div><h1>Projected Commission Calculator</h1>'
    + '<div class="meta"><span>' + esc(me.name || '') + '</span>' + (me.code ? '<span>' + esc(me.code) + '</span>' : '')
    + '<span>Vehicle Tracking · ' + esc(planLabel(plan)) + '</span>'
    + '<span>' + esc(monthOf(d.period && d.period.key)) + ' — ' + num(inp.totalDays) + ' working days</span></div></div></div>';
}
/* 2 · the new-month notice (VAS freshNoticeHTML) */
function vtFreshNotice(r, mon, inp) {
  if (!r || !r.newMonth) return '';
  return '<div class="card vt-fresh"><h2>Projected commission — ' + esc(mon) + '</h2>'
    + '<p class="why">' + esc(mon) + ' has just started. No ' + esc(mon) + ' fitments are in yet, so this page projects ' + esc(mon)
    + ' from the start, on ' + esc(mon) + '’s commission sheet and its ' + num(inp.totalDays) + ' working days. '
    + 'The figures update as ' + esc(mon) + '’s uploads land.</p></div>';
}
/* 3 · what this page is, and is not (VAS comsExplain) */
function vtComsExplain() {
  return '<div class="card vt-explain" style="border-style:dashed">'
    + '<h2>Two different things, both called commission</h2>'
    + '<p class="why" style="margin-top:8px"><b>Today</b> shows how your business month is tracking against your target, and your rating.</p>'
    + '<p class="why" style="margin-top:8px">This page is your commission sheet, worked exactly as the sheet works it: your <b>sales a day</b>, times your sheet’s fitment rate, is your <b>fitments a day</b>; times the days the sheet is built on, that is the <b>fitments</b> your bracket pays on. Nothing on this page is earned yet.</p>'
    + '<div class="tiny2"><b>A fitment</b> is a sold unit that has been installed. <b>Sales a day</b> is your sales this business month over the working days counted so far. '
    + '<b>A bracket</b> is a step — each step you reach pays a better rate on every fitment you have done.</div>'
    + '</div>';
}
/* 4 · the hero (VAS comsHeroInner / freshHeroInner) */
function vtClimb(r, from) {
  var t = r.table || [];
  if (!(from >= 0) || from >= t.length) return '';
  var up = t[Math.min(from + 2, t.length - 1)];
  if (!up || up.comm <= t[from].comm) return '';
  var more = up.fitments - t[from].fitments;
  if (!(more > 0)) return '';
  return '<div class="climb">Then it climbs fast — <b>' + esc(n1(more)) + ' more fitments</b> after that takes you to <b>' + esc(moneyR(up.paid)) + '</b>. The first one is the hard one.</div>';
}
function vtHeroInner(r, inp, mon) {
  if (r.newMonth) {
    var lab = '<div class="lab">Projected commission — ' + esc(mon) + '</div>';
    var started = '<div class="s" style="font-size:12px;color:#9FB2CE;margin-top:8px">' + esc(mon) + ' has just started — no ' + esc(mon) + ' fitments are in yet. This updates as ' + esc(mon) + '’s uploads land.</div>';
    if (!r.nextMove) return lab + '<div class="amt">—</div><div class="line">No bracket table is on file for your sheet under the ' + esc(mon) + ' model yet.</div>' + started;
    var gap = Math.max(0, r.nextMove.gap), rem = Math.max(0, r.metrics.remainingDays), aDay = rem > 0 ? Math.ceil(gap / rem) : null;
    var sales = r.fitRate > 0 ? Math.ceil(gap / r.fitRate) : null;
    return lab + '<div class="amt num">' + esc(moneyR(r.nextMove.nextComm)) + '<small>your first payout in ' + esc(mon) + '</small></div>'
      + '<div class="line">It needs <b>' + esc(n0(gap)) + ' ' + fitWord(gap) + '</b>'
      + (aDay != null ? ' — about <b>' + esc(n0(aDay)) + ' a day</b> across the ' + esc(n0(rem)) + ' dialling days your sheet is built on' : '')
      + (sales != null && rem > 0 ? ' (selling about ' + esc(n2(sales / rem)) + ' a day at your sheet’s ' + p1(r.fitRate) + ' fitment rate)' : '')
      /* the sheet's DD is the workbook's assumption; the business month may have more working days, and both are true */
      + (inp.totalDays > 0 && inp.totalDays !== rem ? ' — about ' + esc(n0(Math.ceil(gap / inp.totalDays))) + ' a day over the ' + esc(n0(inp.totalDays)) + ' working days of ' + esc(mon) : '') + '.</div>'
      + vtClimb(r, 0) + started;
  }
  var cur = -1; (r.table || []).forEach(function (t, i) { if (t.status === 'current') cur = i; });
  var nbIdx = -1; (r.table || []).some(function (t, i) { if (!reaches(r.metrics.premiumProjected, t.fitments)) { nbIdx = i; return true; } return false; });
  var nb = nbIdx >= 0 ? r.table[nbIdx] : null;
  var tag = cur >= 0 ? 'bracket ' + (cur + 1) + ' · projected, not earned' : 'below the first bracket';
  var chain = 'Selling ' + esc(n2(r.spd)) + ' a day at your sheet’s ' + p1(r.fitRate) + ' fitment rate is ' + esc(n2(r.fpd)) + ' fitments a day — '
    + esc(n1(r.metrics.premiumProjected)) + ' fitments over the ' + esc(n0(r.dd)) + ' dialling days your sheet is built on.';
  var line = nb ? chain + ' Bracket ' + (nbIdx + 1) + ' pays ' + esc(moneyR(nb.paid)) + '.'
    : chain + ' You are on the top bracket for your sheet — hold it to month end.';
  if (r.adj) line += ' Modifiers ' + (r.adj > 0 ? 'add ' : 'take off ') + p1(Math.abs(r.adj)) + ' (see your figures below).';
  var gapCell, gapSub;
  if (!r.nextMove) { gapCell = '—'; gapSub = 'Nothing above you to close.'; }
  else if (r.nextMove.gap <= 0) { gapCell = '0 fitments'; gapSub = 'Your sales so far already carry you past it — hold this pace to month end.'; }
  else {
    gapCell = esc(n1(r.nextMove.gap)) + ' ' + fitWord(r.nextMove.gap);
    var more = r.nextMove.neededSalesPerDay != null ? r.nextMove.neededSalesPerDay - r.spd : null;
    gapSub = r.nextMove.neededSalesPerDay != null && r.metrics.remainingDays > 0
      ? 'Sell <b>' + esc(n2(r.nextMove.neededSalesPerDay)) + ' a day</b> for the remaining ' + esc(n0(r.metrics.remainingDays)) + ' days'
        + (more > 0 ? ' (' + esc(n2(more)) + ' more than now)' : '') + ' — ' + esc(n2(r.nextMove.neededPerDay)) + ' fitments a day'
      : 'No dialling days left on the sheet to spread it over.';
  }
  var soFar = r.fpd * r.daysCounted;
  var meter = nb && nb.fitments > 0 ? Math.min(100, Math.max(0, soFar / nb.fitments * 100)) : 100;
  return '<div class="lab">Bracket you are on pace for</div>'
    + '<div class="amt num">' + esc(moneyR(r.projection)) + '<small>' + tag + '</small></div>'
    + '<div class="line">' + line + '</div>'
    + '<div class="coms-split">'
    + '<div><div class="k">Gap to the next bracket</div><div class="v num">' + gapCell + '</div><div class="s">' + gapSub + '</div></div>'
    + '<div><div class="k">What the next bracket adds</div><div class="v num">' + (r.nextMove ? '+' + esc(moneyR(Math.max(0, r.nextMove.extraComm))) : '—') + '</div>'
    + '<div class="coms-meter"><i style="width:' + meter.toFixed(1) + '%"></i></div>'
    + '<div class="s">' + esc(n0(r.daysCounted)) + ' of the sheet’s ' + esc(n0(r.dd)) + ' dialling days counted</div></div>'
    + '</div>';
}
/* 5 · the agent's figures, READ-ONLY, with the workbook's two entries (VAS comsFigures / figRowsInner) */
function vtComsFigures(r, inp, comm, plan, mon) {
  var fresh = r && r.newMonth, w = fresh ? 0 : (inp.completedDays || 0), done = r && !(r.metrics.remainingDays > 0);
  var pct = inp.totalDays > 0 ? Math.min(100, w / inp.totalDays * 100) : 0;
  var pctBox = function (k, label, v) {
    return '<label>' + esc(label) + '<input class="ctrl" type="number" min="0" max="100" step="1" data-vtcalc="' + k + '" value="'
      + (v == null ? '' : esc(String(Math.round(v * 100)))) + '" placeholder="enter %"></label>';
  };
  return '<div class="card figures"><h2>Your figures for ' + esc(mon) + '</h2>'
    + '<p class="why">' + (fresh
      ? 'Nothing is counted yet — ' + esc(mon) + ' has just started, so no days are worked and no fitments are done. This is what the calculator works from, and it fills in as ' + esc(mon) + '’s uploads land.'
      : 'Your real figures from Agent OS — this is what the calculator works from.')
    + (done ? ' ' + esc(mon) + '’s working days are counted, so there are no remaining days left to add sales to.' : '') + '</p>'
    + '<div class="coms-rows">'
    + '<div><span>Sheet</span><b>' + esc(planLabel(plan)) + '</b></div>'
    + '<div><span>Days worked (days whose files have landed)</span><b class="num">' + esc(n0(w)) + '</b></div>'
    + (!fresh && inp.daysOff > 0 ? '<div class="vt-daysoff"><span>Working days you did not work (leave or absence on the register) — left out of your sales a day</span><b class="num">' + esc(n0(inp.daysOff)) + '</b></div>' : '')
    + '<div><span>Working days in ' + esc(mon) + '</span><b class="num">' + esc(n0(inp.totalDays)) + '</b></div>'
    + '<div><span>Dialling days your sheet is built on</span><b class="num">' + esc(n0(r ? r.dd : comm.dd)) + '</b></div>'
    + '</div>'
    + (r ? '<div class="coms-rows vt-chain">'
      + '<div><span>Sales a day (SPD)</span><b class="num">' + esc(n2(r.spd)) + '</b></div>'
      + '<div><span>Fitments a day (SPD × ' + p1(r.fitRate) + ')</span><b class="num">' + esc(n2(r.fpd)) + '</b></div>'
      + '<div><span>Fitments projected (× ' + esc(n0(r.dd)) + ' days)</span><b class="num">' + esc(n1(r.metrics.premiumProjected)) + '</b></div>'
      + '<div><span>Remaining days on the sheet</span><b class="num">' + esc(n0(Math.max(0, r.metrics.remainingDays))) + '</b></div>'
      + '</div>' : '')

    + '<div class="pace"><i style="width:' + pct.toFixed(1) + '%"></i></div>'
    + '<div class="tiny2">Working day pace — ' + esc(n0(w)) + ' of ' + esc(n0(inp.totalDays)) + ' days complete'
    + (fresh ? '. ' + esc(mon) + ' has just started; its figures start from zero.' : ' (' + Math.round(pct) + '% of the business month). Figures come from your current business month in Agent OS.') + '</div>'
    + '<h3 style="margin-top:16px">Your commission sheet’s modifiers</h3>'
    + '<p class="why">Your sheet adjusts the whole commission by these, all added together. The opt-in share' + (appliesTo(comm.referral, plan) ? ' and the referral share are' : ' is')
    + ' entered by you, as on the commission sheet; until you enter one it is left out, not counted as 0 %.</p>'
    + '<div class="vt-calc-in">' + pctBox('optIn', 'Insurance opt-in %', VT.optIn) + (appliesTo(comm.referral, plan) ? pctBox('referral', 'Referral %', VT.referral) : '') + '</div>'
    + '<div id="vtMods">' + vtModsInner(r) + '</div>'
    + (fresh ? '' : '<h3 style="margin-top:16px">Your fitments so far — not in the workbook projection</h3>'
      + '<p class="why">The sheet pays on the fitments your sales make; these show where your sales are now. They do not change the projection above.</p>'
      + '<div class="coms-rows vt-unproj">'
      + '<div><span>Fitments done</span><b class="num">' + esc(n0(inp.fitments)) + '</b></div>'
      + '<div><span>Waiting to be fitted</span><b class="num">' + esc(n0(inp.waiting)) + '</b></div>'
      + '<div><span>Missed</span><b class="num">' + esc(n0(inp.missed)) + '</b></div>'
      + '<div><span>Cancelled</span><b class="num">' + esc(n0(inp.cancelled)) + '</b></div>'
      + '</div>')
    + '</div>';
}
/* the modifier table on its own, so a keystroke in the opt-in or referral box redraws it in place (see vtCalcRefresh) */
function vtModsInner(r) {
  if (!r) return '';
  return '<div class="scroller"><table class="tbl vastbl vt-mods"><thead><tr><th class="l">Modifier</th><th>Yours</th><th>Effect</th><th class="l">How it is read</th></tr></thead><tbody>'
    + r.mods.map(function (m) {
      return '<tr><td class="l">' + esc(m.label) + (m.typed ? ' <span class="tiny2">(you enter this)</span>' : '') + '</td><td>'
        + esc(m.shown) + '</td><td>' + (m.adj == null ? '<span class="tiny2">not applied</span>' : (m.adj > 0 ? '+' : '') + p1(m.adj))
        + '</td><td class="l tiny2">' + esc(m.why) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}
/* 6 · what if you improve (VAS whatIfHTML / whatIfBody) */
function vtWhatIf(r) {
  if (!r || !(r.metrics.remainingDays > 0)) return '';
  var ex = VT.extra || 1;
  return '<div class="card vt-whatif"><h2>What if you improve</h2><div class="seg" id="wpills">'
    + [1, 2, 3].map(function (n) { return '<button class="pill' + (n === ex ? ' on' : '') + '" data-n="' + n + '">+' + n + ' sale' + (n > 1 ? 's' : '') + ' a day</button>'; }).join('')
    + '</div><div id="wout">' + vtWhatIfBody(r) + '</div></div>';
}
function vtWhatIfBody(r) {
  if (!r || !r.whatIf) return '';
  var rem = Math.max(0, r.metrics.remainingDays), reached = null;
  (r.table || []).forEach(function (t) { if (reaches(r.whatIf.newPremium, t.fitments)) reached = t; });
  var rows = '<div class="coms-rows">'
    + '<div><span>Sales a day you would make</span><b class="num">' + esc(n2(r.spd + (VT.extra || 1))) + '</b></div>'
    + '<div><span>Fitments the sheet would pay on</span><b class="num">' + esc(n1(r.whatIf.newPremium)) + '</b></div>'
    + '<div><span>That is more than now by</span><b class="num" style="color:var(--green)">+' + esc(n1(Math.max(0, r.whatIf.newPremium - r.metrics.premiumProjected))) + ' fitments</b></div>'
    + '<div><span>Bracket it reaches</span><b class="num">' + (reached ? esc(moneyR(reached.paid)) : 'still below the first bracket') + '</b></div>'
    + '</div>';
  var d = r.whatIf.extraVsCurrent, line;
  if (d > 0) line = 'That is enough to move your commission: it adds <b>' + esc(moneyR(d)) + '</b>, taking you to <b>' + esc(moneyR(r.whatIf.newComm)) + '</b> for the month.';
  else if (r.nextTarget && r.nextTarget.kind === 'top') line = 'You are already at the top of your sheet — more fitments keep it there.';
  else if (r.nextMove && rem <= 0) line = 'Your working days for this month are done — this is your total. Next month the counter resets.';
  else if (r.nextMove && r.nextMove.gap <= 0) line = 'You have already done past the next bracket. Hold this pace and <b>' + esc(moneyR(r.nextMove.nextComm)) + '</b> is yours.';
  else if (r.nextMove) {
    var short = 0; (r.table || []).some(function (t) { if (!reaches(r.whatIf.newPremium, t.fitments)) { short = t.fitments - r.whatIf.newPremium; return true; } return false; });
    line = short > 0 ? 'That is still <b>' + esc(n1(short)) + ' fitments</b> short of the ' + (r.projection > 0 ? 'next' : 'first') + ' bracket, so the bracket commission does not change yet. The fitments themselves still count.'
      : 'Every fitment still counts toward <b>' + esc(moneyR(r.nextMove.nextComm)) + '</b>.';
  } else line = 'Every fitment from here lifts your total.';
  return rows + '<p class="why" style="margin-top:12px">' + line + '</p>'
    + '<div class="tiny2">Bracket commission moves in steps, so selling more does not always move it straight away. Each extra sale a day is ' + esc(n2(r.fitRate))
    + ' of a fitment (your sheet’s fitment rate), across the ' + esc(n0(rem)) + ' remaining day' + (rem === 1 ? '' : 's') + ' on your sheet. A projection, not a guarantee.</div>';
}
/* 7 · top performers on the agent's own sheet (VAS topHTML; the Worker builds vtTop) */
function vtTopHTML(d, plan) {
  var T = d.vtTop; if (!T || !(T.floor && T.floor.length)) return '';
  return '<div class="card vt-top"><h2>Top performers — ' + esc(planLabel(plan)) + '</h2>'
    + '<p class="why">' + esc(planLabel(plan)) + '’s top ' + n0(T.floor.length) + ' by fitments done'
    + (T.myPos ? ' — you are <b>#' + n0(T.myPos) + ' of ' + n0(T.n) + '</b>' : '') + '.</p>'
    + '<div class="scroller"><table class="tbl"><thead><tr><th>#</th><th class="l">Agent</th><th class="l">Sub-campaign</th><th>Fitments</th><th>Sales</th></tr></thead><tbody>'
    + T.floor.map(function (x) {
      return '<tr' + (x.me ? ' style="background:var(--green-soft);font-weight:800"' : '') + '><td class="num">' + n0(x.pos) + '</td>'
        + '<td class="l">' + esc(x.name) + (x.me ? ' <span style="color:var(--green)">(you)</span>' : '') + '</td>'
        + '<td class="l">' + esc(subLabel(x.sub)) + '</td><td class="num">' + n0(x.fitments) + '</td><td class="num">' + n0(x.sales) + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';
}
/* 8 · the bracket gap analysis (VAS comsTableCard / toolBody) */
function vtComsTable(r, comm, plan) {
  return '<div class="card vt-ladder"><h2>Bracket gap analysis</h2>'
    + '<p class="why">Each bracket as your commission sheet writes it: sales a day (SPD), fitments a day (FPD = SPD × the sheet’s fitment rate), fitments (FPD × the sheet’s dialling days) and what it pays. The gap counts from the fitments your sales so far make, and says what it takes a remaining day — in fitments and in sales.</p>'
    + '<div id="toolOut">' + vtLadderInner(r, comm, plan) + '</div></div>';
}
/* the ladder on its own (VAS toolBody), so the opt-in and referral boxes redraw its "after modifiers" column in place */
function vtLadderInner(r, comm, plan) {
  var fr = (comm.fitRate || {})[plan];
  var rows = r ? r.table : (comm.brackets[plan] || []).map(function (b) { return { spd: b.spd, fpd: b.spd != null && fr != null ? b.spd * fr : null, fitments: b.fitments, comm: b.comm, paid: null, gapTotal: null, gapPerDay: null, gapSalesPerDay: null, status: 'not_reached' }; });
  return '<div class="scroller"><table class="tbl vt-ladder-tbl" style="min-width:760px"><thead><tr>'
    + '<th>#</th><th>SPD</th><th>FPD</th><th>Fitments</th><th>Commission</th><th>After modifiers</th><th>Gap (fitments)</th><th>Gap (sales a day)</th><th>Status</th>'
    + '</tr></thead><tbody>'
    + rows.map(function (t, i) {
      var ch = CHIP[t.status] || CHIP.not_reached, reached = t.gapTotal != null && t.gapTotal <= 0;
      return '<tr class="' + esc(t.status) + '"><td class="num">' + (i + 1) + '</td>'
        + '<td class="num">' + (t.spd == null ? '—' : esc(n2(t.spd))) + '</td>'
        + '<td class="num">' + (t.fpd == null ? '—' : esc(n2(t.fpd))) + '</td>'
        + '<td class="num">' + esc(n2(t.fitments)) + '</td>'
        + '<td class="num" style="color:var(--ink);font-weight:700">' + esc(moneyR(t.comm)) + '</td>'
        + '<td class="num">' + (t.paid == null ? '—' : esc(moneyR(t.paid))) + '</td>'
        + '<td class="num">' + (t.gapTotal == null || reached ? '—' : esc(n2(t.gapTotal))) + '</td>'
        + '<td class="num">' + (t.gapSalesPerDay == null || reached ? '—' : esc(n2(t.gapSalesPerDay))) + '</td>'
        + '<td><span class="chip2 ' + ch[0] + '"><i></i>' + ch[1] + '</span></td></tr>';
    }).join('')
    + '</tbody></table></div>'
    + '<div class="tiny2">Bracket table for ' + esc(planLabel(plan)) + ' — the official one from the month’s commission workbook. If it looks out of date, tell your team leader.</div>';
}
/* INTERACTIVE LIKE VAS (owner 2026-12-02: "VT calc must be interative like vas"). VAS wires its controls with
   wireTool/refreshTool: an input or a pill redraws the hero, the what-if and the ladder IN PLACE. The first VT build
   re-rendered the whole page on every change instead — the page jumped back to the top, the box being typed in lost
   its focus, and the opt-in box only took effect when you left it. This is the VAS way: read the state once, redraw
   only the parts that move, leave the inputs and the scroll position alone. */
function vtCalcState() {
  var d = D, me = (d && d.me) || {}, comm = d && d.vtComm, plan = me.commPlan, inp = commInputs(d, me), mon = monthOf(d && d.period && d.period.key);
  inp.referralPct = VT.referral;   // entered, never measured — see commInputs
  var wait = plan === 'VT_SCHED' && !(me.sched && me.sched.loaded);   // spec 080: the waiting calculator's baseline
  if (wait) inp = schedWaitInputs(inp);
  var r = plan && comm && comm.brackets && comm.brackets[plan] ? vtComm(plan, comm, inp, VT.extra || 1, VT.optIn) : null;
  return { comm: comm, plan: plan, inp: inp, mon: mon, r: r, wait: wait };
}
function vtCalcRefresh() {
  var s = vtCalcState(), set = function (id, h) { var el = document.getElementById(id); if (el) el.innerHTML = h; };
  if (!s.r || !document.getElementById('comsHero')) { render(); return; }
  var w = s.plan === 'VT_SCHED' ? schedWords : function (h) { return h; };
  set('comsHero', s.wait ? schedWaitHero(vtHeroInner(s.r, s.inp, s.mon), s.mon) : w(vtHeroInner(s.r, s.inp, s.mon)));
  set('vtMods', vtModsInner(s.r));
  set('wout', w(vtWhatIfBody(s.r)));
  set('toolOut', w(vtLadderInner(s.r, s.comm, s.plan)));
  Array.prototype.forEach.call(document.querySelectorAll('#wpills .pill'), function (b) {
    if (+b.getAttribute('data-n') === (VT.extra || 1)) b.classList.add('on'); else b.classList.remove('on');
  });
}
/* the page, in the VAS order */
/* why the calculator has no projection, in words (constitution II: an absence says why, never a zero) */
function noCommWhy(inp, mon) {
  if (inp.completedDays > 0 && inp.spd == null) return 'Your sales a day is not in the ' + mon + ' figures yet, so the sheet cannot be worked out. It fills in on the next refresh — if it stays like this, tell your team leader.';
  return 'This business month has no working days to project over.';
}
function calcHTML(d, me) {
  var comm = d.vtComm, plan = me.commPlan, inp = commInputs(d, me), mon = monthOf(d.period && d.period.key);
  inp.referralPct = VT.referral;   // entered, never measured — see commInputs
  if (!plan) return '<div class="card vt-calc"><h2>Projected commission</h2><p class="why">Your sub-campaign has no commission sheet in the ' + esc(mon)
    + ' workbook, so there is nothing to project here. Your team leader can tell you how your campaign is paid.</p></div>';
  if (!comm || !comm.brackets || !comm.brackets[plan]) return '<div class="card vt-calc"><h2>Projected commission</h2><p class="why">The commission model for '
    + esc(mon) + ' has not been published yet, so this page has nothing to work from.</p></div>';
  if (plan === 'VT_SCHED') return schedCalcHTML(d, me, comm, inp, mon);
  var r = vtComm(plan, comm, inp, VT.extra || 1, VT.optIn);
  return '<div class="vt-calc">' + (me.today && !(r && r.newMonth) ? vtHead(d, me) : '') + vtComsTop(d, me, plan, inp) + vtFreshNotice(r, mon, inp) + vtComsExplain()
    + '<div class="coms-hero" id="comsHero">' + (r ? vtHeroInner(r, inp, mon)
      : '<div class="lab">Bracket you are on pace for</div><div class="amt">—</div><div class="line">' + esc(noCommWhy(inp, mon)) + '</div>') + '</div>'
    + vtComsFigures(r, inp, comm, plan, mon) + vtWhatIf(r) + vtTopHTML(d, plan) + vtComsTable(r, comm, plan) + '</div>';
}

/* ------------------------------------------------------------------- the Scheduling calculator (spec 080) ----
 * Owner 2026-12-08: "use the VT comms structure I gave you, and build the calculator out exactly like that for vehicle
 * tracking". The Scheduling workbook keys on CASES SCHEDULED a month (18 … 27 a day × 20 days), pays col H, and pays it
 * again (col I) when the fitment rate on the scheduler's own scheduled cases is 80 %+. Same sections, same commCalc —
 * only the unit is "scheduled cases" and the one modifier is the bonus; the Senior Scheduler prizes replace top
 * performers. Without a Schedulers Data file for the month nothing names a scheduler, so the page WAITS — never a R0. */
function schedWords(h) {
  return String(h).replace(/\+(\d) sales? a day/g, '+$1 scheduled a day')
    .replace(/ \(about \d[\d,]* sales at your sheet’s [^)]*\)/g, '')
    .replace(/Based on [^<]*? of a fitment for each extra sale \(your sheet’s fitment rate\) across/g, 'Based on each extra case scheduled a day across')
    .replace(/\bfitments\b/g, 'scheduled cases').replace(/\bfitment\b/g, 'scheduled case')
    .replace(/\bFitments\b/g, 'Scheduled cases').replace(/\bFitment\b/g, 'Scheduled case');
}
/* the start-of-month baseline the waiting calculator runs on: nothing counted, no day worked (vtComm's fresh path) */
function schedWaitInputs(inp) {
  var o = {}; Object.keys(inp).forEach(function (k) { o[k] = inp[k]; });
  o.fitments = 0; o.completedDays = 0; o.schedFitRate = null; return o;
}
/* the hero's "month has just started" line is not true while waiting (the month may be weeks in) — say what it is */
function schedWaitHero(h, mon) {
  return schedWords(h).replace(/<div class="s"[^>]*>[^<]*has just started[^<]*<\/div>/,
    '<div class="s" style="font-size:12px;color:#9FB2CE;margin-top:8px">Worked from the start of ' + esc(mon) + ' because your ' + esc(mon)
    + ' Schedulers Data is not in yet — once it is, this shows your real pace.</div>');
}
function schedExplain(S) {
  return '<div class="card vt-explain" style="border-style:dashed"><h2>How the Scheduling sheet pays</h2>'
    + '<p class="why" style="margin-top:8px">This page is your commission sheet. It works on the <b>cases you scheduled</b> over the whole business month, from the Schedulers Data file. Nothing on this page is earned yet.</p>'
    + '<p class="why" style="margin-top:8px">Each step pays its commission. When <b>' + p1(S.bonus.atLeast) + ' or more</b> of the cases you scheduled are fitted, the sheet pays that commission <b>again</b>.</p>'
    + '<div class="tiny2">The sheet is built on ' + n0(S.dd) + ' dialling days: ' + S.brackets.map(function (b) { return n0(b.perDay) + ' a day = ' + n0(b.scheduled); }).join(' · ') + ' scheduled a month.</div></div>';
}
function schedFigures(r, inp, me, mon) {
  var sc = me.sched || {}, w = inp.completedDays || 0, pct = inp.totalDays > 0 ? Math.min(100, w / inp.totalDays * 100) : 0;
  return '<div class="card figures"><h2>Your figures for ' + esc(mon) + '</h2>'
    + '<p class="why">Your real figures from Agent OS — the cases the Schedulers Data file names you on, by the day scheduled.</p>'
    + '<div class="coms-rows">'
    + '<div><span>Sheet</span><b>Scheduling</b></div>'
    + '<div><span>Working days worked</span><b class="num">' + esc(n0(w)) + '</b></div>'
    + '<div><span>Working days in ' + esc(mon) + '</span><b class="num">' + esc(n0(inp.totalDays)) + '</b></div>'
    + '<div><span>Cases scheduled</span><b class="num">' + esc(n0(sc.scheduled)) + '</b></div>'
    + '<div><span>Of those, fitted</span><b class="num">' + esc(n0(sc.fitted)) + '</b></div>'
    + '<div><span>Fitment rate on your scheduled cases</span><b class="num">' + esc(p1(sc.fitRate)) + '</b></div>'
    + '<div><span>Cancelled</span><b class="num">' + esc(n0(sc.cancelled)) + ' (' + esc(p1(sc.canRate)) + ')</b></div>'
    + '</div>'
    + (r ? '<div class="coms-rows">'
      + '<div><span>Average scheduled a day</span><b class="num">' + esc(n2(r.newMonth ? 0 : r.metrics.averageGWP)) + '</b></div>'
      + '<div><span>Scheduled cases projected</span><b class="num">' + esc(n1(r.metrics.premiumProjected)) + '</b></div>'
      + '<div><span>Remaining days</span><b class="num">' + esc(n0(Math.max(0, r.metrics.remainingDays))) + '</b></div></div>' : '')
    + '<div class="pace"><i style="width:' + pct.toFixed(1) + '%"></i></div>'
    + '<div class="tiny2">Working day pace — ' + esc(n0(w)) + ' of ' + esc(n0(inp.totalDays)) + ' days complete (' + Math.round(pct) + '% of the business month).</div>'
    + '<h3 style="margin-top:16px">Your sheet’s bonus</h3>'
    + '<p class="why">The Scheduling sheet has one modifier: the 80% fitment bonus. There is no opt-in, referral or premium floor on it.</p>'
    + '<div id="vtMods">' + vtModsInner(r) + '</div></div>';
}
/* the Senior Scheduler prizes — ranked by the Worker (vtTop.prizes) among the Scheduling agents; a projection */
function schedPrizes(d, S) {
  var T = d.vtTop, P = (T && T.prizes) || [];
  var val = function (k, v) { return v == null ? '—' : (k === 'fitted' ? n0(v) : p1(v)); };
  return '<div class="card vt-top vt-prizes"><h2>Senior Scheduler prizes</h2>'
    + '<p class="why">Paid to the 1st and 2nd scheduler on each measure, from the Senior Scheduler sheet. Where you stand today — a projection, not a result.</p>'
    + S.prizes.map(function (p) {
      var row = P.filter(function (x) { return x.k === p.k; })[0], board = (row && row.board) || [];
      return '<h3 style="margin-top:14px">' + esc(p.label) + ' <span class="tiny2">1st ' + esc(moneyR(p.first)) + ' · 2nd ' + esc(moneyR(p.second)) + '</span></h3>'
        + (board.length ? '<div class="scroller"><table class="tbl"><thead><tr><th>#</th><th class="l">Scheduler</th><th>' + (p.k === 'fitted' ? 'Fitted' : p.k === 'canRate' ? 'Cancelled' : 'Fitment rate') + '</th></tr></thead><tbody>'
          + board.map(function (x) {
            return '<tr' + (x.me ? ' style="background:var(--green-soft);font-weight:800"' : '') + '><td class="num">' + (x.pos ? n0(x.pos) : '—') + '</td><td class="l">' + esc(x.name)
              + (x.me ? ' <span style="color:var(--green)">(you)</span>' : '') + '</td><td class="num">' + esc(val(p.k, x.value)) + '</td></tr>';
          }).join('') + '</tbody></table></div>'
          : '<p class="why">No scheduler has a measured figure for this yet.</p>');
    }).join('') + '</div>';
}
function schedCalcHTML(d, me, comm, inp, mon) {
  var S = comm.sched, sc = me.sched || {};
  if (!S) return '<div class="card vt-calc"><h2>Projected commission</h2><p class="why">The Scheduling commission sheet for ' + esc(mon) + ' has not been published yet, so this page has nothing to work from.</p></div>';
  if (!sc.loaded) {
    /* WAITING, BUT STILL A CALCULATOR (owner, 8 Dec: "the commission calculator must be interactive like vas analytics").
       With no Schedulers Data the count is unknown — never 0 — so the hero, the +1/+2/+3 what-if and the bracket table
       run on VAS calcRun's start-of-month baseline (vtComm's fresh path): what each bracket takes over the month's
       working days. Every figure is labelled as that, and the waiting card says why. */
    var wi = schedWaitInputs(inp), rw = vtComm('VT_SCHED', comm, wi, VT.extra || 1, null);
    return '<div class="vt-calc">' + vtComsTop(d, me, 'VT_SCHED', inp) + schedExplain(S)
      + '<div class="card vt-wait"><h2>Projected commission — waiting for your count</h2><p class="why">Your commission is paid on the cases you scheduled, and only the <b>Schedulers Data</b> file names who scheduled a case. None has been uploaded for '
      + esc(mon) + ' yet, so your count is not known — it is not 0. Until it lands, the calculator below works from the start of ' + esc(mon)
      + ': what each bracket takes over the month, and what +1, +2 or +3 a day is worth. Ask your team leader to load the ' + esc(mon) + ' Schedulers Data.</p></div>'
      + '<div class="coms-hero" id="comsHero">' + (rw ? schedWaitHero(vtHeroInner(rw, wi, mon), mon)
        : '<div class="lab">Bracket you are on pace for</div><div class="amt">—</div><div class="line">This business month has no working days to project over.</div>') + '</div>'
      + schedWords(vtWhatIf(rw)) + schedPrizes(d, S) + schedWords(vtComsTable(rw, comm, 'VT_SCHED')) + '</div>';
  }
  var r = vtComm('VT_SCHED', comm, inp, VT.extra || 1, null);
  return '<div class="vt-calc">' + vtComsTop(d, me, 'VT_SCHED', inp) + schedWords(vtFreshNotice(r, mon, inp)) + schedExplain(S)
    + '<div class="coms-hero" id="comsHero">' + (r ? schedWords(vtHeroInner(r, inp, mon))
      : '<div class="lab">Bracket you are on pace for</div><div class="amt">—</div><div class="line">This business month has no working days to project over.</div>') + '</div>'
    + schedFigures(r, inp, me, mon) + schedWords(vtWhatIf(r)) + schedPrizes(d, S) + schedWords(vtComsTable(r, comm, 'VT_SCHED')) + '</div>';
}

window.VTView = {
  isVt: isVt,
  /* render(): the VT agent's page owns the screen */
  render: function () { if (isVt(D)) { agentPage(); return true; } return false; },
  /* navFor(): the agent nav for a VT agent; the manager's nav gains "Vehicle Tracking" when VT is in scope */
  nav: function (list, kind) {
    if (kind === 'agent') return isVt(D) ? agentNav() : list;
    if (kind === 'cm') { if (!VT.team) { ensureScope(false); return list; } var out = list.slice(); out.splice(4, 0, ['cm_vt', 'Vehicle Tracking', ICON.results, CM_TABS.map(function (t) { return [t[0], t[1]]; })]); return out; }
    return list;
  },
  /* visibleReportTabs(): a leader with VT agents also gets the three VT reports */
  reportTabs: function (list) { if (!VT.team) { ensureScope(false); return list; } return list.concat(TL_TABS.map(function (t) { return [t[0], t[1]]; })); },
  owns: function (v) { return TL_TABS.concat(CM_TABS).some(function (t) { return t[0] === v; }); },
  teamPage: function (v) { if (TL_TABS.some(function (t) { return t[0] === v; })) { teamPage(v); return true; } return false; },
  cmPage: function (v) { if (CM_TABS.some(function (t) { return t[0] === v; })) { cmPage(v); return true; } return false; },
  /* teamView's "Not reported on this page" row → the agent's VT row, when the VT digest has them */
  teamRow: function (a, nm) {
    if (!VT.team) { ensureScope(false); return ''; }
    var r = (VT.team.agents || []).filter(function (x) { return x.code === a.code; })[0]; if (!r) return '';
    var m = r.mtd || {};
    return '<tr class="vt-teamrow" data-vtrow="' + esc(r.code) + '">' + nm + '<td colspan="11"><b>Vehicle Tracking</b> · ' + esc(subLabel(r.sub)) + ' · ' + esc(ratingText(r)) + ' · sales ' + n0(m.sales) + ' · fitted ' + p1(m.fitRate)
      + ' · missed ' + p1(m.missRate) + ' · ' + p1(m.toTarget) + ' to target <button class="btn2" data-vtcb="' + esc(r.code) + '">Open VT card</button></td></tr>';
  },
  /* scoreFor(cb): the agent's own VT score for a leader's page (spec 088 R3) — undefined = not a VT agent on this slice,
     so the VAS card answers; score null = a VT agent with no rating yet, which paints a dash, never another score */
  scoreFor: function (cb) {
    var r = ((VT.team && VT.team.agents) || []).filter(function (x) { return x.code === cb; })[0]; if (!r) return undefined;
    var g = r.rating || {}, wk = (g.parts || []).filter(function (p) { return p.k === g.weakest; })[0];
    return { score: g.rated ? g.adj : null, driver: g.rated && wk ? { label: drv(VT.team, wk.k).label, points: wk.available, now: fmtDrv(wk) } : null };
  },
  /* teamTarget(): the leader's VT team against its target so far — the engine's own team rule (targeted agents only) */
  teamTarget: function () {
    var ags = ((VT.team && VT.team.agents) || []).filter(function (a) { return a.target > 0; }); if (!ags.length) return null;
    var o = { sales: 0, target: 0 };
    ags.forEach(function (a) { o.sales += (a.mtd && a.mtd.current) || 0; o.target += a.target * (a.workingDays || 0); });
    o.pctT = o.target ? o.sales / o.target : null; return o;
  },
  boot: function () { ensureScope(false); },
  exportReport: exportReport,
  state: function () { return { team: VT.team, cycle: VT.cycle, back: VT.back || '' }; },
  _cardHTML: cardHTML, _howHTML: howHTML, _report: report, _table: table, _dayRow: dayRow,
  _vtComm: vtComm, _commInputs: commInputs, _commMods: commMods, _calcHTML: calcHTML, _optInAdj: optInAdj,
  _todayTopHTML: todayTopHTML, _vtDrillHTML: vtDrillHTML, _vtStandHTML: vtStandHTML,
  _setCalc: function (optIn, extra, referral) { VT.optIn = optIn; VT.extra = extra || 0; VT.referral = referral == null ? null : referral; }
};
})();
