// Fixed-point curve stepping used for ball flight, ported from cm0304.exe 4.1.0
// and checked unchanged on 4.1.5 (same code; tools/match-oracle fixtures).
//
// A CURVE is 0x4c bytes (19 int32 slots, index k at +4k):
//   [0],[1]   position x, y in 1/16384 units
//   [2],[3]   start point     [4],[5] first control point
//   [6],[7]   second control  [8],[9] end point
//   [10..15]  forward differences (velocity, acceleration, jerk) for x and y
//   [16]      step size, 16384 / steps     [17] steps
//   [18]      steps left in this segment; -1 for a straight line
// The curve is a cubic Bezier evaluated by forward differencing, so each
// step is three additions and no multiplication, all in int32.
(function (root) {
  'use strict';
  const C = typeof require === 'function' ? require('./cint.js') : root.CInt;
  const { div, mul } = C;

  // 008c6560: integer square root of an unsigned 32-bit value, rounded.
  // A branch-free restoring square root, 16 result bits.
  function isqrt32(v) {
    let rem = v >>> 0;
    let root = rem < 0x40000000 ? 0 : 0x10000;
    rem = rem < 0x40000000 ? rem : (rem - 0x40000000) >>> 0;
    for (let k = 14; k > 0; k--) {
      const bit = (1 << k) >>> 0;
      const trial = ((bit * 2) | root) >>> 0;
      const sq = (((bit | root) >>> 0) << k) >>> 0;
      if (rem < sq) {
        // keep root
      } else {
        root = trial;
        rem = (rem - sq) >>> 0;
      }
    }
    return finish(root, rem);
  }

  // 008c64d0: rounded length of the vector (dx, dy), for dx*dx + dy*dy
  // taken as an unsigned 32-bit value. 11 result bits.
  function length(dx, dy) {
    let rem = (mul(dy, dy) + mul(dx, dx)) >>> 0;
    let root = rem < 0x400000 ? 0 : 0x1000;
    rem = rem < 0x400000 ? rem : (rem - 0x400000) >>> 0;
    for (let k = 10; k > 0; k--) {
      const bit = (1 << k) >>> 0;
      const trial = ((bit * 2) | root) >>> 0;
      const sq = (((bit | root) >>> 0) << k) >>> 0;
      if (rem >= sq) {
        root = trial;
        rem = (rem - sq) >>> 0;
      }
    }
    return finish(root, rem);
  }

  // Shared tail: one more trial bit, then halve.
  function finish(root, rem) {
    const r = rem < ((root + 1) >>> 0) ? root : (root + 2) >>> 0;
    return r >>> 1;
  }

  const slot = (c, k) => c + k * 4;

  // 0094bb80: forward-difference coefficients for the current segment.
  function coefficients(m, c) {
    const g = k => m.i32(slot(c, k)), s = (k, v) => m.w32(slot(c, k), v | 0);
    const c1x = g(4), step = g(16);
    s(0, g(2) << 14);
    const t2 = mul(step, step) >> 14;
    const ax = mul((g(2) + mul(c1x, -2) + g(6)) | 0, t2);
    const t3 = mul(step, t2) >> 14;
    const jx = mul((((mul((c1x - g(6)) | 0, 3) + g(8)) | 0) - g(2)) | 0, t3);
    s(12, mul((ax + jx) | 0, 6));
    s(14, mul(jx, 6));
    const c1y = g(5);
    s(10, (jx + mul((mul((c1x - g(2)) | 0, step) + ax) | 0, 3)) | 0);
    s(1, g(3) << 14);
    const ay = mul((g(3) + mul(c1y, -2) + g(7)) | 0, t2);
    const jy = mul((((mul((c1y - g(7)) | 0, 3) + g(9)) | 0) - g(3)) | 0, t3);
    s(11, (jy + mul((mul((c1y - g(3)) | 0, step) + ay) | 0, 3)) | 0);
    s(13, mul((jy + ay) | 0, 6));
    s(15, mul(jy, 6));
    s(18, g(17));
  }

  // 0094c500: set up a flight from (x0, y0) to (x1, y1) in `steps` steps.
  // bend 0 gives a straight line; otherwise the control points are pushed
  // sideways by 4/3 of bend, perpendicular to the direction of travel.
  function init(m, c, x0, y0, x1, y1, bend, steps) {
    const s = (k, v) => m.w32(slot(c, k), v | 0), g = k => m.i32(slot(c, k));
    s(17, steps);
    const step = div(0x4000, steps);
    s(8, x1); s(9, y1);
    const dy = (y1 - y0) | 0, dx = (x1 - x0) | 0;
    s(2, x0); s(3, y0);
    s(16, step);
    if (bend === 0) {
      s(0, x0 << 14);
      s(10, mul(dx, step));
      s(11, mul(dy, step));
      s(12, 0); s(14, 0);
      s(1, y0 << 14);
      s(13, 0); s(15, 0);
      s(18, -1);
      return;
    }
    const len = length(dx, dy);
    const push = div(bend << 2, 3);
    const px = div(mul(push, dy), len);
    s(4, (div(dx, 3) + px + g(2)) | 0);
    const py = div(mul(push, dx), len);
    s(5, ((div(dy, 3) - py) | 0) + g(3) | 0);
    s(6, ((px - div(dx, 3)) | 0) + g(8) | 0);
    s(7, ((g(9) - div(dy, 3)) | 0) - py | 0);
    coefficients(m, c);
  }

  // 0094bc60: start the next segment by reflecting the control polygon
  // about the end point, so the curve continues smoothly.
  function nextSegment(m, c) {
    const g = k => m.i32(slot(c, k)), s = (k, v) => m.w32(slot(c, k), v | 0);
    if (g(18) < 0) return;
    const dx = (g(8) - g(6)) | 0, dy = (g(9) - g(7)) | 0;
    const d2 = (mul(dy, dy) + mul(dx, dx)) | 0;
    if (d2 !== 0) {
      const ex = g(8), sx = g(2), sy = g(3), cy = g(5), cx = g(4), ey = g(9);
      s(4, (ex + dx) | 0);
      s(5, (ey + dy) | 0);
      const a = (mul((ey - cy) | 0, dy) + mul((ex - cx) | 0, dx)) | 0;
      s(3, ey);
      s(2, ex);
      s(6, (div(mul(mul(a, dx), 2), d2) + cx) | 0);
      s(7, (div(mul(mul(a, dy), 2), d2) + cy) | 0);
      const b = (mul((ey - sy) | 0, dy) + mul((ex - sx) | 0, dx)) | 0;
      s(8, (div(mul(mul(b, dx), 2), d2) + sx) | 0);
      s(9, (div(mul(mul(b, dy), 2), d2) + sy) | 0);
    }
    coefficients(m, c);
  }

  // 0094c7b0: advance one step.
  function step(m, c) {
    const g = k => m.i32(slot(c, k)), s = (k, v) => m.w32(slot(c, k), v | 0);
    if (g(18) === 0) nextSegment(m, c);
    s(18, g(18) - 1);
    s(0, g(0) + g(10));
    s(1, g(1) + g(11));
    s(10, g(10) + g(12));
    s(11, g(11) + g(13));
    s(12, g(14) + g(12));
    s(13, g(15) + g(13));
  }

  const api = { isqrt32, length, coefficients, init, nextSegment, step, CURVE_SIZE: 0x4c };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCurve = api;
})(this);
