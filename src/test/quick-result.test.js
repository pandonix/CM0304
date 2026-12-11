// P7-Q: the quick result (MATCH +8, 008ddcf0 and its 16 helpers;
// docs/quick-result.md) against the original run in Unicorn.
//
// Every copy/quick/<key>/ written by tools/match-oracle/quick_oracle.py
// holds a kick-off world (kick.json.gz, before MATCH::start(0, 1)) and the
// original's changes after start and after the driver (orig.json.gz). The
// port must leave the heap (to its end), the globals and the stand-in area
// byte for byte as the original did, after the same draws. QUICK_ONLY=<key
// prefix> narrows the run; QUICK_MAX=<n> caps it. Skipped when copy/quick
// is absent (the data is not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const MW = require('../io/match-world.js');
const QRun = require('../io/quick-run.js');

const DIR = path.join(__dirname, '..', '..', 'copy', 'quick');

function keys() {
  if (!fs.existsSync(DIR)) return [];
  let ks = fs.readdirSync(DIR).filter(k => fs.existsSync(path.join(DIR, k, 'orig.json.gz'))).sort();
  if (process.env.QUICK_ONLY) ks = ks.filter(k => k.startsWith(process.env.QUICK_ONLY));
  if (process.env.QUICK_MAX) ks = ks.slice(0, Number(process.env.QUICK_MAX));
  return ks;
}

test('quick result: whole state equals the original', { skip: keys().length === 0 && 'no copy/quick' }, () => {
  const bad = [];
  let n = 0;
  for (const k of keys()) {
    const kick = MW.readDoc(path.join(DIR, k, 'kick.json.gz'));
    const orig = MW.readDoc(path.join(DIR, k, 'orig.json.gz'));
    const r = QRun.compareQuick(kick, orig, { cap: 4 });
    n++;
    if (!r.ok) bad.push(`${k}: ${r.error || ''} ${JSON.stringify(r.stages)} ${r.resultDiff || ''}`.slice(0, 600));
  }
  assert.deepStrictEqual(bad, [], `${bad.length} of ${n} differ`);
});

// P7-Q2: the per-function cases of tools/match-oracle/groups_p7q.py
// (copy/quick-fx/<group>.json.gz): each case goes back to the port's state
// after start (or after the driver) of its kick world, writes its inputs,
// calls one function and must change memory and return as the original did.
const FX = path.join(__dirname, '..', '..', 'copy', 'quick-fx');
const fxFiles = fs.existsSync(FX) ? fs.readdirSync(FX).filter(f => f.endsWith('.json.gz')).sort() : [];
const { PORTS: P7Q } = require('./ports-p7q.js');
for (const f of fxFiles) {
  test(`quick result cases: ${f}`, () => {
    const doc = MW.readDoc(path.join(FX, f));
    const r = QRun.compareCases(doc, { ports: P7Q, dir: DIR });
    assert.ok(r.cases > 0);
    assert.deepStrictEqual(r.bad.slice(0, 5), [], `${r.bad.length} of ${r.cases} differ`);
  });
}
