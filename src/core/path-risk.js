// Phase P3, stream F: 008dca40 (4.1.0 008d2330), the risk that opponents
// cut out a kicked ball, ported from cm0304.exe 4.1.5 and compared with it
// (tools/match-oracle/groups_p3f.py). The MATCH (`this`) plots the kick on
// its trial ball (+0x6c) and every opponent on the pitch is tested against
// the plotted points he could reach in time.
//
// The kick (argument 1, 0x38 bytes or more): +0 kind, +4 / +8 / +0xc target
// x, y, z, +0x10 length, +0x20 / +0x24 / +0x28 the plot's vertical speed,
// speed and pace, +0x2c byte: cut the plot at the receiver's line, +0x2d
// byte out: the plot ends with the kicker's team (MATCH_BALL +0x3ef0),
// +0x34 the receiver (or 0). Argument 2 the kicker, argument 3 a flag byte:
//   0x01 plot without once, 0x80 / 0x02 plot once at the end (0 when the
//   plot never lands, 0x80), 0x04 / 0x08 only points near the kicker's own
//   end / not near the far end count for a strong defender, 0x10 no early
//   plot, 0x40 only points in the kicker's own box.
// MATCH_BALL plot: +4 first point, +8 last point (+0xc the plot's end),
//   points of 0x10 bytes from +0x58 (x, y, z, tick), +0x3c / +0x40 the
//   landing point, +0x3ef0 the team that gets it, +0x3ef4 / +0x3ef8.
// Returns a risk score: 40 when the plot leaves the pitch, 20 when an
// opponent is right at a point, else the sum of the opponents' chances
// (stops above 10), raised to at least 8 near the goal for flags 0x83.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Q = node ? require('./query.js') : root.CMQuery;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const { div, i16 } = C;

  const DEBUG = 0x00ea5a8c;          // scratch global (differences)
  const DEBUG2 = 0x00dbf118;         // scratch global (draws)
  const abs = v => (v <= 0 ? -v | 0 : v);
  const roll = (m, p, off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);

  // The turn between two headings (shorts), folded to 0..180 on its low 16 bits.
  function turnTo(m, hdg, h) {
    let d = (hdg - h) | 0;
    m.w32(DEBUG, d);
    d = abs(d);
    if (i16(d) > 0xb4) d = (0x168 - d) | 0;
    return d;
  }

  // The turn A.facing leaves in its out-pointer (here a local of the
  // original's frame): from the heading +0x50 to (x, y), 0..180.
  function faceTurn(m, p, x, y) {
    const h = Mv.headingTo(m, p, x, y);
    let d = i16(m.u16(p + 0x50) - h);
    if (d < 0) d = i16(-d);
    if (d > 0xb4) d = i16(0x168 - d);
    return d;
  }

  // The MATCH's own draw in [a, b) (either order), logged: as Mv.matchRandRange.
  const matchRange = (m, mt, a, c) => Mv.matchRandRange(m, mt, a, c);

  // Points 1..n of the plot inside the pitch (0..+0x7c, 0..+0x78 of p).
  function onPitch(m, p, x, y) {
    return x >= 0 && x <= m.i32(p + 0x7c) && y >= 0 && y <= m.i32(p + 0x78);
  }

  function plot(m, mt, k, once) {
    const bl = m.u32(mt + 0x6c);
    B.placeAt(m, bl, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
    B.plotPath(m, bl, m.i32(k + 4), m.i32(k + 8), m.i32(k + 0xc), m.i32(k + 0x24), m.i32(k + 0x20),
      m.i32(k + 0x28), 0x98, once, -1, 0, -1);
  }

  // Kind 2..4 restarts with someone about to take it (as queryDA0 inline).
  function heldUp(m, mt) {
    if (m.u32(mt + 0x6c8) & 0x4000) return true;
    const k = m.i32(mt + 0x5ec4);
    if (k !== 2 && k !== 3 && k !== 4) return false;
    if (m.u32(mt + 0x42424) !== 0) return true;
    const h = m.u32(mt + 0x423f8);
    return h !== 0 && (m.u32(h + 0x9c4) & 0x100) !== 0;
  }

  // The goal-mouth bonus of flags 0x83: the landing point within 300 of
  // the goal the kicker attacks.
  function nearGoal(m, mt, p, res) {
    const bl = m.u32(mt + 0x6c);
    if (m.i32(bl + 0x3ef4) <= -0x1e) return res;
    const gy = m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78);
    const d = K.length((m.i32(p + 0x80) - m.i32(bl + 0x3c)) | 0, (gy - m.i32(bl + 0x40)) | 0);
    if (d >= 0x12c) return res;
    const v = (res + 4) | 0;
    return v >= 8 ? v : 8;
  }

  function pathRisk(m, mt, k, p, flags) {
    flags &= 0xff;
    const ver = () => m.u16(mt + 6);
    let res = 0, extra = 0;
    let plotted = false, cut = false, near13 = false, strong = false;
    let far = 0x1e - div(m.i32(k + 0x24), 20);
    if (!(far > 10)) far = 10;
    const hdg = i16(Mv.headingTo(m, p, m.i32(k + 4), m.i32(k + 8)));
    const r0 = roll(m, p, 0xb90, 5);
    let r2c = r0;
    const mark = () => { strong = true; if (!(r0 > 1)) r2c = 1; };
    let reach, steps, long = true;
    const f9c4 = m.u32(p + 0x9c4);
    if (f9c4 & 0x180) mark();
    else if (ver() >= 0xcc && (f9c4 & 0x400)) mark();
    else if (roll(m, p, 0xba8, 2) !== 0) {
      if (ver() >= 0xd5 && (m.u8(p + 0x882) & 1)) mark();
      else if (ver() >= 0xdb) {
        const q = m.u32(k + 0x34);
        if (q !== 0 && (m.u8(q + 0x882) & 1) && A.nearOwnEnd(m, q, m.i32(q + 0x4c), 300)) mark();
      }
    } else {
      const r2 = roll(m, p, 0xb90, 5);
      m.w32(DEBUG2, r2);
      if (!((m.u8(p + 0x882) & 1) && r2 !== 0)) {
        long = false;
        if (A.shortOf84(m, p, m.i32(k + 8))) {
          const gy = m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78);
          const d = K.length((m.i32(k + 4) - m.i32(p + 0x80)) | 0, (m.i32(k + 8) - gy) | 0);
          if (d < ((A.toGoal(m, p, true) + 0x96) | 0)) long = true;
        }
      }
    }
    const len = m.i32(k + 0x10);
    if (long) {
      const v = div(Math.imul(Math.imul(len, far), 2), 10);
      reach = v < ((len + 0xc8) | 0) ? v : (len + 0xc8) | 0;
      steps = len >= 0x78 ? 0xb : (div(len, 40) + 8) | 0;
    } else {
      const v = div(Math.imul(len, far), 10);
      reach = v < ((len + 0x64) | 0) ? v : (len + 0x64) | 0;
      steps = 7;
    }
    const q = m.u32(k + 0x34);
    if (q !== 0) {
      if (m.u8(q + 0x9bb) === 0) Mv.pressure(m, q);
      let go = true;
      if (m.i32(q + 0x8b0) === 0 && (ver() < 0xd4 || !strong)) go = false;
      if (go) {
        const d = (m.i32(m.u32(k + 0x34) + 0x4c) - m.i32(m.u32(p + 0x6c) + 0x578)) | 0;
        m.w32(DEBUG, d);
        const rq = m.u32(k + 0x34);
        if (!(abs(d) < 0x64) && !(m.u8(rq + 0x882) & 6) && !(m.u8(rq + 0x882) & 1) && m.u8(p + 0xb28) === 0 &&
            !Q.queryDA0(m, mt)) go = false;
      }
      if (go) {
        const r3 = roll(m, p, 0xb90, 5);
        m.w32(DEBUG2, r3);
        let t, c;
        if (strong) {
          t = (div(r3, 3) + 0x10) | 0;
          c = t > 0x15 ? 0x15 : t;
        } else {
          const a = div(m.i32(k + 0x10), 10);
          t = (div(r3, 2) + 0xb) | 0;
          c = a < t ? a : t;
        }
        if (!(steps > c)) steps = c;
        const top = (m.i32(k + 0x10) + 0xc8) | 0;
        if (!(reach > top)) reach = top;
        near13 = true;
      }
    }
    const ball = () => m.u32(mt + 0x6c);
    B.placeAt(m, ball(), m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
    m.w8(k + 0x2d, 0);
    if (near13 && A.restartPending(m, mt, 1)) {
      if (Q.queryDA0(m, mt)) {
        const rq = m.u32(k + 0x34);
        let set;
        if ((m.u8(rq + 0x882) & 6) && !A.nearFarEnd(m, rq, m.i32(rq + 0x4c), 300)) set = true;
        else {
          const r = m.u32(k + 0x34);
          set = !(m.u8(r + 0x882) & 0x60) && !(m.u8(r + 0x884) & 0x60) &&
            !A.nearFarEnd(m, r, m.i32(r + 0x4c), 0x1c2);
        }
        if (set) extra = 8;
      } else extra = 8;
    }
    if (!(flags & 0x10)) {
      let v = m.i32(k + 0x28);
      m.w32(DEBUG, v);
      let early = abs(v) > 6;
      if (!early) {
        v = m.i32(k + 0x28);
        m.w32(DEBUG, v);
        early = (abs(v) > 2 && m.i32(k + 0x10) > 0xc8) || m.i32(k) === 0x72;
      }
      if (early) {
        m.w32(DEBUG2, roll(m, p, 0xbec, 2));
        plot(m, mt, k, 1);
        plotted = true;
        const bl = ball();
        if (m.u8(bl + 0x3f06) !== 0) {
          for (let i = 1, at = bl + 0x58; i <= ((m.i32(bl + 0xc) - m.i32(bl + 4) + 1) | 0); i++, at += 0x10) {
            if (!onPitch(m, p, m.i32(at), m.i32(at + 4))) return 0x28;
          }
        }
      }
    }
    let close = false;
    if (m.u8(p + 0x882) & 7) {
      if (A.shortOf84(m, p, m.i32(p + 0x4c)) || m.u32(m.u32(p + 0x6c) + 0x530) === p) {
        if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
        const first = m.u32(p + 0x8b4);
        let o = first;
        if (m.u8(p + 0x9bb) === 0) { Mv.pressure(m, p); o = m.u32(p + 0x8b4); }
        close = Mv.distanceTo(m, p, m.i32(o + 0x48), m.i32(first + 0x4c), 1) < 0x96;
      }
    }
    const notFar = !A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2);
    const opp = m.u32(p + 0x70);
    const end = (opp + 0x534 + Math.imul(m.i32(opp + 0x568), 4)) >>> 0;
    for (let at = (opp + 0x534) >>> 0; at < end; at = (at + 4) >>> 0) {
      const o = m.u32(at);
      if (m.u8(o + 0x8a6) !== 1) continue;
      if (m.i32(o + 0x64) > 0x32 && roll(m, p, 0xba8, 2) === 0 &&
          !G.inAttackedBox(m, p, m.i32(o + 0x48), m.i32(o + 0x4c))) {
        m.w32(DEBUG2, Math.imul(roll(m, p, 0xb90, 5), 2));
        m.w32(DEBUG2, (m.i32(DEBUG2) + Math.imul(roll(m, p, 0xba8, 2), 2)) | 0);
        let w = (m.i32(DEBUG2) + Math.imul(roll(m, p, 0xb8c, 2), 2)) | 0;
        m.w32(DEBUG2, w);
        if (m.i32(o + 0x64) < 0xc8) { w = (w + 0xc8 - m.i32(o + 0x64)) | 0; m.w32(DEBUG2, w); }
        if (!A.facing(m, p, m.i32(o + 0x48), m.i32(o + 0x4c), (w + 0x82) | 0, 0)) continue;
      }
      let pass = true;
      if (m.i32(o + 0x64) >= 0x3c) {
        const d = i16(turnTo(m, hdg, i16(Mv.headingTo(m, p, m.i32(o + 0x48), m.i32(o + 0x4c)))));
        const lim = div(Math.imul((0x64 - d) | 0, reach), 100);
        if (!(m.i32(o + 0x64) < lim)) {
          pass = false;
          if (m.i32(o + 0x64) < Math.imul(steps, 10) && A.restartPending(m, mt, 1)) pass = true;
          else if (ver() >= 0xdb && A.nearFarEnd(m, o, m.i32(o + 0x4c), 300)) {
            // 4.1.5: an opponent near the far end facing the kick (45) and slow enough
            const d2 = turnTo(m, hdg, i16(Mv.headingTo(m, p, m.i32(o + 0x48), m.i32(o + 0x4c))));
            if (!(i16(d2) > 0x2d) && m.i32(o + 0x64) < reach) pass = true;
          }
        }
      }
      if (!pass) continue;
      if (!plotted) {
        plot(m, mt, k, ~flags & 1);
        m.w8(k + 0x2d, m.u32(ball() + 0x3ef0) === m.u32(p + 0x6c) ? 1 : 0);
        plotted = true;
        if ((flags & 0x80) && m.i32(ball() + 0x3ef8) <= -1 && m.u32(ball() + 0x3ef0) === 0) return 0;
      }
      if (!cut) {
        cut = true;
        if (m.u8(k + 0x2c) !== 0) {
          const bl = ball();
          if (m.i32(bl + 8) >= m.i32(bl + 0xc) && A.pastOf84(m, p, m.i32(k + 8))) m.w32(bl + 8, (m.i32(bl + 0xc) - 1) | 0);
        }
        if (A.nearFarEnd(m, p, m.i32(k + 8), 0x1c2)) {
          const bl = ball();
          if (m.i32(bl + 8) > ((m.i32(bl + 0xc) - 1) | 0)) m.w32(bl + 8, (m.i32(bl + 0xc) - 1) | 0);
        } else if (A.farBox(m, p, m.i32(k + 4), m.i32(k + 8), 0x3c, 100)) {
          const bl = ball();
          if (m.i32(bl + 8) > ((m.i32(bl + 0xc) - 2) | 0)) m.w32(bl + 8, (m.i32(bl + 0xc) - 2) | 0);
        }
        const bl = ball();
        if (m.u8(bl + 0x3f06) !== 0) {
          const last = m.i32(bl + 8);
          let at = (bl + 0x68) >>> 0;
          for (let i = (m.i32(bl + 4) + 1) | 0; i <= last; i++, at = (at + 0x10) >>> 0) {
            if (!onPitch(m, p, m.i32(at), m.i32(at + 4))) { m.w32(bl + 8, (i - 1) | 0); break; }
          }
        }
      }
      // the opponent against the plotted points from the first he can reach
      const first = (m.i32(ball() + 4) + 1) | 0;
      let lead = 0;
      if (m.u8(o + 0x9cc) === 0 && m.i32(o + 0x9c8) > first) lead = (m.i32(o + 0x9c8) - first) | 0;
      const keeper = o === m.u32(m.u32(p + 0x70) + 0x530) && A.pastOf84(m, o, m.i32(o + 0x4c));
      const pressing = ((m.u8(o + 0x882) & 0x60) !== 0 || (m.u8(o + 0x884) & 0x60) !== 0) &&
        A.pastOf84(m, o, m.i32(o + 0x4c));
      let n = (lead + extra + 2) | 0;
      let pt = (m.u32(mt + 0x6c) + 0x68 + lead * 0x10) >>> 0;
      let idx = (lead + first) | 0;
      if (idx > m.i32(ball() + 8)) { if (res > 10) return res; continue; }
      let nm1 = (n - 1) | 0, budget = (Math.imul(steps, n) + 10) | 0, near2 = Math.imul(n, 10), cap = 0;
      let hit = false, dist = 0, lim = 0;
      for (;;) {
        let skip = false;
        if (m.i32(pt + 8) > S.bb0Third(m, o)) skip = true;
        else if ((flags & 0x40) && !S.ownBox(m, p, m.i32(pt), m.i32(pt + 4))) skip = true;
        if (!skip) {
          dist = Mv.distanceTo(m, o, m.i32(pt), m.i32(pt + 4), 1);
          if (dist <= div(near2, 2)) return 0x14;
          if ((flags & 0xc) && m.i32(o + 0x64) >= 0x64 &&
              (!A.nearFarEnd(m, o, m.i32(pt + 4), 300) || A.farCorner(m, o, m.i32(pt), m.i32(pt + 4)))) {
            let ok;
            if (flags & 4) ok = A.nearOwnEnd(m, p, m.i32(pt + 4), 300);
            else if (flags & 8) ok = !A.nearFarEnd(m, p, m.i32(pt + 4), 0x1c2);
            else ok = false;
            if (!ok) skip = true;
          }
        }
        if (!skip) {
          lim = budget;
          if (lim > 0x64) lim = (div((lim - 0x64) | 0, 2) + 0x64) | 0;
          const turn = faceTurn(m, o, m.i32(pt), m.i32(pt + 4));
          if (r2c === 0) lim = (lim - div(turn, 2)) | 0;
          else {
            let c = (n + Math.imul(m.i32(o + 0x344), 2)) | 0;
            if (!(c > 2)) c = 2;
            lim = (lim + div(Math.imul(turn, -5), c)) | 0;
          }
          const z = m.i32(pt + 8);
          if (z > 10) {
            lim = (lim - div(z, 2)) | 0;
            if (z >= 0xf) lim = (lim + div(Math.imul(-z | 0, 2), nm1)) | 0;
          }
          const r = roll(m, p, 0xba8, 2);
          m.w32(DEBUG2, r);
          if (r === 0 && r2c === 0) {
            const q5 = div(lim, 5);
            lim = (lim + matchRange(m, mt, (q5 - 10) | 0, (-10 - q5) | 0)) | 0;
          }
          if (A.nearOwnEnd(m, p, m.i32(pt + 4), 300) || (near13 && m.u16(mt + 6) >= 0xd2)) {
            const sq = Math.imul(n, n);
            const c10 = sq < 10 ? sq : 10;
            const t3 = div(lim, 3);
            lim = (lim + (c10 > t3 ? c10 : t3)) | 0;
          }
          let capIt = true;
          const f = m.u32(mt + 0x6c8);
          if (heldUp(m, mt) && r2c !== 0) capIt = false;
          else if (m.u16(mt + 6) > 0xcc && r2c !== 0) {
            if (f & 0x8000) capIt = false;
            else if (m.i32(mt + 0x5ec4) === 6 && (m.u32(mt + 0x42424) !== 0 ||
                     (m.u32(mt + 0x423f8) !== 0 && (m.u32(m.u32(mt + 0x423f8) + 0x9c4) & 0x400)))) capIt = false;
            else if (m.u8(p + 0x8ad) !== 0) capIt = false;
          }
          if (capIt) {
            const c = cap < 0x19 ? 0x19 : cap;
            if (lim >= c) lim = c;
          }
          if (!(dist > lim)) { hit = true; break; }
        }
        cap = (cap + 0x14) | 0;
        budget = (budget + steps) | 0;
        n = (n + 1) | 0;
        near2 = (near2 + 10) | 0;
        nm1 = (nm1 + 1) | 0;
        idx = (idx + 1) | 0;
        pt = (pt + 0x10) >>> 0;
        if (!(idx <= m.i32(ball() + 8))) break;
      }
      if (hit) res = scoreHit(m, mt, p, o, pt, res, dist, lim, { keeper, notFar, close, pressing });
      if (res > 10) return res;
    }
    if (flags & 0x82) {
      if (!plotted) {
        plot(m, mt, k, 1);
        if ((flags & 0x80) && m.i32(ball() + 0x3ef8) <= -1 && m.u32(ball() + 0x3ef0) === 0) return 0;
      }
      return nearGoal(m, mt, p, res);
    }
    if (flags & 1) {
      if (!plotted) plot(m, mt, k, 0);
      return nearGoal(m, mt, p, res);
    }
    return res;
  }

  // An opponent who reaches a point: his chance added to the score.
  function scoreHit(m, mt, p, o, pt, res, dist, lim, t) {
    const dy = (m.i32(pt + 4) - m.i32(m.u32(m.u32(p + 0x6c) + 0x52c) + 0x4c)) | 0;
    m.w32(DEBUG, dy);
    const ady = abs(dy);
    const half = div(lim, 2);
    let big = t.keeper || A.farBox(m, o, m.i32(pt), m.i32(pt + 4), 0xb4, 0xdc) || (t.notFar && ady < 0x64) ||
      heldUp(m, mt);
    if (big) {
      res = (res + 5) | 0;
      if (dist < half) return (res + 5) | 0;
      if (((dist + 0x14) | 0) >= lim) return res;
      return (res + 3) | 0;
    }
    const mid = t.close || ady < 0x64 || (t.notFar && ady < 0xc8) || t.pressing ||
      A.nearFarEnd(m, o, m.i32(pt + 4), 300);
    if (mid) {
      res = (res + 3) | 0;
      if (dist <= 10) return (res + 5) | 0;
      if (dist < half) return (res + 3) | 0;
      if (((dist + 0x14) | 0) >= lim) return res;
      return (res + 2) | 0;
    }
    res = (res + 1) | 0;
    if (dist <= 10) return (res + 5) | 0;
    if (dist < half) return (res + 2) | 0;
    if (((dist + 0x14) | 0) >= lim) return res;
    return (res + 1) | 0;
  }

  const api = { pathRisk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPathRisk = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
