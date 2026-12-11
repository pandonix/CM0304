// P7-Q2: the quick-result functions (src/core/quick-result.js) by 4.1.5
// entry point, for the per-function cases of tools/match-oracle/groups_p7q.py
// (src/io/quick-run.js compareCases). 4.1.0 partners in the comments
// (008d22f0 is new in 4.1.5). Arguments arrive as uint32 the way they were
// pushed; int parameters are made signed.
'use strict';
const QR = require('../core/quick-result.js');

const s = v => v | 0;

const PORTS = {
  '008ddcf0': (m, ecx) => QR.quickDriver(m, ecx),                                  // 4.1.0 008d3520
  '0095e6c0': (m, ecx) => QR.teamStrength(m, ecx),                                 // 4.1.0 00952390
  '00960480': (m, ecx, [k, md, ex]) => QR.pickPlayer(m, ecx, s(k), s(md), ex >>> 0),  // 4.1.0 00954150
  '0095ff40': (m, ecx) => QR.rateTeam(m, ecx),                                     // 4.1.0 00953c10
  '008fe8e0': (m, ecx) => QR.ratePasses(m, ecx),                                   // 4.1.0 008f4130
  '008fef20': (m, ecx) => QR.rateTackles(m, ecx),                                  // 4.1.0 008f4770
  '008ff3f0': (m, ecx) => QR.rateShots(m, ecx),                                    // 4.1.0 008f4c40
  '008ff6e0': (m, ecx) => QR.rateCrosses(m, ecx),                                  // 4.1.0 008f4f30
  '008ffc50': (m, ecx) => QR.rateFouls(m, ecx),                                    // 4.1.0 008f54a0
  '008ffdf0': (m, ecx) => QR.rateOffsides(m, ecx),                                 // 4.1.0 008f5640
  '00900010': (m, ecx) => QR.rateChances(m, ecx),                                  // 4.1.0 008f5860
  '00960340': (m, ecx) => QR.recordByte13(m, ecx),                                 // 4.1.0 00954010
  '00960440': (m, ecx) => QR.recordByte15(m, ecx),                                 // 4.1.0 00954110
  '0095d000': (m, ecx) => QR.minuteEffort(m, ecx),                                 // 4.1.0 00950cd0
  '0095cfb0': (m, ecx) => QR.oneKeeperLine(m, ecx),                                // 4.1.0 00950c80
  '008d22f0': (m, ecx, [mn]) => QR.minuteTicks(m, ecx, s(mn)),                     // new in 4.1.5
  '0095e5f0': (m, ecx, [n]) => QR.drawT(m, ecx, s(n)),                             // 4.1.0 009522c0
};

module.exports = { PORTS };
