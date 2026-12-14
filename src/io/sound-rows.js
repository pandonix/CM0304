// P10-SND: what the match screen's sounds read from the match after a tick
// (0059ceb0, the 2D view; docs/match-sound.md), one row per recorded frame,
// taken where the frame is (engine-world.js liveMatch, beside the quiet
// flags):
//   0 when there is nothing, else
//   [kick, power, n, (code, player uid, side, team id) x n]
//   kick   1 when the ball's path starts at the tick just played (ball +4 =
//          MATCH +0xb0 - 1) and its kind (+0x3f10) is not 0x75..0x77;
//   power  the ball's +0x64 (0059ceb0 passes it / 20 + 30 as the volume);
//   n      the match's sound queue for the tick (MATCH +0x41e24, entries of
//          0x18 at +0x41dac): the code (+0), the player's uid (+0xc of the
//          side's squad slot +0xc), the side (+0xd) and the team's id
//          (MATCH_TEAM +0x440); -1 where there is none.
(function (root) {
  'use strict';

  function soundRow(m, mt) {
    const tick = m.i32(mt + 0xb0);
    const b = m.u32(mt + 0x68);
    let kick = 0, power = 0;
    if (b && m.i32(b + 4) === tick - 1) {
      const k = m.i32(b + 0x3f10);
      if (k !== 0x75 && k !== 0x76 && k !== 0x77) { kick = 1; power = m.i32(b + 0x64); }
    }
    const n = Math.max(0, m.i8(mt + 0x41e24));
    if (!kick && !n) return 0;
    const row = [kick, power, n];
    for (let q = 0; q < n; q++) {
      const e = (mt + 0x41dac + 0x18 * q) >>> 0;
      const slot = m.i8(e + 0xc), side = m.i8(e + 0xd);
      const team = side === 0 || side === 1 ? m.u32((mt + 0x88 + 4 * side) >>> 0) : 0;
      const p = team && slot >= 0 && slot < 23 ? m.u32((team + 0x4cc + 4 * slot) >>> 0) : 0;
      row.push(m.i16(e), p ? m.i32(p + 0xc) : -1, side, team ? m.i32(team + 0x440) : -1);
    }
    return row;
  }

  const api = { soundRow };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CMSoundRows = api;
})(this);
