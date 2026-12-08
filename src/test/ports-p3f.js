// P3-F: the leaf helpers shared by 4b, 4d and 4f -> JS ports. Keys are
// 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const A = require('../core/act-common.js');
const S = require('../core/shared-leaves.js');
const PR = require('../core/path-risk.js');

const s = v => v | 0;

const PORTS = {
  '008f3d90': (m, ecx) => A.roll(m, ecx, 0x348, 0),  // 4.1.0 008e96d0
  '008f40d0': (m, ecx) => A.roll(m, ecx, 0xc28, 0),  // 4.1.0 008e9a10
  '008f3f90': (m, ecx) => A.roll(m, ecx, 0xbb0, 2),  // 4.1.0 008e98d0
  '008f4000': (m, ecx) => A.roll(m, ecx, 0xbbc, 2),  // 4.1.0 008e9940
  '008f4010': (m, ecx) => A.roll(m, ecx, 0xbc0, 2),  // 4.1.0 008e9950
  '008f4060': (m, ecx) => A.roll(m, ecx, 0xbf4, 2),  // 4.1.0 008e99a0
  '008f4080': (m, ecx) => A.roll(m, ecx, 0xc04, 2),  // 4.1.0 008e99c0
  '008cd510': (m, ecx, [q]) => S.headingToPerson(m, ecx, q >>> 0),  // 4.1.0 008c3280
  '008f4330': (m, ecx) => S.instruction20(m, ecx),  // 4.1.0 008e9c70
  '008f6b40': (m, ecx) => S.isMatch42410(m, ecx),  // 4.1.0 008ec470
  '008cd4f0': (m, ecx, [q, f]) => S.distanceToPerson(m, ecx, q >>> 0, f),  // 4.1.0 008c3260
  '008f90b0': (m, ecx) => S.bb0Third(m, ecx),  // 4.1.0 008ee900
  '00907140': (m, ecx) => A.pressureField(m, ecx, 0x8b9, true),  // 4.1.0 008fc760
  '008c6af0': (m, ecx, [px, py, ph, pa, pc, t]) =>
    S.positionNoByte(m, ecx, px >>> 0, py >>> 0, ph >>> 0, pa >>> 0, pc >>> 0, s(t)),  // 4.1.0 008bcc30
  '00904e40': (m, ecx) => S.ownBox(m, ecx, m.i32(ecx + 0x48), m.i32(ecx + 0x4c)),  // 4.1.0 008fa5b0
  '008f41b0': (m, ecx) => A.instruction(m, ecx, 8, 4),  // 4.1.0 008e9af0
  '008f4200': (m, ecx) => A.instruction(m, ecx, 0x10, 8),  // 4.1.0 008e9b40
  '008f6c40': (m, ecx, [x, y]) => S.ownBox(m, ecx, s(x), s(y)),  // 4.1.0 008ec570
  '008f6ea0': (m, ecx, [x, y]) => S.ownCorner(m, ecx, s(x), s(y)),  // 4.1.0 008ec7e0
  '009051c0': (m, ecx) => S.ba8Product(m, ecx),  // 4.1.0 008fa920
  '008f63b0': (m, ecx, [w]) => S.cornerCount(m, ecx, w, true),  // 4.1.0 008ebcc0
  '008f5e70': (m, ecx, [out]) => S.wingCount(m, ecx, out >>> 0),  // 4.1.0 008eb780
  '008f6200': (m, ecx, [w]) => S.cornerCount(m, ecx, w, false),  // 4.1.0 008ebb10
  '008ca380': (m, ecx, [team]) => S.offsideLine(m, ecx, team >>> 0),  // 4.1.0 008c0450
  '008ca8c0': (m, ecx, [q, out, seen]) => S.judgeOffside(m, ecx, q >>> 0, out >>> 0, seen),  // 4.1.0 008c0990
  '008dca40': (m, ecx, [k, p, flags]) => PR.pathRisk(m, ecx, k >>> 0, p >>> 0, flags),  // 4.1.0 008d2330
};

module.exports = { PORTS };
