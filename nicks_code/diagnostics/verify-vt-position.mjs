#!/usr/bin/env node
/* verify-vt-position.mjs — spec 080: where a VT agent stands, like VAS.
 *
 *   E  the engine (VTEngine.digest) publishes position {team, floor} by fitments done, SELLERS only, competition ties,
 *      positionWhy 'scheduling' for the Scheduling sub-campaign and 'empty' on an empty month; sheetAvg per commission
 *      sheet (spec 080 Q1, Q2, Q7, Q8; rule book `position`)
 *   C  the Projected Commission maths is the workbook's chain — SPD × fitment % × DD — through the real commCalc (US3)
 *   P  the VT agent pages paint it: two VAS boxes in the head on Today AND on Projected Commission, a "not ranked" line
 *      for a scheduler, and the VAS "Where you stand" card on Today (US2) comparing with the agent's own sheet
 *
 * Run: node nicks_code/diagnostics/verify-vt-position.mjs [--only E|P]
 * Needs: node_modules here (Playwright) and a built site (node tools/prepare-site.js) for section P. */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7) || (process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '');
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? ' — ' + String(detail).slice(0, 300) : '')); } };
const head = (t) => console.log('\n== ' + t + ' ==');
const want = (s) => !ONLY || ONLY.split(',').includes(s);

const E = createRequire(import.meta.url)(path.join(ROOT, 'nicks_code', 'vt-engine.js'));

/* a fictional floor (CB91xx, invented names): two teams, three sheets, one tie, a seller at 0, two schedulers */
const PERIOD = { key: 'cycle-2026-12', from: '2026-11-26', to: '2026-12-25', asOf: '2026-12-07', hrsAsAt: '2026-12-08', stale: false, newestOn: '2026-12-07' };
const wk = (a, b) => [{ k: 'w1', from: '2026-11-26', to: '2026-11-30', fitDone: a }, { k: 'w2', from: '2026-12-01', to: '2026-12-07', fitDone: b }];
const ag = (code, name, sub, tenure, tlCode, fitDone, current, weeks) => ({
  code, name, sub, tenure, tl: 'Team ' + tlCode, tlCode, role: 'agent', target: 5, workingDays: 8, trackedDays: 8,
  mtd: { sales: current + 3, current, fitted: fitDone, fitDone, scheduled: 2, missed: 1, cancelled: 0, workingDays: 8, spd: current / 8, value: fitDone * 200 },
  weeks: weeks || wk(Math.floor(fitDone / 2), Math.ceil(fitDone / 2)), days: [], rating: { rated: true, parts: [] } });
const AGENTS = [
  ag('CB9101', 'Ava Test', 'digital', 'Exp', 'T1', 40, 60),
  ag('CB9102', 'Ben Test', 'digital', 'Exp', 'T1', 30, 50),
  ag('CB9103', 'Cal Test', 'digital', 'Exp', 'T1', 30, 45),       // ties CB9102 on the floor and in the team
  ag('CB9104', 'Dee Test', 'digital', 'Exp', 'T1', 0, 4),         // a seller at 0 is ranked
  ag('CB9105', 'Eve Test', 'referral', 'Exp', 'T2', 25, 30),
  ag('CB9106', 'Fay Test', 'predictive', 'M1', 'T2', 12, 14),     // alone on her sheet
  ag('CB9107', 'Gus Test', 'scheduling', 'Exp', 'T2', 0, 0),
  ag('CB9108', 'Hal Test', 'scheduling', 'Exp', 'T2', 0, 0),
  ag('CB9109', 'Ivy Test', '', 'Exp', 'T2', 5, 6)                 // no sub-campaign on the Agent List: no sheet, so not ranked
];
AGENTS.forEach((a) => { a.today = E.todayFor(a, { daysTotal: 20 }); });   // as the model attaches it (vt-engine.js todayFor)
const MODEL = { period: PERIOD, workingDays: 20, workingDaysElapsed: 8, weeks: [], dates: [], agents: AGENTS, notRated: [], tlAgg: [], subAgg: {}, leadAgg: {},
  floor: { mtd: { sales: 200 } }, budgets: null, gaps: null };
const DG = E.digest(MODEL, { updatedAt: '2026-12-08T06:30:00Z' });
const row = (c) => (DG.agents || []).find((a) => a.code === c) || {};
const NOPOS = { team: {}, floor: {} };   // a missing position fails the checks instead of throwing
const pos = (c) => row(c).position || NOPOS;

if (want('E')) {
  head('E · the engine publishes the position (spec 080 US1, rule book `position`)');
  ok('the rule book carries position {basis fitDone, sellersOnly, competition ties}', E.VT_RULES.position && E.VT_RULES.position.basis === 'fitDone'
    && E.VT_RULES.position.sellersOnly === true && E.VT_RULES.position.ties === 'competition', JSON.stringify(E.VT_RULES.position));
  ok('every seller row carries position {team, floor, basis}', ['CB9101', 'CB9102', 'CB9103', 'CB9104', 'CB9105', 'CB9106'].every((c) => {
    const p = pos(c); return p && p.team && p.floor && p.basis === 'fitDone'; }), JSON.stringify(pos('CB9101')));
  ok('floor: 40 → #1, the two 30s share #2, 25 → #4 (competition ties)', pos('CB9101').floor.pos === 1 && pos('CB9102').floor.pos === 2
    && pos('CB9103').floor.pos === 2 && pos('CB9105').floor.pos === 4, ['CB9101', 'CB9102', 'CB9103', 'CB9105'].map((c) => pos(c) && pos(c).floor.pos).join(','));
  ok('a seller with 0 fitments is ranked, last', pos('CB9104') && pos('CB9104').floor.pos === 6, JSON.stringify(pos('CB9104')));
  ok('floor n = 6 sellers (schedulers never counted)', ['CB9101', 'CB9104', 'CB9106'].every((c) => pos(c).floor.n === 6), pos('CB9101') && pos('CB9101').floor.n);
  ok('team T1: 4 sellers, the tie shares #2 and the 0 is #4', pos('CB9101').team.n === 4 && pos('CB9103').team.pos === 2 && pos('CB9104').team.pos === 4,
    JSON.stringify(['CB9101', 'CB9103', 'CB9104'].map((c) => pos(c).team)));
  ok('team T2 counts its 2 sellers only, not its 2 schedulers', pos('CB9105').team.n === 2 && pos('CB9105').team.pos === 1 && pos('CB9106').team.pos === 2,
    JSON.stringify([pos('CB9105').team, pos('CB9106').team]));
  ok('a scheduler has no position and the reason "scheduling"', row('CB9107').position === null && row('CB9107').positionWhy === 'scheduling',
    JSON.stringify([row('CB9107').position, row('CB9107').positionWhy]));
  ok('trend: this week vs last (15 vs 15 → flat; 20 vs 20 → flat)', pos('CB9102').trend && pos('CB9102').trend.dir === 'flat', JSON.stringify(pos('CB9102').trend));
  { const t = E.digest(Object.assign({}, MODEL, { agents: [Object.assign({}, AGENTS[0], { weeks: [{ k: 'w1', fitDone: 10, wd: 5 }, { k: 'w2', fitDone: 12, wd: 5 }, { k: 'w3', fitDone: 0, wd: 0 }] })] }), {});
    const tr = ((t.agents || [])[0] || {}).position; ok('trend is per working day and skips a week still ahead (10/5 → 12/5 = +20% → up)', tr && tr.trend && tr.trend.dir === 'up' && tr.trend.pct === 0.2, JSON.stringify(tr && tr.trend)); }
  ok('an agent with NO sub-campaign is not ranked, with the reason "nosheet" — never the scheduler\'s reason (spec 080 U1)',
    row('CB9109').position === null && row('CB9109').positionWhy === 'nosheet', JSON.stringify([row('CB9109').position, row('CB9109').positionWhy]));
  { const one = E.digest(Object.assign({}, MODEL, { agents: [Object.assign({}, AGENTS[0], { weeks: [{ k: 'w1', fitDone: 10, wd: 5 }, { k: 'w2', fitDone: 0, wd: 0 }] })] }), {});
    const p1 = ((one.agents || [])[0] || {}).position;
    ok('one week so far: no trend at all (null), never a made-up "Steady" (spec 080 I3, research R5)', p1 && p1.trend === null, JSON.stringify(p1 && p1.trend));
    const z = E.digest(Object.assign({}, MODEL, { agents: [Object.assign({}, AGENTS[0], { weeks: [{ k: 'w1', fitDone: 0, wd: 5 }, { k: 'w2', fitDone: 3, wd: 5 }] })] }), {});
    const pz = ((z.agents || [])[0] || {}).position;
    ok('from nothing last week to 3 this week: climbing', pz && pz.trend && pz.trend.dir === 'up', JSON.stringify(pz && pz.trend)); }
  ok('a seller carries no positionWhy', row('CB9101').positionWhy == null);
  { const em = E.digest(Object.assign({}, MODEL, { floor: { mtd: { sales: 0 } }, agents: AGENTS.map((a) => Object.assign({}, a, { mtd: Object.assign({}, a.mtd, { sales: 0, current: 0, fitDone: 0 }) })) }), {});
    const r = (em.agents || [])[0] || {};
    ok('an EMPTY month publishes no position, with the reason "empty"', em.empty === true && r.position === null && r.positionWhy === 'empty', JSON.stringify([em.empty, r.position, r.positionWhy])); }
}

if (want('E')) {
  head('E · the commission\'s sales a day is over days WORKED (spec 080 I1, rule commission.spdDays)');
  const fx = await import('./vt-digest-fixture.mjs');
  const base = (fx.VAS_FX.days.CB9101 || []).map((r) => Object.assign({}, r));
  const a0 = fx.vtDigest('cycle-2026-11', { vas: fx.VAS_FX }).agents.find((x) => x.code === 'CB9101').mtd;
  const leave = base.map((r) => r.d === '2026-11-03' ? Object.assign({}, r, { act: 0, talk: 0 }) : r)
    .concat([{ d: '2026-11-07', emp: 0, act: 0 }, { d: '2026-10-20', emp: 1, act: 0 }]);   // a Saturday and a day before the month: neither counts
  const a1 = fx.vtDigest('cycle-2026-11', { vas: Object.assign({}, fx.VAS_FX, { days: Object.assign({}, fx.VAS_FX.days, { CB9101: leave }) }) }).agents.find((x) => x.code === 'CB9101').mtd;
  ok('the rule book says so: commission.spdDays = worked', E.VT_RULES.commission.spdDays === 'worked');
  ok('a register with every day worked: workedDays = workingDays, commSpd = the scoring SPD', a0.daysOff === 0 && a0.workedDays === a0.workingDays && Math.abs(a0.commSpd - a0.spd) < 1e-6, JSON.stringify([a0.daysOff, a0.workedDays, a0.workingDays, a0.commSpd, a0.spd]));
  ok('one working day with no activity leaves the denominator: workedDays one less, commSpd = new sales ÷ that',
    a1.daysOff === 1 && a1.workedDays === a0.workingDays - 1 && Math.abs(a1.commSpd - a1.current / a1.workedDays) < 1e-6, JSON.stringify([a1.daysOff, a1.workedDays, a1.commSpd, a1.current]));
  ok('…a weekend day and a day before the business month never count', a1.daysOff === 1);
  ok('…and the SCORING sales a day is untouched (rule spd: current ÷ working days)', Math.abs(a1.spd - a0.spd) < 1e-9 && a1.workingDays === a0.workingDays, JSON.stringify([a1.spd, a0.spd]));
}

if (want('E')) {
  head('E · sheet averages for "Where you stand" (spec 080 US2, Q8)');
  const SA = DG.sheetAvg || {};
  ok('sheetAvg is published per commission sheet', !!SA.VT_DIGITAL_EXP && !!SA.VT_REF_EXP && !!SA.VT_PRED_M1, JSON.stringify(SA));
  ok('Digital: 4 sellers averaging 25 fitments ((40+30+30+0)/4)', SA.VT_DIGITAL_EXP && SA.VT_DIGITAL_EXP.n === 4 && SA.VT_DIGITAL_EXP.fitDone === 25, JSON.stringify(SA.VT_DIGITAL_EXP));
  ok('no sheet entry for the schedulers (no commission sheet)', !Object.keys(SA).some((k) => /sched/i.test(k)) && Object.keys(SA).length === 3, Object.keys(SA).join(','));
}

/* ---------------------------------------------------------------- C · the calculator maths ---- */
if (want('C')) {
  head('C · the VT calculator works the workbook chain, through the real commCalc (spec 080 US3, FR-010)');
  const vm = await import('node:vm');
  const AGENT = fs.readFileSync(path.join(ROOT, 'agent', 'index.html'), 'utf8');
  const grab = (name) => (AGENT.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}')) || [])[0];
  const ctx = { num: (v, dp) => (v == null || isNaN(v) ? '—' : Number(v).toFixed(dp || 0)), R: String, esc: (x) => String(x), ICON: {}, TL_VIEWS: [], LIVE_SAFE_VIEWS: [], CM_VIEWS: [], MONTHS: ['Jan'], console, Math, isNaN, Number, String, JSON };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(grab('commissionFor') + '\n' + grab('commCalc'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'agent', 'vt-view.js'), 'utf8'), ctx);
  const V = ctx.VTView, C = E.VT_COMM_RULES, near = (a, b, e) => a != null && Math.abs(a - b) < (e || 0.005);
  ok('the commission model says how it projects: workbook-spd, and VT_RULES agrees', C.projection === 'workbook-spd' && E.VT_RULES.commission && E.VT_RULES.commission.projection === 'workbook-spd');
  ok('every bracket row carries its SPD, and fitments = SPD × fitment % × DD on every row',
    Object.keys(C.brackets).every((p) => C.brackets[p].every((b) => typeof b.spd === 'number' && near(b.spd * C.fitRate[p] * C.dd, b.fitments, 1e-6))));
  /* the acceptance example (spec 080 US3): a Digital agent selling 38 new sales in 8 days */
  const inp = { spd: 38 / 8, fitments: 20, completedDays: 8, totalDays: 22, referralPct: null, avgPremium: null };
  const r = V._vtComm('VT_DIGITAL_EXP', C, inp, 1, null);
  ok('4.75 a day × 85 % × 20 days projects 80.75 fitments, under the 85 of bracket 1: R0, honestly', r && near(r.metrics.premiumProjected, 80.75) && r.projection === 0, r && r.metrics.premiumProjected + ' / ' + r.projection);
  ok('…it is NOT paced on fitments done (20 done would have projected 50)', r && !near(r.metrics.premiumProjected, 50));
  ok('…the days are the sheet\'s 20, not the business month\'s 22: 12 remain', r && r.dd === 20 && r.metrics.remainingDays === 12, r && [r.dd, r.metrics.remainingDays].join('/'));
  ok('…the gap counts from the fitments the sales so far make (8 × 4.0375 = 32.3): 52.7 to bracket 1', r && r.nextMove && near(r.nextMove.gap, 52.7), r && r.nextMove && r.nextMove.gap);
  ok('…and asks 5.17 sales a day for the remaining 12 days (0.42 more than now)', r && r.nextMove && near(r.nextMove.neededSalesPerDay, 5.1667, 0.001) && near(r.nextMove.neededSalesPerDay - r.spd, 0.4167, 0.001),
    r && r.nextMove && r.nextMove.neededSalesPerDay);
  ok('…the ladder rows carry SPD, FPD and the gap in sales a day', r && r.table[0].spd === 5 && near(r.table[0].fpd, 4.25) && near(r.table[0].gapSalesPerDay, 5.1667, 0.001), r && JSON.stringify(r.table[0]));
  ok('+1 sale a day adds 85 % of a fitment a day for 12 days (10.2 fitments): 90.95, bracket 1 (R2 500)', r && near(r.whatIf.newPremium, 90.95) && r.whatIf.newComm > 0, r && r.whatIf.newPremium);
  /* standing exactly on each rung's SPD over the whole sheet pays that rung, to the cent — the workbook's own rows */
  const off = [];
  for (const p of Object.keys(C.brackets)) C.brackets[p].forEach((b, i) => { const x = V._vtComm(p, C, { spd: b.spd, completedDays: C.dd, totalDays: C.dd, referralPct: null, avgPremium: null }, 0, null);
    if (!x || !near(x.gross, b.comm)) off.push(p + ' row ' + (i + 1) + ' → ' + (x && x.gross) + ' want ' + b.comm); });
  ok('selling each rung\'s SPD for the sheet\'s 20 days pays that rung, to the cent (every row of every sheet)', !off.length, off.slice(0, 3).join('; '));
  ok('more days counted than the sheet has: capped at the sheet\'s DD (no remaining days, no negative gap per day)',
    (() => { const x = V._vtComm('VT_DIGITAL_EXP', C, { spd: 5, completedDays: 22, totalDays: 22 }, 0, null); return x && x.daysCounted === 20 && x.metrics.remainingDays === 0 && near(x.gross, 2500); })());
  ok('the page reads the worked-day figures when the engine sent them (commSpd over workedDays), else the old pair',
    (() => { const i = V._commInputs({ workingDays: 22 }, { mtd: { spd: 4, commSpd: 5, workingDays: 10, workedDays: 8, daysOff: 2, fitDone: 3 } }), o = V._commInputs({ workingDays: 22 }, { mtd: { spd: 4, workingDays: 10, fitDone: 3 } });
      return i.spd === 5 && i.completedDays === 8 && i.daysOff === 2 && o.spd === 4 && o.completedDays === 10; })());
  ok('with days worked and no sales a day, the page says WHY — not "no working days" (spec 080 C1)',
    (() => { const h = V._calcHTML({ vtComm: C, workingDays: 22, period: { key: 'cycle-2026-12' } }, { code: 'CB9101', name: 'A', commPlan: 'VT_DIGITAL_EXP', mtd: { workingDays: 5, workedDays: 5, commSpd: null, fitDone: 2 } });
      return /sales a day is not in the/.test(h) && !/no working days to project over/.test(h); })());
  ok('days worked but no sales-a-day figure → null (never a guessed zero)', V._vtComm('VT_DIGITAL_EXP', C, { spd: null, completedDays: 5, totalDays: 22 }, 0, null) === null);
  { const f = V._vtComm('VT_DIGITAL_EXP', C, { spd: null, completedDays: 0, totalDays: 22 }, 0, null);
    ok('no worked day still answers with the first payout over the sheet\'s 20 days', f && f.newMonth && f.nextMove && f.nextMove.nextComm === 2500 && f.metrics.remainingDays === 20, f && JSON.stringify([f.nextMove, f.metrics.remainingDays])); }
}

/* ---------------------------------------------------------------- P · the pages ---- */
if (want('P')) {
  const SITE = path.join(ROOT, 'site', 'agent', 'index.html');
  if (!fs.existsSync(SITE)) { ok('a built site exists (run node tools/prepare-site.js)', false, SITE); }
  else {
    const req = createRequire(path.join(HERE, 'package.json'));
    const { chromium } = req('playwright');
    const server = http.createServer((q, s) => { if (!q.url.startsWith('/agent')) { s.writeHead(404); s.end(); return; }
      s.writeHead(200, { 'Content-Type': 'text/html' }); fs.createReadStream(SITE).pipe(s); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const PORT = server.address().port;
    const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(() => chromium.launch());
    const frame = (k) => { const x = {}; for (const f of Object.keys(DG)) if (f !== 'agents') x[f] = DG[f]; return x; };
    async function pageFor(code) {
      const me = row(code);
      const body = JSON.stringify(Object.assign(frame(), { role: 'agent', scope: 'agent', name: me.name, me, team: me.tl, links: [], coaching: { sessions: [] } }));
      const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
      const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
      await page.route('**/api/**', (route) => { const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        if (u.pathname === '/api/portal/overview') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body });
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{}' }); });
      await page.addInitScript(() => { sessionStorage.setItem('cbx_agent_token', 'tok'); });
      await page.goto('http://127.0.0.1:' + PORT + '/agent/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelectorAll('.nav-item').length > 0, null, { timeout: 30000 }).catch(() => {});
      return { page, errs };
    }
    const tab = async (page, re) => { await page.evaluate((s) => { const n = [...document.querySelectorAll('.nav-item')].find((x) => new RegExp(s).test(x.textContent)); if (n) n.click(); }, re);
      await page.waitForTimeout(400); };
    const boxes = (page) => page.evaluate(() => [...document.querySelectorAll('#root .ac-head .ac-box')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
    const text = (page) => page.evaluate(() => document.getElementById('root').innerText.replace(/\s+/g, ' '));

    head('P · the VT head shows both positions, on Today and on Projected Commission (US1)');
    { const { page, errs } = await pageFor('CB9103');
      await tab(page, 'Today$');
      let b = await boxes(page);
      ok('Today: "#2 OF 4 IN TEAM · BY FITMENTS"', b.some((x) => /#2\s*OF 4 IN TEAM · BY FITMENTS/i.test(x)), JSON.stringify(b));
      ok('Today: "#2 OF 6 ON FLOOR · BY FITMENTS"', b.some((x) => /#2\s*OF 6 ON FLOOR · BY FITMENTS/i.test(x)), JSON.stringify(b));
      await tab(page, 'Projected Commission');
      b = await boxes(page);
      ok('Projected Commission: the same two boxes (the VAS agentHead sits above the calculator)', b.some((x) => /OF 4 IN TEAM/i.test(x)) && b.some((x) => /OF 6 ON FLOOR/i.test(x)), JSON.stringify(b));
      ok('no page error', !errs.length, errs.join(' | '));
      await page.close(); }
    { const { page, errs } = await pageFor('CB9107');
      await tab(page, 'Today$');
      const b = await boxes(page), t = await text(page);
      ok('a scheduler: no position box', !b.some((x) => /IN TEAM|ON FLOOR/i.test(x)), JSON.stringify(b));
      ok('…and one line saying schedulers are not ranked on fitments', /not ranked on fitments/i.test(t), t.slice(0, 300));
      ok('no page error (scheduler)', !errs.length, errs.join(' | '));
      await page.close(); }

    { const { page, errs } = await pageFor('CB9109');
      await tab(page, 'Today$');
      const b = await boxes(page), t = await text(page);
      ok('no sub-campaign: no position box and the "no commission sheet" reason, not the scheduler\'s (U1)',
        !b.some((x) => /IN TEAM|ON FLOOR/i.test(x)) && /no commission sheet, so you are not ranked/i.test(t) && !/Schedulers book installs/.test(t), t.slice(0, 300));
      ok('no page error (no sheet)', !errs.length, errs.join(' | '));
      await page.close(); }

    head('P · "Where you stand" on Today (US2)');
    { const { page } = await pageFor('CB9102');
      await tab(page, 'Today$');
      const card = await page.evaluate(() => { const h = [...document.querySelectorAll('#root h2')].find((x) => /^Where you stand$/.test(x.textContent.trim()));
        const c = h && h.closest('.card'); return c ? { t: c.innerText.replace(/\s+/g, ' '), ranks: c.querySelectorAll('.rankrow .rank').length } : null; });
      ok('the card is on Today with the two VAS .rank boxes', !!card && card.ranks === 2, JSON.stringify(card));
      ok('it says "by fitments done"', card && /by fitments done/i.test(card.t), card && card.t.slice(0, 200));
      ok('it compares with the agent\'s own sheet: Digital averages 25 and 30 is 5 ahead', card && /Digital/.test(card.t) && /25(\.0)? fitments/.test(card.t) && /5(\.0)? ahead/.test(card.t), card && card.t);
      ok('no colleague is named on it', card && !/Ava|Cal Test|Dee/.test(card.t), card && card.t);
      ok('the trend reads from this week against last (15 vs 15 → steady)', card && /Steady/i.test(card.t), card && card.t);
      /* FR-007: the rating card's promise stays true of the SCORE; the position is a separate, labelled measure */
      ok('FR-007: the position card labels itself as a position by fitments done, not the score', card && /Your position by fitments done/.test(card.t) && !/out of 100/i.test(card.t), card && card.t);
      await tab(page, 'My Progress');
      const prog = await text(page);
      ok('FR-007: My Progress still says the SCORE "is never a ranking against your colleagues"', /never a ranking against your colleagues/i.test(prog), prog.slice(0, 300));
      await page.close(); }
    { const { page } = await pageFor('CB9106');
      await tab(page, 'Today$');
      const t = await page.evaluate(() => { const h = [...document.querySelectorAll('#root h2')].find((x) => /^Where you stand$/.test(x.textContent.trim())); return h ? h.closest('.card').innerText.replace(/\s+/g, ' ') : ''; });
      ok('alone on her sheet: the card has no average line', !!t && !/averaging/i.test(t), t);
      await page.close(); }
    { const { page } = await pageFor('CB9107');
      await tab(page, 'Today$');
      const has = await page.evaluate(() => [...document.querySelectorAll('#root h2')].some((x) => /^Where you stand$/.test(x.textContent.trim())));
      ok('a scheduler gets no "Where you stand" card', !has);
      await page.close(); }
    await browser.close(); server.close();
  }
}

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
