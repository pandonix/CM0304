// P3-G2: the helpers only the 4c roots call (A-1 / A-1L / A-2 of
// tools/match-oracle/batch-p3.tsv) -> JS port. Keys are 4.1.5 addresses; the
// 4.1.0 partner follows in the comment.
'use strict';
const H = require('../core/fourc-helpers.js');
const GT = require('../core/fourc-gates.js');
const FR = require('../core/fourc-root.js');

// A probe case of 00928d20 passes (PROBE, stop address); see groups_p3g2.py.
const PROBE = 0x50334732;

const s = v => v | 0;

const PORTS = {
  // The original returns these two in edx (eax is always 0); see fourc-helpers.js.
  '008f42f0': () => 0,  // 4.1.0 008e9c30
  '008f4300': () => 0,  // 4.1.0 008e9c40
  '008f4350': (m, ecx) => H.c68Bit20000(m, ecx),  // 4.1.0 008e9c90
  '008f3f30': (m, ecx) => H.flag882Bit80(m, ecx),  // 4.1.0 008e9870
  '008cd620': (m, ecx) => H.flag882Mask(m, ecx, 0x700),  // 4.1.0 008c33a0
  '008f3f40': (m, ecx) => H.flag882Mask(m, ecx, 0x800),  // 4.1.0 008e9880
  '00901b10': (m, ecx) => H.wideNoLine(m, ecx),  // 4.1.0 008f7360
  '008f3e10': (m, ecx, [mask]) => H.wideLineMask(m, ecx, mask),  // 4.1.0 008e9750
  '008f40f0': (m, ecx) => H.rollField(m, ecx, 0xc40, 0),  // 4.1.0 008e9a30
  '008cd680': (m, ecx) => H.rollField(m, ecx, 0xb9c, 2),  // 4.1.0 008c3400
  '008f4050': (m, ecx) => H.rollField(m, ecx, 0xbf0, 2),  // 4.1.0 008e9990
  '008cd9a0': (m, ecx) => H.clearPair(m, ecx),  // 4.1.0 008c3710
  '008cd710': (m, ecx, [v]) => H.byteSum(m, ecx, v),  // 4.1.0 008c3490
  '00907160': (m, ecx) => H.pressureNow(m, ecx),  // new in 4.1.5
  '008f66b0': (m, ecx, [q]) => H.pairWith(m, ecx, q >>> 0),  // 4.1.0 008ebfc0
  '008f7060': (m, ecx, [y]) => H.shortOfLine(m, ecx, s(y)),  // 4.1.0 008ec9a0
  '008f6660': (m, ecx, [q]) => H.isMyMan(m, ecx, q >>> 0),  // 4.1.0 008ebf70
  '00904ff0': (m, ecx) => H.farEndWide(m, ecx),  // 4.1.0 008fa750
  '009673b0': (m, ecx) => H.restartFigure(m, ecx),  // 4.1.0 0095af70
  '00907180': (m, ecx) => H.runAllowed(m, ecx),  // 4.1.0 008fc780
  '0095e0e0': (m, ecx) => H.meanX(m, ecx),  // 4.1.0 00951db0
  '00908c00': (m, ecx, [, x, y]) => H.nearestChaser(m, ecx, s(x), s(y)),  // 4.1.0 008fe0a0
  '0095def0': (m, ecx, [x, y, out, kick, free]) =>
    H.nearestByTarget(m, ecx, s(x), s(y), out >>> 0, kick, free),  // 4.1.0 00951bc0
  '00928bc0': (m, ecx, [x, y]) => H.targetDistance(m, ecx, s(x), s(y)),  // 4.1.0 00919e20
  '00928c00': (m, ecx, [q]) => H.targetDistance(m, ecx, m.i32(q + 0x48), m.i32(q + 0x4c)),  // 4.1.0 00919e60
  '008ccfc0': (m, ecx, [team, line, roll]) => H.lineMargin(m, ecx, team >>> 0, line >>> 0, roll),  // 4.1.0 008c2d30
  '00904510': (m, ecx) => H.wallSpot(m, ecx),  // 4.1.0 008f9c80
  '00926620': (m, ecx, [fresh]) => H.pickMan(m, ecx, fresh),  // 4.1.0 00917980
  '0093dff0': (m, ecx, [fresh]) => H.markTarget(m, ecx, fresh),  // 4.1.0 0092d670
  // the gates of 00928d20 (fourc-gates.js)
  '008f40e0': (m, ecx) => GT.rollC30(m, ecx),  // 4.1.0 008e9a20
  '008c9990': (m, ecx) => GT.halfPaces(m, ecx),  // 4.1.0 008bfa60
  '009201d0': (m, ecx, [bx, by, ox, oy, own]) => GT.targetWithSide(m, ecx, s(bx), s(by), ox >>> 0, oy >>> 0, s(own)),  // 4.1.0 00914b00
  '00928c40': (m, ecx, [x, y, bx, by]) => GT.distanceToTarget(m, ecx, s(x), s(y), s(bx), s(by)),  // 4.1.0 00919ea0
  '0095de10': (m, ecx, [x, y, tick]) => GT.nearestAtTick(m, ecx, s(x), s(y), s(tick)),  // 4.1.0 00951ae0
  '008f72f0': (m, ecx, [x, y]) => GT.nearestIsMe(m, ecx, s(x), s(y)),  // 4.1.0 008ecc30
  // the 4c root, block by block (fourc-root.js)
  '00928d20': (m, ecx, a) => FR.restartMove(m, ecx, a && a[0] === PROBE ? a[1] >>> 0 : 0),  // 4.1.0 00919f80
};

module.exports = { PORTS };
