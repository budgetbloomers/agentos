#!/usr/bin/env node
/**
 * verify-railway-tick.mjs — the scheduled tick on Railway (2026-12-09: "I already have a railway plan so we can run it off
 * there so we dont need to run of this pc"). No network, no Docker: proves the pieces that decide whether the container
 * can run the tick and whether a key can leak.
 *   K  tools/railway/tick.mjs envFilesFrom: the same KEY=value files the laptop holds; supabase.env required, the others only
 *      when complete; a blank is absent
 *   I  the image: every *.env and node_modules kept out (.dockerignore); the Playwright tag equals the lockfile's version
 *   S  railway.json: Dockerfile build, every 15 min, never restarted (a cron job must exit)
 *   T  tick-local: the runner names itself from CBX_TICK_HOST; the once-a-day VT proofs also read the shared record
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); } };
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const { envFilesFrom, ENV_FILES } = await import(pathToFileURL(path.join(ROOT, 'tools', 'railway', 'tick.mjs')).href);

console.log('K · key files from Railway variables');
{
  const all = { SUPABASE_URL: 'https://x.example', SUPABASE_SECRET_KEY: ' sk_test_1 ', SUPABASE_DB_URL: 'postgres://u@h/db',
    HL_API_KEY: 'hl1', HL_LOCATION_ID: 'loc1', QA_SUPABASE_URL: 'https://qa.example', QA_SUPABASE_SERVICE_KEY: 'qa1' };
  const r = envFilesFrom(all);
  ok('all seven variables → the three files', Object.keys(r.files).sort().join(',') === 'highlevel.env,qa-ops.env,supabase.env', Object.keys(r.files).join(','));
  ok('supabase.env is KEY=value lines, trimmed, newline-ended', r.files['supabase.env'] === 'SUPABASE_URL=https://x.example\nSUPABASE_SECRET_KEY=sk_test_1\nSUPABASE_DB_URL=postgres://u@h/db\n', JSON.stringify(r.files['supabase.env']));
  ok('nothing missing, nothing skipped', !r.missing.length && !r.skipped.length);
  const noSb = envFilesFrom({ ...all, SUPABASE_SECRET_KEY: '   ' });
  ok('a blank required key is MISSING (the tick refuses), and supabase.env is not written', noSb.missing.join() === 'SUPABASE_SECRET_KEY' && !noSb.files['supabase.env'], JSON.stringify(noSb.missing));
  const noQa = envFilesFrom({ SUPABASE_URL: 'u', SUPABASE_SECRET_KEY: 'k', SUPABASE_DB_URL: 'd', HL_API_KEY: 'hl-secret-value' });
  ok('half a HighLevel pair is skipped, never a half file', !noQa.files['highlevel.env'] && noQa.skipped.some((s) => /highlevel\.env \(no HL_LOCATION_ID\)/.test(s)), JSON.stringify(noQa.skipped));
  ok('no QA keys → qa-ops.env skipped (that step then FAILS loudly, as on the laptop)', !noQa.files['qa-ops.env'] && noQa.skipped.some((s) => /^qa-ops\.env/.test(s)));
  ok('the skip notes name variables, never values', !JSON.stringify(noQa.skipped).includes('hl-secret-value'), JSON.stringify(noQa.skipped));
  /* the names match what the tick's steps read on the laptop (supabase.env / highlevel.env / qa-ops.env) */
  ok('every file the tick reads is covered', ['supabase.env', 'highlevel.env', 'qa-ops.env'].every((f) => ENV_FILES[f]));
}

console.log('I · the image');
{
  const ign = read('.dockerignore').split(/\r?\n/).map((l) => l.trim());
  ok('.dockerignore keeps every *.env out', ign.includes('**/*.env') && ign.includes('**/.env') && ign.includes('**/.env.*'));
  ok('.dockerignore keeps node_modules, .git, reports and local data out', ['**/node_modules', '.git', 'reports', 'backups', 'uploads'].every((x) => ign.includes(x)));
  const df = read('tools/railway/Dockerfile');
  const lock = JSON.parse(read('nicks_code/diagnostics/package-lock.json'));
  const pw = lock.packages['node_modules/playwright'].version;
  const tag = (/FROM mcr\.microsoft\.com\/playwright:v([\d.]+)-/.exec(df) || [])[1];
  ok('the Playwright image tag equals the lockfile (' + pw + ')', tag === pw, 'image ' + tag);
  ok('npm ci keeps the devDependencies (every package is one)', /npm ci --include=dev/.test(df));
  ok('the container runs tools/railway/tick.mjs', /CMD \["node", "tools\/railway\/tick\.mjs"\]/.test(df));
  ok('no key is ever written into the image (no ENV/ARG with a key name)', !/^(ENV|ARG)\s+.*(KEY|SECRET|DB_URL)/im.test(df));
}

console.log('S · the schedule');
{
  /* Railway's Infrastructure as Code (.railway/railway.ts) — Config as Code (railway.json) stopped being read 2026-12-01 */
  const rt = read('.railway/railway.ts');
  ok('no railway.json left to compete with it', !fs.existsSync(path.join(ROOT, 'railway.json')));
  ok('built from the Dockerfile', /builder:\s*"DOCKERFILE"/.test(rt) && /dockerfilePath:\s*"tools\/railway\/Dockerfile"/.test(rt));
  ok('every 15 minutes (the tick gates working hours and the referrals slots itself)', /cronSchedule:\s*"\*\/15 \* \* \* \*"/.test(rt));
  ok('never restarted — a cron run must end', /restartPolicyType:\s*"NEVER"/.test(rt));
  ok('the file never owns the keys (variables.managed false), so an apply cannot wipe them', /variables:\s*\{\s*managed:\s*false\s*\}/.test(rt));
  ok('no key value in the file', !/(SUPABASE|HL_|QA_)[A-Z_]*\s*[:=]/.test(rt));
}

console.log('T · tick-local on a server');
{
  const t = read('tools/tick-local.mjs');
  ok('the runner names itself from CBX_TICK_HOST, else local:<host>', /const HOST = process\.env\.CBX_TICK_HOST \|\| \('local:' \+ os\.hostname\(\)\)/.test(t));
  ok('the once-a-day VT proofs also read verify-vt from kv:jobs-status (an empty container disk)', /\['verify-vt'\][\s\S]{0,120}ranAt/.test(t));
  const rt = read('tools/railway/tick.mjs');
  ok('Railway runs the tick in --primary mode', /'--primary'/.test(rt));
  ok('the wrapper never prints a value: only names in its messages', !/console\.(log|error)\([^)]*(text|env\[)/.test(rt));
}

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exitCode = fail ? 1 : 0;
