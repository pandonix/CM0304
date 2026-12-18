// W1-H: how each traced original of leg H is called, for
// src/test/game-trace.js (used by src/test/game-dbh.test.js and the leg-H
// mutation runs): arguments from the trace's entry record (ecx, then the
// stack words after the return address), bytes of arguments, return width
// (null: not compared, void in the original; 'u8': a flag in al), and
// keepDead for the ports that read stack bytes the original leaves
// uninitialized (their frame locals keep what the trace recorded).
'use strict';

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {
  // table instances (stream, database, a3, check)
  0x00742a00: [w(4), 'u8', true], 0x00746a40: [w(4), 'u8', true],
  // constructors: the object (the person classes take `top`)
  0x00401680: [w(1), 'u32'], 0x00798010: [w(1), 'u32'], 0x0076e5f0: [w(1), 'u32'], 0x0079a2f0: [w(1), 'u32'],
  0x00771c90: [w(1), 'u32'], 0x00721ef0: [w(0), 'u32'], 0x0044bab0: [w(0), 'u32'], 0x00752240: [w(0), 'u32'],
  0x0078c840: [w(0), 'u32'], 0x007999d0: [w(0), 'u32'], 0x0078c9e0: [w(0), 'u32'], 0x0078c980: [w(0), null],
  0x00797860: [w(0), 'u32'], 0x007a5a00: [w(0), 'u32'], 0x0078fc50: [w(0), 'u32'], 0x00764e20: [w(0), 'u32'],
  0x00522ca0: [w(0), 'u32'], 0x006bfab0: [w(0), 'u32'], 0x00785460: [w(0), 'u32'], 0x00782a40: [w(0), 'u32'],
  0x004c4640: [w(0), 'u32'], 0x0076eed0: [w(0), null], 0x0076ee40: [w(0), 'u32'], 0x00998fb0: [w(2), 'u32'],
  0x0078fec0: [w(0), null], 0x0074d220: [w(0), null],
  // makers (cdecl: the type byte; the keys)
  0x00767fc0: [w(1), 'u32'], 0x007a5b40: [w(1), 'u32'], 0x0099be20: [w(2), 'u32'], 0x0099be80: [w(1), 'u32', true],
  0x00722910: [w(2), 'u8'],
  // read methods (stream, a2, database, table +8, index, a6)
  0x00723340: [w(6), 'u8'], 0x00799af0: [w(6), 'u8'], 0x004023e0: [w(6), 'u8'], 0x0072a010: [w(6), 'u8'],
  0x00796e30: [w(6), 'u8'], 0x00790a80: [w(6), 'u8', true], 0x0078ff00: [w(6), 'u8', true],
  0x0076e5e0: [w(6), 'u8', true], 0x0076df50: [w(6), 'u8', true], 0x0079a430: [w(6), 'u8', true],
  0x00799fc0: [w(6), 'u8', true], 0x00798130: [w(6), 'u8', true], 0x00797ab0: [w(6), 'u8', true],
  0x00771c80: [w(6), 'u8', true], 0x00771570: [w(6), 'u8', true], 0x00761770: [w(6), 'u8', true],
  0x0074d760: [w(6), 'u8', true], 0x007501d0: [w(6), 'u8', true], 0x0078c380: [w(6), 'u8', true],
  // reads (stream)
  0x0078ca00: [w(1), 'u8'], 0x0079a660: [w(1), 'u8', true], 0x00772070: [w(1), 'u8'], 0x007834b0: [w(1), 'u8', true],
  0x00775650: [w(1), 'u8', true], 0x00782930: [w(1), 'u8'], 0x00775020: [w(1), 'u8'], 0x00782620: [w(1), 'u8', true],
  0x00782470: [w(1), 'u8', true], 0x00782360: [w(1), 'u8', true], 0x00782090: [w(1), 'u8'], 0x007a5c20: [w(1), 'u8'],
  0x007a5a20: [w(1), 'u8'], 0x0076e920: [w(1), 'u8'], 0x0076e9e0: [w(1), 'u8'], 0x0076e960: [w(1), 'u8', true],
  0x0079c600: [w(1), 'u8', true], 0x007a5490: [w(1), 'u8', true], 0x00764790: [w(1), 'u8'], 0x00974330: [w(1), 'u8'],
  // reads (stream, database)
  0x00762480: [w(2), 'u8', true], 0x0078cdf0: [w(2), 'u8', true], 0x0079bc60: [w(2), 'u8'], 0x0078fca0: [w(2), 'u8', true],
  0x00797150: [w(2), 'u8', true], 0x00782a90: [w(2), 'u8', true], 0x00783750: [w(2), 'u8', true],
  0x00785320: [w(2), 'u8', true], 0x00799330: [w(2), 'u8', true], 0x00799250: [w(2), 'u8', true],
  // references (database in ecx, out, stream; 00734f80 / 00468500: out, stream, holder)
  0x0073bbe0: [w(2), 'u8', true], 0x0073bf10: [w(2), 'u8', true], 0x00741360: [w(2), 'u8', true],
  0x00734f80: [w(3), 'u8', true], 0x00468500: [w(3), 'u8', true], 0x00404730: [w(1), 'u32'],
  // lists and arrays
  0x00726ca0: [w(2), 'u32'], 0x005d9c60: [w(2), 'u32'], 0x005db8f0: [w(2), 'u32'], 0x00522aa0: [w(2), 'u32'],
  0x006a4ef0: [w(1), 'u32'], 0x004ccad0: [w(1), 'u8'], 0x00761720: [w(1), 'u32'], 0x0076ee20: [w(1), 'u32'],
  0x005cdab0: [w(1), 'u32'], 0x006702b0: [w(1), 'u32'], 0x004df600: [w(1), 'u32'], 0x007d6d00: [w(2), null],
  0x00523810: [w(1), null],
  // person types 6 and 8 (not in save 222; targeted cases only)
  0x00723220: [w(1), 'u32'], 0x00726de0: [w(1), 'u32'], 0x007232c0: [w(6), 'u8'], 0x0079c470: [w(6), 'u8'],
  0x00726f30: [w(6), 'u8'], 0x0079c8a0: [w(6), 'u8'],
  // the keyed objects (filters of the human manager)
  0x0044a9e0: [w(2), 'u32'], 0x0044acd0: [w(2), 'u32'], 0x00445740: [w(2), 'u32'], 0x00445bc0: [w(2), 'u32'],
  0x0044aa40: [w(0), 'u32'], 0x0044ad30: [w(0), 'u32'], 0x009b1130: [w(0), 'u32'], 0x006e10f0: [w(0), 'u32'],
  0x006e1f80: [w(0), 'u32'], 0x006e0b10: [w(0), 'u32'], 0x006e1450: [w(0), 'u32'], 0x006e18f0: [w(0), 'u32'],
  0x006e2400: [w(0), 'u32'], 0x006e0cc0: [w(0), 'u32'], 0x0049be40: [w(1), 'u32'], 0x00401860: [w(0), 'u8'], 0x006e0f60: [w(0), 'u32'], 0x006e00f0: [w(3), 'u32'], 0x006e1160: [w(1), 'u32'], 0x006e1fb0: [w(1), 'u32'],
  0x0044aab0: [w(1), 'u32'], 0x009b3300: [w(1), 'u32'], 0x00457030: [w(2), null],
  0x009b0b60: [w(1), 'u8', true], 0x004f4e00: [w(1), 'u8', true], 0x0044ada0: [w(1), 'u8', true],
  0x009b0a70: [w(1), 'u8', true], 0x006e01c0: [w(1), 'u8'], 0x006e0bc0: [w(1), 'u8'], 0x006e14f0: [w(1), 'u8'],
  0x006e1a80: [w(1), 'u8'], 0x006e24f0: [w(1), 'u8'],
};

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret, keepDead]]) =>
  [a, Object.assign({ ret }, s, keepDead ? { keepDead } : {})]));
module.exports = { spec };
