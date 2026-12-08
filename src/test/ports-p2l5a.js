// P2-L5a: 00909a90 (batch 4a) -> JS port. Keys are 4.1.5 addresses; the
// 4.1.0 partner follows in the comment.
'use strict';
const OC = require('../core/open-cell.js');

const PORTS = {
  '00909a90': (m, ecx, [ox, oy, os, flags, reach, tick]) =>
    OC.bestCell(m, ecx, ox, oy, os, flags, reach, tick),  // 4.1.0 008fef30
};

module.exports = { PORTS };
