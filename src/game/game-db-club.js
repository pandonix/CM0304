// W1-F: the CLUB table's classes (cm0304.exe 4.1.5) and what they share
// with NATION: the TEAM_CONTAINER base (constructor 00759a40, read
// 00752470), the small arrays the records fill (an "append" vf1 and its
// resize each), the club finance objects, the factory 00796830, and three
// stream reads leg F runs first (009742a0, 00974250, 009742f0).
//
// Read methods are (this, stream, a2, database, table +8, index, a6) as in
// game-db-small.js; they return 1, or 0 when a checked read fails.
//
// Locals: a local the original reads before it is sure to have written
// it (a temporary a failed read leaves as it was) sits at the original's
// frame offset from the entry esp (`frame`, not filled), so that a check
// that starts the port at the original's esp with the original's dead
// stack (keepDead) reads the same bytes. Counts the original reads into
// its own stream argument's slot start as the stream pointer (what that
// slot holds).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  // looked up when called: in a browser game-db-names.js loads later
  const stringsNew = (...a) => (node ? require('./game-db-names.js') : root.CMGameDbNames).stringsNew(...a);
  const SA = node ? require('../core/string-alloc.js') : root.CMStringAlloc;
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  const VERSION = 0x00d54f76;               // the global DATABASE +0xae
  const VT_STRING_CLIENT = 0x00ab53ac, VT_SHORT_DATE = 0x00ab53bc;
  const NEW_HANDLER_THIS = 0x00eecc70;

  // stream reads (W1-D's ports and the ones below): the result in al
  const r8 = (R, s, p) => R.call(0x009741a0, s, u32(p)) & 0xff;
  const r16 = (R, s, p) => R.call(0x009741b0, s, u32(p)) & 0xff;
  const r16b = (R, s, p) => R.call(0x009741e0, s, u32(p)) & 0xff;
  const r32 = (R, s, p) => R.call(0x00974210, s, u32(p)) & 0xff;
  const r32t = (R, s, p) => R.call(0x00974250, s, u32(p)) & 0xff;
  const rdbl = (R, s, p) => R.call(0x009742f0, s, u32(p)) & 0xff;
  const dbv = (R, db) => R.m.u16(u32(db + 0xae));
  const newMem = (R, n) => u32(R.call(0x009740c0, 0, n));
  const rawNew = (R, p) => R.call(0x0097ac30, u32(p));

  // the original's frame below the entry esp (R.sp): `size` bytes, not
  // filled; returns the entry esp
  function frame(R, size) { const e = R.sp; R.sp = u32(e - size); return e; }
  // a count read into the stream argument's slot: a local holding s
  function argSlot(R, s) { const p = R.alloca(4); R.m.w32(p, s); return p; }

  // msvcr71 realloc as the arrays call it (through the import, retried
  // through the new handler 00973fe0 while it fails for a non-zero size:
  // the stand-in never fails)
  function reallocRetry(R, p, n) {
    let q = R.realloc(p, n);
    while (q === 0 && n !== 0) { R.call(0x00973fe0, NEW_HANDLER_THIS); q = R.realloc(p, n); }
    return q;
  }
  // rep stosd / stosb with a count taken as unsigned (a negative count is
  // a fault in the original)
  function zero(R, p, bytes) {
    if (bytes < 0) throw new RangeError('rep stos with a negative count');
    R.m.fill(u32(p), bytes, 0);
  }

  // x87 helpers. _ftol (00a40030): the value truncated toward zero, low
  // dword of the 64-bit result (out of range or NaN: the integer
  // indefinite, low dword 0). Products are formed in double precision
  // (the game runs with the x87 precision control at 53 bits).
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(64, BigInt(t)) & 0xffffffffn) | 0;
  }
  const f32buf = new DataView(new ArrayBuffer(8));
  const asFloat = bits => { f32buf.setUint32(0, bits, true); return f32buf.getFloat32(0, true); };
  // fld dword / fstp dword of the same bits: a signalling NaN comes back
  // quiet
  function f32copy(bits) {
    bits = u32(bits);
    if ((bits & 0x7f800000) === 0x7f800000 && (bits & 0x007fffff) !== 0) bits = u32(bits | 0x00400000);
    return bits;
  }

  // -- stream reads ---------------------------------------------------------
  const bswap = v => u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24));
  // 009742a0 / 00974250: read 4 bytes (vf6) and swap them unless the
  // stream's order (+4) is 1; eax is the read's
  function readU32Swap(R, s, p) {
    const r = R.vcall(s, 0x18, u32(p), 4);
    if (R.m.u32(s + 4) !== 1) R.m.w32(p, bswap(R.m.u32(p)));
    return r;
  }
  // 009742f0: read a double (8 bytes); unless in stored order, the value
  // goes through x87 loads to 009740f0 (byte reversal) and back; al is the
  // read's
  function readF64(R, s, p) {
    const m = R.m;
    const ok = R.vcall(s, 0x18, u32(p), 8) & 0xff;
    if (m.u32(s + 4) !== 1) {
      const q64 = (lo, hi) => {      // fld qword / fstp qword: signalling NaN made quiet
        if ((hi & 0x7ff00000) === 0x7ff00000 && ((hi & 0xfffff) !== 0 || lo !== 0) && !(hi & 0x00080000)) hi = u32(hi | 0x00080000);
        return [lo, hi];
      };
      let [lo, hi] = q64(m.u32(p), m.u32(p + 4));
      [lo, hi] = q64(bswap(hi), bswap(lo));
      m.w32(p, lo); m.w32(p + 4, hi);
    }
    return ok;
  }

  // -- arrays ---------------------------------------------------------------
  // A byte-counted array: +4 data, +8 count (signed byte, unsigned for
  // the PAVLANGUAGE and float arrays). resize(n, clear): data realloc'd
  // to n elements; with clear, the elements from the old count to n are
  // zeroed. append(v): resize to count + 1, store, count + 1; returns the
  // new count - 1 (as an unsigned byte, then minus 1).
  function resizeBy(R, a, n, clear, size, signed) {
    const m = R.m;
    const k = signed ? s8(n) : n & 0xff;
    const p = reallocRetry(R, m.u32(a + 4), u32(k * size));
    m.w32(a + 4, p);
    if (clear & 0xff) {
      const c = signed ? s8(m.u8(a + 8)) : m.u8(a + 8);
      if (k - c !== 0) zero(R, u32(p + c * size), (k - c) * size);
    }
  }
  function appendBy(R, a, resize, size, signed, vals, ret) {
    const m = R.m, E = R.sp, regs = R.regs, k = (m.u8(a + 8) + 1) & 0xff;
    // esi saved, 0 and the new count pushed; every caller of this shape
    // enters the resize at E-0x10
    if (regs && regs.esi !== undefined && regs.esi !== null) m.w32(u32(E - 4), regs.esi);
    m.w32(u32(E - 8), 0); m.w32(u32(E - 0xc), k); m.w32(u32(E - 0x10), ret);
    R.sp = u32(E - 0x10); if (regs) R.regs = Object.assign({}, regs, { esi: u32(a) });
    try { R.call(resize, a, k, 0); } finally { R.sp = E; R.regs = regs; }
    const c = signed ? s8(m.u8(a + 8)) : m.u8(a + 8);
    const at = u32(m.u32(a + 4) + c * size);
    vals.forEach((v, j) => m.w32(at + 4 * j, v));
    const n = (m.u8(a + 8) + 1) & 0xff;
    m.w8(a + 8, n);
    return u32(n - 1);
  }
  // 0075e0e0: append with a byte capacity at +0xc, grown by 10 (0075b020:
  // the same grown by 5)
  function appendCap10(R, a, v, step = 10) {
    const m = R.m;
    let cap = m.u8(a + 0xc);
    if (m.u8(a + 8) === cap) {
      cap = (cap + step) & 0xff;
      m.w8(a + 0xc, cap);
      m.w32(a + 4, reallocRetry(R, m.u32(a + 4), u32(s8(cap) * 4)));
    }
    m.w32(u32(m.u32(a + 4) + s8(m.u8(a + 8)) * 4), v);
    const n = (m.u8(a + 8) + 1) & 0xff;
    m.w8(a + 8, n);
    return u32(n - 1);
  }
  // 00402380: resize a u16 array (through 00401050)
  function resizeU16(R, a, n, clear) {
    const m = R.m;
    const k = s8(n);
    const p = u32(R.call(0x00401050, NEW_HANDLER_THIS, m.u32(a + 4), u32(k * 2)));
    m.w32(a + 4, p);
    if (clear & 0xff) {
      const c = s8(m.u8(a + 8));
      if (k - c !== 0) zero(R, u32(p + c * 2), (k - c) * 2);
    }
  }
  // 0075e290: the 8-slot ring of u16 (T_LOOP_ARRAY): +4 data (made on
  // first use), +8 count, +0xc start; a ninth value drops the oldest
  function ringPush(R, a, v) {
    const m = R.m;
    if (m.u32(a + 4) === 0) R.call(0x00402380, a, 8, 0);
    if (m.u8(a + 8) === 8) {
      let st = (m.u8(a + 0xc) + 1) & 0xff;
      m.w8(a + 0xc, st);
      if (st === 8) m.w8(a + 0xc, 0);
      m.w8(a + 8, 7);
    }
    let at = (m.u8(a + 0xc) + m.u8(a + 8)) & 0xff;
    if (s8(at) >= 8) at = (at + 0xf8) & 0xff;
    m.w16(u32(m.u32(a + 4) + s8(at) * 2), v & 0xffff);
    m.w8(a + 8, (m.u8(a + 8) + 1) & 0xff);
  }
  // 009cddf0: resize a word-counted array of dwords (+8 count, signed)
  function resizeW(R, a, n, clear) {
    const m = R.m;
    const k = s16(n);
    const p = reallocRetry(R, m.u32(a + 4), u32(k * 4));
    m.w32(a + 4, p);
    if (clear & 0xff) {
      const c = s16(m.u16(a + 8));
      if (k - c !== 0) zero(R, u32(p + c * 4), (k - c) * 4);
    }
  }
  // 0099bee0: append to it
  function appendW(R, a, v) {
    const m = R.m;
    R.call(0x009cddf0, a, (m.u16(a + 8) + 1) & 0xffff, 0);
    m.w32(u32(m.u32(a + 4) + s16(m.u16(a + 8)) * 4), v);
    m.w16(a + 8, (m.u16(a + 8) + 1) & 0xffff);
    return u32(s16(m.u16(a + 8)) - 1);
  }
  // 0099bf90: append with a word capacity at +0xc, grown by 1 (0075e4f0:
  // the same grown by 10)
  function appendWCap(R, a, v, step = 1) {
    const m = R.m;
    const cap = m.u16(a + 0xc);
    if (m.u16(a + 8) === cap) {
      const c2 = (cap + step) & 0xffff;
      m.w16(a + 0xc, c2);
      m.w32(a + 4, reallocRetry(R, m.u32(a + 4), u32(s16(c2) * 4)));
    }
    m.w32(u32(m.u32(a + 4) + s16(m.u16(a + 8)) * 4), v);
    m.w16(a + 8, (m.u16(a + 8) + 1) & 0xffff);
    return u32(s16(m.u16(a + 8)) - 1);
  }

  // -- small objects --------------------------------------------------------
  // 007995a0: three dwords 1, 2, 3
  function oneTwoThree(R, p) { R.m.w32(p, 1); R.m.w32(p + 4, 2); R.m.w32(p + 8, 3); return p; }
  // 00799140 (this, stream, database): three ints; from database version
  // 0x61 read as u32 (00974250), before as s16 (into the stream
  // argument's slot, sign-extended); al = the reads' results anded
  function threeInts(R, o, s, db) {
    const m = R.m;
    if (dbv(R, db) >= 0x61) {
      let b = r32t(R, s, o) & 1;
      b &= r32t(R, s, o + 4);
      b &= r32t(R, s, o + 8);
      return b;
    }
    const t = argSlot(R, s);
    try {
      let b = r16(R, s, t) & 1;
      m.w32(o, s16(m.u16(t)));
      b &= r16(R, s, t);
      m.w32(o + 4, s16(m.u16(t)));
      b &= r16(R, s, t);
      m.w32(o + 8, s16(m.u16(t)));
      return b;
    } finally { R.sp = u32(t + 4); }
  }
  // the dead stack 007ced80 leaves, entered at E: a later frame copies some
  // of it into the heap (a round of 0088f710). Only for callers that keep
  // the registers and the stack pointer (R.regs).
  function nodeLeft(m, E, regs, own) {
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    if (regs.esi !== undefined && regs.esi !== null) w(4, regs.esi);
    if (own & 0xff) { w(8, 4); w(0xc, 0x007ceda0); }
  }
  // the node 006c5840 (entered at R.sp) makes, with its frame (an exception
  // record, the node, esi) for the same callers
  function newNode(R, l, p, own) {
    const m = R.m, E = R.sp, regs = R.regs, first = m.u16(l) === 0;
    const w = (o, v) => m.w32((E - o) >>> 0, v >>> 0);
    if (regs) {
      w(4, 0xffffffff); w(8, 0x00a6cca6);
      if (m.segments.some(g => g.base === 0x0efe0000)) w(0xc, m.u32(0x0efe0000));
      if (regs.esi !== undefined && regs.esi !== null) w(0x14, regs.esi);
      w(0x18, 0xc); w(0x1c, first ? 0x006c5866 : 0x006c58ae);
    }
    R.sp = u32(E - 0x1c);
    const q = newMem(R, 0xc);
    R.sp = E;
    if (!regs) return q === 0 ? 0 : u32(R.call(0x007ced80, q, p, own));
    w(0x10, q); w(4, first ? 0 : 1);
    if (q === 0) return 0;
    w(0x18, own); w(0x1c, p); w(0x20, first ? 0x006c588a : 0x006c58d2);
    R.sp = u32(E - 0x20); R.regs = Object.assign({}, regs, { esi: l });
    try { return u32(R.call(0x007ced80, q, p, own)); } finally { R.sp = E; R.regs = regs; }
  }
  // 007ced80 (this, p, own): a list node: +8 / +4 links 0; +0 the value:
  // with `own` a new 4-byte copy of *p, else p itself
  function nodeNew(R, o, p, own) {
    const m = R.m;
    m.w32(o + 8, 0); m.w32(o + 4, 0);
    if (own & 0xff) {
      const E = R.sp;
      R.sp = u32(E - 0xc);                 // esi and the size pushed
      const q = newMem(R, 4);
      R.sp = E;
      m.w32(o, q);
      if (q !== 0) m.w32(q, m.u32(p));
      return o;
    }
    m.w32(o, p);
    return o;
  }
  // 006c5840 (this = list: +0 u16 count, +4 head, +8 tail; p, own): a new
  // node (007ced80) at the tail; returns its value word, 0 when no node
  function listAdd(R, l, p, own) {
    const m = R.m;
    let node;
    if (m.u16(l) === 0) {
      node = newNode(R, l, p, own);
      m.w32(l + 4, node);
      if (node === 0) return 0;
    } else {
      const nn = newNode(R, l, p, own);
      m.w32(m.u32(l + 8) + 4, nn);
      const tail = m.u32(l + 8);
      const nx = m.u32(tail + 4);
      if (nx === 0) return 0;
      m.w32(nx + 8, tail);
      node = m.u32(m.u32(l + 8) + 4);
    }
    m.w16(l, (m.u16(l) + 1) & 0xffff);
    m.w32(l + 8, node);
    return m.u32(node);
  }
  // 007a5500 (this, stream, database): u32, u32, a SHORT_DATE (vf4), u8;
  // 1, or 0 at the first failure
  function datedRecord(R, o, s) {
    if (!r32(R, s, o)) return 0;
    if (!r32(R, s, o + 4)) return 0;
    if (!(R.vcall(u32(o + 8), 0x10, s) & 0xff)) return 0;
    return r8(R, s, o + 0x10) ? 1 : 0;
  }
  // 00787900 (this, stream): bytes +1, +0, +2, +3 and a u32 at +4
  function fiveFields(R, o, s) {
    if (!r8(R, s, o + 1) || !r8(R, s, o) || !r8(R, s, o + 2) || !r8(R, s, o + 3)) return 0;
    return r32(R, s, o + 4) ? 1 : 0;
  }
  // 0075b780 (this, stream): u8, u8, u16 (009741e0); eax 1 or 0
  function smallTriple(R, o, s) {
    if (!r8(R, s, o) || !r8(R, s, o + 1) || !r16b(R, s, o + 2)) return 0;
    return 1;
  }

  // -- the factory 00796830 and its two classes run in save 222 --------------
  // 00796830 (type): by the type byte (signed; 0..9) a new object, its
  // vftable or constructor; 0 for 2 and anything else
  function factory(R, _, type) {
    const m = R.m;
    const t = s8(type & 0xff);
    const plain = (n, vt, b4) => {
      const p = newMem(R, n);
      if (p === 0) return 0;
      m.w32(p, vt);
      if (b4) m.w8(p + 4, 0);
      return p;
    };
    const made = (n, ctor) => {
      const p = newMem(R, n);
      return p === 0 ? 0 : u32(R.call(ctor, p));
    };
    switch (u32(t) > 9 ? -1 : t) {
      case 0: return plain(0xc, 0x00c1cd04, true);
      case 1: return plain(8, 0x00c1cbfc, true);
      case 3: return made(0x14, 0x007966f0);
      case 4: return made(0x18, 0x00796720);
      case 5: return plain(0x10, 0x00c1cc80, false);
      case 6: return plain(0x14, 0x00c1ccac, false);
      case 7: return plain(0x10, 0x00c1cc54, false);
      case 8: return plain(8, 0x00c1cc28, true);
      case 9: return made(0x44, 0x00795ef0);
      default: return 0;
    }
  }
  // 007966f0 / 00796720 (no ledger rows: not functions of their own in the
  // export) the constructors of the factory's types 3 and 4: a vftable, an
  // embedded date object (vftable 00add61c, resp. 00ab53bc) with year 1900
  // and day 0, the rest 0. Not run in save 222.
  function type3New(R, p) {
    const m = R.m;
    m.w32(p, 0x00c1cd30); m.w16(p + 0xe, 0x76c); m.w16(p + 0xc, 0);
    m.w32(p + 8, 0x00add61c); m.w8(p + 0x10, 0); m.w32(p + 4, 0);
    return p;
  }
  function type4New(R, p) {
    const m = R.m;
    m.w32(p, 0x00c1cd5c); m.w32(p + 0x10, 0x00ab53bc); m.w16(p + 0x16, 0x76c); m.w16(p + 0x14, 0);
    return p;
  }
  // 00795e90 (no ledger row: not a function of its own in the export) the
  // vf1 of the factory's types 1 and 8 (stream): a byte at +4; eax =
  // (read ok)
  function byteInfoRead(R, o, s) { return r8(R, s, o + 4) ? 1 : 0; }
  // 007962c0 NEXT_SALE_PERCENTAGE_INFO vf1 (stream): u32 +4, u32 +8, u8
  // +0xc, u8 +0xd; then eax = (+0xd != 0)
  function nextSaleRead(R, o, s) {
    if (!r32(R, s, o + 4) || !r32(R, s, o + 8) || !r8(R, s, o + 0xc) || !r8(R, s, o + 0xd)) return 0;
    return R.m.u8(o + 0xd) !== 0 ? 1 : 0;
  }
  // 00796420 factory type 6 vf1 (stream): u32 +4, +8, +0xc, u8 +0x10,
  // +0x11, +0x12; al = the last read's result. Not run in save 222.
  function type6Read(R, o, s) {
    for (const k of [4, 8, 0xc]) if (!r32(R, s, o + k)) return 0;
    if (!r8(R, s, o + 0x10) || !r8(R, s, o + 0x11)) return 0;
    return r8(R, s, o + 0x12) ? 1 : 0;
  }
  // 00796540 factory type 0 vf1 (stream): u8 +4; from version 0x6f
  // (global, unsigned) u32 +8; 1. Not run in save 222.
  function type0Read(R, o, s) {
    if (!r8(R, s, o + 4)) return 0;
    if (R.m.u16(VERSION) >= 0x6f && !r32(R, s, o + 8)) return 0;
    return 1;
  }
  // 00796050 (W1-Z3) PLAYER_FIRST_OPTION_INFO vf1, the factory's type 4
  // (stream): u32 +4, +8, +0xc, then the date at +0x10 through its vf
  // +0x10; al = (that read's al != 0). Not run in save 222 (the option
  // lists are empty in 2003 saves).
  function firstOptionRead(R, o, s) {
    for (const k of [4, 8, 0xc]) if (!r32(R, s, o + k)) return 0;
    return (R.vcall(u32(o + 0x10), 0x10, s) & 0xff) ? 1 : 0;
  }
  // 00795ef0 STARTING_PLAYER_RECORD_INFO constructor (0x44)
  function startingRecordNew(R, p) {
    const m = R.m;
    m.w32(p, 0x00c1ccd8);
    rawNew(R, p + 8); rawNew(R, p + 0x14); rawNew(R, p + 0x28); rawNew(R, p + 0x34);
    m.w32(p + 0x24, 0xffffffff); m.w32(p + 4, 0xffffffff);
    m.w16(p + 0x40, 0); m.w16(p + 0x20, 0);
    return p;
  }
  // 007965c0 its vf1 (stream): u32 +4, u16 +0x20, u32 +0x24, u16 +0x40;
  // from version 0x8e (the global DATABASE) four strings
  function startingRecordRead(R, o, s) {
    if (!r32(R, s, o + 4) || !r16(R, s, o + 0x20) || !r32(R, s, o + 0x24) || !r16(R, s, o + 0x40)) return 0;
    if (R.m.u16(VERSION) >= 0x8e) {
      for (const k of [8, 0x14, 0x28, 0x34]) if (!(R.vcall(u32(o + k), 8, s) & 0xff)) return 0;
    }
    return 1;
  }

  // -- finance --------------------------------------------------------------
  // 00755360 CLUB_FINANCE constructor (0x1e8): vftable, four inner
  // tables (vftable 00c12128) and everything else 0
  function financeNew(R, p) {
    const m = R.m;
    m.w32(p, 0x00c12594);
    m.w32(p + 8, 0);
    for (let k = 0x98; k <= 0xe4; k += 4) m.w32(p + k, 0);
    for (let k = 0xec; k <= 0x18c; k += 4) m.w32(p + k, 0);
    for (let k = 0x194; k <= 0x1e0; k += 4) m.w32(p + k, 0);
    for (const k of [0x94, 0xe8, 0x13c, 0x190]) m.w32(p + k, 0x00c12128);
    return p;
  }
  // 0077a930 (stream): the inner table: 18 u32 (+4..+0x24, +0x2c..+0x4c)
  // and from version 0x70 (global) one more at +0x50
  function financeTableRead(R, o, s) {
    for (const k of [4, 8, 0xc, 0x10, 0x14, 0x18, 0x1c, 0x20, 0x24, 0x2c, 0x30, 0x34, 0x38, 0x3c, 0x40, 0x44, 0x48, 0x4c]) {
      if (!r32(R, s, o + k)) return 0;
    }
    if (R.m.u16(VERSION) > 0x6f && !r32(R, s, o + 0x50)) return 0;
    return 1;
  }
  // 00776640 CLUB_FINANCE_BASE vf2 (stream, database, club): u32 +4; for
  // versions 0x23..0x25 one more u32 dropped; +8 = club when 0 and club
  // given
  function financeBaseRead(R, o, s, db, club) {
    if (!r32(R, s, o + 4)) return 0;
    const v = dbv(R, db);
    if (v > 0x22 && v < 0x26) {
      const t = argSlot(R, s);
      try { if (!r32(R, s, t)) return 0; } finally { R.sp = u32(t + 4); }
    }
    if (club !== 0 && R.m.u32(o + 8) === 0) R.m.w32(o + 8, club);
    return 1;
  }
  // 0077cfb0 CLUB_FINANCE vf2 (stream, database, club)
  function financeRead(R, o, s, db, club) {
    const m = R.m;
    for (const k of [0x10, 0xc, 0x18, 0x1c, 0x20, 0x24, 0x28, 0x2c, 0x30, 0x34, 0x40, 0x44, 0x48, 0x4c, 0x50, 0x54, 0x58, 0x5c]) {
      if (!r32(R, s, o + k)) return 0;
    }
    if (dbv(R, db) > 0x4f) { if (!r32(R, s, o + 0x64)) return 0; } else m.w32(o + 0x64, 0);
    if (!r8(R, s, o + 0x68) || !r8(R, s, o + 0x69)) return 0;
    for (const k of [0x70, 0x74, 0x78, 0x7c, 0x60, 0x38, 0x80, 0x6c]) if (!r32(R, s, o + k)) return 0;
    for (const k of [0x94, 0xe8, 0x190, 0x13c]) if (!(R.call(0x0077a930, u32(o + k), s) & 0xff)) return 0;
    if (!r32(R, s, o + 0x84)) return 0;
    if (!rdbl(R, s, o + 0x88)) return 0;
    if (!r8(R, s, o + 0x90)) return 0;
    if (!r32(R, s, o + 0x14)) return 0;
    if (!r8(R, s, o + 0x1e4)) return 0;
    if (dbv(R, db) > 0x46 && !r8(R, s, o + 0x1e5)) return 0;
    if (dbv(R, db) > 0x72 && !r8(R, s, o + 0x91)) return 0;
    return R.call(0x00776640, o, s, db, club);
  }

  // -- TEAM_CONTAINER ---------------------------------------------------------
  // 00759a40 (this, flag): the TEAM_CONTAINER part (0x70): three strings,
  // the colour, id and pair arrays, +0x10 = flag
  function teamNew(R, p, flag) {
    const m = R.m;
    m.w32(p + 0xc, VT_STRING_CLIENT);
    m.w32(p, 0x00c127bc); m.w32(p + 0xc, 0x00c127ac);
    stringsNew(R, p, 0x00a763ce, true, [0x14, 0x24, 0x34], [0x00759a80, 0x00759a8d, 0x00759a9a]);
    m.w32(p + 0x44, 0); m.w8(p + 0x48, 0); m.w32(p + 0x40, 0x00c124b8);
    m.w32(p + 0x5c, 0); m.w8(p + 0x60, 0); m.w32(p + 0x58, 0x00aca3cc);
    m.w32(p + 0x68, 0); m.w8(p + 0x6c, 0); m.w32(p + 0x64, 0x00c124e4);
    m.w8(p + 0x10, flag & 0xff);
    m.w32(p + 0x4c, 0); m.w32(p + 0x50, 0); m.w32(p + 0x54, 0);
    return p;
  }
  // 00752470 TEAM_CONTAINER vf3: a byte at +0x10, u8 +0x20, u8 +0x30, two
  // strings, colour pairs (0079cb90 into a local triple) into +0x40; with
  // a6, ids into +0x58 and pairs (00787900) into +0x64; then the record's
  // ids (0071d0b0); al = that result != 0
  function teamRead(R, o, s, _a2, db, a4, i, a6) {
    const m = R.m;
    const e = frame(R, 0x2c);
    const L = k => u32(e - 0x2c + k);
    const cnt = argSlot(R, s);
    try {
      m.w32(L(0x20), 0); m.w32(L(0x24), 0); m.w32(L(0x28), 0);
      m.w8(L(0x1b), 0); m.w8(L(0x1a), 0); m.w32(L(0x1c), 0); m.w8(L(0x19), 0); m.w8(L(0x18), 0xff);
      if (!r8(R, s, L(0x13))) return 0;
      m.w8(o + 0x10, m.u8(L(0x13)));
      if (!r8(R, s, o + 0x20) || !r8(R, s, o + 0x30)) return 0;
      if (!(R.vcall(u32(o + 0x14), 8, s) & 0xff)) return 0;
      if (!(R.vcall(u32(o + 0x24), 8, s) & 0xff)) return 0;
      if (!r8(R, s, cnt)) return 0;
      for (let k = 0; k < s8(m.u8(cnt)); k++) {
        if (!(R.call(0x0079cb90, L(0x20), s) & 0xff)) return 0;
        R.vcall(u32(o + 0x40), 4, m.u32(L(0x20)), m.u32(L(0x24)), m.u32(L(0x28)));
      }
      if (a6 & 0xff) {
        if (!r8(R, s, cnt)) return 0;
        for (let k = 0; k < s8(m.u8(cnt)); k++) {
          if (!r32(R, s, L(0x14))) return 0;
          R.vcall(u32(o + 0x58), 4, m.u32(L(0x14)));
        }
        if (!r8(R, s, cnt)) return 0;
        for (let k = 0; k < s8(m.u8(cnt)); k++) {
          if (!(R.call(0x00787900, L(0x18), s) & 0xff)) return 0;
          R.vcall(u32(o + 0x64), 4, m.u32(L(0x18)), m.u32(L(0x1c)));
        }
      }
      return (R.call(0x0071d0b0, o, s, 0, db, a4, i, a6) & 0xff) ? 1 : 0;
    } finally { R.sp = e; }
  }
  // 00752b10 (id): the element of the +0x58 array (vf9 by byte index)
  // whose +0x20 is id; 0 when none. The index goes as a dword whose upper
  // bytes are the saved ecx (this). Not run in save 222 (no ledger row).
  function teamFind(R, o, id) {
    const m = R.m;
    let b = 0;
    if (s8(m.u8(o + 0x60)) <= 0) return 0;
    do {
      const p = u32(R.vcall(u32(o + 0x58), 0x24, u32((o & 0xffffff00) | b)));
      if (m.u32(p + 0x20) === u32(id)) return p;
      b = (b + 1) & 0xff;
    } while (s8(b) < s8(m.u8(o + 0x60)));
    return 0;
  }

  // the same with the original's frame (the registers it saves where the
  // calling port knows them, its counter, the call's argument and return
  // address): 0088f710 copies some of what is left there
  function teamFramed(R, o, id) {
    const m = R.m, E = R.sp, old = R.regs, r = old || {};
    const put = (a, v) => { if (v !== undefined && v !== null) m.w32(u32(E - a), v); };
    put(4, o); put(8, r.ebx); put(0xc, r.ebp); put(0x10, r.esi); put(0x14, r.edi);
    m.w8(u32(E - 4), 0);
    let p = 0;
    R.sp = u32(E - 0x1c);
    try {
      for (let b = 0; s8(b) < s8(m.u8(u32(o + 0x60))); b = (b + 1) & 0xff) {
        const k = u32((o & 0xffffff00) | b);
        m.w32(u32(E - 4), k); m.w32(u32(E - 0x18), k); m.w32(u32(E - 0x1c), 0x00752b3c);
        R.regs = Object.assign({}, r, { esi: u32(o + 0x58), edi: u32(o), ebp: u32(id) });
        const x = u32(R.vcall(u32(o + 0x58), 0x24, k));
        if (m.u32(u32(x + 0x20)) === u32(id)) { p = x; break; }
        m.w8(u32(E - 4), b + 1);
      }
    } finally { R.sp = E; R.regs = old; }
    return p;
  }

  // -- CLUB --------------------------------------------------------------------
  // 0075b320 CLUB constructor (0x138)
  function clubNew(R, p) {
    const m = R.m;
    R.call(0x00759a40, p, 0);
    m.w32(p, 0x00c12ae4); m.w32(p + 0xc, 0x00c12ad4);
    rawNew(R, p + 0x70); rawNew(R, p + 0x7c); rawNew(R, p + 0x8c);
    m.w32(p + 0xb8, 0x00adb57c); m.w32(p + 0xbc, 0); m.w8(p + 0xc0, 0);
    m.w32(p + 0xc4, 0x00adb57c); m.w32(p + 0xc8, 0); m.w8(p + 0xcc, 0);
    m.w32(p + 0xe0, 0); m.w16(p + 0xe4, 0); m.w32(p + 0xdc, 0x00c12a14);
    m.w32(p + 0xec, 0); m.w8(p + 0xf0, 0); m.w32(p + 0xe8, 0x00c12a44);
    R.call(0x007995a0, u32(p + 0xf4));
    m.w32(p + 0x104, 0); m.w16(p + 0x108, 0); m.w16(p + 0x10c, 0); m.w32(p + 0x100, 0x00c129e8);
    m.w32(p + 0x118, 0); m.w32(p + 0x11c, 0); m.w32(p + 0x120, 0); m.w16(p + 0x114, 0);
    m.w32(p + 0x128, 0); m.w8(p + 0x12c, 0); m.w8(p + 0x130, 0); m.w32(p + 0x124, 0x00c12aa4);
    m.w32(p + 0xa8, 0x2710); m.w32(p + 0xb0, 0x2710); m.w32(p + 0xac, 0x2710);
    m.w32(p + 0xd0, 0); m.w32(p + 0xd4, 0); m.w32(p + 0xb4, 0); m.w32(p + 0xd8, 0);
    m.w8(p + 0x110, 0); m.w8(p + 0xa2, 0); m.w8(p + 0xa5, 0);
    m.w8(p + 0xa3, 1); m.w8(p + 0x134, 0x64);
    return p;
  }

  // the reference value of the club's +0x58 entries 0 or 2 (+0x48), else
  // 1500 (007582f7 / 0075833c)
  function refValue(R, o) {
    let p = u32(teamFind(R, o, 0));                 // (00752b10)
    if (p === 0) p = u32(teamFind(R, o, 2));
    return p === 0 ? 0x5dc : s16(R.m.u16(p + 0x48));
  }

  // 007581e0 CLUB vf3
  function clubRead(R, o, s, a2, db, a4, i, a6) {
    const m = R.m;
    const e = frame(R, 0x38);
    const L = k => u32(e - 0x38 + k);
    const cnt = argSlot(R, s);                  // [esp+0x3c]
    try {
      r32(R, s, o + 0x9c);
      if (dbv(R, db) >= 0x3c) {
        r8(R, s, o + 0x88);
        R.vcall(u32(o + 0x7c), 8, s);
        r8(R, s, o + 0x98);
        R.vcall(u32(o + 0x8c), 8, s);
        r8(R, s, o + 0xa0);
        r8(R, s, o + 0xa1);
        let b = s8(m.u8(o + 0xa0));
        if (b <= 0 || b > 0x14) m.w8(o + 0xa0, 1);
        b = s8(m.u8(o + 0xa1));
        if (b <= 0 || b > 0x14) m.w8(o + 0xa1, 1);
      }
      if (a6 & 0xff) {
        r8(R, s, o + 0xa3);
        if (m.u8(o + 0xa3) === 0) m.w8(o + 0xa3, 2);
        r32(R, s, o + 0xa8);
        r32(R, s, o + 0xac);
        if (m.i32(o + 0xac) < 0x5dc) m.w32(o + 0xac, 0x5dc);
        r32(R, s, o + 0xb0);
        const old = m.i32(o + 0xb0);
        if (old < 1) {
          const t = ftol(m.i32(o + 0xa8) * 1.25);
          if (old < t) m.w32(o + 0xb0, t);
          if (m.i32(o + 0xb0) < ftol(refValue(R, o) * 2.5)) m.w32(o + 0xb0, ftol(refValue(R, o) * 2.5));
        }
        if (m.i32(o + 0xb0) < 0x2710) m.w32(o + 0xb0, 0x2710);
        r8(R, s, o + 0xa4);
        r8(R, s, o + 0xa5);
        if (dbv(R, db) < 0x59) m.w8(o + 0xa5, 0);
        r32(R, s, o + 0xb4);
        r16(R, s, L(0x1c));                     // read and not used
        r8(R, s, cnt);
        for (let k = 0; k < s8(m.u8(cnt)); k++) {
          r32(R, s, L(0x20));
          R.vcall(u32(o + 0xb8), 4, m.u32(L(0x20)));
        }
        r8(R, s, cnt);
        for (let k = 0; k < s8(m.u8(cnt)); k++) {
          r32(R, s, L(0x20));
          R.vcall(u32(o + 0xc4), 4, m.u32(L(0x20)));
        }
        r8(R, s, L(0x13));
        const ft = s8(m.u8(L(0x13)));
        if (ft === 0) {
          const p = newMem(R, 0xc);
          if (p !== 0) { m.w32(p, 0x00c12134); m.w32(p + 8, 0); }
          m.w32(o + 0xd0, p);
        } else if (ft === 1) {
          const p = newMem(R, 0x1e8);
          m.w32(o + 0xd0, p === 0 ? 0 : u32(R.call(0x00755360, p)));
        } else m.w32(o + 0xd0, 0);
        const fin = m.u32(o + 0xd0);
        if (fin !== 0) R.vcall(fin, 8, s, db, o);
        r32(R, s, o + 0xd4);
        if (m.u32(o + 0xd4) !== 0) {
          const p = newMem(R, 0x14);
          if (p !== 0) { m.w32(p + 8, VT_SHORT_DATE); m.w16(p + 0xe, 0x76c); m.w16(p + 0xc, 0); }
          m.w32(o + 0xd4, p);
          R.call(0x007a5500, p, s, db);
        }
        r16(R, s, L(0x14));
        for (let k = 0; k < s16(m.u16(L(0x14))); k++) {
          r32(R, s, L(0x2c));
          R.call(0x006c5840, u32(o + 0x114), L(0x2c), 1);
        }
        if (dbv(R, db) >= 0x1e) {
          if (!r16(R, s, L(0x24))) return 0;
        } else {
          if (!r8(R, s, cnt)) return 0;
          m.w16(L(0x24), s8(m.u8(cnt)) & 0xffff);
        }
        for (let k = 0; k < s16(m.u16(L(0x24))); k++) {
          if (!r8(R, s, L(0x30))) return 0;
          const p = u32(R.call(0x00796830, 0, m.u32(L(0x30))));
          if (p === 0) return 0;
          if (R.vcall(p, 4, s) & 0xff) R.vcall(u32(o + 0xdc), 4, p);
        }
        if (!r8(R, s, L(0x12))) return 0;
        for (let k = 0; k < s8(m.u8(L(0x12))); k++) {
          const p = newMem(R, 8);
          if (p === 0) return 0;
          m.w32(p, 0);
          if (!r32(R, s, p) || !r8(R, s, p + 5) || !r8(R, s, p + 4)) return 0;
          R.vcall(u32(o + 0xe8), 4, p);
        }
        R.call(0x00799140, u32(o + 0xf4), s, db);
        if (dbv(R, db) >= 0x1d) {
          if (!r16(R, s, L(0x18))) return 0;
          for (let k = 0; k < s16(m.u16(L(0x18))); k++) {
            if (!r32(R, s, L(0x34))) return 0;
            R.vcall(u32(o + 0x100), 4, m.u32(L(0x34)));
          }
        }
        if (dbv(R, db) >= 0x37) {
          if (!r8(R, s, cnt)) return 0;
          for (let k = 0; k < s8(m.u8(cnt)); k++) {
            const p = newMem(R, 0xc);
            if (p === 0) return 0;
            m.w32(p, VT_SHORT_DATE); m.w16(p + 6, 0x76c); m.w16(p + 4, 0);
            if (!(R.vcall(p, 0x10, s) & 0xff)) return 0;
            if (!r8(R, s, p + 8)) return 0;
            R.vcall(u32(o + 0x124), 4, p);
          }
        }
        if (dbv(R, db) >= 0x57) { if (!r8(R, s, o + 0x134)) return 0; } else m.w8(o + 0x134, 0x64);
        m.w32(o + 0xd8, 0xffffffff);
        if (dbv(R, db) >= 0x64) r32(R, s, o + 0xd8);
      }
      if (a2 & 0xff) R.call(0x00752470, o, s, 0, db, a4, i, a6);
      R.vcall(m.u32(m.u32(u32(db + 0x14))), 0xc, o, i, 1);
      if (o !== 0) m.w32(o + 8, i);
      return 1;
    } finally { R.sp = e; }
  }

  // 007a1b80 LEAGUE_BODY_CLUB constructor (0x144: a CLUB and three fields)
  function leagueClubNew(R, p) {
    const m = R.m;
    R.call(0x0075b320, p);
    m.w32(p + 0x138, 0); m.w8(p + 0x140, 0);
    m.w32(p, 0x00c1e31c); m.w32(p + 0xc, 0x00c1e308);
    m.w32(p + 0x13c, 0xffffffff);
    return p;
  }
  // 007a1c10 LEAGUE_BODY_CLUB vf3: u32 +0x138, u32 +0x13c, u8 +0x140,
  // then the CLUB read with a2 0 and the TEAM_CONTAINER read; 1. Both
  // are entered where the original enters them (4 saved registers, 6
  // arguments, the return address below the entry esp): their frame
  // locals are read before they are set when a read fails
  function leagueClubRead(R, o, s, _a2, db, a4, i, a6) {
    if (!r32(R, s, o + 0x138) || !r32(R, s, o + 0x13c) || !r8(R, s, o + 0x140)) return 0;
    const E = R.sp;
    try {
      R.sp = u32(E - 0x2c);
      R.call(0x007581e0, o, s, 0, db, a4, i, a6);
      R.sp = u32(E - 0x2c);
      R.call(0x00752470, o, s, 0, db, a4, i, a6);
    } finally { R.sp = E; }
    return 1;
  }

  // -- the F table instances ---------------------------------------------------
  // The five table functions are the W1-E template (game-db-table.js;
  // tools/game-oracle/w1f_template_check.py checks them in the exe) with
  // these type-0 cases (not added to game-db-table.js INSTANCES: W1-E's
  // test counts 20 there). They run as the template with the original's
  // stack depths at the constructor and read calls: the loop body's esp
  // T, the constructor entered at T - 4 (T - 8 with an argument), the read
  // method at T - 0x1c (6 arguments and the return address), so that the
  // read methods' frame locals (game-db-club.js `frame`) sit where the
  // original's do relative to the template.
  const F_INSTANCES = {
    0x00743220: [0x44, 0x004b32c0],          // CITY
    0x00742e10: [0x138, 0x0075b320],         // CLUB
    0x00743620: [0x68, 0x00401760],          // COMP
    0x00744a20: [0x1ec, 0x0075e720],         // NATION
    0x00745e40: [0x4c, 0x00793310],          // STADIUM
  };
  // types 1..12 as in game-db-table.js TYPES
  const TYPES = [null, [0x100, 0x00791550, 1, true], [0x16c, 0x0076e5f0, 1, true], [0x1a4, 0x0079a2f0, 1, true],
    [0xe0, 0x00798010, 1, true], [0x38, 0x00721ef0, null, false], [0x20, 0x00723220, 1, true],
    [0x30, 0x00401680, 1, true], [0xf0, 0x00726de0, 1, true], [0x2a4, 0x00771c90, 1, true],
    [0xd0, 0x00752240, null, false], [0xe8, 0x0078c840, null, false], [0x144, 0x007a1b80, null, false]];
  const vbase = (R, o) => u32(R.m.u32(u32(R.m.u32(o + 4) + 4)) + o + 4);
  function tableLoadF(R, inst, table, stream, db, a3, check) {
    const m = R.m;
    const [size0, ctor0] = F_INSTANCES[inst];
    const sp = R.sp;
    const loc = R.alloca(8), COUNT = loc, TYPE = u32(loc + 4);
    const T = R.sp;
    const at = (d, f) => { R.sp = u32(T - d); try { return f(); } finally { R.sp = T; } };
    let keep = 0;
    try {
      R.call(0x00974210, stream, COUNT);
      const n = m.i32(COUNT);
      if (n > 0 && m.i32(u32(m.u32(table) + 8)) < n) R.vcall(m.u32(table), 0xc, 0, u32(n - 1), 1);
      for (let i = 0; i < m.i32(COUNT); i++) {
        if (check & 0xff) {
          const arr = m.u32(table);
          if (i < m.i32(arr + 8) && u32(R.vcall(arr, 0x24, i)) === 0xffffffff) {
            R.vcall(m.u32(table), 0xc, 0, i, 0);
            keep = 0;
          } else keep = 1;
        }
        R.call(0x009741a0, stream, TYPE);
        const t = s8(m.u8(TYPE));
        let obj = 0, viaBase = false;
        if (t === 0) {
          const s = u32(R.call(0x0071d440, 0, size0));
          obj = s === 0 ? 0 : u32(at(4, () => R.call(ctor0, s)));
        } else if (t > 0 && t <= 12) {
          const [size, ctorAddr, arg, vb] = TYPES[t];
          const s = u32(R.call(0x0071d440, 0, size));
          obj = s === 0 ? 0 : u32(at(arg === null ? 4 : 8, () => (arg === null ? R.call(ctorAddr, s) : R.call(ctorAddr, s, arg))));
          viaBase = vb;
        }
        if (obj !== 0) {
          const self = viaBase ? vbase(R, obj) : obj;
          at(0x1c, () => R.vcall(self, 0xc, stream, 1, db, m.u32(table + 8), i, a3));
        }
        if (keep) R.vcall(m.u32(table), 0xc, 0, i, 1);
      }
    } finally { R.sp = sp; }
    return 1;
  }

  const PORTS = {
    // the table instances
    0x00743220: (R, c, s, db, a3, k) => tableLoadF(R, 0x00743220, c, s, db, a3, k),
    0x00742e10: (R, c, s, db, a3, k) => tableLoadF(R, 0x00742e10, c, s, db, a3, k),
    0x00743620: (R, c, s, db, a3, k) => tableLoadF(R, 0x00743620, c, s, db, a3, k),
    0x00744a20: (R, c, s, db, a3, k) => tableLoadF(R, 0x00744a20, c, s, db, a3, k),
    0x00745e40: (R, c, s, db, a3, k) => tableLoadF(R, 0x00745e40, c, s, db, a3, k),
    // 009be450: a block of string-pool nodes onto the free list (the
    // string allocator's own code, src/core/string-alloc.js threadBlock)
    0x009be450: (R, fp, blk) => { SA.threadBlock(R.m, fp, blk); },
    // stream reads
    0x009742a0: (R, s, p) => readU32Swap(R, s, p),
    0x00974250: (R, s, p) => readU32Swap(R, s, p),
    0x009742f0: (R, s, p) => readF64(R, s, p),
    // arrays
    0x006f83f0: (R, a, n, c) => { resizeBy(R, a, n, c, 4, true); },
    0x004b7620: (R, a, v) => appendBy(R, a, 0x006f83f0, 4, true, [v], 0x004b7632),
    0x00757a60: (R, a, n, c) => { resizeBy(R, a, n, c, 12, true); },
    0x00757a10: (R, a, x, y, z) => appendBy(R, a, 0x00757a60, 12, true, [x, y, z], 0x00757a22),
    0x00757ea0: (R, a, n, c) => { resizeBy(R, a, n, c, 8, true); },
    0x00757e60: (R, a, x, y) => appendBy(R, a, 0x00757ea0, 8, true, [x, y], 0x00757e72),
    0x0075d660: (R, a, n, c) => { resizeBy(R, a, n, c, 4, false); },
    0x0075d620: (R, a, v) => appendBy(R, a, 0x0075d660, 4, false, [v], 0x0075d632),
    0x0075d930: (R, a, v) => appendBy(R, a, 0x0075d660, 4, false, [f32copy(v)], 0x0075d942),
    0x007a78a0: (R, a, n, c) => { resizeBy(R, a, n, c, 4, true); },
    0x0075d860: (R, a, v) => appendBy(R, a, 0x007a78a0, 4, true, [v], 0x0075d872),
    0x0075e0e0: (R, a, v) => appendCap10(R, a, v),
    0x0075b020: (R, a, v) => appendCap10(R, a, v, 5),
    0x00402380: (R, a, n, c) => { resizeU16(R, a, n, c); },
    0x0075e290: (R, a, v) => { ringPush(R, a, v); },
    0x009cddf0: (R, a, n, c) => { resizeW(R, a, n, c); },
    0x0099bee0: (R, a, v) => appendW(R, a, v),
    0x0099bf90: (R, a, v) => appendWCap(R, a, v),
    0x0075e4f0: (R, a, v) => appendWCap(R, a, v, 10),
    // small objects
    0x007995a0: (R, p) => oneTwoThree(R, p),
    0x00799140: (R, o, s, db) => threeInts(R, o, s, db),
    0x007ced80: (R, o, p, own) => {
      const v = nodeNew(R, o, p, own);
      if (R.regs) nodeLeft(R.m, R.sp, R.regs, own);
      return v;
    },
    0x006c5840: (R, l, p, own) => listAdd(R, l, p, own),
    0x007a5500: (R, o, s) => datedRecord(R, o, s),
    0x00787900: (R, o, s) => fiveFields(R, o, s),
    0x0075b780: (R, o, s) => smallTriple(R, o, s),
    0x00796830: (R, c, t) => factory(R, c, t),
    0x007966f0: (R, p) => type3New(R, p),
    0x00796720: (R, p) => type4New(R, p),
    0x00795e90: (R, o, s) => byteInfoRead(R, o, s),
    0x007962c0: (R, o, s) => nextSaleRead(R, o, s),
    0x00796420: (R, o, s) => type6Read(R, o, s),
    0x00796540: (R, o, s) => type0Read(R, o, s),
    0x00796050: (R, o, s) => firstOptionRead(R, o, s),
    0x00795ef0: (R, p) => startingRecordNew(R, p),
    0x007965c0: (R, o, s) => startingRecordRead(R, o, s),
    // finance
    0x00755360: (R, p) => financeNew(R, p),
    0x0077a930: (R, o, s) => financeTableRead(R, o, s),
    0x00776640: (R, o, s, db, club) => financeBaseRead(R, o, s, db, club),
    0x0077cfb0: (R, o, s, db, club) => financeRead(R, o, s, db, club),
    // TEAM_CONTAINER, CLUB, LEAGUE_BODY_CLUB
    0x00759a40: (R, p, f) => teamNew(R, p, f),
    0x00752470: (R, o, ...a) => teamRead(R, o, ...a),
    0x00752b10: (R, o, id) => teamFramed(R, o, id),
    0x0075b320: (R, p) => clubNew(R, p),
    0x007581e0: (R, o, ...a) => clubRead(R, o, ...a),
    0x007a1b80: (R, p) => leagueClubNew(R, p),
    0x007a1c10: (R, o, ...a) => leagueClubRead(R, o, ...a),
  };

  const api = { PORTS, F_INSTANCES, tableLoadF, ftol, asFloat, f32copy, frame, argSlot, reallocRetry, bswap };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbClub = api;
})(this);
