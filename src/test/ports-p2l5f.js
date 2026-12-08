// P2-L5f: the last four small functions of batch 4a -> JS ports. Keys are
// 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const RT = require('../core/run-target.js');
const PD = require('../core/player-down.js');

const s = v => v | 0;

const PORTS = {
  '009260a0': (m, ecx, [ox, oy, own]) => RT.targetPoint(m, ecx, ox >>> 0, oy >>> 0, s(own)),  // 4.1.0 00917400
  '00927200': (m, ecx) => RT.claimRun(m, ecx),  // 4.1.0 00918460
  '00928c90': (m, ecx, [ticks, how]) => RT.scheduleDecision(m, ecx, s(ticks), how & 0xff),  // 4.1.0 00919ef0
  '0093e250': (m, ecx, [chance, by, zx, zy]) => PD.goDown(m, ecx, s(chance), s(by), s(zx), s(zy)),  // 4.1.0 0092d8d0
};

module.exports = { PORTS };
