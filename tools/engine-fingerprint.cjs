/**
 * engine-fingerprint.cjs — ONE value for "which engine is this site/" (spec 082 M1, R1).
 * CommonJS so tools/prepare-site.js (CommonJS) can call it synchronously; tools/engine-match.mjs re-exports it.
 *
 * SHA-256 over the files the site serves that carry code: the four app shells prepare-site writes and the served files git
 * tracks in site/. The build stamp (CBX_BUILD='<id>', new on every run) is blanked and CRLF is read as LF, so the SAME
 * source always gives the SAME fingerprint on any machine, and any change to what is served changes it. A missing file is
 * hashed as missing, never skipped. Anything else in site/ (a leftover from an old build) is not the engine and is ignored.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENGINE_FILES = Object.freeze([
  'index.html', 'pulse/index.html', 'agent/index.html', 'agent-preview/index.html',
  '_headers', '_redirects', 'ask-widget.js', 'auth-gate.js', 'xlsx.full.min.js',
]);

function fingerprintOf(dir, build) {
  const h = crypto.createHash('sha256');
  const stamp = build ? "CBX_BUILD='" + build + "'" : null;
  for (const rel of [...ENGINE_FILES].sort()) {
    const p = path.join(dir, rel);
    let body = '\u0000missing\u0000';
    if (fs.existsSync(p)) {
      body = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
      if (stamp) body = body.split(stamp).join("CBX_BUILD=''");
    }
    h.update(rel + '\u0000' + body.length + '\u0000' + body + '\u0000');
  }
  return h.digest('hex');
}

module.exports = { ENGINE_FILES, fingerprintOf };
