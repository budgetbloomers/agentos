#!/usr/bin/env node
/**
 * verify-cm-vt.mjs — Vehicle Tracking on the campaign manager's view (spec 083 M1). No network: a fictional VT floor
 * (vt-digest-fixture.mjs, through the real engine) and a small VAS digest, through the real Worker functions, then the real
 * page in a stubbed DOM.
 *   W  the Worker: which VT business month a period reads; the VT entry (teams from the engine's tlAgg, the engine's own
 *      % to target, GWP null — never 0); "All campaigns" gains the VT team rows while its headline totals stay VAS-only and
 *      byte-identical; a VAS entry never moves; notices for a period VT cannot follow; the EOD pack
 *   P  the page: the picker offers Vehicle Tracking; the VT campaign page and the team table paint without a placeholder;
 *      VT rows open the VT card; a VAS-only report tab says where VT's reports are
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { vtDigest } from './vt-digest-fixture.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const W = (f) => pathToFileURL(path.join(ROOT, 'worker', 'src', f)).href;
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); } };
const tryOk = (name, fn) => { try { const r = fn(); ok(name, r !== false); } catch (e) { ok(name, false, e.message); } };

const C = await import(W('campaign.mjs'));
const { cmOverviewBody, eodMarkdown } = C;

/* ---- a small VAS floor (the shape verify-campaign-manager uses) ---- */
const vas = {
  updatedAt: new Date().toISOString(), period: { from: '2026-11-01', to: '2026-11-30' }, diallingDays: 8, workingDays: 21, dates: [], weeks: [],
  agents: [
    { code: 'CB1', name: 'A One', campaign: 'Cuddle', tl: 'Leader Cud', sales: 100, target: 200, gwpEx: 9900, gwpT: 19800, qa: 0.92, att: 1, act: 20, emp: 20, canc: 2, talk: 240000, ref: 0, tenure: 'Exp', composite: { r2a: { fails: 1 } } },
    { code: 'CB2', name: 'A Two', campaign: 'Cuddle', tl: 'Leader Cud', sales: 80, target: 160, gwpEx: 8000, gwpT: 15840, qa: 0.88, att: 0.9, act: 18, emp: 20, canc: 1, talk: 200000, ref: 0, tenure: 'Exp', composite: { r2a: { fails: 0 } } },
    { code: 'CB4', name: 'C One', campaign: 'Courtesy', tl: 'Leader Cour', sales: 60, target: 100, gwpEx: 5900, gwpT: 9900, qa: 0.85, att: 0.95, act: 19, emp: 20, canc: 3, talk: 190000, ref: 0, tenure: 'M1', composite: { r2a: { fails: 2 } } },
  ],
  notCovered: [],
};
const ctx = { t: Date.now(), sla: null, blockages: null, assign: { ryan: { campaigns: ['courtesy', 'cuddle'] } }, leaders: {}, targets: {}, campaigns: [] };
const auth = { scope: 'campaign', campaigns: ['courtesy', 'cuddle'], rows: vas.agents };
const VD = vtDigest();                                   // cycle-2026-11: Leader One (4 agents), Leader Two (2), Leader Three (1)
const assist = { requests: [] };

console.log('W · which business month a period reads');
tryOk('vtCycleFor exists', () => typeof C.vtCycleFor === 'function');
if (typeof C.vtCycleFor === 'function') {
  const f = C.vtCycleFor;
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok('the live month → the live VT digest (the business month in progress), not exact', eq(f({ kind: 'current', key: 'current' }), { cycleKey: null, exact: false }), JSON.stringify(f({ kind: 'current', key: 'current' })));
  ok('a billing month → the SAME VT business month, exact', eq(f({ kind: 'cycle', key: 'cycle-2026-11' }), { cycleKey: 'cycle-2026-11', exact: true }));
  ok('a closed calendar month → the business month ending in it, not exact', eq(f({ kind: 'month', key: '2026-11' }), { cycleKey: 'cycle-2026-11', exact: false }));
  ok('a custom range → the business month its last day falls in, not exact', eq(f({ kind: 'range', key: 'range-x', from: '2026-11-20', to: '2026-11-27' }), { cycleKey: 'cycle-2026-12', exact: false }));
}

console.log('W · the overview');
const before = cmOverviewBody(vas, auth, assist, ctx, { tenure: 'all' });
const body = cmOverviewBody(vas, auth, assist, ctx, { tenure: 'all', vt: { digest: VD, exact: true } });
const vt = body.campaigns.find((c) => c.key === 'vt');
ok('no VT digest given → no VT entry (unchanged for a manager without VT)', !before.campaigns.some((c) => c.key === 'vt'));
ok('a VT digest given → a "Vehicle Tracking" campaign entry', !!vt && vt.label === 'Vehicle Tracking' && vt.vt === true, JSON.stringify(vt && { key: vt.key, label: vt.label }));
if (vt) {
  ok('one team row per VT team leader, from the engine\'s tlAgg', vt.teams.map((t) => t.tl).join('|') === VD.tlAgg.map((t) => t.tl).join('|'), vt.teams.map((t) => t.tl).join('|'));
  const t1 = vt.teams.find((t) => t.tl === 'Leader One'), a1 = VD.tlAgg.find((t) => t.tl === 'Leader One');
  const den = VD.agents.filter((a) => a.tlCode === a1.tlCode && a.target > 0).reduce((s, a) => s + a.target * a.workingDays, 0);
  ok('a VT row: agents, sales this business month, target = Σ target × working days', t1.agents === a1.agents.length && t1.sales === a1.mtd.current && t1.target === Math.round(den), JSON.stringify([t1.agents, t1.sales, t1.target, den]));
  ok('…its % to target is the ENGINE\'s toTarget, carried, never recomputed', t1.pct === a1.mtd.toTarget, t1.pct + ' vs ' + a1.mtd.toTarget);
  ok('…its fitment rate is the engine\'s, beside the budget floor', t1.fitRate === a1.mtd.fitRate && t1.fitBudget === VD.budgets.fitment.floor, JSON.stringify([t1.fitRate, t1.fitBudget]));
  ok('…GWP and GWP per sale are null (not measured for VT), never 0', t1.gwp === null && t1.aveG === null);
  ok('…labelled "Vehicle Tracking · <leader>", flagged vt, with the agents\' codes', t1.team === 'Vehicle Tracking · Leader' && t1.vt === true && t1.codes.length === a1.agents.length, t1.team);
  const qas = VD.agents.filter((a) => a.tlCode === a1.tlCode).map((a) => ((a.rating && a.rating.parts) || []).find((p) => p.k === 'qa')).filter((p) => p && p.value != null).map((p) => p.value / 100);
  ok('…QA = the mean of its agents\' card QA (the VAS "mean of agent means" rule)', qas.length > 0 && Math.abs(t1.qa - qas.reduce((s, v) => s + v, 0) / qas.length) < 1e-9, JSON.stringify([t1.qa, qas]));
  ok('…a status and a next action from the same ladder as every team', !!t1.rag && !!t1.state);
  ok('the VT campaign\'s sales = Σ its team rows (reconciled)', vt.kpis.sales.v === vt.teams.reduce((s, t) => s + t.sales, 0) && vt.reconciled === true);
  /* the floor block also counts sellers NOT on the Agent List (unmatched cases), so the campaign is the engine's TEAM rule over
     the teams' agents — and the unmatched cases are named, never folded in */
  const tg = VD.agents.filter((a) => a.target > 0), den2 = tg.reduce((s, a) => s + a.target * a.workingDays, 0);
  ok('…its % to target is the engine\'s team rule over every VT agent (Σ current of targeted ÷ Σ target × days)', Math.abs(vt.kpis.sales.pct - tg.reduce((s, a) => s + a.mtd.current, 0) / den2) < 1e-12, vt.kpis.sales.pct);
  ok('…sellers not on the Agent List are named apart, not folded in', vt.unattributed.vtUnmatched && vt.unattributed.vtUnmatched.cases === VD.floor.unmatched.cases);
  const sF = VD.tlAgg.reduce((s, g) => s + g.mtd.fitted, 0), sS = VD.tlAgg.reduce((s, g) => s + g.mtd.sales, 0);
  ok('the VT campaign carries a fitment KPI (Σ fitted ÷ Σ sales of its teams) and GWP null', vt.kpis.fitRate && Math.abs(vt.kpis.fitRate.v - sF / sS) < 1e-12 && vt.kpis.gwp === null && vt.kpis.aveG === null);
  ok('the VT campaign names its business month', vt.cycle && vt.cycle.key === 'cycle-2026-11' && /Oct/.test(vt.cycle.label) && /Nov/.test(vt.cycle.label), JSON.stringify(vt.cycle));
  ok('exact period, every tenure → no notice', !vt.notice, vt.notice);
  ok('the agent index names every VT agent (the expanded row prints names)', vt.agentIndex.length === VD.agents.length && vt.agentIndex.every((x) => x.name));
}
const vasOnly = (b) => JSON.stringify(b.campaigns.filter((c) => c.key !== 'vt' && c.key !== 'all'));
ok('every VAS campaign entry is byte-identical with and without VT', vasOnly(before) === vasOnly(body));
const allB = before.campaigns.find((c) => c.key === 'all'), allV = body.campaigns.find((c) => c.key === 'all');
ok('"All campaigns" exists with VT', !!allV);
if (allB && allV && vt) {
  const head = (k) => { const o = { ...k }; delete o.vt; return JSON.stringify(o); };
  ok('"All campaigns" headline totals stay VAS-only, byte-identical (D3)', head(allB.kpis) === head(allV.kpis));
  ok('…the VT total is its own figure on the entry (kpis.vt)', allV.kpis.vt && allV.kpis.vt.sales === vt.kpis.sales.v && allV.kpis.vt.label === vt.cycle.label, JSON.stringify(allV.kpis.vt));
  ok('"All campaigns" team rows = the VAS rows + the VT rows (Fabian\'s case)', allV.teams.length === allB.teams.length + vt.teams.length && allV.teams.some((t) => t.tl === 'Leader One' && t.vt));
  ok('…the team-leader count includes them', allV.teamLeaders === allB.teamLeaders + vt.teams.length);
  ok('…the people count says it includes VT', allV.agents === allB.agents + vt.agents && allV.vtIncluded && allV.vtIncluded.agents === vt.agents);
  ok('…still reconciled (the VAS total against the VAS rows only)', allV.reconciled === allB.reconciled);
  ok('…its brief is unchanged (VAS figures)', JSON.stringify(allV.brief) === JSON.stringify(allB.brief));
}
{ const b2 = cmOverviewBody(vas, auth, assist, ctx, { tenure: 'all', vt: { digest: VD, exact: false } });
  const v2 = b2.campaigns.find((c) => c.key === 'vt');
  ok('a calendar month / range / live month → the notice names the business month shown', v2 && /business month/.test(v2.notice || '') && v2.notice.includes(v2.cycle.label), v2 && v2.notice); }
{ const b3 = cmOverviewBody(vas, auth, assist, ctx, { tenure: 'Exp', vt: { digest: VD, exact: true } });
  const v3 = b3.campaigns.find((c) => c.key === 'vt');
  ok('a tenure slice → VT says it is not cut by tenure (every tenure shown)', v3 && /tenure/.test(v3.notice || ''), v3 && v3.notice); }
{ const solo = cmOverviewBody(vas, { ...auth, campaigns: ['cuddle'] }, assist, ctx, { tenure: 'all', vt: { digest: VD, exact: true } });
  ok('one VAS campaign + VT → "All campaigns" appears (two campaigns to choose between)', solo.campaigns[0].key === 'all' && solo.campaigns.some((c) => c.key === 'vt')); }
{ const onlyVt = cmOverviewBody(vas, { ...auth, campaigns: [] }, assist, ctx, { tenure: 'all', vt: { digest: VD, exact: true } });
  ok('a manager with VT only → just the VT entry, no "All campaigns"', onlyVt.campaigns.length === 1 && onlyVt.campaigns[0].key === 'vt'); }
{ const emptyVt = cmOverviewBody(vas, auth, assist, ctx, { tenure: 'all', vt: { digest: null, exact: false } });
  ok('VT in scope but nothing published → no VT entry, VAS untouched', !emptyVt.campaigns.some((c) => c.key === 'vt') && vasOnly(emptyVt) === vasOnly(before)); }
tryOk('the EOD pack writes VT under its own heading, without GWP', () => { const md = eodMarkdown(body, assist, 'Ryan'); return /## Vehicle Tracking/.test(md) && /[Ff]itment/.test(md) && !/undefined|NaN|R0\b/.test(md.split('## Vehicle Tracking')[1].split('\n## ')[0]); });
{ const p = fs.readFileSync(path.join(ROOT, 'worker', 'src', 'portal.mjs'), 'utf8');
  ok('the overview route asks vtInScope before reading the VT digest, and passes it on', /vtInScope\(/.test(p) && /vtCycleFor\(/.test(p) && /loadVtDigest\(/.test(p) && /vt:\s*vtOpt/.test(p)); }

/* ------------------------------------------------------------------ the page */
console.log('P · the page');
const PAGE = fs.readFileSync(path.join(ROOT, 'agent', 'index.html'), 'utf8');
const text = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
function loadPage() {
  const m = PAGE.match(/<script>\r?\n"use strict";([\s\S]*?)<\/script>/);
  const src = m[1].replace(/\nboot\(\);\s*$/, '\n');
  const nodes = {};
  const mkEl = () => ({ innerHTML: '', value: '', style: {}, classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, setAttribute() {},
    getAttribute: () => null, querySelectorAll: () => [], querySelector: () => null, focus() {}, remove() {}, appendChild() {}, getBoundingClientRect: () => ({ top: 0, left: 0, width: 900, height: 600 }) });
  const body = Object.assign(mkEl(), { children: [], appendChild(el) { body.children.push(el); } });
  const doc = { getElementById: (id) => (nodes[id] = nodes[id] || mkEl()), querySelectorAll: () => [], createElement: () => mkEl(), body };
  const store = {};
  const win = { location: { search: '' }, localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: () => {} }, scrollTo() {}, addEventListener() {}, confirm: () => true };
  const sess = { getItem: () => null, setItem() {}, removeItem() {} };
  const fn = new Function('document', 'window', 'localStorage', 'sessionStorage', 'location', 'fetch', 'URLSearchParams', 'setTimeout', 'setInterval', 'clearInterval', 'Intl', 'console', 'clearTimeout',
    src + '\nreturn { render: render, cmCmdPage: cmCmdPage, cmTeamsPage: cmTeamsPage, setD: function(d){D=d}, getD: function(){return D}, setView: function(v){VIEW=v}, getView: function(){return VIEW}, setSel: function(s){CMSEL=s}, setU: function(u){U=u}, expand: function(k){CMEXP[k]=true} };');
  const P = fn(doc, win, win.localStorage, sess, win.location, () => Promise.reject(new Error('offline')), URLSearchParams, () => 0, () => 0, () => {}, Intl, { log() {}, error() {} }, () => {});
  return { P, nodes };
}
const payload = () => ({ scope: 'campaign', role: 'campaign_manager', name: 'Ryan Test', updatedAt: vas.updatedAt,
  period: { kind: 'current', key: 'current', from: '2026-11-01', to: '2026-11-30', label: '1 – 30 November 2026' }, periods: [],
  diallingDays: 8, workingDays: 21, dates: [], weeks: [],
  cm: Object.assign({ name: 'Ryan Test' }, JSON.parse(JSON.stringify(body))),
  assist: { kpis: null, requests: [], blockages: [], blockPanel: [], blockPanelByCamp: {} }, agents: [], tlAgg: [], campAgg: {} });
{ const { P, nodes } = loadPage();
  P.setD(payload()); P.setView('cm'); P.setSel('all');
  tryOk('the campaign page renders', () => { P.render(); return true; });
  const root = () => (nodes.root && nodes.root.innerHTML) || '';
  ok('the campaign picker offers "Vehicle Tracking"', /<option value="vt"[^>]*>Vehicle Tracking<\/option>/.test(root()), (root().match(/<select class="ctrl" id="cmSel">.*?<\/select>/) || [''])[0].slice(0, 300));
  const all = P.getD().cm.campaigns.find((c) => c.key === 'all');
  const cmd = P.cmCmdPage(all);
  ok('"All campaigns" shows the VT business month as its own card', /Vehicle Tracking/.test(text(cmd)) && text(cmd).includes(all.kpis.vt.label));
  ok('"All campaigns" says its headline totals exclude VT', /exclud[a-z]* Vehicle Tracking/i.test(text(cmd)));
  ok('…with no placeholder', !/undefined|NaN|\[object Object\]/.test(cmd), (cmd.match(/.{0,60}(undefined|NaN|\[object Object\]).{0,40}/) || [])[0]);
  const teams = P.cmTeamsPage(all);
  ok('the Team Leaders table has a Fitment column', /<th>Fitment<\/th>/.test(teams));
  ok('VT leaders are rows on "All campaigns" (Fabian\'s case)', /Leader One/.test(teams) && /Vehicle Tracking · Leader/.test(text(teams)));
  ok('…their GWP cells read "—", never R 0', (() => { const row = teams.split('<tr').find((r) => /Vehicle Tracking · Leader/.test(r)); return row && !/R\s?0\b/.test(text(row)); })());
  ok('no placeholder leaks into the table', !/undefined|NaN|\[object Object\]/.test(teams), (teams.match(/.{0,60}(undefined|NaN).{0,40}/) || [])[0]);
  P.expand('Leader One');
  const exp = P.cmTeamsPage(all);
  ok('an expanded VT row opens the VT card (data-vtcb), never the VAS drill-down', /data-vtcb="CB91\d\d"/.test(exp) && !/data-cb="CB91\d\d"/.test(exp));
  const v = P.getD().cm.campaigns.find((c) => c.key === 'vt');
  P.setSel('vt'); P.setView('cm'); P.render();
  const vcmd = P.cmCmdPage(v);
  ok('the VT campaign page paints the fitment rate and says GWP is not measured for VT', /Fitment/.test(text(vcmd)) && /[Nn]ot measured for Vehicle Tracking/.test(text(vcmd)), text(vcmd).slice(0, 300));
  ok('…with no placeholder', !/undefined|NaN|\[object Object\]/.test(vcmd), (vcmd.match(/.{0,60}(undefined|NaN|\[object Object\]).{0,40}/) || [])[0]);
  ok('…and its sales against target as the engine\'s % to target', text(vcmd).includes(String(v.kpis.sales.v)) && text(vcmd).includes(Math.round(v.kpis.sales.pct * 100) + '%'));
  ok('…and names the business month', text(vcmd).includes(v.cycle.label));
  P.setView('cm_mtd'); P.render();
  ok('a VAS report tab with VT selected says VT\'s reports are under Vehicle Tracking', /Vehicle Tracking/.test(text(root())) && /id="cmToVt"/.test(root()), text(root()).slice(0, 200));
  P.setSel('vt'); P.setView('cm_teams'); P.render();
  ok('the Team Leaders tab on VT renders the VT rows', /Leader Two/.test(root()) && !/undefined|NaN/.test(root()));
}

console.log('D · wiring');
ok('CI runs this suite', /verify-cm-vt/.test(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'verify.yml'), 'utf8')));

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exitCode = fail ? 1 : 0;
