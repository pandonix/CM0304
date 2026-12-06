// M3 stream C: MATCH_BALL (ball flight, bounces, goal frame) -> JS port.
'use strict';
const B = require('../core/ball.js');

const s = v => v | 0;
const b8 = v => (v << 24) >> 24;

const PORTS = {
  // helpers on the MATCH and the tables
  '008c5530': (m, ecx) => B.otherTeam(m, ecx),  // 4.1.0 008bb810
  '008c5550': (m, ecx, [n]) => B.randomLogged(m, ecx, s(n)),  // 4.1.0 008bb830
  '008cdaa0': (m, ecx, [kind, amount]) => B.spinDriftX(m, kind, s(amount)),  // 4.1.0 008c3810
  '008cdae0': (m, ecx, [kind, amount]) => B.spinDriftY(m, kind, s(amount)),  // 4.1.0 008c3850
  '008d0b30': (m, ecx, [x0, y0, x1, y1]) => B.distanceBetween(s(x0), s(y0), s(x1), s(y1)),  // 4.1.0 008c65e0
  '008d21d0': (m, ecx, [v]) => B.sqrtTable(m, s(v)),  // 4.1.0 008c7c80
  '008d3f60': (m, ecx, [x0, y0, x1, y1]) => B.tableDistance(m, s(x0), s(y0), s(x1), s(y1)),  // 4.1.0 008c98a0
  '008d1b60': (m, ecx, [a, b]) => B.headingDifference(m, a, b),  // 4.1.0 008c7610
  // curve extras
  '00957d20': (m, ecx, [x, y, h]) => B.redirect(m, ecx, s(x), s(y), h),  // 4.1.0 0094bac0
  '00957d90': (m, ecx) => B.straight(m, ecx),  // 4.1.0 0094bb30
  '00958880': (m, ecx, a) => B.resume(m, ecx, ...a.map(s)),  // 4.1.0 0094c620
  // MATCH_BALL set-up and queries
  '00958a60': (m, ecx) => B.construct(m, ecx),  // 4.1.0 0094c800
  '00958aa0': (m, ecx, [match]) => B.initForMatch(m, ecx, match),  // 4.1.0 0094c840
  '00957fd0': (m, ecx) => B.clearPath(m, ecx),  // 4.1.0 0094bd70
  '00958010': (m, ecx) => B.stampTick(m, ecx),  // 4.1.0 0094bdb0
  '00958330': (m, ecx, [x, y, h]) => B.placeAt(m, ecx, s(x), s(y), s(h)),  // 4.1.0 0094c0d0
  '009582e0': (m, ecx, [t]) => B.yAt(m, ecx, s(t)),  // 4.1.0 0094c080
  '009581a0': (m, ecx, [x, y, h, tag, t]) => B.pointAt(m, ecx, s(t), { x, y, h, tag }),  // 4.1.0 0094bf40
  '00958020': (m, ecx, [x, y, h, tag]) => B.pointAt(m, ecx, m.i32(m.u32(ecx + 0x54) + 0xb0), { x, y, h, tag }),  // 4.1.0 0094bdc0
  '00958490': (m, ecx) => B.nextBounceTick(m, ecx),  // 4.1.0 0094c230
  '009584f0': (m, ecx, [px, py]) => B.keepInPlay(m, ecx, px, py),  // 4.1.0 0094c290
  '009585e0': (m, ecx, [team, x, y]) => B.nearGoal(m, ecx, s(team), s(x), s(y), true),  // 4.1.0 0094c380
  '00958630': (m, ecx, [team, x, y]) => B.nearGoal(m, ecx, s(team), s(x), s(y), false),  // 4.1.0 0094c3d0
  '00958680': (m, ecx, [team, , y]) => B.inOwnHalf(m, ecx, s(team), s(y)),  // 4.1.0 0094c420
  '009586b0': (m, ecx, [team, , y]) => B.nearOwnLine(m, ecx, s(team), s(y)),  // 4.1.0 0094c450
  '009586f0': (m, ecx, [x]) => B.onWing(m, ecx, s(x)),  // 4.1.0 0094c490
  '00958740': (m, ecx) => B.lastTick(m, ecx),  // 4.1.0 0094c4e0
  // the path
  '00958e10': (m, ecx, [c, z0, z1, n, ox, oy, kp, tag, vzp, , dist, inAir, , kind, pace]) =>  // 4.1.0 0094cbb0
    B.plotBounce(m, ecx, c, s(z0), s(z1), s(n), ox, oy, kp, s(tag), vzp, s(dist), b8(inAir), s(kind), pace),
  '0095ac70': (m, ecx, [tx, ty, tz, speed, vz, pace, kind, once, keep, inAir, height]) =>  // 4.1.0 0094e980
    B.plotPath(m, ecx, s(tx), s(ty), s(tz), s(speed), s(vz), s(pace), s(kind), once, s(keep), inAir, s(height)),
};

module.exports = { PORTS };
