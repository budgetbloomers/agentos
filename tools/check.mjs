#!/usr/bin/env node
// check.mjs — the self-check of the agent loop. CONSTRAINTS.md is the record; this mirrors it.
//
//   node tools/check.mjs fast   floor guard + secrets + syntax, on the diff only      (seconds)
//   node tools/check.mjs task   fast + the verify suites that cover the changed files  (≤ 90 s)
//   node tools/check.mjs full   task + every suite in the verify workflow + npm audit  (minutes)
//   add --json for a machine-readable verdict (the Stop hook reads it)
//
// Exit: 0 clean · 1 something blocks · 2 a required check could not run (never reads as clean).
// Verdicts per finding: block (the agent must fix it), human (only a person can decide: a new
// exception), error (a required check could not run — the agent cannot fix that, so it never loops on
// it, and it never counts as clean), warn (reported, does not block yet — see "Related suites" in CONSTRAINTS.md).
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, statSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const stage = ['fast', 'task', 'full'].find((s) => process.argv.includes(s)) || 'fast';
const asJson = process.argv.includes('--json');
const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
process.chdir(top);

const findings = []; // {check, verdict, detail}
const add = (check, verdict, detail) => findings.push({ check, verdict, detail });
const ran = [];
const t0 = Date.now();
const today = new Date().toISOString().slice(0, 10);
const constraints = existsSync('CONSTRAINTS.md') ? readFileSync('CONSTRAINTS.md', 'utf8') : '';
if (!constraints) add('constraints', 'block', 'CONSTRAINTS.md is missing — the bar has no record');

// ---------- the diff ----------
const git = (a) => { try { return execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const base = ['origin/main', 'main'].map((b) => git(['merge-base', b, 'HEAD'])?.trim()).find(Boolean);
const changed = [...new Set([
  ...(base ? (git(['diff', '--name-only', '--diff-filter=ACMR', base]) ?? '') : '').split('\n'),
  ...(git(['ls-files', '--others', '--exclude-standard']) ?? '').split('\n'),
].filter((f) => f && existsSync(f) && statSync(f).isFile()))];

// ---------- 1. floor guard (block; a new exception goes to a human) ----------
{
  const r = spawnSync(process.execPath, ['tools/floor-guard.mjs', '--json'], { encoding: 'utf8' });
  ran.push('floor-guard');
  if (r.status === 2 || r.status === null) add('floor-guard', 'error', 'could not run: ' + (r.stderr || '').trim());
  else {
    let out = { findings: [] };
    try { out = JSON.parse(r.stdout); } catch { add('floor-guard', 'error', 'unreadable output'); }
    for (const f of out.findings) add('floor-guard', f.rule === 'new-exception' ? 'human' : 'block', `[${f.rule}] ${f.where}`);
  }
}

// ---------- 2. secrets: gitleaks on the changed files, values always redacted (block) ----------
{
  const gl = spawnSync('gitleaks', ['version'], { encoding: 'utf8' });
  if (gl.error) {
    add('secrets', stage === 'full' ? 'error' : 'warn', 'gitleaks not installed — secrets NOT checked. Install: https://github.com/gitleaks/gitleaks/releases (single binary)');
  } else {
    ran.push('gitleaks');
    // One gitleaks run over a scratch copy of just the changed files (one process per file
    // cost ~0.5 s each). Paths inside the copy mirror the repo, so findings map straight back.
    const tmp = mkdtempSync(join(tmpdir(), 'check-secrets-'));
    try {
      // A changed .gitleaks.* config must not become the scan's own config (it could allowlist everything):
      // configs are never copied, so gitleaks runs on its built-in rules; floor-guard flags a changed config.
      for (const f of changed.filter((x) => !/(^|\/)\.gitleaks[^/]*$/.test(x) || x.endsWith('.gitleaksignore'))) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); copyFileSync(f, join(tmp, f)); }
      if (existsSync('.gitleaksignore')) copyFileSync('.gitleaksignore', join(tmp, '.gitleaksignore'));
      const r = spawnSync('gitleaks', ['dir', '.', '--redact', '--no-banner', '--exit-code', '1', '--report-format', 'json', '--report-path', '-', '--log-level', 'error'], { cwd: tmp, encoding: 'utf8' });
      if (r.status === 1) {
        let hits = [];
        try { hits = JSON.parse(r.stdout); } catch { /* generic line below */ }
        if (hits.length) for (const h of hits) add('secrets', 'block', `${h.RuleID} at ${h.File}:${h.StartLine} (value redacted)`);
        else add('secrets', 'block', 'gitleaks reported a finding (value redacted)');
      } else if (r.status !== 0) add('secrets', 'error', 'gitleaks could not scan the changed files');
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
}

// ---------- 3. syntax of changed scripts (block) ----------
for (const f of changed.filter((x) => /\.(m?js|cjs)$/.test(x) && !x.startsWith('.claude/skills/'))) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) add('syntax', 'block', `${f}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || 'does not parse'}`);
}
ran.push('node --check');

// ---------- 4. related verify suites (task, full) ----------
const DIAG = 'nicks_code/diagnostics';
const blockFrom = (constraints.match(/related-suites-block-from:\s*(\d{4}-\d\d-\d\d)/) || [])[1] || '9999-12-31';
const suiteVerdict = today >= blockFrom ? 'block' : 'warn';
const runSuite = (name, budgetMs) => {
  const r = spawnSync(process.execPath, [join(DIAG, name)], { encoding: 'utf8', timeout: Math.max(5000, budgetMs), env: { ...process.env, CI: '1' } });
  const tail = ((r.stdout || '') + (r.stderr || '')).trim().split('\n').slice(-3).join(' | ').slice(0, 300);
  if (r.error?.code === 'ETIMEDOUT') return { state: 'timeout', tail };
  if (r.status === 0) return { state: 'pass', tail };
  // A missing package anywhere in the output means the suite could not run, not that it failed.
  if (/ERR_MODULE_NOT_FOUND|Cannot find (package|module) '[^']*node_modules|Cannot find package/.test((r.stdout || '') + (r.stderr || ''))) return { state: 'deps', tail };
  return { state: 'fail', tail };
};
const report = (name, res, verdict) => {
  if (res.state === 'fail') add('suite', verdict, `${name} FAILED: ${res.tail}`);
  else if (res.state === 'timeout') add('suite', 'warn', `${name} ran past its time budget — run it by hand: node ${DIAG}/${name}`);
  else if (res.state === 'deps') add('suite', 'warn', `${name} could not run (deps): npm --prefix ${DIAG} install`);
};

if (stage === 'task' || stage === 'full') {
  const suites = readdirSync(DIAG).filter((f) => /^verify-.*\.mjs$/.test(f));
  const src = changed.filter((f) => !/^(\.claude|brain|reports|site)\//.test(f) && !/\.md$/.test(f));
  const related = new Set();
  // Basenames too common to link a suite to a file on their own (they appear in many suites' prose).
  const COMMON = /^(index|app|main|server)\.|^(package(-lock)?\.json|\.gitignore|\.gitleaksignore|\.constraintsignore|CLAUDE\.md|README\.md|settings\.json|wrangler\.toml)$/;
  // A suite is related when it IS a changed file, or names a changed file by its repo path
  // (or by basename, for basenames distinctive enough not to be "index.html").
  for (const s of suites) {
    if (src.includes(`${DIAG}/${s}`)) { related.add(s); continue; } // git paths use '/', on Windows too
    let text = '';
    try { text = readFileSync(join(DIAG, s), 'utf8'); } catch { continue; }
    if (src.some((f) => !COMMON.test(basename(f)) && (text.includes(f) || text.includes(basename(f))))) related.add(s);
  }
  const BUDGET = 90_000;
  const list = [...related].sort();
  let skipped = 0;
  for (const s of list) {
    const left = BUDGET - (Date.now() - t0);
    if (stage === 'task' && left < 5000) { skipped++; continue; }
    report(s, runSuite(s, stage === 'task' ? left : 600_000), suiteVerdict);
    ran.push(s);
  }
  if (skipped) add('suite', 'warn', `${skipped} related suite(s) not run inside the 90 s task budget: ${list.slice(-skipped).join(', ')} — run: npm run check:full`);
  if (!list.length && src.length) ran.push('(no suite names the changed files)');
}

// ---------- 5. full: every suite the verify workflow runs, and the dependency audit ----------
if (stage === 'full') {
  const wf = existsSync('.github/workflows/verify.yml') ? readFileSync('.github/workflows/verify.yml', 'utf8') : '';
  const all = [...new Set(wf.split('\n').filter((l) => !/^\s*#/.test(l)).flatMap((l) => l.match(/\bverify-[a-z0-9-]+\b/g) ?? []))]
    .map((n) => n + '.mjs').filter((n) => existsSync(join(DIAG, n)) && !ran.includes(n));
  for (const s of all) { report(s, runSuite(s, 600_000), 'block'); ran.push(s); }
  const a = spawnSync('npm', ['audit', '--audit-level=high', '--package-lock-only', '--json'], { cwd: DIAG, encoding: 'utf8', shell: process.platform === 'win32' });
  try {
    const j = JSON.parse(a.stdout);
    const excepted = new Set([...constraints.matchAll(/npm-audit-exception:\s*([\w@./-]+)/g)].map((m) => m[1]));
    for (const [pkg, v] of Object.entries(j.vulnerabilities || {})) {
      if (!['high', 'critical'].includes(v.severity)) continue;
      add('deps', excepted.has(pkg) ? 'warn' : 'block', `${pkg} (${v.severity})${excepted.has(pkg) ? ' — tracked exception in CONSTRAINTS.md' : ''}`);
    }
    ran.push('npm audit');
  } catch { add('deps', 'error', 'npm audit could not run (registry unreachable?)'); }
}

// ---------- verdict ----------
const blocks = findings.filter((f) => f.verdict === 'block');
const humans = findings.filter((f) => f.verdict === 'human');
const warns = findings.filter((f) => f.verdict === 'warn');
const errors = findings.filter((f) => f.verdict === 'error');
const secs = ((Date.now() - t0) / 1000).toFixed(1);
if (asJson) {
  console.log(JSON.stringify({ stage, secs: Number(secs), changed: changed.length, ran, blocks, humans, errors, warns }));
} else {
  console.log(`check:${stage} — ${changed.length} changed file(s), ${ran.length} check(s), ${secs}s`);
  for (const [label, list] of [['BLOCK', blocks], ['COULD NOT RUN', errors], ['NEEDS A HUMAN', humans], ['WARN', warns]]) {
    if (!list.length) continue;
    console.log(`\n${label} (${list.length})`);
    for (const f of list) console.log(`  ${f.check}: ${f.detail}`);
  }
  if (!findings.length) console.log('clean');
}
process.exit(blocks.length ? 1 : errors.length ? 2 : 0);
