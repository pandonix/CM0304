// Phase P3, stream PM1: the post-match step of a played match, ported from
// cm0304.exe 4.1.5 (tools/match-oracle/groups_pm1.py compares it with the
// original function by function). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets where known.
//
// After the driver returns, the game's post-match step (0061a120, called by
// play_fixture 0061a7e0) runs one MATCH method (008ddb30, here afterMatch)
// and then files the statistics record with MATCH_STATS_MANAGER::add_match
// (007e04a0), which gives it its archive id. afterMatch is engine code and
// is ported whole; add_match is game-world code (archive category from the
// human managers and the competition, ring buffers of the manager, the
// .pkm writer): only what it writes into MATCH_STATS is ported here
// (fileArchiveId), the id itself is the world's input.
//
// What afterMatch writes:
//   per player who played (008fc320, playerAfterMatch): his morale byte
//     +0x818 and, in his match record (+0xc60), the morale +0x1e, three new
//     reputations +0x24 / +0x26 / +0x28 and flags +0x2c; logged draws on
//     the match RANDOM; relationship records appended to MATCH +0x4c;
//   per team, with the minutes-weighted average of the players' match
//     ratings: the manager's three reputations into his team record
//     (manager +0xd6c, +0xc0 / +0xc2 / +0xc4; 009675a0, managerAfterMatch)
//     and the team's reputation (team +0x628, +0xc6; 009639e0,
//     teamAfterMatch);
//   three scratch globals (0x00dbf118, 0x00dbf11c, 0x00ea5a8c) the original
//     leaves values in.
//
// Fields read beyond those named in the other outer-*.js files:
//   MATCH +0x18 the competition (null: a friendly), +0x20 a nation's uid,
//     +0x34 the competition kind, +0x3d a byte, +0x3e the competition's
//     weight (u16 +0x60 copied at the build), +0x40 a divisor, +0x44 the
//     competition class, +0x94 a byte, +0x4240c / +0x4267c two players the
//     match singles out (the winning goal's scorer, the provider).
//   MATCH_PLAYER +0x806 / +0x808 / +0x80a the three reputations, +0x80e the
//     ability the reputations are bounded by, +0x818 / +0x819 morale now /
//     before, +0x833 a byte (1..5 scale the club reputation bonus), +0x848
//     games played, +0x860 a short, +0x37c / +0x380 two nation uids,
//     +0x358 / +0x368 two ints, +0x384 his age (the youth bonus), +0x774 a
//     byte, +0xa8c his running match rating, +0xaa2 / +0xaa3 "great goal"
//     bytes, +0xb60 / +0xb98 / +0xbc8 / +0xbcc / +0x868 counters and flags.
//   MATCH_PLAYER_STATS +0xe / +0x10 / +0x11 / +0x14 / +0x16 / +0x19 / +0x1a
//     / +0x1b / +0x1c counters, +0x1d / +0x1f / +0x21 the minutes he was
//     taken off / came on / was sent off, +0x22 his match rating byte.
//   MATCH_TEAM +0x24 its reputation, +0x26 the away byte used here (+20 for
//     the home side's rating, -10 for the other), +0x2c a byte, +0x41c..
//     +0x428 four morale ints, +0x440 its id, +0x564 the count of the list
//     +0x4cc that afterMatch walks, +0x630 / +0x634 a byte and a uid.
//   MATCH_MANAGER +0x7d8 / +0x7da / +0x7dc three reputations, +0x7e4 /
//     +0x7e6 two more, +0x8cc / +0x8d0 two expected goal margins, +0x878
//     flags, +0xd6c his team record.
//
// One call leaves the original's code for the game database: 009675a0
// asks the competition's nation record (competition +0x4c) for its uid
// (vtable slot 2). The port asks m.recordUid(record), which the world
// provides (a match replayed from a save: the stand-in record's uid at +4;
// see tools/match-oracle/postmatch_check.js); without it the call throws.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Q = node ? require('./cached.js') : root.CMCached;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const PW = node ? require('./crt-pow.js') : root.CMCrtPow;

  const { div, i8, i16 } = C;
  const mul = Math.imul;
  const SCRATCH_A = 0x00dbf118;
  const SCRATCH_B = 0x00dbf11c;
  const SCRATCH_GAP = 0x00ea5a8c;
  const THREE = 0x00adb608;       // the double 3.0
  const HALF = 0x00ab5ec8;        // the double 0.5

  const rnd = (m, p, n) => R.randLogged(m, p, n | 0);
  const max = (a, b) => (a > b ? a : b);
  const min = (a, b) => (a < b ? a : b);
  const clamp100 = v => (v < 0 ? 0 : (v > 100 ? 100 : v));

  // 007761c0 (0076ee60?): competition kinds counted as cups here.
  const CUP_KINDS = new Set([0x6a, 0x6b, 0x49, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34,
    0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b,
    0x8a, 0x8b, 0x8c, 0x8d]);
  const cupKind = k => (CUP_KINDS.has(k | 0) ? 1 : 0);

  // The database record's uid (its vtable slot 2), served by the world.
  function recordUid(m, rec) {
    if (typeof m.recordUid !== 'function') throw new Error('database record uid (vtable slot 2) asked; the world serves none');
    return m.recordUid(rec) | 0;
  }

  // A reputation as the step's divisor uses it: rep / 1000 + 16, at least lo.
  const repSteps = (rep, lo) => max((div(rep, 1000) + 16) | 0, lo);

  // The draw pair of the relationship blocks: a logged draw below `limit`
  // against one below `n`; when the second is higher, a third draw below
  // it (0..100) is returned, else null. The scratch globals keep the
  // values as the original leaves them.
  function drawPair(m, p, limit, n) {
    const a = rnd(m, p, limit);
    m.w32(SCRATCH_A, a);
    const b = rnd(m, p, n);
    m.w32(SCRATCH_B, b);
    if (!(b > a)) return null;
    const d = rnd(m, p, clamp100(b));
    m.w32(SCRATCH_B, d);
    return d;
  }

  // 00963fa0: MATCH_TEAM: with a logged draw below the byte n on the match
  // RANDOM, record a relationship (bytes a, c, the draw, e; d; kind 1; the
  // team's id +0x440) in the MATCH's list.
  function teamRelate(m, team, a, c, n, d, e) {
    const mt = m.u32(team + 0x62c);
    const r = A.matchRandom(m, mt, i8(n));
    if ((r & 0xff) === 0) return;
    A.addRelationshipValues(m, mt, [a & 0xff, c & 0xff, r & 0xff, e & 0xff], d, 1, m.u32(team + 0x440));
  }

  // The base limit of the relationship draws: 250000, 50000 when MATCH
  // +0x94 is set, else scaled down by the team byte +0x2c (50..150 of 150).
  function relationLimit(m, mt, team) {
    if (m.u8(mt + 0x94) !== 0) return 50000;
    const c = m.i8(team + 0x2c);
    if (c === 0) return 250000;
    let v = (0x96 - c) | 0;
    v = v < 0x32 ? 0x32 : (v > 0x96 ? 0x96 : v);
    return div(mul(v, 250000), 0x96);
  }

  // Does the team run its relationship draws: ahead, or not behind and its
  // margin beats the manager's expected one (+0x8d0) by more than two.
  function relationsDue(m, team, opp, mgr) {
    if (Q.teamCompare(m, team, 0, true)) return true;
    if (Q.teamCompare(m, team, 0, false)) return false;
    const g = (m.i8(team + 0x4ac) - m.i8(opp + 0x4ac) - m.i8(opp + 4) + m.i8(team + 4)) | 0;
    return (m.i32(mgr + 0x8d0) + 2) < g;
  }

  // 008fc320 (008f1c60?): MATCH_PLAYER: morale, reputations and flags of a
  // player after the match.
  function playerAfterMatch(m, p) {
    const mt = m.u32(p + 0x68);
    let L = 1;
    let rating = m.i32(p + 0xa8c);
    let fA = 1, fB = 1, fC = 1;
    let b12 = 0;
    if (m.u32(mt + 0x18) === 0) L = 5;
    else if (m.i32(mt + 0x44) !== 3) {
      if (m.u8(mt + 0x3d) !== 0) {
        L = (div(m.i16(m.u32(p + 0x70) + 0x24), 1000) + div(m.i16(mt + 0x3e), 2)) | 0;
        if (L > 0x14) L = 0x14;
      } else if (m.i32(mt + 0x44) === 1 && m.i16(mt + 0x3e) <= 0xf) {
        L = 0xf;
      } else {
        L = m.i16(mt + 0x3e);
        if (L > 0x14) L = 0x14;
      }
    }
    // the running rating, raised for a great goal, then marked down for
    // what the record holds
    const aa2 = m.u8(p + 0xaa2), aa3 = () => m.u8(p + 0xaa3);  // +0xaa3 is read only when +0xaa2 is clear
    let adjust;
    if (aa2 !== 0) { if (rating <= 10000) rating = 10000; adjust = true; }
    else if (aa3() !== 0) { if (rating <= 8000) rating = 8000; adjust = true; }
    else adjust = rating >= 8000;
    if (adjust) {
      const st = m.u32(p + 0xc60);
      if (m.u8(st + 0xe) === 0) rating = (rating - 500) | 0;
      if (m.u8(st + 0x14) === 0) rating = (rating - 250) | 0;
      if (m.u8(st + 0x10) !== m.u8(st + 0x11)) rating = (rating - 250) | 0;
      if (m.u8(st + 0x1a) !== 0) rating = (rating - 500) | 0;
    }
    const dA = (repSteps(m.i16(p + 0x808), 0x16) - L) | 0;
    const own = m.u32(p + 0x6c);
    const c630 = m.u8(own + 0x630);
    let dB;
    {
      // read in the original's order, each only when the one before
      // did not decide
      const homeOf = () => {
        const a = m.u32(mt + 0x20), u1 = m.u32(p + 0x37c);
        if (a === u1) return true;
        const u2 = m.u32(p + 0x380);
        if (a === u2) return true;
        const o = m.u32(m.u32(p + 0x70) + 0x634);
        if (o === u1 || o === u2) return true;
        const w = m.u32(own + 0x634);
        return w === u1 || w === u2;
      };
      const foreign = c630 === 0 && m.u32(mt + 0x18) !== 0 && !homeOf();
      if (foreign) {
        dB = div((repSteps(m.i16(p + 0x806), 0x16) - L + 0xca - mul(L, 10)) | 0, 2);
        if (dB <= 4) dB = 4;
      } else {
        b12 = 1;
        dB = (repSteps(m.i16(p + 0x806), 0x16) - L) | 0;
      }
    }
    let dC;
    const oppRep = () => m.i16(m.u32(p + 0x70) + 0x24);
    // the floors of the general cup case: (rep - 4500) * (rating - 7000)
    const cupFloors = () => {
      const prod = mul((oppRep() - 0x1194) | 0, (rating - 7000) | 0);
      const v = div(prod, 1000);
      fA = min(v, 7000);
      fB = b12 ? min(v, 7000) : min(div(prod, 1500), 0x157c);
      fC = min(div(prod, 1500), 0x157c);
    };
    if (c630 !== 0) {
      dC = (repSteps(m.i16(p + 0x80a), 0x15) - L + 1) | 0;
      if (m.i32(mt + 0x44) === 1 && m.i16(mt + 0x3e) >= 0x11 && rating >= 7000 && oppRep() > 0x157c) {
        const k = m.i32(mt + 0x34);
        if (cupKind(k) || k === 0x13 || k === 6) cupFloors();
        else {
          let v = null;
          if (k === 7) v = min(div(mul((oppRep() - 0x1194) | 0, (rating - 6500) | 0), 1000), 0x1d4c);
          else if (k === 8 || k === 9 || k === 0x11) v = min(div(mul((oppRep() - 4000) | 0, (rating - 6500) | 0), 1000), 0x1e46);
          else if (k === 0x12) v = min(div(mul((oppRep() - 4000) | 0, (rating - 6500) | 0), 1000), 8000);
          else if (k === 0x14) v = min(div(mul((oppRep() - 4000) | 0, (rating - 6000) | 0), 1000), 0x2134);
          if (v !== null) fA = fB = fC = v;
        }
      }
    } else if (m.i32(mt + 0x44) === 2 && cupKind(m.i32(mt + 0x34))) {
      dC = (repSteps(m.i16(p + 0x80a), 0x15) - L + 1) | 0;
      if (rating >= 8000 && oppRep() > 0x157c) {
        const prod = mul((oppRep() - 0x157c) | 0, (rating - 8000) | 0);
        fA = div(prod, 1800);
        fB = b12 ? fA : div(prod, 3000);
        fC = div(prod, 3000);
      }
    } else if (m.i32(mt + 0x44) === 2 && [0x11, 0x12, 0x14].includes(m.i32(mt + 0x34))) {
      const v = repSteps(m.i16(p + 0x80a), 0x15);
      L = max(L, m.i16(mt + 0x3e));
      dC = (v - L + 1) | 0;
      if (rating >= 7500 && oppRep() > 0x157c) cupFloors();
    } else dC = (0xcd - mul(L, 10)) | 0;

    // the new reputations before their bounds
    let d = (rating - mul(m.i32(mt + 0x40), 10)) | 0;
    if (d < -1000) {
      m.w32(SCRATCH_GAP, d);
      d = div(mul(d > 0 ? d : -d, d), 1000);
    }
    const k = div(mul(mul((div(L, 2) + 5) | 0, d), 0x32), 1000);
    const r806 = m.i16(p + 0x806), r808 = m.i16(p + 0x808), r80a = m.i16(p + 0x80a);
    let nA = (r808 + k) | 0, nB = (k + r806) | 0, nC = (k + r80a) | 0;
    const m40 = m.i32(mt + 0x40);
    let q = div(mul(mul(rating, L), 0x19), m40);
    if (d < 0) q = div(mul(rating, q), mul(m40, 10));
    if (q > nA) nA = q;
    if (q > nB) nB = q;
    if (q > nC) nC = q;
    nA = div((mul(dA - 1, r808) + nA) | 0, dA);
    nB = div((mul(dB - 1, r806) + nB) | 0, dB);
    nC = div((mul(dC - 1, r80a) + nC) | 0, dC);

    // the morale change and its bounds
    let lo = aa2 !== 0 ? 0 : (aa3() !== 0 ? -5 : -20);
    if (m.u32(mt + 0x4267c) === p || m.u32(mt + 0x4240c) === p) { if (lo <= 0) lo = 0; }
    const r200 = div(m.i32(p + 0xa8c), 200);
    if (lo <= ((r200 - 0x28) | 0)) lo = (r200 - 0x28) | 0;
    let hi = 0x14;
    if (((r200 - 0x14) | 0) >= 0x14) hi = (r200 - 0x14) | 0;
    const now = m.i8(p + 0x818), before = m.i8(p + 0x819);
    if (now > before) hi = (hi + (before - now)) | 0;
    else if (now < before) lo = (lo + (before - now)) | 0;
    lo = lo < -0x14 ? -0x14 : (lo > 10 ? 10 : lo);
    hi = hi < -10 ? -10 : (hi > 0x14 ? 0x14 : hi);
    if (lo >= hi) lo = (hi - 1) | 0;
    const base = r808 > 1000 ? r808 : 1000;
    const gain = (nA - r808) | 0;
    let s = div(mul(gain, 300), base);
    if (s > 0) s = (min(s, gain) + rnd(m, p, 3)) | 0;
    else if (s < 0) {
      s = div(mul(s, 0xf), 10);
      s = (max(s, gain) - rnd(m, p, 3)) | 0;
    }
    {
      const opp = m.u32(p + 0x70);
      const w = o => m.i32(own + o);
      const g = (m.i8(own + 0x4ac) - m.i8(opp + 0x4ac) - m.i8(opp + 4) - m.i32(m.u32(own + 0x444) + 0x8cc) + m.i8(own + 4)) | 0;
      const half424 = () => max(div(w(0x424), 2), w(0x41c));
      if (Q.teamCompare(m, own, 0, false)) {
        s = (s + (-5 - g)) | 0;
        if (g > 0) s = (s - rnd(m, p, half424())) | 0;
        else if (g === 0) s = (s - half424()) | 0;
        else {
          s = (s - max(mul(w(0x41c), 2), w(0x424))) | 0;
          s = (s - rnd(m, p, max(div(w(0x428), 2), w(0x420)))) | 0;
        }
      } else if (Q.teamCompare(m, own, 0, true)) {
        s = (s + g + 5 + max(mul(w(0x420), 2), w(0x428))) | 0;
        if (g > 0) s = (s + max(mul(w(0x41c), 2), w(0x424))) | 0;
        else if (g === 0) s = (s + half424()) | 0;
        else s = (s + rnd(m, p, half424())) | 0;
      } else {
        s = (s + g) | 0;
        if (g > 0) s = (s + rnd(m, p, half424() > 5 ? 5 : half424())) | 0;
        else if (g < 0) s = (s - rnd(m, p, half424() > 5 ? 5 : half424())) | 0;
      }
    }
    if (s < 0) {
      const r = rnd(m, p, (m.i32(p + 0xb98) + 2) | 0);
      s = div(s, (div(r, 4) + 1) | 0);
    } else if (aa2 !== 0) s = (s + 10) | 0;
    else {
      let lim;
      if (aa3() !== 0) { s = (s + 5) | 0; lim = (m.i16(p + 0x860) + 500) | 0; } else lim = m.i16(p + 0x860);
      const a = rnd(m, p, lim);
      m.w32(SCRATCH_B, a);
      const b = rnd(m, p, 1000);
      if (!(a > b)) s = rnd(m, p, s);
    }
    if (s < lo) s = lo;
    else if (s > hi) s = hi;
    let mor = i8(m.i8(p + 0x818) + s);
    m.w8(p + 0x818, mor);
    mor = mor < -0x14 ? -0x14 : (mor > 0x14 ? 0x14 : mor);
    m.w8(p + 0x818, mor);

    // the reputations' bounds: the cap by competition, the ability band,
    // the step from the old value
    const cap = (mul(L, 0x12c) + 0xfa0) | 0;
    const a80e = m.i16(p + 0x80e);
    const capAt = (n, old) => (n >= max(cap, old) ? (cap > old ? cap : old) : n);
    const g808 = (2000 - div(r808, 10)) | 0, g806 = (2000 - div(r806, 10)) | 0, g80a = (2000 - div(r80a, 10)) | 0;
    nA = capAt(nA, r808);
    { const l = mul((a80e - 0x4b) | 0, 0x32), h = mul((a80e + 0x32) | 0, 0x32); if (nA < l) nA = l; else if (nA > h) nA = h; }
    { const l = (r808 - div(mul(g808, 0xfa), 1000)) | 0; if (nA < l) nA = l; else { const h = (r808 + div(mul(g808, 300), 1000)) | 0; if (nA > h) nA = h; } }
    nB = capAt(nB, r806);
    { const l = mul((a80e - 0x4b) | 0, 0x32), h = mul((a80e + 0x32) | 0, 0x32); if (nB < l) nB = l; else if (nB > h) nB = h; }
    { const l = (r806 - div(mul(g806, 0xfa), 1000)) | 0; if (nB < l) nB = l; else { const h = (r806 + div(mul(g806, 0x177), 1000)) | 0; if (nB > h) nB = h; } }
    nC = capAt(nC, r80a);
    { const l = mul((a80e - 0xc8) | 0, 0x32), h = mul((a80e + 0x19) | 0, 0x32); if (nC < l) nC = l; else if (nC > h) nC = h; }
    { const l = (r80a - div(mul(g80a, 500), 1000)) | 0; if (nC < l) nC = l; else { const h = (r80a + div(mul(mul(g80a, L), 100), 1000)) | 0; if (nC > h) nC = h; } }
    // a young player of a club that counts (own +0x630 clear) in a weighty
    // competition: the club's reputation pulls the first one up
    if (c630 === 0 && L > 10) {
      const age = m.i32(p + 0x384);
      const n = ((age > 0x13 ? 0x13 : age) - 9) | 0;
      // 008fd100: _CIpow(n, y), y the double 3.0 at 00adb608. For n < 0
      // (age under 9) msvcr71 takes its negative-base branch (7c34426b): y
      // is an integer, so it runs the same x87 steps on |n| and, y being
      // odd, flips the sign (7c34411f). Real PC (D5): -(|n| ** 3).
      const y = A.f64(m, THREE);
      const f = Mv.ftol((n < 0 ? -PW.ciPow(-n, y) : PW.ciPow(n, y)) * A.f64(m, HALF));
      const b = m.i8(p + 0x833);
      if (b >= 0) {
        const scale = { 1: 12, 2: 11, 3: 10, 4: 8, 5: 10 }[b];
        const v = scale === undefined ? 0 : div(mul(mul(m.i16(own + 0x24), f), scale), 10000);
        if (nA < v) nA = div((v + mul(nA, 9)) | 0, 10);
      }
    }
    if (nA > 10000) nA = 10000;
    if (nA < fA) nA = fA;
    if (nB > 10000) nB = 10000;
    if (nB < fB) nB = fB;
    if (nC > 10000) nC = 10000;
    if (nC < fC) nC = fC;
    m.w16(m.u32(p + 0xc60) + 0x24, nA);
    m.w16(m.u32(p + 0xc60) + 0x26, nB);
    m.w16(m.u32(p + 0xc60) + 0x28, nC);
    m.w8(m.u32(p + 0xc60) + 0x1e, m.u8(p + 0x818));

    // relationships: with the team, the manager, the team-mates
    const scorer = m.u32(mt + 0x4240c), provider = m.u32(mt + 0x4267c);
    if ((scorer === p && m.i32(p + 0xa8c) >= 8000) || m.i32(p + 0xa8c) >= 9000 || provider === p) {
      let lim = relationLimit(m, mt, own);
      if (aa2 !== 0) lim = div(lim, 5);
      else if (aa3() !== 0) lim = div(lim, 2);
      if (scorer === p) lim = div(lim, 3);
      else if (m.u32(mt + 0x4267c) === p) lim = div(lim, 2);
      if (m.i32(p + 0x848) === 0) lim = div(lim, 2);
      const games = m.u8(m.u32(p + 0xc60) + 0xe);
      if (games > 2) lim = div(lim, games - 1);
      const mgr0 = m.u32(own + 0x444);
      if (relationsDue(m, own, m.u32(p + 0x70), mgr0)) {
        const spread = () => (mul((nC - m.i16(p + 0x80a)) | 0, 3) - m.i16(p + 0x806) - m.i16(p + 0x808) + nA + nB) | 0;
        const kindOf = (a, b, c) => (m.u32(m.u32(p + 0x68) + 0x4240c) === p ? a : (m.u32(m.u32(p + 0x68) + 0x4267c) === p ? b : c));
        let dr = drawPair(m, p, lim, spread());
        if (dr !== null) teamRelate(m, m.u32(p + 0x6c), 1, 3, dr, m.u32(p + 0xc), kindOf(0x36, 0x35, 0x34));
        if (m.i16(p + 0x860) >= 0) {
          const x358 = m.i32(p + 0x358), x368 = m.i32(p + 0x368);
          let l2 = (lim - div(mul(mul(mul(mul(x358, x358), x368), x368), L), 10)) | 0;
          if (l2 < 1000) l2 = 1000;
          dr = drawPair(m, p, l2, spread());
          if (dr !== null) P.maybeRelate(m, p, 3, 1, dr, m.u32(m.u32(p + 0x6c) + 0x440), 0x32);
        }
        const mgr = m.u32(m.u32(p + 0x6c) + 0x444);
        const mr = min(m.i16(mgr + 0x7e4), m.i16(mgr + 0x7e6));
        dr = drawPair(m, p, (mul((mr - 5000) | 0, 0x32) + lim) | 0, spread());
        if (dr !== null) P.maybeRelate(m, m.u32(m.u32(p + 0x6c) + 0x444), 1, 3, dr, m.u32(p + 0xc), kindOf(0x3e, 0x3d, 0x3c));
        const team = m.u32(p + 0x6c);
        const n = m.u8(team + 0x528);
        for (let i = 0; i < n; i++) {
          const q2 = m.u32(team + 0x4cc + 4 * i);
          if (q2 === p || m.u8(q2 + 0x774) === 0) continue;
          dr = drawPair(m, p, lim, spread());
          if (dr !== null) P.maybeRelate(m, q2, 1, 3, dr, m.u32(p + 0xc), kindOf(0x3a, 0x39, 0x38));
        }
      }
    }

    // flags: worked hard (by minutes played), and the referee's view
    const st = m.u32(p + 0xc60);
    const mins = ((P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff) - m.i8(st + 0x1f)) | 0;
    if ((m.i8(p + 0x830) < 0xb && mins > 0x2d) || mins > 0x3c) {
      const per = div(m.i32(p + 0xb60), mins > 1 ? mins : 1);
      if (per > 0x1e) m.w32(st + 0x2c, m.u32(st + 0x2c) | 2);
      else if (per > 0x14) m.w32(st + 0x2c, m.u32(st + 0x2c) | 1);
      else if (per > 0xa) m.w32(st + 0x2c, m.u32(st + 0x2c) | 4);
    }
    const s2 = m.u32(p + 0xc60);
    if ((mul((m.u8(s2 + 0x1a) + m.u8(s2 + 0x19)) | 0, 3) + m.u8(s2 + 0x16)) > 3 &&
        rnd(m, p, (0x6e - m.i32(p + 0xbcc)) | 0) < 0xb) {
      let gsum = 0;
      m.w32(SCRATCH_B, 0);
      const s3 = m.u32(p + 0xc60);
      if (m.u8(s3 + 0x1a) !== 0) {
        if (m.u8(s3 + 0x19) === 0) { if (m.i8(s3 + 0x1b) < 0) gsum = 100; }
        else {
          if (m.i8(s3 + 0x1b) < 0) gsum = 100;
          if (m.i8(m.u32(p + 0xc60) + 0x1c) < 0) gsum = (gsum + 100) | 0;
        }
      } else if (m.u8(s3 + 0x19) !== 0 && m.i8(s3 + 0x1b) < 0) gsum = 50;
      const ref = m.u32(m.u32(p + 0x68) + 0x78);
      gsum = (gsum + Q.personRelation(m, p, ref, 2)) | 0;
      gsum = (gsum - Q.personRelation(m, p, ref, 1)) | 0;
      gsum = (gsum + div(Q.personRelation(m, ref, p, 2), 2)) | 0;
      const x = (m.u8(m.u32(p + 0xc60) + 0x16) - div(mul(m.i32(p + 0xbc8), mins), 0x168)) | 0;
      gsum = (gsum + (mul(x, x) & (x >= 0 ? 1 : -1))) | 0;
      if (gsum > 0 && (m.u32(p + 0x868) & 0x2000000) !== 0) gsum = (gsum + gsum) | 0;
      m.w32(SCRATCH_B, gsum);
      const a = rnd(m, p, gsum);
      m.w32(SCRATCH_B, a);
      if (a > rnd(m, p, 1000)) {
        const s4 = m.u32(p + 0xc60);
        m.w32(s4 + 0x2c, m.u32(s4 + 0x2c) | 0x10);
      }
    }
  }

  // 009675a0: MATCH_MANAGER: his three reputations after the match (into
  // his team record +0xd6c) from the team's average rating, and his
  // relationship draws.
  function managerAfterMatch(m, g, rating) {
    const mt = m.u32(g + 0x68);
    if (m.u8(mt + 0x3d) !== 0) return;
    const comp = m.u32(mt + 0x18);
    let L;
    if (comp === 0) L = 5;
    else if (m.i32(mt + 0x44) === 3) L = 1;
    else if (m.i32(mt + 0x44) === 1 && m.i16(mt + 0x3e) <= 0xf) L = 0xf;
    else { L = m.i16(mt + 0x3e); if (L > 0x14) L = 0x14; }
    let divB = 2, divC = 2;
    const own = m.u32(g + 0x6c), opp = m.u32(g + 0x70);
    const diff = (m.u8(m.u32(own + 0x628) + 9) - m.u8(m.u32(opp + 0x628) + 9)) | 0;
    const exp = m.i32(g + 0x8d0);
    let over = (diff - exp) | 0;
    rating = (rating + mul(over, 200)) | 0;
    if (diff < 0 && exp > 0) rating = (rating - 500) | 0;
    else if (diff > 0 && exp < 0) rating = (rating + 500) | 0;
    if (over > 3) rating = (rating + mul((over - 3) | 0, 200)) | 0;
    else if (over < -3) rating = (rating + mul((over + 3) | 0, 200)) | 0;
    const r7da = () => m.i16(g + 0x7da), r7d8 = () => m.i16(g + 0x7d8), r7dc = () => m.i16(g + 0x7dc);
    const dA = (repSteps(r7da(), 0x16) - L) | 0;
    let dB;
    const c630 = m.u8(own + 0x630);
    const nationUid = c => { const rec = m.u32(c + 0x4c); return rec === 0 ? null : recordUid(m, rec); };
    let foreign = false;
    if (c630 === 0 && comp !== 0) {
      let u = nationUid(comp);
      if (u === null || u !== m.i32(g + 0x37c)) {
        u = nationUid(m.u32(m.u32(g + 0x68) + 0x18));
        if (u === null || u !== m.i32(g + 0x380)) {
          const o = m.u32(opp + 0x634), u1 = m.u32(g + 0x37c);
          if (o !== u1) {
            const u2 = m.u32(g + 0x380);
            if (o !== u2) {
              const w = m.u32(m.u32(g + 0x6c) + 0x634);
              foreign = w !== u1 && w !== u2;
            }
          }
        }
      }
    }
    if (foreign) {
      dB = div((repSteps(r7d8(), 0x16) - L + 0xca - mul(L, 10)) | 0, 2);
      if (dB <= 4) dB = 4;
    } else {
      dB = (repSteps(r7d8(), 0x16) - L) | 0;
      divB = 1;
    }
    let dC;
    if (c630 !== 0) {
      dC = (repSteps(r7dc(), 0x15) - L) | 0;
      divC = 1;
    } else if (m.i32(mt + 0x44) === 2) {
      divC = 1;
      const k = m.i32(m.u32(g + 0x68) + 0x34);
      if (cupKind(k)) dC = (repSteps(r7dc(), 0x15) - L + 1) | 0;
      else if (k === 0x11 || k === 0x12 || k === 0x14) {
        const v = repSteps(r7dc(), 0x15);
        L = max(L, m.i16(m.u32(g + 0x68) + 0x3e));
        dC = (v - L + 1) | 0;
      } else dC = (0xcd - mul(L, 10)) | 0;
    } else dC = (0xcd - mul(L, 10)) | 0;

    const m40 = m.i32(m.u32(g + 0x68) + 0x40);
    const d = div(mul((rating - mul(m40, 10)) | 0, 0xd), 10);
    const k = div(mul(mul((div(L, 2) + 5) | 0, d), 0x32), 1000);
    let nA = (r7da() + k) | 0, nB = (k + r7d8()) | 0, nC = (k + r7dc()) | 0;
    let q = div(mul(mul(L, rating), 0x19), m40);
    if (d < 0) q = div(mul(q, rating), mul(m.i32(m.u32(g + 0x68) + 0x40), 10));
    if (q > nA) nA = q;
    if (q > nB) nB = q;
    if (q > nC) nC = q;
    nA = div((mul(dA - 1, r7da()) + nA) | 0, dA);
    nB = div((mul(dB - 1, r7d8()) + nB) | 0, dB);
    nC = div((mul(dC - 1, r7dc()) + nC) | 0, dC);
    const gA = (2000 - div(r7da(), 10)) | 0, gB = (2000 - div(r7d8(), 10)) | 0, gC = (2000 - div(r7dc(), 10)) | 0;
    const cap = (mul(L, 300) + 4000) | 0;
    const capAt = (n, old) => (n >= max(cap, old) ? (cap > old ? cap : old) : n);
    nA = capAt(nA, r7da());
    { const l = (r7da() - div(mul(gA, 0xfa), 1000)) | 0; if (nA < l) nA = l; else { const h = (r7da() + div(mul(gA, 300), 1000)) | 0; if (nA > h) nA = h; } }
    nB = capAt(nB, r7d8());
    { const l = (r7d8() - div(mul(gB, 0xfa), 1000)) | 0; if (nB < l) nB = l; else { const h = (div(mul(gB, 0x177), 1000) + r7d8()) | 0; if (nB > h) nB = h; } }
    nC = capAt(nC, r7dc());
    { const l = (r7dc() - div(mul(gC, 500), 1000)) | 0; if (nC < l) nC = l; else { const h = (div(mul(mul(gC, L), 100), 1000) + r7dc()) | 0; if (nC > h) nC = h; } }
    const top = mul(L, 400);
    let t = top < 5000 ? 5000 : (top > 10000 ? 10000 : top);
    if (t <= r7da()) t = r7da();
    if (nA > t) nA = t;
    if (nA < 1) nA = 1;
    t = div(top, divB);
    t = t < 5000 ? 5000 : (t > 10000 ? 10000 : t);
    if (t <= r7d8()) t = r7d8();
    if (nB > t) nB = t;
    if (nB < 1) nB = 1;
    t = div(top, divC);
    t = t < 3000 ? 3000 : (t > 10000 ? 10000 : t);
    if (t <= r7dc()) t = r7dc();
    if (nC > t) nC = t;
    if (nC < 1) nC = 1;
    m.w16(m.u32(g + 0xd6c) + 0xc0, nA);
    m.w16(m.u32(g + 0xd6c) + 0xc2, nB);
    m.w16(m.u32(g + 0xd6c) + 0xc4, nC);
    if ((m.u8(g + 0x878) & 1) !== 0) return;
    const lim = relationLimit(m, m.u32(g + 0x68), m.u32(g + 0x6c));
    if (!relationsDue(m, m.u32(g + 0x6c), m.u32(g + 0x70), g)) return;
    const spread = () => (mul((nC - r7dc()) | 0, 3) - r7da() - r7d8() + nA + nB) | 0;
    let dr = drawPair(m, g, lim, spread());
    if (dr !== null) teamRelate(m, m.u32(g + 0x6c), 1, 3, dr, m.u32(g + 0xc), 0x37);
    const x358 = m.i32(g + 0x358), x368 = m.i32(g + 0x368);
    let l2 = (lim - div(mul(mul(mul(mul(x358, x358), x368), x368), L), 10)) | 0;
    if (l2 < 1000) l2 = 1000;
    dr = drawPair(m, g, l2, spread());
    if (dr !== null) P.maybeRelate(m, g, 3, 1, dr, m.u32(m.u32(g + 0x6c) + 0x440), 0x33);
    const team = m.u32(g + 0x6c);
    const n = m.u8(team + 0x528);
    for (let i = 0; i < n; i++) {
      const q2 = m.u32(team + 0x4cc + 4 * i);
      if (m.u32(q2 + 0xc) === m.u32(g + 0xc) || m.u8(q2 + 0x774) === 0) continue;
      dr = drawPair(m, g, lim, spread());
      if (dr !== null) P.maybeRelate(m, q2, 1, 3, dr, m.u32(g + 0xc), 0x3b);
    }
  }

  // 009639e0: MATCH_TEAM: the team's reputation after the match (into its
  // record +0x628, +0xc6) from its average rating and the opponent's
  // reputation.
  function teamAfterMatch(m, team, rating) {
    const mt = m.u32(team + 0x62c);
    if (m.u8(mt + 0x3d) !== 0 || m.u32(mt + 0x18) === 0) return;
    const cls = m.i32(mt + 0x44);
    if (cls === 3 && m.u8(team + 0x630) === 0) return;
    const a = div((rating - mul(m.i32(mt + 0x40), 10)) | 0, 3);
    const b = div((m.i16(team + 0x24) - m.i16(m.u32(team + 0x28) + 0x24)) | 0, 5);
    let v = (a - b) | 0;
    if (a > 0) v = v < 0 ? 0 : v;
    else v = v > 0 ? 0 : v;
    if (cls === 1) v = (v + v) | 0;
    else if (cls === 2) {
      if (cupKind(m.i32(mt + 0x34))) v = div(mul(v, 3), 2);
      else { const k = m.i32(m.u32(team + 0x62c) + 0x34); if (k === 0x11 || k === 0x12 || k === 0x14) v = (v + v) | 0; }
    }
    if (Q.teamCompare(m, team, 0, true)) { if (v <= 0) v = 0; }
    else if (Q.teamCompare(m, team, 0, false)) { if (v >= 0) v = 0; }
    let r = (div(v, 100) + m.i16(team + 0x24)) | 0;
    if (r > 10000) r = 10000;
    else if (r < 1) r = 1;
    m.w16(m.u32(team + 0x628) + 0xc6, r);
  }

  // 008ddb30: MATCH: the post-match pass over both teams.
  function afterMatch(m, mt) {
    let rating = 0;               // kept from the home side when the away side has no minutes
    for (let side = 0; side < 2; side++) {
      const slot = (mt + 0x88 + 4 * side) >>> 0;
      let minutes = 0, weighted = 0;
      if (m.i8(m.u32(slot) + 0x564) > 0) {
        for (let k = 0, off = 0x4cc; k < m.i8(m.u32(slot) + 0x564); k++, off += 4) {
          const p = m.u32(m.u32(slot) + off);
          if (m.i16(p + 0x808) === -1) continue;
          if (off > 0x4f4 && m.u8(m.u32(p + 0xc60) + 0x1f) === 0) continue;
          playerAfterMatch(m, p);
          const st = m.u32(p + 0xc60);
          let mins;
          if (off < 0x4f8) {
            if (m.i8(st + 0x21) !== 0) mins = m.i8(st + 0x21);
            else if (m.i8(st + 0x1d) !== 0) mins = m.i8(st + 0x1d);
            else mins = P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff;
          } else {
            const on = m.i8(st + 0x1f);
            if (on === 0) continue;
            if (m.i8(st + 0x21) !== 0) mins = (m.i8(m.u32(p + 0xc60) + 0x21) - m.i8(m.u32(p + 0xc60) + 0x1f)) | 0;
            else if (m.i8(st + 0x1d) !== 0) mins = (m.i8(m.u32(p + 0xc60) + 0x1d) - m.i8(m.u32(p + 0xc60) + 0x1f)) | 0;
            else mins = ((P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff) - on) | 0;
          }
          if (mins !== 0) {
            minutes = (minutes + mins) | 0;
            weighted = (weighted + mul(m.u8(st + 0x22), mins)) | 0;
          }
        }
        if (minutes !== 0) {
          const v = div(mul(weighted, 1000), minutes);
          rating = m.u8(m.u32(slot) + 0x26) !== 0 ? (v - 10) | 0 : (v + 0x14) | 0;
        }
      }
      managerAfterMatch(m, m.u32(m.u32(slot) + 0x444), rating);
      teamAfterMatch(m, m.u32(slot), rating);
    }
  }

  // What MATCH_STATS_MANAGER::add_match (007e04a0) writes into the record:
  // with an archive category of -1 only +0x68 = -1; otherwise the archive
  // id (the category's ring base plus its position, the world's state) at
  // +0x68 and +0x12b8.
  function fileArchiveId(m, stats, category, id) {
    if ((category | 0) === -1) { m.w32(stats + 0x68, -1); return; }
    m.w32(stats + 0x68, id);
    m.w32(stats + 0x12b8, id);
  }

  // The post-match step as 0061a120 runs it on the match (afterMatch), then
  // the record's archive id.
  function postMatchStep(m, mt, category, id) {
    afterMatch(m, mt);
    fileArchiveId(m, m.u32(mt + 0x90), category, id);
  }

  const api = { cupKind, teamRelate, playerAfterMatch, managerAfterMatch, teamAfterMatch, afterMatch, fileArchiveId, postMatchStep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPostMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
