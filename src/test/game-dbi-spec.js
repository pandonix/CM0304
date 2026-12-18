// W1-I1: how each traced original of the lang_db steps is called, for
// src/test/game-trace.js (used by src/test/game-dbi.test.js): arguments
// from the trace's entry record (ecx, then the stack words after the
// return address), bytes of arguments, return width (null: not compared,
// void in the original; 'u8': a flag in al), and keepDead for the ports
// that read stack bytes the original leaves uninitialized (their frame
// locals keep what the trace recorded).
'use strict';

const w = n => ({ args: e => [e.ecx, ...e.w.slice(1, 1 + n)], argBytes: 4 * n });
const SPEC = {};
const put = (addrs, s) => { for (const a of addrs) SPEC[a] = s; };
// record lookups by id (container in ecx; id)
put([0x004043e0, 0x0040f330, 0x00418180, 0x0042eaf0, 0x00431980, 0x004570d0, 0x00466d50, 0x004b7770,
  0x00547fb0, 0x005526c0, 0x0072eeb0], [w(1), 'u32']);
// the steps and the language object
SPEC[0x0072fce0] = [w(1), 'u8'];
SPEC[0x0072e070] = [w(2), 'u8'];
SPEC[0x0072ded0] = [w(1), 'u8'];
SPEC[0x0072df20] = [w(2), 'u32'];
SPEC[0x00975440] = [w(1), 'u8'];
SPEC[0x007a1260] = [w(1), 'u32'];
SPEC[0x007a1360] = [w(1), 'u8'];
SPEC[0x007a0e80] = [w(0), null];
SPEC[0x0079f2f0] = [w(1), 'u8'];
SPEC[0x0073d170] = [w(2), null];
SPEC[0x00435220] = [w(0), 'u32'];
// item constructors (vt)
put([0x0079d8e0, 0x007a09b0, 0x007a0a40], [w(1), 'u32']);
// list readers and item reads (stream)
put([0x0079dae0, 0x0079da20, 0x0079ddc0, 0x0079dc40, 0x0079dba0, 0x007a1070, 0x0079dd10, 0x007a1110,
  0x007a0670, 0x007a11e0, 0x00781980, 0x007552d0, 0x00793840, 0x007935b0, 0x00776160, 0x0072ae90,
  0x00775980, 0x00772cc0, 0x0075c050], [w(1), 'u8']);
// item deletes (slot) and destructors
put([0x0079ffe0, 0x007a0010, 0x007a00c0, 0x007a13f0, 0x007a1420, 0x007a00f0, 0x007a1450], [w(1), null]);
put([0x0079d960, 0x007a0040, 0x0079d9c0, 0x0079d9b0, 0x007a0f60, 0x007a0ff0, 0x007a1480], [w(0), null]);
// the copies into the records (database); three read a counter dword
// whose upper bytes are old stack
put([0x0074cb10, 0x00781a90, 0x00772c20, 0x00793aa0, 0x007937e0, 0x00776330, 0x0075b6b0, 0x0072b1e0], [w(1), 'u8']);
put([0x0075ea70, 0x00775f00, 0x00773d40], [w(1), 'u8', true]);
SPEC[0x0072af20] = [w(1), 'u32'];
SPEC[0x0071d190] = [w(1), 'u32'];
// key-record and array destructors
put([0x0075b4d0, 0x0075e890, 0x00759b10, 0x006aa6f0, 0x00724ea0, 0x0075e240, 0x0042e310, 0x004b3330,
  0x004614c0, 0x005522b0, 0x00775e40, 0x00431910, 0x0072bb70, 0x00431850, 0x00431790, 0x00431550,
  0x0075b280, 0x0075b180, 0x0075ab00, 0x0075af70, 0x0075a990, 0x0075aec0, 0x0075a840, 0x0075e650,
  0x0075e440], [w(0), null]);
// the three-level list destructors
const L3 = [0x007a0170, 0x007a0210, 0x007a02b0, 0x007a0350, 0x007a03f0, 0x007a0490, 0x007a0530, 0x007a05d0,
  0x007a0730, 0x007a07d0, 0x007a0870, 0x007a0910];
for (let i = 0; i < 12; i++) put([L3[i], 0x0079f6e0 + 0xa0 * i, 0x0079e7f0 + 0xb0 * i], [w(0), null]);
// the string array of 00adc720 and the RAW_STRING pool
SPEC[0x00431620] = [w(1), 'u32'];
SPEC[0x004f9570] = [w(2), null];
SPEC[0x0097aa90] = [w(1), 'u32'];
SPEC[0x0097b110] = [w(1), 'u32'];
// W1-I2: pl_hist_index (0074a18a) and the person-language links (0074a1ab)
SPEC[0x004d48e0] = [w(1), 'u32'];
SPEC[0x007303c0] = [w(2), 'u8'];
SPEC[0x00722030] = [w(0), 'u32'];
SPEC[0x007856d0] = [w(1), 'u8'];
SPEC[0x0073d1d0] = [w(3), null];
SPEC[0x0071d120] = [w(2), 'u32'];

const spec = Object.fromEntries(Object.entries(SPEC).map(([a, [s, ret, keepDead]]) =>
  [a, Object.assign({ ret }, s, keepDead ? { keepDead } : {})]));
module.exports = { spec };
