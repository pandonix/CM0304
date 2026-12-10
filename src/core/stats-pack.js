// Phase P3, stream M13: the packers of the after-match statistics record,
// ported from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m13.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
//
// Where this runs: when the game files a played match (MATCH_STATS_MANAGER
// keeps one record per match, the saves' match_stats_dt), after full time
// and the post-match step. MATCH_STATS (MATCH +0x90) packs itself, its 50
// incidents, its two team records and their 23 player records each. The
// result is the record the saves hold (3,806 bytes by id; the manager adds
// 4 more), so packing our own end state and comparing it with the save is
// the check "our output equals the saved result".
//
// Boundary (`io`, see src/io/stats-world.js):
//   io.write(m, st, bytes)        DATA_STREAM write, vtable slot 8 (+0x20):
//                                 true when the bytes were written
//   io.worldPack(m, fn, obj, st, arg)
//                                 a virtual pack outside the engine (the
//                                 RESULT at MATCH_STATS +4, 007b3160); its
//                                 boolean result
//   io.personAt(m, list, index)   a database people list's get (slot 9,
//                                 +0x24): a PERSON or 0
//   io.personRef(m, person, st, mode)
//                                 the database's person reference writer
//                                 (0072c4d0); its result is not used here
// The stream itself is memory: dword +4 is 1 when no byte swap is needed,
// byte +8 is non-zero in reference-by-id mode.
(function (root) {
  'use strict';

  const DATABASE = 0x00d54ec8;          // the game database (static object)
  const PEOPLE = DATABASE + 0x34;       // its people table

  class NotPorted extends Error {
    constructor(what) { super('not ported: ' + what); this.what = what; }
  }

  // 00974400 [00967850]: one byte, never swapped
  function putU8(m, st, io, v) {
    return io.write(m, st, [v & 0xff]);
  }

  // 00974410 [00967860]: a 16-bit word, high byte first unless stream +4 is 1
  function putU16(m, st, io, v) {
    v &= 0xffff;
    if (m.u32(st + 4) !== 1) v = ((v & 0xff) << 8) | (v >>> 8);
    return io.write(m, st, [v & 0xff, v >>> 8]);
  }

  // 00974440 [00967890]: a 32-bit word, swapped the same way
  function putU32(m, st, io, v) {
    v >>>= 0;
    if (m.u32(st + 4) !== 1) {
      v = (((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)) >>> 0;
    }
    return io.write(m, st, [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
  }

  // 009ad430 [0099eaa0]: an ARGB colour as a 15-bit word (5 bits each of
  // red, green, blue, red highest); the alpha byte is not read
  function putColour(m, st, io, a) {
    const b = m.u8(a), g = m.u8(a + 1), r = m.u8(a + 2);
    return putU16(m, st, io, ((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >>> 3));
  }

  // 005ca220 [005c8ac0]: four bytes; failed writes are not noticed
  function putFourBytes(m, st, io, a) {
    for (let k = 0; k < 4; k++) putU8(m, st, io, m.u8(a + k));
    return true;
  }

  // Runs the writes in order and stops at the first one that fails, as the
  // packers' chains of `if (!write) return false` do.
  function chain(steps) {
    for (const f of steps) if (!f()) return false;
    return true;
  }

  // 008c3290 [008b9560] MATCH_INCIDENT pack: team, slot, type, the clock,
  // minute and the position
  function packIncident(m, inc, st, io) {
    return chain([
      () => putU8(m, st, io, m.u8(inc + 4)),
      () => putU8(m, st, io, m.u8(inc + 5)),
      () => putU8(m, st, io, m.u8(inc + 6)),
      () => putU32(m, st, io, m.u32(inc + 8)),
      () => putU8(m, st, io, m.u8(inc + 0xc)),
      () => putU32(m, st, io, m.u32(inc + 0x10)),
      () => putU32(m, st, io, m.u32(inc + 0x14)),
    ]);
  }

  // The person a player record's index (+4) names in the database people
  // table: its first list (embedded at +0xc, count +0x14) below that count,
  // else the list at +0 (count +8), else none.
  function personOf(m, idx, io) {
    if (idx === -1) return 0;
    const tbl = m.u32(PEOPLE);
    if (idx < m.i32(tbl + 0x14)) return io.personAt(m, tbl + 0xc, idx);
    const list = m.u32(tbl);
    if (idx < m.i32(list + 8)) return io.personAt(m, list, idx);
    return 0;
  }

  // 008c3f30 [008ba220] MATCH_PLAYER_STATS pack. Not by id, the person is
  // written as a database reference first (whether or not that succeeds);
  // then the person index and the record's fields. The byte order after
  // the three words (+0x32..+0x34 before +0x30, +0x31) is the original's.
  function packPlayerStats(m, ps, st, io) {
    if (m.u8(st + 8) === 0) io.personRef(m, personOf(m, m.i32(ps + 4), io), st, 0);
    const steps = [
      () => putU32(m, st, io, m.u32(ps + 4)),
      () => putU8(m, st, io, m.u8(ps + 8)),
      () => putU8(m, st, io, m.u8(ps + 9)),
      () => putU16(m, st, io, m.u16(ps + 0xa)),
    ];
    for (let o = 0xc; o <= 0x22; o++) steps.push(() => putU8(m, st, io, m.u8(ps + o)));
    steps.push(() => putU32(m, st, io, m.u32(ps + 0x2c)));
    for (const o of [0x24, 0x26, 0x28]) steps.push(() => putU16(m, st, io, m.u16(ps + o)));
    for (const o of [0x32, 0x33, 0x34, 0x30, 0x31, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b]) {
      steps.push(() => putU8(m, st, io, m.u8(ps + o)));
    }
    return chain(steps);
  }

  // A virtual pack (vtable slot 1, thiscall (stream[, arg])): the engine's
  // own records here, anything else through io.worldPack.
  function packVirtual(m, obj, st, io, arg) {
    const fn = m.u32(m.u32(obj) + 4);
    const own = OWN[fn];
    if (own) return own(m, obj, st, io);
    return io.worldPack(m, fn, obj, st, arg);
  }

  // 008c27b0 [008b8a80] MATCH_TEAM_STATS pack: team index, 18 counters,
  // 7 words, the four period tables, both colours, the formation byte, 11
  // pairs of words, two dwords, four words, then the 23 player records.
  function packTeamStats(m, ts, st, io) {
    const steps = [() => putU32(m, st, io, m.u32(ts + 4))];
    for (let o = 8; o <= 0x19; o++) steps.push(() => putU8(m, st, io, m.u8(ts + o)));
    for (let o = 0x1e; o <= 0x2a; o += 2) steps.push(() => putU16(m, st, io, m.u16(ts + o)));
    for (let i = 0; i < 5; i++) {
      for (const o of [0x2c, 0x40, 0x54, 0x68]) steps.push(() => putU32(m, st, io, m.u32(ts + o + 4 * i)));
    }
    steps.push(() => putColour(m, st, io, ts + 0x7c));
    steps.push(() => putColour(m, st, io, ts + 0x84));
    steps.push(() => putU8(m, st, io, m.u8(ts + 0x88)));
    for (let i = 0; i < 11; i++) {
      steps.push(() => putU16(m, st, io, m.u16(ts + 0x8a + 2 * i)));
      steps.push(() => putU16(m, st, io, m.u16(ts + 0xa0 + 2 * i)));
    }
    steps.push(() => putU32(m, st, io, m.u32(ts + 0xb8)));
    steps.push(() => putU32(m, st, io, m.u32(ts + 0xbc)));
    for (const o of [0xc0, 0xc2, 0xc4, 0xc6]) steps.push(() => putU16(m, st, io, m.u16(ts + o)));
    for (let i = 0; i < 23; i++) steps.push(() => packVirtual(m, ts + 0xc8 + 0x40 * i, st, io));
    return chain(steps);
  }

  // 008c20e0 [008b83b0] MATCH_STATS pack: a flag byte, the RESULT (world
  // code, by id in the saves), the four period tables, three dwords, the
  // three dwords at +0xd4, a byte, three words, a byte, the incident count,
  // 50 incidents, both teams, the archive id (+0x12b8), four bytes at
  // +0x12b0 and two words.
  function packMatchStats(m, s, st, io) {
    const steps = [
      () => putU8(m, st, io, m.u8(s + 0xe9)),
      () => packVirtual(m, s + 4, st, io, 0),
    ];
    for (let i = 0; i < 5; i++) {
      for (const o of [0x78, 0x8c, 0xa0, 0xb4]) steps.push(() => putU32(m, st, io, m.u32(s + o + 4 * i)));
    }
    for (const o of [0xc8, 0xcc, 0xd0, 0xd4, 0xd8, 0xdc]) steps.push(() => putU32(m, st, io, m.u32(s + o)));
    steps.push(() => putU8(m, st, io, m.u8(s + 0xe0)));
    for (const o of [0xe2, 0xe4, 0xe6]) steps.push(() => putU16(m, st, io, m.u16(s + o)));
    steps.push(() => putU8(m, st, io, m.u8(s + 0xe8)));
    steps.push(() => putU8(m, st, io, m.u8(s + 0x59c)));
    for (let i = 0; i < 50; i++) steps.push(() => packVirtual(m, s + 0xec + 0x18 * i, st, io));
    for (let t = 0; t < 2; t++) steps.push(() => packVirtual(m, s + 0x5a0 + 0x688 * t, st, io));
    steps.push(() => putU32(m, st, io, m.u32(s + 0x12b8)));
    steps.push(() => putFourBytes(m, st, io, s + 0x12b0));
    steps.push(() => putU16(m, st, io, m.u16(s + 0x12b4)));
    steps.push(() => putU16(m, st, io, m.u16(s + 0x12b6)));
    return chain(steps);
  }

  // MATCH_STATS itself is never packed through a vtable by the engine.
  const OWN = {
    0x008c27b0: packTeamStats,
    0x008c3f30: packPlayerStats,
    0x008c3290: packIncident,
  };

  const api = {
    packMatchStats, packTeamStats, packPlayerStats, packIncident,
    putU8, putU16, putU32, putColour, putFourBytes, NotPorted, DATABASE,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMStatsPack = api;
})(this);
