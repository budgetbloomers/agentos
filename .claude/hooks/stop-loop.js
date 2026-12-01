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
const git = (a) => { try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); } catch (e) { return ''; } };

// Fingerprint of the work: the diff against the branch point + untracked files and their sizes.
const base = ['origin/main', 'main'].map((b) => git(['merge-base', b, 'HEAD']).trim()).find(Boolean) || 'HEAD';
const fingerprintNow = () => {
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
    .map((f) => { try { const s = fs.statSync(path.join(root, f)); return f + ':' + s.size + ':' + s.mtimeMs; } catch (e) { return f; } });
  return crypto.createHash('sha1').update(git(['diff', base]) + untracked.join('\n')).digest('hex');
};
const fingerprint = fingerprintNow();
if (fingerprint === state.cleanFingerprint) process.exit(0); // nothing new since the last clean check

// ---- SELF CHECK ----
const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check.mjs'), 'task', '--json'], { cwd: root, encoding: 'utf8', timeout: 150000 });
let v = null;
try { v = JSON.parse(r.stdout); } catch (e) { /* handled below */ }
if (!v) {
  console.log(JSON.stringify({ systemMessage: 'self-check could not run (tools/check.mjs): ' + String(r.stderr || r.error || '').slice(0, 300) }));
  process.exit(0);
}

// ---- LOOP ----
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
// A pass with the secret scan skipped (gitleaks missing) is not clean: do not remember it, so the tree is
// checked again once gitleaks is installed.
const secretsSkipped = v.warns.some((w) => w.check === 'secrets');
if (!secretsSkipped) state.cleanFingerprint = fingerprint;
save();

// ---- IMPROVES ITSELF: refresh the brain (graph + lessons) ----
const notes = [];
const b = spawnSync(process.execPath, [path.join(root, 'tools', 'brain-build.mjs')], { cwd: root, encoding: 'utf8', timeout: 60000 }); // 150 s check + 60 s brain < the hook's 240 s
if (b.status === 2) notes.push('graphify not installed — brain not refreshed (pip install "graphifyy[sql]")');
else if (b.status !== 0) notes.push('brain rebuild failed — run: npm run brain:update');

// The refresh may rewrite brain/LESSONS.md; that is the harness's own output, not new work, so the
// clean fingerprint is taken AFTER it — otherwise every refresh would trigger another check.
if (!secretsSkipped) state.cleanFingerprint = fingerprintNow();
save();

const tell = [
  ...v.humans.map((h) => '⚑ needs a human: ' + h.detail),
  ...v.warns.map((w) => '⚠ ' + w.check + ': ' + w.detail),
  ...notes,
];
const summary = `self-check passed (${v.ran.length} checks, ${v.secs}s)` + (tell.length ? '\n' + tell.join('\n') : '');
console.log(JSON.stringify({ systemMessage: summary }));
process.exit(0);
