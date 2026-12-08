// 00911440 (4.1.0 009062f0): a player takes a knock, ported from
// cm0304.exe 4.1.5 (phase P3, stream D2) and compared with it on fixtures
// and real samples (tools/match-oracle/groups_p3d2.py). Same code in 4.1.0.
//
// Fields used here:
//   MATCH_PLAYER +0xbb4 / +0xbcc / +0xc40 figures the draws are bounded by,
//     +0x64 a distance figure, +0x34 his history tick (+0x9c8 keeps it),
//     +0x8f4 the current action, +0x9cc a flag byte, +0x84 the touchline
//     side x, +0x74 his side, +0x830 his shirt slot.
//   MATCH +0xa0d98 a rate the knock draws scale with, +0x6d0 / +0x6d4 /
//     +0x6d8 the ball point and its height, +0x68 the ball, +0x78 the
//     referee (+0x90 a kind: 0x200 sends the player to his own side's
//     official, 0095dfd0), +0x90 the match log of 008c2520, +0xac / +0xb0
//     the clock and the tick.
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
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const EV = node ? require('./events.js') : root.CMEvents;
  const D = node ? require('./fourd-more.js') : root.CMFourDMore;
  const { div } = C;
  const i16 = v => (v << 16) >> 16;

  // The knock happens with a draw below rate * k / (bcc squared) at 0
  // (the original divides with idiv: a zero square or an overflow faults).
  function rareDraw(m, p, k, bcc) {
    const num = Math.imul(m.i32(m.u32(p + 0x68) + 0xa0d98), k);
    const den = Math.imul(bcc, bcc);
    if (den === 0 || (num === -0x80000000 && den === -1)) throw new Error('knock: idiv fault');
    return R.randLogged(m, p, div(num, den)) < 1;
  }

  // The point five sixths of `d` from the player towards heading h.
  function along(m, p, h, d) {
    const amt = div(Math.imul(d, 5), 6);
    const x = (B.spinDriftX(m, h, amt) + m.i32(p + 0x48)) | 0;
    const y = (B.spinDriftY(m, h, amt) + m.i32(p + 0x4c)) | 0;
    return [x, y];
  }
  const headingAt = (m, p, q) => {
    const y = m.i32(q() + 0x4c);
    return Mv.headingTo(m, p, m.i32(q() + 0x48), y);
  };

  // The ball is kicked away: a point 100 .. 399 from the player about the
  // heading to the ball point (+-90), then plot_kick with kind 0x76c.
  function kickAway(m, p, r0, flag, early) {
    const mt = m.u32(p + 0x68);
    const by = m.i32(mt + 0x6d4);
    let h = (r0 & ~0xffff) | Mv.headingTo(m, p, m.i32(mt + 0x6d0), by);
    h = (h + R.randRangeLogged(m, p, -0x5a, 0x5a)) | 0;
    if (i16(h) > 0x167) h = (h - 0x168) | 0;
    if (i16(h) < 0) h = (h + 0x168) | 0;
    const amt = R.randRangeLogged(m, p, 100, 400);
    const x = (B.spinDriftX(m, h, amt) + m.i32(p + 0x48)) | 0;
    const y = (B.spinDriftY(m, h, amt) + m.i32(p + 0x4c)) | 0;
    if (!early) {
      D.dropMark(m, p);
      const t = m.i32(p + 0x34);
      m.w32(p + 0x8f4, 0x76d);
      m.w32(p + 0x9c8, t);
      m.w8(p + 0x9cc, 0);
    }
    const speed = (Mv.randHundredths(m, p, 0x96) + 0x96) | 0;
    const vz = R.randRangeLogged(m, p, 2, 8);
    const pace = R.randRangeLogged(m, p, -2, 2);
    const mt2 = m.u32(p + 0x68);
    A.setCoordsToBallPlayer(m, m.u32(mt2 + 0x68), m.i32(mt2 + 0x6d8), p);
    B.plotPath(m, m.u32(m.u32(p + 0x68) + 0x68), x, y, 0, speed, vz, pace, 0x76c, 0, -1, 1, -1);
    limp(m, p, flag);
    SH.listRemove(m, p);
    EV.playerEvent(m, p, 0x20e6, 0, 0);
    report(m, p, 0x76c, flag);
  }

  // A flagged player (the caller's argument) walks off: history held a few
  // ticks, then a path to the touchline.
  function limp(m, p, flag) {
    if ((flag & 0xff) === 0) return;
    Mv.extendHistory(m, p, R.randLogged(m, p, 10) << 3, 0);
    SH.planPathAt(m, p, -0x64, m.u32(p + 0x84), 0x1e, 0x10, 0);
  }

  // 00972d80 on the referee: the knock goes on the MATCH's list.
  function report(m, p, kind, flag) {
    D.knockList(m, Mv.match78(m, p) >>> 0, p, kind, flag);
  }

  // The player goes down where he is (kinds 0x770 / 0x771, log kinds
  // 0x1b / 0x1c): no more marking, event, list, match log.
  function down(m, p, code, kind, logKind, flag) {
    SH.listRemove(m, p);
    EV.playerEvent(m, p, code, 0, 0);
    report(m, p, kind, flag);
    let mt = m.u32(p + 0x68);
    const minute = P.periodMinute(m, mt, m.i32(mt + 0xac));
    mt = m.u32(p + 0x68);
    const tick = m.i32(mt + 0xb0);
    const shirt = m.u8(p + 0x830), side = m.u8(p + 0x74);
    A.appendRecord18(m, m.u32(mt + 0x90), side, shirt, logKind, minute & 0xff, tick, -1, -1);
  }

  // The player runs 5/6 of `d` towards `q` at pace C, may limp off, and
  // stops marking.
  function runAt(m, p, q, d, flag) {
    const h = headingAt(m, p, q);
    const [x, y] = along(m, p, h, d);
    PA.runTo(m, p, x, y, Mv.paceC(m, p), 0x10);
    limp(m, p, flag);
    D.dropMark(m, p);
    m.w32(p + 0x9c8, m.i32(p + 0x34));
  }
  function settle(m, p, code, kind, flag) {
    m.w32(p + 0x8f4, 0x76d);
    m.w8(p + 0x9cc, 0);
    SH.listRemove(m, p);
    EV.playerEvent(m, p, code, 0, 0);
    report(m, p, kind, flag);
  }

  // How hard the knock is: draws below the player's +0xbcc squared against
  // MATCH +0xa0d98 (three bands), a draw below 20 - +0xbb4 deciding
  // whether a man near the referee goes down, and draws on +0xc40 that end
  // it at once. `flag` (a byte) makes the player limp off.
  function knock(m, p, flag) {
    const r0 = R.randLogged(m, p, (0x14 - m.i32(p + 0xbb4)) | 0);
    if (Q.teamCompare(m, m.u32(p + 0x6c), 0, true) && m.i32(p + 0xc40) > 5) return;
    const c40 = m.i32(p + 0xc40);
    if (c40 > ((R.randLogged(m, p, 0xb) + 10) | 0)) return;
    P.updateRunner(m, p);
    const ref = () => Mv.match78(m, p) >>> 0;
    const own = () => A.teamPerson(m, m.u32(p + 0x6c));
    const nearRef = () => {
      const q = ref();
      const y = m.i32(q + 0x4c);
      return Mv.distanceTo(m, p, m.i32(q + 0x48), y, 1) < 0x1e && m.i32(p + 0xbb4) >= 6 && r0 === 0;
    };
    const kickable = () => m.i32(p + 0x64) < 0x14 && m.i32(m.u32(p + 0x68) + 0x6d8) < 10;
    let bcc = m.i32(p + 0xbcc);
    if (bcc > 0x5f && rareDraw(m, p, 0x2625a00, bcc)) {
      if (nearRef()) return down(m, p, 0x20db, 0x771, 0x1c, flag);
      if (kickable()) return kickAway(m, p, r0, flag, true);
      if (m.i32(ref() + 0x90) === 0x200) {
        const h = headingAt(m, p, own);
        const q = own();
        const y = m.i32(q + 0x4c);
        const d = Mv.distanceTo(m, p, m.i32(q + 0x48), y, 1);
        const [x, yy] = along(m, p, h, d);
        PA.planPath(m, p, x, yy, Mv.paceB(m, p), 0x10, -1, 0);
        limp(m, p, flag);
        D.dropMark(m, p);
        m.w32(p + 0x9c8, m.i32(p + 0x34));
        return settle(m, p, 0x21e8, 0x76f, flag);
      }
      const h = headingAt(m, p, ref);
      const q = ref();
      const y = m.i32(q + 0x4c);
      const d = Mv.distanceTo(m, p, m.i32(q + 0x48), y, 1);
      const [x, yy] = along(m, p, h, d);
      PA.planPath(m, p, x, yy, Mv.paceB(m, p), 0x10, -1, 0);
      limp(m, p, flag);
      D.dropMark(m, p);
      m.w32(p + 0x9c8, m.i32(p + 0x34));
      return settle(m, p, 0x20d8, 0x76e, flag);
    }
    bcc = m.i32(p + 0xbcc);
    if (bcc > 0x4b && rareDraw(m, p, 0x1312d00, bcc)) {
      if (nearRef()) return down(m, p, 0x20da, 0x770, 0x1b, flag);
      if (kickable()) return kickAway(m, p, r0, flag, true);
      if (m.i32(ref() + 0x90) === 0x200) {
        const h = headingAt(m, p, own);
        runAt2(m, p, h, own, flag);
        return settle(m, p, 0x21e8, 0x76f, flag);
      }
      const h = headingAt(m, p, ref);
      runAt2(m, p, h, ref, flag);
      return settle(m, p, 0x20d8, 0x76e, flag);
    }
    bcc = m.i32(p + 0xbcc);
    if (bcc > 0x2d && rareDraw(m, p, 0x1e8480, bcc) && kickable()) return kickAway(m, p, r0, flag, false);
    bcc = m.i32(p + 0xbcc);
    if (bcc > 0x2d && rareDraw(m, p, 0x1e8480, bcc)) {
      const t = R.randLogged(m, p, 3);
      m.w32(D.TEMP_A, t);
      if (m.i32(ref() + 0x90) === 0x200 && m.i32(D.TEMP_A) !== 0) {
        const d = S.distanceToPerson(m, p, own(), 1);
        if (d > 0x12c) return;
        runAt(m, p, own, d, flag);
        return settle(m, p, 0x21e8, 0x76f, flag);
      }
      const d = S.distanceToPerson(m, p, ref(), 1);
      if (d > 0x12c) return;
      runAt(m, p, ref, d, flag);
      return settle(m, p, 0x20d8, 0x76e, flag);
    }
    bcc = m.i32(p + 0xbcc);
    if (R.randLogged(m, p, (0x6e - bcc) | 0) >= 1) return;
    const d = S.distanceToPerson(m, p, ref(), 1);
    if (d > 0xc8) return;
    runAt(m, p, ref, d, flag);
    settle(m, p, 0x20d8, 0x76d, flag);
  }

  // The middle band: heading first, then the distance to the same man
  // (008cd4f0), run_to with pace B.
  function runAt2(m, p, h, q, flag) {
    const d = S.distanceToPerson(m, p, q(), 1);
    const [x, y] = along(m, p, h, d);
    PA.runTo(m, p, x, y, Mv.paceB(m, p), 0x10);
    limp(m, p, flag);
    D.dropMark(m, p);
    m.w32(p + 0x9c8, m.i32(p + 0x34));
  }

  const api = { knock };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKnock = api;
})(this);
