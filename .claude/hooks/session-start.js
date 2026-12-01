#!/usr/bin/env node
/**
 * SessionStart hook — makes the TCB-KB-V3 "always-on" layer literally always on.
 * Whatever this prints lands in Claude's context at the start of every session.
 */
const fs = require('fs');
const path = require('path');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const bootstrap = path.join(root, 'chatterbox-kb', 'data', 'modules', '01_BOOTSTRAP_ALWAYS_ON.yaml');
const kbState = path.join(root, 'chatterbox-kb', 'context', 'kb-state.md');

try {
  const boot = fs.readFileSync(bootstrap, 'utf8');
  console.log('## Chatterbox always-on context (TCB-KB-V3 bootstrap)\n');
  console.log('```yaml\n' + boot.trim() + '\n```');
} catch (e) {
  console.log('[session-start hook] Bootstrap module not found at ' + bootstrap + ' — KB always-on layer NOT loaded.');
}

// Brain vault hot-cache — the LLM-wiki "state of play", read every session.
try {
  const hot = fs.readFileSync(path.join(root, 'brain', 'hot.md'), 'utf8');
  console.log('\n## Brain hot-cache (brain/hot.md)\n');
  console.log(hot.trim());
} catch (e) { /* brain vault optional */ }

// Surface any session-ingested overrides so stale pack facts are never used blindly.
try {
  const state = fs.readFileSync(kbState, 'utf8');
  const empty = /Nothing recorded yet/.test(state) ||
    /\[None recorded\][\s\S]*\[None recorded\][\s\S]*\[None recorded\][\s\S]*\[None recorded\]/.test(state);
  const hasEntries = !empty;
  if (hasEntries) {
    console.log('\n## KB state overlay has recorded entries — check chatterbox-kb/context/kb-state.md before quoting pack facts.');
  }
} catch (e) { /* overlay optional */ }

// ---- Harness: the bar and the brain (CONSTRAINTS.md; graphify over brain/ + code) ----
try {
  fs.accessSync(path.join(root, 'CONSTRAINTS.md'));
  console.log('\n## Harness: read CONSTRAINTS.md before writing code; never weaken it to make a change pass. The Stop hook runs `node tools/check.mjs task` and sends you back on a block.');
} catch (e) { console.log('\n[session-start] CONSTRAINTS.md missing — the quality bar has no record.'); }

// Lessons the agent taught itself (graphify reflect over brain/graph-memory/), shortest form.
try {
  const lessons = fs.readFileSync(path.join(root, 'brain', 'LESSONS.md'), 'utf8')
    .split('\n').filter((l) => /^- /.test(l)).slice(0, 12);
  if (lessons.length) console.log('\n## Brain lessons (brain/LESSONS.md — verify before relying)\n' + lessons.join('\n'));
} catch (e) { /* no lessons yet */ }

// The graph is git-ignored (rebuildable in ~20 s, AST only, no LLM). Build it in the background
// when missing so a fresh container gets a brain without delaying the session.
try {
  const { spawnSync, spawn } = require('child_process');
  const win = process.platform === 'win32';
  const hasGraphify = !spawnSync('graphify', ['--help'], { timeout: 8000 }).error;
  const hasGraph = fs.existsSync(path.join(root, 'graphify-out', 'graph.json'));
  if (!hasGraphify) {
    console.log('\n[brain] graphify is not installed — graph-first lookups unavailable. Install: pip install "graphifyy[sql]" then npm run brain:update');
  } else if (!hasGraph) {
    const child = spawn(process.execPath, [path.join(root, 'tools', 'brain-build.mjs')], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    console.log('\n[brain] graph missing — building it in the background (npm run brain:update). Query it with `graphify query "<question>"` once graphify-out/graph.json exists.');
  } else {
    console.log('\n[brain] graph ready: `graphify query|explain|path|section` before grep or reading big files (CLAUDE.md "Brain").');
  }
} catch (e) { /* never break session start */ }
