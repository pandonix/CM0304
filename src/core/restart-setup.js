// 009498b0 (4.1.0 00938f60) MATCH_PLAYER: the player who takes a restart
// gets ready for it. Ported from cm0304.exe 4.1.5 (phase P3, stream M10)
// and compared with it on fixtures and real samples
// (tools/match-oracle/groups_p3m4.py, groups m4-p3m10-*). MATCH::simulate
// calls it on the taker with one byte argument (`quick`).
//
// What it does, in order:
//   1. restart_move (00928d20) for the player.
//   2. Facing: for a kind-2/3/4 restart (008d1da0) the player faces 90 when
//      left of the goal centre line (+0x80), else 270; with MATCH +0x6c8 bit
//      0x400 he faces 270; otherwise 008f7170 turns him towards the goal
//      centre line with the turn and the snap. The first two also stand him
//      where he is from this tick (the history's first record rewritten).
//   3. Then by the restart (the MATCH queries of query.js, in this order):
//      008d1cb0, 008d1df0, MATCH +0x6c8 bit 0x400, 008d1c80, 008d1d20,
//      008d1da0, 008d1c40, else. Most branches set the player's ready tick
//      +0x9c8 (now + 16 + 8 draws below a figure from 008fc210, the figure
//      capped at 5 by 009015d0 and the match record; or now plus a draw
//      below 16 when the manager's +0x890 is set), leave a figure in the
//      global at 00dbf11c, hand the player the ball (009274e0) with a tag
//      and flags, and send him to a point a few steps behind the restart
//      spot (MATCH +0x6e0 / +0x6e4) along a heading from the goal centre
//      line, bent by +0xc50 / +0xc4c.
//      Bit 0x400 instead fills the MATCH's kick record (+0x15c .. +0x19c)
//      for a kick from the player's feet and runs kick_plan (00933990) and
//      action (0093e8a0) at once; the 008d1da0 branch only hands the ball
//      over. Both return without step 4.
//   4. +0x8f4 = 0x1c2, and +0x9c8 at least the player's last history tick.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const ST = node ? require('./start.js') : root.CMStart;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./person.js') : root.CMPerson;
  const B = node ? require('./ball.js') : root.CMBall;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const PS = node ? require('./possession.js') : root.CMPossession;
  const EV = node ? require('./events.js') : root.CMEvents;
  const L = node ? require('./fourd-leaves.js') : root.CMFourDLeaves;
  const FR = node ? require('./fourc-root.js') : root.CMFourCRoot;
  const KP = node ? require('./kick-plan.js') : root.CMKickPlan;
  const AC = node ? require('./action.js') : root.CMAction;

  const FIGURE = 0x00dbf11c;      // scratch global the original keeps its figures in
  const DEBUG = 0x00ea5a8c;       // the original's abs() scratch global
  const div = C.div;
  const i16 = v => (v << 16) >> 16;
  const mt = (m, p) => m.u32(p + 0x68);
  const rnd = (m, p, n) => R.randLogged(m, p, n);

  // Bring a heading back into range once each way, judged on its low 16
  // bits (the 32-bit value goes on to the drift tables, which use those).
  function wrap(h) {
    if (i16(h) > 0x167) h = (h - 0x168) | 0;
    if (i16(h) < 0) h = (h + 0x168) | 0;
    return h;
  }

  // The heading from the goal centre line to the restart spot plus twice
  // the 16-bit difference +0xc50 - +0xc4c. `match` is the MATCH the caller
  // holds (read once).
  function headingPlus(m, p, match) {
    const side = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
    const a = P.angleTo(m, m.i32(match + 0x6e0), m.i32(match + 0x6e4), m.i32(p + 0x80), side);
    const d = (m.u16(p + 0xc50) - m.u16(p + 0xc4c)) & 0xffff;
    return wrap((a + 2 * d) | 0);
  }

  // The same heading less the signed square of +0xc4c - +0xc50, held to
  // -60..60 (the original rereads the two fields for each test and leaves
  // the difference in DEBUG).
  function headingMinus(m, p) {
    const match = mt(m, p);
    const side = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
    const a = P.angleTo(m, m.i32(match + 0x6e0), m.i32(match + 0x6e4), m.i32(p + 0x80), side);
    const diff = () => (m.i32(p + 0xc4c) - m.i32(p + 0xc50)) | 0;
    const abs = v => (v > 0 ? v : -v | 0);
    let d = diff();
    m.w32(DEBUG, d);
    let t;
    let a1 = abs(d);
    d = diff();
    if (Math.imul(d, a1) < -0x3c) t = -0x3c;
    else {
      m.w32(DEBUG, d);
      a1 = abs(d);
      d = diff();
      if (Math.imul(d, a1) > 0x3c) t = 0x3c;
      else {
        m.w32(DEBUG, d);
        a1 = abs(d);
        t = Math.imul(diff(), a1);
      }
    }
    return wrap((a - t) | 0);
  }

  // The ready tick +0x9c8 and the draw that follows it. With the
  // manager's +0x890 set: now plus a draw below 16. Otherwise a figure
  // 10 - (008fc210) / 2 (in FIGURE); with `roll`, 5 at most when above 20
  // less 009015d0, or above 5 with the match record's +0x19 set and a draw
  // below +0xb90 + 5 not 0; the tick is now + 16 + 8 times a draw below
  // the figure. Then FIGURE = 20 (10 - ticks to wait / 8) and a draw below
  // it, returned (the caller may read MATCH +0xa0d90 first: `before`).
  function readyTick(m, p, roll, before) {
    const mgr = m.u32(m.u32(p + 0x6c) + 0x444);
    let nowAt, tick;
    if (m.u8(mgr + 0x890) !== 0) {
      nowAt = mt(m, p) + 0xb0;
      tick = (rnd(m, p, 0x10) + m.i32(nowAt)) | 0;
    } else {
      let g = (10 - div(A.closingDistance(m, p), 2)) | 0;
      m.w32(FIGURE, g);
      if (roll) {
        const t = L.rollC38(m, p);
        let cap = g > ((0x14 - t) | 0);
        if (!cap && g > 5 && m.u8(m.u32(p + 0xc60) + 0x19) !== 0) {
          const v = rnd(m, p, (m.i32(p + 0xb90) + 5) | 0);
          g = m.i32(FIGURE);
          cap = v !== 0;
        }
        if (cap && g >= 5) { g = 5; m.w32(FIGURE, 5); }
      }
      nowAt = mt(m, p) + 0xb0;
      const r = rnd(m, p, g);
      tick = (m.i32(nowAt) + 8 * r + 0x10) | 0;
    }
    m.w32(p + 0x9c8, tick);
    const wait = (tick - m.i32(nowAt)) | 0;
    const g2 = Math.imul((10 - div(wait, 8)) | 0, 0x14);
    m.w32(FIGURE, g2);
    const pre = before ? before() : undefined;
    return { r: rnd(m, p, g2), pre };
  }

  // The point `steps` x 10 drift units behind the restart spot along h,
  // and the move there at the player's pace (planPath or runTo).
  function stepBack(m, p, h, steps, run) {
    const amt = Math.imul(steps, 10);
    const sx = B.spinDriftX(m, h, amt);
    const x = (m.i32(mt(m, p) + 0x6e0) - sx) | 0;
    const sy = B.spinDriftY(m, h, amt);
    const y = (m.i32(mt(m, p) + 0x6e4) - sy) | 0;
    const pace = Mv.paceB(m, p);
    if (run) PA.runTo(m, p, x, y, pace, 0x8000);
    else PA.planPath(m, p, x, y, pace, 0x8000, -1, 0);
  }

  // Stand the player where he is from this tick, facing h.
  function standFacing(m, p, x, h) {
    m.w16(p + 0x50, h);
    const now = m.i32(mt(m, p) + 0xb0);
    m.w32(p + 0x34, now);
    m.w32(p + 0x24, now);
    m.w32(p + 0x38, x);
    m.w32(m.u32(p + 0x14), x);
    const y = m.i32(p + 0x4c);
    m.w32(p + 0x3c, y);
    m.w32(m.u32(p + 0x14) + 4, y);
    const hh = m.u16(p + 0x50);
    m.w16(p + 0x42, hh);
    m.w16(m.u32(p + 0x14) + 0x10, hh);
    m.w32(m.u32(p + 0x14) + 0xc, 1);
  }

  function takerReady(m, p, quick) {
    FR.restartMove(m, p, 0);
    if (Q.queryDA0(m, mt(m, p))) {
      const x = m.i32(p + 0x48);
      standFacing(m, p, x, x < m.i32(p + 0x80) ? 0x5a : 0x10e);
    } else if ((m.u32(mt(m, p) + 0x6c8) & 0x400) === 0) {
      ST.faceGoal(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 1, 1);
    } else {
      standFacing(m, p, m.i32(p + 0x48), 0x10e);
    }

    if (Q.queryCB0(m, mt(m, p))) {
      let top = 0;
      const { r } = readyTick(m, p, true, () => { top = m.i32(mt(m, p) + 0xa0d90); });
      let v = (r + div(top, 3)) | 0;
      if (v < 0) v = 0;
      else if (v > top) v = top;
      PS.takeBall(m, p, v, 0x86);
      const h = headingPlus(m, p, mt(m, p));
      stepBack(m, p, h, (rnd(m, p, 4) + 4) | 0, false);
    } else if (Q.queryDF0(m, mt(m, p))) {
      const match = mt(m, p);
      const bit17 = ((m.u32(match + 0x6c8) >>> 0x11) & 1) !== 0;
      const late = m.u16(match + 6) >= 0xd2;
      let v;
      if (bit17) {
        EV.playerEvent(m, p, 0x1f7f, 0, 0);
        v = Math.imul(rnd(m, p, m.i32(p + 0xc3c)), 200);
        if (!late) v = (v - 200) | 0;
      } else if ((quick & 0xff) !== 0) {
        const r1 = rnd(m, p, m.i32(p + 0xc3c));
        const r2 = rnd(m, p, m.i32(p + 0xc3c));
        v = late ? Math.imul(Math.imul(r2, r1), 10) : Math.imul((Math.imul(r2, r1) - 0x14) | 0, 10);
      } else {
        v = Math.imul(rnd(m, p, m.i32(p + 0xc3c)), 0x96);
        if (!late) v = (v - 200) | 0;
      }
      PS.takeBall(m, p, v, 0x204);
      const held = mt(m, p);
      const d5 = rnd(m, p, 5);
      m.w32(p + 0x9c8, (m.i32(held + 0xb0) + 8 * d5 + 0x18) | 0);
      const h = headingPlus(m, p, held);
      stepBack(m, p, h, (rnd(m, p, 4) + 3) | 0, false);
    } else if ((m.u32(mt(m, p) + 0x6c8) & 0x400) !== 0) {
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 0x810);
      m.w32(mt(m, p) + 0x184, 0);
      m.w32(mt(m, p) + 0x168, 0);
      m.w32(mt(m, p) + 0x160, (B.spinDriftX(m, m.u16(p + 0x50), 0x14) + m.i32(p + 0x48)) | 0);
      const dy = B.spinDriftY(m, m.u16(p + 0x50), 0x14);
      m.w32(mt(m, p) + 0x164, (dy + m.i32(p + 0x4c)) | 0);
      const match = mt(m, p);
      m.w32(mt(m, p) + 0x16c, Mv.distanceTo(m, p, m.i32(match + 0x160), m.i32(match + 0x164), 1));
      m.w32(mt(m, p) + 0x17c, 1);
      m.w32(mt(m, p) + 0x194, 0);
      m.w8(mt(m, p) + 0x189, 0);
      m.w32(mt(m, p) + 0x19c, p);
      m.w8(mt(m, p) + 0x198, 0);
      m.w32(mt(m, p) + 0x18c, 100);
      m.w32(mt(m, p) + 0x180, 10);
      const team = m.u32(p + 0x6c);
      let mate = m.u32(team + 0x538);
      if (mate === p) mate = m.u32(team + 0x534);
      m.w32(mt(m, p) + 0x190, mate);
      m.w8(mt(m, p) + 0x188, 0);
      m.w32(mt(m, p) + 0x15c, 0x79);
      m.w32(mt(m, p) + 0x114, m.i32(mt(m, p) + 0xb0));
      KP.kickPlan(m, p, 1);
      AC.action(m, p);
      return;
    } else if (Q.queryC80(m, mt(m, p))) {
      readyTick(m, p, true);
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 0x82);
      const h = headingMinus(m, p);
      stepBack(m, p, h, (rnd(m, p, 4) + 4) | 0, false);
    } else if (Q.queryD20(m, mt(m, p))) {
      readyTick(m, p, true);
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 0x58);
      const h = headingMinus(m, p);
      stepBack(m, p, h, (rnd(m, p, 4) + 4) | 0, true);
    } else if (Q.queryDA0(m, mt(m, p))) {
      readyTick(m, p, true);
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 0x110);
      return;
    } else if (Q.queryC40(m, mt(m, p))) {
      readyTick(m, p, true);
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 0x402);
      const h = headingPlus(m, p, mt(m, p));
      stepBack(m, p, h, (rnd(m, p, 4) + 5) | 0, true);
    } else {
      readyTick(m, p, false);
      PS.takeBall(m, p, m.i32(mt(m, p) + 0xa0d90), 2);
      const h = headingPlus(m, p, mt(m, p));
      stepBack(m, p, h, (rnd(m, p, 4) + 4) | 0, true);
    }
    const ready = m.i32(p + 0x9c8), last = m.i32(p + 0x34);
    m.w32(p + 0x8f4, 0x1c2);
    m.w32(p + 0x9c8, ready > last ? ready : last);
  }

  const api = { takerReady };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRestartSetup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
