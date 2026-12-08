#!/usr/bin/env node
/* verify-wimpy-grant.mjs — tools/wimpy-grant.mjs only ever ADDS 'wimpy' to an existing, active account.
 * Fictional accounts only. Run: node nicks_code/diagnostics/verify-wimpy-grant.mjs */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { planWimpy, normCB } = await import(pathToFileURL(path.join(ROOT, 'tools', 'wimpy-grant.mjs')).href);
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };

const USERS = [
  { id: 1, username: 'cb9105', cb: 'CB9105', role: 'agent', apps: ['agent'], active: true },
  { id: 2, username: 'cb9106', cb: 'CB9106', role: 'agent', apps: ['agent', 'wimpy'], active: true },
  { id: 3, username: 'cb9107', cb: 'CB9107', role: 'agent', apps: ['agent'], active: false },
  { id: 4, username: 'mgrtest', cb: null, role: 'campaign_manager', apps: null, active: true }
];
const frozen = JSON.stringify(USERS);
const one = (asked) => planWimpy(USERS, [asked]);

ok('CB numbers normalise (CB-05, cb 5, CB5)', ['CB-05', 'cb 5', 'CB5'].every((x) => normCB(x) === 'CB5'));
{ const p = one('cb-9105'); ok('an active account without Wimpy is granted, nothing else changes', p.length === 1 && p[0].action === 'grant' && JSON.stringify(p[0].nextApps) === '["agent","wimpy"]', p); }
{ const p = one('CB9106'); ok('an account that has Wimpy is left alone', p.length === 1 && p[0].action === 'has' && !p[0].nextApps, p); }
{ const p = one('CB9107'); ok('an INACTIVE account is never reactivated or changed', p.length === 1 && p[0].action === 'inactive' && !p[0].nextApps, p); }
{ const p = one('CB9199'); ok('no account: nothing is created, and the reason names the Agent List', p.length === 1 && p[0].action === 'none' && /Agent List/.test(p[0].why) && !p[0].nextApps, p); }
{ const p = one('MgrTest'); ok('a username works too, and a null apps list becomes ["wimpy"]', p.length === 1 && p[0].action === 'grant' && JSON.stringify(p[0].nextApps) === '["wimpy"]', p); }
ok('the inputs are never mutated', JSON.stringify(USERS) === frozen);

console.log(`\n==== ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
