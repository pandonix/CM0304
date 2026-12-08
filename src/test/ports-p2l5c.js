// P2-L5c: 00919f20 of batch 4a -> JS port. Keys are 4.1.5 addresses; the
// 4.1.0 partner follows in the comment.
'use strict';
const PT = require('../core/position-target.js');

const PORTS = {
  '00919f20': (m, ecx, [bx, by, ox, oy, kick, own]) => PT.positionTarget(m, ecx, bx, by, ox, oy, kick, own),  // 4.1.0 0090eb30
};

module.exports = { PORTS };
