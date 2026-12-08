// P2-L5b: the commentary event code of a kick -> JS port. Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
'use strict';
const KE = require('../core/kick-event.js');

const PORTS = {
  '0090ccc0': (m, ecx) => KE.kickEventCode(m, ecx),  // 4.1.0 00901d40
};

module.exports = { PORTS };
