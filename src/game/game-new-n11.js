// W2C-N11: the days after a new game is made: friendlies and tours arranged
// (007f1e00 - 007f77a0), their fixtures put in, old men made young again (006525b0), ported
// from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 13).
//
// Conventions as in game-new-n9.js: a port is fn(R, ecx, ...stack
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

  // the branches taken (labels; read by src/test/game-new-n11.test.js)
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
    R.m.w32(u32(esp - 4), ra);
    saveReg(R, u32(esp - 8), 'ebp');
    return ftol(x);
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
  // a date emptied at S + o: no day, 1900
  const noDay = (F, o) => { F.w(o, NODATE); F.s(o + 6, 0x76c); F.s(o + 4, 0); };
  // the later of two (year without a sign, day with one): < 0, 0, > 0
  const cmp = (y1, d1, y2, d2) => u16(y1) - u16(y2) || i16(d1) - i16(d2);
  // two dates in memory (+4 the day, +6 the year)
  const cmpAt = (m, a, b) => cmp(m.u16(u32(a + 6)), m.u16(u32(a + 4)), m.u16(u32(b + 6)), m.u16(u32(b + 4)));
  const TODAY = 0x00d54f98, DB = 0x00d54ec8, BSEARCH = 0x00a400a6;
  const CLUBS = 0x00d54ef4, TEAMS = 0x00d54f2c, KINDS = 0x00d0d30c;
  const BYE = 0x00c27408;
  // 00a40140 atexit(fn), pushed at esp: the stand-ins keep nothing (gamevm.py)
  const atexit = (R, esp, fn) => { R.m.w32(u32(esp - 4), fn); R.m.u32(0x00f94ea8); };
  // the five kinds of competition whose clubs do not play one another
  const KIND5 = [0x322, 0x30d, 0x2f9, 0x2f7, 0x31b];

  // ---- small ones ---------------------------------------------------------------------------

  // 007f1b20 / 007f1b40 (cdecl; a kind of tour): 2 or 3; 1
  def(0x007f1b20, 1, 'u8', (R, _, k) => (u8(k) === 2 || u8(k) === 3 ? 1 : 0));
  def(0x007f1b40, 1, 'u32', (R, _, k) => (u8(k) === 1 ? 1 : 0));
  // 007f3200 (thiscall): a new tour (0x30 bytes)
  def(0x007f3200, 0, 'u32', (R, t) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    w(0xc, 0x00aca3cc); w(0x10, 0); b(0x14, 0);
    w(0x18, 0x00afc080); w(0x1c, 0); b(0x20, 0);
    w(4, 0); m.w16(u32(t + 8), 0);
    w(0, 0x00c275d0);
    w(0x28, NODATE); m.w16(u32(t + 0x2e), 0x76c); m.w16(u32(t + 0x2c), 0);
    return u32(t);
  });
  def(0x007f3240, 1, 'none', (R, t, v) => { R.m.w8(u32(t + 0x24), v); });
  // a date copied to where it is given back
  const giveDay = (m, out, e) => {
    m.w32(out, NODATE);
    m.w16(u32(out + 4), m.u16(u32(e + 4))); m.w16(u32(out + 6), m.u16(u32(e + 6)));
    return u32(out);
  };
  // 007f32f0 (thiscall on a tour; where to; ret 4): its day (+0x28)
  def(0x007f32f0, 1, 'u32', (R, t, out) => {
    R.m.w32(u32(R.sp - 4), 0);
    return giveDay(R.m, u32(out), u32(t + 0x28));
  });
  // 0080a980 / 0080a9d0 (thiscall on a tour of several days; where to; ret 4):
  // the first of its days, the last
  const dayOf = (stop, pick) => (R, t, out) => {
    const m = R.m, E = R.sp, n = m.u8(u32(t + 0x2c));
    out = u32(out);
    m.w32(u32(E - 4), 0);
    if (n === 0) { h(stop); m.w32(out, NODATE); m.w16(u32(out + 4), 0); m.w16(u32(out + 6), 0x76c); return out; }   // untested
    return giveDay(m, out, caller(R, u32(E - 4), regs(R, {})).X(u32(t + 0x24), 0x24, pick(n)));
  };
  def(0x0080a980, 1, 'u32', dayOf('a9b7', () => 0));
  def(0x0080a9d0, 1, 'u32', dayOf('aa0b', n => u8(n - 1)));
  // 007f34e0 (thiscall; a club; ret 4): a new record of a club that looks for
  // friendlies (0x3c bytes)
  def(0x007f34e0, 1, 'u32', (R, t, club) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v), s = (o, v) => m.w16(u32(t + o), v);
    w(8, NODATE); s(0xc, 0); s(0xe, 0x76c);
    w(0x10, NODATE); s(0x14, 0); s(0x16, 0x76c);
    w(0x1c, 0); w(0x20, 0); w(0x24, 0); b(0x18, 0);
    w(0x30, 0); b(0x34, 0); w(0x2c, 0x00c27450); b(0x38, 0);
    w(0, club); b(4, 0); w(0x28, 0);
    return u32(t);
  });
  // 0074f450 (thiscall on a club): its reputation (+0x48), of a club that
  // stands for a competition the first of that one's clubs'
  def(0x0074f450, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u32(u32(t + 0x20)) === 0) return m.u16(u32(t + 0x48));
    const comp = m.u32(u32(t + 0x1c)), n = comp === 0 ? 0 : m.i8(u32(comp + 0x60));
    if (n === 0) { h('f484'); return comp & 0xffff0000; }                     // untested
    if (n < 0) no(0x0074f47d);                                                // (it reads address 0x48 there)
    const p = caller(R, R.sp, regs(R, {})).X(u32(comp + 0x58), 0x24, 0);
    return lo16(p, m.u16(u32(p + 0x48)));
  });
  // 004ee3a0 (thiscall on an array of pointers; one, its place, a flag nobody
  // reads; ret 0xc): put there
  def(0x004ee3a0, 3, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    i = i16(i);
    if (i >= m.i16(u32(t + 8))) no(0x004ee3c0);
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v);
  });
  // 004fd100 (thiscall on an array of pointers; one, two bounds; ret 0xc): its
  // place there, -1 for none
  def(0x004fd100, 3, 'u32', (R, t, v, a, b) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), v);
    m.w32(u32(E - 8), 0x00af2fa4);
    return caller(R, u32(E - 8), regs(R, {})).A(0x004efe90, t, u32(E - 8), a, b);
  });
  // 0052a5b0 (thiscall on an array of bytes; how many, whether to empty the
  // new ones; ret 8): its block made as long
  def(0x0052a5b0, 2, 'none', (R, t, n, clear) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = i8(n);
    save(R, E, 'ebx', 'esi', 'edi');
    const old = m.u32(u32(t + 4)), c = caller(R, u32(E - 0xc), regs(R, { ebx: t, esi: u32(n), edi: old }));
    const p = c.A(0x00a3ff4c, null, old, u32(n));
    if (p === 0) no(0x0052a5cd);
    m.w32(u32(t + 4), p);
    if (u8(clear) !== 0) for (let i = m.i8(u32(t + 8)); i < n; i++) m.w8(u32(p + i), 0);
  });
  // 0052a570 (thiscall on an array of bytes; one; ret 4): put behind the last
  def(0x0052a570, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0052a5b0, t, u8(m.u8(u32(t + 8)) + 1), 0);
    const n = m.u8(u32(t + 8));
    m.w8(u32(m.u32(u32(t + 4)) + i8(n)), v);
    m.w8(u32(t + 8), n + 1);
    return u32(u8(n + 1) - 1);
  });
  // 0052a6a0 (thiscall on an array of bytes; one, its place, a flag nobody
  // reads; ret 0xc): put there, the array made longer
  def(0x0052a6a0, 3, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i8(i);
    save(R, E, 'ebx', 'esi');
    if (i >= m.i8(u32(t + 8))) {
      const r = regs(R, { esi: t });
      r.ebx = lo(r.ebx, i + 1);
      caller(R, u32(E - 8), r).A(0x0052a5b0, t, r.ebx, 1);
      m.w8(u32(m.u32(u32(t + 4)) + i), v);
      m.w8(u32(t + 8), i + 1);
      return;
    }
    h('a6ad');
    m.w8(u32(m.u32(u32(t + 4)) + i), v);
  });
  // 007f19e0 (cdecl, what qsort asks; Ghidra does not list it): records of
  // clubs by their competition's number, then the reputation, the higher first
  def(0x007f19e0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, E, 'ebx', 'edi');
    if (m.u32(a) === 0) { h('19f4'); return m.u32(b) !== 0 ? 1 : 0; }         // untested
    if (m.u32(b) === 0) { h('1a05'); return NONE; }                           // untested
    save(R, u32(E - 8), 'ebp', 'esi');
    const r = regs(R, { ebx: a, edi: b }), c = caller(R, u32(E - 0x10), r);
    const x = r.esi = c.A(0x0074d2f0, m.u32(a)), y = c.A(0x0074d2f0, m.u32(b));
    const k = r.ebp = c.X(y, 8), d = i32(c.X(x, 8) - k);
    return u32(d !== 0 ? d : m.i16(u32(m.u32(b) + 0x48)) - m.i16(u32(m.u32(a) + 0x48)));
  });
  // 007f1a80 (cdecl, what bsearch asks; Ghidra does not list it): pairs of
  // numbers (+4, +8)
  def(0x007f1a80, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, R.sp, 'esi');
    return u32(m.u32(u32(a + 4)) - m.u32(u32(b + 4))) || u32(m.u32(u32(a + 8)) - m.u32(u32(b + 8)));
  });

  // ---- taken down -------------------------------------------------------------------------------

  // an array at t (vftable, block +4): its block freed
  const freeAt = (m, c, a) => { const p = m.u32(a); if (p !== 0) { c.A(FREE, null, p); m.w32(a, 0); } };

  // 004880c0, 007f3ed0, 007f54c0 (thiscall on an array of pointers): its base
  // classes' ends; the block is gone by now
  def(0x004880c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a4a198);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi');
      m.w32(t, 0x00aec8d4);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) no(0x004880f1);
      m.w8(u32(t + 8), 0);
      m.w32(t, 0x00aec7c8);
    } finally { done(); }
  });
  def(0x007f3ed0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7cda8);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      m.w32(t, 0x00c274d8);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) no(0x007f3f01);
      m.w32(u32(t + 8), 0);
      m.w32(t, 0x00c27358);
    } finally { done(); }
  });
  def(0x007f54c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7ced8);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      m.w32(t, 0x00c276c8);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) no(0x007f54f1);
      m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - 0x18), regs(R, { ebp: 0, esi: t })).A(0x007f3ed0, t);
    } finally { done(); }
  });
  // the things of an array ended one after another (its vf 0x28), then the
  // block freed: esp before the first register is pushed
  function endAll(R, t, r, esp, n, wide) {
    const m = R.m, at0 = u32(t + 4);
    if (m.u32(at0) === 0) return;
    save(R, esp, 'edi');
    r.edi = 0;
    const c = caller(R, u32(esp - 4), r);
    if (n() > 0) {
      save(R, u32(esp - 4), wide);
      c.esp = u32(esp - 8);
      for (let i = 0; i < n(); r.edi = ++i) {
        r[wide] = 4 * i;
        c.X(t, 0x28, u32(m.u32(at0) + 4 * i));
        m.w32(u32(m.u32(at0) + 4 * i), 0);
      }
      c.esp = u32(esp - 4);
    }
    freeAt(m, c, at0);
  }
  // 007f5f90 (thiscall on an array of records of clubs): the records and it
  def(0x007f5f90, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7d018);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      m.w32(t, 0x00c277f0);
      m.w32(u32(E - 4), 0);
      const r = regs(R, { ebp: 0, esi: t });
      endAll(R, t, r, u32(E - 0x18), () => m.i32(u32(t + 8)), 'ebx');
      m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - 0x18), r).A(0x007f54c0, t);
    } finally { done(); }
  });
  // 00488750 (thiscall on an array of dates): the dates and it
  def(0x00488750, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a4a258);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      m.w32(t, 0x00aec930);
      m.w32(u32(E - 4), 0);
      const r = regs(R, { esi: t });
      endAll(R, t, r, u32(E - 0x14), () => m.i8(u32(t + 8)), 'ebp');
      m.w8(u32(t + 8), 0);
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - 0x14), r).A(0x004880c0, t);
    } finally { done(); }
  });
  // 00488200 (where a date's address is; ret 4): the date ended
  def(0x00488200, 1, 'none', (R, _, at0) => {
    const p = R.m.u32(u32(at0));
    if (p === 0) return;
    R.m.w32(p, NODATE);
    caller(R, R.sp, regs(R, {})).A(DELETE, null, p);
  });
  // 007f5860 (where a club's record is; ret 4): the record ended
  def(0x007f5860, 1, 'none', (R, _, at0) => {
    const E = R.sp, p = R.m.u32(u32(at0));
    save(R, E, 'esi', 'edi');
    if (p === 0) { h('5882'); return; }
    const c = caller(R, u32(E - 8), regs(R, { esi: p, edi: u32(at0) }));
    c.A(0x007f5890, p);
    c.A(DELETE, null, p);
    R.m.w32(u32(at0), 0);
  });
  // 007f5890 (thiscall on a club's record): its two lists
  def(0x007f5890, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7cf66);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      m.w32(u32(E - 4), 1);
      const c = caller(R, u32(E - 0x1c), regs(R, { ebx: 0, esi: t, edi: null }));
      m.w32(u32(t + 0x2c), 0x00c27450);
      if (m.u32(u32(t + 0x30)) !== 0) h('58cd');                              // untested
      freeAt(m, c, u32(t + 0x30));
      m.w8(u32(t + 0x34), 0); m.w8(u32(t + 0x38), 0);
      m.w32(u32(t + 0x2c), 0x00aca3cc);
      c.A(0x007f2f80, u32(t + 0x18));
      m.w32(u32(t + 0x10), NODATE); m.w32(u32(t + 8), NODATE);
    } finally { done(); }
  });
  // 007f2f80 (thiscall on a list of days): its nodes and their days
  def(0x007f2f80, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    let p = m.u32(u32(t + 4));
    if (p === 0) return;
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xc), r);
    do {
      r.esi = p; r.ebx = m.u32(u32(p + 4));
      const d = m.u32(p);
      if (d !== 0) { m.w32(d, NODATE); c.A(DELETE, null, d); }
      c.A(DELETE, null, p);
      p = r.ebx;
      m.w32(u32(t + 4), p);
    } while (p !== 0);
  });
  // 006a5060 (thiscall on an array of clubs): its block freed
  def(0x006a5060, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    m.w32(t, 0x00bfe4d4);
    freeAt(m, caller(R, u32(E - 8), regs(R, { esi: t, edi: 0 })), u32(t + 4));
    m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
    m.w32(t, 0x00af2bc0);
  });
  // 007f4460 (thiscall on a tour): its two arrays; 007f6260: a tour of several
  // days, its days first; 007f4440 / 007f6240: the same and its block (a
  // flag; ret 4)
  const endTour = (m, c, t) => {
    m.w32(t, 0x00c27598);
    m.w32(u32(t + 0x18), 0x00afc080);
    freeAt(m, c, u32(t + 0x1c));
    m.w8(u32(t + 0x20), 0);
    m.w32(u32(t + 0xc), 0x00aca3cc);
    freeAt(m, c, u32(t + 0x10));
    m.w8(u32(t + 0x14), 0);
  };
  def(0x007f4460, 0, 'none', (R, t) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    R.m.w32(u32(t + 0x28), NODATE);
    endTour(R.m, caller(R, u32(E - 0xc), regs(R, { ebx: 0, esi: t })), t);
  });
  def(0x007f6260, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7d098);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      m.w32(u32(E - 4), 0);
      const c = caller(R, u32(E - 0x1c), regs(R, { ebx: 0, esi: t }));
      c.A(0x00488750, u32(t + 0x24));
      endTour(m, c, t);
    } finally { done(); }
  });
  const deleting = end => (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(end, t);
    if ((flag & 1) !== 0) c.A(DELETE, null, t);
    return t;
  };
  def(0x007f4440, 1, 'u32', deleting(0x007f4460));
  def(0x007f6240, 1, 'u32', deleting(0x007f6260));

  // ---- a letter about a tour ---------------------------------------------------------------------

  // 0064a200 / 0064ae20 (thiscall): a new one, of two kinds; 0064a2a0: ended
  const letter = (a, b) => (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a68e5e);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t })), F = frame(m, t);
      c.A(0x0074b770, t);
      F.w(0, a); F.w(4, b);
      m.w32(u32(E - 4), 0);
      noDay(F, 0x28); noDay(F, 0x30);
      m.w8(u32(E - 4), 2);
      c.A(0x0097ac30, u32(t + 0x38));
      return t;
    } finally { done(); }
  };
  def(0x0064a200, 0, 'u32', letter(0x00bfaacc, 0x00bfaac0));
  def(0x0064ae20, 0, 'u32', letter(0x00bfaef4, 0x00bfaee8));
  def(0x0064a2a0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a68e5e);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 4), 2);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x0097acb0, u32(t + 0x38));
      m.w32(u32(t + 0x30), NODATE); m.w32(u32(t + 0x28), NODATE);
      m.w32(u32(t + 0xc), NODATE);
      m.w32(u32(t + 4), 0x00ab5e84);
      m.w32(t, 0x00ab534c);
      return NODATE;
    } finally { done(); }
  });
  // 005596d0 (thiscall on the letter; a stream; ret 4): written
  def(0x005596d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o)), b = o => m.u8(u32(t + o));
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x007388a0, DB, d(0x20), s, 0, 0) === 0) { h('96ef'); return 0; }                   // untested
    if (c.a(0x007388a0, DB, d(0x24), s, 0, 0) === 0) { h('96ef'); return 0; }                   // untested
    if (c.a(0x00974400, s, b(0x44)) === 0) { h('96ef'); return 0; }                             // untested
    if (c.x(u32(t + 0x28), 0xc, s) === 0) { h('96ef'); return 0; }                              // untested
    if (c.x(u32(t + 0x30), 0xc, s) === 0) { h('96ef'); return 0; }                              // untested
    if (c.a(0x00974400, s, b(0x45)) === 0) { h('96ef'); return 0; }                             // untested
    if (c.x(u32(t + 0x38), 4, s) === 0) { h('96ef'); return 0; }                                // untested
    return c.a(0x00974400, s, b(0x46)) !== 0 ? 1 : 0;
  });
  // 00559d80 (thiscall on the letter; the tour, which of its clubs, how; ret
  // 0xc): filled
  def(0x00559d80, 3, 'none', (R, t, tour, which, how) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), F = frame(m, S);
    t = u32(t); tour = u32(tour);
    const b = (o, v) => m.w8(u32(t + o), v), kind = () => m.u8(u32(t + 0x44));
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    b(0x46, which);
    const r = regs(R, { esi: t, edi: tour }), c = caller(R, S, r);
    b(0x44, c.X(tour, 0x18));
    F.b(0x1c, which);
    m.w32(u32(t + 0x20), m.u32(u32(tour + 4)));
    m.w32(u32(t + 0x24), c.X(u32(tour + 0xc), 0x24, F.d(0x1c)));
    const p = c.X(tour, 0x1c, F.at(0xc));
    r.ebx = lo(r.ebx, F.ub(0x20));
    putDay(m, u32(t + 0x34), p);
    b(0x45, how);
    putDay(m, u32(t + 0x2c), u32(t + 0x30));
    if ((c.a(0x007f1b20, null, kind())) !== 0) no(0x00559e00);
    if ((c.a(0x007f1b40, null, kind())) !== 0) {
      F.b(0x1c, m.u8(u32(t + 0x46)));
      putDay(m, u32(t + 0x2c), c.X(u32(tour + 0x24), 0x24, F.d(0x1c)));
      if (u8(how) === 0) { h('9e49'); b(0x1e, m.u8(u32(t + 0x1e)) | 8); b(0x1c, 0xfe); b(0x1d, 2); }   // untested
    }
  });

  // ---- how far apart two towns are ------------------------------------------------------------------

  // 00781960 (thiscall on a town; another; ret 4): in miles (+0x24, +0x28)
  def(0x00781960, 1, 'u32', (R, t, o) => {
    const m = R.m, d = (p, k) => m.u32(u32(p + k));
    return caller(R, R.sp, regs(R, {})).A(0x00781850, t, d(t, 0x24), d(t, 0x28), d(o, 0x24), d(o, 0x28));
  });
  // 00781850 (cdecl; two places in degrees, each a pair of floats), by the
  // haversine formula; 5000 when both numbers of a place are 0. The original
  // computes in x87 registers (_CIpow(x, 2.0), 00a40170, is x * x; _CIasin,
  // 00a4046e, of a float)
  def(0x00781850, 4, 'u32', (R, x) => {
    const m = R.m, E = R.sp, K = f64(m, 0x00c17660);
    const a = k => f32(m, E + 4 * k);
    const put = (at0, v) => { dv.setFloat32(0, v, true); m.w32(u32(at0), dv.getUint32(0, true)); return Math.fround(v); };
    m.w32(u32(E - 4), u32(x));
    if ((a(1) === 0 && a(2) === 0) || (a(3) === 0 && a(4) === 0)) { h('189d'); return 0x1388; }
    const lat1 = put(E + 4, a(1) * K), lat2 = put(E + 0xc, a(3) * K), lon2 = a(4) * K, lon1 = a(2) * K;
    const s = Math.sin((lon2 - lon1) * 0.5), n = Math.sin((lat2 - lat1) * 0.5);
    m.w32(u32(E - 8), 0x00781920);
    let v = Math.sqrt(Math.cos(lat1) * Math.cos(lat2) * (s * s) + n * n);
    if (v > 1) { h('1933'); v = 1; }                                          // untested
    v = put(E + 4, v);
    m.w32(u32(E - 8), 0x0078194c);
    const miles = 2 * Math.asin(v) * f32(m, 0x00c17658);
    saveReg(R, u32(E - 4), 'ebp');                                            // (_ftol, reached by a jump)
    return u32(ftol(miles));
  });

  // ---- free days ------------------------------------------------------------------------------------

  // 007f2fd0 (thiscall on a list of days; a day; ret 4): taken off; 1 when it
  // was there
  def(0x007f2fd0, 1, 'u8', (R, t, day) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a));
    t = u32(t); day = u32(day);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    let p = d(t + 4);
    while (p !== 0 && (d(d(p)) !== d(day) || d(d(p) + 4) !== d(day + 4))) { h('2ff0'); p = d(p + 4); }   // untested
    if (p === 0) { h('2ff7'); return 0; }                                     // untested
    const next = d(p + 4), prev = d(p + 8);
    if (p === d(t + 4)) m.w32(u32(t + 4), next); else { h('300d'); m.w32(u32(prev + 4), next); }   // untested
    if (p === d(t + 8)) { h('301b'); m.w32(u32(t + 8), prev); } else { h('3020'); m.w32(u32(d(p + 4) + 8), prev); }
    m.w8(t, m.u8(t) - 1);
    if (p === d(t + 0xc)) { h('302f'); m.w32(u32(t + 0xc), d(p + 4)); }       // untested
    const c = caller(R, u32(E - 0x10), regs(R, { ebx: p, ebp: 0 })), x = d(p);
    if (x !== 0) { m.w32(x, NODATE); c.A(DELETE, null, x); }
    c.A(DELETE, null, p);
    return 1;
  });
  // what is asked for (0x64 bytes at D) looked for among the matches
  const met = (c, plan, D) => {
    const a = [D, 0, 3, 0, 0];
    return c.a(0x007d90c0, c.under(a, () => c.A(0x007ce5c0, plan)), ...a);
  };
  // 007f20f0 (cdecl; a club's stadium, a day): is it free that day
  def(0x007f20f0, 2, 'u8', (R, _, ground, day) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a)), D = 0x00d55560, GUARD = 0x00d555c8, state = u32(E - 4);
    const done = seh(R, E, 0x00a7cc1c);
    day = u32(day);
    try {
      const c = caller(R, u32(E - 0xc), regs(R, {}));
      if ((m.u8(GUARD) & 1) === 0) {
        h('210e');
        m.w32(GUARD, d(GUARD) | 1);
        m.w32(state, 0);
        m.w32(0x00d555c4, c.A(PART, null, m.u8(KINDS)));
        m.w32(state, NONE);
      }
      if ((m.u8(GUARD) & 2) === 0) {
        m.w32(GUARD, d(GUARD) | 2);
        m.w32(state, 1);
        c.A(0x007b24f0, D);
        atexit(R, c.esp, 0x00ab18d0);
        m.w32(state, NONE);
      }
      m.w32(D + 0x10, 0); m.w32(D + 0x18, 0);
      m.w32(D + 8, ground);
      m.w16(D + 0x2a, m.u16(u32(day + 6))); m.w16(D + 0x28, m.u16(u32(day + 4))); m.w8(D + 0x2c, m.u8(u32(day + 8)));
      return met(c, d(d(0x00d555c4) + 8), D) === 0 ? 1 : 0;
    } finally { done(); }
  });
  // 007f3820 (thiscall on the friendlies; a club, a day, one not looked at; ret
  // 0xc): the one the club is in that day, 0 for none
  def(0x007f3820, 3, 'u32', (R, t, club, day, but) => {
    const m = R.m, E = R.sp, S = u32(((E - 4) & ~7) - 0x20);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, u32(S + 0xc), 'ebx', 'esi', 'edi');
    m.w32(u32(S + 0xc), t);
    const r = regs(R, { ebp: u32(E - 4), ebx: 0, edi: u32(day) }), c = caller(R, S, r);
    for (let i = 0; i < m.i16(u32(t + 0xc)); r.ebx = ++i) {
      r.esi = c.X(u32(t + 4), 0x24, i);
      if (r.esi !== u32(but)) no(0x007f385a);
    }
    return 0;
  });
  // 007f3910 (cdecl; a club, a day, the club's tour, a friendly not looked at,
  // its day): is the club free that day
  def(0x007f3910, 5, 'u8', (R, _, club, day, tour, but) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), F = frame(m, S), d = a => m.u32(u32(a));
    const D = 0x00d555e8, GUARD = 0x00d55650, state = u32(E - 4), kinds = () => m.u8(KINDS);
    const done = seh(R, E, 0x00a7cd1c);
    club = u32(club); day = u32(day);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, esi: NONE }), c = caller(R, S, r);
      F.w(0x10, 0);
      if ((m.u8(GUARD) & 1) === 0) {
        h('393e');
        m.w32(GUARD, d(GUARD) | 1);
        m.w32(state, 0);
        m.w32(0x00d5564c, c.A(PART, null, kinds()));
        m.w32(state, NONE);
      }
      if ((m.u8(GUARD) & 2) === 0) {
        m.w32(GUARD, d(GUARD) | 2);
        m.w32(state, 1);
        c.A(0x007b24f0, D);
        atexit(R, S, 0x00ab18c0);
        m.w32(state, NONE);
      }
      const k = m.u8(0x00d0d30a);
      c.A(PART, null, k);
      m.w32(D + 0x10, club); m.w32(D + 0x18, 0); m.w32(D + 8, 0);
      m.w16(D + 0x2a, m.u16(u32(day + 6))); m.w16(D + 0x28, m.u16(u32(day + 4)));
      const plan = c.under([k], () => c.A(PART, null, kinds()));
      m.w8(D + 0x2c, m.u8(u32(day + 8)));
      r.edi = day;
      const own = c.A(0x007ce610, d(plan + 8));
      r.ebx = u32(tour);
      m.w32(D + 4, d(own));
      if (u32(tour) !== 0) no(0x007f3a08);
      const plan2 = c.A(PART, null, kinds()), a = [club, day, but];
      if (c.A(0x007f3820, c.under(a, () => c.A(0x007ce610, d(plan2 + 8))), ...a) !== 0) no(0x007f3a7a);
      return met(c, d(d(0x00d5564c) + 8), D) === 0 ? 1 : 0;
    } finally { done(); }
  });
  // 007f3b10 (thiscall on a club's record; a day, whether its stadium is asked
  // too; ret 8): is it free, no friendly within three days
  def(0x007f3b10, 2, 'u8', (R, t, day, home) => {
    const m = R.m, E = R.sp, S = u32(E - 0x94), F = frame(m, S), d = a => m.u32(u32(a)), state = u32(E - 4), GUARD = 0x00d55658;
    const done = seh(R, E, 0x00a7cd56);
    t = u32(t); day = u32(day);
    try {
      save(R, u32(E - 0x84), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      F.w(0x10, t);
      if ((m.u8(GUARD) & 1) === 0) {
        h('3b39');
        m.w32(GUARD, d(GUARD) | 1);
        m.w32(state, 0);
        m.w32(0x00d55654, c.A(PART, null, m.u8(KINDS)));
        m.w32(state, NONE);
      }
      c.A(0x007ce5c0, d(d(0x00d55654) + 8));
      c.A(0x007b24f0, F.at(0x24));
      r.edi = day;
      m.w32(state, 1);
      let p = c.A(0x009762d0, day, 3);
      const from = [m.u16(u32(p + 6)), m.u16(u32(p + 4))];
      r.ebx = lo16(r.ebx, from[1]); r.ebp = lo16(r.ebp, from[0]); r.esi = NODATE;
      F.w(0x1c, NODATE); F.s(0x20, from[1]); F.s(0x22, from[0]);
      m.w8(state, 2);
      p = c.A(0x009761a0, day, 3);
      const to = [m.u16(u32(p + 6)), m.u16(u32(p + 4))];
      F.w(0x14, NODATE); F.s(0x18, to[1]); F.s(0x1a, to[0]);
      const list = r.esi = u32(t + 0x18);
      m.w8(state, 3);
      m.w32(u32(list + 0xc), d(t + 0x1c));
      for (let q; (q = d(list + 0xc)) !== 0;) {
        const x = d(q);
        m.w32(u32(list + 0xc), d(q + 4));
        if (x === 0) { h('3c05'); break; }                                    // untested
        const on = [m.u16(u32(x + 6)), m.u16(u32(x + 4))];
        if (cmp(...on, ...from) > 0 && cmp(...on, ...to) < 0) { h('3c39'); return 0; }
      }
      const club = d(t);
      F.w(0x34, club);
      F.w(0x3c, 0);
      if (u8(home) !== 0) F.w(0x2c, c.A(0x0074f9c0, club)); else { h('3c65'); F.w(0x2c, 0); }
      c.A(0x009957d0, F.at(0x48), day);
      if (met(c, d(d(0x00d55654) + 8), F.at(0x24)) !== 0) {
        h('3c9d');   // untested
        c.A(0x007f3060, list, F.at(0x48), 1);
        return 0;
      }
      return 1;
    } finally { done(); }
  });
  // 007f5230 (cdecl; two days, a club, its opponents, where the one that is not
  // free goes, a kind of tour, whether at the club's own ground, its tour, a
  // friendly not looked at, its day): are they all free on every day
  def(0x007f5230, 10, 'u8', (R, _, a, z, club, list, out, kind, home, tour, but, when) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), F = frame(m, S), D = F.at(0x14);
    const done = seh(R, E, 0x00a7ce98);
    z = u32(z); club = u32(club); list = u32(list); out = u32(out);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      noTime(F, 0x14);
      m.w32(out, 0);
      m.w32(u32(E - 4), 0);
      c.A(0x009957d0, D, a);
      r.ebp = u32(when); r.edi = list;
      // a club without a stadium, or with one free that day
      const ground = x => c.A(0x0074f9c0, x) === 0
        || c.a(0x007f20f0, null, c.under([D], () => c.A(0x0074f9c0, x)), D) !== 0;
      while (cmpAt(m, D, z) <= 0) {
        r.esi = club;
        if (u8(home) !== 0 && !ground(club)) { h('53df'); return 0; }         // untested
        if (c.a(0x007f3910, null, club, D, tour, but, when) === 0) { h('53be'); m.w32(out, club); return 0; }   // untested
        let i = 0;
        r.ebx = lo(r.ebx, 0);
        F.b(0x10, 0);
        for (; i < m.i8(u32(list + 8)); r.ebx = lo(r.ebx, ++i), F.b(0x10, i)) {
          const x = r.esi = c.X(list, 0x24, F.d(0x10));
          if (x === 0) { h('53df'); return 0; }                               // untested
          if (u8(kind) === 1) { h('532f'); break; }
          if (c.a(0x007f3910, null, x, D, 0, but, when) === 0) { h('53d9'); m.w32(out, x); return 0; }   // untested
          if (u8(home) === 0 && !ground(x)) { h('53df'); return 0; }          // untested
        }
        const p = c.A(0x00995c20, D, F.at(0x20), 1);
        putDay(m, F.at(0x18), p);
        F.b(0x1c, m.u8(u32(p + 8)));
        F.w(0x20, NODATE);
      }
      return 1;
    } finally { done(); }
  });
  // 007f5be0 (cdecl; a tour, where the club that is not free goes, a friendly
  // not looked at): is everybody free for it
  def(0x007f5be0, 3, 'u8', (R, _, tour, out, but) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S);
    const done = seh(R, E, 0x00a7cfc0);
    tour = u32(tour);
    try {
      save(R, u32(E - 0x1c), 'esi');
      const c = caller(R, S, regs(R, { esi: tour }));
      c.X(tour, 0x1c, F.at(0xc));
      m.w32(u32(E - 4), 0);
      c.X(tour, 0x20, F.at(4));
      m.w8(u32(E - 4), 1);
      F.b(0x24, 1);
      if (c.x(tour, 0x18) === 1 || (c.x(tour, 0x18) === 0 && m.u8(u32(tour + 0x24)) === 0)) { h('5c44'); F.b(0x24, 0); }
      const rest = [F.d(0x24), 0, tour, but], kind = lo(m.u32(tour), c.under(rest, () => c.X(tour, 0x18)));   // (it sets al only: the vftable's upper bytes stay)
      return c.a(0x007f5230, null, F.at(0xc), F.at(4), m.u32(u32(tour + 4)), u32(tour + 0xc), out, kind, ...rest);
    } finally { done(); }
  });

  // ---- the friendlies arranged ------------------------------------------------------------------------

  // 00809f50 (cdecl; a day of the week, the home club): the time its division
  // plays that day
  def(0x00809f50, 2, 'u16', (R, _, day, club) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: club })), comp = () => c.A(0x0074d2f0, club);
    if (club !== 0 && comp() !== 0 && c.X(comp(), 0x20, 1) !== 0 && m.u32(u32(c.X(comp(), 0x20, 1) + 0x28)) !== 0)
      return c.A(0x007a6590, m.u32(u32(c.X(comp(), 0x20, 1) + 0x28)), day);
    h('9fb0');                                                                // untested
    return u16(day) === 7 || u16(day) === 1 ? 0x78a : 0x5dc;
  });
  // 0080a110 (cdecl; a day, two clubs, which tour, which year): their friendly
  // made, unless the day is over
  def(0x0080a110, 5, 'u32', (R, _, day, home, away, tour, v) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7dd1b);
    day = u32(day); home = u32(home); away = u32(away);
    try {
      save(R, u32(E - 0x14), 'ebx', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      F.w(0xc, c.A(0x007ce5c0, d(c.A(PART, null, m.u8(KINDS)) + 8)));
      const kind = r.edi = c.A(0x007f1790), stage = c.A(0x008b24f0);
      r.ebx = day;
      F.w(8, stage);
      if (cmpAt(m, day, TODAY) <= 0) {
        h('a24d');   // untested
        return m.u16(u32(day + 6)) === m.u16(YEAR) ? lo16(stage, m.u16(u32(day + 6)) & 0xff00) : lo16(stage, m.u16(u32(day + 6)));
      }
      save(R, S, 'esi');
      c.esp = u32(S - 4);
      const got = c.A(NEW, null, 0x64);
      F.w(0x20, got);
      m.w32(u32(E - 4), 0);
      const x = r.esi = got === 0 ? 0 : c.A(0x007b24f0, got);
      m.w32(u32(E - 4), NONE);
      if (x === 0) return 0;                                                  // untested
      save(R, u32(S - 4), 'ebp');
      c.esp = u32(S - 8);
      const to = u32(x + 0x24);
      c.A(0x007b1650, x);
      r.edi = to;
      m.w32(u32(x + 4), d(kind));
      c.A(0x009957d0, to, day);
      r.ebx = home; r.ebp = away;
      m.w8(u32(x + 0x4f), 1);
      m.w16(u32(x + 0x4c), tour);
      m.w32(u32(x + 0x10), home); m.w32(u32(x + 0x18), away);
      const ground = c.A(0x0074f9c0, home);
      m.w16(u32(x + 0x60), v);
      m.w32(u32(x + 8), ground);
      m.w8(u32(x + 0x50), d(home + 0x1c) !== d(away + 0x1c) ? 0x12 : 0x17);
      c.A(0x008b41e0, F.d(8), x, 1);
      const club = d(x + 0x10), week = c.under([club], () => c.A(0x00976090, to));
      c.A(0x00616590, to, c.A(0x00809f50, null, week, club));
      return c.A(0x007da4a0, F.d(0xc), x, 5);
    } finally { done(); }
  });
  // 008b2510 (thiscall on a stage nobody reads; a match, a draw; ret 8): the
  // match's weight there, by how great the visitors and the home country are
  def(0x008b2510, 2, 'u32', (R, _, x, g) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a));
    x = u32(x);
    save(R, E, 'ebx', 'esi', 'edi');
    const away = d(x + 0x18), home = d(x + 0x10), r = regs(R, { esi: away, edi: home }), c = caller(R, u32(E - 0xc), r);
    const own = c.x(d(x + 4), 0x58) === 0 && d(home + 0x20) === 0;
    let k = 4;
    if (own) k = m.i16(u32(away + 0x48)) > 0x1f40 ? 2 : 3;
    else if (m.i16(u32(c.A(0x0074d2f0, home) + 0xbc)) < 0x1770) k = 3;
    h('2510:' + k);
    r.ebx = lo(r.ebx, k);
    const v = m.i8(u32(u32(g) + 0x48));
    // what the draw leaves below its entry (00982720 calls 00a40530 with twice
    // its limit): 007f18a0's news later has a byte of it it never sets (+0x1d)
    const draw = n => {
      const got = c.A(RAND, RNG, n), at0 = u32(c.esp - 8);
      m.w32(u32(at0 - 4), 0); m.w32(u32(at0 - 8), 2 * n); m.w32(u32(at0 - 0xc), 0);
      return got;
    };
    if (v === 0) { h('256d'); return 1; }
    if (v === k) { h('257c'); return u32(draw(0x3e8) + 0x2328); }
    if (v + 1 === k) { h('25a6'); return u32(draw(0x3e8) + 0x1f40); }
    if (v < k) { h('25bf'); return u32(draw(0x3e8) + 0x1b58); }
    h('25d4');
    return draw(0xfa0);
  });
  // 007f2860 (thiscall on the friendlies; two competitions; ret 8): what is
  // kept of the two (+0x54, by their numbers), 0 for nothing
  def(0x007f2860, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10), F = frame(m, S);
    t = u32(t);
    save(R, u32(E - 0xc), 'esi');
    const c = caller(R, S, regs(R, { esi: t }));
    F.w(8, c.X(a, 8));
    F.w(0xc, c.X(b, 8));
    F.w(0x14, F.at(4));
    F.s(4, 0);
    if (m.u8(u32(t + 0x60)) !== 0) no(0x007f2896);
    const p = m.u32(u32(t + 0x54));
    if (p === 0) { h('28eb'); return 0; }   // untested
    const x = c.A(BSEARCH, null, F.at(0x14), p, u32(m.i16(u32(t + 0x58))), 4, 0x007f1a80);
    if (x !== 0) { h('28e2'); return m.u32(x); }                              // untested
    return 0;
  });
  // 007f35a0 (thiscall on the friendlies; two clubs; ret 8): may they meet
  def(0x007f35a0, 2, 'u8', (R, t, one, two) => {
    const m = R.m, E = R.sp;
    t = u32(t); one = u32(one); two = u32(two);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: one }), c = caller(R, u32(E - 0x14), r);
    const a = c.A(0x0074d2f0, one);
    r.edi = a; r.ebp = two;
    const b = c.A(0x0074d2f0, two);
    r.esi = b;
    const level = x => m.i16(u32(x + 0xbc)), top = x => m.u8(u32(x + 0xa4)) === 1, land = x => m.u32(u32(x + 0x88));
    if (c.a(0x0074ecc0, one, two) !== 0) return 0;
    r.ebx = lo(one, 1);
    if (level(a) < 0x1388 && !top(a)) { h('35e9'); return 0; }
    if (level(b) < 0x1388 && !top(b) && land(a) !== land(b)) { h('360c'); return 0; }
    if (c.A(0x007f2860, t, a, b) !== 0) { h('361f'); return 0; }              // untested
    if (c.X(a, 8) === 0x307 && land(b) !== land(a)) { h('363f'); return 0; }   // untested
    c.X(b, 8);
    if (level(a) < 5 || level(b) < 5) no(0x007f3663);
    if (c.X(a, 8) === 0x17b && c.X(land(b), 8) === 4 && level(b) < 0xa) no(0x007f3695);
    if ((c.X(a, 8) === 0x59b || c.X(b, 8) === 0x59b || c.X(a, 8) === 0x59e || c.X(b, 8) === 0x59e) && land(a) === land(b)) { h('36dd'); return 0; }
    return 1;
  });
  // 007f4570 (thiscall on the friendlies; a day; ret 4): clubs without a match
  // four days around it drawn in pairs, their friendlies made; or, for a
  // country with a match of its own then, nothing
  def(0x007f4570, 1, 'none', (R, t, day) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7ce58);
    t = u32(t); day = u32(day);
    try {
      save(R, u32(E - 0x40), 'ebx', 'ebp');
      F.w(0x18, t);
      save(R, u32(E - 0x48), 'esi', 'edi');
      const n = d(d(d(CLUBS)) + 8) | 0, r = regs(R, { edi: u32(n) }), c = caller(R, S, r), L = F.at(0x34);
      F.w(0x14, n);
      F.w(0x10, c.A(0x00428120));
      r.ebp = 0;
      noTime(F, 0x28);
      F.w(0x4c, 0);
      noTime(F, 0x1c);
      F.w(0x38, 0); F.s(0x3c, 0); F.w(0x34, 0x00bfe4d4); F.s(0x40, 0);
      r.esi = day;
      F.b(0x4c, 2);
      c.A(0x009957d0, F.at(0x28), c.A(0x009762d0, day, 4));
      c.A(0x009957d0, F.at(0x1c), c.A(0x009762d0, day, 4));
      for (let i = r.ebx = 0; i < n; r.ebx = ++i) {
        const all = d(CLUBS);
        if (i < (d(all + 0x14) | 0)) h('4644');                               // untested
        const q = i < (d(all + 0x14) | 0) ? u32(all + 0xc) : d(all);
        if (i >= (d(all + 0x14) | 0) && i >= (d(q + 8) | 0)) no(0x007f465f);
        const x = r.esi = c.X(q, 0x24, i);
        if (d(x + 0x88) === 0) continue;
        if (m.u8(u32(x + 0xa4)) === 3 && c.A(RAND, RNG, 3) !== 0) { h('4745'); continue; }
        if (m.i8(u32(x + 0x60)) > 0) r.ebp = c.X(u32(x + 0x58), 0x24, 0); else h('469f');   // untested
        const club = r.ebp, f = c.A(0x007d9ec0, F.d(0x10), F.at(0x28), F.at(0x1c), 0, 0, club, 0, NONE, NONE);
        r.edi = f;
        if (f !== 0) {
          h('46c3');
          c.A(0x004684b0, f);
          c.A(DELETE, null, f);
          r.ebp = 0;
          continue;
        }
        if (m.u8(u32(d(x + 0x88) + 0x5c)) !== 0) {
          const a = [F.at(0x28), F.at(0x1c), x, 0];
          const g = c.A(0x007d0010, c.under(a, () => c.A(0x007ce2b0)), ...a);
          r.esi = g;
          if (g !== 0) {
            h('47bf');
            c.A(0x00724ea0, g);
            c.A(DELETE, null, g);
            c.A(0x006a5060, L);
            return;
          }
        }
        if (F.uw(0x3c) === F.uw(0x40)) {
          F.s(0x40, F.uw(0x40) + 1);
          F.w(0x38, c.A(REALLOC, HEAP, F.d(0x38), u32(4 * F.sw(0x40))));
        }
        m.w32(u32(F.d(0x38) + 4 * F.sw(0x3c)), club);
        F.s(0x3c, F.uw(0x3c) + 1);
        r.ebp = 0;
      }
      c.A(0x006a4bb0, L, 0, u32(F.sw(0x3c) - 1));
      const count = () => F.sw(0x3c);
      for (let i = r.ebx = 0; i < count(); r.ebx = ++i) {
        const x = r.ebp = c.X(L, 0x24, i);
        if (x === 0) continue;
        for (let j = r.edi = i + 1; i16(j) < count(); r.edi = ++j) {
          const y = r.esi = c.X(L, 0x24, j);
          if (y === 0 || c.a(0x007f35a0, F.d(0x18), x, y) === 0) continue;
          c.A(0x0080a110, null, F.d(0x54), x, y, 0, NONE);
          c.A(0x004ee3a0, L, 0, i, 1);
          c.A(0x004ee3a0, L, 0, j, 1);
          break;
        }
      }
      r.ebp = 0; r.esi = null;
      F.w(0x34, 0x00bfe4d4);
      freeAt(m, c, F.at(0x38));
      F.s(0x3c, 0); F.s(0x40, 0);
      F.w(0x34, 0x00af2bc0);
    } finally { done(); }
  });
  // 007f5920 (thiscall on the friendlies): the days up to 300 on looked at,
  // 007f4570 for each one that is kept for friendlies
  def(0x007f5920, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7cf80);
    t = u32(t);
    try {
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      noDay(F, 0x1c);
      F.w(0x44, 0);
      noTime(F, 0x24);
      F.b(0x44, 1);
      F.w(0x18, c.A(0x007ce2b0));
      const part = c.A(PART, null, m.u8(0x00d0d309));
      r.ebp = part;
      putDay(m, F.at(0x20), c.A(0x00995c20, TODAY, F.at(0x30), 0x12c));
      const from = r.esi = u32(t + 0x48);
      if (cmpAt(m, from, TODAY) < 0) { h('59de'); putDay(m, u32(from + 4), TODAY); }
      const first = r.ebx = c.A(0x004357a0, part);
      let p = c.A(0x009761a0, from, 5);
      if (cmpAt(m, p, first) < 0) {
        h('5a1c');
        p = c.A(0x009761a0, c.under([5], () => c.A(0x004357a0, part)), 5);
        putDay(m, u32(from + 4), p);
      }
      r.ebp = 0;
      F.w(0x14, 0);
      let i = 0;
      for (; i16(i) < m.i16(u32(t + 0x40)); F.w(0x14, ++i)) {
        r.ebp = F.d(0x14);
        c.X(u32(t + 0x38), 0x24, F.d(0x14));
        r.ebp = u32(i16(i));
        for (let y = -1; y < 1; y++) {
          r.ebx = lo(r.ebx, y);
          m.w16(u32(d(t) + 0x7c), y + m.u16(YEAR));
          c.A(0x007cefd0, F.d(0x18), d(t), r.ebp, NONE, F.at(0x24), F.at(0x13));
          if (cmpAt(m, F.at(0x24), from) < 0 || cmpAt(m, F.at(0x24), F.at(0x1c)) > 0) continue;
          c.A(0x007f4570, t, F.at(0x24));
        }
      }
      m.w16(u32(from + 4), F.uw(0x20)); m.w16(u32(from + 6), F.uw(0x22));
      return lo16(i, F.uw(0x22));
    } finally { done(); }
  });
  // 007f6d60 (thiscall on the friendlies; a competition; ret 4): its clubs that
  // look for friendlies before its season, or after it when the season has
  // begun less than 140 days short of a year ago: the greater ones first, 60
  // of each half at most
  def(0x007f6d60, 1, 'none', (R, t, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), F = frame(m, S), d = a => m.u32(u32(a)), state = u32(E - 4);
    const done = seh(R, E, 0x00a7d1d8);
    t = u32(t); comp = u32(comp);
    try {
      save(R, u32(E - 0x50), 'ebx');
      F.w(0xc, t);
      save(R, u32(E - 0x54), 'ebp', 'esi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r), SMALL = F.at(0x30), GREAT = F.at(0x40);
      noDay(F, 0x18);
      m.w32(state, 0);
      noDay(F, 0x20); noDay(F, 0x28);
      for (const L of [0x40, 0x30]) { F.w(L + 4, 0); F.w(L + 8, 0); F.w(L + 0xc, 0); F.w(L, 0x00c277f0); }
      r.esi = comp;
      m.w8(state, 4);
      const end = () => {
        m.w8(state, 3);
        c.A(0x007f5f90, SMALL);
        m.w8(state, 2);
        c.A(0x007f5f90, GREAT);
      };
      const its = r.ebp = c.X(comp, 0x20, 1);
      if (its === 0) { h('6e65'); return end(); }   // untested
      putDay(m, F.at(0x1c), c.A(0x004028a0, its, F.at(0x10)));
      if (cmpAt(m, F.at(0x18), TODAY) < 0) {
        h('6e30');
        putDay(m, F.at(0x1c), c.A(0x009761a0, F.at(0x18), 0x16c));
        if ((c.A(0x00975ee0, F.at(0x18), TODAY) | 0) >= 0x8c) { h('6e65:far'); return end(); }
      } else if (m.u8(u32(its + 0x14)) !== 0) {
        h('6e9a');                                                            // untested
        if (m.u16(u32(d(its + 0x28) + 8)) > F.uw(0x1e)) return end();
      }
      const least = m.i8(u32(d(its + 0x28) + 0x14));
      if (least < 0x1c) h('6eb2');                                            // untested
      const before = least >= 0x1c ? 0x1c : u16(least);
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      putDay(m, F.at(0x24), c.A(0x009762d0, F.at(0x18), before));
      const n = () => d(d(d(TEAMS)) + 8) | 0;
      F.w(0x10, 0);
      for (let i = 0; i < n(); F.w(0x10, ++i)) {
        const club = r.edi = c.A(0x00732240, DB, i);
        r.esi = comp;
        if (m.u8(u32(club + 0x24)) === 1) continue;
        if (c.A(0x0074d2f0, club) !== comp) continue;
        if (d(club + 0x20) !== 0) {
          if (i16(c.X(d(club + 0x1c), 0x38)) <= 0x1770) { h('6f28'); continue; }
          const k = d(club + 0x20);
          if (k !== 1 && k !== 0xa) { h('6f39'); continue; }
        }
        const p = c.A(NEW, null, 0x3c);
        if (p === 0) no(0x007f6f59);
        const x = r.esi = c.A(0x007f34e0, p, club);
        putDay(m, u32(x + 0xc), F.at(0x20));
        putDay(m, u32(x + 0x14), c.A(0x009762d0, F.at(0x18), 5));
        if (m.u8(u32(its + 0x14)) === 0) c.A(0x0073a7f0, m.i16(u32(club + 0x48)) <= 0x7d0 ? SMALL : GREAT, x);
        else {
          const who = d(club + 0x30);
          if (who !== 0 && c.x(who, 0x1c, 1) !== 0) {
            h('6fae');
            r.edi = t;
            c.X(u32(t + 0x14), 4, x);
            m.w8(u32(t + 0x24), 1);
          } else { h('6fc2'); c.A(0x0073a7f0, SMALL, x); }
        }
      }
      r.edi = null;                                                           // (the library's qsort)
      const sort = (p, k) => { if (p !== 0 && (k | 0) >= 2) c.A(QSORT, null, p, k, 4, 0x007f19e0); };
      sort(F.d(0x34), F.d(0x38));
      if (F.d(0x48) !== 0) c.A(0x0067d560, GREAT, NONE, NONE);
      for (const L of [0x40, 0x30]) {
        let i = r.esi = 0;
        do {
          if (i >= (F.d(L + 8) | 0)) break;
          c.X(u32(t + 0x14), 4, c.X(F.at(L), 0x24, i));
          c.A(0x0073a6d0, F.at(L), 0, i, 0);
          r.esi = ++i;
        } while (i < 0x3c);
      }
      sort(d(t + 0x18), d(t + 0x1c));
      end();
    } finally { done(); }
  });

  // ---- a friendly's other club, a tour's ---------------------------------------------------------------

  // 007f1e00 (thiscall; a club, the competitions, the numbers' source; ret
  // 0xc): a competition from abroad whose club may ask it for a tour, tried
  // twenty times
  def(0x007f1e00, 3, 'u32', (R, _, club, list, rng) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a)), I = u32(E + 4);
    club = u32(club); list = u32(list);
    save(R, E, 'esi');
    const level = () => m.i16(u32(club + 0x48));
    if (level() < 0x1770) { h('1e0d'); return 0; }   // untested
    save(R, u32(E - 4), 'ebx');
    if (m.u16(u32(list + 8)) === 0) return 0;
    save(R, u32(E - 8), 'ebp', 'edi');
    m.w8(I, 0);
    const r = regs(R, { esi: club, ebx: list }), c = caller(R, u32(E - 0x10), r);
    const own = () => c.A(0x0074d2f0, club);
    for (let i = 0; i < 0x14; m.w8(I, ++i)) {
      const x = r.edi = c.X(list, 0x24, c.A(RAND, rng, u32(m.i16(u32(list + 8)))));
      const who = d(club + 0x30), comp = () => d(x);
      if ((who === 0 || c.x(who, 0x1c, 1) === 0) && m.u8(u32(comp() + 0xbf)) === 0) continue;
      const it = r.ebp = comp();
      if (own() === it) { h('2037'); return 0; }   // untested
      if (KIND5.some((k, j) => c.X(j === 0 ? it : comp(), 8) === k)) {
        h('1ec2');
        if (KIND5.some(k => c.X(own(), 8) === k)) { h('1ec2:both'); continue; }   // untested
      }
      const land = () => d(own() + 0x8c);
      if (c.X(comp(), 8) === 0x307 || c.X(comp(), 8) === 0x186) {
        h('1fa4');                                                            // untested
        if (land() !== 0 && c.X(land(), 8) === 7) continue;
      } else if (d(comp() + 0x8c) !== 0 && c.X(d(comp() + 0x8c), 8) === 7) {
        h('1f71');                                                            // untested
        if (c.X(own(), 8) === 0x307 || c.X(own(), 8) === 0x186) continue;
      }
      r.ebp = d(comp() + 0x8c);
      if (land() === r.ebp) { h('1fe1'); return x; }   // untested
      if (level() < 0x1770) continue;
      const k = m.i8(u32(comp() + 0xa4));
      if (k === 3) { h('1ffd'); continue; }   // untested
      if (k === 2 && level() > 0x1b58) { h('2006'); continue; }
      r.ebp = d(comp() + 0x88);
      if (d(own() + 0x88) === r.ebp) { h('201b'); return x; }
      if (level() >= 0x2134) { h('2023'); return x; }
    }
    return 0;
  });
  // 007f4880 (thiscall on the friendlies; a club's record, a day, which third
  // of its friendlies, the numbers' source, bounds in the list or 0; ret 0x14):
  // the record of a club to play that day, taken from the lists of both
  def(0x007f4880, 5, 'u32', (R, t, rec, day, third, rng, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S), d = a => m.u32(u32(a));
    t = u32(t); rec = u32(rec); day = u32(day); part = u32(part);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: part, edi: rec }), c = caller(R, S, r);
    if (part !== 0) F.b(0x24, 0x1e);
    else {
      const k = m.i8(u32(rec + 4)), n = (0x32 - k * k) * 2;
      if (n < 0x14) h('48b3');                                                // untested
      F.b(0x24, n < 0x14 ? 0x14 : n);
    }
    let last = d(t + 0x1c) - 1;
    F.w(0x10, 0);
    if (part !== 0) { last = d(part + 8); F.w(0x10, d(part + 4)); }
    r.esi = u32(last);
    const mine = () => m.i16(u32(d(rec) + 0x48)), v = mine(), least = x => Math.max(x, f64(m, 0x00adb5e8));
    const kind = i8(third);
    F.w(0x2c, v);
    if (kind === 0) {
      h('497d');
      F.w(0x14, c.ftol(0x007f49af, least(v * f64(m, 0x00ab6eb0))));
      F.w(0x18, c.ftol(0x007f49d5, least(v * f64(m, 0x00bee850))));
    } else if (kind === 1) {
      h('493f');
      F.w(0x14, c.ftol(0x007f4971, least(v * f64(m, 0x00bfdc18))));
      F.w(0x18, c.ftol(0x007f49d5, v * f64(m, 0x00bee8f8)));
    } else {
      h('48f9');
      r.ebp = lo16(part, v);
      const a = c.ftol(0x007f492c, least(v * f64(m, 0x00ab5ec8)));
      r.ebp = u32(r.ebp + 0xbb8);
      F.w(0x18, r.ebp);
      F.w(0x14, a);
    }
    F.b(0x2c, 0);
    if (F.sb(0x24) <= 0) { h('4d9c'); return 0; }                             // untested
    F.w(0x1c, last - F.d(0x10) + 1);
    const list = r.ebx = u32(t + 0x14);
    for (let i = 0; i < F.sb(0x24); F.b(0x2c, ++i)) {
      const x = r.esi = c.X(list, 0x24, u32(c.A(RAND, F.d(0x30), F.d(0x1c)) + F.d(0x10)));
      if (x === rec || d(x) === 0) { h('4a14'); continue; }
      if (cmpAt(m, TODAY, c.A(0x009762d0, u32(x + 8), 0x1e)) < 0) { h('4a53'); continue; }
      const his = () => m.i16(u32(d(x) + 0x48)), comp = y => c.A(0x0074d2f0, d(y)), town = y => c.A(0x0074f9c0, d(y));
      const q = d(d(x) + 0x88);
      if (q !== 0 && c.X(q, 8) === 0x13db96) { h('4a6f'); continue; }
      if (day !== 0 && c.a(0x007f3b10, x, day, 1) === 0) { h('4a89'); continue; }   // untested
      if (his() < F.sw(0x14) || his() > F.sw(0x18)) { h('4a9a'); continue; }
      if (F.d(0x34) === 0) {
        if ((r.ebp = d(d(rec) + 0x20)) !== 0) {
          h('4ac0');
          if (his() > mine() + 0x3e8) continue;
        } else if ((r.ebp = d(d(x) + 0x20)) !== 0) {
          h('4ad8');
          if (mine() > his() + 0x3e8) continue;
        }
        let far = 0x3e8;
        if (town(x) !== 0 && d(town(x) + 0x20) !== 0 && town(rec) !== 0 && d(town(rec) + 0x20) !== 0) {
          const to = r.ebp = d(town(rec) + 0x20);
          far = c.A(0x00781960, d(town(x) + 0x20), to) | 0;
        } else h('4b3c');                                                     // untested
        r.ebp = u32(far);
        if (far > div(Math.min(his(), mine()), 0x14)) { h('4b6c'); continue; }
        const land = r.ebp = d(comp(x) + 0x8c);
        if (d(comp(rec) + 0x8c) !== land && (mine() < 0x1770 || his() < 0x1770)) { h('4b97'); continue; }
        const own = r.ebp = comp(rec);
        if (comp(x) !== own && KIND5.some(k => c.X(comp(x), 8) === k)) {
          h('4c2a');
          if (KIND5.some(k => c.X(comp(rec), 8) === k)) { h('4c2a:both'); continue; }   // untested
        }
        if (c.X(comp(x), 8) === 0x307 || c.X(comp(x), 8) === 0x186) {
          h('4d25');                                                          // untested
          if (d(comp(rec) + 0x8c) !== 0 && c.X(d(comp(rec) + 0x8c), 8) === 7) continue;
        } else if (d(comp(x) + 0x8c) !== 0 && c.X(d(comp(x) + 0x8c), 8) === 7) {
          h('4cf9');                                                          // untested
          if (c.X(comp(rec), 8) === 0x307 || c.X(comp(rec), 8) === 0x186) continue;
        }
      }
      if (d(d(x) + 0x30) === d(d(rec) + 0x30)) { h('4d57'); continue; }
      if (c.A(0x004fd100, u32(rec + 0x2c), x, NONE, NONE) !== NONE) { h('4d69'); continue; }
      if (d(d(x) + 0x20) !== 0) h('4d7b');                                    // untested
      if (m.i8(u32(x + 4)) > (d(d(x) + 0x20) !== 0 ? 3 : 6)) { h('4d7d'); continue; }   // untested
      if (d(x + 0x28) !== 0) { h('4d84'); continue; }   // untested
      c.X(u32(rec + 0x2c), 4, d(x));
      c.X(u32(x + 0x2c), 4, d(rec));
      return x;
    }
    return 0;
  });
  // 007f4dd0 (thiscall; two clubs' records, where the day goes, whether at the
  // first one's ground, the numbers' source; ret 0x14): a day both are free,
  // tried five times
  def(0x007f4dd0, 5, 'u8', (R, _, a, b, out, home, rng) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), F = frame(m, S), D = F.at(0xc);
    const done = seh(R, E, 0x00a7d258);
    a = u32(a); b = u32(b); out = u32(out);
    try {
      save(R, u32(E - 0x20), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: b, edi: a }), c = caller(R, S, r);
      F.w(0xc, NODATE);
      F.w(0x28, 0);
      putDay(m, F.at(0x10), u32(a + 8));
      if (cmpAt(m, u32(b + 8), u32(a + 8)) > 0) { h('4e2e'); putDay(m, F.at(0x10), u32(b + 8)); }
      let to = u32(a + 0x10);
      if (cmpAt(m, u32(b + 0x10), to) < 0) { h('4e61'); to = u32(b + 0x10); }
      r.esi = to;
      if (cmpAt(m, D, c.A(0x009761a0, TODAY, 2)) < 0) {
        h('4e8f');                                                            // untested
        putDay(m, F.at(0x10), c.A(0x00995c20, TODAY, F.at(0x14), 2));
      }
      const n = c.A(0x00975ee0, to, D) + 1 | 0;
      F.w(0x34, n);
      if (n < 0) { h('4ec3'); return 0; }
      r.esi = out;
      save(R, S, 'ebx');
      c.esp = u32(S - 4);
      r.ebx = u32(home);
      let i = 0;
      F.b(0x30, 0);
      for (; i < 5; F.b(0x30, ++i)) {
        putDay(m, u32(out + 4), c.A(0x009761a0, D, c.A(RAND, rng, F.d(0x34))));
        if (c.a(0x007f3b10, a, out, home) !== 0
          && c.a(0x007f3b10, b, out, lo(r.eax, u8(home) === 0 ? 1 : 0)) !== 0) break;
      }
      if (i === 5) { h('4f39'); return 0; }   // untested
      c.esp = S;
      r.ebx = (R.regs || {}).ebx;
      c.A(0x007f3060, u32(a + 0x18), out, 1);
      c.A(0x007f3060, u32(b + 0x18), out, 1);
      m.w8(u32(a + 4), m.u8(u32(a + 4)) + 1);
      m.w8(u32(b + 4), m.u8(u32(b + 4)) + 1);
      return 1;
    } finally { done(); }
  });
  // 007f4f90 (thiscall on the friendlies; a tour, its club's record, the
  // numbers' source, bounds in the list or 0, how many; ret 0x14): the tour's
  // matches, two to four days between them; all or none
  def(0x007f4f90, 5, 'u8', (R, t, tour, rec, rng, part, count) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa8), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7ce86), DAYS = F.at(0x24), day = i => u32(DAYS + 8 * i);
    t = u32(t); rec = u32(rec); tour = u32(tour);
    try {
      save(R, u32(E - 0x98), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      F.w(0x14, t);
      c.A(0x00a400ac, null, DAYS, 8, 0xa, 0x00402610, 0x0066e100);
      F.w(0xa4, 0);
      const off = c.A(RAND, rng, 0x14);
      r.ebp = rec;
      putDay(m, F.at(0x28), c.A(0x009761a0, u32(rec + 8), off));
      if (cmpAt(m, DAYS, c.A(0x00995c20, TODAY, F.at(0x18), 3)) < 0) {
        h('5037');                                                            // untested
        putDay(m, F.at(0x28), c.A(0x00995c20, TODAY, F.at(0x18), 3));
        F.w(0x18, NODATE);
      }
      F.b(0x10, 0);
      let ok = 1;
      const many = i8(count);
      if (many >= 0xa) h('507e');                                             // untested
      for (let i = 0; i < Math.min(many, 0xa); F.b(0x10, ++i)) {
        r.ebx = i;
        const q = c.A(NEW, null, 8);
        if (q === 0) no(0x007f50b8);
        giveDay(m, q, day(i));
        c.X(u32(tour + 0x24), 4, q);
        r.edi = day(i);
        const x = r.esi = c.A(0x007f4880, t, rec, day(i), F.d(0x10), rng, part);
        F.w(0x74 + 4 * i, x);
        if (x === 0) { ok = 0; break; }
        c.X(u32(tour + 0xc), 0xc, d(x), F.d(0x10), 1);
        c.A(0x007f3060, u32(rec + 0x18), day(i), 1);
        m.w8(u32(rec + 4), m.u8(u32(rec + 4)) + 1);
        c.A(0x007f3060, u32(x + 0x18), day(i), 1);
        m.w8(u32(x + 4), m.u8(u32(x + 4)) + 1);
        const p = c.A(0x009761a0, day(i), u32(c.A(RAND, rng, 2) + 2));
        putDay(m, u32(day(i + 1) + 4), p);
      }
      if (ok === 0) {
        h('5175');
        const n = F.sb(0x10);
        if (n > 0) {
          h('517d');
          F.w(0x10, n);
          for (let i = 0; i < n; i++, F.w(0x10, n - i)) {
            const x = r.esi = F.d(0x74 + 4 * i);
            r.ebx = F.at(0x74 + 4 * i); r.edi = day(i);
            m.w8(u32(rec + 4), m.u8(u32(rec + 4)) - 1);
            m.w8(u32(x + 4), m.u8(u32(x + 4)) - 1);
            c.A(0x007f2fd0, u32(rec + 0x18), day(i));
            c.A(0x007f2fd0, u32(x + 0x18), day(i));
          }
        }
      }
      F.w(0xa4, NONE);
      c.A(0x00a3ffce, null, DAYS, 8, 0xa, 0x0066e100);
      // left below by the library's destructor (its frame, 00a40578 and
      // 00a405b3): 007f18a0's news later has a byte of it it never sets (+0x1d)
      const e = u32(S - 0x14);
      [0x00a40013, NONE, 0x00c5b168, 0x00a405c4, u32(E - 0xc), 0, u32(e - 0x2c), 1, r.ebx, r.esi, r.edi, 0x00a40013]
        .forEach((v, i) => { if (i !== 5) m.w32(u32(e - 4 - 4 * i), v); });
      return ok;
    } finally { done(); }
  });

  // ---- tours -------------------------------------------------------------------------------------------

  // 0080a260 (thiscall on a tour; what it comes from, how many clubs; ret 8):
  // filled, its bytes emptied
  def(0x0080a260, 2, 'u8', (R, t, from, n) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a)), I = u32(E + 4);
    t = u32(t);
    m.w32(u32(t + 0x30), d(u32(from) + 0x28));
    m.w32(u32(t + 4), d(from));
    save(R, E, 'ebx');
    const r = regs(R, {}), c = caller(R, u32(E - 8), r);
    r.ebx = lo(r.ebx, 0);
    m.w16(u32(t + 8), 0);
    m.w8(I, 0);
    if (i8(n) <= 0) { h('a2a7'); return n; }                                    // untested
    save(R, u32(E - 4), 'esi');
    r.esi = u32(t + 0x18);
    for (let i = 0; i < i8(n); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) c.X(u32(t + 0x18), 0xc, 0, m.u32(I), 1);
    return u8(n);
  });
  // 0080a470 (thiscall on a tour): have all its clubs said yes
  def(0x0080a470, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x20)) > 0) r.edi = u32(t + 0x18);
    for (let i = 0; i < m.i8(u32(t + 0x20)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      if (c.x(u32(t + 0x18), 0x24, m.u32(I)) === 0) { h('a4aa'); return 0; }
    }
    return 1;
  });
  // 0080a5d0 (thiscall on a tour of one day): its match made
  def(0x0080a5d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r), home = m.u8(u32(t + 0x24)) !== 0;
    const x = c.X(u32(t + 0xc), 0x24, 0), own = m.u32(u32(t + 4)), day = r.esi = u32(t + 0x28);
    h(home ? 'a5e1' : 'a600');
    c.A(0x0080a110, null, day, home ? own : x, home ? x : own, m.u16(u32(t + 8)), NONE);
  });
  // 0080a730 (thiscall on a tour of several days): the club's time away
  // entered, its matches made
  def(0x0080a730, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), F = frame(m, S);
    const done = seh(R, E, 0x00a7dd60);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'ebx', 'esi', 'edi');
      const days = u32(t + 0x24), r = regs(R, { ebx: 0, esi: t, edi: days }), c = caller(R, S, r);
      noDay(F, 0x20);
      F.w(0x30, 0);
      noDay(F, 0x18);
      F.b(0x30, 1);
      const at1 = i => c.under([1], () => c.X(days, 0x24, i));
      putDay(m, F.at(0x24), c.A(0x009762d0, at1(0), 1));
      putDay(m, F.at(0x1c), c.A(0x009761a0, at1(u8(m.u8(u32(t + 0x2c)) - 1)), 1));
      const year = m.u16(0x00d5546c);
      F.s(0x10, year);
      m.w16(0x00d5546c, year + 1);
      c.A(0x007d7030, null, m.u32(u32(t + 4)), F.at(0x20), F.at(0x18), 2, F.d(0x10), 9);
      F.b(0xc, 0);
      if (m.i8(u32(t + 0x2c)) <= 0) { h('a859'); return m.u8(u32(t + 0x2c)); }                    // untested
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const clubs = r.ebp = u32(t + 0xc);
      for (let i = 0; i < m.i8(u32(t + 0x2c)); r.ebx = ++i, F.b(0xc, i)) {
        const x = c.X(clubs, 0x24, F.d(0xc));
        F.w(0x14, x);
        c.A(0x0080a110, null, c.X(days, 0x24, F.d(0xc)), x, m.u32(u32(t + 4)), m.u16(u32(t + 8)), F.d(0x10));
      }
      return m.u8(u32(t + 0x2c));
    } finally { done(); }
  });
  // 00809e10 (thiscall on a tour; a club; ret 4): its only club from now on
  def(0x00809e10, 1, 'none', (R, t, club) => {
    const E = R.sp, clubs = u32(t + 0xc), said = u32(t + 0x18);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: clubs, edi: u32(t) }), c = caller(R, u32(E - 8), r);
    c.X(clubs, 0x18, 1, 1);
    r.edi = said;
    c.X(said, 0x18, 1, 1);
    c.X(clubs, 4, club);
    c.X(said, 4, 0);
  });
  // 007f5b10 (cdecl; a kind): a new tour of it
  def(0x007f5b10, 1, 'u32', (R, _, kind) => {
    const E = R.sp, done = seh(R, E, 0x00a7cf9b);
    try {
      save(R, u32(E - 0xc), 'ebx');
      if (i8(kind) !== 0) no(0x007f5b62);
      const c = caller(R, u32(E - 0x10), regs(R, { ebx: u32(kind) })), p = c.A(NEW, null, 0x30);
      return p === 0 ? 0 : c.A(0x007f3200, p);
    } finally { done(); }
  });
  // the tour whose address is at `at0` taken off the list (its vf 0x10), found
  // by the thing at S + o (what it looks for behind it)
  function takeOff(R, c, F, o, list, at0) {
    const m = R.m;
    F.w(o, BYE);
    F.w(o + 4, at0);
    if (m.u32(u32(list + 4)) === 0) { h('take:none'); return; }               // untested
    const last = m.i16(u32(list + 8)) - 1;
    for (let i = c.r.edi = 0; i <= last; c.r.edi = ++i) {
      if (c.x(F.at(o), 0, u32(m.u32(u32(list + 4)) + 4 * i)) === 0) { h('take:next'); continue; }   // untested
      c.X(list, 0x10, i, 1, 1);
      return;
    }
  }
  // 007f5c90 (thiscall on the tours; where a tour's address is, which of its
  // clubs; ret 8): that club says yes; when all have and are free, the tour is
  // made
  def(0x007f5c90, 2, 'u32', (R, t, at0, i) => {
    const m = R.m, E = R.sp, S = u32(E - 0xac), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7cfe3), L = F.at(0x58);
    t = u32(t); at0 = u32(at0);
    try {
      save(R, u32(E - 0x9c), 'ebx', 'ebp', 'esi');
      F.w(0x18, t);
      save(R, u32(E - 0xa8), 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      c.A(0x0064a200, L);
      F.w(0xa8, 0);
      const post = c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = at0; r.edi = u32(i); r.ebp = post;
      const club = r.ebx = c.X(u32(d(at0) + 0xc), 0x24, i);
      if (club === 0 || d(club + 0x1c) !== d(d(d(at0) + 4) + 0x1c)) {
        h('5d06');
        c.A(0x00559d80, L, d(at0), i, 1);
        c.A(0x0064fd50, post, L, d(d(at0) + 4), 0);
      } else h('5d29');   // untested
      c.X(u32(d(at0) + 0x18), 0xc, 1, i, 1);
      if (c.a(0x0080a470, d(at0)) !== 0) {
        if (c.a(0x007f5be0, null, d(at0), F.at(0x10), 0) === 0) {
          // it cannot be after all: all of them are told
          h('5d62');
          const M = F.at(0x1c), own = () => d(d(at0) + 4);
          c.A(0x0074b770, M);
          m.w32(M, 0x00bf98ac); F.w(0x20, 0x00bf98a0);
          F.b(0xa8, 1);
          const news = r.edi = c.A(PART, null, m.u8(0x00d0d30e)), kind = () => c.x(d(at0), 0x18);
          r.ebp = 0;
          if (kind() === 1) r.ebp = d(d(at0) + 0x30);
          else if (kind() === 2 || kind() === 3) r.ebx = c.under([0], () => c.X(u32(d(at0) + 0xc), 0x24, 0));
          const rest = [0, r.ebp, own(), r.ebx, 0];
          c.A(0x00559810, M, c.under(rest, () => c.X(d(at0), 0x18)), ...rest);
          c.A(0x0064fd50, news, M, own(), 0);
          r.ebx = lo(r.ebx, 0);
          F.b(0x10, 0);
          for (let k = 0; k < m.i8(u32(d(at0) + 0x14)); r.ebx = lo(r.ebx, ++k), F.b(0x10, k)) {
            c.A(0x0064fd50, news, M, c.under([0], () => c.X(u32(d(at0) + 0xc), 0x24, F.d(0x10))), 0);
          }
          F.b(0xa8, 0);
        } else c.X(d(at0), 0x28);
        r.ebx = u32(t + 4);
        r.ebp = u32(m.i16(u32(t + 0xc)) - 1);
        takeOff(R, c, F, 0x10, u32(t + 4), at0);
        m.w32(at0, 0);
      }
      F.w(0xa8, NONE);
      return c.A(0x0064a2a0, L);
    } finally { done(); }
  });
  // 007f3700 (thiscall on the tours; where a tour's address is, which of its
  // clubs; ret 8): that club says no: another one may be found for a tour of
  // a club somebody plays, any other is off
  def(0x007f3700, 2, 'none', (R, t, at0, i) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7cce8), L = F.at(0x18);
    t = u32(t); at0 = u32(at0); i = u32(i);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, S, r);
      c.A(0x0064a200, L);
      F.w(0x68, 0);
      const post = c.A(PART, null, m.u8(0x00d0d30e));
      r.ebp = i; r.esi = at0; r.edi = post;
      c.A(0x00559d80, L, d(at0), i, 0);
      c.A(0x0064fd50, post, L, d(d(at0) + 4), 0);
      if (c.x(d(at0), 0x18) !== 0 && c.a(0x0074ecf0, d(d(at0) + 4), 0) !== 0) {
        h('3787');                                                        // untested
        r.esi = d(at0);
        c.X(u32(r.esi + 0xc), 0xc, 0, i, 1);
      } else {
        h('3799');
        r.ebx = u32(t + 4);
        if (d(t + 8) !== 0) r.ebp = u32(m.i16(u32(t + 0xc)) - 1);
        takeOff(R, c, F, 0x10, u32(t + 4), at0);
        m.w32(at0, 0);
      }
      F.w(0x68, NONE);
      c.A(0x0064a2a0, L);
    } finally { done(); }
  });
  // 007f70e0 (thiscall on the tours; where a tour's address is, which club; ret
  // 8): does it say yes: always, unless it is much greater
  def(0x007f70e0, 2, 'u8', (R, t, at0, i) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a));
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const own = d(d(at0) + 4), c = caller(R, u32(E - 0x10), regs(R, { ebx: u32(at0), ebp: u32(i), esi: own, edi: u32(t) }));
    const club = c.X(u32(d(at0) + 0xc), 0x24, i);
    if (m.i16(u32(club + 0x48)) - m.i16(u32(own + 0x48)) > 0x5dc) { h('7120'); c.A(0x007f3700, t, at0, i); return 0; }
    c.A(0x007f5c90, t, at0, i);
    return 1;
  });
  // 007f7130 (thiscall on the tours; where a tour's address is, whether it is
  // new, whether to look at it, whether to ask its clubs, whether to sort it in,
  // one to take off first; ret 0x18): entered, its clubs asked
  def(0x007f7130, 6, 'u8', (R, t, at0, fresh, look, ask, sorted, old) => {
    const m = R.m, E = R.sp, S = u32(E - 0x74), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a7d210);
    t = u32(t); at0 = u32(at0);
    try {
      save(R, u32(E - 0x64), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: at0 }), c = caller(R, S, r), list = u32(t + 4);
      F.w(0x10, t);
      if (u8(fresh) !== 0) {
        if (u32(old) !== 0) no(0x007f716b);
        if (u8(look) !== 0) no(0x007f71d1);
        if (u8(sorted) !== 0) no(0x007f7285);
        c.X(list, 4, d(at0));
      }
      if (u8(ask) === 0) { h('73b4'); return 1; }   // untested
      c.A(0x0064ae20, F.at(0x1c));
      F.w(0x70, 0);
      F.w(0x80, c.A(PART, null, m.u8(0x00d0d30e)));
      F.b(0x7c, 0);
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i < m.i8(u32(d(at0) + 0x14));) {
        const k = r.ebp = F.d(0x7c), club = r.edi = c.X(u32(d(at0) + 0xc), 0x24, k);
        if (d(club + 0x1c) === d(d(d(at0) + 4) + 0x1c)) { h('731f'); c.A(0x007f5c90, t, at0, k); }   // untested
        else {
          if (m.u8(u32(club + 0x24)) !== 1) {
            const boss = c.A(0x0074f5b0, club, 1);
            if (boss !== 0 && c.A(0x00722090, vb(m, boss, 4)) !== 0) no(0x007f7352);
          } else h('735c');   // untested
          c.A(0x007f70e0, t, at0, k);
        }
        if (d(at0) === 0) { h('738e'); break; }
        r.ebx = lo(r.ebx, ++i);
        F.b(0x7c, i);
      }
      F.w(0x70, 3);
      c.A(0x0097acb0, F.at(0x54));
      return 1;
    } finally { done(); }
  });
  // 007f77a0 (thiscall on the tours; a club, its host, where, a day, a word
  // nobody reads; ret 0x14): a tour of one match made and entered
  def(0x007f77a0, 5, 'u8', (R, t, club, host, where, day) => {
    const m = R.m, E = R.sp, S = u32(E - 8), AT = u32(E - 4);
    t = u32(t); day = u32(day);
    m.w32(AT, t);
    save(R, u32(E - 4), 'esi');
    const c = caller(R, S, regs(R, { esi: t })), p = c.A(0x007f5b10, null, 0);
    m.w32(AT, p);
    if (p === 0) return 0;                                                    // untested
    m.w32(u32(p + 4), club);
    c.X(p, 8, where);
    c.A(0x00809e10, p, host);
    putDay(m, u32(p + 0x2c), day);
    return c.A(0x007f7130, t, AT, 1, 0, 1, 0, 0);
  });

  // ---- men made young again --------------------------------------------------------------------------

  // 00798250, 00798490, 007984a0 (thiscall; a base's part; ret 4): his date of
  // birth given, his two names set: 007265a0, 007268f0, 00726910 on the whole of
  // him
  const whole = to => (R, t, v) => at(R, R.sp, to, u32(t - R.m.u32(u32(t - 4)) - 0x18), v);
  def(0x00798250, 1, 'u32', whole(0x007265a0));
  def(0x00798490, 1, 'u32', whole(0x007268f0));
  def(0x007984a0, 1, 'u32', whole(0x00726910));
  // 006525b0 (thiscall on a list of men, +0x10): each one over 55, and of those
  // from 51 to 55 one in three, gets two other names (kinds 0xf and 0x10) and a
  // date of birth 15 to 40 years back
  def(0x006525b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), F = frame(m, S), d = a => m.u32(u32(a));
    const done = seh(R, E, 0x00a697f8), n = d(u32(t) + 0x18) | 0, list = u32(t + 0x10);
    try {
      save(R, u32(E - 0x20), 'ebp', 'edi');
      const r = regs(R, { edi: 0 }), c = caller(R, S, r);
      const year = r.ebp = lo16(r.ebp, m.u16(YEAR) - 0x28);
      F.w(0x14, n);
      F.w(0xc, 0);
      if (n <= 0) { h('275d'); return u32(n); }                                      // untested
      save(R, u32(E - 0x28), 'esi');
      F.w(0x10, list);
      for (let i = 0; i < (F.d(0x14) | 0); F.w(0xc, ++i)) {
        r.edi = i;
        const x = r.esi = d(d(c.X(list, 0x20, i)));
        if (x === 0) continue;
        const o = () => vb(m, x, 4);
        if (i8(c.X(o(), 0x28, 0)) <= 0x37) {
          if (i8(c.X(o(), 0x28, 0)) <= 0x32) continue;
          if (c.A(RAND, RNG, 3) !== 0) { h('274b'); continue; }
        }
        h('2650');
        for (const [which, slot] of [[0xf, 0x114], [0x10, 0x118]]) {
          const v = c.X(o(), 0x60);
          r.edi = d(o());
          c.X(o(), slot, c.A(0x00732280, DB, v, which, 1, RNG));
        }
        const on = r.edi = c.X(o(), 0x5c, F.at(0x18));
        F.w(0x28, 0);
        const y = u32(c.under([0], () => c.A(RAND, RNG, 0x1a)) + year);
        const mon = c.under([y, 0], () => c.A(RAND, RNG, 0xb));
        const dd = u32(c.under([mon, y, 0], () => c.A(RAND, RNG, 0x1b)) + 1);
        c.A(0x009773e0, on, dd, mon, y, 0);
        const p = o();
        F.w(0x28, NONE);
        F.w(0x18, NODATE);
        m.w8(u32(p + 0x10), m.u8(u32(p + 0x10)) | 8);
      }
      return u32(n);
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewN11 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
