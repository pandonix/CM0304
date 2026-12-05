// M3 stream C: MATCH_BALL (ball flight, bounces, goal frame) -> JS port.
'use strict';
const B = require('../core/ball.js');

const s = v => v | 0;
const b8 = v => (v << 24) >> 24;

const PORTS = {
  // helpers on the MATCH and the tables
  '008bb810': (m, ecx) => B.otherTeam(m, ecx),
  '008bb830': (m, ecx, [n]) => B.randomLogged(m, ecx, s(n)),
  '008c3810': (m, ecx, [kind, amount]) => B.spinDriftX(m, kind, s(amount)),
  '008c3850': (m, ecx, [kind, amount]) => B.spinDriftY(m, kind, s(amount)),
  '008c65e0': (m, ecx, [x0, y0, x1, y1]) => B.distanceBetween(s(x0), s(y0), s(x1), s(y1)),
  '008c7c80': (m, ecx, [v]) => B.sqrtTable(m, s(v)),
  '008c98a0': (m, ecx, [x0, y0, x1, y1]) => B.tableDistance(m, s(x0), s(y0), s(x1), s(y1)),
  '008c7610': (m, ecx, [a, b]) => B.headingDifference(m, a, b),
  // curve extras
  '0094bac0': (m, ecx, [x, y, h]) => B.redirect(m, ecx, s(x), s(y), h),
  '0094bb30': (m, ecx) => B.straight(m, ecx),
  '0094c620': (m, ecx, a) => B.resume(m, ecx, ...a.map(s)),
  // MATCH_BALL set-up and queries
  '0094c800': (m, ecx) => B.construct(m, ecx),
  '0094c840': (m, ecx, [match]) => B.initForMatch(m, ecx, match),
  '0094bd70': (m, ecx) => B.clearPath(m, ecx),
  '0094bdb0': (m, ecx) => B.stampTick(m, ecx),
  '0094c0d0': (m, ecx, [x, y, h]) => B.placeAt(m, ecx, s(x), s(y), s(h)),
  '0094c080': (m, ecx, [t]) => B.yAt(m, ecx, s(t)),
  '0094bf40': (m, ecx, [x, y, h, tag, t]) => B.pointAt(m, ecx, s(t), { x, y, h, tag }),
  '0094bdc0': (m, ecx, [x, y, h, tag]) => B.pointAt(m, ecx, m.i32(m.u32(ecx + 0x54) + 0xb0), { x, y, h, tag }),
  '0094c230': (m, ecx) => B.nextBounceTick(m, ecx),
  '0094c290': (m, ecx, [px, py]) => B.keepInPlay(m, ecx, px, py),
  '0094c380': (m, ecx, [team, x, y]) => B.nearGoal(m, ecx, s(team), s(x), s(y), true),
  '0094c3d0': (m, ecx, [team, x, y]) => B.nearGoal(m, ecx, s(team), s(x), s(y), false),
  '0094c420': (m, ecx, [team, , y]) => B.inOwnHalf(m, ecx, s(team), s(y)),
  '0094c450': (m, ecx, [team, , y]) => B.nearOwnLine(m, ecx, s(team), s(y)),
  '0094c490': (m, ecx, [x]) => B.onWing(m, ecx, s(x)),
  '0094c4e0': (m, ecx) => B.lastTick(m, ecx),
  // the path
  '0094cbb0': (m, ecx, [c, z0, z1, n, ox, oy, kp, tag, vzp, , dist, inAir, , kind, pace]) =>
    B.plotBounce(m, ecx, c, s(z0), s(z1), s(n), ox, oy, kp, s(tag), vzp, s(dist), b8(inAir), s(kind), pace),
  '0094e980': (m, ecx, [tx, ty, tz, speed, vz, pace, kind, once, keep, inAir, height]) =>
    B.plotPath(m, ecx, s(tx), s(ty), s(tz), s(speed), s(vz), s(pace), s(kind), once, s(keep), inAir, s(height)),
};

module.exports = { PORTS };
