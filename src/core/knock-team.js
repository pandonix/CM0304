// 0095dff0 (4.1.0 00951cc0): who of a team takes a knock, ported from
// cm0304.exe 4.1.5 (phase P3, stream D2) and compared with it on fixtures
// and real samples (tools/match-oracle/groups_p3d2.py). Same code in 4.1.0.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const K = node ? require('./knock.js') : root.CMKnock;

  const TEMP_A = 0x00dbf118, TEMP_B = 0x00dbf11c;   // scratch globals (4.1.0 00da9e70 / 00da9e74)

  // Every squad man on the pitch (+0x8a6 == 1) of team `t`: `q` himself,
  // and the MATCH's +0x42420 man while his +0x64 is under 200, take the
  // knock (00911440) at once; anyone else when a draw below his distance
  // from the referee and then one below his +0x64 each come under a draw
  // below 500. The knock's flag is the record byte +0x1a being set. The
  // draws are left in the two scratch globals.
  function teamKnocks(m, t, q) {
    const first = (t + 0x4cc) >>> 0;
    const end = (first + 4 * m.u8(t + 0x528)) >>> 0;
    for (let at = first; at < end; at = (at + 4) >>> 0) {
      const p = m.u32(at);
      if (m.u8(p + 0x8a6) !== 1) continue;
      if (p !== q && !(p === m.u32(m.u32(t + 0x62c) + 0x42420) && m.i32(p + 0x64) < 0xc8)) {
        const ref = Mv.match78(m, p) >>> 0;
        const y = m.i32(ref + 0x4c);
        const d = Mv.distanceTo(m, p, m.i32(ref + 0x48), y, 1);
        m.w32(TEMP_B, d);
        m.w32(TEMP_A, R.randLogged(m, p, d));
        let v = R.randLogged(m, p, 0x1f4);
        m.w32(TEMP_B, v);
        if (m.i32(TEMP_A) >= v) continue;
        m.w32(TEMP_A, R.randLogged(m, p, m.i32(p + 0x64)));
        v = R.randLogged(m, p, 0x1f4);
        m.w32(TEMP_B, v);
        if (m.i32(TEMP_A) >= v) continue;
      }
      K.knock(m, p, m.u8(m.u32(p + 0xc60) + 0x1a) > 0 ? 1 : 0);
    }
  }

  const api = { teamKnocks };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKnockTeam = api;
})(this);
