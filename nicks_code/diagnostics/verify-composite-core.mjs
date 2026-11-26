#!/usr/bin/env node
/* verify-composite-core.mjs — the shared scoring function equals the arithmetic it replaced (Spec Kit 074).
 *
 *   node nicks_code/diagnostics/verify-composite-core.mjs
 *
 * On 2026-11-26 PULSE's compositeFor() handed its points → score → band step to CompositeCore.score so the VT card
 * could score through the SAME function ("remove gwp for the score and replace it with fitment"). LEGACY below is that
 * step exactly as it stood in nicks_code/index.html before the move. Thousands of random agents (measured, unmeasured,
 * zero targets, shown-not-scored conversion, penalties) must give a byte-identical result through both, and PULSE must
 * load the core and call it. A VAS agent's card cannot move because of this refactor.
 */
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)); const ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(import.meta.url);
const Core = require(path.join(ROOT, 'nicks_code', 'composite-core.js'));
const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs', 'composite_rules.json'), 'utf8'));
let pass = 0, fail = 0; const failures = [];
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; if (failures.length < 15) failures.push(n + (d ? ' — ' + d : '')); } };

function LEGACY(R, m, t, shownFor, shownNote, r2aPenalty, cxPoints) {
  const F = +R.floor || 0.5;
  let raw = 0, wsum = 0;
  const parts = R.drivers.map(def => {
    const v = m[def.k], tv = t[def.k];
    const measured = (v != null && tv != null && tv !== 0);
    const att = measured ? Math.max(0, Math.min(1, v / tv)) : null;
    const scaled = measured ? Math.max(0, Math.min(1, (att - F) / (1 - F))) : null;
    const pts = measured ? Math.round(scaled * def.w * 10) / 10 : 0;
    if (measured) { raw += pts; wsum += def.w; }
    return { k: def.k, w: def.w, value: v, target: tv, measured,
      shown: (!measured && shownFor[def.k] != null) ? Math.round(shownFor[def.k] * 10) / 10 : null,
      shownNote: (!measured && shownFor[def.k] != null) ? shownNote[def.k] : null,
      att: measured ? Math.round(att * 1000) / 10 : null, points: pts,
      available: measured ? Math.round(Math.max(0, def.w - pts) * 10) / 10 : 0,
      onTarget: measured ? v >= tv : false };
  });
  const score = Math.round(Math.min(100, wsum ? raw / wsum * 100 : 0) * 10) / 10;
  const penTotal = Math.min(+R.combinedCap || 15, (r2aPenalty || 0) + (cxPoints || 0));
  const adj = Math.round(Math.max(0, score - penTotal) * 10) / 10;
  const band = (R.bands.find(b => adj >= b.min) || R.bands[R.bands.length - 1]).label;
  const next = R.bands.slice().reverse().find(b => b.min > adj);
  const sorted = parts.slice().sort((x, y) => y.available - x.available);
  return { score, adj, band, floor: Math.round(F * 100),
    nextBand: next ? { label: next.label, pointsAway: Math.round((next.min - adj) * 10) / 10 } : null,
    penaltyTotal: penTotal, parts, weightScored: wsum,
    unmeasured: parts.filter(p => !p.measured).map(p => (R.drivers.find(d => d.k === p.k) || {}).label || p.k),
    onTarget: parts.filter(p => p.onTarget).length,
    weakest: sorted[0] ? { k: sorted[0].k, label: (R.drivers.find(d => d.k === sorted[0].k) || {}).label || sorted[0].k,
      available: sorted[0].available } : null };
}

let seed = 74; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pickVal = (tv) => pick([null, 0, tv * rnd(), tv * (0.4 + rnd() * 0.8), tv, tv * 2, -5]);
const keys = ['score', 'adj', 'band', 'floor', 'nextBand', 'penaltyTotal', 'parts', 'weightScored', 'unmeasured', 'onTarget', 'weakest'];
for (let i = 0; i < 5000; i++) {
  const m = {}, t = {};
  for (const d of R.drivers) { const tv = pick([null, 0, 100, 85, 99, 1500, 4.5, 12]); t[d.k] = tv; m[d.k] = tv == null ? pick([null, 50]) : pickVal(tv); }
  const shownFor = rnd() < 0.3 ? { conv: rnd() * 30 } : {}; const shownNote = { conv: 'note ' + i };
  const pen = pick([0, 0, 3, 7, 20, undefined]), cx = pick([0, 0, 5]);
  const want = LEGACY(R, m, t, shownFor, shownNote, pen, cx);
  const got = Core.score(R, m, t, { shownFor, shownNote, penalty: pen, cxPoints: cx });
  const pickK = (o) => JSON.stringify(Object.fromEntries(keys.map(k => [k, o[k]])));
  ok('case ' + i + ' identical', pickK(want) === pickK(got), pickK(got).slice(0, 160) + ' vs ' + pickK(want).slice(0, 160));
}
// a VT-shaped rule book (different drivers) scores through the same function
const RV = { ...R, drivers: [{ k: 'fitRate', w: 40, label: 'Fitment Rate' }, { k: 'targetAch', w: 20, label: 'Target Achievement' }] };
const v = Core.score(RV, { fitRate: 0.6, targetAch: null }, { fitRate: 0.6, targetAch: 100 }, {});
ok('VT drivers: fitment at target scores full, unmeasured renormalises', v.score === 100 && v.weightScored === 40 && v.unmeasured[0] === 'Target Achievement');

const html = fs.readFileSync(path.join(ROOT, 'nicks_code', 'index.html'), 'utf8');
const fn = html.slice(html.indexOf('function compositeFor'), html.indexOf('function compositeFor') + 12000);
/* line endings normalised (index.html is CRLF in git, composite-core.js LF): every other byte must match */
const coreSrc = fs.readFileSync(path.join(ROOT, 'nicks_code', 'composite-core.js'), 'utf8').replace(/\r\n/g, '\n');
const inl = html.replace(/\r\n/g, '\n').match(/<!-- COMPOSITE-CORE:BEGIN[\s\S]*?-->\n<script>\n([\s\S]*?)<\/script>\n<!-- COMPOSITE-CORE:END -->/);
ok('PULSE carries the core inline (COMPOSITE-CORE block)', !!inl);
ok('the inline core is byte-identical to composite-core.js', !!inl && inl[1] === coreSrc, 'copy nicks_code/composite-core.js into the COMPOSITE-CORE block');
ok('the inline core loads before the VT engine', html.indexOf('COMPOSITE-CORE:END') < html.indexOf('<script src="vt-engine.js"'));
ok('compositeFor calls CompositeCore.score', /CompositeCore\.score\(R,m,t,/.test(fn));
ok('compositeFor no longer carries its own points curve', !/const scaled=measured\?/.test(fn));

console.log('verify-composite-core  ' + pass + ' passed, ' + fail + ' failed');
failures.forEach(f => console.log('  FAIL ' + f));
process.exit(fail ? 1 : 0);
