// P1-M: the rest of M3 (person helpers, ball holder, pressure, restart
// queries, headings, penalty-area queries) and msvcr71's qsort -> JS port.
// Keys are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const Mv = require('../core/movement.js');
const Q = require('../core/query.js');
const S = require('../core/qsort.js');

const s = v => v | 0;

const PORTS = {
  // MATCH_PERSON small helpers
  '008c54c0': (m, ecx) => Mv.endYFlipped(m, ecx),  // 4.1.0 008bb7a0
  '008c54d0': (m, ecx) => Mv.endYUnflipped(m, ecx),  // 4.1.0 008bb7b0
  '008c54e0': (m, ecx) => Mv.energyMargin(m, ecx),  // 4.1.0 008bb7c0
  '008c54f0': (m, ecx) => Mv.flag882(m, ecx),  // 4.1.0 008bb7d0
  '008c5510': (m, ecx) => Q.ballFlag3f20(m, ecx),  // 4.1.0 008bb7f0
  '008c6120': (m, ecx) => Mv.isMatch70(m, ecx),  // 4.1.0 008bc260
  '008c61e0': (m, ecx) => Mv.goalSideFar(m, ecx),  // 4.1.0 008bc320
  '008c6200': (m, ecx) => Mv.goalSideNear(m, ecx),  // 4.1.0 008bc340
  '008c6220': (m, ecx) => Mv.touchlineX(m, ecx),  // 4.1.0 008bc360
  '008c6240': (m, ecx) => Mv.behindEndY(m, ecx),  // 4.1.0 008bc380
  '008c6260': (m, ecx) => Mv.insideEndY(m, ecx),  // 4.1.0 008bc3a0
  '008c6280': (m, ecx) => Mv.paceA(m, ecx),  // 4.1.0 008bc3c0
  '008c6300': (m, ecx) => Mv.paceB(m, ecx),  // 4.1.0 008bc440
  '008c6370': (m, ecx) => Mv.paceC(m, ecx),  // 4.1.0 008bc4b0
  '008c6a10': (m, ecx) => Mv.match78(m, ecx),  // 4.1.0 008bcb50
  // random helpers
  '008c5580': (m, ecx, [a, b]) => Mv.matchRandRange(m, ecx, s(a), s(b)),  // 4.1.0 008bb860
  '008c6960': (m, ecx, [n]) => Mv.randHundredths(m, ecx, s(n)),  // 4.1.0 008bcaa0
  '008c69b0': (m, ecx, [a, b]) => Mv.randRangeHundredths(m, ecx, s(a), s(b)),  // 4.1.0 008bcaf0
  '008c6b20': (m, ecx) => Mv.randBa8(m, ecx),  // 4.1.0 008bcc60
  // position history and energy
  '008c5980': (m, ecx, [x, y, b, h, a, c, t]) => Mv.positionAt(m, ecx, { x, y, b, h, a, c }, s(t)),  // 4.1.0 008bbac0
  '008c5a80': (m, ecx, [px, py]) => Mv.target(m, ecx, px, py),  // 4.1.0 008bbbc0
  '008c5ab0': (m, ecx) => Mv.recentLoad(m, ecx),  // 4.1.0 008bbbf0
  '008c5f10': (m, ecx, [n, flag]) => Mv.extendHistory(m, ecx, s(n), flag & 0xff),  // 4.1.0 008bc050
  '008c5f60': (m, ecx, [v]) => Mv.setByte40(m, ecx, v & 0xff),  // 4.1.0 008bc0a0
  '008c5f90': (m, ecx, [e]) => Mv.spendEnergy(m, ecx, s(e)),  // 4.1.0 008bc0d0
  // distance and headings
  '008c63b0': (m, ecx, [x, y, f]) => Mv.distanceTo(m, ecx, s(x), s(y), f),  // 4.1.0 008bc4f0
  '008c6410': (m, ecx, [x, y]) => Mv.headingTo(m, ecx, s(x), s(y)),  // 4.1.0 008bc550
  '008c65f0': (m, ecx, [x, y, out]) => Mv.headingToNudged(m, ecx, s(x), s(y), out),  // 4.1.0 008bc730
  '008d1a70': (m, ecx, [a, b, side]) => Q.bisect(m, s(a), s(b), side),  // 4.1.0 008c7520
  '008d1b90': (m, ecx, [a, b]) => Q.headingDelta(s(a), s(b)),  // 4.1.0 008c7640
  '008d1bc0': (m, ecx, [a, b, c]) => Q.inArc(a, b, c),  // 4.1.0 008c7670
  // MATCH restart queries
  '008d1c00': (m, ecx) => Q.queryC00(m, ecx),  // 4.1.0 008c76b0
  '008d1c40': (m, ecx) => Q.queryC40(m, ecx),  // 4.1.0 008c76f0
  '008d1c80': (m, ecx) => Q.queryC80(m, ecx),  // 4.1.0 008c7730
  '008d1cb0': (m, ecx) => Q.queryCB0(m, ecx),  // 4.1.0 008c7760
  '008d1ce0': (m, ecx) => Q.queryCE0(m, ecx),  // 4.1.0 008c7790
  '008d1d20': (m, ecx) => Q.queryD20(m, ecx),  // 4.1.0 008c77d0
  '008d1d50': (m, ecx) => Q.queryD50(m, ecx),  // 4.1.0 008c7800
  '008d1da0': (m, ecx) => Q.queryDA0(m, ecx),  // 4.1.0 008c7850
  '008d1df0': (m, ecx) => Q.queryDF0(m, ecx),  // 4.1.0 008c78a0
  // the ball holder
  '008d1310': (m, ecx, [px, py, h, whole]) => Mv.ballAtFeet(m, ecx, px, py, h, whole),  // 4.1.0 008c6dc0
  '00905270': (m, ecx) => Mv.pressure(m, ecx),  // 4.1.0 008fa9d0
  '0095a9f0': (m, ecx, [team]) => Q.ballInBox(m, ecx, team, true),  // 4.1.0 0094e700
  '0095aab0': (m, ecx, [team]) => Q.ballInBox(m, ecx, team, false),  // 4.1.0 0094e7c0
  '0095ab70': (m, ecx, [team]) => Q.ballInLast30(m, ecx, team, true),  // 4.1.0 0094e880
  '0095abf0': (m, ecx, [team]) => Q.ballInLast30(m, ecx, team, false),  // 4.1.0 0094e900
  // msvcr71.dll qsort with the engine's comparators
  '7c36695f': (m, ecx, [base, num, width, cmp]) => S.qsort(m, base, num, width, S.comparator(cmp)),
};

module.exports = { PORTS };
