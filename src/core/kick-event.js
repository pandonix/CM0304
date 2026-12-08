// The commentary event code of a player's kick (P2-L5b, batch 4a). Ported
// from cm0304.exe 4.1.5 (the target, plan D3) and compared with it function
// by function (tools/match-oracle/groups_p2l5b.py). Addresses are 4.1.5
// entry points; the 4.1.0 partner follows in brackets.
//
// 4.1.0 -> 4.1.5: the only change is the MATCH field handed to 0095dd70 on
// the "kept the ball at the spot" result (+0xa0f54 in 4.1.0, +0xa0f5c in
// 4.1.5); every other difference is a moved address.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const G = node ? require('./geometry.js') : root.CMGeometry;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)

  // The original stores each difference in DEBUG before taking its size.
  function absNoted(m, d) {
    d |= 0;
    m.w32(DEBUG, d);
    return d < 1 ? -d | 0 : d;
  }
  const i16 = v => (v << 16) >> 16;

  // Result bits (the original's ebx).
  const LOW = 1, HIGH = 2, SHORT = 4, LONG_OPEN = 8, LONG = 0x10, NO_TARGET = 0x20, RESTART = 0x40;
  const CROSS = 0x80, CORNER = 0x100000;
  const TARGET_FLAG = 0x8000;
  const IN_BOX = 0x400000, POST_A = 0x800000, POST_B = 0x1000000;
  const FWD = 0x10000, BACK = 0x20000, LEFT = 0x40000, RIGHT = 0x80000;
  const TOWARD_GOAL = 0x2000000;
  // 0x200000 is tested below but never set (dead in the original too).
  const NEVER = 0x200000;

  // The per-height tables: [mask that must be all set, code] in the
  // original's order, then single bits, then the fallback.
  const PAIRS = [0x211000, 0x221000, 0x241000, 0x281000, 0x601000, 0xa01000, 0x1201000,
    0x11000, 0x21000, 0x41000, 0x81000, 0x401000, 0x801000, 0x1001000,
    0x210000, 0x220000, 0x240000, 0x280000, 0x600000, 0xa00000, 0x1200000];
  const SINGLES = [FWD, BACK, LEFT, RIGHT, IN_BOX, POST_A, POST_B];
  const TABLES = {
    [LOW]: [0x2037, 0x203a, 0x2038, 0x2039, 0x203b, 0x203c, 0x203d, 0x2029, 0x202c, 0x202a, 0x202b,
      0x202d, 0x202e, 0x202f, 0x2030, 0x2033, 0x2031, 0x2032, 0x2034, 0x2035, 0x2036,
      0x2022, 0x2025, 0x2023, 0x2024, 0x2026, 0x2027, 0x2028],
    [HIGH]: [0x2053, 0x2056, 0x2054, 0x2055, 0x2057, 0x2058, 0x2059, 0x2045, 0x2048, 0x2046, 0x2047,
      0x2049, 0x204a, 0x204b, 0x204c, 0x204f, 0x204d, 0x204e, 0x2050, 0x2051, 0x2052,
      0x203e, 0x2041, 0x203f, 0x2040, 0x2042, 0x2043, 0x2044],
    [SHORT]: [0x206f, 0x2072, 0x2070, 0x2071, 0x2073, 0x2074, 0x2075, 0x2061, 0x2064, 0x2062, 0x2063,
      0x2065, 0x2066, 0x2067, 0x2068, 0x206b, 0x2069, 0x206a, 0x206c, 0x206d, 0x206e,
      0x205a, 0x205d, 0x205b, 0x205c, 0x205e, 0x205f, 0x2060],
    [LONG]: [0x20a7, 0x20aa, 0x20a8, 0x20a9, 0x20ab, 0x20ac, 0x20ad, 0x2099, 0x209c, 0x209a, 0x209b,
      0x209d, 0x209e, 0x209f, 0x20a0, 0x20a3, 0x20a1, 0x20a2, 0x20a4, 0x20a5, 0x20a6,
      0x2092, 0x2095, 0x2093, 0x2094, 0x2096, 0x2097, 0x2098],
    [LONG_OPEN]: [0x208b, 0x208e, 0x208c, 0x208d, 0x208f, 0x2090, 0x2091, 0x207d, 0x2080, 0x207e, 0x207f,
      0x2081, 0x2082, 0x2083, 0x2084, 0x2087, 0x2085, 0x2086, 0x2088, 0x2089, 0x208a,
      0x2076, 0x2079, 0x2077, 0x2078, 0x207a, 0x207b, 0x207c],
  };
  // The fallback when no entry matched, by table (dist is MATCH +0x124).
  const FALLBACK = {
    [LOW]: bits => ((bits & POST_B) ? 0x2028 : 0x1f67),
    [HIGH]: bits => ((bits & POST_B) ? 0x2044 : 0x1f67),
    [SHORT]: bits => ((bits & NEVER) ? 0x1f6c : 0x1f69),
    [LONG]: (bits, dist) => ((bits & NEVER) && dist >= 18 ? 0x1f6e : 0x1f6a),
    [LONG_OPEN]: (bits, dist) => ((bits & NEVER) && dist < 10 ? 0x1f6c : 0x1f6b),
  };

  function fromTable(t, bits, dist) {
    const codes = TABLES[t];
    for (let i = 0; i < PAIRS.length; i++) if ((bits & PAIRS[i]) === PAIRS[i]) return codes[i];
    // the LOW and HIGH tables fold the POST_B single into their fallback
    const n = t === LOW || t === HIGH ? SINGLES.length - 1 : SINGLES.length;
    for (let i = 0; i < n; i++) if (bits & SINGLES[i]) return codes[PAIRS.length + i];
    return FALLBACK[t](bits, dist);
  }

  // Crosses (0x69 / 0x6a): [mask, code], then (bits & 0x4200) picks the fallback.
  const CROSSES = [[0x3500, 0x20c1], [0x5500, 0x20c2], [0x3900, 0x20c3], [0x5900, 0x20c4],
    [0x3100, 0x20bf], [0x5100, 0x20c0], [0x2500, 0x20bb], [0x4500, 0x20bc], [0x2900, 0x20bd],
    [0x4900, 0x20be], [0x2100, 0x20b9], [0x4100, 0x20ba], [0x3600, 0x20cd], [0x5600, 0x20ce],
    [0x3a00, 0x20cf], [0x5a00, 0x20d0], [0x3200, 0x20cb], [0x5200, 0x20cc], [0x2600, 0x20c7],
    [0x4600, 0x20c8], [0x2a00, 0x20c9], [0x4a00, 0x20ca], [0x2200, 0x20c5]];
  const NO_TARGET_CODES = [[FWD, 0x20ae], [BACK, 0x20b1], [LEFT, 0x20af], [RIGHT, 0x20b0],
    [IN_BOX, 0x20b2], [POST_A, 0x20b3], [POST_B, 0x20b4]];

  // 00904df0 (008fa560) on a person: in the box at the far end.
  const inFarBox = (m, q) => A.farBox(m, q, m.i32(q + 0x48), m.i32(q + 0x4c), 0xb4, 0xdc);

  // 0090ccc0 (00901d40): the event code for the kick player `p` is making
  // (kind +0x8cc, MATCH kick record +0x118 .. +0x14c: target point +0x11c /
  // +0x120, distance +0x124 / +0x128, receiver +0x14c). 0xffff (-1) when
  // the match has no commentary. A short 16-bit result (the original leaves
  // garbage in the high half of eax on most paths).
  function kickEventCode(m, p) {
    const mt = m.u32(p + 0x68);
    if (m.u8(mt + 0x41da8) === 0) return -1;
    const kind = m.i32(p + 0x8cc);
    if (kind === 0x79) return m.i32(mt + 0xb0) !== 0 ? 0x1f74 : 0x212f;
    if (kind === 0x7b) {
      const q = m.u32(mt + 0x1f8);
      return q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x70) ? 0x20e7 : 0x2211;
    }
    const goalY = () => (m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78));

    // A free kick or throw taken where the player himself stopped the ball:
    // the team value +0x598 moves and the code says so.
    let kept = false;
    const ball = m.u32(mt + 0x68);
    if (m.u32(ball + 0x3ef0) === m.u32(p + 0x70) ||
        (m.i32(ball + 0x3efc) !== 0 && m.i32(m.u32(mt + 0x68) + 0x3ef8) >= m.i32(mt + 0xb0))) {
      if (absNoted(m, m.i32(mt + 0x6d0) - m.i32(p + 0x80)) <= 0x32 &&
          absNoted(m, m.i32(mt + 0x6d4) - goalY()) < 0x1e &&
          m.i32(p + 0x988) > ((m.i32(mt + 0xb0) - 4) | 0)) kept = true;
    }
    if (!kept && absNoted(m, m.i32(mt + 0x6d0) - m.i32(p + 0x80)) <= 0x28 &&
        absNoted(m, m.i32(mt + 0x6d4) - goalY()) < 0x14 &&
        m.i32(p + 0x988) > ((m.i32(mt + 0xb0) - 2) | 0) &&
        m.u8(p + 0x8af) === 0 && (m.u8(p + 0x882) & 1) === 0) kept = true;
    if (kept) {
      A.addTeam598(m, m.u32(p + 0x70), m.i32(mt + 0xa0f5c));
      return 0x1ffd;
    }

    let bits = 0;
    if (kind >= 0x6e && kind <= 0x71) {
      bits = RESTART;
    } else {
      const d = m.i32(mt + 0x128);
      if (d >= 0x64 && d <= 0x12c && m.i32(mt + 0x138) > 8) bits = m.i32(mt + 0x6d8) > 1 ? HIGH : LOW;
    }

    // A receiver in the far box, level with or outside the kicker, close: a
    // square ball in front of goal.
    let q = m.u32(mt + 0x14c);
    if (q !== 0 && m.u8(mt + 0x144) === 0 && inFarBox(m, q) &&
        absNoted(m, m.i32(q + 0x48) - m.i32(p + 0x80)) < 0x50 && inFarBox(m, p)) {
      const px = m.i32(p + 0x48), qx = m.i32(m.u32(mt + 0x14c) + 0x48), cx = m.i32(p + 0x80);
      const between = (px > qx && qx > cx) || (px < qx && qx < cx);
      if (!between && m.i32(mt + 0x128) < 0xa0 && m.i32(mt + 0x124) < 10) return 0x2021;
    }

    const tx = m.i32(mt + 0x11c), ty = m.i32(mt + 0x120);
    const h = i16(Mv.headingTo(m, p, tx, ty));
    if (m.u8(p + 0x5b) !== 0) {
      if (h >= 0x5a && h <= 0x10e && m.i32(mt + 0x120) < 0 &&
          m.i32(mt + 0x11c) >= 0 && m.i32(mt + 0x11c) <= m.i32(p + 0x7c)) bits |= TOWARD_GOAL;
    } else if ((h < 0x5a || h > 0x10e) && m.i32(mt + 0x120) > m.i32(p + 0x78) &&
               m.i32(mt + 0x11c) >= 0 && m.i32(mt + 0x11c) <= m.i32(p + 0x7c)) {
      bits |= TOWARD_GOAL;
    }

    const kind2 = m.i32(p + 0x8cc);
    if (kind2 === 0x72 || kind2 === 0x69 || kind2 === 0x6a) {
      bits |= kind2 === 0x72 ? CORNER : CROSS;
      const near = absNoted(m, m.i32(mt + 0x11c) - Mv.goalSideNear(m, p));
      if (near < absNoted(m, m.i32(mt + 0x11c) - m.i32(p + 0x80))) {
        bits |= 0x400;
      } else {
        const far = absNoted(m, m.i32(mt + 0x11c) - Mv.goalSideFar(m, p));
        if (far < absNoted(m, m.i32(mt + 0x11c) - m.i32(p + 0x80))) bits |= 0x800;
      }
    } else {
      const d = m.i32(mt + 0x128);
      if (d <= 0x96) bits |= SHORT;
      else if (d < 0x1c2 || m.i32(mt + 0x124) <= 0xf || m.u8(mt + 0x144) !== 0) bits |= LONG_OPEN;
      else bits |= LONG;
    }

    q = m.u32(mt + 0x14c);
    if (q === 0) bits |= NO_TARGET;
    else if (m.u8(q + 0x882) & 1) bits |= TARGET_FLAG;
    const dist = m.i32(mt + 0x124);
    if (dist > 15) bits |= 0x100;
    else if (dist <= 5 && m.i32(mt + 0x138) < 4) bits |= 0x200;
    if (m.i32(p + 0x988) === m.i32(mt + 0xb0)) bits |= 0x1000;
    if (P.besidePost(m, p, m.i32(p + 0x48), 1)) bits |= 0x2000;
    else if (P.besidePost(m, p, m.i32(p + 0x48), 0)) bits |= 0x4000;

    const at = () => [m.i32(mt + 0x11c), m.i32(mt + 0x120)];
    let x, y;
    if (!inFarBox(m, p) && q !== 0 && inFarBox(m, q) &&
        ([x, y] = at(), A.farBox(m, p, x, y, 0xb4, 0xdc))) {
      bits |= IN_BOX;
    } else if (!P.besidePost(m, p, m.i32(p + 0x48), 1) &&
               ([x, y] = at(), P.besidePost(m, p, x, 1)) &&
               ([x, y] = at(), A.nearFarEnd(m, p, y, 0x1c2))) {
      bits |= POST_A;
    } else if (!P.besidePost(m, p, m.i32(p + 0x48), 0) &&
               ([x, y] = at(), P.besidePost(m, p, x, 0)) &&
               ([x, y] = at(), A.nearFarEnd(m, p, y, 0x1c2))) {
      bits |= POST_B;
    } else {
      const ky = m.i32(mt + 0x120), py = m.i32(p + 0x4c);
      const up = m.u8(p + 0x5b) !== 0;
      if (up ? ky > ((py + 100) | 0) : ky < ((py - 100) | 0)) bits |= FWD;
      else if (up ? ky < ((py - 100) | 0) : ky > ((py + 100) | 0)) bits |= BACK;
      const kx = m.i32(mt + 0x11c), px = m.i32(p + 0x48);
      if (up ? kx < ((px - 100) | 0) : kx > ((px + 100) | 0)) bits |= LEFT;
      else if (up ? kx > ((px + 100) | 0) : kx < ((px - 100) | 0)) bits |= RIGHT;
    }

    if (bits & RESTART) {
      if (bits & TARGET_FLAG) return 0x2148;
      if (m.i32(p + 0x8cc) === 0x6e) {
        const last = m.u32(mt + 0x42410);
        if ((last === 0 || m.u32(last + 0x6c) !== m.u32(p + 0x6c)) &&
            (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) ||
             ((A.flag882Any(m, p, 6) & 0xffff) && A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2)))) {
          return (bits & TOWARD_GOAL) ? 0x210d : 0x1f6f;
        }
      }
      if (bits & NO_TARGET) return 0x1f71;
      if (bits & FWD) return 0x20b5;
      if (bits & BACK) return 0x20b8;
      if (bits & LEFT) return 0x20b6;
      return (bits & RIGHT) ? 0x20b7 : 0x1f6d;
    }
    if (q !== 0) {
      const w = m.i32(p + 0x7c), px = m.i32(p + 0x48), kx = m.i32(mt + 0x11c);
      if (((((w - px) | 0) < 100 && ((w - kx) | 0) < 100) || (px < 100 && kx < 100)) &&
          A.pastOf84(m, p, m.i32(mt + 0x120)) && m.i32(mt + 0x128) >= 0x96 && (bits & FWD)) return 0x220c;
    }
    if (bits & TARGET_FLAG) {
      if (m.i32(mt + 0x128) > 0x12c) return 0x214c;
      if (bits & BACK) return 0x214a;
    }
    switch (m.i32(p + 0x8cc)) {
      case 0x68: return 0x2157;
      case 0x6b: case 0x6c: case 0x7c: return (bits & TOWARD_GOAL) ? 0x210e : 0x1f70;
      case 0x6d:
        if (G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) && A.pressureField(m, p, 0x8b0, false) !== 0) {
          return 0x1f70;
        }
        return A.wideAttacking(m, p, m.i32(mt + 0x11c)) ? 0x21e5 : 0x21e6;
      case 0x73: return 0x1f7d;
      case 0x74: return m.u8(p + 0x8ad) !== 0 ? 0x2134 : 0x1f7e;
      case 0x75: case 0x76: case 0x77: return 0x1f7b;
      case 0x7d: return 0x220d;
      default: break;
    }
    if ((bits & NO_TARGET) === 0) {
      for (const t of [LOW, HIGH, SHORT, LONG, LONG_OPEN]) if (bits & t) return fromTable(t, bits, dist);
    }
    if (bits & CORNER) {
      if (q !== 0) {
        const r = m.u32(mt + 0x14c);
        if (Mv.distanceTo(m, p, m.i32(r + 0x48), m.i32(r + 0x4c), 1) < 200) return 0x2130;
      }
      const r = m.u32(mt + 0x14c);
      if (r === 0 || inFarBox(m, r) || P.notInOwnEndBox(m, r)) return 0x1f80;
      return 0x2131;
    }
    if (bits & CROSS) {
      if (q !== 0 && P.sideInEnd(m, p, 0) < 2) return 0x21e7;
      for (const [mask, code] of CROSSES) if ((bits & mask) === mask) return code;
      return (bits & 0x4200) === 0x4200 ? 0x20c6 : 0x1f73;
    }
    if (bits & NO_TARGET) {
      for (const [bit, code] of NO_TARGET_CODES) if (bits & bit) return code;
    }
    return 0x1f72;
  }

  const api = { kickEventCode };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickEvent = api;
})(this);
