// W2-SRC: the search 00727600 that the shortlist rebuild 0069de10 calls
// for its kind-2/3, kind-4 and kind-5 entries (18 stack arguments, cdecl,
// pushed first), and the small functions under it, ported from cm0304.exe
// 4.1.5 by its disassembly (docs/game-day.md, W2-SRC).
//
//   00727600  the search: places people into slots by the valuation
//             006861d0 (not ported here: about 21 KB), then trades slots
//             between them; recursive for the slots past the first count
//   small callees: 00725500 (the byte array's destructor), 00723f10 (its
//             set-at, growing), 004c6f40 / 004c6f80 (its vf 0x20 / vf 0x24:
//             a byte's address / the byte).
//
// Conventions as in game-day-slr.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs), where they are followed. eax is followed
// in all 32 bits. Branches the recorded calls do not take are marked
// "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  const TEB = 0x0efe0000;
  const HEAP = 0x00eecc70;
  const FREE = 0x00a3ff52;               // jmp [00ab51dc] (the CRT free import)
  const BA_VT = 0x00c0bd68, BA_BASE_VT = 0x00af2c44;

  // the branches taken (labels; read by src/test/game-day-src.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  // ---- the byte array (vtable 00c0bd68): +4 the bytes, +8 the count
  // (word), +0xc the capacity (word) --------------------------------------------

  // 00725500 (thiscall on the array): its destructor. ebx (the free
  // import), esi, edi saved at E-4 .. E-0xc; the bytes freed (entered at
  // E-0x14) and cleared twice over, as the two vtables' destructors are
  // inlined; the count and the capacity cleared. eax: +4 (0).
  def(0x00725500, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const rg = () => ({ ebx: m.u32(0x00ab51dc), ebp: r0.ebp, esi: o, edi: 0 });
    let eax = m.u32(u32(o + 4));
    m.w32(o, BA_VT);
    if (eax !== 0) {
      h('5500:free');                                                         // untested
      C(R, E - 0x14, rg(), FREE, null, eax);
      m.w32(u32(o + 4), 0);
    }
    eax = m.u32(u32(o + 4));
    m.w16(u32(o + 8), 0);
    m.w16(u32(o + 0xc), 0);
    m.w32(o, BA_BASE_VT);
    if (eax !== 0) {                                                        // untested (cleared above)
      C(R, E - 0x14, rg(), FREE, null, eax);
      m.w32(u32(o + 4), 0);
    }
    m.w16(u32(o + 8), 0);
    return eax;
  });

  // 00723f10 (thiscall on the array; a value byte, an index, a third
  // argument not read; ret 0xc): index below the count: the byte set.
  // Else, at or past the capacity, the capacity grows one at a time past
  // the index, the bytes are reallocated (00401050 on 00eecc70, entered at
  // E-0x1c) and cleared from the count to the new capacity; then the byte
  // set and the count = index + 1. ebp, esi saved at E-4, E-8 (ebx, edi at
  // E-0xc, E-0x10 when it grows). eax: the index sign-extended.
  def(0x00723f10, 3, 'u32', (R, o, v, ix) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'esi');
    const bp = i16(ix);
    if (bp < i16(m.u16(u32(o + 8)))) {
      h('3f10:set');
      m.w8(u32(m.u32(u32(o + 4)) + bp), v);
      return u32(bp);
    }
    if (!(bp < i16(m.u16(u32(o + 0xc))))) {
      h('3f10:grow');
      let cx = m.u16(u32(o + 0xc));
      do { cx = (cx + 1) & 0xffff; } while (bp >= i16(cx));
      saveReg(R, u32(E - 0xc), 'ebx');
      saveReg(R, u32(E - 0x10), 'edi');
      const edi = u32(i16(cx));
      m.w16(u32(o + 0xc), cx);
      const p = u32(C(R, E - 0x1c, { ebx: r0.ebx, ebp: u32(ix), esi: o, edi }, 0x00401050, HEAP, m.u32(u32(o + 4)), edi));
      const n0 = i16(m.u16(u32(o + 8)));
      m.w32(u32(o + 4), p);
      const k = u32(edi - n0);
      for (let i = 0; i < k; i++) m.w8(u32(p + n0 + i), 0);
    } else h('3f10:room');                                                  // untested
    m.w8(u32(m.u32(u32(o + 4)) + bp), v);
    m.w16(u32(o + 8), (bp + 1) & 0xffff);
    return u32(bp);
  });

  // 004c6f80 (vf 0x24; an index; ret 4): the byte, al; the index
  // sign-extended in the rest of eax. Out of range: 00981500(1, 00ab6298,
  // 0) (entered at E-0x10) and al = 0.
  def(0x004c6f80, 1, 'u32', (R, o, ix) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const x = i16(ix);
    if (x < 0 || x >= i16(m.u16(u32(o + 8)))) {                             // untested
      const eax = u32(C(R, E - 0x10, {}, 0x00981500, null, 1, 0x00ab6298, 0));
      return lo(eax, 0);
    }
    return lo(u32(x), m.u8(u32(m.u32(u32(o + 4)) + x)));
  });

  // 004c6f40 (vf 0x20; an index; ret 4): the byte's address. Out of range:
  // 00981500(1, 00ab6298, 0) and 00d4c278.
  def(0x004c6f40, 1, 'u32', (R, o, ix) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const x = i16(ix);
    if (x < 0 || x >= i16(m.u16(u32(o + 8)))) {                             // untested
      C(R, E - 0x10, {}, 0x00981500, null, 1, 0x00ab6298, 0);
      return 0x00d4c278;
    }
    return u32(x + m.u32(u32(o + 4)));
  });

  // ---- 00727600 ---------------------------------------------------------------
  // (cdecl; 18 arguments a0 .. a17 at E+4 ..):
  //   a0 the people (dwords), a1 their count (word), a2 the slots' ids
  //   (words), a3 the slots to fill (byte), a4 more slots after them
  //   (byte; the recursive call fills those), a5 the people placed (one
  //   dword per slot; the result), a6 .. a9 and a13 passed on to 006861d0,
  //   a10 (byte) a4 grows when a placed person is dropped, a11 the slots'
  //   8-byte values, a12 their bytes, a14 their words (those three
  //   allocated, a3 + a4 of them, when 0), a15 the values of the people
  //   placed (allocated when 0, a17 0 and a16 set), a16 and a17 for
  //   00725b70 at the end.
  // Frame: SEH (handler 00a735bb) at E-0xc .. E-4 (state 0); esi, edi at
  // E-0x390, E-0x394 (= B+0xc, B+8); ebp, ebx at B+4, B (B = E-0x39c).
  // Locals at B+x: the byte array O +0x44, the flags of what it allocated
  // +0x14 .. +0x17, a3 (+0x68, dword; word +0x38), the people left over
  // for the recursive call +0x70 (200 dwords), the counters as named below.
  //
  // f(p, i) is 006861d0 (thiscall on the person p; ret 0x34) for slot i:
  // (a2[i], a6, a7, a9, a8, -1, a11[i] (8 bytes), a12[i] as a sign-extended
  // 64-bit value, a13, a14[i], 0), always entered at B-0x38.
  def(0x00727600, 18, 'u32', (R) => {
    const m = R.m, E = R.sp;
    const r0 = R.regs || {};
    const Bf = u32(E - 0x39c);
    const aA = i => u32(E + 4 + 4 * i);
    const a = i => m.u32(aA(i));
    const ab = i => m.u8(aA(i));
    const aw = i => m.u16(aA(i));
    const d = x => m.u32(u32(Bf + x));
    const wd = (x, v) => m.w32(u32(Bf + x), u32(v));
    const b = x => m.u8(u32(Bf + x));
    const wb = (x, v) => m.w8(u32(Bf + x), v & 0xff);
    const w = x => m.u16(u32(Bf + x));
    const O = u32(Bf + 0x44);

    // the SEH record
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a735bb);
    let unlink = () => {};
    if (m.segments.some(g => g.base === TEB)) {
      m.w32(u32(E - 0xc), m.u32(TEB));
      m.w32(TEB, u32(E - 0xc));
      unlink = () => m.w32(TEB, m.u32(u32(E - 0xc)));
    }
    try {
      saveReg(R, u32(Bf + 0xc), 'esi');
      saveReg(R, u32(Bf + 8), 'edi');
      let ebx = r0.ebx, ebp = r0.ebp, esi, edi = 0, eax;
      const rg = () => ({ ebx, ebp, esi, edi });
      wd(0x48, 0);
      m.w16(u32(Bf + 0x4c), 0);
      wd(0x44, BA_VT);
      m.w16(u32(Bf + 0x50), 0);
      eax = u32(i8(ab(3)));
      const n = u32(i8(ab(4)) + (eax | 0));
      esi = n;
      m.w32(u32(E - 4), 0);
      wd(0x2c, 0);
      wd(0x64, 0x2710);
      wd(0x54, 0);
      wb(0x17, 0); wb(0x16, 0); wb(0x14, 0); wb(0x15, 0);
      wd(0x68, eax);
      if (n === 0) {
        h('7600:none');                                                      // untested
        eax = u32(C(R, Bf + 4, rg(), 0x00725500, O));
        return lo16(eax, 0);
      }
      saveReg(R, u32(Bf + 4), 'ebp');
      ebp = a(11);
      const alloc = size => u32(C(R, Bf - 8, rg(), 0x005df5a0, HEAP, u32(size), 1));
      if (ebp === 0) { h('7600:alloc11'); eax = alloc(n * 8); ebp = eax; wb(0x16, 1); }
      if (a(12) === 0) { h('7600:alloc12'); eax = alloc(n); m.w32(aA(12), eax); wb(0x17, 1); }
      if (a(14) === 0) { h('7600:alloc14'); eax = alloc(n * 2); m.w32(aA(14), eax); wb(0x14, 1); }
      if (a(15) === 0) {
        eax = lo(eax, ab(17));
        if (ab(17) === 0 && a(16) !== 0) { h('7600:alloc15'); eax = alloc(n * 4); m.w32(aA(15), eax); wb(0x15, 1); } // untested
      }
      saveReg(R, Bf, 'ebx');
      ebx = a(1);

      // the temporaries freed (call esi: the free import), each entered at B-8
      const freeAll = () => {
        esi = m.u32(0x00ab51dc);
        if (b(0x17)) eax = u32(C(R, Bf - 8, rg(), FREE, null, a(12)));
        if (b(0x16)) eax = u32(C(R, Bf - 8, rg(), FREE, null, ebp));
        if (b(0x14)) eax = u32(C(R, Bf - 8, rg(), FREE, null, a(14)));
        if (b(0x15)) eax = u32(C(R, Bf - 8, rg(), FREE, null, a(15)));  // untested
      };
      const clear5 = () => {
        const p = a(5);
        for (let i = 0; i < (n | 0); i++) m.w32(u32(p + 4 * i), 0);
        edi = u32(p + 4 * ((n | 0) > 0 ? n : 0));
        eax = 0;
      };
      const BA24 = (ix) => u32(V(R, Bf - 8, rg(), O, 0x24, u32(ix)));
      const BA20 = (ix) => u32(V(R, Bf - 8, rg(), O, 0x20, u32(ix)));
      const set = (v, ix) => { eax = u32(C(R, Bf - 0x10, rg(), 0x00723f10, O, v, u32(ix), 1)); };
      const f = (p, i) => {
        const s = ebp;
        const by = i8(m.u8(u32(a(12) + i)));
        eax = u32(C(R, Bf - 0x38, rg(), 0x006861d0, u32(p), m.u16(u32(a(2) + 2 * i)), a(6), a(7), a(9), a(8),
          0xffffffff, m.u32(u32(s + 8 * i)), m.u32(u32(s + 8 * i + 4)), u32(by), by < 0 ? 0xffffffff : 0, a(13),
          m.u16(u32(a(14) + 2 * i)), 0));
        return eax;
      };

      if (i16(ebx) < 1) {
        h('7600:no-people');
        clear5();
        freeAll();
        eax = u32(C(R, Bf - 4, rg(), 0x00725500, O));
        return lo16(eax, 0);
      }
      set(0, ebx);
      clear5();
      eax = lo(eax, ab(3));
      if (ab(3) === 0) {
        eax = lo(eax, ab(4));
        if (ab(4) === 0) {                                                   // untested (n is not 0)
          freeAll();
          eax = u32(C(R, Bf - 4, rg(), 0x00725500, O));
          return lo16(eax, 0);
        }
      }
      if (a(15) !== 0) {
        h('7600:clear15');
        const p = a(15);
        for (let i = 0; i < (n | 0); i++) m.w32(u32(p + 4 * i), 0);
      }
      const si = i8(ab(3));
      esi = lo16(esi, si);
      let ecx = 0;
      wd(0x34, 0);
      m.w16(u32(Bf + 0x38), si & 0xffff);
      const a1 = () => i16(aw(1));
      const a3w = () => i16(w(0x38));

      let toB = i16(ebx) >= si;
      if (!toB) {
        // ---- 007278a0: fewer people than slots: each person takes the
        // slot where f is highest and above its holder's (who is let go)
        h('7600:fewer');
        for (;;) {
          if (!(i16(d(0x34)) < i16(ebx))) break;
          if (!((ecx | 0) < 0x2710)) { h('7600:fewer-cap'); break; }            // untested
          ecx = u32(ecx + 1);
          wd(0x40, ecx);
          eax = 0;
          wd(0x1c, 0);
          if (!(i16(ebx) > 0)) { h('7600:fewer-none'); continue; }              // untested (bx is at least 1 here)
          wd(0x18, a(0));
          do {
            eax = BA24(eax);
            if ((eax & 0xff) === 0) {
              ecx = d(0x18);
              eax = m.u32(ecx);
              wd(0x28, 0xffffffff);
              wd(0x3c, eax);
              if (eax !== 0 && i16(esi) > 0) {
                wd(0x24, 0);
                edi = a(2);
                ebx = a(12);
                wd(0x20, a(5));
                esi = ebp;
                wd(0x30, u32(a(14) - edi));
                let i = 0;
                do {
                  const v = f(d(0x3c), i);
                  wd(0x58, v);
                  let take = true;
                  if (i16(w(0x28)) !== -1 && !((v | 0) > (d(0x2c) | 0))) take = false;
                  else {
                    const q = m.u32(d(0x20));
                    if (q !== 0) {
                      h('7600:fewer-holder');
                      const v2 = f(q, i);
                      if ((v2 | 0) >= (d(0x58) | 0)) take = false;
                    }
                  }
                  if (take) { h('7600:fewer-take'); wd(0x28, d(0x24)); wd(0x2c, d(0x58)); }
                  eax = u32(d(0x24) + 1);
                  wd(0x20, u32(d(0x20) + 4));
                  ebx = u32(ebx + 1); esi = u32(esi + 8); edi = u32(edi + 2);
                  wd(0x24, eax);
                  i++;
                } while (i16(eax) < a3w());
                if (i16(w(0x28)) > -1) {
                  edi = u32(i16(w(0x28)) << 2);
                  if (m.u32(u32(edi + a(5))) !== 0) {
                    h('7600:fewer-drop');
                    ebx = a(0);
                    esi = 0;
                    do {
                      if (m.u32(ebx) === m.u32(u32(edi + a(5)))) {
                        set(0, esi);
                        wd(0x34, u32(d(0x34) - 1));
                      }
                      esi = u32(esi + 1);
                      ebx = u32(ebx + 4);
                    } while (i16(esi) < a1());
                  }
                  ecx = d(0x1c);
                  m.w32(u32(edi + a(5)), d(0x3c));
                  set(1, ecx);
                  ecx = u32(d(0x34) + 1);
                  wd(0x34, ecx);
                  if (a(15) !== 0) { h('7600:fewer-store15'); m.w32(u32(edi + a(15)), d(0x2c)); }
                }
              } else h('7600:fewer-skip');                                      // untested
            }
            eax = u32(d(0x1c) + 1);
            wd(0x18, u32(d(0x18) + 4));
            esi = d(0x38);
            wd(0x1c, eax);
          } while (i16(eax) < a1());
          ecx = d(0x40);
          ebx = a(1);
        }
        toB = i16(ebx) >= i16(esi);                                           // (never: bx < si still)
        if (!toB) {
          // ---- 00727b18: the people placed that do not fit (vf 0x84: below
          // 10 when the slot's id has bit 0, else 0x14) are let go
          if (i16(esi) > 0) {
            ebx = a(5);
            wd(0x18, a(2));
            wd(0x20, u32(a(15) - ebx));
            wd(0x30, w(0x38));
            do {
              ecx = m.u32(ebx);
              edi = a(1);
              if (ecx !== 0) {
                const bit = m.u8(d(0x18)) & 1;
                eax = u32(V(R, Bf - 4, rg(), ecx, 0x84));
                let drop;
                if (bit) drop = i8(eax) < 0xa;
                else drop = (eax & 0xff) === 0x14;
                if (drop) {
                  if (bit) h('7600:fit-a'); else h('7600:fit-b');             // fit-a untested
                  esi = 0;
                  if (i16(edi) > 0) {
                    edi = a(0);
                    do {
                      if (m.u32(edi) === m.u32(ebx)) set(0, esi);
                      esi = u32(esi + 1);
                      edi = u32(edi + 4);
                    } while (i16(esi) < a1());
                  }
                  eax = a(15);
                  m.w32(ebx, 0);
                  if (eax !== 0) { h('7600:fit-clear15'); m.w32(u32(d(0x20) + ebx), 0); }
                  eax = lo(eax, ab(10));
                  if (ab(10) !== 0) { h('7600:fewer-grow4'); m.w8(aA(4), ab(4) + 1); }   // untested
                } else h('7600:fewer-fits');
              }
              wd(0x18, u32(d(0x18) + 2));
              ebx = u32(ebx + 4);
              eax = u32(d(0x30) - 1);
              wd(0x30, eax);
            } while (eax !== 0);
          }
        }
      }
      if (toB) {
        // ---- 00727c32: as many people as slots or more: each slot takes
        // the person with the highest f; people taken more than once
        // (their array byte above 1) counted in +0x54
        h('7600:more');
        if (i16(esi) > 0) {
          ebx = a(2);
          wd(0x30, u32(a(14) - ebx));
          wd(0x5c, u32(a(5) - a(15)));
          wd(0x20, a(12));
          wd(0x34, a(15));
          edi = ebp;
          wd(0x3c, i16(esi) & 0xffff);
          let i = 0;
          do {
            eax = 0;
            wd(0x28, 0);
            wd(0x1c, 0);
            if (a1() > 0) {
              wd(0x18, a(0));
              do {
                esi = m.u32(d(0x18));
                if (esi !== 0) {
                  const v = f(esi, i);
                  if (d(0x28) === 0 || (v | 0) > (d(0x2c) | 0)) {
                    wd(0x28, esi); wd(0x2c, v); wd(0x60, d(0x1c));
                  }
                }
                eax = u32(d(0x1c) + 1);
                wd(0x1c, eax);
                wd(0x18, u32(d(0x18) + 4));
              } while (i16(eax) < a1());
              if (d(0x28) !== 0) {
                esi = d(0x60);
                eax = BA20(esi);
                m.w8(eax, m.u8(eax) + 1);
                eax = BA24(esi);
                if (i8(eax) > 1) { h('7600:more-twice'); wd(0x54, u32(d(0x54) + 1)); }
              }
            } else h('7600:more-none');                                       // untested
            m.w32(u32(d(0x5c) + d(0x34)), d(0x28));
            if (a(15) !== 0) m.w32(d(0x34), d(0x2c));
            wd(0x34, u32(d(0x34) + 4));
            wd(0x20, u32(d(0x20) + 1));
            edi = u32(edi + 8); ebx = u32(ebx + 2);
            eax = u32(d(0x3c) - 1);
            wd(0x3c, eax);
            i++;
          } while (eax !== 0);
        }
        // ---- 00727db5: a person in two slots or more keeps the one where
        // the best other person loses least; that one takes the other slot
        const c54 = i16(w(0x54));
        wd(0x40, 0);
        if (c54 > 0) {
          h('7600:twice');
          do {
            if (!((d(0x40) | 0) < 0x2710)) { h('7600:twice-cap'); break; }     // untested
            ecx = u32(d(0x40) + 1);
            eax = 0xffffffff;
            ebx = 0;
            wd(0x60, eax); wd(0x5c, eax);
            wd(0x40, ecx);
            wd(0x1c, 0);
            if (a1() > 0) {
              wd(0x34, a(0));
              do {
                edi = m.u32(d(0x34));
                eax = 0;
                wd(0x3c, edi); wd(0x28, 0); wd(0x24, 0);
                if (a3w() > 0) {
                  let first = true;
                  for (;;) {
                    if (!first) edi = d(0x3c);
                    first = false;
                    if (edi === 0) break;
                    eax = BA24(ebx);
                    if (!(i8(eax) > 1)) break;
                    esi = u32(i16(w(0x24)));
                    if (edi === m.u32(u32(a(5) + 4 * (esi | 0)))) {
                      h('7600:twice-slot');
                      const i = esi | 0;
                      edi = 0;
                      const v = f(d(0x3c), i);
                      wd(0x20, v);
                      wd(0x2c, 0); wd(0x30, 0);
                      wd(0x18, a(0));
                      do {
                        ebx = m.u32(d(0x18));
                        if (ebx !== 0 && ebx !== d(0x3c)) {
                          const v2 = f(ebx, i);
                          wd(0x58, v2);
                          if (edi === 0 || (v2 | 0) > (d(0x2c) | 0)) {
                            let take = (v2 | 0) < (d(0x20) | 0);
                            if (!take) { eax = BA24(d(0x30)); take = (eax & 0xff) === 0; }
                            if (take) { h('7600:twice-alt'); wd(0x2c, v2); wd(0x6c, d(0x30)); edi = ebx; }
                          }
                        }
                        eax = u32(d(0x30) + 1);
                        wd(0x30, eax);
                        wd(0x18, u32(d(0x18) + 4));
                      } while (i16(eax) < a1());
                      eax = d(0x20);
                      if (d(0x28) === 0 || (u32(eax - d(0x2c)) | 0) < (d(0x64) | 0)) {
                        h('7600:twice-best');
                        wd(0x5c, d(0x6c));
                        wd(0x28, edi);
                        wd(0x60, d(0x24));
                        wd(0x64, u32(eax - d(0x2c)));
                      }
                    }
                    eax = u32(d(0x24) + 1);
                    ebx = d(0x1c);
                    wd(0x24, eax);
                    if (!(i16(eax) < a3w())) break;
                  }
                }
                edi = d(0x28);
                if (edi !== 0) {
                  h('7600:twice-move');
                  esi = d(0x5c);
                  eax = BA20(esi);
                  m.w8(eax, m.u8(eax) + 1);
                  eax = BA24(esi);
                  if (i8(eax) > 1) { h('7600:twice-again'); wd(0x54, u32(d(0x54) + 1)); }
                  esi = u32(i16(w(0x60)) << 2);
                  m.w32(u32(esi + a(5)), edi);
                  eax = BA20(ebx);
                  m.w8(eax, m.u8(eax) - 1);
                  wd(0x54, u32(d(0x54) - 1));
                  eax = a(15);
                  if (eax !== 0) m.w32(u32(esi + eax), d(0x2c));
                }
                ebx = u32(ebx + 1);
                wd(0x1c, ebx);
                wd(0x34, u32(d(0x34) + 4));
              } while (i16(ebx) < a1());
            } else h('7600:twice-none');                                      // untested
          } while (i16(w(0x54)) > 0);
        }
      }

      // ---- 007280b2: more slots (a4): the people not placed go to a
      // recursive call for them (its a3 = a4 here), then are marked placed
      if (ab(4) !== 0) {
        h('7600:rec');
        eax = a(8);
        ebx = a(6);
        wb(0x13, 0);
        if (eax !== 0) { h('7600:rec-a8'); ebx = u32(ebx | 0x10000000); }       // untested
        for (let i = 0; i < 0xc8; i++) m.w32(u32(Bf + 0x70 + 4 * i), 0);
        eax = 0;
        edi = u32(Bf + 0x390);
        esi = 0;
        if (a1() > 0) {
          do {
            if (!(i16(esi) < 0xc8)) { h('7600:rec-200'); break; }              // untested
            eax = BA24(esi);
            if ((eax & 0xff) === 0) {
              const al = b(0x13);
              edi = a(0);
              m.w32(u32(Bf + 0x70 + 4 * i8(al)), m.u32(u32(edi + 4 * i16(esi))));
              eax = lo(eax, al + 1);
              wb(0x13, al + 1);
            }
            esi = u32(esi + 1);
          } while (i16(esi) < a1());
        }
        esi = d(0x68);
        eax = a(15) !== 0 ? u32(a(15) + 4 * esi) : 0;
        const ecx4 = a(4);
        const cnt = lo16(ecx4, i8(b(0x13)));
        const flags = ebx;
        ebx = a(5);
        const args = [u32(Bf + 0x70), cnt, u32(a(2) + 2 * esi), ecx4, 0, u32(ebx + 4 * esi), flags, a(7), a(8), a(9), 0,
          ebp, a(12), a(13), u32(a(14) + 2 * esi), eax, 0, 1];
        // the return address (the call at 007281b8): a word of the recursive
        // call's own frame view (its E), which ports do not write otherwise
        m.w32(u32(Bf - 0x4c), 0x007281bd);
        C(R, Bf - 0x4c, rg(), 0x00727600, null, ...args);
        eax = u32(i8(ab(4)));
        ecx = d(0x38);
        esi = u32(esi + eax);
        eax = u32(i16(ecx));
        wd(0x1c, ecx);
        wd(0x18, esi);
        if ((eax | 0) < (esi | 0)) {
          esi = a(0);
          do {
            if (!(i16(ecx) < 0xc8)) { h('7600:mark-200a'); break; }              // untested
            const s = i16(ecx);
            ecx = 0;
            if (a1() > 0) {
              do {
                if (!(i16(ecx) < 0xc8)) { h('7600:mark-200b'); break; }            // untested
                edi = m.u32(u32(ebx + 4 * s));
                if (edi === m.u32(u32(esi + 4 * i16(ecx)))) { h('7600:rec-mark'); set(1, ecx); break; }
                ecx = u32(ecx + 1);
              } while (i16(ecx) < a1());
            }
            ecx = u32(d(0x1c) + 1);
            eax = u32(i16(ecx));
            wd(0x1c, ecx);
          } while ((eax | 0) < (d(0x18) | 0));
        }
      } else ebx = a(5);

      // ---- 0072824a: two people placed trade slots when the sum of f
      // grows (a slot past a3: when f of the other person is higher);
      // again from the start after each trade, at most 100 rounds
      wd(0x40, 0);
      for (;;) {
        wb(0x13, 0);
        wd(0x24, 0);
        if (a3w() > 0) {
          do {
            if (b(0x13) !== 0) break;
            edi = u32(i16(w(0x24)));
            ecx = m.u32(u32(ebx + 4 * (edi | 0)));
            wd(0x6c, ecx);
            if (ecx !== 0) {
              const i = edi | 0;
              const v = f(ecx, i);
              ecx = u32(i8(ab(4)) + d(0x68));
              wd(0x60, v);
              eax = u32(d(0x24) + 1);
              esi = u32(i16(eax));
              wd(0x1c, eax);
              wd(0x18, ecx);
              if ((esi | 0) < (ecx | 0)) {
                do {
                  if (b(0x13) !== 0) break;
                  ebx = m.u32(u32(a(5) + 4 * (esi | 0)));
                  if (ebx !== 0) {
                    const k = esi | 0;
                    const vki = f(ebx, i);
                    wd(0x5c, vki);
                    let swap;
                    if (i16(w(0x1c)) >= a3w()) { h('7600:swap-past'); swap = !((d(0x60) | 0) >= (vki | 0)); }
                    else {
                      wd(0x64, f(d(0x6c), k));
                      const vkk = f(ebx, k);
                      ebx = d(0x60);
                      swap = !((u32(vkk + ebx) | 0) >= (u32(d(0x64) + d(0x5c)) | 0));
                    }
                    if (swap) {
                      h('7600:swap');
                      const p5 = a(5);
                      const x = m.u32(u32(p5 + 4 * k)), y = m.u32(u32(p5 + 4 * i));
                      m.w32(u32(p5 + 4 * i), x);
                      m.w32(u32(p5 + 4 * k), y);
                      wb(0x13, 1);
                      eax = a(15);
                      if (eax !== 0) {
                        const x2 = m.u32(u32(eax + 4 * k)), y2 = m.u32(u32(eax + 4 * i));
                        m.w32(u32(eax + 4 * i), x2);
                        m.w32(u32(eax + 4 * k), y2);
                      }
                    }
                  }
                  eax = u32(d(0x1c) + 1);
                  esi = u32(i16(eax));
                  wd(0x1c, eax);
                } while ((esi | 0) < (d(0x18) | 0));
              }
            }
            eax = u32(d(0x24) + 1);
            ebx = a(5);
            wd(0x24, eax);
          } while (i16(eax) < a3w());
        }
        ecx = u32(d(0x40) + 1);
        wd(0x40, ecx);
        if (b(0x13) === 0) break;
        h('7600:swap-again');
        if (!((ecx | 0) < 0x64)) { h('7600:swap-cap'); break; }                 // untested
      }

      // ---- 00728527: 00725b70 with the same arguments, O last
      if (ab(17) === 0 && a(16) !== 0) {
        h('7600:5b70');                                                         // untested
        const args = [];
        for (let i = 0; i < 17; i++) args.push(i === 11 ? ebp : a(i));      // a11: ebp (an allocated one is not stored back)
        args.push(O);
        C(R, Bf - 0x4c, rg(), 0x00725b70, null, ...args);
      }
      freeAll();
      // O's destructor, inline
      eax = d(0x48);
      edi = 0;
      wd(0x44, BA_VT);
      if (eax !== 0) {
        h('7600:free-o');
        C(R, Bf - 8, rg(), FREE, null, eax);
        eax = 0;
        wd(0x48, 0);
      }
      m.w16(u32(Bf + 0x4c), 0);
      m.w16(u32(Bf + 0x50), 0);
      wd(0x44, BA_BASE_VT);
      return lo16(eax, 1);
    } finally { unlink(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySrc = api;
})(this);
