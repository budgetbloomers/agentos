#!/usr/bin/env node
/**
 * engine-match.mjs — is the tick running the engine the site is serving? (spec 082 M1)
 *
 * The tick republishes the digests Agent Analytics paints; VAS paints its own deployed engine. If the two engines differ the
 * floor sees two numbers for one thing (non-negotiable 12), and worse, a stale tick OVERWRITES a deploy's fresh figures.
 *
 *   fingerprintOf(dir, build)  — tools/engine-fingerprint.cjs (prepare-site writes it to site/engine.txt)
 *   engineGate({...})          — the tick's question after prepare-site: {ok:true} go · {ok:false} stop · {ok:null} no reading
 *   CLI: node tools/engine-match.mjs  — live / local / last tick side by side; exit 1 on any difference or a missing reading
 */
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
export const { ENGINE_FILES, fingerprintOf } = require('./engine-fingerprint.cjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** the production Pages site — the one the post-deploy smoke tests read; CBX_SITE overrides it (as in tools/ops-relay.mjs) */
export const LIVE_SITE = 'https://chatterbox-agentos.pages.dev';
/** named verify-* on purpose: worker/src/health.mjs raises (and clears) its critical verification-failed alert for those */
export const STEP = 'verify-engine-match';
const HEX64 = /^[0-9a-f]{64}$/;
const short = (f) => (f ? String(f).slice(0, 8) : '—');
/** a small text file → {text} or {text:'', error:<code>}; a missing file is an answer here, never a crash */
function readText(p) {
  try { return { text: fs.readFileSync(p, 'utf8').trim() }; } catch (e) { return { text: '', error: (e && e.code) || String(e) }; }
}

/** the fingerprint the live site serves: {fp} | {missing:true, why} (no file there) | {error} (could not ask) */
export async function readLive({ origin = LIVE_SITE, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  try {
    const r = await fetchImpl(origin.replace(/\/+$/, '') + '/engine.txt?x=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    const body = String(await r.text()).trim();
    if (r.ok && HEX64.test(body)) return { fp: body };
    /* Pages answers an unknown path with index.html and a 200, so a body that is not a fingerprint is "no file" too */
    return { missing: true, why: r.ok ? 'the live site answered /engine.txt with a page, not a fingerprint' : 'the live site answered /engine.txt with HTTP ' + r.status };
  } catch (e) { return { error: (e && e.message) || String(e) }; }
}

/**
 * The tick's gate. `armed` = the guard has read a live fingerprint before (a verify-engine-match stamp exists): from then on
 * a missing /engine.txt is a failure, not "not deployed yet". A network failure is never one — no opinion without a reading.
 */
export async function engineGate({ siteDir = path.join(ROOT, 'site'), origin = LIVE_SITE, fetchImpl = fetch, armed = false, runner = '' } = {}) {
  const lf = readText(path.join(siteDir, 'engine.txt')); const local = lf.text;
  if (!HEX64.test(local)) return { ok: false, local: null, live: null, note: 'site/engine.txt ' + (lf.error ? 'unreadable (' + lf.error + ')' : 'is not a fingerprint') + ' after prepare-site — the build did not finish; runner=' + runner };
  const live = await readLive({ origin, fetchImpl });
  if (live.error) return { ok: null, local, live: null, note: 'no reading — ' + live.error };
  if (live.missing) return armed
    ? { ok: false, local, live: null, note: live.why + ' (it served one before); local=' + short(local) + ' runner=' + runner }
    : { ok: null, local, live: null, note: 'no reading — ' + live.why + ' (no deploy carries it yet)' };
  const note = 'live=' + short(live.fp) + ' local=' + short(local) + ' runner=' + runner;
  return live.fp === local ? { ok: true, local, live: live.fp, note } : { ok: false, local, live: live.fp, note: 'engine differs from the live site: ' + note };
}

/* ------------------------------------------------------------------ CLI ---- */
async function main() {
  const siteDir = path.join(ROOT, 'site');
  const local = readText(path.join(siteDir, 'engine.txt')).text;
  const bt = readText(path.join(siteDir, 'build.txt'));
  const built = bt.error ? '' : fingerprintOf(siteDir, bt.text);   // no build.txt = no build to re-check; the local line says so
  const live = await readLive({ origin: process.env.CBX_SITE || LIVE_SITE });
  let tick = null, tickErr = '';
  try {
    const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, 'supabase.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]));
    const H = { apikey: env.SUPABASE_SECRET_KEY, Authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
    const row = (await (await fetch(env.SUPABASE_URL + '/rest/v1/rules?key=eq.kv:jobs-status&select=value', { headers: H })).json())[0];
    const v = (row && row.value) || {}; const doc = v.steps ? v : JSON.parse(v.data || '{}');
    tick = (doc.steps || {})[STEP] || null;
  } catch (e) { tickErr = (e && (e.code || e.message)) || String(e); }   // no supabase.env / no network: the line says why
  const tickLocal = tick && (/local=([0-9a-f]{8})/.exec(String(tick.note || '')) || [])[1];
  console.log('live       ' + (live.fp ? short(live.fp) : (live.why || live.error)));
  console.log('local      ' + (HEX64.test(local) ? short(local) : 'no site/engine.txt — run node tools/prepare-site.js') + (built && local && built !== local ? '  (site/ changed since it was built: ' + short(built) + ')' : ''));
  console.log('last tick  ' + (tick ? (tickLocal || '—') + '  ' + (tick.ok ? 'ok' : 'FAILED') + ' at ' + tick.ranAt + ' by ' + (tick.runner || '?') : (tickErr ? 'no reading — kv:jobs-status unread (' + tickErr + ')' : 'no reading (no verify-engine-match stamp yet)')));
  const same = live.fp && local === live.fp && (!built || built === local) && (!tickLocal || tickLocal === short(live.fp));
  console.log(same ? 'MATCH' + (tickLocal ? '' : ' (live = local; the tick has not reported yet)')
    : !live.fp ? 'NO LIVE READING — the tick runs unchecked until a deploy carries /engine.txt (or the site answers again)'
    : 'DIFFERENT — the tick refuses to publish until they agree');
  process.exitCode = same ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
