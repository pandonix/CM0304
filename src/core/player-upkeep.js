// Phase P3, stream M1: the per-player upkeep of every match step
// (0090af70, 4.1.0 00900410), ported from cm0304.exe 4.1.5 and compared
// with it (tools/match-oracle/groups_p3m1.py). It runs about 1.9 million
// times in a real match.
//
// Fields (MATCH_PLAYER unless stated):
//   +0xb4 / +0xb8 stamina and the part of it spent; +0xa8c the condition
//     (shown in tenths in the match record's byte +0x22, clamped to 1..10);
//   +0xc60 the match record (+0xd stamina in units of 10000, +0xe and +0x14
//     two counts, +0xf, +0x19 flags, +0x13 .. +0x3b attribute bytes);
//   +0xc68 the role bits (a 64-bit word; only the low dword is tested),
//     +0xc78 the instruction bits; +0x882 the position flags (word);
//   +0xaa2 .. +0xaa6 signed bytes of recent events; +0xb18 / +0xb1c two
//     injury counters; +0x77c a negative count that a draw brings back up.
//   MATCH +0xa0f14 .. +0xa0f34 the energy cost of each kind of run,
//     +0xa0dac .. +0xa0dd4 the condition steps; +6 the match phase word
//     (several gates: 0xca, 0xd1, 0xd2, 0xd4, 0xdb).
//   0x00dbf11c is the engine's scratch global (TEMP_B); the original leaves
//   intermediate values there, so the port writes it where the original
//   does. 0x00ea5a8c is a second scratch global.
//
// 4.1.0 -> 4.1.5: the stamina thresholds of the energy costs (9000, 6000,
// 0x2134) are multiplied by 100 once the match phase word is 0xdb or more
// (by 1 below), and two branches were reordered around the manager's byte
// +0x890; the rest is unchanged.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Ca = node ? require('./cached.js') : root.CMCached;
  const H = node ? require('./fourc-helpers.js') : root.CMFourCHelpers;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;
  const B = node ? require('./ball.js') : root.CMBall;

  const { div } = C;
  const TEMP_B = 0x00dbf11c, TEMP_D = 0x00ea5a8c;
  const i16 = v => (v << 16) >> 16;
  const flagLine = (m, p) => A.flagWithLine(m, p, 0x882, 6) & 0xffff;   // 008f3df0
  const wideNoLine = (m, p) => H.wideNoLine(m, p) & 0xffff;              // 00901b10
  const any882 = (m, p, k) => A.flag882Any(m, p, k) & 0xffff;            // 008cd5c0 / 008cd5e0
  const tenths = v => { const x = div((v + 500) | 0, 1000); return x < 1 ? 1 : (x > 10 ? 10 : x); };
  const setTenths = (m, p, v) => { m.w8(m.u32(p + 0xc60) + 0x22, tenths(v)); };

  // Stamina left over the spent part.
  const left = (m, p) => (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0;
  const spend = (m, p, off) => { Mv.spendEnergy(m, p, m.i32(m.u32(p + 0x68) + off)); };

  // The energy costs of the runs the player's role asks for (every 80th
  // tick, off the ball's line; 0090b051 .. 0090b31c).
  function roleCosts(m, p, k) {
    const c68 = m.u32(p + 0xc68);
    m.u32(p + 0xc6c);
    const any = c68 & 0x800000;
    const c78 = bit => (m.u32(p + 0xc78) & bit) !== 0;
    const over6000 = () => left(m, p) > Math.imul(k, 6000);
    const shortOf = () => (flagLine(m, p) || wideNoLine(m, p))
      ? left(m, p) < Math.imul(k, 9000) : left(m, p) < Math.imul(k, 0x2134);
    if ((c68 & 0x400000) || (any && c78(0x2000000))) { if (over6000()) spend(m, p, 0xa0f1c); return; }
    if ((c68 & 0x200000) || (any && c78(0x1000000))) { if (over6000()) spend(m, p, 0xa0f20); return; }
    if ((c68 & 0x80000) || (any && c78(0x800000))) { if (shortOf()) spend(m, p, 0xa0f24); return; }
    if ((c68 & 0x40000) || (any && c78(0x400000))) { if (shortOf()) spend(m, p, 0xa0f28); return; }
    const mg = m.u32(m.u32(p + 0x6c) + 0x444);
    if (m.u8(mg + 0x878) & 3) return;
    if (m.u8(mg + 0x890) !== 0) { if (over6000()) spend(m, p, 0xa0f1c); return; }
    if (m.u8(mg + 0x880) !== 0) { if (shortOf()) spend(m, p, 0xa0f28); return; }
    if ((A.closingDistance(m, p) | 0) > 14) { if (over6000()) spend(m, p, 0xa0f20); return; }
    if ((A.closingDistance(m, p) | 0) >= 7) return;
    if (shortOf()) spend(m, p, 0xa0f24);
  }

  // The costs of the attacking instructions (from phase 0xdb;
  // 0090b321 .. 0090b45f).
  function instructionCosts(m, p, k) {
    if (m.u8(p + 0x882) & 1) return;
    if (m.u16(m.u32(p + 0x68) + 6) < 0xdb) return;
    const c68 = m.u32(p + 0xc68);
    m.u32(p + 0xc6c);
    const b = c68 & 1;
    const pay = off => { if (left(m, p) > Math.imul(k, 6000)) spend(m, p, off); };
    const c78 = bit => (m.u8(p + 0xc78) & bit) !== 0;
    if ((c68 & 0x10) || (b && c78(8))) return pay(0xa0f2c);
    if (any882(m, p, 0xf) === 0 && c78(8)) return pay(0xa0f2c);
    if ((c68 & 8) || (b && c78(4))) return pay(0xa0f30);
    if (any882(m, p, 0xf) === 0 && c78(4)) return pay(0xa0f30);
    if ((c68 & 4) || (b && c78(2))) return pay(0xa0f34);
    if (any882(m, p, 0xf) !== 0) return;
    if (c78(2)) pay(0xa0f34);
  }

  // The condition +0xa8c every 80th tick (0090b546 .. 0090b6e5).
  function conditionStep(m, p) {
    const bx = m.u16(p + 0x882);
    if (bx & 1) {
      const rec = m.u32(p + 0xc60);
      if (m.u8(rec + 0xf) === 0) {
        const v = (m.i32(p + 0xa8c) + m.i32(m.u32(p + 0x68) + 0xa0db4)) | 0;
        m.w32(p + 0xa8c, v);
        const cap = Math.imul(m.u8(m.u32(m.u32(p + 0x70) + 0x628) + 0x12) + 0x1c, 0xfa);
        const w = cap < v ? cap : v;
        m.w32(p + 0xa8c, w);
        m.w8(rec + 0x22, tenths(w));
        return;
      }
    }
    const mt = m.u32(p + 0x68);
    const a = m.i32(p + 0xa8c);
    if (a <= m.i32(mt + 0xa0dac)) return;
    let off;
    if (bx & 2) off = 0xa0db8;
    else if (flagLine(m, p)) off = 0xa0dbc;
    else if (wideNoLine(m, p)) off = 0xa0dc0;
    else if (bx & 8) off = 0xa0dc8;
    else if (OL.flagsWideForward(m, p) & 0xffff) off = 0xa0dc4;
    else if (bx & 0x38) off = 0xa0dcc;
    else if (Mv.flag882(m, p) & 0xffff) off = 0xa0dd4;
    m.w32(p + 0xa8c, off === undefined ? (a - 8) | 0 : (m.i32(mt + off) + a) | 0);
    setTenths(m, p, m.i32(p + 0xa8c));
  }

  // The match record is fit enough for the attribute formula: few counts
  // and not the strong-and-tired combination.
  function recordFit(m, rec) {
    const e = m.u8(rec + 0xe);
    if (e >= 3) return false;
    const n = e + m.u8(rec + 0x14);
    if (n >= 5) return false;
    if (n < 2) return true;
    return m.u8(rec + 0x37) < 7 || m.u8(rec + 0x34) < 4 || m.u8(rec + 0x15) < 6;
  }

  const sq = v => Math.imul(v, v);
  const cube = v => Math.imul(Math.imul(v, v), v);

  // Moves the condition 9/10 of the way down to t when it is above.
  function easeDown(m, p, t) {
    const a = m.i32(p + 0xa8c);
    if (a <= t) return;
    const v = i16((div(Math.imul((a - t) | 0, 9), 10) + t) | 0);
    m.w32(p + 0xa8c, v);
    setTenths(m, p, v);
  }

  // Before phase 0xd4 (0090bc96 .. 0090c067).
  function conditionEarly(m, p, al) {
    let t;
    if (al & 1) {
      const rec = m.u32(p + 0xc60);
      const v = Math.imul((0x28 - sq(m.u8(rec + 0xf))) | 0, 0xfa);
      t = v < 7000 ? 7000 : Math.imul((0x28 - sq(m.u8(rec + 0xf))) | 0, 0xfa);
      m.w32(TEMP_B, t);
      easeDown(m, p, t);
    } else {
      const ph = m.u16(m.u32(p + 0x68) + 6);
      let busy = false;
      if (ph >= 0xd2) {
        const a6 = m.i8(p + 0xaa6), a5 = m.i8(p + 0xaa5);
        busy = (a5 + a6) > 1;
        if (busy) {
          let c = (Math.imul(a5, 0x4e2) + Math.imul(a6, 1000) + 0x1964) | 0;
          if (c > 10000) c = 10000;
          m.w32(TEMP_B, c);
          const a = m.i32(p + 0xa8c);
          if (a < c) {
            const v = i16((div((a - c) | 0, 10) + m.u16(p + 0xa8c)) | 0);
            m.w32(p + 0xa8c, v);
            setTenths(m, p, v);
          }
        }
      }
      const rec = busy ? 0 : m.u32(p + 0xc60);
      if (!busy && recordFit(m, rec)) {
        t = (cube(m.u8(rec + 0x15)) + cube(m.u8(rec + 0x34)) + cube(m.u8(rec + 0x36)) + cube(m.u8(rec + 0x37))
          + cube(m.u8(rec + 0x39)) + 0x1f40) | 0;
        m.w32(TEMP_B, t);
        if (t >= 0x2134) { t = 0x2134; m.w32(TEMP_B, t); }
        easeDown(m, p, t);
      }
    }
    // the injury counters
    const ph = m.u16(m.u32(p + 0x68) + 6);
    if (ph >= 0xd1) {
      const b18 = m.i32(p + 0xb18);
      if (b18 > 1 || m.i32(p + 0xb1c) !== 0) {
        let t2 = Math.imul((Math.imul(m.i32(p + 0xb1c), -0x1e) - sq(b18) + 0x64) | 0, 0x64);
        m.w32(TEMP_B, t2);
        const fl = (0x157c - Math.imul(m.i32(p + 0xb1c), 1000)) | 0;
        if (t2 <= (fl < 3000 ? 3000 : fl)) { t2 = fl < 3000 ? 3000 : fl; m.w32(TEMP_B, t2); }
        easeDown(m, p, t2);
      }
    } else if (ph >= 0xca) {
      const b18 = m.i32(p + 0xb18);
      if (b18 > 1 || m.i32(p + 0xb1c) !== 0) {
        let t2 = Math.imul((Math.imul(m.i32(p + 0xb1c), -0x4b) - cube(b18) + 0xfa) | 0, 0x28);
        m.w32(TEMP_B, t2);
        if (t2 <= 0xfa0) { t2 = 0xfa0; m.w32(TEMP_B, t2); }
        easeDown(m, p, t2);
      }
    }
    if (m.u16(m.u32(p + 0x68) + 6) < 0xd2) return;
    const c = m.i8(p + 0xaa4), e = m.u8(m.u32(p + 0xc60) + 0xe);
    if (((c - e) | 0) <= 0) return;
    let t3 = Math.imul((e - c + 10) | 0, 1000);
    if (t3 < 6000) t3 = 6000;
    m.w32(TEMP_B, t3);
    const a = m.i32(p + 0xa8c);
    if (a <= t3) return;
    const v = i16((div(Math.imul((a - t3) | 0, 9), 10) + t3) | 0);
    m.w32(p + 0xa8c, v);
    setTenths(m, p, v);
  }

  // From phase 0xd4: a floor (lo) and a ceiling (hi) for the condition,
  // which moves a tenth of the way into [lo, hi] (0090b700 .. 0090bc91).
  function conditionLate(m, p, ph, al) {
    let hi = 10000, lo = 0;
    if (al & 1) {
      const rec = m.u32(p + 0xc60);
      const v = Math.imul((0x28 - sq(m.u8(rec + 0xf))) | 0, 0xfa);
      if (v < 7000) { m.w32(TEMP_B, 7000); hi = 7000; } else {
        const w = Math.imul((0x28 - sq(m.u8(rec + 0xf))) | 0, 0xfa);
        m.w32(TEMP_B, w);
        if (w <= 10000) hi = w;
      }
    } else {
      const rec = m.u32(p + 0xc60);
      if (!recordFit(m, rec)) lo = 0x251c;
      else {
        let k24 = 0x14, x;
        if (ph < 0xdb) {
          const v13 = m.u8(rec + 0x13), v34 = m.u8(rec + 0x34), v18 = m.u8(rec + 0x18), v39 = m.u8(rec + 0x39);
          const v3b = m.u8(rec + 0x3b), v36 = m.u8(rec + 0x36), v31 = m.u8(rec + 0x31);
          const v37 = m.u8(rec + 0x37), v3a = m.u8(rec + 0x3a), v15 = m.u8(rec + 0x15);
          x = (div(sq(v3b), 4) - sq(v18) + cube(v13) + cube(v34) + cube(v37) + cube(v3a) + sq(v15)
            + sq(v31) + sq(v36) + sq(v39)) | 0;
        } else {
          const opp9 = m.u8(m.u32(m.u32(p + 0x70) + 0x628) + 9);
          const own9 = m.u8(m.u32(p + 0xc64) + 9);
          const d = (own9 - opp9 - m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8d0)) | 0;
          m.w32(TEMP_D, d);
          k24 = (Math.imul(d > 0 ? d : -d, d) + 10) | 0;
          const team = m.u32(p + 0x6c);
          if (Ca.teamCompare(m, team, 0, true) & 0xff) k24 = k24 < 15 ? 15 : (k24 > 25 ? 25 : k24);
          else if (Ca.teamCompare(m, team, 0, false) & 0xff) k24 = k24 < 5 ? 5 : (k24 > 10 ? 10 : k24);
          else k24 = k24 < 5 ? 5 : (k24 > 15 ? 15 : k24);
          const v3b = m.u8(rec + 0x3b), v39 = m.u8(rec + 0x39), v13 = m.u8(rec + 0x13), v36 = m.u8(rec + 0x36);
          const v18 = m.u8(rec + 0x18), v31 = m.u8(rec + 0x31), v15 = m.u8(rec + 0x15), v37 = m.u8(rec + 0x37);
          const v3a = m.u8(rec + 0x3a), v34 = m.u8(rec + 0x34), ve = m.u8(rec + 0xe), v14 = m.u8(rec + 0x14);
          x = (Math.imul(v3a + 1, v39) + Math.imul(Math.imul(ve + 1, v13), v13) + Math.imul(Math.imul(v14 + 1, v34), v34)
            + cube(v37) - sq(v18) + div(sq(v36), 2) + div(sq(v3b), 4) + sq(v15) + sq(v31)) | 0;
          m.w32(TEMP_B, x);
          if (any882(m, p, 6)) {
            const r2 = m.u32(p + 0xc60);
            x = (x + m.u8(r2 + 0x39) - m.u8(r2 + 0x38)) | 0;
          } else if (m.u8(p + 0x882) & 0x38) {
            x = (x + div(sq(m.u8(m.u32(p + 0xc60) + 0x36)), 2)) | 0;
            m.w32(TEMP_B, x);
            const r2 = m.u32(p + 0xc60);
            const v34b = m.u8(r2 + 0x34);
            x = (x + div(Math.imul(Math.imul(m.u8(r2 + 0x14) + 1, v34b), v34b), 2)) | 0;
          } else if (Mv.flag882(m, p) & 0xffff) {
            x = (x + div(sq(m.u8(m.u32(p + 0xc60) + 0x39)), 2)) | 0;
          }
        }
        m.w32(TEMP_B, x);
        const r3 = m.u32(p + 0xc60);
        const y = (Math.imul((m.u8(r3 + 0x14) + k24 + Math.imul(m.u8(r3 + 0xe), 20)) | 0, x) + 7000) | 0;
        if (y > 0x251c) { m.w32(TEMP_B, 0x251c); hi = 0x251c; } else { m.w32(TEMP_B, y); hi = y; }
      }
    }
    const a6 = m.i8(p + 0xaa6), a5 = m.i8(p + 0xaa5);
    if ((a5 + a6) > 1) {
      let c = (Math.imul(a5, 0x4e2) + Math.imul(a6, 1000) + 0x1964) | 0;
      if (c > 10000) c = 10000;
      m.w32(TEMP_B, c);
      if (lo <= c) lo = c;
    }
    let f = 0;
    if (m.u8(p + 0xaa2) !== 0) f = 8000;
    else if (m.u8(p + 0xaa3) !== 0) f = 7000;
    if (f && lo <= f) lo = f;
    if (m.u8(m.u32(p + 0xc60) + 0x19) !== 0 && hi >= 0x251c) hi = 0x251c;
    const b18 = m.i32(p + 0xb18);
    if (b18 > 1 || m.i32(p + 0xb1c) !== 0) {
      let t = (hi - Math.imul((sq(b18) + Math.imul(m.i32(p + 0xb1c), 0x12c)) | 0, 10)) | 0;
      m.w32(TEMP_B, t);
      const fl = (0x157c - Math.imul(m.i32(p + 0xb1c), 1000)) | 0;
      if (t <= (fl < 3000 ? 3000 : fl)) { t = fl < 3000 ? 3000 : fl; m.w32(TEMP_B, t); }
      if (hi >= t) hi = t;
    }
    const c = m.i8(p + 0xaa4), e = m.u8(m.u32(p + 0xc60) + 0xe);
    if (((c - e) | 0) > 0) {
      let t = Math.imul((e - c + 10) | 0, 1000);
      if (t < 6000) t = 6000;
      m.w32(TEMP_B, t);
      if (hi >= t) hi = t;
    }
    const own = m.i8(m.u32(p + 0x6c) + 0x4ac), opp = m.i8(m.u32(p + 0x70) + 0x4ac);
    if (own < opp) {
      const t = Math.imul(own - opp + 10, 1000);
      const low = hi < t ? hi : t;
      if (low < 6000) hi = 6000;
      else if (hi >= t) hi = t;
    }
    const a = m.i32(p + 0xa8c);
    const half = div(a, 2);
    let lo2 = (div(lo, 2) + half) | 0, hi2 = (div(hi, 2) + half) | 0;
    if (lo2 > hi2) { hi2 = div((hi2 + lo2) | 0, 2); lo2 = hi2; }
    const t = a < lo2 ? lo2 : (a > hi2 ? hi2 : a);
    m.w32(TEMP_B, t);
    const cur = m.i32(p + 0xa8c);
    if (cur === t) return;
    const v = div((t + Math.imul(cur, 9)) | 0, 10);
    m.w32(p + 0xa8c, v);
    setTenths(m, p, v);
  }

  // 0090af70 (00900410): the player's upkeep for a step: per-step marks
  // cleared, the direction of play (+0x5b), and every 80th tick of a live
  // match the energy costs, the stamina byte, a morale roll and the
  // condition; then the condition by phase, the byte +0x9ba from 0090aeb0
  // and the count +0x77c.
  function playerUpkeep(m, p, arg) {
    if (m.u32(p + 0x14) === 0) return;
    m.w8(p + 0x9bb, 0);
    Mv.recentLoad(m, p);
    const mt = m.u32(p + 0x68);
    const team = m.u32(p + 0x6c);
    m.w8(p + 0xa95, 0);
    m.w32(p + 0xa9c, -1);
    m.w32(p + 0xa98, -1);
    m.w8(p + 0xaa0, 0);
    m.w8(p + 0x5b, m.u32(mt + 0x5ebc) === team ? 1 : 0);
    if (m.u8(mt + 4) === 0) return;
    if ((m.u32(mt + 0x6c8) & 0x20000) === 0) {
      if ((m.u8(p + 0x882) & 1) && m.u32(mt + 0x42698) !== p) m.w8(p + 0x5b, m.u8(mt + 0x4268c) === 0 ? 1 : 0);
      else m.w8(p + 0x5b, m.u8(mt + 0x4268c));
      return;
    }
    if (m.i32(mt + 0xb0) % 0x50 === 0) {
      const k = m.u16(mt + 6) < 0xdb ? 1 : 100;
      if (left(m, p) < Math.imul(k, 9000)) {
        if (flagLine(m, p)) Mv.spendEnergy(m, p, m.i32(mt + 0xa0f14));
        else if (wideNoLine(m, p)) Mv.spendEnergy(m, p, m.i32(mt + 0xa0f18));
      }
      if ((m.u8(p + 0x882) & 1) === 0) {
        roleCosts(m, p, k);
        instructionCosts(m, p, k);
      }
      m.w8(m.u32(p + 0xc60) + 0xd, div(left(m, p), 10000));
      let v;
      if (Ca.teamCompare(m, team, 0, true) & 0xff) v = (0x5a - m.i8(p + 0x818)) | 0;
      else if (Ca.teamCompare(m, m.u32(p + 0x6c), 0, false) & 0xff) {
        m.w32(TEMP_B, R.randLogged(m, p, (m.i32(p + 0xb98) + 2) | 0));
        m.w32(TEMP_B, (m.i32(TEMP_B) - R.randLogged(m, p, m.i32(p + 0xc40))) | 0);
        const r3 = R.randLogged(m, p, m.i32(p + 0xc48));
        let t = (m.i32(TEMP_B) - r3) | 0;
        m.w32(TEMP_B, t);
        t = (t - m.i8(p + 0x818)) | 0;
        m.w32(TEMP_B, t);
        v = (t + 0x69) | 0;
      } else {
        const r = R.randLogged(m, p, 0x14);
        m.w32(TEMP_B, r);
        const t = (r - m.i8(p + 0x818)) | 0;
        m.w32(TEMP_B, t);
        v = (t + 0x5a) | 0;
      }
      A.scaleBcc(m, p, v);
      Ca.refreshCachedAttributes(m, p, 1);
      conditionStep(m, p);
    }
    const ph = m.u16(m.u32(p + 0x68) + 6);
    const al = m.u8(p + 0x882);
    if (ph < 0xd4) conditionEarly(m, p, al);
    else conditionLate(m, p, ph, al);
    m.w8(p + 0x9ba, AP.aheadOfSpot(m, p, arg));
    const n = m.i32(p + 0x77c);
    if (n < 0 && R.randLogged(m, p, (0xf0 - n) | 0) === 0) m.w32(p + 0x77c, (m.i32(p + 0x77c) + 1) | 0);
  }

  // 0095d4a0 (00951170): the team's step over its squad: the y the players
  // look to (the ball's y a few ticks ahead, or the MATCH point), the upkeep
  // of every player on the pitch (not sent off, action 0x1df), the list of
  // the active ones at +0x534 numbered in +0x9b8 (count +0x574 of those near
  // the far end, mean y +0x578 of the forwards short of their line), the
  // front (+0x52c, second-front, then the last man +0x530 by y), the ball
  // player moved to the head of the list, the rest bubble-sorted by +0x64,
  // and the players who reached their spot numbered in +0x9b9 (first one
  // at +0x560, count +0x56c). The stack argument is not used.
  function squadUpkeep(m, t) {
    const mt0 = m.u32(t + 0x62c);
    m.w32(t + 0x530, 0);
    m.w32(t + 0x52c, 0);
    m.w32(t + 0x574, 0);
    let ball = m.u32(mt0 + 0x68);
    let y;
    let viaBall = m.i32(ball + 8) > m.i32(ball + 0x3f20);
    if (viaBall) {
      const q = m.u32(mt0 + 0x42408);
      if (q !== 0 && (A.winningBall(m, q) & 0xff)) viaBall = false;
    }
    if (viaBall) {
      const mt = m.u32(t + 0x62c);
      ball = m.u32(mt + 0x68);
      const end = m.i32(ball + 0xc), tick = m.i32(mt + 0xb0);
      if (tick > end) y = m.i32(mt + 0x6d4);
      else { const at = (tick + 8) | 0; y = B.yAt(m, ball, at < end ? at : end); }
    } else y = m.i32(m.u32(t + 0x62c) + 0x6d4);
    const n8 = m.u8(t + 0x528);
    m.w32(t + 0x578, 0);
    let cnt = 0, n = 0, second = 0;
    for (let k = 0; k < n8; k++) {
      const q = m.u32(t + 0x4cc + 4 * k);
      if (m.u8(q + 0x8a6) !== 1) continue;
      if (m.i32(q + 0x8f4) === 0x1df) continue;
      const side = m.i8(q + 0x74);
      const slot = (m.u32(t + 0x62c) + Math.imul(side, 4) + 0x423e8) >>> 0;
      if (m.u32(slot) === 0 && (m.u8(q + 0x882) & 1)) m.w32(slot, q);
      playerUpkeep(m, q, y);
      const f = m.u16(q + 0x882);
      if ((f & 2) === 0 && (f & 4) && (f & 0x700) && (A.shortOf84(m, q, m.i32(q + 0x4c)) & 0xff)) {
        cnt++;
        m.w32(t + 0x578, (m.i32(t + 0x578) + m.i32(q + 0x4c)) | 0);
      }
      if (m.i32(q + 0x8f4) === 0x1df) { m.w8(q + 0x9b8, 0x64); continue; }
      m.w32(t + 0x534 + 4 * n, q);
      n++;
      m.w8(q + 0x9b8, n);
      if (A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2) & 0xff) m.w32(t + 0x574, (m.i32(t + 0x574) + 1) | 0);
      const up = t === m.u32(m.u32(t + 0x62c) + 0x5ebc);
      const front = m.u32(t + 0x52c);
      const qy = () => m.i32(q + 0x4c);
      if (up) {
        if (front !== 0 && !(qy() < m.i32(front + 0x4c))) {
          if (second === 0 || qy() < m.i32(second + 0x4c)) second = q;
        } else { second = front; m.w32(t + 0x52c, q); }
        const e = m.u32(t + 0x530);
        if (e === 0 || qy() > m.i32(e + 0x4c)) m.w32(t + 0x530, q);
      } else {
        if (front !== 0 && !(qy() > m.i32(front + 0x4c))) {
          if (second === 0 || qy() > m.i32(second + 0x4c)) second = q;
        } else { second = front; m.w32(t + 0x52c, q); }
        const e = m.u32(t + 0x530);
        if (e === 0 || qy() < m.i32(e + 0x4c)) m.w32(t + 0x530, q);
      }
    }
    m.w32(t + 0x52c, second);
    const avg = cnt !== 0 ? C.div(m.i32(t + 0x578), cnt) : m.i32(second + 0x4c);
    const mt = m.u32(t + 0x62c);
    m.w32(t + 0x578, avg);
    const bp = m.u32(mt + 0x423f8);
    let k0 = 0;
    if (bp !== 0 && m.u32(bp + 0x6c) === t) {
      const idx = m.i8(bp + 0x9b8);
      m.w32((t + Math.imul(idx, 4) + 0x530) >>> 0, m.u32(t + 0x534));
      m.w32(t + 0x534, bp);
      k0 = 1;
    }
    const at = i => (t + 0x534 + 4 * i) >>> 0;
    let lim = (n - 1) | 0, start = k0;
    if (start < lim) {
      for (;;) {
        let last = 0, first = 0x270f;
        for (let i = start; i < lim; i++) {
          const a = m.u32(at(i)), b2 = m.u32(at(i + 1));
          if (m.i32(a + 0x64) > m.i32(b2 + 0x64)) {
            m.w32(at(i), b2);
            m.w32(at(i + 1), a);
            if (i < first) first = i;
            last = i;
          }
        }
        start = (first - 1) | 0;
        if (start <= k0) start = k0;
        lim = last;
        if (!(start < last)) break;
      }
    }
    for (let i = 0; i < n; i++) m.w8(m.u32(at(i)) + 0x9b8, i + 1);
    m.w32(t + 0x560, 0);
    m.w32(t + 0x56c, 0);
    for (let i = 0; i < n; i++) {
      const q = m.u32(at(i));
      if (m.u8(q + 0x9ba) !== 0 && (m.u8(q + 0x882) & 1) === 0) {
        m.w8(q + 0x9b9, m.u8(t + 0x56c) + 1);
        const c = m.i32(t + 0x56c);
        if (c === 0) m.w32(t + 0x560, m.u32(at(i)));
        m.w32(t + 0x56c, (c + 1) | 0);
      } else m.w8(q + 0x9b9, 0x64);
    }
  }

  const api = { playerUpkeep, squadUpkeep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayerUpkeep = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
