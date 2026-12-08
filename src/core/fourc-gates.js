// Batch 4c gates (P3-G2): five small leaves the 4c root 00928d20 (and
// 008f72f0) wait on. Ported from cm0304.exe 4.1.5 and compared with it
// function by function (tools/match-oracle/groups_p3g2.py). Addresses are
// 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here:
//   MATCH_PLAYER +0xc30 an attribute figure behind a roll, +0xaa7 the
//     "ball side" flag passed on as the target's kick flag, +0x8a6 on the
//     pitch (1), +0x8f4 the current action (0x1df: sent off / gone).
//   MATCH_TEAM +0x4cc the squad on the match (+0x528 how many, a byte),
//     +0x62c the MATCH.
//   MATCH +0x423f8 a player the nearest-man search skips, +0xb0 the tick.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const { div } = C;

  // Stack cells the original hands to a callee by address. They live in a
  // view of memory at a fixed address outside the match memory, so nothing
  // the callee writes there reaches the heap (any width: positionAt writes
  // a byte and a short among its outputs).
  const SINK = 0xfffff400;
  function sinkView(m, n) {
    const bytes = new Uint8Array(n);
    const dv = new DataView(bytes.buffer);
    const at = a => { const o = ((a >>> 0) - SINK) >>> 0; return o < n ? o : -1; };
    const mm = Object.create(m);
    mm.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else dv.setUint8(o, v & 0xff); };
    mm.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else dv.setUint16(o, v & 0xffff, true); };
    mm.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else dv.setInt32(o, v | 0, true); };
    mm.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : dv.getInt32(o, true); };
    mm.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : dv.getUint32(o, true); };
    return mm;
  }

  // 008f40e0 (008e9a20): a draw below p's +0xc30.
  function rollC30(m, p) {
    return R.randLogged(m, p, m.i32(p + 0xc30));
  }

  // 008c9990 (008bfa60): the mean of p's two paces, each halved on its own
  // (rounded towards zero) before they are added; the second pace is read
  // first.
  function halfPaces(m, p) {
    const b = div(Mv.paceB(m, p), 2);
    return (div(Mv.paceA(m, p), 2) + b) | 0;
  }

  // 009201d0 (00914b00): p's target point for the ball at (bx, by) into
  // (*outX, *outY), with his ball-side flag (+0xaa7) as the kick flag.
  function targetWithSide(m, p, bx, by, outX, outY, own) {
    return PT.positionTarget(m, p, bx, by, outX, outY, m.u8(p + 0xaa7), own);
  }

  // 00928c40 (00919ea0): how far (x, y) is from p's target point for the
  // ball at (bx, by) (his ball-side flag as the kick flag, `own` clear).
  function distanceToTarget(m0, p, x, y, bx, by) {
    const m = sinkView(m0, 8);
    PT.positionTarget(m, p, bx, by, SINK + 4, SINK, m.u8(p + 0xaa7), 0);
    return B.distanceBetween(x, y, m.i32(SINK + 4), m.i32(SINK));
  }

  // 0095de10 (00951ae0): the man of `team` on the pitch whose position at
  // `tick` (008c5980) is nearest (x, y); the first of equals stays. Men off
  // the pitch (+0x8a6 != 1), gone (+0x8f4 == 0x1df) or the one the MATCH
  // sets aside (+0x423f8) are skipped. 0 when there is none.
  function nearestAtTick(m0, team, x, y, tick) {
    const m = sinkView(m0, 0x18);
    const first = (team + 0x4cc) >>> 0;
    const end = (first + 4 * m.u8(team + 0x528)) >>> 0;
    const out = { x: SINK, y: SINK + 4, b: SINK + 8, h: SINK + 12, a: SINK + 16, c: SINK + 20 };
    let best = 0, bestD = 0;
    for (let a = first; a < end; a = (a + 4) >>> 0) {
      const q = m.u32(a);
      if (m.u8(q + 0x8a6) !== 1) continue;
      if (m.i32(q + 0x8f4) === 0x1df) continue;
      if (q === m.u32(m.u32(team + 0x62c) + 0x423f8)) continue;
      Mv.positionAt(m, q, out, tick);
      const d = B.distanceBetween(x, y, m.i32(SINK), m.i32(SINK + 4));
      if (best === 0 || d < bestD) { best = q; bestD = d; }
    }
    return best >>> 0;
  }

  // 008f72f0 (008ecc30): whether p is his team's man nearest (x, y) at the
  // match tick (0095de10). The original sets only the low byte of eax: the
  // rest keeps the upper bytes of the man found, so the port returns that
  // whole register.
  function nearestIsMe(m, p, x, y) {
    const q = nearestAtTick(m, m.u32(p + 0x6c), x, y, m.i32(m.u32(p + 0x68) + 0xb0));
    return ((q & 0xffffff00) | (q === p ? 1 : 0)) >>> 0;
  }

  const api = { SINK, sinkView, rollC30, halfPaces, targetWithSide, distanceToTarget, nearestAtTick, nearestIsMe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCGates = api;
})(this);
