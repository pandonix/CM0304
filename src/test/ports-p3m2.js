// P3-M2: more of the M5 batch (the match's outer layer) -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const OM = require('../core/outer-mid.js');

const PORTS = {
  '008d1e30': (m, ecx) => OM.shownCondition(m, ecx),  // 4.1.0 008c78e0
  '00963b40': (m, ecx) => OM.talkUp(m, ecx),  // 4.1.0 009577e0
  '00963d20': (m, ecx) => OM.talkDown(m, ecx),  // 4.1.0 009579c0
  '00972850': (m, ecx) => OM.linesmanRun(m, ecx),  // 4.1.0 00965f10
  '00972ad0': (m, ecx) => OM.refereeRun(m, ecx),  // 4.1.0 00966190
  '008ce980': (m, ecx, [saved]) => OM.shotOutcome(m, ecx, saved),  // 4.1.0 008c4430
  '008cff50': (m, ecx, [flag]) => OM.sendChaser(m, ecx, flag),  // 4.1.0 008c5a00
  '00901600': (m, ecx) => OM.moodShift(m, ecx),  // 4.1.0 008f6e50
};

module.exports = { PORTS };
