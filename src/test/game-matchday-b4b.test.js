// W1-Z8: block b4b of the match-day set-up (src/game/game-matchday-b4b.js)
// against the original, on save 2007-205. Method as game-matchday-b4a.test.js:
// each traced call of the block's functions inside the D2 step
// 0043cb6e/0061c970#1 runs from its in state with every port registered
// (the step runner's regAll) and must give the out state (.data, heap,
// allocator, files, the caller's stack and the argument slots, eax in the
// port's width). A fault planted in one port on a traced path must be
// reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/b4b.trace  (tools/game-oracle/w1z5_trace.py --name b4b
//   --funcs 007ce750,0076db10,00723c90,0076db00,00522d40,007fc850,00769330,00797130,
//   0076daa0,006cbf90,00728a30,0076da70,007fd140,008105a0,007b8d10,007b5970,007fcf30,
//   007bb820,0076b4d0,0072ac30,0080baa0,007695d0,0074ec00)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b4b.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'copy', 'game-oracle', 'w1z5', 'b4b.trace');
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

test('game-matchday-b4b.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

test('block b4b: every traced call gives 0 differences', { skip }, () => {
  const res = T.check(FILE, ROOTS, register);
  const n = a => (res[a] ? res[a].calls : 0);
  // the root runs 3 times in the step (block b5's 006dc7b0, the player's
  // vf +0x74); 007fd140 and 007fcf30 under 2 of them
  assert.deepStrictEqual([0x007ce750, 0x007fc850, 0x006cbf90, 0x007fd140, 0x007fcf30].map(n), [3, 3, 3, 2, 2]);
  // 0076daa0 and 007b8d10 end in a tail jump: they have no exit record of
  // their own (the tracer closes them at the caller's exit, json
  // closed_by_other_ret), so their out state is the caller's. They are left
  // out here; their callers' calls cover them. (007b5970 is closed the same
  // way, but nothing changes after it in its caller, so it is compared.)
  for (const [a, k] of [[0x0076daa0, 3], [0x007b8d10, 2]]) {
    assert.strictEqual(n(a), k);
    delete res[a];
  }
  assert.deepStrictEqual(bad(res), []);
});

// reverse check: 0076daa0 (the root's vf +0xcc, reached by every root call)
// gives al 1, so the root stops with reason 7
test('block b4b: a planted fault is reported', { skip }, () => {
  const res = T.check(FILE, { 0x007ce750: ROOTS[0x007ce750] }, R => {
    register(R);
    R.ports.set(0x0076daa0, () => 1);
  });
  assert.strictEqual(res[0x007ce750].calls, 3);
  assert.strictEqual(res[0x007ce750].ok, 0, 'the planted fault was not reported');
});
