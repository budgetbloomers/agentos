#!/usr/bin/env node
/* SET A PASSWORD FOR NAMED ACCOUNTS (2026-09-18).
   Nick asks for a password by name ("change nicholas, aarav and barry to …"); this is the one
   tool that does it the way the app does: the Worker's own hashPassword() (pbkdf2h scheme,
   100k iterations) and the database's set_password() (migration-025), which flags the account
   off the default and drops every other session for it — so the new password is the only one
   that signs in from the next attempt.

     node tools/set-password.mjs --users nicholas,aarav,barry --password 'new-secret'
     node tools/set-password.mjs --users nicholas --password-env NEW_PASSWORD
     node tools/set-password.mjs --name charlotte --default          (2026-12-22)

   --default puts the account back on the START password (auth.mjs START_PASSWORD) through
   reset_password_to_default() (migration-026): password_is_default = true, lockout cleared,
   sessions dropped, and (migration-060) the Wimpy password forgotten — the same as a team
   leader's reset, NOT set_password, which would mark the start password as a chosen one.
   --name finds accounts by full name (case-insensitive, contains); more than one match
   lists them and changes nothing — then name the account with --users.

   Reads supabase.env (SUPABASE_URL, SUPABASE_SECRET_KEY). Prints one line per account and
   verifies each new hash against the password before writing it. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const { hashPassword, verifyPassword, START_PASSWORD } = await import(pathToFileURL(path.join(ROOT, 'worker', 'src', 'auth.mjs')).href);

const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
let users = String(arg('--users') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const byFullName = arg('--name');
const toDefault = args.includes('--default');
const password = toDefault ? START_PASSWORD : (arg('--password') ?? (arg('--password-env') ? process.env[arg('--password-env')] : null));
if ((!users.length && !byFullName) || !password || (toDefault && (arg('--password') || arg('--password-env')))) {
  console.error('usage: node tools/set-password.mjs (--users a,b,c | --name "full name") (--password X | --password-env VAR | --default)');
  process.exit(2);
}
if (password.length < 8) { console.error('refusing: password shorter than 8 characters'); process.exit(2); }

const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8').split(/\r?\n/)
  .filter((l) => l.includes('=')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const REST = env.SUPABASE_URL + '/rest/v1/';
const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };

if (byFullName) {
  const hits = await (await fetch(REST + 'app_users?select=username,full_name,role,active&full_name=ilike.' + encodeURIComponent('*' + byFullName + '*'), { headers: H })).json();
  if (!Array.isArray(hits)) { console.error('app_users read failed:', JSON.stringify(hits)); process.exit(1); }
  if (hits.length !== 1) {
    console.log(hits.length ? 'More than one account matches "' + byFullName + '" — nothing changed. Re-run with --users <username>:' : 'No account has a full name containing "' + byFullName + '".');
    for (const h of hits) console.log('  ' + String(h.username).padEnd(12) + String(h.full_name || '').padEnd(28) + h.role + (h.active ? '' : '  (inactive)'));
    process.exit(1);
  }
  users = [String(hits[0].username).toLowerCase()];
}

const rows = await (await fetch(REST + 'app_users?select=id,username,role,active&username=in.(' + users.map((u) => '"' + u + '"').join(',') + ')', { headers: H })).json();
if (!Array.isArray(rows)) { console.error('app_users read failed:', JSON.stringify(rows)); process.exit(1); }
const byName = Object.fromEntries(rows.map((r) => [r.username.toLowerCase(), r]));

let failed = 0;
for (const u of users) {
  const row = byName[u];
  if (!row) { console.log('  MISSING  ' + u + ' — no such account'); failed++; continue; }
  if (!row.active) { console.log('  INACTIVE ' + u + ' — set_password refuses inactive accounts'); failed++; continue; }
  const hash = await hashPassword(password);
  if (!(await verifyPassword(password, hash))) { console.log('  FAIL     ' + u + ' — hash does not verify'); failed++; continue; }
  const r = toDefault
    ? await fetch(REST + 'rpc/reset_password_to_default', { method: 'POST', headers: H, body: JSON.stringify({ p_user_id: row.id, p_default_hash: hash, p_actor: 'tools/set-password' }) })
    : await fetch(REST + 'rpc/set_password', { method: 'POST', headers: H, body: JSON.stringify({ p_user_id: row.id, p_new_hash: hash, p_keep_token: null, p_ip: 'tools/set-password' }) });
  const body = await r.text();
  if (!r.ok) { console.log('  FAIL     ' + u + ' — HTTP ' + r.status + ' ' + body.slice(0, 200)); failed++; continue; }
  let dropped = '?'; try { dropped = JSON.parse(body).sessions_dropped ?? '?'; } catch (e) { /* the function returns jsonb; anything else is still a success */ }
  console.log((toDefault ? '  reset    ' : '  set      ') + u.padEnd(12) + row.role.padEnd(18) + ' other sessions dropped: ' + dropped);
}
process.exit(failed ? 1 : 0);
