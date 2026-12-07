// Helpers of the referee's challenge judgement (P2-L, batch 4a). Ported
// from cm0304.exe 4.1.5 (the target, plan D3) and compared with it function
// by function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const { i16, div } = C;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)

  const goalY = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);

  // 0090f190 (00904210): is the player (this) clear through on goal? First
  // "beyond the last man": the player at +0x52c of the other side (`last`),
  // with a margin from +0x348 and a third of their distance, or (unless
  // `noPress`) a pressure +0x8b0 under 50 after the pressure is refreshed
  // (when +0x9bb is clear); else nearer the goal than him by `margin`
  // (from 4.1.5 data version 0xdd also when 2+ yards apart sideways). Then,
  // when that holds or `alone` (a player, passed on as the one to skip) is
  // set and he is his side's +0x530 player,
  // and he may move (+0x9c4 bit 0 or +0x8a1 clear): 12+ yards out, the goal
  // not straight behind him, facing it within 135 degrees (unless
  // `anyFacing`), and nobody ahead by `margin` less the turn past 60.
  function clearThrough(m, p, margin, alone, noPress, anyFacing) {
    margin |= 0;
    noPress &= 0xff;
    anyFacing &= 0xff;
    const last = () => m.u32(m.u32(p + 0x70) + 0x52c);
    let through;
    const nearer = () => {
      const a = A.toGoal(m, last(), true);
      if (((A.toGoal(m, p, false) - margin) | 0) < a) return true;
      if (m.u16(m.u32(p + 0x68) + 6) < 0xdd) return false;
      let dx = (m.i32(last() + 0x48) - m.i32(p + 0x48)) | 0;
      m.w32(DEBUG, dx);
      if ((dx > 0 ? dx : -dx | 0) < 200) return false;
      dx = (m.i32(last() + 0x48) - m.i32(p + 0x48)) | 0;
      m.w32(DEBUG, dx);
      const ax = dx > 0 ? dx : -dx | 0;
      const a2 = A.toGoal(m, last(), true);
      return ((A.toGoal(m, p, false) + ((200 - ax - margin) | 0)) | 0) < a2;
    };
    const pressed = () => {
      if (noPress !== 0) return true;
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      return m.i32(p + 0x8b0) < 0x32;
    };
    const y = m.i32(p + 0x4c);
    if (m.u8(p + 0x5b) !== 0) {
      if (y >= m.i32(last() + 0x4c)) through = true;
      else {
        const d = Mv.distanceTo(m, last(), m.i32(p + 0x48), y, 1);
        const bound = (m.i32(last() + 0x4c) - m.i32(p + 0x348) * 2 - div(d, 3)) | 0;
        if (m.i32(p + 0x4c) > bound && pressed()) through = true;
        else through = nearer();
      }
    } else if (m.i32(last() + 0x4c) >= y) {
      through = true;
    } else {
      const d = Mv.distanceTo(m, last(), m.i32(p + 0x48), y, 1);
      const bound = (div(d, 3) + m.i32(last() + 0x4c) + m.i32(p + 0x348) * 2) | 0;
      if (m.i32(p + 0x4c) < bound && pressed()) through = true;
      else through = nearer();
    }
    const h = Mv.headingTo(m, p, m.i32(p + 0x80), goalY(m, p));
    if (!through && !(alone !== 0 && m.u32(m.u32(p + 0x6c) + 0x530) === (p >>> 0))) return 0;
    if ((m.u8(p + 0x9c4) & 1) === 0 && m.u8(p + 0x8a1) !== 0) return 0;
    if (B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), goalY(m, p)) <= 0x78) return 0;
    const hs = i16(h);
    if (!((hs >= 0x78 && hs <= 0xf0) || hs >= 0x12c || hs <= 0x3c)) return 0;
    let turn = 0;    // a 32-bit local the facing test writes the turn's low half to
    if (anyFacing === 0) {
      const gy = goalY(m, p);
      const ok = A.facing(m, p, m.i32(p + 0x80), gy, 0x10e, 0);
      let d = i16(m.u16(p + 0x50) - Mv.headingTo(m, p, m.i32(p + 0x80), gy));
      if (d < 0) d = i16(-d);
      if (d > 0xb4) d = i16(0x168 - d);
      turn = d & 0xffff;
      if (!ok) return 0;
    }
    const t = i16(turn);
    const less = t > 0x3c && anyFacing === 0 ? (t - 0x3c) | 0 : 0;
    return A.noOpponentAhead(m, p, (margin - less) | 0, alone) ? 1 : 0;
  }

  // 0090f4f0 (00904430): the player `q` (the argument) is flagged +0x9c0,
  // or clear through with no margin, passing this (`by`) on as the player
  // the run is checked against (`alone` above).
  function clearOrFlagged(m, by, q) {
    if (m.u8(q + 0x9c0) !== 0) return 1;
    return clearThrough(m, q, 0, by, 0, 0);
  }

  // 00904de0 (008fa550): is the player inside the penalty area he attacks?
  const inAttackedBoxHere = (m, p) => G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c));

  const api = { clearThrough, clearOrFlagged, inAttackedBoxHere };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMChallenge = api;
})(this);
