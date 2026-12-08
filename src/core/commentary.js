// Commentary choices the player logic makes (P2-L, batch 4a). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
//
// These draws use the commentary RANDOM at MATCH+0x413d4, not the logged
// match RANDOM (+0x427b8): they never reach the random log.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const P = node ? require('./person.js') : root.CMPerson;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Q = node ? require('./cached.js') : root.CMCached;
  const { i16, div, mul } = C;

  const DEBUG = 0x00ea5a8c;   // scratch global the original's abs() spills to (4.1.0 00e907e4)
  const COMMENTARY_RANDOM = 0x413d4;

  const crand = (m, match, n) => R.randomBelow(m, (match + COMMENTARY_RANDOM) >>> 0, n);

  // 008fb5a0 (008f0df0): the commentary line for the player's (this) shot
  // or attempt, or -1 when commentary is off (MATCH+0x41da8). The player's
  // +0x8cc is the attempt kind, MATCH+0x1b0 its distance, +0x6d8 a goal
  // count, +0x1c0 the score margin, +0x1a4/+0x1ac/+0x1b4/+0x1bc time and
  // situation fields; +0x8f4 a second kind. "Facing the goal" is a heading
  // within 45 degrees of the line to the goal centre the player attacks.
  function shotLine(m, p) {
    const match = m.u32(p + 0x68);
    if (m.u8(match + 0x41da8) === 0) return -1;
    const away = () => {
      const side = m.u8(p + 0x5b) !== 0;
      const a = P.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), side ? m.i32(p + 0x78) : 0);
      return B.headingDifference(m, side ? 0 : 0xb4, a) > 0x2d;
    };
    const mt = () => m.u32(p + 0x68);
    const coin = (base) => i16(base + (crand(m, mt(), 2) !== 0 ? 1 : 0));
    // Two draws of 0..19: a duel between +0xc4c and +0xc50.
    const duel = (lo, hi, plain) => {
      if (m.u8(mt() + 0x1c5) !== 0) {
        const a = crand(m, mt(), 20), b = crand(m, mt(), 20);
        if (((b + m.i32(p + 0xc4c)) | 0) < ((m.i32(p + 0xc50) + a) | 0)) return lo;
      }
      if (m.u8(mt() + 0x1c5) === 0) {
        const a = crand(m, mt(), 20), b = crand(m, mt(), 20);
        if (((b + m.i32(p + 0xc4c)) | 0) > ((m.i32(p + 0xc50) + a) | 0)) return hi;
      }
      return plain;
    };
    const kind = m.i32(p + 0x8cc);
    if (kind === 0x12f) {
      if (crand(m, match, div(m.i32(match + 0x1b0), 10)) === 0) return 0x1fe0;
      if (m.i32(mt() + 0x1b0) > 0xfa) return coin(m.i32(mt() + 0x6d8) !== 0 ? 0x1fa5 : 0x1fa3);
      const turned = away();
      const goals = m.i32(mt() + 0x6d8);
      if (turned) return coin(goals !== 0 ? 0x1fb3 : 0x1fb1);
      return coin(goals !== 0 ? 0x1f8b : 0x1f89);
    }
    const second = () => m.i32(p + 0x8f4) === 0x2c1;
    if (kind === 0x132 || kind === 0x133 || kind === 0x134 || kind === 0x135 || kind === 0x137) {
      if (m.i32(match + 0x1b0) > 0xfa) return second() ? 0x1fae : 0x1faa;
      if (away()) return second() ? 0x1fbc : 0x1fb8;
      return second() ? 0x1f9c : 0x1f92;
    }
    if (kind === 0x131) {
      if (m.i32(match + 0x1b0) > 0xfa) return 0x1fa9;
      return away() ? 0x1fb7 : 0x1f91;
    }
    const r = m.i32(match + 0x1a0);
    if (r === 0x136 || r === 0x137) return 0x1f9d;
    if (kind === 0x130) {
      if (m.i32(match + 0x1b0) > 300) return 0x1faf;
      return away() ? 0x1fbd : 0x1fbe;
    }
    const goals = m.i32(match + 0x6d8);
    if (goals >= 5) {
      if (m.i32(match + 0x1b0) > 0xfa) return 0x1fab;
      if (away()) return 0x1fb9;
      return duel(0x1f94, 0x1f95, 0x1f93);
    }
    if (goals > 1) {
      if (m.i32(match + 0x1b0) > 0xfa) return 0x1fac;
      if (away()) return 0x1fba;
      return duel(0x1f97, 0x1f98, 0x1f96);
    }
    const margin = m.i32(match + 0x1c0);
    m.w32(DEBUG, margin);
    const absMargin = margin > 0 ? margin : -margin | 0;
    const m2 = mt();
    const dist = m.i32(m2 + 0x1b0);
    let lim = (0x36 - div(dist, 5)) | 0;
    if (lim < 9) lim = 9;
    if (absMargin > lim && dist > 0xb4) {
      if (dist > 0xfa) return 0x1fa7;
      return away() ? 0x1fb5 : 0x1f8d;
    }
    if (m.u8(m2 + 0x1c4) !== 0) {
      if (dist > 0xfa) return 0x1fa8;
      if (away()) return 0x1fb6;
      return duel(0x1f8f, 0x1f90, 0x1f8e);
    }
    // Late in the match (+0x1bc >= 600) with +0x1ac above 15 (compared as a
    // double; integers make it "> 15").
    if (m.i32(m2 + 0x1bc) >= 600 && m.i32(m2 + 0x1ac) > 15) {
      const d = (m.i32(m2 + 0x1a4) - m.i32(p + 0x80)) | 0;
      m.w32(DEBUG, d);
      const ad = d > 0 ? d : -d | 0;
      if (ad >= 0x1e) return 0x2213;
    }
    const m3 = mt();
    const late = m.i32(m3 + 0x1bc);
    if (late >= 600 && m.i32(m3 + 0x1b4) < 3 && m.i32(m3 + 0x1ac) < 10) {
      if (m.i32(m3 + 0x1b0) > 0xfa) return 0x1fa2;
      if (away()) return 0x1fb0;
      return duel(0x1f87, 0x1f88, 0x1f86);
    }
    if (late < 0x28a || !(m.i32(m3 + 0x1ac) > 15)) return 0x1f81;
    if (m.i32(m3 + 0x1b0) > 0xfa) return 0x1fad;
    if (away()) return 0x1fbb;
    return duel(0x1f9a, 0x1f9b, 0x1f99);
  }

  // 008fdcb0 (008f3500): may the player (this) be given the commentary
  // line `line` (a short id) now? 0 when commentary is off, the id is not
  // in 8000..0x2217 or the line was already used for his side (a byte per
  // side and id at MATCH+0x3fee5). Ids without a rule here are always
  // allowed. The rules look at the minute, the player's +0xa8c rating, his
  // record c60 (+0xe, +0x12, +0x13, +0x14, +0x16, +0x1f, +0x34), recent
  // events in his list at +0x388/+0x390 ('V' entries, kind at +3) and a few
  // commentary draws.
  function lineAllowed(m, p, line) {
    const match = m.u32(p + 0x68);
    if (m.u8(match + 0x41da8) === 0) return 0;
    line = i16(line);
    if (line < 8000 || line > 0x2217) return 0;
    if (m.u8((match + mul(m.i8(p + 0x74), 0x2d8) + line + 0x3fee5) >>> 0) !== 0) return 0;
    const rating = () => m.i32(p + 0xa8c);
    const rec = () => m.u32(p + 0xc60);
    const minute = () => A.minuteByte(m, m.u32(p + 0x68));
    const form = () => (minute() - m.i8(rec() + 0x1f)) | 0;
    const rand = n => crand(m, m.u32(p + 0x68), n);
    // A recent 'V' entry of one of the kinds.
    const hasEvent = test => {
      const n = m.i8(p + 0x388);
      if (n < 0) return 0;
      let i = 0;
      do {
        const e = (p + mul(i, 20)) >>> 0;
        if (m.u8(e + 0x390) === 0x56 && test(m.i8(e + 0x393))) return 1;
        i = (i + 1) << 24 >> 24;
      } while (i <= n);
      return 0;
    };
    // Fresh, rested and not overused: a rating ceiling growing with form.
    const fresh = () => {
      const r = rec();
      if (m.u8(r + 0xe) !== 0 || m.u8(r + 0x14) !== 0 || m.i8(p + 0x818) > 8 || m.u8(r + 0x34) > 2) return false;
      return true;
    };
    const ceiling = () => {
      const v = (mul(form(), 0x21) + 0xfa0) | 0;
      return v > 0x1964 ? 0x1964 : (mul(form(), 0x21) + 0xfa0) | 0;
    };
    const perMatch = () => div(form(), m.u8(rec() + 0x12));
    switch (line) {
      case 0x219e:
        if (!fresh() || rating() > ceiling()) return 0;
        return hasEvent(k => (k >= 2 && k <= 4) || k === 7);
      case 0x219f:
        if (rating() < ((rand(2000) + 7000) | 0)) return 0;
        return hasEvent(k => k === 0x1b);
      case 0x21a0:
        if (m.i16(p + 0x870) < 0x5a) return 0;
        if (rating() <= ((rand(2000) + 7000) | 0)) return 0;
        return hasEvent(k => k >= 2 && k <= 9 && k !== 6);
      case 0x21a1: {
        if (m.u8(rec() + 0x12) <= 4) return 0;
        const r = rand(6);
        if (perMatch() >= ((r + 0xc) | 0)) return 0;
        return hasEvent(k => k === 0x23);
      }
      case 0x21a2: {
        const g = m.u8(rec() + 0x12);
        if (g >= 3 || g === 0) return 0;
        const r = rand(0x19);
        if (minute() <= ((r + 0x32) | 0)) return 0;
        if (perMatch() <= 0x1e) return 0;
        return hasEvent(k => k === 0x24);
      }
      case 0x21b0:
        if (rating() <= ((rand(1000) + 8000) | 0)) return 0;
        return hasEvent(k => k === 0x19);
      case 0x21b1:
        if (!fresh() || rating() > ceiling()) return 0;
        return hasEvent(k => k === 0x19);
      case 0x21b2:
        if (!fresh() || rating() > ceiling()) return 0;
        return hasEvent(k => k === 0x1a);
      case 0x21b3:
        if (rating() <= ((rand(1000) + 8000) | 0)) return 0;
        return hasEvent(k => k === 0x1a);
      case 0x21b4:
        if (rating() < ((rand(2000) + 7000) | 0)) return 0;
        return hasEvent(k => k === 1 || k === 0x1d);
      case 0x21b5:
        if (rating() <= ((rand(1000) + 8000) | 0)) return 0;
        return m.u32(p + 0x848) === 0 ? 1 : 0;
      case 0x21b6:
        if (rating() <= ((rand(2000) + 0x1c52) | 0)) return 0;
        if (m.u8(rec() + 0xe) !== 1) return 0;
        if (form() <= 0x41) return 0;
        return m.u32(p + 0x848) === 0 ? 1 : 0;
      case 0x21b7:
        if (m.u32(p + 0x848) !== 0 || !fresh()) return 0;
        if (form() < 0x37) return 0;
        return rating() > ceiling() ? 0 : 1;
      case 0x21b8: {
        if (rating() >= 0x1964) return 0;
        if (m.u8(rec() + 0x16) <= rand(3)) return 0;
        if ((m.u8(p + 0x882) & 4) === 0) return 0;
        const e = m.i8(p + 0x7be);
        if (e <= ((rand(4) + 0xf) | 0)) return 0;
        if (m.u8(rec() + 0xe) !== 0) return 0;
        if (m.i8(p + 0x818) >= rand(6)) return 0;
        const r = rand(0x32);
        return form() > ((r + 0x1e) | 0) ? 1 : 0;
      }
      case 0x21fd: {
        if (Q.teamCompare(m, m.u32(p + 0x6c), 0, false)) return 0;
        const s = (m.i32(p + 0xb80) + m.i32(p + 0xb7c) + m.i32(p + 0xb78) + m.i32(p + 0xb74)) | 0;
        if (s >= 0x1e && rating() >= 0x26ac) return 1;
        return s >= 0x3c && rating() >= 0x2328 ? 1 : 0;
      }
      case 0x2200: {
        if (Q.teamCompare(m, m.u32(p + 0x6c), 0, false)) return 0;
        if ((m.u8(p + 0x882) & 0x38) === 0) return 0;
        if (m.i32(p + 0xb74) <= 0x46) return 0;
        const a = rating();
        if (a < 8000) return 0;
        // Nobody else, on either side, in the same form and rating band.
        const rival = (t, skip) => {
          const n = m.u8(t + 0x528);
          for (let i = 0; i < n; i++) {
            const q = m.u32(t + 0x4cc + 4 * i);
            if (skip && q === (p >>> 0)) continue;
            if (m.i32(q + 0xb74) > 0x3c && m.i32(q + 0xa8c) > ((a - 1000) | 0)) return true;
          }
          return false;
        };
        if (rival(m.u32(p + 0x70), false)) return 0;
        return rival(m.u32(p + 0x6c), true) ? 0 : 1;
      }
      case 0x2204: {
        if (form() < 0x3c || rating() < 8000 || m.i32(p + 0xbac) <= 10) return 0;
        const r = rec();
        return (mul(m.u8(r + 0x14), 3) + m.u8(r + 0x34) + m.u8(r + 0x13)) > 5 ? 1 : 0;
      }
      case 0x2205: {
        if (minute() <= 0x14 || rating() < 7000) return 0;
        if (m.u8(m.u32(p + 0x6c) + 0x630) === 0) return m.i8(p + 0x874) <= 0 ? 1 : 0;
        return m.i32(p + 0x370) < 5 ? 1 : 0;
      }
      default:
        return 1;
    }
  }

  const api = { shotLine, lineAllowed, COMMENTARY_RANDOM };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCommentary = api;
})(this);
