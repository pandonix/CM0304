// P3-M2: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OM = require('../core/outer-mid.js');
// P3-M3: the draws of the talks and of the chaser go to a random logger
// when the MATCH has one (ports-p3m3.js withLog).
const { withLog } = require('./ports-p3m3.js');

const PORTS = {
  '008d1e30': (m, ecx) => OM.shownCondition(m, ecx),  // 4.1.0 008c78e0
  '00963b40': (m, ecx) => withLog(m, () => m.u32(ecx + 0x62c), () => OM.talkUp(m, ecx)),  // 4.1.0 009577e0
  '00963d20': (m, ecx) => withLog(m, () => m.u32(ecx + 0x62c), () => OM.talkDown(m, ecx)),  // 4.1.0 009579c0
  '00972850': (m, ecx) => OM.linesmanRun(m, ecx),  // 4.1.0 00965f10
  '00972ad0': (m, ecx) => OM.refereeRun(m, ecx),  // 4.1.0 00966190
  '008ce980': (m, ecx, [saved]) => OM.shotOutcome(m, ecx, saved),  // 4.1.0 008c4430
  '008cff50': (m, ecx, [flag]) => withLog(m, ecx, () => OM.sendChaser(m, ecx, flag)),  // 4.1.0 008c5a00
  '00901600': (m, ecx) => OM.moodShift(m, ecx),  // 4.1.0 008f6e50
};

module.exports = { PORTS };
