// Original entry point -> JS port, for the oracle test. Arguments arrive as
// uint32 the way they were pushed; each wrapper converts them the way the
// original's parameter types do (s: int, b: signed char).
'use strict';
const C = require('../core/cint.js');
const R = require('../core/random.js');
const A = require('../core/attributes.js');
const K = require('../core/curve.js');
const E = require('../core/constants.js');
const P = require('../core/person.js');
const Q = require('../core/cached.js');
const O = require('../core/positions.js');
const KO = require('../core/kickoff.js');

const s = v => v | 0;

const PORTS = {
  // M1: RNG
  '009748f0': (m, ecx, [seed]) => R.mtSeed(m, ecx, seed >>> 0),
  '00974850': (m, ecx, [n]) => R.get(m, ecx, s(n)),
  '008bca20': (m, ecx, [n]) => R.randLogged(m, ecx, s(n)),
  '008bca50': (m, ecx, [lo, hi]) => R.randRangeLogged(m, ecx, s(lo), s(hi)),
  // M1: attributes and rolls
  '008ee0b0': (m, ecx, [i, f]) => A.effectiveAttribute(m, ecx, i, f),
  '008ee170': (m, ecx, [i, f]) => A.attributeWithModifiers(m, ecx, i, f),
  '008edf90': (m, ecx, [roll, action]) => A.rollByRating(m, ecx, roll, s(action)),
  '008e9960': (m, ecx) => A.rollFinishing(m, ecx),
  '008e9970': (m, ecx) => A.rollTackling(m, ecx),
  '008e9980': (m, ecx) => A.rollHeading(m, ecx),
  '008e99d0': (m, ecx) => A.rollLongShots(m, ecx),
  '008c3470': (m, ecx) => A.rollReflexes(m, ecx),
  // M1: curve and square roots
  '008c6560': (m, ecx, [v]) => K.isqrt32(v),
  '008c64d0': (m, ecx, [a, b]) => K.length(s(a), s(b)),
  '0094c500': (m, ecx, a) => K.init(m, ecx, ...a.map(s)),
  '0094bb80': (m, ecx) => K.coefficients(m, ecx),
  '0094bc60': (m, ecx) => K.nextSegment(m, ecx),
  '0094c7b0': (m, ecx) => K.step(m, ecx),
  // M2: engine constants, MATCH_PERSON setup and helpers
  '009598d0': (m, ecx) => E.initEngineConstants(m, ecx),
  '008cc730': (m) => P.allocPositionHistory(m),
  '0050a9a0': (m, ecx, [i]) => P.poolGet(m, i),
  '008c6080': (m, ecx, [x0, y0, x1, y1]) => P.angleTo(m, x0, y0, x1, y1),
  '008bba10': (m, ecx, [x, y, h]) => P.placeAt(m, ecx, s(x), s(y), h),
  '008bccc0': (m, ecx, [match]) => P.initForMatch(m, ecx, match),
  '008b97c0': (m, ecx, bytes) => P.setBytes8(m, ecx, bytes),
  '00951f90': (m, ecx, [p]) => P.teamRelation(m, ecx, p, 1),
  '00951fd0': (m, ecx, [p]) => P.teamRelation(m, ecx, p, 2),
  '008f6da0': (m, ecx) => P.sharesName(m, ecx),
  '008f71c0': (m, ecx, [v]) => P.spreadByExperience(m, ecx, s(v)),
  // M2: cached attributes
  '008bc280': (m, ecx, [o]) => Q.personRelation(m, ecx, o, 1),
  '008bc2d0': (m, ecx, [o]) => Q.personRelation(m, ecx, o, 2),
  '008c3380': (m, ecx) => Q.hasFlag60(m, ecx),
  '00952250': (m, ecx) => Q.teamMatchFlag(m, ecx),
  '00952200': (m, ecx, [x]) => Q.teamTieScore(m, ecx, x),
  '008c34b0': (m, ecx, [x]) => Q.teamCompare(m, ecx, x, true),
  '008c35b0': (m, ecx, [x]) => Q.teamCompare(m, ecx, x, false),
  '0095bd90': (m, ecx, [i]) => Q.managerValue(m, ecx, i),
  '008ea020': (m, ecx) => Q.rollB88(m, ecx),
  '008f7410': (m, ecx, [full]) => Q.rollB40(m, ecx, (full & 0xff) !== 0),
  '008f8390': (m, ecx, [again]) => Q.refreshCachedAttributes(m, ecx, again),
  // M2: tactical role and position penalty
  '008b3220': (m, ecx, [b]) => O.lineRank(b),
  '008ea2a0': (m, ecx) => O.orderPositions(m, ecx),
  '008e96f0': (m, ecx) => C.i16(O.secondOrMain(m, ecx)),
  '008ea390': (m, ecx) => O.updatePositionPenalty(m, ecx),
  '008f8280': (m, ecx) => O.applyTacticRole(m, ecx),
  // M2: setup_for_kickoff
  '008fcd10': (m, ecx, [match, slot, home]) => KO.setupForKickoff(m, ecx, match, slot, home),
};

// Further tables in test/ports-*.js (one per work stream), each exporting
// { PORTS }. An address may be registered only once.
const fs = require('fs');
const path = require('path');
for (const f of fs.readdirSync(__dirname).filter(n => /^ports-.+\.js$/.test(n)).sort()) {
  const extra = require(path.join(__dirname, f)).PORTS;
  for (const [addr, fn] of Object.entries(extra)) {
    if (PORTS[addr]) throw new Error(`${f}: ${addr} is already registered`);
    PORTS[addr] = fn;
  }
}

module.exports = { PORTS, s };
