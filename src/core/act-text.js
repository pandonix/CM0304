// Batch 4a, sub-batch 4a-1: helpers on the match commentary's event codes
// (short ids 0x1f40..0x219b) and its event list, ported from cm0304.exe
// 4.1.5 and compared with it (tools/match-oracle/groups_p2a.py). The
// commentary object keeps 24-byte event records from offset 0 (count, a
// short, at +0x3a980), a pointer at +0x3b4e4 (to an object whose +0x58 byte
// and +0x7c record's flag word +0x1e pick variants) and its own RANDOM at
// +0x3b4e8 (draws not logged: they do not touch the match's RANDOM).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const b = v => (v ? 1 : 0);

  // 008eace0 (008e03d0): two records with the same bytes +0xc and +0xd.
  const sameKind = (m, a, c) => b(m.u8(a + 0xc) === m.u8(c + 0xc) && m.u8(a + 0xd) === m.u8(c + 0xd));
  // 008ead10 (008e0400): the same kind and also +0xe/+0xf, or +0xe -1 on either.
  function sameEvent(m, a, c) {
    if (m.u8(a + 0xc) !== m.u8(c + 0xc)) return 0;
    if (m.u8(a + 0xd) === m.u8(c + 0xd) && m.u8(a + 0xe) === m.u8(c + 0xe) && m.u8(a + 0xf) === m.u8(c + 0xf)) return 1;
    if (m.u8(a + 0xd) !== m.u8(c + 0xd)) return 0;
    return b(m.u8(a + 0xe) === 0xff || m.u8(c + 0xe) === 0xff);
  }
  // 008eabb0 (008e02a0): a weight class of the event code *p: 0, 1, 2 or 10.
  function codeClass(m, p) {
    const v = m.i16(p);
    if (v > 0x20de) {
      if (v === 0x2133 || v === 0x213f) return 2;
      if (v === 0x2158 || v === 0x216d || v === 0x2173) return 10;
      if ((v >= 0x215a && v <= 0x2162) || v === 0x2169 || v === 0x2172 || v === 0x219b) return 1;
      return 0;
    }
    if (v === 0x20de || v === 0x1f4a) return 10;
    if (v > 0x1f4a) {
      if (v < 0x1f56) {
        if (v === 0x1f55) return 10;
        if (v >= 0x1f4d && v <= 0x1f4f) return 1;
        if (v === 0x1f50) return 2;
        return 0;
      }
      return v === 0x20d1 ? 1 : 0;
    }
    switch (v) {
      case 0x1f40: case 0x1f47: case 0x1f48: return 1;
      case 0x1f43: case 0x1f44: case 0x1f49: return 2;
      case 0x1f45: return 10;
      default: return 0;
    }
  }
  // 008ea850 (008dff20): is the event code *p one of the main ones.
  const MAIN = new Set([0x1f40, 0x1f43, 0x1f45, 0x20d1, 0x20d2, 0x20d3, 0x20de, 0x2133, 0x213f, 0x2152, 0x1f4f,
    0x2158, 0x2169, 0x216d, 0x2172, 0x2173, 0x219b]);
  function mainCode(m, p) {
    const v = m.i16(p);
    return b(MAIN.has(v) || (v >= 0x1f48 && v <= 0x1f55) || (v >= 0x215a && v <= 0x2162) || (v >= 0x217d && v <= 0x2188));
  }
  // 008ea2e0 (008df9b0): among the last four records, the newest with code
  // `from` gets code `to`.
  function recode(m, t, from, to) {
    const n = m.i16(t + 0x3a980);
    const lo = (n - 5) | 0;
    let i = (n - 1) | 0;
    if (!(i > lo)) return;
    while (m.u16((t + Math.imul(i, 0x18)) >>> 0) !== (from & 0xffff)) {
      i = (i - 1) | 0;
      if (!(i > lo)) return;
    }
    m.w16((t + Math.imul(i, 0x18)) >>> 0, to);
  }
  // 008ea330 (008dfa00): one time in ten, swap the code *p for a variant
  // chosen by the flag word (+0x7c record, +0x1e) or a draw below the byte
  // +0x58 of the object at +0x3b4e4. Returns the (new) code.
  const VARIANTS = {
    0x1f41: [[2, 0x2180], [8, 0x2184]], 0x1f42: [[0x20, 0x217c]], 0x1f44: [[10, 0x2187]],
    0x1f48: [[10, 0x2181], [0x10, 0x2185], [0x20, 0x2186]], 0x1f49: [[1, 0x2182]], 0x1f4a: [[8, 0x2188]],
    0x1f4b: [[0x20, 0x217d], [2, 0x217e], [8, 0x2183]], 0x1f86: [[10, 0x2189]], 0x1fa2: [[10, 0x218a]],
    0x1fe6: [[10, 0x2193]], 0x1fee: [[0x19, 0x218d]], 0x205a: [[1, 0x2190], [8, 0x218e]],
    0x2150: [[10, 0x2197]], 0x216f: [[10, 0x2199]],
  };
  const DRAWN = { 0x1f8b: 0x218b, 0x1fa5: 0x2194, 0x1fbf: 0x218c, 0x211f: 0x217f, 0x2112: 0x2196 };
  function varyCode(m, t, p) {
    const rnd = t + 0x3b4e8;
    if (R.randomBelow(m, rnd, 10) !== 0) return m.i16(p);
    const v = m.i16(p);
    const src = () => m.u32(t + 0x3b4e4);
    // a single test reads the low byte only, a chain of tests the word
    const flags = (word) => (word ? m.u16 : m.u8).call(m, m.u32(src() + 0x7c) + 0x1e);
    if (DRAWN[v] !== undefined) {
      const k = m.i8(src() + 0x58);
      if (k > 1 && R.randomBelow(m, rnd, k) !== 0) { m.w16(p, DRAWN[v]); return m.i16(p); }
      if (v !== 0x2112) return m.i16(p);
      if (flags() & 10) m.w16(p, 0x2195);
      return m.i16(p);
    }
    const list = VARIANTS[v];
    if (list) {
      const f = flags(list.length > 1);
      for (const [mask, code] of list) {
        if (f & mask) { m.w16(p, code); break; }
      }
    }
    return m.i16(p);
  }

  const api = { sameKind, sameEvent, codeClass, mainCode, recode, varyCode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMActText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
