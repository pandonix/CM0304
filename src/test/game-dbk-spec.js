// W1-K: how each traced original of leg K is called, for
// src/test/game-trace.js (used by src/test/game-dbk.test.js and
// tools/game-oracle/w1k_mutate.js): arguments from the trace's entry record
// (ecx, then the stack words after the return address), bytes of
// arguments, return width (null: not compared, void in the original).
'use strict';

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const cdecl = n => ({ args: e => [0, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  0x008ef950: [w(0), 'u8'],          // load_config
  0x008ef780: [w(0), null],          // events reset
  0x008ef6d0: [w(0), 'u32'], 0x008ea0c0: [w(0), 'u32'],     // constructors
  0x008ef420: [w(0), null], 0x008ef400: [w(1), null],       // text destructor, array delete
  0x004f93f0: [w(1), 'u32'], 0x004f94a0: [w(2), null], 0x00458d10: [w(3), null],   // text array
  0x0050b1d0: [w(1), 'u16'], 0x00979ab0: [cdecl(1), 'u8'], 0x0097a0f0: [w(0), 'u32'],
  0x0097bde0: [w(1), 'u32'], 0x009747d0: [w(0), 'u32'], 0x009754e0: [w(1), null],
  0x009c5710: [w(0), 'u32'], 0x009c6220: [w(2), 'u32'], 0x009c6690: [w(0), null],  // string heaps
  // other legs' callees ported in game-events-cfg.js
  0x00401230: [w(0), 'u32'], 0x007ffc20: [w(2), null], 0x0097ba10: [w(1), 'u32'], 0x0097bb50: [w(1), 'u32'],
  0x009797b0: [cdecl(3), 'u32'], 0x0097a7e0: [w(1), 'u8'],
};

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret]]) => [a, Object.assign({ ret }, s)]));
module.exports = { spec };
