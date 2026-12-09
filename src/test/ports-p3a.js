// P3-A: 0093e8a0, the batch 4a root (the player's action for the tick) ->
// JS port. Keys are 4.1.5 addresses; the 4.1.0 partner follows in the
// comment.
'use strict';
const EV = require('../core/events.js');
const AC = require('../core/action.js');

// A probe case passes two extra arguments (the original ignores them):
// PROBE and the address of a dump area (see tools/match-oracle/groups_p3a.py).
const PROBE = 0x50334141;

// The match-event table of the fixture worlds, as ports-p3e.js reads it.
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
  '0093e8a0': (m, ecx, a) => {
    m.eventTable = eventTable(m);
    return AC.action(m, ecx, a && a.length >= 2 && a[0] === PROBE ? { dump: a[1] >>> 0 } : undefined);
  },  // 4.1.0 0092df20
};

module.exports = { PORTS };
