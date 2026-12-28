// W2-CDUE: CONTRACT_MANAGER's handler of a dated entry that is due now,
// 005ddfb0 (called by the slot-4 body 005df060, game-day-con.js), and the
// small functions under it (docs/game-day.md, W2-CDUE section), ported
// from cm0304.exe 4.1.5 by its disassembly.
//
//   005ddfb0  the due entry: the person's contract and its offers list
//   00522dc0  destructor of the 0x68-byte local object (764e20's)
//   005d8fe0  a short date as one number (the entry's key, +0x64 check)
//   005db770  destructor of a pointer list (vtable bedbfc)
//   005dc030  destructor of a pointer list (vtable bedcf0)
//   007628c0  days to a date, negated (0xfa without one)
//   00762880  days or years to a date (0xfa without one, 0 in 1900)
//   00719d10  an offer's state +0x24 is one of 2, 3, 4, 0xf, 0x10, 0x14
//   0078fdd0  an item's object +4 has vf 0x1c equal to 1 or 2
//   00763660  a person's flag bits +0x28 / +0x2c
//   004c9b50  a pointer list's set-or-append at a byte index
//
// Conventions as in game-day-con.js / game-day-item.js: a port is fn(R,
// ecx, ...stack arguments); E is its entry esp; callees are entered at the
// original's esp for the call (`at` / `vat` of game-rules-base.js) with the
// callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. eax is
// followed in all 32 bits. x87 arithmetic is done in doubles (control
// word 0x027f: 53-bit precision, so each operation rounds as JS does);
// _ftol (00a40030) is inlined (toward zero, low dword). Branches the days
// of save 222 do not take are ported from the disassembly and marked
// "untested".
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
  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of an object: p + 4 + [[p+4]+4]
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
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return u32(t);
    return Number(BigInt.asUintN(32, BigInt(t)));
  }

  const DATE = 0x00d54f98, DAY = 0x00d54f9c, YEAR = 0x00d54f9e, TICK = 0x00d54fa0;
  const PEOPLE = 0x00d54efc;
  const KEY_OBJ = 0x00d0d309, KEY_REG = 0x00d0d312, KEY_SCOUT = 0x00d0d314;
  const TEB = 0x0efe0000;
  const FREE = 0x00a3ff52;

  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it (as
  // game-day-con.js)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 00522dc0 (thiscall on the 0x68-byte local object): its destructor.
  // ebx saved at E-4, esi at E-8. vtable afbcbc, the inner object +0x58
  // (vtable afbc8c, buffer +0x5c freed when set, bytes +0x60 / +0x64
  // cleared, vtable ae78f8), then vtable afbb7c and the two short dates
  // +0x14 / +0x1c back to the date vtable ab53bc. eax = 0xab53bc.
  def(0x00522dc0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const rg = { ebx: 0, esi: s };
    m.w32(s, 0x00afbcbc);
    let a = m.u32(u32(s + 0x5c));
    m.w32(u32(s + 0x58), 0x00afbc8c);
    if (a !== 0) {
      C(R, E - 0x10, rg, FREE, null, a);
      m.w32(u32(s + 0x5c), 0);
    }
    a = m.u32(u32(s + 0x5c));
    m.w8(u32(s + 0x60), 0);
    m.w8(u32(s + 0x64), 0);
    m.w32(u32(s + 0x58), 0x00ae78f8);
    if (a !== 0) {                                        // untested (cleared just above)
      C(R, E - 0x10, rg, FREE, null, a);
      m.w32(u32(s + 0x5c), 0);
    }
    m.w8(u32(s + 0x60), 0);
    m.w32(s, 0x00afbb7c);
    m.w32(u32(s + 0x1c), 0x00ab53bc);
    m.w32(u32(s + 0x14), 0x00ab53bc);
    return 0x00ab53bc;
  });

  // 005d8fe0 (thiscall; a short date p; ret 4): the date as one number:
  // ((day + 2 * t) * 3000 + year) as 32 bits, where t (a 16-bit value) is
  // 0 for tick 0, else ((tick-1) / 4 + 6) * 100 + ((tick-1) % 4) * 15
  // (signed, toward zero). esi saved at E-4.
  def(0x005d8fe0, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    p = u32(p);
    const tk = m.u8(u32(p + 8));
    let t = 0;
    if (tk !== 0) {
      const c = i8(tk) - 1;
      t = ((c / 4) | 0) + 6;
      t = Math.imul(t, 100) + Math.imul(c % 4, 15);
    }
    const d = i16(m.u16(u32(p + 4)));
    const y = m.u16(u32(p + 6));
    return u32(Math.imul(d + 2 * i16(t), 0xbb8) + y);
  });

  // 005db770 / 005dc030 (thiscall on a pointer list {vtable, data +4,
  // count +8 (byte), size +0xc (byte)}): the destructor (two vtables, the
  // buffer freed when set, the bytes cleared). ebx saved at E-4, esi at
  // E-8. eax: 0 after a free, else the buffer pointer (0).
  function listDtor(vt1, vt2) {
    return (R, s) => {
      const m = R.m, E = R.sp;
      s = u32(s);
      saveReg(R, u32(E - 4), 'ebx');
      saveReg(R, u32(E - 8), 'esi');
      const rg = { ebx: 0, esi: s };
      let a = m.u32(u32(s + 4));
      m.w32(s, vt1);
      if (a !== 0) {
        a = u32(C(R, E - 0xc, rg, FREE, null, a));
        m.w32(u32(s + 4), 0);
      }
      let eax = m.u32(u32(s + 4));
      m.w8(u32(s + 8), 0);
      m.w8(u32(s + 0xc), 0);
      m.w32(s, vt2);
      if (eax !== 0) {                                    // untested (cleared just above)
        eax = u32(C(R, E - 0xc, rg, FREE, null, eax));
        m.w32(u32(s + 4), 0);
      }
      m.w8(u32(s + 8), 0);
      return eax;
    };
  }
  def(0x005db770, 0, 'u32', listDtor(0x00bedbfc, 0x00aca3cc));
  def(0x005dc030, 0, 'u32', listDtor(0x00bedcf0, 0x00bedadc));

  // 007628c0 (thiscall on a person's contract dates; a date; ret 4): 0
  // date: ax = 0xfa (the rest of eax is the date, 0); else
  // -00975ee0(this + 0x14, date) (the date pushed at E-4, the callee
  // entered at E-8).
  def(0x007628c0, 1, 'u32', (R, s, d) => {
    if (u32(d) === 0) return 0xfa;                        // untested
    return u32(-(C(R, R.sp - 8, {}, 0x00975ee0, u32(s + 0x14), u32(d)) | 0));
  });

  // 00762880 (thiscall; a date, years (byte); ret 8): 0 date: ax = 0xfa;
  // the year +0x22 of this is 1900: ax = 0 (the rest of eax is the date);
  // else years set: 00975770(this + 0x1c, date), else 00975ee0(this +
  // 0x1c, date) (the date pushed at E-4, the callee entered at E-8).
  def(0x00762880, 2, 'u32', (R, s, d, yrs) => {
    const m = R.m, E = R.sp;
    d = u32(d); s = u32(s);
    if (d === 0) return 0xfa;                             // untested
    if (m.u16(u32(s + 0x22)) === 0x76c) return lo16(d, 0);
    if ((yrs & 0xff) !== 0) return u32(C(R, E - 8, {}, 0x00975770, u32(s + 0x1c), d));     // untested
    return u32(C(R, E - 8, {}, 0x00975ee0, u32(s + 0x1c), d));
  });

  // 00719d10 (thiscall on an offer): al = 1 when its state +0x24 is 2, 3,
  // 0x14, 0xf, 0x10 or 4, else 0; the rest of eax is the caller's.
  def(0x00719d10, 0, 'u32', (R, s) => {
    const v = R.m.u8(u32(s + 0x24));
    return lo(eaxIn(R), [2, 3, 0x14, 0xf, 0x10, 4].includes(v) ? 1 : 0);
  });

  // 0078fdd0 (thiscall on an item): eax = 1 when its object +4 is set and
  // that object's vf 0x1c gives al 1 or 2, else 0. esi saved at E-4.
  def(0x0078fdd0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    s = u32(s);
    const o = m.u32(u32(s + 4));
    if (o === 0) return 0;                                // untested
    const r = u32(V(R, E - 8, { esi: s, eax: m.u32(o) }, o, 0x1c));
    if ((r & 0xff) === 1) return 1;
    const al = u32(V(R, E - 8, { esi: s, eax: r }, m.u32(u32(s + 4)), 0x1c)) & 0xff;
    return al === 2 ? 1 : 0;
  });

  // 00763660 (thiscall on a person): al = 1 when (+0x28 & 0x80222a0) |
  // (+0x2c & 0xf900) is not 0; else eax = 0.
  def(0x00763660, 0, 'u32', (R, s) => {
    const m = R.m;
    const v = u32((m.u32(u32(s + 0x28)) & 0x080222a0) | (m.u32(u32(s + 0x2c)) & 0xf900));
    return v !== 0 ? lo(v, 1) : 0;
  });

  // 00531a90 (TRANSFER_OFFER vf 0x34; p; ret 4): eax = (+4 == p).
  def(0x00531a90, 1, 'u32', (R, s, p) => (R.m.u32(u32(s + 4)) === u32(p) ? 1 : 0));

  // 00715190 (FULL_TRANSFER_OFFER vf 0x34; p; ret 4): al = 1 when +4 is p
  // or one of the +0x54 list's entries (count byte +0x5c, vf 0x1c(i))
  // points at p, else 0. ebp saved at E-4, edi at E-8 (ebx, esi at E-0xc,
  // E-0x10 on the walk); the loop byte is kept in the argument slot E+4.
  def(0x00715190, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp;
    s = u32(s); p = u32(p);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'edi');
    let eax = eaxIn(R);
    if (p === m.u32(u32(s + 4))) return lo(eax, 1);
    saveReg(R, u32(E - 0xc), 'ebx');                      // untested from here on
    saveReg(R, u32(E - 0x10), 'esi');
    eax = lo(eax, m.u8(u32(s + 0x5c)));
    let bl = 0;
    m.w8(u32(E + 4), 0);
    while (i8(bl) < i8(m.u8(u32(s + 0x5c)))) {
      eax = u32(V(R, E - 0x18, { ebp: p, edi: s, ebx: bl, esi: u32(s + 0x54) }, u32(s + 0x54), 0x1c, m.u32(u32(E + 4))));
      if (m.u32(eax) === p) return lo(eax, 1);
      eax = lo(eax, m.u8(u32(s + 0x5c)));
      bl = (bl + 1) & 0xff;
      m.w8(u32(E + 4), bl);
    }
    return lo(eax, 0);
  });

  // 00518360 (a list of 12-byte entries {data +4, count byte +8}; i (byte);
  // ret 4): eax = &data[i] for 0 <= i < count, else 0.
  def(0x00518360, 1, 'u32', (R, s, i) => {
    const m = R.m;
    const k = i8(i);
    if (k < 0 || k >= i8(m.u8(u32(s + 8)))) return 0;     // untested
    return u32(m.u32(u32(s + 4)) + 12 * k);
  });

  // 007e4a60 / 007e4ab0 (offer kinds' vf 0x2c): al = 3 / 6 (the rest of
  // eax is the caller's), as 007e4a50 (game-day-item.js) gives 2.
  def(0x007e4a60, 0, 'u32', R => lo(eaxIn(R), 3));
  def(0x007e4ab0, 0, 'u32', R => lo(eaxIn(R), 6));

  // 00531a70 (TRANSFER_OFFER vf 0x30; pflag, all; ret 8): *pflag = 0 when
  // pflag is set; eax = +0x14 (the fee).
  def(0x00531a70, 2, 'u32', (R, s, pf) => {
    if (u32(pf) !== 0) R.m.w8(u32(pf), 0);
    return R.m.u32(u32(s + 0x14));
  });

  // 00713c60 (FULL_TRANSFER_OFFER vf 0x30; pflag, all (byte); ret 8): eax
  // = the fee +0x14, plus +0x84 when +0x80 > 0 and it is > 0; with `all`
  // also +0x60 (byte +0x64 > 0), +0x68 (+0x6c), +0x74 * +0x70 (+0x74 > 0),
  // +0x78 (+0x7c), +0x94 (> 0). pflag set: *pflag = 1 when any of +0x60,
  // +0x68, +0x70, +0x78, +0x94 (dwords) or +0x88 (byte) is > 0 or +0x91
  // is set, else 0 (ebx, esi saved at E-4, E-8).
  def(0x00713c60, 2, 'u32', (R, s, pf, all) => {
    const m = R.m, E = R.sp;
    s = u32(s); pf = u32(pf);
    const d = o => m.u32(u32(s + o)) | 0;
    const b = o => i8(m.u8(u32(s + o)));
    let eax = d(0x14);
    if (b(0x80) > 0 && d(0x84) > 0) eax = (eax + d(0x84)) | 0;
    if ((all & 0xff) !== 0) {
      if (b(0x64) > 0) eax = (eax + d(0x60)) | 0;
      if (b(0x6c) > 0) eax = (eax + d(0x68)) | 0;
      if (b(0x74) > 0) eax = (eax + Math.imul(b(0x74), d(0x70))) | 0;
      if (b(0x7c) > 0) eax = (eax + d(0x78)) | 0;
      if (d(0x94) > 0) eax = (eax + d(0x94)) | 0;
    }
    if (pf !== 0) {
      saveReg(R, u32(E - 4), 'ebx');
      saveReg(R, u32(E - 8), 'esi');
      const f = d(0x60) > 0 || d(0x68) > 0 || d(0x70) > 0 || d(0x78) > 0 || b(0x88) > 0 || d(0x94) > 0 ||
        m.u8(u32(s + 0x91)) !== 0;
      m.w8(pf, f ? 1 : 0);
    }
    return u32(eax);
  });

  // 00522ce0 (FULL_CONTRACT vf 0x18): al = byte +0x45 (the rest of eax is
  // the caller's).
  def(0x00522ce0, 0, 'u32', (R, s) => lo(eaxIn(R), R.m.u8(u32(s + 0x45))));

  // 00726890 (thiscall): eax = this - 0x30. 0076db60: the vtordisp thunk
  // of ACTUAL_PLAYER's slot for it (this - [this-4] + 0xcc, then a jump
  // to 00726890), as game-matchday.js writes its others.
  def(0x00726890, 0, 'u32', (R, t) => u32(t - 0x30));
  def(0x0076db60, 0, 'u32', (R, t) => R.call(0x00726890, u32(t - R.m.u32(u32(t - 4)) + 0xcc)));

  // 00613b60 / 00613ba0 / 00613be0 / 00613c20 (thiscall on the scouting
  // registry; a person p; ret 4): p's entry (p+8 an index into the
  // 0x44-byte table at +8, bounded by [[+0x14]]+8): its word +0x18 (b60,
  // ba0) or +8 (be0, c20) above 0x2134 (b60, be0) or below 0x1964 (ba0,
  // c20): al = 1, else 0. eax: the entry's address with that al; 0
  // without p; the index with al 0 when it is out of range or the table
  // is missing.
  function scout(off, lim, above) {
    return (R, s, p) => {
      const m = R.m;
      s = u32(s); p = u32(p);
      if (p === 0) return 0;                              // untested
      const k = m.u32(u32(p + 8));
      if ((k | 0) < 0 || (k | 0) > (m.u32(u32(m.u32(m.u32(u32(s + 0x14))) + 8)) | 0)) return lo(k, 0);   // untested
      const t = m.u32(u32(s + 8));
      if (t === 0) return lo(k, 0);                       // untested
      const e = u32(Math.imul(k, 0x44) + t);
      if (e === 0) return 0;                              // untested
      const w = i16(m.u16(u32(e + off)));
      return lo(e, (above ? w > lim : w < lim) ? 1 : 0);
    };
  }
  def(0x00613b60, 1, 'u32', scout(0x18, 0x2134, true));
  def(0x00613ba0, 1, 'u32', scout(0x18, 0x1964, false));
  def(0x00613be0, 1, 'u32', scout(8, 0x2134, true));
  def(0x00613c20, 1, 'u32', scout(8, 0x1964, false));

  // 004c9b50 (thiscall on a pointer list {vtable, data +4, count +8 (byte),
  // size +0xc (byte)}; v, i (byte), unused; ret 0xc): i below the count:
  // data[i] = v; else the buffer grown in steps of 5 (00401050 on the
  // allocator 00eecc70, the new part zeroed) and v stored at i, the count
  // i + 1. ebx saved at E-4, esi at E-8 (ebp, edi at E-0xc, E-0x10 when
  // it grows). eax: as the original leaves it.
  def(0x004c9b50, 3, 'u32', (R, s, v, i) => {
    const m = R.m, E = R.sp;
    s = u32(s); v = u32(v);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const bl = i8(i);
    if (bl < i8(m.u8(u32(s + 8)))) {
      m.w32(u32(m.u32(u32(s + 4)) + 4 * bl), v);
      return u32(bl);
    }
    let eax = eaxIn(R);                                   // untested from here on
    let al = m.u8(u32(s + 0xc));
    eax = lo(eax, al);
    if (!(bl < i8(al))) {
      let dl = al;
      do { dl = (dl + 5) & 0xff; } while (!(bl < i8(dl)));
      saveReg(R, u32(E - 0xc), 'ebp');
      saveReg(R, u32(E - 0x10), 'edi');
      const n = i8(dl);
      m.w8(u32(s + 0xc), dl);
      const data = u32(C(R, E - 0x1c, { ebx: lo(R.regs && R.regs.ebx || 0, bl), esi: s }, 0x00401050, 0x00eecc70,
        m.u32(u32(s + 4)), u32(4 * n)));
      const k = i8(m.u8(u32(s + 8)));
      m.w32(u32(s + 4), data);
      for (let j = k; j < n; j++) m.w32(u32(data + 4 * j), 0);
      eax = 0;
    }
    eax = m.u32(u32(s + 4));
    m.w32(u32(eax + 4 * bl), v);
    m.w8(u32(s + 8), (bl + 1) & 0xff);
    return eax;
  });

  // 006c98a0 (thiscall on the registry value o; x, L; ret 8): the offers
  // of x's offer list (x's vf 0xfc, walked by +0xc): an index outside
  // o's offer list (+8, count +0x10) is passed over; an offer whose vf
  // 0x88(x) says it is not about x goes to a local list (removed from x's
  // list afterwards by 006c9730); an offer about x that is not (vf 0x2c
  // 7 with +0x54 set) and not 00719d10 is appended to L (L's vf 4) and
  // counted. SEH (handler 00a6cd98); ebx, ebp, esi, edi saved at E-0x20 ..
  // E-0x2c; the count at E-0x1c, the local list at E-0x18 (vtable
  // acee28, data -0x14, count word -0x10). ax = the count (the rest of
  // eax: the local buffer's free or pointer); an index whose offer is
  // missing: ax = 0 at once (untested).
  def(0x006c98a0, 2, 'u32', (R, s, x, L) => {
    const m = R.m, E = R.sp;
    s = u32(s); x = u32(x); L = u32(L);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a6cd98);
    try {
      saveReg(R, u32(E - 0x20), 'ebx');
      saveReg(R, u32(E - 0x24), 'ebp');
      saveReg(R, u32(E - 0x28), 'esi');
      saveReg(R, u32(E - 0x2c), 'edi');
      let ebx = s, ebp = r0.ebp, esi = 0, edi = r0.edi;
      const rg = () => ({ ebx, ebp, esi, edi });
      m.w32(u32(E - 0x1c), 0);
      m.w32(u32(E - 0x18), 0x00acee28);
      m.w32(u32(E - 0x14), 0);
      m.w16(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      let eax = u32(V(R, E - 0x30, rg(), x, 0xfc));
      ebp = eax;
      const endLocal = () => {
        eax = m.u32(u32(E - 0x14));
        m.w32(u32(E - 0x18), 0x00acee28);
        if (eax !== 0) eax = u32(C(R, E - 0x34, rg(), FREE, null, eax));   // untested
      };
      if (ebp !== 0) {
        m.w32(u32(ebp + 0xc), m.u32(u32(ebp + 4)));
        for (;;) {
          const nd = m.u32(u32(ebp + 0xc));
          if (nd === 0) break;
          edi = m.u32(nd);
          m.w32(u32(ebp + 0xc), m.u32(u32(nd + 4)));
          if (edi === 0) break;                           // untested
          const k = m.u32(edi);
          if ((k | 0) <= -1 || (k | 0) >= (m.u32(u32(s + 0x10)) | 0)) continue;   // untested
          esi = u32(V(R, E - 0x34, rg(), u32(s + 8), 0x24, k));
          if (esi === 0) {                                // untested
            endLocal();
            return lo16(eax, 0);
          }
          eax = u32(V(R, E - 0x34, rg(), esi, 0x88, x));
          if ((eax & 0xff) === 0) {                       // untested
            const n = i16(u32(m.u32(u32(E - 0x10)) + 1));
            esi = m.u32(edi);
            const d = u32(C(R, E - 0x38, rg(), 0x00401050, 0x00eecc70, m.u32(u32(E - 0x14)), u32(n * 4)));
            m.w32(u32(E - 0x14), d);
            m.w32(u32(d + 4 * i16(m.u16(u32(E - 0x10)))), esi);
            m.w16(u32(E - 0x10), m.u16(u32(E - 0x10)) + 1);
            continue;
          }
          eax = u32(V(R, E - 0x30, rg(), esi, 0x2c));
          if ((eax & 0xff) === 7 && m.u8(u32(esi + 0x54)) !== 0) continue;   // untested
          eax = u32(C(R, E - 0x30, rg(), 0x00719d10, esi));
          if ((eax & 0xff) !== 0) continue;
          if (L !== 0) V(R, E - 0x34, rg(), L, 4, esi);
          m.w32(u32(E - 0x1c), u32(m.u32(u32(E - 0x1c)) + 1));
        }
      }
      // 006c99dc: the offers not about x removed from x's list
      esi = 0;
      while (i16(esi) < i16(m.u16(u32(E - 0x10)))) {     // untested
        eax = u32(V(R, E - 0x34, rg(), u32(E - 0x18), 0x24, esi));
        m.w32(u32(E + 4), eax);
        C(R, E - 0x34, rg(), 0x006c9730, ebp, u32(E + 4));
        esi = u32(esi + 1);
      }
      endLocal();
      return lo16(eax, m.u16(u32(E - 0x1c)));
    } finally {
      done();
    }
  });

  // 005ddb20 (thiscall on CONTRACT_MANAGER; a contract c; ret 4): is the
  // person of c still in a running offer? SEH (handler 00a62368); ebx,
  // esi saved at E-0x20, E-0x24; a local list at E-0x1c (vtable bedd1c,
  // data -0x18, count word -0x14, size word -0x10) filled by 006c98a0 (on
  // 006c2d60's registry value, for c's virtual base, 007ce5c0). From the
  // last entry down: an offer of kind +0x24 = 1 dated (+0x48 day, +0x4a
  // year) after today: al = 1; none: al = 0. The list freed (vtable
  // af2b94); eax is 0 or 1.
  def(0x005ddb20, 1, 'u32', (R, s, c) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a62368);
    try {
      saveReg(R, u32(E - 0x20), 'ebx');
      saveReg(R, u32(E - 0x24), 'esi');
      let esi = r0.esi;
      const rg = () => ({ ebx: 0, esi });
      const L = u32(E - 0x1c);
      m.w32(u32(E - 0x18), 0);
      m.w16(u32(E - 0x14), 0);
      m.w32(L, 0x00bedd1c);
      m.w16(u32(E - 0x10), 0);
      m.w32(u32(E - 0x28), L);
      m.w32(u32(E - 4), 0);
      let eax = u32(C(R, E - 0x2c, rg(), 0x007ce5c0, vbase(m, c)));
      m.w32(u32(E - 0x2c), eax);
      const o = u32(C(R, E - 0x30, rg(), 0x006c2d60, null));
      eax = u32(C(R, E - 0x30, rg(), 0x006c98a0, o, eax, L));
      esi = u32(m.u32(u32(E - 0x14)) - 1);
      let found = false;
      while (i16(esi) > -1) {
        eax = u32(V(R, E - 0x2c, rg(), L, 0x24, esi));
        if (m.u8(u32(eax + 0x24)) === 1) {
          const y = m.u16(u32(eax + 0x4a)), ty = m.u16(YEAR);
          if (y > ty) { found = true; break; }
          if (y === ty && i16(m.u16(u32(eax + 0x48))) > i16(m.u16(DAY))) { found = true; break; }
        }
        esi = u32(esi - 1);
      }
      eax = m.u32(u32(E - 0x18));
      m.w32(L, 0x00bedd1c);
      if (eax !== 0) {
        C(R, E - 0x2c, rg(), FREE, null, eax);
        eax = 0;
        m.w32(u32(E - 0x18), 0);
      }
      m.w16(u32(E - 0x14), 0);
      m.w16(u32(E - 0x10), 0);
      m.w32(L, 0x00af2b94);
      if (eax !== 0) C(R, E - 0x2c, rg(), FREE, null, eax);   // untested
      return found ? 1 : 0;
    } finally {
      done();
    }
  });

  // 005da7f0 (thiscall on CONTRACT_MANAGER; a contract c, a flag (byte);
  // ret 8): a new dated entry for c's person. SEH (handler 00a62208); ebx,
  // ebp, esi, edi saved at E-0x38 .. E-0x44; a local date D at E-0x24
  // (today + 30, 00995c20), this at E-0x28, the registry value o at
  // E-0x2c, the new entry at E-0x30, the counts E-0x33 (offers), E-0x32
  // (one of kind 5), E-0x31 (one of kind 8). The entry (0x10 bytes,
  // 009740c0: person index from c's virtual base +8, today's date) gets a
  // date by c's offers (x's vf 0xfc list): an offer of kind 8 sets D to
  // today + 15 and ends the walk; otherwise D is the earliest offer date
  // (+0x44) before it. Days to D (00975ee0) and the minutes left today
  // (from the tick) choose how far ahead: 15 days, 30, or a random number
  // of days (00982790 on 00eee510); with the flag a further 5..19 days.
  // c's key +0x64 = the entry's date as one number (005d8fe0); the entry
  // appended to the list +8 (vf 4) and the list sorted (00a4010e with
  // 005d8f60) when it is due today and has 2 or more entries.
  def(0x005da7f0, 2, 'u32', (R, s, c, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a62208);
    try {
      saveReg(R, u32(E - 0x38), 'ebx');
      saveReg(R, u32(E - 0x3c), 'ebp');
      saveReg(R, u32(E - 0x40), 'esi');
      saveReg(R, u32(E - 0x44), 'edi');
      let ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, edi = r0.edi;
      const rg = () => ({ ebx, ebp, esi, edi });
      const D = u32(E - 0x24);
      m.w32(u32(E - 0x28), s);
      let eax = u32(C(R, E - 0x50, rg(), 0x00995c20, DATE, D, 0x1e));
      esi = 0;
      m.w32(u32(E - 4), 0);
      const o = u32(C(R, E - 0x4c, rg(), 0x009824d0, null, m.u8(KEY_REG)));
      m.w32(u32(E - 0x2c), o);
      const tk = m.u8(TICK);
      if (tk === 0) ebx = 0;                              // untested
      else {
        const t = i8(tk) - 1;
        ebx = u32(Math.imul(((t / 4) | 0) + 6, 100) + Math.imul(t % 4, 15));
      }
      m.w8(u32(E - 0x32), 0);
      m.w8(u32(E - 0x31), 0);
      m.w8(u32(E - 0x33), 0);
      eax = u32(C(R, E - 0x4c, rg(), 0x009740c0, null, 0x10));
      if (eax !== 0) {
        m.w16(u32(eax + 0xa), 0x76c);
        m.w16(u32(eax + 8), 0);
        m.w32(u32(eax + 4), 0x00add61c);
        m.w8(u32(eax + 0xc), 0);
        m.w32(u32(E - 0x30), eax);
      } else m.w32(u32(E - 0x30), 0);                     // untested
      const ent = eax;
      m.w32(ent, m.u32(u32(vbase(m, c) + 8)));
      edi = u32(ent + 4);
      m.w16(u32(edi + 6), m.u16(YEAR));
      m.w16(u32(edi + 4), m.u16(DAY));
      m.w8(u32(edi + 8), m.u8(TICK));
      eax = u32(V(R, E - 0x48, rg(), vbase(m, c), 0xfc));
      ebp = eax;
      m.w32(u32(ebp + 0xc), m.u32(u32(ebp + 4)));
      for (;;) {
        const nd = m.u32(u32(ebp + 0xc));
        if (nd === 0) break;
        const q = m.u32(nd);
        m.w32(u32(ebp + 0xc), m.u32(u32(nd + 4)));
        if (q === 0) break;                               // untested
        esi = u32(C(R, E - 0x4c, rg(), 0x006c3330, o, m.u32(q)));
        if (esi === 0) continue;                          // untested
        eax = u32(C(R, E - 0x48, rg(), 0x00719d10, esi));
        if ((eax & 0xff) !== 0) continue;
        m.w8(u32(E - 0x33), m.u8(u32(E - 0x33)) + 1);
        eax = u32(V(R, E - 0x48, rg(), esi, 0x2c));
        if ((eax & 0xff) === 8) {                         // untested
          m.w16(u32(E - 0x20), m.u16(DAY));
          m.w16(u32(E - 0x1e), m.u16(YEAR));
          m.w8(u32(E - 0x1c), m.u8(TICK));
          C(R, E - 0x4c, rg(), 0x00995cc0, D, 0xf);
          m.w8(u32(E - 0x31), 1);
          break;
        }
        const y = m.u16(u32(esi + 0x4a)), dy = m.u16(u32(E - 0x1e));
        if (y < dy || (y === dy && i16(m.u16(u32(esi + 0x48))) < i16(m.u16(u32(E - 0x20))))) {
          C(R, E - 0x4c, rg(), 0x009957d0, D, u32(esi + 0x44));
        }
        eax = u32(V(R, E - 0x48, rg(), esi, 0x2c));
        if ((eax & 0xff) === 5) m.w8(u32(E - 0x32), 1);   // untested
      }
      // 005da9ba
      const days = u32(C(R, E - 0x4c, rg(), 0x00975ee0, D, DATE)) | 0;
      const t = i16(ebx);
      const left = Math.imul(0x14 - i8((t / 100) | 0), 0x3c) - i8(t % 100);
      const rnd = (n, add) => u32(u32(C(R, E - 0x4c, rg(), 0x00982790, 0x00eee510, n)) + add);
      let n;
      if (days < 1 && left < 0x79) n = 0xf;               // untested
      else if ((m.u8(u32(E - 0x32)) !== 0 || m.u8(u32(E - 0x31)) !== 0) && m.u8(u32(E - 0x33)) === 1) n = 0xf;   // untested
      else if (days < 1) n = left < 0x12d ? 0x1e : rnd(0x5a, 0x3c);
      else if (days < 2) n = rnd(0x78, 0x78);             // untested
      else if (days < 4) n = rnd(0x88e, 0x168);           // untested
      else n = rnd(days < 7 ? 0x88e : 0xcd5, 0x447);      // untested
      C(R, E - 0x4c, rg(), 0x00995cc0, edi, n);
      if ((flag & 0xff) !== 0) {                          // untested
        const r = u32(C(R, E - 0x4c, rg(), 0x00982790, 0x00eee510, 0xf));
        const k = i16(i8((r + 5) & 0xff));
        const out = u32(C(R, E - 0x50, rg(), 0x00995c20, edi, u32(E - 0x1c), u32(k)));
        m.w16(u32(edi + 6), m.u16(u32(out + 6)));
        m.w16(u32(edi + 4), m.u16(u32(out + 4)));
        m.w8(u32(edi + 8), m.u8(u32(out + 8)));
      }
      // 005daaca
      esi = m.u32(u32(E - 0x28));
      eax = u32(C(R, E - 0x4c, rg(), 0x005d8fe0, esi, edi));
      edi = m.u32(u32(E - 0x30));
      m.w32(u32(c + 0x64), eax);
      esi = u32(esi + 8);
      eax = u32(V(R, E - 0x4c, rg(), esi, 4, edi));
      eax = lo16(eax, m.u16(u32(edi + 8)));
      if (m.u16(u32(edi + 8)) !== m.u16(DAY)) return eax;
      if (m.u16(u32(edi + 0xa)) !== m.u16(YEAR)) return eax;   // untested
      eax = m.u32(u32(esi + 4));                          // untested from here on
      if (eax === 0) return 0;
      const cnt = m.u32(u32(esi + 8));
      if ((cnt | 0) < 2) return eax;
      return u32(C(R, E - 0x58, rg(), 0x00a4010e, null, eax, cnt, 4, 0x005d8f60));
    } finally {
      done();
    }
  });

  // 005ddfb0 (thiscall on CONTRACT_MANAGER; the due entry e; ret 4). SEH
  // (handler 00a62409); ebx, ebp, esi, edi saved at E-0xe8 .. E-0xf4.
  // Locals (from E): this at -0x88, the registry value o (key 00d0d312)
  // at -0x94, the 0x68-byte object at -0x74 (00764e20), three pointer
  // lists A (-0xcc), B (-0xac) (vtable bedcf0) and C (-0xbc, vtable
  // bedbfc), the bests -0x9c / -0x98 / -0xd8 and their values -0x7c /
  // -0x88 / -0x78, the loop byte -0xe0 and the flag byte -0xe1.
  //   - the person p of e (index [e], -1 for none; the people list at
  //     [00d54efc]); none, or no contract (00722030), or the contract's
  //     key +0x64 not e's date (005d8fe0) or its flag +0x54 clear: the
  //     lists and the object destroyed, done;
  //   - else (key cleared) the person's clubs (00722050 -> -0x80,
  //     00722010 -> -0xd4), 00723c90 / 0074ecf0, the vf 0xdc date's
  //     7628c0 / 762880; 005ddb20 says the contract is still running:
  //     005da7f0(c, 0) (a new date) and done;
  //   - else the contract's offers (the list +0x58, walked by +0x60) are
  //     sorted into A (kept) and B (all but the withdrawn ones), each
  //     offer's state +8 set (2 kept, 3 rejected, 4 accepted), its value
  //     +0x10 from 0068b4b0 / 0069a510 / 0078f8b0;
  //   - A scanned for the best offers by value (00722520 / 00722530
  //     branches, 0068b4b0 / 00697b00 and the x87 weights); the bests
  //     marked 2, the others 3 or 4; for B: C filled (004df600 / 004c9b50,
  //     at most 3 by +0x48), 006c42d0 / 006dba70 per offer, 006db410 for
  //     the bests; then the lists and the object destroyed. eax = 0.
  def(0x005ddfb0, 1, 'u32', (R, s, e) => {
    const m = R.m, E = R.sp;
    s = u32(s); e = u32(e);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a62409);
    try {
      saveReg(R, u32(E - 0xe8), 'ebx');
      saveReg(R, u32(E - 0xec), 'ebp');
      saveReg(R, u32(E - 0xf0), 'esi');
      saveReg(R, u32(E - 0xf4), 'edi');
      let ebx = 0, ebp = r0.ebp, esi = r0.esi, edi = r0.edi;
      const rg = () => ({ ebx, ebp, esi, edi });
      const free = a => C(R, E - 0xfc, rg(), FREE, null, a);
      const A = u32(E - 0xcc), Bl = u32(E - 0xac), Cl = u32(E - 0xbc), OBJ = u32(E - 0x74);
      m.w32(u32(E - 0x88), s);
      m.w32(u32(E - 0x9c), 0);
      m.w32(u32(E - 0x98), 0);
      let eax = u32(C(R, E - 0xfc, rg(), 0x009824d0, null, m.u8(KEY_REG)));
      m.w32(u32(E - 0x94), eax);
      eax = u32(C(R, E - 0x100, rg(), 0x009824d0, null, m.u8(KEY_OBJ)));
      eax = u32(C(R, E - 0xf8, rg(), 0x00764e20, OBJ));
      m.w32(OBJ, 0x00afbcbc);
      m.w32(u32(E - 0x18), 0);
      m.w8(u32(E - 0x14), 0);
      m.w32(u32(E - 0x1c), 0x00afbc8c);
      m.w8(u32(E - 0x10), 0);
      m.w8(u32(E - 0x2f), 0);
      m.w8(u32(E - 0x44), 0);
      m.w8(u32(E - 0x38), 0);
      edi = 0x00bedcf0;
      m.w32(u32(E - 4), 0);
      for (const L of [A, Bl]) {
        m.w32(u32(L + 4), 0);
        m.w8(u32(L + 8), 0);
        m.w32(L, 0x00bedcf0);
        m.w8(u32(L + 0xc), 0);
      }
      esi = 0x00bedbfc;
      m.w8(u32(E - 0xe1), 0);
      m.w32(u32(Cl + 4), 0);
      m.w8(u32(Cl + 8), 0);
      m.w32(Cl, 0x00bedbfc);
      m.w8(u32(Cl + 0xc), 0);
      ebp = e;
      m.w8(u32(E - 4), 3);

      // the inlined destructors of C, B and A (005db770, 005dc030 twice)
      // as the early exit writes them, then the object's (00522dc0)
      const dropLists = () => {
        let d = m.u32(u32(Cl + 4));
        m.w32(Cl, 0x00bedbfc);
        if (d !== 0) { free(d); d = 0; m.w32(u32(Cl + 4), 0); }  // untested
        m.w8(u32(Cl + 8), 0);
        m.w8(u32(Cl + 0xc), 0);
        m.w32(Cl, 0x00aca3cc);
        if (d !== 0) { free(d); m.w32(u32(Cl + 4), 0); }         // untested
        for (const L of [Bl, A]) {
          let a = m.u32(u32(L + 4));
          m.w8(u32((L === Bl ? Cl : Bl) + 8), 0);
          m.w32(L, 0x00bedcf0);
          if (a !== 0) { free(a); a = 0; m.w32(u32(L + 4), 0); } // untested
          edi = 0x00bedadc;
          m.w8(u32(L + 8), 0);
          m.w8(u32(L + 0xc), 0);
          m.w32(L, 0x00bedadc);
          if (a !== 0) { free(a); m.w32(u32(L + 4), 0); }        // untested
        }
        m.w8(u32(A + 8), 0);
        return u32(C(R, E - 0xf8, rg(), 0x00522dc0, OBJ));
      };
      // 005de289: the lists and the object by their destructors
      const dtors = () => {
        C(R, E - 0xf8, rg(), 0x005db770, Cl);
        C(R, E - 0xf8, rg(), 0x005dc030, Bl);
        C(R, E - 0xf8, rg(), 0x005dc030, A);
        return u32(C(R, E - 0xf8, rg(), 0x00522dc0, OBJ));
      };

      // the person of e
      const idx = m.u32(e);
      let p = 0;
      if (idx === 0xffffffff) return dropLists();          // untested
      {
        const S = m.u32(PEOPLE);
        if ((idx | 0) < (m.u32(u32(S + 0x14)) | 0)) p = u32(V(R, E - 0xfc, rg(), u32(S + 0xc), 0x24, idx));   // untested (the people list +0xc)
        else {
          const L = m.u32(S);
          if ((idx | 0) < (m.u32(u32(L + 8)) | 0)) p = u32(V(R, E - 0xfc, rg(), L, 0x24, idx));
          else p = 0;                                     // untested
        }
        edi = p;
        m.w32(u32(E - 0x84), p);
        if (p === 0) { edi = 0x00bedcf0; return dropLists(); }  // untested
      }

      // 005de1c5: the contract
      const c = u32(C(R, E - 0xf8, rg(), 0x00722030, p));
      esi = c;
      m.w32(u32(E - 0xdc), c);
      if (c === 0) return dtors();                        // untested
      ebp = u32(e + 4);
      m.w32(u32(E - 0xf8), ebp);
      ebp = s;
      eax = u32(C(R, E - 0xfc, rg(), 0x005d8fe0, s, u32(e + 4)));
      if (eax !== m.u32(u32(c + 0x64))) return dtors();  // untested
      m.w32(u32(c + 0x64), 0);
      if (m.u8(u32(c + 0x54)) === 0) return dtors();     // untested
      eax = u32(C(R, E - 0xf8, rg(), 0x00722050, p));
      m.w32(u32(E - 0x80), eax);
      eax = u32(C(R, E - 0xf8, rg(), 0x00722010, p));
      m.w32(u32(E - 0xd4), eax);
      eax = u32(C(R, E - 0xf8, rg(), 0x00723c90, vbase(m, c)));
      if (eax !== 0) {
        m.w32(u32(E - 0xf8), 1);
        eax = u32(C(R, E - 0xfc, rg(), 0x00723c90, vbase(m, c)));
        eax = u32(C(R, E - 0xfc, rg(), 0x0074ecf0, eax, 1));
      }
      eax = u32(V(R, E - 0xf8, rg(), vbase(m, c), 0xdc));
      edi = eax;
      if (edi !== 0) {
        C(R, E - 0xfc, rg(), 0x007628c0, edi, DATE);
        C(R, E - 0x100, rg(), 0x00762880, edi, DATE, 0);
      }
      eax = u32(C(R, E - 0xfc, rg(), 0x005ddb20, s, c));
      if ((eax & 0xff) !== 0) {
        C(R, E - 0x100, rg(), 0x005da7f0, s, c, 0);   // untested (005ddb20 false on every call)
        return dtors();
      }

      // 005de2b5: the offers (the list +0x58, walked by +0x60)
      m.w32(u32(c + 0x60), m.u32(u32(c + 0x58)));
      const o = m.u32(u32(E - 0x94));
      for (;;) {
        const cc = m.u32(u32(E - 0xdc));
        const nd = m.u32(u32(cc + 0x60));
        ebp = 0;
        if (nd === 0) break;
        esi = m.u32(nd);
        m.w32(u32(cc + 0x60), m.u32(u32(nd + 4)));
        if (esi === 0) break;                             // untested
        const it = esi;
        if (m.u32(u32(it + 4)) === 0) continue;          // untested
        C(R, E - 0xfc, rg(), 0x00755950, m.u32(u32(m.u32(u32(it + 4)) + 8)), 1);
        edi = u32(it + 0x14);
        ebx = u32(it + 0x18);
        m.w32(u32(it + 0x14), 0);
        m.w32(u32(it + 0x18), 0);
        m.w32(u32(it + 0x1c), 0);
        ebp = o;
        const k = m.u32(u32(it + 0xc));
        if ((k | 0) > -1) {
          eax = u32(C(R, E - 0xfc, rg(), 0x006c3330, o, k));
          if (eax !== 0) {
            eax = u32(C(R, E - 0xfc, rg(), 0x006c3330, o, m.u32(u32(it + 0xc))));
            eax = u32(C(R, E - 0xf8, rg(), 0x00719d10, eax));
            if ((eax & 0xff) !== 0) continue;
          }
        }
        if (m.u8(u32(it + 8)) === 5) continue;
        C(R, E - 0xfc, rg(), 0x004cbf10, Bl, it);
        eax = u32(C(R, E - 0xf8, rg(), 0x0078fdd0, it));
        if ((eax & 0xff) !== 0) {
          const cl = m.u32(u32(E - 0x80));
          let x;
          if (cl !== 0) {
            const a = m.u32(u32(it + 4));
            eax = u32(C(R, E - 0x10c, rg(), 0x0068b4b0, cl, m.u32(u32(a + 8)), 1, m.u8(u32(a + 0x25)), ebx, edi));   // untested (0078fdd0 false in this loop)
            m.w32(u32(E - 0xd8), eax);
            x = eax | 0;
          } else x = f64(m, 0x00bede50);                  // untested
          m.w32(u32(it + 0x10), 0);
          if (x < f64(m, 0x00b11a08)) { m.w8(u32(it + 8), 3); continue; }
          C(R, E - 0xfc, rg(), 0x004cbf10, A, it);
          continue;
        }
        if (m.u8(u32(it + 8)) === 2) {   // untested
          C(R, E - 0xfc, rg(), 0x004cbf10, A, it);
          continue;
        }
        // 005de3a8
        let q = 0;
        ebx = 0xffffffff;
        const k2 = m.u32(u32(it + 0xc));
        eax = k2;
        if (k2 !== 0xffffffff) {
          q = u32(C(R, E - 0xfc, rg(), 0x006c3330, o, k2));
          eax = q;
          edi = q;
          if (q !== 0) ebx = eax = u32(V(R, E - 0x100, rg(), q, 0x30, 0, 0));
        } else edi = 0;                                   // untested
        ebp = 1;
        if (q !== 0) {
          eax = lo(eax, m.u8(u32(q + 0x4c)));
          if ((eax & 0xff) === 0) eax = lo(eax, m.u8(u32(q + 0x4d)));
          if (m.u8(u32(q + 0x4c)) !== 0 || (eax & 0xff) === 0) ebp = 3;
        }
        // eax at the call: the object's vtable (mov eax, [ecx])
        eax = u32(V(R, E - 0xf8, Object.assign(rg(), { eax: m.u32(m.u32(u32(it + 4))) }), m.u32(u32(it + 4)), 0x18));
        edi = m.u32(u32(E - 0xdc));
        C(R, E - 0x10c, rg(), 0x0069a510, OBJ, edi, m.u32(u32(m.u32(u32(it + 4)) + 8)), ebp, ebx, eax);
        if (m.u32(u32(it + 0x10)) === 0xff676981) {
          eax = u32(C(R, E - 0x10c, rg(), 0x0078f8b0, OBJ, edi, m.u32(u32(it + 4)), ebx, u32(it + 0x1c), 0));
          m.w32(u32(it + 0x10), eax);
        }
        // 005de435
        let accepted = false;
        {
          const a = m.u32(u32(it + 4));
          if (a !== 0 && m.u32(u32(a + 8)) !== 0) {
            eax = u32(C(R, E - 0xf8, rg(), 0x00753030, m.u32(u32(a + 8))));
            if (eax !== 0) {
              eax = u32(C(R, E - 0xf8, rg(), 0x00753030, m.u32(u32(m.u32(u32(it + 4)) + 8))));
              eax = u32(V(R, E - 0xf8, rg(), vbase(m, eax), 0x140));
              if ((eax & 0xff) !== 0) accepted = true;
            }
          }
        }
        let flag = true;                                  // to 005de485 (else 005de48a)
        if (accepted) m.w8(u32(it + 8), 4);   // untested (accepted)
        else {
          // 005de564
          const v = m.u32(u32(it + 0x10));
          m.w32(u32(E - 0xd8), v);
          const t = -((m.u32(u32(E - 0x64)) | 0) * f64(m, 0x00ab5ec8));
          if (!(t <= (v | 0)) && (v | 0) < -200) {   // untested (taken: 005de485)
            m.w8(u32(it + 8), 3);
            flag = false;
          }
        }
        if (flag) m.w8(u32(E - 0xe1), 1);
        // 005de48a: the club's own interest in the person
        edi = m.u32(u32(E - 0x80));
        let rejected = false;
        if (edi !== 0) {
          const vb = vbase(m, edi);
          const g = () => u32(C(R, E - 0xf8, rg(), 0x00723c90, vb));
          if (g() !== 0 && m.u32(u32(g() + 0x1c)) !== 0) {
            const a = m.u32(u32(it + 4));
            if (a !== 0) {
              ebx = m.u32(u32(a + 8));
              if (ebx !== 0 && ebx === m.u32(u32(g() + 0x1c))) {   // untested
                ebx = m.u32(vb);
                eax = g();
                m.w32(u32(E - 0xf8), eax);
                eax = u32(V(R, E - 0xfc, rg(), vb, 0xe4, eax));
                if (eax !== 0) {
                  eax = g();
                  eax = u32(V(R, E - 0xfc, rg(), vb, 0xe4, eax));
                  eax = u32(C(R, E - 0xf8, rg(), 0x00763660, eax));
                  if ((eax & 0xff) !== 0) rejected = true;
                }
              }
            }
          }
        }
        if (rejected) {   // untested
          m.w8(u32(it + 8), 3);
          m.w8(u32(E - 0xe1), 0);
          continue;
        }
        if (m.u8(u32(E - 0xe1)) !== 0) C(R, E - 0xfc, rg(), 0x004cbf10, A, it);
      }

      // 005de5bb: the best offers in A
      const cntA = () => i8(m.u8(u32(A + 8)));
      m.w32(u32(E - 0x7c), ebp);
      m.w32(u32(E - 0x88), ebp);
      m.w32(u32(E - 0x78), 0xffffff38);
      m.w32(u32(E - 0xd8), ebp);
      m.w8(u32(E - 0xe0), 0);
      let toAc4 = true;
      if (cntA() > 0) {
        ebp = m.u32(u32(E - 0xd4));
        for (;;) {
          esi = u32(V(R, E - 0xfc, rg(), A, 0x24, m.u32(u32(E - 0xe0))));
          const st = m.u8(u32(esi + 8));
          if (st === 2) { m.w32(u32(E - 0x9c), esi); break; }   // untested
          if (st !== 3) {
            const vf18 = (sp, e0) => u32(V(R, sp, Object.assign(rg(), { eax: e0 }), m.u32(u32(esi + 4)), 0x18));
            const pf18 = () => u32(V(R, E - 0xf8, rg(), m.u32(u32(m.u32(u32(esi + 4)) + 8)), 0x18));
            eax = vf18(E - 0xf8, m.u32(m.u32(u32(esi + 4))));
            eax = u32(C(R, E - 0xfc, rg(), 0x00722520, null, eax));
            edi = m.u32(u32(E - 0x80));
            let skipBest = false;
            if ((eax & 0xff) !== 0 && edi !== 0) {
              // 005de62e
              const a = m.u32(u32(esi + 4));
              const b25 = m.u8(u32(a + 0x25));
              m.w32(u32(E - 0xf8), u32(esi + 0x14));
              m.w32(u32(E - 0xfc), u32(esi + 0x18));
              m.w32(u32(E - 0x100), b25);
              eax = u32(C(R, E - 0x104, rg(), 0x0078fdd0, esi));
              eax = u32(C(R, E - 0x10c, rg(), 0x0068b4b0, edi, m.u32(u32(m.u32(u32(esi + 4)) + 8)), eax, b25,
                u32(esi + 0x18), u32(esi + 0x14)));
              m.w32(u32(E - 0xd4), eax);
              const y = eax | 0;
              wf64(m, u32(E - 0xd4), y);
              eax = u32(C(R, E - 0xf8, rg(), 0x0078fdd0, esi));
              if ((eax & 0xff) !== 0) {
                const y2 = y <= f64(m, 0x00ab5ee0) ? y + y : y * f64(m, 0x00ab5ec8);   // untested (0078fdd0 false here: 005de71d)
                wf64(m, u32(E - 0xd4), y2);
                eax = u32(V(R, E - 0xf8, rg(), vbase(m, edi), 0xdc));
                if (eax !== 0) {
                  eax = u32(V(R, E - 0xf8, rg(), vbase(m, edi), 0xdc));
                  const n = m.u32(u32(eax + 0x10)) | 0;
                  edi = ftol(n * (y2 - f64(m, 0x00b11a08)) * f64(m, 0x00bede48));
                } else {
                  const K = f64(m, 0x00adb7d0);
                  const z = y2 <= K ? K : y2;
                  edi = ftol((y2 - f64(m, 0x00b11a08)) * z * f64(m, 0x00bede48));
                }
              } else {
                // 005de71d
                const h = ((m.u32(u32(m.u32(u32(esi + 4)) + 0x10)) | 0) / 2) | 0;
                m.w32(u32(E - 0xdc), u32(h));
                const lo40 = f64(m, 0x00bede40), hi38 = f64(m, 0x00bede38);
                const w = y < lo40 ? lo40 : (y <= hi38 ? y : hi38);
                const r = u32(ftol(w) + 0x2710);
                m.w32(u32(E - 0xd4), r);
                edi = ftol(((r | 0) * f64(m, 0x00bede48) - f64(m, 0x00ab62b8)) * h);
                edi = u32(edi + m.u32(u32(esi + 0x10)));
              }
            } else {
              // 005de78f   // untested (the 00722530 branch, to 005dea5c)
              eax = vf18(E - 0xf8, eax);
              eax = u32(C(R, E - 0xfc, rg(), 0x00722530, null, eax));
              if ((eax & 0xff) !== 0 && ebp !== 0) {
                const vb = vbase(m, ebp);
                m.w8(u32(E - 0x90), 0xff);
                m.w8(u32(E - 0x8c), 0xff);
                eax = u32(V(R, E - 0xf8, rg(), vb, 0x98));
                if (eax !== 0) {
                  ebx = u32(C(R, E - 0xfc, rg(), 0x009824d0, null, m.u8(KEY_SCOUT)));
                  edi = u32(V(R, E - 0xf8, rg(), vb, 0x98));
                  if (edi !== 0) {
                    if ((C(R, E - 0xfc, rg(), 0x00613be0, ebx, edi) & 0xff) !== 0) m.w8(u32(E - 0x90), 1);
                    else m.w8(u32(E - 0x90), (C(R, E - 0xfc, rg(), 0x00613c20, ebx, edi) & 0xff) !== 0 ? 0 : 0xff);
                    if ((C(R, E - 0xfc, rg(), 0x00613b60, ebx, edi) & 0xff) !== 0) m.w8(u32(E - 0x8c), 1);
                    else m.w8(u32(E - 0x8c), (C(R, E - 0xfc, rg(), 0x00613ba0, ebx, edi) & 0xff) !== 0 ? 0 : 0xff);
                  } else {
                    m.w8(u32(E - 0x90), 0xff);
                    m.w8(u32(E - 0x8c), 0xff);
                  }
                }
                // 005de856
                edi = 0x2710;
                eax = pf18();
                if ((eax & 0xff) !== 0) {
                  m.w32(u32(E - 0xf8), u32(esi + 0x14));
                  m.w32(u32(E - 0xfc), u32(esi + 0x18));
                  m.w32(u32(E - 0x100), m.u32(u32(E - 0x8c)));
                  m.w32(u32(E - 0x104), m.u32(u32(E - 0x90)));
                  eax = vf18(E - 0x108, m.u32(m.u32(u32(esi + 4))));
                  edi = u32(C(R, E - 0x110, rg(), 0x00697b00, ebp, m.u32(u32(m.u32(u32(esi + 4)) + 8)), eax,
                    m.u32(u32(E - 0x90)), m.u32(u32(E - 0x8c)), u32(esi + 0x18), u32(esi + 0x14)));
                }
                // 005de895
                eax = u32(V(R, E - 0xf8, rg(), vb, 0x90));
                if (eax !== 0) {
                  ebx = m.u32(vb);
                  eax = u32(V(R, E - 0xf8, rg(), vb, 0x90));
                  eax = u32(V(R, E - 0xfc, rg(), vb, 0xe4, eax));
                  if (eax !== 0) {
                    eax = u32(V(R, E - 0xf8, rg(), vb, 0x90));
                    eax = u32(V(R, E - 0xfc, rg(), vb, 0xe4, eax));
                    const cn = m.u32(u32(eax + 0x10)) | 0;
                    const dn = m.u32(u32(m.u32(u32(esi + 4)) + 0x10)) | 0;
                    m.w32(u32(E - 0xdc), u32(dn));
                    m.w32(u32(E - 0xd4), u32(cn));
                    let q = null;
                    if (!(cn * f64(m, 0x00ab6d30) > dn) && cn >= 0x3e8) q = dn / cn;
                    else if (dn >= ((cn * 2) | 0)) {
                      const dd = cn < 1 ? 1 : cn;
                      m.w32(u32(E - 0xd4), u32(dd));
                      q = dn / dd;
                    }
                    if (q !== null) {
                      const F = f32(m, 0x00adb634);
                      if (!(q < F)) q = F;
                      const ab = Math.abs(edi | 0) | 0;
                      ebx = u32(ab);
                      edi = u32((edi | 0) + Math.imul(ab, ftol(q) | 0));
                    }
                  }
                }
                // 005de993
                if ((edi | 0) < 0x3e8 && (pf18() & 0xff) !== 0) {
                  const tag = { 0xffffd8ef: 4, 0xffffd8ee: 3, 0xffffd8ed: 2, 0xffffd8ec: 1 }[edi];
                  if (tag !== undefined) m.w32(u32(esi + 0x14), tag);
                  m.w8(u32(esi + 8), 3);
                  skipBest = true;
                } else {
                  // 005dea0a
                  if ((pf18() & 0xff) === 0) edi = 0x2710;
                  if ((pf18() & 0xff) !== 0) {
                    const a = m.u32(u32(esi + 4));
                    const v = Math.imul(u32(edi + 0x7d0) | 0, m.u32(u32(a + 0x10)) | 0);
                    edi = u32(((v / 10000) | 0) + (m.u32(u32(esi + 0x10)) | 0));
                  } else edi = 0x1f4;
                }
              } else edi = m.u32(u32(esi + 0x10));
            }
            if (!skipBest) {
              // 005dea5c
              if ((edi | 0) >= (m.u32(u32(E - 0x7c)) | 0)) {
                m.w32(u32(E - 0x9c), esi);
                m.w32(u32(E - 0x7c), edi);
              }
              const v = m.u32(u32(esi + 0x10));
              if ((v | 0) >= (m.u32(u32(E - 0x78)) | 0)) {
                m.w32(u32(E - 0xd8), esi);
                m.w32(u32(E - 0x78), v);
              }
              eax = u32(C(R, E - 0xf8, rg(), 0x0078fdd0, esi));
              if ((eax & 0xff) !== 0 && (edi | 0) > (m.u32(u32(E - 0x88)) | 0)) {
                m.w32(u32(E - 0x98), esi);   // untested
                m.w32(u32(E - 0x88), edi);
              }
            }
          }
          // 005dea94
          const i = (m.u8(u32(E - 0xe0)) + 1) & 0xff;
          m.w8(u32(E - 0xe0), i);
          if (!(i8(i) < cntA())) break;
        }
        // 005deab0
        const b = m.u32(u32(E - 0x9c));
        if (b !== 0 && (m.u32(u32(b + 0xc)) | 0) > -1) toAc4 = true;
        else toAc4 = b === m.u32(u32(E - 0x98));
      }
      if (toAc4) m.w32(u32(E - 0x98), 0);
      // 005deacc
      ebx = m.u32(u32(E - 0x9c));
      if (ebx !== 0) m.w8(u32(ebx + 8), 2);
      if (m.u32(u32(E - 0x98)) !== 0) m.w8(u32(m.u32(u32(E - 0x98)) + 8), 2);   // untested
      if (ebx === 0 && m.u32(u32(E - 0xd8)) !== 0) {
        ebx = m.u32(u32(E - 0xd8));
        m.w32(u32(E - 0x9c), ebx);
        m.w8(u32(ebx + 8), 2);
      }
      // 005deafa: the rest of A rejected or accepted
      m.w8(u32(E - 0xe0), 0);
      if (cntA() > 0) {
        for (;;) {
          esi = u32(V(R, E - 0xfc, rg(), A, 0x24, m.u32(u32(E - 0xe0))));
          const st = m.u8(u32(esi + 8));
          if (st !== 3 && st !== 2) {
            let acc = false;
            if (ebx === 0) {   // untested (a best always set)
              const a = m.u32(u32(esi + 4));
              if (a !== 0 && m.u32(u32(a + 8)) !== 0) {
                eax = u32(C(R, E - 0xf8, rg(), 0x00753030, m.u32(u32(a + 8))));
                if (eax !== 0) {
                  eax = u32(C(R, E - 0xf8, rg(), 0x00753030, m.u32(u32(m.u32(u32(esi + 4)) + 8))));
                  eax = u32(V(R, E - 0xf8, rg(), vbase(m, eax), 0x140));
                  if ((eax & 0xff) !== 0) acc = true;
                }
              }
            }
            if (acc) m.w8(u32(esi + 8), 4);
            else if (m.u8(u32(esi + 8)) !== 2) m.w8(u32(esi + 8), 3);
          }
          const i = (m.u8(u32(E - 0xe0)) + 1) & 0xff;
          m.w8(u32(E - 0xe0), i);
          if (!(i8(i) < cntA())) break;
        }
      }
      // 005deb84: C from B's rejected offers (the 3 with the lowest +0x48)
      const cntB = () => i8(m.u8(u32(Bl + 8)));
      if (ebx !== 0) {
        m.w8(u32(E - 0xe0), 0);
        if (cntB() > 0) {
          for (;;) {
            eax = u32(V(R, E - 0xfc, rg(), Bl, 0x24, m.u32(u32(E - 0xe0))));
            if (m.u8(u32(eax + 8)) === 3 && m.u32(u32(eax + 4)) !== 0) {
              const pr = m.u32(u32(m.u32(u32(eax + 4)) + 8));
              if (i8(m.u8(u32(pr + 0x60))) > 0) ebp = u32(V(R, E - 0xfc, rg(), u32(pr + 0x58), 0x24, 0));
              else ebp = 0;   // untested
              if (i8(m.u8(u32(Cl + 8))) < 3) C(R, E - 0xfc, rg(), 0x004df600, Cl, ebp);
              else {
                let bl = 0;   // untested (C not full on save 222) from here
                m.w8(u32(E - 0xd8), 0);
                let si = 0x2711;
                m.w8(u32(E - 0xdc), 0xff);
                for (;;) {
                  if (!(i8(bl) < i8(m.u8(u32(Cl + 8))))) break;
                  edi = m.u32(u32(E - 0xd8));
                  ebx = lo(ebx, bl);
                  let x = u32(V(R, E - 0xfc, rg(), Cl, 0x24, edi));
                  if (i16(m.u16(u32(x + 0x48))) < i16(si)) {
                    x = u32(V(R, E - 0xfc, rg(), Cl, 0x24, edi));
                    si = m.u16(u32(x + 0x48));
                    m.w8(u32(E - 0xdc), bl);
                  }
                  bl = (bl + 1) & 0xff;
                  m.w8(u32(E - 0xd8), bl);
                  if (!(i8(bl) < 3)) break;
                }
                ebx = lo(ebx, bl);
                if (i8(m.u8(u32(E - 0xdc))) > -1 && i16(si) < i16(m.u16(u32(ebp + 0x48)))) {
                  C(R, E - 0x104, rg(), 0x004c9b50, Cl, ebp, m.u32(u32(E - 0xdc)), 1);
                }
              }
            }
            const i = (m.u8(u32(E - 0xe0)) + 1) & 0xff;
            m.w8(u32(E - 0xe0), i);
            if (!(i8(i) < cntB())) break;
          }
          ebx = m.u32(u32(E - 0x9c));
        }
      }
      // 005dec75: B's offers answered
      edi = m.u32(u32(E - 0x84));
      ebp = o;
      m.w8(u32(E - 0xe0), 0);
      if (cntB() > 0) {
        for (;;) {
          esi = u32(V(R, E - 0xfc, rg(), Bl, 0x24, m.u32(u32(E - 0xe0))));
          m.w8(u32(E - 0xd8), 0);
          if (m.u32(u32(esi + 4)) !== 0) {
            const st = m.u8(u32(esi + 8));
            if (st === 3) {
              m.w32(u32(E - 0xf8), 0);
              C(R, E - 0x108, rg(), 0x006dba70, ebp, edi, esi, ebx, 0);
            } else if (st === 4) {   // untested
              eax = u32(C(R, E - 0x104, rg(), 0x006c42d0, ebp, edi, esi, u32(E - 0xd8)));
              if ((eax & 0xff) === 0) {
                m.w8(u32(esi + 8), 3);
                C(R, E - 0x108, rg(), 0x006dba70, ebp, edi, esi, ebx, m.u32(u32(E - 0xd8)));
              }
            }
          }
          const i = (m.u8(u32(E - 0xe0)) + 1) & 0xff;
          m.w8(u32(E - 0xe0), i);
          if (!(i8(i) < cntB())) break;
        }
      }
      // 005decf4: the bests
      if (ebx !== 0) C(R, E - 0x104, rg(), 0x006db410, ebp, edi, ebx, Cl);
      if (m.u32(u32(E - 0x98)) !== 0) C(R, E - 0x104, rg(), 0x006db410, ebp, edi, m.u32(u32(E - 0x98)), Cl);   // untested

      // 005ded1c: the inlined destructors (C, B, A, the object's inner
      // list +0x58) and the return (eax 0)
      eax = m.u32(u32(Cl + 4));
      m.w32(Cl, 0x00bedbfc);
      if (eax !== 0) { free(eax); eax = 0; m.w32(u32(Cl + 4), 0); }
      m.w8(u32(Cl + 8), 0);
      m.w8(u32(Cl + 0xc), 0);
      m.w32(Cl, 0x00aca3cc);
      if (eax !== 0) { free(eax); m.w32(u32(Cl + 4), 0); }   // untested
      esi = 0x00bedcf0;
      edi = 0x00bedadc;
      for (const L of [Bl, A]) {
        eax = m.u32(u32(L + 4));
        m.w8(u32((L === Bl ? Cl : Bl) + 8), 0);
        m.w32(L, 0x00bedcf0);
        if (eax !== 0) { free(eax); eax = 0; m.w32(u32(L + 4), 0); }
        m.w8(u32(L + 8), 0);
        m.w8(u32(L + 0xc), 0);
        m.w32(L, 0x00bedadc);
        if (eax !== 0) { free(eax); m.w32(u32(L + 4), 0); }  // untested
      }
      eax = m.u32(u32(E - 0x18));
      m.w8(u32(A + 8), 0);
      m.w32(OBJ, 0x00afbcbc);
      m.w32(u32(E - 0x1c), 0x00afbc8c);
      if (eax !== 0) { free(eax); eax = 0; m.w32(u32(E - 0x18), 0); }
      m.w8(u32(E - 0x14), 0);
      m.w8(u32(E - 0x10), 0);
      m.w32(u32(E - 0x1c), 0x00ae78f8);
      if (eax !== 0) free(eax);                           // untested
      return 0;
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCdue = api;
})(this);
