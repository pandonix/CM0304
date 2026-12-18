// W1-Z6: block b3 of the match-day set-up (src/game/game-matchday-b3.js,
// root 006dd820) against the original, on save 2007-205 (the only save with
// fixtures on its load date). Method as in game-matchday.test.js: the
// port runs from each traced call's in state with every port registered
// (the step runner's regAll), and the out state must equal the original's
// (.data, heap, allocator, files, the caller's stack, eax in the root's
// width). The random draws are part of the compared state (the generators
// live in .data and the heap), so their order and count are checked too.
//
// Fixtures (copy/, save-derived, not in git; tests skip without them),
// made by tools/game-oracle/w1z5_trace.py in the D2 step
// 0043cb6e/0061c970#1:
//   copy/game-oracle/w1z5/b3.trace   the root's 440 calls
//     (--name b3 --funcs 006dd820)
//   copy/game-oracle/w1z5/b3s.trace  the first 60 calls of five callees
//     (--name b3s --funcs 006dce50,0076d700,007597d0,00754570,0076d9b0,0076d360 --max 60)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('./game-trace.js');
const W1S = require('../../tools/game-oracle/w1s_steps.js');
const MD = require('../game/game-matchday-b3.js');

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

const BLOCKS = {
  b3: { trace: 'b3', roots: { 0x006dd820: { args: e => [e.ecx, e.w[1], e.w[2]], argBytes: 8, ret: 'u32' } },
    // reverse check: 0076d700 (the form value at +0x16) stores one more
    plant: R => { const f = R.ports.get(0x0076d700); R.ports.set(0x0076d700, (R2, t, a) => {
      const r = f(R2, t, a); R2.m.w16((t + 0x16) >>> 0, (r + 1) & 0xffff); return r;
    }); } },
  b3s: { trace: 'b3s', roots: {
    0x006dce50: { args: e => [e.ecx, e.w[1], e.w[2]], argBytes: 8, ret: 'u32' },
    0x0076d700: { args: e => [e.ecx, e.w[1]], argBytes: 4, ret: 'u32' },
    0x007597d0: { args: e => [e.ecx], argBytes: 0, ret: 'u32' },
    0x00754570: { args: e => [e.ecx], argBytes: 0, ret: 'u16' },
    0x0076d360: { args: e => [e.ecx], argBytes: 0, ret: 'u32' },
  },
    // reverse check: 00754570 reads the team's u16 at +0x4a instead of +0x48
    plant: R => { R.ports.set(0x00754570, (R2, t) => {
      let r = R2.call(0x00752b10, t, 0) >>> 0;
      if (r === 0) r = R2.call(0x00752b10, t, 2) >>> 0;
      return r === 0 ? 0x5dc : ((r & 0xffff0000) | R2.m.u16((r + 0x4a) >>> 0)) >>> 0;
    }); } },
};

const bad = res => Object.entries(res).filter(([, r]) => r.ok !== r.calls)
  .map(([a, r]) => `${(+a).toString(16)}: ${r.calls - r.ok}/${r.calls} ${JSON.stringify(r.bad.slice(0, 2))}`);

test('game-matchday-b3.js: every port has a SPEC entry', () => {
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
