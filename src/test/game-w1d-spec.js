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
  // W1-D2: more stream pieces
  0x009741b0: [w(1), 'u8'], 0x009741e0: [w(1), 'u8'], 0x00974440: [w(1), 'u8'], 0x00974410: [w(1), 'u8'],
  // arrays and lists (game-util.js)
  0x009c9640: [w(1), 'u32'], 0x004a30b0: [w(1), 'u32'], 0x0079e100: [w(1), 'u32'], 0x00985740: [w(1), 'u32'],
  0x004336e0: [w(2), null], 0x00758100: [w(2), null], 0x005d2f30: [w(2), null], 0x005e4330: [w(2), null],
  0x005989e0: [w(2), null], 0x005e43a0: [w(2), null], 0x006c5910: [w(2), null], 0x006dcc10: [w(2), null],
  0x004045d0: [w(2), null], 0x0047b200: [w(2), null], 0x007e9370: [w(0), null], 0x007b0af0: [w(0), null],
  0x007caf60: [w(0), 'u32'], 0x007ce5c0: [w(0), 'u32'],
  // dates
  0x00975bd0: [w(1), 'u8'], 0x009770e0: [w(2), 'u32'], 0x009773e0: [w(4), null], 0x00995770: [w(5), null],
  0x009757f0: [w(1), 'u8'], 0x009957d0: [w(1), 'u32'], 0x009761a0: [w(1), 'u32'], 0x00995c20: [w(2), 'u32'],
  // RANDOM
  0x00982670: [w(0), null], 0x009827c0: [w(1), null], 0x00982810: [w(2), null], 0x00982980: [w(3), null],
  // MESSAGE
  0x0097f4b0: [w(1), 'u32'], 0x00981f20: [w(0), 'u32'], 0x0097f180: [w(0), null], 0x0097f1f0: [w(1), null],
  0x0097f3d0: [w(3), 'u8'], 0x00983b80: [w(0), 'u32'],
  // property tables
  0x009824d0: [w(1), 'u32'], 0x00983190: [w(0), 'u32'], 0x009857f0: [w(1), 'u32'], 0x00985840: [w(1), 'u32'],
  0x009858a0: [w(1), 'u32'], 0x00992c00: [w(1), 'u32'], 0x00992c40: [w(1), 'u32'],
  // the load-game's helpers (game-load.js)
  0x00435ec0: [w(1), 'u8'], 0x00437d30: [w(4), null], 0x00437ba0: [w(0), null], 0x00437c90: [w(0), null], 0x0043ac70: [w(1), null],
  0x005abab0: [w(0), null], 0x00429b40: [w(0), null], 0x005df650: [w(0), null], 0x00621ae0: [w(0), null],
  0x00649c10: [w(0), null], 0x006506f0: [w(0), null], 0x006a60b0: [w(0), null], 0x006dc560: [w(0), 'u32'],
  0x006b6130: [w(0), null], 0x006a3f60: [w(0), null], 0x00679a20: [w(0), null], 0x006771b0: [w(0), null],
  0x00610620: [w(0), null], 0x005d3f00: [w(0), null], 0x0065e820: [w(0), null], 0x0066dce0: [w(0), null],
  0x007b0b80: [w(0), null], 0x00428120: [w(0), 'u32'], 0x00435340: [w(1), null], 0x00436be0: [w(1), 'u32'], 0x006cbac0: [w(0), null], 0x00651930: [w(0), null],
  0x00435110: [w(0), null], 0x00435170: [w(0), 'u32'], 0x004351d0: [w(0), null], 0x00436990: [w(0), 'u32'],
  0x00436a40: [w(0), null], 0x004364a0: [w(0), null], 0x00436750: [w(0), null], 0x006b3870: [w(0), null], 0x00657780: [w(0), null],
  0x00994b90: [w(2), 'u8'], 0x007d7150: [w(2), 'u32'], 0x00984f30: [w(2), 'u32'],
  0x007d6480: [w(4), 'u8', 'keepDead'], 0x007d9b40: [w(8), 'u32'], 0x0061c430: [w(3), 'u32'], 0x0061c970: [w(0), 'u8'], 0x00981d60: [w(1), 'u8'], 0x00994f90: [w(3), 'u8'], 0x00994c90: [w(0), 'u32'],
  0x009740b0: [w(1), null], 0x00a3ff52: [w(1), null], 0x00a3ff4c: [w(2), 'u32'], 0x00a3ff58: [w(1), 'u32'],
  0x00a400ac: [w(5), null], 0x00a3ffce: [w(4), null],
  // folders, FILE_DESC (game-folders.js); 00980a70 and 0097ff20 take esi
  0x009866a0: [w(1), 'u32'], 0x00986710: [w(2), 'u32'], 0x009868b0: [w(2), 'u32', 'keepDead'],
  0x00986980: [w(2), 'u32', 'keepDead'], 0x009869f0: [w(0), 'u32'], 0x0097f770: [w(1), 'u32'], 0x0097f7a0: [w(1), null],
  0x00981d00: [w(1), 'u8'], 0x009800e0: [w(1), 'u32'], 0x00980d00: [w(0), 'u32'], 0x00981eb0: [w(0), 'u8'],
  0x00980a70: [{ args: e => [e.ecx, e.esi], argBytes: 0 }, null], 0x0097ff20: [{ args: e => [e.ecx, e.esi, e.w[1]], argBytes: 4 }, null],
  0x0097f940: [w(1), 'u8'], 0x0097fb60: [w(1), 'u8'], 0x0097fa80: [w(2), 'u8'], 0x00980720: [w(2), 'u8'],
  0x00980740: [{ args: e => [e.ecx, e.w[1], e.w[2], e.w[3], e.esp + 0x10, e.w[8]], argBytes: 0x20 }, 'u8'],
  0x0097f590: [w(1), 'u8'], 0x00986450: [w(2), 'u32'], 0x00981600: [w(1), 'u32'], 0x00981660: [w(1), 'u32'],
  0x009817b0: [w(1), 'u32'], 0x00981a50: [w(3), null], 0x009c7630: [w(0), 'u32'], 0x0043a670: [w(0), null],
  0x0043a280: [w(1), 'u32'], 0x0043a640: [w(1), null], 0x0043ab80: [w(0), null], 0x0043a3e0: [w(0), null],
  0x00439a40: [w(0), null], 0x00980200: [w(4), 'u8'], 0x0099b4d0: [w(0), null],
  // .cm4
  0x009b06d0: [w(2), 'u8'], 0x0099b350: [w(0), null], 0x0099b450: [w(2), 'u8'],
  0x0099b4f0: [{ args: e => [e.ecx, e.w[1], e.esp + 8], argBytes: 0x10 }, 'u8'],
  0x0099b730: [{ args: e => [e.ecx, e.w[1], e.w[2], e.esp + 0xc, e.esp + 0x48], argBytes: 0x54 }, 'u8'],
};
// a third field 'keepDead': the port reads its own uninitialised locals as the
// original does (the dead stack below esp is kept, not filled with 0xcd)
const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret, k]]) => [a, Object.assign({ ret, keepDead: k === 'keepDead' }, s)]));

module.exports = { spec };
