// P1 stream B: MATCH set-up objects (MATCH_STATS, RESULT/FIXTURE, the
// relationship record, RANDOM::set_seeds) -> JS port. Archive readers are
// checked on real saves by tools/match-oracle/kickoff_compare.py.
'use strict';
const B = require('../core/build.js');
const U = require('../core/unpack.js');

const PORTS = {
  '008c4360': (m, ecx) => { B.statsCtor(m, ecx); return ecx; },  // 4.1.0 008ba650
  '008c3ba0': (m, ecx, [a, b]) => B.statsReset(m, ecx, a & 0xff, b & 0xff),  // 4.1.0 008b9e90
  '008c3870': (m, ecx) => B.teamStatsReset(m, ecx),  // 4.1.0 008b9b40
  '008c2ec0': (m, ecx) => B.playerStatsReset(m, ecx),  // 4.1.0 008b9190
  '007b24f0': (m, ecx) => { B.fixtureCtor(m, ecx); return ecx; },  // 4.1.0 007ab0a0
  '007b1650': (m, ecx) => B.fixtureFields(m, ecx),  // 4.1.0 007aa200
  '008c5490': (m, ecx) => { U.relationshipCtor(m, ecx); return ecx; },  // 4.1.0 008bb770
  '00982810': (m, ecx, [a, b]) => B.setSeeds(m, ecx, a | 0, b | 0),  // 4.1.0 00974940
};


// tactics helpers
const big = (lo, hi) => BigInt(lo >>> 0) | (BigInt(hi >>> 0) << 32n);
Object.assign(PORTS, {
  '008bf960': (m, ecx, [p, alo, ahi, blo, bhi, clo, chi, keep]) =>  // 4.1.0 008b5d90
    U.wr64(m, p, U.oneOf(U.rd64(m, p), big(alo, ahi), big(blo, bhi), big(clo, chi), keep & 0xff, 64)),
  '008bfa70': (m, ecx, [p, a, b, c, keep]) =>  // 4.1.0 008b5ea0
    m.w32(p, Number(U.oneOf(BigInt(m.u32(p)), BigInt(a >>> 0), BigInt(b >>> 0), BigInt(c >>> 0), keep & 0xff, 32))),
  '008c00b0': (m, ecx) => U.fixPlayerA(m, ecx),  // 4.1.0 008b6410
  '008c0270': (m, ecx) => U.fixPlayerB(m, ecx),  // 4.1.0 008b65d0
  '008c0400': (m, ecx) => U.fixTeamA(m, ecx),  // 4.1.0 008b6760
  '008c04e0': (m, ecx) => U.fixTeamB(m, ecx),  // 4.1.0 008b6840
  '008be6c0': (m, ecx) => { U.playerTacticsCtor(m, ecx); return ecx; },  // 4.1.0 008b4b50
  '008c06e0': (m, ecx) => { U.rolesCtor(m, ecx); return ecx; },  // 4.1.0 008b6a40
  '008bc7e0': (m, ecx) => U.rolesClear(m, ecx),  // 4.1.0 008b2c70
  '008c34d0': (m, ecx) => U.markerClear(m, ecx),  // 4.1.0 008b97a0
});

// MATCH::start pieces (4.1.5 only)
const S = require('../core/start.js');
Object.assign(PORTS, {
  '009614f0': (m, ecx) => S.kickoffPositions(m, ecx),  // 4.1.0 00955190
});

module.exports = { PORTS };
