// Phase P3, stream D: the leaf helpers only the 4d root (0091cd80) and a few
// shared callers use, ported from cm0304.exe 4.1.5 and compared with it
// function by function (tools/match-oracle/groups_p3d.py). Addresses are
// 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in act-common.js:
//   MATCH_PLAYER +0xbb4 / +0xbcc / +0xbb8 / +0xc38 figures the draws are
//     bounded by; +0xc60 the player's record (+0x19 a byte figure);
//     +0xc68 / +0xc6c / +0xc78 the instruction words; +0x8af a flag byte
//     the 4d root sets ("shot from range").
//   MATCH +0xa0f48 the double the +0xc38 figure is divided by.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;

  const TEMP_A = 0x00dbf118;   // scratch global the engine leaves draws in (4.1.0 00da9e70)
  const b = v => (v ? 1 : 0);
  const i16 = v => (v << 16) >> 16;

  // 008f3fa0 (008e98e0): a draw below +0xbcc against one below 200; the
  // winner picks the bound of the third draw (+0xbb4 + 20 or + 2).
  function rollBb4(m, p) {
    const a = R.randLogged(m, p, m.i32(p + 0xbcc));
    const c = R.randLogged(m, p, 200);
    return R.randLogged(m, p, (m.i32(p + 0xbb4) + (a > c ? 20 : 2)) | 0);
  }

  // 008f4250 (008e9b90) bit 0x1000 / alt 0x400, 008f42a0 (008e9be0) bit
  // 0x4000 / alt 0x800: the 64-bit instruction word +0xc68 has the bit, or
  // has 0x800 and +0xc78 has `alt`. The original loads the high word
  // +0xc6c first and never uses it; edx (the high half of the result) is 0.
  function instruction64(m, p, bit, alt) {
    m.u32(p + 0xc6c);
    const lo = m.u32(p + 0xc68);
    if (lo & bit) return 1;
    if ((lo & 0x800) === 0) return 0;
    return b(m.u32(p + 0xc78) & alt);
  }

  // 009015d0 (008f6e20): a draw below +0xc38 / MATCH+0xa0f48 (truncated) + 1.
  function rollC38(m, p) {
    const v = Mv.ftol(m.i32(p + 0xc38) / A.f64(m, m.u32(p + 0x68) + 0xa0f48));
    return R.randLogged(m, p, (v + 1) | 0);
  }

  // 0090efb0 (00904030) MATCH_PLAYER::choose_foul_type: the kind of foul the
  // player commits on q (0x1f5 .. 0x1fa). A draw scaled by the record byte
  // +0x19 against q's stop figure (00908510) and the facing of the two
  // (headings within 120 / 60) and who is nearer the restart spot pick it;
  // the draws are left in TEMP_A.
  function chooseFoulType(m, p, q) {
    const t = R.randLogged(m, p, Math.imul(m.u8(m.u32(p + 0xc60) + 0x19) + 1, 1000));
    m.w32(TEMP_A, t);
    if (A.stopFigure(m, p, q) > m.i32(TEMP_A)) {
      if (m.u8(p + 0x8af) !== 0) return 0x1fa;
      m.u32(p + 0x68);
      const hq = m.u16(q + 0x50), hp = m.u16(p + 0x50);
      if (i16(B.headingDifference(m, hp, hq)) > 0x78) return 0x1f7;
    }
    if (m.u8(p + 0x8af) !== 0) return 0x1f9;
    const hq = m.u16(q + 0x50), hp = m.u16(p + 0x50);
    m.u32(p + 0x68);
    if (i16(B.headingDifference(m, hp, hq)) < 0x3c) {
      const dq = Mv.distanceTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 0);
      const mt = m.u32(p + 0x68);
      const ds = Mv.distanceTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 0);
      if (ds > dq) return R.randLogged(m, p, 2) !== 0 ? 0x1f5 : 0x1f8;
    }
    const dq = Mv.distanceTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 0);
    const mt = m.u32(p + 0x68);
    const ds = Mv.distanceTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 0);
    if (ds <= dq) {
      m.w32(TEMP_A, R.randLogged(m, p, 30));
      if (R.randLogged(m, p, (m.i32(p + 0xbb8) + 2) | 0) > m.i32(TEMP_A)) return 0x1f6;
    }
    m.w32(TEMP_A, R.randLogged(m, p, 20));
    return 0x1f8 + b(R.randLogged(m, p, (m.i32(p + 0xbb8) + 2) | 0) > m.i32(TEMP_A));
  }

  const api = { rollBb4, instruction64, rollC38, chooseFoulType };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourDLeaves = api;
})(this);
