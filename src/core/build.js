// Building a MATCH the way the original does before its first step:
// MATCH::MATCH, MATCH::unpack of a kick-off archive (.pkm), MATCH::start.
// Ported from cm0304.exe 4.1.5 (Chinese edition); 4.1.0 addresses follow as
// reference. Plan phase P1, stream B; checked as a whole by
// tools/match-oracle/kickoff_compare.py against the original in Unicorn.
//
// Allocation: the original allocates with operator new (009740c0) and a
// pooled variant (00429550); both are Mem.malloc here, in the same order and
// with the same sizes, so engine objects land where the oracle puts them as
// long as the database side (which the port does not run) allocates nothing
// in between. kickoff_compare compares pointers by allocation index.
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;
  const R = req ? req('./random.js') : root.CMRandom;
  const E = req ? req('./constants.js') : root.CMConstants;

  // vftables and constants of the 4.1.5 image
  const VT = {
    MATCH: 0x00c42ffc,
    SI_DATE: 0x00add61c,
    RELATIONSHIP_ARRAY: 0x00c42ebc,     // T_DEL_ARRAY_PAVMATCH_RELATIONSHIP_F
    TACTIC_CHANGE_ARRAY: 0x00c42fcc,    // T_DEL_STEP_ARRAY_PAVTACTIC_CHANGE_F_09
    RANDOM_SEED: 0x00add728,
    RANDOM: 0x00c46604,
    MATCH_PERSON_SLOT: 0x00c42810,      // element of the 100-entry array at MATCH+0x204
    MATCH_STATS: 0x00c42614,
    RESULT: 0x00beeff8,
    RESULT_BASE: 0x00ae4b00,             // FIXTURE part, overwritten by RESULT
    SI_SHORT_DATE: 0x00ab53bc,
    MATCH_INCIDENT: 0x00bf5168,
    MATCH_TEAM_STATS: 0x00c425d8,
    MATCH_PLAYER_STATS: 0x00bf5178,
  };
  const RAND_FIRST_USE = 0x00d44420;     // byte: CRT srand(time()) still to do
  const RAND_MODULUS = 0x00d44428;       // u32: seeds are taken modulo this

  // CRT rand() as the oracle serves it (imports not emulated return 0). The
  // game seeds the CRT from time(); MATCH::start reseeds the match RANDOM
  // from the archive, so only the commentary RANDOM keeps this value.
  let crtRand = () => 0;

  // 00982870 RANDOM::RANDOM (4.1.0 009749a0)
  function randomCtor(m, r) {
    m.w32(r, VT.RANDOM);
    m.w32(r + 0x9c4, 0);
    m.w32(r + 0x9c8, VT.RANDOM_SEED);
    m.w32(r + 0x9d0, 0);
    m.w32(r + 0x9cc, 0);
    if (m.u8(RAND_FIRST_USE) !== 0) m.w8(RAND_FIRST_USE, 0);   // srand(time(0)) in the CRT
    const mod = m.u32(RAND_MODULUS);
    const b = (crtRand() >>> 0) % mod;      // the first draw is pushed first: the second argument
    const a = (crtRand() >>> 0) % mod;
    setSeeds(m, r, a, b);
  }

  // 00982810 RANDOM::set_seeds(a, b) (4.1.0 00974940): both kept modulo the
  // modulus, the generator seeded with b as given.
  function setSeeds(m, r, a, b) {
    const mod = m.u32(RAND_MODULUS);
    m.w32(r + 0x9cc, (a >>> 0) < mod ? a : (a >>> 0) % mod);
    m.w32(r + 0x9d0, (b >>> 0) < mod ? b : (b >>> 0) % mod);
    R.mtSeed(m, r + 4, b >>> 0);
  }

  // 008c2ec0: a MATCH_PLAYER_STATS reset (0x40 bytes)
  function playerStatsReset(m, p) {
    m.w32(p + 4, -1);
    for (let k = 8; k <= 0x22; k++) m.w8(p + k, 0);
    m.w16(p + 0xa, 0);
    m.w32(p + 0x2c, 0);
    m.w16(p + 0x24, 0); m.w16(p + 0x26, 0); m.w16(p + 0x28, 0);
    for (let k = 0x30; k <= 0x3c; k++) m.w8(p + k, 0);
  }

  // 008c3870: a MATCH_TEAM_STATS reset (0x688 bytes, 23 player records)
  function teamStatsReset(m, t) {
    m.w32(t + 4, -1);
    m.w8(t + 8, 11);
    for (let k = 9; k <= 0x19; k++) m.w8(t + k, 0);
    for (let k = 0x1a; k <= 0x2a; k += 2) m.w16(t + k, 0);
    for (let k = 0x2c; k <= 0x7c; k += 4) m.w32(t + k, 0);
    m.w32(t + 0x84, 0);
    m.w8(t + 0x88, 0);
    for (let k = 0; k < 11; k++) { m.w16(t + 0x8a + 2 * k, 0); m.w16(t + 0xa0 + 2 * k, 0); }
    m.w32(t + 0xb8, 0);
    m.w32(t + 0xbc, -1);
    for (let k = 0xc0; k <= 0xc6; k += 2) m.w16(t + k, 0);
    for (let i = 0; i < 23; i++) playerStatsReset(m, t + 0xc8 + 0x40 * i);
  }

  // 007b1650: FIXTURE fields reset (shared by the FIXTURE constructor)
  function fixtureFields(m, f) {
    m.w32(f + 4, 0); m.w32(f + 8, 0); m.w8(f + 0xc, 0);
    m.w32(f + 0x10, 0); m.w8(f + 0x14, 0xff); m.w8(f + 0x15, 0);
    m.w32(f + 0x18, 0); m.w8(f + 0x1c, 0xff); m.w8(f + 0x1d, 0);
    m.w16(f + 0x38, 0); m.w32(f + 0x20, 0); m.w32(f + 0x3c, 0);
    m.w8(f + 0x48, 0xff); m.w32(f + 0x40, 0); m.w8(f + 0x49, 0xff); m.w8(f + 0x4a, 0xff);
    m.w32(f + 0x44, 0); m.w16(f + 0x4c, 0); m.w8(f + 0x4e, 0); m.w8(f + 0x4f, 0);
    m.w8(f + 0x50, 1); m.w8(f + 0x51, 0);
  }

  // 007b24f0: FIXTURE constructor (world code, inlined in RESULT)
  function fixtureCtor(m, f) {
    m.w32(f, VT.RESULT_BASE);
    m.w16(f + 0x28, 0); m.w32(f + 0x24, VT.SI_DATE); m.w8(f + 0x2c, 0);
    m.w16(f + 0x2a, 0x76c); m.w16(f + 0x36, 0x76c);
    m.w32(f + 0x30, VT.SI_SHORT_DATE); m.w16(f + 0x34, 0);
    m.w32(f + 0x54, 0x1d4c); m.w32(f + 0x58, 0x186a); m.w32(f + 0x5c, 0x4e2);
    fixtureFields(m, f);
  }

  // 008c3ba0 MATCH_STATS::reset(resetFixture, clearFlag) (4.1.0 008b9e90)
  function statsReset(m, s, resetFixture, clearFlag) {
    m.w8(s + 0xe9, 1);
    if (resetFixture) fixtureFields(m, s + 4);
    if (clearFlag) m.w8(0x00d55984, 0);
    for (let k = 0x78; k <= 0xc4; k += 4) m.w32(s + k, 0);
    m.w32(s + 0xc8, 0); m.w32(s + 0xcc, 0);
    m.w32(s + 0xd0, -1); m.w8(s + 0x59c, 0);
    m.w32(s + 0xd4, -1); m.w32(s + 0xd8, -1); m.w32(s + 0xdc, -1);
    m.w8(s + 0xe0, 1); m.w8(s + 0x71, 0);
    m.w16(s + 0xe2, 90); m.w16(s + 0xe4, 0); m.w16(s + 0xe6, 0); m.w8(s + 0xe8, 0);
    for (let t = 0; t < 2; t++) teamStatsReset(m, s + 0x5a0 + 0x688 * t);
    for (let i = 0; i < 50; i++) {        // MATCH_INCIDENT records, stride 0x18
      const a = s + 0xf1 + 0x18 * i;
      m.w8(a - 1, 0xff); m.w8(a, 0xff); m.w8(a + 1, 0);
      m.w32(a + 3, 0); m.w8(a + 7, 0); m.w32(a + 0xb, -1); m.w32(a + 0xf, -1);
    }
    m.w32(s + 0x12b8, -1);
    m.w16(s + 0x12b4, 0);
    m.w16(s + 0x12b6, -1);
  }

  // 008c4360 MATCH_STATS::MATCH_STATS (4.1.0 008ba650), on a zeroed 0x12bc block
  function statsCtor(m, s) {
    m.w32(s, VT.MATCH_STATS);
    fixtureCtor(m, s + 4);
    m.w32(s + 4, VT.RESULT);
    for (let k = 0x68; k <= 0x6c; k++) m.w8(s + 4 + k, 0xff);
    m.w8(s + 4 + 0x6d, 0);
    for (let k = 0x6e; k <= 0x72; k++) m.w8(s + 4 + k, 0xff);
    m.w8(s + 4 + 0x73, 0);
    m.w32(s + 4 + 0x64, -1);
    for (let i = 0; i < 50; i++) m.w32(s + 0xec + 0x18 * i, VT.MATCH_INCIDENT);
    for (let t = 0; t < 2; t++) {            // 008c37e0 MATCH_TEAM_STATS::MATCH_TEAM_STATS
      const ts = s + 0x5a0 + 0x688 * t;
      m.w32(ts, VT.MATCH_TEAM_STATS);
      m.w32(ts + 0x7c, 0); m.w32(ts + 0x80, 0); m.w32(ts + 0x84, 0);
      for (let i = 0; i < 23; i++) m.w32(ts + 0xc8 + 0x40 * i, VT.MATCH_PLAYER_STATS);
    }
    m.w8(s + 0x12b0, 0); m.w8(s + 0x12b1, 0); m.w8(s + 0x12b2, 0xe); m.w8(s + 0x12b3, 0);
    statsReset(m, s, 0, 0);
    return s;
  }

  // 008e9170 MATCH::MATCH(flag) (4.1.0 008de8b0) on a zeroed MATCH block.
  // The commentary handler at +0x5eec gets its RANDOM and two fields; its
  // event table (load_config 008ef950, data/match events/events.cfg) is not
  // built here: in the oracle it writes no byte of the MATCH or its
  // allocations (kickoff_compare stage ctor, no exclusions).
  function matchCtor(m, match, flag) {
    m.w32(match, VT.MATCH);
    m.w16(match + 0x12, 0x76c); m.w16(match + 0x10, 0);
    m.w32(match + 0xc, VT.SI_DATE); m.w8(match + 0x14, 0);
    m.w32(match + 0x50, 0); m.w16(match + 0x54, 0); m.w32(match + 0x4c, VT.RELATIONSHIP_ARRAY);
    m.w8(match + 0x58, 0); m.w8(match + 0x59, 0); m.w8(match + 0x5a, 0xe); m.w8(match + 0x5b, 0);
    for (let i = 0; i < 100; i++) {          // 008cd960, 100 entries of 0xc at +0x204
      const e = match + 0x204 + 0xc * i;
      m.w32(e, VT.MATCH_PERSON_SLOT); m.w32(e + 4, -1); m.w8(e + 8, 0xff); m.w8(e + 9, 0xff);
    }
    m.w32(match + 0x6c0, 0); m.w32(match + 0x6c4, 0);
    const h = match + 0x5eec;                // MATCH_EVENT_HANDLER (008f1380), 0x3bebc bytes
    randomCtor(m, h + 0x3b4e8);              // its own RANDOM (MATCH+0x413d4)
    m.w16(h + 0x3a980, 0);
    m.w8(h + 0x3a982, 1);
    m.w32(match + 0x42770, 0); m.w16(match + 0x42774, 0); m.w16(match + 0x42778, 0);
    m.w32(match + 0x4276c, VT.TACTIC_CHANGE_ARRAY);
    m.w32(match + 0x427ac, VT.RANDOM_SEED); m.w32(match + 0x427b4, 0); m.w32(match + 0x427b0, 0);
    randomCtor(m, match + 0x427b8);
    m.w8(match + 0xa, flag); m.w8(match + 4, 0); m.w8(match + 0x41da8, 0); m.w8(match + 0x5ee8, 0);
    m.w16(match + 6, 0xe0);
    m.w8(match + 0x5ee9, 1);
    const s = m.malloc(0x12bc);
    m.fill(s, 0x12bc, 0);
    m.w32(match + 0x90, statsCtor(m, s));
    for (const o of [0x7c, 0x68, 0x6c, 0x70, 0x74, 0x88, 0x8c, 0x80, 0x84, 0x78, 0x427a8]) m.w32(match + o, 0);
    E.initEngineConstants(m, match);
    // relationship array (+0x4c) slot 6 = 007ffc20 clear(1, 1): empty, so only the count
    m.w16(match + 0x4c + 8, 0);
    return match;
  }

  const api = { VT, randomCtor, setSeeds, statsCtor, statsReset, teamStatsReset, playerStatsReset,
    fixtureCtor, fixtureFields, matchCtor, setCrtRand: f => { crtRand = f; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMBuild = api;
})(this);
