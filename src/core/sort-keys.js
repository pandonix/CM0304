// The four position comparators the team selection hands to qsort
// (P3-Q), with the three +0x882 flag tests only they and a few
// unported callers use. Each comparator gets two pointers to player
// pointers; a null player sorts after any other. Each player gets a
// rating, the larger rating sorts first, and equal ratings fall back to
// the person id (+0xc): b's id less a's.
//
// +0x882 bits as these keys read them: 1 a player to keep out of the
// position (-100), 6 / 8 / 0x30 / 0x38 / 0x40 groups of role bits, 0x80
// .. 0x800 the positions the role bits name, 0x700 the "any line" bits.
(function (root) {
  'use strict';
  const A = typeof require === 'function' ? require('./act-common.js') : root.CMActCommon;

  const b = v => (v ? 1 : 0);
  const f882 = (m, p) => m.u16(p + 0x882);
  // 0095cee0 (4.1.0 00950bb0): bit 8 of +0x882 and any of `mask`.
  const flag8 = (m, p, mask) => { const v = f882(m, p); return b((v & 8) !== 0 && (v & mask & 0xffff) !== 0); };
  // 008f3ee0 (4.1.0 008e9820): any of 0x30 and any of `mask`.
  const flag30 = (m, p, mask) => { const v = f882(m, p); return b((v & 0x30) !== 0 && (v & mask & 0xffff) !== 0); };
  // 008f3e60 (4.1.0 008e97a0): any of 0x38, any of 0x700 and any of `mask`.
  const flag38Line = (m, p, mask) => {
    const v = f882(m, p);
    return b((v & 0x38) !== 0 && (v & 0x700) !== 0 && (v & mask & 0xffff) !== 0);
  };

  // Ratings from +0xc08: 10 more for the bit pair (8 with `pos`) or the
  // `pos` role tests; otherwise +0xc08 itself above 15, else less 10, 20 or
  // 30 by the first of the bits `a`, 0x200 that is set.
  function c08Key(pos, a) {
    return (m, p) => {
      const f = f882(m, p);
      if (f & 1) return -100;
      const k = m.i32(p + 0xc08);
      if (((f & 8) !== 0 && (f & pos) !== 0) || A.flag882Low(m, p, pos) || flag30(m, p, pos)) return (k + 10) | 0;
      if (k > 15) return k;
      if (f & a) return (k - 10) | 0;
      if (f & 0x200) return (k - 20) | 0;
      return (k - 30) | 0;
    };
  }
  // Ratings from -+0xbb0: 50 more for the role tests of `pos`, else 25
  // more for bit 0x40 with a line bit and `hi`, 10 for the same with 0x200
  // or for 0x38 with a line bit and 0x200, 20 less for any of 6.
  // `own(f)` is the comparator's own first test.
  function bb0Key(pos, hi, own) {
    return (m, p) => {
      const f = f882(m, p);
      let k = -m.i32(p + 0xbb0) | 0;
      if (own(f) || ((f & 6) !== 0 && (f & 0x700) === 0 && (f & pos) !== 0) || flag8(m, p, pos) || flag30(m, p, pos)) {
        return (k + 0x32) | 0;
      }
      if (A.flag882High(m, p, hi)) k = (k + 0x19) | 0;
      else if (A.flag882High(m, p, 0x200) || flag38Line(m, p, 0x200)) k = (k + 10) | 0;
      else if (A.flag882Any(m, p, 6)) k = (k - 0x14) | 0;
      return k;
    };
  }
  function larger(key) {
    return (m, a, c) => {
      const pa = m.u32(a), pb = m.u32(c);
      if (pa === 0) return 1;
      if (pb === 0) return -1;
      const ka = key(m, pa), kb = key(m, pb);
      if (ka === kb) return (m.i32(pb + 0xc) - m.i32(pa + 0xc)) | 0;
      return (kb - ka) | 0;
    };
  }

  // 0096c1e0 (4.1.0 0095fa80): +0xc08 for the 0x800 position.
  const byC08Wide = larger(c08Key(0x800, 0x400));
  // 0096c300 (4.1.0 0095fba0): +0xc08 for the 0x80 position.
  const byC08Centre = larger(c08Key(0x80, 0x100));
  // 0096c420 (4.1.0 0095fcc0): -+0xbb0 for the 0x80 position; its own
  // test is 0x38 with 0x100.
  const byBb0Centre = larger(bb0Key(0x80, 0x100, f => (f & 0x38) !== 0 && (f & 0x100) !== 0));
  // 0096c5d0 (4.1.0 0095fe70): -+0xbb0 for the 0x800 position; its own
  // test is 0x38 with a line bit and 0x400.
  const byBb0Wide = larger(bb0Key(0x800, 0x400, f => (f & 0x38) !== 0 && (f & 0x700) !== 0 && (f & 0x400) !== 0));

  const COMPARATORS = {
    0x0096c1e0: byC08Wide, 0x0096c300: byC08Centre, 0x0096c420: byBb0Centre, 0x0096c5d0: byBb0Wide,
  };

  const api = { flag8, flag30, flag38Line, byC08Wide, byC08Centre, byBb0Centre, byBb0Wide, COMPARATORS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSortKeys = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
