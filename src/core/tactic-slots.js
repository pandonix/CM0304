// A manager's TACTICS object: the eleven role slots and their position
// flags (P3-E, the 4d subtrees). Ported from cm0304.exe 4.1.5 (the target,
// plan D3) and compared with it function by function
// (tools/match-oracle/groups_p3e.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Slot i of a TACTICS t is the 0x52-byte record at t + 0x30 + 0x52 * i; its
// position flags are the u16 at +0x34 (main) and +0x36 (second), so
// t + 0x64 + 0x52 * i and t + 0x66 + 0x52 * i. The flags name a line
// (1 keeper, 2, 4, 8, 0x10, 0x20, 0x40 up the pitch) and a side
// (0x80 .. 0x800).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const U = node ? require('./unpack.js') : root.CMUnpack;
  const ST = node ? require('./start.js') : root.CMStart;
  const QS = node ? require('./qsort.js') : root.CMQsort;
  const CRT = node ? require('./crt.js') : root.CMCrt;

  const SLOT = 0x52;
  const MAIN = 0x64, SECOND = 0x66;

  // 008c0990 (the formation grid, start.js) with the argument 0.
  const grid = (m, t) => ST.formationGrid(m, t);

  // 008bd070 (008b34d0): slot i's main position flags.
  const mainFlags = (m, t, i) => m.u16((t + Math.imul(C.i8(i), SLOT) + MAIN) >>> 0);

  // 008c12f0 (008b34e0) / 008c1320 (new in 4.1.5): set slot i's main /
  // second position flags and redo the grid; 0 for a slot outside 0..10.
  // 4.1.0's 008b34e0 left the grid alone.
  function setFlags(m, t, i, v, off) {
    i = C.i8(i);
    if (i < 0 || i >= 11) return 0;
    m.w16((t + Math.imul(i, SLOT) + off) >>> 0, v);
    grid(m, t);
    return 1;
  }
  const setMain = (m, t, i, v) => setFlags(m, t, i, v, MAIN);
  const setSecond = (m, t, i, v) => setFlags(m, t, i, v, SECOND);

  // The line of position flags read from their low byte: 0 for bit 1 ..
  // 4 for bit 0x10, then 5 for 0x20 and 6 for none.
  function lineRank(v) {
    if (v & 1) return 0;
    if (v & 2) return 1;
    if (v & 4) return 2;
    if (v & 8) return 3;
    if (v & 0x10) return 4;
    return (v & 0x20) ? 5 : 6;
  }

  // 008c1240 (008b75a0): a slot whose second position lies further up the
  // pitch than its main one gets the main one as second too; then the grid.
  function settleSeconds(m, t) {
    for (let i = 0; i < 11; i++) {
      const a = (t + SECOND + SLOT * i) >>> 0;
      const main = m.u16(a - 2), second = m.u16(a);
      if (main === second) continue;
      if (lineRank(second) > lineRank(main)) m.w16(a, main);
    }
    grid(m, t);
  }

  // 008bccb0 (008b3110): split position flags into the line bit (*line)
  // and the side bit (*side). The keeper bit counts as the 0x200 side.
  function split(f) {
    let l;
    if (f & 1) l = 1;
    else if (f & 2) l = 2;
    else if (f & 4) l = 4;
    else if (f & 8) l = 8;
    else if (f & 0x10) l = 0x10;
    else if (f & 0x20) l = 0x20;
    else l = f & 0x40;
    let s;
    if (f & 0x80) s = 0x80;
    else if (f & 0x100) s = 0x100;
    else if ((f & 0x200) || (f & 1)) s = 0x200;
    else if (f & 0x400) s = 0x400;
    else s = f & 0x800;
    return [l, s];
  }
  function splitFlags(m, f, line, side) {
    const [l, s] = split(f);
    m.w16(line, l);
    m.w16(side, s);
  }

  // 008bce80 (008b32e0): copy constructor of a role record (0x51 bytes;
  // the vtable is set, not copied). Returns the copy.
  const ROLE_VT = 0x00c41ab0;
  function copyRole(m, dst, src) {
    m.w32(dst, ROLE_VT);
    for (let k = 4; k < 0x34; k += 4) m.w32(dst + k, m.u32(src + k));
    for (let k = 0x34; k < 0x3a; k += 2) m.w16(dst + k, m.u16(src + k));
    m.w8(dst + 0x3a, m.u8(src + 0x3a));
    m.w8(dst + 0x3b, m.u8(src + 0x3b));
    for (let k = 0x3c; k < 0x4c; k += 4) m.w32(dst + k, m.u32(src + k));
    for (let k = 0x4c; k < 0x51; k++) m.w8(dst + k, m.u8(src + k));
    return dst;
  }

  // 008bcf00 (008b3360): qsort comparator of role records by the main
  // position flags (+0x34): the line bits (low 7) first, smaller first;
  // then the side, in the order 0x800, 0x80, 0x400, 0x200, 0x100. Other
  // side values compare equal. A null record sorts first.
  const SIDE_RANK = { 0x800: 1, 0x80: 2, 0x400: 3, 0x200: 4, 0x100: 5 };
  function byRolePosition(m, a, b) {
    const fa = a ? m.u16(a + 0x34) : 0, fb = b ? m.u16(b + 0x34) : 0;
    if (!a) return b ? -1 : 0;
    if (!b) return 1;
    const la = fa & 0x7f, lb = fb & 0x7f;
    if (la !== lb) return la > lb ? 1 : -1;
    const ha = fa & 0xf80, hb = fb & 0xf80;
    if (ha === hb) return 0;
    const ra = SIDE_RANK[ha], rb = SIDE_RANK[hb];
    if (!ra || !rb || ra === rb) return 0;
    return ra > rb ? 1 : -1;
  }

  // 008c0340 (008b66a0): in the 32-bit role flags at +0x3ba, make `v` the
  // one flag of each of its nine runs (008bfa70 with keep set). Returns 1.
  const RUNS = [[1, 8], [0x200, 0x800], [0x1000, 0x4000], [0x8000, 0x10000], [0x20000, 0x40000],
    [0x4000000, 0x8000000], [0x80000, 0x100000], [0x200000, 0x2000000], [0x10, 0x100]];
  function setRoleFlag(m, t, v) {
    const p = t + 0x3ba;
    for (const [a, b] of RUNS) {
      m.w32(p, Number(U.oneOf(BigInt(m.u32(p)), BigInt(a), BigInt(b), BigInt(v >>> 0), 1, 32)));
    }
    return 1;
  }

  // 008bed90 (008b51c0): the first slot whose main position flags share
  // both the line and the side bit of `f` (008bccb0), or a keeper slot for
  // keeper flags; -1 for none.
  function findSlot(m, t, f) {
    const [line, side] = split(f);
    for (let i = 0; i < 11; i++) {
      const a = (t + Math.imul(i, SLOT) + MAIN) >>> 0;
      if ((line & 1) && (m.u8(a) & 1)) return i;   // the keeper test reads the low byte only
      const v = m.u16(a);
      if ((v & line) && (v & side)) return i;
    }
    return -1;
  }

  // 008c15d0 (008b78c0): give the slot found for `f` the main position
  // flags v and redo the grid; 0 when no slot fits.
  function replaceSlot(m, t, f, v) {
    const i = findSlot(m, t, f);
    if (i < 0) return 0;
    m.w16((t + Math.imul(i, SLOT) + MAIN) >>> 0, v);
    grid(m, t);
    return 1;
  }

  // 008bc720 (008b2bb0): role record assignment: every byte but the
  // vtable (+4 .. +0x50).
  function assignRole(m, dst, src) {
    for (let k = 4; k < 0x51; k++) m.w8(dst + k, m.u8(src + k));
  }

  // 008c0880 (008b6be0): sort the eleven role slots by main position
  // (008bcf00, msvcr71 qsort). The original copies them into a growing
  // heap array (realloc for each slot, 0x52 bytes more each time), sorts
  // that, copies them back and frees it; the array's bytes stay behind in
  // the heap as they were.
  function sortSlots(m, t) {
    let buf = 0, n = 0;
    for (let i = 0; i < 11; i++) {
      buf = CRT.realloc(m, buf, Math.imul(n + 1, SLOT));
      const e = (buf + Math.imul(n, SLOT)) >>> 0;
      assignRole(m, e, t + 0x30 + SLOT * i);
      n++;
    }
    if (buf !== 0 && n >= 2) QS.qsort(m, buf, n, SLOT, byRolePosition);
    for (let i = 0; i < 11; i++) assignRole(m, t + 0x30 + SLOT * i, buf + SLOT * i);
    if (buf !== 0) CRT.free(m, buf);
  }

  const api = {
    sortSlots, assignRole, findSlot, replaceSlot,
    mainFlags, setMain, setSecond, settleSeconds, lineRank, splitFlags, copyRole, byRolePosition,
    setRoleFlag, ROLE_VT,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticSlots = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
