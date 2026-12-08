/* WIMPY GRANT — give an existing account the Wimpy app ('wimpy' in app_users.apps), by CB number or username.
 *
 * Every account is born with 'wimpy' (migration-037's trigger, plus its backfill), so an account without it is one that
 * lost it or predates the backfill. The Wimpy service refuses such an account at sign-in ("Your account cannot order from
 * Wimpy yet", wimpy-service/src/auth.mjs). This tool puts it back.
 *
 * It ONLY adds 'wimpy' to an account that exists and is active. It never creates an account and never reactivates one:
 * accounts follow the Agent List (non-negotiable 13) — a CB with no account is not on the list, and that is fixed on the
 * list, not here. Nothing else on the account changes.
 *
 *   node tools/wimpy-grant.mjs CB5 [CB12 dalwin …]       dry run against the live database (read-only GETs)
 *   node tools/wimpy-grant.mjs CB5 --apply               write it
 *   node tools/wimpy-grant.mjs CB5 --fixture <file.json> dry run against a fixture { app_users: […] }
 *
 * Needs supabase.env (SUPABASE_URL, SUPABASE_SECRET_KEY) at the repo root, like the other account tools. People are
 * printed by username and CB only. Guarded by nicks_code/diagnostics/verify-wimpy-grant.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const normCB = (v) => { const m = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^CB0*(\d+)$/); return m ? 'CB' + m[1] : ''; };

/** For each asked-for person, what to do. Pure: inputs are never mutated; a change carries a NEW apps array. */
export function planWimpy(users, asked) {
  const out = [];
  for (const raw of asked || []) {
    const cb = normCB(raw), name = String(raw || '').trim().toLowerCase();
    const hits = (users || []).filter((u) => (cb && (normCB(u.cb) === cb || normCB(u.username) === cb)) || (!cb && String(u.username || '').toLowerCase() === name));
    if (!hits.length) { out.push({ asked: raw, action: 'none', why: 'no account — ' + (cb || raw) + ' has no login. Accounts follow the Agent List: add them to the list (or ask for an account), then run this again if they still cannot order.' }); continue; }
    for (const u of hits) {
      const apps = Array.isArray(u.apps) ? u.apps : [];
      const who = { asked: raw, id: u.id, username: u.username, cb: normCB(u.cb) || null, role: u.role };
      if (u.active === false) out.push({ ...who, action: 'inactive', why: 'the account is inactive (off the Agent List) — not changed here' });
      else if (apps.includes('wimpy')) out.push({ ...who, action: 'has', why: 'already has Wimpy' });
      else out.push({ ...who, action: 'grant', nextApps: apps.concat('wimpy'), why: 'apps += wimpy' });
    }
  }
  return out;
}

function print(plan) {
  for (const p of plan) {
    const who = p.username ? p.username + (p.cb ? ' (' + p.cb + ')' : '') + ' · ' + p.role : String(p.asked);
    const mark = { grant: '+', has: '=', inactive: '!', none: '?' }[p.action];
    console.log('  ' + mark + ' ' + who + ' — ' + p.why);
  }
}

async function main(argv) {
  const APPLY = argv.includes('--apply'), fi = argv.indexOf('--fixture');
  const asked = argv.filter((a, i) => !a.startsWith('--') && !(fi !== -1 && i === fi + 1));
  if (!asked.length) { console.error('Usage: node tools/wimpy-grant.mjs <CB number or username> [...] [--apply]'); return 2; }
  if (APPLY && fi !== -1) { console.error('--apply never runs against a fixture.'); return 2; }
  let users, write = null;
  if (fi !== -1) {
    users = JSON.parse(fs.readFileSync(path.resolve(argv[fi + 1] || ''), 'utf8')).app_users || [];
    console.log('DRY RUN against fixture ' + argv[fi + 1] + '\n');
  } else {
    const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8')
      .split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]));
    const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
    const r = await fetch(env.SUPABASE_URL + '/rest/v1/app_users?select=id,username,role,apps,cb,active', { headers: H });
    if (!r.ok) throw new Error('app_users → ' + r.status);
    users = await r.json();
    /* compare-and-set on the apps we read: a concurrent edit to this account's apps makes the PATCH match nothing */
    write = async (p, before) => { const q = 'app_users?id=eq.' + encodeURIComponent(p.id) + (before == null ? '&apps=is.null'
        : '&apps=eq.' + encodeURIComponent('{' + before.map((a) => '"' + a + '"').join(',') + '}'));
      const w = await fetch(env.SUPABASE_URL + '/rest/v1/' + q, { method: 'PATCH', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify({ apps: p.nextApps }) });
      if (!w.ok) return 'FAILED ' + w.status; const rows = await w.json(); return rows.length ? 'granted' : 'NOT written — the account changed since it was read; run again'; };
    console.log((APPLY ? 'APPLY' : 'DRY RUN') + ' against the live database\n');
  }
  const plan = planWimpy(users, asked);
  print(plan);
  const todo = plan.filter((p) => p.action === 'grant');
  if (!APPLY) { console.log('\n' + todo.length + ' account(s) to grant. Dry run — nothing written. Add --apply to write.'); return plan.some((p) => p.action === 'none') ? 1 : 0; }
  let bad = 0;
  for (const p of todo) { const before = (users.find((u) => u.id === p.id) || {}).apps;  const s = await write(p, before); console.log('  ' + p.username + ': ' + s); if (s !== 'granted') bad++; }
  return bad || plan.some((p) => p.action === 'none') ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e.message); process.exit(1); });
}
