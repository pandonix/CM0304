// P3-D5: the rest of batch 4d (the per-player hub and the 4d tops) -> JS
// port. Keys are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const PH = require('../core/player-hub.js');
const TR = require('../core/team-reselect.js');
const TC = require('../core/tactical-change.js');
const RD = require('../core/referee-decision.js');

const PROBE = 0x50334435;  // first argument of a stub case (groups_p3d5.py)
const RATE_TAG = 0x52415445;  // second argument of a 0096c760 rating-stub case

// The match-event table as ports-p3c3.js reads it (the stand-in list at
// 0x00eecb9c; archive replay worlds answer replayEventTable()): the hub
// reaches 0094a690 and 00921510, which raise player events.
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
  '00957580': withTable((m, ecx, a) => PH.hub(m, ecx, a && a.length >= 2 && (a[0] >>> 0) === PROBE ? a[1] >>> 0 : 0)),  // 4.1.0 0094b340
  // a rating-stub case (PROBE, RATE_TAG): the lowest-rated search reads +0xbfc
  '0096c760': withTable((m, ecx, [probe, tag]) => TR.reselect(m, ecx,
    (probe >>> 0) === PROBE && (tag >>> 0) === RATE_TAG ? (mm, p) => mm.i32(p + 0xbfc) : null)),  // 4.1.0 00960000
  // a stub case (PROBE, dump after the argument): load_tactics writes
  // (00968f30, manager) to the dump instead of running
  // and with a fourth argument 1 the reserve rating reads +0xbfc
  '009712b0': withTable((m, ecx, [a, probe, dump, rate]) => {  // 4.1.0 00964930
    const stub = (probe >>> 0) === PROBE ? (mm, g) => { mm.w32(dump, 0x00968f30); mm.w32(dump + 4, g); } : null;
    const rs = stub && rate === 1 ? (mm, p) => mm.i32(p + 0xbfc) : null;
    TC.change(m, ecx, a, stub, rs);
  }),
  '008d9950': withTable((m, ecx) => { RD.apply(m, ecx); }),  // 4.1.0 008cf240
};

module.exports = { PORTS };
