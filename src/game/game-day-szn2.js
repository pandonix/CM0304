// W2-SZN2: the 007a8490 branch of the rule group's season change (the
// competition's new season: ACTUAL_COMP vf81 / vf80 / vf78 and what they
// call), docs/game-day.md, W2-SZN2 section, ported from cm0304.exe 4.1.5 by
// its disassembly.
//
//   007a8490  a competition's new season (rule group 007a8f30, group 1)
//   005d1740 / 005d17b0  the registry value of key 00d0d325; its list's
//             entries of a competition (004032c0)
//   007b51e0  ACTUAL_COMP vf78 (the competition's rule-set entry, 007ee640)
//   007b6a90  ACTUAL_COMP vf80 (the season's year +0x7c)
//   007c3bb0  the competition's history written out and its tables reset
//             (007c1a40 copy, 007d3c60 / 007d36c0 / 007d1d70 the history
//             files, 007c1e50 the table rows sorted, 0074fa20)
//   the stage destructors under 00758100 (cup / group / league stages and
//   their array members), the array element deleters
//
// Conventions as in game-day-szn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp (the return address slot); callees are
// entered at the original's esp for the call (`at` / `vat`). Stack and TEB
// are not compared by the step runner; the destructors below write their
// callee-saved pushes all the same, as a later frame's unset bytes reach the
// heap (day 253 of 2003: 00803050's saved ebx). Branches the
// season change of save 222 (day 231, group 1) does not take are ported
// from the disassembly and marked "untested".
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
  const REG = 0x009824d0;
  const NEW = 0x009740c0, DEL = 0x009740b0, QSORT = 0x00a4010e;
  const VEC_DTOR = 0x00a3ffce;
  const TEB = 0x0efe0000;
  const VT_DATE = 0x00ab53bc;

  // an SEH record whose state slot is at p (p - 4 the handler, p - 8 the
  // link), linked into fs:[0] when the thread block is mapped; the returned
  // function unlinks it
  function seh(R, p, handler) {
    const m = R.m;
    m.w32(u32(p), 0xffffffff);
    m.w32(u32(p - 4), handler);
    if (!m.segments || !m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(p - 8), m.u32(TEB));
    m.w32(TEB, u32(p - 8));
    return () => m.w32(TEB, m.u32(u32(p - 8)));
  }
  // what a destructor's frame keeps below its SEH record: this, then the
  // registers it saves (each only when the caller's value is known)
  const pushed = (R, E, s, ...names) => {
    R.m.w32(u32(E - 0x10), s);
    names.forEach((n, i) => saveReg(R, u32(E - 0x14 - 4 * i), n));
  };
  // free through the import (call [0x00ab51dc]): the CRT free
  const ifree = (R, sp, p) => at(R, sp, 0x00a3ff52, null, u32(p));

  // ---- 007a8490 ------------------------------------------------------------
  // (thiscall on the rule group; comp, flag; ret 8). SEH at E-4. The date
  // D1 (E-0x18: vftable 00add61c, today, byte 00d54fa0) has its day put back
  // to the group's +0x28's +0xa when flag is set and the day differs (the
  // year one less when today is earlier). comp's vf81 (0x144), vf80 (0x140,
  // D1), vf78 (0x138). D2 (E-0x20, 1900-0) gets the comp's +0x94 / +0x96 +
  // +0x7c when +0x94 > -1. +0x94 = -1, D2 = D1, or D2 not before D1
  // (00461390): comp vf79 (0x13c, 0); otherwise a by-value record (E-0x34:
  // vftable 00c1ebfc, comp, byte 0) goes to the group's +0x30 list vf1 (the
  // comp's argument slot E+4 then holds E-0x34). Without flag: 005d17b0 on
  // 005d1740's value with comp (its argument pushed before 005d1740).
  def(0x007a8490, 2, 'u32', (R, s, comp, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s); comp = u32(comp);
    const un = seh(R, E - 4, 0x00a78a00);
    m.w32(E - 0x20, 0);
    const year = m.u16(YEAR), b = m.u8(0x00d54fa0), day = m.u16(DAY);
    m.w16(E - 0x14, day);
    m.w16(E - 0x12, year);
    m.w32(E - 0x18, 0x00add61c);
    m.w8(E - 0x10, b);
    m.w32(E - 4, 0);
    if ((flag & 0xff) !== 0) {                              // untested: day 231 passes 0
      const g = m.u32(s + 0x28);
      const ax = m.u16(g + 0xa);
      if (day !== ax) {
        if (i16(day) <= i16(ax)) m.w16(E - 0x12, m.u16(E - 0x12) - 1);
        m.w16(E - 0x14, m.u16(g + 0xa));
      }
    }
    let eax;
    withRegs(R, { esi: comp, edi: s }, () => {
      vat(R, E - 0x2c, comp, 0x144);
      vat(R, E - 0x30, comp, 0x140, u32(E - 0x18));
      m.w32(E - 0x2c, 0x007a852f);       // the return address: the entry below keeps three bytes of it
      eax = u32(vat(R, E - 0x2c, comp, 0x138));
      m.w32(E - 0x20, VT_DATE);
      m.w16(E - 0x1a, 0x76c);
      m.w16(E - 0x1c, 0);
      const cx = i16(m.u16(comp + 0x94));
      m.w8(E - 4, 1);
      let ax = 0x76c, dx = 0;
      if (cx > -1) {
        ax = (i8(m.u8(comp + 0x96)) + m.u16(comp + 0x7c)) & 0xffff;
        dx = cx & 0xffff;
        m.w16(E - 0x1c, dx);
        m.w16(E - 0x1a, ax);
      }
      let restart;
      if (cx === -1) restart = true;                        // untested
      else if (ax === m.u16(E - 0x12) && dx === m.u16(E - 0x14)) restart = true;   // untested
      else if (ax === 0x76c && dx === 0) restart = false;   // untested
      else restart = (u32(at(R, E - 0x30, 0x00461390, u32(E - 0x20), u32(E - 0x18))) & 0xff) !== 0;
      if (restart) {
        eax = u32(vat(R, E - 0x30, comp, 0x13c, 0));         // untested
      } else {
        m.w32(E - 0x34, 0x00ab534c);
        m.w32(E - 0x34, 0x00c1ebfc);
        m.w32(E - 0x30, comp);
        m.w8(E - 0x2c, 0);
        m.w32(E + 4, u32(E - 0x34));
        eax = u32(vat(R, E - 0x38, u32(s + 0x30), 4, 0x00c1ebfc, comp, m.u32(E - 0x2c)));
      }
      if ((flag & 0xff) !== 0) {
        eax = lo(eax, flag);                                // untested
      } else {
        m.w32(E - 0x2c, comp);
        const r = u32(at(R, E - 0x30, 0x005d1740, null));
        eax = u32(at(R, E - 0x30, 0x005d17b0, r, comp));
      }
    });
    un();
    return eax;
  });

  // 005d1740: the registry value of key 00d0d325
  def(0x005d1740, 0, 'u32', R => u32(at(R, u32(R.sp - 8), REG, null, R.m.u8(0x00d0d325))));

  // 005d17b0 (thiscall; comp; ret 4): none for comp 0; each entry of the
  // +8 list (count i16 +0x10, vf +0x24) whose +4's +0x38 is comp gets
  // 004032c0. eax: the last call's result (the entry eax when none).
  def(0x005d17b0, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp;
    s = u32(s); p = u32(p);
    let eax = entryEax(R);
    if (p === 0) return eax;                                // untested
    for (let i = 0; i16(i) < i16(m.u16(s + 0x10)); i = (i + 1) & 0xffff) {
      eax = u32(vat(R, E - 0x18, u32(s + 8), 0x24, i));
      if (eax === 0) continue;                              // untested
      const c = m.u32(eax + 4);
      const v = c ? m.u32(c + 0x38) : 0;
      if (v === p) eax = u32(at(R, E - 0x14, 0x004032c0, eax));   // untested: no entry of the comp
    }
    return eax;
  });

  // ---- 007b51e0 (ACTUAL_COMP vf78) ------------------------------------------
  // SEH at E-4. X (E-0x1c: vftable 00ae4b14, 0, 0, byte 1). With the comp's
  // +0x4c 0: the registry value of key 00d0d30c, its +8's +0x5dc (007ce640)
  // looked up for the comp (007ee640: its two arguments are pushed before
  // 007ce640, which takes none); found: the comp's +0x9c (made on first
  // use: 0x10 bytes like X) gets X's fields (007edec0). Then vf 0x74.
  def(0x007b51e0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a79b68);
    const X = u32(E - 0x1c);
    m.w32(X, 0x00ae4b14);
    m.w32(X + 8, 0);
    m.w32(X + 4, 0);
    m.w8(X + 0xc, 1);
    m.w32(E - 4, 0);
    let eax;
    withRegs(R, { esi: s, edi: 0 }, () => {
      const r = u32(at(R, E - 0x2c, REG, null, m.u8(0x00d0d30c)));
      if (m.u32(s + 0x4c) === 0) {
        m.w32(E - 0x28, X);
        m.w32(E - 0x2c, s);
        const t = u32(at(R, E - 0x30, 0x007ce640, m.u32(r + 8)));
        const ok = u32(at(R, E - 0x30, 0x007ee640, t, s, X));
        if ((ok & 0xff) !== 0) {
          if (m.u32(s + 0x9c) === 0) {                      // untested: the comp has one
            let q = u32(at(R, E - 0x2c, NEW, null, 0x10));
            if (q !== 0) {
              m.w32(q, 0x00ae4b14); m.w32(q + 8, 0); m.w32(q + 4, 0); m.w8(q + 0xc, 1);
            } else q = 0;
            m.w32(s + 0x9c, q);
          }
          at(R, E - 0x2c, 0x007edec0, m.u32(s + 0x9c), X);
        }
      }                                                     // untested: +0x4c set
      // vf 0x74 (009c58d0 here) is empty: eax stays the vftable read for the call
      const vt = m.u32(s);
      const r74 = vat(R, E - 0x28, s, 0x74);
      eax = r74 === undefined || r74 === null ? vt : u32(r74);
    });
    un();
    return eax;
  });
  // 007ce640: +0x5dc
  def(0x007ce640, 0, 'u32', (R, s) => R.m.u32(u32(s + 0x5dc)));
  // 007edec0 (thiscall; src; ret 4): +4, +8 and byte +0xc copied; eax = this
  def(0x007edec0, 1, 'u32', (R, s, x) => {
    const m = R.m;
    s = u32(s); x = u32(x);
    m.w32(s + 4, m.u32(x + 4));
    m.w32(s + 8, m.u32(x + 8));
    m.w8(s + 0xc, m.u8(x + 0xc));
    return s;
  });

  // 007ee640 (thiscall on the rule-set table; comp, out; ret 8): the entry
  // (vf +0x24, count i16 +8) whose +0x10 is comp; none: al = 0. Found: its
  // +4 list (count byte +0xc) is walked with a byte counter at E-8 (the
  // dword there, its upper bytes whatever the stack held, is the index):
  // an item whose +4 is the comp's year (+0x7c, kept at E-4) or 0 is copied
  // to out (+0xc, +0x10, byte +0x14 to out +4, +8, +0xc); none: 007ee3c0 /
  // 007edf40 make one. eax = (out +8 != 0) + 1.
  def(0x007ee640, 2, 'u32', (R, s, comp, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); comp = u32(comp); out = u32(out);
    let eax = entryEax(R), item = 0;
    for (let i = 0; i16(i) < i16(m.u16(s + 8)); i++) {
      eax = u32(vat(R, E - 0x20, s, 0x24, i));
      if (m.u32(eax + 0x10) === comp) { item = eax; break; }
    }
    if (item === 0) return lo(eax, 0);                      // untested
    const n = m.u8(item + 0xc);
    m.w8(E - 8, 0);
    const lst = u32(item + 4);
    let hit = false;
    if (i8(n) > 0) {
      for (;;) {
        const cx = m.u16(comp + 0x7c);
        const idx = m.u32(E - 8);
        m.w16(E - 4, cx);
        let e = u32(vat(R, E - 0x20, lst, 0x24, idx));
        if (m.u16(e + 4) === m.u16(E - 4)) { hit = true; break; }
        e = u32(vat(R, E - 0x20, lst, 0x24, idx));
        if (m.u16(e + 4) === 0) { hit = true; break; }
        const al = (m.u8(E - 8) + 1) & 0xff;               // untested: one item a season
        m.w8(E - 8, al);
        if (!(i8(al) < i8(m.u8(item + 0xc)))) break;
      }
    }
    if (hit) {
      const e = u32(vat(R, E - 0x20, lst, 0x24, m.u32(E - 8)));
      m.w32(out + 4, m.u32(e + 0xc));
      const v = m.u32(e + 0x10);
      m.w32(out + 8, v);
      m.w8(out + 0xc, m.u8(e + 0x14));
      return (v !== 0 ? 1 : 0) + 1;
    }
    // untested: no item for the year
    const yr = m.u16(comp + 0x7c);
    at(R, E - 0x28, 0x007ee3c0, s, item, yr, out);
    at(R, E - 0x24, 0x007edf40, item, m.u16(comp + 0x7c), out);
    return (m.u32(out + 8) !== 0 ? 1 : 0) + 1;
  });

  // ---- 007b6a90 (ACTUAL_COMP vf80; date; ret 4) -----------------------------
  // ebp frame with esp aligned down to 8 (A = (E - 4) & ~7); SEH at A-4.
  // Two dates D1 (A-0x20), D2 (A-0x18), both 1900-0. The season year +0x7c
  // becomes this year (last year unless the date is today), plus one unless
  // that is above the old one, then up to a multiple of the step (+0x89, from
  // +0x8a); then, a step (+0x89) at a time: D1 = the 28th of month +0x6b of
  // year +0x7c + +0x6c, plus 28 days; while vf 0xac says no, or (the date is
  // today) D1 is before today, or (otherwise) the conditions below hold.
  // The years pushed to 009773e0 carry the upper half of the register the
  // original adds in; on the paths day 231 takes it is 0 (the idiv's
  // remainder), elsewhere this port passes 0 there (untested).
  def(0x007b6a90, 1, 'u32', (R, s, pd) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7);
    s = u32(s); pd = u32(pd);
    const un = seh(R, A - 4, 0x00a79bd0);
    const D1 = u32(A - 0x20), D2 = u32(A - 0x18);
    m.w32(D1, VT_DATE); m.w16(D1 + 6, 0x76c); m.w16(D1 + 4, 0);
    m.w32(A - 4, 0);
    m.w32(D2, VT_DATE); m.w16(D2 + 6, 0x76c); m.w16(D2 + 4, 0);
    let ax = m.u16(YEAR);
    const old = m.u16(s + 0x7c);
    m.w8(A - 4, 1);
    if (!(m.u16(pd + 6) === ax && m.u16(pd + 4) === m.u16(DAY))) ax = (ax - 1) & 0xffff;   // untested: day 231 passes today
    m.w16(s + 0x7c, ax);
    if (!(ax > old)) m.w16(s + 0x7c, ax + 1);              // untested: above the old year
    const rem = () => {
      const a = m.u16(s + 0x7c) - m.u16(s + 0x8a);
      const d = i8(m.u8(s + 0x89));
      if (d === 0) throw new RangeError('007b6b34: integer divide by zero');
      return a % d;                                         // idiv: the remainder takes the dividend's sign
    };
    while (rem() !== 0) m.w16(s + 0x7c, m.u16(s + 0x7c) + 1);
    const step = () => m.w16(s + 0x7c, m.u16(s + 0x7c) + i8(m.u8(s + 0x89)));
    const before = (dy, dd, y, d) => (dy < y) || (dy === y && i16(dd) < i16(d));
    let eax = 0;
    withRegs(R, { esi: s, edi: pd }, () => {
      for (;;) {
        const y = (i8(m.u8(s + 0x6c)) + m.u16(s + 0x7c)) & 0xffff;
        at(R, A - 0x3c, 0x009773e0, D1, 0x1c, m.u8(s + 0x6b), y, 0);
        const p = u32(at(R, A - 0x30, 0x009761a0, D1, 0x1c));
        m.w16(D1 + 6, m.u16(p + 6));
        m.w16(D1 + 4, m.u16(p + 4));
        eax = u32(vat(R, A - 0x2c, s, 0xac));
        // the exit compares leave ax = this year over the upper half of vf 0xac's eax
        const exitEax = () => u32((eax & 0xffff0000) | m.u16(YEAR));
        if ((eax & 0xff) === 0) { step(); continue; }       // untested
        const yr = m.u16(YEAR), dy = m.u16(DAY);
        if (m.u16(pd + 6) === yr && m.u16(pd + 4) === dy) {
          if (before(m.u16(D1 + 6), m.u16(D1 + 4), yr, dy)) { step(); continue; }   // untested
          eax = exitEax();
          break;
        }
        // untested from here: the date is not today
        const lim = m.u32(m.u32(s + 0x80) + 0x28);
        const sy = m.u16(s + 0x7c);
        if (sy < m.u16(lim + 8) && sy < m.u16(pd + 6)) {
          const y2 = (i8(m.u8(s + 0x6e)) + sy) & 0xffff;
          at(R, A - 0x3c, 0x009773e0, D2, 1, m.u8(s + 0x6d), y2, 0);
          const q = u32(at(R, A - 0x30, 0x009761a0, pd, 0x23));
          if (before(m.u16(D2 + 6), m.u16(D2 + 4), m.u16(q + 6), m.u16(q + 4))) { step(); continue; }
        }
        const moon = u32(at(R, A - 0x2c, 0x00976160, D1)), mo = i8(moon);
        const dx = m.u16(DAY), cx = m.u16(YEAR);
        if (mo >= 6 && m.u8(s + 0x89) === 1 && cx === 0x7d3 && dx === 0) { eax = moon; break; }
        if (before(m.u16(D1 + 6), m.u16(D1 + 4), cx, dx)) {
          eax = u32(vat(R, A - 0x2c, s, 8));
          if (eax !== 0x18709 && eax !== 0x1870d) { step(); continue; }
        }
        const y3 = (i8(m.u8(s + 0x6e)) + m.u16(s + 0x7c)) & 0xffff;
        eax = u32(at(R, A - 0x3c, 0x009773e0, D2, 0x1c, m.u8(s + 0x6d), y3, 0));
        eax = u32((eax & 0xffff0000) | (m.u16(pd + 6) === m.u16(D2 + 6) ? m.u16(pd + 6) & 0xff00 : m.u16(pd + 6)));
        if (before(m.u16(D2 + 6), m.u16(D2 + 4), m.u16(pd + 6), m.u16(pd + 4))) { step(); continue; }
        break;
      }
    });
    un();
    return eax;
  });

  // ---- 007c3bb0 (thiscall on the comp's history; flag; ret 4) ---------------
  // SEH at E-4. With flag: a records object O (E-0x2d8: vftable 00c24a14,
  // +4 the comp's year, +8 a table 006e5b70 / 006e5e10) gets the comp's
  // +0x308 table (007c1a40) and is written to the history files (007d3c60
  // on 007ce2b0's object, its two arguments pushed before 007ce2b0). Then
  // +0x308 reset (007bc510), the rows rebuilt (007c1e50), each +0x18 item
  // with a club given to 0074fa20 from the last, the +0x18 and +8 lists
  // cleared (vf 0x18 (1, 1)).
  def(0x007c3bb0, 1, 'u32', (R, s, flag) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7a2eb);
    let eax;
    withRegs(R, { esi: s }, () => {
      if ((flag & 0xff) !== 0) {
        const O = u32(E - 0x2d8), T = u32(E - 0x2d0);
        m.w32(O, 0x00c24a14);
        at(R, E - 0x2e4, 0x006e5b70, T);
        const ax = m.u16(m.u32(s + 4) + 0x7c);
        m.w32(E - 4, 0);
        m.w16(E - 0x2d4, ax);
        at(R, E - 0x2e8, 0x007c1a40, T, u32(s + 0x308));
        m.w32(E - 0x2e4, O);
        m.w32(E - 0x2e8, u32(s + 0x5cc));
        const h = u32(at(R, E - 0x2ec, 0x007ce2b0, null));
        at(R, E - 0x2ec, 0x007d3c60, h, u32(s + 0x5cc), O);
        m.w32(E - 4, 0xffffffff);
        at(R, E - 0x2e4, 0x006e5e10, T);
        m.w32(O, 0x00ab534c);
      }                                                     // untested: flag 0
      at(R, E - 0x2e4, 0x007bc510, u32(s + 0x308));
      at(R, E - 0x2e4, 0x007c1e50, s);
      let di = (m.u16(s + 0x20) - 1) & 0xffff;
      while (i16(di) > -1) {
        const it = u32(vat(R, E - 0x2ec, u32(s + 0x18), 0x24, di));
        if (m.u32(it) !== 0) at(R, E - 0x2ec, 0x0074fa20, m.u32(it), m.u32(s + 4));
        di = (di - 1) & 0xffff;
      }
      vat(R, E - 0x2ec, u32(s + 0x18), 0x18, 1, 1);
      eax = u32(vat(R, E - 0x2ec, u32(s + 8), 0x18, 1, 1));
    });
    un();
    return eax;
  });

  // 0074fa20 (thiscall on a club; comp; ret 4): the entry of the +0xc0 list
  // (count byte +0xc8, vf +0x1c) that is comp is removed (vf +0x10 (k, 1,
  // 1)). The counter is the low byte of the slot where ecx was pushed
  // (E-4): the whole dword is the index.
  def(0x0074fa20, 1, 'u32', (R, s, comp) => {
    const m = R.m, E = R.sp;
    s = u32(s); comp = u32(comp);
    m.w32(E - 4, s);
    const n = m.u8(s + 0xc8);
    m.w8(E - 4, 0);
    if (i8(n) <= 0) return lo(entryEax(R), n);              // untested
    const L = u32(s + 0xc0);
    let eax;
    for (;;) {
      const k = m.u32(E - 4);
      eax = u32(vat(R, E - 0x1c, L, 0x1c, k));
      // vf 0x10 is entered with eax the entry just found
      if (m.u32(eax) === comp) { const e = eax; return u32(withRegs(R, { eax: e }, () => vat(R, E - 0x24, L, 0x10, k, 1, 1))); }
      const al = (m.u8(E - 4) + 1) & 0xff;                 // untested: the first is the comp
      m.w8(E - 4, al);
      if (!(i8(al) < i8(m.u8(s + 0xc8)))) return lo(eax, al);
    }
  });

  // 00750040 (the club's +0xc0 array vf 0x10, a function Ghidra did not
  // cut; k, keep, x; ret 0xc): entry k (a byte) of the 8-byte entries
  // removed, count byte +8. keep: the later entries move down one; else
  // the last is swapped in (007500c0) and removed through vf 0x10. eax:
  // the entry eax with al = keep, or the last loop's count - 1.
  def(0x00750040, 3, 'u32', (R, s, k, keep) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    let eax = lo(entryEax(R), keep);
    const ck = i8(k);
    if ((keep & 0xff) === 0) {                              // untested: unordered
      const n = m.u8(s + 8);
      if (ck !== i8(n) - 1) at(R, E - 0x10, 0x007500c0, s, u32(k), (n - 1) & 0xff);
      return u32(vat(R, E - 0x14, s, 0x10, (m.u8(s + 8) - 1) & 0xff, 1, 1));
    }
    for (let i = ck; i < i8(m.u8(s + 8)) - 1; i++) {
      const a = u32(m.u32(s + 4) + 8 * i);
      m.w32(a, m.u32(a + 8));
      m.w32(a + 4, m.u32(a + 0xc));
      eax = u32(i8(m.u8(s + 8)) - 1);
    }
    m.w8(s + 8, m.u8(s + 8) - 1);
    return eax;
  });

  // 004c4830 (thiscall; src; ret 4): a record's fields copied (+8, +0xa,
  // +0xc, +0x18 .. +0x24, byte +0x28, +0x2c, +0x30, bytes +0x34, +0x35,
  // +0x38); eax = this
  const REC_COPY = [[8, 2], [0xa, 2], [0xc, 4], [0x18, 4], [0x1c, 4], [0x20, 4], [0x24, 4], [0x28, 1], [0x2c, 4],
    [0x30, 4], [0x34, 1], [0x35, 1], [0x38, 4]];
  function copy(m, d, x, list) {
    for (const [o, w] of list) {
      if (w === 4) m.w32(u32(d + o), m.u32(u32(x + o)));
      else if (w === 2) m.w16(u32(d + o), m.u16(u32(x + o)));
      else m.w8(u32(d + o), m.u8(u32(x + o)));
    }
  }
  def(0x004c4830, 1, 'u32', (R, s, x) => { copy(R.m, u32(s), u32(x), REC_COPY); return u32(s); });

  // 007c1a40 (thiscall; src; ret 4): the history table's copy assignment:
  // the plain fields copied, the seven records at +0x3c, +0x7c, +0xc4,
  // +0x100, +0x1b4, +0x240, +0x288 by 004c4830; eax = this
  const D = (o, n) => Array.from({ length: n }, (_, k) => [o + 4 * k, 4]);
  const TAB_COPY = [
    [D(0, 0xf), 0x3c], [[[0x78, 4]], 0x7c], [[[0xb8, 4], [0xbc, 4], [0xc0, 4]], 0xc4], [[], 0x100],
    [[[0x13c, 4], [0x146, 2], [0x144, 2], [0x14e, 2], [0x14c, 2], [0x150, 4], [0x154, 4], [0x15e, 2], [0x15c, 2],
      [0x166, 2], [0x164, 2], [0x168, 4], [0x16c, 4], [0x176, 2], [0x174, 2], [0x17e, 2], [0x17c, 2], [0x180, 4],
      [0x184, 4], [0x18e, 2], [0x18c, 2], [0x196, 2], [0x194, 2], [0x198, 4], ...D(0x19c, 4), [0x1ac, 1], [0x1b0, 4]], 0x1b4],
    [[...D(0x1f0, 4), ...D(0x200, 5), ...D(0x214, 4), ...D(0x224, 4), [0x23a, 2], [0x238, 2], [0x23c, 4]], 0x240],
    [[[0x282, 2], [0x280, 2], [0x284, 4]], 0x288],
  ];
  def(0x007c1a40, 1, 'u32', (R, s, x) => {
    const m = R.m, E = R.sp;
    s = u32(s); x = u32(x);
    for (const [fields, rec] of TAB_COPY) {
      copy(m, s, x, fields);
      at(R, E - 0xc, 0x004c4830, u32(s + rec), u32(x + rec));
    }
    return s;
  });

  // 007c1e50 (thiscall on the history): the +0x5d0 rows cleared (vf 0x18
  // (1, 1)); for each +0x18 item (count i16 +0x20; counter dword at E-8,
  // the history at E-4) with a club, a 0x34-byte row (the club, its +0x20,
  // four dates from the item's +0x28 / +0x34 .. +0x64) appended (vf 4);
  // then the rows (count i16 +8 of +0x5d0, 2 or more) sorted by the
  // clubs' +8 (qsort with 007bf130).
  def(0x007c1e50, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const rows = u32(s + 0x5d0);
    m.w32(E - 4, s);
    vat(R, E - 0x20, rows, 0x18, 1, 1);
    m.w32(E - 8, 0);
    let eax;
    if (i16(m.u16(s + 0x20)) > 0) {
      for (;;) {
        const k = m.u32(E - 8);
        const t = u32(m.u32(E - 4));
        const it = u32(vat(R, E - 0x20, u32(t + 0x18), 0x24, k));
        if (it !== 0 && m.u32(it) !== 0) {
          const p = u32(at(R, E - 0x20, NEW, null, 0x34));
          if (p !== 0) {
            for (const o of [8, 0x14, 0x20, 0x2c]) { m.w32(p + o, VT_DATE); m.w16(p + o + 6, 0x76c); m.w16(p + o + 4, 0); }
            m.w32(p, m.u32(it));
            m.w16(p + 4, m.u16(it + 0x20));
            m.w16(p + 0xe, m.u16(it + 0x2a)); m.w16(p + 0xc, m.u16(it + 0x28));
            m.w16(p + 0x10, m.u16(it + 0x34));
            m.w16(p + 0x1a, m.u16(it + 0x3e)); m.w16(p + 0x18, m.u16(it + 0x3c));
            m.w16(p + 0x1c, m.u16(it + 0x48));
            m.w16(p + 0x26, m.u16(it + 0x52)); m.w16(p + 0x24, m.u16(it + 0x50));
            m.w16(p + 0x28, m.u16(it + 0x5c));
            m.w16(p + 0x32, m.u16(it + 0x66)); m.w16(p + 0x30, m.u16(it + 0x64));
            vat(R, E - 0x20, rows, 4, p);
          }                                                 // untested: no memory
        }                                                   // untested: an item without a club
        eax = u32(k + 1);
        m.w32(E - 8, eax);
        if (!(i16(eax) < i16(m.u16(u32(m.u32(E - 4)) + 0x20)))) break;
      }
    }
    eax = m.u32(rows + 4);
    if (eax !== 0) {
      const n = i16(m.u16(rows + 8));
      if (n >= 2) at(R, E - 0x28, QSORT, null, eax, u32(n), 4, 0x007bf130);
    }
    return eax;
  });
  // 007bf130 (cdecl qsort comparator): (**a)'s +8 less (**b)'s +8
  def(0x007bf130, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    return u32(m.u32(u32(m.u32(m.u32(u32(a))) + 8)) - m.u32(u32(m.u32(m.u32(u32(b))) + 8)));
  });

  // 007ce2b0 (no arguments; its caller's two pushes stay for 007d3c60):
  // the registry value of key 00d0d30c, kept at 00d55404 on first use
  // (guard bit 1 of 00d55408); its +8. SEH at E-4.
  def(0x007ce2b0, 0, 'u32', R => {
    const m = R.m, E = R.sp;
    const un = seh(R, E - 4, 0x00a7a9fe);
    let r;
    if ((m.u8(0x00d55408) & 1) === 0) {
      m.w32(0x00d55408, m.u32(0x00d55408) | 1);
      m.w32(E - 4, 0);
      r = u32(at(R, E - 0x14, REG, null, m.u8(0x00d0d30c)));
      m.w32(0x00d55404, r);
    } else r = m.u32(0x00d55404);                           // untested: made before
    un();
    return m.u32(r + 8);
  });
  // 007d3c60 (thiscall; a, b; ret 8): 007d36c0 on +0x3484 with (a, b, 0)
  def(0x007d3c60, 2, 'u32', (R, s, a, b) => u32(at(R, R.sp - 0x10, 0x007d36c0, u32(s + 0x3484), a, b, 0)));

  // ---- 007d36c0: a history record written to the two files -----------------
  // (thiscall on the history files; pos, rec, done; ret 0xc). SEH at E-4;
  // two FILE_STREAMs S1 (E-0x448, the index) and S2 (E-0x884, the data); a
  // local L (E-0x89c: vftable 00becc2c, +4, +8, +0xc = -1). Each file opens
  // (009750a0: folder this, name +0xc / +0x48, the type by value from +0x88
  // at E-0x8c8, mode 5, version 1; the slot E-0x88c keeps its address).
  // Without done: the index's entry *pos (-1: the index is read (007d1d70)
  // and *pos its length / 8) is read or written into L; then the data file:
  // L's +4 / +8 (or done's) give where rec goes (rec vf1 writes it; a -1
  // link closes the chain). Ends: S2 closed; without done, L written back
  // and S1 closed; both destroyed. Paths day 231 does not take are untested.
  def(0x007d36c0, 3, 'u32', (R, s, pos, rec, done) => {
    const m = R.m, E = R.sp;
    s = u32(s); pos = u32(pos); rec = u32(rec); done = u32(done);
    const un = seh(R, E - 4, 0x00a7afa1);
    const S1 = u32(E - 0x448), S2 = u32(E - 0x884), L = u32(E - 0x89c), V = u32(E - 0x8c8);
    const F = 0xffffffff;
    const A0 = E - 0x8b0, A1 = E - 0x8b4;
    const ok = r => (u32(r) & 0xff) !== 0;
    const seek = (S, off) => ok(at(R, A1, 0x00975440, S, u32(off)));
    const tell = S => u32(at(R, A0, 0x00975490, S));
    const len = S => u32(at(R, A0, 0x00974760, S));
    const recWrite = S => ok(vat(R, A1, rec, 4, S));
    const open = (S, name) => {
      m.w32(E - 0x8b0, 0); m.w32(E - 0x8b4, 1); m.w32(E - 0x8b8, 5);
      m.w32(V, 0x00ab534c); m.w32(V, 0x00ab60ac);
      m.w32(V + 4, m.u32(s + 0x88)); m.w32(V + 8, m.u32(s + 0x8c));
      m.w32(E - 0x88c, V);
      m.w16(V + 0xc, m.u16(s + 0x90));
      m.w32(E - 0x8cc, u32(s + name)); m.w32(E - 0x8d0, s);
      const sp = R.sp;
      R.sp = u32(E - 0x8d4);
      try { return ok(R.call(0x009750a0, S, s, u32(s + name), V, 5, 1, 0)); } finally { R.sp = sp; }
    };
    let eax = 0;
    withRegs(R, { ebx: 0, esi: s, edi: F }, () => {
      at(R, A0, 0x00401110, S1);
      m.w32(E - 4, 0);
      at(R, A0, 0x00401110, S2);
      m.w32(L, 0x00becc2c); m.w32(L + 4, F); m.w32(L + 8, F);
      m.w8(E - 4, 2);
      m.w32(L + 0xc, F);
      let bp = done;
      // returns 'end' (destroy only), 'close1' (S1 closed first) or 'data'
      const index = () => {
        bp = L;
        if (!open(S1, 0xc)) return 'end';                  // untested
        if (m.u32(pos) === F) {
          withRegs(R, { ebp: L }, () => at(R, A1, 0x007d1d70, s, S1));
          const p = tell(S1) | 0;
          m.w32(pos, u32((p < 0 ? p + 7 : p) >> 3));
          m.w32(E - 0x898, F); m.w32(E - 0x894, F);
          if (!ok(vat(R, A1, L, 4, S1))) return 'end';     // untested
        } else {                                            // untested: the index has the entry
          if (!seek(S1, u32(m.u32(pos) << 3))) return 'end';
          if (!ok(vat(R, A1, L, 8, S1))) return 'end';
          if (m.u32(L + 8) === F) {
            m.w32(E - 0x888, u32(m.u32(pos) << 3));
            at(R, E - 0x8bc, 0x006c96e0, u32(s + 0x98), u32(E - 0x888), 1, 1);
          }
        }
        if (!seek(S1, u32(tell(S1) - 8))) return 'end';    // untested: the seek fails
        return 'data';
      };
      const data = () => {
        if (!open(S2, 0x48)) return 'close1';               // untested
        const lp = u32(bp + 4), np = u32(bp + 8);
        const eax0 = m.u32(lp);
        const fresh = () => {                               // 7d3a99 / 7d38b7: at the end of the file
          if (!seek(S2, len(S2))) return 'end';
          const p = tell(S2);
          m.w32(np, p); m.w32(lp, p);
          if (!recWrite(S2)) return 'end';
          tell(S2);
          if (!ok(at(R, A1, 0x00974440, S2, F))) return 'end';
          return 'ok';
        };
        let r;
        if (eax0 === F && m.u32(np) === F) r = fresh();
        else if (eax0 !== F && m.u32(np) === F) {           // untested
          if (!seek(S2, eax0)) return 'end';
          if (!recWrite(S2)) return 'end';
          m.w32(np, m.u32(lp));
          r = 'ok';
        } else {                                            // untested from here
          const nx = m.u32(np);
          m.w32(E - 0x88c, nx);
          if ((nx | 0) <= -1 || (nx | 0) >= (len(S2) | 0) || (nx | 0) < (m.u32(lp) | 0)) r = fresh();
          else {
            if (!seek(S2, nx)) return 'end';
            if (!seek(S2, u32(tell(S2) + m.u32(s + 0x94)))) return 'end';
            if (!ok(at(R, A1, 0x00974210, S2, u32(E - 0x890)))) return 'end';
            const link = m.u32(E - 0x890);
            if (link !== F) {
              if (!seek(S2, link)) return 'end';
              if (!recWrite(S2)) return 'end';
              m.w32(np, m.u32(E - 0x890));
            } else {
              if (!seek(S2, len(S2))) return 'end';
              m.w32(E - 0x890, tell(S2));
              if (!recWrite(S2)) return 'end';
              if (!ok(at(R, A1, 0x00974440, S2, F))) return 'end';
              if (!seek(S2, u32(m.u32(s + 0x94) + m.u32(np)))) return 'end';
              if (!ok(at(R, A1, 0x00974440, S2, m.u32(E - 0x890)))) return 'end';
              m.w32(np, m.u32(E - 0x890));
            }
            r = 'ok';
          }
        }
        if (r !== 'ok') return r;
        at(R, A0, 0x00975390, S2);
        if (done !== 0) return 'end';                       // untested
        if (!ok(vat(R, A1, L, 4, S1))) return 'end';       // untested
        return 'close1';
      };
      let st = done === 0 ? index() : 'data';
      if (st === 'data') st = withRegs(R, { ebp: bp }, data);
      if (st === 'close1') at(R, A0, 0x00975390, S1);
      m.w8(E - 4, 0);
      m.w32(L, 0x00ab534c);
      at(R, A0, 0x00401170, S2);
      m.w32(E - 4, F);
      eax = u32(at(R, A0, 0x00401170, S1));
    });
    un();
    return eax;
  });

  // 007d1d70 (thiscall on the history files; stream; ret 4): the index
  // read once (+0xa8 set after): from the start, each 8-byte entry into a
  // local (A-0x1c: vftable 00becc2c, read by its vf2) whose +8 is -1 is
  // kept in the free list +0x98 (unless already there, by the functor at
  // A-0x24) with its position. Then the stream goes to the list's first
  // (vf 0x24 (0), removed: vf 0x10 (0, 1, 0)) or to the end. ebp frame
  // aligned (A = (E - 4) & ~7); SEH at A-4.
  def(0x007d1d70, 1, 'u32', (R, s, st) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7);
    s = u32(s); st = u32(st);
    const un = seh(R, A - 4, 0x00a7ad48);
    const L = u32(A - 0x1c), F = 0xffffffff;
    m.w32(A - 0x28, s);
    m.w32(L, 0x00becc2c); m.w32(L + 4, F); m.w32(L + 8, F);
    m.w32(A - 4, 0);
    let eax;
    if (m.u8(s + 0xa8) === 0) {
      m.w32(A - 0x2c, 0);
      vat(R, A - 0x40, st, 8, 0);
      while ((u32(vat(R, A - 0x40, L, 8, st)) & 0xff) !== 0) {   // untested: the index is empty on day 231
        if (m.u32(L + 8) === F) {
          const lst = u32(s + 0x98);
          m.w32(A - 0x24, 0x00ae2b30); m.w32(A - 0x20, u32(A - 0x2c));
          let found = false;
          if (m.u32(s + 0x9c) !== 0) {
            const n = (m.u32(lst + 8) - 1) | 0;
            for (let i = 0; i <= n; i++) {
              if ((u32(vat(R, A - 0x40, u32(A - 0x24), 0, u32(m.u32(lst + 4) + 4 * i))) & 0xff) !== 0) { found = true; break; }
            }
          }
          if (!found) vat(R, A - 0x40, lst, 4, m.u32(A - 0x2c));
        }
        m.w32(A - 0x2c, u32(vat(R, A - 0x3c, st, 0xc)));
      }
      m.w8(s + 0xa8, 1);
    }
    if (m.u32(s + 0xa0) !== 0) {                            // untested
      const lst = u32(s + 0x98);
      const v = u32(vat(R, A - 0x40, lst, 0x24, 0));
      vat(R, A - 0x40, st, 8, v);
      eax = u32(vat(R, A - 0x48, lst, 0x10, 0, 1, 0));
    } else {
      const n = u32(at(R, A - 0x3c, 0x00974760, st));
      eax = u32(vat(R, A - 0x40, st, 8, n));
    }
    un();
    return eax;
  });

  // 00974760 (thiscall on a FILE_STREAM): the file's length less the
  // header (none when +0x430 is set, else the i16 +0x42e): the position
  // kept (vf 0xc), fseek to the end, ftell, the position put back (vf 8);
  // -1 without a file
  def(0x00974760, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    if (m.u32(s + 0xc) === 0) return 0xffffffff;            // untested
    const pos = u32(vat(R, E - 0x10, s, 0xc));
    R.fseek(m.u32(s + 0xc), 0, 2);
    const n = u32(R.env.ftell(m.u32(s + 0xc)));
    vat(R, E - 0x14, s, 8, pos);
    const hdr = m.u8(s + 0x430) !== 0 ? 0 : i16(m.u16(s + 0x42e));
    return u32(n - hdr);
  });
  // 008b5e60 (thiscall; stream; ret 4): +4 and +8 written (00974440); 1 / 0
  def(0x008b5e60, 1, 'u32', (R, s, st) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    if ((u32(at(R, E - 0x10, 0x00974440, st, m.u32(s + 4))) & 0xff) === 0) return 0;   // untested
    if ((u32(at(R, E - 0x10, 0x00974440, st, m.u32(s + 8))) & 0xff) === 0) return 0;   // untested
    return 1;
  });
  // 007c3620 (COMP_RECORDS_HISTORY vf1; stream; ret 4): the u16 +4 written
  // (00974410), then the records +8 (007c2b50 (stream, -1, 0, 0)); al: both
  // done
  def(0x007c3620, 1, 'u32', (R, s, st) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const r = u32(at(R, E - 0x10, 0x00974410, st, m.u16(s + 4)));
    if ((r & 0xff) === 0) return r;                         // untested
    const r2 = u32(at(R, E - 0x1c, 0x007c2b50, u32(s + 8), st, 0xffffffff, 0, 0));
    return lo(r2, (r2 & 0xff) !== 0 ? 1 : 0);
  });

  // ---- the array element deleters (vf 0x28 of the arrays below) -------------
  // (thiscall; slot; ret 4): the object in the slot destroyed (dtor), freed,
  // and (clear) the slot cleared. eax: the free's result (the entry eax when
  // the slot is empty).
  // d: the bytes of its saved registers (esi; and edi, the slot, when it
  // clears it)
  function slotDel(dtor, clear) {
    const d = clear ? 8 : 4;
    return (R, _, pp) => {
      const m = R.m, E = R.sp;
      pp = u32(pp);
      const p = m.u32(pp);
      if (p === 0) return entryEax(R);                      // untested
      saveReg(R, u32(E - 4), 'esi');
      if (clear) saveReg(R, u32(E - 8), 'edi');
      const r = withRegs(R, clear ? { esi: p, edi: pp } : { esi: p }, () => {
        at(R, E - d - 4, dtor, p);
        return u32(at(R, E - d - 8, DEL, null, p));
      });
      if (clear) m.w32(pp, 0);
      return r;
    };
  }
  def(0x007c4330, 1, 'u32', slotDel(0x007c4360, true));
  def(0x007ecea0, 1, 'u32', slotDel(0x007e1a80, true));
  def(0x00818480, 1, 'u32', slotDel(0x00804210, false));
  // 007c4360: the row's four dates' vftables (00ab53bc at +0x24 .. +0x68)
  def(0x007c4360, 0, 'u32', (R, s) => {
    for (const o of [0x68, 0x60, 0x54, 0x4c, 0x40, 0x38, 0x2c, 0x24]) R.m.w32(u32(s + o), VT_DATE);
    return VT_DATE;
  });
  // 007e1a80: +0xc freed; vftable 00ab53bc. SEH at E-4.
  def(0x007e1a80, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7beb8);
    m.w32(E - 4, 0);
    pushed(R, E, s, 'esi');
    let eax = m.u32(s + 0xc);
    if (eax !== 0) eax = u32(at(R, E - 0x1c, DEL, null, eax));   // untested
    m.w32(s, VT_DATE);
    un();
    return eax;
  });
  // 007e14c0: +0xc and +8 freed
  def(0x007e14c0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    let eax = m.u32(s + 0xc);
    if (eax !== 0) eax = u32(at(R, E - 0xc, DEL, null, eax));
    const b = m.u32(s + 8);
    if (b !== 0) eax = u32(at(R, E - 0xc, DEL, null, b));
    return eax;
  });
  // 007e8e10: vftables 00ab534c at +8 and +0
  def(0x007e8e10, 0, 'u32', (R, s) => {
    R.m.w32(u32(s + 8), 0x00ab534c);
    R.m.w32(u32(s), 0x00ab534c);
    return entryEax(R);
  });

  // ---- the stage destructors -----------------------------------------------
  // the scalar deleting destructors (thiscall; flags; ret 4): dtor, then
  // freed when bit 0; eax = this
  function delDtor(dtor) {
    return (R, s, fl) => {
      const E = R.sp;
      s = u32(s);
      saveReg(R, u32(E - 4), 'esi');
      withRegs(R, { esi: s }, () => at(R, E - 8, dtor, s));
      if ((fl & 1) !== 0) at(R, E - 0xc, DEL, null, s);
      return s;
    };
  }
  def(0x007b8cf0, 1, 'u32', delDtor(0x00815d40));   // CUP_STAGE
  def(0x00817580, 1, 'u32', delDtor(0x008175a0));   // CUP_SETTINGS
  def(0x0081eb80, 1, 'u32', delDtor(0x0081dd50));   // GROUP_STAGE
  def(0x0081f0f0, 1, 'u32', delDtor(0x0081eb10));   // GROUP_SETTINGS
  def(0x0046ded0, 1, 'u32', delDtor(0x007ed150));   // LEAGUE_STAGE
  def(0x007ed940, 1, 'u32', delDtor(0x007ed280));   // LEAGUE_SETTINGS
  def(0x007e8df0, 1, 'u32', delDtor(0x007e8e10));

  // the pointer arrays' destructors, two shapes (SEH at E-4 each):
  //  derived (vt, base): vftable vt; when there is a buffer (+4) each of
  //   the count's slots goes to vf 0x28 (this) and is cleared, the buffer
  //   freed; the count cleared (and +0xc when zc); then the base's.
  //  base (vt, vt2): the same with vftable vt; then the count cleared,
  //   vftable vt2, the buffer (if any still) freed, the count cleared.
  // The count is a byte (w 8) or a short (w 16). eax: the last call's.
  // z: the register that holds 0 through the body and is saved before esi
  //  (none in the derived ones of a byte count without +0xc); the loop's
  //  offset is in ebp, or in ebx where z is ebp. E1: esp + 4 of the body
  //  (the slot the next push goes to).
  function arrSlots(R, s, w, E1, z) {
    const m = R.m, off = z === 'ebp' ? 'ebx' : 'ebp';
    let eax = 0;
    if (m.u32(s + 4) === 0) return eax;
    saveReg(R, u32(E1), 'edi');
    const cnt = () => (w === 8 ? i8(m.u8(s + 8)) : i16(m.u16(s + 8)));
    if (cnt() > 0) saveReg(R, u32(E1 - 4), off);
    for (let i = 0; i < cnt(); i++) {
      eax = u32(withRegs(R, { edi: i, [off]: 4 * i }, () => vat(R, u32(E1 - 0xc), s, 0x28, u32(m.u32(s + 4) + 4 * i))));
      m.w32(u32(m.u32(s + 4) + 4 * i), 0);
    }
    const b = m.u32(s + 4);
    if (b !== 0) { eax = u32(ifree(R, u32(E1 - 4), b)); m.w32(s + 4, 0); }
    return eax;
  }
  const setCnt = (m, s, w, o) => (w === 8 ? m.w8(u32(s + o), 0) : m.w16(u32(s + o), 0));
  // (ra: where its last call returns to; z as above)
  function derived(handler, vt, base, w, zc, ra) {
    const z = w === 16 ? 'ebp' : zc ? 'ebx' : null, d = z ? 0x18 : 0x14;
    return (R, s) => {
      const m = R.m, E = R.sp;
      s = u32(s);
      const un = seh(R, E - 4, handler);
      pushed(R, E, s, ...(z ? [z, 'esi'] : ['esi']));
      m.w32(s, vt);
      m.w32(E - 4, 0);
      const eax = withRegs(R, z ? { [z]: 0, esi: s } : { esi: s }, () => {
        arrSlots(R, s, w, u32(E - d - 4), z);
        setCnt(m, s, w, 8);
        if (zc) setCnt(m, s, w, 0xc);
        m.w32(E - 4, 0xffffffff);
        m.w32(u32(E - d - 4), ra);
        return u32(at(R, E - d - 4, base, s));
      });
      un();
      return eax;
    };
  }
  function base(handler, vt, vt2, w, free) {
    const z = w === 16 ? 'ebp' : 'ebx';
    return (R, s) => {
      const m = R.m, E = R.sp;
      s = u32(s);
      const un = seh(R, E - 4, handler);
      pushed(R, E, s, z, 'esi');
      m.w32(s, vt);
      m.w32(E - 4, 0);
      let eax = withRegs(R, { [z]: 0, esi: s }, () => arrSlots(R, s, w, u32(E - 0x1c), z));   // untested: the derived one emptied it
      const b = m.u32(s + 4);
      setCnt(m, s, w, 8);
      m.w32(s, vt2);
      if (b !== 0) { eax = u32(at(R, E - 0x20, free, null, b)); m.w32(s + 4, 0); }   // untested
      setCnt(m, s, w, 8);
      un();
      return b === 0 ? b : eax;
    };
  }
  const FREE_I = 0x00a3ff52;
  // derived, byte count
  def(0x00817240, 0, 'u32', derived(0x00a7e3b8, 0x00c28cc8, 0x00816600, 8, false, 0x008172d4));
  def(0x00803e20, 0, 'u32', derived(0x00a7d9c8, 0x00c2878c, 0x00803050, 8, false, 0x00803eb4));
  def(0x008172f0, 0, 'u32', derived(0x00a7e3d8, 0x00c28cf8, 0x008166b0, 8, false, 0x00817384));
  def(0x008173a0, 0, 'u32', derived(0x00a7e3f8, 0x00c28d28, 0x00816760, 8, false, 0x00817434));
  def(0x0081db30, 0, 'u32', derived(0x00a7e7c8, 0x00c28fec, 0x0046b850, 8, false, 0x0081dbc4));
  def(0x007ec960, 0, 'u32', derived(0x00a7c348, 0x00c26e6c, 0x007ba250, 8, false, 0x007ec9f4));
  def(0x0081da80, 0, 'u32', derived(0x00a7e7a8, 0x00c2904c, 0x0081d320, 8, false, 0x0081db14));
  // derived, byte count, +0xc cleared too
  def(0x007ecf90, 0, 'u32', derived(0x00a7c3e8, 0x00c26efc, 0x007ec8c0, 8, true, 0x007ed01e));
  def(0x007ec8c0, 0, 'u32', derived(0x00a7c328, 0x00c26ecc, 0x007eb920, 8, true, 0x007ec94e));
  // derived, short count, +0xc cleared too
  def(0x0046d740, 0, 'u32', derived(0x00a47fc8, 0x00ae5c8c, 0x0046cb50, 16, true, 0x0046d7cf));
  def(0x0046cb50, 0, 'u32', derived(0x00a47e48, 0x00ae5aac, 0x0046b430, 16, true, 0x0046cbdf));
  // base, byte count
  def(0x00816600, 0, 'u32', base(0x00a7e2f8, 0x00c28bfc, 0x00c28a5c, 8, FREE_I));
  def(0x00803050, 0, 'u32', base(0x00a7d8b8, 0x00c286cc, 0x00c285b0, 8, FREE_I));
  def(0x008166b0, 0, 'u32', base(0x00a7e318, 0x00c28c2c, 0x00c28a88, 8, FREE_I));
  def(0x00816760, 0, 'u32', base(0x00a7e338, 0x00c28c5c, 0x00c28ab4, 8, FREE_I));
  def(0x007ba250, 0, 'u32', base(0x00a79db8, 0x00c21694, 0x00c214b0, 8, FREE_I));
  def(0x007eb920, 0, 'u32', base(0x00a7c278, 0x00c26c7c, 0x00c26aac, 8, FREE_I));
  def(0x0081d320, 0, 'u32', base(0x00a7e708, 0x00c28f04, 0x00c28e28, 8, FREE_I));
  def(0x0046b850, 0, 'u32', base(0x00a47cf8, 0x00ae55cc, 0x00adb8c4, 8, FREE_I));
  // base, short count
  def(0x0046b430, 0, 'u32', base(0x00a47c38, 0x00ae54dc, 0x00ae4fc8, 16, FREE_I));

  // the STAGE base's tail shared by the three stages: vftables 00ae56bc
  // (+0), 00ae54b0 (+0xc), its +0x10 buffer freed, byte +0x14 cleared
  function stageTail(R, s, sp) {
    const m = R.m;
    m.w32(s, 0x00ae56bc);
    const b = m.u32(s + 0x10);
    m.w32(s + 0xc, 0x00ae54b0);
    if (b !== 0) { ifree(R, sp, b); m.w32(s + 0x10, 0); }  // untested
    m.w8(s + 0x14, 0);
  }
  // 00815d40 (CUP_STAGE): vftable 00c215e4; +0x20 freed; the +0x28 table
  // (one buffer per round, the count byte +0x14 of +0x1c) freed; +0x1c
  // deleted (vf0 (1)); the STAGE tail
  def(0x00815d40, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7e288);
    pushed(R, E, s, 'esi');
    m.w32(s, 0x00c215e4);
    m.w32(E - 4, 0);
    withRegs(R, { esi: s }, () => {
    if (m.u32(s + 0x20) !== 0) at(R, E - 0x1c, DEL, null, m.u32(s + 0x20));
    if (m.u32(s + 0x28) !== 0) {
      saveReg(R, u32(E - 0x18), 'ebx');
      for (let bl = 0; i8(bl) < i8(m.u8(m.u32(s + 0x1c) + 0x14)); bl = (bl + 1) & 0xff) {
        at(R, E - 0x20, DEL, null, m.u32(u32(m.u32(s + 0x28) + 4 * i8(bl))));
      }
      at(R, E - 0x20, DEL, null, m.u32(s + 0x28));
    }
    const c = m.u32(s + 0x1c);
    if (c !== 0) vat(R, E - 0x1c, c, 0, 1);
    stageTail(R, s, u32(E - 0x1c));
    });
    un();
    return 0;
  });
  // 008175a0 (CUP_SETTINGS): vftable 00c28db8; +0x3c array (008173a0);
  // the +0x30 and +0x24 buffers (+0x34, +0x28; vftables 00c289e0,
  // 00c289b4) freed and their short counts cleared; +0x18 (008172f0), +0xc
  // (00817240) arrays; vftable 00c267a8
  def(0x008175a0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7e464);
    pushed(R, E, s, 'ebx', 'esi', 'edi');
    m.w32(s, 0x00c28db8);
    m.w32(E - 4, 4);
    withRegs(R, { esi: s }, () => at(R, E - 0x20, 0x008173a0, u32(s + 0x3c)));
    // from here ebx is 0 and edi the free import's target
    const eax = withRegs(R, { ebx: 0, esi: s, edi: m.u32(0x00ab51dc) }, () => {
    let b = m.u32(s + 0x34);
    m.w32(s + 0x30, 0x00c289e0);
    if (b !== 0) { ifree(R, E - 0x24, b); m.w32(s + 0x34, 0); }   // untested
    m.w16(s + 0x38, 0);
    b = m.u32(s + 0x28);
    m.w32(s + 0x24, 0x00c289b4);
    if (b !== 0) { ifree(R, E - 0x24, b); m.w32(s + 0x28, 0); }   // untested
    m.w16(s + 0x2c, 0);
    m.w8(E - 4, 1);
    at(R, E - 0x20, 0x008172f0, u32(s + 0x18));
    m.w8(E - 4, 0);
    return u32(at(R, E - 0x20, 0x00817240, u32(s + 0xc)));
    });
    m.w32(s, 0x00c267a8);
    un();
    return eax;
  });
  // 00804210 (a cup round): +0x68 array (00803e20); +0x58 (vftable
  // 00c28584) buffer +0x5c freed, byte +0x60 cleared; dates' vftables at
  // +0x10, +4
  def(0x00804210, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7da21);
    pushed(R, E, s, 'esi');
    m.w32(E - 4, 2);
    withRegs(R, { esi: s }, () => at(R, E - 0x18, 0x00803e20, u32(s + 0x68)));
    const b = m.u32(s + 0x5c);
    m.w32(s + 0x58, 0x00c28584);
    if (b !== 0) { ifree(R, E - 0x1c, b); m.w32(s + 0x5c, 0); }
    m.w8(s + 0x60, 0);
    m.w32(s + 0x10, VT_DATE);
    m.w32(s + 4, VT_DATE);
    un();
    return VT_DATE;
  });
  // 0081dd50 (GROUP_STAGE): vftable 00c2907c; the +0x20 array of
  // GROUP_TEAMs (count at -4: vf0 (3) of the first, or freed when 0);
  // +0x1c deleted (vf0 (1)); +0x28 array (0081db30); the STAGE tail
  def(0x0081dd50, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7e7f3);
    pushed(R, E, s, 'ebx', 'esi');
    m.w32(s, 0x00c2907c);
    m.w32(E - 4, 1);
    withRegs(R, { ebx: 0, esi: s }, () => {
    const a = m.u32(s + 0x20);
    if (a !== 0) {
      if (m.u32(a - 4) !== 0) vat(R, E - 0x20, a, 0, 3);
      else at(R, E - 0x20, DEL, null, u32(a - 4));          // untested
    }
    const c = m.u32(s + 0x1c);
    if (c !== 0) vat(R, E - 0x20, c, 0, 1);
    m.w8(E - 4, 0);
    at(R, E - 0x1c, 0x0081db30, u32(s + 0x28));
    stageTail(R, s, u32(E - 0x20));
    });
    un();
    return 0;
  });
  // 00819490 (GROUP_TEAM vf0; flags; ret 4): bit 2: the array (count at
  // -4) destroyed element by element (0081afc0, 0xc bytes each), the block
  // freed when bit 1, eax the block; else one element.
  def(0x00819490, 1, 'u32', (R, s, fl) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    if ((fl & 2) !== 0) {
      const blk = u32(s - 4);
      at(R, E - 0x20, VEC_DTOR, null, s, 0xc, m.u32(blk), 0x0081afc0);
      if ((fl & 1) !== 0) at(R, E - 0x14, DEL, null, blk);
      return blk;
    }
    at(R, E - 0xc, 0x0081afc0, s);                          // untested
    if ((fl & 1) !== 0) at(R, E - 0x10, DEL, null, s);      // untested
    return s;
  });
  // 0081eb10 (GROUP_SETTINGS): vftable 00c2911c; +0x1c, +0x20 deleted
  // (vf0 (1)); +0xc array (0081da80); vftable 00c267a8
  def(0x0081eb10, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7e883);
    pushed(R, E, s, 'esi');
    m.w32(s, 0x00c2911c);
    m.w32(E - 4, 1);
    for (const o of [0x1c, 0x20]) {
      const c = m.u32(s + o);
      if (c !== 0) vat(R, E - 0x1c, c, 0, 1);               // untested
    }
    m.w8(E - 4, 0);
    const eax = u32(withRegs(R, { esi: s }, () => at(R, E - 0x18, 0x0081da80, u32(s + 0xc))));
    m.w32(s, 0x00c267a8);
    un();
    return eax;
  });
  // 007ed150 (LEAGUE_STAGE): vftable 00ae5e6c; the +0x1c array of 0x48-byte
  // items (count at -4, 007e14c0 each) and its block freed; +0x24 deleted
  // (vf0 (1)); +0x48 (vftable 00ae4f44) buffer +0x4c freed, byte +0x50
  // cleared; +0x40 a date's vftable; +0x30 array (0046d740); the STAGE tail
  def(0x007ed150, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7c469);
    pushed(R, E, s, 'ebx', 'esi', 'edi');
    m.w32(s, 0x00ae5e6c);
    m.w32(E - 4, 3);
    withRegs(R, { ebx: 0, esi: s }, () => {
    const a = m.u32(s + 0x1c);
    if (a !== 0) {
      at(R, E - 0x30, VEC_DTOR, null, a, 0x48, m.u32(a - 4), 0x007e14c0);
      at(R, E - 0x24, DEL, null, u32(a - 4));
    }                                                       // untested: no items
    const c = m.u32(s + 0x24);
    if (c !== 0) vat(R, E - 0x24, c, 0, 1);
    const b = m.u32(s + 0x4c);
    m.w32(s + 0x48, 0x00ae4f44);
    if (b !== 0) { ifree(R, E - 0x24, b); m.w32(s + 0x4c, 0); }   // untested
    m.w8(s + 0x50, 0);
    m.w32(s + 0x40, VT_DATE);
    m.w8(E - 4, 0);
    withRegs(R, { edi: m.u32(0x00ab51dc) }, () => at(R, E - 0x20, 0x0046d740, u32(s + 0x30)));
    stageTail(R, s, u32(E - 0x24));
    });
    un();
    return 0;
  });
  // 007ed280 (LEAGUE_SETTINGS): vftable 00c26f8c; the buffers +0x64 ..
  // +0x78, +0x80 freed (not cleared); +0x58 (007ec960), +0x48 (007ecf90)
  // arrays; +0x38 (vftable 00c26a08) buffer +0x3c and +0x1c (vftable
  // 00adb898) buffer +0x20 freed and cleared, bytes +0x40, +0x24 cleared;
  // vftable 00c267a8
  def(0x007ed280, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const un = seh(R, E - 4, 0x00a7c4b4);
    pushed(R, E, s, 'ebx', 'esi', 'edi');
    const call = (sp, f, x) => withRegs(R, { ebx: 0, esi: s }, () => at(R, sp, f, x));
    m.w32(s, 0x00c26f8c);
    m.w32(E - 4, 4);
    for (const o of [0x64, 0x68, 0x6c, 0x70, 0x74, 0x78, 0x80]) {
      const b = m.u32(s + o);
      if (b !== 0) at(R, E - 0x24, DEL, null, b);
    }
    m.w8(E - 4, 3);
    call(E - 0x20, 0x007ec960, u32(s + 0x58));
    m.w8(E - 4, 2);
    call(E - 0x20, 0x007ecf90, u32(s + 0x48));
    let b = m.u32(s + 0x3c);
    m.w32(s + 0x38, 0x00c26a08);
    if (b !== 0) { ifree(R, E - 0x24, b); m.w32(s + 0x3c, 0); }   // untested
    m.w8(s + 0x40, 0);
    b = m.u32(s + 0x20);
    m.w32(s + 0x1c, 0x00adb898);
    if (b !== 0) { ifree(R, E - 0x24, b); m.w32(s + 0x20, 0); }
    m.w8(s + 0x24, 0);
    m.w32(s, 0x00c267a8);
    un();
    return 0;
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySzn2 = api;
})(this);
