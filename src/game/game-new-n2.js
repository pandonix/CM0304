// W2C-N2: a new game's people read from the user's database (0074aa70 and
// under it), their contracts and shirts' dates (005d9d20, 006c9d70), the
// transfers agreed before the start (006dba50), the teams' records
// (006b3a50) and the people's (00656e30), ported from cm0304.exe 4.1.5 by
// the disassembly (docs/game-w2c.md, section 14).
//
// Conventions as in game-new-n3.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Locals are kept where the original has them. Branches the
// recorded calls do not take are marked untested (h(...) labels: the block's
// address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const { at, vat, saveReg } = B;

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
  // what the cast leaves below its entry (see game-day-s10.js)
  const TEB = 0x0efe0000, NONE = 0xffffffff;
  const CASTS = new Set([0x00722010, 0x00722030, 0x00722050, 0x007220d0]);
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
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k = 4) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-new-n2.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const RAND = 0x00982790, RNG = 0x00eee510, NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, QSORT = 0x00a4010e;
  const PEOPLE = 0x00d54efc, CLUBS = 0x00d54ef4, TODAY = 0x00d54f98, DATE_VT = 0x00ab53bc, DB = 0x00d54ec8;
  const POOL_NEW = 0x0071d440, POOL_DELETE = 0x0071d2d0, REALLOC = 0x00401050, HEAP = 0x00eecc70;

  // f run with the register shadow of one port: r (the registers it holds,
  // changed in place) and c (its calls: o.esp is where the original's stack
  // pointer is before the pushes; r.eax is kept up to date). A / X: a call
  // by address / by vtable slot; a / x: the same, the low byte; rnd: a number
  // below n from the generator g. push(v): an argument pushed ahead of
  // another call; pop(n): gone again.
  function run(R, esp, f) {
    const m = R.m, old = R.regs, q = old || {};
    const r = { eax: q.eax === undefined || q.eax === null ? 0 : u32(q.eax), ebx: q.ebx, ebp: q.ebp, esi: q.esi, edi: q.edi };
    const c = { r, r0: q, esp: u32(esp) };
    c.A = (addr, ecx, ...a) => {
      const sp = u32(c.esp - 4 - 4 * a.length);
      r.eax = u32(at(R, sp, addr, ecx, ...a));
      if (CASTS.has(addr)) cast(R, u32(sp - 0x18), u32(ecx), r.eax);
      return r.eax;
    };
    c.X = (obj, slot, ...a) => (r.eax = u32(vat(R, u32(c.esp - 4 - 4 * a.length), u32(obj), slot, ...a)));
    c.a = (...x) => c.A(...x) & 0xff;
    c.x = (...x) => c.X(...x) & 0xff;
    c.rnd = (g, n) => {
      const s = R.sp;
      m.w32(u32(c.esp - 4), n);
      R.sp = u32(c.esp - 8);
      r.eax = u32(R.call(RAND, g, u32(n)));
      R.sp = s;
      return r.eax;
    };
    c.push = (...v) => { for (const x of v) { c.esp = u32(c.esp - 4); m.w32(c.esp, x); } };
    c.pop = n => { c.esp = u32(c.esp + 4 * n); };
    // _ftol called from here, returning to ra
    c.ftol = (ra, x) => { m.w32(u32(c.esp - 4), ra); saveReg(R, u32(c.esp - 8), 'ebp'); return (r.eax = u32(ftol(x))); };
    R.regs = r;
    try { return f(c, r, m); } finally { R.regs = old; }
  }
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), NONE);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  // the thing of number n in a double list (at `list`: its first part up to
  // the count at +0x14, then the list it points to); 0 when there is none
  function pick(c, m, list, n) {
    const L = m.u32(list);
    if (i32(n) === -1) return (c.r.eax = 0);
    if (i32(n) < m.i32(u32(L + 0x14))) { h('pick:low'); return c.X(u32(L + 0xc), 0x24, n); } // untested
    const l = m.u32(L);
    return i32(n) < m.i32(u32(l + 8)) ? c.X(l, 0x24, n) : (c.r.eax = 0);
  }
  // a port with an exception record at `base` (the entry esp, or the aligned
  // one), then f as run has it
  function guarded(R, base, handler, esp, f) {
    const done = seh(R, base, handler);
    try { return run(R, esp, f); } finally { done(); }
  }
  // the thing of number n in a plain list; 0 past its end
  const item = (c, m, L, n) => (i32(n) < m.i32(u32(L + 8)) ? c.X(L, 0x24, n) : (c.r.eax = 0));
  const eaxOf = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  const wr = (m, x, ...v) => { for (let i = 0; i < v.length; i += 2) m.w32(u32(x + v[i]), v[i + 1]); };

  // ---- small ones -----------------------------------------------------------

  // 00776ac0: how a club (+8) or a sum (+4) ranks: 2, 1, 0, or -1 / -2
  def(0x00776ac0, 0, 'u8', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    const club = () => m.u32(u32(t + 8));
    if (club() !== 0) {
      if (m.u8(u32(club() + 0xa3)) !== 1) { h('6ad3'); return lo(r.eax, 0); }
      if (i16(c.A(0x00754570, club())) > 0x203a) { h('6ae2'); return lo(r.eax, 2); }
      return lo(r.eax, i16(c.A(0x00754570, club())) > 0x186a ? 1 : 0);
    }
    const v = m.i32(u32(t + 4));                                              // untested from here
    if (v > 0x10b0760) return lo(v, 2);
    if (v > 0x00a037a0) return lo(v, 1);
    if (v > i32(0xffd9da60)) return lo(v, 0);
    return lo(v, v > i32(0xff8d8f20) ? 0xff : 0xfe);
  }));

  // getters
  const byteAt = (addr, off) => def(addr, 0, 'u32', (R, t) => lo(eaxOf(R), R.m.u8(u32(t + off))));
  byteAt(0x00435870, 0x145);
  byteAt(0x00435950, 0x177);
  byteAt(0x00522d90, 0x60);
  def(0x007e4b40, 0, 'u32', R => lo(eaxOf(R), 9));
  def(0x00522d80, 0, 'u32', (R, t) => vat(R, R.sp, u32(t + 0x58), 0x1c));

  // destructors that only put back the bases' vtables
  def(0x00401430, 0, 'u32', (R, t) => { wr(R.m, t, 0xc, 0x00ab544c, 0, 0x00ab53dc); return eaxOf(R); });
  def(0x0065ee40, 0, 'u32', (R, t) => { wr(R.m, t, 0, 0x00ab53dc); return eaxOf(R); });
  def(0x0072ce30, 0, 'u32', (R, t) => { wr(R.m, t, 0x1c, DATE_VT, 0x14, DATE_VT, 0, 0x00ab53dc); return DATE_VT; });
  def(0x0072ce90, 0, 'u32', (R, t) => { wr(R.m, t, 0x14, DATE_VT, 0, 0x00ab53dc); return eaxOf(R); });
  def(0x00798cd0, 0, 'u32', (R, t) => { wr(R.m, t, 0x18, 0x00ab534c, 8, 0x00ab534c); return 0x00ab534c; });

  // 00654340: the object at +0x2c gone
  def(0x00654340, 0, 'u32', (R, t) => run(R, R.sp - 8, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi', 'edi');
    const x = r.esi = m.u32(u32(t + 0x2c));
    r.edi = t;
    if (x !== 0) {                                                            // untested
      h('434b');
      c.A(0x004c4890, x);
      c.A(DELETE, null, x);
      m.w32(u32(t + 0x2c), 0);
    }
    return r.eax;
  }));

  // the deleting destructors (flag 1: the memory back to the pool): [address,
  // destructor, size]
  for (const [a, d, n] of [[0x006dc730, 0x0065ee40, 0x50], [0x007231a0, 0x007231c0, 0x38], [0x0072cd40, 0x0072ce30, 0x24],
    [0x0072ce50, 0x0065ee40, 0x14], [0x0072ce70, 0x0072ce90, 0x28], [0x0072e3b0, 0x0065ee40, 0x28]]) {
    def(a, 1, 'u32', (R, t, flag) => run(R, R.sp - 4, (c, r) => {
      t = u32(t);
      save(R, R.sp, 'esi');
      r.esi = t;
      c.A(d, t);
      if (flag & 1) c.A(POOL_DELETE, null, t, n);
      return t;
    }));
  }
  // those of people: from their database part (at +0xa4, +0x38, +0xcc, +0xdc):
  // the parts' destructors, [offset, destructor] ..., then the memory
  for (const [a, off, parts, n] of [
    [0x0076e790, 0xa4, [[0xa4, 0x0076d1c0], [0x170, 0x00762330]], 0x16c],
    [0x00790ba0, 0x38, [[0x38, 0x0078fe00], [0x104, 0x00762330]], 0x100],
    [0x00798740, 0xcc, [[0xcc, 0x00798780]], 0xe0],
    [0x0079a5b0, 0xdc, [[0xdc, 0x0079a600], [0x1a8, 0x00762330]], 0x1a4]]) {
    def(a, 1, 'u32', (R, t, flag) => run(R, R.sp - 8, (c, r) => {
      t = u32(t);
      save(R, R.sp, 'esi', 'edi');
      const o = r.esi = u32(t - off);
      r.edi = t;
      for (const [k, d] of parts) c.A(d, u32(o + k));
      c.A(0x00401430, t);
      if (flag & 1) c.A(POOL_DELETE, null, o, n);
      return o;
    }));
  }
  // calls through a virtual base: `this` moved by the dword before it (and by
  // `off`), then on to the method
  for (const [a, args, off, to] of [[0x0076d7c0, 1, 0, 0x0076e790], [0x00790a70, 1, 0, 0x00790ba0], [0x00798120, 1, 0, 0x00798740],
    [0x0079a420, 1, 0, 0x0079a5b0], [0x007982d0, 0, 0x18, 0x00726690], [0x00798310, 0, 0x18, 0x0075f010],
    [0x00798330, 0, 0x18, 0x00726740], [0x00798360, 0, 0x18, 0x00726780]]) {
    def(a, args, 'u32', (R, t, ...x) => at(R, R.sp, to, u32(t - R.m.u32(u32(t - 4)) - off), ...x.slice(0, args)));
  }
  def(0x00798780, 0, 'u32', (R, t) => at(R, R.sp, 0x00762330, u32(t - 0x18)));

  // 006bfcd0: a leaving agreed: who (their number), whose, the year
  def(0x006bfcd0, 3, 'u32', (R, t, who, club, year) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, m.u32(u32(who + 8)));
    m.w16(u32(t + 4), 0);
    m.w16(u32(t + 6), 0);
    m.w16(u32(t + 8), year);
    m.w32(u32(t + 0xc), club);
    return t;
  });

  // 006c07d0: the first of a contract's clauses of kind 0, or 0
  def(0x006c07d0, 1, 'u32', (R, t, x) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp, I = u32(E - 4);
    x = u32(x);
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'esi');
    r.esi = x;
    m.w8(I, 0);
    for (let i = 0; i < i8(c.X(x, 0x48)); m.w8(I, ++i)) {
      const e = c.X(x, 0x44, m.u32(I));
      if (e !== 0 && m.u8(e) === 0) { h('0810'); return e; }
    }
    return 0;
  }));

  // the agreed transfers one by one (006db350: the offers at 00d54f4c,
  // 006c85b0: those at 00d54f40), then the list emptied (0072eaf0, 0072ead0)
  for (const [a, list, each, clear] of [[0x006db350, 0x00d54f4c, 0x006d9140, 0x0072eaf0], [0x006c85b0, 0x00d54f40, 0x006c5340, 0x0072ead0]]) {
    def(a, 0, 'u32', (R, t) => {
      run(R, R.sp - 0xc, (c, r, m) => {
        save(R, R.sp, 'ebx', 'esi', 'edi');
        r.ebx = u32(t);
        const D = r.edi = m.u32(list);
        for (let i = r.esi = 0; i < m.i32(u32(m.u32(D) + 8)); r.esi = ++i) c.A(each, t, item(c, m, m.u32(D), i));
      });
      return u32(at(R, R.sp, clear, DB));
    });
  }
  for (const [a, off] of [[0x0072ead0, 0x78], [0x0072eaf0, 0x84]]) {
    def(a, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
      save(R, R.sp, 'esi');
      const x = r.esi = m.u32(u32(t + off));
      c.X(m.u32(x), 0x18, 1, 1);
      return c.X(u32(x + 0xc), 0x18, 1, 1);
    }));
  }
  // 006dba50 (thiscall on the transfers): the four parts of the beginning
  def(0x006dba50, 0, 'u32', (R, t) => {
    run(R, R.sp - 4, (c, r) => {
      save(R, R.sp, 'esi');
      r.esi = u32(t);
      c.A(0x006c8080, t);
      c.A(0x006c82b0, t);
      c.A(0x006c85b0, t);
    });
    return u32(at(R, R.sp, 0x006db350, t));
  });

  // 0071d1b0: the address of an array's slot i
  def(0x0071d1b0, 1, 'u32', (R, t, i) => run(R, R.sp, (c, r, m) => {
    if (i32(i) < 0 || i32(i) >= m.i32(u32(t + 8))) { h('d1c6'); c.A(0x00981500, null, 1, 0x00ab6298, 0); return 0x00d54db0; } // untested
    return u32(m.u32(u32(t + 4)) + 4 * i);
  }));

  // 007231c0: one who has stopped: the two texts
  def(0x007231c0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a732a3, E - 0x14, (c, r) => {
      save(R, u32(E - 0x10), 'esi');
      r.esi = t;
      m.w32(u32(E - 0x10), t);
      m.w32(STATE, 1);
      c.A(0x0097acb0, u32(t + 0x28));
      m.w8(STATE, 0);
      c.A(0x0097acb0, u32(t + 0x1c));
      wr(m, t, 0xc, 0x00ab544c, 0, 0x00ab53dc);
      return r.eax;
    });
  });

  // small arrays' destructors (count: a byte at +8): the elements through
  // vf 0x28, the block, the base's vtable. [address, handler, vtable, the
  // base's]
  const emptied = (c, m, t) => {
    if (m.u32(u32(t + 4)) === 0) return;
    h('emptied');                                                             // untested
    for (let i = 0; i < m.i8(u32(t + 8)); i++) {
      c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
      m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
    }
    if (m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
  };
  for (const [a, handler, own, base] of [[0x00725390, 0x00a733a8, 0x00c0bd38, 0x00c0b6b0], [0x0076ce50, 0x00a76a78, 0x00c13dbc, 0x00c13d5c]]) {
    def(a, 0, 'u32', (R, t) => {
      const E = R.sp, m = R.m;
      t = u32(t);
      return guarded(R, E, handler, E - 0x18, (c, r) => {
        save(R, u32(E - 0x10), 'ebx', 'esi');
        r.ebx = 0; r.esi = t;
        m.w32(u32(E - 0x10), t);
        m.w32(t, own);
        m.w32(u32(E - 4), 0);
        emptied(c, m, t);
        const x = r.eax = m.u32(u32(t + 4));
        m.w8(u32(t + 8), 0);
        m.w32(t, base);
        if (x !== 0) { c.A(FREE, null, x); m.w32(u32(t + 4), 0); }              // untested
        m.w8(u32(t + 8), 0);
        return r.eax;
      });
    });
  }
  for (const [a, handler, own, base] of [[0x00725730, 0x00a733e8, 0x00c0bd94, 0x00725390], [0x0076cff0, 0x00a76ab8, 0x00c13e4c, 0x0076ce50]]) {
    def(a, 0, 'u32', (R, t) => {
      const E = R.sp, m = R.m;
      t = u32(t);
      return guarded(R, E, handler, E - 0x14, (c, r) => {
        save(R, u32(E - 0x10), 'esi');
        r.esi = t;
        m.w32(u32(E - 0x10), t);
        m.w32(t, own);
        m.w32(u32(E - 4), 0);
        emptied(c, m, t);
        m.w8(u32(t + 8), 0);
        m.w32(u32(E - 4), NONE);
        return c.A(base, t);
      });
    });
  }
  // 007255b0: a chain of things, each let go with its link
  def(0x007255b0, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'edi');
    r.edi = t;
    let p = m.u32(u32(t + 4));
    while (p !== 0) {                                                         // untested
      h('55c0');
      const next = m.u32(u32(p + 4)), x = m.u32(p);
      if (x !== 0) { c.A(0x0078fc80, x); c.A(DELETE, null, x); }
      c.A(DELETE, null, p);
      m.w32(u32(t + 4), next);
      p = next;
    }
    return 0;
  }));

  // the way a class of people puts its vtables: at x (the part's own), then
  // in the virtual bases
  const bases = (m, x, k) => { const v = m.u32(u32(x + 4)); return u32(x + 4 + m.u32(u32(v + k))); };

  // 00762330: a person's own part destroyed
  def(0x00762330, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a7691e, E - 0x20, (c, r) => {
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const X = u32(t - 0xb4), b = () => bases(m, X, 4);
      m.w32(X, 0x00c0c0b8);
      m.w32(b(), 0x00c0bec4);
      m.w32(u32(b() + 0xc), 0x00c0beb4);
      const d = u32(m.u32(u32(m.u32(u32(X + 4)) + 4)) - 0xb0);
      m.w32(u32(E - 0x10), t);
      m.w32(u32(b() - 4), d);
      const a = r.edi = m.u32(u32(t - 0x34));
      Object.assign(r, { ebx: 0, ebp: m.u32(0x00ab51dc), esi: t });
      m.w32(STATE, 7);
      if (a !== 0) {
        h('23af');
        const x = m.u32(u32(a + 4));
        m.w32(a, 0x00c124e4);
        if (x !== 0) { h('23bc'); c.A(FREE, null, x); m.w32(u32(a + 4), 0); }
        m.w8(u32(a + 8), 0);
        c.A(DELETE, null, a);
        m.w32(u32(t - 0x34), 0);
      }
      const L = r.edi = u32(t - 0x6c), H = u32(t - 0x4c);
      c.X(L, 0x18, 1, 1);
      m.w8(STATE, 6);
      c.A(0x007259d0, u32(t - 0x18));
      m.w8(STATE, 5);
      c.A(0x00724ea0, u32(t - 0x30));
      const drop = () => {
        const x = m.u32(u32(H + 4));
        if (x !== 0) { h('240b'); c.A(FREE, null, x); m.w32(u32(H + 4), 0); }  // untested
      };
      m.w32(H, 0x00af5de0);
      drop();
      m.w16(u32(H + 8), 0);
      m.w16(u32(H + 0xc), 0);
      m.w32(H, 0x00ab5f78);
      drop();
      m.w16(u32(H + 8), 0);
      m.w8(STATE, 3);
      c.A(0x007255b0, u32(t - 0x60));
      m.w8(STATE, 2);
      c.A(0x00725730, L);
      wr(m, t, -0x74, DATE_VT, -0x84, DATE_VT, -0xa0, DATE_VT);
      return DATE_VT;
    });
  });

  // 0076d1c0: a player's own part destroyed
  def(0x0076d1c0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a76b14, E - 0x18, (c, r) => {
      save(R, u32(E - 0x10), 'esi', 'edi');
      const X = u32(t - 0xa4), b = k => bases(m, X, k), d = k => m.u32(u32(m.u32(u32(X + 4)) + k));
      m.w32(X, 0x00c140c4);
      m.w32(b(4), 0x00c13ecc);
      m.w32(u32(b(4) + 0xc), 0x00c13eb8);
      m.w32(b(8), 0x00c13eac);
      m.w32(u32(b(4) - 4), u32(d(4) - 0xa0));
      m.w32(u32(E - 0x10), t);
      m.w32(u32(b(8) - 4), u32(d(8) - 0xb8));
      const a = r.edi = m.u32(u32(t - 0x78));
      r.esi = t;
      m.w32(STATE, 2);
      if (a !== 0) { h('d25f'); c.A(0x007978d0, a); c.A(DELETE, null, a); }     // untested
      const x = m.u32(u32(t - 0x64));
      m.w32(u32(t - 0x68), 0);
      if (x !== 0) { h('d27d'); c.A(DELETE, null, x); }
      const o = m.u32(u32(t - 0x74));
      if (o !== 0) { h('d28d'); c.X(o, 0, 1); m.w32(u32(t - 0x74), 0); }        // untested
      m.w8(STATE, 1);
      c.A(0x0076cff0, u32(t - 0x10));
      m.w8(STATE, 0);
      c.A(0x00798cd0, u32(t - 0x5c));
      m.w32(X, 0x00ab586c);
      m.w32(b(4), 0x00ab5674);
      m.w32(u32(b(4) + 0xc), 0x00ab5660);
      const y = d(4);
      m.w32(u32(b(4) - 4), u32(y - 8));
      return y;
    });
  });

  // 0078fe00: a non-player's
  def(0x0078fe00, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    return guarded(R, E, 0x00a775fb, E - 0x14, (c, r) => {
      save(R, u32(E - 0x10), 'esi');
      r.esi = t;
      const X = u32(t - 0x38), b = k => bases(m, X, k), d = k => m.u32(u32(m.u32(u32(X + 4)) + k));
      m.w32(X, 0x00c1babc);
      m.w32(b(4), 0x00c1b8c4);
      m.w32(u32(b(4) + 0xc), 0x00c1b8b0);
      m.w32(b(8), 0x00c1b8a4);
      m.w32(u32(b(4) - 4), u32(d(4) - 0x34));
      m.w32(u32(E - 0x10), t);
      m.w32(u32(b(8) - 4), u32(d(8) - 0x4c));
      m.w32(u32(E - 4), 0);
      c.A(0x00654340, X);
      m.w32(X, 0x00c0b3c4);
      m.w32(b(4), 0x00c0b1cc);
      m.w32(u32(b(4) + 0xc), 0x00c0b1bc);
      const y = d(4);
      m.w32(u32(b(4) - 4), u32(y - 8));
      return y;
    });
  });

  // 0079a600: one who is both
  def(0x0079a600, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    return guarded(R, E, 0x00a77bfb, E - 0x14, (c, r) => {
      save(R, u32(E - 0x10), 'esi');
      r.esi = t;
      m.w32(u32(E - 0x10), t);
      m.w32(u32(E - 4), 0);
      c.A(0x0078fe00, u32((u32(t - 0xdc) !== 0 ? t - 0x3c : 0) + 0x38));
      m.w32(u32(E - 4), NONE);
      return c.A(0x0076d1c0, u32(t - 0x38));
    });
  });

  // ---- the tables ------------------------------------------------------------

  // 0072f710 (thiscall on a table): the empty places closed up, everybody's
  // number (+8) the place he has now, the array cut to that length
  def(0x0072f710, 0, 'u32', (R, t) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp, L = () => m.u32(t);
    t = u32(t);
    save(R, u32(E - 4), 'ebp', 'esi', 'edi');
    const n = m.i32(u32(L() + 8));
    r.edi = t; r.ebp = 1;
    m.w32(u32(E - 4), n);
    r.eax = u32(n);
    let to = r.esi = 0;
    if (n > 1) {
      saveReg(R, u32(E - 0x14), 'ebx');
      c.esp = u32(E - 0x14);
      for (let i = 1; i < n; r.ebp = ++i) {
        if (c.X(L(), 0x24, to) === 0) {
          const x = r.ebx = c.X(L(), 0x24, i);
          if (x === 0) continue;
          c.X(L(), 0xc, x, to, 1);
          c.X(L(), 0xc, 0, i, 0);
          m.w32(u32(x + 8), to);
        }
        r.esi = ++to;
      }
      r.ebx = c.r0.ebx;
      r.eax = u32(n);
      c.esp = u32(E - 0x10);
    }
    if (to >= m.i32(u32(L() + 8)) || c.X(L(), 0x24, to) !== 0) { h('f7c6'); return r.eax; }
    c.X(L(), 0x14, to, m.u32(u32(L() + 8)) - 1, 1);
    const l = L();
    if (m.i32(u32(l + 8)) > to) return r.eax;                                 // untested
    if (to === 0) { h('f79a'); return c.X(l, 0x18, 1, 1); }                    // untested
    m.w32(u32(l + 0xc), to);
    const p = c.A(REALLOC, HEAP, m.u32(u32(l + 4)), to * 4);
    m.w32(u32(l + 4), p);
    return p;
  }));

  // 0072f980: a number behind a growing array's last; its place
  def(0x0072f980, 1, 'u32', (R, t, v) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    const cap = m.u32(u32(t + 0xc));
    if (m.u32(u32(t + 8)) === cap) {
      h('f98b');
      m.w32(u32(t + 0xc), cap + 0xc8);
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32((cap + 0xc8) * 4)));
    }
    const n = m.u32(u32(t + 8));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * n), v);
    m.w32(u32(t + 8), n + 1);
    return n;
  }));

  // 00785770: the links to people who are gone taken out, the array cut and
  // sorted
  def(0x00785770, 0, 'u32', (R, t) => run(R, R.sp - 8, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi', 'edi');
    r.esi = t;
    for (let i = m.i32(u32(t + 8)) - 1; i >= 0; i--) {
      r.edi = u32(i);
      const x = m.u32(c.X(t, 0x24, i));
      if (x === 0 || m.i32(u32(x + 8)) < 0) { h('5795'); c.X(t, 0x10, i, 1, 1); }
    }
    r.edi = NONE;
    const n = m.u32(u32(t + 8));
    if (n === 0) { h('57ab'); c.X(t, 0x18, 1, 1); } else {                     // (untested: none left)
      m.w32(u32(t + 0xc), n);
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(n * 4)));
    }
    const a = r.eax = m.u32(u32(t + 4)), k = m.i32(u32(t + 8));
    return a !== 0 && k >= 2 ? c.A(QSORT, null, a, k, 4, 0x00785520) : r.eax;
  }));

  // 00731670 (thiscall on the database; a field): the staff table's (+0xc)
  // thing for the number in the field; al: whether this step links it
  def(0x00731670, 1, 'u32', (R, t, slot) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t); slot = u32(slot);
    const mode = m.u8(u32(t + 0xc8));
    r.eax = lo(r.eax, mode);
    if (mode === 3) {                                                         // untested
      h('1682');
      const p = m.u32(slot);
      if (p === 0) return 0;
      const q = m.u32(p);
      if ((q & 1) === 0) return lo(q, 1);
      m.w32(slot, u32(q & ~1));
      return lo(q & ~1, 1);
    }
    if (mode !== 1 && mode !== 0) return lo(r.eax, 0);
    save(R, R.sp, 'esi');
    r.esi = slot;
    const v = m.u32(slot);
    if (v === NONE) { m.w32(slot, 0); return lo(v, 1); }
    const L = m.u32(m.u32(u32(t + 0xc)));
    if (i32(v) >= m.i32(u32(L + 8))) { h('16d1'); m.w32(slot, 0); return 1; }  // untested
    const x = c.X(L, 0x24, v);
    m.w32(slot, x);
    return lo(x, 1);
  }));

  // the links of records (the database, whether to), [the field, the
  // resolver] ...
  const links = (addr, test, list) => def(addr, 3, 'u32', (R, t, _, db, flag) => run(R, R.sp - 8, (c, r) => {
    t = u32(t); db = u32(db);
    save(R, R.sp, 'esi');
    r.esi = t;
    if (test && (flag & 0xff) === 0) return lo(r.eax, 1);                     // untested
    save(R, u32(R.sp - 4), 'edi');
    r.edi = db;
    for (const [off, f] of list) c.A(f, db, u32(t + off));
    return lo(r.eax, 1);
  }));
  links(0x0079cbf0, true, [[0x10, 0x0072eb50], [0x18, 0x00731bb0]]);
  links(0x0079d1e0, true, [[0x10, 0x00731670], [0x18, 0x0072eb50], [0x20, 0x0072eb50], [0x28, 0x0072eb50]]);
  links(0x007a1760, false, [[0xc, 0x0072eb50], [0x10, 0x00731fa0]]);
  def(0x0079d760, 3, 'u32', (R, t, _, db) => run(R, R.sp, c => lo(c.A(0x00731fa0, db, u32(t + 0xc)), 1)));

  // 0079cd40 (thiscall on an agreed transfer): read from the stream, then
  // into the database's list
  def(0x0079cd40, 6, 'u32', (R, t, s, _, db, a4, n, read) => run(R, R.sp - 0x10, (c, r, m) => {
    t = u32(t); s = u32(s);
    save(R, R.sp, 'ebx', 'ebp', 'esi', 'edi');
    Object.assign(r, { ebx: read, ebp: s, esi: t });
    if ((read & 0xff) !== 0) {
      for (const [f, off] of [[0x00974210, 0x10], [0x009741b0, 0x14], [0x00974210, 0x18], [0x009741a0, 0x1c], [0x009741a0, 0x1d], [0x009741a0, 0x1e]]) c.A(f, s, u32(t + off));
    }
    r.edi = n; r.ebx = db;
    c.A(0x0071d0b0, t, s, 0, db, a4, n, read);
    const L = m.u32(r.ebx = m.u32(u32(db + 0x70)));
    c.X(L, 0xc, t, n, 1);
    if (t !== 0) m.w32(u32(t + 8), n);
    return lo(r.eax, 1);
  }));

  // 0075d580: a nation's old records of a kind and number; made when there
  // are none and `make` says so
  def(0x0075d580, 3, 'u32', (R, t, kind, make, num) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp, L = u32(t + 0xf0);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const n = m.i16(u32(t + 0xf8));
    r.ebp = L; r.edi = 0;
    for (let i = 0; i < n; r.edi = ++i) {
      const x = r.esi = c.X(L, 0x24, i);
      if (c.x(x, 0x10) === (kind & 0xff) && c.X(x, 0x14) === u32(num)) return x;
    }
    if ((make & 0xff) === 0) return 0;
    h('d5d3');                                                                // untested
    const x = r.esi = c.A(0x00796830, null, kind);
    if (x === 0) return 0;
    c.X(x, 0x20, num);
    c.X(L, 4, x);
    return x;
  }));

  // 00769fe0: a player's word +0x34 by the byte his vf 0x68 gives (above 0xd,
  // above 5)
  def(0x00769fe0, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    if (c.x(vb(m, t), 0x68) > 0xd) { h('9ff8'); m.w16(u32(t + 0x34), 0x3fff); return r.eax; }
    if (c.x(vb(m, t), 0x68) > 5) { h('a015'); m.w16(u32(t + 0x34), 0x1fff); }
    return r.eax;
  }));

  // 0076b720: a player's contracts that are not with his club: gone
  def(0x0076b720, 0, 'u32', (R, t) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'esi');
    r.esi = t;
    r.eax = m.u32(u32(t + 4));
    let k = i8(m.u8(u32(vb(m, t, 8) + 0x50)) - 1);
    m.w8(I, k);
    if (k <= -1) return r.eax;
    save(R, u32(E - 0xc), 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    for (; k > -1; m.w8(I, --k)) {
      const n = r.ebp = m.u32(I), L = u32(vb(m, t, 8) + 0x48);
      const x = r.edi = c.X(L, 0x24, n);
      const club = () => m.u32(u32(x + 8));
      if (c.x(x, 0x1c) !== 0 || club() === 0 || c.x(club(), 0x18) === 0 || c.x(x, 0x58) === 0) continue;
      r.eax = club();
      if (club() !== 0 && c.X(vb(m, t), 0x90) !== 0 && m.u32(u32(c.X(vb(m, t), 0x90) + 0x1c)) !== club()) {
        h('b7b9');
        c.X(u32(vb(m, t, 8) + 0x48), 0x10, n, 1, 1);
      } else { h('b7d1'); m.w8(u32(x + 0x3c), m.u8(u32(x + 0x3c)) & 0xfe); }
    }
    return r.eax;
  }));

  // ---- the people read (0074aa70) -----------------------------------------------

  // 00728670: a new person of a kind (its first byte in the file): [size, the
  // exception state, the constructor]
  const KINDS = { 1: [0x100, 0, 0x00791550], 2: [0x16c, 1, 0x0076e5f0], 3: [0x1a4, 2, 0x0079a2f0], 4: [0xe0, 3, 0x00798010],
    6: [0x20, null, 0x00723220], 7: [0x30, null, 0x00401680], 8: [0xf0, 5, 0x00726de0], 9: [0x2a4, 6, 0x00771c90] };
  def(0x00728670, 1, 'u32', (R, _, kind) => {
    const E = R.sp, m = R.m;
    return guarded(R, E, 0x00a7364b, E - 0xc, c => {
      const k = i8(kind);
      if (k < 1 || k > 9) { h('8843'); return 0; }                             // untested
      if (k === 5) {
        h('kind5');
        const x = c.A(POOL_NEW, null, 0x38);
        m.w32(u32(E + 4), x);
        m.w32(u32(E - 4), 4);
        return x === 0 ? 0 : c.A(0x00721ef0, x);
      }
      h('kind' + k);
      const [size, state, make] = KINDS[k];
      const x = c.A(POOL_NEW, null, size);
      if (state !== null) { m.w32(u32(E + 4), x); m.w32(u32(E - 4), state); }
      if (x === 0) no(0x007286d9);
      return vb(m, c.A(make, x, 1));
    });
  });

  // 007418f0, 00742500: a folder's files of one type, each for the database
  // (there are none)
  for (const [a, type, each] of [[0x007418f0, 0x00af5598, 0x0073e7e0], [0x00742500, 0x00af5590, 0x0073e6a0]]) {
    def(a, 1, 'u32', (R, t, folder) => {
      const E = R.sp, m = R.m;
      t = u32(t); folder = u32(folder);
      return guarded(R, E, 0x00a74fd0, E - 0x38, (c, r) => {
        const S = c.esp, STATE = u32(E - 4), TYPE = u32(S + 0x1c), LIST = u32(S + 0xc);
        save(R, u32(E - 0x2c), 'ebx', 'ebp', 'edi');
        r.ebx = 0; r.ebp = t;
        wr(m, S, 0x10, 0, 0x14, 0, 0x18, 0, 0xc, 0x00adda04);
        m.w32(STATE, 0);
        m.w32(TYPE, 0x00ab60ac);
        c.A(0x00401090, TYPE, type);
        r.edi = folder;
        m.w8(STATE, 1);
        const got = c.x(folder, 0x14, TYPE, LIST, 0, 1);
        m.w8(u32(E + 4), got === 0 ? 1 : 0);
        m.w8(STATE, 0);
        m.w32(TYPE, 0x00ab534c);
        if (got !== 0) {                                                      // untested
          h('files');
          saveReg(R, u32(S - 4), 'esi');
          c.esp = u32(S - 4);
          for (let i = r.esi = 0; i < m.i32(u32(S + 0x14)); r.esi = ++i) c.A(each, t, u32(c.X(LIST, 0x24, i) + 0x10), folder);
        }
        m.w32(STATE, NONE);
        return c.A(0x0043ab80, LIST);
      });
    });
  }

  // 0072bf00 (thiscall on the database; a player, how many of his nation's are
  // in): al 1 when he is good enough for his nation or club to be kept
  def(0x0072bf00, 2, 'u32', (R, t, w, cnt) => run(R, R.sp - 0x18, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x1c), HIGH = u32(E + 4), HIS = u32(E - 8), V = u32(E - 0xc);
    t = u32(t); w = u32(w); cnt = i32(cnt);
    save(R, u32(E - 0xc), 'ebp', 'esi', 'edi');
    r.esi = w; r.edi = t;
    m.w32(u32(E - 4), t);
    m.w32(HIS, c.X(vb(m, w), 0x98));
    const n = r.ebp = c.X(vb(m, w), 0x60);
    const out = v => lo(r.eax, v);
    if (n === 0) { h('bf3f'); return 0; }
    r.eax = lo(r.eax, m.u8(u32(n + 0xbf)));
    if ((r.eax & 0xff) !== 0 && cnt < 0x4e2) { h('bf5e'); return out(1); }
    const mode = m.u8(u32(t + 0x100));
    r.eax = lo(r.eax, mode);
    save(R, u32(E - 0x18), 'ebx');
    c.esp = S;
    // a club's league without a reputation (vf 0x34, then vf 0x60)
    const low = club => c.X(club, 0x34) !== 0 && i8(c.X(c.X(club, 0x34), 0x60)) <= 0;
    let least, most, high;
    const zone = m.u32(u32(n + 0x88)), big = zone !== 0 && m.u8(u32(zone + 0x5c)) !== 0;
    if (mode === 2) { h('bf74'); high = 0x3c; least = 0x109a; most = 0x2710; } // untested
    else if (mode === 1) { h('bf91'); high = 0x50; least = 0x109a; most = 0x1d4c; } // untested
    else { high = 0x64; most = 0x1d4c; least = big ? 0x1482 : 0x1676; }
    m.w32(HIGH, high);
    r.ebx = least; r.edi = most;
    if (mode !== 2 && mode !== 1 && !big) {
      r.eax = zone;
      const club = m.u32(HIS);
      if (club === 0 || !low(club)) { h('c122'); return out(0); }
    }
    const rep = m.i16(u32(n + 0xbc));
    let v = rep < least ? 0 : div((rep <= most ? rep : most) - least, 0x96);
    m.w32(V, v);
    r.eax = u32(v);
    if (!big) v = i32(c.ftol(0x0072c056, v * 0.5));
    if (cnt < v) {
      const club = r.edi = m.u32(HIS);
      if (club !== 0 && low(club)) {
        h('c081');
        const x = i16(c.X(w, 4));
        r.edi = m.u32(HIGH);
        if (x > m.i32(HIGH)) return out(1);
      }
    }
    if (i16(c.X(w, 0xc)) > 0x95 || i16(c.X(w, 4)) > 0x96) { h('c093'); return out(1); }
    const md = m.u8(u32(m.u32(u32(E - 4)) + 0x100));
    r.eax = lo(r.eax, md);
    if (md === 2 || md === 1) {                                               // untested
      h('c0cf');
      const e = m.i32(HIGH);
      if (i16(c.X(w, 8)) > 0x96 || i16(c.X(w, 8)) < 0) return out(1);
      if (i16(c.X(w, 0x14)) > 0xa0 && i16(c.X(w, 4)) > e) return out(1);
      if (i16(c.X(w, 0x10)) > 0x9b && i16(c.X(w, 4)) > e) return out(1);
    }
    return out(0);
  }));

  // 0072c130 (thiscall on the database; a non-player, how many of his
  // nation's are in): the same for him
  def(0x0072c130, 2, 'u32', (R, t, w, cnt) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp, V = u32(E + 4);
    t = u32(t); w = u32(w); cnt = i32(cnt);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    r.esi = w; r.edi = t;
    const p = () => vb(m, w), out = v => lo(r.eax, v), kind = f => c.a(0x007225c0, null, c.X(p(), f)) !== 0;
    const n = r.ebx = c.X(p(), 0x60);
    const club = r.ebp = c.X(p(), 0x98);
    if (n === 0) { h('noland'); return out(0); }
    const mode = m.u8(u32(t + 0x100));
    if (mode === 2 || mode === 1) h('c17f');                                  // untested
    const most = mode === 2 ? 0x2710 : 0x1d4c, least = mode === 2 || mode === 1 ? 0x109a : 0x1482;
    const rep = m.i16(u32(n + 0xbc));
    let v = rep < least ? 0 : div((rep <= most ? rep : most) - least, 0x1f4);
    m.w32(V, v);
    r.edi = u32(v);
    const zone = r.eax = m.u32(u32(n + 0x88));
    if (zone === 0 || m.u8(u32(zone + 0x5c)) === 0) {
      v = i32(r.edi = c.ftol(0x0072c1e4, v * 0.5));
      if (c.X(p(), 0x84) === 0) {
        if (club === 0 || c.X(club, 0x34) === 0 || i8(c.X(c.X(club, 0x34), 0x60)) > 0) { h('c387'); return out(0); }
      }
    }
    if (cnt < v && (kind(0x9c) || kind(0x88))) { h('c37d:few'); return out(1); }
    if (i16(c.X(w, 8)) >= 0x96) { h('c37d:8'); return out(1); }
    if (c.X(p(), 0x84) !== 0) {
      const x = c.X(p(), 0x84);
      if ((m.i16(u32(x + 0x48)) > 0xea6 || i16(c.X(w, 0)) > 0x78) && kind(0x88)) { h('c37d:2ce'); return out(1); }
    }
    if (club !== 0 && i16(c.A(0x00754570, club)) > 0x1a5e && kind(0x9c) && i16(c.X(w, 0)) > 0x90) { h('c37d:331'); return out(1); }
    if (m.u8(u32(m.u32(u32(E - 4)) + 0x100)) === 2) {                         // untested
      h('c33e');
      if (i16(c.X(w, 4)) >= 0x96 || i16(c.X(w, 4)) < 0 || i16(c.X(w, 0)) >= 0x96 || i16(c.X(w, 0xc)) >= 0x9b || i16(c.X(w, 0x10)) >= 0xa0) return out(1);
    }
    return out(0);
  }));

  // 0072d110 (thiscall on the database; a person): al 1 when he is kept
  // whatever the numbers say: some by their own number, the clubs and nations
  // marked for it, the good ones of strong clubs, some by chance. The mode
  // is the byte +0x100 (0: the usual size).
  // The numbers are operands of the function's own code: they are read from
  // the user's exe at run time and not kept here (as game-db-main.js does
  // for 0072fec0). setExe(bytes) gives the exe in a web page.
  let own = null;
  function setExe(exe) {
    const t = GM.peSections(exe).find(s => s.va <= 0x0072d110 && 0x0072d110 < s.va + s.vsize), b = t.bytes;
    const at = v => v - t.va, u8 = v => b[at(v)], rd = v => u32(u8(v) | u8(v + 1) << 8 | u8(v + 2) << 16 | u8(v + 3) << 24);
    const odd = v => new Error('0072d110: unexpected instruction at 0x' + v.toString(16));
    // the comparisons of the person's number, 0072d11f..0072d1fe: followed
    // one by one to 0072d18a (kept) or 0072d1ff (not one of these)
    const always = id => {
      let eax = i32(id), ecx = 0, x = 0, y = 0, v = 0x0072d11f;
      for (let n = 0; n < 64; n++) {
        if (v === 0x0072d18a) return true;
        if (v === 0x0072d1ff) return false;
        if (v < 0x0072d11f || v > 0x0072d1fd) throw odd(v);
        const o = u8(v), o2 = u8(v + 1);
        if (o === 0x3d) { x = eax; y = i32(rd(v + 1)); v += 5; continue; }
        if (o === 0x83 && o2 === 0xf8) { x = eax; y = u8(v + 2) << 24 >> 24; v += 3; continue; }
        if (o === 0x2d) { eax = i32(eax - rd(v + 1)); v += 5; continue; }
        if (o === 0x0f && o2 === 0xb6 && u8(v + 2) === 0x88) { ecx = u8(u32(eax + rd(v + 3))); v += 7; continue; }
        if (o === 0xff && o2 === 0x24 && u8(v + 2) === 0x8d) { v = rd(u32(rd(v + 3) + 4 * ecx)); continue; }
        if (o === 0xeb) { v = v + 2 + (o2 << 24 >> 24); continue; }
        if (o === 0xe9) { v = v + 5 + i32(rd(v + 1)); continue; }
        const near = o === 0x0f, cc = (near ? o2 & 0x7f : o) & 0xff, len = near ? 6 : 2;
        const to = v + len + (near ? i32(rd(v + 2)) : o2 << 24 >> 24);
        if (near ? (o2 & 0xf0) !== 0x80 : (o & 0xf0) !== 0x70) throw odd(v);
        const k = cc & 0xf, yes = k === 0x4 ? x === y : k === 0x7 ? u32(x) > u32(y) : k === 0xc ? x < y : k === 0xd ? x >= y
          : k === 0xe ? x <= y : k === 0xf ? x > y : null;
        if (yes === null) throw odd(v);
        v = yes ? to : v + len;
      }
      throw odd(v);
    };
    // the nations compared one after another, in this order: 0072d769 to
    // 0072d989, a cmp, a je and 14 bytes that fetch the number again
    const lands = [];
    for (let v = 0x0072d769; v <= 0x0072d989;) {
      const o = u8(v), n = o === 0x3d ? 5 : o === 0x83 && u8(v + 1) === 0xf8 ? 3 : 0;
      if (n === 0 || u8(v + n) !== 0x0f || u8(v + n + 1) !== 0x84) throw odd(v);
      lands.push(n === 5 ? rd(v + 1) : u8(v + 2));
      v += n + 6 + 14;
    }
    own = { always, lands };
  }
  function ids() {
    if (own === null) {
      if (!node) throw new Error('0072d110: its code is not set (setExe)');
      setExe(GM.readExe());
    }
    return own;
  }
  def(0x0072d110, 1, 'u32', (R, t, x) => run(R, R.sp - 8, (c, r, m) => {
    const E = R.sp, J = u32(E + 4);
    t = u32(t); x = u32(x);
    save(R, E, 'ebp', 'esi');
    r.ebp = t; r.esi = x;
    const X = (o, f, ...a) => c.X(o, f, ...a), w = (o, f, ...a) => i16(c.X(o, f, ...a));
    const yes = () => lo(r.eax, 1), nope = () => lo(r.eax, 0);
    if (ids().always(i32(X(x, 8)))) { h('d18a'); return yes(); }
    const land = () => X(x, 0x60), zone = o => m.u32(u32(o + 0x88));
    if (land() !== 0 && zone(land()) !== 0 && X(zone(land()), 8) === 5) {
      const z = r.eax = zone(land());
      if (m.u8(u32(z + 0x5c)) !== 0) { h('d244'); return yes(); }
    }
    save(R, u32(E - 8), 'ebx', 'edi');
    c.esp = u32(E - 0x10);
    const mode = () => m.u8(u32(t + 0x100));
    // his playing and his staff marks
    const P1 = () => c.A(0x007220f0, x), N1 = () => c.A(0x007220b0, x);
    const kind = f => c.a(0x007225c0, null, X(x, f)) !== 0;
    const chance = n => c.rnd(RNG, n) === 0;
    // the club's own nation: a big zone's, and its league has no reputation
    const bigZone = club => {
      let o = r.eax = m.u32(u32(club + 0x9c));
      if (o === 0) return false;
      o = r.eax = zone(o);
      return o !== 0 && m.u8(u32(o + 0x5c)) !== 0;
    };
    const lowLeague = club => X(club, 0x34) !== 0 && i8(X(X(club, 0x34), 0x60)) <= 0;
    if (mode() === 2) {                                                       // untested
      h('d25b');
      const boss = () => X(x, 0x90), team = () => m.u32(u32(boss() + 0x1c)), nat = y => c.A(0x0074d2f0, y);
      if (X(x, 0x98) !== 0 && (m.u8(u32(X(x, 0x98) + 0xa5)) & 8) !== 0) return yes();
      if (land() !== 0 && (m.u8(u32(land() + 0x11e)) & 1) !== 0) return yes();
      if (land() !== 0 && m.u8(u32(land() + 0xbf)) !== 0) return yes();
      if (boss() !== 0 && team() !== 0) {
        m.w8(J, 0);
        if (m.i8(u32(team() + 0x60)) > 0) {
          let i = 0;
          do {
            const y = c.A(0x004027d0, team(), m.u32(J));
            if (y !== 0 && nat(y) !== 0 && m.u8(u32(nat(y) + 0xbf)) !== 0) return yes();
            m.w8(J, ++i);
          } while (i8(i) < m.i8(u32(team() + 0x60)));
        }
      }
      if (boss() !== 0 && m.i16(u32(c.A(0x004027d0, team(), 0) + 0x48)) >= 0x1b58) {
        const S1 = () => c.A(0x00722050, x);
        if (S1() !== 0 && (w(S1(), 8) > 0x69 || w(S1(), 4) > 0x50)) return yes();
        if (c.A(0x00722010, x) !== 0) return yes();
      }
      if (c.x(x, 0x68) !== 0) return yes();
      if (boss() === 0 || m.i16(u32(boss() + 0x48)) <= 0x3e8 || P1() === 0) return nope();
      if (w(P1(), 4) <= 0x3c && w(P1(), 8) <= 0x69) return nope();
      return chance(0x4b) ? yes() : nope();
    }
    const club = r.edi = X(x, 0x98);
    if (club !== 0 && (m.u8(u32(club + 0xa5)) & 8) !== 0) { h('d471'); return yes(); }
    if (land() !== 0 && (m.u8(u32(land() + 0x11e)) & 1) !== 0) { h('d490'); return yes(); }
    if (club !== 0) {
      m.w8(J, 0);
      r.eax = lo(r.eax, m.u8(u32(club + 0x60)));
      if (m.i8(u32(club + 0x60)) > 0) {
        for (let i = 0; i < m.i8(u32(club + 0x60)); m.w8(J, ++i)) {
          const y = X(u32(club + 0x58), 0x24, m.u32(J));
          if (y === 0) continue;
          const o = r.eax = m.u32(u32(y + 0x30));
          if (o !== 0 && c.x(o, 0x28) !== 0) { h('d4cd'); return yes(); }
        }
      }
    }
    if (P1() !== 0 && w(P1(), 0xc) > 0x69) { h('d4fd'); return yes(); }
    if (P1() !== 0 && (w(P1(), 8) & 0xffff) === 0xfffe) { h('d520'); return yes(); }
    // his club is of a big zone's nation with a reputation above 0xb, not in
    // a ranked league, itself above 0x1b58
    const strong = () => {
      if (club === 0 || !lowLeague(club)) return false;
      const n = r.eax = m.u32(u32(club + 0x9c));
      return n !== 0 && m.i8(u32(n + 0xa7)) > 0xb && w(club, 0x38) > 0x1b58 && bigZone(club);
    };
    if (strong()) {
      h('d5a6');
      if (N1() !== 0 && w(N1(), 0) > 0x50 && kind(0x9c)) { h('d5d9'); return yes(); }
      if (kind(0x88)) { h('d5f4'); return yes(); }
      if (c.x(x, 0x68) !== 0 && P1() !== 0 && w(P1(), 4) > 0x64) { h('d622'); return yes(); }
      if (P1() !== 0 && w(P1(), 4) > 0x3c && chance(4)) { h('d655'); return yes(); }
      if (c.x(x, 0x68) > 0x14) {
        h('d666');
        if (P1() !== 0 && w(P1(), 4) > 0x50) { h('d683'); return yes(); }     // untested
        if (N1() !== 0 && w(N1(), 0) > 0x50) { h('d6a5'); return yes(); }
      }
    }
    if (land() !== 0 && m.u8(u32(land() + 0xbf)) !== 0) {
      if (kind(0x9c) && N1() !== 0) {
        h('d6f1');
        if (w(N1(), 0) > 0x50 || w(N1(), 0xc) > 0x50) { h('d702'); return yes(); }
      }
      if (P1() !== 0 && (w(P1(), 4) > 0x28 || w(P1(), 0x10) > 0x3c)) {
        h('d75b');
        for (const k of ids().lands) if (X(land(), 8) === k) { h('land'); return yes(); }
      }
    }
    const own = club === 0 ? 0 : (r.eax = m.u32(u32(club + 0x9c)));
    if (own !== 0 && m.u8(u32(own + 0xbf)) !== 0) {
      h('d9b8');
      if (c.x(x, 0x68) !== 0) { h('d9c1'); return yes(); }
      if (X(club, 0x34) !== 0 && c.x(X(club, 0x34), 0x1c, 0) !== 0) {
        h('d9ee');
        if (c.x(x, 0x13c) !== 0 || mode() === 1) { h('d9fa'); return yes(); }
        if (w0(c.A(0x00754570, club)) > 0x2ee && P1() !== 0) {
          h('da2d');
          if (w(P1(), 0x10) > 0x41 || w(P1(), 0xc) > 0x3c || w(P1(), 0x14) > 0x41 || w(P1(), 8) > 0x64 || chance(0xfa)) { h('da94'); return yes(); }
        }
      } else {
        h('da9d');
        if (N1() !== 0 && kind(0x9c)) {
          h('dabf');
          if (w(N1(), 0) > 0x3c || c.x(x, 0x68) !== 0) { h('dad0'); return yes(); }
        }
        const n = m.u32(u32(club + 0x9c));
        if (n !== 0 && ids().lands.some(k => X(m.u32(u32(club + 0x9c)), 8) === k)) {  // untested
          h('dcbd');
          if (P1() !== 0 && (w(P1(), 4) > 0x28 || w(P1(), 8) > 0x3c)) return yes();
          if (chance(4)) return yes();
        } else {
          if (mode() !== 1) { h('dcff'); return nope(); }
          h('dd0c');                                                          // untested
          if (w0(c.A(0x00754570, club)) > 0x4e2 && chance(0xfa)) return yes();
        }
      }
    }
    // the last: a good one of a big zone's club outside its leagues, by chance
    const least = mode() === 1 ? 0x3c : 0x50, rep = mode() === 1 ? 0xcb2 : 0x109a;
    if (mode() === 1) h('dd3d');                                              // untested
    if (club === 0 || !bigZone(club) || !lowLeague(club) || P1() === 0 || w(P1(), 4) <= least) return nope();
    h('de42');
    if (X(x, 0x90) === 0 || m.i16(u32(X(x, 0x90) + 0x48)) <= rep) return nope();
    h('de62');
    return chance(0xfa) ? yes() : nope();
  }));
  const w0 = i16;

  // 0072ca10 (cdecl, the order of two numbers for qsort and bsearch)
  def(0x0072ca10, 2, 'u32', (R, _, a, b) => u32(R.m.u32(a) - R.m.u32(b)));

  // 00741ed0 (thiscall on the database; the stream, whether to choose): the
  // people one by one; those not kept leave an empty place. Per nation (they
  // come nation by nation) the numbers kept so far are held here.
  def(0x00741ed0, 2, 'u32', (R, t, FS, flag) => {
    const E = R.sp, m = R.m;
    t = u32(t); FS = u32(FS);
    return guarded(R, E, 0x00a75060, E - 0x68, (c, r) => {
      const S = c.esp, STATE = u32(E - 4), s = k => u32(S + k), d = k => m.u32(s(k)), put = (k, v) => m.w32(s(k), v);
      const LIST = s(0x4c), F = s(0x40);
      save(R, u32(E - 0x58), 'ebx', 'ebp', 'esi', 'edi');
      r.edi = 0; r.ebx = 0; r.ebp = t;
      wr(m, S, 0x1c, 0, 0x18, 0, 0x10, 0, 0x20, 0, 0x14, 0, 0x50, 0, 0x54, 0, 0x4c, 0x00c0cd78, 0x58, 0);
      m.w32(STATE, 0);
      c.A(0x009800e0, F, 0x00eee4f4);
      m.w8(STATE, 1);
      c.A(0x007418f0, t, F);
      m.w8(STATE, 0);
      c.A(0x0097f700, F);
      // the people of the agreed transfers whose clubs' nations are marked
      const agreed = list => {
        const L = () => m.u32(m.u32(u32(t + list)));
        for (let i = 0; i < m.i32(u32(L() + 8)); r.edi = ++i) {
          const x = r.esi = item(c, m, L(), i), club = m.u32(u32(x + 0x10));
          if (club === 0 || c.A(0x0074d2f0, club) === 0 || m.u8(u32(c.A(0x0074d2f0, club) + 0xbf)) === 0) continue;
          const who = m.i32(u32(x + 0xc));
          if (who <= -1) continue;
          h('agreed:' + list.toString(16));
          if (list === 0x78) { c.A(0x0072f980, LIST, who); continue; }
          // the same written out                                              // untested
          if (d(0x54) === d(0x58)) {
            const cap = d(0x58) + 0xc8;
            put(0x58, cap);
            put(0x50, c.A(REALLOC, HEAP, d(0x50), u32(cap * 4)));
          }
          m.w32(u32(d(0x50) + 4 * d(0x54)), who);
          put(0x54, d(0x54) + 1);
        }
      };
      agreed(0x78);
      agreed(0x84);
      if (d(0x50) !== 0 && i32(d(0x54)) >= 2) c.A(QSORT, null, d(0x50), d(0x54), 4, 0x0072ca10);
      r.edi = FS;
      for (const k of [0x24, 0x30, 0x34, 0x38]) c.A(0x00974210, FS, s(k));
      const T = off => m.u32(m.u32(u32(t + off)));
      for (const [k, off] of [[0x24, 0x34], [0x30, 0x38], [0x34, 0x4c], [0x38, 0x30]]) {
        const n = r.eax = d(k);
        if (i32(n) > 0) c.X(T(off), 0xc, 0, n - 1, 1);
      }
      put(0x2c, 0);
      const fail = () => {
        h('24d0');
        if (d(0x50) !== 0) c.A(FREE, null, d(0x50));
        return lo(r.eax, 0);
      };
      for (; i32(d(0x2c)) < i32(d(0x24)); put(0x2c, d(0x2c) + 1)) {
        r.ebx = d(0x50);
        if (c.a(0x00974210, FS, s(0x28)) === 0 || c.a(0x009741a0, FS, s(0x3c)) === 0) return fail();
        const x = r.esi = c.A(0x00728670, null, d(0x3c));
        if (x === 0 || c.x(x, 0xc, FS, 1, t, 1, d(0x28), 1) === 0) return fail();
        m.w8(u32(t + 0xc8), 1);
        if (c.x(x, 0x10, 1, t, 1) === 0) return fail();
        if (m.u8(u32(E + 8)) === 0) continue;                                 // untested
        if (c.X(x, 0x60) !== d(0x1c)) newLand(c, r, m, t, x, put);
        const add = k => put(k, d(k) + 1);
        let ok = c.a(0x0072d110, t, x) === 0;                                 // (true: not chosen yet)
        if (c.x(x, 0x138) !== 0) {
          if (!ok) add(0x18);
          else {
            const cnt = i32(d(0x18)), had = i32(d(0x20));
            r.edi = d(0x18);
            // the share of players: the more are in, the fewer still wanted
            let part = 0x32 - div(Math.imul(had, 0x64), cnt < 1 ? 1 : cnt);
            if (part < 0) part = 0; else if (part > 0x64) part = 0x64;
            if (m.u8(u32(t + 0x100)) === 2 || cnt <= div(Math.imul(part, i32(d(0x14))), 0x64)) {
              c.push(cnt);
              const p = c.A(0x007220f0, x);
              c.pop(1);
              if (c.a(0x0072bf00, t, p, cnt) !== 0) { h('2337'); ok = false; add(0x18); add(0x20); }
            }
            const a = r.eax = d(0x50);
            if (a !== 0 && c.A(0x00a400a6, null, u32(x + 8), a, d(0x54), 4, 0x0072ca10) !== 0) { h('236d'); ok = false; }
          }
        }
        r.ebx = ok ? 1 : 0;
        if (c.x(x, 0x13c) !== 0) {
          if (!ok) add(0x10);
          else {
            const n = d(0x10);
            c.push(n);
            const p = c.A(0x007220b0, x);
            c.pop(1);
            if (c.a(0x0072c130, t, p, n) !== 0) { h('239f'); ok = false; add(0x10); }
          }
        }
        // one number is asked about again even when chosen
        if (X8(c, x) === 0x21ce || ok) {
          let keep = false;
          if (c.x(x, 0x150) !== 0) {
            const p = r.edi = c.A(0x007220d0, x), n = c.X(vb(m, p), 0x60);
            keep = n !== 0 && (m.u8(u32(n + 0xbf)) !== 0 || i16(c.A(0x00797fe0, p)) >= 0x96);
          }
          if (!keep) { h('23fa'); c.X(T(0x34), 0xc, 0, d(0x28), 1); continue; }
          h('23f4');
        }
        const v = c.X(x, 0xac);
        if (i32(v) > -1) c.X(T(0x38), 0xc, NONE, v, 0);
        if (c.A(0x007220f0, x) !== 0) {
          const k = c.X(c.A(0x007220f0, x), 0x80);
          if (i32(k) > -1) {
            add(0x18);
            c.X(T(0x4c), 0xc, NONE, k, 0);
            const n = r.eax = d(0x1c);
            if (n !== 0) m.w32(u32(n + 0xcc), m.u32(u32(n + 0xcc)) + 1);
          }
        }
        if (c.A(0x007220b0, x) !== 0) {
          const k = c.X(c.A(0x007220b0, x), 0x1c);
          if (i32(k) > -1) {
            add(0x10);
            c.X(T(0x30), 0xc, NONE, k, 0);
            const n = r.eax = d(0x1c);
            if (n !== 0) m.w32(u32(n + 0xc8), m.u32(u32(n + 0xc8)) + 1);
          }
        }
      }
      if (d(0x50) !== 0) c.A(FREE, null, d(0x50));
      return lo(r.eax, 1);
    });
  });
  const X8 = (c, x) => c.X(x, 8);
  // another nation: the counts from 0, and how many of it are wanted (+0x14)
  function newLand(c, r, m, t, x, put) {
    const n = r.edi = c.X(x, 0x60);
    r.ebx = 0;
    put(0x1c, n); put(0x18, 0); put(0x10, 0); put(0x20, 0);
    m.w32(u32(n + 0xcc), 0);
    m.w32(u32(n + 0xc8), 0);
    if (m.u8(u32(n + 0xbf)) !== 0) { h('2218'); put(0x14, 0x186a0); return; }
    let v = div(m.i8(u32(n + 0xa7)) * 0x1f4 + m.i16(u32(n + 0xbc)), 0x14);
    const zone = m.u32(u32(n + 0x88));
    if (zone === 0) { h('225a'); v = div(v, 0xa); } else if (m.u8(u32(zone + 0x5c)) === 0) { h('2274'); v = div(v, 2); }
    const mode = m.i8(u32(t + 0x100));
    if (mode === 0) v = div(v, 2); else if (mode === 2) { h('2291'); v = i32(v * 2); } // untested
    put(0x14, v);
  }

  // 0072cec0: the people sold for next season get an offer? (nobody here)
  def(0x0072cec0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    return guarded(R, E, 0x00a737db, E - 0x20, (c, r) => {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'ebx', 'esi', 'edi');
      for (let i = m.i32(u32(m.u32(m.u32(PEOPLE)) + 8)) - 1; i > -1; i--) {
        r.ebp = u32(i);
        const s = r.esi = c.A(0x00722050, pick(c, m, PEOPLE, i));
        if (s === 0) continue;
        const has = c.X(vb(m, s), 0x90) !== 0;
        const y = r.ebx = has ? m.u32(u32(c.X(vb(m, s), 0x90) + 0x30)) : 0;
        if (y === 0 || (m.u8(u32(y + 0x62)) & 1) === 0) continue;
        h('cf70');                                                            // untested
        const con = r.edi = c.X(vb(m, s), 0xdc);
        if (con === 0 || c.x(con, 0x1c) === 5 || c.a(0x00722520, null, c.X(con, 0x18)) === 0) continue;
        const o = c.A(NEW, null, 0x40);
        m.w32(u32(E - 0x10), o);
        m.w32(u32(E - 4), 0);
        const k = o === 0 ? 0 : c.A(0x006770e0, o, y, con);
        m.w32(u32(E - 4), NONE);
        if (k !== 0) c.A(0x00760e50, vb(m, s, 8), k, con);
      }
      return r.eax;
    });
  });

  // 0072d010 (thiscall on the database; the stream): the injuries' or bans'
  // records (0x20 bytes) of those still there
  def(0x0072d010, 1, 'u32', (R, t, FS) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp, N = u32(E - 4);
    t = u32(t); FS = u32(FS);
    save(R, u32(E - 4), 'ebx', 'edi');
    r.ebx = FS; r.edi = t;
    if (c.a(0x00974210, FS, N) === 0) { h('d029'); return r.eax; }              // untested
    r.eax = m.u32(N);
    const L = () => m.u32(m.u32(u32(t + 0x70)));
    if (m.i32(N) > 0) c.X(L(), 0xc, 0, m.u32(N) - 1, 1);
    save(R, u32(E - 0xc), 'ebp', 'esi');
    c.esp = u32(E - 0x14);
    for (let i = r.ebp = 0; i < m.i32(N); r.ebp = ++i) {
      c.A(0x009741a0, FS, u32(E + 4));
      const x = r.esi = c.A(POOL_NEW, null, 0x20);
      if (x === 0) return lo(r.eax, 0);                                       // untested
      m.w32(u32(x + 0xc), 0x00ab534c);
      wr(m, x, 0, 0x00c0c55c, 0xc, 0x00c0c54c);
      if (c.x(x, 0xc, FS, 1, t, 0xe, i, 1) === 0) return lo(r.eax, 0);          // untested
      const who = m.u32(u32(x + 0x10)), P0 = m.u32(m.u32(u32(t + 0x34)));
      if (i32(who) < m.i32(u32(P0 + 8)) && c.X(P0, 0x24, who) !== 0) {
        m.w8(u32(t + 0xc8), 1);
        c.X(x, 0x10, 1, t, 1);
      } else { h('d0d2'); c.X(L(), 0xc, 0, i, 1); }
    }
    return lo(m.u32(N), 1);
  }));

  // 0074aa70 (thiscall on the database; the folder, whether to choose): the
  // people's file read, what is left closed up and linked
  def(0x0074aa70, 2, 'u32', (R, t, folder, flag) => {
    const E = R.sp, m = R.m;
    t = u32(t); folder = u32(folder);
    return guarded(R, E, 0x00a75e47, E - 0x4a0, (c, r) => {
      const S = c.esp, STATE = u32(E - 4), FS = u32(S + 0x58), NAME = u32(S + 0x1c), TYPE = u32(S - 0x1c), F = u32(S + 0xc);
      save(R, u32(E - 0x494), 'ebp', 'esi', 'edi');
      r.esi = t;
      c.A(0x00401110, FS);
      m.w32(STATE, 0);
      c.A(0x00981770, NAME, 0x00c0d8ac);
      wr(m, S, -4, 0, -8, 0, -0xc, 3, 0x18, TYPE);
      c.esp = TYPE;
      m.w32(TYPE, 0x00ab534c);
      m.w8(STATE, 1);
      m.w32(TYPE, 0x00ab60ac);
      c.A(0x00401090, TYPE, 0x00adda74);
      r.ebp = folder;
      // the type goes by value: the folder and the name below it
      m.w32(u32(S - 0x20), NAME);
      m.w32(u32(S - 0x24), folder);
      const sp = R.sp;
      R.sp = u32(S - 0x28);
      try { r.eax = u32(R.call(0x009750a0, FS, folder, NAME, TYPE, 3, 0, 0)); } finally { R.sp = sp; }
      c.esp = S;
      const failed = (r.eax & 0xff) === 0;
      m.w8(STATE, 0);
      const close = state => {                                                // untested
        m.w32(FS, 0x00ab5384);
        m.w32(STATE, state);
        c.A(0x00975390, FS);
        return lo(r.eax, 0);
      };
      if (failed) { h('ab06'); return close(2); }
      const ver = m.u16(u32(S + 0x482));
      if (ver !== 0x60 && ver !== m.u16(u32(t + 0xae))) {                      // untested
        h('ab40');
        m.w32(STATE, NONE);
        c.A(0x00401170, FS);
        return lo(r.eax, 0);
      }
      r.edi = u32(flag);
      const T = off => m.u32(u32(t + off));
      if (c.a(0x00741ed0, t, FS, flag) === 0 || c.a(0x00747630, T(0x38), FS, t, 1, flag) === 0
        || c.a(0x00747230, T(0x4c), FS, t, 1, flag) === 0 || c.a(0x00746e40, T(0x30), FS, t, 1, flag) === 0
        || c.a(0x0072d010, t, FS) === 0) {
        h('abc6');                                                            // untested
        for (const off of [0x38, 0x4c, 0x30]) {
          const L = () => m.u32(T(off));
          for (let i = 0; i < m.i32(u32(L() + 8)); r.edi = ++i) if (c.X(L(), 0x24, i) === NONE) c.X(L(), 0xc, 0, i, 0);
        }
        return close(4);
      }
      c.A(0x007350f0, t, 2);
      for (const off of [0x34, 0x38, 0x4c, 0x30, 0x70]) c.A(0x0072f710, T(off));
      c.A(0x00785770, T(0xec));
      c.A(0x0072cec0, t);
      c.A(0x007303c0, t, folder, flag);
      c.A(0x00980170, F, folder);
      m.w8(STATE, 3);
      c.A(0x00742500, t, F);
      m.w8(STATE, 0);
      c.A(0x0097f700, F);
      c.A(0x0072fec0, t);
      m.w32(STATE, NONE);
      return lo(c.A(0x00401170, FS), 1);
    });
  });

  // ---- the records of people and teams (00656e30, 006b3a50) ----------------------

  // a file object (0xac bytes) for a type and a name given by value and a
  // folder: `slot` gets its address, `at1` and `at2` those of the two values.
  // states: [the name's, the folder text's, the call's]; text: the folder is
  // made for the call (from 00eee4e0, at `text`), made(): it is
  function fileObject(c, m, S, STATE, slot, at1, at2, name, make, folder, states, made) {
    const o = c.A(NEW, null, 0xac);
    m.w32(u32(S + slot), o);
    if (o === 0) return 0;                                                    // untested
    const TYPE = u32(S - 0x10), NAME = u32(S - 0x4c);
    c.esp = TYPE;
    m.w32(u32(S + at1), TYPE);
    m.w32(TYPE, 0x00ab60ac);
    c.A(0x00401090, TYPE, 0x00ab6258);
    c.esp = NAME;
    m.w32(u32(S + at2), NAME);
    m.w8(STATE, states[0]);
    c.A(0x00981770, NAME, name);
    if (made) {
      m.w8(STATE, states[1]);
      const f = c.A(0x009800e0, folder, 0x00eee4e0);
      made();
      m.w32(STATE, states[2]);
      c.A(make, o, f);
    } else {
      m.w8(STATE, states[1]);
      c.A(make, o, folder);
    }
    c.esp = S;
    return c.r.eax;
  }

  // 00656e30 (thiscall on the people's records): the file object, and an
  // empty history for each non-player
  def(0x00656e30, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a69cf6, E - 0x34, (c, r) => {
      const S = c.esp, F = u32(S + 0x1c);
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      Object.assign(r, { ebx: 0, edi: t });
      c.A(0x009800e0, F, 0x00eee4e0);
      m.w32(STATE, 0);
      m.w32(u32(t + 8), fileObject(c, m, S, STATE, 0x10, 0x14, 0x18, 0x00bfbc30, 0x00656a20, F, [2, 1]));
      m.w8(STATE, 0);
      for (let i = r.esi = 0; i < m.i32(u32(m.u32(m.u32(PEOPLE)) + 8)); r.esi = ++i) {
        const x = r.edi = pick(c, m, PEOPLE, i);
        if (c.A(0x00722010, x) === 0) continue;
        const o = c.A(NEW, null, 0xf0);
        m.w32(u32(S + 0x18), o);
        m.w8(STATE, 3);
        const k = r.ebp = o === 0 ? 0 : c.A(0x00654960, o);
        m.w8(STATE, 0);
        m.w32(u32(c.A(0x00722010, x) + 0x2c), k);
      }
      m.w32(STATE, NONE);
      return c.A(0x0097f700, F);
    });
  });

  // 007967c0: a best scorers' record: its four texts; 007967a0: and its memory
  def(0x007967c0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a77989, E - 0x14, (c, r) => {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      r.esi = t;
      [0x34, 0x28, 0x14, 8].forEach((k, i) => {
        if (i === 0) m.w32(STATE, 3); else m.w8(STATE, 3 - i);
        c.A(0x0097acb0, u32(t + k));
      });
      m.w32(t, 0x00c1cbd0);
      return r.eax;
    });
  });
  def(0x007967a0, 1, 'u32', (R, t, flag) => run(R, R.sp - 4, (c, r) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    c.A(0x007967c0, t);
    if (flag & 1) c.A(DELETE, null, t);
    return t;
  }));

  // 006b3a50 (thiscall on the teams' records): four file objects; two empty
  // team lists and a record for every national team and club, with what the
  // database says of their best scorers (kind 9)
  def(0x006b3a50, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a6c263, E - 0x44, (c, r) => {
      const S = c.esp, s = k => u32(S + k), F = s(0x20), F2 = s(0x2c);
      save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
      Object.assign(r, { ebx: 0, ebp: 0, edi: t });
      m.w32(s(0x14), t);
      m.w32(s(0x10), 0);
      c.A(0x009800e0, F, 0x00eee4e0);
      m.w32(STATE, 0);
      let made = 0;
      const own = bit => () => { made |= bit; m.w32(s(0x10), made); };
      m.w32(u32(t + 0x18), fileObject(c, m, S, STATE, 0x18, 0x10, 0x1c, 0x00bffa14, 0x006b0640, F, [2, 1]));
      m.w8(STATE, 0);
      m.w32(u32(t + 0x1c), fileObject(c, m, S, STATE, 0x1c, 0x18, 0x10, 0x00bffa00, 0x006b33a0, F, [4, 3]));
      m.w8(STATE, 0);
      m.w32(u32(t + 0x20), fileObject(c, m, S, STATE, 0x1c, 0x18, 0x10, 0x00bff9ec, 0x006b07f0, F2, [6, 7, 9], own(1)));
      m.w32(STATE, 0);
      if (made & 1) { made &= ~1; c.A(0x0097f700, F2); }
      m.w32(u32(t + 0x24), fileObject(c, m, S, STATE, 0x1c, 0x18, 0x10, 0x00bff9dc, 0x006b0cc0, F2, [0xc, 0xd, 0xf], own(2)));
      m.w32(STATE, 0);
      if (made & 2) c.A(0x0097f700, F2);
      const season = c.A(0x009824d0, null, m.u8(0x00d0d309));
      m.w32(s(0x10), season);
      // the man a record names (his number at `id`, else made from the two
      // names and put into the database)
      const man = (x, id, n1, n2, state) => {
        const v = m.u32(u32(x + id));
        if (v !== NONE) { const p = c.A(0x004d48e0, m.u32(PEOPLE), v); if (p !== 0) { h('known'); return p; } }
        const o = c.A(POOL_NEW, null, 0x38);
        m.w32(s(0x1c), o);
        m.w8(STATE, state);
        let p = 0;
        if (o !== 0) {
          const k = m.u32(0x00d54f70);
          m.w32(0x00d54f70, k + 1);
          p = c.A(0x00796da0, o, k, u32(x + n1), u32(x + n2));
        }
        m.w8(STATE, 0);
        if (p !== 0) c.A(0x0072e3d0, DB, p);
        return p;
      };
      const team = x => {
        const one = (size, make) => { const o = c.A(NEW, null, size); return o === 0 ? 0 : c.A(make, o); };
        m.w32(u32(x + 0x50), one(0x3d8, 0x006aa9b0));
        const b = one(0x3d8, 0x006aa9b0);
        m.w32(u32(x + 0x4c), b);
        m.w32(u32(x + 0x54), one(0x6c, 0x006a9e70));
        return b;
      };
      const NATIONAL = 0x00d54edc;
      for (let i = r.ebx = 0; i < m.i32(u32(m.u32(m.u32(NATIONAL)) + 8)); r.ebx = ++i) {
        const x = r.edi = pick(c, m, NATIONAL, i);
        m.w32(s(0x18), x);
        team(x);
        const y = r.esi = c.A(0x00755f60, x, 9, 0, NONE);
        if (y === 0 || c.a(0x00435950, season) !== 0) continue;
        if (m.u16(u32(y + 0x20)) !== 0) {
          h('3d8e');
          const p = r.ebp = man(y, 4, 8, 0x14, 0x11);
          if (p !== 0) c.A(0x006abc30, season, p, x, m.u16(u32(y + 0x20)), 0);
        }
        if (m.u16(u32(y + 0x40)) !== 0) {
          h('3e17');
          const p = r.ebp = man(y, 0x24, 0x28, 0x34, 0x12);
          if (p !== 0) c.A(0x006abc30, season, p, x, 0, m.u16(u32(y + 0x40)));
        }
        c.A(0x006ac3a0, x, y);
      }
      for (let i = r.ebx = 0; i < m.i32(u32(m.u32(m.u32(CLUBS)) + 8)); r.ebx = ++i) {
        const x = r.esi = pick(c, m, CLUBS, i);
        const b = r.edi = team(x);
        const y = r.esi = c.A(0x0075d580, x, 9, 0, NONE);
        if (y === 0 || c.a(0x00435950, season) !== 0) continue;
        if (m.u16(u32(y + 0x20)) !== 0) {
          h('3f80');
          const p = man(y, 4, 8, 0x14, 0x13);
          if (p !== 0) {
            m.w16(u32(b + 0x388), m.u16(u32(y + 0x20)));
            m.w32(u32(b + 0x38c), r.ebp = m.u32(u32(p + 8)));
          }
        }
        // (the original's slip: the last national team's, not this club)
        c.A(0x006ac3a0, m.u32(s(0x18)), y);
      }
      m.w32(STATE, NONE);
      return c.A(0x0097f700, F);
    });
  });

  // ---- the contracts (005d9d20, 006c9d70) ------------------------------------------

  // is the date at a before the one at b (years unsigned, days signed)
  const sooner = (m, y, d, b) => y < m.u16(u32(b + 6)) || (y === m.u16(u32(b + 6)) && i16(d) < m.i16(u32(b + 4)));
  const noDate = (m, d) => m.u16(u32(d + 6)) === 0x76c && m.u16(u32(d + 4)) === 0;

  // 005d9d20 (thiscall on the contracts; the generator): each person's
  // contracts: those that end within 90 days or after 2011 get a new end,
  // by his age and his nation's season; each player his worth and wage
  def(0x005d9d20, 1, 'u32', (R, t, G) => {
    const E = R.sp, m = R.m, A = u32((E - 4) & ~7), STATE = u32(A - 4);
    G = u32(G);
    saveReg(R, u32(E - 4), 'ebp');
    return guarded(R, A, 0x00a62198, A - 0x88, (c, r) => {
      const S = c.esp, s = k => u32(S + k), d = k => m.u32(s(k)), put = (k, v) => m.w32(s(k), v), TMP = s(0x44), LIMIT = s(0x3c);
      save(R, u32(A - 0x7c), 'ebx', 'esi', 'edi');
      r.ebp = u32(E - 4);
      const people = r.esi = m.u32(PEOPLE);
      const n = r.edi = m.u32(u32(m.u32(people) + 8));
      r.ebx = 0;
      put(0x18, 0);
      put(0x2c, people);
      put(0x38, n);
      // f with v already pushed, then the call that takes it
      const late = (v, f, fn) => { c.push(v); const x = f(); c.pop(1); return c.A(fn, x, v); };
      const day = late(0x5a, () => c.A(0x004357a0, c.A(0x009824d0, null, m.u8(0x00d0d309))), 0x009761a0);
      m.w32(LIMIT, DATE_VT);
      m.w16(u32(LIMIT + 4), m.u16(u32(day + 4)));
      m.w16(u32(LIMIT + 6), m.u16(u32(day + 6)));
      m.w32(STATE, 0);
      put(0x24, 0);
      const thisYear = () => m.u16(0x00d54f9e), season = () => m.u16(0x00d54faa);
      const setDate = (date, ...a) => c.A(0x009773e0, date, ...a);
      // the month his club's nation ends its season (6: none)
      const month = con => {
        const club = m.u32(u32(con + 8));
        let v = 6;
        if (c.x(club, 0x18) !== 0) {
          const nat = r.eax = m.u32(u32(m.u32(u32(con + 8)) + 0x9c));
          if (nat !== 0) v = c.A(0x006c29f0, nat);
        }
        m.w8(s(0x14), v);
      };
      for (let i = 0; i < i32(n); put(0x24, ++i)) {
        const x = r.edi = item(c, m, m.u32(d(0x2c)), i);
        put(0x10, x);
        const p = c.A(0x00722030, x);
        put(0x1c, p);
        if (p === 0) continue;
        r.esi = p;
        const o = () => vb(m, p), kindIs = (fn, k) => c.a(fn, null, k) !== 0;
        if (kindIs(0x007225c0, c.X(o(), 0x9c)) && c.X(o(), 0x90) !== 0) {
          const boss = r.ebx = late(1, () => c.X(o(), 0x90), 0x0074f5b0);
          if (boss !== c.A(0x007220b0, x)) {                                  // untested
            h('9e4b');
            c.X(o(), 0x1e8, 0x14);
            const club = m.u32(u32(c.X(o(), 0x90) + 0x1c));
            c.push(0, NONE, 0);
            const y = c.X(o(), 0x90);
            c.pop(3);
            c.X(club, 0x2c, d(0x10), 0x14, y, 0, NONE, 0);
          }
        }
        if (c.x(o(), 0x88) !== 0 && c.X(o(), 0x84) !== 0 && kindIs(0x00722530, c.X(o(), 0x88)) && !kindIs(0x007225c0, c.X(o(), 0x88))) {
          h('9f1b');
          const team = r.edi = m.u32(u32(c.X(o(), 0x84) + 0x1c));
          r.ebx = m.u32(team);
          c.push(1, 1, 0);
          const k = c.X(o(), 0x88);
          c.push(k);
          const who = c.A(0x007ce5c0, o());
          c.pop(4);
          c.X(team, 0x30, who, k, 0, 1, 1);
        }
        r.ebx = DATE_VT; r.edi = 0x76c;
        m.w32(TMP, DATE_VT);
        m.w16(u32(TMP + 4), 0);
        m.w16(u32(TMP + 6), 0x76c);
        m.w8(STATE, 1);
        const joined = noDate(m, c.X(o(), 0xa0));
        m.w8(STATE, 0);
        m.w32(TMP, DATE_VT);
        if (joined) {                                                         // untested
          h('9fbd');
          const D = s(0x6c), back = c.rnd(G, 0x258) + 0x12c;
          const y = c.A(0x00995b80, TODAY, D, back);
          c.push(y);
          m.w8(STATE, 2);
          c.pop(1);
          c.X(o(), 0x12c, y);
          m.w8(STATE, 0);
          m.w32(D, DATE_VT);
        }
        if (m.u8(u32(p + 0x50)) === 0 && c.A(0x00722050, o()) !== 0) {
          h('a020');
          late(0, () => c.A(0x00722050, o()), 0x007852e0);
          late(0, () => c.A(0x00722050, o()), 0x00769f00);
        }
        let j = i8(m.u8(u32(p + 0x50)) - 1);
        m.w8(s(0x20), j);
        for (; j >= 0; m.w8(s(0x20), --j)) contract(p);
      }
      const key = m.u8(0x00d0d312), last = c.A(0x009824d0, null, key);
      // (009824d0 pushes the key once more; three bytes of it are the upper ones
      // of the kind that 006c9d70 puts into new clauses)
      m.w32(u32(S - 0xc), key);
      return c.A(0x006c9d70, last);

      // one contract of p's (the number at S+0x20)
      function contract(p) {
        r.edi = p;
        const con = r.ebx = c.X(u32(p + 0x48), 0x24, d(0x20));
        put(0x10, con);
        const him = c.A(0x00722050, vb(m, p));
        c.push(p);
        c.pop(1);
        r.esi = him;
        c.X(con, 0x60, p);
        const D = r.edi = u32(con + 0x1c), y = () => m.u16(u32(D + 6));
        const early = () => sooner(m, y(), m.u16(u32(D + 4)), LIMIT);
        const o = () => vb(m, him);
        if (early() || y() > 0x7db) { h('a0bc'); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0); }
        if (noDate(m, D)) newEnd();
        put(0x18, d(0x18) | 1);
        const was = !(y() === 0x76c && m.u16(u32(D + 4)) === 1) && m.u16(u32(con + 0x1a)) < 0x7bc;
        put(0x18, d(0x18) & ~1);
        if (was) {                                                            // untested
          h('a4ca');
          month(con);
          setDate(u32(con + 0x14), 1, d(0x14), (season() + 1) & 0xffff, 0);
        }
        if (him !== 0) worth(him);

        function newEnd() {
          const club = () => m.u32(u32(con + 8));
          const plain = () => club() !== 0 && c.x(club(), 0x18) !== 0 && c.A(0x00755b70, club()) !== 0;
          // so many years older than he is now, on his birthday
          const birthday = (k1, k2, s1, s2) => {
            const q = o();
            put(k1 === 0x54 ? 0x28 : 0x30, q);
            const adult = i8(c.A(0x0074f120, c.A(0x00755b70, club())));
            const more = r.ebx = i8(adult - c.x(q, 0x28, 0));
            const a = c.X(o(), 0x5c, s(k1));
            put(k1 === 0x54 ? 0x28 : 0x30, a);
            c.push(s(k2));
            m.w8(STATE, s1);
            c.pop(1);
            const b = c.X(o(), 0x5c, s(k2));
            put(k1 === 0x54 ? 0x30 : 0x28, b);
            const yr = lo16(b, more + thisYear());
            c.push(0);
            m.w8(STATE, s2);
            c.push(yr);
            const mon = c.A(0x00976160, a);
            c.push(mon);
            const dd = c.A(0x00976110, b);
            c.pop(3);
            setDate(D, dd, mon, yr, 0);
            m.w32(s(k2), DATE_VT);
            m.w8(STATE, 0);
            m.w32(s(k1), DATE_VT);
          };
          if (him !== 0 && i8(c.X(o(), 0x28, 0)) < 0x11) {
            if (i8(c.X(o(), 0x28, LIMIT)) >= 0x11 && plain()) { h('a153'); birthday(0x54, 0x4c, 3, 4); } else { h('a206'); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 1); }
            return;
          }
          if (early() && him !== 0 && plain()) {
            const q = r.ebx = o();
            const adult = i8(c.A(0x0074f120, c.A(0x00755b70, club())));
            m.w8(s(0xf), adult);
            if (i8(c.X(q, 0x28, 0)) < adult) { h('a2b2'); birthday(0x64, 0x5c, 5, 6); return; }
          }
          if (early()) {
            month(con);
            const q = () => vb(m, p);
            r.ebx = p;
            if (i8(c.X(q(), 0x28, 0)) >= 0x23) { h('a3db'); setDate(D, 1, d(0x14), (season() + 1) & 0xffff, 0); return; }
            if (i8(c.X(q(), 0x28, 0)) >= 0x1d) {
              h('a408');
              c.push(0);
              m.w16(s(0x34), season());
              const k = c.rnd(G, 2);
              c.pop(1);
              setDate(D, 1, d(0x14), u32(k + d(0x34) + 1), 0);
              return;
            }
            h('a427');
            setDate(D, 1, d(0x14), (season() + 2) & 0xffff, 0);
            return;
          }
          h('a43c');                                                          // untested
          month(con);
          setDate(D, 1, d(0x14), (season() + 2) & 0xffff, 0);
        }
      }

      // a player's worth from his club's view, and the wage he looks for
      function worth(him) {
        const o = () => vb(m, him);
        if (c.X(o(), 0x98) !== 0) {
          h('a52f');
          const z = c.X(o(), 0x98);
          m.w32(u32(him + 0x8c), c.X(z, 8));
        }
        let v = r.ebx = c.X(him, 0x1c);
        c.push(0);
        put(0x10, v);
        const k = c.X(him, 8);
        c.push(k, 1);
        const club = c.X(o(), 0x98);
        c.pop(3);
        const rate = c.A(0x0067e930, him, club, 1, k, 0);
        c.A(0x00769f00, him, rate);
        let w = r.edi = 0;
        put(0x28, 0);
        if (c.X(o(), 0x98) !== 0) {
          c.push(0, him);
          const z = c.X(o(), 0x98);
          c.pop(2);
          w = r.edi = c.A(0x00685e10, z, him, 0);
          put(0x28, w);
        }
        if (v === 0) { h('a5d2'); v = w; put(0x10, v); }
        if (i32(v) > i32(w * 2)) { h('a5f6'); v = w; } else if (i32(w) * 0.8 > i32(v)) { h('a5f6:low'); v = w; }
        r.ebx = v;
        c.A(0x007852e0, him, v);
      }
    });
  });

  // 006c9d70 (thiscall on the wages): in the nations' leagues with a wage
  // rule, each player's basic clause five times his wage
  def(0x006c9d70, 0, 'u32', (R, t) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp, PAIR = u32(E - 8), I = u32(E - 0x10), X = u32(E - 0x14);
    t = u32(t);
    m.w32(u32(E - 0xc), t);
    if (m.u32(CLUBS) === 0) return r.eax;                                     // untested
    r.eax = m.u32(PEOPLE);
    if (r.eax === 0) return 0;                                                // untested
    const clubs = () => m.i32(u32(m.u32(m.u32(CLUBS)) + 8)), people = () => m.i32(u32(m.u32(m.u32(PEOPLE)) + 8));
    save(R, u32(E - 0x14), 'esi');
    m.w32(I, 0);
    save(R, u32(E - 0x18), 'ebx', 'ebp', 'edi');
    c.esp = u32(E - 0x24);
    for (let i = 0; i < clubs(); m.w32(I, ++i)) {
      r.esi = i;
      const x = r.ebp = pick(c, m, CLUBS, i);
      m.w32(X, x);
      if (x === 0) continue;
      const league = () => c.X(x, 0x20, 1);
      if (league() === 0 || m.u32(u32(league() + 0x28)) === 0 || m.u32(u32(m.u32(u32(league() + 0x28)) + 0x4c)) === 0) continue;
      if (c.A(0x00807b90, m.u32(u32(m.u32(u32(league() + 0x28)) + 0x4c))) === 0) continue;
      h('9e48');
      for (let j = r.ebx = 0; j < people(); r.ebx = ++j) {
        const y = pick(c, m, PEOPLE, j);
        const s = y === 0 ? 0 : c.A(0x00722050, y);
        if (s === 0) continue;
        r.esi = s;
        const at_ = r.edi = c.A(0x00723c90, vb(m, s));
        if (at_ === 0 || c.A(0x0074d2f0, at_) === 0 || c.A(0x0074d2f0, at_) !== x) continue;
        const team = c.A(0x00723c90, vb(m, s));
        const con = r.edi = c.X(vb(m, s), 0xe4, team);
        if (con === 0) continue;
        h('9f06');
        const wage = () => c.X(s, 0x1c);
        const e = r.ebp = c.A(0x006c07d0, t, con);
        if (e !== 0 && i32(wage()) > 0) { h('9f21'); m.w32(u32(e + 4), Math.imul(wage(), 5)); } else if (i32(wage()) > 0) {
          h('9f3b');
          m.w8(PAIR, 0);
          const v = Math.imul(wage(), 5);
          c.X(u32(con + 0x58), 4, m.u32(PAIR), v);
        }
        r.ebp = x;
      }
    }
    return u32(clubs());
  }));

  // ---- the transfers agreed (006dba50) ---------------------------------------------

  // 006c8080 (thiscall on the transfers): who may leave for nothing: his age
  // against his nation's; the others into the list (+0x470), sorted
  def(0x006c8080, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a6dd5b, E - 0x28, (c, r) => {
      const S = c.esp;
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      Object.assign(r, { ebx: 0, esi: t });
      m.w32(u32(S + 0x14), t);
      m.w32(u32(S + 0x10), 0);
      const nation = o => c.A(0x0074d2f0, o);
      for (let i = 0; i < m.i32(u32(m.u32(m.u32(PEOPLE)) + 8)); r.ebx = ++i, m.w32(u32(S + 0x10), i)) {
        const x = r.esi = pick(c, m, PEOPLE, i);
        const p = r.edi = c.A(0x00722050, x);
        if (p === 0) continue;
        c.A(0x00769fe0, p);
        const club = r.ebp = c.A(0x00723c90, x);
        if (club === 0 || c.A(0x007220f0, x) === 0) continue;
        const has = c.A(0x006c02f0, t, club);
        if (has === 0 || c.a(0x00807590, has, x) === 0) continue;
        if (c.X(x, 0x90) === 0 || nation(c.X(x, 0x90)) === 0) continue;
        const born = m.u16(u32(c.X(x, 0xa0) + 6)), now = m.u16(0x00d54f9e);
        r.ebp = lo16(club, born); r.ebx = lo16(i, now);
        const age = i8(c.A(0x0075b9b0, nation(c.X(x, 0x90))));
        if (now - born >= age) {
          h('81ab');
          c.push(0xf, 9);
          const y = nation(c.X(x, 0x90));
          c.pop(2);
          c.A(0x00761d90, vb(m, p, 8), y, 9, 0xf);
          continue;
        }
        h('81d5');
        const o = c.A(NEW, null, 0x10);
        m.w32(u32(S + 0x18), o);
        m.w32(STATE, 0);
        let k = 0;
        if (o !== 0) {
          const who = r.ebx = vb(m, p);
          c.push(r.ebp);
          const y = nation(c.X(vb(m, p), 0x90));
          c.pop(1);
          k = c.A(0x006bfcd0, o, who, y, r.ebp);
        }
        r.edi = k;
        m.w32(STATE, NONE);
        if (k === 0) return r.eax;                                            // untested
        c.X(m.u32(u32(m.u32(u32(k + 0xc)) + 0x88)), 8);
        c.X(u32(t + 0x470), 4, k);
        m.w8(u32(x + 0x10), m.u8(u32(x + 0x10)) | 4);
      }
      const a = r.eax = m.u32(u32(t + 0x474)), n = m.i32(u32(t + 0x478));
      return a !== 0 && n >= 2 ? c.A(QSORT, null, a, n, 4, 0x006c2cc0) : r.eax;
    });
  });

  // 006c82b0 (thiscall on the transfers): the clubs people are at against
  // their contracts: a man lent out goes back and is lent again; the
  // contracts with other clubs go
  def(0x006c82b0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, A = u32((E - 4) & ~7), STATE = u32(A - 4);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    return guarded(R, A, 0x00a6cce8, A - 0x48, (c, r) => {
      const S = c.esp, s = k => u32(S + k), d = k => m.u32(s(k)), K = s(0x14);
      r.ebp = u32(E - 4);
      save(R, u32(A - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(s(0x24), t);
      const L = m.u32(m.u32(PEOPLE)), n = m.i32(u32(L + 8));
      r.esi = u32(n);
      m.w32(s(0x2c), n);
      const lent = c.A(0x00435870, c.A(0x00435a80, L)) & 0xff;
      m.w8(s(0x13), lent);
      m.w32(s(0x1c), 0);
      for (let i = 0; i < n; m.w32(s(0x1c), ++i)) one(pick(c, m, PEOPLE, i));
      return u32(i32(n) > 0 ? n : 0);

      function one(x) {
        let p = 0;
        r.esi = x;
        if (x !== 0) {
          const him = r.ebp = c.A(0x00722050, x);
          p = r.edi = c.A(0x00722030, x);
          if (him !== 0 && lent !== 0 && c.x(him, 0x50, s(0x20), s(0x18)) !== 0) {
            const good = k => {
              const club = r.eax = d(k);
              return club !== 0 && m.u32(u32(club + 0x9c)) !== 0 && c.a(0x0075ba00, m.u32(u32(club + 0x9c))) !== 0;
            };
            if (good(0x20) && good(0x18)) { h('83cb'); again(x, p); } else { h('854e'); c.A(0x0076b720, him); }
            return;
          }
        } else r.edi = 0;                                                     // untested
        const FOUND = s(0x12);
        m.w8(FOUND, 0);
        if (p === 0) return;
        let k = i8(m.u8(u32(p + 0x50)) - 1);
        m.w8(K, k);
        for (; k > -1; m.w8(K, --k)) {
          const con = r.esi = c.X(u32(p + 0x48), 0x24, m.u32(K));
          if (con === 0 || c.x(con, 0x1c) !== 0) continue;
          const o = () => vb(m, p);
          if (m.u8(FOUND) === 0 && c.X(o(), 0x90) !== 0) {
            const with_ = r.ebp = m.u32(u32(con + 8));
            if (with_ === m.u32(u32(c.X(o(), 0x90) + 0x1c))) {
              h('84bf');
              m.w8(u32(con + 0x3c), m.u8(u32(con + 0x3c)) & 0xfe);
              m.w8(FOUND, 1);
              continue;
            }
          }
          h('8557');
          c.X(o(), 0xec, con);
        }
      }
      // back to the club that lent him, and lent once more
      function again(x, p) {
        const team = r.ebp = c.X(x, 0x90);
        c.X(d(0x18), 0x2c, x, 1, 0, 0, NONE, 1);
        c.X(x, 0x1e4, team);
        const o = r.ebp = c.A(0x006c7790, d(0x24), x, 0);
        if (o === 0) return;                                                  // untested
        let k = i8(m.u8(u32(p + 0x50)) - 1);
        r.ebx = k & 0xff;
        m.w8(K, k);
        if (k <= -1) return;                                                  // untested
        const L = u32(p + 0x48), TMP = s(0x30), end = u32(o + 8);
        m.w32(s(0x28), L);
        for (; k > -1; m.w8(K, --k)) {
          const con = r.esi = c.X(L, 0x24, m.u32(K));
          if (con === 0 || c.x(con, 0x1c) !== 0) continue;
          const a = c.A(0x00547b90, con, TMP);
          r.edi = end;
          c.push(end);
          m.w32(STATE, 0);
          c.pop(1);
          const near = i32(c.A(0x00975ee0, a, end)) < 0x32;
          m.w32(STATE, NONE);
          m.w32(TMP, DATE_VT);
          if (!near) continue;
          h('8525');
          const y = c.A(0x009761a0, end, 0x16c);
          m.w16(u32(con + 0x22), m.u16(u32(y + 6)));
          m.w16(u32(con + 0x20), m.u16(u32(y + 4)));
        }
      }
    });
  });

  // 006c5340 (thiscall on the transfers; one of the database's loans): the
  // man goes to the club for the time given, on a contract of its own
  def(0x006c5340, 1, 'u32', (R, t, rec) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    rec = u32(rec);
    return guarded(R, E, 0x00a6cc7d, E - 0x30, (c, r) => {
      const S = u32(E - 0x38), s = k => u32(S + k), D = s(0x1c), D2 = s(0x24);
      save(R, u32(E - 0x28), 'esi', 'edi');
      r.edi = 0;
      m.w32(s(0x14), 0);
      const now = c.A(0x009824d0, null, m.u8(0x00d0d309));
      m.w32(s(0x10), now);
      c.push(m.u8(0x00d0d309));
      const last = c.A(0x009824d0, null, m.u8(0x00d0d31f));
      c.pop(1);
      m.w32(s(0x18), last);
      r.esi = rec;
      const who = () => m.u32(u32(rec + 0xc)), to = () => m.u32(u32(rec + 0x10)), team = () => m.u32(u32(to() + 0x1c));
      if (who() === 0 || to() === 0 || c.A(0x00722030, who()) === 0) { h('56b3'); return r.eax; }
      if (team() === 0 || c.x(team(), 0x18) === 0) { h('56b3:to'); return r.eax; }
      save(R, u32(E - 0x30), 'ebp');
      c.esp = u32(E - 0x34);
      const from = r.ebp = c.A(0x00723c90, who());
      m.w32(u32(E + 4), from);
      if (from === 0) { h('56b2'); return 0; }
      if (m.u32(u32(from + 0x1c)) === team()) { h('56b2:same'); return r.eax; }
      save(R, u32(E - 0x34), 'ebx');
      c.esp = S;
      const start = r.ebx = u32(rec + 0x14), end = u32(rec + 0x1c);
      const none = () => { m.w32(D, DATE_VT); m.w16(u32(D + 4), 0); m.w16(u32(D + 6), 0x76c); };
      // a start in the first half of 2003, before the season: over already
      let old = false;
      if (c.a(0x00420d80, start, c.A(0x0040d3b0, D2, 1, 7, 0x7d3, 0)) !== 0) {
        h('5411');
        none();
        c.push(D);
        m.w32(STATE, 1);
        m.w32(s(0x14), 3);
        c.pop(1);
        old = c.a(0x00401200, start, D) === 0 && c.a(0x00420d80, start, c.A(0x004357a0, now)) !== 0;
      }
      m.w32(STATE, NONE);
      if (old) { h('56b1:old'); return r.eax; }
      r.ebx = end;
      none();
      if (c.a(0x00401200, end, D) !== 0) { h('56b1:open'); return r.eax; }
      if (c.a(0x00461390, end, c.A(0x004357a0, now)) !== 0) { h('56b1:past'); return r.eax; }
      const con = r.ebp = c.X(who(), 0xe4, from);
      if (con === 0) { h('56b1:con'); return 0; }
      if (c.a(0x00461390, c.A(0x00547b90, con, D2), end) !== 0) {
        h('54e2');
        m.w16(u32(con + 0x22), m.u16(u32(end + 6)));
        m.w16(u32(con + 0x20), m.u16(u32(end + 4)));
      }
      if (c.X(who(), 0xe0) !== 0) { h('56b1:e0'); return r.eax; }
      if (c.a(0x00722520, null, c.X(who(), 0x9c)) === 0) { h('56b1:job'); return r.eax; }
      if (c.a(0x00722530, null, c.X(who(), 0x9c)) !== 0) { h('56b1:job2'); return r.eax; }
      if (c.A(0x007220f0, who()) !== 0 && c.x(c.A(0x007220f0, who()), 0x50, 0, 0) !== 0) { h('56b1:lent'); return r.eax; }
      r.eax = lo(r.eax, m.u8(u32(to() + 0x24)));
      if ((r.eax & 0xff) !== 0) { h('56b1:24'); return r.eax; }
      if (m.u32(u32(c.A(0x0074d2e0, to()) + 0x9c)) === 0) { h('56b1:land'); return r.eax; }
      h('5581');
      const a = [who(), team(), NONE, 0, 1, 0, 0, 0, 0];
      c.push(...a.slice().reverse());
      const deals = c.A(0x007caf70, a[0]);
      c.pop(9);
      const how = c.A(0x007cda50, deals, ...a);
      c.X(team(), 0x2c, who(), 1, how, 0, NONE, 0);
      const o = c.A(NEW, null, 0x40);
      m.w32(s(0x14), o);
      m.w32(STATE, 2);
      const k = r.edi = o === 0 ? 0 : c.A(0x006bfab0, o);
      m.w32(u32(k + 8), team());
      m.w8(u32(k + 0xc), m.u8(u32(team() + 0x10)));
      m.w32(u32(k + 0x10), m.u32(u32(con + 0x10)));
      r.ebp = start;
      m.w32(STATE, NONE);
      none();
      if (c.a(0x00401200, start, D) !== 0) {                                  // untested
        h('562c');
        m.w16(u32(k + 0x1a), m.u16(0x00d54f9e));
        m.w16(u32(k + 0x18), m.u16(0x00d54f9c));
      } else {
        m.w16(u32(k + 0x1a), m.u16(u32(start + 6)));
        m.w16(u32(k + 0x18), m.u16(u32(start + 4)));
      }
      m.w16(u32(k + 0x22), m.u16(u32(end + 6)));
      m.w16(u32(k + 0x20), m.u16(u32(end + 4)));
      m.w8(u32(k + 0x25), 2);
      if (m.u32(u32(m.u32(u32(E + 4)) + 0x30)) === m.u32(u32(to() + 0x30))) { h('5677'); m.w8(u32(k + 0x3c), m.u8(u32(k + 0x3c)) & 0xfe); }
      c.push(k);
      const staff = c.A(0x00722030, who());
      c.pop(1);
      c.A(0x0075ef70, staff, k);
      if (who() !== 0 && c.A(0x007220f0, who()) !== 0) {
        const club = to();
        c.push(club);
        const p = c.A(0x007220f0, who());
        c.pop(1);
        c.A(0x006b8db0, last, p, club);
      }
      return r.eax;
    });
  });

  // 006d9140 (thiscall on the transfers; one of the database's agreed
  // moves): an offer accepted at once, with the contract that follows
  def(0x006d9140, 1, 'u32', (R, t, rec) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), ARG = u32(E + 4);
    t = u32(t); rec = u32(rec);
    return guarded(R, E, 0x00a6dd91, E - 0x2c, (c, r) => {
      const P0 = u32(E - 0x20), OUT = u32(E - 0x1c);
      save(R, u32(E - 0x20), 'ebx', 'ebp');
      r.ebp = rec; r.ebx = t;
      save(R, u32(E - 0x28), 'esi');
      r.esi = 0;
      m.w32(u32(E - 0x10), t);
      const who = () => m.u32(u32(rec + 0xc)), to = () => m.u32(u32(rec + 0x10));
      const p = who() !== 0 ? c.A(0x00722030, who()) : 0;
      m.w32(P0, p);
      const deals = c.A(0x009824d0, null, m.u8(0x00d0d30f));
      m.w32(u32(E - 0x14), deals);
      r.eax = p;
      if (p === 0 || to() === 0 || c.A(0x0074d2f0, to()) === 0 || c.x(who(), 0x138) === 0) { h('93a7'); return r.eax; }
      if (c.A(0x007220f0, who()) !== 0 && c.x(c.A(0x007220f0, who()), 0x50, 0, 0) !== 0) { h('93a7:lent'); return r.eax; }
      if ((c.A(0x006c98a0, t, who(), 0) & 0xffff) !== 0) { h('93a7:busy'); return r.eax; }
      // a new thing, its address in the argument's place while it is made
      const make = (size, ctor, state) => {
        const x = c.A(NEW, null, size);
        m.w32(ARG, x);
        m.w32(STATE, state);
        const y = x === 0 ? 0 : c.A(ctor, x);
        return y;
      };
      const offer = r.esi = make(0x54, 0x00719e40, 0);
      save(R, u32(E - 0x2c), 'edi');
      c.esp = u32(E - 0x30);
      r.edi = NONE;
      m.w32(STATE, NONE);
      if (offer === 0) return r.eax;                                          // untested
      c.X(offer, 0, who(), to(), m.u32(u32(rec + 0x1c)), 0);
      m.w8(u32(offer + 0x3e), 1);
      m.w8(u32(offer + 0x18), 1);
      c.A(0x006d6700, t, offer, 0);
      const link = r.ebx = make(0x20, 0x0078fc50, 1);
      m.w32(STATE, NONE);
      if (link === 0) return r.eax;                                           // untested
      const con = r.edi = make(0x68, 0x00522ca0, 2);
      m.w32(STATE, NONE);
      if (con === 0) return r.eax;                                            // untested
      c.A(0x0069a510, con, p, m.u32(u32(m.u32(u32(offer + 8)) + 0x1c)), 1, m.u32(u32(offer + 0x14)), 0);
      m.w32(u32(link + 4), con);
      m.w32(u32(link + 0xc), m.u32(u32(offer + 0x1c)));
      m.w8(u32(link + 8), 2);
      if (m.i8(u32(rec + 0x24)) < 1) { h('92ef'); m.w8(u32(rec + 0x24), 3); }   // untested
      const kind = m.i8(u32(rec + 0x24));
      h('kind:' + kind);                                                      // (only 2 and 3 tested)
      m.w8(ARG, kind >= 1 && kind <= 4 ? 1 << kind : 0x20);
      const sum = r.eax = m.u32(u32(rec + 0x20));
      if (i32(sum) > 0) { h('932c'); m.w32(u32(con + 0x10), sum); }              // untested
      const month = c.A(0x006c29f0, c.A(0x0074d2f0, m.u32(u32(offer + 8))));
      const start = u32(con + 0x14);
      m.w8(OUT, month);
      r.ebp = u32(rec + 0x14);
      m.w16(u32(start + 6), m.u16(u32(rec + 0x1a)));
      m.w16(u32(start + 4), m.u16(u32(rec + 0x18)));
      const end = c.A(0x00765500, null, OUT, start, m.u32(OUT), m.u32(ARG));
      m.w16(u32(con + 0x22), m.u16(u32(end + 6)));
      m.w16(u32(con + 0x20), m.u16(u32(end + 4)));
      m.w32(OUT, DATE_VT);
      c.A(0x005dba10, deals, p, link, 0, 0);
      return c.A(0x006c7c90, t, offer, u32(rec + 0x14));
    });
  });

  const api = { PORTS: P, SPEC, HIT, setExe, fixedNumbers: ids };
  if (node) module.exports = api;
  else root.CMGameNewN2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
