// P3-E: the 4d subtrees that wait on no other stream -> JS port. Keys are
// 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const EV = require('../core/events.js');
const QS = require('../core/qsort.js');
const TS = require('../core/tactic-slots.js');
const SH = require('../core/squad-helpers.js');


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

// The qsort comparators qsort.js already holds (checked there through
// msvcr71 qsort, groups_p1m.py), as functions of their own.
const cmp = addr => (m, ecx, [a, b]) => QS.COMPARATORS[addr](m, a, b);

const PORTS = {
  // E-1: comparators of the team selection (0096cb00, 009712b0)
  '0096a1e0': cmp(0x0096a1e0),  // 4.1.0 0095dbb0
  '0096a2f0': cmp(0x0096a2f0),  // 4.1.0 0095dcc0
  '0096a390': cmp(0x0096a390),  // 4.1.0 0095dd60
  '0096a3f0': cmp(0x0096a3f0),  // 4.1.0 0095ddc0
  '0096a4a0': cmp(0x0096a4a0),  // 4.1.0 0095de70
  '0096a530': cmp(0x0096a530),  // 4.1.0 0095df00
  '0096a590': cmp(0x0096a590),  // 4.1.0 0095df60
  '0096a660': cmp(0x0096a660),  // 4.1.0 0095e030
  '0096beb0': cmp(0x0096beb0),  // 4.1.0 0095f750
  '0096c070': cmp(0x0096c070),  // 4.1.0 0095f910
  '008bcf00': (m, ecx, [a, b]) => TS.byRolePosition(m, a, b),  // 4.1.0 008b3360
  // E-1: TACTICS slots
  '008bd070': (m, ecx, [i]) => TS.mainFlags(m, ecx, i),  // 4.1.0 008b34d0
  '008c12f0': (m, ecx, [i, v]) => TS.setMain(m, ecx, i, v & 0xffff),  // 4.1.0 008b34e0
  '008c1320': (m, ecx, [i, v]) => TS.setSecond(m, ecx, i, v & 0xffff),  // new in 4.1.5
  '008c1240': (m, ecx) => TS.settleSeconds(m, ecx),  // 4.1.0 008b75a0
  '008bccb0': (m, ecx, [f, line, side]) => TS.splitFlags(m, f, line, side),  // 4.1.0 008b3110
  '008bce80': (m, ecx, [src]) => TS.copyRole(m, ecx, src),  // 4.1.0 008b32e0
  '008c0340': (m, ecx, [v]) => TS.setRoleFlag(m, ecx, v),  // 4.1.0 008b66a0
  // E-1: MATCH / team / player helpers
  '008f7490': (m, ecx) => SH.setDirection(m, ecx),  // 4.1.0 008ecdd0
  '008d22c0': (m, ecx) => SH.flagStage(m, ecx),  // 4.1.0 008c7d70
  '008f8530': (m, ecx) => SH.listRemove(m, ecx),  // 4.1.0 008edde0
  '008f8570': (m, ecx) => SH.listAdd(m, ecx),  // 4.1.0 008ede20
  '009682b0': (m, ecx, [i]) => SH.attributeBlend(m, ecx, i),  // 4.1.0 0095bde0
  '008f4360': (m, ecx, [x]) => SH.behindOnTie(m, ecx, x),  // 4.1.0 008e9ca0
  '009674d0': (m, ecx) => SH.goalNeed(m, ecx),  // 4.1.0 0095b090
  '00966a40': (m, ecx) => SH.countStrong(m, ecx),  // 4.1.0 0095a660
  '008c8340': (m, ecx, [x, y, sp, fl, b]) => SH.planPathAt(m, ecx, x, y, sp, fl, b),  // 4.1.0 008be410
  '008d2120': withTable((m, ecx, [code, a, b, v, e]) => SH.pairEvent(m, ecx, code, a, b, v, e)),  // 4.1.0 008c7bd0
  '008d20c0': withTable((m, ecx, [code, a, v, e]) => SH.playerSideEvent(m, ecx, code, a, v, e)),  // 4.1.0 008c7b70
};

module.exports = { PORTS };

const SR = require('../core/selection-rating.js');
Object.assign(PORTS, {
  // E-2G
  '008f9510': (m, ecx, a) => SR.rating(m, ecx, ...a),  // 4.1.0 008eed60
});
Object.assign(PORTS, {
  // E-1
  '00909040': (m, ecx) => SH.mayChase(m, ecx),  // 4.1.0 008fe4e0
});

const SP = require('../core/string-pool.js');
Object.assign(PORTS, {
  // the STRING release side
  '0097acb0': (m, ecx) => { SP.destroy(m, ecx); },  // 4.1.0 0096d990
  '0047f480': (m, ecx, [f]) => SP.releaseNode(m, ecx, f),  // 4.1.0 0047f2f0
  '00966470': (m, ecx, [vt, n, buf]) => { SP.dropByValue(m, vt, n, buf); },  // 4.1.0 0095a150
  '009be530': (m, ecx, [n]) => { SP.freeNode(m, ecx, n); },  // 4.1.0 009afc80
});
Object.assign(PORTS, {
  '008fd920': (m, ecx, [o]) => { SH.playOnHurt(m, ecx, o); },  // 4.1.0 008f3170
});
Object.assign(PORTS, {
  '008f74d0': (m, ecx, [near]) => SH.pickMarker(m, ecx, near),  // 4.1.0 008ece10
});
Object.assign(PORTS, {
  '0095d880': (m, ecx) => { SH.resetSquad(m, ecx); },  // 4.1.0 00951550
});
Object.assign(PORTS, {
  '008bed90': (m, ecx, [f]) => TS.findSlot(m, ecx, f) & 0xff,  // 4.1.0 008b51c0
  '008c15d0': (m, ecx, [f, v]) => TS.replaceSlot(m, ecx, f, v & 0xffff),  // 4.1.0 008b78c0
});
Object.assign(PORTS, {
  '008c0880': (m, ecx) => { TS.sortSlots(m, ecx); },  // 4.1.0 008b6be0
  '008bc720': (m, ecx, [src]) => { TS.assignRole(m, ecx, src); return ecx; },  // 4.1.0 008b2bb0
});
Object.assign(PORTS, {
  '00903be0': (m, ecx) => SH.startRun(m, ecx),  // 4.1.0 008f9350
});
