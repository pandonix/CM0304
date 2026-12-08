// Phase P3, stream C1: 0090f5c0 (4.1.0 00904500), how far a player is from
// the ball at a tick. Ported from cm0304.exe 4.1.5 and compared with it
// (tools/match-oracle/groups_p3c1.py).
//
// Fields used here: MATCH_PLAYER +0x882 bit 1 "may go for the box", +0x8a2
// a flag byte, +0x8f4 the current action; MATCH +0x6d0 / +0x6d4 the
// restart spot.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const L = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;

  const FEET = 0x00dbf120;           // ball_at_feet_offsets, 0x3c bytes a heading
  const F = L.FRAME;

  const LATE = [0x1c4, 0x19e, 0x19f, 0x190, 0x191];

  // 0090f5c0 (00904500): how far p is from the ball at tick t. Measured
  // from the ball at his feet (his place plus the offset for his heading)
  // while the ball is low (height under 15), unless he may go for the box
  // (+0x882 bit 1) and either the box rule allows it (0090cbf0 at the
  // restart spot) or he is not flagged (+0x8a2) nor in one of the LATE
  // actions; from his place otherwise.
  function feetDistance(m0, p, t) {
    // the frame as the original addresses it from esp with three registers
    // pushed: the ball's point at 0x10 x, 0xc y, 0x1c h, 0x24 tag; p's
    // place at 0x18 x, 0x14 y, 0x20 heading (a short), 0x2c / 0x28 the
    // other two figures; 0x34 is the argument slot (the byte figure).
    const m = L.frameView(m0, 0x38);
    B.pointAt(m, m.u32(m.u32(p + 0x68) + 0x68), t, { x: F + 0x10, y: F + 0xc, h: F + 0x1c, tag: F + 0x24 });
    Mv.positionAt(m, p, { x: F + 0x18, y: F + 0x14, b: F + 0x34, h: F + 0x20, a: F + 0x2c, c: F + 0x28 }, t);
    let feet = true;
    if ((m.u8(p + 0x882) & 1) !== 0) {
      if (m.u8(p + 0x8a2) !== 0 || LATE.includes(m.i32(p + 0x8f4))) {
        const mt = m.u32(p + 0x68);
        const y = m.i32(mt + 0x6d4), x = m.i32(mt + 0x6d0);
        if ((P.mayAttackBox(m, p, x, y) & 0xff) !== 0) feet = false;
      } else {
        feet = false;
      }
    }
    if (feet && m.i32(F + 0x1c) < 0xf) {
      const o = (FEET + Math.imul(m.i16(F + 0x20), 0x3c)) >>> 0;
      const by = m.i32(F + 0xc), bx = m.i32(F + 0x10);
      const y = (m.i32(o + 4) + m.i32(F + 0x14)) | 0;
      const x = (m.i32(o) + m.i32(F + 0x18)) | 0;
      return B.distanceBetween(x, y, bx, by);
    }
    return B.distanceBetween(m.i32(F + 0x18), m.i32(F + 0x14), m.i32(F + 0x10), m.i32(F + 0xc));
  }

  const api = { feetDistance };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFeetDistance = api;
})(this);
