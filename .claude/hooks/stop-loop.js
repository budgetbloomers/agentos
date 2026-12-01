#!/usr/bin/env node
/**
 * Stop hook — the "self check → loop → agent improves itself" end of the harness.
 *
 *   one prompt → harness (CLAUDE.md, CONSTRAINTS.md, skills, hooks) → memory (brain/ + graphify)
 *   → SELF CHECK (this: `node tools/check.mjs task`) → LOOP (a block sends the agent back to fix
 *   it, at most MAX_LOOPS times in a row) → IMPROVES ITSELF (graph rebuilt, lessons re-reflected
 *   into brain/LESSONS.md, which the next session reads at start).
 *
 * Only runs the checks when the working tree changed since the last clean check — a question-only
 * turn costs nothing. Rules (CONSTRAINTS.md, CLAUDE.md) are never edited here: lessons are data,
 * rule changes are proposed to a human (brain/Decisions/).
 */
const { spawnSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_LOOPS = 3;
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
// Outside the work tree, so the agent being checked cannot edit its own verdict (keyed by repo path).
const STATE = path.join(require('os').tmpdir(), 'agentos-loop-' + crypto.createHash('sha1').update(root).digest('hex').slice(0, 12) + '.json');
const win = process.platform === 'win32';

let payload = {};
try { payload = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { /* run anyway */ }
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { /* first run */ }
const save = () => { try { fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); } catch (e) { /* best effort */ } };
// null on any failure (incl. a diff past maxBuffer): an unknown tree is never mistaken for a known one.
const git = (a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); } catch (e) { return null; } };

// Fingerprint of the work: the diff against the branch point + untracked files and their sizes.
const base = ['origin/main', 'main'].map((b) => (git(['merge-base', b, 'HEAD']) || '').trim()).find(Boolean) || 'HEAD';
// brain/LESSONS.md is the harness's own generated output, not work: it never counts as a change.
const GENERATED = 'brain/LESSONS.md';
const fingerprintNow = () => {
  const diff = git(['diff', base, '--', '.', ':(exclude)' + GENERATED]);
  const list = git(['ls-files', '--others', '--exclude-standard']);
  if (diff === null || list === null) return null; // cannot tell: check every time
  const untracked = list.split('\n').filter((f) => f && f !== GENERATED)
    .map((f) => { try { const s = fs.statSync(path.join(root, f)); return f + ':' + s.size + ':' + s.mtimeMs; } catch (e) { return f; } });
  return crypto.createHash('sha1').update(diff + untracked.join('\n')).digest('hex');
};
const fingerprint = fingerprintNow();
if (fingerprint && fingerprint === state.cleanFingerprint) process.exit(0); // nothing new since the last clean check
// A partial pass (a check could not run, or gitleaks is missing) is remembered WITH the tool situation it ran
// under: the same tree on the same machine is not re-checked every turn, and installing gitleaks re-checks it.
const toolsKey = 'gitleaks:' + !spawnSync('gitleaks', ['version'], { timeout: 8000 }).error + ':base:' + (base !== 'HEAD');
if (fingerprint && fingerprint + '|' + toolsKey === state.partialKey) process.exit(0);

// ---- SELF CHECK ----
const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check.mjs'), 'task', '--json'], { cwd: root, encoding: 'utf8', timeout: 150000 });
let v = null;
try { v = JSON.parse(r.stdout); } catch (e) { /* handled below */ }
if (!v) {
  console.log(JSON.stringify({ systemMessage: 'self-check could not run (tools/check.mjs): ' + String(r.stderr || r.error || '').slice(0, 300) }));
  process.exit(0);
}

// ---- LOOP ----
v.errors = v.errors || [];
if (v.blocks.length) {
  // Every blocked stop counts, changed or not — an agent that cannot fix it must not spin forever.
  state.loops = (state.loops || 0) + 1;
  save();
  if (state.loops <= MAX_LOOPS) {
    console.error(`SELF-CHECK FAILED (attempt ${state.loops}/${MAX_LOOPS}) — fix these before finishing; never weaken CONSTRAINTS.md, a test or a check to get green:\n`
      + v.blocks.map((b) => `  - ${b.check}: ${b.detail}`).join('\n')
      + (v.humans.length ? '\nNeeds a human (do not resolve yourself, tell the user):\n' + v.humans.map((h) => `  - ${h.detail}`).join('\n') : '')
      + '\nRe-run: node tools/check.mjs task');
    process.exit(2);
  }
  state.loops = 0; save();
  console.log(JSON.stringify({ systemMessage: `Self-check still failing after ${MAX_LOOPS} attempts — handing back to you:\n` + v.blocks.map((b) => `• ${b.check}: ${b.detail}`).join('\n') }));
  process.exit(0);
}
state.loops = 0;
// Clean = every required check ran and passed. A check that could not run (v.errors) or a skipped secret scan
// is a PARTIAL pass: shown to the person, never looped on, never remembered as clean.
const partial = v.errors.length > 0 || v.warns.some((w) => w.check === 'secrets');
if (partial) { state.partialKey = fingerprint ? fingerprint + '|' + toolsKey : null; delete state.cleanFingerprint; }
else { state.cleanFingerprint = fingerprint; delete state.partialKey; }
save();

// ---- IMPROVES ITSELF: refresh the brain (graph + lessons) in the background, so the turn ends now ----
const notes = [];
try {
  const child = require('child_process').spawn(process.execPath, [path.join(root, 'tools', 'brain-build.mjs')],
    { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
} catch (e) { notes.push('brain refresh could not start — run: npm run brain:update'); }

const tell = [
  ...v.errors.map((e) => '✖ could not run: ' + e.check + ': ' + e.detail),
  ...v.humans.map((h) => '⚑ needs a human: ' + h.detail),
  ...v.warns.map((w) => '⚠ ' + w.check + ': ' + w.detail),
  ...notes,
];
const summary = `self-check ${partial ? 'PARTIAL — not every check could run' : 'passed'} (${v.ran.length} checks, ${v.secs}s)` + (tell.length ? '\n' + tell.join('\n') : '');
console.log(JSON.stringify({ systemMessage: summary }));
process.exit(0);
