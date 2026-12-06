// Unit tests that need no original fixtures (plan T0), plus the .mdt
// tables when the local game directory is present.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core/cint.js');
const R = require('../core/random.js');
const T = require('../core/tables.js');
const { Mem } = require('../core/mem.js');

function lcg(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}

test('mulHigh equals the high word of the 64-bit product', () => {
  const next = lcg(7);
  const cases = [[0, 0], [1, -1], [0x7fffffff, -0x80000000], [0x7fffffff, 0x7fffffff], [-1, -1], [-0x80000000, -0x80000000]];
  for (let i = 0; i < 20000; i++) cases.push([next() | 0, next() | 0]);
  for (const [a, b] of cases) {
    const want = Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b)) >> 32n));
    assert.strictEqual(C.mulHigh(a, b), want, `${a} * ${b}`);
  }
});

test('division truncates towards zero and faults like x86', () => {
  assert.strictEqual(C.div(-7, 2), -3);
  assert.strictEqual(C.div(7, -2), -3);
  assert.strictEqual(C.rem(-7, 2), -1);
  assert.throws(() => C.div(1, 0), RangeError);
  assert.throws(() => C.div(-0x80000000, -1), RangeError);
  assert.strictEqual(C.udiv(0xffffffff, 2), 0x7fffffff);
});

// Reference MT19937 (Matsumoto and Nishimura), standard output order.
function referenceMT(seed, count) {
  const mt = new Uint32Array(624);
  mt[0] = seed >>> 0;
  for (let i = 1; i < 624; i++) mt[i] = (Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1812433253) + i) >>> 0;
  const out = [];
  let idx = 624;
  while (out.length < count) {
    if (idx >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
        mt[k] = mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      idx = 0;
    }
    let y = mt[idx++];
    y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18;
    out.push(y >>> 0);
  }
  return out;
}

test('RANDOM reads each MT block backwards, after one draw of the index cell', () => {
  const m = new Mem(0x10000000, 0x1000);
  const st = m.alloc(0x9d8);
  R.mtSeed(m, st, 5489);
  const ref = referenceMT(5489, 624);
  // get(2^29) returns the 31-bit tempered word shifted right by two
  // (2n must stay below 2^31, or it wraps negative).
  const draw = () => R.get(m, st, 0x20000000);
  const quirk = draw();
  let y = 624;
  y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18;
  assert.strictEqual(quirk, ((y >>> 0) & 0x7fffffff) >>> 2, 'first draw tempers the index value 624');
  for (let i = 623; i >= 0; i--) {
    assert.strictEqual(draw(), (ref[i] & 0x7fffffff) >>> 2, `state word ${i}`);
  }
});

test('RANDOM::get range for n > 0, n = 0 and n < 0', () => {
  const m = new Mem(0x10000000, 0x1000);
  const st = m.alloc(0x9d8);
  R.mtSeed(m, st, 99);
  for (let i = 0; i < 5000; i++) {
    const a = R.get(m, st, 37); assert.ok(a >= 0 && a < 37);
    assert.strictEqual(R.get(m, st, 0), 0);
    const b = R.get(m, st, -5); assert.ok(b >= -5 && b <= -1);
  }
});

const TABLES = path.resolve(__dirname, '../../copy/CM0304-MC/data/tables');   // 4.1.5 Chinese edition (same files as 4.1.0)
test('original .mdt tables parse with the expected sizes', { skip: !fs.existsSync(TABLES) && 'local game directory missing' }, () => {
  const t = T.loadFromDir(TABLES);
  for (const [name, [count]] of Object.entries(T.LAYOUT)) assert.strictEqual(t[name].length, count, name);
  // Angles are whole degrees.
  assert.ok(t.angle_lookup_table.every(a => a < 360));
  // direction_table holds (x, y) pairs scaled by 16384 for 0..359 degrees.
  for (let a = 0; a < 360; a++) {
    const x = t.direction_table[a * 2], y = t.direction_table[a * 2 + 1];
    const len = Math.hypot(x, y);
    assert.ok(Math.abs(len - 16384) < 3, `direction ${a}: length ${len}`);
  }
});

// The JS table installer must place the .mdt payloads exactly where the
// oracle's installer does (both follow the original loaders).
const IMAGE = path.resolve(__dirname, '../../copy/fixtures/match/image-4.1.5.bin');
test('tables install into the same globals as the oracle image', {
  skip: (!fs.existsSync(TABLES) || !fs.existsSync(IMAGE)) && 'local game directory or oracle image missing',
}, () => {
  const IMAGE_LO = 0x00ab5000;   // 4.1.5 .rdata start (4.1.0: 0x00aa5000)
  const image = new Uint8Array(fs.readFileSync(IMAGE));
  const m = new Mem(0x10000000, 16);
  const seg = m.addSegment(IMAGE_LO, new Uint8Array(image.length));
  T.installFromDir(m, TABLES);
  for (const [name, [addr, size, stride, offsets]] of Object.entries(T.PLACEMENT)) {
    const count = T.LAYOUT[name][0] * T.LAYOUT[name][1] / size;
    for (let i = 0; i < count; i++) {
      const rec = Math.floor(i / offsets.length), k = i % offsets.length;
      const o = addr - IMAGE_LO + rec * stride + offsets[k];
      for (let j = 0; j < size; j++) {
        if (seg.bytes[o + j] !== image[o + j]) assert.fail(`${name} value ${i} differs at 0x${(IMAGE_LO + o + j).toString(16)}`);
      }
    }
  }
});
