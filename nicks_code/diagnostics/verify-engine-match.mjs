#!/usr/bin/env node
/**
 * verify-engine-match.mjs — the tick only publishes with the engine the site is serving (spec 082 M1).
 * No network: a stub fetch stands in for the live Pages site.
 *   F  the fingerprint: the same source gives the same value whatever the build stamp; any byte of a served file changes it;
 *      line endings never do; a stray file in site/ never does; a real prepare-site run twice → same fingerprint
 *   G  the gate's answer from a live reading: match → go; mismatch → stop; no reading → go (no opinion without a reading);
 *      a 404 or a page that is not a fingerprint (Pages answers unknown paths with index.html) is "no reading" until the
 *      guard has once read the live site, then it is a failure
 *   R  runSteps: a match runs every step and stamps verify-engine-match ok; a mismatch runs NOTHING after prepare-site and
 *      stamps it failed with both fingerprints; no reading runs as before and says so; the tick passes the gate
 *   D  the deploy routine updates Railway after the Pages deploy, then checks the three fingerprints
 */
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); } };
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const imp = async (p) => import(pathToFileURL(path.join(ROOT, p)).href);

let em = null;
try { em = await imp('tools/engine-match.mjs'); } catch (e) { ok('tools/engine-match.mjs loads', false, (e && e.message) || String(e)); }
const { fingerprintOf, ENGINE_FILES, engineGate, STEP } = em || {};

/* a fake site/ holding every engine file, the shells stamped with `build` */
const fakeSite = (build, edit = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbx-engine-'));
  for (const rel of ENGINE_FILES || []) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    const body = /index\.html$/.test(rel) ? `<script id="cbx-build">window.CBX_BUILD='${build}';</script><p>${rel}</p>\n` : `/* ${rel} */\n`;
    fs.writeFileSync(path.join(dir, rel), edit[rel] != null ? edit[rel] : body);
  }
  fs.writeFileSync(path.join(dir, 'build.txt'), build);
  return dir;
};

console.log('F · the fingerprint');
if (em) {
  ok('the engine files are the four app shells and the served files git tracks in site/',
    ['index.html', 'pulse/index.html', 'agent/index.html', 'agent-preview/index.html', 'auth-gate.js'].every((f) => ENGINE_FILES.includes(f))
    && !ENGINE_FILES.includes('build.txt') && !ENGINE_FILES.includes('engine.txt'), JSON.stringify(ENGINE_FILES));
  const a = fakeSite('aaaa1111'), b = fakeSite('bbbb2222');
  const fa = fingerprintOf(a, 'aaaa1111'), fb = fingerprintOf(b, 'bbbb2222');
  ok('a fingerprint is 64 hex characters', /^[0-9a-f]{64}$/.test(fa), fa);
  ok('the same source with a different build stamp → the same fingerprint', fa === fb);
  const c = fakeSite('aaaa1111', { 'agent/index.html': `<script id="cbx-build">window.CBX_BUILD='aaaa1111';</script><p>agent/index.html!</p>\n` });
  ok('one changed byte in a shell changes it', fingerprintOf(c, 'aaaa1111') !== fa);
  const d = fakeSite('aaaa1111', { 'auth-gate.js': '/* auth-gate.js */ \n' });
  ok('one changed byte in a served script changes it', fingerprintOf(d, 'aaaa1111') !== fa);
  const crlf = {}; for (const rel of ENGINE_FILES) crlf[rel] = fs.readFileSync(path.join(a, rel), 'utf8').replace(/\n/g, '\r\n');
  ok('CRLF and LF checkouts of the same source agree', fingerprintOf(fakeSite('aaaa1111', crlf), 'aaaa1111') === fa);
  fs.writeFileSync(path.join(a, 'stray-leftover.html'), 'old');
  ok('a stray file left in site/ never changes it', fingerprintOf(a, 'aaaa1111') === fa);
  const e = fakeSite('aaaa1111'); fs.rmSync(path.join(e, 'pulse', 'index.html'));
  ok('a missing engine file changes it (never silently skipped)', fingerprintOf(e, 'aaaa1111') !== fa);
  /* the real build, twice: anything non-deterministic beyond the build stamp shows here (plan risk 2) */
  const build = () => spawnSync(process.execPath, ['tools/prepare-site.js'], { cwd: ROOT, encoding: 'utf8' });
  const r1 = build(); const b1 = fs.existsSync(path.join(ROOT, 'site', 'build.txt')) ? read('site/build.txt').trim() : '';
  const e1 = fs.existsSync(path.join(ROOT, 'site', 'engine.txt')) ? read('site/engine.txt').trim() : '';
  await new Promise((res) => setTimeout(res, 5));
  const r2 = build(); const b2 = read('site/build.txt').trim();
  const e2 = fs.existsSync(path.join(ROOT, 'site', 'engine.txt')) ? read('site/engine.txt').trim() : '';
  ok('prepare-site runs (twice)', r1.status === 0 && r2.status === 0, (r1.stderr || r2.stderr || '').slice(-300));
  ok('prepare-site writes site/engine.txt', /^[0-9a-f]{64}$/.test(e2), JSON.stringify(e2.slice(0, 80)));
  ok('two builds of one source: different build.txt, the same engine.txt', b1 && b2 && b1 !== b2 && e1 === e2, b1 + ' ' + b2 + ' ' + e1.slice(0, 8) + ' ' + e2.slice(0, 8));
  ok('engine.txt is the fingerprint of what was built', e2 === fingerprintOf(path.join(ROOT, 'site'), b2));
}

console.log('G · the gate');
if (em) {
  const site = fakeSite('cccc3333'); const local = fingerprintOf(site, 'cccc3333');
  fs.writeFileSync(path.join(site, 'engine.txt'), local + '\n');
  const other = 'f'.repeat(64);
  const fetchOf = (status, body) => async (url) => { fetchOf.last = url; return { ok: status >= 200 && status < 300, status, text: async () => body }; };
  const g1 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: fetchOf(200, local + '\n') });
  ok('live = local → go', g1.ok === true && g1.live === local && g1.local === local, JSON.stringify(g1));
  ok('it reads /engine.txt from the given origin, uncached', /^https:\/\/example\.test\/engine\.txt\?/.test(fetchOf.last), fetchOf.last);
  const g2 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: fetchOf(200, other), runner: 'railway' });
  ok('live ≠ local → stop', g2.ok === false, JSON.stringify(g2));
  ok('the note names both fingerprints (8 characters) and the runner', g2.note.includes('live=' + other.slice(0, 8)) && g2.note.includes('local=' + local.slice(0, 8)) && g2.note.includes('runner=railway'), g2.note);
  const g3 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND'); } });
  ok('the live site unreachable → no reading (go, no opinion)', g3.ok === null && /no reading/.test(g3.note), JSON.stringify(g3));
  const g4 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: fetchOf(404, 'Not found') });
  ok('a 404 before the guard has ever read the live site → no reading', g4.ok === null, JSON.stringify(g4));
  const g5 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: fetchOf(200, '<!DOCTYPE html><html>…') });
  ok('a page that is not a fingerprint (Pages serves index.html for an unknown path) → no reading', g5.ok === null, JSON.stringify(g5));
  const g6 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: fetchOf(404, 'Not found'), armed: true });
  ok('once armed (the live site has been read before), a missing /engine.txt is a FAILURE', g6.ok === false && /engine\.txt/.test(g6.note), JSON.stringify(g6));
  const g7 = await engineGate({ siteDir: site, origin: 'https://example.test', fetchImpl: async () => { throw new Error('ETIMEDOUT'); }, armed: true });
  ok('armed, a network failure is still no reading (a blip never stops the floor)', g7.ok === null, JSON.stringify(g7));
  const bare = fakeSite('dddd4444');
  const g8 = await engineGate({ siteDir: bare, origin: 'https://example.test', fetchImpl: fetchOf(200, local) });
  ok('no local site/engine.txt → stop (the build did not finish)', g8.ok === false, JSON.stringify(g8));
  ok('the step is named verify-* so the existing verification-failed alert raises it and clears it', /^verify-/.test(STEP) && /\^verify/.test(read('worker/src/health.mjs')), STEP);
}

console.log('R · runSteps');
{
  const { runSteps } = await imp('tools/tick-local.mjs');
  const drive = async (gate, extra = {}) => {
    const ran = [], stamps = [], said = [];
    const res = await runSteps({ run: async (label) => { ran.push(label); return { ok: true, note: label + ' ok' }; },
      stamp: async (step, okv, note) => { stamps.push({ step, ok: okv, note }); }, say: (m) => said.push(m), full: true, slot: null, vtVerify: false, engineGate: gate, ...extra });
    return { res, ran, stamps, said };
  };
  const m = await drive(async () => ({ ok: true, live: 'a'.repeat(64), local: 'a'.repeat(64), note: 'live=aaaaaaaa local=aaaaaaaa runner=t' }));
  ok('match: every step runs', m.res === true && ['prepare-site', 'rake', 'agent-digest', 'ops-relay', 'lake-load', 'qa-sales-sync', 'nba-republish'].every((s) => m.ran.includes(s)), m.ran.join(','));
  ok('match: verify-engine-match stamped ok, right after prepare-site', m.stamps[1] && m.stamps[1].step === STEP && m.stamps[1].ok === true, JSON.stringify(m.stamps.slice(0, 2)));
  const x = await drive(async () => ({ ok: false, note: 'live=bbbbbbbb local=aaaaaaaa runner=t' }));
  ok('mismatch: nothing runs after prepare-site', x.res === false && x.ran.join(',') === 'prepare-site', x.ran.join(','));
  ok('mismatch: verify-engine-match stamped FAILED with both fingerprints', x.stamps.some((s) => s.step === STEP && s.ok === false && /live=bbbbbbbb/.test(s.note) && /local=aaaaaaaa/.test(s.note)), JSON.stringify(x.stamps));
  ok('mismatch: says why it stopped', x.said.some((l) => /engine/i.test(l) && /stop/i.test(l)), x.said.join(' | '));
  const n = await drive(async () => ({ ok: null, note: 'no reading — getaddrinfo ENOTFOUND' }));
  ok('no reading: every step runs', n.res === true && n.ran.includes('nba-republish'), n.ran.join(','));
  ok('no reading: nothing stamped for the guard (an unread site never raises or clears the alert)', !n.stamps.some((s) => s.step === STEP), JSON.stringify(n.stamps));
  ok('no reading: the log says so', n.said.some((l) => /no reading/.test(l)), n.said.join(' | '));
  const t = await drive(async () => { throw new Error('bug in the gate'); });
  ok('a gate that throws is no reading, never a stopped floor', t.res === true && t.ran.includes('agent-digest') && t.said.some((l) => /no reading/.test(l)), t.said.join(' | '));
  const b = await drive(async () => { throw new Error('never asked'); }, { run: async (label) => ({ ok: label !== 'prepare-site', note: 'x' }) });
  ok('a failed build still stops before the gate is asked', b.res === false && !b.said.some((l) => /never asked/.test(l)));
  const tl = read('tools/tick-local.mjs');
  ok('the tick passes the gate to runSteps, armed by an earlier reading in kv:jobs-status', /runSteps\(\{[^}]*engineGate/.test(tl) && /armed/.test(tl));
}

console.log('D · the deploy routine');
{
  const sk = read('.claude/skills/deploy/SKILL.md');
  const iPages = sk.search(/wrangler pages deploy site --project-name chatterbox-agentos(?! --branch)/);
  const iRail = sk.indexOf('railway up --service tick --ci');
  const iMatch = sk.indexOf('node tools/engine-match.mjs');
  ok('the deploy skill uploads the tick to Railway', iRail > 0);
  ok('… after the production Pages deploy', iPages > 0 && iRail > iPages, iPages + ' / ' + iRail);
  ok('… then checks live = local = last tick', iMatch > iRail, iRail + ' / ' + iMatch);
  ok('CI runs this suite', /verify-engine-match/.test(read('.github/workflows/verify.yml')));
}

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exitCode = fail ? 1 : 0;
