// 00928d20 (4.1.0 00919f80) MATCH_PLAYER: where a player off the ball goes
// at a restart and what he does there (P3-G2, batch 4c root). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) block by block; each block is
// compared with the original on its own (probe cases,
// tools/match-oracle/groups_p3g2.py), the whole function once all blocks
// are ported.
//
// Block map (4.1.5 addresses). The switch at 00928fff runs on the restart
// kind MATCH+0x5ec4 (1..15; anything else goes to the common tail):
//   B0   00928d20-00928ffe  prologue; players with bit 0 of +0x882 may take
//                           the "own target" exit (00928e9b) and return
//   K1/K10 00929155  K2 00929bc1  K3 0092ae0a  K4 0092c91a  K6 0092e4dd
//   K5 0092e543  K7 0092e5fe  K8 0092f1ff  K9 0092facb  K12 00930644
//   K11 00930e58  K13 00931422  K14 009317ea  K15 00931d2e
//   tail 00931d51            the common tail (also the default)
// Blocks jump into each other (K1/K10 into K9, K4 into the tail), so they
// are ported in the original's order and joined by the same jumps.
//
// The frame (0x28 bytes of locals) holds only zeroed counters when the
// switch is reached; blocks hand on the live registers by name. Blocks not
// ported yet throw NotPorted, which the shadow counts as uncovered.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const K = node ? require('./cached.js') : root.CMCached;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const H = node ? require('./fourc-helpers.js') : root.CMFourCHelpers;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const B = node ? require('./ball.js') : root.CMBall;
  const R = node ? require('./random.js') : root.CMRandom;
  const KH = node ? require('./kick-helpers.js') : root.CMKickHelpers;
  const { div } = node ? require('./cint.js') : root.CInt;

  const SCRATCH_A = 0x00dbf118;     // two globals the original keeps draws in
  const SCRATCH_B = 0x00dbf11c;
  const TAIL = 0x00931d51;
  // the switch's targets for kinds 1..15
  const TABLE = [0x929155, 0x929bc1, 0x92ae0a, 0x92c91a, 0x92e543, 0x92e4dd, 0x92e5fe, 0x92f1ff,
                 0x92facb, 0x929155, 0x930e58, 0x930644, 0x931422, 0x9317ea, 0x931d2e];
  const SWITCH = 0x00928fe2;        // where every path of B0 that goes on meets

  class NotPorted extends Error {
    constructor(at) { super(`00928d20: block ${at.toString(16)} not ported`); this.at = at; }
  }

  const b8 = v => v & 0xff;

  // B0, "own target" exit (00928e9b): p's target point for the restart spot
  // (MATCH+0x6e0 / +0x6e4) into +0x8bc / +0x8c0, a speed figure drawn
  // between his paces into +0x8c4, and the state +0x8d8: 2 within 300 of
  // the point, else 0x40010.
  function ownTarget(m, p) {
    const mt = m.u32(p + 0x68);
    const y = m.i32(mt + 0x6e4), x = m.i32(mt + 0x6e0);
    GT.targetWithSide(m, p, x, y, (p + 0x8bc) >>> 0, (p + 0x8c0) >>> 0, 0);
    const hi = Mv.paceA(m, p);
    const lo = Mv.paceC(m, p);
    m.w32(p + 0x8c4, Mv.randRangeHundredths(m, p, lo, hi));
    const ty = m.i32(p + 0x8c0), tx = m.i32(p + 0x8bc);
    const d = Mv.distanceTo(m, p, tx, ty, 1);
    m.w32(p + 0x8d8, d <= 0x12c ? 2 : 0x40010);
  }

  // The shared test of the three set-piece orders: the manager takes part
  // (+0x890), the team comparison holds, the score difference (008cd710,
  // own minus theirs) is above -2. `late` gives the minutes test.
  function orderHolds(m, p, late) {
    const team = m.u32(p + 0x6c);
    if (m.u8(m.u32(team + 0x444) + 0x890) === 0) return false;
    if (b8(K.teamCompare(m, team, 0, false)) === 0) return false;
    const theirs = H.byteSum(m, m.u32(p + 0x70), 0);
    if (((H.byteSum(m, m.u32(p + 0x6c), 0) - theirs) | 0) <= -2) return false;
    return late();
  }

  // B0 (00928d20-00928ffe). Returns true when the function has returned
  // (the own target exit), false when it goes on to the switch.
  function blockB0(m, p) {
    m.w32(p + 0x8cc, 0x192);
    m.w32(p + 0x8d8, 0x8000);
    m.w32(p + 0x8c4, 0x1e);
    AP.watchTarget(m, p);
    // the team's restart figure +0x57c. The original hands the manager (not
    // the player) to 009673b0 here, so that reads the manager's fields.
    const g = m.u32(m.u32(p + 0x6c) + 0x444);
    if (m.u8(g + 0x890) !== 0) {
      m.w32(m.u32(p + 0x6c) + 0x57c, H.restartFigure(m, g));
      if (b8(A.minutesLeft(m, m.u32(p + 0x68), 0)) > 10) {
        const t = m.u32(p + 0x6c);
        const v = m.i32(t + 0x57c);
        m.w32(t + 0x57c, v > 1 ? v : 1);
      }
    } else if (m.u8(g + 0x880) !== 0) {
      const v = H.restartFigure(m, g);
      m.w32(m.u32(p + 0x6c) + 0x57c, (v + 2) | 0);
    } else {
      const v = H.restartFigure(m, g);
      m.w32(m.u32(p + 0x6c) + 0x57c, (v + 1) | 0);
      const t = m.u32(p + 0x6c);
      const e = m.i32(t + 0x57c);
      m.w32(t + 0x57c, e > 2 ? e : 2);
    }
    if (m.u8(p + 0xaa7) !== 0) {
      const w = m.u32(p + 0xac4);
      if (w !== 0 && AP.restartMarkTarget(m, w) >= 1) {
        const t = m.u32(p + 0x6c);
        const e = m.i32(t + 0x57c);
        if (AP.restartMarkTarget(m, w) <= e) m.w32(t + 0x57c, (e + 1) | 0);
      }
    }
    // the man he picks up: +0xaf8 unless that one is set aside by the MATCH
    // (+0x423f8, +0x42424) or gone
    const a = m.u32(p + 0xaf8);
    m.w32(p + 0xaac, a);
    const mt = m.u32(p + 0x68);
    if (a === m.u32(mt + 0x423f8) || a === m.u32(mt + 0x42424) ||
        (a !== 0 && m.i32(a + 0x8f4) === 0x1df)) m.w32(p + 0xaac, 0);
    if ((m.u8(p + 0x882) & 1) === 0) return false;
    let kind = 0;
    if (m.u8(p + 0xaa7) !== 0) kind = m.i32(m.u32(p + 0x68) + 0x5ec4);
    if (kind === 1 || kind === 10) {
      // a goal kick / kind 10 order (+0xc70 bits 24-25): a draw on +0xc30,
      // capped at 5, against the minutes left
      if ((m.u32(p + 0xc70) & 0x3000000) === 0) return false;
      m.w32(SCRATCH_A, GT.rollC30(m, p));
      const ok = orderHolds(m, p, () => {
        let lim = m.i32(SCRATCH_A);
        if (lim > 5) lim = 5;
        return b8(A.minutesLeft(m, m.u32(p + 0x68), 0)) < lim;
      });
      if (!ok) { ownTarget(m, p); return true; }
      m.w32(p + 0xc70, m.u32(p + 0xc70) | 0x8000000);
      m.w32(p + 0xc74, m.u32(p + 0xc74));
      return false;
    }
    if (kind === 4) {
      // which side of the goal centre (+0x80) the restart spot is, as seen
      // from p's end: +0xc74 bits 4-5 one side, bits 11-12 the other
      const mtk = m.u32(p + 0x68);
      const up = m.u8(p + 0x5b);
      let near;
      if (up !== 0) near = m.i32(mtk + 0x6e0) < m.i32(p + 0x80);
      else near = !(m.i32(mtk + 0x6e0) <= m.i32(p + 0x80));
      const mask = near ? 0x30 : 0x1800, bit = near ? 0x200 : 0x10000;
      if ((m.u32(p + 0xc74) & mask) === 0) return false;
      m.w32(SCRATCH_A, GT.rollC30(m, p));
      const ok = orderHolds(m, p, () =>
        b8(A.minutesLeft(m, m.u32(p + 0x68), 0)) < 2 && m.i32(SCRATCH_A) > 10);
      if (!ok) { ownTarget(m, p); return true; }
      m.w32(p + 0xc70, m.u32(p + 0xc70));
      m.w32(p + 0xc74, m.u32(p + 0xc74) | bit);
      return false;
    }
    ownTarget(m, p);
    return true;
  }


  // Actions after which the tail weighs a further run (+0x8cc).
  const RUN_ACTIONS = [0x44d, 0x514, 0x5dc, 0x6a8, 0x70c, 0x70e, 0x6aa, 0x5df, 0x51b, 0x457];

  // The common tail (00931d51), also the switch's default. `mt` is the
  // MATCH (esi), F the frame's target point (F.x, F.y: the locals at
  // esp+0x18 / +0x14). p's target point for the restart spot, moved by the
  // line margin (008ccfc0) away from or towards his end, clamped to the
  // pitch into +0x8bc / +0x8c0; the state +0x8d8 (0x40010, or 0x10010 for a
  // run) and a speed figure +0x8c4 from how far he has to go; then the
  // wall spot (00904510).
  // Entries: 'd51' (the start), 'd7d' (the point already set), 'd87' (and
  // the state +0x8d8 too).
  function tail(m0, p, F, mt, entry = 'd51') {
    const S = GT.SINK;                       // S: F.y, S + 4: F.x
    const m = GT.sinkView(m0, 8);
    m.w32(S, F.y);
    m.w32(S + 4, F.x);
    if (entry === 'd51') {
      const kick = m.u8(p + 0xaa7);
      const ty = m.i32(mt + 0x6e4), tx = m.i32(mt + 0x6e0);
      PT.positionTarget(m, p, tx, ty, S + 4, S, kick, 0);
    }
    if (entry !== 'd87') m.w32(p + 0x8d8, 0x40010);
    let e = H.lineMargin(m, p, m.u32(p + 0x6c), S, 0);
    const per = Mv.match78(m, p);
    const lim = (m.i32(per + 0xa0) + 0x18) | 0;
    let shift = true;
    if (m.i32(m.u32(p + 0x68) + 0xb0) < lim) {
      // early in the period: at most 60, or 100 less when far beyond
      const c = e >= 0x3c ? 0x3c : e;
      const a = (e - 0x64) | 0;
      if (a > c) e = a;
      else if (e >= 0x3c) e = 0x3c;
      else shift = e > -0x28;
    } else {
      shift = e > -0x28;
    }
    if (shift) {
      if (m.u8(p + 0x5b) !== 0) m.w32(S, (m.i32(S) + ((-0x28 - e) | 0)) | 0);
      else m.w32(S, (m.i32(S) + e + 0x28) | 0);
    }
    const x = m.i32(S + 4);
    m.w32(p + 0x8bc, x < 0 ? 0 : (x > m.i32(p + 0x7c) ? m.i32(p + 0x7c) : x));
    const y = m.i32(S);
    const cy = y < 0 ? 0 : (y > m.i32(p + 0x78) ? m.i32(p + 0x78) : y);
    m.w32(p + 0x8c0, cy);
    const dist = Mv.distanceTo(m, p, m.i32(p + 0x8bc), cy, 1);
    F.x = m.i32(S + 4);
    F.y = m.i32(S);
    m.w32(p + 0x8c4, tailSpeed(m, p, dist, F));
    H.wallSpot(m, p);
  }

  // A blend of two paces by `w` (0..100): (a * (100 - w) + b * w) / 100.
  const blend = (a, b, w) => div((Math.imul(a, (0x64 - w) | 0) + Math.imul(b, w)) | 0, 0x64);
  const clamp100 = v => (v < 0 ? 0 : (v > 0x64 ? 0x64 : v));
  // Both draws (rollBac, then a draw on +0xc40) into the two globals; true
  // when either is non-zero.
  function twoDraws(m, p, second) {
    const a = A.rollBac(m, p);
    m.w32(SCRATCH_A, a);
    const b = second();
    m.w32(SCRATCH_B, b);
    return a !== 0 || b !== 0;
  }

  // The tail's speed figure (+0x8c4) for distance `d` to the point; may
  // set +0x8d8 to 0x10010 (a run).
  function tailSpeed(m, p, d, F) {
    const act = m.i32(p + 0x8cc);
    if (RUN_ACTIONS.includes(act)) {
      if (d > 0x64 && twoDraws(m, p, () => R.randLogged(m, p, m.i32(p + 0xc40)))) {
        if ((m.u8(p + 0x882) & 6) && A.shortOf84(m, p, m.i32(p + 0x8c0))) m.w32(p + 0x8d8, 0x10010);
        const w = clamp100((0x64 - div(d, 4)) | 0);
        return blend(Mv.paceA(m, p), Mv.paceC(m, p), w);
      }
      return settle(m, p, d);
    }
    if (m.u8(p + 0xaa7) !== 0) return settle(m, p, d);
    const mt = m.u32(p + 0x68);
    let run = false;
    if (m.u16(mt + 6) >= 0xdc) {
      if (m.u32(mt + 0x423f8) === 0) return further(m, p, d);
      if (d > 0x1e && A.actionInSet(m.i32(p + 0x8cc))) run = true;
    }
    if (!run && m.u32(mt + 0x423f8) !== 0 && d > 0x3c && A.nearOwnEnd(m, p, F.y, 300)) run = true;
    if (run) {
      m.w32(p + 0x8d8, 0x10010);
      return Mv.paceB(m, p);
    }
    return further(m, p, d);
  }

  // 00931f40: farther than 100 and short of his line, or farther than 400.
  function further(m, p, d) {
    if (d > 0x64 && A.shortOf84(m, p, m.i32(p + 0x8c0))) {
      if (!twoDraws(m, p, () => H.rollField(m, p, 0xc40, 0))) return settle(m, p, d);
      m.w32(p + 0x8d8, 0x10010);
      const w = clamp100((0x12c - d) | 0);
      return blend(GT.halfPaces(m, p), Mv.paceC(m, p), w);
    }
    if (d <= 0x190) return settle(m, p, d);
    if (!twoDraws(m, p, () => H.rollField(m, p, 0xc40, 0))) return settle(m, p, d);
    if ((A.flag882Any(m, p, 6) & 0xffff) && A.shortOf84(m, p, m.i32(p + 0x8c0))) m.w32(p + 0x8d8, 0x10010);
    const w = clamp100((0xc8 - div(d, 4)) | 0);
    return blend(GT.halfPaces(m, p), Mv.paceC(m, p), w);
  }

  // 00932169: no run: a draw 10..150; while no period clock (+0x100..+0x10c)
  // is ahead of the tick and the distance is at least the draw (and 150
  // with no MATCH+0x423f8), a pace by distance; else a draw up to paceC.
  function settle(m, p, d) {
    const draw = R.randRangeLogged(m, p, 0xa, 0x96);
    m.w32(SCRATCH_A, draw);
    const mt = m.u32(p + 0x68);
    const now = m.i32(mt + 0xb0);
    const quiet = !(m.i32(mt + 0x104) > now || m.i32(mt + 0x108) > now || m.i32(mt + 0x100) > now ||
                    m.i32(mt + 0x10c) > now);
    if (quiet && d >= draw && (m.u32(mt + 0x423f8) !== 0 || d >= 0x96)) {
      if (d > 0x190) return Mv.paceB(m, p);
      return d > 0xc8 ? KH.paceWithC0(m, p) : Mv.paceC(m, p);
    }
    return Mv.randRangeHundredths(m, p, 0xa, Mv.paceC(m, p));
  }


  // p's target point for the restart spot into F (009201d0, `own` clear).
  function spotTarget(m0, p, F, mt) {
    const S = GT.SINK;
    const m = GT.sinkView(m0, 8);
    m.w32(S, F.y);
    m.w32(S + 4, F.x);
    const y = m.i32(mt + 0x6e4), x = m.i32(mt + 0x6e0);
    GT.targetWithSide(m, p, x, y, S + 4, S, 0);
    F.x = m.i32(S + 4);
    F.y = m.i32(S);
  }

  // K6 (0092e4dd): the target point; from version 0xd4 a player on the
  // ball side whose point is near his own end gets the state 4.
  function blockK6(m, p, F, mt) {
    spotTarget(m, p, F, mt);
    if (m.u16(m.u32(p + 0x68) + 6) >= 0xd4 && m.u8(p + 0xaa7) !== 0 && A.nearOwnEnd(m, p, F.y, 300)) {
      m.w32(p + 0x8d8, 4);
      return tail(m, p, F, mt, 'd87');
    }
    return tail(m, p, F, mt, 'd7d');
  }

  // K15 (00931d2e): the target point.
  function blockK15(m, p, F, mt) {
    spotTarget(m, p, F, mt);
    return tail(m, p, F, mt, 'd7d');
  }

  // K5 (0092e543): the target point, moved one step at a time towards p's
  // line (+0x84) until it is 120 from the spot; then kept 200 inside both
  // ends. (When the point reaches the line still within 120 the original
  // never leaves the loop; the port stops with an error there.)
  function blockK5(m, p, F, mt) {
    spotTarget(m, p, F, mt);
    const fromSpot = () => {
      const y = F.y, mt2 = m.u32(p + 0x68);
      const sy = m.i32(mt2 + 0x6e4), sx = m.i32(mt2 + 0x6e0);
      return B.distanceBetween(sx, sy, F.x, y);
    };
    let n = 0;
    while (fromSpot() < 0x78) {
      const line = m.i32(p + 0x84);
      if (F.y > line) F.y = (F.y - 1) | 0;
      else if (F.y < line) F.y = (F.y + 1) | 0;
      if (++n > 0x100000) throw new Error('00928d20 K5: the point never leaves the spot (the original hangs)');
    }
    const far = (m.i32(p + 0x78) - 0xc8) | 0;
    if (F.y > far) F.y = far;
    else if (F.y < 0xc8) F.y = 0xc8;
    return tail(m, p, F, mt, 'd87');
  }

  // Probe cases (`probe` = the 4.1.5 address to stop at): the original is
  // made to return there (groups_p3g2.py), the port returns at the same
  // point, and the memory both leave behind is compared.
  function restartMove(m, p, probe) {
    if (blockB0(m, p)) return;
    if (probe === SWITCH) return;
    const mt = m.u32(p + 0x68);
    const k = (m.i32(mt + 0x5ec4) - 1) >>> 0;
    const F = { x: 0, y: 0 };
    if (k > 0xe) return tail(m, p, F, mt);
    const kind = k + 1;
    if (kind === 5) return blockK5(m, p, F, mt);
    if (kind === 6) return blockK6(m, p, F, mt);
    if (kind === 15) return blockK15(m, p, F, mt);
    // the other kinds: restart-kinds.js (loaded here, it needs the tail)
    const RK = node ? require('./restart-kinds.js') : root.CMRestartKinds;
    if (!RK.runKind(m, p, mt, kind)) throw new NotPorted(TABLE[k]);
  }

  const api = { restartMove, blockB0, ownTarget, tail, NotPorted, SWITCH, TAIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCRoot = api;
})(this);
