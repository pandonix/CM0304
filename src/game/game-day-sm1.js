// W2-SM1: small stops of the day on the matchday, injury, media and
// development side, ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-day.md, W2-SM1).
//
//  - the day's training: 006becc0, 006bec60 (the weeks and plans),
//    006ba760 .. 006b8ea0 (a person's places and programme), 00799220 ..
//    00799a60 (his attributes moved)
//  - injuries: 0060eba0 (who gets one), 00611140, 0060f590 (what goes round
//    a club), 0060d500, 0060c130, 0060c3e0, 0060ae40, 0060cdc0, 0060e920,
//    0060fe50 (the record files), 0055d060 .. 0055db10 (the message)
//  - notes and other messages: 00650b30, 0064a300, 005768a0, 0057a8d0,
//    00621880, 0065f7e0, 00664bf0 (the regeneration manager's day)
//  - a player signed: 00808560, 006ce120, 007cce40, 0065cc00, 0063b980,
//    00640790
//  - a page written out as text: 00492510 (its records), 00983230 ..
//    00986430
//  - the managers' plans: 00623ad0, 00624d70, 00629040; the mark of a
//    person by his ratings, 0042f0d0
//  - what a match leaves behind: 007e04a0 (the record filed), 0060d050 (how
//    tired they are, who was hurt)
//  - a team picked by the computer: 0080dcf0, 0080c220, 0080b9a0
//  - 0074d810 from 0074d860 on (shortForms, called by game-day-wg.js)
//  - the message parts' files: 0042bbf0 .. 0042cec0, 00418370, 004b7920
//
// Conventions as in game-day-trn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// constants are read from .rdata by address. Branches the recorded calls
// do not take are marked untested (h(...) labels: the block's address).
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
  // the person of a number (the first numbers in the second list); 0: none
  function person(c, m, id) {
    const L = m.u32(0x00d54efc);
    if ((id | 0) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, id);
    const l = m.u32(L);
    return (id | 0) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : (c.r.eax = 0);
  }

  // ---- training --------------------------------------------------------------

  const ERR = 0x00981500;
  const D8 = (m, a) => m.i8(u32(a));
  // ln(n) * k + 1 as the FPU does it: ln 2 (64 bits) * log2(n) rounded to 64
  // bits, then to 53 at each step
  const LN2_64 = 0xb17217f7d1cf79acn;                       // * 2 ** -64
  const lnCache = new Map();
  function lnTimes(n, k) {
    const key = n + ',' + k;
    if (lnCache.has(key)) return lnCache.get(key);
    let x = 0;
    if (n === 1) x = 0;
    else if (!(n > 1)) x = n === 0 ? -Infinity * k : NaN;   // untested
    else {
      const P1 = 160n, one = 1n << P1;
      const atanh = (p, q) => {                             // atanh(p / q)
        let t = (p << P1) / q, s = 0n;
        const t2 = (t * t) >> P1;
        for (let i = 1n; t !== 0n; i += 2n) { s += t / i; t = (t * t2) >> P1; }
        return s;
      };
      const ln2 = 2n * atanh(1n, 3n);
      const bits = BigInt(n.toString(2).length - 1);
      const N = BigInt(n), p2 = 1n << bits;
      const log2 = (bits << P1) + ((2n * atanh(N - p2, N + p2)) << P1) / ln2;
      // to `keep` bits, half to even
      const round = (v, keep) => {
        const d = BigInt(v.toString(2).length - keep);
        if (d <= 0n) return [v, 0n];
        let q = v >> d;
        const r = v - (q << d), half = 1n << (d - 1n);
        if (r > half || (r === half && (q & 1n))) q += 1n;
        return [q, d];
      };
      const [t, e] = round(LN2_64 * log2, 64);              // * 2 ** (e - 64 - P1)
      dv.setFloat64(0, k);
      const kb = dv.getBigUint64(0), km = (kb & ((1n << 52n) - 1n)) | (1n << 52n), ke = ((kb >> 52n) & 0x7ffn) - 1075n;
      const [p, e2] = round(t * km, 53);
      x = Number(p) * 2 ** Number(e + e2 - 64n - P1 + ke);
      void one;
    }
    x += 1;
    lnCache.set(key, x);
    return x;
  }

  // 0071b580 / 0071b6d0 (thiscall; ret 4): a search object for 0071b5a0:
  // the club (+8) or the person (+4) looked for
  def(0x0071b580, 1, 'u32', (R, t, x) => {
    const m = R.m;
    m.w32(u32(t), 0x00c0a608);
    m.w32(u32(t + 8), x);
    m.w32(u32(t + 4), 0);
    return u32(t);
  });
  def(0x0071b6d0, 1, 'u32', (R, t, x) => {
    const m = R.m;
    m.w32(u32(t), 0x00c0a608);
    m.w32(u32(t + 4), x);
    m.w32(u32(t + 8), 0);
    return u32(t);
  });
  // 0071b5a0 (vf 0 of the same; a pointer to a pointer; ret 4): is that it
  def(0x0071b5a0, 1, 'u8', (R, t, q) => {
    const m = R.m, x = m.u32(u32(t + 4)), e = m.u32(u32(q));
    if (x !== 0) { h('b5a7'); return m.u32(u32(e + 4)) === x ? 1 : 0; }
    h('b5b7');
    return m.u32(u32(e + 8)) === m.u32(u32(t + 8)) ? 1 : 0;
  });
  // 0071c7a0 (vf 0 of the search object of 0071c690): by the text +4, or by
  // the number +0x10 when that is empty
  def(0x0071c7a0, 1, 'u8', (R, t, q) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    const done = seh(R, E, 0x00a72e90);
    try {
      save(R, u32(E - 0x24), 'esi', 'edi');
      const r = regs(R, { edi: u32(t), esi: u32(t + 4) }), c = caller(R, S, r);
      c.ra(0x0071c7c6, 0);                                                   // stays below; a round copied later there (008176b0) takes it along
      if (c.a(0x0097a690, u32(t + 4)) === 0) {
        h('71c7f1');
        const NAME = u32(S + 8), OTHER = u32(S + 0x14);
        c.A(0x0097ac30, NAME);
        m.w32(NAME, 0x00ab53f8);
        m.w32(u32(E - 4), 0);
        const s = c.A(0x00509110, m.u32(u32(q)), OTHER);
        m.w8(u32(E - 4), 1);
        c.A(0x0097ab00, NAME, s);
        m.w8(u32(E - 4), 0);
        c.A(0x00401290, OTHER);
        r.edi = 0xffffffff;
        c.A(0x0097bf70, NAME, 0xffffffff);
        const same = c.a(0x0097a7e0, u32(t + 4), NAME);
        m.w32(u32(E - 4), 0xffffffff);
        if (same !== 0) return no(0x0071c85c);
        c.A(0x00401290, NAME);
        return 0;
      }
      return m.u32(u32(m.u32(u32(q)) + 8)) === m.u32(u32(t + 0x10)) ? 1 : 0;
    } finally { done(); }
  });
  // the search itself: the index of the first match in the list, or -1
  function find(c, m, list, finder, sp) {
    const n = m.i16(u32(list + 8));
    for (let i = 0; i < n; i++) {
      const q = u32(m.u32(u32(list + 4)) + 4 * i);
      const old = c.esp;
      c.esp = sp;
      const hit = c.a(m.u32(m.u32(u32(finder))), u32(finder), q);
      c.esp = old;
      if (hit) return i;
    }
    return -1;
  }

  // 0071c690 (thiscall on a list of training programmes; a number; ret 4):
  // the one of that number, or 0
  def(0x0071c690, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    const done = seh(R, E, 0x00a72e48);
    try {
      save(R, u32(E - 0x20), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, esi: 0, edi: u32(t) });
      const c = caller(R, S, r);
      m.w32(u32(S + 0xc), 0x00c0a630);
      c.A(0x0097ac30, u32(S + 0x10));
      m.w32(u32(S + 0x1c), id);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) {
        saveReg(R, u32(S - 4), 'ebx');
        c.esp = u32(S - 4);
        r.ebx = u32(m.i16(u32(t + 8)) - 1);
        const i = find(c, m, t, S + 0xc, c.esp);
        r.esi = u32(i < 0 ? 0 : i);
        if (i >= 0) r.ebp = c.X(t, 0x24, i);
        c.esp = S;
        r.ebx = R.regs && R.regs.ebx;
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x0097acb0, u32(S + 0x10));
      return r.ebp;
    } finally { done(); }
  });

  // 006b7270 (thiscall on the training manager; one of the staff; ret 4):
  // his entry of the list +0x2c, or 0
  def(0x006b7270, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); p = u32(p);
    save(R, u32(E - 0xc), 'ebp', 'esi', 'edi');
    const list = u32(t + 0x2c);
    const r = regs(R, { ebp: 0, esi: t });
    const c = caller(R, S, r);
    c.A(0x0071b6d0, u32(S + 0xc), p !== 0 ? vb(m, p, 4) : 0);
    r.edi = list;
    if (m.u32(u32(list + 4)) === 0) return 0;
    saveReg(R, u32(S - 4), 'ebx');
    c.esp = u32(S - 4);
    r.ebx = u32(m.i16(u32(list + 8)) - 1);
    const i = find(c, m, list, S + 0xc, c.esp);
    if (i < 0) return 0;
    r.esi = u32(i);
    return c.X(list, 0x24, i);
  });
  // his own programmes there (+0x1c) if he has any, else the manager's +0xc
  const programmes = (m, t, e) => (e !== 0 && u32(e + 0x1c) !== 0 && m.u16(u32(e + 0x24)) !== 0 ? u32(e + 0x1c) : u32(t + 0xc));

  // 00799220 (thiscall; ret 4): the k-th of three, 0 for another k
  def(0x00799220, 1, 'u32', (R, t, k) => {
    k = u32(k);
    return k >= 1 && k <= 3 ? R.m.u32(u32(t + 4 * (k - 1))) : 0;
  });

  // 006b7d40 (thiscall on the training manager; a person; ret 4): his
  // training programme
  def(0x006b7d40, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); p = u32(p);
    save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: p, esi: t, edi: 0 });
    const c = caller(R, S, r);
    m.w32(u32(S + 0x14), t);
    m.w32(u32(S + 0x10), 0);
    if (p !== 0) {
      const own = c.X(p, 0x1d4);
      if (own !== 0) m.w32(u32(S + 0x10), m.u32(own));
    }
    c.A(0x0071b580, u32(S + 0x18), c.X(p, 0x98));
    const list = r.esi = u32(t + 0x2c);
    if (m.u32(u32(list + 4)) !== 0) {
      r.ebp = u32(m.i16(u32(list + 8)) - 1);
      const i = find(c, m, list, S + 0x18, S);
      if (i >= 0) {
        h('7deb');
        r.edi = u32(i);
        const who = c.A(0x00722090, m.u32(u32(c.X(list, 0x24, i) + 4)));
        r.esi = t;
        const own = c.A(0x006b7270, t, who);
        return c.A(0x0071c690, programmes(m, t, own), m.u32(u32(S + 0x10)));
      }
      r.edi = u32(Math.max(0, m.i16(u32(list + 8))));
    }
    h('7dae');
    const k = c.X(p, 0x98);
    let id = 0;
    if (k !== 0 && u32(k + 0xf4) !== 0) id = c.A(0x00799220, u32(k + 0xf4), m.u32(u32(S + 0x10)));
    return c.A(0x0071c690, u32(t + 0xc), id);
  });

  // 0071a7b0 (thiscall; k; ret 4): a session's share of the k-th attribute group
  def(0x0071a7b0, 1, 'u8', (R, t, k) => {
    const m = R.m, E = R.sp;
    const a = u32(C(R, E - 8, null, 0x0078c970, u32(t + 0x24), lo16(eaxIn(R), i8(k))));
    return lo(a, m.u8(a));
  });
  // 0071c360 (thiscall on a programme; k; ret 4): the week's 21 sessions'
  // shares, over 3
  def(0x0071c360, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp, Q = u32(((E - 4) & ~7) - 0x14), S = u32(Q - 0xc);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, Q, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: u32(E - 4) });
    const c = caller(R, S, r);
    let sum = 0;
    for (let i = 0; i < 21; i++) {
      r.esi = u32(i);
      r.edi = u32(3 - i % 3);
      m.w32(u32(S + 0x10), 7 - Math.floor(i / 3));
      const s = r.eax = i < m.i32(u32(t + 0x2c)) ? c.X(u32(t + 0x24), 0x24, i) : 0;
      const v = i8(c.A(0x0071a7b0, s, k));
      m.w32(u32(S + 0x14), v);
      sum += v;
    }
    m.w32(u32(S + 0x10), 0);
    w64(m, S + 0x18, sum);
    r.edi = 0;
    r.esi = 21;
    return u32(withRegs(R, r, () => ftolAt(R, S, 0x0071c3d1, sum * f64(m, 0x00bfdc18))));
  });
  // 0071c2e0 (thiscall on a programme; day, session; ret 8): that session
  def(0x0071c2e0, 2, 'u32', (R, t, day, k) => {
    const m = R.m, i = i16(day) * 3 + i16(k) - 3;
    if (i >= m.i32(u32(t + 0x2c))) { h('c303'); return 0; }
    return V(R, R.sp - 8, null, u32(t + 0x24), 0x24, u32(i));
  });

  // 006b68f0 (thiscall; one of the staff, k; ret 8): how good a coach he is
  // in the k-th group, 1 to 20
  def(0x006b68f0, 2, 'u8', (R, t, x, k) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, {});
    const c = caller(R, u32(E - 8), r);
    const p = c.A(0x00a40114, null, m.u32(u32(x)), 0, 0x00d0b6d4, 0x00d1d4ec, 0);
    r.edi = 0;
    if (p === 0) { h('6a82'); return 0; }
    saveReg(R, u32(E - 0xc), 'esi');
    c.esp = u32(E - 0xc);
    const a = r.esi = c.A(0x00722010, vb(m, p, 4));
    if (a === 0) { h('6a7a'); return 0; }
    saveReg(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x10);
    const b8 = v => i8(v);
    const v54 = b8(c.X(a, 0x54));
    r.ebx = lo(r.ebx || 0, v54);
    const v28 = b8(c.X(a, 0x28)); m.w8(u32(E + 4), v28);
    const v70 = b8(c.X(a, 0x70)); m.w8(u32(E - 3), v70);
    const v20 = b8(c.X(a, 0x20)); m.w8(u32(E - 1), v20);
    const v58 = b8(c.X(a, 0x58)); m.w8(u32(E - 2), v58);
    const v68 = b8(c.X(a, 0x68));
    let v;
    switch (u32(i8(k))) {
      case 0: v = i8(div(v68 - v28 + v54 + 0x15, 3)); break;
      case 1: v = i8(div(v68 + v28 + v54, 3)); break;
      case 2: case 6: case 4: v = i8(div(v70 + v28 + v54, 3)); break;
      case 3: v = i8(div(v68 + v70 + v28 + v54, 4)); break;
      case 7: v = i8(div(v20 + v28 + v54, 3)); break;
      case 5: case 8: v = v58; break;
      default: return 1;
    }
    return u32(v < 1 ? 1 : v > 20 ? 20 : v);
  });

  // 006b8770 (thiscall on the training manager; club, programme, k; ret 0xc):
  // what the club's coaches make of the k-th group: each coach's 006b68f0
  // shared over the programmes he has, all of it over their number, less 10
  def(0x006b8770, 3, 'u32', (R, t, club, prog, k) => {
    const m = R.m, E = R.sp, Q = u32(((E - 4) & ~7) - 0x44), S = u32(Q - 0xc);
    t = u32(t); club = u32(club); prog = u32(prog);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, Q, 'ebx', 'esi', 'edi');
    const list = u32(t + 0x2c);
    const r = regs(R, { edi: t, ebp: u32(E - 4) });
    const c = caller(R, S, r);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const K = f64(m, 0x00bffca8);
    let sum = 0;
    const put = v => { sum = v; w64(m, S + 0x30, v); };
    const out = ra => u32(withRegs(R, r, () => ftolAt(R, S, ra, sum)));
    put(0);
    wd(0x24, t);
    c.A(0x0071b580, u32(S + 0x44), club);
    r.edi = list;
    const n = m.i16(u32(list + 8));
    if (m.u32(u32(list + 4)) === 0 || n < 1) { h('89c4'); return out(0x006b89cd); }
    r.ebx = u32(n - 1);
    const i = find(c, m, list, S + 0x44, S);
    if (i < 0) { h('87da'); r.esi = u32(n); return out(0x006b87e3); }
    r.esi = u32(i);
    const team = m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
    c.A(0x0074d2e0, team);
    const e = r.edi = c.X(list, 0x24, i);
    wd(0x18, e);
    if (e === 0) { h('89c4b'); return out(0x006b89cd); }
    const staff = r.ebx = m.u16(u32(e + 0x14));
    let cnt = 0;
    put(0);
    wd(0x10, 0); wd(0x1c, 0); wd(0x2c, staff);
    for (let j = 0; j < i16(staff); j++) {
      r.esi = u32(j);
      r.ebx = staff;
      const x = m.u32(c.X(u32(e + 0xc), 0x20, j));
      wd(0x14, x);
      const has = x !== 0 ? m.u16(u32(x + 0x10)) : 0;
      if (has !== 0) {
        wd(0x20, u32(i16(has)));
        const share = lnTimes(i16(has), K);
        w64(m, S + 0x38, share);
        let left = lo16(r.eax, has);
        do {
          left = u32(left - 1);
          wd(0x28, left);
          const id = r.esi = m.u32(c.X(u32(x + 8), 0x20, left));
          const who = c.A(0x00722090, m.u32(u32(e + 4)));
          r.ebx = t;
          const own = c.A(0x006b7270, t, who);
          const q = r.edi = c.A(0x0071c690, programmes(m, t, own), id);
          if (q !== 0 && m.u32(u32(q + 8)) === m.u32(u32(prog + 8))) {
            const v = c.A(0x006b68f0, t, x, k) & 0xff;
            m.w8(u32(S + 0xf), v);
            if (v !== 0) {
              let on = false;
              r.ebx = u32(t & ~0xff);
              for (let s = 0; s < 3; s++) {
                r.esi = u32(s);
                // the session is pushed before 00976090 is called
                const y = c.under([u32(s)], () => {
                  const day = c.A(0x00976090, DATE);
                  m.w32(u32(c.esp - 4), day);
                  return (r.eax = u32(C(R, c.esp - 8, r, 0x0071c2e0, q, day, u32(s))));
                });
                if (y !== 0 && m.u32(u32(y + 8)) !== m.u32(0x00d54d08)) { on = true; r.ebx = lo(r.ebx, 1); }
              }
              r.esi = 3;
              if (on) {
                h('893f');
                wd(0x20, u32(i8(v)));
                wd(0x10, ++cnt);
                put(i8(v) / share + sum);
              }
            }
          }
          r.edi = e;
        } while ((left & 0xffff) !== 0);
      }
      wd(0x1c, u32(j + 1));
    }
    r.esi = u32(Math.max(0, i16(staff)));
    r.ebx = staff;
    if (i16(staff) > 0 && (cnt & 0xffff) !== 0) {
      wd(0x2c, u32(i16(cnt)));
      put(sum / lnTimes(i16(cnt), K));
    }
    put(sum - f64(m, 0x00adb7d8));
    return out(0x006b89cd);
  });

  // 006b6260 (thiscall; a person, two bytes to fill; ret 0xc): the least and
  // the most a group's mark may be for him, by how hard he works
  def(0x006b6260, 3, 'none', (R, t, p, low, high) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    saveReg(R, u32(E - 4), 'edi');
    if (p === 0) return 0;                                  // untested
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { edi: p });
    const c = caller(R, u32(E - 8), r);
    const s = r.esi = c.A(0x00722050, p);
    if (s === 0) return 0;                                  // untested
    const put = (a, b, eax = low) => { m.w8(u32(low), a); m.w8(u32(high), b); return u32(eax); };
    if (i8(c.X(s, 0x15c)) > 0xf && i8(c.X(vb(m, s, 4), 0x168)) > 0xa && i8(c.X(p, 0x174)) > 0xa) { h('62b3'); return put(4, 0, high); }
    saveReg(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0xc);
    const both = () => { r.ebx = u32(i8(c.X(s, 0x15c))); return i32(r.ebx) + i8(c.X(p, 0x174)); };
    if (both() > 0x1e) { h('62e8'); return put(4, 0); }
    if (both() > 0x14) { h('631d'); return put(3, 0); }
    if (both() > 0xa) { h('6352'); return put(3, 0xff); }
    h('6366');
    return put(2, 0xfe, r.eax);
  });

  // 0078c910 (thiscall; another; ret 4): the 11 group marks copied
  def(0x0078c910, 1, 'u32', (R, t, from) => {
    const m = R.m;
    for (let i = 4; i < 0xf; i++) m.w8(u32(t + i), m.u8(u32(from + i)));
    saveReg(R, u32(R.sp - 4), 'esi');
    return u32(t + 0xf);
  });
  // 00798ce0 (thiscall; k, 65 marks, by; ret 0xc): `by` put to the k-th
  // group's attributes (table 00d23320, 12 bytes a row, 0 ends)
  def(0x00798ce0, 3, 'u32', (R, t, k, marks, by) => {
    const m = R.m, row = u32(0x00d23320 + 12 * i8(k));
    save(R, R.sp, 'ebx', 'esi', 'edi');
    let i = 1;
    do {
      const a = u32(marks + m.i8(u32(row + i)));
      m.w8(a, m.u8(a) + (by & 0xff));
    } while (m.u8(u32(row + ++i)) !== 0);
    return u32(i & ~0xff);
  });
  // 00798ec0 / 00798ef0 (thiscall; an attribute, by; ret 8): moved, in 1 to
  // 20; or six times that, in -125 to 125
  def(0x00798ec0, 2, 'u32', (R, t, a, by) => {
    const v = R.m.i8(u32(a)) + i8(by);
    R.m.w8(u32(a), v < 1 ? 1 : v > 20 ? 20 : v);
    return u32(a);
  });
  def(0x00798ef0, 2, 'u32', (R, t, a, by) => {
    const v = R.m.i8(u32(a)) + i8(by) * 6, w = v < -125 ? -125 : v > 125 ? 125 : v;
    R.m.w8(u32(a), w);
    return u32(w);
  });
  // 00798d30 (thiscall; one of the staff, an attribute; ret 8): may it move freely
  def(0x00798d30, 2, 'u8', (R, t, s, k) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    saveReg(R, u32(E - 4), 'ebx');
    const b = i8(k);
    if (b <= 0xb) { h('8ea5'); return 0; }
    if ([0x27, 0x2b, 0x39, 0x2a].includes(b)) { h('8eab'); return 1; }
    if ([0x14, 0x28, 0x1e, 0x21, 0x29, 0x24, 0x1d, 0xf].includes(b) || b > 0x2e) return 0;
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { esi: s });
    r.ebx = lo(r.ebx || 0, b);
    const c = caller(R, u32(E - 8), r);
    const is = (...l) => l.includes(b);
    if (c.a(0x00411dd0, s) === 0 && is(0x10, 0xd, 0x22, 0x13, 0xc, 0x23)) { h('8dc3'); return 0; }
    if ((c.a(0x00411e70, s) !== 0 || c.a(0x00411e50, s) !== 0) && is(0xe, 0x12, 0x1f)) { h('8dfe'); return 0; }
    if ((c.a(0x00411df0, s) !== 0 || c.a(0x00411e10, s) !== 0) && is(0x11, 0x20, 0x15)) { h('8e23'); return 0; }
    if (c.a(0x00411e30, s) !== 0 && is(0x12, 0x20, 0x15, 0x16)) { h('8e3d'); return 0; }
    if (c.x(s, 0x84) !== 0 && is(0x17, 0x20, 0x18, 0x19, 0x1a, 0x1b, 0x1c)) { h('8e5f'); return 0; }
    return 1;
  });

  // 00799450 (thiscall; a person, 65 marks, a flag; ret 0xc): his attributes
  // moved by the marks, each kept within what 006b6260 allows
  def(0x00799450, 3, 'none', (R, t, p, marks, up) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); p = u32(p); marks = u32(marks);
    save(R, u32(E - 0xc), 'ebp', 'esi');
    if (p === 0) return no(0x0079945f);
    saveReg(R, u32(E - 0x18), 'edi');
    const r = regs(R, { ebp: t, esi: p });
    const c = caller(R, u32(E - 0x18), r);
    const s = r.edi = c.A(0x00722050, p);
    m.w32(u32(E - 4), s);
    if (s === 0 || c.x(vb(m, s, 4), 0x144) !== 0) return no(0x00799586);
    const at0 = c.X(s, 0x80);
    if (at0 === 0) { h('9597'); return 0; }
    saveReg(R, u32(E - 0x1c), 'ebx');
    c.esp = S;
    const to = r.edi = u32(at0 + 0xc);
    c.A(0x006b6260, t, p, u32(S + 0x13), u32(E + 4));
    r.edi = u32(to - marks);
    r.ebx = u32((r.ebx || 0) & ~0xff);
    for (let k = 0; k < 0x41; k++) {
      m.w8(u32(S + 0x14), k);
      r.ebx = lo(r.ebx, k);
      const a = r.esi = u32(marks + k);
      if (m.u8(a) === 0) continue;
      const free = c.a(0x00798d30, t, m.u32(u32(S + 0x18)), m.u32(u32(S + 0x14)));
      let least = m.i8(u32(E + 4)), most = m.i8(u32(S + 0x13));
      if (free !== 0) {
        h('9508');
        least = Math.max(i8(least - 2), -4);
        most = Math.max(i8(most - 2), 1);
      }
      if ((up & 0xff) !== 0) [least, most] = [i8(-most), i8(-least)];
      const v = m.i8(a);
      if (v < least) m.w8(a, least);
      else if (v > most) m.w8(a, most);
      c.A(k < 0xc || k > 0x24 ? 0x00798ec0 : 0x00798ef0, t, u32(to + k), m.u8(a));
    }
    m.w8(u32(S + 0x14), 0x41);
    return r.eax;
  });

  // 007997d0 / 007995c0 (thiscall; a person, 11 group marks; ret 8): the
  // marks spread over the attributes, taken off or put on
  function spread(addr, sign, errs) {
    def(addr, 2, 'none', (R, t, p, groups) => {
      const m = R.m, E = R.sp, S0 = u32(E - 0x4c), S = u32(E - 0x58);
      t = u32(t); p = u32(p); groups = u32(groups);
      saveReg(R, S0, 'ebx');
      m.w32(u32(S0 + 4), t);
      const marks = u32(S0 + 8);
      for (let i = 0; i < 0x41; i++) m.w8(u32(marks + i), 0);
      if (p === 0) return no(errs[0]);
      saveReg(R, u32(S0 - 4), 'ebp');
      const r = regs(R, { ebx: 0 });
      const c = caller(R, u32(S0 - 4), r);
      const s = r.ebp = c.A(0x00722050, p);
      if (s === 0 || c.x(vb(m, s, 4), 0x144) !== 0) return no(errs[1]);
      save(R, u32(S0 - 4), 'esi', 'edi');
      c.esp = S;
      r.edi = groups;
      for (let k = 0; k < 0xb; k++) {
        m.w8(u32(E + 4), k);
        r.esi = lo16(r.esi || 0, k);
        const mark = () => m.u8(c.A(0x0078c970, groups, r.esi));
        if (mark() === 0 || k === 3 || (k === 5 && i8(c.X(s, 0x84)) < 0xf)) continue;
        const v = i8(mark());
        if (v === 0) continue;
        let by = u32(-v);
        if (sign > 0) { m.w8(u32(E + 8), v); by = m.u32(u32(E + 8)); }
        c.A(0x00798ce0, t, m.u32(u32(E + 4)), marks, by);
      }
      m.w8(u32(E + 4), 0xb);
      c.A(0x00799450, t, vb(m, s, 4), marks, sign > 0 ? 0 : 1);
      return r.eax;
    });
  }
  spread(0x007997d0, -1, [0x007998e6, 0x007999b7]);
  spread(0x007995c0, 1, [0x007996d6, 0x007997ab]);

  // 00799a60 (thiscall on a person's training; the person, new group marks;
  // ret 8): the old marks taken off his attributes, the new ones put on
  def(0x00799a60, 2, 'u32', (R, t, p, groups) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'ebx', 'esi');
    if (p === 0) return no(0x00799a6c);
    const r = regs(R, { ebx: p, esi: t });
    const c = caller(R, u32(E - 8), r);
    const s = c.A(0x00722050, p);
    if (s === 0 || c.x(vb(m, s, 4), 0x144) !== 0) return no(0x00799ad4);
    save(R, u32(E - 8), 'ebp', 'edi');
    c.esp = u32(E - 0x10);
    const now = r.edi = u32(t + 8);
    c.A(0x0078c910, u32(t + 0x18), now);
    c.A(0x007997d0, t, p, now);
    r.ebp = u32(groups);
    c.A(0x007995c0, t, p, groups);
    return c.A(0x0078c910, now, groups);
  });

  // 00798f20 (thiscall on a person's training; the person; ret 4): the place
  // he has been taught (+0x2c, at +0x30 15 or more) is his own now
  def(0x00798f20, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'edi');
    if (p === 0) return no(0x00798f2b);
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 8), r);
    const s = r.esi = c.A(0x00722050, p);
    if (s === 0 || c.x(vb(m, s, 4), 0x144) !== 0) return no(0x00799030);
    if (m.i16(u32(t + 0x30)) < 0xf) return r.eax;
    h('8f75');
    const v = m.u16(u32(t + 0x2c));
    const put = o => { const a = m.u32(u32(s + 0x90)); m.w8(u32(a + o), 0x14); };
    const one = [1, 2, 4, 8, 0x10, 0x20, 0x40].indexOf(v);
    if (one >= 0) put(0xc + one);
    if (v === 0x80) put(0x16);
    else if (v === 0x200) put(0x17);
    else if (v === 0x800) put(0x15);
    return r.eax;
  });

  // 006b8ea0 (thiscall on the training manager; a person, places; ret 8):
  // his training since the last time (one round a day, 30 at most): each
  // group's mark moves one up or down by the programme, the coaches and
  // chance; then the place he is being taught; then his attributes
  def(0x006b8ea0, 2, 'none', (R, t, p, places) => {
    const m = R.m, E = R.sp, S = u32(E - 0x70);
    t = u32(t); p = u32(p); places = u32(places);
    const b = o => m.i8(u32(S + o)), d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const done = seh(R, E, 0x00a6c6f8);
    try {
      save(R, u32(E - 0x60), 'ebx', 'ebp', 'edi');
      const r = regs(R, { ebx: t, ebp: 0 });
      const c = caller(R, u32(S + 4), r);
      wd(0x20, t);
      [70, 35, 35, 35, 10, 60, 15, 10, 35, 0, 0].forEach((v, i) => m.w16(u32(S + 0x4c + 2 * i), v));
      c.A(0x0078c9e0, u32(S + 0x3c));
      const marks = u32(S + 0x3c);
      m.w32(u32(E - 4), 0);
      wd(0x28, 100);
      r.edi = p;
      if (p === 0) return no(0x006b8f27);
      if (c.x(p, 0x144) !== 0) { h('9308'); return r.eax; }
      saveReg(R, S, 'esi');
      c.esp = S;
      const s = r.esi = c.A(0x00722050, p);
      wd(0x2c, s);
      if (s === 0) return 0;                                // untested
      const X = vb(m, s, 4);
      r.ebp = m.u32(X);
      if (c.X(X, 0xe4, c.X(X, 0x90)) !== 0) {
        r.ebp = m.u32(X);
        m.w16(u32(S + 0x28), m.i8(u32(c.X(X, 0xe4, c.X(X, 0x90)) + 0x30)));
      }
      wd(0x34, c.X(X, 0x98));
      const tr = r.ebp = c.X(X, 0x1d4);
      wd(0x18, tr);
      if (tr === 0) return no(0x006b9012);
      const prog = c.A(0x006b7d40, t, p);
      wd(0x24, prog);
      if (prog === 0) { h('9307'); return 0; }
      const today = m.u32(u32(t + 8));
      let n = i32(today - m.u32(u32(tr + 4)));
      if (n === 0) {
        if ((places & 0xffff) === 0) { h('9057'); return 0; }
        h('9063');
      } else if (n > 0x1e) n = 0x1e;
      m.w32(u32(tr + 4), today);
      const rand = v => i32(c.A(RAND, RNG, v));
      const cell = (o, k) => c.A(0x0078c970, o, k);
      if (n > 0) {
        wd(0x30, n);
        do {
          r.ebx = t;
          m.w8(u32(S + 0x14), 0);
          wd(0x1c, u32(S + 0x4c));
          for (let k = 0; k < 0xb; k++) group(k);
          place();
          n--;
          wd(0x30, n);
        } while (n !== 0);
      }
      r.edi = p;
      c.A(0x00799a60, tr, p, marks);
      return c.A(0x00798f20, tr, p);

      function group(k) {
        r.ebx = t;
        const kk = r.edi = d(0x14);
        const plan = i8(c.A(0x0071c360, prog, kk));
        r.esi = u32(plan * 4);
        const v = r.esi = u32(plan * 4 + i32(c.A(0x006b8770, t, d(0x34), prog, kk)));
        c.A(0x006b6260, t, p, u32(S + 0x12), u32(S + 0x13));
        r.edi = lo16(kk, i8(k));
        const old = m.u8(cell(u32(tr + 8), r.edi));
        m.w8(u32(S + 0x11), old);
        const now = i8(m.u8(cell(marks, r.edi)) + old);
        r.ebx = lo(r.ebx, now);
        const next = () => {
          r.ebp = tr;
          m.w8(u32(S + 0x14), k + 1);
          wd(0x1c, d(0x1c) + 2);
        };
        if (k === 5 || k === 8) {
          const goal = i8(c.X(d(0x2c), 0x84)) >= 0xf;
          if (rand(goal ? 3 : 5) === 1) { h('9240'); return next(); }
        }
        let lim = m.u16(d(0x1c));
        r.ebp = lim;
        wd(0x38, lim + 0xa);
        if (i16(d(0x28)) < 0) {
          h('9156');
          const q = d(0x2c);
          if (rand(u32(div(i8(c.X(vb(m, q, 4), 0x174)), 2))) === 0) lim += 5;
        }
        lim = i16(lim);
        r.ebp = u32(lim);
        const score = i32(v), step = () => u32(Math.abs(now) * 2 + 0xe);
        if (score > lim && rand(u32(lim * 3 - score)) < div(lim, 4) && now < b(0x12)) {
          h('91b7');
          if (rand(step()) < 0xa) { h('91d3'); const a = cell(marks, r.edi); m.w8(a, m.u8(a) + 1); }
          return next();
        }
        const more = i16(d(0x38));
        if (score < more && rand(u32(more + score)) < div(lim, 4) && now > b(0x13)) {
          h('9210');
          if (rand(step()) < 0xa) { h('922c'); const a = cell(marks, r.edi); m.w8(a, m.u8(a) - 1); }
        }
        return next();
      }
      // 006b925d: the place he is taught
      function place() {
        const by = m.i16(u32(tr + 0x32));
        const w30 = v => m.w16(u32(tr + 0x30), v);
        if (((places & 0xffff) !== 0 && (m.u16(u32(tr + 0x2c)) & places & 0xffff) !== 0) || by > 0) {
          h('927c');
          if (rand(u32(by)) >= 5) return;
          w30(Math.min(m.i16(u32(tr + 0x30)) + 2, 0x14));
          m.w8(u32(tr + 0x34), 1);
        } else if (by < 0) {
          h('92a9');
          if (rand(u32(-by)) >= 5) return;
          w30(m.u16(u32(tr + 0x30)) - 2);
          m.w8(u32(tr + 0x34), 1);
          if (m.i16(u32(tr + 0x30)) < 1) {
            m.w16(u32(tr + 0x32), 0);
            w30(1);
            m.w8(u32(tr + 0x34), 1);
          }
        }
      }
    } finally { done(); }
  });

  // 006ba760 (thiscall on the training manager; a team; ret 4): 006b8ea0
  // for each player of a team nobody manages
  def(0x006ba760, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    save(R, E, 'ebp', 'esi');
    if (team === 0) return no(0x006ba800);
    const r = regs(R, { esi: team, ebp: t });
    const c = caller(R, u32(E - 8), r);
    if (c.A(0x0074d2e0, team) !== 0 && c.x(c.A(0x0074d2e0, team), 0x1c) !== 0) { h('a7e3'); return r.eax; }
    save(R, u32(E - 8), 'ebx', 'edi');
    c.esp = u32(E - 0x10);
    const list = r.edi = u32(team + 0x5c);
    for (let i = 0; i < m.i16(u32(list + 8)); i++) {
      r.ebx = u32(i);
      const x = r.esi = c.X(list, 0x24, i);
      if (x === 0) return no(0x006ba7e8);
      if (c.x(vb(m, x, 4), 0x144) === 0) c.A(0x006b8ea0, t, vb(m, x, 4), 0);
    }
    return r.eax;
  });

  // ---- injuries --------------------------------------------------------------

  const TODAY = 0x00d54f9c;                                 // day (+2: year)
  // the object of number id in a manager's two lists (+0xc, then the one at
  // [+0]), or 0
  function look(c, m, G, id) {
    const L = m.u32(G);
    if (i32(id) === -1) return (c.r.eax = 0);
    if (i32(id) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, id);
    const l = m.u32(L);
    if (i32(id) < m.i32(u32(l + 8))) return c.X(l, 0x24, id);
    return (c.r.eax = 0);
  }
  const PEOPLE = 0x00d54efc, INJURIES = 0x00d54ee8, CLUBS = 0x00d54edc;
  // is the date at a after today / before the date at b
  const after = (m, a, b) => m.u16(u32(a + 2)) > m.u16(u32(b + 2)) || (m.u16(u32(a + 2)) === m.u16(u32(b + 2)) && m.i16(u32(a)) > m.i16(u32(b)));

  // The entries of a list sorted by date (at +off of the entry) that are due
  // today or earlier, gathered in a list object of the frame at `to` (vf,
  // data, count, room); first / last: the frame slots of their indices.
  function gather(c, m, list, off, to, first, last, more) {
    m.w32(first, NONE);
    m.w32(last, NONE);
    let left = m.i32(u32(list + 8)) > 0;
    for (let i = 0; left; ) {
      const e = c.X(list, 0x24, i);
      if (e !== 0) {
        if (after(m, u32(e + off), TODAY)) break;
        if (m.i32(first) < 0) m.w32(first, i);
        if (i > m.i32(last)) m.w32(last, i);
        const n = m.u32(u32(to + 8));
        if (n === m.u32(u32(to + 0xc))) {
          const room = u32(n + 10);
          m.w32(u32(to + 0xc), room);
          m.w32(u32(to + 4), more(m.u32(u32(to + 4)), u32(room * 4)));
        }
        m.w32(u32(m.u32(u32(to + 4)) + 4 * n), e);
        m.w32(u32(to + 8), n + 1);
      }
      i++;
      left = i < m.i32(u32(list + 8));
    }
    return m.i32(u32(to + 8));
  }
  // that list object taken down
  function dropList(c, m, to, vt, base) {
    m.w32(to, vt);
    if (m.u32(u32(to + 4)) !== 0) { c.A(FREE, null, m.u32(u32(to + 4))); m.w32(u32(to + 4), 0); }
    m.w32(u32(to + 8), 0);
    m.w32(u32(to + 0xc), 0);
    m.w32(to, base);
  }

  // 0060b730 (thiscall on the injury manager; one of the staff, an injury;
  // ret 8): the news that he is about to be back
  def(0x0060b730, 2, 'u32', (R, t, s, inj) => {
    const m = R.m, E = R.sp, S = u32(E - 0x90);
    s = u32(s); inj = u32(inj);
    const done = seh(R, E, 0x00a6720b);
    try {
      saveReg(R, u32(E - 0x88), 'esi');
      if (s === 0 || inj === 0) return no(0x0060b7ff);
      save(R, u32(E - 0x88), 'ebx', 'edi');
      const r = regs(R, { esi: s, ebx: inj });
      const c = caller(R, S, r);
      const msg = u32(S + 0xc);
      c.A(0x0074b770, msg);
      m.w32(msg, 0x00bf3194);
      m.w32(u32(msg + 4), 0x00bf3188);
      c.A(0x00609300, u32(S + 0x30));
      m.w32(u32(S + 0x2c), 0);
      m.w32(u32(E - 4), 0);
      const news = r.edi = c.A(PART, null, m.u8(0x00d0d30e));
      const who = () => c.A(0x007ce5c0, vb(m, s, 4));
      c.A(0x0055db10, msg, c.under([inj], who), inj);
      c.A(0x0064ffd0, news, msg, c.under([1, 0], who), 1, 0);
      m.w32(u32(E - 4), NONE);
      return c.A(0x00607f80, msg);
    } finally { done(); }
  });

  // 00610700 (thiscall on the injury manager; one of the staff, an injury;
  // ret 8): the injury over: put in his record, its number taken off the
  // entries still to come
  def(0x00610700, 2, 'u8', (R, t, s, inj) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); s = u32(s); inj = u32(inj);
    save(R, u32(E - 8), 'ebp', 'esi', 'edi');
    m.w32(u32(E - 8), t);
    if (s === 0 || inj === 0) return 0;                     // untested
    const r = regs(R, { ebp: t, esi: inj, edi: s });
    const c = caller(R, u32(S + 4), r);
    const rec = c.A(0x00769100, s);
    m.w32(u32(E - 4), rec);
    if (rec === 0) { h('0887'); return 0; }
    saveReg(R, S, 'ebx');
    c.esp = S;
    const kind = () => m.u32(u32(m.u32(u32(inj + 4)) + 8));
    m.w32(u32(rec + 0x20), kind());
    let x = c.A(NEW, null, 0x18);
    if (x !== 0) x = c.A(0x004c47d0, x);
    if (x === 0) return lo(r.eax, 0);                       // untested
    r.ebx = x;
    m.w32(u32(x + 4), kind());
    m.w8(u32(x + 8), m.u8(u32(inj + 0x50)));
    m.w16(u32(x + 0x12), m.u16(u32(inj + 0x4a)));
    m.w16(u32(x + 0x10), m.u16(u32(inj + 0x48)));
    m.w16(u32(x + 0x14), m.u16(u32(inj + 0x4e)));
    m.w8(u32(E + 8), m.u8(inj));
    if (c.a(0x007690b0, s, m.u32(u32(E + 8))) === 0) { h('0799'); c.X(x, 0, 1); return lo(r.eax, 0); }
    const k = m.i8(u32(E + 8));
    for (const off of [0x1c, 0x2c]) {
      const list = r.ebp = u32(t + off);
      for (let i = 0; i < m.i32(u32(list + 8)); i++) {
        r.edi = u32(i);
        const e = r.esi = c.X(list, 0x24, i);
        if (e === 0) continue;
        if (m.u32(u32(e + 0x14)) !== m.u32(u32(c.A(0x007ce5c0, vb(m, s, 4)) + 8))) continue;
        const v = m.i8(u32(e + 0x18));
        if (v >= k && v > 0) { h('07f7'); m.w8(u32(e + 0x18), v - 1); }
      }
      r.edi = u32(Math.max(0, m.i32(u32(list + 8))));
    }
    r.ebp = t;
    c.A(0x0060fe50, m.u32(u32(t + 0x18)), u32(rec + 0x18), x, 0);
    c.X(x, 0, 1);
    return lo(r.eax, 1);
  });

  // the injury of one of the staff an entry stands for (its number +0x18;
  // the last he has when that one is gone), or 0
  function injuryOf(c, m, s, e) {
    let x = c.A(0x007690e0, s, m.u8(u32(e + 0x18)));
    if (x !== 0) return x;
    const n = i8(c.A(0x00769020, s));
    if (n <= 0) { h('12eb'); return 0; }
    h('12f1');
    m.w8(u32(e + 0x18), n - 1);
    x = c.A(0x007690e0, s, lo(c.r.eax, n - 1));
    return x;
  }

  // 00611140 (thiscall on the injury manager): the day's entries of its two
  // lists: +0x1c (half way: moved to the other list, news) and +0x2c (over)
  def(0x00611140, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x90);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a67824);
    try {
      save(R, u32(A - 0x80), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(A - 0x88), u32(E - 4));
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const r = regs(R, { ebx: t });
      const c = caller(R, S, r);
      const L = u32(S + 0x44), state = u32(A - 4);
      wd(0x14, 0);
      wd(0x18, t);
      m.w32(u32(L + 4), 0); m.w32(u32(L + 8), 0); m.w32(L, 0x00bf3768); m.w32(u32(L + 0xc), 0);
      m.w32(state, 0);
      // how many days until the injury's end (007722a0) from its start: the
      // two dates are temporaries at d1 and d2, their flags bits of +0x14
      const days = (inj, d1, d2, bit, st) => {
        const a = c.A(0x004c48c0, inj, u32(S + d1));
        r.ebp = a;
        wd(0x14, d(0x14) | bit);
        m.w8(state, st);
        const b = c.A(0x007722a0, inj, u32(S + d2));
        wd(0x14, d(0x14) | (bit * 2));
        m.w32(state, st + 1);
        return i32(c.A(0x00975ee0, b, a));
      };
      const drop = (d1, d2, bit, st) => {
        if (d(0x14) & (bit * 2)) { wd(0x14, d(0x14) & ~(bit * 2)); wd(d2, DATE_VT); }
        m.w32(state, st);
        if (d(0x14) & bit) { wd(0x14, d(0x14) & ~bit); wd(d1, DATE_VT); }
      };
      const listed = s => {
        const X = vb(m, s, 4);
        if (c.X(X, 0x90) === 0) return false;
        return c.a(0x0074ecf0, c.under([1], () => c.X(X, 0x90)), 1) !== 0;
      };

      const one = r.ebp = u32(t + 0x1c), two = u32(t + 0x2c);
      if (gather(c, m, one, 8, L, u32(S + 0x20), u32(S + 0x1c), (p, n) => c.A(0x00401050, 0x00eecc70, p, n)) > 0) {
        for (let j = 0; j < i32(d(0x4c)); j++) {
          r.ebx = u32(j);
          r.esi = u32(Math.max(0, j));
          const e = r.ebp = c.X(L, 0x24, j);
          r.esi = two;
          r.edi = m.u32(two);
          c.X(two, 4, c.X(L, 0x24, j));
          if (m.i32(u32(e + 0x14)) < 0) { h('127f'); continue; }
          const x = look(c, m, PEOPLE, m.u32(u32(e + 0x14)));
          if (x === 0) { h('12b8'); continue; }
          const s = r.edi = c.A(0x00722050, x);
          if (s === 0) continue;                            // untested
          const inj = r.esi = injuryOf(c, m, s, e);
          if (inj === 0) continue;
          const tell = listed(s) && days(inj, 0x24, 0x2c, 1, 1) > 0x78;
          drop(0x24, 0x2c, 1, 0);
          if (tell) { h('13d2'); c.A(0x0060b730, t, s, inj); }
          c.A(0x00609ae0, s, 1);
        }
        r.esi = t;
        c.X(one, 0x14, d(0x20), d(0x1c), 0);
        if (m.u32(u32(t + 0x30)) !== 0 && m.i32(u32(t + 0x34)) >= 2) {
          h('141b');
          c.A(QSORT, null, m.u32(u32(t + 0x30)), m.u32(u32(t + 0x34)), 4, 0x006085f0);
        }
      }
      if (d(0x48) !== 0) { c.A(FREE, null, d(0x48)); wd(0x48, 0); }

      r.edi = t;
      wd(0x20, NONE); wd(0x1c, NONE); wd(0x4c, 0); wd(0x50, 0);
      if (m.i32(u32(t + 0x34)) > 0) {
        r.esi = two;
        wd(0x2c, two);
        const more = (p, n) => {
          const q = c.A(0x00a3ff4c, null, p, n);
          return q !== 0 ? q : no(0x006114ee);
        };
        if (gather(c, m, two, 0x10, L, u32(S + 0x20), u32(S + 0x1c), more) > 0) {
          const msg = u32(S + 0x54);
          c.A(0x0074b770, msg);
          m.w32(msg, 0x00bf3204);
          m.w32(u32(msg + 4), 0x00bf31f8);
          wd(0x78, 0); wd(0x74, 0);
          m.w8(u32(S + 0x7c), 0); m.w8(u32(S + 0x7d), 0);
          m.w8(state, 3);
          wd(0x24, 0);
          r.ebx = 5;
          for (let j = 0; j < i32(d(0x4c)); wd(0x24, ++j)) over(j);
          r.esi = two;
          c.X(two, 0x14, d(0x20), d(0x1c), 1);
        }
      }
      dropList(c, m, L, 0x00bf3768, 0x00bf32a0);
      return 0;

      function over(j) {
        const e = r.ebp = c.X(L, 0x24, j);
        if (e === 0 || m.i32(u32(e + 0x14)) < 0) { h('15a0'); return; }
        const x = r.esi = look(c, m, PEOPLE, m.u32(u32(e + 0x14)));
        if (x === 0) { h('15db'); return; }
        const s = r.edi = c.A(0x00722050, x);
        if (s === 0) return;                                // untested
        if (c.x(s, 0x20) === 0) { h('15f9'); return; }
        if (c.A(0x00769100, c.A(0x00722050, x)) === 0) { h('160f'); return; }
        const inj = r.esi = injuryOf(c, m, s, e);
        if (inj === 0) return;
        const tell = listed(s) && (days(inj, 0x3c, 0x34, 4, 4) > 0x15 || m.u8(u32(m.u32(u32(inj + 4)) + 0x2d)) === 0xc);
        drop(0x3c, 0x34, 4, 3);
        if (tell) { h('1719'); c.A(0x00608840, t, s, inj); }
        if (c.a(0x00610700, t, s, inj) !== 0) { h('1733'); c.A(0x00609ae0, s, 1); }
      }
    } finally { done(); }
  });

  // 0060f590 (thiscall on the injury manager): what goes round a club: for
  // each entry of the list +8 not older than five days, a few of its people
  // may catch it (0060d500)
  def(0x0060f590, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x60);
    t = u32(t);
    const done = seh(R, E, 0x00a674c8);
    try {
      save(R, u32(E - 0x50), 'ebx', 'ebp', 'esi', 'edi');
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const w = o => m.i16(u32(S + o)), ww = (o, v) => m.w16(u32(S + o), v);
      const b = o => m.i8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
      const r = regs(R, { ebp: t, edi: 0, esi: DATE_VT });
      const c = caller(R, S, r);
      const L = u32(S + 0x44), state = u32(E - 4);
      wd(0x30, t);
      wd(0x48, 0); wd(0x4c, 0); wd(0x44, 0x00bf3794); wd(0x50, 0);
      wd(0x24, NONE); wd(0x20, NONE);
      m.w32(state, 0);
      wd(0x34, DATE_VT);
      ww(0x38, m.u16(TODAY));
      ww(0x3a, m.u16(u32(TODAY + 2)));
      m.w8(state, 1);
      const old = c.A(0x009762d0, u32(S + 0x34), 5);
      wd(0x3c, DATE_VT);
      ww(0x40, m.u16(u32(old + 4)));
      ww(0x42, m.u16(u32(old + 6)));
      m.w8(state, 3);
      wd(0x34, DATE_VT);
      const list = r.ebx = u32(t + 8);
      const n = gather(c, m, list, 8, L, u32(S + 0x24), u32(S + 0x20), (p, k) => c.A(0x00401050, 0x00eecc70, p, k));
      if (n !== 0) {
        wd(0x2c, 0);
        for (let j = 0; j < i32(d(0x4c)); wd(0x2c, ++j)) spreads(j);
        r.ebp = t;
        r.edi = 0;
        c.X(list, 0x14, d(0x24), d(0x20), 1);
      }
      dropList(c, m, L, 0x00bf3794, 0x00bf3274);
      return 0;

      function spreads(j) {
        r.edi = 0;
        const e = r.esi = c.X(L, 0x24, j);
        wd(0x28, e);
        if (e === 0 || after(m, u32(S + 0x40), u32(e + 8))) { h('f706'); return; }
        const what = m.u32(u32(e + 0xc));
        let many;
        if (look(c, m, INJURIES, what) !== 0 && c.X(look(c, m, INJURIES, what), 8) === 4) {
          h('f79c');
          if (m.u16(u32(e + 0xa)) !== m.u16(u32(TODAY + 2)) || m.u16(u32(e + 8)) !== m.u16(TODAY)) return;
          many = c.A(RAND, RNG, 4) + 1;
        } else { h('f7ce'); many = c.A(RAND, RNG, 3); }
        wb(0x12, many);
        const club = r.esi = look(c, m, CLUBS, m.u32(u32(e + 0x10)));
        if (club === 0) { h('f816'); return; }
        if (c.x(club, 0x18) === 0) { h('f825'); return; }
        const teams = () => m.i8(u32(club + 0x60)), team = () => (b(0x14) < teams() ? c.X(u32(club + 0x58), 0x24, d(0x14)) : (r.eax = 0));
        r.ebx = lo(list, 0);
        wd(0x18, 0);
        wb(0x14, 0);
        while (b(0x14) < teams()) {
          const x = team();
          ww(0x18, m.u16(u32(S + 0x18)) + m.u16(u32(x + 0x64)));
          wb(0x14, b(0x14) + 1);
          r.ebx = lo(r.ebx, b(0x14));
        }
        for (let k = 0; k < 0x14; k++) {
          wb(0x13, k);
          if (b(0x12) <= 0) return;
          catches(e, club, teams, team);
          wb(0x12, b(0x12) - 1);
        }
        wb(0x13, 0x14);
      }
      function catches(e, club, teams, team) {
        wd(0x1c, c.A(RAND, RNG, u32(w(0x18))));
        wb(0x14, 0);
        r.ebx = lo(r.ebx, 0);
        for (;;) {
          if (b(0x14) >= teams()) { h('f8ed'); return; }
          r.ebp = lo16(r.ebp, d(0x1c));
          r.edi = d(0x14);
          if (w(0x1c) < m.i16(u32(team() + 0x64))) break;
          ww(0x1c, m.u16(u32(S + 0x1c)) - m.u16(u32(team() + 0x64)));
          wb(0x14, b(0x14) + 1);
          r.ebx = lo(r.ebx, b(0x14));
        }
        const p = r.edi = c.X(u32(team() + 0x5c), 0x24, d(0x1c));
        if (p === 0) { h('f916'); return; }
        const s = () => c.A(0x00722050, vb(m, p, 4));
        if (s() === 0) { h('f92d'); return; }
        if (c.A(0x00769100, s()) !== 0) {
          if (m.u32(u32(c.A(0x00769100, s()) + 0x20)) === m.u32(u32(e + 0xc))) { h('f969'); return; }
        }
        h('f96b');
        const rest = [m.u32(u32(e + 0xc)), 0, 0, 0, 1, 0, 0, 1, 1];
        c.A(0x0060d500, t, c.under(rest, s), ...rest);
      }
    } finally { done(); }
  });

  // ---- links (the text's fourcc records) -------------------------------------

  const LINK = 0x00986090, UNLINK = 0x00982fd0;             // a field put; a value let go
  // 00985240 / 009852a0 (thiscall on a value; ret 4): a number / a fourcc,
  // with its kind's handler (+8)
  for (const [addr, kind] of [[0x00985240, 0x00eeef20], [0x009852a0, 0x00eeef30]]) {
    def(addr, 1, 'u32', (R, t, v) => {
      R.m.w32(u32(t), v);
      R.m.w32(u32(t + 8), R.m.u32(kind));
      return u32(t);
    });
  }
  // 00982fd0 (thiscall): a value let go by its handler (vf 8)
  def(0x00982fd0, 0, 'none', (R, t) => {
    const o = R.m.u32(u32(t + 8));
    return o === 0 ? 0 : V(R, R.sp - 8, null, o, 8, t);
  });
  // 00982fb0 / 00982fe0 (thiscall; another; ret 4): copied by that one's
  // handler (vf 0xc); 00982fe0 lets the old value go first
  for (const [addr, old] of [[0x00982fb0, false], [0x00982fe0, true]]) {
    def(addr, 1, 'u32', (R, t, v) => {
      const m = R.m, E = R.sp;
      saveReg(R, u32(E - 4), 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
      if (old && m.u32(u32(t + 8)) !== 0) c.X(m.u32(u32(t + 8)), 8, t);
      c.X(m.u32(u32(v + 8)), 0xc, v, t);
      return u32(t);
    });
  }
  // 00985fe0 (cdecl; a size): a field from the pool, made the first time
  def(0x00985fe0, 1, 'u32', R => {
    const m = R.m, E = R.sp, POOL = 0x00eeefdc;
    const done = seh(R, E, 0x00a8acfb);
    try {
      const c = caller(R, u32(E - 0x10), regs(R, {}));
      if (m.u32(POOL) === 0) return no(0x00985fff);
      return c.A(0x009be490, m.u32(POOL));
    } finally { done(); }
  });
  // 00986090 (thiscall on a record; a key, a value; ret 8): the field's value
  // set; a new field put when there is none
  def(0x00986090, 2, 'u32', (R, t, key, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a8ad1b);
    try {
      save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: u32(key), edi: t });
      const c = caller(R, u32(E - 0x18), r);
      const old = c.A(0x009857f0, t, key);
      if (old !== 0) { h('60b8'); return c.A(0x00982fe0, old, v); }
      const f = r.esi = c.A(0x00985fe0, null, 0x10);
      m.w32(u32(E + 4), f);
      m.w32(u32(E - 4), 0);
      if (f !== 0) {
        m.w32(f, key);
        c.A(0x00982fb0, u32(f + 4), v);
      }
      m.w32(u32(E - 4), NONE);
      return c.X(u32(t + 4), 4, f);
    } finally { done(); }
  });
  // 009863a0 (thiscall; a record; ret 4): a copy of a record, counted
  def(0x009863a0, 1, 'u32', (R, t, from) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a8ad7b);
    try {
      saveReg(R, u32(E - 0x14), 'esi');
      m.w32(t, 0x00c46e4c);
      m.w32(u32(E - 0x10), t);
      m.w32(u32(t + 8), 0);
      m.w16(u32(t + 0xc), 0);
      m.w16(u32(t + 0x10), 0);
      m.w32(u32(t + 4), 0x00c46e1c);
      m.w32(u32(E - 4), 0);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x00986130, t, from);
      return t;
    } finally { done(); }
  });
  // 00983680 (thiscall on the records' handler; a value, a record; ret 8):
  // the value made a copy of the record
  def(0x00983680, 2, 'u32', (R, t, to, from) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a8ac2b);
    try {
      saveReg(R, u32(E - 0x14), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      let x = c.A(NEW, null, 0x14);
      m.w32(u32(E - 0x10), x);
      m.w32(u32(E - 4), 0);
      if (x !== 0) x = c.A(0x009863a0, x, from);
      m.w32(u32(to + 8), t);
      m.w32(u32(to), x);
      return x;
    } finally { done(); }
  });
  // 00983dd0 (thiscall on a value; a record; ret 4)
  def(0x00983dd0, 1, 'u32', (R, t, from) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(0x00983680, R.m.u32(0x00eeef28), t, from);
    return u32(t);
  });
  // 00995df0 (thiscall on a record; its verb; ret 4)
  def(0x00995df0, 1, 'none', (R, t, verb) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    const done = seh(R, E, 0x00a8ba38);
    try {
      saveReg(R, S, 'esi');
      const c = caller(R, S, regs(R, { esi: t }));
      m.w32(u32(t + 0x14), verb);
      c.A(0x009852a0, u32(S + 4), verb);
      m.w32(u32(E - 4), 0);
      c.A(LINK, t, 0x65766964, u32(S + 4));
      m.w32(u32(E - 4), NONE);
      return c.A(UNLINK, u32(S + 4));
    } finally { done(); }
  });
  // 00995ed0 (thiscall on a record to make; its verb, an owner; ret 8)
  def(0x00995ed0, 2, 'u32', (R, t, verb, owner) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a8ba58);
    try {
      saveReg(R, S, 'esi');
      m.w32(u32(S + 4), t);
      const c = caller(R, S, regs(R, { esi: t }));
      c.A(0x00986410, t);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00aee720);
      c.A(0x00995df0, t, verb);
      m.w32(u32(t + 0x18), owner);
      return t;
    } finally { done(); }
  });
  // 00436b10 (thiscall on a record to make; what it does; ret 4)
  def(0x00436b10, 1, 'u32', (R, t, what) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), ACT = 0x6163746e;
    t = u32(t);
    const done = seh(R, E, 0x00a42d90);
    try {
      saveReg(R, S, 'esi');
      const c = caller(R, S, regs(R, { esi: t }));
      m.w32(u32(S + 4), t);
      c.A(0x00995ed0, t, ACT, 0);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00add740);
      c.A(0x009852a0, u32(S + 8), what);
      m.w8(u32(E - 4), 1);
      c.A(LINK, t, ACT, u32(S + 8));
      m.w8(u32(E - 4), 0);
      c.A(UNLINK, u32(S + 8));
      return t;
    } finally { done(); }
  });

  // 00492510 (TEAM_BASE's third base, vf 2; a record, one more; ret 8): what
  // a click and a context click on the team do
  def(0x00492510, 2, 'u8', (R, t, to) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), tmp = u32(S + 0xc), TEAM = 0x7465616d, TYPE = 0x65767467;
    t = u32(t); to = u32(to);
    const done = seh(R, E, 0x00a4b3d0);
    try {
      save(R, u32(E - 0x50), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t });
      const c = caller(R, S, r);
      const st = v => m.w8(u32(E - 4), v);
      const team = m.u32(u32(t - 4));
      const put = (rec, key, now, back) => { st(now); c.A(LINK, rec, key, tmp); st(back); c.A(UNLINK, tmp); };
      const act = (rec, what, key, s0) => {
        c.A(0x00436b10, rec, what);
        if (s0 === 0) m.w32(u32(E - 4), 0);
        if (s0) r.esi = team;
        st(s0);
        c.A(0x00985240, tmp, team);
        put(rec, TEAM, s0 + 1, s0);
        c.A(0x009852a0, tmp, 0x7363726e);
        put(rec, TYPE, s0 + 2, s0);
        c.A(0x00983dd0, tmp, rec);
        r.edi = to;
        put(to, key, s0 + 3, s0);
      };
      act(u32(S + 0x34), 0x4c494e4b, 0x636c6b65, 0);
      act(u32(S + 0x18), 0x47455441, 0x636f6e78, 4);
      st(0);
      c.A(0x00986400, u32(S + 0x18));
      m.w32(u32(E - 4), NONE);
      return lo(c.A(0x00986400, u32(S + 0x34)), 1);
    } finally { done(); }
  });

  // ---- small ones ------------------------------------------------------------

  const DB = 0x00d54ec8;
  // 004064a0 / 004b9ca0 (thiscall on the database; a number; ret 4): the
  // object of a table (+0x18, +0x20), or 0
  for (const [addr, off] of [[0x004064a0, 0x18], [0x004b9ca0, 0x20]]) {
    def(addr, 1, 'u32', (R, t, id) => {
      const m = R.m, T = m.u32(u32(t + off));
      id = u32(id);
      if (id === NONE) return 0;
      if (i32(id) < m.i32(u32(T + 0x14))) return V(R, R.sp, null, u32(T + 0xc), 0x24, id);
      const l = m.u32(T);
      return i32(id) < m.i32(u32(l + 8)) ? V(R, R.sp, null, l, 0x24, id) : 0;
    });
  }
  // 004d4a90 (thiscall on the database; ret 4): 004d48e0 of the table +0x34
  def(0x004d4a90, 1, 'u32', (R, t, id) => (u32(id) === NONE ? 0 : C(R, R.sp, null, 0x004d48e0, R.m.u32(u32(t + 0x34)), id)));
  // 00621880 (vf 7 of a transfer rumour's news): its text, 0x198
  def(0x00621880, 0, 'u16', R => lo16(eaxIn(R), 0x198));
  // 004685b0 (thiscall on a stage; ret 4)
  def(0x004685b0, 1, 'u8', (R, t, v) => { R.m.w8(u32(t + 0xa), v); return lo(eaxIn(R), v); });

  // 00618f10 (thiscall on the match day manager; a day's record; ret 4): its
  // likes and dislikes (+0x4c): people and clubs put to one another's lists
  def(0x00618f10, 1, 'u32', (R, t, day) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    day = u32(day);
    m.w32(u32(E - 8), 0);
    saveReg(R, u32(E - 0xc), 'ebx');
    if (m.i16(u32(day + 0x54)) <= 0) return 0;
    save(R, u32(E - 0xc), 'ebp', 'esi', 'edi');
    const list = u32(day + 0x4c), CLUB_LINKS = 0x00d54f2c;
    const r = regs(R, { ebx: list });
    const c = caller(R, S, r);
    for (let i = 0; i < m.i16(u32(day + 0x54)); i++) {
      m.w32(u32(S + 0x10), i);
      one(c.X(list, 0x24, i));
    }
    m.w32(u32(S + 0x10), Math.max(0, m.i16(u32(day + 0x54))));
    return u32(m.i16(u32(day + 0x54)));

    function one(e) {
      r.esi = e;
      const kind = m.u8(u32(e + 4)), who = m.u8(u32(e + 0xc));
      if (kind < 1 || kind > 4) return;                     // untested
      const id = m.u32(u32(e + 0x10)), other = () => m.u32(u32(e + 8));
      const e6 = m.u8(u32(e + 6)), e7 = m.u8(u32(e + 7));
      const person = x => c.A(0x004d48e0, m.u32(PEOPLE), x);
      if (kind <= 2 && who === 1) {
        if (id === NONE) return;                            // untested
        const tm = r.ebp = c.A(0x0044de60, m.u32(CLUB_LINKS), id);
        if (tm === 0 || m.u32(u32(tm + 0x1c)) === 0 || other() === NONE) { h('8f7b'); return; }
        const p = r.edi = person(other());
        if (p === 0 || c.A(0x00722030, p) === 0) { h('8fac'); return; }
        h(kind === 1 ? '8fb4' : '90b0');
        c.A(kind === 1 ? 0x007535d0 : 0x00753760, m.u32(u32(tm + 0x1c)), p, e6, e7);
        return;
      }
      if (who !== 3 || id === NONE) { h('9253'); return; }
      const q = r.ebp = person(id);
      if (q === 0 || c.A(0x00722030, q) === 0) { h('8fff'); return; }
      if (kind <= 2) {
        const p = r.edi = c.A(0x004d4a90, DB, other());
        if (p === 0 || c.A(0x00722030, p) === 0) { h('9026'); return; }
        h(kind === 1 ? '902e' : '912a');
        c.X(q, kind === 1 ? 0x1bc : 0x1c0, p, e6, e7);
        return;
      }
      if (other() === NONE) return;                         // untested
      const tm = r.edi = c.A(0x0044de60, m.u32(CLUB_LINKS), other());
      if (tm === 0 || c.A(0x0074d2e0, tm) === 0) { h('91ab'); return; }
      h(kind === 3 ? '91b3' : '922c');
      m.w32(u32(S + 0x14), m.u32(q));
      c.X(q, kind === 3 ? 0x1b4 : 0x1b8, c.under([e6, e7], () => c.A(0x0074d2e0, tm)), e6, e7);
    }
  });

  // 005783a0 (thiscall on a message; an entry of the regeneration list, the
  // generator; ret 8): a retiring player's news filled in
  def(0x005783a0, 2, 'u32', (R, t, e, rng) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); e = u32(e);
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { esi: t, edi: e });
    const c = caller(R, S, r);
    m.w8(u32(t + 0x24), m.u8(u32(e + 0x18)));
    m.w8(u32(t + 0x25), c.A(RAND, rng, 5));
    r.edi = 0;
    const p = look(c, m, PEOPLE, m.u32(e));
    m.w32(u32(t + 0x20), p);
    m.w32(u32(t + 0x28), c.X(p, 0x90));
    m.w8(u32(t + 0x2c), c.X(p, 0x13c));
    m.w8(u32(t + 0x2d), c.X(p, 0x138));
    m.w8(u32(t + 0x2e), c.X(p, 0x9c));
    const s = () => c.A(0x007220f0, p);
    let w = 0;
    if (p !== 0 && s() !== 0 && c.X(s(), 0x80) !== 0) {
      h('8450');
      const who = s();
      w = m.u16(u32(c.A(0x0071e9d0, c.under([u32(S + 8)], () => c.X(who, 0x80)), u32(S + 8)) + 4));
    }
    m.w16(u32(t + 0x34), w);
    const v = c.X(p, 0x1cc, 0);
    m.w8(u32(t + 0x38), i32(v) > 0x5dc ? 1 : 0);
    return u32((v & ~0xff) | (i32(v) > 0x5dc ? 1 : 0));
  });
  // a part of the game kept in a static the first time (bit 1 of `flag`)
  function part(R, c, m, E, flag, at0, id) {
    if ((m.u8(flag) & 1) === 0) {                           // untested
      h('static');
      m.w32(flag, m.u32(flag) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(at0, c.A(PART, null, m.u8(id)));
      m.w32(u32(E - 4), NONE);
    }
    return m.u32(at0);
  }
  // 0065f7e0 (thiscall; an entry; ret 4): the news that a player retires
  def(0x0065f7e0, 1, 'u32', (R, t, e) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c);
    e = u32(e);
    const done = seh(R, E, 0x00a6a1f6);
    try {
      saveReg(R, S, 'esi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      part(R, c, m, E, 0x00d51ccc, 0x00d51cc8, 0x00d0d30e);
      const msg = u32(S + 4);
      c.A(0x0074b770, msg);
      m.w32(msg, 0x00bfa384);
      m.w32(u32(msg + 4), 0x00bfa378);
      m.w32(u32(S + 0x34), 0x00ab5410);
      m.w16(u32(S + 0x38), 0);
      m.w32(u32(S + 0x24), 0);
      r.esi = e;
      m.w32(u32(E - 4), 1);
      c.A(0x005783a0, msg, e, RNG);
      c.A(0x00732240, DB, m.u32(u32(e + 4)));
      r.esi = R.regs && R.regs.esi;
      c.esp = u32(S + 4);
      const p = look(c, m, PEOPLE, m.u32(e));
      if (p !== 0) c.A(0x0064ffd0, m.u32(0x00d51cc8), msg, p, 6, 0);
      return r.eax;
    } finally { done(); }
  });
  // 00664bf0 (thiscall on the regeneration manager; a date; ret 4): the
  // people of its list +0xc due by the date moved to the list +0x1c; news of
  // those due on it
  def(0x00664bf0, 1, 'u32', (R, t, date) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30);
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a6a458);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'edi');
      if (date === 0) return 0;                             // untested
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const r = regs(R, { ebx: t, ebp: date, edi: 0 });
      const c = caller(R, S, r);
      const list = u32(t + 0xc), A = u32(S + 0x14);
      wd(0x10, NONE); wd(0x34, NONE);
      wd(0x18, 0); m.w16(u32(S + 0x1c), 0); wd(0x14, 0x00bfcbd0); m.w16(u32(S + 0x20), 0);
      m.w32(u32(E - 4), 0);
      if (m.i16(u32(t + 0x14)) > 0) {
        saveReg(R, S, 'esi');
        for (let i = 0; i < m.i16(u32(t + 0x14)); i++) {
          r.edi = u32(i);
          const e = r.esi = c.X(list, 0x24, i);
          if (e === 0 || look(c, m, PEOPLE, m.u32(e)) === 0) { h('4d0c'); continue; }
          if (after(m, u32(e + 0x14), u32(date + 4))) break;
          if (m.u16(u32(e + 0x16)) === m.u16(u32(date + 6)) && m.u16(u32(e + 0x14)) === m.u16(u32(date + 4))) { h('4ce3'); c.A(0x0065f7e0, t, e); }
          if (m.i16(u32(S + 0x10)) < 0) wd(0x10, i);
          if (i16(i) > m.i16(u32(S + 0x34))) wd(0x34, i);
          c.A(0x006ddf90, A, e);
        }
        if (m.i16(u32(S + 0x1c)) > 0) {
          h('4d21');
          for (let i = 0; i < m.i16(u32(S + 0x1c)); i++) {
            r.esi = u32(i);
            const e = c.X(A, 0x24, i);
            if (e !== 0) c.X(u32(t + 0x1c), 4, e);
          }
          r.esi = u32(m.i16(u32(S + 0x1c)));
          c.X(list, 0x14, d(0x10), d(0x34), 0);
          if (m.u32(u32(t + 0x20)) !== 0 && m.i16(u32(t + 0x24)) >= 2) {
            h('4d78');
            c.A(QSORT, null, m.u32(u32(t + 0x20)), u32(m.i16(u32(t + 0x24))), 4, 0x0065fad0);
          }
        }
      }
      r.edi = 0;
      r.esi = R.regs && R.regs.esi;
      c.esp = u32(S + 4);
      if (d(0x18) !== 0) { c.A(FREE, null, d(0x18)); wd(0x18, 0); }
      m.w16(u32(S + 0x1c), 0);
      m.w16(u32(S + 0x20), 0);
      wd(0x14, 0x00bfca60);
      return 0;
    } finally { done(); }
  });

  // 0042cfb0 (thiscall on a note; another; ret 4): copied
  def(0x0042cfb0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    m.w32(t, m.u32(o));
    caller(R, u32(E - 8), regs(R, { esi: t, edi: o })).A(0x0097ab00, u32(t + 4), u32(o + 4));
    for (const k of [0x16, 0x14, 0x1e, 0x1c]) m.w16(u32(t + k), m.u16(u32(o + k)));
    for (const k of [0x20, 0x28, 0x24]) m.w32(u32(t + k), m.u32(u32(o + k)));
    for (const k of [0x2c, 0x2d, 0x2e]) m.w8(u32(t + k), m.u8(u32(o + k)));
    return 0;
  });
  // 005768a0 (thiscall on a message; whose, a note; ret 8)
  def(0x005768a0, 2, 'u32', (R, t, a, note) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(u32(t + 0x20), a);
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0042cfb0, u32(t + 0x24), note);
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x1c), 0xfd);
    m.w8(u32(t + 0x1d), 2);
    return 0;
  });
  // 00650700 (thiscall; a note; ret 4): the next day a repeated note is due
  def(0x00650700, 1, 'u32', (R, t, note) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), D = u32(S + 4);
    note = u32(note);
    const done = seh(R, E, 0x00a69668);
    try {
      saveReg(R, S, 'esi');
      const r = regs(R, { esi: note });
      const c = caller(R, S, r);
      m.w32(D, DATE_VT);
      m.w16(u32(S + 0xa), 0x76c);
      m.w16(u32(S + 8), 0);
      m.w32(u32(E - 4), 0);
      const kind = m.u32(u32(note + 0x28));
      // the date moved to `year` and the month in its slot, the day kept
      const move = (mon, year) => {
        const day = c.under([mon, year, 0], () => c.A(0x00976110, D));
        c.A(0x009773e0, D, day, mon, year, 0);
        m.w16(u32(note + 0x1e), m.u16(u32(S + 0xa)));
        m.w16(u32(note + 0x1c), m.u16(u32(S + 8)));
      };
      const months = { 0x6d6e7468: 1, 0x336d7468: 3, 0x366d7468: 6 }[kind];
      const own = () => { m.w16(u32(S + 0xa), m.u16(u32(note + 0x1e))); m.w16(u32(S + 8), m.u16(u32(note + 0x1c))); };
      if (months) {
        h('months' + months);
        own();
        let mon = i8(c.A(0x00976160, D) + months), year = m.u32(u32(S + 0xa));
        if (mon > 0xb) { h('078a'); mon -= 0xb; year = u32(year + 1); }
        m.w8(u32(E + 4), mon);
        move(m.u32(u32(E + 4)), year);
      } else if (kind === 0x79656172) {
        h('0869');                                          // untested
        move(c.under([0x76d, 0], () => c.A(0x00976160, D)), 0x76d);
      } else if (kind === 0x7765656b) {
        h('08a1');
        own();
        const x = c.A(0x009761a0, D, 7);
        m.w16(u32(S + 0xa), m.u16(u32(x + 6)));
        m.w16(u32(note + 0x1e), m.u16(u32(x + 6)));
        m.w16(u32(note + 0x1c), m.u16(u32(x + 4)));
      } else { h('08d7'); return r.eax; }                   // untested
      m.w8(u32(note + 0x2c), 1);
      return r.eax;
    } finally { done(); }
  });
  // 00650b30 (NOTES_MANAGER vf 3): the notes due today sent as messages
  def(0x00650b30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x8c);
    t = u32(t);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const done = seh(R, E, 0x00a696e0);
    try {
      save(R, u32(E - 0x7c), 'ebx', 'edi');
      const r = regs(R, { ebx: 0, edi: t });
      const c = caller(R, u32(S + 8), r);
      wd(0x1c, t);
      wd(0x24, DATE_VT);
      m.w16(u32(S + 0x28), m.u16(TODAY));
      m.w16(u32(S + 0x2a), m.u16(u32(TODAY + 2)));
      m.w32(u32(E - 4), 0);
      if (after(m, u32(t + 0x1c), TODAY)) { h('0d5a'); return 0; }
      const next = c.A(0x009761a0, u32(S + 0x24), 1);
      m.w16(u32(t + 0x1e), m.u16(u32(next + 6)));
      m.w16(u32(t + 0x1c), m.u16(u32(next + 4)));
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      wd(0x20, news);
      let i = u32(m.u16(u32(t + 0x10)) - 1);
      wd(0x14, i);
      if (i16(i) < 0) return 0;
      save(R, u32(S + 8), 'ebp', 'esi');
      c.esp = S;
      for (; i16(i) >= 0; i = u32(i - 1), wd(0x14, i)) {
        r.edi = t;
        const a = r.ebp = m.u32(c.X(u32(t + 8), 0x20, i));
        let j = u32(m.u16(u32(a + 8)) - 1);
        wd(0x18, j);
        for (; i16(j) >= 0; j = u32(j - 1), wd(0x18, j)) {
          r.esi = j;
          const b = r.edi = m.u32(c.X(a, 0x20, j));
          let k = u32(m.u16(u32(b + 8)) - 1);
          wd(0x10, k);
          for (; i16(k) >= 0; k = u32(k - 1), wd(0x10, k)) send(a, b, r.esi = m.u32(c.X(b, 0x20, k)));
        }
      }
      return 0;

      function send(a, b, note) {
        if (m.u8(u32(note + 0x2e)) === 0 || after(m, u32(note + 0x1c), u32(S + 0x28))) { h('0d1e'); return; }
        const msg = u32(S + 0x2c), st = v => m.w8(u32(E - 4), v);
        const vts = () => { m.w32(msg, 0x00bfae54); m.w32(u32(msg + 4), 0x00bfae48); };
        c.A(0x0074b770, msg);
        st(1);
        vts();
        c.A(0x0042d110, u32(S + 0x50));
        st(2);
        c.A(0x005768a0, msg, m.u32(u32(b + 0x10)), note);
        c.A(0x0064f8d0, news, msg, c.A(0x00722090, m.u32(u32(a + 0x10))), 0xa, 0);
        if (m.u32(u32(note + 0x28)) !== 0x6f6e6365) { h('0cc6'); c.A(0x00650700, t, note); }
        else { h('0cd2'); m.w8(u32(note + 0x2e), 0); }
        vts();
        r.esi = DATE_VT;
        st(3);
        wd(0x68, DATE_VT);
        wd(0x60, DATE_VT);
        c.A(0x0097acb0, u32(S + 0x54));
        st(0);
        wd(0x38, DATE_VT);
        wd(0x30, 0x00ab5e84);
        wd(0x2c, 0x00ab534c);
      }
    } finally { done(); }
  });

  // 0064a300 (thiscall): a record's message made
  def(0x0064a300, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    const D = (o, v) => m.w32(u32(t + o), v), W = (o, v) => m.w16(u32(t + o), v);
    D(0, 0x00bfab3c); D(4, 0x00bfab30);
    D(0x30, DATE_VT); W(0x34, 0); W(0x36, 0x76c);
    W(0x3c, 0); D(0x38, DATE_VT); W(0x3e, 0x76c);
    D(0x2c, NONE);
    D(0x40, 0x00af2e54); W(0x48, 0); D(0x44, DATE_VT); W(0x4a, 0x76c);
    D(0x5c, 0); D(0x60, 0); D(0x64, 0); D(0x50, 0x00ae0f88); D(0x54, 0x00ae0f78); D(0x58, NONE);
    D(0x70, 0); D(0x6c, 0); D(0x4c, NONE);
    return t;
  });
  // 0054e8c0 (thiscall; another; ret 4): a number and two dates copied
  def(0x0054e8c0, 1, 'u32', (R, t, o) => {
    const m = R.m;
    m.w32(u32(t), m.u32(u32(o)));
    for (const k of [0xa, 8, 0x12, 0x10]) m.w16(u32(t + k), m.u16(u32(o + k)));
    return u32(t);
  });
  // 0057a8d0 (thiscall on that message; a club, a kind 1 to 32; ret 8): the
  // club's record of that kind (+0x4c of the club) copied into it. What each
  // kind takes: k the figure (+0x7c), x a second one (+0x80), p a person
  // (+0x28), s a text (+0x40), d a number and dates (+0x2c), g a club (+0x88)
  const i8a = (m, a) => u32(m.i8(a)), i16a = (m, a) => u32(m.i16(a)), i32a = (m, a) => m.u32(a);
  const RECORDS = [null,
    { k: [i8a, 0], n: 4 }, { k: [i8a, 0xc], n: 4 },
    { k: [i32a, 0x18], s: 0x1c }, { k: [i32a, 0x58], s: 0x5c }, { k: [i32a, 0x98], s: 0x9c }, { k: [i32a, 0xd8], x: [i16a, 0xdc] },
    { s: 0xe0 }, { s: 0x11c }, { s: 0x158 }, { s: 0x194 }, { s: 0x1d0 },
    { d: 0x20c }, { d: 0x220 }, { d: 0x234 }, { d: 0x248 },
    { k: [i8a, 0x25c], p: 0x260 }, { k: [i8a, 0x268], p: 0x26c }, { k: [i8a, 0x274], p: 0x278, s: 0x27c }, { k: [i8a, 0x2b8], p: 0x2bc },
    { f: 0x2c4, p: 0x2c8, x: [i8a, 0x2cc] }, { k: [i8a, 0x2d0], p: 0x2d4 }, { k: [i8a, 0x2dc], x: [i8a, 0x2dd], p: 0x2e0 },
    { k: [i16a, 0x2e8], p: 0x2ec }, { k: [i16a, 0x2f0], p: 0x2f4 }, { p: 0x300, s: 0x304, age: true }, { p: 0x348, s: 0x34c, age: true },
    { k: [i16a, 0x388], p: 0x38c }, { k: [i32a, 0x390], p: 0x394, g: 0x398, x: [i8a, 0x3a4] }, { k: [i32a, 0x3a8], p: 0x3ac, g: 0x3b0, x: [i8a, 0x3bc] },
    { k: [i32a, 0x3c0] }, { k: [i32a, 0x3c8] }, { p: 0x3d0, none: true }];
  def(0x0057a8d0, 2, 'u8', (R, t, club, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'ebx', 'esi', 'edi');
    const rec = m.u32(u32(club + 0x4c));
    const r = regs(R, { ebx: 0, esi: t, edi: rec });
    const c = caller(R, u32(E - 0xc), r);
    const put = (o, v) => m.w32(u32(t + o), v);
    put(0x24, m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
    m.w8(u32(t + 0x20), kind);
    put(0x28, 0); put(0x8c, 0); put(0x88, 0);
    const k = RECORDS[i8(kind)];
    if (!k) return no(0x0057ad72);
    h('kind' + i8(kind));
    if (k.k) put(0x7c, k.k[0](m, u32(rec + k.k[1])));
    if (k.f !== undefined) put(0x7c, u32(withRegs(R, r, () => ftolAt(R, c.esp, 0x0057ab47, f32(m, rec + k.f) * f32(m, 0x00ae521c)))));
    if (k.n !== undefined) put(0x8c, c.A(0x004064a0, DB, m.u32(u32(rec + k.n))));
    if (k.p !== undefined) {
      const id = m.u32(u32(rec + k.p));
      if (k.none) r.edi = id;
      if (k.none && id === NONE) put(0x28, 0);
      else {
        put(0x28, c.A(0x004047b0, DB, id));
        if (k.none && m.u32(u32(t + 0x28)) === 0) return no(0x0057ad50);
      }
    }
    if (k.g !== undefined) put(0x88, c.A(0x004027f0, c.A(0x00404730, m.u32(CLUBS), m.u32(u32(rec + k.g)))));
    if (k.x) put(0x80, k.x[0](m, u32(rec + k.x[1])));
    if (k.s !== undefined) { r.edi = u32(rec + k.s); c.A(0x004c4830, u32(t + 0x40), r.edi); }
    if (k.d !== undefined) { r.edi = u32(rec + k.d); c.A(0x0054e8c0, u32(t + 0x2c), r.edi); }
    if (k.age) put(0x7c, u32(i8(c.X(m.u32(u32(t + 0x28)), 0x28, 0))));
    return lo(r.eax, 1);
  });
  // 006a9f20 (thiscall on the manager of the clubs' records): the records
  // broken since the last time told, and the list emptied
  def(0x006a9f20, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xb8), list = u32(t + 8);
    t = u32(t);
    const done = seh(R, E, 0x00a6bca9);
    try {
      save(R, u32(E - 0xa8), 'ebx', 'esi');
      const r = regs(R, { ebx: t });
      const c = caller(R, u32(S + 8), r);
      const wd = (o, v) => m.w32(u32(S + o), v);
      wd(0x14, t);
      part(R, c, m, E, 0x00d53818, 0x00d53814, 0x00d0d30e);
      wd(0x10, 0);
      if (m.i16(u32(t + 0x10)) > 0) {
        save(R, u32(S + 8), 'ebp', 'edi');
        c.esp = S;
        r.ebx = list; r.ebp = 0x00ab534c; r.edi = DATE_VT;
        let i = 0;
        do {
          const e = c.X(list, 0x24, i), msg = u32(S + 0x1c);
          m.w8(u32(S + 0x18), m.u8(u32(e + 4)));
          const team = r.esi = c.A(0x00732240, DB, m.u32(e));
          if (c.a(0x00649430, m.u32(0x00d53814), team) !== 0 || m.u8(u32(team + 0x24)) === 1) {
            h('9fd8');
            c.A(0x0064a300, msg);
            m.w32(u32(E - 4), 1);
            c.A(0x0057a8d0, msg, m.u32(u32(team + 0x1c)), m.u32(u32(S + 0x18)));
            c.A(0x0064fd50, m.u32(0x00d53814), msg, team, 0);
            m.w32(u32(E - 4), NONE);
            for (const o of [0x70, 0x5c, 0x1c]) wd(o, 0x00ab534c);
            for (const o of [0x60, 0x54, 0x4c, 0x28]) wd(o, DATE_VT);
            wd(0x20, 0x00ab5e84);
          }
          wd(0x10, ++i);
        } while (i < m.i16(u32(t + 0x10)));
        r.ebx = t;
        r.ebp = R.regs && R.regs.ebp;
        r.edi = R.regs && R.regs.edi;
        c.esp = u32(S + 8);
      }
      return lo(c.X(list, 0x18, 1, 1), 1);
    } finally { done(); }
  });

  // 0074d810 from 0074d860 on (game-day-wg.js calls it): the kinds of side
  // cut off the end of the name in out, each for its own short form
  function shortForms(R, out) {
    const m = R.m, E = R.sp, S = u32(E - 0x30);
    out = u32(out);
    save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: out, edi: NONE });
    const c = caller(R, S, r);
    const st = v => m.w32(u32(E - 4), v);
    const len = () => m.u16(u32(m.u32(u32(out + 4)) + 4));
    // text, its length, its short form, whether it is looked for at the end only
    [[0x00c11818, 5, 0x00c1180c], [0x00c11800, 0xa, 0x00c1180c], [0x00c117f4, 0xb, 0x00c117e4], [0x00c117d8, 8, 0x00c1180c],
      [0x00c117d4, 2, 0x00c117d0, true], [0x00c117c8, 5, 0x00c117bc], [0x00c117b0, 0xa, 0x00c1180c], [0x00c117a4, 8, 0x00c1180c],
      [0x00c117a0, 2, 0x00c1179c, true]].forEach(([text, n, short, end], i) => {
      const tmp = u32(S + 0xc), tmp2 = i === 8 ? u32(S + 0x18) : tmp;
      const drop = x => { st(NONE); c.A(0x0097acb0, x); };
      c.A(0x0097cd70, tmp, text);
      st(3 * i);
      let at0 = r.ebx = c.A(0x0097c380, out, tmp, end ? u32(len() - 2) : 0, 1);
      drop(tmp);
      if (i32(at0) <= -1 || i32(at0) !== len() - n) return;
      h('side' + i);
      if (!end) at0 = r.ebx = u32(at0 - 1);
      const cut = c.A(0x0097d810, out, tmp, at0);
      st(3 * i + 1);
      c.A(0x0097ab00, out, cut);
      drop(tmp);
      const x = c.A(0x0097cd70, tmp2, short);
      st(3 * i + 2);
      c.A(0x0097bb70, out, x !== 0 ? u32(x + 4) : 0);
      drop(tmp2);
    });
    return r.eax;
  }

  // 0080e540 (thiscall on a list of draws; none): today's and the ones two
  // days off: each side's squad named
  def(0x0080e540, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(S + 0x14), t);
    let i = m.u16(u32(t + 0x1c)) - 1 & 0xffff;
    m.w32(u32(S + 0x18), i);
    if (i16(i) <= -1) return 0;
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    const r = regs(R, {});
    const c = caller(R, S, r);
    const list = u32(t + 0x14);
    const same = a => m.u16(u32(a + 6)) === m.u16(u32(TODAY + 2)) && m.u16(u32(a + 4)) === m.u16(TODAY);
    for (; i16(i) > -1; i = u32(i - 1), m.w32(u32(S + 0x18), i)) {
      r.ebp = i;
      const e = r.esi = c.X(list, 0x24, i);
      if (same(u32(e + 4))) { h('e590'); m.w8(u32(S + 0x10), 0); }
      else if (same(c.A(0x009761a0, u32(e + 4), 2))) { h('e5c0'); m.w8(u32(S + 0x10), 1); }
      else continue;
      if (c.x(m.u32(e), 0x1c, 1) === 0) { h('e5ce'); continue; }
      const g = r.esi = m.u32(e);
      const x = r.ebx = c.X(g, 0x114);
      if (x === 0) { h('e5e4'); continue; }
      for (let j = 0; j < m.i16(u32(x + 0x20)); j++) {
        r.edi = u32(j);
        r.ebp = u32(x + 0x18);
        const q = m.u32(c.X(u32(x + 0x18), 0x24, j));
        if (q === 0 || m.u8(u32(q + 0x24)) !== 1) continue;
        c.A(0x0080dcf0, t, q, 0, g, m.u32(u32(S + 0x10)));
      }
      r.edi = u32(Math.max(0, m.i16(u32(x + 0x20))));
      r.ebp = i;
      if (m.u8(u32(S + 0x10)) === 0) continue;
      c.A(0x0062b480, c.A(PART, null, m.u8(0x00d0d315)), 0, g);
      c.X(list, 0x10, i, 1, 1);
    }
    return r.eax;
  });

  // ---- injuries: the news and the managers' files ----------------------------

  // qsort's comparators for a list of pointers by the date at +off (none last)
  for (const [addr, off] of [[0x00608570, 8], [0x006085f0, 0x10]]) {
    def(addr, 2, 'u32', (R, _, pa, pb) => {
      const m = R.m;
      if (u32(pa) === 0) return u32(pb) === 0 ? 0 : NONE;     // untested
      if (u32(pb) === 0) return 1;                            // untested
      const a = m.u32(u32(pa)), b = m.u32(u32(pb));
      saveReg(R, u32(R.sp - 4), 'esi');
      if (after(m, u32(b + off), u32(a + off))) return NONE;
      if (after(m, u32(a + off), u32(b + off))) return 1;
      return 0;
    });
  }

  // a date (76c is the year of an empty one)
  const noDate = (m, a) => { m.w32(a, DATE_VT); m.w16(u32(a + 6), 0x76c); m.w16(u32(a + 4), 0); };

  // 0055d220 (thiscall; the injury copied; ret 4) -> this
  def(0x0055d220, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: x }));
    m.w8(t, m.u8(x));
    m.w32(u32(t + 4), m.u32(u32(x + 4)));
    c.A(0x004c4830, u32(t + 8), u32(x + 8));
    for (const o of [0x4a, 0x48, 0x4c, 0x4e]) m.w16(u32(t + o), m.u16(u32(x + o)));
    m.w8(u32(t + 0x50), m.u8(u32(x + 0x50)));
    m.w8(u32(t + 0x51), m.u8(u32(x + 0x51)));
    return t;
  });

  // 0055db10 (thiscall on a news message; the person, the injury; ret 8)
  def(0x0055db10, 2, 'u32', (R, t, who, x) => {
    R.m.w32(u32(t + 0x20), who);
    return caller(R, R.sp, regs(R, {})).A(0x0055d220, u32(t + 0x24), x);
  });

  // 00772030 (thiscall on an injury; none): taken down
  def(0x00772030, 0, 'none', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x44), DATE_VT);
    m.w32(u32(t + 0x1c), 0x00ab534c);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 8), 0x00ab534c);
  });

  // the news messages about injuries taken down (thiscall; none)
  for (const [addr, eh, sub, at0, first] of [[0x00607f80, 0x00a67018, 0x00772030, 0x24, true], [0x004b33e0, 0x00a4e6c8, 0x0042df30, 0x20, false]]) {
    def(addr, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, S = u32(E - 0x14);
      t = u32(t);
      const done = seh(R, E, eh);
      saveReg(R, S, 'esi');
      m.w32(u32(S + 4), t);
      if (first) { m.w32(t, 0x00bf3194); m.w32(u32(t + 4), 0x00bf3188); }
      m.w32(u32(E - 4), 0);
      caller(R, S, regs(R, { esi: t })).A(sub, u32(t + at0));
      m.w32(u32(t + 4), 0x00ab5e90);
      m.w32(u32(t + 0xc), DATE_VT);
      m.w32(u32(t + 4), 0x00ab5e84);
      m.w32(t, 0x00ab534c);
      done();
    });
  }

  // 00609300 (thiscall; none): an empty injury -> it
  def(0x00609300, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 8), 0x00af2e54);
    noDate(m, u32(t + 0xc));
    m.w32(u32(t + 0x18), 0x00ae0f88);
    m.w32(u32(t + 0x1c), 0x00ae0f78);
    for (const o of [0x24, 0x28, 0x2c, 0x38, 0x34, 4]) m.w32(u32(t + o), 0);
    m.w32(u32(t + 0x20), NONE);
    m.w32(u32(t + 0x14), NONE);
    noDate(m, u32(t + 0x44));
    m.w8(t, 0xff);
    return t;
  });

  // 004c47d0 (thiscall; none): an empty line of an injury record -> it
  def(0x004c47d0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00af2e74);
    noDate(m, u32(t + 0xc));
    m.w32(u32(t + 4), NONE);
    m.w8(u32(t + 8), 0);
    m.w16(u32(t + 0x14), 0);
    return t;
  });
  // that line taken down, and written to a file (ret 4: the file) -> 1 when
  // everything was written
  def(0x006092e0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), DATE_VT);
    m.w32(t, 0x00ab534c);
    return DATE_VT;
  });
  def(0x007f8680, 0, 'none', (R, t) => {
    R.m.w32(u32(t + 0xc), DATE_VT);
    R.m.w32(u32(t), 0x00ab534c);
  });
  for (const [addr, sub] of [[0x006092c0, 0x006092e0], [0x0066e6a0, 0x007f8680]]) {
    def(addr, 1, 'u32', (R, t, fl) => {
      const E = R.sp;
      t = u32(t);
      saveReg(R, u32(E - 4), 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: t }));
      c.A(sub, t);
      if (fl & 1) c.A(0x009740b0, null, t);
      return t;
    });
  }
  def(0x00785170, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    if (c.a(0x00974440, f, m.u32(u32(t + 4))) === 0) return 0;      // untested
    if (c.a(0x00974400, f, m.u8(u32(t + 8))) === 0) return 0;       // untested
    if (c.x(u32(t + 0xc), 0xc, f) === 0) return 0;                  // untested
    return c.a(0x00974410, f, m.u16(u32(t + 0x14))) === 0 ? 0 : 1;
  });
  // 007976e0 (thiscall on a list; the address of an entry; ret 4): it goes
  def(0x007976e0, 1, 'none', (R, t, q) => {
    const E = R.sp, x = R.m.u32(u32(q));
    saveReg(R, u32(E - 4), 'esi');
    if (x === 0) return;                                            // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: x }));
    c.A(0x00772030, x);
    c.A(0x009740b0, null, x);
  });

  // 007690b0 (thiscall on one of the staff; the number of an injury; ret 4):
  // that one out of his list (00797350), al 1 when it was there
  def(0x007690b0, 1, 'u8', (R, t, k) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (c.x(t, 0x20) === 0) return r8(c, 0);
    return c.A(0x00797350, R.m.u32(u32(t + 0x2c)), k);
  });
  const r8 = (c, v) => lo(c.r.eax, v);
  def(0x00797350, 1, 'u8', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp');
    const n = () => m.i8(u32(t + 0xc)), list = u32(t + 4);
    let b = i8(k);
    if (b < 0 || b >= n()) return lo(eaxIn(R), 0);                  // untested
    saveReg(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebx: u32(k), ebp: t, esi: list });
    const c = caller(R, u32(E - 0xc), r);
    c.X(list, 0x10, k, 1, 1);
    m.w8(u32(E + 4), b);
    if (b < n()) {
      saveReg(R, u32(E - 0x10), 'edi');
      c.esp = u32(E - 0x10);
      do {
        if (b >= 0 && b < n()) {
          const id = r.edi = m.u32(u32(E + 4));
          if (c.X(list, 0x24, id) !== 0) m.w8(b < n() ? c.X(list, 0x24, id) : 0, b);
        }
        r.ebx = lo(r.ebx, ++b);
        b = i8(b);
        m.w8(u32(E + 4), b);
      } while (b < n());
    }
    return lo(r.eax, 1);
  });

  // 006c96e0 (thiscall on a list of numbers; the address of a number, two
  // flags; ret 0xc): every entry of that number out of it
  def(0x006c96e0, 3, 'none', (R, t, q, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    let i = m.i32(u32(t + 8)) - 1;
    if (i <= -1) return;
    save(R, u32(E - 8), 'ebx', 'ebp');
    const r = regs(R, { edi: t, ebx: u32(a), ebp: u32(b) });
    const c = caller(R, u32(E - 0x10), r);
    for (; i > -1; i--) {
      r.esi = u32(i);
      if (m.u32(u32(m.u32(u32(t + 4)) + 4 * i)) === m.u32(u32(q))) c.X(t, 0x10, i, a, b);
    }
  });

  // 0060e920 (thiscall on the manager of the record files; the file; ret 4):
  // the file put at the block a new record gets. The first time the free
  // blocks (a chain in the file) are read into the list +0x98.
  for (const [addr, handler] of [[0x0060e920, 0x00a67458], [0x007df460, 0x00a7bc08], [0x006b11b0, 0x00a6c038], [0x005d3ca0, 0x00a61a08]]) {
    def(addr, 1, 'none', (R, t, f) => {
      const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x38);
      t = u32(t); f = u32(f);
      saveReg(R, u32(E - 4), 'ebp');
      const done = seh(R, A, handler);
      save(R, u32(A - 0x2c), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), ebx: f, esi: t, edi: NONE });
      const c = caller(R, S, r);
      const own = u32(S + 0x1c), list = u32(t + 0x98);
      m.w32(u32(S + 0x10), t);
      m.w32(own, 0x00becc2c); m.w32(u32(S + 0x20), NONE); m.w32(u32(S + 0x24), NONE);
      m.w32(u32(A - 4), 0);
      if (m.u8(u32(t + 0xa8)) === 0) {
        m.w32(u32(S + 0xc), 0);
        c.X(f, 8, 0);
        while (c.x(own, 8, f) !== 0) {
          if (m.i32(u32(S + 0x24)) === -1) {
            r.edi = list;
            m.w32(u32(S + 0x14), 0x00ae2b30);
            m.w32(u32(S + 0x18), u32(S + 0xc));
            let there = false;
            if (m.u32(u32(list + 4)) !== 0) {
              const n = m.i32(u32(list + 8)) - 1;
              r.ebx = u32(n); r.esi = 0;
              for (let i = 0; i <= n && !there; ) {
                if (c.x(u32(S + 0x14), 0, u32(m.u32(u32(list + 4)) + 4 * i)) !== 0) there = true;
                else r.esi = u32(++i);
              }
              r.ebx = f;
            }
            if (!there) c.X(list, 4, m.u32(u32(S + 0xc)));
          }
          m.w32(u32(S + 0xc), c.X(f, 0xc));
          r.esi = t; r.edi = NONE;
        }
        m.w8(u32(t + 0xa8), 1);
        r.esi = t;
      }
      if (m.u32(u32(t + 0xa0)) !== 0) {
        h('60ea48');
        r.edi = m.u32(f); r.esi = list;
        c.X(f, 8, c.X(list, 0x24, 0));
        c.X(list, 0x10, 0, 1, 0);
      } else {
        r.esi = m.u32(f);
        c.X(f, 8, c.A(0x00974760, f));
      }
      done();
    });
  }

  // 0060fe50 (thiscall on that manager; the number of a person's first
  // block, the thing to write, a place {vt, first, last} or 0; ret 0xc): it
  // goes at the end of his chain in the data file; 007dff10: the same code
  // on the match statistics manager
  // (006b2ef0: on the clubs' records; 007d2c90: on the past seasons: what it
  // writes is at +0xc of the thing, the place in edi)
  for (const [addr, handler, blank, at4, held] of [[0x0060fe50, 0x00a67581, 0x0060e920, 0, 'ebp'], [0x007dff10, 0x00a7bdb1, 0x007df460, 0, 'ebp'],
    [0x006b2ef0, 0x00a6c191, 0x006b11b0, 0, 'ebp'], [0x007d2c90, 0x00a7afa1, 0x007d1d70, 0xc, 'edi'],
    // (on the prizes' winners, 005d4250)
    [0x005d4250, 0x00a61ac1, 0x005d3ca0, 0, 'ebp']]) {
    def(addr, 3, 'none', (R, t, own, x, place) => {
      const m = R.m, E = R.sp, S = u32(E - 0x8ac);
      t = u32(t); own = u32(own); x = u32(x); place = u32(place);
      const done = seh(R, E, handler);
      save(R, u32(E - 0x89c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, ebx: 0, [held === 'ebp' ? 'edi' : 'ebp']: NONE });
      const c = caller(R, S, r);
      const idx = u32(S + 0x464), dat = u32(S + 0x28), rec = u32(S + 0x10), state = u32(E - 4);
      const d = o => m.i32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      c.A(0x00401110, idx);
      m.w32(state, 0);
      c.A(0x00401110, dat);
      wd(0x10, 0x00becc2c); wd(0x14, NONE); wd(0x18, NONE);
      m.w8(state, 2);
      wd(0x1c, NONE);
      r[held] = place;
      const open = (f, name) => {
        // the file's type goes by value (at V, four words), the port takes V
        const V = u32(S - 0x1c), day = u32(t + 0x88);
        m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 5);
        m.w32(V, 0x00ab60ac);
        m.w32(u32(V + 4), m.u32(day)); m.w32(u32(V + 8), m.u32(u32(day + 4)));
        m.w16(u32(V + 0xc), m.u16(u32(day + 8)));
        wd(0x20, V);
        m.w32(u32(S - 0x20), u32(t + name)); m.w32(u32(S - 0x24), t);
        const sp = R.sp;
        R.sp = u32(S - 0x28);
        try { return ((r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, f, t, u32(t + name), V, 5, 1, 0)))) & 0xff) !== 0; } finally { R.sp = sp; }
      };
      const seek = (f, at0) => c.a(0x00975440, f, at0) !== 0;
      const tell = f => c.A(0x00975490, f);
      const size = f => c.A(0x00974760, f);
      const put = v => c.a(0x00974440, dat, v) !== 0;
      const write = () => c.x(x === 0 ? 0 : u32(x + at4), 4, dat) !== 0;

      if (body()) c.A(0x00975390, idx);
      m.w8(state, 0);
      m.w32(rec, 0x00ab534c);
      c.A(0x00401170, dat);
      m.w32(state, NONE);
      c.A(0x00401170, idx);
      done();

      // is the index file still to be closed
      function body() {
        if (place === 0) {
          r[held] = rec;
          if (!open(idx, 0xc)) return no(addr + 0xb9);
          if (m.i32(own) === -1) {
            h('60ff1c');
            c.A(blank, t, idx);
            m.w32(own, div(tell(idx), 8));
            wd(0x14, NONE); wd(0x18, NONE);
            if (c.x(rec, 4, idx) === 0) return false;                 // untested
          } else {
            h('60ff6b');
            if (!seek(idx, u32(m.u32(own) << 3))) return false;       // untested
            if (c.x(rec, 8, idx) === 0) return false;                 // untested
            if (d(0x18) === -1) {                                     // untested
              wd(0x24, u32(m.u32(own) << 3));
              c.A(0x006c96e0, u32(t + 0x98), u32(S + 0x24), 1, 1);
            }
          }
          if (!seek(idx, u32(tell(idx) - 8))) return false;           // untested
        }
        const p = r[held];
        const first = () => m.i32(u32(p + 4)), last = () => m.i32(u32(p + 8));
        if (!open(dat, 0x48)) return no(addr + 0x454);
        if (first() === -1 && last() === -1) {
          h('610047');
          if (!seek(dat, size(dat))) return false;                    // untested
          const a = tell(dat);
          m.w32(u32(p + 8), a);
          m.w32(u32(p + 4), a);
          if (!write()) return false;                                 // untested
          tell(dat);
          if (!put(NONE)) return false;                               // untested
        } else if (first() !== -1 && last() === -1) {                 // untested
          if (!seek(dat, first()) || !write()) return false;
          m.w32(u32(p + 8), first());
        } else if (!append()) return false;
        c.A(0x00975390, dat);
        if (place !== 0) return false;                                // untested
        return c.x(rec, 4, idx) !== 0;

        // after his last block, or, when that is not in the file, a new chain
        function append() {
          const a = last();
          let inside = a > -1;
          if (inside) {
            wd(0x20, a);
            const n = i32(size(dat));
            inside = d(0x20) < n && d(0x20) >= first();
          }
          if (!inside) {                                              // untested
            if (!seek(dat, size(dat))) return false;
            const b = tell(dat);
            m.w32(u32(p + 8), b);
            m.w32(u32(p + 4), b);
            if (!write()) return false;
            tell(dat);
            return put(NONE);
          }
          if (!seek(dat, a)) return false;                            // untested
          if (!seek(dat, u32(tell(dat) + m.u32(u32(t + 0x94))))) return false;   // untested
          if (c.a(0x00974210, dat, u32(S + 0x1c)) === 0) return false;           // untested
          if (d(0x1c) !== -1) {                                       // untested
            if (!seek(dat, d(0x1c)) || !write()) return false;
            m.w32(u32(p + 8), d(0x1c));
            return true;
          }
          h('6101a0');
          if (!seek(dat, size(dat))) return false;                    // untested
          wd(0x1c, tell(dat));
          if (!write()) return false;                                 // untested
          if (!put(NONE)) return false;                               // untested
          if (!seek(dat, u32(m.u32(u32(t + 0x94)) + last()))) return false;      // untested
          if (!put(d(0x1c))) return false;                            // untested
          m.w32(u32(p + 8), d(0x1c));
          return true;
        }
      }
    });
  }

  // ---- injuries: who gets one ------------------------------------------------

  // injured: the injury (of 00d54ee8) the record +0x10 stands for, or 0; the
  // byte +0x14
  const kindOf = (R, id) => {
    const m = R.m, L = m.u32(INJURIES);
    if (i32(id) < 0 || i32(id) === -1) return 0;
    const l = i32(id) < m.i32(u32(L + 0x14)) ? u32(L + 0xc) : m.u32(L);
    if (l !== u32(L + 0xc) && i32(id) >= m.i32(u32(l + 8))) return 0;       // untested
    return u32(caller(R, R.sp, regs(R, {})).X(l, 0x24, id));
  };
  def(0x007854e0, 0, 'u32', (R, t) => kindOf(R, R.m.u32(u32(t + 0x10))));
  def(0x00785280, 0, 'u8', (R, t) => lo(eaxIn(R), R.m.u8(u32(t + 0x14))));
  def(0x00785260, 0, 'u8', (R, t) => (R.m.i32(u32(t + 0x10)) >= 0 ? 1 : 0));
  // 00769180 (thiscall on one of the staff; none): is there one in his record
  def(0x00769180, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const rec = m.u32(u32(t + 0x2c));
    if (rec === 0 || c.A(0x00796f10, rec) === 0) return lo(rec, 0);         // untested
    const x = c.A(0x00796f10, m.u32(u32(t + 0x2c)));
    m.w32(u32(E - 8), 0x0076919b);                                         // (left there)
    c.esp = u32(E + 4);                                                     // a jump
    return c.A(0x00785260, x);
  });

  // 006b80b0 (thiscall on the trainers' manager; one of the staff; ret 4):
  // may he be hurt today: al 0 when he rests
  def(0x006b80b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x78);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a6c6a0);
    try {
      save(R, u32(E - 0x68), 'ebp', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, u32(E - 0x70), r);
      const wd = (o, v) => m.w32(u32(S + o), v), state = u32(E - 4);
      const own = u32(S + 0x40), team = u32(S + 0x13);
      wd(0x20, t);
      m.w8(team, 1);
      c.A(0x0071be60, own);
      let plan = r.ebp = own;
      m.w32(state, 0);
      wd(0x14, own);
      if (s === 0) return lo(r.eax, 0);                                     // untested
      save(R, u32(E - 0x70), 'ebx');
      c.esp = u32(E - 0x74);
      const club = r.ebx = c.X(vb(m, s, 4), 0x90);
      if (club === 0) return 0;                                             // untested
      save(R, u32(E - 0x74), 'esi');
      c.esp = S;
      const boss = () => c.A(0x00722090, vb(m, c.A(0x0074f5b0, club, 1), 4));
      if (c.a(0x0074ecf0, club, 0) !== 0 && boss() !== 0) {
        h('6b816c');
        let who = boss();
        if (who !== 0) who = vb(m, who, 4);
        c.A(0x0071b6d0, u32(S + 0x34), who);
        const list = r.edi = u32(t + 0x2c);
        if (m.u32(u32(t + 0x30)) !== 0) {
          r.ebp = u32(m.i16(u32(list + 8)) - 1);
          const i = find(c, m, list, u32(S + 0x34), S);
          if (i >= 0) {
            r.esi = u32(i);
            const x = c.X(list, 0x24, i);
            if (x !== 0) wd(0x14, u32(x + 0x2c));
          }
          plan = r.ebp = m.u32(u32(S + 0x14));
        }
      }
      if (m.u8(u32(plan + 6)) !== 0) {                                      // untested
        if (c.a(0x004aebb0, DATE, u32(plan + 8)) !== 0 && c.a(0x00650690, DATE, u32(plan + 0x10)) !== 0) return lo(r.eax, 0);
      }
      r.edi = DATE_VT;
      const from = u32(S + 0x24), to = u32(S + 0x2c);
      noDate(m, from); noDate(m, to);
      m.w8(state, 2);
      const people = c.A(PART, null, m.u8(0x00d0d30c));
      const cal = r.esi = c.A(0x007ce5c0, m.u32(u32(people + 8)));
      const put = (at0, d) => { m.w16(u32(at0 + 6), m.u16(u32(d + 6))); m.w16(u32(at0 + 4), m.u16(u32(d + 4))); };
      put(from, c.A(0x00995b80, DATE, u32(S + 0x14), 7));
      put(to, c.A(0x009761a0, from, 7));
      const match = c.A(0x007d71c0, cal, from, to, club, 0, 0, 1);
      let go = true;
      if (match !== 0) {
        h('6b82cf');
        const y = m.u16(u32(match + 0x2a)), day = m.u16(u32(match + 0x28));
        r.esi = lo16(r.esi, y); r.edi = lo16(r.edi, day);
        wd(0x14, DATE_VT);
        m.w16(u32(S + 0x18), day);
        m.w16(u32(S + 0x1a), y);
        m.w8(state, 3);
        const d = c.A(0x009762d0, DATE, 1);
        if (y === m.u16(u32(d + 6)) && day === m.u16(u32(d + 4))) { h('6b8302'); m.w8(team, m.u8(u32(plan + 4))); }
        else if (c.a(0x00401200, u32(S + 0x14), c.A(0x009761a0, DATE, 1)) !== 0) { h('6b8325'); m.w8(team, m.u8(u32(plan + 5))); }
        go = m.u8(team) !== 0;
        m.w8(state, 2);
      }
      if (go) {
        const x = r.esi = c.A(0x006b7d40, m.u32(u32(S + 0x20)), vb(m, s, 4));
        if (x !== 0) {
          const day = c.A(0x0071c2e0, x, c.under([0], () => c.A(0x00976090, DATE)), 0);
          if (day !== 0 && m.u32(u32(day + 8)) === m.u32(0x00d54d08)) { h('6b837a'); m.w8(team, 0); }
        }
      }
      return lo(r.eax, m.u8(team));
    } finally { done(); }
  });

  // 0060cdc0 (thiscall on the injury manager; a sort, how bad (0: any), one
  // of the staff; ret 0xc) -> the number of an injury, -1 when there is none:
  // the one with the lowest draw
  def(0x0060cdc0, 3, 'u32', (R, t, sort, bad, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const S = u32(E - 0x1c), best = u32(S + 0x13);
    save(R, u32(E - 0xc), 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: s, esi: NONE });
    const c = caller(R, u32(E - 0x18), r);
    m.w8(best, 0x64);
    m.w32(u32(S + 0x14), NONE);
    m.w32(u32(S + 0x18), NONE);
    const had = () => c.A(0x007691b0, s);
    if (s !== 0 && c.a(0x00769180, s) !== 0 && had() !== 0 && m.u8(u32(had() + 0x2d)) === (sort & 0xff)) {
      h('60ce04');
      m.w32(u32(S + 0x18), m.u32(u32(had() + 8)));
    }
    const count = () => m.i32(u32(m.u32(m.u32(INJURIES)) + 8));
    r.edi = 0;
    if (count() <= 0) return NONE;                                          // untested
    saveReg(R, S, 'ebx');
    c.esp = S;
    const weight = i => i8(m.u8(u32(c.A(0x004b9ca0, INJURIES - 0x20, i) + 0x2e)));
    const draw = n => c.A(RAND, RNG, n);
    for (let i = 0; i < count(); i++) {
      r.edi = u32(i);
      const x = r.esi = look(c, m, INJURIES, i);
      if (x === 0) continue;
      const b36 = m.u8(u32(x + 0x36));
      if ((bad & 0xff) !== 0 && b36 !== (bad & 0xff) && b36 !== 0) continue;
      if (b36 === 4) continue;
      if (c.X(x, 8) === 0x4d) { h('60ce8c'); continue; }
      if ((sort & 0xff) !== 0xff && (sort & 0xff) !== m.u8(u32(x + 0x2d))) continue;
      if (c.X(x, 8) === 0x53) continue;
      if (m.u8(u32(x + 0x2e)) === 0) continue;
      const joint = () => {
        const k = m.u8(u32(x + 0x2d));
        if (k >= 6 && k <= 0xb) { h('60cf02'); r.ebx = lo(r.ebx, r.ebx + draw(weight(i))); }
      };
      if (i === m.i32(u32(S + 0x18))) {                                     // untested
        r.ebx = lo(r.ebx, draw(5) - 1);
        if (i8(c.X(s, 0x84)) < 0xf) joint();
      } else if (i8(c.X(s, 0x84)) >= 0xf) {
        h('60cf65');
        r.ebx = lo(r.ebx, draw(weight(i)));
        r.ebx = lo(r.ebx, r.ebx + draw(weight(i)));
      } else {
        r.ebx = lo(r.ebx, draw(weight(i)));
        if (m.u8(u32(x + 0x2d)) === 5) { h('60cfae'); r.ebx = lo(r.ebx, r.ebx + draw(3)); } else joint();
      }
      if ((r.ebx & 0xff) === m.u8(best) && draw(weight(i) + 1) === 0) {
        h('60cf47');
        m.w32(u32(S + 0x14), m.u32(u32(x + 8)));
        continue;
      }
      if (i8(r.ebx) < m.i8(best)) {
        m.w32(u32(S + 0x14), m.u32(u32(x + 8)));
        m.w8(best, r.ebx);
      }
    }
    return m.u32(u32(S + 0x14));
  });

  // 0060eba0 (thiscall on the injury manager; none): the day's injuries: as
  // many people drawn as there are for the size of the people's list
  def(0x0060eba0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38);
    t = u32(t);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    wd(0x1c, t);
    wd(0x24, m.u32(u32(m.u32(m.u32(PEOPLE)) + 8)));
    save(R, u32(E - 0x28), 'ebp', 'esi');
    const r = regs(R, {});
    const c = caller(R, u32(E - 0x30), r);
    let n = r.esi = ftolAt(R, c.esp, 0x0060ebc6, i32(d(0x24)) * f64(m, 0x00bf38d8));
    wd(0x20, n);
    wd(0x34, ftolAt(R, c.esp, 0x0060ebdb, i32(d(0x20)) * f64(m, 0x00bf38d0)));
    const people = r.ebp = c.A(PART, null, m.u8(0x00d0d31f));
    wd(0x2c, people);
    if (people === 0) return 0;                                             // untested
    if (i32(n) < 0xa) { n = r.esi = 0xa; wd(0x20, n); }                     // untested
    wd(0x10, 0);
    if (i32(n) <= 0) return 0;                                              // untested
    save(R, u32(E - 0x30), 'ebx', 'edi');
    c.esp = S;
    for (; i16(d(0x10)) < i32(d(0x20)); wd(0x10, d(0x10) + 1)) one();
    return d(0x10);

    function one() {
      r.ebp = people;
      const id = c.A(RAND, RNG, d(0x24));
      if (i32(id) === -1) return;                                           // untested
      const p = r.edi = look(c, m, PEOPLE, id);
      if (p === 0) return;                                                  // untested
      const s = r.esi = c.A(0x00722050, p);
      if (s === 0) { wd(0x10, d(0x10) - 1); return; }
      if (c.a(0x00722520, null, c.X(p, 0x9c)) === 0) { h('60ec98'); return; }
      const x = (slot, ...a) => c.x(vb(m, s, 4), slot, ...a), X = (slot, ...a) => c.X(vb(m, s, 4), slot, ...a);
      if (x(0xcc) !== 0) return;                                            // untested
      const rec = r.ebx = c.A(0x00769100, s);
      wd(0x18, rec);
      if (rec === 0) return;                                                // untested
      if (c.x(s, 0x20) !== 0) { h('60ecd8'); return; }
      if (c.a(0x006096f0, s) === 0) { h('60ece7'); return; }
      if (i8(c.A(0x00769020, s)) > 2) return;                               // untested
      const keeper = () => c.a(0x00411dd0, s) !== 0;
      const draw = k => c.A(RAND, RNG, k);
      const spared = () => { r.edi = draw(5); return i32(r.edi) > i32(draw(3)); };
      if (keeper() && spared()) { h('60ed23'); return; }
      if (x(0x14c) !== 0 && spared()) return;                               // untested
      if (c.a(0x006b80b0, people, s) === 0) { h('60ed6d'); return; }
      let v = i8(c.X(s, 0x100, 1)) + 1;
      r.edi = u32(Math.imul(v, v));
      const cond = () => i16(c.X(s, 0x16c));
      const age = () => i8(X(0x28, 0));
      if (cond() > 0x3e8) {                                                 // untested
        if (age() < 0x15) r.edi = u32(r.edi + cond() - 0x3e8);
        else {
          const mid = age() >= 0x18 && age() <= 0x22;
          const over = u32(cond() - 0x3e8);
          wd(0x30, over);
          r.edi = u32(r.edi + ftolAt(R, S, 0x0060ee3d, i32(over) * f64(m, mid ? 0x00ab5ec8 : 0x00ab6d28)));
        }
      }
      if (!keeper() && age() > 0x20) {
        h('60ee61');
        const a = age() - 0x20;
        r.edi = u32(r.edi + a * 5);
      }
      const prone = () => i8(c.A(0x00785280, rec)), risk = () => i8(c.A(0x00785290, rec));
      const boss = () => X(0x90) !== 0 && c.under([0], () => c.a(0x0074ecf0, X(0x90))) !== 0;
      const land = () => {
        if (X(0x98) === 0) return 0;
        if (u32(X(0x98) + 0xf4) === 0) return 0;
        return m.u32(u32(X(0x98) + 0xf4));
      };
      const edi = () => r.edi;
      if (prone() > 0) {                                                    // untested
        if (boss()) {
          if (risk() > 0x32) { r.ebp = u32((prone() - 5) * 5); r.edi = u32(edi() + (risk() + i32(r.ebp) * 2) * 2); }
          else { r.ebp = u32((prone() - 5) * 5); r.edi = u32(risk() + i32(edi()) + i32(r.ebp) * 2); }
        } else {
          const w = land();
          if (w === 0x61696877) r.edi = u32(edi() + (prone() + 3) * 20);
          else r.edi = u32(edi() + prone() * 20 + (w === 0x61697463 ? 0x2e : 0x32));
        }
      } else if (boss()) {
        h('60f008');
        if (risk() > 0x32) r.edi = u32(edi() + risk() * 2 - 0x64);          // untested
        else r.edi = u32(edi() + risk() - 0x32);
      } else {
        const w = land();
        if (w === 0x61696877) { h('60f091'); r.edi = u32(edi() + 0x3c); }
        else if (w === 0x61697463) { h('60f08c'); r.edi = u32(edi() + 0x2e); }
        else r.edi = u32(edi() + 0x32);
      }
      if (X(0x90) !== 0) {
        const staff = () => m.u32(u32(X(0x90) + 0x30));
        let less = false;
        if (staff() === 0) { h('60f12c'); less = true; }
        else if (staff() !== 0 && c.x(staff(), 0x1c, 1) === 0) less = c.A(0x0074d2f0, X(0x90)) !== 0;
        if (less) r.edi = u32(div(i32(r.edi) << 2, 5));
      }
      r.edi = draw(r.edi);
      if (i32(draw(0x32)) > i32(r.edi)) return;
      let kind = -1;
      const last = () => c.A(0x007854e0, rec);
      if (last() !== 0) {
        h('60f16d');
        r.edi = draw(prone() + 2);
        if (i32(r.edi) > i32(draw(3))) {
          kind = m.u8(u32(last() + 0x2d));
          r.ebx = lo(r.ebx, kind);
          m.w8(u32(S + 0x14), kind);
          if (kind === 0xc) return;                                         // untested
        }
      }
      if (kind < 0) {
        do {
          kind = draw(0xd);
          r.ebx = lo(rec, kind);
          m.w8(u32(S + 0x14), kind);
        } while (kind === 0xc || (kind === 0 && draw(0x32) !== 0));
      }
      if (!keeper() && kind === 7) { h('60f1eb'); wd(0x10, d(0x10) - 1); return; }
      let bad = 1;
      if (i16(d(0x10)) < i16(d(0x34))) {
        h('60f200');
        m.w8(u32(S + 0x28), 2);
        if (i32(draw(0x64)) < 0x19) m.w8(u32(S + 0x28), 3);                 // untested
        bad = d(0x28);
      }
      const inj = r.ebp = c.A(0x0060cdc0, m.u32(u32(S + 0x1c)), d(0x14), bad, s);
      if (i32(inj) < 0) { h('60f23d'); return; }
      const x0 = r.edi = c.A(0x004b9ca0, INJURIES - 0x20, inj);
      if (x0 === 0) return;                                                 // untested
      if (c.X(x0, 8) === 0x2f && !keeper()) return;                         // untested
      if (c.X(x0, 8) === 0x4d) return;                                      // untested
      if (m.u8(u32(x0 + 0x2d)) === 7 && !keeper()) return;                  // untested
      if (m.u8(u32(x0 + 0x2d)) === 0xc) return;                             // untested
      const id47 = c.X(x0, 8);
      if (id47 === 0x15) return;                                            // untested
      marks(c, m, s, rec, kind, id47, draw, last);
      c.A(0x0060d500, m.u32(u32(S + 0x1c)), s, inj, 0, 0, 0, 1, 0, 0, 1, 1);
    }
  });

  // what an injury (its number) leaves behind for good: a point off one of
  // the +0xb8, +0x124 and +0xc0 marks (00607e70, 00607eb0, 00607ef0)
  function marks(c, m, s, rec, kind, id, draw, last) {
    const r = c.r;
    const B8 = [0x00607e70, 0xb8], B24 = [0x00607eb0, 0x124], C0 = [0x00607ef0, 0xc0];
    const mark = w => i8(c.X(s, w[1]));
    const off = w => { const v = c.X(s, w[1]); c.A(w[0], s, lo(v, v - 1)); };
    const again = () => { r.edi = rec; return last() !== 0 && m.u8(u32(last() + 0x2d)) === kind; };
    if ([0xd, 0x18, 0x1b, 0x1c, 0x20].includes(id)) {
      h('60f325');
      if (mark(B8) === 0x14) {                                              // untested
        const less = n => {
          r.ebx = u32((1 - (draw(n) & 0xff)) & 0xff);
          const v = c.X(s, 0xb8);
          c.A(B8[0], s, lo(r.ebx, r.ebx + v));
          r.ebx = lo(r.ebx, kind);
        };
        if (again()) less(3);
        else if (draw(3) !== 0) less(2);
      } else if (mark(B8) > 0xf) {
        h('60f3c8');
        if (draw(3) === 0) off(B8);                                         // untested
      }
      if (mark(B24) === 0x14) {                                             // untested
        if (again()) {
          r.ebx = u32((1 - (draw(3) & 0xff)) & 0xff);
          const v = c.X(s, 0x124);
          c.A(B24[0], s, lo(r.ebx, r.ebx + v));
        } else if (draw(3) !== 0) off(B24);
      } else if (mark(B24) > 0x11) {                                        // untested
        if (draw(3) === 0) off(B24);
      }
    } else if (id === 0x1d) {
      h('60f2c3');
      if (again() && mark(B8) === 0x14 && draw(3) === 0) off(B8);           // untested
    } else if (id === 0x2e) {                                               // untested
      if (mark(C0) === 0x14 || (mark(C0) > 0xf && draw(3) === 0)) off(C0);
    } else if (id === 0x3c || id === 0x3d) {                                // untested
      if (mark(C0) === 0x14) { if (draw(3) !== 0) off(C0); }
      else if (mark(C0) > 0xf && draw(3) === 0) off(C0);
    }
  }
  for (const [addr, at0] of [[0x00607e70, 0x3b], [0x00607eb0, 0x3f], [0x00607ef0, 0x47]]) {      // untested
    def(addr, 1, 'none', (R, t, v) => {
      const k = i8(v);
      R.m.w8(u32(R.m.u32(u32(t + 0x90)) + at0), k < 1 ? 1 : k > 0x14 ? 0x14 : k);
    });
  }
  // 007691b0 (thiscall on one of the staff; none): the injury he had last
  def(0x007691b0, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (c.A(0x00769100, t) === 0) return 0;                                 // untested
    const x = c.A(0x00769100, t);
    R.m.w32(u32(E - 8), 0x007691c3);
    c.esp = u32(E + 4);                                                     // a jump
    const v = c.A(0x007854e0, x);
    if (v !== 0) R.m.w32(u32(E - 8), 0x00785500);                           // (its call's)
    return v;
  });
  // 004aebb0 (thiscall on a date; another; ret 4): is it that day or later
  def(0x004aebb0, 1, 'u8', (R, t, b) => {                                   // untested
    const m = R.m;
    const y = m.u16(u32(t + 6)), z = m.u16(u32(b + 6));
    if (y !== z) return y > z ? 1 : 0;
    return m.i16(u32(t + 4)) >= m.i16(u32(b + 4)) ? 1 : 0;
  });

  // 0076bca0 (thiscall on one of the staff): his record of injuries, made
  // when he has none
  def(0x0076bca0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a76b36);
    try {
      saveReg(R, u32(E - 0x14), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      if (c.A(0x00769100, t) === 0) {
        h('76bcc2');
        const state = u32(E - 4), slot = u32(E - 0x10);
        const make = (k, n, a) => {
          const p = c.A(NEW, null, n);
          m.w32(slot, p);
          m.w32(state, k);
          const o = p !== 0 ? c.A(a, p) : 0;
          return o;
        };
        if (m.u32(u32(t + 0x2c)) === 0) {
          const o = make(0, 0x1c, 0x00797860);
          m.w32(state, NONE);
          m.w32(u32(t + 0x2c), o);
        }
        const o = make(1, 0x2c, 0x00785460);
        m.w32(state, NONE);
        m.w32(m.u32(u32(t + 0x2c)), o);
      }
      return c.A(0x00769100, t);
    } finally { done(); }
  });
  // 0060c580 (thiscall on the injury manager; a date, the injury, a club, a
  // competition or 0; ret 0x10): a note of it to the list +8, put in order
  def(0x0060c580, 4, 'none', (R, t, day, inj, club, comp) => {              // untested
    const m = R.m, E = R.sp;
    t = u32(t); day = u32(day); inj = u32(inj); club = u32(club); comp = u32(comp);
    save(R, E, 'ebx', 'edi');
    if (inj === 0) return;
    save(R, u32(E - 8), 'esi');
    if (club === 0) return;
    const r = regs(R, { ebx: inj, edi: t, esi: club }), c = caller(R, u32(E - 0xc), r);
    const p = c.A(NEW, null, 0x18);
    if (p === 0) return;
    m.w32(p, 0x00bf3334); m.w32(u32(p + 4), DATE_VT);
    m.w32(u32(p + 0xc), m.u32(u32(inj + 8)));
    m.w32(u32(p + 0x14), comp !== 0 ? m.u32(u32(comp + 8)) : NONE);
    m.w16(u32(p + 0xa), m.u16(u32(day + 6)));
    m.w16(u32(p + 8), m.u16(u32(day + 4)));
    m.w32(u32(p + 0x10), m.u32(u32(club + 8)));
    const l = r.esi = u32(t + 8);
    c.X(l, 4, p);
    const q = m.u32(u32(l + 4)), n = r.esi = m.u32(u32(l + 8));
    if (q !== 0 && i32(n) >= 2) c.A(QSORT, null, q, n, 4, 0x00608570);
  });

  // 0060d500 (thiscall on the injury manager; one of the staff, the number
  // of the injury, a match and its side or 0, ..., ret 0x28) -> the injury he
  // gets, put in his record, with the news and what goes with it
  def(0x0060d500, 10, 'u32', (R, t, s, id, match, side, spread, a5, a6, train, listed, tell) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); s = u32(s); id = u32(id);
    const done = seh(R, E, 0x00a67354);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t, ebx: NONE });
      const c = caller(R, u32(E - 0x28), r);
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
      const state = u32(E - 4);
      wd(0x14, t);
      const STAFF = 0x00d51778, TRAIN = 0x00d51774, FLAGS = 0x00d5177c;
      [[1, 0x00d0d30c, STAFF], [2, 0x00d0d31f, TRAIN]].forEach(([bit, part, to], i) => {
        if (m.u8(FLAGS) & bit) return;
        h(i ? '60d55e' : '60d52d');
        m.w32(FLAGS, m.u32(FLAGS) | bit);
        m.w32(state, i);
        m.w32(to, c.A(PART, null, m.u8(part)));
        m.w32(state, NONE);
      });
      r.esi = s;
      if (s === 0) return 0;                                                // untested
      saveReg(R, S, 'ebp');
      c.esp = S;
      r.ebp = id;
      if (i32(id) < 0) {                                                    // untested
        id = r.ebp = c.A(0x0060cdc0, t, NONE, 0, 0);
        m.w32(u32(E + 8), id);
      }
      if (id === NONE) return 0;                                            // untested
      const inj = r.ebx = look(c, m, INJURIES, id);
      wd(0x30, inj);
      if (inj === 0) return 0;                                              // untested
      const P = () => vb(m, s, 4);
      const X = (slot, ...a) => c.X(P(), slot, ...a);
      const draw = n => c.A(RAND, RNG, n);
      c.A(0x00609ae0, s, 1);
      if (m.u32(TRAIN) !== 0) {
        const who = c.under([0], () => c.A(0x007ce5c0, P()));
        c.A(0x006b8ea0, m.u32(TRAIN), who, 0);
      }
      let rec = r.edi = c.A(0x00769100, s);
      wd(0x10, rec);
      if (rec === 0) { h('60d644'); rec = r.edi = c.A(0x0076bca0, s); wd(0x10, rec); }
      // (how many times it comes again: below 0 by chance)
      const again = () => div(i8(b(0x48)), 10);
      if (b(0x4c) !== 0) {                                                  // untested
        const v = d(0x48), k = i8(v);
        r.ebx = v;
        if (k === 0 || m.u8(u32(inj + 0x35)) === 0) return 0;
        if (k < 0) {
          if (draw(u32(again())) !== 0) return 0;
          c.A(0x007852c0, rec, id); c.A(0x007852d0, rec, 1);
        } else { c.A(0x007852c0, rec, id); c.A(0x007852d0, rec, v); }
        return 0;
      }
      c.A(0x007852e0, rec, id);
      let x = c.A(NEW, null, 0x54);
      if (x === 0) return 0;                                                // untested
      x = c.A(0x00609300, x);
      r.edi = x;
      wd(0x18, x);
      if (x === 0) return 0;                                                // untested
      m.w32(u32(x + 4), inj);
      if (d(0x38) !== 0 && d(0x3c) !== 0) {
        h('60d724');
        c.A(0x007b2290, d(0x38), d(0x3c), u32(x + 8));
        m.w8(u32(x + 0x50), 1);
        if (b(0x54) !== 0) wb(0x54, m.i16(u32(inj + 0x30)) > div(15000 - i16(c.X(s, 0x10)), 150) ? 1 : 0);
      } else {
        m.w8(u32(x + 0x3c), 0xff);
        m.w8(u32(x + 0x50), 2);
      }

      // the level his club's teams treat him at
      wb(0x4c, 1);
      if (X(0x98) !== 0) {
        r.ebx = 0;
        for (;;) {
          const first = () => {
            const q = X(0x98);
            return m.i8(u32(q + 0x60)) > 0 ? c.X(u32(q + 0x58), 0x24, 0) : no(0x0060d7bd);
          };
          if (i32(r.ebx) >= m.i8(u32(first() + 0x58))) break;
          const f = first();
          const y = r.edi = c.X(u32(f + 0x50), 0x24, r.ebx);
          if (y !== 0 && i8(c.X(y, 0x6c)) > i8(b(0x4c))) {
            h('60d80f');
            const q = vb(m, y, 4);
            r.ebp = m.u32(q);
            const a = c.X(y, 0x6c);
            wb(0x4c, c.X(vb(m, y, 4), 0x1c8, a));
          }
          r.ebx = u32(r.ebx + 1);
        }
      }
      // how much of the longest time it takes comes off
      const most = m.u16(u32(inj + 0x32));
      r.ebp = lo16(r.ebp, most);
      const step = r.ebx = u32(div(i16(most), 20) + 1);
      const level = i8(b(0x4c));
      wd(0x4c, level);
      let least = r.edi = u32(ftolAt(R, S, 0x0060d873, level * f32(m, 0x00adb630)));
      least = r.edi = u32(Math.imul(least, step));
      let top = u32(Math.imul(ftolAt(R, S, 0x0060d883, level * f32(m, 0x00bf38b8)), step));
      if (i32(top) < i32(least)) { [top, least] = [least, top]; r.edi = least; }     // untested
      r.ebp = u32(r.ebp - (draw(u32(top - least)) + least));
      if (i16(r.ebp) < 0) { h('60d8a6'); r.ebp = 0; }
      else if (i16(r.ebp) > m.i16(u32(inj + 0x32))) r.ebp = lo16(r.ebp, m.u16(u32(inj + 0x32)));   // untested
      const age = i8(X(0x28, 0));
      r.ebx = lo(step, age);
      wb(0x4c, age);
      const heal = () => i8(c.X(s, 0x100, 1)), fit = () => i8(c.X(s, 0x11c));
      if (m.i16(u32(inj + 0x30)) > 0xa) {
        if (age > 0x1e) {
          h('60d8e6');
          const old = r.edi = lo16(r.edi, age);
          const more = () => i16(heal() + old - 0x2d);
          if (more() > 0) { h('60d903'); r.ebp = u32(r.ebp + draw(more())); }
        }
        if (fit() < 0xa && heal() > 0xf) r.ebp = u32(r.ebp + draw(i16(heal() - 0xa)));             // untested
      } else if (age < 0x1f) {
        const less = () => { h('60d9c1'); r.ebp = draw(i16(r.ebp)); };
        if (heal() < 6 && fit() > 0xf) {
          if (age >= 0x1c) less(); else { h('60d99a'); r.ebp = 0; }
        } else if (age < 0x1c) {
          if (heal() < 6 || fit() > 0xf) less();
        }
      }
      r.edi = lo16(r.edi, m.u16(u32(inj + 0x30)) + r.ebp);
      r.edi = u32(r.edi - draw(0x14));
      const total = i16(r.edi);
      const days = r.ebx = total < 1 ? 1 : total > 0x2710 ? 0x2710 : r.edi;
      const n = r.ebp = u32(i16(days));
      wd(0x38, days);
      wd(0x3c, n);
      r.edi = 0;
      for (let i = 0; i < i32(n) && m.i8(u32(s + 0x85)) > -100; r.edi = u32(++i)) {
        if (draw(fit() * 5 + 0xc) === 0) { h('60da3f'); c.A(0x0076a8c0, s, NONE); }
      }

      const squad = r.edi = c.A(PART, null, m.u8(0x00d0d310));
      if (b(0x40) === 0) {
        const buy = () => c.A(0x006a1dc0, squad, c.A(0x00722030, P()));
        if (X(0x98) !== 0 && c.under([0], () => c.a(0x00755950, X(0x98))) !== 0 && i16(days) >= 0x78) {
          if (squad !== 0 && X(0xdc) !== 0 && (m.u8(u32(X(0xdc) + 0x26)) & 9) !== 0) buy();        // untested
        }
        if (i32(n) >= draw(0x32) + 0x3c && squad !== 0) { h('60db0f'); buy(); }
      }
      r.edi = x;
      m.w16(u32(x + 0x4e), days);
      wd(0x18, m.i8(u32(inj + 0x34)));
      const half = ftolAt(R, S, 0x0060db4d, i32(d(0x18)) * f64(m, 0x00be8af8) * i32(d(0x3c)));
      m.w16(u32(x + 0x4c), half);
      const rest = i32(d(0x3c)) * f64(m, 0x00bf38b0);
      wd(0x3c, u32(n - i16(half)));
      if (i32(d(0x3c)) > rest) {
        const v = r.ebx = u32(days - ftolAt(R, S, 0x0060db78, rest));
        m.w16(u32(x + 0x4c), v);
      }
      if (b(0x40) !== 0) {                                                  // untested
        const k = u32(draw(n) + 1);
        wd(0x38, k);
        wd(0x18, DATE_VT);
        m.w16(u32(S + 0x1c), m.u16(TODAY)); m.w16(u32(S + 0x1e), m.u16(u32(TODAY + 2)));
        m.w32(state, 2);
        const y = c.A(0x009762d0, u32(S + 0x18), k);
        m.w16(u32(x + 0x4a), m.u16(u32(y + 6))); m.w16(u32(x + 0x48), m.u16(u32(y + 4)));
        m.w32(state, NONE);
      } else {
        m.w16(u32(x + 0x4a), m.u16(u32(TODAY + 2)));
        m.w16(u32(x + 0x48), m.u16(TODAY));
      }
      c.A(0x00609ae0, s, 1);
      r.ebx = lo(r.ebx, b(0x48));
      if (b(0x48) !== 0 && m.u8(u32(inj + 0x35)) !== 0) {                   // untested
        if (i8(b(0x48)) < 0) { if (draw(u32(again())) === 0) m.w8(u32(rec + 0x14), 1); }
        else { m.w32(u32(rec + 0x10), id); m.w8(u32(rec + 0x14), b(0x48)); }
      }
      r.ebp = rec;
      m.w8(u32(rec + 0x1c), 0);
      c.A(0x0060c130, d(0x14), rec, x);
      const board = r.ebx = c.A(PART, null, m.u8(0x00d0d31a));
      wd(0x40, board);
      if (m.i16(u32(inj + 0x30)) > 4 && m.i16(u32(x + 0x4c)) > 4 && m.u32(u32(rec + 0x10)) === id
        && i8(b(0x48)) >= 0) {
        // the same again: he may give up (00662a80, game-day-mdx.js)
        h('60dcbb');
        const n2 = m.u8(u32(rec + 0x14)) + 1, len = m.i16(u32(inj + 0x30));
        m.w8(u32(rec + 0x14), n2);
        if (len > 0x1e && m.i16(u32(x + 0x4c)) > 0x1e && i8(n2) > 1) {
          h('60dcdf');
          let lim = Math.max(0xc8 - len, 5);
          if (i8(b(0x48)) > 0) { wd(0x3c, i8(b(0x48))); lim = div(lim, i8(b(0x48))); }
          r.ebp = u32(lim);
          if (board !== 0) {
            const a = r.ebx = draw(i8(n2)), z = draw(lim);
            r.ebx = board;
            if (i32(a) > i32(z)) { h('60dd36'); c.A(0x00662a80, board, vb(m, s, 4), m.u16(u32(x + 0x4c))); }
          }
        }
      }
      if (board !== 0) {
        // a long one at his age, or a very long one: he may give up
        const gives = () => c.A(0x00662a80, board, vb(m, s, 4), m.u16(u32(x + 0x4c)));
        let gone = false;
        for (const [over, room, lim] of [[imm(0x0060dd5c), imm(0x0060dd79), imm(0x0060dd8a, 4)],
          [imm(0x0060dda8), imm(0x0060ddc4, 4), imm(0x0060ddd8, 4)], [imm(0x0060ddf3), imm(0x0060de0f, 4), imm(0x0060de23, 4)]]) {
          const a = i8(b(0x4c));
          if (a <= over) continue;
          h('60dd5f' + over);
          const k = r.ebx = u32(m.i16(u32(x + 0x4c)));
          r.ebp = u32(a);
          if (i32(k) > heal() - a + room) {
            h('60dd7e' + over);
            if (i32(draw(k)) > lim - a) { h('60de6a'); gives(); gone = true; break; }
          }
        }
        if (!gone && m.i16(u32(x + 0x4c)) > 0x1f4) {                        // untested
          h('60de41');
          if (draw(u32(fit() + 5)) === 0) gives();
        }
      }
      r.ebx = id;
      if (b(0x44) !== 0 && (id === 1 || id === 2 || id === 3)) {            // untested
        if (X(0x98) !== 0) {
          const club = c.under([0], () => X(0x98));
          c.A(0x0060c580, d(0x14), u32(x + 0x44), inj, club, 0);
        }
      }
      c.A(0x00769040, s, x);
      if (b(0x50) !== 0) c.A(0x0060c3e0, d(0x14), s, x);
      if (b(0x54) !== 0) {
        if (i16(c.A(0x007724a0, x, 0)) > 5 && X(0x90) !== 0) {
          h('60df21');
          c.A(0x0060ae40, d(0x14), s, x, 1, 0);
        }
      }
      if (X(0x98) !== 0 && c.a(0x007a7420, X(0x98)) === 0) {
        h('60df67');
        c.A(0x00623ad0, c.A(PART, null, m.u8(0x00d0d315)), s, d(0x48), id, x);
      }
      if (X(0x84) !== 0) {
        h('60df9f');
        const st = m.u32(u32(m.u32(STAFF) + 8)), k = d(0x38), i = d(0x30);
        const to = c.under([s, i, k], () => c.A(0x007ce620, st));
        c.A(0x0080e380, to, s, i, k);
      }
      c.A(0x00609ae0, s, 2);
      m.w8(u32(x + 0x51), 0);
      return x;
    } finally { done(); }
  });
  def(0x007ce620, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x5ec)));

  // 0060c130 (thiscall on the injury manager; the record, the injury; ret
  // 8): one time in twenty the injury becomes the one the record keeps, and
  // someone else of the people without it gets one
  def(0x0060c130, 2, 'none', (R, t, rec, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); rec = u32(rec); x = u32(x);
    save(R, u32(E - 8), 'ebp', 'esi');
    const best = u32(E - 5);
    m.w32(u32(E - 4), t);
    m.w8(best, 0);
    if (m.i32(u32(rec + 0x10)) !== -1) return;                              // untested
    saveReg(R, u32(E - 0x14), 'edi');
    const r = regs(R, { esi: rec, ebp: 0, edi: x });
    const c = caller(R, u32(E - 0x14), r);
    const inj = m.u32(u32(x + 4));
    if (inj === 0 || m.u8(u32(inj + 0x35)) === 0) return;
    const draw = n => c.A(RAND, RNG, n);
    if (draw(0x14) !== 0) return;
    h('60c17f');
    m.w32(u32(rec + 0x10), c.X(m.u32(u32(x + 4)), 8));
    m.w8(u32(rec + 0x14), 0);
    const count = () => m.i32(u32(m.u32(m.u32(PEOPLE)) + 8));
    r.edi = 0;
    if (count() <= 0) return;                                               // untested
    const ebx0 = r.ebx;
    saveReg(R, u32(E - 0x18), 'ebx');
    c.esp = u32(E - 0x18);
    let who = 0;
    let i = 0;
    for (; i < count(); i++) {
      r.edi = u32(i);
      const p = r.esi = look(c, m, PEOPLE, i);
      if (p === 0 || c.A(0x00722050, p) === 0) continue;
      const s = r.esi = c.A(0x00722050, p);
      if (c.x(s, 0x20) === 0) continue;
      let k = 0, free = false;
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(E + 4), 0);
      if (i8(c.A(0x00769020, s)) > 0) {
        do {
          const j = m.u32(u32(c.A(0x007690e0, s, m.u32(u32(E + 4))) + 4));
          if (j === 0 || m.u8(u32(j + 0x35)) === 0) { free = true; break; }
          r.ebx = lo(r.ebx, ++k);
          m.w8(u32(E + 4), k);
        } while (i8(k) < i8(c.A(0x00769020, s)));
      }
      if (!free) continue;
      r.ebx = lo(r.ebx, draw(0x65));
      r.ebx = lo(r.ebx, r.ebx + m.i8(u32(c.A(0x00769100, s) + 0x14)) * -5);
      r.ebx = lo(r.ebx, r.ebx - c.X(s, 0x100, 1));
      if (i8(r.ebx) > m.i8(best)) {
        h('60c26f');
        m.w8(best, r.ebx);
        who = r.ebp = s;
        m.w8(u32(E + 8), m.u8(u32(E + 4)));
      }
      if (m.i8(best) >= 0x5f) break;
    }
    r.edi = u32(i);
    r.ebx = ebx0;
    c.esp = u32(E - 0x14);
    if (who === 0) return;                                                  // untested
    if (c.x(who, 0x20) === 0) return;                                       // untested
    const X = (slot, ...a) => c.X(vb(m, who, 4), slot, ...a);
    if (X(0x98) !== 0 && i16(c.A(0x00754570, X(0x98))) > 0x109a && c.under([0], () => c.a(0x00755950, X(0x98))) === 0 && draw(3) === 0) {
      h('60c323');
      const j = m.u32(u32(c.A(0x007690e0, who, m.u32(u32(E + 8))) + 4));
      const id = c.X(j, 8);
      const next = [0xc, 0x12, 0x18, 0x1f, 0x24, 0x2a].includes(id) ? 0x4f : [0xd, 0xe, 0x13, 0x15, 0x1a, 0x1b, 0x1c, 0x1d, 0x20, 0x25, 0x26, 0x2d, 0x2e, 0x3c].includes(id) ? 0x50 : 0x4e;
      c.A(0x0060d500, m.u32(u32(E - 4)), who, next, 0, 0, 0, 1, 0, 0, 1, 1);
      return;
    }
    h('60c37e');
    m.w32(u32(c.A(0x00769100, who) + 0x10), NONE);
    m.w8(u32(c.A(0x00769100, who) + 0x14), 0);
  });

  // 0060c3e0 (thiscall on the injury manager; one of the staff, his injury;
  // ret 8): the day it is half over (+0x1c) or over (+0x2c) noted in a list
  // kept by date
  def(0x0060c3e0, 2, 'u8', (R, t, s, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); s = u32(s); x = u32(x);
    const done = seh(R, E, 0x00a672c0);
    saveReg(R, u32(E - 0x1c), 'esi');
    const r = regs(R, {});
    const c = caller(R, u32(E - 0x1c), r);
    m.w32(u32(E - 0x18), t);
    const e = r.esi = c.A(NEW, null, 0x1c);
    if (e === 0) { done(); return no(0x0060c522); }
    m.w32(e, 0x00bf3324);
    noDate(m, u32(e + 4)); noDate(m, u32(e + 0xc));
    m.w32(u32(e + 0x14), NONE);
    saveReg(R, u32(E - 0x20), 'edi');
    c.esp = S;
    const who = c.A(0x007ce5c0, vb(m, s, 4));
    r.edi = x;
    m.w32(u32(e + 0x14), m.u32(u32(who + 8)));
    m.w8(u32(e + 0x18), m.u8(x));
    const tmp = u32(S + 0xc), state = u32(E - 4);
    [[0x4c, 8], [0x4e, 0x10]].forEach(([len, to], i) => {
      const from = c.A(0x004c48c0, x, tmp);
      m.w32(state, i);
      const y = c.A(0x009761a0, from, m.u16(u32(x + len)));
      m.w16(u32(e + to), m.u16(u32(y + 4)));
      m.w16(u32(e + to + 2), m.u16(u32(y + 6)));
    });
    m.w32(state, NONE);
    m.w32(tmp, DATE_VT);
    const half = after(m, u32(e + 0x10), u32(e + 8));
    h(half ? '60c4fc' : '60c536');
    const list = r.edi = u32(t + (half ? 0x1c : 0x2c));
    c.X(list, 4, e);
    const p = m.u32(u32(list + 4));
    if (p !== 0) {
      const n = r.edi = m.u32(u32(list + 8));
      if (i32(n) >= 2) c.A(QSORT, null, p, n, 4, half ? 0x00608570 : 0x006085f0);
    }
    done();
    return lo(r.eax, 1);
  });

  // 007b2290 (thiscall on a match; one of the staff, where to; ret 8): the
  // match an injury comes from
  def(0x007b2290, 2, 'none', (R, t, s, to) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s); to = u32(to);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: to });
    const c = caller(R, u32(E - 0xc), r);
    const w = (o, v) => m.w32(u32(to + o), v), g = o => m.u32(u32(t + o));
    m.w16(u32(to + 0xa), m.u16(u32(TODAY + 2)));
    m.w16(u32(to + 8), m.u16(TODAY));
    w(0xc, m.u32(u32(g(4) + 8)));
    r.ebx = u32(to + 0x10);
    c.A(0x00775000, r.ebx, g(4));
    w(0x1c, g(0x3c)); w(0x20, g(0x40)); w(0x24, 0);
    r.ebx = s;
    m.w8(u32(to + 0x28), c.A(0x007b2010, t, s));
    w(0x2c, s);
    w(0x38, g(0x64));
    const other = g(0x10);
    // the other side, and the goals: the other's, then its own
    const own = s === other;
    if (own) h('22f7');
    w(0x30, own ? g(0x18) : other);
    const late = m.i8(u32(t + (own ? 0x6a : 0x70))) > -1;
    if (late) h('232f');                                                    // untested
    const [p, q] = late ? [0x6a, 0x70] : [0x68, 0x6e];
    m.w8(u32(to + 0x34), m.u8(u32(t + (own ? p : q))));
    m.w8(u32(to + 0x35), m.u8(u32(t + (own ? q : p))));
  });
  def(0x00775000, 1, 'none', (R, t, a) => (u32(a) === 0 ? no(0x00775011) : R.m.w32(u32(t + 8), R.m.u32(u32(a + 8)))));
  // 007b2010 (thiscall on a match; one of its people; ret 4): how he and the
  // other side stand to each other (2 or 3 here)
  def(0x007b2010, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 8), r);
    const mine = () => m.u32(u32(t + 8)), g4 = m.u32(u32(t + 4));
    if (mine() === 0 || (g4 !== 0 && c.x(g4, 0x30) !== 0)) { h('2104'); return s !== m.u32(u32(t + 0x10)) ? 2 : 1; }   // untested
    r.edi = s;
    if (m.u8(u32(s + 0x24)) === 1) {
      // a national side: whose country the match is in
      h('203e');                                                            // untested
      save(R, u32(E - 8), 'ebx');
      c.esp = u32(E - 0xc);
      const land = m.u32(u32(mine() + 0x20)), o = m.u32(u32(t + 0x10));
      if (land !== 0 && (r.ebx = m.u32(u32(land + 0x20))) === c.A(0x0074d2f0, s)) return 1;
      if (land !== 0 && (r.esi = m.u32(u32(land + 0x20))) === c.A(0x0074d2f0, o === s ? m.u32(u32(t + 0x18)) : o)) return 2;
      return 3;
    }
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    let o = m.u32(u32(t + 0x10));
    if (o === s) { h('209a'); o = m.u32(u32(t + 0x18)); }
    r.ebp = o;
    if (mine() === c.A(0x0074f9c0, s)) {
      h('20ad');
      if (mine() === c.A(0x0074f9c0, o)) { h('20b9'); return s !== m.u32(u32(t + 0x10)) ? 2 : 1; }   // untested
    }
    const b = r.ebx = c.A(0x008b24f0, null);
    if (c.a(0x008b33a0, b, s, mine()) !== 0) { h('20e1'); return 1; }
    return lo(r.eax, c.a(0x008b33a0, b, o, mine()) !== 0 ? 2 : 3);
  });

  // 00769040 (thiscall on one of the staff; an injury; ret 4): in his record
  def(0x00769040, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a76a5b);
    m.w32(u32(E - 0x10), t);
    saveReg(R, S, 'esi');
    const rec = m.u32(u32(t + 0x2c));
    if (rec === 0) { done(); return no(0x00769060); }
    const eax = caller(R, S, regs(R, { esi: t })).A(0x00796ef0, rec, x);
    done();
    return eax;
  });
  def(0x00796ef0, 1, 'u32', (R, t, x) => {
    const E = R.sp;
    x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    if (x === 0) return eaxIn(R);                                           // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: x }));
    const k = c.X(u32(t + 4), 4, x);
    R.m.w8(x, k);
    return k;
  });

  // 007a7420 (thiscall on a club; none): is its 007a7360 after today
  def(0x007a7420, 0, 'u8', (R, t) => {
    const S = u32(R.sp - 8), c = caller(R, S, regs(R, {}));
    const d = c.A(0x007a7360, t, S);
    return lo(d, after(R.m, u32(d + 4), TODAY) ? 1 : 0);
  });

  // 0076a8c0 (thiscall on one of the staff; a byte; ret 4): added to +0x85,
  // held between what +0x14 and +0x16 leave
  def(0x0076a8c0, 1, 'none', (R, t, a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    m.w8(u32(t + 0x85), m.u8(u32(t + 0x85)) + a);
    const v = m.i8(u32(t + 0x85)), now = m.i16(u32(t + 0x14)), top = m.i16(u32(t + 0x16));
    const part = f64(m, 0x00ae5260);
    if (v > 0) {
      h('76a8db');
      if (v + now > top) m.w8(u32(t + 0x85), m.u8(u32(t + 0x16)) - m.u8(u32(t + 0x14)));           // untested
      m.w32(u32(E + 4), m.i8(u32(t + 0x85)));
      if (i32(m.u32(u32(E + 4))) > now * part) m.w8(u32(t + 0x85), ftolAt(R, u32(E - 4), 0x0076a923, now * part));   // untested
    } else if (v < 0) {
      m.w32(u32(E + 4), -v);
      if (now * part < -v) m.w8(u32(t + 0x85), ftolAt(R, u32(E - 4), 0x0076a964, now * f64(m, 0x00bf8d20)));          // untested
    }
  });

  // 006a1dc0 (thiscall on the squad manager; one of the staff's person; ret
  // 4): his club looks for someone in his place
  def(0x006a1dc0, 1, 'none', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a6b668);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'ebp');
      const r = regs(R, { ebp: 0, ebx: t });
      const c = caller(R, u32(E - 0x24), r);
      const list = u32(S + 0x10);
      m.w32(u32(list + 4), 0); m.w16(u32(list + 8), 0); m.w32(list, 0x00af5db4); m.w16(u32(list + 0xc), 0);
      m.w32(u32(E - 4), 0);
      const part = c.A(PART, null, m.u8(0x00d0d309));
      if (part === 0) return no(0x006a1e0c);
      if (c.a(0x006e02b0, part) === 0) return no(0x006a1e1b);
      save(R, u32(E - 0x24), 'esi', 'edi');
      c.esp = S;
      r.esi = s;
      c.A(0x0067b6f0, t, s, list, 1);
      r.edi = 0;
      for (let i = 0; i16(i) < m.i16(u32(list + 8)); r.edi = u32(++i)) {    // untested
        const x = c.X(list, 0x24, i);
        c.A(0x006a1840, t, m.u32(u32(x + 8)), m.u32(u32(vb(m, s, 4) + 8)), 0x12, NONE);
      }
      const X = slot => c.X(vb(m, s, 4), slot);
      if (X(0x98) !== 0) c.A(0x006a1840, t, m.u32(u32(X(0x98) + 8)), NONE, 0x12, NONE);
      const p = m.u32(u32(list + 4));
      m.w32(list, 0x00af5db4);
      if (p !== 0) { h('6a1edd'); c.esp = u32(S + 8); c.A(FREE, null, p); m.w32(u32(list + 4), 0); }
      m.w16(u32(list + 8), 0);
      m.w16(u32(list + 0xc), 0);
      m.w32(list, 0x00ab5f78);
    } finally { done(); }
  });

  // 0060ae40 (thiscall on the injury manager; one of the staff, his injury,
  // two flags; ret 0x10): the news of an injury, to his club, his national
  // side and, when it is a long one, his room mates
  def(0x0060ae40, 4, 'none', (R, t, s, x, a2, a3) => {
    const m = R.m, E = R.sp, S = u32(E - 0x12c);
    s = u32(s); x = u32(x);
    const done = seh(R, E, 0x00a671f2);
    try {
      save(R, u32(E - 0x11c), 'ebx', 'esi');
      if (s === 0 || x === 0) return;                                       // untested
      saveReg(R, u32(E - 0x128), 'ebp');
      const r = regs(R, { esi: s, ebx: 0 });
      const c = caller(R, u32(E - 0x128), r);
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
      const msg = u32(S + 0x58), state = u32(E - 4);
      const P = () => vb(m, s, 4), X = (slot, ...a) => c.X(P(), slot, ...a), whole = () => i16(c.A(0x007723d0, x, 0));
      const finish = () => {
        m.w32(u32(S + 0x100), DATE_VT);
        m.w32(u32(S + 0x5c), 0x00bf3118);
        m.w32(u32(S + 0x58), 0x00bf3124);
        m.w32(state, NONE);
        c.A(0x004b33e0, msg);
      };
      c.A(0x00609360, msg);
      m.w32(state, 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      wd(0x50, news);
      const club = r.ebp = X(0x90);
      wd(0x38, 0); wb(0x30, 0); wb(0x3c, 0); wb(0x2c, 0); wb(0x4c, 0);
      wd(0x40, 0); wb(0x34, 0); wb(0x20, 0);
      const plans = c.A(PART, null, m.u8(0x00d0d315));
      wd(0x1c, plans);
      wd(0x54, c.under([m.u8(0x00d0d315)], () => c.A(PART, null, m.u8(0x00d0d310))));
      if ((X(0x154) & 0xff) === 0) wb(0x30, c.A(0x0067e030, s, X(0x90)));
      saveReg(R, S, 'edi');
      c.esp = S;
      if ((r.edi = c.A(0x00643390, P())) !== 0) {
        // someone he is at odds with: a word of theirs now and then
        h('60af4d');
        if ((m.u8(u32(r.edi + 0x10)) & 8) !== 0 && (m.u8(u32(P() + 0x10)) & 8) !== 0
          && (c.A(0x00643410, P(), r.edi) & 0x78000) !== 0 && c.A(0x00982790, 0x00eee510, 0x19) === 0) {
          h('60afa1');                                                      // untested from here
          const he = r.edi, inj = () => m.u32(u32(x + 4)), out = u32(S + 0x10);
          if (whole() <= 0xe && whole() >= 4 && inj() !== 0 && c.a(0x00608670, null, inj()) !== 0) {
            if (c.A(0x00982790, 0x00eee510, 6) !== 0 && (X(0x1a4, he) & 0xff) === 0) { h('60b01c'); wb(0x4c, 1); wd(0x38, he); }
            else if ((X(0x1a4, he) & 0xff) === 0) {
              // the two had a fight: each thinks less of the other, and a
              // word with each of them about the club
              h('60b047');
              wb(0x2c, 1); wd(0x38, he);
              X(0x1c0, he, 0x64, 0);
              const q = c.under([0x64, 0], () => c.A(0x007ce5c0, P()));
              c.X(he, 0x1c0, q, 0x64, 0);
              // (whether the whole ends there)
              const word = (whom, man, staff) => {
                if (whom() === 0) return false;
                const j = r.ebx = c.X(man(), 0xe4, club);
                if (j === 0) return false;
                h(staff ? '60b176' : '60b0bf');
                c.A(0x00764ef0, j, 0x800, 0);
                c.A(0x0052c560, j, u32(-0x32));
                m.w8(out, 0);
                c.A(0x007636e0, j, staff ? c.under([out], () => c.A(0x00722050, he)) : s, out);
                if (m.i8(out) < 0) return true;
                const e = c.X(man(), 0xa4, m.u32(out));
                if (e === 0) return true;
                m.w8(e, 0x10);
                return false;
              };
              const side = () => vb(m, c.A(0x00722050, he), 4);
              if (word(() => X(0xe4, club), P, false)
                || word(() => (c.A(0x00722050, he) !== 0 ? c.X(he, 0xe4, club) : 0), side, true)) {
                h('60b118');
                return finish();
              }
            }
          }
        }
      }
      r.edi = DATE_VT;
      const boss = () => m.u32(u32(club + 0x30));
      if (club !== 0 && m.u32(u32(club + 0x1c)) !== 0 && c.a(0x007a7420, m.u32(u32(club + 0x1c))) !== 0) {
        if (boss() !== 0 && c.x(boss(), 0x1c, 1) !== 0) {
          h('60b229');
          const next = u32(S + 0x24), today = u32(S + 0x14);
          noDate(m, next);
          m.w8(state, 1);
          c.X(boss(), 0xe8, next, NONE);
          m.w32(today, DATE_VT);
          m.w16(u32(today + 4), m.u16(TODAY)); m.w16(u32(today + 6), m.u16(u32(TODAY + 2)));
          m.w8(state, 2);
          const gap = i8(c.A(DAYS, next, today));
          r.ebx = x;
          wb(0x34, gap);
          m.w8(state, 1);
          if (gap >= 3) {
            h('60b2a2');
            wd(0x10, gap);
            w64(m, u32(S + 0x14), gap);
            const within = k => { const n = whole(); wd(0x10, n); return f64(m, u32(S + 0x14)) * f64(m, k) < n; };
            if (within(0x00ab6d30)) { h('60b2d8'); wb(0x20, 1); }
            else if (within(0x00adc648)) { h('60b311'); wb(0x20, 2); }
            else { const n = within(0x00beda10); wb(0x20, n ? 3 : 4); h('60b338' + n); }
          }
          m.w8(state, 0);
        } else r.ebx = x;
      } else {
        r.ebx = x;
        if (b(0x30) !== 0 && whole() >= 7 && whole() <= 0x28) {
          h('60b38b');
          wd(0x40, c.A(0x00629040, plans, c.under([club], () => c.A(0x007723d0, x, 0)), club));
        }
      }
      const plain = b(0x30) === 0 && u32(a3) === 0;
      if (d(0x40) === 0 && b(0x34) === 0 && !plain) {
        h('60b3e3');
        wb(0x3c, c.A(0x00624d70, plans, club));
        if (club !== 0 && boss() !== 0 && c.x(boss(), 0x1c, 1) !== 0) {
          h('60b413');                                                      // untested
          const his = r.edi = boss(), end = u32(S + 0x44), today = u32(S + 0x14), back = u32(S + 0x24);
          noDate(m, end);
          m.w8(state, 3);
          if (c.x(his, 0xec, end, NONE) !== 0) {
            const k = c.a(0x007b6e70, his, 1);
            r.ebx = lo(r.ebx, k);
            r.edi = DATE_VT;
            m.w32(today, DATE_VT);
            m.w16(u32(today + 4), m.u16(TODAY)); m.w16(u32(today + 6), m.u16(u32(TODAY + 2)));
            m.w8(state, 4);
            const q = c.A(0x009761a0, today, c.A(0x007723d0, x, 0));
            m.w32(back, DATE_VT);
            m.w16(u32(back + 4), m.u16(u32(q + 4))); m.w16(u32(back + 6), m.u16(u32(q + 6)));
            m.w8(state, 5);
            if (k !== 4 && c.a(0x00461390, back, end) !== 0 && i32(c.A(DAYS, end, back)) > 0x2d) { h('60b4e0'); wb(0x3c, 0); }
            r.ebx = x;
          }
          m.w8(state, 0);
        }
      }
      wb(0x1c, 0);
      if (club !== 0 && m.u32(u32(club + 0x20)) === 0) { h('60b519'); wb(0x1c, 1); }
      if ((a2 & 0xff) === 0) {
        h('60b529');                                                        // untested
        const k = m.u32(u32(x + 4));
        if (u32(a3) === 0 && k !== 0 && m.u8(u32(k + 0x2d)) !== 0xc) return finish();
      }
      const inj = r.edi = m.u32(u32(x + 4));
      const rest = [club, u32(a3), d(0x38), d(0x30), d(0x3c), d(0x2c), d(0x4c), d(0x40), d(0x20), d(0x34), d(0x1c)];
      const n = c.under(rest, () => c.A(0x007723d0, x, 0));
      const who = c.under([inj, n, ...rest], () => c.A(0x007ce5c0, P()));
      c.A(0x0055d060, msg, who, inj, n, ...rest);
      // (at a club of somebody's every one, by the days still to go)
      const ours = club !== 0 && c.a(0x0074ecf0, club, 1) !== 0;
      if (ours) h('60b5b6');
      if (ours || whole() >= 5) {
        let long = (ours ? i16(c.X(s, 0x24)) : whole()) > 0x3c;
        r.ebx = lo(x, long ? 2 : 1);
        r.edi = news;
        const mark = v => { wb(0x76, b(0x76) | 8); wb(0x74, v); wb(0x75, 2); };
        if (b(0x2c) !== 0) { h('60b5ec'); mark(0xfd); long = false; r.ebx = lo(x, 6); }   // untested
        c.A(0x0064fd50, news, msg, club, 0);
        if (b(0x2c) !== 0) mark(0xff);
        if (club !== 0 && boss() !== 0 && c.A(0x007ce5c0, P()) !== 0) {
          const q = c.under([club], () => c.A(0x007ce5c0, P()));
          if (c.a(0x00679590, d(0x54), q, club) !== 0 && long) {
            h('60b668');
            const z = r.ebp = boss();
            c.A(0x006501d0, news, msg, z, NONE);
          }
        }
        if (X(0x84) !== 0) {
          h('60b692');
          const q = c.under([0], () => X(0x84));
          c.A(0x0064fd50, news, msg, q, 0);
        }
        if (long) {
          h('60b6ba');
          const q = c.under([0xa], () => c.A(0x007ce5c0, P()));
          c.A(0x0064fed0, news, msg, q, 0xa);
        }
      } else h('60b5cc');
      finish();
    } finally { done(); }
  });
  // 00608670 (cdecl; a kind of injury; al): one of those a fight can end in
  let FIGHT = null;      // the numbers its 30 comparisons hold
  def(0x00608670, 1, 'u8', (R, t, inj) => {                                  // untested
    const E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(inj) }));
    FIGHT = FIGHT || new Set(imms(0x0060867e, 0x10, 20).concat(imms(0x006087ba, 0xc, 10)));
    return +FIGHT.has(c.X(inj, 8));
  });

  // 0055d060 (thiscall on that message; what it tells; ret 0x38)
  def(0x0055d060, 14, 'none', (R, t, who, inj, n, club, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); club = u32(club);
    saveReg(R, S, 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    const w = (o, v) => m.w32(u32(t + o), v), w8 = (o, v) => m.w8(u32(t + o), v), g = o => m.u32(u32(t + o));
    w(0x60, inj); w(0x58, who); m.w16(u32(t + 0x64), n);
    c.A(0x0042e010, u32(t + 0x20), t, who, 0x696e6a72);
    const nat = () => c.A(0x007220f0, g(0x58));
    if (g(0x58) !== 0 && nat() !== 0 && c.X(nat(), 0x80) !== 0) {
      const y = nat();
      const q = c.under([u32(S + 4)], () => c.X(y, 0x80));
      m.w16(u32(t + 0x6c), m.u16(u32(c.A(0x0071e9d0, q, u32(S + 4)) + 4)));
    }
    w(0x78, a6); w8(0x71, a7); w8(0x74, a8); w8(0x73, a9);
    w(0x80, club); w(0x7c, a5); w8(0x72, a10);
    if (u32(a5) === 0) w8(0x70, 1);
    w(0x84, 0);
    if (club !== 0) w(0x84, c.A(0x0074f9c0, club));
    if (g(0x84) === 0) { h('d137'); w(0x84, c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56)); }
    if (g(0x58) !== 0 && g(0x80) !== 0 && c.A(0x0074d2e0, g(0x80)) !== 0) c.A(0x0042f0d0, u32(t + 0x88), g(0x58));
    if (u32(a11) !== 0) {
      // the match he misses (00629040's record)
      h('d17e');
      const x = o => u32(u32(a11) + o), at0 = o => u32(t + o);
      m.w16(at0(0xae), m.u16(x(0xe))); m.w16(at0(0xac), m.u16(x(0xc)));
      m.w8(at0(0xb0), m.u8(x(0x10)));
      m.w32(at0(0xa0), m.u32(x(0)));
      m.w8(at0(0xb1), m.u8(x(0x11))); m.w8(at0(0xa4), m.u8(x(4)));
      m.w32(at0(0xb4), m.u32(x(0x14)));
    }
    w(0xb8, 0);
    if (g(0x80) !== 0 && m.u32(u32(g(0x80) + 0x30)) !== 0) w(0xb8, m.u32(u32(g(0x80) + 0x30)));
    w8(0xbc, a13); w8(0xbd, a12); w8(0xbe, a14);
    if (g(0x58) !== 0) w8(0xbf, c.X(g(0x58), 0x28, 0));
  });
  def(0x0042e010, 3, 'none', (R, t, msg, who, what) => {
    const m = R.m;
    if (u32(who) === 0) return;                                             // untested
    m.w32(u32(t + 0x28), what);
    m.w8(u32(t + 0x30), 1);
    m.w32(u32(t), who);
    m.w8(u32(t + 0x36), 0xfd);
  });
  def(0x0042df30, 0, 'none', (R, t) => {
    R.m.w32(u32(t + 0x1c), DATE_VT);
    R.m.w32(u32(t + 0x14), DATE_VT);
    caller(R, u32(R.sp + 4), regs(R, {})).A(0x0097acb0, u32(t + 8));        // a jump
  });

  // 00629040 (thiscall on the managers' plans; days, the club; ret 8): what
  // a manager played by a person is told: the match of those days his club
  // may miss the man in; nothing for the others (what it takes from the heap
  // stays there)
  def(0x00629040, 2, 'u32', (R, t, days, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    club = u32(club);
    const done = seh(R, E, 0x00a68858);
    try {
      save(R, u32(E - 0x30), 'ebp', 'edi');
      m.w32(u32(S + 0x10), t);
      if (club === 0) return 0;                                             // untested
      save(R, u32(E - 0x38), 'ebx', 'esi');
      const r = regs(R, { ebp: club, edi: 0 });
      const c = caller(R, S, r);
      const part = m.u8(0x00d0d30c);
      r.ebx = c.A(PART, null, part);
      r.esi = 0x76c;
      m.w16(u32(S + 0x22), 0x76c); m.w16(u32(S + 0x20), 0); m.w32(u32(S + 0x1c), 0x00add61c); m.w8(u32(S + 0x24), 0);
      m.w32(u32(E - 4), 0);
      const x = c.under([part], () => c.A(NEW, null, 0x18));
      if (x !== 0) {
        m.w16(u32(x + 0xc), 0); m.w32(u32(x + 8), DATE_VT); m.w16(u32(x + 0xe), 0x76c);
        m.w32(x, 0); m.w32(u32(x + 0x14), 0);
        for (const o of [4, 0x10, 0x11]) m.w8(u32(x + o), 0);
        r.edi = x;
      }
      const who = r.esi = m.u32(u32(club + 0x30));
      m.w32(u32(S + 0x18), who);
      if (who === 0 || c.x(who, 0x1c, 1) === 0) return 0;
      h('90ed');                                                            // untested from here
      const state = u32(E - 4), from = u32(S + 0x1c), to = u32(S + 0x28), today = u32(S + 0x10);
      m.w16(u32(from + 6), m.u16(u32(TODAY + 2))); m.w16(u32(from + 4), m.u16(TODAY)); m.w8(u32(from + 8), m.u8(u32(TODAY + 4)));
      c.A(0x00995c20, from, to, m.u32(u32(E + 4)));
      const part8 = m.u32(u32(r.ebx + 8));
      m.w8(state, 1);
      const rest = [from, to, 0, who, club, 0, NONE, NONE];
      const own = c.under(rest, () => c.A(0x007ce5c0, part8));
      const l = r.ebx = c.A(0x007d9ec0, own, ...rest);
      if (l === 0) { h('9328'); return 0; }
      const end = () => { c.A(0x004684b0, l); c.A(0x009740b0, null, l); };
      m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
      for (;;) {
        const node = m.u32(u32(l + 0xc));
        if (node === 0) break;
        const e = m.u32(node);
        m.w32(u32(E + 8), e);
        m.w32(u32(l + 0xc), m.u32(u32(node + 4)));
        if (e === 0) break;
        let o = m.u32(u32(e + 0x10));
        if (o === club) o = m.u32(u32(e + 0x18));
        r.esi = o;
        if (o === 0) { h('918e'); continue; }
        const k = c.a(0x00628c60, t, club, o);
        const near = c.a(0x0074ecc0, club, o) === 0x64;
        if (k !== 1 && k !== 2 && !near) { h('9160'); continue; }
        m.w32(x, o);
        const other = () => { r.esi = c.A(0x0074faf0, o); return +(c.A(0x0074faf0, club) !== r.esi); };
        const v = k === 2 ? (near ? 1 + other() : 3) : k === 1 ? (near ? 4 + other() : 6) : 7 + other();
        h('91d1.' + v);
        m.w8(u32(x + 4), v);
        m.w32(today, DATE_VT);
        m.w16(u32(today + 4), m.u16(TODAY)); m.w16(u32(today + 6), m.u16(u32(TODAY + 2)));
        r.ebp = e;
        r.esi = u32(e + 0x24);
        m.w8(state, 2);
        const gap = i8(c.A(DAYS, r.esi, today)), n = m.i16(u32(E + 4));
        m.w8(state, 1);
        m.w32(u32(E + 4), gap);
        const share = n > f64(m, 0x00ab6d30) * gap ? 1 : n > f64(m, 0x00adc648) * gap ? 2 : 3;
        h('92cd.' + share);
        m.w8(u32(x + 0x10), share);
        m.w16(u32(x + 0xe), m.u16(u32(e + 0x2a))); m.w16(u32(x + 0xc), m.u16(u32(e + 0x28)));
        m.w32(u32(x + 0x14), m.u32(u32(e + 8)));
        m.w8(u32(x + 0x11), c.A(0x007b6e70, m.u32(u32(S + 0x18)), 0));
        end();
        return x;
      }
      h('9318');
      end();
      return 0;
    } finally { done(); }
  });

  // 00624d70 (thiscall on the managers' plans; a club; ret 4): for the club
  // of a person who plays: what a man missing means to it (1 or 2, 0 nothing
  // much), by the place it has, the place it was given and the board
  def(0x00624d70, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10c);
    club = u32(club);
    const done = seh(R, E, 0x00a684fb);
    try {
      save(R, u32(E - 0xfc), 'ebx', 'ebp', 'esi', 'edi');
      if (club === 0) return 0;                                             // untested
      const r = regs(R, { edi: club, ebp: u32(t) });
      const c = caller(R, S, r);
      const plan = r.esi = c.A(PART, null, m.u8(0x00d0d314));
      const own = u32(S + 0x18), state = u32(E - 4);
      c.A(0x0041e050, own);
      m.w32(state, 0);
      c.A(0x0041c5c0, own, club);
      const land = () => c.A(0x0074d2e0, club);
      if (plan !== 0 && land() !== 0) {
        const f = r.esi = c.A(0x00612b10, plan, land());
        if (f !== 0 && m.u32(u32(club + 0x30)) !== 0) {
          const k = m.i8(u32(S + 0x53));
          const end = v => { r.ebx = v; m.w32(state, NONE); return lo(c.A(0x00420ef0, own), v); };
          const lim = (v, o) => i8(c.A(0x0041c840, f, v, m.u32(u32(S + o))));
          const top = q => q === 0 || q === 3 || q === 0xb, low = q => q === 5 || q === 6;
          const holds = q => (top(q) ? lim(0, 0x50) <= 0 && lim(0, 0x51) !== 0 : !low(q) || (lim(5, 0x50) !== 0 && lim(5, 0x51) >= 0));
          const kind = q => (top(q) ? 1 : low(q) ? 2 : 0);
          m.w8(u32(S + 0x12), kind(k));
          if (holds(k)) {
            h('4e8c');
            const boss = () => m.u32(u32(club + 0x30));
            if (boss() !== 0 && c.x(boss(), 0x1c, 1) !== 0) {
              h('4ea6');                                                    // untested
              const a = c.a(0x007b6e70, boss(), 0);
              r.ebx = lo(r.ebx, a);
              m.w8(u32(S + 0x13), a);
              m.w8(u32(S + 0x14), c.A(0x007b7030, boss()));
              if (a === 1) { h('4f4e'); return end(kind(k)); }
              const k2 = m.i8(u32(S + 0x52));
              if (holds(k2)) {
                h('4f40');
                r.ebx = lo(r.ebx, kind(k2));
                if (a === 2) {
                  if (kind(k) === kind(k2)) return end(kind(k));
                  h('4f68');
                  const copy = u32(S - 0xec);
                  m.w32(u32(S - 4), m.u32(u32(S + 0x14)));
                  m.w32(u32(S + 0x14), copy);
                  c.esp = copy;
                  c.A(0x00624c40, copy, own);
                  const v = c.a(0x0061e9d0, r.ebp);
                  c.esp = S;
                  return end(v);
                }
                if (a === 3 || a === 4) { h('4f92'); return end(kind(k2)); }
              }
            }
          }
        }
      }
      m.w32(state, NONE);
      return lo(c.A(0x00420ef0, own), 0);
    } finally { done(); }
  });
  // 00624c40 (thiscall on room for that picture of a club; the one to copy;
  // ret 4): the bytes between its fields are not copied
  def(0x00624c40, 1, 'u32', (R, t, from) => {                                // untested
    const m = R.m;
    t = u32(t); from = u32(from);
    const b = o => m.w8(u32(t + o), m.u8(u32(from + o))), w = o => m.w16(u32(t + o), m.u16(u32(from + o))), d = o => m.w32(u32(t + o), m.u32(u32(from + o)));
    b(0);
    for (const o of [4, 8, 0xc, 0x10, 0x1c, 0x24, 0x2c, 0x34, 0x4c, 0x50]) d(o);
    for (const o of [0x14, 0x15, 0x16, 0x17, 0x18, 0x20, 0x28, 0x30, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x44, 0x45, 0x48, 0x49, 0x4a, 0x4b, 0x54, 0x55]) b(o);
    for (const o of [0x40, 0x42, 0x46]) w(o);
    // (00a401fc: two rows of two, each by 00621dc0)
    for (const row of [0x58, 0xa0]) {
      for (const at of [row, row + 0x24]) {
        b(at); d(at + 4);
        m.w32(u32(t + at + 8), 0x00ab5410);
        w(at + 0xc); d(at + 0x10); d(at + 0x14); b(at + 0x18); b(at + 0x19);
        m.w32(u32(t + at + 0x1c), DATE_VT);
        w(at + 0x20); w(at + 0x22);
      }
    }
    return t;
  });
  // 0061e9d0 (thiscall, its object not used; that picture by value, a flag;
  // ret 0xec): by its bytes +0x3b and +0x3a. Y: 1 with the flag, else 0; N:
  // 1 without; y, n: the same with 2
  const missed = (a, b) => {
    const none = b === 0 || b === 0xb;
    if (a === 0) return none || b === 3 || b === 0xa || b === 4 ? 1 : b === 7 ? 'N' : 0;
    if (a === 3) return none || b === 3 ? 1 : b === 0xa ? 'N' : 0;
    if (a === 4) return b === 0 ? 1 : b === 0xb ? 'Y' : b === 5 ? 'y' : 0;
    if (a === 5) return b === 4 ? 'n' : b >= 5 && b <= 7 ? 2 : 0;
    if (a === 6) return b === 7 ? 'n' : b === 6 || b === 5 ? 2 : 0;
    if (a === 7) return b === 0 ? 'Y' : b === 6 ? 'y' : b === 5 ? 2 : 0;
    if (a === 0xa) return none ? 1 : b === 3 ? 'Y' : 0;
    if (a === 0xb) return none || b === 3 || b === 0xa ? 1 : b === 4 ? 'N' : 0;
    return 0;
  };
  def(0x0061e9d0, 59, 'u8', (R) => {                                         // untested
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a68518);
    try {
      const flag = m.u8(u32(E + 0xec)) !== 0;
      const v = missed(m.u8(u32(E + 0x3f)), m.u8(u32(E + 0x3e)));
      h('e9d0.' + v);
      const al = v === 'Y' ? +flag : v === 'N' ? +!flag : v === 'y' ? 2 * flag : v === 'n' ? 2 * !flag : v;
      return lo(caller(R, u32(E - 0xc), regs(R, {})).A(0x00420ef0, u32(E + 4)), al);
    } finally { done(); }
  });
  def(0x0041c5c0, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, u32(E - 0xc), 'ebp', 'esi');
    if (club === 0) return no(0x0041c5cf);
    saveReg(R, u32(E - 0x18), 'edi');
    const r = regs(R, { ebp: club, esi: t });
    const c = caller(R, u32(E - 0x18), r);
    m.w32(u32(t + 8), club);
    m.w32(u32(t + 4), 0);
    m.w32(u32(t + 4), c.A(0x0074d2e0, club));
    const who = r.edi = m.u32(u32(club + 0x30));
    m.w32(u32(t + 0xc), who);
    if (who === 0 || c.x(who, 0x1c, 1) === 0) return lo(r.eax, 0);
    // the club in the table of its competition: the places it plays for
    const b = (o, v) => m.w8(u32(t + o), v), U = (p, o) => m.u8(u32(p + o)), w16 = (o, v) => m.w16(u32(t + o), v);
    m.w32(u32(t + 0x4c), m.u32(u32(who + 0xb0)));
    b(0x4b, c.x(who, 0x48));
    const stage = c.X(who, 0x110, club);
    if (stage === 0) { h('c5f8'); return lo(r.eax, 0); }
    saveReg(R, u32(E - 0x1c), 'ebx');
    c.esp = u32(E - 0x1c);
    const row = r.ebx = c.A(0x007c3e50, stage, club, 0);
    if (row === 0) { h('c643'); return lo(r.eax, 0); }                      // untested
    const man = c.A(0x0074f5b0, club, 1);
    r.ebp = 0;
    m.w32(u32(t + 0x10), man === 0 ? 0 : vb(m, man, 4));
    b(0x14, 0);
    const own = m.u32(u32(t + 4));
    const money = own !== 0 ? m.u32(u32(own + 0xd0)) : 0;
    if (money !== 0) { h('c684'); b(0x15, c.X(money, 0x18)); } else b(0x15, 0);
    const OUT = u32(E - 0xc), COUNT = u32(E + 4), POINTS = 0xcc;
    c.X(who, POINTS, NONE, 0, COUNT);
    b(0x44, U(row, 6)); b(0x18, U(row, 9)); b(0x28, U(row, 7)); b(0x30, U(row, 8));
    const teams = m.i8(COUNT), I8 = o => m.i8(u32(t + o));
    if (I8(0x30) < 0 || I8(0x30) >= teams) { h('c6ca'); b(0x30, teams - 1); }   // untested
    if (I8(0x28) >= teams) { h('c6d6'); b(0x28, teams - 1); }               // untested
    if (U(t, 0x18) === 0xff) { h('c6e4'); if (U(t, 0x28) === 0xff) b(0x28, 0); b(0x18, U(t, 0x28)); }
    else if (I8(0x18) >= teams) { h('c6f7'); b(0x18, teams - 1); }               // untested
    // the points and matches at those places
    for (const [at_, pts, played] of [[0x18, 0x1c, 0x3a], [0x28, 0x2c, 0x38], [0x30, 0x34, 0x39], [0x44, 0x24, 0x3b]]) {
      c.X(who, POINTS, U(t, at_), OUT, COUNT);
      b(played, U(E, -4));
      m.w32(u32(t + pts), m.u32(u32(E - 8)));
    }
    b(0x3c, U(row, 0xa)); b(0x3d, 3); b(0x3e, 2);
    w16(0x40, own !== 0 ? (h('c7b1'), c.A(0x00754570, own)) : 0);
    b(0x45, U(t, 0x3b)); b(0x49, U(t, 0x3b)); w16(0x42, 0x1388); w16(0x46, 0x1388); b(0x48, U(t, 0x44)); b(0x4a, 0);
    m.w32(u32(t + 0x50), 0);
    for (const o of [0x54, 0x55, 0x16, 0x17]) b(o, 0);
    const past = own !== 0 ? m.u32(u32(own + 0x9c)) : 0, q = past !== 0 ? m.u32(u32(past + 0x88)) : 0;
    if (q !== 0) { h('c80e'); if (c.X(q, 8) !== 3) { h('c818'); b(0, 0); return 1; } }
    b(0, 1);
    return 1;
  });
  def(0x0041c840, 2, 'u8', (R, t, a, b) => {
    a &= 0xff; b &= 0xff;
    if (a === 0) return b !== 0 ? 1 : 0;
    if (a === 0xa) { h('c894'); return b === 3 || b === 0 || b === 0xb ? 0xff : 1; }
    if (a === 4) { h('c8ad'); return b === 3 || b === 0 || b === 0xa || b === 0xb ? 0xff : 0; }
    if (a === 7) { h('c8bd'); return [3, 0, 4, 0xa, 0xb].includes(b) ? 0xff : 0; }
    if (a === 5) { h('c8e9'); return [3, 0, 4, 7, 6, 0xa, 0xb].includes(b) ? 0xff : 0; }
    if (a === 3) { h('c858'); return b === 3 ? 0 : b !== 0 ? 1 : 0xff; }
    if (a === 0xb) { h('c874'); return b === 3 || b === 0 ? 0xff : b !== 0xb ? 1 : 0; }
    if (a === 6) { h('c8d1'); return [3, 0, 4, 7, 0xa, 0xb].includes(b) ? 0xff : 0; }
    return 0;
  });
  def(0x00420ef0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a41e86);
    saveReg(R, S, 'esi');
    m.w32(u32(S + 4), t);
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    m.w32(u32(E - 4), 0);
    c.A(0x00a3ffce, null, u32(t + 0xa0), 0x24, 2, 0x0041c5b0);
    m.w32(u32(E - 4), NONE);
    r.esi = u32(t + 0x58);
    c.A(0x00a3ffce, null, r.esi, 0x24, 2, 0x0041c5b0);
    done();
    return r.eax;
  });

  // 00623ad0 (thiscall on the managers' plans; one of the staff, ..., the
  // number of the injury, the injury; ret 0x10): a word to his club about a
  // long one; none of its texts was reached
  def(0x00623ad0, 4, 'none', (R, t, s, a2, id, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x98);
    s = u32(s); x = u32(x);
    const done = seh(R, E, 0x00a68630);
    try {
      saveReg(R, u32(E - 0x8c), 'esi');
      if (s === 0) return;                                                  // untested
      saveReg(R, u32(E - 0x90), 'ebx');
      if (x === 0) return;                                                  // untested
      save(R, u32(E - 0x90), 'ebp', 'edi');
      const r = regs(R, { esi: s, ebx: x });
      const c = caller(R, S, r);
      const wd = (o, v) => m.w32(u32(S + o), v);
      const X = (slot, ...a) => c.X(vb(m, s, 4), slot, ...a);
      const age = i8(X(0x28, 0));
      m.w8(u32(S + 0x13), age);
      const news = r.ebp = c.A(PART, null, m.u8(0x00d0d30e));
      const club = r.edi = X(0x98);
      if (news === 0 || club === 0) return;                                 // untested
      const rec = c.A(0x00769100, s);
      wd(0x14, rec);
      if (rec === 0) return no(0x00623b66);
      const last = () => c.A(0x007854e0, rec);
      if (last() !== 0 && m.u32(u32(last() + 8)) === u32(id)) {
        // the same injury again: sometimes a word about it
        h('623b99');
        const times = () => i8(c.A(0x00785280, rec)), t0 = i8(a2);
        if (t0 >= 0 && times() > 1) {
          h('623bb9');
          r.ebx = u32(Math.max(0xc8 - m.i16(u32(m.u32(u32(x + 4)) + 0x30)), 5));
          if (t0 > 0) r.ebx = u32(div(r.ebx, t0));
          const a = c.A(0x00982790, 0x00eee510, times() + 0xa);
          const b = c.A(0x00982790, 0x00eee510, r.ebx);
          wd(0x14, a);
          if (i32(a) > i32(b)) {
            h('623c28');
            const M = u32(S + 0x50);
            c.A(0x006219d0, M);
            r.ebx = x;
            m.w32(u32(E - 4), 0);
            c.A(0x0055d3e0, M, vb(m, s, 4), club, m.u32(u32(x + 4)), 1, 3);
            c.A(0x0064fe90, news, M, club, 0);
            m.w8(u32(S + 0x7d), 0);
            c.A(0x0064ffd0, news, M, c.under([5, 0], () => c.A(0x007ce5c0, vb(m, s, 4))), 5, 0);
            if (c.A(0x00722030, vb(m, s, 4)) !== 0) {
              h('623ca7');
              m.w32(u32(S + 0x18), 0x005a0058); m.w32(u32(S + 0x1c), 0);
              c.A(0x00761e90, c.under([u32(S + 0x18)], () => c.A(0x00722030, vb(m, s, 4))), u32(S + 0x18));
            }
            m.w32(u32(E - 4), NONE);
          }
          r.ebx = x;
        }
      }
      const half = () => i16(c.A(0x007724a0, x, 0));
      const word = (how, state) => {
        const M = u32(S + 0x50), who = () => vb(m, s, 4);
        h('623d6a');                                                        // untested
        c.A(0x006219d0, M);
        m.w32(u32(E - 4), state);
        c.A(0x0055d3e0, M, who(), club, m.u32(u32(x + 4)), 1, how);
        c.A(0x0064fe90, news, M, club, 0);
        m.w8(u32(S + 0x7d), 0);
        c.A(0x0064ffd0, news, M, c.under([5, 0], () => c.A(0x007ce5c0, who())), 5, 0);
        if (c.A(0x00722030, who()) !== 0) {
          m.w32(u32(S + 0x18), 0x005a0058); m.w32(u32(S + 0x1c), 0);
          c.A(0x00761e90, c.under([u32(S + 0x18)], () => c.A(0x00722030, who())), u32(S + 0x18));
        }
        m.w32(u32(E - 4), NONE);
      };
      let told = false;
      for (const [over, room, less, state] of [[imm(0x00623cf7), imm(0x00623d1c), imm(0x00623d5c, 4), 1],
        [imm(0x00623e1b), imm(0x00623e3f, 4), imm(0x00623e82, 4), 2], [imm(0x00623f41), imm(0x00623f65, 4), imm(0x00623fa8, 4), 3]]) {
        if (age <= over) continue;
        h('623cfe' + over);
        wd(0x14, age);
        const most = i8(c.X(s, 0x100, 1)) - age + room;
        wd(0x18, most);
        if (half() <= most) continue;
        h('623d40');                                                        // untested
        if (i32(c.A(RAND, RNG, half())) > less - age) { word(2, state); told = true; break; }
      }
      if (!told && age < 0x1f && half() > 0x12c) {
        h('624080');                                                        // untested
        if (c.A(RAND, RNG, i8(c.X(s, 0x11c)) + 5) === 0) word(1, 4);
      }
      if (m.i8(u32(club + 0x60)) <= 0) return no(0x00624171);
      if (m.u32(u32(c.X(u32(club + 0x58), 0x24, 0) + 0x20)) !== 0) return;
      if (c.a(0x00754670, club, s) === 0) { h('624188'); return; }
      const n = c.A(0x00756250, club);
      wd(0x18, n);
      c.A(RAND, RNG, 4);
      // (what follows needs the draw + 9 to be negative)
    } finally { done(); }
  });

  // the value of a club's players its own (00752b10) times 00ae87d8
  const worth = (R, c, t, S, at0, ra) => {
    const m = R.m, own = c.A(0x00752b10, t, 0) || c.A(0x00752b10, t, 2);     // (the second: untested)
    m.w32(at0, own !== 0 ? m.i16(u32(own + 0x48)) : 0x5dc);
    return ftolAt(R, S, ra, m.i32(at0) * f64(m, 0x00ae87d8));
  };
  // 00754670 (thiscall on a club; one of the staff; ret 4): is he one of the
  // best it has
  def(0x00754670, 1, 'u8', (R, t, s) => {
    const E = R.sp, S = u32(E - 0xc), m = R.m;
    t = u32(t); s = u32(s);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    const k = worth(R, c, t, S, u32(S + 8), 0x007546b4);
    r.esi = s; r.edi = u32(k);
    // (the return addresses stay: 008176b0 copies one with a cup's round)
    const x = (ra, o, slot) => { c.ra(ra, 0); return c.X(o, slot); };
    if (s === 0 || (x(0x007546d2, vb(m, s, 4), 0x144) & 0xff) !== 0 || x(0x007546e0, s, 0x80) === 0) return 0;                  // untested
    if ((x(0x007546eb, s, 0x68) & 0xff) !== 0) { h('7546ed'); return 0; }
    if ((x(0x007546f6, s, 0x6c) & 0xff) !== 0) return 0;                    // untested
    if (i16(x(0x00754701, s, 0x10)) > i16(k)) return 1;
    h('75470e');
    return i16(x(0x00754715, s, 4)) * 0x32 > i16(k) ? 1 : 0;
  });
  // 00756250 (thiscall on a club; none): how many of those it has
  def(0x00756250, 0, 'u16', (R, t) => {
    const E = R.sp, S1 = u32(E - 0x1c), S = u32(E - 0x24), m = R.m;
    t = u32(t);
    save(R, u32(E - 0x14), 'ebx', 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, S1, r);
    m.w32(u32(E - 4), t);
    const k = worth(R, c, t, S1, u32(S1 + 0x14), 0x0075629a);
    const n = u32(S + 0x14), at0 = u32(S + 0x10);
    r.ebx = lo(r.ebx, 0);
    m.w32(n, 0);
    m.w8(at0, 0);
    m.w32(u32(S + 0x18), k);
    if (m.i8(u32(t + 0x60)) <= 0) return 0;                                 // untested
    save(R, S1, 'ebp', 'edi');
    c.esp = S;
    for (let i = 0; i8(i) < m.i8(u32(t + 0x60)); m.w8(at0, ++i)) {
      r.ebx = lo(r.ebx, i);
      r.esi = t;
      const team = r.edi = c.X(u32(t + 0x58), 0x24, m.u32(at0));
      m.w32(u32(S + 0x1c), team);
      if (team === 0) continue;                                             // untested
      r.ebp = 0;
      if (m.i16(u32(team + 0x64)) <= 0) { h('7562e1'); continue; }
      const list = r.ebx = u32(team + 0x5c);
      for (let j = 0; j < m.i16(u32(team + 0x64)); r.ebp = u32(++j)) {
        const p = r.esi = c.X(list, 0x24, j);
        if (p === 0) continue;                                              // untested
        // (what eax holds at each call: a word of it is left in the answer)
        const eax = v => { r.eax = v; return true; };
        if ((eax(m.u32(u32(p + 4))) && c.x(vb(m, p, 4), 0x144) !== 0) || (eax(m.u32(p)) && c.X(p, 0x80) === 0) || c.x(p, 0x68) !== 0 ||
          (eax(m.u32(p)) && c.x(p, 0x6c) !== 0)) continue;
        if (c.A(0x00722050, vb(m, p, 4)) === 0) continue;                   // untested
        const q = r.edi = c.A(0x00722050, vb(m, p, 4));
        const lim = () => m.i16(u32(S + 0x18));
        if (i16(c.X(p, 0x10)) > lim() || (r.eax = m.u32(p), i16(c.X(p, 4)) * 0x32 > lim())) {
          r.eax = m.u32(q);
          if (c.x(q, 0x20) !== 0) { h('756391'); m.w32(n, m.u32(n) + 1); }
        }
        r.edi = team;
      }
    }
    return lo16(r.eax, m.u16(n));
  });

  // 0080e380 (thiscall on the national sides' manager; one of the staff, the
  // injury, days; ret 0xc)
  def(0x0080e380, 3, 'none', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x54);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a7e048);
    try {
      save(R, u32(E - 0x44), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      const part = m.u8(0x00d0d30e);
      m.w32(u32(S + 0x14), c.A(PART, null, part));
      r.ebp = c.under([part], () => c.A(PART, null, m.u8(0x00d0d317)));
      r.esi = s;
      const side = r.edi = c.X(vb(m, s, 4), 0x84);
      if (side !== 0 && c.a(0x0078c690, side) !== 0) (node ? require('./game-day-mdx.js') : root.CMGameDayMdx).hurt(R, c, t, s, side, S, E);
    } finally { done(); }
  });

  def(0x007ce5d0, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x5e0)));
  // 008b24f0 (cdecl; none): the calendar's part (007ce5d0)
  def(0x008b24f0, 0, 'u32', R => {
    const E = R.sp, c = caller(R, E, regs(R, {}));
    const x = R.m.u32(u32(c.A(PART, null, R.m.u8(0x00d0d30c)) + 8));
    c.esp = u32(E + 4);                                                     // a jump
    return c.A(0x007ce5d0, x);
  });
  // 008b33a0 (thiscall; one of the staff, a club; ret 8): is he of it
  def(0x008b33a0, 2, 'u8', (R, t, s, club) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), u32(t));                            // its counter is the top byte of the slot
    save(R, u32(E - 4), 'ebx', 'esi');
    m.w8(u32(E - 1), 0);
    const r = regs(R, { esi: s });
    const c = caller(R, u32(E - 0xc), r);
    if (c.A(0x0074f9c0, s) === u32(club)) return 1;
    r.ebx = u32(club);
    save(R, u32(E - 0xc), 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    const own = r.ebp = c.A(0x0074f9c0, s);
    if (own === 0) return 0;                                                // untested
    // a ground two clubs share: is it, or the one it goes over to, that club's
    let g = own;
    for (let n = 0; g !== 0 && n < 4 && (m.u8(u32(g + 0x38)) & 0xc) !== 0; m.w8(u32(E - 1), ++n)) {
      h('33df');
      const at0 = r.edi = m.u32(0x00d54f24);
      let e = 0;
      for (let i = 0; i < m.i32(u32(m.u32(at0) + 8)); i++) {
        r.esi = i;
        const x = c.X(m.u32(at0), 0x24, i);
        if (m.u32(u32(x + 0x10)) === g) { e = x; break; }
      }
      if (e === 0 || m.u32(u32(e + 0xc)) !== s) return 0;
      g = r.ebp = m.u32(u32(e + 0x14));
      if (g === u32(club) || m.u32(u32(e + 0x30)) === u32(club)) { h('344e'); return 1; }
      if (g === 0) { h('3434'); g = r.ebp = m.u32(u32(e + 0x30)); }
    }
    return 0;
  });
  def(0x0041c5b0, 0, 'none', (R, t) => { R.m.w32(u32(t + 0x1c), DATE_VT); });

  // the news of an injury in the file of messages: figures of one of the
  // staff by their slots
  for (const [a, slot, k] of [[0x0076d480, 0x18, 0x37], [0x00771380, 0x14, 0x1a], [0x00771390, 0x14, 0x1b], [0x00771320, 0x14, 0x14],
    [0x00771330, 0x14, 0x15], [0x00771370, 0x14, 0x19]]) {
    def(a, 0, a === 0x0076d480 ? 'u8' : 'u32', (R, t) => caller(R, R.sp, regs(R, {})).X(t, slot, k));
  }
  def(0x00771270, 0, 'u32', (R, t) => { const p = R.m.u32(u32(t + 0x30)); return lo(p, R.m.u8(u32(p + 0xe))); });
  def(0x0079a580, 0, 'u32', (R, t) => {
    const x = u32(t - R.m.u32(u32(t - 4)) - 0x38), c = caller(R, u32(R.sp + 4), regs(R, {}));
    return c.A(0x0076de80, x);                                              // a jump
  });
  def(0x00576590, 1, 'u8', (R, t, f) => {
    const c = caller(R, R.sp, regs(R, {}));
    return (c.A(0x0042df50, u32(t + 0x20), f) & 0xff) !== 0 ? 1 : 0;
  });
  // 0042df50, 0042ced0 (thiscall on the parts of a message; the file; ret 4)
  def(0x0042df50, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: f });
    const c = caller(R, u32(E - 0xc), r);
    let ok = c.A(0x0072c4d0, INJURIES - 0x20, m.u32(t), f, 0) & 1;
    r.ebx = lo(r.ebx, ok);
    const and = v => { ok &= v & 0xff; r.ebx = lo(r.ebx, ok); };
    and(c.A(0x0042ced0, u32(t + 4), f));
    for (const o of [0x34, 0x35, 0x36]) and(c.A(0x00974400, f, m.u8(u32(t + o))));
    return lo(r.eax, ok);
  });
  def(0x0042ced0, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    const num = o => c.A(0x00974440, f, m.u32(u32(t + o)));
    num(0);
    c.X(u32(t + 4), 4, f);
    c.X(u32(t + 0x10), 0xc, f);
    c.X(u32(t + 0x18), 0xc, f);
    num(0x20); num(0x24); num(0x28);
    c.A(0x00974400, f, m.u8(u32(t + 0x2e)));
    return lo(c.r.eax, 1);
  });
  // 006272f0 (thiscall on a question to a manager; the file; ret 4)
  def(0x006272f0, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    const ok = v => (v & 0xff) !== 0, byte = o => ok(c.A(0x00974400, f, m.u8(u32(t + o))));
    if (!ok(c.A(0x007388a0, INJURIES - 0x20, m.u32(t), f, 0, 0)) || !ok(c.X(u32(t + 8), 0xc, f))
      || !byte(4) || !byte(0x10) || !byte(0x11)) return lo(c.r.eax, 0);     // untested
    return ok(c.A(0x00548270, INJURIES - 0x20, m.u32(u32(t + 0x14)), f)) ? 1 : 0;
  });
  // 00455170 (cdecl; a person or 0, the file; ret 8): his kind and number
  def(0x00455170, 2, 'u8', (R, t, x, f) => {
    const m = R.m, E = R.sp;
    x = u32(x); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: x });
    const c = caller(R, u32(E - 8), r);
    const ok = v => (v & 0xff) !== 0;
    if (x === 0) { h('51a5'); return lo(r.eax, ok(c.A(0x00974400, f, NONE)) ? 1 : 0); }
    r.edi = f;
    if (!ok(c.A(0x00974400, f, m.u32(u32(x + 8))))) return lo(r.eax, 0);     // untested
    return ok(c.A(0x00974440, f, c.X(x, 8))) ? lo(r.eax, 1) : lo(r.eax, 0);
  });
  def(0x00457390, 2, 'u8', (R, t, x, f) => {
    if (R.m.u8(u32(f + 8)) !== 0) {                                          // untested
      return caller(R, R.sp, regs(R, {})).A(0x00974400, f, u32(x) === 0 ? NONE : R.m.u32(u32(x + 8)));
    }
    return caller(R, u32(R.sp + 0xc), regs(R, {})).A(0x00455170, t, x, f);  // a jump
  });
  // the place of an entry in a list of pointers (thiscall; its number, 16
  // bits; ret 4)
  for (const a of [0x0050b260, 0x004f0060]) {
    def(a, 1, 'u32', (R, t, i) => {
      const m = R.m;
      if (i16(i) < 0 || i16(i) >= m.i16(u32(t + 8))) return no(a + 0x1c);
      return u32(m.u32(u32(t + 4)) + 4 * i16(i));
    });
  }

  // 0042f0d0 (thiscall on a set of 64 marks, +8 and +0xc; a person; ret 4):
  // what can be said of a player: one mark for where he plays, then the
  // first that holds of the others, for his ratings, reputation and age
  // (game-day-med.js, whose port had the marks of the first recorded calls)
  const BEST = [[0xdc, 0x12], 0x144, 0x124, 0xb8], HEAD = [0xf8, 0x144, 0x140, 0x168, 0x108], LONG = [0x140, 0xcc, 0x168];
  const SHOT = [[0x140, 0x12], 0xf8, 0x144, 0x124], PACE = [[0x124, 0x12], [0xb8, 0x12]], WALL = [0x128, 0x14c, 0x110, 0x158];
  const LEAD = [0x128, 0x14c, 0xe4, 0xec], WIDE = [0x168, 0x15c, 0x148, 0x13c, 0x144], RUN = [[0x15c, 0x12], [0x148, 0x12], [0x13c, 0x12]];
  const CROSS = [0x168, 0x15c, 0x148, 0x13c], ALL = [0x128, 0x14c, 0x110, 0x158, 0xec, 0xe4];
  const PLACES = [
    // the mark of the place: the word at +8 / +0xc, the ten ratings added up, the marks
    [8, 0x2000000, [0x14c, 0x144, 0x140, 0x130, 0x128, 0x124, 0x114, 0xf8, 0xdc, 0xb8],
      [[BEST, 0x100], [HEAD, 0x40], [LONG, 0x200], [SHOT, 0x400], [[0x128, 0x14c, 0xd8, 0xec], 0x4000], [PACE, 0x8000]]],
    [8, 0x4000000, [0x144, 0x140, 0x130, 0x124, 0x114, 0x108, 0x104, 0xf8, 0xdc, 0xb8],
      [[BEST, 0x100], [HEAD, 0x40], [LONG, 0x200], [SHOT, 0x400], [[0x128, 0x14c, 0xec], 0x4000], [PACE, 0x8000]]],
    [8, 0x8000000, [0x168, 0x15c, 0x14c, 0x148, 0x144, 0x140, 0x13c, 0x128, 0xdc, 0xcc],
      [[WIDE, 0x800], [RUN, 0x1000], [CROSS, 0x2000], [WALL, 0x4000]]],
    [8, 0x10000000, [0x15c, 0x158, 0x14c, 0x148, 0x144, 0x140, 0x13c, 0x128, 0xdc, 0x168],
      [[ALL, 0x10000], [[0x128, 0x14c, 0x168, 0x108, 0x144, 0x140], 0x20000], [WALL, 0x4000], [WIDE, 0x800], [RUN, 0x1000], [CROSS, 0x2000], [LEAD, 0x40000]]],
    [8, 0x20000000, [0x158, 0x14c, 0x128, 0x110, 0xec, 0xe8, 0xe4, 0xd8, 0xc8, 0xb8],
      [[ALL, 0x10000], [WALL, 0x4000], [LEAD, 0x40000], [PACE, 0x8000]]],
    [8, 0x40000000, [0x158, 0x14c, 0x128, 0x124, 0x110, 0xec, 0xe4, 0xdc, 0xd8, 0xb8],
      [[WALL, 0x4000], [LEAD, 0x40000], [PACE, 0x8000]]],
    [8, 0x80000000, [0x158, 0x14c, 0x128, 0x118, 0x110, 0xec, 0xe8, 0xe4, 0xc8, 0xb8],
      [[ALL, 0x10000], [WALL, 0x4000], [LEAD, 0x40000], [PACE, 0x8000]]],
    [0xc, 1, [0x158, 0x14c, 0x140, 0x128, 0x124, 0x118, 0x110, 0xf8, 0xe8, 0xb8],
      [[[0x140, 0xf8, 0x104, 0xcc, 0x168], 0x80000], [WALL, 0x4000], [[[0xe8, 0x12], 0x110, 0xdc], 0x100000], [PACE, 0x8000], [LEAD, 0x40000]]],
  ];
  def(0x0042f0d0, 1, 'none', (R, t, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); who = u32(who);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'edi');
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 0xc), 0);
    const r = regs(R, { ebx: 0, ebp: who, edi: t });
    if (who === 0) return r.eax;                                            // untested
    saveReg(R, S, 'esi');
    const c = caller(R, S, r);
    const p = r.esi = c.A(0x00722050, who);
    if (p === 0) return 0;                                                  // untested
    if (c.X(p, 0x80) === 0) return 0;                                       // untested
    const abil = c.under([u32(S + 0x18)], () => c.X(p, 0x80));
    c.A(0x0071e9d0, abil, u32(S + 0x18));
    const or = (o, bit) => { h('or' + o.toString(16) + ':' + bit.toString(16)); const v = r.eax = u32(m.u32(u32(t + o)) | bit); m.w32(u32(t + o), v); return v; };
    const pos = m.u32(u32(S + 0x1c)), P = bit => (pos & bit) !== 0;
    r.ebx = 0x4000000;
    // where he plays
    if (P(1)) or(8, 0x1000000);
    else if (P(4) && !P(0x80) && !P(0x800)) or(8, 0x4000000);
    else if (P(2)) or(0xc, 0x2000000);
    else if (P(4)) P(0x200) ? or(0xc, 0x4000000) : or(8, 0x2000000);
    else if (P(8) && !P(0x20)) P(0x200) ? or(8, 0x8000000) : or(0xc, 0x8000000);
    else if (P(0x10) && !P(0x20) && P(0x80) && P(0x800)) or(8, 0x10000000);
    else if (!P(0x20) && !P(0x10)) { if (P(0x40)) or(0xc, 1); }
    else if (P(0x20) && P(0x40) && P(0x200)) or(8, 0x80000000);
    else if (P(0x200) && P(0x80) && P(0x800)) or(8, 0x20000000);
    else if (!P(0x200) && (P(0x80) || P(0x800))) or(8, 0x40000000);
    else or(8, 0x10000000);

    let sum = 0;
    for (const k of [0x17, 0x16, 0x15, 0x12, 0x11, 0x10, 0xf, 0xe, 0xd]) r.ebx = u32(sum += i8(m.u8(u32(c.X(p, 0x80) + k))));
    if (sum > 0x96) or(0xc, 2);                                             // untested
    const w = k => i16(c.X(p, k));
    const rate = k => i8(k === 0x168 ? c.X(vb(m, p, 4), k) : c.X(p, k));
    const skill = k => i8(c.X(p, 0x18, k));
    const age = () => i8(c.X(who, 0x28, 0));
    if (w(4) >= 0x91 && w(8) >= 0xb4 && w(0x10) >= 0x1a5e && age() <= 0x14) return or(0xc, 8);     // untested
    if (w(4) >= 0x8c && w(0x10) >= 0x2328 && (c.X(vb(m, p, 4), 0x68) & 0xff) >= 0x50 && w(0xc) >= 0x1f40 && age() >= 0x1e) return or(0xc, 0x800000);
    const at8 = m.u32(u32(t + 8)), atC = r.ebx = m.u32(u32(t + 0xc));
    // the ratings together over a limit, and a reputation
    const great = (x, limit) => x * f32(m, limit) > f64(m, 0x00adc668) && w(0xc) >= 0x1f40;
    const young = most => w(4) >= 0x2d && w(8) >= 0x96 && age() <= most && w(0x10) <= 0x1194;

    if ((at8 & 0x1000000) !== 0) {                                          // a goalkeeper
      const [a, b, d, e] = [[0x19], [0x1b, 0x13], [0x2d, 0x12], [0x1c, 0x11]].map(([k, slot]) => {
        const v = skill(k);
        if (slot === undefined) r.ebx = lo(r.ebx, v); else m.w8(u32(S + slot), v);
        return v;
      });
      let x = skill(0x18);
      for (const k of [0x134, 0x120]) { r.ebp = u32(x); x += rate(k); }
      r.ebp = u32(x);
      x += rate(0xf4) + a + b + d + e;
      r.ebp = u32(x);
      m.w32(u32(S + 0x14), x);
      if (great(x, 0x00adc670)) return or(0xc, 0x10);                       // untested
      if (skill(0x19) >= 0x12 && skill(0x18) >= 0xf && rate(0xf4) >= 0xf && skill(0x1a) >= 0xf) return or(0xc, 0x40);   // untested
      if (skill(0x2c) >= 0xf && rate(0xd0) <= 0xa && skill(0x2e) >= 0xf && skill(0x1a) >= 0xf) return or(0xc, 0x80);    // untested
      if (young(0x18)) return or(0xc, 4);                                   // untested
      r.ebx = who;
      if (rate(0x15c) >= 0xf && rate(0x148) >= 0xf && age() <= 0x16) return or(0xc, 0x20);         // untested
      if (age() > 0x26) return or(0xc, 0x200000);                           // untested
      if (age() > 0x20) return or(0xc, 0x400000);
      if (age() < 0x18 && w(0x10) <= 0x1194) return or(0xc, 0x1000000);
      return r.eax;
    }
    const place = PLACES.find(([o, bit]) => ((o === 8 ? at8 : atC) & bit) !== 0);
    if (place === undefined) return r.eax;
    const [o, bit, ratings, marks] = place;
    const wide = o === 8 && bit === 0x10000000, add = wide ? 'ebp' : 'ebx';
    if (wide) r.ebx = vb(m, p, 4);
    let x = 0;
    for (const k of ratings) r[add] = u32(x += rate(k));
    m.w32(u32(S + (wide ? 0x14 : 0x24)), x);
    // (all but one place put the sum where the person's address was)
    if (great(x, 0x00adc664)) return or(0xc, 0x10);
    for (const [need, mark] of marks) {
      if (need.every(k => (Array.isArray(k) ? rate(k[0]) >= k[1] : rate(k) >= 0xf))) return or(0xc, mark);
    }
    if (young(0x16)) return or(0xc, 4);
    if (wide) r.ebx = who;
    if (rate(0x15c) >= 0xf && rate(0x148) >= 0xf && age() <= 0x16) return or(0xc, 0x20);
    if (age() > 0x22) return or(0xc, 0x200000);
    if (age() > 0x1e) return or(0xc, 0x400000);
    if (age() < 0x15 && w(0x10) <= 0x1194) return or(0xc, 0x1000000);
    return r.eax;
  });

  // 0055ce10 (thiscall on the message of an injury; the file; ret 4)
  def(0x0055ce10, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, DB = INJURIES - 0x20;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: f, edi: t }));
    const g = o => m.u32(u32(t + o)), ok = v => (v & 0xff) !== 0, byte = o => ok(c.A(0x00974400, f, m.u8(u32(t + o))));
    const text = () => m.u8(u32(f + 8)) !== 0;
    if (!ok(c.A(0x0072c4d0, DB, g(0x58), f, 0))) return lo(c.r.eax, 0);     // untested
    if (text()) return no(0x0055ce4c);
    if (!ok(c.A(0x0040e1a0, DB, g(0x5c), f))) return lo(c.r.eax, 0);        // untested
    if (text()) return no(0x0055ce7c);
    const all = ok(c.A(0x00414530, DB, g(0x60), f)) && ok(c.A(0x00974410, f, m.u16(u32(t + 0x64)))) && byte(0x66)
      && ok(c.A(0x00411d90, u32(t + 0x68), f)) && ok(c.A(0x00576590, t, f)) && byte(0x70) && byte(0x71) && byte(0x72)
      && byte(0x73) && byte(0x74) && ok(c.A(0x0072c4d0, DB, g(0x78), f, 0)) && ok(c.A(0x007388a0, DB, g(0x7c), f, 0, 0))
      && ok(c.A(0x007388a0, DB, g(0x80), f, 0, 0)) && ok(c.A(0x00548270, DB, g(0x84), f)) && ok(c.A(0x0042f090, u32(t + 0x88), f))
      && ok(c.A(0x006272f0, u32(t + 0xa0), f)) && ok(c.A(0x00738360, DB, g(0xb8), f)) && byte(0xbd) && byte(0xbe) && byte(0xbf)
      && byte(0xc0);
    return all ? 1 : lo(c.r.eax, 0);
  });

  // 0076d460 (thiscall): a rating, by its number
  def(0x0076d460, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    return caller(R, E, regs(R, {})).X(u32(t), 0x18, 0x3b);
  });

  // ---- the regeneration manager's day (00664bf0 and its neighbours) ----------

  // qsort's comparators of its notes: by date (the one at +8, at +0x10),
  // then who is better known
  for (const [addr, when] of [[0x0065fad0, 8], [0x0065f8f0, 0x10]]) def(addr, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    pa = u32(pa); pb = u32(pb);
    if (pa === 0) return pb === 0 ? 0 : NONE;                               // untested
    if (pb === 0) return 1;                                                 // untested
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const a = m.u32(pa), b = m.u32(pb);
    const da = u32(a + when), db = u32(b + when);
    const r = regs(R, { ebx: a, ebp: b, esi: db, edi: da });
    const c = caller(R, u32(E - 0x10), r);
    if (c.a(0x00461390, da, db) !== 0) { h('fba0'); return NONE; }
    if (c.a(0x00420d80, da, db) !== 0) { h('fbb4'); return 1; }
    const p = r.esi = c.A(0x004047b0, INJURIES - 0x20, m.u32(a));
    const q = r.edi = c.A(0x004047b0, INJURIES - 0x20, m.u32(b));
    if (p === 0) return 1;                                                  // untested
    if (q === 0) return NONE;                                               // untested
    if (c.x(p, 0x13c) !== 0) {
      if (c.x(q, 0x13c) === 0) return NONE;
      h('fb5c');
      if (c.x(p, 0x138) !== 0 && c.x(q, 0x138) === 0) return 1;             // untested
      if (c.x(p, 0x138) === 0 && c.x(q, 0x138) !== 0) return NONE;          // untested
      return u32(m.u32(a) - m.u32(b));
    }
    if (c.x(q, 0x13c) !== 0) return 1;
    h('fbbe');
    const known = (who, reg) => {
      let x = 0;
      r[reg] = 0;
      if (c.A(0x00722050, who) === 0) return x;                             // untested
      const s = r.ebp = c.A(0x00722050, who);
      const add = v => { x += v; r[reg] = u32(x); };
      add(div(i16(c.X(c.A(0x00722050, who), 0xc)), 0x1f4));
      add(i8(c.X(who, 0x174)));
      add(i8(c.X(who, 0x164)));
      add(c.x(who, 0x68));
      add(i8(c.X(s, 0x108)));
      return x;
    };
    const x = known(p, 'ebx');
    const y = known(q, 'esi');
    return u32(y - x);
  });

  // 00649480 (thiscall; one of the staff, a person; ret 8): what the news of
  // the one is worth to the other: 10 at their own club, else 0 .. 2
  def(0x00649480, 2, 'u8', (R, t, e, p) => {
    const m = R.m, E = R.sp, own = u32(E + 8);
    e = u32(e); p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    if (p === 0) return no(0x0064948a);
    save(R, u32(E - 4), 'ebx', 'edi');
    const r = regs(R, { esi: p, edi: e });
    const c = caller(R, u32(E - 0xc), r);
    const X = (slot, ...a) => c.X(vb(m, e, 4), slot, ...a), club = x => m.u32(u32(x + 0x1c));
    if (c.X(p, 0x90) !== 0 && X(0x90) !== 0) {
      const mine = r.ebx = club(X(0x90));
      if (mine === club(c.X(p, 0x90))) { h('95bf'); return lo(r.eax, 0xa); }
    }
    if (c.X(p, 0x84) !== 0 && X(0x84) !== 0) {
      h('950b');
      const mine = r.ebx = club(X(0x84));
      if (mine === club(c.X(p, 0x84))) return lo(r.eax, 0xa);               // untested
    }
    let at_ = r.ebx = c.A(0x00723c90, p);
    if (at_ !== 0) {
      if (X(0x90) !== 0 && club(X(0x90)) === club(at_)) return no(0x00649576);
    } else {
      at_ = r.ebx = c.A(0x00722d30, p);
      if (at_ !== 0) return no(0x0064958b);
    }
    saveReg(R, u32(E - 0x10), 'ebp');
    c.esp = u32(E - 0x10);
    const nation = x => c.A(0x0074d2f0, x);
    let abroad = 0;
    if (X(0x90) !== 0 && nation(X(0x90)) !== 0 && c.X(p, 0x90) !== 0 && nation(c.X(p, 0x90)) !== 0) {
      r.ebp = vb(m, e, 4);
      const his = nation(c.X(p, 0x90));
      m.w32(own, his);
      if (nation(X(0x90)) !== his) abroad = 1;
    }
    m.w8(own, abroad);
    if (abroad === 0 && c.x(p, 0x138) !== 0) {
      h('97bf');
      const who = () => c.A(0x00722050, p);
      if (i16(c.X(who(), 0xc)) > 0x4e2 && i16(c.X(who(), 4)) > 0x73 && who() !== 0 && i8(c.X(p, 0x28, 0)) < 0x18) return no(0x0064980f);
    }
    const flag = lo(c.X(p, 0x138), c.r.eax & 0xff ? 1 : 0);
    const y = c.under([flag], () => c.A(0x007ce5c0, vb(m, e, 4)));
    r.ebp = c.A(0x007237a0, p, y, flag);
    if (c.x(p, 0x138) === 0) { h('96ab'); r.ebp = u32(div(i16(r.ebp), 2)); }
    const worth_ = i16(r.ebp);
    if (at_ !== 0 && X(0x90) !== 0 && m.u32(u32(X(0x90) + 0x30)) === m.u32(u32(at_ + 0x30)) && c.A(0x00722050, p) !== 0) {
      // from a club of the same division: one who counts there asks for more
      const who = () => c.A(0x00722050, p), b_ = r.ebx;
      if (i16(c.X(who(), 0x10)) > 0xea6 && (i8(c.x(who(), 0x19c)) > 0x32 || c.x(p, 0x158, b_) === 1 || c.x(p, 0x158, b_) === 2
        || i16(c.X(who(), 0x10)) > 0x1c52 || i16(c.X(who(), 0xc)) > 0x186a)) {
        h('977f');
        m.w32(own, worth_);
        const v = i16(ftolAt(R, u32(E - 0x10), 0x00649795, worth_ * f64(m, 0x00adb5c8)));
        if (v > 0x2328) { h('979f'); return 9; }
        h('9862');
        return v > 0x1d4c ? 5 : 4;
      }
      h('9872');
    }
    if (m.u8(own) !== 0) {
      h('987a');
      m.w32(own, worth_);
      const v = i16(ftolAt(R, u32(E - 0x10), 0x00649890, worth_ * f64(m, 0x00bee8d0)));
      if (v > 0x222e) return no(0x00649896);
      return v <= 0x1d4c ? 0 : 2;                                           // untested: 2
    }
    if (worth_ > 0x2328) return no(0x0064979f);
    if (worth_ > 0x1c52) return no(0x006498c4);
    h('98cd');
    return worth_ > 0x1388 ? 1 : 0;
  });

  // 0064ffd0 (thiscall on the news; a message, a person, a level, -; ret
  // 0x10): told to the managers it is worth something to
  def(0x0064ffd0, 4, 'u32', (R, t, msg, p, level) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'edi');
    m.w8(u32(E - 1), 0);
    if (p === 0) return lo(eaxIn(R), 0);                                    // untested
    saveReg(R, S, 'esi');
    const r = regs(R, { ebx: p, edi: t, ebp: 0 });
    const c = caller(R, S, r);
    const list = () => m.u32(u32(t + 0xc));
    for (let i = 0; i < m.i16(u32(list() + 0x10)); i++) {
      r.ebp = u32(i);
      const e = r.esi = c.X(u32(list() + 8), 0x24, i);
      const v = i8(c.A(0x00649480, t, e, p) + m.u8(u32(E + 0xc)) - 0xa);
      m.w8(u32(E + 8), v);
      if (v <= 0) continue;
      h('0015');
      c.A(0x0064f8d0, t, msg, e, m.u32(u32(E + 8)), 0);
      m.w8(u32(E - 1), 1);
    }
    return lo(list(), m.u8(u32(E - 1)));
  });

  // 0066ba30, 00664a20, 0066cf90 (thiscall on the regeneration manager; a
  // date; ret 4): what is due of three more lists of its (nothing was)
  def(0x0066ba30, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c);
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a6a71c);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'ebp', 'esi', 'edi');
      const wd = (o, v) => m.w32(u32(S + o), v);
      wd(0x20, t);
      if (date === 0) return;                                               // untested
      wd(0x14, NONE); wd(0x10, NONE); wd(0x2c, 0); m.w16(u32(S + 0x30), 0);
      wd(0x28, 0x00bfcbd0); m.w16(u32(S + 0x34), 0); wd(0x68, 0); wd(0x18, 0);
      if (m.i16(u32(t + 0x24)) <= 0) return;                                // untested
      const list = u32(t + 0x1c);
      wd(0x1c, list);
      const r = regs(R, { esi: 0, edi: 0, ebp: t });
      const c = caller(R, S, r);
      (node ? require('./game-day-mdx.js') : root.CMGameDayMdx).due(R, c, t, date, S, E);
    } finally { done(); }
  });
  def(0x00664a20, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a6a438);
    try {
      save(R, u32(E - 0x24), 'ebp', 'edi');
      if (date === 0) return;                                               // untested
      saveReg(R, u32(E - 0x30), 'ebx');
      const r = regs(R, { ebx: NONE, ebp: t, edi: 0 });
      const c = caller(R, u32(E - 0x34), r);
      const w = (o, v) => m.w32(u32(E - o), v);
      w(0x24, NONE); w(0x20, NONE); w(0x18, 0); m.w16(u32(E - 0x14), 0);
      w(0x1c, 0x00bfcba4); m.w16(u32(E - 0x10), 0);
      w(4, 0);
      if (m.i16(u32(t + 0x44)) > 0) {
        saveReg(R, u32(E - 0x34), 'esi');
        const e = r.esi = c.X(u32(t + 0x3c), 0x24, 0);
        // the entries up to today: out of the list, into the other one (+0x4c)
        // with a piece of news each (0065f6e0), and that one in order
        const wh = (o, v) => m.w16(u32(E - o), v), n = () => m.i16(u32(E - 0x14)), list = u32(t + 0x3c);
        for (let i = 0, x = e; ;) {
          if (x !== 0) {
            if (after(m, u32(x + 0xc), u32(date + 4))) break;
            h('664ab2');
            if (m.i16(u32(E - 0x24)) < 0) w(0x24, i);
            if (i16(i) > i16(r.ebx)) { r.ebx = u32(i); w(0x20, i); }
            const room = m.u16(u32(E - 0x10));
            if (m.u16(u32(E - 0x14)) === room) {
              wh(0x10, room + 0x32);
              w(0x18, c.A(0x00401050, 0x00eecc70, m.u32(u32(E - 0x18)), i16(room + 0x32) << 2));
            }
            m.w32(u32(m.u32(u32(E - 0x18)) + 4 * n()), x);
            wh(0x14, n() + 1);
          }
          r.edi = u32(++i);
          if (i >= m.i16(u32(t + 0x44))) break;
          x = r.esi = c.X(list, 0x24, i);
        }
        if (n() > 0) {
          h('664b1e');
          const last = r.ebx, L = u32(E - 0x1c), other = r.edi = u32(t + 0x4c);
          r.esi = 0;
          for (let i = 0; i < n(); r.esi = ++i) {
            r.ebx = m.u32(other);
            c.X(other, 4, c.X(L, 0x24, i));
            c.A(0x0065f6e0, t, c.X(L, 0x24, i));
          }
          r.ebx = last;
          c.X(list, 0x14, m.u32(u32(E - 0x24)), last, 0);
          if (m.u32(u32(t + 0x50)) !== 0 && m.i16(u32(t + 0x54)) >= 2) {
            h('664b7e');
            c.A(0x00a4010e, null, m.u32(u32(t + 0x50)), m.i16(u32(t + 0x54)), 4, 0x0065ec70);
          }
        }
        r.edi = 0;
        r.esi = (R.regs || {}).esi; r.ebx = (R.regs || {}).ebx;
        c.esp = u32(E - 0x2c);
        if (m.u32(u32(E - 0x18)) !== 0) { c.A(FREE, null, m.u32(u32(E - 0x18))); w(0x18, 0); }
        wh(0x14, 0); wh(0x10, 0);
      }
      w(0x1c, 0x00bfcab8);
    } finally { done(); }
  });
  def(0x0066cf90, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6a8f8);
    try {
      saveReg(R, u32(E - 0x30), 'edi');
      const w = (o, v) => m.w32(u32(E - o), v);
      w(0x24, t);
      if (u32(date) === 0) return;                                          // untested
      save(R, u32(E - 0x30), 'ebx', 'ebp');
      w(0x28, NONE); w(0x2c, NONE); w(0x18, 0); m.w16(u32(E - 0x14), 0);
      w(0x1c, 0x00bfcbfc); m.w16(u32(E - 0x10), 0); w(4, 0);
      if (m.i16(u32(t + 0x34)) > 0) (node ? require('./game-day-mdx.js') : root.CMGameDayMdx).due2(R, t, u32(date), E);
    } finally { done(); }
  });

  // 00577dd0, 00577370 (thiscall on the message of a note; the file; ret 4):
  // read, written
  def(0x00577dd0, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, DB = INJURIES - 0x20;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: f });
    const c = caller(R, u32(E - 8), r);
    const ok = (...a) => c.a(...a) !== 0, bad = () => lo(r.eax, 0);
    const version = m.u16(0x00d21de8);
    if (!ok(0x00741360, DB, u32(t + 0x20), f) || !ok(0x009741a0, f, u32(t + 0x24))) return bad();     // untested
    if (version < 0x1c) return no(0x00577e42);
    if (!ok(0x0073bf10, DB, u32(t + 0x28), f) || !ok(0x009741a0, f, u32(t + 0x2c)) || !ok(0x009741a0, f, u32(t + 0x2d))) return bad();   // untested
    if (version < 0x40) return no(0x00577e8b);
    c.A(0x009741b0, f, u32(t + 0x34));
    if (!ok(0x009741a0, f, u32(t + 0x2e))) return bad();                    // untested
    r.esi = u32(t + 0x38);
    if (!ok(0x009741a0, f, r.esi)) return bad();                            // untested
    return 1;
  });
  def(0x00577370, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, DB = INJURIES - 0x20;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    const ok = (...a) => c.a(...a) !== 0, byte = o => ok(0x00974400, f, m.u8(u32(t + o))), g = o => m.u32(u32(t + o));
    const all = ok(0x0072c4d0, DB, g(0x20), f, 0) && byte(0x24) && ok(0x007388a0, DB, g(0x28), f, 0, 0) && byte(0x2c) && byte(0x2d)
      && ok(0x00411d90, u32(t + 0x30), f) && byte(0x2e) && byte(0x38);
    return all ? 1 : lo(c.r.eax, 0);
  });

  // 00660260 (thiscall; a date; ret 4): is there one of its list of days today
  def(0x00660260, 1, 'u8', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    if (m.u8(0x00d54fb0) === 0 || m.i16(u32(t + 0x84)) <= 0) return 0;      // untested
    if (m.i16(u32(t + 0x8c)) < 0) { h('0280'); m.w16(u32(t + 0x8c), 0); }   // untested
    saveReg(R, u32(E - 8), 'edi');
    const day = m.u16(u32(u32(date) + 4));
    const r = regs(R, { esi: t, edi: lo16(regs(R, {}).edi, day) });
    const v = caller(R, u32(E - 8), r).X(u32(t + 0x7c), 0x24, m.u16(u32(t + 0x8c)));
    if ((v & 0xffff) === day) {
      // the next one from here on, round again after the last
      h('02ab');
      const n = i16(m.u16(u32(t + 0x8c)) + 1);
      m.w16(u32(t + 0x8c), n === m.i16(u32(t + 0x84)) ? 0 : n);
      return 1;
    }
    return lo(v, 0);
  });
  // 0041b670 (thiscall on a list of words; an index; ret 4)
  def(0x0041b670, 1, 'u16', (R, t, i) => {
    const m = R.m;
    i = i16(i);
    if (i < 0 || i >= m.i16(u32(t + 8))) return no(0x0041b68d);
    return lo16(u32(i), m.u16(u32(m.u32(u32(t + 4)) + 2 * i)));
  });
  // 006491b0 (thiscall): the message of a note, new
  def(0x006491b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bfa384); m.w32(u32(t + 4), 0x00bfa378);
    m.w16(u32(t + 0x34), 0);
    m.w32(u32(t + 0x30), 0x00ab5410);
    m.w32(u32(t + 0x20), 0);
    return t;
  });
  // 0058ea80 (thiscall on a date; another; ret 4): the same day
  def(0x0058ea80, 1, 'u32', (R, t, o) => {
    const m = R.m;
    o = u32(o); t = u32(t);
    return m.u16(u32(o + 4)) === m.u16(u32(t + 4)) && m.u16(u32(o + 6)) === m.u16(u32(t + 6)) ? 1 : 0;
  });
  def(0x006491e0, 0, 'u16', R => lo16(eaxIn(R), 0x2bc));
  // 006ac030 (thiscall on a list of pointers; first, last, freed too; ret
  // 0xc): the entries first .. last taken out
  def(0x006ac030, 3, 'none', (R, t, first, last, free) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const a = i16(first), z = i16(last);
    if ((free & 0xff) !== 0) {
      const c = caller(R, u32(E - 0x10), regs(R, { ebx: u32(z), ebp: u32(a), esi: t }));
      for (let i = a; i <= z; i++) { h('c050'); c.r.edi = u32(i); c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i)); }
    }
    const at0 = m.u32(u32(t + 4));
    for (let i = z + 1; i < m.i16(u32(t + 8)); i++) m.w32(u32(at0 + 4 * (a + i - z - 1)), m.u32(u32(at0 + 4 * i)));
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + first - last - 1);
  });

  // ---- small functions ---------------------------------------------------------

  // The destructors of the lists of pointers under a manager's record: each
  // sets its vtable, frees what it points at (vf 0x28) and its array, then
  // calls the one of its base class; the last has two in one
  const lists = [
    [0x0042bbf0, 0x00a42478, 0x00adba14, 0, 0x00adb91c], [0x0042bca0, 0x00a42498, 0x00adba44, 0, 0x00adb948],
    [0x0042c050, 0x00a424f8, 0x00adbad4, 0x0042bbf0], [0x0042c0f0, 0x00a42518, 0x00adbb04, 0x0042bca0],
    [0x0042c3e0, 0x00a42578, 0x00adbbf4, 0x0042c050], [0x0042c480, 0x00a42598, 0x00adbb94, 0x0042c0f0],
  ];
  for (const [addr, handler, vt, base, vt2] of lists) {
    def(addr, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, S = u32(E - 0x18);
      t = u32(t);
      const done = seh(R, E, handler);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      const r = regs(R, { esi: t, ebp: 0 });
      const c = caller(R, S, r);
      const data = () => m.u32(u32(t + 4)), n = () => m.i16(u32(t + 8));
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      if (data() !== 0) {                                                   // (untested but in 0042c480)
        saveReg(R, u32(S - 4), 'edi');
        r.edi = 0;
        if (n() > 0) {
          saveReg(R, u32(S - 8), 'ebx');
          c.esp = u32(S - 8);
          for (let i = 0; i < n(); i++) {
            r.edi = u32(i); r.ebx = u32(4 * i);
            c.X(t, 0x28, u32(data() + 4 * i));
            m.w32(u32(data() + 4 * i), 0);
          }
        }
        r.edi = u32(R.regs && R.regs.edi);
        r.ebx = u32(R.regs && R.regs.ebx);
        c.esp = S;
        if (data() !== 0) { c.A(FREE, null, data()); m.w32(u32(t + 4), 0); }
      }
      m.w16(u32(t + 8), 0);
      if (base !== 0) {
        m.w16(u32(t + 0xc), 0);
        m.w32(u32(E - 4), NONE);
        c.A(base, t);
      } else {
        m.w32(t, vt2);
        if (data() !== 0) { c.A(FREE, null, data()); m.w32(u32(t + 4), 0); }  // untested
        m.w16(u32(t + 8), 0);
      }
      done();
    });
  }
  // 0042cb10, 0042ce90 (vf 0x28 of two of them; where a pointer is; ret 4):
  // the object there destroyed and freed
  for (const [addr, kill] of [[0x0042cb10, 0x0042cb40], [0x0042ce90, 0x0042cec0]]) {
    def(addr, 1, 'none', (R, _, a) => {
      const m = R.m, E = R.sp;
      a = u32(a);
      save(R, E, 'esi', 'edi');
      const o = m.u32(a);
      if (o === 0) return;                                                  // untested
      const c = caller(R, u32(E - 8), regs(R, { esi: o, edi: a }));
      c.A(kill, o);
      c.A(0x009740b0, null, o);
      m.w32(a, 0);
    });
  }
  // 0042cb40, 0042c6f0 (thiscall; jumps): the list at +8
  for (const [addr, to] of [[0x0042cb40, 0x0042c480], [0x0042c6f0, 0x0042c3e0]]) {
    def(addr, 0, 'none', (R, t) => { caller(R, u32(R.sp + 4), regs(R, {})).A(to, u32(t + 8)); });
  }
  def(0x0042cec0, 0, 'none', (R, t) => { caller(R, R.sp, regs(R, {})).A(0x00a3ffce, null, t, 0x18, 2, 0x0042c6f0); });

  // 00418370, 004b7920, 00548160, 00552870 (thiscall; where to, the file, a
  // table; ret 0xc): one of a table by its number, which must be its own
  for (const addr of [0x00418370, 0x004b7920, 0x00548160, 0x00552870]) {
    def(addr, 3, 'u8', (R, t, out, f, table) => {
      const m = R.m, E = R.sp;
      out = u32(out); f = u32(f); table = u32(table);
      save(R, E, 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: u32(t), esi: f, edi: out });
      const c = caller(R, u32(E - 0xc), r);
      m.w32(out, 0);
      if (c.a(0x009741b0, f, u32(E + 4)) === 0) return lo(r.eax, 0);         // untested
      if (m.u16(u32(E + 4)) === 0xffff) return lo(r.eax, 1);
      h('4183a3');
      if (c.a(0x00974210, f, u32(E + 8)) === 0) return lo(r.eax, 0);         // untested
      const id = m.i16(u32(E + 4));
      if (id < 0) return no(addr + 0xb4);
      r.esi = table;
      if (id < m.i32(u32(table + 0x14))) return no(addr + 0x5b);
      const l = m.u32(table);
      const x = id < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : 0;
      m.w32(out, x);
      if (x === 0) return no(addr + 0xb4);
      if (c.X(x, 8) !== m.u32(u32(E + 8))) return no(addr + 0xa6);
      const y = c.A(0x00404730, table, m.i16(u32(E + 4)));
      m.w32(out, y);
      return lo(y, y !== 0 ? 1 : 0);
    });
  }
  def(0x00420f80, 0, 'none', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
  });
  def(0x004352f0, 1, 'u32', (R, t, flag) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x00420f80, t);
    if ((flag & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });

  // 00640790 (thiscall on the transfer advisor; a player, his club, another;
  // ret 0xc): what he could say to leave (0x52 .. 0x56, or 0); his manager's
  // temper changes when it is something
  def(0x00640790, 3, 'u8', (R, t, s, club, other) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); s = u32(s); club = u32(club); other = u32(other);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: s, esi: club, edi: other });
    const c = caller(R, u32(E - 0x10), r);
    const nay = () => lo(r.eax, 0);
    if (s === 0 || club === 0 || other === 0) return nay();                 // untested
    if (c.A(0x00722050, s) === 0) return nay();                             // untested
    if (m.i8(u32(club + 0x60)) <= 0 || c.X(u32(club + 0x58), 0x24, 0) === 0) return nay();   // untested
    if (c.A(0x004027f0, other) === 0) return nay();                         // untested
    saveReg(R, S, 'ebx');
    c.esp = S;
    r.esi = c.A(0x004027f0, club);
    const team = r.edi = c.A(0x004027f0, other);
    m.w32(u32(E + 8), team);
    m.w32(u32(E + 4), c.A(PART, null, m.u8(0x00d0d315)));
    if (team === 0) return nay();                                           // untested
    const con = r.edi = c.X(s, 0xe4, team);
    if (con === 0) return nay();                                            // untested
    r.ebx = 0;
    // the manager, a person: his +0x174 (0..0x14) and his +0x14b, by 2
    // down and up or not
    const said = what => {
      const boss = () => c.A(0x0074f5b0, r.esi, 1);
      if (r.esi === 0 || boss() === 0 || c.x(vb(m, boss(), 4), 0x140) === 0) { h('790:none'); return lo(r.eax, what); }
      const man = r.esi = c.A(0x00722090, vb(m, boss(), 4));
      if (man === 0) return lo(r.eax, what);                                // untested
      h('790:' + what.toString(16));
      const half = n => { r.ebx = lo(r.ebx, n); return c.A(RAND, RNG, 2) === 0; };
      let v = i8(c.X(vb(m, man, 4), 0x174));
      if (half(v)) v = i8(v - 2);
      r.ebx = lo(r.ebx, v);
      m.w8(u32(E + 4), v < 1 ? 1 : v > 0x14 ? 0x14 : v);
      c.X(vb(m, man, 4), 0x194, m.u32(u32(E + 4)));
      v = m.i8(u32(man + 0x14b));
      if (half(v)) v = i8(v + 2);
      m.w8(u32(man + 0x14b), v < 1 ? 1 : v > 0x14 ? 0x14 : v);
      return lo(r.eax, what);
    };
    const f = m.u32(u32(con + 0x28));
    if ((f & 1) !== 0 || (f & 0x100) !== 0 || (m.u32(u32(con + 0x2c)) & 0x80) !== 0 || m.i8(u32(con + 0x30)) < -0x1e
        || c.A(RAND, RNG, i8(c.X(s, 0x16c))) === 0) {
      // unhappy there: what he is (vf +0x24): 2 or 1 is news too
      h('0890');
      const is = () => c.x(vb(m, c.A(0x00722050, s), 4), 0x24);
      if (is() !== 0 && i8(c.X(s, 0x16c)) <= 0xa) {
        const k = is();
        h('08d7:' + Math.min(k, 3));
        if (k !== 1 && k !== 2) return nay();                               // untested
        c.A(0x00621f90, m.u32(u32(E + 4)), s, r.esi, 0x2b, 3 - k, 0);
        return said(0x54 - k);
      }
    }
    r.ebx = team;
    for (const [test, next] of [[0x006398a0, 0x00640b2a], [0x0063b980, 0x00640c68], [0x0063e2b0, 0x00640d9b]]) {
      const who = c.under([con, team], () => c.A(0x00722050, s));
      if (c.a(test, t, who, con, team) === 0) continue;
      const k = [0x00640b2a, 0x00640c68, 0x00640d9b].indexOf(next);
      // (the first only for a club well above the one he is at)
      if (k === 0 && m.i16(u32(r.esi + 0x48)) <= m.i16(u32(team + 0x48)) + 0x1f4) { h('0b3a'); continue; }   // untested
      c.A(0x00764ef0, con, [1, 0x100, 0][k], [0, 0, 0x80][k]);
      c.A(0x0052c560, con, 0xffffffec);
      return said(0x54 + k);
    }
    return nay();
  });
  // 0063b980 (thiscall; a player, his contract there, the team; ret 0xc)
  def(0x0063b980, 3, 'u8', (R, t, s, con, team) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    s = u32(s); con = u32(con); team = u32(team);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), ebp: con, esi: s, edi: team });
    const c = caller(R, S, r);
    const nay = () => lo(r.eax, 0);
    if (con === 0 || team === 0 || s === 0) return nay();                   // untested
    if ((c.A(0x0075ed90, vb(m, s, 8), 0x100, 0, team) & 0xffff) !== 0) return nay();    // untested
    if (c.a(0x00634ca0, t, s, con, team, 0x0180327f, 1) !== 0) return nay();            // untested
    if (i8(c.X(vb(m, s, 4), 0x16c)) > 0x10) return nay();                   // untested
    const need = m.i16(u32(team + 0x48));
    r.edi = lo16(team, need);
    const now = i16(r.ebx = c.X(s, 0x10)), home = i16(c.X(s, 0xc));
    if (now < 0x1676 || home < 0x128e) return nay();                        // untested
    m.w32(u32(E + 8), now);
    if (need * f64(m, 0x00ab6d28) > now) return nay();                      // untested
    m.w32(u32(E + 8), home);
    if (need * f64(m, 0x00ab5ec8) > home) return nay();
    const v = c.X(vb(m, s, 4), 0x1cc, 1);
    return lo(v, i32(v) >= 0x4e2 ? 1 : 0);
  });
  def(0x0063e2b0, 3, 'u8', (R, t, s, con, team) => {
    const m = R.m, E = R.sp;
    s = u32(s); con = u32(con); team = u32(team);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: team, ebp: u32(t), esi: s, edi: con });
    const c = caller(R, u32(E - 0x10), r);
    if (con === 0 || team === 0 || s === 0) return lo(r.eax, 0);            // untested
    if (c.a(0x007630f0, con, 0, 0x80) === 0) return lo(r.eax, 0);           // untested
    if (c.a(0x00634ca0, t, s, con, team, 0x3f, 0) !== 0) return lo(r.eax, 0);     // untested
    const v = c.X(vb(m, s, 4), 0x170);
    return lo(v, i8(v) < 0xa ? 1 : 0);
  });

  // 006becc0 (thiscall on the training manager; the day; ret 4): the weeks
  // counted; before 2003 nothing more
  def(0x006becc0, 1, 'u32', (R, t, day) => {
    const m = R.m, E = R.sp;
    t = u32(t); day = i16(day);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (day % 7 === 0) m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
    if (c.A(PART, null, m.u8(0x00d0d309)) === 0) return no(0x006becec);
    save(R, u32(E - 4), 'ebp', 'edi');
    const n = m.u32(u32(m.u32(m.u32(u32(t + 0x3c))) + 8));
    if (i32(n) <= 0) return n;                                              // untested
    saveReg(R, u32(E - 0x10), 'ebx');
    if (m.u16(u32(TODAY + 2)) <= 0x7d2) return n;                           // untested
    if (day % 10 !== 0) return u32(div(day, 10));
    // every tenth day: each player looked at (006bae60), those of the day
    // counted (game-day-s08.js)
    h('ed44');
    const r = c.r;
    c.esp = u32(E - 0x10);
    r.ebp = 0;
    let of = 0;
    const list = () => m.u32(m.u32(u32(t + 0x3c))), size = () => m.i32(u32(list() + 8));
    for (let i = 0; i < i32(m.u32(u32(list() + 8))); i++) {
      r.edi = i;
      if (m.u16(u32(TODAY + 2)) <= 0x7d2) break;                            // untested
      const who = () => c.X(list(), 0x24, i);
      if (i < size() && who() !== 0 && c.A(0x00722050, who()) !== 0) {
        const p = r.ebx = c.A(0x00722050, who());
        if (c.a(0x006b6500, t, m.u32(u32(E + 4)), p) !== 0) {
          h('eda5');
          c.A(0x006bae60, t, p, of === 0 ? 1 : 0);
          r.ebp = ++of;
        }
      }
      r.eax = list();
    }
    c.esp = u32(E - 0xc);
    if (of !== 0) c.A(0x006ba9e0, t, m.u32(u32(E + 4)), of, 0, 0);
    return r.eax;
  });
  // 006bec60 (thiscall; the day; ret 4): every plan of the training looked at
  def(0x006bec60, 1, 'none', (R, t, day) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    const r = regs(R, {});
    const c = caller(R, u32(E - 4), r);
    const part = c.A(PART, null, m.u8(0x00d0d30d));
    if (part === 0) return;                                                 // untested
    save(R, u32(E - 4), 'ebx', 'esi');
    const n = m.i16(u32(part + 0x10));
    r.ebx = lo16(r.ebx, n);
    if (n <= 0) return;                                                     // untested
    save(R, u32(E - 0xc), 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    r.ebp = u32(day);
    const list = r.edi = u32(part + 8);
    for (let i = 0; i < n; i++) {
      r.esi = u32(i);
      const e = c.X(list, 0x24, i);
      if (e !== 0) c.A(0x006bacd0, t, day, e);
    }
  });
  // 006bacd0 (thiscall; the day, a person; ret 8): is his plan's day here
  def(0x006bacd0, 2, 'none', (R, t, day, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'ebx', 'edi');
    if (p === 0) return;                                                    // untested
    const e = caller(R, u32(E - 8), regs(R, { ebx: p, edi: t })).A(0x006b7270, t, p);
    if (e === 0) return;                                                    // untested
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u8(u32(e + 0x44)) !== 0) return no(0x006bacf9);
    if (m.u8(u32(e + 0x32)) !== 0) return no(0x006bad2c);
  });

  // 008b94c0 (none): is today the third friday or so of april (it was not)
  def(0x008b94c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), D = u32(S + 0xc);
    const done = seh(R, E, 0x00a86428);
    try {
      save(R, u32(E - 0x18), 'ebx', 'esi');
      const r = regs(R, { esi: u32(t) });
      const c = caller(R, S, r);
      noDate(m, D);
      m.w32(u32(E - 4), 0);
      const k = c.a(0x00976160, DATE);
      r.ebx = lo(r.ebx, k);
      m.w8(u32(S + 8), k);
      c.A(0x009773e0, D, 0xf, m.u32(u32(S + 8)), m.u16(u32(TODAY + 2)), 4);
      if (m.u16(u32(TODAY + 2)) === m.u16(u32(D + 6)) && m.u16(TODAY) === m.u16(u32(D + 4))) {
        // it is: the order of the nations made new (008b92b0)
        h('9540');
        const g = c.A(PART, null, m.u8(0x00d0d309));
        if (c.a(0x006e02b0, g) !== 0 && (r.ebx & 0xff) !== 5) c.A(0x008b92b0, u32(t), 0);
      }
    } finally { done(); }
  });
  // 007fc020 (thiscall on the rules; a day; ret 4): the changes to bans of
  // that day (the list +0x10) are made
  def(0x007fc020, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x70);
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7d4f0);
    try {
      save(R, u32(E - 0x60), 'ebx', 'ebp', 'esi');
      m.w32(u32(S + 0x1c), t);
      if (x === 0) return no(0x007fc04b);
      saveReg(R, S, 'edi');
      const r = regs(R, { ebx: t, ebp: 0, esi: x }), c = caller(R, S, r);
      m.w32(u32(S + 0x20), 0x00acedd0); m.w32(u32(S + 0x24), 0); m.w16(u32(S + 0x28), 0);
      m.w32(u32(E - 4), 0);
      m.w32(u32(S + 0x14), c.A(PART, null, m.u8(0x00d0d30e)));
      const n = m.u16(u32(t + 0x18)) - 1;
      m.w32(u32(S + 0x10), n);
      if (i16(n) < 0) return;
      h('7fc0ad');                                                          // untested
      const L = r.ebx = u32(t + 0x10), MSG = u32(S + 0x2c);
      for (let k = n; i16(k) >= 0; r.edi = k = u32(k - 1), m.w32(u32(S + 0x10), k)) {
        r.esi = x; r.edi = k;
        const e = r.ebp = c.X(L, 0x24, k);
        const gone = () => c.X(L, 0x10, k, 1, 1);
        if (e === 0) { c.X(L, 0x10, k, 0, 1); continue; }
        if (m.u16(u32(e + 0x12)) !== m.u16(u32(x + 6)) || m.u16(u32(e + 0x10)) !== m.u16(u32(x + 4))) continue;
        const who = r.esi = m.u32(u32(e + 4)) === NONE ? 0 : person(c, m, m.u32(u32(e + 4)));
        if (who === 0) return no(0x007fc126);
        const man = c.A(0x00722050, who);
        m.w32(u32(S + 0x18), man);
        if (man === 0) { gone(); continue; }
        const at = m.u8(u32(e + 8)), ban = at < 0x80 ? c.A(0x00769350, man, at) : 0;
        if (ban === 0) { gone(); continue; }
        r.edi = ban;
        if (c.X(who, 0x90) !== 0) {
          c.A(0x00649220, MSG);
          m.w8(u32(E - 4), 1);
          c.A(0x00557520, MSG, who, ban, e, 1);
          c.A(0x0064fd50, m.u32(u32(S + 0x14)), MSG, c.under([0], () => c.X(who, 0x90)), 0);
          m.w8(u32(E - 4), 0);
          m.w32(u32(S + 0x38), DATE_VT); m.w32(u32(S + 0x30), 0x00ab5e84); m.w32(MSG, 0x00ab534c);
        }
        if (m.u8(u32(e + 0x14)) !== 0) c.A(0x007fb130, m.u32(u32(S + 0x1c)), m.u32(u32(S + 0x18)), ban, e);
        gone();
      }
    } finally { done(); }
  });
  // 007fc250 (thiscall on the rules): the bans to be told today (the first
  // entries of the list +0x20): put with the player's, the news of them
  def(0x007fc250, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x104);
    t = u32(t);
    const done = seh(R, E, 0x00a7d50b);
    saveReg(R, u32(E - 0xf8), 'ebx');
    m.w32(u32(E - 0xec), t);
    m.w32(u32(E - 0xf0), 0);
    if (m.i16(u32(t + 0x28)) <= 0) { done(); return; }
    try {
      h('7fc285');
      const L = u32(t + 0x20), MSG = u32(S + 0x20);
      save(R, u32(E - 0xf8), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: L }), c = caller(R, S, r);
      r.ebx = lo(r.ebx === undefined ? 0 : r.ebx, 0);
      let i = 0, any = false;
      do {
        const n = r.esi = c.X(L, 0x24, m.u32(u32(S + 0x14)));
        if (m.u16(u32(n + 0x12)) !== m.u16(u32(TODAY + 2)) || m.u16(u32(n + 0x10)) !== m.u16(TODAY)) break;
        const man = r.edi = c.A(0x00722050, m.u32(n) === NONE ? 0 : person(c, m, m.u32(n)));
        r.ebx = 0;
        if (man !== 0) {
          h('7fc303');
          m.w8(u32(S + 0x1c), 0); m.w8(u32(S + 0x13), 0);
          if (c.a(0x007692b0, man, m.u32(u32(n + 4)), u32(S + 0x13)) === 0) { h('7fc31f'); m.w8(u32(S + 0x1c), 2); }
          c.A(0x0064a680, MSG);
          m.w32(u32(E - 4), 0);
          const rest = [m.u32(u32(n + 4)), 0, 0, 2, m.u32(u32(n + 8)), 0, m.u32(u32(S + 0x1c))];
          const who = c.under(rest, () => c.A(0x007ce5c0, vb(m, man, 4)));
          c.A(0x00558520, MSG, who, ...rest);
          if (m.u32(u32(n + 8)) !== 0) {
            const news = c.A(PART, null, m.u8(0x00d0d30e));
            c.A(0x0064fd50, news, MSG, m.u32(u32(n + 8)), 0);
          }
          if (m.u8(u32(S + 0x13)) !== 0 && m.u32(u32(n + 4)) !== 0) { h('7fc395'); c.X(m.u32(u32(n + 4)), 0, 1); }
          m.w32(u32(S + 0xa8), 0x00ab534c); m.w32(u32(S + 0x94), 0x00ab534c);
          m.w32(u32(n + 4), 0);
          m.w32(u32(E - 4), NONE);
          m.w32(MSG, 0x00bfad74); m.w32(u32(MSG + 4), 0x00bfad68);
          for (const k of [0xd4, 0x98, 0x84]) m.w32(u32(S + k), DATE_VT);
          c.A(0x004b33e0, MSG);
        }
        r.esi = i;
        c.X(L, 0xc, 0, i, 1);
        r.esi = ++i;
        any = true; r.ebx = 1;
        m.w32(u32(S + 0x14), i);
      } while (i16(i) < m.i16(u32(m.u32(u32(S + 0x18)) + 0x28)));
      if (!any) return;
      // the emptied places are closed up
      i = r.esi = m.i16(u32(L + 8)) - 1;
      m.w32(u32(S + 0x18), 0);
      for (; i > -1; r.esi = --i) if (m.u32(u32(m.u32(u32(L + 4)) + 4 * i)) === m.u32(u32(S + 0x18))) c.X(L, 0x10, i, 1, 1);
    } finally { done(); }
  });
  // 008050c0 (thiscall): a list with nothing due
  def(0x008050c0, 0, 'none', (R, t) => {
    const m = R.m, year = m.u16(u32(TODAY + 2));
    t = u32(t);
    saveReg(R, u32(R.sp - 0x10), 'esi');
    if (m.u16(u32(t + 0x1e)) <= year || m.u16(u32(t + 0x2a)) <= year) {
      (node ? require('./game-day-mdx.js') : root.CMGameDayMdx).seeding(R, t);
    }
  });
  def(0x007f1c50, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, u32(E - 8), 'ebx', 'edi');
    m.w32(u32(E - 8), 0);
    if (m.i16(u32(u32(t) + 0xc)) > 0) return no(0x007f1c63);
  });
  def(0x00435a00, 0, 'u8', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x112))));

  // 007383a0 (thiscall on the database; where to, the file; ret 8): one of
  // the staff by the number, a kind (only -1: with his own number) and a
  // mark (0: another form, not ported)
  def(0x007383a0, 2, 'u8', (R, t, out, f) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44);
    t = u32(t); out = u32(out); f = u32(f);
    const done = seh(R, E, 0x00a73f4f);
    try {
      save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: NONE, edi: t });
      const c = caller(R, S, r);
      const A = u32(S + 0x2c), B = u32(S + 0x20), num = u32(S + 0x14), own = u32(S + 0x18), state = u32(E - 4);
      m.w32(own, NONE);
      c.A(0x0097ac30, A);
      m.w32(state, 0);
      c.A(0x0097ac30, B);
      r.ebx = f; r.esi = out;
      m.w8(state, 1);
      m.w32(out, 0);
      if (c.a(0x009741b0, f, num) === 0) return no(0x007384c5);
      if (m.u16(num) !== 0xffff) {
        h('738411');
        if (c.a(0x009741a0, f, u32(S + 0x12)) === 0 || c.a(0x009741a0, f, u32(S + 0x13)) === 0) return no(0x007384c5);
        if (m.u8(u32(S + 0x13)) === 0) return no(0x007387a8);
        const kind = m.i8(u32(S + 0x12));
        if (kind > 0) {
          h('73844d');
          if (c.a(0x00974210, f, own) === 0) return no(0x007384c5);
          if (c.a(0x00419130, t, u32(E + 4), f, m.u32(u32(t + 0x2c))) === 0) return no(0x007384c5);
          if (c.a(0x00457ec0, t, u32(E + 8), f, m.u32(u32(t + 0x1c))) === 0) return no(0x007384c5);
          if (kind === 4) return no(0x0073848e);
        }
        if (kind === -1 && c.a(0x00974210, f, own) === 0) return no(0x007384c5);
        const id = m.i16(num);
        if (id < m.i32(u32(m.u32(u32(t + 0x18)) + 0x14))) return no(0x00738506);
        const x = c.A(0x004064a0, t, id);
        m.w32(out, x);
        if (m.u32(own) !== NONE && x !== 0 && c.X(x, 8) !== m.u32(own)) return no(0x0073855e);
        if (m.u32(own) !== NONE && x === 0) return no(0x0073855e);
        if (m.u8(u32(t + 0xac)) === 0) return no(0x0073875f);
      }
      m.w8(state, 0);
      c.A(0x0097acb0, B);
      m.w32(state, NONE);
      return lo(c.A(0x0097acb0, A), 1);
    } finally { done(); }
  });
  // 004064a0 (thiscall on the database; a number; ret 4): one of the staff
  def(0x004064a0, 1, 'u32', (R, t, id) => {
    const m = R.m, g = m.u32(u32(u32(t) + 0x18)), l = m.u32(g);
    if (i32(id) === -1) return 0;
    if (i32(id) < m.i32(u32(g + 0x14))) return caller(R, u32(R.sp + 8), regs(R, {})).X(u32(g + 0xc), 0x24, id);
    if (i32(id) >= m.i32(u32(l + 8))) return 0;                                // untested
    return caller(R, u32(R.sp + 8), regs(R, {})).X(l, 0x24, id);            // a jump
  });

  // ---- a player signed: 006ce120 and what it needs --------------------------------

  // 00808560 (thiscall; two clubs, a person, a place for a word, one for a
  // byte and a dword; ret 0x14): does a rule of the league stop the move (2)
  def(0x00808560, 5, 'u8', (R, t, a, b, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); a = u32(a); p = u32(p);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: p });
    const c = caller(R, S, r);
    const at0 = c.A(0x00723c90, p);
    r.ebx = a;
    m.w32(u32(E + 0xc), at0);
    if (u32(b) !== a) return lo(at0, 0);
    h('808583');
    const nat = m.u32(u32(a + 0x30));
    const team = () => c.A(0x0074d2e0, b), most = x => m.i8(u32(x + 0xa));
    let x = r.esi = c.A(0x008075f0, t, nat, p);
    if (x !== 0) {
      // how many moves of its kind so far
      h('808595');
      const k = [0, 0, m.i8(u32(x + 9))];
      const y = c.A(0x00755f60, c.under(k, team), ...k);
      if ((y !== 0 ? m.i8(u32(y + 4)) : 0) >= most(x)) return no(0x008085c2);
    }
    x = r.esi = c.A(0x00807710, t, nat, p);
    if (x !== 0) {
      // how many people its test counts
      h('8085f5');
      const k = m.u8(u32(x + 9)), fn = r.ebx = k === 0 ? 0x007295b0 : k === 1 ? 0x00729600 : 0x00729660;
      const tm = c.under([0], team), n = c.under([tm, 0], () => c.A(0x007220f0, p));
      if (c.a(fn, null, n, tm, 0) !== 0 && i16(c.A(0x00755ec0, c.under([fn], team), fn)) >= most(x)) return no(0x00808649);
      r.ebx = a;
    }
    if (c.A(0x00807830, t, a, at0) !== 0) return no(0x00808678);
    return 0;
  });
  // 006ce120 (thiscall on the transfer manager; a player, a club, the offer;
  // ret 0xc): he joins it: his contract's marks, a note of the move, the
  // histories and the managers told
  def(0x006ce120, 3, 'none', (R, t, s, club, offer) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); s = u32(s); club = u32(club); offer = u32(offer);
    m.w32(u32(E - 0x14), t);
    save(R, u32(E - 0x18), 'ebp', 'esi', 'edi');
    const r = regs(R, {});
    const c = caller(R, S, r);
    const w = (o, v) => m.w32(u32(E + o), v), k0 = m.u8(0x00d0d30c);
    m.w32(u32(E - 0x14), t);
    const reg = r.esi = c.A(PART, null, k0);
    const media = c.under([k0], () => c.A(PART, null, m.u8(0x00d0d326)));
    w(-8, media);
    const names = c.A(0x007ce5f0, m.u32(u32(reg + 8)));
    w(-0xc, names);
    const training = c.A(PART, null, m.u8(0x00d0d31f));
    r.edi = s;
    w(-4, training);
    const who = c.A(0x00722050, s);
    w(-0x10, who);
    const con = r.ebp = c.X(s, 0xdc);
    const list = c.A(0x006a6000, null);
    r.esi = offer;
    w(-0x18, list);
    const kind = () => c.x(offer, 0x2c);
    if (kind() === 3 && con === 0) return;                                  // untested
    saveReg(R, u32(E - 0x28), 'ebx');
    c.esp = u32(E - 0x28);
    r.ebx = club;
    const team = () => c.A(0x0074d2e0, club);
    const tie = c.A(0x006c02f0, t, club);
    w(4, tie);
    if (tie !== 0 && m.u8(u32(club + 0x24)) === 0 && kind() === 3) {
      h('6ce1d3');
      c.A(0x00807e60, tie, c.under([offer], team), offer);
      c.A(0x0065cc00, media, s, c.under([club], () => c.A(0x00723c90, s)), club);
    }
    const tm = team();
    c.A(0x0066f1a0, c.under([s, tm], () => c.A(0x0066ddd0, null)), s, tm);
    if (con !== 0 && who !== 0) {
      h('6ce219');
      m.w8(u32(E + 4), m.u8(u32(con + 0x26)) & 0xfd);
      c.A(0x00763e70, con, m.u32(u32(E + 4)));
      c.A(0x00763e70, con, m.u8(u32(E + 4)) & 0xbf);
      const own = m.u32(u32(con + 8));
      w(4, own);
      const staff = () => c.A(0x007220f0, s);
      c.A(0x006a6e90, list, own, c.under([u32(-0xa)], staff), u32(-0xa));
      r.ebp = own;
      c.A(0x006a6a40, list, own, staff());
    }
    const e = r.ebp = c.A(NEW, null, 0x20);
    if (e === 0) return;                                                    // untested
    noDate(m, u32(e + 0x14));
    m.w32(e, m.u32(u32(s + 8)));
    m.w32(u32(e + 4), club);
    const from = c.A(0x00722d30, s);
    m.w32(u32(e + 8), from);
    if (from === 0) m.w32(u32(e + 8), c.A(0x00723c90, s));
    m.w16(u32(e + 0x1a), m.u16(u32(TODAY + 2)));
    m.w16(u32(e + 0x18), m.u16(TODAY));
    m.w32(u32(e + 0xc), m.u32(u32(offer + 0x14)));
    m.w8(u32(e + 0x1c), m.u8(u32(offer + 0x18)));
    m.w8(u32(e + 0x10), kind() !== 3 ? 7 : 3);
    c.X(u32(t + 0x28), 4, e);
    // (ecx still holds the offer when its low byte is set)
    const loan = lo(offer, c.under([0], kind) === 4 ? 1 : 0);
    const k = c.under([0, 1, loan, 0], () => c.X(offer, 0x2c));
    const bought = lo(m.u32(offer), (k & 0xff) === 3 ? 1 : 0);             // (eax: its vtable, then al)
    const tail = [NONE, 0, bought, 0, 1, loan, 0];
    c.A(0x007cda50, names, s, c.under(tail, team), ...tail);
    c.X(m.u32(u32(club + 0x1c)), 0x2c, s, m.u8(u32(offer + 0x18)), club, 0, NONE, 1);
    if (c.A(0x007220f0, s) !== 0) c.A(0x006b8db0, training, c.under([club], () => c.A(0x007220f0, s)), club);
    const links = r.ebp = u32(c.A(0x00722030, s) + 0x54), next = u32(links + 0xc);
    m.w32(next, m.u32(u32(links + 4)));
    for (let n; (n = m.u32(next)) !== 0;) {
      const x = r.esi = m.u32(n);
      m.w32(next, m.u32(u32(n + 4)));
      if (x === 0) break;                                                   // untested
      const y = m.u32(u32(x + 4));
      if (y === 0) continue;                                                // untested
      if (m.u32(u32(y + 8)) !== m.u32(u32(club + 0x1c))) {
        // another club's: gone, unless he is there now
        h('6ce3db');
        const his = m.u32(u32(y + 8));
        w(4, his);
        if (c.A(0x00722d10, s) !== his) { h('6ce3f3'); c.A(0x005db860, links, x); }
        continue;
      }
      m.w16(u32(y + 0x1a), m.u16(u32(TODAY + 2)));
      m.w16(u32(y + 0x18), m.u16(TODAY));
      c.A(0x0075ef70, c.under([y], () => c.A(0x00722030, s)), y);
      m.w32(u32(x + 4), 0);
      c.A(0x005db860, links, x);
    }
    r.esi = who;
    if (who !== 0 && c.A(0x007cb1f0, who) !== 0) {
      h('6ce410');
      c.A(0x007cce40, names, c.A(0x007ce5c0, vb(m, who, 4)));
      c.A(0x007cad40, c.A(0x007cb1f0, who));
    }
    const old = c.A(0x00722d10, vb(m, who, 4));
    const tm2 = c.under([old], team);
    const pers = c.under([tm2, old], () => c.A(0x007ce5c0, vb(m, who, 4)));
    c.A(0x007dafe0, c.under([pers, tm2, old], () => c.A(0x007db090, null)), pers, tm2, old);
  });
  // 007cce40 (thiscall on the histories; a person; ret 4): his seasons at
  // the club he is at, from the year its team started (none matched)
  def(0x007cce40, 1, 'none', (R, t, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); who = u32(who);
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(E - 0xc), t);
    saveReg(R, u32(E - 0x14), 'esi');
    const r = regs(R, { ebp: who });
    const c = caller(R, u32(E - 0x14), r);
    const s = r.esi = c.A(0x00722050, who);
    if (s === 0) return;                                                    // untested
    saveReg(R, u32(E - 0x18), 'edi');
    if (m.u32(u32(s + 0x3c)) === 0) {                                       // untested
      h('7cce66');
      c.esp = u32(E - 0x18);
      const all = r.edi = c.A(0x007ce5f0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
      c.A(0x007cb160, all, c.A(0x00722050, vb(m, s, 4)));
    }
    const hist = r.esi = m.u32(u32(s + 0x3c));
    m.w32(u32(E - 8), hist);
    saveReg(R, S, 'ebx');
    c.esp = S;
    const club = r.ebx = c.X(who, 0x90);
    if (club === 0) return;                                                 // untested
    const nat = () => c.A(0x0074d2f0, club);
    if (nat() === 0 || c.X(nat(), 0x20, 1) === 0) return;                   // untested
    const year = m.u16(u32(c.X(nat(), 0x20, 1) + 0x3c));
    r.edi = year;
    m.w32(u32(E + 4), year);
    if (year === 0x76c) return;                                             // untested
    const list = r.ebp = c.A(0x007cca30, t, who, 0, 0);
    m.w32(u32(E - 4), list);
    if (list === 0) return;                                                 // untested
    const next = u32(list + 0xc);
    m.w32(next, m.u32(u32(list + 8)));
    for (let n; (n = m.u32(next)) !== 0;) {
      const x = r.esi = m.u32(n);
      m.w32(next, m.u32(u32(n + 8)));
      if (x === 0) break;                                                   // untested
      if (m.i16(u32(x + 4)) !== year) continue;
      const k = r.edi = m.u32(u32(x + 8));
      if (k !== 0) {
        const mine = c.X(club, 8);
        m.w32(u32(E - 0xc), mine);
        if (c.X(k, 8) === mine) {
          // this season's: its figures put in his history (007ca360)
          h('7ccf77');
          m.w8(u32(E + 4), 0);
          for (let j = 0; j < 6; m.w8(u32(E + 4), ++j)) {
            const f = r.edi = u32(x + 0x18 + 0x3c * j);
            r.ebx = lo(r.ebx, 0);
            m.w8(u32(E - 0xc), 0);
            r.ebp = m.u32(u32(E + 4));
            for (let i = 0; i < 0x1c;) {
              const w = r.esi = m.u32(u32(E - 0xc));
              c.A(0x007ca360, m.u32(u32(E - 8)), w, r.ebp, c.A(0x007c7d50, f, w));
              r.ebx = lo(r.ebx, ++i);
              m.w8(u32(E - 0xc), i);
            }
            r.ebp = list;
          }
          break;
        }
      }
      r.edi = year;
    }
    c.A(0x004ca380, list);
    c.A(0x009740b0, null, list);
  });
  // 0065cc00 (thiscall on the media; one of the staff, his club, another;
  // ret 0xc): both told of the move
  def(0x0065cc00, 3, 'none', (R, t, s, from, to) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), M = u32(S + 0x10);
    t = u32(t); s = u32(s); from = u32(from); to = u32(to);
    const done = seh(R, E, 0x00a69f58);
    try {
      save(R, u32(E - 0x40), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      c.A(0x00654280, M);
      r.esi = to; r.ebx = from; r.ebp = s;
      m.w32(u32(E - 4), 0);
      const fill = k => {
        m.w16(u32(S + 0x1a), m.u16(u32(TODAY + 2))); m.w16(u32(S + 0x18), m.u16(TODAY));
        m.w8(u32(S + 0x1c), m.u8(u32(TODAY + 4)));
        m.w8(u32(S + 0x20), k);
        m.w32(u32(S + 0x24), to); m.w32(u32(S + 0x28), from);
      };
      if (to !== 0 && c.A(0x0074f5b0, to, 1) !== 0) {
        const boss = c.A(0x007ce5c0, vb(m, c.A(0x0074f5b0, to, 1), 4));
        if (boss !== 0) {
          h('65cc68');
          fill(0x41);
          m.w32(u32(S + 0x2c), s);
          c.A(0x00657b40, t, boss, M);
        }
      }
      fill(0x42);
      c.A(0x00657b40, t, s, M);
    } finally { done(); }
  });
  def(0x0066f1a0, 2, 'none', (R, t) => {
    save(R, R.sp, 'ebx', 'edi');
    if (R.m.i16(u32(u32(t) + 0x44)) > 0) return no(0x0066f1ac);
  });
  // 00807e60 (thiscall; a team, an offer; ret 8): the tie it would end
  def(0x00807e60, 2, 'none', (R, t, tm, offer) => {
    const m = R.m, E = R.sp;
    t = u32(t); tm = u32(tm); offer = u32(offer);
    save(R, E, 'ebx', 'esi');
    if (tm === 0) return;                                                   // untested
    saveReg(R, u32(E - 0xc), 'edi');
    if (offer === 0) return;                                                // untested
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: t, esi: tm, edi: offer }));
    const x = c.X(tm, 0x34);
    const rule = c.A(0x008075f0, t, x, m.u32(u32(offer + 4)));
    if (rule !== 0) {
      // one more move of its kind
      h('807e8c');
      const y = c.A(0x00755f60, tm, 0, 1, m.i8(u32(rule + 9)));
      if (y !== 0) m.w8(u32(y + 4), m.u8(u32(y + 4)) + 1);
    }
  });
  def(0x007db090, 0, 'u32', R => {
    const m = R.m, E = R.sp, r = regs(R, {});
    const p = caller(R, E, r).A(PART, null, m.u8(0x00d0d30c));
    return caller(R, u32(E + 4), r).A(0x007ce600, m.u32(u32(p + 8)));       // a jump
  });

  // ---- the links of a page written out as text --------------------------------

  const NULL_KEY = 0x4e554c4c, SHARED = 0x00d4bd14, RAW_STRING = 0x00ab53f8, NUMBERS = 0x00eeefe4;
  // a buffer of the wide texts one longer: count more units of `src` at its end
  // (hdr: used +4, room +6, data +8; 004b1710 gives one that can be written)
  const grow = (c, m, hdr, count, src, more) => {
    const h1 = c.r.esi = c.A(0x004b1710, hdr, m.u16(u32(hdr + 4)) + count);
    const to = u32(m.u32(u32(h1 + 8)) + 2 * m.u16(u32(h1 + 4)));
    if (more) more(to);
    c.A(0x009797b0, null, to, src, count);
    m.w16(u32(to + 2 * count), 0);
    m.w16(u32(h1 + 4), m.u16(u32(h1 + 4)) + count);
    c.X(m.u32(SHARED), 8);
    return h1;
  };
  // 0097b1d0 (thiscall on a text's buffer; a narrow text, its length; ret
  // 8): appended -> the buffer
  def(0x0097b1d0, 2, 'u32', (R, t, s, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s); n = u32(n);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    if ((i32(s - m.u32(u32(t + 8))) >> 1 >>> 0) < m.u16(u32(t + 6))) return no(0x0097b1eb);
    const r = regs(R, { ebx: s, esi: t, edi: n, ebp: i32(s - m.u32(u32(t + 8))) >> 1 });
    return grow(caller(R, u32(E - 0x10), r), m, t, n, s, to => { r.ebp = to; });
  });
  // 0097bdb0 (thiscall on a text; a narrow text; ret 4): appended
  def(0x0097bdb0, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'ebx', 'esi');
    let n = 0;
    while (m.u8(u32(s + n)) !== 0) n++;
    const r = regs(R, { esi: t });
    r.ebx = lo(r.ebx, 0);
    m.w32(u32(t + 4), caller(R, u32(E - 8), r).A(0x0097b1d0, m.u32(u32(t + 4)), s, n));
    return t;
  });
  // 0097b9b0, 0097bb30 (thiscall; a character; ret 4): appended
  def(0x0097b9b0, 1, 'u32', (R, t, ch) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t });
    m.w8(u32(E + 4), ch);
    const h1 = grow(caller(R, u32(E - 0xc), r), m, m.u32(t), 1, u32(E + 4), to => { r.ebx = to; });
    m.w32(t, h1);
    return t;
  });
  def(0x0097bb30, 1, 'u32', (R, t, ch) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0097b9b0, u32(t + 4), ch);
    return t;
  });
  // 0097e9a0 (cdecl; a key of four characters, a text): put into it
  def(0x0097e9a0, 2, 'none', (R, _, key, text) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), one = u32(S + 0x10);
    key = u32(key); text = u32(text);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const plain = b => b >= 0x20 && b < 0x7f && ![0x3c, 0x3e, 0x26, 0x22, 0x27, 0x5c].includes(b);
    const at4 = [24, 16, 8, 0].map(k => (key >>> k) & 0xff);
    if (!at4.every(plain)) return no(0x0097ea49);
    const r = regs(R, { ebx: text, esi: m.u32(u32(text + 4)) });
    const c = caller(R, S, r);
    m.w8(one, at4[0]);
    const old = r.esi, off = i32(one - m.u32(u32(old + 8))) >> 1;
    r.ebp = u32(off);
    r.edi = 0;
    if ((off >>> 0) < m.u16(u32(old + 6))) return no(0x0097ea13);
    const first = r.esi = c.A(0x004b1710, old, 1);
    const to = r.edi = m.u32(u32(first + 8));
    c.A(0x009797b0, null, to, one, 1);
    m.w16(u32(to + 2), 0);
    m.w16(u32(first + 4), 1);
    c.X(m.u32(SHARED), 8);
    m.w32(u32(text + 4), first);
    r.edi = 0;
    for (let i = 1; i < 4; i++) {
      if (i < 3) m.w8(one, at4[i]);
      const cur = m.u32(u32(text + 4));
      const h1 = r.esi = c.A(0x004b1710, cur, m.u16(u32(cur + 4)) + 1);
      const w = u32(m.u32(u32(h1 + 8)) + 2 * m.u16(u32(h1 + 4)));
      if (w <= one) return no(0x0097eb9b);
      m.w16(w, at4[i]);
      m.w16(u32(w + 2), 0);
      m.w16(u32(h1 + 4), m.u16(u32(h1 + 4)) + 1);
      c.X(m.u32(SHARED), 8);
      m.w32(u32(text + 4), h1);
    }
  });

  // 009837a0 (thiscall on a value's handler; the value, a text, a key; ret
  // 0xc): written as an element, its number by vf 0x18 or 0x1c
  def(0x009837a0, 3, 'none', (R, t, v, out, key) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), A = u32(S + 0x20), B = u32(S + 8), D = u32(S + 0x14), K = u32(S + 0x2c), state = u32(E - 4);
    t = u32(t); v = u32(v); out = u32(out); key = u32(key);
    const done = seh(R, E, 0x00a8aab0);
    try {
      save(R, u32(E - 0x3c), 'esi', 'edi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      const kind = r.edi = c.X(t, 4);
      c.A(0x0097ac30, A); m.w32(state, 0);
      c.A(0x0097ac30, B); m.w8(state, 1);
      c.A(0x0097ac30, D); m.w8(state, 2);
      r.esi = key;
      if (key !== NULL_KEY) {
        c.A(0x0097ac30, K);
        m.w8(state, 3);
        c.A(0x0097cef0, A, 0x00c4679c);
        c.A(0x0097e9a0, null, key, K);
        c.A(0x0097bb70, A, u32(K + 4));
        c.A(0x0097bdb0, A, 0x00c46798);
        m.w8(state, 2);
        c.A(0x0097acb0, K);
      }
      if (kind !== 1 && kind !== 2) return no(m.u32(u32(0x009839d8 + 4 * (kind - 1))));
      h('98385a:' + kind);
      const [name, slot, fmt] = kind === 1 ? [0x00c4678c, 0x18, 0x00c46780] : [0x00c46774, 0x1c, 0x00c46768];
      c.A(0x0097cef0, B, name);
      const by = m.u32(u32(v + 8));
      if (by === 0) return no(kind === 1 ? 0x0098387a : 0x009838b8);
      c.A(0x0097cf80, null, D, fmt, c.X(by, slot, v));
      r.esi = out;
      c.A(0x0097ab00, out, B);
      c.A(0x0097bb70, out, u32(A + 4));
      c.A(0x0097bb70, out, u32(D + 4));
      c.A(0x0097bdb0, out, 0x00c46740);
      m.w8(state, 1); c.A(0x0097acb0, D);
      m.w8(state, 0); c.A(0x0097acb0, B);
      m.w32(state, NONE); c.A(0x0097acb0, A);
    } finally { done(); }
  });
  // 00985910 (thiscall on a group; a text, a key; ret 8): its fields written
  // one after the other, the group around them
  def(0x00985910, 2, 'none', (R, t, out, key) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), A = u32(S + 0x18), B = u32(S + 0xc), K = u32(S + 0x24), state = u32(E - 4);
    t = u32(t); out = u32(out); key = u32(key);
    const done = seh(R, E, 0x00a8ac80);
    try {
      save(R, u32(E - 0x30), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      c.A(0x0097ac30, A);
      const n = m.i16(u32(t + 0xc));
      r.ebx = lo16(r.ebx, n);
      r.esi = 0;
      m.w32(state, 0);
      if (n > 0) {
        const list = r.edi = u32(t + 4);
        saveReg(R, u32(S - 4), 'ebp');
        c.esp = u32(S - 4);
        for (let i = 0; i < n; i++) {
          r.esi = u32(i);
          c.A(0x0097ac30, B);
          m.w8(state, 1);
          const k = r.ebp = m.u32(m.u32(c.X(list, 0x20, i)));
          c.A(0x00983230, u32(m.u32(c.X(list, 0x20, i)) + 4), B, k);
          c.A(0x0097bb70, A, u32(B + 4));
          m.w8(state, 0);
          c.A(0x0097acb0, B);
        }
        r.esi = u32(n);
        r.ebp = u32(R.regs && R.regs.ebp);
        c.esp = S;
      }
      if (c.a(0x0097a690, A) !== 0) return no(0x009859b2);
      c.A(0x0097ac30, B);
      r.esi = key;
      r.ebx = lo(r.ebx, 2);
      m.w8(state, 2);
      if (key !== NULL_KEY) {
        h('9859e0');
        c.A(0x0097ac30, K);
        m.w8(state, 3);
        c.A(0x0097cef0, B, 0x00c45da0);
        c.A(0x0097e9a0, null, key, K);
        c.A(0x0097bb70, B, u32(K + 4));
        c.A(0x0097bdb0, B, 0x00c1e96c);
        m.w8(state, 2);
        c.A(0x0097acb0, K);
      }
      r.esi = out;
      c.A(0x0097cef0, out, 0x00c46d80);
      c.A(0x0097bb70, out, u32(B + 4));
      c.A(0x0097bdb0, out, 0x00c255d0);
      c.A(0x0097bb70, out, u32(A + 4));
      c.A(0x0097bdb0, out, 0x00c46d74);
      m.w8(state, 0); c.A(0x0097acb0, B);
      m.w32(state, NONE); c.A(0x0097acb0, A);
    } finally { done(); }
  });
  // 00983230 (thiscall on a value; a text, a key; ret 8): by its handler
  def(0x00983230, 2, 'none', (R, t, out, key) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: u32(out) })).X(R.m.u32(u32(t + 8)), 0x58, t, out, key);
  });
  // the handler of a group: 00984d80 (a value, a text, a key; ret 0xc),
  // 00984cf0 (from, to; ret 8: copied), 00984760 (a value; ret 4: let go)
  def(0x00984d80, 3, 'none', (R, _, v, out, key) => { caller(R, R.sp, regs(R, {})).A(0x00985910, R.m.u32(u32(v)), out, key); });
  def(0x00984cf0, 2, 'none', (R, _, from, to) => {
    const m = R.m, E = R.sp;
    from = u32(from); to = u32(to);
    const done = seh(R, E, 0x00a8ac2b);
    saveReg(R, u32(E - 0x14), 'esi');
    const c = caller(R, u32(E - 0x14), regs(R, {}));
    const p = c.A(NEW, null, 0x14);
    m.w32(u32(E - 0x10), p);
    c.r.esi = from;
    m.w32(u32(E - 4), 0);
    m.w32(to, p === 0 ? 0 : c.A(0x009863a0, p, m.u32(from)));
    m.w32(u32(to + 8), m.u32(u32(from + 8)));
    done();
  });
  def(0x00984760, 1, 'none', (R, _, v) => {
    const m = R.m;
    v = u32(v);
    saveReg(R, u32(R.sp - 4), 'esi');
    if (m.u32(v) !== 0) caller(R, u32(R.sp - 4), regs(R, { esi: v })).X(m.u32(v), 0, 1);
    m.w32(u32(v + 8), 0);
  });
  // 00986130 (thiscall on a group; another; ret 4): its fields copied into
  // this one
  def(0x00986130, 1, 'none', (R, t, from) => {
    const m = R.m, E = R.sp;
    t = u32(t); from = u32(from);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi');
    const n = m.i16(u32(from + 0xc)), list = u32(from + 4);
    if (n <= 0) return;                                                     // untested
    save(R, u32(E - 0xc), 'ebx', 'edi');
    const r = regs(R, { ebp: n, edi: list });
    const c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i < n; i++) {
      r.esi = u32(i);
      const key = r.ebx = m.u32(m.u32(c.X(list, 0x20, i)));
      c.A(0x00986090, t, key, u32(m.u32(c.X(list, 0x20, i)) + 4));
    }
  });
  // 00986430 (thiscall; 1: freed too; ret 4): a group destroyed
  def(0x00986430, 1, 'u32', (R, t, flag) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x00986400, t);
    if ((flag & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });
  // a group's list of fields: 00985d40 (thiscall; a field; ret 4) added,
  // five more places when full; 00986050 (where a field is; ret 4) one let
  // go (00986080) and given back to the pool (00985700, cdecl)
  def(0x00985d40, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebx');
    const room = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === room) {
      save(R, u32(E - 4), 'ebp', 'esi', 'edi');
      const size = u32(i16(room + 5) * 4), old = m.u32(u32(t + 4));
      m.w16(u32(t + 0xc), room + 5);
      const p = u32(R.realloc(old, size));
      if (p === 0) return no(0x00985d73);
      m.w32(u32(t + 4), p);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), x);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });
  def(0x00986050, 1, 'none', (R, _, at0) => {
    const m = R.m, E = R.sp;
    at0 = u32(at0);
    save(R, E, 'esi', 'edi');
    const p = m.u32(at0);
    if (p === 0) return;                                                    // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: p, edi: at0 }));
    c.A(0x00986080, p);
    c.A(0x00985700, null, p);
    m.w32(at0, 0);
  });
  def(0x00986080, 0, 'none', (R, t) => caller(R, u32(R.sp + 4), regs(R, {})).A(0x00982fd0, u32(t + 4)));
  def(0x00985700, 1, 'none', (R, _, p) => { caller(R, R.sp, regs(R, {})).A(0x009be530, R.m.u32(0x00eeefdc), p); });
  // 00983bb0 (from, to; ret 8): a value of three dwords copied
  def(0x00983bb0, 2, 'none', (R, _, from, to) => { for (const k of [0, 4, 8]) R.m.w32(u32(u32(to) + k), R.m.u32(u32(u32(from) + k))); });
  def(0x00983b40, 0, 'u32', () => 2);
  def(0x004011f0, 0, 'u32', R => R.m.u32(0x00d4426c));

  // 00977a60 (cdecl; a text, a number): the number with its ending
  def(0x00977a60, 2, 'none', (R, _, out, n) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c), buf = u32(S + 8);
    out = u32(out); n = i32(n);
    save(R, u32(E - 0x64), 'esi', 'edi');
    // 1st, 2nd, 3rd (not 11th to 13th of a hundred); 1 has a text of its own
    const k = n % 10, own = k >= 1 && k <= 3 && n % 100 !== k + 10;
    h('77a60:' + (n === 1 ? 'one' : own ? k : 0));                          // one, 3: untested
    const c = caller(R, S, regs(R, { esi: u32(n), edi: out }));
    c.A(0x0097d920, out, n === 1 ? 0x00c45a40 : own ? [0x00c45a28, 0x00c45a10, 0x00c459f8][k - 1] : 0x00c459e0, 0);
    // (swprintf, the import 00ab514c: a format with one %d)
    const text = [];
    for (let p = 0x00c459cc, ch; (ch = m.u16(p)) !== 0; p += 2) {
      if (ch !== 0x25) { text.push(ch); continue; }
      if (m.u16(p + 2) !== 0x64) return no(0x00977af8);
      text.push(0x31);
      p += 2;
    }
    text.forEach((ch, i) => m.w16(u32(buf + 2 * i), ch));
    m.w16(u32(buf + 2 * text.length), 0);
    c.A(0x00978b90, out, n, 1, buf, NUMBERS);
  });

  // 009957f0 (thiscall on a date; a text, a format; ret 8), 00976400 (the
  // same): the date as the format says; ported: the one of 00d442ec, the
  // weekday, the day, the month and the year, and those of 00d442b8 and
  // 00d442d0 (untested), the month and the year
  const same = (m, a, b) => { for (let i = 0; ; i++) { const x = m.u8(u32(a + i)); if (x !== m.u8(u32(b + i))) return false; if (x === 0) return true; } };
  const holds = (m, a, b) => {
    for (let i = 0; ; i++) {
      let k = 0;
      for (; m.u8(u32(b + k)) !== 0; k++) if (m.u8(u32(a + i + k)) !== m.u8(u32(b + k))) break;
      if (m.u8(u32(b + k)) === 0) return true;
      if (m.u8(u32(a + i)) === 0) return false;
    }
  };
  def(0x009957f0, 2, 'u8', (R, t, out, fmt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), A = u32(S + 0x20), B = u32(S + 0x14), state = u32(E - 4);
    t = u32(t); fmt = u32(fmt);
    const done = seh(R, E, 0x00a8b9e0);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      c.A(0x0097ac30, A); r.esi = RAW_STRING; m.w32(A, RAW_STRING); m.w32(state, 0);
      c.A(0x0097ac30, B); m.w32(B, RAW_STRING); m.w8(state, 1);
      m.w8(u32(S + 0x10), c.A(0x00976160, t));
      r.ebx = c.A(0x00976110, t);
      r.ebp = c.A(0x00976090, t);
      r.esi = fmt;
      if (holds(m, fmt, 0x00d44ae8)) return no(0x00995872);
      if (holds(m, fmt, 0x00d44af4)) return no(0x0099594e);
      const v = c.A(0x00976400, t, out, fmt);
      r.ebx = lo(r.ebx, v);
      m.w8(state, 0); c.A(0x00401290, B);
      m.w32(state, NONE);
      return lo(c.A(0x00401290, A), v);
    } finally { done(); }
  });
  const WEEKDAYS = [0x00afd064, 0x00afd048, 0x00afd02c, 0x00afd008, 0x00afcfe8, 0x00afcfcc, 0x00afcfac];
  const MONTHS = [0x00c4572c, 0x00c45708, 0x00c456e8, 0x00c456c8, 0x00c456ac, 0x00c45690, 0x00c45674, 0x00c45654, 0x00c4562c, 0x00c4560c, 0x00c455e8, 0x00c455c4];
  const WEEKDAYS2 = [0x00c45518, 0x00c455ac, 0x00c45594, 0x00c45578, 0x00c45560, 0x00c45548, 0x00c45530];
  const MONTHS2 = [0x00c45734, 0x00c45714, 0x00c456f0, 0x00c456d0, 0x00c456b0, 0x00c45698, 0x00c4567c, 0x00c4565c, 0x00c45638, 0x00c45614, 0x00c455f4, 0x00c455d0];
  def(0x00976400, 2, 'u8', (R, t, out, fmt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), A = u32(S + 0x24), B = u32(S + 0x18), state = u32(E - 4);
    t = u32(t); out = u32(out); fmt = u32(fmt);
    const done = seh(R, E, 0x00a88090);
    try {
      save(R, u32(E - 0x30), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t });
      const c = caller(R, S, r);
      c.A(0x0097ac30, A); r.esi = RAW_STRING; m.w32(A, RAW_STRING); m.w32(state, 0);
      c.A(0x0097ac30, B); m.w32(B, RAW_STRING); m.w8(state, 1);
      const starts = c.a(0x00975bd0, null, m.u16(u32(t + 6))) !== 0 ? 0x00d44288 : 0x00d44270;
      let month = 0xb;
      while (month >= 0 && m.i16(u32(starts + 2 * month)) >= m.i16(u32(t + 4))) month--;
      if (month < 0) return no(0x0097647d);
      m.w8(u32(S + 0xf), month);
      r.esi = u32(month);
      const day = c.A(0x00976110, t);
      m.w32(u32(S + 0x10), day);
      const week = c.A(0x00976090, t);
      r.edi = fmt;
      m.w32(u32(S + 0x14), week);
      let n = 0;
      if (fmt !== 0) while (m.u8(u32(fmt + n)) !== 0) n++;
      m.w32(u32(E + 8), n);
      const end = () => {
        r.esi = RAW_STRING;
        m.w32(B, RAW_STRING); m.w8(state, 2); c.A(0x009c58d0, B);
        m.w8(state, 0); c.A(0x0097acb0, B);
        m.w32(A, RAW_STRING); m.w32(state, 3); c.A(0x009c58d0, A);
        m.w32(state, NONE);
        return lo(c.A(0x0097acb0, A), 0);
      };
      const num = (k, v) => c.A(0x00979560, out, k, v, NUMBERS), str = (k, s) => c.A(0x00979600, out, k, s, NUMBERS);
      const first = lit => { r.esi = out; c.A(0x00977690, out, lit, 0); };
      const nth = u32(i16(week) - 1), dayOf = () => i16(m.u16(u32(S + 0x10))), year = () => m.i16(u32(t + 6));
      const inShort = () => { if (nth <= 6) c.A(0x00977690, A, WEEKDAYS2[nth], 0); };
      const byNumbers = () => { num(1, dayOf()); num(2, i16(month + 1)); num(3, year()); return end(); };
      if (n === 0 || same(m, fmt, 0x00d442a0)) { first(0x00c457a0); return byNumbers(); }
      if (same(m, fmt, 0x00d442a8)) { inShort(); first(0x00c45968); str(1, A); return byNumbers(); }
      if (same(m, fmt, 0x00d442b4)) { if (nth <= 6) c.A(0x00977690, out, WEEKDAYS[nth], 0); return end(); }
      if (same(m, fmt, 0x00d442e0)) {
        if (nth <= 6) c.A(0x00977690, A, WEEKDAYS[nth], 0);      // (not said)
        c.A(0x00977690, B, MONTHS[month], 0);
        first(0x00c458b8); num(1, dayOf()); str(2, B); num(2, year());
        return end();
      }
      const short = same(m, fmt, 0x00d442b8) ? 1 : same(m, fmt, 0x00d442d0) ? 2 : 0;
      if (short !== 0) {
        c.A(0x00977690, B, (short === 1 ? MONTHS2 : MONTHS)[month], 0);
        r.esi = out;
        c.A(0x00977690, out, short === 1 ? 0x00c45930 : 0x00c458f8, 0);
        c.A(0x00979600, out, 1, B, NUMBERS);
        c.A(0x00979560, out, 1, m.i16(u32(t + 6)), NUMBERS);
        return end();
      }
      if (same(m, fmt, 0x00d442f4)) {
        inShort();
        c.A(0x00977690, B, MONTHS2[month], 0);
        first(0x00c45810); str(1, A); num(1, dayOf()); str(2, B);
        return end();
      }
      if (!same(m, fmt, 0x00d442ec)) {
        if (!same(m, fmt, 0x00d44304)) return end();                        // untested
        c.A(0x00977690, B, MONTHS[month], 0);
        first(0x00c457dc); num(1, dayOf()); str(1, B);
        return end();
      }
      const w = u32(i16(week) - 1);
      if (w <= 6) c.A(0x00977690, A, WEEKDAYS[w], 0);
      c.A(0x00977690, B, MONTHS[month], 0);
      r.esi = out;
      c.A(0x00977690, out, 0x00c45858, 0);
      c.A(0x00979600, out, 1, A, NUMBERS);
      c.A(0x00979560, out, 1, i16(m.u16(u32(S + 0x10))), NUMBERS);
      c.A(0x00979600, out, 2, B, NUMBERS);
      c.A(0x00979560, out, 2, m.i16(u32(t + 6)), NUMBERS);
      return end();
    } finally { done(); }
  });
  def(0x00983b90, 1, 'none', (R, _, v) => { v = u32(v); R.m.w32(v, 0xdeaddead); R.m.w32(u32(v + 4), 0xdeaddead); R.m.w32(u32(v + 8), 0); });
  def(0x00984660, 1, 'u32', (R, _, v) => R.m.u32(u32(v)));

  // ---- a match filed: 007e04a0, the players tired by it: 0060d050 --------------

  // 007de3e0 (thiscall on the match statistics; a match's record; ret 4):
  // which of the files keeps it: 3 for a match of no human's
  def(0x007de3e0, 1, 'u8', (R, t, rec) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34);
    rec = u32(rec);
    const done = seh(R, E, 0x00a7bb1e);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      const whose = part(R, c, m, E, 0x00d554ec, 0x00d554e8, 0x00d0d309);
      const k = m.u8(0x00d0d30d);
      const a = r.edi = c.A(PART, null, k);
      m.w32(u32(S + 0x1c), a);
      m.w32(u32(S + 0x14), c.under([k], () => c.A(PART, null, m.u8(0x00d0d31e))));
      r.esi = rec;
      r.ebp = m.u32(u32(rec + 0x14)); r.ebx = m.u32(u32(rec + 0x1c));
      m.w8(u32(S + 0x11), 1);
      m.w32(u32(S + 0x20), r.ebp); m.w32(u32(S + 0x24), r.ebx);
      if (m.u8(u32(rec + 0xe0)) === 0 && c.a(0x004359c0, whose) !== 0) {
        const comp = () => m.u32(u32(rec + 8));
        if (comp() === 0) return 3;                                         // untested
        if (c.x(comp(), 0x1c, 1) === 0) return 3;                           // untested
        if (c.x(comp(), 0x38) === 0 && c.x(comp(), 0x34) === 0) return 3;
        m.w8(u32(S + 0x11), 2);                                             // untested
      }
      return (node ? require('./game-day-m22.js') : root.CMGameDayM22).keepWhere(c, m, rec, S, [r.ebp, r.ebx]);
    } finally { done(); }
  });
  // 007dd8f0 (thiscall on one of its files; the number of a block; ret 4):
  // the block's place taken from the index and put on the free chain
  def(0x007dd8f0, 1, 'none', (R, t, own) => {
    const m = R.m, E = R.sp, S = u32(E - 0x468), F = u32(S + 0x20), rec = u32(S + 0x10), state = u32(E - 4);
    t = u32(t); own = u32(own);
    const done = seh(R, E, 0x00a7b9b1);
    try {
      save(R, u32(E - 0x458), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t });
      const c = caller(R, S, r);
      c.A(0x00401110, F);
      r.ebx = NONE;
      m.w32(state, 0);
      m.w32(rec, 0x00becc2c); m.w32(u32(S + 0x14), NONE); m.w32(u32(S + 0x18), NONE);
      r.edi = own;
      m.w8(state, 1);
      if (m.i32(own) === -1) return no(0x007dd94b);
      r.ebp = 0x00ab534c;
      if (body()) c.A(0x00975390, F);
      m.w32(rec, 0x00ab534c);
      m.w32(state, NONE);
      c.A(0x00401170, F);

      function body() {
        // (the file's type goes by value, as in 0060fe50)
        const V = u32(S - 0x1c), day = u32(t + 0x88), name = u32(t + 0xc);
        m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 5);
        m.w32(V, 0x00ab60ac);
        m.w32(u32(V + 4), m.u32(day)); m.w32(u32(V + 8), m.u32(u32(day + 4))); m.w16(u32(V + 0xc), m.u16(u32(day + 8)));
        m.w32(u32(S + 0x1c), V);
        m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), t);
        const sp = R.sp;
        R.sp = u32(S - 0x28);
        let v;
        try { v = r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, F, t, name, V, 5, 1, 0))); } finally { R.sp = sp; }
        if ((v & 0xff) === 0) return false;                                 // untested
        c.X(u32(t + 0x98), 4, u32(m.u32(own) << 3));
        const seek = () => c.a(0x00975440, F, u32(m.u32(own) << 3)) !== 0;
        if (!seek() || c.x(rec, 8, F) === 0) return false;                  // untested
        r.edi = m.u32(own);
        m.w32(u32(S + 0x18), NONE);
        return seek() && c.x(rec, 4, F) !== 0;
      }
    } finally { done(); }
  });
  // 007dd830 (cdecl; a number, a text): the name of a match's file
  def(0x007dd830, 2, 'none', (R, _, id, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), state = u32(E - 4);
    const done = seh(R, E, 0x00a7b980);
    const c = caller(R, S, regs(R, {}));
    c.A(0x0097ac30, S);
    m.w32(S, 0x00ab53f8);
    m.w32(state, 0);
    c.A(0x0097cef0, S, 0x00c266e8);
    c.A(0x00979560, S, 1, id, 0x00eeefe4);
    c.A(0x009817b0, out, S);
    m.w32(S, 0x00ab53f8);
    m.w32(state, 1);
    c.A(0x009c58d0, S);
    m.w32(state, NONE);
    c.A(0x0097acb0, S);
    done();
  });
  // 007dddc0 (thiscall; -, a record, its number, a mark; ret 0x10): the file
  // it had removed
  def(0x007dddc0, 4, 'u8', (R, t, a, rec, id, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4ec), F = u32(S + 0xc), name = u32(S + 0x2c), type = u32(S + 0x18), state = u32(E - 4);
    const done = seh(R, E, 0x00a7ba8d);
    try {
      save(R, u32(E - 0x4e0), 'ebx', 'esi', 'edi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      c.A(0x009800e0, F, 0x00eee4e0);
      m.w32(state, 0);
      c.A(0x00981770, name, 0x00ab6849);
      r.ebx = lo(r.ebx, 1);
      m.w8(state, 1);
      c.A(0x007dd830, null, id, name);
      r.edi = 0x00ab534c;
      if ((mark & 0xff) === 0) {
        if (u32(a) !== 0) {                                      // the match itself, written to it
          h('7ddf3a');
          const F2 = u32(S + 0xa4), T3 = u32(S - 0x1c);
          a = r.esi = u32(a);
          c.A(0x00401110, F2);
          m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0xe0); m.w32(u32(S - 0xc), 4);
          m.w32(u32(S + 0x28), T3);
          m.w8(state, 6);
          m.w32(T3, 0x00ab60ac);
          c.esp = T3;
          c.A(0x00401090, T3, 0x00adda88);
          c.esp = S;
          m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), F);
          const sp = R.sp;                                        // (the kind goes by value, 0x10 bytes)
          let good;
          R.sp = u32(S - 0x28);
          try { good = (B.withRegs(R, r, () => R.call(0x009750a0, F2, F, name, T3, 4, 0xe0, 0)) & 0xff) !== 0; } finally { R.sp = sp; }
          good = good && c.x(a, 4, F2) !== 0;
          if (good) c.A(0x00975390, F2);
          m.w8(state, 1);
          c.A(0x00401170, F2);
          m.w32(name, 0x00ab534c);
          m.w32(state, NONE);
          return lo(c.A(0x0097f700, F), good ? 1 : 0);
        }
        // kept: the file of a finished match takes the name of the record
        h('7dde78');
        const other = u32(S + 0x68), T2 = u32(S - 0x10);
        c.A(0x00981770, other, 0x00ab6849);
        m.w8(state, 3);
        c.A(0x007dd740, null, u32(u32(rec) + 4), other);
        r.esi = 0x00ab60ac;
        m.w32(type, 0x00ab60ac);
        c.A(0x00401090, type, 0x00adda88);
        m.w8(state, 4);
        c.A(0x00980720, F, name, type);
        m.w32(type, 0x00ab60ac);
        c.A(0x00401090, type, 0x00adda88);
        m.w32(u32(S + 0x28), T2);
        m.w8(state, 5);
        m.w32(T2, 0x00ab60ac);
        c.esp = T2;
        c.A(0x00401090, T2, 0x00adda88);
        c.esp = S;
        const w = i => m.u32(u32(T2 + 4 * i));
        if (c.a(0x004e77c0, F, other, type, name, w(0), w(1), w(2), w(3)) === 0) return no(0x007ddf31);
        m.w32(name, 0x00ab534c);
        m.w32(state, NONE);
        return lo(c.A(0x0097f700, F), 1);
      }
      m.w32(type, 0x00ab60ac);
      c.A(0x00401090, type, 0x00adda88);
      m.w8(state, 2);
      c.A(0x00980720, F, name, type);
      m.w32(name, 0x00ab534c);
      m.w32(state, NONE);
      return lo(c.A(0x0097f700, F), 1);
    } finally { done(); }
  });
  // 007de2d0 (thiscall on an array; where to, an index; ret 8)
  def(0x007de2d0, 2, 'u32', (R, t, out, i) => {
    const m = R.m;
    t = u32(t);
    if (i32(i) < 0 || i32(i) >= m.i32(u32(t + 8))) return no(0x007de2ec);
    m.w32(u32(out), m.u32(u32(m.u32(u32(t + 4)) + 4 * i32(i))));
    return u32(out);
  });
  def(0x007bb6f0, 0, 'u32', (R, t) => (R.m.u32(u32(u32(t) + 0x4c)) !== 0 && R.m.u8(u32(u32(t) + 0x8d)) <= 1 ? 1 : 0));
  // 007e04a0 (thiscall on the match statistics; a match, its record, -; ret
  // 0xc): the record filed: numbered, in place of the oldest one when the
  // ring of its kind is full
  def(0x007e04a0, 3, 'none', (R, t, mt, rec, a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), slot = u32(E + 8);
    t = u32(t); mt = u32(mt); rec = u32(rec);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi');
    const r = regs(R, { ebp: rec, esi: t });
    const c = caller(R, u32(E - 0xc), r);
    const k = i8(c.A(0x007de3e0, t, rec));
    if (k === -1) return no(0x007e05b7);
    save(R, u32(E - 0xc), 'ebx', 'edi');
    c.esp = S;
    r.edi = u32(k);
    const ring = r.ebx = u32(t + 12 * k), count = u32(ring + 0x10);
    m.w32(slot, NONE);
    const id = u32(m.u32(u32(ring + 0xc)) + m.u32(count));
    m.w32(u32(rec + 0x68), id);
    m.w32(u32(rec + 0x12b8), id);
    const filled = u32(t + (k + 0x131) * 16);
    m.w32(u32(S + 0x10), filled);
    if (m.i32(count) < m.i32(filled)) {
      h('7e04f3');
      const v = c.X(u32(t + 0x1308 + 16 * k), 0x24, m.u32(count));
      c.X(u32(t + 0x12f8), 0x24, slot, v);
      c.A(0x007dd8f0, m.u32(u32(t + 0x12f4)), slot);
    }
    c.A(0x007dff10, m.u32(u32(t + 0x12f4)), slot, rec, 0);
    if (m.i32(count) >= m.i32(filled)) {
      // a new place: out of the free numbers' list, onto this ring's
      h('7e0550');
      const v = c.X(u32(t + 0x12f8), 4, m.u32(slot));
      r.edi = u32(k << 4);
      c.X(u32(t + 0x1308 + 16 * k), 4, v);
    }
    m.w32(count, m.u32(count) + 1);
    if (m.i32(count) >= m.i32(u32(ring + 8))) { h('7e0589'); m.w32(count, 0); }
    c.A(0x007dddc0, t, a, rec, m.u32(u32(rec + 0x68)), m.u8(u32(mt + 8)));
  });

  // 008c1bc0 (thiscall on a player's record): three fifths of his +0xd, and
  // 40, 1 .. 100; 00608060 (thiscall; five; ret 0x14) an entry filled in
  def(0x008c1bc0, 0, 'u8', (R, t) => {
    const v = i8(div(3 * R.m.i8(u32(u32(t) + 0xd)), 5) + 0x28);
    return v > 0x64 ? 0x64 : v < 1 ? 1 : v;                                 // (both ends untested)
  });
  def(0x00608060, 5, 'u32', (R, t, who, x, y, b, e) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, who); m.w16(u32(t + 4), x); m.w16(u32(t + 6), y); m.w8(u32(t + 8), b); m.w32(u32(t + 0xc), e);
    return t;
  });
  // 0060d050 (thiscall on the injury manager; a match, its two teams'
  // things; ret 8): every player who played: how tired, a note in the list
  // +0x4c; who was hurt in it: his injury drawn, a note in the list +0x3c
  def(0x0060d050, 2, 'u32', (R, t, mt, teams) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), state = u32(E - 4), idx = u32(E + 8);
    t = u32(t); mt = u32(mt); teams = u32(teams);
    const done = seh(R, E, 0x00a67326);
    try {
      m.w32(u32(E - 0x30), t);
      if (teams === 0 || mt === 0) return teams;                                  // untested
      saveReg(R, u32(E - 0x44), 'esi');
      const rec = m.u32(u32(mt + 0x90));
      m.w32(u32(S + 0x28), rec);
      if (rec === 0) return teams;                                          // untested
      save(R, u32(E - 0x44), 'ebx', 'ebp', 'edi');
      const r = regs(R, { esi: rec });
      const c = caller(R, S, r);
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      wd(0x24, 0); wd(0x2c, teams + 0x10); wd(0x30, rec + 0x5a8); wd(0x34, 2);
      for (let side = 0; side < 2; side++) {
        const e = m.u32(d(0x2c)), base = d(0x30);
        wd(0x1c, e);
        if (e !== 0 && m.i8(base) > 0) {
          m.w8(idx, 0);
          do {
            player(e, base, m.i8(idx), side);
            r.esi = rec;
            m.w8(idx, m.u8(idx) + 1);
          } while (m.i8(idx) < m.i8(base));
        }
        r.ebp = u32(side + 1);
        wd(0x24, side + 1); wd(0x2c, d(0x2c) + 8); wd(0x30, base + 0x688); wd(0x34, 1 - side);
      }
      return u32(teams + 0x20);             // the walk's place, left in eax

      function player(e, base, k, side) {
        wd(0x3c, k);
        const st = r.ebp = u32(base + (k << 6) + 0xc0), b = o => m.u8(u32(st + o));
        wd(0x40, st);
        if (m.i32(u32(st + 4)) === -1) return;
        const who = look(c, m, PEOPLE, m.u32(u32(st + 4)));
        wd(0x10, who);
        if (who === 0) return;                                              // untested
        const s = r.ebx = c.A(0x00722050, who);
        if (s === 0) return;                                                // untested
        // the minutes he played: up to the last, his sending off or the end
        let mins = b(0x21) || b(0x1d) || m.u8(u32(rec + 0xe2));
        if (k >= 0xb) {
          if (b(0x1f) === 0) return;
          mins = (mins - b(0x1f)) & 0xff;
        }
        m.w8(u32(S + 0x14), mins);
        if (mins === 0) return;
        if (after(m, 0x00d54fa8, TODAY)) { h('60d1b8'); r.edi = 0; }            // before the first day played: not tired
        else tired();
        function tired() {
          const cond = i8(b(0xd));
          if (cond > 0x5a) r.esi = lo16(rec, i8(mins));
          else { const x = 0x5a - cond; r.esi = u32(div(x, 2) + lo16(x - (x < 0 ? -1 : 0), i8(mins))); }
          const n = i16(r.esi);
          const f = i8(c.X(s, 0x84)) >= 0xf ? 0x00ab6d28 : i8(c.X(s, 0x8c)) >= 0xf ? 0x00afbe08 : 0x00adc648;
          h('60d1' + f.toString(16));
          wd(0x38, n);
          r.edi = u32(ftolAt(R, S, 0x0060d23b, n * f64(m, f)));
          const kind = m.u32(u32(e + 0x20));
          if (kind !== 2 && kind !== 0 && i16(c.X(s, 0x16c)) > -0xfa) {
            h('60d24d');
            r.edi = div(i16(r.edi), 2) >>> 0;
          } else if (m.u32(u32(mt + 0x44)) === 3 && m.u8(u32(m.u32(u32(mt + 0x88)) + 0x630)) === 0 && i16(c.X(s, 0x16c)) > -0xfa) {
            h('60d289');
            r.edi = u32(div(i16(r.edi), 2));
          }
        }
        if (c.A(0x00722050, who) !== 0) {
          let note = r.esi = c.A(NEW, null, 0x10);
          wd(0x38, note);
          m.w32(state, 0);
          if (note !== 0) {
            const last = [r.edi, d(0x14), e];
            const v = u32(i8(c.under(last, () => c.A(0x008c1bc0, st))) * 0x64);
            const p = c.under([v, ...last], () => c.A(0x00722050, who));
            note = c.A(0x00608060, note, p, v, ...last);
          }
          m.w32(state, NONE);
          c.X(u32(t + 0x4c), 4, note);
        }
        const mp = m.u32(u32(m.u32(u32(mt + 0x88 + 4 * side)) + 0x4cc + 4 * k));
        if (mp === 0 || m.u8(u32(mp + 0x8a9)) === 0) return;
        const count = r.ebp = m.i32(u32(mt + 0x200));
        if (count <= 0) return;                                             // untested
        h('60d339');
        let worst = 0, which = -1, hits = 0;
        for (let i = 0; i < count; i++) {
          const x = u32(mt + 0x20d + 0xc * i);
          if (m.u32(u32(x - 5)) !== m.u32(u32(who + 8))) continue;
          hits++;
          if (m.i8(x) >= worst) { worst = m.i8(x); which = i; }
        }
        r.edi = u32(which);
        r.ebx = lo(s, hits);
        if (hits === 0 || which === -1 || worst <= 0xa) return;             // untested
        const x = r.esi = u32(mt + 0x204 + 0xc * which);
        r.ebx = who;
        if (m.u8(u32(x + 8)) === 7) { h('60d3c5'); if (c.a(0x00411dd0, c.A(0x00722050, who)) === 0) return; }
        const bad = m.i8(u32(x + 9));
        if (bad < 0x23) {
          h('60d3e2');
          if (m.u8(u32(d(0x40) + 0x1d)) !== 0 && c.A(RAND, RNG, 4) !== 0) return;
          m.w8(u32(S + 0x18), 1);
        } else {
          const five = c.A(RAND, RNG, 5);
          m.w8(u32(S + 0x18), bad >= 0x46 ? (five !== 0 ? 2 : 3) : (five === 0 ? 2 : 1));
        }
        const p = c.A(0x00722050, who);
        const inj = c.A(0x0060cdc0, t, m.u8(u32(x + 8)), d(0x18), p);
        r.edi = inj;
        if (i32(inj) < 0) return;                                           // untested
        const y = r.esi = c.A(NEW, null, 0xc);
        wd(0x40, y);
        m.w32(state, 1);
        if (y !== 0) { m.w32(y, c.A(0x00722050, who)); m.w32(u32(y + 4), inj); m.w32(u32(y + 8), e); }
        m.w32(state, NONE);
        c.X(u32(t + 0x3c), 4, y);
      }
    } finally { done(); }
  });

  // ---- the team for a match picked by the computer: 0080dcf0 --------------------

  // 0080dcf0 (thiscall; a squad, the match it is for, -, -; ret 0x10): the
  // squad emptied and filled anew from the club's players who may play
  def(0x0080dcf0, 4, 'none', (R, t, sq, b, x, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0x134);
    t = u32(t); sq = u32(sq); b = u32(b);
    const done = seh(R, E, 0x00a7e036);
    try {
      save(R, u32(E - 0x124), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: 0, ebp: b, esi: sq });
      const c = caller(R, S, r);
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v), w = (o, v) => m.w16(u32(S + o), v);
      wd(0x14, t); wd(0x1c, 0); w(0x20, 0); wd(0x18, 0x00c28968); w(0x24, 0);
      m.w32(u32(E - 4), 0);
      m.w8(u32(S + 0x13), 0);
      m.w8(u32(sq + 0xe5), 0);
      const comp = () => m.u32(u32(b + 4));
      let own = 0;
      if (b !== 0 && comp() !== 0 && (c.x(comp(), 0x68) === 0 || c.x(comp(), 0x58) === 0)) { h('80dd6c'); m.w32(u32(sq + 0x30), comp()); }
      else m.w8(u32(S + 0x13), own = u32(x) === 0 && b !== 0 ? 1 : 0);
      r.ebx = u32(x);
      wd(0x2c, c.A(0x0074d2f0, sq));
      m.w16(u32(sq + 0xd6), m.u16(TODAY + 2)); m.w16(u32(sq + 0xd4), m.u16(TODAY));
      if (m.u8(u32(sq + 0xe3)) !== 0) return no(0x0080ddc4);
      x = u32(x);
      let day;                                                              // a date's year and day, from +4 on
      if (b !== 0 && !after(m, u32(sq + 0xdc), u32(b + 0x28))) day = u32(b + 0x24);
      else if (x !== 0) {
        // no match, or one before the day the squad is for: the next of the competition, or tomorrow
        h('80de19');
        const g = c.A(0x0074fcc0, sq, m.u16(u32(x + 0xd2)));
        if (g === 0) return no(0x0080de3f);
        day = u32(g + 8);
      } else { h('80de52'); day = c.A(0x00995b80, DATE, u32(S + 0x30), 1); }
      m.w16(u32(sq + 0xde), m.u16(u32(day + 6))); m.w16(u32(sq + 0xdc), m.u16(u32(day + 4)));
      m.w8(u32(sq + 0xe0), 0x1a);
      if (x !== 0) { h('80de84'); m.w8(u32(sq + 0xe0), c.X(x, 0x10c)); }
      else if (b !== 0) m.w8(u32(sq + 0xe0), c.X(comp(), 0x10c));
      const size = () => m.u8(u32(sq + 0xe0));
      m.w8(u32(sq + 0xe1), size() - 4);
      const kept = c.a(0x0074ecf0, sq, 0) !== 0;
      if (kept && (mark & 0xff) === 0) return no(0x0080ded3);
      if ((mark & 0xff) !== 0) {
        h('80df55');
        // enough men in it already
        if (m.i16(u32(sq + 0x64)) >= m.i8(u32(sq + 0xe1))) { h('80df43'); c.A(0x0080d210, u32(S + 0x18)); return; }
      }
      c.A(0x0080b700, t, sq, u32(S + 0x74), size());
      let how = r.edi = ((m.u32(u32(sq + 0x20)) !== 0 ? 0x1000e0 : 0) + 0x8b4) | (own ? 0x100 : 0);
      if (x !== 0 && c.X(x, 8) === 0x23865 && c.X(sq, 8) === 0x673) { h('80dfbc'); how = r.edi = 0x40000000; }
      c.A(0x0080c220, t, u32(S + 0x18), 0x64, sq, b);
      const left = c.A(0x0074f5b0, sq, 1);
      c.A(0x00727600, null, d(0x1c), d(0x20), u32(S + 0x74), size(), 0, u32(S + 0xb0), how, sq, 0, left, 0, 0, 0, 0, 0, 0, 0, 0);
      c.A(0x0078c6e0, sq);
      wd(0x14, r.ebx = 0);
      for (let i = 0; i < i8(size()); ) {
        const slot = r.ebp = u32(S + 0xb0 + 4 * i), e = r.edi = m.u32(slot);
        wd(0x28, slot);
        if (e !== 0) {
          if (c.X(vb(m, e, 4), 0x84) !== 0) {
            // his place in the national squad (its slot 0x30) first
            h('80e075');
            const t84 = r.ebp = c.A(0x0074d2f0, c.X(vb(m, e, 4), 0x84));
            r.ebx = m.u32(t84);
            const v = c.under([1, 1], () => c.X(vb(m, e, 4), 0x84));
            c.X(t84, 0x30, c.under([1, v, 1, 1], () => c.A(0x007ce5c0, vb(m, e, 4))), 1, v, 1, 1);
            r.ebp = slot; r.ebx = u32(i);
          }
          const club = r.edi = d(0x2c);
          r.ebp = m.u32(club);
          const p = c.under([1, sq, 0, NONE, 0], () => c.A(0x007ce5c0, vb(m, e, 4)));
          c.X(club, 0x2c, p, 1, sq, 0, NONE, 0);
        }
        wd(0x14, r.ebx = ++i);
      }
      r.ebp = b; r.edi = 0;
      if (c.a(0x0074ecf0, sq, 0) !== 0) return no(0x0080e11f);
      if (x !== 0 || b !== 0) m.w8(u32(sq + 0xe2), 1);
      wd(0x18, 0x00c28968);
      if (d(0x1c) !== 0) { r.esi = m.u32(0x00ab51dc); c.A(FREE, null, d(0x1c)); wd(0x1c, 0); }
      w(0x20, 0); w(0x24, 0);
      wd(0x18, 0x00ab5f4c);
    } finally { done(); }
  });
  // 0080b700 (thiscall; -, 26 or 22 words, how many; ret 0xc): the places wanted
  def(0x0080b700, 3, 'u32', (R, t, sq, out, n) => {
    if ((n & 0xff) === 0x16) {
      h('80b7a7');
      [1, 1, 1, 0x202, 0x204, 0x204, 0x204, 0x84, 0x804, 0x88, 0x808, 0x208, 0x210, 0x220, 0x90, 0x810, 0xa0, 0x820, 0x240, 0x240, 0x240, 0x240]
        .forEach((v, i) => R.m.w16(u32(out + 2 * i), v));
      return u32(out);
    }
    if ((n & 0xff) !== 0x1a) return no(0x0080b831);
    [1, 1, 1, 0x202, 0x202, 0x204, 0x204, 0x204, 0x84, 0x804, 0x88, 0x808, 0x208, 0x210, 0x210, 0x210, 0x220, 0x90, 0x810, 0xa0, 0x820,
      0x240, 0x240, 0x240, 0x240, 0x240].forEach((v, i) => R.m.w16(u32(out + 2 * i), v));
    return u32(out);
  });
  // 0080c220 (thiscall; an array, how many at most, a squad, the match; ret
  // 0x10): the club's players who may play put in the array
  def(0x0080c220, 4, 'u32', (R, t, out, max, sq, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    out = u32(out); sq = u32(sq); b = u32(b);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebp: sq });
    const c = caller(R, u32(E - 0x28), r);
    const B = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v), d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const club = c.A(0x0074d2f0, sq);
    wd(0x1c, club);
    wb(0x16, c.A(0x0074f120, sq));
    const kind = m.u32(u32(sq + 0x20));
    wb(0x14, 0);
    r.ebx = lo(r.ebx, 1);
    wb(0x10, kind === 0 ? 0 : 1);
    wb(0x12, kind === 0xa ? 1 : 0);
    r.edi = b;
    if (b !== 0 && m.u32(u32(b + 4)) !== 0 && c.x(m.u32(u32(b + 4)), 0x54) !== 0) {
      h('80c27e');
      const o = m.u32(u32(b + 4));
      if (m.i16(u32(o + 0x60)) < 0xa && m.u32(u32(o + 0x48)) !== 0) wb(0x14, 1);   // untested
    }
    wb(0x11, B(0x12));
    saveReg(R, u32(E - 0x28), 'esi');
    c.esp = S;
    do {
      wb(0x13, 0);
      do {
        const k = m.i8(u32(S + 0x13));
        wd(0x28, k);
        const list = u32(club + 20 * (k + 4 * m.i8(u32(S + 0x11))) + 0x14c);
        wd(0x24, list);
        wb(0x18, 0);
        while (m.i8(u32(S + 0x18)) < m.i8(u32(list + 8))) {
          const e = r.esi = c.A(0x0075dd20, list, d(0x18));
          if (e === 0) break;                                               // untested
          if (fit(e)) {
            r.edi = out;
            c.X(out, 4, e);
            r.edi = b;
            // (as many as wanted: enough)
            if (m.u16(u32(out + 8)) === (max & 0xffff)) { h('80c5b6'); wb(0x13, 4); wb(0x11, B(0x10) + 1); break; }   // untested
          }
          wb(0x18, B(0x18) + 1);
        }
        wb(0x13, B(0x13) + 1);
      } while (m.i8(u32(S + 0x13)) < 4);
      wb(0x11, B(0x11) + 1);
    } while (m.i8(u32(S + 0x11)) <= m.i8(u32(S + 0x10)));
    const n = m.u16(u32(out + 8));
    m.w8(u32(sq + 0xe4), n);
    return lo16(out, i8(n));

    function fit(e) {
      const q = () => vb(m, e, 4);
      const age = c.x(q(), 0x28, 0);
      r.ebx = lo(r.ebx, age);
      wb(0x15, age);
      if (B(0x12) !== B(0x10) && B(0x11) === B(0x10)) {
        // not one who is in the first of the lists too
        h('80c33f');                                                        // untested
        const l = r.edi = u32(club + 20 * d(0x28) + 0x14c);
        let i = 0;
        wb(0x20, 0);
        if (m.i8(u32(l + 8)) > 0) {
          const him = r.ebp = m.u32(u32(q() + 8));
          do {
            if (c.X(l, 0x24, d(0x20)) === him) break;
            wb(0x20, ++i);
          } while (i8(i) < m.i8(u32(l + 8)));
          r.ebp = sq;
        }
        r.edi = b;
        if (i8(i) < m.i8(u32(l + 8))) return false;
        r.ebx = lo(r.ebx, age);
      }
      const in1 = () => c.X(q(), 0x84);
      if (in1() !== 0 && m.u32(u32(in1() + 0x20)) !== m.u32(u32(sq + 0x20))) {
        h('80c3d4');
        if (m.u8(u32(in1() + 0xe2)) !== 0) return false;
        const y = m.u16(u32(in1() + 0xde)), now = m.u16(TODAY + 2);
        if (y > now) return false;                                          // untested
        if (y === now) { h('80c428'); if (m.i16(u32(in1() + 0xdc)) > m.i16(TODAY)) return false; }
      }
      if (i8(age) > m.i8(u32(S + 0x16))) return false;
      if (i8(age) < 0x10 && m.u32(u32(sq + 0x20)) === 0) return false;
      if (b !== 0 && c.x(e, 0x74, sq, u32(b + 0x24), b, u32(S + 0x17), 0) === 0) return false;
      if (c.A(0x00722050, q()) !== 0) {
        const s = c.under([sq], () => c.A(0x00722050, q()));
        if (c.a(0x0080b9a0, s, sq) === 0) return false;                     // untested
      }
      if (c.A(0x00722050, q()) !== 0 && c.x(e, 0x20) !== 0) {
        // unfit: not when he is out for more than half of the time left
        h('80c4c8');
        if (after(m, u32(sq + 0xdc), TODAY)) {
          h('80c4f5');
          const half = r.ebx = u32(div(c.A(0x00975770, u32(sq + 0xd8), DATE), 2));
          if (i16(c.X(e, 0x24)) > i32(half)) return false;
        }
      }
      if (B(0x14) !== 0) {
        h('80c520');                                                        // untested
        const of = () => c.X(q(), 0x90);
        if (of() !== 0 && c.A(0x0074d2f0, of()) !== 0
          && m.u32(u32(c.A(0x0074d2f0, of()) + 0x88)) !== m.u32(u32(m.u32(u32(b + 4)) + 0x48))) return false;
      }
      return true;
    }
  });
  // 0080b9a0 (thiscall on a player; a squad; ret 4): may he be in it
  def(0x0080b9a0, 1, 'u8', (R, t, sq) => {
    const m = R.m, E = R.sp;
    t = u32(t); sq = u32(sq);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: sq });
    const c = caller(R, u32(E - 8), r);
    const q = () => vb(m, t, 4);
    if (sq === 0) return 0;
    if (m.u32(u32(sq + 0x20)) === 0xa) {
      h('80b9b2');
      if (i8(c.x(q(), 0x28, 0)) > 0x15) return 0;
    }
    saveReg(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0xc);
    if (c.x(q(), 0x68) !== 0) {
      r.ebx = c.X(q(), 0x60);
      if (r.ebx !== c.A(0x0074d2f0, sq)) return 0;
    }
    const club = c.under([0, 1], () => c.A(0x0074d2f0, sq));
    if (c.a(0x00723440, q(), club, 0, 1) !== 0) return 0;
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 4), 0);
    for (let i = 0; i < i8(c.X(q(), 0xa8)); ) {
      const k = c.X(q(), 0xa4, m.u32(u32(E + 4)));
      if (k !== 0 && m.u8(k) === 0x51) return 0;
      i++;
      r.ebx = lo(r.ebx, i);
      m.w8(u32(E + 4), i);
    }
    return 1;
  });
  // 0078c6e0 (thiscall on a squad): every one in it sent out of it
  def(0x0078c6e0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'edi');
    let i = (m.u16(u32(t + 0x64)) - 1) & 0xffff;
    if (i16(i) <= -1) return;
    save(R, u32(E - 8), 'ebx', 'esi');
    const list = u32(t + 0x5c);
    const r = regs(R, { ebx: list, edi: i });
    const c = caller(R, u32(E - 0x10), r);
    for (; i16(i) > -1; r.edi = u32(--i)) {
      const e = r.esi = c.X(list, 0x24, i), q = () => vb(m, e, 4);
      if (c.x(q(), 0x144) !== 0) continue;                                  // untested
      if (c.a(0x00722530, null, c.X(q(), 0x88)) !== 0) {
        h('78c759');                                                        // untested
        const K = u32(E - 4);
        m.w8(K, c.x(q(), 0x88));
        c.A(0x007226d0, null, K, 1);
        c.X(q(), 0x1e0, m.u32(K));
      } else c.X(q(), 0x1dc, 0);
      c.X(list, 0x10, i, 1, 1);
    }
  });
  // 0075dd20 (thiscall on a list of a club's; which; ret 4): that player
  def(0x0075dd20, 1, 'u32', (R, t, i) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: u32(i), esi: t });
    const c = caller(R, u32(E - 8), r);
    const id = c.X(t, 0x24, u32(i));
    const p = c.A(0x007220f0, id === NONE ? 0 : look(c, m, PEOPLE, id));
    if (p !== 0) return p;
    // no such player any more: out of the list, the next one looked at
    h('75dd66');
    c.X(t, 0x10, u32(i), 1, 0);
    return i8(i) < m.i8(u32(t + 8)) ? c.A(0x0075dd20, t, u32(i)) : 0;
  });
  // 0075cfa0 (thiscall on a club; one of its players, what he is, a squad,
  // -, a place, -; ret 0x18): he goes in the squad
  def(0x0075cfa0, 6, 'u8', (R, t, p, as, sq, x, place) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38);
    t = u32(t); p = u32(p); as = u32(as); sq = u32(sq);
    const done = seh(R, E, 0x00a76728);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: sq });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      // no squad, or another club's: the club's first
      if (sq === 0 || m.u32(u32(sq + 0x1c)) !== t) { h('75cfcd'); sq = r.edi = m.i8(u32(t + 0x60)) > 0 ? c.X(u32(t + 0x58), 0x24, 0) : 0; }
      r.esi = p; r.ebx = as;
      if ((place & 0xff) === 0xff) {
        if (c.x(p, 0x144) === 0) {
          if (c.X(p, 0x84) !== 0 && c.a(0x007225c0, null, c.X(p, 0x88)) !== 0) {
            // the manager of another squad so far
            h('75d02b');
            m.w32(u32(c.X(p, 0x84) + 0x4c), 0);
            c.X(p, 0x1dc, 0);
            c.X(p, 0x1e0, 0);
          }
          c.X(p, 0x1dc, sq);
          c.X(p, 0x1e0, as);
        }
        r.ebp = u32(x);
        if (r.ebp !== 0 && c.A(0x00722030, p) !== 0) {
          h('75d07d');
          const e = c.A(0x00722030, p);
          m.w16(u32(e + 0x36), m.u16(u32(r.ebp + 6)));
          m.w16(u32(e + 0x34), m.u16(u32(r.ebp + 4)));
        }
      } else h('75d094');
      const is = a => c.a(a, null, as) !== 0;
      if (is(0x00722530)) {
        h('75d0a1');
        if ((r.ebp = c.A(0x007220b0, p)) === 0) return no(0x0075d0ae);
        if (c.x(p, 0x138) !== 0) {
          const e = c.A(0x00722070, p);
          if (e !== 0) { h('75d0f3'); c.X(u32(e + 0xa0), 0xcc, as); }
        }
      } else r.ebp = u32(place);
      if (is(0x007225c0)) {
        // the manager
        h('75d11d');
        if (m.u32(u32(sq + 0x4c)) !== 0) return no(0x0075d124);
        m.w32(u32(sq + 0x4c), r.ebp);
      }
      if (is(0x00722620) || is(0x00722600)) { h('75d1bc'); c.X(u32(sq + 0x6c), 4, r.ebp); }
      if (is(0x00722650)) { h('75d1d3'); c.X(u32(sq + 0x50), 4, r.ebp); }
      if (is(0x00722520)) {
        const e = c.A(0x007220f0, p);
        if (e === 0) return no(0x0075d1f5);
        c.X(u32(sq + 0x5c), 4, e);
      }
      const other = c.A(0x00722090, p) !== 0;
      if ((place & 0xff) !== 0xff) {
        h('75d36c');                                                        // untested
        if (c.A(0x00722030, p) === 0) return 0;
        const rest = [sq, m.u32(u32(E + 0x14)), as];
        c.A(0x00761e50, c.under(rest, () => c.A(0x00722030, p)), ...rest);
        return 1;
      }
      if (!other) return 1;
      // the club's list +0x138 anew: the first eight of the four lists
      // +0x14c.., then of the four after them the first six not in it yet
      h('75d279');
      const L = r.ebp = u32(t + 0x138), K = u32(E + 0x14), X = u32(E + 4), J = u32(E + 8), I = u32(E + 0xc);
      r.ebx = t;
      c.X(L, 0x18, 1, 1);
      m.w8(K, 0);
      for (let k = 0; k < 2; m.w8(K, ++k)) {
        let x = r.esi = u32(t + 0x154 + 0x50 * k);
        m.w32(X, x);
        m.w32(J, 4);
        for (let j = 4; j > 0;) {
          m.w8(I, 0);
          for (let i = 0; i < m.i8(x); m.w8(I, ++i)) {
            if (i > (k === 1 ? 5 : 7)) break;
            const e = r.edi = c.X(u32(x - 8), 0x24, m.u32(I));
            const n = () => m.i16(u32(t + 0x140));
            let at = n();
            if (k === 1) {
              h('75d2f6');
              r.esi = 0;
              for (at = 0; at < n() && c.X(L, 0x24, at) !== e;) r.esi = u32(++at);
              r.esi = x;
            }
            if (at >= n()) c.X(L, 4, e);
          }
          r.esi = x = u32(x + 0x14);
          m.w32(X, x);
          m.w32(J, --j);
        }
      }
      return 1;
    } finally { done(); }
  });
  // 007b4910 (thiscall on a competition): how many a squad for it has;
  // 00726bc0 (a person's base; ret 4) a byte put; 0081dcf0 / 0081dce0 the
  // list +0x28 of a club's list and its count
  def(0x007b4910, 0, 'u8', (R, t) => (caller(R, R.sp, regs(R, {})).x(u32(t), 0x4c) !== 0 ? 0x16 : 0x1a));
  def(0x00726bc0, 1, 'none', (R, t, v) => { R.m.w8(u32(t - 0x88), v); });
  def(0x0081dcf0, 1, 'u32', (R, t, i) => caller(R, u32(R.sp + 8), regs(R, {})).X(u32(t + 0x28), 0x24, i));     // a jump
  def(0x0081dce0, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x30)));
  // 0076deb0 (the same from another base of the person's): a jump there
  def(0x0076deb0, 1, 'none', (R, t, v) => R.port(0x00726bc0)(R, u32(t - R.m.u32(u32(t - 4)) + 0xcc), v));
  const api = { PORTS: P, SPEC, HIT, shortForms };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDaySm1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
