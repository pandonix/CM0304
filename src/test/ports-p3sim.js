// P3-SIM: the callees of the match loop MATCH::simulate (008e3100) no other
// stream took -> JS port (src/core/outer-sim.js). Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OS = require('../core/outer-sim.js');
const { eventTable } = require('./ports-p2l4.js');
const { withLog } = require('./ports-p3m3.js');

const PORTS = {
  '008cdcf0': (m, ecx) => OS.nextTaker(m, ecx),  // 4.1.0 008c3a60
  '008d2690': (m, ecx) => {  // 4.1.0 008c80f0
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OS.shootoutKick(m, ecx); });
  },
  '008dbc20': (m, ecx) => {  // 4.1.0 008d1510 (changed)
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OS.extraTime(m, ecx); });
  },
  '008dc170': (m, ecx) => {  // 4.1.0 008d1a60
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OS.endExtraTime(m, ecx); });
  },
  '008dc7f0': (m, ecx) => {  // 4.1.0 008d20e0
    m.eventTable = eventTable(m);
    return withLog(m, ecx, () => { OS.shootoutOver(m, ecx); });
  },
  '0095e450': (m, ecx) => { OS.unscore(m, ecx); },  // 4.1.0 00952120
  '009643f0': (m, ecx) => withLog(m, () => m.u32(ecx + 0x62c), () => { OS.lineUpTakers(m, ecx); }),  // 4.1.0 00958200
  '00401270': (m, ecx, [text]) => OS.stringKeep(m, ecx, text),  // 4.1.0 00401260
};

module.exports = { PORTS };
