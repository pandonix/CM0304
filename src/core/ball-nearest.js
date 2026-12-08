// Phase P3, stream C1: 008f7250 (4.1.0 008ecb90), whether a player is his
// side's man nearest the ball. Ported from cm0304.exe 4.1.5 and compared
// with it (tools/match-oracle/groups_p3c1.py).
//
// Fields used here: MATCH +0x423f0 one cell per side (MATCH_PLAYER +0x74,
// a signed byte): the side's man nearest the ball, worked out once and
// kept; MATCH +0xd0 the tick the ball is looked at.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const B = node ? require('./ball.js') : root.CMBall;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const L = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;

  const F = L.FRAME;

  // 008f7250 (008ecb90): whether p is his side's man nearest the ball at
  // the MATCH's tick +0xd0 (0095de10 against the ball's point there). The
  // answer is kept in MATCH +0x423f0 for p's side and worked out only when
  // that cell is 0. The original sets only al: the rest of eax is the side
  // byte sign-extended, so the port returns all of it.
  function nearestToBall(m0, p) {
    const m = L.frameView(m0, 0x10);    // the ball's point: F + 4 x, F y, F + 0xc h, F + 8 tag
    let mt = m.u32(p + 0x68);
    if (m.u32(mt + 0x423f0 + 4 * m.i8(p + 0x74)) === 0) {
      const t = m.i32(mt + 0xd0);
      B.pointAt(m, m.u32(mt + 0x68), t, { x: F + 4, y: F, h: F + 0xc, tag: F + 8 });
      const tick = m.i32(m.u32(p + 0x68) + 0xd0);
      const q = GT.nearestAtTick(m, m.u32(p + 0x6c), m.i32(F + 4), m.i32(F), tick);
      m.w32(m.u32(p + 0x68) + 0x423f0 + 4 * m.i8(p + 0x74), q);
    }
    const side = m.i8(p + 0x74);
    mt = m.u32(p + 0x68);
    return ((side & ~0xff) | (m.u32(mt + 0x423f0 + 4 * side) === p ? 1 : 0)) >>> 0;
  }

  const api = { nearestToBall };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMBallNearest = api;
})(this);
