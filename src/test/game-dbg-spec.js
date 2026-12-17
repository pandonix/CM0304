// W1-G: how each traced original of leg G is called, for
// src/test/game-trace.js (used by src/test/game-dbg.test.js and
// tools/game-oracle/w1g_mutate.js): arguments from the trace's entry record
// (ecx, then the stack words after the return address), bytes of
// arguments, return width (null: not compared).
'use strict';

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  0x00744e30: [w(4), 'u8'],          // table (stream, database, a3, check)
  0x00606830: [w(0), 'u32'],         // constructor
  0x0072c3a0: [w(1), 'u32'],         // holder (database in ecx, which)
  0x00796c00: [w(6), 'u8'],          // read (stream, a2, database, table +8, index, a6)
};

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret]]) => [a, Object.assign({ ret }, s)]));
module.exports = { spec };
