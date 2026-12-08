// P3-D2: the D-stream chain outside the 4d root -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const FM = require('../core/fourd-more.js');
const RT = require('../core/restart-taker.js');
const K = require('../core/knock.js');
const KT = require('../core/knock-team.js');
const DM = require('../core/dismiss.js');
const BK = require('../core/booking.js');

// The match-event table of the fixture worlds, read as ports-p2l4.js reads
// it (the stand-in list at 0x00eecb9c of tools/match-oracle/groups_p2l4.py;
// archive replay worlds have no array there and answer replayEventTable()).
const EVENTS = 0x00eecb9c;
function eventTable(m) {
  return {
    get(i) {
      const arr = m.u32(EVENTS + 4);
      if (!arr) return EV.replayEventTable().get(i);
      const r = m.u32((arr + 4 * i) >>> 0);
      return {
        get variants() { return m.i16(r + 0x10); },
        get total() { return m.i32(r + 0x14); },
        weight: k => m.i16((r + 0x38 + 2 * k) >>> 0),
        get followA() { return m.i16(m.u32(r + 0x1c) + 4); },
        get followB() { return m.i16(m.u32(r + 0x28) + 4); },
      };
    },
  };
}
const withTable = f => (m, ecx, args) => { m.eventTable = eventTable(m); return f(m, ecx, args); };

const PORTS = {
  '008d19c0': (m, ecx) => FM.stateInSet(m, ecx),  // 4.1.0 008c7470
  '008c6cf0': (m, ecx, [x, y, h, a, c]) => FM.positionNow(m, ecx, x >>> 0, y >>> 0, h >>> 0, a >>> 0, c >>> 0),  // 4.1.0 008bce30
  '0093e860': (m, ecx) => FM.distanceToRunTarget(m, ecx),  // 4.1.0 0092dee0
  '008f58f0': (m, ecx) => FM.dropMark(m, ecx),  // 4.1.0 008eb230
  '008d03a0': (m, ecx) => FM.clearTickWords(m, ecx),  // 4.1.0 008c5e50
  '00972d80': (m, ecx, [q, kind, flag]) => FM.knockList(m, ecx, q >>> 0, kind | 0, flag),  // 4.1.0 00966400
  '00963090': (m, ecx, [penalty]) => RT.pickRestartTaker(m, ecx, penalty),  // 4.1.0 00956d30
  '00911440': withTable((m, ecx, [flag]) => K.knock(m, ecx, flag)),  // 4.1.0 009062f0
  '0095dff0': withTable((m, ecx, [q]) => KT.teamKnocks(m, ecx, q >>> 0)),  // 4.1.0 00951cc0
  '0090c0f0': withTable((m, ecx, [how, code, reason]) => DM.leavePitch(m, ecx, how, code, reason)),  // 4.1.0 00901170
  '0090f7e0': withTable((m, ecx, [reason, out]) => BK.book(m, ecx, reason, out >>> 0)),  // 4.1.0 00904720
};

module.exports = { PORTS };
