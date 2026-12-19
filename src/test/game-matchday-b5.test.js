// W1-Z8: block b5 of the match-day set-up (src/game/game-matchday-b5.js)
// against the original, on save 2007-205. Method as game-matchday-b4a.test.js:
// each traced call of the block's functions inside the D2 step
// 0043cb6e/0061c970#1 runs from its in state with every port registered
// (the step runner's regAll) and must give the out state (.data, heap,
// allocator, files, the caller's stack and the argument slots, eax in the
// port's width). A fault planted in one port on a traced path must be
// reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/b5.trace  (tools/game-oracle/w1z5_trace.py --name b5
//   --funcs 006dc7b0,00402410,006de350,006de250,006de220,00722130,006dd140,0074f520,
//   0074f120,006dc5f0,0076d370,0076d380,0076d390,0076d3a0,0076d3b0,0076d3c0,0076d400,
//   00768e00,00411e10,0076d820)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b5.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'copy', 'game-oracle', 'w1z5', 'b5.trace');
const TEB = 0x0efe0000;
let regAll = null;
function register(R) {
  if (!regAll) regAll = W1S.legSetups(SRC).regAll;
  R.m.addSegment(TEB, new Uint8Array(0x1000));
  regAll(R);
}

// every port of the block as a root (thiscall: ecx, then the stack words);
// argBytes 0: the argument slots are compared too
const ROOTS = {};
for (const [a, s] of Object.entries(MD.SPEC)) {
  ROOTS[a] = { args: e => [e.ecx, ...Array.from({ length: s.args }, (_, k) => e.w[k + 1])],
    argBytes: 0, ret: s.ret };
}

const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
const skip = !fs.existsSync(FILE) && 'no ' + FILE;

test('game-matchday-b5.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

test('block b5: every traced call gives 0 differences', { skip }, () => {
  const res = T.check(FILE, ROOTS, register);
  const n = a => (res[a] ? res[a].calls : 0);
  // the root runs 20 times in the step; the match-day records of 440
  // players (006de350 / 006de250), 200 of them made new
  assert.deepStrictEqual([0x006dc7b0, 0x006de350, 0x006de250, 0x006dd140, 0x006de220].map(n), [20, 440, 440, 440, 200]);
  // 00402410 ends in a tail jump (to the record's vf +0x28): it has no exit
  // record of its own (the tracer closes it at 00722130's exit, json
  // closed_by_other_ret). Left out here; the root's calls cover it.
  assert.strictEqual(n(0x00402410), 440);
  delete res[0x00402410];
  assert.deepStrictEqual(bad(res), []);
});

// reverse check: 006dd140 (the container's vf +4 in the root) does not
// count the new entry
test('block b5: a planted fault is reported', { skip }, () => {
  const res = T.check(FILE, { 0x006dc7b0: ROOTS[0x006dc7b0] }, R => {
    register(R);
    const f = R.ports.get(0x006dd140);
    R.ports.set(0x006dd140, (R2, t, v) => {
      const r = f(R2, t, v);
      R2.m.w8((t + 8) >>> 0, (R2.m.u8((t + 8) >>> 0) - 1) & 0xff);
      return r;
    });
  });
  assert.strictEqual(res[0x006dc7b0].calls, 20);
  assert.ok(res[0x006dc7b0].ok < 20, 'the planted fault was not reported');
});
