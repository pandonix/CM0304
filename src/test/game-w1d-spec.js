// W1-D: how each traced original is called, for src/test/game-trace.js
// (used by src/test/game-w1d.test.js and tools/game-oracle/w1d_mutate.js).
'use strict';
// how each original is called: arguments from the trace's entry record
// (ecx, then stack words w[1..]; a structure passed by value is passed as
// its address, esp + offset), bytes of arguments, return width
const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  // streams
  0x00974e40: [w(0), null], 0x00401110: [w(0), 'u32'], 0x00401170: [w(0), null], 0x004011c0: [w(0), 'u16'],
  0x00975020: [w(0), null], 0x00975390: [w(0), null], 0x00974730: [w(0), 'u8'], 0x009741a0: [w(1), 'u8'],
  0x00974210: [w(1), 'u8'], 0x009745f0: [w(2), 'u8'], 0x00974400: [w(1), 'u8'], 0x009746d0: [w(2), 'u8'],
  0x00974700: [w(2), 'u8'], 0x00974a30: [w(3), 'u8'], 0x00974bf0: [w(3), 'u8'], 0x00974e90: [w(0), 'u8'], 0x00974f90: [w(0), 'u8'],
  0x009748e0: [{ args: e => [e.ecx, e.w[1], e.w[2], e.esp + 0xc, e.w[7], e.w[8]], argBytes: 0x20 }, 'u8'],
  0x009750a0: [{ args: e => [e.ecx, e.w[1], e.w[2], e.esp + 0xc, e.w[7], e.w[8], e.w[9]], argBytes: 0x24 }, 'u8'],
  // folders, names, types
  0x00981880: [w(0), 'u32'], 0x0081afc0: [w(0), null], 0x00980170: [w(1), 'u32'], 0x0097f700: [w(0), null],
  0x00986630: [w(2), 'u32'], 0x009865c0: [w(1), 'u32'], 0x0097f5d0: [w(0), 'u32'], 0x0097f610: [w(0), null],
  0x0097f690: [w(1), 'u8'], 0x0097f5b0: [w(1), 'u32'], 0x0097f8c0: [w(0), 'u8'], 0x0097f9e0: [w(2), 'u8'],
  0x00981670: [w(1), 'u8'], 0x0097fc00: [w(2), 'u32'], 0x009776f0: [w(1), 'u32'], 0x009777c0: [w(3), null],
  0x009890e0: [w(1), 'u32'], 0x009891b0: [w(4), 'u32'], 0x00981560: [w(1), 'u32'], 0x00981770: [w(1), 'u32'],
  0x00401090: [w(1), 'u32'], 0x004025f0: [w(1), 'u8'], 0x00981750: [w(1), 'u8'],
  0x009740c0: [w(1), 'u32'],
  // .cm4
  0x009b06d0: [w(2), 'u8'], 0x0099b350: [w(0), null], 0x0099b450: [w(2), 'u8'],
  0x0099b4f0: [{ args: e => [e.ecx, e.w[1], e.esp + 8], argBytes: 0x10 }, 'u8'],
  0x0099b730: [{ args: e => [e.ecx, e.w[1], e.w[2], e.esp + 0xc, e.esp + 0x48], argBytes: 0x54 }, 'u8'],
};
const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret]]) => [a, Object.assign({ ret }, s)]));

module.exports = { spec };
