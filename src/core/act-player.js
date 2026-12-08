// Batch 4a, sub-batches 4a-2 onwards: the player-action helpers that build
// on 4a-1 (src/core/act-common.js): which side of the goal a player is on,
// set-piece kicks taken by the MATCH (goal kick, corner, free kick
// restarts), the referee's whistle, marking reactions and pressing tests.
// Ported from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p2a.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const Q = node ? require('./query.js') : root.CMQuery;
  const Ca = node ? require('./cached.js') : root.CMCached;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const KO = node ? require('./kickout.js') : root.CMKickout;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const T = node ? require('./act-text.js') : root.CMActText;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const Pe = node ? require('./person.js') : root.CMPerson;
  const { div, i16 } = C;

  const DEBUG = 0x00ea5a8c;
  const SCRATCH_A = 0x00dbf118;      // last pressing figure (written, never read here)
  const SCRATCH_B = 0x00dbf11c;
  const ONE_OVER_480 = 0x00be8b00;
  const HALF_A = 0x00ab62b8;
  const b = v => (v ? 1 : 0);
  const abs = v => (v > 0 ? v : -v | 0);
  const match = (m, p) => m.u32(p + 0x68);
  const now = (m, p) => m.i32(match(m, p) + 0xb0);
  const endY = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);   // the end the person attacks
  const ownEndY = (m, p) => (m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78));
  const pressure = (m, p) => A.pressureField(m, p, 0x8b0, false);
  const matchDraw = (m, mt, n) => A.matchRandom(m, mt, n);

  // ---- 4a-2: small tests built on 4a-1 ----------------------------------------------

  // 00904fe0 (008ec7d0): the far-corner test (008f6e40) at the person's own position.
  const inFarCorner = (m, p) => A.farCorner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c));
  // 009050c0 (008fa820): x not in the restart box at the person's own end.
  const notInOwnEndBox = (m, p) => b(!G.inAttackedBox(m, p, m.i32(p + 0x48), ownEndY(m, p)));
  // 008f6f50 (008ec890): the same for an argument x.
  const xNotInOwnEndBox = (m, p, x) => b(!G.inAttackedBox(m, p, x, ownEndY(m, p)));
  // 00905130 (008fa890) / 008f6fd0 (008ec910), side 0: x strictly past the
  // goal centre one way (towards x > +0x80 with the direction flag, x <
  // +0x80 without); 009050f0 (008fa850) / 008f6f90 (008ec8d0), side 1: the
  // other way; and outside the own-end box.
  function besidePost(m, p, x, side) {
    const cx = m.i32(p + 0x80);
    const up = (m.u8(p + 0x5b) !== 0) === (side === 0);
    if (!(up ? x > cx : x < cx)) return 0;
    return b(!G.inAttackedBox(m, p, x, ownEndY(m, p)));
  }
  // 008d2180 (008c7c30): with the commentary on (+0x41da8), recode an event
  // in the commentary object at MATCH+0x5eec.
  function recodeEvent(m, mt, from, to) {
    if (m.u8(mt + 0x41da8) !== 0) T.recode(m, mt + 0x5eec, from, to);
  }
  // 0095d3e0 (009510b0): every squad player with +0x8a6 == 1 updates his zone.
  function updateTeamZones(m, t) {
    const end = (t + 0x4cc + 4 * m.u8(t + 0x528)) >>> 0;
    for (let a = (t + 0x4cc) >>> 0; a < end; a = (a + 4) >>> 0) {
      const p = m.u32(a);
      if (m.u8(p + 0x8a6) === 1) A.updateZone(m, p);
    }
  }
  // 008f6720 (008ec030): mark +0x8a9 and, with an entry +0x788, record
  // (its +8, a, c) in the MATCH and c in the info byte +0xc.
  function noteAction(m, p, a, c) {
    const e = m.u32(p + 0x788);
    m.w8(p + 0x8a9, 1);
    if (e === 0) return;
    A.appendRecord(m, match(m, p), m.i32(e + 8), a, c);
    m.w8(m.u32(p + 0xc60) + 0xc, c);
  }
  // 00904d70 (008fa4e0): the marking target for the restart kind
  // (MATCH+0x5ec4, through the original's byte table): kinds 1, 9, 10
  // +0xb00; kinds 3, 4 by the ball's side (+0xb08 / +0xb0c); else +0xb04.
  function restartMarkTarget(m, p) {
    const mt = match(m, p);
    switch (m.i32(mt + 0x5ec4)) {
      case 1: case 9: case 10:
        return m.u32(p + 0xb00);
      case 3: case 4:
        return A.wideAttacking(m, p, m.i32(mt + 0x6e0)) ? m.u32(p + 0xb08) : m.u32(p + 0xb0c);
      default:
        return m.u32(p + 0xb04);
    }
  }
  // 008eb3f0 (008e0b20): of two commentary events (records), the second's
  // code, or 0x6bb1 when the first weighs more, or 0 on two weight-10 ties;
  // an unknown +0xe/+0xf in the second is taken from the first.
  function mergeEvents(m, a, c) {
    const wa = T.codeClass(m, a), wc = T.codeClass(m, c);
    if (wa > wc) return 0x6bb1;
    if (wa === wc && wa === 10) return 0;
    if (m.u8(c + 0xe) === 0xff) {
      m.w8(c + 0xe, m.u8(a + 0xe));
      m.w8(c + 0xf, m.u8(a + 0xf));
    }
    return i16(m.u16(c));
  }
  // 008f70b0 (008ec9f0): (x, y) a crossing position: not in the own-end
  // box and within 300 of the far end, or in the far box (008f6bf0) wider
  // than deep by 40 and outside the goal box (008f6c90).
  function crossingPoint(m, p, x, y) {
    if (!G.inAttackedBox(m, p, x, ownEndY(m, p))) {
      if (m.u32(match(m, p) + 0x5ebc) === m.u32(p + 0x6c)) {
        if (y > (m.i32(p + 0x78) - 0x12c) | 0) return 1;
      } else if (y < 0x12c) return 1;
    }
    if (!A.farBox(m, p, x, y, 0xb4, 0xdc)) return 0;
    const dx = abs((x - m.i32(p + 0x80)) | 0);
    m.w32(DEBUG, (x - m.i32(p + 0x80)) | 0);
    const dy = (y - endY(m, p)) | 0;
    m.w32(DEBUG, dy);
    if (!(dx > ((abs(dy) + 0x28) | 0))) return 0;
    return b(!A.farBox(m, p, x, y, 0x3c, 100));
  }
  // 008c9860 (008bf930): with a logged MATCH draw below the byte n, record a
  // relationship (bytes a, c, the draw, e; d; kind 3; the person's id +0xc).
  function maybeRelate(m, p, a, c, n, d, e) {
    const mt = match(m, p);
    const r = matchDraw(m, mt, C.i8(n));
    if ((r & 0xff) === 0) return;
    A.addRelationshipValues(m, mt, [a & 0xff, c & 0xff, r & 0xff, e & 0xff], d, 3, m.u32(p + 0xc));
  }
  // 008c6d20 (008bce60) MATCH_REFEREE: note a foul by q (player, kind,
  // tick, ...) unless an earlier, worse one from the other team is still
  // pending or play may not stop.
  function noteFoul(m, r, q, a, c, kind, d, e, sev, card, f) {
    const mt = match(m, r);
    const cur = m.u32(r + 0x88);
    if (m.u16(mt + 6) >= 0xca && cur !== 0 && m.u32(cur + 0x6c) !== m.u32(q + 0x6c)) {
      if (!A.restartPending(m, mt, 1) && m.i32(r + 0x98) >= sev && (card & 0xff) !== 7 && (card & 0xff) !== 10) return 0;
    }
    if (m.u32(r + 0x88) !== 0 && r === m.u32(match(m, r) + 0x78) && m.i32(r + 0x90) !== 0x200) {
      if (!A.restartPending(m, match(m, r), 1)) return 0;
    }
    m.w32(r + 0x94, d);
    m.w32(r + 0x90, kind);
    m.w32(r + 0xa4, a);
    m.w32(r + 0x88, q);
    m.w32(r + 0x8c, e);
    m.w32(r + 0x98, sev);
    m.w32(r + 0xa8, c);
    m.w8(r + 0xac, card);
    m.w32(r + 0x9c, m.i32(match(m, r) + 0xb0));
    m.w8(r + 0xad, f);
    return 1;
  }
  // 00900270 (008f5ac0): does the player press (close down) now: draws
  // against the manager's pressing (+0x8a0, +0x894, +0x891) and the
  // closing-down distance (008fc210).
  function pressesNow(m, p) {
    const team = () => m.u32(p + 0x6c);
    const mgr = () => m.u32(team() + 0x444);
    const r = R.randLogged(m, p, (0x1e - m.i32(mgr() + 0x8a0)) | 0);
    if (m.i32(team() + 0x584) > r || m.u8(mgr() + 0x890) !== 0) return 0;
    if (Ca.teamCompare(m, team(), 0, false) && m.i32(mgr() + 0x884) > 10 && (A.minutesLeft(m, match(m, p), 0) & 0xff) < 0xf) return 0;
    const f = m.u16(p + 0x882);
    if ((f & 0x38) !== 0 && (f & 0x700) !== 0 && !Ca.teamCompare(m, team(), 0, false)) {
      const lim = (m.u32(p + 0xc6c) & 0x20) ? 0xc : 6;
      if (((A.closingDistance(m, p) + m.i32(mgr() + 0x8a0)) | 0) < lim) return 1;
    }
    let v = R.randLogged(m, p, (m.i32(p + 0xbbc) + 2) | 0);
    v = (v - m.i32(mgr() + 0x8a0)) | 0;
    v = (v + m.i32(mgr() + 0x894)) | 0;
    m.w32(SCRATCH_A, v);
    if (v > A.closingDistance(m, p)) return 1;
    return m.u8(mgr() + 0x891);
  }
  // 008f7a00 (008ed340): the keeper kicks the ball out of his hands: the
  // ball leaves him (no holder), heading bisected between his facing and
  // the target (+0x8bc, +0x8c0) and spread by a few degrees, a kick of
  // speed +0x54 + 100 over a drawn number of steps; he becomes the marked
  // player with action 0xcf.
  function punt(m, p) {
    A.setCoordsToBallPlayer(m, m.u32(match(m, p) + 0x68), 0, 0);
    A.clearHolder(m, match(m, p));
    m.w32(match(m, p) + 0x42420, p);
    const hd = Mv.headingTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0));
    const mid = Q.bisect(m, m.u16(p + 0x50), hd, 0);
    let h = i16(mid + R.randRangeLogged(m, p, -10, 10));
    if (h < 0) h = i16(h + 0x168);
    else if (h > 0x167) h = i16(h - 0x168);
    const speed = (m.i32(p + 0x54) + 100) | 0;
    const tx = (KO.offsetX(m, h, div(speed, (R.randLogged(m, p, 10) + 0x14) | 0)) + m.i32(p + 0x48)) | 0;
    const ty = (KO.offsetY(m, h, div(speed, (R.randLogged(m, p, 10) + 0x14) | 0)) + m.i32(p + 0x4c)) | 0;
    B.plotPath(m, m.u32(match(m, p) + 0x68), tx, ty, 0, speed, -1, 0, 0xcf, 0, -1, 0, -1);
    A.setMarked(m, match(m, p), p, -1);
    m.w32(p + 0x8cc, 0xcf);
  }
  // 00909760 (008fec00): after a tackle-like action, each opponent who is
  // not too tired (+0x64 <= 96) and in the player's view may be stunned
  // (+0x9c8 a few ticks ahead) by a draw built from the player's +0xbd0,
  // +0xbec, +0xba0 / +0x818, his heading difference and the opponent's
  // +0x64; each hit changes the player's morale by MATCH+0xa0e3c. The first
  // opponent over 96 ends the loop.
  function stunOpponents(m, p) {
    const a = (R.randLogged(m, p, (m.i32(p + 0xbd0) + 2) | 0) + 1) | 0;
    const c = (R.randLogged(m, p, (m.i32(p + 0xbec) + 2) | 0) + 1) | 0;
    const ac = Math.imul(c, a);
    let v = (m.i8(p + 0x818) + m.i32(p + 0xba0) - 8) | 0;
    if (v <= 0) v = 0;
    const d = (R.randLogged(m, p, v) + 1) | 0;
    let lim = div(Math.imul(d, ac), 30);
    if (lim > 0x96) lim = (R.randLogged(m, p, (lim - 0x96) | 0) + 0x96) | 0;
    const team = m.u32(p + 0x70);
    const end = (team + 0x534 + 4 * m.i32(team + 0x568)) >>> 0;
    for (let q0 = (team + 0x534) >>> 0; q0 < end; q0 = (q0 + 4) >>> 0) {
      const q = m.u32(q0);
      if (m.i32(q + 0x64) > 0x60) return;
      if (!A.facing(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), (m.u16(p + 0xbec) + 0x3c) & 0xffff, 0)) continue;
      const hd = Mv.headingTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c));
      let e = (div(i16(B.headingDifference(m, m.u16(p + 0x58), hd)), 2) + m.i32(q + 0x64)) | 0;
      if (m.u8(q + 0x882) & 1) {
        const up = (e + 0x3c) | 0;
        e = up > ((e + e) | 0) ? up : (e + e) | 0;
      }
      const r1 = R.randLogged(m, p, (m.i32(p + 0xb8c) + 2) | 0);
      const x = R.randLogged(m, p, (e + Math.imul(r1, 10)) | 0);
      if (x < R.randLogged(m, p, lim)) {
        m.w32(q + 0x9c8, (R.randLogged(m, p, 8) + now(m, p)) | 0);
        m.w8(q + 0x9cc, 0);
        A.moraleChange(m, p, m.i32(match(m, p) + 0xa0e3c));
      }
    }
  }
  // 00908a50 (008fdf00): the opponent the player should watch (+0xac4,
  // worked out once per tick, flag +0xaa0): the ball holder, else the
  // marked player when he is still a threat, else (with MATCH+0x1f5) the
  // other team's first player or MATCH+0x42424.
  function watchTarget(m, p) {
    const old = m.u32(p + 0xac4);
    if (m.u8(p + 0xaa0) !== 0) return old;
    const mt = match(m, p);
    const h = m.u32(mt + 0x423f8);
    m.w32(p + 0xac4, h);
    if (h === 0) {
      const q = m.u32(mt + 0x42408);
      if (q !== 0) {
        let take = false;
        if (m.u16(mt + 6) >= 0xdb && old === q) take = true;
        else if (m.u8(q + 0x8a6) !== 1) m.w32(p + 0xac4, 0);
        else if (A.winningBall(m, q) || m.i32(q + 0x8f4) === 0xcf || m.i32(q + 0x64) <= 0x1e) take = true;
        else {
          let lim;
          if (A.nearFarEnd(m, q, m.i32(q + 0x4c), 300)) lim = 200;
          else if (m.u32(p + 0xaac) === q) lim = 200;
          else if (m.u8(q + 0x9c0) !== 0) lim = 200;
          else if (A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2)) {
            const mk = m.u32(mt + 0x42408);
            const dy = (m.i32(mk + 0x4c) - endY(m, mk)) | 0;
            m.w32(DEBUG, dy);
            lim = (0x12c - div(abs(dy), 3)) | 0;
          } else lim = 100;
          const mt2 = match(m, p);
          const mk = m.u32(mt2 + 0x42408);
          if (!(m.i32(mk + 0x64) > lim)) {
            if (A.pastOf84(m, mk, m.i32(mk + 0x4c)) || mk === m.u32(m.u32(mk + 0x6c) + 0x530)) {
              if (m.i32(mt2 + 0x1ec) > -1) m.w32(p + 0xac4, mk);
            }
          }
        }
        if (take) m.w32(p + 0xac4, q);
      } else if (m.u8(mt + 0x1f5) !== 0) {
        const t = A.teamList(m, m.u32(p + 0x70), 0);
        m.w32(p + 0xac4, t);
        if (m.i32(t + 0x64) > 0x50) m.w32(p + 0xac4, 0);
      } else {
        m.w32(p + 0xac4, m.u32(mt + 0x42424));
      }
    }
    const w = m.u32(p + 0xac4);
    if (w !== 0 && m.u8(w + 0x8a6) !== 1) m.w32(p + 0xac4, 0);
    m.w8(p + 0xaa0, 1);
    return m.u32(p + 0xac4);
  }
  // 008d3da0 (008c96e0) MATCH: the minute shown for tick t (or +0x6b4),
  // kept within the current period (first half 1..45, second 46..90, extra
  // time 91..105 / 106..120 by +0x38, the minute of the kick-off byte
  // +0x4277c when the flags say so).
  function periodMinute(m, mt, t) {
    const fixed = m.u8(mt + 8);
    let v;
    if (fixed !== 0) v = m.i32(mt + 0x6b4);
    else v = Mv.ftol(t * A.f64(m, mt + 0xa0f48) * A.f64(m, ONE_OVER_480) + A.f64(m, HALF_A));
    const f = m.u32(mt + 0x6c8);
    const clamp = (lo, hi) => (v < lo ? lo : (v > hi ? hi : v)) & 0xff;
    if (f & 0x8000008) return m.u8(mt + 0x4277c);
    const extra = f & 0x20;
    if (!extra && (f & 0x40)) return clamp(1, 0x2d);
    if (!extra && (f & 0x80)) {
      if (fixed === 0 && A.restartCode(m, mt) === 1) return 0x2d;
      return clamp(0x2e, 0x5a);
    }
    const g = m.i32(mt + 0x38);
    const low = g & 0xff;
    if ((g & 0x81) !== 0 && extra && (f & 0x40)) {
      if (m.u8(mt + 8) === 0 && A.restartCode(m, mt) === 4) return 0x5a;
      if (low & 0x80) return clamp(0x5b, 0x5f);
      return clamp(0x5b, 0x69);
    }
    if ((g & 0x81) === 0) return 0x5a;
    if (m.u8(mt + 8) === 0 && A.restartCode(m, mt) === 4) return (low & 0x80) ? 0x5f : 0x69;
    if (low & 0x80) return clamp(0x60, 0x64);
    return clamp(0x6a, 0x78);
  }
  // 008fbf20 (008f1770): the commentary code for a foul of `kind` (with a
  // MATCH draw deciding whether a known foul is named; *out set when it
  // is), else the code for the restart `kind0`.
  const FOUL_CODE = { 0x1f5: 0x20fe, 0x1f6: 0x20ff, 0x1f7: 0x2100, 0x1f8: 0x20fd, 0x1f9: 0x2106, 0x201: 0x2107,
    0x2be: 0x2103, 0x324: 0x2104, 0x326: 0x2102, 0x384: 0x2101, 0x385: 0x2105 };
  const RESTART_CODE = { 0x1f5: 0x1feb, 0x1f6: 0x1fec, 0x1f7: 0x1fed, 0x1f8: 0x1fea, 0x1f9: 0x1ff3, 0x1fa: 0x20e5,
    0x1fb: 0x20e1, 0x1fc: 0x20e3, 0x1fd: 0x20e4, 0x1fe: 0x20e2, 0x1ff: 0x210b, 0x201: 0x1ff4 };
  function foulCode(m, p, kind0, kind, out) {
    const named = R.randLogged(m, p, 2) > 0;
    if (!A.knownFoul(kind) || named) {
      const c = FOUL_CODE[kind | 0];
      if (c !== undefined) { m.w8(out, 1); return c; }
    }
    const c = RESTART_CODE[kind0 | 0];
    return c !== undefined ? c : 0x1fe9;
  }

  // ---- 4a-2: restarts kicked by the MATCH ----------------------------------------------

  // The common end of the MATCH's restart kicks: the taker's info counters
  // (+0x12 / +0x11, and +0x13 / +0x12 when the ball was moving) go down once
  // when the restart spot is far from +0x1a4/+0x1a8 (half of +0x1b0); then
  // +0x1d8 is set.
  function countRestart(m, mt, moving, cond) {
    const q = () => m.u32(mt + 0x42414);
    if (cond()) {
      m.w8(m.u32(q() + 0xc60) + 0x12, m.u8(m.u32(q() + 0xc60) + 0x12) - 1);
      m.w8(m.u32(q() + 0xc64) + 0x11, m.u8(m.u32(q() + 0xc64) + 0x11) - 1);
      if (moving) {
        m.w8(m.u32(q() + 0xc60) + 0x13, m.u8(m.u32(q() + 0xc60) + 0x13) - 1);
        m.w8(m.u32(q() + 0xc64) + 0x12, m.u8(m.u32(q() + 0xc64) + 0x12) - 1);
      }
    }
    m.w8(mt + 0x1d8, 1);
  }
  function resetForKick(m, mt) {
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
  }
  function dropHolder(m, mt) {
    if (m.u32(mt + 0x423f8) === 0) return;
    B.placeAt(m, m.u32(mt + 0x68), m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
    A.clearHolder(m, mt);
  }
  // 008d1060 (008c6b10) MATCH: a long kick from the restart spot (+0x6d0..)
  // up the pitch for `taker`, its strength from +0x6dc and `power`.
  function longRestart(m, mt, taker, power, check) {
    const base = Math.imul((div(m.i32(mt + 0x6dc), 100) + div(power, 5) + 5) | 0, 10);
    const ball = m.u32(mt + 0x68);
    const moving = m.u32(ball + 0x3ef0) !== 0;
    resetForKick(m, mt);
    m.w32(mt + 0x42420, taker);
    dropHolder(m, mt);
    const pace = (R.randomBelow(m, mt + R.MATCH_RANDOM, 4) - 2) | 0;
    A.logged(m, mt, pace);
    let ty, lim;
    if (m.u8(taker + 0x5b) !== 0) { ty = 0; lim = 0xb4; } else { ty = (m.i32(m.u32(mt + 0x7c) + 8) - 1) | 0; lim = 0x10e; }
    const q = matchDraw(m, mt, div(base, 5));
    const tz = (m.i32(mt + 0x6d8) + q) | 0;
    let speed = div(m.i32(mt + 0x6dc), 2);
    if (speed < 0x78) speed = 0x78;
    const bl = m.u32(mt + 0x68);
    const tx = m.i16(bl + 0x3eec) > lim ? (m.i32(taker + 0x48) - base) | 0 : (m.i32(taker + 0x48) + base) | 0;
    B.plotPath(m, bl, tx, ty, tz, speed, 6, pace, 0x96, 0, -1, 0, 0);
    if ((check & 0xff) !== 0 && Mv.distanceTo(m, taker, tx, ty, 1) < 0x32) A.setMarked(m, mt, taker, -1);
    if (m.u32(mt + 0x42414) === 0 || m.u32(m.u32(mt + 0x68) + 0x3ef0) !== 0 || m.u8(mt + 0x1d8) !== 0) return;
    countRestart(m, mt, moving, () => K.length((m.i32(mt + 0x1a4) - m.i32(mt + 0x6d0)) | 0,
      (m.i32(mt + 0x1a8) - m.i32(mt + 0x6d4)) | 0) > div(m.i32(mt + 0x1b0), 2));
  }
  // The restart kick's flight bookkeeping after plot_kick (+0xf0 / +0xf4).
  function afterKick(m, mt) {
    const ball = m.u32(mt + 0x68);
    if (m.u32(ball + 0x3efc) !== 0 || m.u32(ball + 0x3f00) !== 0) {
      m.w32(mt + 0xf4, m.u32(ball + 0x3ef8));
      m.w32(mt + 0xf0, m.i32(mt + 0xb0));
      return 'flight';
    }
    return m.u32(ball + 0x3ef0) !== 0 ? 'moving' : 'still';
  }
  // 008d0ca0 (008c6750) MATCH: a short restart (drop-ball like) around the
  // spot, the taker (if given) becoming +0x42420.
  function shortRestart(m, mt, taker, check) {
    const s = Math.imul((div(m.i32(mt + 0x6dc), 100) + 5) | 0, 10);
    const moving = m.u32(m.u32(mt + 0x68) + 0x3ef0) !== 0;
    const prev = m.u32(mt + 0x42420);
    resetForKick(m, mt);
    dropHolder(m, mt);
    if (taker !== 0) m.w32(mt + 0x42420, taker);
    const third = div(s, 3), neg = div(s, -3);
    const lo = third < neg ? third : neg, hi = third < neg ? neg : third;
    const dx = (R.randomBelow(m, mt + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    A.logged(m, mt, dx);
    const tx = (m.i32(mt + 0x6d0) + dx) | 0;
    const dy = (R.randomBelow(m, mt + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    A.logged(m, mt, dy);
    const ty = (m.i32(mt + 0x6d4) + dy) | 0;
    const tz = (m.i32(mt + 0x6d8) + matchDraw(m, mt, div((s + s) | 0, 90))) | 0;
    const vz = matchDraw(m, mt, 6);
    let speed = div(m.i32(mt + 0x6dc), 2);
    if (speed <= 0x1e) speed = 0x1e;
    const pace = (R.randomBelow(m, mt + R.MATCH_RANDOM, 4) - 2) | 0;
    A.logged(m, mt, pace);
    B.plotPath(m, m.u32(mt + 0x68), tx, ty, tz, speed, vz, pace, 0x96, 0, -1, 0, -1);
    const st = afterKick(m, mt);
    if (st === 'moving') {
      const q = m.u32(mt + 0x42414);
      if (q === 0) m.w32(mt + 0xf0, m.i32(mt + 0xb0));
      else if (taker !== 0 && prev !== q) {
        m.w32(mt + 0x42418, taker);
        m.w32(mt + 0xf0, m.i32(mt + 0xb0));
      }
    }
    if ((check & 0xff) !== 0 && taker !== 0 && Mv.distanceTo(m, taker, tx, ty, 1) < 0x32) A.setMarked(m, mt, taker, -1);
    const q = m.u32(mt + 0x42414);
    if (q !== 0 && prev === q && taker !== 0 && m.u32(m.u32(mt + 0x78) + 0x88) === 0 &&
        m.u32(m.u32(mt + 0x68) + 0x3ef0) === 0 && m.u8(mt + 0x1d8) === 0) {
      countRestart(m, mt, moving, () => B.distanceBetween(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x1a4),
        m.i32(mt + 0x1a8)) > div(m.i32(mt + 0x1b0), 2) || m.u32(taker + 0x6c) === m.u32(m.u32(mt + 0x42414) + 0x6c));
    }
    const ball = m.u32(mt + 0x68);
    if (Q.ballInBox(m, ball, m.u32(mt + 0x88), false) || Q.ballInBox(m, m.u32(mt + 0x68), m.u32(mt + 0x8c), false)) {
      m.w8(mt + 0x1f5, 1);
    }
  }
  // 008d4680 (008c9fc0) MATCH: a goal kick by `taker` from the spot: aimed
  // up the pitch (the side by his direction flag), speed 200..400.
  function goalKick(m, mt, taker, check) {
    const s = Math.imul((div(m.i32(mt + 0x6dc), 100) + 5) | 0, 10);
    const moving = m.u32(m.u32(mt + 0x68) + 0x3ef0) !== 0;
    resetForKick(m, mt);
    m.w32(mt + 0x42420, taker);
    m.w32(mt + 0x42410, 0);
    dropHolder(m, mt);
    const pace = (R.randomBelow(m, mt + R.MATCH_RANDOM, 4) - 2) | 0;
    A.logged(m, mt, pace);
    let speed = (A.randBetween(m, mt, -100, 100) + m.i32(mt + 0x6dc)) | 0;
    speed = speed < 200 ? 200 : (speed > 400 ? 400 : speed);
    const third = div(s, 3), neg = div(s, -3);
    const lo = third < neg ? third : neg, hi = third < neg ? neg : third;
    const dx = (R.randomBelow(m, mt + R.MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    A.logged(m, mt, dx);
    const tx = (m.i32(mt + 0x6d0) + dx) | 0;
    const dy = matchDraw(m, mt, s);
    const ty = m.u8(taker + 0x5b) !== 0
      ? (div(s, 2) + dy + m.i32(mt + 0x6d4)) | 0
      : (m.i32(mt + 0x6d4) - dy - s) | 0;
    const dz = matchDraw(m, mt, div((s + s) | 0, 30));
    B.plotPath(m, m.u32(mt + 0x68), tx, ty, (m.i32(mt + 0x6d8) + dz) | 0, speed, 6, pace, 0x325, 0, -1, 0, -1);
    const st = afterKick(m, mt);
    if (st === 'moving' && m.u32(mt + 0x42414) === 0) m.w32(mt + 0xf0, m.i32(mt + 0xb0));
    if ((check & 0xff) !== 0 && Mv.distanceTo(m, taker, tx, ty, 1) < 0x32) A.setMarked(m, mt, taker, -1);
    if (m.u32(mt + 0x42414) !== 0 && m.u32(m.u32(mt + 0x68) + 0x3ef0) === 0 && m.u8(mt + 0x1d8) === 0) {
      countRestart(m, mt, moving, () => K.length((m.i32(mt + 0x1a4) - m.i32(mt + 0x6d0)) | 0,
        (m.i32(mt + 0x1a8) - m.i32(mt + 0x6d4)) | 0) > div(m.i32(mt + 0x1b0), 2));
    }
    if (B.nearGoal(m, m.u32(mt + 0x68), m.u32(mt + 0x88), tx, ty, false) ||
        B.nearGoal(m, m.u32(mt + 0x68), m.u32(mt + 0x8c), tx, ty, false)) m.w8(mt + 0x1f5, 1);
  }

  // ---- 4a-2: pressing and closing down -------------------------------------------------

  // 009093f0 (008fe890): can the player get to the ball's landing point
  // (the restart spot drifted by the kick's spin `heading` over `dist`
  // ticks): 2 when an opponent (not `skip`) gets there first, 1 when the
  // point is off the pitch, else 0.
  function reachLanding(m, p, heading, skip, alone, dist) {
    const r = R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0);
    let base;
    if (m.u8(p + 0x882) & 1) base = Math.imul((div(r, 3) + 0x14) | 0, 10);
    else base = (200 - div(Math.imul((div(m.i32(p + 0xbec), 2) + m.i32(p + 0x348)) | 0, 5), 2)) | 0;
    let lim = base, cur = base;
    let hd = heading;
    if (i16(heading) === -1) hd = (heading & 0xffff0000) | m.u16(p + 0x50);
    else {
      cur = (cur + div(i16(B.headingDifference(m, heading, m.u16(p + 0x50))), 2)) | 0;
      lim = cur;
    }
    if (dist > 0x3c) {
      cur = (div(Math.imul(cur, dist), 60) + div((dist - 0x3c) | 0, 2)) | 0;
      lim = cur;
    }
    const steps = div(dist << 4, 10);
    const keep = cur;
    const mt = match(m, p);
    const tx = (B.spinDriftX(m, hd, steps) + m.i32(mt + 0x6d0)) | 0;
    const ty = (B.spinDriftY(m, hd, steps) + m.i32(match(m, p) + 0x6d4)) | 0;
    if ((alone & 0xff) !== 0 && m.u8(p + 0x9c0) === 0) lim = div(m.u8(p + 0x9c1) !== 0 ? (cur + cur) | 0 : cur, 3);
    const team = m.u32(p + 0x70);
    const end = (team + 0x534 + 4 * m.i32(team + 0x568)) >>> 0;
    for (let q0 = (team + 0x534) >>> 0; q0 < end; q0 = (q0 + 4) >>> 0) {
      const q = m.u32(q0);
      if (q === skip) continue;
      if (m.i32(q + 0x64) > ((keep + 0x1e) | 0)) break;
      const t = m.i32(match(m, q) + 0xb0);
      let late = 0;
      if (m.i32(q + 0x9c8) > ((t + 1) | 0) && m.u8(q + 0x9cc) === 0) {
        late = (m.i32(q + 0x9c8) - t - 1) | 0;
        if (late > 8) continue;
      }
      const lateCost = Math.imul(Math.imul(late, late), 10);
      const h1 = Mv.headingTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c));
      const d1w = B.headingDifference(m, hd, h1);
      const d1 = i16(d1w);
      const my = (div(m.i32(p + 0x4c), 2) + div(ty, 2)) | 0;
      const mx = (div(tx, 2) + div(m.i32(p + 0x48), 2)) | 0;
      const h2 = Mv.headingTo(m, q, mx, my);
      const d2 = i16(B.headingDifference(m, m.u16(q + 0x50), h2));
      const turn = i16(div(i16(Math.imul(div(d2, 2), 0x3c)), i16(dist)));
      const cost = div((turn + d1) | 0, 2);
      let edge;
      if ((m.u8(p + 0x882) & 1) || G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c))) edge = (r + 0x14) | 0;
      else edge = 0;
      if (d1 >= ((edge + 0x28) | 0)) {
        const a = i16(d1w) > 0x4b ? 0x4b : d1;
        if (((m.i32(q + 0x64) + d1) | 0) > (((edge + edge) | 0) - a + 0xc3 | 0)) continue;
      }
      const need = (m.u8(q + 0x882) & 1) ? (keep + 0x258) | 0 : lim;
      m.w32(SCRATCH_B, need);
      let k = (0x4b - div(m.i32(p + 0xbec), 2) - m.i32(p + 0x348)) | 0;
      if (k <= 0x19) k = 0x19;
      if (!(((div(Math.imul(cost, cost), k) + lateCost + m.i32(q + 0x64)) | 0) > need)) return 2;
    }
    if (tx < 0 || tx > m.i32(p + 0x7c) || ty < 0 || ty > m.i32(p + 0x78)) return 1;
    return 0;
  }
  // 00908670 (008fdb70): should the player close down now (play on, not
  // under too little pressure, not too far from goal ...): the pressing
  // decision from the pressure (+0x8b0) against limits by position, the
  // engine version and his attributes.
  function closesDown(m, p, carefully) {
    const mt = match(m, p);
    let near = false;
    if (m.u16(mt + 6) >= 0xd3) {
      const d = (m.i32(p + 0x4c) - m.i32(m.u32(p + 0x6c) + 0x578)) | 0;
      m.w32(DEBUG, d);
      near = abs(d) < 0x64;
    }
    if (A.restartPending(m, match(m, p), 1)) return 0;
    const x = () => m.i32(p + 0x48), y = () => m.i32(p + 0x4c);
    if ((carefully & 0xff) !== 0 && (m.u8(p + 0x882) & 1) === 0 && !G.inAttackedBox(m, p, x(), y()) &&
        !A.farCorner(m, p, x(), y()) && pressure(m, p) <= 10) return 0;
    const ver = () => m.u16(match(m, p) + 6);
    const byGoal = old => {
      const g = A.toGoal(m, p, true);
      const lim = old ? (0x1c2 - Math.imul(m.i32(p + 0xba0), m.i32(p + 0xbd0))) | 0
        : (0x1c2 - m.i32(p + 0xba0) - m.i32(p + 0xbd0)) | 0;
      if (!(g < lim)) return false;
      const e = pressure(m, p);
      const q = div(m.i32(p + 0xbd0), A.nearOwnEnd(m, p, y(), 300) ? 3 : 2);
      return e > q;
    };
    if (ver() < 0xd4 && byGoal(true)) return 1;
    if (ver() >= 0xd4 && byGoal(false)) return 1;
    if (m.u8(p + 0x882) & 1) {
      if (pressure(m, p) !== 0 && !A.nearFarEnd(m, p, y(), 300)) return 1;
    }
    if (ver() >= 0xdd && A.teamList(m, m.u32(p + 0x70), 0) !== 0) {
      const e = pressure(m, p);
      if (e !== 0) {
        const lim = e > 0x1e ? e : 0x1e;
        if (m.i32(A.teamList(m, m.u32(p + 0x70), 0) + 0x64) > lim && m.i32(p + 0xbd0) > 10) return 0;
      }
    }
    const f = m.u16(p + 0x882);
    if ((f & 2) || (f & 4) || near) {
      const half = div(m.i32(p + 0xbd0), 2);
      const top = half < 10 ? 10 : half;
      const tight = ((f & 2) || (f & 4)) && (f & 0x700);
      const v = tight ? 5 : 0x14;
      const lim = v >= top ? top : v;
      if (pressure(m, p) > lim) {
        if (!A.nearFarEnd(m, p, y(), 0x1c2)) return 1;
        if (near) return 1;
        if (ver() >= 0xd3 && !A.nearFarEnd(m, p, y(), 300)) return 1;
      }
    }
    const team = m.u32(p + 0x6c);
    let toA;
    const yy = y();
    if (m.u32(match(m, p) + 0x5ebc) === team ? yy < 0x12c : yy > (m.i32(p + 0x78) - 0x12c) | 0) toA = true;
    else {
      toA = false;
      if (m.u16(p + 0x882) & 6) {
        const d = (yy - m.i32(team + 0x578)) | 0;
        m.w32(DEBUG, d);
        if (abs(d) < 0x3c) toA = true;
      }
      if (!toA && p === m.u32(m.u32(p + 0x6c) + 0x52c)) toA = true;
    }
    if (toA) {
      const t = m.u32(p + 0x6c);
      const calm = m.u8(t + 0x570) === 0 && (m.u8(p + 0x882) & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0 &&
        m.u8(p + 0xb28) === 0;
      if (pressure(m, p) > (calm ? 0 : 5)) return 1;
    }
    if (A.nearFarEnd(m, p, y(), 0x1c2)) return 0;
    const e = pressure(m, p);
    if (!(e > (m.u16(match(m, p) + 6) < 0xd3 ? 0x32 : 0x14))) return 0;
    return A.facing(m, p, m.i32(p + 0x80), m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78), 0x5a, 0);
  }

  // ---- 4a-3 -------------------------------------------------------------------------

  // 005ac640 (005ab250): the period-minute test (008d3da0) at the MATCH's own
  // tick (+0xac).
  const periodMinuteNow = (m, mt) => periodMinute(m, mt, m.i32(mt + 0xac));

  // 008cdcc0 (008c3a30): once per tick, refresh both teams' zones.
  function refreshZones(m, mt) {
    const t = m.i32(mt + 0xb0);
    if (m.i32(mt + 0x5eb0) === t) return;
    m.w32(mt + 0x5eb0, t);
    updateTeamZones(m, m.u32(mt + 0x88));
    updateTeamZones(m, m.u32(mt + 0x8c));
  }

  // 0090aeb0 (00900350): is the person better placed than the restart spot
  // (+0x6d0, y) to reach the goal: the person's distance to the goal against
  // the spot's plus twice how far the person is ahead of y. When the person
  // already watches the target it keeps (+0xaac), only being ahead counts.
  function aheadOfSpot(m, p, y) {
    const gy = ownEndY(m, p);
    const mine = B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), m.i32(p + 0x80), gy);
    const spot = B.distanceBetween(m.i32(match(m, p) + 0x6d0), y, m.i32(p + 0x80), gy);
    const ahead = m.u8(p + 0x5b) !== 0 ? (y - m.i32(p + 0x4c)) | 0 : (m.i32(p + 0x4c) - y) | 0;
    const kept = m.u32(p + 0xaac);
    if (kept !== 0 && watchTarget(m, p) === kept) return b(ahead > 0);
    return b(mine < ((spot + Math.imul(ahead, 2)) | 0));
  }

  // 0090cbf0 (00901c70): may the person go for the ball in the attacked box
  // at (x, y): flag 1 set, inside the box, not winning the ball nor is the
  // mate it watches, play not held up, not the kicker of a set play, and no
  // own-team restart of kinds 0x6e..0x71 waiting.
  function mayAttackBox(m, p, x, y) {
    if ((m.u8(p + 0x882) & 1) === 0) return 0;
    if (!G.inAttackedBox(m, p, x, y)) return 0;
    if (A.winningBall(m, p)) return 0;
    if (Q.queryCB0(m, match(m, p))) return 0;
    if (watchTarget(m, p) !== 0) {
      const q = m.u32(p + 0xac4);
      if (q !== p && m.u32(q + 0x6c) === m.u32(p + 0x6c) && A.winningBall(m, q)) return 0;
    }
    if (m.u8(p + 0x8ae) !== 0 && m.u32(match(m, p) + 0x42420) === p) return 0;
    const mt = match(m, p);
    if (m.u32(mt + 0x42414) !== 0) return 1;
    const q = m.u32(mt + 0x42410);
    if (q === 0 || m.u32(q + 0x6c) !== m.u32(p + 0x6c)) return 1;
    const k = m.i32(mt + 0x118);
    return b(k >= 0x6e && k <= 0x71);
  }

  // 00908ce0 (008fe180): the best-placed team-mate on the pitch (+0x534 list)
  // to take a set play of the kinds in the 64-bit mask (lo, hi); the person
  // itself when none (or, with no 0x20004 kinds asked, when its flags 6 and
  // 0x700 already make it one). Scores come from the role flags (+0x882) of
  // both; the first of equal scores wins.
  function setPlayTaker(m, p, lo, hi) {
    const own = lo & 0x20004;
    if (own === 0) {   // +0x882 read only with no 0x20004 kinds asked
      const pf = m.u16(p + 0x882);
      if ((pf & 6) !== 0 && (pf & 0x700) !== 0) return p;
    }
    const t = m.u32(p + 0x6c);
    const first = t + 0x534, end = (first + Math.imul(m.i32(t + 0x568), 4)) >>> 0;
    let best = 0, top = 0;
    for (let at = first; at < end; at = (at + 4) >>> 0) {
      const q = m.u32(at);
      if (m.i32(q + 0x894) !== 0) continue;
      const f = m.u16(q + 0x882);
      if (f & 1) continue;
      if (m.u8(q + 0x8a6) !== 1) continue;
      const hit = ((m.u32(q + 0xc70) & lo) | (m.u32(q + 0xc74) & hi)) !== 0;
      let score;
      if (own !== 0 && !hit) {
        score = 0;
        const c70 = m.u32(q + 0xc70);
        const f100 = f & 0x100;
        if ((f & 0x40) && (f100 || (f & 0x600)) &&
            !((lo & 0x20000) && (c70 & 0x8000)) && !((lo & 4) && (c70 & 1))) {
          const g = m.u16(p + 0x882);
          if (g & 0x180) score = f100 ? 100 : (f & 0x200 ? 0x32 : 10);
          else if (g & 0x200) score = f100 ? 0x32 : (f & 0x200 ? 100 : 0x32);
          else score = f100 ? 10 : (f & 0x200 ? 0x32 : 100);
        }
      } else {
        if (hit && !((restartMarkTarget(m, q) | 0) > m.i32(t + 0x57c))) {
          const mt = match(m, p);
          if (q !== m.u32(mt + 0x42424)) continue;
          if (!A.nearFarEnd(m, q, m.i32(mt + 0x6e4), 0x1c2)) continue;
        }
        const g = () => m.u16(p + 0x882);   // only for a keeper or defender (f & 6)
        const mgr = () => (A.restartTarget(m, m.u32(m.u32(p + 0x6c) + 0x444)) === 1 ? 0x96 : 0x32);
        if ((f & 6) && ((f & 0x100) || (f & 0x600))) {
          const f100 = f & 0x100;
          if (g() & 0x180) score = f100 ? 100 : (f & 0x200 ? mgr() : 10);
          else if (g() & 0x200) score = f100 ? 0x32 : (f & 0x200 ? 100 : 0x32);
          else score = f100 ? 10 : (f & 0x200 ? mgr() : 100);
        } else if (f & 6) {
          if (g() & 0x180) score = f & 0x80 ? 5 : 2;
          else if (g() & 0x200) score = 2;
          else score = f & 0x800 ? 5 : 2;
        } else {
          if (!(f & 8)) continue;
          score = f & 0x700 ? 1 : 0;
        }
      }
      if (best !== 0 && score <= top) continue;
      top = score;
      best = q;
    }
    return best !== 0 ? best : p;
  }

  // 0091c940 (00911550): can the goalkeeper clear the ball from the restart
  // spot (+0x6d4): a margin built from how outnumbered the defence is
  // (6 - opponents' +0x56c - the pressing counts, never below 0, times ten),
  // the distance to the opponents' keeper (+0x52c), the person's +0x348, how
  // far the spot is ahead of it, a pressing bonus from version 0xdb and a
  // penalty for standing wide of the goal (15 or, from 0xdd, 20 wide); the
  // margin is left in the scratch global. Sets +0x9c1/+0x9c0 from the
  // clearing test (0090f190) and, when clear, +0x9c0 again from the keeper's
  // distance alone.
  function keeperClears(m, p) {
    const mt = match(m, p);
    const wide = m.u16(mt + 6) < 0xdd ? 15 : 20;
    const fwd = m.u8(p + 0x5b) !== 0;
    const ensure = () => { if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p); };
    const short = () => (6 - m.i32(m.u32(p + 0x70) + 0x56c) - m.i8(p + 0x8b9) - m.i8(p + 0x8ba)) | 0;
    ensure();
    ensure();
    let n = 0;
    if (short() >= 0) {
      ensure();
      ensure();
      n = short();
    }
    const keeperGap = () => {
      const k = m.u32(m.u32(p + 0x70) + 0x52c);
      const d = fwd ? (m.i32(match(m, p) + 0x6d4) - m.i32(k + 0x4c)) | 0 : (m.i32(k + 0x4c) - m.i32(match(m, p) + 0x6d4)) | 0;
      return d < 0 ? 0 : d;
    };
    let v = Math.imul(n, 10);
    m.w32(SCRATCH_B, v);
    v = (v + keeperGap() + Math.imul(m.i32(p + 0x348), 2)) | 0;
    m.w32(SCRATCH_B, v);
    const ahead = fwd ? (m.i32(match(m, p) + 0x6d4) - m.i32(p + 0x4c)) | 0 : (m.i32(p + 0x4c) - m.i32(match(m, p) + 0x6d4)) | 0;
    v = (v + ahead) | 0;
    m.w32(SCRATCH_B, v);
    if (m.u16(match(m, p) + 6) >= 0xdb) {
      ensure();
      let press = m.u8(p + 0x8ba) !== 0;
      if (!press) { ensure(); press = m.u8(p + 0x8b9) !== 0; }
      if (press) {
        ensure();
        let e = m.i32(p + 0x8b0);
        if (e > 0x32) {
          if (m.u8(p + 0x9bb) === 0) { Mv.pressure(m, p); e = m.i32(p + 0x8b0); }
          const x = (e - 0x32) | 0;
          let q = ((C.mulHigh(x, 0x55555555) - x) | 0) >> 1;
          q = (q + (q >>> 31)) | 0;
          v = (m.i32(SCRATCH_B) + q) | 0;
          m.w32(SCRATCH_B, v);
        }
      }
      v = m.i32(SCRATCH_B);
    }
    const cx = m.i32(p + 0x80), x = m.i32(p + 0x48), w = Math.imul(wide, 10);
    let off = null;
    if (x > ((cx + w) | 0)) off = (x - cx) | 0;
    else if (x < ((cx - w) | 0)) off = (cx - x) | 0;
    if (off !== null) {
      v = (v - div((off - w) | 0, 2)) | 0;
      m.w32(SCRATCH_B, v);
    }
    const ok = JC.clearThrough(m, p, v, 0, 0, 0);
    m.w8(p + 0x9c1, ok);
    m.w8(p + 0x9c0, ok);
    if (!ok) return;
    m.w8(p + 0x9c0, JC.clearThrough(m, p, keeperGap(), 0, 0, 0));
  }

  // ---- 4a-4 -------------------------------------------------------------------------

  // 0090f140 (009041c0): pick the set-play taker (00908ce0) for the kinds in
  // the mask and link the person to it (+0x890, the taker's +0x894); take
  // its role flags (+0x898 into +0x882) and swap in its +0x89c, keeping the
  // old +0xaa8 in +0x89c.
  function linkTaker(m, p, lo, hi) {
    m.w32(p + 0x890, setPlayTaker(m, p, lo, hi));
    m.w32(m.u32(p + 0x890) + 0x894, p);
    const q = m.u32(p + 0x890);
    const role = m.u16(q + 0x898), old = m.u32(p + 0xaa8);
    m.w16(p + 0x882, role);
    m.w32(p + 0x89c, old);
    m.w32(p + 0xaa8, m.u32(q + 0x89c));
  }

  // 0090f520 (00904460): the person's distance to the restart spot
  // (+0x6d0, +0x6d4): from the range table (008f9040) when it is a set-play
  // runner (flag 1) - unless, being held (+0x8a2) or in one of the actions
  // 0x190, 0x191, 0x19e, 0x19f, 0x1c4, it may not go into the box there -
  // else measured (at the feet when +0x6d8 is under 15).
  function spotDistance(m, p) {
    const mt = match(m, p);
    if (m.u8(p + 0x882) & 1) {
      // +0x8f4 is read only when not held by +0x8a2
      const held = m.u8(p + 0x8a2) !== 0 || [0x1c4, 0x19e, 0x19f, 0x190, 0x191].includes(m.i32(p + 0x8f4));
      if (!held || mayAttackBox(m, p, m.u32(mt + 0x6d0), m.u32(mt + 0x6d4))) {
        return A.rangeTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4));
      }
    }
    const h = m.i32(mt + 0x6d8);
    return Mv.distanceTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), (h & ~0xff) | b(h < 15));
  }

  // 008f6550 (008ebe60): walk 100, 200, 300 along the heading from the
  // person (while on the pitch) and add up the grid cells' side counts
  // (MATCH +0x749 per 12 x 18 cell, size 0x68) each time a new cell is hit.
  function cellsAhead(m, p, heading) {
    const mt = match(m, p);
    refreshZones(m, mt);
    let sum = 0, lx = -1, ly = -1;
    for (let step = 100; step < 400; step += 100) {
      const x = (B.spinDriftX(m, heading, step) + m.i32(p + 0x48)) | 0;
      const y = (B.spinDriftY(m, heading, step) + m.i32(p + 0x4c)) | 0;
      if (x < 0 || x > m.i32(p + 0x7c) || y < 0 || y > m.i32(p + 0x78)) break;
      let cx = div(x, m.i32(mt + 0x6e8));
      cx = cx < 0 ? 0 : cx > 11 ? 11 : cx;
      let cy = div(y, m.i32(mt + 0x6ec));
      cy = cy < 0 ? 0 : cy > 17 ? 17 : cy;
      if (cx === lx && cy === ly) continue;
      ly = cy;
      const at = (Math.imul((cx * 18 + cy) | 0, 0x68) - m.i8(p + 0x74)) | 0;
      sum = (sum + m.i8((mt + at + 0x749) >>> 0)) | 0;
      lx = cx;
    }
    return sum;
  }

  // 008f6010 (008eb920): count the person's side in the grid cells of the
  // attacked (or own) end: columns 3..8, rows 14..17 going forward (+0x5b)
  // or 0..3. With `out` given, count the listed players other than the
  // person (11 slots per side at cell +0x6f0) and add up their +0xbb0 into
  // *out; else take the cell counts (+0x748) less the person's own cell
  // (+0x8aa, +0x8ab).
  function sideInEnd(m, p, out) {
    const mt = match(m, p);
    refreshZones(m, mt);
    let n = 0;
    if (out !== 0) m.w32(out, 0);
    const fwd = m.u8(p + 0x5b) !== 0;
    for (let cx = 3; cx < 9; cx++) {
      for (let cy = fwd ? 14 : 0; cy < (fwd ? 18 : 4); cy++) {
        const o = (Math.imul(cx, 0x750) + Math.imul(cy, 0x68)) | 0;
        if (out !== 0) {
          const cell = (match(m, p) + o + 0x6f0) >>> 0;
          for (let i = 0; i < m.i8((cell + m.i8(p + 0x74) + 0x58) >>> 0); i++) {
            const q = m.u32((cell + 4 * ((Math.imul(m.i8(p + 0x74), 11) + i) | 0)) >>> 0);
            if (q === p) continue;
            n = (n + 1) | 0;
            m.w32(out, (m.i32(out) + m.i32(q + 0xbb0)) | 0);
          }
        } else {
          n = (n + m.i8((match(m, p) + o + m.i8(p + 0x74) + 0x748) >>> 0)) | 0;
          if (m.i8(p + 0x8aa) === cx && m.i8(p + 0x8ab) === cy) n = (n - 1) | 0;
        }
      }
    }
    return n;
  }

  // ---- 4a-5 / 4a-6 -------------------------------------------------------------------

  // 0090f700 (00904640): bring a person with a position history up to the
  // match tick (x, y, heading, +0x54, +0xb8; the history byte goes to a
  // local of the original), then, while the MATCH runs (+4): its distance
  // to the restart spot (+0x64), the pressing test (+0xb28), the closest
  // runner so far when the restart is being contested (flag 0x20000: MATCH
  // +0x98/+0x9c, skipping a held person or a ball winner whose history runs
  // ahead) and the ahead-of-spot test (+0x9ba).
  function updateRunner(m, p) {
    if (m.u32(p + 0x14) === 0) return;
    const v = Mv.positionValues(m, p, m.i32(match(m, p) + 0xb0));
    m.w32(p + 0x48, v.x);
    m.w32(p + 0x4c, v.y);
    m.w16(p + 0x50, v.h);
    m.w32(p + 0x54, v.a);
    m.w32(p + 0xb8, v.c);
    if (m.u8(match(m, p) + 4) === 0) return;
    m.w32(p + 0x64, spotDistance(m, p));
    m.w8(p + 0xb28, pressesNow(m, p));
    const mt = match(m, p);
    if ((m.u32(mt + 0x6c8) & 0x20000) === 0) return;
    const d = m.i32(p + 0x64);
    if (m.i32(mt + 0x98) > d) {
      const ahead = () => m.i32(p + 0x34) > m.i32(mt + 0xb0);
      const skip = (m.u8(p + 0x8a1) !== 0 && ahead()) || (A.winningBall(m, p) && d !== 0 && ahead());
      if (!skip) {
        m.w32(mt + 0x98, d);
        m.w32(match(m, p) + 0x9c, p);
      }
    }
    m.w8(p + 0x9ba, aheadOfSpot(m, p, m.i32(match(m, p) + 0x6d4)));
  }

  // 00911410 (009062c0): place the person (008c58d0), then update it as a
  // runner (0090f700).
  function placeRunner(m, p, x, y, heading) {
    Pe.placeAt(m, p, x, y, heading);
    updateRunner(m, p);
  }

  const api = {
    inFarCorner, notInOwnEndBox, xNotInOwnEndBox, besidePost, recodeEvent, updateTeamZones, noteAction,
    restartMarkTarget, mergeEvents, crossingPoint, maybeRelate, noteFoul, pressesNow, punt, stunOpponents,
    watchTarget, periodMinute, foulCode, longRestart, shortRestart, goalKick, reachLanding, closesDown,
    periodMinuteNow, refreshZones, aheadOfSpot, mayAttackBox, setPlayTaker, keeperClears,
    linkTaker, spotDistance, cellsAhead, sideInEnd, updateRunner, placeRunner,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMActPlayer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
