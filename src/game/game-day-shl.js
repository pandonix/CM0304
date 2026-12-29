// W2-SHL: SHORTLIST_MAN's slot-4 handler 006a3450 with its time-message
// body (docs/game-day.md, W2-SHL section), ported from cm0304.exe 4.1.5 by
// its disassembly.
//
//   006a3450  SHORTLIST_MAN slot 4 (whole). W2-H1 (game-day-h1.js) ported
//             it up to the body at 006a3497; this file loads after H1's and
//             registers the whole function again (Object.assign in
//             game-load.js: the later one wins).
//   006a28a0  the hourly pass over a window of the managers' shortlists
//   004027f0  a person's first club (its list +0x58, entry 0)
// Not ported (the next stops) are listed in the docs section.
//
// Conventions as in game-day-con.js: a port is fn(R, ecx, ...stack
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

  const DATE = 0x00d54f98, DAY = 0x00d54f9c;
  const KEY_OBJ = 0x00d0d309, KEY_A = 0x00d0d312, KEY_B = 0x00d0d315;
  const CLUBS = 0x00d54edc, PEOPLE_T = 0x00d54ec8, RNG = 0x00eee510;
  const TEB = 0x0efe0000;

  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }

  // the branches taken (labels; read by src/test/game-day-shl.test.js to
  // list the untested ones)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // an SEH record on a frame aligned to 8 (push ebp; mov ebp, esp; and esp,
  // -8): A = (E-4) & ~7, the record at A-0xc .. A-4 (state -1); as
  // game-day-cr.js
  function sehA(R, E, handler) {
    const m = R.m;
    const Aa = u32((E - 4) & ~7);
    m.w32(u32(Aa - 4), 0xffffffff);
    m.w32(u32(Aa - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return { Aa, done: () => {} };
    m.w32(u32(Aa - 0xc), m.u32(TEB));
    m.w32(TEB, u32(Aa - 0xc));
    return { Aa, done: () => m.w32(TEB, m.u32(u32(Aa - 0xc))) };
  }

  // 004027f0 (thiscall on a person): the byte count +0x60 above 0: its list
  // +0x58's vf 0x24(0); else 0.
  def(0x004027f0, 0, 'u32', (R, p) => {
    const m = R.m, E = R.sp;
    if (i8(m.u8(u32(p + 0x60))) <= 0) return 0;
    m.w32(u32(E - 8), 0x00402804);
    return u32(vat(R, u32(E - 8), u32(p + 0x58), 0x24, 0));
  });

  // 004047b0 (thiscall on a table holder; i; ret 4): its table +0x34:
  // i == -1: 0; i below the first part's count +0x14: the part +0xc's vf
  // 0x24(i), else below the main list's count ([+0] +8): its vf 0x24(i)
  // (tail calls, entered at E with i at E+4), else 0.
  def(0x004047b0, 1, 'u32', (R, t, i) => {
    const m = R.m, E = R.sp;
    i = u32(i);
    const T = m.u32(u32(t + 0x34));
    if (i === 0xffffffff) return 0;                       // untested
    if ((i | 0) < (m.u32(u32(T + 0x14)) | 0)) return u32(vat(R, E, u32(T + 0xc), 0x24, i));
    const L = m.u32(T);
    if ((i | 0) < (m.u32(u32(L + 8)) | 0)) return u32(vat(R, E, L, 0x24, i));
    return 0;                                             // untested
  });

  // 0067dea0 (thiscall on SHORTLIST_MAN; t, a2; ret 8): clears the
  // entries of the manager's shortlist record t (count byte +1, entries
  // +4, 0x28 bytes each; the manager id +8 in the club table +0x64) whose
  // +0x20 is -1 (or below) or a2: when +0x14 names a person of +0x60 and
  // +0x1c differs, 0067b830(that person, the club); when +0x18 != +0x14
  // and +0x14 is a person whose club (vf 0x90, 0074d2e0) is not this one,
  // +0x18 = +0x14; then +0x14, +0x1c = -1 and the bytes +0x24, +0x27 = 0.
  // ecx pushed at E-4, esi, edi, ebp, ebx saved at E-8 .. E-0x14; the
  // entry index is kept in the argument slot E+4.
  def(0x0067dea0, 2, 'u32', (R, s, t, a2) => {
    const m = R.m, E = R.sp;
    s = u32(s); t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    let ebx = r0.ebx, ebp = r0.ebp, esi = t, edi = 0;
    const rg = () => ({ ebx, ebp, esi, edi });
    if (t === 0) return 0;                                // untested
    const L = m.u32(m.u32(u32(s + 0x64)));
    let eax = m.u32(u32(t + 8));
    if ((eax | 0) >= (m.u32(u32(L + 8)) | 0)) return eax; // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    eax = u32(V(R, E - 0x18, rg(), L, 0x24, eax));
    ebp = eax;
    if (ebp === 0) return eax;                            // untested
    m.w32(u32(E + 4), 0);
    eax = lo(eax, m.u8(u32(t + 1)));
    if (i8(eax & 0xff) <= 0) return eax;                  // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    ebx = 0xffffffff;
    for (;;) {
      const en = u32(m.u32(u32(t + 4)) + edi);
      const c20 = m.u32(u32(en + 0x20));
      if ((c20 | 0) <= -1 || c20 === u32(a2)) {
        h('de:clear');
        eax = m.u32(u32(en + 0x14));
        let next = false;
        if ((eax | 0) > -1) {
          const L60 = m.u32(m.u32(u32(s + 0x60)));
          if ((eax | 0) >= (m.u32(u32(L60 + 8)) | 0)) next = true;      // untested
          else {
            eax = u32(V(R, E - 0x1c, rg(), L60, 0x24, eax));
            if (eax === 0) next = true;                                   // untested
            else if (m.u32(u32(en + 0x14)) !== m.u32(u32(en + 0x1c))) {
              h('de:b830');
              eax = u32(C(R, E - 0x20, rg(), 0x0067b830, s, eax, ebp));
            }
          }
        }
        if (!next) {
          // 0067df47
          const e2 = u32(m.u32(u32(t + 4)) + edi);
          const x = m.u32(u32(e2 + 0x14));
          if (m.u32(u32(e2 + 0x18)) !== x && (x | 0) > -1) {
            h('de:who');
            const S = m.u32(0x00d54efc);
            if ((x | 0) < (m.u32(u32(S + 0x14)) | 0)) eax = u32(V(R, E - 0x1c, rg(), u32(S + 0xc), 0x24, x));
            else {
              const M = m.u32(S);
              eax = (x | 0) < (m.u32(u32(M + 8)) | 0) ? u32(V(R, E - 0x1c, rg(), M, 0x24, x)) : 0;
            }
            if (eax !== 0) {
              const id = () => m.u32(u32(m.u32(u32(t + 4)) + edi + 0x14));
              eax = u32(C(R, E - 0x1c, rg(), 0x004047b0, PEOPLE_T, id()));
              eax = u32(V(R, E - 0x18, rg(), eax, 0x90));
              if (eax !== 0) {
                eax = u32(C(R, E - 0x1c, rg(), 0x004047b0, PEOPLE_T, id()));
                eax = u32(V(R, E - 0x18, rg(), eax, 0x90));
                eax = u32(C(R, E - 0x18, rg(), 0x0074d2e0, eax));
                if (eax !== ebp) {
                  const e3 = u32(m.u32(u32(t + 4)) + edi);
                  m.w32(u32(e3 + 0x18), m.u32(u32(e3 + 0x14)));
                }
              }
            }
          }
          // 0067dfe6
          m.w32(u32(m.u32(u32(t + 4)) + edi + 0x14), ebx);
          m.w32(u32(m.u32(u32(t + 4)) + edi + 0x1c), ebx);
          m.w8(u32(m.u32(u32(t + 4)) + edi + 0x24), 0);
          m.w8(u32(m.u32(u32(t + 4)) + edi + 0x27), 0);
        }
      } else h('de:keep');
      // 0067e004
      eax = u32(m.u32(u32(E + 4)) + 1);
      edi = u32(edi + 0x28);
      m.w32(u32(E + 4), eax);
      if (!((eax | 0) < i8(m.u8(u32(t + 1))))) break;
    }
    return eax;
  });

  // 006a1840 (thiscall on SHORTLIST_MAN; id, a2, a3, a4; ret 0x10): for a
  // manager id with a shortlist record (the table +0x50, 20 bytes each, up
  // to +0x54 records; +0x59 set; its first byte not 0xff) and a club in
  // the club table +0x64 (taken from 00d54edc when 0) whose 004027d0(0)
  // is set: 0067dea0(record, a4), then 0069de10(record, that, a3 | 0x10,
  // a2). esi saved at E-4, edi at E-8, ebx at E-0xc.
  def(0x006a1840, 4, 'u32', (R, s, id, a2, a3, a4) => {
    const m = R.m, E = R.sp;
    s = u32(s); id = u32(id);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'esi');
    let ebx = r0.ebx, ebp = r0.ebp, esi = s, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi });
    let ecx = m.u32(u32(s + 0x64));
    if (ecx === 0) {                                      // untested
      const eax = m.u32(0x00d54edc);
      m.w32(u32(s + 0x64), eax);
      ecx = eax;
      if (ecx === 0) return u32(C(R, E - 0x14, rg(), 0x00981500, null, 0, 0x00bfe2e8, 0));
    }
    let eax = id;
    if ((id | 0) < 0) return eax;                         // untested
    saveReg(R, u32(E - 8), 'edi');
    if ((id | 0) > (m.u32(u32(m.u32(ecx) + 8)) | 0)) return eax;        // untested
    eax = lo(eax, m.u8(u32(s + 0x59)));
    if ((eax & 0xff) === 0) return eax;                   // untested
    const n = m.u32(u32(s + 0x54));
    if ((n | 0) < 0 || (id | 0) >= (n | 0)) return eax;  // untested
    edi = u32(m.u32(u32(s + 0x50)) + 20 * id);
    if (edi === 0) return eax;                            // untested
    if (m.u8(edi) === 0xff) return eax;                   // untested
    eax = u32(C(R, E - 0x10, rg(), 0x00404730, ecx, id));
    if (eax === 0) return eax;                            // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    eax = u32(C(R, E - 0x14, rg(), 0x004027d0, eax, 0));
    ebx = eax;
    if (ebx === 0) return eax;                            // untested
    eax = u32(C(R, E - 0x18, rg(), 0x0067dea0, s, edi, u32(a4)));
    return u32(C(R, E - 0x20, rg(), 0x0069de10, s, edi, ebx, u32(a3) | 0x10, u32(a2)));
  });

  // an SEH record at E-0xc .. E-4 (state -1), as game-day-con.js
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // 00807160 (thiscall on the transfer data; out, club, person, D; ret
  // 0x10): the date a person's move could next happen, into *out (vtable
  // 00add61c, byte +8 = 0x39); D (0: the game date) its start. SEH
  // (handler 00a7dc38, state 0 at E-4); ebx, ebp, esi, edi saved at
  // E-0x28 .. E-0x34 = S; a local date at S+0x1c (vtable 00add61c, 1900
  // day 0). The cached year start (00d55740 the year, 00d55744 the date,
  // from 007cee40) renewed when D's year differs; days since it
  // (00975ee0) folded below 365. The first window entry of the list +4
  // (count byte +0xc; the index byte in the argument slot E+0x10) with
  // 00806460(entry, club, person) and 008066e0(days, D, entry, entry+6):
  // 00806350(entry+6 by value, days, D, 0) days on from D (009761a0)
  // into the local, moved on by 364 days (00995c20) while D is later;
  // out = the local. None: out = the local set to D (009957d0) plus 30
  // days (00995c20(out, 0x1e)). eax: out.
  def(0x00807160, 4, 'u32', (R, s, out, club, person, D) => {
    const m = R.m, E = R.sp;
    s = u32(s); out = u32(out);
    const r0 = R.regs || {};
    const done = seh(R, E, 0x00a7dc38);
    try {
      const S = u32(E - 0x34);
      saveReg(R, u32(E - 0x28), 'ebx');
      saveReg(R, u32(E - 0x2c), 'ebp');
      m.w32(u32(E - 0x24), 0);
      saveReg(R, u32(E - 0x30), 'esi');
      saveReg(R, u32(E - 0x34), 'edi');
      let ebx = r0.ebx, ebp = u32(D), esi = r0.esi, edi = s;
      const rg = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
      m.w16(u32(S + 0x22), 0x76c);
      m.w16(u32(S + 0x20), 0);
      m.w32(u32(S + 0x1c), 0x00add61c);
      m.w8(u32(S + 0x24), 0);
      m.w32(u32(E - 4), 0);
      if (ebp === 0) ebp = DATE;
      let eax = m.u16(u32(ebp + 6));
      if (eax !== m.u16(0x00d55740)) {
        m.w16(0x00d55740, eax);
        eax = A(S - 0xc, 0x007cee40, null, u32(S + 0x10), eax);
        m.w16(0x00d5574a, m.u16(u32(eax + 6)));
        m.w16(0x00d55748, m.u16(u32(eax + 4)));
      }
      eax = A(S - 8, 0x00975ee0, ebp, 0x00d55744);
      ebx = eax;
      if (i16(ebx) > 0x16c) {
        const x = (ebx - 0x16d) & 0xffff;
        const hi = Number((BigInt(x) * 0x68168169n) >> 32n);
        const q = ((((x - hi) >>> 1) + hi) >>> 8);
        ebx = u32(ebx + u32(0xfffffe94 - Math.imul(q, 0x16c)));
      }
      m.w8(u32(E + 0x10), 0);
      let found = 0;
      if (i8(m.u8(u32(s + 0xc))) > 0) {
        for (;;) {
          eax = u32(V(R, S - 8, rg(), u32(s + 4), 0x24, m.u32(u32(E + 0x10))));
          esi = eax;
          eax = A(S - 0x10, 0x00806460, s, esi, u32(club), u32(person));
          if ((eax & 0xff) !== 0) {
            eax = A(S - 0x14, 0x008066e0, s, ebx, ebp, esi, u32(esi + 6));
            if ((eax & 0xff) !== 0) { found = esi; break; }
          }
          const al = (m.u8(u32(E + 0x10)) + 1) & 0xff;
          eax = lo(eax, al);
          m.w8(u32(E + 0x10), al);
          if (!(i8(al) < i8(m.u8(u32(s + 0xc))))) break;
        }
      }
      if (!found) {
        h('807:none');                                    // untested
        eax = A(S - 8, 0x009957d0, u32(S + 0x1c), ebp);
        esi = out;
        A(S - 0xc, 0x00995c20, u32(S + 0x1c), out, 0x1e);
        return out;
      }
      // 008072aa: the entry's end (6 bytes at +6) by value; the word's
      // upper half is what the 008066e0 call left at S-0x10
      h('807:found');
      m.w32(u32(S - 0x14), m.u32(u32(esi + 6)));
      m.w16(u32(S - 0x10), m.u16(u32(esi + 0xa)));
      esi = u32(esi + 6);
      eax = A(S - 0x18, 0x00806350, s, m.u32(u32(S - 0x14)), m.u32(u32(S - 0x10)), ebx, ebp, 0);
      eax = A(S - 8, 0x009761a0, ebp, eax);
      eax = A(S - 8, 0x009957d0, u32(S + 0x1c), eax);
      let dx = m.u16(u32(S + 0x20)), cx = m.u16(u32(S + 0x22));
      esi = 0x00ab53bc;
      for (;;) {
        const ay = m.u16(u32(ebp + 6));
        let later;
        if (ay > cx) later = true;
        else if (ay < cx) later = false;
        else later = i16(m.u16(u32(ebp + 4))) > i16(dx);
        if (!later) break;
        h('807:year');                                    // untested
        eax = A(S - 0xc, 0x00995c20, u32(S + 0x1c), u32(S + 0x10), 0x16c);
        cx = m.u16(u32(eax + 6));
        m.w16(u32(S + 0x22), cx);
        dx = m.u16(u32(eax + 4));
        m.w16(u32(S + 0x20), dx);
        m.w8(u32(S + 0x24), m.u8(u32(eax + 8)));
        m.w32(u32(S + 0x10), esi);
      }
      m.w16(u32(out + 6), cx);
      m.w16(u32(out + 4), dx);
      m.w32(out, 0x00add61c);
      m.w8(u32(out + 8), 0x39);
      return out;
    } finally {
      done();
    }
  });

  // a pointer list's remove-by-match (00760b60 / 0075a350): the list at L
  // (data +4, word count +8), the functor at F (vtable `vt`, +4 the key's
  // address) asked on &data[i] (its vf 0 entered at sp); the first match
  // removed by the list's vf 0x10(i, 1, 0) (entered at sp - 0xc). al = 1
  // then, else 0.
  function removeMatch(R, sp, regs, L, F, vt, key) {
    const m = R.m;
    m.w32(u32(F), vt);
    m.w32(u32(F + 4), key);
    let eax = 0;
    if (m.u32(u32(L + 4)) === 0) return { eax: 0 };                         // untested
    const last = i16(m.u16(u32(L + 8))) - 1;
    let i = 0;
    let rg = Object.assign({}, regs, { ebx: u32(last), esi: L, edi: 0 });
    if (last < 0) return { eax: lo(m.u32(u32(L + 4)), 0) };                // untested
    for (; i <= last; i++) {
      rg = Object.assign({}, rg, { edi: u32(i) });
      eax = u32(withRegs(R, rg, () => vat(R, u32(sp), u32(F), 0, u32(m.u32(u32(L + 4)) + 4 * i))));
      if ((eax & 0xff) !== 0) {
        eax = u32(withRegs(R, rg, () => vat(R, u32(sp - 8), L, 0x10, u32(i), 1, 0)));
        return { eax: lo(eax, 1) };
      }
    }
    return { eax: lo(eax, 0) };
  }

  // 00760b60 (thiscall on a contract; club; ret 4): removes club from the
  // contract's list +0x68 (functor 00afcc18 at E-8 on the argument slot).
  // ebx, esi saved at E-0xc, E-0x10, edi at E-0x14.
  def(0x00760b60, 1, 'u32', (R, c) => {
    const m = R.m, E = R.sp;
    c = u32(c);
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    return removeMatch(R, E - 0x1c, R.regs || {}, u32(c + 0x68), u32(E - 8), 0x00afcc18, u32(E + 4)).eax;
  });

  // 0075a350 (thiscall on a club; p; ret 4): p == 0: al = 0; else removes
  // p's id (+8, written over the argument slot) from the club's list
  // +0x100 (functor 00ae2b30 at E-8). ebx, esi saved at E-0xc, E-0x10, edi
  // at E-0x14.
  def(0x0075a350, 1, 'u32', (R, cl, p) => {
    const m = R.m, E = R.sp;
    cl = u32(cl); p = u32(p);
    if (p === 0) return 0;                                // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'esi');
    m.w32(u32(E + 4), m.u32(u32(p + 8)));
    saveReg(R, u32(E - 0x14), 'edi');
    return removeMatch(R, E - 0x1c, R.regs || {}, u32(cl + 0x100), u32(E - 8), 0x00ae2b30, u32(E + 4)).eax;
  });

  // 0067b830 (thiscall on SHORTLIST_MAN; person, club; ret 8): the person
  // taken off the club's lists: none without the person, its contract
  // (00722030, written over the argument slot E+4) or the club (al = 0),
  // nor when the club's first manager's club (004027f0) has 0074ecf0(1).
  // 00760b60(contract, club), 0075a350(club, person); a debug string
  // (0097cd70 with the text 00bfda10 / 00bfd990, 00979650 twice, 00401290)
  // built and dropped when either finds nothing; when 0075a350 found the
  // person but 00760b60 did not, the contract's byte +0x94 is lowered.
  // Then 0076e430 on the contract's 00722050 when there is one. al = 1.
  // SEH (handler 00a6b1c0) at E-0xc .. E-4; ebx, edi, ebp, esi saved at
  // E-0x28 .. E-0x34; the strings at E-0x24, E-0x18 (vtable 00ab53f8).
  def(0x0067b830, 2, 'u32', (R, s, p, club) => {
    const m = R.m, E = R.sp;
    s = u32(s); p = u32(p); club = u32(club);
    const r0 = R.regs || {};
    const prev = m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, E, 0x00a6b1c0);
    try {
      saveReg(R, u32(E - 0x28), 'ebx');
      saveReg(R, u32(E - 0x2c), 'edi');
      let ebx = lo(r0.ebx || 0, 0), ebp = r0.ebp, esi = r0.esi, edi = p;
      const rg = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg(), addr, ecx, ...x));
      const VV = (sp, obj, slot, ...x) => u32(V(R, sp, rg(), obj, slot, ...x));
      if (p === 0) return lo(prev, 0);                    // untested
      saveReg(R, u32(E - 0x30), 'ebp');
      let eax = A(E - 0x34, 0x00722030, p);
      ebp = eax;
      m.w32(u32(E + 4), ebp);
      if (ebp === 0) return 0;                            // untested
      saveReg(R, u32(E - 0x34), 'esi');
      esi = club;
      if (esi === 0) return lo(eax, 0);                   // untested
      const first = () => {
        if (i8(m.u8(u32(club + 0x60))) <= 0) return 0;    // untested
        return VV(E - 0x3c, u32(club + 0x58), 0x24, 0);
      };
      if (i8(m.u8(u32(club + 0x60))) > 0) {
        eax = VV(E - 0x3c, u32(club + 0x58), 0x24, 0);
        if (eax !== 0) {
          eax = A(E - 0x3c, 0x004027f0, club);
          eax = A(E - 0x3c, 0x0074ecf0, eax, 1);
          if ((eax & 0xff) !== 0) return lo(eax, 0);      // untested
        }
      }
      // 0067b8db
      eax = A(E - 0x3c, 0x00760b60, ebp, club);
      ebp = 0x00ab53f8;
      const debug = (at, text, state) => {
        A(E - 0x3c, 0x0097cd70, at, text);
        m.w32(at, ebp);
        m.w32(u32(E - 4), state);
        A(E - 0x44, 0x00979650, at, 1, u32(p + 0xc), 0xffffffff);
        const f = first();
        A(E - 0x44, 0x00979650, at, 2, f !== 0 ? u32(f + 0xc) : 0, 0xffffffff);
        m.w32(u32(E - 4), 0xffffffff);
        return A(E - 0x38, 0x00401290, at);
      };
      if ((eax & 0xff) === 0) {
        h('b830:dbg1');
        eax = debug(u32(E - 0x24), 0x00bfda10, 0);
        ebx = lo(ebx, 1);
      }
      // 0067b955
      eax = A(E - 0x3c, 0x0075a350, club, p);
      if ((eax & 0xff) === 0) {
        h('b830:dbg2');
        edi = u32(p + 0xc);
        eax = debug(u32(E - 0x18), 0x00bfd990, 1);
      } else if ((ebx & 0xff) === 0) {
        h('b830:dec');
        const c = m.u32(u32(E + 4));
        m.w8(u32(c + 0x94), (m.u8(u32(c + 0x94)) - 1) & 0xff);
      }
      // 0067b9cc
      esi = m.u32(u32(E + 4));
      const vb = u32(esi + 4 + m.u32(u32(m.u32(u32(esi + 4)) + 4)));
      eax = A(E - 0x38, 0x00722050, vb);
      if (eax !== 0) {
        eax = A(E - 0x38, 0x00722050, vb);
        eax = A(E - 0x38, 0x0076e430, eax);
      }
      return lo(eax, 1);
    } finally {
      done();
    }
  });

  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // 0076bb20 (thiscall on a person x): for each entry i (from the last;
  // the byte index at E-4 over x's low bytes, pushed whole) of the list
  // at x+0x30: when 0099bda0 of it has a +0x1c that is neither x's base
  // vf 0x98 nor vf 0x60, the list's vf 0x10(i, 1, 1). ecx pushed at E-4,
  // esi at E-8, ebx, ebp, edi at E-0xc .. E-0x14.
  def(0x0076bb20, 0, 'u32', (R, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), x);
    saveReg(R, u32(E - 8), 'esi');
    let eax = m.u32(u32(x + 0x30));
    if (eax === 0) return eax;                            // untested
    let al = (m.u8(u32(eax + 8)) - 1) & 0xff;
    eax = lo(eax, al);
    m.w8(u32(E - 4), al);
    if (i8(al) <= -1) return eax;
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'edi');
    let ebx = r0.ebx, ebp = r0.ebp, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi: x, edi });
    for (;;) {
      ebx = m.u32(u32(E - 4));
      eax = u32(V(R, E - 0x1c, rg(), m.u32(u32(x + 0x30)), 0x24, ebx));
      edi = eax;
      eax = u32(C(R, E - 0x18, rg(), 0x0099bda0, edi));
      ebp = m.u32(u32(eax + 0x1c));
      eax = u32(V(R, E - 0x18, rg(), vb(m, x, 4), 0x98));
      if (ebp !== eax) {
        eax = u32(C(R, E - 0x18, rg(), 0x0099bda0, edi));
        edi = m.u32(u32(eax + 0x1c));
        eax = u32(V(R, E - 0x18, rg(), vb(m, x, 4), 0x60));
        if (edi !== eax) { h('bb20:drop');   // untested
          eax = u32(V(R, E - 0x24, rg(), m.u32(u32(x + 0x30)), 0x10, ebx, 1, 1)); }
      }
      al = (m.u8(u32(E - 4)) - 1) & 0xff;
      eax = lo(eax, al);
      m.w8(u32(E - 4), al);
      if (!(i8(al) > -1)) break;
    }
    return eax;
  });

  // 0076e3f0 (thiscall on a person x): the list +0x30 renewed (0076bb20,
  // a tail call) or made (0x0c bytes from 009740c0: vtable 00c13e7c, +4
  // 0, +8 0; 0 when the allocation fails). esi saved at E-4.
  def(0x0076e3f0, 0, 'u32', (R, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    if (m.u32(u32(x + 0x30)) !== 0) return u32(withRegs(R, { esi: (R.regs || {}).esi }, () => at(R, E, 0x0076bb20, x)));
    h('e3f0:new');                                        // untested
    const r0 = R.regs || {};
    const eax = u32(C(R, E - 0xc, { ebx: r0.ebx, ebp: r0.ebp, esi: x, edi: r0.edi }, 0x009740c0, null, 0xc));
    if (eax === 0) { m.w32(u32(x + 0x30), 0); return 0; } // untested
    m.w32(u32(eax + 4), 0);
    m.w8(u32(eax + 8), 0);
    m.w32(eax, 0x00c13e7c);
    m.w32(u32(x + 0x30), eax);
    return eax;
  });

  // 0075fcc0 (thiscall on a club part; flags byte; ret 4): flags 0: ax =
  // the word +0x70; else how many of the list +0x68 (word count +0x70)
  // have 00755950(0) set (flag 1) or clear (flag 2), in ax. ecx pushed
  // at E-4 (the counter), ebx, ebp, esi at E-8 .. E-0x10, edi at E-0x14.
  def(0x0075fcc0, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    const bl = f & 0xff;
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 4), 0);
    let eax = eaxIn(R);
    if (bl === 0) return lo16(eax, m.u16(u32(t + 0x70)));            // untested
    if (i16(m.u16(u32(t + 0x70))) > 0) {
      saveReg(R, u32(E - 0x14), 'edi');
      const rg = i => ({ ebx: lo(r0.ebx || 0, bl), ebp: t, esi: u32(i), edi: u32(t + 0x68) });
      for (let i = 0; ; ) {
        eax = u32(V(R, E - 0x1c, rg(i), u32(t + 0x68), 0x24, u32(i)));
        eax = u32(C(R, E - 0x1c, rg(i), 0x00755950, eax, 0));
        const hit = (eax & 0xff) !== 0 ? (bl & 1) : (bl & 2);
        if (hit) m.w32(u32(E - 4), u32(m.u32(u32(E - 4)) + 1));
        i++;
        if (!(i16(i) < i16(m.u16(u32(t + 0x70))))) break;
      }
    }
    return lo16(eax, m.u16(u32(E - 4)));
  });

  // 0075e040 (thiscall on a club; p; ret 4): 1 when the id of p's base
  // (+8 of its first virtual base, written over the argument slot) is in
  // the club's list +0x13c (word count +0x140; functor 00ae2b30 at E-8),
  // else 0. esi, edi saved at E-0xc, E-0x10, ebx at E-0x14.
  def(0x0075e040, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    m.w32(u32(E + 4), m.u32(u32(vb(m, p, 4) + 8)));
    m.w32(u32(E - 8), 0x00ae2b30);
    m.w32(u32(E - 4), u32(E + 4));
    if (m.u32(u32(t + 0x13c)) === 0) return 0;           // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    const last = i16(m.u16(u32(t + 0x140))) - 1;
    for (let i = 0; i <= last; i++) {
      const eax = u32(withRegs(R, { ebx: u32(last), esi: u32(i), edi: t, ebp: r0.ebp }, () =>
        vat(R, u32(E - 0x1c), u32(E - 8), 0, u32(m.u32(u32(t + 0x13c)) + 4 * i))));
      if ((eax & 0xff) !== 0) return 1;
    }
    return 0;
  });

  // 0076e430 (thiscall on a person x): renews x's list +0x30 (0076e3f0,
  // a tail call entered at E) when x's club side says so: its vf 0x90's
  // club (0074d2e0) or vf 0x84's (0074d2f0) has a 00753030 whose virtual
  // base's vf 0x140 is set; or its vf 0x60 has 0075e040(007220f0 of x);
  // or its second virtual base's 0075fcc0(1) is not 0. Else the list +0x30
  // is deleted (its vf 0(1)) and cleared. esi saved at E-4.
  def(0x0076e430, 0, 'u32', (R, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'esi');
    let edi = r0.edi;
    const rg = () => ({ ebx: r0.ebx, ebp: r0.ebp, esi: x, edi });
    const A = (sp, addr, ecx, ...a) => u32(C(R, sp, rg(), addr, ecx, ...a));
    const VV = (sp, obj, slot, ...a) => u32(V(R, sp, rg(), obj, slot, ...a));
    const B = () => vb(m, x, 4);
    const renew = () => u32(withRegs(R, { esi: r0.esi }, () => at(R, E, 0x0076e3f0, x)));
    const side = (slot, getClub) => {
      let eax = VV(E - 8, B(), slot);
      if (eax === 0) return false;
      eax = A(E - 8, getClub, VV(E - 8, B(), slot));
      if (eax === 0) return false;
      eax = A(E - 8, 0x00753030, A(E - 8, getClub, VV(E - 8, B(), slot)));
      if (eax === 0) return false;
      eax = A(E - 8, 0x00753030, A(E - 8, getClub, VV(E - 8, B(), slot)));
      eax = VV(E - 8, vb(m, eax, 4), 0x140);
      return (eax & 0xff) !== 0;
    };
    if (side(0x90, 0x0074d2e0)) { h('e430:90'); return renew(); }
    if (side(0x84, 0x0074d2f0)) { h('e430:84'); return renew(); }          // untested
    // 0076e565
    let eax = VV(E - 8, B(), 0x60);
    if (eax !== 0) {
      saveReg(R, u32(E - 8), 'edi');
      edi = B();
      eax = A(E - 0xc, 0x007220f0, B());
      const a = eax;
      eax = VV(E - 0x10, edi, 0x60);
      eax = A(E - 0x10, 0x0075e040, eax, a);
      edi = r0.edi;
      if ((eax & 0xff) !== 0) { h('e430:60'); return renew(); }          // untested
    }
    // 0076e5a7
    eax = A(E - 0xc, 0x0075fcc0, vb(m, x, 8), 1);
    if ((eax & 0xffff) !== 0) { h('e430:fcc0'); return renew(); }       // untested
    h('e430:drop');
    const o = m.u32(u32(x + 0x30));
    if (o !== 0) eax = VV(E - 0xc, o, 0, 1);
    m.w32(u32(x + 0x30), 0);
    return eax;
  });

  // 00976110 (thiscall on a date: day +4, year +6): the day of the month
  // (from 1): the day less the first entry, searching down from 11, of
  // the month table (00d44288 in a leap year by 00975bd0, else 00d44270)
  // below it; ax 0 when none. esi saved at E-4. The upper half of eax is
  // 00975bd0's.
  def(0x00976110, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    let eax = u32(C(R, E - 0xc, { esi: t, ebx: r0.ebx, ebp: r0.ebp, edi: r0.edi }, 0x00975bd0, null, m.u16(u32(t + 6))));
    const tab = (eax & 0xff) !== 0 ? 0x00d44288 : 0x00d44270;
    eax = lo16(eax, m.u16(u32(t + 4)));
    for (let k = 0xb; k >= 0; k--) {
      const v = i16(m.u16(u32(tab + 2 * k)));
      if (v < i16(eax)) return u32(eax - v);
    }
    return lo16(eax, 0);                                  // untested
  });

  // 00677210 (thiscall on SHORTLIST_MAN): frees +0x4c (00a3ff52) when set
  // and clears it. esi saved at E-4. eax: the free's, or 0.
  def(0x00677210, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'esi');
    const p = m.u32(u32(s + 0x4c));
    if (p === 0) return 0;                                // untested
    const r0 = R.regs || {};
    const eax = u32(C(R, E - 0xc, { esi: s, ebx: r0.ebx, ebp: r0.ebp, edi: r0.edi }, 0x00a3ff52, null, p));
    m.w32(u32(s + 0x4c), 0);
    return eax;
  });

  // 00401450: eax = the dword at 00d1f814 (a vf 4)
  def(0x00401450, 0, 'u32', R => R.m.u32(0x00d1f814));

  // 00964070 (thiscall on a word-counted pointer list {+4 data}; i, j as
  // words; ret 8): swaps data[i] and data[j]. esi, edi saved at E-4, E-8.
  // eax: 4 * j.
  def(0x00964070, 2, 'u32', (R, t, i, j) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const d = m.u32(u32(t + 4));
    const pi = u32(d + 4 * i16(i)), oj = u32(4 * i16(j));
    const x = m.u32(pi);
    m.w32(pi, m.u32(u32(oj + d)));
    m.w32(u32(oj + m.u32(u32(t + 4))), x);
    return oj;
  });

  // 0052dd20 (thiscall on a word-counted pointer list {vftable, data +4,
  // count word +8}; i, n, keep; ret 0xc): vf 0x10, remove entry i (n not
  // read). keep (byte) 0 and i not the last: swap with the last (00964070)
  // and remove the last (vf 0x10(last, 1, 1)); else the entries after i
  // move down one and the count drops. esi saved at E-4 (edi at E-8 for a
  // moment). eax: as the original leaves it.
  def(0x0052dd20, 3, 'u32', (R, t, i, n, keep) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const ii = i16(i);
    if ((keep & 0xff) === 0) {
      const cnt = m.u16(u32(t + 8));
      saveReg(R, u32(E - 8), 'edi');
      if (ii !== i16(cnt) - 1) {
        h('dd20:swap');
        const r0 = R.regs || {};
        const rg = { ebx: r0.ebx, ebp: r0.ebp, esi: t, edi: r0.edi };
        C(R, E - 0x10, rg, 0x00964070, t, u32(i), u32(cnt - 1));
        const last = (m.u16(u32(t + 8)) - 1) & 0xffff;
        return u32(V(R, E - 0x14, rg, t, 0x10, lo16(0, last), 1, 1));
      }
    }
    h('dd20:shift');
    let eax = u32(ii);
    const c = i16(m.u16(u32(t + 8)));
    if ((eax | 0) < c - 1) {
      do {
        const d = m.u32(u32(t + 4));
        m.w32(u32(d + 4 * eax), m.u32(u32(d + 4 * eax + 4)));
        eax = u32(eax + 1);
      } while ((eax | 0) < i16(m.u16(u32(t + 8))) - 1);
    }
    m.w16(u32(t + 8), (m.u16(u32(t + 8)) - 1) & 0xffff);
    return eax;
  });

  // 00535bb0 (thiscall, a vf 0x60): al = the byte +0x64, the rest of eax
  // the caller's
  def(0x00535bb0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(t + 0x64))));
  // 00771260 (thiscall, a vf 0x24): eax = +0x30 with al = its byte +0xd
  def(0x00771260, 0, 'u32', (R, t) => {
    const x = R.m.u32(u32(t + 0x30));
    return lo(x, R.m.u8(u32(x + 0xd)));
  });

  // 00808b20 (thiscall on a list holder: list +4, count byte +0xc): al = 1
  // when an entry's byte +0xc is 1, else 0. ecx pushed at E-4 (its low
  // byte the index, the upper bytes `this`'s, pushed whole as the vf 0x24
  // argument), ebx, esi, edi saved at E-8 .. E-0x10.
  def(0x00808b20, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r0 = R.regs || {};
    let eax = lo(eaxIn(R), m.u8(u32(t + 0xc)));
    let bl = 0;
    m.w8(u32(E - 4), 0);
    if (i8(eax & 0xff) > 0) {
      for (;;) {
        eax = u32(V(R, E - 0x18, { ebx: lo(r0.ebx || 0, bl), esi: u32(t + 4), edi: t }, u32(t + 4), 0x24, m.u32(u32(E - 4))));
        if (m.u8(u32(eax + 0xc)) === 1) return lo(eax, 1);
        eax = lo(eax, m.u8(u32(t + 0xc)));
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
        if (!(i8(bl) < i8(eax & 0xff))) break;
      }
    }
    return lo(eax, 0);
  });

  // 0061f580 (p; ret 4; ecx not read): al = 1 when p has a contract
  // (00722030) and one of its entries (vf 0xa8 the count, vf 0xa4(i)) is
  // there with the byte 0x57, else 0. esi saved at E-4, ebx at E-8; the
  // index byte is kept in the argument slot E+4 (pushed whole).
  def(0x0061f580, 1, 'u32', (R, _, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    const r0 = R.regs || {};
    if (p === 0) return lo(eaxIn(R), 0);                 // untested
    let eax = u32(C(R, E - 8, { esi: p }, 0x00722030, p));
    if (eax === 0) return lo(eax, 0);
    saveReg(R, u32(E - 8), 'ebx');
    let bl = 0;
    m.w8(u32(E + 4), 0);
    const rg = () => ({ ebx: lo(r0.ebx || 0, bl), esi: p });
    eax = u32(V(R, E - 0xc, rg(), p, 0xa8));
    if (i8(eax & 0xff) > 0) {
      for (;;) {
        eax = u32(V(R, E - 0x10, rg(), p, 0xa4, m.u32(u32(E + 4))));
        if (eax !== 0 && m.u8(eax) === 0x57) return lo(eax, 1);
        bl = (bl + 1) & 0xff;
        m.w8(u32(E + 4), bl);
        eax = u32(V(R, E - 0xc, rg(), p, 0xa8));
        if (!(i8(bl) < i8(eax & 0xff))) break;
      }
    }
    return lo(eax, 0);
  });

  // 006797e0 (cdecl; e): a band 0..4 of a shortlist entry from its two
  // dwords x = +4, y = +8 (x87, the constants read from the image):
  // y > min(x * [00ab5ec8], [00beda28]): 4; y > min(x * [00ab6c28],
  // [00adb6f0]): 3; byte +0x26 == 2 and y < -(x * [00ab5ec8]): 2;
  // y < -(x * [00adb5f0]): 1; else 0. al only (ah is the FPU status in
  // the original; its callers take movsx al).
  def(0x006797e0, 1, 'u8', (R, _, e) => {
    const m = R.m;
    e = u32(e);
    const x = m.u32(u32(e + 4)) | 0, y = m.u32(u32(e + 8)) | 0;
    const a = f64(m, 0x00ab5ec8) * x;
    const c1 = f64(m, 0x00beda28);
    const l1 = a < c1 ? a : c1;
    if (y > l1) return 4;
    const bq = x * f64(m, 0x00ab6c28);
    const c2 = f64(m, 0x00adb6f0);
    const l2 = bq < c2 ? bq : c2;
    if (y > l2) return 3;
    if (m.u8(u32(e + 0x26)) === 2 && -a > y) return 2;
    if (y < -(f64(m, 0x00adb5f0) * x)) return 1;
    return 0;
  });

  // 0067b0e0 (thiscall on SHORTLIST_MAN; e, p, a3, a4; ret 0x10): a new
  // countdown (+0x10) for the shortlist entry e of manager p, with random
  // numbers (00982790 on 00eee510). ecx slot E-4 holds a dword local
  // (10 at first), ebp, esi, edi saved at E-8 .. E-0x10, ebx at E-0x14.
  // The cap (ebp) is 100, 3 when +0x1c is -1, or by the band of 006797e0
  // when +0x24 is set (0: 20, 1: 10, 2: 3, 3 and 4: 100). Returns at once
  // when +0x14 is not -1, not +0x1c and equals +0x18. Then: p's vf 0x34
  // has a vf 8 of 0x28 and +0x1c != +0x14: 2 + rand(8); a3 (word) not -1
  // with +0x1c, +0x14 both set and different: a3 + rand(6); a4 (word) not
  // -1 and below 50, same condition: by a4 rand(5)+5, rand(4)+3 or
  // rand(2)+1; else (with p's +0xb4 vf 0x24 giving a signed square in
  // the local) the countdown below 1: 2 when 007225c0 of the kind and p
  // has no 00753030, else by the band rand(10)+50, rand(5)+10, rand(5)+2,
  // rand(25)+80, rand(60)+120 or 80; then the local + that < 2: rand(5)+2,
  // else rand(15) + that + local. Capped at ebp; tripled when p's +0x9c
  // has the byte +0xbf clear (not on the first path).
  def(0x0067b0e0, 4, 'u32', (R, s, e, p, a3, a4) => {
    const m = R.m, E = R.sp;
    s = u32(s); e = u32(e); p = u32(p);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    let ebx = r0.ebx, ebp = 0x64, esi = e, edi = 0xa;
    const rg = () => ({ ebx, ebp, esi, edi });
    const rand = (sp, n) => u32(C(R, sp, rg(), 0x00982790, RNG, n));
    const w = v => m.w16(u32(e + 0x10), v);
    const word = () => i16(m.u16(u32(e + 0x10)));
    const triple = (v) => {
      const t = m.u32(u32(p + 0x9c));
      if (t !== 0 && m.u8(u32(t + 0xbf)) === 0) w(Math.imul(v, 3));
    };
    let ecx = m.u32(u32(e + 0x1c));
    let eax = m.u32(u32(e + 0x14));
    m.w32(u32(E - 4), edi);
    if (ecx !== eax && (eax | 0) > -1 && eax === m.u32(u32(e + 0x18))) return eax;   // untested
    if (ecx === 0xffffffff) ebp = 3;
    if (m.u8(u32(e + 0x24)) !== 0) {
      eax = lo(eax, C(R, E - 0x18, rg(), 0x006797e0, null, e));
      const k = i8(eax & 0xff);
      eax = u32(k);
      if (k === 0) ebp = 0x14;
      else if (k === 1) ebp = edi;
      else if (k === 2) ebp = 3;
      else if (k === 3 || k === 4) ebp = 0x64;
    }
    saveReg(R, u32(E - 0x14), 'ebx');
    ebx = p;
    const capped = v => (i16(v) < i16(ebp) ? v : ebp);
    if (ebx !== 0) {
      eax = u32(V(R, E - 0x18, rg(), p, 0x34));
      if (eax !== 0) {
        eax = u32(V(R, E - 0x18, rg(), p, 0x34));
        eax = u32(V(R, E - 0x18, rg(), eax, 8));
        if (eax === 0x28 && m.u32(u32(e + 0x1c)) !== m.u32(u32(e + 0x14))) {     // untested
          eax = u32(rand(E - 0x1c, 8) + 2);
          w(eax);
          eax = capped(eax);
          w(eax);
          return eax;
        }
      }
      // 0067b1a7
      ebx = u32(a3);
      const okIds = () => {
        const c = m.u32(u32(e + 0x1c)), x = m.u32(u32(e + 0x14));
        return (c | 0) > -1 && (x | 0) > -1 && c !== x;
      };
      if ((ebx & 0xffff) !== 0xffff && okIds()) {                // untested
        eax = u32(rand(E - 0x1c, 6) + ebx);
        w(eax);
        eax = capped(eax);
        w(eax);
        triple(eax);
        return eax;
      }
      const dx = i16(u32(a4));
      if (dx !== -1 && dx < 0x32 && okIds()) {                    // untested
        if (dx > 0x1e) eax = u32(rand(E - 0x1c, 5) + 5);
        else if (dx > 0x14) eax = u32(rand(E - 0x1c, 4) + 3);
        else eax = u32(rand(E - 0x1c, 2) + 1);
        let cx = eax & 0xffff;
        w(eax);
        if (!(i16(cx) < i16(ebp))) cx = ebp;
        w(cx);
        eax = m.u32(u32(p + 0x9c));
        if (eax !== 0 && m.u8(u32(eax + 0xbf)) === 0) w(Math.imul(cx, 3));
        return eax;
      }
      // 0067b2b6
      const t = m.u32(u32(p + 0xb4));
      if (t !== 0) {
        eax = u32(V(R, E - 0x18, rg(), t, 0x24));
        let v = i8(eax & 0xff) - 0xa;
        v = (v - (v < 0 ? -1 : 0)) >> 1;
        let sq = Math.imul(v, v);
        if (i16(v) < 0) sq = -sq;
        eax = u32(v);
        m.w32(u32(E - 4), u32(sq));
      }
      ebx = p;
    }
    // 0067b2ee
    if (word() < 1) {
      eax = u32(C(R, E - 0x1c, rg(), 0x007225c0, null, m.u8(e)));
      let two = false;
      if ((eax & 0xff) !== 0) {
        eax = u32(C(R, E - 0x18, rg(), 0x00753030, ebx));
        two = eax === 0;
      }
      if (two) {
        w(2);
        eax = i16(ebp) > 2 ? 2 : ebp;
        w(eax);
        return eax;
      }
      eax = C(R, E - 0x1c, rg(), 0x006797e0, null, e);
      const k = i8(eax & 0xff);
      if (k === 0) edi = u32(rand(E - 0x1c, 0xa) + 0x32);
      else if (k === 1) edi = u32(rand(E - 0x1c, 5) + 0xa);
      else if (k === 2) edi = u32(rand(E - 0x1c, 5) + 2);
      else if (k === 3) edi = u32(rand(E - 0x1c, 0x19) + 0x50);
      else if (k === 4) edi = u32(rand(E - 0x1c, 0x3c) + 0x78);
      else edi = 0x50;                                            // untested
    }
    // 0067b3b1
    const loc = m.u32(u32(E - 4));
    if (i16(loc) + i16(edi) < 2) eax = u32(rand(E - 0x1c, 5) + 2);
    else eax = u32(rand(E - 0x1c, 0xf) + edi + loc);
    w(eax);
    eax = m.u16(u32(e + 0x10));
    if (!(i16(eax) < i16(ebp))) eax = ebp;
    w(eax);
    if (ebx !== 0) {
      const t = m.u32(u32(ebx + 0x9c));
      if (t !== 0 && m.u8(u32(t + 0xbf)) === 0) w(Math.imul(eax, 3));
    }
    return eax;
  });

  // 006a28a0 (thiscall on SHORTLIST_MAN): a window [+0x74, +0x78) of the
  // human managers' list +0x68 per call. Frame: the caller's ebp at E-4;
  // SEH (handler 00a6b6b8) at A-0xc .. A-4; ebx, ebp (E-4), esi, edi at
  // A-0x64 .. A-0x70 = S; locals at S+x: this +0x18, +0x54 taken at entry
  // +0x34, registry values (keys 00d0d312, 00d0d315) +0x28, +0x30, the
  // manager index +0x24, its club +0x1c, the entry index +0x20, bytes
  // +0x13 (step), +0x14, +0x15, +0x16, +0x17.
  // Runs when +0x70 is set, its 006e02b0 is set and the byte +0x59 is set.
  // For each manager p in the window with +0x60, +0x9c and (day + p+8)
  // divisible by its step (byte +0x11d of +0x9c: 0 means 5, below 1 means
  // 1; only dl of the remainder is tested): its club (004027f0); flag 4
  // of +0xa5 set: 006a1840 and the flag cleared; else for each entry
  // (0x28 bytes) of its shortlist (the table +0x50, 20 bytes per manager
  // id +8: count byte +1, entries +4) the countdown word +0x10 lowered by
  // the step (at least 3 when 007225c0 of the entry's kind byte), then by
  // the entry's state (+0x14, +0x1c, +0x20) the actions below.
  // The window then moves on by (the club count / about 34): see the tail.
  def(0x006a28a0, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebp');
    const { Aa, done } = sehA(R, E, 0x00a6b6b8);
    try {
      saveReg(R, u32(Aa - 0x64), 'ebx');
      m.w32(u32(Aa - 0x68), u32(E - 4));
      saveReg(R, u32(Aa - 0x6c), 'esi');
      saveReg(R, u32(Aa - 0x70), 'edi');
      const S = u32(Aa - 0x70);
      let ebx = r0.ebx, ebp = u32(E - 4), esi = s, edi = r0.edi;
      const rg = () => ({ ebx, ebp, esi, edi });
      const A = (sp, addr, ecx, ...a) => u32(C(R, sp, rg(), addr, ecx, ...a));
      const VV = (sp, obj, slot, ...a) => u32(V(R, sp, rg(), obj, slot, ...a));
      const b = o => m.u8(u32(S + o));
      const wb = (o, v) => m.w8(u32(S + o), v);

      let eax = m.u32(u32(s + 0x54));
      m.w32(u32(S + 0x18), s);
      m.w32(u32(S + 0x34), eax);
      eax = A(S - 8, 0x009824d0, null, m.u8(KEY_A));
      m.w32(u32(S + 0x28), eax);
      m.w32(u32(S - 0xc), 0x006a28ef);                    // the return address stays: a later message (006d53e0) copies a byte of it
      eax = A(S - 0xc, 0x009824d0, null, m.u8(KEY_B));
      m.w32(u32(S + 0x30), eax);
      const o70 = m.u32(u32(s + 0x70));
      if (o70 === 0) return eax;                          // untested
      eax = A(S - 4, 0x006e02b0, o70);
      if ((eax & 0xff) === 0) return eax;                 // untested
      eax = lo(eax, m.u8(u32(s + 0x59)));
      if ((eax & 0xff) === 0) return eax;                 // untested

      eax = m.u32(u32(s + 0x74));
      m.w32(u32(S + 0x24), eax);
      if ((eax | 0) < (m.u32(u32(s + 0x78)) | 0)) {
        for (;;) {
          // 006a2930: the manager at the index
          const i = m.u32(u32(S + 0x24));
          eax = VV(S - 8, m.u32(u32(m.u32(u32(S + 0x18)) + 0x68)), 0x24, i);
          edi = eax;
          const p = edi;
          let skip = p === 0 || m.u8(u32(p + 0x60)) === 0 || m.u32(u32(p + 0x9c)) === 0;
          if (!skip) {
            const t = m.u32(u32(p + 0x9c));
            const id = m.u32(u32(p + 8));
            const dsum = u32(m.u32(DAY) + id);
            const st = m.u8(u32(t + 0x11d));
            let div;
            if (st === 0) div = 5;
            else if (i8(st) < 1) div = 1;                 // untested
            else div = i8(st);
            const rem = i16(dsum) % div;
            skip = (rem & 0xff) !== 0;
            eax = u32(Math.trunc(i16(dsum) / div));
          }
          if (!skip) {
            eax = A(S - 4, 0x004027f0, p);
            m.w32(u32(S + 0x1c), eax);
            skip = eax === 0;                             // untested when set
          }
          if (!skip) {
            const club = m.u32(u32(S + 0x1c));
            if (m.u8(u32(p + 0xa5)) & 4) {
              h('a8:flag4');
              eax = A(S - 0x14, 0x006a1840, m.u32(u32(S + 0x18)), m.u32(u32(p + 8)), 0xffffffff, 0x12, 0xffffffff);
              m.w8(u32(p + 0xa5), m.u8(u32(p + 0xa5)) ^ 4);
            } else {
              eax = A(S - 8, 0x0074ecf0, club, 1);
              eax = m.u32(u32(p + 0x9c));
              wb(0x14, 0);
              wb(0x17, 0);
              if (eax !== 0) wb(0x13, m.u8(u32(eax + 0x11d)));
              else wb(0x13, 5);                           // untested
              m.w32(u32(S + 0x20), 0);
              const cnt = () => i8(m.u8(u32(m.u32(u32(m.u32(u32(S + 0x18)) + 0x50)) + 20 * m.u32(u32(p + 8)) + 1)));
              if (cnt() > 0) {
                for (;;) {
                  ebp = m.u32(u32(S + 0x18));
                  const j = m.u32(u32(S + 0x20));
                  const e = u32(m.u32(u32(m.u32(u32(ebp + 0x50)) + 20 * m.u32(u32(p + 8)) + 4)) + 40 * j);
                  esi = e;
                  eax = entry(e, p);
                  // 006a31c4
                  const k = u32(m.u32(u32(S + 0x20)) + 1);
                  m.w32(u32(S + 0x20), k);
                  if ((k | 0) >= cnt()) break;
                }
              }
            }
          }
          // 006a31e7
          const ni = u32(m.u32(u32(S + 0x24)) + 1);
          m.w32(u32(S + 0x24), ni);
          if ((ni | 0) >= (m.u32(u32(m.u32(u32(S + 0x18)) + 0x78)) | 0)) break;
        }
      }

      // 006a31ff: the window moves on
      const n = m.u32(u32(m.u32(m.u32(CLUBS)) + 8)) | 0;
      const hi = Number((BigInt(n) * BigInt(0xe070381d | 0)) >> 32n) | 0;
      let q = (hi + n) >> 6;
      q = u32(q + (q >>> 31));
      const old = m.u32(u32(S + 0x34));
      const t = m.u32(u32(S + 0x18));
      const e78 = m.u32(u32(t + 0x78));
      if (e78 === old) {
        m.w32(u32(t + 0x74), 0);
        m.w32(u32(t + 0x78), q);
        return q;
      }
      eax = u32(q + e78);
      m.w32(u32(t + 0x74), e78);
      if ((eax | 0) <= (old | 0)) {
        m.w32(u32(t + 0x78), eax);
        return eax;
      }
      m.w32(u32(t + 0x78), old);
      return eax;

      // 006a2a3b: one shortlist entry e of manager p (esi = e, edi = p,
      // ebp = this); returns eax
      function entry(e, p) {
        h('a8:entry');
        const T = m.u32(u32(S + 0x18));
        let eax = A(S - 8, 0x007225c0, null, m.u8(e));
        let d;
        if ((eax & 0xff) !== 0) {
          const st = i8(b(0x13));
          d = st > 3 ? st : 3;
          eax = u32(d);
        } else {
          d = i8(b(0x13));
          eax = lo16(eax, d);
        }
        m.w16(u32(e + 0x10), u32(m.u16(u32(e + 0x10)) - d));
        if (m.u32(u32(e + 0x1c)) === m.u32(u32(e + 0x14))) {
          if (i16(m.u16(u32(e + 0x10))) < 0) {
            h('a8:same-run-out');
            eax = A(S - 0x14, 0x0067b0e0, T, e, p, 0xffffffff, 0xffffffff);
          } else h('a8:same');
          return eax;
        }
        ebx = 0xffffffff;
        if (m.u32(u32(e + 0x20)) !== 0xffffffff) {
          // 006a2aa0: an entry with +0x20 set
          h('a8:e20');
          eax = A(S - 8, 0x007225c0, null, m.u8(e));
          if ((eax & 0xff) !== 0 && i16(m.u16(u32(e + 0x10))) <= -0xe) {
            const x = m.u32(u32(e + 0x14));
            if ((x | 0) > -1) {
              eax = A(S - 8, 0x00404730, m.u32(u32(ebp + 0x60)), x);
              eax = A(S - 0xc, 0x0067b830, ebp, eax, p);
            }
            m.w32(u32(e + 0xc), 0);
            m.w32(u32(e + 0x14), ebx);
            m.w16(u32(e + 0x10), 5);
            m.w32(u32(e + 0x20), ebx);
            m.w8(u32(p + 0xa5), m.u8(u32(p + 0xa5)) | 4);
            return eax;
          }
          if (i16(m.u16(u32(e + 0x10))) > -0x64) return eax;
          eax = m.u32(u32(e + 0x14));
          ebp = 0xffffffff;
          if ((eax | 0) > -1) {
            ebx = T;
            eax = A(S - 8, 0x00404730, m.u32(u32(ebx + 0x60)), eax);
            eax = A(S - 0xc, 0x0067b830, ebx, eax, p);
          }
          m.w32(u32(e + 0xc), 0);
          m.w32(u32(e + 0x14), ebp);
          m.w16(u32(e + 0x10), 5);
          m.w32(u32(e + 0x20), ebp);
          return eax;
        }
        // 006a2b33
        const cd = i16(m.u16(u32(e + 0x10)));
        eax = lo16(eax, cd);
        if (cd < 0) {
          if (m.u8(e) === 1) { h('a8:scouted'); return scouted(e, p); }
          h('a8:report');
          return report(e, p);
        }
        if (cd >= 6 && cd <= 10 && m.u8(e) === 1) { h('a8:approach'); return approach(e, p); }
        h('a8:wait');
        return eax;
      }

      // 006a2b49: the countdown of a kind-1 entry ran out
      function scouted(e, p) {
        const T = m.u32(u32(S + 0x18));
        let eax;
        const c9c = m.u32(u32(p + 0x9c));
        if (c9c !== 0) {
          eax = VV(S - 4, c9c, 8);
          if (eax === 0x186) {
            eax = VV(S - 4, p, 0x34);
            if (eax !== 0) {
              eax = VV(S - 4, p, 0x34);
              eax = VV(S - 4, eax, 8);
            }
          }
        }
        eax = A(S - 4, 0x004027f0, p);
        eax = A(S - 8, 0x006c02f0, m.u32(u32(S + 0x28)), eax);
        ebx = eax;
        const x = m.u32(u32(e + 0x14));
        eax = x;
        if (ebx === 0) {
          if (x !== 0xffffffff) return eax;               // untested
          return noClub(e, p);
        }
        if ((x | 0) <= -1) {
          if (x !== 0xffffffff) return eax;               // untested
          return noClub(e, p);
        }
        eax = A(S - 4, 0x00808b20, ebx);
        if ((eax & 0xff) === 0) {
          eax = A(S - 0x14, 0x0067b0e0, ebp, e, p, 0xffffffff, 0xffffffff);
          eax = A(S - 0xc, 0x00690ec0, ebp, e, p);
          return eax;
        }
        eax = A(S - 8, 0x004047b0, PEOPLE_T, m.u32(u32(e + 0x14)));
        ebp = eax;
        if (ebp === 0) return eax;                        // untested
        const g = i8(m.u8(u32(e + 0x24))) > 0 ? 1 : 0;
        eax = A(S - 0x18, 0x004027f0, p);
        eax = A(S - 0x20, 0x00806b70, ebx, u32(S + 0x38), eax, ebp, g, 0, 0, 1);
        m.w32(u32(S + 0x6c), 0);
        eax = A(S - 8, 0x00975770, u32(S + 0x38), DATE);
        if (i16(eax) < 2) {
          eax = A(S - 0xc, 0x004027f0, p);
          eax = A(S - 0x14, 0x00807160, ebx, u32(S + 0x54), eax, ebp, 0);
          m.w8(u32(S + 0x6c), 1);
          eax = A(S - 8, 0x00975770, u32(S + 0x54), DATE);
          ebp = m.u32(u32(S + 0x18));
          ebx = eax;
          eax = A(S - 0xc, 0x00690ec0, ebp, e, p);
          eax = A(S - 0x14, 0x0067b0e0, ebp, e, p, 0xffffffff, ebx);
          m.w32(u32(S + 0x54), 0x00ab53bc);
          m.w32(u32(S + 0x6c), 0xffffffff);
          m.w32(u32(S + 0x38), 0x00ab53bc);
          return eax;
        }
        eax = A(S - 0x14, 0x0067b0e0, m.u32(u32(S + 0x18)), e, p, eax, 0xffffffff);
        m.w32(u32(S + 0x6c), 0xffffffff);
        m.w32(u32(S + 0x38), 0x00ab53bc);
        return eax;
      }

      // 006a2caf: a kind-1 entry, no club for the shortlisted person and
      // +0x14 == -1: a new countdown 0..9 (tripled when the club's byte
      // +0xbf is clear)
      function noClub(e, p) {
        h('a8:noclub');
        let eax = A(S - 8, 0x00982790, RNG, 0xa);
        m.w16(u32(e + 0x10), i8(eax & 0xff));
        eax = A(S - 4, 0x0074d2f0, m.u32(u32(S + 0x1c)));
        if (eax === 0) return eax;                        // untested
        eax = A(S - 4, 0x0074d2f0, m.u32(u32(S + 0x1c)));
        if (m.u8(u32(eax + 0xbf)) !== 0) return eax;
        m.w16(u32(e + 0x10), Math.imul(i16(m.u16(u32(e + 0x10))), 3));
        return eax;
      }

      // 006a2cfc: the countdown of an entry of another kind ran out
      function report(e, p) {
        let eax = A(S - 0x14, 0x0067b0e0, ebp, e, p, ebx, ebx);
        eax = A(S - 8, 0x004027d0, p, 0);
        if (eax === 0) return eax;
        eax = A(S - 8, 0x004027d0, p, 0);
        if (m.u32(u32(eax + 0x30)) === 0) return eax;
        eax = A(S - 8, 0x004027d0, p, 0);
        eax = VV(S - 8, m.u32(u32(eax + 0x30)), 0x1c, 1);
        if ((eax & 0xff) === 0) return eax;
        if (m.u32(u32(e + 0x1c)) !== 0xffffffff) {
          eax = A(S - 8, 0x007225c0, null, m.u8(e));
          if ((eax & 0xff) === 0) return eax;
          eax = A(S - 4, 0x00753030, p);
          if (eax !== 0) {
            eax = A(S - 4, 0x00753030, p);
            eax = VV(S - 4, vbase(eax), 0x9c);
            eax = A(S - 8, 0x007225e0, null, eax);
            if ((eax & 0xff) === 0) return eax;
          }
        }
        return A(S - 0xc, 0x006a18f0, m.u32(u32(S + 0x18)), e, p);
      }
      function vbase(r) { return u32(r + 4 + m.u32(u32(m.u32(u32(r + 4)) + 4))); }

      // 006a2dc6: a kind-1 entry with the countdown at 6..10: maybe an
      // approach for the shortlisted person
      function approach(e, p) {
        let eax = A(S - 4, 0x004027f0, p);
        eax = A(S - 8, 0x006c02f0, m.u32(u32(S + 0x28)), eax);
        ebx = eax;
        if (ebx === 0) return eax;
        if ((m.u32(u32(e + 0x14)) | 0) <= -1) return eax;
        eax = A(S - 4, 0x00808b20, ebx);
        if ((eax & 0xff) !== 0) {
          eax = A(S - 8, 0x004047b0, PEOPLE_T, m.u32(u32(e + 0x14)));
          if (eax !== 0) {
            const who = eax;
            const g = i8(m.u8(u32(e + 0x24))) > 0 ? 1 : 0;
            eax = A(S - 0x18, 0x004027f0, p);
            eax = A(S - 0x20, 0x00806b70, ebx, u32(S + 0x40), eax, who, g, 0, 0, 1);
            m.w32(u32(S + 0x6c), 2);
            eax = A(S - 8, 0x00975770, u32(S + 0x40), DATE);
            if (i16(eax) < 0x19) wb(0x14, 1);
            m.w32(u32(S + 0x6c), 0xffffffff);
            m.w32(u32(S + 0x40), 0x00ab53bc);
          }
        } else wb(0x14, 1);
        // 006a2e64
        const T = m.u32(u32(S + 0x18));
        const o = m.u32(u32(T + 0x70));
        if (o === 0) return eax;                          // untested
        eax = A(S - 4, 0x006e02b0, o);
        if ((eax & 0xff) === 0) return eax;               // untested
        eax = m.u32(u32(p + 0xd0));
        if (eax === 0) return eax;
        eax = lo(eax, b(0x14));
        if ((eax & 0xff) === 0) return eax;
        eax = m.u32(u32(e + 0x14));
        if (m.u32(u32(e + 0x1c)) === eax) return eax;
        if ((eax | 0) <= -1) return eax;
        eax = A(S - 8, 0x00404730, m.u32(u32(T + 0x60)), eax);
        ebp = eax;
        if (ebp === 0) return eax;
        const who = ebp;
        let go = true;
        if (m.u8(u32(e + 0x25)) === 2) {
          eax = A(S - 4, 0x00722050, who);
          if (eax !== 0) {
            eax = A(S - 8, 0x00982790, RNG, 0x7d0);
            ebx = u32(eax + 0x1f40);
            eax = A(S - 4, 0x00754570, p);
            if ((i16(eax) | 0) < (ebx | 0)) {
              ebx = m.u32(u32(p + 0xd0));
              // the 1 pushed first is 0076aa90's argument
              eax = A(S - 8, 0x00722050, who);
              eax = A(S - 8, 0x0076aa90, eax, 1);
              const v = eax | 0;
              eax = VV(S - 4, ebx, 0x30);
              const w = (eax | 0) * f64(m, 0x00adb5c8);
              // fcomp: jnp (taken when only C0: w < v)
              if (w < v) return eax;
            }
          }
        }
        // 006a2f42
        eax = A(S - 8, 0x0061f580, m.u32(u32(S + 0x30)), who);
        if ((eax & 0xff) !== 0) return eax;
        if (m.u32(u32(e + 0x18)) === m.u32(u32(e + 0x14))) return eax;
        if (m.u32(u32(e + 0x20)) !== 0xffffffff) return eax;
        if (i16(m.u16(u32(e + 0x10))) <= 2) return eax;
        return offer(e, p, who);
      }

      // 006a2f75: an approach for the shortlisted person `who`
      function offer(e, p, who) {
        h('a8:offer');
        wb(0x16, 0);
        let eax = VV(S - 4, who, 0x90);
        if (eax !== 0) {
          // the 0 pushed first is 0074ecf0's argument
          eax = VV(S - 8, who, 0x90);
          eax = A(S - 8, 0x0074ecf0, eax, 0);
          if ((eax & 0xff) !== 0) wb(0x16, 1);
        }
        const club = m.u32(u32(S + 0x1c));
        eax = m.u32(u32(club + 0x34));
        let bl = 0;
        wb(0x15, 0);
        if ((eax !== 0 ? eax : m.u32(u32(club + 0x30))) !== 0) {
          const o = eax !== 0 ? eax : m.u32(u32(club + 0x30));
          eax = VV(S - 4, o, 0x60);
          wb(0x15, eax);
        }
        eax = VV(S - 4, who, 0x90);
        if (eax !== 0) {
          eax = VV(S - 4, who, 0x90);
          let o = m.u32(u32(eax + 0x34)) || m.u32(u32(eax + 0x30));
          if (o !== 0) {
            eax = VV(S - 4, who, 0x90);
            o = m.u32(u32(eax + 0x34)) || m.u32(u32(eax + 0x30));
            eax = VV(S - 4, o, 0x60);
            bl = eax & 0xff;
          }
        }
        if (i8(b(0x15)) > i8(bl)) bl = b(0x15);
        ebx = lo(ebx, bl);
        eax = A(S - 4, 0x00722050, who);
        if (eax !== 0) {
          eax = A(S - 4, 0x00722050, who);
          eax = VV(S - 4, eax, 0x10);
        }
        let pass = false;
        if (bl === 0 || bl === 1) {
          eax = A(S - 8, 0x00982790, RNG, bl === 0 ? 0x32 : 0x14);
          pass = eax !== 0;
        } else pass = true;
        if (!pass && b(0x16) === 0) return eax;
        eax = VV(S - 4, who, 0x90);
        if (eax === 0) return eax;
        eax = VV(S - 4, who, 0x90);
        eax = A(S - 4, 0x0074d2e0, eax);
        if (eax === 0) return eax;
        eax = A(S - 4, 0x0074d2e0, m.u32(u32(S + 0x1c)));
        if (eax === 0) return eax;
        eax = VV(S - 4, who, 0x90);
        eax = A(S - 4, 0x0074d2e0, eax);
        if (eax === 0) return eax;
        eax = VV(S - 4, who, 0x90);
        eax = A(S - 4, 0x0074d2e0, eax);
        ebx = eax;
        eax = A(S - 4, 0x0074d2e0, m.u32(u32(S + 0x1c)));
        if (eax === ebx) return eax;
        eax = A(S - 4, 0x00722050, who);
        if (eax === 0) return eax;
        eax = VV(S - 4, who, 0x90);
        eax = VV(S - 8, who, 0xe4, eax);
        if (eax === 0) return eax;
        eax = A(S - 8, 0x0074ecf0, m.u32(u32(S + 0x1c)), 1);
        if ((eax & 0xff) !== 0) return eax;
        if (b(0x17) !== 0) return eax;
        wb(0x16, 1);
        eax = VV(S - 4, who, 0x16c);
        const lim = Math.imul(i8(eax & 0xff) + 0x18, 5);
        ebx = u32(lim);
        eax = VV(S - 8, who, 0x1cc, 0);
        ebx = m.u32(u32(S + 0x1c));
        let cl;
        if ((eax | 0) < lim) cl = 0;
        else {
          eax = VV(S - 8, who, 0x90);                    // ebx pushed first: 0074ecc0's
          eax = A(S - 8, 0x0074ecc0, eax, ebx);
          if ((eax & 0xff) !== 0) cl = 0;
          else {
            eax = A(S - 4, 0x00722050, who);
            eax = VV(S - 4, eax, 0x10);
            cl = i16(eax) < 0x6d6 ? 0 : b(0x16);
          }
        }
        eax = m.u32(u32(ebx + 0x30));
        if (eax !== 0 && m.u32(u32(eax + 0x50)) !== 0) return eax;
        if (cl === 0) return eax;
        eax = A(S - 0x14, 0x00693610, m.u32(u32(S + 0x18)), who, ebx, m.u8(e), 0);
        wb(0x17, 1);
        return eax;
      }
    } finally {
      done();
    }
  });

  // 006a3450 SHORTLIST_MAN (a, msg; ret 8): ecx pushed at E-4 (the slot
  // for the time word), esi saved at E-8; the registry value (key
  // 00d0d309; none: 00981500(0, text, 0) and 0, untested); returns when
  // its 006e02b0 is clear, a != 0 or msg == 0. Body: the time word of msg
  // (009741b0) at E-4; 006a28a0; at midnight: 00976110 of the date == 1
  // (the first of the month): 00677210 and 0067d5e0(0); 0067d2e0;
  // 00976090 of the date == 1: 006a15d0; 00685080; 006853c0.
  // eax: the last callee's.
  def(0x006a3450, 2, 'u32', (R, s, a, msg) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'esi');
    const r0 = R.regs || {};
    const rg = { ebx: r0.ebx, ebp: r0.ebp, esi: s, edi: r0.edi };
    const A = (sp, addr, ecx, ...x) => u32(C(R, sp, rg, addr, ecx, ...x));
    const o = A(E - 0x10, 0x009824d0, null, m.u8(KEY_OBJ));
    if (o === 0) {                                        // untested
      A(E - 0x18, 0x00981500, null, 0, 0x00bf6718, 0);
      return 0;
    }
    let eax = A(E - 0xc, 0x006e02b0, o);
    if ((eax & 0xff) === 0) return eax;                   // untested
    if (u32(a) !== 0) return u32(a);
    if (u32(msg) === 0) return 0;                         // untested

    // 006a3497
    eax = A(E - 0x10, 0x009741b0, u32(msg), u32(E - 4));
    eax = A(E - 0xc, 0x006a28a0, s);
    if (m.u16(u32(E - 4)) !== 0) return eax;
    eax = A(E - 0xc, 0x00976110, DATE);
    if ((eax & 0xffff) === 1) {
      eax = A(E - 0xc, 0x00677210, s);
      eax = A(E - 0x10, 0x0067d5e0, s, 0);
    }
    eax = A(E - 0xc, 0x0067d2e0, s);
    eax = A(E - 0xc, 0x00976090, DATE);
    if ((eax & 0xffff) === 1) eax = A(E - 0xc, 0x006a15d0, s);
    eax = A(E - 0xc, 0x00685080, s);
    eax = A(E - 0xc, 0x006853c0, s);
    return eax;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayShl = api;
})(this);
