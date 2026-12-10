// P3-M7: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OX = require('../core/outer-match.js');
const { eventTable } = require('./ports-p2l4.js');
const { withLog } = require('./ports-p3m3.js');

const PORTS = {
  '008d6f00': (m, ecx, [team, replay]) => {  // 4.1.0 008cc7f0
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.goal(m, ecx, team >>> 0, replay); });
  },
  // a RANDOM_SEED passed by value: vtable, then the two seeds
  '008cdd60': (m, ecx, [p, a, b]) => {  // 4.1.0 008c3ad0 (reworked)
    return withLog(m, ecx, () => { const [x, y] = OX.incidentShot(m, ecx, p >>> 0); m.w32(a, x); m.w32(b, y); });
  },
  '008db2a0': (m, ecx) => {  // 4.1.0 008d0b90
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.fullTime(m, ecx); });
  },
  '00982980': (m, ecx, [vt, a, b]) => { OX.seedFrom(m, ecx, a, b); },  // 4.1.0 00974ad0
  '008ead70': (m, ecx, [mt]) => { OX.attach(m, ecx, mt >>> 0); },  // 4.1.0 008e0460
  '008d9bf0': (m, ecx) => {  // 4.1.0 008cf4e0
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.decisions(m, ecx, true); });
  },
  '008daf30': (m, ecx) => {  // 4.1.0 008d0820
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.halfTime(m, ecx); });
  },
  '008e23c0': (m, ecx) => {  // 4.1.0 008d6e00
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.physioArrived(m, ecx); });
  },
  '008d9ff0': (m, ecx) => {  // 4.1.0 008cf8e0
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OX.decisions(m, ecx, false); });
  },
};

module.exports = { PORTS };
