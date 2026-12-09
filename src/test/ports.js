// Original entry point -> JS port, for the oracle test. Keys are entry points
// in the 4.1.5 Chinese exe (the target since plan D3, 2026-12-05); the 4.1.0
// address of the same function follows each entry. Arguments arrive as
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
  '009827c0': (m, ecx, [seed]) => R.mtSeed(m, ecx, seed >>> 0),  // 4.1.0 009748f0
  '00982720': (m, ecx, [n]) => R.get(m, ecx, s(n)),  // 4.1.0 00974850
  '008c68e0': (m, ecx, [n]) => R.randLogged(m, ecx, s(n)),  // 4.1.0 008bca20
  '008c6910': (m, ecx, [lo, hi]) => R.randRangeLogged(m, ecx, s(lo), s(hi)),  // 4.1.0 008bca50
  // M1: attributes and rolls
  '008f8800': (m, ecx, [i, f]) => A.effectiveAttribute(m, ecx, i, f),  // 4.1.0 008ee0b0
  '008f88d0': (m, ecx, [i, f]) => A.attributeWithModifiers(m, ecx, i, f),  // 4.1.0 008ee170
  '008f86e0': (m, ecx, [roll, action]) => A.rollByRating(m, ecx, roll, s(action)),  // 4.1.0 008edf90
  '008f4020': (m, ecx) => A.rollFinishing(m, ecx),  // 4.1.0 008e9960
  '008f4030': (m, ecx) => A.rollTackling(m, ecx),  // 4.1.0 008e9970
  '008f4040': (m, ecx) => A.rollHeading(m, ecx),  // 4.1.0 008e9980
  '008f4090': (m, ecx) => A.rollLongShots(m, ecx),  // 4.1.0 008e99d0
  '008cd6f0': (m, ecx) => A.rollReflexes(m, ecx),  // 4.1.0 008c3470
  // M1: curve and square roots
  '008d0ab0': (m, ecx, [v]) => K.isqrt32(v),  // 4.1.0 008c6560
  '008d0a20': (m, ecx, [a, b]) => K.length(s(a), s(b)),  // 4.1.0 008c64d0
  '00958760': (m, ecx, a) => K.init(m, ecx, ...a.map(s)),  // 4.1.0 0094c500
  '00957de0': (m, ecx) => K.coefficients(m, ecx),  // 4.1.0 0094bb80
  '00957ec0': (m, ecx) => K.nextSegment(m, ecx),  // 4.1.0 0094bc60
  '00958a10': (m, ecx) => K.step(m, ecx),  // 4.1.0 0094c7b0
  // M2: engine constants, MATCH_PERSON setup and helpers
  '00965ae0': (m, ecx) => E.initEngineConstants(m, ecx),  // 4.1.0 009598d0
  '008d6e40': (m) => P.allocPositionHistory(m),  // 4.1.0 008cc730
  '004a30b0': (m, ecx, [i]) => P.stepArrayGet(m, ecx, i),  // 4.1.0 0050a9a0
  '008d05d0': (m, ecx, [x0, y0, x1, y1]) => P.angleTo(m, x0, y0, x1, y1),  // 4.1.0 008c6080
  '008c58d0': (m, ecx, [x, y, h]) => P.placeAt(m, ecx, s(x), s(y), h),  // 4.1.0 008bba10
  '008c6b80': (m, ecx, [match]) => P.initForMatch(m, ecx, match),  // 4.1.0 008bccc0
  '008c34f0': (m, ecx, bytes) => P.setBytes8(m, ecx, bytes),  // 4.1.0 008b97c0
  '0095e2c0': (m, ecx, [p]) => P.teamRelation(m, ecx, p, 1),  // 4.1.0 00951f90
  '0095e300': (m, ecx, [p]) => P.teamRelation(m, ecx, p, 2),  // 4.1.0 00951fd0
  '00901550': (m, ecx) => P.sharesName(m, ecx),  // 4.1.0 008f6da0
  '00901970': (m, ecx, [v]) => P.spreadByExperience(m, ecx, s(v)),  // 4.1.0 008f71c0
  // M2: cached attributes
  '008c6140': (m, ecx, [o]) => Q.personRelation(m, ecx, o, 1),  // 4.1.0 008bc280
  '008c6190': (m, ecx, [o]) => Q.personRelation(m, ecx, o, 2),  // 4.1.0 008bc2d0
  '008cd600': (m, ecx) => Q.hasFlag60(m, ecx),  // 4.1.0 008c3380
  '0095e580': (m, ecx) => Q.teamMatchFlag(m, ecx),  // 4.1.0 00952250
  '0095e530': (m, ecx, [x]) => Q.teamTieScore(m, ecx, x),  // 4.1.0 00952200
  '008cd730': (m, ecx, [x]) => Q.teamCompare(m, ecx, x, true),  // 4.1.0 008c34b0
  '008cd830': (m, ecx, [x]) => Q.teamCompare(m, ecx, x, false),  // 4.1.0 008c35b0
  '00968260': (m, ecx, [i]) => Q.managerValue(m, ecx, i),  // 4.1.0 0095bd90
  '008f46e0': (m, ecx) => Q.rollB88(m, ecx),  // 4.1.0 008ea020
  '00901bc0': (m, ecx, [full]) => Q.rollB40(m, ecx, (full & 0xff) !== 0),  // 4.1.0 008f7410
  '00902b40': (m, ecx, [again]) => Q.refreshCachedAttributes(m, ecx, again),  // 4.1.0 008f8390
  // M2: tactical role and position penalty
  '008bcdc0': (m, ecx, [b]) => O.lineRank(b),  // 4.1.0 008b3220
  '008f4960': (m, ecx) => O.orderPositions(m, ecx),  // 4.1.0 008ea2a0
  '008f3db0': (m, ecx) => C.i16(O.secondOrMain(m, ecx)),  // 4.1.0 008e96f0
  '008f4a50': (m, ecx) => O.updatePositionPenalty(m, ecx),  // 4.1.0 008ea390
  '00902a30': (m, ecx) => O.applyTacticRole(m, ecx),  // 4.1.0 008f8280
  // M2: setup_for_kickoff
  '00907710': (m, ecx, [match, slot, home]) => KO.setupForKickoff(m, ecx, match, slot, home),  // 4.1.0 008fcd10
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

// A MATCH whose random logger (+0x427a8) is set (MATCH::start makes one
// when a manager is human) is told every logged draw; the ports report it
// through m.hooks.randLog. Whole-match runs (start.js, io/shadow-run.js)
// install that hook themselves, as do the withLog entries (ports-p3m3.js).
// For every other entry the harness installs one here, so that a fixture
// whose MATCH has a logger checks the logged values too. The MATCH is
// found only when a draw is logged, from the call's `this`: the MATCH
// itself, or an object whose +0x68 (match persons, ball) or +0x62c (team
// side) points at it. A candidate counts only if its logger is a step
// array (vtable 00be8d68).
const LOG_VT = 0x00be8d68;
function loggedMatch(m, ecx) {
  const raw = a => { const sg = m.seg(a, 4); return sg.view.getUint32((a >>> 0) - sg.base, true); };
  const isLog = c => { try { const l = raw(c + 0x427a8); return l !== 0 && raw(l) === LOG_VT; } catch (e) { return false; } };
  const cands = [ecx];
  for (const o of [0x68, 0x62c]) { try { cands.push(raw(ecx + o)); } catch (e) { /* not mapped */ } }
  const match = cands.find(c => c && isLog(c));
  if (match === undefined) throw new Error('random logger set but its MATCH is not reachable from this=0x' + (ecx >>> 0).toString(16));
  return match;
}
const St = require('../core/start.js');
for (const [addr, fn] of Object.entries(PORTS)) {
  PORTS[addr] = (m, ecx, args) => {
    if (m.hooks.randLog) return fn(m, ecx, args);
    let match = null;
    const hook = v => {
      if (match === null) match = loggedMatch(m, ecx);
      St.stepArrayAppend(m, m.u32(match + 0x427a8), v);
    };
    m.hooks.randLog = hook;
    try { return fn(m, ecx, args); } finally { if (m.hooks.randLog === hook) delete m.hooks.randLog; }
  };
}

module.exports = { PORTS, s };
