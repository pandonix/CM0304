// P2-L5d: 009274e0 (batch 4a) -> JS port. Keys are 4.1.5 addresses; the
// 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const PS = require('../core/possession.js');

const s = v => v | 0;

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
  '009274e0': withTable((m, ecx, [tag, flags]) => PS.takeBall(m, ecx, s(tag), s(flags))),  // 4.1.0 00918740
};

module.exports = { PORTS };
