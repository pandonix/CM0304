// W2-ITEM: the news items' vf 0x48 called by NEWS_MANAGER's second loop
// (0064b460, game-day-news.js) and what it reaches on save 222's day and
// on 222-d226 (docs/game-day.md, W2-ITEM section), ported from
// cm0304.exe 4.1.5 by its disassembly.
//
//   00586b10  vf 0x48 of one item class (a transfer offer's news item)
//   00583ca0  vf 0x48 of another item class (vtable 00bfb2bc, slot at
//             00bfb304)
//   00581b30  the offer item's follow-up by the offer's state (+0x34 of
//             the club's offer entry; x87 against 0.9 of a value)
//   006c3330  the registry value's offer list: entry i (tail jump to the
//             list's vf 0x24)
//   005e0440  a lookup (0 for a null object, else 0076f0a0 with the
//             arguments moved)
//   0076f0a0  the object's +0x60 list: the first entry (forwards, or
//             backwards with the flag) of a kind whose vf 0xc says yes
//   00719ff0  the offer's cached value (+0xc, computed once by 00719ec0)
//   00776b20  vf 0x1c is not 1
//   00755590  byte +0x69
//   007e4a50  al = 2 (the offer's vf 0x2c)
//
// Conventions as in game-day-news.js / game-day-wg2.js: a port is fn(R,
// ecx, ...stack arguments); E is its entry esp; callees are entered at the
// original's esp for the call (`at` / `vat` of game-rules-base.js) with the
// registers the original holds then (R.regs, eax included where a callee
// keeps the high bytes); this function's own saves are written from the
// register shadow. The whole of eax is tracked. Branches the two days do
// not take are ported from the disassembly and marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // a result set in al only: the rest of eax is what it held at entry
  // (R.regs.eax, when the caller knows it; else 0)
  const keepHi = (R, v) => {
    const e = R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? R.regs.eax : 0;
    return lo(e, v);
  };

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the address of a virtual base: p + 4 + the offset in p's vbtable (+4)
  const vbase = (m, p) => u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 4)));

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function wf64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }

  const KEY_OFFERS = 0x00d0d312, KEY_OTHER = 0x00d0d30a;
  // an item marked done with state k: +0x1e |= 8, +0x1c = k, +0x1d = 2
  const mark = (m, s, k) => {
    m.w8(u32(s + 0x1e), m.u8(u32(s + 0x1e)) | 8);
    m.w8(u32(s + 0x1c), k & 0xff);
    m.w8(u32(s + 0x1d), 2);
  };

  // ---- small ones -------------------------------------------------------------

  // 007e4a50: mov al, 2
  def(0x007e4a50, 0, 'u32', R => keepHi(R, 2));

  // 00755590: al = byte +0x69
  def(0x00755590, 0, 'u32', (R, s) => keepHi(R, R.m.u8(u32(s + 0x69))));

  // 00776b20 (thiscall): vf 0x1c (entered at E-4 with eax = the vtable);
  // al = (its al != 1), the rest of eax its result
  def(0x00776b20, 0, 'u32', (R, s) => {
    const vt = R.m.u32(u32(s));
    const r = u32(V(R, R.sp - 4, { eax: vt }, s, 0x1c));
    return lo(r, (r & 0xff) !== 1 ? 1 : 0);
  });

  // 006c3330 (thiscall on the registry value; i; ret 4): 0 <= i < +0x10
  // (signed): tail jump to vf 0x24 (i) of the list at +8 (the argument slot
  // rewritten with i; eax = i at the jump); else 0 (untested)
  def(0x006c3330, 1, 'u32', (R, s, i) => {
    if ((i | 0) < 0 || (i | 0) >= (R.m.u32(u32(s + 0x10)) | 0)) return 0;     // untested
    return u32(V(R, R.sp, { eax: u32(i) }, u32(s + 8), 0x24, u32(i)));
  });

  // 0076f0a0 (thiscall; A, B, Cc, D, F; ret 0x14). ebx, ebp, esi, edi saved
  // at E-4 .. E-0x10. Over the list +0x60 (count: the short +0x68): F clear,
  // from entry 0 up; F set, from the last down (untested). An entry
  // (vf 0x24 (index)) whose vf 4 (a short) is A's low word and whose
  // vf 0xc (B, Cc, D) gives al != 0 is the result; none: 0. The index is
  // edi, high half 0.
  def(0x0076f0a0, 5, 'u32', (R, s, A, Bv, Cv, D, F) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = s, esi = r0.esi, edi = 0, eax = lo(r0.eax || 0, F);
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    // eax at the three calls: forwards the list's vtable, the entry, the
    // entry's vtable; backwards (untested) eax as left, the entry's vtable,
    // Cc
    const one = back => {
      if (!back) eax = m.u32(ebx);
      eax = u32(V(R, E - 0x18, rg(), ebx, 0x24, edi));
      esi = eax;
      if (esi === 0) return false;
      if (back) eax = m.u32(esi);
      eax = u32(V(R, E - 0x14, rg(), esi, 4));
      if ((eax & 0xffff) !== (A & 0xffff)) return false;
      eax = back ? u32(Cv) : m.u32(esi);
      eax = u32(V(R, E - 0x20, rg(), esi, 0xc, u32(Bv), u32(Cv), u32(D)));
      return (eax & 0xff) !== 0;
    };
    if ((F & 0xff) === 0) {
      if (!(i16(m.u16(u32(s + 0x68))) > 0)) return 0;
      ebx = u32(s + 0x60);
      do {
        if (one(false)) return esi;                                          // untested
        edi = u32(edi + 1);
      } while (i16(edi) < i16(m.u16(u32(s + 0x68))));
      return 0;
    }
    // untested from here: F set
    edi = u32(m.u16(u32(s + 0x68)) - 1) & 0xffff;
    if (!(i16(edi) > -1)) return 0;
    ebx = u32(s + 0x60);
    ebp = u32(D);
    for (;;) {
      if (one(true)) return esi;
      edi = u32((edi & 0xffff0000) | ((edi - 1) & 0xffff));
      if (!(i16(edi) > -1)) return 0;
    }
  });

  // 005e0440 (cdecl-like thiscall; a1 .. a6; ret 0x18): a1 null: 0
  // (untested); else 0076f0a0 on a1 with (a2, a3, a4, a5, a6), entered at
  // E-0x18
  def(0x005e0440, 6, 'u32', (R, _, a1, a2, a3, a4, a5, a6) => {
    if (u32(a1) === 0) return 0;                                             // untested
    return u32(C(R, R.sp - 0x18, { eax: u32(a2) }, 0x0076f0a0, u32(a1), u32(a2), u32(a3), u32(a4), u32(a5), u32(a6)));
  });

  // 00719ff0 (thiscall on an offer): esi saved at E-4. Computed flag +0x10
  // or a value +0xc: +0xc. Else (untested) vf 0x2c (entered at E-8, eax
  // the vtable), 00719ec0 (+4, +8, that result; cdecl at E-0x14) into +0xc,
  // +0x10 = 1, and +0xc.
  def(0x00719ff0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    if (m.u8(u32(s + 0x10)) !== 0) return m.u32(u32(s + 0xc));
    if (m.u32(u32(s + 0xc)) !== 0) return m.u32(u32(s + 0xc));
    // untested from here
    const v = u32(V(R, E - 8, { esi: s, eax: m.u32(s) }, s, 0x2c));
    const r = u32(C(R, E - 0x14, { esi: s, eax: v }, 0x00719ec0, null, m.u32(u32(s + 4)), m.u32(u32(s + 8)), v));
    m.w32(u32(s + 0xc), r);
    m.w8(u32(s + 0x10), 1);
    return m.u32(u32(s + 0xc));
  });

  // ---- 00581b30 ---------------------------------------------------------------
  // (thiscall on the item; the offer; ret 4). Frame: sub 0xc (E-0xc: the
  // 006c2d60 result r; E-8: a double), esi saved at E-0x10, edi E-0x14,
  // ebp E-0x18, ebx E-0x1c.
  //  - r = 006c2d60; the offer's vf 0x2c is 1, or (asked again) 2; else
  //    returns that result;
  //  - the club record of the offer's +4 (00722050; none: 0); its virtual
  //    base's vf 0xe4 (00719ff0 of the offer) -> an entry; none, or its
  //    byte +0x34 (k) 0: returns; k - 1 above 5 (unsigned): returns k - 1;
  //  - by k (jump table 00581d48; bl = 5): the offer's vf 0x30 (0, 0) as a
  //    double d (into E-8; the int into the argument slot), 0.9 x the club
  //    record's 0076aa90 (1) (the int into the argument slot) as p:
  //      k = 1: L26;  k = 2: p > d returns, else L26;
  //      k = 3: 00719fa0 of the offer: al set returns, else L10;
  //      k = 4: p < d returns, else L10;
  //      k = 5: p > d: +0x1c = 0 and 006d3960, else +0x1c = 5 and 006d1140
  //             (marked before the compare);
  //      k = 6: p >= d: L10, else L26;
  //    L10: marked 5, r's 006d1140 (offer, 0); L26: marked 0, r's 006d3960
  //    (offer, 0); either's result returned.
  // Save 222 takes: vf 0x2c 2 (twice), the club record, the entry, k = 0.
  // Every jump-table case is untested; there eax after the compare holds
  // fnstsw in ax: modelled as the condition bits, TOP 0 and the precision
  // flag of the product (the sticky flags before are not known).
  def(0x00581b30, 1, 'u32', (R, s, offer) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer);
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const r0 = R.regs || {};
    let esi = s, edi = r0.edi, ebp = r0.ebp, ebx = r0.ebx, eax = r0.eax || 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    eax = u32(C(R, E - 0x18, rg(), 0x006c2d60, s));
    const r = eax;
    m.w32(u32(E - 0xc), r);
    edi = offer;
    eax = m.u32(edi);
    eax = u32(V(R, E - 0x18, rg(), edi, 0x2c));
    if ((eax & 0xff) !== 1) {
      eax = u32(V(R, E - 0x18, rg(), edi, 0x2c));
      if ((eax & 0xff) !== 2) return eax;                                   // untested
    }
    saveReg(R, u32(E - 0x18), 'ebp');
    eax = u32(C(R, E - 0x1c, rg(), 0x00722050, m.u32(u32(edi + 4))));
    ebp = eax;
    if (ebp === 0) return 0;                                                 // untested
    saveReg(R, u32(E - 0x1c), 'ebx');
    eax = m.u32(u32(ebp + 4));
    ebx = m.u32(vbase(m, ebp));
    eax = u32(C(R, E - 0x20, rg(), 0x00719ff0, edi));
    const v = eax;
    eax = m.u32(u32(m.u32(u32(ebp + 4)) + 4));
    eax = u32(withRegs(R, rg(), () => at(R, u32(E - 0x24), m.u32(u32(ebx + 0xe4)), vbase(m, ebp), v)));
    if (eax === 0) return 0;                                                 // untested
    const k = m.u8(u32(eax + 0x34));
    eax = lo(eax, k);
    if (k === 0) return eax;
    // untested from here: the jump table
    eax = u32(i8(k) - 1);
    ebx = 5;
    if (eax > 5) return eax;
    const idx = eax;
    // the compare: returns { gt, lt, sw }
    const calc = (vtEax) => {
      eax = vtEax;
      eax = u32(V(R, E - 0x28, rg(), edi, 0x30, 0, 0));
      m.w32(u32(E + 4), eax);
      const d = eax | 0;
      wf64(m, u32(E - 8), d);
      eax = u32(C(R, E - 0x24, rg(), 0x0076aa90, ebp, 1));
      m.w32(u32(E + 4), eax);
      const p = (eax | 0) * 0.9;
      const dd = f64(m, u32(E - 8));
      const c = p > dd ? 0 : p < dd ? 0x100 : 0x4000;
      const pe = Number.isInteger(p) ? 0 : 0x20;
      eax = lo16(eax, c | pe);
      return { gt: p > dd, lt: p < dd };
    };
    const L10 = () => {
      mark(m, s, ebx);
      return u32(C(R, E - 0x28, rg(), 0x006d1140, r, edi, 0));
    };
    const L26 = () => {
      mark(m, s, 0);
      return u32(C(R, E - 0x28, rg(), 0x006d3960, r, edi, 0));
    };
    switch (idx) {
      case 0: return L26();
      case 1: { const q = calc(eax); if (q.gt) return eax; return L26(); }
      case 2: {
        eax = u32(C(R, E - 0x20, rg(), 0x00719fa0, edi));
        if ((eax & 0xff) !== 0) return eax;
        return L10();
      }
      case 3: { const q = calc(m.u32(edi)); if (q.lt) return eax; return L10(); }
      case 4: {
        const q = calc(eax);
        if (q.gt) {
          m.w8(u32(s + 0x1e), m.u8(u32(s + 0x1e)) | 8);
          m.w8(u32(s + 0x1d), 2);
          m.w8(u32(s + 0x1c), 0);
          return u32(C(R, E - 0x28, rg(), 0x006d3960, r, edi, 0));
        }
        return L10();
      }
      default: { const q = calc(m.u32(edi)); if (!q.lt) return L10(); return L26(); }
    }
  });

  // the chain both vf 0x48s share: the item's club (+0x2c) has a manager
  // record (0074d2e0) whose +0xd0 object's vf 0x94 says no. Returns
  // { hit, eax }: hit when the chain says call vf 0x50 / vf 0x34.
  function chain(R, s, sp, rg, setEax) {
    const m = R.m;
    const c = m.u32(u32(s + 0x2c));
    if (c === 0) return false;                                               // untested
    let eax = u32(C(R, sp, rg(), 0x0074d2e0, c));
    setEax(eax);
    if (eax === 0) return false;                                             // untested
    eax = u32(C(R, sp, rg(), 0x0074d2e0, m.u32(u32(s + 0x2c))));
    setEax(eax);
    if (m.u32(u32(eax + 0xd0)) === 0) return false;                          // untested
    eax = u32(C(R, sp, rg(), 0x0074d2e0, m.u32(u32(s + 0x2c))));
    setEax(eax);
    const o = m.u32(u32(eax + 0xd0));
    eax = u32(V(R, sp, rg(), o, 0x94));
    setEax(eax);
    return (eax & 0xff) === 0;
  }

  // ---- 00586b10 ---------------------------------------------------------------
  // (thiscall on the item; the person; ret 4). push ecx (E-4: this, then
  // the offer), esi saved at E-8; after the early exits ebp at E-0xc and edi
  // at E-0x10.
  //  - o: the registry value of key 00d0d312. Byte +0x46 set: marked 0xff
  //    (eax o) (untested);
  //  - the offer: o's 006c3330 (+0x34); none: marked 0xff (eax 0)
  //    (untested); its +0x20 not this +0x38: marked 2;
  //  - by the offer's byte +0x24 (k): 3: marked 3; 1: marked 6; 2 / 0x16:
  //    marked 5; 5 / 0x15: marked 0; other non-zero: marked 0xff (all
  //    untested: eax the offer with al = k);
  //  - k = 0: no person, or no club +0x2c: marked 0xff (untested); the
  //    person's 007220b0 (into the argument slot) is not the club's +0x1c's
  //    00753030: marked 0xff (untested);
  //  - the chain (above) says yes: vf 0x50 (person), vf 0x34: 0 / 5 / 6:
  //    marked 0x10 / 0x11 / 0x12, eax 0 (untested);
  //  - 0048cab0 and the club's 0074f5b0 (1) and its virtual base's vf 0x140:
  //    the registry value of key 00d0d30a's 005e0440 (0074f5b0 (1)'s
  //    virtual base's 00722090, 1, +0x28's +8 or -1, +0x24's +8, +0x2c's
  //    +8, 0): an entry with byte +0x18 3 / 1 / 2: +0x1c = 6 / 0 / 5 and
  //    marked (untested: save 222 finds none);
  //  - 0048cab0 again: set: 00581b30 (the offer); else returns.
  def(0x00586b10, 1, 'u32', (R, s, person) => {
    const m = R.m, E = R.sp;
    s = u32(s); person = u32(person);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    let esi = s, edi = r0.edi, ebp = r0.ebp, ebx = r0.ebx, eax = m.u8(KEY_OFFERS);
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    eax = u32(C(R, E - 0x10, rg(), 0x009824d0, null, m.u8(KEY_OFFERS)));
    const o = eax;
    if (m.u8(u32(s + 0x46)) !== 0) { mark(m, s, 0xff); return eax; }         // untested
    eax = u32(C(R, E - 0x10, rg(), 0x006c3330, o, m.u32(u32(s + 0x34))));
    m.w32(u32(E - 4), eax);
    if (eax === 0) { mark(m, s, 0xff); return 0; }                           // untested
    const offer = eax;
    if (m.u32(u32(offer + 0x20)) !== m.u32(u32(s + 0x38))) { mark(m, s, 2); return eax; }
    const k = m.u8(u32(offer + 0x24));
    eax = lo(offer, k);
    if (k === 3) { mark(m, s, 3); return eax; }                              // untested
    if (k === 1) { mark(m, s, 6); return eax; }                              // untested
    if (k === 2 || k === 0x16) { mark(m, s, 5); return eax; }                // untested
    if (k === 5 || k === 0x15) { mark(m, s, 0); return eax; }                // untested
    if (k !== 0) { mark(m, s, 0xff); return eax; }                           // untested
    saveReg(R, u32(E - 0xc), 'ebp');
    ebp = m.u32(u32(E + 4));
    saveReg(R, u32(E - 0x10), 'edi');
    if (ebp === 0) { mark(m, s, 0xff); return eax; }                         // untested
    eax = m.u32(u32(s + 0x2c));
    if (eax === 0) { mark(m, s, 0xff); return eax; }                         // untested
    edi = m.u32(u32(eax + 0x1c));
    eax = m.u32(u32(ebp + 4));
    eax = u32(C(R, E - 0x14, rg(), 0x007220b0, vbase(m, ebp)));
    m.w32(u32(E + 4), eax);
    const want = eax;
    eax = u32(C(R, E - 0x14, rg(), 0x00753030, edi));
    if (eax !== want) { mark(m, s, 0xff); return eax; }                      // untested
    if (chain(R, s, E - 0x14, rg, v => { eax = v; })) {
      // untested from here to the switch's end
      eax = m.u32(s);
      eax = u32(V(R, E - 0x18, rg(), s, 0x50, ebp));
      eax = u32(V(R, E - 0x14, rg(), s, 0x34));
      const c = i8(eax);
      if (c === 0) { mark(m, s, 0x10); return 0; }
      if (c === 5) { mark(m, s, 0x11); return 0; }
      if (c === 6) { mark(m, s, 0x12); return 0; }
      eax = u32(c - 6);
    }
    // 00586c96
    eax = u32(C(R, E - 0x14, rg(), 0x0048cab0, s));
    if ((eax & 0xff) !== 0 && m.u32(u32(s + 0x2c)) !== 0) {
      eax = u32(C(R, E - 0x18, rg(), 0x0074f5b0, m.u32(u32(s + 0x2c)), 1));
      if (eax !== 0) {
        eax = u32(C(R, E - 0x18, rg(), 0x0074f5b0, m.u32(u32(s + 0x2c)), 1));
        const b1 = vbase(m, eax);
        eax = m.u32(b1);
        eax = u32(V(R, E - 0x14, rg(), b1, 0x140));
        if ((eax & 0xff) !== 0) {
          eax = u32(C(R, E - 0x18, rg(), 0x009824d0, null, m.u8(KEY_OTHER)));
          edi = eax;
          eax = u32(C(R, E - 0x18, rg(), 0x0074f5b0, m.u32(u32(s + 0x2c)), 1));
          eax = u32(C(R, E - 0x14, rg(), 0x00722090, vbase(m, eax)));
          const c28 = m.u32(u32(s + 0x28));
          ebp = c28 !== 0 ? m.u32(u32(c28 + 8)) : 0xffffffff;
          const a24 = m.u32(u32(m.u32(u32(s + 0x24)) + 8));
          const a2c = m.u32(u32(m.u32(u32(s + 0x2c)) + 8));
          eax = u32(C(R, E - 0x2c, rg(), 0x005e0440, edi, eax, 1, ebp, a24, a2c, 0));
          if (eax !== 0) {                                                   // untested
            const st = m.u8(u32(eax + 0x18));
            eax = lo(eax, st);
            const to = st === 3 ? 6 : st === 1 ? 0 : st === 2 ? 5 : -1;
            if (to >= 0) mark(m, s, to);
          }
        }
      }
    }
    // 00586d64
    eax = u32(C(R, E - 0x14, rg(), 0x0048cab0, s));
    if ((eax & 0xff) === 0) return eax;                                      // untested
    return u32(C(R, E - 0x18, rg(), 0x00581b30, s, m.u32(u32(E - 4))));
  });

  // ---- 00583ca0 ---------------------------------------------------------------
  // (thiscall on the item; the person; ret 4). Frame: sub 8 (E-4: the
  // registry value o of key 00d0d312, E-8: the offer), ebx saved at E-0xc,
  // esi E-0x10; after the first part ebp E-0x14, edi E-0x18. bl = 2.
  //  - the offer: o's 006c3330 (+0x34); none, or its +0x20 not this +0x38:
  //    marked 2 (eax 0 / the offer);
  //  - k = the offer's byte +0x24. The item's +0x2c is its +0x24: 0xd / 0xe:
  //    +0x1c = 4, marked; 3: +0x1c = 3, marked; 0xb / 0xc: nothing; other:
  //    marked 0xff. Not: 0xc / 0xe: marked 4; then 0xb / 0xd: nothing;
  //    other: marked 0xff;
  //  - no person: marked 0xff, returns; the person's 007220b0 (into the
  //    argument slot) is not the club's +0x1c's 00753030: the same;
  //  - the chain (as in 00586b10) says yes: vf 0x50 (person), vf 0x34:
  //    3 / 4 / 5: marked 0x13 / 0x14 / 0x11;
  //  - o's 006c63a0 (the offer, +0x2c, &+0x3e, &+0x40) into +0x3d; 2: o's
  //    006d13f0 (offer, +0x2c, the short +0x3e, &+0x40, 0) and marked 0xff;
  //  - +0x1c 0xfe / 0xfd: +0x1e |= 8. eax: al = +0x1c over the last.
  def(0x00583ca0, 1, 'u32', (R, s, person) => {
    const m = R.m, E = R.sp;
    s = u32(s); person = u32(person);
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'esi');
    const r0 = R.regs || {};
    let esi = s, edi = r0.edi, ebp = r0.ebp, ebx = r0.ebx, eax = m.u8(KEY_OFFERS);
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    eax = u32(C(R, E - 0x18, rg(), 0x009824d0, null, m.u8(KEY_OFFERS)));
    const o = eax;
    m.w32(u32(E - 4), o);
    eax = u32(C(R, E - 0x18, rg(), 0x006c3330, o, m.u32(u32(s + 0x34))));
    const offer = eax;
    m.w32(u32(E - 8), offer);
    if (offer === 0 || m.u32(u32(offer + 0x20)) !== m.u32(u32(s + 0x38))) {
      mark(m, s, 2);                                                         // untested
      return eax;
    }
    const k = m.u8(u32(offer + 0x24));
    eax = lo(m.u32(u32(s + 0x24)), k);
    const edx = m.u32(u32(s + 0x2c));
    if (ebx !== undefined && ebx !== null) ebx = lo(ebx, 2);
    let done = false;            // the jumps to 00583d37 skip the marking
    if (edx === m.u32(u32(s + 0x24))) {                                      // untested (all four)
      if (k === 0xd || k === 0xe) { m.w8(u32(s + 0x1c), 4); }
      else if (k === 3) { m.w8(u32(s + 0x1c), 3); }
      else if (k === 0xb || k === 0xc) done = true;
      else m.w8(u32(s + 0x1c), 0xff);
    } else {
      if (k === 0xc || k === 0xe) mark(m, s, 4);                             // untested
      if (k === 0xb || k === 0xd) done = true;                               // 0xb untested
      else m.w8(u32(s + 0x1c), 0xff);                                        // untested
    }
    if (!done) {
      m.w8(u32(s + 0x1e), m.u8(u32(s + 0x1e)) | 8);
      m.w8(u32(s + 0x1d), 2);
    }
    // 00583d37
    saveReg(R, u32(E - 0x14), 'ebp');
    saveReg(R, u32(E - 0x18), 'edi');
    edi = m.u32(u32(E + 4));
    const out = () => { mark(m, s, 0xff); return eax; };
    if (edi === 0) return out();                                             // untested
    ebp = m.u32(u32(edx + 0x1c));
    eax = m.u32(u32(edi + 4));
    eax = u32(C(R, E - 0x1c, rg(), 0x007220b0, vbase(m, edi)));
    m.w32(u32(E + 4), eax);
    const want = eax;
    eax = u32(C(R, E - 0x1c, rg(), 0x00753030, ebp));
    if (eax !== want) return out();                                          // untested
    if (chain(R, s, E - 0x1c, rg, v => { eax = v; })) {
      // untested to the switch's end
      eax = m.u32(s);
      eax = u32(V(R, E - 0x20, rg(), s, 0x50, edi));
      eax = u32(V(R, E - 0x1c, rg(), s, 0x34));
      const c = i8(eax);
      eax = u32(c - 3);
      const to = c === 3 ? 0x13 : c === 4 ? 0x14 : c === 5 ? 0x11 : -1;
      if (to >= 0) { mark(m, s, to); eax = 0; }
      else eax = u32(c - 5);
    }
    // 00583dde
    eax = m.u32(u32(s + 0x2c));
    edi = u32(s + 0x40);
    ebp = u32(s + 0x3e);
    eax = u32(C(R, E - 0x2c, rg(), 0x006c63a0, o, offer, m.u32(u32(s + 0x2c)), ebp, edi));
    m.w8(u32(s + 0x3d), eax & 0xff);
    if ((eax & 0xff) === 2) {                                                // untested
      eax = m.u32(u32(s + 0x2c));
      eax = u32(C(R, E - 0x30, rg(), 0x006d13f0, o, offer, eax, m.u16(ebp), edi, 0));
      mark(m, s, 0xff);
    }
    const t = m.u8(u32(s + 0x1c));
    eax = lo(eax, t);
    if (t === 0xfe || t === 0xfd) m.w8(u32(s + 0x1e), m.u8(u32(s + 0x1e)) | 8);
    return eax;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayItem = api;
})(this);
