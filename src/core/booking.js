// 0090f7e0 (4.1.0 00904720) MATCH_PLAYER::book, ported from cm0304.exe
// 4.1.5 (phase P3, stream D2) and compared with it on fixtures and real
// samples (tools/match-oracle/groups_p3d2.py). Same code in 4.1.0.
//
// Fields: see dismiss.js; MATCH +0x78 the referee (+0x8c the official
// whose shirt slot +0x830 goes in the log), +0xb4 a crowd figure.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const EV = node ? require('./events.js') : root.CMEvents;
  const DM = node ? require('./dismiss.js') : root.CMDismiss;

  // 0090f7e0 MATCH_PLAYER::book: a caution for `reason` (a byte). The
  // second one sends the player off (0090c0f0 kind 2; *keeperOut is set
  // when he is the keeper); the first raises the crowd figure (MATCH +0xb4)
  // by a draw below 40 and costs morale.
  function book(m, p, reason, keeperOut) {
    let rec = m.u32(p + 0xc60);
    m.w8(rec + 0x19, m.u8(rec + 0x19) + 1);
    const tr = m.u32(p + 0xc64);
    m.w8(tr + 0x18, m.u8(tr + 0x18) + 1);
    rec = m.u32(p + 0xc60);
    if (m.u8(rec + 0x19) === 2) {
      if (keeperOut !== 0 && (m.u8(p + 0x882) & 1) !== 0) m.w8(keeperOut, 1);
      m.w8(m.u32(p + 0xc60) + 0x1c, reason);
      EV.playerEvent(m, p, 0x1ff7, 0, 0);
      const mt = m.u32(p + 0x68);
      const ref = m.u32(m.u32(mt + 0x78) + 0x8c);
      const refSlot = ref !== 0 ? m.i8(ref + 0x830) : -1;
      const mn = P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff;
      const why = m.i8(m.u32(p + 0xc60) + 0x1c);
      const mt2 = m.u32(p + 0x68);
      const tick = m.i32(mt2 + 0xb0);
      A.appendRecord18(m, m.u32(mt2 + 0x90), m.u8(p + 0x74), m.u8(p + 0x830), 0xe, mn, tick, why, refSlot);
      DM.leavePitch(m, p, 2, -1, 0);
      return;
    }
    const v = R.randLogged(m, p, 0x28);
    const mt = m.u32(p + 0x68);
    m.w32(mt + 0xb4, (v + m.i32(mt + 0xb4)) | 0);
    m.w8(m.u32(p + 0xc60) + 0x1b, reason);
    EV.playerEvent(m, p, 0x1ff9, 0, 0);
    A.moraleChange(m, p, m.i32(m.u32(p + 0x68) + 0xa0ed8));
  }

  const api = { book };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMBooking = api;
})(this);
