// Phase P3, stream D2: the leaf helpers of the D-stream chain outside the
// 4d root, ported from cm0304.exe 4.1.5 and compared with it function by
// function (tools/match-oracle/groups_p3d2.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets. All six are the same code
// in 4.1.0.
//
// Fields used here beyond those named in act-common.js:
//   MATCH_PERSON +0x118 a state code; +0x88 a per-tick word the MATCH
//     clears on every person.
//   MATCH_PLAYER +0x8e4 the current action (10 dwords, the kind at +0x10 =
//     +0x8f4); +0xab4 the man he is marking, whose +0xab0 / +0xac0 are the
//     marker slot and the count of markers; +0xc60 the player's match
//     record (+0x16 a byte bound, +0x19 a count of cautions);
//     +0x8a6 on the pitch (1); +0xaa1 a flag byte.
//   MATCH +0x4242c the count of entries in a list of (player +0x42430,
//     kind +0x42488, level +0x424e0, class byte +0x42538).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;
  const G = node ? require('./fourc-gates.js') : root.CMFourCGates;

  const TEMP_A = 0x00dbf118;   // scratch global the engine leaves draws in (4.1.0 00da9e70)
  const b = v => (v ? 1 : 0);
  const i8 = v => (v << 24) >> 24;

  // 008d19c0 (008c7470): the state code +0x118 is one of six.
  const STATE_SET = new Set([0x6b, 0x7d, 0x7c, 0x6e, 0x74, 0x6d]);
  const stateInSet = (m, p) => b(STATE_SET.has(m.i32(p + 0x118)));

  // 008c6cf0 (008bce30): the person's position at the match tick into the
  // five out pointers. The original hands 008c5980 the address of its own
  // argument slot for the byte output, so that byte goes to a scratch cell
  // here (G.SINK), never to the heap.
  function positionNow(m0, p, x, y, h, a, c) {
    const tick = m0.i32(m0.u32(p + 0x68) + 0xb0);
    const m = G.sinkView(m0, 4);
    return Mv.positionAt(m, p, { x, y, b: G.SINK, h, a, c }, tick);
  }

  // 0093e860 (0092dee0): how far the person stands from the point he heads
  // for this tick (009260a0 into two zeroed stack cells, own flag clear).
  function distanceToRunTarget(m0, p) {
    const py = m0.i32(p + 0x4c), px = m0.i32(p + 0x48);
    const m = G.sinkView(m0, 8);
    m.w32(G.SINK, 0);
    m.w32(G.SINK + 4, 0);
    RT.targetPoint(m, p, G.SINK, G.SINK + 4, 0);
    return B.distanceBetween(px, py, m.i32(G.SINK), m.i32(G.SINK + 4));
  }

  // 008f58f0 (008eb230): when the player's action (copied whole from
  // +0x8e4) is in the set of 008f5860, he stops marking: one marker fewer on
  // the man (+0xab4), whose marker slot is cleared if it is him, and the
  // count kept at 0 or above.
  function dropMark(m, p) {
    let kind = 0;
    for (let k = 0; k < 10; k++) {
      const v = m.u32(p + 0x8e4 + 4 * k);
      if (k === 4) kind = v;
    }
    if (!A.actionInSet(kind)) return;
    if (m.u32(p + 0xab4) === 0) return;
    let q = m.u32(p + 0xab4);
    m.w32(q + 0xac0, m.i32(q + 0xac0) - 1);
    q = m.u32(p + 0xab4);
    if (m.u32(q + 0xab0) === p) m.w32(q + 0xab0, 0);
    q = m.u32(p + 0xab4);
    const n = m.i32(q + 0xac0);
    m.w32(q + 0xac0, n <= 0 ? 0 : n);
  }

  // 008d03a0 (008c5e50): clear +0x88 on the MATCH's three officials
  // (+0x78, +0x70, +0x74), both managers and every man of both squads.
  function clearTickWords(m, mt) {
    m.w32(m.u32(mt + 0x78) + 0x88, 0);
    m.w32(m.u32(mt + 0x70) + 0x88, 0);
    m.w32(m.u32(mt + 0x74) + 0x88, 0);
    for (let s = 0; s < 2; s++) {
      const slot = mt + 0x88 + 4 * s;
      m.w32(m.u32(m.u32(slot) + 0x444) + 0x88, 0);
      let t = m.u32(slot);
      for (let i = 0; i < m.i8(t + 0x564); i = i8(i + 1)) {
        m.w32(m.u32(t + 0x4cc + 4 * i) + 0x88, 0);
        t = m.u32(slot);
      }
    }
  }

  // 00972d80 (00966400): whether a knock of `kind` (0xd0, 0x76c .. 0x771) to
  // player q goes on the MATCH's list, and at which level. `o` is the
  // object the draws are logged on (the referee, MATCH +0x78). A draw below
  // q's record byte +0x16 plus a step per kind against draws below 25 and
  // below a bound from the caution count (+0x19; the formula changes from
  // version 0xd5); a man on the pitch with no flag gets level 2 or 3; one
  // with cautions, on the two light kinds, or who passes a draw below 10,
  // gets 1 or 2 by +0xaa1.
  const STEP = {
    0x76d: [3, 5], 0xd0: [4, 5], 0x76f: [5, 8], 0x76e: [8, 8], 0x76c: [7, 1], 0x770: [100, 0xc], 0x771: [100, 0xc],
  };
  function knockList(m, o, q, kind, flag) {
    kind |= 0;
    let v = R.randLogged(m, o, m.u8(m.u32(q + 0xc60) + 0x16));
    let cls = 0;
    const st = STEP[kind];
    if (st) { v = (v + st[0]) | 0; cls = st[1]; }
    const t = R.randLogged(m, o, 2);
    m.w32(TEMP_A, t);
    let level;
    const light = kind === 0x76d || kind === 0xd0;
    if (m.u8(m.u32(q + 0xc60) + 0x19) !== 0 && light && t !== 0) {
      level = byFlag(m, q);
    } else {
      const d = R.randLogged(m, o, 0x19);
      m.w32(TEMP_A, d);
      if (kind !== 0x76c && kind !== 0x76d && v > ((d + 7) | 0)) {
        if (m.u8(q + 0x8a6) !== 1 || (flag & 0xff) !== 0) return;
        level = 3;
      } else {
        const mt = m.u32(o + 0x68);
        const late = m.u16(mt + 6) >= 0xd5;
        const rec = m.u32(q + 0xc60);
        const bound = late
          ? (R.randLogged(m, o, (2 * m.u8(rec + 0x19) + 5) | 0) + 1) | 0
          : (R.randLogged(m, o, Math.imul(m.u8(rec + 0x19) + 1, 5)) + 4) | 0;
        const on = m.u8(q + 0x8a6) === 1;
        if (v > bound) {
          if (!on || (flag & 0xff) !== 0) return;
          level = 2;
        } else {
          if (!on || (flag & 0xff) !== 0) return;
          if (R.randLogged(m, o, 10) === 0) return;
          level = byFlag(m, q);
        }
      }
    }
    const mt = () => m.u32(o + 0x68);
    const n = () => m.i32(mt() + 0x4242c);
    m.w32((mt() + 0x42430 + 4 * n()) >>> 0, q);
    m.w32((mt() + 0x42488 + 4 * n()) >>> 0, kind);
    m.w32((mt() + 0x424e0 + 4 * n()) >>> 0, level);
    m.w8((mt() + 0x42538 + n()) >>> 0, cls);
    const last = mt();
    m.w32(last + 0x4242c, m.i32(last + 0x4242c) + 1);
  }
  const byFlag = (m, q) => (m.u8(q + 0xaa1) !== 0 ? 2 : 1);

  const api = { stateInSet, positionNow, distanceToRunTarget, dropMark, clearTickWords, knockList, TEMP_A };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourDMore = api;
})(this);
