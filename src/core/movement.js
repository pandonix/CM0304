// MATCH_PERSON position helpers, the ball holder's position and the
// pressure on the ball holder, ported from cm0304.exe 4.1.5 (the target,
// plan D3) and compared with it function by function (tools/match-oracle,
// groups_p1m.py). Addresses are 4.1.5 entry points; the 4.1.0 partner
// follows in brackets.
//
// MATCH_PERSON fields used here (see person.js for the rest):
//   +0x14 position history: one 0x1c-byte entry per tick from +0x24
//         (x, y, byte +8, int +0xc, heading short +0x10, int +0x14, int +0x18)
//   +0x24 tick of entry 0      +0x34 tick of the last entry
//   +0x38/+0x3c where the person is heading for, +0x40 a byte, +0x42 heading
//   +0x44 an int kept with the target
//   +0x48/+0x4c where the person is now, +0x50 heading now (short)
//   +0x5b the side's direction flag (byte)   +0x68 MATCH
//   +0x78/+0x7c pitch length - 1 / width - 1, +0x80 goal centre x
//   +0xb4 energy, +0xc0 sum of the ring +0xc4 (160 ints, one per tick)
//   +0x30, +0x348 values the pace helpers combine
// MATCH_PLAYER fields read by the pressure calculation:
//   +0x64, +0x882 flag byte, +0x8a1/+0x8a2/+0x8af flags, +0x8b0 pressure,
//   +0x8b4 nearest opponent, +0x8b8/+0x8b9/+0x8ba counts, +0xac8 list of
//   opponents in front, +0x8f4 current action, +0x9bb "pressure is up to
//   date", +0x9ba, +0x9c8/+0x9cc, +0xbb8, +0xbd0.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const { div, i16 } = C;
  const ball = () => (node ? require('./ball.js') : root.CMBall);

  const HIST = 0x1c;
  const DEBUG = 0x00ea5a8c;          // global several helpers store a difference in (4.1.0 00e907e4)
  const FEET = 0x00dbf120;           // ball_at_feet_offsets: 5 (x, y) pairs per degree, 12 bytes each (4.1.0 00da9e78)
  const ANGLE_TABLE = 0x00dc4588;    // angle_lookup_table[0][0] (4.1.0 00daf2e0)
  const ANGLE_CENTRE = 0x00de1bd8;   // angle_lookup_table[150][200] (4.1.0 00dcc930)
  const SQRT_TABLE = 0x00e74d48;     // si_sqrt_table (4.1.0 00e5faa0)
  const TEMP_A = 0x00dbf118;         // scratch globals the engine leaves values in (4.1.0 00da9e70)
  const TEMP_B = 0x00dbf11c;         // (4.1.0 00da9e74)

  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }
  const now = (m, p) => m.i32(m.u32(p + 0x68) + 0xb0);
  const histAt = (m, p, tick) => (m.u32(p + 0x14) + Math.imul((tick - m.i32(p + 0x24)) | 0, HIST)) >>> 0;
  const max0 = v => (v > 0 ? v : 0);

  // A MATCH object's random draw reported to its logger (network sync).
  function logged(m, match, v) {
    if (m.u32(match + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // ---- small field helpers --------------------------------------------------

  // 008c54c0 (008bb7a0) / 008c54d0 (008bb7b0): the y of the goal line at
  // one end, by the side's direction flag: +0x78 or 0.
  const endYFlipped = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
  const endYUnflipped = (m, p) => (m.u8(p + 0x5b) === 0 ? m.i32(p + 0x78) : 0);
  // 008c54e0 (008bb7c0): energy less the value at +0xb8.
  const energyMargin = (m, p) => (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0;
  // 008c54f0 (008bb7d0): flag 0x40 together with any of 0x700 in the u16 at +0x882.
  const flag882 = (m, p) => ((m.u16(p + 0x882) & 0x40) !== 0 && (m.u16(p + 0x882) & 0x700) !== 0 ? 1 : 0);
  // 008c6120 (008bc260): is this person the one at MATCH+0x70?
  const isMatch70 = (m, p) => (p === m.u32(m.u32(p + 0x68) + 0x70) ? 1 : 0);
  // 008c61e0 (008bc320) / 008c6200 (008bc340): 40 beside the goal centre x,
  // on the far / near side from the person.
  const goalSideFar = (m, p) => (m.i32(p + 0x48) < m.i32(p + 0x80) ? m.i32(p + 0x80) - 40 : m.i32(p + 0x80) + 40) | 0;
  const goalSideNear = (m, p) => (m.i32(p + 0x80) < m.i32(p + 0x48) ? m.i32(p + 0x80) - 40 : m.i32(p + 0x80) + 40) | 0;
  // 008c6220 (008bc360): the touchline x on the person's side of the goal centre.
  const touchlineX = (m, p) => (m.i32(p + 0x48) < m.i32(p + 0x80) ? 0 : m.i32(p + 0x7c));
  // 008c6240 (008bc380): y a goal depth (MATCH+0xa0da0) behind one end.
  function behindEndY(m, p) {
    const depth = m.i32(m.u32(p + 0x68) + 0xa0da0);
    return m.u8(p + 0x5b) === 0 ? (depth + m.i32(p + 0x78)) | 0 : -depth | 0;
  }
  // 008c6260 (008bc3a0): 120 inside one end.
  const insideEndY = (m, p) => (m.u8(p + 0x5b) === 0 ? (m.i32(p + 0x78) - 120) | 0 : 120);
  // 008c6a10 (008bcb50): MATCH+0x78.
  const match78 = (m, p) => m.i32(m.u32(p + 0x68) + 0x78);

  // Tiredness step from the energy sum +0xc0: 0 below 1600, then one per
  // 20, at most 10.
  function tiredStep(m, p) {
    const k = div(Math.imul((m.i32(p + 0xc0) - 0x640) | 0, 10), 200);
    return k < 1 ? 0 : (k > 9 ? 10 : k);
  }
  // 008c6280 (008bc3c0)
  function paceA(m, p) {
    const k = tiredStep(m, p);
    const v = (Math.imul((50 - m.i32(p + 0x30)) | 0, 3) + div(Math.imul((m.i32(p + 0x348) - k) | 0, 3), 2)) | 0;
    if (m.u16(m.u32(p + 0x68) + 6) < 0xd7 || v > 30) return v;
    return 30;
  }
  // 008c6300 (008bc440)
  function paceB(m, p) {
    const k = tiredStep(m, p);
    const v = ((div(Math.imul((m.i32(p + 0x348) - k) | 0, 3), 2) - m.i32(p + 0x30)) + 100) | 0;
    if (m.u16(m.u32(p + 0x68) + 6) > 0xd6 && v < 31) return 30;
    return v;
  }
  // 008c6370 (008bc4b0)
  const paceC = (m, p) => (70 - tiredStep(m, p)) | 0;

  // ---- random helpers on a person's MATCH ------------------------------------

  // 008c5580 (008bb860): MATCH method, a draw in [lo, hi) (either order).
  function matchRandRange(m, match, a, b) {
    let lo = a, hi = b;
    if (b < a) { lo = b; hi = a; }
    const v = (R.randomBelow(m, match + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    return logged(m, match, v);
  }
  // 008c6960 (008bcaa0): a draw below n * 100, reported, then in whole units.
  function randHundredths(m, p, n) {
    const match = m.u32(p + 0x68);
    const v = logged(m, match, R.randomBelow(m, match + R.MATCH_RANDOM, Math.imul(n, 100)));
    return div(v, 100);
  }
  // 008c69b0 (008bcaf0): the same over [a * 100, b * 100), either order.
  function randRangeHundredths(m, p, a, b) {
    const match = m.u32(p + 0x68);
    let lo = Math.imul(a, 100), hi = Math.imul(b, 100);
    if (hi < lo) { const t = lo; lo = hi; hi = t; }
    const v = logged(m, match, (R.randomBelow(m, match + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0);
    return div(v, 100);
  }
  // 008c6b20 (008bcc60): a draw below +0xba8 + 2, reported.
  function randBa8(m, p) {
    const match = m.u32(p + 0x68);
    return logged(m, match, R.randomBelow(m, match + R.MATCH_RANDOM, (m.i32(p + 0xba8) + 2) | 0));
  }

  // ---- the position history ---------------------------------------------------

  // 008c5980 (008bbac0): where the person is at `tick`: from the history
  // before the last entry's tick, else the current target. Gives x, y, a
  // byte, the heading (short) and two ints; `moved` is 1 when that point is
  // not where the person stands now (the return value).
  function positionValues(m, p, tick) {
    const last = m.i32(p + 0x34);
    if (tick < last) {
      const e = (m.u32(p + 0x14) + Math.imul(max0((tick - m.i32(p + 0x24)) | 0), HIST)) >>> 0;
      const x = m.i32(e), y = m.i32(e + 4);
      return {
        moved: x === m.i32(p + 0x48) && y === m.i32(p + 0x4c) ? 0 : 1, history: true,
        x, y, b: m.u8(e + 8), h: m.u16(e + 0x10), a: m.i32(e + 0xc), c: m.i32(e + 0x14),
      };
    }
    const x = m.i32(p + 0x38), y = m.i32(p + 0x3c);
    return {
      moved: x === m.i32(p + 0x48) && y === m.i32(p + 0x4c) ? 0 : 1, history: false,
      x, y, b: m.u8(p + 0x40), h: m.u16(p + 0x42), a: m.i32(p + 0x44), c: m.i32(histAt(m, p, last) + 0x14),
    };
  }
  // The same written through out-pointers in the original's order.
  function positionAt(m, p, out, tick) {
    const v = positionValues(m, p, tick);
    m.w32(out.x, v.x);
    m.w32(out.y, v.y);
    if (v.history) { m.w8(out.b, v.b); m.w16(out.h, v.h); } else { m.w16(out.h, v.h); m.w8(out.b, v.b); }
    m.w32(out.a, v.a);
    m.w32(out.c, v.c);
    return v.moved;
  }

  // 008c5a80 (008bbbc0): the current target into *x, *y; true once the
  // last history tick is not after the match tick.
  function target(m, p, px, py) {
    m.w32(px, m.i32(p + 0x38));
    m.w32(py, m.i32(p + 0x3c));
    return m.i32(p + 0x34) <= now(m, p) ? 1 : 0;
  }

  // 008c5ab0 (008bbbf0): bring the ring of recent loads up to the match
  // tick (from the tick down to MATCH+0xc0, exclusive) and return its sum.
  function recentLoad(m, p) {
    const match = m.u32(p + 0x68);
    let t = m.i32(match + 0xb0);
    while (m.i32(match + 0xc0) < t && t >= 0) {
      const cell = p + 0xc4 + (t % 0xa0) * 4;
      m.w32(p + 0xc0, (m.i32(p + 0xc0) - m.i32(cell)) | 0);
      if (t < m.i32(p + 0x24) || m.i32(p + 0x34) < t) {
        m.w32(cell, 0);
      } else {
        const v = m.i32(histAt(m, p, t) + 0x18);
        m.w32(cell, v);
        m.w32(p + 0xc0, (m.i32(p + 0xc0) + v) | 0);
      }
      t = (t - 1) | 0;
    }
    return m.i32(p + 0xc0);
  }

  // 008c5f10 (008bc050): n times, copy the last history entry to the next
  // one, set that copy's byte +8 to `flag`, and move the last tick on.
  function extendHistory(m, p, n, flag) {
    for (; n !== 0; n = (n - 1) | 0) {
      const e = histAt(m, p, m.i32(p + 0x34));
      for (let k = 0; k < HIST; k += 4) m.w32(e + HIST + k, m.u32(e + k));
      m.w8(histAt(m, p, m.i32(p + 0x34)) + 0x24, flag);
      m.w32(p + 0x34, (m.i32(p + 0x34) + 1) | 0);
    }
  }

  // 008c5f60 (008bc0a0): set byte +0x40 and the same byte in the history
  // entry of the current match tick.
  function setByte40(m, p, v) {
    m.w8(p + 0x40, v);
    m.w8(histAt(m, p, now(m, p)) + 8, v);
  }

  // ---- energy ----------------------------------------------------------------

  // x87 fistp of a double as the CRT's _ftol (00a40030) uses it: truncation;
  // out-of-range values give the integer indefinite, whose low half is 0.
  function ftol(x) {
    if (!(Math.abs(x) < 9223372036854775808)) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }
  const ENERGY_BANDS = [
    [4250, 0.0125], [5750, 0.025], [6750, 0.05], [7250, 0.1], [7750, 0.15],
    [8250, 0.25], [8750, 0.35], [9250, 0.5], [9500, 0.65], [9750, 0.8],
  ];
  // 008c5f90 (008bc0d0): spend `effort` (scaled by the double at
  // MATCH+0xa0f48, then by a factor that grows with the energy left), and
  // book a third of it in the ring of recent loads.
  function spendEnergy(m, p, effort) {
    const match = m.u32(p + 0x68);
    let v = ftol(effort * f64(m, match + 0xa0f48));
    const e = m.i32(p + 0xb4);
    for (const [limit, f] of ENERGY_BANDS) {
      if (e < limit) { v = ftol(v * f); break; }
    }
    if (v < 0 && m.u8(match + 8) === 0) v = div(Math.imul(Math.imul((32 - m.i32(p + 0xb0)) | 0, v), 5), 100);
    if (m.u8(p + 0x10) === 4) {
      const cap = Math.imul(m.i16(p + 0x800), 100);
      if (((e + v) | 0) > cap) v = (e - cap) | 0;
    }
    m.w32(p + 0xb4, (e + v) | 0);
    const slot = m.i32(match + 0xb0) % 0xa0;
    m.w32(TEMP_B, slot);
    const third = div(v, 3);
    const cell = p + 0xc4 + slot * 4;
    m.w32(cell, (m.i32(cell) - third) | 0);
    m.w32(p + 0xc0, (m.i32(p + 0xc0) - third) | 0);
  }

  // ---- distances and headings from the person ----------------------------

  // 008c63b0 (008bc4f0): distance from the person (or, with `atFeet`, from
  // the ball at its feet, first offset of its heading) to (x, y).
  function distanceTo(m, p, x, y, atFeet) {
    let dx = (x - m.i32(p + 0x48)) | 0, dy = (y - m.i32(p + 0x4c)) | 0;
    if ((atFeet & 0xff) !== 0) {
      const o = FEET + Math.imul(m.i16(p + 0x50), 0x3c);
      dx = (x - m.i32(o >>> 0) - m.i32(p + 0x48)) | 0;
      dy = (y - m.i32((o + 4) >>> 0) - m.i32(p + 0x4c)) | 0;
    }
    return K.length(dx, dy);
  }

  // Round half away from zero to tenths: (v +- 5) / 10.
  const tenths = v => div(v < 0 ? (v - 5) | 0 : (v !== 0 ? (v + 5) | 0 : 0), 10);

  // 008c6410 (008bc550): heading from the person to (x, y), by the angle
  // table, offsets in tenths clamped to the table. The same point gives the
  // current heading. Small offsets are scaled up as in angleTo (person.js).
  function headingTo(m, p, x, y) {
    const px = m.i32(p + 0x48), py = m.i32(p + 0x4c);
    if (x === px && y === py) return m.u16(p + 0x50);
    let a = tenths((x - px) | 0), b = tenths((y - py) | 0);
    let scale = false, search = false;
    if (a !== 0) {
      if (b === 0 && y !== py) {
        m.w32(DEBUG, a);
        if (Math.abs(a) < 20) scale = true;
      }
    } else if (b === 0) {
      search = true;
    } else if (x !== px) {
      m.w32(DEBUG, b);
      if (Math.abs(b) < 20) scale = true;
    }
    if (scale) {
      a = tenths(Math.imul((x - px) | 0, 5));
      b = tenths(Math.imul((y - py) | 0, 5));
    } else if (search) {
      let k = 0;
      do {
        k = (k + 5) | 0;
        a = tenths(Math.imul((x - px) | 0, k));
        b = tenths(Math.imul((y - py) | 0, k));
      } while (a === 0 && b === 0);
    }
    a = (a + 150) | 0; b = (b + 200) | 0;
    a = a < 0 ? 0 : (a > 300 ? 300 : a);
    b = b < 0 ? 0 : (b > 400 ? 400 : b);
    return m.u16(ANGLE_TABLE + (a * 400 + b) * 2);
  }

  // The remainder fix 008c65f0 applies before its second lookup.
  function nudge(v) {
    switch (v % 10) {
      case -6: case -5: case 4: return [(v + 6) | 0, true];
      case -4: case 5: case 6: return [(v - 6) | 0, true];
      default: return [v, false];
    }
  }

  // 008c65f0 (008bc730): heading from the person to (x, y), unclamped. When
  // an offset sits near a half tenth, a second heading from offsets moved
  // by 6 goes to *out; otherwise *out gets the plain one. Returns the plain one.
  function headingToNudged(m, p, x, y, out) {
    const px = m.i32(p + 0x48), py = m.i32(p + 0x4c);
    if (x === px && y === py) return m.u16(p + 0x50);
    const dx = (x - px) | 0, dy = (y - py) | 0;
    let [nx, near] = nudge(dx);
    let ny;
    {
      const r = nudge(dy);
      ny = r[0];
      if (r[1]) near = true;
    }
    let a = tenths(dx), b = tenths(dy);
    let scale = false;
    if (a === 0) {
      if (b !== 0 && x !== px) {
        m.w32(DEBUG, b);
        if (Math.abs(b) < 20) scale = true;
      }
      if (!scale) {
        let k = 0;
        while (b === 0) {
          k = (k + 5) | 0;
          a = tenths(Math.imul(dx, k));
          b = tenths(Math.imul(dy, k));
          near = false;
          if (a !== 0) break;
        }
      }
    } else if (b === 0 && y !== py) {
      m.w32(DEBUG, a);
      if (Math.abs(a) <= 19) scale = true;
    }
    if (scale) {
      a = tenths(Math.imul(dx, 5));
      b = tenths(Math.imul(dy, 5));
      near = false;
    }
    const plain = m.u16((ANGLE_CENTRE + Math.imul(((Math.imul(a, 400) + b) | 0), 2)) >>> 0);
    if (!near) {
      m.w16(out, plain);
      return plain;
    }
    const a2 = tenths(nx), b2 = tenths(ny);
    m.w16(out, m.u16((ANGLE_CENTRE + Math.imul(((Math.imul(a2, 400) + b2) | 0), 2)) >>> 0));
    return plain;
  }

  // ---- the ball holder --------------------------------------------------------

  // 008d1310 (008c6dc0): MATCH method. Move (x, y) from the ball holder
  // (MATCH+0x423f8) to the ball at his feet for `heading`: one of five
  // offsets chosen by his close control (+0x9bc), scaled by 20 - MATCH+0x6d8,
  // or (with `whole`) the first offset unscaled. A point past the far
  // touchline or goal line is pulled back by s = 5 less the pressure share
  // (+0x8b0 over +0xbd0 + 1, at least 0), not past the line; one below 0
  // becomes min(v + s, 0). The pressure is worked out first if needed.
  // Returns [x, y].
  function ballAtFeetValues(m, match, x, y, heading, whole) {
    let k = (5 - div(m.i32(m.u32(match + 0x423f8) + 0x9bc), 50)) | 0;
    k = k < 0 ? 0 : (k > 4 ? 4 : k);
    const scale = max0((20 - m.i32(match + 0x6d8)) | 0);
    const h = i16(heading);
    if ((whole & 0xff) !== 0) {
      const o = (FEET + Math.imul(h, 0x3c)) >>> 0;
      x = (x + m.i32(o)) | 0;
      y = (y + m.i32(o + 4)) | 0;
    } else {
      const o = (FEET + Math.imul((k + Math.imul(h, 5)) | 0, 12)) >>> 0;
      x = (x + div(Math.imul(m.i32(o), scale), 20)) | 0;
      y = (y + div(Math.imul(m.i32(o + 4), scale), 20)) | 0;
    }
    const holder = () => m.u32(match + 0x423f8);
    const pull = () => {
      const hp = holder();
      if (m.u8(hp + 0x9bb) === 0) pressure(m, hp);
      const s = (5 - div(m.i32(hp + 0x8b0), (m.i32(m.u32(match + 0x423f8) + 0xbd0) + 1) | 0)) | 0;
      return s > 0 ? s : 0;
    };
    const clampY = s => {
      const L = m.i32(holder() + 0x78);
      if (y > L) {
        const v = (y - s) | 0;
        y = L > v ? L : v;
      } else if (y < 0) {
        // Pushed back in by s, but a point that would come back inside is
        // put on the line (the original keeps min(y + s, 0)).
        const v = (y + s) | 0;
        y = v > 0 ? 0 : v;
      }
    };
    if (x > m.i32(holder() + 0x7c)) {
      const s = pull();
      const v = (x - s) | 0, w = m.i32(holder() + 0x7c);
      x = w > v ? w : v;
      clampY(s);
    } else if (x < 0) {
      const s = pull();
      const v = (x + s) | 0;
      x = v > 0 ? 0 : v;
      clampY(s);
    } else if (y > m.i32(holder() + 0x78) || y < 0) {
      clampY(pull());
    }
    return [x, y];
  }
  // The same on (*px, *py).
  function ballAtFeet(m, match, px, py, heading, whole) {
    const [x, y] = ballAtFeetValues(m, match, m.i32(px), m.i32(py), heading, whole);
    m.w32(px, x);
    m.w32(py, y);
  }

  // 0094bf40 / 0094bdc0 with a ball holder (4.1.5 009581a0 / 00958020): the
  // ball is where the holder is at `tick`; in actions 0x1c2/0x1c3 it is at
  // MATCH+0x6e0/+0x6e4 (height and tag 0). Otherwise the tag is his int
  // +0xc / +0x44 and:
  //   0094bf40: height 0; the ball at his feet unless his +0x8ad is set.
  //   0094bdc0 (`current`): height 20 when his action flags +0x9c4 have
  //     0x100, 10 with +0x8ad set (the point stays his own in both), else
  //     MATCH+0x6d8 / 2 with the ball at his feet.
  function holderPoint(m, b, tick, current) {
    const match = m.u32(b + 0x54);
    const h = m.u32(match + 0x423f8);
    const act = m.i32(h + 0x8f4);
    if (act === 0x1c2 || act === 0x1c3) {
      return { x: m.i32(match + 0x6e0), y: m.i32(match + 0x6e4), h: 0, tag: 0 };
    }
    const v = positionValues(m, h, tick);
    let x = v.x, y = v.y, height = 0;
    const holder = m.u32(match + 0x423f8);
    if (current) {
      if ((m.u32(holder + 0x9c4) & 0x100) !== 0) return { x, y, h: 20, tag: v.a };
      if (m.u8(holder + 0x8ad) !== 0) return { x, y, h: 10, tag: v.a };
      height = div(m.i32(match + 0x6d8), 2);
    } else if (m.u8(holder + 0x8ad) !== 0) {
      return { x, y, h: 0, tag: v.a };
    }
    [x, y] = ballAtFeetValues(m, match, x, y, v.h, 0);
    return { x, y, h: height, tag: v.a };
  }

  // holderPoint written through out-pointers in the original's order
  // (009581a0 / 00958020): 1c2/1c3: x, y, height 0, tag 0. Otherwise
  // 009581a0 first zeroes the height; position_at writes x, y and the tag
  // (its other outputs go to the original's frame); then 00958020 writes
  // the height (20, 10, or MATCH+0x6d8 / 2) and both call ball_at_feet on
  // *x, *y, which reads the memory as it stands then.
  function holderPointAt(m, b, tick, out, current) {
    const match = m.u32(b + 0x54);
    const act = m.i32(m.u32(match + 0x423f8) + 0x8f4);
    if (act === 0x1c2 || act === 0x1c3) {
      m.w32(out.x, m.i32(match + 0x6e0));
      m.w32(out.y, m.i32(match + 0x6e4));
      m.w32(out.h, 0);
      m.w32(out.tag, 0);
      return;
    }
    if (!current) m.w32(out.h, 0);
    // tick: a number, or (00958020) a getter read only here
    const v = positionValues(m, m.u32(match + 0x423f8), typeof tick === 'function' ? tick() : tick);
    m.w32(out.x, v.x);
    m.w32(out.y, v.y);
    m.w32(out.tag, v.a);
    const holder = m.u32(match + 0x423f8);
    if (current) {
      if ((m.u32(holder + 0x9c4) & 0x100) !== 0) { m.w32(out.h, 20); return; }
      if (m.u8(holder + 0x8ad) !== 0) { m.w32(out.h, 10); return; }
      m.w32(out.h, div(m.i32(match + 0x6d8), 2));
    } else if (m.u8(holder + 0x8ad) !== 0) {
      return;
    }
    ballAtFeet(m, match, out.x, out.y, v.h, 0);
  }

  // 00905270 (008fa9d0): pressure on a player (MATCH_PLAYER method): how
  // many opponents (team +0x70, list +0x534, count +0x568) are close, the
  // nearest one, those in front of him, and a pressure figure at +0x8b0
  // that grows as opponents come within 22.5 yards. Players marked with
  // bit 0 of +0x882 are skipped. Then, for the player on the ball (or about
  // to be), it is adjusted by the nearest opponent's state, his own
  // composure rolls, and the first three opponents standing within 2 yards.
  function pressure(m, p) {
    const B = ball();
    m.w32(p + 0x8b4, 0);
    m.w32(p + 0xac8, 0);
    m.w8(p + 0x8b8, 0);
    m.w8(p + 0x8b9, 0);
    m.w8(p + 0x8ba, 0);
    m.w32(p + 0x8b0, 0);
    let nearest = 0;
    const team = m.u32(p + 0x70);
    m.w8(p + 0x9bb, 1);
    const first = team + 0x534, end = (team + 0x534 + Math.imul(m.i32(team + 0x568), 4)) >>> 0;
    const close = (o, d2) => {
      const d = m.i32((SQRT_TABLE + d2 * 4) >>> 0);
      let rest = (150 - d) | 0;
      if (d < 101) {
        m.w8(p + 0x8b8, m.u8(p + 0x8b8) + 1);
        const hd = headingTo(m, p, m.i32(o + 0x48), m.i32(o + 0x4c));
        const diff = B.headingDifference(m, m.u16(p + 0x50), hd);
        if (((diff + d) | 0) < 150) {
          m.w32(p + 0xac8 + m.i8(p + 0x8b9) * 4, o);
          m.w8(p + 0x8b9, m.u8(p + 0x8b9) + 1);
        }
        if (m.u8(o + 0x9ba) !== 0) m.w8(p + 0x8ba, m.u8(p + 0x8ba) + 1);
      }
      return rest;
    };
    const dist2 = o => {
      const dx = (m.i32(p + 0x48) - m.i32(o + 0x48)) | 0;
      const dy = (m.i32(p + 0x4c) - m.i32(o + 0x4c)) | 0;
      let d = (Math.imul(dy, dy) + Math.imul(dx, dx)) | 0;
      if (d < 0) d = -d | 0;
      return d > 49999 ? 49999 : d;
    };
    for (let a = first >>> 0; a < end; a = (a + 4) >>> 0) {
      const o = m.u32(a);
      if ((m.u8(o + 0x882) & 1) !== 0) continue;
      if (m.u32(p + 0x8b4) === 0) {
        const d2 = dist2(o);
        m.w32(p + 0x8b4, o);
        nearest = d2;
        if (d2 >= 0x57e4) continue;
        let rest = close(o, d2);
        const t = m.i32(m.u32(o + 0x68) + 0xb0);
        const busy = m.i32(o + 0x9c8);
        if (busy > ((t + 1) | 0) && m.u8(o + 0x9cc) === 0 && ((busy - t - 1) | 0) !== 0) rest = div(rest, 3);
        m.w32(p + 0x8b0, (m.i32(p + 0x8b0) + div(Math.imul(rest, rest), 150)) | 0);
      } else {
        const d2 = dist2(o);
        if (d2 < nearest) { m.w32(p + 0x8b4, o); nearest = d2; }
        if (d2 >= 0x57e4) continue;
        const rest = close(o, d2);
        m.w32(p + 0x8b0, (m.i32(p + 0x8b0) + div(Math.imul(rest, rest), 150)) | 0);
      }
    }
    if (first < end && nearest > 0) {
      const less = m.u16(m.u32(p + 0x68) + 6) < 0xdd ? Math.imul(nearest, 2) : m.i32((SQRT_TABLE + nearest * 4) >>> 0) << 1;
      const total = m.i32(p + 0x8b0);
      const v = (total - less) | 0;
      const half = div(total, 2);
      m.w32(p + 0x8b0, half > v ? half : v);
    }
    // Each field is read only when the original's short-circuit reaches it
    // (the read check of tools/match-oracle/readcheck.py).
    const match = () => m.u32(p + 0x68);
    const onBallAction = () => {
      const act = m.i32(p + 0x8f4);
      return act === 0xcd || act === 0xd2 || act === 0xd3 || act === 0xc8 || act === 0xd5 || act === 0xd6 || act === 0xc9;
    };
    const involved = m.u8(p + 0x8a1) !== 0 ||
      (onBallAction() && (m.u32(match() + 0x42420) === p || (m.u16(match() + 6) >= 0xd2 && m.u32(p + 0xac4) === p))) ||
      ((m.u8(p + 0x8a2) !== 0 || m.u32(match() + 0x423dc) === p) && m.i32(p + 0x64) < 20);
    if (!involved) return;
    let v = m.i32(p + 0x8b0);
    const near = m.u32(p + 0x8b4);
    if (m.i32(near + 0x64) > 10) {
      const w = div(Math.imul(v, 10), (m.i32(near + 0x64) - 10) | 0);
      v = w < m.i32(p + 0x8b0) ? w : m.i32(p + 0x8b0);
    }
    if (m.u8(p + 0x8af) !== 0) {
      m.w32(p + 0x8b0, div(v, 2));
      return;
    }
    if (m.u8(p + 0x8b9) === 0 && m.i32(p + 0x8b0) < 50) {
      v = div(Math.imul(v, 10), (div((50 - m.i32(p + 0x8b0)) | 0, 5) + 10) | 0);
    }
    if (m.i32(near + 0x8f4) === 0x1a6 && m.i32(near + 0x64) < 100) {
      v = (v + (50 - div(m.i32(near + 0x64), 2))) | 0;
    }
    const keepGlobals = m.u16(match() + 6) < 0xdb;
    const halveIf = (a, b) => {
      if (b > a) {
        const half = div(v, 2), less = (v - 20) | 0;
        v = half > less ? half : less;
      }
    };
    let r1 = R.randLogged(m, p, 0xdac);
    if (keepGlobals) m.w32(TEMP_A, r1);
    const c = (m.i32(p + 0xbb8) - 9) | 0;
    halveIf(r1, R.randLogged(m, p, Math.imul(c, c)));
    r1 = R.randLogged(m, p, 500);
    if (keepGlobals) m.w32(TEMP_A, r1);
    halveIf(r1, R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0));
    for (let k = 0; k < 3; k++) {
      const o = m.u32(m.u32(p + 0x70) + 0x534 + k * 4);
      const d = distanceTo(m, o, m.i32(p + 0x48), m.i32(p + 0x4c), 1);
      if (keepGlobals) m.w32(TEMP_B, d);
      if (d < 20) {
        let add = ((m.i32(o + 0xbb8) - div(m.i32(p + 0xbb8), 2)) - div(d, 2)) | 0;
        add = add < 0 ? 0 : add;
        if (keepGlobals) m.w32(TEMP_B, add);
        m.w32(p + 0x30, (m.i32(p + 0x30) + add) | 0);
        v = (v + add) | 0;
      }
    }
    m.w32(p + 0x8b0, v);
  }

  const api = {
    endYFlipped, endYUnflipped, energyMargin, flag882, isMatch70, goalSideFar, goalSideNear,
    touchlineX, behindEndY, insideEndY, match78, paceA, paceB, paceC,
    matchRandRange, randHundredths, randRangeHundredths, randBa8,
    positionValues, positionAt, target, recentLoad, extendHistory, setByte40, spendEnergy, ftol,
    distanceTo, headingTo, headingToNudged, ballAtFeetValues, ballAtFeet, holderPoint, holderPointAt, pressure,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMMove = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
