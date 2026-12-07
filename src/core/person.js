// MATCH_PERSON setup and small helpers used at kick-off, ported from
// cm0304.exe 4.1.5 (first ported from 4.1.0). Ported from the disassembly: the decompiled C loses the
// `this` of several calls in this area.
//
// A MATCH_PERSON (base of MATCH_PLAYER) keeps, among others:
//   +0x14 its position history (a PERSON_POS_CONTAINER from the global pool)
//   +0x38/+0x3c current x/y, +0x42 heading, +0x68 MATCH, +0x6c own team,
//   +0x70 opposing team, +0x74 side (0/1), +0x78..+0x84 pitch dimensions.
(function (root) {
  'use strict';
  const C = typeof require === 'function' ? require('./cint.js') : root.CInt;
  const R = typeof require === 'function' ? require('./random.js') : root.CMRandom;
  const { div } = C;

  // The global pool of position histories, a T_DEL_STEP_ARRAY of pointers:
  // +0 vftable, +4 data, +8 count (i16), +0xc capacity (i16).
  const POOL = 0x00eecadc;  // 4.1.0 00ed7834
  const POOL_VFTABLE = 0x00c42f9c;  // 4.1.0 00c31e0c
  const HISTORY_SIZE = 0x10684;
  const HISTORY_IN_USE = 0x10680;

  // 008de690: the pool's constructor (run at program start).
  function initPool(m) {
    m.w32(POOL + 4, 0);
    m.w16(POOL + 8, 0);
    m.w16(POOL + 0xc, 0);
    m.w32(POOL, POOL_VFTABLE);
  }

  // 0050a9a0: T_DEL_STEP_ARRAY::get, element i of a step array (vftable
  // slot 9). The method is shared by every step array, so it works on
  // `self` (ecx), not only on the position-history pool.
  function stepArrayGet(m, self, i) {
    i = C.i16(i);
    if (i < 0 || i >= m.i16(self + 8)) throw new Error('step array index out of range');
    return m.u32(m.u32(self + 4) + i * 4);
  }
  function poolGet(m, i) { return stepArrayGet(m, POOL, i); }

  // 008cc730: take a free position history from the pool, or make one.
  function allocPositionHistory(m) {
    const count = m.i16(POOL + 8);
    for (let i = 0; C.i16(i) < count; i++) {
      const h = poolGet(m, i);
      if (m.u8(h + HISTORY_IN_USE) === 0) {
        m.w8(h + HISTORY_IN_USE, 1);
        return h;
      }
    }
    const h = m.malloc(HISTORY_SIZE);
    for (let o = 0; o < HISTORY_SIZE; o += 4) m.w32(h + o, 0);
    m.w8(h + HISTORY_IN_USE, 1);
    const cap = m.i16(POOL + 0xc);
    if (m.i16(POOL + 8) === cap) {
      const grown = C.i16(cap + 40);
      m.w16(POOL + 0xc, grown);
      m.w32(POOL + 4, m.realloc(m.u32(POOL + 4), grown << 2));
    }
    const n = m.i16(POOL + 8);
    m.w32(m.u32(POOL + 4) + n * 4, h);
    m.w16(POOL + 8, n + 1);
    return h;
  }

  // Round half away from zero to tenths: (v ± 5) / 10.
  const tenths = v => div(v < 0 ? v - 5 : (v !== 0 ? v + 5 : 0), 10);
  const ANGLE_CENTRE = 0x00de1bd8;   // angle_lookup_table[150][200] (4.1.0 00dcc930)
  const ANGLE_DEBUG = 0x00ea5a8c;    // a global the function also writes (4.1.0 00e907e4)

  // 008c6080: heading in degrees (0..359) from (x0, y0) towards (x1, y1),
  // looked up in angle_lookup_table by the offset in tenths. Small offsets
  // are scaled up first so the lookup keeps its resolution.
  function angleTo(m, x0, y0, x1, y1) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    if (x0 === x1 && y0 === y1) return 0;
    let dx = (x1 - x0) | 0, dy = (y1 - y0) | 0;
    let a = tenths(dx), b = tenths(dy);
    let scale = false;
    if (a === 0) {
      if (b !== 0 && x0 !== x1) {
        m.w32(ANGLE_DEBUG, b);
        if (Math.abs(b) < 20) scale = true;
      }
      if (!scale) {
        let sx = 0, sy = 0;
        while (b === 0) {
          sx = (sx + dx * 5) | 0;
          sy = (sy + dy * 5) | 0;
          a = tenths(sx);
          b = tenths(sy);
          if (a !== 0) break;
        }
      }
    } else if (b === 0 && y0 !== y1) {
      m.w32(ANGLE_DEBUG, a);
      if (Math.abs(a) <= 19) scale = true;
    }
    if (scale) {
      a = tenths(Math.imul(dx, 5));
      b = tenths(Math.imul(dy, 5));
    }
    return m.u16(ANGLE_CENTRE + (a * 400 + b) * 2);
  }

  // 008bba10: put the person at (x, y) facing `heading` (-1: face the
  // target point at +0x80/+0x78), and reset its motion state.
  function placeAt(m, p, x, y, heading) {
    const hist = m.u32(p + 0x14);
    if (hist === 0) return;
    m.w32(hist, x);
    m.w32(p + 0x38, x);
    m.w32(p + 0x48, x);
    m.w32(hist + 4, y);
    m.w32(p + 0x3c, y);
    m.w32(p + 0x4c, y);
    m.w16(p + 0x62, 0);
    if (C.i16(heading) === -1) {
      const ty = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
      heading = angleTo(m, x, y, m.i32(p + 0x80), ty);
    }
    m.w16(hist + 0x10, heading);
    m.w16(p + 0x42, heading);
    m.w16(p + 0x28, heading);
    m.w16(p + 0x58, heading);
    m.w16(p + 0x50, heading);
    m.w32(p + 0x44, 0);
    m.w32(hist + 0xc, 0);
    m.w32(p + 0x54, 0);
    m.w32(hist + 0x18, 0);
    m.w32(hist + 0x14, 0);
    m.w32(p + 0xb8, 0);
    m.w8(p + 0x40, 0);
    m.w8(hist + 8, 0);
    const t = m.i32(m.u32(p + 0x68) + 0xb0);
    m.w32(p + 0x34, t);
    m.w32(p + 0x2c, t);
    m.w32(p + 0x24, t);
  }

  // init_for_match, 4.1.5 008c6b80 (4.1.0 008bccc0): attach the person to
  // `match` and reset its per-match state.
  // In a full match (MATCH+8 == 0) it also gets a position history.
  function initForMatch(m, p, match) {
    m.w32(p + 0x68, match);
    if (m.u8(match + 8) === 0) {
      m.w32(p + 0x14, allocPositionHistory(m));
      m.w8(p + 0x18, 0);
      placeAt(m, p, 0, 0, 0);
    }
    const mt = m.u32(p + 0x68);
    m.w8(p + 0x784, 0);              // 4.1.5 (4.1.0: +0x7a8)
    m.w8(p + 0x11, 0);
    m.w32(p + 0x54, 0);
    m.w16(p + 0x50, 0);
    m.w16(p + 0x58, 0);
    m.w32(p + 0x64, 0);
    m.w32(p + 0x20, -1);
    m.w32(p + 0x1c, -1);
    m.w32(p + 0x48, -1);
    m.w32(p + 0x4c, -1);
    m.w8(p + 0x10, 0xff);
    const info = m.u32(mt + 0x7c);
    m.w32(p + 0x78, m.i32(info + 8) - 1);
    m.w32(p + 0x7c, m.i32(info + 0xc) - 1);
    m.w32(p + 0x80, m.i32(info + 0x10));
    m.w32(p + 0x348, 2);
    m.w32(p + 0x350, 2);
    m.w32(p + 0x84, m.i32(info + 0x14));
    m.w32(p + 0x34c, 1);
    m.w32(p + 0xb0, 1);
    m.w32(p + 0x30, 0);
    m.w32(p + 0xb8, 0);
    m.w8(p + 0xbc, 0);
    m.w32(p + 0xc0, 0);
    m.w8(p + 0x5b, 0);
    m.w8(p + 0x5a, 0);
    m.w16(p + 0x60, 15);
    m.w32(p + 0x344, 3);
    m.w32(p + 0xb4, 1000000);
    for (let o = 0; o < 0xa0 * 4; o += 4) m.w32(p + 0xc4 + o, 0);
    for (const o of [0x88, 0x94, 0x90, 0xa8, 0xa4, 0x98, 0x8c]) m.w32(p + o, 0);
    m.w8(p + 0xac, 0);
    m.w8(p + 0xad, 0);
    for (let o = 0x774; o <= 0x77b; o++) m.w8(p + o, 0);
    m.w32(p + 0x77c, 0);
    m.w32(p + 0x780, 0);
    m.w32(p + 0xa0, -1);
    m.w32(p + 0x9c, -1);
  }

  // 008b97c0: store eight bytes at +4..+0xb of a small record.
  function setBytes8(m, rec, bytes) {
    for (let i = 0; i < 8; i++) m.w8(rec + 4 + i, bytes[i]);
  }

  // 00951f90 / 00951fd0: a team's relationship value with the player
  // (entries at +0x34, stride 0x14: type byte, value byte at +2, person id
  // at +4; count at +0x2d). Type 1 and type 2 respectively; 0 if none.
  function teamRelation(m, team, player, type) {
    const n = m.i8(team + 0x2d);
    for (let i = 0; i < n; i++) {
      const e = team + 0x34 + i * 0x14;
      // The player's id is read only at an entry of the type (0095e2da).
      if (m.i8(e) === type && m.i32(player + 0xc) === m.i32(e + 4)) return m.i8(e + 2);
    }
    return 0;
  }

  // shares_name, 4.1.5 00901550 (4.1.0 008f6da0): does a team-mate or an
  // opponent share this player's name?
  // (Compares the name at +0x798; used to choose how commentary names him.)
  function sharesName(m, p) {
    const crt = typeof require === 'function' ? require('./crt.js') : root.CMCrt;
    const str = s => m.u32(m.u32(s + 4) + 8);
    for (let side = 0x88; side < 0x90; side += 4) {
      for (let i = 0; i < m.i8(m.u32(p + 0x6c) + 0x564); i++) {
        const other = m.u32(m.u32(m.u32(p + 0x68) + side) + 0x44c + i * 4);
        // 4.1.5: the name at +0x798 (4.1.0 +0x790), a wide string, wcscoll.
        if (other !== p && crt.wcscoll(m, str(other + 0x798), str(p + 0x798)) === 0) return 1;
      }
    }
    return 0;
  }

  // 008f71c0: spread a value randomly according to the player's experience
  // (+0x384 age?, +0xc3c, +0xc40 cached person attributes).
  function spreadByExperience(m, p, v) {
    let k = (m.u8(p + 0x882) & 0x3e) ? 4 : 3;
    const age = m.i32(p + 0x384), a = m.i32(p + 0xc3c), b = m.i32(p + 0xc40);
    if ((age < 20 && a < 6) || (age < 24 && a < 10)) k--;
    if (a > 15) k++;
    if (b > 10) k++;
    if (k > 1) {
      const q = div(v, k);
      return v < 0 ? R.randRangeLogged(m, p, v, q) : R.randRangeLogged(m, p, q, v);
    }
    return k > 0 ? div(v, k) : v;
  }

  const api = {
    POOL, POOL_VFTABLE, initPool, poolGet, allocPositionHistory, angleTo, placeAt,
    initForMatch, setBytes8, teamRelation, sharesName, spreadByExperience, stepArrayGet,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPerson = api;
})(this);
