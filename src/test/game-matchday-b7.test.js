// W1-Z7: block b7 of the match-day set-up (src/game/game-matchday-b7.js)
// against the original, on save 2007-205. Method as game-matchday.test.js:
// each traced call of the block's functions inside the D2 step
// 0043cb6e/0061c970#1 runs from its in state with every port registered
// (the step runner's regAll) and must give the out state (.data, heap,
// allocator, files, the caller's stack including the argument slots, eax
// in the port's width). Faults planted in ports on traced paths must be
// reported, one under each of the four roots.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/b7.trace  (tools/game-oracle/w1z5_trace.py --name b7
//   --funcs <every port of game-matchday-b7.js>)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b7.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'copy', 'game-oracle', 'w1z5', 'b7.trace');
const TEB = 0x0efe0000;
let regAll = null;
function register(R) {
  if (!regAll) regAll = W1S.legSetups(SRC).regAll;
  R.m.addSegment(TEB, new Uint8Array(0x1000));
  regAll(R);
}

// every port of the block as a root (ecx, then the stack words; cdecl
// ports get ecx too, unused); argBytes 0: the argument slots are compared
const ROOTS = {};
for (const [a, s] of Object.entries(MD.SPEC)) {
  ROOTS[a] = { args: e => [e.ecx, ...Array.from({ length: s.args }, (_, k) => e.w[k + 1])],
    argBytes: 0, ret: s.ret };
}
const TAIL = [0x00652ff0, 0x0042cb50, 0x00618950, 0x0043b950];

const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);
const skip = !fs.existsSync(FILE) && 'no ' + FILE;

test('game-matchday-b7.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

test('block b7: every traced call gives 0 differences', { skip }, () => {
  const res = T.check(FILE, ROOTS, register);
  const n = a => (res[a] ? res[a].calls : 0);
  // the four tail calls of 0061c970: 00652ff0 once per fixture, the others once
  assert.deepStrictEqual(TAIL.map(n), [10, 1, 1, 1]);
  // 0066b640 also runs 200 times elsewhere in the step (block b5), where
  // 004fd6d0 calls 006de220, not ported yet: those calls stop there. The 20
  // calls under 00618950 must give 0 differences.
  const r = res[0x0066b640];
  assert.strictEqual(r.calls, 220);
  assert.strictEqual(r.ok, 20);
  assert.deepStrictEqual(r.bad.filter(b => b.why.join() !== '0x006de220 not ported'), []);
  delete res[0x0066b640];
  assert.deepStrictEqual(bad(res), []);
});

// reverse check: 00651e90 loses its pick; 0042c6d0 a wrong
// vftable; 00404050 the next element; 00607110 one more
test('block b7: planted faults are reported under each root', { skip }, () => {
  const spec = {};
  for (const a of TAIL) spec[a] = ROOTS[a];
  const res = T.check(FILE, spec, R => {
    register(R);
    const f1 = R.ports.get(0x0042c6d0);
    R.ports.set(0x0042c6d0, (R2, t) => { const r = f1(R2, t); R2.m.w32(t + 8, 0x00adbbf8); return r; });
    const f2 = R.ports.get(0x00404050);
    R.ports.set(0x00404050, (R2, t, i) => { const r = f2(R2, t, i); return r ? (r + 4) >>> 0 : r; });
    const f3 = R.ports.get(0x00607110);
    R.ports.set(0x00607110, (R2, t) => (f3(R2, t) + 1) & 0xffff);
    const f4 = R.ports.get(0x00651e90);
    R.ports.set(0x00651e90, (R2, t, w, a, b) => { f4(R2, t, w, a, b); return 0; });
  });
  assert.deepStrictEqual(TAIL.filter(a => !(res[a] && res[a].ok < res[a].calls)), []);
});
