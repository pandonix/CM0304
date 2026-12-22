// W2-SLR: the shortlist rebuild 0069de10 (called from 006a1840, which
// SHORTLIST_MAN's hourly pass 006a28a0 calls), ported from cm0304.exe 4.1.5
// by its disassembly (docs/game-day.md, W2-SLR).
//
//   0069de10  the rebuild (thiscall on SHORTLIST_MAN; the manager's
//             shortlist record, the person, flags, an id; ret 0x10). It runs
//             to 006a15b4 (about 0x37a4 bytes); ported in blocks up to the
//             stops listed in the docs section (body(): "0x... not ported").
//   small callees: 00650690, 00755c40, 00755be0, 00754400, 00425230,
//             00678490, 00752bd0, 0075ee30, 00678210, 00779510, 00779520,
//             00771310, 00763e60, 00763e70, 007852e0, 0076b650, 00769e90.
//
// Conventions as in game-day-shl.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). eax is followed in all 32 bits. Branches
// the days of save 222 do not take are marked "untested".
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
  const hx = a => (a >>> 0).toString(16).padStart(8, '0');

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  const DATE = 0x00d54f98, DAY = 0x00d54f9c, RNG = 0x00eee510;
  const TEB = 0x0efe0000;
  const STR_VT = 0x00adb57c, DATE_VT = 0x00ab53bc;

  // the branches taken (labels; read by src/test/game-day-slr.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32((a + 4) >>> 0), true);
    return dv.getFloat64(0, true);
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // where the port stops: the rest of 0069de10 is not ported yet
  function body(addr, what) {
    throw new Error('0x' + hx(addr) + ' not ported (' + what + ')');
  }

  // 00650690 (thiscall on a date a; b; ret 4): a <= b by the word +6
  // (unsigned), then the word +4 (signed). esi saved at E-4; ax holds the
  // words compared, al the answer.
  def(0x00650690, 1, 'u32', (R, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    saveReg(R, u32(E - 4), 'esi');
    const ya = m.u16(u32(a + 6)), yb = m.u16(u32(b + 6));
    let eax = lo16(eaxIn(R), ya);
    if (ya < yb) return lo(eax, 1);
    if (ya > yb) return lo(eax, 0);
    const da = m.u16(u32(a + 4));
    eax = lo16(eax, da);
    return lo(eax, i16(da) <= i16(m.u16(u32(b + 4))) ? 1 : 0);
  });

  // 00755c40 / 00755be0 (thiscall on a person c): the first entry of its
  // list +0x58 (count byte +0x60) whose +0x20 is 1 (00755c40), or 3, 0xf
  // or 0x10 (00755be0); else 0. ecx pushed at E-4: the index byte is kept
  // in its low byte and the whole dword is passed to the list's vf 0x24;
  // esi at E-8, ebx at E-0xc (bl the index).
  function firstOf(addr, want) {
    def(addr, 0, 'u32', (R, c) => {
      const m = R.m, E = R.sp;
      c = u32(c);
      const r0 = R.regs || {};
      m.w32(u32(E - 4), c);
      saveReg(R, u32(E - 8), 'esi');
      const n = m.u8(u32(c + 0x60));
      if (n === 0) return 0;
      saveReg(R, u32(E - 0xc), 'ebx');
      let bl = 0;
      m.w8(u32(E - 4), 0);
      if (i8(n) <= 0) return 0;                           // untested
      const ebx = () => (r0.ebx !== undefined && r0.ebx !== null ? lo(r0.ebx, bl) : undefined);
      for (;;) {
        const it = u32(V(R, E - 0x14, { esi: c, ebx: ebx() }, u32(c + 0x58), 0x24, m.u32(u32(E - 4))));
        if (it !== 0 && want(m.u32(u32(it + 0x20)))) return it;
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
        if (!(i8(bl) < i8(m.u8(u32(c + 0x60))))) return 0;
      }
    });
  }
  firstOf(0x00755c40, k => k === 1);
  firstOf(0x00755be0, k => k === 3 || k === 0xf || k === 0x10);

  // 0076b650 (thiscall on a player: its vf 0x50; ret 8): over the entries
  // of the list at base+0x4c (base = this + the virtual base offset at
  // [[this+4]+8]; count byte base+0x54), those whose vf 0x58 holds and
  // whose +8 (a club) has vf 0x18: the last such club's 0074d2e0 when it is
  // the one at base+0x3c (into ebp), else the club itself (into E-4).
  // *a1 = the first, *a2 = the second when given; 1 when both are set.
  // The index is the byte at E-8; the dword there (3 bytes left from
  // before) goes to vf 0x24 as the original pushes it.
  def(0x0076b650, 2, 'u32', (R, t, a1, a2) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'esi');
    const base = u32(m.u32(u32(m.u32(u32(t + 4)) + 8)) + t);
    let bl = 0, ebp = 0;
    m.w32(u32(E - 4), 0);
    m.w8(u32(E - 8), 0);
    if (i8(m.u8(u32(base + 0x54))) > 0) {
      saveReg(R, u32(E - 0x18), 'edi');
      let edi = r0.edi;
      const ebx = () => (r0.ebx !== undefined && r0.ebx !== null ? lo(r0.ebx, bl) : undefined);
      const rg = () => ({ ebx: ebx(), ebp, esi: t, edi });
      for (;;) {
        const it = u32(V(R, E - 0x20, rg(), u32(base + 0x4c), 0x24, m.u32(u32(E - 8))));
        edi = it;
        if ((V(R, E - 0x1c, rg(), it, 0x58) & 0xff) !== 0) {
          const k = m.u32(u32(it + 8));
          if (k !== 0 && (V(R, E - 0x1c, rg(), k, 0x18) & 0xff) !== 0) {
            const c2 = m.u32(u32(m.u32(u32(m.u32(u32(t + 4)) + 8)) + t + 0x3c));
            if (c2 !== 0 && m.u32(u32(c2 + 0x1c)) === m.u32(u32(it + 8))) {
              ebp = u32(C(R, E - 0x1c, rg(), 0x0074d2e0, c2));
            } else {
              m.w32(u32(E - 4), m.u32(u32(it + 8)));
            }
          }
        }
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 8), bl);
        const b2 = u32(m.u32(u32(m.u32(u32(t + 4)) + 8)) + t);
        if (!(i8(bl) < i8(m.u8(u32(b2 + 0x54))))) break;
      }
    }
    const ecx = m.u32(u32(E - 4));
    if (u32(a1) !== 0) m.w32(u32(a1), ebp);              // untested
    if (u32(a2) !== 0) m.w32(u32(a2), ecx);              // untested
    return ebp !== 0 && ecx !== 0 ? 1 : 0;
  });

  // 00769e90 (thiscall on a player: its vf 0x16c): 00609ae0(1) brings its
  // values up to date, then ax = the word +0xc (eax's high half is
  // 00609ae0's). esi saved at E-4.
  def(0x00769e90, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const eax = u32(C(R, E - 0xc, { esi: t }, 0x00609ae0, t, 1));
    return lo16(eax, m.u16(u32(t + 0xc)));
  });

  // 00754400 (thiscall on a club k): its cached byte +0x134; 0x64 means
  // not known yet: the vf 0x18 of +0xd0 (when there is one) fills it.
  // esi saved at E-4.
  def(0x00754400, 0, 'u32', (R, k) => {
    const m = R.m, E = R.sp;
    k = u32(k);
    saveReg(R, u32(E - 4), 'esi');
    let eax = eaxIn(R);
    if (m.u8(u32(k + 0x134)) === 0x64) {
      const o = m.u32(u32(k + 0xd0));
      if (o !== 0) {                                      // untested
        eax = u32(V(R, E - 8, { esi: k }, o, 0x18));
        m.w8(u32(k + 0x134), eax);
      }
    }
    return lo(eax, m.u8(u32(k + 0x134)));
  });

  // 00425230 (thiscall on a string object o): vtable 00adb57c, the buffer
  // +4 freed (00a3ff52) and cleared, the byte +8 cleared. esi saved at
  // E-4; eax the buffer (or free's result).
  def(0x00425230, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    let eax = m.u32(u32(o + 4));
    m.w32(o, STR_VT);
    if (eax !== 0) {                                      // untested
      eax = u32(C(R, E - 0xc, { esi: o }, 0x00a3ff52, null, eax));
      m.w32(u32(o + 4), 0);
    }
    m.w8(u32(o + 8), 0);
    return eax;
  });

  // 00678490 (thiscall, this not read; p, five byte pointers; ret 0x18):
  // the person's levels by its word +0x48 when it is 8000 or more, or it
  // has a club role (+0x30 or +0x40 whose vf 0x1c(1) is set): the five
  // bytes 1, 1, x, y, z. esi saved at E-4, ebx at E-8.
  def(0x00678490, 6, 'u32', (R, s, p, b1, b2, b3, b4, b5) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    if (p === 0) return eaxIn(R);                         // untested
    saveReg(R, u32(E - 8), 'ebx');
    const r0 = R.regs || {};
    let bl = 0, eax = eaxIn(R);
    const ebx = () => (r0.ebx !== undefined && r0.ebx !== null ? lo(r0.ebx, bl) : undefined);
    for (const off of [0x30, 0x40]) {
      const c = m.u32(u32(p + off));
      if (c === 0) continue;
      eax = m.u32(c);
      eax = u32(V(R, E - 0x10, { eax, esi: p, ebx: ebx() }, c, 0x1c, 1));
      if ((eax & 0xff) !== 0) bl = 1;
    }
    const w = m.u16(u32(p + 0x48));
    eax = lo16(eax, w);
    const set = (x, y, z) => {
      m.w8(u32(b1), 1); m.w8(u32(b2), 1); m.w8(u32(b3), x); m.w8(u32(b4), y); m.w8(u32(b5), z);
    };
    // eax: the last byte pointer each path loads
    const v = i16(w);
    if (v >= 0x1f40) { h('678490:8000'); set(4, 2, 4); return u32(b4); }
    if (bl === 0) { h('678490:none'); return eax; }
    if (v >= 0x1770) { h('678490:6000'); set(3, 2, 3); return u32(b5); }
    if (v >= 0xfa0) { h('678490:4000'); set(2, 1, 2); return u32(b3); }       // untested
    if (v >= 0x7d0) { h('678490:2000'); set(1, 1, 1); return u32(b4); }       // untested
    h('678490:low');                                                          // untested
    set(0, 0, 0);
    return u32(b5);
  });

  // 00752bd0 (thiscall on a person c; n, out; ret 8): the entries of the
  // lists +0x5c of each entry of its list +0x58 (count byte +0x60), at
  // most n in all, into out[] (dwords); ax the number. Frame: 8 bytes of
  // locals (E-4 = c, the index byte at E-8: the whole dword is passed to
  // vf 0x24), ebx, ebp, esi, edi pushed at E-0xc .. E-0x18.
  def(0x00752bd0, 2, 'u32', (R, c, n, out) => {
    const m = R.m, E = R.sp;
    c = u32(c); n = u32(n); out = u32(out);
    saveReg(R, u32(E - 0xc), 'ebx');
    let eax = lo(eaxIn(R), m.u8(u32(c + 0x60)));
    saveReg(R, u32(E - 0x10), 'ebp');
    let ebp = 0;
    m.w32(u32(E - 4), c);
    m.w8(u32(E - 8), 0);
    if (i8(eax) <= 0) return lo16(eax, ebp);              // untested
    saveReg(R, u32(E - 0x14), 'esi');
    saveReg(R, u32(E - 0x18), 'edi');
    const r0 = R.regs || {};
    let ebx = c, esi = r0.esi, edi = r0.edi;
    for (;;) {
      eax = u32(V(R, E - 0x20, { ebx, ebp, esi, edi }, u32(c + 0x58), 0x24, m.u32(u32(E - 8))));
      if (eax !== 0) {
        let di = m.u16(u32(eax + 0x64));
        if (i16(di) > ((n << 16 >> 16) - i16(ebp))) di = u32(n - ebp) & 0xffff;
        edi = lo16(edi === undefined ? 0 : edi, di);
        esi = 0;
        if (i16(di) > 0) {
          ebx = u32(eax + 0x5c);
          for (;;) {
            eax = u32(V(R, E - 0x20, { ebx, ebp, esi, edi }, ebx, 0x24, esi));
            m.w32(u32(out + 4 * i16(ebp)), eax);
            ebp = u32(ebp + 1);
            esi = u32(esi + 1);
            if (!(i16(esi) < i16(di))) break;
          }
          ebx = m.u32(u32(E - 4));
        }
      }
      const k = (m.u8(u32(E - 8)) + 1) & 0xff;
      eax = lo(eax, k);
      m.w8(u32(E - 8), k);
      if (!(i8(k) < i8(m.u8(u32(ebx + 0x60))))) break;
    }
    return lo16(eax, ebp);
  });

  // 00678210 (thiscall, this not read; p, e; ret 8): the search flags for
  // the shortlist entry e of the person p, by e's kind byte +0x26: 5:
  // 0x1005902; 4: 0x1005902 when p's board (0074f5b0(1)) has a chairman
  // (00722010 of its base) whose vf 0x50 is 0x14 or more, else 0x1005982;
  // others: 0x1005882 without a board, else by the club's cached byte
  // (00754400; 0 without a club or +0xd0) -2 .. 2 and the board's vf 0x50
  // above 1, 5, 0xa, 0xf or equal to 0x14: 0x1005982. p or e 0: 0x100.
  // ebx at E-4, esi at E-8, edi at E-0xc; the 1 for 0074f5b0 at E-0x10.
  def(0x00678210, 2, 'u32', (R, s, p, e) => {
    const m = R.m, E = R.sp;
    p = u32(p); e = u32(e);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    let bl = 0;
    const ebx = () => (r0.ebx !== undefined && r0.ebx !== null ? lo(r0.ebx, bl) : undefined);
    if (p === 0 || e === 0) return 0x100;                 // untested
    saveReg(R, u32(E - 0xc), 'edi');
    let edi = r0.edi;
    const rg = () => ({ ebx: ebx(), esi: p, edi });
    const kind = m.u8(u32(e + 0x26));
    if (kind === 5) { h('678210:5'); return 0x01005902; }
    const board = (sp) => u32(C(R, sp, rg(), 0x0074f5b0, p, 1));
    const vb = x => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4)));
    if (kind === 4) {
      edi = 0x01005902;
      if (board(E - 0x14) !== 0 && u32(C(R, E - 0x10, rg(), 0x00722010, vb(board(E - 0x14)))) !== 0) {
        const c = u32(C(R, E - 0x10, rg(), 0x00722010, vb(board(E - 0x14))));
        if (i8(u32(V(R, E - 0x10, rg(), c, 0x50))) >= 0x14) { h('678210:4-big'); return edi; }
      }
      h('678210:4');
      return 0x01005982;
    }
    if (board(E - 0x14) === 0) { h('678210:no-board'); return 0x01005882; }
    if (u32(C(R, E - 0x10, rg(), 0x00722010, vb(board(E - 0x14)))) === 0) { h('678210:no-chair'); return 0x01005882; }
    edi = 0x01005882;
    if (u32(C(R, E - 0x10, rg(), 0x0074d2e0, p)) !== 0
        && m.u32(u32(u32(C(R, E - 0x10, rg(), 0x0074d2e0, p)) + 0xd0)) !== 0) {
      const k = u32(C(R, E - 0x10, rg(), 0x0074d2e0, p));
      bl = u32(C(R, E - 0x10, rg(), 0x00754400, k)) & 0xff;
    }
    const idx = u32(i8(bl) + 2);
    if (idx > 4) { h('678210:out'); return edi; }       // untested
    const lim = [1, 5, 0xa, 0xf, 0x14][idx];
    h('678210:b' + idx);
    const v = i8(u32(V(R, E - 0x10, rg(), board(E - 0x14), 0x50)));
    if (idx === 4 ? v !== 0x14 : v <= lim) return edi;
    return 0x01005982;
  });

  // 00779510 / 00779520 (vf, thiscall): the dword +4 / +0xc, 0 when
  // negative.
  def(0x00779510, 0, 'u32', (R, o) => { const v = R.m.u32(u32(u32(o) + 4)); return (v | 0) < 0 ? 0 : v; });
  def(0x00779520, 0, 'u32', (R, o) => { const v = R.m.u32(u32(u32(o) + 0xc)); return (v | 0) < 0 ? 0 : v; });

  // 00771310 (vf, thiscall): the byte +0x18 of +0x30 (eax's upper bytes
  // the pointer).
  def(0x00771310, 0, 'u32', (R, o) => { const q = R.m.u32(u32(u32(o) + 0x30)); return lo(q, R.m.u8(u32(q + 0x18))); });

  // 00763e60 (thiscall; v; ret 4): byte +0x25 = v (al = v).
  def(0x00763e60, 1, 'u32', (R, o, v) => {
    R.m.w8(u32(u32(o) + 0x25), v);
    return lo(eaxIn(R), v);
  });
  // 00763e70 (thiscall; v; ret 4): byte +0x26 = v, keeping its bit 0x20
  // (al = the byte written; dl the old bit).
  def(0x00763e70, 1, 'u32', (R, o, v) => {
    const a = u32(u32(o) + 0x26);
    const keep = R.m.u8(a) & 0x20;
    const b = keep ? (v | 0x20) & 0xff : v & 0xff;
    R.m.w8(a, b);
    return lo(eaxIn(R), b);
  });
  // 007852e0 (thiscall; v; ret 4): +0x20 = v (eax = v).
  def(0x007852e0, 1, 'u32', (R, o, v) => { R.m.w32(u32(u32(o) + 0x20), u32(v)); return u32(v); });

  // 0075ee30 (thiscall): this + 0x68.
  def(0x0075ee30, 0, 'u32', (R, o) => u32(o + 0x68));

  // 0069de10 (thiscall on SHORTLIST_MAN s; rec, p, fl, a2; ret 0x10): the
  // rebuild of the manager's shortlist record rec (count byte +1, entries
  // +4, 0x28 bytes each) for the person p (the manager; its club k =
  // 0074d2e0(p)). Frame: the caller's ebp at E-4; aligned to 8 (A); SEH
  // (handler 00a6b633) at A-0xc .. A-4; ecx pushed at A-0x10; 0x1f7c bytes
  // by the stack probe (it leaves its return address at A-0x14 and ecx at
  // A-0x18); ebx, esi, edi at S+8 .. S (S = A-0x1f98). Locals at S+x: this
  // +0x18, k +0x1c, four string objects +0x4c, +0x58, +0x64, +0x80, two
  // dates +0xa0, +0xa8, six pointer arrays of 200 (+0x110, +0x430, +0x750,
  // +0xa70, +0x1628, +0x1948), the club's people +0x1c68 (200), the
  // entries' ids by kind (+0x1308 count +0x70, +0x10b0 count +0x78,
  // +0x1498 count +0x3c), the other kinds' bytes +0x1240 (count +0x2c).
  def(0x0069de10, 4, 'u32', (R, s, rec, p, fl, a2) => {
    const m = R.m, E = R.sp;
    s = u32(s); rec = u32(rec); p = u32(p); fl = u32(fl); a2 = u32(a2);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebp');
    const Aa = u32((E - 4) & ~7);
    m.w32(u32(Aa - 4), 0xffffffff);
    m.w32(u32(Aa - 8), 0x00a6b633);
    let unlink = () => {};
    if (m.segments.some(g => g.base === TEB)) {
      m.w32(u32(Aa - 0xc), m.u32(TEB));
      m.w32(TEB, u32(Aa - 0xc));
      unlink = () => m.w32(TEB, m.u32(u32(Aa - 0xc)));
    }
    m.w32(u32(Aa - 0x10), s);
    m.w32(u32(Aa - 0x14), 0x0069de36);
    m.w32(u32(Aa - 0x18), s);
    const S = u32(Aa - 0x1f98);
    m.w32(u32(S + 8), 0x0069de36);
    saveReg(R, u32(S + 8), 'ebx');
    m.w32(u32(S + 0x18), s);
    saveReg(R, u32(S + 4), 'esi');
    saveReg(R, u32(S), 'edi');
    let ebx = 0, ebp = u32(E - 4), esi = r0.esi, edi = r0.edi;
    const rg = () => ({ ebx, ebp, esi, edi });
    // a call made with esp at S (nothing pushed yet): entered at S-4-4n
    const A = (addr, ecx, ...a) => u32(C(R, S - 4 - 4 * a.length, rg(), addr, ecx, ...a));
    const VV = (obj, slot, ...a) => u32(V(R, S - 4 - 4 * a.length, rg(), obj, slot, ...a));
    const b = o => m.u8(u32(S + o));
    const wb = (o, v) => m.w8(u32(S + o), v);
    const d = o => m.u32(u32(S + o));
    const wd = (o, v) => m.w32(u32(S + o), v);
    const ret = eax => { unlink(); return u32(eax); };
    // X + 4 + the virtual base offset at [[X+4]+k]
    const vb = (x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

    let eax;
    if (fl & 2) { wd(0x90, 0); eax = eaxIn(R); }         // untested
    else { eax = (fl & 4) ? 0x1388 : 0x2710; wd(0x90, eax); }
    wd(0x3c, 0);
    wd(0xd4, 0x00ab545c);
    wd(0xe0, 0x00ab544c);
    wb(0xe4, 0);
    for (const o of [0xb0, 0xb8, 0xb4, 0xbc]) wd(o, 0xffffffff);
    wd(0x1f94, 0);
    for (const o of [0x42, 0x3a, 0x49, 0x4a, 0x43, 0x3b]) wb(o, 0);
    wb(0xf, (fl & 0x80) ? 1 : 0);
    for (const o of [0x80, 0x58, 0x4c, 0x64]) { wd(o, STR_VT); wd(o + 4, 0); wb(o + 8, 0); }
    esi = rec;
    wb(0x1f94, 4);
    wb(0x4b, 0);
    wb(0x27, 1);
    wd(0x8c, 0);
    wd(0x94, 0);
    if (rec === 0) return ret(lo(STR_VT, 0));            // untested
    if (p === 0) return ret(0);                           // untested

    // the four string objects released inline, then al = 0 (0069e08a and
    // 0069e75c)
    const leaveInline = () => {
      wd(0xa0, DATE_VT);
      wd(0xa8, DATE_VT);
      esi = STR_VT;
      let x = 0;
      for (const o of [0x64, 0x4c, 0x58]) {
        x = d(o + 4);
        wd(o, STR_VT);
        if (x !== 0) {                                    // untested
          x = u32(C(R, S - 8, rg(), 0x00a3ff52, null, x));
          wd(o + 4, 0);
        }
        wb(o + 8, 0);
      }
      x = d(0x84);
      wd(0x80, STR_VT);
      if (x !== 0) x = u32(C(R, S - 8, rg(), 0x00a3ff52, null, x));     // untested
      return ret(lo(x, 0));
    };
    // the same through 00425230 (0069e141)
    const leave = () => {
      wd(0xa0, DATE_VT);
      wd(0xa8, DATE_VT);
      let x = 0;
      for (const o of [0x64, 0x4c, 0x58, 0x80]) x = A(0x00425230, u32(S + o));
      return ret(lo(x, 0));
    };

    // ---- 0069df52: the club, its window dates, the "in a window" flag +0x17
    edi = p;
    A(0x00678810, p, 4, 0);
    eax = A(0x0074d2e0, p);
    edi = eax;
    const k = eax;
    wd(0x1c, k);
    if (k !== 0) {
      eax = A(0x0074d2e0, p);
      wd(0x3c, m.u32(u32(eax + 0xd0)));
    }
    A(0x007a7360, k, u32(S + 0xa8));
    wb(0x1f94, 5);
    A(0x007a73c0, k, u32(S + 0xa0));
    const day = m.u16(DAY);
    m.w16(u32(S + 0xa6), u32(m.u16(u32(S + 0xa6)) - 1));
    wb(0x1f94, 6);
    let f;
    if (i16(day) > i16(m.u16(u32(S + 0xa4))) && i16(day) < i16(m.u16(u32(S + 0xac)))
        && m.u16(0x00d54f9e) > m.u16(0x00d54faa)) { h('de10:window'); f = 1; }
    else {
      eax = A(0x00755c40, k);
      if (eax !== 0 && A(0x00755be0, k) === 0) { h('de10:c40-only'); f = 1; }
      else if ((A(0x00650690, DATE, 0x00d54fa4) & 0xff) === 0) { h('de10:before'); f = 0; }
      else if (A(0x00755be0, k) === 0) { h('de10:no-be0'); f = 1; }
      else {
        const t = m.u32(u32(k + 0x9c));
        if (t === 0) { h('de10:no-9c'); f = 1; }
        else if (VV(t, 8) === 0x31c) { h('de10:31c'); f = 0; }
        else { h('de10:not-31c'); f = 1; }
      }
    }
    wb(0x17, f);

    // ---- 0069e037: the person's first club entry's 0074ecf0(1) set: leave
    if (k !== 0 && i8(m.u8(u32(k + 0x60))) > 0) {
      eax = VV(u32(k + 0x58), 0x24, 0);
      if (eax !== 0) {
        eax = i8(m.u8(u32(k + 0x60))) > 0 ? VV(u32(k + 0x58), 0x24, 0) : 0;
        if ((A(0x0074ecf0, eax, 1) & 0xff) !== 0) { h('de10:ecf0-leave'); return leave(); }
      }
    }
    // ---- 0069e078: the club's type 0x770855 leaves; else its 00756af0(1)
    if (VV(k, 8) === 0x00770855) { h('de10:770855'); return leaveInline(); }   // untested
    eax = A(0x00756af0, k, 1);
    wd(0x7c, eax);
    if (eax === 0) { h('de10:no-756af0'); return leave(); }                   // untested

    // ---- 0069e17d: the person's levels; +0x74 the value of +0x3c's vf 0x30
    A(0x00678490, s, p, u32(S + 0x42), u32(S + 0x3a), u32(S + 0x49), u32(S + 0x4a), u32(S + 0x43));
    if (d(0x3c) !== 0) {
      eax = VV(d(0x3c), 0x30);
      wd(0x74, eax);
      A(0x00754400, edi);
      if ((d(0x74) | 0) < 0) wd(0x74, 0);                 // untested
    } else wd(0x74, 0);                                    // untested

    // ---- 0069e1c7: flag 0x80: the record laid out anew (00677410)
    if (b(0xf) !== 0) {                                    // untested
      h('de10:fl80');
      eax = VV(d(0x7c), 0x9c);
      m.w8(u32(rec + 0xc), eax);
      A(0x00677410, d(0x18), rec);
      if (i8(m.u8(u32(rec + 1))) > 0) {
        for (ebx = 0; ;) {
          const off = 0x28 * ebx;
          edi = off;
          m.w8(u32(m.u32(u32(rec + 4)) + off + 0x25), 0);
          m.w16(u32(m.u32(u32(rec + 4)) + off + 0x10), 3);
          const t = m.u32(u32(d(0x1c) + 0x9c));
          if (t !== 0 && m.u8(u32(t + 0xbf)) === 0) {
            const a = u32(m.u32(u32(rec + 4)) + off + 0x10);
            m.w16(a, Math.imul(m.u16(a), 3));
          }
          const L = m.u32(u32(rec + 4));
          if (m.u8(u32(L + off)) === 1) {
            let kind;
            const many = () => (m.u8(u32(rec + 1)) === 0x27 && ebx < 0x15) || ebx < 0x12;
            if (ebx === 0) { m.w8(u32(L + 0x26), 2); kind = null; }
            else if (m.u8(u32(L + off + 2)) & 1) kind = 4;
            else if ((A(0x0074ecf0, p, 0) & 0xff) === 0 && i16(m.u16(u32(p + 0x48))) <= 0x1770) {
              kind = ebx < 0xb ? 2 : (many() ? 4 : 5);
            } else kind = many() ? (ebx < 0xb ? 2 : 3) : 5;
            if (kind !== null) m.w8(u32(m.u32(u32(rec + 4)) + off + 0x26), kind);
            eax = A(0x00678810, p, m.u8(u32(m.u32(u32(rec + 4)) + off + 0x26)), 0);
            m.w32(u32(m.u32(u32(rec + 4)) + off + 4), eax);
            m.w32(u32(m.u32(u32(rec + 4)) + off + 0xc), 0);
          } else m.w32(u32(L + off + 0xc), 0);
          ebx = u32(ebx + 1);
          if (!((ebx | 0) < i8(m.u8(u32(rec + 1))))) break;
        }
      }
    }
    // the second half (0069f919 to the end) is in game-day-slt.js; R.firstHalf
    // (src/test/game-day-slr.test.js) stops before it
    const half = (from, addr) => {
      if (R.firstHalf) return body(addr, 'the second half');
      const T = node ? require('./game-day-slt.js') : root.CMGameDaySlt;
      return ret(T.tail(R, { S, E, rec, p, fl, a2, ebx, esi, edi }, from));
    };
    if (fl & 0x40) return half('fill', 0x006a0a1d);        // untested

    // ---- 0069e325: the arrays cleared; the entries sorted by kind
    for (const o of [0x1628, 0x1948, 0xa70, 0x430, 0x750, 0x110]) {
      for (let i = 0; i < 0xc8; i++) wd(o + 4 * i, 0);
    }
    esi = rec;
    edi = u32(S + 0x430);
    ebx = 0;
    wd(0x70, 0); wd(0x78, 0); wd(0x3c, 0); wd(0x2c, 0);
    if (i8(m.u8(u32(rec + 1))) > 0) {
      edi = 0;
      for (;;) {
        let e = u32(m.u32(u32(rec + 4)) + edi);
        if ((m.u32(u32(e + 0x20)) | 0) > -1) { h('de10:sort-20'); m.w32(u32(e + 0x1c), 0xffffffff); }
        else {
          const q = m.u32(u32(e + 0x14));
          if ((q | 0) > -1 && m.u32(u32(e + 0x1c)) !== q) {
            h('de10:sort-drop');
            const L = m.u32(m.u32(u32(d(0x18) + 0x60)));
            const who = (q | 0) < (m.u32(u32(L + 8)) | 0) ? VV(L, 0x24, q) : 0;
            u32(C(R, S - 0xc, rg(), 0x0067b830, d(0x18), who, d(0x1c)));
          }
          e = u32(m.u32(u32(rec + 4)) + edi);
          m.w32(u32(e + 0x14), 0xffffffff);
          m.w32(u32(e + 0x1c), 0xffffffff);
        }
        e = u32(m.u32(u32(rec + 4)) + edi);
        const kind = m.u8(e);
        if (kind === 1) {
          const c = u32(i8(m.u8(u32(e + 0x26))) - 2);
          const put = (arr, cnt) => {
            m.w16(u32(S + arr + 2 * i16(d(cnt))), m.u16(u32(e + 2)));
            wd(cnt, u32(d(cnt) + 1));
          };
          if (c <= 1) { h('de10:sort-23'); put(0x1308, 0x70); }
          else if (c === 2) { h('de10:sort-4'); put(0x10b0, 0x78); }
          else if (c === 3) { h('de10:sort-5'); put(0x1498, 0x3c); }
          else h('de10:sort-other');
        } else {
          h('de10:sort-kind');
          m.w8(u32(S + 0x1240 + i16(d(0x2c))), kind);
          wd(0x2c, u32(d(0x2c) + 1));
        }
        ebx = u32(ebx + 1);
        edi = u32(edi + 0x28);
        if (!((ebx | 0) < i8(m.u8(u32(rec + 1))))) break;
      }
    }

    // ---- 0069e47b: the club's people (00752bd0 on p+0x1c, up to 200):
    // those of other clubs into +0x1628 (count +0x28), those of this club
    // that may go into +0xa70 (count +0x20)
    ebx = p;
    eax = u32(C(R, S - 0xc, rg(), 0x00752bd0, m.u32(u32(p + 0x1c)), 0xc8, u32(S + 0x1c68)));
    edi = 0;
    wd(0x28, 0);
    wd(0x20, 0);
    if (i16(eax) > 0) {
      wd(0x2c, u32(S + 0x1c68));
      wd(0x34, eax & 0xffff);
      for (;;) {
        const pl = m.u32(d(0x2c));
        edi = pl;
        let take = pl !== 0;
        let X = 0;
        if (take) { X = vb(pl, 4); take = A(0x00722050, X) !== 0; }
        if (take) take = VV(X, 0x60) !== 0;
        if (take) take = m.u32(u32(X + 8)) !== a2;
        if (take) {
          // 0069e509: one time in a hundred, the person's offers list
          // (+0x68 of its contract's second base) is cleaned
          if (A(0x00982790, RNG, 0x64) === 0) {
            h('de10:clean');
            esi = 0;
            const list = () => A(0x0075ee30, vb(A(0x00722050, X), 8));
            if (list() !== 0) {
              for (;;) {
                if (!(i16(esi) < i16(m.u16(u32(list() + 8))))) break;
                const L = list();
                const it = VV(L, 0x24, esi);
                ebx = it;
                if ((A(0x00755950, it, 1) & 0xff) === 0) {
                  wd(0x30, X);
                  if (u32(C(R, S - 0x10, rg(), 0x0067b570, d(0x18), it, X, 1)) === 0) {
                    const L2 = vb(A(0x00722050, d(0x30)), 8);
                    A(0x00760b60, L2, it);
                    esi = u32(esi - 1);
                  }
                }
                esi = u32(esi + 1);
                if (list() === 0) break;                  // untested
              }
            }
          }
          // 0069e602
          const T = u32(pl + m.u32(u32(m.u32(u32(pl + 4)) + 4)));
          if (m.u8(u32(T + 0x14)) & 1) h('de10:people-14');
          else {
            const W = vb(A(0x00722050, u32(T + 4)), 4);
            esi = VV(W, 0xe4, p);
            if (esi === 0) h('de10:people-no-e4');
            else if (VV(X, 0x98) !== d(0x1c)) {
              h('de10:people-other');
              const n = d(0x28);
              wd(0x1628 + 4 * i16(n), pl);
              wd(0x28, u32(n + 1));
            } else {
              let ok = true;
              const dd = u32(C(R, S - 0xc, rg(), 0x00762880, esi, DATE, 0));
              if (i16(dd) < 0x64) {
                if ((m.u32(u32(esi + 0x28)) | m.u32(u32(esi + 0x2c))) !== 0) { h('de10:own-28'); ok = false; }
                else {
                  const bl = m.u8(u32(esi + 0x30));
                  ebx = lo(ebx, bl);
                  const al = VV(X, 0x16c);
                  if (i8(bl) < (((-25 - i8(al)) << 1) | 0)) { h('de10:own-30'); ok = false; }
                  else if (m.u8(u32(esi + 0x26)) === 8) { h('de10:own-26'); ok = false; }
                }
              }
              if (ok && (VV(pl, 0x20) & 0xff) !== 0) {
                const q = VV(pl, 0x2c);
                if (q !== 0 && i16(A(0x007723d0, q, 0)) > 0xb4) { h('de10:own-b4'); ok = false; }
              }
              if (ok) {
                h('de10:people-own');
                const n = d(0x20);
                wd(0xa70 + 4 * i16(n), pl);
                wd(0x20, u32(n + 1));
              }
            }
          }
        }
        wd(0x2c, u32(d(0x2c) + 4));
        wd(0x34, u32(d(0x34) - 1));
        if (d(0x34) === 0) break;
      }
      ebx = p;
      edi = 0;
    }

    // ---- 0069e714: the club's board (0074f5b0(1)): +0x34 = 0x400000 by
    // its byte +0xb4's sign; the flag +0x27 cleared by 0074ecf0 or the
    // bits 2 and 4 of +0xb4
    wd(0x34, 0);
    if (A(0x0074f5b0, p, 1) !== 0 && A(0x00722090, vb(A(0x0074f5b0, p, 1), 4)) !== 0) {
      eax = A(0x0074f6c0, p);
      wd(0x7c, eax);
      if (eax === 0) { h('de10:no-74f6c0'); return leaveInline(); }           // untested
      const brd = () => A(0x00722090, vb(A(0x0074f5b0, p, 1), 4));
      if (i8(m.u8(u32(brd() + 0xb4))) < 0) { h('de10:b4-sign'); wd(0x34, 0x400000); }
      if ((A(0x0074ecf0, p, 0) & 0xff) !== 0 || (m.u8(u32(brd() + 0xb4)) & 2)) { h('de10:b4-2'); wb(0x27, 0); }
      if ((A(0x0074ecf0, p, 0) & 0xff) !== 0 || (m.u8(u32(brd() + 0xb4)) & 4)) { h('de10:b4-4'); wb(0x27, 0); }
    } else h('de10:no-board');

    // ---- 0069e871: the search (00727600) for the kind-2/3 entries among
    // the club's own people: its 18 arguments are pushed first, two of
    // them taken by 00678210 (the search flags for the last such entry),
    // whose result or +0x34 is the seventh.
    if (i16(d(0x70)) !== 0 && i16(d(0x20)) !== 0) {
      h('de10:search23');
      edi = u32(i16(d(0x70)));
      const st = ((edi - 0xb) | 0) < 0 ? 0 : u32(edi - 0xb);
      esi = st;
      const slots = [[4, 0], [8, 0], [0xc, u32(S + 0xd90)], [0x10, 0], [0x14, 0], [0x18, 0], [0x1c, 0], [0x20, 0],
        [0x24, d(0x7c)], [0x28, 0], [0x2c, p]];
      for (const [o, v] of slots) m.w32(u32(S - o), v);
      const ent = u32(m.u32(u32(rec + 4)) + 40 * (edi | 0) - 0x28);
      eax = u32(C(R, S - 0x38, rg(), 0x00678210, d(0x18), p, ent));
      eax = u32(eax | d(0x34));
      eax = u32(C(R, S - 0x4c, rg(), 0x00727600, null, u32(S + 0xa70), d(0x20), u32(S + 0x1308), 0xb, st,
        u32(S + 0x110), eax, p, 0, d(0x7c), 0, 0, 0, 0, 0, u32(S + 0xd90), 0, 0));
      // ---- 0069e8fd: the people the search placed (+0x110, one per
      // kind-2/3 entry): moved (0067a890) when in a window, and taken out
      // of the own people (+0xa70, count +0x20: the last one moves in)
      edi = u32(i16(d(0x70)));
      wd(0x10, 0);
      if ((edi | 0) > 0) {
        esi = d(0x20);
        for (;;) {
          const i = d(0x10);
          const slot = u32(S + 0x110 + 4 * i);
          edi = d(0x1c);
          wd(0x2c, slot);
          if (m.u32(slot) !== 0) {
            if (b(0x17) !== 0) {
              h('de10:placed-move');
              let y = 0;
              if (i8(m.u8(u32(edi + 0x60))) > 0) y = VV(u32(edi + 0x58), 0x24, 0);
              A(0x0067a890, d(0x18), m.u32(slot), edi, y);
            }
            const pl = m.u32(d(0x2c));
            for (let j = 0; j < i16(esi); j++) {
              if (m.u32(u32(S + 0xa70 + 4 * j)) === pl) {
                const n = i16(esi);
                edi = m.u32(u32(S + 0xa6c + 4 * n));
                m.w32(u32(S + 0xa70 + 4 * j), edi);
                esi = u32(esi - 1);
                m.w32(u32(S + 0xa6c + 4 * n), 0);
                j--;
              }
            }
          }
          wd(0x10, u32(d(0x10) + 1));
          edi = u32(i16(d(0x70)));
          if (!((d(0x10) | 0) < (edi | 0))) break;
        }
        wd(0x20, esi);
      }
      // ---- 0069e9bb: the kind-2/3 entries (the first ones of the record)
      // given their people: the id +0x1c, the value +4 (00678810), +8 and
      // the totals +0x8c, +0x94, the person's shortlist marks (vf 0xe4's
      // object, 00763e60 / 00763e70), the agent link (00685e10, 007852e0)
      wd(0x10, 0);
      if ((edi | 0) > 0) {
        wd(0x2c, 0);
        for (;;) {
          esi = d(0x10);
          const i = esi;
          const e = u32(m.u32(u32(rec + 4)) + d(0x2c));
          edi = e;
          const pl = m.u32(u32(S + 0x110 + 4 * i));
          if (pl === 0) {
            h('de10:e-none');
            const c20 = m.u32(u32(e + 0x20));
            m.w32(u32(e + 0x1c), 0xffffffff);
            if (c20 === 0xffffffff) {
              m.w32(u32(e + 0x14), 0xffffffff);
              eax = A(0x00678810, p, m.u8(u32(e + 0x26)), 0);
              m.w32(u32(e + 4), eax);
              m.w32(u32(e + 8), u32(-eax));
            }
          } else {
            const X = vb(pl, 4);
            m.w32(u32(e + 0x1c), m.u32(u32(X + 8)));
            if (m.u32(u32(e + 0x20)) === 0xffffffff) {
              h('de10:e-new');
              eax = A(0x00678810, p, m.u8(u32(e + 0x26)), 0);
              m.w32(u32(e + 4), eax);
              const d90 = () => m.u32(u32(S + 0xd90 + 4 * d(0x10)));
              let ecx = u32(d90() - eax);
              if ((u32(-eax) | 0) > (ecx | 0)) ecx = u32(-eax);
              if ((ecx | 0) > -1) {
                h('de10:e-fits');
                const pl2 = m.u32(u32(S + 0x110 + 4 * esi));
                m.w32(u32(e + 0x14), m.u32(u32(vb(pl2, 4) + 8)));
              } else {
                h('de10:e-scale');
                wd(0x30, 0);
                for (;;) {
                  esi = m.u32(u32(e + 4));
                  const hi = Number(BigInt.asIntN(32, (BigInt(esi | 0) * 0x55555555n) >> 32n));
                  let edx = ((hi - (esi | 0)) | 0) >> 1;
                  const t = (edx + (edx >>> 31)) | 0;
                  if (!((ecx | 0) < t)) break;
                  const pw = f64(m, u32(p + 0x28));
                  if (!(pw > 0.75)) break;                          // untested
                  const div = (1.1 <= pw) ? pw : 1.1;
                  eax = u32(Math.trunc((m.u32(u32(e + 4)) | 0) / div));
                  m.w32(u32(e + 4), eax);
                  ecx = u32(m.u32(u32(S + 0xd90 + 4 * d(0x10))) - eax);
                  if ((u32(-eax) | 0) > (ecx | 0)) ecx = u32(-eax);
                  wd(0x30, u32(d(0x30) + 1));
                  if (!((d(0x30) | 0) < 2)) break;
                }
                esi = d(0x10);
                m.w32(u32(e + 0x14), 0xffffffff);
              }
              m.w32(u32(e + 8), (ecx | 0) >= 0 ? 0 : ecx);
              wd(0x8c, u32(d(0x8c) + ecx));
              wd(0x94, u32(d(0x94) + 1));
            }
            // 0069eafd: the person's mark object (vf 0xe4 for p)
            const X2 = vb(m.u32(u32(S + 0x110 + 4 * esi)), 4);
            const mk = () => VV(X2, 0xe4, p);
            if (mk() !== 0 && b(0x27) !== 0) {
              const r = u32(C(R, S - 8, rg(), 0x006797e0, null, e)) & 0xff;
              const age = () => i8(VV(X2, 0x28, 0));
              const own = () => i8(m.u8(u32(m.u32(u32(rec + 4)) + d(0x2c) + 0x26)));
              let v;
              if (r !== 4) {
                const e8 = m.u32(u32(e + 8)) | 0;
                const q = ((m.u32(u32(S + 0xd90 + 4 * esi)) | 0) - e8) | 0;
                const lim = -(((q + ((q >> 31) & 7)) >> 3) | 0);
                if (!(e8 > lim)) { h('de10:mark-3'); v = 3; }
                else if (age() < 0x12) { const o = own(); v = o > 3 ? o : 3; h('de10:mark-y'); }
                else if (age() < 0x13) { const o = own(); v = o > 2 ? o : 2; h('de10:mark-18'); }
                else { v = own(); h('de10:mark-own'); }
              } else if (i8(m.u8(u32(e + 0x26))) > 2) {
                h('de10:mark-4a');
                v = age() < 0x12 ? 3 : 2;
              } else {
                h('de10:mark-4b');
                v = age() < 0x12 ? 3 : (age() < 0x13 ? 2 : 1);
              }
              m.w32(u32(S - 4), u32(v));
              eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
              A(0x00763e60, eax, u32(v));
              eax = mk();
              if (!((m.u8(u32(eax + 0x26)) >> 3) & 1)) {
                m.w32(u32(S - 4), 4);
                eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                A(0x00763e70, eax, 4);
              }
              const r2 = i8(u32(C(R, S - 8, rg(), 0x006797e0, null, u32(m.u32(u32(rec + 4)) + d(0x2c)))));
              if (r2 === 2 && age() > 0x17 && m.u8(u32(e + 0x26)) === 3
                  && (VV(X2, 0x1cc, 1) | 0) > 0xb4) {
                eax = VV(X2, 0x9c);
                if ((u32(C(R, S - 8, rg(), 0x007225c0, null, eax)) & 0xff) === 0) {
                  h('de10:mark-5');
                  m.w32(u32(S - 4), 5);
                  eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                  A(0x00763e70, eax, 5);
                }
              }
            }
            // 0069ed99: the agent link
            esi = m.u32(u32(S + 0x110 + 4 * d(0x10)));
            if (VV(X2, 0x90) !== 0 && A(0x00723c90, X2) !== 0) {
              edi = d(0x10);
              esi = X2;
              const k1 = A(0x0074d2e0, A(0x00723c90, X2));
              wd(0x30, k1);
              const k2 = A(0x0074d2e0, VV(X2, 0x90));
              if (k2 === d(0x30)) {
                h('de10:agent');
                m.w32(u32(S - 4), 0);
                const c = u32(C(R, S - 8, rg(), 0x00722050, X2));
                const r6 = u32(C(R, S - 0xc, rg(), 0x00685e10, d(0x1c), c, 0));
                const c2 = A(0x00722050, X2);
                A(0x007852e0, c2, r6);
              }
            }
          }
          wd(0x10, u32(d(0x10) + 1));
          wd(0x2c, u32(d(0x2c) + 0x28));
          if (!((d(0x10) | 0) < i16(d(0x70)))) break;
        }
      }
    }
    // ---- 0069eeb1: the search for the kind-4 entries (after the kind-2/3
    // ones in the record) among the own people left, as above: 00678210
    // for the last kind-4 entry, then 00727600 (results into +0x750)
    if (i16(d(0x78)) !== 0 && i16(d(0x20)) !== 0) {
      h('de10:search4');
      edi = d(0x78);
      const n70 = i16(d(0x70));
      esi = u32(i16(edi));
      const slots = [[4, 0], [8, 0], [0xc, u32(S + 0xd90)], [0x10, 0], [0x14, 0], [0x18, 0], [0x1c, 0], [0x20, 0],
        [0x24, d(0x7c)], [0x28, 0], [0x2c, p]];
      for (const [o, v] of slots) m.w32(u32(S - o), v);
      const ent = u32(m.u32(u32(rec + 4)) + 40 * (n70 + (esi | 0)) - 0x28);
      eax = u32(C(R, S - 0x38, rg(), 0x00678210, d(0x18), p, ent));
      eax = u32(eax | d(0x34));
      const n78 = edi;
      edi = d(0x20);
      eax = u32(C(R, S - 0x4c, rg(), 0x00727600, null, u32(S + 0xa70), edi, u32(S + 0x10b0), n78, 0,
        u32(S + 0x750), eax, p, 0, d(0x7c), 0, 0, 0, 0, 0, u32(S + 0xd90), 0, 0));
      // 0069ef3a: the people placed: moved (0067a890) when in a window,
      // and taken out of the own people
      wd(0x10, 0);
      if ((esi | 0) > 0) {
        for (;;) {
          const i = d(0x10);
          const slot = u32(S + 0x750 + 4 * i);
          wd(0x30, slot);
          esi = slot;
          if (m.u32(slot) !== 0) {
            if (b(0x17) !== 0) {
              const X = vb(m.u32(slot), 4);
              if (i8(VV(X, 0x28, 0)) < 0x12) {
                h('de10:placed4-young');
                const k2 = A(0x00755c40, d(0x1c));
                A(0x0067a890, d(0x18), m.u32(slot), d(0x1c), k2);
              } else {
                h('de10:placed4-old');
                esi = d(0x1c);
                const y = i8(m.u8(u32(esi + 0x60))) > 0 ? VV(u32(esi + 0x58), 0x24, 0) : 0;
                A(0x0067a890, d(0x18), m.u32(d(0x30)), esi, y);
                esi = d(0x30);
              }
            }
            const pl = m.u32(esi);
            for (let j = 0; j < i16(edi); j++) {
              if (m.u32(u32(S + 0xa70 + 4 * j)) === pl) {
                const n = i16(edi);
                m.w32(u32(S + 0xa70 + 4 * j), m.u32(u32(S + 0xa6c + 4 * n)));
                edi = u32(edi - 1);
                m.w32(u32(S + 0xa6c + 4 * n), 0);
                j--;
              }
            }
          }
          wd(0x10, u32(d(0x10) + 1));
          esi = u32(i16(d(0x78)));
          if (!((d(0x10) | 0) < (esi | 0))) break;
        }
        wd(0x20, edi);
      }
      // 0069f02d: the kind-4 entries given their people (00678810(4))
      wd(0x10, 0);
      if ((esi | 0) > 0) {
        wd(0x2c, u32(40 * i16(d(0x70))));
        for (;;) {
          const e = u32(m.u32(u32(rec + 4)) + d(0x2c));
          edi = e;
          esi = d(0x10);
          const pl = m.u32(u32(S + 0x750 + 4 * esi));
          if (pl === 0) {
            h('de10:e4-none');
            const c20 = m.u32(u32(e + 0x20));
            m.w32(u32(e + 0x1c), 0xffffffff);
            if (c20 === 0xffffffff) {
              m.w32(u32(e + 0x14), 0xffffffff);
              eax = A(0x00678810, p, 4, 0);
              m.w32(u32(e + 4), eax);
              m.w32(u32(e + 8), u32(-eax));
            }
          } else {
            const X = vb(pl, 4);
            m.w32(u32(e + 0x1c), m.u32(u32(X + 8)));
            if (m.u32(u32(e + 0x20)) === 0xffffffff) {
              h('de10:e4-new');
              eax = A(0x00678810, p, 4, 0);
              m.w32(u32(e + 4), eax);
              let ecx = u32(m.u32(u32(S + 0xd90 + 4 * esi)) - eax);
              if ((u32(-eax) | 0) > (ecx | 0)) ecx = u32(-eax);
              if ((ecx | 0) > -1) m.w32(u32(e + 0x14), m.u32(u32(vb(m.u32(u32(S + 0x750 + 4 * esi)), 4) + 8)));
              else m.w32(u32(e + 0x14), 0xffffffff);
              wd(0x8c, u32(d(0x8c) + ecx));
              m.w32(u32(e + 8), (ecx | 0) >= 0 ? 0 : ecx);
              wd(0x94, u32(d(0x94) + 1));
            }
            const X2 = vb(m.u32(u32(S + 0x750 + 4 * esi)), 4);
            const mk = () => VV(X2, 0xe4, p);
            if (mk() !== 0 && b(0x27) !== 0) {
              h('de10:mark4');
              m.w32(u32(S - 4), 4);
              eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
              A(0x00763e60, eax, 4);
              eax = mk();
              if (!((m.u8(u32(eax + 0x26)) >> 3) & 1)) {
                m.w32(u32(S - 4), 4);
                eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                A(0x00763e70, eax, 4);
              }
              const r2 = i8(u32(C(R, S - 8, rg(), 0x006797e0, null, e)));
              if (r2 === 2) {
                eax = VV(X2, 0x9c);
                if ((u32(C(R, S - 8, rg(), 0x007225c0, null, eax)) & 0xff) === 0
                    && i8(VV(X2, 0x28, 0)) > 0x17 && (VV(X2, 0x1cc, 1) | 0) > 0xb4) {
                  h('de10:mark4-5');
                  m.w32(u32(S - 4), 5);
                  eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                  A(0x00763e70, eax, 5);
                }
              }
            }
            esi = m.u32(u32(S + 0x750 + 4 * esi));
            if (VV(X2, 0x90) !== 0 && A(0x00723c90, X2) !== 0) {
              edi = d(0x10);
              esi = X2;
              const k1 = A(0x0074d2e0, A(0x00723c90, X2));
              wd(0x30, k1);
              const k2 = A(0x0074d2e0, VV(X2, 0x90));
              if (k2 === d(0x30)) {
                h('de10:agent4');
                m.w32(u32(S - 4), 0);
                const c = u32(C(R, S - 8, rg(), 0x00722050, X2));
                const r6 = u32(C(R, S - 0xc, rg(), 0x00685e10, d(0x1c), c, 0));
                const c2 = A(0x00722050, X2);
                A(0x007852e0, c2, r6);
              }
            }
          }
          wd(0x10, u32(d(0x10) + 1));
          wd(0x2c, u32(d(0x2c) + 0x28));
          if (!((d(0x10) | 0) < i16(d(0x78)))) break;
        }
      }
    }
    // ---- 0069f334: the kind-5 entries: the people of other clubs join the
    // own ones; those aged 0x15 or less (+0x1948) are searched (00727600,
    // results into +0x430)
    if (i16(d(0x3c)) !== 0 && i16(d(0x20)) !== 0) {
      h('de10:search5');
      const n28 = i16(d(0x28));
      if (n28 > 0) {
        let edx = d(0x20);
        for (let j = 0; j < n28; j++) {
          m.w32(u32(S + 0xa70 + 4 * i16(edx)), m.u32(u32(S + 0x1628 + 4 * j)));
          edx = u32(edx + 1);
        }
        wd(0x20, edx);
      }
      edi = 0;
      for (esi = 0; (esi | 0) < i16(d(0x20)); esi = u32(esi + 1)) {
        const pl = m.u32(u32(S + 0xa70 + 4 * esi));
        if (i8(VV(vb(pl, 4), 0x28, 0)) <= 0x15) {
          m.w32(u32(S + 0x1948 + 4 * i16(edi)), m.u32(u32(S + 0xa70 + 4 * esi)));
          edi = u32(edi + 1);
        }
      }
      const n3c = i16(d(0x3c)), n78 = i16(d(0x78)), n70 = i16(d(0x70));
      wd(0x2c, u32(n3c));
      wd(0x30, u32(n78));
      wd(0x28, u32(n70));
      const off5 = u32(40 * (n3c + n78 + n70));
      esi = off5;
      const slots = [[4, 0], [8, 0], [0xc, u32(S + 0xd90)], [0x10, 0], [0x14, 0], [0x18, 0], [0x1c, 0], [0x20, 0],
        [0x24, d(0x7c)], [0x28, 0], [0x2c, p]];
      for (const [o, v] of slots) m.w32(u32(S - o), v);
      eax = u32(C(R, S - 0x38, rg(), 0x00678210, d(0x18), p, u32(m.u32(u32(rec + 4)) + off5 - 0x28)));
      eax = u32(eax | d(0x34));
      eax = u32(C(R, S - 0x4c, rg(), 0x00727600, null, u32(S + 0x1948), edi, u32(S + 0x1498), d(0x3c), 0,
        u32(S + 0x430), eax, p, 0, d(0x7c), 0, 0, 0, 0, 0, u32(S + 0xd90), 0, 0));
      // 0069f44d: the people placed: moved (0067a890) when in a window
      // (the older ones only when their 006861d0 value is above 00678810(5)'s)
      // and taken out of the own people
      edi = 0;
      wd(0x10, 0);
      if ((d(0x2c) | 0) > 0) {
        for (;;) {
          const pl = m.u32(u32(S + 0x430 + 4 * edi));
          if (pl !== 0) {
            if (b(0x17) !== 0) {
              const X = vb(pl, 4);
              let young = i8(VV(X, 0x28, 0)) <= 0x11;
              if (!young) {
                // 00756af0 takes the 1; the nine 0s above it stay for 006861d0
                for (let j = 1; j <= 9; j++) m.w32(u32(S - 4 * j), 0);
                const r7 = u32(C(R, S - 0x2c, rg(), 0x00756af0, d(0x1c), 1));
                m.w32(u32(S - 0x28), r7);
                m.w32(u32(S - 0x2c), p);
                const f = u32(u32(C(R, S - 0x38, rg(), 0x00678210, d(0x18), p, u32(m.u32(u32(rec + 4)) + esi - 0x28))) | d(0x34));
                const val = u32(C(R, S - 0x38, rg(), 0x006861d0, m.u32(u32(S + 0x430 + 4 * edi)),
                  0, f, p, r7, 0, 0, 0, 0, 0, 0, 0, 0, 0));
                edi = val;
                const v5 = A(0x00678810, p, 4, 0);
                if ((edi | 0) > (v5 | 0)) {
                  h('de10:placed5-value');
                  const K = d(0x1c);
                  const y = i8(m.u8(u32(K + 0x60))) > 0 ? VV(u32(K + 0x58), 0x24, 0) : 0;
                  edi = d(0x10);
                  A(0x0067a890, d(0x18), m.u32(u32(S + 0x430 + 4 * edi)), K, y);
                } else {
                  edi = d(0x10);
                  young = true;
                }
              }
              if (young) {
                h('de10:placed5');
                const k2 = A(0x00755c40, d(0x1c));
                A(0x0067a890, d(0x18), m.u32(u32(S + 0x430 + 4 * edi)), d(0x1c), k2);
              }
            }
            const pl2 = m.u32(u32(S + 0x430 + 4 * edi));
            for (let j = 0; j < i16(d(0x20)); j++) {
              if (m.u32(u32(S + 0xa70 + 4 * j)) === pl2) {
                const n = i16(d(0x20));
                m.w32(u32(S + 0xa70 + 4 * j), m.u32(u32(S + 0xa6c + 4 * n)));
                wd(0x20, u32(d(0x20) - 1));
                m.w32(u32(S + 0xa6c + 4 * n), 0);
                j--;
              }
            }
          }
          edi = u32(edi + 1);
          wd(0x10, edi);
          if (!((edi | 0) < (d(0x2c) | 0))) break;
        }
      }
      // 0069f5c0: the kind-5 entries given their people (00678810(5))
      wd(0x10, 0);
      if ((d(0x2c) | 0) > 0) {
        wd(0x28, u32(40 * ((d(0x30) | 0) + (d(0x28) | 0))));
        for (;;) {
          const e = u32(m.u32(u32(rec + 4)) + d(0x28));
          edi = e;
          esi = d(0x10);
          const pl = m.u32(u32(S + 0x430 + 4 * esi));
          if (pl === 0) {
            h('de10:e5-none');
            const c20 = m.u32(u32(e + 0x20));
            m.w32(u32(e + 0x1c), 0xffffffff);
            if (c20 === 0xffffffff) {
              m.w32(u32(e + 0x14), 0xffffffff);
              eax = A(0x00678810, p, 5, 0);
              m.w32(u32(e + 4), eax);
              m.w32(u32(e + 8), u32(-eax));
            }
          } else {
            const X = vb(pl, 4);
            m.w32(u32(e + 0x1c), m.u32(u32(X + 8)));
            if (m.u32(u32(e + 0x20)) === 0xffffffff) {
              h('de10:e5-new');
              eax = A(0x00678810, p, 5, 0);
              m.w32(u32(e + 4), eax);
              let ecx = u32(m.u32(u32(S + 0xd90 + 4 * esi)) - eax);
              if ((u32(-eax) | 0) > (ecx | 0)) ecx = u32(-eax);
              if ((ecx | 0) > -1) m.w32(u32(e + 0x14), m.u32(u32(vb(m.u32(u32(S + 0x430 + 4 * esi)), 4) + 8)));
              else m.w32(u32(e + 0x14), 0xffffffff);
              wd(0x8c, u32(d(0x8c) + ecx));
              m.w32(u32(e + 8), (ecx | 0) >= 0 ? 0 : ecx);
              wd(0x94, u32(d(0x94) + 1));
            }
            const X2 = vb(m.u32(u32(S + 0x430 + 4 * esi)), 4);
            const mk = () => VV(X2, 0xe4, p);
            if (mk() !== 0) {
              if (b(0x27) !== 0) {
                h('de10:mark5');
                const v5 = A(0x00678810, p, 5, 0);
                const v = (m.u32(u32(S + 0xd90 + 4 * esi)) | 0) > (v5 | 0) ? 5 : 6;
                m.w32(u32(S - 4), v);
                eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                A(0x00763e60, eax, v);
                eax = mk();
                if (!((m.u8(u32(eax + 0x26)) >> 3) & 1)) {
                  m.w32(u32(S - 4), 4);
                  eax = u32(V(R, S - 0xc, rg(), X2, 0xe4, p));
                  A(0x00763e70, eax, 4);
                }
              }
              // 0069f73c: a person with a board role (+0x30's vf 0x1c(1))
              // looking at an older player of this kind
              const brd = m.u32(u32(p + 0x30));
              if (brd !== 0) {
                const plx = m.u32(u32(S + 0x430 + 4 * esi));
                if ((VV(plx, 0x50, 0, 0) & 0xff) === 0 && (VV(brd, 0x1c, 1) & 0xff) !== 0
                    && i8(VV(X2, 0x28, 0)) > 0x12 && VV(X2, 0xdc) !== 0) {
                  let mark = i16(VV(m.u32(u32(S + 0x430 + 4 * esi)), 0x16c)) < -500;
                  if (!mark) mark = !(i8(m.u8(u32(VV(X2, 0xdc) + 0x24))) > 0);
                  if (mark) {
                    h('de10:mark5-6');
                    m.w32(u32(S - 4), 6);
                    eax = u32(V(R, S - 8, rg(), X2, 0xdc));
                    A(0x00763e70, eax, 6);
                  }
                }
              }
            }
            esi = m.u32(u32(S + 0x430 + 4 * esi));
            if (VV(X2, 0x90) !== 0 && A(0x00723c90, X2) !== 0) {
              edi = d(0x10);
              esi = X2;
              const k1 = A(0x0074d2e0, A(0x00723c90, X2));
              wd(0x30, k1);
              const k2 = A(0x0074d2e0, VV(X2, 0x90));
              if (k2 === d(0x30)) {
                h('de10:agent5');
                m.w32(u32(S - 4), 0);
                const c = u32(C(R, S - 8, rg(), 0x00722050, X2));
                const r6 = u32(C(R, S - 0xc, rg(), 0x00685e10, d(0x1c), c, 0));
                const c2 = A(0x00722050, X2);
                A(0x007852e0, c2, r6);
              }
            }
          }
          wd(0x10, u32(d(0x10) + 1));
          wd(0x28, u32(d(0x28) + 0x28));
          if (!((d(0x10) | 0) < (d(0x2c) | 0))) break;
        }
      }
    }
    if (b(0x27) === 0) return half('sum', 0x006a033d);
    return half('own', 0x0069f919);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySlr = api;
})(this);
