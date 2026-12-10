// MATCH_BALL: the ball's flight path, bounces, and the goal frame and net,
// ported from cm0304.exe 4.1.0, moved to 4.1.5 (one change, in plot_bounce)
// and compared with the 4.1.5 original function by function
// (tools/match-oracle, groups_m3_ball.py).
//
// A MATCH_BALL (0x3f24 bytes) holds a precomputed path, one point per
// match tick:
//   +0x04 tick of path[0]       +0x08 last tick of the path   +0x0c tick the ball lands
//   +0x10 tick it leaves play   +0x14..0x1c position at the start of the kick
//   +0x20 goal-line y (pitch length - 1)    +0x24 touchline x (width - 1)
//   +0x28 goal centre x          +0x2c halfway line y
//   +0x30..0x38 kick target x, y, height  +0x3c..0x44 last point of the path
//   +0x48..0x50 where the path last crossed a goal line (x, y, height)
//   +0x54 MATCH
//   +0x58 path[1000], 16 bytes each: x, y, height, tag
//   +0x3ed8 ticks of the first four bounces, +0x3ee8 their count (short)
//   +0x3eec heading of the kick (degrees, short)
//   +0x3ef0 team credited with a goal, 0 while none
//   +0x3ef4 how close the ball came to the goal frame (-1000 when it did not)
//   +0x3ef8 tick it hit the frame, -1 when it did not
//   +0x3efc team whose crossbar it hit, +0x3f00 team whose post it hit
//   +0x3f04 heading after hitting the frame (short)
//   +0x3f06 out of play (byte)   +0x3f07 path finished early (byte)
//   +0x3f08 random number drawn per kick  +0x3f0c x where it hit the side netting, -1
//   +0x3f10 kind of kick   +0x3f14/+0x3f18/+0x3f1c friction terms (per mille)
//   +0x3f20 a tick stamp
// Units: x across the pitch, y along it, height up; the goal is 80 wide
// (posts at goal centre x -40 and +40) and the crossbar at height 27.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const P = node ? require('./person.js') : root.CMPerson;
  const { div, rem, mul, i16 } = C;

  const DEBUG = 0x00ea5a8c;          // a global several helpers write a difference to (4.1.0 00e907e4)
  const DISTANCE_ANGLE = 0x00d55998; // spin drift per spin kind and amount (12-byte entries) (4.1.0 00d406f0)
  const SQRT_TABLE = 0x00e74d48;     // si_sqrt_table: square roots of 0..49999 (4.1.0 00e5faa0)
  const DIRECTION = 0x00eebf90;      // direction_table: x, y per degree, scaled by 2^14 (4.1.0 00ed6ce8)
  const PATH = 0x58, ENTRY = 16, PATH_LEN = 1000;
  const BALL_SIZE = 0x3f24;

  function report(m, msg) {
    if (m.hooks.error) m.hooks.error(msg);
  }

  // ---- helpers on the MATCH and the tables --------------------------------

  // 008bb810: the team that is not MATCH+0x5ebc, of the two at +0x88/+0x8c.
  function otherTeam(m, match) {
    const a = m.i32(match + 0x88);
    return m.i32(match + 0x5ebc) === a ? m.i32(match + 0x8c) : a;
  }

  // 008bb830: MATCH::random_below, reported to the logger like rand_logged.
  function randomLogged(m, match, n) {
    const v = R.randomBelow(m, match + R.MATCH_RANDOM, n);
    if (m.u32(match + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // 008c3810 / 008c3850: sideways drift (x, y) of a ball with spin kind
  // `kind` after `amount` ticks. Beyond the table's 100 columns it is
  // extrapolated linearly from column 50.
  function spinDrift(m, kind, amount, field) {
    kind = i16(kind);
    if (amount < 100) {
      return m.i32((DISTANCE_ANGLE + mul((mul(kind, 100) + amount) | 0, 12) + field) >>> 0);
    }
    const at50 = m.i32((DISTANCE_ANGLE + 50 * 12 + mul(kind, 1200) + field) >>> 0);
    return div(mul(at50, amount), 50);
  }
  const spinDriftX = (m, kind, amount) => spinDrift(m, kind, amount, 0);
  const spinDriftY = (m, kind, amount) => spinDrift(m, kind, amount, 4);

  // 008c65e0: rounded distance between two points (exact integer root).
  const distanceBetween = (x0, y0, x1, y1) => K.length((x1 - x0) | 0, (y1 - y0) | 0);

  // 008c7c80: square root by table. Out-of-range values are reported and
  // halved until they fit.
  function sqrtTable(m, v) {
    v |= 0;
    while (v < 0 || v > 49999) {
      report(m, 'Match square root table parameter too big');
      v = div(v, 2);
    }
    return m.i32(SQRT_TABLE + v * 4);
  }

  // 008c98a0: distance between two points by the square-root table.
  function tableDistance(m, x0, y0, x1, y1) {
    const dx = (x1 - x0) | 0, dy = (y1 - y0) | 0;
    return sqrtTable(m, (mul(dy, dy) + mul(dx, dx)) | 0);
  }

  // 008c7610: difference between two headings in degrees, 0..180 (short).
  function headingDifference(m, a, b) {
    const d = (i16(a) - i16(b)) | 0;
    m.w32(DEBUG, d);
    const abs = d > 0 ? d : -d | 0;
    return i16(abs) > 180 ? i16(360 - abs) : i16(abs);
  }

  // ---- the flight curve (CURVE, see curve.js) -----------------------------

  const slot = (c, k) => c + k * 4;

  // 0094bac0: put the ball at (x, y) and turn it to `heading`, keeping its
  // speed; the curve becomes a straight line.
  function redirect(m, c, x, y, heading) {
    m.w32(slot(c, 0), x << 14);
    m.w32(slot(c, 1), y << 14);
    const h = i16(heading);
    const dy = m.i32((DIRECTION + 4 + mul(h, 8)) >>> 0) >> 7;
    const dx = m.i32((DIRECTION + mul(h, 8)) >>> 0) >> 7;
    const speed = K.length(m.i32(slot(c, 10)) >> 7, m.i32(slot(c, 11)) >> 7);
    m.w32(slot(c, 11), mul(speed, dy));
    m.w32(slot(c, 10), mul(speed, dx));
    for (const k of [12, 13, 14, 15]) m.w32(slot(c, k), 0);
    m.w32(slot(c, 18), -1);
  }

  // 0094bb30: a straight line from the start point to the end point.
  function straight(m, c) {
    const g = k => m.i32(slot(c, k));
    m.w32(slot(c, 1), g(3) << 14);
    m.w32(slot(c, 0), g(2) << 14);
    m.w32(slot(c, 10), mul((g(8) - g(2)) | 0, g(16)));
    m.w32(slot(c, 11), mul((g(9) - g(3)) | 0, g(16)));
    for (const k of [12, 14, 13, 15]) m.w32(slot(c, k), 0);
    m.w32(slot(c, 18), -1);
  }

  // 0094c620: continue the flight from (x, y) for `dist` more units in the
  // current direction of travel, bent sideways by `bend`, over `steps` ticks.
  function resume(m, c, x, y, dist, bend, steps) {
    const s = (k, v) => m.w32(slot(c, k), v | 0), g = k => m.i32(slot(c, k));
    s(2, x); s(3, y);
    const step = div(0x4000, steps);
    const vy = g(11) >> 7, vx = g(10) >> 7;
    s(17, steps);
    s(16, step);
    const len = K.length(vx, vy);
    if (len <= 0) {
      s(8, g(2)); s(9, g(3));
      s(0, g(2) << 14); s(10, 0); s(12, 0); s(14, 0);
      s(1, g(3) << 14); s(11, 0); s(13, 0); s(15, 0);
      s(18, -1);
      return;
    }
    if (bend === 0) {
      s(8, div(mul(vx, dist), len) + g(2));
      s(9, div(mul(vy, dist), len) + g(3));
      straight(m, c);
      return;
    }
    const b4 = mul(bend, 4), d2 = mul(dist, dist);
    const r = K.isqrt32((mul(b4, b4) + d2) >>> 0);
    const side = div(mul(b4, dist), r), ahead = div(d2, r);
    const ex = div((mul(side, vy) + mul(ahead, vx)) | 0, len);
    const ey = div((mul(ahead, vy) - mul(side, vx)) | 0, len);
    const len3 = mul(len, 3);
    const p1x = (div(mul(r, vx), len3) + g(2)) | 0;
    s(4, p1x);
    const p1y = (div(mul(r, vy), len3) + g(3)) | 0;
    s(6, div(ex, 3) + p1x);
    s(5, p1y);
    s(7, div(ey, 3) + p1y);
    s(8, g(2) + ex);
    s(9, g(3) + ey);
    K.coefficients(m, c);
  }

  // Quarter the speed after the ball hits the net or the side netting.
  function damp(m, c, by) {
    for (const k of [12, 14, 13, 15]) m.w32(slot(c, k), 0);
    m.w32(slot(c, 10), div(m.i32(slot(c, 10)), by));
    m.w32(slot(c, 18), -1);
    m.w32(slot(c, 11), div(m.i32(slot(c, 11)), by));
  }

  // ---- MATCH_BALL set-up and queries ---------------------------------------

  // 0094c800: constructor.
  function construct(m, b) {
    m.w32(b, 0x00c44d3c);             // MATCH_BALL::vftable (4.1.0 00c33b9c)
    m.w32(b + 8, -1); m.w32(b + 0xc, -1); m.w32(b + 4, -1);
    m.w16(b + 0x3ee8, 0);
    m.w32(b + 0x3ef0, 0);
    m.w32(b + 0x3ef4, -1000);
    m.w8(b + 0x3f06, 0);
    m.w32(b + 0x3ef8, -1);
  }

  // 0094c840: set up for a match: ball on the centre spot, pitch geometry
  // from the match info block, and friction terms by pitch condition
  // (info+0x1e bits: 1 heavy, 2 and 0x20 soft, 8 very heavy, 0x10 and 0x40
  // fast, 4 a further adjustment).
  function initForMatch(m, b, match) {
    m.w32(b + 0x54, match);
    const info = m.u32(match + 0x7c);
    const cx = m.i32(info + 0x10);
    m.w32(b + 0x5c, m.i32(info + 0x14));
    m.w32(b + 0x58, cx);
    m.w16(b + 0x3eec, 0); m.w32(b + 0x3ef0, 0); m.w8(b + 0x3f06, 0);
    m.w32(b + 0x60, 0); m.w32(b + 0x64, 0);
    m.w32(b + 0x3f0c, -1); m.w32(b + 0x3f10, -1);
    m.w32(b + 0x3ef4, -1000); m.w32(b + 0x10, -1);
    const now = m.i32(match + 0xb0);
    m.w16(b + 0x3eec, 0); m.w32(b + 0x3ef0, 0); m.w16(b + 0x3f04, 0);
    m.w32(b + 0x3f00, 0); m.w32(b + 0x3efc, 0); m.w8(b + 0x3f06, 0);
    m.w32(b + 0x3ef8, -1);
    m.w32(b + 8, now); m.w32(b + 0xc, now); m.w32(b + 4, now);
    m.w32(b + 0x3ef4, -1000);
    m.w32(b + 0x20, m.i32(info + 8) - 1);
    m.w32(b + 0x24, m.i32(info + 0xc) - 1);
    m.w32(b + 0x28, m.i32(info + 0x10));
    const cy = m.i32(info + 0x14);
    for (const o of [0x1c, 0x18, 0x14, 0x44, 0x40, 0x3c, 0x38, 0x34, 0x30, 0x3f0c, 0x3f10]) m.w32(b + o, -1);
    m.w32(b + 0x2c, cy);
    let roll = 300, bounce = 400, slide = 300;
    const bits = () => m.u8(info + 0x1e);
    if (bits() & 1) { roll = 150; slide = 150; bounce = 200; }
    if (bits() & 2) { roll = div(roll * 10, 15); slide = div(slide * 10, 15); bounce = div(bounce * 10, 15); }
    if (bits() & 8) { roll = div(roll, 3); slide = div(slide, 3); bounce = div(bounce, 3); }
    if (bits() & 0x10) { roll = div(roll * 15, 10); slide = div(slide * 12, 10); }
    if (bits() & 0x20) { roll = div(roll * 10, 15); slide = div(slide * 10, 15); }
    if (bits() & 0x40) { roll = div(roll * 15, 10); slide = div(slide * 125, 100); bounce = div(bounce * 125, 100); }
    if (bits() & 4) { roll = div(roll * 12, 10); slide = div(slide * 11, 10); bounce = div(bounce * 11, 10); }
    m.w32(b + 0x3f14, roll); m.w32(b + 0x3f1c, slide); m.w32(b + 0x3f18, bounce);
  }

  // 0094bd70: forget the path.
  function clearPath(m, b) {
    m.w32(b + 8, -1); m.w32(b + 0xc, -1); m.w32(b + 4, -1);
    m.w16(b + 0x3ee8, 0);
    m.w32(b + 0x3ef0, 0);
    m.w32(b + 0x3ef4, -1000);
    m.w8(b + 0x3f06, 0);
    m.w32(b + 0x3ef8, -1);
  }

  // 0094bdb0: remember the current match tick.
  function stampTick(m, b) {
    m.w32(b + 0x3f20, m.i32(m.u32(b + 0x54) + 0xb0));
  }

  // 0094c0d0: place the ball at (x, y, height) with no path.
  function placeAt(m, b, x, y, h) {
    m.w32(b + 0x58, x); m.w32(b + 0x60, h); m.w32(b + 0x64, 0);
    m.w16(b + 0x3eec, 0); m.w32(b + 0x3ef0, 0); m.w8(b + 0x3f06, 0);
    m.w32(b + 0x5c, y);
    m.w32(b + 0x3ef4, -1000); m.w32(b + 0x10, -1);
    m.w32(b + 0x3f0c, -1); m.w32(b + 0x3f10, -1);
    const now = m.i32(m.u32(b + 0x54) + 0xb0);
    m.w32(b + 8, now); m.w32(b + 0xc, now); m.w32(b + 4, now);
  }

  // The path index for tick t: clamped to the path's first and last tick.
  function pathIndex(m, b, t) {
    const first = m.i32(b + 4), last = m.i32(b + 8);
    const lo = t <= first ? first : t;
    let at = last;
    if (lo < last) at = t <= first ? first : t;
    return (at - first) | 0;
  }

  const ballPlayer = (m, b) => m.u32(m.u32(b + 0x54) + 0x423f8);

  // 0094c080: y of the ball at tick t (the ball player's when one has it).
  function yAt(m, b, t) {
    const p = ballPlayer(m, b);
    if (p !== 0) return m.i32(p + 0x4c);
    return m.i32(b + PATH + 4 + pathIndex(m, b, t) * ENTRY);
  }

  // 0094bf40 / 0094bdc0 (4.1.5 009581a0 / 00958020): the ball's point at
  // tick t (0094bdc0 uses the current tick, `current`): from the path, or,
  // when a player has the ball, from him (movement.js holderPoint; the two
  // entry points differ there).
  function pointValues(m, b, t, current = false) {
    if (ballPlayer(m, b) !== 0) {
      const Mv = node ? require('./movement.js') : root.CMMove;
      return Mv.holderPoint(m, b, t, current);
    }
    const e = b + PATH + pathIndex(m, b, t) * ENTRY;
    return { x: m.i32(e), y: m.i32(e + 4), h: m.i32(e + 8), tag: m.i32(e + 12) };
  }
  // Written through the out-pointers in the original's order: callers pass
  // fields of the MATCH itself (e.g. +0x6d0..+0x6dc), so a value written
  // early is what a later step reads (0094bdc0 writes the height, MATCH
  // +0x6d8, before ball_at_feet reads +0x6d8).
  function pointAt(m, b, t, out, current = false) {
    if (ballPlayer(m, b) !== 0) {
      const Mv = node ? require('./movement.js') : root.CMMove;
      Mv.holderPointAt(m, b, t, out, current);
      return;
    }
    const e = b + PATH + pathIndex(m, b, t) * ENTRY;
    m.w32(out.x, m.i32(e)); m.w32(out.y, m.i32(e + 4));
    m.w32(out.h, m.i32(e + 8)); m.w32(out.tag, m.i32(e + 12));
  }
  // 0094bdc0 (4.1.5 00958020): the point at the current tick. The tick
  // (MATCH+0xb0) is read only on the paths that use it: a ball player in
  // action 0x1c2 / 0x1c3 never reads it (the shadow counts such a read).
  function pointNow(m, b, out) {
    const tick = () => m.i32(m.u32(b + 0x54) + 0xb0);
    if (ballPlayer(m, b) !== 0) {
      const Mv = node ? require('./movement.js') : root.CMMove;
      Mv.holderPointAt(m, b, tick, out, true);
      return;
    }
    pointAt(m, b, tick(), out);
  }

  // 0094c230: tick of the next bounce still to come, else the current tick.
  function nextBounceTick(m, b) {
    const n = m.i16(b + 0x3ee8);
    const now = () => m.i32(m.u32(b + 0x54) + 0xb0);
    let count = 1;
    if (n > 1) {
      let i = 1;
      do {
        const t = (i < 1 || n < i) ? m.i32(b + 8) : m.i32(b + 0x3ed4 + i * 4);
        if (now() <= t) return t;
        count = (count + 1) << 24 >> 24;
        i = count;
      } while (i < n);
    }
    return now();
  }

  // 0094c290: with the match's "keep in play" flag (+0x6c8 bit 0x200), pull
  // (x, y) back onto the pitch. Returns 0 inside; 1/2 over the near/far goal
  // line (4/5 when a goal was scored), 3 over a touchline.
  function keepInPlay(m, b, px, py) {
    if ((~m.u32(m.u32(b + 0x54) + 0x6c8) & 0x200) !== 0) return 0;
    // the length (+0x20) and width (+0x24) are read only where the
    // original reads them
    const L = () => m.i32(b + 0x20);
    const x = m.i32(px);
    const touch = edge => {
      m.w32(px, edge);
      if (m.i32(py) < 0) { m.w32(py, 0); return 1; }
      const l = L();
      if (l < m.i32(py)) { m.w32(py, l); return 2; }
      return 3;
    };
    if (x < 0) return touch(0);
    const W = m.i32(b + 0x24);
    if (W < x) return touch(W);
    if (m.i32(py) < 0 || L() < m.i32(py)) {
      const goal = m.i32(b + 0x3ef0) === 0 ? 0 : 3;
      if (m.i32(py) < 0) { m.w32(py, 0); return goal + 1; }
      const l = L();
      if (l < m.i32(py)) { m.w32(py, l); return goal + 2; }
    }
    return 0;
  }

  // 0094c380 / 0094c3d0: (x, y) is in the box area (within 180 of the goal
  // line, 220 of the goal centre) defended (own) or attacked by `team`.
  function nearGoal(m, b, team, x, y, own) {
    const attacking = m.i32(m.u32(b + 0x54) + 0x5ebc) === team;
    // the pitch length (+0x20) is read only for the far end
    const nearEnd = own === attacking ? y <= 0xb3 : y > m.i32(b + 0x20) - 0xb4;
    if (!nearEnd) return 0;
    const cx = m.i32(b + 0x28);
    return (cx - 0xdc < x && x < cx + 0xdc) ? 1 : 0;
  }

  // 0094c420: y is on the side of the halfway line that `team` defends.
  function inOwnHalf(m, b, team, y) {
    const cy = m.i32(b + 0x2c);
    if (m.i32(m.u32(b + 0x54) + 0x5ebc) === team) return cy <= y ? 0 : 1;
    return y <= cy ? 0 : 1;
  }

  // 0094c450: y is within 300 of the goal line `team` defends (a byte;
  // callers read only al).
  function nearOwnLine(m, b, team, y) {
    if (m.i32(m.u32(b + 0x54) + 0x5ebc) === team) return y <= ((m.i32(b + 0x20) - 300) | 0) ? 0 : 1;
    return y > 299 ? 0 : 1;
  }

  // 0094c490: x is outside the middle three sevenths of the width (a byte).
  function onWing(m, b, x) {
    const W = m.i32(b + 0x24);
    if (div(mul(W, 2), 7) <= x && x <= div(mul(W, 5), 7)) return 0;
    return 1;
  }

  // 0094c4e0: last tick of the path (the ball player's tick when one has it).
  function lastTick(m, b) {
    const p = ballPlayer(m, b);
    if (p !== 0) return m.u32(p + 0x34);
    const t = m.u32(b + 8);
    return t > 0x7fffffff ? m.u32(m.u32(b + 0x54) + 0xb0) : t;
  }

  // ---- plot_bounce ---------------------------------------------------------

  // 0094cbb0 MATCH_BALL::plot_bounce. Steps the curve `c` tick by tick and
  // appends the points to the path from index *kp, with the height going
  // from z0 towards z1 over n ticks (then bouncing with the vertical speed
  // *vzp). Handles spin drift, the goal frame (posts at goal centre +-40/41,
  // crossbar at 27), goals, the net, the side netting and the ball leaving
  // play. *outX, *outY receive the last point.
  //   tag: stored with each point; inAir: skip the goal checks and only stop
  //   80 beyond the pitch; kickKind: -1 lets spin act; pace: cleared (*pace = 0)
  //   when the ball hits the frame or the net.
  function plotBounce(m, b, c, z0, z1, n, outX, outY, kp, tag, vzp, dist, inAir, kickKind, pace) {
    // read on first use only: the original reads these on some paths only
    let match_, L_, W_, CX_;
    const MATCH = () => (match_ === undefined ? (match_ = m.u32(b + 0x54)) : match_);
    const PL = () => (L_ === undefined ? (L_ = m.i32(b + 0x20)) : L_);
    const PW = () => (W_ === undefined ? (W_ = m.i32(b + 0x24)) : W_);
    const PCX = () => (CX_ === undefined ? (CX_ = m.i32(b + 0x28)) : CX_);
    const at = (k, f) => b + PATH + k * ENTRY + f;       // f: 0 x, 4 y, 8 height, 12 tag
    const prev = (k, f) => m.i32(at((k - 1) | 0, f));
    const kick = () => m.i32(b + 4);
    const kNow = () => m.i32(kp);

    let offX = 0, offY = 0;
    let vzPct = div(mul((z1 - z0) | 0, 100), n);
    const k0 = kNow();
    let more = true, acc = 0, accRem = 0, steps = 0, spinX = 0, spinY = 0, dir = 0;
    let fresh = false, dropFrom = 0;
    if (((k0 + n) | 0) >= PATH_LEN) {
      report(m, 'MATCH_BALL::plot_bounce() - Not enough room to plot bounce');
      return;
    }
    let lane = div(dist, mul(n, 3));
    if (lane < 5) lane = 5;
    m.w8(b + 0x3f07, 0);
    if (m.i32(vzp) <= 0) {
      fresh = true;
      let d = (z1 - z0) | 0;
      m.w32(vzp, div(d, n));
      if (z1 > z0) dir = 1;
      else { d = (z0 - z1) | 0; dir = -1; }
      dropFrom = ((kNow() - rem(d, n)) | 0) + n | 0;
    }
    let z = z0, x = 0, y = 0;
    let xc = 0, zc = 0, frameSet = false;

    const outOfPlay = () => { m.w8(b + 0x3f06, 1); m.w32(b + 0x10, kick() + kNow()); };
    const isPost = v => v === PCX() - 40 || v === PCX() - 41 || v === PCX() + 40 || v === PCX() + 41;
    const between = v => PCX() - 40 < v && v < PCX() + 40;

    // A point that crossed a goal line on a post or the bar: step back one
    // point if the crossing is nearer the previous point than this one.
    function backUp(lineY) {
      const k = kNow();
      if (k === 0) return;
      const dPrev = tableDistance(m, xc, lineY, prev(k, 0), prev(k, 4));
      const dHere = tableDistance(m, xc, lineY, x, y);
      if (dPrev < dHere) m.w32(kp, kNow() - 1);
    }

    function nearFrame() {
      if (zc < 47) {
        const d = (xc - PCX()) | 0;
        m.w32(DEBUG, d);
        const a = d > 0 ? d : -d | 0;
        const byX = (40 - a) | 0, byZ = mul((27 - zc) | 0, 6);
        m.w32(b + 0x3ef4, byX);
        m.w32(b + 0x3ef4, byX < byZ ? byX : byZ);
      }
    }

    // Snap a point just beyond goal line lineY back onto it when the ball
    // is low enough to meet the frame.
    function snap(lineY) {
      const k = kNow();
      const px = prev(k, 0), py = prev(k, 4);
      const x0 = x, y0 = y;
      offY = (lineY - y0) | 0;
      y = lineY;
      if (y0 !== py) {
        x = lineY === 0
          ? (px - div(mul((x0 - px) | 0, py), (y0 - py) | 0)) | 0
          : (px + div(mul((x0 - px) | 0, (lineY - py) | 0), (y0 - py) | 0)) | 0;
        offX = (x - x0) | 0;
      }
      const dPrev = distanceBetween(x, lineY, px, py);
      const dHere = distanceBetween(x, lineY, x0, y0);
      if (dHere > dPrev) {
        const k2 = kNow();
        offX = (offX + ((x - prev(k2, 0)) | 0)) | 0;
        offY = (offY + ((lineY - prev(k2, 4)) | 0)) | 0;
        m.w32(kp, k2 - 1);
      }
      lane = 0;
    }

    // Find where the path crossed goal line lineY (between this point and
    // the last point on the pitch side). Returns false if it did not.
    function crossing(lineY, far) {
      let j = (kNow() - 1) | 0;
      if (j < 0) return false;
      for (;;) {
        if (far ? y <= PL() : y >= 0) return false;
        const yj = m.i32(at(j, 4));
        if (far ? yj <= PL() : yj >= 0) break;
        j = (j - 1) | 0;
        if (j < 0) return false;
      }
      const yj = m.i32(at(j, 4)), xj = m.i32(at(j, 0)), zj = m.i32(at(j, 8));
      const t = far ? (PL() - yj) | 0 : yj, d = far ? (yj - y) | 0 : (y - yj) | 0;
      xc = (div(mul((xj - x) | 0, t), d) + xj) | 0;
      zc = (div(mul((zj - z) | 0, t), d) + zj) | 0;
      nearFrame();
      m.w32(b + 0x48, xc); m.w32(b + 0x4c, lineY); m.w32(b + 0x50, zc);
      return true;
    }

    // Choose a heading after the ball hits a post: random, away from the
    // goal and from the way it came; some of them still go in.
    function farPostHeading() {
      for (;;) {
        const r = i16(randomLogged(m, MATCH(), 360));
        m.w16(b + 0x3f04, r);
        if (r > 340 || r < 20) continue;
        if (headingDifference(m, m.u16(b + 0x3eec), r) < 25) continue;
        const h = m.i16(b + 0x3f04);
        if (h === 90) continue;
        const ver = m.u16(MATCH() + 6), a = m.i16(b + 0x3eec);
        if (ver >= 0xcf && xc < PCX() && a < 90 && h < a + 20) continue;
        if (ver === 0xce && xc < PCX() && a > 0 && h < a + 20) continue;
        if (ver >= 0xce && xc > PCX() && a > 270 && h > a - 20) continue;
        if (h === 270) continue;
        break;
      }
      const h = m.i16(b + 0x3f04);
      if (xc > PCX()) {
        if (h >= 0x10f && h <= 0x154) {
          m.w32(b + 0x3ef0, m.i32(MATCH() + 0x5ebc));
          m.w32(b + 0x10, kick() + kNow());
          m.w16(b + 0x3f04, h < 0x113 ? 0x113 : h);
        }
      } else if (xc < PCX()) {
        if (h >= 0x14 && h <= 0x59) {
          m.w32(b + 0x3ef0, m.i32(MATCH() + 0x5ebc));
          m.w16(b + 0x3f04, h > 0x55 ? 0x55 : h);
          m.w32(b + 0x10, kick() + kNow());
        }
      }
    }

    function nearPostHeading() {
      for (;;) {
        const r = i16(randomLogged(m, MATCH(), 360));
        m.w16(b + 0x3f04, r);
        if (r > 160 && r < 200) continue;
        if (r === 90) continue;
        if (m.u16(MATCH() + 6) >= 0xce) {
          const a = m.i16(b + 0x3eec);
          if (xc < PCX() && a < 180 && r > a - 20) continue;
          if (xc > PCX() && a > 180 && r < a + 20) continue;
        }
        if (headingDifference(m, m.u16(b + 0x3eec), r) < 25) continue;
        if (m.i16(b + 0x3f04) === 270) continue;
        break;
      }
      const h = m.i16(b + 0x3f04);
      if (xc > PCX()) {
        if (h >= 200 && h <= 0x10d) {
          m.w32(b + 0x3ef0, otherTeam(m, MATCH()));
          m.w32(b + 0x10, kick() + kNow());
          m.w16(b + 0x3f04, h > 0x109 ? 0x109 : h);
        }
      } else if (xc < PCX()) {
        if (h >= 0x5b && h <= 0xa0) {
          m.w32(b + 0x3ef0, otherTeam(m, MATCH()));
          m.w32(b + 0x10, kick() + kNow());
          m.w16(b + 0x3f04, h < 0x5f ? 0x5f : h);
        }
      }
    }

    // Off the crossbar: mirror the heading.
    function barHeading(far) {
      const a = m.i16(b + 0x3eec);
      const flip = far ? a >= 270 : a > 180;
      m.w16(b + 0x3f04, flip ? 0x21c - a : 0xb4 - a);
    }

    // Returns where to continue: 'post' (d17c), 'far' or 'near' (apply a
    // hit on the frame at that end, then post).
    function stepPoint() {
      if (inAir !== 0) {
        if (x < -80) {
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); y = (py - div(mul((y - py) | 0, (px + 80) | 0), (x - px) | 0)) | 0; }
          x = -80;
        } else if (x > PW() + 80) {
          const lim = (PW() + 80) | 0;
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); y = (div(mul((y - py) | 0, (lim - px) | 0), (x - px) | 0) + py) | 0; }
          x = lim;
        }
        if (y < -80) {
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); x = (px - div(mul((x - px) | 0, (py + 80) | 0), (y - py) | 0)) | 0; }
          y = -80;
        } else if (y > PL() + 80) {
          const lim = (PL() + 80) | 0;
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); x = (div(mul((x - px) | 0, (lim - py) | 0), (y - py) | 0) + px) | 0; }
          y = lim;
        }
        return 'post';
      }
      if (kNow() === 0) return 'post';
      if (m.u8(b + 0x3f06) !== 0) {
        if (x < -80) {
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); y = (py - div(mul((y - py) | 0, (px + 80) | 0), (x - px) | 0)) | 0; }
          x = -80;
        } else if (x > PW() + 80) {
          const lim = (PW() + 80) | 0;
          m.w8(b + 0x3f07, 1);
          const k = kNow();
          if (k !== 0) { const px = prev(k, 0), py = prev(k, 4); y = (div(mul((y - py) | 0, (lim - px) | 0), (x - px) | 0) + py) | 0; }
          x = lim;
        }
        return 'post';
      }
      if (x < 0 || x > PW()) { outOfPlay(); return 'post'; }
      if (x < PCX() - 100 || x > PCX() + 100 || z > 100) return 'post';
      if (y > PL()) {
        if (y < PL() + lane && z < 27) snap(PL());
        const hitBefore = m.i32(b + 0x3ef8) > -1;
        if (!crossing(PL(), true)) return 'post';
        if (zc < 27) {
          if (between(xc)) {
            m.w32(b + 0x3ef0, m.i32(MATCH() + 0x5ebc));
            m.w32(b + 0x10, kick() + kNow());
            return hitBefore ? 'post' : 'far';
          }
          if (hitBefore) return 'post';
          if (isPost(xc)) {
            backUp(PL());
            m.w32(b + 0x3f00, m.i32(MATCH() + 0x5ebc));
            m.w32(b + 0x3ef8, kick() + kNow());
            lane = 0;
            farPostHeading();
          }
          return 'far';
        }
        if (hitBefore) return 'post';
        if (zc !== 27) return 'far';
        if (between(xc)) {
          backUp(PL());
          m.w32(b + 0x3efc, m.i32(MATCH() + 0x5ebc));
          m.w32(b + 0x3ef8, kick() + kNow());
          lane = 0;
          barHeading(true);
        } else if (isPost(xc)) {
          backUp(PL());
          m.w32(b + 0x3efc, m.i32(MATCH() + 0x5ebc));
          m.w32(b + 0x3f00, m.i32(MATCH() + 0x5ebc));
          m.w32(b + 0x3ef8, kick() + kNow());
          lane = 0;
          barHeading(true);
        }
        return 'far';
      }
      if (y < 0) {
        if (y > -lane && z < 27) snap(0);
        const hitBefore = m.i32(b + 0x3ef8) > -1;
        if (!crossing(0, false)) return 'post';
        if (zc < 27) {
          if (between(xc)) {
            m.w32(b + 0x3ef0, otherTeam(m, MATCH()));
            m.w32(b + 0x10, kick() + kNow());
            return hitBefore ? 'post' : 'near';
          }
          if (hitBefore) return 'post';
          if (isPost(xc)) {
            backUp(0);
            m.w32(b + 0x3f00, otherTeam(m, MATCH()));
            m.w32(b + 0x3ef8, kick() + kNow());
            lane = 0;
            nearPostHeading();
          }
          return 'near';
        }
        if (hitBefore) return 'post';
        if (zc !== 27) return 'near';
        if (between(xc)) {
          backUp(0);
          m.w32(b + 0x3efc, otherTeam(m, MATCH()));
          m.w32(b + 0x3ef8, kick() + kNow());
          lane = 0;
          barHeading(false);
        } else if (isPost(xc)) {
          backUp(0);
          m.w32(b + 0x3efc, otherTeam(m, MATCH()));
          m.w32(b + 0x3f00, otherTeam(m, MATCH()));
          m.w32(b + 0x3ef8, kick() + kNow());
          lane = 0;
          barHeading(false);
        }
        return 'near';
      }
      return 'post';
    }

    // Off the frame at goal line lineY: the ball restarts from the crossing
    // point in the new heading, slower, and bounces livelier.
    function offFrame(lineY) {
      if (m.i32(b + 0x3f00) === 0 && m.i32(b + 0x3efc) === 0) return;
      y = lineY; z = zc; x = xc;
      const v = m.i32(vzp), a = (v + 4) | 0, t = mul(v, 3);
      m.w32(vzp, a < t ? a : t);
      vzPct = div(vzPct, 2);
      redirect(m, c, xc, lineY, m.u16(b + 0x3f04));
      damp(m, c, 2);
      m.w32(pace, 0);
      if (m.u16(MATCH() + 6) >= 0xd2) { spinY = 0; spinX = 0; }
    }

    // Walk a point that went through the back of the net back along the
    // path, a tenth at a time, until it is inside the goal. From version
    // 0xdb on (4.1.5, plot_bounce 00958e10) the steps carry the remainders of
    // the tenths over to the next step, so a short pull-back still moves the
    // point; below that a step can round to nothing, which ends the walk at
    // the clamp below.
    function intoNet(far, lim) {
      const ver = m.u16(MATCH() + 6);
      let rx = 0, ry = 0;
      for (;;) {
        const inside = (far ? y <= lim : y >= lim) && x <= PCX() + 40 && x >= PCX() - 40;
        if (inside) break;
        const k = kNow();
        const px = prev(k, 0), py = prev(k, 4);
        let nx, ny;
        if (ver >= 0xdb) {
          const ax = (rx - px + x) | 0, ay = (ry - py + y) | 0;
          rx = ax % 10; ry = ay % 10;
          nx = (x - div(ax, 10)) | 0;
          ny = (y - div(ay, 10)) | 0;
        } else if (ver >= 0xd4) {
          let dx = (x - px) | 0, dy = (y - py) | 0;
          dx = dx > 0 ? (dx + 5) | 0 : (dx - 5) | 0;
          nx = (x - div(dx, 10)) | 0;
          dy = dy > 0 ? (dy + 5) | 0 : (dy - 5) | 0;
          ny = (y - div(dy, 10)) | 0;
        } else {
          nx = (x - div((x - px) | 0, 10)) | 0;
          ny = (y - div((y - py) | 0, 10)) | 0;
        }
        if (nx === x && ny === y) {
          if (x < PCX() - 40) x = PCX() - 40;
          else if (x > PCX() + 40) x = PCX() + 40;
          if (far ? y >= lim : y <= lim) y = lim;
          break;
        }
        x = nx; y = ny;
      }
      m.w8(b + 0x3f07, (far ? y >= lim : y <= lim) ? 1 : 0);
    }

    // Stop a point at the back of the net (lim) along the line from the
    // previous point. When both have the same y the original multiplies
    // instead of dividing.
    function stopAt(lim) {
      const k = kNow();
      if (k !== 0) {
        const px = prev(k, 0), py = prev(k, 4);
        x = y === py
          ? (mul((lim - py) | 0, (x - px) | 0) + px) | 0
          : (div(mul((x - px) | 0, (lim - py) | 0), (y - py) | 0) + px) | 0;
      }
      y = lim;
      m.w8(b + 0x3f07, 1);
    }

    function sideNetting() {
      const k = kNow();
      if (k === 0 || m.i32(b + 0x3ef8) !== -1 || m.i32(b + 0x3f0c) !== -1) return;
      const px = prev(k, 0);   // the previous point's y and height only once x crossed
      let t, hitX;
      if (px < PCX() - 40 && x > PCX() - 40) { t = (PCX() - px - 40) | 0; hitX = (PCX() - 41) | 0; }
      else if (px > PCX() + 40 && x < PCX() + 40) { t = (PCX() - px + 40) | 0; hitX = (PCX() + 41) | 0; }
      else return;
      const d = (x - px) | 0;
      const py = prev(k, 4);
      const yh = (py - div(mul((py - y) | 0, t), d)) | 0;
      const pz = prev(k, 8);
      const zh = (pz - div(mul((pz - z) | 0, t), d)) | 0;
      if (zh > 27) return;
      const depth = m.i32(m.u32(MATCH() + 0x7c) + 0x20);
      if (!((yh >= -depth && yh <= 0) || (yh >= PL() && yh <= PL() + depth))) return;
      z = zh;
      m.w32(b + 0x3f0c, hitX);
      y = yh; x = hitX;
      redirect(m, c, hitX, yh, yh > m.i32(b + 0x2c) ? 0 : 180);
      damp(m, c, 4);
      m.w32(pace, 0);
      m.w8(b + 0x3f06, 1);
    }

    function afterPoint() {
      if (m.i32(b + 0x3ef0) !== 0) {
        m.w8(b + 0x3f06, 1);
        if (y < -11 || y > PL() + 11) { damp(m, c, 4); m.w32(pace, 0); }
        // the net depth and the version only for a ball beyond a goal line
        const depth = () => m.i32(m.u32(MATCH() + 0x7c) + 0x20);
        const walk = () => m.u16(MATCH() + 6) >= 0xd1 && kNow() !== 0;
        if (y < 0) {
          const lim = -depth() | 0;
          if (walk()) intoNet(false, lim);
          else if (y < lim) stopAt(lim);
        } else if (y > PL()) {
          const lim = (PL() + depth()) | 0;
          if (walk()) intoNet(true, lim);
          else if (y > lim) stopAt(lim);
        }
        if (x >= PCX() + 40) x = PCX() + 39;
        else if (x <= PCX() - 40) x = PCX() - 39;
        return;
      }
      if (inAir !== 0 || kNow() === 0) return;
      if (m.u8(b + 0x3f06) === 0) {
        if (y < 0 || y > PL()) outOfPlay();
      } else if (y < -80) {
        m.w8(b + 0x3f07, 1);
        const k = kNow();
        if (k !== 0) {
          const px = prev(k, 0), py = prev(k, 4);
          x = y === py
            ? (px - mul((x - px) | 0, (py + 80) | 0)) | 0
            : (px - div(mul((x - px) | 0, (py + 80) | 0), (y - py) | 0)) | 0;
        }
        y = -80;
      } else if (y > PL() + 80) {
        stopAt((PL() + 80) | 0);
      }
      sideNetting();
    }

    for (;;) {
      if (m.u8(b + 0x3f07) !== 0 || !more || kNow() >= PATH_LEN) break;
      const k = kNow();
      if (k > k0) {
        const strength = m.i8(MATCH() + 0x58);
        if (strength !== 0 && kickKind === -1 && (m.u16(MATCH() + 6) < 0xd2 || m.i32(b + 0x3ef8) === -1)) {
          let s = div(mul(mul(z < 1 ? 0 : z, (k - k0) | 0), strength), 100);
          if (s !== 0) {
            if (s > 20) s = 20;
            const cap = div(dist, mul(n, 2));
            if (s > cap) s = cap;
            if (s !== 0) {
              const kind = m.i16(MATCH() + 0x5c);
              spinX = (spinX + spinDriftX(m, kind, s)) | 0;
              spinY = (spinY + spinDriftY(m, kind, s)) | 0;
              if (spinX > 10) spinX = (div((spinX - 10) | 0, 2) + 10) | 0;
              else if (spinX < -10) spinX = (div((spinX + 10) | 0, 2) - 10) | 0;
              if (spinY > 10) spinY = (div((spinY - 10) | 0, 2) + 10) | 0;
              else if (spinY < -10) spinY = (div((spinY + 10) | 0, 2) - 10) | 0;
            }
          }
        }
      }
      x = ((m.i32(c) >> 14) + spinX + offX) | 0;
      y = ((m.i32(c + 4) >> 14) + spinY + offY) | 0;
      if (m.i32(b + 0x3ef0) !== 0 && z > 26) z = 26;
      offX = div(offX, 2);
      offY = div(offY, 2);

      const where = stepPoint();
      if (where === 'far') offFrame(PL());
      else if (where === 'near') offFrame(0);
      afterPoint();

      const sideX = m.i32(b + 0x3f0c);
      if (sideX > -1) x = sideX;
      if (z < 1) {
        z = 0;
        if (kNow() !== k0 && (!fresh || steps >= n)) more = false;
      }
      const kk = kNow();
      m.w32(at(kk, 0), x); m.w32(at(kk, 4), y); m.w32(at(kk, 8), z); m.w32(at(kk, 12), tag);
      if (!more) continue;
      if (m.u8(b + 0x3f07) !== 0) break;
      m.w32(kp, kk + 1);
      K.step(m, c);
      steps++;
      if (fresh) {
        if (steps > n) {
          if (m.i32(vzp) === 0) m.w32(vzp, dir);
          vzPct = div(mul(vzPct, 50), 100);
          const s = (vzPct + accRem) | 0;
          accRem = rem(s, 100);
          acc = (acc + div(s, 100)) | 0;
          const v = m.i32(vzp);
          m.w32(DEBUG, v);
          const av = v > 0 ? v : -v | 0;
          z = (z + ((mul((n - steps) | 0, av) + acc) | 0)) | 0;
        } else if (kNow() > dropFrom) {
          z = (z + ((m.i32(vzp) + dir) | 0)) | 0;
        } else {
          z = (z + m.i32(vzp)) | 0;
        }
      } else {
        let t;
        if (steps > n) {
          vzPct = div(mul(vzPct, 50), 100);
          const s = (vzPct + accRem) | 0;
          accRem = rem(s, 100); acc = (acc + div(s, 100)) | 0;
          t = mul((n - steps) | 0, m.i32(vzp));
        } else {
          const s = (accRem + vzPct) | 0;
          accRem = rem(s, 100); acc = (acc + div(s, 100)) | 0;
          t = steps > div(n, 2) ? mul((n - steps) | 0, m.i32(vzp)) : mul(m.i32(vzp), steps);
        }
        z = (((t + acc) | 0) + z0) | 0;
      }
    }
    m.w32(outX, m.i32(at(kNow(), 0)));
    m.w32(outY, m.i32(at(kNow(), 4)));
  }


  // ---- plotting a kick -----------------------------------------------------

  // The original keeps the curve and the counters of a kick in its stack
  // frame. The port keeps them in a small private block at FRAME and sees
  // everything else through to the match memory, so the match memory
  // changes exactly as the original's does.
  const FRAME = 0x0e000000, FRAME_SIZE = 0x60;
  class Frame {
    constructor(m) {
      this.m = m;
      this.hooks = m.hooks;
      this.view = new DataView(new ArrayBuffer(FRAME_SIZE));
    }
    own(a, n) {
      a >>>= 0;
      if (a >= FRAME && a + n <= FRAME + FRAME_SIZE) return a - FRAME;
      return -1;
    }
    u8(a) { const o = this.own(a, 1); return o < 0 ? this.m.u8(a) : this.view.getUint8(o); }
    i8(a) { const o = this.own(a, 1); return o < 0 ? this.m.i8(a) : this.view.getInt8(o); }
    u16(a) { const o = this.own(a, 2); return o < 0 ? this.m.u16(a) : this.view.getUint16(o, true); }
    i16(a) { const o = this.own(a, 2); return o < 0 ? this.m.i16(a) : this.view.getInt16(o, true); }
    u32(a) { const o = this.own(a, 4); return o < 0 ? this.m.u32(a) : this.view.getUint32(o, true); }
    i32(a) { const o = this.own(a, 4); return o < 0 ? this.m.i32(a) : this.view.getInt32(o, true); }
    w8(a, v) { const o = this.own(a, 1); if (o < 0) this.m.w8(a, v); else this.view.setUint8(o, v & 0xff); }
    w16(a, v) { const o = this.own(a, 2); if (o < 0) this.m.w16(a, v); else this.view.setUint16(o, v & 0xffff, true); }
    w32(a, v) { const o = this.own(a, 4); if (o < 0) this.m.w32(a, v); else this.view.setUint32(o, v >>> 0, true); }
  }

  // 0094e980: plot the ball's path for a kick from where it is now towards
  // (tx, ty, tz). The flight is a CURVE (on the stack in the original: here
  // the caller passes 0x4c bytes of scratch memory `c`), followed by
  // bounces and rolling, each shorter by the pitch's friction terms, until
  // the ball stops, leaves play or `once` is set.
  //   speed: kick speed; vz: vertical speed (> 0 keeps it, <= 0 derives it
  //   from the heights); pace: curl; kind: kind of kick (0x97 is special from
  //   engine version 0xd9); keepFrom: tick up to which the current path is
  //   kept (-1 none); inAir: passed on to plot_bounce; height: when > -1,
  //   every point's height is overwritten with it.
  function plotPath(mem, b, tx, ty, tz, speed, vz, pace, kind, once, keepFrom, inAir, height) {
    const m = new Frame(mem), c = FRAME;
    const match = m.u32(b + 0x54);
    const oldStart = m.i32(b + 4);
    const now = m.i32(match + 0xb0);
    let n = 10000;
    const outX = c + 0x4c, outY = c + 0x50, kp = c + 0x54, vzp = c + 0x58, pacep = c + 0x5c;
    m.w32(outX, 0); m.w32(outY, 0);
    m.w32(b + 0x3f08, randomLogged(m, match, 10000));
    const start = m.i32(b + 4);
    const lo = now > start ? now : start;
    let idx = m.i32(b + 8);
    if (lo < idx) idx = now > start ? now : start;
    const e = b + PATH + ((idx - start) | 0) * ENTRY;
    let x0 = m.i32(e), y0 = m.i32(e + 4), z0 = m.i32(e + 8);
    m.w32(b + 0x14, x0); m.w32(b + 0x18, y0);
    m.w32(b + 4, now);
    m.w32(b + 0x1c, z0);
    const heading = P.angleTo(m, x0, y0, tx, ty);
    m.w16(b + 0x3eec, heading);
    m.w32(b + 0x34, ty); m.w32(b + 0x30, tx); m.w32(b + 0x38, tz);
    m.w32(b + 0x48, -10000); m.w32(b + 0x4c, -10000); m.w32(b + 0x50, -10000);
    m.w32(b + 0x3ef0, 0); m.w8(b + 0x3f06, 0); m.w32(b + 0x3f00, 0); m.w32(b + 0x3efc, 0);
    let tag = speed;
    let half = div(speed, 2);
    m.w32(b + 0x3ef4, -1000); m.w32(b + 0x3ef8, -1); m.w32(b + 0x3f0c, -1); m.w32(b + 0x10, -1);
    m.w32(b + 0x3f10, kind);
    if (half <= 10) half = 10;
    if ((inAir & 0xff) === 0) {
      const cx = m.i32(b + 0x28);
      if (cx - 40 < x0 && x0 < cx + 40 && z0 < 27) {
        // The goal depth is read only on the side the ball is on (0095addd / 0095adfb).
        const L = m.i32(b + 0x20), depth = () => m.i32(m.u32(match + 0x7c) + 0x20);
        let team = null;
        if (y0 > L && y0 <= ((depth() + L) | 0)) team = m.i32(match + 0x5ebc);
        else if (y0 < 0 && y0 >= (-depth() | 0)) team = otherTeam(m, match);
        if (team !== null) { m.w32(b + 0x3ef0, team); m.w32(b + 0x3ef4, 10); }
      }
    }
    let k = 0;
    m.w16(b + 0x3ee8, 0);
    if (keepFrom > -1 && keepFrom > m.i32(b + 4)) {
      let dst = b + PATH;
      do {
        const t = m.i32(match + 0xb0);
        if (m.u16(match + 6) < 0xc9 || ((t + k) | 0) > m.i32(b + 8)) {
          m.w32(dst, m.i32(b + 0x14)); m.w32(dst + 4, m.i32(b + 0x18));
          m.w32(dst + 8, m.i32(b + 0x1c)); m.w32(dst + 12, 0);
        } else {
          const src = b + PATH + ((((t - oldStart) | 0) + k) | 0) * ENTRY;
          for (let f = 0; f < 16; f += 4) m.w32(dst + f, m.i32(src + f));
          x0 = m.i32(dst); m.w32(b + 0x14, x0);
          y0 = m.i32(dst + 4); m.w32(b + 0x18, y0);
          z0 = m.i32(dst + 8); m.w32(b + 0x1c, z0);
        }
        k++;
        dst += ENTRY;
        keepFrom = (keepFrom - 1) | 0;
      } while (keepFrom > m.i32(b + 4));
    }
    m.w32(kp, k);
    m.w32(vzp, vz);
    m.w32(pacep, pace);
    let dist = K.length((tx - x0) | 0, (ty - y0) | 0);
    let first = true;
    for (;;) {
      const a = (m.u16(match + 6) >= 0xd9 && kind === 0x97)
        ? mul(dist, 80)
        : mul(mul(m.i32(match + 0xa0d9c), dist), 8);
      const ticks = div((div(a, half) + 5) | 0, 10);
      if (ticks < n) n = ticks;
      if (m.i32(kp) === 0) m.w32(b + 0xc, m.i32(b + 4) + n);
      if (n < 1) n = 1;
      let bend = 0;
      const pc = m.i32(pacep);
      if (pc !== 0) {
        bend = div(mul(dist, pc), m.i32(match + 0xa0da8));
        if (dist < 80) bend = 0;
        else if (dist < 250) bend = div(mul((dist - 80) | 0, bend), 170);
      }
      if (first) { K.init(m, c, x0, y0, tx, ty, bend, n); first = false; }
      else resume(m, c, m.i32(outX), m.i32(outY), dist, bend, n);
      plotBounce(m, b, c, z0, tz, n, outX, outY, kp, tag, vzp, dist, inAir, height, pacep);
      const nb = m.i16(b + 0x3ee8);
      if (nb < 4) {
        m.w32(b + 0x3ed8 + nb * 4, m.i32(b + 4) + m.i32(kp));
        m.w16(b + 0x3ee8, nb + 1);
      }
      const bounce = m.i32(b + 0x3f18);
      if (half > div(bounce, 5)) {
        half = div(mul(bounce, half), 1000);
        tag = div(mul(bounce, tag), 1000);
      } else {
        let d = div(half, (div(bounce, 100) + 2) | 0);
        if (d < 1) d = 1;
        const s1 = (tag - d) | 0;
        half = (half - d) | 0;
        const s2 = (s1 - 2 * d) | 0, h2 = (half + half) | 0;
        const top = s2 > h2 ? s2 : h2;
        tag = s1 < top ? s1 : top;
      }
      dist = div(mul(m.i32(b + 0x3f14), dist), 1000);
      if (dist <= 3) dist = 3;
      let v = m.i32(vzp);
      if (v < 0) v = -v | 0;
      v = div(mul(m.i32(b + 0x3f1c), v), 1000);
      m.w32(vzp, v <= 1 ? 1 : v);
      z0 = 0;
      tz = 0;
      if (half === 0 || (once & 0xff) !== 0 || m.u8(b + 0x3f07) !== 0) break;
    }
    k = m.i32(kp);
    if (k < 999) {
      if (m.u8(b + 0x3f07) !== 0) k++;
      const ox = m.i32(outX), oy = m.i32(outY);
      m.w32(b + 0x3c, ox);
      m.w32(b + PATH + k * ENTRY, ox);
      m.w32(b + 0x40, oy);
      m.w32(b + PATH + k * ENTRY + 4, oy);
      m.w32(b + 0x44, 0);
      m.w32(b + PATH + k * ENTRY + 8, 0);
      m.w32(b + PATH + k * ENTRY + 12, 0);
    }
    m.w32(b + 8, m.i32(b + 4) + k);
    if (height > -1) {
      for (let i = 0; i < ((m.i32(b + 8) - m.i32(b + 4)) | 0); i++) m.w32(b + PATH + 8 + i * ENTRY, height);
    }
  }

  const api = {
    BALL_SIZE, PATH, ENTRY,
    otherTeam, randomLogged, spinDriftX, spinDriftY, distanceBetween, sqrtTable, tableDistance,
    headingDifference, redirect, straight, resume,
    construct, initForMatch, clearPath, stampTick, placeAt, yAt, pointValues, pointAt, pointNow, nextBounceTick,
    keepInPlay, nearGoal, inOwnHalf, nearOwnLine, onWing, lastTick,
    plotBounce, plotPath,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMBall = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
