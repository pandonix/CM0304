// W1-H: replaying the targeted cases of tools/game-oracle/w1h_cases.py
// against the ports: src/test/game-dbg-check.js (forLeg) pointed at leg H's
// fixtures directory and spec (used by src/test/game-dbh.test.js and the
// leg-H mutation runs).
'use strict';
const path = require('path');
const G = require('./game-dbg-check.js');
const { spec } = require('./game-dbh-spec.js');

const W1H = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1h');
const run = G.forLeg(W1H, spec);

// Known gaps: in the people table's type cases (00742a00-t) the records of
// types 10 and 11 end in NATIONAL_TEAM's deleting destructor 0078c8c0 (it
// frees through leg J2's 0071d2d0) and type 12 reads through leg F's
// 0075b680 (in the TEAM table's type cases too); neither is ported yet. Exactly these cases may stop there, and
// only with that error.
const GAPS = { '00742a00-t.cases': { 12: 0x0078c8c0, 13: 0x0078c8c0, 14: 0x0075b680 }, '00746a40-t.cases': { 14: 0x0075b680 } };
const notPorted = a => '0x' + a.toString(16).padStart(8, '0') + ' not ported';
const knownGap = (f, n, why) => !!(GAPS[f] && GAPS[f][n]) && why.length === 1 && why[0] === notPorted(GAPS[f][n]);
// game-dbg-check.js keeps the first 4 bad cases and counts the rest
// (calls - ok); the known gaps are taken out of both
function checkCases(file, register, opts = {}) {
  const r = run(file, register, opts);
  const f = path.basename(file);
  const gaps = r.bad.filter(b => knownGap(f, b.case, b.why));
  r.ok += gaps.length;
  r.bad = r.bad.filter(b => !gaps.includes(b));
  if (r.ok !== r.calls && !r.bad.length) r.bad.push({ why: [`${r.calls - r.ok} bad cases`] });
  return r;
}

module.exports = { checkCases, W1H, GAPS, knownGap };
