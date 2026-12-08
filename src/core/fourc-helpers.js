// Batch 4c helpers (P3-G2): the small functions only the two 4c roots
// (00928d20, 0094a690) call. Ported from cm0304.exe 4.1.5 (the target, plan
// D3) and compared with it function by function
// (tools/match-oracle/groups_p3g2.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Fields used here beyond those in act-common.js / movement.js:
//   MATCH_PLAYER +0xc40, +0xb9c, +0xbf0 attribute figures behind three rolls,
//     +0x890 / +0x894 a paired player (both ways), +0x898 his position word,
//     +0x89c the previous +0xaa8, +0xaa8 / +0xaac / +0xac4 the men he
//     marks, picks up and watches, +0x8a6 on the pitch (1), +0x8a0 a slot
//     index (signed char), +0x830 shirt slot, +0x8ba pressure result.
//   MATCH_TEAM +0x534 / +0x568 the players on the pitch, +0x62c the MATCH.
//   MATCH +0x5ec4 the restart kind (1..10), +0x423dc / +0x423e0 a pending
//     pair (cleared to 0 / -1).
//
// Two of the helpers (008f42f0, 008f4300) test the high word of the 64-bit
// instruction field +0xc68: the original returns the result in edx and
// leaves eax 0. The ports return eax (0) as the harness compares eax only;
// the edx part is exported separately for the callers.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const PT = node ? require('./position-target.js') : root.CMPositionTarget;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const P = node ? require('./person.js') : root.CMPerson;
  const Q = node ? require('./query.js') : root.CMQuery;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const K = node ? require('./cached.js') : root.CMCached, SL = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const { div, i8 } = C;

  const DEBUG = 0x00ea5a8c;          // the original's abs() scratch global
  const SCRATCH_A = 0x00dbf118;      // two scratch globals the original leaves values in
  const SCRATCH_B = 0x00dbf11c;
  const LOCALS = 0xfffff380;         // stack locals handed to callees (see withLocals)

  // The original passes the addresses of two stack locals to a callee that
  // fills them. The port maps them at fixed addresses outside the match
  // memory, in a view of memory, so none of their bytes reach the heap.
  function withLocals(m, at, n) {
    const cells = new Int32Array(n);
    const slot = a => {
      const o = ((a >>> 0) - at) >>> 0;
      return o < 4 * n && (o & 3) === 0 ? o >> 2 : -1;
    };
    const mm = Object.create(m);
    mm.w32 = (a, v) => { const k = slot(a); if (k < 0) m.w32(a, v); else cells[k] = v | 0; };
    mm.i32 = a => { const k = slot(a); return k < 0 ? m.i32(a) : cells[k]; };
    mm.u32 = a => { const k = slot(a); return k < 0 ? m.u32(a) : cells[k] >>> 0; };
    return mm;
  }

  const match = (m, p) => m.u32(p + 0x68);
  // The person's team kicks towards y = 0 this half (MATCH+0x5ebc).
  const own = (m, p) => m.u32(match(m, p) + 0x5ebc) === m.u32(p + 0x6c);
  const b = v => (v ? 1 : 0);

  // -- flag tests -------------------------------------------------------------

  // 008f42f0 (008e9c30) / 008f4300 (008e9c40): bit 3 / bit 5 of +0xc6c, the
  // high word of the 64-bit instruction field (edx of the result).
  const c6cBit = (m, p, bit) => m.u32(p + 0xc6c) & bit;
  // 008f4350 (008e9c90): bit 17 of +0xc68 (eax; edx 0).
  const c68Bit20000 = (m, p) => m.u32(p + 0xc68) & 0x20000;
  // 008f3f30 (008e9870): bit 7 of +0x882.
  const flag882Bit80 = (m, p) => m.u8(p + 0x882) & 0x80;
  // 008cd620 (008c33a0) / 008f3f40 (008e9880): bits of the word +0x882.
  const flag882Mask = (m, p, mask) => m.u16(p + 0x882) & mask;
  // 00901b10 (008f7360): a wide position (bits 1-2) without a line (bits 8-10).
  function wideNoLine(m, p) {
    const f = m.u16(p + 0x882);
    return b((f & 6) !== 0 && (f & 0x700) === 0);
  }
  // 008f3e10 (008e9750): wide, with a line, and one of `mask`'s bits (a
  // 16-bit test).
  function wideLineMask(m, p, mask) {
    const f = m.u16(p + 0x882);
    return b((f & 6) !== 0 && (f & 0x700) !== 0 && ((f & mask) & 0xffff) !== 0);
  }

  // -- rolls ------------------------------------------------------------------

  // 008f40f0 (008e9a30): rand below +0xc40; 008cd680 (008c3400): below
  // +0xb9c + 2; 008f4050 (008e9990): below +0xbf0 + 2.
  const rollField = (m, p, off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);

  // -- small state helpers ----------------------------------------------------

  // 008cd9a0 (008c3710): clear the MATCH's pending pair.
  function clearPair(m, mt) {
    m.w32(mt + 0x423e0, -1);
    m.w32(mt + 0x423dc, 0);
  }

  // 008cd710 (008c3490): of a MATCH_TEAM, the sum of three signed bytes, +0x4ac, +4 and the
  // argument's low byte.
  const byteSum = (m, o, v) => (i8(m.u8(o + 0x4ac)) + i8(m.u8(o + 4)) + i8(v & 0xff)) | 0;

  // 00907160 (new in 4.1.5): the pressure result +0x8ba, brought up to date
  // first (00905270) unless +0x9bb says it is.
  function pressureNow(m, p) {
    if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
    return m.u8(p + 0x8ba);
  }

  // 008f66b0 (008ebfc0): pair player p with q: each points at the other, p
  // takes q's position word, keeps his marked man (+0xaa8) in +0x89c and
  // takes q's +0x89c as the new one.
  function pairWith(m, p, q) {
    m.w32(p + 0x890, q);
    m.w32(q + 0x894, p);
    const r = m.u32(p + 0x890);
    m.w16(p + 0x882, m.u16(r + 0x898));
    m.w32(p + 0x89c, m.u32(p + 0xaa8));
    m.w32(p + 0xaa8, m.u32(r + 0x89c));
  }

  // 008f7060 (008ec9a0): y is at the far quarter: with +0x5b set, at least
  // three quarters of +0x7c; without, not beyond half of +0x80.
  function shortOfLine(m, p, y) {
    if (m.u8(p + 0x5b) !== 0) return b(y >= div(Math.imul(m.i32(p + 0x7c), 3), 4));
    return b(y <= div(m.i32(p + 0x80), 2));
  }

  // 008f6660 (008ebf70): q is p's man: the same shirt slot as p's +0x8a0
  // (when that is set), or, with +0x8a0 unset and bit 17 of +0xc68, the
  // man p marks (+0xaa8).
  function isMyMan(m, p, q) {
    if (q === 0) return 0;
    const slot = i8(m.u8(p + 0x8a0));
    if (slot > -1 && i8(m.u8(q + 0x830)) === slot) return 1;
    if ((m.u32(p + 0xc68) & 0x20000) === 0) return 0;
    if (slot !== -1) return 0;
    return b(q === m.u32(p + 0xaa8));
  }

  // 00904ff0 (008fa750): deep at the far end (more than 350 past the line
  // the team kicks to) and more than 200 off the goal centre x (+0x80).
  function farEndWide(m, p) {
    const y = m.i32(p + 0x4c), x = m.i32(p + 0x48);
    const deep = own(m, p) ? y > ((m.i32(p + 0x78) - 0x15e) | 0) : y < 0x15e;
    if (!deep) return 0;
    const cx = m.i32(p + 0x80);
    return b(x > ((cx + 0xc8) | 0) || x < ((cx - 0xc8) | 0));
  }

  // 009673b0 (0095af70): the restart figure of the manager behind the
  // restart (MATCH+0x5ec4): kinds 1, 9 and 10 read the opponents' manager
  // +0x8b0, kind 4 the own manager +0x8c4, the rest the opponents' +0x8b8.
  function restartFigure(m, p) {
    const kind = m.i32(match(m, p) + 0x5ec4);
    if (kind === 4) return m.u32(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8c4);
    const g = m.u32(m.u32(p + 0x70) + 0x444);
    if (kind === 1 || kind === 9 || kind === 10) return m.u32(g + 0x8b0);
    return m.u32(g + 0x8b8);
  }

  // 00907180 (008fc780): a forward run is allowed: bit 10 of +0xc68, or
  // short of the +0x84 line with bit 9; then bit 7 with the +0xc78 bits
  // 14 (always) or 13 (only when not past the line, 00904ef0).
  function runAllowed(m, p) {
    const f = m.u32(p + 0xc68);
    if (f & 0x400) return 1;
    const y = m.i32(p + 0x4c), line = m.i32(p + 0x84);
    const past = own(m, p) ? y > line : y < line;
    if (!past && (f & 0x200)) return 1;
    if ((f & 0x80) === 0) return 0;
    const g = m.u32(p + 0xc78);
    if (g & 0x4000) return 1;
    if (A.pastOf84(m, p, m.i32(p + 0x4c))) return 0;
    return b(g & 0x2000);
  }

  // 0095e0e0 (00951db0): the team's mean x of the players on the pitch
  // (+0x8a6 == 1) not near their own end (00904fb0), each counted at the
  // midpoint of his spot and his target x (+0x38), averaged with the
  // MATCH's centre figure ([MATCH+0x7c]+0x10); that figure alone when
  // nobody counts.
  function meanX(m, t) {
    const n = m.u8(t + 0x528);
    let sum = 0, count = 0;
    for (let i = 0; i < n; i++) {
      const q = m.u32(t + 0x4cc + 4 * i);
      if (m.u8(q + 0x8a6) !== 1) continue;
      if (A.nearOwnEnd(m, q, m.i32(q + 0x4c), 0x1c2)) continue;
      sum = (sum + div((m.i32(q + 0x38) + m.i32(q + 0x48)) | 0, 2)) | 0;
      count = (count + 1) | 0;
    }
    const centre = m.i32(m.u32(m.u32(t + 0x62c) + 0x7c) + 0x10);
    if (count === 0) return centre;
    return div((div(sum, count) + centre) | 0, 2);
  }

  // 00908c00 (008fe0a0): the opponent nearest (x, y) who can come for the
  // ball: on the pitch list, not bit 0 of +0x882, not MATCH+0x42424, not
  // action 0x1df, no +0xac0, and at least 300 from the end he defends.
  // The man p picks up (+0xaac) counts 50 nearer. The first argument is
  // not used.
  function nearestChaser(m, p, x, y) {
    const t = m.u32(p + 0x70);
    const n = m.i32(t + 0x568);
    let best = 0, bestD = 0;
    for (let i = 0; i < n; i++) {
      const q = m.u32(t + 0x534 + 4 * i);
      if (m.u8(q + 0x882) & 1) continue;
      if (q === m.u32(match(m, p) + 0x42424)) continue;
      if (m.i32(q + 0x8f4) === 0x1df) continue;
      if (m.i32(q + 0xac0) !== 0) continue;
      const qy = m.i32(q + 0x4c);
      if (own(m, q) ? qy < 0x12c : qy > ((m.i32(q + 0x78) - 0x12c) | 0)) continue;
      let d = Mv.distanceTo(m, q, x, y, 1);
      if (q === m.u32(p + 0xaac)) d = (d - 0x32) | 0;
      if (best === 0 || d < bestD) { best = q; bestD = d; }
    }
    return best;
  }

  // 0095def0 (00951bc0): the team's player whose own target point (00919f20
  // for the ball at (x, y)) is nearest (x, y): on the pitch (+0x8a6 == 1),
  // not the ball holder, and with `free` set not bit 0 of +0x882. The
  // distance is written to *out when out is given (each time the best
  // changes).
  function nearestByTarget(m0, t, x, y, out, kick, free) {
    const n = m0.u8(t + 0x528);
    const m = withLocals(m0, LOCALS, 2);
    let best = 0, bestD = 0;
    for (let i = 0; i < n; i++) {
      const q = m.u32(t + 0x4cc + 4 * i);
      if (m.u8(q + 0x8a6) !== 1) continue;
      if ((free & 0xff) !== 0 && (m.u8(q + 0x882) & 1)) continue;
      if (q === m.u32(m.u32(t + 0x62c) + 0x423f8)) continue;
      PT.positionTarget(m, q, x, y, LOCALS, LOCALS + 4, kick, 0);
      const d = B.distanceBetween(x, y, m.i32(LOCALS), m.i32(LOCALS + 4));
      if (best !== 0 && d >= bestD) continue;
      best = q;
      bestD = d;
      if (out !== 0) m.w32(out, d);
    }
    return best;
  }

  // 00928bc0 (00919e20): distance from (x, y) to the person's target point
  // (009260a0, not his own); 00928c00 (00919e60): from player q's spot.
  function targetDistance(m0, p, x, y) {
    const m = withLocals(m0, LOCALS, 2);
    m.w32(LOCALS, 0); m.w32(LOCALS + 4, 0);
    RT.targetPoint(m, p, LOCALS, LOCALS + 4, 0);
    return B.distanceBetween(x, y, m.i32(LOCALS), m.i32(LOCALS + 4));
  }

  // -- 008ccfc0 (008c2d30): where `team`'s offside line stands for person p ---
  //
  // `*line` (a y) is compared with the deeper of the ball spot and the
  // defending keeper (`edge`). The officials (MATCH+0x70 referee, +0x78 and
  // +0x74 linesmen) misjudge it by a draw that grows with their distance
  // from the keeper (up to 20); anybody else adds a straight draw (with
  // `roll` set) and, when he cannot see the keeper, another one. The result
  // is how far the line is beyond the edge, or -100 when it is not.
  function lineMargin(m, p, team, line, roll) {
    const mt = match(m, p);
    const ball = m.u32(mt + 0x68);
    const attack = m.u32(mt + 0x5ebc);
    // far team and ball spot read where the original reads them (not before
    // the early returns, and the far team not at all on the defending side).
    const far = () => B.otherTeam(m, mt);
    const L = () => m.i32(line);
    const flying = m.i32(ball + 8) > m.i32(ball + 0x3f20);
    const spot = () => m.i32(mt + 0x6d4);
    let edge;
    if (team === attack) {
      if (flying && m.i32(ball + 0x34) >= L()) return -100;
      const ky = m.i32(m.u32(far() + 0x52c) + 0x4c);
      const sp = spot();
      edge = ky > sp ? m.i32(m.u32(B.otherTeam(m, mt) + 0x52c) + 0x4c) : sp;
    } else {
      if (flying && m.i32(ball + 0x34) <= L()) return -100;
      const ky = m.i32(m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c) + 0x4c);
      edge = ky < m.i32(m.u32(p + 0x68) + 0x6d4) ? m.i32(m.u32(attack + 0x52c) + 0x4c) : spot();
    }
    // The misjudgement of an official standing `d` from the keeper.
    const misjudge = (keeper, clamp) => {
      const d = (m.i32(p + 0x4c) - m.i32(keeper + 0x4c)) | 0;
      m.w32(DEBUG, d);
      const a = Math.imul(d > 0 ? d : -d | 0, 3);
      if (a === 0) return 0;
      const v = div(R.randRangeLogged(m, p, -a | 0, a), 10);
      if (!clamp) return v;
      return v > 0x14 ? 0x14 : v < -0x14 ? -0x14 : v;
    };
    const clamp20 = v => (v > 0x14 ? 0x14 : v < -0x14 ? -0x14 : v);
    // the line short of p's +0x84 / beyond it
    const before = r => (L() < m.i32(p + 0x84) ? (r - L() + edge) | 0 : -100);
    const beyond = r => (L() > m.i32(p + 0x84) ? (L() - r - edge) | 0 : -100);
    if (p === m.u32(mt + 0x70)) {
      if (team === attack) return -100;
      return before(misjudge(m.u32(attack + 0x52c), true));
    }
    if (p === m.u32(mt + 0x78)) {
      if (team !== attack) return before(misjudge(m.u32(attack + 0x52c), true));
      return beyond(misjudge(m.u32(far() + 0x52c), true));
    }
    if (p === m.u32(mt + 0x74)) {
      if (team === far()) return -100;
      return beyond(misjudge(m.u32(far() + 0x52c), true));
    }
    if (team === attack) {
      let r = 0;
      if (roll & 0xff) r = R.randLogged(m, p, team === m.u32(p + 0x6c) ? -0x1e : 0x1e);
      const mt2 = match(m, p);
      r = (r + misjudge(m.u32(B.otherTeam(m, mt2) + 0x52c), false)) | 0;
      const mt3 = match(m, p);
      if (p !== m.u32(B.otherTeam(m, mt3) + 0x52c)) {
        const y = m.i32(m.u32(B.otherTeam(m, mt3) + 0x52c) + 0x4c);
        const x = m.i32(m.u32(B.otherTeam(m, mt3) + 0x52c) + 0x48);
        if (!A.facing(m, p, x, y, 0x82, 0)) r = (r + R.randRangeLogged(m, p, -0x1e, 0x1e)) | 0;
      }
      r = clamp20(r);
      return L() > m.i32(p + 0x84) ? (L() - edge + r) | 0 : -100;
    }
    let r = 0;
    if (roll & 0xff) r = R.randLogged(m, p, -0x1e);
    const mt2 = match(m, p);
    r = (r + misjudge(m.u32(m.u32(mt2 + 0x5ebc) + 0x52c), false)) | 0;
    const kp = m.u32(m.u32(m.u32(p + 0x68) + 0x5ebc) + 0x52c);
    if (p !== kp) {
      if (!A.facing(m, p, m.i32(kp + 0x48), m.i32(kp + 0x4c), 0x82, 0)) {
        r = (r + R.randRangeLogged(m, p, -0x1e, 0x1e)) | 0;
      }
    }
    r = clamp20(r);
    return L() < m.i32(p + 0x84) ? (r - L() + edge) | 0 : -100;
  }

  // -- 00904510 (008f9c80): the free kick wall spot ------------------------
  //
  // p's wall spot (+0x8bc, +0x8c0; -1 in +0x8c0 when none) for a restart at
  // MATCH (+0x6e0, +0x6e4). When p watches an opponent (+0xac4) and the ball
  // is not in flight and p is not already in the wall (+0x8cc 0x57b / 0x646),
  // MATCH+0x42680 says how: bit 0 keeps him 100 away from the kick, bit 2
  // 50 (he takes a spot on the line from the kick through his own spot, or
  // moves the spot he has out along it). Otherwise, on a free kick
  // (MATCH+0x5ec4 7 to 9) with +0xaa7 and the 008d1cb0 query, a player 100
  // from the kick who is not further from the goal line's centre than the
  // kick stands on a line towards a touchline, turned by a draw of up to
  // 90 degrees. Then, with bit 1 of MATCH+0x42680, a spot in either box is
  // moved to 200 from the end line. A new spot also sets the run: +0x8c4 the
  // pace (008c6370), +0x8d8 16 and +0x8cc the action (0x192, or +0x8f4 on a
  // free kick).
  function wallSpot(m, p) {
    const mt = () => m.u32(p + 0x68);
    const kx = () => m.i32(mt() + 0x6e0), ky = () => m.i32(mt() + 0x6e4);
    const clampSpot = () => {
      const x = m.i32(p + 0x8bc);
      m.w32(p + 0x8bc, x < 0 ? 0 : x > m.i32(p + 0x7c) ? m.i32(p + 0x7c) : x);
      const y = m.i32(p + 0x8c0);
      m.w32(p + 0x8c0, y < 0 ? 0 : y > m.i32(p + 0x78) ? m.i32(p + 0x78) : y);
    };
    const setRun = action => {
      m.w32(p + 0x8c4, Mv.paceC(m, p));
      m.w32(p + 0x8d8, 0x10);
      m.w32(p + 0x8cc, action);
    };
    const angle = (x, y) => P.angleTo(m, kx(), ky(), x, y);
    // A fresh spot `dist` from the kick on the line through p's own spot.
    const fresh = dist => {
      const x = m.i32(p + 0x48);
      m.w32(p + 0x8bc, (B.spinDriftX(m, angle(x, m.i32(p + 0x4c)), dist) + x) | 0);
      m.w32(p + 0x8c0, (B.spinDriftY(m, angle(x, m.i32(p + 0x4c)), dist) + m.i32(p + 0x4c)) | 0);
      clampSpot();
      setRun(0x192);
    };
    // The spot moved out by `dist` along the kick -> p line.
    const pushOut = dist => {
      m.w32(p + 0x8bc, (m.i32(p + 0x8bc) + B.spinDriftX(m, angle(m.i32(p + 0x48), m.i32(p + 0x4c)), dist)) | 0);
      m.w32(p + 0x8c0, (m.i32(p + 0x8c0) + B.spinDriftY(m, angle(m.i32(p + 0x48), m.i32(p + 0x4c)), dist)) | 0);
      clampSpot();
    };
    const near = (x, y, r) => B.distanceBetween(x, y, kx(), ky()) < r;

    const q = m.u32(p + 0xac4);
    const mt0 = mt();
    // the ball and +0x8cc read only once the tests before them pass (as the original)
    let ball = 0, act = 0;
    if (q !== 0 && q !== p && m.u32(p + 0x6c) !== m.u32(q + 0x6c) &&
        (ball = m.u32(mt0 + 0x68), m.i32(ball + 8) <= m.i32(ball + 0x3f20)) &&
        (act = m.i32(p + 0x8cc), act !== 0x57b && act !== 0x646)) {
      const how = m.u32(mt0 + 0x42680);
      const unset = m.i32(p + 0x8c0) === -1;
      if (how & 1) {
        if (unset) {
          if (near(m.i32(p + 0x48), m.i32(p + 0x4c), 0x64)) fresh(0x64);
        } else if (near(m.i32(p + 0x8bc), m.i32(p + 0x8c0), 0x64)) {
          const sy = m.i32(p + 0x8c0), by = ky();
          const towards = m.u8(p + 0x5b) !== 0 ? sy < by : sy > by;
          if (!towards) {
            pushOut(0x64);
          } else {
            const w = m.u32(p + 0xac4);
            let y;
            if (w !== 0 && m.u8(w + 0x8a1) !== 0) {
              const a = angle(m.i32(p + 0x48), m.i32(p + 0x4c));
              m.w32(p + 0x8bc, (B.spinDriftX(m, a, 0x64) + kx()) | 0);
              y = (B.spinDriftY(m, angle(m.i32(p + 0x48), m.i32(p + 0x4c)), 0x64) + ky()) | 0;
            } else {
              const a = angle(m.i32(p + 0x8bc), m.i32(p + 0x8c0));
              m.w32(p + 0x8bc, (B.spinDriftX(m, a, 0x64) + kx()) | 0);
              y = (B.spinDriftY(m, angle(m.i32(p + 0x8bc), m.i32(p + 0x8c0)), 0x64) + ky()) | 0;
            }
            m.w32(p + 0x8c0, y);
            clampSpot();
          }
        }
      } else if (how & 4) {
        if (unset) {
          if (near(m.i32(p + 0x48), m.i32(p + 0x4c), 0x32)) fresh(0x32);
        } else if (near(m.i32(p + 0x8bc), m.i32(p + 0x8c0), 0x32)) {
          pushOut(0x32);
        }
      }
    } else if (Q.queryCB0(m, mt0) && m.u8(p + 0xaa7) !== 0) {
      const kind = m.i32(mt0 + 0x5ec4);
      // +0x8f4 read only for kinds 7 / 8 / 9 (as the original)
      let a8f4 = 0;
      if ((kind === 7 || kind === 8 || kind === 9) && (a8f4 = m.i32(p + 0x8f4)) !== 0x519 && a8f4 !== 0x51a) {
        const unset = m.i32(p + 0x8c0) === -1;
        const sx = unset ? m.i32(p + 0x48) : m.i32(p + 0x8bc);
        const sy = unset ? m.i32(p + 0x4c) : m.i32(p + 0x8c0);
        if (near(sx, sy, 0x64)) {
          const gy = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
          const cx = m.i32(p + 0x80);
          const dk = B.distanceBetween(kx(), ky(), cx, gy);
          if (B.distanceBetween(sx, sy, cx, gy) <= dk) {
            const ty = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
            const tx = Mv.touchlineX(m, p);
            let h = (P.angleTo(m, kx(), ky(), tx, ty) + R.randRangeLogged(m, p, -0x5a, 0x5a)) | 0;
            if (C.i16(h) > 0x167) h = (h - 0x168) | 0;
            if (C.i16(h) < 0) h = (h + 0x168) | 0;
            m.w32(p + 0x8bc, (B.spinDriftX(m, h, 0x64) + kx()) | 0);
            m.w32(p + 0x8c0, (B.spinDriftY(m, h, 0x64) + ky()) | 0);
            clampSpot();
            if (unset) setRun(m.i32(p + 0x8f4));
          }
        }
      }
    }
    if ((m.u8(mt() + 0x42680) & 2) === 0) return;
    const up = () => m.u8(p + 0x5b) !== 0;   // read only after the box tests
    const sy = m.i32(p + 0x8c0);
    if (sy === -1) {
      const x = m.i32(p + 0x48), y = m.i32(p + 0x4c);
      let near0;                       // the box at y = 0's end
      if (A.farBox(m, p, x, y, 0xb4, 0xdc)) near0 = !up();
      else if (G.inAttackedBox(m, p, x, y)) near0 = up();
      else return;
      m.w32(p + 0x8c0, near0 ? 0xc8 : (m.i32(p + 0x78) - 0xc8) | 0);
      setRun(0x192);
      return;
    }
    const x = m.i32(p + 0x8bc);
    if (A.farBox(m, p, x, sy, 0xb4, 0xdc)) {
      m.w32(p + 0x8c0, up() ? (m.i32(p + 0x78) - 0xc8) | 0 : 0xc8);
    } else if (G.inAttackedBox(m, p, x, sy)) {
      m.w32(p + 0x8c0, up() ? 0xc8 : (m.i32(p + 0x78) - 0xc8) | 0);
    }
  }

  // -- 00926620 (00917980): the opponent p picks up ------------------------
  //
  // Scores each opponent on the pitch list (not bit 0 of +0x882, not
  // MATCH+0x42424, not action 0x1df) by his distance from p's point (the
  // middle of p's spot and his target point, or p's spot with `fresh`),
  // measured towards the line p holds when he is a wide or forward player,
  // then moves the score by the box, the man's own figures (008cd5a0,
  // 00905080), the men p already marks (+0xaa8), picks up (+0xaac) and
  // watches (+0xac4), and draws; the lowest score at most 200 (or the
  // watched man with +0x9c0) wins, and MATCH+0xb0 goes to +0xab8. Without
  // `fresh`, the man p picks up stays for a few ticks after +0xab8, or is
  // dropped (+0xaac = 0) by a draw.
  function pickMan(m0, p, fresh) {
    const m = withLocals(m0, LOCALS, 2);
    const w16 = v => (v & 0xffff) !== 0;
    const mt = m.u32(p + 0x68);
    const team = m.u32(p + 0x6c);
    const g = m.u32(team + 0x444);
    const coach = m.i32(g + 0x8c4) > m.i32(g + 0x8c8);
    const inBox = G.inAttackedBox(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)) !== 0;
    const f = m.u16(p + 0x882);
    const qual = (((f & 2) || (f & 4)) && !(f & 0x700)) || ((f & 8) && (f & 0x880));
    // +0x5b and the opponent's +0x570 are read only for a qualifying +0x882 (as the original)
    const up = () => m.u8(p + 0x5b) !== 0;
    const t570 = () => m.u8(m.u32(p + 0x70) + 0x570) !== 0;
    const upLine = qual && up() && !t570();
    const downLine = !upLine && qual && !up() && !t570();
    const ownEnd = m.u32(mt + 0x5ebc) === team;
    const sy = m.i32(mt + 0x6d4);
    let ballDeep = inBox || (ownEnd ? sy < 0x12c : sy > ((m.i32(p + 0x78) - 0x12c) | 0));
    if (!ballDeep) {
      const ball = m.u32(mt + 0x68);
      if (m.i32(ball + 8) > m.i32(ball + 0x3f20) &&
          A.nearOwnEnd(m, p, m.i32(ball + 0x34), 300)) ballDeep = true;
    }
    const py = m.i32(p + 0x4c);
    const meDeep = ownEnd ? py < 0x12c : py > ((m.i32(p + 0x78) - 0x12c) | 0);
    const pending = A.restartPending(m, mt, 1) !== 0;
    const keep = fresh & 0xff;
    let X, Y;
    if (keep) {
      X = m.i32(p + 0x48);
      Y = m.i32(p + 0x4c);
    } else {
      const draw = R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0);
      m.w32(SCRATCH_A, draw);
      const cur = m.u32(p + 0xaac);
      let drop = false;
      if (draw !== 0 && cur !== 0 && !A.actionInSet(m.i32(p + 0x8f4))) {
        const a = m.i32(p + 0x8f4);
        const set = a === 0x1c4 || a === 0x19e || a === 0x19f || a === 0x190 || a === 0x191;
        if (!(set && cur === m.u32(p + 0xac4)) && m.i32(cur + 0xac0) !== 0 &&
            !(cur === m.u32(p + 0xaa8) && (m.u32(p + 0xc68) & 0x20000))) drop = true;
      }
      if (drop) {
        m.w32(p + 0xaac, 0);
      } else {
        const r = R.randLogged(m, p, (m.i32(p + 0xb8c) + 2) | 0);
        const now = m.i32(m.u32(p + 0x68) + 0xb0);
        if (m.i32(p + 0xab8) > ((now - (r === 0 ? 8 : 4)) | 0) && m.u32(p + 0xaac) !== 0) {
          return m.u32(p + 0xaac);
        }
      }
      m.w32(LOCALS, 0); m.w32(LOCALS + 4, 0);
      RT.targetPoint(m, p, LOCALS, LOCALS + 4, 0);
      X = (div(m.i32(p + 0x48), 2) + div(m.i32(LOCALS), 2)) | 0;
      Y = (div(m.i32(p + 0x4c), 2) + div(m.i32(LOCALS + 4), 2)) | 0;
    }
    const opp = m.u32(p + 0x70);
    const n = m.i32(opp + 0x568);
    let best = 0, bestScore = 100000;
    const sameSlot = q => {
      const a = m.i32(p + 0x8f4);
      return (a === 0x198 || a === 0x199 || a === 0x19a) && m.u8(p + 0x906) === m.u8(q + 0x830);
    };
    for (let i = 0; i < n; i++) {
      const q = m.u32(opp + 0x534 + 4 * i);
      if (m.u8(q + 0x882) & 1) continue;
      const mq = m.u32(p + 0x68);
      if (q === m.u32(mq + 0x42424)) continue;
      if (m.i32(q + 0x8f4) === 0x1df) continue;
      if (keep) {
        if (m.i32(q + 0xac0) !== 0 || q === m.u32(p + 0xac4)) continue;
        if (A.shortOf84(m, q, m.i32(q + 0x4c))) {
          const d = B.distanceBetween(m.i32(mq + 0x6e0), m.i32(mq + 0x6e4), m.i32(q + 0x80),
                                      m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0);
          if (A.toGoal(m, q, false) > d) continue;
        }
      }
      if (m.i32(q + 0xac0) > 1 && q !== m.u32(p + 0xaa8) && i8(m.u8(p + 0x9b8)) > 1 &&
          m.u32(p + 0xaac) !== q) continue;
      if (keep && (q !== m.u32(p + 0xaac) || pending)) {
        const mk = m.u32(p + 0x68);
        if (A.nearOwnEnd(m, p, m.i32(mk + 0x6e4), 0x1c2) &&
            !A.nearFarEnd(m, q, m.i32(q + 0x4c), 300) && q !== m.u32(p + 0xaa8)) continue;
        if (!A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2)) continue;
      }
      const qy = m.i32(q + 0x4c);
      let score;
      if (upLine) {
        score = Mv.distanceTo(m, q, X, qy < Y ? qy : Y, 1);
        const lim = Y > m.i32(p + 0x4c) ? Y : m.i32(p + 0x4c);
        if (qy > lim && i8(m.u8(p + 0x9b9)) > 1 && m.u8(q + 0x8a1) === 0 && m.u8(q + 0x8a2) === 0 &&
            q !== m.u32(p + 0xaa8) && !sameSlot(q)) score = (score + (qy - Y)) | 0;
      } else if (downLine) {
        score = Mv.distanceTo(m, q, X, qy > Y ? qy : Y, 1);
        const lim = m.i32(p + 0x4c) < Y ? m.i32(p + 0x4c) : Y;
        if (m.i32(q + 0x4c) < lim && i8(m.u8(p + 0x9b9)) > 1 && m.u8(q + 0x8a1) === 0 &&
            !A.nearFarEnd(m, q, m.i32(q + 0x4c), 300) && m.u8(q + 0x8a2) === 0 &&
            q !== m.u32(p + 0xaa8) && !sameSlot(q)) score = (score + (Y - m.i32(q + 0x4c))) | 0;
      } else {
        score = Mv.distanceTo(m, q, X, Y, 1);
      }
      if (score > 300) continue;
      const base = score;
      let marked = false;
      if (ballDeep && m.i32(q + 0x64) > 0x96 && meDeep && score > 0x96 &&
          !A.nearFarEnd(m, q, m.i32(q + 0x4c), 300)) continue;
      if (inBox && !A.farBox(m, q, m.i32(q + 0x48), m.i32(q + 0x4c), 0xb4, 0xdc)) {
        const v = A.pressureField(m, q, 0x8b0, false);
        score = (score + (m.i32(q + 0xac0) !== 0 ? (v + v + 0x64) | 0 : v)) | 0;
      }
      if ((m.u8(q + 0x883) & 2) && coach) {
        if (w16(A.flagWithLine(m, p, 0x882, 6)) && m.i32(q + 0xac0) === 0) score = (score - 0x64) | 0;
      }
      if (q === m.u32(p + 0xaac)) {
        if (m.u16(m.u32(p + 0x68) + 6) >= 0xdb && w16(A.flag882Any(m, p, 6)) && m.i32(q + 0xac0) === 0) {
          score = (score - 0x64) | 0;
          if (score >= 0xbe) score = 0xbe;
        } else {
          score = (score - 0x32) | 0;
        }
      }
      // -> 'line' (926d10), 'minus' (926d0d) or 'other' (926db0)
      let next = 'other';
      if (m.i32(q + 0xac0) === 0) {
        const t = (div(A.pressureField(m, q, 0x8b0, false), 2) + A.toGoal(m, q, false)) | 0;
        m.w32(SCRATCH_B, t);
        if (t < 0xfa) {
          const k = (0x15e - t) | 0;
          score = (score - (k < 0x64 ? 0x64 : k)) | 0;
          marked = true;
          next = 'line';
        }
      }
      if (next === 'other' && m.u16(m.u32(p + 0x68) + 6) >= 0xdc && m.i32(q + 0xac0) === 0) {
        const d = (m.i32(q + 0x4c) - m.i32(m.u32(p + 0x6c) + 0x578)) | 0;
        m.w32(DEBUG, d);
        if ((d > 0 ? d : -d | 0) < 0x3c && A.nearFarEnd(m, q, m.i32(q + 0x4c), 0x1c2)) {
          marked = true;
          next = 'minus';
        }
      }
      if (next === 'other') {
        let toMinus = false;
        if (base < 0xc8 || q === m.u32(p + 0xaac) || m.i32(q + 0xac0) === 0 || q === m.u32(p + 0xaa8)) {
          if ((!coach && q === m.u32(p + 0xaa8)) || m.u8(q + 0x8a2) !== 0) toMinus = true;
          else if (A.toGoal(m, q, false) < 0x96 && A.pressureField(m, q, 0x8b0, false) < 0x1e) toMinus = true;
        }
        if (toMinus) {
          next = 'minus';
        } else if (keep) {
          if (A.nearFarEnd(m, q, m.i32(q + 0x4c), 300) && A.pressureField(m, q, 0x8b0, false) < 0x14) {
            const a = (0x28 - A.pressureField(m, q, 0x8b0, false)) | 0;
            const b2 = (0x190 - A.toGoal(m, q, false)) | 0;
            score = (score + div(Math.imul(a, b2), -10)) | 0;
          }
          next = 'line';
        } else {
          let lim = (bestScore + 0x12c) | 0;
          if (lim > 0xc8) lim = 0xc8;
          if (score > lim) continue;
          if (q !== m.u32(p + 0xaac) && m.i32(q + 0xac0) !== 0 && i8(A.pressureField(m, q, 0x8b8, true)) > 1) {
            const k = (i8(A.pressureField(m, q, 0x8b8, true)) - 1) | 0;
            const v = Math.imul(Math.imul(k, A.pressureField(m, q, 0x8b0, false)), 10);
            score = (score + div(v, 6)) | 0;
          }
          next = 'line';
        }
      }
      if (next === 'minus') score = (score - 0x64) | 0;
      // 926d10: the line players' bonus
      let bonus = false;
      const pf = m.u16(p + 0x882);
      if ((pf & 6) && (pf & 0x700) && AP.notInOwnEndBox(m, q)) {
        bonus = true;
      } else if (m.u16(m.u32(p + 0x68) + 6) >= 0xdb) {
        if (w16(A.flagWithLine(m, p, 0x882, 6)) && !w16(Mv.flag882(m, q))) bonus = true;
        else if (w16(A.flag882Any(m, p, 6)) && !w16(K.hasFlag60(m, q)) && q !== m.u32(p + 0xaa8)) bonus = true;
      }
      if (bonus) {
        if (A.farBox(m, q, m.i32(q + 0x48), m.i32(q + 0x4c), 0xb4, 0xdc) || q === m.u32(p + 0xac4)) {
          score = (score + 0x32) | 0;
        } else {
          score = (score + (q === m.u32(p + 0xaa8) ? 0x96 : 0xfa)) | 0;
        }
      }
      if (ballDeep && m.i32(q + 0xac0) !== 0) score = (score + div(A.toGoal(m, q, false), 2) - 0x32) | 0;
      if (q === m.u32(p + 0xac4) && m.u8(p + 0x9ba) === 0 && !A.actionInSet(m.i32(p + 0x8f4))) {
        const d = (m.i32(p + 0x4c) - m.i32(q + 0x4c)) | 0;
        m.w32(DEBUG, d);
        if ((d > 0 ? d : -d | 0) > 0x3c) score = (score + Math.imul(m.i32(q + 0xac0), 0x64) + 0x64) | 0;
      }
      const pull = (k, toward) => (div(Math.imul((A.pressureField(m, q, 0x8b0, false) - k) | 0, 0xf), 10) +
                                   div(toward, 2)) | 0;
      if (best === 0) {
        if (A.pressureField(m, q, 0x8b0, false) < 0x1e) {
          score = (score + A.pressureField(m, q, 0x8b0, false) - 0x1e) | 0;
        } else if (A.pressureField(m, q, 0x8b0, false) > 0x32 && q !== m.u32(p + 0xaa8) &&
                   !(q === m.u32(p + 0xaac) && m.u8(m.u32(p + 0xaac) + 0x8a2) !== 0)) {
          if (base >= score && base > 0xc8) {
            score = pull(0x32, (base + score) | 0);
          } else if (!marked) {
            const upp = m.u8(p + 0x5b) !== 0;
            marked = upp;
            const qx = m.i32(q + 0x48);
            if (w16(A.flag882Low(m, p, upp ? 0x800 : 0x80)) && qx < X) {
              score = pull(0x32, (base - div((qx - X) | 0, 2) + score) | 0);
            } else if (w16(A.flag882Low(m, p, upp ? 0x80 : 0x800)) && m.i32(q + 0x48) > X) {
              score = pull(0x32, (div((m.i32(q + 0x48) - X) | 0, 2) + base + score) | 0);
            }
          }
        }
        if (score <= 0xc8 || (q === m.u32(p + 0xac4) && m.u8(q + 0x9c0) !== 0)) {
          bestScore = score;
          best = q;
        }
      } else {
        if (score >= ((bestScore + 0x50) | 0)) continue;
        if (A.pressureField(m, q, 0x8b0, false) < 0x1e) {
          score = (score + A.pressureField(m, q, 0x8b0, false) - 0x1e) | 0;
        } else if (A.pressureField(m, q, 0x8b0, false) > 0x50 && q !== m.u32(p + 0xaa8) &&
                   base > score && base > 0xc8 &&
                   !(q === m.u32(p + 0xaac) && m.u8(m.u32(p + 0xaac) + 0x8a2) !== 0)) {
          score = pull(0x50, (base + score) | 0);
        }
        if (score > 0xc8 && !(q === m.u32(p + 0xac4) && m.u8(q + 0x9c0) !== 0)) continue;
        if (score >= bestScore) continue;
        bestScore = score;
        best = q;
      }
    }
    if (best !== 0) m.w32(p + 0xab8, m.i32(m.u32(p + 0x68) + 0xb0));
    return best;
  }

  const api = {
    withLocals, c6cBit, c68Bit20000, flag882Bit80, flag882Mask, wideNoLine, wideLineMask, rollField,
    clearPair, byteSum, pressureNow, pairWith, shortOfLine, isMyMan, farEndWide, restartFigure,
    runAllowed, meanX, nearestChaser, nearestByTarget, targetDistance, lineMargin, wallSpot, pickMan, markTarget,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCHelpers = api;

  // (Declared after the exports so the lines above keep their numbers;
  // function declarations are hoisted.)
  // -- 0093dff0 (0092d670): the man p marks this tick ---------------------
  //
  // Nobody when the manager's instruction 008f92c0 holds for a player with
  // +0xaa7 who is not a wide man with a line and `fresh` is clear. Then the
  // man he picks up (+0xaac) for a short while after a restart (within 80
  // ticks of MATCH+0x5ed0, kinds 1, 4, 7-10) when he is within 120; the
  // opponent of his slot (+0x8a0) when that one is on the pitch; else his
  // marked man (+0xaa8) or a new pick (00926620), as his instructions, the
  // draw on +0xba4 and where the ball and he stand decide.
  function markTarget(m, p, fresh) {
    const keep = fresh & 0xff;
    if (A.managerInstruction(m, p, 0x400000, 0x2000000) & 0xff) {
      const f = m.u16(p + 0x882);
      if (!((f & 6) && (f & 0x700)) && m.u8(p + 0xaa7) !== 0 && !keep) return 0;
    }
    const cur = m.u32(p + 0xaac);
    if (cur !== 0) {
      const mt = m.u32(p + 0x68);
      if (((m.i32(mt + 0xb0) - m.i32(mt + 0x5ed0)) | 0) < 0x50 && !keep &&
          !A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) {
        const k = m.i32(m.u32(p + 0x68) + 0x5ecc);
        if ((k === 1 || k === 4 || k === 7 || k === 8 || k === 9 || k === 10) &&
            m.u8(m.u32(p + 0x70) + 0x570) === 0 && SL.distanceToPerson(m, p, cur, 1) <= 0x78) {
          return m.u32(p + 0xaac);
        }
      }
    }
    const slot = i8(m.u8(p + 0x8a0));
    if (slot > -1) {
      const q = m.u32(m.u32(p + 0x70) + 0x4cc + 4 * slot);
      if (m.u8(q + 0x8a6) === 1) return q;
    }
    const draw = R.randLogged(m, p, (m.i32(p + 0xba4) + 0xa) | 0);
    m.w32(SCRATCH_A, draw);
    const c68 = m.u32(p + 0xc68);
    const pick = () => pickMan(m, p, fresh);
    const aa8 = () => m.u32(p + 0xaa8);   // read only where the tests reach it
    let unsettled;
    if (c68 & 0x10000) unsettled = true;
    else if ((c68 & 0x20000) && aa8() === 0) unsettled = true;
    else if (m.u8(m.u32(p + 0x70) + 0x570) !== 0 || m.u32(p + 0x890) !== 0) unsettled = true;
    else if (m.u32(p + 0xaac) !== 0 && m.u32(p + 0xaac) !== aa8()) unsettled = true;
    else if (aa8() === 0) unsettled = false;
    else unsettled = m.u32(m.u32(aa8() + 0x68) + 0x42410) === aa8() || m.u8(aa8() + 0x8a2) !== 0;
    if (unsettled && m.u8(p + 0xaa7) === 0 && (m.u32(p + 0xaac) !== 0 || draw !== 0)) return pick();
    if (m.u32(m.u32(p + 0x68) + 0x5ec0) !== 0) {
      const a = m.i32(p + 0x8f4);
      if (a === 0x70e || a === 0x6aa || a === 0x5df || a === 0x51b || a === 0x457) return pick();
    }
    if (c68 & 0x20000) {
      const q = m.u32(p + 0xaa8);
      if (q !== 0 && Mv.distanceTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 1) <= 0xc8) return m.u32(p + 0xaa8);
    }
    if (m.u8(p + 0xaa7) !== 0) return m.u32(p + 0xaa8);
    if (m.u8(p + 0x882) & 0xf) return pick();
    const mt = m.u32(p + 0x68);
    if (!A.nearOwnEnd(m, p, m.i32(mt + 0x6d4), 300)) return m.u32(p + 0xaa8);
    if (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 0x1c2)) return pick();
    return m.u32(p + 0xaa8);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
