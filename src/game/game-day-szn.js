// W2-SZN1: the callees of the season change in the rule group's slot-4
// handler 007a8f30 (0x7a90cc .. 0x7a9173 and the start-day tail), except
// the 007a8490 branch (docs/game-day.md, W2-SZN1 section), ported from
// cm0304.exe 4.1.5 by its disassembly.
//
//   007fd470  the row k (12 bytes) of a short-counted array
//   007caf70 / 007ce5f0 / 007ce630  the registry value of key 00d0d30c,
//             its +8's +0x5d8 / an object's +0x5d8 / +0x5e4
//   00653fe0 / 005edaf0  the registry values of keys 00d0d326 / 00d0d32b
//   006b4250  per club: carry over the season's records (the rule group's
//             competition)
//   007ce020  per club of the competition: its players' contracts
//   006554f0  per person: the season's money counters
//   007fab10  per rule of the group: each person's item of that rule
//             taken out of his list (0076be10, 0076cd60)
//   007b6830  RULE vf +0xe4 (is the rule done / start it)
//   008212c0  the competition's flag bits into 00820b80 calls
//   0076be10, 0076cd60, 0076cab0, 0075a8f0, 008b9b40, 007a5ab0, 007a5aa0
//             the person's rule items and the list removal under them
//
// Conventions as in game-day-hnp.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat` of game-rules-base.js) with the
// callee-saved registers the original holds then (R.regs); this
// function's own saves are written from the register shadow. Where a
// result is set in al only, the rest of eax is tracked as the original
// leaves it (the entry eax from R.regs.eax when the caller gives it, else
// 0). Branches the season change of save 222 (day 231, groups 0 and 1)
// does not take are ported from the disassembly and marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const entryEax = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const DAY = 0x00d54f9c, YEAR = 0x00d54f9e;
  const PEOPLE = 0x00d54efc, CLUBS = 0x00d54edc;
  const REG = 0x009824d0;
  const TEB = 0x0efe0000;

  const dv = new DataView(new ArrayBuffer(8));
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }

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

  // the k-th record of a two-part table (00d54efc people, 00d54edc clubs):
  // -1 is none; below the table's +0x14 the +0xc list's vf +0x24(k); else
  // below the main list's count (+8 of the object at +0) its vf +0x24(k);
  // else none. V(obj, k) makes the call at the caller's esp.
  function rec(R, tab, k, V) {
    const m = R.m;
    k = u32(k);
    if (k === 0xffffffff) return 0;
    if ((k | 0) < (m.u32(u32(tab + 0x14)) | 0)) return V(u32(tab + 0xc), k);
    const o = m.u32(tab);
    if ((k | 0) < (m.u32(u32(o + 8)) | 0)) return V(o, k);
    return 0;
  }

  // ---- small getters -------------------------------------------------------
  // 007fd470 (thiscall; k; ret 4): k (short) in 0 .. +8 (short, signed):
  // +4 + 12 * k, else 0
  def(0x007fd470, 1, 'u32', (R, s, k) => {
    const m = R.m, x = i16(k);
    if (x < 0 || x >= i16(m.u16(u32(s + 8)))) return 0;
    return u32(m.u32(u32(s + 4)) + 12 * x);
  });
  // 007ce5f0 / 007ce630 (thiscall): +0x5d8 / +0x5e4
  def(0x007ce5f0, 0, 'u32', (R, s) => R.m.u32(u32(s + 0x5d8)));
  def(0x007ce630, 0, 'u32', (R, s) => R.m.u32(u32(s + 0x5e4)));
  // 00653fe0 / 005edaf0: the registry value of key 00d0d326 / 00d0d32b
  // (the key byte pushed zero-extended at E-4)
  def(0x00653fe0, 0, 'u32', R => u32(at(R, u32(R.sp - 8), REG, null, R.m.u8(0x00d0d326))));
  def(0x005edaf0, 0, 'u32', R => u32(at(R, u32(R.sp - 8), REG, null, R.m.u8(0x00d0d32b))));
  // 007caf70: the registry value of key 00d0d30c, then (jmp) 007ce5f0 on
  // its +8
  def(0x007caf70, 0, 'u32', R => {
    const r = u32(at(R, u32(R.sp - 8), REG, null, R.m.u8(0x00d0d30c)));
    return R.m.u32(u32(R.m.u32(u32(r + 8)) + 0x5d8));
  });

  // ---- 008212c0 ------------------------------------------------------------
  // (thiscall; group; ret 4): ebx, esi, edi saved at E-4 .. E-0xc. The
  // flags byte at the group's +0x28's +0x30 (a pointer; none returns):
  // bits 1, 0x10, 0x40, 8, 0x20 each call 00820b80(this; group, 0 / 2 / 4
  // / 1 / 3) in that order (the byte read again before each test). eax:
  // the group's +0x28 when nothing is called, else the last call's.
  def(0x008212c0, 1, 'u32', (R, s, g) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    g = u32(g);
    let eax = m.u32(u32(g + 0x28));
    const f = m.u32(u32(eax + 0x30));
    if (f === 0) return eax;
    const rg = { ebx: f, esi: u32(s), edi: g };
    for (const [bit, k] of [[1, 0], [0x10, 2], [0x40, 4], [8, 1], [0x20, 3]]) {   // untested: no bit set
      if ((m.u8(f) & bit) !== 0) eax = u32(withRegs(R, rg, () => at(R, u32(E - 0x18), 0x00820b80, u32(s), g, k)));
    }
    return eax;
  });

  // ---- 007fab10 and the rule items under it --------------------------------
  // 007a5aa0 (thiscall): bytes +5, +6 cleared; al = 1
  def(0x007a5aa0, 0, 1, (R, s) => {
    R.m.w8(u32(s + 5), 0);
    R.m.w8(u32(s + 6), 0);
    return lo(entryEax(R), 1);
  });
  // 007a5ab0 (thiscall; flags; ret 4): the scalar deleting destructor of
  // the rule item: vtable 00c1eb84; flag bit 0 frees it (009740b0, the
  // pointer pushed at E-8). esi saved at E-4. eax = this.
  def(0x007a5ab0, 1, 'u32', (R, s, fl) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(s, 0x00c1eb84);
    saveReg(R, u32(E - 4), 'esi');
    if ((fl & 1) !== 0) withRegs(R, { esi: s }, () => at(R, u32(E - 0xc), 0x009740b0, null, s));
    return s;
  });
  // 008b9b40 (one argument p; ret 4): when *p is an object, its vf 0 (the
  // scalar deleting destructor) with 1, entered by jmp at this esp (the
  // argument slot set to 1); else eax = p
  def(0x008b9b40, 1, 'u32', (R, _c, p) => {
    const m = R.m, E = R.sp;
    const o = m.u32(u32(p));
    if (o === 0) return u32(p);                                    // untested
    return u32(vat(R, E, o, 0, 1));
  });
  // 0075a8f0 (thiscall on a pointer list: +4 items, +8 count byte; k, del,
  // keep order; ret 0xc): ebx saved at E-4, esi at E-8. With del: vf +0x28
  // on the item's slot (E-0x10). Keeping the order (or k the last): the
  // items above k moved down one; the count byte less one; eax the index
  // the move stopped at (k sign-extended when none moved). Else (untested)
  // the last item swapped into k (ebp, edi saved at E-0xc, E-0x10) and
  // vf +0x10(count - 1, del, 0) at E-0x20, whose eax it returns.
  def(0x0075a8f0, 3, 'u32', (R, s, k, del, keep) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    const rg = { ebx: u32(del), esi: s, ebp: r0.ebp, edi: r0.edi };
    if ((del & 0xff) !== 0) {
      const slot = u32(m.u32(u32(s + 4)) + 4 * i8(k));
      withRegs(R, rg, () => vat(R, u32(E - 0x10), s, 0x28, slot));
    }
    const n = m.u8(u32(s + 8));
    if ((keep & 0xff) === 0 && i8(k) !== i8(n) - 1) {
      // untested: the swap with the last item
      saveReg(R, u32(E - 0xc), 'ebp');
      saveReg(R, u32(E - 0x10), 'edi');
      const items = m.u32(u32(s + 4));
      const last = 4 * i8((n - 1) & 0xff);
      const kk = 4 * i8(k);
      const a = m.u32(u32(items + last)), b = m.u32(u32(items + kk));
      m.w32(u32(items + kk), a);
      m.w32(u32(m.u32(u32(s + 4)) + last), b);
      const c = (m.u8(u32(s + 8)) - 1) & 0xff;
      return u32(withRegs(R, Object.assign({}, rg, { ebp: a, edi: b }), () => vat(R, u32(E - 0x20), s, 0x10, c, u32(del), 0)));
    }
    let i = i8(k);
    while (i < i8(m.u8(u32(s + 8))) - 1) {
      const items = m.u32(u32(s + 4));
      m.w32(u32(items + 4 * i), m.u32(u32(items + 4 * i + 4)));
      i++;
    }
    m.w8(u32(s + 8), m.u8(u32(s + 8)) - 1);
    return u32(i);
  });
  // 0076cab0 (thiscall on a pointer list; pp, a, b; ret 0xc): from the last
  // item down, each item equal to *pp is removed with vf +0x10(i, a, b)
  // (entered at E-0x20). esi, edi saved at E-4, E-8; ebx, ebp at E-0xc,
  // E-0x10 when the list is not empty. eax: the last item array read, or
  // the last call's; the entry eax when the list is empty.
  def(0x0076cab0, 3, 'u32', (R, s, pp, a, b) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    let i = i8(m.u8(u32(s + 8))) - 1;
    if (i <= -1) return entryEax(R);                                // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    let eax = 0;
    do {
      eax = m.u32(u32(s + 4));
      if (m.u32(u32(eax + 4 * i)) === m.u32(u32(pp))) {
        const ii = u32(i);
        eax = u32(withRegs(R, { ebx: u32(a), ebp: u32(b), esi: ii, edi: s }, () => vat(R, u32(E - 0x20), s, 0x10, ii, u32(a), u32(b))));
      }
      i--;
    } while (i > -1);
    return eax;
  });
  // 0076cd60 (thiscall; item; ret 4): 0076cab0 on +0x94 with (&item, 1, 1)
  // (pushed at E-4 .. E-0xc, entered at E-0x10; eax = &item at the call)
  def(0x0076cd60, 1, 'u32', (R, s) => {
    const E = R.sp, p = u32(E + 4);
    return u32(withRegs(R, { eax: p }, () => at(R, u32(E - 0x10), 0x0076cab0, u32(s + 0x94), p, 1, 1)));
  });
  // 0076be10 (thiscall on a person; rule; ret 4): the first item of the
  // list +0x94 (count byte +0x9c) whose byte +4 is the rule's byte, else
  // 0. ecx kept at E-4 with its low byte the loop index (that whole dword
  // is the getter's argument); ebx, esi saved at E-8, E-0xc.
  def(0x0076be10, 1, 'u32', (R, s, rule) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    let al = m.u8(u32(s + 0x9c));
    let bl = 0;
    m.w8(u32(E - 4), 0);
    if (i8(al) <= 0) return 0;
    const r0 = R.regs || {};
    const want = rule & 0xff;
    do {
      let it = 0;
      if (i8(bl) >= 0 && i8(bl) < i8(al)) {
        const arg = m.u32(u32(E - 4));
        it = u32(withRegs(R, { ebx: u32((u32(r0.ebx || 0) & ~0xff) | bl), esi: s }, () => vat(R, u32(E - 0x14), u32(s + 0x94), 0x24, arg)));
      }
      if (m.u8(u32(it + 4)) === want) return it;
      al = m.u8(u32(s + 0x9c));
      bl = (bl + 1) & 0xff;
      m.w8(u32(E - 4), bl);
    } while (i8(bl) < i8(al));
    return 0;
  });
  // 007fab10 (thiscall on the rules' list (007ce650); group; ret 4): for
  // each rule k (count byte +8; k byte at E-8, the count at E-9, this at
  // E-4) whose vf +0x24(k) has +4 == group: each person of the people
  // table (count taken once per rule) whose 00722050 is an object o:
  // 0076be10(o, k) is the person's item of that rule; when the item's
  // vf +0xc says so, 0076cd60(o, item) takes it out. The dword at E-8 (k
  // and three dead bytes) is what the original pushes for k. esi saved at
  // E-0x10; ebx, ebp, edi at E-0x14 .. E-0x1c when there are rules.
  def(0x007fab10, 1, 'u32', (R, s, grp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    grp = u32(grp);
    saveReg(R, u32(E - 0x10), 'esi');
    const cnt = m.u8(u32(s + 8));
    m.w32(u32(E - 4), s);
    m.w8(u32(E - 9), cnt);
    m.w8(u32(E - 8), 0);
    let eax = lo(entryEax(R), cnt);
    if (i8(cnt) <= 0) return eax;                                   // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'ebp');
    saveReg(R, u32(E - 0x1c), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = r0.ebp, esi = s, edi = r0.edi;
    const RG = () => ({ ebx, ebp, esi, edi });
    const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), u32(obj), slot, ...a)));
    let k = 0;
    do {
      eax = V(E - 0x24, esi, 0x24, m.u32(u32(E - 8)));
      if (m.u32(u32(eax + 4)) === grp) {
        const t = m.u32(PEOPLE);
        eax = t;
        ebx = m.u32(u32(m.u32(t) + 8));
        edi = 0;
        if ((ebx | 0) > 0) {
          do {
            const p = rec(R, m.u32(PEOPLE), edi, (o, k) => V(E - 0x24, o, 0x24, k));
            ebp = A(E - 0x20, 0x00722050, p);
            eax = ebp;
            if (ebp !== 0) {
              esi = A(E - 0x24, 0x0076be10, ebp, m.u32(u32(E - 8)));
              eax = esi;
              if (esi !== 0) {
                eax = u32(withRegs(R, Object.assign(RG(), { eax: esi }), () => vat(R, u32(E - 0x20), esi, 0xc)));
                if ((eax & 0xff) !== 0) eax = A(E - 0x24, 0x0076cd60, ebp, esi);
              }
            }
            edi = u32(edi + 1);
          } while ((edi | 0) < (ebx | 0));
          esi = m.u32(u32(E - 4));
        }
      }
      k = (m.u8(u32(E - 8)) + 1) & 0xff;
      eax = lo(eax, k);
      m.w8(u32(E - 8), k);
    } while (i8(k) < i8(m.u8(u32(E - 9))));
    return eax;
  });

  // ---- 007b6830 RULE vf +0xe4 ----------------------------------------------
  // (thiscall on a rule; a1, a2, a3, a4; ret 0x10). ecx's slot E-4 (its
  // top byte E-1 = the byte +0x78), ebx, edi saved at E-8, E-0xc.
  //   - +0x78 == 0 and the date +0x94 (day) / +0x96 (year byte, plus +0x7c)
  //     set and after today: 0;
  //   - a3 != 0xff and +0x84 an object: 007c1510(1) on it, then each of its
  //     first a3 items (+0x18 list, count short +0x20) must have byte +7
  //     set (not 0xff) and equal to +8, else 0; then vf +0x38 says so ->
  //     vf +0xc0; 1;
  //   - else with +0x88 and a4: a2 == 0 -> 1; else the rule +0xb0 (none ->
  //     1) vf +0xe4(a1, 0, -1, 1);
  //   - else a1 and the byte +0x78 below +0xd4: 0; else ebp, esi saved at
  //     E-0x10, E-0x14; each of the +0x78 items of the list +0x70 (index in
  //     a3's low byte) that is not done (vf +0x48) and whose vf +8(0) is not
  //     2 gives 0; then a1 sets +0x88; vf +0x38 and a1 -> vf +0xc0; a2 and
  //     the rule +0xb0: its vf +0xe4(a1, 0, -1, 1) by jmp at E (the
  //     argument slots rewritten); else 1.
  def(0x007b6830, 4, 1, (R, s, a1, a2, a3, a4) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'edi');
    let eax = entryEax(R);
    let edx = r0.edx === undefined || r0.edx === null ? 0 : u32(r0.edx);
    let bl = m.u8(u32(s + 0x78));
    m.w8(u32(E - 1), bl);
    let ebx = () => u32((u32(r0.ebx || 0) & ~0xff) | bl);
    let ebp = r0.ebp, esi = r0.esi;
    const RG = () => ({ ebx: ebx(), ebp, esi, edi: s });
    const A = (sp, addr, ecx, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, ecx, ...a)));
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), u32(obj), slot, ...a)));
    const ret = v => lo(eax, v);
    if (bl === 0) {
      const cx = m.u16(u32(s + 0x94));
      if (cx !== 0xffff) {
        const ax = (i8(m.u8(u32(s + 0x96))) + m.u16(u32(s + 0x7c))) & 0xffff;
        eax = u32((eax & 0xffff0000) | ax);
        const dx = m.u16(YEAR);
        edx = u32((edx & 0xffff0000) | dx);
        if (ax > dx) return ret(0);
        if (ax === dx) {
          const g = i16(cx) > i16(m.u16(DAY)) ? 1 : 0;
          eax = lo(eax, g);
          if (g) return ret(0);
        }
      }
    }
    if ((a3 & 0xff) !== 0xff && m.u32(u32(s + 0x84)) !== 0) {
      // untested: the rule's +0x84 object
      eax = A(E - 0x14, 0x007c1510, m.u32(u32(s + 0x84)), 1);
      eax = lo(eax, a3);
      bl = 0;
      if (i8(a3) > 0) {
        do {
          const o = m.u32(u32(s + 0x84));
          eax = o;
          edx = u32((edx & 0xffff0000) | (i8(bl) & 0xffff));
          if (i16(edx) >= i16(m.u16(u32(o + 0x20)))) break;
          eax = V(E - 0x14, u32(o + 0x18), 0x24, edx);
          const cl = m.u8(u32(eax + 7));
          if (cl === 0xff || cl !== m.u8(u32(eax + 8))) return ret(0);
          eax = lo(eax, a3);
          bl = (bl + 1) & 0xff;
        } while (i8(bl) < i8(a3));
      }
      eax = V(E - 0x10, s, 0x38);
      if ((eax & 0xff) !== 0) eax = V(E - 0x10, s, 0xc0);
      return ret(1);
    }
    // 0x7b68ed
    eax = lo(eax, m.u8(u32(s + 0x88)));
    if ((eax & 0xff) !== 0 && (eax = lo(eax, a4), (a4 & 0xff) !== 0)) {
      // untested: +0x88 set with a4
      eax = lo(eax, a2);
      if ((a2 & 0xff) === 0) return ret(1);
      const nx = m.u32(u32(s + 0xb0));
      if (nx === 0) return ret(1);
      return u32(withRegs(R, { ebx: ebx(), ebp, esi, edi: nx }, () => vat(R, u32(E - 0x20), nx, 0xe4, u32(a1), 0, 0xffffffff, 1)));
    }
    // 0x7b692c
    eax = lo(eax, a1);
    if ((a1 & 0xff) !== 0 && i8(bl) < i8(m.u8(u32(s + 0xd4)))) return ret(0);   // untested
    const n = m.u8(u32(E - 1));
    eax = lo(eax, n);
    bl = 0;
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    m.w8(u32(E + 0xc), 0);
    if (i8(n) > 0) {
      ebp = u32(s + 0x70);
      do {
        const k = m.u32(u32(E + 0xc));
        eax = V(E - 0x1c, ebp, 0x24, k);
        esi = eax;
        if (esi !== 0) {
          eax = V(E - 0x18, esi, 0x48);
          if ((eax & 0xff) === 0) {
            eax = V(E - 0x1c, esi, 8, 0);
            if ((eax & 0xff) !== 2) return ret(0);
          }
        }
        eax = lo(eax, m.u8(u32(s + 0x78)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E + 0xc), bl);
      } while (i8(bl) < i8(m.u8(u32(s + 0x78))));
    }
    // 0x7b698b
    eax = lo(eax, a1);
    if ((a1 & 0xff) !== 0) m.w8(u32(s + 0x88), 1);
    eax = V(E - 0x18, s, 0x38);
    if ((eax & 0xff) !== 0 && (eax = lo(eax, a1), (a1 & 0xff) !== 0)) eax = V(E - 0x18, s, 0xc0);
    eax = lo(eax, a2);
    if ((a2 & 0xff) !== 0) {
      const nx = m.u32(u32(s + 0xb0));
      if (nx !== 0) {
        // the registers popped before the jmp: the caller's again
        return u32(withRegs(R, { ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, () => vat(R, E, nx, 0xe4, m.u32(u32(E + 4)), 0, 0xffffffff, 1)));
      }
    }
    return ret(1);
  });

  // ---- 007ce020 ------------------------------------------------------------
  // (thiscall on the registry object of key 00d0d30c's +8's +0x5d8; group;
  // ret 4). Frame sub 0x10: this at E-4, the club index at E-8, the squad
  // index byte at E-0xc (its dword pushed), the squad at E-0x10; esi saved
  // at E-0x14, ebx, ebp, edi at E-0x18 .. E-0x20. Nothing when the byte
  // 00d54fb0 is 0. For each club of the club table with +0x9c set, not
  // 00754430, vf +0x20(2) == group and not vf +0x1c: each squad k of its
  // +0x58 list (count byte +0x60), each member of the squad's +0x5c list
  // (count short +0x64): the person by the member's id (its +4's +4 offset,
  // +0xc; -1 none), its 007220f0 contract c whose virtual part has an
  // 00722050 object; when c's vf +0x68 or vf +0x6c says so and its virtual
  // part's vf +0x98 is not the club, nothing; else 007cda50(this; 007ce5c0
  // (part), 0, -1, 0, 0, 0, 0, 0, 0). eax: the club count.
  def(0x007ce020, 1, 'u32', (R, s, grp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    grp = u32(grp);
    m.w32(u32(E - 4), s);
    const al0 = m.u8(0x00d54fb0);
    if (al0 === 0) return lo(entryEax(R), 0);                       // untested
    let edx = m.u32(CLUBS), ecx = m.u32(edx), eax = m.u32(u32(ecx + 8));
    saveReg(R, u32(E - 0x14), 'esi');
    let esi = 0;
    m.w32(u32(E - 8), 0);
    if ((eax | 0) <= 0) return eax;                                 // untested
    saveReg(R, u32(E - 0x18), 'ebx');
    saveReg(R, u32(E - 0x1c), 'ebp');
    saveReg(R, u32(E - 0x20), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi;
    const RG = () => ({ ebx, ebp, esi, edi });
    const A = (sp, addr, c, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, c, ...a)));
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), u32(obj), slot, ...a)));
    const vbase = o => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
    do {
      ebx = rec(R, edx, esi, (o, k) => V(E - 0x28, o, 0x24, k));
      if (m.u32(u32(ebx + 0x9c)) !== 0 &&
          (A(E - 0x24, 0x00754430, ebx) & 0xff) === 0 &&
          V(E - 0x28, ebx, 0x20, 2) === grp &&
          (V(E - 0x24, ebx, 0x1c) & 0xff) === 0) {
        // untested from here: a club of the group's competition
        let al = m.u8(u32(ebx + 0x60));
        m.w8(u32(E - 0xc), 0);
        if (i8(al) > 0) {
          let cl = 0;
          do {
            if (i8(cl) < i8(al)) m.w32(u32(E - 0x10), V(E - 0x28, u32(ebx + 0x58), 0x24, m.u32(u32(E - 0xc))));
            else m.w32(u32(E - 0x10), 0);
            ebp = m.u32(u32(E - 0x10));
            edi = 0;
            if (i16(m.u16(u32(ebp + 0x64))) > 0) {
              ebp = u32(ebp + 0x5c);
              do {
                const mb = V(E - 0x28, ebp, 0x24, edi);
                if (mb !== 0) {
                  const id = m.u32(u32(m.u32(u32(m.u32(u32(mb + 4)) + 4)) + mb + 0xc));
                  if (id !== 0xffffffff) {
                    const p = rec(R, m.u32(PEOPLE), id, (o, k) => V(E - 0x28, o, 0x24, k));
                    if (p !== 0) {
                      esi = A(E - 0x24, 0x007220f0, p);
                      if (esi !== 0 && A(E - 0x24, 0x00722050, vbase(esi)) !== 0) {
                        let go = true;
                        if ((V(E - 0x24, esi, 0x68) & 0xff) !== 0 || (V(E - 0x24, esi, 0x6c) & 0xff) !== 0) {
                          go = V(E - 0x24, vbase(esi), 0x98) === ebx;
                        }
                        if (go) {
                          const vb = vbase(esi);
                          const args = [0, 0xffffffff, 0, 0, 0, 0, 0, 0];
                          const o = A(E - 0x44, 0x007ce5c0, vb, ...args);
                          A(E - 0x48, 0x007cda50, m.u32(u32(E - 4)), o, ...args);
                        }
                      }
                    }
                  }
                }
                edi = u32(edi + 1);
              } while (i16(edi) < i16(m.u16(u32(m.u32(u32(E - 0x10)) + 0x64))));
              esi = m.u32(u32(E - 8));
            }
            cl = (m.u8(u32(E - 0xc)) + 1) & 0xff;
            al = m.u8(u32(ebx + 0x60));
            m.w8(u32(E - 0xc), cl);
          } while (i8(cl) < i8(al));
        }
      }
      edx = m.u32(CLUBS);
      ecx = m.u32(edx);
      eax = m.u32(u32(ecx + 8));
      esi = u32(esi + 1);
      m.w32(u32(E - 8), esi);
    } while ((esi | 0) < (eax | 0));
    return eax;
  });

  // ---- 006554f0 ------------------------------------------------------------
  // (thiscall on the registry value of key 00d0d326; group; ret 4): ecx's
  // slot E-4 then the registry value of key 00d0d32b (005edaf0); ebx, esi,
  // edi saved at E-8 .. E-0x10, ebp at E-0x14 when there are people. For
  // each person p with 00722010 c: d = 00654f30(c) (kept in edi for the
  // next person too, as the original); when c's virtual part's vf +0x90
  // club has an 00074d2f0 object whose vf +0x20(1) is the group: when
  // 007225c0(part vf +0x9c) and d: d+0xd0 += d+0xd4, d+0xdc = d+0xd4 = 0;
  // with the group's +0x14 byte 005ee0a0(the 00d0d32b value; p, d+0xd0);
  // then d+0xd0 = d+0xd8 = 0. A person without c: with the group's +0xc
  // set, d (the last one) set and d+0xdc == group+0xc: with +0x14
  // 005ee0a0(p, d+0xd4); d+0xd4 = d+0xdc = 0. eax: the people count.
  def(0x006554f0, 1, 'u32', (R, s, grp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    grp = u32(grp);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r0 = R.regs || {};
    let ebx = r0.ebx, ebp = r0.ebp, esi = 0, edi = 0;
    const RG = () => ({ ebx, ebp, esi, edi });
    const A = (sp, addr, c, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, c, ...a)));
    const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), u32(obj), slot, ...a)));
    m.w32(u32(E - 4), A(E - 0x14, 0x005edaf0, s));
    let edx = m.u32(PEOPLE), eax = m.u32(u32(m.u32(edx) + 8));
    ebx = 0;
    if ((eax | 0) <= 0) return eax;                                 // untested
    saveReg(R, u32(E - 0x14), 'ebp');
    const vbase = o => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
    do {
      esi = 0;
      ebp = rec(R, edx, ebx, (o, k) => V(E - 0x1c, o, 0x24, k));
      if (ebp !== 0) {
        if (A(E - 0x18, 0x00722010, ebp) !== 0) {
          esi = A(E - 0x18, 0x00722010, ebp);
          edi = A(E - 0x18, 0x00654f30, esi);
          const club = () => V(E - 0x18, vbase(esi), 0x90);
          if (club() !== 0 && A(E - 0x18, 0x0074d2f0, club()) !== 0 &&
              V(E - 0x1c, A(E - 0x18, 0x0074d2f0, club()), 0x20, 1) !== 0 &&
              V(E - 0x1c, A(E - 0x18, 0x0074d2f0, club()), 0x20, 1) === grp) {
            // untested from here: a person of the group's competition
            const x = V(E - 0x18, vbase(esi), 0x9c);
            if ((A(E - 0x1c, 0x007225c0, null, x) & 0xff) !== 0 && edi !== 0) {
              m.w32(u32(edi + 0xd0), u32(m.u32(u32(edi + 0xd0)) + m.u32(u32(edi + 0xd4))));
              m.w32(u32(edi + 0xdc), 0);
              m.w32(u32(edi + 0xd4), 0);
            }
            if (m.u8(u32(grp + 0x14)) !== 0) {
              A(E - 0x20, 0x005ee0a0, m.u32(u32(E - 4)), ebp, m.u32(u32(edi + 0xd0)));
            }
            if (edi !== 0) {
              m.w32(u32(edi + 0xd0), 0);
              m.w32(u32(edi + 0xd8), 0);
            }
          }
        } else {
          const c = m.u32(u32(grp + 0xc));
          if (c !== 0 && edi !== 0 && m.u32(u32(edi + 0xdc)) === c) {
            // untested: a person without a contract, the last d his
            if (m.u8(u32(grp + 0x14)) !== 0) A(E - 0x20, 0x005ee0a0, m.u32(u32(E - 4)), ebp, m.u32(u32(edi + 0xd4)));
            m.w32(u32(edi + 0xd4), 0);
            m.w32(u32(edi + 0xdc), 0);
          }
        }
      }
      edx = m.u32(PEOPLE);
      eax = m.u32(u32(m.u32(edx) + 8));
      ebx = u32(ebx + 1);
    } while ((ebx | 0) < (eax | 0));
    return eax;
  });

  // ---- 006b4250 ------------------------------------------------------------
  // (thiscall on the registry value of key 00d0d318; group; ret 4; al = 1).
  // Frame: SEH at E-0xc .. E-4 (handler 00a6c2b4); this at E-0x494; ebx,
  // esi saved at E-0x498, E-0x49c, ebp, edi at E-0x4a0, E-0x4a4 in the
  // loop; a local at E-0x3ec (vtable 00bff054, word -1 at E-0x3e8, the
  // object at E-0x3e4 made by 006aa9b0 and ended by 00579740); the
  // group's date (004028a0) at E-0x488, whose first dword is then the club
  // index; the item +0x54 at E-0x490, the group's +0x3c word at E-0x48c;
  // the registry value of key 00d0d326 at E-0x480; the static 00d53830
  // (key 00d0d30e, guard 00d53834 bit 0).
  // When the group's date is not after today: for each club of the club
  // table with squads (+0x60 byte): the first squad (+0x58 vf +0x24(0)) q,
  // its item i = q+0x1c; when q's 0074d2f0 object's vf +0x20(1) is the
  // group: the season records of the item (see the untested code below).
  def(0x006b4250, 1, 'u32', (R, s, grp) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    grp = u32(grp);
    const done = seh(R, E, 0x00a6c2b4);
    try {
      saveReg(R, u32(E - 0x498), 'ebx');
      m.w32(u32(E - 0x494), s);
      saveReg(R, u32(E - 0x49c), 'esi');
      const r0 = R.regs || {};
      let ebx = r0.ebx, ebp = r0.ebp, esi = r0.esi, edi = r0.edi;
      const RG = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, c, ...a) => u32(withRegs(R, RG(), () => at(R, u32(sp), addr, c, ...a)));
      const V = (sp, obj, slot, ...a) => u32(withRegs(R, RG(), () => vat(R, u32(sp), u32(obj), slot, ...a)));
      const LOC = u32(E - 0x3e4);
      m.w32(u32(E - 0x3ec), 0x00bff054);
      A(E - 0x4a0, 0x006aa9b0, LOC);
      m.w16(u32(E - 0x3e8), 0xffff);
      ebx = 0;
      m.w32(u32(E - 4), 0);
      if ((m.u8(0x00d53834) & 1) === 0) {
        m.w32(0x00d53834, m.u32(0x00d53834) | 1);
        m.w8(u32(E - 4), 1);
        m.w32(0x00d53830, A(E - 0x4a4, REG, null, m.u8(0x00d0d30e)));
        m.w8(u32(E - 4), 0);
      }
      m.w32(u32(E - 0x480), A(E - 0x4a4, REG, null, m.u8(0x00d0d326)));
      const d = A(E - 0x4a4, 0x004028a0, grp, u32(E - 0x488));
      const dy = m.u16(u32(d + 6)), ty = m.u16(YEAR);
      const after = dy > ty || (dy === ty && i16(m.u16(u32(d + 4))) > i16(m.u16(DAY)));
      if (!after) {
        let edx = m.u32(CLUBS), eax = m.u32(u32(m.u32(edx) + 8));
        m.w32(u32(E - 0x488), 0);
        if ((eax | 0) > 0) {
          saveReg(R, u32(E - 0x4a0), 'ebp');
          saveReg(R, u32(E - 0x4a4), 'edi');
          do {
            const club = rec(R, edx, ebx, (o, k) => V(E - 0x4ac, o, 0x24, k));
            const cl = m.u8(u32(club + 0x60));
            if (cl !== 0) {
              esi = i8(cl) > 0 ? V(E - 0x4ac, u32(club + 0x58), 0x24, 0) : 0;
              edi = m.u32(u32(esi + 0x1c));
              if (A(E - 0x4a8, 0x0074d2f0, esi) !== 0 &&
                  V(E - 0x4ac, A(E - 0x4a8, 0x0074d2f0, esi), 0x20, 1) === grp) {
                body();
              }
            }
            edx = m.u32(CLUBS);
            eax = m.u32(u32(m.u32(edx) + 8));
            ebx = u32(ebx + 1);
            m.w32(u32(E - 0x488), ebx);
          } while ((ebx | 0) < (eax | 0));
        }
      }
      // 0x6b468b
      const r = A(E - 0x4a0, 0x00579740, LOC);
      return lo(r, 1);

      // 0x6b43a7 .. 0x6b4671 (untested: no club of the group's competition
      // on save 222's day 231)
      function body() {
        const T = m.u32(u32(E - 0x494));
        const dx = m.u16(u32(grp + 0x3c));
        const p54 = m.u32(u32(edi + 0x54));
        ebx = m.u32(u32(edi + 0x50));
        ebp = m.u32(u32(edi + 0x4c));
        m.w32(u32(E - 0x490), p54);
        m.w16(u32(E - 0x48c), dx);
        const K = f64(m, 0x00ae4f30);
        const later = (k) => {
          // 74ecf0(0) or the byte +0x24 == 1, then +0x68 (short) of the
          // +0x54 item at least 5: 006aa090 / 006a98d0 with (esi+8, k)
          if ((A(E - 0x4ac, 0x0074ecf0, esi, 0) & 0xff) === 0 && m.u8(u32(esi + 0x24)) !== 1) return false;
          const q = m.u32(u32(E - 0x490));
          if (i16(m.u16(u32(q + 0x68))) < 5) return true;
          if ((A(E - 0x4b0, 0x006aa090, T, m.u32(u32(esi + 8)), k) & 0xff) === 0) A(E - 0x4b0, 0x006a98d0, T, m.u32(u32(esi + 8)), k);
          return true;
        };
        if ((A(E - 0x4b4, 0x006aa440, T, 6, edi, 1) & 0xff) !== 0) {
          if (ebx === 0) {
            // 0x6b447c directly
          } else {
            const c = m.u32(u32(ebx + 0xd8)), a = m.u32(u32(ebp + 0xd8));
            if ((c | 0) > -1 && (a === 0xffffffff || (c | 0) > (a | 0))) {
              m.w32(u32(ebp + 0xd8), m.u32(u32(ebx + 0xd8)));
              m.w32(u32(ebp + 0xdc), m.u32(u32(ebx + 0xdc)));
              m.w16(u32(ebp + 0xdc), m.u16(u32(E - 0x48c)));
              later(6);
            }
          }
        }
        if (ebx !== 0 && f32(m, u32(ebx + 0x2c4)) === K) A(E - 0x4ac, 0x006aaf10, T, edi);
        // 0x6b447c
        if ((A(E - 0x4b4, 0x006aa440, T, 0x14, edi, 1) & 0xff) !== 0 && ebx !== 0) {
          const vb = f32(m, u32(ebx + 0x2c4));
          if (vb > K) {
            const vp = f32(m, u32(ebp + 0x2c4));
            if (vp === K || vb > vp) {
              m.w32(u32(ebp + 0x2c4), m.u32(u32(ebx + 0x2c4)));
              m.w32(u32(ebp + 0x2c8), m.u32(u32(ebx + 0x2c8)));
              m.w32(u32(ebp + 0x2cc), m.u32(u32(ebx + 0x2cc)));
              m.w16(u32(ebp + 0x2ce), m.u16(u32(E - 0x48c)));
              later(0x14);
            }
          }
        }
        ebp = m.u32(u32(E - 0x490));   // every way to 0x6b454f has it
        // 0x6b454f
        let eax = 0;
        let toEnd = false;
        if ((A(E - 0x4b4, 0x006aa440, T, 0x20, edi, 2) & 0xff) !== 0) {
          if (ebx === 0) toEnd = true;
          else {
            ebp = A(E - 0x4ac, 0x006aa0e0, T, edi);
            if (ebp !== 0) {
              const reg = m.u32(0x00d53830);
              if ((A(E - 0x4ac, 0x00649430, reg, esi) & 0xff) !== 0) {
                const L2 = u32(E - 0x47c);
                A(E - 0x4a8, 0x0064a300, L2);
                m.w8(u32(E - 4), 2);
                A(E - 0x4b0, 0x0057a8d0, L2, edi, 0x20);
                A(E - 0x4b4, 0x0064fd50, m.u32(0x00d53830), L2, esi, 0);
                m.w8(u32(E - 4), 0);
                A(E - 0x4a8, 0x0064a3c0, L2);
              }
              ebp = u32(ebp + 4 + m.u32(u32(m.u32(u32(ebp + 4)) + 4)));
              const z = A(E - 0x4a8, 0x007a65c0, grp);
              A(E - 0x4b8, 0x0065cd00, m.u32(u32(E - 0x480)), ebp, esi, m.u32(u32(E - 0x48c)), z);
            }
            ebp = m.u32(u32(E - 0x490));
          }
        }
        if (!toEnd) {
          if (ebx !== 0) {
            const g28 = m.u32(u32(grp + 0x28));
            if (!(m.u16(u32(grp + 0x3c)) < m.u16(u32(g28 + 8)))) {
              m.w16(u32(E - 0x3e8), m.u16(u32(E - 0x48c)));
              A(E - 0x4ac, 0x006ab110, u32(E - 0x3e4), ebx);
              A(E - 0x4b4, 0x006b2ef0, m.u32(u32(T + 0x1c)), ebp, u32(E - 0x3ec), 0);
            }
            A(E - 0x4b0, 0x006ab580, T, edi, 0);
          }
          eax = 0;
        }
        // 0x6b4652
        m.w16(u32(ebp + 0x68), m.u16(u32(ebp + 0x68)) + 1);
        ebx = m.u32(u32(E - 0x488));
        m.w8(u32(ebp + 0x10), 0);
        m.w8(u32(ebp + 0x11), 0);
        for (const o of [0x14, 0x18, 0x2c, 0x40, 0x54]) m.w32(u32(ebp + o), eax);
      }
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySzn = api;
})(this);
