// Pitch geometry helpers of batch 4a (P2-L): a heading with a nudged
// second answer and a penalty-area test. Ported from cm0304.exe 4.1.5 (the
// target, plan D3) and compared with it function by function
// (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const { div, mul } = C;

  const DEBUG = 0x00ea5a8c;           // the original's abs() scratch global (4.1.0 00e907e4)
  const ANGLE_CENTRE = 0x00de1bd8;    // angle_lookup_table[150][200] (4.1.0 00dcc930)

  // Round half away from zero to tenths: (v +- 5) / 10.
  const tenths = v => div(v < 0 ? (v - 5) | 0 : (v !== 0 ? (v + 5) | 0 : 0), 10);
  const lookup = (m, a, b) => m.u16((ANGLE_CENTRE + mul((mul(a, 400) + b) | 0, 2)) >>> 0);

  // An offset whose last digit is 4..6 (or -4..-6) is moved by 6 towards
  // the nearest multiple of ten for the second answer.
  function nudge(d) {
    switch (d % 10) {
      case -6: case -5: case 4: return [(d + 6) | 0, true];
      case -4: case 5: case 6: return [(d - 6) | 0, true];
      default: return [d, false];
    }
  }

  // 008d0750 (008c6200): heading from (x0, y0) towards (x1, y1) as angle_to
  // (008d05d0) finds it, returned; `out` (a short) gets the heading of the
  // nudged offset when either offset's last digit is 4..6 and the plain
  // lookup was used, else the same heading.
  function angleToNudged(m, x0, y0, x1, y1, out) {
    const [h, second] = nudgedPair(m, x0, y0, x1, y1);
    if (second !== null) m.w16(out, second);
    return h;
  }
  // The same as [heading, second answer]; the second is null when the
  // points are equal (the original returns 0 and leaves `out` alone).
  function nudgedPair(m, x0, y0, x1, y1) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    if (x0 === x1 && y0 === y1) return [0, null];
    const dx = (x1 - x0) | 0, dy = (y1 - y0) | 0;
    let [ndx, fx] = nudge(dx);
    let [ndy, fy] = nudge(dy);
    let nudged = fx || fy;
    let a = tenths(dx), b = tenths(dy);
    let scale = false;
    if (a !== 0) {
      if (b === 0 && y0 !== y1) {
        m.w32(DEBUG, a);
        if ((a > 0 ? a : -a | 0) < 0x14) scale = true;
      }
    } else {
      let loop = true;
      if (b !== 0 && x0 !== x1) {
        m.w32(DEBUG, b);
        if ((b > 0 ? b : -b | 0) < 0x14) { scale = true; loop = false; }
      }
      if (loop) {
        let sx = 0, sy = 0;
        while (b === 0) {
          sx = (sx + mul(dx, 5)) | 0;
          sy = (sy + mul(dy, 5)) | 0;
          a = tenths(sx);
          b = tenths(sy);
          nudged = false;
          if (a !== 0) break;
        }
      }
    }
    if (scale) {
      a = tenths(mul(dx, 5));
      b = tenths(mul(dy, 5));
      nudged = false;
    }
    const h = lookup(m, a, b);
    return [h, nudged ? lookup(m, tenths(ndx), tenths(ndy)) : h];
  }

  // 008f6b80 (008ec4b0): is (x, y) inside the penalty area at the end the
  // player (this) attacks? (44 yards wide, 18 deep, in tenths of a yard.)
  // Which end that is follows MATCH+0x6c8 bit 17 and +0x4268c, or the team
  // at MATCH+0x5ebc.
  function inAttackedBox(m, p, x, y) {
    x |= 0; y |= 0;
    const match = m.u32(p + 0x68);
    let far;
    if (((m.u32(match + 0x6c8) >>> 17) & 1) === 0) far = m.u8(match + 0x4268c) !== 0;
    else far = m.u32(match + 0x5ebc) !== m.u32(p + 0x6c);
    if (far) {
      if (!(y > ((m.i32(p + 0x78) - 0xb4) | 0))) return 0;
    } else if (y >= 0xb4) return 0;
    const cx = m.i32(p + 0x80);
    return x > ((cx - 0xdc) | 0) && x < ((cx + 0xdc) | 0) ? 1 : 0;
  }

  const api = { angleToNudged, nudgedPair, inAttackedBox };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGeometry = api;
})(this);
