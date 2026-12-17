// W1-E: how each traced original of leg E is called, for
// src/test/game-trace.js (used by src/test/game-db.test.js and
// tools/game-oracle/w1e_mutate.js): arguments from the trace's entry record
// (ecx, then the stack words after the return address), bytes of
// arguments, return width.
'use strict';
const Table = require('../game/game-db-table.js');

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  // pool and arrays
  0x00401050: [w(2), 'u32'], 0x0071d050: [w(1), null], 0x0071d320: [w(1), 'u32'],
  0x0071d440: [w(1), 'u32'],                      // cdecl (size); ecx unused
  0x0071d0b0: [w(6), 'u8'], 0x0079e770: [w(3), null], 0x0073a6d0: [w(3), null], 0x0073d8b0: [w(1), null],
  // helpers
  0x009ad9f0: [w(1), 'u8'], 0x0079cb90: [w(1), 'u8'], 0x00775af0: [w(3), 'u8'],
  0x007e5dc0: [w(2), null], 0x0074ff40: [w(1), 'u32'],
  // stand-ins (src/test/game-db-standins.js)
  0x009741b0: [w(1), 'u8'], 0x009741e0: [w(1), 'u8'], 0x009742a0: [w(1), 'u8'], 0x009757f0: [w(1), 'u8'],
  0x009be450: [w(1), null], 0x0079e100: [w(1), 'u32'],
  // the person holder (game-db-small.js)
  0x00791550: [w(1), 'u32'], 0x00726270: [w(1), 'u32'], 0x0075eba0: [w(0), 'u32'],
  // emptying the tables (game-db-clear.js)
  0x00740ef0: [w(0), 'u8'], 0x007c0020: [w(2), null], 0x0072f9d0: [w(2), null], 0x0078a050: [w(2), null],
  0x0073f230: [w(0), null], 0x0073d250: [w(0), null], 0x00739430: [w(0), null],
  // the DATABASE header (game-db-head.js)
  0x0072be60: [w(2), 'u8'], 0x00995a30: [w(1), 'u8'], 0x0072cd10: [w(0), 'u32'],
  // CRT bsearch (game-db-crt.js; cdecl key, base, num, width, comparator)
  0x00a400a6: [w(5), 'u32'], 0x00a40114: [w(5), 'u32'],   // and __RTDynamicCast (p, vfDelta, src, target, isRef)
};
// constructors (ecx only; the object) and read methods (6 arguments; al)
for (const a of [0x0074c1e0, 0x00775d90, 0x0042e2a0, 0x00552220, 0x00401370, 0x004e08a0, 0x0072bd60, 0x007a1a40,
  0x00461440, 0x0072bcf0, 0x0072cd60]) SPEC[a] = [w(0), 'u32'];
for (const a of [0x0074c280, 0x00775b20, 0x00772b50, 0x00793890, 0x00721a20, 0x0078bfa0, 0x0079d5b0, 0x007a1ad0,
  0x007762a0, 0x0079c1e0, 0x00772dd0, 0x00798c20, 0x0071ec90, 0x00788a70, 0x0079d040, 0x007a16a0,
  0x0079d6e0]) SPEC[a] = [w(6), 'u8'];
// the table template's instances (stream, database, a3, check)
for (const a of Object.keys(Table.INSTANCES)) SPEC[a] = [w(4), 'u8'];

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret]]) => [a, Object.assign({ ret }, s)]));
module.exports = { spec };
