// W2-SLV: 00678810, the value SHORTLIST_MAN puts on a person (the first
// call of the shortlist rebuild 0069de10, and 538 more under it on save
// 222), ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md,
// W2-SLV).
//
//   00678810  a person's value (thiscall on the person; a kind byte and
//             another person; ret 8)
//   small callees: 00752b60, 0074fe00, 007b5390, 007b4920.
//
// Conventions as in game-day-slr.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). eax is followed in all 32 bits. x87 runs
// at 53-bit precision (JS doubles); _ftol (00a40030) is inline (toward
// zero, the low dword); constants are read from .rdata by address. Branches
// the recorded calls do not take are marked "untested".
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

  // the branches taken (labels; read by src/test/game-day-slv.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return u32(t);
    return Number(BigInt.asUintN(32, BigInt(t)));
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  const known = v => v !== undefined && v !== null;

  // 0074fe00 (thiscall on a club c): how many of the entries of its list
  // +0x5c (count word +0x64) have a 00722050 (through the entry's virtual
  // base); ax = the count, the high half eax's (the last 00722050's, or the
  // caller's when the list is empty). ebx, ebp, esi saved at E-4..E-0xc,
  // edi at E-0x10 when the list is not empty.
  def(0x0074fe00, 0, 'u32', (R, c) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    const bx = m.u16(u32(c + 0x64));
    let ebp = 0, esi = 0, eax = eaxIn(R);
    if (i16(bx) > 0) {
      saveReg(R, u32(E - 0x10), 'edi');
      const edi = u32(c + 0x5c);
      const ebx = known(r0.ebx) ? lo16(r0.ebx, bx) : undefined;
      for (;;) {
        const it = u32(V(R, E - 0x18, { ebx, ebp, esi, edi }, edi, 0x24, esi));
        const vb = u32(m.u32(u32(m.u32(u32(it + 4)) + 4)) + it + 4);
        eax = u32(C(R, E - 0x14, { ebx, ebp, esi, edi }, 0x00722050, vb));
        if (eax !== 0) ebp = u32(ebp + 1);
        else h('fe00:none');
        esi = u32(esi + 1);
        if (!(i16(esi) < i16(bx))) break;
      }
    } else {
      h('fe00:empty');                                    // untested
    }
    return lo16(eax, ebp);
  });

  // 00752b60 (thiscall on a club c; a flag byte; ret 4): over the entries
  // of its list +0x58 (count byte +0x60): the sum of their words +0x64
  // when the flag is set, else of their 0074fe00. The sum is the dword at
  // E-8 (ax its low word; the high half eax's), the index the byte at E-4
  // (the whole dword there goes to the list's vf 0x24, 3 bytes left from
  // before). ebx at E-0xc, edi E-0x10, esi E-0x14.
  def(0x00752b60, 1, 'u32', (R, c, flag) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'edi');
    let eax = lo(eaxIn(R), m.u8(u32(c + 0x60)));
    let bl = 0;
    m.w32(u32(E - 8), 0);
    m.w8(u32(E - 4), bl);
    if (i8(eax) > 0) {
      saveReg(R, u32(E - 0x14), 'esi');
      const esi = u32(c + 0x58);
      const ebx = () => (known(r0.ebx) ? lo(r0.ebx, bl) : undefined);
      for (;;) {
        eax = u32(V(R, E - 0x1c, { ebx: ebx(), esi, edi: c }, esi, 0x24, m.u32(u32(E - 4))));
        if ((m.u8(u32(E + 4)) & 0xff) !== 0) {
          h('2b60:words');
          m.w16(u32(E - 8), m.u16(u32(E - 8)) + m.u16(u32(eax + 0x64)));
        } else {
          h('2b60:with');
          eax = u32(C(R, E - 0x18, { ebx: ebx(), esi, edi: c }, 0x0074fe00, eax));
          m.w32(u32(E - 8), u32(m.u32(u32(E - 8)) + eax));
        }
        eax = lo(eax, m.u8(u32(c + 0x60)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
        if (!(i8(bl) < i8(eax))) break;
      }
    } else {
      h('2b60:empty');                                    // untested
    }
    return lo16(eax, m.u16(u32(E - 8)));
  });

  // 007b5390 (thiscall on o; a person; ret 4): o's vf 0x114 x; 0 gives
  // al = 0xff; else 007c3e50 on x (the person, 0): 0 gives al = 0xff, else
  // al = the byte +6 of what it found (the high bits the pointer's).
  def(0x007b5390, 1, 'u32', (R, o, p) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const x = u32(V(R, E - 4, {}, o, 0x114));
    if (x === 0) { h('5390:none'); return u32(x | 0xff); }      // untested
    const y = u32(C(R, E - 0xc, {}, 0x007c3e50, x, u32(p), 0));
    if (y === 0) { h('5390:not-found'); return u32(y | 0xff); }
    h('5390:found');
    return lo(y, m.u8(u32(y + 6)));
  });

  // 007b4920 (thiscall on o; a key byte k (dword), word pointers below,
  // at, above; ret 0x10): the three words cleared; o's vf 0xcc(k, 0,
  // &count) with the count byte written into the argument slot E+0xc; for
  // each index i < count: vf 0xcc(i, &w, 0) (the index byte at E+0x10, the
  // whole dword passed) and the word w (at E-0xc) added to below / at /
  // above as i is below, equal to or above the byte k (signed). al = 0
  // when the first vf 0xcc fails, else 1. ebp/esi/edi saved at
  // E-0x10..E-0x18, ebx at E-0x1c.
  def(0x007b4920, 4, 'u32', (R, o, k, p1, p2, p3) => {
    const m = R.m, E = R.sp;
    o = u32(o); p1 = u32(p1); p2 = u32(p2); p3 = u32(p3);
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    saveReg(R, u32(E - 0x18), 'edi');
    if (p1 !== 0) m.w16(p1, 0);
    if (p2 !== 0) m.w16(p2, 0);
    if (p3 !== 0) m.w16(p3, 0);
    else h('4920:no-above');
    const r0 = R.regs || {};
    const rg0 = { ebp: p2, esi: o, edi: p3 };
    let eax = u32(V(R, E - 0x28, rg0, o, 0xcc, m.u32(u32(E + 4)), 0, u32(E + 0xc)));
    if ((eax & 0xff) === 0) { h('4920:fail'); return eax; }     // untested
    eax = lo(eax, m.u8(u32(E + 0xc)));
    saveReg(R, u32(E - 0x1c), 'ebx');
    let bl = 0;
    m.w8(u32(E + 0x10), bl);
    if (i8(eax) > 0) {
      h('4920:loop');
      const ebx = () => (known(r0.ebx) ? lo(r0.ebx, bl) : undefined);
      for (;;) {
        eax = u32(V(R, E - 0x2c, { ebx: ebx(), ebp: p2, esi: o, edi: p3 }, o, 0xcc,
          m.u32(u32(E + 0x10)), u32(E - 0xc), 0));
        if ((eax & 0xff) !== 0) {
          const kb = m.u8(u32(E + 4));
          eax = lo(eax, kb);
          if (i8(bl) < i8(kb)) {
            eax = p1;
            if (p1 !== 0) { h('4920:below'); m.w16(p1, m.u16(p1) + m.u16(u32(E - 0xc))); }
            else h('4920:below-none');                     // untested
          } else if (bl === kb) {
            if (p2 !== 0) { h('4920:at'); m.w16(p2, m.u16(p2) + m.u16(u32(E - 0xc))); }
            else h('4920:at-none');                       // untested
          } else if (p3 !== 0) {                          // untested
            h('4920:above');
            eax = lo16(eax, m.u16(u32(E - 0xc)));
            m.w16(p3, m.u16(p3) + m.u16(u32(E - 0xc)));
          } else h('4920:above-none');
        } else h('4920:item-fail');                       // untested
        eax = lo(eax, m.u8(u32(E + 0xc)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E + 0x10), bl);
        if (!(i8(bl) < i8(eax))) break;
      }
    } else h('4920:empty');                               // untested
    return lo(eax, 1);
  });

  // 007b5c00 (a competition's vf 0xcc; key, record, out; ret 0xc): with no
  // entries (byte +0x78 is 0) al = 0 (the rest eax's); else a tail call of
  // the vf 0x18 of the first entry of its list +0x70 (vf 0x24(0)) with the
  // same arguments.
  def(0x007b5c00, 3, 'u32', (R, c, a1, a2, a3) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    if (m.u8(u32(c + 0x78)) === 0) { h('5c00:none'); return lo(eaxIn(R), 0); }  // untested
    const it = u32(V(R, E - 8, {}, u32(c + 0x70), 0x24, 0));
    return u32(V(R, E, {}, it, 0x18, a1, a2, a3));
  });

  // 00810750 (a stage's vf 0x18; key byte, record, out; ret 0xc): out
  // (when given) = the byte +0x14 of +0x1c plus 1 (n + 1); no record: al = 1;
  // a key below 0 or above n: al = 0; else the entry of the list (+0x1c)+0xc
  // at n-1 (key 0 or 1) or n-key (vf 0x24), and the record gets its word
  // +0x28, the vf 8 of its +0x1c (or -1) at +4, bytes 1, 0 at +8, +9; al = 1.
  // edi saved at E-4, esi at E-8.
  def(0x00810750, 3, 'u32', (R, c, key, rec, out) => {
    const m = R.m, E = R.sp;
    c = u32(c); rec = u32(rec); out = u32(out);
    let eax = out;
    if (out !== 0) m.w8(out, m.u8(u32(m.u32(u32(c + 0x1c)) + 0x14)) + 1);
    else h('0750:no-out');
    saveReg(R, u32(E - 4), 'edi');
    if (rec === 0) { h('0750:no-rec'); return lo(eax, 1); }
    const dl = i8(key);
    const n = m.u8(u32(m.u32(u32(c + 0x1c)) + 0x14));
    if (dl < 0 || dl > i8(n)) { h('0750:out-of-range'); return lo(eax, 0); }   // untested
    const lst = u32(m.u32(u32(c + 0x1c)) + 0xc);
    saveReg(R, u32(E - 8), 'esi');
    const ix = dl < 2 ? (n - 1) & 0xff : (n - dl) & 0xff;
    h(dl < 2 ? '0750:last' : '0750:from-end');
    // (the calls' return addresses stay on the dead stack: 00806a10's record
    // in 00808c50 has a byte of the first)
    m.w32(u32(E - 0x10), dl < 2 ? 0x0081079a : 0x008107a4);
    const it = u32(V(R, E - 0x10, { edi: rec }, lst, 0x24, ix));
    const o = m.u32(u32(it + 0x1c));
    if (o !== 0) { m.w32(u32(E - 0xc), 0x008107b2); eax = u32(V(R, E - 0xc, { edi: rec, esi: it }, o, 8)); }
    else { h('0750:no-1c'); eax = 0xffffffff; }                             // untested
    m.w32(u32(rec + 4), eax);
    m.w16(rec, m.u16(u32(it + 0x28)));
    m.w8(u32(rec + 8), 1);
    m.w8(u32(rec + 9), 0);
    return lo(eax, 1);
  });

  // 00678810 (thiscall on a person p; a kind byte; another person q (or
  // 0); ret 8): the value. ebp saved at E-4, the frame A = ((E-4) & ~7) -
  // 0x1c, ebx/esi/edi at A-4..A-0xc; the locals at L = A-0xc + n: the
  // club's byte (00754400) +0xf, the value +0x10, +0x14, the word +0x48
  // +0x18, the counts (007b4920) +0x1c/+0x20 (also a scratch double +0x20).
  def(0x00678810, 2, 'u32', (R, p, kind, q) => {
    const m = R.m, E = R.sp;
    p = u32(p); q = u32(q);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebp');
    const ebp = u32(E - 4);
    const A = u32(((E - 4) & ~7) - 0x1c);
    saveReg(R, u32(A - 4), 'ebx');
    saveReg(R, u32(A - 8), 'esi');
    saveReg(R, u32(A - 0xc), 'edi');
    const L = u32(A - 0xc);
    const edi = p;
    let ebx = r0.ebx, esi = r0.esi;
    const rg = () => ({ ebx, esi, edi, ebp });
    const call = (sp, addr, ecx, ...a) => u32(C(R, sp, rg(), addr, ecx, ...a));
    const vcall = (sp, obj, slot, ...a) => u32(V(R, sp, rg(), obj, slot, ...a));
    const d = n => m.u32(u32(L + n)) | 0;
    const wd = (n, v) => m.w32(u32(L + n), v);
    const fild = n => d(n);

    // the club's byte (00754400; 0 when there is no club)
    if (call(L - 4, 0x0074d2e0, edi) !== 0) {
      h('8810:club');
      const c = call(L - 4, 0x0074d2e0, edi);
      const al = u32(C(R, L - 4, Object.assign(rg(), { eax: c }), 0x00754400, c));
      m.w8(u32(L + 0xf), al);
    } else {
      h('8810:no-club');                                  // untested
      m.w8(u32(L + 0xf), 0);
    }
    ebx = u32(i16(m.u16(u32(edi + 0x48))));
    esi = m.u32(u32(edi + 0x88));
    wd(0x18, ebx);
    wd(0x10, ebx);
    {
      const c = call(L - 4, 0x0074d2e0, edi);
      const x = ftol((m.u32(u32(c + 0xa8)) | 0) * f64(m, 0x00bfd950) - f64(m, 0x00bfd948));
      wd(0x14, x);
      if ((x | 0) < (ebx | 0)) { h('8810:rep-low'); wd(0x14, ebx); }
      else if ((x | 0) > 0x2710) { h('8810:rep-high'); wd(0x14, 0x2710); }
    }
    // the second club's rating, scaled by the word +0x48 (floors 0.75 /
    // 0.625 / 0.5 by the word and whether there is the +0x88 object)
    if (call(L - 4, 0x0074d2f0, edi) !== 0) {
      h('8810:d2f0');
      const c = call(L - 4, 0x0074d2f0, edi);
      wd(0x10, i8(m.u8(u32(c + 0xa7))));
      const ax = i16(m.u16(u32(edi + 0x48)));
      let st = fild(0x10) * f64(m, 0x00bfd940);
      let fl;
      if (ax > 0x1a5e && esi !== 0) fl = 0x00ab6d28;
      else if (ax > 0x1a5e) fl = 0x00beaea8;
      else if (ax > 0x1482 && esi !== 0) fl = 0x00beaea8;
      else fl = 0x00ab5ec8;
      h('8810:floor-' + fl.toString(16));
      if (st < f64(m, fl)) st = f64(m, fl);
      wd(0x10, ftol(fild(0x18) * st));
    } else h('8810:no-d2f0');
    // the +0x88 object's count by the slot (007b5390, 007b4920)
    if (esi !== 0) {
      if ((vcall(L - 8, esi, 0x1c, 1) & 0xff) !== 0 && m.u8(0x00d54fb0) !== 0) {
        h('8810:slot');
        const bl = call(L - 8, 0x007b5390, esi, edi) & 0xff;
        ebx = lo(ebx, bl);
        m.w32(u32(L - 4), 0);
        m.w8(u32(L + 0x18), bl);
        call(L - 0x14, 0x007b4920, esi, m.u32(u32(L + 0x18)), u32(L + 0x1c), u32(L + 0x20), 0);
        const ax = i16(u32(m.u32(u32(L + 0x1c)) + m.u32(u32(L + 0x20))));
        let f;
        if (bl === 0xff) f = 0xfa;
        else if (ax < 4) f = 0x258;
        else if (ax < 7) f = 0x226;
        else if (ax < 0xa) f = 0x1f4;
        else f = ax >= 0xf ? 0x12c : 0x190;
        h('8810:slot-' + f.toString(16));
        ebx = u32(Math.imul(i16(m.u16(u32(esi + 0x60))), f));
        if (d(0x10) > (ebx | 0)) { h('8810:slot-max'); ebx = u32(d(0x10)); }
      } else h('8810:no-slot');
    } else h('8810:no-88');
    {
      const v10 = d(0x10), v14 = d(0x14);
      let eax = (v10 + v14 + Math.imul(v10, 4) + Math.imul(ebx | 0, 2)) | 0;
      eax = (eax << 1) | 0;
      esi = u32((eax + (eax < 0 ? 0xf : 0)) >> 4);
      const c = call(L - 4, 0x0074d2e0, edi);
      if (m.u8(u32(c + 0xa3)) !== 1) { h('8810:half'); esi = u32(((esi | 0) - ((esi | 0) < 0 ? -1 : 0)) >> 1); }
      if ((esi | 0) < 0xbb8) esi = u32(Math.imul(esi, 5));
      else { h('8810:over3000'); esi = u32(Math.imul(esi, 4) + 0xbb8); }
      wd(0x10, esi);
      if ((esi | 0) < 0x1388) { h('8810:min5000'); esi = 0x1388; wd(0x10, esi); }
    }
    const half = () => u32(((esi | 0) - ((esi | 0) < 0 ? -1 : 0)) >> 1);
    const set10 = v => { esi = u32(v); wd(0x10, esi); };
    // the squad's size (00752b60) and the +0x30 object
    const size = () => {
      m.w32(u32(L - 4), 1);
      const c = call(L - 8, 0x0074d2e0, edi);
      return call(L - 8, 0x00752b60, c, 1);
    };
    const has30 = () => {
      const o = m.u32(u32(edi + 0x30));
      return o !== 0 && (vcall(L - 8, o, 0x1c, 1) & 0xff) !== 0;
    };
    let toK = true;     // on to the club's byte (00678b68), else straight on to the kind (00678c64)
    const k = m.u8(u32(L + 0xf));
    if (i16(size()) < 0x10 && has30()) {
      h('8810:small'); set10(half()); toK = false;
    } else if (i16(size()) < 0x14 && has30()) {
      toK = false;
      if (k === 0x63) h('8810:mid-63');
      else if (k === 0xfe) { h('8810:mid-fe'); set10(half()); }
      else if (k !== 0xff) h('8810:mid-other');
      else { h('8810:mid-ff'); set10(ftol(fild(0x10) * f64(m, 0x00bee8f8))); }
    } else if (has30()) {
      h('8810:age');
      let eax = m.u32(u32(edi + 0x34));
      if (eax === 0) eax = m.u32(u32(edi + 0x30));
      m.w16(u32(L + 0x20), m.u16(u32(eax + 0x60)));
      m.w32(u32(L - 4), 1);
      const c = call(L - 8, 0x0074d2e0, edi);
      const ax = call(L - 8, 0x00752b60, c, 1);
      const edx = i16(m.u16(u32(L + 0x20)));
      wd(0x20, edx);
      ebx = lo16(ebx, ax);
      const al = ftol(edx * f64(m, 0x00bfcdd0) + f64(m, 0x00bea598));
      const bl = i8((ax & 0xff) - (al & 0xff));
      ebx = lo(ebx, bl);
      if (bl < 0) {
        h('8810:age-short');
        wd(0x14, bl > -20 ? bl : -20);
        set10(ftol((d(0x14) * f64(m, 0x00be8af8) + f64(m, 0x00ab62b8)) * d(0x10)));
      }
    } else {
      h('8810:no-30');
      const f = m.u8(0x00d54fc8) !== 0 ? 0x00adb5f8 : 0x00adc648;
      set10(ftol(fild(0x10) * f64(m, f)));
    }
    // max(st, t) for "test ah,0x41; je" and min(st, t) for "test ah,5; jnp"
    // (the integer t stored as a double at L+0x20 first)
    const tmax = (st, add) => { esi = u32(esi + add); wd(0x20, esi); const t = d(0x20); w64(m, u32(L + 0x20), t); return st > t ? st : t; };
    const tmin = (st, add) => { esi = u32(esi + add); wd(0x20, esi); const t = d(0x20); w64(m, u32(L + 0x20), t); return st < t ? st : t; };
    if (toK && k !== 0x63) {
      const x = u32(i8(k) + 2);
      let st;
      if (x === 4) { h('8810:k2'); st = tmax(fild(0x10) * f64(m, 0x00beddb8), 0xfa); }
      else if (x === 3) { h('8810:k1'); st = tmax(fild(0x10) * f64(m, 0x00bfd938), 0x7d); }
      else if (x === 1) { h('8810:k-1'); st = tmin(fild(0x10) * f64(m, 0x00bfd930), -500); }
      else if (x === 0) { h('8810:k-2'); st = tmin(fild(0x10) * f64(m, 0x00bfd928), -1000); }
      else { h('8810:k0'); st = tmax(fild(0x10), 0x7d); }
      set10(ftol(st));
    } else if (toK) h('8810:k63');
    // by the kind
    {
      const kd = i8(u32(kind) & 0xff);
      // min(a, t) floored at 100 (00678caf ..)
      const floor100 = (a, add) => {
        esi = u32(esi + add); wd(0x20, esi);
        const t = d(0x20); w64(m, u32(L + 0x20), t);
        const mm = a < t ? a : t;
        const H = f64(m, 0x00adb7d0);
        return H > mm ? H : mm;
      };
      let st = null;
      if (kd === 1) { h('8810:kind1'); st = tmax(fild(0x10) * f64(m, 0x00adc648), 0x1f4); }
      else if (kd === 3) { h('8810:kind3'); st = floor100(fild(0x10) * f64(m, 0x00afbe08), -500); }
      else if (kd === 4) { h('8810:kind4'); st = floor100(fild(0x10) * f64(m, 0x00ab6d28), -1000); }
      else if (kd === 5) { h('8810:kind5'); st = floor100(fild(0x10) * f64(m, 0x00af0f60), -1500); }
      else if (kd === 6) { h('8810:kind6'); st = floor100(fild(0x10) * f64(m, 0x00bee848), -2000); }
      else h('8810:kind-other');
      if (st !== null) set10(ftol(st));
    }
    // the other person's (or the person's own manager's) vf 0x164
    {
      let o = 0;
      if (q !== 0) { h('8810:q'); o = q; }
      else {
        m.w32(u32(L - 4), 1);
        if (call(L - 8, 0x0074f5b0, edi, 1) !== 0) {
          h('8810:f5b0');
          m.w32(u32(L - 4), 1);
          o = call(L - 8, 0x0074f5b0, edi, 1);
        } else h('8810:no-f5b0');
      }
      if (o !== 0) {
        const vb = u32(m.u32(u32(m.u32(u32(o + 4)) + 4)) + o + 4);
        const al = vcall(L - 4, vb, 0x164);
        wd(0x20, i8(al) - 0x14);
        set10(ftol((d(0x20) * f64(m, 0x00beda90) + f64(m, 0x00ab62b8)) * d(0x10)));
      }
    }
    if ((esi | 0) < 1) { h('8810:min1'); wd(0x10, 1); }
    else if ((esi | 0) > 0x9c40) { h('8810:max40000'); wd(0x10, 0x9c40); }
    return ftol(d(0x10) * f64(m, u32(edi + 0x28)));
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySlv = api;
})(this);
