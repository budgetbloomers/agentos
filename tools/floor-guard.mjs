#!/usr/bin/env node
// floor-guard.mjs — diff-scoped enforcement of the CONSTRAINTS.md floor.
// Usage: node tools/floor-guard.mjs [--base <ref>]   (default base: origin/main, else main)
//
// Adapted from .claude/skills/constraint-driven-development/references/floor-guard.md (the
// reference contract: exit 0 clean, 1 violation, 2 could not run — a 2 never reads as a 0).
// Project additions, marked PROJECT below: this repo's tests are nicks_code/diagnostics/verify-*.mjs
// (assertions are ok()/check()) and wimpy-service/test/*.test.mjs; a rule book edited without a
// dated entry (non-negotiable 12); a suite dropped from the verify.yml run list; a new
// .gitleaksignore line (a secret finding waved through is an exception like any other).
import { execFileSync } from 'node:child_process';

const base = (() => {
  const i = process.argv.indexOf('--base');
  return i > -1 ? process.argv[i + 1] : null;
})();

// `git diff --no-index` exits 1 whenever the two sides differ, which is the normal case for a
// new file, so that output is kept. Any other failure is null, and null never reads as clean.
const git = (args, { diffExit = false } = {}) => {
  try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return diffExit && e.status === 1 && typeof e.stdout === 'string' ? e.stdout : null; }
};
const bail = (msg) => { console.error('floor-guard: ' + msg); process.exit(2); };

// Run from the top of the work tree. `git ls-files` lists only the current directory's subtree,
// relative to it, so a guard started in a subfolder would miss untracked files elsewhere and name
// the rest differently from `git diff`, which always covers the whole tree.
const top = git(['rev-parse', '--show-toplevel'])?.trim();
if (!top) bail('not inside a git work tree');
process.chdir(top);

// Merge base; bail to exit 2 rather than pretending a shallow/rootless clone is clean.
const bases = base ? [base] : ['origin/main', 'main'];
const mergeBase = bases.map((b) => git(['merge-base', b, 'HEAD'])?.trim()).find(Boolean);
if (!mergeBase) bail('no merge base against ' + bases.join(' or ') + ' (shallow clone? run: git fetch origin main)');

// Unified diff plus untracked files (git diff alone cannot see new files).
const tracked = git(['diff', '--unified=0', mergeBase, '--']);
if (tracked === null) bail('could not diff against ' + mergeBase);
const untrackedFiles = git(['ls-files', '--others', '--exclude-standard']);
if (untrackedFiles === null) bail('could not list untracked files');
const untracked = untrackedFiles.split('\n').filter(Boolean).map((f) => {
  const d = git(['diff', '--no-index', '--unified=0', '/dev/null', f], { diffExit: true });
  if (d === null) bail('could not diff untracked file ' + f);
  return d;
}).join('\n');
const diff = tracked + '\n' + untracked;

// Walk the diff. `---` and `+++` are file headers only between a file's `diff` line and its first
// `@@` hunk; inside a hunk every line is content, so an added `++i` (shown as `+++i`) or a removed
// `-- comment` is a change, not a header. Both headers name the file, so a deletion
// (`+++ /dev/null`) keeps its name. Each `@@ -old +new @@` header sets the line numbers, so a
// finding can name its location without repeating the line's text.
const added = [], removed = [], deleted = [];
const pathOf = (s) => s.replace(/^[ab]\//, '').replace(/\t$/, ''); // git ends a path with a space in a tab
let file = '', oldFile = '', inHeader = false, oldLine = 0, newLine = 0;
for (const line of diff.split('\n')) {
  if (line.startsWith('diff ')) inHeader = true;
  else if (line.startsWith('@@')) {
    inHeader = false;
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) { oldLine = Number(m[1]); newLine = Number(m[2]); }
  }
  else if (inHeader) {
    if (line.startsWith('--- ')) oldFile = pathOf(line.slice(4));
    else if (line.startsWith('+++ ')) {
      const newFile = pathOf(line.slice(4));
      file = newFile === '/dev/null' ? oldFile : newFile;
      if (newFile === '/dev/null') deleted.push(file);
    }
  }
  else if (line.startsWith('+')) added.push({ file, line: newLine++, text: line.slice(1) });
  else if (line.startsWith('-')) removed.push({ file, oldPath: oldFile, line: oldLine++, text: line.slice(1) });
  else if (line.startsWith(' ')) { oldLine++; newLine++; } // context, e.g. from diff.interHunkContext
}

// A finding carries the file and line, never the line's text: a suppressed or TODO line is often
// the one holding a secret-like value, and the report ends up in terminals and agent logs.
const findings = [];
const flag = (rule, where) => findings.push({ rule, where });
const at = (l) => `${l.file}:${l.line}`; // added line, numbered in the new file
const atBase = (l) => `${l.oldPath}:${l.line} (removed)`; // removed line, named and numbered as in the base
const isTest = (f) => /\.(test|spec)\.|_test\.|test_/.test(f)
  || /^nicks_code\/diagnostics\/verify-[^/]+\.mjs$/.test(f) || /^wimpy-service\/test\//.test(f); // PROJECT
const isConstraints = (f) => /CONSTRAINTS\.md$/.test(f);

// 1. Silenced checker — extend this list for your ecosystem.
const SUPPRESSIONS = /@ts-ignore|@ts-nocheck|eslint-disable|biome-ignore|# *noqa|# *type: *ignore|istanbul ignore|nosemgrep|gitleaks:allow|Stryker disable/;
// 4. Unfinished work.
const STUBS = /throw new (Error|NotImplemented).*[Nn]ot implemented|catch\s*\(\w*\)\s*\{\s*\}|catch\s*\{\s*\}|\bTODO\b|\bpass\s*# *stub/;
// 2. A test made easier (added skips).
// Call forms only: this repo's suites read `x.skip` as data (verify-composite-score, verify-all-tabs …).
const SKIPS = /\b(it|test|describe|suite|context)\.(skip|todo|only)\s*\(|\bx(it|describe)\(|@pytest\.mark\.skip|t\.Skip\(/;

// PROJECT: the three patterns are code patterns. Markdown that DESCRIBES them (skills, specs) is
// not code; .constraintsignore (path prefixes, one per line, # comments) exempts files that must
// spell them out, such as this guard. Every entry there is reviewable in the diff.
const CODE = /\.(m?js|cjs|ts|tsx|jsx|html|sql|py|sh|ps1|vbs)$/i;
let ignores = [];
try { ignores = (await import('node:fs')).readFileSync('.constraintsignore', 'utf8').split('\n').map((x) => x.replace(/#.*/, '').trim()).filter(Boolean); } catch { /* optional file */ }
const ignored = (f) => ignores.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : p + '/'));
for (const l of added) {
  const { file, text } = l;
  if (!CODE.test(file) || ignored(file)) { if (isConstraints(file) && /^\| *(W|E)\d+ *\|/.test(text)) flag('new-exception', at(l)); continue; }
  if (SUPPRESSIONS.test(text)) flag('silenced-checker', at(l));
  if (STUBS.test(text)) flag('unfinished-work', at(l));
  if (SKIPS.test(text)) flag('test-made-easier', at(l));
  if (isConstraints(file) && /^\| *(W|E)\d+ *\|/.test(text)) flag('new-exception', at(l));
}

// 2b. A test file deleted, or an assertion removed from a test file that still exists.
// PROJECT: .floor-accepted lists removals a PERSON accepted, one exact line each: `<path> <hash>  # why`,
// the hash being the first 16 hex of sha256 over the removed line's trimmed text. Any other removal,
// even in the same file, still blocks, and every new entry is itself a new-exception for a human
// (PROJECT 3 below). `node tools/floor-guard.mjs --hash-removed` prints the entries for this diff.
const { createHash } = await import('node:crypto');
const lineHash = (t) => createHash('sha256').update(t.trim()).digest('hex').slice(0, 16);
let accepted = new Set();
try {
  accepted = new Set((await import('node:fs')).readFileSync('.floor-accepted', 'utf8').split('\n')
    .map((x) => x.replace(/#.*/, '').trim()).filter(Boolean).map((x) => x.split(/\s+/).slice(0, 2).join(' ')));
} catch { /* optional file: nothing accepted */ }
for (const f of deleted) if (isTest(f)) flag('test-deleted', `${f} (file deleted)`);
for (const l of removed) {
  if (isTest(l.file) && !deleted.includes(l.file) && /\b(expect|assert|should)\b|\bok\(|\bcheck\(/.test(l.text)) {
    const key = `${l.oldPath} ${lineHash(l.text)}`;
    if (process.argv.includes('--hash-removed')) console.log(key + '  # ' + atBase(l));
    if (!accepted.has(key)) flag('assertion-removed', atBase(l));
  }
}

// PROJECT 1. A rule book changed with no dated entry (CLAUDE.md non-negotiables 12 and 16: "a
// rule-book value changes only with a dated _changes[] entry in its spec file"). A rule book is a
// specs/*rules*.json; any edit to it must add at least one line carrying a YYYY-MM-DD date.
const ruleBooks = new Set([...added, ...removed].map((l) => l.file).filter((f) => /^specs\/[^/]*rules[^/]*\.json$/.test(f)));
for (const f of ruleBooks) {
  if (deleted.includes(f)) { flag('rule-book-deleted', `${f} (file deleted)`); continue; }
  if (!added.some((l) => l.file === f && /\b20\d\d-\d\d-\d\d\b/.test(l.text))) {
    flag('rule-book-undated', `${f}: edited without a dated _changes[] entry`);
  }
}
// PROJECT 2. A suite dropped from the verify workflow's run list (a check switched off quietly).
const SUITE = /\bverify-[a-z0-9-]+\b/g;
const wf = (f) => f === '.github/workflows/verify.yml';
const listedNow = new Set(added.filter((l) => wf(l.file)).flatMap((l) => l.text.match(SUITE) ?? []));
for (const l of removed.filter((x) => wf(x.file))) {
  for (const s of l.text.match(SUITE) ?? []) if (!listedNow.has(s)) flag('suite-unlisted', `${s} removed at ${atBase(l)}`);
}
// PROJECT 3. A finding waved through: a new .gitleaksignore fingerprint, .constraintsignore path or .floor-accepted line, or any change
// to a gitleaks config (one can allowlist every path).
for (const l of added) if ((l.file === '.gitleaksignore' || l.file === '.constraintsignore' || l.file === '.floor-accepted') && l.text.trim() && !l.text.trim().startsWith('#')) flag('new-exception', at(l));

for (const f of new Set([...added, ...removed].map((l) => l.file))) if (/(^|\/)\.gitleaks\.toml$/.test(f)) flag('new-exception', `${f}: gitleaks config changed`);

// 1b/2c. A rule in CONSTRAINTS.md weakened or removed. A rule is a floor bullet or a table row,
// identified by the bullet's text before its first colon or by the row's first cell. Each number
// carries a direction read from the words around it: a minimum (>=, at least, must not fall) is
// loosened by going down, a maximum (<=, at most, under, must not grow) by going up. A number whose
// direction cannot be read is reported whenever it changes, because the guard cannot tell
// tightening from loosening and staying quiet is the wrong default. Numbers are paired within
// their direction (the first minimum with the first minimum, and so on), so a number added
// elsewhere in the text does not shift the pairing; a threshold with no counterpart after the
// edit was removed, and an added one tightens.
const ruleKey = (t) => {
  const s = t.trim();
  if (s.startsWith('|')) return s.split('|').map((c) => c.trim()).filter(Boolean)[0] ?? '';
  if (/^[-*] /.test(s)) return s.slice(2).split(':')[0].trim();
  return null; // prose, headings, dates: not a rule
};
const isException = (t) => /^\| *(W|E)\d+ *\|/.test(t.trim());
const MIN_BEFORE = /(>=|>|≥|at least|minimum|\bmin\b|no less than|not fall|not drop)\s*$/;
const MAX_BEFORE = /(<=|<|≤|at most|maximum|\bmax\b|no more than|under|below|not grow|not exceed)\s*$/;
const MIN_AFTER = /^\s*\S*\s*(?:\|\s*)?(or more|or higher|must not fall|must not drop)/;
const MAX_AFTER = /^\s*\S*\s*(?:\|\s*)?(or less|or lower|must not grow|must not exceed)/;
const thresholds = (t) => {
  const out = [], re = /\d+(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
    const dir = MIN_BEFORE.test(before) || MIN_AFTER.test(after) ? 'min'
      : MAX_BEFORE.test(before) || MAX_AFTER.test(after) ? 'max' : null;
    out.push({ n: Number(m[0]), dir });
  }
  return out;
};
const removedRules = removed.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
const addedRules = added.filter((l) => isConstraints(l.file) && ruleKey(l.text) !== null);
for (const r of removedRules) {
  const a = addedRules.find((x) => ruleKey(x.text) === ruleKey(r.text));
  if (!a) {
    if (!isException(r.text)) flag('rule-removed', atBase(r)); // dropping an exception tightens: silent
    continue;
  }
  const before = thresholds(r.text), after = thresholds(a.text);
  let verdict = null;
  for (const dir of ['min', 'max', null]) {
    const was = before.filter((x) => x.dir === dir), now = after.filter((x) => x.dir === dir);
    was.forEach((b, i) => {
      const n = now[i];
      if (verdict) return;
      if (!n) verdict = 'threshold-removed';
      else if (n.n === b.n) return;
      else if (dir === 'min' ? n.n < b.n : dir === 'max' ? n.n > b.n : true) {
        verdict = dir ? 'threshold-loosened' : 'threshold-changed';
      }
    });
  }
  if (verdict) flag(verdict, `${atBase(r)} -> ${at(a)}`);
}

// PROJECT: --json for tools/check.mjs, which decides what blocks the agent loop. Same exit codes.
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ base: mergeBase, findings }));
  process.exit(findings.length ? 1 : 0);
}
if (findings.length === 0) { console.log('floor-guard: clean'); process.exit(0); }
console.error('floor-guard: ' + findings.length + ' floor violation(s):');
for (const f of findings) console.error(`  [${f.rule}] ${f.where}`);
if (findings.some((f) => f.rule === 'rule-removed')) {
  console.error('\nA rule-removed finding can also mean the rule\'s label changed: rename a rule in one commit and change its thresholds in another.');
}
if (findings.some((f) => f.rule === 'threshold-removed')) {
  console.error('\nA threshold-removed finding can also mean a number gained or lost its direction words (">= 80%" becoming "80%", or the reverse): compare the two lines before assuming a threshold was deleted.');
}
console.error('\nEach is a move that lowers the bar. Fix the code, or route it through a tracked exception.');
process.exit(1);
