// W2C-N9: the new game's rule core and the building of the league stages
// (command 5, 0043e360(0), inside 007af0a0), ported from cm0304.exe 4.1.5 by
// the disassembly (docs/game-w2c.md, section 9).
//
// Conventions as in game-day-s10.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Branches the recorded calls do not take are marked untested
// (h(...) labels: the block's address).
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

  // the branches taken (labels; read by src/test/game-new-n9.test.js)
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
    // _ftol called from here, returning to ra
    o.ftol = (ra, x) => withRegs(R, r, () => ftolAt(R, o.esp, ra, x));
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


  const NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, QSORT = 0x00a4010e, PART = 0x009824d0;
  const HEAP = 0x00eecc70, REALLOC = 0x00401050, RNG = 0x00eee510, RAND = 0x00982790;
  const YEAR = 0x00d54f9e, DAY = 0x00d54f9c, NODATE = 0x00ab53bc, NOTIME = 0x00add61c;
  const NONE = 0xffffffff;
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  const u8 = v => v & 0xff;
  const u16 = v => v & 0xffff;
  // the locals by their distance from the esp S of the body: w / s / b store
  // a dword, a word, a byte; d / uw / sw / ub / sb read
  function frame(m, S) {
    return {
      w: (o, v) => m.w32(u32(S + o), v), s: (o, v) => m.w16(u32(S + o), v), b: (o, v) => m.w8(u32(S + o), v),
      d: o => m.u32(u32(S + o)), uw: o => m.u16(u32(S + o)), sw: o => m.i16(u32(S + o)),
      ub: o => m.u8(u32(S + o)), sb: o => m.i8(u32(S + o)), at: o => u32(S + o),
    };
  }
  // a day and year (+4, +6) copied to `to` from the date at e
  const putDay = (m, to, e) => { m.w16(u32(to + 2), m.u16(u32(e + 6))); m.w16(to, m.u16(u32(e + 4))); };
  // a date with its hour emptied at S + o: the hour's byte, no day, 1900
  const noTime = (F, o) => { F.s(o + 6, 0x76c); F.s(o + 4, 0); F.w(o, NOTIME); F.b(o + 8, 0); };
  // the quarter-hour of a time given as hhmm, counted from 5:45 (the byte)
  const quarter = v => u8(div(v % 100, 15) + (div(v, 100) << 2) - 0x17);
  // the row i of a stage's table (+0x1c, 72 bytes each)
  const rowAt = (m, t, i) => u32(m.u32(u32(t + 0x1c)) + 72 * i);

  // ---- small ones ---------------------------------------------------------------------------

  // 004041b0 (thiscall on a list of words, its number a byte; which; ret 4)
  def(0x004041b0, 1, 'u32', (R, t, i) => {
    const m = R.m;
    i = i8(i);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x004041c9);
    return u32(m.u32(u32(t + 4)) + 2 * i);
  });
  def(0x004357a0, 0, 'u32', (R, t) => u32(t + 0xc));
  // 0075db70 (thiscall on a list of floats; which; ret 4): in st0
  def(0x0075db70, 1, 'f64', (R, t, i) => {
    const m = R.m;
    i = u8(i);
    if (i >= m.u8(u32(t + 8))) no(0x0075db85);
    return f32(m, m.u32(u32(t + 4)) + 4 * i);
  });
  // 0075e150 (thiscall on a list of pointers; one, its place; ret 8): put in
  // there, the later ones moved up
  def(0x0075e150, 2, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i8(i);
    save(R, E, 'ebx', 'esi', 'edi');
    const n = m.i8(u32(t + 8));
    if (m.u8(u32(t + 8)) === m.u8(u32(t + 0xc))) no(0x0075e15d);
    const p = m.u32(u32(t + 4));
    if (n > i) for (let k = u8(n - i), a = u32(p + 4 * n); k > 0; k--, a = u32(a - 4)) m.w32(a, m.u32(u32(a - 4)));
    m.w8(u32(t + 8), n + 1);
    m.w32(u32(p + 4 * i), v);
  });
  // 008b54b0 (thiscall on a list of words; one, its place; one more nobody
  // reads; ret 0xc): put there, the list made longer by tens
  def(0x008b54b0, 3, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i8(i);
    save(R, E, 'ebx', 'esi');
    if (i < m.i8(u32(t + 8))) { h('54bd'); m.w16(u32(m.u32(u32(t + 4)) + 2 * i), v); return; }   // untested
    let cap = m.i8(u32(t + 0xc));
    if (i >= cap) {
      do cap = i8(cap + 0xa); while (i >= cap);
      save(R, u32(E - 8), 'ebp', 'edi');
      const old = m.u32(u32(t + 4));
      const r = regs(R, { esi: t, edi: u32(cap) }), c = caller(R, u32(E - 0x10), r);
      r.ebx = lo(r.ebx, i);
      m.w8(u32(t + 0xc), cap);
      const p = c.A(REALLOC, HEAP, old, u32(2 * cap)), n = m.i8(u32(t + 8));
      m.w32(u32(t + 4), p);
      for (let k = 2 * n; k < 2 * cap; k++) m.w8(u32(p + k), 0);
    }
    m.w16(u32(m.u32(u32(t + 4)) + 2 * i), v);
    m.w8(u32(t + 8), i + 1);
  });
  // 007a6590 (thiscall on a group's settings; a day of the week; ret 4): the
  // time matches begin, as hhmm
  def(0x007a6590, 1, 'u16', (R, t, day) => {
    const w = o => R.m.u16(u32(t + o));
    day = u16(day);
    if (day === 1) return lo16(eaxIn(R), w(0x12) === 0xffff ? w(0x10) : w(0x12));
    return lo16(eaxIn(R), day === 7 ? w(0x10) : w(0xe));
  });
  // 007e16f0 (thiscall): a new record
  def(0x007e16f0, 0, 'u32', (R, t) => {
    const m = R.m, b = (o, v) => m.w8(u32(t + o), v);
    for (const o of [0, 1, 2, 3, 4, 5, 6, 8, 0xc]) b(o, 0);
    b(0xe, 0xff); b(0xd, 0xff); b(7, 1); b(9, 1);
    m.w16(u32(t + 0xa), 3);
    return u32(t);
  });
  // 007e1920 (thiscall on a stage; how often each meets each; ret 4): the
  // number of rounds
  def(0x007e1920, 1, 'none', (R, t, k) => {
    const m = R.m, n = m.i8(u32(m.u32(u32(m.u32(u32(t)) + 4)) + 0xb));
    m.w16(u32(t + 0x1c), (n % 2 + n - 1) * i8(k));                            // (n below 0: untested)
  });
  // 007fab00: goes on in 007f9e00
  def(0x007fab00, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x007f9e00, t)));
  // 007b2210 (cdecl, what qsort asks; Ghidra does not list it): pairs by
  // their date (+0x28, +0x2a, the hour +0x2c), the later first
  def(0x007b2210, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, R.sp, 'esi');
    const d = m.u16(u32(b + 0x2a)) - m.u16(u32(a + 0x2a)) || m.i16(u32(b + 0x28)) - m.i16(u32(a + 0x28))
      || m.i8(u32(b + 0x2c)) - m.i8(u32(a + 0x2c));
    return d > 0 ? NONE : d < 0 ? 1 : 0;
  });
  // 007b1a80 (thiscall on a tie's record): how each of the two went out
  // (+0x6d, +0x73), by the pairs of numbers of the two sides
  def(0x007b1a80, 0, 'none', (R, t) => {
    const m = R.m, g = o => m.i8(u32(t + o)), put = (o, v) => m.w8(u32(t + o), v);
    put(0x6d, 0xa); put(0x73, 0xa);
    for (const [a, b, v] of [[0x6b, 0x71, 3], [0x6c, 0x72, 7], [0x6a, 0x70, 2], [0x68, 0x6e, 1]]) {
      if (g(a) > g(b)) { h('1a80:' + v); put(0x6d, v); return; }              // 3, 7, 2: untested
      if (g(a) < g(b)) { h('1a80:-' + v); put(0x73, v); return; }             // 3, 7, 2: untested
    }
    put(0x6d, 9); put(0x73, 9);
  });

  // ---- texts and values of a record --------------------------------------------------------------

  // 0066dc40 / 0066dc50 (thiscall on a reader): its word emptied (and its place
  // put to 0); eax is what 0097efa0 leaves, nobody reads it
  def(0x0066dc40, 0, 'none', (R, t) => { R.m.w32(u32(t + 4), 0); return u32(at(R, R.sp, 0x0097efa0, u32(t + 8))); });
  def(0x0066dc50, 0, 'none', (R, t) => u32(at(R, R.sp, 0x0097efa0, u32(t + 8))));
  // 0066dc60 (thiscall on a reader; a text, from, to; ret 0xc): its word (+8)
  // is that part of the text
  def(0x0066dc60, 3, 'none', (R, t, text, a, b) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a6aa98);
    t = u32(t);
    try {
      save(R, u32(E - 0x18), 'esi');
      const c = caller(R, u32(E - 0x1c), regs(R, { esi: t }));
      const part = c.A(0x0097cb50, text, u32(E - 0x18), a, b);
      m.w32(u32(E - 4), 0);
      c.A(0x0097ab00, u32(t + 8), part);
      m.w32(u32(E - 4), NONE);
      return c.A(0x0097acb0, u32(E - 0x18));
    } finally { done(); }
  });
  // 0073b610 (thiscall on a reader that keeps texts in quotes whole; a
  // character; ret 4; Ghidra does not list it): outside of quotes (+0x14),
  // 00979ab0 of it
  def(0x0073b610, 1, 'u8', (R, t, ch) => {
    const m = R.m, q = u32(t + 0x14);
    if (u16(ch) === 0x22) m.w8(q, m.u8(q) === 0 ? 1 : 0);
    return m.u8(q) !== 0 ? lo(ch, 0) : caller(R, R.sp, regs(R, { eax: u32(ch) })).A(0x00979ab0, null, ch);
  });
  // 0086a3e0 (thiscall on a list, its number and its room bytes; whether to
  // give its array back, whether to forget its room; ret 8; not listed by
  // Ghidra either): emptied
  def(0x0086a3e0, 2, 'none', (R, t, free, room) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const p = m.u32(u32(t + 4));
    if (u8(free) !== 0 && p !== 0) { caller(R, u32(R.sp - 4), regs(R, { eax: p, esi: t })).A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w8(u32(t + 8), 0);
    if (u8(room) !== 0) m.w8(u32(t + 0xc), 0);
    return u32(room);
  });
  // 0066dcd0 (a character; ret 4): 00979ab0 of it
  def(0x0066dcd0, 1, 'u8', (R, t, ch) => caller(R, R.sp, regs(R)).A(0x00979ab0, t, ch));
  // 0097a4f0 (thiscall on a text; a reader; ret 4): the next word from the
  // reader's place (+4) given to it: characters it passes over (vf 0x18), then
  // those up to one that ends the word (vf 0x1c); the word: vf 0xc
  def(0x0097a4f0, 1, 'u8', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: o }), c = caller(R, u32(E - 0x10), r);
    c.X(o, 8);
    const n = r.ebx = m.u16(u32(m.u32(u32(t + 4)) + 4));
    let i = r.esi = m.u32(u32(o + 4));
    m.w32(u32(E + 4), n);
    if (i32(i) < 0 || i32(i) >= n) return lo(r.eax, 0);
    const ch = where => {
      const L = m.u32(u32(t + 4)), p = m.u32(u32(L + 8));
      if (i32(i) > m.u16(u32(L + 4))) no(where);
      return lo16(where === 0x0097a534 ? p : L, m.u16(u32(p + 2 * i)));
    };
    while ((c.X(o, 0x18, ch(0x0097a534)) & 0xff) !== 0) {
      r.esi = ++i;
      if (i >= n) break;
    }
    if (i < n) {
      if (c.x(o, 0x20) !== 0) no(0x0097a560);
      const from = r.ebx = i;
      for (;;) {
        if (c.x(o, 0x1c, ch(0x0097a5ab)) !== 0) { c.X(o, 0xc, t, from, u32(i - 1)); break; }
        r.esi = ++i;
        if (i >= m.i32(u32(E + 4))) break;
      }
      if (i === m.u32(u32(E + 4))) c.X(o, 0xc, t, from, u32(i - 1));
    }
    m.w32(u32(o + 4), i);
    c.X(o, 0x14);
    return c.X(o, 0x24);
  });
  // 0097ab60 (thiscall on a text; a value; ret 4): the value's text put there
  def(0x0097ab60, 1, 'u32', (R, t, v) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    if (m.u32(u32(t + 8)) !== 0) no(0x0097ab6a);
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x0097ab00, t, c.A(0x009831e0, v));
    return t;
  });
  // 0097bc80 (thiscall on a text; a place; ret 4): that character taken out
  def(0x0097bc80, 1, 'none', (R, t, i) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    m.w32(u32(t + 4), caller(R, u32(R.sp - 4), regs(R, { eax: u32(i), esi: t })).A(0x00481400, m.u32(u32(t + 4)), i, i));
  });
  // a value (+8 its handler): 00982f70 empty; 00983080 / 009830a0 / 00983100
  // a number (a word, a byte, a word without sign); 009831e0 its text
  def(0x00982f70, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(u32(t), 0);
    m.w32(u32(t + 4), 0);
    m.w32(u32(t + 8), m.u32(0x00eeeef8));
    return u32(t);
  });
  for (const [a, slot, of] of [[0x00983080, 0x18, i16], [0x009830a0, 0x18, i8], [0x00983100, 0x1c, u16]]) {
    def(a, 0, 'u32', (R, t) => {
      const by = R.m.u32(u32(t + 8));
      if (by === 0) { h('nohandler'); return 0; }                             // untested
      return u32(of(caller(R, R.sp, regs(R, { eax: u32(t) })).X(by, slot, t)));
    });
  }
  def(0x009831e0, 0, 'u32', (R, t) => caller(R, R.sp, regs(R, { eax: u32(t) })).X(R.m.u32(u32(t + 8)), 0x4c, t, 0));
  // 00983460 (thiscall on the texts' handler; a value, a text; ret 8): the
  // value made a copy of the text; 009834c0 (a value, another; ret 8): the
  // second made a copy of the first
  def(0x00983460, 2, 'none', (R, t, v, text) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a8aa5b);
    try {
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: u32(t) }));
      const p = c.A(0x0097aa90, null, 0xc);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), 0);
      const x = p === 0 ? 0 : c.A(0x0097ac50, p, text);
      m.w32(u32(v + 8), t);
      m.w32(u32(v), x);
    } finally { done(); }
  });
  def(0x009834c0, 2, 'none', (R, _, from, to) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a8aa5b);
    from = u32(from); to = u32(to);
    try {
      save(R, u32(E - 0x10), 'esi');
      const r = regs(R), c = caller(R, u32(E - 0x14), r);
      const p = c.A(0x0097aa90, null, 0xc);
      m.w32(u32(E - 0x10), p);
      r.esi = from;
      m.w32(u32(E - 4), 0);
      const x = p === 0 ? 0 : c.A(0x0097ac50, p, m.u32(from));
      m.w32(to, x);
      m.w32(u32(to + 8), m.u32(u32(from + 8)));
    } finally { done(); }
  });
  def(0x00983a50, 1, 'u32', (R, _, v) => caller(R, R.sp, regs(R, { eax: u32(v) })).A(0x0097a0f0, R.m.u32(u32(v))));
  // 00983d40 (thiscall on a value; a text; ret 4): it holds that text
  def(0x00983d40, 1, 'u32', (R, t, text) => {
    save(R, R.sp, 'esi');
    caller(R, u32(R.sp - 4), regs(R, { eax: u32(text), esi: u32(t) })).A(0x00983460, R.m.u32(0x00eeef38), t, text);
    return u32(t);
  });
  def(0x00985720, 0, 'none', (R, t) => { caller(R, R.sp, regs(R)).X(u32(t + 4), 0x18, 1, 1); });

  // ---- a list of fixtures read from a text -----------------------------------------------------------

  // 007a2050 (thiscall on a reader; a list of names ended by 0; ret 4): the
  // names of the fields it waits for (+0x30) are those
  def(0x007a2050, 1, 'none', (R, t, names) => {
    const m = R.m, E = R.sp, L = u32(t + 0x30);
    names = u32(names);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { eax: m.u32(L), esi: L }), c = caller(R, u32(E - 0xc), r);
    c.X(L, 0x18, 1, 1);
    r.edi = names;
    r.ebx = lo(r.ebx, 0);
    for (let i = 0, v = m.u32(names); v !== 0; v = m.u32(u32(names + 4 * i8(i)))) {
      c.X(L, 4, v);
      r.ebx = lo(r.ebx, ++i);
    }
  });
  // 008b4d70 (thiscall on a reader): what the finished record says: its value
  // (+0x15), or its year (+0x16)
  def(0x008b4d70, 0, 'none', (R, t) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t })), field = key => c.A(0x00985840, u32(t + 0x1c), key);
    const k = m.u32(u32(t + 0x18));
    if (k === 2) m.w8(u32(t + 0x15), c.A(0x009830a0, field(0x76616c75)));
    else if (k === 3) {
      m.w16(u32(t + 0x16), c.A(0x00983100, field(0x79656172)));
      m.w32(u32(t + 0x44), 1);
    } else if (k === 5) no(0x008b4d83);
  });
  // 008b5190 (thiscall on a reader): a word between records: one that says
  // what comes next, or the first of a new fixture
  def(0x008b5190, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), done = seh(R, E, 0x00a861a0);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'ebx', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { esi: t }), c = caller(R, S, r), text = u32(t + 8);
      // is the word this one (state k)
      const is = (name, k) => {
        c.A(0x0097cd70, F.at(0x10), name);
        r.edi = text;
        F.w(0x30, k);
        const i = c.A(0x0097c380, text, F.at(0x10), 0, 1);
        r.ebx = NONE;
        F.b(0xf, i32(i) > -1 ? 1 : 0);
        F.w(0x30, NONE);
        c.A(0x0097acb0, F.at(0x10));
        return F.ub(0xf) !== 0;
      };
      const next = (k, names) => { m.w32(u32(t + 0x18), k); c.A(0x007a2050, t, names); };
      if (is(0x00c41170, 0)) no(0x008b51f5);
      if (is(0x00c41160, 1)) return next(2, 0x00d2a640);
      if (is(0x00c41154, 2)) return next(3, 0x00d2a638);
      if (is(0x00c4114c, 3)) no(0x008b52ee);
      if (m.i8(u32(t + 0x15)) <= -1 || m.u16(u32(t + 0x16)) === 0) return;
      if (m.u32(u32(t + 0x44)) !== 1) no(0x008b5355);
      c.A(0x00983d40, F.at(0x10), text);
      r.edi = 4;
      F.w(0x30, 4);
      c.A(0x00986090, u32(t + 0x1c), 0x64617920, F.at(0x10));
      F.w(0x30, NONE);
      c.A(0x00982fd0, F.at(0x10));
      next(4, 0x00d2a61c);
    } finally { done(); }
  });
  // 008b53b0 (thiscall on a reader): a word inside a record: its commas taken
  // out, it is the value of the first field waited for
  def(0x008b53b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), done = seh(R, E, 0x00a861c8);
    t = u32(t);
    try {
      save(R, u32(E - 0x30), 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { edi: t }), c = caller(R, S, r), text = u32(t + 8), L = u32(t + 0x30);
      c.A(0x00982f70, F.at(0x20));
      F.w(0x34, 0);
      c.A(0x0097cd70, F.at(8), 0x00c1e96c);
      r.esi = text;
      F.b(0x34, 1);
      for (;;) {
        const i = c.A(0x0097c380, text, F.at(8), 0, 1);
        if (i32(i) <= -1) break;
        c.A(0x0097bc80, text, i);
      }
      if (m.u8(u32(t + 0x38)) !== 0) {
        c.A(0x00983d40, F.at(0x14), text);
        r.esi = L;
        F.b(0x34, 2);
        const key = c.under([F.at(0x14)], () => c.X(L, 0x24, 0));
        c.A(0x00986090, u32(t + 0x1c), key, F.at(0x14));
        F.b(0x34, 1);
        c.A(0x00982fd0, F.at(0x14));
        c.X(L, 0x10, 0, 1, 1);
        if (m.u8(u32(t + 0x38)) === 0) c.A(0x008b4d70, t);
      }
      F.b(0x34, 0);
      c.A(0x0097acb0, F.at(8));
      F.w(0x34, NONE);
      c.A(0x00982fd0, F.at(0x20));
      return F.at(0x20);                                                      // (the handler of an empty value leaves its address in eax)
    } finally { done(); }
  });
  // 008b5540 (thiscall on a reader; a text, from, to; ret 0xc): a word of the
  // file
  def(0x008b5540, 3, 'none', (R, t, text, a, b) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { eax: u32(b), esi: t }));
    c.A(0x0066dc60, t, text, a, b);
    return c.A(R.m.u32(u32(t + 0x18)) === 0 ? 0x008b5190 : 0x008b53b0, t);
  });
  // 008b4de0 (thiscall on a reader; a stage, its clubs' lists, the counts by
  // country; ret 0xc): the record as a fixture: its day, its two clubs, each
  // counted for its country, the match made (007e5aa0)
  def(0x008b4de0, 3, 'u8', (R, t, comp, list, counts) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c), done = seh(R, E, 0x00a86159);
    t = u32(t); list = u32(list); counts = u32(counts);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), rec = u32(t + 0x1c), r = regs(R, { esi: t, edi: 0 }), c = caller(R, S, r);
      F.w(0x18, 0);
      c.A(0x0097ac30, F.at(0x48));
      F.w(0x68, 0);
      c.A(0x0097ac30, F.at(0x30));
      noTime(F, 0x24);
      r.esi = rec;
      F.b(0x68, 2);
      F.b(0x14, 0xff);
      const field = key => c.A(0x00985840, rec, key), has = key => c.a(0x009858a0, rec, key);
      const day = c.A(0x00983080, field(0x64617920));
      r.ebx = day;
      F.w(0x20, day);
      const month = c.A(0x009830a0, field(0x6d6f6e74));
      F.b(0x10, month - 1);
      const year = c.A(0x00983100, field(0x79656172));
      r.ebp = year;
      F.w(0x1c, year);
      if (has(0x74696d65) !== 0) no(0x008b4e9b);
      c.A(0x0097ab60, F.at(0x48), field(0x74656131));
      c.A(0x0097ab60, F.at(0x30), field(0x74656132));
      c.A(0x00995770, F.at(0x24), 0, day, F.d(0x10), year, 0);
      if (has(0x726e6964) !== 0) no(0x008b4f26);
      r.esi = list;
      const span = c.under([F.at(0x24)], () => c.X(list, 0x34));
      if (c.a(0x007b6d30, span, F.at(0x24)) === 0) no(0x008b4f5e);
      const a = r.ebp = c.X(list, 0x90, F.at(0x48));
      const b = c.X(list, 0x90, F.at(0x30));
      r.ebx = b;
      if (a === 0) no(0x008b5070);
      if (b === 0) no(0x008b503c);
      r.esi = counts;
      for (const x of [a, b]) {
        F.b(0x74, m.u8(u32(x + 4)));
        const n = c.X(counts, 0x20, F.d(0x74));
        m.w16(n, m.u16(n) + 1);
      }
      const B = r.esi = c.A(0x007e16e0, b);
      const A_ = c.A(0x007e16e0, a);
      r.ebp = A_;
      c.under([NONE, NONE], () => {
        const y = c.X(B, 8);
        c.under([y], () => {
          const x = c.X(A_, 8);
          // (its nine arguments: three are on the stack already)
          c.esp = u32(c.esp + 0xc);
          c.A(0x007e5aa0, comp, F.d(0x14), 0, F.d(0x20), F.d(0x10), F.d(0x1c), x, y, NONE, NONE);
          c.esp = u32(c.esp - 0xc);
        });
      });
      F.w(0x24, NODATE);
      F.b(0x68, 0);
      c.A(0x0097acb0, F.at(0x30));
      F.w(0x68, NONE);
      c.A(0x0097acb0, F.at(0x48));
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // 008b7380 (thiscall on a place in a stage; a competition's number, two
  // bytes; ret 0xc)
  def(0x008b7380, 3, 'none', (R, t, id, a, b) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const v = caller(R, u32(R.sp - 4), regs(R, { eax: u32(id), esi: t })).A(0x008b5f30, t, id);
    m.w32(u32(t + 4), v);
    m.w8(u32(t + 8), b);
    m.w8(u32(t + 9), a);
  });
  // 008b7610 (thiscall on another such place; a byte, a competition's number
  // or -1; ret 8)
  def(0x008b7610, 2, 'none', (R, t, a, id) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    m.w8(u32(t + 4), a);
    if (u32(id) === NONE) no(0x008b7630);
    const v = caller(R, u32(R.sp - 4), regs(R, { eax: u32(id), esi: t })).A(0x008b5f30, t, id);
    m.w32(u32(t + 8), v);
  });
  // 008a1bd0 (thiscall on a list of pointers; the first and last place; ret
  // 8): mixed: as many times as there are, two of them drawn and exchanged
  def(0x008a1bd0, 2, 'none', (R, t, first, last) => {
    const m = R.m, E = R.sp;
    t = u32(t); first = u32(first); last = u32(last);
    save(R, E, 'ebp');
    if (first === NONE) no(0x008a1bdc);
    if (last === NONE) no(0x008a1bf1);
    if (i8(last - first) < 0) return;
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const span = u32(last - first), arr = () => m.u32(u32(t + 4));
    const r = regs(R, { ebp: t, edi: span }), c = caller(R, u32(E - 0x10), r);
    m.w32(u32(E + 8), u8(last - first + 1));
    do {
      const x = c.A(RAND, RNG, span);
      const a = i8(x + first);
      r.ebx = lo(x, a);
      const b = i8(c.A(RAND, RNG, span) + first);
      if (a !== b) {
        const p = r.esi = m.u32(u32(arr() + 4 * a));
        m.w32(u32(arr() + 4 * a), m.u32(u32(arr() + 4 * b)));
        m.w32(u32(arr() + 4 * b), p);
      }
      m.w32(u32(E + 8), m.u32(u32(E + 8)) - 1);
    } while (m.u32(u32(E + 8)) !== 0);
  });

  // ---- the rules of a group -----------------------------------------------------------------------------

  // 007a71e0 (thiscall on a group's settings; two dates of a season, today;
  // ret 0xc): the year of its season (+8)
  def(0x007a71e0, 3, 'none', (R, t, first, last, today) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), done = seh(R, E, 0x00a78a18);
    t = u32(t); first = u32(first); last = u32(last); today = u32(today);
    const MONTH = 0x00976160;
    try {
      save(R, u32(E - 0x14), 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { eax: 0, esi: first, edi: t }), c = caller(R, S, r);
      F.w(8, NODATE);
      F.s(0xe, 0x76c);
      F.s(0xc, 0);
      F.w(0x18, 0);
      let year = 0x7d3;
      if (i8(c.A(MONTH, first)) < 4) {
        save(R, S, 'ebx');
        const ebx = r.ebx;
        c.esp = u32(S - 4);
        const k = c.A(MONTH, first);
        r.esi = last;
        r.ebx = lo(r.ebx, k);
        const j = c.A(MONTH, last);
        r.ebx = ebx;
        c.esp = S;
        const y = i8(j) >= i8(k) ? 0x7d3 : 0x7d4;
        c.under([y, 0], () => {
          const mon = c.A(MONTH, last);
          c.under([mon], () => {
            const d = c.A(0x00976110, last);
            c.esp = S;
            c.A(0x009773e0, F.at(8), d, mon, y, 0);
            c.esp = u32(S - 0xc);
          });
        });
        const Y = m.u16(u32(today + 6)), y0 = F.uw(0xe);
        if (Y > y0 || (Y === y0 && m.i16(u32(today + 4)) > F.sw(0xc))) year = 0x7d4;
      }
      m.w16(u32(t + 8), year);
    } finally { done(); }
  });
  // 007a8400 (thiscall on a group of rules; today; ret 4): the first season's
  // year (+0x3c)
  def(0x007a8400, 1, 'none', (R, t, today) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const set = () => m.u32(u32(t + 0x28));
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t }));
    m.w32(u32(E - 8), 0);
    const k = m.u8(u32(t + 0x2d));
    if (k === 1 || k === 0) m.w16(u32(set() + 8), 0x7d3);
    else c.A(0x007a71e0, set(), u32(t + 0x40), u32(t + 0x48), today);
    m.w32(u32(E - 8), NODATE);
    c.A(0x009773e0, u32(E - 8), 1, 0xa, 0x7d0, 0);
    const d = m.i16(u32(set() + 0xa));
    m.w16(u32(t + 0x3c), d > m.i16(u32(E - 4)) || d === 0 ? 0x7d3 : 0x7d2);
    return u16(d);
  });
  // 007aa2d0 (thiscall on a group of rules; today; ret 4): its competitions
  // set up
  def(0x007aa2d0, 1, 'u8', (R, t, today) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), done = seh(R, E, 0x00a78c80);
    t = u32(t); today = u32(today);
    try {
      save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r);
      const n = () => m.i8(u32(t + 8)), set = () => m.u32(u32(t + 0x28));
      F.w(0x14, 0);
      F.w(0x14, c.A(PART, null, m.u8(0x00d0d30c)));
      m.w8(u32(t + 0x14), 1);
      c.A(0x007a6c40, t);
      c.A(0x007a9f00, t);
      F.b(0x10, 0);
      if (n() > 0) {
        r.ebp = today;
        do {
          const x = r.esi = c.X(t, 0x24, F.d(0x10));
          if (m.i8(u32(x + 0x98)) > m.i8(u32(set() + 6))) c.X(x, 0x118, u32(-3));
          else {
            c.X(x, 0x140, today);
            // (its return address: the three bytes behind the 1 of the record
            // put in the list below, never set, are copied with it)
            c.X(x, 0x138);
            m.w32(u32(S - 4), 0x007aa372);
            // its last day is not over: it waits; else it is ready
            const day = m.i16(u32(x + 0x94));
            let wait = day === -2;
            if (day > -1) {
              const y = u16(m.i8(u32(x + 0x96)) + m.u16(u32(x + 0x7c))), now = m.u16(YEAR);
              wait = y > now || (y === now && day > m.i16(DAY));
            }
            if (wait) {
              const L = u32(t + 0x30), A0 = u32(S - 0xc);
              m.w32(A0, 0x00c1ebfc);
              m.w32(u32(A0 + 4), x);
              m.w8(u32(A0 + 8), 1);
              F.w(0x28, A0);
              c.X(L, 4, 0x00c1ebfc, x, m.u32(u32(A0 + 8)));
            } else { h('a3e8'); c.X(x, 0x13c, 1); }
          }
          F.b(0x10, F.ub(0x10) + 1);
        } while (F.sb(0x10) < n());
      }
      const draw = m.u32(u32(set() + 0x4c));
      if (draw !== 0) {
        h('a413');
        c.A(0x00808d50, draw, m.u16(u32(t + 0x3c)));
        putDay(m, u32(t + 0x54), c.A(0x009762d0, u32(t + 0x48), 0x16c));
      }
      const more = m.u32(u32(set() + 0x50));
      if (more !== 0) { h('a446'); c.X(more, 4); }
      if (m.u32(u32(t + 0xc)) !== 0) { c.A(0x00976160, u32(t + 0x40)); c.A(0x00976160, u32(t + 0x48)); }
      r.ebx = 0;
      F.b(0x10, 0);
      for (let i = 0; i < n();) {
        const x = r.esi = c.X(t, 0x24, F.d(0x10));
        if (c.x(x, 0x1c, 1) !== 0 && c.x(x, 0x1c, 1) !== 0 && c.x(x, 0x38) !== 0) { h('a4a4'); c.X(x, 0x148); }
        r.ebx = ++i;
        F.b(0x10, i);
      }
      if (m.u16(u32(t + 0x3c)) >= m.u16(u32(set() + 8))) no(0x007aa4c8);
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // 007b6d30 (thiscall on a stage; a day; ret 4): is it in the stage's months
  // (+0x6b .. +0x6e, the years from +0x7c), three days more at the end
  def(0x007b6d30, 1, 'u8', (R, t, day) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40), done = seh(R, E, 0x00a79bf0);
    t = u32(t); day = u32(day);
    try {
      save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r);
      const year = o => u16(m.i8(u32(t + o)) + m.u16(u32(t + 0x7c)));
      noTime(F, 0x1c);
      F.w(0x3c, 0);
      noTime(F, 0x10);
      F.b(0x3c, 1);
      c.A(0x00995770, F.at(0x1c), 0, 1, m.u8(u32(t + 0x6b)), lo16(NOTIME, year(0x6c)), 0);
      c.A(0x00995770, F.at(0x10), 0, 0x1c, m.u8(u32(t + 0x6d)), year(0x6e), 0);
      const e = c.A(0x00995c20, F.at(0x10), F.at(0x28), 3);
      F.s(0x16, m.u16(u32(e + 6)));
      F.s(0x14, m.u16(u32(e + 4)));
      F.b(0x18, m.u8(u32(e + 8)));
      const Y = m.u16(u32(day + 6)), D = m.i16(u32(day + 4)), H = m.i8(u32(day + 8));
      const from = F.uw(0x22) - Y || F.sw(0x20) - D || F.sb(0x24) - H;        // (the same day: the hours: untested)
      const to = F.uw(0x16) - Y || F.sw(0x14) - D || F.sb(0x18) - H;
      return lo(r.eax, from > 0 || to < 0 ? 0 : 1);
    } finally { done(); }
  });
  def(0x007b7ba0, 1, 'none', (R, t, id) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    m.w32(u32(t + 0xb0), caller(R, u32(R.sp - 4), regs(R, { eax: u32(id), esi: t })).A(0x00404230, m.u32(0x00d54ee0), id));
  });
  // 007b89c0 (thiscall on a competition; a match, a kind; ret 8): the match's
  // stadium (+8) or day, from its stage (+0x48, +0x49)
  def(0x007b89c0, 2, 'u8', (R, t, x, kind) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 8), regs(R, { esi: x }));
    m.w8(u32(E + 4), m.u8(u32(x + 0x49)));
    const b = m.u32(u32(E + 4));
    m.w8(u32(E - 4), m.u8(u32(x + 0x48)));
    const stage = c.A(0x007b7c20, t, m.u32(u32(E - 4)), b);
    if (stage === 0) no(0x007b89e7);
    m.w32(u32(x + 8), c.A(0x007ea8d0, stage, kind));
    return lo(c.r.eax, 1);
  });
  // 007b8e30 (thiscall on a competition): 007e3140 of its first stage, when
  // that is a league
  def(0x007b8e30, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, L = u32(t + 0x70), n = () => m.i8(u32(t + 0x78));
    save(R, E, 'esi');
    const r0 = R.regs, c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    if (n() < 0) { h('8e7a'); return; }                                       // untested
    if (n() === 0) no(0x007b8e49);
    if (c.x(c.X(L, 0x24, 0), 0x40) === 0) { h('8e7a:0'); return; }            // untested
    if (n() <= 0) no(0x007b8e70);
    const s = c.X(L, 0x24, 0);
    withRegs(R, Object.assign({}, r0, { eax: s }), () => at(R, R.sp, 0x007e3140, s));
  });
  // 0045e800 (thiscall on a list of pointers; what, the place, a mark not
  // read; ret 0xc): put there; past the end it is the new last one, the room
  // grown by 0x1e until it fits
  def(0x0045e800, 3, 'none', (R, t, x, i) => {
    const m = R.m, E = R.sp, n = i16(i), to = o => u32(t + o);
    t = u32(t);
    save(R, E, 'ebp', 'esi');
    if (n < m.i16(to(8))) { m.w32(u32(m.u32(to(4)) + 4 * n), x); return; }  // untested
    if (n >= m.i16(to(0xc))) {
      h('e826');                                                            // untested
      let room = m.i16(to(0xc));
      do room = i16(room + 0x1e); while (n >= room);
      save(R, u32(E - 8), 'ebx', 'edi');
      const c = caller(R, u32(E - 0x10), regs(R, { esi: t, ebp: u32(i), edi: u32(room) }));
      const old = m.u32(to(4));
      m.w16(to(0xc), room);
      const p = c.A(0x00401050, 0x00eecc70, old, u32(4 * room)), k = m.i16(to(8));
      m.w32(to(4), p);
      for (let j = k; j < room; j++) m.w32(u32(p + 4 * j), 0);
    }
    m.w32(u32(m.u32(to(4)) + 4 * n), x);
    m.w16(to(8), n + 1);
  });
  // 007b8e80 (cdecl; a competition's number, a list or 0, how many, whether
  // drawn, whether those above it count; the places it takes): the clubs that
  // play in it, put in the list; their number
  def(0x007b8e80, 5, 'u16', (R, _, id, list, few, drawn, above) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), done = seh(R, E, 0x00a79d18);
    id = u32(id); list = u32(list);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), all = m.u32(0x00d54f2c), n = m.i32(u32(m.u32(all) + 8));
      const r = regs(R, { eax: 0, ebx: 0, ebp: 0, edi: 0 }), c = caller(R, S, r);
      F.w(0x24, 0); F.s(0x28, 0); F.w(0x20, 0x00af7590); F.s(0x2c, 0);
      F.w(0x38, 0); F.w(0x14, 0); F.w(0x10, 0); F.w(0x18, all); F.w(0x1c, n);
      for (let i = 0; i < n; r.edi = ++i) {
        if (i >= m.i32(u32(m.u32(all) + 8))) no(0x007b8ef8);
        const x = r.esi = c.X(m.u32(all), 0x24, i);
        r.ebx = 0;
        if (c.A(0x0074d2f0, x) === 0) continue;
        const own = () => m.u32(u32(x + 0x30));
        if (own() !== 0 && c.X(own(), 8) === id) r.ebx = 1;
        let on = r.ebx !== 0;
        if (u8(above) !== 0 && own() !== 0 && c.x(own(), 0x24) !== 0 && c.X(own(), 0x104) !== 0) on = c.X(c.X(own(), 0x104), 8) === id || on;
        if (!on) continue;
        if (u8(drawn) !== 0) { h('8f6a'); if (m.u32(u32(x + 0x20)) !== 0) continue; }
        if (i16(few) > 0) { h('8f76'); c.A(0x0052ffe0, u32(S + 0x20), x); continue; }   // untested
        if (list !== 0) c.X(list, 4, x);
        F.w(0x10, F.d(0x10) + 1);
      }
      const L = u32(S + 0x20), many = () => m.i16(u32(S + 0x28));
      if (many() !== 0 && i16(few) !== 0) {
        // so many of them drawn, each once
        h('8fc0');                                                          // untested
        r.edi = F.d(0x28);
        while (i16(r.edi) !== 0) {
          let k = r.esi = c.A(0x00982790, 0x00eee510, many());
          while (c.X(L, 0x24, k) === 0) { k = i16(k + 1) < many() ? u32(k + 1) : 0; r.esi = k; }
          if (list !== 0) { r.ebx = m.u32(list); c.X(list, 4, c.X(L, 0x24, k)); }
          F.w(0x10, F.d(0x10) + 1);
          r.ebx = u32(F.d(0x14) + 1);
          F.w(0x14, r.ebx);
          c.A(0x0045e800, L, 0, k, 1);
          r.edi = u32(r.edi - 1);
          if (i16(r.ebx) === i16(few)) break;
        }
      }
      const got = r.ebx = F.d(0x10);
      F.w(0x20, 0x00af7590);
      if (F.d(0x24) !== 0) { r.esi = m.u32(0x00ab51dc); c.A(0x00a3ff52, null, F.d(0x24)); F.w(0x24, 0); }
      F.s(0x28, 0); F.s(0x2c, 0); F.w(0x20, 0x00af2bc0);
      return u16(got);
    } finally { done(); }
  });
  // 007fff10 (thiscall on the places by nation): one for each nation of the
  // first continent; 007fff90: the dates and cups of a season of them
  def(0x007fff10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(0x00d54ef4), L = u32(t + 0x30);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'edi');
    const n = () => m.i32(u32(m.u32(all) + 8));
    if (n() <= 0) return;                                                     // untested
    save(R, u32(E - 0x10), 'esi');
    const r = regs(R, { ebx: 0, ebp: all, edi: 0 }), c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i < n(); r.edi = ++i) {
      const x = r.esi = c.X(m.u32(all), 0x24, i), land = m.u32(u32(x + 0x88));
      if (land === 0 || c.X(land, 8) !== 3) continue;
      const p = c.A(NEW, null, 0x1c);
      if (p !== 0) { m.w32(p, x); m.w8(u32(p + 0x16), 0); m.w8(u32(p + 0x1a), 0); }
      c.X(L, 4, p);
    }
  });
  def(0x007fff90, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10), D = u32(S + 4);
    t = u32(t);
    save(R, u32(E - 0xc), 'esi');
    const c = caller(R, S, regs(R, { esi: t }));
    for (const [to, day] of [[0x1c, 0xf], [0x28, 0x1e]]) {
      const e = c.A(0x00436900, D, 0, day, 5, m.u16(YEAR), 0);
      putDay(m, u32(t + to), e);
      m.w8(u32(t + to + 4), m.u8(u32(e + 8)));
    }
    for (const [to, id] of [[0x50, 0x0013db92], [0x54, 0x0013db94], [0x58, 0x0013db96]]) {
      m.w32(u32(t + to), c.A(0x00404230, m.u32(0x00d54ee0), id));
    }
    c.A(0x007fff10, t);
    c.A(0x007ff680, t, 1);
    const p = m.u32(u32(t + 0x34)), n = m.i16(u32(t + 0x38));
    if (p !== 0 && n >= 2) c.A(QSORT, null, p, n, 4, 0x007ff190);
    c.A(0x007ff750, t, 1);
  });

  // ---- the plan of a season -----------------------------------------------------------------------------------

  // 007cdd70 (thiscall on the players' figures): a new list of them, one for
  // each player; what is written about them
  def(0x007cdd70, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), done = seh(R, E, 0x00a7a9c6);
    t = u32(t);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: t }), c = caller(R, S, r);
      c.A(0x009800e0, F.at(0x1c), 0x00eee4e0);
      r.ebp = 0;
      F.w(0x30, 0);
      if (m.u32(t) !== 0) no(0x007cdda8);
      r.esi = m.u32(u32(t + 4));
      if (r.esi !== 0) no(0x007cddb5);
      const L = c.A(NEW, null, 0x10);
      if (L !== 0) { m.w32(u32(L + 4), 0); m.w32(u32(L + 8), 0); m.w32(u32(L + 0xc), 0); m.w32(L, 0x00c25800); }
      m.w32(t, L);
      m.w32(u32(t + 4), statsFile(R, c, F, 0x14, 0x10, 0x18, 0x1c, 0x30, [2, 1], 0x00c2582c, 0x007cc3a0));
      const all = m.u32(0x00d54efc), n = m.i32(u32(m.u32(all) + 8));
      r.esi = L; r.edi = u32(n);
      F.w(0x14, all);
      F.b(0x30, 0);
      F.w(0x10, n);
      if (m.i32(u32(L + 8)) <= n) {
        if (n === 0) no(0x007cde76);
        m.w32(u32(L + 0xc), n);
        m.w32(u32(L + 4), c.A(REALLOC, HEAP, m.u32(u32(L + 4)), u32(4 * n)));
      }
      for (let i = 0; i < n; r.ebp = ++i) {
        const one = m.u32(all);
        if (i >= m.i32(u32(one + 8))) no(0x007cdeb8);
        const x = r.esi = c.X(one, 0x24, i);
        if (c.x(x, 0x138) === 0) continue;
        const p = r.edi = c.A(0x00722050, x);
        if (p !== 0) {
          let o = c.A(NEW, null, 0x2c);
          F.w(0x18, o);
          F.b(0x30, 3);
          if (o === 0) no(0x007cdef8);
          o = r.esi = c.A(0x007ca740, o, p);
          F.b(0x30, 0);
          c.X(m.u32(t), 4, o);
          m.w32(u32(p + 0x3c), o);
        }
        r.edi = u32(n);
      }
      for (let k = 8; k < 0x18; k += 4) m.w32(u32(t + k), 0);
      m.w32(u32(t + 0xc), 0x1f4);
      m.w32(u32(t + 8), 0xd48);
      F.w(0x30, NONE);
      c.A(0x0097f700, F.at(0x1c));
    } finally { done(); }
  });
  // the object that keeps figures in a file (0xac bytes): made by `ctor` with
  // a kind of file (0x10 bytes) and a name (0x3c) put on the stack by value;
  // F's places: the object, the two values' addresses, the folder's text, the
  // exception state and its two values
  function statsFile(R, c, F, own, kindAt, nameAt, folder, state, [s1, s2], name, ctor) {
    const m = R.m, S = c.esp, KIND = u32(S - 0x10), NAME = u32(S - 0x4c);
    const o = c.A(NEW, null, 0xac);
    F.w(own, o);
    if (o === 0) return 0;                                                    // untested
    c.r[ctor === 0x007cc3a0 ? 'esi' : 'edi'] = o;
    F.w(kindAt, KIND);
    m.w32(KIND, 0x00ab534c);
    m.w32(KIND, 0x00ab60ac);
    c.esp = KIND;
    c.A(0x00401090, KIND, 0x00ab6258);
    c.esp = NAME;
    F.w(nameAt, NAME);
    F.b(state, s1);
    c.A(0x00981770, NAME, name);
    F.b(state, s2);
    const x = c.A(ctor, o, F.at(folder));
    c.esp = S;
    return x;
  }
  // 007df790 (thiscall on the plan): the matches' file made anew, the sizes
  // of the season's four parts from the number of matches (its first word)
  def(0x007df790, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1778), done = seh(R, E, 0x00a7bcd1);
    t = u32(t);
    // (00a40180, _chkstk: 0x175c bytes of locals; its own push and its
    // return address stay in them)
    m.w32(u32(E - 0x10), 0x007df7af);
    m.w32(u32(E - 0x14), t);
    try {
      save(R, u32(E - 0x1768), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { esi: t }), c = caller(R, S, r);
      const put = (o, v) => m.w32(u32(t + o), v);
      c.A(0x009800e0, F.at(0x24), 0x00eee4e0);
      r.ebx = 0;
      F.w(0x1774, 0);
      c.A(0x00401110, F.at(0x74));
      F.b(0x1774, 1);
      c.A(0x008c4360, F.at(0x4b0));
      F.b(0x1774, 2);
      c.A(0x008c3ba0, F.at(0x4b0), 0, 0);
      c.X(u32(t + 0x12f8), 0x18, 1, 1);
      r.edi = m.u32(u32(t + 0x12f4));
      if (r.edi !== 0) no(0x007df81c);
      r.edi = 0x00ab60ac;
      // two files of that folder removed
      for (const [name, s] of [[0x00c26794, 3], [0x00bf4c38, 5]]) {
        F.w(0x14, 0x00ab60ac);
        c.A(0x00401090, F.at(0x14), 0x00ab6258);
        F.b(0x1774, s);
        const x = c.A(0x00981770, F.at(0x38), name);
        F.b(0x1774, s + 1);
        c.A(0x00980720, F.at(0x24), x, F.at(0x14));
      }
      r.ebp = 0x00ab534c;
      F.w(0x38, 0x00ab534c);
      F.b(0x1774, 2);
      F.w(0x14, 0x00ab534c);
      const file = statsFile(R, c, F, 0x10, 0x30, 0x34, 0x24, 0x1774, [8, 7], 0x00bf4c38, 0x007def60);
      const n = m.u16(t);
      F.w(0x10, n);
      F.b(0x1774, 2);
      put(0x12f4, file);
      put(0x10, 0);
      const part = (k, ra) => u32(c.ftol(ra, f64(m, k) * n));
      const a = r.edi = part(0x00ae5260, 0x007df955);
      put(8, a); put(0xc, 0); put(0x1c, 0);
      const b = r.ebp = part(0x00bee850, 0x007df96d);
      put(0x14, b); put(0x18, a); put(0x28, 0);
      const d = r.ebx = part(0x00ab6c28, 0x007df985);
      r.edi = u32(a + b);
      put(0x20, d); put(0x24, a + b); put(0x34, 0);
      const e = part(0x00adb640, 0x007df9a1);
      r.edi = u32(a + b + d);
      put(0x2c, e); put(0x30, a + b + d);
      c.A(0x00975390, F.at(0x74));
      for (let k = 0; k < 4; k++) {
        r.esi = u32(t + 0x1308 + 0x10 * k);
        r.edi = 4 - k;
        c.X(r.esi, 0x18, 1, 1);
      }
      r.esi = u32(t + 0x1348);
      r.edi = 0;
      F.b(0x1774, 1);
      c.A(0x008c3660, F.at(0x4b0));
      F.w(0x74, 0x00ab5384);
      F.b(0x1774, 9);
      c.A(0x00975390, F.at(0x74));
      F.w(0x74, 0x00ab535c);
      F.w(0x1774, NONE);
      c.A(0x0097f700, F.at(0x24));
    } finally { done(); }
  });
  // 007cfc90 (thiscall on the plan; a stage, a day, how many days around,
  // what for, a day's list or 0, its distance; ret 0x18): is something in the
  // way on that day, or on one of the days around it
  def(0x007cfc90, 6, 'u8', (R, t, stage, day, near, how, cell, away) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), F = frame(m, S);
    t = u32(t); stage = u32(stage); day = u32(day); how = u32(how); cell = u32(cell);
    save(R, u32(E - 8), 'ebx', 'edi', 'ebp', 'esi');
    if (u8(how) === 0) no(0x007cfc9f);
    const r = regs(R, { ebx: how, ebp: cell, edi: t }), c = caller(R, S, r);
    const yes = () => lo(r.eax, 1), none = () => lo(r.eax, 0);
    if (cell === 0) {
      const Y = m.u16(u32(day + 6)), first = () => m.u16(u32(t + 0x33d4));
      r.ebp = day;
      if (Y < first() || Y >= first() + 2) return none();
      const at0 = (y, d) => u32(((i8(y) * 0x16e + i16(d)) << 4) + t + 0x614);
      const ask = (y, d, k) => {
        r.ebx = u32(near); r.esi = d;
        return c.a(0x007cfc90, t, stage, day, F.d(0x24), F.d(0x28), at0(y, d), k) !== 0;
      };
      const y = u8(Y - first()), d = m.u16(u32(day + 4)), n = i8(near);
      F.b(0x2c, y);
      F.w(0x14, d);
      if (ask(y, d, 0)) return yes();
      F.b(0x10, 1);
      if (n >= 1) {
        F.b(0x20, 0xff);
        do {
          let e = u32(d - F.sb(0x10)), z = i8(F.ub(0x2c)), on = true;
          if (i16(e) < 0) {                                                   // untested
            h('fd54');
            on = --z >= 0;
            if (on) e = u32(e + (c.a(0x00975bd0, null, u16(z + first())) !== 0 ? 0x16e : 0x16d));
          }
          if (!on) break;
          if (ask(z, e, F.d(0x20))) return yes();
          F.b(0x10, F.ub(0x10) + 1);
          F.b(0x20, F.ub(0x20) - 1);
        } while (F.sb(0x10) <= n);
      }
      F.b(0x10, 1);
      if (n < 1) return none();
      F.s(0x20, F.sb(0x2c));
      do {
        let e = u32(F.sb(0x10) + d), z = F.ub(0x2c);
        const leap = c.A(0x00975bd0, null, u16(first() + F.uw(0x20))) & 0xff, len = leap !== 0 ? 0x16e : 0x16d;
        if (i16(e) > len - 1) { h('fe24'); z = u8(z + 1); e = u32(e - len); }  // untested
        if (ask(z, e, F.d(0x10))) return yes();
        F.b(0x10, F.ub(0x10) + 1);
      } while (F.sb(0x10) <= n);
      return none();
    }
    // one day's matches
    r.edi = stage;
    m.w32(u32(cell + 0xc), m.u32(u32(cell + 4)));
    for (;;) {
      const node = m.u32(u32(cell + 0xc));
      if (node === 0) return none();
      const item = m.u32(node);
      m.w32(u32(cell + 0xc), m.u32(u32(node + 4)));
      if (item === 0) return none();                                          // untested
      const x = r.esi = m.u32(item), its = o => m.u32(u32(m.u32(u32(x + 8)) + o));
      const land = m.u32(u32(stage + 0x4c)), part = m.u32(u32(stage + 0x48));
      if (land !== 0 && its(0x4c) !== 0 && its(0x4c) !== land) continue;
      if (part !== 0 && its(0x48) !== 0 && its(0x48) !== part) continue;
      const k = m.u8(u32(x + 0x15));
      if (k === 0x64) continue;
      if (land !== 0 && its(0x4c) !== 0) {
        // one for a part of the leagues only
        if (k !== 0xff && i8(c.X(stage, 0x60)) < i8(m.u8(u32(x + 0x15)))) { h('fefe'); continue; }
        const to = m.u8(u32(x + 0x16));
        if (to !== 0xff && i8(c.X(stage, 0x60)) > i8(m.u8(u32(x + 0x16)))) { h('ff10'); continue; }
      }
      if (u8(how) === 3) no(0x007cff21);
      if (u8(how) !== 2) {
        if (i8(c.X(stage, 0x60)) <= 0) return yes();
        h('ff46');                                                            // untested
        if (c.x(stage, 0x30) === 0) return yes();
      }
      h('ff51');                                                              // untested
      if (its(0x4c) !== 0 || its(0x48) === 0) return yes();
      if (c.x(m.u32(u32(x + 8)), 0x44) !== 0) return yes();
    }
  });
  // 007dbdc0 (thiscall on the list of what is counted): the kinds of all
  // groups' settings in it (their group and place, +2), in order
  def(0x007dbdc0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), F = frame(m, S);
    t = u32(t);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    const all = r.edi = c.A(PART, null, m.u8(0x00d0d30c));
    F.w(0x20, all);
    F.b(0x18, 0);
    while (F.sb(0x18) < m.i8(u32(all + 0x14))) {
      const g = c.X(u32(all + 0xc), 0x24, F.d(0x18)), set = () => m.u32(u32(g + 0x28));
      F.w(0x1c, g);
      F.b(0x14, 0);
      while (F.sb(0x14) < m.i8(u32(set() + 0x48))) {
        const q = r.edi = c.A(0x007a71a0, set(), F.d(0x14));
        if (q !== 0) {
          F.b(0x10, 0);
          if (m.i8(u32(q + 0xc)) > 0) no(0x007dbe35);
          r.ebx = lo(r.ebx, 0);
          if (m.i8(u32(q + 0x18)) > 0) {
            const L = r.ebp = u32(q + 0x10);
            F.b(0x24, F.ub(0x18));
            F.b(0x25, F.ub(0x14));
            do {
              const x = c.X(L, 0x24, F.d(0x10));
              F.s(0x26, m.u16(u32(x + 2)));
              m.w16(u32(S - 4), 0);
              c.X(t, 4, F.d(0x24), m.u32(u32(S - 4)));
              F.b(0x10, F.ub(0x10) + 1);
              r.ebx = lo(r.ebx, F.ub(0x10));
            } while (F.sb(0x10) < m.i8(u32(q + 0x18)));
          }
        }
        F.b(0x14, F.ub(0x14) + 1);
      }
      r.edi = all;
      F.b(0x18, F.ub(0x18) + 1);
    }
    const p = m.u32(u32(t + 4)), n = m.i16(u32(t + 8));
    if (p !== 0 && n >= 2) c.A(QSORT, null, p, n, 6, 0x007db0b0);
  });
  // 007dd290 (thiscall on that list): the clubs of the competitions that play
  def(0x007dd290, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(0x00d54f2c), n = () => m.i32(u32(m.u32(all) + 8));
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'edi');
    if (n() <= 0) return;                                                     // untested
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebx: all, ebp: t, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n(); r.edi = ++i) {
      const x = r.esi = c.X(m.u32(all), 0x24, i), own = () => m.u32(u32(x + 0x30));
      if (own() !== 0 && c.x(own(), 0x1c, 1) !== 0 && c.x(own(), 0x38) !== 0 && m.u32(u32(x + 0x20)) === 0
        && c.a(0x007b7690, own()) !== 0) c.A(0x007dc310, t, x, 1, 0, NONE);
    }
    return u32(n());
  });
  // 007dd540 (thiscall on it): the days its season begins (+0x20) and ends
  // (+0x28), and what is in it
  def(0x007dd540, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc), D = u32(E - 8);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const r = regs(R, { eax: u16(m.u16(YEAR) - 1), esi: t }), c = caller(R, S, r), CUT = 0x007cee40;
    putDay(m, u32(t + 0x20), c.A(CUT, null, D, r.eax));
    c.esp = u32(S - 8);                                                       // (the first call's arguments are still there)
    putDay(m, u32(t + 0x28), c.A(CUT, null, D, m.u16(YEAR)));
    c.esp = S;
    c.A(0x007dbdc0, t);
    return c.A(0x007dd290, t);
  });

  // ---- a league's stage -------------------------------------------------------------------------------------------

  // 0074f490 (thiscall on a club of a table): the club before it there (0 for
  // the first)
  def(0x0074f490, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, own = m.u32(u32(t + 0x1c)), L = u32(own + 0x58);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const n = m.u8(u32(own + 0x60));
    m.w8(u32(E - 5), n);
    if (n === 1) { h('f4a5'); return 0; }                                     // untested
    save(R, u32(E - 0xc), 'ebx');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    if (i8(n) <= 0) return 0;                                                 // untested
    if (c.X(L, 0x24, m.u32(u32(E - 4))) !== t) no(0x0074f4d9);
    return 0;
  });
  // 00729440 (thiscall on a player; a club; ret 4): may he play for it
  def(0x00729440, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, LAND = 0x0074d2f0;
    t = u32(t); club = u32(club);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    if (c.x(t, 0x64) !== 0) return lo(r.eax, 0);
    save(R, u32(E - 4), 'ebx', 'edi');
    c.esp = u32(E - 0xc);
    const x = () => vb(m, t, 4), first = c.X(x(), 0x84);
    r.edi = club;
    if (first !== 0) {
      const a = r.ebx = c.A(LAND, c.X(x(), 0x84));
      if (a !== c.A(LAND, club)) { h('952e'); return lo(r.eax, 0); }           // untested
    }
    const k = m.u32(u32(club + 0x20));
    if (k === 0xa) no(0x007294a2);
    if (k === 0x12) no(0x007294bf);
    if (k === 9) no(0x007294dc);
    const b = r.ebx = c.X(x(), 0x60);
    if (c.A(LAND, club) !== b) no(0x00729519);
    return lo(r.eax, 1);
  });
  // 007e0c80 (thiscall on a stage; a name; ret 4): the row of the club of that
  // name, or of the number the name is
  def(0x007e0c80, 1, 'u32', (R, t, name) => {
    const m = R.m, E = R.sp;
    t = u32(t); name = u32(name);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: name, edi: t }), c = caller(R, u32(E - 0x10), r);
    m.w32(u32(E + 4), c.A(0x0097a0f0, name));
    for (let i = 0; i < m.i8(u32(t + 0x20)); i++) {
      r.ebx = lo(r.ebx, i);
      const x = r.esi = m.u32(u32(m.u32(rowAt(m, t, i)) + 0x1c));
      if (c.a(0x0097a7e0, u32(x + 0x34), name) !== 0 || c.X(x, 8) === m.u32(u32(E + 4))) return rowAt(m, t, i);
    }
    h('0cd2');                                                                // untested
    return 0;
  });
  // 007e1860 (thiscall on a calendar of two years; a day, how many matches;
  // ret 8): is a round on that day, or among that many match days before or
  // after it
  def(0x007e1860, 2, 'u8', (R, t, day, many) => {
    const m = R.m, E = R.sp;
    t = u32(t); day = u32(day); many = i8(many);
    save(R, E, 'ebx', 'esi', 'edi');
    const mark = i => m.u8(u32(t + i + 2));
    const at0 = i8(m.u8(u32(day + 6)) - m.u8(t)) * 0x16e + m.i16(u32(day + 4));
    if (mark(at0) === 2) { h('188a'); return 1; }                             // untested
    save(R, u32(E - 0xc), 'ebp');
    for (let i = i16(at0), k = 0; k < many; k++) {
      if (--i < 0) break;                                                     // untested
      if (mark(i) === 0 && --i < 0) break;                                    // (the day that is none: untested)
      if (mark(i) === 2) return 1;
    }
    for (let i = i16(at0), k = 0; k < many; k++) {
      if (++i >= 0x2dc) break;                                                // untested
      if (mark(i) === 0 && ++i > 0x2dc) break;                                // untested
      if (mark(i) === 2) return 1;
    }
    return 0;
  });
  // 007e4600 (thiscall on it; the first year; ret 4): all days free; the 366th
  // of a year that has none is no day
  def(0x007e4600, 1, 'u32', (R, t, year) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), done = seh(R, E, 0x00a7be98);
    t = u32(t); year = u32(year);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebp: year }), c = caller(R, S, r);
      F.w(0x10, t);
      F.w(0x14, NODATE);
      F.s(0x1a, 0x76c);
      F.s(0x18, 0);
      F.w(0x24, 0);
      m.w16(t, year);
      for (let k = 0; k < 2; k++) {
        const last = u32(t + 0x16f + 0x16e * k);
        r.ebx = lo(r.ebx, k);
        r.esi = last;
        r.edi = u32(last + 1);
        for (let i = 0; i < 0x16e; i++) m.w8(u32(last - 0x16d + i), 1);
        if (c.a(0x00975bd0, null, u32(0x01010000 + k + year)) === 0) m.w8(last, 0);
      }
      return t;
    } finally { done(); }
  });
  // 007e19c0 (thiscall on a stage's rounds; a day of the week, the time or -1;
  // ret 8): a day they may be on; without a time the group's own
  def(0x007e19c0, 2, 'none', (R, t, day, time) => {
    const m = R.m, E = R.sp, L = u32(t + 0x20);
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    const p = c.A(NEW, null, 4);
    r.ebx = u32(day); r.edi = p;
    m.w16(p, day);
    if (u16(time) === 0xffff) time = c.A(0x007a6590, m.u32(u32(c.X(m.u32(u32(m.u32(t) + 0x14)), 0x100) + 0x28)), day);
    m.w16(u32(p + 2), time);
    c.X(L, 4, p);
  });
  // 007e1fc0 (thiscall on a stage; six fields; ret 0x18): a record of them in
  // the list at +0x38. One byte of it (+3) is never set: it is what the stack
  // holds there
  def(0x007e1fc0, 6, 'none', (R, t, a1, a2, a3, a4, a5, a6) => {
    const m = R.m, E = R.sp, L = u32(t + 0x38);
    m.w8(u32(E - 0xa), a2);
    m.w16(u32(E - 6), a4);
    save(R, u32(E - 0xc), 'esi');
    m.w16(u32(E - 0xc), a1);
    m.w8(u32(E - 3), a6);
    const x = m.u32(u32(E - 0xc));
    m.w16(u32(E - 8), a3);
    m.w8(u32(E - 4), a5);
    const y = m.u32(u32(E - 8));
    m.w32(u32(E - 0x1c), x);
    m.w32(u32(E - 0x18), y);
    m.w16(u32(E - 0x14), m.u16(u32(E - 4)));
    return caller(R, u32(E - 0x10), regs(R, { eax: m.u32(L), esi: lo16(y, m.u16(u32(E - 4))) })).X(L, 4, x, y, m.u32(u32(E - 0x14)));
  });
  // 007e3140 (thiscall on a stage): each club that stands before another in
  // the same table (none in the recordings: 0074f490 gives 0)
  def(0x007e3140, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, n = () => m.i8(u32(t + 0x20));
    t = u32(t);
    save(R, E, 'ebx', 'edi');
    if (n() <= 0) return;                                                     // untested
    save(R, u32(E - 8), 'ebp', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n(); i++) {
      r.ebx = lo(r.ebx, i);
      if (m.u8(0x00d54f74) === 0) no(0x007e316a);
      r.esi = c.A(0x0074f490, m.u32(rowAt(m, t, i)));
      if (r.esi !== 0) no(0x007e317b);
    }
  });
  // 007e3570 (thiscall on a stage; a list; ret 4): its clubs put in the list;
  // their number
  def(0x007e3570, 1, 'u16', (R, t, list) => {
    const m = R.m, E = R.sp, n = () => m.i8(u32(t + 0x20));
    t = u32(t); list = u32(list);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: 0, edi: t }), c = caller(R, u32(E - 0xc), r);
    if (n() > 0) {
      save(R, u32(E - 8), 'ebx');
      r.ebx = list;
      for (let i = 0; i < n(); r.esi = ++i) {
        if (m.u8(0x00d54f74) === 0) no(0x007e3599);
        c.X(list, 4, m.u32(rowAt(m, t, i)));
      }
    }
    return lo16(r.eax, n());
  });
  // 007e46a0 / 007e4780 (thiscall on a stage's rounds; a time, a day, a month,
  // the years after; ret 0x10): their first (+4) and last day (+0x10), moved
  // to the stage's own season
  for (const [a, depth, to, hour, stop] of [[0x007e46a0, 0x20, 4, 0, 0x007e46e3], [0x007e4780, 0x1c, 0x10, 0x48, 0x007e47c2]]) {
    def(a, 4, 'none', (R, t, time, day, month, year) => {
      const m = R.m, E = R.sp, S = u32(E - depth), done = seh(R, E, 0x00a7c068), D = u32(E - 0x18);
      t = u32(t);
      try {
        if (depth === 0x20) save(R, u32(E - 0x18), 'ebx', 'esi'); else save(R, u32(E - 0x18), 'esi');
        const r = regs(R, { eax: u32(time), esi: t }), c = caller(R, S, r);
        if (depth === 0x20) r.ebx = 0;
        noTime(frame(m, D), 0);
        m.w32(u32(E - 4), 0);
        if (u16(time) === 0) no(stop);
        c.A(0x00995770, D, 0, day, month, year, time);
        const off = c.A(0x00975ee0, D, u32(m.u32(t) + 0x18));
        c.A(0x009957d0, u32(t + to), c.A(0x009761a0, u32(m.u32(t) + 0x20), off));
        m.w8(u32(t + to + 8), hour);
        return r.eax;
      } finally { done(); }
    });
  }
  // 007e4c10, 007e4e50 (thiscall on a stage; what 008b7380 / 008b7610 take):
  // a new place where clubs come from, in the list at +0x58
  for (const [a, make, fill, n] of [[0x007e4c10, 0x007e4a30, 0x008b7380, 3], [0x007e4e50, 0x007e4b80, 0x008b7610, 2]]) {
    def(a, n, 'none', (R, t, ...args) => {
      const m = R.m, E = R.sp, L = u32(t + 0x58);
      save(R, E, 'esi', 'edi');
      const r = regs(R, { edi: u32(t) }), c = caller(R, u32(E - 8), r);
      const p = c.A(NEW, null, 0xc);
      if (p === 0) no(a === 0x007e4c10 ? 0x007e4c2d : 0x007e4e6d);
      r.esi = c.A(make, p);
      c.A(fill, r.esi, ...args.slice(0, n));
      m.u32(L);
      c.X(L, 4, r.esi);
    });
  }
  // 007e6510 (thiscall on a stage): each row that has a club begun anew,
  // unless vf 0x28 says no
  def(0x007e6510, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, n = () => m.i8(u32(t + 0x20));
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    if (c.x(t, 0x28) !== 0) return;
    save(R, u32(E - 4), 'edi');
    c.esp = u32(E - 8);
    r.edi = 0;
    for (let i = 0; i < n(); r.edi = ++i) {
      const row = rowAt(m, t, i);
      if (m.u32(row) !== 0) c.A(0x007e3a20, t, row);
    }
  });
  // 007e8150 (thiscall on a stage's rounds; twice a time, a day, a month, the
  // years after; ret 0x20): a span of days without rounds, in the list at
  // +0x2c
  def(0x007e8150, 8, 'none', (R, t, t1, d1, m1, y1, t2, d2, m2, y2) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), done = seh(R, E, 0x00a7c068), L = u32(t + 0x2c);
    t = u32(t);
    try {
      save(R, u32(E - 0x18), 'ebx', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: 0, esi: 0x76c, edi: t }), c = caller(R, S, r);
      noTime(F, 0xc);
      F.w(0x20, 0);
      const p = c.A(NEW, null, 0x18);
      if (p !== 0) for (const o of [0, 0xc]) noTime(frame(m, p), o);
      r.esi = p;
      const year = y => { const g = m.u32(t); return u32(u16(m.u16(u32(m.u32(u32(g + 0x14)) + 0x7c)) - m.u16(u32(g + 0x28))) + y); };
      if (u16(t1) !== 0) no(0x007e81ce);
      c.A(0x00995770, p, 0x929, d1, m1, year(y1), 0);
      if (u16(t2) !== 0) no(0x007e8246);
      c.A(0x00995770, u32(p + 0xc), 0, d2, m2, year(y2), 0);
      c.X(L, 4, p);
    } finally { done(); }
  });
  // 007e82d0 (thiscall on a stage; its rounds' rules; ret 4): the rounds the
  // stage still needs put on free days, from the first day on: first with two
  // match days between them, then with one
  def(0x007e82d0, 1, 'none', (R, t, rules) => {
    const m = R.m, E = R.sp, S = u32(E - 0x360), done = seh(R, E, 0x00a7c0bd), DATE8 = 0x00995c20;
    t = u32(t); rules = u32(rules);
    try {
      save(R, u32(E - 0x350), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebp: 0, esi: t, edi: 0 }), c = caller(R, S, r);
      const stage = m.u32(u32(t + 0x14)), days = u32(m.u32(u32(t + 4)) + 0x48), CAL = F.at(0x74), D = F.at(0x18);
      const wanted = () => m.i16(u32(rules + 0x1c));
      // the day at S + o marked in the calendar
      const mark = (y, d) => m.w8(u32(S + 0x76 + i16(d) + (u16(y) - F.uw(0x74)) * 0x16e), 2);
      F.w(0x34, t);
      F.w(0x14, 0);
      noTime(F, 0x44);
      F.w(0x35c, 0);
      noTime(F, 0x18);
      noTime(F, 0x28);
      F.b(0x35c, 2);
      const plan = m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8));
      F.w(0x50, plan);
      c.A(0x007e4600, CAL, m.u16(u32(stage + 0x7c)));
      F.w(0x54, m.u32(u32(c.X(stage, 0x100) + 0x28)));
      r.ebx = lo(r.ebx, 0);
      F.b(0x24, 0);
      if (m.i8(u32(days + 8)) > 0) {
        let k = 0;
        do {
          const e = c.X(days, 0x24, F.d(0x24));
          r.edi = ++k;
          mark(m.u16(u32(e + 6)), m.u16(u32(e + 4)));
          r.ebx = lo(r.ebx, k);
          F.b(0x24, k);
        } while (i8(k) < m.i8(u32(days + 8)));
        F.w(0x14, k);
      }
      // two days of the week: the fourth and the seventh, at the group's time
      const L = u32(rules + 0x20);
      for (const [day, stop] of [[4, 0x007e8438], [7, 0x007e84a3]]) {
        const p = r.edi = c.A(NEW, null, 4);
        m.w16(p, day);
        if (stage === 0 || c.X(stage, 0x100) === 0 || m.u32(u32(c.X(stage, 0x100) + 0x28)) === 0) no(stop);
        const time = c.A(0x007a6590, m.u32(u32(c.X(stage, 0x100) + 0x28)), day);
        r.ebx = rules;
        m.w16(u32(p + 2), time);
        c.X(L, 4, p);
      }
      const lead = r.ebp = c.X(L, 0x24, 0);
      F.s(0x2e, m.u16(u32(rules + 0x16)));
      F.s(0x2c, m.u16(u32(rules + 0x14)));
      F.b(0x30, m.u8(u32(rules + 0x18)));
      let time = m.i16(u32(lead + 2));
      if (time < 0x258) no(0x007e84e4);
      r.edi = u32(time % 100);
      F.b(0x30, quarter(time));
      c.A(0x00977360, F.at(0x28), m.u16(lead));
      if (c.a(0x007e1860, CAL, F.at(0x28), 2) === 0
        && c.a(0x007cfc90, plan, stage, F.at(0x28), 2, m.u8(u32(rules + 0x1e)), 0, 0) === 0) {
        h('8562');
        const p = c.A(NEW, null, 0x14);
        F.w(0x40, p);
        F.b(0x35c, 3);
        const round = p !== 0 ? c.A(0x007e4860, p, F.at(0x28), u32(t + 8), m.u8(u32(rules + 0x38)), NONE) : 0;
        F.b(0x35c, 2);
        c.X(days, 4, round);
        mark(F.uw(0x2e), F.uw(0x2c));
        F.w(0x14, F.d(0x14) + 1);
      }
      const full = () => F.sw(0x14) >= wanted();
      const today = e => {
        r.edi = lo16(r.edi, m.u16(u32(e + 6)));
        F.s(0x1e, r.edi);
        r.ebp = lo16(r.ebp, m.u16(u32(e + 4)));
        F.s(0x1c, r.ebp);
      };
      // is the day in one of the spans without rounds
      const barred = () => {
        const N = u32(rules + 0x2c);
        F.b(0x3c, 0);
        if (m.i8(u32(rules + 0x34)) <= 0) return false;
        r.edi = N;
        do {
          const e = c.X(N, 0x24, F.d(0x3c)), y = F.uw(0x1e), d = F.sw(0x1c);
          r.ebx = lo(rules, F.ub(0x20));
          r.esi = lo16(t, d);
          const y0 = m.u16(u32(e + 6)), d0 = m.i16(u32(e + 4)), y1 = m.u16(u32(e + 0x12)), d1 = m.i16(u32(e + 0x10));
          if (y0 === y && d0 === d) no(0x007e8760);
          if (y0 < y || (y0 === y && d0 < d)) {
            if (y1 === y && d1 === d) no(0x007e8788);
            if (y1 > y || (y1 === y && d1 > d)) return true;
          }
          F.b(0x3c, F.ub(0x3c) + 1);
        } while (F.sb(0x3c) < m.i8(u32(rules + 0x34)));
        return false;
      };
      const tryDay = () => {
        const no_ = barred();
        r.esi = t; r.ebx = rules;
        if (no_) { h('887d'); return; }
        if (c.a(0x007e1860, CAL, D, F.d(0x24)) !== 0) { h('87c9'); return; }
        if (c.a(0x007a6db0, F.d(0x54), D, 0) === 0) { h('87e1'); return; }
        if (c.a(0x007cfc90, F.d(0x50), stage, D, 1, m.u8(u32(rules + 0x1e)), 0, 0) !== 0) { h('8807'); return; }
        const p = c.A(NEW, null, 0x14);
        F.w(0x58, p);
        F.b(0x35c, 4);
        if (p === 0) no(0x007e8841);
        const round = c.A(0x007e4860, p, D, u32(t + 8), m.u8(u32(rules + 0x38)), NONE);
        F.b(0x35c, 2);
        c.X(days, 4, round);
        mark(F.uw(0x1e), F.uw(0x1c));
        F.w(0x14, F.d(0x14) + 1);
      };
      // each day of the week in turn, from each of the first three weeks on,
      // every three weeks to the last day
      F.b(0x24, 2);
      do {
        if (full()) break;
        for (F.b(0x38, 0); F.sb(0x38) < m.i8(u32(rules + 0x28)); F.b(0x38, F.ub(0x38) + 1)) {
          if (full()) break;
          const q = c.X(L, 0x24, F.d(0x38));
          F.s(0x4a, m.u16(u32(rules + 0xa)));
          F.s(0x48, m.u16(u32(rules + 8)));
          F.b(0x4c, m.u8(u32(rules + 0xc)));
          F.w(0x40, q);
          c.A(0x009773a0, F.at(0x44), m.u16(q));
          for (F.b(0x13, 0); F.sb(0x13) < 3; F.b(0x13, F.ub(0x13) + 1)) {
            if (full()) break;
            const e = c.A(DATE8, F.at(0x44), F.at(0x68), F.sb(0x13) * 7);
            today(e);
            F.b(0x20, m.u8(u32(e + 8)));
            time = m.i16(u32(F.d(0x40) + 2));
            F.w(0x68, NODATE);
            if (time < 0x258) no(0x007e86a6);
            let al = quarter(time);
            r.esi = t;
            for (;;) {
              F.b(0x20, al);
              if ((F.uw(0x2e) - F.uw(0x1e) || F.sw(0x2c) - F.sw(0x1c) || F.sb(0x30) - i8(al)) < 0) break;
              if (full()) break;
              tryDay();
              const f = c.A(DATE8, D, F.at(0x5c), 0x15);
              today(f);
              al = m.u8(u32(f + 8));
              F.w(0x5c, NODATE);
            }
          }
        }
        F.b(0x24, F.ub(0x24) - 1);
      } while (F.sb(0x24) >= 1);
      if (!full()) {                                                          // untested
        h('88fe');
        if (m.i8(u32(rules + 0x1e)) > 0) {
          m.w8(u32(rules + 0x1e), 0);
          c.A(0x007e82d0, t, rules);
        }
      }
      r.esi = days;
      const p = m.u32(u32(days + 4)), n = m.i8(u32(days + 8));
      if (p !== 0 && n >= 2) c.A(QSORT, null, p, n, 4, 0x007e2050);
    } finally { done(); }
  });
  // 007e8aa0 (thiscall on a stage; a day, a month, the years after, the time,
  // the hour's number, a mark; ret 0x18): a round on that day
  def(0x007e8aa0, 6, 'none', (R, t, day, month, year, time, hour, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), done = seh(R, E, 0x00a7c113);
    t = u32(t); time = u32(time);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: 0, ebp: u32(hour), esi: time, edi: t }), c = caller(R, S, r), D = F.at(0x10);
      noTime(F, 0x10);
      F.w(0x24, 0);
      if (i16(time) <= 0) no(0x007e8ae9);
      c.A(0x00995770, D, time, day, month, year, hour);
      c.A(0x009957d0, D, c.A(0x009761a0, u32(t + 0x20), c.A(0x00975ee0, D, u32(t + 0x18))));
      if (i16(time) < 0x258) no(0x007e8b42);
      r.esi = u32(i16(time) % 100);
      F.b(0x18, quarter(i16(time)));
      const p = c.A(NEW, null, 0x14);
      F.w(0x38, p);
      F.b(0x24, 1);
      if (p === 0) no(0x007e8ba5);
      const round = c.A(0x007e4860, p, D, u32(t + 8), kind, NONE), own = r.edi = m.u32(u32(t + 4));
      F.b(0x24, 0);
      c.X(u32(own + 0x48), 4, round);
    } finally { done(); }
  });
  // 007e8fe0 (thiscall on a rule; a number; ret 4): its number (+0x80); its
  // rounds put in order
  def(0x007e8fe0, 1, 'none', (R, t, v) => {
    const m = R.m, E = R.sp, L = u32(t + 0x48), n = () => m.i8(u32(L + 8));
    t = u32(t);
    save(R, E, 'edi');
    m.w32(u32(t + 0x80), v);
    if (n() === 0) return;                                                    // untested
    save(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: L, edi: t }), c = caller(R, u32(E - 8), r);
    if (m.u32(u32(L + 4)) !== 0 && n() >= 2) c.A(QSORT, null, m.u32(u32(L + 4)), n(), 4, 0x007e2050);
    const e = r.esi = c.X(L, 0x24, u8(n() - 1));
    if (i8(c.A(0x00976160, e)) >= 4) c.A(0x00976160, e);
  });
  // 007ea8d0 (thiscall on a stage; a match's kind; ret 4): one of the
  // stadiums of the stage's clubs (the second for 0x13): none kept yet: those
  // of all its clubs, each once, mixed, the first ones kept (+0x48)
  def(0x007ea8d0, 1, 'u32', (R, t, kind) => {
    const m = R.m, E = R.sp, T = u32((E - 4) & ~7), S = u32(T - 0x48);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, T, 0x00a7c1a8);
    try {
      save(R, u32(T - 0x3c), 'ebx', 'esi', 'edi');
      const F = frame(m, S), kept = u32(t + 0x48), CITY = 0x0074f9c0, MIX = F.at(0x28);
      const r = regs(R, { eax: u32(i8(kind) - 0x13), ebp: u32(E - 4), esi: t }), c = caller(R, S, r);
      F.b(0x14, i8(kind) === 0x13 ? 1 : 0);
      if (F.sb(0x14) < m.i8(u32(kept + 8))) { h('a912'); return c.X(kept, 0x24, F.d(0x14)); }
      F.w(0x2c, 0);
      F.b(0x30, 0);
      F.w(0x28, 0x00c26c20);
      F.b(0x34, 0);
      F.w(0x44, 0);
      F.b(0x10, 0);
      for (let i = 0; i < i8(c.X(t, 0x80));) {
        const club = r.edi = m.u32(c.X(t, 0x8c, F.d(0x10)));
        F.w(0x18, club);
        if (c.A(CITY, club) !== 0) {
          F.w(0x1c, c.A(CITY, club));
          F.w(0x20, 0x00c26be4);
          F.w(0x24, F.at(0x1c));
          let there = false;
          if (m.u32(u32(kept + 4)) !== 0) {                                   // (one kept already: untested)
            const last = m.i8(u32(kept + 8)) - 1;
            r.ebx = u32(last);
            for (let k = 0; k <= last && !there; k++) {
              r.edi = k;
              there = c.x(F.at(0x20), 0, u32(m.u32(u32(kept + 4)) + 4 * k)) !== 0;
            }
          }
          if (!there) {
            r.edi = club;
            const x = r.edi = c.A(CITY, club), cap = F.ub(0x34);
            if (F.ub(0x30) === cap) {
              F.b(0x34, cap + 0xa);
              F.w(0x2c, c.A(REALLOC, HEAP, F.d(0x2c), u32(4 * i8(cap + 0xa))));
            }
            m.w32(u32(F.d(0x2c) + 4 * F.sb(0x30)), x);
            F.b(0x30, F.ub(0x30) + 1);
          }
        }
        r.ebx = lo(r.ebx, ++i);
        F.b(0x10, i);
      }
      c.A(0x008a1bd0, MIX, 0, u32(F.sb(0x30) - 1));
      F.b(0x10, 0);
      if (F.sb(0x30) > 0) {
        r.edi = kept;
        r.ebx = m.u32(kept);
        c.X(kept, 4, c.X(MIX, 0x24, F.d(0x10)));
        if (m.i8(u32(kept + 8)) <= F.sb(0x14)) no(0x007eaa81);
      }
      if (F.sb(0x14) >= m.i8(u32(kept + 8))) no(0x007eab02);
      r.esi = kept;
      const x = c.X(kept, 0x24, F.d(0x14));
      r.edi = m.u32(0x00ab51dc);
      r.esi = x;
      const p = F.d(0x2c);
      F.w(0x28, 0x00c26c20);
      if (p !== 0) { c.A(FREE, null, p); F.w(0x2c, 0); }
      F.b(0x30, 0);
      F.b(0x34, 0);
      F.w(0x28, 0x00ae4f44);
      return x;
    } finally { done(); }
  });
  // 007eb340 (thiscall on a list of fixtures; how many clubs, how many rounds;
  // ret 8): by date, each given its round (+0x4a): a round is full when it has
  // half as many as there are clubs
  def(0x007eb340, 2, 'none', (R, t, clubs, rounds) => {
    const m = R.m, E = R.sp, T = u32((E - 4) & ~7), S = u32(T - 0x78);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, T, 0x00a7c220);
    try {
      save(R, u32(T - 0x6c), 'ebx', 'esi', 'edi');
      const F = frame(m, S), n = () => m.i32(u32(t + 8)), TEXT = F.at(0x40);
      const r = regs(R, { ebp: u32(E - 4), esi: 0, edi: t }), c = caller(R, S, r);
      F.w(0x10, t);
      F.w(0x5c, 0);
      F.b(0x60, 0);
      F.w(0x58, 0x00afc5b0);
      F.b(0x64, 0);
      F.b(0xf, div(i8(clubs), 2));
      F.w(0x74, 0);
      F.w(0x20, 0);
      F.b(0xe, 0);
      if (m.u32(u32(t + 4)) !== 0 && n() >= 2) c.A(QSORT, null, m.u32(u32(t + 4)), n(), 4, 0x007b2210);
      F.b(0xd, 0);
      // is the number at S + own among those of the round (its search object
      // at S + obj)
      const met = (v, own, obj, stop) => {
        if (obj === 0x30) { F.w(0x34, F.at(own)); F.w(own, v); F.w(0x30, 0x00ae2b30); } else {
          F.w(own, v); F.w(0x38, 0x00ae2b30); F.w(0x3c, F.at(own));
        }
        const p = F.d(0x5c);
        if (p === 0) return;
        const last = i8(r.ebx) - 1;
        F.w(0x28, last);
        r.edi = 0;
        if (last < 0) return;                                                 // untested
        F.w(0x14, p);
        for (let k = 0; k <= last; r.edi = ++k) {
          if (c.x(F.at(obj), 0, F.d(0x14)) !== 0) no(stop);
          F.w(0x14, F.d(0x14) + 4);
        }
      };
      const add = v => {
        m.w32(u32(F.d(0x5c) + 4 * i8(r.ebx)), v);
        r.ebx = lo(r.ebx, r.ebx + 1);
      };
      if (i8(rounds) > 0) {
        F.w(0x1c, 0);
        do {
          r.ebx = lo(r.ebx, 0);
          F.b(0xc, 0);
          F.b(0x60, 0);
          F.w(0x18, 0);
          for (let i = 0; i < n();) {
            const x = r.esi = c.X(t, 0x24, F.d(0x18));
            if (m.i8(u32(x + 0x4a)) <= -1) {
              const home = () => m.u32(u32(x + 0x10)), guest = () => m.u32(u32(x + 0x18));
              met(m.u32(u32(home() + 8)), 0x24, 0x30, 0x007eb46a);
              met(m.u32(u32(guest() + 8)), 0x2c, 0x38, 0x007eb4d9);
              r.edi = m.u32(u32(home() + 8));
              const cap = F.ub(0x64);
              if (u8(r.ebx) === cap) {
                F.b(0x64, cap + 0x1e);
                F.w(0x5c, c.A(REALLOC, HEAP, F.d(0x5c), u32(4 * i8(cap + 0x1e))));
              }
              add(m.u32(u32(home() + 8)));
              F.b(0x60, r.ebx);
              if (u8(r.ebx) === F.ub(0x64)) no(0x007eb52e);
              add(m.u32(u32(guest() + 8)));
              const done1 = r.edi = u32(F.d(0x20) + 1);
              F.b(0x60, r.ebx);
              m.w8(u32(x + 0x4a), F.ub(0xd));
              F.w(0x20, done1);
              // (a line of a log: the round, the two clubs)
              c.A(0x0097cd70, TEXT, 0x00c26ddc);
              r.edi = 0x00ab53f8;
              F.w(0x40, 0x00ab53f8);
              F.b(0x74, 1);
              c.A(0x00979560, TEXT, 1, F.d(0x1c), 0x00eeefe4);
              if (home() === 0) no(0x007eb5ae);
              c.A(0x00979650, TEXT, 1, u32(home() + 0xc), NONE);
              const g = guest();
              if (g === 0) no(0x007eb5ca);
              r.esi = u32(g + 0xc);
              c.A(0x00979650, TEXT, 2, u32(g + 0xc), NONE);
              F.b(0xc, F.ub(0xc) + 1);
              F.w(0x40, 0x00ab53f8);
              const full = F.ub(0xc) === F.ub(0xf);
              F.b(0x74, full ? 2 : 3);
              c.A(0x009c58d0, TEXT);
              F.b(0x74, 0);
              c.A(0x0097acb0, TEXT);
              r.edi = t;
              if (full) break;
            }
            F.w(0x18, ++i);
            if (i >= n()) no(0x007eb624);
          }
          if (F.ub(0xc) !== F.ub(0xf)) no(0x007eb65c);
          F.b(0xd, F.ub(0xd) + 1);
          F.w(0x1c, F.d(0x1c) + 1);
        } while (F.sb(0xd) < i8(rounds));
      }
      if (F.d(0x20) !== m.u32(u32(t + 8))) no(0x007eb70e);
      if (F.d(0x5c) !== 0) c.A(FREE, null, F.d(0x5c));
    } finally { done(); }
  });
  // 007ecc60 (cdecl; a stage, a month's name, a round's number, the numbers of
  // its other days, ended by -1): a round of the stage on the days the plan
  // has for it
  def(0x007ecc60, 5, 'none', (R, _, stage, what, first, ...more) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c), done = seh(R, E, 0x00a7c3b3), DAY_OF = 0x007cefd0;
    stage = u32(stage);
    try {
      save(R, u32(E - 0x40), 'ebx', 'esi', 'edi');
      const F = frame(m, S), r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      noTime(F, 0x34);
      F.w(0x48, 0);
      noTime(F, 0x28);
      let i = m.u32(u32(E + 0x10));
      r.esi = i;
      F.w(0x20, 0);
      F.b(0x24, 0);
      F.w(0x1c, 0x00c26e3c);
      F.b(0x48, 2);
      const plan = r.edi = m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8));
      F.w(0x14, plan);
      if (c.a(DAY_OF, plan, m.u32(u32(stage + 0x14)), what, first, F.at(0x34), F.at(0x18)) === 0) no(0x007ecd06);
      // the frame has one register more from here on (its offsets below are S's)
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      let ok = true;
      if (i !== NONE) {
        r.ebx = m.u32(0x00ab51d8);
        F.w(0x10, u32(E + 0x10));
        for (;;) {
          if (c.a(DAY_OF, r.edi, m.u32(u32(stage + 0x14)), what, i, F.at(0x28), F.at(0xf)) === 0) { ok = false; break; }   // untested
          const p = c.A(NEW, null, 4);
          r.ebp = p;
          m.w8(p, F.ub(0xf));
          m.w8(u32(p + 1), c.A(0x00975ee0, F.at(0x28), F.at(0x34)));
          const q = F.sb(0x30);
          if (q === 0) no(0x007ecd97);
          m.w16(u32(p + 2), (div(q - 1, 4) + 6) * 100 + ((q - 1) % 4) * 15);  // (a quarter below 1: untested)
          const old = r.edi = F.d(0x20), size = r.esi = u32(4 * i8(F.ub(0x24) + 1));
          const a = c.under([old, size], () => u32(R.realloc(old, size)));
          if (a === 0) no(0x007ecde3);
          F.w(0x20, a);
          m.w32(u32(a + 4 * F.sb(0x24)), p);
          const next = u32(F.d(0x10) + 4);
          i = r.esi = m.u32(next);
          F.b(0x24, F.ub(0x24) + 1);
          F.w(0x10, next);
          if (i === NONE) break;
          h('cd40');                                                          // untested
          r.edi = F.d(0x14);
        }
        if (ok) r.ebx = 0;
      }
      if (ok) {
        const p = c.A(NEW, null, 0x14);
        m.w32(u32(E + 0x10), p);
        F.b(0x48, 3);
        if (p === 0) no(0x007ece5c);
        const round = c.A(0x007e4860, p, F.at(0x34), F.at(0x1c), F.d(0x18), NONE);
        F.b(0x48, 2);
        c.X(u32(m.u32(u32(stage + 4)) + 0x48), 4, round);
      }
      F.b(0x48, 1);
      c.A(0x007ec810, F.at(0x1c));
    } finally { done(); }
  });

  // ---- days ------------------------------------------------------------------------------------------------------------

  // 00977360 / 009773a0 (thiscall on a date; a day of the week; ret 4): the
  // last such day up to it / the first one from it on
  def(0x00977360, 1, 'none', (R, t, day) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t })), now = c.A(0x00976090, t);
    if (u16(now) === u16(day)) return;
    const k = i8(now - day);
    putDay(m, u32(t + 4), c.A(0x009762d0, t, lo16(now, k < 0 ? i8(k + 7) : k)));
  });
  def(0x009773a0, 1, 'none', (R, t, day) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t })), now = c.A(0x00976090, t);
    if (u16(now) === u16(day)) return;
    const k = i8(day - now);
    putDay(m, u32(t + 4), c.A(0x009761a0, t, lo16(now, k < 0 ? i8(k + 7) : k)));   // (below 0: untested)
  });

  // ---- lists let go ----------------------------------------------------------------------------------------------------

  // 008222e0, 00822420 (thiscall): the destructors of two empty lists;
  // 00822680, 00822730: of what is derived from them (each thing let go, vf
  // 0x28 with its place, then the array); 00822510 (one's place; ret 4): one
  // thing let go; 00822830: a stage's rounds with both lists
  for (const [a, handler, own, base, stop] of [[0x008222e0, 0x00a7eb18, 0x00c297d4, 0x00c29614, 0x00822311],
    [0x00822420, 0x00a7eb38, 0x00c29804, 0x00c29640, 0x00822451]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, done = seh(R, E, handler);
      t = u32(t);
      try {
        m.w32(u32(E - 0x10), t);
        save(R, u32(E - 0x10), 'ebx', 'esi');
        m.w32(t, own);
        m.w32(u32(E - 4), 0);
        if (m.u32(u32(t + 4)) !== 0) no(stop);
        m.w8(u32(t + 8), 0);
        m.w32(t, base);
      } finally { done(); }
    });
  }
  for (const [a, handler, own, base] of [[0x00822680, 0x00a7eb58, 0x00c29834, 0x008222e0], [0x00822730, 0x00a7eb78, 0x00c29864, 0x00822420]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, S = u32(E - 0x14), done = seh(R, E, handler), arr = () => m.u32(u32(t + 4)), n = () => m.i8(u32(t + 8));
      t = u32(t);
      try {
        m.w32(u32(E - 0x10), t);
        save(R, u32(E - 0x10), 'esi');
        const r = regs(R, { esi: t }), c = caller(R, S, r);
        m.w32(t, own);
        m.w32(u32(E - 4), 0);
        if (arr() !== 0) {
          save(R, S, 'edi');
          if (n() > 0) {
            save(R, u32(S - 4), 'ebp');
            const { edi, ebp } = r;
            c.esp = u32(S - 8);
            for (let i = 0; i < n(); i++) {
              r.edi = i;
              r.ebp = 4 * i;
              c.X(t, 0x28, u32(arr() + 4 * i));
              m.w32(u32(arr() + 4 * i), 0);
            }
            r.edi = edi; r.ebp = ebp;
            c.esp = S;
          }
          if (arr() !== 0) { c.A(FREE, null, arr()); m.w32(u32(t + 4), 0); }
        }
        m.w8(u32(t + 8), 0);
        m.w32(u32(E - 4), NONE);
        c.A(base, t);
      } finally { done(); }
    });
  }
  def(0x00822510, 1, 'none', (R, _, at0) => {
    const p = R.m.u32(u32(at0));
    save(R, R.sp, 'esi');
    if (p === 0) return;
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: p }));
    c.A(0x00822530, p);
    c.A(DELETE, null, p);
  });
  def(0x00822530, 0, 'none', (R, t) => { R.m.w32(u32(t + 0xc), NODATE); R.m.w32(u32(t), NODATE); });
  def(0x00822830, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7ebb1);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      m.w32(u32(E - 4), 2);
      c.A(0x00822730, u32(t + 0x2c));
      m.w8(u32(E - 4), 1);
      c.A(0x00822680, u32(t + 0x20));
      m.w32(u32(t + 0x10), NODATE);
      m.w32(u32(t + 4), NODATE);
      return NODATE;
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewN9 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
