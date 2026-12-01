#!/usr/bin/env node
/**
 * PreToolUse / SessionStart(compact) — graph-first nudge (soft mode, never blocks).
 * Forwards the hook payload to `graphify hook-guard <mode>` when graphify is installed and the
 * graph exists; otherwise a silent no-op, so a machine without graphify (Nick's PC, a fresh cloud
 * container before the build finishes) is never slowed or broken. `graphify claude install`
 * wrote an absolute /usr/local/bin path, which only exists in one container — hence this wrapper.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const mode = process.argv[2] || 'read';
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!fs.existsSync(path.join(root, 'graphify-out', 'graph.json'))) process.exit(0);

let input = '';
try { input = fs.readFileSync(0, 'utf8'); } catch (e) { /* no payload: nothing to forward */ }
const r = spawnSync('graphify', ['hook-guard', mode], {
  input, encoding: 'utf8', cwd: root, timeout: 8000, // no shell: the hook payload is passed on stdin only
});
if (r.error || r.status === null) process.exit(0); // not installed / timed out: fail open
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
process.exit(0); // soft mode: a nudge, never a block (graphify's own exit status is not passed on)
