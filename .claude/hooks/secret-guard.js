#!/usr/bin/env node
/**
 * PostToolUse (Edit|Write) — secrets in the edit loop (CONSTRAINTS.md floor, "No secrets in source").
 * Runs gitleaks on the ONE file just written, values redacted. Exit 2 feeds the finding back so the
 * agent removes it at once. No gitleaks on this machine → one warning line, never a block.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

let payload = {};
try { payload = JSON.parse(fs.readFileSync(0, 'utf8')); } catch (e) { process.exit(0); }
const fp = (payload.tool_input && (payload.tool_input.file_path || payload.tool_input.filePath)) || '';
if (!fp || !fs.existsSync(fp)) process.exit(0);
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const rel = path.relative(root, fp);
if (rel.startsWith('..')) process.exit(0); // outside the repo (scratchpad etc.)
// No shell is used below, but a path with shell metacharacters or quotes cannot be scanned safely on every
// platform: say so (exit 2 shows it to the agent) rather than skip the scan in silence.
if (/[&|<>^%"\r\n]/.test(rel)) { console.error(`[secret-guard] ${rel}: unusual characters in the path — rename the file; it was NOT scanned for secrets.`); process.exit(2); }

const r = spawnSync('gitleaks', ['dir', rel, '--redact', '--no-banner', '--exit-code', '1',
  '--report-format', 'json', '--report-path', '-', '--log-level', 'error',
  ...(fs.existsSync(path.join(root, '.gitleaksignore')) ? ['--gitleaks-ignore-path', path.join(root, '.gitleaksignore')] : [])],
  { encoding: 'utf8', cwd: root, timeout: 10000 }); // no shell: arguments go straight to gitleaks
if (r.error) { console.log('[secret-guard] gitleaks not installed — this edit was NOT scanned for secrets.'); process.exit(0); }
if (r.status !== 0 && r.status !== 1) { console.log(`[secret-guard] gitleaks could not scan ${rel} — this edit was NOT scanned for secrets.`); process.exit(0); }
if (r.status !== 1) process.exit(0);
let hits = [];
try { hits = JSON.parse(r.stdout); } catch (e) { /* generic message below */ }
const where = hits.length ? hits.map((h) => `${h.RuleID} at ${rel}:${h.StartLine}`).join('; ') : rel;
console.error(`SECRET in source (value redacted): ${where}. Remove it — secrets live in Worker secrets / git-ignored env files (CLAUDE.md, CONSTRAINTS.md floor). If it is a deliberate test fake, build it at runtime ('sb_secret_' + 'x'.repeat(n)) rather than adding a .gitleaksignore line.`);
process.exit(2);
