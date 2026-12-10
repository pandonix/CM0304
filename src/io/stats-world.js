// The world side of the statistics-record packers (src/core/stats-pack.js):
// the DATA_STREAM they write to, the RESULT pack at MATCH_STATS +4 and the
// database's person reference writer. Ported from cm0304.exe 4.1.5
// (world code, outside the match engine) only as far as the saves need it:
//
//   * RESULT pack 007b3160 with the FIXTURE pack 007b2ee0, by id: what the
//     saves' match_stats_dt records hold (references as the 16-bit index of
//     the record, +8; clubs as a mode byte and the 32-bit index). Not by id
//     the references go through the database's uid writers (00732030,
//     00414530, 00732130); those throw NotPorted.
//   * 0072c4d0 (person reference): a null person (index -1 and a mode
//     byte, 8 when the database flag +0xac asks for full references), and a
//     person in mode 0 (its index and a 0 byte). Modes 2 and 8 with a
//     person write names and uids; those throw NotPorted.
//
// memoryStream(m) mirrors the x86 memory-buffer stream of the fixtures
// (tools/match-oracle/groups_p3m13.py MEMSTREAM_WRITE); recordStream() is a
// stream for our own engine: it packs into a byte array.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const SP = node ? require('../core/stats-pack.js') : root.CMStatsPack;
  const { putU8, putU16, putU32, NotPorted, DATABASE } = SP;

  const RESULT_PACK = 0x007b3160;
  const SI_DATE_PACK = 0x00995a50, SI_SHORT_DATE_PACK = 0x00975820;
  const STATS_RECORD = 3806;            // MATCH_STATS by id, as the saves hold it

  // The fixtures' stream: +0x0c buffer, +0x10 position, +0x14 capacity,
  // +0x18 countdown (the write that brings it to 0 fails), +0x1c writes
  // made. A write past the capacity fails and writes nothing.
  function memoryWrite(m, st, bytes) {
    m.w32(st + 0x1c, (m.u32(st + 0x1c) + 1) >>> 0);
    const left = m.u32(st + 0x18);
    if (left !== 0) {
      m.w32(st + 0x18, left - 1);
      if (left === 1) return false;
    }
    const pos = m.u32(st + 0x10);
    const end = (pos + bytes.length) >>> 0;
    if (end > m.u32(st + 0x14)) return false;
    m.w32(st + 0x10, end);
    const buf = (m.u32(st + 0xc) + pos) >>> 0;
    for (let k = 0; k < bytes.length; k++) m.w8((buf + k) >>> 0, bytes[k]);
    return true;
  }

  // A reference by id: the record's index (+8) as a 16-bit word, -1 for none.
  function refById(m, st, io, ref, what) {
    if (m.u8(st + 8) === 0) throw new NotPorted(what + ' reference not by id');
    return putU16(m, st, io, ref ? m.u32(ref + 8) : -1);
  }

  // 007388a0: a club reference: a mode byte, then by id the index (mode 0)
  function clubRef(m, st, io, club, mode) {
    if (m.u8(st + 8) === 0) throw new NotPorted('club reference not by id (00732130)');
    putU8(m, st, io, mode);
    if (mode === 2) throw new NotPorted('club reference mode 2 (00732130)');
    putU32(m, st, io, club ? m.u32(club + 8) : -1);
    if (mode === 1 && club) throw new NotPorted('club uid (vtable slot 2)');
    return true;
  }

  // The packs of the two dates in a FIXTURE (vtable slot 3)
  function packDate(m, st, io, d) {
    const fn = m.u32(m.u32(d) + 0xc);
    if (fn === SI_DATE_PACK) putU8(m, st, io, m.u8(d + 8));
    else if (fn !== SI_SHORT_DATE_PACK) throw new NotPorted('date pack ' + fn.toString(16));
    putU16(m, st, io, m.u16(d + 4));
    putU16(m, st, io, m.u16(d + 6));
  }

  // 0072c4d0 within the limits above
  function personRef(m, io, person, st, mode) {
    const notById = m.u8(st + 8) === 0;
    mode &= 0xff;
    if (mode === 0 && notById && m.u8(DATABASE + 0xac) !== 0) mode = 8;
    if (person === 0) {
      if (putU32(m, st, io, -1)) putU8(m, st, io, mode);
      return;
    }
    if (mode !== 0 || (notById && m.u8(DATABASE + 0xac) !== 0)) {
      throw new NotPorted('person reference mode ' + mode + ' (0072c4d0)');
    }
    if (putU32(m, st, io, m.u32(person + 8))) putU8(m, st, io, 0);
  }

  // 007b2ee0 FIXTURE pack by id; failed writes are not noticed (it returns 1)
  function packFixture(m, f, st, io, flag) {
    refById(m, st, io, m.u32(f + 4), 'competition (00732030)');
    refById(m, st, io, m.u32(f + 8), 'stadium (00414530)');
    putU8(m, st, io, m.u8(f + 0xc));
    const mode = (flag & 0xff) === 0 ? 0 : 2;
    clubRef(m, st, io, m.u32(f + 0x10), mode);
    putU8(m, st, io, m.u8(f + 0x14));
    putU8(m, st, io, m.u8(f + 0x15));
    clubRef(m, st, io, m.u32(f + 0x18), mode);
    putU8(m, st, io, m.u8(f + 0x1c));
    putU8(m, st, io, m.u8(f + 0x1d));
    packDate(m, st, io, f + 0x24);
    packDate(m, st, io, f + 0x30);
    putU16(m, st, io, m.u16(f + 0x38));
    personRef(m, io, m.u32(f + 0x20), st, 0);
    for (const o of [0x3c, 0x40, 0x44]) refById(m, st, io, m.u32(f + o), 'fixture (00414530)');
    for (const o of [0x48, 0x49, 0x4a]) putU8(m, st, io, m.u8(f + o));
    putU16(m, st, io, m.u16(f + 0x4c));
    for (const o of [0x4e, 0x4f, 0x50, 0x51]) putU8(m, st, io, m.u8(f + o));
    putU16(m, st, io, m.u16(f + 0x60));
    for (const o of [0x54, 0x58, 0x5c]) putU32(m, st, io, m.u32(f + o));
    return true;
  }

  // 007b3160 RESULT pack: the result id, both six score bytes (007b1d50),
  // then the FIXTURE
  function packResult(m, r, st, io, flag) {
    putU32(m, st, io, m.u32(r + 0x64));
    for (let k = 0; k < 6; k++) putU8(m, st, io, m.u8(r + 0x68 + k));
    for (let k = 0; k < 6; k++) putU8(m, st, io, m.u8(r + 0x6e + k));
    return packFixture(m, r, st, io, flag);
  }

  // io for stats-pack.js with a given write; people lists answered by
  // `personAt` (the fixtures' stand-in lists, or none)
  function makeIo(write, personAt) {
    const io = {
      write,
      personAt: personAt || (() => { throw new NotPorted('database people list'); }),
      personRef: (m, person, st, mode) => personRef(m, io, person, st, mode),
      worldPack(m, fn, obj, st, arg) {
        if (fn !== RESULT_PACK) throw new NotPorted('world pack ' + fn.toString(16));
        return packResult(m, obj, st, io, arg);
      },
    };
    return io;
  }

  // The fixtures' people lists (groups_p3m13.py PEOPLE_GET): entry `index`
  // of the pointer array at list +4.
  const fixturePersonAt = (m, list, index) => m.u32((m.u32(list + 4) + 4 * index) >>> 0);

  function memoryStream() {
    return makeIo(memoryWrite, fixturePersonAt);
  }

  // A stream for our own engine: a 16-byte header in its own segment (the
  // packers read its +4 and +8), the bytes collected in `out`.
  const HEADER = 0x7ffe0000;
  function recordStream(m, byId = true) {
    let seg = null;
    try { m.seg(HEADER, 16); seg = true; } catch (e) { seg = null; }
    if (!seg) m.addSegment(HEADER, new Uint8Array(16));
    m.w32(HEADER + 4, 1);
    m.w8(HEADER + 8, byId ? 1 : 0);
    const out = [];
    const io = makeIo((mm, st, bytes) => { out.push(...bytes); return true; });
    return { st: HEADER, io, out };
  }

  // MATCH_STATS (MATCH +0x90) packed by id, as match_stats_dt holds it
  // (without the 4 bytes the statistics manager adds).
  function packStatsRecord(m, match) {
    const { st, io, out } = recordStream(m, true);
    if (!SP.packMatchStats(m, m.u32(match + 0x90), st, io)) throw new Error('MATCH_STATS pack failed');
    return Uint8Array.from(out);
  }

  const api = { memoryStream, memoryWrite, recordStream, packStatsRecord, packResult, personRef, STATS_RECORD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMStatsWorld = api;
})(this);
