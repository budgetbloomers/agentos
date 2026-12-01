#!/usr/bin/env node
// brain-build.mjs — rebuild the graphify brain: inline scripts out of the HTML apps, then the
// AST graph (no LLM, ~20 s cold / ~6 s warm), then lessons from brain/graph-memory/.
// `npm run brain:update`. Exit 2 if graphify is not installed (never a silent pass).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// No shell anywhere: a pip-installed graphify is graphify.exe on Windows, found on PATH without one.
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
if (spawnSync('graphify', ['--help'], { stdio: 'ignore' }).error) {
  console.error('brain-build: graphify not installed — pip install "graphifyy[sql]"'); process.exit(2);
}
if (run(process.execPath, [join(root, 'tools', 'brain-extract.mjs')]).status !== 0) process.exit(1);
if (run('graphify', ['update', '.']).status !== 0) process.exit(1);
const mem = join(root, 'brain', 'graph-memory');
if (existsSync(mem) && readdirSync(mem).some((f) => f.endsWith('.md'))) {
  run('graphify', ['reflect', '--memory-dir', 'brain/graph-memory', '--out', 'brain/LESSONS.md', '--graph', 'graphify-out/graph.json']);
}
