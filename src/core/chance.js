// How good a chance is (P2-L, batch 4a): 008d2980. Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const K = node ? require('./curve.js') : root.CMCurve;
  const Q = node ? require('./query.js') : root.CMQuery;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const { i16, u16, div, mul } = C;

  const DEBUG = 0x00ea5a8c;      // the original's abs() scratch global (4.1.0 00e907e4)
  const SCRATCH_B = 0x00dbf11c;

  const abs = v => (v > 0 ? v : -v | 0);
  const pos = v => (v > 0 ? v : 0);          // the original's "v & -(v > 0)"
  const neg = v => (v < 0 ? v : 0);          // "v & -(v < 0)"
  const div4 = v => div(v, 4);

  // 008d2980 (008c83e0): value the chance `match` (this) has in hand for
  // `team`, the side attacking. Writes four results through pointers:
  // `outA` (int) a base from team+0x580/+0x584, `outB` (int) the chance's
  // value, `outC` (int) one for the player at MATCH+0x42674, and `flag` (a
  // byte) "outB is big". `kind` (a byte) 0 or 1 divides some terms by 2 or
  // 5. The keeper (the side player of team+0x27), the ball (+0x1cc..),
  // the shooter (+0x42414, his +0x938.. history) and the shot kind at
  // +0x1a0 decide the terms.
  function chanceValue(m, mt, team, outA, outB, outC, flag, kind) {
    kind &= 0xff;
    const ver = () => m.u16(mt + 6);
    const v0 = ver();
    let a1c6 = m.i16(mt + 0x1c6);
    const near = (v0 < 0xd5 ? 0x12 : 0x16);
    const gk = m.u32((mt + mul((0x108fb - m.i8(team + 0x27)) | 0, 4)) >>> 0);
    let divisor = 1;
    let extra = 0;
    let cell = -1;           // a 32-bit local the heading lookups write their second answer to
    let big = false;
    if (gk === 0) {
      m.w32(outA, 0);
      m.w32(outB, 0);
      return;
    }
    const dBall = K.length((m.i32(mt + 0x1cc) - m.i32(mt + 0x1e0)) | 0, (m.i32(mt + 0x1d0) - m.i32(mt + 0x1e4)) | 0);
    const gkGoalY = () => (m.u8(gk + 0x5b) === 0 ? m.i32(gk + 0x78) : 0);
    const dGoal = K.length((m.i32(gk + 0x80) - m.i32(mt + 0x1e0)) | 0, (gkGoalY() - m.i32(mt + 0x1e4)) | 0);
    let h1;
    {
      const y = gkGoalY();
      const [h, second] = G.nudgedPair(m, m.i32(mt + 0x1e0), m.i32(mt + 0x1e4), m.i32(gk + 0x80), y);
      if (second !== null) cell = (cell & ~0xffff) | second;
      h1 = h;
      if (u16(cell) !== 0xffff && u16(cell) !== u16(h1)) h1 = Q.bisect(m, h1, cell, 0);
    }
    const shooter0 = m.u32(mt + 0x42414);
    if (shooter0 !== 0 && m.i32(mt + 0x1b0) > mul(near, 10)) {
      const off = m.u8(shooter0 + 0x5b) !== 0 ? 0 : 0xb4;
      let d = (i16(a1c6) - off) | 0;
      m.w32(DEBUG, d);
      d = abs(d);
      if (i16(d) > 0xb4) d = (0x168 - d) | 0;
      cell = d;
      if (i16(d) > 0x1e) {
        const s = i16(d);
        extra = div(mul(div(mul(s, s), 30), m.i32(mt + 0x1b0)), mul(near, 10));
        if (ver() >= 0xd1) extra = div(extra, 2);
      }
    }
    {
      const n = m.i32(team + 0x584);
      let a = (m.i32(team + 0x580) + mul(mul(n, n), 100)) | 0;
      m.w32(outA, a);
      if (a > 0x1388) m.w32(outA, (div((a - 0x1388) | 0, 5) + 0x1388) | 0);
    }
    const shooter = m.u32(mt + 0x42414);
    if (shooter === 0) return tail(m, mt, outC);
    const last = m.u32(mt + 0x42420);
    if (last !== shooter && m.u32(last + 0x6c) === m.u32(shooter + 0x6c)) return;
    if (m.u32(mt + 0x1dc) !== shooter) return tail(m, mt, outC);

    let h2;
    {
      const y = m.u8(shooter + 0x5b) !== 0 ? m.i32(shooter + 0x78) : 0;
      const [h, second] = G.nudgedPair(m, m.i32(mt + 0x1cc), m.i32(mt + 0x1d0), m.i32(shooter + 0x80), y);
      if (second !== null) cell = (cell & ~0xffff) | second;
      h2 = h;
      if (u16(cell) !== 0xffff && u16(cell) !== u16(h2)) h2 = Q.bisect(m, h2, cell, 0);
    }
    const sh = () => m.u32(mt + 0x42414);
    {
      const base = m.i32(sh() + 0x938);
      m.w32(outB, base);
      const t0 = ver() < 0xd9 ? m.i32(mt + 0xb0) : m.i32(sh() + 0x944);
      const e = (t0 - m.i32(sh() + 0x988)) | 0;
      m.w32(outB, (mul(e, e) + base) | 0);
    }
    if (ver() >= 0xd5 && ((m.i32(mt + 0xb0) - m.i32(sh() + 0x988)) | 0) > 8) {
      const s = sh();
      const d = B.distanceBetween(m.i32(s + 0x98c), m.i32(s + 0x990), m.i32(mt + 0x1cc), m.i32(mt + 0x1d0));
      const speed = div(d, (m.i32(mt + 0xb0) - m.i32(sh() + 0x988)) | 0);
      m.w32(outB, div(mul(div(mul(m.i32(outB), speed), 10), speed), 10));
    } else if (ver() >= 0xd9 && m.i32(sh() + 0x988) === m.i32(sh() + 0x944)) {
      big = true;
    }
    {
      let add;
      const a = m.i32(sh() + 0x93c);
      if (ver() < 0xd5) {
        const e = pos((a - 1) | 0);
        add = mul((mul(e, e) + mul(a, 2)) | 0, 500);
      } else if (mul(a, 1000) > mul(mul(mul(a, a), a), 500)) {
        add = mul(m.i32(sh() + 0x93c), 1000);
      } else {
        const b = m.i32(sh() + 0x93c);
        add = mul(mul(mul(b, b), b), 500);
      }
      m.w32(outB, (m.i32(outB) + add) | 0);
    }
    m.w8(flag, m.i32(outB) > (ver() < 0xd5 ? 3000 : 5000) ? 1 : 0);
    if (kind === 0) divisor = 2;
    else if (kind === 1) divisor = 5;

    const dist = m.i32(mt + 0x1b0);
    const distExtra = (dist + extra) | 0;
    let press = m.i32(mt + 0x1b8);
    if (distExtra > 200) {
      const e = div((dist + extra - 200) | 0, 15);
      press = (press + mul(e, e)) | 0;
      if (big) press = (mul(m.i32(mt + 0x1d4), m.i32(mt + 0x1d4)) + press + 0x32) | 0;
    }
    if (press < 0) press = 0;
    else {
      const cap = big ? 0x96 : 0x64;
      if (press > cap) press = cap;
    }
    const f1d4sq2 = () => div(mul(m.i32(mt + 0x1d4), m.i32(mt + 0x1d4)), 2);
    // The halving by the keeper's state, for unpressured shots.
    const ease = (v, vv) => {
      if (vv >= 0xcd && m.i32(m.u32(mt + 0x42414) + 0x93c) === 0) {
        if (m.u8(mt + 0x1e8) !== 0) return div(v, 2);
        if (vv >= 0xdb && m.u8(mt + 0x1e9) !== 0) return div(mul(v, 2), 3);
      }
      return v;
    };
    // How far the ball is from the centre line of the goal, as a penalty.
    const offCentre = (useBall) => {
      const info = m.u32(mt + 0x7c);
      let e;
      if (useBall !== null) e = (m.i32(useBall) - m.i32(info + 0x10)) | 0;
      else e = (m.i32(mt + 0x1a4) - m.i32(info + 0x10)) | 0;
      m.w32(DEBUG, e);
      const t = (0x28 - abs(e)) | 0;
      return div(mul(t, t), -20);
    };
    const ballNow = () => {
      if (ver() < 0xdb) return null;
      const ball = m.u32(mt + 0x68), now = m.i32(mt + 0xb0);
      if (m.i32(ball + 0x10) !== now) return null;
      const first = m.i32(ball + 4);
      if (first >= now || first <= -1) return null;
      const b2 = m.u32(mt + 0x68);
      return (b2 + 0x48 + mul((now - m.i32(b2 + 4)) | 0, 16)) >>> 0;
    };
    const ballAt10 = () => {
      if (ver() < 0xdb) return null;
      const ball = m.u32(mt + 0x68);
      const t = m.i32(ball + 0x10);
      if (t <= -1 || t > m.i32(mt + 0xb0)) return null;
      const first = m.i32(ball + 4);
      if (first >= m.i32(mt + 0xb0) || first <= -1) return null;
      const b2 = m.u32(mt + 0x68);
      return (b2 + 0x48 + mul((m.i32(b2 + 0x10) - m.i32(b2 + 4)) | 0, 16)) >>> 0;
    };
    const addB = v => m.w32(outB, (m.i32(outB) + v) | 0);
    const sel = (m.i32(mt + 0x1a0) - 300) >>> 0;
    if (sel <= 0x10) {
      switch (m.i32(mt + 0x1a0)) {
        case 300: {
          const q = offCentre(ballNow());
          const e2 = (extra + q) | 0;
          const w = ease((f1d4sq2() + div4(press)) | 0, ver());
          addB(div(mul(pos((m.i32(mt + 0x1b0) + e2 - 0xb4) | 0), w), divisor));
          break;
        }
        case 0x12d: case 0x12e: case 0x130: {
          const q = offCentre(ballAt10());
          let e2 = (extra + q) | 0;
          const vv = ver();
          if (vv >= 0xd5 && m.i32(mt + 0x1a0) === 0x130) e2 = (e2 + 0x3c) | 0;
          const w = ease((f1d4sq2() + div(press, 2) + 0xa) | 0, vv);
          addB(div(mul(pos((m.i32(mt + 0x1b0) + e2 - 0x96) | 0), w), divisor));
          break;
        }
        case 0x12f: {
          let w = (div(press, 2) + 0xf) | 0;
          let e = (m.i32(mt + 0x1d4) - 5) | 0;
          m.w32(DEBUG, e);
          const a1 = abs(e);
          e = (m.i32(mt + 0x1d4) - 5) | 0;
          m.w32(DEBUG, e);
          w = (w + div(mul(abs(e), a1), 2)) | 0;
          if (ver() >= 0xcd) {
            const d = m.i32(mt + 0x1b0);
            if (d > 200) {
              const t = (d - 200) | 0;
              addB(div(mul(t, t), 10));
            }
            if (m.i32(m.u32(mt + 0x42414) + 0x93c) === 0) {
              if (m.u8(mt + 0x1e8) !== 0) w = div(w, 2);
              else if (ver() >= 0xdb && m.u8(mt + 0x1e9) !== 0) w = div(mul(w, 2), 3);
            }
          }
          addB(div(mul(w, 100), divisor));
          const s = m.u32(mt + 0x42414);
          const y = m.u8(s + 0x5b) !== 0 ? m.i32(s + 0x78) : 0;
          const d = B.distanceBetween(m.i32(mt + 0x1e0), m.i32(mt + 0x1e4), m.i32(s + 0x80), y);
          m.w32(SCRATCH_B, d);
          const half = div(extra, 2);
          const r1c0 = m.i32(mt + 0x1c0);
          let v = (mul(r1c0, r1c0) - d + half + 100) | 0;
          if (v < 10) v = 10;
          else {
            const r2 = m.i32(mt + 0x1c0);
            v = (mul(r2, r2) - d + half + 100) | 0;
          }
          const sq = mul(v, v);
          m.w32(SCRATCH_B, sq);
          addB(div(sq, mul(divisor, 10)));
          const vv = ver();
          if (vv >= 0xd5 && ((m.i32(mt + 0x1b0) + extra) | 0) < 300 && vv < 0xda) {
            const b = m.i32(outB);
            m.w32(outB, vv >= 0xd9 ? div(mul(b, 9), 10) : div(mul(b, 8), 10));
          }
          break;
        }
        case 0x131:
          m.w32(outB, (m.i32(outB) + ((div(mul((div4(press) + 0x32) | 0, distExtra), divisor) +
            div(3000, divisor)) | 0)) | 0);
          break;
        case 0x132: {
          let w = div4(press);
          if (w >= 0x14) w = 0x14;
          addB(div(mul(pos((dist - 0x64) | 0), w), divisor));
          if (ver() >= 0xd5 && m.i32(outA) > 0) addB(div(m.i32(outA), 10));
          break;
        }
        case 0x133: case 0x134: {
          let w = (div4(press) + 0xf) | 0;
          if (w >= 0x32) w = 0x32;
          addB(div(mul(pos((dist - 0x64) | 0), w), divisor));
          if (ver() >= 0xd5 && m.i32(outA) > 0) addB(div(m.i32(outA), 5));
          break;
        }
        case 0x135: {
          const t = (div(mul((div(press, 2) + 0x14) | 0, dist), divisor) + div(500, divisor)) | 0;
          addB(t);
          if (ver() >= 0xd5 && m.i32(outA) > 0) m.w32(outB, (div(m.i32(outA), 5) + m.i32(outB)) | 0);
          if (ver() >= 0xda && m.u8(team + 0x570) === 0) m.w32(outB, div(mul(m.i32(outB), 2), 3));
          break;
        }
        case 0x13c: {
          const q = offCentre(ballNow());
          const e2 = (extra + q) | 0;
          const w = ease((f1d4sq2() + div(press, 2) + 0xf) | 0, ver());
          addB(div(mul(pos((m.i32(mt + 0x1b0) + e2 - 0x78) | 0), w), divisor));
          const r = m.i32(mt + 0x1c0);
          addB(div(mul(mul(r, r), 10), divisor));
          break;
        }
        default:
          break;
      }
    }
    // Only a shot at the keeper's goal from inside the area counts; then
    // the angle between the keeper's line and the shooter's.
    let v;
    if (!G.inAttackedBox(m, gk, m.i32(mt + 0x1e0), m.i32(mt + 0x1e4)) && m.i32(mt + 0x1a0) !== 0x12f) {
      v = neg(m.i32(outB));
    } else if (dGoal > m.i32(mt + 0x1b0)) {
      v = neg(m.i32(outB));
    } else {
      let a = B.headingDifference(m, h2, h1);
      if (dGoal > 0x3c) {
        a = div(i16(mul(mul((dGoal - 0x1e) | 0, a), 2)), 0x3c);
        if (dBall < dGoal) {
          const lim = dBall < 10 ? 10 : dBall;
          a = div(i16(mul(dGoal, a)), i16(lim));
        }
      }
      if (m.i32(mt + 0x1a0) === 0x12f) {
        const h = i16(div(i16(a), 2));
        v = (m.i32(outB) - mul(h, h)) | 0;
      } else if (i16(a) > 0x1e) {
        v = neg(m.i32(outB));
      } else {
        v = div(mul((0x1e - i16(a)) | 0, m.i32(outB)), 0x1e);
      }
    }
    m.w32(outB, v);
    if (ver() >= 0xd5) {
      const k = m.i32(mt + 0x1a0);
      if (k !== 0x132 && k !== 0x133 && k !== 0x134 && k !== 0x135 && k !== 0x137) {
        m.w32(outB, div(mul(m.i32(mt + 0x1bc), m.i32(outB)), 600));
      }
    }
    // A chance for the other side's player: scaled down and capped.
    const s2 = m.u32(mt + 0x42414);
    if (m.u32(mt + 0x42420) !== s2) {
      const before = m.i32(outB);
      const sp = A.sidePlayer(m, s2);
      const isSide = m.u32(mt + 0x42420) === sp;
      const big2 = m.u8(flag) !== 0;
      let r;
      if (!isSide) {
        if (big2) {
          r = div(m.i32(outB), 2);
          m.w32(outB, r);
          m.w32(outB, r < 0x1388 ? r : 0x1388);
          m.w8(flag, 0);
          return tail(m, mt, outC);
        }
        r = div(m.i32(outB), 3);
        m.w32(outB, r);
        r = r < 0xbb8 ? r : 0xbb8;
      } else if (ver() >= 0xcd) {
        const lim = (before - 0x1388) | 0;
        if (big2) {
          r = div(mul(m.i32(outB), 2), 3);
          m.w32(outB, r);
          const cap = lim > 0x1388 ? lim : 0x1388;
          if (!(r < cap)) r = cap;
        } else {
          r = div(m.i32(outB), 2);
          m.w32(outB, r);
          const cap = lim > 0xbb8 ? lim : 0xbb8;
          if (!(r < cap)) r = cap;
        }
      } else if (big2) {
        r = div(mul(m.i32(outB), 2), 3);
        m.w32(outB, r);
        if (!(r < 0x1388)) r = 0x1388;
      } else {
        r = div(m.i32(outB), 2);
        m.w32(outB, r);
        if (!(r < 0xbb8)) r = 0xbb8;
      }
      m.w32(outB, r);
    }
    return tail(m, mt, outC);
  }

  // The player at MATCH+0x42674 (if his +0x944 is after +0x5ed0): his value
  // into outC.
  function tail(m, mt, outC) {
    const q = m.u32(mt + 0x42674);
    if (q === 0) return;
    if (m.i32(q + 0x944) <= m.i32(mt + 0x5ed0)) return;
    const base = m.i32(m.u32(mt + 0x42674) + 0x938);
    m.w32(outC, base);
    const q2 = m.u32(mt + 0x42674);
    const e = (m.i32(q2 + 0x944) - m.i32(q2 + 0x988)) | 0;
    const v = (base + mul(e, e)) | 0;
    m.w32(outC, v);
    const q3 = m.u32(mt + 0x42674);
    if (m.u16(mt + 6) < 0xd5) {
      m.w32(outC, (mul(m.i32(q3 + 0x93c), 1000) + v) | 0);
      return;
    }
    const a = m.i32(q3 + 0x93c);
    if (mul(a, 1000) > mul(mul(mul(a, a), a), 500)) {
      m.w32(outC, (v + mul(m.i32(m.u32(mt + 0x42674) + 0x93c), 1000)) | 0);
      return;
    }
    const b = m.i32(m.u32(mt + 0x42674) + 0x93c);
    m.w32(outC, (v + mul(mul(mul(b, b), b), 500)) | 0);
  }

  const api = { chanceValue };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMChance = api;
})(this);
