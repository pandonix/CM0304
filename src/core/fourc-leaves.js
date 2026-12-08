// Phase P3, stream C1: the leaves below the 4c cycle (C-1 of
// tools/match-oracle/batch-p3.tsv), ported from cm0304.exe 4.1.5 and
// compared with it function by function (tools/match-oracle/groups_p3c1.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// Fields used here:
//   MATCH_PLAYER +0xc18 / +0xc20 figures the draws are bounded by; +0x84 a
//     y line of the player; +0xb90 a figure that narrows the tick window.
//   MATCH +0x42684 / +0x42688 a pending pick (a team, and its slot),
//     +0x42408 the man last on the ball (his +0x8a2 flag), +0x1ec the tick
//     that goes with him, +0x88 / +0x8c the teams, +0x5ebc the team kicking
//     towards y = 0, +0x6c8 option bits, +0x4268c a flag byte.
//   MATCH_BALL +0x40 the y it comes to rest at, +0x3ef4 / +0x3f08 tick
//     figures.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const { div } = C;

  // 008f40b0 (008e99f0) / 008f40c0 (008e9a00): a draw below p's +0xc18 / +0xc20.
  const rollC18 = (m, p) => R.randLogged(m, p, m.i32(p + 0xc18));
  const rollC20 = (m, p) => R.randLogged(m, p, m.i32(p + 0xc20));

  // 008f4420 (008e9d60): whether the MATCH's pending pick +0x42684 is `v`.
  const isPending = (m, mt, v) => (m.u32(mt + 0x42684) === (v >>> 0) ? 1 : 0);

  // 008cda60 (008c37d0): no pending pick (+0x42688 = -1, +0x42684 = 0).
  function clearPending(m, mt) {
    m.w32(mt + 0x42688, -1);
    m.w32(mt + 0x42684, 0);
  }

  // 008ca350 (008c0420): the tick p would reach (x, y) at `speed` with the
  // run options `flags`, planned from now without writing his history
  // (008c6ef0 with flag 8, tick -1). `this` passes straight through.
  const arrivalTick = (m, p, x, y, speed, flags) =>
    PA.planPath(m, p, x, y, speed, (flags | 8) >>> 0, -1, 0);

  // 008cda30 (008c37a0): forget the man last on the ball (his +0x8a2 flag
  // cleared too) and set the tick +0x1ec to -1.
  function forgetLastMan(m, mt) {
    const q = m.u32(mt + 0x42408);
    if (q !== 0) {
      m.w8(q + 0x8a2, 0);
      m.w32(mt + 0x42408, 0);
    }
    m.w32(mt + 0x1ec, -1);
  }

  // 008f8f30 (008ee780): whether the ball comes to rest past p's line +0x84
  // (beyond it for the side kicking towards y = 0, short of it for the
  // other; `team` names the side) while a tick figure of the ball, cut by
  // p's +0xb90, is still above -2. The original sets only al: the rest of
  // eax is whatever the last test left there, so the port returns all of it.
  function ballPastLine(m, p, team) {
    const mt = m.u32(p + 0x68);
    let other = m.u32(mt + 0x88);
    if (m.u32(mt + 0x5ebc) === other) other = m.u32(mt + 0x8c);
    let beyond = (team >>> 0) !== other;
    if (beyond && (m.u32(mt + 0x6c8) & 0x20000) === 0 && m.u8(mt + 0x4268c) === 0) beyond = false;
    const ball = m.u32(mt + 0x68);
    const y = m.i32(ball + 0x40);
    if (beyond ? !(y > m.i32(p + 0x84)) : !(y < m.i32(p + 0x84))) return ((beyond ? ball : y) & ~0xff) >>> 0;
    const span = (10 - div(m.i32(p + 0xb90), 3)) | 0;
    const b = m.u32(m.u32(p + 0x68) + 0x68);
    const rem = C.rem(m.i32(b + 0x3f08), span > 1 ? span : 1);
    const half = div(span, 2);
    const v = (((rem + m.i32(b + 0x3ef4)) | 0) - half) | 0;
    return ((half & ~0xff) | (v > -2 ? 1 : 0)) >>> 0;
  }

  // Stack cells the original hands to a callee by address (its locals, and
  // the argument slot a callee may write into): a view of memory whose
  // window of n bytes at FRAME is a local byte image, read and written at
  // any width; everything else goes to m.
  const FRAME = 0xfffff800;
  function frameView(m, n) {
    const bytes = new Uint8Array(n);
    const dv = new DataView(bytes.buffer);
    const at = a => { const o = ((a >>> 0) - FRAME) >>> 0; return o < n ? o : -1; };
    const mm = Object.create(m);
    mm.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else dv.setUint8(o, v & 0xff); };
    mm.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else dv.setUint16(o, v & 0xffff, true); };
    mm.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else dv.setInt32(o, v | 0, true); };
    mm.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : dv.getUint8(o); };
    mm.i8 = a => { const o = at(a); return o < 0 ? m.i8(a) : dv.getInt8(o); };
    mm.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : dv.getUint16(o, true); };
    mm.i16 = a => { const o = at(a); return o < 0 ? m.i16(a) : dv.getInt16(o, true); };
    mm.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : dv.getUint32(o, true); };
    mm.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : dv.getInt32(o, true); };
    return mm;
  }

  const api = { rollC18, rollC20, isPending, clearPending, arrivalTick, forgetLastMan, ballPastLine, FRAME, frameView };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCLeaves = api;
})(this);
