// Phase P3, stream F: leaf helpers shared by the 4b, 4d and 4f parts of the
// match engine (rolls, side and box tests, zone-grid counts, the officials'
// view of the offside line), ported from cm0304.exe 4.1.5 and compared with
// it function by function (tools/match-oracle/groups_p3f.py). Addresses are
// 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in act-common.js:
//   MATCH +0x70 / +0x74 / +0x78 the three officials (MATCH persons),
//     +0x88 / +0x8c the teams, +0x6d4 restart spot y, +0x6e0 / +0x6e4 the
//     holder's point, +0x6f0 the zone grid: 12 rows of 18 cells of 0x68
//     bytes (22 player slots, a count byte per side at +0x58, the cell
//     centre at +0x60 / +0x64).
//   MATCH_BALL +8 / +0x3f20 two ticks, +0x34 y.
//   MATCH_TEAM +0x52c / +0x530 two players the offside line is taken from.
//   MATCH_PERSON +0x10 kind byte (4: a player), +0x8a1 holds the ball.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const K = node ? require('./curve.js') : root.CMCurve;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const { div, i16 } = C;

  const DEBUG = 0x00ea5a8c;          // scratch global the officials' helpers leave a difference in
  const FEET = 0x00dbf120;           // ball_at_feet_offsets, 0x3c bytes per heading
  const OFFSIDE_MIN = 0x00ab5ee0;    // double the judged margin must exceed
  const GRID = 0x6f0, CELL = 0x68, ROW = 0x750;

  const match = (m, p) => m.u32(p + 0x68);
  const b = v => (v ? 1 : 0);
  const own = (m, p) => m.u32(match(m, p) + 0x5ebc) === m.u32(p + 0x6c);
  const abs = v => (v < 0 ? -v | 0 : v);

  // ---- rolls ---------------------------------------------------------------------

  // 008f3d90 (008e96d0) +0x348; 008f40d0 (008e9a10) +0xc28; 008f3f90
  // (008e98d0) +0xbb0+2; 008f4000 (008e9940) +0xbbc+2; 008f4010 (008e9950)
  // +0xbc0+2; 008f4060 (008e99a0) +0xbf4+2; 008f4080 (008e99c0) +0xc04+2:
  // A.roll (a logged draw below the field plus a constant).

  // 008f90b0 (008ee900): (+0xbb0 + 2) / 3 + 19.
  const bb0Third = (m, p) => (div((m.i32(p + 0xbb0) + 2) | 0, 3) + 0x13) | 0;

  // 009051c0 (008fa920): the product of two draws below +0xba8 + 2, plus
  // 120, as a short; at most 270, and at least 200 when the player is out of
  // the attacked box and outside 300 of the far end, or is the MATCH's
  // +0x42424.
  function ba8Product(m, p) {
    const n = (m.i32(p + 0xba8) + 2) | 0;
    const a = R.randLogged(m, p, n);
    const c = R.randLogged(m, p, n);
    const v = i16((Math.imul(c, a) + 0x78) | 0);
    let low = false;
    if (!G.inAttackedBox(m, p, m.i32(p + 0x48), m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78))) {
      const y = m.i32(p + 0x4c);
      low = own(m, p) ? y > (m.i32(p + 0x78) - 0x12c) | 0 : y < 0x12c;
    }
    if (low || m.u32(match(m, p) + 0x42424) === p) {
      if (v < 0xc8) return 0xc8;
    }
    return v < 0x10e ? v : 0x10e;
  }

  // ---- tests ---------------------------------------------------------------------

  // 008f41b0 (008e9af0) bit 8 / alt 4, 008f4200 (008e9b40) bit 0x10 / alt 8:
  // A.instruction.

  // 008f4330 (008e9c70): the 64-bit instruction test 0x20000000 of +0xc68
  // and bit 0 of +0xc6c. The port returns the low half (eax); the high half
  // (edx) is +0xc6c & 1. A JS caller testing the whole value tests both.
  const instruction20 = (m, p) => (m.u32(p + 0xc68) & 0x20000000) >>> 0;
  // The whole 64-bit answer (edx:eax), as the callers that test it need:
  // both words are read, as the original's 8-byte load does.
  const instruction20Wide = (m, p) => {
    const lo = m.u32(p + 0xc68) & 0x20000000;
    const hi = m.u32(p + 0xc6c) & 1;
    return (lo | hi) !== 0;
  };

  // 008f6b40 (008ec470): is the person the MATCH's +0x42410?
  const isMatch42410 = (m, p) => b(m.u32(match(m, p) + 0x42410) === p);

  // 00904e40 (008fa5b0) on (+0x48, +0x4c) / 008f6c40 (008ec570) on arguments:
  // y within 60 of the end the team kicks towards when it is not "own"
  // (y < 60 when own), and x strictly within 100 of the goal centre.
  function ownBox(m, p, x, y) {
    if (own(m, p) ? y >= 0x3c : !(y > (m.i32(p + 0x78) - 0x3c) | 0)) return 0;
    const cx = m.i32(p + 0x80);
    return b(x > (cx - 0x64) | 0 && x < (cx + 0x64) | 0);
  }

  // 008f6ea0 (008ec7e0): y within 150 of that end (as ownBox) and x within
  // 120 of a touchline (x > +0x7c - 120 or x < 120).
  function ownCorner(m, p, x, y) {
    if (own(m, p) ? y >= 0x96 : !(y > (m.i32(p + 0x78) - 0x96) | 0)) return 0;
    return b(x > (m.i32(p + 0x7c) - 0x78) | 0 || x < 0x78);
  }

  // 00907140 (008fc760): the pressure byte +0x8b9 (A.pressureField).

  // ---- arguments taken from a person's position -----------------------------------

  // 008cd510 (008c3280): the heading from `this` to person q.
  const headingToPerson = (m, p, q) => Mv.headingTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c));
  // 008cd4f0 (008c3260): the distance from `this` to person q (at the feet with f).
  const distanceToPerson = (m, p, q, f) => Mv.distanceTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), f);

  // 008c6af0 (008bcc30): positionAt without the byte: x, y, heading and the
  // two ints through pointers, the byte goes to the caller's argument slot
  // (the tick's), which nobody reads afterwards.
  function positionNoByte(m, p, px, py, ph, pa, pc, tick) {
    const v = Mv.positionValues(m, p, tick);
    m.w32(px, v.x);
    m.w32(py, v.y);
    m.w16(ph, v.h);
    m.w32(pa, v.a);
    m.w32(pc, v.c);
    return v.moved;
  }

  // ---- zone grid counts ---------------------------------------------------------------

  const cellAt = (mt, row, col) => (mt + GRID + Math.imul(row, ROW) + Math.imul(col, CELL)) >>> 0;
  const side = (m, p) => m.i8(p + 0x74);
  const isCell = (m, p, row, col) => m.i8(p + 0x8aa) === row && m.i8(p + 0x8ab) === col;

  // 008f5e70 (008eb780): the person's side in rows 4..7 of the wing column
  // (17 with the direction flag, else 0), the person not counted. With
  // `out`, the team-mates in those cells are walked and their +0xbb0 summed
  // into *out; else the cells' counts are added (less one when the person
  // is in one of them).
  function wingCount(m, p, out) {
    const mt = match(m, p);
    AP.refreshZones(m, mt);
    let n = 0;
    if (out !== 0) m.w32(out, 0);
    const col = m.u8(p + 0x5b) !== 0 ? 0x11 : 0;
    for (let row = 4; row < 8; row++) {
      const c = cellAt(m.u32(p + 0x68), row, col);
      if (out !== 0) {
        for (let i = 0; i < m.i8(c + 0x58 + side(m, p)); i++) {
          const q = m.u32(c + 4 * (Math.imul(side(m, p), 11) + i));
          if (q === p) continue;
          n = (n + 1) | 0;
          m.w32(out, (m.i32(out) + m.i32(q + 0xbb0)) | 0);
        }
      } else {
        n = (n + m.i8(c + 0x58 + side(m, p))) | 0;
        if (isCell(m, p, row, col)) n = (n - 1) | 0;
      }
    }
    return n;
  }

  // 008f6200 (008ebb10) / 008f63b0 (008ebcc0): the person's side in the
  // cells of a 4 x 6 corner block whose centres (+0x60, +0x64) are within
  // the person's distance to that corner (halved unless `whole`), less one
  // when the person is in one of them. 008f6200 the corner (0, L) with the
  // direction flag, else (W, 0); 008f63b0 (W, L), else (0, 0).
  function cornerCount(m, p, whole, far) {
    const mt = match(m, p);
    AP.refreshZones(m, mt);
    // the pitch size read only for the corner that needs it (as the original)
    const W = () => m.i32(p + 0x7c), L = () => m.i32(p + 0x78);
    const flip = m.u8(p + 0x5b) !== 0;
    let x, y, row0, col0;
    if (!far) {
      if (flip) { x = 0; y = L(); row0 = 0; col0 = 12; } else { x = W(); y = 0; row0 = 8; col0 = 0; }
    } else if (flip) { x = W(); y = L(); row0 = 8; col0 = 12; } else { x = 0; y = 0; row0 = 0; col0 = 0; }
    const d = div(Mv.distanceTo(m, p, x, y, 1), (whole & 0xff) === 0 ? 2 : 1);
    let n = 0;
    for (let row = row0; row < row0 + 4; row++) {
      for (let col = col0; col < col0 + 6; col++) {
        const c = cellAt(m.u32(p + 0x68), row, col);
        if (B.distanceBetween(x, y, m.i32(c + 0x60), m.i32(c + 0x64)) > d) continue;
        n = (n + m.i8(c + 0x58 + side(m, p))) | 0;
        if (isCell(m, p, row, col)) n = (n - 1) | 0;
      }
    }
    return n;
  }

  // ---- the offside line as an official or a player sees it ---------------------------

  const otherTeam = (m, mt) => B.otherTeam(m, mt) >>> 0;
  // The second-last defender's y as `this` sees it: the restart spot y
  // (+0x6d4) or the team's +0x52c, whichever is further towards the end.
  function lineY(m, mt, flip) {
    if (flip) {
      const y = m.i32(m.u32(otherTeam(m, mt) + 0x52c) + 0x4c);
      return y > m.i32(mt + 0x6d4) ? y : m.i32(mt + 0x6d4);
    }
    const y = m.i32(m.u32(m.u32(mt + 0x5ebc) + 0x52c) + 0x4c);
    return y < m.i32(mt + 0x6d4) ? y : m.i32(mt + 0x6d4);
  }
  // The error of a view from `this`: three times its distance in y to the
  // line, a draw in plus or minus that, in tenths (0 when the distance is 0).
  function viewError(m, p, line, draw, cap) {
    const v = (m.i32(p + 0x4c) - line) | 0;
    m.w32(DEBUG, v);
    let a = Math.imul(abs(v), 3);
    if (cap !== undefined && a > cap.max) a = cap.max;
    else if (a === 0) return 0;
    const r = draw(a);
    return cap !== undefined ? div(r, cap.by) : div(r, 10);
  }
  const clamp20 = v => (v > 0x14 ? 0x14 : v < -0x14 ? -0x14 : v);
  const range30 = (m, p) => R.randRangeLogged(m, p, -0x1e, 0x1e);
  // A player's extra error: not facing the other team's +0x52c (width 130)
  // and not facing `q` (width 75), each adds a draw in -30..30.
  function lookError(m, p, keeper, q) {
    let e = 0;
    if (p !== m.u32(keeper + 0x52c)) {
      const k = m.u32(keeper + 0x52c);
      if (!A.facing(m, p, m.i32(k + 0x48), m.i32(k + 0x4c), 0x82, 0)) e = (e + range30(m, p)) | 0;
    }
    if (q !== p) {
      if (!A.facing(m, p, m.i32(q + 0x48), m.i32(q + 0x4c), 0x4b, 0)) e = (e + range30(m, p)) | 0;
    }
    return e;
  }

  // 008ca380 (008c0450): where `this` (an official or a player) places
  // team's +0x530 against the offside line: -100 when the ball's ticks
  // (+8 after +0x3f20) and its y already put it beyond; else the line
  // less the +0x530's y (or the other way round), with the person's error.
  function offsideLine(m, p, team) {
    const mt = match(m, p), ball = m.u32(mt + 0x68);
    const fwd = m.u32(mt + 0x5ebc);
    const late = m.i32(ball + 8) > m.i32(ball + 0x3f20);
    const y530 = () => m.i32(m.u32(team + 0x530) + 0x4c);
    let line;
    if (team === fwd) {
      if (late && m.i32(ball + 0x34) >= y530()) return -100;
      line = lineY(m, mt, true);
    } else {
      if (late && m.i32(ball + 0x34) <= y530()) return -100;
      line = lineY(m, mt, false);
    }
    if (p === m.u32(mt + 0x70)) {
      if (team === fwd) return -100;
      const e = clamp20(viewError(m, p, line, a => Mv.matchRandRange(m, match(m, p), -a | 0, a)));
      return (e - y530() + line) | 0;
    }
    if (p === m.u32(mt + 0x78)) {
      const e = clamp20(viewError(m, p, line, a => R.randRangeLogged(m, p, -a | 0, a)));
      return team === fwd ? (y530() - e - line) | 0 : (e - y530() + line) | 0;
    }
    if (p === m.u32(mt + 0x74)) {
      if (team === otherTeam(m, mt)) return 0;
      const e = clamp20(viewError(m, p, line, a => R.randRangeLogged(m, p, -a | 0, a)));
      return (y530() - e - line) | 0;
    }
    const d0 = R.randLogged(m, p, team === m.u32(p + 0x6c) ? -0x1e : 0x1e);
    let e = (viewError(m, p, line, a => R.randRangeLogged(m, p, -a | 0, a)) + d0) | 0;
    e = clamp20((e + lookError(m, p, team === fwd ? otherTeam(m, mt) : fwd, m.u32(team + 0x530))) | 0);
    return team === fwd ? (y530() - line + e) | 0 : (e - y530() + line) | 0;
  }

  // 008ca8c0 (008c0990): does `this` judge player q offside: the margin by
  // which q is beyond the line as `this` sees it (into *out when given,
  // -100 when not judged) must exceed a constant. Not judged: the ball's
  // ticks and y as in offsideLine, the holder (+0x423f8, flag 0x100 of
  // +0x9c4) within 150 of q's feet, q short of his line +0x84, an official
  // on q's own side. `seen` (a byte) makes a player draw his own bias.
  function judgeOffside(m, p, q, out, seen) {
    const fail = () => { if (out !== 0) m.w32(out, -100); return 0; };
    if (out !== 0) m.w32(out, -100);
    const mt = match(m, p), ball = m.u32(mt + 0x68);
    const late = m.i32(ball + 8) > m.i32(ball + 0x3f20);
    let line;
    if (m.u8(q + 0x5b) !== 0) {
      if (late && m.i32(ball + 0x34) >= m.i32(q + 0x4c)) return fail();
      line = lineY(m, mt, true);
    } else {
      if (late && m.i32(ball + 0x34) <= m.i32(q + 0x4c)) return fail();
      line = lineY(m, mt, false);
    }
    const h = m.u32(mt + 0x423f8);
    if (h !== 0 && (m.u32(h + 0x9c4) & 0x100) !== 0) {
      const f = (FEET + Math.imul(m.i16(q + 0x50), 0x3c)) >>> 0;
      const dx = (m.i32(mt + 0x6e0) - m.i32(f) - m.i32(q + 0x48)) | 0;
      const dy = (m.i32(mt + 0x6e4) - m.i32(f + 4) - m.i32(q + 0x4c)) | 0;
      if (K.length(dx, dy) < 0x96) return 0;
    }
    const fwd = m.u32(mt + 0x5ebc);
    const qy = () => m.i32(q + 0x4c);
    const finish = v => {
      if (out !== 0) m.w32(out, v);
      return b(v > A.f64(m, OFFSIDE_MIN));
    };
    const official = (near) => {
      if (A.shortOf84(m, q, qy())) return 0;
      const e = clamp20(viewError(m, p, line, a => R.randRangeLogged(m, p, -a | 0, a)));
      const v = near ? (line - qy() + e) | 0 : (qy() - line + e) | 0;
      return finish((v - R.randLogged(m, p, 0x14)) | 0);
    };
    if (p === m.u32(mt + 0x70)) {
      if (m.u32(q + 0x6c) === fwd) return 0;
      return official(true);
    }
    if (p === m.u32(mt + 0x78)) return official(m.u32(q + 0x6c) !== fwd);
    if (p === m.u32(mt + 0x74)) {
      if (m.u32(q + 0x6c) === otherTeam(m, mt)) return 0;
      return official(false);
    }
    // a player
    let holder = 0, by = 10;
    if (m.u8(p + 0x10) === 4) {
      if (m.u8(p + 0x8a1) !== 0) { holder = p; by = Mv.randBa8(m, p); }
    }
    const qt = m.u32(q + 0x6c);
    let bias;
    if ((seen & 0xff) === 0) {
      bias = 0;
      if (m.u32(p + 0x6c) === qt && A.nearFarEnd(m, q, qy(), 300)) {
        if (holder === 0 || !A.nearFarEnd(m, holder, m.i32(holder + 0x4c), 300)) bias = -0x1e;
      }
    } else {
      bias = R.randLogged(m, p, m.u32(p + 0x6c) === qt ? -0x1e : 0x1e);
    }
    if (A.shortOf84(m, q, qy())) return 0;
    const e0 = viewError(m, p, line, a => R.randRangeLogged(m, p, -a | 0, a), { max: 0x12c, by: by < 5 ? 5 : by });
    let e = (e0 + bias) | 0;
    e = clamp20((e + lookError(m, p, qt === fwd ? otherTeam(m, mt) : fwd, q)) | 0);
    return finish(qt === fwd ? (qy() - line + e) | 0 : (line - qy() + e) | 0);
  }

  const api = {
    bb0Third, ba8Product, instruction20, instruction20Wide, isMatch42410, ownBox, ownCorner,
    headingToPerson, distanceToPerson, positionNoByte, wingCount, cornerCount, offsideLine, judgeOffside,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSharedLeaves = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
