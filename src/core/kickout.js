// Kicking the ball away without a target (P2-L, batch 4a): the offset
// tables behind a kick of a given length and heading, and the long kick a
// player makes when he has no pass (008f7b40). Ported from cm0304.exe 4.1.5
// (the target, plan D3) and compared with it function by function
// (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const P = node ? require('./person.js') : root.CMPerson;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const { i16, u16, div, mul } = C;

  const DEBUG = 0x00ea5a8c;     // the original's abs() scratch global (4.1.0 00e907e4)
  const SCRATCH_A = 0x00dbf118; // scratch globals the kick keeps its draws in
  const SCRATCH_B = 0x00dbf11c;
  // speed_angle_table as the loader lays it out (oracle_lib.PLACEMENT):
  // 20-byte records, 40 per heading row (800 bytes a row).
  const SPEED_ANGLE = 0x00ea5a90;

  // 008cdb20 / 008cdb60 (008c38a0 / 008c38e0): the x (+0) or y (+4) offset
  // of a kick at `heading` (a short) after `step` table steps; past the
  // table's 40 steps the last row entry scales linearly (step / 20 of
  // entry 20, as the original reads it: row * 800 + 0x190).
  function stepOffset(m, heading, step, field) {
    const h = i16(heading);
    step |= 0;
    if (step < 0x28) return m.i32((SPEED_ANGLE + field + mul((step + mul(h, 0x28)) | 0, 0x14)) >>> 0);
    return div(mul(m.i32((SPEED_ANGLE + 0x190 + field + mul(h, 0x320)) >>> 0), step), 0x14);
  }
  const offsetX = (m, heading, step) => stepOffset(m, heading, step, 0);
  const offsetY = (m, heading, step) => stepOffset(m, heading, step, 4);

  const wrapUp = h => (i16(h) > 0x167 ? (h - 0x168) | 0 : h);
  const wrapDown = h => (i16(h) < 0 ? (h + 0x168) | 0 : h);
  const abs = v => (v > 0 ? v : -v | 0);
  const rl = (m, p, n) => R.randLogged(m, p, n);
  const rr = (m, p, lo, hi) => R.randRangeLogged(m, p, lo, hi);

  // 008f7b40 (008ed480): the player (this) kicks the ball long and away.
  // `fromHands` (a byte) is a goalkeeper's kick from his hands. The
  // heading starts from the ball's (+0x3eec) or the player's (+0x50); the
  // length from MATCH+0x6dc. The kick is retried with a wider spread while
  // the ball path hits something (+0x3ef0) and the draws say so.
  // MATCH+0x6d0/6d4/6d8 is the restart spot, +0x42420 the last kicker,
  // +0x42414 the player the ball went to.
  function kickAway(m, p, fromHands) {
    fromHands &= 0xff;
    const match0 = m.u32(p + 0x68);
    const ball0 = m.u32(match0 + 0x68);
    const hb = m.u16(ball0 + 0x3eec);
    const v = m.i32(match0 + 0x6dc);
    let spread = 0x14;
    let height = -1;
    let power = Mv.randRangeHundredths(m, p, (div(v, 3) - 10) | 0, (div((v * 2) | 0, 3) + 10) | 0);
    let match = m.u32(p + 0x68);
    const ver = m.u16(match + 6);
    const step = ver < 0xdd ? 10 : 5;
    const reach = ver < 0xdd ? 20 : 15;
    let heading;      // a 32-bit local; only its low 16 bits are ever read
    if (fromHands) {
      power = div(mul(m.i32(match + 0x6dc), 3), 4);
      heading = hb;
    } else if (m.u32(match + 0x423f8) !== 0) {
      const mt = m.u32(p + 0x68);
      B.placeAt(m, m.u32(mt + 0x68), m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
      const mt2 = m.u32(p + 0x68);
      const h = m.u32(mt2 + 0x423f8);
      if (h !== 0) {
        m.w8(h + 0x8a1, 0);
        m.w32(mt2 + 0x423f8, 0);
      }
      heading = m.u16(p + 0x50);
    } else if (m.u32(match + 0x42420) === (p >>> 0)) {
      heading = hb;
    } else if (ver < 0xd9 || m.i32(p + 0x64) === 0) {
      if (rl(m, p, m.i32(p + 0x64)) === 0) {
        const t = Q.bisect(m, m.u16(p + 0x50), hb, 0);
        heading = Q.bisect(m, m.u16(p + 0x50), t, 0);
      } else {
        const mt = m.u32(p + 0x68);
        const h0 = m.i32(mt + 0x6d0) <= m.i32(p + 0x48) ? 0x10e : 0x5a;
        const t = Q.bisect(m, h0, hb, 0);
        heading = t;
        m.w32(SCRATCH_B, rl(m, p, m.i32(p + 0x64)));
        const d = (m.i32(m.u32(p + 0x68) + 0x6d0) - m.i32(p + 0x48)) | 0;
        m.w32(DEBUG, d);
        m.w32(SCRATCH_A, rl(m, p, abs(d)));
        const r10 = rl(m, p, 10);
        if (m.i32(SCRATCH_A) < r10) heading = Q.bisect(m, m.u16(p + 0x50), t, 0);
      }
    } else {
      const back = i16(hb) < 0xb4 ? (hb + 0xb4) | 0 : (hb - 0xb4) | 0;
      let h = Q.bisect(m, m.u16(p + 0x50), back, 0);
      const ball = m.u32(m.u32(p + 0x68) + 0x68);
      const a = P.angleTo(m, m.i32(ball + 0x14), m.i32(ball + 0x18), m.i32(p + 0x48), m.i32(p + 0x4c));
      let dir = 1;
      let off = (hb - a) | 0;
      if (i16(off) > 0xb4) off = (off - 0x168) | 0;
      if (i16(off) < -0xb4) off = (off + 0x168) | 0;
      h = (h + rr(m, p, -0x2d, 0x2d)) | 0;
      h = wrapDown(wrapUp(h));
      let stop = 0;
      const o = i16(off);
      const side = m.u8(p + 0x5b) !== 0;
      if (o !== 0) {
        const r = rl(m, p, (m.i32(p + 0xbe0) + 2) | 0);
        if (o > 0) {
          stop = (r + (side ? 0xbe : 0xa)) | 0;
          dir = -1;
        } else {
          stop = ((side ? 0xaa : 0x15e) - r) | 0;
        }
      }
      m.w32(DEBUG, o);
      const r = rl(m, p, (mul(o, o) + m.i32(p + 0x64)) | 0);
      const turns = (r + mul((m.i32(p + 0x64) + abs(o)) | 0, 3)) | 0;
      m.w32(SCRATCH_B, turns);
      let k = 0;
      if (turns > 0) {
        while (o !== 0) {
          h = (h + dir) | 0;
          h = wrapDown(wrapUp(h));
          if (u16(h) === u16(stop)) break;
          k++;
          if (k >= turns) break;
        }
      }
      heading = h;
      if (rl(m, p, 2) === 0) {
        const g = div(m.i32(m.u32(p + 0x68) + 0x6d8), 2);
        height = g > 3 ? 3 : g;
      }
    }
    if (power < 0x32) power = 0x32;
    else if (power > 0x12c) power = 0x12c;

    // The kick, retried while the path hits something.
    let len = power;
    for (;;) {
      match = m.u32(p + 0x68);
      const d = (m.i32(p + 0x48) - m.i32(match + 0x6d0)) | 0;
      m.w32(DEBUG, d);
      const far = div((abs(d) + 5) | 0, 10);
      m.w32(SCRATCH_B, far);
      let x, y, tz = 0, kick = power;
      const aim = (base, sp, l) => {
        let hh = (rr(m, p, -sp, sp) + base) | 0;
        hh = wrapUp(wrapDown(hh));
        const st = div(l, 0x14);
        x = (offsetX(m, hh, st) + m.i32(p + 0x48)) | 0;
        y = (offsetY(m, hh, st) + m.i32(p + 0x4c)) | 0;
      };
      if (fromHands) {
        aim(heading, i16(spread), power);
      } else {
        const mt = m.u32(p + 0x68);
        const r = rl(m, p, far);
        if (m.i32(mt + 0x6d8) < ((r + reach) | 0)) {
          aim(heading, i16(spread), power);
        } else {
          const s = m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78);
          const e = (m.i32(mt + 0x6d4) - s) | 0;
          m.w32(DEBUG, e);
          if (abs(e) < 4) {
            aim((hb + 0xb4) | 0, i16(spread), power);
          } else {
            const v2 = m.i32(m.u32(p + 0x68) + 0x6dc);
            power = div(mul(v2, 3), 4);
            len = power;
            if (power < ((v2 - 0x12c) | 0)) len = (m.i32(m.u32(p + 0x68) + 0x6dc) - 0x12c) | 0;
            const hs = div(i16(spread), 2);
            aim(hb, hs, len);
            tz = (rl(m, p, 0x32) + 0x1b) | 0;
            height = (rl(m, p, 6) + 0xa) | 0;
            kick = len;
          }
        }
      }
      B.plotPath(m, m.u32(m.u32(p + 0x68) + 0x68), x, y, tz, kick, height, 0, 0x322, 0, -1, 0, -1);
      if (m.i32(m.u32(m.u32(p + 0x68) + 0x68) + 0x3ef0) === 0) {
        const mt = m.u32(p + 0x68);
        if (B.headingDifference(m, m.i16(m.u32(mt + 0x68) + 0x3eec), hb) > 0x5a) {
          m.w32(m.u32(p + 0x68) + 0x42414, 0);
          m.w32(m.u32(p + 0x68) + 0x42418, 0);
        }
        return finish(m, p);
      }
      m.w32(SCRATCH_A, rl(m, p, (m.i32(p + 0xbe0) + 2) | 0));
      m.w32(SCRATCH_A, (m.i32(SCRATCH_A) + rl(m, p, (m.i32(p + 0xbe4) + 2) | 0)) | 0);
      if (m.i32(SCRATCH_A) === 0 || fromHands) break;
      m.w32(SCRATCH_A, rl(m, p, (m.i32(p + 0xbe0) + 2) | 0));
      const g = Mv.randHundredths(m, p, 0x2ee);
      m.w32(SCRATCH_B, g);
      if (!(m.i32(SCRATCH_A) !== 0 && power < g)) {
        if (m.i32(p + 0x8c8) <= rr(m, p, -500, 0x4b0)) break;
      }
      spread = (spread + step) | 0;
      if (!(m.u16(m.u32(p + 0x68) + 6) < 0xca || i16(spread) < 0xb4)) break;
    }
    // The ball went to a player of the other side: count it.
    const mt = m.u32(p + 0x68);
    if (m.u32(mt + 0x42414) === 0 && m.u32(m.u32(mt + 0x42420) + 0x6c) !== m.u32(p + 0x6c)) {
      m.w32(mt + 0x42414, m.u32(mt + 0x42420));
      if (m.u32(Mv.match78(m, p) + 0x88) === 0) {
        const to = () => m.u32(m.u32(p + 0x68) + 0x42414);
        const bump = (a) => m.w8(a, (m.u8(a) + 1) & 0xff);
        bump(m.u32(to() + 0xc60) + 0x12);
        bump(m.u32(to() + 0xc64) + 0x11);
        const ball = m.u32(m.u32(p + 0x68) + 0x68);
        if (m.i32(ball + 0x3ef0) === 0) {
          const q = to();
          const side = m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0;
          const b2 = m.u32(m.u32(p + 0x68) + 0x68);
          P.setBytes8(m, q + 0x9a0, [4, m.u8(q + 0x830), 0xff, 0, div(m.i32(b2 + 0x58), 10),
            div(m.i32(b2 + 0x5c), 10), div(m.i32(b2 + 0x30), 10), div(side, 10)]);
        } else {
          bump(m.u32(to() + 0xc60) + 0x13);
          bump(m.u32(to() + 0xc64) + 0x12);
          const q = to();
          const side = m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0;
          const b2 = m.u32(m.u32(p + 0x68) + 0x68);
          P.setBytes8(m, q + 0x9a0, [3, m.u8(q + 0x830), 0xff, 0, div(m.i32(b2 + 0x58), 10),
            div(m.i32(b2 + 0x5c), 10), div(m.i32(q + 0x80), 10), div(side, 10)]);
        }
      }
    }
    return finish(m, p);
  }

  function finish(m, p) {
    const mt = m.u32(p + 0x68);
    m.w32(mt + 0xd0, B.nextBounceTick(m, m.u32(mt + 0x68)));
    m.w32(m.u32(p + 0x68) + 0x42420, p);
    m.w8(m.u32(p + 0x68) + 0x1f5, 1);
  }

  const api = { offsetX, offsetY, kickAway };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickout = api;
})(this);
