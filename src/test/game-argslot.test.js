// W1-X2 (docs/game-heap.md section 40): ports take their stack arguments
// from the JS parameters, not by re-reading their own argument slots
// (entry esp + 4, + 8, ...) from stack memory. A caller port that uses
// R.call / R.vcall does not push, so those slots hold another frame's
// bytes; only `at` / `vat` callers store the arguments there first.
//
// Each check calls a fixed port twice on a fresh memory: with R.call and
// the argument slots dirtied (no push), and through a pushing call (the
// way the hiding callers ran). Both must give the same result. The
// callees the ports reach are stubbed here. No save data, no exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert');

const GM = require('../game/game-mem.js');
const { Runtime } = require('../game/game-rt.js');
const MGRS2 = require('../game/game-db-mgrs2.js');
const MANAGERS = require('../game/game-db-managers.js');
const SMALL = require('../game/game-db-small-mgrs.js');

const u32 = v => v >>> 0;
const JUNK = 0xa5;           // what another frame left in the slots

function runtime() {
  const m = new GM.GameMem({ heapBytes: 1 << 20 });
  m.addSegment(GM.STACK, new Uint8Array(0x10000));
  const R = new Runtime(m, null, GM.STACK + 0x8000);
  R.register(MGRS2.PORTS).register(MANAGERS.PORTS).register(SMALL.PORTS);
  // msvcr71 realloc (00a3ff4c, cdecl: block, size)
  R.register({ 0x00a3ff4c: (R2, _c, p, n) => R2.realloc(p, n) });
  return R;
}
// the argument slots above the entry esp, dirtied (a caller that does not push)
function dirty(R) { R.m.fill(u32(R.sp + 4), 0x40, JUNK); }
// a call that pushes the stack arguments where the original has them
function pushed(R, addr, ecx, ...args) {
  args.forEach((v, i) => R.m.w32(u32(R.sp + 4 + 4 * i), v));
  return R.call(addr, ecx, ...args);
}
// an array object (count +8, capacity +0xc, block +4) with room for one more
function array(R, size, count, cap) {
  const m = R.m, a = m.alloc(0x10), d = m.alloc(size * cap);
  m.w32(u32(a + 4), d); m.w32(u32(a + 8), count); m.w32(u32(a + 0xc), cap);
  return a;
}

// [name, setup -> {addr, ecx, args, check(R, ecx, result)}]
const CASES = [
  ['0078a000 append (4-byte value)', R => {
    const a = array(R, 4, 1, 4);
    return {
      addr: 0x0078a000, ecx: a, args: [0x11223344],
      check: (r) => {
        assert.strictEqual(r, 1);
        assert.strictEqual(R.m.u32(u32(R.m.u32(u32(a + 4)) + 4)), 0x11223344);
      },
    };
  }],
  ['00652c30 append (pair)', R => {
    const a = array(R, 8, 2, 4);
    return {
      addr: 0x00652c30, ecx: a, args: [0x0badf00d, 0x00c0ffee],
      check: (r) => {
        const d = R.m.u32(u32(a + 4));
        assert.strictEqual(r, 2);
        assert.strictEqual(R.m.u32(u32(d + 0x10)), 0x0badf00d);
        assert.strictEqual(R.m.u32(u32(d + 0x14)), 0x00c0ffee);
      },
    };
  }],
  ['004f00a0 append (0xc-byte value)', R => {
    const m = R.m, a = m.alloc(0x10), d = m.alloc(0xc);
    m.w32(u32(a + 4), d); m.w8(u32(a + 8), 1);
    m.w32(d, 1); m.w32(u32(d + 4), 2); m.w32(u32(d + 8), 3);
    return {
      addr: 0x004f00a0, ecx: a, args: [0x10, 0x20, 0x30],
      check: (r) => {
        const q = m.u32(u32(a + 4));
        assert.strictEqual(r, 1);
        assert.strictEqual(m.u8(u32(a + 8)), 2);
        assert.deepStrictEqual([0, 4, 8, 0xc, 0x10, 0x14].map(k => m.u32(u32(q + k))), [1, 2, 3, 0x10, 0x20, 0x30]);
      },
    };
  }],
  ['0071b990 constructor (u16 +0x58 = x)', R => {
    R.register({ 0x0071be60: () => 0 });
    const t = R.m.alloc(0x5c);
    return {
      addr: 0x0071b990, ecx: t, args: [0x12345],
      check: (r) => {
        assert.strictEqual(r, t);
        assert.strictEqual(R.m.u16(u32(t + 0x58)), 0x2345);
      },
    };
  }],
  ['0071a800 constructor (x passed on to 0071a6f0)', R => {
    const seen = [];
    R.register({
      0x0097ac30: () => 0, 0x0078c9e0: () => 0,
      0x0071a6f0: (_R, t, x) => { seen.push(u32(x)); return t; },
    });
    R.m.mapData(new Uint8Array(GM.DATA_HI - GM.DATA_LO));
    R.m.w32(0x00eef378, R.m.alloc(4));         // +8 = the word it points at
    const t = R.m.alloc(0x34);
    return {
      addr: 0x0071a800, ecx: t, args: [0x00777777],
      check: () => assert.deepStrictEqual(seen.splice(0), [0x00777777]),
    };
  }],
];

for (const [name, setup] of CASES) {
  test(name + ': R.call without a push gives what a pushed call gives', () => {
    for (const how of ['pushed', 'R.call']) {
      const R = runtime();
      const c = setup(R);
      dirty(R);
      const r = how === 'pushed' ? pushed(R, c.addr, c.ecx, ...c.args) : R.call(c.addr, c.ecx, ...c.args);
      c.check(u32(r));
    }
  });
}

// The check itself: the pre-W1-X2 form of the append (the value re-read
// from the slot E+4) must fail it under R.call and pass under a push.
test('reverse: an append that re-reads its slot is caught', () => {
  const reread = (R, a) => {
    const m = R.m, n = m.u32(u32(a + 8)), d = m.u32(u32(a + 4));
    m.w32(u32(d + 4 * n), m.u32(u32(R.sp + 4)));
    m.w32(u32(a + 8), u32(n + 1));
    return n;
  };
  const [, setup] = CASES[0];
  for (const how of ['pushed', 'R.call']) {
    const R = runtime();
    R.register({ 0x0078a000: reread });
    const c = setup(R);
    dirty(R);
    const r = how === 'pushed' ? pushed(R, c.addr, c.ecx, ...c.args) : R.call(c.addr, c.ecx, ...c.args);
    if (how === 'pushed') c.check(u32(r));
    else assert.throws(() => c.check(u32(r)), assert.AssertionError);
  }
});
