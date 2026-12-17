// W1-F: how each traced original of leg F is called, for
// src/test/game-trace.js (used by src/test/game-dbf.test.js and
// tools/game-oracle/w1f_mutate.js): arguments from the trace's entry record
// (ecx, then the stack words after the return address), bytes of
// arguments, return width (null: not compared, void in the original).
'use strict';

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  // table instances (stream, database, a3, check)
  0x00743220: [w(4), 'u8'], 0x00742e10: [w(4), 'u8'], 0x00743620: [w(4), 'u8'], 0x00744a20: [w(4), 'u8'], 0x00745e40: [w(4), 'u8'],
  // constructors (ecx; the object)
  0x004b32c0: [w(0), 'u32'], 0x0075b320: [w(0), 'u32'], 0x00401760: [w(0), 'u32'], 0x0075e720: [w(0), 'u32'],
  0x00793310: [w(0), 'u32'], 0x007a1b80: [w(0), 'u32'], 0x00795ef0: [w(0), 'u32'], 0x00755360: [w(0), 'u32'],
  0x0075e630: [w(0), 'u32'], 0x007995a0: [w(0), 'u32'], 0x00759a40: [w(1), 'u32'], 0x0072aa40: [w(0), null],
  // read methods (stream, a2, database, table +8, index, a6)
  0x007819d0: [w(6), 'u8'], 0x0072af80: [w(6), 'u8'], 0x007581e0: [w(6), 'u8', true], 0x0075c250: [w(6), 'u8', true],
  0x00793620: [w(6), 'u8'], 0x007a1c10: [w(6), 'u8', true], 0x00752470: [w(6), 'u8', true],
  // stream reads
  0x009742a0: [w(1), 'u8'], 0x00974250: [w(1), 'u8'], 0x009742f0: [w(1), 'u8'],
  // arrays: resize (n, clear) and append
  0x006f83f0: [w(2), null], 0x004b7620: [w(1), 'u32'], 0x00757a60: [w(2), null], 0x00757a10: [w(3), 'u32'],
  0x00757ea0: [w(2), null], 0x00757e60: [w(2), 'u32'], 0x0075d660: [w(2), null], 0x0075d620: [w(1), 'u32'],
  0x0075d930: [w(1), 'u32'], 0x007a78a0: [w(2), null], 0x0075d860: [w(1), 'u32'], 0x0075e0e0: [w(1), 'u32'],
  0x00402380: [w(2), null], 0x0075e290: [w(1), null], 0x009cddf0: [w(2), null], 0x0099bee0: [w(1), 'u32'],
  0x0099bf90: [w(1), 'u32'], 0x009be450: [w(1), null],
  // small objects and reads
  0x00799140: [w(2), 'u8'], 0x007ced80: [w(2), 'u32'], 0x006c5840: [w(2), 'u32'], 0x007a5500: [w(2), 'u8'],
  0x00787900: [w(1), 'u8'], 0x0075b780: [w(1), 'u32'], 0x00796830: [w(1), 'u32'], 0x00795e90: [w(1), 'u32'],
  0x007962c0: [w(1), 'u8'], 0x007965c0: [w(1), 'u8'], 0x0077a930: [w(1), 'u8'], 0x00776640: [w(3), 'u8'],
  0x0077cfb0: [w(3), 'u8'], 0x00752b10: [w(1), 'u32'],
};

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret, keepDead]]) =>
  [a, Object.assign({ ret }, s, keepDead ? { keepDead } : {})]));
module.exports = { spec };
