// W2-SM2: what the shortlist, contract and morale steps still called,
// ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md, W2-SM2).
//
//   00693610  (thiscall on the news of interest; a club, a person, his kind
//             of contract, a flag; ret 0x10) a club's interest in a player
//             told: what is said of it, and to whom
//   00645ec0  (thiscall; a person, two teams; ret 0xc) the players of the
//             club he leaves who are unsettled by it
//   006d8760  (thiscall on the TRANSFER_MANAGER; a person, a club, an entry
//             of the shortlist; ret 0xc) an offer to take him on loan made
//   0088f710  (thiscall on a competition; a stage, a season; ret 8) the
//             rounds of a two-legged final built
//
// Conventions as in game-day-mov.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call with the callee-saved registers the original holds then
// (R.regs). x87 runs at 53-bit precision (JS doubles); _ftol (00a40030) is
// inline; constants are read from .rdata by address. Branches the recorded
// calls do not take are marked untested (h(...) labels: the block's
// address) or stop with "not ported".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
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

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-sm2.test.js)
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
    // a call that returns a double
    o.D = (addr, ecx, ...a) => C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a);
    // _ftol called here, returning to ra
    o.ftol = (ra, x) => withRegs(R, r, () => ftolAt(R, o.esp, ra, x));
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
  const TEB = 0x0efe0000;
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

  const FREE = 0x00a3ff52, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, NOW = 0x00d54f9c, YEAR = 0x00d54f9e;
  const NEW = 0x009740c0, DELETE = 0x009740b0, PART = 0x009824d0;
  // an offer: +4 the person, +8 the club, +0x14 the fee, +0x18 the kind,
  // +0x1c its index, +0x20 its number, +0x24 its state
  const KIND = 0x2c, COUNT = 0x38, ITEM = 0x3c;           // its vtable slots

  // the locals at S: dwords (w, r, i signed), words (h, rh), bytes (b, g)
  const frame = (m, S) => ({
    w: (k, v) => m.w32(u32(S + k), v), r: k => m.u32(u32(S + k)), i: k => m.i32(u32(S + k)),
    h: (k, v) => m.w16(u32(S + k), v), rh: k => m.u16(u32(S + k)),
    b: (k, v) => m.w8(u32(S + k), v), g: k => m.u8(u32(S + k)),
  });
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // a function that only jumps to another, with another this
  const jump = (addr, to, n, base) => def(addr, n, 'u32', (R, t, ...a) => C(R, R.sp, regs(R, {}), to, base(R.m, u32(t)), ...a.slice(0, n)));

  // ---- a loan offer made -----------------------------------------------------------

  // 006d8760 (thiscall on the manager; a person, a club, an entry of its
  // shortlist; ret 0xc): a loan offer (the 0x60-byte object of vftable
  // 00afc81c) for how long (+0x54, a bit), what share of his wages (+0x5d)
  // and what fee (+0x14; +0x58 three times it); given in (006d6700, whose
  // result is returned) or, when nothing suits, deleted: -1
  def(0x006d8760, 3, 'u32', (R, t, who, club, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); e = u32(e);
    const done = seh(R, E, 0x00a6decb), LOAN = 0x00afc81c;
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi', 'edi');
      const r = regs(R, { edi: who }), c = caller(R, E - 0x18, r);
      const vt = r.esi = m.u32(who);
      void vt;
      const own = c.A(0x00723c90, who);
      const deal = c.X(who, 0xe4, own);
      if (deal === 0 || (m.u8(u32(deal + 0x26)) & 0x40) !== 0) { h('8b35'); return 0xffffffff; }
      if (i16(c.A(0x00762880, deal, DATE, 0)) < 0x3c) { h('8b35:3c'); return 0xffffffff; }
      const o = r.esi = c.A(NEW, null, 0x60);
      m.w32(u32(E + 4), o);
      m.w32(u32(E - 4), 0);
      if (o !== 0) { c.A(0x00719e40, o); m.w32(o, LOAN); }
      m.w32(u32(E - 4), 0xffffffff);
      const drop = () => {
        m.w32(o, LOAN);
        c.A(0x00719570, o);
        c.A(DELETE, null, o);
        return 0xffffffff;
      };
      const pl = () => c.A(0x00722050, who);
      if (pl() === 0 || c.X(vb(m, pl(), 4), 0xdc) === 0) {
        h('8b1b');                                                      // untested
        return o === 0 ? 0xffffffff : drop();
      }
      saveReg(R, u32(E - 0x1c), 'ebx');
      r.ebx = club;
      saveReg(R, u32(E - 0x20), 'ebp');
      r.ebp = e;
      c.esp = u32(E - 0x20);
      m.w32(u32(o + 4), who);
      m.w32(u32(o + 8), club);
      if (m.u8(u32(e + 0x24)) === 1) {
        h('8837');
        m.w16(u32(o + 0x54), 0x1000);
        m.w8(u32(e + 0x24), 4);
      } else {
        if (club !== 0 && c.A(0x0074d2f0, club) !== 0) m.w16(u32(o + 0x54), c.A(0x006c22d0, t, c.A(0x0074d2f0, club)));
        else { h('8869'); m.w16(u32(o + 0x54), 4); }                    // untested
        m.w8(u32(e + 0x24), 5);
      }
      const l = c.A(0x006c02f0, t, club);
      if (l !== 0) {
        m.w32(u32(E + 8), c.X(l, 8, who, club));
        const his = r.ebp = c.A(0x00723c90, who);
        if (his !== 0) {
          const l2 = c.A(0x006c02f0, t, his);
          if (l2 !== 0) c.A(0x00808e70, l2, u32(E + 8), his, club);
        }
        const w = c.A(0x006c0120, t, m.u16(u32(o + 0x54)), m.u32(u32(E + 8)));
        m.w16(u32(o + 0x54), w);
        if ((w & 0xffff) === 0) { h('88d3'); return drop(); }           // untested
      } else h('88d9');                                                 // untested
      m.w32(u32(o + 0x58), 0xffffffff);
      m.w32(u32(o + 0x14), 0xffffffff);
      c.A(0x00755950, c.X(who, 0x98, 0));
      const pay = r.ebp = m.i32(u32(c.X(vb(m, pl(), 4), 0xdc) + 0x10));
      const f = m.u32(u32(c.A(0x0074d2e0, club) + 0xd0));
      let x = i32(c.X(f, 0x20, who, 1, m.i8(u32(e + 0x26))));
      x = pay !== 0 ? div(Math.imul(x, 0x64), pay) : 0x64;
      x = div(Math.imul(Math.imul(x, 5) + 0x19 | 0, 2), 10);
      const cap = x > 0x64 ? 0x64 : x;
      m.w32(u32(E + 4), cap);
      m.w8(u32(o + 0x5d), 0);
      if ((c.A(0x00755950, c.X(who, 0x98, 0)) & 0xff) === 0 && m.u8(u32(e + 0x24)) !== 4) {
        // ten per cent more at a time until his club takes it
        const share = () => m.u8(u32(o + 0x5d));
        const ok = () => {
          const s = share();
          const [p, his] = c.under([e, s], () => { const p0 = pl(); return [p0, c.under([p0], () => c.X(who, 0x90))]; });
          r.ebp = t;
          return c.a(0x006c0e30, t, club, his, p, e, s) !== 0;
        };
        while (!ok()) {
          const s = share();
          if (i8(s) >= cap) { h('89cc'); return drop(); }
          const n = i8(s + 0xa), top = cap < 0x64 ? cap : 0x64;
          m.w8(u32(o + 0x5d), n < 0 ? 0 : n <= i8(top) ? n : top);
        }
        h('8a33');
      } else {
        h('8a28');
        r.ebp = t;
        m.w8(u32(o + 0x5d), cap);
      }
      m.w8(u32(o + 0x5d), Math.imul(div(m.i8(u32(o + 0x5d)), 10), 10));
      if ((c.A(0x006caf50, null, club, who, 3, 1) & 0xff) === 0) { h('8aca'); return drop(); }
      if (m.u8(u32(e + 0x24)) === 4) {
        h('8a6f');
        const p = c.under([1], pl);
        const a = r.ebp = div(c.A(0x0076aa90, p, 1), 4);
        const q = c.under([e], pl);
        const tm = c.under([q, e], () => c.A(0x0074d2e0, club));
        let v = div(c.A(0x00759420, tm, q, e), 2);
        if (a < v) v = a;
        if (v >= m.i32(u32(e + 0xc))) v = m.i32(u32(e + 0xc));
        m.w32(u32(o + 0x14), v);
        m.w32(u32(o + 0x58), Math.imul(v, 3));
        if (v <= 0) { h('8aca:0'); return drop(); }
        r.ebp = t;
      }
      return c.A(0x006d6700, t, o, 0);
    } finally { done(); }
  });
  // 006c22d0 (thiscall; a nation; ret 4): how long its loans last, a bit
  def(0x006c22d0, 1, 'u32', (R, t, n) => {
    const E = R.sp;
    n = u32(n);
    save(R, E, 'esi');
    const r = regs(R, { esi: n }), c = caller(R, E - 4, r);
    if (c.X(n, 8) === 0x322) { h('22e3'); return lo16(r.eax, 0x20); }   // untested
    return c.X(n, 8) !== 0x673 ? 4 : 0x1000;
  });
  // 006c0120 (thiscall; a length wanted, those allowed; ret 8): that one
  // when it is allowed, else the nearest: shorter ones for a longer than all
  // the bits, longer ones for the others; 0 when none is
  def(0x006c0120, 2, 'u32', (R, t, a, mask) => {
    const m = R.m, E = R.sp;
    a = u32(a); mask = u32(mask);
    if ((a & mask & 0xffff) !== 0) return lo16(a & mask, a);
    h('0131');                                                          // untested to the end
    if ((mask & 0xffff) === 0) { m.w32(u32(E + 4), 0); return lo16(a & mask, 0); }
    let x = i16(a), k = a, eax = u32(a & mask);
    if (x === 0) { k = 1; m.w32(u32(E + 4), 1); x = 1; }
    if (x > i16(mask)) {
      for (;;) {
        if ((k & mask & 0xffff) !== 0) return lo16(eax, x);
        x >>= 1;
        m.w16(u32(E + 4), x);
        if (x === 0) return lo16(eax, 0);
        k = m.u32(u32(E + 4));
      }
    }
    save(R, E, 'esi');
    for (;;) {
      if ((k & mask & 0xffff) !== 0) return lo16(eax, x);
      k = u32(k << 1);
      x = i16(k);
      m.w32(u32(E + 4), k);
      if (x === 0) return lo16(eax, 0);
    }
  });

  // 00808e20 (thiscall on a nation's rules; a person, a club; ret 8): the
  // lengths of loan his age and club allow (+0xa of the entry), 0 when he
  // may not go, 0x1fff without an entry
  def(0x00808e20, 2, 'u32', (R, t, who, club) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: u32(who), esi: t }), c = caller(R, E - 8, r);
    if (c.a(0x00807060, t, club, who, DATE) === 0) { h('8e3c'); return lo16(r.eax, 0); }   // untested
    const e = c.A(0x00806b00, t, who);
    if (e === 0) { h('8e59'); return 0x1fff; }                          // untested
    return lo16(e, R.m.u16(u32(e + 0xa)));
  });
  // 00806b00 (thiscall; a person; ret 4): the first entry of the list +0x1c
  // of kind 0 whose condition (+8) he meets; 008078b0 (his club): the one of
  // kind 1 for everybody or for his nation with +8 = 2
  const look = (R, t, body) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    m.w8(I, 0);
    const r = regs(R, { edi: t }), c = caller(R, E - 0x14, r), l = u32(t + 0x1c);
    r.ebx = lo(r.ebx || 0, 0);
    for (let i = 0; i < m.i8(u32(t + 0x24)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      const e = body(r, l, () => c.X(l, 0x24, m.u32(I)), c);
      if (e) return e;
    }
    return 0;
  };
  def(0x00806b00, 1, 'u32', (R, t, who) => {
    const m = R.m;
    t = u32(t);
    return look(R, t, (r, l, get, c) => {
      r.ebp = l;
      const e = r.esi = get();
      return m.u8(e) === 0 && c.a(0x008065e0, t, m.u8(u32(e + 8)), who) !== 0 ? e : 0;
    });
  });
  def(0x008078b0, 1, 'u32', (R, t, club) => {
    const m = R.m;
    t = u32(t); club = u32(club);
    return look(R, t, (r, l, get) => {
      if (m.i8(u32(t + 0x24)) > 0) { r.ebp = club; r.esi = l; }
      const e = get();
      if (m.u8(e) !== 1) return 0;
      const n = m.u32(u32(e + 4));
      h('78e1');
      return (n === 0 || (club !== 0 && m.u32(u32(club + 0x30)) === n)) && m.u8(u32(e + 8)) === 2 ? e : 0;
    });
  });
  // 008065e0 (thiscall; a condition, a person; ret 8): 1 anybody, 2 a player
  // under 24, by the date, and 3 one over 23 or, younger, by the date
  def(0x008065e0, 2, 'u32', (R, t, kind, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), F = frame(m, S);
    t = u32(t); p = u32(p); kind &= 0xff;
    save(R, E - 0x10, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    r.eax = lo(r.eax, kind);
    F.w(4, 0);
    if (kind === 1) return r.eax;
    if (kind !== 2 && kind !== 3) { h('66d4'); return lo(r.eax, 0); }   // untested
    h('65fa');                                                          // untested to the end
    const age = i8(c.X(p, 0x28, 0));
    if (kind === 2 && age >= 0x18) return lo(r.eax, 0);
    if (kind === 3 && age > 0x17) return lo(r.eax, 1);
    const y = m.u16(u32(m.u32(u32(t + 0x34)) + 0x3c));
    r.esi = DATE_VT;
    F.w(0xc, DATE_VT);
    if (kind === 2) c.A(0x009773e0, u32(S + 0xc), 1, 0, y + 1, 0);
    else c.A(0x009773e0, u32(S + 0xc), 0x1f, 0xb, y, 0);
    F.w(4, DATE_VT); F.h(8, m.u16(NOW)); F.h(0xa, m.u16(YEAR));
    return lo(r.eax, c.a(kind === 2 ? 0x00461390 : 0x00420d80, u32(S + 4), u32(S + 0xc)) !== 0 ? 1 : 0);
  });
  // 00808e70 (thiscall; the lengths, his club, the club that asks; ret 0xc):
  // the lengths his own nation does not allow at their end taken out
  def(0x00808e70, 3, 'u32', (R, t, W, his, club) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x30), F = frame(m, S);
    t = u32(t); W = u32(W); his = u32(his); club = u32(club);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a7dc98);
    try {
      save(R, A - 0x24, 'ebx', 'esi', 'edi');
      F.w(0x10, DATE_VT); F.h(0x16, 0x76c); F.h(0x14, 0);
      const r = regs(R, { edi: t, ebp: u32(E - 4), ebx: his }), c = caller(R, S, r);
      F.w(0x2c, 0);
      if (c.A(0x008078b0, t, his) === 0) return 0;
      h('8eba');                                                        // untested to the end
      for (let b = 1; b < 0x1000; b <<= 1) {
        r.esi = b;
        if ((m.u16(W) & b) === 0) continue;
        const d = c.A(0x00719260, null, u32(S + 0x18), b, club);
        F.h(0x16, m.u16(u32(d + 6)));
        F.h(0x14, m.u16(u32(d + 4)));
        F.w(0x18, DATE_VT);
        if (c.a(0x00807060, t, his, 0, u32(S + 0x10)) === 0) m.w16(W, m.u16(W) - b);
      }
      return r.eax;
    } finally { done(); }
  });

  // ---- a club's interest told ---------------------------------------------------------

  // 00693610 (thiscall on the news of interest; a person, a club, his kind of
  // contract, a flag: 1 the club bids already; ret 0x10): what is said of
  // it (+0x14, a number of the message 0056df90 builds), to both clubs, to
  // the player and to their nations; the players of the club he would leave
  // who take it badly (00645ec0). What the manager of the club, when a
  // human's, says of him (00693cda .. 0069440a) is not ported.
  def(0x00693610, 4, 'u32', (R, t, who, club, kind, flag_) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); kind = u32(kind);
    const done = seh(R, E, 0x00a6b446);
    try {
      saveReg(R, u32(E - 0x160), 'ebx');
      save(R, E - 0x160, 'ebp', 'esi', 'edi');
      const S = u32(E - 0x16c), F = frame(m, S), M = u32(S + 0x88), SAY = u32(S + 0x2c), RND = 0x00eee510;
      const r = regs(R, { ebx: who, ebp: club }), c = caller(R, S, r);
      const flag = () => F.g(0x17c);
      F.w(0x44, t);
      if (who === 0 && club === 0) { h('3645'); return r.eax; }         // untested
      if (c.x(who, 0x154) !== 0) { h('55d4'); return r.eax; }           // untested
      r.esi = c.A(PART, null, m.u8(0x00d0d30e));
      F.w(0x80, r.esi);
      c.under([undefined], () => c.A(PART, null, m.u8(0x00d0d314)));
      F.w(0x34, r.eax);
      c.A(0x00621780, M);
      r.edi = 0;
      F.w(0x168, 0);
      F.w(0x84, c.A(PART, null, m.u8(0x00d0d315)));
      for (const k of [0x24, 0x54, 0x1c, 0x5c, 0x60, 0x50, 0x48, 0x3c, 0x7c, 0x6c, 0x28, 0x58, 0x74, 0x40, 0x64, 0x68, 0x70, 0x78]) F.w(k, 0);
      F.b(0x14, 0);
      const news = F.r(0x34);
      if (r.esi === 0 || news === 0) { h('55d4:0'); return r.eax; }     // untested
      if (c.a(0x0061f580, r.eax, who) !== 0) { h('3725'); if (flag() === 0) return lo(r.eax, 0); }   // untested
      const team = x => c.A(0x0074d2e0, x), nat = x => c.A(0x0074d2f0, x);
      const pl = x => c.A(0x00722050, x), first = x => c.A(0x007ce5c0, vb(m, x, 4));
      const rnd = n => i32(c.A(0x00982790, RND, n));
      const level = x => c.A(0x00754570, team(x));                      // (a word)
      if (club !== 0 && team(club) !== 0 && flag() === 0 && (c.A(0x007225c0, null, kind) & 0xff) === 0) {
        if (c.a(0x00754400, team(club)) === 0xff) { h('3772'); return r.eax; }   // untested
        if (c.a(0x00754400, team(club)) === 0xfe) { h('3788'); return r.eax; }   // untested
      }
      const at90 = x => m.u32(u32(team(x) + 0xb4));                     // (his assistant)
      if (team(club) !== 0 && at90(club) !== 0 && first(at90(club)) !== 0) F.w(0x54, first(at90(club)));
      const boss = x => c.A(0x00753030, team(x));
      if (team(club) !== 0 && boss(club) !== 0 && first(boss(club)) !== 0) F.w(0x24, first(boss(club)));
      if (c.X(who, 0x90) !== 0) {
        const o = r.esi = c.A(0x00723c90, who);
        F.w(0x1c, o);
        if (o !== 0) {
          if (team(o) !== 0 && at90(o) !== 0 && first(at90(o)) !== 0) F.w(0x60, first(at90(o)));
          if (team(o) !== 0 && boss(o) !== 0 && first(boss(o)) !== 0) F.w(0x5c, first(boss(o)));
          if (club !== 0 && m.u32(u32(o + 0x1c)) === m.u32(u32(club + 0x1c))) { h('3935'); return m.u32(u32(o + 0x1c)); }   // untested
        }
      } else { h('393d'); r.esi = F.r(0x1c); }                          // untested
      const own = F.r(0x1c);
      if ((c.A(0x00722520, null, kind) & 0xff) !== 0) r.edi = who; else { h('3959'); F.w(0x50, who); }   // 3959 untested
      const him = r.edi;                                                // the player, 0 for another
      if (c.X(who, 0x60) !== 0) F.w(0x48, c.X(who, 0x60));
      if (nat(club) !== 0) F.w(0x3c, nat(club));
      if (own !== 0 && nat(own) !== 0) F.w(0x7c, nat(own));
      F.w(0x4c, c.A(0x0068ef20, t, who, club, 1));
      if (F.r(0x4c) !== 0) F.w(0x6c, c.A(0x0068f150, t, who, club, F.r(0x4c), 1));
      if (pl(who) !== 0) {
        const p = c.under([1], () => pl(who));
        F.w(0x28, c.A(0x0076aa90, p, 1));
      }
      if (pl(who) !== 0) {
        if (F.i(0x28) > i32(c.X(pl(who), 0x1c))) {
          c.X(pl(who), 0x1c);
          const p = r.esi = pl(who);
          const d = div(F.i(0x28) - i32(c.X(pl(who), 0x1c)), 2);
          F.w(0x20, d);
          const v = c.X(p, 0x1c);
          r.esi = own;
          F.w(0x28, d + v);
        }
        if (F.i(0x28) < 0x7530 && flag() === 0) { h('3a5d'); return lo(r.eax, 0); }
      }
      if (c.a(0x0074ecf0, club, 0) !== 0) { h('3a79'); F.b(0x17c, 1); }
      if (own !== 0 && m.u32(u32(own + 0x20)) !== 0 && flag() === 0) { h('3a8c'); return lo(r.eax, 0); }   // untested
      const age = () => i8(c.X(him, 0x28, 0));
      const rep = x => m.i16(u32(x + 0x48));
      const cur = x => i16(c.X(pl(x), 0x10));                           // his standing now
      if (him !== 0 && age() < 0x18 && pl(him) !== 0) {
        h('3abb');
        const w = i16(c.X(pl(him), 8)) * 0x46;
        if (w > rep(club) && m.u32(u32(club + 0x20)) === 0 && cur(him) > 0x5dc) {
          h('3af5');
          F.w(0x58, c.A(0x0067ba20, t, c.under([club], () => pl(him)), club));
        }
      }
      const fin = x => m.u32(u32(team(x) + 0xd0));
      if (club !== 0) {
        if (him !== 0 && team(club) !== 0) {
          const w = c.A(0x0067b570, t, c.under([him, 0], () => team(club)), him, 0);
          F.w(0x40, w);
          if (w !== 0 && m.i32(u32(w + 0x18)) > -1) {
            h('3b46');
            const x = r.esi = c.A(0x00404730, m.u32(u32(t + 0x60)), m.u32(u32(w + 0x18)));
            const k = m.u32(u32(w + 0x18));
            if (x !== 0 && k !== m.u32(u32(w + 0x14)) && k !== 0 && c.X(x, 0x90) !== 0 && team(F.r(0x1c)) !== 0) {
              const a = r.ebx = team(c.X(x, 0x90)), b = team(F.r(0x1c));
              r.ebx = who;
              if (a !== b) { h('3bab'); F.w(0x74, x); }
            }
          }
        }
        if (team(club) !== 0 && fin(club) !== 0) F.w(0x68, c.X(fin(club), 0x20, him, 1, 1));
      }
      if (him !== 0) {
        r.esi = own;
        if (own !== 0 && c.X(him, 0xe4, own) !== 0) {
          const d = c.X(him, 0xe4, own);
          if (d !== 0) {
            F.w(0x78, m.u32(u32(d + 0x10)));
            const x = c.X(d, 0x54);
            if (x !== 0) { h('3c26'); F.w(0x70, m.u32(u32(x + 4))); }
          }
        }
      }
      const want = r.esi = F.r(0x40);
      if (want !== 0) {
        const k = m.u8(u32(want + 0x26));
        if (flag() === 0 && club !== 0 && team(club) !== 0 && (k === 3 || k === 4)) {
          h('3c5a');
          const w = m.u16(u32(want + 2));
          const tm = c.under([w, 2], () => team(club));
          r.esi = t;
          const x = c.A(0x0067b660, t, tm, w, 2);
          if (x !== 0 && m.i32(u32(x + 0x1c)) > -1) {
            const y = c.A(0x00404730, m.u32(u32(t + 0x60)), m.u32(u32(x + 0x1c)));
            if (y !== 0) { h('3c93'); F.w(0x64, y); }
          }
        }
        if (m.u8(u32(want + 0x25)) === 3) { h('3c9f'); return want; }
      }
      F.b(0x13, 0); F.b(0x3a, 0);
      const mgr = F.r(0x24);
      if (flag() !== 0 && mgr !== 0 && c.x(mgr, 0x140) !== 0 && him !== 0) no(0x00693ce2);
      r.esi = kind;

      // what is said: 0 nothing
      const say = () => {
        const is = (f, k) => (c.A(f, null, k) & 0xff) !== 0;
        if (is(0x007225c0, kind) && (is(0x007225c0, c.X(who, 0x9c)) || is(0x007225c0, c.X(who, 0x88)))) {
          h('445c');                                                    // untested to the end
          if (club === 0) return 0;
          const st = F.r(0x50), as = r.ebx = F.r(0x54);
          if (as !== 0 && own !== 0 && F.r(0x60) !== 0 && st !== 0) {
            const x = team(own);
            r.esi = news;
            if (c.a(0x00613be0, news, x) === 0) c.A(0x00613c20, news, team(own));
          }
          if (own !== 0 && st !== 0) {
            r.esi = own;
            const x = team(own);
            r.ebx = news;
            if (c.a(0x00613be0, news, x) !== 0) return 4;
            return c.a(0x00613c20, news, team(own)) !== 0 ? 5 : 6;
          }
          return st === 0 ? 0 : as !== 0 ? 7 : 8;
        }
        if (!is(0x00722520, kind)) { h('52fd'); return 0; }             // untested
        if (!is(0x00722520, c.X(who, 0x9c)) && !is(0x00722520, c.X(who, 0x88))) { h('52fd:2'); return 0; }
        if (club === 0 || him === 0 || own === 0) { h('52e7'); return flag() === 0 ? 0 : 0x51; }   // untested
        r.esi = own;
        F.b(0x3b, 0);
        const n1 = F.r(0x3c), his = F.r(0x48), big = () => F.i(0x28) > 0x7530;
        const deal = () => c.X(him, 0xe4, own);
        const known = () => nat(own) !== 0;
        const better = () => mgr !== 0 && F.r(0x4c) !== 0 && rep(F.r(0x4c)) > rep(own) + 0x2ee;
        const good = () => pl(him) !== 0 && cur(him) > 0x5dc;
        const mood = () => i8(c.X(vb(m, pl(him), 4), 0x20));
        if (deal() !== 0) {
          const d = c.under([DATE, 0], () => deal());
          if (i16(c.A(0x00762880, d, DATE, 0)) < 0xfa && flag() === 0) {
            h('45f5');
            if (c.x(him, 0x68) > 0xa && age() > 0x18) {
              h('4615');
              r.esi = n1; r.ebx = his;
              if (n1 !== 0 && his !== 0 && n1 !== his && known() && n1 !== nat(own) && better() && good() && mood() > 1) return 0x23;
            }
            r.esi = n1; r.ebx = his;
            if (age() > 0x18 && n1 !== 0 && his !== 0 && n1 === his && known() && n1 === nat(own) && better() && good() && mood() > 1) return 0xd;
          }
        }
        // (a club without +0x88 and with +0x90, and no manager: the next
        // two left out)
        let next = true;
        if (m.u32(u32(club + 0x88)) === 0 && m.u32(u32(club + 0x90)) !== 0) {
          h('4786');
          if (mgr === 0) next = false;
          else if (good() && big() && n1 !== 0 && his !== 0 && n1 === his && known() && n1 === nat(own)) {
            h('47f1');
            const p = r.esi = pl(him), y = r.ebx = i16(level(club));
            if (i16(c.X(p, 0x10)) + 0x4e2 > y && rnd(4) === 0) return 0x26;
          }
        }
        let bids = true;
        if (next && mgr !== 0) {
          r.ebx = who;
          if (F.r(0x58) !== 0) {
            h('4846');
            if (good()) {
              r.ebx = own;
              if (big()) {
                r.esi = n1;
                if (n1 !== 0 && known() && n1 === nat(own)) return 0x28;
              }
            }
          }
          r.ebx = own;
          if (c.a(0x006796f0, club) !== 0) {
            h('48aa');                                                  // untested
            const x = m.u32(u32(own + 0x30));
            if (x !== 0 && c.x(x, 0x1c, 1) !== 0 && c.a(0x0074eb90, own, club) !== 0) {
              r.esi = F.r(0x28);
              if (big()) return 0x2a;
              bids = false;
            }
          }
        }
        // the player's standing, against a share of the club's or the other
        // way round (the word of the club is read before the call)
        const both = x => { const q = rep(x); const p = pl(him); r.esi = lo16(r.esi, q); const v = i16(c.X(p, 0x10)); F.w(0x18, q); return [v, q]; };
        const past = () => c.a(0x007a7420, r.eax) !== 0;
        let deep = mgr !== 0;                                           // (F: 00694b95)
        if (bids) {
          r.esi = F.r(0x28);
          if (big() && team(club) !== 0) {
            team(club);
            if (past() && F.r(0x4c) !== 0) {
              h('491b');
              if (mgr === 0) deep = false;
              else if (pl(him) !== 0) {
                const v = cur(him);
                F.w(0x18, v);
                const x = v * f64(m, 0x00adb5c8);
                w64(m, u32(S + 0x2c), x);
                const y = i16(level(club));
                F.w(0x18, y);
                if (y < x) { h('4979'); if (rnd(8) === 0) return 0x29; }
              }
            }
          }
        }
        r.ebx = own;
        if (deep) {
          h('4999');
          if (team(club) !== 0 && c.a(0x00754f20, team(club)) !== 0 && rep(club) < 0x1b58 && big() && fin(club) !== 0) {
            h('49db');
            const v = i32(c.X(fin(club), 0x30));
            F.w(0x18, v);
            if (F.i(0x28) * f64(m, 0x00ab6d28) > v) return 0x20;
          }
          if (c.a(0x0074ecc0, own, club) !== 0) {
            h('4a18');
            const a = m.u32(u32(own + 0x30)), b = m.u32(u32(club + 0x30));
            if (a !== 0 && b !== 0 && a === b && team(own) !== 0 && c.a(0x00754400, team(own)) !== 0xfe) return 0x22;
          }
          if (n1 !== 0 && F.r(0x7c) !== 0 && his !== 0 && n1 !== F.r(0x7c) && age() > 0x1e && pl(him) !== 0) {
            h('4a85');
            const p = pl(him), q = rep(club);
            r.esi = lo16(r.esi, q);
            const ch = i16(c.X(p, 0x10)) > q ? m.u32(u32(club + 0x30)) : 0;
            if (ch !== 0 && c.x(ch, 0x1c, 1) !== 0) {
              h('4aac');
              if (i8(c.X(m.u32(u32(club + 0x30)), 0x60)) > 0 && deal() !== 0 && (m.u8(u32(deal() + 0x26)) & 9) !== 0) return 0x24;
            }
          }
          if (c.a(0x00613c20, news, team(club)) !== 0) {
            h('4af5');
            if (pl(him) !== 0) {
              const [v, q] = both(club);
              if (q * f64(m, 0x00ae87d8) < v && team(club) !== 0) {
                h('4b46');
                team(club);
                if (!past() && c.A(0x00722030, mgr) !== 0 && i32(c.X(vb(m, c.A(0x00722030, mgr), 4), 0x1cc, 1)) > 0xc8) return 0x21;
              }
            }
          }
        }
        if (F.r(0x5c) !== 0 && pl(him) !== 0 && c.A(0x007cb1f0, pl(him)) !== 0) {
          h('4bbe');
          const x = c.A(0x007cb1f0, pl(him));
          if (!(c.D(0x007c87b0, x) < f64(m, 0x00beda50))) {
            h('520a');
            if (F.r(0x4c) !== 0) return 0x1f;
            return rnd(2) !== 0 ? 0 : 0xf;
          }
        }
        if (age() < 0x16) {
          h('4bf1');
          if (pl(him) !== 0) {
            const p = pl(him), q = rep(club);
            r.esi = lo16(r.esi, q);
            if (i16(c.X(p, 8)) * 0x37 > q && c.x(him, 0x68) <= 0xa && big() && cur(him) > 0x5dc) return 0x1b;
          }
        }
        r.esi = n1;
        if (n1 !== 0 && his !== 0 && n1 !== his && known() && n1 !== nat(own) && good() && big()) {
          h('4cbb');
          if (mgr !== 0 && F.r(0x58) !== 0) return 0x27;
          const dear = n => {
            const [v, q] = both(club);
            return q < v * f64(m, 0x00adb570) && rnd(n) === 0;
          };
          if (m.u32(u32(club + 0x88)) !== 0 && mgr !== 0 && team(club) !== 0 && pl(him) !== 0 && dear(4)) return 0x25;
          if (F.r(0x54) !== 0) {
            h('4d46');
            if (flag() === 0 && team(club) !== 0 && pl(him) !== 0 && dear(0x19)) return 0x10;
          }
          if (rnd(4) === 0) {
            h('5262');
            if (F.r(0x6c) !== 0) return 0x1d;
            if (F.r(0x4c) !== 0) return 0x1c;
            return rnd(2) !== 0 ? 0 : 0xa;
          }
        }
        const bid = F.r(0x40);
        if (age() >= 0x22 && mgr !== 0 && bid !== 0 && m.u8(u32(bid + 0x26)) === 2 && big()) return 0x5b;
        const above = () => { const [v, q] = both(own); return q * f64(m, 0x00ae87d8) < v; };
        if (pl(him) !== 0 && above() && team(own) !== 0) {
          h('4e48');
          team(own);
          if (!past() && mgr !== 0 && c.A(0x00722030, mgr) !== 0 && deal() !== 0 && m.i8(u32(deal() + 0x24)) <= 0xa &&
            m.i8(u32(deal() + 0x33)) >= 4 && c.x(pl(him), 0x20) === 0) return 0x5c;
        }
        if (pl(him) !== 0 && above() && team(own) !== 0 && mgr !== 0 && c.A(0x00722030, mgr) !== 0) {
          h('4f10');
          const a = F.i(0x68);
          if (F.i(0x78) >= (a + a | 0) && a >= 0x1388) return 0x5d;
        }
        if (team(club) !== 0 && pl(him) !== 0) {
          h('4f48');
          const p = r.esi = pl(him), y = i16(level(club));
          F.w(0x18, y);
          if (y >= i16(c.X(p, 0x10)) * 2 && team(own) !== 0) {
            h('4f85');
            const a = i16(level(club));
            F.w(0x18, a);
            w64(m, u32(S + 0x2c), a);
            const b = i16(level(own));
            F.w(0x18, b);
            if (b * f64(m, 0x00ab6d30) <= a) return 0x5e;
          }
        }
        const least = F.i(0x70);
        r.esi = mgr;
        if (least >= 0x186a0 && bid !== 0 && m.i32(u32(bid + 0xc)) >= least && mgr !== 0) { h('4ff0'); return 0x5f; }
        if (deal() !== 0 && m.i8(u32(deal() + 0x30)) < 5 && mgr !== 0) return 0x45;
        if (big() && deal() !== 0 && i8(c.X(deal(), 0x20)) === 1) {
          h('5055');
          if (m.i8(u32(deal() + 0x30)) > 5 && rep(own) < 0x1b58 && mgr !== 0) return 0x2b;
        }
        if (F.r(0x74) !== 0 && mgr !== 0 && bid !== 0 && m.u8(u32(bid + 0x26)) === 2) return 0x46;
        if (team(club) !== 0 && fin(club) !== 0 && mgr !== 0) {
          h('50b4');
          const f = fin(club);
          w64(m, u32(S + 0x2c), F.i(0x28));
          const v = i32(c.X(f, 0x30));
          F.w(0x18, v);
          if (v * f64(m, 0x00ae87d8) < F.i(0x28)) {
            h('50e7');
            if (i32(c.X(fin(club), 0x30)) > 0x7a120 && big() && rnd(8) === 0) return 0x47;
          }
        }
        const other = r.ebx = F.r(0x64);
        if (other !== 0 && mgr !== 0 && big() && rnd(8) === 0 && pl(other) !== 0 && pl(him) !== 0) {
          h('515e');
          const p = r.esi = pl(other), v = i16(c.X(pl(him), 0x10)) - 0x4e2;
          F.w(0x18, v);
          if (i16(c.X(p, 0x10)) < v && i8(c.X(other, 0x28, 0)) <= 0x1c) return 0x5a;
        }
        if (flag() !== 0) return 0x50;
        h('51b3');
        F.b(0x3b, 1);
        return 0;
      };
      const what = say();
      if (what === 0) return r.eax;
      h('say:' + what.toString(16));
      F.b(0x14, what);
      r.ebx = own; r.edi = him; r.esi = F.r(0x80);
      F.b(0xa6, F.g(0xa6) | 8); F.b(0x130, 1); F.b(0xa4, 0xfd); F.b(0xa5, 2);
      c.A(0x0056df90, M, club, ...[0x24, 0x54].map(F.r), own, F.r(0x5c), F.r(0x60), him,
        ...[0x50, 0x14, 0x4c, 0x6c, 0x28, 0x58, 0x74, 0x70, 0x78, 0x68, 0x64].map(F.r));
      const reg = F.r(0x80);
      c.A(0x0064fd50, reg, M, own, 0);
      F.b(0xa6, F.g(0xa6) | 8);
      F.b(0x130, 0); F.b(0xa8, 0); F.b(0xa4, 0xff); F.b(0xa5, 2);
      c.A(0x0064fd50, reg, M, club, 0);
      c.A(0x0064fed0, reg, M, him, 0xffffffff);
      for (const x of [club, own]) {
        if (x === 0 || m.u32(u32(x + 0x30)) === 0) continue;
        if (c.a(0x00679590, t, him, x) === 0) continue;
        c.A(0x006501d0, reg, M, m.u32(u32(x + 0x30)), 0xffffffff);
        c.A(0x006501d0, reg, M, m.u32(u32(x + 0x34)) || m.u32(u32(x + 0x30)), 0xffffffff);
      }
      const upset = r.esi = c.A(PART, null, m.u8(0x00d0d319));
      if (F.g(0x3a) !== 0) no(0x006954a8);
      const pers = r.ebx = F.r(0x84);
      const quiet = F.g(0x13) !== 0;
      if (pers !== 0 && him !== 0 && club !== 0 && !quiet) {
        const n = c.under([0], () => rnd(3));
        c.A(0x00621f90, pers, him, club, 0x24, lo(n, n + 1), 0);
        c.A(0x00621f90, pers, him, club, 0x29, 1, 0);
        if (pl(him) !== 0) {
          F.b(0x2c, 0x56); F.b(0x2e, 0xa); F.w(0x30, club); F.b(0x2d, 4); F.b(0x2f, 0xb);
          c.A(0x00761e90, c.under([SAY], () => c.A(0x00722030, him)), SAY);
        }
      }
      if (team(club) !== 0) {
        r.ebx = own;
        if (own !== 0 && team(own) !== 0 && upset !== 0 && him !== 0 && pl(him) !== 0 && !quiet) {
          const b = team(own);
          const a = c.under([b], () => team(club));
          c.A(0x00645ec0, upset, him, a, b);
        }
      }
      let last = him;
      if (him === 0 || c.A(0x00722030, him) === 0) {
        h('5592');                                                      // untested
        last = r.esi = F.r(0x50);
        if (last === 0 || c.A(0x00722030, last) === 0) return r.eax;
      }
      F.b(0x2d, 0); F.w(0x30, 0); F.b(0x2e, 0x1e); F.b(0x2c, 0x57); F.b(0x2f, 0);
      return c.A(0x00761e90, c.under([SAY], () => c.A(0x00722030, last)), SAY);
    } finally { done(); }
  });

  // 00645ec0 (thiscall; a player, the team that wants him, his own; ret
  // 0xc): the players of the first who would lose their place to him and
  // may take it badly (0063e140), with the news of it when there are any
  // (0064630c, not ported)
  def(0x00645ec0, 3, 'u32', (R, t, who, tm, his) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); tm = u32(tm); his = u32(his);
    const done = seh(R, E, 0x00a68cd6);
    try {
      save(R, E - 0x180, 'ebp', 'esi');
      const r = regs(R, { esi: who, ebp: 0 });
      m.w32(u32(E - 0x160), t);
      if (who === 0) { h('6467'); return r.eax; }                       // untested
      saveReg(R, u32(E - 0x18c), 'ebx');
      r.ebx = tm;
      if (tm === 0) { h('6466'); return r.eax; }                        // untested
      saveReg(R, u32(E - 0x190), 'edi');
      const S = u32(E - 0x190), F = frame(m, S), L = u32(S + 0x1c), c = caller(R, S, r);
      r.edi = 0x00ab6028;
      F.w(0x2c, 0); F.b(0x19, 0); F.b(0x1b, 0); F.b(0x1a, 0); F.b(0x13, 0);
      F.w(0x1c, 0x00ab6028); F.w(0x20, 0); F.b(0x24, 0);
      F.w(0x18c, 0);
      const pl = x => c.A(0x00722050, x), rnd = n => i32(c.A(0x00982790, 0x00eee510, n));
      const end = () => c.A(0x00406050, L);
      if (pl(who) === 0) { h('5f3f'); return 0; }         // untested
      const p = r.edi = pl(who);
      F.w(0x14, p);
      if (p === 0 || m.i8(u32(tm + 0x60)) <= 0) { h('5f77'); return end(); }   // untested
      const club = r.ebp = c.X(u32(tm + 0x58), 0x24, 0);
      if (club === 0) { h('5f8b'); return end(); }                      // untested
      if (his !== 0) {
        F.w(0x2c, c.A(0x004027d0, his, 0));
        if (F.r(0x2c) === 0) { h('5fa9'); return end(); }               // untested
      }
      const now = () => i16(c.X(p, 0x10));
      if (now() < 0xcb2) { h('5fba'); return end(); }
      if (i8(c.X(vb(m, p, 4), 0x28, 0)) < 0x13) { h('5fd5'); return end(); }
      const lv = c.under([u32(S + 0x19), u32(S + 0x1b), u32(S + 0x1a)], () => i16(c.A(0x00754570, tm)));
      c.A(0x00752630, tm, lv, u32(S + 0x19), u32(S + 0x1b), u32(S + 0x1a));
      const div_ = m.u32(u32(club + 0x30));
      if (div_ === 0) { h('6003'); F.b(0x13, 2); }                      // untested
      else if (c.x(div_, 0x1c, 1) === 0) F.b(0x13, 2);
      else { h('601c'); c.A(0x007560b0, tm, p, u32(S + 0x13)); }
      F.w(0x28, 0);
      for (let i = 0; i16(i) < m.i16(u32(club + 0x64)); F.w(0x28, ++i)) {
        const x = c.X(u32(club + 0x5c), 0x24, i);
        if (x === 0) { h('604c'); continue; }                           // untested
        const q = r.esi = pl(vb(m, x, 4));
        if (q === p || q === 0) continue;
        const b = vb(m, q, 4);
        if (c.X(b, 0x90) !== 0 && m.u32(u32(c.X(b, 0x90) + 0x20)) !== 0) { h('60a4'); continue; }
        (() => {
          const d = r.ebx = c.X(b, 0xe4, club);
          if (d === 0 || (m.u32(u32(d + 0x28)) | m.u32(u32(d + 0x2c))) !== 0) { h('60cf'); return; }
          c.A(0x00643390, b);
          const best = r.edi = c.A(0x00635f60, b);
          if (m.i8(u32(S + 0x13)) < 2) { h('60fa'); return; }
          if (c.A(0x007ce5c0, vb(m, p, 4)) === best) return;
          if (c.a(0x0076a7f0, q, p) === 0) return;
          r.edi = p;
          if (now() <= 0x1676) {
            h('6140');
            if (now() <= 0xcb2) return;
            const v = r.edi = u32(now() - 0x5dc);
            if (i32(v) <= i16(c.A(0x00754570, tm))) return;
          }
          h('6178');
          let n = r.edi = rnd(3);
          if (i8(c.X(b, 0x170)) + n >= m.i8(u32(S + 0x13)) + 7) { h('61a7'); return; }
          n = r.edi = rnd(3);
          if (i8(c.X(b, 0x164)) + n >= m.i8(u32(S + 0x13)) + 7) { h('61de'); return; }
          h('61e4');                                                    // untested to the end
          if (c.a(0x0063e140, F.r(0x30), q, d, club, p, 1) === 0) return;
          c.A(0x0074ff40, L, c.A(0x007ce5c0, b));
          const boss = () => c.A(0x0074f5b0, club, 1);
          if (boss() === 0 || c.x(vb(m, boss(), 4), 0x140) === 0) return;
          const w = r.esi = c.A(0x00722090, vb(m, boss(), 4));
          if (w === 0) return;
          let k = m.u8(u32(w + 0x14b));
          r.ebx = lo(d, k);
          if (rnd(2) === 0) k = i8(k - 1); else k = i8(k);
          m.w8(u32(w + 0x14b), k < 1 ? 1 : k > 0x14 ? 0x14 : k);
        })();
        r.edi = p;
      }
      r.ebx = tm;
      if (F.g(0x24) !== 0) {
        h('62bc');
        const few = m.i8(u32(S + 0x24)), data = F.r(0x20), MSG = u32(S + 0x34);
        if (data !== 0 && few >= 2) c.A(0x00a4010e, null, data, few, 4, 0x00722e30);
        const top = r.edi = c.X(L, 0x24, 0);
        if (top === 0) return end();                                    // untested
        if (F.r(0x20) !== 0) { c.A(0x00a3ff52, null, F.r(0x20)); F.w(0x20, 0); }
        const k1 = m.u8(0x00d0d30e);
        F.b(0x24, 0);
        const news = r.esi = c.A(0x009824d0, null, k1);
        const w = c.under([k1], () => c.A(0x009824d0, null, m.u8(0x00d0d310)));
        F.w(0x28, w);
        c.A(0x00627a90, MSG);
        F.b(0x18c, 1);
        const boss = c.A(0x00753030, tm), y = r.ebx = boss === 0 ? 0 : vb(m, boss, 4);
        const own = c.under([his, 0, 0, 0x14, 0, 2, L], () => c.A(0x007ce5c0, vb(m, F.r(0x14), 4)));
        r.ebx = tm;
        c.A(0x00570a50, MSG, tm, y, top, 0, own, his, 0, 0, 0x14, 0, 2, L);
        for (const [to, a, b] of [[tm, 1, 0xfd], [his, 0, 0xff]]) {
          F.b(0x52, F.g(0x52) | 8); F.b(0x54, a); F.b(0x50, b); F.b(0x51, 2);
          c.A(0x0064fe90, news, MSG, to, 0);
        }
        c.A(0x0064fed0, news, MSG, top, 0xffffffff);
        for (const cl of [club, F.r(0x2c)]) {
          if (cl !== club) r.ebx = cl;
          if (cl === 0 || m.u32(u32(cl + 0x30)) === 0) { h('6423'); continue; }
          if (c.a(0x00679590, F.r(0x28), top, cl) !== 0) { h('6411'); c.A(0x006501d0, news, MSG, m.u32(u32(cl + 0x30)), 0xffffffff); }
        }
        c.A(0x00627ba0, MSG);
      }
      return end();
    } finally { done(); }
  });

  // 0067b660 (thiscall; a team, a number, a kind; ret 0xc): its bid of that
  // number (+2) and kind (+0x26) with the same person at +0x14 and +0x1c
  def(0x0067b660, 3, 'u32', (R, t, tm, n, kind) => {
    const m = R.m, N = m.i32(u32(u32(t) + 0x54)), i = m.i32(u32(u32(tm) + 8));
    save(R, R.sp, 'ebx', 'ebp', 'esi', 'edi');
    if (N < 0 || i >= N) return 0;
    const e = u32(m.u32(u32(u32(t) + 0x50)) + 20 * i);
    if (e === 0) return 0;
    if (i16(n) <= 0) return 0;
    for (let k = 0; k < m.i8(u32(e + 1)); k++) {
      const x = u32(m.u32(u32(e + 4)) + 40 * k);
      if (m.u16(u32(x + 2)) === (n & 0xffff) && m.u8(u32(x + 0x26)) === (kind & 0xff) && m.u32(u32(x + 0x1c)) === m.u32(u32(x + 0x14))) return x;
    }
    return 0;
  });
  // 0067ba20 (thiscall; a player, a club; ret 8): the best known (slot
  // 0x10) of the club's players of 30 and over who play where he does and
  // whom it could let go, as a person, or 0
  def(0x0067ba20, 2, 'u32', (R, t, p, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), F = frame(m, S);
    p = u32(p); club = u32(club);
    save(R, E - 0x18, 'esi', 'edi');
    const r = regs(R, { esi: 0, eax: p }), c = caller(R, u32(E - 0x20), r);
    if (p === 0 || c.X(p, 0x80) === 0) { h('bd04'); return 0; }         // untested
    r.edi = club;
    if (club === 0) { h('bd04:2'); return 0; }                          // untested
    F.w(0x14, 0); F.w(0x30, 0); F.w(0x10, 0);
    if (m.i16(u32(club + 0x64)) <= 0) return 0;
    save(R, E - 0x20, 'ebx', 'ebp');
    c.esp = S;
    for (let i = 0; i < m.i16(u32(club + 0x64)); F.w(0x10, ++i)) {
      const x = r.ebx = c.X(u32(club + 0x5c), 0x24, i);
      if (x === 0) no(0x0067ba80);
      const b0 = vb(m, x, 4);
      if (i8(c.X(b0, 0x28, 0)) < 0x1e) continue;
      const q = r.esi = c.A(0x00722050, b0);
      if (q === 0) continue;
      const rep = m.i16(u32(club + 0x48));
      r.ebp = lo16(r.ebp || 0, rep);
      if (i16(c.X(q, 0x10)) + 0x4e2 < rep) continue;
      const b = vb(m, q, 4);
      if (i32(c.X(b, 0x1cc, 1)) < 0x5b4) continue;
      if (c.x(q, 0x68) !== 0 || c.x(b, 0x154) !== 0) { h('bb0f'); continue; }
      if ((m.u8(u32(b + 0x10)) & 1) !== 0) { h('bb3c'); continue; }
      const deal = () => c.X(b, 0xe4, club);
      if (deal() !== 0) {
        const d = c.under([DATE, 0], () => deal());
        if (i16(c.A(0x00762880, d, DATE, 0)) < 0xb4) continue;
      }
      if (deal() !== 0) {
        const s = () => c.x(deal(), 0x20);
        if ([7, 6, 5, 4, 0, 0xff].some(k => s() === k)) { h('bbc2'); continue; }
      }
      h('bc78');
      // (71e9d0: his position's word +4)
      const place = (y, k) => c.A(0x0071e9d0, c.under([u32(S + k)], () => c.X(y, 0x80)), u32(S + k));
      const a = r.ebp = place(p, 0x18), a4 = () => m.u16(u32(a + 4));
      const z = place(q, 0x20);
      if (a4() !== m.u16(u32(z + 4))) { h('bcb0'); continue; }
      const w = r.ebp = c.A(0x007ce5c0, b0);
      if (w === 0) continue;
      const v = i16(c.X(q, 0x10));
      if (v <= F.i(0x30)) continue;
      F.w(0x30, v);
      F.w(0x14, w);
    }
    return F.r(0x14);
  });
  // 0074eb90 (thiscall on a club; another; ret 4; al): of the same nation and
  // in a division above the other's
  def(0x0074eb90, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, eax: 0 }), c = caller(R, E - 0xc, r);
    const a = m.u32(u32(t + 0x30));
    if (a === 0) return lo(r.eax, 0);
    r.edi = o;
    const b = () => m.u32(u32(o + 0x30));
    r.eax = b();
    if (b() === 0 || c.x(a, 0x1c, 1) === 0 || c.x(b(), 0x1c, 1) === 0) return lo(r.eax, 0);
    const n = r.ebx = c.A(0x0074d2f0, o);
    if (c.A(0x0074d2f0, t) !== n) return lo(r.eax, 0);
    h('ebd4');                                                          // untested
    const d = r.esi = m.u32(u32(t + 0x30)), v = c.x(b(), 0x60);
    r.ebx = lo(r.ebx, v);
    return i8(c.X(d, 0x60)) < i8(v) ? lo(r.eax, 1) : lo(r.eax, 0);
  });
  // 006796f0 (thiscall on a club; al): it goes up: its division next season
  // (+0x38) above this one's and the last one's day not past, or it won its
  // own (slot 0x128)
  def(0x006796f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc), F = frame(m, S);
    t = u32(t);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    F.w(4, 0);
    const now = () => m.u32(u32(t + 0x30)), next = () => m.u32(u32(t + 0x38));
    r.eax = next();
    if (now() !== 0 && next() !== 0 && c.x(now(), 0x1c, 1) !== 0 && c.x(next(), 0x1c, 1) !== 0) {
      h('9725');                                                        // untested
      save(R, S, 'ebx', 'edi');
      c.esp = u32(S - 8);
      const n = r.edi = next();
      const a = c.x(now(), 0x60);
      r.ebx = lo(r.ebx || 0, a);
      const b = c.x(n, 0x60);
      c.esp = S;
      if (i8(a) >= i8(b)) return lo(r.eax, 0);
      const x = c.X(now(), 0x100);
      if (x === 0) return 0;
      return lo(r.eax, c.a(0x00461390, DATE, c.A(0x004028a0, x, u32(S + 4))) !== 0 ? 1 : 0);
    }
    const last = () => m.u32(u32(t + 0x34)) || now();
    r.eax = last();
    if (last() === now() || now() === 0) return lo(r.eax, 0);
    h('978b');                                                          // untested
    if (c.x(now(), 0x1c, 1) === 0) return lo(r.eax, 0);
    if (last() === 0 || c.x(last(), 0x1c, 1) === 0) return lo(r.eax, 0);
    const y = r.esi = last();
    return lo(c.X(now(), 0x128), y === r.eax ? 1 : 0);
  });
  // 007a7420 (thiscall on a team; al): the day of 007a7360 still to come
  def(0x007a7420, 0, 'u32', (R, t) => {
    const m = R.m, S = u32(R.sp - 8);
    const d = caller(R, S, regs(R, {})).A(0x007a7360, t, S);
    const y = m.u16(u32(d + 6)), Y = m.u16(YEAR);
    return lo(d, y > Y || (y === Y && m.i16(u32(d + 4)) > m.i16(NOW)) ? 1 : 0);
  });

  // ---- the rounds of a final ----------------------------------------------------------

  // 0088f710 (thiscall on a competition; which stage, the place for its
  // season; ret 8): stage 1, one round (0x74 bytes) of two teams with its
  // dates, draws and the places that go on; the holder of its rounds is
  // returned. Stage 0: a small league (0x84 bytes) of the first season.
  def(0x0088f710, 2, 'u32', (R, t, stage, season) => {
    const m = R.m, E = R.sp;
    t = u32(t); season = u32(season);
    const done = seh(R, E, 0x00a84b63);
    try {
      save(R, E - 0x114, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x124), F = frame(m, S), K = u32(S + 0x5c), k = frame(m, K);
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r);
      stage &= 0xff;
      if (stage === 0) return league();
      if (stage !== 1) { h('fc40'); return 0; }                         // untested
      r.ebp = 2;
      if (m.u16(season) === 0xffff) m.w16(season, 2);
      const x = c.A(NEW, null, 0x48);
      F.w(0x10, x);
      F.w(0x120, 5);
      const o = r.esi = x !== 0 ? c.A(0x00817520, x) : 0;
      F.w(0x120, 0xffffffff);
      m.w32(u32(o + 4), 0);
      m.w16(u32(o + 8), 2);
      c.A(0x00818220, K, 0x7d0, t, o);
      F.w(0x120, 6);
      k.b(0x3e, 0); k.b(0x25, 4); k.h(0x22, 0); k.h(0x2e, 0x407); k.b(0x34, 2); k.b(0x33, 0); k.h(0x20, 0);
      c.A(0x00815700, K, 0x15);
      c.A(0x00811a50, K, 0x4b0, 3, 5, 0x7d1, 7);
      c.A(0x00811ef0, K, 0x15);
      k.h(0x26, 2); k.h(0x28, 1); k.b(0x25, 5); k.h(0x2a, 2);
      c.A(0x0080f560, K, 0, 0x3567e0, 0);
      c.A(0x0080f5b0, K, 0, 0xe, -1, -1);
      c.A(0x0080f5b0, K, 1, 0xf, -1, -1);
      c.A(0x008121e0, K, 0, 4, -1, -1);
      c.A(0x008121e0, K, 1, 5, -1, -1);
      c.A(0x008183b0, K);
      const id = n => c.under([0, 0, n], () => c.X(t, 8));
      c.A(0x00816350, o, 0x15, 0, id(6), 0, 0, 6);
      c.A(0x00816350, o, 0x15, 1, id(4), 0, 0, 4);
      c.A(0x00816350, o, 0x15, 0, 0x21, 1, 0, 1);
      c.A(0x00816350, o, 0x15, 1, 0x21, 1, 0, 6);
      F.w(0x120, 0xffffffff);
      k.w(0x84, DATE_VT); k.w(0x7c, DATE_VT);
      c.A(0x00804210, K);
      return o;

      function league() {
        h('f73f');
        for (const a of [0x18, 0x24]) { F.h(a + 6, 0x76c); F.h(a + 4, 0); F.w(a, DAY_VT); F.b(a + 8, 0); }
        F.w(0x38, 0); F.b(0x3c, 0); F.w(0x34, 0x00c29834); F.w(0x44, 0); F.b(0x48, 0); F.w(0x40, 0x00c29864); F.b(0x4c, 1);
        r.ebp = season;
        F.w(0x120, 0);
        if (m.u16(season) === 0xffff) no(0x0088f7a7);
        const x = c.A(NEW, null, 0x84);
        F.w(0x10, x);
        F.b(0x120, 1);
        const o = r.esi = x !== 0 ? c.A(0x007ed870, x) : 0, q = frame(m, o), P = u32(S + 0x14), K2 = u32(S + 0xec);
        F.b(0x120, 0);
        c.A(0x007ecb70, K2, 0x7d0, t, o);
        q.w(4, 0); q.h(8, 0); q.b(0xa, 2);
        const list = r.ebp = u32(o + 0x1c);
        F.b(0x120, 2);
        q.b(0xb, m.u8(season));
        for (const k of [0, 1, 3]) c.X(list, 4, k);
        q.h(0xc, 1); q.b(0x11, 0); q.b(0x12, 0);
        const year = m.u16(u32(t + 0x7c)), first = year === 0x7d3;
        if (!first) h('f853');
        q.b(0x13, first ? 1 : 0); q.b(0x14, 3); q.b(0x29, 2); q.b(0x2a, 0); q.b(0x2b, 0); q.b(0x15, 3); q.b(0x18, 1);
        c.A(0x007e4c10, o, 0x21, 3, (m.u8(u32(o + 0x13)) + 3) & 0xff);
        r.ebp = 0xffffffff;
        F.w(0x50, 0x00c267d8); F.w(0x54, 0x6f); F.w(0x58, 0xffffffff);
        F.b(0x120, 3);
        c.A(0x007e4c60, o, 3, u32(S + 0x50));
        F.w(0x14, K2);
        F.b(0x120, 2);
        if (!first && c.a(0x007a8600, c.X(t, 0x100, 0, year)) !== 0) {
          h('f8e3');
          c.A(0x007e46a0, P, 1, 0x1b, 7, 0x7d0);
          c.A(0x007e4780, P, 1, 0x1b, 4, 0x7d1);
        } else {
          c.A(0x007e46a0, P, 1, 3, 8, 0x7d0);
          c.A(0x007e4780, P, 1, 3, 5, 0x7d1);
        }
        c.A(0x007e1920, P, m.u8(u32(o + 0xa)));
        F.b(0x32, 1);
        c.A(0x007e19c0, P, 1, 0x5dc);
        c.A(0x007e19c0, P, 4, 0xffffffff);
        c.A(0x007e8150, P, 0, 0x16, 0xb, 0x7d0, 0, 5, 0, 0x7d1);
        c.A(0x007e8aa0, K2, 0x10, 8, 0x7d0, 0x708, 7, 1);
        c.A(0x007e1fc0, o, 1, 1, 0x7ee, 1, 2, 0);
        c.A(0x007e1fc0, o, 1, 1, 0x708, 7, 2, 0);
        c.A(0x007e1fc0, o, 1, 1, 0x7ee, 7, 2, 0);
        q.b(0x45, 4);
        c.A(0x007e82d0, K2, P);
        const y = c.A(NEW, null, 0x10);
        F.w(0x10, y);
        F.b(0x120, 4);
        const z = y !== 0 ? c.A(0x007e16f0, y) : 0, e = frame(m, z);
        F.b(0x120, 2);
        e.b(0, 1); e.b(1, 0); e.b(2, 1); e.b(4, 0); e.h(0xa, 0x400);
        c.A(0x007e8fe0, o, z);
        F.b(0x120, 0);
        F.w(0x10c, DATE_VT); F.w(0x104, DATE_VT);
        c.A(0x007ec810, u32(S + 0xf4));
        F.w(0x120, 0xffffffff);
        c.A(0x00822830, P);
        return o;
      }
    } finally { done(); }
  });
  const DAY_VT = 0x00add61c;
  // the empty round (the constructors 00818220 and 008183b0)
  const blank = (m, x) => {
    const F = frame(m, x);
    F.h(8, 0); F.b(0xc, 0); F.h(0xa, 0x76c); F.w(4, DAY_VT);
    F.h(0x16, 0x76c); F.h(0x14, 0); F.w(0x10, DAY_VT); F.b(0x18, 0);
    F.w(0x58, 0x00c28584); F.w(0x5c, 0); F.b(0x60, 0);
    F.w(0x6c, 0); F.b(0x70, 0); F.w(0x68, 0x00c2878c);
    return F;
  };
  // 00818220 (thiscall on a round; a year, the competition, the holder; ret
  // 0xc): a new round with the season's first days
  def(0x00818220, 3, 'u32', (R, t, year, comp, holder) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); comp = u32(comp);
    const done = seh(R, E, 0x00a7e511);
    try {
      save(R, E - 0x18, 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), F = blank(m, t);
      m.w32(u32(S + 8), t);
      m.w32(u32(E - 4), 0);
      F.w(0x7c, DATE_VT); F.h(0x82, 0x76c); F.h(0x80, 0);
      F.w(0x84, DATE_VT); F.h(0x8a, 0x76c); F.h(0x88, 0);
      m.w8(u32(E - 4), 2);
      c.A(PART, null, m.u8(0x00d0d30c));
      F.w(0x78, comp); F.w(0x74, holder); F.h(0x8c, 0);
      c.under([undefined], () => {
        const a = c.A(0x007cee40, null, u32(S + 0xc), year);
        F.h(0x82, m.u16(u32(a + 6))); F.h(0x80, m.u16(u32(a + 4)));
        c.under([undefined, undefined], () => {
          const b = c.A(0x007cee40, null, u32(S + 0xc), m.u16(u32(m.u32(u32(t + 0x78)) + 0x7c)));
          F.h(0x8a, m.u16(u32(b + 6))); F.h(0x88, m.u16(u32(b + 4)));
        });
      });
      for (const a of [0x32, 0x34, 0x3e, 0x4c]) F.b(a, 1);
      F.b(0, 0); F.w(0x1c, 0); F.h(0x20, 0); F.h(0x22, 0); F.b(0x24, 0); F.b(0x25, 3);
      F.h(0x2e, 0); F.h(0x30, 0); F.b(0x33, 0); F.h(0x36, 0); F.b(0x3a, 0); F.h(0x38, 0);
      for (const a of [0x40, 0x44, 0x48]) F.w(a, 0xffffffff);
      for (const a of [0x4d, 0x4f, 0x50, 0x51, 0x52, 0x53, 0x54, 0x65]) F.b(a, 0xff);
      F.b(0x64, 0); F.b(0x4e, 0xfe);
      return t;
    } finally { done(); }
  });
  // 008183b0 (thiscall on a round): a copy of it put in its holder's list;
  // its own lists emptied; the next number
  def(0x008183b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const x = r.esi = c.A(NEW, null, 0x74);
    blank(m, x);
    c.A(0x008176b0, x, t);
    c.X(u32(t + 0x58), 0x18, 1, 1);
    c.X(u32(t + 0x68), 0x18, 1, 1);
    if ((m.u16(u32(x + 0x22)) & 0x420) !== 0) { h('8439'); m.w16(u32(x + 0x22), m.u16(u32(x + 0x22)) | 1); }   // untested
    for (const a of [0x4d, 0x4e]) {
      const v = m.u8(u32(x + a));
      if (v === 0xff) m.w8(u32(x + a), m.u8(x) + 1);
      else if (v === 0xfe) m.w8(u32(x + a), 0xff);
      else h('83b0:' + a);                                              // untested
    }
    c.X(u32(m.u32(u32(t + 0x74)) + 0xc), 4, x);
    m.w8(t, m.u8(t) + 1);
    return r.eax;
  });
  // 008176b0 (thiscall; a round; ret 4): its copy: the first 0x74 bytes, the
  // entries of the list +0x58 one by one, the list +0x68 taken over
  def(0x008176b0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), F = frame(m, S);
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7e480);
    try {
      save(R, E - 0x28, 'ebx', 'ebp', 'esi', 'edi');
      F.w(0x20, 0x00c28584); F.w(0x24, 0); F.b(0x28, 0); F.w(0x34, 0);
      F.w(0x18, 0); F.b(0x1c, 0); F.w(0x14, 0x00c2878c);
      for (let i = 0; i < 0x1d; i++) m.w32(u32(t + 4 * i), m.u32(u32(x + 4 * i)));
      const to = u32(t + 0x58), from = u32(x + 0x58);
      m.w32(u32(to + 4), 0); m.w8(u32(to + 8), 0);
      F.b(0x34, 1);
      const r = regs(R, { ebp: t, esi: to, edi: from }), c = caller(R, S, r);
      c.X(to, 0x18, 1, 1);
      r.ebx = lo(r.ebx || 0, 0);
      F.b(0x10, 0);
      for (let i = 0; i < m.i8(u32(from + 8)); F.b(0x10, ++i), r.ebx = lo(r.ebx, i)) {
        h('7730');                                                      // untested
        c.X(to, 4, m.u32(c.X(from, 0x1c, F.r(0x10))));
      }
      m.w32(u32(x + 0x6c), F.r(0x18));
      m.w8(u32(x + 0x70), F.g(0x1c));
      F.b(0x34, 0);
      c.A(0x00803e20, u32(S + 0x14));
      return t;
    } finally { done(); }
  });
  // 00815700 (thiscall; a stage's name or -1; ret 4): its record (+0x1c)
  def(0x00815700, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); k = u32(k);
    save(R, E, 'esi');
    const v = k !== 0xffffffff ? caller(R, E - 4, regs(R, { eax: k, esi: t })).A(0x00466d50, m.u32(0x00d54f28), k) : 0;
    if (k === 0xffffffff) h('571f');                                    // untested
    m.w32(u32(t + 0x1c), v);
    return k === 0xffffffff ? k : v;
  });
  // the quarter hour of a time (hours and minutes as one number), from 6
  // o'clock
  const quarter = w => {
    const a = i16(w), q = div(a, 0x64), n = div(a - 0x64 * q, 15);
    return u32(i8((q - 6) << 2) + n + 1);
  };
  // 00616590 (thiscall; a time; ret 4): kept as quarters (+8), 0 before six
  def(0x00616590, 1, 'u32', (R, t, w) => {
    const m = R.m;
    if (i16(w) < 0x258) { h('659b'); m.w8(u32(u32(t) + 8), 0); return 0; }   // untested
    save(R, R.sp, 'esi', 'edi');
    const q = quarter(w);
    m.w8(u32(u32(t) + 8), q);
    return q;
  });
  // 00811a50 (thiscall on a round; a time, a day, a weekday, a year, which
  // one; ret 0x14): the round's own day (+4) and time (+0xc)
  def(0x00811a50, 5, 'u32', (R, t, time, day, wday, year, nth) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7e548);
    try {
      save(R, E - 0x18, 'esi', 'edi');
      const S = u32(E - 0x20), F = frame(m, S), D = u32(S + 8);
      F.h(0xe, 0x76c); F.h(0xc, 0); F.w(8, DAY_VT); F.b(0x10, 0);
      const r = regs(R, { esi: t, edi: u32(time) }), c = caller(R, S, r);
      F.w(0x1c, 0);
      c.A(0x00995770, D, time, day, wday, year, nth);
      F.w(0x34, c.A(0x00975ee0, D, u32(t + 0x7c)));
      F.h(0x34, F.rh(0x34) + m.u16(u32(t + 0x8c)));
      const date = c.A(0x009761a0, u32(t + 0x84), F.r(0x34));
      m.w32(u32(S - 8), 0x00811ae7);                                          // (008120b0 copies its upper half)
      c.A(0x009957d0, u32(t + 4), date);
      const q = i16(time) < 0x258 ? 0 : quarter(time);
      m.w8(u32(t + 0xc), q);
      return q;
    } finally { done(); }
  });
  // 00811ef0 (thiscall; a stage's name; ret 4), 00811e10 (thiscall; a name
  // and 3, a name and 4 or -1; ret 0x10): the days of its two legs from the
  // competition's calendar
  def(0x00811ef0, 1, 'u32', (R, t, k) => caller(R, R.sp, regs(R, { eax: u32(k) })).A(0x00811e10, t, k, 3, k, 4));
  def(0x00811e10, 4, 'u32', (R, t, a, x, b, y) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7e548);
    try {
      save(R, E - 0x1c, 'ebp', 'esi', 'edi');
      const S = u32(E - 0x28), F = frame(m, S), D = u32(S + 0x10), W = u32(S + 0xf);
      F.h(0x16, 0x76c); F.h(0x14, 0); F.w(0x10, DAY_VT); F.b(0x18, 0);
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      F.w(0x24, 0);
      const cal = r.edi = m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8));
      const first = r.ebp = u32(t + 0x10);
      if (c.a(0x007cefd0, cal, m.u32(u32(t + 0x78)), a, x, first, W) === 0) { h('1ed7'); return r.eax; }   // untested
      const leg = m.u8(W);
      if (leg !== 0) m.w8(u32(t + 0x32), leg);
      r.eax = u32(b);
      if (u32(b) === 0xffffffff) { h('1ed7:-1'); return r.eax; }        // untested
      if (c.a(0x007cefd0, cal, m.u32(u32(t + 0x78)), b, y, D, W) === 0) { h('1ed7:2'); return r.eax; }   // untested
      m.w16(u32(t + 0x36), c.A(0x00975ee0, D, first) & 0xff);
      m.w16(u32(t + 0x38), c.A(0x00434fe0, D));
      return r.eax;
    } finally { done(); }
  });
  // 0080f560 (thiscall; three figures; ret 0xc), 0080f5b0 (thiscall; which,
  // three marks, -1 the first; ret 0x10): figures of a round
  def(0x0080f560, 3, 'u32', (R, t, a, b, x) => {
    const F = frame(R.m, u32(t));
    F.w(0x40, a); F.w(0x44, b); F.w(0x48, x);
    return u32(x);
  });
  def(0x0080f5b0, 4, 'u32', (R, t, i, a, b, x) => {
    const m = R.m, at_ = u32(u32(t) + i8(i));
    save(R, R.sp, 'ebx', 'esi');
    const or = v => ((v & 0xff) === 0xff ? a : v);
    m.w8(u32(at_ + 0x53), or(b)); m.w8(u32(at_ + 0x4f), a); m.w8(u32(at_ + 0x51), or(x));
    return at_;
  });
  // 008121e0 (thiscall; which, three marks, -1 the first; ret 0x10): an
  // entry of five bytes put in the holder's list +0x3c
  def(0x008121e0, 4, 'u32', (R, t, i, a, b, x) => {
    const m = R.m, E = R.sp;
    if ((b & 0xff) === 0xff) m.w8(u32(E + 0xc), a);
    if ((x & 0xff) === 0xff) m.w8(u32(E + 0x10), a);
    save(R, E, 'ebx', 'esi');
    const o = m.u32(u32(u32(t) + 0x74)), n = m.u8(u32(o + 0x14));
    const r = regs(R, { esi: o });
    r.ebx = lo(r.ebx || 0, n);
    const c = caller(R, E - 8, r), e = c.A(NEW, null, 5);
    [n, i, a, m.u8(u32(E + 0xc)), m.u8(u32(E + 0x10))].forEach((v, j) => m.w8(u32(e + j), v));
    return c.X(u32(o + 0x3c), 4, e);
  });
  // 00816350 (thiscall on a holder; a stage's name, a place, where it goes:
  // a competition, a stage, two more; ret 0x18): an entry (0x14 bytes) of
  // the places that go on, with the round of that name; 00811950 (thiscall;
  // a name; ret 4) finds it; 008b9a50 (thiscall; the round and the rest; ret
  // 0x18) fills it, the competition by its number (008b5f30)
  def(0x00816350, 6, 'u32', (R, t, name, ...a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const x = r.ebx = c.A(0x00811950, t, name);
    if (x === 0) { h('63ac'); return 0; }                               // untested
    save(R, E - 8, 'esi');
    c.esp = u32(E - 0xc);
    const e = c.A(NEW, null, 0x14);
    const n = r.esi = e !== 0 ? c.A(0x008152a0, e) : 0;
    c.A(0x008b9a50, n, x, ...a);
    return c.X(u32(t + 0x18), 4, n);
  });
  def(0x00811950, 1, 'u32', (R, t, name) => {
    const m = R.m, E = R.sp, I = u32(E - 4), l = u32(u32(t) + 0xc);
    t = u32(t);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    m.w8(I, 0);
    const r = regs(R, { ebp: t }), c = caller(R, E - 0x14, r);
    r.ebx = lo(r.ebx || 0, 0);
    for (let i = 0; i < m.i8(u32(t + 0x14)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      r.edi = l;
      const x = r.esi = c.X(l, 0x24, m.u32(I)), s = m.u32(u32(x + 0x1c));
      if (s !== 0 && c.X(s, 8) === u32(name)) return x;
      h('1987');                                                        // untested
    }
    return 0;
  });
  def(0x008b9a50, 6, 'u32', (R, t, x, place, comp, a, b, d) => {
    const m = R.m, E = R.sp, F = frame(m, u32(t));
    save(R, E, 'esi');
    F.b(8, 0xff);
    F.w(0xc, caller(R, E - 4, regs(R, { esi: u32(t), eax: u32(comp) })).A(0x008b5f30, null, comp));
    F.b(0x10, a); F.b(0x12, d); F.b(0x11, b); F.b(4, m.u8(u32(x))); F.b(5, place);
    return lo(F.r(0xc), place);
  });
  jump(0x008b5f30, 0x00404230, 1, m => m.u32(0x00d54ee0));
  // 007cefd0 (thiscall on a calendar; a competition, a stage, which leg,
  // where its day goes, where a byte goes; ret 0x14; al): the entry of the
  // table +0x604 with them whose years (+0, every +2) meet the competition's
  def(0x007cefd0, 5, 'u32', (R, t, comp, name, leg, out, by) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), F = frame(m, S), K = u32(S + 0x10);
    t = u32(t); comp = u32(comp); out = u32(out);
    save(R, E - 0x20, 'ebx', 'edi');
    const r = regs(R, { ebx: comp, edi: t, eax: u32(S + 8) }), c = caller(R, S, r);
    F.w(8, K); F.w(0x1c, name); F.w(0xc, t); F.w(0x18, comp); F.w(0x20, leg);
    let p = c.A(0x007cec30, u32(t + 0x604), u32(S + 8), 0x007ce570);
    if (p === 0) { h('f016'); return 0; }                               // untested
    save(R, E - 0x28, 'ebp', 'esi');
    c.esp = u32(E - 0x30);
    const fits = e => (m.u16(u32(comp + 0x7c)) - m.u16(e)) % m.i8(u32(e + 2)) === 0;
    let e = r.esi = m.u32(p);
    r.ebp = m.i8(u32(e + 2));
    while (!fits(e)) {
      h('f040');                                                        // untested
      const last = u32(m.u32(u32(t + 0x608)) + 4 * m.i16(u32(t + 0x60c)) - 4);
      p = r.esi = u32(p + 4);
      if (p > last) return lo(last, 0);
      const X = u32(E + 8);
      r.ebx = K;
      e = r.ebp = m.u32(p);
      const other = r.edi = m.u32(u32(e + 8));
      m.w32(X, c.X(comp, 8));
      m.w32(X, m.u32(X) - c.X(other, 8));
      if (m.u32(X) !== 0) return lo(r.eax, 0);
      const d = m.u32(u32(K + 0xc)) - m.u32(u32(e + 0xc));
      m.w32(X, d);
      if (u32(d) !== 0) return lo(d, 0);
      m.w32(X, m.u32(u32(K + 0x10)) - m.u32(u32(e + 0x10)));
      if (m.u32(X) !== 0) return lo(d, 0);
      r.esi = e; r.edi = t;
    }
    r.ebx = comp; r.edi = t; r.esi = e;
    c.A(0x007cef80, t, m.u16(u32(comp + 0x7c)));
    const d = c.A(0x009761a0, u32(t + 0x5f8), m.u16(u32(e + 4)));
    r.edi = out;
    c.A(0x009957d0, out, d);
    c.A(0x00616590, out, m.u16(u32(e + 6)));
    m.w8(u32(by), m.u8(u32(e + 0x14)));
    return lo(r.eax, 1);
  });
  // 007cef80 (thiscall; a year; ret 4): the calendar's year (+0x600) and its
  // first day (+0x5f8) set to it
  def(0x007cef80, 1, 'u32', (R, t, year) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 8, 'esi');
    if (m.u16(u32(t + 0x600)) === (year & 0xffff)) return u32(year);
    h('ef93');                                                          // untested
    m.w16(u32(t + 0x600), year);
    const d = caller(R, E - 0xc, regs(R, { esi: t })).A(0x007cee40, null, u32(E - 8), year);
    m.w16(u32(t + 0x5fe), m.u16(u32(d + 6)));
    m.w16(u32(t + 0x5fc), m.u16(u32(d + 4)));
    return d;
  });
  // 00810840 (thiscall on a holder; where to; ret 4): the day of its last
  // round: that of the first leg, or later by +0x36 (and +0x3a)
  def(0x00810840, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); out = u32(out);
    const put = (d, y) => { m.w32(out, DATE_VT); m.w16(u32(out + 4), d); m.w16(u32(out + 6), y); return out; };
    const n = m.u8(u32(t + 0x14)), r = regs(R, {});
    m.w32(S, 0);
    if (n === 0) { h('084f'); return put(0, 0x76c); }                   // untested
    const c = caller(R, S, r);
    const e = c.X(u32(t + 0xc), 0x24, lo(r.eax, n - 1));
    const two = m.u8(u32(e + 0x34)) === 2, one = m.u8(u32(e + 0x33)) === 1;
    if (!two && !one) { h('0899'); return put(m.u16(u32(e + 0x14)), m.u16(u32(e + 0x16))); }   // untested
    let k = m.u16(u32(e + 0x36));
    if (two && one) { h('0884'); k = (k + m.i8(u32(e + 0x3a))) & 0xffff; }   // untested
    const d = c.A(0x00995c20, u32(e + 0x10), u32(S + 4), k);
    return put(m.u16(u32(d + 4)), m.u16(u32(d + 6)));
  });

  // ---- small ones ---------------------------------------------------------------------

  // 007226d0 (cdecl; where a kind of contract is kept, the kind that ends;
  // al): what is left of it; 0 when there was none
  def(0x007226d0, 2, 'u32', (R, _, p, k) => {
    const m = R.m, a = m.u8(u32(p));
    k &= 0xff;
    const ret = v => lo(eaxIn(R), v), put = v => { m.w8(u32(p), v); return ret(1); };
    if (a === 0 || k === 0) return ret(0);
    if (k === 0x11 && a === 0x10) return ret(0);
    if (k === a) { h('26ef'); return put(0); }
    h('26f5');                                                          // untested to the end
    if (k === 1) return put(a & 0xfe);
    if (k === 2) return a !== 0x1c && a === 3 ? put(1) : ret(1);
    if (k === 0x14) return a === 0x15 ? put(1) : ret(1);
    if (k === 0x10) return a === 0x11 ? put(1) : a === 0x1a ? put(0x14) : a === 0x1c ? put(2) : ret(1);
    return ret(1);
  });
  // 00760950 (thiscall on the virtual base; a list, a club or 0; ret 8): of
  // those he knows (the chain +0x58) the persons of other clubs, or of his
  // own, put in the list
  def(0x00760950, 2, 'u32', (R, t, list, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); list = u32(list); club = u32(club);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: list, esi: t }), c = caller(R, E - 0x10, r);
    c.X(list, 0x18, 1, 1);
    m.w32(u32(t + 0x60), m.u32(u32(t + 0x58)));
    for (;;) {
      const n = m.u32(u32(t + 0x60));
      if (n === 0) return 0;
      const e = r.ebp = m.u32(n);
      m.w32(u32(t + 0x60), m.u32(u32(n + 4)));
      if (e === 0) return n;
      h('098b');                                                        // untested to the end
      const x = m.u32(u32(e + 4)), k = x !== 0 ? m.u32(u32(x + 8)) : 0;
      if (k === 0) continue;
      if (club !== 0 && (m.u32(u32(club + 0x1c)) === 0 || k === m.u32(u32(club + 0x1c)))) continue;
      if (m.i8(u32(k + 0x60)) <= 0) continue;
      const y = r.edi = c.X(u32(k + 0x58), 0x24, 0);
      if (y === 0) continue;
      if (m.u8(u32(e + 8)) !== 1) {
        const own = () => c.A(0x00723c90, vb(m, t, 4));
        if (own() === 0 || m.u32(u32(own() + 0x1c)) === 0) continue;
        if (m.u32(u32(own() + 0x1c)) !== m.u32(u32(m.u32(u32(e + 4)) + 8))) continue;
      }
      c.X(list, 4, y);
    }
  });
  // 00419050 (thiscall on a list): its store given back
  def(0x00419050, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const p = m.u32(u32(t + 4)), r = regs(R, { eax: p, esi: t });
    m.w32(t, 0x00aca3cc);
    if (p !== 0) { h('9060'); caller(R, E - 4, r).A(FREE, null, p); m.w32(u32(t + 4), 0); }   // untested
    m.w8(u32(t + 8), 0);
    return r.eax;
  });
  // 004594c0 (thiscall on a list; a place, two bytes; ret 0xc): an entry
  // taken out: the last one put in its place (007a7920: the two changed
  // over), then slot 0x10 again; or, the last one or kept in order, the
  // ones after it moved down
  def(0x004594c0, 3, 'u32', (R, t, i, a, keep) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = u32(i);
    const n = m.u8(u32(t + 8)), last = i8(n) - 1;
    save(R, E, 'esi');
    let k = i8(i);
    if ((keep & 0xff) === 0) {
      save(R, E - 4, 'edi');
      if (k !== last) {
        h('94e1');
        const c = caller(R, E - 4, regs(R, { esi: t }));
        c.A(0x007a7920, t, i, (n - 1) & 0xff);
        return c.X(t, 0x10, (m.u8(u32(t + 8)) - 1) & 0xff, 1, 1);
      }
    }
    if (k < last) {
      h('9510');                                                        // untested
      const l = m.u32(u32(t + 4));
      for (; k < last; k++) m.w32(u32(l + 4 * k), m.u32(u32(l + 4 * k + 4)));
    }
    m.w8(u32(t + 8), n - 1);
    return u32(k);
  });
  def(0x007a7920, 2, 'u32', (R, t, i, j) => {
    const m = R.m, l = m.u32(u32(u32(t) + 4)), a = u32(l + 4 * i8(i)), b = u32(l + 4 * i8(j));
    save(R, R.sp, 'esi', 'edi');
    const x = m.u32(a);
    m.w32(a, m.u32(b));
    m.w32(b, x);
    return u32(4 * i8(j));
  });
  // 0065db30 (thiscall on the virtual base; a day; ret 4): kept at -0x70
  def(0x0065db30, 1, 'u32', (R, t, d) => {
    const m = R.m, x = m.u16(u32(u32(d) + 4));
    m.w16(u32(t - 0x6e), m.u16(u32(u32(d) + 6)));
    m.w16(u32(t - 0x70), x);
    return lo16(u32(d), x);
  });
  // 0076dbe0: the adjustor of 0065db30 (the displacement at -4, then +0xcc)
  jump(0x0076dbe0, 0x0065db30, 1, (m, t) => u32(t - m.u32(u32(t - 4)) + 0xcc));
  // 007ce570 (cdecl comparator of two pointers to items): by vf +8 of the
  // objects at +8, then by +0xc, then by +0x10
  def(0x007ce570, 2, 'u32', (R, _c, pa, pb) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const a = m.u32(u32(pa)), b = m.u32(u32(pb)), x = m.u32(u32(b + 8));
    const r = regs(R, { esi: a, edi: b, ebp: x });
    const c = caller(R, S, r);
    const i = r.ebx = c.X(m.u32(u32(a + 8)), 8);
    const d = u32(i - c.X(x, 8));
    if (d !== 0) { h('e599'); return d; }
    const y = u32(m.u32(u32(a + 0xc)) - m.u32(u32(b + 0xc)));
    if (y !== 0) { h('e5ae'); return y; }
    h('e5a8');
    return u32(m.u32(u32(a + 0x10)) - m.u32(u32(b + 0x10)));
  });
  // 00758170 (thiscall on an array; _, whether to give the list back; ret
  // 8): emptied
  def(0x00758170, 2, 'u32', (R, t, _a, give) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const l = m.u32(u32(t + 4));
    if ((give & 0xff) !== 0 && l !== 0) {
      h('8185');
      m.w32(u32(E - 0xc), l);
      m.w32(u32(E - 0x10), 0x0075818c);
      R.free(l);
      m.w32(u32(t + 4), 0);
    } else h('8192');
    m.w8(u32(t + 8), 0);
    return 0;                                                           // (free's eax, or what was there)
  });
  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDaySm2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
