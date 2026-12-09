// 00957580 (4.1.0 0094b340) MATCH_PLAYER: the per-player hub of a tick (P3-D5).
// Ported from cm0304.exe 4.1.5 and compared with it in Unicorn
// (tools/match-oracle/groups_p3d5.py). It routes the player to one of the
// movement roots: kick_plan (00933990) when he is on the ball, the restart
// mover (00928d20) while a restart is pending, chase_ball (00932250) when he
// is the man to go for a loose ball, the 4c giant (00921510) or the 4c root
// (0094a690) otherwise; before that it drops a stale watch target (+0x890)
// and a stale team run claim (team +0x59c). At the end a player whose
// action is a marking order counts himself on his mark (+0xac0 / +0xab0).
//
// 4.1.0 -> 4.1.5: only the version gate at the top is new (from MATCH+6
// 0xdd on, a match without both kits +0x423e8 / +0x423ec only clears the
// action and returns).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const L4C = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const BN = node ? require('./ball-nearest.js') : root.CMBallNearest;
  const KP = node ? require('./kick-plan.js') : root.CMKickPlan;
  const CY = node ? require('./fourc-cycle.js') : root.CMFourCCycle;
  const FR = node ? require('./fourc-root.js') : root.CMFourCRoot;
  // the 4c giant and root load the hub's callers' modules: required lazily
  const GI = () => (node ? require('./fourc-giant.js') : root.CMFourCGiant);
  const R4 = () => (node ? require('./fourc-root4c.js') : root.CMFourCRoot4c);

  const TEMP_A = 0x00dbf118;  // scratch globals the engine leaves draws in
  const TEMP_B = 0x00dbf11c;
  const F = L4C.FRAME;        // the two point locals: x at F, y at F + 4

  const al = v => v & 0xff;
  const ax = v => v & 0xffff;

  // `dump` (test harness only): a stub case. The five heavy callees do not
  // run; the first one reached writes (its address, ecx) to dump instead,
  // as tools/match-oracle/groups_p3d5.py makes the original do.
  function hub(m, p, dump = 0) {
    p >>>= 0;
    const mt = () => m.u32(p + 0x68);
    const C = callees(m, p, dump >>> 0);
    const M0 = mt();
    if (m.u16(M0 + 6) >= 0xdd && (m.i32(M0 + 0x423e8) === 0 || m.i32(M0 + 0x423ec) === 0)) {
      m.w32(p + 0x8cc, 0);
      return;
    }
    FM.dropMark(m, p);
    SH.mayChase(m, p);
    const off = m.u8(p + 0x934);
    m.w8(p + 0x8df, 0xff);
    m.w32(p + 0x30, 0);
    if (off) return;
    if (m.u8(p + 0x8a1)) return onBall(m, p, mt, C);
    if (m.u32(p + 0x890) !== 0) {
      const w = P.watchTarget(m, p) >>> 0;
      if (m.u32(p + 0x890) !== w) staleWatch(m, p, mt);
    }
    if (!al(A.restartPending(m, mt(), 1))) {
      RT.claimRun(m, p);
      const t = m.u32(p + 0x6c);
      if (m.u32(t + 0x59c) === p && !stillClose(m, p, mt, FM.distanceToRunTarget(m, p) | 0)) {
        m.w32(m.u32(p + 0x6c) + 0x59c, 0);
      }
      const M = mt();
      if (m.u8(M + 0x1fc) && (m.i32(M + 0x1f8) !== 0 ||
          (m.u32(m.u32(M + 0x158) + 0x6c) === m.u32(p + 0x6c) && m.u8(p + 0x8a1) === 0))) {
        m.w32(p + 0x8cc, 0);
        return;
      }
    }
    const fl = m.u32(mt() + 0x6c8);
    if ((fl & 0x20000) && !(fl & 0x200) && al(SH.startRun(m, p))) return;
    if (al(A.restartPending(m, mt(), 1))) {
      C.restart();
    } else {
      if (m.u8(p + 0x8a2)) return C.chase();
      if (m.u32(mt() + 0x6c8) & 0x20000) {
        if (looseBall(m, p, mt, C)) return;
      }
      if (m.u8(p + 0x882) & 1) return C.giant();
      if (m.u32(mt() + 0x6c8) & 0x20000) C.root4c();
    }
    markCount(m, p, mt);
  }

  function callees(m, p, dump) {
    const stub = addr => {
      m.w32(dump, addr);
      m.w32(dump + 4, p);
    };
    if (dump) {
      return {
        kick: a => { stub(0x00933990); m.w32(dump + 8, a); }, restart: () => stub(0x00928d20), chase: () => stub(0x00932250),
        giant: () => stub(0x00921510), root4c: () => stub(0x0094a690),
      };
    }
    return {
      kick: a => KP.kickPlan(m, p, a), restart: () => FR.restartMove(m, p), chase: () => CY.chaseBall(m, p),
      giant: () => GI().giant(m, p), root4c: () => R4().root4c(m, p),
    };
  }

  // 0095782e: the player on the ball.
  function onBall(m, p, mt, C) {
    if (m.i32(p + 0x8f4) === 0x1c3) return;
    if (m.u8(p + 0x9cc) === 0) {
      const M = mt();
      if (m.i32(p + 0x9c8) > m.i32(M + 0xb0)) {
        const e = m.i32(p + 0x9bc);
        m.w32(p + 0x8cc, 0xce);
        m.w32(p + 0x8c8, (e + 200) | 0);
        m.w32(p + 0x9bc, (e - 0x32) | 0);
        return;
      }
    }
    C.kick(0);
  }

  // The test the hub makes twice (009576cd, 0095777d): whether a run of d to
  // a mate or a run target is still worth keeping. False drops it.
  function stillClose(m, p, mt, d) {
    if (m.u8(p + 0xaa7) !== 0 && d < 0x96) return false;
    if (d < 100) {
      const y = m.u8(p + 0x5b) ? 0 : m.i32(p + 0x78);
      const M = mt();
      if (B.distanceBetween(m.i32(M + 0x6d0), m.i32(M + 0x6d4), m.i32(p + 0x80), y) > 400) return false;
    }
    if (d < 0x32 && !al(Q.ballInBox(m, m.u32(mt() + 0x68), m.u32(p + 0x6c), true))) return false;
    return true;
  }

  // 00957611: +0x890 no longer the man the player watches. Two draws; then
  // either the distance test above or the mate's flags decide whether the
  // team's run claim (+0x59c) on that mate goes; the link goes in both cases.
  function staleWatch(m, p, mt) {
    const r1 = R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0);
    const r2 = R.randLogged(m, p, (m.i32(p + 0xbf4) + 2) | 0);
    const sum = (r1 + r2) | 0;
    const q0 = m.u32(p + 0x890);
    let q;
    if (al(A.shortOf84(m, q0, m.i32(q0 + 0x4c))) || al(Q.queryDA0(m, mt())) || sum === 0) {
      const w = m.u32(p + 0x890);
      const d = Mv.distanceTo(m, p, m.i32(w + 0x48), m.i32(w + 0x4c), 0) | 0;
      if (stillClose(m, p, mt, d)) return;
      q = m.u32(p + 0x890);
    } else {
      if (m.u8(p + 0xaa7)) return;
      q = m.u32(p + 0x890);
      if (m.u32(q + 0x890) === p) return;
      const bits = m.u16(p + 0x898);
      let go = (bits & 6) !== 0 && ax(A.flag882Any(m, q, 6)) === 0;
      if (!go) {
        if (!(bits & 0x38) || ax(Mv.flag882(m, q)) === 0) return;
      }
    }
    const t = m.u32(p + 0x6c);
    if (m.u32(t + 0x59c) === q) m.w32(t + 0x59c, 0);
    A.dropLink(m, p);
  }

  // 009578e9 (bit 0x20000 of MATCH+0x6c8): whether the player goes for the
  // ball through chase_ball. True when he did (the hub returns).
  function looseBall(m, p, mt, C) {
    const chase = () => {
      m.w32(p + 0x9c8, m.i32(mt() + 0xb0));
      C.chase();
      return true;
    };
    let M = mt();
    let E = m.u32(M + 0x68);
    if (m.i32(E + 8) > m.i32(E + 0x3f20)) {
      const k = m.i32(E + 0x3f10);
      if (k === 0x76 || k === 0x75) {
        const g = m.u32(M + 0x42408);
        if (g === 0 || m.u32(g + 0x6c) === m.u32(p + 0x70)) {
          if (m.i32(E + 4) <= m.i32(M + 0xc0)) {
            const h = m.u32(M + 0x42420);
            if (h !== 0 && m.u32(h + 0x6c) === m.u32(p + 0x6c) && al(BN.nearestToBall(m, p))) return chase();
          }
        }
      }
    }
    m.w32(TEMP_A, R.randLogged(m, p, (m.i32(p + 0xb8c) + 2) | 0));
    let b = A.rollBac(m, p) | 0;
    m.w32(TEMP_B, b);
    if (b > 10) {
      M = mt();
      E = m.u32(M + 0x68);
      if (m.i32(E + 8) > m.i32(E + 0x3f20) && ax(Mv.flag882(m, p))) {
        const g = m.u32(M + 0x42410);
        if (g !== 0 && m.u32(g + 0x6c) === m.u32(p + 0x6c) && m.u32(M + 0x42408) === 0) {
          if (al(FM.stateInSet(m, M)) && al(BN.nearestToBall(m, p))) return chase();
          b = m.i32(TEMP_B);
        }
      }
    }
    if (m.i32(TEMP_A) === 0 && b === 0) {
      const ball = m.u32(m.u32(p + 0x68) + 0x68);
      if (!al(A.facing(m, p, m.i32(ball + 0x30), m.i32(ball + 0x34), 0x4b, 0))) return false;
    }
    const fm = L4C.frameView(m, 0x10);   // x F, y F + 4, h F + 8, tag F + 0xc (all 0 at entry)
    const pointAt = M1 => B.pointAt(fm, m.u32(M1 + 0x68), m.i32(M1 + 0xd0), { x: F, y: F + 4, h: F + 8, tag: F + 0xc });
    const limit = () => {
      const v = (m.i32(mt() + 0x128) / 3) | 0;
      return v < 100 ? 100 : v;
    };
    M = mt();
    const g = m.u32(M + 0x42410);
    if (g !== 0 && m.u32(g + 0x6c) === m.u32(p + 0x6c) &&
        (g !== p || (m.i32(TEMP_A) > 2 && al(BN.nearestToBall(m, p))))) {
      const M2 = mt();
      if (m.u32(M2 + 0x42408) === 0 && !(m.u8(p + 0x882) & 1) && al(A.stopsPlay(m, M2, m.i32(M2 + 0x118)))) {
        const M3 = mt();
        let x, y;
        if (m.i32(M3 + 0x118) === 0x6a) {
          x = m.i32(M3 + 0x11c);
          y = m.i32(M3 + 0x120);
        } else {
          pointAt(M3);
          x = fm.i32(F);
          y = fm.i32(F + 4);
        }
        if (x < -0x1e || x > ((m.i32(p + 0x7c) + 0x1e) | 0)) return false;
        if (y < -0x1e || y > ((m.i32(p + 0x78) + 0x1e) | 0)) return false;
        const lim = limit();
        if ((Mv.distanceTo(m, p, x, y, 1) | 0) < lim || al(BN.nearestToBall(m, p))) return chase();
        return false;
      }
    }
    if (!al(A.nearFarEnd(m, p, m.i32(p + 0x4c), 300))) return false;
    if (m.i8(p + 0x9b8) >= 5) return false;
    M = mt();
    if (m.u32(M + 0x423f8) !== 0) return false;
    const side = m.i8(p + 0x74);
    const h = m.u32(M + 0x42420);
    let near = h === m.u32((M + 4 * (0x108fb - side)) >>> 0) && m.u32(M + 0x42410) === 0;
    if (!near) {
      const E2 = m.u32(M + 0x68);
      near = m.i32(E2 + 4) < m.i32(E2 + 0x3ef8) && m.i32(E2 + 0x3ef8) < m.i32(M + 0xb0) && h !== p;
    }
    if (!near) return false;
    pointAt(M);
    const lim = limit();
    if ((Mv.distanceTo(m, p, fm.i32(F), fm.i32(F + 4), 1) | 0) < lim) return chase();
    return false;
  }

  // 00957c85: a player on a marking order (008f5860 on +0x8cc) counts
  // himself on his mark +0x8de of his side; with the keep-in-play flag only
  // when the mark is within 0x28 on the player's side of him.
  function markCount(m, p, mt) {
    m.w32(p + 0xab4, 0);
    if (!al(A.actionInSet(m.i32(p + 0x8cc)))) return;
    const q = m.u32(m.u32(p + 0x70) + 0x4cc + 4 * m.i8(p + 0x8de));
    if (m.u32(mt() + 0x6c8) & 0x200) {
      if (m.u8(p + 0x5b)) {
        if (m.i32(q + 0x4c) < ((m.i32(p + 0x4c) - 0x28) | 0)) return;
      } else if (m.i32(q + 0x4c) > ((m.i32(p + 0x4c) + 0x28) | 0)) return;
    }
    const n = (m.i32(q + 0xac0) + 1) | 0;
    m.w32(q + 0xac0, n);
    if (n === 1) m.w32(q + 0xab0, p);
    m.w32(p + 0xab4, q);
  }

  const api = { hub };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayerHub = api;
})(this);
