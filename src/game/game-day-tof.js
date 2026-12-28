// W2-TOF: the transfer offer's evaluation 006c63a0 (called by the news
// item's vf 0x48 00583ca0, game-day-item.js) and the callees it reaches on
// save 222's day 226 (docs/game-day.md, W2-TOF section), ported from
// cm0304.exe 4.1.5 by its disassembly.
//
//   006c63a0  the registry value's evaluation of an offer for a club
//             (SEH frame; al 0 / 1 / 2, a reason short through the third
//             argument)
//
// Conventions as in game-day-item.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the registers the original holds then; this function's
// own saves are written from the register shadow. The whole of eax is
// tracked. Branches day 226 does not take are ported from the disassembly
// and marked "untested".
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

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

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

  const TEB = 0x0efe0000;
  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it (as
  // game-day-cr.js)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  const DATE_VT = 0x00ab53bc;
  const TODAY = 0x00d54f9c;            // day word; year word +2
  const KEY_A = 0x00d0d310, KEY_B = 0x00d0d313;

  // ---- small ones -------------------------------------------------------------

  // a result set in al only: the rest of eax is what it held at entry
  const keepHi = (R, v) => {
    const e = R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? R.regs.eax : 0;
    return lo(e, v);
  };

  // 00535c60: al = byte +0x5c (the offer's state, its vf 0x2c; not in
  // functions.tsv)
  def(0x00535c60, 0, 'u32', (R, s) => keepHi(R, R.m.u8(u32(s + 0x5c))));

  // 007e4b10: mov al, 8 (a vf 0x2c of another offer class; not in
  // functions.tsv)
  def(0x007e4b10, 0, 'u32', R => keepHi(R, 8));

  // 00527c80: eax = -1 (not in functions.tsv)
  def(0x00527c80, 0, 'u32', () => 0xffffffff);

  // 0067b570 (thiscall; a, b, flag; ret 0xc): ebx, ebp, esi, edi saved at
  // E-4 .. E-0x10. The table +0x50 (count +0x54, 20-byte rows) row a's +8:
  // out of range (signed), or its count byte +1 not above 0: 0. Over its
  // 40-byte entries (+4; the index a signed byte): the first whose +0x1c is
  // b's +8 with the flag byte clear, or whose +0x14 is b's +8.
  def(0x0067b570, 3, 'u32', (R, s, a, b, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const n = m.u32(u32(s + 0x54)) | 0;
    const i = m.u32(u32(u32(a) + 8)) | 0;
    if (n < 0 || i >= n) return 0;                                           // untested
    const row = u32(m.u32(u32(s + 0x50)) + i * 20);
    if (row === 0) return 0;                                                 // untested
    const cnt = i8(m.u8(u32(row + 1)));
    if (cnt <= 0) return 0;
    const base = m.u32(u32(row + 4));
    const want = m.u32(u32(u32(b) + 8));
    const f = flag & 0xff;
    let c = 0;
    do {
      const e = u32(base + i8(c) * 40);
      if (m.u32(u32(e + 0x1c)) === want && f === 0) return e;
      if (m.u32(u32(e + 0x14)) === want) return e;
      c = (c + 1) & 0xff;
    } while (i8(c) < cnt);
    return 0;
  });

  // 006c00b0 (thiscall; person, club; ret 8): esi saved at E-4, ebx at E-8.
  // The person's 00722050 (none: al 1); over its entries i (the low byte of
  // the first argument slot, 00769020 the count): entry 007690e0 (the
  // slot)'s 007723d0 (00d54f98) above 90 (signed short): al 0; else al 1.
  def(0x006c00b0, 2, 'u32', (R, s, a, b) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, esi = r0.esi, eax = r0.eax || 0;
    const rg = () => ({ ebx, ebp: r0.ebp, esi, edi: r0.edi, eax });
    eax = u32(C(R, E - 8, rg(), 0x00722050, u32(a)));
    esi = eax;
    if (esi === 0) return lo(eax, 1);                                        // untested
    saveReg(R, u32(E - 8), 'ebx');
    let bl = 0;
    ebx = lo(ebx || 0, 0);
    m.w8(u32(E + 4), bl);
    eax = u32(C(R, E - 0xc, rg(), 0x00769020, esi));
    if (i8(eax) <= 0) return lo(eax, 1);
    for (;;) {
      eax = m.u32(u32(E + 4));
      eax = u32(C(R, E - 0x10, rg(), 0x007690e0, esi, eax));
      eax = u32(C(R, E - 0x10, rg(), 0x007723d0, eax, 0x00d54f98));
      if (i16(eax) > 0x5a) return lo(eax, 0);
      bl = (bl + 1) & 0xff;
      ebx = lo(ebx, bl);
      m.w8(u32(E + 4), bl);
      eax = u32(C(R, E - 0xc, rg(), 0x00769020, esi));
      if (!(i8(bl) < i8(eax))) return lo(eax, 1);
    }
  });

  // 006c3ba0 (thiscall; offer, club; ret 8): esi saved at E-4, edi at E-8.
  // The offer's vf 0x2c is 1, 2 or 3 (asked each time), its +8 is the club
  // and 006c00b0 (+4, club) clear: al 0 (006c00b0's eax); else al 1.
  def(0x006c3ba0, 2, 'u32', (R, s, offer, club) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r0 = R.regs || {};
    let esi = offer, edi = s, eax = 0;
    const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi, edi, eax });
    let hit = false;
    for (const want of [1, 2, 3]) {
      eax = m.u32(esi);
      eax = u32(V(R, E - 0xc, rg(), esi, 0x2c));
      if ((eax & 0xff) === want) { hit = true; break; }
    }
    if (!hit) return lo(eax, 1);
    eax = club;
    if (m.u32(u32(esi + 8)) !== club) return lo(eax, 1);
    eax = u32(C(R, E - 0x14, rg(), 0x006c00b0, edi, m.u32(u32(esi + 4)), club));
    if ((eax & 0xff) !== 0) return lo(eax, 1);
    return eax;
  });

  // 006c01b0 (thiscall; offer, club, why, out; ret 0x10): esi saved at E-4.
  // The offer's +4's 00722030 and its 0075ef80 (0) both non-null: out
  // (when given) = { 0xf, 0xff, 0 }, why (when given) = 0x29, al 2 (eax
  // the why pointer); else al 0.
  def(0x006c01b0, 4, 'u32', (R, s, offer, club, why, out) => {
    const m = R.m, E = R.sp;
    offer = u32(offer); why = u32(why); out = u32(out);
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    let eax = 0;
    const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: offer, edi: r0.edi, eax });
    eax = u32(C(R, E - 8, rg(), 0x00722030, m.u32(u32(offer + 4))));
    if (eax === 0) return lo(eax, 0);
    eax = u32(C(R, E - 0xc, rg(), 0x00722030, m.u32(u32(offer + 4))));
    eax = u32(C(R, E - 0xc, rg(), 0x0075ef80, eax, 0));
    if (eax === 0) return lo(eax, 0);
    if (out !== 0) {                                                         // untested
      m.w8(out, 0xf);
      m.w8(u32(out + 1), 0xff);
      m.w32(u32(out + 4), 0);
    }
    if (why !== 0) m.w16(why, 0x29);                                         // untested
    return lo(why, 2);                                                       // untested
  });

  // 006bff70 (thiscall on the registry value; offer; ret 4): sub 8 (E-8:
  // the registry value of key 00d0d310, later a double), esi saved at
  // E-0xc; ebp E-0x10, ebx E-0x14, edi E-0x18 when it gets that far.
  //  - the offer's vf 0x2c is 4, 3, 8 or 9 (asked each time), its +4's vf
  //    0x140 set, its +8 without a manager record or that without a +0xd0
  //    object: al 1;
  //  - a = vf 0x1c (0), b = vf 0x34; the key-00d0d310 value's 0067b570 (the
  //    +8's manager record, +4, 0) found with byte +0 not 1: al 1;
  //  - x = min (a, b) (into the argument slot) x the double 00bfd928; the
  //    object's vf 0x30 (into the slot) below x, and a or b above 2000: al 0;
  //    else al 1. eax over the compare is fnstsw in ax: the condition bits,
  //    TOP 0 and the product's precision flag (as 00581b30 in
  //    game-day-item.js).
  def(0x006bff70, 1, 'u32', (R, s, offer) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer);
    saveReg(R, u32(E - 0xc), 'esi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, edi = r0.edi, eax = m.u8(KEY_A);
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    eax = u32(C(R, E - 0x14, rg(), 0x009824d0, null, m.u8(KEY_A)));
    esi = offer;
    m.w32(u32(E - 8), eax);
    for (const k of [4, 3, 8, 9]) {
      eax = m.u32(esi);
      eax = u32(V(R, E - 0x10, rg(), esi, 0x2c));
      if ((eax & 0xff) === k) return lo(eax, 1);
    }
    const p4 = m.u32(u32(esi + 4));
    eax = u32(V(R, E - 0x10, rg(), p4, 0x140));
    if ((eax & 0xff) !== 0) return lo(eax, 1);
    eax = u32(C(R, E - 0x10, rg(), 0x0074d2e0, m.u32(u32(esi + 8))));
    if (eax === 0) return lo(eax, 1);
    saveReg(R, u32(E - 0x10), 'ebp');
    eax = u32(C(R, E - 0x14, rg(), 0x0074d2e0, m.u32(u32(esi + 8))));
    ebp = m.u32(u32(eax + 0xd0));
    if (ebp === 0) return lo(eax, 1);
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'edi');
    eax = m.u32(esi);
    eax = u32(V(R, E - 0x20, rg(), esi, 0x1c, 0));
    edi = eax;
    eax = u32(V(R, E - 0x1c, rg(), esi, 0x34));
    ebx = eax;
    const q4 = m.u32(u32(esi + 4));
    eax = u32(C(R, E - 0x24, rg(), 0x0074d2e0, m.u32(u32(esi + 8))));
    eax = u32(C(R, E - 0x28, rg(), 0x0067b570, m.u32(u32(E - 8)), eax, q4, 0));
    if (eax !== 0 && m.u8(eax) !== 1) return lo(eax, 1);
    const mn = (edi | 0) < (ebx | 0) ? edi : ebx;
    m.w32(u32(E + 4), mn);
    const x = (mn | 0) * f64(m, 0x00bfd928);
    wf64(m, u32(E - 8), x);
    eax = m.u32(ebp);
    eax = u32(V(R, E - 0x1c, rg(), ebp, 0x30));
    m.w32(u32(E + 4), eax);
    const y = eax | 0;
    const c = y > x ? 0 : y < x ? 0x100 : 0x4000;
    const pe = Number.isInteger(x) ? 0 : 0x20;
    eax = lo16(eax, c | pe);
    if (!(y < x)) return lo(eax, 1);
    if ((edi | 0) > 0x7d0 || (ebx | 0) > 0x7d0) return lo(eax, 0);
    return lo(eax, 1);
  });

  // ---- the small arrays and need tables under 006c3780 ------------------------
  // (an array: a pointer +0 to dwords, a count byte +4; freed with the CRT
  // free import [00ab51dc], allocated with the malloc import [00ab521c],
  // both as their 009740b0 / malloc ports)
  const HEAP = 0x00eecc70;
  const ifree = (R, sp, regs, p) => u32(C(R, sp, regs, 0x00a3ff52, null, u32(p)));

  // 00472720 (thiscall on an array): esi saved at E-4; the pointer freed
  // and cleared when set (eax free's, else 0)
  def(0x00472720, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    const p = m.u32(s);
    if (p === 0) return 0;
    const r = ifree(R, E - 0xc, Object.assign({}, R.regs, { esi: s, eax: p }), p);
    m.w32(s, 0);
    return r;
  });

  // 007747a0 (thiscall on an array; the source array; ret 4): ebp, esi,
  // edi saved at E-4 .. E-0xc. Counts differ: the pointer freed and
  // cleared, the count copied, n x 4 bytes allocated (on failure, size not
  // 0: 00973fe0 on 00eecc70 and again; none: count 0). Then the dwords
  // copied (index a signed byte). eax: as the original leaves it.
  def(0x007747a0, 1, 'u32', (R, s, o) => {
    const m = R.m, E = R.sp;
    s = u32(s); o = u32(o);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const r0 = R.regs || {};
    let eax = lo(r0.eax || 0, m.u8(u32(s + 4)));
    let edi = r0.edi;
    const rg = () => ({ ebx: r0.ebx, ebp: o, esi: s, edi, eax });
    if (m.u8(u32(s + 4)) !== m.u8(u32(o + 4))) {
      eax = m.u32(s);
      if (eax !== 0) eax = ifree(R, E - 0x14, rg(), eax);
      m.w32(s, 0);
      const n = m.u8(u32(o + 4));
      eax = lo(eax, n);
      m.w8(u32(s + 4), n);
      if (n === 0) { m.w8(u32(s + 4), 0); return eax; }                      // untested
      saveReg(R, u32(E - 0x10), 'ebx');
      edi = u32(i8(n) << 2);
      for (;;) {
        eax = u32(R.malloc(edi));
        if (eax !== 0 || edi === 0) break;
        C(R, E - 0x14, rg(), 0x00973fe0, HEAP);                              // untested
      }
      m.w32(s, eax);
      if (eax === 0) { m.w8(u32(s + 4), 0); return eax; }                    // untested
    }
    // 0077480b
    let al = m.u8(u32(s + 4));
    eax = lo(eax, al);
    let cl = 0;
    if (i8(al) <= 0) return eax;                                             // untested
    do {
      const src = m.u32(o);
      edi = m.u32(s);
      const off = u32(i8(cl) << 2);
      m.w32(u32(off + edi), m.u32(u32(off + src)));
      al = m.u8(u32(s + 4));
      eax = lo(off, al);
      cl = (cl + 1) & 0xff;
    } while (i8(cl) < i8(al));
    return eax;
  });

  // 00774ca0 (thiscall on an array; a need table or 0; ret 4): esi saved
  // at E-4. The pointer freed and cleared, count 0; with a table, count =
  // its byte +8 and, non-zero, n x 4 zeroed bytes from 005df5a0 on 00eecc70
  // (none: count 0).
  def(0x00774ca0, 1, 'u32', (R, s, o) => {
    const m = R.m, E = R.sp;
    s = u32(s); o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    let eax = m.u32(s);
    const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: s, edi: r0.edi, eax });
    if (eax !== 0) { eax = ifree(R, E - 0xc, rg(), eax); m.w32(s, 0); }
    eax = o;
    m.w8(u32(s + 4), 0);
    if (eax === 0) return eax;                                               // untested
    const n = m.u8(u32(o + 8));
    eax = lo(eax, n);
    m.w8(u32(s + 4), n);
    if (n === 0) return eax;                                                 // untested
    eax = u32(C(R, E - 0x10, rg(), 0x005df5a0, HEAP, u32(i8(n) << 2), 1));
    m.w32(s, eax);
    if (eax === 0) m.w8(u32(s + 4), 0);                                      // untested
    return eax;
  });

  // 00774a70 (thiscall on a need table; kind byte, byte *index; ret 8):
  // ecx kept at E-4 (its low byte the loop index), ebx at E-8, esi E-0xc.
  // The first entry (vf 0x24 (the E-4 dword)) whose byte +0 is the kind:
  // index = its position, eax the entry. None: index = 0xff, eax 0.
  def(0x00774a70, 2, 'u32', (R, s, kind, pi) => {
    const m = R.m, E = R.sp;
    s = u32(s); pi = u32(pi);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    const r0 = R.regs || {};
    let bl = 0, eax = 0;
    m.w8(u32(E - 4), 0);
    const rg = () => ({ ebx: lo(r0.ebx || 0, bl), ebp: r0.ebp, esi: s, edi: r0.edi, eax });
    if (i8(m.u8(u32(s + 8))) > 0) {
      do {
        eax = m.u32(s);
        eax = u32(V(R, E - 0x14, rg(), s, 0x24, m.u32(u32(E - 4))));
        if (m.u8(eax) === (kind & 0xff)) {
          if (pi !== 0) m.w8(pi, bl);
          return eax;
        }
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
      } while (i8(bl) < i8(m.u8(u32(s + 8))));
    }
    if (pi !== 0) m.w8(pi, 0xff);                                            // untested (no pointer)
    return 0;
  });

  // 00432d00 (thiscall on an array; i byte; ret 4): i below the count
  // (signed bytes): dword i; else 0
  def(0x00432d00, 1, 'u32', (R, s, i) => {
    const m = R.m;
    if (i8(i) >= i8(m.u8(u32(s + 4)))) return 0;                            // untested
    return m.u32(u32(m.u32(u32(s)) + i8(i) * 4));
  });

  // 00432ca0 (thiscall on a need entry; have, gap byte; ret 8): with need
  // n = +4: (have <= n and byte +1 = 0xff) or (have + gap >= n and byte +1
  // = 1): 1; else 0. (signed compares)
  def(0x00432ca0, 2, 'u32', (R, s, a, b) => {
    const m = R.m;
    const n = m.u32(u32(s + 4)) | 0, h = a | 0;
    const t = m.u8(u32(s + 1));
    if (!(h > n) && t === 0xff) return 1;
    if (!(i8(b) + h < n) && t === 1) return 1;
    return 0;
  });

  // 00774950 (thiscall on an array; sub, add (arrays or 0); ret 8): ebx,
  // ebp, esi, edi saved at E-4 .. E-0x10 once the count is above 0. Each
  // dword i (index a signed byte) += add[i] - sub[i] (the missing side 0).
  // eax: al the count, the rest the last value the original loaded.
  def(0x00774950, 2, 'u32', (R, s, a, b) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a); b = u32(b);
    const r0 = R.regs || {};
    let eax = lo(r0.eax || 0, m.u8(u32(s + 4)));
    if (i8(eax) <= 0) return eax;                                            // untested
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let dl = 0;
    do {
      const off = u32(i8(dl) << 2);
      const q = u32(m.u32(s) + off);
      if (b !== 0 && a !== 0) {                                              // untested
        eax = u32(m.u32(q) + u32(m.u32(u32(m.u32(b) + off)) - m.u32(u32(off + m.u32(a)))));
        m.w32(q, eax);
      } else if (b !== 0) {
        eax = m.u32(u32(off + m.u32(b)));
        m.w32(q, u32(m.u32(q) + eax));
      } else if (a !== 0) {
        eax = m.u32(u32(off + m.u32(a)));
        m.w32(q, u32(m.u32(q) - eax));
      }
      eax = lo(eax, m.u8(u32(s + 4)));
      dl = (dl + 1) & 0xff;
    } while (i8(dl) < i8(eax));
    return eax;
  });

  // the address of a virtual base: p + 4 + the offset in p's vbtable (+4)
  const vbase = (m, p) => u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 4)));

  // 00729700 (cdecl; p, 0): p's virtual base's vf 0xdc cast (00a40114, to
  // 00d15dc0 from 00d15d18); non-null with bit 1 of byte +0x3c: 1; else 0
  def(0x00729700, 2, 'u32', (R, _, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    const vb = vbase(m, p);
    const r0 = R.regs || {};
    const rg = { ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi, eax: m.u32(vb) };
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 8), 0x00d15dc0);
    m.w32(u32(E - 0xc), 0x00d15d18);
    m.w32(u32(E - 0x10), 0);
    let eax = u32(V(R, E - 0x14, rg, vb, 0xdc));
    eax = u32(C(R, E - 0x18, Object.assign({}, rg, { eax }), 0x00a40114, null, eax, 0, 0x00d15d18, 0x00d15dc0, 0));
    if (eax !== 0 && ((m.u8(u32(eax + 0x3c)) >>> 1) & 1) !== 0) return 1;
    return 0;
  });

  // 00729770 (thiscall on a person (the cast of an offer part); kind byte,
  // b, d; ret 0xc): esi, edi saved at E-4, E-8. A need's value for this
  // person by kind (above 0x1e unsigned: 0; jump table 00729a40 / byte
  // index 00729a84). vb: this's virtual base; vf 0x28 (0) of vb is its age.
  //   0: b's 0074d2f0 with vf 8 = 0x186 and 00729770 (8, b, d) 0: 0; else
  //      d x 0x34 (ebx saved at E-0xc);
  //   1: b and its 0074d2f0: vb's 007236d0 (that, d) set;
  //   2-4, 21: b: vb's 00723610 (b, 1, 1) set;
  //   5-7, 18, 30: b and its 0074d2f0: vb's 00722860 (that) clear;
  //   8: age > 22;  9: 1;  10: 00729700 (this, 0);  13: b: vb's vf 0xe4 (b)
  //      gives an entry whose vf 0x1c is 1 and +8 is b's +0x1c;
  //   16, 29: age < 22;  17: age > 21;  19: age < 25 and vb's vf 0xb4 (b's
  //      0074d2f0) set;  20: age < 22 and the same;  22: age < 23;
  //   23: age < 24;  24: age > 19;  others: 0.
  def(0x00729770, 3, 'u32', (R, s, kind, b, d) => {
    const m = R.m, E = R.sp;
    s = u32(s); b = u32(b); d = u32(d);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r0 = R.regs || {};
    const k = i8(kind);
    let ebx = r0.ebx, esi = s, edi = r0.edi, eax = u32(k);
    const rg = () => ({ ebx, ebp: r0.ebp, esi, edi, eax });
    const vb = vbase(m, s);
    const age = () => {
      eax = m.u32(vb);
      eax = u32(V(R, E - 0x10, rg(), vb, 0x28, 0));
      return i8(eax);
    };
    const bit = c => (c ? 1 : 0);
    const viaB4 = () => {
      edi = m.u32(vb);
      eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, b));
      eax = u32(withRegs(R, rg(), () => at(R, u32(E - 0x10), m.u32(u32(edi + 0xb4)), vb, eax)));
      return (eax & 0xff) !== 0 ? 1 : 0;
    };
    if (u32(k) > 0x1e) return 0;                                             // untested
    switch (k) {
      case 0: {                                                              // untested
        edi = b;
        saveReg(R, u32(E - 0xc), 'ebx');
        ebx = d;
        if (b !== 0) {
          eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, b));
          if (eax !== 0) {
            eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, b));
            const o = eax;
            eax = u32(V(R, E - 0x10, rg(), o, 8));
            if (eax === 0x186) {
              eax = u32(C(R, E - 0x1c, rg(), 0x00729770, s, 8, b, d));
              if (eax === 0) return 0;
            }
          }
        }
        return u32(Math.imul(d, 0x34));
      }
      case 1: {                                                              // untested
        edi = b;
        if (b === 0) return 0;
        eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, b));
        if (eax === 0) return 0;
        eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, b));
        eax = u32(C(R, E - 0x14, rg(), 0x007236d0, vb, eax, d));
        return bit((eax & 0xff) !== 0);
      }
      case 2: case 3: case 4: case 21: {
        if (b === 0) return 0;                                               // untested
        eax = u32(C(R, E - 0x18, rg(), 0x00723610, vb, b, 1, 1));
        return bit((eax & 0xff) !== 0);
      }
      case 5: case 6: case 7: case 18: case 30: {
        edi = b;
        if (b === 0) return 0;                                               // untested
        eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, b));
        if (eax === 0) return 0;                                             // untested
        eax = u32(C(R, E - 0xc, rg(), 0x0074d2f0, b));
        eax = u32(C(R, E - 0x10, rg(), 0x00722860, vb, eax));
        return bit((eax & 0xff) === 0);
      }
      case 8: return bit(age() > 0x16);
      case 9: return 1;
      case 10: {
        eax = u32(C(R, E - 0x14, rg(), 0x00729700, null, s, 0));
        return eax & 0xff;
      }
      case 13: {
        edi = b;
        if (b === 0) return 0;                                               // untested
        eax = m.u32(vb);
        eax = u32(V(R, E - 0x10, rg(), vb, 0xe4, b));
        esi = eax;
        if (esi === 0) return 0;
        eax = m.u32(esi);
        eax = u32(V(R, E - 0xc, rg(), esi, 0x1c));
        if ((eax & 0xff) !== 1) return 0;
        if (m.u32(u32(esi + 8)) !== m.u32(u32(b + 0x1c))) return 0;
        return 1;
      }
      case 16: case 29: return bit(age() < 0x16);
      case 17: return bit(age() > 0x15);
      case 19: if (age() >= 0x19) return 0; return viaB4();
      case 20: if (age() >= 0x16) return 0; return viaB4();
      case 22: return bit(age() < 0x17);
      case 23: return bit(age() < 0x18);
      case 24: return bit(age() > 0x13);
      default: return 0;
    }
  });

  // 00774f30 (thiscall on an array; a, b, need table, d; ret 0x10): ebp,
  // edi saved at E-4, E-8. 00774ca0 (table); no pointer, or a and b both 0:
  // returns. ebx at E-0xc, esi E-0x10; for i from the table's count byte
  // +8 - 1 down (the index byte kept in the table argument's slot): dword i
  // = a's 00729770 (the kind byte of the table's vf 0x24 (that slot), b,
  // d).
  def(0x00774f30, 4, 'u32', (R, s, a, b, t, d) => {
    const m = R.m, E = R.sp;
    s = u32(s); t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, esi = r0.esi, eax = 0;
    const rg = () => ({ ebx, ebp: s, esi, edi: t, eax });
    eax = u32(C(R, E - 0x10, rg(), 0x00774ca0, s, t));
    if (m.u32(s) === 0) return eax;                                          // untested
    eax = u32(a);
    if (eax === 0) { eax = u32(b); if (eax === 0) return eax; }              // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    let bl = (m.u8(u32(t + 8)) - 1) & 0xff;
    ebx = lo(ebx || 0, bl);
    m.w8(u32(E + 0xc), bl);
    if (!(i8(bl) > -1)) return eax;                                          // untested
    saveReg(R, u32(E - 0x10), 'esi');
    esi = u32(i8(bl) << 2);
    do {
      eax = m.u32(t);
      eax = u32(V(R, E - 0x18, rg(), t, 0x24, m.u32(u32(E + 0xc))));
      const kind = m.u8(eax);
      eax = u32(C(R, E - 0x20, rg(), 0x00729770, m.u32(u32(E + 4)), kind, m.u32(u32(E + 8)), m.u32(u32(E + 0x10))));
      m.w32(u32(esi + m.u32(s)), eax);
      bl = (bl - 1) & 0xff;
      ebx = lo(ebx, bl);
      esi = u32(esi - 4);
      m.w8(u32(E + 0xc), bl);
    } while (i8(bl) > -1);
    return eax;
  });

  // 0052d8a0 (thiscall on an 8-byte array; a, b, c, d; ret 0x10): esi saved
  // at E-4; pointer and count cleared, then 00774f30 (a, b, c, d); eax this
  def(0x0052d8a0, 4, 'u32', (R, s, a, b, c, d) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(s, 0);
    m.w8(u32(s + 4), 0);
    C(R, E - 0x18, Object.assign({}, R.regs, { esi: s, eax: u32(a) }), 0x00774f30, s, u32(a), u32(b), u32(c), u32(d));
    return s;
  });

  // 00755f60 (thiscall on a club; kind byte, create byte, key; ret 0xc):
  // ecx kept at E-4; ebx, ebp, esi, edi saved at E-8 .. E-0x14. The list
  // +0xdc (count short +0xe4): the first entry (vf 0x24 (i)) whose vf 0x10
  // is the kind and vf 0x14 the key. None: with the create flag, 00796830
  // (kind) made, its vf 0x20 (key), added (list vf 4); eax the entry or 0.
  def(0x00755f60, 3, 'u32', (R, s, kind, create, key) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const r0 = R.regs || {};
    const n = m.u16(u32(s + 0xe4));
    let ebx = lo16(r0.ebx || 0, n), ebp = r0.ebp, esi = r0.esi, edi = 0, eax = 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    if (i16(n) > 0) {
      ebp = u32(s + 0xdc);
      do {
        eax = m.u32(ebp);
        eax = u32(V(R, E - 0x1c, rg(), ebp, 0x24, edi));
        esi = eax;
        eax = u32(V(R, E - 0x18, rg(), esi, 0x10));
        if ((eax & 0xff) === (kind & 0xff)) {
          eax = u32(V(R, E - 0x18, rg(), esi, 0x14));
          if (eax === u32(key)) return esi;
        }
        edi = u32(edi + 1);
      } while (i16(edi) < i16(n));
    }
    if ((create & 0xff) === 0) return 0;                                    // untested
    // untested from here
    eax = u32(C(R, E - 0x1c, rg(), 0x00796830, null, u32(kind)));
    esi = eax;
    if (esi === 0) return 0;
    eax = u32(V(R, E - 0x1c, rg(), esi, 0x20, u32(key)));
    V(R, E - 0x1c, rg(), u32(s + 0xdc), 4, esi);
    return esi;
  });

  // 00759330 (thiscall on a club): esi, edi saved at E-4, E-8. Its
  // 00755f60 (3, 0, -1) entry; none: 0. Its stamp (date words +0xc / +0xe,
  // byte +0x10) not today (00d54f9c .. 00d54fa0): 007fdb60 (club) and the
  // stamp set. eax the entry.
  def(0x00759330, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r0 = R.regs || {};
    const rg = e => ({ ebx: r0.ebx, ebp: r0.ebp, esi: e, edi: s, eax: e });
    const e = u32(C(R, E - 0x18, rg(r0.esi), 0x00755f60, s, 3, 0, 0xffffffff));
    // d226: no kind-3 entry on any recorded club, so always 0 here
    if (e === 0) return 0;
    if (m.u8(0x00d54fa0) === m.u8(u32(e + 0x10)) && m.u16(TODAY) === m.u16(u32(e + 0xc))   // untested
      && m.u16(TODAY + 2) === m.u16(u32(e + 0xe))) return e;
    C(R, E - 0x10, rg(e), 0x007fdb60, e, s);
    m.w16(u32(e + 0xe), m.u16(TODAY + 2));
    m.w16(u32(e + 0xc), m.u16(TODAY));
    m.w8(u32(e + 0x10), m.u8(0x00d54fa0));
    return e;
  });

  // ---- 006c3780 ---------------------------------------------------------------
  // (thiscall on the registry value; offer, club, out; ret 0xc): al 1 when
  // the club's needs allow the offer, al 0 (with the failing entry's bytes
  // +0, +1 and dword +4 copied to out) when not. Frame: ebp saved at E-4,
  // esp aligned down to 8 (A); SEH at A-0xc .. A-4 (handler 00a6cbb6; state
  // byte A-4: 1, 2 / 3 around the allocations); two small arrays: X at
  // A-0x18 (pointer, count byte A-0x14) and Y at A-0x20 (pointer, count
  // byte A-0x1c); the allowed gap A-0x28 (50), the manager record A-0x2c,
  // the loop byte A-0x30, the needs object A-0x34, the 00774a70 output /
  // second loop byte A-0x38, the allocation A-0x24; ebx, esi, edi saved at
  // A-0x40 .. A-0x48.
  def(0x006c3780, 3, 'u32', (R, s, offer, club, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club); out = u32(out);
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32((E - 4) & ~7);
    const done = seh(R, A, 0x00a6cbb6);
    try {
      saveReg(R, u32(A - 0x40), 'ebx');
      saveReg(R, u32(A - 0x44), 'esi');
      saveReg(R, u32(A - 0x48), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, ebp = u32(E - 4), esi = r0.esi, edi = 0, eax = r0.eax || 0;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      const X = u32(A - 0x18), Y = u32(A - 0x20);
      m.w32(X, 0);
      m.w8(u32(A - 0x14), 0);
      m.w32(u32(A - 4), 0);
      m.w32(Y, 0);
      m.w8(u32(A - 0x1c), 0);
      ebx = club;
      m.w8(u32(A - 4), 1);
      m.w32(u32(A - 0x28), 0x32);
      const free = (sp, p) => (eax = u32(C(R, sp, rg(), 0x00a3ff52, null, p)));
      const del = (sp, p) => (eax = u32(C(R, sp, rg(), 0x009740b0, null, p)));
      const dtor2 = () => {
        eax = u32(C(R, A - 0x4c, rg(), 0x00472720, Y));
        eax = u32(C(R, A - 0x4c, rg(), 0x00472720, X));
      };
      if (club === 0 || offer === 0) return lo(eax, 1);                     // untested
      esi = offer;
      if (m.u8(u32(club + 0x24)) !== 0) return lo(eax, 1);                   // untested
      eax = m.u32(esi);
      eax = u32(V(R, A - 0x4c, rg(), esi, 0x2c));
      let early = (eax & 0xff) === 8;
      if (!early) {
        eax = u32(V(R, A - 0x4c, rg(), esi, 0x2c));
        early = (eax & 0xff) === 5;
      }
      if (early) {                                                           // untested
        eax = m.u32(Y);
        if (eax !== edi) { free(A - 0x4c, eax); m.w32(Y, edi); }
        eax = m.u32(X);
        if (eax !== edi) free(A - 0x4c, eax);
        return lo(eax, 1);
      }
      eax = u32(C(R, A - 0x4c, rg(), 0x0074d2e0, club));
      ebx = eax;
      const mgr = ebx;
      m.w32(u32(A - 0x2c), mgr);
      eax = u32(C(R, A - 0x4c, rg(), 0x00722d30, m.u32(u32(esi + 4))));
      if (eax === edi) eax = u32(C(R, A - 0x4c, rg(), 0x00723c90, m.u32(u32(esi + 4))));
      eax = u32(C(R, A - 0x4c, rg(), 0x00759330, ebx));
      edi = eax;
      if (edi === 0 || m.u32(u32(edi + 4)) === 0) { dtor2(); return lo(eax, 1); } // untested
      eax = m.u32(ebx);
      eax = u32(V(R, A - 0x4c, rg(), ebx, 0x34));
      ebx = eax;
      let got = false;
      if (ebx !== 0) {
        eax = m.u32(ebx);
        eax = u32(V(R, A - 0x50, rg(), ebx, 0x1c, 1));
        if ((eax & 0xff) !== 0) {
          eax = u32(C(R, A - 0x50, rg(), 0x007b5970, ebx, 0xffffffff));
          got = true;
        }
      }
      if (!got) eax = m.u32(u32(A - 0x28));                                  // untested
      if (eax === 0) { dtor2(); return lo(eax, 1); }                         // untested
      ebx = m.u32(u32(eax + 0x1c));
      m.w32(u32(A - 0x34), ebx);
      if (ebx === 0) { dtor2(); return lo(eax, 1); }                         // untested
      eax = u32(C(R, A - 0x50, rg(), 0x007747a0, X, m.u32(u32(edi + 4))));
      eax = u32(C(R, A - 0x50, rg(), 0x00774ca0, Y, ebx));
      eax = u32(C(R, A - 0x54, rg(), 0x00774a70, ebx, 9, u32(A - 0x38)));
      edi = eax;
      if (edi !== 0) {
        eax = u32(C(R, A - 0x50, rg(), 0x00432d00, X, m.u32(u32(A - 0x38))));
        eax = lo16(eax, (eax - m.u16(u32(edi + 4))) & 0xffff);
        m.w32(u32(A - 0x28), eax);
        if (i16(eax) > 0x32) m.w32(u32(A - 0x28), 0x32);
      }
      // 006c38d1: the offer's parts
      m.w8(u32(A - 0x30), 0);
      eax = m.u32(esi);
      eax = u32(V(R, A - 0x4c, rg(), esi, 0x38));
      // one part p (a person-like id at +0): 00722050 non-null: a new
      // 8-byte object (0052d8a0 (p's 007220f0 cast, the manager record's
      // 004027d0 (0), the needs object, the offer's vf 0x98 (p))) added to X
      // and Y
      // (00774950), its buffer freed and the object deleted
      const addPart = (p, same, a1) => {
        eax = u32(C(R, A - 0x50, rg(), 0x009740c0, null, 8));
        ebx = eax;
        m.w32(u32(A - 0x24), ebx);
        m.w8(u32(A - 4), a1);
        if (ebx === 0) edi = 0;                                              // untested
        else {
          const nb = ebx;
          eax = m.u32(esi);
          eax = u32(V(R, A - 0x50, rg(), esi, 0x98, p));
          const v98 = eax;
          const needs = m.u32(u32(A - 0x34));
          m.w32(u32(A - 0x4c), v98);
          m.w32(u32(A - 0x50), needs);
          eax = u32(C(R, A - 0x58, rg(), 0x004027d0, m.u32(u32(A - 0x2c)), 0));
          const r27 = eax;
          m.w32(u32(A - 0x54), r27);
          eax = u32(C(R, A - 0x58, rg(), 0x007220f0, p));
          eax = u32(C(R, A - 0x5c, rg(), 0x0052d8a0, nb, eax, r27, needs, v98));
          edi = eax;
        }
        m.w8(u32(A - 4), 1);
        if (edi === 0) return;                                               // untested
        const eq = m.u32(u32(A - 0x2c)) === m.u32(u32(m.u32(u32(esi + 8)) + 0x1c));
        const args = (eq === same) ? [edi, 0] : [0, edi];
        eax = u32(C(R, A - 0x54, rg(), 0x00774950, X, ...args));
        eax = u32(C(R, A - 0x54, rg(), 0x00774950, Y, ...args));
        eax = m.u32(edi);
        if (eax !== 0) { free(A - 0x4c, eax); m.w32(edi, 0); }
        del(A - 0x4c, edi);
      };
      if (i8(eax) > 0) {
        do {
          const i = m.u32(u32(A - 0x30));
          eax = m.u32(esi);
          eax = u32(V(R, A - 0x50, rg(), esi, 0x3c, i));
          edi = eax;
          const p = m.u32(edi);
          eax = u32(C(R, A - 0x4c, rg(), 0x00722050, p));
          if (eax !== 0) {
            addPart(p, true, 2);
            ebx = m.u32(u32(A - 0x34));
          }
          m.w8(u32(A - 0x30), m.u8(u32(A - 0x30)) + 1);
          eax = m.u32(esi);
          eax = u32(V(R, A - 0x4c, rg(), esi, 0x38));
        } while (i8(m.u8(u32(A - 0x30))) < i8(eax));
      }
      // 006c39c2: the offer's +4
      eax = u32(C(R, A - 0x4c, rg(), 0x00722050, m.u32(u32(esi + 4))));
      if (eax !== 0) {
        // as addPart but with the arguments swapped and 004027d0's ecx the
        // manager record, the needs object from ebx
        eax = u32(C(R, A - 0x50, rg(), 0x009740c0, null, 8));
        edi = eax;
        m.w32(u32(A - 0x24), edi);
        m.w8(u32(A - 4), 3);
        if (edi === 0) edi = 0;                                              // untested
        else {
          const nb = edi;
          const p = m.u32(u32(esi + 4));
          eax = m.u32(esi);
          eax = u32(V(R, A - 0x50, rg(), esi, 0x98, p));
          const v98 = eax;
          m.w32(u32(A - 0x4c), v98);
          m.w32(u32(A - 0x50), ebx);
          eax = u32(C(R, A - 0x58, rg(), 0x004027d0, m.u32(u32(A - 0x2c)), 0));
          const r27 = eax;
          m.w32(u32(A - 0x54), r27);
          eax = u32(C(R, A - 0x58, rg(), 0x007220f0, m.u32(u32(esi + 4))));
          eax = u32(C(R, A - 0x5c, rg(), 0x0052d8a0, nb, eax, r27, ebx, v98));
          edi = eax;
        }
        m.w8(u32(A - 4), 1);
        if (edi !== 0) {
          const eq = m.u32(u32(A - 0x2c)) === m.u32(u32(m.u32(u32(esi + 8)) + 0x1c));
          const args = eq ? [0, edi] : [edi, 0];
          eax = u32(C(R, A - 0x54, rg(), 0x00774950, X, ...args));
          eax = u32(C(R, A - 0x54, rg(), 0x00774950, Y, ...args));
          eax = m.u32(edi);
          if (eax !== 0) { free(A - 0x4c, eax); m.w32(edi, 0); }
          del(A - 0x4c, edi);
        }
      }
      // 006c3a77: each need i of the needs object (count byte +8)
      m.w8(u32(A - 0x38), 0);
      eax = lo(eax, m.u8(u32(ebx + 8)));
      const finish = () => {
        edi = m.u32(Y);
        if (edi !== 0) { free(A - 0x4c, edi); m.w32(Y, 0); }
        eax = m.u32(X);
        if (eax !== 0) free(A - 0x4c, eax);
        return lo(eax, 1);
      };
      if (!(i8(eax) > 0)) return finish();
      for (;;) {
        eax = m.u32(u32(A - 0x38));
        eax = u32(V(R, A - 0x50, rg(), ebx, 0x24, eax));
        let bl = m.u8(u32(A - 0x38));
        ebx = lo(ebx, bl);
        edi = m.u32(Y);
        esi = eax;
        const ix = i8(bl);
        let ok = true;
        if (ix < i8(m.u8(u32(A - 0x1c))) && (m.u32(u32(edi + ix * 4)) | 0) > 0) {
          eax = ix < i8(m.u8(u32(A - 0x14))) ? m.u32(u32(m.u32(X) + ix * 4)) : 0;
          eax = u32(C(R, A - 0x50, rg(), 0x00432ca0, esi, eax, m.u32(u32(A - 0x28))));
          ok = (eax & 0xff) !== 0;
        }
        if (!ok) {
          if (out !== 0) {
            m.w8(out, m.u8(esi));
            m.w8(u32(out + 1), m.u8(u32(esi + 1)));
            m.w32(u32(out + 4), m.u32(u32(esi + 4)));
          }
          eax = out;
          dtor2();
          return lo(eax, 0);
        }
        eax = m.u32(u32(A - 0x34));
        bl = (bl + 1) & 0xff;
        ebx = lo(ebx, bl);
        m.w8(u32(A - 0x38), bl);
        if (!(i8(bl) < i8(m.u8(u32(eax + 8))))) return finish();
        ebx = m.u32(u32(A - 0x34));
      }
    } finally {
      done();
    }
  });

  // ---- under 00806b70 ---------------------------------------------------------

  // 007bb840: al = byte +0x98
  def(0x007bb840, 0, 'u32', (R, s) => keepHi(R, R.m.u8(u32(s + 0x98))));

  // 00722f40 (thiscall on a person; date *d, date *out; ret 8): esi saved
  // at E-4. vf 0x28 (0) is 17 or more: al 0. edi at E-8; out (when given)
  // = 1900-0; vf 0x90 non-null, vf 0x138 set and vf 0xa0's date + 364
  // (009761a0) after d (00420d80): out = vf 0xa0's date, al 1; else al 0.
  def(0x00722f40, 2, 'u32', (R, s, d, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); d = u32(d); out = u32(out);
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    let edi = r0.edi, eax = m.u32(s);
    const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: s, edi, eax });
    eax = u32(V(R, E - 0xc, rg(), s, 0x28, 0));
    if (i8(eax) >= 0x11) return lo(eax, 0);                                  // untested
    saveReg(R, u32(E - 8), 'edi');
    edi = out;
    if (out !== 0) { m.w16(u32(out + 6), 0x76c); m.w16(u32(out + 4), 0); }
    eax = u32(V(R, E - 0xc, rg(), s, 0x90));
    if (eax === 0) return lo(eax, 0);
    eax = u32(V(R, E - 0xc, rg(), s, 0x138));
    if ((eax & 0xff) === 0) return lo(eax, 0);
    eax = u32(V(R, E - 0xc, rg(), s, 0xa0));                                 // untested from here
    m.w32(u32(E - 0xc), d);
    eax = u32(C(R, E - 0x14, rg(), 0x009761a0, eax, 0x16c));
    eax = u32(C(R, E - 0x10, rg(), 0x00420d80, eax, d));
    if ((eax & 0xff) === 0) return lo(eax, 0);
    if (out !== 0) {
      eax = u32(V(R, E - 0xc, rg(), s, 0xa0));
      m.w16(u32(out + 6), m.u16(u32(eax + 6)));
      m.w16(u32(out + 4), m.u16(u32(eax + 4)));
      eax = lo16(eax, m.u16(u32(eax + 4)));
    }
    return lo(eax, 1);
  });

  // 0076b450 (thiscall on a person; ecx kept at E-4, esi at E-8): its
  // virtual base's vf 0x90 null: al 0. Over the list +0x4c of the second
  // virtual base (+8 of the vbtable; count byte +0x54): an entry (vf 0x24
  // (the E-4 dword, its low byte the index)) whose vf 0x1c is 1: al 1;
  // none: al 0.
  def(0x0076b450, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, eax = 0;
    const rg = () => ({ ebx, ebp: r0.ebp, esi: s, edi: r0.edi, eax });
    eax = u32(V(R, E - 0xc, rg(), vbase(m, s), 0x90));
    if (eax === 0) return lo(eax, 0);                                        // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    const b2 = () => u32(m.u32(u32(m.u32(u32(s + 4)) + 8)) + s);
    let bl = 0;
    ebx = lo(ebx || 0, 0);
    m.w8(u32(E - 4), 0);
    eax = b2();
    if (i8(m.u8(u32(eax + 0x54))) <= 0) return lo(eax, 0);                  // untested
    do {
      const l = u32(b2() + 0x4c);
      eax = m.u32(u32(E - 4));
      eax = u32(V(R, E - 0x14, rg(), l, 0x24, eax));
      const o = eax;
      eax = u32(V(R, E - 0x10, rg(), o, 0x1c));
      if ((eax & 0xff) === 1) return lo(eax, 1);
      eax = b2();
      bl = (bl + 1) & 0xff;
      ebx = lo(ebx, bl);
      m.w8(u32(E - 4), bl);
    } while (i8(bl) < i8(m.u8(u32(eax + 0x54))));
    return lo(eax, 0);
  });

  // 00806460 (thiscall on the transfer data; a window entry, club, person;
  // ret 0xc): whether the entry applies. ebx, esi saved at E-4, E-8; edi
  // at E-0xc once the kind (byte +0xc, bl) is not 5 (5: al 0).
  //  - v = 10, or the club's +0x30's vf 0x60 (100 counts as 0); below byte
  //    +0xd or above +0xe (0xff: no bound): al 0;
  //  - kind 1 / 2: al 1; 6: the person's 00723c90 has a 0074d2f0 equal to
  //    the club's: al 1, else 0;
  //  - 3: no person, no 00723c90, or its 0074d2f0 not the club's: al 1;
  //    else a = 100 or the club's +0x30's vf 0x60 (when its vf 0x1c (0)),
  //    b likewise for the person's club: al = a < b;
  //  - 4: no person / no 00723c90: al 1; same club: al 0; the club's
  //    +0x30 vf 0x1c (0) and vf 0x60 zero: al 1; else al 0;
  //  - other: al 0.
  def(0x00806460, 3, 'u32', (R, s, e, club, person) => {
    const m = R.m, E = R.sp;
    s = u32(s); e = u32(e); club = u32(club); person = u32(person);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    const bl0 = m.u8(u32(e + 0xc));
    let ebx = lo(r0.ebx || 0, bl0), esi = e, edi = r0.edi, ebp = r0.ebp;
    let eax = lo(r0.eax || 0, 0xa);
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    if (bl0 === 5) return lo(eax, 0);
    saveReg(R, u32(E - 0xc), 'edi');
    edi = club;
    if (club !== 0 && m.u32(u32(club + 0x30)) !== 0) {
      const o = m.u32(u32(club + 0x30));
      eax = m.u32(o);
      eax = u32(V(R, E - 0x10, rg(), o, 0x60));
      if ((eax & 0xff) === 0x64) eax = lo(eax, 0);
    }
    const no = () => lo(eax, 0), yes = () => lo(eax, 1);
    let cl = m.u8(u32(e + 0xd));
    if (cl !== 0xff && i8(eax) < i8(cl)) return no();
    cl = m.u8(u32(e + 0xe));
    if (cl !== 0xff && i8(eax) > i8(cl)) return no();
    if (bl0 === 1 || bl0 === 2) return yes();
    if (bl0 === 6) {                                                         // untested
      eax = u32(C(R, E - 0x10, rg(), 0x00723c90, person));
      if (eax === 0) return no();
      eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, eax));
      esi = eax;
      eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, edi));
      return esi === eax ? yes() : no();
    }
    if (bl0 === 3) {
      m.w8(u32(E + 4), 0x64);
      ebx = lo(ebx, 0x64);
      let b = 0x64;
      if (person === 0) return yes();                                        // untested
      eax = u32(C(R, E - 0x10, rg(), 0x00723c90, person));
      esi = eax;
      if (esi === 0) return yes();                                           // untested
      saveReg(R, u32(E - 0x10), 'ebp');
      eax = u32(C(R, E - 0x14, rg(), 0x0074d2f0, esi));
      ebp = eax;
      eax = u32(C(R, E - 0x14, rg(), 0x0074d2f0, edi));
      const same = eax === ebp;
      ebp = r0.ebp;
      if (!same) return yes();
      const val = (o, set) => {
        if (o === 0) return;
        eax = u32(V(R, E - 0x14, rg(), o, 0x1c, 0));
        if ((eax & 0xff) === 0) return;
        eax = u32(V(R, E - 0x10, rg(), o, 0x60));
        set(eax & 0xff);
      };
      val(m.u32(u32(edi + 0x30)), v => m.w8(u32(E + 4), v));
      val(m.u32(u32(esi + 0x30)), v => { b = v; ebx = lo(ebx, v); });
      const a = m.u8(u32(E + 4));
      eax = lo(eax, a);
      return lo(eax, i8(a) < i8(b) ? 1 : 0);
    }
    if (bl0 === 4) {                                                         // untested
      if (person === 0) return yes();
      eax = u32(C(R, E - 0x10, rg(), 0x00723c90, person));
      if (eax === 0) return yes();
      eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, eax));
      esi = eax;
      eax = u32(C(R, E - 0x10, rg(), 0x0074d2f0, edi));
      if (eax === esi) return no();
      const o = m.u32(u32(edi + 0x30));
      if (o !== 0) {
        eax = u32(V(R, E - 0x14, rg(), o, 0x1c, 0));
        if ((eax & 0xff) !== 0) {
          eax = u32(V(R, E - 0x10, rg(), o, 0x60));
          if ((eax & 0xff) === 0) return yes();
        }
      }
      return no();
    }
    return no();                                                             // untested
  });

  // 0076dc10: a this-adjusting thunk (ecx - [ecx-4] - 0x98) to 007ed390
  def(0x0076dc10, 0, 'u32', (R, s) => {
    s = u32(s);
    const t = u32(s - R.m.u32(u32(s - 4)) - 0x98);
    return u32(C(R, R.sp, Object.assign({}, R.regs), 0x007ed390, t));
  });

  // a window end (6 bytes: day-of-year word +0, word +2 (a month code), a
  // byte +4) made a date in D's year by 009773e0 into the date at `at`
  // (vtable written first); the day word written back to +0. Returns the
  // day word.
  // 008066e0 (thiscall on the transfer data; days, date *D, window *a,
  // window *b; ret 0x10): sub 8 (a date at E-8), ebx E-0xc, ebp E-0x10, esi
  // E-0x14, edi E-0x18. ge = (a's +2: D's day >= a's day of D's year; else
  // days >= a's +0); le likewise against b (<=); a's day >= b's (signed):
  // ge or le; else ge and le. eax 1 / 0.
  def(0x008066e0, 4, 'u32', (R, s, days, D, a, b) => {
    const m = R.m, E = R.sp;
    D = u32(D); a = u32(a); b = u32(b);
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    const r0 = R.regs || {};
    let eax = r0.eax || 0;
    const rg = () => ({ ebx: r0.ebx, ebp: a, esi: D, edi: r0.edi, eax });
    const make = (w, sp) => {
      const code = m.u16(u32(w + 2));
      m.w32(u32(E - 8), DATE_VT);
      eax = u32(C(R, sp, rg(), 0x009773e0, u32(E - 8), lo16(eax, code), m.u8(u32(w + 4)), m.u16(u32(D + 6)), 0));
      eax = m.u32(u32(E - 4));
      const d = eax & 0xffff;
      m.w16(w, d);
      return d;
    };
    let ge, le;
    eax = lo16(eax, m.u16(u32(a + 2)));
    if (m.u16(u32(a + 2)) !== 0) ge = i16(m.u16(u32(D + 4))) >= i16(make(a, E - 0x28));
    else { eax = lo16(eax, days); ge = i16(days) >= i16(m.u16(a)); }
    saveReg(R, u32(E - 0x18), 'edi');
    eax = lo16(eax, m.u16(u32(b + 2)));
    if (m.u16(u32(b + 2)) !== 0) le = i16(m.u16(u32(D + 4))) <= i16(make(b, E - 0x2c));
    else { eax = lo16(eax, days); le = i16(days) <= i16(m.u16(b)); }
    const r = i16(m.u16(a)) >= i16(m.u16(b)) ? (ge || le) : (ge && le);
    return r ? 1 : 0;
  });

  // 00806350 (thiscall on the transfer data; a window end by value (two
  // dwords), days, date *D, flag byte; ret 0x14): SEH at E-0xc .. E-4
  // (handler 00a7dc78), a date at E-0x14; esi, edi saved at E-0x18,
  // E-0x1c. The end's +2 zero: (its day - days) as a short, below 0 plus
  // 364 x (1 + (0xffff - it) / 365); ax that, the rest of eax as left. Else
  // the end made a date of D's year (009773e0 (+2 and +4 dwords, year, 0);
  // ebx at E-0x20), a year later when before D; days from D to it
  // (00975770 with the flag, else 00975ee0).
  def(0x00806350, 5, 'u32', (R, s, w0, w1, days, D, flag) => {
    const m = R.m, E = R.sp;
    w0 = u32(w0); w1 = u32(w1); D = u32(D);
    let eax = m.segments && m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, E, 0x00a7dc78);
    try {
      saveReg(R, u32(E - 0x18), 'esi');
      saveReg(R, u32(E - 0x1c), 'edi');
      const r0 = R.regs || {};
      const edi = m.u32(u32(E + 6));
      let ebx = r0.ebx, esi = r0.esi;
      const rg = () => ({ ebx, ebp: r0.ebp, esi, edi, eax });
      if ((edi & 0xffff) === 0) {
        esi = u32(m.u32(u32(E + 4)) - u32(days));
        if (i16(esi) < 0) {                                                  // untested
          const x = u32(0xffff - esi) & 0xffff;
          const prod = BigInt(x) * 0x68168169n;
          const hi = Number(prod >> 32n);
          eax = Number(prod & 0xffffffffn);
          const q = ((((x - hi) >>> 1) + hi) >>> 8);
          esi = u32(esi + Math.imul(q, 0x16c) + 0x16c);
        }
        return lo16(eax, esi);
      }
      // untested from here
      esi = D;
      eax = m.u16(u32(D + 6));
      saveReg(R, u32(E - 0x20), 'ebx');
      ebx = m.u32(u32(E + 8));
      const T = u32(E - 0x14);
      m.w32(T, DATE_VT);
      eax = u32(C(R, E - 0x34, rg(), 0x009773e0, T, edi, ebx, eax, 0));
      eax = lo16(eax, m.u16(u32(D + 6)));
      m.w32(u32(E - 4), 0);
      const ty = m.u16(u32(T + 6)), dy = m.u16(u32(D + 6));
      if (ty < dy || (ty === dy && i16(m.u16(u32(T + 4))) < i16(m.u16(u32(D + 4))))) {
        eax = u32(eax + 1);
        eax = u32(C(R, E - 0x34, rg(), 0x009773e0, T, edi, ebx, eax, 0));
      }
      ebx = r0.ebx;
      return (flag & 0xff) !== 0
        ? u32(C(R, E - 0x24, rg(), 0x00975770, T, D))
        : u32(C(R, E - 0x24, rg(), 0x00975ee0, T, D));
    } finally {
      done();
    }
  });

  // ---- 00806b70 ---------------------------------------------------------------
  // (thiscall on a club's transfer data; buffer, club, person, flag byte,
  // date *from, byte *why, flag2 byte; ret 0x1c): the earliest date the
  // person may move, into the buffer (eax the buffer). Frame: SEH at E-0xc
  // .. E-4 (handler 00a7dc21, state 0 then byte 2 .. 5); D1 at E-0x18 (day
  // E-0x14, year E-0x12), D2 E-0x20, D3 E-0x28, a scratch dword E-0x30, D0
  // (this, then a date) E-0x38, the best value E-0x3c and entry E-0x40,
  // a count byte E-0x41; ebx, ebp, esi, edi saved at E-0x48 .. E-0x54.
  // The flag byte's slot E+0x10 is the loop index later.
  def(0x00806b70, 7, 'u32', (R, s, buf, club, person, flag, from, why, flag2) => {
    const m = R.m, E = R.sp;
    s = u32(s); buf = u32(buf); club = u32(club); person = u32(person);
    from = u32(from); why = u32(why);
    const done = seh(R, E, 0x00a7dc21);
    try {
      saveReg(R, u32(E - 0x48), 'ebx');
      saveReg(R, u32(E - 0x4c), 'ebp');
      saveReg(R, u32(E - 0x50), 'esi');
      saveReg(R, u32(E - 0x54), 'edi');
      let edi = 0, ebp = s, eax = DATE_VT, ebx = 0x76c, esi = (R.regs || {}).esi;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      const D1 = u32(E - 0x18), D2 = u32(E - 0x20), D3 = u32(E - 0x28), D0 = u32(E - 0x38);
      m.w32(u32(E - 0x30), 0);
      m.w32(D0, s);
      m.w32(u32(E - 0x3c), 0);
      m.w32(u32(E - 0x40), 0);
      const nul = d => { m.w32(d, DATE_VT); m.w16(u32(d + 6), 0x76c); m.w16(u32(d + 4), 0); };
      nul(D1);
      m.w32(u32(E - 4), 0);
      nul(D2);
      m.w8(u32(E - 0x41), 0);
      nul(D3);
      m.w8(u32(E - 4), 2);
      eax = u32(C(R, E - 0x58, rg(), 0x007220f0, person));
      esi = eax;
      if (why !== 0) m.w8(why, 0);
      if (from !== 0) {
        m.w16(u32(E - 0x12), m.u16(u32(from + 6)));
        m.w16(u32(E - 0x14), m.u16(u32(from + 4)));
      } else {                                                               // untested
        m.w16(u32(E - 0x12), m.u16(TODAY + 2));
        m.w16(u32(E - 0x14), m.u16(TODAY));
      }
      const outD1 = () => {
        m.w32(buf, DATE_VT);
        m.w16(u32(buf + 4), m.u16(u32(E - 0x14)));
        m.w16(u32(buf + 6), m.u16(u32(E - 0x12)));
        return buf;
      };
      eax = u32(C(R, E - 0x58, rg(), 0x00723c90, person));
      if (eax === 0) return outD1();                                         // untested
      eax = u32(V(R, E - 0x58, rg(), person, 0x138));
      if ((eax & 0xff) === 0) return outD1();                                // untested
      let cast = esi !== 0;
      if (cast) { eax = m.u32(esi); eax = u32(V(R, E - 0x58, rg(), esi, 0x68)); cast = (eax & 0xff) !== 0; }
      let vb = 0;
      if (cast) {
        vb = vbase(m, esi);
        eax = m.u32(vb);
        eax = u32(V(R, E - 0x58, rg(), vb, 0x90));
        cast = eax !== 0;
      }
      if (cast) {
        // untested from here to 00806d9e: the person's contract date
        m.w32(u32(E - 0x58), 0);
        m.w32(u32(E - 0x5c), 0x00d1d740);
        m.w32(u32(E - 0x60), 0x00d15d18);
        m.w32(u32(E - 0x64), 0);
        edi = m.u32(vb);
        eax = u32(V(R, E - 0x68, rg(), vb, 0x90));
        eax = u32(withRegs(R, rg(), () => at(R, u32(E - 0x6c), m.u32(u32(edi + 0xe4)), vb, eax)));
        eax = u32(C(R, E - 0x6c, rg(), 0x00a40114, null, eax, 0, 0x00d15d18, 0x00d1d740, 0));
        edi = eax;
        if (edi !== 0 && (m.u8(u32(edi + 0x3c)) & 4) === 0 && club !== 0) {
          ebp = m.u32(u32(club + 0x1c));
          eax = m.u32(vb);
          eax = u32(V(R, E - 0x58, rg(), vb, 0x90));
          if (ebp !== m.u32(u32(eax + 0x1c))) {
            eax = u32(C(R, E - 0x5c, rg(), 0x00547b90, edi, u32(E - 0x30)));
            m.w8(u32(E - 4), 3);
            eax = u32(C(R, E - 0x60, rg(), 0x009761a0, eax, 1));
            eax = u32(C(R, E - 0x5c, rg(), 0x00420d80, eax, D1));
            m.w8(u32(E - 4), 2);
            if ((eax & 0xff) !== 0) {
              eax = u32(C(R, E - 0x5c, rg(), 0x00547b90, edi, u32(E - 0x30)));
              m.w8(u32(E - 4), 4);
              eax = u32(C(R, E - 0x5c, rg(), 0x009761a0, eax, 1));
              m.w16(u32(E - 0x12), m.u16(u32(eax + 6)));
              m.w16(u32(E - 0x14), m.u16(u32(eax + 4)));
              eax = why;
              m.w8(u32(E - 4), 2);
              if (why !== 0) m.w8(why, 4);
            }
          }
          ebp = m.u32(D0);
        }
        edi = 0;
      }
      // 00806da0
      if ((flag & 0xff) === 0) {
        eax = u32(C(R, E - 0x60, rg(), 0x00722f40, person, D1, D3));
        m.w32(D0, DATE_VT);
        m.w16(u32(D0 + 4), edi);
        m.w16(u32(D0 + 6), ebx);
        esi = 2;
        m.w8(u32(E - 4), 5);
        m.w32(u32(E - 0x30), esi);
        let later = false;
        if (m.u16(u32(D3 + 6)) !== 0x76c || m.u16(u32(D3 + 4)) !== 0) {      // untested
          eax = u32(C(R, E - 0x60, rg(), 0x009761a0, D3, 0x16c));
          m.w32(u32(E - 0x58), D1);
          eax = u32(C(R, E - 0x5c, rg(), 0x00420d80, eax, D1));
          later = (eax & 0xff) !== 0;
        }
        m.w32(u32(E - 4), esi);
        if (later) {                                                         // untested
          eax = u32(C(R, E - 0x5c, rg(), 0x009761a0, D3, 0x16c));
          m.w16(u32(E - 0x12), m.u16(u32(eax + 6)));
          m.w16(u32(E - 0x14), m.u16(u32(eax + 4)));
          eax = why;
          if (why !== 0) m.w8(why, 3);
        }
      }
      // 00806e44: the year dword pushed (the two bytes above it as they are)
      eax = m.u32(u32(E - 0x12));
      eax = u32(C(R, E - 0x5c, rg(), 0x00806120, null, eax));
      eax = lo(eax, m.u8(u32(E + 0x1c)));
      m.w32(u32(E - 0x58), 0x00d55744);
      eax = (flag2 & 0xff) !== 0
        ? u32(C(R, E - 0x5c, rg(), 0x00975770, D1, 0x00d55744))             // untested
        : u32(C(R, E - 0x5c, rg(), 0x00975ee0, D1, 0x00d55744));
      edi = eax;
      if (i16(edi) > 0x16c) {
        const x = (edi - 0x16d) & 0xffff;
        const hi = Number((BigInt(x) * 0x68168169n) >> 32n);
        const q = ((((x - hi) >>> 1) + hi) >>> 8);
        edi = u32(edi + u32(0xfffffe94 - Math.imul(q, 0x16c)));
      }
      // 00806e9f: each entry of the list +4 (count byte +0xc)
      m.w8(u32(E + 0x10), 0);
      if (i8(m.u8(u32(ebp + 0xc))) > 0) {
        ebx = u32(ebp + 4);
        do {
          eax = m.u32(ebx);
          eax = u32(V(R, E - 0x5c, rg(), ebx, 0x24, m.u32(u32(E + 0x10))));
          esi = eax;
          eax = u32(C(R, E - 0x64, rg(), 0x00806460, ebp, esi, club, person));
          if ((eax & 0xff) !== 0) {
            if (m.u8(u32(esi + 0xc)) !== 5) m.w8(u32(E - 0x41), m.u8(u32(E - 0x41)) + 1);
            eax = u32(C(R, E - 0x68, rg(), 0x008066e0, ebp, edi, D1, esi, u32(esi + 6)));
            if ((eax & 0xff) !== 0) return outD1();                          // untested
            m.w32(u32(E - 0x68), m.u32(esi));
            m.w16(u32(E - 0x64), m.u16(u32(esi + 4)));
            eax = u32(C(R, E - 0x6c, rg(), 0x00806350, ebp, m.u32(u32(E - 0x68)), m.u32(u32(E - 0x64)),
              edi, D1, m.u32(u32(E + 0x1c))));
            const best = m.u32(u32(E - 0x40));
            const cx = i16(m.u32(u32(E - 0x3c))), ax = i16(eax);
            let take;
            if (best === 0) take = true;
            else if (cx > 0) take = ax < cx;
            else if (cx === 0) take = false;                                 // untested
            else take = ax > 0 || ax < cx;                                   // untested
            if (take) {
              m.w32(u32(E - 0x40), esi);
              m.w32(u32(E - 0x3c), eax);
            }
          }
          const al = (m.u8(u32(E + 0x10)) + 1) & 0xff;
          eax = lo(eax, al);
          m.w8(u32(E + 0x10), al);
        } while (i8(m.u8(u32(E + 0x10))) < i8(m.u8(u32(ebp + 0xc))));
        if (m.u8(u32(E - 0x41)) !== 0) {
          // 00806f96
          if (m.u32(u32(E - 0x40)) === 0) {                                  // untested
            m.w32(buf, DATE_VT);
            m.w16(u32(buf + 4), m.u16(TODAY));
            m.w16(u32(buf + 6), m.u16(TODAY + 2));
            return buf;
          }
          if (why !== 0) m.w8(why, (m.u8(why) !== 0 ? 1 : 0) + 1);
          eax = u32(C(R, E - 0x5c, rg(), 0x009761a0, D1, m.u32(u32(E - 0x3c))));
          for (;;) {
            const cx = m.u16(u32(eax + 6)), dx = m.u16(u32(E - 0x12));
            m.w16(u32(E - 0x1a), cx);
            const ax = m.u16(u32(eax + 4));
            m.w16(u32(E - 0x1c), ax);
            if (cx > dx || (cx === dx && !(i16(ax) < i16(m.u16(u32(E - 0x14)))))) {
              m.w16(u32(buf + 6), cx);
              m.w16(u32(buf + 4), ax);
              m.w32(buf, DATE_VT);
              return buf;
            }
            eax = u32(C(R, E - 0x5c, rg(), 0x009761a0, D2, 0x16c));          // untested
          }
        }
      }
      return outD1();
    } finally {
      done();
    }
  });

  // ---- 006c4d60 ---------------------------------------------------------------
  // (thiscall on the registry value; buffer, offer; ret 8): the date from
  // which the offer may go ahead, written into the buffer (vtable 00ab53bc,
  // day word +4, year word +6); eax the buffer. Frame: ebp saved at E-4,
  // esp aligned down to 8 (A); SEH at A-0xc .. A-4 (handler 00a6cc08,
  // state 0); the first club data at A-0x2c, a date at A-0x28 (day A-0x24,
  // year A-0x22), a second date buffer A-0x20, a third A-0x18; ebx, esi, edi
  // saved at A-0x30 .. A-0x38.
  //  - the offer's vf 0x2c is 4: today (L501c);
  //  - by the offer's byte +0x3e: 1 / 2: below; 4: 006c02f0 (+8)'s 00807360
  //    (buffer, +8, 1, +4, 1); 0x20: 006c02f0 (00723c90 of +4)'s 00807360
  //    (buffer, that, 1, +4, 0); 8: +4's vf 0xdc, its date +0x1c (00ab53bc
  //    year not 1900) through 009761a0 (1), later of it and the null date
  //    00d54f98 (00420d80); other: today;
  //  - 1 / 2: c1 = 006c02f0 (+8); the offer's vf 0x38 set: c2 = 006c02f0
  //    (00719ff0 of the offer). d = today; while d is less than 365 days
  //    after 00d54f98 (00975ee0): c1: d = c1's 00806b70 (+8, +4, vf 0x2c is
  //    3, &d, 0, 0); no c2: d is the result; c2: e = c2's 00806b70 (00719ff0,
  //    vf 0x3c (0)'s +0, 0, &d, 0, 0); e = d: the result, else d = e and
  //    again. 365 days or more: today.
  def(0x006c4d60, 2, 'u32', (R, s, buf, offer) => {
    const m = R.m, E = R.sp;
    s = u32(s); buf = u32(buf); offer = u32(offer);
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32((E - 4) & ~7);
    const done = seh(R, A, 0x00a6cc08);
    try {
      saveReg(R, u32(A - 0x30), 'ebx');
      saveReg(R, u32(A - 0x34), 'esi');
      saveReg(R, u32(A - 0x38), 'edi');
      const r0 = R.regs || {};
      let ebx = 0, ebp = u32(E - 4), esi = r0.esi, edi = s, eax = r0.eax || 0;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      m.w32(u32(A - 0x2c), 0);
      m.w32(u32(A - 0x28), DATE_VT);
      m.w16(u32(A - 0x22), 0x76c);
      m.w16(u32(A - 0x24), 0);
      esi = offer;
      eax = m.u32(esi);
      m.w32(u32(A - 4), 0);
      const today = () => {
        m.w32(buf, DATE_VT);
        m.w16(u32(buf + 4), m.u16(TODAY));
        m.w16(u32(buf + 6), m.u16(TODAY + 2));
        return buf;
      };
      eax = u32(V(R, A - 0x3c, rg(), esi, 0x2c));
      if ((eax & 0xff) === 4) return today();                               // untested
      const k = m.u8(u32(esi + 0x3e));
      eax = lo(eax, k);
      if (k === 4) {                                                         // untested
        eax = u32(C(R, A - 0x40, rg(), 0x006c02f0, edi, m.u32(u32(esi + 8))));
        if (eax === 0) return today();
        C(R, A - 0x50, rg(), 0x00807360, eax, buf, m.u32(u32(esi + 8)), 1, m.u32(u32(esi + 4)), 1);
        return buf;
      }
      if (k === 0x20) {                                                      // untested
        eax = u32(C(R, A - 0x3c, rg(), 0x00723c90, m.u32(u32(esi + 4))));
        if (eax === 0) return today();
        eax = u32(C(R, A - 0x3c, rg(), 0x00723c90, m.u32(u32(esi + 4))));
        eax = u32(C(R, A - 0x40, rg(), 0x006c02f0, edi, eax));
        edi = eax;
        if (edi === 0) return today();
        eax = u32(C(R, A - 0x48, rg(), 0x00723c90, m.u32(u32(esi + 4))));
        esi = buf;
        C(R, A - 0x50, rg(), 0x00807360, edi, buf, eax, 1, m.u32(u32(offer + 4)), 0);
        return buf;
      }
      if (k === 8) {                                                         // untested
        const p = m.u32(u32(esi + 4));
        eax = m.u32(p);
        eax = u32(V(R, A - 0x3c, rg(), p, 0xdc));
        if (eax === 0 || m.u16(u32(eax + 0x22)) === 0x76c) return today();
        eax = u32(C(R, A - 0x40, rg(), 0x009761a0, u32(eax + 0x1c), 1));
        let si = m.u16(u32(eax + 6)), di = m.u16(u32(eax + 4));
        m.w16(u32(A - 0x22), si);
        m.w16(u32(A - 0x24), di);
        esi = lo16(esi, si); edi = lo16(edi, di);
        eax = u32(C(R, A - 0x40, rg(), 0x00420d80, u32(A - 0x28), 0x00d54f98));
        if ((eax & 0xff) === 0) {
          eax = u32(C(R, A - 0x40, rg(), 0x009761a0, 0x00d54f98, 1));
          si = m.u16(u32(eax + 6)); di = m.u16(u32(eax + 4));
          m.w16(u32(A - 0x22), si);
        }
        m.w32(buf, DATE_VT);
        m.w16(u32(buf + 4), di);
        m.w16(u32(buf + 6), si);
        return buf;
      }
      if (k !== 1 && k !== 2) return today();                                // untested
      eax = u32(C(R, A - 0x40, rg(), 0x006c02f0, edi, m.u32(u32(esi + 8))));
      m.w32(u32(A - 0x2c), eax);
      eax = m.u32(esi);
      eax = u32(V(R, A - 0x3c, rg(), esi, 0x38));
      if ((eax & 0xff) !== 0) {
        eax = u32(C(R, A - 0x3c, rg(), 0x00719ff0, esi));
        eax = u32(C(R, A - 0x40, rg(), 0x006c02f0, edi, eax));
        ebx = eax;
      }
      // 006c4f25
      m.w16(u32(A - 0x24), m.u16(TODAY));
      m.w16(u32(A - 0x22), m.u16(TODAY + 2));
      eax = u32(C(R, A - 0x40, rg(), 0x00975ee0, u32(A - 0x28), 0x00d54f98));
      if ((eax | 0) >= 0x16d) return today();                                // untested
      for (;;) {
        // 006c4f55
        edi = m.u32(u32(A - 0x2c));
        if (edi !== 0) {
          eax = m.u32(esi);
          eax = u32(V(R, A - 0x48, rg(), esi, 0x2c));
          // sete cl: the rest of ecx as the vf left it (taken as the offer)
          const cl = lo(esi, (eax & 0xff) === 3 ? 1 : 0);
          eax = u32(C(R, A - 0x58, rg(), 0x00806b70, edi, u32(A - 0x18), m.u32(u32(esi + 8)),
            m.u32(u32(esi + 4)), cl, u32(A - 0x28), 0, 0));
          m.w16(u32(A - 0x22), m.u16(u32(eax + 6)));
          m.w16(u32(A - 0x24), m.u16(u32(eax + 4)));
          eax = lo16(eax, m.u16(u32(eax + 4)));
          m.w32(u32(A - 0x18), DATE_VT);
        }
        if (ebx === 0) {
          m.w32(buf, DATE_VT);
          m.w16(u32(buf + 4), m.u16(u32(A - 0x24)));
          m.w16(u32(buf + 6), m.u16(u32(A - 0x22)));
          return buf;
        }
        // untested from here: a second club
        eax = m.u32(esi);
        eax = u32(V(R, A - 0x40, rg(), esi, 0x3c, 0));
        const e0 = m.u32(eax);
        eax = u32(C(R, A - 0x50, rg(), 0x00719ff0, esi));
        eax = u32(C(R, A - 0x58, rg(), 0x00806b70, ebx, u32(A - 0x20), eax, e0, 0, u32(A - 0x28), 0, 0));
        const ax = m.u16(u32(A - 0x1a)), cx = m.u16(u32(A - 0x22)), dx = m.u16(u32(A - 0x1c));
        if (ax === cx && dx === m.u16(u32(A - 0x24))) {
          edi = lo16(edi, dx);
          m.w16(u32(buf + 4), dx);
          m.w16(u32(buf + 6), cx);
          m.w32(buf, DATE_VT);
          return buf;
        }
        m.w16(u32(A - 0x22), ax);
        m.w16(u32(A - 0x24), dx);
        m.w32(u32(A - 0x20), DATE_VT);
        eax = u32(C(R, A - 0x40, rg(), 0x00975ee0, u32(A - 0x28), 0x00d54f98));
        if (!((eax | 0) < 0x16d)) return today();
      }
    } finally {
      done();
    }
  });

  // ---- 00809670 and the squad-limit checks under it -------------------------
  // (this: the club's squad-rules object; its rule list +0x10, count byte
  // +0x18; a rule: byte +0 (0 for these), kind byte +4, a club +8 or 0,
  // the limit byte +5)

  // 00807a30 / 00807ae0 (thiscall; comp; ret 4): the rule of kind 3 / 4
  // (byte +0 zero) for the comp: +8 zero or the comp, or the comp's vf 0x24
  // set and vf 0x104 the +8; a second pass with no comp (+8 zero only).
  // sub 8 (E-4: this, byte E-5: the pass), ebx, ebp, esi, edi saved at
  // E-0xc .. E-0x18; the index byte in the argument slot.
  function ruleOf(K) {
    return (R, s, comp) => {
      const m = R.m, E = R.sp;
      s = u32(s);
      saveReg(R, u32(E - 0xc), 'ebx');
      saveReg(R, u32(E - 0x10), 'ebp');
      saveReg(R, u32(E - 0x14), 'esi');
      saveReg(R, u32(E - 0x18), 'edi');
      const r0 = R.regs || {};
      let edi = u32(comp), ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, eax = lo(r0.eax || 0, 0);
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      m.w32(u32(E - 4), s);
      let pass = 0;
      m.w8(u32(E - 5), 0);
      do {
        if (pass !== 0) edi = 0;
        let bl = 0;
        ebx = lo(ebx || 0, 0);
        m.w8(u32(E + 4), 0);
        if (i8(m.u8(u32(s + 0x18))) > 0) {
          ebp = u32(s + 0x10);
          do {
            eax = m.u32(ebp);
            eax = u32(V(R, E - 0x20, rg(), ebp, 0x24, m.u32(u32(E + 4))));
            esi = eax;
            if (m.u8(esi) === 0 && m.u8(u32(esi + 4)) === K) {
              eax = m.u32(u32(esi + 8));
              if (eax === 0 || eax === edi) return esi;
              if (edi !== 0) {                                               // untested
                eax = m.u32(edi);
                eax = u32(V(R, E - 0x1c, rg(), edi, 0x24));
                if ((eax & 0xff) !== 0) {
                  eax = u32(V(R, E - 0x1c, rg(), edi, 0x104));
                  if (eax === m.u32(u32(esi + 8))) return esi;
                }
              }
            }
            eax = lo(m.u32(u32(E - 4)), m.u8(u32(s + 0x18)));
            bl = (bl + 1) & 0xff;
            ebx = lo(ebx, bl);
            m.w8(u32(E + 4), bl);
          } while (i8(bl) < i8(m.u8(u32(s + 0x18))));
        }
        pass = (pass + 1) & 0xff;
        eax = lo(eax, pass);
        m.w8(u32(E - 5), pass);
      } while (i8(pass) < 2);
      return 0;
    };
  }
  def(0x00807a30, 1, 'u32', ruleOf(3));
  def(0x00807ae0, 1, 'u32', ruleOf(4));

  // 00807970 (thiscall; comp; ret 4): the rule of kind 6 (byte +0 zero)
  // whose +8 is the comp or zero, else 0. ecx kept at E-4 (its low byte the
  // index), ebx, ebp, esi, edi saved at E-8 .. E-0x14.
  def(0x00807970, 1, 'u32', (R, s, comp) => {
    const m = R.m, E = R.sp;
    s = u32(s); comp = u32(comp);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, eax = 0;
    const rg = () => ({ ebx, ebp: comp, esi: u32(s + 0x10), edi: s, eax });
    let bl = 0;
    ebx = lo(ebx || 0, 0);
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0x18))) <= 0) return 0;                              // untested
    do {
      eax = m.u32(u32(s + 0x10));
      eax = u32(V(R, E - 0x1c, rg(), u32(s + 0x10), 0x24, m.u32(u32(E - 4))));
      if (m.u8(eax) === 0) {
        const c = m.u32(u32(eax + 8));
        if ((c === comp || c === 0) && m.u8(u32(eax + 4)) === 6) return eax;
      }
      bl = (bl + 1) & 0xff;
      ebx = lo(ebx, bl);
      m.w8(u32(E - 4), bl);
    } while (i8(bl) < i8(m.u8(u32(s + 0x18))));
    return 0;                                                                // untested
  });

  // 00808080 (thiscall; offer, club, why, out, person; ret 0x14): the
  // kind-6 rule's limit. ebx, esi saved at E-4, E-8 (edi E-0xc, ebp E-0x10
  // later).
  //  - an offer whose byte +0x18 fails 00722520 (cdecl; through the first
  //    argument slot), or a person whose vf 0x9c fails it: al 0;
  //  - r = 00807970 (club's +0x30) (into the club slot); none: al 0;
  //  - n (byte E+4) = the players counted by 008067b0: no offer: the
  //    person's (00723c90); the offer's buying club: the offer's +4
  //    (00719ff0); else each part of the offer (vf 0x38 / vf 0x3c (the
  //    index byte in the person slot)) against the offer's +8;
  //  - the club's 0074d2e0's 00755f60 (8, 1, -1) entry's byte +4 (or 0) + n
  //    above r's byte +5: out = { 0x1e, r's +5 }, why = 0x29, al 2; else al 0.
  def(0x00808080, 5, 'u32', (R, s, offer, club, why, out, person) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club); why = u32(why); out = u32(out); person = u32(person);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    let ebx = s, esi = offer, edi = r0.edi, ebp = r0.ebp, eax = r0.eax || 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    if (offer !== 0) {
      eax = lo(eax, m.u8(u32(offer + 0x18)));
      m.w8(u32(E + 4), eax & 0xff);
      eax = u32(C(R, E - 0x10, rg(), 0x00722520, null, m.u32(u32(E + 4))));
      if ((eax & 0xff) === 0) return eax;                                    // untested
    }
    saveReg(R, u32(E - 0xc), 'edi');
    edi = person;
    if (person !== 0) {                                                      // untested
      eax = m.u32(person);
      eax = u32(V(R, E - 0x10, rg(), person, 0x9c));
      eax = u32(C(R, E - 0x14, rg(), 0x00722520, null, eax));
      if ((eax & 0xff) === 0) return eax;
    }
    saveReg(R, u32(E - 0x10), 'ebp');
    ebp = club;
    eax = u32(C(R, E - 0x18, rg(), 0x00807970, ebx, m.u32(u32(club + 0x30))));
    m.w32(u32(E + 8), eax);
    if (eax === 0) return lo(eax, 0);                                        // untested
    m.w8(u32(E + 4), 0);
    const count = (a, b, c) => {
      eax = u32(C(R, E - 0x20, rg(), 0x008067b0, ebx, a, b, c));
      if ((eax & 0xff) !== 0) m.w8(u32(E + 4), m.u8(u32(E + 4)) + 1);
    };
    if (offer === 0) {                                                       // untested
      if (person === 0) return lo(eax, 0);
      eax = u32(C(R, E - 0x14, rg(), 0x00723c90, person));
      count(edi, ebp, eax);
    } else if (club === m.u32(u32(offer + 8))) {                             // untested
      edi = m.u32(u32(offer + 4));
      eax = u32(C(R, E - 0x14, rg(), 0x00719ff0, offer));
      count(edi, ebp, eax);
    } else {
      m.w8(u32(E + 0x14), 0);
      eax = m.u32(offer);
      eax = u32(V(R, E - 0x14, rg(), offer, 0x38));
      if (i8(eax) > 0) {                                                     // untested
        do {
          edi = m.u32(u32(offer + 8));
          eax = u32(V(R, E - 0x18, rg(), offer, 0x3c, m.u32(u32(E + 0x14))));
          count(m.u32(eax), ebp, edi);
          m.w8(u32(E + 0x14), m.u8(u32(E + 0x14)) + 1);
          eax = u32(V(R, E - 0x14, rg(), offer, 0x38));
        } while (i8(m.u8(u32(E + 0x14))) < i8(eax));
      }
    }
    // 0080816b
    eax = u32(C(R, E - 0x20, rg(), 0x0074d2e0, ebp));
    eax = u32(C(R, E - 0x20, rg(), 0x00755f60, eax, 8, 1, 0xffffffff));
    const n = m.u8(u32(E + 4));
    if (n === 0) return lo(eax, 0);
    const have = eax !== 0 ? i8(m.u8(u32(eax + 4))) : 0;                     // untested from here
    const r = m.u32(u32(E + 8));
    if (!(i8(n) + have > i8(m.u8(u32(r + 5))))) return lo(u32(i8(m.u8(u32(r + 5)))), 0);
    if (out !== 0) { m.w8(out, 0x1e); m.w32(u32(out + 4), u32(i8(m.u8(u32(r + 5))))); }
    eax = why;
    if (why !== 0) m.w16(why, 0x29);
    return lo(eax, 2);
  });

  // 008081e0 (thiscall; offer, club, why, out, person; ret 0x14): sub 0xc
  // (E-4: this, E-8: an index byte, E-0xc: the rule), ebx, ebp, esi, edi
  // saved at E-0x10 .. E-0x1c. The kind-3 and kind-4 rules' limits (codes
  // 0x12 / 0x15, why 0x29, al 1), then 00808080. The offer's byte +0x18 or
  // the person's vf 0x9c failing 00722520 skips to 00808080 (through the
  // offer slot). n in the offer slot's low byte, a "same club" flag in the
  // club slot's.
  def(0x008081e0, 5, 'u32', (R, s, offer, club, why, out, person) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club); why = u32(why); out = u32(out); person = u32(person);
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'ebp');
    saveReg(R, u32(E - 0x18), 'esi');
    saveReg(R, u32(E - 0x1c), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = s, esi = offer, edi = club, eax = r0.eax || 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    m.w32(u32(E - 4), s);
    const tail = () => {
      ebx = person;
      return u32(C(R, E - 0x34, rg(), 0x00808080, m.u32(u32(E - 4)), esi, edi, why, out, ebx));
    };
    const N = () => m.u8(u32(E + 4));
    const incN = () => m.w8(u32(E + 4), m.u8(u32(E + 4)) + 1);
    if (offer !== 0) {
      eax = lo(eax, m.u8(u32(offer + 0x18)));
      m.w8(u32(E + 4), eax & 0xff);
      eax = u32(C(R, E - 0x24, rg(), 0x00722520, null, m.u32(u32(E + 4))));
      if ((eax & 0xff) === 0) return tail();                                 // untested
    }
    ebx = person;
    if (ebx !== 0) {                                                         // untested
      eax = m.u32(ebx);
      eax = u32(V(R, E - 0x20, rg(), ebx, 0x9c));
      eax = u32(C(R, E - 0x24, rg(), 0x00722520, null, eax));
      if ((eax & 0xff) === 0) return tail();
    }
    // the same-club flag for a person (no offer): the person's vf 0x98 is
    // the club's manager record, or its 00722d10 is
    const sameClub = () => {
      eax = m.u32(ebx);
      eax = u32(V(R, E - 0x20, rg(), ebx, 0x98));
      const v = eax;
      eax = u32(C(R, E - 0x20, rg(), 0x0074d2e0, edi));
      if (v === eax) { m.w8(u32(E + 8), 1); return; }
      eax = u32(C(R, E - 0x20, rg(), 0x0074d2e0, edi));
      const w = eax;
      eax = u32(C(R, E - 0x20, rg(), 0x00722d10, person));
      if (eax === w) m.w8(u32(E + 8), 1);
    };
    // the limit check: the club's 0074d2e0's 00755de0 (counter), less one
    // with the flag, plus n above the rule's byte +5
    const over = (counter, code) => {
      const rule = m.u32(u32(E - 0xc));
      eax = u32(C(R, E - 0x24, rg(), 0x0074d2e0, edi));
      eax = u32(C(R, E - 0x24, rg(), 0x00755de0, eax, counter));
      if (m.u8(u32(E + 8)) !== 0) eax = u32(eax - 1);
      const lim = i8(m.u8(u32(rule + 5)));
      if (!(i16(eax) + i8(N()) > lim)) return false;
      if (out !== 0) { m.w8(out, code); m.w32(u32(out + 4), u32(lim)); }
      eax = why;
      if (why !== 0) m.w16(why, 0x29);
      return true;
    };
    eax = u32(C(R, E - 0x24, rg(), 0x00807a30, m.u32(u32(E - 4)), m.u32(u32(edi + 0x30))));
    ebp = eax;
    m.w32(u32(E - 0xc), ebp);
    if (ebp !== 0) {
      // untested to 0080838c: the kind-3 rule
      m.w8(u32(E + 4), 0);
      m.w8(u32(E + 8), 0);
      let go = false;
      if (offer === 0) {
        if (ebx !== 0) {
          eax = u32(C(R, E - 0x20, rg(), 0x0074d2f0, edi));
          eax = u32(C(R, E - 0x24, rg(), 0x00722860, ebx, eax));
          if ((eax & 0xff) === 0) m.w8(u32(E + 4), 1);
        }
        sameClub();
        go = i8(N()) > 0;
      } else if (edi === m.u32(u32(offer + 8))) {
        ebx = m.u32(u32(offer + 4));
        eax = u32(C(R, E - 0x20, rg(), 0x0074d2f0, edi));
        eax = u32(C(R, E - 0x24, rg(), 0x00722860, ebx, eax));
        if ((eax & 0xff) === 0) { m.w8(u32(E + 4), 1); go = true; }
      } else {
        let bl = 0;
        m.w8(u32(E - 8), 0);
        eax = m.u32(esi);
        eax = u32(V(R, E - 0x20, rg(), esi, 0x38));
        if (i8(eax) > 0) {
          do {
            eax = u32(V(R, E - 0x24, rg(), esi, 0x3c, m.u32(u32(E - 8))));
            ebp = eax;
            eax = u32(C(R, E - 0x20, rg(), 0x0074d2f0, edi));
            eax = u32(C(R, E - 0x24, rg(), 0x00722860, m.u32(ebp), eax));
            if ((eax & 0xff) === 0) incN();
            bl = (bl + 1) & 0xff;
            m.w8(u32(E - 8), bl);
            eax = u32(V(R, E - 0x20, rg(), esi, 0x38));
          } while (i8(bl) < i8(eax));
          ebp = m.u32(u32(E - 0xc));
          go = i8(N()) > 0;
        }
      }
      if (go && over(0x00729570, 0x12)) return lo(eax, 1);
      ebx = person;
    }
    // 00808390: the kind-4 rule
    eax = u32(C(R, E - 0x24, rg(), 0x00807ae0, m.u32(u32(E - 4)), m.u32(u32(edi + 0x30))));
    ebp = eax;
    m.w32(u32(E - 0xc), ebp);
    if (ebp === 0) return tail();
    // untested from here to 008084ce
    m.w8(u32(E + 4), 0);
    m.w8(u32(E + 8), 0);
    const has = p => {
      eax = u32(C(R, E - 0x2c, rg(), 0x00723610, p, edi, 1, 1));
      return (eax & 0xff) !== 0;
    };
    let go = false;
    if (offer === 0) {
      if (ebx !== 0 && has(ebx)) m.w8(u32(E + 4), 1);
      sameClub();
      go = i8(N()) > 0;
    } else if (edi === m.u32(u32(offer + 8))) {
      if (!has(m.u32(u32(offer + 4)))) return tail();
      m.w8(u32(E + 4), 1);
      go = true;
    } else {
      let bl = 0;
      m.w8(u32(E - 8), 0);
      eax = m.u32(esi);
      eax = u32(V(R, E - 0x20, rg(), esi, 0x38));
      if (!(i8(eax) > 0)) return tail();
      do {
        eax = u32(V(R, E - 0x24, rg(), esi, 0x3c, m.u32(u32(E - 8))));
        if (has(m.u32(eax))) incN();
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 8), bl);
        eax = u32(V(R, E - 0x20, rg(), esi, 0x38));
      } while (i8(bl) < i8(eax));
      ebx = person;
      go = i8(N()) > 0;
    }
    if (go && over(0x007296c0, 0x15)) return lo(eax, 1);
    return tail();
  });

  // 00809670 (thiscall on the squad-rules object; offer, club, why, out;
  // ret 0x10): ebx, ebp, esi, edi saved at E-4 .. E-0x10. The offer's +8 is
  // the club and its vf 0x2c is 1 or 2: 00807f90 (club, why, out) set
  // returns al; vf 0x2c not 4: 008081e0 (offer, club, why, out, 0) set
  // returns; vf 0x2c 3: 00808560 (+8, club, +4, why, out) set returns;
  // else al 0.
  def(0x00809670, 4, 'u32', (R, s, offer, club, why, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club); why = u32(why); out = u32(out);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let ebx = club, ebp = out, esi = offer, edi = s;
    let eax = R.regs && R.regs.eax != null ? u32(R.regs.eax) : 0;
    const rg = () => ({ ebx, ebp, esi, edi, eax });
    // vf 0x2c; the vtable goes to eax only for the first call (else edx)
    const st = viaEax => {
      if (viaEax) eax = m.u32(esi);
      eax = u32(V(R, E - 0x14, rg(), esi, 0x2c));
      return eax & 0xff;
    };
    if (club === m.u32(u32(offer + 8))) {                                    // untested
      let k = st(true);
      if (k !== 1) k = st(false);
      if (k === 1 || k === 2) {
        eax = out;                       // 0080969d: mov eax, [esp+0x1c]
        eax = u32(C(R, E - 0x20, rg(), 0x00807f90, edi, club, why, out));
        if ((eax & 0xff) !== 0) return eax;
      }
    }
    if (st(false) !== 4) {
      eax = out;                         // 008096ba: mov eax, [esp+0x1c]
      eax = u32(C(R, E - 0x28, rg(), 0x008081e0, edi, offer, club, why, out, 0));
      if ((eax & 0xff) !== 0) return eax;                                    // untested
    }
    if (st(false) === 3) {                                                   // untested
      eax = m.u32(u32(offer + 4));       // 008096de
      eax = u32(C(R, E - 0x28, rg(), 0x00808560, edi, m.u32(u32(offer + 8)), club, m.u32(u32(offer + 4)), why, out));
      if ((eax & 0xff) !== 0) return eax;
    }
    return lo(eax, 0);
  });

  // ---- 006c63a0 ---------------------------------------------------------------
  // (thiscall on the registry value; offer, club, short *why, int *out;
  // ret 0x10). Frame: SEH at E-0xc .. E-4 (handler 00a6d8a8, state 0), this
  // at E-0x20, the registry value of key 00d0d313 at E-0x1c (later the
  // buffer of 006c4d60's date), a date at E-0x14 (vtable 00ab53bc, day word
  // E-0x10, year word E-0xe); ebx, ebp, esi, edi saved at E-0x24 .. E-0x30.
  //  - the club is the offer's +8 and has a manager record with a +0xd0
  //    object (else to L6553): n = the offer's vf 0x34, the object's vf 0x44
  //    (into the first argument slot); 0067b570 of the registry value of key
  //    00d0d310 (the offer's +4's 0074d2e0, the offer's +4, 0):
  //      found, 00755950 (0) clear, its byte +0x25 1 and its +0xc below n:
  //        005e3dc0 on the key-00d0d313 value (record, n - +0xc, 3, -1),
  //        the object's vf 0x78 (n - +0xc) and vf 0x38 (the same);
  //      else the offer's vf 0x2c is 5, 00755950 (0) clear and the saved
  //        vf 0x44 value v below n: 005e3dc0 (record, v > 0 ? n - v : n, 3,
  //        -1); the object's vf 0x30 w; w below n: vf 0x38 (n - w);
  //  - L6553: the offer's vf 0x2c is 5: 006c01b0 (offer, club, why, out);
  //    al set: returns it;
  //  - 006c4d60 (buffer, offer) into the date; not the null date (today's
  //    words 00d54f9c / 00d54f9e): al 0;
  //  - the club is the offer's +8, 0074ecf0 (1) set and 006bff70 (offer)
  //    clear: why = 3, al 1;
  //  - 006c3780 (offer, club, out) clear: why = 0x29, al 1;
  //  - 006c3ba0 (offer, club) clear: why = 0x24, al 2;
  //  - 006c02f0 (club) non-null: its 00809670 (offer, club, why, out); al
  //    set: returns it; else al 0.
  def(0x006c63a0, 4, 'u32', (R, s, offer, club, why, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); offer = u32(offer); club = u32(club); why = u32(why); out = u32(out);
    const done = seh(R, E, 0x00a6d8a8);
    try {
      saveReg(R, u32(E - 0x24), 'ebx');
      saveReg(R, u32(E - 0x28), 'ebp');
      saveReg(R, u32(E - 0x2c), 'esi');
      saveReg(R, u32(E - 0x30), 'edi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, edi = s, eax = 0;
      const rg = () => ({ ebx, ebp, esi, edi, eax });
      m.w32(u32(E - 0x20), edi);
      m.w32(u32(E - 0x14), DATE_VT);
      m.w16(u32(E - 0xe), 0x76c);
      m.w16(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      eax = m.u8(KEY_A);
      eax = u32(C(R, E - 0x38, rg(), 0x009824d0, null, m.u8(KEY_A)));
      ebx = eax;
      eax = u32(C(R, E - 0x3c, rg(), 0x009824d0, null, m.u8(KEY_B)));
      ebp = offer; esi = club;
      m.w32(u32(E - 0x1c), eax);
      eax = m.u32(u32(ebp + 8));
      const mgr = () => (eax = u32(C(R, E - 0x34, rg(), 0x0074d2e0, esi)));
      let toL6553 = esi !== eax || esi === 0;
      if (!toL6553) { mgr(); if (eax === 0) toL6553 = true; }
      if (!toL6553) { mgr(); if (m.u32(u32(eax + 0xd0)) === 0) toL6553 = true; }
      if (!toL6553) {
        eax = u32(V(R, E - 0x34, rg(), ebp, 0x34));
        edi = eax;
        mgr();
        let o = m.u32(u32(eax + 0xd0));
        eax = m.u32(o);
        eax = u32(V(R, E - 0x34, rg(), o, 0x44));
        m.w32(u32(E + 4), eax);
        const p4 = m.u32(u32(ebp + 4));
        eax = u32(C(R, E - 0x3c, rg(), 0x0074d2e0, m.u32(u32(ebp + 8))));
        eax = u32(C(R, E - 0x40, rg(), 0x0067b570, ebx, eax, p4, 0));
        ebx = eax;
        const r755 = () => {
          eax = u32(C(R, E - 0x38, rg(), 0x0074d2e0, esi));
          eax = u32(C(R, E - 0x38, rg(), 0x00755950, eax, 0));
          return (eax & 0xff) !== 0;
        };
        // the record call shared by both arms: 005e3dc0 on the key-00d0d313
        // value (record, a, 3, -1)
        const rec = a => {
          eax = u32(C(R, E - 0x40, rg(), 0x0074d2e0, esi));
          eax = u32(C(R, E - 0x44, rg(), 0x005e3dc0, m.u32(u32(E - 0x1c)), eax, u32(a), 3, 0xffffffff));
        };
        const obj = () => { mgr(); o = m.u32(u32(eax + 0xd0)); eax = m.u32(o); return o; };
        let first = false;
        if (ebx !== 0 && !r755() && m.u8(u32(ebx + 0x25)) === 1) {
          ebx = m.u32(u32(ebx + 0xc));
          if ((ebx | 0) < (edi | 0)) first = true;
        }
        if (first) {
          edi = u32(edi - ebx);
          rec(edi);
          eax = u32(V(R, E - 0x38, rg(), obj(), 0x78, edi));
          eax = u32(V(R, E - 0x38, rg(), obj(), 0x38, edi));
        } else {
          eax = m.u32(ebp);
          eax = u32(V(R, E - 0x34, rg(), ebp, 0x2c));
          if ((eax & 0xff) === 5 && !r755()) {
            const v = m.u32(u32(E + 4));
            if ((v | 0) < (edi | 0)) {
              eax = (v | 0) > 0 ? u32(edi - v) : edi;
              rec(eax);
              eax = u32(V(R, E - 0x34, rg(), obj(), 0x30));
              ebx = eax;
              if ((ebx | 0) < (edi | 0)) {
                edi = u32(edi - ebx);
                eax = u32(V(R, E - 0x38, rg(), obj(), 0x38, edi));
              }
            }
          }
        }
        edi = m.u32(u32(E - 0x20));
      }
      // 006c6553
      eax = m.u32(ebp);
      eax = u32(V(R, E - 0x34, rg(), ebp, 0x2c));
      ebx = why;
      if ((eax & 0xff) === 5) {
        eax = out;
        eax = u32(C(R, E - 0x44, rg(), 0x006c01b0, edi, ebp, esi, ebx, out));
        if ((eax & 0xff) !== 0) return eax;
      }
      // 006c657a
      // (its return address: a byte of the message 006d7270 builds later)
      m.w32(u32(E - 0x3c), 0x006c6587);
      eax = u32(C(R, E - 0x3c, rg(), 0x006c4d60, edi, u32(E - 0x1c), ebp));
      const cx = m.u16(u32(eax + 6)), ax = m.u16(u32(eax + 4));
      m.w16(u32(E - 0xe), cx);
      m.w16(u32(E - 0x10), ax);
      eax = lo16(eax, ax);
      if (cx !== m.u16(TODAY + 2) || ax !== m.u16(TODAY)) return lo(eax, 0);
      const mark = (w, al) => {
        if (ebx !== 0) m.w16(ebx, w);
        return lo(eax, al);
      };
      if (esi === m.u32(u32(ebp + 8))) {
        eax = u32(C(R, E - 0x38, rg(), 0x0074ecf0, esi, 1));
        if ((eax & 0xff) !== 0) {
          eax = u32(C(R, E - 0x38, rg(), 0x006bff70, edi, ebp));
          if ((eax & 0xff) === 0) return mark(3, 1);
        }
      }
      // 006c65f1
      eax = u32(C(R, E - 0x40, rg(), 0x006c3780, edi, ebp, esi, out));
      if ((eax & 0xff) === 0) return mark(0x29, 1);
      eax = u32(C(R, E - 0x3c, rg(), 0x006c3ba0, edi, ebp, esi));
      if ((eax & 0xff) === 0) return mark(0x24, 2);
      eax = u32(C(R, E - 0x38, rg(), 0x006c02f0, edi, esi));
      if (eax === 0) return lo(eax, 0);
      eax = u32(C(R, E - 0x44, rg(), 0x00809670, eax, ebp, esi, ebx, out));
      if ((eax & 0xff) !== 0) return eax;
      return lo(eax, 0);
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayTof = api;
})(this);
