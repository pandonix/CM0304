// W1-Z7: block b4a of the match-day set-up (src/game/game-matchday-b4a.js)
// against the original, on save 2007-205. Method as game-matchday.test.js:
// each traced call of the block's functions inside the D2 step
// 0043cb6e/0061c970#1 runs from its in state with every port registered
// (the step runner's regAll) and must give the out state (.data, heap,
// allocator, files, the caller's stack, eax in the port's width). A fault
// planted in one port on a traced path must be reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/b4a.trace  (tools/game-oracle/w1z5_trace.py --name b4a
//   --funcs 007691d0,00609ae0,00769100,00796f10,00975770,00797330,004c48c0,007723d0,007724a0)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b4a.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'copy', 'game-oracle', 'w1z5', 'b4a.trace');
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

test('game-matchday-b4a.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

test('block b4a: every traced call gives 0 differences', { skip }, () => {
  const res = T.check(FILE, ROOTS, register);
  const n = a => (res[a] ? res[a].calls : 0);
  // the root runs 3 times in the step; 00609ae0 under each
  assert.strictEqual(n(0x007691d0), 3);
  assert.strictEqual(n(0x00609ae0), 3);
  // 00797330's call that tail-jumps to the list's vf +0x24 has no exit
  // record of its own: the tracer closes it at 007691d0's exit (json
  // closed_by_other_ret), so its out state is the root's. That one call is
  // left out here; the root's 3 calls cover the path.
  const r = res[0x00797330];
  assert.strictEqual(r.calls, 3);
  assert.strictEqual(r.ok, 2);
  delete res[0x00797330];
  assert.deepStrictEqual(bad(res), []);
});

// reverse check: 00975770 one day more (reached by every root call)
test('block b4a: a planted fault is reported', { skip }, () => {
  const res = T.check(FILE, { 0x007691d0: ROOTS[0x007691d0] }, R => {
    register(R);
    const f = R.ports.get(0x00975770);
    R.ports.set(0x00975770, (R2, t, o) => (f(R2, t, o) + 1) >>> 0);
  });
  assert.ok(Object.values(res).some(r => r.ok < r.calls), 'the planted fault was not reported');
});
