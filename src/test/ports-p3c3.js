// P3-C3: the 4c root 0094a690 -> JS port, label by label. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const C3 = require('../core/fourc-root4c.js');
const EV = require('../core/events.js');

// A probe case passes (PROBE, dump); see tools/match-oracle/groups_p3c3.py.
const PROBE = 0x50334333;

// The match-event table as ports-p2l5e.js reads it (the stand-in list at
// 0x00eecb9c; worlds without one answer replayEventTable()): the root
// raises player events (0x211d / 0x211e at 00950685).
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

const PORTS = {
  '0094a690': (m, ecx, a) => {  // 4.1.0 00939d40
    m.eventTable = eventTable(m);
    return C3.root4c(m, ecx, a && a.length >= 2 && a[0] === PROBE ? a[1] >>> 0 : 0);
  },
};

module.exports = { PORTS };
