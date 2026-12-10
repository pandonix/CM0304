// Phase P3, streams SIM2 and SIM3: the match loop MATCH::simulate
// (008e3100, 4.1.0 008d88f0), ported from cm0304.exe 4.1.5 and compared with it tick by
// tick (tools/match-oracle/groups_p3sim2.py, tick_shadow.py).
//
// simulate(m, mt, mode, a3, a4, a5, a6) plays ticks of the MATCH `mt` and
// returns how many ticks passed (MATCH +0xb0 now minus at the call). The
// game's driver calls it once with mode 5 for the whole match; mode 0 plays
// exactly one tick. The other modes stop after a span of play (1: 0x28
// ticks, 2/3: 0x1e0, 6: a span of clock (a4 minutes, a5 seconds) in the
// period a3 names, 7: while the step bit 1 is on, 8: only while the clock
// runs); a6 (not -1) stops at that tick. Mode 0, 1 and 4 also return as
// soon as a period ends.
//
// One tick, in the original's order:
//   A  clear the random logger, guard against an endless match, the
//      squads' checksum, then either
//   B  the clock is stopped (+0x6c8 0x4020000 clear): the substitutions
//      queue, and at the stop tick the shoot-out (0x40000 starts it,
//      0x80000 kicks, 0x100000 ends it), or
//   C  the clock runs: the end of a period (half time, full time, extra
//      time, its end) when the period's tick is reached, else
//   D  the 8-tick upkeep (team pressure 0x598), the substitutions queue,
//      the skip of quiet ticks, a goal being undone, the kick-off
//      (+0x6c8 bit 1: managers, team instructions);
//   E  the ball: in play or over a line (keep_in_play), the referee's
//      advantage (MATCH +0x78 +0x88 / +0x90), who restarts and where;
//   F  the referee's held decision (F1), or the switch on keep_in_play's
//      result (F2, jump table 008e87ac: 1/2 goal lines, 3 touch, 5/4 a
//      goal, else a ball stopped dead);
//   G  the people of the step (+0x426a0) act: in play the officials, every
//      person's hub and action; with play stopped (0x200 clear) the taker
//      and the ball fetched back, the referee's queued decisions (+0x100,
//      queue B +0x42550 / +0x108, queue A +0x4242c / +0x104) and, when all
//      is ready, the restart itself (version gates 0xd1, 0xdc, 0xdd);
//   H  the end of the tick: the clock (+0xac) and the tick (+0xb0).
//
// Stack locals the callees write through pointers stand in as cells
// outside the match memory: 0xfffff800 (positionNow4's outputs in E,
// foul_code's "late" byte in F1) and 0xfffff000 (the STRING built for
// 008cdba0 in D). The original's stack bytes +0x11..+0x13 (keep_in_play's
// result, then G's "all ready" / "restart tick not handled" flags and a
// substitutions count) are plain variables here.
//
// Fields (MATCH unless said otherwise), beyond outer-leaves.js and
// outer-sim.js: +0x6c8 the state bits (0x200 ball in play, 0x400 a
// restart is set, 0x20000 the clock runs, 0x10/0x20 first/extra time,
// 0x40/0x80 its first/second half, 0x8000000 / 0x10000000 a period's end
// is pending); +0xb0 the tick, +0xac the clock, +0xbc the next step's
// tick, +0xc0 the last step's tick, +0xa0 the period's end, +0xb4 the
// stoppage time, +0xb8 stoppage drawn; +0x100..+0x10c the referee's
// queued ticks; +0x5ec0 / +0x5ec4 the restart's team and kind;
// +0x5ed4 the side in possession; +0x5edc the restart's tick;
// +0x4269c the player sent to fetch the ball; +0x42424 the taker.
//
// Not ported here (by decision S1): quick-result mode (MATCH +8,
// 008ddcf0) throws.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Ca = node ? require('./cached.js') : root.CMCached;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const PE = node ? require('./person.js') : root.CMPerson;
  const EV = node ? require('./events.js') : root.CMEvents;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;
  const OM = node ? require('./outer-mid.js') : root.CMOuterMid;
  const OT = node ? require('./outer-late.js') : root.CMOuterLate;
  const OD = node ? require('./outer-duels.js') : root.CMOuterDuels;
  const OA = node ? require('./outer-actors.js') : root.CMOuterActors;
  const OF = node ? require('./outer-flow.js') : root.CMOuterFlow;
  const OSt = node ? require('./outer-strings.js') : root.CMOuterStrings;
  const OX = node ? require('./outer-match.js') : root.CMOuterMatch;
  const OS = node ? require('./outer-sim.js') : root.CMOuterSim;
  const PU = node ? require('./player-upkeep.js') : root.CMPlayerUpkeep;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const FL = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const FH = node ? require('./fourc-helpers.js') : root.CMFourCHelpers;
  const GI = node ? require('./fourc-giant.js') : root.CMFourCGiant;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const SL = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const PH = node ? require('./player-hub.js') : root.CMPlayerHub;
  const AC = node ? require('./action.js') : root.CMAction;
  const RS = node ? require('./restart-setup.js') : root.CMRestartSetup;
  const RT = node ? require('./restart-taker.js') : root.CMRestartTaker;
  const RK = node ? require('./restart-kickoff.js') : root.CMRestartKickoff;
  const RD = node ? require('./referee-decision.js') : root.CMRefereeDecision;
  const MN = node ? require('./mentality.js') : root.CMMentality;
  const TI = node ? require('./team-instructions.js') : root.CMTeamInstructions;
  const TC = node ? require('./tactical-change.js') : root.CMTacticalChange;
  const O = node ? require('./positions.js') : root.CMPositions;
  const { div, rem, mul } = C;

  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }
  const ftol = O.ftol;

  // doubles and texts of the 4.1.5 image (read at run time)
  const ONE = 0x00ab62b8;           // 1.0
  const D480 = 0x00c42878;          // 480: ticks of a minute at scale 1
  const STOP_A = 0x00c42f30, STOP_B = 0x00aff000;   // the stoppage step (two factors)
  const STOP_C = 0x00c17558, STOP_D = 0x00c42f28;   // the stoppage offset (two factors)
  const STOP_SHOW = 0x00be8b00;     // stoppage shown in the event (factor)
  const PRESS_AGE = 0x00c42ba8;     // age of the pressure event, at scale 1
  const OUT_ADD = 0x00bea598;       // stoppage added when the ball leaves play, at scale 1
  const POSS_A = 0x00c42ee8, POSS_B = 0x00c175e0;   // the possession average's two factors
  const TXT_BEFORE_HOME = 0x00c42f10, TXT_AFTER_HOME = 0x00c42f00, TXT_AFTER_AWAY = 0x00c42ef0;
  const RUNNING = 0x00d2a98f;       // a global byte: 0 stops the loop
  const G_DRAW_A = 0x00dbf118, G_DRAW_B = 0x00dbf11c;  // globals the original keeps draws in
  const G_GAP = 0x00ea5a8c;         // global: the taker's distance to the throw-in spot
  const G_EVENTS = 0x00eecad4, G_MARKS = 0x00eecad8;   // global counters
  const STEP_ARRAY_VT = 0x00be8d68; // the random logger's vtable

  const SCALE = 0xa0f48;            // MATCH: the double ticks-per-tick scale

  class NotPorted extends Error {}

  // ---- small helpers ---------------------------------------------------------------------
  const rb = (m, mt, n) => B.randomLogged(m, mt, n | 0);
  const other = (m, mt) => B.otherTeam(m, mt) >>> 0;
  const evTeam = (m, t, code) => { EV.teamEvent(m, t, code, 0, 0); };
  const evPlayer = (m, p, code) => { EV.playerEvent(m, p, code, 0, 0); };
  const ballOf = (m, mt) => m.u32(mt + 0x68);
  const tick = (m, mt) => m.i32(mt + 0xb0);
  const run = (m, mt, p) => PA.runTo(m, p, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), OL.managedPace(m, p), 0x10);
  const plan = (m, p, x, y) => { PA.planPath(m, p, x | 0, y | 0, 0x96, 0x10, -1, 0); };

  // The random logger's vf6 (1, 1) (0047b200): empty it.
  function clearLogger(m, log) {
    if (m.u32(log) !== STEP_ARRAY_VT) throw new NotPorted(`random logger with vtable ${m.u32(log).toString(16)} not ported`);
    const s = m.u32(log + 4);
    if (s !== 0) { m.free(s); m.w32(log + 4, 0); }
    m.w32(log + 8, 0);
    m.w32(log + 0xc, 0);
  }

  // A STRING made from a text on the stack (00401270) and handed by value
  // to 008cdba0, which destroys it: only its heap effects remain.
  // A view of memory with n bytes of cells at LO standing in for the
  // original's stack locals (outside the match memory).
  function cells(m, LO, n) {
    const buf = new DataView(new ArrayBuffer(n));
    const at = a => { const o = ((a >>> 0) - LO) >>> 0; return o < n ? o : -1; };
    const f = Object.create(m);
    f.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : buf.getUint8(o); };
    f.i8 = a => { const o = at(a); return o < 0 ? m.i8(a) : buf.getInt8(o); };
    f.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : buf.getUint16(o, true); };
    f.i16 = a => { const o = at(a); return o < 0 ? m.i16(a) : buf.getInt16(o, true); };
    f.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : buf.getUint32(o, true); };
    f.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : buf.getInt32(o, true); };
    f.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else buf.setUint8(o, v & 0xff); };
    f.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else buf.setUint16(o, v & 0xffff, true); };
    f.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else buf.setUint32(o, v >>> 0, true); };
    for (const k of ['malloc', 'alloc', 'realloc', 'free']) f[k] = (...x) => m[k](...x);
    return { f, buf };
  }
  function stackString(m, text) {
    const LO = 0xfffff000;
    const { f, buf } = cells(m, LO, 12);
    OS.stringKeep(f, LO, text);
    OL.dropString(m, buf.getUint32(0, true), buf.getUint32(4, true), buf.getUint32(8, true));
  }

  // Control results of one pass of the loop body.
  const END = 1;          // 008e8648: the end of the tick (clock, tick, the mode's stop)
  const RET0_INC = 2;     // 008e3c7c: tick + 1, return 0
  const RET0 = 3;         // return 0
  const ELAPSED = 4;      // 008e8693: return the ticks played
  const ADV_END = -1;     // advantage(): the tick ends (a goal); its other results are the hold byte 0/1

  // ---- A: the start of a tick (008e3142) ----------------------------------------------------
  function tickBody(m, mt, st) {
    if (m.u8(RUNNING) === 0) return ELAPSED;
    const log = m.u32(mt + 0x427a8);
    if (log !== 0) clearLogger(m, log);
    const t0 = m.i32(mt + 0xb0);
    m.w8(mt + 0x41e24, 0);
    m.w8(mt + 0x6cc, 0);
    if (t0 > 96000) {
      // an endless match: stop it as abandoned
      m.w32(mt + 0x6c8, 8);
      if (m.u32(mt + 0x90) !== 0) {
        m.w8(m.u32(mt + 0x90) + 0x6c, 2);
        m.w8(m.u32(mt + 0x90) + 0x72, 1);
        m.w8(m.u32(mt + 0x90) + 0x71, 1);
        m.w8(m.u32(mt + 0x90) + 0x77, 0xa);
      }
      return RET0;
    }
    if (m.u8(mt + 0x5ee8) !== 0) {
      m.w8(m.u32(mt + 0x8c) + 0x5a0, 0);
      m.w8(m.u32(mt + 0x88) + 0x5a0, 0);
      m.w8(mt + 0x5ee8, 0);
    }
    const ha = OL.squadChecksum(m, m.u32(mt + 0x88));
    const hb = OL.squadChecksum(m, m.u32(mt + 0x8c));
    m.w32(mt + 0x42780, m.u32(mt + 0x42780) ^ ha ^ hb);
    if (st.mode === 8 && (m.u32(mt + 0x6c8) & 0x20000) === 0) return RET0;
    const fl = m.u32(mt + 0x6c8);
    if ((fl & 0x4020000) !== 0) return clockRuns(m, mt, st, fl);
    return clockStopped(m, mt, fl);
  }

  // ---- B: the clock is stopped (008e31fe) ---------------------------------------------------
  function clockStopped(m, mt, fl) {
    if ((fl & 0x40000) !== 0) OT.playChanges(m, mt);
    if (m.i32(mt + 0x4318c) === -1) return END;
    if (m.i32(mt + 0xb0) < m.i32(mt + 0xbc)) return END;
    const ball = ballOf(m, mt);
    B.stampTick(m, ball);
    B.pointNow(m, ballOf(m, mt), { x: mt + 0x6d0, y: mt + 0x6d4, h: mt + 0x6d8, tag: mt + 0x6dc });
    PU.squadUpkeep(m, m.u32(mt + 0x88));
    OL.updateRunners(m, m.u32(mt + 0x88));
    PU.squadUpkeep(m, m.u32(mt + 0x8c));
    OL.updateRunners(m, m.u32(mt + 0x8c));
    const f = m.u32(mt + 0x6c8);
    if ((f & 0x40000) !== 0) { shootoutStart(m, mt); return END; }
    if ((f & 0x80000) !== 0) return shootoutStep(m, mt);
    if ((f & 0x100000) !== 0) {
      OS.shootoutOver(m, mt);
      OM.shownCondition(m, mt);
    }
    return END;
  }

  // 008e3299: the shoot-out begins: both sides' scores cleared, a coin for
  // the end, the takers lined up, the ball on the spot and the referee to
  // it.
  function shootoutStart(m, mt) {
    m.w8(m.u32(mt + 0x8c) + 0x4b1, 0);
    m.w8(m.u32(mt + 0x88) + 0x4b1, 0);
    m.w32(mt + 0xc4, m.i32(mt + 0xb0));
    m.w8(mt + 0x4268c, rb(m, mt, 2) > 0 ? 1 : 0);
    OS.lineUpTakers(m, m.u32(mt + 0x88));
    OS.lineUpTakers(m, m.u32(mt + 0x8c));
    const st = m.u32(mt + 0x7c);
    if (m.u8(mt + 0x4268c) === 0) {
      m.w32(mt + 0x6e0, m.i32(st + 0x10));
      m.w32(mt + 0x6e4, 0x78);
    } else {
      m.w32(mt + 0x6e0, m.i32(st + 0x10));
      m.w32(mt + 0x6e4, (m.i32(st + 8) - 0x78) | 0);
    }
    const y = m.i32(mt + 0x6e4);
    const x = (m.i32(st + 0x10) - 0x64) | 0;
    PA.planPath(m, m.u32(mt + 0x78), x, y, 0x1e, 0x10, -1, 0);
    const f = m.u32(mt + 0x6c8);
    const nt = (m.i32(mt + 0xb0) + 1) | 0;
    m.w8(mt + 0x42694, 1);
    m.w32(mt + 0xbc, nt);
    m.w32(mt + 0x6c8, ((f - 0x40000) | 0x80000) >>> 0);
  }

  // A shoot-out record of the kick (kind 7 scored, 8 missed) in the
  // MATCH_STATS list (008c2520): taker's side and slot, kind, the period
  // minute, the tick.
  function kickRecord(m, mt, kind) {
    const t = m.i32(mt + 0xb0);
    const p = m.u32(mt + 0x42698);
    const minute = P.periodMinuteNow(m, mt);
    A.appendRecord18(m, m.u32(mt + 0x90), m.u8(p + 0x74), m.u8(p + 0x830), kind, minute, t, -1, -1);
    return p;
  }

  // A missed kick: the record, the taker's event and, when he took the
  // last shot himself, the shot comment of 008ce980.
  function kickMissed(m, mt, checkShooter) {
    const p = kickRecord(m, mt, 8);
    EV.playerEvent(m, m.u32(mt + 0x42698), 0x2008, 0, 0);
    const q = m.u32(mt + 0x42698);
    if (checkShooter && m.u32(mt + 0x42420) === q) {
      const code = OM.shotOutcome(m, mt, 1);
      SH.playerSideEvent(m, mt, code, q, 0, 0);
    }
    return p;
  }

  // The side `t` has won the shoot-out: the winners gather round `who`,
  // the team event, and the shoot-out ends at the restart tick.
  function shootoutWon(m, mt, t, who) {
    OT.gather(m, t, who >>> 0);
    shootoutDone(m, mt, t);
  }
  function shootoutDone(m, mt, t) {
    EV.teamEvent(m, t, 0x2004, 0, 0);
    const f = m.u32(mt + 0x6c8);
    const at = m.i32(mt + 0x5edc);
    m.w32(mt + 0x6c8, ((f - 0x80000) | 0x100000) >>> 0);
    m.w32(mt + 0xbc, at);
  }
  // Next kick: wait for the ball's path to end.
  function nextKick(m, mt) {
    m.w8(mt + 0x42694, 1);
    m.w32(mt + 0xbc, (B.lastTick(m, ballOf(m, mt)) + 8) | 0);
  }

  // After a miss (kicks left already counted down): decided, or the next kick.
  function afterMiss(m, mt) {
    const away = m.u32(mt + 0x8c);
    const a1 = m.i8(away + 0x4b1);
    const home = m.u32(mt + 0x88);
    const a2 = m.i8(away + 0x4b2);
    const h1 = m.i8(home + 0x4b1);
    if (h1 > ((a1 + a2) | 0)) {
      shootoutWon(m, mt, m.u32(mt + 0x88), A.sidePlayer(m, m.u32(mt + 0x42698)));
      return END;
    }
    const h2 = m.i8(home + 0x4b2);
    if (a1 <= ((h2 + h1) | 0)) { nextKick(m, mt); return END; }
    const side = A.sidePlayer(m, m.u32(mt + 0x42698));
    OT.gather(m, m.u32(mt + 0x8c), side >>> 0);
    shootoutDone(m, mt, m.u32(mt + 0x8c));
    return END;
  }

  // 008e3382: a shoot-out kick on its way (0x80000).
  function shootoutStep(m, mt) {
    if (m.u8(mt + 0x42694) !== 0) { OS.shootoutKick(m, mt); return END; }
    const r = B.keepInPlay(m, ballOf(m, mt), mt + 0x6d0, mt + 0x6d4) << 24 >> 24;
    if (r >= 1 && r <= 3) {
      // over a line: missed
      kickMissed(m, mt, true);
      const p = m.u32(mt + 0x42698);
      const t = m.u32(p + 0x6c);
      m.w8(t + 0x4b2, m.u8(t + 0x4b2) - 1);
      return afterMiss(m, mt);
    }
    if (r === 4 || r === 5) {
      // scored
      kickRecord(m, mt, 7);
      let t = m.u32(m.u32(mt + 0x42698) + 0x6c);
      m.w8(t + 0x4b1, m.u8(t + 0x4b1) + 1);
      const ts = m.u32(m.u32(m.u32(mt + 0x42698) + 0x6c) + 0x628);
      m.w8(ts + 0xa, m.u8(ts + 0xa) + 1);
      t = m.u32(m.u32(mt + 0x42698) + 0x6c);
      m.w8(t + 0x4b2, m.u8(t + 0x4b2) - 1);
      const side = m.i8(m.u32(mt + 0x42698) + 0x74);
      const sa = (m.u32(mt + 0x90) + side * 6 + 0x6f) >>> 0;
      m.w8(sa, m.u8(sa) + 1);
      const away = m.u32(mt + 0x8c);
      const a1 = m.i8(away + 0x4b1);
      const home = m.u32(mt + 0x88);
      const a2 = m.i8(away + 0x4b2);
      const h1 = m.i8(home + 0x4b1);
      if (h1 > ((a2 + a1) | 0)) {
        OT.gather(m, home, m.u32(mt + 0x42698));
        EV.playerEvent(m, m.u32(mt + 0x42698), 0x2001, 0, 0);
        shootoutDone(m, mt, m.u32(mt + 0x88));
        return END;
      }
      if (a1 > ((m.i8(home + 0x4b2) + h1) | 0)) {
        OT.gather(m, away, m.u32(mt + 0x42698));
        EV.playerEvent(m, m.u32(mt + 0x42698), 0x2001, 0, 0);
        shootoutDone(m, mt, m.u32(mt + 0x8c));
        return END;
      }
      EV.playerEvent(m, m.u32(mt + 0x42698), 0x2001, 0, 0);
      nextKick(m, mt);
      return END;
    }
    // still in play
    const ball = ballOf(m, mt);
    const t0 = m.i32(mt + 0xb0);
    if (m.i32(ball + 0x3ef8) === t0 && m.u8(ball + 0x3f06) === 0 && m.i32(ball + 0x3ef0) === 0) {
      kickMissed(m, mt, true);           // stopped dead on this tick
      return missedCountDown(m, mt);
    }
    const sh = m.u32(mt + 0x42420);
    let dead = false;
    if (sh !== 0 && sh !== m.u32(mt + 0x42698)) {
      if (m.i32(ball + 0x3ef0) === 0) dead = true;    // someone else touched it
    }
    if (!dead && m.i32(ball + 8) === t0) dead = true;   // its path ends now
    if (dead) { kickMissed(m, mt, false); return missedCountDown(m, mt); }
    // the kick is on its way: taker and keeper keep going
    P.updateRunner(m, m.u32(mt + 0x42698));
    P.updateRunner(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
    const p = m.u32(mt + 0x42698);
    const keeperMoves = () => {
      if (!Q.ballFlag3f20(m, ballOf(m, mt))) return false;
      return m.i32(A.sidePlayer(m, p) + 0x9c8) <= m.i32(mt + 0xb0);
    };
    if (m.i32(p + 0x9c8) > m.i32(mt + 0xb0) || Q.ballFlag3f20(m, ballOf(m, mt))) {
      if (!keeperMoves()) return END;
      GI.giant(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
      AC.action(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
      return END;
    }
    if (m.u8(p + 0x8a1) !== 0) {
      PH.hub(m, p, 0);
      GI.giant(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
      AC.action(m, m.u32(mt + 0x42698));
      AC.action(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
      return END;
    }
    if (p === m.u32(mt + 0x42424)) {
      // the taker is ready: the kick's event by the state of the score
      const own = m.u32(p + 0x6c);
      const mine = (m.i8(own + 0x4b2) + m.i8(own + 0x4b1)) | 0;
      const opp = m.u32(p + 0x70);
      if (mine === m.i8(opp + 0x4b1)) {
        EV.playerEvent(m, p, 0x2005, 0, 0);
        RS.takerReady(m, m.u32(mt + 0x42698), 1);
        return END;
      }
      const opp2 = m.u32(p + 0x70);
      const theirs = (m.i8(opp2 + 0x4b2) + m.i8(opp2 + 0x4b1)) | 0;
      const own2 = m.u32(p + 0x6c);
      if (((m.i8(own2 + 0x4b1) + 1) | 0) > theirs) {
        EV.playerEvent(m, p, 0x2006, 0, 0);
        RS.takerReady(m, m.u32(mt + 0x42698), 1);
        return END;
      }
      EV.playerEvent(m, p, 0x1f7f, 0, 0);
      RS.takerReady(m, m.u32(mt + 0x42698), 0);
      return END;
    }
    GI.giant(m, A.sidePlayer(m, p) >>> 0);
    AC.action(m, A.sidePlayer(m, m.u32(mt + 0x42698)) >>> 0);
    return END;
  }

  // 008e3720: a miss counts a kick off; decided, or the next kick.
  function missedCountDown(m, mt) {
    const t = m.u32(m.u32(mt + 0x42698) + 0x6c);
    m.w8(t + 0x4b2, m.u8(t + 0x4b2) - 1);
    return afterMiss(m, mt);
  }

  // ---- C: the clock runs (008e390f): the end of a period -----------------------------------
  // a6..a3 test of mode 6: does the period a3 names match the state bits
  // (a3 < 2 first half, 2 second half, 3 first half of extra time, 4+ its
  // second half)?
  function periodMatches(a3, f) {
    if (a3 < 2) return (f & 0x10) !== 0 && (f & 0x40) !== 0;
    if (a3 === 2) return (f & 0x10) !== 0 && (f & 0x80) !== 0;
    if (a3 === 3) return (f & 0x20) !== 0 && (f & 0x40) !== 0;
    return (f & 0x20) !== 0 && (f & 0x80) !== 0;
  }

  function clockRuns(m, mt, st, fl) {
    if (m.i32(mt + 0x48) !== 0) return play(m, mt, st);
    const d = f64(m, D480) / f64(m, mt + SCALE);
    const t = m.i32(mt + 0xb0);
    if ((m.i32(mt + 0xa0) - d) < t && m.u8(mt + 0xb8) === 0 && (~fl & 0x200) !== 0 &&
        t > m.i32(mt + 0x100) && t > m.i32(mt + 0x108) && t > m.i32(mt + 0x104) && t > m.i32(mt + 0x10c) &&
        m.u32(mt + 0x1f8) === 0 && ((fl & 0x400) === 0 || t > ((m.i32(mt + 0x5edc) + 0x28) | 0))) {
      // the last minute of the period: draw the stoppage time once
      if (m.u16(mt + 6) >= 0xd4) {
        m.w32(mt + 0xb4, (m.i32(mt + 0xb4) + rb(m, mt, ftol(d))) | 0);
        if (OL.flag80Only(m, mt)) {
          const d2 = f64(m, D480) / f64(m, mt + SCALE);
          m.w32(mt + 0xb4, (m.i32(mt + 0xb4) + rb(m, mt, ftol(d2))) | 0);
        }
      }
      const r = f64(m, ONE) / f64(m, mt + SCALE);
      const step = ftol(f64(m, STOP_A) * r * f64(m, STOP_B));
      const off = ftol(r * f64(m, STOP_C) * f64(m, STOP_D));
      const v = mul(div((m.i32(mt + 0xb4) - off) | 0, step), step);
      m.w8(mt + 0xb8, 1);
      m.w32(mt + 0xb4, v);
      const f = m.u32(mt + 0x6c8);
      if ((f & 0x10) !== 0 && (f & 0xc0) !== 0) {
        const shown = ftol(v * f64(m, mt + SCALE) * f64(m, STOP_SHOW));
        m.w32(mt + 0x110, shown);
        OL.eventIfLive(m, mt, 0x21c1, shown, 0);
      }
    }
    // the tick the period ends at
    let e = (m.i32(mt + 0xb4) + m.i32(mt + 0xa0)) | 0;
    for (const o of [0x100, 0x108, 0x104]) { const q = (m.i32(mt + o) + 0x30) | 0; if (e <= q) e = q; }
    if (holdPeriod(m, mt)) { const q = (m.i32(mt + 0xb0) + 0x50) | 0; if (e <= q) e = q; }
    const now = m.i32(mt + 0xb0);
    if (now <= e && m.u8(mt + 0x6cd) === 0 && (m.u32(mt + 0x6c8) & 0x18000000) === 0) return play(m, mt, st);
    const f = m.u32(mt + 0x6c8);
    if ((f & 0x8000000) !== 0) {
      if (now < m.i32(mt + 0xbc)) return END;
      m.w32(mt + 0x6c8, (m.u32(mt + 0x6c8) | 8) >>> 0);
      OM.shownCondition(m, mt);
      m.w8(mt + 0x5ee8, 1);
      return RET0_INC;
    }
    if ((f & 0x10000000) !== 0) {
      if (now < m.i32(mt + 0xbc)) return END;
      const nt = m.i32(mt + 0xa4);
      m.w32(mt + 0x6c8, (f & 0xefffffff) >>> 0);
      m.w32(mt + 0xbc, nt);
      m.w8(mt + 0x5ee8, 1);
      return END;
    }
    if (m.u8(mt + 0x6cd) !== 0) {
      const at = m.i32(mt + 0x5edc);
      if (now < at) { m.w32(mt + 0xbc, at); return END; }
    }
    if ((f & 0x10) !== 0 && (f & 0x40) !== 0) OX.halfTime(m, mt);
    else if ((f & 0x10) !== 0 && (f & 0x80) !== 0) OX.fullTime(m, mt);
    else if ((f & 0x20) !== 0 && (f & 0x40) !== 0) OS.extraTime(m, mt);
    else if ((f & 0x20) !== 0 && (f & 0x80) !== 0) OS.endExtraTime(m, mt);
    const t2 = m.i32(mt + 0xb0);
    m.w8(mt + 0x5ee8, 1);
    m.w32(mt + 0xa8, t2);
    OT.playChanges(m, mt);
    const f2 = m.u32(mt + 0x6c8);
    if ((f2 & 0x18000000) !== 0) { m.w8(mt + 0x5ee8, 0); return END; }
    const mode = st.mode;
    if (mode === 8) return (f2 & 0x20000) !== 0 ? END : RET0_INC;
    if (mode !== 5 && mode !== 6) return RET0_INC;
    if (mode === 6 && periodMatches(st.a3, f2)) {
      const r = f64(m, ONE) / f64(m, mt + SCALE);
      const el = (m.i32(mt + 0xac) - st.clock0) | 0;
      const span = (mul(st.a4, 0x1e0) + (st.a5 << 3)) * r;
      if (span <= el) return RET0_INC;
    }
    return mode === 0 || mode === 1 || mode === 4 ? RET0_INC : END;
  }

  // 008e3ad5: keep the period going at least 0x50 more ticks while a
  // restart or a chance is under way.
  function holdPeriod(m, mt) {
    if (Q.queryDF0(m, mt)) return true;
    if (Q.queryD50(m, mt) || Q.queryCE0(m, mt)) {
      const t = m.u32(mt + 0x5ec0);
      if (t === 0) return true;
      if (!Ca.teamCompare(m, t, 0, true)) return true;
    }
    const k = m.i32(ballOf(m, mt) + 0x3f10);
    if (k === 0x138 || k === 0x139 || k === 0x13a || k === 0x13b) return true;
    const now = m.i32(mt + 0xb0);
    if (m.i32(mt + 0x5ed0) > ((now - 8) | 0)) return true;
    if ((m.u32(mt + 0x6c8) & 0x400) !== 0 && m.i32(mt + 0x5edc) > now) return true;
    for (const o of [0x42408, 0x423f8]) {
      const p = m.u32(mt + o);
      if (p === 0) continue;
      if (m.u8(p + 0x9c1) !== 0 && A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) return true;
      if (m.u8(m.u32(mt + o) + 0x9c0) !== 0) return true;
    }
    const ball = ballOf(m, mt);
    if (Q.ballFlag3f20(m, ball)) { const c = m.i32(ball + 0x3f10); if (c >= 0x12c && c <= 0x13c) return true; }
    if (Q.ballFlag3f20(m, ball)) { const c = m.i32(ball + 0x3f10); if (c >= 0x320 && c < 0x326) return true; }
    return false;
  }

  // ---- D: the play of a running clock (008e3e36) --------------------------------------------
  const queued = (m, mt, t) => t === m.i32(mt + 0x100) || t === m.i32(mt + 0x108) || t === m.i32(mt + 0x104);

  function play(m, mt, st) {
    let t = m.i32(mt + 0xb0);
    if ((t & 7) === 0) {
      // every 8 ticks: the teams' pressure (+0x598) moves with possession
      let s = m.i32(mt + 0xa0f88);
      let q = div(0x9c4, s);
      A.addTeam598(m, m.u32(mt + 0x88), (s - div((0x1388 - m.i32(mt + 0x427a4)) | 0, q)) | 0);
      s = m.i32(mt + 0xa0f88);
      q = div(0x9c4, s);
      A.addTeam598(m, m.u32(mt + 0x8c), (s - div((m.i32(mt + 0x427a4) - 0x1388) | 0, q)) | 0);
      const f = m.u32(mt + 0x6c8);
      // with bit 0x200 clear (008e3ee3 tests the inverted flags; SIM4 fix)
      if ((f & 0x200) === 0 && !Q.queryDA0(m, mt) && (f & 0x400) === 0) {
        const home = m.u32(mt + 0x88);
        let side = 0;
        if (m.i32(home + 0x598) > 0xbb8) side = m.u32(mt + 0x8c);
        else if (m.i32(m.u32(mt + 0x8c) + 0x598) > 0xbb8) side = home;
        if (side !== 0 && m.u8(mt + 0x41da8) !== 0) {
          const age = ftol(f64(m, PRESS_AGE) / f64(m, mt + SCALE));
          if (!A.recentEvent(m, mt, 0x2201, age)) evTeam(m, side === home ? home : m.u32(mt + 0x8c), 0x2201);
        }
      }
    }
    OT.playChanges(m, mt);
    if (m.i32(mt + 0x4318c) === -1) return END;
    t = m.i32(mt + 0xb0);
    if (!queued(m, mt, t)) {
      // skip quiet ticks: nothing due on this one
      if (m.u8(mt + 0xec) !== 0 && t < ((m.i32(ballOf(m, mt) + 0x10) - 1) | 0) &&
          t !== m.i32(mt + 0x1ec) && t !== m.i32(mt + 0x423e0) &&
          m.u32(mt + 0x43190 + 4 * t) === 0 && rem(t, 5) !== 0) {
        const a = m.u32(mt + 0x42408);
        if (a === 0 || m.i32(a + 0x34) > m.i32(mt + 0x1ec)) {
          const d = m.u32(mt + 0x423dc);
          if (d === 0 || m.i32(d + 0x34) > m.i32(mt + 0x423e0) || m.i32(d + 0x8f4) === 0x1a4) return END;
        }
      }
      if (t < m.i32(mt + 0xbc)) {
        if ((m.u32(mt + 0x6c8) & 1) !== 0 || m.u32(mt + 0x48) !== 0 || m.u32(mt + 0x43190 + 4 * t) === 0) return END;
      } else if (m.u32(mt + 0x48) !== 0) {
        OS.unscore(m, m.u32(mt + 0x48));
      }
    }
    const kickOff = (m.u32(mt + 0x6c8) & 1) !== 0;
    m.w8(mt + 0xec, 0);
    if (kickOff) {
      // the kick-off: ball on the spot, managers' mentality and instructions
      m.w32(mt + 0xdc, (m.i32(mt + 0xdc) + 1) | 0);
      const pitch = m.u32(mt + 0x7c);
      B.placeAt(m, ballOf(m, mt), m.i32(pitch + 0x10), m.i32(pitch + 0x14), 0);
      OL.stopPlay(m, mt, 0x400);
      MN.update(m, m.u32(m.u32(mt + 0x88) + 0x444));
      MN.update(m, m.u32(m.u32(mt + 0x8c) + 0x444));
      stackString(m, TXT_BEFORE_HOME);
      TI.instruct(m, m.u32(m.u32(mt + 0x88) + 0x444));
      stackString(m, TXT_AFTER_HOME);
      TI.instruct(m, m.u32(m.u32(mt + 0x8c) + 0x444));
      stackString(m, TXT_AFTER_AWAY);
      m.w32(mt + 0x42680, 1);
    }
    if ((m.u32(mt + 0x6c8) & 0x20000) === 0) return END;
    return ballBlock(m, mt, st);
  }

  // ---- E: the ball, the advantage, possession (008e414a) ------------------------------------
  function ballBlock(m, mt, st) {
    let hold = 0;
    const ball = ballOf(m, mt);
    B.stampTick(m, ball);
    B.pointNow(m, ballOf(m, mt), { x: mt + 0x6d0, y: mt + 0x6d4, h: mt + 0x6d8, tag: mt + 0x6dc });
    const k = B.keepInPlay(m, ballOf(m, mt), mt + 0x6d0, mt + 0x6d4) & 0xff;
    if (k !== 0) {
      // over a line: stoppage time, and the advantage may end
      const n = ftol(f64(m, OUT_ADD) / f64(m, mt + SCALE));
      const add = rb(m, mt, n);
      m.w32(mt + 0xb4, (m.i32(mt + 0xb4) + add) | 0);
      const ref = m.u32(mt + 0x78);
      const adv = m.u32(ref + 0x88);
      if (m.u32(mt + 0x48) === 0 && adv !== 0) {
        const flip = m.u8(adv + 0x5b) !== 0;
        if (k === (flip ? 4 : 5)) m.w32(m.u32(mt + 0x78) + 0x88, 0);
        else if (k === (flip ? 1 : 2)) {
          if (m.u32(m.u32(mt + 0x42420) + 0x6c) === m.u32(adv + 0x6c) &&
              !G.inAttackedBox(m, adv, m.i32(ref + 0xa4), m.i32(ref + 0xa8))) {
            m.w32(m.u32(mt + 0x78) + 0x88, 0);
          }
        }
      }
    }
    hold = advantage(m, mt, k);
    if (hold === ADV_END) return END;
    // 008e47c0: a restart still marked though play has moved on
    if (m.u32(mt + 0x5ec0) !== 0 && m.u32(mt + 0x423f8) === 0 && m.u32(mt + 0x42424) === 0) {
      let check = true, clear = false;
      if (m.u32(mt + 0x42408) === 0) {
        if (!Q.ballFlag3f20(m, ballOf(m, mt)) || k !== 0 || hold !== 0) { clear = true; check = false; }
      }
      if (check && m.u16(mt + 6) >= 0xdc && m.i32(mt + 0x5ec4) === 1 &&
          B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4)) > m.i32(m.u32(mt + 0x7c) + 0x10)) {
        clear = true;
        const c = m.u32(mt + 0x42408);
        if (c !== 0 && m.i32(mt + 0x1ec) > -1 && m.i32(mt + 0x1ec) >= ((m.i32(c + 0x34) - 4) | 0)) clear = false;
        if (clear) {
          const d = m.u32(mt + 0x423dc);
          if (d !== 0 && m.i32(mt + 0x423e0) > -1 && m.i32(mt + 0x423e0) >= ((m.i32(d + 0x34) - 4) | 0)) clear = false;
        }
      }
      if (clear) { m.w32(mt + 0x5ec0, 0); m.w32(mt + 0x5ec4, 0); }
    }
    if ((m.u32(mt + 0x6c8) & 0x200) !== 0) possession(m, mt);
    const busy = k !== 0 || hold !== 0 || (m.u32(mt + 0x6c8) & 0x400) !== 0 ? 1 : 0;
    const acted = OA.pickActors(m, mt, busy);
    const t = m.i32(mt + 0xb0);
    if (!acted && m.u32(mt + 0xc8) === 0 && m.i32(ballOf(m, mt) + 0x3ef8) !== t && !queued(m, mt, t)) return END;
    return stepStart(m, mt, st, k, hold);
  }

  // 008e4221: the referee's advantage (MATCH +0x78: +0x88 the player
  // fouled, +0x90 the decision, +0x9c its tick). Returns 1 when play
  // stops for the decision now, 0 to play on, ADV_END while the ball goes in and after a goal.
  function advantage(m, mt, k) {
    const ref = m.u32(mt + 0x78);
    const adv = m.u32(ref + 0x88);
    if (adv === 0 || (m.u32(mt + 0x6c8) & 0x200) === 0) return 0;
    if ((k === 5 || k === 4) && m.u32(mt + 0x48) === 0) {
      // a goal: wait for the ball to arrive, then score it
      const ball = ballOf(m, mt);
      const e = (m.i32(ball + 0x10) + 3) | 0;
      let lim = m.i32(ball + 8);
      if (e < lim) lim = e;
      if (m.i32(mt + 0xb0) < lim) return ADV_END;
      const team = k === 5 ? m.u32(mt + 0x5ebc) : other(m, mt);
      m.w32(mt + 0x48, team);
      OX.goal(m, mt, team, 1);
      OT.celebrate(m, m.u32(mt + 0x48));
      RK.restartPositions(m, m.u32(m.u32(mt + 0x48) + 0x28));
      evTeam(m, m.u32(mt + 0x48), 0x20ed);
      m.w32(mt + 0x4241c, 0);
      const r = rb(m, mt, 3);
      m.w32(mt + 0xbc, (m.i32(mt + 0xb0) + r * 8 + 0x18) | 0);
      A.addTeam598(m, m.u32(mt + 0x48), m.i32(mt + 0xa0f84));
      return ADV_END;
    }
    if (k !== 0 || m.u32(mt + 0x48) !== 0) { m.w32(mt + 0x48, 0); return 1; }
    const drop = () => { m.w32(m.u32(mt + 0x78) + 0x88, 0); return 0; };
    if (m.i32(ref + 0x90) !== 0x200) return blowNow(m, mt);
    const p = m.u32(mt + 0x423f8);
    if (p !== 0 && (m.u8(p + 0x882) & 1) !== 0) return drop();
    if (m.u32(mt + 0x5ed4) === m.u32(adv + 0x70) && ((m.i32(mt + 0xb0) - m.i32(ref + 0x9c)) | 0) >= 0x10) return drop();
    const el = (m.i32(mt + 0xb0) - m.i32(ref + 0x9c)) | 0;
    if (el >= 0x28) return 1;
    const w = (el + 0xa) | 0;
    const under = (f) => A.pressureField(m, m.u32(mt + 0x423f8), 0x8b0, false) < div(mul(w, f), 10);
    if (p !== 0 && m.u32(p + 0x6c) !== m.u32(adv + 0x6c)) {
      // the other side has the ball: the advantage ends when he is pressed
      if (under(15)) return drop();
      const q = () => m.u32(mt + 0x423f8);
      if (A.pastOf84(m, q(), m.i32(q() + 0x4c)) && under(30)) return drop();
      if (A.nearFarEnd(m, q(), m.i32(q() + 0x4c), 0x1c2) && under(45)) return drop();
      if (A.nearFarEnd(m, q(), m.i32(q() + 0x4c), 300) && under(60)) return drop();
    }
    const s = m.u32(mt + 0x42420);
    if (s !== 0 && P.watchTarget(m, s) !== 0) {
      const w1 = P.watchTarget(m, m.u32(mt + 0x42420));
      if (m.i32(w1 + 0x8f4) === 0xd5 || m.u8(P.watchTarget(m, m.u32(mt + 0x42420)) + 0x9c0) !== 0) {
        return rb(m, mt, 0x1e) === 0 ? 1 : 0;
      }
    }
    const y = Mv.endYFlipped(m, m.u32(m.u32(mt + 0x78) + 0x88));
    const d = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(m.u32(mt + 0x7c) + 0x10), y);
    m.w32(G_DRAW_B, rb(m, mt, d));
    const half = div((m.i32(mt + 0xb0) - m.i32(m.u32(mt + 0x78) + 0x9c)) | 0, 2);
    m.w32(G_DRAW_A, rb(m, mt, (0xc8 - half) | 0));
    const a2 = m.u32(m.u32(mt + 0x78) + 0x88);
    if (Q.ballInLast30(m, ballOf(m, mt), m.u32(a2 + 0x6c), false) &&
        m.u32(mt + 0x5ed4) === m.u32(m.u32(m.u32(mt + 0x78) + 0x88) + 0x6c) &&
        m.i32(G_DRAW_A) > m.i32(G_DRAW_B)) {
      return rb(m, mt, 0xa) === 0 ? 1 : 0;
    }
    if (rb(m, mt, 0x28) === 0) {
      if (m.u32(mt + 0x423f8) !== 0) {
        if (under(45)) return 0;
        const q = () => m.u32(mt + 0x423f8);
        if (A.pastOf84(m, q(), m.i32(q() + 0x4c)) && under(60)) return 0;
        if (A.nearFarEnd(m, q(), m.i32(q() + 0x4c), 0x1c2) && under(75)) return 0;
        if (A.nearFarEnd(m, q(), m.i32(q() + 0x4c), 300) && under(90)) return 0;
      }
    } else if (rb(m, mt, 0x10) !== 0) return 0;
    return behindPlay(m, mt);
  }
  // 008e4653: the ball is behind the fouled player and his marker.
  function behindPlay(m, mt) {
    const a = m.u32(m.u32(mt + 0x78) + 0x88);
    const flip = m.u8(a + 0x5b) !== 0;
    const ay = m.i32(a + 0x4c);
    const oy = m.i32(m.u32(m.u32(a + 0x70) + 0x52c) + 0x4c);
    if (flip) return m.i32(mt + 0x6d4) > (ay < oy ? ay : oy) ? 1 : 0;
    return m.i32(mt + 0x6d4) < (ay > oy ? ay : oy) ? 1 : 0;
  }
  // 008e4700: a decision other than an advantage: blow at once (before
  // 0xdb), or when the play around the ball has settled.
  function blowNow(m, mt) {
    if (rb(m, mt, 4) !== 0) return 0;
    const v = m.u16(mt + 6);
    if (v < 0xdb) return 1;
    let a = m.u32(mt + 0x423f8);
    if (a !== 0) {
      if (m.u8(a + 0x9c0) !== 0) return 0;
    } else {
      a = m.u32(mt + 0x42408);
      if (a !== 0) {
        if (m.u8(a + 0x9c0) !== 0) return 0;
      } else {
        if (v < 0xdc) return 1;
        a = m.u32(mt + 0x42414);
        if (a === 0) return 1;
      }
    }
    if (m.i32(mt + 0xd8) >= ((m.i32(mt + 0xb0) - 8) | 0)) return 0;
    if (m.u32(ballOf(m, mt) + 0x3ef0) === m.u32(a + 0x6c)) return 0;
    return 1;
  }

  // 008e48a1: possession and territory counts of the tick.
  function possession(m, mt) {
    const pos = m.u32(mt + 0x5ed4);
    if (pos !== 0) {
      const r = f64(m, ONE) / f64(m, mt + SCALE);
      const a = ftol(f64(m, POSS_A) * r);
      let num;
      if (pos === m.u32(mt + 0x88)) {
        num = mul((m.i32(mt + 0xc0) - a - m.i32(mt + 0xb0)) | 0, m.i32(mt + 0x427a4));
      } else {
        const c0 = m.i32(mt + 0xc0), t = m.i32(mt + 0xb0);
        num = (mul((c0 - a - t) | 0, m.i32(mt + 0x427a4)) + mul((t - c0) | 0, 0x2710)) | 0;
      }
      const den = ftol(r * f64(m, POSS_B));
      m.w32(mt + 0x427a4, div(num, den));
      const inc = a2 => m.w32(a2, (m.i32(a2) + 1) | 0);
      const ts = () => m.u32(m.u32(mt + 0x5ed4) + 0x628);
      const i = m.i8(mt + 0x1f4);
      inc(ts() + 0x2c);
      inc((ts() + i * 4 + 0x2c) >>> 0);
      let o;
      if (Q.ballInLast30(m, ballOf(m, mt), m.u32(mt + 0x5ed4), false)) o = 0x68;
      else if (Q.ballInLast30(m, ballOf(m, mt), m.u32(mt + 0x5ed4), true)) o = 0x40;
      else o = 0x54;
      inc(ts() + o);
      inc((ts() + m.i8(mt + 0x1f4) * 4 + o) >>> 0);
    }
    const L = m.i32(m.u32(mt + 0x7c) + 8);
    const y = m.i32(mt + 0x6d4);
    let o;
    if (y < div(L, 3)) o = m.u32(mt + 0x88) === m.u32(mt + 0x5ebc) ? 0x78 : 0xa0;
    else if (y > div((L * 2) | 0, 3)) o = m.u32(mt + 0x88) === m.u32(mt + 0x5ebc) ? 0xa0 : 0x78;
    else o = 0x8c;
    const s = m.u32(mt + 0x90);
    m.w32(s + o, (m.i32(s + o) + 1) | 0);
    const a3 = (m.u32(mt + 0x90) + m.i8(mt + 0x1f4) * 4 + o) >>> 0;
    m.w32(a3, (m.i32(a3) + 1) | 0);
  }

  // 008e4b63: the step's bookkeeping, the stuck-ball check and the
  // officials' positions, then the decision (hold) or the restarts.
  function stepStart(m, mt, st, k, hold) {
    m.w32(mt + 0xd0, B.nextBounceTick(m, ballOf(m, mt)));
    m.w32(mt + 0x423f4, 0);
    m.w32(mt + 0x423f0, 0);
    if (m.i32(mt + 0x4278c) === -1) {
      m.w32(mt + 0x4278c, m.i32(mt + 0x6d0));
      m.w32(mt + 0x42790, m.i32(mt + 0x6d4));
    }
    const t = m.i32(mt + 0xb0);
    if (m.u32(mt + 0x43190 + 4 * t) !== 0) m.w32(G_EVENTS, (m.i32(G_EVENTS) + 1) | 0);
    if (((t - m.i32(mt + 0xc0)) | 0) === 1) m.w32(mt + 0x42784, rem(t, 2));
    const mark = () => {
      m.w32(G_MARKS, (m.i32(G_MARKS) + 1) | 0);
      OL.markList(m, mt);
      return END;
    };
    const runners = () => {
      m.w32(mt + 0x98, 0x3e8);
      OL.updateRunners(m, m.u32(mt + 0x88));
      OL.updateRunners(m, m.u32(mt + 0x8c));
    };
    const ball = ballOf(m, mt);
    if (m.u32(mt + 0x43190 + 4 * t) === 0 && !queued(m, mt, t) && rem(t, 2) === m.i32(mt + 0x42784) &&
        m.i32(ball + 0x3ef8) !== t && hold === 0 &&
        (m.i32(ball + 0x3ef4) <= -0xa || m.i32(ball + 0x10) >= ((t - 4) | 0))) {
      // every other tick: has the ball (and its holder) stopped moving?
      let d = (m.i32(mt + 0x42788) - B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x4278c), m.i32(mt + 0x42790))) | 0;
      const c = m.u32(mt + 0x423f8);
      if (c !== 0) {
        const S = 0xfffff800;
        const v = cells(m, S, 0x10).f;
        OL.positionNow4(v, c, S + 0, S + 4, S + 8, S + 12);
        const d2 = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), v.i32(S + 0), v.i32(S + 4));
        if (d2 < d) d = d2;
      }
      if (d >= 0x1e && m.u32(mt + 0x423f8) === m.u32(mt + 0x42794)) return mark();
      runners();
      if (m.i32(mt + 0x98) > 0x1e) return mark();
    } else {
      runners();
    }
    m.w32(mt + 0x4278c, m.i32(mt + 0x6d0));
    m.w32(mt + 0x42788, m.i32(mt + 0x98));
    m.w32(mt + 0x42790, m.i32(mt + 0x6d4));
    m.w32(mt + 0x42794, m.u32(mt + 0x423f8));
    PU.squadUpkeep(m, m.u32(mt + 0x88));
    PU.squadUpkeep(m, m.u32(mt + 0x8c));
    for (const o of [0x78, 0x70, 0x74]) {
      const p = m.u32(mt + o);
      FM.positionNow(m, p, p + 0x48, p + 0x4c, p + 0x50, p + 0x54, p + 0xb8);
    }
    if (hold !== 0) return decision(m, mt, st);
    return restarts(m, mt, st, k);
  }

  // ---- F1: the referee blows for the decision he held (008e4e0e) ---------------------------
  // MATCH +0x78 (the referee): +0x88 the player fouled, +0x8c the
  // offender, +0x90 the decision, +0x94 its detail, +0xa4/+0xa8 where,
  // +0x9c when, +0xad a booking.
  const incB = (m, a) => m.w8(a, m.u8(a) + 1);
  const refOf = (m, mt) => m.u32(mt + 0x78);
  const fouled = (m, mt) => m.u32(m.u32(mt + 0x78) + 0x88);
  const offender = (m, mt) => m.u32(m.u32(mt + 0x78) + 0x8c);
  // the incident record (+0x9a0) of person q: kind, both slots, where
  function incident(m, mt, q, kind, otherP) {
    const ref = refOf(m, mt);
    const os = otherP === 0 ? -1 : m.i8(otherP + 0x830);
    PE.setBytes8(m, q + 0x9a0, [kind, m.u8(q + 0x830), os & 0xff, 0,
      div(m.i32(ref + 0xa4), 10) & 0xff, div(m.i32(ref + 0xa8), 10) & 0xff, 0, 0]);
  }
  const clampDraw = (m, mt, pct) => {
    let d = rb(m, mt, div(pct, 2));
    m.w32(G_DRAW_A, d);
    if (d < 1) d = 1; else if (d > 100) d = 100;
    if (d !== m.i32(G_DRAW_A)) m.w32(G_DRAW_A, d);
    return d;
  };

  function decision(m, mt, st) {
    const n = ftol(f64(m, OUT_ADD) / f64(m, mt + SCALE));
    m.w32(mt + 0xb4, (m.i32(mt + 0xb4) + rb(m, mt, n)) | 0);
    const kind = m.i32(refOf(m, mt) + 0x90);
    const late = () => m.i32(refOf(m, mt) + 0x9c) < ((m.i32(mt + 0xb0) - 8) | 0);
    let done = false;
    if (kind === 0x1f6 && !SL.ownBox(m, fouled(m, mt), m.i32(refOf(m, mt) + 0xa4), m.i32(refOf(m, mt) + 0xa8))) {
      // a foul outside his own box (0x1f6)
      OL.stopPlay(m, mt, 0x800);
      m.w32(mt + 0x42680, 1);
      A.moraleChange(m, fouled(m, mt), m.i32(mt + 0xa0eb8));
      incB(m, m.u32(fouled(m, mt) + 0xc60) + 0x16);
      incB(m, m.u32(fouled(m, mt) + 0xc64) + 0x16);
      incB(m, m.u32(m.u32(fouled(m, mt) + 0x70) + 0x628) + 0x14);
      incident(m, mt, fouled(m, mt), 0x15, offender(m, mt));
      let lt = false;
      if (offender(m, mt) !== 0) {
        incB(m, m.u32(offender(m, mt) + 0xc60) + 0x17);
        incident(m, mt, offender(m, mt), 0x16, fouled(m, mt));
        lt = late();
        if (!lt) SH.pairEvent(m, mt, 0x1fec, fouled(m, mt), offender(m, mt), 0, 0);
      }
      evTeam(m, m.u32(fouled(m, mt) + 0x70), 0x1f79);
      OL.queueBare(m, mt, 0x2163);
      if (lt) SH.pairEvent(m, mt, 0x1fec, fouled(m, mt), offender(m, mt), 0, 1);
      done = true;
    } else if (kind === 0xd0) {
      OL.stopPlay(m, mt, 0x800);
      m.w32(mt + 0x42680, 1);
      incB(m, m.u32(m.u32(fouled(m, mt) + 0x70) + 0x628) + 0x14);
      incB(m, m.u32(fouled(m, mt) + 0xc60) + 0x16);
      incB(m, m.u32(fouled(m, mt) + 0xc64) + 0x16);
      evPlayer(m, fouled(m, mt), 0x20dc);
      evTeam(m, m.u32(fouled(m, mt) + 0x70), 0x1f79);
      OL.queueBare(m, mt, 0x2163);
      done = true;
    } else if (kind === 500) {
      incB(m, m.u32(fouled(m, mt) + 0xc60) + 0x16);
      incB(m, m.u32(fouled(m, mt) + 0xc64) + 0x16);
      freeKickOrPenalty(m, mt);
      SH.playerSideEvent(m, mt, late() ? 0x1fe8 : 0x20fb, fouled(m, mt), 0, 0);
      A.moraleChange(m, fouled(m, mt), m.i32(mt + 0xa0eb8));
      done = true;
    } else if (kind === 0x200) {
      OL.stopPlay(m, mt, 0x800);
      m.w32(mt + 0x42680, 1);
      incB(m, m.u32(fouled(m, mt) + 0xc60) + 0x18);
      incB(m, m.u32(fouled(m, mt) + 0xc64) + 0x17);
      incB(m, m.u32(m.u32(fouled(m, mt) + 0x70) + 0x628) + 0x14);
      A.moraleChange(m, fouled(m, mt), OL.negSquareClamped(m.u8(m.u32(fouled(m, mt) + 0xc60) + 0x18)));
      const lt = late();
      if (!lt) SH.playerSideEvent(m, mt, 0x1f78, fouled(m, mt), 0, 0);
      evTeam(m, m.u32(fouled(m, mt) + 0x70), 0x1f79);
      OL.queueBare(m, mt, 0x2163);
      if (lt) SH.playerSideEvent(m, mt, 0x1f78, fouled(m, mt), 0, 1);
      done = true;
    }
    if (!done) foulGiven(m, mt);
    return placeRestart(m, mt, st);
  }

  // 500 and the foul: a penalty when inside the attacked box, else a free kick.
  function freeKickOrPenalty(m, mt) {
    const ref = refOf(m, mt);
    if (G.inAttackedBox(m, fouled(m, mt), m.i32(ref + 0xa4), m.i32(ref + 0xa8))) {
      A.moraleChange(m, fouled(m, mt), m.i32(mt + 0xa0eb4));
      OL.stopPlay(m, mt, 0x10000);
      m.w32(mt + 0x5ec4, 5);
      m.w32(mt + 0x42680, 3);
      evTeam(m, m.u32(fouled(m, mt) + 0x70), 0x1f7a);
    } else {
      OL.stopPlay(m, mt, 0x1000);
      m.w32(mt + 0x42680, 1);
      incB(m, m.u32(m.u32(fouled(m, mt) + 0x70) + 0x628) + 0x14);
      evTeam(m, m.u32(fouled(m, mt) + 0x70), 0x1f79);
    }
    OL.queueBare(m, mt, 0x2163);
  }

  // 008e524b: a foul by the offender (+0x8c): his record and event, the
  // kick, the booking and how the fouled side takes it.
  function foulGiven(m, mt) {
    let code = 0;
    let lt = 0;
    if (offender(m, mt) !== 0) {
      const o = offender(m, mt);
      incB(m, m.u32(o + 0xc60) + 0x17);
      incident(m, mt, offender(m, mt), 0x16, fouled(m, mt));
      const ref = refOf(m, mt);
      const S = 0xfffff800;
      const cv = cells(m, S, 4);
      cv.buf.setUint8(0, m.i32(ref + 0x9c) < ((m.i32(mt + 0xb0) - 8) | 0) ? 1 : 0);
      code = P.foulCode(cv.f, m.u32(ref + 0x88), m.i32(ref + 0x90), m.i32(ref + 0x94), S);
      lt = cv.buf.getUint8(0);
      if (lt === 0) SH.pairEvent(m, mt, code, fouled(m, mt), offender(m, mt), 0, 0);
    }
    freeKickOrPenalty(m, mt);
    if (offender(m, mt) !== 0 && lt !== 0) SH.pairEvent(m, mt, code, fouled(m, mt), offender(m, mt), 0, lt);
    m.w32(mt + 0x42674, offender(m, mt));
    m.w16(mt + 0x42678, 0xffff);
    A.moraleChange(m, fouled(m, mt), m.i32(mt + 0xa0eb8));
    incB(m, m.u32(fouled(m, mt) + 0xc60) + 0x16);
    incB(m, m.u32(fouled(m, mt) + 0xc64) + 0x16);
    incident(m, mt, fouled(m, mt), 0x15, offender(m, mt));
    const o = offender(m, mt);
    if (o === 0 || m.u8(refOf(m, mt) + 0xad) === 0) return;
    // a booking: the offender's event, the team's reaction
    evPlayer(m, o, 0x20dd);
    const pct = m.i32(mt + 0x5ec4) !== 5 ? 0x6e : 0x12c;
    OL.scaleSquadBcc(m, m.u32(fouled(m, mt) + 0x6c), fouled(m, mt), pct);
    const mgr = () => m.u32(m.u32(fouled(m, mt) + 0x6c) + 0x444);
    if ((m.u8(mgr() + 0x878) & 1) === 0 && rb(m, mt, m.i32(mgr() + 0x354)) === 0 &&
        rb(m, mt, m.i32(mgr() + 0x364)) === 0 && rb(m, mt, (1000 - pct) | 0) === 0) {
      const d = clampDraw(m, mt, pct);
      P.maybeRelate(m, mgr(), 2, 3, d, m.i32(offender(m, mt) + 0xc), 0x44);
    }
    const t = m.u32(fouled(m, mt) + 0x6c);
    const end = t + 0x4cc + 4 * m.u8(t + 0x528);
    for (let a = t + 0x4cc; a < end; a += 4) {
      const q = m.u32(a);
      if (m.u8(q + 0x8a6) === 1) {
        if (!A.bccTest(m, q, 2, offender(m, mt))) continue;
        m.w32(q + 0x998, offender(m, mt));
        if (rb(m, mt, (1000 - pct) | 0) !== 0) continue;
        const d = clampDraw(m, mt, pct);
        P.maybeRelate(m, q, 2, 3, d, m.i32(offender(m, mt) + 0xc), q === fouled(m, mt) ? 0x40 : 0x42);
      } else {
        if (!A.bccTest(m, q, 4, offender(m, mt))) continue;
        if (rb(m, mt, (1000 - pct) | 0) !== 0) continue;
        const d = clampDraw(m, mt, pct);
        P.maybeRelate(m, q, 2, 3, d, m.i32(offender(m, mt) + 0xc), 0x42);
      }
    }
  }

  // 008e5844: where and how the fouled side restarts (+0x5ec4 kind), the
  // taker sent to the spot.
  function placeRestart(m, mt, st) {
    const pitch = () => m.u32(mt + 0x7c);
    if (Q.queryDF0(m, mt)) {
      m.w32(mt + 0x6e0, m.i32(pitch() + 0x10));
      if (m.u32(fouled(m, mt) + 0x6c) === m.u32(mt + 0x5ebc)) m.w32(mt + 0x6e4, 0x78);
      else m.w32(mt + 0x6e4, (m.i32(pitch() + 8) - 0x78) | 0);
    } else {
      const ref = refOf(m, mt);
      m.w32(mt + 0x6e0, m.i32(ref + 0xa4));
      m.w32(mt + 0x6e4, m.i32(ref + 0xa8));
      const x = m.i32(mt + 0x6e0), y = m.i32(mt + 0x6e4);
      const a = fouled(m, mt);
      const set = k => m.w32(mt + 0x5ec4, k);
      const pressure = () => A.addTeam598(m, m.u32(fouled(m, mt) + 0x70), m.i32(mt + 0xa0f78));
      const toGoal = () => {
        const p = fouled(m, mt);
        const e = m.i32(p + 0x80);
        return B.distanceBetween(x, y, e, Mv.endYUnflipped(m, p));
      };
      const ball = ballOf(m, mt);
      const own = () => B.inOwnHalf(m, ballOf(m, mt), m.u32(fouled(m, mt) + 0x70), y);
      if (B.distanceBetween(x, y, m.i32(a + 0x80), Mv.endYFlipped(m, a)) < 0xfa) set(0xf);
      else if (own() && B.onWing(m, ball, x)) set(0xd);
      else if (own()) set(0xe);
      else {
        const cx = x > m.i32(pitch() + 0x10) ? m.i32(pitch() + 0xc) : 0;
        const d = B.distanceBetween(x, y, cx, Mv.endYUnflipped(m, fouled(m, mt)));
        let near = false;
        if (d <= 0x96) { set(10); pressure(); near = true; }
        else if (d <= 0xfa && toGoal() <= 0x12c) { set(9); pressure(); near = true; }
        if (!near) {
          const d3 = toGoal();
          if (B.onWing(m, ballOf(m, mt), x)) {
            if (d3 <= 0xfa) { set(7); pressure(); } else set(d3 > 0x15e ? 0xc : 8);
          } else if (Q.queryC80(m, mt)) {
            if (d3 <= 0x118) { set(7); pressure(); } else set(d3 > 0x15e ? 0xb : 8);
          } else if (d3 <= 0x140) { set(7); pressure(); } else set(d3 > 0x190 ? 0xb : 8);
        }
      }
    }
    // 008e5b34
    const side = m.u32(fouled(m, mt) + 0x70);
    m.w32(mt + 0x5ed4, side);
    m.w32(mt + 0x5ec0, side);
    SH.resetSquad(m, other(m, mt));
    SH.resetSquad(m, m.u32(mt + 0x5ebc));
    const taker = RT.pickRestartTaker(m, m.u32(mt + 0x5ec0), 0) >>> 0;
    m.w32(mt + 0x42424, taker);
    run(m, mt, taker);
    return afterRestartSet(m, mt, st);
  }
  // 008e5b9c: the restart is set (shared with other restarts).
  function afterRestartSet(m, mt, st) {
    FL.forgetLastMan(m, mt);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    FH.clearPair(m, mt);
    m.w32(mt + 0xc8, 0x28);
    OL.stampList(m, mt);
    const inj = m.u32(mt + 0x1f8);
    if (inj !== 0 && m.u8(inj + 0x8a8) === 0) OF.treatInjured(m, mt);
    OX.physioArrived(m, mt);
    return peopleAct(m, mt, st);
  }

  // ---- F2: the restart switch (008e5bf4) ---------------------------------------------------
  // keep_in_play's result k picks the restart (jump table 008e87ac): 1 and
  // 2 the ball over a goal line (a corner or a goal kick), 3 over a touch
  // line, 5 and 4 a goal for +0x5ebc's side or the other; anything else
  // (0) checks for a keeper's catch.
  function restarts(m, mt, st, k) {
    k = C.i8(k);
    if (k === 1) return goalLine(m, mt, st, false);
    if (k === 2) return goalLine(m, mt, st, true);
    if (k === 3) return throwIn(m, mt, st);
    if (k === 5) return goalScored(m, mt, true);
    if (k === 4) return goalScored(m, mt, false);
    return caught(m, mt, st);
  }

  const KEEPER_KICKS = [0x138, 0x139, 0x13a, 0x13b];
  const keeperKick = (m, mt) => KEEPER_KICKS.includes(m.i32(mt + 0x1a0));

  // The save record of the player at +0x42414 (the keeper who last touched
  // it): incident kind 0x17 with the ball's spot, his own spot and his
  // goal's end (all /10), and a MATCH_STATS record kind 4 (detail d).
  function saveRecord(m, mt, d) {
    const q = m.u32(mt + 0x42414);
    const ey = Mv.endYFlipped(m, q);
    const b7 = div(ey, 10), b6 = div(m.i32(q + 0x8bc), 10);
    const b5 = div(m.i32(mt + 0x6d4), 10), b4 = div(m.i32(mt + 0x6d0), 10);
    PE.setBytes8(m, q + 0x9a0, [0x17, m.u8(q + 0x830), 0xff, 0, b4 & 0xff, b5 & 0xff, b6 & 0xff, b7 & 0xff]);
    const t = m.i32(mt + 0xb0);
    const p = m.u32(mt + 0x42414);
    const minute = P.periodMinuteNow(m, mt);
    A.appendRecord18(m, m.u32(mt + 0x90), m.u8(p + 0x74), m.u8(p + 0x830), 4, minute, t, d, -1);
  }

  // Send the taker (just picked) to the restart spot.
  function sendTaker(m, mt) {
    const p = m.u32(mt + 0x42424);
    const pace = OL.managedPace(m, p);
    PA.runTo(m, m.u32(mt + 0x42424), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), pace, 0x10);
  }
  const official = (m, mt, o, x, y) => PA.planPath(m, m.u32(mt + o), x | 0, y | 0, 0x96, 0x10, -1, 0);

  // A late chance for team T (behind, 6..20 minutes left, a gap under its
  // manager's figure +0x8d0): the event 0x2206 once per its table byte.
  function lateChance(m, mt, T) {
    if (OL.tableByte(m, mt, m.u8(T + 0x27), 0x2206) !== 0) return;
    if (m.u8(T + 0x26) === 0) return;
    if (!Ca.teamCompare(m, T, 1, false)) return;
    if ((A.minutesLeft(m, mt, 0) & 0xff) > 0x14) return;
    if ((A.minutesLeft(m, mt, 0) & 0xff) <= 5) return;
    if (m.u8(mt + 0x3d) !== 0) return;
    const o = other(m, mt);
    const so = FH.byteSum(m, o, 0);
    const ss = FH.byteSum(m, m.u32(mt + 0x5ebc), 0);
    const gap = T === o ? (so - ss) | 0 : (ss - so) | 0;
    if (((m.i32(m.u32(T + 0x444) + 0x8d0) - 1) | 0) > gap) evTeam(m, T, 0x2206);
  }

  // 008e5c0e (k 1) / 008e6190 (k 2): over a goal line. When the last
  // kicker (+0x42420) is on the side that defends that end, a corner for
  // the other side; else a goal kick (and a keeper's save record when he
  // touched it last after a shot).
  function goalLine(m, mt, st, far) {
    const pitch = () => m.u32(mt + 0x7c);
    // the side defending this end: k 1 +0x5ebc's, k 2 the other's
    const defending = far ? other(m, mt) : m.u32(mt + 0x5ebc);
    if (m.u32(m.u32(mt + 0x42420) + 0x6c) === defending) {
      // a corner for the attacking side
      const kp = m.u32(mt + 0x42414);
      if (kp !== 0) m.w8(kp + 0xb20, 1);
      OL.stopPlay(m, mt, 0x2000);
      m.w32(mt + 0x42680, 1);
      const att = () => (far ? m.u32(mt + 0x5ebc) : other(m, mt));
      evTeam(m, att(), 0x1f75);
      // 4.1.5 (0xcc on) gives the far-end corner's pressure to the right side
      if (far && m.u16(mt + 6) >= 0xcc) {
        const v = m.i32(mt + 0xa0f78);
        A.addTeam598(m, m.u32(mt + 0x5ebc), v);
      } else {
        const v = m.i32(mt + 0xa0f78);
        A.addTeam598(m, other(m, mt), v);
      }
      if (m.u8(mt + 0x41da8) !== 0) OSt.managerEvents(m, mt);
      const pc = pitch();
      m.w32(mt + 0x6e0, m.i32(mt + 0x6d0) > m.i32(pc + 0x10) ? (m.i32(pc + 0xc) - 1) | 0 : 0);
      m.w32(mt + 0x6e4, far ? (m.i32(pc + 8) - 5) | 0 : 5);
      SH.resetSquad(m, other(m, mt));
      SH.resetSquad(m, m.u32(mt + 0x5ebc));
      const side = att();
      m.w32(mt + 0x5ed4, side);
      m.w32(mt + 0x5ec0, side);
      m.w32(mt + 0x5ec4, 1);
      m.w32(mt + 0x42424, RT.pickRestartTaker(m, side, 0) >>> 0);
      sendTaker(m, mt);
      if (far) {
        official(m, mt, 0x78, m.i32(pitch() + 0x10), (m.i32(pitch() + 8) - 0xc8) | 0);
        official(m, mt, 0x70, -0x14, (m.i32(pitch() + 0x14) - 0x1e) | 0);
        official(m, mt, 0x74, (m.i32(pitch() + 0xc) + 0xa) | 0, (m.i32(pitch() + 8) - 0xa) | 0);
      } else {
        official(m, mt, 0x78, m.i32(pitch() + 0x10), 0xc8);
        official(m, mt, 0x70, -0x14, 0);
        official(m, mt, 0x74, (m.i32(pitch() + 0xc) + 0xa) | 0, (m.i32(pitch() + 0x14) + 0x1e) | 0);
      }
      incB(m, m.u32(m.u32(mt + 0x5ec0) + 0x628) + 0x13);
      m.w32(G_DRAW_A, rb(m, mt, 0x2710));
      const r = rb(m, mt, m.i32(att() + 0x598));
      if (r > m.i32(G_DRAW_A)) {
        OL.queueEventA(m, mt, 0x2127, att());
        m.w32(att() + 0x590, m.i32(mt + 0xb0));
      }
      return restartTail(m, mt, st);
    }
    // a goal kick
    if (m.u32(mt + 0x42414) !== 0) {
      if (keeperKick(m, mt)) {
        A.moraleChange(m, m.u32(mt + 0x42414), m.i32(mt + 0xa0e50));
        saveRecord(m, mt, 0);
      }
      m.w8(m.u32(mt + 0x42414) + 0xb20, 1);
    }
    OL.stopPlay(m, mt, 0x8000);
    const pc = pitch();
    m.w32(mt + 0x42680, 2);
    const cx = m.i32(pc + 0x10);
    m.w32(mt + 0x6e0, m.i32(mt + 0x6d0) > cx ? (cx + 0x3c) | 0 : (cx - 0x3c) | 0);
    m.w32(mt + 0x6e4, far ? (m.i32(pc + 8) - 0x3c) | 0 : 0x3c);
    SH.resetSquad(m, other(m, mt));
    SH.resetSquad(m, m.u32(mt + 0x5ebc));
    let side;
    if (far) {
      m.w32(mt + 0x5ec4, 6);
      side = other(m, mt);
    } else {
      side = m.u32(mt + 0x5ebc);
      m.w32(mt + 0x5ec4, 6);
    }
    m.w32(mt + 0x5ed4, side);
    m.w32(mt + 0x5ec0, side);
    m.w32(mt + 0x42424, RT.pickRestartTaker(m, side, 0) >>> 0);
    sendTaker(m, mt);
    official(m, mt, 0x78, m.i32(pitch() + 0x10), m.i32(pitch() + 0x14));
    official(m, mt, 0x70, -0x14, (m.i32(pitch() + 0x14) - 0x1e) | 0);
    official(m, mt, 0x74, (m.i32(pitch() + 0xc) + 0xa) | 0, (m.i32(pitch() + 0x14) + 0x1e) | 0);
    shotOverLine(m, mt);
    const kicked = far ? other(m, mt) : m.u32(mt + 0x5ebc);
    evTeam(m, kicked, 0x1f77);
    if (m.u8(mt + 0x41da8) !== 0) {
      lateChance(m, mt, far ? m.u32(mt + 0x5ebc) : other(m, mt));
      if (m.u8(mt + 0x41da8) !== 0) OSt.managerEvents(m, mt);
    }
    return restartTail(m, mt, st);
  }

  // The keeper (+0x42414) took the last shot himself: its outcome line and
  // the shot comment.
  function shotOverLine(m, mt) {
    const a = m.u32(mt + 0x42414);
    if (a === 0 || m.u32(mt + 0x42420) !== a) return;
    const code = OM.shotOutcome(m, mt, keeperKick(m, mt) ? 1 : 0);
    SH.playerSideEvent(m, mt, code, a, 0, 0);
    EV.shotComment(m, m.u32(mt + 0x42414), 0);
  }

  // 008e611a: the end shared by both goal lines: the last touches
  // forgotten, the step list stamped, the injured treated, both managers'
  // tactical change.
  function restartTail(m, mt, st) {
    FL.forgetLastMan(m, mt);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    FH.clearPair(m, mt);
    m.w32(mt + 0xc8, 0x28);
    OL.stampList(m, mt);
    treatIfDown(m, mt);
    bothManagersChange(m, mt);
    return peopleAct(m, mt, st);
  }
  function treatIfDown(m, mt) {
    const inj = m.u32(mt + 0x1f8);
    if (inj !== 0 && m.u8(inj + 0x8a8) === 0) OF.treatInjured(m, mt);
  }
  function bothManagersChange(m, mt) {
    TC.change(m, m.u32(m.u32(mt + 0x5ebc) + 0x444), 0);
    TC.change(m, m.u32(other(m, mt) + 0x444), 0);
  }

  // 008e66fd (k 3): a throw-in for the side that did not touch it last,
  // from where it left; kind 2 (a quick one: +0x1fc, or near its far end),
  // 4 (in its attacked box's line, or the taker close enough), else 3.
  function throwIn(m, mt, st) {
    OL.stopPlay(m, mt, 0x4000);
    m.w32(mt + 0x42680, 4);
    SH.resetSquad(m, other(m, mt));
    SH.resetSquad(m, m.u32(mt + 0x5ebc));
    const x = m.i32(mt + 0x6d0), y = m.i32(mt + 0x6d4);
    const kicker = m.u32(mt + 0x42420);
    m.w32(mt + 0x6e0, x);
    m.w32(mt + 0x6e4, y);
    const side = m.u32(kicker + 0x70);
    m.w32(mt + 0x5ed4, side);
    m.w32(mt + 0x5ec0, side);
    if (m.u8(mt + 0x1fc) !== 0) {
      const t = m.u32(mt + 0x5ec0);
      m.w32(mt + 0x5ec4, 2);
      m.w32(mt + 0x42424, FH.nearestByTarget(m, t, x, y, 0, 1, 1) >>> 0);
    } else if (A.nearFarEnd(m, kicker, y, 0x1c2)) {
      const t = m.u32(mt + 0x5ec0);
      m.w32(mt + 0x5ec4, 2);
      m.w32(mt + 0x42424, RT.pickRestartTaker(m, t, 0) >>> 0);
    } else {
      const yy = m.i32(mt + 0x6d4);
      const half = div(m.i32(m.u32(mt + 0x7c) + 0xc), 2);
      const inBox = G.inAttackedBox(m, m.u32(mt + 0x42420), half, yy);
      const t = m.u32(mt + 0x5ec0);
      if (inBox) {
        m.w32(mt + 0x5ec4, 4);
        m.w32(mt + 0x42424, RT.pickRestartTaker(m, t, 0) >>> 0);
      } else {
        m.w32(mt + 0x5ec4, 3);
        const p = RT.pickRestartTaker(m, t, 0) >>> 0;
        m.w32(mt + 0x42424, p);
        let g = (Mv.endYFlipped(m, p) - m.i32(mt + 0x6e4)) | 0;
        m.w32(G_GAP, g);
        if (g <= 0) g = (-g) | 0;
        if (g <= ((m.i32(m.u32(mt + 0x42424) + 0xc08) + 0xb4) | 0)) m.w32(mt + 0x5ec4, 4);
      }
    }
    evTeam(m, m.u32(mt + 0x5ec0), 0x1f76);
    if (m.u8(mt + 0x41da8) !== 0) OSt.managerEvents(m, mt);
    sendTaker(m, mt);
    FL.forgetLastMan(m, mt);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    FH.clearPair(m, mt);
    official(m, mt, 0x78, m.i32(m.u32(mt + 0x7c) + 0x10), m.i32(mt + 0x6d4));
    m.w32(mt + 0xc8, 0x28);
    OL.stampList(m, mt);
    treatIfDown(m, mt);
    bothManagersChange(m, mt);
    incB(m, m.u32(m.u32(mt + 0x5ec0) + 0x628) + 0x15);
    return peopleAct(m, mt, st);
  }

  // 008e693a (k 5, +0x5ebc's side scores) / 008e6aa7 (k 4, the other
  // side scores): the goal, the kick-off for the side that conceded, the
  // officials back, play stopped for 0x28 ticks, the scorers celebrate.
  function goalScored(m, mt, home) {
    const f = m.u32(mt + 0x6c8);
    m.w8(mt + 0x5ed8, 1);
    m.w32(mt + 0x4241c, 0);
    m.w8(mt + 0x6cc, 1);
    m.w8(mt + 0x6cd, (f & 0x1000000) !== 0 ? 1 : 0);
    SH.resetSquad(m, other(m, mt));
    SH.resetSquad(m, m.u32(mt + 0x5ebc));
    OX.goal(m, mt, home ? m.u32(mt + 0x5ebc) : other(m, mt), 0);
    const kick = home ? other(m, mt) : m.u32(mt + 0x5ebc);
    m.w32(mt + 0x5ec0, kick);
    m.w32(mt + 0x5ed4, kick);
    m.w32(mt + 0x5eb4, kick);
    FL.clearPending(m, mt);
    const pc = m.u32(mt + 0x7c);
    m.w32(mt + 0x6e0, m.i32(pc + 0x10));
    m.w32(mt + 0x6e4, m.i32(pc + 0x14));
    FL.forgetLastMan(m, mt);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    FH.clearPair(m, mt);
    const pitch = () => m.u32(mt + 0x7c);
    official(m, mt, 0x78, (m.i32(pitch() + 0x10) - 0x78) | 0, m.i32(pitch() + 0x14));
    official(m, mt, 0x70, -0x14, (m.i32(pitch() + 0x14) - 0x1e) | 0);
    official(m, mt, 0x74, (m.i32(pitch() + 0xc) + 0xa) | 0, (m.i32(pitch() + 0x14) + 0x1e) | 0);
    OL.stopPlay(m, mt, 0x400);
    m.w32(mt + 0x42680, 1);
    OL.stampList(m, mt);
    m.w32(mt + 0xbc, (m.i32(mt + 0xb0) + 0x28) | 0);
    OT.celebrate(m, home ? m.u32(mt + 0x5ebc) : other(m, mt));
    treatIfDown(m, mt);
    RK.restartPositions(m, home ? other(m, mt) : m.u32(mt + 0x5ebc));
    return END;
  }

  // 008e6c14 (k 0): the ball was stopped dead on this tick with no one
  // holding it while in play: the side that has it gains pressure, a save
  // record when the keeper's own kick was the last touch, and the line
  // 0x1fca (a team at +0x3f00) or 0x1fcb (+0x3efc).
  function caught(m, mt, st) {
    const ball = ballOf(m, mt);
    if (m.i32(ball + 0x3ef8) !== m.i32(mt + 0xb0) || m.u8(ball + 0x3f06) !== 0 || m.i32(ball + 0x3ef0) !== 0 ||
        (m.u32(mt + 0x6c8) & 0x200) === 0) return peopleAct(m, mt, st);
    const v = m.i32(mt + 0xa0f64);
    m.w8(mt + 0x1f5, 1);
    const c = m.u32(ball + 0x3f00);
    const viaA = c !== 0;
    A.addTeam598(m, viaA ? c : m.u32(ball + 0x3efc), v);
    const off = viaA ? 0x3f00 : 0x3efc;
    const code = viaA ? 0x1fca : 0x1fcb;
    let who = 0;
    const s = m.u32(mt + 0x42414);
    if (s !== 0) {
      if (keeperKick(m, mt) && m.u32(mt + 0x42420) === s) {
        A.moraleChange(m, s, m.i32(mt + 0xa0e50));
        saveRecord(m, mt, viaA ? 2 : 3);
      }
      who = m.u32(mt + 0x42414);
      m.w32(mt + 0x42674, who);
      m.w16(mt + 0x42678, 0xffff);
    } else {
      const a = m.u32(mt + 0x42410);
      if (a !== 0 && m.u32(a + 0x6c) === m.u32(ballOf(m, mt) + off)) who = a;
      else {
        const b2 = m.u32(mt + 0x42420);
        if (b2 !== 0 && m.u32(b2 + 0x6c) === m.u32(ballOf(m, mt) + off)) who = b2;
      }
    }
    if (who !== 0) SH.playerSideEvent(m, mt, code, who, 0, 0);
    const k = m.u32(mt + 0x42414);
    if (k !== 0 && m.u32(mt + 0x42420) === k) EV.shotComment(m, k, 1);
    return peopleAct(m, mt, st);
  }

  // ---- G: the officials and the people of the step (008e6f73) -------------------------------
  // The step's people are the list at +0x426a0 (count +0x42768). Every
  // path ends at 008e8370 (the taker heads for the spot) and the end of
  // the tick.
  const LIST = 0x426a0, LIST_N = 0x42768;
  const listAt = (m, mt, i) => m.u32((mt + LIST + 4 * i) >>> 0);
  const listN = (m, mt) => m.i8(mt + LIST_N);

  // +0xbc = the larger of v and +0xbc, but no later than t + 8.
  function stepNoLater(m, mt, v, t) {
    const bc = m.i32(mt + 0xbc);
    const mx = v > bc ? v : bc;
    const cap = (t + 8) | 0;
    m.w32(mt + 0xbc, mx >= cap ? cap : mx);
  }
  // +0xbc moves on to the later of +0x5ee4 / +0x5ee0 when that is later.
  function stepAfterPending(m, mt) {
    const a = m.i32(mt + 0x5ee4), c = m.i32(mt + 0x5ee0);
    const mx = a > c ? a : c;
    const bc = m.i32(mt + 0xbc);
    m.w32(mt + 0xbc, mx <= bc ? bc : mx);
  }
  // From 0xdc: +0x5ee8 = 2 once the restart tick +0x5edc (e) is due, or
  // when there is none (-1).
  function restartTickGate(m, mt, t, e) {
    if (m.u16(mt + 6) < 0xdc) return;
    if (e === -1 || (e > -1 && t >= e)) m.w8(mt + 0x5ee8, 2);
  }
  // The restart tick +0x5edc has come: a pressure line for the side
  // against +0x5eb4 (at most every 0x50 ticks), both managers' tactical
  // change (kind 4) when +0x5ed8 asks for it, the side against +0x5eb4
  // set up again, and the restart tick cleared.
  function restartTickDue(m, mt, t) {
    const T = m.u32(m.u32(mt + 0x5eb4) + 0x28);
    if (m.i32(T + 0x590) < ((t - 0x50) | 0)) {
      const g = m.u32(mt + 0x4241c);
      if (g !== 0 && m.u32(g + 0x6c) === T) OL.queueEventC(m, mt, 0x216c, g);
      else OL.queueEventA(m, mt, 0x2127, T);
      m.w32(m.u32(m.u32(mt + 0x5eb4) + 0x28) + 0x590, m.i32(mt + 0xb0));
    }
    const h = m.u32(mt + 0x5ebc);
    let team;
    if (m.u32(mt + 0x5eb4) === h) {
      if (m.u8(mt + 0x5ed8) !== 0) {
        TC.change(m, m.u32(other(m, mt) + 0x444), 4);
        TC.change(m, m.u32(m.u32(mt + 0x5ebc) + 0x444), 4);
      }
      team = other(m, mt);
    } else {
      if (m.u8(mt + 0x5ed8) !== 0) {
        TC.change(m, m.u32(h + 0x444), 4);
        TC.change(m, m.u32(other(m, mt) + 0x444), 4);
      }
      team = m.u32(mt + 0x5ebc);
    }
    RK.restartPositions(m, team);
    m.w32(mt + 0x5edc, -1);
    m.w8(mt + 0x5ed8, 0);
  }
  // 008e77ac / 008e7d07: play stays stopped; the referee's queues next
  // when one of them is due on this tick.
  function holdStill(m, mt, L) {
    const t = m.i32(mt + 0xb0);
    m.w32(mt + 0xc8, 1);
    if (queued(m, mt, t)) return refereeQueues(m, mt, L);
    return takerHeads(m, mt);
  }

  function peopleAct(m, mt, st) {
    if ((m.u32(mt + 0x6c8) & 0x200) === 0) return stopped(m, mt);
    // in play: the officials move when due
    const ref = m.u32(mt + 0x78);
    const r24 = m.i32(ref + 0x24);
    if (r24 <= ((m.i32(mt + 0xb0) - 8) | 0) || r24 <= ((m.i32(ballOf(m, mt) + 4) - 2) | 0)) OM.refereeRun(m, ref);
    for (const o of [0x70, 0x74]) {
      const l = m.u32(mt + o);
      if (m.i32(l + 0x24) <= ((m.i32(mt + 0xb0) - 8) | 0)) OM.linesmanRun(m, l);
    }
    // each person's hub; the one holding the ball (+0x423f8) moves to the end of the list
    let at = -1;
    m.w32(mt + 0xc4, 1000000);
    for (let i = 0; i < listN(m, mt); i++) {
      const p = listAt(m, mt, i);
      if (p === 0) continue;
      PH.hub(m, p, 0);
      if (listAt(m, mt, i) === m.u32(mt + 0x423f8)) at = i;
    }
    if (at > -1) {
      const last = (mt + LIST + 4 * (listN(m, mt) - 1)) >>> 0;
      const lv = m.u32(last);
      const pv = listAt(m, mt, at);
      m.w32((mt + LIST + 4 * at) >>> 0, lv);
      m.w32((mt + LIST + 4 * (listN(m, mt) - 1)) >>> 0, pv);
    }
    OD.settleContests(m, mt);
    for (let i = 0; i < listN(m, mt); i++) {
      const p = listAt(m, mt, i);
      if (p !== 0) AC.action(m, p);
    }
    // the next step: the earliest wish (+0xc4) or the list's next tick, after this tick
    const nextStep = () => {
      const e = m.i32(mt + 0xc4);
      return OL.nextStepTick(m, mt) < e ? OL.nextStepTick(m, mt) : e;
    };
    const first = nextStep();
    const t1 = (m.i32(mt + 0xb0) + 1) | 0;
    let bc = first <= t1 ? t1 : nextStep();
    m.w32(mt + 0xbc, bc);
    if (m.u32(mt + 0x42414) !== 0) {
      const t2 = (m.i32(mt + 0xb0) + 1) | 0;
      if (bc >= t2) bc = t2;
      m.w32(mt + 0xbc, bc);
    }
    // the ticks of play since the last step, in all and per half
    const s1 = m.u32(mt + 0x90);
    m.w32(s1 + 0xb4, (m.i32(s1 + 0xb4) + ((m.i32(mt + 0xb0) - m.i32(mt + 0xc0)) | 0)) | 0);
    const i1 = m.i8(mt + 0x1f4);
    const a1 = (m.u32(mt + 0x90) + i1 * 4 + 0xb4) >>> 0;
    m.w32(a1, (m.i32(a1) + ((m.i32(mt + 0xb0) - m.i32(mt + 0xc0)) | 0)) | 0);
    return takerHeads(m, mt);
  }

  // 008e7139: play is stopped (+0x6c8 0x200 clear).
  function stopped(m, mt) {
    treatIfDown(m, mt);
    // a taker no longer able (+0x8a6 not 1) is replaced
    if (m.u32(mt + 0x5ec0) !== 0) {
      const tk = m.u32(mt + 0x42424);
      if (tk !== 0 && m.u8(tk + 0x8a6) !== 1) {
        m.w32(mt + 0x42424, RT.pickRestartTaker(m, m.u32(mt + 0x5ec0), 0) >>> 0);
        sendTaker(m, mt);
        m.w32(mt + 0xc8, 0x28);
      }
    }
    const holder = m.u32(mt + 0x423f8);
    m.w32(mt + 0x6d8, 0);
    if (holder !== 0) P.shortRestart(m, mt, holder, 0);
    // L.ready: everyone is in place (stack byte +0x11); L.fresh: the
    // restart tick was not handled on this tick (+0x12)
    const L = { ready: 1, fresh: 1, d48: 0 };
    const f = m.u32(mt + 0x6c8);
    if ((f & 0x400) === 0 && m.u8(mt + 0x6ce) === 0) {
      const t = m.i32(mt + 0xb0);
      const ra0 = m.i32(m.u32(mt + 0x78) + 0xa0);
      if (ra0 >= ((t - 0x50) | 0) && ra0 <= ((t - 0x30) | 0) && m.u8(mt + 0xcc) === 0) m.w8(mt + 0x6ce, 1);
    }
    m.w32(mt + 0xc4, (m.i32(mt + 0xb0) + 8) | 0);
    // first pass: the hub for those not concerned, the others are checked
    // for being still on their way
    for (let i = 0; i < listN(m, mt); i++) {
      const p = listAt(m, mt, i);
      if (p === 0) continue;
      if (p !== m.u32(mt + 0x42424) && (m.u32(mt + 0x6c8) & 0x400) === 0 &&
          (m.i32(mt + 0x100) <= -1 || p !== m.u32(m.u32(mt + 0x78) + 0x88))) {
        PH.hub(m, p, 0);
        continue;
      }
      if (onTheirWay(m, mt, p, false)) L.ready = 0;
      SH.listRemove(m, p);
    }
    // second pass: everyone acts, then the same check
    for (let i = 0; i < listN(m, mt); i++) {
      const p = listAt(m, mt, i);
      if (p === 0) continue;
      AC.action(m, p);
      if (onTheirWay(m, mt, p, true)) L.ready = 0;
    }
    const t = m.i32(mt + 0xb0);
    if (t > m.i32(mt + 0x100) && t > m.i32(mt + 0x104) && t > m.i32(mt + 0x108)) OM.refereeRun(m, m.u32(mt + 0x78));
    OM.linesmanRun(m, m.u32(mt + 0x70));
    OM.linesmanRun(m, m.u32(mt + 0x74));
    // the next step: the taker's arrival or the wishes (+0xc4), within 8 ticks
    const tk = m.u32(mt + 0x42424);
    const c4 = m.i32(mt + 0xc4);
    const a34 = m.i32(tk + 0x34);
    const mx = c4 > a34 ? c4 : a34;
    const now = m.i32(mt + 0xb0);
    const cap = (now + 8) | 0;
    let bc = mx >= cap ? cap : mx;
    m.w32(mt + 0xbc, bc);
    if (m.u32(mt + 0x42550) !== 0) {
      if (bc >= cap) bc = cap;
      m.w32(mt + 0xbc, bc);
    }
    if (m.u8(mt + 0xcc) !== 0) return refereeQueues(m, mt, L);
    if (m.i32(tk + 0x34) > now) {
      const ball = ballOf(m, mt);
      const b8 = m.i32(ball + 8);
      if (b8 > m.i32(ball + 0x3f20) || b8 <= ((now + 0x10) | 0)) return refereeQueues(m, mt, L);
    }
    if (m.u32(mt + 0x4269c) !== 0 && m.i32(ballOf(m, mt) + 8) <= now) m.w32(mt + 0x4269c, 0);
    // the taker is at the spot: he places the ball
    const tk2 = m.u32(mt + 0x42424);
    if (m.i32(tk2 + 0x64) < 0x1e && Mv.distanceTo(m, tk2, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0) <= 0x14) {
      m.w8(mt + 0xcc, 1);
      P.placeRunner(m, m.u32(mt + 0x42424), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), -1);
      return refereeQueues(m, mt, L);
    }
    const ball = ballOf(m, mt);
    if (m.i32(ball + 8) > m.i32(ball + 0x3f20)) return ballComing(m, mt, L);
    return ballAtRest(m, mt, L);
  }

  // Is p (in the list of a stopped play) still on his way? Before the
  // restart is set (0x400 clear) the holder of a quick restart (+0x882 bit
  // 0) for the side in possession, out of the attacked box and near his
  // own end, or the taker, count. `after` is the second pass (after the
  // action), which also lets a man in the attacked box near the goal go.
  function onTheirWay(m, mt, p, after) {
    const t = m.i32(mt + 0xb0);
    if (m.i32(p + 0x34) <= t) return false;
    if ((m.u32(mt + 0x6c8) & 0x400) !== 0) return true;
    const nearOwn = () => {
      if (!A.nearOwnEnd(m, p, m.i32(mt + 0x6d4), 0x1c2)) return false;
      return m.i32(p + 0x34) > ((m.i32(mt + 0xb0) + 2) | 0);
    };
    if ((m.u8(p + 0x882) & 1) !== 0 && m.u32(mt + 0x5ed4) === m.u32(p + 0x70)) {
      if (!after) {
        if (!JC.inAttackedBoxHere(m, p) && nearOwn()) return true;
      } else {
        let check = true;
        if (JC.inAttackedBoxHere(m, p)) {
          if (!Q.queryDF0(m, mt)) check = false;
          else if (A.toGoal(m, p, true) <= 0xa && m.i32(p + 0x34) <= ((m.i32(mt + 0xb0) + 8) | 0)) check = false;
        }
        if (check && nearOwn()) return true;
      }
    }
    if (Q.queryDF0(m, mt) && m.i32(mt + 0xb0) < ((m.i32(m.u32(mt + 0x42424) + 0x34) + 0x50) | 0)) return true;
    return p === m.u32(mt + 0x42424);
  }

  // 008e7539: the ball is still travelling (its path ends after +0x3f20):
  // someone fetches it (+0x4269c); when that is the taker it is played to
  // him at the spot.
  function ballComing(m, mt, L) {
    if (m.u32(mt + 0x4269c) === 0) {
      const f = OM.sendChaser(m, mt, 1) >>> 0;
      m.w32(mt + 0x4269c, f);
      if (f === m.u32(mt + 0x42424)) {
        passToTaker(m, mt, f);
        stepNoLater(m, mt, (m.i32(ballOf(m, mt) + 8) + 0x10) | 0, m.i32(mt + 0xb0));
      } else if (f !== 0) {
        m.w32(mt + 0xbc, (m.i32(mt + 0xb0) + 8) | 0);
      } else {
        const t = m.i32(mt + 0xb0);
        m.w32(mt + 0xbc, (t + 8) | 0);
        m.w32(mt + 0xc8, 1);
        if (queued(m, mt, t)) return refereeQueues(m, mt, L);
        return takerHeads(m, mt);
      }
    }
    if ((m.u32(mt + 0x6c8) & 0x400) === 0) {
      m.w8(mt + 0x6ce, 1);
      return holdStill(m, mt, L);
    }
    restartTickGate(m, mt, m.i32(mt + 0xb0), m.i32(mt + 0x5edc));
    const e = m.i32(mt + 0x5edc);
    if ((e > -1 && m.i32(mt + 0xb0) >= e) || m.u32(mt + 0x4269c) !== 0) {
      restartTickDue(m, mt, m.i32(mt + 0xb0));
      L.fresh = 0;
    }
    return holdStill(m, mt, L);
  }

  // The ball is played to the taker f at the spot, and he runs there.
  function passToTaker(m, mt, f) {
    const pace = OL.managedPace(m, f);
    const keep = m.i32(m.u32(mt + 0x4269c) + 0x34);
    B.plotPath(m, ballOf(m, mt), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0, pace, 2, 0, 0x97, 1, keep, 1, 0);
    SH.planPathAt(m, m.u32(mt + 0x4269c), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), pace, 0x10, 0);
  }

  // A throw of the ball towards (6e0, 6e4) from the spot (6d0, 6d4) over
  // distance d (at most 0x258): short ones straight there, longer ones
  // with a spread of d/8 (`spot`) or a drawn heading and length.
  // Returns the tick to wait for.
  function throwBack(m, mt, d, keep) {
    const ball = () => ballOf(m, mt);
    if (d < 0xc8) {
      const sp = (OL.randPercentScaled(m, mt, 0x96) + 0x96) | 0;
      B.plotPath(m, ball(), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0, sp, 2, 0, 0x97, 1, keep, 1, -1);
      return (m.i32(ball() + 8) + 0x10) | 0;
    }
    return null;
  }

  // 008e77e5: the ball has arrived. Off the pitch with no restart set
  // yet, it is thrown back to the spot; else someone fetches it.
  function ballAtRest(m, mt, L) {
    if (OL.pointOffPitch(m, mt) && (m.u32(mt + 0x6c8) & 0x400) === 0) {
      m.w8(mt + 0x6ce, 1);
      let d = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4));
      if (d >= 0x258) d = 0x258;
      let wait = throwBack(m, mt, d, -1);
      if (wait === null) {
        const q = div(d, 8);
        const lo = (q - 1) | 0, hi = (q + 1) | 0;
        const x = (Mv.matchRandRange(m, mt, lo, hi) + m.i32(mt + 0x6e0)) | 0;
        const y = (Mv.matchRandRange(m, mt, lo, hi) + m.i32(mt + 0x6e4)) | 0;
        let sp = (OL.randPercentScaled(m, mt, 0x96) + 0x96) | 0;
        const h = div(d, 2);
        if (sp < h) sp = h;
        const vz = Mv.matchRandRange(m, mt, 2, 8);
        const pc = Mv.matchRandRange(m, mt, -2, 2);
        B.plotPath(m, ballOf(m, mt), x, y, 0, sp, vz, pc, 0x97, 0, -1, 1, -1);
        wait = (m.i32(ballOf(m, mt) + 0x3ed8) - 3) | 0;
      }
      stepNoLater(m, mt, wait, m.i32(mt + 0xb0));
      return refereeQueues(m, mt, L);
    }
    m.w8(mt + 0x6ce, (m.u32(mt + 0x6c8) & 0x400) === 0 ? 1 : 0);
    if (m.u32(mt + 0x4269c) === 0) m.w32(mt + 0x4269c, OM.sendChaser(m, mt, 0) >>> 0);
    let wait;
    const c = m.u32(mt + 0x4269c);
    if (c === m.u32(mt + 0x42424)) {
      passToTaker(m, mt, c);
      wait = (m.i32(ballOf(m, mt) + 8) + 0x10) | 0;
    } else {
      let d = B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4));
      if (d >= 0x258) d = 0x258;
      wait = throwBack(m, mt, d, (m.i32(m.u32(mt + 0x4269c) + 0x34) + 8) | 0);
      if (wait === null) {
        const len = div(mul(Mv.matchRandRange(m, mt, 5, 7), d), 10);
        let ang = (PE.angleTo(m, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6e0), m.i32(mt + 0x6e4)) +
          Mv.matchRandRange(m, mt, -0xa, 0xa)) | 0;
        if (C.i16(ang) < 0) ang = (ang + 0x168) | 0;
        if (C.i16(ang) > 0x167) ang = (ang - 0x168) | 0;
        const x = (B.spinDriftX(m, ang, len) + m.i32(mt + 0x6d0)) | 0;
        const y = (B.spinDriftY(m, ang, len) + m.i32(mt + 0x6d4)) | 0;
        let sp = (OL.randPercentScaled(m, mt, 0x64) + 0xc8) | 0;
        const h = div(len, 2);
        if (sp < h) sp = h;
        const vz = Mv.matchRandRange(m, mt, 2, 8);
        const pc = Mv.matchRandRange(m, mt, -2, 2);
        const keep = (m.i32(m.u32(mt + 0x4269c) + 0x34) + 8) | 0;
        B.plotPath(m, ballOf(m, mt), x, y, 0, sp, vz, pc, 0x97, 0, keep, 1, -1);
        wait = (m.i32(ballOf(m, mt) + 0x3ed8) - 3) | 0;
      }
    }
    const t = m.i32(mt + 0xb0);
    stepNoLater(m, mt, wait, t);
    if ((m.u32(mt + 0x6c8) & 0x400) !== 0) {
      restartTickGate(m, mt, t, m.i32(mt + 0x5edc));
      const e = m.i32(mt + 0x5edc);
      if ((e > -1 && t >= e) || m.u32(mt + 0x4269c) !== 0) {
        restartTickDue(m, mt, t);
        L.fresh = 0;
      }
    }
    return holdStill(m, mt, L);
  }

  // 008e7d33: the referee's queued decisions (+0x100 the advantage
  // decision, queue B +0x42550 / +0x108, queue A +0x4242c / +0x104), else
  // the restart is taken when all is ready.
  function refereeQueues(m, mt, L) {
    const e = m.i32(mt + 0x100);
    if (e > -1 && m.u32(m.u32(mt + 0x78) + 0x88) !== 0 && m.i32(mt + 0xb0) >= e) {
      RD.apply(m, mt);
      stepAfterPending(m, mt);
      return takerHeads(m, mt);
    }
    const notYet = q => {
      const bc = m.i32(mt + 0xbc);
      m.w32(mt + 0xbc, bc >= q ? q : bc);
      return takerHeads(m, mt);
    };
    const after = o => {
      const v0 = (m.i32(mt + 0xb0) + 0x10) | 0;
      const bc = m.i32(mt + 0xbc);
      const v = bc > v0 ? bc : v0;
      m.w32(mt + 0xbc, v);
      m.w32(mt + o, v);
      return takerHeads(m, mt);
    };
    if (m.u32(mt + 0x42550) !== 0) {
      const q = m.i32(mt + 0x108);
      if (q > m.i32(mt + 0xb0)) return notYet(q);
      OX.decisions(m, mt, false);
      return after(0x108);
    }
    if (m.u32(mt + 0x4242c) !== 0) {
      const q = m.i32(mt + 0x104);
      if (q > m.i32(mt + 0xb0)) return notYet(q);
      OX.decisions(m, mt, true);
      if (m.u8(mt + 0x1fd) !== 0) restartAgain(m, mt);
      return after(0x104);
    }
    return takeRestart(m, mt, L, e);
  }

  // 008e7e12: the decisions call for a new free kick (+0x1fd): its kind by
  // where it is, the taker (or the holder) sent to the spot.
  function restartAgain(m, mt) {
    evTeam(m, m.u32(mt + 0x5ed4), 0x21b9);
    if (m.u32(mt + 0x42424) === 0) m.w32(mt + 0x42424, m.u32(mt + 0x423f8));
    const set = k => m.w32(mt + 0x5ec4, k);
    const tk = () => m.u32(mt + 0x42424);
    const ex = m.i32(tk() + 0x80);
    const ey = Mv.endYUnflipped(m, tk());
    const ownHalf = () => B.inOwnHalf(m, ballOf(m, mt), m.u32(tk() + 0x6c), m.i32(mt + 0x6e4));
    if (B.distanceBetween(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), ex, ey) < 0xfa) set(0xf);
    else if (ownHalf() && B.onWing(m, ballOf(m, mt), m.i32(mt + 0x6e0))) set(0xd);
    else if (ownHalf()) set(0xe);
    else {
      const x = m.i32(mt + 0x6e0);
      const pc = m.u32(mt + 0x7c);
      const cx = x > m.i32(pc + 0x10) ? m.i32(pc + 0xc) : 0;
      const d = B.distanceBetween(x, m.i32(mt + 0x6e4), cx, Mv.endYFlipped(m, tk()));
      if (d <= 0x96) set(0xa);
      else if (d <= 0xfa) set(9);
      else {
        const gx = m.i32(tk() + 0x80);
        const d3 = B.distanceBetween(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), gx, Mv.endYFlipped(m, tk()));
        if (B.onWing(m, ballOf(m, mt), m.i32(mt + 0x6e0))) set(d3 <= 0xfa ? 7 : d3 > 0x15e ? 0xc : 8);
        else if (Q.queryC80(m, mt)) set(d3 <= 0x118 ? 7 : d3 > 0x15e ? 0xb : 8);
        else set(d3 <= 0x140 ? 7 : d3 > 0x190 ? 0xb : 8);
      }
    }
    sendTaker(m, mt);
    m.w32(mt + 0xc8, 0x28);
    OL.stampList(m, mt);
  }

  // 008e80a7: no decision pending: when all are ready, the ball placed
  // (+0xcc) and every queued tick past, the restart is taken.
  function takeRestart(m, mt, L, e100) {
    const blocked = () => { m.w32(mt + 0xc8, 1); return takerHeads(m, mt); };
    if (L.ready === 0 || m.u8(mt + 0xcc) === 0) return blocked();
    const e = m.i32(mt + 0x5edc);
    const t = m.i32(mt + 0xb0);
    if (e > t || m.i32(mt + 0x5ee0) > t || m.i32(mt + 0x5ee4) > t || e100 > t ||
        m.i32(mt + 0x104) > t || m.i32(mt + 0x108) > t || m.i32(mt + 0x10c) > t) return blocked();
    const inj = m.u32(mt + 0x1f8);
    if (inj !== 0) {
      if (m.u8(inj + 0x8a8) === 0) return blocked();
      if (!OL.actionIs1df(m, inj)) {
        const T = m.u32(mt + 0x5ec0);
        let wait = true;
        if (m.u32(inj + 0x6c) !== T && m.i32(m.u32(T + 0x444) + 0x884) >= 0xa) wait = false;
        if (wait && m.i32(inj + 0x9c8) > t) return blocked();
      }
    }
    // the version gates: a player sent off or in trouble (+0x5a0) holds the restart
    const f = m.u32(mt + 0x6c8);
    L.ready = 1;
    const sentOff = () => m.u8(m.u32(mt + 0x88) + 0x5a0) !== 0 || m.u8(m.u32(mt + 0x8c) + 0x5a0) !== 0;
    if ((f & 0xf800) !== 0) {
      const v = m.u16(mt + 6);
      m.w8(mt + 0x5ee8, 2);
      if (v >= 0xdd) L.ready = sentOff() ? 0 : 1;
      else L.ready = 1;
    } else if (sentOff()) {
      const v = m.u16(mt + 6);
      m.w8(mt + 0x5ee8, 2);
      L.ready = v < 0xd1 ? 1 : 0;
    }
    if ((f & 0x400) === 0) return (inj !== 0 ? injuryRestart : quickRestart)(m, mt, L, inj);
    restartTickGate(m, mt, t, e);
    L.d48 = m.u8(m.u32(m.u32(mt + 0x5ebc) + 0x444) + 0xd48);
    const sum = (m.u8(m.u32(other(m, mt) + 0x444) + 0xd48) + L.d48) & 0xff;
    const e2 = m.i32(mt + 0x5edc);
    if (e2 > -1 && t >= e2) {
      restartTickDue(m, mt, t);
      stepAfterPending(m, mt);
      return blocked();
    }
    // 008e83b1: a set restart is taken once nothing has changed since
    if (L.fresh === 0 || L.ready === 0) return blocked();
    const now = (m.i8(m.u32(other(m, mt) + 0x444) + 0xd48) + C.i8(L.d48)) | 0;
    if (C.i8(sum) !== now) return blocked();
    if (m.i32(mt + 0x5ee4) >= t) return blocked();
    return takeIt(m, mt);
  }

  // 008e85ba: the taker takes it; the next step is the list's.
  function takeIt(m, mt) {
    const tk = m.u32(mt + 0x42424);
    m.w32(mt + 0xc8, 0);
    RS.takerReady(m, tk, 0);
    m.w32(mt + 0xbc, OL.nextStepTick(m, mt));
    m.w8(mt + 0x5ee8, 0);
    return takerHeads(m, mt);
  }
  // the restart as it is taken: +0x5ec8 / +0x5ecc keep its side and kind,
  // +0x5ed0 the tick 0x50 on.
  function noteTaken(m, mt) {
    m.w32(mt + 0x5ec8, m.u32(mt + 0x5ec0));
    m.w32(mt + 0x5ecc, m.u32(mt + 0x5ec4));
  }

  // 008e83f4: play resumes after an injury (no restart set): both
  // managers' change (kind 4); when that made a substitution (+0xd48) or a
  // decision is still pending, wait; else the taker takes it.
  function injuryRestart(m, mt, L) {
    const ma = m.u32(m.u32(mt + 0x5ebc) + 0x444);
    const sum = (m.u8(m.u32(other(m, mt) + 0x444) + 0xd48) + m.u8(ma + 0xd48)) & 0xff;
    TC.change(m, ma, 4);
    TC.change(m, m.u32(other(m, mt) + 0x444), 4);
    stepAfterPending(m, mt);
    const now = (m.i8(m.u32(other(m, mt) + 0x444) + 0xd48) + m.i8(m.u32(m.u32(mt + 0x5ebc) + 0x444) + 0xd48)) | 0;
    const done = () => { m.w32(mt + 0x1f8, 0); return takerHeads(m, mt); };
    if (C.i8(sum) !== now) { m.w32(mt + 0xc8, 1); return done(); }
    const t = m.i32(mt + 0xb0);
    if (m.i32(mt + 0x5ee4) > t) {
      m.w32(mt + 0xbc, (t + 1) | 0);
      m.w32(mt + 0xc8, 1);
      return done();
    }
    if (L.ready === 0) return done();
    noteTaken(m, mt);
    const t2 = m.i32(mt + 0xb0);
    const tk = m.u32(mt + 0x42424);
    m.w32(mt + 0x5ed0, (t2 + 0x50) | 0);
    m.w32(mt + 0xc8, 0);
    RS.takerReady(m, tk, 0);
    m.w32(mt + 0xbc, OL.nextStepTick(m, mt));
    m.w8(mt + 0x5ee8, 0);
    return done();
  }

  // 008e8535: a quick restart (none set): the taker waits a draw of his
  // manager's hurry (+0x880 set: below 6, else below (20 - +0x884) / 4)
  // times 8 ticks.
  function quickRestart(m, mt, L) {
    if (L.ready === 0) return takerHeads(m, mt);
    const mg = m.u32(m.u32(mt + 0x5ec0) + 0x444);
    const n = m.u8(mg + 0x880) !== 0 ? 6 : div((0x14 - m.i32(mg + 0x884)) | 0, 4);
    const r = rb(m, mt, n);
    const since = (m.i32(mt + 0xb0) - m.i32(m.u32(mt + 0x42424) + 0x24)) | 0;
    if (since <= (r << 3)) return takerHeads(m, mt);
    noteTaken(m, mt);
    m.w32(mt + 0x5ed0, (m.i32(mt + 0xb0) + 0x50) | 0);
    return takeIt(m, mt);
  }

  // 008e8370: the taker (not the one fetching the ball, nor once placed)
  // heads for the spot when not there yet; the last step's tick is now.
  function takerHeads(m, mt) {
    const tk = m.u32(mt + 0x42424);
    if (tk !== 0 && m.u8(mt + 0xcc) === 0 && m.u32(mt + 0x4269c) !== tk) {
      const moving = m.i32(tk + 0x34) > m.i32(mt + 0xb0);
      const y = moving ? m.i32(tk + 0x3c) : m.i32(tk + 0x4c);
      const x = moving ? m.i32(tk + 0x38) : m.i32(tk + 0x48);
      if (B.distanceBetween(x, y, m.i32(mt + 0x6e0), m.i32(mt + 0x6e4)) !== 0) sendTaker(m, mt);
    }
    m.w32(mt + 0xc0, m.i32(mt + 0xb0));
    return END;
  }

  // ---- the loop (008e3100) ------------------------------------------------------------------
  // a3, a4 and a5 are chars in the original (movsx at the stop test).
  function simulate(m, mt, mode, a3 = -1, a4 = -1, a5 = -1, a6 = -1) {
    if (m.u8(mt + 8) !== 0) throw new NotPorted('simulate: quick-result mode (008ddcf0) is out of scope (S1)');
    if ((m.u8(mt + 0x6c8) & 0xc) !== 0) return 0;
    const st = { mode: mode | 0, a3: C.i8(a3), a4: C.i8(a4), a5: C.i8(a5), a6: a6 | 0,
      tick0: m.i32(mt + 0xb0), clock0: m.i32(mt + 0xac) };
    for (;;) {
      const r = tickBody(m, mt, st);
      if (r === RET0) return 0;
      if (r === RET0_INC) { m.w32(mt + 0xb0, (m.i32(mt + 0xb0) + 1) | 0); return 0; }
      if (r === ELAPSED) return (m.i32(mt + 0xb0) - st.tick0) | 0;
      // 008e8648: the end of the tick
      const f = m.u32(mt + 0x6c8);
      if ((f & 0x8000001) === 0 && (f & 0x20000) !== 0) m.w32(mt + 0xac, (m.i32(mt + 0xac) + 1) | 0);
      const t = (m.i32(mt + 0xb0) + 1) | 0;
      m.w32(mt + 0xb0, t);
      const elapsed = () => (m.i32(mt + 0xb0) - st.tick0) | 0;
      if (st.mode === 0) return elapsed();
      if (st.mode === 7) {
        if ((f & 1) !== 0 && t <= ((m.i32(mt + 0xbc) - 0x50) | 0)) continue;
        return elapsed();
      }
      if (st.mode === 6) {
        if (periodMatches(st.a3, f & 0xff) &&
            ((m.i32(mt + 0xac) - st.clock0) | 0) >= (((st.a4 * 0x3c + st.a5) | 0) << 3)) return elapsed();
      } else if (st.mode === 1) {
        if (((t - st.tick0) | 0) >= 0x28) return elapsed();
      } else if (st.mode === 2 || st.mode === 3) {
        if (((t - st.tick0) | 0) >= 0x1e0) return elapsed();
      }
      if (st.a6 !== -1 && t >= st.a6) return elapsed();
    }
  }

  const api = { simulate, tickBody, NotPorted };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSimulate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
