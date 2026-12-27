// W1-H: replaying the targeted cases of tools/game-oracle/w1h_cases.py
// against the ports: src/test/game-dbg-check.js (forLeg) pointed at leg H's
// fixtures directory and spec (used by src/test/game-dbh.test.js and the
// leg-H mutation runs).
'use strict';
const path = require('path');
const G = require('./game-dbg-check.js');
const { spec } = require('./game-dbh-spec.js');
const J2 = require('../game/game-rules-groups.js');

const W1H = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1h');
const run = G.forLeg(W1H, spec);

// Known gaps: in the people table's type cases (00742a00-t) the records of
// types 10 and 11 end in NATIONAL_TEAM's deleting destructor 0078c8c0, not
// ported yet. Exactly these cases may stop there, and only with that error.
const GAPS = { '00742a00-t.cases': { 12: 0x0078c8c0, 13: 0x0078c8c0 } };
const notPorted = a => '0x' + a.toString(16).padStart(8, '0') + ' not ported';
const knownGap = (f, n, why) => !!(GAPS[f] && GAPS[f][n]) && why.length === 1 && why[0] === notPorted(GAPS[f][n]);
// game-dbg-check.js keeps the first 4 bad cases and counts the rest
// (calls - ok); the known gaps are taken out of both
function checkCases(file, register, opts = {}) {
  // (type 12 frees through 0071d2d0, in leg J2's file)
  const r = run(file, R => { R.register(J2.PORTS); register(R); }, opts);
  const f = path.basename(file);
  const gaps = r.bad.filter(b => knownGap(f, b.case, b.why));
  r.ok += gaps.length;
  r.bad = r.bad.filter(b => !gaps.includes(b));
  if (r.ok !== r.calls && !r.bad.length) r.bad.push({ why: [`${r.calls - r.ok} bad cases`] });
  return r;
}

module.exports = { checkCases, W1H, GAPS, knownGap };
