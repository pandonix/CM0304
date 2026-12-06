// In-match attribute values of a MATCH_PLAYER, ported from cm0304.exe 4.1.5
// (Chinese edition; first ported from 4.1.0, addresses of both are given).
//
// p is the address of a MATCH_PLAYER on the byte heap. Field offsets are
// the original's. Known meanings (see the cm0304-exe-re findings):
//   +0x68 MATCH, +0x6c MATCH_TEAM, +0x7bc + i attribute i (database order),
//   +0x80c CA, +0x8a4 condition-aware rating, +0xb34 consistency variation,
//   +0xb38 venue value, +0xb58 captain influence, +0xbb4.. cached attributes.
(function (root) {
  'use strict';
  const C = typeof require === 'function' ? require('./cint.js') : root.CInt;
  const R = typeof require === 'function' ? require('./random.js') : root.CMRandom;
  const { div } = C;

  // The rules a match plays by depend on the engine version of its MATCH
  // (u16 at +6; real 4.1.5 matches carry 0xe0) and on the byte at MATCH+8:
  // 4.1.5 tests "version >= 0xdb and that byte 0" in several places. In this
  // mode the attribute counts double in the rating blend, the consistency
  // modifier is left out and the fatigue rule changes (below).
  function newRules(m, p) {
    const match = m.u32(p + 0x68);
    return m.u16(match + 6) >= 0xdb && m.u8(match + 8) === 0;
  }

  // effective_attribute(index, flags): 4.1.5 008f8800 (4.1.0 008ee0b0).
  // Indices 12..36 blend the match rating in; every other attribute is
  // returned raw. Under the new rules (4.1.5 only) the attribute is doubled
  // before the blend.
  function effectiveAttribute(m, p, index, flags) {
    const idx = C.i8(index);
    let attr = m.i8(p + 0x7bc + idx);
    if (idx < 12 || idx > 36) return attr;
    if (newRules(m, p)) attr *= 2;
    if (flags & 0x800000) {
      return div(div(m.i16(p + 0x8a4), 2) + attr * 2 + div(m.i16(p + 0x80c), 2), 10);
    }
    if ((flags & 0x400000) === 0) return div(m.i16(p + 0x80c) + attr * 2, 10);
    return div(m.i16(p + 0x8a4) + attr * 2, 10);
  }

  // Round to the nearest multiple of 40, halves away from zero, then divide.
  const per40 = v => div(v + (v < 1 ? -20 : 20), 40);

  // The team's captain (a MATCH_PLAYER address) or 0. The captain's slot is
  // a byte of the MATCH_MANAGER (team+0x444): +0x8e4 in 4.1.5 (+0x8e0 in 4.1.0).
  function captainOf(m, p) {
    const team = m.u32(p + 0x6c);
    const idx = m.i8(m.u32(team + 0x444) + 0x8e4);
    return idx < 0 ? 0 : m.u32(team + 0x4cc + idx * 4);
  }

  // attribute_with_modifiers(index, flags): 4.1.5 008f88d0 (4.1.0 008ee170).
  // Effective attribute, through a response curve chosen by flags, minus a
  // penalty built from the flag-selected modifiers (scaled by 1/40 and
  // clamped), never below 1.
  function attributeWithModifiers(m, p, index, flags) {
    flags >>>= 0;
    const f = bit => (flags & bit) !== 0;
    const fresh = newRules(m, p);
    let mod = 0;
    // The consistency modifier only under the old rules (4.1.5).
    if (!fresh && f(0x4080)) mod = m.i32(p + 0xb34) << 1;
    if (f(0x4200)) mod = (mod - m.i32(p + 0xb40)) | 0;
    if (f(0x4400)) mod = (mod + div(m.i32(p + 0xb3c), 2)) | 0;
    if (f(0x4800)) {
      mod = (mod - (f(0x100000) ? div(m.i32(p + 0xb58), 2) : m.i32(p + 0xb58))) | 0;
    }
    if (f(0x5000)) mod = (Math.imul(m.i32(p + 0xb5c), 5) + mod) | 0;
    if (f(0x6000)) mod = (mod + m.i32(p + 0xb88)) | 0;
    const fatigue = () => (m.i32(p + 0xb8) - m.i32(p + 0xb4) + 1000000) | 0;
    // Fatigue. 4.1.5 checks 0x4000000 before 0x8 (4.1.0 the other way
    // round); under the new rules the /5000 step answers to 0x4008.
    if (f(0x10)) mod = (mod + div(fatigue(), 2500)) | 0;
    else if (f(0x4000000)) mod = (mod + div(fatigue(), 10000)) | 0;
    else if (fresh ? f(0x4008) : f(0x8)) mod = (mod + div(fatigue(), 5000)) | 0;
    if (f(0x6)) mod = div(mod, 2);

    const e = effectiveAttribute(m, p, index, flags);
    let curve;
    if (f(0x2000000)) curve = e << 1;
    else if (f(0x40)) curve = div(Math.imul(Math.imul(e, e), e), 200);
    else if (f(0x200000)) curve = div(Math.imul(e, e), 13);
    else if (f(0x1)) curve = div(e * 3, 2);
    else if (f(0x1000000)) curve = e + 5;
    else if (f(0x2)) curve = div(e, 2) + 10;
    else if (f(0x4)) curve = div(e, 2) + 5;
    else curve = e;

    if (f(0x20)) mod = (mod - 75) | 0;
    if (f(0x8000)) mod = (Math.imul(m.i32(p + 0xb5c), 5) + mod) | 0;
    mod = per40(mod);
    if (f(0x10000)) mod = (mod + m.i32(p + 0xb48)) | 0;
    if (f(0x20000)) mod = (mod + m.i32(p + 0xb4c)) | 0;
    if (f(0x40000)) mod = (mod + m.i32(p + 0xb50)) | 0;
    if (f(0x80000)) mod = (mod - m.i32(p + 0xb54)) | 0;

    // Clamp the penalty to [min(-10, lowCap), max(10, highCap)], where the
    // caps scale with the curve value (an eighth of it, plus 10).
    const low = div(-10 - curve, 8);
    const high = div(curve + 10, 8);
    const lowLimit = low < -9 ? low : -10;
    if (mod < lowLimit) {
      mod = low > -10 ? -10 : low;
    } else if (!f(0xd000)) {
      const highLimit = high > 9 ? high : 10;
      if (mod > highLimit) mod = high < 10 ? 10 : high;
    } else {
      const lead = div(m.i32(p + 0xb5c), 10);
      const leadCap = lead > 9 ? lead : 10;
      const highLimit = high < leadCap ? leadCap : high;
      if (mod > highLimit) mod = high < leadCap ? leadCap : high;
    }

    if (f(0x4100)) mod = (mod + per40(m.i32(p + 0xb38))) | 0;
    // Captain influence: blend this player's value with the captain's own
    // value for the same attribute, weighted by the captain's +0xbfc (0..50).
    // The decompiler shows the recursive call on `this`; the disassembly
    // passes the captain (mov ecx, ebp at 008ee559).
    if (f(0x100000)) {
      const cap = captainOf(m, p);
      if (p !== cap && cap !== 0) {
        const own = Math.max(1, (curve - mod) | 0);
        const led = attributeWithModifiers(m, cap, index, flags & 0xffefffff);
        const w = m.i32(cap + 0xbfc);
        return div((Math.imul(50 - w, own) + Math.imul(w, led)) | 0, 50);
      }
    }
    return Math.max(1, (curve - mod) | 0);
  }

  // 008edf90 roll_by_rating(roll, action). Picks the cached attribute for
  // the action; with roll set, a CA-weighted draw decides whether the result
  // comes from the upper half.
  function rollByRating(m, p, roll, action) {
    let base;
    if ((m.u8(p + 0x882) & 1) !== 0 && (action === 0x6b || action === 0x74)) {
      base = div(m.i32(p + 0xc28), 2);
    } else {
      switch (action) {
        case 0x69: case 0x6a: base = m.i32(p + 0xbc0); break;
        case 0x6b: case 0x6c: case 0x74: case 0x7c: case 0x7d: return 20;
        case 0x6e: case 0x6f: case 0x70: case 0x71: base = m.i32(p + 0xbe8); break;
        case 0x72: base = m.i32(p + 0xc04); break;
        case 0x75: base = m.i32(p + 0xc08); if (base < 11) base = 10; break;
        case 0x76: case 0x77: base = m.i32(p + 0xc08); break;
        default: base = m.i32(p + 0xbbc);
      }
    }
    if (C.i8(roll) === 0) return base;
    const ca = m.i16(p + 0x80c);
    const a = R.randLogged(m, p, 1000);
    const b = R.randLogged(m, p, div(ca * ca, 200));
    if (a < b) return (R.randLogged(m, p, div(base, 2)) + div(base, 2)) | 0;
    return R.randLogged(m, p, base);
  }

  // Contest rolls: rand(cached value + 2).
  const rollCached = off => (m, p) => R.randLogged(m, p, (m.i32(p + off) + 2) | 0);
  const rollFinishing = rollCached(0xbc4);  // 008e9960
  const rollTackling = rollCached(0xbdc);   // 008e9970
  const rollHeading = rollCached(0xbe8);    // 008e9980
  const rollLongShots = rollCached(0xc0c);  // 008e99d0
  const rollReflexes = rollCached(0xbe4);   // 008c3470

  const api = {
    newRules, effectiveAttribute, attributeWithModifiers, rollByRating, captainOf,
    rollFinishing, rollTackling, rollHeading, rollLongShots, rollReflexes,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMAttributes = api;
})(this);
