// P2-L4: the rest of batch 4a -> JS port. Keys are 4.1.5 addresses; the
// 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const SH = require('../core/act-shots.js');

const s = v => v | 0;

// The match-event table a fixture's world holds (tools/match-oracle/
// groups_p2l4.py): the stand-in list at 0x00eecb9c with a pointer array at
// +4 and 0x80-byte records, read where the original's stand-in code reads
// them. Worlds of the archive replays have no array there: their stand-in
// answers replayEventTable().
const EVENTS = 0x00eecb9c;
// Read lazily: a call that never asks the table must not read its page.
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
  '008eb510': withTable((m, ecx, [p, again]) => EV.combine(m, ecx, p, again)),  // 4.1.0 008e0c70
  '008eecc0': withTable((m, ecx, a) => EV.addEvent(m, ecx, ...a)),  // 4.1.0 008e4420
  '008ef170': withTable((m, ecx, [code, p]) => EV.replaceLast(m, ecx, code, p)),  // 4.1.0 008e48d0
  '0095e260': withTable((m, ecx, [code, v, e]) => EV.teamEvent(m, ecx, code, v, e)),  // 4.1.0 00951f30
  '008fe7c0': withTable((m, ecx, [code, v, e]) => EV.playerEvent(m, ecx, code, v, e)),  // 4.1.0 008f4010
  '008fe830': withTable((m, ecx, [code, o, v, e]) => EV.pairEvent(m, ecx, code, o, v, e)),  // 4.1.0 008f4080
  '00961390': withTable((m, ecx, [check]) => EV.pressingComment(m, ecx, check)),  // 4.1.0 00955030
  '009058d0': withTable((m, ecx, [onTarget]) => EV.shotComment(m, ecx, onTarget)),  // 4.1.0 008faef0
  '0090c6f0': (m, ecx) => SH.speculativeShot(m, ecx),  // 4.1.0 00901770
  '008d3f90': (m, ecx, [p, stay, low, retries]) => SH.deflect(m, ecx, p, stay, low, retries),  // 4.1.0 008c98d0
};

module.exports = { PORTS, eventTable };
