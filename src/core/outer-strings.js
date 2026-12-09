// Phase P3, stream M8: 008d3900 of the match's outer layer and the STRING
// functions it reaches (a STRING made from an int, its left part, its
// substring, the copy and units constructors), ported from cm0304.exe
// 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m3.py). The 4.1.0 partner follows in
// brackets.
//
// STRING layout and the pools: src/core/string-pool.js and
// string-alloc.js. The STRINGs 008d3900 makes live in its stack frame: the
// port keeps them in a frame of its own (an overlay on the memory at
// FRAME), so only the text nodes and the pools change memory, as in the
// original.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const SA = node ? require('./string-alloc.js') : root.CMStringAlloc;
  const SP = node ? require('./string-pool.js') : root.CMStringPool;
  const CRT = node ? require('./crt.js') : root.CMCrt;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const EV = node ? require('./events.js') : root.CMEvents;
  const Mv = node ? require('./movement.js') : root.CMMove;

  const u32 = v => v >>> 0;
  const s16 = v => (v << 16) >> 16;
  const VT_STRING = 0x00c45cd4;
  const VT_COPY = 0x00ab53f8;          // the vtable the callers put in their STRING copies
  const EMPTY_STRING = 0x00eedc3c;     // a STRING with no text
  const SMALL_INTS = 0x00eed77c;       // STRINGs of -99 .. 99 (12 bytes each, 0 in the middle)
  const YEARS = 0x00eecff8;            // STRINGs of 1950 .. 2010
  const SMALL = 0x00d4bd14;
  const EMPTY = 0x00eedc64;

  // 0097b580 (0096e010): node n0 set to the `len` units at src. Returns
  // the node that holds them (the shared empty node for none). A source
  // inside n0's own text is moved within it.
  function setUnits(m, n0, src, len) {
    len |= 0;
    if (len === 0) {
      const e = m.u32(EMPTY);
      const rc = m.u16(e);
      if (rc < 0xffff) m.w16(e, rc + 1);
      SP.dropRef(m, n0);
      return m.u32(EMPTY);
    }
    const d = (u32(src - m.u32(n0 + 8)) | 0) >> 1;
    if (u32(d) < m.u16(n0 + 6)) {
      const nn = SA.writable(m, n0, m.u16(n0 + 4));
      const t = m.u32(n0 + 8);
      SA.copyUnits(m, t, u32(t + 2 * d), len);
      m.w16(u32(t + 2 * len), 0);
      m.w16(n0 + 4, len);
      return nn;
    }
    const nn = SA.writable(m, n0, len);
    const t = m.u32(nn + 8);
    SA.copyUnits(m, t, src, len);
    m.w16(u32(t + 2 * len), 0);
    m.w16(nn + 4, len);
    return nn;
  }

  // 0097c910 (0096efb0): construct STRING s from `len` units at src.
  function fromUnits(m, s, src, len) {
    SA.initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    m.w32(s + 8, 0);
    const nn = setUnits(m, m.u32(s + 4), src, len);
    const p = m.u32(SMALL);
    const tidy = SA.TIDY[m.u32(u32(m.u32(p) + 8))];
    if (!tidy) throw new SP.Unported('0097c910: pool method vf8 not ported');
    tidy(m, p);
    m.w32(s + 4, nn);
    return s;
  }

  // 0097ac50 (0096d930): construct STRING s as a copy of STRING src.
  function copy(m, s, src) {
    SA.initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    SA.assign(m, s, src);
    m.w32(s + 8, 0);
    return s;
  }

  // 0097cb50 (0096f170): STRING out made from the units `from` .. `to`
  // (both included, `to` cut to the last unit) of STRING s; a start
  // outside the text or after `to` gives an empty STRING.
  function substring(m, s, out, from, to) {
    const n = m.u32(s + 4);
    const len = m.u16(n + 4);
    if (from < 0 || from > len || from > to) return copy(m, out, EMPTY_STRING);
    if (to >= len) to = len - 1;
    return fromUnits(m, out, u32(m.u32(n + 8) + 2 * from), (to - from + 1) | 0);
  }

  // 0097d810 (0096fd20): STRING out made from the start of s up to unit
  // n (n included, n cut to the length).
  function left(m, s, out, n) {
    const len = m.u16(m.u32(s + 4) + 4);
    return substring(m, s, out, 0, n > len ? len : n);
  }

  // 0097cf80 (0096f5a0): STRING s set to the text the CRT's _vsnprintf
  // makes in a 0x400-byte buffer of the frame. The format is always "%ld"
  // (00aced94) here, so the text is the decimal of v.
  function setLong(m, s, v) {
    const f = frame(m);
    const text = String(v | 0);
    for (let i = 0; i < text.length; i++) f.w8(BUF + i, text.charCodeAt(i));
    f.w8(BUF + text.length, 0);
    SA.setText(f, s, BUF);
  }

  // 0097d840 (0096fd50): STRING s set to the decimal of v: the shared
  // STRINGs of -99 .. 99 and 1950 .. 2010, else formatted.
  function setInt(m, s, v) {
    v |= 0;
    if (v >= -0x63 && v <= 0x63) return SA.assign(m, s, u32(SMALL_INTS + 12 * v));
    if (v >= 0x79e && v <= 0x7da) return SA.assign(m, s, u32(YEARS + 12 * (v - 0x79e)));
    setLong(m, s, v);
    return s;
  }

  // 0097ef40 (00971370): construct STRING s from an int.
  function fromInt(m, s, v) {
    SA.initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    m.w32(s + 8, 0);
    setInt(m, s, v);
    return s;
  }

  // 00401290 (00401280): the destructor of the callers' STRING copies
  // (vtable 00ab53f8; its hook 009c58d0 does nothing), then the STRING's.
  function destroyCopy(m, s) {
    m.w32(s, VT_COPY);
    SP.destroy(m, s);
  }

  // 0097a7e0 (0096d4e0): STRING s against STRING t, wcscoll in the "C"
  // locale: 1 when equal.
  function equals(m, s, t) {
    const a = m.u32(m.u32(t + 4) + 8);
    const b = m.u32(m.u32(s + 4) + 8);
    return CRT.wcscoll(m, b, a) === 0 ? 1 : 0;
  }

  // The frame: the STRINGs 008d3900 keeps on its stack and the buffer of
  // 0097cf80, at addresses no world uses.
  const FRAME = 0xfffff000, FSIZE = 0x800;
  const BUF = FRAME + 0x100;
  const S_A = FRAME + 0x40, S_B = FRAME + 0x50, S_C = FRAME + 0x60, S_D = FRAME + 0x70;
  function frame(m) {
    if (m.frameOf === m) return m;
    const b = new DataView(new ArrayBuffer(FSIZE));
    const at = a => { const o = (u32(a) - FRAME) >>> 0; return o < FSIZE ? o : -1; };
    const f = Object.create(m);
    f.frameOf = f;
    f.u8 = a => { const o = at(a); return o < 0 ? m.u8(a) : b.getUint8(o); };
    f.i8 = a => { const o = at(a); return o < 0 ? m.i8(a) : b.getInt8(o); };
    f.u16 = a => { const o = at(a); return o < 0 ? m.u16(a) : b.getUint16(o, true); };
    f.i16 = a => { const o = at(a); return o < 0 ? m.i16(a) : b.getInt16(o, true); };
    f.u32 = a => { const o = at(a); return o < 0 ? m.u32(a) : b.getUint32(o, true); };
    f.i32 = a => { const o = at(a); return o < 0 ? m.i32(a) : b.getInt32(o, true); };
    f.w8 = (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else b.setUint8(o, v & 0xff); };
    f.w16 = (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else b.setUint16(o, v & 0xffff, true); };
    f.w32 = (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else b.setUint32(o, v >>> 0, true); };
    // the heap stays the memory's own (its break and sizes)
    for (const k of ['malloc', 'alloc', 'realloc', 'free']) f[k] = (...x) => m[k](...x);
    return f;
  }

  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32(a + 4), true);
    return dv.getFloat64(0, true);
  }

  // The decimals of a and b made as 008d3900 makes them (a first, then
  // b; the left parts of b, then a) and compared over their units 0..3
  // (0097d810 keeps the unit at its count). The frame keeps the STRINGs of
  // a and b for the caller to destroy.
  function headsDiffer(m, a, b) {
    const f = frame(m);
    fromInt(f, S_A, a);
    f.w32(S_A, VT_COPY);
    fromInt(f, S_B, b);
    f.w32(S_B, VT_COPY);
    left(f, S_B, S_C, 3);
    left(f, S_A, S_D, 3);
    const eq = equals(f, S_D, S_C);
    SP.destroy(f, S_D);
    SP.destroy(f, S_C);
    return { f, eq };
  }

  // 008d3900 (008c9240): once the tick reaches the double at 00c175e0
  // over MATCH +0xa0f48, each side whose manager (+0x444 of the squad)
  // is not human (+0x878 bit 0) may get a team event: 0x2217 when the
  // decimals of the manager's +0xd30 and +0xd2c differ in their first four
  // units, else by the goal difference (+0x884 less +0x888): 6 or more up,
  // 0x1ffc (15 scored or more) or 0x1ffb; 6 or more down, 0x1ffa (5 scored
  // or fewer) or 0x1ffb. An event already recent (MATCH::recent_event over
  // the ticks since the manager's +0x8ec) is not repeated. The event's
  // value is the manager's +0xd2c.
  function managerEvents(m, mt) {
    const limitTop = f64(m, 0x00c175e0), limitBottom = f64(m, mt + 0xa0f48);
    const g0 = () => m.u32(m.u32(mt + 0x88) + 0x444);
    const g1 = () => m.u32(m.u32(mt + 0x8c) + 0x444);
    const a = g0();
    const diff0 = (m.i32(a + 0x884) - m.i32(a + 0x888)) | 0;
    const c = g1();
    const diff1 = (m.i32(c + 0x884) - m.i32(c + 0x888)) | 0;
    const tick = m.i32(mt + 0xb0);
    if (tick < Mv.ftol(limitTop / limitBottom)) return;

    // One side: the code, or -1.
    const side = (g, diff) => {
      const h = g();
      if ((m.u8(h + 0x878) & 1) !== 0) return -1;
      const k = g();
      if (m.i32(k + 0xd30) !== m.i32(k + 0xd2c)) {
        const { f, eq } = headsDiffer(m, m.i32(h + 0xd30), m.i32(g() + 0xd2c));
        let code = -1;
        if (!eq && !A.recentEvent(m, mt, 0x2217, (m.i32(mt + 0xb0) - m.i32(g() + 0x8ec)) | 0)) code = 0x2217;
        destroyCopy(f, S_B);
        destroyCopy(f, S_A);
        return code;
      }
      let code;
      if (diff > 5) code = m.i32(h + 0x884) < 0xf ? 0x1ffb : 0x1ffc;
      else if (diff < -5) code = m.i32(h + 0x884) > 5 ? 0x1ffb : 0x1ffa;
      else return -1;
      return A.recentEvent(m, mt, code, (tick - m.i32(h + 0x8ec)) | 0) ? -1 : code;
    };
    const code0 = side(g0, diff0);
    const code1 = side(g1, diff1);
    if (s16(code0) > -1) EV.teamEvent(m, m.u32(mt + 0x88), code0, m.i32(g0() + 0xd2c), 0);
    if (s16(code1) > -1) EV.teamEvent(m, m.u32(mt + 0x8c), code1, m.i32(g1() + 0xd2c), 0);
  }

  const api = {
    managerEvents, fromInt, setInt, setLong, left, substring, copy, fromUnits, setUnits, destroyCopy, equals,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterStrings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
