// Phase P3, stream M7: more functions of the match's outer layer (batch M5),
// ported from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m7.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in the other outer-*.js files:
//   MATCH +0x42414 the scorer, +0x42418 the last defender to touch the ball
//     (own goals), +0x4241c the player credited with the goal, +0x42420 the
//     last player on the ball, +0x42674 the provider (+0x42678 a short, >= 0
//     when he counts), +0x4240c the goal that changed the lead, +0x427b8 the
//     MATCH RANDOM, 0x00dbf11c a scratch global the original leaves values in.
//   MATCH_PLAYER +0xc60 / +0xc64 his match record and his season record,
//     +0x838 / +0x83c / +0x840 / +0x850 career and season goal counts,
//     +0x848 games played, +0x93c the shot's foot / head kind, +0xaa2 /
//     +0xaa3 "great goal" bytes, +0xaa5 / +0xaa6 goal counters by role.
//   MATCH_TEAM +0x58c the tick of the last goal, +0x594 / +0x595 "two up" /
//     "three up" bytes, +0x598 the pressure figure, +0x630 a byte for a
//     team that counts milestones.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Pe = node ? require('./person.js') : root.CMPerson;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./cached.js') : root.CMCached;
  const EV = node ? require('./events.js') : root.CMEvents;
  const CM = node ? require('./commentary.js') : root.CMCommentary;
  const CH = node ? require('./chance.js') : root.CMChance;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;
  const OM = node ? require('./outer-mid.js') : root.CMOuterMid;
  const OT = node ? require('./outer-late.js') : root.CMOuterLate;
  const B2 = node ? require('./build.js') : root.CMBuild;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const OF = node ? require('./outer-flow.js') : root.CMOuterFlow;
  const RK = node ? require('./restart-kickoff.js') : root.CMRestartKickoff;
  const TI = node ? require('./team-instructions.js') : root.CMTeamInstructions;
  const TC = node ? require('./tactical-change.js') : root.CMTacticalChange;
  const DM = node ? require('./dismiss.js') : root.CMDismiss;
  const BK = node ? require('./booking.js') : root.CMBooking;
  const K = node ? require('./knock.js') : root.CMKnock;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const RD = node ? require('./referee-decision.js') : root.CMRefereeDecision;

  const { div, i16 } = C;
  const SCRATCH = 0x00dbf11c;
  const TO_MIN = 0x00c42878;        // the double 480
  const WINDOW = 0x00c42ba8;        // the double 9600
  const BACK = 0x00c42ba0;          // the double -480

  class Unported extends Error {}

  // The original passes the addresses of stack locals to 008d2980; the port
  // maps them in a view of m (as events.js withLocal does), so their bytes
  // never reach the heap or the globals.
  const FRAME = 0xffffe400;
  function withLocal(m, f) {
    const lo = FRAME;
    const bytes = new Uint8Array(0x20);
    const dv = new DataView(bytes.buffer);
    const mine = (a, n) => (a >>> 0) >= lo && (a >>> 0) + n <= lo + 0x20;
    const mm = Object.create(m);
    mm.u8 = a => (mine(a, 1) ? bytes[(a >>> 0) - lo] : m.u8(a));
    mm.i8 = a => (mine(a, 1) ? dv.getInt8((a >>> 0) - lo) : m.i8(a));
    mm.u16 = a => (mine(a, 2) ? dv.getUint16((a >>> 0) - lo, true) : m.u16(a));
    mm.i16 = a => (mine(a, 2) ? dv.getInt16((a >>> 0) - lo, true) : m.i16(a));
    mm.u32 = a => (mine(a, 4) ? dv.getUint32((a >>> 0) - lo, true) : m.u32(a));
    mm.i32 = a => (mine(a, 4) ? dv.getInt32((a >>> 0) - lo, true) : m.i32(a));
    mm.w8 = (a, v) => (mine(a, 1) ? dv.setUint8((a >>> 0) - lo, v & 0xff) : m.w8(a, v));
    mm.w16 = (a, v) => (mine(a, 2) ? dv.setUint16((a >>> 0) - lo, v & 0xffff, true) : m.w16(a, v));
    mm.w32 = (a, v) => (mine(a, 4) ? dv.setUint32((a >>> 0) - lo, v >>> 0, true) : m.w32(a, v));
    return f(mm, lo);
  }

  // 0095e4c0 (00952190): the pitch's centre x (+0x10 of MATCH +0x7c).
  const centreX = (m, t) => m.i32(m.u32(m.u32(t + 0x62c) + 0x7c) + 0x10);
  // 0095e4d0 (009521a0): the y of the goal the team attacks: the pitch
  // length for the team that kicked off (MATCH +0x5ebc), else 0.
  function goalY(m, t) {
    const mt = m.u32(t + 0x62c);
    if ((t >>> 0) !== m.u32(mt + 0x5ebc)) return 0;
    return m.i32(m.u32(mt + 0x7c) + 8);
  }
  // 00966390 (0095a070): a short times -20.
  const timesMinus20 = v => Math.imul(i16(v), -0x14);

  const shots = k => k === 0x132 || k === 0x133 || k === 0x134 || k === 0x135 || k === 0x137;
  const penalty = k => k >= 0x138 && k <= 0x13b;
  const inc8 = (m, a) => m.w8(a, m.u8(a) + 1);
  const rec = (m, p) => m.u32(p + 0xc60);

  // The distance line of a goal: 0x1fa1 / 0x1fa0 / 0x1f9f beyond 350 / 250
  // / 180 (the distance rounded to fives).
  function distanceLine(m, mt, who, d) {
    const say = code => EV.playerEvent(m, who(), code, Math.imul(div((d + 0x19) | 0, 0x32), 5), 0);
    if (d > 0x15e) { say(0x1fa1); return true; }
    if (d > 0xfa) { say(0x1fa0); return true; }
    if (d > 0xb4) { say(0x1f9f); return true; }
    return false;
  }

  // 008d6f00 (008cc7f0): a goal for `team`. `replay` (a byte) set: the goal
  // is only told again (lines and draws, no counts), with a draw below 4
  // that may cut it short at each step.
  // Without MATCH +8 (the 2D match): the conceding keeper's record and
  // both squads' morale move, the score goes up (0095e3e0), the managers
  // talk; then the goal is credited: to the defender at +0x42418 as an own
  // goal, or to the scorer +0x42414 (the last player on the ball +0x42420
  // may take it over when he is the scorer's team mate, the scorer becoming
  // the provider +0x42674), or to +0x42420 when there is no scorer; each
  // adds a MATCH_STATS record (008c2520) with flags describing the goal.
  // Then commentary: the shot's quality (008d2980), milestones of the
  // scorer's goal counts, the scoreline, the time of the goal; the keeper's
  // part; a crowd line; the actors' mood (00901600); the team's last-goal
  // tick and the lead-changing goal +0x4240c.
  // With MATCH +8 (incidents only) the scorer's record, a draw below 30
  // (penalty miss when 0 is not drawn, 008cdd60) and a stats record only.
  function goal(m, mt, team, replay, hooks) {
    replay &= 0xff;
    const pen = replay !== 0;
    const side = (team >>> 0) !== m.u32(mt + 0x88) ? 1 : 0;
    const keeperSlot = (mt + 4 * (0x108fb - side)) >>> 0;
    const stats = () => m.u32(mt + 0x90);
    let local20 = 0, gave = 0;
    let c = 0, b18 = 0, d8 = 0, big = 0;
    const lead21 = Q.teamCompare(m, team, 0, true) & 0xff;
    if (m.u8(mt + 8) === 0) {
      withLocal(m, (mm, L) => {
        CH.chanceValue(mm, mt, team, L, L + 4, L + 8, L + 0xc, 2);
        c = mm.i32(L); b18 = mm.i32(L + 4); d8 = mm.i32(L + 8); big = mm.u8(L + 0xc);
      });
    }
    if (!pen) {
      inc8(m, rec(m, m.u32(keeperSlot)) + 0xf);
      OL.squadMorale(m, team, m.i32(mt + 0xa0e68), 0);
      OL.squadMorale(m, m.u32(team + 0x28), m.i32(mt + 0xa0e6c), 1);
      const v = m.i32(mt + 0xa0e80);
      A.moraleChange(m, m.u32(m.u32(team + 0x28) + 0x4cc), v);
    }
    OL.scoreGoal(m, team);
    const ours = (m.i8(team + 4) + m.i8(team + 0x4ac)) | 0;
    const opp0 = m.u32(team + 0x28);
    const theirs = (m.i8(opp0 + 0x4ac) + m.i8(opp0 + 4)) | 0;
    const tie = OL.winsTie(m, team, 0) & 0xff;
    if (!pen) {
      OM.talkUp(m, team);
      OM.talkDown(m, m.u32(team + 0x28));
    }
    const minute = () => P.periodMinute(m, mt, m.i32(mt + 0xac));
    // 008c2520 on MATCH_STATS: side byte, the person's shirt byte, the kind
    // and the minute, then three ints.
    const append = (b1, who, kind, mn, d1, d2, d3) => A.appendRecord18(m, stats(), b1 & 0xff, m.u8(who + 0x830),
      kind, mn, d1, d2, d3);

    if (m.u8(mt + 8) !== 0) {
      const s0 = m.u32(mt + 0x42414);
      inc8(m, rec(m, s0) + 0xe);
      const v = Mv.ftol(m.i32(mt + 0x6b4) * A.f64(m, TO_MIN) / A.f64(m, mt + 0xa0f48));
      const r = B.randomLogged(m, mt, 0x1e);
      let kind, mn, d2, d3;
      if (r === 0) {
        inc8(m, rec(m, m.u32(mt + 0x42414)) + 0x10);
        inc8(m, rec(m, m.u32(mt + 0x42414)) + 0x11);
        inc8(m, m.u32(m.u32(mt + 0x42414) + 0xc64) + 0xc);
        inc8(m, m.u32(m.u32(mt + 0x42414) + 0xc64) + 0xd);
        const mv = m.i32(mt + 0xa0e58);
        A.moraleChange(m, m.u32(mt + 0x42414), mv);
        OT.teamNote(m, team, v, m.i8(m.u32(mt + 0x42414) + 0x830), 1);
        d2 = -1; d3 = -1;
        mn = minute();
        kind = 3;
      } else {
        const mv = m.i32(mt + 0xa0e5c);
        A.moraleChange(m, m.u32(mt + 0x42414), mv);
        OT.teamNote(m, team, v, m.i8(m.u32(mt + 0x42414) + 0x830), 0);
        [d2, d3] = incidentShot(m, mt, m.u32(mt + 0x42414));
        mn = minute();
        kind = 1;
      }
      append(side, m.u32(mt + 0x42414), kind, mn, v, d2, d3);
      if (m.u32(mt + 0x42674) !== 0) {
        A.moraleChange(m, m.u32(mt + 0x42674), m.i32(mt + 0xa0e64));
        inc8(m, rec(m, m.u32(mt + 0x42674)) + 0x14);
      }
      return;
    }

    if (!pen) {
      if (m.u32(mt + 0x42414) !== 0 && m.i32(mt + 0x1a0) === 0x130) {
        inc8(m, m.u32(team + 0x628) + 0x10);
      } else if (m.u32(mt + 0x5ec8) === (team >>> 0) && m.i32(mt + 0x5ed0) > ((m.i32(mt + 0xb0) - 0x50) | 0)) {
        const k = m.i32(mt + 0x5ecc);
        if (k === 1) inc8(m, m.u32(team + 0x628) + 0xe);
        else if (k >= 8 && k <= 0xc) inc8(m, m.u32(team + 0x628) + 0xf);
      }
    }
    EV.teamEvent(m, team, 0x1fff + (pen ? 1 : 0), 0, 0);
    if (!pen) {
      const q = m.u32(mt + 0x423fc);
      if (q !== 0 && m.u32(q + 0x6c) !== (team >>> 0)) {
        const t50 = (m.i32(mt + 0xb0) - 0x50) | 0;
        if (m.i32(mt + 0x42404) > t50) m.w32(q + 0xb1c, (m.i32(q + 0xb1c) + 1) | 0);
      }
    }

    // own goal: credited to +0x42418
    const ownGoal = () => {
      A.moraleChange(m, m.u32(mt + 0x42418), m.i32(mt + 0xa0e60));
      const og = m.u32(mt + 0x42418);
      const v = -m.i8(og + 0x830) | 0;
      OT.teamNote(m, team, m.i32(mt + 0xac), v, 0);
      const code = (m.u8(m.u32(mt + 0x42418) + 0x882) & 1) ? 0x2214 : 0x1fcf;
      EV.playerEvent(m, m.u32(mt + 0x42418), code, 0, 0);
      m.w8(m.u32(mt + 0x42418) + 0xb20, 1);
      if (m.u32(mt + 0x42414) !== 0) {
        if (m.u32(mt + 0x42674) !== 0) {
          const pv = m.u32(mt + 0x42674);
          A.moraleChange(m, pv, m.i32(mt + 0xa0e64));
          if (m.i16(mt + 0x42678) > -1) inc8(m, rec(m, m.u32(mt + 0x42674)) + 0x34);
          m.w32(mt + 0x42674, 0);
        }
        inc8(m, rec(m, m.u32(mt + 0x42414)) + 0x14);
        m.w8(m.u32(mt + 0x42414) + 0xb20, 1);
      }
      const mn = minute();
      append(1 - side, m.u32(mt + 0x42418), 2, mn, m.i32(mt + 0xb0), -1, -1);
    };
    const ownGoalTold = () => {
      EV.playerEvent(m, m.u32(mt + 0x42418), 0x20fa, 0, 0);
      m.w8(m.u32(mt + 0x42418) + 0xb20, 1);
    };

    // The goal's crediting (up to the stats record); 'draw' asks for the
    // draw below 4 (008c5550) that may end a retold goal here.
    const credit = () => {
      const c18 = m.u32(mt + 0x42418);
      let toScorer = false;
      if (c18 === 0) toScorer = true;
      else if (m.u16(mt + 6) >= 0xcc) {
        const a = m.u32(mt + 0x42420);
        if (a !== c18) {
          if (m.u32(mt + 0x42414) !== 0) toScorer = true;
          else if (m.u32(a + 0x6c) === (team >>> 0)) toScorer = true;
        }
      }
      if (!toScorer) {
        if (pen) { ownGoalTold(); return 'draw'; }
        ownGoal();
        return 'on';
      }
      let scorer = m.u32(m.u32(mt + 0x42420) + 0x6c) === (team >>> 0);
      if (!scorer) {
        const f0 = m.i32(mt + 0xf0), f4 = m.i32(mt + 0xf4);
        let check = true;
        if (f0 < f4 && f4 < m.i32(m.u32(mt + 0x68) + 4)) check = false;
        if (check) {
          const k = (6 - div(m.i32(mt + 0x1bc), 100)) | 0;
          const lo = m.u16(mt + 6) < 0xcd ? 1 : 2;
          const n = k < lo ? lo : (k > 4 ? 4 : k);
          const ball = m.u32(mt + 0x68);
          if (f0 >= ((m.i32(ball + 4) - n * 8) | 0) && m.u32(mt + 0x42414) !== 0) {
            const bh = m.i16(ball + 0x3eec);
            if (i16(B.headingDifference(m, m.u16(mt + 0x1c6), bh)) <= 0x2d) scorer = true;
            else if (B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x1a4), m.i32(mt + 0x1a8)) <= 0x14) scorer = true;
            else if (m.u32(mt + 0x42414) !== 0) {
              const a = m.u32(mt + 0x42420);
              if ((m.u8(a + 0x882) & 1) || m.i32(a + 0x8f4) === 0x2c5) scorer = true;
            }
          }
        }
      }
      if (!scorer) {
        if (m.u32(mt + 0x42418) === 0 || !(m.u8(m.u32(mt + 0x42420) + 0x882) & 1)) {
          m.w32(mt + 0x42418, m.u32(mt + 0x42420));
        }
        if (pen) { ownGoalTold(); return 'draw'; }
        ownGoal();
        return 'on';
      }
      const s = m.u32(mt + 0x42414);
      if (s === 0) {
        // no scorer: the last player on the ball
        const a = m.u32(mt + 0x42420);
        m.w32(mt + 0x4241c, a);
        m.w8(a + 0xb20, 1);
        if (pen) {
          EV.playerEvent(m, m.u32(mt + 0x42420), 0x2115, 0, 0);
          return 'draw';
        }
        inc8(m, rec(m, m.u32(mt + 0x42420)) + 0x12);
        inc8(m, rec(m, m.u32(mt + 0x42420)) + 0x13);
        inc8(m, rec(m, m.u32(mt + 0x42420)) + 0xe);
        A.moraleChange(m, m.u32(mt + 0x42420), m.i32(mt + 0xa0e5c));
        const p = m.u32(mt + 0x42420);
        const gy = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
        const e80 = div(m.i32(p + 0x80), 10), y = div(m.i32(p + 0x4c), 10), x = div(m.i32(p + 0x48), 10);
        Pe.setBytes8(m, p + 0x9a0, [5, m.u8(p + 0x830), -1, 0, x, y, e80, div(gy, 10)]);
        EV.playerEvent(m, m.u32(mt + 0x42420), 0x2114, 0, 0);
        OT.teamNote(m, team, m.i32(mt + 0xac), m.i8(m.u32(mt + 0x42420) + 0x830), 0);
        const mn = minute();
        append(side, m.u32(mt + 0x42420), 1, mn, m.i32(mt + 0xb0), 0, 0x100000);
        return 'on';
      }
      const a = m.u32(mt + 0x42420);
      const takeOver = a !== s && m.u32(a + 0x6c) === m.u32(s + 0x6c);
      const scoredNote = () => {
        const k = m.i32(mt + 0x1a0);
        if (penalty(k)) {
          inc8(m, rec(m, m.u32(mt + 0x42414)) + 0x11);
          inc8(m, m.u32(m.u32(mt + 0x42414) + 0xc64) + 0xd);
          A.moraleChange(m, m.u32(mt + 0x42414), m.i32(mt + 0xa0e58));
          m.w8(m.u32(mt + 0x42414) + 0x9a4, 0x18);
          OT.teamNote(m, team, m.i32(mt + 0xac), m.i8(m.u32(mt + 0x42414) + 0x830), 1);
        } else {
          A.moraleChange(m, m.u32(mt + 0x42414), m.i32(mt + 0xa0e5c));
          m.w8(m.u32(mt + 0x42414) + 0x9a4, 5);
          OT.teamNote(m, team, m.i32(mt + 0xac), m.i8(m.u32(mt + 0x42414) + 0x830), 0);
        }
        EV.playerEvent(m, m.u32(mt + 0x42414), 0x1fce, 0, 0);
      };
      const scorerP = () => m.u32(mt + 0x42414);
      if (takeOver) {
        m.w32(mt + 0x42674, s);
        m.w32(mt + 0x42414, a);
        m.w8(a + 0xb20, 1);
        gave = 1;
        m.w32(mt + 0x4241c, m.u32(mt + 0x42414));
        if (pen) {
          EV.playerEvent(m, m.u32(mt + 0x42414), 0x20f9, 0, 0);
          if (B.randomLogged(m, mt, 4) === 0) return 'stop';
          if (A.farBox(m, m.u32(mt + 0x42414), m.i32(m.u32(mt + 0x42414) + 0x48), m.i32(m.u32(mt + 0x42414) + 0x4c), 0xb4, 0xdc)) return 'draw';
          if (shots(m.i32(mt + 0x1a0))) return 'draw';
          distanceLine(m, mt, scorerP, m.i32(mt + 0x1b0));
          return 'draw';
        }
        inc8(m, rec(m, m.u32(mt + 0x42414)) + 0xe);
        scoredNote();
        const sp = m.u32(mt + 0x42414);
        if (!A.farBox(m, sp, m.i32(sp + 0x48), m.i32(sp + 0x4c), 0xb4, 0xdc) && !shots(m.i32(mt + 0x1a0))) {
          distanceLine(m, mt, scorerP, m.i32(mt + 0x1b0));
        }
        const mn = minute();
        append(side, m.u32(mt + 0x42414), 1, mn, m.i32(mt + 0xb0), 0, 0);
        return 'on';
      }
      m.w32(mt + 0x4241c, s);
      m.w8(s + 0xb20, 1);
      if (m.u32(mt + 0x42414) === m.u32(mt + 0x42674)) m.w32(mt + 0x42674, 0);
      if (pen) {
        EV.playerEvent(m, m.u32(mt + 0x42414), 0x20f9, 0, 0);
        if (B.randomLogged(m, mt, 4) === 0) return 'stop';
        distanceLine(m, mt, scorerP, m.i32(mt + 0x1b0));
        return 'draw';
      }
      inc8(m, rec(m, m.u32(mt + 0x42414)) + 0xe);
      scoredNote();
      const d = m.i32(mt + 0x1b0);
      if (d > 0xfa) distanceLine(m, mt, scorerP, d);
      else if (d >= 0xc8 && m.i32(mt + 0x1a0) !== 0x136) {
        const sp = m.u32(mt + 0x42414);
        if (!A.farBox(m, sp, m.i32(sp + 0x48), m.i32(sp + 0x4c), 0xb4, 0xdc) && !shots(m.i32(mt + 0x1a0))) {
          EV.playerEvent(m, m.u32(mt + 0x42414), 0x1f9f, Math.imul(div((m.i32(mt + 0x1b0) + 0x19) | 0, 0x32), 5), 0);
        }
      }
      // the goal's description flags
      const k = m.i32(mt + 0x1a0);
      switch (k) {
        case 0x12d: local20 = 0x40000; break;
        case 0x12e: local20 = 0x800; break;
        case 0x12f: local20 = 8; break;
        case 0x130: local20 = 0x400; break;
        case 0x131: local20 = 0x80; break;
        case 0x132: case 0x134: case 0x137: local20 = 1; break;
        case 0x133: local20 = 0x40001; break;
        case 0x135: local20 = 0x200; break;
        case 0x136: local20 = 0x40; break;
        case 0x138: local20 = 0x41000; break;
        case 0x139: case 0x13a: case 0x13b: local20 = 0x1000; break;
        case 0x13c: local20 = 0x100; break;
        default: break;
      }
      const far = () => {
        const x = m.i32(mt + 0x1cc), y = m.i32(mt + 0x1d0);
        return A.farBox(m, m.u32(mt + 0x42414), x, y, 0xb4, 0xdc);
      };
      const e1bc = m.i32(mt + 0x1bc);
      if (e1bc >= 0x2bc) {
        local20 |= 0x40000;
        if (m.i32(mt + 0x1b0) >= 0xc8 && m.i32(mt + 0x1ac) >= 0x14 && !far()) local20 |= 0x20;
      } else if (!shots(k) && e1bc <= 0x190) {
        local20 |= 0x80000;
      }
      if (m.i32(mt + 0x1b0) < 0x64) local20 |= 0x2000;
      else if (!far()) {
        const d2 = m.i32(mt + 0x1b0);
        if (d2 > 0x12c) local20 |= 0x8000;
        else if (d2 >= 0xc8) local20 |= 0x4000;
      }
      {
        const a2 = m.u32(mt + 0x42420);
        if (m.u32(a2 + 0x6c) !== (team >>> 0) && !(m.u8(a2 + 0x882) & 1)) local20 |= 0x10000;
      }
      if (m.i32(m.u32(mt + 0x68) + 0x3f00) !== 0) local20 |= 0x20000;
      if (c > b18) local20 |= 0x200000;
      {
        const sp = m.u32(mt + 0x42414);
        const ty = m.i32(sp + 0x990), tx = m.i32(sp + 0x98c);
        if (Mv.distanceTo(m, sp, tx, ty, 1) > 0xc8) {
          local20 |= 0x400000;
          const sp1 = m.u32(mt + 0x42414);
          if (A.nearFarEnd(m, sp1, m.i32(sp1 + 0x990), 300)) local20 |= 0x1000000;
          else {
            const sp2 = m.u32(mt + 0x42414);
            if (A.nearFarEnd(m, sp2, m.i32(sp2 + 0x990), 0x1c2)) local20 |= 0x800000;
            else {
              const sp3 = m.u32(mt + 0x42414);
              local20 |= A.shortOf84(m, sp3, m.i32(sp3 + 0x990)) ? 0x4000000 : 0x2000000;
            }
          }
        }
      }
      switch (m.u32(m.u32(mt + 0x42414) + 0x93c)) {
        case 0: break;
        case 1: local20 |= 0x8000000; break;
        case 2: local20 |= 0x10400000; break;
        case 3: local20 |= 0x20400000; break;
        default: local20 |= 0x40400000; break;
      }
      const half = div(c, 2);
      const hi = (b18 + 0xbb8) | 0;
      const capped = hi < half ? hi : half;
      const v1 = b18 > capped ? b18 : (hi < half ? hi : half);
      const lo2 = b18 < d8 ? b18 : d8;
      const third = div(d8, 3);
      const v2 = third > lo2 ? third : (b18 < d8 ? b18 : d8);
      let sum = (v1 + v2) | 0;
      m.w32(SCRATCH, sum);
      if (c > 0xbb8 && sum > 0xbb8 && b18 > 0xbb8) {
        sum = (sum + div((c - 0xbb8) | 0, 2)) | 0;
        m.w32(SCRATCH, sum);
      }
      const kind = penalty(m.i32(mt + 0x1a0)) ? 3 : 1;
      const mn = minute();
      append(side, m.u32(mt + 0x42414), kind, mn, m.i32(mt + 0xb0), sum, local20 >>> 0);
      return 'on';
    };

    const step = credit();
    if (step === 'stop') return;
    if (step === 'draw' && B.randomLogged(m, mt, 4) === 0) return;

    // after the crediting (0x8d8110)
    const draw4 = () => B.randomLogged(m, mt, 4) === 0;
    if (m.u32(mt + 0x42674) !== 0) {
      m.w8(m.u32(mt + 0x42674) + 0xb20, 1);
      if (!pen) {
        A.moraleChange(m, m.u32(mt + 0x42674), m.i32(mt + 0xa0e64));
        inc8(m, rec(m, m.u32(mt + 0x42674)) + 0x14);
        if (m.i16(mt + 0x42678) > -1) inc8(m, rec(m, m.u32(mt + 0x42674)) + 0x34);
      }
    }
    {
      const ball = m.u32(mt + 0x68);
      if (m.i32(ball + 0x3ef8) > m.i32(ball + 4)) {
        EV.teamEvent(m, team, m.i32(ball + 0x3f00) !== 0 ? 0x2175 : 0x2176, 0, 0);
        if (pen && draw4()) return;
      }
    }
    const p1c = () => m.u32(mt + 0x4241c);
    const say = (code, v) => EV.playerEvent(m, p1c(), code, v | 0, 0);
    const pf = pen ? 1 : 0;
    if (m.u32(mt + 0x4241c) !== 0) {
      if (pen && draw4()) return;
      if (big !== 0) {
        A.moraleChange(m, p1c(), m.i32(mt + 0xa0e7c));
        const v = m.i32(p1c() + 0x93c);
        const val = () => Math.imul(div((m.i32(mt + 0x1b0) + 0x19) | 0, 0x32), 5);
        if (v > 2) {
          say(0x21ef, v);
          if (!pen) {
            const p = p1c();
            const k93 = m.i32(p + 0x93c);
            const dv = val();
            const mn = minute();
            append(side, p, 9, mn, m.i32(mt + 0xb0), dv, k93);
            m.w8(p1c() + 0xaa2, 1);
          }
        } else {
          say(0x201a, v);
          if (!pen) {
            const dv = val();
            const mn = minute();
            append(side, p1c(), 0xa, mn, m.i32(mt + 0xb0), dv, -1);
            m.w8(p1c() + 0xaa2, 1);
          }
        }
      } else if (c > 0x1388) {
        if (b18 > 0x1388) {
          A.moraleChange(m, p1c(), m.i32(mt + 0xa0e70));
          say(0x2013, 0);
          if (!pen) m.w8(p1c() + 0xaa2, 1);
        } else if (b18 > 0xbb8) {
          A.moraleChange(m, p1c(), m.i32(mt + 0xa0e78));
          say(0x2014, 0);
          if (!pen) m.w8(p1c() + 0xaa3, 1);
        } else {
          say(0x2019, 0);
        }
      } else if (b18 > 0x1388) {
        A.moraleChange(m, p1c(), m.i32(mt + 0xa0e70));
        say(c > 0xbb8 ? 0x2015 : 0x201b, 0);
        if (!pen) m.w8(p1c() + 0xaa2, 1);
      } else if (c > 0xbb8) {
        if (b18 > 0xbb8) {
          A.moraleChange(m, p1c(), m.i32(mt + 0xa0e78));
          say(0x2016, 0);
          if (!pen) m.w8(p1c() + 0xaa3, 1);
        } else {
          say(m.u8(team + 0x570) !== 0 ? 0x2017 + 0x1d6 : 0x2017, 0);
        }
      } else if (b18 > 0xbb8) {
        A.moraleChange(m, p1c(), m.i32(mt + 0xa0e78));
        say(0x2018, 0);
        if (!pen) m.w8(p1c() + 0xaa3, 1);
      }
      milestones();
      // 0x8d8c56
      if (m.u8(team + 0x570) !== 0) say(0x21ec, 0);
      if (pen) {
        if (draw4()) return;
      } else {
        const n = (m.u8(rec(m, p1c()) + 0xe) + pf) | 0;
        if (n === 1 && CM.lineAllowed(m, p1c(), 0x2204)) {
          CM.lineAllowed(m, p1c(), 0x2204);
        } else if (CM.lineAllowed(m, p1c(), 0x21fd)) {
          say(0x21fd, 0);
        } else if (((m.u8(rec(m, p1c()) + 0xe) + pf) | 0) === 1 && b18 > 0x5dc && CM.lineAllowed(m, p1c(), 0x2205)) {
          say(0x2205, 0);
        }
      }
    }

    // the scorer's goal counts (0x8d84c6)
    function milestones() {
      const p = p1c();
      const played = m.i32(p + 0x848);
      const g = () => m.u8(rec(m, p1c()) + 0xe);
      const tell = (kind, d2) => {
        const mn = minute();
        append(side, p1c(), kind, mn, m.i32(mt + 0xb0), d2, -1);
      };
      const hat = () => {
        const n = (g() + pf) | 0;
        if (n === 3) {
          say(0x1fd5, 0);
          if (!pen) tell(0x11, -1);
        } else if (n === 2) say(0x2212, 0);
      };
      const count = (code, off, kind) => {
        hat();
        say(code, (g() + m.i32(p1c() + off) + pf) | 0);
        if (pen) return;
        const q = p1c();
        const v = (m.u8(rec(m, q) + 0xe) + m.i32(q + off)) | 0;
        const mn = minute();
        append(side, q, kind, mn, m.i32(mt + 0xb0), v, -1);
      };
      if (played === 0) {
        if (((g() + pf) | 0) === 1) {
          say(CM.lineAllowed(m, p, 0x21b6) ? 0x21b6 : 0x2010, 0);
          if (!pen) tell(0x18, -1);
          return;
        }
        if (((g() + pf) | 0) === 3) {
          say(0x2011, 0);
          if (!pen) tell(0x19, -1);
          return;
        }
      }
      const g0 = m.u8(rec(m, p) + 0xe);
      const total = (m.i32(p + 0x838) + pf + g0) | 0;
      if (total === 1) {
        if (m.u8(team + 0x630) !== 0) {
          say(0x200b, 1);
          if (!pen) tell(0x13, 1);
        } else {
          say(0x200f, 0);
          if (!pen) tell(0x17, -1);
        }
        return;
      }
      const t840 = (m.i32(p + 0x840) + pf + g0) | 0;
      if (t840 === 1) {
        say(0x2012, 0);
        if (!pen) tell(0x1a, -1);
        return;
      }
      if (m.u8(team + 0x630) !== 0 && total >= 10 && total % 10 === 0) {
        count(0x200b, 0x838, 0x13);
        return;
      }
      if (total === 0x32 || (total >= 100 && total % 100 === 0)) {
        count(0x200a, 0x838, 0x12);
        return;
      }
      const h = m.i32(p + 0x83c);
      if (h !== m.i32(p + 0x838)) {
        const h2 = (h + pf + g0) | 0;
        if (h2 === 0x32 || (h2 >= 100 && h2 % 100 === 0)) {
          count(0x200c, 0x83c, 0x14);
          return;
        }
      }
      if (m.i32(p + 0x840) !== m.i32(p + 0x83c) && t840 >= 100 && t840 % 100 === 0) {
        count(0x200d, 0x840, 0x15);
        return;
      }
      const w = (m.i32(p + 0x850) + pf + g0) | 0;
      if (w === 1 || (w >= 5 && w % 5 === 0)) {
        count(0x200e, 0x850, 0x16);
        return;
      }
      hat();
    }

    // 0x8d8d2f: the provider
    if (m.u32(mt + 0x42674) !== 0 && d8 > 0xbb8) {
      const pv = m.u32(mt + 0x42674);
      A.moraleChange(m, pv, m.i32(mt + 0xa0e74));
      EV.playerEvent(m, m.u32(mt + 0x42674), 0x21ee, 0, 0);
      if (pen) {
        if (draw4()) return;
      } else if (CM.lineAllowed(m, m.u32(mt + 0x42674), 0x21fd)) {
        EV.playerEvent(m, m.u32(mt + 0x42674), 0x21fd, 0, 0);
      }
    }

    const rest = scoreline();
    if (rest === 'stop') return;
    keeperPart();
    crowd();
    if (pen) return;
    wrapUp();

    // 0x8d8da6 .. 0x8d93bd: lines about the scoreline and the time
    function scoreline() {
      const opp = () => m.u32(team + 0x28);
      const scale = (pct) => OL.scaleSquadBcc(m, opp(), 0, pct);
      const drawCut = () => (draw4() ? 'stop' : 'on');
      if (m.u32(mt + 0x6c8) & 0x1000000) {
        EV.teamEvent(m, team, 0x1fd4, 0, 0);
        if (pen) return drawCut();
        const s = m.u32(mt + 0x4241c);
        const v = s !== 0 ? m.i8(s + 0x830) : -1;
        const mn = minute();
        A.appendRecord18(m, stats(), side, v & 0xff, 0xb, mn, m.i32(mt + 0xb0), -1, -1);
        return 'on';
      }
      const window = () => Mv.ftol(A.f64(m, WINDOW) / A.f64(m, mt + 0xa0f48));
      const late = (a, b) => ((team >>> 0) === m.u32(mt + a) && m.i32(mt + 0x427a4) > 0x1b58)
        || ((team >>> 0) === m.u32(mt + b) && m.i32(mt + 0x427a4) < 0xbb8);
      let said = false;
      const o = m.u32(team + 0x28);
      if (m.i32(o + 0x598) > 0x7d0) {
        const e = window();
        if (!A.recentEvent(m, mt, 0x2203, e) && late(0x88, 0x8c)) {
          EV.teamEvent(m, team, 0x2203, 0, 0);
          said = true;
        }
      }
      if (!said && ((ours - theirs) | 0) < 3) {
        const e = window();
        if (!A.recentEvent(m, mt, 0x2202, e) && m.i32(team + 0x598) > 0x7d0 && late(0x8c, 0x88)) {
          EV.teamEvent(m, team, 0x2202, 0, 0);
          said = true;
        }
      }
      if (!said) {
        const e = Mv.ftol(A.f64(m, BACK) / A.f64(m, mt + 0xa0f48));
        const tk = m.i32(mt + 0xb0);
        const ot = m.i32(o + 0x58c);
        const at = j => (tk + Math.imul(e, j)) | 0;
        if (ot > at(3) && ours === theirs) {
          EV.teamEvent(m, team, 0x21f9, 0, 0);
        } else {
          const own = m.i32(team + 0x58c);
          for (const j of [2, 3, 4, 5]) {
            if (own > at(j) && own > ot) { EV.teamEvent(m, team, 0x212d, j, 0); break; }
          }
        }
      }
      if (ours === theirs) {
        if (m.u8(team + 0x594) !== 0) EV.teamEvent(m, team, 0x21fa, 0, 0);
        else if (m.u8(team + 0x595) !== 0) EV.teamEvent(m, team, 0x21fb, 0, 0);
      } else if (ours === 2 && theirs === 0) {
        EV.teamEvent(m, m.u32(team + 0x28), 0x21fc, 0, 0);
      }
      if (!pen && m.u8(mt + 0x3c) !== 2) {
        const d = (ours - theirs) | 0;
        if (d === 2) {
          m.w8(m.u32(team + 0x28) + 0x594, 1);
          m.w8(m.u32(team + 0x28) + 0x595, 0);
        } else if (d > 2) {
          m.w8(m.u32(team + 0x28) + 0x595, 1);
          m.w8(m.u32(team + 0x28) + 0x594, 0);
        } else if (ours === theirs) {
          m.w8(team + 0x595, 0);
          m.w8(team + 0x594, 0);
        }
      }
      const k3c = m.u8(mt + 0x3c);
      const minB = () => P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff;
      const left = () => A.minutesLeft(m, mt, 0) & 0xff;
      const tellAfter = kind => {
        const s = m.u32(mt + 0x4241c);
        if (s === 0) return;
        const mn = minute();
        append(side, s, kind, mn, m.i32(mt + 0xb0), -1, -1);
      };
      const boost = (code, v, base, kind) => {
        EV.teamEvent(m, team, code, v, 0);
        if (pen) return drawCut();
        const r = B.randomLogged(m, mt, 0x12c);
        scale((r + base) | 0);
        if (kind) tellAfter(kind);
        return 'on';
      };
      const ending = () => {
        // 0x8d954d
        if (tie !== 0) {
          EV.teamEvent(m, team, 0x1fdc, 0, 0);
          if (pen) return drawCut();
          scale(0x82);
          return 'on';
        }
        return pen ? drawCut() : 'on';
      };
      if (k3c !== 1) {
        if (((ours - theirs) | 0) === 2) {
          const mb = minB();
          if ((mb >= 0x46 && SH.flagStage(m, mt) === 2) || minB() >= 0x6a) return boost(0x1fd2, 0, 100, 0);
        }
        if (((ours - theirs) | 0) === 1 || tie !== 0) {
          const mb = minB();
          if ((mb >= 0x50 && SH.flagStage(m, mt) === 2) || minB() >= 0x6e) return boost(0x1fd3, 0, 200, 0x23);
        }
      }
      if (k3c === 1) return ending();
      if (k3c !== 2 && ours === theirs && tie === 0 && minB() >= 0x46) {
        const theirN = m.i32(m.u32(team + 0x28) + 0x568);
        const ownN = m.i32(team + 0x568);
        if (ownN < theirN) {
          if (left() <= 5) return boost(0x1fd9, ownN, 200, 0x22);
          return boost(0x1fd7, ownN, 200, 0);
        }
        if (left() <= 5) return boost(0x1fd8, 0, 200, 0x22);
        return boost(0x1fd6, 0, 200, 0);
      }
      const d = (ours - theirs) | 0;
      if (d >= 0 || d <= -3) return ending();
      let late2 = left() <= 10;
      if (!late2 && left() <= 0x14 && ours === 1) late2 = true;
      if (!late2) {
        if (left() > 0x1e || ours !== 1 || ((ours - theirs) | 0) !== -2) return ending();
      }
      EV.teamEvent(m, team, left() > 5 ? 0x1fda : 0x1fdb, 0, 0);
      return pen ? drawCut() : 'on';
    }

    // 0x8d93bd: the keeper's part
    function keeperPart() {
      const a = m.u32(mt + 0x42420);
      const kp = m.u32(keeperSlot);
      let blame = false;
      if (kp !== a) {
        const tk = m.i32(mt + 0xb0);
        if (m.i32(mt + 0xd8) < ((tk - 0x10) | 0) && m.i32(kp + 0x968) < ((tk - 0x28) | 0) && gave) blame = true;
      }
      if (blame) {
        const ball = m.u32(mt + 0x68);
        const a1 = Pe.angleTo(m, m.i32(ball + 0x14), m.i32(ball + 0x18), m.i32(mt + 0x1e0), m.i32(mt + 0x1e4));
        const gy = goalY(m, team), gx = centreX(m, team);
        const a2 = Pe.angleTo(m, m.i32(ball + 0x14), m.i32(ball + 0x18), gx, gy);
        let e = B.headingDifference(m, a2, a1);
        if (m.i32(m.u32(keeperSlot) + 0x960) === 0x325) e = (e - 10) | 0;
        const dist = B.distanceBetween(m.i32(m.u32(mt + 0x68) + 0x14), m.i32(m.u32(mt + 0x68) + 0x18), m.i32(mt + 0x1e0), m.i32(mt + 0x1e4));
        m.w32(SCRATCH, dist);
        if (dist < 0x3c) {
          e = (e + dist - 0x3c) | 0;
          if (dist < 0x1e) e = (e + dist - 0x1e) | 0;
        }
        if (i16(e) <= 0x19) {
          const b2 = m.u32(mt + 0x68);
          const y1 = goalY(m, team), x1 = centreX(m, team);
          const d1 = (B.distanceBetween(m.i32(b2 + 0x14), m.i32(b2 + 0x18), x1, y1) + 0x14) | 0;
          const y2 = goalY(m, team), x2 = centreX(m, team);
          const d2 = B.distanceBetween(m.i32(mt + 0x1e0), m.i32(mt + 0x1e4), x2, y2);
          if (d2 <= d1) blame = false;
        }
        if (blame) {
          if (!pen) A.moraleChange(m, m.u32(keeperSlot), timesMinus20(e));
          EV.playerEvent(m, m.u32(keeperSlot), 0x1fe1, 0, 0);
          const k2 = m.u32(keeperSlot);
          m.w32(k2 + 0xb1c, (m.i32(k2 + 0xb1c) + 1) | 0);
          return;
        }
      }
      const k = m.u32(keeperSlot);
      if (m.u8(k + 0x8a6) === 1 && m.i32(k + 0x940) <= m.i32(m.u32(mt + 0x68) + 4) && m.i32(mt + 0x1b0) >= 0x78) {
        EV.playerEvent(m, k, 0x20d5, 0, 0);
      }
    }

    // 0x8d95bc: a crowd / chant line
    function crowd() {
      const r = B.randomLogged(m, mt, 5);
      m.w32(SCRATCH, (r + 5) | 0);
      if (Q.teamCompare(m, team, 0, false) & 0xff) return;
      if (m.i32(mt + 0x44) === 3) return;
      const opp = m.u32(team + 0x28);
      const ro = m.u32(opp + 0x628), rt = m.u32(team + 0x628);
      const a = m.u8(ro + 9), b = m.u8(rt + 9);
      const sum = (a + b) | 0;
      if (sum >= 3 || a === b) return;
      if ((A.minuteByte(m, mt) & 0xff) >= m.i32(SCRATCH)) return;
      const base = (mt + Math.imul(side, 0x2d8)) >>> 0;
      const late = () => (A.minuteByte(m, mt) & 0xff) < 7;
      if (m.u8(base + 0x420d7) === 0 && m.i16(team + 0x24) < 0x1770 && m.u8(team + 0x418) !== 0
        && (m.i32(m.u32(team + 0x444) + 0x8cc) < 0 || (m.i16(opp + 0x24) > 0x1f40 && late()))) {
        EV.teamEvent(m, team, 0x21f2, 0, 0);
        return;
      }
      if (m.u8(base + 0x420d9) === 0 && m.u8(opp + 0x418) !== 0
        && (m.i32(m.u32(opp + 0x444) + 0x8cc) > 1 || (m.i16(opp + 0x24) > 0x1f40 && late()))) {
        EV.teamEvent(m, opp, 0x21f4, 0, 0);
        return;
      }
      if (sum !== 1) return;
      const d6 = m.u8(base + 0x420d6);
      if (d6 === 0 && m.u8(team + 0x418) !== 0
        && ((m.u8(m.u32(team + 0x444) + 0x878) & 1) || m.u8(team + 0x26) === 0)) {
        EV.teamEvent(m, team, 0x21f1, 0, 0);
        return;
      }
      if (m.u8(base + 0x420d8) === 0 && m.u8(opp + 0x418) !== 0
        && ((m.u8(m.u32(opp + 0x444) + 0x878) & 1) || m.u8(opp + 0x26) === 0)) {
        EV.teamEvent(m, opp, 0x21f3, 0, 0);
        return;
      }
      if (d6 !== 0 || m.u8(team + 0x418) === 0) return;
      EV.teamEvent(m, team, 0x21f1, 0, 0);
    }

    // 0x8d9781: the actors' mood, the team's goal tick, the counters
    function wrapUp() {
      if (m.i8(mt + 0x42768) > 1) {
        for (let k = 0; ; ) {
          if (k >= m.i8(mt + 0x42768)) break;
          const p = m.u32(mt + 0x426a0 + 4 * k);
          if (p !== 0) OM.moodShift(m, p);
          k++;
          if (m.i8(mt + 0x42768) <= 1) break;
        }
      }
      const tk = m.i32(mt + 0xb0);
      const opp = m.u32(team + 0x28);
      m.w32(team + 0x58c, tk);
      m.w32(opp + 0x598, 0);
      m.w32(team + 0x598, 0);
      const s = m.u32(mt + 0x4241c);
      if (s === 0) { m.w32(mt + 0x4240c, 0); return; }
      if (m.u8(s + 0x882) & 0xf) inc8(m, s + 0xaa5);
      else {
        const w = m.u16(s + 0x882);
        if (!(w & 0x40) || !(w & 0x700)) inc8(m, s + 0xaa6);
      }
      if (lead21 === 0 && (Q.teamCompare(m, team, 0, true) & 0xff)) m.w32(mt + 0x4240c, m.u32(mt + 0x4241c));
      else m.w32(mt + 0x4240c, 0);
    }
  }

  const IS_K1 = 0x00adb570;         // 1.2
  const IS_K2 = 0x00ab6d30;         // 1.5
  const ONE = 0x00ab62b8;           // 1.0
  const ET_CLOCK = 0x00c42c20;      // 43200: the clock at the start of extra time, in half-lengths
  const ET_LONG = 0x00c42c18;       // 4800: an extra-time half's end (rules bit 0x80)
  const ET_SHORT = 0x00c42ba8;      // 9600
  const ET_STOP = 0x00bea580;       // 160: the stoppage draw's range
  const ET_A4 = 0x00c175e0;         // 2400
  const ET_BC = 0x00c02ac0;         // 40

  // How a level score at the end is settled, from the rules +0x38 (bits:
  // 1 extra time, 0x12 a replay / penalties, 0x40 the aggregate +8 decides,
  // 0x100 none of it, 4 away goals with the two-leg total (+0x3c == 2),
  // 0x20 / 0x400 extra flags of the extra-time state, 0x80 the shorter
  // extra time). Returns [ours, theirs, homeAhead, awayAhead] where the
  // last two are the away-goals verdict; `start` runs on a tie that goes on.
  function levelRule(m, mt, start, replay) {
    const home = m.u32(mt + 0x88);
    let lc = m.i8(home + 0x4ac);
    let l4, ahead = 0, behind = 0;
    const rules = () => m.u32(mt + 0x38);
    if (m.u8(mt + 0x3c) === 2) {
      const c4 = m.i8(home + 4);
      lc = (lc + c4) | 0;
      const away = m.u32(mt + 0x8c);
      l4 = (m.i8(away + 4) + m.i8(away + 0x4ac)) | 0;
      if (lc !== l4) return [lc, l4, 0, 0];
      const b = rules();
      if ((b & 4) && c4 !== m.i8(away + 0x4ac)) {
        if (c4 > m.i8(away + 0x4ac)) ahead = 1; else behind = 1;
        return [lc, l4, ahead, behind];
      }
      if ((b & 0x40) && m.i32(home + 8) !== m.i32(away + 8)) return [lc, l4, 0, 0];
    } else {
      const away = m.u32(mt + 0x8c);
      l4 = m.i8(away + 0x4ac);
      if (lc !== l4) return [lc, l4, 0, 0];
      const b = rules();
      if ((b & 0x40) && m.i32(home + 8) !== m.i32(away + 8)) return [lc, l4, 0, 0];
    }
    const b = rules();
    if (b & 0x100) return [lc, l4, 0, 0];
    if (b & 1) {
      const st = m.u32(mt + 0x90);
      m.w8(st + 0x6e, m.u8(st + 0x6c));
      const st2 = m.u32(mt + 0x90);
      m.w8(st2 + 0x74, m.u8(st2 + 0x72));
      const r2 = rules();
      m.w32(mt + 0x6c8, (r2 & 0x20) ? 0x1220261 : 0x220261);
      if (r2 & 0x400) m.w32(mt + 0x6c8, m.u32(mt + 0x6c8) | 0x2000000);
      start(r2);
    } else if (b & 0x12) {
      m.w8(m.u32(mt + 0x90) + 0x75, 0);
      m.w8(m.u32(mt + 0x90) + 0x6f, 0);
      m.w32(mt + 0x6c8, 0x40000);
      replay();
    }
    return [lc, l4, 0, 0];
  }

  // The result bytes of MATCH_STATS (+0x71 home, +0x77 away): 1 win (7 on
  // a two-leg total), 10 loss, 5 through on away goals, 9 a draw, 8 / 10
  // through / out on the aggregate. Returns the side whose line follows
  // (0 home, 1 away) or -1 for a draw.
  function resultBytes(m, mt, lc, l4, ahead, behind) {
    const st = () => m.u32(mt + 0x90);
    const win = () => (m.u8(mt + 0x3c) !== 2 ? 1 : 7);
    if (lc > l4 || (lc <= l4 && ahead)) {
      const v = ahead ? 5 : win();
      m.w8(st() + 0x71, v);
      m.w8(st() + 0x77, 0xa);
      return 0;
    }
    if (lc < l4 || behind) {
      const v = behind ? 5 : win();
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


  // 008cdd60 (008c3ad0, reworked in 4.1.5): how an incidents-only match
  // rates the shot of a goal it has already decided on (no ball is played).
  // Out: [rating, flags] (both 0 without a player). The player's ratings
  // (+0x344..+0x350 and the block +0xba0..+0xc10) drive sums drawn on the
  // MATCH RANDOM: who beat whom (the first and third sums, weighted 1.2 and
  // 1.5, against the second) picks a kind (0x2000 / 0x4000 / 0x400000)
  // with its bonus, or a save credited to the team's record (+0x628 +0xe
  // / +0xf / +0x10); then the shot's power, placement and finish lines add
  // their flags and points; one of the closing lines may set the rating
  // outright.
  function incidentShot(m, mt, p) {
    if (p === 0) return [0, 0];
    let pts = 0, fl = 0;
    const rb = n => R.randomBelow(m, mt + R.MATCH_RANDOM, n);
    const logv = v => {
      if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
        if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
        m.hooks.randLog(v);
      }
      return v;
    };
    // a draw over [min(n, 0), max(n, 0)), reported
    const span = n => { const lo = n < 0 ? n : 0; const hi = n < 0 ? 0 : n; return logv((rb((hi - lo) | 0) + lo) | 0); };
    const rl = n => B.randomLogged(m, mt, n);
    const rr = (a, b) => Mv.matchRandRange(m, mt, a, b);
    const bec = m.i32(p + 0xbec), ba0 = m.i32(p + 0xba0), be8 = m.i32(p + 0xbe8), bb0 = m.i32(p + 0xbb0);
    const bb8 = m.i32(p + 0xbb8), ba4 = m.i32(p + 0xba4), c0c = m.i32(p + 0xc0c), bd0 = m.i32(p + 0xbd0);
    const ba8 = m.i32(p + 0xba8), bc4 = m.i32(p + 0xbc4), r344 = m.i32(p + 0x344);
    const own = (m.i32(p + 0x348) + m.i32(p + 0x350)) | 0;
    const d1 = span((own + ba0 + bec) | 0);
    const d2 = span((bb8 + ba4 + bb0 + be8) | 0);
    const sum3 = (bb8 + ba8 + bd0 + c0c) | 0;
    const d3 = span(sum3);
    const t1 = Mv.ftol(d1 * A.f64(m, IS_K1));
    const t2 = Mv.ftol(d3 * A.f64(m, IS_K2));
    const rec628 = () => { const t = m.u32(p + 0x6c); return t !== 0 && m.u32(t + 0x628) !== 0; };
    const incRec = o => inc8(m, m.u32(m.u32(p + 0x6c) + 0x628) + o);
    const s = (ba0 + bec) | 0;
    // the shared tail of the kinds: a draw below 40 against s
    const tail40 = () => {
      if (s < rr(0, 0x28)) fl |= 0x8000000;
      else { fl |= 0x10000000; pts = (pts + 2000) | 0; }
    };
    const blocked = () => {    // 8ce3b5: the keeper's save on c10
      if (rec628() && m.i32(p + 0xc10) > 8) {
        const x = rl(m.i32(p + 0xc10));
        if (x > rl(0x2d)) { incRec(0x10); fl = 0x4400; pts = (pts + 0x2ee) | 0; }
      }
    };
    // the second sum above both weighted ones: a miss (0x200000); between
    // them, or below the first when it is the smaller: the keeper's save
    if (t1 < t2 || d2 > t1) {
      if (d2 < t2) blocked();
      else {
        fl |= 0x200000;
        pts = (pts - 0x9c4) | 0;
        if (rec628() && be8 > 5) {
          const x = rl(be8);
          if (x > rl(0x2d)) {
            if (rl(3) === 0) incRec(0xf); else incRec(0xe);
            pts = (pts + 0xfa) | 0;
          }
        }
      }
    } else {
      const v = rl(5);
      if (v === 0) fl = 0x4000;
      else if (v <= 0 || v > 3) fl |= 0x400000;
      else fl = 0x2000;
      if (fl & 0x2000) {
        (() => {
          if (rec628() && be8 > 5) {
            const x = rl(be8);
            if (x > rl(0x1e)) { incRec(0xe); pts = (pts + 0xfa) | 0; return; }
          }
          let c;
          const big = () => {      // 8ce033
            pts = c;
            if (s >= rr(0, 0x96)) { fl |= 0x40000000; pts = (pts + 10000) | 0; return; }
            if (s < rr(0, 100)) { tail40(); return; }
            fl |= 0x20000000; pts = (pts + 7000) | 0;
          };
          if (own >= ((s + 10) | 0) && rr(0, 0x1e) === 0) { fl |= 0x4000000; c = (pts + 5000) | 0; big(); return; }
          if (own >= ((s + 5) | 0) && rr(0, 0x19) === 0) { fl |= 0x2000000; c = (pts + 4000) | 0; big(); return; }
          if (own <= s && rr(0, 5) === 0) {
            fl |= 0x800000;
            pts = (pts + 3000) | 0;
            if (s < rr(0, 0x32)) { tail40(); return; }
            fl |= 0x20000000; pts = (pts + 5000) | 0;
            return;
          }
          fl |= 0x1000000;
          pts = (pts + 2000) | 0;
          tail40();
        })();
      } else if (fl & 0x4000) {
        (() => {
          if (rec628() && m.i32(p + 0xc10) > 8) {
            const x = rl(m.i32(p + 0xc10));
            if (x > rl(0x28)) { incRec(0x10); fl |= 0x400; pts = (pts + 0x4e2) | 0; return; }
          }
          if (rec628() && be8 > 5) {
            const x = rl(be8);
            if (x > rl(0x23)) {
              if (rl(3) === 0) incRec(0xf); else incRec(0xe);
              pts = (pts + 0xfa) | 0;
              fl |= 0x200000;
              return;
            }
          }
          if (own >= ((s + 10) | 0) && rr(0, 0x1e) === 0) {
            fl |= 0x4000000;
            pts = (pts + 4000) | 0;
            if (s < rr(0, 100)) { tail40(); return; }
            fl |= 0x20000000; pts = (pts + 4000) | 0;
            return;
          }
          if (own >= ((s + 5) | 0) && rr(0, 0x19) === 0) fl |= 0x2000000;
          else fl |= 0x800000;
          pts = (pts + 3000) | 0;
          tail40();
        })();
      } else {
        (() => {
          if (rec628() && m.i32(p + 0xc10) > 5) {
            const x = rl(m.i32(p + 0xc10));
            if (x > rl(0x28)) { incRec(0x10); fl = 0x4400; pts = (pts + 0x9c4) | 0; return; }
          }
          if (own < s) { fl |= 0x2000000; pts = (pts + 4000) | 0; }
          else { fl |= 0x4000000; pts = (pts + 5000) | 0; }
          if (rr(0, 3) !== 0) { fl |= 0x10000000; pts = (pts + 1000) | 0; }
          else fl |= 0x8000000;
        })();
      }
    }
    // the shot's power
    {
      const a = span(sum3);
      const b = logv(rb(1000));
      if (a >= b) { fl |= 0x8000; pts = (pts + 5000) | 0; }
      else if (a >= rr(0, 0x12c)) { fl |= 0x4000; pts = (pts + 3000) | 0; }
      else { fl |= 0x2000; pts = (pts + 100) | 0; }
    }
    // placement
    {
      const a = span((bb8 + bd0) | 0);
      const b = logv(rb(0x3c));
      if (a >= b) {
        fl |= 0x40000;
        pts = (pts + 500) | 0;
        if (rr(0, 0x1e) === 0) { fl |= 0x10000; pts = (pts + 1500) | 0; }
      } else if (a <= rr(0, 0x14)) { fl |= 0x80000; pts = (pts - 500) | 0; }
    }
    if (fl & 0xc000) {
      const v = logv(rb(0x1e));
      if (v === 0) {
        fl |= 0x10000;
        pts = (pts - 1500) | 0;
        if (rr(0, 0x1e) === 0) { fl |= 0x100000; pts = (pts - 1500) | 0; }
      }
    }
    const s5 = (c0c + bc4) | 0;
    const e5 = span(s5);
    if (e5 >= logv(rb(0x3c))) { fl |= 0x20000; pts = (pts + 1000) | 0; }
    const e6 = span((bb0 + be8) | 0);
    const e7 = span((ba8 + r344 + bd0) | 0);
    const e8 = span((((bc4 - bb8) | 0) + ba8 + bd0 + c0c + 0x19) | 0);
    const e9 = span(s5);
    const out = () => [pts | 0, fl >>> 0];
    if ((fl & 0x2000) && e6 >= rr(0, 0x3c)) {
      if (rr(0, 0x3c) === 0) { fl |= 0x200; pts = (pts + 1500) | 0; }
      else { fl |= 1; pts = (pts + 100) | 0; }
      return out();
    }
    if ((fl & 0xc000) && (fl & 0x40000) && bd0 >= rr(0, 0xc8)) { fl |= 0x20; pts = (pts + 2000) | 0; return out(); }
    if (!(fl & 0x40c000) && e7 >= rr(0, 100)) {
      if (rr(0, 0xa) === 0) { fl |= 0x80; pts = (pts + 6000) | 0; }
      else { fl |= 2; pts = (pts + 2000) | 0; }
      return out();
    }
    if (e8 >= logv(rb(0x12c))) {
      if (fl & 0x2000) { fl |= 4; pts = (pts + 1500) | 0; }
      else { fl |= 8; pts = (pts + 4000) | 0; }
      return out();
    }
    if (e9 >= rr(0, 0x4b)) {
      if (fl & 0x2000) { fl |= 0x800; pts = (pts + 400) | 0; }
      else if (fl & 0x4000) { fl |= 0x10; pts = (pts + 1000) | 0; }
      else { fl |= 0x100; pts = (pts + 2000) | 0; }
      return out();
    }
    if (fl & 0x600000) { fl |= 0x800; pts = (pts - 400) | 0; return out(); }
    if (fl & 0x2000) { fl |= 0x40; pts = 0x32; return out(); }
    if (fl & 0x4000) { fl |= 0x400; pts = (pts + 1000) | 0; return out(); }
    fl |= 0x1000;
    pts = 0xa;
    return out();
  }

  // 008db2a0 (008d0b90): the end of normal time (or of a period). The
  // minute goes to +0x4277c and MATCH_STATS +0xe2. With MATCH +8
  // (incidents only): the state +0x6c8, a level score settled by the rules
  // (extra time, a replay or penalties), the squads' stamina, and the
  // result bytes when the match is over. In the 2D match: the restart
  // state is cleared, the ball put on its spot, the same rules; when extra
  // time starts its clock, period end, stoppage and next steps are set
  // (from the half length +0xa0f48), the managers' records count it, the
  // injured are treated, the kick-off side changes, both teams set up
  // again and the step list is stamped; else both squads walk off and the
  // result bytes and the full-time event follow.
  function fullTime(m, mt) {
    const mn = P.periodMinute(m, mt, m.i32(mt + 0xac));
    m.w8(mt + 0x4277c, mn & 0xff);
    m.w16(m.u32(mt + 0x90) + 0xe2, mn & 0xff);
    const live = () => m.u8(mt + 0x41da8) !== 0;
    const replay = () => OL.eventIfLive(m, mt, 0x2003, 0, 0);
    if (m.u8(mt + 8) !== 0) {
      m.w32(mt + 0x6c8, 0x220208);
      const [lc, l4, ahead, behind] = levelRule(m, mt, r2 => {
        m.w32(mt + 0x6b8, (r2 & 0x80) ? 0x5f : 0x69);
      }, replay);
      for (let k = 0; k < 2; k++) {
        const t = m.u32(mt + 0x88 + 4 * k);
        m.w8(t + 0x4ae, m.u8(t + 0x4ac));
        OL.squadStamina(m, t, 0x14, 1);
      }
      const f = m.u32(mt + 0x6c8);
      if ((f & 0x20) || !(f & 0x20000)) return;
      resultBytes(m, mt, lc, l4, ahead, behind);
      return;
    }
    m.w32(mt + 0x6c8, 0x8220200);
    m.w32(mt + 0x5edc, -1);
    {
      const q = m.u32(mt + 0x42408);
      if (q !== 0) { m.w8(q + 0x8a2, 0); m.w32(mt + 0x42408, 0); }
    }
    m.w32(mt + 0x1ec, -1);
    m.w32(mt + 0x42410, 0);
    m.w32(mt + 0x42414, 0);
    m.w32(mt + 0x42418, 0);
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
    {
      const q = m.u32(mt + 0x423f8);
      if (q !== 0) { m.w8(q + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
    }
    m.w32(mt + 0x423e0, -1);
    m.w32(mt + 0x423dc, 0);
    m.w32(mt + 0x42420, 0);
    FM.clearTickWords(m, mt);
    const pitch = m.u32(mt + 0x7c);
    m.w32(mt + 0x42424, 0);
    m.w8(mt + 0xcc, 0);
    m.w32(mt + 0x48, 0);
    m.w8(mt + 0x6ce, 0);
    m.w8(mt + 0xb8, 0);
    m.w8(mt + 0x6cc, 0);
    m.w32(mt + 0x6e0, m.i32(pitch + 0x10));
    m.w32(mt + 0x6e4, m.i32(pitch + 0x14));
    {
      const ball = m.u32(mt + 0x68);
      if (m.i32(ball + 8) <= m.i32(ball + 0x3f20)) B.placeAt(m, ball, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 0);
    }
    m.w8(mt + 0x1f4, 3);
    m.w32(mt + 0x427a4, 0x1388);
    const [lc, l4, ahead, behind] = levelRule(m, mt, r2 => {
      const f = A.f64(m, mt + 0xa0f48);
      const q = A.f64(m, ONE) / f;
      m.w32(mt + 0xac, Mv.ftol(A.f64(m, ET_CLOCK) * q + A.f64(m, ONE)));
      const e = (r2 & 0x80) ? A.f64(m, ET_LONG) : A.f64(m, ET_SHORT);
      m.w32(mt + 0xa0, Mv.ftol(e * q + m.i32(mt + 0xb0) + A.f64(m, ONE)));
      const n = Mv.ftol(q * A.f64(m, ET_STOP));
      m.w32(mt + 0xb4, B.randomLogged(m, mt, n));
      const q2 = A.f64(m, ONE) / A.f64(m, mt + 0xa0f48);
      m.w32(mt + 0x6c8, m.u32(mt + 0x6c8) | 0x10000000);
      m.w32(mt + 0x110, -1);
      const tk = m.i32(mt + 0xb0);
      m.w32(mt + 0xa4, Mv.ftol(q2 * A.f64(m, ET_A4) + tk + A.f64(m, ONE)));
      m.w32(mt + 0xbc, Mv.ftol(q2 * A.f64(m, ET_BC) + tk + A.f64(m, ONE)));
    }, replay);
    if (m.u8(mt + 0x6c8) & 0x20) {
      // extra time: the managers' records
      const rec = k => m.u32(m.u32(mt + 0x88 + 4 * k) + 0x444);
      switch (m.i8(mt + 0x30)) {
        case 0xb: inc8(m, rec(0) + 0xd48); inc8(m, rec(1) + 0xd48); break;
        case 0xc: inc8(m, rec(0) + 0xd49); inc8(m, rec(1) + 0xd49); break;
        case 0xd:
          m.w8(rec(0) + 0xd48, (m.u8(rec(0) + 0xd48) + 2) & 0xff);
          m.w8(rec(1) + 0xd48, (m.u8(rec(1) + 0xd48) + 2) & 0xff);
          break;
        case 0xe:
          inc8(m, rec(0) + 0xd48); inc8(m, rec(0) + 0xd49);
          inc8(m, rec(1) + 0xd48); inc8(m, rec(1) + 0xd49);
          break;
        default: break;
      }
      if (live()) EV.addEvent(m, mt + 0x5eec, 0x20f2, -1, 0, -1, 1, 0, 0, 0, -1, -1);
      {
        const q = m.u32(mt + 0x1f8);
        if (q !== 0 && m.u8(q + 0x8a8) === 0) {
          OF.treatInjured(m, mt);
          m.w32(mt + 0x10c, m.i32(mt + 0xb0));
          m.w32(mt + 0x1f8, 0);
        }
      }
      OL.squadStamina(m, m.u32(mt + 0x88), 5, 0);
      OL.squadStamina(m, m.u32(mt + 0x8c), 5, 0);
      {
        const a = m.i32(mt + 0x10c), tk = m.i32(mt + 0xb0);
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
      for (let k = 0; k < 2; k++) {
        const t = m.u32(mt + 0x88 + 4 * k);
        m.w8(t + 0x4ae, m.u8(t + 0x4ac));
        OL.applyTacticRoles(m, t);
        OL.setDirections(m, t);
        RK.restartPositions(m, t);
        TI.instruct(m, m.u32(t + 0x444));
      }
      OL.stampList(m, mt);
      return;
    }
    for (let k = 0; k < 2; k++) {
      const t = m.u32(mt + 0x88 + 4 * k);
      m.w8(t + 0x4ae, m.u8(t + 0x4ac));
      OL.squadStamina(m, t, 0x14, 1);
      if (m.u32(mt + 0x6c8) & 0x20000) OF.walkOff(m, t);
    }
    if (!(m.u32(mt + 0x6c8) & 0x20000)) return;
    if (live()) EV.addEvent(m, mt + 0x5eec, 0x2002, -1, 0, -1, 1, 0, 0, 0, -1, -1);
    const s = resultBytes(m, mt, lc, l4, ahead, behind);
    if (s < 0) return;
    A.queueEvent(m, mt, 0x2120, m.u32(mt + 0x88 + 4 * s), 0);
  }

  // 00982980 (00974ad0) RANDOM: seed from a RANDOM_SEED passed by value
  // (vtable, a, b): RANDOM::set_seeds(a, b).
  function seedFrom(m, r, a, b) {
    B2.setSeeds(m, r, a | 0, b | 0);
  }

  // 008ead70 (008e0460) MATCH_EVENT_HANDLER: attach to the MATCH: keep it
  // (+0x3b4e4), clear the line count (+0x3a980, a short), seed the
  // handler's own RANDOM (+0x3b4e8) from the MATCH's seed pair +0x427b0 /
  // +0x427b4, and clear the 0x2d8 dwords at +0x3a984.
  function attach(m, h, mt) {
    m.w32(h + 0x3b4e4, mt);
    m.w16(h + 0x3a980, 0);
    const a = m.u32(mt + 0x427b0), b = m.u32(mt + 0x427b4);
    seedFrom(m, h + 0x3b4e8, a, b);
    for (let k = 0; k < 0x2d8; k++) m.w32(h + 0x3a984 + 4 * k, 0);
  }

  // 008d9bf0 (008cf4e0) and 008d9ff0 (008cf8e0): carry out the referee's
  // queued decisions. The MATCH keeps two queues, A and B: a count, the
  // players (+4 each), the decision kinds 1 / 2 / 3 (a word for him, a
  // booking, a sending-off) and a reason byte, plus a dword per entry
  // (+0x58 below the kinds) that only moves when the queue is compacted.
  // A player on the pitch (+0x8a6 1, 4 or 7) found in the other queue too
  // has the two decisions merged first (a sending-off wins; two bookings
  // make one sending-off in the queue being processed). Sending-offs
  // leave the pitch (0090c0f0) and add a MATCH_STATS record, kind 0xf;
  // bookings go through 0090f7e0; then the knock check (00911440, in A
  // only for a decision left standing). If processing added no entries,
  // both managers react (009712b0: 1 or 2 by whether a sent-off player of
  // that side had flag bit 0 in +0x882, 4 for the other side's manager
  // when that team has no record byte +0x19), the queue empties and +0x104
  // goes to -1; A then nudges the restart spot +0x6e4 100 towards the
  // last processed player's goal (rules bit 0x200, an advantage flag, the
  // kind one past the queue's end 2 or 3). Otherwise the entries added
  // move to the front, and A sets +0x104 to the tick + 50.
  const QA = { n: 0x4242c, p: 0x42430, k: 0x424e0, b: 0x42538, x: 0x42488 };
  const QB = { n: 0x42550, p: 0x42554, k: 0x42604, b: 0x4265c, x: 0x425ac };

  function decisions(m0, mt, first) {
    const [Q0, Q1] = first ? [QA, QB] : [QB, QA];
    // The original's stack bytes: +0x12 "a decision acted", +0x13 "some
    // player was on the pitch", +0x14 + side "a sent-off or booked player
    // of that side had +0x882 bit 0" (book() writes it through a pointer),
    // +0x18 the count on entry.
    withLocal(m0, (m, L) => {
      const n0 = m.i32(mt + Q0.n);
      m.w32(L + 0x18, n0);
      m.w8(L + 0x12, 0); m.w8(L + 0x13, 0); m.w8(L + 0x14, 0); m.w8(L + 0x15, 0);
      const sideByte = p => {
        const o = 0x14 + m.i8(p + 0x74);
        if (o < 0 || o >= 0x20) throw new Unported(`side byte ${o}`);
        return L + o;
      };
      let team = 0, i = 0;
      for (; i < m.i32(L + 0x18); i++) {
        const pa = (mt + Q0.p + 4 * i) >>> 0, ka = pa + 0xb0;
        const p = m.u32(pa);
        const st = m.u8(p + 0x8a6);
        if (st !== 1 && st !== 4 && st !== 7) continue;
        m.w8(L + 0x13, 1);
        let j = -1;
        for (let k = 0; k < m.i32(mt + Q1.n); k++) {
          if (m.u32(mt + Q1.p + 4 * k) === p) { j = k; break; }
        }
        if (j >= 0) {
          const kb = (mt + Q1.k + 4 * j) >>> 0;
          if (first) {
            const vb = m.i32(kb);
            if (vb === 3) m.w32(ka, 0);
            else {
              const va = m.i32(ka);
              if (va === 3) m.w32(kb, 0);
              else if (vb === 2) m.w32(ka, va !== 2 ? 0 : 3);
              else if (va === 2) m.w32(kb, 0);
              else if (vb === 1) m.w32(ka, 0);
            }
          } else {
            const va = m.i32(ka);
            if (va === 3) m.w32(kb, 0);
            else {
              const vb = m.i32(kb);
              if (vb === 3) m.w32(ka, 0);
              else if (va === 2) { m.w32(kb, 0); if (vb === 2) m.w32(ka, 3); }
              else if (vb === 2) m.w32(ka, 0);
              else if (va === 1) m.w32(kb, 0);
            }
          }
        }
        const kind = m.i32(ka);
        const reason = (mt + Q0.b + i) >>> 0;
        if (kind === 3) {
          const q = m.u32(pa);
          if (m.u8(q + 0x882) & 1) m.w8(sideByte(q), 1);
          DM.leavePitch(m, q, 2, 0x1ff8, m.u8(reason));
          const d2 = m.i8(reason), tk = m.i32(mt + 0xb0);
          const q2 = m.u32(pa);
          const mn = P.periodMinute(m, mt, m.i32(mt + 0xac));
          A.appendRecord18(m, m.u32(mt + 0x90), m.u8(q2 + 0x74), m.u8(q2 + 0x830), 0xf, mn, tk, d2, -1);
          if (first) m.w8(L + 0x12, 1);
        } else if (kind === 2) {
          const q = m.u32(pa);
          BK.book(m, q, m.u8(reason), sideByte(q));
          if (first) m.w8(L + 0x12, 1);
        } else if (kind === 1) {
          EV.playerEvent(m, m.u32(pa), 0x210a, 0, 0);
          m.w8(m.u32(pa) + 0xaa1, 1);
        }
        if (!first || m.i32(ka) !== 0) {
          const q = m.u32(pa);
          K.knock(m, q, m.u8(m.u32(q + 0xc60) + 0x1a) > 0 ? 1 : 0);
        }
        if (first) team = m.u32(m.u32(pa) + 0x6c);
      }
      const n1 = m.i32(L + 0x18);
      if (m.i32(mt + Q0.n) !== n1) {
        // decisions queued meanwhile: they move to the front
        for (let k = 0; k < ((m.i32(mt + Q0.n) - n1) | 0); k++) {
          const s = (k + n1) | 0;
          m.w32(mt + Q0.p + 4 * k, m.u32(mt + Q0.p + 4 * s));
          m.w32(mt + Q0.k + 4 * k, m.u32(mt + Q0.k + 4 * s));
          m.w8(mt + Q0.b + k, m.u8(mt + Q0.b + s));
          m.w32(mt + Q0.x + 4 * k, m.u32(mt + Q0.x + 4 * s));
        }
        m.w32(mt + Q0.n, (m.i32(mt + Q0.n) - n1) | 0);
        if (first) m.w32(mt + 0x104, (m.i32(mt + 0xb0) + 0x32) | 0);
        return;
      }
      if (m.u8(L + 0x13)) {
        const rec19 = t => m.u8(m.u32(t + 0x628) + 0x19);
        const react = (t, o, flag) => {
          if (!rec19(t)) return;
          TC.change(m, m.u32(t + 0x444), m.u8(flag) === 0 ? 2 : 1, null);
          const u = m.u32(mt + o);
          if (!rec19(u)) TC.change(m, m.u32(u + 0x444), 4, null);
        };
        react(m.u32(mt + 0x88), 0x8c, L + 0x14);
        react(m.u32(mt + 0x8c), 0x88, L + 0x15);
      }
      m.w32(mt + Q0.n, 0);
      m.w32(mt + 0x104, -1);
      if (!first || team === 0 || !m.u8(L + 0x12)) return;
      if (!(m.u32(mt + 0x6c8) & 0x1000)) {
        const q = m.u32(mt + 0x423f8);
        if (q === 0 || m.i8(q + 0x9c4) >= 0) return;
      }
      if (!(m.u32(mt + 0x38) & 0x200)) return;
      const k = m.i32(mt + QA.k + 4 * i);
      if (k !== 2 && k !== 3) return;
      const y = m.i32(mt + 0x6e4);
      if (team === m.u32(mt + 0x5ebc)) {
        if (y <= 0xc8) return;
        m.w8(mt + 0x1fd, 1);
        const v = (y - 0x64) | 0;
        m.w32(mt + 0x6e4, v > 0xc8 ? v : 0xc8);
      } else {
        const pitch = m.u32(mt + 0x7c);
        if (y >= ((m.i32(pitch + 8) - 0xc8) | 0)) return;
        m.w8(mt + 0x1fd, 1);
        const lim = (m.i32(pitch + 8) - 0xc8) | 0, v = (y + 0x64) | 0;
        m.w32(mt + 0x6e4, v < lim ? v : lim);
      }
    });
  }

  // 008e23c0 (008d6e00): the physio at MATCH +0x78 has reached his patient
  // (his +0x88): the patient is marked (+0xb20) with the tick (+0xb24).
  // Unless the treatment figure +0x94 is in 500..512, or always when the
  // stoppage is not a long one, the patient's squad's +0xbcc figures are
  // scaled (0095e190, the patient himself by the whole percentage) by a
  // draw: below 500 + 200, or below 300 + 100 (below 200 + 100 inside
  // 500..512) when the match is not stopped (+0x6c8 bit 0x10000) and no
  // restart kind 5 with a taker or a flagged player at +0x423f8 calls for
  // it. An injury +0x98 of 1..4: the physio heads back half way to the
  // restart spot (+0x6e0 / +0x6e4) at a pace drawn around his own, the
  // patient follows a step ahead of him, +0x100 waits for the later of the
  // two plus a draw below 40, and the lines 0x2109 (and 0x20f5 for an
  // injury over 1) are queued. Otherwise the referee's decision is applied
  // (008d9950).
  const DIR_STEP = 0x00d55b00;      // per heading (stride 0x4b0): a step's dx, dy

  function physioArrived(m, mt) {
    const ph = () => m.u32(mt + 0x78);
    m.w8(m.u32(ph() + 0x88) + 0xb20, 1);
    m.w32(m.u32(ph() + 0x88) + 0xb24, m.i32(mt + 0xb0));
    const sev = m.i32(ph() + 0x98);
    const hurt = sev === 3 || sev === 4 || sev === 2 || sev === 1;
    const e = m.i32(ph() + 0x94);
    const urgent = () => {
      if (m.u32(mt + 0x6c8) & 0x10000) return true;
      if (m.i32(mt + 0x5ec4) !== 5) return false;
      if (m.u32(mt + 0x42424) !== 0) return true;
      const q = m.u32(mt + 0x423f8);
      return q !== 0 && (m.u32(q + 0x9c4) & 0x200) !== 0;
    };
    let pct = null;
    if (e < 0x1f4 || e > 0x200) {
      pct = urgent() ? (B.randomLogged(m, mt, 0x1f4) + 0xc8) | 0 : (B.randomLogged(m, mt, 0x12c) + 0x64) | 0;
    } else if (urgent()) {
      pct = (B.randomLogged(m, mt, 0xc8) + 0x64) | 0;
    }
    if (pct !== null) {
      const pat = m.u32(ph() + 0x88);
      OL.scaleSquadBcc(m, m.u32(pat + 0x6c), pat, pct);
    }
    if (!hurt) { RD.apply(m, mt); return; }
    const p = ph();
    const x = (div(m.i32(p + 0x48), 2) + div(m.i32(mt + 0x6e0), 2)) | 0;
    const y = (div(m.i32(p + 0x4c), 2) + div(m.i32(mt + 0x6e4), 2)) | 0;
    const a = Mv.paceC(m, p);
    const b = Mv.paceC(m, ph());
    const sp = Mv.randRangeHundredths(m, ph(), (b - 0x28) | 0, a);
    PA.planPath(m, ph(), x, y, sp, 0x10, -1, 0);
    const h = i16(Mv.headingTo(m, ph(), x, y));
    const at = (DIR_STEP + Math.imul(h, 0x4b0)) >>> 0;
    const dy = m.i32(at + 4), dx = m.i32(at);
    PA.runTo(m, m.u32(ph() + 0x88), (dx + x) | 0, (dy + y) | 0, 0x1e, 0x10);
    const t1 = m.i32(ph() + 0x34), t2 = m.i32(m.u32(ph() + 0x88) + 0x34);
    const later = t1 > t2 ? t1 : t2;
    m.w32(mt + 0x100, (later + B.randomLogged(m, mt, 0x28)) | 0);
    SH.playerSideEvent(m, mt, 0x2109, m.u32(ph() + 0x88), 0, 0);
    if (m.i32(ph() + 0x98) > 1) A.queueEvent(m, mt, 0x20f5, 0, m.u32(ph() + 0x88));
  }

  // 008daf30 (008d0820) MATCH::half_time. The minute goes to +0x4277c and
  // MATCH_STATS +0xe2, the state +0x6c8 to the second half (0x220291), and
  // two MATCH_STATS bytes are copied (+0x6c to +0x6d, +0x72 to +0x73).
  // Incidents only (+8): the end minute +0x6b8 is 90 and each team's
  // score is kept in +0x4ad. Otherwise the second half's clock, end,
  // stoppage (a draw) and step ticks are set from the half length
  // +0xa0f48 (4.1.0 kept it at +0xa0f40, the only change); the half-time
  // event, the injured treated, both squads' stamina, both managers'
  // tactical change, the restart state cleared, the ball on its spot, the
  // kick-off side changed and both teams set up again; then the step list
  // is stamped (008d17b0).
  const HT_CLOCK = 0x00c42c10;      // the second half's clock, in half-lengths
  const HT_END = 0x00c42c08;        // its end
  const HT_A4 = 0x00c42c00;

  function halfTime(m, mt) {
    const mn = P.periodMinute(m, mt, m.i32(mt + 0xac));
    m.w8(mt + 0x4277c, mn);
    m.w16(m.u32(mt + 0x90) + 0xe2, mn & 0xff);
    m.w32(mt + 0x6c8, 0x220291);
    { const s = m.u32(mt + 0x90); m.w8(s + 0x6d, m.u8(s + 0x6c)); }
    { const s = m.u32(mt + 0x90); m.w8(s + 0x73, m.u8(s + 0x72)); }
    if (m.u8(mt + 8) !== 0) {
      m.w32(mt + 0x6b8, 0x5a);
      for (let k = 0; k < 2; k++) {
        const t = m.u32(mt + 0x88 + 4 * k);
        m.w8(t + 0x4ad, m.u8(t + 0x4ac));
      }
      return;
    }
    const q = A.f64(m, ONE) / A.f64(m, mt + 0xa0f48);
    m.w32(mt + 0xac, Mv.ftol(A.f64(m, HT_CLOCK) * q + A.f64(m, ONE)));
    m.w32(mt + 0xa0, Mv.ftol(A.f64(m, HT_END) * q + m.i32(mt + 0xb0) + A.f64(m, ONE)));
    const n = Mv.ftol(q * A.f64(m, TO_MIN));
    const v = B.randomLogged(m, mt, n);
    const q2 = A.f64(m, ONE) / A.f64(m, mt + 0xa0f48);
    const f = m.u32(mt + 0x6c8);
    m.w32(mt + 0xb4, v);
    m.w32(mt + 0x110, -1);
    m.w8(mt + 0xb8, 0);
    m.w32(mt + 0x6c8, f | 0x10000000);
    const tk = m.i32(mt + 0xb0);
    m.w32(mt + 0xa4, Mv.ftol(q2 * A.f64(m, HT_A4) + tk + A.f64(m, ONE)));
    m.w32(mt + 0xbc, Mv.ftol(q2 * A.f64(m, ET_BC) + tk + A.f64(m, ONE)));
    m.w32(mt + 0x48, 0);
    if (m.u8(mt + 0x41da8) !== 0) EV.addEvent(m, mt + 0x5eec, 0x20f1, -1, 0, -1, 1, 0, 0, 0, -1, -1);
    m.w32(mt + 0x427a4, 0x1388);
    {
      const p = m.u32(mt + 0x1f8);
      if (p !== 0 && m.u8(p + 0x8a8) === 0) {
        OF.treatInjured(m, mt);
        m.w32(mt + 0x10c, m.i32(mt + 0xb0));
        m.w32(mt + 0x1f8, 0);
      }
    }
    OL.squadStamina(m, m.u32(mt + 0x88), 0xf, 0);
    OL.squadStamina(m, m.u32(mt + 0x8c), 0xf, 0);
    {
      const a = m.i32(mt + 0x10c), t = m.i32(mt + 0xb0);
      m.w32(mt + 0x10c, a < t ? a : t);
    }
    TC.change(m, m.u32(m.u32(mt + 0x88) + 0x444), 4, null);
    TC.change(m, m.u32(m.u32(mt + 0x8c) + 0x444), 4, null);
    {
      const p = m.u32(mt + 0x42408);
      m.w32(mt + 0x5edc, -1);
      if (p !== 0) { m.w8(p + 0x8a2, 0); m.w32(mt + 0x42408, 0); }
    }
    {
      const p = m.u32(mt + 0x423f8);
      m.w32(mt + 0x1ec, -1);
      for (const o of [0x42410, 0x42414, 0x42418]) m.w32(mt + o, 0);
      m.w32(mt + 0x42688, -1);
      m.w32(mt + 0x42684, 0);
      if (p !== 0) { m.w8(p + 0x8a1, 0); m.w32(mt + 0x423f8, 0); }
    }
    m.w32(mt + 0x423e0, -1);
    m.w32(mt + 0x423dc, 0);
    m.w32(mt + 0x42420, 0);
    FM.clearTickWords(m, mt);
    const pitch = m.u32(mt + 0x7c);
    m.w32(mt + 0x42424, 0);
    m.w8(mt + 0xcc, 0);
    m.w8(mt + 0x6ce, 0);
    m.w8(mt + 0x6cc, 0);
    m.w32(mt + 0x6e0, m.i32(pitch + 0x10));
    m.w32(mt + 0x6e4, m.i32(pitch + 0x14));
    {
      const ball = m.u32(mt + 0x68);
      if (m.i32(ball + 8) <= m.i32(ball + 0x3f20)) B.placeAt(m, ball, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), 0);
    }
    const home = m.u32(mt + 0x88);
    m.w8(mt + 0x1f4, 2);
    const v2 = m.u32(mt + 0x5eb8) === home ? m.u32(mt + 0x8c) : home;
    for (const o of [0x5ed4, 0x5eb8, 0x5ec0, 0x5eb4]) m.w32(mt + o, v2);
    m.w32(mt + 0x5ebc, m.u32(mt + 0x5ebc) === home ? m.u32(mt + 0x8c) : home);
    for (let k = 0; k < 2; k++) {
      const t = m.u32(mt + 0x88 + 4 * k);
      m.w8(t + 0x4ad, m.u8(t + 0x4ac));
      OL.applyTacticRoles(m, t);
      OL.setDirections(m, t);
      RK.restartPositions(m, t);
      TI.instruct(m, m.u32(t + 0x444));
    }
    OL.stampList(m, mt);
  }

  const api = { Unported, goal, fullTime, incidentShot, seedFrom, attach, goalY, centreX, decisions, physioArrived, halfTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
