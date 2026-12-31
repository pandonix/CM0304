// W2-M22: stops of save 222's own month (days 221 to 238, run by our code
// alone with tools/game-oracle/w2b_chain.js), ported from cm0304.exe 4.1.5 by
// the disassembly (docs/game-day.md, section 57).
//
// Conventions as in game-day-clb.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Branches the recorded calls do not take are marked untested
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm, imms } = node ? require('./game-mem.js') : root.CMGameMem;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (idiv, and the multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // __RTDynamicCast (00a40114) and the functions that do nothing but cast:
  // what the cast leaves below its entry (7c35a28f and 7c34230b in
  // msvcr71.dll): its SEH record, its esp, what it found, the whole object.
  // Later frames copy some of it with bytes they never set (0060ae40: the
  // byte +0x1d of its message)
  const TEB = 0x0efe0000;
  const CASTS = new Set([0x00722010, 0x00722050, 0x00722090, 0x007220b0, 0x007220d0, 0x00722110, 0x00722130]);
  function cast(R, t, x, got) {
    const m = R.m;
    if (x === 0 || !m.segments.some(g => g.base === TEB)) return;
    m.w32(u32(t - 8), NONE);
    m.w32(u32(t - 0xc), 0x7c380f78);
    m.w32(u32(t - 0x10), 0x7c34240d);
    m.w32(u32(t - 0x14), m.u32(TEB));
    m.w32(u32(t - 0x1c), u32(t - 0x54));
    m.w32(u32(t - 0x24), got);
  }
  const C = (R, sp, regs, addr, ecx, ...args) => {
    const v = withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
    if (CASTS.has(addr)) cast(R, u32(sp - 0x18), u32(ecx), u32(v));
    return v;
  };
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-sm1.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot. push / pop: arguments pushed before
  // another call is made for a later one.
  function caller(R, esp, r) {
    const m = R.m;
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    o.a = (...x) => o.A(...x) & 0xff;
    o.x = (...x) => o.X(...x) & 0xff;
    // the return address of the next call (n stack arguments) kept in its
    // slot, where later code copies it with a field of its own it never set
    o.ra = (ra, n) => m.w32(u32(o.esp - 4 - 4 * n), ra);
    // f run with the arguments a (first argument first) already pushed
    o.under = (a, f) => {
      o.esp = u32(o.esp - 4 * a.length);
      a.forEach((v, i) => { if (v !== undefined) m.w32(u32(o.esp + 4 * i), v); });
      try { return f(); } finally { o.esp = u32(o.esp + 4 * a.length); }
    };
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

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
  function wf32(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }
  // the same called at esp, returning to ra: the return address and
  // _ftol's saved ebp stay below esp
  function ftolAt(R, esp, ra, x) {
    return B.ftolAt(R, u32(esp), ra, x);
  }

  const NEW = 0x009740c0, FREE = 0x00a3ff52, ALLOC = 0x00a401f0, QSORT = 0x00a4010e, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc;
  const STR_VT = 0x00adb57c, PART = 0x009824d0, RNG = 0x00eee510;
  const RAND = 0x00982790, DAYS = 0x00975770;
  // a call's arguments with zeros after them
  const zeros = n => new Array(n).fill(0);
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  const NONE = 0xffffffff;

  const DELETE = 0x009740b0, PEOPLE = 0x00d54efc, CLUBS = 0x00d54ec8;
  const CLUBS2 = 0x00d54edc;
  const no8 = r => lo(r, 0);
  // the person of a number: the lists behind 00d54efc (the first numbers in
  // the second list); r.eax is 0 when there is none
  function person(c, m, id) {
    const L = m.u32(PEOPLE);
    if (i32(id) < m.i32(u32(L + 0x14))) { h('person:low'); return c.X(u32(L + 0xc), 0x24, id); }   // untested
    const l = m.u32(L);
    return i32(id) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : (c.r.eax = 0);
  }


  // ---- who gives way for a rule (the need entries of a squad) ----------------------

  // the arrays of sums, one for each place (vtable 00c0be54)
  // 0061a2a0 (vf +0xc of arrays of dwords; a value, an index, a flag; ret
  // 0xc): below the count as 004fd6d0; else the capacity one at a time past
  // the index, the new slots zeroed from the count on, the count after it
  def(0x0061a2a0, 3, 'u32', (R, t, v, idx, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp', 'esi');
    const r = regs(R, { ebp: u32(idx), esi: t });
    const c = caller(R, u32(E - 8), r);
    const i = i16(idx);
    if (i < i16(m.u16(u32(t + 8)))) { h('a2ae'); return c.A(0x004fd6d0, t, v, idx, flag); }
    if (i >= i16(m.u16(u32(t + 0xc)))) {
      h('a2cb');
      let n = m.u16(u32(t + 0xc));
      do n = (n + 1) & 0xffff; while (i >= i16(n));
      save(R, u32(E - 8), 'ebx', 'edi');
      c.esp = u32(E - 0x10);
      r.edi = u32(i16(n));
      const old = m.u32(u32(t + 4));
      m.w16(u32(t + 0xc), n);
      const p = c.A(0x00401050, 0x00eecc70, old, u32(4 * i16(n)));
      const k = i16(m.u16(u32(t + 8)));
      m.w32(u32(t + 4), p);
      if (i16(n) !== k) m.fill(u32(p + 4 * k), 4 * (i16(n) - k), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v);
    m.w16(u32(t + 8), i + 1);
    return u32(v);
  });
  // 007259a0 (vf +0x28 of the arrays of sums; a slot; ret 4): its sums dropped
  def(0x007259a0, 1, 'none', (R, t, slot) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const x = m.u32(u32(slot));
    if (x === 0) return;
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(slot) }));
    c.A(0x00472720, x);
    c.A(DELETE, null, x);
    m.w32(u32(slot), 0);
  });
  // 0052e390, 00725860, 00725a70: the destructors of three classes of
  // arrays, each calling its base's; the slots released from the first on
  const ends = (addr, handler, vt, free, base) => def(addr, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      const r = regs(R, { esi: t, ebp: 0 });
      const c = caller(R, u32(E - 0x18), r);
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      const at4 = u32(t + 4), n = () => i16(m.u16(u32(t + 8)));
      if (m.u32(at4) !== 0) {
        const edi = r.edi, ebx = r.ebx;
        saveReg(R, u32(E - 0x1c), 'edi');
        if (n() > 0) {
          saveReg(R, u32(E - 0x20), 'ebx');
          c.esp = u32(E - 0x20);
          for (let i = 0; i < n(); i++) {
            r.edi = i;
            r.ebx = u32(4 * i);
            c.X(t, 0x28, u32(m.u32(at4) + 4 * i));
            m.w32(u32(m.u32(at4) + 4 * i), 0);
          }
          c.esp = u32(E - 0x18);
        }
        r.edi = edi; r.ebx = ebx;
        const p = m.u32(at4);
        if (p !== 0) { c.A(free, null, p); m.w32(at4, 0); }
      }
      m.w16(u32(t + 8), 0);
      if (base) {
        m.w16(u32(t + 0xc), 0);
        m.w32(u32(E - 4), NONE);
        c.A(base, t);
      } else {
        m.w32(t, 0x00afc554);
        const p = m.u32(at4);
        if (p !== 0) { c.A(free, null, p); m.w32(at4, 0); }                  // untested
        m.w16(u32(t + 8), 0);
      }
    } finally { done(); }
  });
  ends(0x0052e390, 0x00a57838, 0x00afc580, FREE, 0);
  ends(0x00725860, 0x00a73408, 0x00c0bdf4, FREE, 0x0052e390);
  ends(0x00725a70, 0x00a73448, 0x00c0be54, FREE, 0x00725860);

  // 00774d00 (thiscall on an array of sums; the arrays of all places; ret
  // 4): each added, from the last place on
  def(0x00774d00, 1, 'none', (R, t, all) => {
    const m = R.m, E = R.sp;
    t = u32(t); all = u32(all);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: all, edi: t });
    let k = i16(m.u16(u32(all + 8)) - 1);
    if (k <= -1) return;                                                     // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    const c = caller(R, u32(E - 0x10), r);
    for (; k > -1; k--) {
      r.ebx = k & 0xffff;
      const x = c.X(all, 0x24, r.ebx);
      if (x === 0 || m.u32(t) === 0) continue;
      const n = i8(m.u8(u32(t + 4)));
      for (let i = 0; i < n; i++) {
        const q = u32(m.u32(t) + 4 * i);
        r.ebp = m.u32(x);
        m.w32(q, m.u32(q) + m.u32(u32(r.ebp + 4 * i)));
      }
    }
  });
  // 00774d60 (thiscall on one's sums; another's, the needs, how many of
  // them; ret 0xc): may he take the other's place: 0 when he is worse for a
  // need that asks for few (mark -1) or many (1), or, at the last one, equal
  def(0x00774d60, 3, 'u8', (R, t, o, needs, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); needs = u32(needs);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const K = u32(E - 4), r = regs(R, { ebp: t });
    r.ebx = lo(r.ebx, 0);
    m.w32(K, t);
    m.w8(K, 0);
    const c = caller(R, u32(E - 0x14), r);
    if (i8(n) > 0) {
      r.edi = needs;
      for (let i = 0; i < i8(n);) {
        const e = c.X(needs, 0x24, m.u32(K));
        const mine = m.i32(u32(m.u32(t) + 4 * i)), his = m.i32(u32(m.u32(o) + 4 * i));
        const mark = m.u8(u32(e + 1));
        r.esi = u32(his);
        if ((mine > his && mark === 0xff) || (mine < his && mark === 1)) { h('4dd8'); return no8(r.eax); }
        if (i === i8(n) - 1 && mine === his) { h('4dbe'); return no8(r.eax); }
        r.ebx = lo(r.ebx, ++i);
        m.w8(K, i);
      }
    }
    h('4dce');
    return lo(r.eax, 1);
  });
  // 00774df0 (thiscall on the sums of all; one's own part, his value, which
  // need, the needs, how many places; ret 0x14): what he costs beside the
  // others for this need (the smallest goes)
  def(0x00774df0, 5, 'i32', (R, t, own, value, k, needs, n) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: u32(k), esi: u32(t) });
    const c = caller(R, u32(E - 8), r);
    const e = c.X(needs, 0x24, k);
    if ((n & 0xff) === 0) return u32(value);                                 // untested
    m.w32(u32(E + 0x14), i8(n));
    let mean = m.i32(u32(m.u32(u32(t)) + 4 * i8(k))) / i8(n);
    if (m.u8(u32(e + 1)) === 0xff) {
      if (i32(own) === 0) { h('4e36'); return 0x989680; }
      h('4e42');
      return u32(ftolAt(R, u32(E - 8), 0x00774e51, mean / i32(own) * i32(value)));
    }
    if (mean < f64(m, 0x00be8af8)) { h('4e65'); mean = f32(m, 0x00bfd98c); }
    if (i32(own) === 0) { h('4e75'); return u32(div(value, 50)); }
    h('4e91');
    return u32(ftolAt(R, u32(E - 8), 0x00774ea0, i32(own) / mean * i32(value)));
  });
  // 00725b70 (cdecl, 18 arguments, as 00727600: the candidates a1, how many
  // a2, their words a3; the places from the byte a4 on and a5 of them; the
  // chosen a6; a7 .. a10, a12 .. a15 for 006861d0; what the chosen are worth
  // a16; the needs a17; who is taken a18): the squad changed until its needs
  // hold, one need after the other: of the chosen the one who costs least
  // for it goes (00774df0), the best candidate who would do comes in; with
  // more than 12 left and nobody to come he just goes
  def(0x00725b70, 18, 'none', (R) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32((E - 4) & ~7), S = u32(A - 0x80);
    const done = seh(R, A, 0x00a73499);
    try {
      save(R, u32(A - 0x74), 'ebx', 'esi', 'edi');
      const VT = 0x00c0be54, SUMS = u32(S + 0x48), ALL = u32(S + 0x50), CAND = u32(S + 0x60);
      const a = k => m.u32(u32(E + 4 * k)), ab = k => m.u8(u32(E + 4 * k));
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const w = o => m.u16(u32(S + o)), b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
      const state = v => wb(0x7c, v);
      const r = regs(R, { ebp: u32(E - 4), ebx: 0 });
      const c = caller(R, S, r);
      wd(0x54, 0); m.w16(u32(S + 0x58), 0); m.w16(u32(S + 0x5c), 0); wd(0x50, VT);
      wd(0x7c, 0);
      wd(0x64, 0); m.w16(u32(S + 0x68), 0); m.w16(u32(S + 0x6c), 0); wd(0x60, VT);
      state(1);
      wd(0x48, 0); wb(0x4c, 0);
      c.A(0x00774f30, SUMS, 0, 0, a(17), 0);
      state(2);
      wb(0x13, 0);
      m.w16(u32(S + 0x30), i8(ab(4)));
      const total = i16(i8(ab(4)) + i8(ab(5)));
      if (i16(w(0x58)) <= total) {
        if (total === 0) { h('5c06'); c.X(ALL, 0x18, 1, 1); }                // untested
        else {
          m.w16(u32(S + 0x5c), total);
          wd(0x54, c.A(0x00401050, 0x00eecc70, d(0x54), u32(4 * total)));
        }
      }
      c.A(0x0061a2a0, CAND, 0, a(2), 1);
      wd(0x3c, i8(ab(4)));
      wd(0x20, i8(ab(4)) + i8(ab(5)));
      wd(0x1c, 0);
      // one's sums (00774f30), in a new array of 8 bytes; his club's group
      // (+0x10 of vf +0xe4 for a8)
      const group = p => c.X(vb(m, p, 4), 0xe4, a(8));
      const sums = (p, g, keep, st) => {
        const x = r.esi = c.A(NEW, null, 8);
        wd(keep, x);
        state(st);
        if (x !== 0) {
          const q = g === 0 ? 0 : m.u32(u32(g + 0x10));
          if (st !== 3) r.ebx = q;
          m.w32(x, 0); m.w8(u32(x + 4), 0);
          c.A(0x00774f30, x, p, a(8), a(17), q);
        }
        state(2);
        return x;
      };
      for (let i = 0; i16(i) < i32(d(0x20)); wd(0x1c, ++i)) {
        const p = r.edi = m.u32(u32(a(6) + 4 * i16(i)));
        if (p === 0) { h('5c72'); c.A(0x0061a2a0, ALL, 0, i, 1); wb(0x13, b(0x13) + 1); continue; }
        const g = group(p);
        // (00725c9d: the 8 of the call to new is pushed before this is kept)
        wd(0x34, g);
        const x = sums(p, g, 0x40, 3);
        if (x !== 0) c.A(0x0061a2a0, ALL, x, i, 1);
      }
      c.A(0x00774d00, SUMS, ALL);
      const needs = () => a(17);
      const k18 = () => i8(b(0x18));
      const taken = (x, i, v) => c.X(a(18), 0xc, x, i, v);
      // the candidate p's own number told to a18
      const drop = p => {
        for (let i = 0; i < i16(a(2)); i++) {
          r.edi = i;
          if (m.u32(u32(a(1) + 4 * i)) === p) { taken(0, i, 1); return; }
        }
      };
      wb(0x18, 0);
      let out = false;
      for (; !out && k18() < i8(m.u8(u32(needs() + 8))); wb(0x18, b(0x18) + 1)) {
        const e = c.X(needs(), 0x24, d(0x18));
        wd(0x38, e);
        for (;;) {
          const have = k18() < i8(b(0x4c)) ? m.i32(u32(d(0x48) + 4 * k18())) : 0;
          const need = m.i32(u32(e + 4));
          r.esi = e;
          if (!(have > need) && m.u8(u32(e + 1)) === 0xff) break;
          wd(0x40, i8(b(0x13)));
          if (!(i32(have + i8(b(0x13))) < need) && m.u8(u32(e + 1)) === 1) break;
          // who goes: from the place a4 on, else before it (the first who counts)
          let least = 0x989680;
          wd(0x14, NONE);
          const cost = j => {
            const k = i16(j);
            r.ebx = j;
            r.edi = least;
            if (m.u32(u32(a(6) + 4 * k)) === 0) return;
            r.esi = st1 ? u32(4 * k) : u32(k);
            const x = c.X(ALL, 0x24, j);
            if (x === 0) return;
            const own = k18() < i8(m.u8(u32(x + 4))) ? m.u32(u32(m.u32(x) + 4 * k18())) : 0;
            const v = i32(c.A(0x00774df0, SUMS, own, m.u32(u32(a(16) + 4 * k)), d(0x18), needs(), (ab(4) + ab(5)) & 0xff));
            if (v < least) { least = r.edi = u32(v); wd(0x14, j); }
          };
          let st1 = false;
          for (let j = d(0x30); i16(j) < i32(d(0x20)); j = u32(j + 1)) cost(j);
          if (w(0x14) === 0xffff) {
            h('5e30');
            st1 = true;
            for (let j = 0; w(0x14) === 0xffff && i16(j) < i16(w(0x30)); j = u32(j + 1)) cost(j);
            if (w(0x14) === 0xffff) { h('5ea5'); break; }
          }
          r.esi = d(0x14);
          wd(0x2c, c.X(ALL, 0x24, d(0x14)));
          let best = -500000;
          wd(0x28, NONE);
          wd(0x34, best);
          wd(0x1c, 0);
          r.ebx = u32(best);
          if (i16(a(2)) > 0) {
            wd(0x24, a(1));
            for (let i = 0; i16(i) < i16(a(2)); wd(0x24, r.esi = u32(d(0x24) + 4))) {
              look: {
                if (c.x(a(18), 0x24, i) !== 0) break look;
                const p = m.u32(d(0x24));
                r.edi = p;
                if (p === 0) break look;
                let x = r.esi = c.X(CAND, 0x24, i);
                if (x === 0) {
                  h('5f29');
                  const g = r.ebx = group(p);
                  x = sums(p, g, 0x44, 4);
                  c.A(0x0061a2a0, CAND, x, i, 1);
                  r.ebx = d(0x34);
                }
                if (c.a(0x00774d60, x, d(0x2c), needs(), (b(0x18) + 1) & 0xff) === 0) break look;
                h('5fc0');
                const k = i16(w(0x14)), q = u32(a(12) + 8 * k), v13 = i8(m.u8(u32(a(13) + k)));
                const v = i32(c.A(0x006861d0, p, m.u16(u32(a(3) + 2 * k)), a(7), a(8), a(10), a(9), NONE, m.u32(q), m.u32(u32(q + 4)),
                  v13, v13 < 0 ? NONE : 0, a(14), m.u16(u32(a(15) + 2 * k)), 0));
                if (v > best) { best = v; r.ebx = u32(v); wd(0x34, v); wd(0x28, d(0x1c)); }
              }
              i = u32(d(0x1c) + 1);
              wd(0x1c, i);
            }
          }
          if (i16(w(0x28)) > -1) {
            h('604c');
            const at4 = r.esi = u32(4 * i16(w(0x14)));
            drop(m.u32(u32(a(6) + at4)));
            const q = r.edi = u32(a(1) + 4 * i16(w(0x28)));
            m.w32(u32(a(6) + at4), m.u32(q));
            m.w32(u32(a(16) + at4), best);
            taken(1, d(0x28), 1);
            const g = r.ebx = group(m.u32(q));
            r.edi = q;
            const x = (() => {
              const y = r.esi = c.A(NEW, null, 8);
              wd(0x44, y);
              state(5);
              if (y !== 0) {
                r.ebx = g === 0 ? 0 : m.u32(u32(g + 0x10));
                r.edi = m.u32(q);
                m.w32(y, 0); m.w8(u32(y + 4), 0);
                c.A(0x00774f30, y, r.edi, a(8), a(17), r.ebx);
              }
              state(2);
              return y;
            })();
            if (x === 0) { h('622e'); out = true; break; }                    // untested
            c.A(0x00774950, SUMS, d(0x2c), x);
            c.A(0x0061a2a0, ALL, x, d(0x14), 1);
            continue;
          }
          r.esi = d(0x14);
          if (i32(d(0x3c) - d(0x40)) > 0xc) {
            h('614c');
            const k = i16(w(0x14));
            if (i16(a(2)) > 0) {
              const p = m.u32(u32(a(6) + 4 * k));
              for (let i = 0; i < i16(a(2)); i++) {
                r.ebx = i;
                r.edi = a(1);
                if (m.u32(u32(a(1) + 4 * i)) === p) { h('6170'); taken(0, i, 1); break; }
              }
            }
            wb(0x13, b(0x13) + 1);
            m.w32(u32(a(6) + 4 * k), 0);
            m.w32(u32(a(16) + 4 * k), 0);
            c.A(0x00774950, SUMS, d(0x2c), 0);
            c.A(0x0061a2a0, ALL, 0, d(0x14), 1);
            continue;
          }
          h('61c4');
          wb(0x13, b(0x13) + 1);
        }
        if (out) break;
      }
      if (!out) r.ebx = 0;
      const p = d(0x48);
      if (p !== 0) { c.A(FREE, null, p); wd(0x4c, 0); }
      state(0);
      c.A(0x00725a70, CAND);
      wd(0x7c, NONE);
      c.A(0x00725a70, ALL);
    } finally { done(); }
  });
  // ---- clubs without a coach (days 227 and 234) ----------------------------------------

  const i16at = (m, a) => m.i16(u32(a));
  // the first of a club's teams (vf 0x24 of the list +0x58, +0x60 of them) or 0
  const firstOf = (c, m, x) => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : (c.r.eax = 0));

  // 0067aa20 (a club, a word; ret 8): 1 when it is at least so big (+0xcc),
  // has nobody in charge and no match in the way
  def(0x0067aa20, 2, 'u8', (R, t, x, n) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: x });
    const c = caller(R, u32(E - 4), r);
    if (x === 0 || m.u32(u32(x + 0x88)) === 0 || m.i32(u32(x + 0xcc)) < i16(n)) return no8(r.eax);
    if (c.A(0x00753030, x) !== 0) { h('aa49'); return no8(r.eax); }
    if (m.i8(u32(x + 0x60)) > 0 && c.X(u32(x + 0x58), 0x24, 0) !== 0) {
      h('aa61');
      const team = c.under([1], () => c.A(0x004027d0, x, 0));
      if (c.A(0x0074f5b0, team, 1) !== 0) return no8(r.eax);
    }
    return lo(r.eax, 1);
  });
  // 006798a0 (a person; ret 4): an entry (0x28 bytes, kind 0x10) for him
  def(0x006798a0, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, {}));
    const x = c.A(NEW, null, 0x28);
    m.w8(x, 0x10); m.w16(u32(x + 2), 0); m.w32(u32(x + 4), 0); m.w32(u32(x + 0xc), 0); m.w16(u32(x + 0x10), 0xffff);
    m.w32(u32(x + 0x14), m.u32(u32(p + 8)));
    for (const k of [0x18, 0x1c, 0x20]) m.w32(u32(x + k), NONE);
    m.w8(u32(x + 0x24), 0); m.w8(u32(x + 0x27), 0); m.w32(u32(x + 8), 0); m.w8(u32(x + 0x26), 1);
    return x;
  });
  // 00620c30 (a person, a club, a byte; ret 0xc): has he a note (vf 0xa4) of
  // this kind about the club
  def(0x00620c30, 3, 'u8', (R, t, p, x, k) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    p = u32(p);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: p });
    r.ebx = lo(r.ebx, 0);
    const c = caller(R, u32(E - 0x10), r);
    m.w8(I, 0);
    if (i8(c.x(vb(m, p, 4), 0xa8)) <= 0) return no8(r.eax);
    r.edi = u32(x);
    for (let i = 0; ;) {
      const e = c.X(vb(m, p, 4), 0xa4, m.u32(I));
      if (m.u8(u32(e + 1)) === 4 && m.u32(u32(e + 4)) !== 0 && m.u32(u32(e + 4)) === u32(x) && m.u8(e) === (k & 0xff)) { h('0cb9'); return lo(r.eax, 1); }
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
      if (i8(i) >= i8(c.x(vb(m, p, 4), 0xa8))) return no8(r.eax);
    }
  });
  // 00613990 (a club; ret 4): the club of its row in a table (0x44 a row,
  // the number at +0x28), 0 without one
  def(0x00613990, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    if (x === 0) return 0;                                                   // untested
    const id = m.i32(u32(x + 8));
    if (id < 0 || id > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8))) return 0;  // untested
    const rows = m.u32(u32(t + 8));
    if (rows === 0) return 0;                                                // untested
    const p = u32(u32(Math.imul(id, 0x44)) + rows);
    if (p === 0 || u32(p + 0x28) === 0) return 0;                            // untested
    const n = m.u32(u32(p + 0x28));
    return u32(C(R, E, regs(R, {}), 0x004047b0, CLUBS, n));
  });

  // 006849b0 (thiscall on a coach; a team; ret 4): what he is worth to it;
  // the reasons against are numbers near -10000
  def(0x006849b0, 1, 'i32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); x = u32(x);
    save(R, u32(E - 0x1c), 'ebp', 'esi');
    if (x === 0) return u32(-10000);                                         // untested
    const r = regs(R, { ebp: x, esi: t });
    const c = caller(R, u32(E - 0x28), r);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v), K = a => f64(m, a);
    wd(0x18, 0); wd(0x1c, 0);
    saveReg(R, u32(E - 0x28), 'ebx');
    m.w8(u32(S + 0x30), 0);
    m.w8(u32(S + 0x13), 0);
    const k1 = m.u8(0x00d0d310);
    c.A(PART, null, k1);
    const part = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d315)));
    r.ebx = part;
    if (c.A(0x0074d2f0, x) !== 0) wd(0x18, c.A(0x0074d2f0, x));
    const v = () => vb(m, t, 4);
    if (c.A(0x00722050, v()) !== 0) { h('4a2a'); return u32(-10010); }
    saveReg(R, u32(E - 0x2c), 'edi');
    c.esp = S;
    const club = () => c.A(0x007ce5c0, v());
    const p = club() !== 0 ? (r.edi = club()) : 0;
    if (p !== 0) {
      const boss = m.u32(u32(x + 0x1c));
      if (boss !== 0 && c.a(0x00753250, boss, p) !== 0) { h('4a7a'); return u32(-10003); }
      if (c.X(p, 0x84) !== 0) {
        const n = i32(c.A(DAYS, DATE, c.X(p, 0x8c)));
        if (n < 0x15e && n > -1) { h('4ab8'); return u32(-10010); }
        const y = c.X(p, 0x84);
        if (i16at(m, y + 0x48) >= i16at(m, x + 0x48) + 0x2ee) { h('4ae3'); return u32(-10017); }
      }
      if (part !== 0 && c.A(0x00722030, p) !== 0) {
        const q = c.under([x, 0x34], () => c.A(0x00722030, p));
        if (c.a(0x00620c30, part, q, x, 0x34) !== 0) { h('4b17'); return u32(-10013); }
      }
    }
    if (c.X(v(), 0x90) !== 0) c.X(v(), 0x90);
    if (c.X(v(), 0x90) !== 0 && c.A(0x0074d2f0, c.X(v(), 0x90)) !== 0) { h('4b89'); wd(0x1c, c.A(0x0074d2f0, c.X(v(), 0x90))); }
    const keep = q => { r.edi = u32(q); wd(0x14, q); };
    keep(Math.imul(i16(c.X(t, 0)), 50));
    w64(m, u32(S + 0x24), i32(r.edi));
    const y = i16(c.X(t, 0xc));
    wd(0x20, y);
    if (y * K(0x00beda10) > f64(m, u32(S + 0x24))) { h('4be3'); keep(i16(c.X(t, 0xc))); }
    const mine = m.u8(d(0x18) !== 0 ? u32(d(0x18) + 0xa4) : u32(S + 0x13));
    r.ebx = lo(r.ebx, mine);
    let his;
    if (d(0x1c) !== 0) his = m.u8(u32(d(0x1c) + 0xa4));
    else {
      h('4c17');
      if (c.X(v(), 0x60) !== 0) m.w8(u32(S + 0x30), m.u8(u32(c.X(v(), 0x60) + 0xa4)));
      his = m.u8(u32(S + 0x30));
    }
    if (his !== mine) {
      const far = i8(his) - i8(mine);
      const less = (ra, k) => keep(i32(r.edi) - i16(ftolAt(R, S, ra, i32(d(0x14)) * K(k))));
      if (far === 1) { h('4c73'); less(0x00684c82, 0x00bee850); } else if (far === 2) { h('4c5d'); less(0x00684c6c, 0x00ae87d8); }
    }
    const nat = c.A(0x0074d2f0, x);
    const tongue = m.u8(u32(nat + 0x9c)) > 0 ? c.X(u32(nat + 0x94), 0x24, 0) : 0;
    if (i8(c.x(v(), 0x1c, tongue, 1)) < 0xa) {
      let ok = false;
      if (c.x(v(), 0x140) !== 0) {
        const n = m.u16(u32(c.A(0x0074d2f0, x) + 0xbc));
        r.edi = lo16(r.edi, n);
        ok = i16(c.X(t, 8)) > i16(n);
      }
      if (!ok) { h('4cf9'); return u32(-10001); }
      h('4cf4');
    }
    if (c.a(0x007225c0, null, c.X(v(), 0x9c)) === 0) { h('4d29'); return u32(-10002); }
    const boss = () => (r.edi = m.u32(u32(x + 0x1c)));
    const likes = (f, k, ra, s) => {
      if (boss() === 0 || c.a(f, r.edi, club()) === 0) return;
      boss();
      const n = i8(c.A(f, r.edi, club()));
      wd(0x30, n);
      wd(0x14, i32(d(0x14)) + s * ftolAt(R, S, ra, n * (i32(d(0x14)) * f32(m, k))));
    };
    likes(0x00752dd0, 0x00bfd98c, 0x00684d90, -1);
    likes(0x00752d70, 0x00bfdd08, 0x00684dec, 1);
    r.esi = c.X(v(), 0x60);
    if (r.esi !== c.A(0x0074d2f0, x)) { h('4e0e'); wd(0x14, i32(d(0x14)) - i16(ftolAt(R, S, 0x00684e1d, i32(d(0x14)) * K(0x00ab6c28)))); }
    return d(0x14);
  });
  // 00684ee0 (thiscall on the coaches' manager; a team; ret 4): the best of
  // those out of work (+0x48 of them, 0x14 bytes each)
  def(0x00684ee0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); x = u32(x);
    saveReg(R, u32(E - 0x14), 'ebx');
    m.w32(u32(E - 0x10), -250000);
    m.w32(u32(E - 0xc), 0);
    if (x === 0) return 0;                                                   // untested
    m.w32(u32(E - 8), m.u32(PEOPLE));
    const n = m.i32(u32(t + 0x48));
    saveReg(R, u32(E - 0x18), 'ebp');
    let e = m.u32(u32(m.u32(u32(t + 0x4c)) + 0x3c));
    if (e === 0 || n <= 0) return 0;                                         // untested
    save(R, u32(E - 0x18), 'esi', 'edi');
    const r = regs(R, { ebx: x, ebp: e }), out = { esi: r.esi, edi: r.edi };
    const c = caller(R, S, r);
    m.w32(u32(E + 4), n);
    for (let k = n; k !== 0; m.w32(u32(E + 4), --k), e = r.ebp = u32(e + 0x14)) {
      const l = m.u32(m.u32(u32(E - 8))), id = m.u32(e);
      const q = i32(id) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : 0;
      const p = r.esi = c.A(0x00722010, q);
      if (p === 0) continue;
      const v = () => vb(m, p, 4);
      if (c.A(0x00722010, v()) === 0) continue;
      if (c.X(v(), 0x90) !== 0) {
        h('4f88');
        const cl = r.edi = c.X(v(), 0x90);
        if (cl !== 0 && c.X(v(), 0xe4, cl) !== 0) c.X(v(), 0xe4, cl);
      }
      if (c.a(0x00723610, v(), x, 1, 1) !== 0 && i16(c.X(p, 8)) < 0x109a) continue;
      const w = m.i16(u32(x + 0x48));
      r.edi = lo16(r.edi, w);
      const g = i16(c.X(p, 0xc));
      m.w32(u32(S + 0x1c), g);
      m.w32(u32(S + 0x1c), w);
      if (w * f64(m, 0x00beebd8) < g) continue;
      const val = i32(c.A(0x006849b0, p, x));
      if (m.i32(u32(S + 0x10)) >= val) continue;
      h('5033');
      m.w32(u32(S + 0x10), val);
      m.w32(u32(S + 0x14), p);
    }
    const p = m.u32(u32(S + 0x14));
    if (p === 0) return 0;
    h('5057');
    Object.assign(r, out);
    c.esp = u32(E - 0x18);
    return c.A(0x007ce5c0, vb(m, p, 4));
  });
  // 00685440 (thiscall on a club's staff of notes; the best so far, a flag;
  // ret 8): who is wanted by the club already (its notes of kind 0x32) when
  // he is worth more
  def(0x00685440, 2, 'u32', (R, t, best, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x58);
    t = u32(t);
    const done = seh(R, E, 0x00a6b648);
    try {
      saveReg(R, u32(E - 0x4c), 'ebp');
      let i = i8(m.u8(u32(t + 0x6c)) - 1);
      m.w32(u32(S + 0x18), 0);
      m.w8(u32(S + 0x10), i);
      if (i < 0) { h('5605'); return 0; }
      save(R, u32(E - 0x4c), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: t });
      const c = caller(R, S, r);
      const all = (flag & 0xff) !== 0;
      for (; i >= 0; m.w8(u32(S + 0x10), --i)) {
        const e = r.edi = c.X(u32(t + 0x64), 0x1c, m.u32(u32(S + 0x10)));
        if (m.u8(e) !== 0x32 || m.u8(u32(e + 2)) === 0) continue;
        h('5497');
        const who = r.ebx = m.u32(u32(e + 4));
        if (who === 0) continue;                                             // untested
        const p = r.esi = c.A(0x007220b0, who);
        if (p === 0 || c.x(vb(m, p, 4), 0x140) === 0) continue;
        const f = firstOf(c, m, t);
        if (all) h('54da'); else h('54ff');
        const v = i32(all ? c.A(0x006849b0, p, f) : c.A(0x0067c630, p, f, 0x10, 0));
        m.w32(u32(S + 0x14), v);
        const w = ftolAt(R, S, 0x00685531, v * f64(m, 0x00adb570));
        if (w > m.i32(u32(best))) { h('5539'); m.w32(u32(best), w); m.w32(u32(S + 0x18), who); continue; }
        if (all || c.x(vb(m, p, 4), 0x140) === 0) continue;
        no(0x00685568);
      }
      return m.u32(u32(S + 0x18));
    } finally { done(); }
  });
  // 0069c820 (thiscall on the coaches' manager; the best so far, a team, a
  // flag; ret 0xc): the best of all who are in work or not
  def(0x0069c820, 3, 'u32', (R, t, best, x, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    x = u32(x);
    save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: 0, edi: 0 });
    const c = caller(R, S, r);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    wd(0x1c, 0);
    const k1 = m.u8(0x00d0d30d);
    wd(0x14, 0); wd(0x18, 0);
    const part = r.ebx = c.A(PART, null, k1);
    wd(0x24, part);
    const other = r.esi = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d314)));
    wd(0x10, 0);
    const all = (flag & 0xff) !== 0;
    if (!all) {
      const cl = c.A(0x0074d2e0, x);
      wd(0x14, cl);
      if (cl === 0) return 0;                                                // untested
      if (other !== 0) { h('c88a'); wd(0x10, c.A(0x00613990, other, cl)); }
    }
    for (let i = 0; i16(i) < m.i16(u32(part + 0x10)); wd(0x18, ++i)) {
      r.ebp = 0; r.edi = i; r.ebx = part;
      const e = c.X(u32(part + 8), 0x24, i);
      if (e === 0) continue;                                                 // untested
      const b = r.ebx = c.A(0x007ce5c0, vb(m, e, 4));
      if (b === 0 || b === d(0x10)) continue;
      const p = r.esi = c.A(0x007220b0, b);
      if (p === 0) continue;
      const q = r.edi = c.A(0x00722010, vb(m, p, 4));
      if (q === 0) continue;                                                 // untested
      const v = () => vb(m, q, 4);
      if (!all && c.x(v(), 0x140) !== 0 && c.X(v(), 0x98) !== 0) {
        const a = c.A(0x00754570, c.X(v(), 0x98));
        r.ebp = lo16(r.ebp, a);
        if (i16(a) > i16(c.A(0x00754570, d(0x14)))) continue;
      }
      r.ebp = x;
      if (c.a(0x00723610, vb(m, p, 4), x, 1, 1) !== 0 && i16(c.X(p, 8)) < 0xcb2) continue;
      const w = m.i16(u32(x + 0x48));
      r.ebp = lo16(x, w);
      const g = i16(c.X(p, 0xc));
      wd(0x20, g);
      wd(0x20, w);
      if (w * f64(m, 0x00beebd8) < g) continue;
      let val;
      if (all) { h('c9dc'); val = c.A(0x006849b0, p, x); } else {
        h('c9ea');
        if (i32(c.A(0x00697b00, q, d(0x14), 0x10, NONE, NONE, 0, 0)) < -5000) continue;
        val = c.A(0x0067c630, p, x, 0x10, 0);
      }
      if (i32(val) <= m.i32(u32(best))) continue;
      h('ca1f');
      m.w32(u32(best), val);
      wd(0x1c, b);
    }
    return d(0x1c);
  });
  // 006a15d0 (thiscall on the coaches' manager; no argument): every club
  // that may look for a coach (0067aa20): the best one out of work, on its
  // own list or of all gets an offer; one of four times the talk about it
  def(0x006a15d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t);
    const all = m.u32(0x00d54ef4);
    saveReg(R, u32(E - 0x18), 'esi');
    m.w32(u32(S + 0x10), t);
    if (all === 0) return;                                                   // untested
    const n0 = m.i32(u32(m.u32(all) + 8));
    saveReg(R, u32(E - 0x1c), 'ebp');
    m.w32(u32(S + 0x14), 0);
    if (n0 <= 0) return;                                                     // untested
    save(R, u32(E - 0x1c), 'ebx', 'edi');
    const r = regs(R, { esi: t, ebp: 0 });
    const c = caller(R, S, r);
    const VAL = u32(S + 0x18);
    const clubs = () => m.u32(0x00d54ef4), many = () => m.i32(u32(m.u32(clubs()) + 8));
    for (let i = 0; i < many(); m.w32(u32(S + 0x14), ++i)) {
      r.ebp = i;
      const l = clubs();
      r.esi = t;
      const x = r.edi = i < m.i32(u32(l + 0x14)) ? c.X(u32(l + 0xc), 0x24, i) : i < many() ? c.X(m.u32(l), 0x24, i) : 0;
      if (x === 0 || c.a(0x0067aa20, t, x, 0x32) === 0) continue;
      if (m.i8(u32(x + 0x60)) <= 0) continue;                                // untested
      r.ebx = u32(x + 0x58);
      const first = () => firstOf(c, m, x);
      if (c.X(r.ebx, 0x24, 0) === 0) continue;                               // untested
      let who = r.esi = c.A(0x00684ee0, t, first());
      if (who === 0) continue;                                               // untested
      h('168e');
      if (c.X(who, 0x84) !== 0) {
        r.ebp = first();
        if (c.X(who, 0x84) === r.ebp) { h('1817'); continue; }               // untested
      }
      const man = r.ebp = c.A(0x00722010, who);
      if (man === 0) { h('1833'); return; }                                  // untested
      m.w32(VAL, c.A(0x006849b0, man, first()));
      const own = r.ebp = c.A(0x00685440, m.u32(u32(first() + 0x1c)), VAL, 1);
      const any = c.A(0x0069c820, t, VAL, first(), 1);
      if (any !== 0) { h('1743'); who = any; } else if (own !== 0) { h('174b'); who = own; }
      r.esi = who;
      const deals = () => m.u32(u32(t + 0x6c));
      if (c.A(0x006c6060, deals(), who, first(), 0) !== 0) { h('1773'); continue; }
      r.ebx = t;
      const e = c.A(0x006798a0, t, who);
      const team = c.under([e, NONE], () => c.A(0x004027d0, x, 0));
      c.A(0x006da2c0, deals(), who, team, e, NONE);
      const o = r.ebx = c.A(0x006c6060, deals(), who, c.under([0], () => c.A(0x004027d0, x, 0)), 0);
      if (o === 0) { h('17b4'); continue; }
      m.w8(u32(S + 0x1c), m.u8(u32(o + 0x18)));
      if (c.a(0x007225c0, null, m.u32(u32(S + 0x1c))) === 0) continue;       // untested
      if (c.A(RAND, RNG, 4) !== 0) continue;
      h('17de');
      if (c.a(0x007225c0, null, c.X(who, 0x9c)) === 0) continue;             // untested
      h('17f5');
      m.w8(u32(S + 0x20), m.u8(u32(o + 0x18)));
      const k = m.u32(u32(S + 0x20));
      const tm = c.under([k, 0], () => c.A(0x004027d0, x, 0));
      c.A(0x00693610, t, who, tm, k, 0);
    }
  });
  // ---- a competition is over: the clauses that waited for it ---------------------------------

  // 0062c930, 0062ca20, 0062cb10 (a person, his club, his contract there;
  // ret 0xc): the talk about it (kind 0x27), the contract's clause used, and
  // who is in charge valued by him for it
  const clause = (addr, kind) => def(addr, 3, 'none', (R, t, p, x, k) => {
    const m = R.m, E = R.sp;
    p = u32(p); x = u32(x); k = u32(k);
    save(R, E, 'esi');
    if (p === 0) return;                                                     // untested
    save(R, u32(E - 4), 'edi');
    if (x === 0) return;                                                     // untested
    save(R, u32(E - 8), 'ebp');
    if (k === 0) return;                                                     // untested
    save(R, u32(E - 0xc), 'ebx');
    const r = regs(R, { esi: p, edi: x, ebp: k });
    const c = caller(R, u32(E - 0x10), r);
    const part = r.ebx = c.A(PART, null, m.u8(0x00d0d315));
    const who = o => c.A(0x007ce5c0, vb(m, o, 4));
    const q = c.under([x, 0x27, kind, 0], () => who(p));
    c.A(0x00621f90, part, q, x, 0x27, kind, 0);
    c.A(0x00764ef0, k, 8, 0);
    const boss = () => c.A(0x0074f5b0, x, 1);
    if (boss() === 0 || who(boss()) === 0) return;
    h('c9bc');
    const b = r.edi = boss();
    r.ebx = m.u32(vb(m, p, 4));
    const v = c.X(vb(m, p, 4), 0x17c, 0), n = lo16(v, i8(v) * 5);
    const y = c.under([n], () => who(b));
    c.X(vb(m, p, 4), 0x1c0, y, n);
  });
  clause(0x0062c930, 0x2e);
  clause(0x0062ca20, 0x30);
  clause(0x0062cb10, 0x2f);

  // 00631680 (thiscall; a competition; ret 4): every player of the clubs in
  // it: his notes (vf 0xa4) of the kinds 0x3c, 0x3e and 0x3f told as above
  // and taken out. (The place in the list of all goes on from the number
  // of the club's last player: a slot used twice; kept)
  def(0x00631680, 1, 'none', (R, t, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); comp = u32(comp);
    m.w32(u32(S + 0x14), t);
    if (comp === 0) return;                                                  // untested
    save(R, u32(E - 0x10), 'ebx', 'esi');
    const r = regs(R, { esi: 0 });
    const c = caller(R, u32(E - 0x18), r);
    const part = r.ebx = c.A(PART, null, m.u8(0x00d0d30d));
    m.w32(u32(S + 0x1c), part);
    if (m.i16(u32(part + 0x10)) <= 0) return;                                // untested
    save(R, u32(E - 0x18), 'ebp', 'edi');
    c.esp = S;
    const J = u32(S + 0x10), K = u32(S + 0x18);
    for (let i = 0; i16(i) < m.i16(u32(part + 0x10)); i = u32(i + 1)) {
      r.esi = i;
      const e = c.X(u32(part + 8), 0x24, i);
      if (e === 0) continue;                                                 // untested
      const b = c.A(0x007ce5c0, vb(m, e, 4));
      if (b === 0) continue;
      const x = r.ebp = c.X(b, 0x90);
      if (x === 0) continue;                                                 // untested
      const cl = c.A(0x0074d2e0, x);
      if (cl === 0 || m.u32(u32(cl + 0x9c)) !== comp) continue;
      h('1724');
      m.w32(J, 0);
      for (let j = 0; i16(j) < m.i16(u32(x + 0x64)); m.w32(J, ++j)) {
        const o = r.edi = c.X(u32(x + 0x5c), 0x24, j);
        if (o === 0) continue;                                               // untested
        const p = r.esi = c.A(0x00722030, vb(m, o, 4));
        if (p === 0) continue;                                               // untested
        const k = r.edi = c.X(vb(m, o, 4), 0xe4, x);
        if (k === 0) continue;                                               // untested
        const v = () => vb(m, p, 4);
        m.w8(K, 0);
        if (i8(c.x(v(), 0xa8)) <= 0) continue;
        for (;;) {
          const n = r.ebx = m.u32(K);
          const kind = m.u8(c.X(v(), 0xa4, n));
          const f = kind === 0x3c ? 0x0062c930 : kind === 0x3e ? 0x0062ca20 : kind === 0x3f ? 0x0062cb10 : 0;
          if (f !== 0) { h('17d0:' + kind.toString(16)); c.A(f, t, p, x, k); c.A(0x007616d0, p, n); }
          const next = (m.u8(K) + 1) & 0xff;
          r.ebx = lo(n, next);
          m.w8(K, next);
          if (i8(next) >= i8(c.x(v(), 0xa8))) break;
        }
        r.ebx = part;
      }
      i = m.u32(J);
    }
  });
  // ---- a match to be played: the edge of the home side -----------------------------------

  // 00428b96 (the rest of 00428b70, game-day-mb.js; the MATCH, its E): +0xa0f50
  // from 1 on: 5 more for two competitions; in a league the ground: how far
  // the crowd (+0x20 of what vf +0x114 gives, +0x5e0 on) fills it (+0x60, 50 at
  // least), times a weight by the nation; -10 .. 10. eax as it is left
  function homeEdge(R, mt) {
    const m = R.m, E = R.sp, S = u32(E - 0x14), EDGE = u32(mt + 0xa0f50), W = u32(S + 0xc);
    const r = regs(R, { esi: u32(mt) });
    const c = caller(R, S, r);
    const comp = () => m.u32(u32(mt + 0x18)), nation = () => m.u32(u32(comp() + 0x4c));
    const K = a => f64(m, a);
    let w = 0x00adb800;
    for (const [id, k] of [[0x301, 0x00adb808], [0x2fc, 0x00adb650], [0x2f5, 0x00adb608]]) {
      if (nation() !== 0 && c.X(nation(), 8) === id) { h('8b96:' + id.toString(16)); w = k; break; }
    }
    w64(m, W, K(w));
    if (c.X(comp(), 8) === 0x20 || c.X(comp(), 8) === 0x21) { h('8c24'); m.w32(EDGE, m.u32(EDGE) + 5); } else if (nation() !== 0) c.X(nation(), 8);
    if (c.x(comp(), 0x1c, 1) === 0) { h('8c37'); return r.eax; }
    let x = c.X(comp(), 0x114);
    if (x === 0) return 0;                                                   // untested
    x = r.eax = u32(x + 0x5e0);
    if (x === 0) return 0;                                                   // untested
    const size = m.i32(u32(x + 0x60));
    let n;
    if (size < 0x32) {
      h('8c6b');
      m.w32(u32(S + 4), 0x32 - size);
      m.w32(u32(S + 8), 0x32);
      n = ftolAt(R, S, 0x00428c8e, (0x32 - size) * f64(m, W) + m.i32(u32(x + 0x20)));
    } else { h('8c90'); n = m.i32(u32(x + 0x20)); m.w32(u32(S + 8), size); }
    m.w32(u32(S + 4), n);
    n = i32(m.u32(EDGE) + ftolAt(R, S, 0x00428cb2, (f64(m, W) - n / m.i32(u32(S + 8))) * K(0x00adb7d8)));
    m.w32(EDGE, n);
    if (n < -10) { h('8cc7'); n = -10; m.w32(EDGE, n); } else {
      if (n > 10) { h('8cdc'); n = 10; }
      m.w32(EDGE, n);
    }
    return u32(n);
  }
  // ---- rounds of a cup, places of a table ---------------------------------------------------

  // 0088a930 (vf +0xcc of ITA_CUP: a round, its record or 0, a byte or 0;
  // ret 0xc): nine rounds; of one: legs, the kind of what it leads to
  def(0x0088a930, 3, 'u8', (R, t, k, x, n) => {
    const m = R.m, E = R.sp;
    x = u32(x); n = u32(n);
    if (n !== 0) m.w8(n, 9);
    if (x === 0) return lo(n, 1);
    saveReg(R, u32(E - 4), 'esi');
    const i = i8(k);
    if (i < 0 || i > 8) return no8(n);                                       // untested
    h('a95e:' + i);
    // where the word (0: 1), the number and the byte (0: 1, -1: 0) stand
    const [wAt, yAt, bAt] = [[0, 0x0088a96b, -1], [0, 0x0088a97f, 0], [0x0088a990, 0x0088a995, 0], [0x0088a9a6, 0x0088a9ab, 0], [0x0088a9c6, 0x0088a9bc, 0],
      [0x0088a9dc, 0x0088a9d2, 0]][i] || [0x0088a9f3, 0x0088a9e8, 0x0088a9ef];
    const w = wAt ? imm(wAt, 2) : 1, y = imm(yAt, 4), b = bAt > 0 ? imm(bAt) : bAt + 1;
    m.w16(x, w); m.w32(u32(x + 4), y); m.w8(u32(x + 8), b); m.w8(u32(x + 9), 0);
    return 1;
  });
  // 007e0cf0 (LEAGUE_STAGE vf +0x18; the same three; ret 0xc): what a place in
  // the table means
  def(0x007e0cf0, 3, 'u8', (R, t, k, x, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x); n = u32(n);
    save(R, E, 'esi', 'edi');
    const row = () => m.u32(u32(t + 0x24));
    if (n !== 0) m.w8(n, m.u8(u32(row() + 0xb)));
    if (x === 0) return 1;
    save(R, u32(E - 8), 'ebx');
    const i = i8(k), all = m.i8(u32(row() + 0xb));
    if (i < 0 || i >= all) { h('0e26'); return 0; }                          // untested
    let v = 0;
    if (i !== 0) {
      const r = regs(R, { esi: x, edi: t, ebp: i });
      r.ebx = lo(r.ebx, i);
      const c = caller(R, u32(E - 0x10), r);
      save(R, u32(E - 0xc), 'ebp');
      m.w32(u32(E + 4), i);
      const comp = () => m.u32(u32(t + 0x18)), up = () => m.i8(u32(row() + 0x14)), size = () => m.i8(u32(row() + 0xb));
      if (i < div(all, 6)) v = 0xb;
      else if (i < m.i8(u32(row() + 0x11)) && row() !== 0 && (m.u8(u32(row() + 0xc)) & 2) !== 0 && comp() !== 0 && i8(c.x(comp(), 0x60)) > 0) v = 3;
      else if (c.x(comp(), 0x60) === 0 && i < 6) v = 0xa;
      else {
        m.w32(u32(E + 0xc), size());
        if (i < div(size(), 2)) v = 4;
        else if (i >= size() - up()) v = 5;
        else if (i - 2 >= size() - up()) v = 6;                              // untested
        else v = size() * f64(m, 0x00ae87d8) > i ? 7 : 9;
      }
      h('0e0d:' + v);
    }
    m.w8(u32(x + 8), v);
    m.w16(x, 1); m.w32(u32(x + 4), NONE); m.w8(u32(x + 9), 0);
    return 1;
  });
  // 007af130 (thiscall on the rules; a byte; ret 4): the one with the number
  // (+0x2d) or 0
  def(0x007af130, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x14)) > 0) r.esi = u32(t + 0xc);
    for (let i = 0; i < m.i8(u32(t + 0x14)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      const x = c.X(u32(t + 0xc), 0x24, m.u32(I));
      if (m.u8(u32(x + 0x2d)) === (k & 0xff)) return x;
    }
    return 0;                                                                // untested
  });

  // ---- moves ----------------------------------------------------------------------------------

  // 006d8b50 (thiscall on the moves; a player, a club, -; ret 0xc): an offer
  // for nothing made (0x58 bytes, 00719e40) and put in (006d6700); -1 for
  // one who is no player
  def(0x006d8b50, 3, 'u32', (R, t, who, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    const done = seh(R, E, 0x00a6dd5b);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t });
      const c = caller(R, u32(E - 0x1c), r);
      const o = r.esi = c.A(NEW, null, 0x58);
      m.w32(u32(E - 0x10), o);
      m.w32(u32(E - 4), 0);
      if (o !== 0) { c.A(0x00719e40, o); m.w32(o, 0x00afcabc); m.w8(u32(o + 0x54), 0); }
      r.edi = who;
      m.w32(u32(E - 4), NONE);
      if (c.A(0x007220f0, who) === 0) { h('8bb3'); return NONE; }            // untested
      m.w32(u32(o + 4), who); m.w32(u32(o + 8), club); m.w32(u32(o + 0x14), 0);
      return c.A(0x006d6700, t, o, 0);
    } finally { done(); }
  });
  // 00583f90 (vf +0x50 of TRANSFER_OFFER_CONFIRMATION_NEWS; -; ret 4): the
  // offer it is about, still open (state 0xb .. 0xd): confirmed (006c63a0,
  // 006d13f0), or gone to the next step (006d7270)
  def(0x00583f90, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    const man = c.A(PART, null, m.u8(0x00d0d312));
    const mark = k => {
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
      m.w8(u32(t + 0x1c), k); m.w8(u32(t + 0x1d), 2);
    };
    r.ebp = man;
    mark(0xff);
    const o = r.edi = c.A(0x006c3330, man, m.u32(u32(t + 0x34)));
    if (o === 0) { h('4030'); return lo(r.eax, 1); }                         // untested
    const k = m.u8(u32(o + 0x24));
    if (k !== 0xb && k !== 0xc && k !== 0xd) { h('3fd1'); return lo(r.eax, 1); }   // untested
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    const by = () => m.u32(u32(t + 0x2c));
    r.ebx = u32(t + 0x40);
    if (c.a(0x006c63a0, man, o, by(), u32(t + 0x3e), u32(t + 0x40)) !== 0) {
      h('3fec');
      c.A(0x006d13f0, man, o, by(), m.u16(u32(t + 0x3e)), u32(t + 0x40), 1);
      mark(0xc);
    } else { h('4017'); c.A(0x006d7270, man, o, by()); mark(4); }
    return lo(r.eax, 1);
  });
  // 0064caf0 (vf 0 of the message 0064cb10 ends; a flag; ret 4)
  def(0x0064caf0, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    c.A(0x0064cb10, t);
    if ((flag & 1) !== 0) c.A(DELETE, null, t);
    return u32(t);
  });
  // 0079a830 (thiscall on one's notes): those about his club out (vf 0x10)
  const his = () => new Set(imms(0x0079a867, 4, 32));
  def(0x0079a830, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    saveReg(R, u32(E - 8), 'esi');
    if (m.u8(u32(t + 8)) === 0) return;
    const about = his();
    m.w8(I, m.u8(u32(t + 8)) - 1);
    if (m.i8(I) < 0) return;                                                 // untested
    saveReg(R, u32(E - 0xc), 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    do {
      const i = r.edi = m.u32(I);
      const e = c.X(t, 0x1c, i);
      if (e === 0) return;                                                   // untested
      if (about.has(m.u8(e))) { h('a8e6'); c.X(t, 0x10, i, 1, 1); }
      m.w8(I, m.u8(I) - 1);
    } while (m.i8(I) >= 0);
  });
  // ---- the set-up of a match day ------------------------------------------------------------

  // 00616a10 (cdecl; two slots of matches): the greater reputation (+0x60)
  // first, then the smaller +0x63
  def(0x00616a10, 2, 'i32', (R, _, a, b) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi');
    a = m.u32(u32(a)); b = m.u32(u32(b));
    const x = m.i16(u32(a + 0x60)), y = m.i16(u32(b + 0x60));
    return u32(x !== y ? y - x : m.i8(u32(a + 0x63)) - m.i8(u32(b + 0x63)));
  });
  // 0061c970 (thiscall on MATCH_DAY; no argument): the old list of matches
  // dropped, its lists emptied, the date +0x10 from +0x18, then today's
  // (0061c430): 0 without any; sorted, each with its rules (00652ff0) and
  // its two sides' day. (Was in game-load.js with the frame filled: the
  // original leaves what the stack held at E-0x20 and E-0x1c)
  def(0x0061c970, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), SLOT = 0x00d51900;
    t = u32(t);
    const done = seh(R, E, 0x00a68216);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t });
      const c = caller(R, S, r);
      const part = k => c.A(PART, null, m.u8(k)), empty = x => c.X(x, 0x18, 1, 1);
      if ((m.u8(SLOT + 4) & 1) === 0) {
        h('c999');                                                           // untested
        m.w32(SLOT + 4, m.u32(SLOT + 4) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(SLOT, part(0x00d0d321));
        m.w32(u32(E - 4), NONE);
      }
      const media = part(0x00d0d309), old = m.u32(u32(t + 8));
      m.w32(u32(S + 0x18), media);
      m.w8(u32(t + 0x5c), 0);
      if (old !== 0) { h('c9e0'); c.X(old, 0, 1); }
      m.w16(u32(t + 0x48), 0); m.w32(u32(t + 8), 0); m.w8(u32(t + 0x70), 1); m.w8(u32(t + 0x71), 0);
      empty(u32(t + 0x24));
      r.ebp = u32(t + 0x38);
      empty(u32(t + 0x38));
      c.X(m.u32(SLOT), 0x2c);
      empty(m.u32(u32(t + 0x34)));
      empty(u32(t + 0x4c));
      empty(u32(t + 0x60));
      empty(u32(m.u32(SLOT) + 0x10));
      const D = u32(S + 0x1c);
      r.edi = DATE_VT;
      m.w32(D, DATE_VT); m.w16(u32(D + 4), 0); m.w16(u32(D + 6), 0x76c);
      m.w32(u32(E - 4), 1);
      const d = c.A(0x009957d0, u32(t + 0x18), D);
      m.w16(u32(t + 0x12), m.u16(u32(d + 6))); m.w16(u32(t + 0x10), m.u16(u32(d + 4))); m.w8(u32(t + 0x14), m.u8(u32(d + 8)));
      m.w32(u32(E - 4), NONE);
      const list = c.A(0x0061c430, t, DATE, DATE, 0);
      m.w32(u32(t + 8), list);
      if (list === 0) return no8(r.eax);
      const arr = m.u32(u32(t + 0x3c)), n = m.i16(u32(t + 0x40));
      if (arr !== 0 && n >= 2) { h('cad1'); c.A(QSORT, null, arr, n, 4, 0x00616a10); }
      const rules = part(0x00d0d327);
      m.w32(u32(S + 0x14), rules);
      const all = () => m.u32(u32(t + 8)), I = u32(S + 0x10);
      m.w32(I, 0);
      for (let i = 0; i < m.i16(u32(all() + 8)); m.w32(I, ++i)) {
        const f = r.edi = c.X(all(), 0x24, i);
        if (f === 0) continue;                                               // untested
        const g = c.A(0x00652ff0, rules, f);
        if (g !== 0 && vb(m, g, 4) !== 0) m.w32(u32(f + 0x20), vb(m, g, 4));
        for (const k of [0x10, 0x18]) {
          const x = m.u32(u32(f + k));
          m.w16(u32(x + 0xbc), m.u16(u32(f + 0x28)));
          m.w16(u32(x + 0xbe), m.u16(u32(f + 0x2a)));
        }
      }
      if (m.u16(u32(t + 0x54)) !== 0) { h('cb85'); const p = part(0x00d0d321); c.A(0x0042cb50, p, all(), u32(t + 0x38)); }
      c.A(0x00618950, t);
      c.A(0x0043b950, media);
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // ---- the matches of a league moved for television ---------------------------------------------

  // 00977310 (thiscall on a date; a day of the week; ret 4): to the nearest
  // such day (009762d0)
  def(0x00977310, 1, 'none', (R, t, day) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const now = c.A(0x00976090, t);
    if ((now & 0xffff) === (day & 0xffff)) return;
    let k = i8(now - day);
    if (k < 0) { if (k < -3) k = i8(k + 7); } else if (k > 3) k = i8(k - 7);
    h('7334');
    const d = c.A(0x009762d0, t, u32(k));
    m.w16(u32(t + 6), m.u16(u32(d + 6)));
    m.w16(u32(t + 4), m.u16(u32(d + 4)));
  });
  // 007cedd0 (thiscall on a node of 0xc; six dwords, a flag; ret 8): a copy
  // of them (or they themselves without the flag)
  def(0x007cedd0, 2, 'u32', (R, t, x, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(u32(t + 8), 0); m.w32(u32(t + 4), 0);
    if ((flag & 0xff) === 0) { h('ee25'); m.w32(t, x); return t; }           // untested
    const p = caller(R, u32(E - 4), regs(R, { esi: t })).A(NEW, null, 0x18);
    m.w32(t, p);
    if (p !== 0) for (let k = 0; k < 0x18; k += 4) m.w32(u32(p + k), m.u32(u32(x + k)));
    return t;
  });
  // 007cfa30 (thiscall on such a list: a count (byte), first +4, last +8; the
  // six, a flag; ret 8): one more at its end
  def(0x007cfa30, 2, 'u32', (R, t, x, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7aac6);
    try {
      m.w32(u32(E - 0x10), t);
      saveReg(R, u32(E - 0x14), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      const first = m.u8(t) === 0;
      let p = c.A(NEW, null, 0xc);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), first ? 0 : 1);
      if (p !== 0) p = c.A(0x007cedd0, p, x, flag);
      h(first ? 'fa50' : 'fa98');
      if (first) m.w32(u32(t + 4), p); else m.w32(u32(m.u32(u32(t + 8)) + 4), p);
      if (p === 0) return 0;                                                 // untested
      if (!first) m.w32(u32(p + 8), m.u32(u32(t + 8)));
      m.w32(u32(t + 8), p);
      m.w8(t, m.u8(t) + 1);
      return m.u32(p);
    } finally { done(); }
  });
  // a date before another: the year, the day, +8
  const before = (m, a, b) => {
    const y = m.u16(u32(a + 6)), z = m.u16(u32(b + 6)), d = m.i16(u32(a + 4)), e = m.i16(u32(b + 4));
    return y !== z ? y < z : d !== e ? d < e : m.i8(u32(a + 8)) < m.i8(u32(b + 8));
  };
  const day = (m, to, from) => {
    m.w16(u32(to + 6), m.u16(u32(from + 6))); m.w16(u32(to + 4), m.u16(u32(from + 4))); m.w8(u32(to + 8), m.u8(u32(from + 8)));
  };
  // 007d0010 (thiscall on the calendar; from, to, a nation or 0, a flag; ret
  // 0x10): the matches (of that nation or its continent; vf +0x58 of the
  // competition only with the flag) of those days, in a new list, or 0
  def(0x007d0010, 4, 'u32', (R, t, from, to, nat, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), D = u32(S + 0x14), T = u32(S + 0x20);
    t = u32(t); from = u32(from); to = u32(to); nat = u32(nat);
    const done = seh(R, E, 0x00a7aad8);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: 0, edi: t });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      m.w32(D, 0x00add61c);
      m.w32(u32(E - 4), 0);
      day(m, D, from);
      for (;;) {
        r.esi = m.u16(u32(to + 6)) === m.u16(u32(D + 6)) ? to : lo16(to, m.u16(u32(to + 6)));
        if (before(m, to, D)) return r.ebp;
        const y = i8(m.u8(u32(D + 6)) - m.u8(u32(t + 0x33d4)));
        if (y >= 0 && y <= 1) {
          h('00ab');
          const l = r.edi = u32(t + 0x614 + (m.i16(u32(D + 4)) + y * 0x16e) * 16);
          r.esi = m.u32(u32(l + 4));
          m.w32(u32(l + 0xc), r.esi);
          for (let n; (n = m.u32(u32(l + 0xc))) !== 0;) {
            const e = m.u32(n);
            m.w32(u32(l + 0xc), m.u32(u32(n + 4)));
            if (e === 0) break;                                              // untested
            const x = r.esi = m.u32(e), comp = m.u32(u32(x + 8));
            if (nat !== 0) {
              const at_ = m.u32(u32(comp + 0x4c));
              if (at_ !== 0 && at_ !== nat && m.u32(u32(at_ + 0x88)) !== m.u32(u32(nat + 0x88))) continue;
            }
            if (c.x(comp, 0x58) !== 0 && (flag & 0xff) === 0) { h('0129'); continue; }   // untested
            if (r.ebp === 0) {
              h('0133');
              const p = c.A(NEW, null, 0x10);
              if (p === 0) return 0;                                         // untested
              m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); m.w32(u32(p + 0xc), 0); m.w8(p, 0);
              r.ebp = p;
            }
            c.A(0x007cfa30, r.ebp, x, 1);
          }
          r.edi = t;
        }
        day(m, D, c.A(0x00995c20, D, T, 1));
        m.w32(T, DATE_VT);
      }
    } finally { done(); }
  });
  // 007cff80 (thiscall, this not used; a match, such a list or 0; ret 8): a
  // match of the list touches it: by the division of a side, its nation, or
  // vf +0x58 / +0x44 of the competition
  def(0x007cff80, 2, 'u8', (R, t, f, l) => {
    const m = R.m, E = R.sp;
    f = u32(f); l = u32(l);
    saveReg(R, u32(E - 4), 'edi');
    if (l === 0) return 0;
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { edi: l, ebx: f });
    const c = caller(R, u32(E - 0xc), r);
    m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
    for (let n; (n = m.u32(u32(l + 0xc))) !== 0;) {
      const x = r.esi = m.u32(n);
      m.w32(u32(l + 0xc), m.u32(u32(n + 4)));
      if (x === 0) break;                                                    // untested
      const comp = m.u32(u32(x + 8)), nat = m.u32(u32(comp + 0x4c));
      if (m.u32(u32(m.u32(u32(f + 0x10)) + 0x88)) === comp || m.u32(u32(m.u32(u32(f + 0x18)) + 0x88)) === comp) { h('fff3:side'); return 1; }
      if (nat !== 0 && nat === m.u32(u32(m.u32(u32(f + 4)) + 0x4c))) { h('fff3:nation'); return 1; }
      if (c.x(comp, 0x58) !== 0) { h('fff3:58'); return 1; }
      if (c.x(comp, 0x44) !== 0) { h('fff3:44'); return 1; }
    }
    return 0;
  });
  // 00435980 (a byte of the game's settings)
  def(0x00435980, 0, 'u8', (R, t) => R.m.u8(u32(u32(t) + 0x16c)));
  // 007e92e0 (thiscall on a list of matches, its count (word), first +4, last
  // +8, cursor +0xc; a match; ret 4): the first equal to it (0x64 bytes) out
  def(0x007e92e0, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const same = a => { for (let k = 0; k < 0x64; k += 4) if (m.u32(u32(a + k)) !== m.u32(u32(x + k))) return false; return true; };
    let n = m.u32(u32(t + 4));
    while (n !== 0 && !same(m.u32(n))) n = m.u32(u32(n + 4));
    if (n === 0) { h('9307'); return 0; }                                    // untested
    const next = m.u32(u32(n + 4)), prev = m.u32(u32(n + 8));
    m.w32(n === m.u32(u32(t + 4)) ? u32(t + 4) : u32(prev + 4), next);
    m.w32(n === m.u32(u32(t + 8)) ? u32(t + 8) : u32(next + 8), prev);
    m.w16(t, m.u16(t) - 1);
    if (n === m.u32(u32(t + 0xc))) { h('9340'); m.w32(u32(t + 0xc), next); }
    const old = m.u32(n);
    const c = caller(R, u32(E - 0x10), regs(R, { ebx: n, ebp: 0, esi: old, edi: u32(x + 0x64) }));
    if (old !== 0) { c.A(0x00461420, old); c.A(DELETE, null, old); }
    c.A(DELETE, null, n);
    return 1;
  });
  // 007e06c0 (thiscall, this not used; a kind, a match, a day's number, a
  // word to fill; ret 0x10): how good a match for the kind of slot it is: by
  // what the sides are (0 and 1: the original goes on from 0 into 1), 4 by
  // the least of it, the others by certain sides
  def(0x007e06c0, 4, 'u8', (R, t, kind, f, n, out) => {
    const m = R.m, E = R.sp;
    f = u32(f); out = u32(out); n = u32(n);
    save(R, E, 'esi', 'edi');
    m.w16(out, 0);
    const k = i8(kind);
    if (k < 0 || k > 7) return 0;                                            // untested
    h('06dd:' + k);
    const r = regs(R, { esi: f, edi: out });
    const c = caller(R, u32(E - 8), r);
    const A = () => m.u32(u32(f + 0x10)), B = () => m.u32(u32(f + 0x18));
    const a = (...ids) => ids.includes(c.X(A(), 8)), b = (...ids) => ids.includes(c.X(B(), 8));
    if (k === 0) {
      const x = m.u32(u32(A() + 0x98)), y = m.u32(u32(B() + 0x98));
      save(R, u32(E - 8), 'ebx', 'ebp');
      c.esp = u32(E - 0x10);
      const e = lo16(r.ebx, i8(m.u8(u32(x + 1))));
      r.ebp = u32(n - e - lo16(x, i8(m.u8(x))));
      r.ebx = lo16(r.ebx, i8(m.u8(u32(y + 1))));
      const v = r.ebp + 0x1e - m.i8(u32(y + 1)) - m.i8(y) + n + 0x1e;
      m.w16(out, v);
      if (c.a(0x0074ecc0, A(), B()) !== 0) m.w16(out, m.u16(out) + 0x14);
    }
    let yes;
    if (k <= 1) { m.w16(out, m.u16(u32(B() + 0x48)) + m.u16(u32(A() + 0x48))); return 1; }
    if (k === 4) { m.w16(out, 0x4e20 - m.u16(u32(B() + 0x48)) - m.u16(u32(A() + 0x48))); return 1; }
    if (k === 2) yes = a(0x52) || a(0x5e);
    else if (k === 3) yes = b(0x52) || b(0x5e);
    else if (k === 5) yes = a(0x5d1) || a(0x5cf) || a(0x5c6) || b(0x5d1) || b(0x5cf) || b(0x5c6);
    else if (k === 6) yes = a(0x621) || b(0x622) || a(0x622) || b(0x621);
    else yes = (a(0x106) || b(0x106)) && [0x64b55f, 0x100, 0xba, 0xfa].some(id => a(id) || b(id));
    if (!yes) return 0;
    m.w16(out, 0x64);
    return 1;
  });
  // 007e9940 (thiscall on the stage; the round, its matches, a slot of the
  // rules, those of others or 0; ret 0x10): the best matches (twenty looked
  // at) put into the slot: its day of the week, hour and channel, when
  // nothing is in the way (007d6f10, 007d90c0)
  def(0x007e9940, 4, 'none', (R, t, n, list, x, others) => {
    const m = R.m, E = R.sp, S = u32(E - 0xbc);
    t = u32(t); list = u32(list); x = u32(x); others = u32(others);
    save(R, u32(E - 0xac), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t });
    const c = caller(R, S, r);
    const part = r.ebp = c.A(PART, null, m.u8(0x00d0d30c));
    const all = c.A(0x007ce5c0, m.u32(u32(part + 8)));
    m.w32(u32(S + 0x18), all);
    m.w8(u32(S + 0x12), 0);
    const set = c.A(0x00435a80, null);
    m.w32(u32(S + 0x14), set);
    m.w32(u32(list + 0xc), m.u32(u32(list + 4)));
    let k = 0;
    for (let e; (e = m.u32(u32(list + 0xc))) !== 0;) {
      const f = r.edi = m.u32(e);
      m.w32(u32(list + 0xc), m.u32(u32(e + 4)));
      if (f === 0 || k >= 0x14) break;
      r.esi = 8 * k;
      if (c.a(0x007e06c0, t, m.u8(u32(x + 9)), f, n, u32(S + 0x20 + 8 * k)) === 0) continue;
      if (c.a(0x007cff80, m.u32(u32(part + 8)), f, others) !== 0) { h('99ea'); continue; }
      m.w32(u32(S + 0x1c + 8 * k), f);
      m.w8(u32(S + 0x12), ++k);
    }
    r.ebx = x;
    const N = u32(S + 0x13), times = () => Math.abs(m.i8(u32(x + 2)));
    m.w8(N, 0);
    if (times() <= 0) return;                                                // untested
    do {
      let best = 0;
      for (let i = 0; i < k; i++) {
        const s = u32(S + 0x1c + 8 * i);
        if ((best === 0 || m.i16(u32(s + 4)) > m.i16(u32(best + 4))) && m.u16(u32(s + 4)) !== 0) best = s;
      }
      r.esi = best;
      if (best !== 0) {
        m.w16(u32(best + 4), 0);
        if (c.a(0x00435980, set) === 0) { h('9a6c'); m.w8(u32(m.u32(best) + 0x51), m.u8(u32(x + 8))); } else {
          h('9a79');
          const f = r.edi = m.u32(best), g = r.esi = c.X(f, 0xc), D = r.ebp = u32(g + 0x24);
          c.A(0x00977310, D, m.u16(u32(x + 6)));
          const v = m.i16(u32(x + 4));
          m.w8(u32(g + 0x2c), v < 0x258 ? 0 : i8(i8(div(v, 100) - 6) << 2) + div(v % 100, 15) + 1);
          m.w8(u32(g + 0x51), m.u8(u32(x + 8)));
          r.ebx = all;
          if (c.a(0x007d6f10, all, f, 1) === 0) { h('9aef'); return; }
          if (c.a(0x007d90c0, all, g, 0, 5, 0, 0) > 1) {
            h('9b09');
            day(m, D, u32(f + 0x24));
            c.A(0x007d8a20, all, g);
          } else {
            h('9b29');
            c.A(0x007da4a0, all, g, 5);
            const a = m.u32(u32(m.u32(u32(g + 0x10)) + 0x98)), b = m.u32(u32(m.u32(u32(g + 0x18)) + 0x98));
            r.ebx = lo(all, m.u8(a) + 1);
            m.w8(a, m.u8(a) + 1); m.w8(b, m.u8(b) + 1);
            m.w8(u32(b + 1), n); m.w8(u32(a + 1), n);
            c.A(0x007e92e0, list, f);
          }
          r.ebx = x;
        }
      }
      m.w8(N, m.u8(N) + 1);
    } while (m.i8(N) < times());
  });
  // 007eba30 (thiscall on the stage; no argument): the rounds up to 150 days
  // on not looked at yet (+0x2e): for each slot of the rules (+0x38) for
  // that day of the week its matches (007d9ec0) and those of others around
  // it (007d0010) to 007e9940; +0x2c the day to come back
  def(0x007eba30, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa0);
    t = u32(t);
    const done = seh(R, E, 0x00a7c2b0);
    let arr = 0, i = 0;
    try {
      save(R, u32(E - 0x90), 'ebp', 'edi');
      const r = regs(R, { ebp: 0, edi: t });
      const c = caller(R, u32(E - 0x98), r);
      const at0 = k => u32(S + k);
      const D1 = at0(0x38), D2 = at0(0x2c), D3 = at0(0x20), D4 = at0(0x44), CUR = at0(0x18), PICK = at0(0x12), IX = at0(0x14), IR = at0(0x1c);
      for (const d of [D1, D2, D3, D4]) { m.w32(d, 0x00add61c); m.w16(u32(d + 4), 0); m.w16(u32(d + 6), 0x76c); m.w8(u32(d + 8), 0); }
      m.w32(u32(E - 4), 3);
      const part = c.A(PART, null, m.u8(0x00d0d30c));
      m.w32(at0(0x60), part);
      const all = c.A(0x007ce5c0, m.u32(u32(part + 8)));
      m.w32(at0(0x5c), all);
      const rules = () => m.u32(u32(t + 0x24)), slots = () => m.i8(u32(rules() + 0x40));
      m.w32(CUR, 0);
      m.w8(at0(0x13), 0);
      if (slots() === 0) return;                                             // untested
      saveReg(R, u32(E - 0x9c), 'ebx');
      c.esp = u32(E - 0x9c);
      r.ebx = lo(r.ebx, 0);
      m.w8(IX, 0);
      let some = 0;
      for (let k = 0; k < slots(); r.ebx = lo(r.ebx, ++k), m.w8(IX, k)) {
        if (m.i8(u32(c.X(u32(rules() + 0x38), 0x1c, m.u32(IX)) + 2)) < 0) m.w8(at0(0x13), ++some);
      }
      if (m.u8(u32(rules() + 0x50)) === 0) return;                           // untested
      saveReg(R, S, 'esi');
      c.esp = S;
      let d = c.A(0x00995c20, DATE, at0(0x64), 0x96);
      const n = r.esi = u32(m.i8(u32(t + 0x20)));
      day(m, D1, d);
      arr = c.A(NEW, null, u32(2 * i32(n)));
      m.w32(at0(0x58), arr);
      if (arr === 0) return;                                                 // untested
      for (let k = 0; k < i32(n); k++) m.w16(u32(arr + 2 * k), 0);
      for (let k = 0; k < m.i8(u32(t + 0x20)); k++) {
        const s = m.u8(0x00d54f74) !== 0 ? m.u32(u32(m.u32(u32(t + 0x1c)) + 72 * k)) : 0;
        r.esi = u32(arr + 2 * k);
        m.w32(u32(s + 0x98), r.esi);
      }
      const rounds = () => m.i8(u32(rules() + 0x50)) - m.i8(u32(rules() + 0x45));
      i = i8(m.u8(u32(t + 0x2e)));
      r.ebx = lo(r.ebx, i);
      m.w8(IR, i);
      while (i < rounds()) {
        const when = r.esi = c.X(u32(rules() + 0x48), 0x24, m.u32(IR));
        if (some !== 0) m.w8(PICK, c.A(RAND, RNG, some));
        if (before(m, D1, when)) {
          h('bed9');
          m.w16(u32(t + 0x2c), m.u16(u32(c.A(0x00995b80, D1, at0(0x64), 0x15) + 4)));
          break;
        }
        m.w8(IX, 0);
        let none = false;
        for (let k = 0; k < slots(); m.w8(IX, ++k), r.ebp = m.u32(CUR)) {
          const x = r.ebx = c.X(u32(rules() + 0x38), 0x1c, m.u32(IX));
          if (m.i8(u32(x + 2)) < 0) {
            // one of these, by chance
            if (m.u8(PICK) !== 0) { h('bc92'); m.w8(PICK, m.u8(PICK) - 1); continue; }
            m.w8(PICK, 0xff);
          }
          if ((c.A(0x00976090, when) & 0xffff) !== m.u16(x)) continue;
          if (r.ebp === 0) {
            const own = m.u32(u32(t + 4)), k1 = at0(0x50), k2 = at0(0x54);
            h('bcb6');
            m.w8(k2, m.u8(u32((own !== 0 ? own : t) + 8)));
            m.w8(k1, own !== 0 ? m.u8(u32(t + 8)) : 0xff);
            const a = [0, 0, m.u32(k2), m.u32(k1)];
            const y = c.under(a, () => c.X(t, 0x34));
            const l = c.A(0x007d9ec0, all, when, when, 0, y, ...a);
            m.w32(CUR, l);
            if (l === 0) { h('bcfc'); none = true; break; }
          }
          let o = 0;
          if (m.u16(u32(x + 6)) !== m.u16(x)) {
            day(m, D2, when);
            c.A(0x00977310, D2, m.u16(u32(x + 6)));
            const [f, T1, a, T2, b] = before(m, when, D2) ? [0x00995c20, 0x88, 2, 0x70, 5] : [0x00995b80, 0x7c, 5, 0x64, 2];
            h('bd2e:' + a);
            day(m, D3, c.A(f, when, at0(T1), a));
            m.w32(at0(T1), DATE_VT);
            r.ebp = DATE_VT;
            day(m, D4, c.A(f, when, at0(T2), b));
            m.w32(at0(T2), DATE_VT);
            o = c.A(0x007d0010, m.u32(u32(part + 8)), D3, D4, m.u32(u32(m.u32(u32(t + 0x18)) + 0x4c)), 1);
          }
          r.ebp = o;
          c.A(0x007e9940, t, lo16(o !== 0 ? u32(E - 0xc) : 0, m.i8(IR)), m.u32(CUR), x, o);
          if (o !== 0) { h('be6a'); c.A(0x00724ea0, o); c.A(DELETE, null, o); }
        }
        if (!none && r.ebp !== 0) {
          h('be9a');
          c.A(0x004684b0, r.ebp);
          c.A(DELETE, null, r.ebp);
          m.w32(CUR, 0);
        }
        i = i8(m.u8(IR) + 1);
        r.ebx = lo(r.ebx, i);
        m.w8(IR, i);
        if (i < rounds()) r.ebp = m.u32(CUR);
      }
      m.w16(u32(t + 0x2e), i);
      c.A(DELETE, null, arr);
    } finally { done(); }
  });
  // ---- a match played in full ------------------------------------------------------------------

  // 007dd740 (cdecl; a fixture, a name to fill): the name of the match's
  // kick-off file from the four numbers of its sides (00979560)
  def(0x007dd740, 2, 'none', (R, _, f, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), T = u32(S + 4), EMPTY = 0x00eeefe4;
    f = u32(f);
    const done = seh(R, E, 0x00a7b980);
    try {
      saveReg(R, S, 'esi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      c.A(0x0097ac30, T);
      m.w32(T, 0x00ab53f8);
      m.w32(u32(E - 4), 0);
      c.A(0x0097cef0, T, 0x00c266b8);
      r.esi = f;
      const side = k => m.u32(u32(f + k));
      const put = (k, v) => c.A(0x00979560, T, k, v, EMPTY);
      put(1, c.under([EMPTY], () => c.X(side(0x10), 8)));
      put(2, c.under([EMPTY], () => c.X(side(0x18), 8)));
      put(3, m.u32(u32(side(0x10) + 0x20)));
      r.esi = m.u32(u32(side(0x18) + 0x20));
      put(4, r.esi);
      c.A(0x009817b0, out, T);
      m.w32(T, 0x00ab53f8);
      m.w32(u32(E - 4), 1);
      c.A(0x009c58d0, T);
      m.w32(u32(E - 4), NONE);
      c.A(0x0097acb0, T);
    } finally { done(); }
  });
  // 008dabe0 (vf +4 of the MATCH; a stream; ret 4): pack.js of the match
  // engine, on the game's stream and people
  def(0x008dabe0, 1, 'u8', (R, mt, s) => {
    const m = R.m, E = R.sp, SLOT = u32(E - 0x40);
    s = u32(s);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0x40), regs(R, {}));
    const X = (o, k, ...x) => c.X(o, k, ...x);
    const sink = {
      write(b) { b.forEach((v, i) => m.w8(u32(SLOT + i), v)); return c.a(0x00974700, s, SLOT, b.length) !== 0; },
      order: () => m.i32(u32(s + 4)),
      byId: () => m.u8(u32(s + 8)) !== 0,
    };
    // a person's three names (0072c4d0, kind 2): the text +0xc of the record
    // vf +0x30 / +0x34 / +0x38 gives (asked twice), a name of its own lent
    // to them; none: an empty text. Read one after the other, as written
    const LENT = u32(E - 0x38);
    let lent = false;
    const drop = () => { if (lent) { lent = false; c.A(0x00606b40, LENT); } };
    const nameOf = (x, k) => { if (X(x, k, LENT) === 0) return ''; return u32(X(x, k, LENT) + 0xc); };
    const db = {
      index: x => { drop(); return m.i32(u32(x + 8)); },
      uid: x => X(x, 8),
      names: x => {
        c.A(0x00606830, LENT);
        lent = true;
        return { get 0() { return nameOf(x, 0x30); }, get 1() { return nameOf(x, 0x34); }, get 2() { return nameOf(x, 0x38); } };
      },
      person: x => { drop(); return c.a(0x0072c4d0, 0x00d54ec8, x, s, 0) !== 0; },
      comp: x => { drop(); return c.a(0x00738360, 0x00d54ec8, x, s) !== 0; },
      club: x => ({ b20: m.u8(u32(x + 0x20)), b24: m.u8(u32(x + 0x24)), parent: m.u32(u32(x + 0x1c)) }),
    };
    const Pk = node ? require('../core/pack.js') : root.CMPack;
    const ok = Pk.matchPack(m, sink, u32(mt), db);
    drop();
    return ok ? 1 : 0;
  });
  // 00617380 (thiscall on MATCH_DAY; the MATCH, a byte; ret 8): without the
  // byte its kick-off file written (kind 4, version 0xe0)
  def(0x00617380, 2, 'none', (R, t, mt, not) => {
    const m = R.m, E = R.sp, S = u32(E - 0x498);
    mt = u32(mt);
    const FOLDER = u32(S + 4), NAME = u32(S + 0x14), FS = u32(S + 0x50), st = v => m.w8(u32(E - 4), v);
    const done = seh(R, E, 0x00a67b6c);
    try {
      saveReg(R, S, 'esi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      c.A(0x009800e0, FOLDER, 0x00eee4e0);
      m.w32(u32(E - 4), 0);
      c.A(0x00401110, FS);
      st(1);
      c.A(0x00981770, NAME, 0x00ab6849);
      st(2);
      if ((not & 0xff) === 0) {
        h('73e7');
        r.esi = mt;
        c.A(0x007dd740, null, u32(m.u32(u32(mt + 0x90)) + 4), NAME);
        const ft = u32(S - 0x1c);
        m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0xe0); m.w32(u32(S - 0xc), 4);
        m.w32(u32(S + 0x10), ft);
        m.w32(ft, 0x00ab534c);
        m.w32(ft, 0x00ab60ac);
        c.esp = u32(S - 0x1c);
        c.A(0x00401090, ft, 0x00adda88);
        c.esp = S;
        m.w32(u32(S - 0x20), NAME);
        m.w32(u32(S - 0x24), FOLDER);
        const sp = R.sp;
        R.sp = u32(S - 0x28);
        try { withRegs(R, r, () => R.call(0x009750a0, FS, FOLDER, NAME, ft, 4, 0xe0, 0)); } finally { R.sp = sp; }
        c.X(mt, 4, FS);
        c.A(0x00975390, FS);
      }
      m.w32(NAME, 0x00ab534c);
      m.w32(FS, 0x00ab5384);
      st(3);
      c.A(0x00975390, FS);
      m.w32(FS, 0x00ab535c);
      m.w32(u32(E - 4), NONE);
      c.A(0x0097f700, FOLDER);
    } finally { done(); }
  });
  // 008e3100 MATCH::simulate (thiscall; a mode and four more; ret 0x14):
  // simulate.js of the match engine
  def(0x008e3100, 5, 'u32', (R, mt, mode, a3, a4, a5, a6) => (node ? require('./game-day-ma.js') : root.CMGameDayMa)
    .engine(R, u32(mt), m => (node ? require('../core/simulate.js') : root.CMSimulate).simulate(m, u32(mt), i32(mode), i32(a3), i32(a4), i32(a5), i32(a6))) >>> 0);
  // ---- what the board and the supporters make of a player bought -------------------------------
  // (the item: +0 the club, +8 the board's figures, +0x18 the supporters',
  // +0x26 .. what they expected)

  // 00420df0 (thiscall on a figure, a word; least, most; ret 8)
  def(0x00420df0, 2, 'none', (R, t, least, most) => {
    const m = R.m, v = m.i16(u32(t));
    const x = v < i16(least) ? i16(least) : v > i16(most) ? i16(most) : null;
    if (x === null) return;
    h('0e07');                                                               // untested
    if (x > 0x2710) m.w16(u32(t), 0x2710); else if (x >= 0) m.w16(u32(t), x);
  });
  // 00421800 (thiscall on the figures; a change; ret 4): 0 .. 10000, and what
  // it changed by (+0xa) within 10000 either way
  def(0x00421800, 1, 'none', (R, t, v) => {
    const m = R.m, a = u32(t), b = u32(a + 0xa);
    m.w16(a, m.u16(a) + v);
    if (m.i16(a) > 0x2710) m.w16(a, 0x2710); else if (m.i16(a) < 0) m.w16(a, 0);
    m.w16(b, m.u16(b) + v);
    if (m.i16(b) > 0x2710) m.w16(b, 0x2710); else if (m.i16(b) < -0x2710) m.w16(b, 0xd8f0);
  });
  // 00421580 (thiscall, this not used; a club, one of its staff; ret 8): his
  // wages for the weeks he has left (+0x10 of his contract) are too much for
  // the club by its division's standing
  def(0x00421580, 2, 'u8', (R, t, club, who) => {
    const m = R.m, E = R.sp;
    club = u32(club); who = u32(who);
    if (who === 0) return 0;                                                // untested
    saveReg(R, u32(E - 4), 'ebp');
    if (club === 0) return 0;                                               // untested
    saveReg(R, u32(E - 8), 'ebx');
    const at_ = m.u32(u32(club + 0xd0));
    if (at_ === 0) return 0;                                                // untested
    saveReg(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebp: club, ebx: at_ });
    const c = caller(R, u32(E - 0xc), r);
    const con = r.edi = c.X(who, 0xdc);
    if (con === 0) return 0;                                                // untested
    saveReg(R, u32(E - 0x10), 'esi');
    c.esp = u32(E - 0x10);
    const all = r.esi = u32(Math.imul(div(i16(c.A(0x00762880, con, DATE, 0)), 7), m.i32(u32(con + 0x10))));
    const k = i8(c.X(at_, 0x18)) + 1;
    h('1600:' + k);                                                          // 0 and others: untested
    const by = [0x7d, 0xc8, 0x15e, 0x1f4][k] || 0x4b;
    const lim = Math.imul(i16(c.A(0x00754570, club)), by);
    return i32(all) > lim && i32(all) > 0xc350 ? 1 : 0;
  });
  // 00422980 (thiscall on the item): the board's figure moved toward the
  // supporters' (+0x18), not up when the manager costs too much
  def(0x00422980, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'esi');
    const club = m.u32(t);
    if (club === 0) return;                                                  // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: t }));
    const man = c.A(0x00753030, club);
    const dear = man !== 0 ? c.a(0x00421580, t, m.u32(t), vb(m, man, 4)) : 1;   // 1: untested
    const d = i16(m.u16(u32(t + 0x18)) - m.u16(u32(t + 8)));
    if (d <= 0 && dear !== 0) { h('29f5'); return; }
    h('29bd');
    m.w32(u32(E - 4), d);
    const v = u32(t + 8);
    m.w16(v, m.u16(v) + ftolAt(R, u32(E - 8), 0x004229d3, d * f64(m, 0x00adb5d8)));
    if (m.i16(v) > 0x2710) m.w16(v, 0x2710); else if (m.i16(v) < 0) m.w16(v, 0);   // untested
  });
  // 00423330 (thiscall, this not used; a record, four numbers to fill; ret
  // 0x14): all 0 while its four lists (00423240, 00414590, 00423290,
  // 004232e0) are empty
  def(0x00423330, 5, 'none', (R, t, x, a, b, d, e) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const done = seh(R, E, 0x00a41f7a);
    try {
      saveReg(R, u32(E - 0x3c), 'ebp');
      m.w32(u32(E - 0x38), 0);
      save(R, u32(E - 0x3c), 'esi');
      m.w32(u32(d), 0);
      saveReg(R, u32(E - 0x44), 'edi');
      m.w32(u32(e), 0); m.w32(u32(b), 0); m.w32(u32(a), 0);
      if (x === 0) return;                                                   // untested
      saveReg(R, u32(E - 0x48), 'ebx');
      const r = regs(R, { ebp: u32(b), esi: x, edi: u32(a) });
      const c = caller(R, u32(E - 0x48), r);
      // each list's first is told when its day is less than two weeks off
      const B1 = u32(E - 0x34), B2 = u32(E - 0x20);
      const near = (f, b1, b2, bits, st, put) => {
        const low = bits & -bits;
        const x1 = m.u32(c.A(f, x, b1));
        r.ebx = low;
        if (st === 7) m.w32(u32(E - 4), 6);
        let days = 14;
        if (x1 !== 0) {
          h('near:' + st);                                                // st 3, 7: untested
          const y = c.A(f, x, b2);
          m.w32(u32(E - 4), st);
          r.ebx = bits;
          m.w32(u32(E - 0x38), bits);
          days = i32(c.A(0x00975ee0, 0x00d54f98, u32(y + 0xc)));
        }
        if (st !== 7) { r.ebx = 0; if (st !== 1) r.edi = NONE; m.w32(u32(E - 4), NONE); }
        if (days >= 14) return false;
        m.w32(u32(put), m.u32(c.A(f, x, B2)));
        return true;
      };
      if (near(0x00423240, B1, B2, 3, 1, a)) return;
      if (near(0x00414590, B2, B1, 0xc, 3, b)) return;
      if (near(0x00423290, B2, B1, 0x30, 5, d)) return;
      near(0x004232e0, B2, B1, 0xc0, 7, e);
    } finally { done(); }
  });
  // 00423680 (thiscall on the item): after a move both figures changed by how
  // the player and the price compare with what was hoped for; answers 0
  def(0x00423680, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c);
    t = u32(t);
    saveReg(R, u32(E - 0x60), 'ebp');
    const clubOf = () => m.u32(t);
    saveReg(R, u32(E - 0x64), 'esi');
    const d = k => m.i32(u32(S + k)), w = (k, v) => m.w32(u32(S + k), v), b = k => m.i8(u32(S + k)), wb = (k, v) => m.w8(u32(S + k), v);
    const K = a => f64(m, a), F = k => f32(m, u32(S + k));
    w(0x18, t); w(0x3c, 0); w(0x24, 0);
    const n0 = m.i8(u32(clubOf() + 0x60));
    if (n0 === 0) return 0;
    saveReg(R, u32(E - 0x68), 'ebx');
    const r = regs(R, { ebp: t, esi: 0 });
    const c = caller(R, u32(E - 0x68), r);
    const who = n0 > 0 ? c.X(u32(clubOf() + 0x58), 0x24, 0) : 0;
    if (who === 0) return 0;
    r.ebx = who;
    saveReg(R, S, 'edi');
    c.esp = S;
    const al0 = () => lo(r.eax, 0);
    const comp = r.edi = c.X(clubOf(), 0x34);
    if (comp === 0 || c.x(comp, 0x1c, 1) === 0) return al0();
    let g = c.X(comp, 0x110, who);
    if (g === 0) return al0();
    m.w16(u32(S + 0x54), m.u16(u32(g + 0x20)));
    const e = r.esi = c.A(0x007c3e50, g, who, 0);
    if (e === 0) return al0();
    m.w16(u32(S + 0x5c), m.u16(u32(t + 8)));
    c.X(comp, 0xcc, NONE, 0, u32(S + 0x15));
    wb(0x30, m.u8(u32(e + 9))); wb(0x13, m.u8(u32(e + 8)));
    wb(0x16, m.u8(u32(t + 0x26))); wb(0x14, m.u8(u32(e + 7)));
    if (b(0x13) < 0 || b(0x13) >= b(0x15)) { h('3760'); wb(0x13, b(0x15) - 1); }   // untested
    w(0x28, m.i8(u32(e + 0xa)));
    if (clubOf() === 0 || m.u8(u32(t + 0x33)) !== 0) return al0();
    const v = c.A(0x00753030, clubOf());
    if (v === 0) return al0();
    const man = r.esi = vb(m, v, 4);
    w(0x58, man);
    if (man === 0) return al0();
    const u = c.A(0x00722010, man);
    if (u === 0) return al0();
    const his = c.X(vb(m, u, 4), 0x1cc, 1);
    w(0x38, his);
    wb(0x17, c.A(0x00421580, t, clubOf(), man));
    const own = m.u32(u32(clubOf() + 0xb4));
    w(0x20, own === 0 ? 0 : c.A(0x00722010, vb(m, own, 4)));
    const board = m.u32(u32(clubOf() + 0xd0));
    w(0x40, board);
    if (board === 0) return al0();
    const now = m.i16(u32(t + 8));
    r.esi = lo16(man, now);
    w(0x34, now);
    let least = ftolAt(R, S, 0x00423837, now * K(0x00ab5ec8));
    const most = i16(2 * now) > 0x2710 ? 0x2710 : u32(2 * r.esi);
    if (i16(least) < 0) least = 0;
    c.A(0x00420df0, u32(t + 0x18), least, most);
    c.A(0x00422980, t);
    const f = r.esi = c.X(clubOf(), 0x34);
    w(0x34, f);
    if (f === 0 || c.x(f, 0x1c, 1) === 0) return al0();
    g = c.X(f, 0x110, who);
    if (g === 0) return al0();
    const q = c.A(0x007c3e50, g, who, 0);
    if (q === 0) return al0();
    r.esi = t;
    c.A(0x00423330, t, q, u32(S + 0x2c), u32(S + 0x44), u32(S + 0x4c), u32(S + 0x1c));
    r.ebp = d(0x1c) >>> 0; r.edi = u32(d(0x44));
    const NIL = f32(m, 0x00adb660);
    const rep = () => i16(c.A(0x00754570, clubOf())), W = () => m.i16(u32(f + 0x60));
    // a run of matches: its length and what it is worth
    let n1 = 0, by1 = 0, x = 0;
    if (d(0x2c) > 1) { h('38dd'); n1 = d(0x2c); by1 = 0x19; }
    else if (d(0x44) > 1) { h('38ff'); n1 = d(0x44); by1 = -0x1e; }
    else if (d(0x1c) > 1) { h('390d'); n1 = d(0x1c); by1 = -5; }
    else if (d(0x4c) > 1) { h('391f'); n1 = d(0x4c); by1 = 5; }
    if (by1 !== 0) w(0x2c, n1);
    if (n1 >= 4) {
      if (n1 > 5) { h('393e'); w(0x2c, 5); n1 = 5; }
      h('3946');
      x = n1 * n1 * K(0x00ab6eb0) + K(0x00adb668);
    } else { x = n1 * n1; w(0x4c, x); }
    w(0x4c, by1);
    x *= by1;
    wf32(m, u32(S + 0x1c), x);
    if (x < NIL) {
      h('397a');
      w(0x4c, W());
      let z = W() * K(0x00adb5f0);
      if (z > K(0x00ab5ec0)) z = f32(m, 0x00adb65c);
      else if (z < K(0x00ab6c28)) { h('39b4'); z = f32(m, 0x00adb658); }
      x *= z;
      wf32(m, u32(S + 0x1c), x);
      if (x < NIL) {
        const cash = m.i32(u32(board + 0x38));
        w(0x4c, cash);
        if (cash > 0x3d090) { h('39e1'); if (cash > m.i32(u32(t + 0x3c))) {
            h('39f3');
            x *= Math.min(cash / m.i32(u32(t + 0x3c)), K(0x00adb650));
            wf32(m, u32(S + 0x1c), x);
            if (x < f32(m, 0x00adb648)) { h('3a27'); w(0x3c, -0x96); }
          } }
      }
    }
    if (W() > 7) {
      h('3a47');
      w(0x4c, (W() + 1) * 0x1f4);
      wf32(m, u32(S + 0x44), d(0x4c));
      w(0x4c, rep());
      const y = F(0x44) / d(0x4c);
      wf32(m, u32(S + 0x2c), y);
      if (y > K(0x00adb5c8)) { h('3a86'); w(0x2c, 0x3fa00000); } else if (F(0x2c) < K(0x00ab6c28)) { h('3aa1'); w(0x2c, 0x3e800000); }
      const big = rep() > 0x1482;
      if (F(0x1c) < NIL) {
        h('3ac7');
        x = F(0x2c) > K(0x00ab62b8) || (big && F(0x2c) < K(0x00ab62b8)) ? F(0x1c) / F(0x2c) : F(0x2c) * F(0x1c);
      } else x = F(0x2c) * F(0x1c);
      wf32(m, u32(S + 0x1c), x);
    }
    if (x < NIL) { h('3b27'); if (m.u8(u32(clubOf() + 0xa3)) !== 1) { h('3b32'); x *= K(0x00ab6d28); wf32(m, u32(S + 0x1c), x); } }
    r.ebx = lo(r.ebx, b(0x13));
    const hope = b(0x16), got = b(0x30);
    if (b(0x14) !== b(0x13)) {
      h('3b46');
      if (got < hope) { if (x < NIL) { h('3b5f'); x *= K(0x00adb640); wf32(m, u32(S + 0x1c), x); } } else if (got === hope) { if (x < NIL) { h('3b78'); x *= K(0x00adb5f0); wf32(m, u32(S + 0x1c), x); } }
      else if (x > NIL) { h('3b93'); x *= K(0x00adb638); wf32(m, u32(S + 0x1c), x); }
    }
    if (d(0x28) !== 0) {
      h('3ba9');
      const e2 = r.esi = u32(d(0x20));
      if (x < NIL) {
        if (e2 !== 0) {
          h('3bc6');
          let z;
          if (c.x(e2, 0x44) === 1) { h('3bd3'); z = f32(m, 0x00adb634); }
          else if (c.x(e2, 0x44) === 0x14) { h('3be6'); z = f32(m, 0x00adb658); }
          else {
            const v2 = 0x15 - i8(c.x(e2, 0x44));
            w(0x4c, v2);
            z = v2 * K(0x00adb5f0);
            if (z > K(0x00ab5ec0)) { h('3c1a'); z = f32(m, 0x00adb65c); }
            else if (z < K(0x00ab5ec8)) { h('3c31'); z = f32(m, 0x00adb630); }
          }
          x = z * F(0x1c);
          wf32(m, u32(S + 0x1c), x);
        }
        if (x < NIL) {
          h('3c4e');
          const high = rep() >= 0x1c52, n = d(0x38);
          if (high) { h('3c9c'); x = n < 0x2d ? F(0x1c) * K(0x00ab5ec8) : n < 0xb4 ? F(0x1c) * K(0x00adb628) : F(0x1c); }
          else if (n < 0x5a) { h('3c6a'); x = F(0x1c) * K(0x00ab6eb0); }
          else if (n < 0x16d) { h('3c7d'); x = F(0x1c) * K(0x00ab5ec8); }
          else if (n < 0x223) { h('3c90'); x = F(0x1c) * K(0x00ab6d10); }
          else { h('3cc0'); x = F(0x1c); }
        }
      }
    }
    if (m.u8(u32(t + 0x34)) !== 0 && x < NIL) { h('3cdc'); x *= K(0x00ab5ec8); }
    const BOARD = u32(t + 8), FANS = r.esi = u32(t + 0x18);
    c.A(0x00421710, FANS, ftolAt(R, S, 0x00423ce7, x));
    c.A(0x004216c0, BOARD, d(0x3c));
    c.A(0x004216c0, FANS, ftolAt(R, S, 0x00423d16, d(0x3c) * K(0x00ab6d28)));
    let y = K(0x00ab62b8);
    if (m.i16(u32(S + 0x54)) > 0) { w(0x54, m.i16(u32(S + 0x54))); y = K(0x00adb620) / d(0x54); } else h('3d3a');
    w64(m, u32(S + 0x4c), y);
    r.esi = lo16(FANS, W());
    if (W() >= 0xa && rep() > W() * 0x1f4) {
      h('3d71');
      w(0x54, rep() - W() * 0x1f4);
      const z = d(0x54) * K(0x00adb618);
      w64(m, u32(S + 0x44), z);
      w(0x54, rep() - 0x1388);
      y = (d(0x54) * K(0x00adb618) + z + K(0x00ab62b8)) * y;
    }
    // _CIpow(y, 1.5) (00a40170) as a real PC computes it (D5)
    y = (node ? require('../core/crt-pow.js') : root.CMCrtPow).ciPow(y, K(0x00ab6d30));
    w64(m, u32(S + 0x4c), y);
    // a step of the figure: the sign and size `si` by the competition's
    // weight; the callers check what follows
    const scale = (si, ra) => {
      w(0x54, W());
      let z = W() * K(0x00adb5f0);
      if (z > K(0x00ab5ec0)) z = f32(m, 0x00adb65c);
      else if (z < K(0x00adb628)) { h('40da'); z = f32(m, 0x00adb610); }
      w(0x54, si);
      return i16(ftolAt(R, S, ra === 0 ? 0x004240f4 : 0x004247f4, si * z));
    };
    if (b(0x14) !== b(0x13) && d(0x38) > 0x3c) {
      h('3dff');
      const want = m.i8(u32(t + 0x26));
      // the kind of the match, asked of the competition (a word at S+0x68)
      const kind2 = () => { c.X(f, 0xcc, m.u32(u32(S + 0x30)), u32(S + 0x60), u32(S + 0x15)); return m.u8(u32(S + 0x68)); };
      r.esi = 0;
      let si = 0;
      const step = (x, by) => c.A(0x00420dc0, x, by), rnd = n => c.A(0x00982790, 0x00eee510, n);
      const once = (o, v) => { if (m.u8(u32(t + o)) !== 0) return false; m.w8(u32(t + o), 1); si = v; return true; };
      if (b(0x13) < got) {
        h('3e14');                                                          // untested
        if (!once(0x30, 0x2ee) && m.i16(FANS) < 0x10b3) step(FANS, 0xfa);
      } else if (b(0x14) > got) {
        h('3e54');                                                          // untested
        if (!once(0x31, -0x2ee)) { if (m.i16(FANS) > 0x2134) step(FANS, -0x7d); else if (m.i16(FANS) > 0x1964) step(FANS, -0x32); }
      } else if (d(0x28) <= 4) si = got < want ? 5 : got !== want ? -5 : 1;
      else {
        h('3eb2');
        if (d(0x28) > 0x14 && want - got < -5 && (i32(r.edi) > rnd(4) + 2 || i32(r.ebp) > rnd(7) + 3)) { h('3eef'); c.A(0x00421710, FANS, -0x7d); }   // untested
        r.ebx = lo(r.ebx, want);
        if (want > got) {
          const v = want - got;
          h('3f05');
          w(0x24, v);
          if (v > 4) { h('3f1b'); si = v * 15 + 0x28; if (m.i16(FANS) < 0x1964) { h('3f33'); m.w16(FANS, 0x1964); si = 0; } } else { h('3f46'); si = v * 10; }
        } else if (want === got) { h('3f52'); si = 5; }
        else {
          h('3f5c');
          w(0x54, want - got);
          let v = ftolAt(R, S, 0x00423f77, d(0x54) * f64(m, u32(S + 0x4c)));
          if (i16(v) < 2 * (2 - d(0x28))) { h('3f91'); v = 2 * (2 - d(0x28)); }
          si = i16(v);
          w(0x24, v);
          r.esi = u32(v); r.edi = t;
          let set = false;
          if ((m.u8(u32(t + 0x24)) & 7) !== 0 && si < 0) {
            h('3fb5');
            const q2 = kind2();
            if (q2 === 0xb) { h('3fd8'); w(0x24, want !== 0 ? 0 : NONE); si = -5; set = true; }             // untested
            else if (q2 === 3) { h('402c'); w(0x24, 0); if (m.i16(FANS) < 0x1964) m.w16(FANS, 0x1964); si = -5; set = true; }   // untested
            else if (q2 === 0xa && want === 0) {
              h('3ff6');                                                    // untested
              si = i16(v - 1); w(0x24, v - 1);
              if (si < -4) { w(0x24, -4); si = -0x41; set = true; }
            } else if (q2 === 0xa) { h('4019'); w(0x24, NONE); si = -5; set = true; }
          }
          if (!set) {
            if (si > -3) { h('4051'); si = -5; }
            else if (si > -5) { h('405e'); si = si * 10 - 0x19; }
            else if (si > -0xa) { h('4075'); si = si * 0x19 + 0x3c; }
            else { h('407d'); si = si * 0x1e + 0x69; }
          }
        }
      }
      si = scale(si, 0);
      r.esi = u32(si); r.edi = f; r.ebx = t;
      // a figure cut by a constant
      const cut = (slot, a, ret) => { w(slot, si); r.esi = ftolAt(R, S, ret, si * K(a)) >>> 0; si = i16(r.esi); };
      if (rep() > 0x1482 && (r.edi = lo16(f, W()), rep() > W() * 0x190)) { h('4124'); c.A(0x00755b40, clubOf()); }
      w(0x3c, m.u32(u32(t + 0x38))); w(0x2c, m.u32(u32(t + 0x3c)));
      // (much money: a loss weighs more)
      const rich = (F_, ra) => {
        let z = d(0x3c) / d(0x2c);
        if (z > K(0x00adb608)) z = f32(m, 0x00adb600);
        w(0x54, si);
        r.esi = ftolAt(R, S, ra, si * z) >>> 0;
        si = i16(r.esi);
      };
      if (d(0x3c) > d(0x2c)) {
        if (si < 0) { h('4146'); rich(FANS, 0x00424175); if (si < -0x19) c.A(0x004216c0, FANS, -0x4b); }   // untested
      } else if (d(0x3c) < 0x2625a0 && si > 0) {
        h('418f');
        w(0x54, si);
        r.esi = ftolAt(R, S, 0x004241a5, si * K(0x00adb5f8)) >>> 0;
        si = i16(r.esi);
        c.A(0x004216c0, FANS, 5);
      }
      if (si < 0 && m.u8(u32(clubOf() + 0xa3)) !== 1) { h('41c1'); cut(0x54, 0x00ab6d28, 0x004241d7); }
      const his2 = c.A(0x00755b40, clubOf());
      r.ebp = u32(d(0x24));
      if (his2 !== 0 && si < 0) {
        const v = i16(r.ebp);
        if (v > -3) { h('41f7'); si = 0; r.esi = 0; }
        else if (v > -5) { h('4204'); cut(0x54, 0x00adb5d8, 0x0042424c); }
        else if (v > -8) { h('421d'); cut(0x54, 0x00ab6c28, 0x0042424c); }
        else if (v > -0xa) { h('4236'); cut(0x54, 0x00ab5ec8, 0x0042424c); }
      }
      if (si < 0) {
        const n = d(0x38);
        if (n < 0x1e) { h('425c'); cut(0x54, 0x00adb640, 0x004242cb); }
        else if (n >= 0x5a && n < 0xb4) { h('428e'); cut(0x54, 0x00ab5ec8, 0x004242cb); }
        else if (n >= 0xb4 && n < 0x223) { h('42a8'); if (rep() < 0x186a) { h('42b5'); cut(0x54, 0x00ab6d10, 0x004242cb); } }
        else if (n < 0x5a) { h('4274'); w(0x54, si); r.esi = ftolAt(R, S, 0x004242cb, si * K(0x00ab6eb0)) >>> 0; si = i16(r.esi); }
      }
      if (m.u8(u32(t + 0x34)) !== 0 && si < 0) { h('42d9'); w(0x54, si); r.esi = ftolAt(R, S, 0x004242ef, si * K(0x00ab5ec8)) >>> 0; si = i16(r.esi); }
      r.edi = FANS; r.ebp = u32(d(0x24));
      c.A(0x00421710, FANS, r.esi);
      const mid = m.i8(u32(t + 0x16));
      const e2 = u32(d(0x20)), age = () => i8(c.x(e2, 0x44));
      const put = v => { m.w16(BOARD, v); si = 0; }, chance = () => rnd(e2 !== 0 ? age() : 0xa) !== 0;
      si = 1;
      if (b(0x13) < mid) {
        h('430d');                                                          // untested
        step(BOARD, 0xfa);
        si = 0;
        if (m.i16(BOARD) < 0x10b3) put(0x10b3);
      } else if (b(0x14) > mid) {
        h('433b');                                                          // untested
        si = 0;
        if (m.i16(BOARD) > 0x1964) put(0x1964); else if (m.i16(BOARD) > 0x10b3) step(BOARD, -0x32);
      } else if (d(0x28) > 4) {
        h('4377');
        r.ebx = lo(t, mid);
        if (mid > got) {
          const v = mid - got;
          h('437f');
          r.ebp = v;
          if (v > 4) { h('4396'); si = v * 15 + 0x28; if (m.i16(BOARD) < 0x1964) { h('43a9'); m.w16(BOARD, 0x1964); si = 0; } }
          else { h('43b5'); si = v * 10; if (m.i16(BOARD) < 0x10b3) { h('43c6'); put(0x10b3); } }
        } else if (mid === got) { h('43d4'); si = 5; r.edi = BOARD; if (m.i16(BOARD) < 0x10b3 && chance()) { h('4549'); put(0x10b3); } }
        else {
          h('440a');
          w(0x54, got);
          const yy = f64(m, u32(S + 0x4c));
          r.esi = 0;
          r.ebp = ftolAt(R, S, 0x0042442f, mid * yy - got * yy) >>> 0;
          if (i16(r.ebp) < 2 * (2 - d(0x28))) { h('4445'); r.ebp = u32(2 * (2 - d(0x28))); }
          let near2 = false;
          if ((m.u8(u32(t + 0x24)) & 7) !== 0 && i16(r.ebp) < 0) {
            h('445d');
            const q2 = kind2();
            if (q2 === 0xb) { h('4480'); r.ebp = mid !== 0 ? 0 : NONE; near2 = true; }                      // untested
            else if (q2 === 3) { h('44aa'); r.ebp = 0; if (m.i16(FANS) < 0x1964) m.w16(FANS, 0x1964); near2 = true; }   // untested; the fans' again
            else if (q2 === 0xa && mid === 0) { h('4494'); if (i16(r.ebp) < -2) { r.ebp = u32(-2); near2 = true; } }    // untested
            else if (q2 === 0xa) { h('44a1'); r.ebp = NONE; near2 = true; }
          }
          const v = i16(r.ebp), now2 = m.i16(BOARD);
          if (near2 || v > -3) {
            h('44c4');
            si = -5; r.edi = BOARD;
            if (now2 - 5 > 0x251c) { if (e2 !== 0 && d(0x28) >= div(age(), 2) + 2 * v + 0xa) { h('4509'); put(0x251c); } }   // untested
            else if (now2 - 5 < 0x10b3 && e2 !== 0 && chance()) { h('4549'); put(0x10b3); }                 // untested
          } else if (v > -5) {
            h('455f');
            r.edi = BOARD;
            si = v * 10 - 0x19; r.esi = u32(si);
            if (now2 > 0x1964) {
              r.ebx = e2;
              if (e2 !== 0) { h('4584'); if (d(0x28) >= div(age(), 2) + v + 0xc) { h('45a4'); put(0x1964); } }
            } else if (now2 < 0xdac && chance()) { h('45e3'); put(0xdac); }
          } else if (v > -0xa) {
            h('45fb');
            si = v * 0x19 + 0x3c; r.esi = u32(si); r.edi = u32(si); r.ebx = e2;
            if (now2 + si > 0x1964 && e2 !== 0 && (h('461d'), d(0x28) < age() + 0xa)) { h('4632'); put(0x1964); }
            else if (now2 + si <= 0x10b3) { if (now2 < 0xbb8 && chance()) { h('46b5'); put(0xbb8); } }     // untested
            else if (e2 !== 0) { h('4660'); if (d(0x28) >= age() + 0xf) { h('4679'); put(0x10b3); } }
          } else {
            h('46eb');
            si = i16(v * 0x1e + 0x69); r.esi = u32(si); r.edi = t;
            r.ebx = e2;
            if (now2 + si <= 0x10b3) {
              if (now2 < 0xdac) {
                h('473f');                                                  // untested
                if (e2 !== 0) { const x = rnd(age()); if (x > rnd(0x1e) + 1) put(0xdac); } else if (rnd(5) === 0) put(0xdac);
              }
            } else if (e2 !== 0 && d(0x28) >= div(age(), 2) + 0xf) { h('472f'); m.w16(BOARD, 0x10b3); si = 0; }
          }
        }
      }
      si = scale(si, 1);
      r.esi = u32(si); r.edi = t; r.ebx = e2;
      if (rep() > 0x1388) { h('4809'); rep(); }
      const cash = m.i32(u32(t + 0x38));
      w(0x3c, cash);
      if (cash > 0x3d090 && (w(0x2c, m.u32(u32(t + 0x3c))), cash > d(0x2c))) {
        if (si < 0) { h('4832'); rich(BOARD, 0x00424861); c.A(0x004216c0, BOARD, -0x4b); }                   // untested
      } else if (cash < 0x7270e0 && si > 0) {
        h('487a');
        w(0x54, si);
        r.esi = ftolAt(R, S, 0x00424890, si * K(0x00adb5f8)) >>> 0;
        si = i16(r.esi);
        c.A(0x004216c0, BOARD, 5);
      }
      if (si < 0) {
        h('48a5');
        if (m.u8(u32(clubOf() + 0xa3)) !== 1) { h('48b4'); cut(0x54, 0x00ab6d28, 0x004248ca); }
        const n = d(0x38);
        if (si >= 0) h('48cc');
        else if (n < 0x1e) { h('48da'); si = 0; r.esi = 0; }
        else if (n < 0x5a) { h('48e3'); cut(0x54, 0x00adb5f0, 0x0042493a); }
        else if (n < 0xb4) { h('48fd'); cut(0x54, 0x00ab6c28, 0x0042493a); } else if (n < 0x16d && rep() < 0x186a) { h('4924'); cut(0x54, 0x00ab5ec8, 0x0042493a); }
      }
      if (c.A(0x00755b40, clubOf()) !== 0 && si < 0) {
        const v = i16(r.ebp);
        if (v > -3) { h('495a'); si = 0; r.esi = 0; }
        else if (v > -5) { h('4964'); cut(0x54, 0x00ab6eb0, 0x004249ac); }
        else if (v > -8) { h('497d'); cut(0x54, 0x00adb638, 0x004249ac); }
        else if (v > -0xa) { h('4996'); cut(0x54, 0x00ab5ec8, 0x004249ac); }
      }
      if (si < 0 && (m.u8(u32(d(0x58) + 0x10)) & 1) !== 0) { h('49bd'); cut(0x58, 0x00ab5ec8, 0x004249d3); }
      if (si < 0) {
        if (e2 !== 0) {
          h('49e2');
          if (c.x(e2, 0x44) !== 1) { if (c.x(e2, 0x44) !== 0x14 || rep() >= 0x1c52) c.x(e2, 0x44); }
        }
        h('4a11');
        if (m.u8(u32(S + 0x17)) !== 0) { h('4a19'); cut(0x58, 0x00ab6d10, 0x00424a2f); }
        cut(0x58, 0x00ab6d28, 0x00424a47);
        if (m.u8(u32(t + 0x34)) !== 0) { h('4a50'); cut(0x58, 0x00ab5ec8, 0x00424a66); }
      }
      c.A(0x00421710, BOARD, r.esi);
    }
    r.esi = t;
    if (m.i8(u32(t + 0x14)) >= 0) {
      const div30 = () => c.A(0x00755b40, clubOf());
      if (div30() !== 0 && m.i16(u32(div30() + 0x60)) > 0xa) {
        h('4a97');
        r.esi = BOARD;
        if (m.i16(BOARD) < 0x1964) { h('4aa1'); m.w16(BOARD, 0x1964); }
      }
    } else {
      h('4ab1');                                                            // untested
      const f3 = c.A(0x00755b40, clubOf()), least3 = m.u8(u32(t + 0x31)) === 0 ? 0x1964 : 0x10b3;
      if (f3 !== 0 && m.i16(u32(c.A(0x00755b40, clubOf()) + 0x60)) > 0xa && m.i16(BOARD) < least3) m.w16(BOARD, least3);
    }
    r.esi = 0;
    const kind = i8(c.X(board, 0x18));
    let si = 0;
    const seen = m.i8(u32(t + 0x40));
    r.edi = t;
    const by = n => { h('4b01:' + n); si = n + (rep() >= 0xdac ? 0 : 0x14); };
    if (kind === 2) { if (seen < 2) by(0xf); } else if (kind === 1) { if (seen < 1) by(0xa); }
    else if (kind === 0) { if (seen < 0) by(5); }                            // untested
    else if (kind === -1 || kind === -2) {                                   // untested
      const odd = (m.u8(u32(clubOf() + 0xa5)) & 1) !== 0;
      if (kind === -1) si = seen < 0 ? 0 : odd ? -10 : -5; else si = seen === -2 ? 0 : odd ? -25 : -10;
    }
    r.esi = u32(si);
    if (m.u8(u32(t + 0x34)) === 0 || si > 0) c.A(0x00421800, BOARD, u32(si));
    if (m.i16(u32(S + 0x5c)) > m.i16(BOARD)) { h('4bea'); return c.A(0x00422390, t, 0); }
    return al0();
  });
  // ---- the news of contracts that run out in the year -------------------------------------------

  // 00552b30 (thiscall on a date; a date to fill, weeks; ret 8)
  def(0x00552b30, 2, 'u32', (R, t, out, n) => {
    const m = R.m, E = R.sp;
    out = u32(out);
    m.w32(u32(E - 4), 0);
    saveReg(R, u32(E - 8), 'esi');
    caller(R, u32(E - 8), regs(R, { esi: out })).A(0x00995c20, t, out, Math.imul(n & 0xff, 7));
    return out;
  });
  // 005dc1b0 (a number of the news)
  def(0x005dc1b0, 0, 'u16', () => 0x12d);
  // 005553e0 (thiscall on the news; a club; ret 4): its teams (+0x3c), where
  // each begins (+0x4c) and the players past fifteen whose contract (vf 0xe4)
  // ends within the 52 weeks (+0x2c; a hundred of them); al 1 with any
  def(0x005553e0, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a59ea8);
    try {
      save(R, u32(E - 0x34), 'ebx', 'esi', 'edi');
      const T = u32(S + 0x28), D = u32(S + 0x18), F = u32(S + 0xc), K = u32(S + 0x10), I = u32(S + 0x14), X = u32(S + 0x20);
      const r = regs(R, { ebx: t, edi: 0 });
      const c = caller(R, S, r);
      m.w32(F, 0);
      const d = c.A(0x00552b30, DATE, T, 0x34);
      m.w32(D, DATE_VT); m.w16(u32(D + 4), m.u16(u32(d + 4))); m.w16(u32(D + 6), m.u16(u32(d + 6)));
      r.esi = club;
      m.w32(u32(t + 0x20), 0);
      m.w32(u32(E - 4), 0);
      m.w32(T, DATE_VT);
      const teams = () => m.i8(u32(club + 0x60)), got = () => m.i8(u32(t + 0x34));
      m.w32(u32(t + 0x24), teams() > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
      m.w8(u32(t + 0x28), 6);
      m.w8(K, 0);
      if (teams() > 0) {
        saveReg(R, u32(S - 4), 'ebp');
        c.esp = u32(S - 4);
        for (let k = 0; k < teams(); m.w8(K, ++k)) {
          const tm = r.ebp = c.X(u32(club + 0x58), 0x24, m.u32(K));
          c.X(u32(t + 0x3c), 4, tm);
          c.X(u32(t + 0x4c), 4, m.u8(u32(t + 0x34)));
          m.w32(I, 0);
          for (let i = 0; i16(i) < m.i16(u32(tm + 0x64)); m.w32(I, ++i)) {
            const p = r.edi = c.A(0x007ce5c0, vb(m, c.X(u32(tm + 0x5c), 0x24, i), 4));
            if (c.x(p, 0x144) !== 0) { h('556e'); continue; }
            const con = r.esi = c.X(p, 0xe4, tm);
            let ends = false;
            if (con !== 0 && c.x(con, 0x1c) === 0) {
              const x = c.A(0x00547b90, con, X);
              m.w32(F, m.u32(F) | 1);
              const y = m.u16(u32(x + 6)), z = m.u16(u32(D + 6));
              ends = y !== z ? y < z : m.i16(u32(x + 4)) < m.i16(u32(D + 4));
            }
            if ((m.u8(F) & 1) !== 0) { m.w32(F, m.u32(F) & ~1); m.w32(X, DATE_VT); }
            if (!ends || i8(c.X(p, 0x28, 0)) <= 0xf || got() > 0x64) continue;
            h('5564');
            c.X(u32(t + 0x2c), 4, p);
          }
          r.esi = club;
        }
      }
      return got() > 0 ? 1 : 0;
    } finally { done(); }
  });
  // 00555a40 (vf of that message; a stream; ret 4): written
  def(0x00555a40, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, K = u32(E + 4), DB = 0x00d54ec8;
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s });
    const c = caller(R, u32(E - 0xc), r);
    const pers = x => c.a(0x0072c4d0, DB, x, s, 0), team = x => c.a(0x007388a0, DB, x, s, 0, 0), byte = v => c.a(0x00974400, s, v);
    if (pers(m.u32(u32(t + 0x20))) === 0 || team(m.u32(u32(t + 0x24))) === 0 || byte(m.u8(u32(t + 0x28))) === 0) return 0;   // untested: 0
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    c.esp = u32(E - 0x14);
    if (m.u8(u32(t + 0x28)) !== 6) { h('5ba6'); return 1; }
    // a list: each (its item asked for with what follows it pushed)
    const list = (at_, more, put) => {
      r.ebx = lo(r.ebx, 0);
      m.w8(K, 0);
      if (m.i8(u32(at_ + 8)) > 0) r.ebp = at_;
      for (let i = 0; i < m.i8(u32(at_ + 8)); r.ebx = lo(r.ebx, ++i), m.w8(K, i)) {
        const x = c.under(more, () => c.X(at_, 0x24, m.u32(K)));
        if (put(x) === 0) return false;                                      // untested
      }
      return true;
    };
    if (!list(u32(t + 0x2c), [s, 0], pers) || pers(0) === 0) return 0;
    if (m.u16(0x00d21de8) < 0x16) return 1;                                  // untested
    if (!list(u32(t + 0x3c), [s, 0, 0], team) || team(0) === 0) return 0;
    m.w8(u32(E - 4), m.u8(u32(t + 0x54)));
    if (byte(m.u32(u32(E - 4))) === 0) return 0;
    return list(u32(t + 0x4c), [], byte) ? 1 : 0;
  });
  // 005ddc70 (thiscall, this not used; a nation; ret 4): that news for each
  // human manager with a club there
  def(0x005ddc70, 1, 'none', (R, t, nation) => {
    const m = R.m, E = R.sp, S = u32(E - 0x80);
    nation = u32(nation);
    const done = seh(R, E, 0x00a62388);
    try {
      save(R, u32(E - 0x70), 'ebx', 'ebp', 'edi');
      const r = regs(R, {});
      const c = caller(R, u32(E - 0x7c), r);
      const k0 = m.u8(0x00d0d30d);
      const men = r.ebp = c.A(PART, null, k0);
      m.w32(u32(S + 0x14), men);
      const news = c.under([k0], () => c.A(PART, null, m.u8(0x00d0d30e)));
      m.w32(u32(S + 0x10), news);
      r.ebx = 0; r.edi = 0;
      if (m.i16(u32(men + 0x10)) <= 0) return;                               // untested
      r.ebp = u32(men + 8);
      saveReg(R, S, 'esi');
      c.esp = S;
      const MSG = u32(S + 0x18), w = (k, v) => m.w32(u32(S + k), v);
      for (let i = 0; i16(i) < m.i16(u32(men + 0x10)); r.edi = ++i) {
        const e = r.esi = c.X(u32(men + 8), 0x24, i), club = () => c.X(vb(m, e, 4), 0x90);
        if (club() === 0 || c.A(0x0074d2f0, club()) !== nation) continue;
        h('dd14');
        c.A(0x0074b770, MSG);
        w(0x18, 0x00bedd54); w(0x1c, 0x00bedd48);
        for (const [k, v] of [[0x44, 0x00af1238], [0x54, 0x00af3040], [0x64, 0x00aeb528]]) {
          w(k + 4, 0); m.w8(u32(S + k + 8), 0); w(k, v); m.w8(u32(S + k + 0xc), 0);
        }
        m.w32(u32(E - 4), 0);
        if (c.a(0x005553e0, MSG, c.A(0x0074d2e0, club())) !== 0) {
          h('dd96');
          c.A(0x0064fd50, news, MSG, c.under([0], club), 0);
        }
        m.w32(u32(E - 4), NONE);
        c.A(0x005dc1d0, MSG);
      }
    } finally { done(); }
  });
  // ---- the draw's odds: a round's players weighed and told ------------------------------------

  // the first entry of a kind among a competition's stages (+0x70): what its
  // function answers
  const stage = (leaf, stop0, stop1) => (R, t, a) => {
    const m = R.m, E = R.sp, K = u32(E - 4);
    t = u32(t);
    m.w32(K, t);
    save(R, K, 'ebx', 'ebp', 'esi', 'edi');
    m.w8(K, 0);
    if (m.i8(u32(t + 0x78)) <= 0) no(stop0);
    const r0 = R.regs || {};
    const r = regs(R, { ebx: lo(r0.ebx || 0, 0), ebp: t, edi: u32(t + 0x70) });
    const c = caller(R, u32(E - 0x14), r);
    const e = r.esi = c.X(u32(t + 0x70), 0x24, m.u32(K));
    if (e === 0 || c.x(e, 0x40) === 0) no(stop1);
    return c.a(leaf, e, a);
  };
  def(0x007b6240, 1, 'u8', stage(0x007e33c0, 0x007b628c, 0x007b627f));
  def(0x007b62c0, 1, 'u8', stage(0x007e3430, 0x007b630c, 0x007b62ff));
  // 007e33c0 / 007e3430 (thiscall on a stage; a flag; ret 4): the first of
  // its club's teams (+0x58) of kind 1, and of kind 2 (its byte +9)
  const teamOf = (kind, stop) => (R, t, a) => {
    const m = R.m, E = R.sp, K = u32(E - 4);
    t = u32(t);
    m.w32(K, t);
    save(R, K, 'ebx', 'esi', 'edi');
    const k = m.u32(u32(t + 0x24)), r0 = R.regs || {};
    m.w8(K, 0);
    const r = regs(R, { edi: t, ebx: lo(r0.ebx || 0, 0) });
    const c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < m.i8(u32(k + 0x60));) {
      const e = r.esi = c.X(u32(k + 0x58), 0x24, m.u32(K));
      if (c.x(e, 0xc) === kind) {
        if (kind === 1 || (a & 0xff) !== 0) no(stop);
        h('348b');
        return m.u8(u32(e + 9));
      }
      r.ebx = lo(r.ebx, ++i);
      m.w8(K, i);
    }
    return 0;
  };
  def(0x007e33c0, 1, 'u8', teamOf(1, 0x007e3409));
  def(0x007e3430, 1, 'u8', teamOf(2, 0x007e3481));
  // 007bce60 (thiscall on a draw; a player, his place, how many; ret 0xc):
  // what may be said of him
  def(0x007bce60, 3, 'u16', (R, t, p, i, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'ebp', 'esi');
    if (p === 0) return 0;                                                  // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    const r = regs(R, { ebp: t, esi: p, ebx: 0 });
    const c = caller(R, u32(E - 0xc), r);
    m.w32(u32(E + 4), 0);
    const a = u32(p + 0x30), b = u32(p + 0x38);
    if (m.u32(a) !== 0 && m.u32(b) !== 0 && c.x(m.u32(a), 0x1c, 1) !== 0 && c.x(m.u32(b), 0x1c, 1) !== 0) {
      saveReg(R, u32(E - 0x10), 'edi');
      const edi0 = r.edi, q = r.edi = m.u32(b);
      c.esp = u32(E - 0x10);
      r.ebx = lo(r.ebx, c.x(m.u32(a), 0x60));
      const under = i8(r.ebx) < i8(c.x(q, 0x60));
      c.esp = u32(E - 0xc);
      r.edi = edi0;
      if (under) { h('cebc'); r.ebx = 1; }                                  // untested
      else {
        const x = m.u32(a);
        r.esi = q;
        r.ebx = lo(r.ebx, c.x(x, 0x60));
        const over = i8(r.ebx) > i8(c.x(q, 0x60));
        h('ced7:' + over);
        r.ebx = over ? 2 : 0;
      }
    }
    if (c.a(0x007b6240, m.u32(u32(t + 4)), 0) !== 0) { h('cef2'); r.ebx |= 4; }                                      // untested
    if (c.a(0x007b62c0, m.u32(u32(t + 4)), 0) !== 0) { h('cf03'); r.ebx |= 8; }
    // his place among them: by thirds, or by quarters
    i = i8(i); n = i8(n);
    let k;
    if ((r.ebx & 3) !== 0) { k = i8(div(n, 3)); k = i < k ? 0x10 : i < i8(k << 1) ? 0x20 : 0x40; }   // untested
    else { k = i8(div(n, 4)); k = i < k ? 0x80 : i < i8(k << 1) ? 0x100 : i < i8(k * 3) ? 0x200 : 0x400; }   // untested but the first
    h('cf.' + k.toString(16));
    return (r.ebx | k) & 0xffff;
  });
  // 00551c60 (thiscall on the news; the competition, the list, the player,
  // his place, his odds; ret 0x14): its fields filled
  def(0x00551c60, 5, 'none', (R, t, comp, list, p, i, odds) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), K = u32(S + 0x10);
    t = u32(t); comp = u32(comp); list = u32(list); p = u32(p);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: u32(t + 0x24) });
    const c = caller(R, S, r);
    c.X(u32(t + 0x24), 0x18, 1, 1);
    r.ebp = list; r.ebx = lo(r.ebx || 0, 0);
    m.w8(K, 0);
    for (let k = 0; k < m.i8(u32(list + 8)); m.w8(K, ++k), r.ebx = lo(r.ebx, k)) {
      const e = c.X(list, 0x1c, m.u32(K));
      c.X(u32(t + 0x24), 4, m.u32(e), m.u32(u32(e + 4)));
    }
    r.edi = comp; r.ebp = 0;
    if (comp !== 0) m.w32(u32(t + 0x20), comp);
    r.ebx = p;
    m.w32(u32(t + 0x34), odds);
    m.w8(u32(t + 0x38), i);
    if (comp !== 0 && c.X(comp, 0x114) !== 0 && p !== 0) {
      const n = m.u8(u32(t + 0x2c));
      if (i8(n) > 0) {
        h('1cf4');
        m.w8(u32(S + 0x2c), n);
        const a = [p, m.u8(u32(t + 0x38)), m.u32(u32(S + 0x2c))];
        const d = c.under(a, () => c.X(comp, 0x114));
        m.w16(u32(t + 0x30), c.A(0x007bce60, d, ...a));
      }
    }
    const g = c.A(PART, null, m.u8(0x00d0d315));
    m.w32(u32(S + 0x18), 0); m.w32(u32(S + 0x14), 0);
    m.w8(u32(t + 0x39), c.A(0x006285f0, g, 0x100, p, u32(S + 0x18), u32(S + 0x14), u32(t + 0x3c)));
  });
  // 0064af50 (thiscall on a list of pairs; where to, its place; ret 8)
  def(0x0064af50, 2, 'u32', (R, t, out, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); i = i8(i);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x0064af78);
    saveReg(R, u32(E - 4), 'esi');
    const a = u32(m.u32(u32(t + 4)) + 8 * i);
    m.w32(out, m.u32(a)); m.w32(u32(out + 4), m.u32(u32(a + 4)));
    return out;
  });
  // 007bd170 (cdecl, a qsort's order): by the float +4, thousandths
  def(0x007bd170, 2, 'i32', (R, _, a, b) => {
    const m = R.m, E = R.sp, k = f32(m, 0x00c21c14);
    saveReg(R, u32(E - 4), 'ebp');
    return ftol(f32(m, u32(a + 4)) * k - f32(m, u32(b + 4)) * k);
  });
  // 007c21a0 (thiscall on a draw): what each of its players is worth (+4 of
  // his record), and the odds told of those still in
  def(0x007c21a0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x90);
    t = u32(t);
    const done = seh(R, E, 0x00a7a1e0);
    const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k)), wb = (k, v) => m.w8(u32(S + k), v);
    const F = k => f32(m, u32(S + k)), wf = (k, x) => wf32(m, u32(S + k), x), at_ = k => u32(S + k);
    try {
      save(R, u32(E - 0x80), 'ebx', 'edi');
      w(0x20, 0); w(0x1c, 0); w(0x38, 0x00bfa8bc); w(0x3c, 0); wb(0x40, 0);
      m.w32(u32(E - 4), 0);
      const N = () => m.i16(u32(t + 0x20));
      if (N() === 0 || N() > 0x1e) no(0x007c21ec);
      save(R, u32(E - 0x88), 'ebp', 'esi');
      w(0x18, 0);
      const r = regs(R, { ebx: 0, edi: t });
      const c = caller(R, S, r);
      const rec = i => c.X(u32(t + 0x18), 0x24, i), comp = () => m.u32(u32(t + 4));
      for (let k = 0; i16(k) < N(); w(0x18, ++k)) {
        const e = rec(d(0x18));
        w(0x2c, e);
        if (m.u8(u32(e + 7)) !== 0) continue;
        const p = m.u32(e);
        if (p === 0) continue;                                               // untested
        r.esi = p;
        wf(0x14, m.i16(u32(p + 0x48)));
        if (c.A(0x0074f5b0, p, 1) === 0) no(0x007c2284);
        w(0x28, i16(c.X(c.A(0x0074f5b0, p, 1), 0xc)));
        const g = i16(ftolAt(R, S, 0x007c2277, (d(0x28) | 0) * f32(m, 0x00aea7f4)));
        w(0x28, g);
        wf(0x14, g + F(0x14));
        if (c.x(comp(), 0x38) === 0) continue;                               // untested
        const own = m.u32(u32(p + 0x38));
        r.ebp = own;
        if (own === 0) continue;                                             // untested
        r.ebx = lo(r.ebx, c.x(comp(), 0x60));
        const a = c.x(own, 0x60);
        let v;
        if (a === (r.ebx & 0xff)) { h('2321'); v = i8(m.u8(u32(t + 0x20)) - m.u8(u32(p + 0x3c))); }
        else {
          const its = r.ebx = comp();
          wb(0x13, c.x(m.u32(u32(p + 0x38)), 0x60));
          const b = c.x(its, 0x60);
          r.esi = m.u32(u32(p + 0x38));
          if (m.i8(at_(0x13)) <= i8(b)) no(0x007c2395);
          h('2365');
          const less = m.u8(u32(comp() + 0x60)) - m.u8(u32(r.esi + 0x60));
          v = i8(div(m.i8(u32(t + 0x20)), 2) - less);
          if (v < 1) v = 1;                                                  // untested
        }
        w(0x28, i16(v * 0xc8));
        m.w16(u32(e + 4), ftolAt(R, S, 0x007c23da, (d(0x28) | 0) + F(0x14)));
        r.ebx = 0;
      }
      r.esi = 0;
      if (N() > 0) {
        r.ebp = u32(t + 0x18);
        for (let i = 0; i16(i) < N(); r.esi = ++i) {
          const e = rec(i);
          if (m.u8(u32(e + 7)) !== 0) continue;
          w(0x20, d(0x20) + m.i16(u32(e + 4)));
          w(0x1c, d(0x1c) + 1);
        }
        r.esi = d(0x1c);
      }
      if (N() <= 0 || i16(r.esi) === 0) no(0x007c2661);
      let k = i8(c.A(0x007b6240, comp(), 0) - 1);
      if (k < 0) k = 0;
      const mean = div(d(0x20), k + i16(r.esi));
      r.esi = 0;
      w(0x20, 0x2710);
      w(0x14, mean);
      m.w16(at_(0x28), m.u16(u32(comp() + 0x60)));
      for (let i = r.ebp = 0; i16(i) < N(); r.ebp = ++i) {
        const p = m.u32(rec(i));
        if (p === 0) continue;
        const v = m.i16(u32(p + 0x48));
        if (v > i16(r.esi)) r.esi = u32(v);
        if (v < m.i16(at_(0x20))) w(0x20, u32(v));
      }
      r.esi = u32(r.esi - d(0x20));
      w(0x2c, i16(r.esi));
      const q = ftolAt(R, S, 0x007c24c7, (d(0x2c) | 0) * f32(m, 0x00aced2c));
      w(0x2c, i8(3 * i8(0x14 - q - m.u8(at_(0x28)))));
      r.esi = 0;
      w(0x18, 0);
      wf(0x1c, (d(0x2c) | 0) * f32(m, 0x00bfd98c));
      for (let i = 0; i16(i) < N(); w(0x18, r.esi = ++i)) {
        const e = rec(i), p = m.u32(e);
        w(0x28, p);
        if (p === 0 || m.u8(u32(e + 7)) !== 0) continue;
        w(0x2c, m.i16(at_(0x14)));
        const x = d(0x2c) | 0;
        w(0x2c, m.i16(u32(e + 4)));
        const f = x / (d(0x2c) | 0);
        if (N() < 0xf) no(0x007c2547);
        if (N() > 0x1a) no(0x007c2569);
        const g = f - f32(m, 0x00c24adc);
        wf(0x20, g);
        if (g > f32(m, 0x00adb660) && F(0x1c) > f32(m, 0x00adb660)) no(0x007c25a9);
        const n = m.i8(at_(0x40)), old = r.ebp = d(0x3c), size = r.esi = u32((i8(n + 1)) << 3);
        wf(0x34, f);
        const a = r.eax = c.under([old, size], () => u32(R.realloc(old, size)));
        if (a === 0) no(0x007c25d6);
        w(0x3c, a);
        m.w32(u32(a + 8 * n), p);
        m.w32(u32(a + 8 * n + 4), d(0x34));
        wb(0x40, n + 1);
      }
      if (d(0x3c) !== 0 && m.i8(at_(0x40)) >= 2) c.A(QSORT, null, d(0x3c), m.i8(at_(0x40)), 8, 0x007bd170);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      w(0x28, news);
      if (news === 0) no(0x007c2661);
      const MSG = at_(0x44);
      for (let i = r.ebp = 0; i < m.i8(at_(0x40)); r.ebp = ++i) {
        c.X(at_(0x38), 0x24, at_(0x20), i);
        const p = d(0x20);
        if (p === 0) continue;                                               // untested
        w(0x2c, d(0x24));
        r.esi = p;
        if (c.a(0x0074ecf0, p, 1) === 0) continue;
        h('26c6');
        c.A(0x0074b770, MSG);
        w(0x44, 0x00bfb004); w(0x48, 0x00bfaff8); w(0x68, 0x00bfa8bc); w(0x6c, 0); wb(0x70, 0);
        w(0x64, 0); m.w16(at_(0x74), 0); w(0x78, 0x3f800000); wb(0x7c, 0xa); wb(0x7d, 0); w(0x80, 0);
        m.w8(u32(E - 4), 1);
        c.A(0x00551c60, MSG, comp(), at_(0x38), p, i, d(0x2c));
        c.A(0x0064fd50, d(0x28), MSG, p, 0);
        m.w8(u32(E - 4), 0);
        w(0x44, 0x00bfb004); w(0x48, 0x00bfaff8); w(0x68, 0x00bfa8bc);
        if (d(0x6c) !== 0) { c.A(FREE, null, d(0x6c)); w(0x6c, 0); }
        wb(0x70, 0);
        w(0x50, DATE_VT); w(0x48, 0x00ab5e84); w(0x44, 0x00ab534c);
      }
      const l = d(0x3c);
      w(0x38, 0x00bfa8bc);
      if (l !== 0) c.A(FREE, null, l);
      return 1;
    } finally { done(); }
  });
  // ---- the news of a player leaving, and of one wanted -----------------------------------------

  // 0061f690 (thiscall, this not used; a person, what; ret 8): marked with him
  def(0x0061f690, 2, 'none', (R, t, who, x) => {
    who = u32(who);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: who }));
    c.A(0x00722030, who);
    c.A(0x007616d0, c.under([x], () => c.A(0x00722030, who)), x);
  });
  // 0061f6c0 (thiscall, this not used; a kind; ret 4): its bit, a 64-bit
  // number (edx is 0 for this one)
  def(0x0061f6c0, 1, 'u32', (R, t, kind) => {
    // the bit of a kind (those of the upper word: edx, no step has one)
    const bits = { 1: 1, 2: 0, 3: 2, 4: 4, 5: 6, 6: 8, 7: 9, 8: 14, 9: 15, 0xa: 16, 0x29: 3, 0x2a: 13, 0x33: 5, 0x34: 17, 0x38: 7 };
    const n = bits[kind & 0xff];
    if (n === undefined) no(0x0061f754);
    return u32(1 << n);
  });
  // 0062feb0 (thiscall, this not used; bits, a team; ret 0xc)
  def(0x0062feb0, 3, 'u32', (R, t, a, b, team) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b); team = u32(team);
    saveReg(R, u32(E - 4), 'esi');
    if (u32(a | b) === 0 || team === 0) return 0;                            // untested
    const con = m.u32(u32(team + 0x1c));
    saveReg(R, u32(E - 8), 'edi');
    if (con === 0) no(0x0062fed9);
    const n = caller(R, u32(E - 8), regs(R, { esi: a, edi: 0 })).A(0x007a8870, con, 0);
    if ((a & 0x101) !== 0) { h('ff44'); return i16(n) <= 0x3c ? 1 : 5; }
    if ((a & 2) !== 0) { h('ff07'); return i16(n) <= 0x3c ? 0x18 : 0x38; }
    if ((a & 0x14) !== 0) { h('ff32'); return i16(n) <= 0x1e ? 0 : 0xc0; }
    return 0;
  });
  // 0062ff70 (thiscall, this not used; a flag, bits; ret 0xc)
  def(0x0062ff70, 3, 'u16', (R, t, on, a, b) => {
    save(R, R.sp, 'ebx');
    if ((on & 0xff) === 0) no(0x0062ff79);
    saveReg(R, u32(R.sp - 8), 'esi');
    // (64 bits: a the low half, b the high one)
    if ((a & 0x40000000) === 0 && (b & 0xf7) === 0) return 0;
    h('ffe3');
    return (on & 0xff) === 1 ? 0xd : (on & 0xff) === 3 ? 0x70 : 0;
  });
  // 007a8870 (thiscall on a contract; a flag; ret 4): days to its date
  def(0x007a8870, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a78a18);
    try {
      saveReg(R, u32(E - 0x20), 'esi');
      if ((flag & 0xff) !== 0) no(0x007a8893);
      const c = caller(R, u32(E - 0x20), regs(R, { esi: t }));
      const d = c.A(0x007a73c0, t, u32(E - 0x14));
      m.w32(u32(E - 4), 0);
      return c.A(0x00975ee0, d, DATE);
    } finally { done(); }
  });
  // 00755ab0 (thiscall on a club): its first team's manager
  def(0x00755ab0, 0, 'u32', (R, t) => {
    const m = R.m, c = caller(R, R.sp, regs(R, {}));
    t = u32(t);
    if (m.i8(u32(t + 0x60)) <= 0) return 0;                                  // untested
    const e = c.X(u32(t + 0x58), 0x24, 0);
    return e === 0 ? 0 : c.A(0x0074f5b0, e, 1);
  });

  // the two messages: 00627b80 / 00627c90 their numbers, 00627ba0 /
  // 00627cb0 taken down, 00627c00 with its memory, 00627c20 built
  def(0x00627b80, 0, 'u16', () => 0x199);
  def(0x00627c90, 0, 'u16', () => 0x19a);
  const down = (vt, list, stop) => (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    m.w32(t, vt); m.w32(u32(t + 4), u32(vt - 0xc));
    if (list) caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x004ca3c0, u32(t + 0x78));
    m.w32(u32(t + 0x64), 0x00ab6028);
    if (m.u32(u32(t + 0x68)) !== 0) no(stop);
    m.w8(u32(t + 0x6c), 0);
    m.w32(u32(t + 0xc), DATE_VT); m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, 0x00ab534c);
  };
  def(0x00627ba0, 0, 'none', down(0x00bf649c, true, 0x00627bc6));
  def(0x00627cb0, 0, 'none', down(0x00bf650c, false, 0x00627cce));
  const gone = f => (R, t, flag) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(f, t);
    if (flag & 1) c.A(DELETE, null, t);
    return t;
  };
  def(0x00627c00, 1, 'u32', gone(0x00627ba0));
  def(0x00627c20, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bf650c); m.w32(u32(t + 4), 0x00bf6500);
    m.w32(u32(t + 0x58), 0x00ab5410); m.w32(u32(t + 0x64), 0x00ab6028);
    for (const k of [0x24, 0x28, 0x2c, 0x30, 0x34, 0x38, 0x3c, 0x48, 0x4c, 0x54, 0x60, 0x68, 0x74]) m.w32(u32(t + k), 0);
    for (const k of [0x20, 0x50, 0x6c, 0x78]) m.w8(u32(t + k), 0);
    m.w16(u32(t + 0x5c), 0); m.w16(u32(t + 0x70), 0);
    return t;
  });

  // a club's first team, 0 without one
  const first = (c, m, club) => (m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
  // what both messages take from the club: its team, and who runs it
  // (0074f9c0)
  function clubPart(c, m, t, club, teamAt) {
    m.w32(u32(t + 0x24), club);
    m.w32(u32(t + teamAt), first(c, m, club));
    if (m.i8(u32(club + 0x60)) > 0 && first(c, m, club) !== 0 && c.A(0x0074f9c0, first(c, m, club)) !== 0) {
      h('clubPart');
      m.w32(u32(t + 0x60), c.A(0x0074f9c0, first(c, m, club)));
    }
  }
  // the season figure of the person's club: 0071e9d0 on what vf 0x80 of his
  // playing part answers (out: where the pushed address points)
  function seasonOf(c, who, out) {
    if (c.A(0x007220f0, who) === 0) return 0;                                // untested
    if (c.X(c.A(0x007220f0, who), 0x80) === 0) return 0;                     // untested
    const p = c.A(0x007220f0, who);
    return c.A(0x0071e9d0, c.under([out], () => c.X(p, 0x80)), out);
  }

  // 00570a50 (thiscall on the message; the club, a player, the person, four
  // more, a flag, the kind, its bits, a list; ret 0x30)
  def(0x00570a50, 12, 'none', (R, t, club, p2, who, a4, a5, a6, a7, a8, kind, lo_, hi_, list) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); club = u32(club); who = u32(who); list = u32(list);
    save(R, u32(E - 8), 'ebx', 'esi');
    const r = regs(R, { ebx: 0, esi: t });
    const c = caller(R, u32(E - 0x10), r);
    if (club === 0) { h('0af0'); m.w32(u32(t + 0x24), 0); }              // untested
    else clubPart(c, m, t, club, 0x12c);
    m.w32(u32(t + 0x28), p2);
    if (who === 0) no(0x00570b1b);
    m.w32(u32(t + 0x2c), who);
    if (c.X(who, 0x60) !== 0) { h('0b0e'); m.w32(u32(t + 0x50), c.X(who, 0x60)); }
    m.w32(u32(t + 0x30), a4);
    save(R, u32(E - 0x10), 'ebp', 'edi');
    r.ebp = list;
    c.esp = S;
    m.w32(u32(t + 0x34), a5); m.w32(u32(t + 0x38), a6); m.w32(u32(t + 0x3c), a7);
    if (list !== 0) {
      r.edi = u32(t + 0x64);
      c.X(u32(t + 0x64), 0x18, 1, 1);
      m.w8(u32(E + 4), 0);
      for (let i = 0; i8(i) < m.i8(u32(list + 8)); m.w8(u32(E + 4), ++i)) {
        if (i === 0) h('0b63');                                             // untested
        r.ebx = i;
        const x = m.u32(c.X(list, 0x1c, m.u32(u32(E + 4))));
        c.X(r.edi, 4, x);
      }
    }
    m.w8(u32(t + 0x20), a8); m.w16(u32(t + 0x40), i8(kind));
    m.w32(u32(t + 0x58), lo_); m.w32(u32(t + 0x5c), hi_);
    const k1 = m.u8(0x00d0d315);
    const g = r.edi = c.A(PART, null, k1);
    const s = r.ebp = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d319)));
    m.w32(u32(S + 0x14), 0); m.w32(u32(S + 0x10), 0);
    const v = c.A(0x006285f0, g, 0x80, first(c, m, club), u32(S + 0x14), u32(S + 0x10), u32(t + 0x44));
    m.w8(u32(t + 0x42), v);
    c.A(0x00419a40, u32(t + 0x78), who, 0, 0);
    const y = seasonOf(c, who, u32(S + 0x40));
    if (y !== 0) m.w16(u32(t + 0x4c), m.u16(u32(y + 4)));
    const e = first(c, m, club);
    m.w8(u32(t + 0x70), c.A(0x0062feb0, s, lo_, hi_, e) !== 0 ? 1 : 0);
    m.w8(u32(t + 0x71), (c.A(0x0062ff70, s, 1, lo_, hi_) & 0xffff) !== 0 ? 1 : 0);
    c.A(0x0042f0d0, u32(t + 0x130), who);
    c.esp = u32(E - 0x10);
    r.edi = (R.regs || {}).edi; r.ebp = (R.regs || {}).ebp;
    m.w8(u32(t + 0x148), c.X(who, 0x28, 0));
  });

  // 005737d0 (thiscall on the other message; the same twelve; ret 0x30)
  def(0x005737d0, 12, 'none', (R, t, club, p2, who, a4, a5, a6, a7, a8, kind, lo_, hi_, list) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); club = u32(club); who = u32(who); list = u32(list);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    if (club !== 0) clubPart(c, m, t, club, 0x74);
    for (const [k, v] of [[0x28, p2], [0x2c, who], [0x30, a4], [0x34, a5], [0x38, a6], [0x3c, a7]]) if (u32(v) !== 0) m.w32(u32(t + k), v);
    m.w8(u32(t + 0x20), a8);
    m.w8(u32(t + 0x7a), 0); m.w8(u32(t + 0x79), 0);
    if ((kind & 0xff) !== 0) m.w16(u32(t + 0x40), i8(kind));
    m.w32(u32(t + 0x48), lo_); m.w32(u32(t + 0x4c), hi_);
    r.edi = u32(t + 0x64);
    c.X(u32(t + 0x64), 0x18, 1, 1);
    r.ebp = list; r.ebx = lo(r.ebx || 0, 0);
    m.w8(u32(S + 0x34), 0);
    if (m.i8(u32(list + 8)) > 0) no(0x005738f1);
    const g = c.A(PART, null, m.u8(0x00d0d315));
    r.ebx = 0; r.edi = g;
    m.w32(u32(S + 0x10), 0); m.w32(u32(S + 0x18), 0);
    club = m.u32(u32(t + 0x24));
    const him = () => m.u32(u32(t + 0x2c));
    m.w8(u32(t + 0x50), c.A(0x006285f0, g, 0x80, first(c, m, club), u32(S + 0x10), u32(S + 0x18), u32(t + 0x54)));
    if (him() !== 0) {
      const y = seasonOf(c, him(), u32(S + 0x3c));
      if (y !== 0) m.w16(u32(t + 0x5c), m.u16(u32(y + 4)));
      m.w8(u32(t + 0x78), c.X(him(), 0xcc));
      if (c.X(him(), 0x90) !== 0) {
        r.edi = m.u32(him());
        const con = r.edi = c.X(him(), 0xe4, c.X(him(), 0x90));
        if (con !== 0 && c.A(0x00722050, him()) !== 0 && c.x(c.A(0x00722050, him()), 0x68) === 0) {
          h('3a27');
          if (i16(c.A(0x007628c0, con, DATE)) < 0x1e) { h('3a39'); m.w8(u32(t + 0x79), 1); }
          // well paid, for how good his team is
          const good = () => m.i16(u32(c.X(him(), 0x90) + 0x48));
          const much = good() > 0x1a5e ? 0x9c40 : good() > 0x128e ? 0x7530 : good() > 0x109a ? 0x4e20 : 0x3a98;
          h('3a59:' + much.toString(16));
          if (m.i32(u32(con + 0x10)) > much) { h('3a99'); m.w8(u32(t + 0x7a), 1); }
          m.w8(u32(t + 0x7c), m.u8(u32(con + 0x32)));
          const part = i8(c.X(con, 0x24)), kind = u32(part - 1) > 0xf ? imm(0x00573adc)
            : imm(imm(0x00573bd8 + 4 * imm(0x00573bec + part - 1), 4) + 3);
          if (kind < 5) h('3ab3:' + part);
          m.w8(u32(t + 0x7d), kind);
        }
      }
    }
    if (m.u32(u32(t + 0x28)) === 0 && club !== 0 && first(c, m, club) !== 0) {
      if (c.A(0x0074f5b0, first(c, m, club), 1) !== 0
          && c.A(0x007ce5c0, vb(m, c.A(0x0074f5b0, first(c, m, club), 1), 4)) !== 0) {
        h('3b6a');
        const e = c.under([1], () => c.A(0x004027f0, club));
        m.w32(u32(t + 0x28), c.A(0x007ce5c0, vb(m, c.A(0x0074f5b0, e, 1), 4)));
      }
    }
    m.w8(u32(t + 0x7b), c.X(him(), 0x28, 0));
    const a = [m.u32(u32(t + 0x48)), m.u32(u32(t + 0x4c)), first(c, m, club)];
    m.w16(u32(t + 0x70), c.A(0x0075ed90, c.under(a, () => c.A(0x00722030, him())), ...a));
  });

  // the messages written (a stream; ret 4): fields in order, 0 at the first
  // that fails (untested)
  const DB = 0x00d54ec8;
  function writer(R, t, s) {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s });
    const c = caller(R, u32(E - 8), r);
    const f = k => m.u32(u32(t + k));
    return {
      c, r, m, t, s, E, f,
      pers: k => c.a(0x0072c4d0, DB, f(k), s, 0),
      team: k => c.a(0x007388a0, DB, f(k), s, 0, 0),
      byte: k => c.a(0x00974400, s, m.u8(u32(t + k))),
      word: k => c.a(0x00974410, s, m.u16(u32(t + k))),
      club: k => c.a(0x00548270, DB, f(k), s),
      nat: k => c.a(0x0040f610, DB, f(k), s),
      two: k => c.a(0x00974520, s, f(k), f(k + 4)),
      part: (g, k) => c.a(g, u32(t + k), s),
    };
  }
  // the start both have
  function head(w, stop, n) {
    if (w.m.u8(u32(w.s + 8)) !== 0) no(stop);
    return w.c.a(0x0040e1a0, DB, w.f(0x24), w.s) !== 0 && w.pers(0x28) && w.pers(0x2c) && w.club(0x30) && w.pers(0x34)
      && w.nat(0x38) && w.club(0x3c) && w.byte(0x20) && w.word(0x40);
  }
  // the list +0x64: how many (a byte in the argument's slot), none here
  function tail(R, w, stop) {
    const K = u32(w.E + 4);
    w.m.w8(K, w.m.u8(u32(w.t + 0x6c)));
    if (w.c.a(0x00974400, w.s, w.m.u32(K)) === 0) return false;
    save(R, u32(w.E - 8), 'ebx', 'ebp');
    w.c.esp = u32(w.E - 0x10);
    w.r.ebx = lo(w.r.ebx || 0, 0);
    w.m.w8(K, 0);
    if (w.m.i8(u32(w.t + 0x6c)) > 0) no(stop);
    return true;
  }
  def(0x00573580, 1, 'u8', (R, t, s) => {
    const w = writer(R, t, s);
    w.r.esi = w.s; w.r.edi = w.t;
    return head(w, 0x005735a0) && w.club(0x44) && w.part(0x00411d90, 0x48) && w.byte(0x42) && w.club(0x50) && w.two(0x58)
      && w.club(0x60) && tail(R, w, 0x0057370e) && w.byte(0x70) && w.byte(0x71) && w.part(0x00418480, 0x78) && w.byte(0x128)
      && w.team(0x12c) && w.part(0x0042f090, 0x130) && w.byte(0x148) ? 1 : 0;
  });
  def(0x00573c00, 1, 'u8', (R, t, s) => {
    const w = writer(R, t, s);
    w.r.esi = w.s; w.r.edi = w.t;
    return head(w, 0x00573c20) && w.two(0x48) && w.byte(0x50) && w.club(0x54) && w.part(0x00411d90, 0x58) && w.club(0x60)
      && tail(R, w, 0x00573d77) && w.word(0x70) && w.team(0x74) && w.byte(0x78) && w.byte(0x79) && w.byte(0x7a)
      && w.byte(0x7d) ? 1 : 0;
  });
  // 00580130, 005795b0 (written), 00579680 (read)
  def(0x00580130, 1, 'u32', (R, t, s) => {
    const w = writer(R, t, s);
    return w.byte(0x2e) && w.pers(0x20) && w.team(0x24) && w.team(0x28) && w.byte(0x2c) && w.byte(0x2d) && w.byte(0x2f) ? 1 : 0;
  });
  def(0x005795b0, 1, 'u8', (R, t, s) => {
    const w = writer(R, t, s), { c } = w;
    if (!(w.byte(0x20) && w.team(0x24) && w.pers(0x28) && w.part(0x0054db30, 0x2c) && c.x(u32(w.t + 0x40), 4, w.s)
      && c.a(0x00738360, DB, w.f(0x8c), w.s) && w.team(0x88))) return 0;
    saveReg(R, u32(w.E - 0xc), 'ebx');
    c.esp = u32(w.E - 0xc);
    for (let i = 0; i < 3; i++) { w.r.ebx = lo(w.r.ebx || 0, i); if (c.a(0x00974440, w.s, w.f(0x7c + 4 * i)) === 0) return 0; }
    return 1;
  });
  def(0x00579680, 1, 'u8', (R, t, s) => {
    const w = writer(R, t, s), { c } = w, at_ = k => u32(w.t + k);
    if (!(c.a(0x009741a0, w.s, at_(0x20)) && c.a(0x0073bf10, DB, at_(0x24), w.s) && c.a(0x00741360, DB, at_(0x28), w.s)
      && w.part(0x0054db60, 0x2c) && c.x(at_(0x40), 8, w.s) && c.a(0x0073bbe0, DB, at_(0x8c), w.s)
      && c.a(0x0073bf10, DB, at_(0x88), w.s))) return 0;
    saveReg(R, u32(w.E - 0xc), 'ebx');
    c.esp = u32(w.E - 0xc);
    for (let i = 0; i < 3; i++) { w.r.ebx = lo(w.r.ebx || 0, i); if (c.a(0x00974210, w.s, at_(0x7c + 4 * i)) === 0) return 0; }
    return 1;
  });

  // 00622110 (thiscall, this not used; a message, what to do as bits, the
  // club, another, a third, a list; ret 0x18): sent to those it concerns
  def(0x00622110, 6, 'none', (R, t, msg, bits, a3, a4, a5, a6) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    msg = u32(msg); a3 = u32(a3); a4 = u32(a4); a5 = u32(a5); a6 = u32(a6);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, {});
    const c = caller(R, S, r);
    const k1 = m.u8(0x00d0d30e), k2 = m.u8(0x00d0d319);
    const news = c.A(PART, null, k1);
    m.w32(u32(S + 0x10), news);
    const s = r.ebx = c.under([k1], () => c.A(PART, null, k2));
    m.w32(u32(S + 0x18), s);
    const q = c.under([k2, k1], () => c.A(PART, null, m.u8(0x00d0d310)));
    m.w32(u32(S + 0x14), q);
    r.esi = msg;
    const b = (k, v) => m.w8(u32(msg + k), v), mark = () => b(0x1e, m.u8(u32(msg + 0x1e)) | 8);
    b(0x20, 1);
    if ((c.X(msg, 0x1c) & 0xffff) === 0x199) {
      h('2166');
      const x = r.edi = m.u32(u32(msg + 0x58)), y = r.ebp = m.u32(u32(msg + 0x5c));
      const v = c.A(0x0062feb0, s, x, y, first(c, m, a3));
      mark();
      r.ebx = lo(r.ebx, 2);
      b(0x1d, 2);
      b(0x1c, v !== 0 ? 0xfd : 0xff);
      if (c.x(msg, 0x34) !== 0xfd) {
        const z = c.A(0x0062ff70, s, 1, x, y) & 0xffff;
        mark();
        b(0x1d, 2);
        if (z !== 0) no(0x006221cd);
        b(0x1c, 0xff);
      }
    } else { mark(); r.ebx = lo(r.ebx, 2); b(0x1d, 2); b(0x1c, 0xff); }
    r.edi = a3; r.ebp = news;
    const ready = () => { mark(); b(0x20, 0); b(0x1c, 0xff); b(0x1d, 2); };
    if (bits & 1) {
      if (a3 !== 0) c.A(0x0064fe90, news, msg, a3, 0);
      ready();
      if (a4 !== 0) { h('2215'); c.A(0x0064fe90, news, msg, a4, 0); }
    }
    ready();
    if ((bits & 2) !== 0 && a5 !== 0) c.A(0x0064fed0, news, msg, a5, 6);
    if (bits & 4) no(0x00622251);
    r.ebx = a6;
    if (bits & 0x20) no(0x0062226b);
    if ((bits & 8) !== 0 && a3 !== 0 && c.X(a3, 0x34) !== 0 && m.i8(u32(a3 + 0x60)) > 0) {
      const l = r.edi = u32(a3 + 0x58);
      if (c.X(l, 0x24, 0) !== 0 && c.a(0x00679590, q, a6, c.X(l, 0x24, 0)) !== 0) {
        h('22d3');
        c.A(0x006501d0, news, msg, c.under([6], () => c.X(a3, 0x34)), 6);
      }
      r.edi = a3;
    }
    if (bits & 0x40) no(0x006222f2);
    if (bits & 0x10) no(0x00622365);
  });

  // 00629650 / 00629cf0 (thiscall on the talk; a person, the kind (its
  // bytes +1, +2), another, what; ret 0x10): the message made and sent
  def(0x00629650, 4, 'none', (R, t, who, kind, other, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x194);
    t = u32(t); who = u32(who); other = u32(other);
    const done = seh(R, E, 0x00a688b6);
    const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k));
    try {
      save(R, u32(E - 0x184), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t });
      const c = caller(R, S, r);
      const MSG = u32(S + 0x38), L = u32(S + 0x10);
      w(0x2c, t); w(0x24, 0); w(0x1c, 0); w(0x20, 0); w(0x28, 0);
      c.A(PART, null, m.u8(0x00d0d30e));
      r.edi = 0x00ab6028;
      w(0x10, 0x00ab6028); w(0x14, 0); m.w8(u32(S + 0x18), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x00627a90, MSG);
      const code = m.i8(u32(E + 0xa));
      m.w8(u32(E - 4), 1);
      const kind4 = m.u8(u32(E + 9)) === 4;
      const mine = () => c.X(who, 0x90), clubOf = x_ => c.A(0x0074d2e0, x_), man = () => c.A(0x00755ab0, r.esi);
      const him = o => c.A(0x007ce5c0, vb(m, o, 4)), tell = () => c.A(0x0061f690, t, who, x);
      // what the kind is about, in S+0x1c .. S+0x28; the club in esi, its man in
      // edi. False: no message. The answer 2: the list is ended here (00629775)
      const what = () => {
        if (code <= 0x31) {
          h(code <= 0x28 ? '96ed' : '9747');                                 // 9747: untested
          c.A(0x00722030, who);
          c.A(0x007616d0, c.under([x], () => c.A(0x00722030, who)), x);
          if (!kind4) { h('96d5'); return 2; }                               // untested
          r.ebp = who;
          if (other === 0) { h('9718'); return code <= 0x28 ? 2 : false; }   // untested
          if ((r.esi = clubOf(other)) === 0 || man() === 0) return false;    // untested
          r.edi = him(code <= 0x28 ? r.eax : man());
          return r.edi !== 0;
        }
        if (code > 0x57 || (code > 0x47 ? m.u8(u32(E + 9)) !== 3 : !kind4)) { h('9ca7'); tell(); return false; }   // untested
        r.ebp = who;
        if (code > 0x47) {
          h('9b5d');                                                         // untested
          r.edi = other;
          w(0x1c, other);
          tell();
          if (other === 0 || mine() === 0 || clubOf(mine()) === 0) return false;
          if ((r.esi = clubOf(mine())) === 0 || man() === 0) return false;
          return (r.edi = him(man())) !== 0;
        }
        tell();
        if (other === 0) return false;                                       // untested
        if (code > 0x34 && code <= 0x3d) {
          if (code > 0x38) h('9926');                                        // untested
          w(0x20, clubOf(other));
          if (d(0x20) === 0) return false;                                   // untested
          if (mine() === 0) { h('98e6'); if (clubOf(mine()) === 0) return false; }   // untested
          if ((r.esi = clubOf(mine())) === 0 || man() === 0) return false;   // untested
          return (r.edi = him(man())) !== 0;
        }
        h(code <= 0x34 ? '980b' : code <= 0x42 ? '99ec' : '9a7e');           // untested
        if ((r.esi = clubOf(other)) === 0 || man() === 0) return false;
        if ((r.edi = him(man())) === 0) return false;
        if (code <= 0x34) { w(0x24, m.u32(u32(r.esi + 0x9c))); return d(0x24) !== 0; }
        if (code <= 0x42) { w(0x28, c.A(0x00755a00, r.esi)); return d(0x28) !== 0; }
        const two = () => c.A(0x00755ae0, r.esi);
        if (two() === 0 || him(two()) === 0) return false;
        w(0x1c, him(two()));
        return d(0x1c) !== 0;
      };
      const go = what();
      if (go === true) {
        const club = r.esi;
        r.ebx = 0;
        w(0x30, 0); w(0x34, 0);
        if (c.A(0x004027f0, club) !== 0) {
          r.ebx = m.u32(who);
          const y = c.X(who, 0xe4, c.A(0x004027f0, club));
          r.ebx = 0;
          if (y !== 0) { h('9c2b'); r.ebx = c.A(0x0061f6c0, d(0x2c), m.u32(u32(E + 0xa))); w(0x34, 0); }
        }
        c.A(0x00570a50, MSG, club, r.edi, who, d(0x24), d(0x1c), d(0x20), d(0x28), 1, m.u32(u32(E + 0xa)), r.ebx, d(0x34), L);
        c.A(0x00622110, d(0x2c), MSG, 0xb, d(0x5c), d(0x70), d(0x64), d(0x64));
      }
      c.A(0x00627ba0, MSG);
      if (go === 2) { w(0x10, 0x00ab6028); if (d(0x14) !== 0) c.A(FREE, null, d(0x14)); } else c.A(0x00406050, L);
    } finally { done(); }
  });
  def(0x00629cf0, 4, 'none', (R, t, who, kind, other, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0xbc);
    t = u32(t); who = u32(who); other = u32(other);
    const done = seh(R, E, 0x00a688d6);
    const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k));
    try {
      save(R, u32(E - 0xac), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t });
      const c = caller(R, S, r);
      const MSG = u32(S + 0x30), L = u32(S + 0x10);
      w(0x2c, 0); w(0x24, 0); w(0x20, 0); w(0x1c, 0); w(0x28, 0);
      c.A(PART, null, m.u8(0x00d0d30e));
      r.edi = 0x00ab6028;
      w(0x10, 0x00ab6028); w(0x14, 0); m.w8(u32(S + 0x18), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x00627c20, MSG);
      r.esi = who;
      m.w8(u32(E - 4), 1);
      c.X(who, 8);
      const code = m.i8(u32(E + 0xa)), kind4 = m.u8(u32(E + 9)) === 4;
      const mine = () => c.X(who, 0x90), clubOf = x_ => c.A(0x0074d2e0, x_);
      const him = o => c.A(0x007ce5c0, vb(m, o, 4)), tell = () => c.A(0x0061f690, t, who, x);
      // (as in 00629650; the club in edi)
      const what = () => {
        if (code <= 0x31) {
          c.A(0x00722030, who);
          c.A(0x007616d0, c.under([x], () => c.A(0x00722030, who)), x);
          if (!kind4) { h('9d85'); return 2; }                               // untested
          if (code <= 0x28) {
            if (other === 0) { h('9dbe'); return 2; }                        // untested
            return (r.edi = clubOf(other)) !== 0;
          }
          h('9e16');                                                         // untested
          if (other === 0 || (r.edi = clubOf(other)) === 0) return false;
          const man = () => c.A(0x00755ab0, r.edi);
          if (man() === 0) return false;
          w(0x2c, him(man()));
          return d(0x2c) !== 0;
        }
        if (code > 0x57 || (code > 0x47 ? m.u8(u32(E + 9)) !== 3 : !kind4)) { h('a1f1'); tell(); return false; }   // untested
        if (code > 0x47) { h('a118'); r.edi = other; w(0x20, other); }       // untested
        tell();
        if (other === 0) return false;                                       // untested
        if (code > 0x47 || (code > 0x34 && code <= 0x3d)) {
          if (code <= 0x3d) {
            h(code <= 0x38 ? '9ef4' : '9f89');                               // untested
            w(0x1c, clubOf(other));
            if (d(0x1c) === 0) return false;
          }
          if (mine() === 0 && clubOf(mine()) === 0) return false;            // untested
          if ((r.edi = clubOf(mine())) === 0) return false;
          return code > 0x38 || r.edi !== d(0x1c);
        }
        h(code <= 0x34 ? '9e97' : code <= 0x42 ? 'a012' : 'a079');           // untested
        if ((r.edi = clubOf(other)) === 0) return false;
        if (code <= 0x34) { w(0x24, m.u32(u32(r.edi + 0x9c))); return d(0x24) !== 0; }
        if (code <= 0x42) { w(0x28, c.A(0x00755a00, r.edi)); return d(0x28) !== 0; }
        const two = () => c.A(0x00755ae0, r.edi);
        if (two() === 0 || him(two()) === 0) return false;
        w(0x20, him(two()));
        return d(0x20) !== 0;
      };
      const go = what();
      if (go === true) {
        const club = r.edi;
        if (c.A(0x004027f0, club) !== 0) {
          r.ebx = m.u32(who);
          c.X(who, 0xe4, c.A(0x004027f0, club));
          r.ebx = 0;
        }
        c.A(0x005737d0, MSG, club, d(0x2c), who, d(0x24), d(0x20), d(0x1c), d(0x28), 1, m.u32(u32(E + 0xa)), 0, 0, L);
        c.A(0x00622110, t, MSG, 0xb, d(0x54), d(0x68), d(0x5c), d(0x5c));
      }
      c.A(0x00627cb0, MSG);
      if (go === 2) { w(0x10, 0x00ab6028); if (d(0x14) !== 0) c.A(FREE, null, d(0x14)); } else c.A(0x00406050, L);
    } finally { done(); }
  });
  // 00755ae0 (thiscall on a club): the like of 00755ab0 (0074f6c0)
  def(0x00755ae0, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, c = caller(R, R.sp, regs(R, {})), n = m.i8(u32(t + 0x60));
    if (n === 0) return 0;
    const e = n > 0 ? c.X(u32(t + 0x58), 0x24, 0) : 0;
    c.esp = u32(R.sp + 4);                                                   // (a jump, not a call)
    return c.A(0x0074f6c0, e);
  });
  // ---- leaves of the other passes ----------------------------------------------------------------

  def(0x00607f50, 0, 'u16', () => 0x385);
  def(0x00648e00, 0, 'u16', () => 0xd3);
  def(0x0064a460, 0, 'u16', () => 0xd0);
  // 004c6bd0 (thiscall on a ring of twenty; drop what they point to, the
  // ring itself; ret 8)
  def(0x004c6bd0, 2, 'none', (R, t, items, own) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: t, ebx: lo((R.regs || {}).ebx || 0, 0) });
    const c = caller(R, u32(E - 8), r);
    for (let i = 0; i < m.i8(u32(t + 8)); r.ebx = lo(r.ebx, ++i)) {
      let k = i8(m.u8(u32(t + 0xc)) + i);
      if (k >= 0x14) k = i8(k - 0x14);                                       // untested
      if ((items & 0xff) === 0) continue;                                    // untested
      const a = u32(m.u32(u32(t + 4)) + 4 * k);
      if (m.u32(a) !== 0) c.X(t, 0x28, a);
    }
    if ((own & 0xff) !== 0 && m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
  });
  // 004ccbd0, 004cf0e0, 004cf500, 004cfc50 (thiscall): it taken down
  def(0x004ccbd0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a50278);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi');
      m.w32(t, 0x00af34dc);
      m.w32(u32(E - 4), 0);
      caller(R, u32(E - 0x18), regs(R, { ebx: 0, esi: t })).A(0x004c6bd0, t, 1, 1);
      m.w32(t, 0x00af30f4);
      if (m.u32(u32(t + 4)) !== 0) no(0x004ccc10);
      m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
      m.w32(t, 0x00af2d20);
    } finally { done(); }
  });
  const ringDown = (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a504a8);
    try {
      m.w32(u32(E - 0x10), t);
      saveReg(R, u32(E - 0x14), 'esi');
      m.w32(t, 0x00af362c);
      m.w32(u32(E - 4), 0);
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      c.A(0x004c6bd0, t, 1, 1);
      m.w32(u32(E - 4), NONE);
      c.A(0x004ccbd0, t);
    } finally { done(); }
  };
  def(0x004cf0e0, 0, 'none', ringDown);
  def(0x004cf500, 0, 'none', ringDown);
  def(0x004cfc50, 1, 'u32', gone(0x004cf500));
  // 004cd300 (thiscall, not used; an item's place; ret 4)
  def(0x004cd300, 1, 'none', (R, t, at_) => {
    const e = R.m.u32(u32(at_));
    saveReg(R, u32(R.sp - 4), 'esi');
    if (e === 0) return;                                                     // untested
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: e }));
    c.A(0x00782290, e);
    c.A(DELETE, null, e);
  });
  // 0052ba60 (thiscall: its dates' tables back), 0052ba30 (an item's place)
  def(0x0052ba60, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x38), 0x00ab534c); m.w32(u32(t + 0x28), DATE_VT); m.w32(u32(t + 0x24), 0x00ab534c);
    m.w32(u32(t + 0x1c), DATE_VT); m.w32(u32(t + 4), DATE_VT);
    return DATE_VT;
  });
  def(0x0052ba30, 1, 'none', (R, t, at_) => {
    at_ = u32(at_);
    save(R, R.sp, 'esi', 'edi');
    const e = R.m.u32(at_);
    if (e === 0) return;                                                     // untested
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: e, edi: at_ }));
    c.A(0x0052ba60, e);
    c.A(DELETE, null, e);
    R.m.w32(at_, 0);
  });
  // 0064fc70 (thiscall on the news; a message; ret 4): to every human
  // manager
  def(0x0064fc70, 1, 'u8', (R, t, msg) => {
    const m = R.m, E = R.sp, X = u32(E - 0x30);
    t = u32(t); msg = u32(msg);
    const done = seh(R, E, 0x00a69648);
    try {
      save(R, X, 'ebx', 'esi');
      const r = regs(R, { esi: t });
      const c = caller(R, u32(E - 0x38), r);
      c.A(0x00981f20, X);
      r.ebx = msg;
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(msg + 0x18)) === 0) {                                    // untested
        h('fca8');
        m.w32(u32(msg + 0x18), m.u32(u32(t + 8)));
        m.w32(u32(t + 8), u32(m.u32(u32(t + 8)) + 1));
      }
      if (c.x(msg, 4, X) === 0) {                                            // untested
        h('fcc1');
        m.w32(u32(E - 4), NONE);
        c.A(0x0097f180, X);
        return 0;
      }
      saveReg(R, u32(E - 0x3c), 'edi');
      c.esp = u32(E - 0x3c);
      const men = () => m.u32(u32(t + 0xc));
      for (let i = r.edi = 0; i16(i) < m.i16(u32(men() + 0x10)); r.edi = ++i) {
        const e = c.X(u32(men() + 8), 0x24, i);
        c.A(0x0064f3a0, t, c.under([X, e, 0], () => c.X(msg, 0x1c)), X, e, 0);
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x0097f180, X);
      return 1;
    } finally { done(); }
  });
  // 006159d0 (thiscall on a person: his number +8; a change; ret 4)
  def(0x006159d0, 1, 'none', (R, t, x) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    const g = c.A(PART, null, m.u8(0x00d0d314));
    if (g === 0 || t === 0) return;                                          // untested
    const n = m.i32(u32(t + 8));
    if (n < 0 || n > m.i32(u32(m.u32(m.u32(u32(g + 0x14))) + 8))) return;    // untested
    const e = m.u32(u32(g + 8));
    if (e === 0 || u32(e + Math.imul(n, 0x44)) === 0) return;                // untested
    c.A(0x00422320, u32(e + Math.imul(n, 0x44)), x, 1);
  });
  // 00624230 (thiscall, this not used; a club, a person, one more; ret 0xc)
  def(0x00624230, 3, 'u32', (R, t, club, him) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    club = u32(club); him = u32(him);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: lo((R.regs || {}).ebx || 0, 0), ebp: 0, esi: 0, edi: club });
    const c = caller(R, S, r);
    m.w32(u32(S + 0x14), 0); m.w32(u32(S + 0x10), 0);
    const team = stop => (m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : no(stop));
    for (let i = 0; i16(r.esi) < m.i16(u32(team(0x00624264) + 0x64)); m.w32(u32(S + 0x10), ++i), r.esi = i) {
      const p = r.esi = c.X(u32(team(0x00624284) + 0x5c), 0x24, r.esi);
      if (p === 0 || c.X(p, 0x80) === 0) continue;
      if (m.u32(u32(m.u32(u32(m.u32(u32(p + 4)) + 4)) + p + 0xc)) === m.u32(u32(him + 8))) continue;
      if (i16(c.X(p, 0x10)) <= 0x109a) continue;
      h('42d3');
      if (c.x(vb(m, p, 4), 0xf8) === 0xff) no(0x006242eb);
    }
    return 0;
  });
  // 0041bc30 (thiscall on a table; a number; ret 4): its item (vf 0x24 of
  // the list +4, entered by a jump)
  def(0x0041bc30, 1, 'u32', (R, t, n) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    if ((n & 0xffff) === 0xffff) no(0x0041bc3d);
    if (i16(n) < 0 || i16(n) >= m.i16(u32(t + 0xc))) no(0x0041bcaa);
    return u32(V(R, E, regs(R, {}), u32(t + 4), 0x24, n));
  });
  // 007b1b60 (thiscall on a pair of games: both without their second leg)
  def(0x007b1b60, 0, 'u8', (R, t) => {
    const m = R.m, a = m.u32(u32(t + 0x10)), b = m.u32(u32(t + 0x18));
    if (m.u32(u32(a + 0x20)) === 0 || m.u32(u32(b + 0x20)) === 0) no(0x007b1b84);
    saveReg(R, u32(R.sp - 4), 'ebx');
    if (m.u8(u32(a + 0x24)) !== 1 || m.u8(u32(b + 0x24)) !== 1) no(0x007b1b84);
    return 1;
  });
  // 009c6340 (thiscall on a packed text): its strings moved down over the
  // gaps
  def(0x009c6340, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, D = u32(u32(t) + 0x28);
    t = u32(t);
    save(R, E, 'esi', 'edi');
    let e = m.u32(u32(t + 4));
    m.w32(D, m.u32(u32(t + 0x1c)));
    if (e === 0) return;                                                     // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 0x10), r);
    for (; e !== 0; e = m.u32(u32(e + 0xc))) {
      const from = m.u32(u32(e + 8)), to = r.ebx = m.u32(D);
      r.esi = e;
      if (from > to) {
        const n = r.ebp = m.u16(u32(e + 4));
        c.A(0x0047a710, null, to, from, n);
        m.w16(u32(to + 2 * n), 0);
        m.w32(u32(e + 8), m.u32(D));
      }
      m.w32(D, u32(m.u32(D) + 2 * m.u16(u32(e + 6))));
    }
  });
  // 007f4130, 007f56c0, 007f6190 (thiscall): a list of the odds taken down,
  // one class after another: each entry by the class's own way (+0x28)
  const emptyDown = (handler, vt, more) => (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) {
        h('61c1');
        saveReg(R, u32(E - 0x1c), 'edi');
        const r = regs(R, { ebp: 0, esi: t, edi: 0 });
        if (m.i16(u32(t + 8)) > 0) {
          saveReg(R, u32(E - 0x20), 'ebx');
          const c = caller(R, u32(E - 0x20), r);
          for (let i = 0; i < m.i16(u32(t + 8)); r.edi = ++i) {
            r.ebx = 4 * i;
            c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
            m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
          }
          r.ebx = R.regs ? R.regs.ebx : undefined;
        }
        r.edi = R.regs ? R.regs.edi : undefined;
        const p = m.u32(u32(t + 4));
        if (p !== 0) { caller(R, u32(E - 0x18), r).A(FREE, null, p); m.w32(u32(t + 4), 0); }
      }
      m.w16(u32(t + 8), 0);
      if (!more) { m.w32(t, 0x00c273dc); return; }
      m.w16(u32(t + 0xc), 0);
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - 0x18), regs(R, { ebp: 0, esi: t })).A(more, t);
    } finally { done(); }
  };
  def(0x007f4130, 0, 'none', emptyDown(0x00a7ce08, 0x00c27568, 0));
  def(0x007f56c0, 0, 'none', emptyDown(0x00a7cf38, 0x00c27758, 0x007f4130));
  def(0x007f6190, 0, 'none', emptyDown(0x00a7d078, 0x00c27880, 0x007f56c0));
  // 007f73d0 (thiscall on a round's games), 007f7810: nothing while no game
  // has its two sides
  def(0x007f73d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x60);
    t = u32(t);
    const done = seh(R, E, 0x00a7d243);
    const w = (k, v) => m.w32(u32(S + k), v), w16 = (k, v) => m.w16(u32(S + k), v), w8 = (k, v) => m.w8(u32(S + k), v);
    try {
      save(R, u32(E - 0x50), 'ebx', 'ebp', 'esi', 'edi');
      w(0x14, t); w(0x2c, DATE_VT); w16(0x32, 0x76c); w16(0x30, 0); w(0x5c, 0); w(0x38, 0); w16(0x3c, 0); w16(0x40, 0);
      w(0x34, 0x00c27880); w(0x48, 0); w8(0x4c, 0); w(0x44, 0x00c2766c); w8(0x50, 0); w8(0x5c, 2);
      const r = regs(R, { ebx: 0, esi: 0, edi: t });
      const c = caller(R, S, r);
      const g = c.A(PART, null, m.u8(0x00d0d30c));
      w(0x18, g);
      const N = () => m.i32(u32(t + 0x1c)), L = u32(t + 0x14);
      const d = k => m.u32(u32(S + k)), past = a => m.u16(DATE + 6) - m.u16(u32(a + 6)) || m.i16(DATE + 4) - m.i16(u32(a + 4));   // > 0: today is after it
      // the clubs' lists: one entry for each run of places with the same club, its first and last place
      for (let i = r.ebp = 0; i < N(); r.ebp = ++i, r.edi = t) {
        const a = r.edi = c.X(L, 0x24, i), who = m.u32(a);
        if (who === 0 || past(u32(a + 0x10)) > 0) continue;
        h('7f74a1');
        if (r.esi === 0 || c.A(0x0074d2f0, who) !== m.u32(r.esi)) {
          const e = r.esi = c.A(NEW, null, 0xc);
          w(0x24, e);
          w8(0x5c, 3);
          m.w32(e, c.A(0x0074d2f0, m.u32(a)));
          const room = m.u16(u32(S + 0x40));
          w8(0x5c, 2);
          if (m.u16(u32(S + 0x3c)) === room) {
            w16(0x40, room + 0x14);
            w(0x38, c.A(0x00401050, 0x00eecc70, d(0x38), i16(room + 0x14) << 2));
          }
          m.w32(u32(d(0x38) + 4 * m.i16(u32(S + 0x3c))), e);
          w16(0x3c, m.u16(u32(S + 0x3c)) + 1);
          m.w32(u32(e + 4), i);
        }
        m.w32(u32(r.esi + 8), i);
      }
      r.esi = 0; r.edi = t;
      w(0x1c, 0);
      w8(0x13, c.A(0x007af030, g, 0));
      for (let i = 0; i < N(); w(0x1c, r.esi = ++i), r.edi = t) if (m.u32(r.edi = c.X(L, 0x24, i)) !== 0) place(r.edi);
      function place(a) {
        const who = () => m.u32(a);
        if (m.u32(u32(a + 0x28)) !== 0 || m.u8(u32(who() + 0x24)) === 1) return;
        const q = c.A(0x0074f5b0, who(), 1), z = q === 0 ? 0 : c.A(0x00722090, vb(m, q, 4));
        if (z !== 0 && m.u8(u32(z + 0xd9)) === 0) return;                   // untested
        const till = c.A(0x009762d0, u32(a + 8), 0x1e);
        if (past(till) < 0) return;
        if (m.i8(u32(a + 4)) > (m.u32(u32(who() + 0x20)) === 0 ? 6 : 3)) return;
        const n = m.u32(u32(who() + 0x88));
        if (n !== 0 && c.X(n, 8) === 0x0013db96) return;
        const name = () => m.i16(u32(who() + 0x48));
        if (name() <= 0x1d4c || i32(c.X(who(), 8)) % 8 < m.i8(u32(S + 0x13))) {
          const y = m.u32(u32(who() + 0x30));
          if (y === 0 || c.x(y, 0x1c, 1) === 0) return;
        }
        w(0x18, 0);
        for (let k = 0; ;) {
          h('7f7650');
          const p = c.A(0x007f1e00, t, who(), u32(S + 0x34), RNG);
          w(0x24, p);
          const foe = p === 0 ? 0 : m.u32(p);
          m.w32(u32(a + 0x28), foe);
          if (foe !== 0) {
            const v = c.A(RAND, RNG, 2);
            w8(0x20, v + 3);
            const o = r.esi = c.A(NEW, null, 0x34);
            if (o === 0) no(0x007f7769);
            const days = r.ebp = d(0x20);
            m.w32(u32(o + 0xc), 0x00aca3cc); m.w32(u32(o + 0x10), 0); m.w8(u32(o + 0x14), 0);
            m.w32(u32(o + 0x18), 0x00afc080); m.w32(u32(o + 0x1c), 0); m.w8(u32(o + 0x20), 0);
            m.w32(u32(o + 4), 0); m.w16(u32(o + 8), 0); m.w32(o, 0x00c27788);
            m.w32(u32(o + 0x28), 0); m.w8(u32(o + 0x2c), 0); m.w32(u32(o + 0x24), 0x00aec930); m.w32(u32(o + 0x30), 0);
            c.A(0x0080a260, o, a, days);
            r.ebp = t;
            if (c.a(0x007f4f90, t, o, a, RNG, d(0x24), days) !== 0) {
              h('7f7737');
              w(0x28, o);
              c.A(0x007f7130, t, u32(S + 0x28), 1, 0, 1, 0, 0);
              return;
            }
            h('7f7705');
            c.X(o, 0, 1);
          }
          r.esi = ++k;
          w(0x18, k);
          if (k >= div(name(), 1500)) return;
        }
      }
      w8(0x5c, 0);
      c.A(0x007f6190, u32(S + 0x34));
    } finally { done(); }
  });
  def(0x007f7810, 0, 'none', (R, t) => {
    const m = R.m, F = u32(R.sp - 4), A = u32(F & ~7), S = u32(A - 0x50);
    t = u32(t);
    saveReg(R, F, 'ebp');
    const done = seh(R, A, 0x00a7d258);
    const w = (k, v) => m.w32(u32(S + k), v), w8 = (k, v) => m.w8(u32(S + k), v), d = k => m.u32(u32(S + k));
    let r, c;
    // a club's place without a match yet: another place looked for
    function place(a, round) {
      const who = () => m.u32(a);
      if (m.u8(u32(who() + 0x24)) === 1) return;
      const q = c.A(0x0074f5b0, who(), 1);
      if (q !== 0 && c.A(0x00722090, vb(m, q, 4)) !== 0) no(0x007f78a5);
      const till = c.A(0x009762d0, u32(a + 8), 0x1e), y = m.u16(u32(till + 6)), now = m.u16(DATE + 6);
      if (now < y || (now === y && m.i16(DATE + 4) < m.i16(u32(till + 4)))) return;
      const n = m.u32(u32(who() + 0x88));
      if (n !== 0 && c.X(n, 8) === 0x0013db96) return;
      const squad = m.u32(u32(who() + 0x20));
      if (m.i8(u32(a + 4)) > (squad === 0 ? 6 : 3)) return;
      if (squad === 0) {
        const z = m.u32(u32(who() + 0x30));
        if (z === 0 || c.x(z, 0x1c, 1) === 0) return;
      }
      if (round === 0) { h('7f7941'); const v = c.A(RAND, RNG, 3); r.ebx = lo(v, v + 2); }
      else { h('7f7954'); r.edi = squad; r.ebx = lo(r.ebx, squad !== 0 ? 3 : 6); }
      w(0x1c, 0);
      w8(0x18, m.u8(u32(a + 4)));
      const most = i8(r.ebx);
      if (m.i8(u32(a + 4)) < most) {
        do {
          if (m.i32(u32(S + 0x1c)) >= 0x1e) break;
          const o = r.edi = c.A(0x007f4880, t, a, 0, d(0x18), RNG, 0);
          if (o !== 0) {
            h('7f79a7');
            const one = i16(c.A(0x0074f450, who()));
            w(0x2c, one);
            w64(m, u32(S + 0x38), one);
            const two = i16(c.A(0x0074f450, m.u32(o)));
            w(0x2c, two);
            w8(0x20, two * f64(m, 0x00adc648) > one ? 1 : 0);
            const home = r.ebp = d(0x20);
            if (c.a(0x007f4dd0, t, a, o, u32(S + 0x30), home, RNG) !== 0) {
              h('7f7a08');
              c.A(0x007f77a0, t, who(), m.u32(o), home, u32(S + 0x30), 1);
            }
            r.ebp = t;
          }
          w8(0x18, m.u8(u32(S + 0x18)) + 1);
          if (m.i8(u32(S + 0x18)) >= most) w8(0x18, 0);
          w(0x1c, d(0x1c) + 1);
        } while (m.i8(u32(a + 4)) < most);
      }
      if (round !== 0) m.w32(a, 0);
    }
    try {
      saveReg(R, u32(A - 0x44), 'ebx');
      m.w32(u32(A - 0x48), F);
      save(R, u32(A - 0x48), 'esi', 'edi');
      r = regs(R, { ebp: t, edi: 0 });
      c = caller(R, S, r);
      w(0x14, t); w(0x30, DATE_VT); m.w16(u32(S + 0x36), 0x76c); m.w16(u32(S + 0x34), 0); w(0x4c, 0); w(0x28, 0);
      for (let k = 0; k < 2; w(0x28, r.edi = ++k)) {
        w(0x24, 0);
        for (let i = 0; i < m.i32(u32(t + 0x1c)); w(0x24, ++i), r.edi = k) if (m.u32(r.esi = c.X(u32(t + 0x14), 0x24, i)) !== 0) place(r.esi, k);
      }
    } finally { done(); }
  });
  // 006a6370 (thiscall on a list; a person, where his place goes; ret 8),
  // 006a65b0 (thiscall on a person): his entry
  def(0x006a6370, 2, 'u32', (R, t, who, place) => {
    const m = R.m, E = R.sp, l = u32(u32(t) + 0x18), n = m.i16(u32(u32(t) + 0x20));
    who = u32(who);
    if (who === 0) return 0;                                                // untested
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: 0, esi: 0, edi: l });
    r.ebx = lo16(r.ebx || 0, n);
    const c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i16(i) < n; r.esi = ++i) {
      const e = c.X(l, 0x24, i);
      if (e === 0) return 0;                                                 // untested
      if (m.u32(u32(e + 0x14)) !== who) continue;                            // untested
      if (u32(place) !== 0) { h('63c8'); m.w16(u32(place), i); }             // untested
      return e;
    }
    return 0;                                                                // untested
  });
  def(0x006a65b0, 0, 'u32', (R, t) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) }));
    const g = c.A(PART, null, R.m.u8(0x00d0d317));
    if (g === 0) no(0x006a65c7);
    return c.A(0x006a6370, g, t, 0);
  });
  // 0076cf00, 0076d0a0, 0076d170, 0076d150 (thiscall): an empty list
  const emptyList = (handler, vt, more) => (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    try {
      m.w32(u32(E - 0x10), t);
      if (more) save(R, u32(E - 0x10), 'esi'); else save(R, u32(E - 0x10), 'ebx', 'esi');
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) no(more ? 0x0076d0d2 : 0x0076cf31);
      m.w8(u32(t + 8), 0);
      if (!more) { m.w32(t, 0x00c13d88); return; }
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(more, t);
    } finally { done(); }
  };
  def(0x0076cf00, 0, 'none', emptyList(0x00a76a98, 0x00c13dec, 0));
  def(0x0076d0a0, 0, 'none', emptyList(0x00a76ad8, 0x00c13e1c, 0x0076cf00));
  def(0x0076d170, 0, 'none', (R, t) => { R.m.w32(u32(t), 0x00c13e7c); P[0x0076d0a0](R, t); });
  def(0x0076d150, 1, 'u32', gone(0x0076d170));
  // 006c7b90 (thiscall on the market; its state, a bid, whether it stays;
  // ret 0xc)
  def(0x006c7b90, 3, 'none', (R, t, st, bid, keep) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x470), F = u32(u32(st) + 0x10);
    bid = u32(bid);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: u32(t), edi: bid });
    const c = caller(R, u32(E - 8), r);
    c.X(m.u32(u32(m.u32(u32(bid + 0xc)) + 0x88)), 8);
    if ((keep & 0xff) === 0) no(0x006c7bdc);
    r.esi = L;
    c.X(L, 8, bid, c.A(0x009dd8c0, L, bid, 0x006c2cc0));
    m.w8(F, m.u8(F) | 4);
  });
  // 006d09b0 (thiscall on a list; an item, its place; ret 8): put in
  def(0x006d09b0, 2, 'none', (R, t, v, i) => {
    const m = R.m, N = u32(u32(t) + 8), a = m.u32(u32(u32(t) + 4)), n = m.i32(N);
    saveReg(R, u32(R.sp - 4), 'esi');
    if (n === m.i32(u32(u32(t) + 0xc))) no(0x006d09bb);
    i |= 0;
    if (n > i) saveReg(R, u32(R.sp - 8), 'edi');
    for (let k = n; k > i; k--) m.w32(u32(a + 4 * k), m.u32(u32(a + 4 * k - 4)));
    m.w32(N, n + 1);
    m.w32(u32(a + 4 * i), v);
  });
  // 0088a130 (cdecl-like, by the kind of a competition's place; ret 8)
  def(0x0088a130, 2, 'u32', (R, t, n) => (i8(n) >= 0 && i8(n) <= 0xd ? imm(0x0088a142 + 8 * i8(n), 4) : 0));
  // ---- where one stands in a tactic; an offer's message answered ---------------------------------

  // 008c4fc0 (thiscall on a tactic's names; a number; ret 4): its place of
  // 23, or -1
  def(0x008c4fc0, 1, 'u8', (R, t, n) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi');
    if (u32(n) === NONE) return 0xff;                                        // untested
    saveReg(R, u32(R.sp - 8), 'edi');
    for (let i = 0; i < 0x17; i++) if (m.u32(u32(u32(t) + 4 + 4 * i)) === u32(n)) return i;
    return 0xff;
  });
  // 006a6b20 (thiscall on the tactics; a team, which; ret 8): the tactic of
  // its manager, 0 without one
  def(0x006a6b20, 2, 'u32', (R, t, x, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'edi');
    if (x === 0) return 0;                                                   // untested
    saveReg(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebx: t, edi: x });
    const c = caller(R, u32(E - 0xc), r);
    let e;
    if (m.u32(u32(x + 0x20)) !== 0) {
      h('6b3b');                                                             // untested
      const q = r.esi = c.A(0x00752b10, m.u32(u32(x + 0x1c)), 0);
      if (q === 0 || c.a(0x0074ecf0, q, 1) === 0 || c.A(0x0074f5b0, q, 1) === 0) return 0;
      const p = c.A(0x00722090, vb(m, c.A(0x0074f5b0, q, 1), 4));
      if (p === 0) return 0;
      e = c.A(0x006a6370, t, p, 0);
    } else {
      if (c.a(0x0074ecf0, x, 1) === 0) return 0;
      const q = c.A(0x0074f5b0, x, 1);
      if (q === 0 || vb(m, q, 4) === 0) return 0;                            // untested
      const p = c.A(0x00722090, vb(m, q, 4));
      if (p === 0) return 0;                                                 // untested
      e = c.A(0x006a65b0, p);
    }
    r.esi = e;
    if (e === 0) return 0;                                                   // untested
    return c.A(0x0041bc30, e, (k & 0xffff) === 0xffff ? c.A(0x0041baa0, e, x) : k);
  });
  // 006a7060 (thiscall on the tactics; a team, a person, which; ret 0xc):
  // his place in its tactic, -1 without
  def(0x006a7060, 3, 'u8', (R, t, team, who, k) => {
    const m = R.m, E = R.sp;
    who = u32(who);
    if (u32(team) === 0) return 0;                                           // untested
    saveReg(R, u32(E - 4), 'esi');
    if (who === 0) return 0;                                                 // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: who }));
    const e = c.A(0x006a6b20, t, team, k);
    if (e === 0) return 0xff;
    h('7091');                                                               // untested
    return c.A(0x008c4fc0, e, m.u32(u32(m.u32(u32(m.u32(u32(who + 4)) + 4)) + who + 0xc))) & 0xff;
  });
  // 006dbf30 (thiscall on the moves; a club, an offer; ret 8): refused, or
  // taken when it was made by another
  def(0x006dbf30, 2, 'none', (R, t, club, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: o }));
    if (u32(club) === m.u32(u32(o + 4))) { h('bf43'); c.A(0x006d1310, t, o, 0, 1); return; }
    h('bf52');
    c.A(0x006db750, t, club, o);
    c.A(0x006d13f0, t, o, 0, 0, 0, 1);
  });
  // 005839a0 (vf +0x50 of an offer's message; -; ret 4): not answered yet:
  // refused, or gone on with
  def(0x005839a0, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 8), r);
    const man = r.edi = c.A(PART, null, m.u8(0x00d0d312));
    const k = m.i8(u32(t + 0x1c));
    if (k !== -2 && k !== -3) return 1;
    const o = c.A(0x006c3330, man, m.u32(u32(t + 0x2c)));
    if (o === 0 || m.u32(u32(o + 0x20)) !== m.u32(u32(t + 0x30))) return 1;
    if (m.u8(u32(t + 0x34)) !== 0) {
      h('39df');
      c.A(0x006dbf30, man, m.u32(u32(t + 0x20)), o);
      m.w8(u32(t + 0x1c), 0xff);
    } else {
      h('39fe');
      c.A(0x006cf120, man, m.u32(u32(t + 0x24)), m.u32(u32(t + 0x20)), o, 1);
      m.w8(u32(t + 0x1c), 1);
    }
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x1d), 2);
    return 1;
  });
  // ---- the order of the nations, once a month -----------------------------------------------------

  // 0075e360 (thiscall on a ring of eight words; which; ret 4)
  def(0x0075e360, 1, 'u16', (R, t, i) => {
    const m = R.m;
    t = u32(t); i = i8(i);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x0075e383);
    let k = i8(i + m.u8(u32(t + 0xc)));
    if (k >= 8) k -= 8;
    return m.u16(u32(m.u32(u32(t + 4)) + 2 * k));
  });
  // 0075c230 (cdecl, a qsort's order): the greater first byte first
  def(0x0075c230, 2, 'i32', (R, _, a, b) => u32(R.m.i8(R.m.u32(u32(b))) - R.m.i8(R.m.u32(u32(a)))));
  // 0075dbe0 (thiscall on a nation; where how many goes, a month, a year;
  // ret 0xc): the points of its last seven games (+0xe4), together
  def(0x0075dbe0, 3, 'u16', (R, t, out, mon, year) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), I = u32(S + 0x10), SUM = u32(S + 0x14);
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(t + 0xe4), N = () => m.i8(u32(t + 0xec));
    const r = regs(R, { edi: t });
    const c = caller(R, S, r);
    m.w32(u32(S + 0x1c), t); m.w32(SUM, 0); m.w32(u32(S + 0x18), 0);
    let k = i8(N() - 1);
    r.ebx = lo(r.ebx || 0, k);
    m.w8(I, k);
    if (k > -1) {
      r.ebp = u32((year & 0xffff) - 1);
      r.esi = L;
      do {
        r.edi = m.u32(I);
        const e = c.X(L, 0x24, r.edi), y = m.u16(u32(e + 2)) - i32(r.ebp);
        if (y < 0 || (y === 0 && m.i8(u32(e + 1)) < i8(mon))) { h('dc35'); c.X(L, 0x10, r.edi, 1, 1); }     // untested; more than a year ago
        r.ebx = lo(r.ebx, --k);
        m.w8(I, k);
      } while (k > -1);
      r.edi = t;
    }
    r.esi = L;
    const a = m.u32(u32(t + 0xe8));
    if (a !== 0 && N() >= 2) { h('dc68'); c.A(QSORT, null, a, N(), 4, 0x0075c230); }
    r.ebp = out;
    m.w8(out, N());
    m.w8(I, 0);
    r.ebx = lo(r.ebx, 0);
    for (k = 0; k < 7; r.ebx = lo(r.ebx, ++k), m.w8(I, k)) if (k < m.i8(out)) m.w16(SUM, m.u16(SUM) + m.i8(c.X(L, 0x24, m.u32(I))));
    if (N() > 7) {
      // more than seven: the first ones a second time, and half of it all
      // (the count at `out` is the whole one, so the second sum is of all)
      h('dcbe');                                                            // untested
      const TWO = u32(S + 0x18);
      m.w8(I, 0);
      for (k = 0; k < N(); r.ebx = lo(r.ebx, ++k), m.w8(I, k)) if (k < m.i8(out)) m.w16(TWO, m.u16(TWO) + m.i8(c.X(L, 0x24, m.u32(I))));
      return div(m.i16(TWO) + m.i16(SUM), 2) & 0xffff;
    }
    return m.u16(SUM);
  });
  // 008b8ea0 (thiscall, this not used; a nation, a month, a year; ret 0xc):
  // its figure: its eight months (+0xd4), the later ones counting more
  def(0x008b8ea0, 3, 'u16', (R, t, x, mon, year) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), N = u32(S + 0x13), I = u32(E + 0xc);
    x = u32(x);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(x + 0xd4);
    const r = regs(R, { ebx: u32(mon), ebp: 0, edi: x });
    const c = caller(R, S, r);
    m.w8(N, 0);
    r.esi = c.A(0x0075dbe0, x, N, mon, year);
    const n = m.i8(N);
    if (n < 7) {
      if (n > 0) r.esi = u32(div(i16(r.esi), n));
      const v = div(i16(c.X(L, 0x24, 7)), 7);
      r.esi = u32(Math.imul(7 - n, v) + Math.imul(n, r.esi));
      m.w8(N, 7);
    }
    if ((mon & 0xff) === 0xb) { h('8f29'); c.X(L, 4, r.esi); }              // untested; the year's end: put in the ring
    m.w8(I, 0);
    let sum = 0;
    for (let k = 0; k < 8; m.w8(I, ++k)) {
      r.ebx = lo(r.ebx, k);
      if (m.u8(N) === 0) no(0x008b8f54);
      sum = r.ebp = u32(sum + div(i16(Math.imul(c.X(L, 0x24, m.u32(I)), k + 1)), 8));
    }
    return sum & 0xffff;
  });
  // 00752760 (cdecl; two places of nations): by name; 0075c000 (cdecl, a
  // qsort's order): the greater figure (+0xd2) first, then by name
  def(0x00752760, 2, 'i32', (R, _, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b));
    if (x === 0) no(0x00752770);
    if (y === 0) no(0x0075277c);
    return caller(R, R.sp, regs(R, {})).A(0x0097a3d0, u32(x + 0x24), u32(y + 0x24));
  });
  def(0x0075c000, 2, 'i32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = m.u32(u32(a)); b = m.u32(u32(b));
    m.w32(u32(E - 4), a); m.w32(u32(E + 4), b);
    const x = m.i16(u32(a + 0xd2)), y = m.i16(u32(b + 0xd2));
    if (x !== y) return u32(y - x);
    h('c031');
    return caller(R, u32(E - 4), regs(R, {})).A(0x00752760, null, u32(E - 4), u32(E + 4));
  });
  // 008b92b0 (thiscall; -; ret 4): every nation with a figure (+0xd2), and
  // its place by it (+0xd0)
  def(0x008b92b0, 1, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), LIST = u32(S + 0x18), A = u32(S + 0x1c), N = u32(S + 0x20), CAP = u32(S + 0x24);
    t = u32(t);
    const done = seh(R, E, 0x00a86408);
    try {
      save(R, u32(E - 0x28), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: 0 });
      const c = caller(R, S, r);
      const all = () => m.u32(m.u32(0x00d54ef4)), many = () => m.i32(u32(all() + 8));
      m.w32(u32(S + 0x14), t); m.w32(A, 0); m.w16(N, 0); m.w32(LIST, 0x00c415e8); m.w16(CAP, 0);
      m.w32(u32(E - 4), 0);
      m.w8(u32(S + 0xc), c.A(0x00976160, DATE));
      m.w16(u32(S + 0x10), m.u16(0x00d54f9e));
      const n = i16(many());
      if (n === 0) no(0x008b931b);
      if (n > 0) { m.w16(CAP, n); m.w32(A, c.A(0x00401050, 0x00eecc70, m.u32(A), u32(4 * n))); }
      if (many() > 0) {
        r.ebx = m.u32(u32(S + 0xc));
        saveReg(R, u32(S - 4), 'ebp');
        const ebp0 = r.ebp;
        r.ebp = m.u32(u32(S + 0x10));
        c.esp = u32(S - 4);
        for (let i = 0; i < many(); r.edi = ++i) {
          if (i < m.i32(u32(m.u32(0x00d54ef4) + 0x14))) no(0x008b9375);
          const e = r.esi = c.X(all(), 0x24, i);
          if (m.u32(u32(e + 0x88)) === 0) continue;
          const v = i16(c.A(0x008b8ea0, t, e, r.ebx, r.ebp));
          if (v > -1) m.w16(u32(e + 0xd2), v);
          if (m.u16(N) === m.u16(CAP)) no(0x008b93c2);
          m.w32(u32(m.u32(A) + 4 * m.i16(N)), e);
          m.w16(N, m.u16(N) + 1);
        }
        r.ebp = ebp0;
        c.esp = S;
      }
      if (m.u32(A) !== 0 && m.i16(N) >= 2) c.A(QSORT, null, m.u32(A), m.i16(N), 4, 0x0075c000);
      r.edi = 0;
      for (let i = r.esi = 0; i < m.i16(N); r.esi = ++i) {
        r.ebx = i + 1;
        m.w16(u32(c.X(LIST, 0x24, i) + 0xd0), i + 1);
      }
      r.esi = m.u32(0x00ab51dc);
      m.w32(LIST, 0x00c415e8);
      if (m.u32(A) !== 0) { c.A(FREE, null, m.u32(A)); m.w32(A, 0); }
      m.w16(N, 0); m.w16(CAP, 0);
      m.w32(LIST, 0x00ae43a0);
    } finally { done(); }
  });

  // ---- notes about others --------------------------------------------------------------------------

  // 0079aa80 (thiscall on one's notes; a kind, about whom; ret 8): that note
  def(0x0079aa80, 2, 'u32', (R, t, kind, who) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 8)) > 0) r.edi = u32(who);
    for (let i = 0; i < m.i8(u32(t + 8)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      const e = c.X(t, 0x1c, m.u32(I));
      if (m.u32(u32(e + 4)) === u32(who) && m.u8(e) === (kind & 0xff)) { h('aaae'); return e; }   // untested
    }
    return 0;
  });
  // 0079adf0 (thiscall on one's notes; whom, how, -; ret 0xc): a new note of
  // kind 3
  def(0x0079adf0, 3, 'none', (R, t, who, how) => {
    const m = R.m, E = R.sp, N = u32(E - 8);
    t = u32(t); who = u32(who);
    save(R, N, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: who, esi: t });
    const c = caller(R, u32(E - 0x18), r);
    r.ebp = c.A(0x0079aa80, t, 3, who);
    r.edi = c.A(0x0079aa80, t, 4, who);
    const A = r.ebp, D = r.edi, size = e => u32(e + 2);
    const drop = e => c.A(0x0079a9e0, t, e);
    const add = v => {
      m.w8(u32(N + 3), 0); m.w8(u32(N + 2), v); m.w8(N, 3); m.w8(u32(N + 1), 1);
      c.X(t, 4, m.u32(N), who);
    };
    if (A !== 0) {
      // one of kind 3 is there: more of it, to 100; one of kind 4 takes from it
      h('ae19');
      const now = Math.min(i16(m.i8(size(A)) + i8(how)), 0x64);
      m.w8(size(A), now);
      if (D === 0) return;
      h('ae3c');                                                            // untested
      const v = m.i8(size(A)), w = m.i8(size(D));
      r.ebx = u32(v - w);
      if (v === w) { drop(A); drop(D); return; }
      if (v > w) { m.w8(size(A), v - w); drop(D); } else { m.w8(size(D), w - v); drop(A); }
      return;
    }
    if (D !== 0) {
      // one of kind 4: less of it; what is over is a note of kind 3
      h('ae99');                                                            // untested
      const left = i8(m.u8(size(D)) - (how & 0xff));
      m.w8(size(D), left);
      if (left > 0) return;
      if (left < 0) add(-left);
      drop(D);
      return;
    }
    add(how);
  });
  // 0079a9e0 (thiscall on one's notes; a note; ret 4): out of the list
  def(0x0079a9e0, 1, 'none', (R, t, e) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x14), r);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 8)) <= 0) return;                                      // untested
    save(R, u32(E - 0xc), 'ebp', 'edi');
    r.ebp = u32(e);
    for (let i = 0; i < m.i8(u32(t + 8)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      r.edi = m.u32(I);
      if (c.X(t, 0x1c, r.edi) === u32(e)) { c.X(t, 0x10, r.edi, 1, 1); return; }
    }
  });
  // 00761c90 (thiscall on a person's part +0xb4; the same three; ret 0xc)
  def(0x00761c90, 3, 'u8', (R, t, a, b, d) => {
    const E = R.sp, p = u32(t - 0xb4);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: p }));
    if (c.A(0x00761720, p, 1) === 0) return 1;                               // untested
    c.A(0x0079adf0, c.under([a, b, d], () => c.A(0x00761720, p, 0)), a, b, d);
    return 1;
  });
  // ---- blocks of earlier ports, called from them -----------------------------------------------------

  // 007de4c5 (the rest of 007de3e0, game-day-sm1.js; the record, S its esp
  // with the locals, side by side the clubs ps): which file keeps a match
  // when somebody plays: 0 kept with everything, 1, 2, 3 less and less
  function keepWhere(c, m, rec, S, ps) {
    const r = c.r, kind = () => m.u8(u32(rec + 0x53)), flag = () => m.u8(u32(S + 0x11)), a = m.u32(u32(S + 0x1c));
    const part = m.u32(u32(S + 0x14)), f = (x, o) => m.u32(u32(x + o)), b24 = x => m.u8(u32(x + 0x24));
    for (const x of ps) if (c.a(0x0074ecf0, x, 1) !== 0) { h('eca6:his'); return 0; }                   // untested
    for (const x of ps) if (b24(x) === 0 && c.a(0x00755950, c.under([1], () => c.A(0x0074d2e0, x)), 1) !== 0) { h('eca6:team'); return 0; }   // untested
    if (kind() === 0xa) { h('eca6:a'); return 0; }                          // untested
    if (kind() === 9 && f(ps[0], 0x20) === 0) {
      h('e53b');                                                            // untested
      const [x, y] = ps.map(q => m.i16(u32(q + 0x48)));
      if (x >= 0x2134 || y >= 0x2134 || x + y > 0x3a98) return 0;
      if (x >= 0x1964 || y >= 0x1964 || x + y > 0x2710) return 1;
    } else if (kind() === 7) {
      h('e59c');                                                            // untested
      for (const k of [0x11, 0x12, 0x14]) if (f(rec, 0x40) !== 0 && c.X(f(rec, 0x40), 8) === k) return 0;
      return 1;
    }
    if (kind() <= 1) { h('e5fc'); m.w8(u32(S + 0x11), 2); }                 // untested
    m.w32(u32(S + 0x18), 0);
    for (let i = 0; i16(i) < m.i16(u32(a + 0x10)); m.w32(u32(S + 0x18), r.eax = ++i)) {
      r.edi = a; r.ebp = ps[0]; r.ebx = ps[1];
      const man = r.esi = c.X(u32(a + 8), 0x24, i);
      if (man === 0) continue;                                              // untested
      const X = (slot, ...x) => c.X(vb(m, man, 4), slot, ...x);
      const more = z => { r.eax = z; return z !== 0 ? flag() + 1 : flag(); };
      const same = (x, want) => c.A(0x0074d2f0, x) === want && f(x, 0x30) !== 0 && c.x(f(x, 0x30), 0x1c, 1) !== 0;
      const plain = x => f(x, 0x20) === 0 && b24(x) === 0;
      // his division
      for (const x of ps) {
        if (f(x, 0x30) === 0 || X(0x90) === 0) continue;
        r.edi = f(x, 0x30);
        if (r.edi === f(X(0x90), 0x30)) { h('ebe3:division'); return flag(); }
      }
      // his nation: its team, its clubs in a league, another nation of his
      for (const x of ps) {
        if (b24(x) !== 1) continue;
        r.edi = X(0x60);
        if (c.A(0x0074d2f0, x) === r.edi) { h('ec36'); return flag() + 1; }        // untested
      }
      for (const x of ps) {
        if (!plain(x)) continue;
        r.edi = X(0x60);
        if (same(x, r.edi)) { h('ebc9'); return more(m.u8(u32(f(x, 0x30) + 0x8d))); }
      }
      for (const x of ps) {
        if (!plain(x) || X(0x84) === 0) continue;
        r.edi = c.A(0x0074d2f0, X(0x84));                                   // untested
        if (same(x, r.edi)) { h('ebfc'); return more(m.u8(u32(f(x, 0x30) + 0x8d))); }
      }
      // a club he had, and the nation of the one he has (slot 0x98)
      for (const x of ps) {
        if (c.A(0x0074d2e0, x) === 0) continue;
        r.edi = m.u32(vb(m, man, 4));
        if ((X(0x1b0, c.A(0x0074d2e0, x)) & 0xff) !== 0) { h('ec16'); return more(f(x, 0x20)); }
      }
      for (const x of ps) {
        if (!plain(x) || X(0x98) === 0 || f(X(0x98), 0x9c) === 0) continue;
        r.edi = f(X(0x98), 0x9c);
        if (same(x, r.edi)) { h('ec24'); return more(m.u8(u32(f(x, 0x30) + 0x8d))); }
      }
      // somebody he has or looks for in one of the teams
      for (let side = 0; side < 2; m.w8(u32(S + 0x13), ++side)) {
        if (side === 0) m.w8(u32(S + 0x13), 0);
        const o = u32(rec + side * 0x688);
        r.ebp = side * 0x688;
        r.ebx = lo(r.ebx, 0);
        m.w8(u32(S + 0x12), 0);
        for (let k = 0; k < m.i8(u32(o + 0x5a8)); m.w8(u32(S + 0x12), ++k), r.ebx = lo(r.ebx, k)) {
          if (k >= 0xb && m.u8(u32(o + (k << 6) + 0x687)) === 0) continue;
          const id = m.u32(u32(o + (k << 6) + 0x66c));
          if (id === NONE) continue;
          const p = r.edi = person(c, m, id);
          if (p === 0 || c.x(p, 0x144) !== 0) continue;
          const t98 = () => X(0x98), t90 = () => X(0x90);
          if (t98() !== 0 && c.a(0x0066f330, part, p, t98()) !== 0) { h('ebe3:list'); return flag(); }
          if (c.a(0x0066df40, part, p, man) !== 0) { h('ebe3:looks'); return flag(); }
          if (t90() === 0) continue;
          r.ebx = m.u32(p);
          if (c.X(p, 0xe4, t90()) !== 0 || c.X(p, 0xe4, t90()) !== 0) { h('ebe3:his'); return flag(); }
          r.ebx = lo(r.ebx, k);
        }
      }
    }
    r.esi = rec;
    const comp = () => f(rec, 8), K = () => c.x(comp(), 0x60);
    if (c.x(comp(), 0x1c, 1) !== 0 && c.x(comp(), 0x38) !== 0) {
      h('eb7e');                                                            // untested
      if (K() === 0) return m.i16(u32(comp() + 0x60)) > 0xf || m.i16(u32(ps[1] + 0x48)) + m.i16(u32(ps[0] + 0x48)) > 0x2ee0 ? 1 : 2;
      if (K() === 1) return 2;
    }
    // 4, 5, 7 and 9: 2 (the table at 007decc8)
    return [4, 5, 7, 9].includes(kind()) ? 2 : 3;
  }

  // 0076ddf0 (a person's virtual function; three dwords): the thunk of
  // 00761c90: this moved by its own offset (this - 4) and 0xcc
  def(0x0076ddf0, 3, 'u8', (R, t, a, b, d) => R.port(0x00761c90)(R, u32(u32(t) - R.m.u32(u32(u32(t) - 4)) + 0xcc), a, b, d));

  // ---- the injured who are due -------------------------------------------------------------------------

  // 0065ec70 (cdecl, a qsort's order): by the day +8 of what each points at
  def(0x0065ec70, 2, 'u32', (R, t, a, b) => {
    const m = R.m;
    a = u32(a); b = u32(b);
    if (a === 0) { h('ec78'); return b !== 0 ? NONE : 0; }                    // untested
    if (b === 0) { h('ec89'); return 1; }                                   // untested
    save(R, R.sp, 'esi', 'edi');
    const D = p => { const x = u32(m.u32(p) + 8); return m.u16(u32(x + 6)) * 0x10000 + m.i16(u32(x + 4)); };
    const p = D(a), q = D(b);
    return p < q ? NONE : p > q ? 1 : 0;
  });
  // 0065f6e0 (thiscall, this not used; an entry; ret 4): the news of a man
  // whose recovery is looked at (kind 0x00bfa314)
  def(0x0065f6e0, 1, 'none', (R, t, e) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), FLAG = 0x00d51cc4, NEWS = 0x00d51cc0, M = u32(S + 4);
    e = u32(e);
    const done = seh(R, E, 0x00a6a1d6);
    try {
      save(R, E - 0x34, 'esi');
      const r = regs(R, {}), c = caller(R, S, r);
      if ((m.u8(FLAG) & 1) === 0) {
        h('f702');                                                          // untested
        m.w32(FLAG, m.u32(FLAG) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(NEWS, c.A(PART, null, m.u8(0x00d0d30e)));
        m.w32(u32(E - 4), NONE);
      }
      c.A(0x0074b770, M);
      m.w32(M, 0x00bfa314);
      m.w32(u32(M + 4), 0x00bfa308);
      m.w32(u32(M + 0x20), 0);
      r.esi = e;
      m.w32(u32(E - 4), 1);
      c.A(0x00578350, M, e, RNG);
      const id = m.u32(u32(e + 4));
      if (id === NONE) return;                                              // untested
      const p = r.esi = person(c, m, id);
      if (p === 0) return;                                                  // untested
      c.X(p, 0x90);
      c.A(0x0064ffd0, m.u32(NEWS), M, p, 3, 0);
    } finally { done(); }
  });
  // 004e77c0 (thiscall on a folder; a name and its type, the new name, the
  // new type by value; ret 0x1c): a file of it renamed (00980740)
  def(0x004e77c0, 7, 'u32', (R, t, n1, t1, n2, vt, w1, w2, w3) => {
    const m = R.m, E = R.sp, O = u32(E - 0x24);
    t = u32(t);
    const done = seh(R, E, 0x00a527f8);
    try {
      m.w32(u32(E - 0x14), t);
      m.w32(O, 0x00ab60ac);
      m.w32(u32(O + 4), w1); m.w32(u32(O + 8), w2); m.w16(u32(O + 0xc), w3);
      m.w32(u32(E - 0x10), O);
      m.w32(u32(E - 4), 0);
      [n1, t1, n2].forEach((v, i) => m.w32(u32(E - 0x30 + 4 * i), v));
      return withRegs(R, regs(R, {}), () => {
        R.sp = u32(E - 0x34);
        try { return R.call(0x00980740, t, u32(n1), u32(t1), u32(n2), O, t); } finally { R.sp = E; }
      });
    } finally { done(); }
  });
  // 008bfb50 (thiscall on eight lists of numbers; which, a number; ret 8): its
  // place in that list, -1 when it is not there
  def(0x008bfb50, 2, 'u16', (R, t, k, id) => {
    const m = R.m, E = R.sp;
    k = i8(k); id = u32(id);
    if (k < 0 || k >= 8) return u32((k & 0xff) | 0xffff);                    // untested
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const l = u32(u32(t) + 12 * k), r = regs(R, { ebx: id, ebp: NONE, esi: 0, edi: l });
    const c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i16(i) < m.i16(u32(l + 0xc)); r.esi = ++i) {
      if (c.X(u32(l + 4), 0x24, i) === id) { h('fb89'); return i & 0xffff; } // untested
    }
    return 0xffff;
  });
  // 008bfba0 (the same; ret 8): the number out of that list; al 1 when it was there
  def(0x008bfba0, 2, 'u8', (R, t, k, id) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const c = caller(R, u32(E - 8), regs(R, { ebx: u32(k), esi: t }));
    const i = i16(c.A(0x008bfb50, t, k, id)), j = i8(k);
    if (j < 0 || j >= 8 || i < 0 || i >= m.i16(u32(t + 12 * j + 0xc))) return 0;
    h('fbd7');                                                               // untested
    c.X(u32(t + 12 * j + 4), 0x10, i, 1, 1);
    return 1;
  });
  const api = { PORTS: P, SPEC, HIT, homeEdge, keepWhere };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayM22 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
