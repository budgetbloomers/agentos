#!/usr/bin/env node
/**
 * tools/railway/tick.mjs — the scheduled tick on Railway (2026-12-09: "I already have a railway plan so we can run it off
 * there so we dont need to run of this pc").
 *
 * Railway starts this container on a cron (railway.json, every 15 min) and expects it to EXIT. It:
 *   1. writes the git-ignored key files the tick's steps read (supabase.env, highlevel.env, qa-ops.env) from Railway's
 *      encrypted service variables — the same KEY=value lines the laptop holds; the values are never printed;
 *   2. runs `node tools/tick-local.mjs --primary` — THIS machine is the runner: every call in SAST working hours runs the
 *      full tick, and the referrals slots run every day; outside them it does one small read and exits;
 *   3. exits with the tick's code, so a failed tick shows as a failed run in Railway.
 *
 * The laptop's Task Scheduler tick stays as a FALLBACK with no change: it runs only when kv:jobs-status has been silent for
 * more than 20 minutes in working hours, so while Railway ticks the laptop does nothing.
 */
import fs from 'node:fs'; import path from 'node:path';
import { spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/* which variables make which file — names only; supabase.env is required, the other two are written only when complete */
export const ENV_FILES = {
  'supabase.env': { keys: ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_DB_URL'], required: true },
  'highlevel.env': { keys: ['HL_API_KEY', 'HL_LOCATION_ID'], required: false },   // referrals step
  'qa-ops.env': { keys: ['QA_SUPABASE_URL', 'QA_SUPABASE_SERVICE_KEY'], required: false },   // qa-sales-sync step (fails loudly without it)
};

/** env → { files: {name: text}, missing: [names of required variables absent], skipped: [optional files not written] }. Pure. */
export function envFilesFrom(env) {
  const files = {}, missing = [], skipped = [];
  for (const [name, spec] of Object.entries(ENV_FILES)) {
    const absent = spec.keys.filter((k) => !String(env[k] || '').trim());
    if (absent.length) { if (spec.required) missing.push(...absent); else skipped.push(name + ' (no ' + absent.join(', ') + ')'); continue; }
    files[name] = spec.keys.map((k) => k + '=' + String(env[k]).trim()).join('\n') + '\n';
  }
  return { files, missing, skipped };
}

async function main() {
  const { files, missing, skipped } = envFilesFrom(process.env);
  if (missing.length) { console.error('railway tick: REFUSING — the Railway service is missing ' + missing.join(', ') + ' (Variables tab).'); return 1; }
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(ROOT, name), text, { mode: 0o600 });
  if (skipped.length) console.log('railway tick: not written — ' + skipped.join('; '));
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'tick-local.mjs'), '--primary', ...process.argv.slice(2)],
      { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CBX_TICK_HOST: process.env.CBX_TICK_HOST || 'railway' } });
    child.on('error', (e) => { console.error('railway tick: could not start the tick — ' + e.message); resolve(1); });
    child.on('exit', (code, signal) => resolve(code == null ? (signal ? 1 : 0) : code));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
