// P3-M4: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OT = require('../core/outer-late.js');
const RS = require('../core/restart-setup.js');
const St = require('../core/start.js');
const { eventTable } = require('./ports-p2l4.js');
const { withLog } = require('./ports-p3m3.js');

const s32 = v => v | 0;
const withTable = f => (m, ecx, args) => { m.eventTable = eventTable(m); return f(m, ecx, args); };

const PORTS = {
  '008bc960': (m, ecx, [src]) => { OT.teamTacticsCopy(m, ecx, src); },  // 4.1.0 008b2df0
  '008c1350': (m, ecx, [slot, src]) => { OT.setSlot(m, ecx, slot, src); },  // 4.1.0 008b7650
  '0095e4f0': (m, ecx, [slot]) => OT.bySlot(m, ecx, slot),  // 4.1.0 009521c0
  '008bfe80': (m, ecx, [src]) => OT.rolesCopy(m, ecx, src),  // 4.1.0 008b6230
  // the slot bytes and the count go where the caller's pointers say
  '008df600': withTable((m, ecx, [c, pa, pb, pn]) => withLog(m, ecx, () => OT.processChange(m, ecx, c,
    (a, b) => { m.w8(pa, a); m.w8(pb, b); }, () => m.w16(pn, m.i16(pn) + 1)))),  // 4.1.0 008d4df0
  '0095e630': (m, ecx, [t, v, b]) => { OT.teamNote(m, ecx, t, v, b); },  // 4.1.0 00952300
  '0095d900': (m, ecx, [q]) => withLog(m, () => m.u32(ecx + 0x62c), () => OT.gather(m, ecx, q >>> 0)),  // 4.1.0 009515d0
  '00962920': (m, ecx) => withLog(m, () => m.u32(ecx + 0x62c), () => OT.celebrate(m, ecx)),  // 4.1.0 009565c0
  '008e2840': withTable((m, ecx) => withLog(m, ecx, () => OT.playChanges(m, ecx))),  // 4.1.0 008d7280
  // P3-M10
  '008f7170': (m, ecx, [x, y, snap, turn]) => { St.faceGoal(m, ecx, s32(x), s32(y), snap & 0xff, turn & 0xff); },  // 4.1.0 008ecab0
  '009498b0': withTable((m, ecx, [quick]) => withLog(m, () => m.u32(ecx + 0x68), () => RS.takerReady(m, ecx, quick & 0xff))),  // 4.1.0 00938f60
};

module.exports = { PORTS };
