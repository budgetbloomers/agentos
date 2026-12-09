/* verify-vt-today.mjs — the VT agent's Today page (owner 2026-12-02: "yes build it out like the vas today").
 *
 * VTEngine.todayFor decides every judgement on the page and vt-view.js only paints it. This suite proves:
 *   A  a tile's verdict is READ OFF the rating card beneath it — same value, same target, same floor — for every agent on
 *      a fictional floor built through the real engine, so a tile can never disagree with the card;
 *   B  the four bands (ON TRACK / WATCH / FOCUS / NO DATA) at their edges;
 *   C  "your number for today": the month target over the agent's own working days, the sales still needed, a day;
 *   D  team-leader help mirrors the VAS drill rules (worker/src/drill.mjs): sessions below, pace, QA focus, attendance;
 *   E  last session, momentum and best day read WORKED days from the register, and are null — never noughts — without one;
 *   F  the rule section is the rule book's (VT_RULES.today), and the digest carries `today` on every agent row.
 * Fictional people only (CB91xx, vt-digest-fixture.mjs). Run: node verify-vt-today.mjs
 */
import { ENG, vtDigest, VAS_FX } from './vt-digest-fixture.mjs';

let pass = 0, fail = 0; const failures = [];
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; failures.push(n + (d ? ' — ' + d : '')); console.log('  FAIL ' + n + (d ? ' — ' + d : '')); } };
const head = (s) => console.log('\n== ' + s + ' ==');
const T = ENG.VT_RULES.today, F = ENG.VT_RULES.rating.floor;

/* a hand-built row: parts as rating() shapes them, a daily target, the month so far */
const part = (k, value, target, extra = {}) => {
  const att = value != null && target != null && target > 0 ? Math.min(1, Math.max(0, value / target)) : null;
  return { k, w: 0, dir: 'higher', value, target, att, onTarget: value == null || target == null ? null : value >= target, measured: value != null && target != null, window: 'month', ...extra };
};
const rowOf = (parts, o = {}) => ({ target: 2, workingDays: 10, mtd: { sales: 15, spd: 1.5, toTarget: 0.75 }, days: [], rating: { parts }, ...o });

head('A · six month-to-date tiles, like VAS Today (spec 075 — the fictional floor, through the real engine)');
{
  /* SPEC 075 REPLACED "every tile is the card beneath it". The owner: "today is not showing the kpi and today needs to
     be like vas". VAS Today's tiles are month-to-date and carry a value from the first day; the rating card keeps its
     own windows (CLAUDE.md NN12: two windows, both true). So each tile is checked against the agent's own month here. */
  const d = vtDigest(), V = VAS_FX, C = ENG.VT_COMM_RULES;
  const agents = d.agents || [];
  ok('every agent row carries today', agents.every((a) => a.today && Array.isArray(a.today.tiles)), agents.filter((a) => !a.today).map((a) => a.code).join(','));
  /* spec 080: a scheduler's Today is their own month (today.schedTiles); every seller keeps the sales tiles */
  ok('six tiles, in the rule book\'s order (schedTiles for a scheduler)', agents.every((a) => JSON.stringify(a.today.tiles.map((t) => t.k)) === JSON.stringify(a.sub === 'scheduling' ? T.schedTiles.filter((k) => (a.sched && a.sched.loaded) || !/^sched/.test(k)) : T.tiles)), JSON.stringify(T.tiles));
  const near = (x, y) => (x == null && y == null) || (x != null && y != null && Math.abs(x - y) < 1e-3);   // the digest keeps six decimals
  const off = [];
  agents.filter((a) => a.sub !== 'scheduling').forEach((a) => {   // a scheduler's tiles are checked in §080 below
    const m = a.mtd || {}, tile = (k) => a.today.tiles.find((t) => t.k === k), wd = m.workingDays || 0, tgt = a.target > 0 ? a.target : null;
    const ta = tile('targetAch'), fi = tile('fitted'), fr = tile('fitRate'), ap = tile('avgPremium'), qa = tile('qa'), at = tile('attendance');
    if (!near(ta.value, tgt && wd > 0 && m.toTarget != null ? m.toTarget * 100 : null)) off.push(a.code + ' targetAch ' + ta.value);
    if (!near(fi.value, wd > 0 ? (m.fitDone || 0) : null)) off.push(a.code + ' fitted ' + fi.value);
    if (!near(fi.target, tgt && wd > 0 && m.fitBudget != null ? Math.round(tgt * wd * m.fitBudget * 10) / 10 : null)) off.push(a.code + ' fitted target ' + fi.target);
    if (!near(fr.value, m.sales > 0 && m.fitRate != null ? m.fitRate * 100 : null)) off.push(a.code + ' fitRate ' + fr.value);
    if (!near(ap.value, m.fitDone > 0 ? m.value / m.fitDone : null)) off.push(a.code + ' avgPremium ' + ap.value);
    const floored = a.commPlan && C.premiumFloor.plans.indexOf(a.commPlan) > -1;
    if (!near(ap.target, floored ? C.premiumFloor.penaltyUnder : null)) off.push(a.code + ' avgPremium target ' + ap.target);
    const reg = (V.days[a.code] || []).filter((r) => r.d >= d.period.from && r.d <= d.period.asOf), worked = {};
    reg.forEach((r) => { if (+r.act > 0) worked[r.d] = 1; });
    const ev = ((V.evals || {})[a.code] || []).filter((e) => worked[e.d]);
    if (!near(qa.value, ev.length ? ev.reduce((s, e) => s + e.s, 0) / ev.length : null)) off.push(a.code + ' qa ' + qa.value);
    const emp = reg.reduce((s, r) => s + (+r.emp || 0), 0), act = reg.reduce((s, r) => s + (+r.act || 0), 0);
    if (!near(at.value, emp > 0 ? act / emp * 100 : null)) off.push(a.code + ' attendance ' + at.value);
  });
  ok('each tile is the agent\'s own month to date: sales a day ÷ target, fitments done (vs target × days × fitment budget), fitment rate, average premium per unit fitted (vs the sheet\'s floor), QA on worked days, attended ÷ scheduled',
    !off.length, off.slice(0, 5).join('; '));
  /* data-model.md: status 'none' ⇒ value === null; status 'shown' ⇒ value !== null && target === null */
  const bad = [];
  agents.forEach((a) => a.today.tiles.forEach((t) => {
    if (t.status === 'none' && t.value !== null) bad.push(a.code + ' ' + t.k + ' none with a value');
    if (t.status === 'shown' && !(t.value !== null && t.target === null)) bad.push(a.code + ' ' + t.k + ' shown wrongly');
    if (t.status === 'none' && !t.why) bad.push(a.code + ' ' + t.k + ' none without a reason');
  }));
  ok('NO DATA carries no figure and says why; "shown, not scored" carries a figure and no target', !bad.length, bad.slice(0, 4).join('; '));
  const me = agents.find((a) => a.code === 'CB9101');
  ok('an agent with month data has a figure on every tile whose KPI has data (CB9101: all six)', me && me.today.tiles.every((t) => t.value !== null), me && JSON.stringify(me.today.tiles.map((t) => [t.k, t.value])));
  ok('a Digital agent\'s average premium is "shown, not scored" — the Digital sheet has no premium floor', me && me.commPlan === 'VT_DIGITAL_EXP' && me.today.tiles.find((t) => t.k === 'avgPremium').status === 'shown');
  const w = me && me.today.window;
  ok('the tiles name their window: the business month so far, from ≤ to', !!w && w.from <= w.to && w.to === d.period.asOf, JSON.stringify(w));
}

head('B · the bands, at their edges');
{
  const st = (v, t) => ENG.tileStatus(part('x', v, t), F);
  ok('at target → ON TRACK', st(2, 2) === 'pass');
  ok('just short → WATCH', st(1.99, 2) === 'watch');
  ok('exactly at the floor → WATCH (still earning — points start at the floor)', st(F * 2, 2) === 'watch');
  ok('just under the floor → FOCUS', st(F * 2 - 0.01, 2) === 'focus');
  ok('no value → NO DATA, never FOCUS', st(null, 2) === 'none');
  ok('no target (Conversion with none set) → NO DATA', st(5, null) === 'none');
  ok('a real 0 against a target → FOCUS (a nought measured is an outcome)', st(0, 2) === 'focus');
}

head('C · your number for today');
{
  const r = ENG.todayFor(rowOf([]), { daysTotal: 20, register: null });
  const n = r.number;
  ok('month target = daily target × the agent\'s own working days (2 × 20 = 40)', n.target === 40, String(n.target));
  ok('still needed = month target − sales so far (40 − 15 = 25)', n.need === 25, String(n.need));
  ok('days left = working days − days done (20 − 10 = 10)', n.daysLeft === 10, String(n.daysLeft));
  ok('a day = need ÷ days left, rounded UP (25 ÷ 10 → 3)', n.perDay === 3, String(n.perDay));
  ok('the daily target travels for the sentence', n.perDayTarget === 2);
  const done = ENG.todayFor(rowOf([], { mtd: { sales: 44, spd: 4.4, toTarget: 2.2 } }), { daysTotal: 20 }).number;
  ok('target reached → need 0, reached, no daily ask', done.need === 0 && done.reached === true && done.perDay === null, JSON.stringify(done));
  const noT = ENG.todayFor(rowOf([], { target: null }), { daysTotal: 20 }).number;
  ok('no target on file → no number at all (never a 0)', noT.target === null && noT.need === null && noT.perDay === null, JSON.stringify(noT));
  const end = ENG.todayFor(rowOf([], { workingDays: 20 }), { daysTotal: 20 }).number;
  ok('no working day left → no daily ask', end.daysLeft === 0 && end.perDay === null);
  const tr = ENG.todayFor(rowOf([]), { daysTotal: 20 }).track;
  ok('tracking: target to date = daily target × days done (2 × 10 = 20), pct = the engine\'s own toTarget',
    tr.target === 20 && tr.sales === 15 && tr.pct === 0.75, JSON.stringify(tr));
  /* ROLLOVER IS NOT THIS MONTH'S SALES. mtd.sales holds sales still in play from an earlier month; Target Achievement
     (sales a day) counts only mtd.current. The number and the strip must count the same, or "29 of 71.5" sits beside
     "35 % of target" — exactly what the first browser check caught. */
  const ro = ENG.todayFor(rowOf([], { mtd: { sales: 15, current: 12, spd: 1.2, toTarget: 0.6 } }), { daysTotal: 20 });
  ok('this month\'s sales are mtd.current, never the in-play total with rollover (12, not 15)', ro.number.sales === 12 && ro.track.sales === 12, JSON.stringify([ro.number.sales, ro.track.sales]));
  ok('…so the strip\'s sales over its target equal its own percentage (12 / 20 = 0.6)', Math.abs(ro.track.sales / ro.track.target - ro.track.pct) < 1e-9, JSON.stringify(ro.track));
  ok('…and the daily ask is worked from them (40 − 12 = 28 over 10 days → 3)', ro.number.need === 28 && ro.number.perDay === 3, JSON.stringify(ro.number));
  const trs = (p) => ENG.todayFor(rowOf([], { mtd: { sales: 15, spd: 1.5, toTarget: p } }), { daysTotal: 20 }).track.status;
  ok('the tracking verdict uses the tiles\' own floor: over target → pass, short but above the floor → watch, under → focus',
    trs(1) === 'pass' && trs(F) === 'watch' && trs(F - 0.01) === 'focus' && trs(null) === 'none', [trs(1), trs(F), trs(F - 0.01), trs(null)].join(','));
}

head('D · team-leader help mirrors the VAS drill rules (on the month-to-date tiles)');
{
  /* rows as the v2 engine reads them: the month's figures and the register / evaluations, never the card's parts */
  const TG = { targetAch: 100, qa: 90, attendance: 95 };
  const reg = (n, act) => Array.from({ length: n }, (_, i) => ({ d: '2026-11-0' + (i + 1), act: act ? act[i] : 1, emp: 1 }));
  const days = (sales) => sales.map((s, i) => ({ d: '2026-11-0' + (i + 1), sales: s }));
  const ctx = (o = {}) => ({ daysTotal: 20, register: reg(5), evals: [], targets: TG, fitBudget: 0.85, floor: null, ...o });
  const tileOf = (row, c, k) => ENG.todayFor(row, c).tiles.find((t) => t.k === k);
  const ta = (sales, mtd) => tileOf(rowOf([], { days: days(sales), workingDays: 5, mtd: { sales: 15, current: 7.5, spd: 1.5, toTarget: 0.75, ...mtd } }), ctx(), 'targetAch');
  const t3 = ta([1, 1, 1, 3, 3]);
  ok('Target achieved below target in 3 of the last 5 worked sessions → help recommended', t3.status === 'watch' && t3.tlHelp && t3.help.rule === 'sessions' && t3.below === 3 && t3.of === 5, JSON.stringify(t3));
  const t2 = ta([1, 1, 3, 3, 3], { spd: 3 });
  ok('only 2 of 5 below and a pace that can close it → not yet', !t2.tlHelp && t2.help === null, JSON.stringify(t2));
  const tp = ta([2, 2, 2, 2, 2], { spd: 1 });
  ok('a daily ask over 1.5 × the agent\'s pace → help recommended (pace)', tp.tlHelp && tp.help.rule === 'pace', JSON.stringify(tp.help));
  ok('a tile needing attention carries its action and its Help Center topic', t3.action === T.actions.targetAch && t3.topic === T.topics.targetAch);
  const fi = tileOf(rowOf([], { days: days([1, 1, 1, 3, 3]), workingDays: 5, mtd: { sales: 15, current: 7.5, spd: 1.5, toTarget: 0.75, fitDone: 4 } }), ctx(), 'fitted');
  ok('Fitments done: target 2 × 5 days × 0.85 = 8.5; 4 done is under half → FOCUS, and it shares Target achieved\'s sessions rule (3 of 5 below → help)',
    fi.target === 8.5 && fi.value === 4 && fi.status === 'focus' && fi.tlHelp && fi.help && fi.help.rule === 'sessions', JSON.stringify(fi));

  const qa = (s) => tileOf(rowOf([], { workingDays: 5 }), ctx({ evals: [{ d: '2026-11-01', s }] }), 'qa');
  ok('QA in FOCUS → help always recommended', qa(40).status === 'focus' && qa(40).tlHelp && qa(40).help.rule === 'qa', JSON.stringify(qa(40)));
  ok('QA in WATCH → not yet', qa(80).status === 'watch' && !qa(80).tlHelp);
  const fr = (r) => tileOf(rowOf([], { workingDays: 5, mtd: { sales: 10, current: 10, spd: 2, toTarget: 1, fitRate: r } }), ctx(), 'fitRate');
  ok('Fitment rate in FOCUS → help recommended (no per-session evidence in VT, so FOCUS decides)', fr(0.3).status === 'focus' && fr(0.3).tlHelp && fr(0.3).help.rule === 'focus', JSON.stringify(fr(0.3)));
  ok('Fitment rate in WATCH → not yet, but the action shows', fr(0.7).status === 'watch' && !fr(0.7).tlHelp && fr(0.7).action === T.actions.fitRate);
  const at = tileOf(rowOf([], { workingDays: 5 }), ctx({ register: reg(5, [0, 0, 1, 0, 1]) }), 'attendance');
  ok('Attendance absent on 3 of the last 5 scheduled shifts → help recommended', at.status === 'focus' && at.tlHelp && at.help.rule === 'sessions' && at.below === 3, JSON.stringify(at));
  const good = qa(95);
  ok('a tile ON TRACK carries no action and no help', good.status === 'pass' && good.action === null && !good.tlHelp && good.help === null);
  /* the average premium is BINARY: the workbook's floor either costs 20 % or nothing */
  const ap = (v, floor) => tileOf(rowOf([], { workingDays: 5, mtd: { sales: 10, current: 10, fitDone: 10, value: v * 10, spd: 2, toTarget: 1 } }), ctx({ floor }), 'avgPremium');
  ok('average premium at or over the floor → ON TRACK; under it → FOCUS (never WATCH: under the floor costs a fifth)',
    ap(189, 189).status === 'pass' && ap(188, 189).status === 'focus' && ap(100, 189).status === 'focus', [ap(189, 189).status, ap(188, 189).status].join(','));
  ok('on a sheet with no floor it is "shown, not scored"', ap(150, null).status === 'shown' && ap(150, null).value === 150);
}

head('E · last session, momentum, best day — worked days only');
{
  const days = [{ d: '2026-11-02', sales: 1 }, { d: '2026-11-03', sales: 2 }, { d: '2026-11-04', sales: 0 }, { d: '2026-11-05', sales: 3 }, { d: '2026-11-06', sales: 2 }];
  const reg = [{ d: '2026-11-02', act: 1, emp: 1 }, { d: '2026-11-03', act: 1, emp: 1 }, { d: '2026-11-04', act: 0, emp: 1 },
    { d: '2026-11-05', act: 1, emp: 1 }, { d: '2026-11-06', act: 1, emp: 1 }];
  const r = ENG.todayFor(rowOf([], { days }), { daysTotal: 20, register: reg });
  ok('the last session is the last WORKED day, with its sales and whether it hit target', r.last && r.last.d === '2026-11-06' && r.last.sales === 2 && r.last.hit === true, JSON.stringify(r.last));
  ok('the absent day (act 0) neither breaks nor joins the run: 2, 3, 2 on target → a run of 3', r.streak === 3, String(r.streak));
  ok('best day this month', r.best && r.best.sales === 3 && r.best.d === '2026-11-05', JSON.stringify(r.best));
  const short = ENG.todayFor(rowOf([], { days: days.concat([{ d: '2026-11-09', sales: 1 }]) }), { daysTotal: 20, register: reg.concat([{ d: '2026-11-09', act: 1, emp: 1 }]) });
  ok('a short last session → hit false, run 0', short.last.hit === false && short.streak === 0, JSON.stringify([short.last, short.streak]));
  const none = ENG.todayFor(rowOf([], { days }), { daysTotal: 20, register: null });
  ok('no register loaded → last session and momentum are null (unknown), never a run of noughts',
    none.last === null && none.streak === null && none.register === false, JSON.stringify([none.last, none.streak]));
  ok('…and the best day still shows (it needs only the agent\'s own sales)', none.best && none.best.sales === 3);
}

head('F · the rules are the rule book\'s');
{
  ok('VT_RULES carries today: tlHelp, topics, actions', !!T && !!T.tlHelp && !!T.topics && !!T.actions);
  const drv = ENG.VT_RULES.rating.drivers.map((d) => d.k);
  ok('one action and one Help Center topic for every driver', drv.every((k) => T.actions[k] && T.topics[k]), drv.filter((k) => !T.actions[k] || !T.topics[k]).join(','));
  const HELP = ['Review my call', 'Explain what to say', 'Explain the product', 'Explain my quality result', 'Help with the system', 'Something else'];
  ok('every topic is a real Help Center category', Object.values(T.topics).every((t) => HELP.includes(t)), JSON.stringify(T.topics));
  ok('the VAS drill thresholds, carried not retyped in code (3 of 5, 1.5 × pace)', T.tlHelp.sessionsBelow === 3 && T.tlHelp.ofLast === 5 && T.tlHelp.paceMultiple === 1.5);
}

head('G · freshness and wording (spec 075, T003)');
{
  /* the fixture's uploads end on 10 Nov: its November business month (26 Oct – 25 Nov) holds them, its December one
     (26 Nov – 25 Dec) does not — exactly the live state the owner saw on 2 Dec */
  const dec = vtDigest('cycle-2026-12'), nov = vtDigest();
  ok('a business month whose newest upload predates its start is stale', dec.period && dec.period.stale === true, JSON.stringify(dec.period));
  ok('…and names the date of the newest figures', dec.period && dec.period.newestOn === dec.period.asOf && !!dec.period.newestOn, JSON.stringify(dec.period));
  ok('a business month with an upload inside it is not stale', nov.period && nov.period.stale === false, JSON.stringify(nov.period));
  const empty = ENG.emptyCyclePayload('cycle-2026-12', {});
  ok('an empty cycle payload carries the flag too (nothing uploaded for it)', empty.period && empty.period.stale === true && empty.period.newestOn === null, JSON.stringify(empty.period));
  const ord = [[1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [5, '5th'], [11, '11th'], [12, '12th'], [13, '13th'], [21, '21st'], [22, '22nd'], [23, '23rd'], [101, '101st'], [111, '111th']];
  const bad = ord.filter(([n, w]) => !ENG.ordinal || ENG.ordinal(n) !== w).map(([n, w]) => n + '→' + (ENG.ordinal ? ENG.ordinal(n) : 'no ordinal()') + ' want ' + w);
  ok('ordinals read correctly (1st, 2nd, 3rd, 11th, 21st …)', !bad.length, bad.join('; '));
  const src = (await import('node:fs')).readFileSync(new URL('../vt-engine.js', import.meta.url), 'utf8');
  ok('no reason sentence glues "th" onto a number any more', !/\+\s*'th\b/.test(src));
}

head('H · never contradict, never paint zeros (spec 075 US3, T027)');
{
  /* the owner's screenshot: "Your number for today: target of 150 sales" beside "How you are tracking: 0 of 0,0 sales —
     We need a target on file". A target with no day counted is NOT STARTED, never "no target". */
  const ns = ENG.todayFor(rowOf([], { workingDays: 0, mtd: { sales: 0, current: 0, toTarget: null } }), { daysTotal: 20 });
  ok('a target with no working day counted → track "notStarted", and the number for today still quotes the month\'s target',
    ns.track.status === 'notStarted' && ns.number.target === 40, JSON.stringify([ns.track, ns.number.target]));
  const nt = ENG.todayFor(rowOf([], { target: null, workingDays: 0, mtd: {} }), { daysTotal: 20 });
  ok('…while no target at all stays "none"', nt.track.status === 'none');
  /* a stale month (the fixture's December: newest upload 10 Nov, month from 26 Nov) — the live state of 2 Dec */
  const dec = vtDigest('cycle-2026-12');
  const rows = (dec.agents || []).filter((a) => a.today);
  ok('the stale month has agent rows to check', rows.length > 0, String(rows.length));
  const leaky = [];
  /* the four tiles that come from the VT uploads; QA and Attendance read the register and answer for themselves
     (section I — owner 2026-12-02: "the kpi need to read on the VT today as well") */
  const CASE = ['targetAch', 'fitted', 'fitRate', 'avgPremium'];
  rows.forEach((a) => a.today.tiles.filter((t) => CASE.includes(t.k)).forEach((t) => { if (t.status !== 'none' || t.value !== null || !/nothing uploaded for this business month yet/.test(t.why || '')) leaky.push(a.code + ' ' + t.k + ' ' + t.status + ' ' + t.value); }));
  ok('stale: the four sales and fitment tiles are NO DATA with "nothing uploaded for this business month yet" — no rollover figure, no zero', !leaky.length, leaky.slice(0, 4).join('; '));
  ok('stale: no window (nothing in the month to cover), so no page can print "26 Nov – 10 Nov"', rows.every((a) => a.today.window === null), JSON.stringify(rows[0] && rows[0].today.window));
  ok('stale: the tracking strip is "notStarted" for anyone with a target', rows.filter((a) => a.target > 0).every((a) => a.today.track.status === 'notStarted'));
  const nov = vtDigest();
  ok('in-month: every agent\'s window runs forwards (from ≤ to)', nov.agents.every((a) => !a.today.window || a.today.window.from <= a.today.window.to));
}

head('I · the KPIs read even when the VT uploads are behind (owner 2026-12-02: "the kpi need to read on the VT today")');
{
  /* QA and Attendance come from the attendance register and the QA evaluations, which VAS loads daily — not from the VT
     uploads. A stale VT case book must not hide them: they read the register to its own newest date. */
  const reg = [{ d: '2026-11-27', act: 1, emp: 1 }, { d: '2026-11-30', act: 1, emp: 1 }, { d: '2026-12-01', act: 0, emp: 1 }];
  const r = ENG.todayFor(rowOf([], { workingDays: 0, mtd: { sales: 3, current: 0, fitRate: 0, toTarget: null } }),
    { daysTotal: 20, stale: true, register: [], registerAll: reg, windowFrom: '2026-11-26', windowTo: '2026-11-10', evals: [{ d: '2026-11-30', s: 88 }], targets: { targetAch: 100, qa: 90, attendance: 95 }, fitBudget: 0.85, floor: 189 });
  const tile = (k) => r.tiles.find((t) => t.k === k);
  ok('a stale VT month still reads Attendance from the register (2 of 3 scheduled shifts → 66.7 %)', Math.abs(tile('attendance').value - 200 / 3) < 1e-6, JSON.stringify(tile('attendance')));
  ok('…and QA from the evaluations on worked days (88 %)', tile('qa').value === 88, JSON.stringify(tile('qa')));
  ok('…while the four sales and fitment tiles are NO DATA in the month (no rollover figure)', ['targetAch', 'fitted', 'fitRate', 'avgPremium'].every((k) => tile(k).status === 'none' && tile(k).value === null));
  ok('…and the last session / momentum stay unknown — sales on those days are not uploaded, so never "0 sales, short of target"', r.last === null && r.streak === null, JSON.stringify([r.last, r.streak]));
  ok('the tiles say how far they reach (the register\'s newest day)', r.window && r.window.to === '2026-12-01', JSON.stringify(r.window));

  /* the four sales and fitment tiles read the NEWEST month that has figures — the business month just closed, final —
     labelled as such, until the current month's uploads land */
  const dec = vtDigest('cycle-2026-12'), nov = vtDigest();
  const both = ENG.withPrevious ? ENG.withPrevious(dec, nov) : dec, me = both.agents.find((a) => a.code === 'CB9101'), was = nov.agents.find((a) => a.code === 'CB9101');
  const P = me && me.today && me.today.prev;
  ok('a stale month carries the closed month\'s final figures for the four sales and fitment tiles', !!P && P.key === nov.period.key && JSON.stringify(P.tiles.map((t) => t.k)) === JSON.stringify(['targetAch', 'fitted', 'fitRate', 'avgPremium']), JSON.stringify(P && { key: P.key, k: P.tiles.map((t) => t.k) }));
  ok('…exactly as that month published them (same values and verdicts)', !!P && P.tiles.every((t) => { const o = was.today.tiles.find((x) => x.k === t.k); return o && o.value === t.value && o.status === t.status; }));
  ok('…with that month\'s dates, to label it on the page', !!P && P.from === nov.period.from && P.asOf === nov.period.asOf, JSON.stringify(P && [P.from, P.asOf]));
  const fresh = ENG.withPrevious ? ENG.withPrevious(nov, vtDigest('cycle-2026-10')) : nov;
  ok('a month with its own uploads is left exactly as it is (no previous month attached)', fresh.agents.every((a) => !a.today || !a.today.prev));
  ok('withPrevious never changes its inputs', !dec.agents.some((a) => a.today && a.today.prev));
}

/* spec 080 — a scheduler's Today (owner on CB112's page, 2026-12-08: "there is all 0, and the socre is not adding up").
   A scheduler makes no sales, so the sales tiles could only read 0. Their Today is their own month off the Schedulers
   Data, against the Scheduling sheet; without that file for the month every one of those figures WAITS, in words. */
head('080 · a scheduler\'s Today: their scheduled cases, never sales zeros');
{
  const CY = 'cycle-2026-11', fx = await import('./vt-digest-fixture.mjs'), cyc = ENG.periods.cycleByKey(CY);
  const base = ENG.bookFromRpc(fx.bookRpc(cyc.from)), S = ENG.VT_COMM_RULES.sched;
  const named = Object.values(base.cases).filter((c) => c.soldOn && c.soldOn >= cyc.from).sort((a, b) => (a.caseNumber < b.caseNumber ? -1 : 1)).slice(0, 40);
  const book = JSON.parse(JSON.stringify(base)); named.forEach((c) => { book.cases[c.caseNumber].schedulerCb = 'CB9104'; });
  const dig = (b) => ENG.digest(ENG.model(b, fx.ROSTER, { cycleKey: CY, aliases: {}, receipts: fx.FX.receipts, vas: VAS_FX }), { updatedAt: '2026-11-10T06:20:00Z' });
  const s1 = dig(book).agents.find((a) => a.code === 'CB9104'), t1 = s1.today, tile = (t, k) => t.tiles.find((x) => x.k === k);
  ok('(080T-a) the tiles are the scheduler\'s: scheduled, fitted, fitment rate and cancelled on their bookings, then QA and Attendance', JSON.stringify(t1.tiles.map((t) => t.k)) === JSON.stringify(T.schedTiles), JSON.stringify(t1.tiles.map((t) => t.k)));
  ok('(080T-a) Cases scheduled = the 40 the Schedulers Data names them on, against the first bracket\'s pace × days worked',
    tile(t1, 'scheduled').value === 40 && tile(t1, 'scheduled').target === S.brackets[0].perDay * t1.number.daysDone, JSON.stringify(tile(t1, 'scheduled')));
  ok('(080T-a) the fitment rate on their bookings is judged against the sheet\'s 80 % bonus bar', tile(t1, 'schedFitRate').target === 80 && Math.abs(tile(t1, 'schedFitRate').value - s1.sched.fitRate * 100) < 1e-6, JSON.stringify(tile(t1, 'schedFitRate')));
  ok('(080T-a) the number is in scheduled cases, to the next Scheduling bracket (360 from 40)', t1.number.unit === 'scheduled' && t1.number.target === 360 && t1.number.need === 320 && t1.number.bracketComm === 500 && !t1.number.waiting, JSON.stringify(t1.number));
  ok('(080T-a) tracking is scheduled against the first bracket\'s pace', t1.track.unit === 'scheduled' && t1.track.sales === 40 && t1.track.target === S.brackets[0].perDay * t1.number.daysDone, JSON.stringify(t1.track));
  ok('(080T-a) My Progress tables come from their bookings: byWeek sums to the month, byDay covers the month', s1.sched.byWeek.reduce((t, w) => t + w.scheduled, 0) === 40 && s1.sched.byDay.reduce((t, x) => t + x.scheduled, 0) === 40, JSON.stringify(s1.sched.byWeek.map((w) => w.scheduled)));
  const s0 = dig(base).agents.find((a) => a.code === 'CB9104'), t0 = s0.today;
  /* owner, 8 Dec round 2: "add talk time to the score and remove the ones that are not there" */
  ok('(080T-b) no Schedulers Data for the month: the four booking tiles are NOT drawn (no dashes); QA, Talk time and Attendance are',
    JSON.stringify(t0.tiles.map((t) => t.k)) === '["qa","talk","attendance"]', JSON.stringify(t0.tiles.map((t) => t.k)));
  { const tk = tile(t0, 'talk'), tp = (s0.rating.parts || []).find((p) => p.k === 'talk') || {};
    ok('(080T-b) the Talk time tile: dialler minutes per worked day, against the same talk target the score uses', tk && tk.unit === 'min' && tk.target === tp.target && (tp.measured ? tk.value > 0 : true), JSON.stringify([tk, tp.target, tp.measured])); }
  ok('(080T-b) …the number and tracking wait too, naming the first bracket', t0.number.waiting === true && t0.number.sales == null && t0.number.target === 360 && t0.track.status === 'waiting', JSON.stringify([t0.number, t0.track]));
  ok('(080T-b) …QA and Attendance still read the register (the scheduler\'s own data)', ['qa', 'attendance'].every((k) => tile(t0, k)), '');
  const seller = dig(book).agents.find((a) => a.sub !== 'scheduling');
  ok('(080T-c) a seller\'s Today is untouched by the scheduler branch', JSON.stringify(seller.today.tiles.map((t) => t.k)) === JSON.stringify(T.tiles) && seller.today.number.unit === undefined);
  /* the card's parts flag the sales drivers a scheduler does not have, so the page can leave them off the bars */
  ok('(080T-d) the scheduler\'s three sales drivers carry noSales; QA, Talk and Attendance do not', s1.rating.parts.filter((p) => p.noSales).map((p) => p.k).join() === 'fitRate,targetAch,conv', s1.rating.parts.map((p) => p.k + ':' + !!p.noSales).join(' '));
}

console.log(`\n${pass} passed, ${fail} failed`);
failures.forEach((f) => console.log('  · ' + f));
process.exit(fail ? 1 : 0);
