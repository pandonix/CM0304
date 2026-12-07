// Batch 4a, sub-batch 4a-1: small helpers of the player actions (rolls,
// flag tests, which half / third / box a point is in, the ball holder and
// marking bookkeeping, the zone grid, fatigue-free random tests), ported
// from cm0304.exe 4.1.5 (the target, plan D3) and compared with it function
// by function (tools/match-oracle/groups_p2a.py, real-match call samples and
// random cases). Addresses are 4.1.5 entry points; the 4.1.0 partner
// follows in brackets.
//
// Fields used here beyond those in movement.js / cached.js:
//   MATCH_PERSON +0x6c own team, +0x70 opposing team, +0x74 side (char),
//     +0x84 a y line of the person's own, +0x5b direction flag,
//     +0x78/+0x7c pitch length-1 / width-1, +0x80 goal centre x.
//   MATCH_PLAYER +0x882/+0x888/+0x898 position flag words, +0x8f4 action,
//     +0x9bb pressure up to date, +0x8b0/+0x8b4/+0x8b8 pressure results,
//     +0xb2c/+0xb30 the two marking slots (counted in MATCH+0x43190[]),
//     +0xc68/+0xc78 instruction flags, +0xc60 person info (+0x19, +0x22),
//     +0x8aa/+0x8ab/+0x8ac zone column, row and slot in the zone grid.
//   MATCH_TEAM +0x444 MATCH_MANAGER, +0x4cc players (+0x528 count, byte),
//     +0x534 players on the pitch (+0x568 count), +0x580/+0x598 sums.
//   MATCH +0x6c8 restart flags, +0x423f8 ball holder, +0x42408 marked
//     player, +0x43190 marking counts per player id, +0x5ebc team kicking
//     towards y = 0 (the "own" test below), +0x427b8 RANDOM.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const P = node ? require('./person.js') : root.CMPerson;
  const Q = node ? require('./cached.js') : root.CMCached;
  const Y = node ? require('./query.js') : root.CMQuery;
  const { div, i8, i16, u16 } = C;

  const DEBUG = 0x00ea5a8c;          // scratch global several helpers leave a difference in
  const FEET = 0x00dbf120;           // ball_at_feet_offsets (4.1.0 00da9e78)
  const LOST_MARK = 0x00eecbc8;      // counts marking releases that found the count at 0
  const ONE_OVER_480 = 0x00be8b00;   // double 1/480
  const HALF_A = 0x00ab62b8;         // doubles added before truncation (0.5-like rounding)
  const HALF_B = 0x00c255b0;
  const THIRD = 0x00bfdc18;          // double 1/3
  const TWO_THIRDS = 0x00bee8f8;     // double 2/3
  const RANGE_TABLE = 0x00e39ba8;    // 400-wide table by offset in tenths (4.1.0 00e24950)
  const VT_RELATIONSHIP = 0x00c42778;

  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }
  const ftol = Mv.ftol;
  const match = (m, p) => m.u32(p + 0x68);
  const now = (m, p) => m.i32(match(m, p) + 0xb0);
  const max0 = v => (v > 0 ? v : 0);
  // The person's team kicks towards y = 0 this half (MATCH+0x5ebc).
  const own = (m, p) => m.u32(match(m, p) + 0x5ebc) === m.u32(p + 0x6c);
  const b = v => (v ? 1 : 0);

  // A MATCH's own draw (random_below on its RANDOM) reported to its logger.
  function logged(m, mt, v) {
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }
  const matchRandom = (m, mt, n) => logged(m, mt, R.randomBelow(m, mt + R.MATCH_RANDOM, n));

  // ---- rolls on one cached value --------------------------------------------

  // 008f3d80 (008e96c0) +0x344; 008cd700 (008c3480) +0xbec+2; 008f3da0
  // (008e96e0) +0x34c+2; 008cd650 (008c33d0) +0xb8c+2; 008f3f80 (008e98c0)
  // +0xba4+10; 008f3ff0 (008e9930) +0xbb8+2; 008cd670 (008c33f0) +0xb94+2;
  // 008cd6e0 (008c3460) +0xbd0+2; 008f4070 (008e99b0) +0xc00+2; 008cd660
  // (008c33e0) +0xb90+5: a logged draw below the value plus a constant.
  const roll = (m, p, off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);

  // 008f3f50 (008e9890): a draw below +0xba0 + the byte +0x818 - 8, at least 0.
  const rollBa0 = (m, p) => R.randLogged(m, p, max0((m.i8(p + 0x818) + m.i32(p + 0xba0) - 8) | 0));

  // 008cd690 (008c3410): a draw below +0xbcc against one below 200; the
  // winner picks the bound of the third draw (+0xbac + 20 or + 2).
  function rollBac(m, p) {
    const a = R.randLogged(m, p, m.i32(p + 0xbcc));
    const c = R.randLogged(m, p, 200);
    return R.randLogged(m, p, (m.i32(p + 0xbac) + (a > c ? 20 : 2)) | 0);
  }

  // 00966430 (0095a110) / 009663f0 (0095a0d0): MATCH draws for sort keys
  // below the real ones: -10000 - [0, 100000) and -100000 - [0, 300000).
  const keyLow = (m, mt) => (-10000 - matchRandom(m, mt, 100000)) | 0;
  const keyLower = (m, mt) => (-100000 - matchRandom(m, mt, 300000)) | 0;

  // 008d2260 (008c7d10): a MATCH draw between a and b (either order) in
  // hundredths, back in whole units.
  function randBetween(m, mt, a, c) {
    let lo = Math.imul(a, 100), hi = Math.imul(c, 100);
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    const v = (R.randomBelow(m, mt + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    logged(m, mt, v);
    return div(v, 100);
  }

  // ---- flag tests ------------------------------------------------------------

  // 008cd5e0 (008c3360) / 008cd5c0 (008c3340): any of the bits in the low byte of +0x882.
  const flag882Any = (m, p, mask) => b(m.u8(p + 0x882) & mask);
  // 008f3df0 (008e9730) 6, 008f3e40 (008e9780) 0x38 on +0x882; 008f3f10
  // (008e9850) 6 on +0x898; 008f3ec0 (008e9800) 0x40 on +0x888: the bits
  // together with any of 0x700.
  const flagWithLine = (m, p, off, mask) => b((m.u16(p + off) & mask) !== 0 && (m.u16(p + off) & 0x700) !== 0);
  // 008f3dd0 (008e9710): bit 8 of +0x882 with 0x880.
  const flag882Wide = (m, p) => b((m.u16(p + 0x882) & 8) !== 0 && (m.u16(p + 0x882) & 0x880) !== 0);
  // 00901b30 (008f7380): bits 6 without 0x700, and any of `mask`.
  const flag882Low = (m, p, mask) => {
    const v = m.u16(p + 0x882);
    return b((v & 6) !== 0 && (v & 0x700) === 0 && (v & mask & 0xffff) !== 0);
  };
  // 008f3e90 (008e97d0): bit 0x40 with 0x700, and any of `mask`.
  const flag882High = (m, p, mask) => {
    const v = m.u16(p + 0x882);
    return b((v & 0x40) !== 0 && (v & 0x700) !== 0 && (v & mask & 0xffff) !== 0);
  };
  // 008f4110 (008e9a50) / 008f4160 (008e9aa0): instruction bit `bit` of
  // +0xc68, or bit 1 there with `alt` in +0xc78.
  const instruction = (m, p, bit, alt) =>
    b((m.u32(p + 0xc68) & bit) !== 0 || ((m.u32(p + 0xc68) & 1) !== 0 && (m.u8(p + 0xc78) & alt) !== 0));
  // 008f92c0 (008eeb10) / 008f9340 (008eeb90): by the manager's flag byte
  // +0x878 bit 0: the player's instruction `bit`, or bit 0x800000 with `alt`
  // in +0xc78; without it, the manager's byte +0x890 or the instruction.
  function managerInstruction(m, p, bit, alt) {
    const mgr = m.u32(m.u32(p + 0x6c) + 0x444);
    if ((m.u8(mgr + 0x878) & 1) === 0) {
      if (m.u8(mgr + 0x890) !== 0) return 1;
      return b(m.u32(p + 0xc68) & bit);
    }
    if (m.u32(p + 0xc68) & bit) return 1;
    if ((m.u32(p + 0xc68) & 0x800000) === 0) return 0;
    return b(m.u32(p + 0xc78) & alt);
  }
  // 008fc210 (008f1a60): a closing-down distance from the instructions
  // (20 when the team's byte +0x570 is set, else 1 / 5 / 10 / 15 / 20, or
  // the manager's value +0x884).
  function closingDistance(m, p) {
    const team = m.u32(p + 0x6c);
    if (m.u8(team + 0x570) === 0) {
      const f = m.u32(p + 0xc68);
      if (f & 0x800000) return m.i32(m.u32(team + 0x444) + 0x884);
      if (f & 0x40000) return 1;
      if (f & 0x80000) return 5;
      if (f & 0x100000) return 10;
      if (f & 0x200000) return 15;
    }
    return 20;
  }
  // 008fc2c0 (008f1b10): in one of the ball-winning actions and the MATCH's
  // player +0x42420 (or, from version 0xd2, his own +0xac4).
  const WINNING = new Set([0xcd, 0xd2, 0xd3, 0xc8, 0xd5, 0xd6, 0xc9]);
  function winningBall(m, p) {
    if (!WINNING.has(m.i32(p + 0x8f4))) return 0;
    const mt = match(m, p);
    return b(m.u32(mt + 0x42420) === p || (m.u16(mt + 6) >= 0xd2 && m.u32(p + 0xac4) === p));
  }

  // ---- pressure results --------------------------------------------------------

  // 008cd5a0 (008c3320) +0x8b0, 008cd580 (008c3300) +0x8b4, 00907120
  // (008fc740) byte +0x8b8: the pressure figures, worked out first if needed.
  function pressureField(m, p, off, byte) {
    if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
    return byte ? m.u8(p + off) : m.i32(p + off);
  }

  // ---- side, third and box tests on y (+0x4c) or an argument -------------------

  // "own": the person's team kicks towards y = 0 (MATCH+0x5ebc), so its own
  // end is at y = +0x78 ... the tests below are named by what they compare.
  const L = (m, p) => m.i32(p + 0x78);
  // 00904ec0 (008fa630): y short of the line +0x84 going forward.
  const shortOf84 = (m, p, y) => b(own(m, p) ? y < m.i32(p + 0x84) : y > m.i32(p + 0x84));
  // 00904ef0 (008fa660): y past the line +0x84.
  const pastOf84 = (m, p, y) => b(own(m, p) ? y > m.i32(p + 0x84) : y < m.i32(p + 0x84));
  // y within `d` of the person's own goal line (strictly): own end is 0 when own.
  const nearOwnEnd = (m, p, y, d) => b(own(m, p) ? y < d : y > (L(m, p) - d) | 0);
  // y within `d` of the far goal line (strictly).
  const nearFarEnd = (m, p, y, d) => b(own(m, p) ? y > (L(m, p) - d) | 0 : y < d);
  // 00904f20 (008fa690) 300 / 00904fb0 (008fa720) 450: +0x4c near the own end;
  // 00904f50 (008fa6c0) 300 / 00904f80 (008fa6f0) 450: near the far end.
  // 008f6d40 (008ec670) 300 / 008f6e00 (008ec730) 450 and 008f6d80
  // (008ec6b0) 300 / 008f6dc0 (008ec6f0) 450: the same on an argument y.

  // Box tests: y within `depth` of the end and x within `half` of the goal
  // centre (+0x80), both strict.
  function inBox(m, p, x, y, depth, half, far) {
    if (far ? (own(m, p) ? y <= (L(m, p) - depth) | 0 : y >= depth) : false) return 0;
    const cx = m.i32(p + 0x80);
    return b(x > (cx - half) | 0 && x < (cx + half) | 0);
  }
  // 00904e80 (008fa5f0) 60/100 and 00904df0 (008fa560) 180/220 on (+0x48,
  // +0x4c); 008f6c90 (008ec5c0) 60/100 and 008f6bf0 (008ec520) 180/220 on
  // arguments: x, y in the box at the far end.
  const farBox = (m, p, x, y, depth, half) => inBox(m, p, x, y, depth, half, true);
  // 008f6f00 (008ec840): y within 350 of the own end and x more than 200
  // from the goal centre.
  function ownEndWide(m, p, x, y) {
    if (own(m, p) ? y >= 0x15e : y <= (L(m, p) - 0x15e) | 0) return 0;
    const cx = m.i32(p + 0x80);
    return b(x > (cx + 200) | 0 || x < (cx - 200) | 0);
  }
  // 008f6e40 (008ec770): y within 150 of the far end and x within 120 of a touchline.
  function farCorner(m, p, x, y) {
    if (own(m, p) ? y <= (L(m, p) - 0x96) | 0 : y >= 0x96) return 0;
    return b(x > (m.i32(p + 0x7c) - 0x78) | 0 || x < 0x78);
  }
  // 008f6ce0 (008ec610) / 008f6d10 (008ec640): an argument y short of / past +0x84.
  // (shortOf84 / pastOf84 with the argument.)

  // 00905170 (008fa8d0): +0x4c outside the middle third of the length.
  function outsideMiddleThird(m, p) {
    const y = m.i32(p + 0x4c), len = m.i32(p + 0x78);
    if (y < len * f64(m, THIRD)) return 1;
    return b(!(y <= len * f64(m, TWO_THIRDS)));
  }

  // 00901a80 (008f72d0) / 008f7010 (008ec950): x in the attacking-side
  // quarter of the width (by the direction flag: x below half the goal
  // centre, or above three quarters of the width).
  function wideAttacking(m, p, x) {
    const flip = m.u8(p + 0x5b) !== 0;
    if (flip) {
      if (x < div(m.i32(p + 0x80), 2)) return 1;
      return 0;
    }
    return b(x > div(Math.imul(m.i32(p + 0x7c), 3), 4));
  }
  // 00901ac0 (008f7310): the other side: at or above three quarters of the
  // width with the flag, else at or below half the goal centre.
  function wideDefending(m, p, x) {
    const flip = m.u8(p + 0x5b) !== 0;
    if (flip) {
      if (x >= div(Math.imul(m.i32(p + 0x7c), 3), 4)) return 1;
      return 0;
    }
    return b(!(x > div(m.i32(p + 0x80), 2)));
  }

  // 00905040 (008fa7a0) / 00905080 (008fa7e0): distance from the person to
  // the centre of one goal line: 00905040 the end at +0x78 unless flipped,
  // 00905080 the other.
  const toGoal = (m, p, far) => {
    const atL = (m.u8(p + 0x5b) === 0) === far;
    return B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), atL ? m.i32(p + 0x78) : 0);
  };

  // ---- team helpers --------------------------------------------------------------

  // 0095dfd0 (00951ca0): the MATCH person (+0x70 / +0x74) of this team's half.
  function teamPerson(m, t) {
    const mt = m.u32(t + 0x62c);
    return m.u32(mt + 0x5ebc) === t ? m.u32(mt + 0x74) : m.u32(mt + 0x70);
  }
  // 0095ddf0 (00951ac0): the player list +0x560 or +0x534.
  const teamList = (m, t, alt) => ((alt & 0xff) !== 0 ? m.u32(t + 0x560) : m.u32(t + 0x534));
  // 0095e340 (00952010): clear every squad player's +0x938 and the team sum +0x580.
  function clearTeamSum(m, t) {
    const n = m.u8(t + 0x528);
    for (let i = 0; i < n; i++) m.w32(m.u32(t + 0x4cc + 4 * i) + 0x938, 0);
    m.w32(t + 0x580, 0);
  }
  // 0095e380 (00952050): add v to every squad player's +0x938 but `skip`, and to the team sum.
  function addTeamSum(m, t, v, skip) {
    const n = m.u8(t + 0x528);
    for (let i = 0; i < n; i++) {
      const q = m.u32(t + 0x4cc + 4 * i);
      if (q !== skip) m.w32(q + 0x938, (m.i32(q + 0x938) + v) | 0);
    }
    m.w32(t + 0x580, (m.i32(t + 0x580) + v) | 0);
  }
  // 0095dd70 (00951a40): add to the team value +0x598, kept within 0..10000.
  function addTeam598(m, t, v) {
    let s = (m.i32(t + 0x598) + v) | 0;
    m.w32(t + 0x598, s);
    if (s < 0) { m.w32(t + 0x598, 0); return; }
    if (s > 10000) s = 10000;
    m.w32(t + 0x598, s);
  }
  // 00967f80 (0095bab0): 6 (4 with instruction 0x40000 at +0xcaa), one more
  // with the byte +0x880, plus twice the difference in players on the pitch.
  function manDifference(m, p) {
    let k = (m.u32(p + 0xcaa) & 0x40000) ? 4 : 6;
    if (m.u8(p + 0x880) !== 0) k++;
    return (k + 2 * ((m.i32(m.u32(p + 0x70) + 0x568) - m.i32(m.u32(p + 0x6c) + 0x568)) | 0)) | 0;
  }
  // 008f93c0 (008eec10): with `level` set, the y of the person within 50 of
  // the team's player +0x52c (difference left in DEBUG); else whether he is
  // that player.
  function nearTeam52c(m, p, level) {
    const q = m.u32(m.u32(p + 0x6c) + 0x52c);
    if ((level & 0xff) === 0) return b(q === p);
    const d = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
    m.w32(DEBUG, d);
    return b((d > 0 ? d : -d | 0) < 0x32);
  }

  // ---- MATCH bookkeeping -----------------------------------------------------

  // 008f74b0 (008ecdf0): MATCH+0x423ec less 4 per side byte (+0x74).
  const sidePlayer = (m, p) => m.u32((match(m, p) + 4 * ((0x108fb - m.i8(p + 0x74)) | 0)) >>> 0);
  // 008f6b60 (008ec490): is this person the MATCH's +0x42424?
  const isMatch42424 = (m, p) => b(m.u32(match(m, p) + 0x42424) === p);
  // 008f4440 (008e9d80) / 008f4460 (008e9da0): set MATCH+0x1f0 and +0x42684.
  const resetRestart = (m, mt) => { m.w32(mt + 0x1f0, -1); m.w32(mt + 0x42684, 0); };
  const setRestart = (m, mt, a, c) => { m.w32(mt + 0x1f0, a); m.w32(mt + 0x42684, c); };
  // 008f4400 (008e9d40): stamp +0x42688 with the tick and set +0x42684.
  const stampRestart = (m, mt, a) => { m.w32(mt + 0x42688, m.i32(mt + 0xb0)); m.w32(mt + 0x42684, a); };
  // 008d0b50 (008c6600): restart flags +0x6c8: clear bits 10..16, set 9.
  const setFlag200 = (m, mt) => m.w32(mt + 0x6c8, (m.u32(mt + 0x6c8) & 0xfffe03ff) | 0x200);
  // 008cd9c0 (008c3730): no ball holder (his +0x8a1 cleared).
  function clearHolder(m, mt) {
    const h = m.u32(mt + 0x423f8);
    if (h !== 0) { m.w8(h + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
  }
  // 008cd9e0 (008c3750): the marked player +0x42408 (his +0x8a2 flag moves
  // with it) and the value +0x1ec.
  function setMarked(m, mt, pl, v) {
    const old = m.u32(mt + 0x42408);
    if (old !== 0) m.w8(old + 0x8a2, 0);
    if (pl !== 0) m.w8(pl + 0x8a2, 1);
    m.w32(mt + 0x42408, pl);
    m.w32(mt + 0x1ec, v);
  }
  // 008f43d0 (008e9d10): a player and value into +0x423fc/+0x42400 with the
  // tick in +0x42404; the player's counter +0xb18 goes up.
  function setLastTouch(m, mt, pl, v) {
    m.w32(mt + 0x42404, m.i32(mt + 0xb0));
    m.w32(mt + 0x423fc, pl);
    m.w32(mt + 0x42400, v);
    m.w32(pl + 0xb18, (m.i32(pl + 0xb18) + 1) | 0);
  }
  // 008d2530 (008c7f90): a new possession value restarts the timer +0xe8;
  // the count for tick + 1 in +0x43190[] goes up.
  function notePossession(m, mt, v) {
    if (m.i32(mt + 0x5ed4) !== v) m.w32(mt + 0xe8, m.i32(mt + 0xb0));
    const a = (mt + 0x43190 + 4 * ((m.i32(mt + 0xb0) + 1) | 0)) >>> 0;
    m.w32(a, (m.i32(a) + 1) | 0);
    m.w32(mt + 0x5ed4, v);
  }
  // 008f4480 (008e9dc0): count up the cells of +0x43190[] from a to c inclusive.
  function countRange(m, mt, a, c) {
    let p = (mt + 0x43190 + 4 * a) >>> 0;
    const step = a > c ? -4 : 4;
    let n = (a > c ? (a - c) | 0 : (c - a) | 0) + 1 | 0;
    do {
      m.w32(p, (m.i32(p) + 1) | 0);
      p = (p + step) >>> 0;
      n = (n - 1) | 0;
    } while (n !== 0);
  }
  // 008d21a0 (008c7c50): with the byte +0x41da8 set, was event `kind` (its
  // tick in +0x38b70[]) less than `age` ticks ago?
  function recentEvent(m, mt, kind, age) {
    if (m.u8(mt + 0x41da8) === 0) return 0;
    return b(((m.i32(mt + 0xb0) - age) | 0) < m.i32((mt + 0x38b70 + 4 * i16(kind)) >>> 0));
  }
  // 008d2340 (008c7da0): restart kind code from MATCH+0x6c8 (u8 result).
  function restartCode(m, mt) {
    const v = m.u32(mt + 0x6c8);
    const notHigh = (v & 0x40) ? 0 : 1;
    if (v & 0x10) return (v & 1) ? notHigh : notHigh | 2;
    if (v & 0x20) return (v & 1) ? notHigh | 4 : notHigh | 6;
    if (v & 0x20000) return (v & 4) ? 9 : 10;
    return 8;
  }
  // 008d68c0 (008cc200): may play go on (no restart flag 0x200), or with
  // `check` set, does any of the restart queries hold.
  function restartPending(m, mt, check) {
    const v = m.u32(mt + 0x6c8);
    if ((v & 0x200) === 0) return 1;
    if ((check & 0xff) === 0) return 0;
    if ((v & 0x1400) === 0) {
      const h = m.u32(mt + 0x423f8);
      if (h === 0 || m.i8(h + 0x9c4) >= 0) {
        if (!Y.queryD20(m, mt) && !Y.queryDA0(m, mt) && !Y.queryC40(m, mt) && !Y.queryDF0(m, mt)) return 0;
      }
    }
    return 1;
  }
  // 008d1fa0 (008c7a50): queue an event (at most 5) of kind `kind` with the
  // two people involved (their bytes +0x830 / +0x27 or +0x74), the tick and +0xac.
  function queueEvent(m, mt, kind, a, c) {
    if (m.i8(mt + 0x41e24) >= 5) return 0;
    const at = () => Math.imul(m.i8(mt + 0x41e24), 0x18);
    m.w32((mt + 0x41dbc + at()) >>> 0, 0);
    m.w16((mt + 0x41dac + at()) >>> 0, kind);
    m.w8((mt + 0x41dc0 + at()) >>> 0, 0);
    m.w8((mt + 0x41db8 + at()) >>> 0, c !== 0 ? m.i8(c + 0x830) : -1);
    m.w8((mt + 0x41db9 + at()) >>> 0, a !== 0 ? m.i8(a + 0x27) : (c !== 0 ? m.i8(c + 0x74) : -1));
    m.w32((mt + 0x41db0 + at()) >>> 0, m.i32(mt + 0xb0));
    m.w32((mt + 0x41db4 + at()) >>> 0, m.i32(mt + 0xac));
    m.w8(mt + 0x41e24, m.u8(mt + 0x41e24) + 1);
    return 1;
  }
  // 008d0350 (008c5e00): append (value, two bytes) to the 12-byte records at +0x208.
  function appendRecord(m, mt, v, b1, b2) {
    const at = () => Math.imul(m.i32(mt + 0x200), 12);
    m.w32((mt + 0x208 + at()) >>> 0, v);
    m.w8((mt + 0x20c + at()) >>> 0, b1);
    m.w8((mt + 0x20d + at()) >>> 0, b2);
    m.w32(mt + 0x200, (m.i32(mt + 0x200) + 1) | 0);
  }
  // 008c2520 (008b87f0): append to the 0x18-byte records at +0xf0 (at most 50, count byte +0x59c).
  function appendRecord18(m, o, b1, b2, b3, b4, d1, d2, d3) {
    if (m.i8(o + 0x59c) >= 0x32) return;
    const at = () => Math.imul(m.i8(o + 0x59c), 0x18);
    m.w8((o + 0xf0 + at()) >>> 0, b1);
    m.w8((o + 0xf1 + at()) >>> 0, b2);
    m.w8((o + 0xf2 + at()) >>> 0, b3);
    m.w32((o + 0xf4 + at()) >>> 0, d1);
    m.w8((o + 0xf8 + at()) >>> 0, b4);
    m.w32((o + 0xfc + at()) >>> 0, d2);
    m.w32((o + 0x100 + at()) >>> 0, d3);
    m.w8(o + 0x59c, m.u8(o + 0x59c) + 1);
  }
  // 008d6ce0 (008cc620): add a copy of a MATCH_RELATIONSHIP to the MATCH's
  // array +0x4c (operator new, then the array's add: grow by one, append).
  function addRelationship(m, mt, src) {
    if (src === 0) return 0;
    addRelationshipValues(m, mt, [4, 5, 6, 7].map(k => m.u8(src + k)), m.u32(src + 8), m.u8(src + 0xc),
      m.u32(src + 0x10));
    return 1;
  }
  // The same from the record's values (bytes +4..+7, +8, byte +0xc, +0x10).
  function addRelationshipValues(m, mt, b4, d8, bc, d10) {
    const r = m.malloc(0x14);
    for (let k = 0; k < 0x14; k += 4) m.w32(r + k, 0);
    m.w32(r, VT_RELATIONSHIP);
    for (let k = 4; k < 8; k++) m.w8(r + k, 0xff);
    m.w32(r + 8, -1); m.w8(r + 0xc, 0xff); m.w32(r + 0x10, -1);
    for (let k = 0; k < 4; k++) m.w8(r + 4 + k, b4[k]);
    m.w32(r + 8, d8);
    m.w8(r + 0xc, bc);
    m.w32(r + 0x10, d10);
    const l = mt + 0x4c;
    const n = m.i16(l + 8);
    m.w32(l + 4, m.realloc(m.u32(l + 4), i16(n + 1) * 4));
    m.w32((m.u32(l + 4) + 4 * m.i16(l + 8)) >>> 0, r);
    m.w16(l + 8, m.i16(l + 8) + 1);
  }

  // ---- marking counts ------------------------------------------------------------

  function releaseMark(m, p, off) {
    const id = m.i32(p + off);
    if (id === 0) return false;
    const cell = (match(m, p) + 0x43190 + 4 * id) >>> 0;
    const v = m.i32(cell);
    if (v === 0) m.w32(LOST_MARK, (m.i32(LOST_MARK) + 1) | 0);
    else m.w32(cell, (v - 1) | 0);
    return true;
  }
  // 008f4600 (008e9f40): release both marking slots (+0xb2c, +0xb30).
  function clearMarks(m, p) {
    if (releaseMark(m, p, 0xb2c)) m.w32(p + 0xb2c, 0);
    if (releaseMark(m, p, 0xb30)) m.w32(p + 0xb30, 0);
  }
  // 008f4570 (008e9eb0): release both, then take a and c.
  function setMarks(m, p, a, c) {
    releaseMark(m, p, 0xb2c);
    releaseMark(m, p, 0xb30);
    const take = id => {
      const cell = (match(m, p) + 0x43190 + 4 * id) >>> 0;
      m.w32(cell, (m.i32(cell) + 1) | 0);
    };
    m.w32(p + 0xb2c, a);
    if (a !== 0) take(a);
    m.w32(p + 0xb30, c);
    if (c !== 0) take(c);
  }
  // 008f66f0 (008ec000): drop the link +0x890 (and its back link +0x894),
  // restore the flags +0x882 from +0x898 and +0xaa8 from +0x89c.
  function dropLink(m, p) {
    m.w32(m.u32(p + 0x890) + 0x894, 0);
    const v = m.u32(p + 0x89c);
    m.w32(p + 0x890, 0);
    m.w16(p + 0x882, m.u16(p + 0x898));
    m.w32(p + 0xaa8, v);
  }

  // ---- small arithmetic and tables -------------------------------------------------

  // 009663d0 (0095a0b0): (-4 - v) * 25.
  const minus4x25 = v => Math.imul((-4 - v) | 0, 25);
  // 008d0240 (008c5cf0): a foul kind 0x1fb..0x1ff.
  const severeFoul = v => b(v >= 0x1fb && v <= 0x1ff);
  // 008d0260 (008c5d10): of two foul kinds, the more serious (the second on a tie).
  function foulRank(v) {
    if (v >= 500 && v <= 0x1fa) return 1;
    switch (v) {
      case 0x1fb: return 5;
      case 0x1fc: return 6;
      case 0x1fd: return 4;
      case 0x1fe: return 3;
      case 0x1ff: return 2;
      default: return 0;
    }
  }
  const worseFoul = (a, c) => (foulRank(a) > foulRank(c) ? a : c);
  // 008f5ba0 (008eb4e0) MATCH::foul_type_severity: severity into *out; false for an unknown kind.
  const SEVERITY = { 0x1f5: 0x67, 0x1f6: 0x67, 0x1f7: 0x96, 0x1f8: 0x73, 0x1f9: 0x6b,
    0x1fa: 200, 0x1fb: 400, 0x1fc: 500, 0x1fd: 0x15e, 0x1fe: 0xfa };
  const knownFoul = kind => SEVERITY[kind | 0] !== undefined;
  function foulSeverity(m, kind, out) {
    const v = SEVERITY[kind | 0];
    m.w32(out, v === undefined ? 100 : v);
    return v === undefined ? 0 : 1;
  }
  // 008d1940 (008c73f0): a restart kind that stops play for a set piece.
  const STOPS = new Set([0x6b, 0x7d, 0x7c, 0x6e, 0x77, 0x76, 0x72, 0x70, 0x71, 0x66, 0x67, 0x68, 0x6c, 0x6d, 0x6a, 0x7a]);
  const stopsPlay = (m, mt, v) => b(STOPS.has(v | 0) || (m.u16(mt + 6) >= 0xc9 && v === 0x73) || v === 0x74);
  // 008f5860 (008eb1a0): an action code (its fifth stack argument of ten) in the set below.
  const ACTION_SET = new Set([0x197, 0x198, 0x199, 0x19a, 0x1a0, 0x1a2, 0x1a6, 0x1aa, 0x457, 0x4b2, 0x4b3, 0x4b4,
    0x51b, 0x57a, 0x5df, 0x643, 0x6aa, 0x70e]);
  const actionInSet = v => b(ACTION_SET.has(v | 0));
  // 009662f0 (00959fd0): a + b less 400 (300 from version 0xd1), at most -50.
  function offsetCapped(m, o, a, c) {
    const v = (a + c - (m.u16(o + 6) < 0xd1 ? 400 : 300)) | 0;
    return v > -0x32 ? -0x32 : v;
  }
  // 00966330 (0095a010): half of a plus c plus 100 (150 from 0xd1), kept
  // between min(a / 2, 100) and 300.
  function halfPlusCapped(m, o, a, c) {
    const h = div(a, 2);
    const cap = h <= 100 ? h : 100;
    const v = (h + c + (m.u16(o + 6) < 0xd1 ? 100 : 0x96)) | 0;
    if (v < cap) return h <= 100 ? h : 100;
    return v > 300 ? 300 : v;
  }
  // Round half away from zero to tenths.
  const tenths = v => div(v < 0 ? (v - 5) | 0 : (v !== 0 ? (v + 5) | 0 : 0), 10);
  // 008f9040 (008ee890): the value in RANGE_TABLE for the offset from the person to (x, y).
  function rangeTo(m, p, x, y) {
    const a = tenths((x - m.i32(p + 0x48)) | 0), c = tenths((y - m.i32(p + 0x4c)) | 0);
    return m.i32((RANGE_TABLE + 4 * ((Math.imul(a, 400) + c) | 0)) >>> 0);
  }

  // ---- headings from a person --------------------------------------------------------

  // 008c9930 (008bfa00): the turn from the person's heading to (x, y) (0..180,
  // into *out when given) is within half of `width`.
  function facing(m, p, x, y, width, out) {
    const h = Mv.headingTo(m, p, x, y);
    let d = i16(m.u16(p + 0x50) - h);
    if (d < 0) d = i16(-d);
    if (d > 0xb4) d = i16(0x168 - d);
    if (out !== 0) m.w16(out, d);
    return b(d <= div(i16(width), 2));
  }
  // The signed turn from the heading (+0x50) to h, -180..180 (16 bits).
  function turn(m, p, h) {
    let d = i16(m.u16(p + 0x50) - h);
    if (d < -0xb4) d = i16(d + 0x168);
    else if (d > 0xb4) d = i16(d - 0x168);
    return d;
  }
  // The turn d within the player's view: +0xbd0 either side, the side
  // decided by the two values +0xc4c / +0xc50.
  function inView(m, p, d) {
    const l = m.i32(p + 0xc4c), r = m.i32(p + 0xc50), w = m.i32(p + 0xbd0);
    if (l <= r) {
      if (d > (-w | 0)) return 1;
      if (l < r) return 0;
    }
    return b(d < w);
  }
  // 008f9150 (008ee9a0): can the player see (x, y): always with action flag
  // 0x100 or +0x8af; *side (when given) is 1 when the point is to his right.
  function canSee(m, p, x, y, side) {
    const d = turn(m, p, Mv.headingTo(m, p, x, y));
    const put = v => { if (side !== 0) m.w8(side, v); };
    if ((m.u32(p + 0x9c4) & 0x100) || m.u8(p + 0x8af) !== 0) { put(0); return 1; }
    const l = m.i32(p + 0xc4c), r = m.i32(p + 0xc50), w = m.i32(p + 0xbd0);
    if (l <= r) {
      if (d > (-w | 0)) { put(0); return 1; }
      if (l < r) { put(d < 0 ? 1 : 0); return 0; }
    }
    if (d < w) { put(1); return 1; }
    put(d < 0 ? 1 : 0);
    return 0;
  }
  // 008f9220 (008eea70): is the turn from (person -> a) to (a -> c) within
  // the player's view?
  function viewTurn(m, p, ax, ay, cx, cy) {
    const h1 = P.angleTo(m, m.i32(p + 0x48), m.i32(p + 0x4c), ax, ay);
    const h2 = P.angleTo(m, ax, ay, cx, cy);
    let d = i16(h1 - h2);
    if (d < -0xb4) d = i16(d + 0x168);
    else if (d > 0xb4) d = i16(d - 0x168);
    return inView(m, p, d);
  }
  // 008c6e10 (008bcf50): can the person get the ball to (x, y) by tick t:
  // distance from the ball at his feet plus turning (15 per degree over
  // his +0x60, at most 40) per tick, under 10 (`tight`) or 30.
  function reachable(m, p, x, y, t, tight) {
    const o = (FEET + Math.imul(m.i16(p + 0x50), 0x3c)) >>> 0;
    const d = K.length((x - m.i32(o) - m.i32(p + 0x48)) | 0, (y - m.i32(o + 4) - m.i32(p + 0x4c)) | 0);
    const end = Mv.headingTo(m, p, m.i32(p + 0x80), m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
    const hd = Mv.headingTo(m, p, x, y);
    const mt = match(m, p);
    const a = B.headingDifference(m, m.u16(p + 0x50), hd);
    const c = B.headingDifference(m, hd, end);
    let dt = (t - m.i32(mt + 0xb0)) | 0;
    if (dt <= 1) dt = 1;
    const s = m.i16(p + 0x60) >= 0x28 ? 0x28 : m.i16(p + 0x60);
    const v = div((div(Math.imul((i16(c) + i16(a)) | 0, 0xf), s) + d) | 0, dt);
    return b((tight & 0xff) !== 0 ? v < 10 : v < 0x1e);
  }
  // 008c9a20 (008bfaf0): distance from (x, y) to where the ball is at the
  // person's feet at tick t.
  function ballDistanceAt(m, p, x, y, t) {
    const v = Mv.positionValues(m, p, t);
    const o = (FEET + Math.imul(i16(v.h), 0x3c)) >>> 0;
    return K.length((x - m.i32(o) - v.x) | 0, (y - m.i32(o + 4) - v.y) | 0);
  }

  // ---- other MATCH_PLAYER helpers ------------------------------------------------------

  // 008f5b50 (008eb490): ticks left until +0x9c8 (0 when not pending or the byte +0x9cc is set).
  function ticksUntil(m, p) {
    const t = now(m, p);
    if (m.i32(p + 0x9c8) > ((t + 1) | 0) && m.u8(p + 0x9cc) === 0) return (m.i32(p + 0x9c8) - t - 1) | 0;
    return 0;
  }
  // 008f90f0 (008ee940): paceA plus half of +0xbec and +0xbd0 less 45 when
  // that is not positive (the original's branch-free clamp keeps the value
  // only when it is <= 0: a penalty, never a bonus).
  function paceBonus(m, p) {
    const d = (div(m.i32(p + 0xbec), 2) + div(m.i32(p + 0xbd0), 2) - 0x2d) | 0;
    const v = d > 0 ? 0 : d;
    return (Mv.paceA(m, p) + v) | 0;
  }
  // 008f5c90 (008eb5d0): scale +0xbcc by pct, not below a floor from +0xc48
  // (by engine version); with the info flag +0x19 a draw below +0xc40 may
  // cap it at its old value (at least 50); at most 100.
  function scaleBcc(m, p, pct) {
    const old = m.i32(p + 0xbcc);
    let v = div(Math.imul(old, pct), 100);
    m.w32(p + 0xbcc, v);
    let f;
    const k = m.i32(p + 0xc48);
    if (m.u16(match(m, p) + 6) >= 0xdd) f = k < 5 ? Math.imul((10 - k) | 0, 10) : (0x41 - Math.imul(k, 3)) | 0;
    else f = Math.imul((0x19 - k) | 0, 2);
    if (!(v > f)) v = f;
    m.w32(p + 0xbcc, v);
    if (m.u8(m.u32(p + 0xc60) + 0x19) !== 0 && R.randLogged(m, p, m.i32(p + 0xc40)) !== 0) {
      const cap = old >= 0x32 ? old : 0x32;
      if (m.i32(p + 0xbcc) > cap) m.w32(p + 0xbcc, cap);
    }
    if (m.i32(p + 0xbcc) > 100) m.w32(p + 0xbcc, 100);
  }
  // 008f5d60 (008eb670): a draw against +0xbcc for event kind 2..7; 8 times
  // the chance against the player at +0x998.
  function bccTest(m, p, kind, other) {
    let base = (other !== 0 && other === m.u32(p + 0x998)) ? 8 : 1;
    const bcc = () => m.i32(p + 0xbcc);
    const big = (min, k) => {
      if (bcc() <= min) return null;
      const v = Math.imul(m.i32(match(m, p) + 0xa0d98), k);
      return div(v, Math.imul(bcc(), bcc()));
    };
    let r;
    switch ((kind - 2) | 0) {
      case 0: r = R.randLogged(m, p, (0x6e - bcc()) | 0); base += 10; break;
      case 1: r = R.randLogged(m, p, (0x6e - bcc()) | 0); break;
      case 2: case 3: case 4: case 5: {
        const [min, k] = [[0x2d, 2000000], [0x3c, 10000000], [0x4b, 20000000], [0x5f, 40000000]][kind - 4];
        const v = big(min, k);
        if (v === null) return 0;
        r = R.randLogged(m, p, v);
        break;
      }
      default: return 0;
    }
    return b(r < base);
  }
  // 008f6930 (008ec240): after a foul of kind +0x8cc, a chance (against
  // MATCH+0xa0d94, from 0xdb plus 3 times +0xc00, and MATCH+0x64) of an
  // injury; returns its size (0 = none).
  function foulInjury(m, p) {
    const mt = match(m, p);
    let k = m.i32(mt + 0xa0d94);
    if (m.u16(mt + 6) >= 0xdb) k = (k + Math.imul(m.i32(p + 0xc00), 3)) | 0;
    const m64 = () => m.i32(match(m, p) + 0x64);
    const r = n => R.randLogged(m, p, n);
    const test = (n, then) => (r(n) === 0 ? r(then) : 0);
    switch (m.i32(p + 0x8cc)) {
      case 900: return test((div(1000, k) - m64()) | 0, 0xc);
      case 0x385: { const h = div(m64(), 2); return test((div(2000, k) - h) | 0, 10); }
      case 0x386: return test((div(0x5dc, k) - m64()) | 0, 10);
      case 0x2be: return test(div(0x9c4, k), 5);
      case 0x1f5: return test((div(10000, k) - m64()) | 0, 2);
      case 0x1f6: { const h = div(m64(), 2); return test((div(1000, k) - h) | 0, 4); }
      case 0x1f7: return r(3) !== 0 ? r(0x14) : 0;
      case 0x1f8: return test((div(800, k) - m64()) | 0, 10);
      case 0x1f9: { const h = div(m64(), 2); return test((div(2000, k) - h) | 0, 5); }
      case 0x1fa: return test(div(2000, k), 10);
      case 0x1fd: return test(div(5000, k), 10);
      default: return 0;
    }
  }
  // 008f6760 (008ec070): can a player in zone `zone` (1..11) take part in
  // the set piece of kind a (b the second kind when a is -1).
  function zoneAllowed(m, p, a, c, zone) {
    const z = i8(zone);
    if ((m.u8(p + 0x882) & 1) === 0 && z === 7) return 0;
    if (z === 0xc || z === 0 || z === -1) return 0;
    const any = (...v) => b(v.includes(z));
    const s6to11 = () => any(6, 7, 8, 9, 10, 11);
    if (a === -1) {
      if (c === -1) return 1;
      return 1;
    }
    if (a === 0) return b(!(z === 0xb || z === 2 || z === 1 || z === 9));
    if (a > 0x2be) {
      if (a === 900) return any(1, 2, 3, 4, 5, 6, 7, 8, 9);
      if (a === 0x385) return any(1, 2, 3, 6);
      if (a === 0x386) return any(6, 7, 8, 9, 10);
      return 1;
    }
    if (a === 0x2be) return s6to11();
    switch (a) {
      case 0x1f6: return s6to11();
      case 0x1f7: return any(1, 2, 3);
      case 0x1f8: return any(1, 2, 3, 4, 5, 6, 8, 9);
      case 0x1f9: return any(6, 7, 8, 9, 10);
      case 0x1fa: case 0x1fb: case 0x1fc: return b(z === 0xb);
      case 0x1fd: return any(2, 3);
      default: return 1;
    }
  }
  // 00908510 (008fda10): a shot-stopping figure from +0xbc8 / +0xbcc
  // (one of two formulas, by whether `other` is the player at +0x998), with
  // the draws that also move +0xbc8; scaled by MATCH+0xa0f48.
  function stopFigure(m, p, other) {
    let v;
    if (other !== 0 && other === m.u32(p + 0x998)) {
      const r = R.randLogged(m, p, m.i32(p + 0xbc8));
      v = div(Math.imul(Math.imul((r + 5) | 0, (m.i32(p + 0xbcc) + 0x4b) | 0), 0x19), 1000);
    } else {
      const r = R.randLogged(m, p, m.i32(p + 0xbc8));
      v = div((div(Math.imul(r, (m.i32(p + 0xbcc) + 0x4b) | 0), 100) + 5) | 0, 2);
    }
    if (m.u8(m.u32(p + 0xc60) + 0x19) !== 0 && R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0) !== 0) {
      return R.randLogged(m, p, ftol(v * f64(m, match(m, p) + 0xa0f48)));
    }
    const r2 = R.randLogged(m, p, (div(m.i32(p + 0xbcc), 10) + 10) | 0);
    m.w32(p + 0xbc8, (m.i32(p + 0xbc8) + r2) | 0);
    const d = B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80),
      m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78));
    const r3 = R.randLogged(m, p, 0x14);
    if (d > Math.imul((r3 + 0x1e) | 0, 10)) {
      m.w32(p + 0xbc8, (m.i32(p + 0xbc8) + R.randLogged(m, p, 5)) | 0);
    }
    const x = v * f64(m, match(m, p) + 0xa0f48);
    return ftol(x + x);
  }
  // 00905e40 (008fb460): morale change v: the running sum +0xa8c (a big
  // gain is limited), the info byte +0x22 (1..10), team and player sums,
  // and for |v| > 10 a draw against the manager's +0x8d8 that may move the
  // byte +0x818 (1..20), +0xb3c and +0xb88; then the cached attributes.
  function moraleChange(m, p, v) {
    const s = (m.i32(p + 0xa8c) + v) | 0;
    m.w32(p + 0xa8c, s);
    if (v >= 0x1f4) {
      const lim = (div(Math.imul(v, 2), 3) + 0x1a5e) | 0;
      const hi = (s + 0x5dc) | 0;
      const lo = hi < lim ? hi : lim;
      m.w32(p + 0xa8c, s > lo ? s : (hi < lim ? hi : lim));
    }
    let k = div((m.i32(p + 0xa8c) + 0x1f4) | 0, 1000);
    k = k < 1 ? 1 : (k > 10 ? 10 : k);
    m.w8(m.u32(p + 0xc60) + 0x22, k);
    const team = m.u32(p + 0x6c);
    m.w32(team + 0x580, (m.i32(team + 0x580) + v) | 0);
    m.w32(p + 0x938, (m.i32(p + 0x938) + v) | 0);
    const mgr = () => m.u32(m.u32(p + 0x6c) + 0x444);
    const settle = c => {
      const cc = i8(c) < 1 ? 1 : (i8(c) > 0x14 ? 0x14 : i8(c));
      m.w8(p + 0x818, cc);
      const w = Math.imul((10 - cc) | 0, 10);
      m.w32(p + 0xb3c, w);
      m.w32(p + 0xb3c, P.spreadByExperience(m, p, w));
    };
    if (v > 10) {
      const r = R.randLogged(m, p, (m.i32(mgr() + 0x8d8) + 0x2710) | 0);
      if (!(Math.imul(v, 2) > r)) return;
      const d = R.randLogged(m, p, div(v, 100));
      const c = (m.u8(p + 0x818) + ((d + 1) & 0xff)) & 0xff;
      m.w8(p + 0x818, c);
      settle(c);
      if (m.i32(p + 0xb88) <= 0) { Q.refreshCachedAttributes(m, p, 0); return; }
      const e = R.randLogged(m, p, div(v, 10));
      const x = (m.i32(p + 0xb88) - e) | 0;
      m.w32(p + 0xb88, x);
      m.w32(p + 0xb88, x < 0 ? 0 : x);
    } else if (v < -10) {
      const r = R.randLogged(m, p, (m.i32(mgr() + 0x8d8) - 0x2710) | 0);
      if (!(Math.imul(v, 2) < r)) return;
      const d = R.randLogged(m, p, div(v, -100));
      const c = (m.u8(p + 0x818) + ((-1 - d) & 0xff)) & 0xff;
      m.w8(p + 0x818, c);
      settle(c);
      if (m.i32(p + 0xb88) <= 0) { Q.refreshCachedAttributes(m, p, 0); return; }
      const e = R.randLogged(m, p, div(v, -10));
      const x = (m.i32(p + 0xb88) + e) | 0;
      m.w32(p + 0xb88, x);
      m.w32(p + 0xb88, x > 100 ? 100 : x);
    } else {
      return;
    }
    Q.refreshCachedAttributes(m, p, 0);
  }
  // 00967420 (0095afe0): the marking target by restart kind MATCH+0x5ec4:
  // +0x8ac in kinds 1, 9, 10; for kind 4 (with a team at +0x5ec0) +0x8bc or
  // +0x8c0 by which side of the ball (+0x6e0) the person's goal centre is;
  // else +0x8b4.
  function restartTarget(m, p) {
    const mt = match(m, p);
    switch (m.i32(mt + 0x5ec4)) {
      case 1: case 9: case 10: return m.u32(p + 0x8ac);
      case 4: {
        const t = m.u32(mt + 0x5ec0);
        if (t === 0) break;
        const mt2 = match(m, p);
        if (m.u32(mt2 + 0x5ec0) === m.u32(mt2 + 0x5ebc) && m.i32(mt + 0x6e0) < m.i32(p + 0x80)) return m.u32(p + 0x8bc);
        let other = m.u32(mt + 0x88);
        if (m.u32(mt + 0x5ebc) === other) other = m.u32(mt + 0x8c);
        if (t !== other || m.i32(mt + 0x6e0) <= m.i32(p + 0x80)) return m.u32(p + 0x8c0);
        return m.u32(p + 0x8bc);
      }
      default: break;
    }
    return m.u32(p + 0x8b4);
  }
  // 009092d0 (008fe770): is no opponent (but `skip`, nor one flagged with
  // bit 0 of +0x882) closer to his own goal, counting his run to the
  // player against the pressure, by `margin`?
  function noOpponentAhead(m, p, margin, skip) {
    const d0 = B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
    const team = m.u32(p + 0x70);
    const end = (team + 0x534 + 4 * m.i32(team + 0x568)) >>> 0;
    for (let a = (team + 0x534) >>> 0; a < end; a = (a + 4) >>> 0) {
      const q = m.u32(a);
      if (q === skip || (m.u8(q + 0x882) & 1) !== 0) continue;
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      const pr = m.i32(p + 0x8b0);
      const dq = Mv.distanceTo(m, q, m.i32(p + 0x48), m.i32(p + 0x4c), 0);
      const k = div(dq, (div(pr, 5) + 3) | 0);
      const e = B.distanceBetween(m.i32(q + 0x48), m.i32(q + 0x4c), m.i32(q + 0x80), m.u8(q + 0x5b) !== 0 ? 0 : m.i32(q + 0x78));
      if (((e + k) | 0) < ((d0 - margin) | 0)) return 0;
    }
    return 1;
  }
  // 008f8d60 (008ee5b0): put the person at (or part way to) the restart
  // spot MATCH+0x6d0/+0x6d4 and restart his history at the tick: mode 1 the
  // spot less the ball-at-feet offset, 2 halfway, 3 a third of the way.
  function moveToSpot(m, p, mode) {
    const mt = match(m, p);
    const t = m.i32(mt + 0xb0);
    m.w32(p + 0x34, t);
    m.w32(p + 0x24, t);
    const md = i8(mode);
    const setX = x => { m.w32(p + 0x38, x); m.w32(p + 0x48, x); m.w32(m.u32(p + 0x14), x); };
    let y;
    if (md === 1) {
      setX((m.i32(mt + 0x6d0) - m.i32((FEET + Math.imul(m.i16(p + 0x50), 0x3c)) >>> 0)) | 0);
      y = (m.i32(match(m, p) + 0x6d4) - m.i32((FEET + 4 + Math.imul(m.i16(p + 0x50), 0x3c)) >>> 0)) | 0;
    } else if (md === 2) {
      setX((div(m.i32(p + 0x48), 2) + div(m.i32(mt + 0x6d0), 2)) | 0);
      y = (div(m.i32(p + 0x4c), 2) + div(m.i32(match(m, p) + 0x6d4), 2)) | 0;
    } else if (md === 3) {
      const sx = m.i32(mt + 0x6d0);
      setX((div(m.i32(p + 0x48) << 1, 3) + div(sx, 3)) | 0);
      y = (div(m.i32(p + 0x4c) << 1, 3) + div(m.i32(match(m, p) + 0x6d4), 3)) | 0;
    } else {
      setX(m.i32(mt + 0x6d0));
      y = m.i32(match(m, p) + 0x6d4);
    }
    m.w32(p + 0x4c, y);
    m.w32(p + 0x3c, y);
    m.w32(m.u32(p + 0x14) + 4, y);
    const h = m.u16(p + 0x50);
    m.w16(p + 0x42, h);
    m.w16(m.u32(p + 0x14) + 0x10, h);
    m.w32(m.u32(p + 0x14) + 0xc, m.u32(p + 0x54));
  }
  // 008f7320 (008ecc60): keep the person in the zone grid (MATCH+0x6f0,
  // 12 x 18 cells of 0x68 bytes: per side 11 slots and a count byte at
  // +0x58): cell from his position over the cell size MATCH+0x6e8/+0x6ec.
  function updateZone(m, p) {
    const mt = match(m, p);
    let cx = i8(div(m.i32(p + 0x48), m.i32(mt + 0x6e8)));
    let cy = i8(div(m.i32(p + 0x4c), m.i32(mt + 0x6ec)));
    cx = cx < 0 ? 0 : (cx > 0xb ? 0xb : cx);
    cy = cy < 0 ? 0 : (cy > 0x11 ? 0x11 : cy);
    if (m.i8(p + 0x8aa) === cx && m.i8(p + 0x8ab) === cy) return;
    const cell = (x, y) => (mt + 0x6f0 + Math.imul((y + Math.imul(x, 0x12)) | 0, 0x68)) >>> 0;
    const nw = cell(cx, cy);
    if (m.i8(p + 0x8ac) > -1) {
      const old = cell(m.i8(p + 0x8aa), m.i8(p + 0x8ab));
      const side = m.i8(p + 0x74);
      const cnt = m.i8((side + old + 0x58) >>> 0);
      const slot = m.i8(p + 0x8ac);
      const s11 = Math.imul(side, 0xb);
      m.w32((old + 4 * ((slot + s11) | 0)) >>> 0, m.u32((old + 4 * ((cnt + s11) | 0) - 4) >>> 0));
      const ca = (m.i8(p + 0x74) + old + 0x58) >>> 0;
      m.w8(ca, m.u8(ca) - 1);
      const sl = m.i8(p + 0x8ac);
      const moved = m.u32((old + 4 * ((Math.imul(m.i8(p + 0x74), 0xb) + sl) | 0)) >>> 0);
      if (moved !== 0) m.w8(moved + 0x8ac, sl);
    }
    const na = (m.i8(p + 0x74) + nw + 0x58) >>> 0;
    m.w8(p + 0x8ac, m.u8(na));
    m.w8(na, m.u8(na) + 1);
    m.w32((nw + 4 * ((Math.imul(m.i8(p + 0x74), 0xb) + m.i8(p + 0x8ac)) | 0)) >>> 0, p);
    m.w8(p + 0x8aa, cx);
    m.w8(p + 0x8ab, cy);
  }
  // 008f9410 (008eec60): count one more contact with `other` (by his id
  // byte +0x830 in +0x9d4[]) and order the squad copy +0xa30 (filled from
  // the team list +0x4cc the first time) by those counts, the player
  // himself last.
  function rankContacts(m, p, other) {
    const cnt = q => m.i32((p + 0x9d4 + 4 * m.i8(q + 0x830)) >>> 0);
    if (other !== 0) {
      const a = (p + 0x9d4 + 4 * m.i8(other + 0x830)) >>> 0;
      m.w32(a, (m.i32(a) + 1) | 0);
    }
    const list = p + 0xa30;
    const n = () => m.i8(m.u32(p + 0x6c) + 0x564);
    if (m.u32(list) === 0 && n() > 0) {
      let i = 0;
      do {
        m.w32(list + 4 * i, m.u32(m.u32(p + 0x6c) + 0x4cc + 4 * i));
        i++;
      } while (i < n());
    }
    if (n() - 1 > 0) {
      let i = 1;
      let s = list;
      do {
        if (i < n()) {
          let j = i, e = s + 4;
          do {
            const x = m.u32(s);
            if (x === p || cnt(x) < cnt(m.u32(e))) {
              m.w32(s, m.u32(e));
              m.w32(e, x);
            }
            j++;
            e += 4;
          } while (j < n());
        }
        s += 4;
        i++;
      } while (i - 1 < n() - 1);
    }
  }
  // 008d2500 (008c7f60): the MATCH's minute: the byte +0x6b4 when +8 is
  // set, else the tick +0xac scaled to minutes (u8 result).
  function minuteByte(m, mt) {
    if (m.u8(mt + 8) !== 0) return m.u8(mt + 0x6b4);
    return ftol(m.i32(mt + 0xac) * f64(m, mt + 0xa0f48) * f64(m, ONE_OVER_480) + f64(m, HALF_A)) & 0xff;
  }
  // 008d0420 (008c5ed0): minutes left (or played with `elapsed`): with +8
  // the difference +0x6b8 - +0x6b4; else from the ticks +0xa0/+0xb0/+0xb4
  // by the period flags in +0x6c8.
  function minutesLeft(m, mt, elapsed) {
    if (m.u8(mt + 8) !== 0) return (m.i32(mt + 0x6b8) - m.i32(mt + 0x6b4)) | 0;
    const f = m.u32(mt + 0x6c8);
    const ticks = () => {
      const v = (elapsed & 0xff) !== 0
        ? (m.i32(mt + 0xb4) - m.i32(mt + 0xb0) + m.i32(mt + 0xa0)) | 0
        : (m.i32(mt + 0xa0) - m.i32(mt + 0xb0)) | 0;
      return max0(v);
    };
    const scale = v => v * f64(m, mt + 0xa0f48) * f64(m, ONE_OVER_480);
    if ((f & 0x20) === 0 && (f & 0x40) !== 0) return ftol(scale(ticks()) + f64(m, HALF_B));
    if ((f & 0x20) !== 0 && (f & 0x40) !== 0) {
      const t = ticks();
      const add = (m.u8(mt + 0x38) & 0x80) ? 5 : 15;
      return ftol(add + scale(t));
    }
    return ftol(scale(ticks()));
  }

  // 00958390 (0094c130) MATCH_BALL::set_coords_to_ball_player: the ball at
  // `person` (or at the ball holder's feet when 0) at tick t, flight state
  // reset.
  function setCoordsToBallPlayer(m, ball, t, person) {
    let x, y;
    if (person !== 0) {
      x = m.i32(person + 0x48);
      m.w32(ball + 0x58, x);
      y = m.i32(person + 0x4c);
    } else {
      const mt = m.u32(ball + 0x54);
      if (m.u32(mt + 0x423f8) === 0) {
        if (m.hooks.error) m.hooks.error('MATCH_BALL::set_coords_to_ball_player() - No ball player');
        return;
      }
      const v = Mv.positionValues(m, m.u32(mt + 0x423f8), m.i32(mt + 0xb0));
      const mt2 = m.u32(ball + 0x54);
      const hd = m.i16(m.u32(mt2 + 0x423f8) + 0x50);
      [x, y] = Mv.ballAtFeetValues(m, mt2, v.x, v.y, hd, 1);
      m.w32(ball + 0x58, x);
    }
    m.w32(ball + 0x60, t);
    m.w8(ball + 0x3f06, 0);
    m.w32(ball + 0x3ef0, 0);
    m.w16(ball + 0x3eec, 0);
    m.w32(ball + 0x64, 0);
    m.w32(ball + 0x3f10, -1);
    m.w32(ball + 0x3f0c, -1);
    m.w32(ball + 0x3ef4, -1000);
    m.w32(ball + 0x5c, y);
    const t2 = m.i32(m.u32(ball + 0x54) + 0xb0);
    m.w32(ball + 8, t2);
    m.w32(ball + 0xc, t2);
    m.w32(ball + 4, t2);
  }
  // 008f5960 (008eb2a0): copy a MATCH_BALL's state (all but the vftable and
  // the two bytes at +0x3eee).
  function copyBall(m, dst, src) {
    const run = (from, to) => { for (let o = from; o < to; o += 4) m.w32(dst + o, m.u32(src + o)); };
    run(4, 0x3ee8);
    m.w16(dst + 0x3ee8, m.u16(src + 0x3ee8));
    m.w8(dst + 0x3eea, m.u8(src + 0x3eea));
    m.w8(dst + 0x3eeb, m.u8(src + 0x3eeb));
    m.w16(dst + 0x3eec, m.u16(src + 0x3eec));
    run(0x3ef0, 0x3f04);
    m.w16(dst + 0x3f04, m.u16(src + 0x3f04));
    m.w8(dst + 0x3f06, m.u8(src + 0x3f06));
    m.w8(dst + 0x3f07, m.u8(src + 0x3f07));
    run(0x3f08, 0x3f24);
  }

  const api = {
    roll, rollBa0, rollBac, keyLow, keyLower, randBetween,
    flag882Any, flagWithLine, flag882Wide, flag882Low, flag882High, instruction, managerInstruction,
    closingDistance, winningBall, pressureField,
    shortOf84, pastOf84, nearOwnEnd, nearFarEnd, farBox, ownEndWide, farCorner,
    outsideMiddleThird, wideAttacking, wideDefending, toGoal,
    teamPerson, teamList, clearTeamSum, addTeamSum, addTeam598, manDifference, nearTeam52c,
    sidePlayer, isMatch42424, resetRestart, setRestart, stampRestart, setFlag200, clearHolder, setMarked,
    setLastTouch, notePossession, countRange, recentEvent, restartCode, restartPending, queueEvent,
    appendRecord, appendRecord18, addRelationship, addRelationshipValues, clearMarks, setMarks, dropLink,
    minus4x25, severeFoul, worseFoul, foulSeverity, knownFoul, stopsPlay, actionInSet, offsetCapped, halfPlusCapped,
    tenths, rangeTo,
    facing, turn, inView, canSee, viewTurn, reachable, ballDistanceAt,
    ticksUntil, paceBonus, scaleBcc, bccTest, foulInjury, zoneAllowed, stopFigure, moraleChange,
    restartTarget, noOpponentAhead, moveToSpot, updateZone, rankContacts, minuteByte, minutesLeft,
    setCoordsToBallPlayer, copyBall, f64, logged, matchRandom,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMActCommon = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
