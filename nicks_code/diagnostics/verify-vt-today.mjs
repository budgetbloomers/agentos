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
import { ENG, vtDigest } from './vt-digest-fixture.mjs';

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

head('A · every tile is the card beneath it (the fictional floor, through the real engine)');
{
  const d = vtDigest();
  const rated = (d.agents || []).filter((a) => a.rating && a.rating.parts && a.rating.parts.length);
  ok('the digest has agents with a rating card to read off', rated.length > 0, String(rated.length));
  ok('every agent row carries today', (d.agents || []).every((a) => a.today && Array.isArray(a.today.tiles)), (d.agents || []).filter((a) => !a.today).map((a) => a.code).join(','));
  const off = [];
  rated.forEach((a) => a.rating.parts.forEach((p, i) => {
    const t = a.today.tiles[i];
    if (!t || t.k !== p.k) off.push(a.code + ' ' + p.k + ': no tile');
    else if (t.status !== ENG.tileStatus(p, F)) off.push(a.code + ' ' + p.k + ': tile ' + t.status + ' vs card ' + ENG.tileStatus(p, F));
    else if (t.value !== p.value || t.target !== p.target) off.push(a.code + ' ' + p.k + ': tile shows ' + t.value + '/' + t.target + ', card ' + p.value + '/' + p.target);
  }));
  ok('one tile per driver, in the card\'s order, with the card\'s own value, target and verdict', !off.length, off.slice(0, 4).join('; '));
  const passOnTarget = rated.every((a) => a.rating.parts.every((p, i) => a.today.tiles[i].status !== 'pass' || p.onTarget === true));
  ok('no tile says ON TRACK over a driver the card has short of target', passOnTarget);
  const noPoints = rated.every((a) => a.rating.parts.every((p, i) => a.today.tiles[i].status !== 'focus' || (p.att != null && p.att < F)));
  ok('FOCUS only where the card gives the driver no points (under rating.floor)', noPoints);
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

head('D · team-leader help mirrors the VAS drill rules');
{
  const reg = (sales, opts = {}) => sales.map((s, i) => ({ d: '2026-11-0' + (i + 1), act: opts.act ? opts.act[i] : 1, emp: 1 }));
  const days = (sales) => sales.map((s, i) => ({ d: '2026-11-0' + (i + 1), sales: s }));
  const ta = (sales, o = {}) => ENG.todayFor(rowOf([part('targetAch', 70, 100)], { days: days(sales), ...o }), { daysTotal: 20, register: reg(sales) }).tiles[0];
  const t3 = ta([1, 1, 1, 3, 3]);
  ok('Target Achievement below target in 3 of the last 5 worked sessions → help recommended', t3.tlHelp && t3.why.rule === 'sessions' && t3.below === 3 && t3.of === 5, JSON.stringify(t3.why));
  const t2 = ta([1, 1, 3, 3, 3], { mtd: { sales: 15, spd: 3, toTarget: 0.75 } });
  ok('only 2 of 5 below and a pace that can close it → not yet', !t2.tlHelp && t2.why === null, JSON.stringify(t2));
  const tp = ta([2, 2, 2, 2, 2], { mtd: { sales: 15, spd: 1 } });
  ok('a daily ask over 1.5 × the agent\'s pace → help recommended (pace)', tp.tlHelp && tp.why.rule === 'pace', JSON.stringify(tp.why));
  ok('a tile needing attention carries its action and its Help Center topic', t3.action === T.actions.targetAch && t3.topic === T.topics.targetAch);

  const qa = (v) => ENG.todayFor(rowOf([part('qa', v, 90)]), { daysTotal: 20 }).tiles[0];
  ok('QA in FOCUS → help always recommended', qa(40).status === 'focus' && qa(40).tlHelp && qa(40).why.rule === 'qa');
  ok('QA in WATCH → not yet', qa(80).status === 'watch' && !qa(80).tlHelp);
  const fr = (v) => ENG.todayFor(rowOf([part('fitRate', v, 0.85)]), { daysTotal: 20 }).tiles[0];
  ok('Fitment Rate in FOCUS → help recommended (no per-session evidence in VT, so FOCUS decides)', fr(0.3).tlHelp && fr(0.3).why.rule === 'focus');
  ok('Fitment Rate in WATCH → not yet, but the action shows', !fr(0.7).tlHelp && fr(0.7).action === T.actions.fitRate);
  const att = ENG.todayFor(rowOf([part('attendance', 60, 95)]), { daysTotal: 20, register: reg([1, 1, 1, 1, 1], { act: [0, 0, 1, 0, 1] }) }).tiles[0];
  ok('Attendance absent on 3 of the last 5 scheduled shifts → help recommended', att.tlHelp && att.why.rule === 'sessions' && att.below === 3, JSON.stringify(att));
  const good = ENG.todayFor(rowOf([part('qa', 95, 90)]), { daysTotal: 20 }).tiles[0];
  ok('a driver ON TRACK carries no action and no help', good.status === 'pass' && good.action === null && !good.tlHelp && good.why === null);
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

console.log(`\n${pass} passed, ${fail} failed`);
failures.forEach((f) => console.log('  · ' + f));
process.exit(fail ? 1 : 0);
