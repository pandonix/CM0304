// W2-SCO: 0068b4b0, the score SHORTLIST_MAN gives a club for a person
// with a contract (called for each club of the contract's list under
// 00690ec0, and below 005ddfb0), ported from cm0304.exe 4.1.5 by its
// disassembly (docs/game-day.md, W2-SCO).
//
//   0068b4b0  a club's score for a contract (thiscall on the contract;
//             club, a flag byte, a kind byte, two flag words out; ret 0x14)
//   006844a0  that score lowered for settling in the club's country
//   00723690, 00723610, 00723440, 00722860, 0075bb10, 0075bc60: whether
//             the person is a foreigner at a club
//   small callees: 004c4610, 0074d310, 0074faf0, 0075f390 (0076dc50),
//             00760380, 00769560, 00769590, 0076a560, 0078eaa0.
//   006861d0 (~21 KB) is not ported: the port stops there when the flag
//   byte is set.
//
// Conventions as in game-day-slv.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// _ftol (00a40030) is inline (toward zero, the low dword); constants are
// read from .rdata by address. Branches the recorded calls do not take
// are marked "untested" (h(...) labels: the block's address).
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
  // signed division toward zero (the compiler's multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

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

  const DATE = 0x00d54f98, DATE_VT = 0x00ab53bc;
  const TEB = 0x0efe0000;

  // the branches taken (labels; read by src/test/game-day-sco.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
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

  // ---- small callees -------------------------------------------------------

  // 004c4610 (thiscall; a date record p; ret 4): p = the date held in the
  // words +0x18, +0x1a; returns p. (E-4 gets 0.)
  def(0x004c4610, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    m.w32(p, DATE_VT);
    m.w16(u32(p + 4), m.u16(u32(t + 0x18)));
    m.w32(u32(E - 4), 0);
    m.w16(u32(p + 6), m.u16(u32(t + 0x1a)));
    return p;
  });

  // 0074faf0 (thiscall on a team): the dword +0x20 of its 0074f9c0, or 0
  def(0x0074faf0, 0, 'u32', (R, t) => {
    const x = u32(C(R, R.sp - 4, {}, 0x0074f9c0, u32(t)));
    return x !== 0 ? R.m.u32(u32(x + 0x20)) : 0;
  });

  // 0074d310 (thiscall): +0x1c when the byte +0x24 is set, else the
  // 007597d0 of +0x1c (a tail call)
  def(0x0074d310, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    const o = m.u32(u32(t + 0x1c));
    if (m.u8(u32(t + 0x24)) !== 0) { h('d310:own'); return o; }// untested
    return u32(C(R, R.sp, { eax: lo(eaxIn(R), 0) }, 0x007597d0, o));
  });

  // 0075bb10 (thiscall on a nation t; another o; ret 4): al = 0 when o
  // counts as home for t (the same, or their kinds, vf 8, are in one of
  // the groups below), else 1. ebx, edi, esi saved at E-4 .. E-0xc.
  const HOME5 = new Set([0x2fd, 0x319, 0x321, 0x311, 0x315]);
  def(0x0075bb10, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'edi');
    if (o === 0) { h('bb10:none'); return lo(eaxIn(R), 0); }  // untested
    saveReg(R, u32(E - 0xc), 'esi');
    m.w32(u32(E - 0x10), 0x0075bb2b);
    const s = u32(V(R, E - 0x10, { ebx: t, edi: o }, o, 8));
    m.w32(u32(E - 0x10), 0x0075bb34);
    const k = x => u32(V(R, E - 0x10, { ebx: t, edi: o, esi: s }, x, 8));
    const a = k(t);
    // (the recorded calls only meet the same nation: these groups are untested)
    const home = () => { h('bb10:home-' + a.toString(16)); return lo(a, 0); };
    const last = r => lo(r, t !== o ? 1 : 0);
    if (HOME5.has(a) && HOME5.has(s)) return home();
    if (a === 0x7c) return s === 0x6e || s === 0x6f || s === 0x7c || s === 0x86 ? home() : last(a);
    if ((a === 0x186 || a === 0x16c) && (s === 0x16c || s === 0x186)) return home();
    if (a === 0x86) return s === 0x7c || s === 0x86 ? home() : last(a);
    if ((a === 0x6e || a === 0x6f) && (s === 0x6f || s === 0x6e || s === 0x7c || s === 0x8a)) return home();
    if (a === 0x30a) return s === 0x31e ? home() : last(a);
    if (a === 0x59b) return s === a || s === 0x59e ? home() : lo(a, 1);
    if (a === 0x59e) {
      let r = a;
      const x = m.u32(u32(o + 0x88));
      if (x !== 0) { r = k(x); if (r === 5) { h('bb10:59e-5'); return lo(r, 0); } }// untested
      const y = m.u32(u32(o + 0x8c));
      if (y !== 0) { r = k(y); if (r === 0xe) { h('bb10:59e-e'); return lo(r, 0); } }// untested
      h('bb10:59e');
      return last(r);
    }
    return last(a);
  });

  // 0075bc60 (thiscall on a nation t; another o; ret 4): al = 1 when o's
  // people have the free entry t gives (by their kinds, vf 8, the kind of
  // o's +0x88 / t's +0x8c, or o's byte +0xa5 being 2), else 0. The kinds
  // are asked again for each test. esi, edi saved at E-4, E-8.
  const EU308 = [0x2fe, 0x30b, 0x309, 0x313, 0x2fb, 0x31a, 0x305, 0x316, 0x2f8, 0x31b, 0x31f, 5, 0x22, 0x33];
  const LOW304 = new Set([0x2f8, 0x2f9, 0x2fa, 0x2fb, 0x2fe, 0x305, 0x306]);
  const HIGH304 = new Set([0x30b, 0x30e, 0x312, 0x313, 0x316, 0x318, 0x31a, 0x31b, 0x31e, 0x31f]);
  def(0x0075bc60, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    if (o === 0) { h('bc60:none'); return lo(eaxIn(R), 0); }      // untested
    let eax = 0;
    const k = x => (eax = u32(V(R, E - 0xc, { esi: o, edi: t }, x, 8)));
    const yes = l => { h('bc60:' + l); return lo(eax, 1); };
    // the kind of the +0x88 object of o is 3
    const o3 = () => { const x = m.u32(u32(o + 0x88)); return x !== 0 && k(x) === 3; };
    if ((k(t) === 0x31e || k(t) === 0x30a) && o3()) return yes('31e');
    const tc = m.u32(u32(t + 0x8c));
    if (tc !== 0 && k(tc) === 0xe && k(o) === 0x31e) return yes('e');   // untested
    if (k(t) === 0x2fb && o3()) return yes('2fb');                // untested
    if (k(t) === 0x314 && k(o) === 0x673) return yes('314');
    if (k(t) === 0x303 && o3()) return yes('303');
    if (k(t) === 0x308) for (const w of EU308) if (k(o) === w) return yes('308');
    if (k(t) === 0x2fc) {                                         // untested
      if (k(o) === 0x306 || k(o) === 0x312 || k(o) === 0x30a) return yes('2fc');
    }
    if (k(t) === 0x301) {                                         // untested
      const v = k(o);
      if (v === 0x33 || v === 5 || v === 0x22) return yes('301');
      if (v === 0x31e || v === 0x322) { h('bc60:301-no'); return 0; }
      if ((v | 0) > 0x33) eax = u32(v - 0x322);
      if (o3()) return yes('301-3');
    }
    if (k(t) === 0x304) {                                         // untested
      if (m.u8(u32(o + 0xa5)) === 2) return yes('304-a5');
      const v = k(o), s = v | 0;
      if (s > 0x309) eax = u32(v - 0x30b);
      else if (s > 0x2f1 && s < 0x309) eax = u32(v - 0x2f8);
      const in304 = v === 0x309 || v === 0x2f1 || v === 5 || v === 0x22 || v === 0x33 || LOW304.has(v) || HIGH304.has(v);
      h('bc60:304-' + (in304 ? 1 : 0));
      return lo(eax, in304 ? 1 : 0);
    }
    h('bc60:a5');
    return m.u8(u32(o + 0xa5)) === 2 ? 1 : 0;
  });

  // 00722860 (thiscall on a person's base t; a nation n; ret 4): al = 1
  // when the person needs no permit in n: the nation (vf 0x60) has the
  // byte +0xa5 2, or 0075bc60 on n with one of the further nations (vf
  // 0xa8 of them, vf 0xa4(i), those 00787aa0 accepts, +4) or the first
  // one. ecx at E-4 (its low byte then the index); esi, ebx, ebp, edi
  // saved at E-8 .. E-0x14.
  def(0x00722860, 1, 'u32', (R, t, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = u32(n);
    const r0 = R.regs || {};
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'esi');
    let eax = u32(V(R, E - 0xc, { esi: t }, t, 0x60));
    if (eax === 0) { h('2860:no-nation'); return 0; }             // untested
    eax = u32(V(R, E - 0xc, { esi: t }, t, 0x60));
    if (m.u8(u32(eax + 0xa5)) === 2) { h('2860:a5'); return lo(eax, 1); }
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, u32(E - 0x14), 'edi');
    let bl = 0, edi = r0.edi;
    const rg = () => ({ ebx: r0.ebx === undefined || r0.ebx === null ? undefined : lo(r0.ebx, bl), ebp: n, esi: t, edi });
    m.w8(u32(E - 4), 0);
    eax = u32(V(R, E - 0x18, rg(), t, 0xa8));
    if (i8(eax) > 0) {
      for (;;) {
        edi = u32(V(R, E - 0x1c, rg(), t, 0xa4, m.u32(u32(E - 4))));
        if ((u32(C(R, E - 0x18, rg(), 0x00787aa0, edi)) & 0xff) !== 0) {
          eax = u32(C(R, E - 0x1c, rg(), 0x0075bc60, n, m.u32(u32(edi + 4))));
          if ((eax & 0xff) !== 0) { h('2860:second'); return lo(eax, 1); }
        }
        bl = (bl + 1) & 0xff;
        m.w8(u32(E - 4), bl);
        eax = u32(V(R, E - 0x18, rg(), t, 0xa8));
        if (!(i8(bl) < i8(eax))) break;
      }
    }
    eax = u32(V(R, E - 0x18, rg(), t, 0x60));
    return u32(C(R, E - 0x1c, rg(), 0x0075bc60, n, eax));
  });

  // 00723440 (thiscall on a person's base t; a nation n; byte flags a, b;
  // ret 0xc): al = 1 when the person is a foreigner in n: n is none of the
  // person's nations (vf 0x60, and vf 0xa8 / 0xa4 as above; with a, by
  // 0075bb10 instead of ==), and with b in the nation of kind 0x314 also
  // needs a permit (00722860) and has not been (two casts of the person,
  // 00a40114) under contract there since before the year 0x7ce. The index
  // goes in the low byte of the argument n; the two dates at E-0x10 and
  // E-8; ebp, esi, ebx, edi saved at E-0x14 .. E-0x20.
  def(0x00723440, 3, 'u32', (R, t, n, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = u32(n);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0x14), 'ebp');
    saveReg(R, u32(E - 0x18), 'esi');
    m.w32(u32(E - 0x10), 0);
    if (n === 0) { h('3440:none'); return lo(eaxIn(R), 0); }      // untested
    let eax = 0, edi = r0.edi, ebx = r0.ebx, esi = t;
    const rg = () => ({ ebx, ebp: n, esi, edi });
    const v0 = u32(V(R, E - 0x1c, rg(), t, 0x60));
    if ((a & 0xff) !== 0) {
      m.w32(u32(E - 0x20), 0x0072346c);           // (0088f710 copies this return address)
      eax = u32(C(R, E - 0x20, Object.assign(rg(), { eax: v0 }), 0x0075bb10, n, v0));
      if ((eax & 0xff) === 0) { h('3440:home'); return eax; }
    } else if (n === v0) { h('3440:same'); return lo(v0, 0); }    // untested
    else h('3440:exact');                                         // untested
    saveReg(R, u32(E - 0x1c), 'ebx');
    saveReg(R, u32(E - 0x20), 'edi');
    let bl = 0;
    const setbl = () => { if (ebx !== undefined && ebx !== null) ebx = lo(ebx, bl); m.w8(u32(E + 4), bl); };
    setbl();
    m.w32(u32(E - 0x24), 0x0072349d);             // return addresses, as below
    eax = u32(V(R, E - 0x24, rg(), t, 0xa8));
    if (i8(eax) > 0) {
      for (;;) {
        edi = u32(V(R, E - 0x28, rg(), t, 0xa4, m.u32(u32(E + 4))));
        m.w32(u32(E - 0x28), 0x007234b0);
        m.w32(u32(E - 0x24), 0x007234b9);
        eax = u32(C(R, E - 0x24, rg(), 0x00787aa0, edi));
        if ((eax & 0xff) !== 0) {
          if ((a & 0xff) !== 0) {
            m.w32(u32(E - 0x28), 0x007234d0);     // (0088f710 copies this return address)
            eax = u32(C(R, E - 0x28, rg(), 0x0075bb10, n, m.u32(u32(edi + 4))));
            if ((eax & 0xff) === 0) { h('3440:second-home'); return eax; }
          } else if (n === m.u32(u32(edi + 4))) { h('3440:second-same'); return lo(eax, 0); }   // untested
        }
        bl = (bl + 1) & 0xff;
        setbl();
        m.w32(u32(E - 0x24), 0x007234ed);
        eax = u32(V(R, E - 0x24, rg(), t, 0xa8));
        if (!(i8(bl) < i8(eax))) break;
      }
    }
    if ((b & 0xff) === 0) { h('3440:no-b'); return lo(eax, 1); }// untested
    m.w32(u32(E - 0x24), 0x00723505);
    eax = u32(V(R, E - 0x24, rg(), n, 8));
    if (eax !== 0x314) return lo(eax, 1);
    eax = u32(C(R, E - 0x28, rg(), 0x00722860, t, n));
    if ((eax & 0xff) !== 0) { h('3440:no-permit'); return lo(eax, 1); }
    for (const type of [0x00d1f900, 0x00d1f8c4]) {
      eax = u32(C(R, E - 0x38, rg(), 0x00a40114, null, t, 0, 0x00d0b6d4, type, 0));
      ebx = DATE_VT;
      if (eax === 0) { h('3440:no-cast-' + type.toString(16)); continue; }
      eax = u32(V(R, E - 0x24, rg(), vb(m, eax, 4), 0xdc));
      if (type === 0x00d1f900) edi = eax; else esi = eax;
      const con = eax;
      if (con === 0) { h('3440:no-contract'); continue; }         // untested
      m.w32(u32(E - 0x10), DATE_VT);
      C(R, E - 0x34, rg(), 0x009773e0, u32(E - 0x10), 1, 0, 0x7ce, 0);
      eax = u32(C(R, E - 0x28, rg(), 0x004c4610, con, u32(E - 8)));
      eax = u32(C(R, E - 0x28, rg(), 0x00461390, eax, u32(E - 0x10)));
      if ((eax & 0xff) !== 0) { h('3440:since'); return lo(eax, 0); }// untested
      h('3440:after-' + type.toString(16));
    }
    return lo(eax, 1);
  });

  // 00723610 (thiscall on a person's base t; a team x; flags a, b; ret
  // 0xc): al = 1 when the person is a foreigner (00723440) both in x's
  // nation (0074d2f0, when it has one) and in its 0074d310 (when there is
  // one and it is another). ebx, esi, ebp, edi saved at E-4 .. E-0x10.
  def(0x00723610, 3, 'u32', (R, t, x, a, b) => {
    const E = R.sp;
    t = u32(t); x = u32(x); a = u32(a); b = u32(b);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    // the calls' return addresses stay in the frame: 0060a73b later copies
    // the upper bytes of the word at E-0x1c into a table entry
    const ra = (o, v) => R.m.w32(u32(E - o), v);
    if (x === 0) { h('3610:none'); return lo(eaxIn(R), 0); }      // untested
    saveReg(R, u32(E - 0xc), 'ebp');
    let edi = r0.edi;
    const rg = () => ({ ebx: t, ebp: a, esi: x, edi });
    let eax = u32(C(R, E - 0x10, { ebx: t, esi: x }, 0x0074d2f0, x));
    if (eax !== 0) {
      R.m.w32(u32(E - 0x10), b);
      R.m.w32(u32(E - 0x14), a);
      eax = u32(C(R, E - 0x18, rg(), 0x0074d2f0, x));
      ra(0x1c, 0x00723648);
      eax = u32(C(R, E - 0x1c, rg(), 0x00723440, t, eax, a, b));
      if ((eax & 0xff) === 0) { h('3610:home'); return eax; }
    } else h('3610:no-nation');                                   // untested
    saveReg(R, u32(E - 0x10), 'edi');
    ra(0x14, 0x0072365a);
    eax = u32(C(R, E - 0x14, rg(), 0x0074d310, x));
    edi = eax;
    if (edi !== 0) {
      ra(0x14, 0x00723667);
      eax = u32(C(R, E - 0x14, rg(), 0x0074d2f0, x));
      if (edi !== eax) {
        h('3610:other');
        ra(0x20, 0x00723679);
        eax = u32(C(R, E - 0x20, rg(), 0x00723440, t, edi, a, b));
        if ((eax & 0xff) === 0) { h('3610:other-home'); return eax; }     // untested
      }
    } else h('3610:no-d310');                                     // untested
    return lo(eax, 1);
  });

  // 00723690 (thiscall on a person's base t; a club; flags a, b; ret
  // 0xc): 00723610 with the club's first team (byte +0x60, the list +0x58);
  // al = 0 without a club or teams. esi saved at E-4.
  def(0x00723690, 3, 'u32', (R, t, club, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    saveReg(R, u32(E - 4), 'esi');
    if (club === 0) { h('3690:none'); return lo(club, 0); }       // untested
    const cl = m.u8(u32(club + 0x60));
    if (cl === 0) { h('3690:no-teams'); return lo(club, 0); }     // untested
    const x = i8(cl) > 0 ? u32(V(R, E - 0xc, { esi: t }, u32(club + 0x58), 0x24, 0)) : 0;
    return u32(C(R, E - 0x14, { esi: t, eax: x }, 0x00723610, t, x, u32(a), u32(b)));
  });

  // 00760380 (thiscall on a person t (its second base); a team x; ret 4):
  // al = 1 when there is no team or nation (0074d2f0), it is the person's
  // (vf 0x60), the person is no foreigner there (00723440), or the
  // person's vf 0x1c(the nation's 0053e400, 1) is above 0. ebx, esi, edi
  // saved at E-4 .. E-0xc.
  def(0x00760380, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    if (x === 0) { h('0380:none'); return lo(eaxIn(R), 1); }      // untested
    saveReg(R, u32(E - 0xc), 'edi');
    const r0 = R.regs || {};
    let edi = r0.edi;
    const rg = () => ({ ebx: x, esi: t, edi });
    edi = u32(C(R, E - 0x10, rg(), 0x0074d2f0, x));
    if (edi === 0) { h('0380:no-nation'); return 1; }             // untested
    const p = vb(m, t, 4);
    let eax = u32(V(R, E - 0x10, rg(), p, 0x60));
    if (edi === eax) { h('0380:own'); return lo(eax, 1); }        // untested
    eax = u32(C(R, E - 0x1c, rg(), 0x00723440, p, edi, 1, 1));
    if ((eax & 0xff) === 0) { h('0380:home'); return lo(eax, 1); }        // untested
    edi = m.u32(p);
    m.w32(u32(E - 0x10), 1);
    eax = u32(C(R, E - 0x14, rg(), 0x0074d2f0, x));
    eax = u32(C(R, E - 0x14, rg(), 0x0053e400, eax));
    eax = u32(V(R, E - 0x18, rg(), p, 0x1c, eax, 1));
    h('0380:1c-' + (i8(eax) > 0 ? 1 : 0));
    return lo(eax, i8(eax) > 0 ? 1 : 0);
  });

  // the person's contract: vf 0xdc of its base
  const conOf = (R, t, sp, regs) => u32(V(R, sp, regs, vb(R.m, t, 4), 0xdc));

  // 00769560 (a player's vf 0x44): 1 when the contract's byte +0x26 has
  // bit 0 or 3
  def(0x00769560, 0, 'u32', (R, t) => {
    const c = conOf(R, u32(t), R.sp - 4, {});
    if (c === 0) { h('9560:none'); return 0; }
    return (R.m.u8(u32(c + 0x26)) & 9) !== 0 ? 1 : 0;
  });
  // 00769590 (vf 0x48): bit 1 of that byte, when vf 0x68 is 0. esi at E-4
  def(0x00769590, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const eax = u32(V(R, E - 8, { esi: t }, t, 0x68));
    if ((eax & 0xff) !== 0) { h('9590:68'); return lo(eax, 0); }  // untested
    const c = conOf(R, t, E - 8, { esi: t });
    if (c === 0) { h('9590:none'); return 0; }                    // untested
    return (R.m.u8(u32(c + 0x26)) & 2) >> 1;
  });
  // 0076a560 (vf 0x19c): al = the contract's byte +0x24 (0 without one)
  def(0x0076a560, 0, 'u32', (R, t) => {
    const c = conOf(R, u32(t), R.sp - 4, {});
    if (c === 0) { h('a560:none'); return 0; }                    // untested
    return lo(c, R.m.u8(u32(c + 0x24)));
  });

  // 0078eaa0 (a contract's vf 0x28; a kind byte; ret 4): how far the kind
  // is from the contract's own (byte +0x25), kinds 8, 0, 7 counted as 9,
  // 10, 11: the difference of the two dwords (al counts)
  const rank = k => (k === 8 ? 9 : k === 0 ? 0xa : k === 7 ? 0xb : k);
  def(0x0078eaa0, 1, 'u32', (R, t, k) => {
    const own = R.m.u8(u32(u32(t) + 0x25));
    return u32(lo(eaxIn(R), rank(k & 0xff)) - lo(u32(t), rank(own)));
  });

  // 0075f390 (a person's vf 0x160): the signed byte +0xc of [t-0x38], or 0
  def(0x0075f390, 0, 'u32', (R, t) => {
    const o = R.m.u32(u32(u32(t) - 0x38));
    if (o === 0) { h('f390:none'); return 0; }                    // untested
    return u32(i8(R.m.u8(u32(o + 0xc))));
  });

  // 0076dc50 (the base's vf 0x160): this adjusted, then 0075f390
  def(0x0076dc50, 0, 'u32', (R, t) =>
    R.call(0x0075f390, u32(u32(t) - R.m.u32(u32(u32(t) - 4)) + 0xcc)));

  // 006844a0 (thiscall on a contract c; a club; the score's address p;
  // flags, 0 taken as 0x100; ret 0xc): the score lowered by how well the
  // person would settle in the club's country: the person's vf 0x1c for the
  // nation's first language (byte +0x9c, list +0x94), raised by vf 0x160
  // and the age (flag 0x100) or by the score; lowered for a person bought
  // back recently (vf 0x98, vf 0x1cc); at least 3 / 4 / 5 for a young
  // capped player; then the score is the smaller of a percentage and a
  // cut by this 0 .. 9 and the kind of the person's nation's +0x8c. The
  // frame: esi, edi, ebx, ebp at E-0xc .. E-0x18, a double at E-8; the
  // argument slots E+4, E+0xc are scratch.
  // [settling]: [percent, cut] for the nation group 0xe and the others
  const CUT = [
    [[0x2d, 0x37], [0x36, 0x2e]], [[0x36, 0x2e], [0x3f, 0x25]], [[0x3f, 0x25], [0x47, 0x1d]],
    [[0x47, 0x1d], [0x4e, 0x16]], [[0x4e, 0x16], [0x54, 0x10]], [[0x54, 0x10], [0x59, 0xb]],
    [[0x59, 0xb], [0x5d, 7]], [[0x5d, 7], [0x60, 4]], [[0x60, 4], [0x62, 2]], [[0x62, 2], [0x63, 1]],
  ];
  def(0x006844a0, 3, 'u32', (R, c, club, p, flags) => {
    const m = R.m, E = R.sp;
    c = u32(c); club = u32(club); p = u32(p);
    const r0 = R.regs || {};
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const fl = u32(flags) || 0x100;
    let ebx = r0.ebx, ebp = r0.ebp, edi = fl;
    const rg = () => ({ ebx, ebp, esi: c, edi });
    const cb = vb(m, c, 4);
    let top = u32(E - 0x10);
    const bv = (slot, ...a) => u32(V(R, top - 4 - 4 * a.length, rg(), cb, slot, ...a));
    const na = m.u32(u32(club + 0x9c));
    const lang = m.u8(u32(na + 0x9c)) !== 0 ? u32(V(R, E - 0x18, rg(), u32(na + 0x94), 0x24, 0)) : 0;
    if (lang === 0) h('44a0:no-lang');                            // untested
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'ebp');
    top = u32(E - 0x18);
    let bl = bv(0x1c, lang, 1) & 0xff;
    const setbl = v => { bl = v & 0xff; if (ebx !== undefined && ebx !== null) ebx = lo(ebx, bl); };
    setbl(bl);
    edi = p;
    // _ftol's return address and the ebp it saves (a byte of a later message)
    const ftolA = (ra, x) => { m.w32(u32(top - 4), ra); if (ebp !== undefined && ebp !== null) m.w32(u32(top - 8), ebp); return ftol(x); };
    if (fl & 0x100) {
      ebp = cb;
      const a = div(i8(bv(0x160)), 2);
      m.w8(u32(E + 0xc), 5 - a);
      const age = bv(0x28, 0) & 0xff;
      const cl = i8(m.u8(u32(E + 0xc)) + age);
      m.w32(u32(E + 0xc), cl);
      const x = f64(m, 0x00bfdcf8) - cl * f64(m, 0x00bfdd00);
      w64(m, u32(E - 8), x);
      if (!(i8(bl) > x)) { h('44a0:age'); setbl(ftolA(0x0068457a, x)); }
      else h('44a0:known');
    } else {
      const x = (m.u32(p) | 0) * f64(m, 0x00bf8d38) - f64(m, 0x00bfdcf0);
      m.w32(u32(E + 0xc), i8(bl));
      if (i8(bl) < x) { h('44a0:by-score'); setbl(ftolA(0x006845ba, x < f64(m, 0x00adb7d8) ? x : f64(m, 0x00adb7d8))); }
      else h('44a0:known-2');
    }
    if (i8(bl) < 0xa && bv(0x98) === club) {
      const days = bv(0x1cc, 1) | 0;
      if (days < 0x190) {
        const x = (0xb - div(days, 0x28)) | 0;
        const al = i8(i8(bl) > x ? bl : x);
        h('44a0:back');
        setbl(al < 0 ? 0 : al > 0xa ? 0xa : al);
      } else h('44a0:back-long');
    }
    // (the return address of the call at 00684659 is a byte of a later record: 0074b440's
    // object +0x1d, which nobody sets)
    const age68 = () => { m.w32(u32(top - 8), 0x0068465c); return i8(bv(0x28, 0)); };
    if ((bv(0x68) & 0xff) !== 0 && age68() < 0x1d) {
      const n = bv(0x60);
      m.w16(u32(E + 0xc), m.u16(u32(n + 0xbc)));
      ebp = cb;
      const a = bv(0x68) & 0xff;
      m.w32(u32(E + 4), a);
      const b = bv(0x68) & 0xff;
      if (Math.imul(a, b) + i16(m.u16(u32(E + 0xc))) > 0x1388) {
        let least;
        if ((bv(0x68) & 0xff) > 0xa && i8(bv(0x28, 0)) < 0x1a) least = 5;
        else least = (bv(0x68) & 0xff) > 5 ? 4 : 3;
        h('44a0:capped-' + least);
        if (i8(bl) <= least) setbl(least);
      }
    }
    ebx = r0.ebx; ebp = r0.ebp;
    const s = i8(bl);
    if (s < 0 || s > 9) { h('44a0:full'); return u32(s); }
    top = u32(E - 0x10);
    const n = bv(0x60);
    const kind = u32(V(R, top - 4, rg(), m.u32(u32(n + 0x8c)), 8));
    const [pc, cut] = CUT[s][kind === 0xe ? 0 : 1];
    h('44a0:' + s + (kind === 0xe ? 'e' : ''));
    const v = m.u32(p) | 0;
    const eax = Math.min(div(Math.imul(v, pc), 100), (v - cut) | 0);
    m.w32(p, eax);
    return u32(eax);
  });

  // ---- 0068b4b0 ------------------------------------------------------------

  // The contract flags word +0x28 / +0x2c: true when nothing is set in it
  // or when one of the bits 4 (low) and 2, 8, 17 (high) is.
  const free28 = (m, o) => {
    const a = m.u32(u32(o + 0x28)), b = m.u32(u32(o + 0x2c));
    if ((a | b) === 0) return true;
    return ((a & 0x10) | (b & 0x20104)) !== 0;
  };

  // 0068b4b0 (thiscall on a player's contract object c; a club; keep, a
  // flag byte; a kind byte; two addresses for flag words or 0; ret 0x14):
  // the score of the club for the person (0x2710 is neutral), or -10001,
  // -10002, -20000, -20001, -20003 when it cannot be. SEH (handler
  // 00a6b320) at E-0xc .. E-4; ebx, ebp, esi, edi saved at E-0xa4 ..
  // E-0xb0 (= S). Locals (S + n):
  //   10 the score, 14 .. 17 bytes (16 age, 17 the vf 0x44), 18, 1c, 2c
  //   scratch integers (18 first the contract's 007ce5c0; 2c first the
  //   club's 00753030), 20 the current contract (the base's vf 0xe4),
  //   24 days left (vf 0x1cc, capped by age), 2a / 3f the two nations'
  //   level bytes, 2b a flag, 30 the current club, 37 young, 38 / 40 the
  //   club's / current club's reputation, 3d, 3e how good a fit, 44 days,
  //   48 / 5c the managers of the club's / current club's team, 4c / 60
  //   those teams, 50 a word, 54 the fit as a factor (double), 64 / 70 the
  //   teams' 0074faf0, 68 the team under contract, 6c the age, 74 / 80 the
  //   clubs' nations, 78, 7c the current club's 00753030, 84 days since,
  //   88, 8c / 94 doubles, 9c a date.
  def(0x0068b4b0, 5, 'u32', (R, c, club, keep, kind, out1, out2) => {
    const m = R.m, E = R.sp, S = u32(E - 0xb0);
    c = u32(c); club = u32(club);
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a6b320);
    const teb = m.segments.some(g => g.base === TEB);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    try {
      saveReg(R, u32(E - 0xa4), 'ebx');
      saveReg(R, u32(E - 0xa8), 'ebp');
      saveReg(R, u32(E - 0xac), 'esi');
      saveReg(R, S, 'edi');
      let ebx = (R.regs || {}).ebx, ebp = 0, esi = c, edi = club, eax = 0;
      const rg = () => ({ eax, ebx, ebp, esi, edi });
      const A = (addr, ecx, ...a) => (eax = u32(C(R, S - 4 - 4 * a.length, rg(), addr, ecx, ...a)));
      const X = (obj, slot, ...a) => (eax = u32(V(R, S - 4 - 4 * a.length, rg(), obj, slot, ...a)));
      const cb = vb(m, c, 4);                    // the person's base
      const cv = (slot, ...a) => X(c, slot, ...a);
      const bv = (slot, ...a) => X(cb, slot, ...a);
      const d = n => m.u32(u32(S + n)) | 0;      // a dword local, signed
      const p = n => m.u32(u32(S + n));          // the same as an address
      const wd = (n, v) => m.w32(u32(S + n), v);
      const w = n => i16(m.u16(u32(S + n)));
      const b = n => i8(m.u8(u32(S + n)));
      const wb = (n, v) => m.w8(u32(S + n), v);
      const K = a => f64(m, a);
      const fit = () => f64(m, S + 0x54);
      const add = v => wd(0x10, u32(d(0x10) + (v | 0)));
      const setbl = v => { const x = v & 0xff; ebx = lo(u32(ebx || 0), x); return i8(x); };
      const bl = () => i8(ebx);
      const keeps = () => m.u8(u32(S + 0xb8)) !== 0;
      const or1 = v => { const o = p(0xc0); if (o !== 0) { h('or1:' + v.toString(16)); m.w32(o, m.u32(o) | v); } };  // untested (both words 0 in the recorded calls)
      const or2 = v => { const o = p(0xc4); if (o !== 0) { h('or2:' + v.toString(16)); m.w32(o, m.u32(o) | v); } };  // untested
      // an integer stored at a scratch slot and its double
      const st = (n, v) => { wd(n, u32(v)); return v | 0; };
      const vf8is = (o, k) => X(o, 8) === k;
      const foreign = o => (A(0x00723690, cb, o, 1, 1) & 0xff) !== 0;
      // "loan" kind (vf 0x20) 7 of the current contract, at a club with a
      // nation, for a person of ability below 0xea6 and under 25 who is no
      // foreigner there
      const homeLoan = () => {
        const cc = p(0x20);
        if (cc === 0 || i8(X(cc, 0x20)) !== 7) return false;
        ebx = club;
        if (m.u32(u32(club + 0x9c)) === 0) { h('loan:no-nation'); return false; }   // untested
        if (i16(cv(0xc)) >= 0xea6 || b(0x16) >= 0x19) return false;
        const f = foreign(club);
        h('loan:' + (f ? 'foreign' : 'home'));
        return !f;
      };

      for (const n of [0x80, 0x60, 0x64, 0x70, 0x88, 0x20, 0x7c, 0x48, 0x5c]) wd(n, 0);
      wb(0x3f, 0); wb(0x2a, 0);
      if (club !== 0) wd(0x38, A(0x00754570, club));
      else wd(0x38, 0);                                       // untested
      wd(0x40, 0); wb(0x2b, 0);
      if (p(0xc0) !== 0) { h('b537'); m.w32(p(0xc0), 0); }    // untested
      if (p(0xc4) !== 0) { h('b544'); m.w32(p(0xc4), 0); }    // untested
      wd(0x74, m.u32(u32(club + 0x9c)));
      wb(0x17, 0); wb(0x37, 0);
      wd(0x84, 0); wd(0x78, 0);
      eax = lo(eax, m.u8(u32(club + 0x60)));
      if (i8(eax) > 0) wd(0x4c, X(u32(club + 0x58), 0x24, 0));
      else { h('b57c'); wd(0x4c, 0); }                        // untested
      wd(0x18, A(0x007ce5c0, cb));
      if (eax !== 0) X(eax, 0x60);
      edi = A(0x00723c90, cb);
      wd(0x68, edi);

      // the reputation, by the nation's level byte +0xa7 (at least 5)
      const rep = (x, na) => {
        const cl = i8(m.u8(u32(na + 0xa7)));
        const k = cl < 5 ? 5 : cl;
        if (cl >= 5) h('rep:level');
        const q = u32(Math.floor(x / 40));                    // the high half stays in edx
        const y = u32(Math.imul(div(x, 40), lo16(q, k)));
        wd(0x50, y);
        return u32(y + div(x, 2));
      };
      let cur = 0;                                            // the current club
      if (edi !== 0) {
        cur = A(0x0074d2e0, edi);
        ebx = cur;
        wd(0x30, cur);
        if (cur !== 0) {
          wd(0x40, A(0x00754570, cur));
          const na = m.u32(u32(cur + 0x9c));
          if (na !== 0) wd(0x40, rep(i16(eax), na));
          else h('b5df');                                     // untested
        } else h('b5ca');                                     // untested
      } else { h('b694'); ebx = 0; wd(0x30, 0); }
      {
        const na = m.u32(u32(club + 0x9c));
        if (na !== 0) wd(0x38, rep(w(0x38), na));
        else h('b633');                                       // untested
      }
      if (cur !== 0) {
        if (i8(m.u8(u32(cur + 0x60))) > 0) wd(0x60, X(u32(cur + 0x58), 0x24, 0));
        else { h('b69c'); wd(0x60, 0); }                      // untested
        wd(0x80, m.u32(u32(cur + 0x9c)));
      }
      if (edi !== 0) wd(0x20, bv(0xe4, edi));
      wd(0x2c, A(0x00753030, club));
      if (cur !== 0) wd(0x7c, A(0x00753030, cur));
      const mgr = t => m.u32(u32(t + 0x34)) || m.u32(u32(t + 0x30));
      if (p(0x4c) !== 0) {
        wd(0x48, mgr(p(0x4c)));
        wd(0x64, A(0x0074faf0, p(0x4c)));
      }
      if (p(0x60) !== 0) {
        wd(0x5c, mgr(p(0x60)));
        wd(0x70, A(0x0074faf0, p(0x60)));
      }
      if (p(0x74) !== 0) wb(0x3f, m.u8(u32(p(0x74) + 0xa4)));
      if (p(0x80) !== 0) wb(0x2a, m.u8(u32(p(0x80) + 0xa4)));
      else if (bv(0x60) !== 0) {
        // no current club: the level of the person's nation, 1 for a
        // proven player or a strong nation
        const lv = setbl(m.u8(u32(bv(0x60) + 0xa4)));
        wb(0x2a, lv);
        if (((bv(0x68) & 0xff) !== 0 || i16(cv(0xc)) >= 0x1388) && lv !== 1) {
          let up = i16(m.u16(u32(bv(0x60) + 0xbc))) >= 0x1d4c;
          if (up) h('b7ce');
          if (!up) {
            up = (bv(0x68) & 0xff) > 0x14 && i16(cv(4)) > 0x64 && i16(cv(8)) > 0x78;
            if (up) h('b7fd');
          }
          if (!up) { up = i8(m.u8(u32(bv(0x60) + 0xa7))) >= 0xa; if (up) h('b810'); }// untested
          if (up) wb(0x2a, 1);
        }
      }

      // 0068b81e: the ages and the cases that cannot be
      A(0x00722050, cb);
      m.w16(u32(S + 0x50), i8(X(vb(m, eax, 4), 0x20)));
      wb(0x16, bv(0x28, 0));
      const age = b(0x16);
      if (age < 0x18 && i16(cv(0xc)) < 0xcb2) { h('b86c'); wb(0x37, 1); }
      if ((m.u8(u32(cb + 0x10)) & 1) !== 0) { h('b87e'); return 0xffffd8ef; }
      if ((bv(0x154) & 0xff) !== 0) { h('b8a0'); return 0xffffd8ee; }     // untested
      if (p(0x60) !== 0 && (A(0x0074ecc0, p(0x4c), p(0x60)) & 0xff) !== 0) { h('b8c0'); wb(0x2b, 1); }
      if ((cv(0x44) & 0xff) !== 0) {
        h('b8d0');
        wb(0x17, 1);
        if (club === p(0x30)) { h('b8e2'); return 0xffffb1e0; }             // untested
      } else if (m.u8(u32(S + 0xbc)) === 7) { h('b8f6'); return 0xffffb1df; } // untested
      const listed = m.u8(u32(S + 0x17)) !== 0;               // (the byte 17)
      const young = m.u8(u32(S + 0x37)) !== 0;                // (the byte 37)

      // 0068b900: the fit (bl), then as a byte at 3e and a factor at 54
      ebx = cur; edi = cb; ebp = cb;
      wd(0x6c, u32(div(i8(bv(0x1ac, cur)), 10)));
      edi = u32(i8(bv(0x1b0, cur)));
      ebx = u32(div(edi, 10));
      setbl(bl() - d(0x6c));
      setbl(bl() + bv(0x16c));
      if (young && listed) { h('b988'); setbl(bl() - 5); }
      if (bl() < 1) { h('b990'); setbl(1); }                  // untested
      wd(0x44, 0);
      edi = bv(0x1cc, 1);
      const cc = p(0x20);                                     // the current contract
      ebp = cc;
      wd(0x24, edi);
      if (cc !== 0) {
        A(0x00547b90, cc, u32(S + 0x9c));
        m.w32(u32(E - 4), 0);
        A(0x00975770, eax, DATE);
        wd(0x84, eax);
        A(0x004c4610, cc, u32(S + 0x9c));
        m.w32(u32(E - 4), 1);
        A(0x00975770, DATE, eax);
        wd(0x44, eax);
        m.w32(u32(E - 4), 0xffffffff);
        wd(0x9c, DATE_VT);
        const n = eax | 0;
        if (n > 0x5dc) { h('ba35'); wd(0x44, 0x5dc); }
        else if (n < 0) { h('ba43'); wd(0x44, 0); setbl(bl() + 2); }        // untested
        else if (n < 0x5a) { h('ba55'); setbl(bl() + 2); }
        else if (n < 0xb4) { h('ba61'); setbl(bl() + 1); }
      } else setbl(bl() + 2);
      wd(0x6c, u32(age));
      if (age >= 0xb && age <= 0x15) {
        // the days left count at most this much up to 18, at 19, 20, 21
        const cap = age <= 0x12 ? 0x15e : age === 0x13 ? 0x2bc : age === 0x14 ? 0x41a : 0x578;
        if ((edi | 0) >= cap) { h('bacap-' + cap.toString(16)); edi = cap; wd(0x24, edi); }
      }
      ebp = cur;
      wb(0x3d, 0);
      let half = false;
      if ((edi | 0) > 0x5dc && cur !== 0 && p(0x48) !== 0) {
        if (listed) half = true;
        else {
          edi = lo16(edi, A(0x00754570, cur));
          let good = i16(A(0x00754570, club)) > i16(edi);
          if (!good) {
            edi = club;
            const a = st(0x1c, i16(A(0x00754570, club)));
            good = st(0x1c, i16(m.u16(u32(c + 0x12)))) * K(0x00afbe08) < a;
            h('bb29-' + (good ? 1 : 0));
          }
          if (good) {
            const lv = i16(m.u16(u32(p(0x48) + 0x60)));
            edi = lo16(edi, lv);
            const x = st(0x1c, bl());
            wb(0x3d, 1);
            w64(m, S + 0x94, x);
            const r = st(0x1c, i16(A(0x00754570, club)));
            wd(0x1c, u32(lv));
            setbl(ftol(f64(m, S + 0x94) / (r * K(0x00bfde40) + lv * K(0x00beda40) + K(0x00ab62b8))));
          }
        }
      } else half = listed;
      edi = club;
      if (!half && keeps() && p(0x20) !== 0) {
        half = i8(X(p(0x20), 0x20)) > 3;
        h('bbc3-' + (half ? 1 : 0));
      }
      if (half) setbl(div(bl(), 2));
      {
        let f;
        if (bl() <= 1 || bl() < 6) {
          wb(0x3e, bl() <= 1 ? 1 : bl());
          f = K(0x00ab62b8) - st(0x1c, 6 - b(0x3e)) * K(0x00adb640);
        } else {
          wb(0x3e, bl());
          if (bl() > 0xe) f = st(0x1c, bl() - 0xe) * K(0x00adb5f0) + K(0x00ab62b8);
          else f = K(0x00ab62b8);
        }
        w64(m, S + 0x54, f);
      }
      wd(0x10, 0x2710);

      // 0068bc62: with keep, the squad's need of the person (006861d0)
      if (keeps() && p(0x68) !== 0) {
        h('bc6e');
        for (let i = 1; i <= 9; i++) m.w32(u32(S - 4 * i), 0);
        eax = u32(C(R, S - 0x2c, rg(), 0x00756af0, cur, 1));
        eax = u32(C(R, S - 0x38, rg(), 0x006861d0, c, 0, 0x5c82, p(0x68), eax, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        edi = eax;
        let f = st(0x1c, edi) * K(0x00bfde38);
        w64(m, S + 0x8c, f);
        if (f < K(0x00ab6c28)) { h('bcc4'); f = K(0x00ab6c28); w64(m, S + 0x8c, f); }
        else if (f > K(0x00ab62b8)) { h('bce0'); f = K(0x00ab62b8); w64(m, S + 0x8c, f); }
        const t = p(0x4c);
        const g = K(0x00ab5ec8) > f64(m, t + 0x28) ? K(0x00ab5ec8) : f64(m, t + 0x28);
        w64(m, S + 0x94, g);
        A(0x00678810, t, p(0xbc), 0);
        edi = u32(edi - ftol(st(0x1c, eax) / f64(m, S + 0x94)));
        wd(0x1c, edi);
        if ((edi | 0) > 0) {
          eax = ftol(d(0x1c) * f64(m, S + 0x8c) * K(0x00adb608));
          ebx = u32(0x2710 - eax);
          wd(0x10, ebx);
        } else { h('bd63'); ebx = p(0x10); }
        const score = v => { ebx = u32(ebx + v); wd(0x10, ebx); };
        edi = club;
        const ab = i16(m.u16(u32(c + 0x12)));
        if (ab > i16(A(0x00754570, club))) {                  // untested
          h('bd7b');                                          // untested
          score(3 * (i16(A(0x00754570, club)) - ab));
        }
        if (cur !== 0 && m.u32(u32(club + 0x9c)) !== 0 && X(club, 0x34) !== 0 && X(cur, 0x34) !== 0 &&
            m.u32(u32(cur + 0x9c)) !== 0 &&
            (vf8is(m.u32(u32(cur + 0x9c)), 0x308) || vf8is(m.u32(u32(cur + 0x9c)), 0x322))) {
          // both clubs have a division and the current one is in one of
          // two nations: by the divisions' and clubs' reputations
          if (!vf8is(m.u32(u32(club + 0x9c)), 0x308)) { h('bea6'); score(0x9c4); }
          else {
            wd(0x1c, X(cur, 0x34));
            X(club, 0x34);
            if (eax === p(0x1c) && age < 0x15) { h('be32'); score(-0x9c4); }
            else {
              X(club, 0x34);
              edi = lo16(edi, m.u16(u32(eax + 0x60)));
              X(cur, 0x34);
              if (i16(edi) < i16(m.u16(u32(eax + 0x60)))) { h('be58'); score(0x1388); }   // untested
              else {
                edi = lo16(edi, A(0x00754570, cur));
                if (i16(A(0x00754570, club)) < i16(edi)) { h('be79'); score(0x9c4); }
                else {
                  edi = u32(i16(A(0x00754570, club)) + 0x2ee);
                  if ((edi | 0) < i16(A(0x00754570, cur))) { h('be9e'); score(0x4e2); }   // untested
                  else h('be9c');
                }
              }
            }
          }
        }
        edi = club;
      }

      // 0068beb7: the nations' levels, or the clubs' bytes when they are equal
      {
        const l0 = b(0x2a), l1 = b(0x3f);
        if (l0 !== l1) {
          const x = l0 - l1;
          h('bed7:' + x);
          if (x === 2) { add(0x2710); or1(1); }
          else if (x === 1) add(0x1d4c);
          else if (x === -1) add(-0x2ee0);
          else if (x === -2) { add(-0x3a98); or2(1); }        // untested
        } else if (cur !== 0) {
          if (l0 > 1 && m.u32(u32(m.u32(u32(club + 0x9c)) + 0x88)) !== m.u32(u32(m.u32(u32(cur + 0x9c)) + 0x88))) {
            h('bf68');                                        // untested
            add(-0x1f40);
          }
          if (club !== cur && !keeps()) {
            setbl(A(0x00754400, club) + 2);
            const y = i8(A(0x00754400, cur) + 2);
            add(Math.imul(i8(bl() - y), 0x3e8));
            const e1 = (bl() - 2) | 0, e2 = (y - 2) | 0;
            let o = 0;
            if (e1 === -2 && e2 > 0) { h('bfd0'); o = p(0xc4); }            // untested
            else if (e2 === -2 && e1 > 0) { h('c00a'); o = p(0xc0); }       // untested
            if (o !== 0) {                                    // untested
              const x1 = st(0x1c, w(0x38)), x2 = st(0x1c, w(0x40));
              if (x1 > K(0x00ae87d8) * x2 && x1 < K(0x00ae8850) * x2) { h('c059'); m.w32(o, m.u32(o) | 2); }// untested
            }
          }
        }
      }

      // 0068c062: the person's likes and dislikes (percentages) of the
      // clubs and theirs of the person
      const pct = (v, k1, k2) => (eax = ftol(st(0x18, v) * K(k1) * K(k2)));
      if (cur !== 0) {
        if (cur !== club) {
          edi = p(0x18);
          setbl(A(0x00752d70, cur, edi));
          if (bl() !== 0) {
            h('c084');
            add(pct(bl(), 0x00bea778, 0x00bede40));
            if (bl() > 0x3c) or2(4);
          }
          setbl(A(0x00752dd0, cur, edi));
          if (bl() !== 0) {
            h('c0cb');
            add(pct(bl(), 0x00bfde30, 0x00bede38));
            if (bl() > 0x3c) or1(4);
          }
          setbl(bv(0x1b0, cur));
          if (bl() !== 0) {
            edi = pct(bl(), 0x00bfde28, 0x00bede38);
            if (listed || m.u8(u32(S + 0x3d)) !== 0) { h('c1cd'); edi = u32(div(edi, 3)); }
            else if (keeps()) {
              const o = p(0x20);
              if ((cv(0x48) & 0xff) !== 0 && (o === 0 || free28(m, o))) {
                h('c18c');
                if (o !== 0) edi = u32(div(edi, div(0x2710 - i16(m.u16(u32(c + 0x10))), 200) + 3));
              } else if (o !== 0 && i8(X(o, 0x20)) > 3) { h('c1c4'); edi = u32(div(edi, 2)); }
            }
            add(-(edi | 0));
            if (bl() > 0x3c) or2(8);
          }
          setbl(bv(0x1ac, cur));
          if (bl() !== 0) {
            h('c219');
            add(pct(bl(), 0x00bfde28, 0x00bede38));
            if (bl() > 0x3c) or1(8);
          }
        } else if (age > 0x18 || !keeps()) {
          h('c277');
          edi = p(0x18);
          setbl(A(0x00752d70, club, edi));
          if (bl() !== 0) { h('c28e'); add(pct(bl(), 0x00bfde30, 0x00bede38)); if (bl() > 0x3c) or1(0x40000); }   // untested
          setbl(A(0x00752dd0, club, edi));
          if (bl() !== 0) { h('c2dd'); add(pct(bl(), 0x00bfde30, 0x00bede40)); if (bl() > 0x3c) or2(0x400000); }  // untested
          edi = club;
          setbl(bv(0x1b0, club));
          if (bl() !== 0) { h('c33b'); add(pct(bl(), 0x00bfde28, 0x00bede38)); if (bl() > 0x3c) or1(0x20000); }   // untested
          setbl(bv(0x1ac, club));
          if (bl() !== 0) { h('c392'); add(pct(bl(), 0x00bfde28, 0x00bede40)); if (bl() > 0x3c) or2(0x200000); }  // untested
        } else h('c26f');                                     // untested
        edi = club;
      }
      if (club !== cur) {
        setbl(bv(0x1b0, club));
        if (bl() !== 0) { h('c3fc'); add(pct(bl(), 0x00bfde28, 0x00bede38)); if (bl() > 0x3c) or1(0x8000); }
        setbl(bv(0x1ac, club));
        if (bl() !== 0) { h('c453'); add(pct(bl(), 0x00bfde28, 0x00bede40)); if (bl() > 0x3c) or2(0x40000); }
      }

      // the vf 0x68 byte (caps) by the nation's level +0xa7, for a player
      // under 34 with a nation (0068c5a5, 0068c6f2); 16 bits count
      const capped = () => {
        const lv = i8(m.u8(u32(bv(0x60) + 0xa7)));
        return i16(Math.imul(bv(0x68) & 0xff, lv));
      };
      // the byte +0x60 of a nation's group (the team's +0x88), 100 times,
      // cut by the kind asked for (4: half, 5: a third, 6: a quarter)
      const byKind = (x, k) => (k === 4 ? div(x, 2) : k === 5 ? div(x, 3) : k === 6 ? div(x, 4) : x);
      if (cur === 0) {
        // 0068c497: without a current club, the wage the person could ask
        // for (reputation points), against the club's
        const year = () => m.u16(u32(bv(0xa0) + 6));
        const now = () => m.u16(DATE + 6);
        if (year() + 0xa <= now() || year() >= now()) { h('c626'); edi = 0x69; }
        else {
          edi = A(0x00975770, DATE, bv(0xa0));
          if (i16(edi) > 0xc8) { h('c50e'); edi = 0xc8; }
        }
        {
          const x = st(0x18, 0xa - i8(bv(0x170))) * K(0x00adb640) + K(0x00ab62b8);
          eax = ftol(st(0x18, i16(edi)) * x);
        }
        ebx = u32(Math.imul(i16(eax), 0x32));
        wd(0x74, eax);
        edi = u32(Math.imul(i16(cv(4)), 0x32));
        edi = u32(edi + i16(cv(0x14)));
        edi = u32(edi + i16(cv(0xc)));
        edi = u32(div(edi, 3));
        if (i16(cv(4)) > 0x64 && i16(edi) < 0xea6) {
          if (bv(0x60) !== 0 && i8(bv(0x28, 0)) < 0x22) {
            const lv = m.u8(u32(bv(0x60) + 0xa7));
            wb(0x3d, lv);
            const x = i16(Math.imul(bv(0x68) & 0xff, i8(lv)));
            if (x > 0x1f4) h('c619');                         // untested
            else if (x < 0) h('c635');                        // untested
            else h('c630');
            edi = u32((x > 0x1f4 ? 0x1f4 : x < 0 ? 0 : x) + 0xea6);
          } else { h('c63f'); edi = 0xea6; }                  // untested
          edi = u32(edi + Math.imul(cv(4) - 0x64, 10));
        }
        ebp = u32(w(0x38) - Math.imul(b(0x3e), 0x32) - i16(edi));
        if ((ebp | 0) < -500 && (ebx | 0) > 0x1f4) {
          h('c678');
          ebx = ftol(st(0x18, ebx - 0x1f4) * K(0x00ab6eb0) + K(0x00adb6e8));
        }
        if (w(0x74) > 0x78 && (ebx | 0) > 0) or1(0x10);
        ebp = u32(d(0x10) + ebx + Math.imul(ebp, 3));
        wd(0x10, ebp);
        if (foreign(club) && w(0x38) < 0x1c52) {
          edi = 0;
          if ((bv(0x68) & 0xff) !== 0 && i8(bv(0x28, 0)) < 0x22 && i16(cv(4)) > 0x64) { h('c72c'); edi = u32(capped()); }
          if (i16(cv(4)) > 0x64) edi = u32(edi + Math.imul(cv(4) - 0x64, 10));
          const r = w(0x38), x = i16(edi);
          if (r < x + 0xabe) { h('c78e'); return 0xffffb1dd; }
          if (r < x + 0xea6) { h('c7a2'); add(-0x2710); }
        }
        const g = m.u32(u32(p(0x4c) + 0x88));
        if (g !== 0) {
          const k = b(0xbc);
          let x = i16(Math.imul(i8(m.u8(u32(g + 0x60))), 0x64));
          h('c7b8:' + (k >= 4 && k <= 6 ? k : 'other'));      // (4, 6: untested)
          if (k < 4 || k > 6) {
            const o = p(0xc0);
            if (o !== 0 && age >= 0x17 && !vf8is(g, 0x13db96)) or1(0x200);   // untested
          }
          x = byKind(x, k);
          edi = u32(x);
          add(i16(x));
        }
        const team = p(0x64);
        if (team !== 0) {
          h('c839');
          setbl(m.u8(u32(team + 0x2c)));
          ebp = cb;
          const y1 = i8(bv(0x174)), y2 = i8(bv(0x164));
          edi = u32(0x28 - y1 - y2);
          edi = u32(Math.imul(Math.imul(edi, div(bl(), 2)), 0x19));
          add(i16(edi));
        }
        const own = m.u32(u32(vb(m, c, 8) + 0x1c));
        if (own !== 0 && team === own) {                      // untested
          h('c8ae');                                          // untested
          let x = 0x14 - i8(bv(0x164));
          if (age > 0x1c) x += div(Math.imul(d(0x6c) - 0x1c, d(0x6c) - 0x1c), 2);
          x = i16(Math.imul(x, 0xc8));
          if (x > 0x7d0) or1(0x80000);
          add(x);
        }
      } else {
        // 0068c911: happiness at the current club (the contract's byte +0x30)
        if (cc !== 0) {
          const mood = i8(m.u8(u32(cc + 0x30)));
          setbl(mood);
          if (mood > i8(0x32 - bv(0x16c))) {
            h('c942');
            eax = ftol(fit() * K(club !== cur ? 0x00bfde20 : 0x00bfde18));
            ebx = cc;
            wd(0x18, u32(mood - 0x32));
            wd(0x1c, eax);
            edi = ftol(d(0x18) * f32(m, 0x00bfd98c) * d(0x1c));
            wd(0x1c, edi);
            let done = false;
            if (keeps()) {
              if ((cv(0x48) & 0xff) !== 0 && free28(m, cc)) { h('c9b8'); edi = u32(div(edi, 3)); done = true; }
              else if (i8(X(cc, 0x20)) > 3) { h('c9d3'); edi = u32(div(edi, 2)); done = true; }
            }
            if (!done) {
              if (d(0x24) < 0xb4 && (listed || i8(X(cc, 0x20)) === 7)) { h('c9f9'); edi = ftol(d(0x1c) * K(0x00ab5ec8)); }   // untested
              else if (young && listed) { h('ca15'); edi = ftol(d(0x1c) * K(0x00beda10)); }
            }
            if ((edi | 0) > 0) edi = u32(div(edi, 3));
            else h('ca28');
            add(club !== cur ? -(edi | 0) : edi | 0);
            edi = club;
          } else if (i8(m.u8(u32(cc + 0x30))) < i8(-i8(bv(0x16c)))) {     // untested
            h('ca86');                                        // untested
            wd(0x18, ftol(fit() * K(0x00bfde20)));
            wd(0x1c, u32(Math.abs(i8(m.u8(u32(cc + 0x30))))));
            const x = ftol(d(0x1c) * f32(m, 0x00bfd98c) * d(0x18)) | 0;
            add(club !== cur ? x : -x);
          }
        }
        // 0068cacf: how long the contract still runs / has run
        if (!keeps() && cc !== 0 && club !== cur) {
          const left = d(0x24), run = d(0x44);
          if (left < 0x190) {
            h('caff');
            edi = u32(0x4e20 - div(Math.imul(left, left), 8));
            if (left < 0xb4) or2(0x20);
          } else if (run < 0x190) { h('cb3c'); edi = u32(0x1388 - div(Math.imul(run, run), 32)); }
          else { h('cb53'); edi = p(0x78); }
          edi = u32(div(Math.imul(div(i8(bv(0x16c)), 2) + 0xa, edi), 0x14));
          wd(0x78, edi);
          if (d(0x6c) > div(i8(cv(0x84)), 6) + 0x1e) {
            const na = m.u32(u32(cur + 0x9c));
            if (na === 0 || m.u8(u32(na + 0xbf)) !== 0) {
              const k = i8(X(cc, 0x20));
              if (k === 4) { h('cbec'); edi = u32(div(edi, 2)); wd(0x78, edi); }
              else if (k === 7) { h('cbda'); edi = u32(div(edi, 5)); wd(0x78, edi); }
            } else h('cbbf');
          }
          add(-(edi | 0));
          edi = club;
        }
        // 0068cc0a: the same manager at both clubs; else a bond with the
        // club's team (0074ecc0)
        ebx = cc;
        const late = () => listed || i8(cv(0x19c)) < -50 || (p(0x20) !== 0 && i8(X(p(0x20), 0x20)) === 7);
        if (cc !== 0 && cur !== club && mgr(p(0x4c)) === mgr(p(0x60)) && p(0x70) === p(0x64)) {
          h('cc54');
          if (w(0x40) > 0x128e) {
            wd(0x44, 0xdac);
            if ((vf8is(club, 0x622) && vf8is(cur, 0x621)) || (vf8is(cur, 0x622) && vf8is(club, 0x621))) {
              h('cc9f'); wd(0x44, 0x5208);                    // untested
            }
            or2(0x40);
          } else { h('ccb7'); wd(0x44, 0x9c4); }              // untested
          if (d(0x24) < 0xb4 && late()) { h('ccea'); wd(0x44, ftol(d(0x44) * K(0x00ab5ec8))); }     // untested
          add(-(ftol(d(0x44) * fit()) | 0));
        } else {
          ebx = p(0x68);
          // what the bond costs: 0x5dc, or 0x177 for a loyal enough person
          // that does not dislike `who`
          const bond = who => {
            wd(0x1c, 0x5dc);
            let ask = i8(bv(0x16c)) < 6;
            if (!ask) {
              if (bv(0xe4, ebx) !== 0 && i8(m.u8(u32(bv(0xe4, ebx) + 0x30))) < 0x1e) ask = true;
              else ask = i8(bv(0x164)) > 0xe;
            }
            if (ask && (bv(0x1b0, who) & 0xff) === 0) { h('cdb0'); wd(0x1c, 0x177); }
            edi = ftol(d(0x1c) * fit());
            wd(0x1c, edi);
            if (d(0x24) < 0xb4 && late()) {                   // untested
              h('cdfc');                                      // untested
              edi = ftol(d(0x1c) * K(0x00ab5ec8));
              wd(0x1c, edi);
            }
          };
          const costs = () => {
            if (d(0x1c) > K(0x00be8df0)) {
              h('ceaa');
              if (st(0x18, w(0x38)) * K(0x00af0f60) < d(0x10)) or2(0x80);
            }
            add(-(edi | 0));
            edi = club;
          };
          if ((A(0x0074ecc0, ebx, p(0x4c)) & 0xff) !== 0) {
            h('cd2b');
            bond(club);
            ebx = club;
            const pair = (x, k1, y, k2) => vf8is(x, k1) && vf8is(y, k2);
            if (pair(club, 0x2a4, cur, 0x2a8) || pair(cur, 0x2a4, club, 0x2a8) ||
                pair(club, 0x6ac, cur, 0x6c8) || pair(cur, 0x6ac, club, 0x6c8)) {
              h('ce8c');                                      // untested
              edi = u32(Math.imul(edi, 6));
              wd(0x1c, edi);
            }
            costs();
          } else if (m.u8(u32(S + 0x2b)) !== 0) {
            h('cecc');
            bond(cur);
            costs();
          }
        }

        // 0068d005: the two clubs' reputations
        const teams = () => p(0x5c) !== 0 && p(0x48) !== 0;
        const third = v => u32(div(v, 3));
        if (club === cur) { h('d2d6'); ebx = cc; edi = 0; wb(0x2b, 0); setbl(0); }
        else {
          ebx = u32(Math.imul(b(0x3e), 0x32));
          edi = u32(w(0x38) - w(0x40) - ebx);
          wd(0x24, edi);
          if (m.u32(u32(club + 0x9c)) !== m.u32(u32(cur + 0x9c))) {
            // another nation
            ebp = p(0x5c);
            const lv = teams() ? i16(m.u16(u32(ebp + 0x60))) : 0;
            if (lv > 5 && i8(X(ebp, 0x60)) <= 0 && i8(X(p(0x48), 0x60)) > 0) {
              h(lv > 8 ? 'd079' : 'd081');
              edi = u32(edi - (lv > 8 ? 0x4e2 : 0x3e8));
            }
            const t = p(0x68);
            if (t !== 0 && m.u32(u32(t + 0x88)) !== 0) edi = u32(edi - 0x3e8);
            else { h('d0a1'); edi = u32(edi - 0x1f4); }
            ebp = m.u32(u32(p(0x30) + 0x9c));
            wd(0x24, edi);
            if (ebp === bv(0x60)) {
              h('d0ca');
              edi = u32(edi - 0xfa);
              wd(0x24, edi);
              if (age > 0x1c) {
                if ((bv(0x68) & 0xff) > 0xa) edi = u32(edi - 0xfa);
                else h('d0f7');
                edi = u32(edi - 0xfa);
                wd(0x24, edi);
              }
            }
            ebp = cur;
          }
          if (m.u8(u32(S + 0x2b)) !== 0) { h('d10d'); edi = u32(edi - div(ebx, 2)); wd(0x24, edi); }
          if ((edi | 0) < 0) {
            if (w(0x50) > 1) {
              if (i16(cv(0xc)) > 0x1482) { h('d139'); edi = ftol(d(0x24) * K(0x00ab6d30)); wd(0x24, edi); }
              else if (i16(cv(0x10)) > 0x1482) { h('d152'); edi = ftol(d(0x24) * K(0x00adb5c8)); wd(0x24, edi); }
            }
            let done = false;
            if (keeps()) {
              const f = (cv(0x48) & 0xff) !== 0;
              ebx = cc;
              if (cc !== 0) {
                if (f && free28(m, cc)) { h('d19e'); edi = third(edi); done = true; }
                else if (i8(X(cc, 0x20)) > 3) { h('d1bd'); edi = u32(div(edi, 2)); done = true; }
              } else h('d183');                               // untested
            } else ebx = cc;
            if (!done) {
              if (young && listed) { h('d1dc'); edi = ftol(d(0x24) * K(0x00ab6d28)); }
              else edi = u32(Math.imul(edi, 3));
            }
            wd(0x24, edi);
            if (cc !== 0 && i8(X(cc, 0x20)) === 7) { h('d205'); edi = third(edi); wd(0x24, edi); }
            if (w(0x40) > w(0x38) + 0x4e2 && w(0x38) < 0x1f40 && (cv(0x48) & 0xff) === 0 &&
                (cc === 0 || i8(X(cc, 0x20)) !== 7 || age >= 0x19)) {
              h('d257');
              edi = ftol(d(0x24) * K(0x00ab6d30));
              or2(0x100);
            }
          } else {
            h('d27b');
            if (w(0x38) > w(0x40) + 0x4e2 && w(0x40) < 0x1f40) or1(0x40);
            ebx = cc;
            edi = u32(Math.imul(edi, 3));
          }
          add(edi);
          wb(0x2b, (edi | 0) > 0xfa ? 1 : 0);
          // the contract kind offered against the present one (vf 0x28)
          if (cc !== 0) setbl(X(cc, 0x28, p(0xbc)));
          else { h('d2f7'); setbl(0xff); }                    // untested
        }
        const better = m.u8(u32(S + 0x2b)) !== 0;
        let floor = false;
        if (listed) {
          setbl(bl() + (young ? -4 : -2));
          h(young ? 'd30a' : 'd30f');
          if (bl() < -8) { h('d317'); setbl(-8); floor = true; }
        }
        const k1 = b(0xbc);
        const steps = n => st(0x18, Math.imul(bl(), n));
        const v20 = o => i8(X(o, 0x20));
        if (!floor && bl() > 0) {
          if (better) {
            let up = false;
            if (p(0x68) !== 0 && k1 !== 2 && k1 !== 1 && cc !== 0) {
              up = i16(cv(0x10)) + 0xfa > w(0x40) || i16(cv(0x10)) > 0x1c52;
              if (!up) { edi = cc; up = v20(cc) === 1 || v20(cc) === 2; }
            }
            if (up) { h('d395'); eax = ftol(steps(0x2710) / fit() * K(0x00bfddc8)); or2(0x20000); }
            else { h('d3c3'); eax = ftol(steps(0x2710) / fit() * K(0x00adb640)); }
          } else {
            let down = false;
            if (cc !== 0) {
              edi = cc;
              down = v20(cc) === 1 || v20(cc) === 2 || i16(cv(0x10)) + 0xfa > w(0x40) || i16(cv(0x10)) > 0x1c52 || bl() > 1;
            } else h('d3ee');                                 // untested
            if (down) {
              h('d437');
              eax = ftol(steps(0x2710) * fit() * K(0x00bfde10));
              if (k1 !== 2 && k1 !== 1) or2(0x20000);
            } else { h('d491'); eax = ftol(steps(0x2710) * fit() * K(0x00bf8d28)); }
          }
        } else if (!floor && bl() === 0) { h('d536'); eax = 0; }
        else {
          if (club === cur) { h('d4c1'); eax = ftol(steps(0x2710) / fit() * K(0x00adb5d8)); }       // untested
          else if (better) { h('d4dc'); eax = ftol(steps(-10000) / fit() * K(0x00ae5260)); }
          else { h('d4f9'); eax = ftol(steps(-10000) / fit() * K(0x00adb5d8)); }
          if ((edi | 0) < 0 && !keeps()) {
            h('d528');
            const x = (eax + edi) | 0;
            eax = x < 0 ? 0 : u32(x);
          }
        }
        add(eax);

        // 0068d53c: the two managers' levels (word +0x60) with the clubs'
        if (teams() && p(0x5c) !== p(0x48)) {
          const m1 = p(0x5c), m0 = p(0x48);
          const l0 = i16(m.u16(u32(m0 + 0x60))), l1 = i16(m.u16(u32(m1 + 0x60)));
          wd(0x44, u32(w(0x38)));
          const top0 = Math.max(div(w(0x38), 500), l0), top1 = Math.max(div(w(0x40), 500), l1);
          ebp = u32(top0); ebx = u32(top1);
          wd(0x18, u32(div(l1, 2)));
          let x = div(l0, 2) - div(l1, 2) - div(top1, 2) + div(top0, 2);
          edi = u32(x);
          if (l1 > 5) {
            ebx = m1;
            if (i8(X(m1, 0x60)) <= 0 && i8(X(m0, 0x60)) > 0) {
              h(l1 > 8 ? 'd606' : 'd60b');
              x -= l1 > 8 ? 3 : 1;
              const t = p(0x68);
              if (t !== 0 && m.u32(u32(t + 0x88)) !== 0) { h('d61e'); x--; }
              edi = u32(x);
            }
          }
          ebp = cc;
          let sq;
          if (x < 0) {
            if (i16(m.u16(u32(c + 0x12))) + 0x3e8 <= d(0x44) && cc !== 0) {
              let hv = false;
              if (keeps()) hv = ((m.u8(u32(cc + 0x26)) >> 1) & 1) !== 0 || i8(X(cc, 0x20)) > 3;
              if (hv) h('d6bb-keep');
              if (!hv && (m.u8(u32(cc + 0x26)) & 1) !== 0 && age > 0x1e) {
                ebx = m.u32(u32(club + 0x9c));
                if (bv(0x60) === ebx) {
                  setbl(X(m1, 0x60));
                  hv = bl() >= i8(X(m0, 0x60));
                  h('d6a3-' + (hv ? 1 : 0));
                }
              }
              if (hv) { x = div(x, 2); edi = u32(x); }
            }
            if (homeLoan()) { h('d711'); x = div(x, 2); edi = u32(x); }
            sq = -div(Math.imul(x, x), 2);
          } else sq = div(Math.imul(x, x), 2);
          let y = Math.imul(sq, 0x1f4);
          edi = u32(y);
          const same = p(0x80) === p(0x74);
          if (sq > 5) { h('d73f-' + (same ? 1 : 0)); or1(same ? 0x80 : 0x100); }
          else if (sq < -5) { h('d776-' + (same ? 1 : 0)); or2(same ? 0x200 : 0x400); }
          if (y < 0) {
            if (keeps()) {
              const f = (cv(0x48) & 0xff) !== 0;
              if (cc !== 0) {
                if (f && free28(m, cc)) { h('d7e5'); y = div(y, 3); }     // untested
                else if (i8(X(cc, 0x20)) > 3) { h('d805'); y = div(y, 2); }
              }
              edi = u32(y);
            }
            if (homeLoan()) { h('d85b'); y = div(y, 2); edi = u32(y); }
          }
          ebp = cur;
          add(y);
        }

        // 0068d872: the clubs' nation groups (+0x88 of the teams)
        if (club !== cur) {
          const g0 = m.u32(u32(p(0x4c) + 0x88)), t1 = p(0x60), g1 = m.u32(u32(t1 + 0x88));
          ebp = t1;
          const k = k1;
          if (g0 !== 0 && g1 !== 0) {
            h('d89f');
            add(i16(Math.imul(i8(m.u8(u32(g0 + 0x60)) - m.u8(u32(g1 + 0x60))), 0x64)));
          } else if (g0 !== 0) {
            let x = i16(Math.imul(i8(m.u8(u32(g0 + 0x60))), 0x64));
            h('d955:' + (k >= 4 && k <= 6 ? k : 'other'));    // (4, 6: untested)
            if (k < 4 || k > 6) {
              if (p(0xc0) !== 0 && age >= 0x17 && !vf8is(g0, 0x13db96)) or1(0x200);  // untested
            }
            x = byKind(x, k);
            edi = u32(x);
            add(i16(x));
          } else if (g1 !== 0) {
            let x = i16(Math.imul(i8(m.u8(u32(g1 + 0x60))), 0x64));
            ebx = cc; edi = u32(x);
            if (cc !== 0) {
              const v = i8(X(cc, 0x20));
              h('da30:' + (v >= 4 && v <= 6 ? v : 'other'));
              if ((v < 4 || v > 6) && p(0xc4) !== 0 && age >= 0x17 &&
                  !vf8is(m.u32(u32(t1 + 0x88)), 0x13db96)) or2(0x800);  // untested
              x = byKind(x, v);
              edi = u32(x);
            } else h('da9e');                                 // untested
            if (i16(x) < 0 && homeLoan()) { h('daf6'); x = div(i16(x), 2); edi = u32(x); }  // untested
            add(-i16(x));
          } else h('da13');
        }
        ebx = cc;
        // the teams' managers above them (0074faf0: byte +0x2c), by the
        // person's vf 0x174 and vf 0x164
        const t0 = p(0x64), t1 = p(0x70);
        if (t0 !== 0 && t1 !== 0 && t0 !== t1) {
          setbl(m.u8(u32(t0 + 0x2c)) - m.u8(u32(t1 + 0x2c)));
          ebp = cb;
          edi = u32(0x28 - i8(bv(0x174)));
          edi = u32(edi - i8(bv(0x164)));
          edi = u32(Math.imul(Math.imul(edi, bl()), 0x19));
          let gap = w(0x38) > w(0x40) ? w(0x38) - w(0x40) : w(0x40) - w(0x38);
          ebp = u32(gap);
          wd(0x18, m.u32(u32(p(0x30) + 0x9c)));
          if (p(0x18) === bv(0x60)) { h('db41'); gap -= 0x1f4; ebp = u32(gap); }
          if (bl() > 4) { h('db4c'); if (gap < 0x4e2) or1(0x400); }
          else if (bl() < -4 && gap < 0x4e2 && (cv(0x68) & 0xff) === 0) { h('db81'); or2(0x1000); }
          if (keeps()) { h('dba1'); edi = u32(div(i16(edi), 2)); }
          add(i16(edi));
          ebx = cc;
        } else h('dbc4');
        // 0068dbc4: the team the person is at heart with (the second
        // base's +0x1c)
        const heart = m.u32(u32(vb(m, c, 8) + 0x1c));
        if (heart !== 0 && t0 !== t1 && (t0 === heart || t1 === heart)) {
          const to = t0 === heart;
          let x = 0x14 - i8(bv(0x164));
          edi = u32(x);
          if (to) {
            if (age > 0x1c) { h('dc0d'); x += div(Math.imul(d(0x6c) - 0x1c, d(0x6c) - 0x1c), 2); }
            edi = u32(x);
            if (cc !== 0) {
              if ((A(0x00763660, cc) & 0xff) !== 0) { h('dc2d'); x += 0x14; edi = u32(x); }   // untested
              if ((m.u32(u32(cc + 0x28)) & 0x20000) !== 0) { h('dc3e'); x += 0x14; }          // untested
            }
          } else {
            if (age < 0x18) { h('dcb9'); x += 2 * (0x18 - age); }
            edi = u32(x);
            if (cc !== 0 && (A(0x00763660, cc) & 0xff) !== 0) {       // untested
              h('dcd6');                                      // untested
              x -= 0x14;
              if (i16(x) <= 0) x = 0;
            }
          }
          x = i16(Math.imul(x, 0xc8));
          if (x > 0x7d0) { if (to) or1(0x80000); else or2(0x800000); }
          if (keeps()) { h(to ? 'dc6a' : 'dd0d'); x = div(x, 2); }    // (to: untested)
          h(to ? 'dc74' : 'dd17');
          edi = u32(x);
          add(to ? x : -x);
        }
      }

      // 0068dd24: the club's manager (00753030) against the person
      const mg = p(0x2c);
      ebp = mg;
      if (mg !== 0) {
        if (p(0x30) !== club) {
          edi = lo16(edi, X(mg, 0xc));
          let x = i16(i16(edi) - cv(0x10));
          if (x > 0xcb2) { h('dd58'); x -= 0x5dc; or1(0x800); }
          else if (x < -0xcb2) {
            h('dd78');
            x += 0x5dc;
            if (p(0xc4) !== 0 && age >= 0x17 && age <= 0x1e) or2(0x2000);   // untested
          } else x = 0;
          edi = u32(x);
          add(i16(x));
        }
        edi = p(0xc4);
        const mb = vb(m, mg, 4);
        setbl(bv(0x1a8, mb));
        if (bl() !== 0) {
          h('ddd8');
          add(ftol(st(0x2c, bl()) * K(0x00beeb90) * K(0x00bede38)));
          if (bl() > 0x3c) or1(0x1000);
        }
        ebp = mb;
        setbl(bv(0x1a4, mb));
        if (bl() !== 0) {                                     // untested
          h('de39');                                          // untested
          add(ftol(st(0x2c, bl()) * K(0x00beeb90) * K(0x00bede40)));
          if (bl() > 0x3c) or2(0x4000);
        }
      }
      const mg1 = p(0x7c);
      ebp = mg1;
      if (mg1 !== 0) {
        const mb = vb(m, mg1, 4);
        setbl(bv(0x1a8, mb));
        if (bl() !== 0) {
          edi = ftol(st(0x2c, bl()) * K(0x00beeb90) * K(0x00bede38));
          wd(0x2c, edi);
          if ((bv(0x1cc, 1) | 0) < 0xb4) {
            h('dee0');
            if (listed || i8(cv(0x19c)) < -50 || (p(0x20) !== 0 && i8(X(p(0x20), 0x20)) === 7)) {
              h('df09');                                      // untested
              edi = ftol(d(0x2c) * K(0x00ab5ec8));
            }
          }
          if (club === p(0x30)) { h('df31'); add(edi); }      // untested
          else { h('df2d'); add(-(edi | 0)); }
          if (bl() > 0x3c) or2(0x100000);
        }
        setbl(bv(0x1a4, mb));
        if (bl() !== 0) {                                     // untested
          h('df70');                                          // untested
          const x = ftol(st(0x2c, bl()) * K(0x00beeb90) * K(0x00bede38)) | 0;
          add(club === p(0x30) ? -x : x);
          if (bl() > 0x3c) or1(0x10000);
        }
      }

      // 0068dfc6: by age: past 30 the contract's squad byte (+0x24) and
      // who is on the list; else (or when listed) the club's country
      edi = p(0xc0);
      ebp = p(0xc4);
      setbl(m.u8(u32(S + 0x16)));
      const at24 = () => i8(m.u8(u32(cc + 0x24)));
      let abroad = false;
      if (age > 0x1e) {
        abroad = true;
        if (cur !== club && cc !== 0) {
          setbl(at24());
          if (bl() < 0xa - i8(bv(0x16c))) {                   // untested
            h('e01b');                                        // untested
            or1(0x2000);
            add(i16(Math.imul(i8(age - 0x1e), 0x1f4)));
          } else {
            edi = cc;
            if ((m.u8(u32(cc + 0x26)) & 9) !== 0) h('e04a-listed');
            else if (!keeps()) {
              abroad = false;
              setbl(at24());
              if (bl() > 0x37 - i8(bv(0x16c)) && i8(m.u8(u32(cc + 0x32))) >= 3) {
                h('e159');
                const x = ftol(st(0x2c, Math.imul(i8(age - 0x1e), 0x1f4)) * fit());
                or2(0x8000);
                add(-(x | 0));
              }
            } else h('e059-keep');
          }
        }
        if (abroad && !keeps()) abroad = false;
      } else if ((cv(0x44) & 0xff) !== 0) abroad = keeps();
      else if (keeps()) abroad = true;
      else if (age < 0x17) {
        let pull = 0;
        if (cur === club) { h('e1c2'); pull = 1; }            // untested
        else if (cc !== 0) {
          setbl(at24());
          pull = bl() < -20 - i8(bv(0x16c) << 1) ? 2 : 0;
          if (pull) h('e229');                                // untested
        } else h('e1f3');
        if (pull) {                                           // untested
          or2(0x10000);
          add(i16(Math.imul(i8(0x17 - age), 0x145)));
        }
      }
      if (abroad && m.u32(u32(club + 0x9c)) !== 0) {
        edi = club;
        if (foreign(club)) {
          // 0068e08a: what it costs to go to another country
          h('e08a');
          edi = 0x6d6;
          if (cur !== 0 && m.u32(u32(cur + 0x9c)) !== 0) {
            ebx = m.u32(u32(club + 0x9c));
            edi = A(0x0053e400, m.u32(u32(cur + 0x9c)));
            edi = A(0x0053e400, ebx) !== edi ? 0xa41 : 0x6d6;
          } else h('e0b9');                                   // untested
          ebx = club;
          wd(0x24, edi);
          const set24 = x => { edi = ftol(x); eax = edi; wd(0x24, edi); };
          const nation = () => bv(0x60);
          let home = A(0x004027f0, club) !== 0;
          if (home) {
            const x = A(0x004027f0, club);
            home = (A(0x00760380, vb(m, c, 8), x) & 0xff) !== 0;
          }
          if (home) { h('e0f7'); set24(d(0x24) * K(0x00ab5ec8)); }
          else if (nation() !== 0 && m.u32(u32(nation() + 0x8c)) !== 0 && vf8is(m.u32(u32(nation() + 0x8c)), 0xe)) {
            h('e2a5');                                        // untested
            set24(d(0x24) * K(0x00adb5c8));
          }
          if (i16(A(0x00754570, club)) < 0xea6) { h('e2c7'); set24(d(0x24) * K(0x00bee868)); }          // untested
          else if (i16(A(0x00754570, club)) < 0x128e) { h('e2e0'); set24(d(0x24) * K(0x00adb5c8)); }     // untested
          if (nation() !== 0 && m.u32(u32(nation() + 0x8c)) !== 0 && m.u32(u32(club + 0x9c)) !== 0) {
            ebp = m.u32(u32(m.u32(u32(club + 0x9c)) + 0x8c));
            if (ebp !== m.u32(u32(nation() + 0x8c))) {
              h('e34e');
              set24(d(0x24) * 2);
              const l0 = b(0x2a), l1 = b(0x3f);
              if (l0 < l1) {
                h('e36b');                                    // untested
                edi = u32(Math.imul(Math.imul(edi, l1 - l0), l1 - l0) << 2);
                wd(0x24, edi);
              }
            }
          }
          setbl(m.u8(u32(S + 0x16)));
          if (age < 0x12) { h('e389'); set24(d(0x24) * 2); }
          if (age < 0x14) { h('e39f'); edi = ftol(d(0x24) * K(0x00ab6d30)); }
          else if (age < 0x17) { h('e3b0'); edi = ftol(d(0x24) * K(0x00adb5c8)); }
          else if (age > 0x19) { h('e3c1'); edi = ftol(d(0x24) * K(0x00ab5ec8)); }
          ebx = m.u32(u32(club + 0x9c));
          if (nation() === ebx) { h('e3f4'); edi = 0; }       // untested
          ebp = p(0xc4);
          add(-(edi | 0));
        }
      }

      // 0068e407: another language group (0053e400): settling (006844a0)
      edi = club;
      if (m.u32(u32(club + 0x9c)) !== 0 && bv(0x60) !== 0 && m.u32(u32(bv(0x60) + 0x8c)) !== 0) {
        ebx = m.u32(u32(club + 0x9c));
        wd(0x2c, A(0x0053e400, bv(0x60)));
        if (A(0x0053e400, ebx) !== p(0x2c)) {
          h('e485');
          const before = d(0x10);
          ebx = u32(before);
          wd(0x2c, ebx);
          A(0x006844a0, c, club, u32(S + 0x10), 0x100);
          const lost = (before - d(0x10)) | 0;
          wd(0x7c, u32(lost));
          wd(0x88, u32(lost));
          if (before * K(0x00ae5260) < lost) {
            h('e4cb');
            if (before > st(0x2c, w(0x38)) * K(0x00af0f60)) { h('e4e9'); or2(0x80000); }
          }
        }
      }

      // 0068e4f8: the club's reputation against the person's ability, and
      // the club's division
      ebx = u32(w(0x38));
      add(w(0x38) - i16(cv(0xc)) - 0x2710);
      if (club !== p(0x30) || d(0x10) > 0) {
        ebp = club;
        const room = (0x7530 - i16(m.u16(u32(c + 0x10))) - d(0x78)) | 0;
        edi = room <= 0 ? 0 : u32(room);
        let x;
        if (X(club, 0x34) !== 0) {
          const dv0 = X(club, 0x34);
          x = i16(Math.imul(div(ebx, 20), m.u16(u32(dv0 + 0x60))));
        } else { h('e57a'); x = i16(div(ebx, 5)); }           // untested
        x = (x - d(0x88)) | 0;
        if (x <= 0) { h('e59a'); x = 0; }
        if (i16(x) < 0x1d4c) {
          const y = i16(x);
          ebx = u32(y);
          edi = u32(div(Math.imul(div(Math.imul(edi, y), 7500), y), 7500));
        } else h('e59e');
        if (club === p(0x30)) {
          const k = b(0xbc);
          const per = k === 1 ? 0x4b : k === 2 ? 0x41 : k === 3 || k === 5 ? 0x32 : k === 4 ? 0x1e : 0x14;
          h('e5d7:' + per.toString(16));                      // (32, 1e, 14: untested)
          edi = u32(div(Math.imul(edi, per), 100));
        }
        add(edi);
      } else h('e520');

      // 0068e630: joined less than a year ago
      edi = p(0x84);
      if (d(0x84) < 0x16d && p(0x30) !== 0 && cc !== 0 && !keeps()) {
        ebx = 0;
        let x = d(0x84), cost = 0;
        if (i8(X(cc, 0x20)) > 3) { h('e675'); x = div(x, 2); edi = u32(x); wd(0x84, edi); }
        if (x < 0xb6 && age > 0x13) {
          const y = (0xb6 - Math.max(d(0x84), 0)) | 0;
          const q = div(Math.imul(y, y), 5);
          edi = u32(q);
          const lim = div(i8(cv(0x84)), 5) + 0x1b;
          const over = v => (v > 0x4e20 ? (div(v - 0x4e20, 5) + 0x4e20) | 0 : v);
          ebp = p(0x6c);
          if (d(0x6c) > lim) {
            const z = d(0x6c) - lim;
            h('e6f4');
            ebp = u32(z);
            cost = Math.imul(z * 3 + 2, q);
            if (cost > 0x4e20) h('e705');
            cost = over(cost);
            ebx = u32(cost);
            if (!foreign(club) && foreign(p(0x30))) {
              h('e75b');
              or2(1);
              cost = (cost + Math.imul(Math.imul(z, z), 0xfa)) | 0;
            }
          } else {
            h('e778');
            cost = (q * 2) | 0;
            if (cost > 0x4e20) h('e783');                     // untested
            cost = over(cost);
          }
        } else h('e79e');
        add(cost);
      }

      // 0068e7a2: a club of one kind and a person of one nation
      if (vf8is(club, 0x621) && vf8is(bv(0x60), 0x315)) { h('e7d4'); add(0x1388); }     // untested

      // 0068e7dc: at the present club: at least -5000, 0 or 5000 by the
      // person's vf 0x16c / 0x164 / 0x174 and the contract's flags
      if (p(0x30) !== 0 && cc !== 0 && p(0x30) === club) {
        ebx = p(0x50);
        const bx = w(0x50);
        if (bx === 0 || i8(bv(0x16c)) > bx + 0xa) {
          h('e833');
          const fa = m.u32(u32(cc + 0x28)), fb = m.u32(u32(cc + 0x2c));
          let least = -5000, x = null;
          edi = u32(least);
          if ((fa | fb) === 0) {
            wd(0x2c, u32(i8(bv(0x16c))));
            wd(0x2c, u32(d(0x2c) - i8(bv(0x164))));
            x = d(0x2c) + i8(bv(0x174)) + 0xaa;
          } else if (fa === 2 && fb === 0) {                  // untested
            h('e8b4');                                        // untested
            wd(0x2c, u32(i8(bv(0x164))));
            x = i8(bv(0x16c)) - d(0x2c);
            x += i8(bv(0x174)) + 0xaa;
          } else h('e8a3');                                   // untested
          if (x !== null) {
            ebx = u32(Math.imul(x, 0x19));
            if (i16(cv(0x10)) < (ebx | 0)) { h('e91a'); if (d(0x10) < 0x1388) least = 0x1388; }   // untested
            else if (i8(bv(0x16c)) > 5) { h('e943'); if (d(0x10) < 0) least = 0; }
            edi = u32(least);
          }
          wd(0x50, u32(least));
          if (d(0x10) < least) {
            h('e960');
            let f = K(0x00ab62b8);
            edi = cc;
            if (fa === 2 && fb === 0) h('e96a');              // untested
            else {
              const md = setbl(m.u8(u32(cc + 0x30)));
              if (i8(bv(0x16c)) + md < 0) {                   // untested
                h('e992');                                    // untested
                esi = cb;
                f = st(0x2c, i8(bv(0x16c)) + md) * K(0x00bfde08);
              }
            }
            wd(0x10, ftol((K(0x00ab62b8) - f) * d(0x10) + d(0x50) * f));
          }
        }
      }
      // both flag words asked for: 0x800 and 0x200 cancel out
      {
        const o2 = p(0xc4), o1 = p(0xc0);
        if (o2 !== 0 && o1 !== 0 && (m.u32(o2) & 0x800) !== 0 && (m.u32(o1) & 0x200) !== 0) {     // untested
          h('ea0d');                                          // untested
          m.w32(o2, m.u32(o2) ^ 0x800);
          m.w32(o1, m.u32(o1) ^ 0x200);
        }
      }
      return p(0x10);
    } finally {
      if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
    }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDaySco = api;
})(this);
