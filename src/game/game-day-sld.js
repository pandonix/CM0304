// W2-SLD: SHORTLIST_MAN's handling of a shortlist entry whose scouting is
// done, 00690ec0 (called by the hourly pass 006a28a0, game-day-shl.js),
// and the small functions under it that save 222's days reach
// (docs/game-day.md, W2-SLD section), ported from cm0304.exe 4.1.5 by its
// disassembly.
//
//   00690ec0  the scouted entry: decide to drop the person, flag the
//             manager (+0xa5 bit 2) or start a transfer offer
//   00405d70  destructor of the small pointer list (vtable 00ab5f78)
//
// Conventions as in game-day-shl.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). eax is followed in all 32 bits. Branches
// the days of save 222 do not take are ported from the disassembly and
// marked "untested".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  const DATE = 0x00d54f98, KEY = 0x00d0d31e, RNG = 0x00eee510, FREE = 0x00a3ff52;
  const LIST_VT = 0x00ab5f78;
  const TEB = 0x0efe0000;

  // the branches taken (labels; read by src/test/game-day-sld.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  // 00405d70 (thiscall on the small pointer list): vtable 00ab5f78 back,
  // the block +4 freed (00a3ff52, entered at E-8) and cleared when there
  // is one, the word +8 = 0. esi saved at E-4. eax: +4 (0) or the free's.
  def(0x00405d70, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    let eax = m.u32(u32(t + 4));
    m.w32(t, LIST_VT);
    if (eax !== 0) {
      eax = u32(C(R, E - 0xc, { esi: t }, FREE, null, eax));
      m.w32(u32(t + 4), 0);
    }
    m.w16(u32(t + 8), 0);
    return eax;
  });

  // 0068ef20 (thiscall on SHORTLIST_MAN s; a person, b club, sameNation;
  // ret 0xc): of the clubs on a's contract's list that have a shortlist
  // entry for them (0067b6f0 with keepAll, 0067b570), the one whose first
  // club (byte +0x60, +0x58 vf 0x24(0)) is not b and (with sameNation and
  // b) shares b's 0074d2f0, with the highest word +0x48 above 0; else 0.
  // A club with no entry: a debug string (0097cd70, text 00bfde78; 00979650
  // twice; 00401290) and 0067b830(a, it). 0 without a contract or with
  // 0075fcc0(0) of 1 or less. SEH (handler 00a6b348) at E-0xc .. E-4;
  // ebx, ebp, edi, esi saved at E-0x48 .. E-0x54; locals: E-0x44 the best
  // word, E-0x40 s, E-0x3c the best club, E-0x38 the debug string, E-0x2c
  // the list (vtable 00af5db4, then 00ab5f78), E-0x1c .. E-0x10 a string
  // object (vtable 00bfde4c), the index over the argument slot E+4.
  def(0x0068ef20, 3, 'u32', (R, s, a, b, same) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a); b = u32(b);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a6b348);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    try {
      saveReg(R, u32(E - 0x48), 'ebx');
      saveReg(R, u32(E - 0x4c), 'ebp');
      saveReg(R, u32(E - 0x50), 'edi');
      let ebx = 0, ebp = s, esi = r0.esi, edi = a;
      const rg = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
      const VV = (sp, obj, slot, ...x) => u32(V(R, sp, rg(), obj, slot, ...x));
      m.w32(u32(E - 0x40), s);
      m.w32(u32(E - 0x44), 0);
      m.w32(u32(E - 0x3c), 0);
      let eax = A(E - 0x54, 0x00722030, a);
      if (eax === 0) { h('ef20:nocontract'); return 0; } // untested
      saveReg(R, u32(E - 0x54), 'esi');
      eax = A(E - 0x58, 0x00722030, a);
      esi = eax;
      eax = A(E - 0x5c, 0x0075fcc0, esi, 0);
      if (i16(eax) <= 1) { h('ef20:few'); return 0; }  // untested
      const Lp = u32(E - 0x2c);
      m.w32(u32(E - 0x28), 0);
      m.w16(u32(E - 0x24), 0);
      m.w32(Lp, 0x00af5db4);
      m.w16(u32(E - 0x20), 0);
      m.w32(u32(E - 4), 0);
      m.w32(u32(E - 0x18), 0);
      m.w8(u32(E - 0x14), 0);
      m.w32(u32(E - 0x1c), 0x00bfde4c);
      m.w8(u32(E - 0x10), 0);
      m.w8(u32(E - 4), 1);
      eax = A(E - 0x64, 0x0067b6f0, s, esi, Lp, 1);
      m.w32(u32(E + 4), 0);
      if (i16(m.u16(u32(E - 0x24))) > 0) {
        for (;;) {
          eax = VV(E - 0x5c, Lp, 0x24, m.u32(u32(E + 4)));
          esi = eax;
          if (esi !== 0) {
            eax = A(E - 0x64, 0x0067b570, s, esi, edi, 0);
            if (eax === 0) {
              h('ef20:dbg');
              const st = u32(E - 0x38);
              eax = A(E - 0x5c, 0x0097cd70, st, 0x00bfde78);
              m.w32(st, 0x00ab53f8);
              m.w8(u32(E - 4), 2);
              eax = A(E - 0x64, 0x00979650, st, 1, edi !== 0 ? u32(edi + 0xc) : 0, 0xffffffff);
              eax = A(E - 0x64, 0x00979650, st, 2, u32(esi + 0xc), 0xffffffff);
              eax = A(E - 0x5c, 0x0067b830, s, edi, esi);
              m.w8(u32(E - 4), 1);
              eax = A(E - 0x58, 0x00401290, st);
            } else if (i8(m.u8(u32(esi + 0x60))) > 0) {
              eax = VV(E - 0x5c, u32(esi + 0x58), 0x24, 0);
              esi = eax;
              if (esi !== 0 && esi !== b) {
                let ok = true;
                if (m.u8(u32(E + 0xc)) !== 0 && b !== 0) {  // untested
                  eax = A(E - 0x58, 0x0074d2f0, b);
                  if (eax !== 0) {
                    eax = A(E - 0x58, 0x0074d2f0, esi);
                    if (eax !== 0) {
                      ebp = A(E - 0x58, 0x0074d2f0, esi);
                      eax = A(E - 0x58, 0x0074d2f0, b);
                      ok = eax === ebp;
                      ebp = m.u32(u32(E - 0x40));
                    }
                  }
                }
                if (ok) {
                  eax = u32(i16(m.u16(u32(esi + 0x48))));
                  if ((eax | 0) > (m.u32(u32(E - 0x44)) | 0)) {
                    h('ef20:best');
                    m.w32(u32(E - 0x3c), esi);
                    m.w32(u32(E - 0x44), eax);
                  }
                }
              }
            }
          }
          eax = u32(m.u32(u32(E + 4)) + 1);
          m.w32(u32(E + 4), eax);
          if (i16(eax) >= i16(m.u16(u32(E - 0x24)))) break;
        }
      }
      // 0068f0e1
      eax = m.u32(u32(E - 0x28));
      m.w32(Lp, 0x00af5db4);
      if (eax !== 0) {
        A(E - 0x5c, FREE, null, eax);
        eax = 0;
        m.w32(u32(E - 0x28), 0);
      }
      m.w16(u32(E - 0x24), 0);
      m.w16(u32(E - 0x20), 0);
      m.w32(Lp, LIST_VT);
      return m.u32(u32(E - 0x3c));
    } finally {
      if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    }
  });

  // 00760280 (thiscall on a club c; L; ret 4): L emptied (vf 0x18(1, 1))
  // and filled with the ids of c's list +0x68 (vf 0x1c(i), its first
  // dword, L's vf 4). ebx, esi, edi saved at E-4 .. E-0xc.
  def(0x00760280, 1, 'u32', (R, c, L) => {
    const m = R.m, E = R.sp;
    c = u32(c); L = u32(L);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const esi = u32(c + 0x68);
    let edi = 0;
    const rg = () => ({ ebx: L, ebp: r0.ebp, esi, edi });
    let eax = u32(V(R, E - 0x18, rg(), L, 0x18, 1, 1));
    while (i16(edi) < i16(m.u16(u32(esi + 8)))) {
      eax = u32(V(R, E - 0x14, rg(), esi, 0x1c, edi));
      eax = u32(V(R, E - 0x14, rg(), L, 4, m.u32(eax)));
      edi = u32(edi + 1);
    }
    return eax;
  });

  // 0067b6f0 (thiscall on SHORTLIST_MAN s; a, L, keepAll; ret 0xc): L
  // gets the ids of the club list of a's contract (00722030 of a's base,
  // 00760280); unless keepAll, each id k (from the last) is dropped from L
  // (vf 0x10(i, 1, 1)) when manager k's shortlist record (s+0x50, 20 bytes
  // each: count byte +1, entries +4 of 0x28 bytes, word +0xe) has a word
  // +0xe of 100 or more, or no entry for a's id ([base+8], at +0x14) or one
  // whose +0xc is 0 or below, or a's club (vf 0x90's 0074d2e0, written
  // over the L argument slot) is that manager. Locals: E-0xc the index,
  // E-8 s, E-4 the manager; ebx, ebp, esi, edi saved at E-0x10 .. E-0x1c.
  def(0x0067b6f0, 3, 'u32', (R, s, a, L, keep) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a); L = u32(L);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'ebp');
    saveReg(R, u32(E - 0x18), 'esi');
    let ebx = L, ebp = r0.ebp, esi = r0.esi, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi });
    const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
    const VV = (sp, obj, slot, ...x) => u32(V(R, sp, rg(), obj, slot, ...x));
    m.w32(u32(E - 8), s);
    let eax = VV(E - 0x24, L, 0x18, 1, 1);
    ebp = a;
    eax = A(E - 0x1c, 0x00722030, vb(m, a, 4));
    esi = eax;
    if (esi === 0) { h('b6f0:none'); return eax; }      // untested
    eax = VV(E - 0x1c, vb(m, a, 4), 0x90);
    if (eax !== 0) {
      eax = VV(E - 0x1c, vb(m, a, 4), 0x90);
      eax = A(E - 0x1c, 0x0074d2e0, eax);
      m.w32(u32(E + 8), eax);
    } else m.w32(u32(E + 8), 0);
    eax = A(E - 0x20, 0x00760280, esi, L);
    esi = m.u16(u32(L + 8));
    esi = u32((esi & 0xffff0000) | ((esi - 1) & 0xffff));
    m.w32(u32(E - 0xc), esi);
    if (i16(esi) <= -1) { h('b6f0:empty'); return eax; } // untested
    saveReg(R, u32(E - 0x1c), 'edi');
    for (;;) {
      eax = VV(E - 0x24, L, 0x24, esi);
      m.w32(u32(E - 4), eax);
      if (m.u8(u32(E + 0xc)) === 0) {
        const id = m.u32(u32(eax + 8));
        const base = m.u32(u32(s + 0x50));
        const cnt = i8(m.u8(u32(base + id * 20 + 1)));
        edi = u32(base + id * 20);
        eax = base;
        ebp = 0;
        if (cnt > 0) {
          eax = m.u32(u32(vb(m, a, 4) + 8));
          const ents = m.u32(u32(edi + 4));
          for (let i = 0; i < cnt; i++) {
            if (m.u32(u32(ents + 0x14 + i * 0x28)) === eax) { ebp = m.u32(u32(ents + 0xc + i * 0x28)); break; }
          }
          esi = m.u32(u32(E - 0xc));
        }
        let drop = i16(m.u16(u32(edi + 0xe))) >= 0x64 || (ebp | 0) <= 0;
        if (!drop) {
          eax = m.u32(u32(E + 8));
          drop = eax !== 0 && eax === m.u32(u32(E - 4));
        }
        if (drop) { h('b6f0:drop'); eax = VV(E - 0x2c, L, 0x10, esi, 1, 1); }
        else h('b6f0:keep');
        ebp = a;
      } else h('b6f0:all');
      esi = u32(esi - 1);
      m.w32(u32(E - 0xc), esi);
      if (i16(esi) <= -1) break;
    }
    return eax;
  });

  // 00403fd0 (thiscall on the small pointer list t; v; ret 4): appends v
  // (the block +4 grown by 00401050 on 00eecc70 to (count + 1) * 4 bytes,
  // entered at E-0x10); eax = the new count - 1. esi saved at E-4.
  def(0x00403fd0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const n = i16(m.u16(u32(t + 8)) + 1);
    const r0 = R.regs || {};
    const d = u32(C(R, E - 0x10, { ebx: r0.ebx, ebp: r0.ebp, esi: t, edi: r0.edi }, 0x00401050, 0x00eecc70,
      m.u32(u32(t + 4)), u32(n * 4)));
    const k = i16(m.u16(u32(t + 8)));
    m.w32(u32(t + 4), d);
    m.w32(u32(d + k * 4), m.u32(u32(E + 4)));
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(t + 8))) - 1);
  });

  // 0045c8a0 (thiscall on a pointer list t with a capacity word +0xc; v;
  // ret 4): appends v; when full the block +4 grows by 20 entries
  // (00a3ff4c realloc, entered at E-0x18; on failure 00973fe0 on 00eecc70
  // and again). eax = the new count - 1. edi, ebx, esi saved at E-4 ..
  // E-0xc.
  def(0x0045c8a0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'edi');
    let eax = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === eax) {
      h('c8a0:grow');
      saveReg(R, u32(E - 8), 'ebx');
      const ebx = m.u32(u32(t + 4));
      saveReg(R, u32(E - 0xc), 'esi');
      eax = u32(eax + 0x14);
      const esi = u32(i16(eax) * 4);
      m.w16(u32(t + 0xc), eax & 0xffff);
      const rg = { ebx, ebp: r0.ebp, esi, edi: t };
      eax = u32(C(R, E - 0x18, rg, 0x00a3ff4c, null, ebx, esi));
      while (eax === 0 && esi !== 0) {                    // untested
        C(R, E - 0x10, rg, 0x00973fe0, 0x00eecc70);
        eax = u32(C(R, E - 0x18, rg, 0x00a3ff4c, null, ebx, esi));
      }
      m.w32(u32(t + 4), eax);
    }
    const k = i16(m.u16(u32(t + 8)));
    m.w32(u32(m.u32(u32(t + 4)) + k * 4), m.u32(u32(E + 4)));
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) + 1) & 0xffff);
    return u32(i16(m.u16(u32(t + 8))) - 1);
  });

  // 00547b90 (thiscall on x; out; ret 4): the short date at x+0x20 (day
  // word, year word +0x22) into *out (vtable 00ab53bc, +4, +6); eax = out.
  // ecx pushed at E-4 and then cleared there.
  def(0x00547b90, 1, 'u32', (R, x, out) => {
    const m = R.m, E = R.sp;
    x = u32(x); out = u32(out);
    m.w32(u32(E - 4), x);
    m.w32(out, 0x00ab53bc);
    m.w16(u32(out + 4), m.u16(u32(x + 0x20)));
    m.w32(u32(E - 4), 0);
    m.w16(u32(out + 6), m.u16(u32(x + 0x22)));
    return out;
  });

  // 00755660 (a club finance object's vf 0x120): al = the byte +0x1e5
  def(0x00755660, 0, 'u32', (R, x) => {
    const e = R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0;
    return lo(e, R.m.u8(u32(u32(x) + 0x1e5)));
  });

  // 00401a60 (thiscall on x): 1 when the byte +0xa2 is set or the word
  // +0xa0 is -2, else 0.
  def(0x00401a60, 0, 'u32', (R, x) => {
    const m = R.m;
    x = u32(x);
    if (m.u8(u32(x + 0xa2)) !== 0 || m.u16(u32(x + 0xa0)) === 0xfffe) return 1;
    return 0;
  });

  // 0076dc20: a this-adjusting thunk (ecx - [ecx-4] + 0xcc) to 006c8910
  // (the contract base's vf 0x154 in 00690ec0)
  def(0x0076dc20, 0, 'u32', (R, x) => {
    x = u32(x);
    const t = u32(x - R.m.u32(u32(x - 4)) + 0xcc);
    return u32(C(R, R.sp, Object.assign({}, R.regs), 0x006c8910, t));
  });

  // 006c8910 (thiscall on t, a contract): al = 1 when the byte t-0x30 is set and one
  // of the list at t-0x2c (cursor t-0x24; each node's first dword points
  // at an id) names an entry (below +0x10, vf 0x24 of +8) of the
  // registry value (key 00d0d312, kept in 00d53e60 after the first call,
  // guard bit 1 of 00d53e64) whose byte +0x24 is 0x13; else al = 0 (eax
  // the registry value). SEH (handler 00a6cd3e) at E-0xc .. E-4, esi saved
  // at E-0x10.
  def(0x006c8910, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a6cd3e);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: t, edi: r0.edi });
      let eax;
      if ((m.u8(0x00d53e64) & 1) === 0) {
        h('8910:init');                                   // untested
        m.w32(0x00d53e64, m.u32(0x00d53e64) | 1);
        m.w32(u32(E - 4), 0);
        eax = u32(C(R, E - 0x18, rg(), 0x009824d0, null, m.u8(0x00d0d312)));
        m.w32(0x00d53e60, eax);
        m.w32(u32(E - 4), 0xffffffff);
      } else eax = m.u32(0x00d53e60);
      if (m.u8(u32(t - 0x30)) === 0) { h('8910:off'); return lo(eax, 0); }
      m.w32(u32(t - 0x24), m.u32(u32(t - 0x2c)));
      for (;;) {
        const n = m.u32(u32(t - 0x24));
        if (n === 0) { h('8910:end'); return lo(eax, 0); }
        let d = m.u32(n);
        m.w32(u32(t - 0x24), m.u32(u32(n + 4)));
        if (d === 0) return lo(eax, 0);                   // untested
        d = m.u32(d);
        if ((d | 0) < 0 || (d | 0) >= (m.u32(u32(eax + 0x10)) | 0)) continue; // untested
        const r = u32(V(R, E - 0x18, rg(), u32(eax + 8), 0x24, d));
        if (r !== 0 && m.u8(u32(r + 0x24)) === 0x13) { h('8910:yes'); return lo(r, 1); } // untested
        eax = m.u32(0x00d53e60);
      }
    } finally {
      if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    }
  });

  // 0076aa90 (thiscall on x; flag; ret 4): x's +0x20, except 0 when the
  // dword +0x3c of x + [[x+4]+8] is 0 and +0x20 is not; with flag (its
  // byte) and +0x20 == -1, +0x1c.
  def(0x0076aa90, 1, 'u32', (R, x, f) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const o = m.u32(u32(m.u32(u32(x + 4)) + 8));
    if (m.u32(u32(o + x + 0x3c)) === 0 && m.u32(u32(x + 0x20)) !== 0) { h('aa90:0'); return 0; } // untested
    let eax = m.u32(u32(x + 0x20));
    if (eax === 0xffffffff && m.u8(u32(E + 4)) !== 0) { h('aa90:1c'); eax = m.u32(u32(x + 0x1c)); } // untested
    return eax;
  });

  // 0076b550 (thiscall on x): al = 1 when x's base (+4 table entry 4) has
  // a vf 0x90 and one of the list at x + [[x+4]+8] + 0x4c (count byte
  // +0x54; vf 0x24 by the byte index kept over the low byte of the pushed
  // ecx at E-4, the whole dword pushed) has vf 0x1c == 1 and the word
  // +0x3e == 0x1000; else al = 0. edi, ebx, esi saved at E-8 .. E-0x10.
  def(0x0076b550, 0, 'u32', (R, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), x);
    saveReg(R, u32(E - 8), 'edi');
    let ebx = r0.ebx, esi = r0.esi;
    const rg = () => ({ ebx, ebp: r0.ebp, esi, edi: x });
    let eax = u32(V(R, E - 0xc, rg(), vb(m, x, 4), 0x90));
    if (eax === 0) { h('b550:none'); return lo(eax, 0); }
    const base = () => u32(x + m.u32(u32(m.u32(u32(x + 4)) + 8)));
    eax = base();
    let cl = m.u8(u32(eax + 0x54));
    saveReg(R, u32(E - 0xc), 'ebx');
    ebx = lo(ebx || 0, 0);
    saveReg(R, u32(E - 0x10), 'esi');
    m.w8(u32(E - 4), 0);
    if (i8(cl) <= 0) { h('b550:empty'); return lo(eax, 0); } // untested
    for (;;) {
      esi = u32(V(R, E - 0x18, rg(), u32(eax + 0x4c), 0x24, m.u32(u32(E - 4))));
      eax = u32(V(R, E - 0x14, rg(), esi, 0x1c));
      if ((eax & 0xff) === 1 && m.u16(u32(esi + 0x3e)) === 0x1000) { h('b550:yes'); return lo(eax, 1); } // untested
      eax = base();
      cl = m.u8(u32(eax + 0x54));
      ebx = lo(ebx, (ebx + 1) & 0xff);
      m.w8(u32(E - 4), ebx & 0xff);
      if (i8(ebx) >= i8(cl)) break;
    }
    h('b550:no');
    return lo(eax, 0);
  });

  // 006c6060 (thiscall on the transfer data t; a, b, c; ret 0xc): the
  // offer of a's list (a's vf 0xfc, a linked list with its cursor +0xc)
  // whose id (below t+0x10) names an entry of t+8 (vf 0x24) with +4 == a,
  // +8 == b and 00719ff0 of it == c (c == 0: a's 00723c90, written over
  // the argument slot); else 0. ebx, ebp, edi, esi saved at E-4 .. E-0x10.
  def(0x006c6060, 3, 'u32', (R, t, a, b, c) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a); b = u32(b); c = u32(c);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    if (a === 0) { h('6060:a0'); return 0; }           // untested
    saveReg(R, u32(E - 0xc), 'edi');
    let ebx = t, ebp = a, esi = r0.esi, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi });
    let eax = u32(V(R, E - 0x10, rg(), a, 0xfc));
    edi = eax;
    if (c === 0) {
      c = u32(C(R, E - 0x10, rg(), 0x00723c90, a));
      m.w32(u32(E + 0xc), c);
    }
    saveReg(R, u32(E - 0x10), 'esi');
    if (edi === 0) { h('6060:nolist'); return 0; }   // untested
    m.w32(u32(edi + 0xc), m.u32(u32(edi + 4)));
    for (;;) {
      const n = m.u32(u32(edi + 0xc));
      if (n === 0) { h('6060:end'); return 0; }
      const x = m.u32(n);
      m.w32(u32(edi + 0xc), m.u32(u32(n + 4)));
      if (x === 0) return 0;                              // untested
      const id = m.u32(x);
      if ((id | 0) <= -1 || (id | 0) >= (m.u32(u32(t + 0x10)) | 0)) continue; // untested
      esi = u32(V(R, E - 0x14, rg(), u32(t + 8), 0x24, id));
      if (esi === 0) return 0;                            // untested
      if (m.u32(u32(esi + 8)) !== m.u32(u32(E + 8))) continue;
      if (m.u32(u32(esi + 4)) !== ebp) continue;          // untested
      eax = u32(C(R, E - 0x14, rg(), 0x00719ff0, esi));
      if (eax !== m.u32(u32(E + 0xc))) continue;          // untested
      h('6060:found');                                    // untested
      return esi;
    }
  });

  // 005db040 (cdecl; a person): al = 1 when a's contract's list +0x54
  // (cursor +0xc) has a kind-2 item (byte +8) with an object +4 whose
  // offer (+0xc, 006c3330 of the registry value, key 00d0d312) is not one
  // 00719d10 accepts (those items are marked kind 5) and whose +8 is not
  // the contract base's 00723c90 +0x1c (or that is 0); else al = 0. ebx,
  // esi, edi, ebp saved at E-4 .. E-0x10.
  def(0x005db040, 1, 'u32', (R, _, a) => {
    const m = R.m, E = R.sp;
    a = u32(a);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    let ebx = r0.ebx, ebp = r0.ebp, esi = a, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi });
    const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
    edi = A(E - 0x10, 0x00722030, a);
    let eax = A(E - 0x14, 0x009824d0, null, m.u8(0x00d0d312));
    ebx = eax;
    if (edi === 0) { h('b040:nocontract'); return lo(eax, 0); } // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    eax = A(E - 0x14, 0x00722030, a);
    ebp = u32(eax + 0x54);
    if (ebp === 0) return lo(eax, 0);                     // untested
    m.w32(u32(ebp + 0xc), m.u32(u32(ebp + 4)));
    for (;;) {
      eax = m.u32(u32(ebp + 0xc));
      if (eax === 0) { h('b040:end'); return 0; }
      esi = m.u32(eax);
      m.w32(u32(ebp + 0xc), m.u32(u32(eax + 4)));
      if (esi === 0) return lo(eax, 0);                   // untested
      eax = m.u32(u32(esi + 4));
      if (eax === 0) continue;                            // untested
      if (m.u8(u32(esi + 8)) !== 2) continue;
      eax = m.u32(u32(esi + 0xc));
      if ((eax | 0) > -1) {
        eax = A(E - 0x18, 0x006c3330, ebx, eax);
        if (eax !== 0) {
          eax = A(E - 0x14, 0x00719d10, eax);
          if ((eax & 0xff) !== 0) { h('b040:mark'); m.w8(u32(esi + 8), 5); continue; } // untested
        }
      }
      // 005db0ce
      eax = m.u32(u32(esi + 4));
      if (eax === 0) return 1;                            // untested
      if (m.u32(u32(eax + 8)) === 0) return lo(eax, 1);   // untested
      eax = A(E - 0x14, 0x00723c90, vb(m, edi, 4));
      if (eax === 0) { h('b040:nobase'); return 1; }      // untested
      esi = m.u32(u32(m.u32(u32(esi + 4)) + 8));
      eax = A(E - 0x14, 0x00723c90, vb(m, edi, 4));
      if (esi === m.u32(u32(eax + 0x1c))) continue;
      h('b040:yes');                                      // untested
      return lo(eax, 1);
    }
  });

  // 007227f0 (thiscall on t): al = 1 when one of t's items (vf 0xa8
  // count byte, vf 0xa4 by the byte index kept over the low byte of the
  // pushed ecx at E-4, the whole dword pushed) passes 00787aa0 and has an
  // object +4 whose vf 8 is 0x1bf46; else al = 0. ebx, esi, edi saved at
  // E-8 .. E-0x10.
  def(0x007227f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    let ebx = lo(r0.ebx || 0, 0), edi = r0.edi;
    m.w8(u32(E - 4), 0);
    saveReg(R, u32(E - 0x10), 'edi');
    const rg = () => ({ ebx, ebp: r0.ebp, esi: t, edi });
    let eax = u32(V(R, E - 0x14, rg(), t, 0xa8));
    if (i8(eax) <= 0) { h('27f0:none'); return lo(eax, 0); }
    for (;;) {
      eax = u32(V(R, E - 0x18, rg(), t, 0xa4, m.u32(u32(E - 4))));
      edi = eax;
      eax = u32(C(R, E - 0x14, rg(), 0x00787aa0, edi));
      if ((eax & 0xff) !== 0) {
        const o = m.u32(u32(edi + 4));
        eax = o;
        if (o !== 0) {
          eax = u32(V(R, E - 0x14, rg(), o, 8));
          if (eax === 0x1bf46) { h('27f0:yes'); return lo(eax, 1); } // untested
        }
      }
      ebx = lo(ebx, (ebx + 1) & 0xff);
      m.w8(u32(E - 4), ebx & 0xff);
      eax = u32(V(R, E - 0x14, rg(), t, 0xa8));
      if (i8(ebx) >= i8(eax)) break;
    }
    h('27f0:no');                                         // untested (007227f0 not reached)
    return lo(eax, 0);
  });

  // 007541e0 (thiscall on x; flag; ret 4): al = 1 when x's vf 8 (an id;
  // entered at E-4) is one of a fixed set (signed compares; the ids
  // 0x680..0x6e1 through a jump table at 00754290, one target of which
  // needs the flag byte); eax keeps what the compares left in it.
  def(0x007541e0, 1, 'u32', (R, x) => {
    const m = R.m, E = R.sp;
    let v = u32(V(R, u32(E - 4), Object.assign({}, R.regs), u32(x), 8));
    const yes = () => lo(v, 1), no = () => lo(v, 0);
    const s = v | 0;
    if (s > 0x401868) {
      if (s > 0x404626) {
        if (s > 0x6654b2) return v === 0x6654c1 ? yes() : no();
        if (s === 0x6654b2) return yes();
        v = u32(v - 0x40479d); if (v === 0) return yes();
        v = u32(v - 0x15); return v === 0 ? yes() : no();
      }
      if (s === 0x404626) return yes();
      if (s > 0x4045cd) {
        v = u32(v - 0x4045e8); if (v === 0) return yes();
        v = u32(v - 0xd); return v === 0 ? yes() : no();
      }
      if (s === 0x4045cd || s === 0x40186b || s === 0x4045b4) return yes();
      return no();
    }
    if (s === 0x401868) return yes();
    if (s > 0x18e7e) {
      if (s > 0x1a9d5) {
        v = u32(v - 0x1a9db); if (v === 0) return yes();
        v = u32(v - 2); return v === 0 ? yes() : no();
      }
      if (s === 0x1a9d5 || s === 0x18e8d || s === 0x1a9d1) return yes();
      return no();
    }
    if (s === 0x18e7e) return yes();
    v = u32(v - 0x680);
    if (v > 0x61) return no();
    // the jump table (decoded from the disassembly): 0x680, 0x683, 0x6d9,
    // 0x6e1 yes; 0x6ce yes with the flag; the rest no
    if (v === 0 || v === 3 || v === 0x59 || v === 0x61) return yes();
    if (v === 0x4e) {
      v = lo(v, m.u8(u32(E + 4)));
      return (v & 0xff) === 0 ? no() : yes();
    }
    return no();
  });

  // 00754300 (thiscall on x): al = 1 when x's vf 8 (entered at E-4) is in
  // a fixed set of ids (signed compares as the original's).
  def(0x00754300, 0, 'u32', (R, x) => {
    const E = R.sp;
    let v = u32(V(R, u32(E - 4), Object.assign({}, R.regs), u32(x), 8));
    const yes = () => lo(v, 1), no = () => lo(v, 0);
    const s = v | 0;
    if (s > 0x56fd2c) {
      if (s > 0x57051e) {
        if (s > 0x5706f9) return s === 0x5709aa ? yes() : no();
        if (s === 0x5706f9) return yes();
        return s >= 0x5705ca && s <= 0x5705d0 ? yes() : no();
      }
      if (s === 0x57051e) return yes();
      if (s > 0x570517) return s >= 0x570519 && s <= 0x57051b ? yes() : no();
      if (s >= 0x570514 || s === 0x56fe0b) return yes();
      return s > 0x5700bd && s <= 0x5700c0 ? yes() : no();
    }
    if (s === 0x56fd2c) return yes();
    if (s > 0x214eb) {
      if (s > 0x56fd1c) return s >= 0x56fd1e && s <= 0x56fd2a ? yes() : no();
      if (s >= 0x56fd13) return yes();
      if (s < 0x214ed) return no();
      if (s <= 0x214f5) return yes();
      return s === 0x55dd1c ? yes() : no();
    }
    if (s === 0x214eb) return yes();
    if (s > 0x1a140) return s === 0x1a33b ? yes() : no();
    if (s >= 0x1a13f) return yes();
    v = u32(v - 0x1a139); if (v === 0) return yes();
    v = u32(v - 2); return v === 0 ? yes() : no();
  });

  // 007543e0 (thiscall on x): al = 0 when x's vf 8 (entered at E-4) is
  // 0x4e7, 0x20041 or 0x566155, else 1.
  def(0x007543e0, 0, 'u32', (R, x) => {
    const E = R.sp;
    const v = u32(V(R, u32(E - 4), Object.assign({}, R.regs), u32(x), 8));
    return lo(v, v === 0x4e7 || v === 0x20041 || v === 0x566155 ? 0 : 1);
  });

  // 006c23d0 (cdecl; a person, b club, c out byte): why the person cannot
  // be approached (al = 1 and *c = the reason 1..7) or al = 0 (*c = 0):
  // 1 the person's club (vf 0x60, a kind 0x85 one, not vf 0x13c) is
  // another than b's 0074d2f0 (and vf 0x90's 0074d2f0 agrees); 2 005db040;
  // then only with vf 0x138: 5 b's 0074d2e0 has +0xd0 whose vf 0x120 says
  // so (when vf 0x98 is not that); 3 / 4 007541e0(0 / 1) with 007227f0
  // (4 also: same club, vf 0xd4 below 2); 7 b's vf 8 is 0x55de9f and not
  // 00724d70; 6 00754300 or not 007543e0, with 00723610(b, 1, 1). The
  // returned eax: c with al set (1 when c is 0). esi, edi, ebx saved at
  // E-4 .. E-0xc.
  def(0x006c23d0, 3, 'u32', (R, _, a, b, c) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    const r0 = R.regs || {};
    const ein = R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (a === 0 || b === 0) { h('23d0:none'); return lo(ein, 0); } // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    let ebx = r0.ebx;
    const rg = () => ({ ebx, ebp: r0.ebp, esi: a, edi: b });
    const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
    const VV = (sp, obj, slot, ...x) => u32(V(R, sp, rg(), obj, slot, ...x));
    const yes = k => {
      h('23d0:' + k);                                     // untested (every reason)
      const cc = u32(m.u32(u32(E + 0xc)));
      if (cc === 0) return 1;
      m.w8(cc, k);
      return lo(cc, 1);
    };
    let eax = VV(E - 0x10, a, 0x60);
    let other = false;
    if (eax !== 0) {
      eax = VV(E - 0x10, a, 0x13c);
      if ((eax & 0xff) === 0) {
        eax = VV(E - 0x10, a, 0x60);
        eax = VV(E - 0x10, eax, 8);
        if (eax === 0x85) {
          let same = true;
          eax = VV(E - 0x10, a, 0x90);
          if (eax !== 0) {
            eax = VV(E - 0x10, a, 0x90);
            ebx = A(E - 0x10, 0x0074d2f0, eax);
            eax = VV(E - 0x10, a, 0x60);
            same = ebx === eax;
          }
          if (same) {
            ebx = VV(E - 0x10, a, 0x60);
            eax = A(E - 0x10, 0x0074d2f0, b);
            if (eax !== ebx) other = true;
          }
        }
      }
    }
    if (other) return yes(1);
    // 006c246a
    eax = A(E - 0x14, 0x005db040, null, a);
    if ((eax & 0xff) !== 0) return yes(2);
    eax = VV(E - 0x10, a, 0x138);
    if ((eax & 0xff) !== 0) {
      eax = A(E - 0x10, 0x0074d2e0, b);
      if (eax !== 0) {
        eax = A(E - 0x10, 0x0074d2e0, b);
        if (m.u32(u32(eax + 0xd0)) !== 0) {
          ebx = VV(E - 0x10, a, 0x98);
          eax = A(E - 0x10, 0x0074d2e0, b);
          if (eax !== ebx) {
            eax = A(E - 0x10, 0x0074d2e0, b);
            const f = m.u32(u32(eax + 0xd0));
            // eax holds f's vtable at the call (vf 0x120 may return al only)
            eax = u32(V(R, E - 0x10, Object.assign(rg(), { eax: m.u32(f) }), f, 0x120));
            if ((eax & 0xff) !== 0) return yes(5);
          }
        }
      }
      // 006c24fb
      eax = A(E - 0x10, 0x0074d2e0, b);
      if (eax !== 0) {
        m.w32(u32(E - 0x10), 0);
        eax = A(E - 0x14, 0x0074d2e0, b);
        eax = A(E - 0x14, 0x007541e0, eax, 0);
        if ((eax & 0xff) !== 0) {
          eax = A(E - 0x10, 0x007227f0, a);
          if ((eax & 0xff) === 0) return yes(3);
        }
      }
      // 006c253a
      eax = A(E - 0x10, 0x0074d2e0, b);
      if (eax !== 0) {
        m.w32(u32(E - 0x10), 1);
        eax = A(E - 0x14, 0x0074d2e0, b);
        eax = A(E - 0x14, 0x007541e0, eax, 1);
        if ((eax & 0xff) !== 0) {
          ebx = VV(E - 0x10, a, 0x60);
          eax = A(E - 0x10, 0x0074d2f0, b);
          if (ebx === eax) {
            eax = A(E - 0x10, 0x007227f0, a);
            if ((eax & 0xff) === 0) {
              eax = VV(E - 0x10, a, 0xd4);
              if (i8(eax) < 2) return yes(4);
            }
          }
        }
      }
      // 006c259b
      eax = VV(E - 0x10, b, 8);
      if (eax === 0x55de9f) {
        eax = A(E - 0x10, 0x00724d70, a);
        if ((eax & 0xff) === 0) return yes(7);
      }
      // 006c25c9
      eax = A(E - 0x10, 0x0074d2e0, b);
      if (eax !== 0) {
        eax = A(E - 0x10, 0x0074d2e0, b);
        eax = A(E - 0x10, 0x00754300, eax);
        if ((eax & 0xff) !== 0) {
          eax = A(E - 0x1c, 0x00723610, a, b, 1, 1);
          if ((eax & 0xff) !== 0) return yes(6);
        }
      }
      // 006c260b
      eax = A(E - 0x10, 0x0074d2e0, b);
      if (eax !== 0) {
        eax = A(E - 0x10, 0x0074d2e0, b);
        eax = A(E - 0x10, 0x007543e0, eax);
        if ((eax & 0xff) === 0) {
          eax = A(E - 0x1c, 0x00723610, a, b, 1, 1);
          if ((eax & 0xff) !== 0) return yes(6);
        }
      }
    }
    // 006c2638
    h('23d0:no');
    const cc = u32(m.u32(u32(E + 0xc)));
    if (cc !== 0) m.w8(cc, 0);
    return lo(cc, 0);
  });

  // 00690ec0 (thiscall on SHORTLIST_MAN s; e, p; ret 8): e is a manager's
  // shortlist entry (0x28 bytes: kind +0, person id +0x14, offer +0x20,
  // bytes +0x24 .. +0x26), p the manager. SEH (handler 00a6b3e8, state 0)
  // at E-0xc .. E-4; a small pointer list at E-0x18 (vtable 00ab5f78,
  // block +4, word count +8); ebp, esi, edi, ebx saved at E-0x34 .. E-0x40.
  // Locals: E-0x2c s, E-0x28 the registry value (key 00d0d31e, 009824d0)
  // and later the contract's vf 0x98, E-0x24 p's club, E-0x20 the person's
  // contract, E-0x1c 0068b4b0's value, E+8 the contract's 00722050 (its
  // low byte later a flag), E-0x2d an out byte of 006cd820.
  def(0x00690ec0, 2, 'u32', (R, s, e, p) => {
    const m = R.m, E = R.sp;
    s = u32(s); e = u32(e); p = u32(p);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a6b3e8);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    try {
      saveReg(R, u32(E - 0x34), 'ebp');
      saveReg(R, u32(E - 0x38), 'esi');
      saveReg(R, u32(E - 0x3c), 'edi');
      let ebx = r0.ebx, ebp = 0, esi = s, edi = LIST_VT;
      const rg = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(C(R, sp, rg(), addr, ecx, ...a));
      const VV = (sp, obj, slot, ...a) => u32(V(R, sp, rg(), obj, slot, ...a));
      const L = u32(E - 0x18);
      m.w32(u32(E - 0x2c), s);
      m.w32(L, LIST_VT);
      m.w32(u32(E - 0x14), 0);
      m.w16(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      let eax = A(E - 0x44, 0x009824d0, null, m.u8(KEY));
      m.w32(u32(E - 0x28), eax);

      // the early exits before ebx is saved (eax = the list's block, 0)
      const early = () => {
        m.w32(L, LIST_VT);
        const b = m.u32(u32(E - 0x14));
        if (b === 0) return b;
        return A(E - 0x44, FREE, null, b);              // untested
      };
      if (e === 0) { h('e0'); return early(); }        // untested
      saveReg(R, u32(E - 0x40), 'ebx');
      ebx = p;
      if (p === 0 || m.u32(u32(s + 0x6c)) === 0) { h('p0'); return early(); } // untested

      // 00691702 / 00691709: the exits through the list's destructor
      const flag = () => { m.w8(u32(p + 0xa5), m.u8(u32(p + 0xa5)) | 4); };
      const out = () => A(E - 0x44, 0x00405d70, L);
      const drop = () => {                              // 006911b9
        h('drop');
        m.w32(u32(e + 0x14), 0xffffffff);
        A(E - 0x4c, 0x0067b830, m.u32(u32(E - 0x2c)), esi, ebx);
        flag();
        return out();
      };

      if (i8(m.u8(u32(p + 0x60))) <= 0) { h('noclubs'); return out(); } // untested
      eax = VV(E - 0x48, u32(p + 0x58), 0x24, ebp);
      m.w32(u32(E - 0x24), eax);
      if (eax === 0) { h('noclub'); return out(); }     // untested
      eax = A(E - 0x48, 0x00756af0, p, 1);
      if (eax === 0) { h('756af0'); return out(); }      // untested
      eax = A(E - 0x48, 0x00404730, m.u32(u32(s + 0x60)), m.u32(u32(e + 0x14)));
      esi = eax;
      if (esi === 0) { h('noperson'); return out(); }   // untested
      eax = VV(E - 0x44, esi, 0x144);
      if ((eax & 0xff) !== 0) { h('vf144'); return out(); } // untested
      eax = A(E - 0x44, 0x00722030, esi);
      edi = eax;
      m.w32(u32(E - 0x20), edi);
      if (edi === 0) { h('nocontract'); return out(); } // untested
      // 00690ff1: the contract's base: 00723c90 and vf 0x90 differ: vf 0xe4
      let cb = vb(m, edi, 4);
      eax = A(E - 0x44, 0x00723c90, cb);
      if (eax !== 0) {
        eax = VV(E - 0x44, cb, 0x90);
        if (eax !== 0) {
          cb = vb(m, edi, 4);
          ebp = cb;
          eax = A(E - 0x44, 0x00723c90, cb);
          m.w32(u32(E + 8), eax);
          eax = VV(E - 0x44, ebp, 0x90);
          if (m.u32(u32(E + 8)) !== eax) {
            h('fixclub');
            ebp = m.u32(cb);
            eax = A(E - 0x44, 0x00723c90, cb);
            eax = u32(C(R, E - 0x48, rg(), m.u32(u32(ebp + 0xe4)), cb, eax));
          }
        }
      }
      // 00691074
      ebp = m.u32(u32(E - 0x24));
      const club = ebp;
      eax = A(E - 0x48, 0x0074ecf0, club, 1);
      if ((eax & 0xff) !== 0) { h('74ecf0'); return out(); } // untested
      eax = A(E - 0x48, 0x0074f5b0, club, 1);
      if (eax !== 0) {
        eax = A(E - 0x48, 0x0074f5b0, club, 1);
        eax = A(E - 0x44, 0x00722090, vb(m, eax, 4));
        if (eax !== 0) {
          eax = A(E - 0x48, 0x0074f5b0, club, 1);
          eax = A(E - 0x44, 0x00722090, vb(m, eax, 4));
          const w = m.u16(u32(eax + 0xb4));
          eax = u32((eax & 0xffff0000) | w);
          if (w & 8) { h('b4:8'); return out(); }           // untested
          if (w & 0x10) {
            h('b4:10');                                   // untested
            eax = A(E - 0x48, 0x0074f5b0, club, 1);
            eax = A(E - 0x44, 0x00722090, vb(m, eax, 4));
            eax = A(E - 0x4c, 0x0066df40, m.u32(u32(E - 0x28)), esi, eax);
            if ((eax & 0xff) === 0) return out();
          }
        }
      }
      // 00691108
      ebp = e;
      eax = A(E - 0x48, 0x00722520, null, m.u8(e));
      if ((eax & 0xff) === 0) { h('722520'); return out(); } // untested
      eax = 0xffffffff;
      if (m.u32(u32(e + 0x20)) !== eax) { h('offer'); return out(); } // untested
      if (m.u32(u32(e + 0x14)) === eax) { h('noid'); flag(); return out(); } // untested
      cb = vb(m, edi, 4);
      eax = VV(E - 0x44, cb, 0x154);
      if ((eax & 0xff) !== 0) {
        h('vf154');                                       // untested
        m.w32(u32(e + 0x14), 0xffffffff);
        A(E - 0x4c, 0x0067b830, m.u32(u32(E - 0x2c)), esi, ebx);
        flag();
        return out();
      }
      eax = VV(E - 0x44, cb, 0x16c);
      ebp = u32((i8(eax) + 0xf) * 10);
      eax = VV(E - 0x44, cb, 0x98);
      if (eax !== 0) {
        eax = VV(E - 0x48, cb, 0x1cc, 1);
        if ((eax | 0) < (ebp | 0)) return drop();
      }
      // 006911d4
      eax = A(E - 0x44, 0x00722050, cb);
      ebp = eax;
      m.w32(u32(E + 8), ebp);
      if (ebp === 0) { h('no722050'); return out(); }  // untested
      const K = ebp;
      eax = A(E - 0x44, 0x0076b550, K);
      if ((eax & 0xff) !== 0) return drop();
      const kb = vb(m, K, 4);
      eax = VV(E - 0x44, kb, 0x98);
      if (eax !== 0) {
        // the 0 pushed for it stays: 00755950's argument
        eax = VV(E - 0x48, kb, 0x98, 0);
        eax = A(E - 0x48, 0x00755950, eax, 0);
      }
      // 00691231
      eax = A(E - 0x44, 0x00754570, ebx);
      let skip = i16(eax) >= 0x1f40;
      if (!skip) {
        h('list');
        eax = A(E - 0x50, 0x0067b6f0, m.u32(u32(E - 0x2c)), vb(m, K, 8), L, 1);
        if (i16(m.u16(u32(E - 0x10))) <= 4) skip = true;
      }
      if (!skip) {
        h('rivals');
        eax = A(E - 0x50, 0x0068ef20, m.u32(u32(E - 0x2c)), esi, 0, 0);
        ebp = eax;
        eax = A(E - 0x44, 0x004027f0, ebx);
        let keep = eax === ebp;
        if (!keep) { eax = VV(E - 0x48, esi, 0x1b0, ebx); keep = (eax & 0xff) !== 0; }
        if (!keep) { eax = A(E - 0x48, 0x00752d70, ebx, esi); keep = (eax & 0xff) !== 0; }
        if (!keep) {
          eax = A(E - 0x44, 0x00753030, ebx);
          if (eax !== 0) {
            eax = A(E - 0x44, 0x00753030, ebx);
            if (eax !== 0) eax = vb(m, eax, 4);
            eax = VV(E - 0x48, esi, 0x1a8, eax);
            keep = (eax & 0xff) !== 0;
          }
        }
        if (!keep) {
          eax = A(E - 0x44, 0x00753030, ebx);
          if (eax !== 0) {
            eax = A(E - 0x44, 0x00753030, ebx);
            eax = VV(E - 0x48, vb(m, eax, 4), 0x1a8, esi);
            keep = (eax & 0xff) !== 0;
          }
        }
        if (!keep) {
          // 0069130b: how many on the list rate the person higher (the
          // setg byte pushed as a whole edx; its upper bytes are taken
          // as 0 here)
          const kk = m.u32(u32(E + 8));
          eax = A(E - 0x58, 0x0068b4b0, kk, ebx, i8(m.u8(u32(e + 0x24))) > 0 ? 1 : 0, m.u8(u32(e + 0x26)), 0, 0);
          ebp = 0;
          m.w32(u32(E - 0x1c), eax);
          m.w32(u32(E - 0x28), 0);
          while (i16(ebp) < i16(m.u16(u32(E - 0x10)))) {
            eax = VV(E - 0x48, L, 0x24, ebp);
            if (ebx !== eax) {
              m.w32(u32(E - 0x44), 0);
              m.w32(u32(E - 0x48), esi);
              eax = VV(E - 0x50, L, 0x24, ebp);
              eax = A(E - 0x50, 0x0067b570, m.u32(u32(E - 0x2c)), eax, esi, 0);
              edi = eax;
              if (edi !== 0) {
                eax = VV(E - 0x48, L, 0x24, ebp);
                eax = A(E - 0x58, 0x0068b4b0, m.u32(u32(E + 8)), eax,
                  i8(m.u8(u32(edi + 0x24))) > 0 ? 1 : 0, m.u8(u32(edi + 0x26)), 0, 0);
                if ((m.u32(u32(E - 0x1c)) | 0) < (eax | 0)) m.w32(u32(E - 0x28), u32(m.u32(u32(E - 0x28)) + 1));
              }
              edi = m.u32(u32(E - 0x20));
            }
            ebp = u32(ebp + 1);
          }
          if (i16(m.u16(u32(E - 0x28))) > 3) return drop();
        }
        ebp = m.u32(u32(E + 8));
      }
      // 006913d6
      cb = vb(m, edi, 4);
      edi = cb;
      eax = VV(E - 0x44, cb, 0x98);
      m.w32(u32(E - 0x28), eax);
      if (eax === ebx) { h('ownclub'); return out(); }  // untested
      eax = VV(E - 0x44, esi, 8);
      m.w8(u32(E + 8), 0);
      const kind28 = x => {
        if (x === 0) return false;
        let r = VV(E - 0x44, x, 0x34);
        if (r === 0) return false;
        r = VV(E - 0x44, x, 0x34);
        r = VV(E - 0x44, r, 8);
        return r === 0x28;
      };
      if (m.u8(u32(e + 0x25)) === 2) {
        h('25:2');                                        // untested
        if (!kind28(ebx)) return out();
        edi = m.u32(u32(E - 0x28));
        if (!kind28(edi)) return out();
        m.w8(u32(E + 8), 1);
      } else {
        h('25:x');
        if (kind28(ebx)) {
          edi = m.u32(u32(E - 0x28));
          if (kind28(edi)) { h('both28'); m.w8(u32(E + 8), 1); } // untested
        }
      }
      // 006914ae
      m.w32(u32(E - 0x44), 0);
      const s6c = () => m.u32(u32(m.u32(u32(E - 0x2c)) + 0x6c));
      if (m.u8(u32(e + 0x24)) !== 0) {
        // 006916af
        h('24');   // reached on 222-d226; stops at 006c1920 (not ported): untested past it
        ebp = m.u32(u32(E - 0x24));
        edi = m.u32(u32(E - 0x2c));
        eax = A(E - 0x50, 0x006c6060, m.u32(u32(edi + 0x6c)), esi, ebp, 0);
        if (eax !== 0) return out();
        eax = A(E - 0x50, 0x006c23d0, null, esi, ebp, eax);
        if ((eax & 0xff) !== 0) return out();
        eax = A(E - 0x4c, 0x006c1920, m.u32(u32(edi + 0x6c)), esi, ebp);
        if ((eax & 0xff) !== 0xff) {
          eax = A(E - 0x50, 0x006d8760, m.u32(u32(edi + 0x6c)), esi, ebp, e);
          m.w32(u32(e + 0x20), eax);
        }
        eax = e;
        if (m.u32(u32(e + 0x20)) === 0xffffffff) flag();
        return out();
      }
      h('24:0');
      edi = m.u32(u32(E - 0x24));
      eax = A(E - 0x50, 0x006c6060, s6c(), esi, edi, 0);
      if (eax !== 0) { h('6c6060'); return out(); }     // untested
      eax = A(E - 0x50, 0x006c23d0, null, esi, edi, eax);
      if ((eax & 0xff) !== 0) { h('6c23d0'); return out(); } // untested
      if (m.u8(u32(E + 8)) === 0) {
        eax = A(E - 0x54, 0x006cd820, s6c(), esi, edi, e, u32(E - 0x2d));
        if ((eax & 0xff) === 0xff) { h('6cd820:ff'); flag(); return out(); } // untested
      }
      // 00691514 (untested to the end: the steps stop at 006cd820, 006caf50
      // or 006da2c0, none ported yet)
      eax = m.u32(u32(E - 0x28));
      if (eax !== 0) eax = VV(E - 0x44, eax, 8);
      eax = A(E - 0x54, 0x006caf50, null, edi, esi, 6, 1);
      if ((eax & 0xff) !== 0) {
        eax = VV(E - 0x48, esi, 0x28, 0);
        if (i8(eax) <= 0x18) {
          h('young');
          eax = A(E - 0x50, 0x006d8e10, s6c(), esi, edi, e);
          m.w32(u32(e + 0x20), eax);
          if ((eax | 0) > -1) return out();
        }
      }
      // 00691565
      let swap = false;
      const c28 = m.u32(u32(E - 0x28));
      if (c28 !== 0) {
        eax = A(E - 0x44, 0x004027f0, c28);
        if (eax !== 0) {
          m.w32(u32(E - 0x44), 0);
          eax = A(E - 0x48, 0x004027f0, c28);
          eax = A(E - 0x48, 0x0074ecf0, eax, 0);
          if ((eax & 0xff) !== 0) {
            eax = A(E - 0x48, 0x0074ecf0, edi, 1);
            if ((eax & 0xff) === 0) swap = true;
          }
        }
      }
      if (swap) {
        h('swap');
        const kb2 = vb(m, ebp, 4);
        eax = A(E - 0x50, 0x006c6060, s6c(), kb2, edi, 0);
        if (eax === 0) {
          edi = m.u32(kb2);
          eax = A(E - 0x44, 0x004027f0, m.u32(u32(E - 0x28)));
          eax = u32(C(R, E - 0x48, rg(), m.u32(u32(edi + 0xe4)), kb2, eax));
          let go = eax !== 0;
          if (go) { eax = A(E - 0x48, 0x0076aa90, ebp, 0); go = (eax | 0) < 0; }
          if (go) { eax = A(E - 0x48, 0x00982790, RNG, 6); go = (eax | 0) < 2; }
          if (go) go = m.u8(u32(E + 8)) === 0;
          if (go) {
            edi = m.u32(kb2);
            m.w32(u32(E - 0x44), 1);
            m.w32(u32(E - 0x48), DATE);
            eax = A(E - 0x4c, 0x004027f0, m.u32(u32(E - 0x28)));
            eax = u32(C(R, E - 0x50, rg(), m.u32(u32(edi + 0xe4)), kb2, eax));
            eax = A(E - 0x4c, 0x00762880, eax, DATE, 1);
            if (i16(eax) >= 0xdc) {
              eax = VV(E - 0x48, kb2, 0x28, 0);
              if (i8(eax) >= 0x11) {
                h('swap:go');
                edi = e;
                eax = A(E - 0x50, 0x006d8b50, s6c(), esi, m.u32(u32(E - 0x24)), e);
                m.w32(u32(e + 0x20), eax);
                return out();
              }
            }
          }
          edi = m.u32(u32(E - 0x24));
        }
      }
      // 00691692
      ebp = e;
      eax = A(E - 0x54, 0x006da2c0, s6c(), esi, edi, e, 0xffffffff);
      m.w32(u32(e + 0x20), eax);
      if (eax === 0xffffffff) { h('nooffer'); flag(); }
      else h('offered');
      return out();
    } finally {
      if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySld = api;
})(this);
