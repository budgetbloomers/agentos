/* VT REPORT FROM THE DAILY UPLOADS (Spec Kit 081). The owner, 2026-12-08: "we are not going to be uploading the
 * december master workbook … when we upload the bi and schedulers, we build the december then the next month".
 *
 * The November master is the ORACLE here, never an input: the book is built from the 10 Nov dailies alone
 * (BI Active Fitted + Scheduled & Missed, through the engine's own parsers and merge), and the Campaign and GWP
 * the engine DERIVES are compared with the master's typed columns H and E, joined on case number.
 *
 * Also proves, on fictional fixtures (CB9101+): the two optional Scheduled & Missed columns "Scheduled By" and
 * "Referring Agent" (owner decision D1) fill the scheduler and referrer and turn spec 080's sched.loaded on; a
 * file without them loads exactly as before and says so; the Panimax split (D2); a master value still wins;
 * an unpriced bundle is null and named, never 0.
 *
 * PII: no name, customer field or case number is printed — counts and campaign/bundle labels only.
 * Run:  node nicks_code/diagnostics/verify-vt-report-dailies.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const REPO = process.env.AGENTOS || decodeURIComponent(new URL('../..', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
const REF = path.join(path.dirname(REPO), 'reference', 'zips');
const VT = process.env.VT_REF || path.join(REF, 'vt'), MASTER = process.env.VT_MASTER || path.join(REF, 'vt-master');
const E = require(path.join(REPO, 'nicks_code', 'vt-engine.js'));
const XLSX = require('xlsx');
const SPEC = JSON.parse(fs.readFileSync(path.join(REPO, 'specs', 'vt_engine_rules.json'), 'utf8'));

let pass = 0, fail = 0; const failures = [], documented = [];
const ok = (n, c, d = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; failures.push(n + (d ? ' — ' + d : '')); console.log('  FAIL ' + n + (d ? ' — ' + d : '')); } };
const eq = (n, got, exp) => ok(n, JSON.stringify(got) === JSON.stringify(exp), 'expected ' + JSON.stringify(exp) + ' got ' + JSON.stringify(got));
const doc = (what, measured, why) => documented.push({ what, measured, why });
const head = (s) => console.log('\n== ' + s + ' ==');
const finish = () => {
  console.log('\n== DOCUMENTED DIFFERENCES (never special-cased) ==');
  documented.forEach(d => console.log(`  diff ${d.what}: ${JSON.stringify(d.measured)} — ${d.why}`));
  console.log(`\n${pass} passed, ${fail} failed, ${documented.length} documented differences`);
  failures.forEach(f => console.log('  · ' + f));
  process.exit(fail ? 1 : 0);
};
const tryIt = (n, fn) => { try { fn(); } catch (e) { ok(n, false, 'threw ' + e.message); } };

/* ------------------------------------------------------------ 1. the rule book ---- */
head('1. the rule book carries the derived tables (both copies, dated)');
const D = E.VT_RULES.derived || {};
ok('VT_RULES.derived exists', !!E.VT_RULES.derived);
ok('derived.campaignFromLeadSource labels every lead source the partner map produces',
  !!D.campaignFromLeadSource && ['revx', 'tracking_empire', 'jag', 'afrilead', 'predictive', 'referral', 'sales_enablement'].every(k => typeof D.campaignFromLeadSource[k] === 'string'));
ok('every derived campaign label maps to a channel (channels.campaignMap) except Sales Enablement, which is Other by the workbook',
  !!D.campaignFromLeadSource && Object.keys(D.campaignFromLeadSource).every(k => k === 'sales_enablement' || E.channelOf(D.campaignFromLeadSource[k], null) !== 'other'));
eq('derived.referralCampaign is the master label "Referral Agent"', D.referralCampaign, 'Referral Agent');
ok('derived.bundleGwp prices the November bundles (whole rand, > 0)', !!D.bundleGwp && Object.keys(D.bundleGwp).length >= 20 && Object.values(D.bundleGwp).every(v => v > 0 && Math.round(v) === v));
eq('derived.smOptional names the two export columns (D1)', D.smOptional, { scheduler: 'scheduled by', referring: 'referring agent' });
{ const c = (SPEC._changes || []).find(x => x.date === '2026-12-08' && /derived/.test(x.key));
  ok('a dated _changes[] entry (2026-12-08) quotes the owner and names spec 081', !!c && /december master workbook/.test(c.by) && /081/.test(c.by + c.why), c && c.key); }

/* ------------------------------------------------------------ 2. fixtures: the optional columns ---- */
head('2. Scheduled & Missed "Scheduled By" / "Referring Agent" (D1), fictional');
const SM_HEAD = ['Case Number', 'Product Type', 'Status', 'Bundle Name', 'Fitment Date', 'Created By', 'MissedAndScheduledFitment', 'Opportunity Source Partner'];
const roster = [
  { code: 'CB9101', name: 'Thandi Fixture', sf: null, sub: 'scheduling' },
  { code: 'CB9102', name: 'Sipho Sample', sf: null, sub: 'predictive' },
  { code: 'CB9103', name: 'Lerato Example', sf: null, sub: 'referral' },
  { code: 'CB9104', name: 'Ayanda Mock', sf: null, sub: 'referral' }
];
const smRow = (cn, seller, partner, extra) => [cn, 'Matrix', 'Open', 'Beam-e Budget', 46340, seller, 'Scheduled Fitment', partner].concat(extra || []);
const withCols = [SM_HEAD.concat(['Scheduled By', 'Referring Agent']),
  smRow('99000001', 'Sipho Sample', 'Panimax - New Sales', ['Thandi Fixture', 'Lerato Example']),
  smRow('99000002', 'Sipho Sample', 'Panimax - New Sales', ['Thandi Fixture', null]),
  smRow('99000003', 'Ayanda Mock', 'Panimax - New Sales', [null, null]),
  smRow('99000004', 'Sipho Sample', 'RevX', ['Nobody On The List', null])];
const without = withCols.map(r => r.slice(0, SM_HEAD.length));
const pW = E.parseSm(withCols), pO = E.parseSm(without);
eq('both files parse with no missing REQUIRED column', [pW.missing, pO.missing], [[], []]);
eq('the parse says which optional columns the file carried', [pW.optional, pO.optional], [{ scheduler: true, referring: true }, { scheduler: false, referring: false }]);
ok('a file WITHOUT the columns warns in words, naming both', pO.warnings.some(w => /Scheduled By/.test(w) && /Referring Agent/.test(w)), JSON.stringify(pO.warnings));
ok('a file WITH the columns raises no such warning', !pW.warnings.some(w => /Scheduled By/.test(w)), JSON.stringify(pW.warnings));
const EXT = '2026-12-08';
const mW = E.merge(E.emptyBook(), pW, { extractOn: EXT, roster, aliases: {} }), mO = E.merge(E.emptyBook(), pO, { extractOn: EXT, roster, aliases: {} });
const rW = mW.book.cases, rO = mO.book.cases;
eq('the scheduler resolves to a CB on the scheduling sub only', [rW['99000001'].schedulerCb, rW['99000002'].schedulerCb, rW['99000003'].schedulerCb], ['CB9101', 'CB9101', null]);
eq('an off-list scheduler is kept as typed and flagged unmatched, never invented', [rW['99000004'].schedulerName, rW['99000004'].schedulerCb], ['nobody on the list', null]);
ok('the merge counts and names the unmatched scheduler', (mW.unmatchedSchedulers || []).some(u => u.name === 'nobody on the list' && u.cases === 1), JSON.stringify(mW.unmatchedSchedulers));
eq('the referrer resolves against the whole roster', [rW['99000001'].referringCb, rW['99000002'].referringCb], ['CB9103', null]);
eq('without the columns nothing is set', [rO['99000001'].schedulerName, rO['99000001'].referringName], [null, null]);
eq('the merge counts what the file set', [mW.counts.schedulersSet, mW.counts.referrersSet], [3, 1]);
tryIt('a blank cell in a later file keeps the earlier scheduler and referrer', () => {
  const later = E.merge(mW.book, E.parseSm([withCols[0], smRow('99000001', 'Sipho Sample', 'Panimax - New Sales', [null, null])]), { extractOn: '2026-12-09', roster, aliases: {} });
  eq('a blank cell in a later file keeps the earlier scheduler and referrer', [later.book.cases['99000001'].schedulerCb, later.book.cases['99000001'].referringCb], ['CB9101', 'CB9103']);
});

const dv = (row) => E.reportDerived(row);
head('3. Campaign derived (R1, D2)');
tryIt('reportDerived (campaign)', () => {
  eq('Panimax with a referring agent → Referral Agent', dv(rW['99000001']).campaign, 'Referral Agent');
  eq('Panimax, seller on the Predictive sub, no referrer → Predictive', dv(rW['99000002']).campaign, 'Predictive');
  eq('Panimax, seller on the Referral sub → Referral Agent (D2)', dv(rW['99000003']).campaign, 'Referral Agent');
  eq('RevX → Revx', dv(rW['99000004']).campaign, 'Revx');
  eq('the derived campaign is labelled derived', [dv(rW['99000004']).campaignBasis, dv(rW['99000001']).campaignBasis], ['partner', 'referrer']);
  const x = Object.assign({}, rW['99000004'], { campaignRpt: 'Black Birch Projects' });
  eq('a master campaign still wins (R4 override)', [dv(x).campaign, dv(x).campaignBasis], ['Black Birch Projects', 'master']);
  const y = Object.assign({}, rW['99000004'], { partnerRaw: 'Someone New Ltd', leadSource: E.leadSourceOf('Someone New Ltd', null) });
  eq('an unknown partner is shown as its raw name, never dropped (channel Other)', [dv(y).campaign, E.channelOf(dv(y).campaign, y.leadSource)], ['Someone New Ltd', 'other']);
  const z = Object.assign({}, rW['99000004'], { partnerRaw: null, leadSource: E.leadSourceOf(null, null) });
  eq('no partner at all → no campaign (null), never a guess', dv(z).campaign, null);
});

head('4. GWP derived from the bundle (R2)');
const priced = Object.keys(D.bundleGwp || {})[0] || 'none';
const fitted = (b, extra) => Object.assign({ caseNumber: '99000100', status: 'fitted', bundle: b, gwpRpt: null, campaignRpt: null, partnerRaw: 'RevX', leadSource: 'revx',
  referringName: null, referringCb: null, schedulerName: null, schedulerCb: null, products: ['Matrix'], events: [] }, extra || {});
tryIt('reportDerived (gwp)', () => {
  eq('a fitted case on a priced bundle takes the table price, labelled', [dv(fitted(priced)).gwp, dv(fitted(priced)).gwpBasis], [(D.bundleGwp || {})[priced], 'bundle']);
  eq('a fitted case on an unpriced bundle is null and named, never 0', [dv(fitted('Unknown Bundle X')).gwp, dv(fitted('Unknown Bundle X')).unpricedBundle], [null, 'Unknown Bundle X']);
  eq('a master GWP wins', [dv(fitted(priced, { gwpRpt: 123 })).gwp, dv(fitted(priced, { gwpRpt: 123 })).gwpBasis], [123, 'master']);
  eq('an unfitted case is not priced from the bundle (S&M bundle names are too coarse)', dv(fitted(priced, { status: 'scheduled' })).gwp, null);
});

head('5. the dashboard reads the derived values');
tryIt('dashboard over derived values', () => {
  const day = { soldOn: '2026-11-27', firstSeen: '2026-11-27', lastSeen: '2026-11-27', statusOn: '2026-11-27', soldBasis: 'first_seen' };
  const book = { rev: 1, openedOn: '2026-11-20', openingBookOn: null, events: [], cases: {
    '99000200': fitted(priced, Object.assign({ caseNumber: '99000200', sellerName: 'sipho sample', sellerCb: 'CB9102' }, day)),
    '99000201': fitted('Unknown Bundle X', Object.assign({ caseNumber: '99000201' }, day)) } };
  const d = E.dashboard(book, roster, { cycleKey: 'cycle-2026-12', asOf: '2026-12-08' });
  eq('GWP is loaded once any case is priced', d.gwp.loaded, true);
  eq('Fitted GWP sums the priced case only', d.gwp.fitted, (D.bundleGwp || {})[priced]);
  ok('GWP words say priced from the bundle list and how many are unpriced', /bundle list/.test(d.gwp.words) && /1 fitted case/.test(d.gwp.words), d.gwp.words);
  eq('the unpriced bundle is named for the owner', d.gwp.unpricedBundles, [{ bundle: 'Unknown Bundle X', cases: 1 }]);
  ok('with no scheduler the words say the daily files do not carry one yet', /Scheduled By/.test(d.schedulers.words), d.schedulers.words);
  eq('the derived campaign reaches the facts the pivots read (Revx → Lead Gen)', d.channels.filter(c => c.sales > 0).map(c => c.k), ['lead_gen']);
});

/* ------------------------------------------------------------ 6. the November oracle ---- */
head('6. built from the 10 Nov dailies alone vs the November master (oracle)');
const BI = path.join(VT, 'BI Active Fitted 101126.xlsx'), SM = path.join(VT, 'Scheduled & Missed 101126.xlsx'), AL = path.join(VT, 'Matrix - Agent List.xlsx');
const MF = path.join(MASTER, 'Master November 2026 - VT Report.xlsx');
if (![BI, SM, AL, MF].every(f => fs.existsSync(f))) {
  console.log('  SKIP the reference files are not on this machine (outside git by design): ' + [BI, SM, AL, MF].filter(f => !fs.existsSync(f)).join(', '));
  finish();
}
const aoaOf = (f, s) => { const w = XLSX.readFile(f); return XLSX.utils.sheet_to_json(w.Sheets[s || w.SheetNames[0]], { header: 1, raw: true, defval: null }); };
const realRoster = E.parseRoster(aoaOf(AL, 'VT'), aoaOf(AL, 'TL'), '2026-11-10');
const m1 = E.merge(E.emptyBook(), E.parseBi(aoaOf(BI)), { extractOn: '2026-11-10', roster: realRoster, aliases: {} });
const pReal = E.parseSm(aoaOf(SM));
eq('the real 10 Nov S&M export carries neither optional column (so it warns)', pReal.optional, { scheduler: false, referring: false });
const book = E.merge(m1.book, pReal, { extractOn: '2026-11-10', roster: realRoster, aliases: {} }).book;
const sd = aoaOf(MF, 'Schedulers Data'), C = E.VT_RULES.columns.schedulers;
const ci = (L) => { let n = 0; for (const ch of String(L)) n = n * 26 + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(ch) + 1; return n - 1; };
const master = {};
sd.slice(1).forEach(r => { const cn = r && r[ci(C.caseNumber)]; if (cn != null && cn !== '') master[String(cn).trim()] = { camp: r[ci(C.campaignRaw)], gwp: r[ci(C.gwp)] }; });
let joined = 0, campOk = 0, fitJoined = 0, gwpOk = 0, gwpNull = 0; const campMiss = {}, gwpMiss = {};
tryIt('oracle join', () => Object.keys(book.cases).forEach(cn => {
  const m = master[cn]; if (!m) return; joined++;
  const row = book.cases[cn], x = E.reportDerived(row);
  if (String(x.campaign || '').trim() === String(m.camp || '').trim()) campOk++;
  else { const k = (row.partnerRaw || '(blank)') + ' → ' + (x.campaign || '—') + ' vs ' + (m.camp || '—'); campMiss[k] = (campMiss[k] || 0) + 1; }
  if (row.status !== 'fitted') return; fitJoined++;
  if (x.gwp == null) { gwpNull++; return; }
  if (Math.abs(x.gwp - (+m.gwp || 0)) < 0.5) gwpOk++; else { const k = (row.bundle || '(none)'); gwpMiss[k] = (gwpMiss[k] || 0) + 1; }
}));
console.log(`    joined ${joined} cases; campaign agrees ${campOk}; fitted joined ${fitJoined}; GWP agrees ${gwpOk}; unpriced ${gwpNull}`);
ok('the dailies join the master on at least 1,000 cases', joined >= 1000, String(joined));
ok('Campaign agrees with the master on at least 93 % of joined cases (§4.1)', joined > 0 && campOk / joined >= 0.93, (100 * campOk / joined).toFixed(1) + '%');
ok('GWP agrees with the master on at least 93 % of fitted joined cases (§4.2)', fitJoined > 0 && gwpOk / fitJoined >= 0.93, (100 * gwpOk / fitJoined).toFixed(1) + '%');
Object.keys(campMiss).sort((a, b) => campMiss[b] - campMiss[a]).forEach(k => doc('campaign ' + k, campMiss[k], /^Panimax/.test(k)
  ? 'no referring agent in the 10 Nov export: the seller\'s sub-campaign decided (D2) until the "Referring Agent" column lands'
  : 'the master typed a campaign other than the one its Salesforce partner names'));
Object.keys(gwpMiss).sort((a, b) => gwpMiss[b] - gwpMiss[a]).forEach(k => doc('GWP bundle ' + k, gwpMiss[k], 'the master typed a price other than the bundle\'s November majority price'));
if (gwpNull) doc('GWP unpriced fitted cases', gwpNull, 'bundle not in derived.bundleGwp: shown as "—" and named');
finish();
