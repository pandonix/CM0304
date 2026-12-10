// Phase P3, stream SIM: the callees of the match loop MATCH::simulate
// (008e3100) that no other stream ported, ported from cm0304.exe 4.1.5
// and compared with it function by function
// (tools/match-oracle/groups_p3sim.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
//
// Fields used here (MATCH unless said otherwise):
//   +8 incidents only (no 2D match is played), +0x38 the competition's
//     rules bits (0x20 / 0x80 extra-time variants, 0x400 golden goal,
//     8 away goals, 0x12 replay or penalties, 0x40 / 0x100 the aggregate
//     decides), +0x3c 2 for the second leg of a tie.
//   +0x42690 the side whose penalty comes next, +0x42698 the last penalty
//     taker, +0x4268c which end the shoot-out is at.
//   MATCH_TEAM +0x4b1 / +0x4b2 shoot-out goals / kicks left, +0x5a4 the
//     takers (count +0x5d0, next +0x5d4), +0x5d8 / +0x5dc where the
//     takers wait.
//   MATCH_STATS (+0x90) +0x71 / +0x77 the result codes of the two sides.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./cached.js') : root.CMCached;
  const EV = node ? require('./events.js') : root.CMEvents;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;
  const OF = node ? require('./outer-flow.js') : root.CMOuterFlow;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const RK = node ? require('./restart-kickoff.js') : root.CMRestartKickoff;
  const TI = node ? require('./team-instructions.js') : root.CMTeamInstructions;
  const TC = node ? require('./tactical-change.js') : root.CMTacticalChange;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const RT = node ? require('./restart-taker.js') : root.CMRestartTaker;
  const SA = node ? require('./string-alloc.js') : root.CMStringAlloc;
  const { div } = C;

  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }

  // doubles of the 4.1.5 image
  const ONE = 0x00ab62b8;           // 1.0
  const STOP_RANGE = 0x00bea580;    // the stoppage draw's range, in half-lengths
  const TO_MIN = 0x00c42878;        // the double 480
  const ET_CLOCK_A = 0x00c42c40;    // extra time's clock and end, rules bit 0x80 set
  const ET_END_A = 0x00c42c38;
  const ET_CLOCK_B = 0x00c42c30;    // and clear
  const ET_END_B = 0x00c42c28;
  const VT_STRING_KEEP = 0x00ab53f8;  // the vtable 00401270 puts on its STRING

  // A draw of the MATCH's RANDOM below n; the logger gets `v + shift`
  // (the shoot-out walk logs the shifted value it uses).
  function drawLogged(m, mt, n, shift = 0) {
    const v = (R.randomBelow(m, mt + R.MATCH_RANDOM, n) + shift) | 0;
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  const maxInto = (m, mt, v) => { const c = m.i32(mt + 0xc4); m.w32(mt + 0xc4, c > v ? c : v); };

  // The block every whistle clears: the remembered restart players and
  // their flags, the restart spot and taker.
  function clearRestart(m, mt) {
    const q = m.u32(mt + 0x42408);
    m.w32(mt + 0x5edc, -1);
    if (q !== 0) { m.w8(q + 0x8a2, 0); m.w32(mt + 0x42408, 0); }
    const q2 = m.u32(mt + 0x423f8);
    m.w32(mt + 0x1ec, -1);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
    if (q2 !== 0) { m.w8(q2 + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
    m.w32(mt + 0x423e0, -1);
    m.w32(mt + 0x423dc, 0);
    m.w32(mt + 0x42420, 0);
    FM.clearTickWords(m, mt);
  }

  // The ball back on the centre spot unless it is still on its way.
  function ballHome(m, mt) {
    const b = m.u32(mt + 0x68);
    if (m.i32(b + 8) <= m.i32(b + 0x3f20)) B.placeAt(m, b, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 0);
  }

  // Both teams: copy goals +0x4ac to +0x4b0, stamina, and (each(t) true) walk off.
  function eachTeamOff(m, mt, walk) {
    let t = m.u32(mt + 0x88);
    for (let k = 0; k < 2; k++) {
      m.w8(t + 0x4b0, m.u8(t + 0x4ac));
      OL.squadStamina(m, t, 0x14, 1);
      if (walk()) OF.walkOff(m, t);
      t = m.u32(mt + 0x8c + 4 * k);
    }
  }

  // Goals of the two sides, over both legs on a second leg.
  function totals(m, mt) {
    const home = m.u32(mt + 0x88);
    if (m.u8(mt + 0x3c) === 2) {
      const h = (m.i8(home + 0x4ac) + m.i8(home + 4)) | 0;
      const away = m.u32(mt + 0x8c);
      return [h, (m.i8(away + 0x4ac) + m.i8(away + 4)) | 0];
    }
    const away = m.u32(mt + 0x8c);
    return [m.i8(home + 0x4ac), m.i8(away + 0x4ac)];
  }

  // Result codes after a golden or silver goal decided it.
  function goldenResult(m, mt) {
    const [h, a] = totals(m, mt);
    const st = () => m.u32(mt + 0x90);
    if (h > a) { m.w8(st() + 0x71, 6); m.w8(st() + 0x77, 0xa); } else { m.w8(st() + 0x77, 6); m.w8(st() + 0x71, 0xa); }
  }

  // ---- 008cdcf0 (008c3a60) MATCH: the next penalty taker ---------------------------------
  // Takes the side's next taker from its list (wrapping round at the end)
  // and hands the next kick to the other side.
  function nextTaker(m, mt) {
    const t = m.u32(mt + 0x88 + 4 * m.i32(mt + 0x42690));
    const i = m.i32(t + 0x5d4);
    const p = m.u32(t + 0x5a4 + 4 * i);
    m.w32(t + 0x5d4, (i + 1) | 0);
    const t2 = m.u32(mt + 0x88 + 4 * m.i32(mt + 0x42690));
    const n = m.i32(t2 + 0x5d0);
    if (m.i32(t2 + 0x5d4) === n) m.w32(t2 + 0x5d4, 0);
    m.w32(mt + 0x42690, (1 - m.i32(mt + 0x42690)) | 0);
    return p;
  }

  // ---- 008d2690 (008c80f0) MATCH: set up the next kick of the shoot-out -------------------
  // The last taker walks back to his side's waiting spot (a draw of
  // -100..99 each way) and his keeper to a post (a coin), then the next
  // taker is chosen and walks to the spot, the ball goes there and the
  // other keeper to the goal line; +0xc4 keeps the latest arrival.
  function shootoutKick(m, mt) {
    m.w32(mt + 0x42420, 0);
    if (m.u32(mt + 0x42698) !== 0) {
      const dx = drawLogged(m, mt, 200, -100);
      const x = (m.i32(m.u32(m.u32(mt + 0x42698) + 0x6c) + 0x5d8) + dx) | 0;
      const dy = drawLogged(m, mt, 200, -100);
      const last = m.u32(mt + 0x42698);
      const y = (m.i32(m.u32(last + 0x6c) + 0x5dc) + dy) | 0;
      PA.runTo(m, last, x, y, 0x1e, 0x10);
      const l2 = m.u32(mt + 0x42698);
      maxInto(m, mt, (m.i32(l2 + 0x34) - 0x28) | 0);
      const gk = A.sidePlayer(m, l2);
      const coin = drawLogged(m, mt, 2);
      const pitch = m.u32(mt + 0x7c);
      const gx = (m.i32(pitch + 0x10) + (coin !== 0 ? -0x12c : 0x12c)) | 0;
      const gy = (div((m.i32(gk + 0x4c) << 1) | 0, 3) + div(m.i32(pitch + 0x14), 3)) | 0;
      PA.runTo(m, gk, gx, gy, 0x1e, 0x10);
      maxInto(m, mt, (m.i32(gk + 0x34) - 0x18) | 0);
    }
    OL.stopPlay(m, mt, 0x10000);
    m.w32(mt + 0x5ec4, 5);
    m.w32(mt + 0x42680, 3);
    m.w32(mt + 0x42424, nextTaker(m, mt));
    if (m.u8(m.u32(mt + 0x88) + 0x4b2) === 0) {
      const away = m.u32(mt + 0x8c);
      if (m.u8(away + 0x4b2) === 0) {
        m.w8(away + 0x4b2, 1);
        m.w8(m.u32(mt + 0x88) + 0x4b2, 1);
      }
    }
    {
      const y = m.i32(mt + 0x6e4);
      const team = m.u32(m.u32(mt + 0x42424) + 0x6c);
      const x = m.i32(mt + 0x6e0);
      const ball = m.u32(mt + 0x68);
      m.w32(mt + 0x5ed4, team);
      m.w32(mt + 0x5ec0, team);
      B.placeAt(m, ball, x, y, 0);
    }
    {
      const q = m.u32(mt + 0x423f8);
      if (q !== 0) { m.w8(q + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
    }
    {
      const sp = Mv.paceC(m, m.u32(mt + 0x42424));
      const x = m.i32(mt + 0x6e0), y = m.i32(mt + 0x6e4);
      PA.runTo(m, m.u32(mt + 0x42424), x, y, sp, 0x10);
    }
    {
      const p = m.u32(mt + 0x42424), c = m.i32(mt + 0xc4), s = m.i32(p + 0x34);
      m.w32(mt + 0xc4, c > s ? c : s);
    }
    {
      const gy = m.u8(mt + 0x4268c) !== 0 ? m.i32(m.u32(mt + 0x7c) + 8) : 0;
      const x = m.i32(mt + 0x6e0);
      const gk = A.sidePlayer(m, m.u32(mt + 0x42424));
      PA.runTo(m, gk, x, gy, 0x1e, 0x40010);
    }
    {
      const p = m.u32(mt + 0x42424), c = m.i32(mt + 0xc4);
      const g = A.sidePlayer(m, p);
      m.w32(mt + 0xc4, c > m.i32(g + 0x34) ? c : m.i32(A.sidePlayer(m, m.u32(mt + 0x42424)) + 0x34));
    }
    {
      const q = m.u32(mt + 0x42408);
      if (q !== 0) { m.w8(q + 0x8a2, 0); m.w32(mt + 0x42408, 0); }
    }
    const c4 = m.i32(mt + 0xc4), taker = m.u32(mt + 0x42424);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    m.w32(mt + 0x423dc, 0);
    m.w32(mt + 0x1ec, -1);
    m.w32(mt + 0x423e0, -1);
    m.w8(mt + 0x42694, 0);
    m.w32(mt + 0xbc, c4);
    m.w32(mt + 0x42698, taker);
  }

  // ---- 008dbc20 (008d1510, changed) MATCH: the end of normal time when it goes on ---------
  // Extra time starts: the minute is kept, the period flags set (+0x38 bit
  // 0x20 marks the other variant). Incidents only: the extra time's
  // length and the goals at this point. 2D: the whistle block; with a
  // golden goal already scored (+0x6cd) or (rules 0x400) a side ahead the
  // match ends here; else the extra-time clock and stoppage are set, the
  // managers make their changes, the kick-off side swaps and the teams line
  // up again.
  function extraTime(m, mt) {
    const mn = P.periodMinute(m, mt, m.i32(mt + 0xac));
    const st = m.u32(mt + 0x90);
    m.w8(mt + 0x4277c, mn & 0xff);
    m.w16(st + 0xe2, mn & 0xff);
    const rules = m.u32(mt + 0x38);
    m.w32(mt + 0x6c8, 0x2202a1);
    if (rules & 0x20) m.w32(mt + 0x6c8, 0x12202a1);
    if (m.u8(mt + 8) !== 0) {
      m.w32(mt + 0x6b8, (rules & 0x80) ? 0x64 : 0x78);
      let t = m.u32(mt + 0x88);
      for (let k = 0; k < 2; k++) {
        m.w8(t + 0x4ad, m.u8(t + 0x4ac));
        t = m.u32(mt + 0x8c + 4 * k);
      }
      return;
    }
    clearRestart(m, mt);
    const golden = m.u8(mt + 0x6cd) !== 0;
    m.w32(mt + 0x42424, 0);
    m.w8(mt + 0xb8, 0);
    if (golden) {
      ballHome(m, mt);
      m.w32(mt + 0x6c8, 0x8220200);
      eachTeamOff(m, mt, () => true);
      goldenResult(m, mt);
      return;
    }
    if (m.u32(mt + 0x38) & 0x400) {
      const ahead = t => (Q.teamCompare(m, t, 0, true) & 0xff) !== 0;
      if (ahead(m.u32(mt + 0x88)) || ahead(m.u32(mt + 0x8c))) {
        ballHome(m, mt);
        m.w32(mt + 0x6c8, 0x8220200);
        eachTeamOff(m, mt, () => true);
        const st2 = () => m.u32(mt + 0x90);
        if (ahead(m.u32(mt + 0x88))) {
          EV.teamEvent(m, m.u32(mt + 0x88), 0x220b, 0, 0);
          m.w8(st2() + 0x71, 0xb); m.w8(st2() + 0x77, 0xa);
        } else {
          EV.teamEvent(m, m.u32(mt + 0x8c), 0x220b, 0, 0);
          m.w8(st2() + 0x77, 0xb); m.w8(st2() + 0x71, 0xa);
        }
        return;
      }
    }
    if (m.u8(mt + 0x41da8) !== 0) EV.addEvent(m, mt + 0x5eec, 0x20f3, -1, 0, -1, 1, 0, 0, 0, -1, -1);
    {
      const q = m.u32(mt + 0x1f8);
      if (q !== 0 && m.u8(q + 0x8a8) === 0) {
        OF.treatInjured(m, mt);
        m.w32(mt + 0x10c, m.i32(mt + 0xb0));
        m.w32(mt + 0x1f8, 0);
      }
    }
    OL.squadStamina(m, m.u32(mt + 0x88), 2, 0);
    OL.squadStamina(m, m.u32(mt + 0x8c), 2, 0);
    {
      const pitch = m.u32(mt + 0x7c);
      m.w8(mt + 0xcc, 0);
      m.w32(mt + 0x48, 0);
      m.w8(mt + 0x6ce, 0);
      m.w32(mt + 0x6e0, m.i32(pitch + 0x10));
      m.w32(mt + 0x6e4, m.i32(pitch + 0x14));
    }
    ballHome(m, mt);
    const longer = (m.u8(mt + 0x38) & 0x80) !== 0;
    const q = f64(m, ONE) / f64(m, mt + 0xa0f48);
    m.w8(mt + 0x1f4, 4);
    const clock = Mv.ftol(f64(m, longer ? ET_CLOCK_A : ET_CLOCK_B) * q + f64(m, ONE));
    const k = f64(m, longer ? ET_END_A : ET_END_B) * q;
    m.w32(mt + 0xac, clock);
    m.w32(mt + 0xa0, Mv.ftol(k + m.i32(mt + 0xb0) + f64(m, ONE)));
    const stop = B.randomLogged(m, mt, Mv.ftol(q * f64(m, STOP_RANGE)));
    const q2 = f64(m, TO_MIN) / f64(m, mt + 0xa0f48);
    m.w32(mt + 0x110, -1);
    const tk = m.i32(mt + 0xb0);
    m.w32(mt + 0xb4, stop);
    m.w32(mt + 0xbc, Mv.ftol(q2 + tk + f64(m, ONE)));
    {
      const a = m.i32(mt + 0x10c);
      m.w32(mt + 0x10c, a < tk ? a : tk);
    }
    TC.change(m, m.u32(m.u32(mt + 0x88) + 0x444), 4, null);
    TC.change(m, m.u32(m.u32(mt + 0x8c) + 0x444), 4, null);
    const home = m.u32(mt + 0x88);
    const v = m.u32(mt + 0x5eb8) === home ? m.u32(mt + 0x8c) : home;
    m.w32(mt + 0x5ed4, v);
    m.w32(mt + 0x5eb8, v);
    m.w32(mt + 0x5ec0, v);
    m.w32(mt + 0x5eb4, v);
    m.w32(mt + 0x5ebc, m.u32(mt + 0x5ebc) === home ? m.u32(mt + 0x8c) : home);
    let t = home;
    for (let j = 0; j < 2; j++) {
      m.w8(t + 0x4af, m.u8(t + 0x4ac));
      OL.applyTacticRoles(m, t);
      OL.setDirections(m, t);
      RK.restartPositions(m, t);
      TI.instruct(m, m.u32(t + 0x444));
      t = m.u32(mt + 0x8c + 4 * j);
    }
    OL.stampList(m, mt);
  }

  // The result codes once it is over: the side ahead (or ahead on away
  // goals, code 5) wins with 2 (7 on a second leg); level, without an
  // aggregate rule (+0x38 0x40 / 0x100) both get 9, else the side with
  // the smaller +8 wins with 8. Returns the winner's slot (0 / 1) or -1.
  function finalResult(m, mt, h, a, homeAway, awayAway) {
    const st = () => m.u32(mt + 0x90);
    const win = () => (m.u8(mt + 0x3c) !== 2 ? 2 : 7);
    if (h > a || homeAway) {
      const v = homeAway ? 5 : win();
      m.w8(st() + 0x71, v);
      m.w8(st() + 0x77, 0xa);
      return 0;
    }
    if (h < a || awayAway) {
      const v = awayAway ? 5 : win();
      m.w8(st() + 0x77, v);
      m.w8(st() + 0x71, 0xa);
      return 1;
    }
    const b = m.u32(mt + 0x38);
    if (!(b & 0x40) && !(b & 0x100)) {
      m.w8(st() + 0x71, 9);
      m.w8(st() + 0x77, 9);
      return -1;
    }
    if (m.i32(m.u32(mt + 0x88) + 8) < m.i32(m.u32(mt + 0x8c) + 8)) {
      m.w8(st() + 0x71, 8);
      m.w8(st() + 0x77, 0xa);
      return 0;
    }
    m.w8(st() + 0x77, 8);
    m.w8(st() + 0x71, 0xa);
    return 1;
  }

  // The level check at the end of extra time. Returns [home, away, home
  // ahead on away goals, away ahead on away goals]; a level score that
  // goes to penalties sets +0x6c8 to the shoot-out state (0x40001).
  // `rules8` is the rules word as the quick path holds it (null: the 2D
  // path, which reads the byte again).
  function levelAfterExtra(m, mt, rules8) {
    let h, a, ha = 0, aa = 0, toPens = false;
    if (m.u8(mt + 0x3c) === 2) {
      const home = m.u32(mt + 0x88);
      const c4 = m.i8(home + 4);
      h = (m.i8(home + 0x4ac) + c4) | 0;
      const away = m.u32(mt + 0x8c);
      const d = m.i8(away + 0x4ac);
      a = (m.i8(away + 4) + d) | 0;
      if (h === a) {
        const r = m.u32(mt + 0x38);
        if ((r & 8) && c4 !== d) {
          if (c4 > d) ha = 1; else aa = 1;
        } else if (r & 0x12) {
          toPens = true;
        }
      }
    } else {
      const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
      h = m.i8(home + 0x4ac);
      a = m.i8(away + 0x4ac);
      if (h === a && ((rules8 === null ? m.u8(mt + 0x38) : rules8) & 0x12)) toPens = true;
    }
    if (toPens) {
      m.w8(m.u32(mt + 0x90) + 0x75, 0);
      m.w8(m.u32(mt + 0x90) + 0x6f, 0);
      m.w32(mt + 0x6c8, 0x40001);
      OL.eventIfLive(m, mt, 0x2003, 0, 0);
    }
    return [h, a, ha, aa];
  }

  // ---- 008dc170 (008d1a60) MATCH: the end of extra time ------------------------------------
  // The minute is kept and the flags set; on a level score the shoot-out
  // may start (+0x6c8 0x40001). Over (+0x6c8 bit 0x20000 still set): the
  // result codes, and in the 2D match the winner's event. A golden goal
  // already scored (+0x6cd) ends it at once in the 2D match.
  function endExtraTime(m, mt) {
    const mn = P.periodMinute(m, mt, m.i32(mt + 0xac));
    const st = m.u32(mt + 0x90);
    m.w8(mt + 0x4277c, mn & 0xff);
    m.w16(st + 0xe2, mn & 0xff);
    if (m.u8(mt + 8) !== 0) {
      const rules = m.u32(mt + 0x38);
      m.w32(mt + 0x6c8, 0x220208);
      if (rules & 0x20) m.w32(mt + 0x6c8, 0x1220208);
      const [h, a, ha, aa] = levelAfterExtra(m, mt, rules & 0xff);
      eachTeamOff(m, mt, () => false);
      if (!(m.u32(mt + 0x6c8) & 0x20000)) return;
      finalResult(m, mt, h, a, ha, aa);
      return;
    }
    m.w32(mt + 0x6c8, (m.u8(mt + 0x38) & 0x20) ? 0x9220200 : 0x8220200);
    clearRestart(m, mt);
    const golden = m.u8(mt + 0x6cd) !== 0;
    m.w32(mt + 0x48, 0);
    m.w8(mt + 0x6ce, 0);
    m.w8(mt + 0xb8, 0);
    if (golden) {
      ballHome(m, mt);
      m.w32(mt + 0x6c8, 0x8220200);
      eachTeamOff(m, mt, () => true);
      goldenResult(m, mt);
      return;
    }
    ballHome(m, mt);
    const [h, a, ha, aa] = levelAfterExtra(m, mt, null);
    eachTeamOff(m, mt, () => (m.u32(mt + 0x6c8) & 0x20000) !== 0);
    if (!(m.u32(mt + 0x6c8) & 0x20000)) return;
    if (m.u8(mt + 0x41da8) !== 0) EV.addEvent(m, mt + 0x5eec, 0x2002, -1, 0, -1, 1, 0, 0, 0, -1, -1);
    const s = finalResult(m, mt, h, a, ha, aa);
    if (s < 0) return;
    A.queueEvent(m, mt, 0x2120, m.u32(mt + 0x88 + 4 * s), 0);
  }

  // ---- 008dc7f0 (008d20e0) MATCH: the shoot-out is over ------------------------------------
  // Incidents only: the period flags, the winner's result code (3, the
  // loser 0xa, both 9 when level) with its team event and a record of the
  // shoot-out score. 2D: the whistle block, the ball home, the same codes
  // and both teams walk off.
  function shootoutOver(m, mt) {
    if (m.u8(mt + 8) !== 0) {
      const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
      m.w32(mt + 0x6c8, 0x4200208);
      const h = m.i8(home + 0x4b1), a = m.i8(away + 0x4b1);
      const record = (side, ours, theirs) => {
        const c = m.i32(mt + 0xac), tk = m.i32(mt + 0xb0);
        const mn = P.periodMinute(m, mt, c);
        A.appendRecord18(m, m.u32(mt + 0x90), side, -1, 0x10, mn, tk, ours, theirs);
      };
      if (h > a) {
        m.w8(m.u32(mt + 0x90) + 0x71, 3);
        EV.teamEvent(m, m.u32(mt + 0x88), 0x2004, 0, 0);
        const aw = m.i8(m.u32(mt + 0x8c) + 0x4b1), hm = m.i8(m.u32(mt + 0x88) + 0x4b1);
        record(0, hm, aw);
        m.w8(m.u32(mt + 0x90) + 0x77, 0xa);
      } else if (h < a) {
        m.w8(m.u32(mt + 0x90) + 0x77, 3);
        EV.teamEvent(m, m.u32(mt + 0x8c), 0x2004, 0, 0);
        const hm = m.i8(m.u32(mt + 0x88) + 0x4b1), aw = m.i8(m.u32(mt + 0x8c) + 0x4b1);
        record(1, aw, hm);
        m.w8(m.u32(mt + 0x90) + 0x71, 0xa);
      } else {
        m.w8(m.u32(mt + 0x90) + 0x71, 9);
        m.w8(m.u32(mt + 0x90) + 0x77, 9);
      }
      return;
    }
    const q = m.u32(mt + 0x42408);
    m.w32(mt + 0x6c8, 0xc200200);
    m.w32(mt + 0x5edc, -1);
    if (q !== 0) { m.w8(q + 0x8a2, 0); m.w32(mt + 0x42408, 0); }
    const q2 = m.u32(mt + 0x423f8);
    m.w32(mt + 0x1ec, -1);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
    if (q2 !== 0) { m.w8(q2 + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
    m.w32(mt + 0x423e0, -1);
    m.w32(mt + 0x423dc, 0);
    m.w32(mt + 0x42420, 0);
    FM.clearTickWords(m, mt);
    ballHome(m, mt);
    const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
    m.w32(mt + 0x48, 0);
    m.w8(mt + 0x6ce, 0);
    m.w8(mt + 0xb8, 0);
    const h = m.i8(home + 0x4b1), a = m.i8(away + 0x4b1);
    const st = () => m.u32(mt + 0x90);
    if (h > a) { m.w8(st() + 0x71, 3); m.w8(st() + 0x77, 0xa); } else if (h < a) { m.w8(st() + 0x77, 3); m.w8(st() + 0x71, 0xa); } else { m.w8(st() + 0x71, 9); m.w8(st() + 0x77, 9); }
    OF.walkOff(m, m.u32(mt + 0x88));
    OF.walkOff(m, m.u32(mt + 0x8c));
  }

  // ---- 0095e450 (00952120) MATCH_TEAM: take a goal back -----------------------------------
  // Undoes the counts a goal raised: the team's goals, its record's goals
  // for and the opponent's against, and the side's goals in MATCH_STATS
  // (the extra-time column with +0x6c8 bit 0x20, and the two-leg column
  // on a second leg).
  function unscore(m, t) {
    const dec = a => m.w8(a, m.u8(a) - 1);
    dec(t + 0x4ac);
    dec(m.u32(t + 0x628) + 9);
    dec(m.u32(m.u32(t + 0x28) + 0x628) + 0xb);
    const mt = m.u32(t + 0x62c);
    const flags = m.u32(mt + 0x6c8);
    const st = m.u32(mt + 0x90);
    const side = m.i8(t + 0x27);
    dec((flags & 0x20) ? (st + 6 * side + 0x6e) >>> 0 : (st + 6 * (side + 0x12)) >>> 0);
    const mt2 = m.u32(t + 0x62c);
    if (m.u8(mt2 + 0x3c) === 2) dec((m.u32(mt2 + 0x90) + 6 * m.i8(t + 0x27) + 0x70) >>> 0);
  }

  // ---- 009643f0 (00958200) MATCH_TEAM: line up the penalty takers -------------------------
  // Eleven times the restart-taker choice for a penalty; each one chosen
  // joins the list +0x5a4 (+0x5a4 count +0x5d0), is marked (+0xa94) and,
  // in the 2D match, walks to the waiting spot (pitch centre, from +0x5d8 /
  // +0x5dc, plus -100..99 each way); +0xc4 keeps the latest arrival.
  function lineUpTakers(m, t) {
    {
      const mt = m.u32(t + 0x62c);
      if (m.u8(mt + 8) === 0) {
        m.w32(t + 0x5d8, m.u32(m.u32(mt + 0x7c) + 0x10));
        m.w32(t + 0x5dc, m.u32(m.u32(mt + 0x7c) + 0x14));
      }
    }
    for (let k = 0; k < 11; k++) {
      const p = RT.pickRestartTaker(m, t, 1);
      if (p === 0) continue;
      m.w32(t + 0x5a4 + 4 * m.i32(t + 0x5d0), p);
      m.w32(t + 0x5d0, (m.i32(t + 0x5d0) + 1) | 0);
      m.w8(p + 0xa94, 1);
      if (m.u8(m.u32(t + 0x62c) + 8) !== 0) continue;
      const x = (R.randRangeLogged(m, p, -100, 100) + m.i32(t + 0x5d8)) | 0;
      const y = (R.randRangeLogged(m, p, -100, 100) + m.i32(t + 0x5dc)) | 0;
      PA.runTo(m, p, x, y, 0x1e, 0x10);
      const mt = m.u32(t + 0x62c);
      const c = m.i32(mt + 0xc4), s = m.i32(p + 0x34);
      m.w32(mt + 0xc4, c > s ? c : s);
    }
  }

  // ---- 00401270 (00401260) STRING: construct from text, with the keeping vtable ------------
  function stringKeep(m, s, text) {
    SA.construct(m, s, text);
    m.w32(s, VT_STRING_KEEP);
    return s;
  }

  const api = { nextTaker, shootoutKick, extraTime, endExtraTime, shootoutOver, unscore, lineUpTakers, stringKeep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterSim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
