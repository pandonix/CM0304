// W1-Z5: the match-day set-up's handling of today's fixtures (src/game/
// game-matchday.js) against the original, on save 2007-205 (the only save
// with fixtures on its load date).
//
// The work is split into blocks (tools/game-oracle/w1z5-blocks.tsv). A
// block's root is traced inside the D2 step 0043cb6e/0061c970#1
// (tools/game-oracle/w1z5_trace.py): the port runs from each traced call's
// in state with every port registered (the step runner's regAll), and the
// out state must equal the original's (.data, heap, allocator, files, the
// caller's stack, eax in the root's width). Each block also has a reverse
// check: a fault planted in one of its ports must be reported.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them):
//   copy/game-oracle/w1z5/<block>.trace  the block roots' calls in the step.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w1z5');
const TEB = 0x0efe0000;
let regAll = null;
function register(R) {
  if (!regAll) regAll = W1S.legSetups(SRC).regAll;
  R.m.addSegment(TEB, new Uint8Array(0x1000));
  regAll(R);
}

// block -> its trace and root calls (thiscall, stack arguments from the
// in record's words: w[0] is the return address)
const BLOCKS = {
  b1: { trace: 'b1', roots: { 0x006dc9f0: { args: e => [e.ecx, e.w[1]], argBytes: 4, ret: null } },
    // reverse check: 0075f440 (the record's byte +0xe) stores a + 1
    plant: R => { R.ports.set(0x0075f440, (R2, t, a) => {
      const p = R2.m.u32((t - 0x38) >>> 0); if (p) R2.m.w8(p + 0xe, (a + 1) & 0xff); return p;
    }); } },
  b2: { trace: 'b2', roots: { 0x00732280: { args: e => [e.ecx, e.w[1], e.w[2], e.w[3], e.w[4]], argBytes: 0x10, ret: 'u32' } },
    // reverse check: 0075ba10 (the index base) one higher
    plant: R => { const f = R.ports.get(0x0075ba10); R.ports.set(0x0075ba10, (R2, t, k) => (f(R2, t, k) + 1) >>> 0); } },
};

const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);

test('game-matchday.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(MD.PORTS).filter(a => !MD.SPEC[a]), []);
});

for (const [name, b] of Object.entries(BLOCKS)) {
  const file = path.join(DIR, b.trace + '.trace');
  const skip = !fs.existsSync(file) && 'no ' + file;
  test(`block ${name}: every traced root call gives 0 differences`, { skip }, () => {
    const res = T.check(file, b.roots, register);
    assert.ok(Object.values(res).reduce((n, r) => n + r.calls, 0) > 0, 'no root calls in the trace');
    assert.deepStrictEqual(bad(res), []);
  });
  test(`block ${name}: a planted fault is reported`, { skip }, () => {
    const res = T.check(file, b.roots, R => { register(R); b.plant(R); }, { limit: 3 });
    assert.ok(Object.values(res).some(r => r.ok < r.calls), 'the planted fault was not reported');
  });
}
