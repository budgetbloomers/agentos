/* COMPOSITE CORE — the one place a rating's points, score and band are computed (Spec Kit 074).
 *
 * The owner, 26 Nov 2026: VT agents' score "must be the same as the agent from vas analytics", with GWP replaced by
 * fitment. The two ratings measure different things, but they must SCORE the same way: the same 50 % floor, the same
 * points curve, the same renormalisation over the drivers that could be measured, the same deduction cap and the same
 * bands. So the arithmetic lives here, once, and both callers use it:
 *   · PULSE  compositeFor()      → the VAS agent card   (nicks_code/index.html)
 *   · VTEngine vtComposite()     → the VT agent card    (nicks_code/vt-engine.js)
 * It was lifted verbatim out of compositeFor (2026-11-26); verify-composite-core.mjs proves the VAS cards are unchanged.
 *
 * Pure: no DOM, no clock, no globals read. Loads as window.CompositeCore (PULSE, data-inline) or via require().
 *
 *   CompositeCore.score(rules, measures, targets, opts) → { parts, score, adj, band, nextBand, floor, weightScored,
 *                                                           penaltyTotal, unmeasured, onTarget, weakest }
 *     rules     { drivers:[{k,w,label}], floor, bands:[{label,min}], combinedCap }
 *     measures  { <driver k>: value | null }        null = not measured (renormalised away, never a zero)
 *     targets   { <driver k>: target | null }       null or 0 = no target on file (also not measured)
 *     opts      { shownFor:{k:v}, shownNote:{k:words}, penalty, cxPoints }
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.CompositeCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

function score(R, m, t, opts) {
  opts = opts || {};
  var F = +R.floor || 0.5, shownFor = opts.shownFor || {}, shownNote = opts.shownNote || {};
  var raw = 0, wsum = 0;
  /* NO WORKED SESSION IS NOT A ZERO: a driver with no value or no target is unmeasured, and the measured ones
     renormalise — an empty file never reads 0 out of 100 and "Needs support". */
  var parts = R.drivers.map(function (def) {
    var v = m[def.k], tv = t[def.k];
    var measured = (v != null && tv != null && tv !== 0);
    var att = measured ? Math.max(0, Math.min(1, v / tv)) : null;
    var scaled = measured ? Math.max(0, Math.min(1, (att - F) / (1 - F))) : null;
    var pts = measured ? Math.round(scaled * def.w * 10) / 10 : 0;
    if (measured) { raw += pts; wsum += def.w; }
    return { k: def.k, w: def.w, value: v, target: tv, measured: measured,
      shown: (!measured && shownFor[def.k] != null) ? Math.round(shownFor[def.k] * 10) / 10 : null,
      shownNote: (!measured && shownFor[def.k] != null) ? shownNote[def.k] : null,
      att: measured ? Math.round(att * 1000) / 10 : null, points: pts,
      available: measured ? Math.round(Math.max(0, def.w - pts) * 10) / 10 : 0,
      onTarget: measured ? v >= tv : false };
  });
  var sc = Math.round(Math.min(100, wsum ? raw / wsum * 100 : 0) * 10) / 10;
  var penTotal = Math.min(+R.combinedCap || 15, (+opts.penalty || 0) + (+opts.cxPoints || 0));
  var adj = Math.round(Math.max(0, sc - penTotal) * 10) / 10;
  var band = (R.bands.filter(function (b) { return adj >= b.min; })[0] || R.bands[R.bands.length - 1]).label;
  var next = R.bands.slice().reverse().filter(function (b) { return b.min > adj; })[0];
  var sorted = parts.slice().sort(function (x, y) { return y.available - x.available; });
  var labelOf = function (k) { var d = R.drivers.filter(function (x) { return x.k === k; })[0]; return (d && d.label) || k; };
  return { parts: parts, score: sc, adj: adj, band: band, floor: Math.round(F * 100),
    nextBand: next ? { label: next.label, pointsAway: Math.round((next.min - adj) * 10) / 10 } : null,
    weightScored: wsum, penaltyTotal: penTotal,
    unmeasured: parts.filter(function (p) { return !p.measured; }).map(function (p) { return labelOf(p.k); }),
    onTarget: parts.filter(function (p) { return p.onTarget; }).length,
    weakest: sorted[0] ? { k: sorted[0].k, label: labelOf(sorted[0].k), available: sorted[0].available } : null };
}

return { score: score };
});
