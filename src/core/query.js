// Small queries the player logic asks many times a tick: the MATCH's
// restart state, heading arithmetic, and whether the ball is in a penalty
// area or the last 30 yards. Ported from cm0304.exe 4.1.5 (the target,
// plan D3) and compared with it function by function (groups_p1m.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// MATCH fields read: +0x6c8 flag word, +0x5ec4 restart kind, +0x42424 a
// restart in progress, +0x423f8 ball holder (his +0x9c4 action flags).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const { i16 } = C;

  const DEBUG = 0x00ea5a8c;   // (4.1.0 00e907e4)

  // The holder's action flags (+0x9c4), null without a holder. byte: read
  // only the low byte, as the queries testing bits below 0x100 do.
  const holderFlags = (m, match, byte) => {
    const h = m.u32(match + 0x423f8);
    return h === 0 ? null : byte ? m.u8(h + 0x9c4) : m.u32(h + 0x9c4);
  };
  // "The restart is under way": MATCH+0x42424 set, or the holder's action
  // has one of `bits`.
  function restartWith(m, match, bits, byte) {
    if (m.u32(match + 0x42424) !== 0) return true;
    const f = holderFlags(m, match, byte);
    return f !== null && (f & bits) !== 0;
  }
  const kind = (m, match) => m.u32(match + 0x5ec4);

  // 008d1c00 (008c76b0): flag 0x8000, or restart kind 6 or 15 under way (0x480).
  function queryC00(m, match) {
    if ((m.u32(match + 0x6c8) & 0x8000) !== 0) return 1;
    const k = kind(m, match);
    return (k === 6 || k === 15) && restartWith(m, match, 0x480) ? 1 : 0;
  }
  // 008d1c40 (008c76f0): flag 0x8000, or kind 6 under way (0x400).
  function queryC40(m, match) {
    if ((m.u32(match + 0x6c8) & 0x8000) !== 0) return 1;
    return kind(m, match) === 6 && restartWith(m, match, 0x400) ? 1 : 0;
  }
  // 008d1c80 (008c7730): flag 0x800, or the holder's action has bit 0x80
  // but not 4.
  function queryC80(m, match) {
    if ((m.u32(match + 0x6c8) & 0x800) !== 0) return 1;
    const f = holderFlags(m, match);
    return f !== null && (f & 0x80) !== 0 && (f & 4) === 0 ? 1 : 0;
  }
  // 008d1cb0 (008c7760): flag 0x1000, or the holder's action has bit 0x80.
  function queryCB0(m, match) {
    if ((m.u32(match + 0x6c8) & 0x1000) !== 0) return 1;
    const f = holderFlags(m, match, true);
    return f !== null && (f & 0x80) !== 0 ? 1 : 0;
  }
  // 008d1ce0 (008c7790): kind 7, 8 or 9 under way (0x80).
  function queryCE0(m, match) {
    const k = kind(m, match);
    return (k === 7 || k === 8 || k === 9) && restartWith(m, match, 0x80, true) ? 1 : 0;
  }
  // 008d1d20 (008c77d0): flag 0x2000, or the holder's action has bit 0x40.
  function queryD20(m, match) {
    if ((m.u32(match + 0x6c8) & 0x2000) !== 0) return 1;
    const f = holderFlags(m, match, true);
    return f !== null && (f & 0x40) !== 0 ? 1 : 0;
  }
  // 008d1d50 (008c7800): flag 0x2000, or kind 1, 9 or 10 under way (0xc0).
  function queryD50(m, match) {
    if ((m.u32(match + 0x6c8) & 0x2000) !== 0) return 1;
    const k = kind(m, match);
    return (k === 1 || k === 9 || k === 10) && restartWith(m, match, 0xc0, true) ? 1 : 0;
  }
  // 008d1da0 (008c7850): flag 0x4000, or kind 2, 3 or 4 under way (0x100).
  function queryDA0(m, match) {
    if ((m.u32(match + 0x6c8) & 0x4000) !== 0) return 1;
    const k = kind(m, match);
    return (k === 2 || k === 3 || k === 4) && restartWith(m, match, 0x100) ? 1 : 0;
  }
  // 008d1df0 (008c78a0): flag 0x10000, or kind 5 under way (0x200).
  function queryDF0(m, match) {
    if ((m.u32(match + 0x6c8) & 0x10000) !== 0) return 1;
    return kind(m, match) === 5 && restartWith(m, match, 0x200) ? 1 : 0;
  }

  // ---- heading arithmetic (degrees, shorts) ----------------------------------

  // 008d1b90 (008c7640): a - b wrapped into -180..180.
  function headingDelta(a, b) {
    const d = (a - b) | 0;
    if (i16(d) < -180) return i16(d + 360);
    if (i16(d) > 180) return i16(d - 360);
    return i16(d);
  }

  // 008d1bc0 (008c7670): is heading a inside the arc from b to c
  // (clockwise, wrapping through 0)?
  function inArc(a, b, c) {
    a = i16(a); b = i16(b); c = i16(c);
    if (c < b) {
      b = i16(b - 360);
      if (a > c) a = i16(a - 360);
    }
    return a >= b && a <= c ? 1 : 0;
  }

  // 008d1a70 (008c7520): the heading halfway between a and b along the
  // shorter way. With `side` (a signed byte) the result must lie on that
  // side of a (negative: not after a; positive: not before a); when it does
  // not and the two are 150..210 degrees apart, the longer way is tried
  // once; failing that, a is returned.
  function bisect(m, a, b, side) {
    side = (side << 24) >> 24;
    let d = (i16(a) - i16(b)) | 0;
    m.w32(DEBUG, d);
    let s = d > 0 ? d : -d | 0;
    let retried = false;
    for (;;) {
      let base;
      if (i16(s) > 180) {
        s = (360 - s) | 0;
        base = i16(a) > i16(b) ? a : b;
      } else {
        base = i16(a) < i16(b) ? a : b;
      }
      let r = ((((i16(s) - (i16(s) < 0 ? -1 : 0)) >> 1)) + base) | 0;
      if (i16(r) < 0) r = (r + 360) | 0;
      if (i16(r) > 359) r = (r - 360) | 0;
      if (side === 0) return i16(r);
      let c = (a - r) | 0;
      if (i16(c) > 180) c = (c - 360) | 0;
      else if (i16(c) < -180) c = (c + 360) | 0;
      const ok = side < 0 ? i16(c) <= 0 : i16(c) >= 0;
      if (ok) return i16(r);
      if (retried || i16(s) < 150 || i16(s) > 210) return i16(a);
      s = (360 - s) | 0;
      retried = true;
    }
  }

  // ---- where the ball is (MATCH_BALL methods) ------------------------------

  // The ball's x and y at the current tick (0094bdc0 through point_at).
  function ballNow(m, b) {
    const v = B.pointValues(m, b, m.i32(m.u32(b + 0x54) + 0xb0));
    return [v.x, v.y];
  }
  const attacking = (m, b, team) => m.i32(m.u32(b + 0x54) + 0x5ebc) === (team | 0);
  const inBoxWidth = (m, b, x) => {
    const cx = m.i32(b + 0x28);
    return (cx - 0xdc) < x && x < (cx + 0xdc);
  };
  // 0095a9f0 (0094e700) / 0095aab0 (0094e7c0): the ball is in the penalty
  // area at y < 180 when `team` kicks off towards that end (or at the far
  // end otherwise); the second is the mirror image.
  function ballInBox(m, b, team, near) {
    const [x, y] = ballNow(m, b);
    const lowEnd = attacking(m, b, team) === near;
    const inDepth = lowEnd ? y < 0xb4 : (m.i32(b + 0x20) - 0xb4) < y;
    return inDepth && inBoxWidth(m, b, x) ? 1 : 0;
  }
  // 0095ab70 (0094e880) / 0095abf0 (0094e900): the ball is in the last 30
  // yards at one end / the other.
  function ballInLast30(m, b, team, near) {
    const [, y] = ballNow(m, b);
    const lowEnd = attacking(m, b, team) === near;
    if (lowEnd) return y > 299 ? 0 : 1;
    return y <= (m.i32(b + 0x20) - 300) | 0 ? 0 : 1;
  }

  // 008c5510 (008bb7f0): MATCH_BALL: its +0x3f20 is below its +8.
  const ballFlag3f20 = (m, b) => (m.i32(b + 0x3f20) < m.i32(b + 8) ? 1 : 0);

  const api = {
    ballFlag3f20, queryC00, queryC40, queryC80, queryCB0, queryCE0, queryD20, queryD50, queryDA0, queryDF0,
    headingDelta, inArc, bisect, ballInBox, ballInLast30,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMQuery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
