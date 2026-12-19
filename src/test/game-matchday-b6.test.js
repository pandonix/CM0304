// W1-Z10: block b6 of the match-day set-up (src/game/game-matchday-b6.js)
// against the original, on save 2007-205. Method as game-matchday-b5.test.js:
// each traced call of the block's functions inside the D2 step
// 0043cb6e/0061c970#1 runs from its in state with every port registered
// (the step runner's regAll) and must give the out state (.data, heap,
// allocator, files, the caller's stack and the argument slots, eax in the
// port's width). A fault planted in one port on a traced path must be
// reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/b6.trace  (tools/game-oracle/w1z5_trace.py --name b6 --max 60
//   --funcs 0061c430,006dd2d0,006dc570,0074ecf0,00753030,0074f5b0,00754430,006dc750,
//   0068ec20,00435a80,006077e0,007b1d10,007725d0,00975c20,00618c30,007c3e50,0074fa80,
//   00617c30,006d0480,00995cc0,00995d40)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b6.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'copy', 'game-oracle', 'w1z5', 'b6.trace');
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

test('game-matchday-b6.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

test('block b6: every traced call gives 0 differences', { skip }, () => {
  const res = T.check(FILE, ROOTS, register);
  const n = a => (res[a] ? res[a].calls : 0);
  // the root and its recursive call; 10 fixtures of the day, both sides
  // each; one manager; one competition
  assert.deepStrictEqual([0x0061c430, 0x006dd2d0, 0x006077e0, 0x00618c30, 0x00617c30, 0x00995cc0, 0x00995d40].map(n),
    [2, 20, 10, 1, 1, 1, 1]);
  assert.deepStrictEqual(bad(res), []);
});
