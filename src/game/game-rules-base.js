// W1-J1: shared pieces of the rule-group settings step 007aff50 (dates,
// text, arrays, look-ups, the settings objects' constructors), ported from
// cm0304.exe 4.1.5 and compared with it call by call
// (tools/game-oracle/w1j1_trace.py, src/game/game-rules-replay.js).
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. SPEC gives,
// for each port, the number of stack arguments, the return width its
// callers use and whether it reads ecx. Calls go through R.call / R.vcall.
// Where a port passes the address of one of its stack locals, the local
// sits where the original keeps it (entry esp minus the same offset), and
// the callee is entered with R.sp at the original's esp (`at`), so the
// addresses agree with the original's.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const CRT = node ? require('../core/crt.js') : root.CMCrt;
  const GM = node ? require('./game-mem.js') : root.CMGameMem;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;

  // a call made with esp at `sp` (the callee's entry esp: the return
  // address slot)
  // The stack arguments are stored where the original pushed them (above
  // the callee's entry esp): later code here reads stack bytes it never
  // wrote, and gets what these pushes left.
  function push(R, sp, args) {
    for (let i = 0; i < args.length; i++) if (args[i] !== undefined) R.m.w32(u32(sp + 4 + 4 * i), args[i]);
  }
  // The return address stands in the callee's entry slot; what later copies
  // stack bytes it never wrote finds it there. It is written when the running
  // function (R.fn) has one such call and no more (for a cast: one to that
  // class; game-mem.js
  // returnAddress); a port with several keeps them itself.
  const CAST = 0x00a40114;
  function keepReturn(R, sp, to, slot, type) {
    if (!R.fn) return;
    let by = R.returns;
    if (by === undefined) {
      by = R.returns = new Map();
      R.starts = [...R.ports.keys()].sort((a, b) => a - b);
    }
    let of = by.get(R.fn);
    if (of === undefined) by.set(R.fn, of = new Map());
    const k = to === null ? -1 - slot : type ? 'cast ' + type : to;
    let ra = of.get(k);
    if (ra === undefined) {
      const l = R.starts;
      let a = 0, b = l.length;
      while (a < b) { const c = (a + b) >> 1; if (l[c] <= R.fn) a = c + 1; else b = c; }
      of.set(k, ra = GM.returnAddress(R.fn, to, slot, a < l.length ? l[a] : 0xffffffff, type));
    }
    if (ra !== 0) R.m.w32(u32(sp), ra);
  }
  function at(R, sp, addr, ecx, ...args) {
    const s = R.sp;
    push(R, sp, args);
    if (u32(sp) < s) keepReturn(R, sp, addr, 0, addr === CAST ? u32(args[3]) : 0);
    R.sp = u32(sp);
    try { return R.call(addr, ecx, ...args); } finally { R.sp = s; }
  }
  function vat(R, sp, obj, slot, ...args) {
    const s = R.sp;
    push(R, sp, args);
    if (u32(sp) < s) keepReturn(R, sp, null, slot);
    R.sp = u32(sp);
    try { return R.vcall(obj, slot, ...args); } finally { R.sp = s; }
  }
  // W1-DS (docs/game-heap.md 37): the register shadow R.regs (game-
  // stream.js): the callee-saved registers the original holds at a call,
  // where the calling port knows them; a callee that saves a register
  // writes its slot only when the value is known.
  function withRegs(R, v, f) {
    const old = R.regs;
    R.regs = Object.assign({}, old, v);
    try { return f(); } finally { R.regs = old; }
  }
  // fn may assign R.regs on its way (the registers as the original has them at
  // each call); the caller's are put back at the end
  const keepRegs = fn => (R, ...a) => { const old = R.regs; try { return fn(R, ...a); } finally { R.regs = old; } };
  function saveReg(R, a, r) {
    const v = R.regs ? R.regs[r] : undefined;
    if (v !== undefined && v !== null) R.m.w32(u32(a), v);
  }
  // a call through a function pointer (call eax): the callee does not
  // read ecx
  function pat(R, sp, fn, ...args) { return at(R, sp, u32(fn), null, ...args); }

  const P = {};
  const SPEC = {};
  // def(addr, stack args, return width, reads ecx, fn)
  function def(addr, args, ret, thiscall, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ fn, args, ret, thiscall }, extra || {});
  }

  // -- small constructors and accessors ------------------------------------------------
  // 0098cc90: first field cleared
  def(0x0098cc90, 0, 'u32', true, (R, ecx) => { R.m.w32(ecx, 0); return u32(ecx); });
  // 00986c70: an empty virtual method (4 stack arguments)
  def(0x00986c70, 4, null, true, () => 0);
  // 0074d2f0: +0x1c, or its +0x9c when the byte at +0x24 is 0
  def(0x0074d2f0, 0, 'u32', true, (R, ecx) => {
    const m = R.m;
    const a = m.u32(ecx + 0x1c);
    return m.u8(ecx + 0x24) ? a : m.u32(a + 0x9c);
  });
  // 00732240: record i of the container at +0x64 (its first part up to the
  // count at +0x14, then the second), 0 when i <= -1
  def(0x00732240, 1, 'u32', true, (R, ecx, i) => {
    const m = R.m;
    i |= 0;
    if (i <= -1) return 0;
    const c = m.u32(ecx + 0x64);
    if (i < m.i32(c + 0x14)) return R.vcall(c + 0xc, 0x24, i);
    const d = m.u32(c);
    if (i >= m.i32(d + 8)) return 0;
    return R.vcall(d, 0x24, i);
  });
  // 006c2d60: 009824d0 of the byte at 00d0d312 (cdecl)
  def(0x006c2d60, 0, null, false, R => {
    const E = R.sp;
    return at(R, E - 8, 0x009824d0, null, R.m.u8(0x00d0d312));
  });

  // -- text (STRING: +4 the text node; node +4 u16 length, +8 the units) --------------
  // 0097cef0: assign a C string (0097cbb0)
  def(0x0097cef0, 1, 'u32', true, (R, ecx, s) => {
    at(R, R.sp - 0xc, 0x0097cbb0, ecx, s);
    return u32(ecx);
  });
  // 0097b010: an empty STRING into the caller's slot (copy of 00eecfe8)
  def(0x0097b010, 1, 'u32', false, (R, _, out) => {
    const E = R.sp;
    R.m.w32(E - 4, 0);                // the original's own slot (not compared)
    at(R, E - 0x10, 0x0097ac50, out, 0x00eecfe8);
    return u32(out);
  });
  // 0097a3d0: wcscoll of the two texts (this, other)
  def(0x0097a3d0, 1, 'u32', true, (R, ecx, o) => {
    const m = R.m;
    return u32(CRT.wcscoll(m, m.u32(m.u32(ecx + 4) + 8), m.u32(m.u32(o + 4) + 8)));
  });
  // 0097bb70: append the text whose node pointer is at *p (0097b290)
  def(0x0097bb70, 1, 'u32', true, (R, ecx, p) => {
    const m = R.m;
    const node = m.u32(p);
    const r = at(R, R.sp - 0x10, 0x0097b290, m.u32(ecx + 4), m.u32(node + 8), m.u16(node + 4));
    m.w32(ecx + 4, r);
    return u32(ecx);
  });

  // -- arrays --------------------------------------------------------------------------
  // 0061a5b0: append to a pointer array (+4 buffer, +8 i16 count, +0xc
  // capacity, grown by 50 through 00401050 on 00eecc70); returns the index
  def(0x0061a5b0, 1, 'u32', true, (R, ecx, v) => {
    const m = R.m;
    let cap = m.u16(ecx + 0xc);
    if (m.u16(ecx + 8) === cap) {
      cap = u32(cap + 0x32);
      m.w16(ecx + 0xc, cap);
      const r = at(R, R.sp - 0x10, 0x00401050, 0x00eecc70, m.u32(ecx + 4), u32(i16(cap) * 4));
      m.w32(ecx + 4, r);
    }
    m.w32(m.u32(ecx + 4) + 4 * m.i16(ecx + 8), v);
    m.w16(ecx + 8, m.u16(ecx + 8) + 1);
    return u32(m.i16(ecx + 8) - 1);
  });
  // 008c3ab0: append to a pointer array with an i8 count at +8, grown by
  // one each time
  def(0x008c3ab0, 1, 'u32', true, (R, ecx, v) => {
    const m = R.m;
    const n = i8(m.u8(ecx + 8) + 1);
    const r = at(R, R.sp - 0x10, 0x00401050, 0x00eecc70, m.u32(ecx + 4), u32(n * 4));
    m.w32(ecx + 4, r);
    m.w32(r + 4 * m.i8(ecx + 8), v);
    const c = (m.u8(ecx + 8) + 1) & 0xff;
    m.w8(ecx + 8, c);
    return u32(c - 1);
  });
  // 007fce00: delete one element (007fcd60, then free)
  def(0x007fce00, 1, null, true, (R, _, p) => {
    const e = R.m.u32(p);
    if (e) {
      at(R, R.sp - 8, 0x007fcd60, e);
      R.free(e);
    }
  });
  // 007a7be0 / 007a7680: resize an array of 12- / 6-byte elements (+4
  // buffer, count at +8 as i16 / i8) with realloc; clear the new tail when
  // asked
  function resize(R, ecx, n, clear, size, wide) {
    const m = R.m;
    const bytes = u32(n * size);
    let p = R.realloc(m.u32(ecx + 4), bytes);
    // the original retries through 00973fe0 while realloc fails; the
    // stand-in never fails
    if (!p && bytes) throw new Error('realloc failed');
    m.w32(ecx + 4, p);
    if (clear & 0xff) {
      const cnt = wide ? m.i16(ecx + 8) : m.i8(ecx + 8);
      const k = (n - cnt) | 0;
      if (k !== 0) {
        const at0 = u32(p + cnt * size);
        const len = u32(k * size);
        // rep stosd over len >> 2 words, then len & 3 bytes; the 12-byte
        // version stores no tail bytes (its byte count is a constant 0)
        const words = len >>> 2;
        for (let q = 0; q < words; q++) m.w32(at0 + 4 * q, 0);
        if (!wide) for (let q = 0; q < (len & 3); q++) m.w8(at0 + 4 * words + q, 0);
      }
    }
  }
  def(0x007a7be0, 2, null, true, (R, ecx, n, clear) => resize(R, ecx, i16(n), clear, 12, true));
  def(0x007a7680, 2, null, true, (R, ecx, n, clear) => resize(R, ecx, i8(n), clear, 6, false));
  // 007a7b90: add a 12-byte element (by value), return its index
  def(0x007a7b90, 3, 'u32', true, (R, ecx, a, b, c) => {
    const m = R.m;
    at(R, R.sp - 0x10, 0x007a7be0, ecx, (m.u16(ecx + 8) + 1) & 0xffff, 0);
    const e = u32(m.u32(ecx + 4) + 12 * m.i16(ecx + 8));
    m.w32(e, a); m.w32(e + 4, b); m.w32(e + 8, c);
    m.w16(ecx + 8, m.u16(ecx + 8) + 1);
    return u32(m.i16(ecx + 8) - 1);
  });

  // -- comparators (qsort on SI_SHORT_DATE: +4 i16 day, +6 u16 year) -----------------
  // 00420d80: this later than other; 00461390: this earlier than other
  def(0x00420d80, 1, 'u8', true, (R, ecx, o) => {
    const m = R.m;
    const a = m.u16(ecx + 6), b = m.u16(o + 6);
    if (a > b) return 1;
    if (a < b) return 0;
    return m.i16(ecx + 4) > m.i16(o + 4) ? 1 : 0;
  });
  def(0x00461390, 1, 'u8', true, (R, ecx, o) => {
    const m = R.m;
    const a = m.u16(ecx + 6), b = m.u16(o + 6);
    if (a < b) return 1;
    if (a > b) return 0;
    return m.i16(ecx + 4) < m.i16(o + 4) ? 1 : 0;
  });

  // -- the temporary COMP key of a look-up -------------------------------------------
  // 004017f0: its destructor (three STRING members, then the base vftables)
  def(0x004017f0, 0, null, true, (R, ecx) => {
    const m = R.m, E = R.sp;
    m.w32(E - 0x10, ecx);
    saveReg(R, E - 0x14, 'esi');
    m.w32(ecx, 0x00ab5e0c);
    m.w32(E - 4, 0);                 // (2, 1, 0 as the three go)
    m.w32(ecx + 0xc, 0x00ab5df8);
    at(R, E - 0x18, 0x0097acb0, ecx + 0x38);
    at(R, E - 0x18, 0x0097acb0, ecx + 0x28);
    at(R, E - 0x18, 0x0097acb0, ecx + 0x18);
    m.w32(ecx, 0x00ab53dc);
  });

  // -- settings objects --------------------------------------------------------------
  // 007a8dc0: RULE_GROUP (type byte, nation, comp)
  def(0x007a8dc0, 3, 'u32', true, (R, ecx, type, nation, comp) => {
    const m = R.m, E = R.sp, s = ecx;
    m.w32(s, 0x00ae54b0);
    m.w32(s + 4, 0);
    m.w8(s + 8, 0);
    at(R, E - 0x1c, 0x0098cc90, s + 0x18);
    at(R, E - 0x1c, 0x0097ac30, s + 0x1c);
    m.w32(s + 0x34, 0);
    m.w16(s + 0x38, 0);
    m.w32(s + 0x30, 0x00c1ed14);
    m.w16(s + 0x44, 0);
    m.w16(s + 0x46, 0x76c);
    m.w32(s + 0x40, 0x00ab53bc);
    m.w32(s + 0x48, 0x00ab53bc);
    m.w16(s + 0x4e, 0x76c);
    m.w16(s + 0x4c, 0);
    m.w16(s + 0x56, 0x76c);
    m.w32(s + 0x50, 0x00ab53bc);
    m.w16(s + 0x54, 0);
    m.w8(s + 0x2d, type);
    m.w32(s + 0xc, nation);
    m.w8(s + 0x14, 0);
    m.w8(s + 0x58, 0);
    m.w32(s + 0x28, 0);
    m.w32(s + 0x10, comp);
    m.w8(s + 0x15, 1);
    m.w8(s + 0x3f, 1);
    m.w8(s + 0x2c, 0xff);
    return u32(s);
  });
  // 007aa020: RULE_GROUP_SETTINGS
  def(0x007aa020, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp, s = ecx;
    m.w32(s, 0x00c1f138);
    m.w32(s + 0x18, 0x00c1ecbc);
    m.w32(s + 0x1c, 0);
    m.w8(s + 0x20, 0);
    m.w32(s + 0x24, 0x00c1ece8);
    m.w32(s + 0x28, 0);
    m.w16(s + 0x2c, 0);
    const d = s + 0x34;
    m.w32(d + 4, 0);
    m.w8(d + 8, 0);
    m.w32(d, 0x00c1f060);
    m.w32(s + 0x44, 0);
    m.w8(s + 0x48, 0);
    m.w32(s + 0x40, 0x00c1ef40);
    m.w16(s + 0x12, 0xffff);
    m.w16(s + 0xa, 0xffff);
    m.w8(s + 5, 0xff);
    m.w8(s + 7, 0xff);
    const flag = m.u8(s + 0x3c);
    m.w16(s + 0x10, 0x5dc);
    m.w16(s + 0xe, 0x78a);
    m.w8(s + 4, 1);
    m.w8(s + 6, 0);
    m.w8(s + 0xc, 0);
    m.w32(s + 0x4c, 0);
    m.w8(s + 0x14, 0x1c);
    m.w32(s + 0x50, 0);
    // the byte at +0x3c was just cleared (d + 8), so this always runs
    if (flag !== 1) {
      vat(R, E - 0x28, d, 0x18, 1, 1);
      vat(R, E - 0x24, d, 4, 0);
    }
    const p = at(R, E - 0x24, 0x009740c0, null, 0x24);
    if (!p) { m.w32(s + 0x30, 0); return u32(s); }
    m.w32(p + 8, 0);
    m.w8(p + 0xc, 0);
    m.w32(p + 4, 0x00c1f030);
    m.w8(p, 0);
    for (let q = 0; q < 5; q++) m.w32(p + 0x10 + 4 * q, 0);
    m.w32(s + 0x30, p);
    return u32(s);
  });
  // 007fe700: +0xa = the day of a date made from (a, b, 1999) by 009773e0
  // on a SI_SHORT_DATE in this frame
  def(0x007fe700, 2, null, true, (R, ecx, a, b) => {
    const m = R.m, E = R.sp;
    const d = E - 8;
    // the caller's esi saved at E-0xc; every caller (a settings function)
    // keeps the settings object, this call's ecx, in esi. 007a61e0 later
    // reads a byte of it as a leftover.
    m.w32(E - 0xc, ecx);
    m.w32(d, 0x00ab53bc);
    at(R, E - 0x20, 0x009773e0, d, a, b, 0x7cf, 0);
    m.w16(ecx + 0xa, m.u16(E - 4));
  });
  // 007a6550: add (a, (i8)b, c) to the division-level array at +0x24
  // (the third word passed on is the byte c stored at E-4 with the three
  // stack bytes above it, which the original never writes)
  def(0x007a6550, 3, null, true, (R, ecx, a, b, c) => {
    const m = R.m, E = R.sp;
    m.w8(E - 4, c);
    vat(R, E - 0x24, ecx + 0x24, 4, a, u32(i8(b)), m.u32(E - 4));
  }, { rawStack: true });
  // 007a6520: n empty entries in the array at +0x40
  def(0x007a6520, 1, null, true, (R, ecx, n) => {
    const E = R.sp;
    let k = n & 0xff;
    if (i8(k - 1) < 0) return;
    for (; k; k--) vat(R, E - 0x10, ecx + 0x40, 4, 0);
  });
  // 007a7110: the array at +0x34 cleared and given n empty entries, unless
  // its byte at +8 (+0x3c) is already n
  def(0x007a7110, 1, null, true, (R, ecx, n) => {
    const m = R.m, E = R.sp;
    n &= 0xff;
    if (m.u8(ecx + 0x3c) === n) return;
    vat(R, E - 0x14, ecx + 0x34, 0x18, 1, 1);
    if (i8(n - 1) < 0) return;
    for (let k = n; k; k--) vat(R, E - 0x14, ecx + 0x34, 4, 0);
  });
  // 007a61e0: add (u16 a, u8 b) packed with u16 c to the array at +0x18
  def(0x007a61e0, 3, null, true, (R, ecx, a, b, c) => {
    const m = R.m, E = R.sp;
    // the packed word: a in the low half, b in the third byte, the fourth
    // byte left from this frame's slot at E-6 (the original's own local)
    const w = (a & 0xffff) | (b & 0xff) << 16 | m.u8(E - 5) << 24;
    vat(R, E - 0x1c, ecx + 0x18, 4, u32(w), c & 0xffff);
  });

  // 008209a0 / 00820a40 / 00820ae0: a child-competition entry (0x28
  // bytes) of kind 1 / 2 / 3, added to the array at +4
  function child(R, ecx) {
    const m = R.m, E = R.sp;
    // the caller's esi and edi saved at E-4 / E-8 (register shadow, W1-DS)
    saveReg(R, E - 4, 'esi');
    saveReg(R, E - 8, 'edi');
    const p = at(R, E - 0x10, 0x009740c0, null, 0x28);
    if (!p) throw new Error('operator new returned 0');   // never: the stand-in does not fail
    m.w32(p + 4, 0x00c1f090);
    m.w32(p + 8, 0);
    m.w8(p + 0xc, 0);
    m.w8(p + 0x10, 7);
    m.w16(p + 0x12, 0x5dc);
    m.w8(p + 0x20, 3);
    m.w8(p + 0x21, 1);
    m.w8(p + 0x22, 0);
    m.w8(p + 0x23, 1);
    for (const o of [0x15, 0x16, 0x17, 0x18, 0x1b, 0x1a]) m.w8(p + o, 0xff);
    m.w8(p + 0x24, 1);
    m.w16(p + 0x26, 0);
    return p;
  }
  function addChild(R, ecx, p) {
    vat(R, R.sp - 0x10, ecx + 4, 4, p);
    return u32(p);
  }
  def(0x008209a0, 6, 'u32', true, (R, ecx, a1, a2, a3, a4, a5, a6) => {
    const m = R.m, p = child(R, ecx);
    m.w8(p + 0x19, a1);
    m.w8(p + 0x1a, a2);
    m.w8(p + 0x1b, a2);
    m.w8(p + 1, a3);
    m.w8(p + 2, a4);
    m.w32(p + 0x1c, 0xffffffff);
    m.w8(p, 1);
    m.w8(p + 3, a5);
    m.w8(p + 0x24, a6);
    return addChild(R, ecx, p);
  });
  def(0x00820a40, 6, 'u32', true, (R, ecx, a1, a2, a3, a4, a5, a6) => {
    const m = R.m, p = child(R, ecx);
    m.w8(p + 0x19, a1);
    m.w8(p + 1, a2);
    m.w8(p + 2, a3);
    m.w8(p + 3, a4);
    m.w32(p + 0x1c, 0xffffffff);
    m.w8(p, 2);
    m.w8(p + 0x1a, a5);
    m.w8(p + 0x1b, a6);
    return addChild(R, ecx, p);
  });
  def(0x00820ae0, 4, 'u32', true, (R, ecx, a1, a2, a3, a4) => {
    const m = R.m, p = child(R, ecx);
    m.w8(p + 1, 0xff);
    m.w8(p + 2, 0xff);
    m.w8(p + 0x1a, 0xff);
    m.w8(p + 0x1b, 0xff);
    m.w8(p + 0x19, a1);
    m.w8(p + 0x14, a4);
    m.w8(p, 3);
    m.w8(p + 3, a3);
    m.w32(p + 0x1c, a2);
    return addChild(R, ecx, p);
  });

  // -- more text ---------------------------------------------------------------------
  // 0097bba0: this + other into the caller's slot (a local copy of this,
  // 0097b290 appends, copied out, the local destroyed in place)
  def(0x0097bba0, 2, 'u32', true, (R, ecx, out, other) => {
    const m = R.m, E = R.sp;
    const L = E - 0x18;
    m.w32(E - 0x1c, 0);
    const src = other ? u32(other + 4) : 0;
    const s = at(R, E - 0x2c, 0x0097ac50, L, ecx);
    const node = m.u32(src);
    m.w32(s + 4, at(R, E - 0x30, 0x0097b290, m.u32(s + 4), m.u32(node + 8), m.u16(node + 4)));
    at(R, E - 0x2c, 0x0097ac50, out, s);
    const x = m.u32(E - 0x10);
    m.w32(E - 0x1c, 1);
    m.w32(E - 0x18, 0x00c45cd4);
    if (x) { R.free(x); m.w32(E - 0x10, 0); }
    m.w32(E - 0x18, 0x00ab534c);
    const n = m.u32(E - 0x14);
    const d = m.u16(n);
    if (d < 0xffff) {
      m.w16(n, d - 1);
      if (m.u16(n) === 0) at(R, E - 0x2c, 0x0047f480, n, 1);
    }
    return u32(out);
  });
  // 00979980: lower case of the Latin-1 capitals 0xc0-0xdd except 0xd7
  // (+0x20); any other unit goes to towlower (a tail jump)
  def(0x00979980, 1, 'u16', false, (R, _, c) => {
    const k = (c & 0xffff) - 0xc0;
    if (k >= 0 && k <= 0x1d && k !== 0x17) return (c & 0xffff) + 0x20;
    return R.towlower(c);
  });
  // 0097bf70: lower case of unit i, or of every unit when i <= -1 (the text
  // node copied on write by 004b1710, the old one released through the
  // object at 00d4bd14)
  def(0x0097bf70, 1, null, true, (R, ecx, i) => {
    const m = R.m, E = R.sp;
    const pn = u32(ecx + 4);
    let node = m.u32(pn);
    const len = m.u16(node + 4);
    m.w32(E - 4, len);
    // the unit pushed as a dword: its upper half is the node pointer's
    // when it was loaded, 0 when out of range
    const unit = (nd, k) => (k >>> 0) > m.u16(nd + 4) ? 0 : u32((nd & 0xffff0000) | m.u16(u32(m.u32(nd + 8) + 2 * k)));
    i |= 0;
    if (i > -1) {
      if (i >= len) return;
      const c = at(R, E - 0x18, 0x00979980, null, unit(node, i));
      return at(R, E - 0x1c, 0x0097bd00, pn, i, c);
    }
    for (let k = 0; k < len; k++) {
      node = m.u32(pn);
      const c = at(R, E - 0x1c, 0x00979980, null, unit(node, k));
      if (k < m.u16(node + 4)) {
        const nn = at(R, E - 0x1c, 0x004b1710, node, m.u16(node + 4));
        m.w16(u32(m.u32(nn + 8) + 2 * k), c);
        vat(R, E - 0x18, m.u32(0x00d4bd14), 8);
        node = nn;
      }
      m.w32(pn, node);
    }
  });

  // 00404230: a comp by id from a comp container (this): a key object is
  // built in the frame (00401760, 00401680), dynamic_cast (CRT) picks the
  // key form and comparator, bsearch (CRT) over the container's sorted
  // pointer array (+4 base, +8 count); the key object is torn down
  // (004017f0) either way. 0 when absent.
  def(0x00404230, 1, 'u32', true, (R, ecx, id) => {
    const m = R.m, E = R.sp, arr = m.u32(ecx);
    const K = E - 0x74, O = E - 0xa4;
    saveReg(R, E - 0xac, 'esi');
    saveReg(R, E - 0xb0, 'edi');
    at(R, E - 0xb4, 0x00401760, K);
    m.w32(E - 4, 0);
    at(R, E - 0xb8, 0x00401680, O, 1);
    m.w8(E - 4, 1);
    let cmp;
    if (at(R, E - 0xc8, 0x00a40114, null, K, 0, 0x00d0b604, 0x00d0b6d4, 0)) {
      const vb = m.u32(m.u32(E - 0xa0) + 4);
      const r = at(R, E - 0xc8, 0x00a40114, null, u32(E - 0xa0 + vb), 0, 0x00d0b604, 0x00d0b73c, 0);
      m.w32(E - 0xa8, r);
      m.w32(r + 4, id);
      cmp = 0x0071d120;
    } else {
      m.w32(E - 0xa8, K);
      m.w32(E - 0x70, id);
      cmp = 0x0071d170;
    }
    let found = 0;
    const base = m.u32(arr + 4);
    if (base) {
      const hit = withRegs(R, { esi: cmp, edi: u32(ecx) }, () => at(R, E - 0xc8, 0x00a400a6, null, u32(E - 0xa8), base, m.u32(arr + 8), 4, cmp));
      if (hit) found = m.u32(hit);
    }
    m.w32(O, 0x00ab586c);
    m.w32(u32(E - 0xa0 + m.u32(m.u32(E - 0xa0) + 4)), 0x00ab5674);
    m.w32(u32(E - 0x94 + m.u32(m.u32(E - 0xa0) + 4)), 0x00ab5660);
    const v = m.u32(m.u32(E - 0xa0) + 4);
    m.w32(u32(O + v), u32(v - 8));
    m.w32(E - 0x7c, 0x00ab544c);
    m.w32(E - 0x88, 0x00ab53dc);
    m.w32(E - 4, 0xffffffff);
    withRegs(R, { esi: found || cmp }, () => at(R, E - 0xb4, 0x004017f0, K));
    return found;
  });
  // The CRT pieces 00404230 calls: msvcr71's __RTDynamicCast (thunk
  // 00a40114) and bsearch (thunk 00a400a6) as W1-E ported them
  // (game-db-crt.js), and the bsearch comparator 0071d170. None of them is a
  // traced call (DLL thunks; the comparator is called from the DLL), so
  // they are inline in the checks: what they call counts as 00404230's.
  const DC = () => (node ? require('./game-db-crt.js') : root.CMGameDbCrt);
  def(0x00a40114, 5, 'u32', false, (R, _, p, vfDelta, src, target, isRef) => {
    castStack(R, u32(p), vfDelta, u32(src), u32(target));
    return D_cast(R, p, vfDelta, src, target, isRef);
  });
  // The dead stack below a cast: later frames copy pieces of it (00609ae0
  // into .data, 0088f710 into the heap). Every dword the DLL's functions
  // write, in their order: the prolog 7c34230b, 7c35a28f, one of 7c359f91 /
  // 7c35a061 / 7c35a15a with its name comparisons, 7c359fe6, the epilog
  // 7c342346. Only in a game thread (TEB mapped) and when the arguments are
  // really at R.sp (a caller that doesn't keep the original's esp writes
  // none).
  function castStack(R, p, vf, src, dst) {
    const m = R.m, T = R.sp, TEB = 0x0efe0000;
    if (!m.segments.some(g => g.base === TEB)) return;
    if (m.u32(u32(T + 4)) !== p || m.u32(u32(T + 0xc)) !== src || m.u32(u32(T + 0x10)) !== dst) return;
    const g = R.regs || {};
    const w = (a, v) => { if (v !== undefined && v !== null) m.w32(u32(a), v); };
    const end = () => { w(T - 0x58, 0x7c35a2a9); w(T - 4, 0x7c35a2a9); };
    w(T - 8, 0xffffffff); w(T - 0xc, 0x7c380f78); w(T - 0x10, 0x7c34240d); w(T - 0x14, m.u32(TEB));
    w(T - 0x1c, u32(T - 0x54));
    w(T - 0x4c, g.ebx); w(T - 0x50, g.esi); w(T - 0x54, g.edi);
    if (p === 0) { end(); return; }
    const col = m.u32(u32(m.u32(p) - 4)), cd = m.u32(u32(col + 8));
    const obj = u32(p - m.u32(u32(col + 4)) + (cd !== 0 ? m.u32(u32(p - cd)) : 0));
    const from = u32(p - vf), delta = (from - obj) | 0;
    w(T + 4, from); w(T - 0x28, obj); w(T - 0x2c, col); w(T - 0x30, delta); w(T - 0x58, dst);
    const chd = m.u32(u32(col + 0x10)), attr = m.u32(u32(chd + 4)), n = m.u32(u32(chd + 8)), arr = m.u32(u32(chd + 0xc));
    // a name comparison with its arguments at a (none for the same type)
    const same = (x, y, a, ra) => {
      if (x === y) return true;
      w(a, u32(y + 8)); w(a - 4, u32(x + 8)); w(a - 8, ra);
      for (let k = 8; ; k++) {
        const c = m.u8(u32(x + k));
        if (c !== m.u8(u32(y + k))) return false;
        if (c === 0) return true;
      }
    };
    // 7c359fe6: a base's offset, its argument at a
    const offset = (b, a, ra, esi) => {
      const pdisp = m.i32(u32(b + 0xc));
      w(a, obj); w(a - 4, ra);
      if (pdisp < 0) return m.i32(u32(b + 8));
      w(a - 8, esi);
      return (m.i32(u32(b + 8)) + pdisp + m.i32(u32(m.u32(u32(obj + pdisp)) + m.i32(u32(b + 0x10))))) | 0;
    };
    let b = 0;
    if (!(attr & 1)) {
      const V = u32(T - 0x5c);
      w(V, 0x7c35a2df); w(V - 4, u32(T - 4)); w(V - 0xc, delta); w(V - 0x10, obj); w(V - 8, 0);
      for (let i = 0; i < n; w(V - 8, ++i)) {
        const x = m.u32(u32(arr + 4 * i));
        if (same(m.u32(x), dst, V - 0x14, 0x7c359fbf) && !(m.u8(u32(x + 0x14)) & 1)) { b = x; break; }
      }
    } else {
      const vi = (attr & 2) !== 0;
      const V = u32(T - (vi ? 0x6c : 0x68)), J = u32(V - (vi ? 0x14 : 0x10)), Q = u32(V - (vi ? 0x10 : 0xc));
      const X = u32(V - (vi ? 0x18 : 0x14)), A = u32(V - (vi ? 0x28 : 0x20)), FOUND = u32(V - 0xc);
      w(T - 0x5c, delta); w(T - 0x60, src);
      if (vi) { w(T - 0x64, col); w(V - 0x1c, col); w(V - 0x20, delta); w(V - 0x24, obj); w(FOUND, 0); } else { w(V - 0x18, delta); w(V - 0x1c, obj); }
      w(V + 4, obj); w(V, vi ? 0x7c35a2fc : 0x7c35a2f0); w(V - 4, u32(T - 4)); w(V - 8, 0);
      let stop = false;
      for (let i = 0; i < n && !stop; w(V - 8, ++i)) {
        const x = m.u32(u32(arr + 4 * i));
        if (!same(m.u32(x), dst, A, vi ? 0x7c35a195 : 0x7c35a095)) continue;
        const nc = m.u32(u32(x + 4));
        w(J, 0); w(Q, u32(arr + 4 * i + 4));
        for (let j = 0; j < nc; w(J, ++j), w(Q, u32(arr + 4 * (i + 1 + j)))) {
          const s = m.u32(u32(arr + 4 * (i + 1 + j)));
          w(X, s);
          if (!same(m.u32(s), src, A, vi ? 0x7c35a1cd : 0x7c35a0c9)) continue;
          if (offset(s, A, vi ? 0x7c35a1e1 : 0x7c35a0dd, vi ? x : u32(arr + 4 * i)) !== delta) continue;
          if (!vi) { b = x; stop = true; break; }
          if (b !== 0) {
            const o = offset(x, A, 0x7c35a1f8, x);
            if (offset(b, A - 4, 0x7c35a208, x) !== o) { b = 0; stop = true; break; }
          }
          b = x;
          w(FOUND, x);
        }
        if (stop) break;
      }
      if (!stop && b === 0) {
        w(V - 8, 0);
        for (let i = 0; i < n; w(V - 8, ++i)) {
          const x = m.u32(u32(arr + 4 * i));
          if (same(m.u32(x), dst, A, vi ? 0x7c35a267 : 0x7c35a12f) && !(m.u8(u32(x + 0x14)) & 3)) { b = x; break; }
        }
      }
    }
    w(T - 0x20, b);
    w(T - 0x24, b !== 0 ? u32(obj + offset(b, T - 0x58, 0x7c35a30f, delta)) : 0);
    end();
  }
  function D_cast(R, p, vfDelta, src, target, isRef) {
    return DC().PORTS[0x00a40114](R, 0, p, vfDelta, src, target, isRef);
  }
  // bsearch with the frame msvcr71 leaves (7c36679d): the four registers saved,
  // the low end and num & 1 kept in its own argument slots, the comparator
  // entered at E - 0x1c. Messages copy such dead bytes (008176b0). Only when
  // the caller put the arguments where the original has them: otherwise the
  // frame would lie on the caller's own
  function framedSearch(R, key, base, num, width, cmp) {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(E + o), v);
    if (!E || [key, base, num, width, cmp].some((v, i) => m.u32(u32(E + 4 + 4 * i)) !== u32(v))) return DC().bsearch(R, key, base, num, width, cmp);
    ['ebp', 'ebx', 'esi', 'edi'].forEach((r, i) => saveReg(R, u32(E - 4 - 4 * i), r));
    num = u32(num); width = u32(width);
    let lo = u32(base), hi = u32(Math.imul(u32(num - 1), width) + lo);
    const ask = (ra, p, half) => {
      w(-0x1c, ra);
      return withRegs(R, { ebp: u32(E - 4), ebx: half, esi: p, edi: hi }, () => at(R, u32(E - 0x1c), cmp, 0, key, p)) | 0;
    };
    for (w(8, lo); lo <= hi; w(8, lo)) {
      const half = num >>> 1;
      if (half === 0) return num !== 0 && ask(0x7c36681c, lo, 0) === 0 ? lo : 0;
      const odd = num & 1, mid = u32(Math.imul(odd ? half : half - 1, width) + lo);
      w(0xc, odd);
      const r = ask(0x7c3667dd, mid, half);
      if (r === 0) return mid;
      if (r < 0) { hi = u32(mid - width); num = odd ? half : half - 1; } else { lo = u32(mid + width); num = half; }
    }
    return 0;
  }
  def(0x00a400a6, 5, 'u32', false, (R, _, key, base, num, width, cmp) => framedSearch(R, key, base, num, width, cmp));
  // 0071d170: key id - element id (both pointers to record pointers, id
  // at +4)
  def(0x0071d170, 2, 'u32', false, (R, _, a, b) => u32(DC().byId(R, a, b)));
  // 0071d120 (the comparator for a key that casts to the id interface) is
  // not ported: K is built by 00401760, which stores a constant vftable
  // (00401787), so the first cast at 00404289 always gives the same
  // result, 0 in the original (all 326 calls); 0071d120 is never used.
  SPEC[0x00a40114].inline = SPEC[0x00a400a6].inline = true;
  SPEC[0x0071d170].inline = true;

  // 00a4010e: the CRT qsort (msvcr71's steps, src/core/qsort.js); the
  // comparator is a game function called through `at` (cdecl). Where the
  // DLL keeps its frame does not matter: the comparators read only the
  // two elements.
  // Comparators that are not functions of the ledger (Ghidra did not cut
  // them) run here; the trace records only their callees.
  const CMP = {
    // 006c2b50: pointers to COMP-like objects, null last: -1 when 00461390
    // says a goes first, else 1 when 00420d80 says it goes after
    0x006c2b50: (R, sp, pa, pb) => {
      const m = R.m, a = m.u32(pa), b = m.u32(pb);
      if (!a) return b ? 1 : 0;
      if (!b) return -1;
      if (at(R, sp - 0x10, 0x00461390, a, b) & 0xff) return -1;
      return (at(R, sp - 0x10, 0x00420d80, a, b) & 0xff) ? 1 : 0;
    },
  };
  // (inline: the tracer records no entry or exit of a DLL thunk)
  // The DLL's frames are kept as it leaves them, for messages copy such
  // dead bytes (006d53e0, 00660d00, then 008176b0): qsort (7c36695f), Q its
  // esp: the range at Q+0x10 / +0x14, the number of ranges put off at
  // Q+0x18, a swap's counter at Q+0x1c, the ranges at Q+0x20 and Q+0x98;
  // its short sort (7c3668fb); the comparator entered at the original's esp
  // with the registers held there. The steps are src/core/qsort.js's.
  function framedSort(R, base, num, width, call) {
    const m = R.m, E = R.sp, Q0 = u32(E - 0x110), w = (o, v) => m.w32(u32(Q0 + o), v);
    let lo = base, hi = u32(base + (num - 1) * width), n = 0;
    saveReg(R, u32(E - 0x104), 'ebp'); saveReg(R, u32(E - 0x108), 'ebx');
    saveReg(R, u32(E - 0x10c), 'esi'); saveReg(R, u32(E - 0x110), 'edi');
    w(0x18, 0); w(0x10, lo); w(0x14, hi);
    let edi = null;                      // (the caller's until the first partition)
    const swap = (a, b) => {
      if (a === b) return;
      for (let k = 0; k < width; k++) { const x = m.u8(a + k), y = m.u8(b + k); m.w8(b + k, x); m.w8(a + k, y); }
    };
    const run = (sp, ra, a, b, regs) => {
      m.w32(u32(sp + 8), b); m.w32(u32(sp + 4), a); m.w32(sp, ra);
      return withRegs(R, Object.assign({}, R.regs, { ebp: width }, regs), () => call(sp, a, b));
    };
    const short = () => {
      w(-4, m.u32(u32(E + 0x10))); w(-8, width); w(-0xc, lo); w(-0x10, 0x7c3669c3); w(-0x14, width);
      if (edi === null) saveReg(R, u32(Q0 - 0x18), 'edi'); else w(-0x18, edi);
      if (hi <= lo) return;
      w(-0x1c, lo); w(-0x20, hi);
      for (let top = hi; top > lo; top -= width) {
        let max = lo;
        for (let p = lo + width; p <= top; p += width) {
          if (run(u32(Q0 - 0x2c), 0x7c36691c, p, max, { ebx: max, esi: p, edi: top }) > 0) max = p;
        }
        swap(max, top);
      }
    };
    for (;;) {
      const size = Math.floor((hi - lo) / width) + 1;
      let next = false;
      if (size <= 8) short();
      else {
        let mid = lo + Math.floor(size / 2) * width, low = lo, high = hi;
        const c = (ra, a, b) => run(u32(Q0 - 0xc), ra, a, b, { ebx: low, esi: high, edi: mid });
        if (c(0x7c366a00, lo, mid) > 0) swap(lo, mid);
        if (c(0x7c366a32, lo, hi) > 0) swap(lo, hi);
        if (c(0x7c366a64, mid, hi) > 0) swap(mid, hi);
        for (;;) {
          let over = false;
          if (mid > low) {
            do low += width; while (low < mid && c(0x7c366aa2, low, mid) <= 0);
            over = low < mid;
          }
          if (!over) do low += width; while (low <= hi && c(0x7c366ac2, low, mid) <= 0);
          do high -= width; while (high > mid && c(0x7c366ada, high, mid) > 0);
          if (high < low) break;
          if (high !== low) { swap(low, high); w(0x1c, 0); }
          if (mid === high) mid = low;
        }
        high += width;
        let found = false;
        if (mid < high) {
          do high -= width; while (high > mid && c(0x7c366b3b, high, mid) === 0);
          found = mid < high;
        }
        if (!found) do high -= width; while (high > lo && c(0x7c366b5c, high, mid) === 0);
        edi = u32(high - lo);
        const put = (a, b) => { w(0x20 + 4 * n, a); w(0x98 + 4 * n, b); w(0x18, ++n); };
        if ((high - lo) >= (hi - low)) {
          if (lo < high) put(lo, high);
          if (low < hi) { w(0x10, lo = low); next = true; }
        } else {
          if (low < hi) put(low, hi);
          if (lo < high) { w(0x14, hi = high); next = true; }
        }
      }
      if (next) continue;
      w(0x18, --n);
      if (n < 0) return;
      w(0x10, lo = m.u32(u32(Q0 + 0x20 + 4 * n)));
      w(0x14, hi = m.u32(u32(Q0 + 0x98 + 4 * n)));
    }
  }
  def(0x00a4010e, 4, null, false, (R, _, base, num, width, cmp) => {
    if (u32(num) < 2 || u32(width) === 0) return;
    const g = CMP[u32(cmp)];
    framedSort(R, u32(base), u32(num), u32(width), g ? (sp, a, b) => g(R, sp, a, b) : (sp, a, b) => at(R, sp, cmp, null, a, b) | 0);
  });
  SPEC[0x00a4010e].inline = true;

  // -- dates (SI_SHORT_DATE: +4 i16 day of the year from 0, +6 u16 year) -------------
  // the Gregorian leap year test of the date code (on a year >= 0)
  const leap = y => (y % 2 !== 1) && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  // a function-static SI_SHORT_DATE, made on first use (its destructor
  // registered with atexit)
  function staticDate(R, sp, guard, obj, dtor) {
    const m = R.m;
    if (m.u8(guard) & 1) return;
    m.w32(guard, m.u32(guard) | 1);
    m.w32(obj, 0x00ab53bc);
    m.w16(obj + 6, 0x76c);
    m.w16(obj + 4, 0);
    // 00a40140 atexit: the exe's own table when it has one (00a405ca),
    // else msvcr71 _onexit; the oracle's stand-ins keep nothing, so only
    // the read of the table pointer (00a4011a) is left (as game-util.js).
    // Not a traced call: it ends in a jump, so it has no exit record.
    void sp; void dtor;
    m.u32(0x00f94ea8);
  }
  // 00975ee0: days from `other` to this (the walk leaves its last year in
  // the static date at 00eecc7c)
  def(0x00975ee0, 1, 'u32', true, (R, ecx, o) => {
    const m = R.m, E = R.sp;
    m.w32(E - 4, ecx);
    ['ebx', 'ebp', 'esi', 'edi'].forEach((k, i) => saveReg(R, u32(E - 8 - 4 * i), k));
    staticDate(R, E - 0x1c, 0x00eecc84, 0x00eecc7c, 0x00ab28a0);
    let n = 0;
    const ya = m.u16(ecx + 6), yb = m.u16(o + 6);
    const before = ya < yb || (ya === yb && m.i16(ecx + 4) < m.i16(o + 4));
    if (before) {
      if (ya !== yb) {
        let y = ya;
        m.w16(0x00eecc82, y);
        m.w16(0x00eecc80, m.u16(ecx + 4));
        while (y < m.u16(o + 6)) {
          n = (n - (leap((y - 1) & 0xffff) ? 0x16e : 0x16d)) | 0;
          y = (y + 1) & 0xffff;
          m.w16(0x00eecc82, y);
        }
      }
    } else if (ya !== yb) {
      let y = ya;
      m.w16(0x00eecc82, y);
      m.w16(0x00eecc80, m.u16(ecx + 4));
      while (y > m.u16(o + 6)) {
        y = (y - 1) & 0xffff;
        n = (n + (leap(y) ? 0x16e : 0x16d)) | 0;
        m.w16(0x00eecc82, y);
      }
    }
    return u32(n + (m.i16(ecx + 4) - m.i16(o + 4)));
  });
  // 00976090: day of the week (1-7) of a date
  def(0x00976090, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    const yr = m.u16(ecx + 6);
    const y = yr - 0x640;
    let n = m.i16(ecx + 4) + Math.trunc(y / 400) + y * 0x16d;
    n = (n - Math.trunc(y / 100)) | 0;
    n = (n + Math.trunc(y / 4)) | 0;
    if (at(R, E - 0x14, 0x00975bd0, null, yr) & 0xff) n = (n - 1) | 0;
    let r = (n % 7) + 1;
    if (i16(r) > 7) r -= 7;
    return u32(r);
  });
  // 009762d0: this moved back by n days (forward through 009761a0 when n
  // is negative) into the static date at 00eecc94, which is returned
  def(0x009762d0, 1, 'u32', true, (R, ecx, n) => {
    const m = R.m, E = R.sp;
    const S = 0x00eecc94;
    staticDate(R, E - 0xc, 0x00eecc9c, S, 0x00ab28c0);
    if (i16(n) < 0) {
      m.w16(S + 6, m.u16(ecx + 6));
      m.w16(S + 4, m.u16(ecx + 4));
      const r = at(R, E - 0xc, 0x009761a0, S, u32(-n));
      m.w16(S + 6, m.u16(r + 6));
      m.w16(S + 4, m.u16(r + 4));
      return S;
    }
    let y = m.u16(ecx + 6);
    m.w16(S + 6, y);
    let d = (m.u16(ecx + 4) - n) & 0xffff;
    m.w16(S + 4, d);
    for (;;) {
      y = (y - 1) & 0xffff;
      if (i16(d) >= 0) break;
      d = (d + (leap(y) ? 0x16e : 0x16d)) & 0xffff;
      m.w16(S + 6, y);
    }
    m.w16(S + 4, d);
    return S;
  });
  // 00995b80: a SI_DATE (+8 a byte kept) moved back n days, by value
  def(0x00995b80, 2, 'u32', true, (R, ecx, out, n) => {
    const m = R.m, E = R.sp;
    m.w32(E - 0x20, 0);
    m.w32(E - 0x20, 0x00ab53bc);
    m.w16(E - 0x1c, m.u16(ecx + 4));
    m.w16(E - 0x1a, m.u16(ecx + 6));
    m.w32(E - 4, 0);
    m.w16(E - 0x12, 0x76c);
    m.w16(E - 0x14, 0);
    m.w32(E - 0x18, 0x00add61c);
    m.w8(E - 0x10, 0);
    m.w8(E - 4, 1);
    const r = at(R, E - 0x30, 0x009762d0, ecx, n);
    const yr = m.u16(r + 6), dy = m.u16(r + 4);
    m.w16(out + 6, yr);
    m.w8(out + 8, m.u8(ecx + 8));
    m.w16(out + 4, dy);
    m.w32(out, 0x00add61c);
    return u32(out);
  });

  // -- modules and exported functions ------------------------------------------------
  // KERNEL32 as the oracle answers (gamevm.py): only the game's own exe
  // loads (its base), FreeLibrary succeeds, GetProcAddress looks in the
  // exe's export table.
  const EXE_BASE = 0x00400000;
  function loadLibraryA(R, p) {
    const s = [];
    for (let a = u32(p), c; (c = R.m.u8(a)); a++) s.push(String.fromCharCode(c));
    return s.join('').replace(/\//g, '\\').split('\\').pop().toLowerCase() === 'cm0304.exe' ? EXE_BASE : 0;
  }
  function freeLibrary() { return 1; }
  let exports = null;
  function getProcAddress(R, h, p) {
    if (u32(h) !== EXE_BASE) return 0;
    if (!exports) exports = R.exeExports ? R.exeExports() : null;
    if (!exports) throw new Error('GetProcAddress: no export table');
    const s = [];
    for (let a = u32(p), c; (c = R.m.u8(a)); a++) s.push(String.fromCharCode(c));
    return exports.get(s.join('')) || 0;
  }
  // 009dcda0: free the module handle at *this
  def(0x009dcda0, 0, null, true, (R, ecx) => {
    const m = R.m;
    const h = m.u32(ecx);
    if (h) { freeLibrary(R, h); m.w32(ecx, 0); }
  });
  // 009dcdc0: a function by name (STRING): GetProcAddress when a module is
  // loaded, else the registered table at 00f918e0 (count i16 at 00f918e8;
  // entry +0xc the address)
  def(0x009dcdc0, 1, 'u32', true, (R, ecx, name) => {
    const m = R.m, E = R.sp;
    const h = m.u32(ecx);
    if (h) {
      const p = at(R, E - 8, 0x0097a6a0, name);
      return getProcAddress(R, h, p);
    }
    for (let i = 0; ; i++) {
      if (!(i16(i) < m.i16(0x00f918e8))) return 0;
      const e = vat(R, E - 0x10, 0x00f918e0, 0x24, u32(i));
      if (at(R, E - 0x10, 0x0097a7e0, name, e) & 0xff) {
        const f = vat(R, E - 0x10, 0x00f918e0, 0x24, u32(i));
        return m.u32(f + 0xc);
      }
    }
  });
  // 009dcf40: load the module named by the STRING (plus the suffix at
  // 00c4f2f0) into *this, or find the name in the table at 00f918ec
  def(0x009dcf40, 1, 'u8', true, (R, ecx, name) => {
    const m = R.m, E = R.sp;
    const S = E - 0x24, T = E - 0x18;
    at(R, E - 0x38, 0x0097ac50, S, name);
    m.w32(E - 4, 0);
    let t = at(R, E - 0x38, 0x0097cd70, T, 0x00c4f2f0);
    m.w8(E - 4, 1);
    t = t ? u32(t + 4) : 0;
    at(R, E - 0x38, 0x0097bb70, S, t);
    m.w8(E - 4, 0);
    at(R, E - 0x34, 0x0097acb0, T);
    const h = m.u32(ecx);
    if (h) { freeLibrary(R, h); m.w32(ecx, 0); }
    const lib = loadLibraryA(R, m.u32(m.u32(E - 0x20) + 8));
    m.w32(ecx, lib);
    let ok = lib !== 0;
    if (!ok) {
      m.w8(E + 4, 0);
      for (let b = 0; i8(b) < m.i8(0x00f918f4); b = (b + 1) & 0xff) {
        const e = vat(R, E - 0x3c, 0x00f918ec, 0x24, m.u32(E + 4));
        if (at(R, E - 0x38, 0x0097a7e0, e, name) & 0xff) { ok = true; break; }
        m.w8(E + 4, b + 1);
      }
    }
    m.w32(E - 4, 0xffffffff);
    at(R, E - 0x34, 0x0097acb0, S);
    return ok ? 1 : 0;
  });
  // 009dd060: whether the module named by the STRING is in the table at
  // 00f918ec or loads (then freed again)
  def(0x009dd060, 1, 'u8', false, (R, _, name) => {
    const m = R.m, E = R.sp;
    const S = E - 0x24, T = E - 0x18;
    at(R, E - 0x34, 0x0097ac50, S, name);
    m.w32(E - 4, 0);
    m.w8(E + 4, 0);
    let ok = false;
    for (let b = 0; i8(b) < m.i8(0x00f918f4); ) {
      const e = vat(R, E - 0x38, 0x00f918ec, 0x24, m.u32(E + 4));
      if (at(R, E - 0x34, 0x0097a7e0, e, name) & 0xff) { ok = true; break; }
      b = (b + 1) & 0xff;
      m.w8(E + 4, b);
    }
    if (!ok) {
      let t = at(R, E - 0x34, 0x0097cd70, T, 0x00c4f2f0);
      m.w8(E - 4, 1);
      t = t ? u32(t + 4) : 0;
      at(R, E - 0x34, 0x0097bb70, S, t);
      m.w8(E - 4, 0);
      at(R, E - 0x30, 0x0097acb0, T);
      const lib = loadLibraryA(R, m.u32(m.u32(E - 0x20) + 8));
      if (lib) { freeLibrary(R, lib); ok = true; }
    }
    m.w32(E - 4, 0xffffffff);
    at(R, E - 0x30, 0x0097acb0, S);
    return ok ? 1 : 0;
  });

  // -- functions outside the ledger -------------------------------------
  // Ghidra did not cut these, so the ledger and the trace have no rows for
  // them: their callees appear as the caller's (inline in the checks).
  // 004c70d0: element k (8 bytes each, +4 base, +8 i16 count) or 0
  def(0x004c70d0, 1, 'u32', true, (R, ecx, k) => {
    const m = R.m, i = i16(k);
    if (i < 0 || i >= m.i16(ecx + 8)) return 0;
    return u32(m.u32(ecx + 4) + i * 8);
  });
  // 0072f520: element k of that array set to (a, b), the array grown to
  // k+1 first (00401050 on the block allocator 00eecc70, new elements 0)
  def(0x0072f520, 4, null, true, (R, ecx, a, b, k) => {
    const m = R.m, E = R.sp, i = i16(k);
    if (i < m.i16(ecx + 8)) {
      const at8 = u32(m.u32(ecx + 4) + i * 8);
      m.w32(at8, a); m.w32(at8 + 4, b);
      return;
    }
    const n = i16(i + 1), old = m.i16(ecx + 8);
    const p = at(R, E - 0x1c, 0x00401050, 0x00eecc70, m.u32(ecx + 4), u32(n * 8));
    m.w32(ecx + 4, p);
    for (let q = old * 2; q < n * 2; q++) m.w32(u32(p + q * 4), 0);
    const e = u32(m.u32(ecx + 4) + i * 8);
    m.w32(e, a); m.w32(e + 4, b);
    m.w16(ecx + 8, n);
  });
  // 007a7640: a 6-byte entry (dword a, word b) added to the array whose
  // count is the byte at +8 (grown by 007a7680); the new index back
  def(0x007a7640, 2, 'u32', true, (R, ecx, a, b) => {
    const m = R.m, E = R.sp;
    at(R, E - 0x10, 0x007a7680, ecx, (m.u8(ecx + 8) + 1) & 0xff, 0);
    const e = u32(m.u32(ecx + 4) + m.i8(ecx + 8) * 6);
    m.w32(e, a);
    m.w16(e + 4, b);
    const n = (m.u8(ecx + 8) + 1) & 0xff;
    m.w8(ecx + 8, n);
    return u32(n - 1);
  });
  SPEC[0x004c70d0].inline = SPEC[0x0072f520].inline = SPEC[0x007a7640].inline = true;
  // the calls the qsort port makes (the comparator's callees) are not
  // entered at the original's esp: msvcr71's qsort frames are not modelled
  SPEC[0x00a4010e].espFree = true;

  // -- exception frames -------------------------------------------------
  // The functions below open an SEH frame (state -1, handler, previous
  // fs:[0]) and link it in fs:[0] (the TEB's first word) for their run,
  // as the original does; the frame words stay on the stack afterwards,
  // and later code that reads stack bytes it never wrote can see them.
  // 006cb590 aligns its frame to 8 first.
  const TEB = 0x0efe0000;
  const SEH = {
    0x004017f0: 0xa4078e, 0x00404230: 0xa40913, 0x007306d0: 0xa73a42, 0x007a6020: 0xa788f0,
    0x007a67b0: 0xa78918, 0x007a8dc0: 0xa78a63, 0x007aa020: 0xa78c44, 0x007aff50: 0xa7993e,
    0x007cee40: 0xa7aa99, 0x00806a10: 0xa7dc78, 0x008088a0: 0xa7dc58, 0x008089d0: 0xa7dc58,
    0x00808c50: 0xa7dc78, 0x008b7ea0: 0xa862eb, 0x0097bba0: 0xa88421, 0x00995b80: 0xa8ba00,
    0x009dcf40: 0xa91880, 0x009dd060: 0xa91880, 0x006cb590: 0xa6ce80,
  };
  function withSeh(P, SPEC) {
    for (const k of Object.keys(SPEC)) {
      const h = SEH[k];
      if (h === undefined || SPEC[k].seh) continue;
      const fn = SPEC[k].fn;
      const g = (R, ...a) => {
        const m = R.m, E = R.sp;
        const reg = u32(k == 0x006cb590 ? ((E - 4) & ~7) - 0xc : E - 0xc);
        m.w32(reg + 8, 0xffffffff);
        m.w32(reg + 4, h);
        m.w32(reg, m.u32(TEB));
        m.w32(TEB, reg);
        try { return fn(R, ...a); } finally { m.w32(TEB, m.u32(reg)); }
      };
      P[k] = g;
      SPEC[k].fn = g;
      SPEC[k].seh = h;
    }
  }
  withSeh(P, SPEC);

  // _ftol (00a40030) called at esp, returning to ra: toward zero, the low
  // dword of the 64-bit integer; and what it leaves below esp, which later
  // code copies out of locals it never set: the return address, its saved
  // ebp, and in its frame (aligned to 16) the number as a float (+0x18), the
  // nearest whole number (+0x10, 8 bytes) and, when that is not 0, the
  // difference as a float (+0)
  const fv = new DataView(new ArrayBuffer(4));
  function ftolAt(R, esp, ra, x) {
    const m = R.m, F = ((esp - 0x28) & ~0xf) >>> 0;
    const flt = (a, v) => { fv.setFloat32(0, v, true); m.w32(a >>> 0, fv.getUint32(0, true)); };
    m.w32((esp - 4) >>> 0, ra);
    saveReg(R, (esp - 8) >>> 0, 'ebp');
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    if (Math.abs(x) < 4503599627370496) {
      const f = Math.floor(x), d = x - f, n = d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
      const big = BigInt(n);
      flt(F + 0x18, x);
      m.w32((F + 0x10) >>> 0, Number(BigInt.asUintN(32, big)));
      m.w32((F + 0x14) >>> 0, Number(BigInt.asUintN(32, big >> 32n)));
      if (n !== 0) flt(F, x - n);
    }
    const t = Math.trunc(x);
    return Math.abs(t) < 2147483648 ? t | 0 : Number(BigInt.asIntN(32, BigInt(t)));
  }

  const api = { PORTS: P, SPEC, ftolAt, at, vat, pat, def, withRegs, keepRegs, saveReg, u32, i16, i8, loadLibraryA, getProcAddress, EXE_BASE, withSeh };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesBase = api;
})(this);
