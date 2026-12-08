// P3-E3: the manager's instructions for its players -> JS port. Keys are
// 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const TI = require('../core/team-instructions.js');

const PORTS = {
  '0096cb00': (m, ecx) => { TI.instruct(m, ecx); },  // 4.1.0 009603a0
};

const MN = require('../core/mentality.js');
Object.assign(PORTS, {
  '0096af40': (m, ecx) => { MN.update(m, ecx); },  // 4.1.0 0095e8e0
});

module.exports = { PORTS };
