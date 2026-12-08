// How well a player suits a place in the side (P3-E, the 4d subtrees):
// 008f9510 (4.1.0 008eed60), the rating the team selection asks for each
// player and place, about 150,000 calls a match. Ported from cm0304.exe
// 4.1.5 (the target, plan D3) and compared with it block by block and whole
// (tools/match-oracle/groups_p3e.py). 4.1.0 runs the same code (one load is
// placed one instruction earlier).
//
// Arguments: `pos` the place's position flags (line bits 1 .. 0x40, side
// bits 0x80 .. 0x800, 0x1000), `opt` option bits, `duty` a 64-bit set of
// duties (lo, hi), `duty2` more duty bits, `pos2` a second place.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const Q = node ? require('./cached.js') : root.CMCached;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;      // the original's abs() scratch global
  const LAST = 0x00dbf11c;       // a scratch global the original leaves values in
  const TAB_A = 0x00d2af88, TAB_B = 0x00d2afb4;   // i16 by attribute value
  const SPLIT_HALF = 0x00ab5ec8, MV12_SCALE = 0x00bee8f8;   // doubles (0.5, 2/3)
  const BONUS_WIDE = 0x00d2af34, BONUS_BACK = 0x00d2aee4, BONUS_MID = 0x00d2ae94, BONUS_FWD = 0x00d2ae44;
  const OUT = -100000000;
  // the cap by +0x36c: [percent, at least this much off], one level lower
  // when the manager's +0x378 is 14
  const CAP = [[45, 55], [54, 46], [63, 37], [71, 29], [78, 22], [84, 16], [89, 11], [93, 7], [96, 4], [98, 2], [99, 1]];

  const b8 = v => (v << 24) >> 24;
  const max8 = (a, b) => (b8(b) > b8(a) ? b : a);
  const min8 = (a, b) => (b8(a) < b8(b) ? a : b);

  // 0071edd0 (the game's player data, at MATCH_PLAYER +0x7b0): the
  // position bits the player is rated for: the eight line positions at
  // +0xc.. rated at least 15 (else 14 .. down to 10, the first level any
  // reaches), 0x2000 for +0x4d, and the three sides at +0x15.. the same way.
  function positionBits(m, a) {
    let si = 0;
    const LINE = [[0xc, 1], [0xd, 2], [0xe, 4], [0xf, 8], [0x11, 0x20], [0x10, 0x10], [0x12, 0x40], [0x14, 0x1000]];
    for (let t = 15; ; ) {
      let n = 0;
      for (const [o, bit] of LINE) if (m.i8(a + o) >= t) { si |= bit; n++; }
      t--;
      if (n !== 0 || t < 10) break;
    }
    if (m.u8(a + 0x4d) !== 0) si |= 0x2000;
    const SIDE = [[0x15, 0x800], [0x16, 0x80], [0x17, 0x200]];
    for (let t = 15; ; ) {
      let n = 0;
      for (const [o, bit] of SIDE) if (m.i8(a + o) >= t) { si |= bit; n++; }
      t--;
      if (n !== 0 || t < 10) break;
    }
    return si & 0xffff;
  }

  // The attribute bytes the place ratings read (+0x7bc + i).
  const at = (m, p, i) => m.u8(p + 0x7bc + i);

  // The attribute a place rating looks up for place flags `f` (pos, or the
  // second place); `byte80` is the byte whose sign bit stands for 0x80 in
  // the later tests, `first` the flags of the first test of the 0x40 case
  // (the original tests pos there even for the second place). `last20`
  // is the attribute the 0x20 case with a side compares last. Returns the
  // attribute byte, or null for the cases handled apart.
  function placeAttr(m, p, f, first40, last20) {
    const w800 = (f & 0x800) !== 0, w80 = (f & 0x80) !== 0;
    // the side variant: start from `base`, take a wide or 0x80 attribute
    // pair (their smaller less `less`) when it beats it, then `last`
    const sided = (base, x, less, last) => {
      let al = at(m, p, base);
      const pair = c => {
        const dl = at(m, p, x), cl = at(m, p, c);
        const mn = min8(dl, cl);
        if (less ? b8(mn) - 5 > b8(al) : b8(mn) > b8(al)) { al = less ? (mn - 5) & 0xff : mn; return true; }
        return false;
      };
      if (!(w800 && pair(5 + 4))) {
        if (w80) pair(0xa);
      }
      return max8(al, at(m, p, last));
    };
    if (f & 8) return (w800 || w80) ? at(m, p, 7) : at(m, p, 3);
    if (f & 0x10) {
      if (!w800 && !w80) {
        if ((f & 0xffff) === 0x10) return max8(max8(at(m, p, 5), at(m, p, 4)), at(m, p, 3));
        let al = at(m, p, 4);
        if (m.i8(p + 0x7c1) > b8(al) + 5) al = (al - 5) & 0xff;
        const cl = at(m, p, 3);
        if (b8(cl) > b8(al) + 5) al = (cl - 5) & 0xff;
        return al;
      }
      return sided(4, 6, true, 5);
    }
    if (f & 0x20) {
      if (!w800 && !w80) {
        const bl = at(m, p, 5);
        const v = Mv.ftol((m.i8(p + 0x7c4) + b8(bl)) * A.f64(m, SPLIT_HALF)) & 0xff;
        return max8(v, bl);
      }
      return sided(5, 6, false, last20);
    }
    if (f & 0x40) {
      if (!(first40 & 0x800) && !(first40 & 0x80)) return at(m, p, 6);
      // the side tests themselves read f
      let al = at(m, p, 6);
      const pair = c => {
        const dl = at(m, p, 4), cl = at(m, p, c);
        const mn = min8(dl, cl);
        if (b8(mn) - 5 > b8(al)) { al = (mn - 5) & 0xff; return true; }
        return false;
      };
      if (!(w800 && pair(9))) {
        if (w80) pair(0xa);
      }
      return max8(al, at(m, p, 5));
    }
    return null;
  }

  // The place rating of the first place (added to r).
  function firstPlace(m, p, pos, tab, bits, r) {
    const T = a => m.i16((tab + 2 * b8(a)) >>> 0);
    if (pos & 1) return (r + Math.imul(m.i8(p + 0x7bc), m.i8(p + 0x7bc)) - 300) | 0;
    if (bits & 1) return (r - 200) | 0;
    if (pos & 2) return (r + m.i16((TAB_A + 2 * m.i8(p + 0x7bd)) >>> 0)) | 0;
    if (pos & 4) return (r + T(at(m, p, 2))) | 0;
    if ((pos & 0xffff) === 8) {
      return (r + T(max8(max8(max8(at(m, p, 7), at(m, p, 2)), at(m, p, 3)), at(m, p, 4)))) | 0;
    }
    const a = placeAttr(m, p, pos, pos, 5);
    if (a === null) return (r + 100) | 0;
    return (r + T(a)) | 0;
  }

  // The place rating of the second place.
  function secondPlace(m, p, pos2, pos, tab, bits) {
    const T = a => m.i16((tab + 2 * b8(a)) >>> 0);
    if (pos2 & 1) return (Math.imul(m.i8(p + 0x7bc), m.i8(p + 0x7bc)) - 300) | 0;
    if (bits & 1) return -200;
    if (pos2 & 2) return T(at(m, p, 1));
    if (pos2 & 4) return T(at(m, p, 2));
    if ((pos2 & 0xffff) === 8) return T(max8(max8(max8(at(m, p, 7), at(m, p, 2)), at(m, p, 3)), at(m, p, 4)));
    const a = placeAttr(m, p, pos2, pos, 4);
    if (a === null) return 100;
    return T(a);
  }

  // The side bonus of place flags f: from the side attributes.
  function sideBonus(m, p, f) {
    const ten = i => Math.imul(m.i8(p + 0x7bc + i) - 10, 10);
    const half = (i, field) => {
      let cl = div(m.i8(p + 0x7bc + i), 2) & 0xff;
      const al = at(m, p, 0xb);
      if (b8(al) > b8(cl)) cl = al;
      return (div(m.i32(p + field), 4) + Math.imul(b8(cl), 10) - 0x69) | 0;
    };
    if (f & 0x1000) return ten(8);
    if (f & 0x80) return ten(0xa);
    if (f & 0x100) return half(0xa, 0xc4c);
    if (f & 0x200) return ten(0xb);
    if (f & 0x400) return half(9, 0xc50);
    if (f & 0x800) return ten(9);
    return 100;
  }

  const mgrOf = (m, p) => m.u32(m.u32(p + 0x6c) + 0x444);
  const mv = (m, p, i) => Q.managerValue(m, mgrOf(m, p), i);
  const t = (v, d) => div(v | 0, d);

  // The extra for a duty set when the options ask for it (opt 0x8000).
  function dutyExtra(m, p, lo, hi, d2) {
    const g = o => m.i32(p + o);
    let e = 0;
    const e1 = (lo & 1) !== 0;
    if ((lo & 4) || (e1 && (d2 & 2))) {
      e += t(Math.imul(g(0xbd0), 10) - 10, 15) + t(g(0xbbc), 7);
    } else if ((lo & 8) || (e1 && (d2 & 4))) {
      e += t(Math.imul(g(0xbb0) - 10, 10), 25) + t(Math.imul(g(0x348) - 10, 10), 25) + t(Math.imul(g(0xb0) - 10, 10), 25);
    } else if ((lo & 0x10) || (e1 && (d2 & 8))) {
      e += t(Math.imul(g(0xbb0) - 10, 10), 15) + t(Math.imul(g(0x348) - 10, 10), 15) + t(Math.imul(g(0xb0) - 10, 10), 15);
    }
    if ((lo & 0x400) || ((lo & 0x80) && (d2 & 0x4000))) {
      const sq = o => {
        const v = (g(o) - 15) | 0;
        m.w32(DEBUG, v);
        return t(Math.imul(v, v > 0 ? v : -v), 25);
      };
      e += sq(0xb0);
      e += t(g(0xb8c), 10) + sq(0xbac);
    }
    if ((lo & 0x10000) || ((lo & 0x8000) && (d2 & 0x4000000))) e += t(g(0xba4), 7);
    else if ((lo & 0x20000) || ((lo & 0x8000) && (d2 & 0x8000000))) e += t(g(0xb9c), 7);
    if (hi & 8) e += m.i8(p + 0x7c4) + t(g(0xba8), 10) + t(g(0xb94), 9) - 20;
    if (hi & 0x20) e += t(g(0xb0) - 10, 2) + t(g(0xbc4), 15) + t(g(0xba8), 15);
    if (hi & 0x80) e += t(g(0xbec), 7);
    if (hi & 0x800) e += t(g(0xbd0) - 10, 3) + t(g(0xbb8) - 10, 2);
    if (lo & 0x40) e += t(g(0xba0) - 10, 2) + t(g(0xc0c), 14) + t(g(0xbc4), 14);
    return e | 0;
  }

  // The manager's view of a player he rates well (opt 0x1000).
  function managerView(m, p, pos, out) {
    const g = o => m.i32(p + o);
    const mg = mgrOf(m, p);
    const atLeast10 = v => (v > 10 ? v : 10);
    let e = atLeast10(t(Math.imul(mv(m, p, 4), g(0xbac) - 10), 3));
    e += atLeast10(t(Math.imul(mv(m, p, 4), g(0x354) - 10), 3));
    e += atLeast10(t(Math.imul(g(0x358) - 10, m.i32(mg + 0x358)), 3));
    if (!(pos & 1)) {
      const bl = (pos & 0x200) !== 0;
      const mvx = (i, o, d) => t(Math.imul(mv(m, p, i), g(o)), d);
      const mvd = (i, o, d) => t(Math.imul(mv(m, p, i), g(o) - 10), d);
      if (pos & 6) {
        e += mvx(7, 0xb9c, 40) - 10;
        e += mvd(0xa, 0xbac, 8) + mvx(0, 0xbc4, 350) + mvd(0, 0xba0, 10) + mvx(0, 0xbec, 500) + mvx(0, 0xba8, 250);
        if (bl) e += g(0xbb0) - 15;
      } else if (pos & 8) {
        e += mvx(7, 0xb9c, 40) - 10;
        e += mvd(0xa, 0xbac, 6) + t(g(0xbc4), 15) + mvd(0, 0xba0, 8) + mvx(0, 0xbec, 325) + mvx(0, 0xba8, 150);
        if (bl) e += t(g(0xbdc), 15) + g(0xbac) - 15;
      } else if (pos & 0x10) {
        e += mvx(7, 0xb9c, 60) - 10;
        e += mvd(0xa, 0xbac, 6) + t(g(0xbc4), 10) + mvd(0, 0xba0, 5) + mvx(0, 0xbec, 150) + mvx(0, 0xba8, 100);
        if (!bl) e += t(g(0xbc0), 15);
        else e += t(g(0xbdc), 15) + t(g(0xbbc), 15) + g(0xbac) - 15;
      } else if (pos & 0x20) {
        e += mvx(7, 0xb9c, 150) - 10;
        e += mvd(0xa, 0xbac, 8) + t(g(0xbc4), 8) + mvd(0, 0xba0, 4) + mvx(0, 0xbec, 150) + mvx(0, 0xba8, 75);
        if (!bl) e += t(g(0xbc0), 15);
        else e += t(g(0xba8), 15) + m.i8(p + 0x7c4) - 15;
      } else if (pos & 0x40) {
        e += mvx(7, 0xb9c, 400) - 10;
        e += mvd(0xa, 0xbac, 10) + t(g(0xbc4), 5) + mvd(0, 0xba0, 3) + mvx(0, 0xbec, 175) + mvx(0, 0xba8, 200);
        if (bl) {
          e += t(g(0xb94), 15) + g(0xbd0) + g(0x348) + t(g(0xbc4), 15) - 20;
          if (g(0xbec) > 30 && g(0x348) > 15) {
            e += t(Math.imul(Math.imul(t(g(0xbec), 3), g(0x350)), g(0x348)), 1500);
          }
        }
      }
      e |= 0;
    }
    if (m.u8(p + 0x7c2) !== 0 && (pos & 0x40)) {
      e = (e + t(Math.imul(mv(m, p, 3), (Math.imul(g(0x348), g(0xbb0)) - 200) | 0), 500)) | 0;
    }
    if (e === 0) return out;
    let d = t(Math.imul((100000 - Math.imul(out, 375)) | 0, e), 100000);
    if (d < -80) d = -80;
    else if (d > 80) d = 80;
    return (out + d) | 0;
  }

  // 008f9510 (008eed60) MATCH_PLAYER: the rating of player p for place
  // `pos` with options `opt`.
  function rating(m, p, pos, opt, dutyLo, dutyHi, x5, x6, duty2, pos2) {
    pos >>>= 0; opt >>>= 0; dutyLo >>>= 0; dutyHi >>>= 0; duty2 >>>= 0; pos2 >>>= 0;
    const mt = m.u32(p + 0x68);
    const M = div(m.i32(mt + 0x40), 10);
    let tab;
    if (m.i8(p + 0xb29) >= 0) tab = TAB_B;
    else if ((pos & 0xe) && (pos & 0x700) && (m.i8(p + 0x7bf) + m.i8(p + 0x7be) + m.i8(p + 0x7bd)) <= 5) tab = TAB_B;
    else tab = TAB_A;
    if (m.u8(p + 0x8a6) === 4) {
      const why = m.u8(p + 0x8a7);
      if (why !== 3 && why !== 4 && why !== 0) return OUT;
    }
    const md = b8(A.minuteByte(m, mt) - m.u8(m.u32(p + 0xc60) + 0x1f));
    const team_ = () => m.u32(p + 0x6c);   // read only where used (not before minute 45)
    if (md >= 45 && m.u8(team_() + 0x630) !== 0) {
      const f = m.u32(mt + 0x6c8);
      if ((f & 0x20) || !(f & 0x40)) {
        const n = m.i8(p + 0x388);
        for (let i = 0; i <= n; i++) if (m.u8(p + 0x390 + 0x14 * i) === 0x50) return OUT;
      }
    }
    const bits = C.i16(positionBits(m, p + 0x7b0));
    let r = bits === 0 ? -100 : 0;
    const k400 = opt & 0x400;
    let r2 = 0;
    if (!k400) {
      r = firstPlace(m, p, pos, tab, bits, r);
      r2 = ((pos2 & 0xffff) !== 0 && (pos2 & 0xffff) !== (pos & 0xffff)) ? secondPlace(m, p, pos2, pos, tab, bits) : 100;
    }
    if (opt & 0x200) {
      r = (r + 100) | 0;
    } else {
      const old = r;
      const d = r < 0 ? (2 - div(r, 50)) | 0 : 1;
      r = (r + div(sideBonus(m, p, pos), d)) | 0;
      if ((pos2 & 0xffff) !== 0 && (pos2 & 0xffff) !== (pos & 0xffff)) {
        r2 = (r2 + sideBonus(m, p, pos2)) | 0;
        r = div((r2 + 2 * r) | 0, 3);
      }
      if (old < ((r - old) | 0)) r = old;
    }

    // the figures the options add up (s over k of them)
    let k = 0, s = 0;
    if (opt & 0x40) { s = div(m.i16(p + 0x808), 50); k = 1; }
    if (opt & 0x10) { s = (s + div(m.i16(p + 0x806), 50)) | 0; k++; }
    if (opt & 0x20) { s = (s + div(m.i16(p + 0x80a), 50)) | 0; k++; }
    if (opt & 1) {
      let f = m.u32(mt + 0x6c8);
      let x = 0;
      if (!(f & 0x20) && (f & 0x40) && m.i8(p + 0x830) < 11 && (r >= 0 || m.i32(team_() + 0x568) >= 11)) x = -2000;
      const mg = m.u32(team_() + 0x444);
      let y = m.i32(mt + 0x44) !== 3 ? 85 : 55;
      y = (y - 2 * Q.managerValue(m, mg, 0x13)) | 0;
      if (y < 55) y = 55;
      f = m.u32(mt + 0x6c8);
      const st = m.u8(p + 0x8a6);
      if (!(f & 0x20) && (f & 0x40) && st === 8) x += 3500;
      if (st === 8) {
        const v = Math.imul((y - A.minuteByte(m, mt)) | 0, 150);
        y = v < 3000 ? v : 3000;
        x = (x + y) | 0;
        if (m.i8(p + 0x7bc) > 1) x = (x + 3500) | 0;
        else if (x < -2000) x = -2000;
      } else if (st === 1) {
        if (!(r < 0 && m.i32(team_() + 0x568) < 11)) {
          if (md < y) x = (x + (md * 5 - 400) * 8) | 0;
          if (x < 0 && m.u16(p + 0x882) === (pos & 0xffff)) {
            x = Math.imul(x, 3);
            if (r <= 100) r = 100;
          }
        }
      }
      k = (k + 1) & 0xff;
      s = (s + div((m.i32(p + 0xa8c) - Math.imul(b8(k) + 2, x)) | 0, 50)) | 0;
    }
    if (opt & 0x80) { s = (s + m.i32(p + 0x824)) | 0; k++; }
    if (opt & 0x100) { s = (s + m.i32(p + 0x828)) | 0; k++; }
    k &= 0xff;
    if (opt & 0x40000) {
      const v = m.i32(p + 0x81c);
      if (v > M) s = (s + Math.imul(div(Math.imul(v, 0xc35), 10000) - 0x15, b8(k))) | 0;
      else if (v > 0) s = (s + Math.imul(div(Math.imul(v, 0x186a), 10000) - 0x2a, b8(k))) | 0;
    }
    if (opt & 2) {
      const v = m.i32(p + 0x820);
      let c, a;
      if (v > ((M + 12) | 0) || v < M) { c = div(Math.imul(v, 25), 10); a = div(Math.imul(M, 5), 2); }
      else { c = div(Math.imul(v, 125), 100); a = div(Math.imul(M, 5), 4); }
      s = (s + Math.imul((c - a) | 0, b8(k))) | 0;
    }
    let out;
    if (b8(k) !== 0) {
      out = div(s, b8(k));
      if (out > 150) out = (div(Math.imul(out - 150, 15), 10) + 150) | 0;
      const q = m.i32(mgrOf(m, p) + 0x7f8);
      if (q !== 0) out = (C.rem(q, (C.rem(m.i32(p + 0xc), 20) + 1) | 0) + out - 10) | 0;
    } else {
      out = r;
    }
    if (opt & 8) out = (out + div(Math.imul(m.i8(p + 0x818), 8) - 0x50, 10)) | 0;
    if (m.u8(p + 0x833) === 8) {
      const e = md > 60 ? 60 : md;
      let h = div(r, 2);
      if (h < 25) h = 25;
      out = (out + div(Math.imul(60 - e, h), 60)) | 0;
    }
    if ((opt & 0x400000) && (pos & 0xffff) !== 0 && !k400 && m.u16(p + 0x834) === (pos & 0xffff)) {
      out = (out + 10000 - div(Math.imul(md, 10000), 100)) | 0;
    }
    if (opt & 0x8000) out = (out + dutyExtra(m, p, dutyLo, dutyHi, duty2)) | 0;
    out = (out + div(Math.imul(m.i32(p + 0xbfc) - 10, 10), 15)) | 0;

    // the cap by the level +0x36c
    let lv = m.i32(p + 0x36c);
    const h6 = div(Math.imul(out, 6), 100);
    if (lv < h6 - 5) lv = b8(h6 - 5);
    if (m.i32(p + 0x370) !== 0 && ((Math.imul(m.i32(p + 0x370), m.i32(p + 0x370)) + m.i32(p + 0x374)) | 0) > 5000) {
      lv = b8(lv > 5 ? lv : 5);
    }
    if ((lv >>> 0) <= 9) {
      const [pc, off] = CAP[lv + (m.i32(mgrOf(m, p) + 0x378) === 14 ? 0 : 1)];
      const c = div(Math.imul(out, pc), 100);
      out = (out - off) | 0;
      if (c < out) out = c;
    }

    if (!(opt & 0x800)) {
      let e = div((m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0, 100);
      const thr = m.u8(p + 0x8a9) ? 5750 : 3750;
      m.w32(LAST, thr);
      if (m.u16(mt + 6) >= 0xd5) {
        if (e < thr) {
          const g = (div(thr, 100) - div(e, 100)) | 0;
          out = (out - Math.imul(g, g)) | 0;
        }
      } else if (e < thr) {
        const v = (Math.imul((r - 250) | 0, 100) + e) | 0;
        return e >= 3500 ? v : (v - 500000) | 0;
      }
      if ((dutyLo & 0x400) || ((dutyLo & 0x80) && (duty2 & 0x4000))) e = div(Math.imul(e, e), 10000);
      if (e < 9000) out = (div(Math.imul(e, 3), 100) + out - 0x118) | 0;
      else out = (out - div((10000 - e) | 0, 100)) | 0;
    }
    if (opt & 0x8000000) {
      const f = m.u32(mt + 0x6c8);
      const slot = m.i8(p + 0x830);
      const yes = ((f & 0x20) || !(f & 0x40)) ? slot > 10 : slot < 11;
      if (yes) {
        const g = (100 - div(m.i16(p + 0x802), 100)) | 0;
        m.w32(LAST, g);
        out = (out + div(Math.imul(g, g), 10)) | 0;
        if (!(pos & 1) && !(bits & 1)) r = (div(r, 2) + 100) | 0;
      }
    }
    const mg = mgrOf(m, p);
    out = (out + div(m.i8(p + 0x774), 20) - div(m.i8(p + 0x775), 20)) | 0;
    out = (out - div(Q.personRelation(m, mg, p, 2), 2)) | 0;
    out = (out + div(Q.personRelation(m, mg, p, 1), 2)) | 0;
    if ((opt & 0x1000) && r >= 100) {
      if (m.i32(p + 0x384) <= 23) {
        out = (out + Mv.ftol((mv(m, p, 0xc) - 10) * A.f64(m, MV12_SCALE))) | 0;
      }
      out = managerView(m, p, pos, out);
    }
    if ((opt & 0x2000) && m.i32(p + 0xc) === m.i32(mg + 0x7e8)) out = (out + 100 - md) | 0;
    let rr = r;
    if (opt & 0x80000) {
      const b29 = m.i8(p + 0xb29);
      if (b29 >= 0 && md < 70 && (m.u16(mt + 6) < 0xd1 || r >= 0)) out = (out + Math.imul(30 - b29, 10)) | 0;
    }
    if (out < 0) {
      out = div(out, 5);
      rr = (rr + out) | 0;
    }
    out = (out + 50) | 0;
    if (rr < 0) {
      if (m.u16(mt + 6) >= 0xd1 && out > 200) {
        out = (div(out - 200, 5) + 200) | 0;
        if (out > 400) out = 400;
      }
      out = Math.imul(500 - out, rr);
    } else if (out < 1) {
      out = (out + rr) | 0;
    } else {
      out = div(Math.imul(rr, out) << 2, 5);
    }
    if (opt & 0x4000000) {
      if (pos & 1) return (out + 100000) | 0;
      if (m.u16(mt + 6) >= 0xd5 && (bits & 1)) return (out - 100000) | 0;
      const mgr = mgrOf(m, p);
      const lvl = m.i32(mgr + 0x884);
      if (pos & 6) return (out + m.i32(((pos & 0x880) ? BONUS_WIDE : BONUS_BACK) + 4 * lvl)) | 0;
      if (pos & 0x38) return (out + m.i32(BONUS_MID + 4 * lvl)) | 0;
      if (pos & 0x40) out = (out + m.i32(BONUS_FWD + 4 * lvl)) | 0;
    }
    return out;
  }

  const api = { rating, positionBits, OUT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSelectionRating = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
