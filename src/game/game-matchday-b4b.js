// W1-Z8: block b4b of the match-day set-up (tools/game-oracle/w1z5-blocks.tsv),
// root 007ce750: whether a player can play for a side in a fixture (al 1),
// or a reason code written through the out pointer (al 0). Ported from
// cm0304.exe 4.1.5; only save 2007-205 reaches it (3 calls in the D2 step
// 0043cb6e/0061c970#1).
//
// Conventions as in game-matchday.js: a port is fn(R, ecx, ...stack
// arguments); `E` is its entry esp (R.sp when called: the return-address
// slot); callees are entered at the original's esp for the call (`at` /
// `vat` of game-rules-base.js). Compared call by call in
// src/test/game-matchday-b4b.test.js. Branches the traced calls do not take
// are ported from the disassembly (marked "untested"); a callee that is not
// ported throws Unported by itself; a few tails throw Unported with the
// address (docs/game-heap.md 52 lists them). Registered through
// game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat, withRegs } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  // the secondary base of an object with a virtual base: this + 4 plus the
  // offset at [[this + 4] + 4] (read again at each use, as the original)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));
  // the third base: this plus the offset at [[this + 4] + 8]
  const vbase8 = (m, p) => u32(p + (m.u32(u32(m.u32(u32(p + 4)) + 8)) | 0));
  // vtordisp thunks: this moved back by [this - 4], plus k, then a tail
  // jump to f
  function thunk(addr, k, f, args, ret) {
    def(addr, args, ret, (R, t, ...a) => R.call(f, u32(t - R.m.u32(u32(t - 4)) + k), ...a));
  }
  // a dword slot whose low byte is replaced (the original keeps a byte
  // counter in the low byte of a pushed register's or an argument's slot,
  // and passes the whole dword on)
  const setLo = (m, a, b) => m.w8(a, b & 0xff);

  const TEB = 0x0efe0000;
  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  // a function-static value: guard bit 1 of `guard`, then `slot` =
  // 009824d0(the byte at `arg`), called at `sp`; the SEH state at `state`
  // is 0 during the call and -1 after
  function staticObj(R, guard, slot, arg, sp, state) {
    const m = R.m;
    if ((m.u8(guard) & 1) !== 0) return;
    m.w32(guard, m.u32(guard) | 1);
    m.w32(state, 0);
    m.w32(slot, u32(at(R, sp, 0x009824d0, null, m.u8(arg))));
    m.w32(state, 0xffffffff);
  }

  const SI_SHORT_DATE = 0x00ab53bc;

  // ---------------------------------------------------------------------
  // small getters
  // ---------------------------------------------------------------------

  // 00522d40: bit 0 of the byte +0x3c (eax 0 / 1)
  def(0x00522d40, 0, 'u32', (R, t) => R.m.u8(u32(t + 0x3c)) & 1);
  // 007bb820: eax 1 when the byte +0x8d is 8, else 0
  def(0x007bb820, 0, 'u32', (R, t) => (R.m.u8(u32(t + 0x8d)) === 8 ? 1 : 0));
  // 0072ac30: al by the byte +0x63: 3 -> 0x13, 7 -> 0x14, 5 -> 0x15,
  // 6 -> 0x12, else 0x64
  def(0x0072ac30, 0, 'u8', (R, t) => {
    const b = R.m.u8(u32(t + 0x63));
    return b === 3 ? 0x13 : b === 7 ? 0x14 : b === 5 ? 0x15 : b === 6 ? 0x12 : 0x64;
  });
  // 0074ec00: eax 1 when the u16 at +0xbc / +0xbe equal the game date's
  // day / year (00d54f9c / 00d54f9e), else 0
  def(0x0074ec00, 0, 'u32', (R, t) => {
    const m = R.m;
    return m.u16(0x00d54f9c) === m.u16(u32(t + 0xbc)) && m.u16(0x00d54f9e) === m.u16(u32(t + 0xbe)) ? 1 : 0;
  });
  // 0076daa0 (vtordisp thunk, falling into 0076dab0): al 1 when the byte
  // at (this - [this - 4]) - 0x60 has bit 0 or 2, else 0
  def(0x0076daa0, 0, 'u8', (R, t) => ((R.m.u8(u32(t - R.m.u32(u32(t - 4)) - 0x60)) & 5) !== 0 ? 1 : 0));

  // ---------------------------------------------------------------------
  // list lookups (tail jumps to a list's vf +0x24, the item getter)
  // ---------------------------------------------------------------------

  // 00797130 (thiscall; i): item i (a signed byte below the count byte
  // +0x18) of the list at +0x10, by a tail jump to its vf +0x24; else 0
  def(0x00797130, 1, 'u32', (R, t, i) => {
    const b = i8(i);
    if (b < 0 || b >= i8(R.m.u8(u32(t + 0x18)))) return 0;
    return R.vcall(u32(t + 0x10), 0x24, i);
  });
  // 00769330 (thiscall): 00797130(0) of the object at +0x2c; 0 without one
  def(0x00769330, 0, 'u32', (R, t) => {
    const o = R.m.u32(u32(t + 0x2c));
    if (o === 0) return 0;
    return at(R, u32(R.sp - 8), 0x00797130, o, 0);
  });
  // 007b8d10 (thiscall; i): a tail jump to the vf +0x24 of the list at
  // [this + 0x1c] + 0xc
  def(0x007b8d10, 1, 'u32', (R, t, i) => R.vcall(u32(R.m.u32(u32(t + 0x1c)) + 0xc), 0x24, i));
  // 007a71a0 (thiscall; i): item i of the list at +0x40 (tail jump to its
  // vf +0x24) when the signed byte i is below the byte +0x48; else 0
  def(0x007a71a0, 1, 'u32', (R, t, i) => {
    if (i8(i) >= i8(R.m.u8(u32(t + 0x48)))) return 0;
    return R.vcall(u32(t + 0x40), 0x24, i);
  });
  // 007b5970 (thiscall; i): with an object at +0x80: i 0xff means the byte
  // +0x69 (written into the argument's low byte); then 007a71a0 (tail jump)
  // on the object's +0x28 when 0 <= i < its byte +0x48; else 0
  def(0x007b5970, 1, 'u32', (R, t, i) => {
    const m = R.m;
    const E = R.sp;
    const d = m.u32(u32(t + 0x80));
    if (d === 0) return 0;
    let a = u32(i);
    if ((a & 0xff) === 0xff) {
      setLo(m, u32(E + 4), m.u8(u32(t + 0x69)));
      a = m.u32(u32(E + 4));
    }
    const c = m.u32(u32(d + 0x28));
    if (i8(a) >= i8(m.u8(u32(c + 0x48))) || i8(a) <= -1) return 0;
    return R.call(0x007a71a0, c, a);
  });

  // ---------------------------------------------------------------------
  // player status (through the virtual base, +0xcc)
  // ---------------------------------------------------------------------

  // 0075f730 (this = the base +0xcc): from the last item of the list at
  // this - 0x6c (count byte this - 0x64) down, the first whose vf +0x1c
  // gives 1 or 2; else 0. The counter is the low byte of the pushed this.
  def(0x0075f730, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    let bl = (m.u8(u32(t - 0x64)) - 1) & 0xff;
    setLo(m, u32(E - 4), bl);
    while (i8(bl) > -1) {
      const e = u32(vat(R, u32(E - 0x18), u32(t - 0x6c), 0x24, m.u32(u32(E - 4))));
      if ((vat(R, u32(E - 0x14), e, 0x1c) & 0xff) === 1) return e;
      if ((vat(R, u32(E - 0x14), e, 0x1c) & 0xff) === 2) return e;
      bl = (bl - 1) & 0xff;
      setLo(m, u32(E - 4), bl);
    }
    return 0;
  });
  thunk(0x0076db10, 0xcc, 0x0075f730, 0, 'u32');

  // 0075f6b0 (this = the base +0xcc): the first item e of the list at
  // this - 0x6c whose +8's vf +0x18 is true and (its vf +0x1c is 0 or 5)
  // and (its vf +0x58 is false, or there is no object at this - 0x7c, or
  // that object's +0x1c is e's +8); else 0
  def(0x0075f6b0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    // 0075f6b1..b4 push ebx, ebp, esi, edi: the caller's registers sit at E-8 .. E-0x14
    // (a later callee's dead slot is compared there; W2-ASK)
    for (const [o, r] of [[8, 'ebx'], [0xc, 'ebp'], [0x10, 'esi'], [0x14, 'edi']])
      if (R.regs && R.regs[r] != null) m.w32(u32(E - o), R.regs[r]);
    let bl = 0;
    setLo(m, u32(E - 4), bl);
    if (i8(m.u8(u32(t - 0x64))) <= 0) return 0;
    do {
      const e = u32(vat(R, u32(E - 0x1c), u32(t - 0x6c), 0x24, m.u32(u32(E - 4))));
      if ((vat(R, u32(E - 0x18), m.u32(u32(e + 8)), 0x18) & 0xff) !== 0) {
        let take = (vat(R, u32(E - 0x18), e, 0x1c) & 0xff) === 0;
        if (!take) take = (vat(R, u32(E - 0x18), e, 0x1c) & 0xff) === 5;
        if (take) {
          m.w32(u32(E - 0x18), 0x0075f6ff);     // (0088f710 copies this return address)
          if ((vat(R, u32(E - 0x18), e, 0x58) & 0xff) === 0) return e;
          const o = m.u32(u32(t - 0x7c));
          if (o === 0) return e;
          if (m.u32(u32(o + 0x1c)) === m.u32(u32(e + 8))) return e;
        }
      }
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
    } while (i8(bl) < i8(m.u8(u32(t - 0x64))));
    return 0;
  });
  thunk(0x0076db00, 0xcc, 0x0075f6b0, 0, 'u32');

  // 0079a980 (thiscall; not in the block table: reached by 0075f040's tail
  // jump): the number of items (count byte +8) whose vf +0x1c gives a
  // record with first byte 0xb or 0xc; al. The item index is the low byte
  // of an uninitialised local dword (E-4), passed whole. (untested)
  def(0x0079a980, 0, 'u8', (R, t) => {
    const m = R.m;
    const E = R.sp;
    let n = 0, bl = 0;
    m.w8(u32(E - 5), 0);
    setLo(m, u32(E - 4), 0);
    if (i8(m.u8(u32(t + 8))) <= 0) return 0;
    do {
      const r = u32(vat(R, u32(E - 0x18), t, 0x1c, m.u32(u32(E - 4))));
      const b = m.u8(r);
      if (b === 0xb || b === 0xc) { n = (n + 1) & 0xff; m.w8(u32(E - 5), n); }
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
    } while (i8(bl) < i8(m.u8(u32(t + 8))));
    return m.u8(u32(E - 5));
  });
  // 0075f040 (this = the base +0xcc): al 0 without an object at
  // this - 0x34; else a tail jump to its 0079a980
  def(0x0075f040, 0, 'u8', (R, t) => {
    const o = R.m.u32(u32(t - 0x34));
    if (o === 0) return 0;
    return R.call(0x0079a980, o);
  });
  thunk(0x0076da70, 0xcc, 0x0075f040, 0, 'u8');

  // 00723c90 (thiscall): the object of vf +0xdc's result +8, when it has
  // items (signed byte +0x60 above 0): item 0 of its list at +0x58;
  // else 0
  def(0x00723c90, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    const a = u32(vat(R, u32(E - 4), t, 0xdc));
    if (a === 0) return 0;
    const o = m.u32(u32(a + 8));
    if (o === 0) return 0;
    if (i8(m.u8(u32(o + 0x60))) <= 0) return 0;
    return u32(vat(R, u32(E - 8), u32(o + 0x58), 0x24, 0));
  });

  // 00728a30 (thiscall; c): al 1 when c is the virtual base's vf +0x90 or
  // vf +0x84, or one of its vf +0xbc(i, 0) for i below its vf +0xc0; al 0
  // for c 0 or none. The counter is the low byte of c's argument slot.
  def(0x00728a30, 1, 'u8', (R, t, c) => {
    const m = R.m;
    const E = R.sp;
    if (u32(c) === 0) return 0;
    const vb = () => vbase(m, t);
    if (u32(vat(R, u32(E - 0xc), vb(), 0x90)) === u32(c)) return 1;
    if (u32(vat(R, u32(E - 0xc), vb(), 0x84)) === u32(c)) return 1;
    let bl = 0;
    setLo(m, u32(E + 4), bl);
    let n = vat(R, u32(E - 0x10), vb(), 0xc0);
    while (i8(bl) < i8(n)) {
      if (u32(vat(R, u32(E - 0x18), vb(), 0xbc, m.u32(u32(E + 4)), 0)) === u32(c)) return 1;
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E + 4), bl);
      n = vat(R, u32(E - 0x10), vb(), 0xc0);
    }
    return 0;
  });

  // 0076b4d0 (thiscall): al 0 when the virtual base's vf +0x90 is 0; else
  // al 1 when an item of the list at the third base +0x4c (count byte
  // +0x54) has vf +0x1c 2. The counter is the low byte of the pushed this.
  def(0x0076b4d0, 0, 'u8', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    if (u32(vat(R, u32(E - 0xc), vbase(m, t), 0x90)) === 0) return 0;
    let bl = 0;
    setLo(m, u32(E - 4), bl);
    while (i8(bl) < i8(m.u8(u32(vbase8(m, t) + 0x54)))) {
      const e = u32(vat(R, u32(E - 0x14), u32(vbase8(m, t) + 0x4c), 0x24, m.u32(u32(E - 4))));
      if ((vat(R, u32(E - 0x10), e, 0x1c) & 0xff) === 2) return 1;
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
    }
    return 0;
  });

  // 007695d0 (thiscall): the object at the third base +0x2c when its
  // 0074ec00 holds; else the first of the virtual base's vf +0xbc(i, 0),
  // i below its vf +0xc0, whose 0074ec00 holds (fetched again to return
  // it); else the object at the third base +0x3c when its 0074ec00 holds;
  // else 0
  def(0x007695d0, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    const o1 = m.u32(u32(vbase8(m, t) + 0x2c));
    if (o1 !== 0 && (at(R, u32(E - 0xc), 0x0074ec00, o1) & 0xff) !== 0) return m.u32(u32(vbase8(m, t) + 0x2c));
    let bl = 0;
    setLo(m, u32(E - 4), bl);
    let n = vat(R, u32(E - 0x14), vbase(m, t), 0xc0);
    while (i8(bl) < i8(n)) {
      const i = m.u32(u32(E - 4));
      const e = u32(vat(R, u32(E - 0x1c), vbase(m, t), 0xbc, i, 0));
      if ((at(R, u32(E - 0x14), 0x0074ec00, e) & 0xff) !== 0) return u32(vat(R, u32(E - 0x1c), vbase(m, t), 0xbc, i, 0));
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E - 4), bl);
      n = vat(R, u32(E - 0x14), vbase(m, t), 0xc0);
    }
    const o2 = m.u32(u32(vbase8(m, t) + 0x3c));
    if (o2 !== 0 && (at(R, u32(E - 0x14), 0x0074ec00, o2) & 0xff) !== 0) return m.u32(u32(vbase8(m, t) + 0x3c));
    return 0;
  });

  // 0080baa0 (thiscall; date): al 0 when the virtual base's vf +0x84 is 0;
  // else 0074fd10 of it with a copy of the date passed by value (untested:
  // 0074fd10 is not ported)
  def(0x0080baa0, 1, 'u8', (R, t, d) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    const o = u32(vat(R, u32(E - 0xc), vbase(m, t), 0x84));
    if (o === 0) return 0;
    const q = u32(E - 0x10);
    m.w32(q, SI_SHORT_DATE);
    m.w16(u32(q + 4), m.u16(u32(d + 4)));
    m.w16(u32(q + 6), m.u16(u32(d + 6)));
    m.w32(u32(E - 4), q);
    return u32(at(R, u32(E - 0x14), 0x0074fd10, o, m.u32(q), m.u32(u32(q + 4)))) !== 0 ? 1 : 0;
  });

  // 006cbf90 (thiscall; c): al 1 when c is the virtual base's vf +0x60, or
  // (with an object at the third base +0x84 and c) 0079abe0 of c's vf +8
  // holds, or (bit 2 of the virtual base's byte +0x10) the static object
  // at 00d53e84 has the date's entry (006c7c00, then its +0x470 list's
  // vf +0x24); else 0. The static is 009824d0(byte 00d0d312), guard bit 1
  // of 00d53e88. Past the first test untested (callees not ported).
  def(0x006cbf90, 1, 'u8', (R, t, c) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a6ce9e);
    staticObj(R, 0x00d53e88, 0x00d53e84, 0x00d0d312, u32(E - 0x18), u32(E - 4));
    const ret = v => { done(); return v; };
    if (u32(vat(R, u32(E - 0x14), vbase(m, t), 0x60)) === u32(c)) return ret(1);
    const o = m.u32(u32(vbase8(m, t) + 0x84));
    if (o !== 0 && u32(c) !== 0) {
      const k = u32(vat(R, u32(E - 0x14), c, 8));
      if ((at(R, u32(E - 0x18), 0x0079abe0, m.u32(u32(vbase8(m, t) + 0x84)), k) & 0xff) !== 0) return ret(1);
    }
    if ((m.u8(u32(vbase(m, t) + 0x10)) & 4) !== 0) {
      const d = u32(at(R, u32(E - 0x14), 0x007ce5c0, vbase(m, t)));
      const s = m.u32(0x00d53e84);
      const i = u32(at(R, u32(E - 0x18), 0x006c7c00, s, d));
      if ((i | 0) > -1 && u32(vat(R, u32(E - 0x18), u32(s + 0x470), 0x24, i)) !== 0) return ret(1);
    }
    return ret(0);
  });

  // 007fc850 (thiscall; a, b, c): the static object at 00d556cc
  // (009824d0(byte 00d0d30c), guard bit 1 of 00d556d0); its +8's 007ce650;
  // al 0 when this's 00769330 gives 0. The rest (this's entries) is
  // shutOut in game-day-slt.js.
  def(0x007fc850, 3, 'u8', (R, t, a, b, l) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a7d581);
    staticObj(R, 0x00d556d0, 0x00d556cc, 0x00d0d30c, u32(E - 0x34), u32(E - 4));
    // the return addresses of the two calls stay in the slot E-0x30, where
    // a later frame (00609ae0's E-0x1c, W2-MD3) reads them back
    m.w32(u32(E - 0x30), 0x007fc8af);
    m.w32(u32(E - 0x24), at(R, u32(E - 0x30), 0x007ce650, m.u32(u32(m.u32(0x00d556cc) + 8))));
    m.w32(u32(E - 0x30), 0x007fc8ba);
    if (u32(at(R, u32(E - 0x30), 0x00769330, t)) === 0) { done(); return 0; }
    const more = node ? require('./game-day-slt.js') : root.CMGameDaySlt;
    try { return more.shutOut(R, t, a, b, l); } finally { done(); }
  });

  // ---------------------------------------------------------------------
  // the fixture side
  // ---------------------------------------------------------------------

  // 008105a0 (thiscall; f): with f's low byte 0 the count byte +0x14 of
  // the object at +0x1c. Else the index of its first item (list at +0xc,
  // index in the argument's low byte) without bit 2 of +0x4c: al 1 for
  // the first item, the index + 1 (eax) when the item has bit 1, else the
  // index; the count when every item has bit 2.
  def(0x008105a0, 1, 'u8', (R, t, f) => {
    const m = R.m;
    const E = R.sp;
    const o = () => m.u32(u32(t + 0x1c));
    if ((f & 0xff) === 0) return m.u8(u32(o() + 0x14));
    let bl = 0;
    setLo(m, u32(E + 4), bl);
    while (i8(bl) < i8(m.u8(u32(o() + 0x14)))) {
      const e = u32(vat(R, u32(E - 0x10), u32(o() + 0xc), 0x24, m.u32(u32(E + 4))));
      if ((m.u8(u32(e + 0x4c)) & 4) === 0) {
        if (bl === 0) return 1;
        if ((m.u8(u32(e + 0x4c)) & 2) !== 0) return bl + 1;
        return bl;
      }
      bl = (bl + 1) & 0xff;
      setLo(m, u32(E + 4), bl);
    }
    return m.u8(u32(o() + 0x14));
  });

  // 007fd140 (thiscall): the competition stage of this fixture. With an
  // object at +4 and this's byte +0x48 below its byte +0x78: its 007b7bc0
  // (+0x48, -1) item s (when s's vf +0x44: s's vf +0x70 must hold, then
  // s = s's vf +0x74(0)). Then by s's vf +0x40: s's vf +0x98's byte +0x44,
  // else (vf +0x3c true) the byte +0x65 of s's vf +0x74(this's byte +0x49)
  // when that is below s's vf +0x70(0), else 0xff (vf +0x3c false); that
  // byte goes to the object's 007b5970. Else 0. The byte is the low byte
  // of the pushed this; the vf +0x74 index the low byte of the caller's
  // ebx (the register shadow).
  def(0x007fd140, 0, 'u32', (R, t) => {
    const m = R.m;
    const E = R.sp;
    m.w32(u32(E - 4), t);
    const o = m.u32(u32(t + 4));
    setLo(m, u32(E - 4), 0xff);
    if (o === 0) return 0;
    const b48 = m.u8(u32(t + 0x48));
    if (i8(b48) >= i8(m.u8(u32(o + 0x78)))) return 0;
    let s = u32(at(R, u32(E - 0x18), 0x007b7bc0, o, b48, 0xffffffff));
    if (s === 0) return 0;
    if ((vat(R, u32(E - 0x10), s, 0x44) & 0xff) !== 0) {
      if ((vat(R, u32(E - 0x10), s, 0x70) & 0xff) === 0) return 0;
      s = u32(vat(R, u32(E - 0x14), s, 0x74, 0));
    }
    const ebx = R.regs && R.regs.ebx !== undefined ? R.regs.ebx : 0;
    m.w32(u32(E - 0x10), ebx);
    if ((vat(R, u32(E - 0x14), s, 0x40) & 0xff) !== 0) {
      const r = u32(vat(R, u32(E - 0x14), s, 0x98));
      setLo(m, u32(E - 4), m.u8(u32(r + 0x44)));
    } else if ((vat(R, u32(E - 0x14), s, 0x3c) & 0xff) !== 0) {
      const bl = m.u8(u32(t + 0x49));
      if (i8(bl) >= i8(vat(R, u32(E - 0x18), s, 0x70, 0))) return 0;
      const r = u32(vat(R, u32(E - 0x18), s, 0x74, u32((ebx & 0xffffff00) | bl)));
      setLo(m, u32(E - 4), m.u8(u32(r + 0x65)));
    }
    return at(R, u32(E - 0x18), 0x007b5970, m.u32(u32(t + 4)), m.u32(u32(E - 4)));
  });

  // 007fcf30 (thiscall; the player's cast p, the person q, the club c):
  // al 0 when a rule of this (the fixture's competition rules) bars the
  // player, else al 1:
  //   - bit 0 of +0x21, with c: c's vf +0x58 and +0x5c false and p's
  //     vf +0x6c true;
  //   - bit 1 of +0x21, with q's +0x20 3: the virtual base's vf +0x28(0)
  //     above 0x18;
  //   - the byte +3 not 0xff: by the object at +0x1c's byte +0xc (bits 3
  //     and 2, the virtual base's vf +0x28(0) below 0x16); with q, p's vf
  //     +0x54 for q's club (0074d2e0) can let him pass;
  //   - c's 0072ac30 below 0x28 and no +0x1c's 00774ad0: p's vf +0x28 of
  //     a date (year c's +0x7c, 009773e0) above it.
  // Arg slot 1 is set to 0 at the byte +3 test (an out slot).
  def(0x007fcf30, 3, 'u8', (R, t, p, q, c) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a7d5d8);
    const ret = v => { done(); return v; };
    m.w32(u32(E - 0x14), t);
    if ((m.u8(u32(t + 0x21)) & 1) !== 0 && u32(c) !== 0 &&
        (vat(R, u32(E - 0x24), c, 0x58) & 0xff) === 0 &&
        (vat(R, u32(E - 0x24), c, 0x5c) & 0xff) === 0 &&
        (vat(R, u32(E - 0x24), p, 0x6c) & 0xff) !== 0) return ret(0);
    if ((m.u8(u32(t + 0x21)) & 2) !== 0 && u32(q) !== 0 && m.u32(u32(q + 0x20)) === 3 &&
        i8(vat(R, u32(E - 0x2c), vbase(m, p), 0x28, 0)) > 0x18) return ret(0);
    let pass = false;
    if (m.u8(u32(t + 3)) !== 0xff) {
      m.w32(u32(E + 4), 0);
      let bl = 0;                                  // bl is the answer of p's vf +0x54 (his club of q, the byte +3, &slot 1)
      if (u32(q) !== 0) {
        const cl = at(R, u32(E - 0x30), 0x0074d2e0, q);
        if ((vat(R, u32(E - 0x34), p, 0x54, cl, m.u8(u32(t + 3)), u32(E + 4)) & 0xff) !== 0) bl = 1;
      }
      const o = m.u32(u32(m.u32(u32(E - 0x14)) + 0x1c));
      if (o === 0) return ret(bl);
      const b = m.u8(u32(o + 0xc));
      if ((b & 8) !== 0) pass = true;
      else {
        const s = m.u32(u32(E + 4));
        if (bl === 0 && s !== 0 && m.u8(s) === 0x1c) return ret(0);
        if ((b & 4) !== 0 && i8(vat(R, u32(E - 0x2c), vbase(m, p), 0x28, 0)) < 0x16) pass = true;
        else if (bl === 0) return ret(0);
      }
    } else pass = true;
    void pass;
    if (u32(c) === 0) return ret(1);
    const bl = i8(at(R, u32(E - 0x28), 0x0072ac30, c));
    if (bl >= 0x28) return ret(1);
    const f = m.u32(u32(m.u32(u32(E - 0x14)) + 0x1c));
    if (f !== 0 && (at(R, u32(E - 0x28), 0x00774ad0, f) & 0xff) !== 0) return ret(1);
    const d = u32(E - 0x14);
    m.w32(d, SI_SHORT_DATE);
    at(R, u32(E - 0x38), 0x009773e0, d, 1, 0, m.u16(u32(c + 0x7c)), 0);
    const y = m.u16(u32(c + 0x7c)), gy = m.u16(0x00d54f9e);
    m.w32(u32(E - 4), 0);
    if (y !== gy && y !== gy - 1) m.w16(u32(E - 0xe), gy);
    if (i8(vat(R, u32(E - 0x2c), vbase(m, p), 0x28, d)) > bl) return ret(0);
    return ret(1);
  });

  // ---------------------------------------------------------------------
  // 007ce750 (thiscall; side f, date a, entry x, out, b): the root, the
  // player's vf +0x74 (called by block b5's 006dc7b0 with the game date).
  // al 1 when the player (this) can play for side f in entry x; else al 0
  // and *out = the reason (1, 3 .. 0xb). Frame: SEH record E-0xc .. E-4,
  // locals E-0x14 (the club, 00723c90 or 00722d30) and E-0x10 (the
  // virtual base's vf +0xe0 cast by 00a40114, or 0); four registers, so
  // calls are entered at E-0x28 (no argument) minus 4 per argument.
  // The static object at 00d5542c is 009824d0(byte 00d0d312), guard bit 1
  // of 00d55430.
  // ---------------------------------------------------------------------
  def(0x007ce750, 5, 'u8', (R, t, f, a, x, out, b) => {
    const m = R.m;
    const E = R.sp;
    const done = seh(R, E, 0x00a7aa5e);
    const S0 = u32(E - 0x28), S1 = u32(E - 0x2c);
    const vb = () => vbase(m, t);
    const no = code => { m.w8(out, code); done(); return 0; };
    staticObj(R, 0x00d55430, 0x00d5542c, 0x00d0d312, u32(E - 0x2c), u32(E - 4));
    const e0 = u32(vat(R, S0, vb(), 0xe0));
    m.w32(u32(E - 0x10), e0 !== 0 ? u32(at(R, u32(E - 0x3c), 0x00a40114, null, e0, 0, 0x00d15d18, 0x00d1d740, 0)) : 0);
    let club = u32(at(R, S0, 0x00723c90, vb()));
    m.w32(u32(E - 0x14), club);
    if (club === 0) {
      club = u32(at(R, S0, 0x00722d30, vb()));
      m.w32(u32(E - 0x14), club);
    }
    x = u32(x);
    const xa = x !== 0 ? m.u32(u32(x + 4)) : 0;
    // ebx, ebp, esi at 007ce828: 007fc850 saves ebx, and 00609ae0 later copies three
    // bytes of that slot into the table 00d516e0
    if ((withRegs(R, { ebx: x, ebp: club, esi: u32(t) }, () => vat(R, u32(E - 0x34), t, 0x60, xa, x, b)) & 0xff) !== 0) return no(5);
    if ((vat(R, S0, vb(), 0xcc) & 0xff) !== 0) return no(7);
    f = u32(f);
    if (f !== 0) {
      const k = u32(at(R, S0, 0x0074d2f0, f));
      if ((vat(R, S1, t, 0x70, k) & 0xff) === 0 && club !== 0 && m.u32(u32(club + 0x1c)) === m.u32(u32(f + 0x1c))) {
        // untested: 007ce5c0 leaves f pushed, so 006c20e0 gets it as its
        // second argument (coordinator, from W2-MD3)
        const d = u32(at(R, S1, 0x007ce5c0, vb(), f));
        if ((at(R, u32(E - 0x30), 0x006c20e0, m.u32(0x00d5542c), d, f) & 0xff) !== 0) return no(1);
      }
    }
    if (x !== 0) {
      if (f === m.u32(u32(x + 0x18)) && (at(R, S1, 0x00728a30, t, m.u32(u32(x + 0x10))) & 0xff) !== 0) return no(0xa);
      if (f === m.u32(u32(x + 0x10)) && (at(R, S1, 0x00728a30, t, m.u32(u32(x + 0x18))) & 0xff) !== 0) return no(0xa);
    }
    if (f !== 0 && u32(vat(R, S0, vb(), 0x90)) !== 0) {
      const g = m.u32(u32(f + 0x1c));
      if (g === m.u32(u32(u32(vat(R, S0, vb(), 0x90)) + 0x1c)) && f !== u32(vat(R, S0, vb(), 0x90))) {
        if ((vat(R, S0, f, 0x18) & 0xff) !== 0) return no(3);
        if ((vat(R, S0, u32(vat(R, S0, vb(), 0x90)), 0x18) & 0xff) !== 0) return no(3);
      }
    }
    if ((vat(R, S0, t, 0x170) & 0xff) === 2) return no(6);
    if (f !== 0 && m.u8(u32(f + 0x24)) === 0) {
      if (club !== 0 && u32(vat(R, S0, vb(), 0x90)) !== 0 && m.u32(u32(f + 0x1c)) !== m.u32(u32(club + 0x1c))) {
        const k = u32(at(R, S0, 0x0074d2e0, f));
        if ((vat(R, S1, t, 0x4c, k) & 0xff) !== 0) return no(0xb);
      }
      if (m.u8(u32(f + 0x24)) === 0 && u32(vat(R, S0, vb(), 0x90)) !== 0 && club !== 0 &&
          m.u32(u32(club + 0x1c)) === m.u32(u32(f + 0x1c)) &&
          m.u32(u32(u32(vat(R, S0, vb(), 0x90)) + 0x1c)) !== m.u32(u32(f + 0x1c))) return no(8);
    }
    const cast = m.u32(u32(E - 0x10));
    let skip = false;                       // to 007ceb93
    if (cast !== 0) {
      if (x === 0) skip = true;
      else if (f !== 0 && m.u32(u32(cast + 8)) === m.u32(u32(f + 0x1c))) {
        if ((m.u8(u32(cast + 0x3c)) & 1) === 0) {
          let o = m.u32(u32(x + 0x10));
          if (f === o) o = m.u32(u32(x + 0x18));
          if (o !== 0) {
            if (o === m.u32(u32(E - 0x14))) return no(3);
            if (o === u32(at(R, S0, 0x00722d30, vb()))) return no(3);
          }
        }
        if ((m.u8(u32(cast + 0x3c)) & 2) === 0) {
          const c = m.u32(u32(x + 4));
          if (c !== 0 && (vat(R, S0, c, 0x34) & 0xff) !== 0) return no(3);
        }
      }
    }
    if (!skip && x !== 0) {
      const st = u32(withRegs(R, { ebx: x }, () => at(R, S0, 0x007fd140, x)));
      if (st !== 0) {
        const x4 = m.u32(u32(x + 4));
        const p = u32(at(R, u32(E - 0x30), 0x007220f0, vb(), f, x4));
        if ((at(R, u32(E - 0x34), 0x007fcf30, st, p, f, x4) & 0xff) === 0) return no(3);
      }
    }
    if (f !== 0) {
      const r = vat(R, S1, t, 0x3c, a) & 0xff;
      const b24 = m.u8(u32(f + 0x24));
      if (r !== 0) {
        if (b24 !== 1) return no(4);
      } else if (b24 !== 1) {
        const o = u32(vat(R, S0, t, 0x40));
        if (o !== 0 && o !== f && x !== 0 && (at(R, S1, 0x00401200, u32(x + 0x24), a) & 0xff) !== 0) return no(9);
      }
    }
    done();
    return 1;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB4b = api;
})(this);
