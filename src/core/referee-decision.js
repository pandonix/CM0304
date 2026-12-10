// 008d9950 MATCH::apply_referee_decision (4.1.0 008cf240, the same code)
// (P3-D5). Ported from cm0304.exe 4.1.5 and compared with it in Unicorn
// (tools/match-oracle/groups_p3d5.py).
//
// The decision record at MATCH+0x78 names the man (+0x88), the other man
// (+0x8c), the reason byte (+0xac), the kind (+0x98) and, for kind 4, the
// code +0x90 (0x1f4 or not). Kinds 3 and 4
// take him off through leave_pitch and add an 18-byte record to the list
// at MATCH+0x90; kind 2 books him (0090f7e0 sets the same local byte the
// other kinds set from his +0x882 bit 0); kind 1 raises event 0x210a and marks him
// warned. Then the tactical change (009712b0) runs for both managers:
// with the man's +0xc60 record byte +0x1a set, his side with 1 (he went
// with +0x882 bit 0, a keeper) or 2, the other side with 4; otherwise both
// with 0, the side at MATCH+0x5ebc first. Last the team's knocks, the tick
// words, and the next decision tick +0x104.
//
// 008d3da0 takes one argument but the caller pushes four; the three left
// on the stack are the last three arguments of the 008c2520 call after it.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const req = (p, g) => (node ? require(p) : root[g]);
  const A = req('./act-common.js', 'CMActCommon');
  const P = req('./act-player.js', 'CMActPlayer');
  const DM = req('./dismiss.js', 'CMDismiss');
  const BK = req('./booking.js', 'CMBooking');
  const EV = req('./events.js', 'CMEvents');
  const KT = req('./knock-team.js', 'CMKnockTeam');
  const FM = req('./fourd-more.js', 'CMFourDMore');
  const TC = req('./tactical-change.js', 'CMTacticalChange');

  const FLAG = 0xfffff5f0;          // the local byte 00908c80 writes through
  const b8 = v => (v << 24) >> 24;

  function withFlag(m) {
    let flag = 0;
    const fm = Object.create(m);
    const mine = a => (a >>> 0) === FLAG;
    fm.u8 = a => (mine(a) ? flag : m.u8(a));
    fm.i8 = a => (mine(a) ? b8(flag) : m.i8(a));
    fm.w8 = (a, v) => { if (mine(a)) flag = v & 0xff; else m.w8(a, v); };
    fm.malloc = n => m.malloc(n);
    fm.alloc = n => m.malloc(n);
    fm.realloc = (p, n) => m.realloc(p, n);
    fm.free = p => m.free(p);
    return fm;
  }

  function apply(m0, M) {
    const m = withFlag(m0);
    const D = () => m.u32(M + 0x78);
    const kind = m.i32(D() + 0x98);
    const otherSlot = () => { const q = m.u32(D() + 0x8c); return q !== 0 ? m.i8(q + 0x830) : -1; };
    // the minute (008d3da0), then the record with the tick read before it
    const record = (p, code, a5, a6) => {
      const now = m.i32(M + 0xb0);
      const minute = P.periodMinute(m, M, m.i32(M + 0xac));
      A.appendRecord18(m, m.u32(M + 0x90), m.u8(p + 0x74), m.u8(p + 0x830), code, minute, now, a5, a6);
    };
    if (kind === 3) {
      m.w8(FLAG, m.u8(m.u32(D() + 0x88) + 0x882) & 1);
      DM.leavePitch(m, m.u32(D() + 0x88), 2, 0x1ff8, m.u8(D() + 0xac));
      const other = otherSlot();
      const reason = m.i8(D() + 0xac);
      const p = m.u32(D() + 0x88);
      record(p, 0xf, reason, other);
    } else if (kind === 4) {
      m.w8(FLAG, m.u8(m.u32(D() + 0x88) + 0x882) & 1);
      if (m.i32(D() + 0x90) === 0x1f4) {
        DM.leavePitch(m, m.u32(D() + 0x88), 2, 0x1ff5, m.u8(D() + 0xac));
        const p = m.u32(D() + 0x88);
        record(p, 0xc, m.u8(FLAG), -1);
      } else {
        DM.leavePitch(m, m.u32(D() + 0x88), 2, 0x1ff6, m.u8(D() + 0xac));
        const other = otherSlot();
        const p = m.u32(D() + 0x88);
        record(p, 0xd, m.u8(FLAG), other);
      }
    } else if (kind === 2) {
      BK.book(m, m.u32(D() + 0x88), m.u8(D() + 0xac), FLAG);
    } else if (kind === 1) {
      EV.playerEvent(m, m.u32(D() + 0x88), 0x210a, 0, 0);
      m.w8(m.u32(D() + 0x88) + 0xaa1, 1);
    }
    const p = m.u32(D() + 0x88);
    if (m.u8(m.u32(p + 0xc60) + 0x1a) !== 0) {
      TC.change(m, m.u32(m.u32(p + 0x6c) + 0x444), m.u8(FLAG) === 0 ? 2 : 1);
      TC.change(m, m.u32(m.u32(m.u32(D() + 0x88) + 0x70) + 0x444), 4);
    } else {
      TC.change(m, m.u32(m.u32(M + 0x5ebc) + 0x444), 0);
      let t = m.u32(M + 0x88);
      if (m.u32(M + 0x5ebc) === t) t = m.u32(M + 0x8c);
      TC.change(m, m.u32(t + 0x444), 0);
    }
    const q = m.u32(D() + 0x88);
    KT.teamKnocks(m, m.u32(q + 0x6c), q);
    FM.clearTickWords(m, M);
    m.w32(M + 0x104, m.i32(M + 0x4242c) !== 0 ? (m.i32(M + 0xb0) + 0x28) | 0 : -1);
  }

  const api = { apply };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRefereeDecision = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
