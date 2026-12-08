// P3-E2: the remaining 4d functions -> JS port. Keys are 4.1.5 addresses;
// the 4.1.0 partner follows in the comment.
'use strict';
const LB = require('../core/line-balance.js');
const PA = require('../core/place-assign.js');

const PORTS = {
  '00966bc0': (m, ecx, [p, n, pos, changed]) => { LB.balanceLineAt(m, ecx, p, n, pos, changed); },  // 4.1.0 0095a7e0
  '0096bcc0': (m, ecx) => { LB.balanceLines(m, ecx); },  // 4.1.0 0095f560
  '00968300': (m, ecx, [list, n, pos, k1, k2, out, pos2, dA, dB, d2]) =>
    PA.assignAt(m, ecx, list, n, pos, k1, k2, out, pos2, dA, dB, d2),  // 4.1.0 0095be30
};

module.exports = { PORTS };

const RK = require('../core/restart-kickoff.js');
Object.assign(PORTS, {
  '00961ea0': (m, ecx) => RK.restartPositions(m, ecx),  // 4.1.0 00955b40
});
