// Phase P3, stream C1: 0090f900 (4.1.0 00904840) MATCH_PLAYER: where and
// when the player should meet the ball. Walks the ball's flight path tick
// by tick (MATCH_BALL +0x58 + 16 * (tick - +4): x, y, height, tag) over a
// window, scores each point (distance, height, reach in time, ...) and
// keeps the best; the point goes to (*outX, *outY, *outH) and its tick is
// returned. With no point found, the option bits 0x100 / 0x80 are dropped
// one at a time and the walk is run again; then bit 0x40 falls back to a
// pending restart or the ball's resting point, bit 8 gives -1, and
// otherwise the restart spot and the match tick are returned. Ported from
// cm0304.exe 4.1.5 and compared with it (tools/match-oracle/groups_p3c1.py).
//
// The option bits (`flags`, the fourth argument):
//   0x2 a draw may let the player use his pace (008c6280) for the reach
//     test, and the reach tests (008c6e10, 008ca350) apply
//   0x4 add the x distance from +0x80 (left in the DEBUG global)
//   0x8 only points low enough to play (height against +0xbb0)
//   0x10 / 0x1000 stop early at a good enough point
//   0x20 the window starts at the match tick, not the one after
//   0x40 fall back to a pending restart / the ball's resting point
//   0x80 / 0x100 height / box-edge rules for the first walk
//   0x200 the distance is the player's own (+0x48, +0x4c)
//   0x400 penalise points before the ball's tick +0xc
//   0x2000 / 0x4000 a restart taken by a man (+0x42408 / +0x423dc) ends
//     the window at its tick (+0x1ec / +0x423e0)
//   0x8000 the player must reach the point by its tick
//   0x10000 the window may run past the ball's tick +0x10
//
// 4.1.5 against 4.1.0: from save version 0xdc (MATCH +6) the two restart
// limits of the window no longer check the restart's own tick nor the
// window's start, and the 0x4000 one always ends a tick early; the 0x40
// fallback then also needs the restart tick to be after the match tick
// unless bit 0x20 is set. Below 0xdc the code is the 4.1.0 one.
//
// Fields used here beyond those named in act-common.js: MATCH_PLAYER
// +0x7be a signed byte figure, +0xb8c / +0xb90 / +0xbb0 / +0xc30 figures,
// +0x7c / +0x78 the pitch size the fallback points are clamped to, +0x70
// the player's number the ball's +0x3ef0 is compared with, +0xaa7 the
// "ball side" flag; MATCH +0x1ec / +0x423e0 restart ticks of the men at
// +0x42408 / +0x423dc (their +0x34 a tick), +0xd0 a look-ahead tick,
// +0x6d8 the restart spot's height; MATCH_BALL +8 the last tick of the
// path, +0xc / +0x10 ticks, +0x3c / +0x40 / +0x44 the resting point,
// +0x3ef0 who played it, +0x3ef8 the next bounce's tick.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const L = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;          // scratch global the x distance is left in
  const SEVEN = 0x00ab6eb8;          // double 7.0
  const ONE = 0x00ab62b8;            // double 1.0
  const HUNDREDTH = 0x00be8af8;      // double 0.01

  const match = (m, p) => m.u32(p + 0x68);
  const ballOf = (m, p) => m.u32(m.u32(p + 0x68) + 0x68);
  const third = v => div(v, 3);
  // the height limit the +0xbb0 figure sets: (+0xbb0 + 2) / 3 + k
  const reachLimit = (m, p, k) => (third((m.i32(p + 0xbb0) + 2) | 0) + k) | 0;
  const rand = (m, p, n) => R.randLogged(m, p, n | 0);
  const dist = (m, p, x, y) => B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
  const box = (m, p, x, y) => (P.mayAttackBox(m, p, x, y) & 0xff) !== 0;
  const endX = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);

  // distance plus the squared height (integer, through _ftol)
  function plusSquare(m, p, x, y, h) {
    const sq = Math.imul(h, h);
    return Mv.ftol(dist(m, p, x, y) + sq);
  }
  // distance plus (height - 7)^3 / 100 (doubles, through _ftol)
  function plusCube(m, p, x, y, h) {
    const b = h - A.f64(m, SEVEN);
    const one = A.f64(m, ONE);
    const cube = (one * b) * (b * b);
    const d = dist(m, p, x, y);
    return Mv.ftol(d + cube * A.f64(m, HUNDREDTH));
  }

  // The point of the ball's path at tick key(match), clamped to the pitch
  // (x to 0..+0x7c, y to 0..+0x78), into the outputs; returns the tick.
  function pathPoint(m, p, out, key) {
    const at = off => {
      const mt = match(m, p);
      const b = m.u32(mt + 0x68);
      const t = m.i32(mt + key);
      return m.i32((b + ((t - m.i32(b + 4)) << 4) + off) >>> 0);
    };
    let x = at(0x58);
    if (x < 0) x = 0; else if (x > m.i32(p + 0x7c)) x = m.i32(p + 0x7c); else x = at(0x58);
    m.w32(out.x, x);
    let y = at(0x5c);
    if (y < 0) y = 0; else if (y > m.i32(p + 0x78)) y = m.i32(p + 0x78); else y = at(0x5c);
    m.w32(out.y, y);
    m.w32(out.h, at(0x60));
    return m.i32(match(m, p) + key);
  }

  // A restart tick at MATCH+key (of the man at +man) usable by the 0x40
  // fallback: set, not before the match tick (one later from version 0xdc
  // without bit 0x20) and inside the ball's path.
  function restartUsable(m, p, flags, ver, key) {
    if (!(m.i32(match(m, p) + key) > -1)) return false;
    const inc = ver >= 0xdc && (flags & 0x20) === 0 ? 1 : 0;
    const mt = match(m, p);
    if (m.i32(mt + key) < ((m.i32(mt + 0xb0) + inc) | 0)) return false;
    const b = m.u32(mt + 0x68);
    return m.i32(mt + key) < m.i32(b + 8);
  }

  function interceptPoint(m, p, outX, outY, outH, flags) {
    flags >>>= 0;
    const out = { x: outX >>> 0, y: outY >>> 0, h: outH >>> 0 };
    let best = 0, bestTick = 0, bestScore = 2000, count = 0;
    let warned = 0, rolled = 0, pace = 0;

    if (flags & 2) {
      const r1 = rand(m, p, m.i32(p + 0xb8c) + 2);
      const r2 = rand(m, p, m.i32(p + 0xb90) + 5);
      const k = m.i8(p + 0x7be);
      const r3 = rand(m, p, 100);
      if (Math.imul((div(k, 2) + 10) | 0, Math.imul(r2, r1)) > r3) {
        rolled = 1;
        pace = Mv.paceA(m, p);
      }
    }

    // the window [start, end]
    let start = m.i32(match(m, p) + 0xb0);
    const mt0 = match(m, p);
    if ((flags & 0x20) === 0) start = (start + 1) | 0;
    let ver = m.u16(match(m, p) + 6);
    let end = m.i32(m.u32(match(m, p) + 0x68) + 8);
    if (ver >= 0xdc) {
      if ((flags & 0x2000) && m.u32(mt0 + 0x42408) !== 0) {
        const v = m.i32(mt0 + 0x1ec);
        if (v > -1 && end >= v) end = v;
      }
    } else if ((flags & 0x2000) && m.u32(mt0 + 0x42408) !== 0) {
      let mt = match(m, p);
      const q = m.u32(mt + 0x42408);
      if (m.i32(mt + 0x1ec) >= m.i32(q + 0x34)) {
        mt = match(m, p);
        const v = m.i32(mt + 0x1ec);
        if (v > start && end >= v) end = v;
      }
    }
    const mt1 = match(m, p);
    ver = m.u16(mt1 + 6);
    if (ver >= 0xdc) {
      if ((flags & 0x4000) && m.u32(mt1 + 0x423dc) !== 0) {
        let v = m.i32(mt1 + 0x423e0);
        if (v > -1) {
          v = (v - 1) | 0;
          if (end >= v) end = v;
        }
      }
    } else if ((flags & 0x4000) && m.u32(mt1 + 0x423dc) !== 0) {
      let mt = match(m, p);
      const q = m.u32(mt + 0x423dc);
      if (m.i32(mt + 0x423e0) >= m.i32(q + 0x34)) {
        mt = match(m, p);
        let v = m.i32(mt + 0x423e0);
        if (v > start) {
          if (ver >= 0xd4) v = (v - 1) | 0;
          if (end >= v) end = v;
        }
      }
    }
    if ((flags & 0x10000) === 0) {
      let v = m.i32(ballOf(m, p) + 0x10);
      if (v > -1) {
        v = (v - 1) | 0;
        if (end >= v) end = v;
      }
    }
    const bounce = m.i32(ballOf(m, p) + 0x3ef8);
    if (bounce > -1) {
      const mt = match(m, p);
      const b = m.u32(mt + 0x68);
      if (m.i32(mt + 0xb0) <= m.i32(b + 0x3ef8)) {
        const lim = (bounce - 1) | 0;
        const mx = start > lim ? start : lim;
        if (end >= mx) end = mx;
      }
    }

    for (;;) {
      // one walk over the window
      const ball = ballOf(m, p);
      let e = (ball + 0x58 + ((start - m.i32(ball + 4)) << 4)) >>> 0;
      for (let t = start; t <= end; t = (t + 1) | 0, e = (e + 16) >>> 0) {
        if (step(t, e) === STOP) break;
      }
      if (best !== 0) {
        m.w32(out.x, m.i32(best));
        m.w32(out.y, m.i32(best + 4));
        m.w32(out.h, m.i32(best + 8));
        return bestTick;
      }
      if (flags & 0x100) { flags = (flags & ~0x100) >>> 0; continue; }
      if (flags & 0x80) { flags = (flags & ~0x80) >>> 0; continue; }
      break;
    }

    if (flags & 0x40) {
      const v = m.u16(match(m, p) + 6);
      if (v >= 0xd9) {
        if ((flags & 0x2000) && restartUsable(m, p, flags, v, 0x1ec)) return pathPoint(m, p, out, 0x1ec);
        if ((flags & 0x4000) && restartUsable(m, p, flags, v, 0x423e0)) return pathPoint(m, p, out, 0x423e0);
      }
      const mt = match(m, p);
      if (m.i32(mt + 0xd0) >= m.i32(mt + 0xb0) && m.i32(mt + 0xd0) < m.i32(m.u32(mt + 0x68) + 8)) {
        return pathPoint(m, p, out, 0xd0);
      }
      let x = m.i32(ballOf(m, p) + 0x3c);
      if (x < 0) x = 0; else if (x > m.i32(p + 0x7c)) x = m.i32(p + 0x7c);
      m.w32(out.x, x);
      let y = m.i32(ballOf(m, p) + 0x40);
      if (y < 0) y = 0; else if (y > m.i32(p + 0x78)) y = m.i32(p + 0x78);
      m.w32(out.y, y);
      m.w32(out.h, m.i32(ballOf(m, p) + 0x44));
      return m.i32(ballOf(m, p) + 8);
    }
    if (flags & 8) return -1;
    m.w32(out.x, m.i32(match(m, p) + 0x6d0));
    m.w32(out.y, m.i32(match(m, p) + 0x6d4));
    m.w32(out.h, m.i32(match(m, p) + 0x6d8));
    return m.i32(match(m, p) + 0xb0);

    // -- one point of the path: NEXT, or STOP (end the walk) ----------------
    function step(t, e) {
      if (best !== 0 && m.i32(e + 0xc) <= 0xf) return STOP;
      const x = () => m.i32(e), y = () => m.i32(e + 4), h = () => m.i32(e + 8);
      let score;
      // the base score; NEXT when the point is out
      const base = () => {
        if ((flags & 0x200) && !box(m, p, x(), y())) {
          const hh = h();
          score = hh > 0 ? plusSquare(m, p, x(), y(), hh) : dist(m, p, x(), y());
          if (m.u16(match(m, p) + 6) < 0xd8) return true;
          if (flags & 0x800) {
            if (h() < 0xf) return false;
            return h() <= reachLimit(m, p, 0x13);
          }
          if (flags & 0x100) {
            if (B.distanceBetween(x(), y(), m.i32(p + 0x80), endX(m, p)) <= 100) return true;
            return !(h() > 10);
          }
          if (flags & 0x80) return h() < 10;
          return true;
        }
        if (flags & 0x800) {
          const hh = h();
          if (hh < 0xf) return false;
          if (hh > reachLimit(m, p, 0x13)) return false;
          score = hh <= 20 ? dist(m, p, x(), y()) : plusCube(m, p, x(), y(), hh);
          return true;
        }
        if (flags & 0x100) {
          const d = B.distanceBetween(x(), y(), m.i32(p + 0x80), endX(m, p));
          if (d > 100) {
            if (h() > 12) return false;
            score = dist(m, p, x(), y());
            return true;
          }
          const hh = h();
          score = hh <= 20 ? dist(m, p, x(), y()) : plusCube(m, p, x(), y(), hh);
          return true;
        }
        const hh = h();
        if (flags & 0x80) {
          if (hh >= 10) return false;
          score = hh > 0 ? plusSquare(m, p, x(), y(), hh) : dist(m, p, x(), y());
          return true;
        }
        score = hh <= 20 ? dist(m, p, x(), y()) : plusCube(m, p, x(), y(), hh);
        return true;
      };
      if (!base()) return NEXT;

      // the height the player can reach
      const ver = m.u16(match(m, p) + 6);
      const f882 = m.u8(p + 0x882);
      if (ver >= 0xd5) {
        if ((f882 & 1) && !box(m, p, x(), y())) {
          let k = 2;
          if (rand(m, p, m.i32(p + 0xb90) + 5) !== 0) k = rand(m, p, m.i32(p + 0xc30)) <= 10 ? 5 : 2;
          if (h() > reachLimit(m, p, 0x13 - k)) return NEXT;
        } else {
          let q = 0;
          if ((m.u8(p + 0x882) & 6) && (q = m.u32(match(m, p) + 0x42408)) !== 0 && m.u8(q + 0x9c1) !== 0) {
            const k = rand(m, p, m.i32(p + 0xb90) + 5) !== 0 ? 3 : 2;
            if (h() > reachLimit(m, p, 0x13 - k)) return NEXT;
          } else if (m.u8(p + 0xaa7) === 0 && (flags & 8)) {
            if (rand(m, p, m.i32(p + 0xb90) + 5) !== 0 && h() > reachLimit(m, p, 0x11)) return NEXT;
          }
        }
      } else if ((f882 & 1) && !box(m, p, x(), y())) {
        if (h() > reachLimit(m, p, 0x11) && rand(m, p, m.i32(p + 0xb90) + 5) !== 0) return NEXT;
      }

      // away from the player's line: a heavier score
      if (flags & 1) {
        const mt = match(m, p);
        const bits = m.u32(mt + 0x6c8);
        const px = x();
        const far = (bits & 0x20000) === 0 ? m.u8(mt + 0x4268c) !== 0 : m.u32(mt + 0x5ebc) !== m.u32(p + 0x6c);
        const py = y();
        const outside = ownEnd => {
          if (ownEnd ? py <= ((m.i32(p + 0x78) - 0xb4) | 0) : py >= 0xb4) return true;
          if (px <= ((m.i32(p + 0x80) - 0xdc) | 0)) return true;
          return !(px < ((m.i32(p + 0x80) + 0xdc) | 0));
        };
        if (outside(far) && outside(m.u32(match(m, p) + 0x5ebc) === m.u32(p + 0x6c))) {
          const a = (score + 50) | 0, b3 = Math.imul(score, 3);
          score = b3 > a ? b3 : a;
        }
      }

      // reach in time
      let late = 0;
      if (flags & 2) {
        const reach = tight => (A.reachable(m, p, x(), y(), t, tight) & 0xff) !== 0;
        let how;                                 // 'far' +200, 'slow' / 'late' divide
        if (!reach(0)) how = 'far';
        else if (!rolled) how = reach(1) ? 'late' : 'slow';
        else if (score >= 200 && (m.u8(p + 0x882) & 1) === 0 && ((t - start) | 0) < 0x14) how = null;
        else {
          const tt = L.arrivalTick(m, p, x(), y(), pace, 0);
          if (tt <= t) how = 'late';
          else how = ((tt - 2) | 0) > t ? 'far' : 'slow';
        }
        if (how === 'far') score = (score + 200) | 0;
        else if (how === 'slow') {
          const q = div((t - start - 8) | 0, 2);
          score = div((score - 50) | 0, q > 1 ? q : 1);
        } else if (how === 'late') {
          const q = div((t - start) | 0, 2);
          score = (score - 100) | 0;
          late = 1;
          score = div(score, q > 1 ? q : 1);
        }
      }
      if (flags & 4) {
        const dx = (x() - m.i32(p + 0x80)) | 0;
        m.w32(DEBUG, dx);
        score = (score + (dx > 0 ? dx : -dx)) | 0;
      }
      const f400 = flags & 0x400;
      if (f400) {
        const c = m.i32(ballOf(m, p) + 0xc);
        if (t >= c) {
          const v = Math.imul((c - t + 5) | 0, 0x32);
          score = (score - (v < 0 ? 0 : v)) | 0;
        } else if (score < 0) {
          score = 0;
        }
      }
      if (flags & 8) {
        if (score > 200 || h() > reachLimit(m, p, 0x13)) {
          const b = ballOf(m, p);
          if (m.u32(b + 0x3ef0) !== m.u32(p + 0x70)) return NEXT;
          if (m.i32(b + 0x10) !== ((t + 1) | 0)) return NEXT;
        }
      }
      if (flags & 0x8000) {
        const g = m.u32(m.u32(p + 0x6c) + 0x444);
        const pc = m.u8(g + 0x890) !== 0 ? GT.halfPaces(m, p) : Mv.paceC(m, p);
        const yy = y();
        if (L.arrivalTick(m, p, x(), yy, pc, 0) > t) return NEXT;
      }
      if (best !== 0 && bestScore <= score) return NEXT;
      count = (count + 1) | 0;
      best = e;
      bestTick = t;
      bestScore = score;
      if (f400 && m.i32(ballOf(m, p) + 0xc) > t) return NEXT;
      if (flags & 0x10) {
        if (late) return STOP;
        if (h() <= reachLimit(m, p, 0x10)) return STOP;
        if (score <= 0) return STOP;
        if (warned) return STOP;
        warned = 1;
      }
      if (flags & 0x1000) {
        if (late) return STOP;
        let lim = Math.imul(count, count) << 1;
        if (lim >= 0x19) lim = 0x19;
        if (score <= lim) return STOP;
      }
      return NEXT;
    }
  }
  const NEXT = 0, STOP = 1;

  const api = { interceptPoint };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMInterceptPoint = api;
})(this);
