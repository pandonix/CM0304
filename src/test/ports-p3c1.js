// P3-C1: the C-stream functions below the 4c cycle (C-1 / C-2 / C-2L of
// tools/match-oracle/batch-p3.tsv) -> JS port. Keys are 4.1.5 addresses;
// the 4.1.0 partner follows in the comment.
'use strict';
const L = require('../core/fourc-leaves.js');
const BN = require('../core/ball-nearest.js');
const FD = require('../core/feet-distance.js');
const IP = require('../core/intercept-point.js');

const s = v => v | 0;

const PORTS = {
  '008f40b0': (m, ecx) => L.rollC18(m, ecx),  // 4.1.0 008e99f0
  '008f40c0': (m, ecx) => L.rollC20(m, ecx),  // 4.1.0 008e9a00
  '008f4420': (m, ecx, [v]) => L.isPending(m, ecx, v),  // 4.1.0 008e9d60
  '008cda60': (m, ecx) => L.clearPending(m, ecx),  // 4.1.0 008c37d0
  '008ca350': (m, ecx, [x, y, sp, fl]) => L.arrivalTick(m, ecx, x, y, sp, fl),  // 4.1.0 008c0420
  '008cda30': (m, ecx) => L.forgetLastMan(m, ecx),  // 4.1.0 008c37a0
  '008f8f30': (m, ecx, [team]) => L.ballPastLine(m, ecx, team),  // 4.1.0 008ee780
  '008f7250': (m, ecx) => BN.nearestToBall(m, ecx),  // 4.1.0 008ecb90
  '0090f5c0': (m, ecx, [t]) => FD.feetDistance(m, ecx, s(t)),  // 4.1.0 00904500
  '0090f900': (m, ecx, [ox, oy, oh, fl]) => IP.interceptPoint(m, ecx, ox, oy, oh, fl),  // 4.1.0 00904840
};

module.exports = { PORTS };
