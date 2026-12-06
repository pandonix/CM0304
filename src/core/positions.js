// A player's tactical role at kick-off and the out-of-position penalty,
// ported from cm0304.exe 4.1.5 (00902a30 and the functions it calls; 4.1.0
// 008f8280). 4.1.5 moves the manager fields, see the comments.
//
// +0x882 / +0x884 hold the player's main and second position as bit flags
// (low bits the line from goal outwards, 0x80..0x800 the side, 0x1000 a
// free role; reading, not confirmed). The bytes at +0x7bd..+0x7c7 rate the
// player in each, 1..20. +0xb5c is the penalty for the current role and
// +0xb60..+0xb80 count match time spent in each line.
(function (root) {
  'use strict';
  const C = typeof require === 'function' ? require('./cint.js') : root.CInt;
  const { div } = C;

  const ONE_OVER_480 = 0x00be8b00;   // the double 1/480 in .rdata (4.1.0 00bd7de0)

  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32(a + 4), true);
    return dv.getFloat64(0, true);
  }

  // _ftol2 (00a2ff60): truncate towards zero; callers keep the low 32 bits.
  const ftol = x => {
    const t = Math.trunc(x);
    return Number(BigInt.asIntN(32, BigInt(t)));
  };

  // 008b3220: rank of a position byte, the lowest set line bit first.
  function lineRank(b) {
    b &= 0xff;
    if (b & 1) return 0;
    if (b & 2) return 1;
    if (b & 4) return 2;
    if (b & 8) return 3;
    if (b & 0x10) return 4;
    return (b & 0x20) ? 5 : 6;
  }

  // 008ea2a0: order main and second position into +0x886 (deeper) and
  // +0x888; +0x88a is set when both are on the same line.
  function orderPositions(m, p) {
    const a = m.i16(p + 0x882), b = m.i16(p + 0x884);
    m.w8(p + 0x88a, 0);
    if (b === 0 || b === a) {
      m.w16(p + 0x888, a);
      m.w16(p + 0x886, a);
      return;
    }
    const ra = lineRank(a), rb = lineRank(b);
    if (C.i8(ra - rb) < 0) { m.w16(p + 0x888, a); m.w16(p + 0x886, b); return; }
    if (ra === rb) { m.w8(p + 0x88a, 1); m.w16(p + 0x888, a); m.w16(p + 0x886, b); return; }
    m.w16(p + 0x886, a);
    m.w16(p + 0x888, b);
  }

  // 008e96f0: the second position, or the main one when there is none.
  const secondOrMain = (m, p) => m.u16(p + 0x884) || m.u16(p + 0x882);

  // 008ea390: book the time since the last call to the previous role, then
  // compute the penalty for the current one.
  function updatePositionPenalty(m, p) {
    const match = m.u32(p + 0x68);
    const r = a => m.i8(p + a);
    const elapsed = (m.i32(match + 0xb0) - m.i32(p + 0xb64)) | 0;
    const d = ftol(elapsed * f64(m, match + 0xa0f48) * f64(m, ONE_OVER_480));   // 4.1.0: +0xa0f40
    const bump = o => m.w32(p + o, (m.i32(p + o) + d) | 0);
    if (d !== 0) {
      const pen = m.i32(p + 0xb5c);
      if (pen !== 0) m.w32(p + 0xb60, (m.i32(p + 0xb60) + Math.imul(pen, d)) | 0);
      const f = m.u16(p + 0xb84);
      if (f & 1) bump(0xb68);
      else if (f & 2) bump(0xb6c);
      else if (f & 4) bump(0xb70);
      else if ((f & 0x18) && !(f & 0x880)) bump(0xb74);
      else if ((f & 0x70) && (f & 0x880)) bump(C.i8(f) < 0 ? 0xb7c : 0xb80);
      else if ((f & 0x40) && !(f & 0x880)) bump(0xb78);
    }

    const gk = r(0x7bc) < 16 ? div(r(0x7bc) * 75, 100) + 5 : 20;
    const u = m.u16(p + 0x882);
    let pen = 0;
    if (u & 1) pen = 20 - gk;
    else if (u & 2) pen = 20 - r(0x7bd);
    else if (u & 4) {
      pen = 20 - r(0x7be);
      bump(0xb70);   // the original books the time here again
    } else if (u & 8) {
      if (!(u & 0x800) && !(u & 0x80)) pen = 20 - r(0x7bf);
      else {
        const s = secondOrMain(m, p);
        if ((s & 0x880) && (s & 0x78)) pen = 20 - r(0x7c3);
        else if ((s & 0x880) && (s & 6)) pen = 20 - r(0x7be);
        else pen = 20 - r(0x7bf);
      }
    } else if (u & 0x10) {
      let x = r(0x7c1) - 5;
      if (x <= r(0x7c0)) x = r(0x7c0);
      pen = 20 - x;
    } else if (u & 0x20) {
      if (!(u & 0x800) && !(u & 0x80)) {
        const k = (m.u32(p + 0xc6c) & 8) ? r(0x7c4) : r(0x7c2);
        pen = 20 - div(k * r(0x7c1), 20);
      } else pen = 20 - r(0x7c1);
    } else if (u & 0x40) pen = 20 - r(0x7c2);

    // Side of the pitch.
    const max = (a, b) => (a < b ? b : a);
    if (u & 0x80) pen += 20 - r(0x7c6);
    else if (u & 0x100) pen += 20 - max(div(r(0x7c6), 2), r(0x7c7));
    else if (u & 0x200) pen += 20 - r(0x7c7);
    else if (u & 0x400) pen += 20 - max(div(r(0x7c5), 2), r(0x7c7));
    else if (u & 0x800) pen += 20 - r(0x7c5);
    if (u & 0x1000) pen += 20 - r(0x7c4);

    if (!(u & 1)) {
      pen = Math.imul(pen, 10);
      pen = div(pen, div(r(0x7fa), 5) + 2);
    } else {
      let x = pen - 5;
      if (x < 1) x = 1;
      pen = Math.imul(x, pen);
    }

    // Half the penalty again for the second position.
    const s = secondOrMain(m, p);
    if (s !== u) {
      if (s & 2) pen += 10 - div(r(0x7bd), 2);
      else if (s & 4) pen += 10 - div(r(0x7be), 2);
      else if (s & 8) pen += 10 - div(r(0x7bf), 2);
      else if (s & 0x10) {
        let x = r(0x7c1) - 5;
        if (x <= r(0x7c0)) x = r(0x7c0);
        pen += 10 - div(x, 2);
      } else if (s & 0x20) pen += 10 - div(r(0x7c1), 2);
      else if (s & 0x40) pen += 10 - div(r(0x7c2), 2);
    }
    if (s & 0x80) pen += 10 - div(r(0x7c6), 2);
    else if (s & 0x100) {
      const x = div(r(0x7c6), 2);
      pen += 10 - (x < r(0x7c7) ? div(r(0x7c7), 2) : div(x, 2));
    } else if (s & 0x200) pen += 10 - div(r(0x7c7), 2);
    else if (s & 0x400) pen += 10 - div(max(div(r(0x7c5), 2), r(0x7c7)), 2);
    else if (s & 0x800) pen += 10 - div(r(0x7c5), 2);

    m.w32(p + 0xb5c, pen);
    m.w16(p + 0xb84, u);
    m.w32(p + 0xb64, m.i32(match + 0xb0));
  }

  // apply_tactic_role, 4.1.5 00902a30 (4.1.0 008f8280): take the player's
  // role from the manager's tactics (one of 11 records of 0x52 bytes at
  // manager+0x920, chosen by +0x831), then order the
  // positions and refresh the penalty. (The original copies the record into
  // a stack PLAYER_TACTICS first; only the fields below are used.)
  function applyTacticRole(m, p) {
    const manager = m.u32(m.u32(p + 0x6c) + 0x444);
    let i = m.u8(p + 0x831);
    if (i > 10) i = 0;
    const rec = manager + 0x8f0 + 0x30 + i * 0x52;   // tactics at manager+0x8f0 (4.1.0 +0x8ec)
    const main = m.u16(rec + 0x34);
    m.w16(p + 0x882, main);
    m.w16(p + 0x898, main);
    m.w8(p + 0x8a0, m.u8(rec + 0x4d));
    m.w16(p + 0x884, m.u16(rec + 0x36));
    orderPositions(m, p);
    m.w32(p + 0xc68, m.u32(rec + 0x3c));
    m.w32(p + 0xc6c, m.u32(rec + 0x40));
    const flags = m.u32(rec + 0x44);
    m.w32(p + 0xc74, m.u32(rec + 0x48));
    m.w32(p + 0xc70, m.i32(p + 0xafc) === -1 ? flags & ~0x10 : flags | 0x10);
    m.w32(p + 0xc78, m.u32(manager + 0xcaa));      // 4.1.5; 4.1.0 +0xca6 / +0xcaa / +0xcae
    m.w32(p + 0xc80, m.u32(manager + 0xcae));
    m.w32(p + 0xc84, m.u32(manager + 0xcb2));
    updatePositionPenalty(m, p);
  }

  const api = { lineRank, orderPositions, secondOrMain, updatePositionPenalty, applyTacticRole, ftol };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPositions = api;
})(this);
