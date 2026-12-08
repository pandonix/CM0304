// P3-B2: the rest of the batch 4b root -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const PO = require('../core/pass-or-clear.js');

const PORTS = {
  '00920200': (m, ecx, [arg]) => PO.passOrClear(m, ecx, arg),  // 4.1.0 009160f0
};

module.exports = { PORTS };
