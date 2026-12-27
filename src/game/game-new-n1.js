// W2C-N1: the main flow of commands 4 and 5: a new game's database read from
// its files (0043f750, 0074a2f0) and its corrections (007356d0); the
// competitions' settings (007b0580); which clubs and competitions stay and
// the lists rebuilt with these only (00736290, 0073ddb0); the staff missing
// at clubs and nations (0073e360, 0073b7c0); command 5 as a whole (0043e360),
// ported from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md,
// section 18).
//
// Conventions as in game-new-n2.js: a port is fn(R, ecx, ...stack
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

  // the branches taken (labels; read by src/test/game-new-n1.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const RAND = 0x00982790, RNG = 0x00eee510, NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, QSORT = 0x00a4010e;
  const PEOPLE = 0x00d54efc, NATIONS = 0x00d54ef4, CLUBS = 0x00d54edc, DATE_VT = 0x00ab53bc, DB = 0x00d54ec8;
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

  // a register of which only the low byte is written (unknown: stays so)
  const low = (v, b) => (v === undefined || v === null ? v : lo(v, b));
  const neg = (m, x) => m.i32(u32(x + 8)) < 0;                     // out of the database (its number below 0)

  // ---- the numbers in 007356d0's code ------------------------------------------
  // The clubs, people and sums it names are operands of its own code: they
  // are read from the user's exe at run time and not kept here. setExe(bytes)
  // gives the exe in a web page.
  let own = null;
  function setExe(exe) {
    const t = GM.peSections(exe).find(s => s.va <= 0x007356d0 && 0x007356d0 < s.va + s.vsize), b = t.bytes;
    const u8 = v => b[v - t.va], rd = v => u32(u8(v) | u8(v + 1) << 8 | u8(v + 2) << 16 | u8(v + 3) << 24);
    const is = (v, ...x) => x.forEach((k, i) => { if (u8(v + i) !== k) throw new Error('007356d0: unexpected instruction at 0x' + (v + i).toString(16)); });
    const push = v => { is(v, 0x68); return rd(v + 1); };          // push imm32
    // 007358e3..00735c73: push kind; push b; push a; mov ecx, esi; call 007309b0
    const pairs = [];
    for (let v = 0x007358e3; v !== 0x00735c73; v += 0x13) {
      is(v, 0x6a);
      is(v + 0xc, 0x8b, 0xce, 0xe8);
      if (u32(v + 0x13 + rd(v + 0xf)) !== 0x007309b0) throw new Error('007356d0: unexpected call at 0x' + (v + 0xe).toString(16));
      pairs.push([push(v + 7), push(v + 2), u8(v + 1)]);
    }
    // the eleven blocks from 00735c86: a person, a club, a byte
    const tips = [0x00735c86, 0x00735cd4, 0x00735d20, 0x00735d6c, 0x00735db8, 0x00735e04, 0x00735e50, 0x00735e9c, 0x00735ee8, 0x00735f34, 0x00735f80].map((v, i) => {
      const k = i === 0 ? 2 : 0;                                   // (the first sets bl too)
      is(v + 0x3d + k, 0xc6, 0x44, 0x24, 0x1e);
      return [push(v + 3), push(v + 0x16 + k), u8(v + 0x41 + k)];
    });
    const one = {};
    for (const v of [0x007356ee, 0x0073578d, 0x0073589b, 0x007358b0, 0x007358c8, 0x00735fcc, 0x00735fdd, 0x0073619e, 0x007361af, 0x007361b4]) one[v] = push(v);
    own = { pairs, tips, one };
  }
  function numbers() {
    if (own === null) {
      if (!node) throw new Error('007356d0: its code is not set (setExe)');
      setExe(GM.readExe());
    }
    return own;
  }

  // ---- small ones -----------------------------------------------------------------

  // deleting destructors (flag 1: the memory back): [address, destructor,
  // size in the pool, or null for the heap]
  for (const [a, d, n] of [[0x0075b680, 0x0075b4d0, 0x138], [0x00752300, 0x00752330, 0xd0],
    [0x0073e1e0, 0x0073e200, null], [0x0073e2a0, 0x0073e2c0, null], [0x009800c0, 0x0097f700, null]]) {
    def(a, 1, 'u32', (R, t, flag) => run(R, R.sp - 4, (c, r) => {
      t = u32(t);
      save(R, R.sp, 'esi');
      r.esi = t;
      c.A(d, t);
      if (flag & 1) { if (n === null) c.A(DELETE, null, t); else c.A(POOL_DELETE, null, t, n); }
      return t;
    }));
  }

  // a list's destructor: its things through vf 0x28, the block, then the
  // base's. [address, handler, vtable, count's width, the base's: a function
  // or, for the last one, its vtable]
  const count = (m, x, w) => (w === 4 ? m.i32(x) : m.i16(x));
  const zero = (m, x, w) => (w === 4 ? m.w32(x, 0) : m.w16(x, 0));
  for (const [a, handler, vt, w, base, last] of [
    [0x0073e200, 0x00a746e8, 0x00c0e00c, 4, 0x00739b70], [0x00739b70, 0x00a74088, 0x00c0da38, 4, 0x00733340], [0x00733340, 0x00a73ba8, 0x00c0ce94, 4, 0x00ae4450, true],
    [0x0073e2c0, 0x00a74708, 0x00c0e03c, 4, 0x00739c10], [0x00739c10, 0x00a740a8, 0x00c0da68, 4, 0x007333f0], [0x007333f0, 0x00a73bc8, 0x00c0cec4, 4, 0x00c0c954, true],
    [0x00752190, 0x00a76268, 0x00c12094, 2, 0x007518c0], [0x007518c0, 0x00a76208, 0x00c12064, 2, 0x00751040], [0x00751040, 0x00a76198, 0x00c11fa8, 2, 0x00c11f14, true]]) {
    def(a, 0, 'u32', (R, t) => {
      const E = R.sp, m = R.m, V = u32(t + 4), N = u32(t + 8);
      t = u32(t);
      return guarded(R, E, handler, E - 0x18, (c, r) => {
        save(R, u32(E - 0x10), 'ebp', 'esi');
        r.ebp = 0; r.esi = t;
        m.w32(u32(E - 0x10), t);
        m.w32(t, vt);
        m.w32(u32(E - 4), 0);
        r.eax = m.u32(V);
        const drop = () => { c.A(FREE, null, m.u32(V)); m.w32(V, 0); };
        if (m.u32(V) !== 0) {
          h('things:' + w);                                                   // (untested: 2)
          save(R, u32(E - 0x18), 'edi');
          const edi = r.edi;
          r.edi = 0;
          if (count(m, N, w) > 0) {
            save(R, u32(E - 0x1c), 'ebx');
            const ebx = r.ebx;
            c.esp = u32(E - 0x20);
            for (let i = 0; i < count(m, N, w); r.edi = ++i) {
              r.ebx = u32(4 * i);
              c.X(t, 0x28, u32(m.u32(V) + 4 * i));
              m.w32(u32(m.u32(V) + 4 * i), 0);
            }
            r.ebx = ebx;
            c.esp = u32(E - 0x18);
          }
          r.edi = edi;
          r.eax = m.u32(V);
          if (m.u32(V) !== 0) drop();
        }
        if (last) {
          r.eax = m.u32(V);
          zero(m, N, w);
          m.w32(t, base);
          if (m.u32(V) !== 0) { h('last'); drop(); }                          // untested
          zero(m, N, w);
          return r.eax;
        }
        zero(m, N, w);
        zero(m, u32(t + 0xc), w);
        m.w32(u32(E - 4), NONE);
        return c.A(base, t);
      });
    });
  }

  // 00752330: a nation's destructor
  def(0x00752330, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4);
    t = u32(t);
    return guarded(R, E, 0x00a762bc, E - 0x1c, (c, r) => {
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      m.w32(u32(E - 0x10), t);
      Object.assign(r, { ebx: 0, esi: t, edi: m.u32(0x00ab51dc) });
      const drop = (off, k) => {
        const x = m.u32(u32(t + off));
        if (x !== 0) { h('2330:' + k); c.A(FREE, null, x); m.w32(u32(t + off), 0); }   // (untested: c4, 7c, 7c:2, 60:2)
      };
      m.w32(STATE, 4);
      m.w32(u32(t + 0xc0), 0x00c11e90);
      drop(0xc4, 'c4');
      m.w8(u32(t + 0xc8), 0);
      c.A(0x00752190, u32(t + 0xa8));
      m.w32(u32(t + 0x78), 0x00c11fd8);
      drop(0x7c, '7c');
      m.w8(u32(t + 0x80), 0);
      m.w8(u32(t + 0x84), 0);
      m.w32(u32(t + 0x78), 0x00c11ebc);
      drop(0x7c, '7c:2');
      m.w8(u32(t + 0x80), 0);
      m.w32(u32(t + 0x6c), 0x00adb57c);
      drop(0x70, '70');
      m.w8(u32(t + 0x74), 0);
      m.w32(u32(t + 0x5c), 0x00c11f50);
      drop(0x60, '60');
      m.w16(u32(t + 0x64), 0);
      m.w16(u32(t + 0x68), 0);
      m.w32(u32(t + 0x5c), 0x00ab5f4c);
      drop(0x60, '60:2');
      m.w16(u32(t + 0x64), 0);
      m.w32(u32(t + 0x50), 0x00adb57c);
      drop(0x54, '54');
      m.w8(u32(t + 0x58), 0);
      m.w32(STATE, 5);
      c.A(0x0097acb0, u32(t + 0x10));
      m.w32(t, 0x00ab53dc);
      return r.eax;
    });
  });

  // links to things out of the database: gone
  for (const [a, ...off] of [[0x0079ccb0, 0x18], [0x007934e0, 0x3c], [0x007a1840, 0x10], [0x007a1a20, 0xc], [0x0079cfe0, 0x18, 0x1c, 0x20, 0x24]]) {
    def(a, 0, 'u32', (R, t) => {
      const m = R.m;
      let x = 0;
      for (const k of off) {
        x = m.u32(u32(t + k));
        if (x !== 0 && neg(m, x)) { h('gone:' + (a >>> 0).toString(16)); m.w32(u32(t + k), 0); }
      }
      return x;
    });
  }

  // 00752e80 (thiscall on a club or nation): its events (+0x64) about people
  // (kinds 1 and 4) who are out of the database: gone
  def(0x00752e80, 0, 'u32', (R, t) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp, I = u32(E - 4), L = u32(t + 0x64);
    t = u32(t);
    m.w32(I, t);
    let k = i8(m.u8(u32(t + 0x6c)) - 1);
    r.eax = lo(r.eax, k);
    m.w8(I, k);
    if (k < 0) return r.eax;
    save(R, u32(E - 4), 'ebp', 'esi', 'edi');
    r.esi = L;
    for (; k >= 0; m.w8(I, --k)) {
      const n = r.ebp = m.u32(I), e = r.edi = c.X(L, 0x1c, n);
      if (m.u8(u32(e + 1)) === 1) {
        r.eax = m.u32(u32(e + 4));
        if (r.eax !== 0 && neg(m, r.eax)) { h('2eb3'); c.X(L, 0x10, n, 1, 1); }
      }
      if (m.u8(u32(e + 1)) === 4) {                                           // untested
        h('2ec5');
        const x = r.edi = m.u32(u32(e + 4));
        if (x !== 0) {
          r.eax = m.u32(u32(x + 8));
          if (neg(m, x)) c.X(L, 0x10, n, 1, 1);
        }
      }
    }
    return r.eax;
  }));

  // 007572f0 (thiscall on a club): the clubs (+0xe8) and competitions (+0xdc)
  // it names that are out of the database: gone; then its events
  def(0x007572f0, 0, 'u32', (R, t) => {
    t = u32(t);
    run(R, R.sp - 0x14, (c, r, m) => {
      const E = R.sp, I = u32(E - 4);
      m.w32(I, t);
      save(R, I, 'ebx', 'ebp', 'esi', 'edi');
      const ebx = r.ebx;
      let k = i8(m.u8(u32(t + 0xf0)) - 1);
      r.ebp = t; r.ebx = low(ebx, k);
      m.w8(I, k);
      const A = r.esi = u32(t + 0xe8);
      while (k >= 0) {
        const n = r.edi = m.u32(I), x = m.u32(c.X(A, 0x24, n));
        if (x !== 0 && neg(m, x)) { h('7329'); c.X(A, 0x10, n, 1, 1); }       // untested
        r.ebx = low(ebx, --k);
        m.w8(I, k);
      }
      const B = u32(t + 0xdc);
      let i = r.esi = (m.u16(u32(t + 0xe4)) - 1) & 0xffff;
      if (i16(i) <= -1) return;
      r.edi = B;
      for (; i16(i) > -1; r.esi = i = u32(i - 1)) {
        if (c.x(c.X(B, 0x24, i), 0x1c) !== 0) { h('7367'); c.X(B, 0x10, i, 1, 1); }
      }
    });
    return u32(at(R, R.sp, 0x00752e80, t));
  });

  // 0075f5e0 (thiscall on a person's part): his nation, events and things
  // liked that are out of the database: gone
  def(0x0075f5e0, 0, 'u32', (R, t) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi', 'edi');
    const ebx = r.ebx;
    r.esi = t;
    const a = m.u32(u32(t - 0x7c));
    if (a !== 0 && neg(m, a)) { h('f5f4'); m.w32(u32(t - 0x7c), 0); }          // untested
    const L = () => m.u32(u32(t - 0x34));
    r.eax = L();
    if (L() !== 0) {
      let k = i8(m.u8(u32(L() + 8)) - 1);
      r.ebx = low(ebx, k);
      m.w8(I, k);
      if (k >= 0) {
        save(R, u32(E - 0x10), 'ebp');
        const ebp = r.ebp;
        c.esp = u32(E - 0x14);
        while (k >= 0) {
          const n = r.ebp = m.u32(I), e = r.edi = c.X(L(), 0x1c, n);
          for (const kind of [1, 4]) {
            if (m.u8(u32(e + 1)) !== kind) continue;
            r.eax = m.u32(u32(m.u32(u32(e + 4)) + 8));
            if (i32(r.eax) < 0) { h('f62f:' + kind); c.X(L(), 0x10, n, 1, 1); }  // (untested: 4)
          }
          r.ebx = low(ebx, --k);
          m.w8(I, k);
        }
        c.esp = u32(E - 0x10);
        r.ebp = ebp;
      }
    }
    let k = i8(m.u8(u32(t - 0x64)) - 1);
    r.ebx = low(ebx, k);
    m.w8(I, k);
    if (k < 0) return r.eax;
    const B = r.esi = u32(t - 0x6c);
    while (k >= 0) {
      const n = r.edi = m.u32(I), x = r.eax = m.u32(u32(c.X(B, 0x24, n) + 8));
      if (x !== 0 && neg(m, x)) { h('f68a'); c.X(B, 0x10, n, 1, 1); }
      r.ebx = low(ebx, --k);
      m.w8(I, k);
    }
    return r.eax;
  }));
  // calls through a virtual base (as in game-new-n2.js)
  for (const [a, off, to] of [[0x00798240, 0x18, 0x0075f5e0], [0x0076d8d0, -0xcc, 0x0075f5e0], [0x00726580, 0, 0x0075f5e0], [0x00790af0, 0, 0x0078fec0]]) {
    def(a, 0, 'u32', (R, t) => at(R, R.sp, to, u32(t - R.m.u32(u32(t - 4)) - off)));
  }

  // 00755b10: the club that uses a club's first link (+0x58), or 0
  def(0x00755b10, 0, 'u32', (R, t) => {
    const m = R.m, n = m.i8(u32(t + 0x60));
    if (n === 0) return 0;
    if (n < 0) return m.u32(0x90);                                            // (reads through 0) untested
    h('5b1c');
    return m.u32(u32(vat(R, u32(R.sp - 8), u32(t + 0x58), 0x24, 0) + 0x90));
  });

  // 007563e0, 00756e00: a club's trainers (+0xcc) and scouts, by its links
  def(0x007563e0, 0, 'u32', (R, t) => lo(eaxOf(R), R.m.u8(u32(t + 0xcc))));
  def(0x00756e00, 0, 'u32', (R, t) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp, I = u32(E - 4), L = u32(t + 0x58), n = m.i8(u32(t + 0x60));
    save(R, u32(E - 8), 'ebx');
    const ebx = r.ebx;
    r.ebx = low(ebx, 0);
    m.w8(u32(E - 5), n);
    m.w8(I, 0);
    r.eax = lo(r.eax, n);
    let s = 0;
    if (n > 0) {
      save(R, u32(E - 0xc), 'esi');
      r.esi = L;
      let i = 0;
      do {
        const x = c.X(L, 0x24, m.u32(I));
        if (x !== 0) { h('6e30'); s = (s + m.u8(u32(x + 0x58))) & 0xff; }
        r.ebx = low(ebx, s);
        i = i8(m.u8(I) + 1);
        r.eax = lo(r.eax, i);
        m.w8(I, i);
      } while (i < n);
    }
    return lo(r.eax, s);
  }));

  // 007a1f70 (thiscall on two sets of places; a club; ret 4): al 1 when one
  // of its links' competitions, or of its other ones, still takes clubs of
  // no league (a place is used then)
  def(0x007a1f70, 1, 'u32', (R, t, club) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp, I = u32(E - 4), L = u32(club + 0x58);
    t = u32(t); club = u32(club);
    m.w32(I, t);
    save(R, I, 'ebx', 'ebp', 'edi');
    const ebx = r.ebx, n = () => m.i8(u32(club + 0x60));
    r.ebp = club; r.edi = t; r.ebx = low(ebx, 0);
    r.eax = lo(r.eax, n());
    m.w8(I, 0);
    let got = 0;
    const take = e => {
      if (e === 0) return;
      const k = m.u16(u32(e + 6));
      if (i16(k) >= m.i16(e)) return;
      h('1ff3');                                                              // untested
      got = 1;
      r.ebx = low(ebx, 1);
      m.w16(u32(e + 6), k + 1);
    };
    if (n() > 0) {
      save(R, u32(E - 0x10), 'esi');
      let i = 0;
      do {
        const x = r.esi = c.X(L, 0x24, m.u32(I));
        const comp = m.u32(u32(x + 0x30));
        if (comp !== 0 && c.A(0x0074d2f0, x) !== 0) {
          if (c.X(comp, 8) === 0x13dbb8) {
            h('1fc7');
            const v = c.A(0x0074d2f0, x);
            take(c.X(u32(t + 0xc), 0x1c, m.u32(u32(v + 8))));
          } else take(c.X(t, 0x1c, m.u32(u32(m.u32(u32(x + 0x30)) + 8))));
        }
        const z = r.esi = m.u32(u32(x + 0x40));
        if (z !== 0) { h('2001'); r.esi = m.u32(u32(z + 8)); take(c.X(t, 0x1c, r.esi)); }   // untested
        m.w8(I, i = i8(m.u8(I) + 1));
      } while (i < n());
    }
    return lo(r.eax, got);
  }));

  // 00435380 (thiscall; a byte, a date, a thing): put down
  def(0x00435380, 3, 'u32', (R, t, a, date, x) => {
    const m = R.m;
    m.w8(u32(t + 0xb), a);
    m.w16(u32(t + 0x12), m.u16(u32(date + 6)));
    m.w16(u32(t + 0x10), m.u16(u32(date + 4)));
    const n = m.u32(u32(x + 8));
    m.w32(u32(t + 0x14), n);
    return n;
  });
  // 00436ae0 (thiscall on the game; a number): its generator (+0x1c) started
  def(0x00436ae0, 1, 'u32', (R, t, n) => run(R, R.sp - 4, (c, r, m) => {
    const E = R.sp;
    m.w32(u32(E - 0x10), 0x00ab534c);
    m.w32(u32(E - 4), u32(E - 0x10));
    return c.A(0x00982980, u32(t + 0x1c), 0x00add728, n, n);
  }));
  // 0065ce30: the manager of number [00d0d32a]
  def(0x0065ce30, 0, 'u32', R => run(R, R.sp, (c, r, m) => c.A(0x009824d0, null, m.u8(0x00d0d32a))));

  // 00796520: al 1 when the thing a club's record names (+8) is out of the
  // database
  def(0x00796520, 0, 'u8', (R, t) => {
    const x = R.m.u32(u32(t + 8));
    return lo(x, x !== 0 && neg(R.m, x) ? 1 : 0);
  });

  // 0072bcb0: an empty agreed transfer
  def(0x0072bcb0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    wr(m, t, 0x10, 0, 0x18, 0, 0x20, 0, 0x28, 0, 0, 0x00c0c5b4, 0xc, 0x00c0c5a4);
    m.w16(u32(t + 0x14), 0xffff);
    for (const k of [0x1c, 0x24, 0x2c]) m.w8(u32(t + k), 0xff);
    return t;
  });

  // a new thing for one of the database's lists: the pool's memory, its
  // constructor
  function made(c, m, E, size, make) {
    const x = c.A(POOL_NEW, null, size);
    m.w32(u32(E - 0x10), x);
    m.w32(u32(E - 4), 0);
    return (c.r.esi = x === 0 ? 0 : c.A(make, x));
  }
  // 0072e500 (thiscall on the database; a number, two texts; ret 0xc): put
  // into the list at +0x54
  def(0x0072e500, 3, 'u32', (R, t, n, a, b) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    return guarded(R, E, 0x00a7388f, E - 0x18, (c, r) => {
      save(R, u32(E - 0x10), 'esi', 'edi');
      r.edi = t;
      const x = made(c, m, E, 0x30, 0x0072bd60);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(x + 4), n);
      c.A(0x0097cef0, u32(x + 0x10), a);
      c.A(0x0097cef0, u32(x + 0x20), b);
      const k = c.X(m.u32(m.u32(u32(t + 0x54))), 4, x);
      m.w32(u32(x + 8), k);
      return k;
    });
  });
  // 00730860 (thiscall on the database; a competition, three clubs, two
  // dates, a sum, a byte; ret 0x20): put into the list at +0x5c
  def(0x00730860, 8, 'u32', (R, t, comp, a, b, from, to, sum, kind, d) => {
    const E = R.sp, m = R.m, clubs = () => m.u32(0x00d54f20);
    t = u32(t);
    return guarded(R, E, 0x00a73a5f, E - 0x18, (c, r) => {
      save(R, u32(E - 0x10), 'esi', 'edi');
      r.edi = t;
      const x = made(c, m, E, 0x34, 0x007a1a40);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(x + 0xc), c.A(0x0044de60, m.u32(0x00d54f2c), comp));
      m.w32(u32(x + 0x10), c.A(0x00547fb0, clubs(), a));
      m.w32(u32(x + 0x14), c.A(0x00547fb0, clubs(), b));
      m.w16(u32(x + 0x1e), m.u16(u32(from + 6)));
      m.w16(u32(x + 0x1c), m.u16(u32(from + 4)));
      m.w16(u32(x + 0x26), m.u16(u32(to + 6)));
      m.w16(u32(x + 0x24), m.u16(u32(to + 4)));
      m.w32(u32(x + 0x28), sum);
      m.w8(u32(x + 0x2c), kind);
      m.w32(u32(x + 0x30), c.A(0x00547fb0, clubs(), d));
      const k = c.X(m.u32(m.u32(u32(t + 0x5c))), 4, x);
      m.w32(u32(x + 8), k);
      return k;
    });
  });
  // 00754560: a rival put into a club's list
  def(0x00754560, 1, 'u32', (R, t, x) => vat(R, R.sp, u32(t + 0xe8), 4, x));
  // 007309b0 (thiscall on the database; two clubs' numbers, a kind; ret 0xc):
  // each the other's rival
  def(0x007309b0, 3, 'u32', (R, t, a, b, kind) => run(R, R.sp - 8, (c, r, m) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    r.edi = t;
    const x = r.esi = c.A(0x0040f330, m.u32(u32(t + 0x14)), a);
    const y = r.edi = c.A(0x0040f330, m.u32(u32(t + 0x14)), b);
    if (x === 0 || y === 0) { h('0a2a'); return r.eax; }                      // untested
    const link = (of, to, side) => {
      const k = c.A(NEW, null, 8);
      if (k === 0) return false;                                              // untested
      if (side === 0) { save(R, u32(E - 8), 'ebx'); r.ebx = low(r.ebx, kind); c.esp = u32(E - 0xc); }
      m.w32(k, to);
      m.w8(u32(k + 5), kind);
      m.w8(u32(k + 4), side);
      c.A(0x00754560, of, k);
      return true;
    };
    if (link(x, y, 0)) link(y, x, 1);
    return r.eax;
  }));
  // 00730a30 (thiscall on the database; the number of a kept record, a
  // club's own; ret 8): a club made
  def(0x00730a30, 2, 'u32', (R, t, rec, id) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    return guarded(R, E, 0x00a73a82, E - 0x18, (c, r) => {
      save(R, u32(E - 0x10), 'esi', 'edi');
      r.edi = t;
      const x = made(c, m, E, 0x144, 0x007a1b80);
      m.w32(u32(E - 4), NONE);
      if (x === 0) return r.eax;                                              // untested
      m.w32(u32(x + 4), id);
      const o = c.A(0x00404230, m.u32(u32(t + 0x18)), rec);
      m.w32(u32(x + 0x138), o);
      if (o !== 0) {
        m.w32(u32(o + 0x50), x);
        m.w32(u32(x + 0x9c), m.u32(u32(m.u32(u32(x + 0x138)) + 0x4c)));
      } else { h('0ab2'); m.w32(u32(x + 0x9c), 0); }                          // untested
      const k = c.X(m.u32(m.u32(u32(t + 0x14))), 4, x);
      m.w32(u32(x + 8), k);
      return k;
    });
  });

  // records read from the database's stream (s, ?, the database, a, their
  // number, whether to read), then put into its list. [address, fields (a
  // reader and an offset, or an offset whose own vf 0x10 reads), the list's
  // offset]. al 0 when a read fails.
  const D4 = 0x00974210, D2 = 0x009741b0, D1 = 0x009741a0;
  for (const [a, fields, list] of [
    [0x007a1520, [[D4, 0xc], [D4, 0x10], [0, 0x14], [0, 0x1c]], 0x78],
    [0x007a1860, [[D4, 0xc], [D4, 0x10], [0, 0x14], [D4, 0x1c], [D4, 0x20], [D1, 0x24]], 0x84]]) {
    def(a, 6, 'u32', (R, t, s, _, db, a4, n, read) => run(R, R.sp - 8, (c, r, m) => {
      const E = R.sp;
      t = u32(t); s = u32(s); db = u32(db);
      save(R, E, 'esi', 'edi');
      r.esi = t; r.edi = s;
      for (const [f, off] of fields) {
        if ((f === 0 ? c.x(u32(t + off), 0x10, s) : c.a(f, s, u32(t + off))) === 0) { h('short'); return lo(r.eax, 0); }   // untested
      }
      save(R, u32(E - 8), 'ebx', 'ebp');
      r.ebx = u32(n); r.ebp = db;
      c.esp = u32(E - 0x10);
      if (c.a(0x0071d0b0, t, s, 0, db, a4, n, read) === 0) { h('kept out'); return r.eax; }   // untested
      return lo(c.A(0x00775af0, m.u32(u32(db + list)), t, n, 1), 1);
    }));
  }
  // 0079d810: the same with two fields the older files do not have
  def(0x0079d810, 6, 'u32', (R, t, s, _, db, a4, n, read) => run(R, R.sp - 8, (c, r, m) => {
    const E = R.sp, ver = () => m.u16(u32(db + 0xae));
    t = u32(t); s = u32(s); db = u32(db);
    save(R, E, 'esi', 'edi');
    r.esi = t; r.edi = s;
    for (const [f, off] of [[D4, 0xc], [D4, 0x10], [D2, 0x14]]) if (c.a(f, s, u32(t + off)) === 0) { h('d845'); return lo(r.eax, 0); }   // untested
    save(R, u32(E - 8), 'ebp');
    r.ebp = db;
    c.esp = u32(E - 0xc);
    if (ver() < 0x62) { h('d870'); m.w32(u32(t + 0x18), 0); }                  // untested
    else if (c.a(D4, s, u32(t + 0x18)) === 0) { h('d86a'); return r.eax; }     // untested
    if (ver() < 0x6b) { h('d896'); m.w8(u32(t + 0x16), 1); }                   // untested
    else if (c.a(D1, s, u32(t + 0x16)) === 0) { h('d890'); return r.eax; }     // untested
    save(R, u32(E - 0xc), 'ebx');
    r.ebx = u32(n);
    c.esp = u32(E - 0x10);
    if (c.a(0x0071d0b0, t, s, 0, db, a4, n, read) === 0) { h('d8b9'); return r.eax; }   // untested
    return lo(c.A(0x00775af0, m.u32(u32(db + 0x88)), t, n, 1), 1);
  }));
  // 0079d470: an agreed transfer (0072bcb0): as 0079cd40, more fields
  def(0x0079d470, 6, 'u32', (R, t, s, _, db, a4, n, read) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp;
    t = u32(t); s = u32(s); db = u32(db);
    save(R, E, 'ebx', 'esi', 'edi');
    Object.assign(r, { ebx: u32(read), esi: t, edi: s });
    if ((read & 0xff) !== 0) {
      for (const [f, off] of [[D4, 0x10], [D2, 0x14], [D4, 0x18], [D4, 0x20], [D4, 0x28], [D1, 0x1c], [D1, 0x24], [D1, 0x2c]]) c.A(f, s, u32(t + off));
    }
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    r.ebp = db; r.ebx = u32(n);
    c.A(0x0071d0b0, t, s, 0, db, a4, n, read);
    r.ebp = m.u32(u32(db + 0x74));
    c.X(m.u32(r.ebp), 0xc, t, n, 1);
    if (t !== 0) m.w32(u32(t + 8), n);
    return lo(r.eax, 1);
  }));

  // ---- the settings file (cm0304.cfg's keys) ----------------------------------------

  // 00998b50: the file's folder and name gone
  def(0x00998b50, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m;
    t = u32(t);
    run(R, E - 4, (c, r) => {
      save(R, E, 'esi');
      r.esi = t;
      if (m.u32(t) !== 0) c.X(m.u32(t), 0, 1);
    });
    const x = m.u32(u32(t + 4));
    return x === 0 ? eaxOf(R) : vat(R, u32(E - 8), x, 0, 1);
  });
  // 00998b70 (thiscall; a file name; ret 4): the name copied, the folder made
  def(0x00998b70, 1, 'u32', (R, t, src) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), F = u32(E - 0x54), Q = u32(E - 0x48);
    t = u32(t);
    return guarded(R, E, 0x00a8becb, E - 0x58, (c, r) => {
      save(R, u32(E - 0x54), 'ebp');
      r.ebp = t;
      const p = c.A(NEW, null, 0x3c);
      if (p !== 0) {
        save(R, u32(E - 0x58), 'esi', 'edi');
        m.w32(p, 0x00add63c);
        for (let k = 4; k < 0x38; k += 4) m.w32(u32(p + k), m.u32(u32(src + k)));
        m.w16(u32(p + 0x38), m.u16(u32(src + 0x38)));
      }
      m.w32(u32(t + 4), p);
      c.A(0x009800e0, F, 0x00eee4cc);
      m.w32(STATE, 0);
      c.A(0x00981770, Q, 0x00c48a7c);
      m.w8(STATE, 1);
      c.A(0x0097f9e0, F, Q, 0);
      m.w8(STATE, 0);
      m.w32(Q, 0x00ab534c);
      const k = c.A(NEW, null, 0xc);
      m.w32(u32(E + 4), k);
      m.w8(STATE, 2);
      m.w32(t, k === 0 ? 0 : c.A(0x00980170, k, F));
      m.w32(STATE, NONE);
      c.A(0x0097f700, F);
      return t;
    });
  });
  // 00998c60 (thiscall; a key, a text; ret 8): al 1 with the key's value in
  // the text; 0 when there is no such file or key
  def(0x00998c60, 2, 'u32', (R, t, key, out) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), S1 = u32(E - 0x458), S2 = u32(E - 0x464), F = u32(E - 0x448);
    t = u32(t); key = u32(key);
    return guarded(R, E, 0x00a8bf0c, E - 0x470, (c, r) => {
      save(R, u32(E - 0x464), 'ebx', 'esi', 'edi');
      r.esi = t;
      c.A(0x0097ac30, S1);
      m.w32(STATE, 0);
      c.A(0x0097ac30, S2);
      m.w8(STATE, 1);
      const ebx = r.ebx;
      r.ebx = low(ebx, 0);
      c.A(0x00401110, F);
      m.w8(STATE, 2);
      const texts = v => {
        m.w8(STATE, 0);
        c.A(0x0097acb0, S2);
        m.w32(STATE, NONE);
        c.A(0x0097acb0, S1);
        return lo(r.eax, v);
      };
      if (m.u32(u32(t + 4)) === 0) {                                          // untested
        h('8cbf');
        m.w32(F, 0x00ab5384);
        m.w8(STATE, 3);
        c.A(0x00975390, F);
        m.w32(F, 0x00ab535c);
        return texts(0);
      }
      let open = false;
      if (m.u32(t) !== 0) {
        r.edi = key;
        if (m.u16(u32(m.u32(u32(key + 4)) + 4)) !== 0) {
          const B = u32(E - 0x48c);                                           // the file's type, by value
          wr(m, B, 0x18, 0, 0x14, 0, 0x10, 0, 0, 0x00ab534c);
          m.w32(u32(E - 0x44c), B);
          m.w32(B, 0x00ab60ac);
          c.esp = B;
          c.A(0x00401090, B, 0x00c43534);
          const folder = m.u32(t), name = m.u32(u32(t + 4));
          wr(m, B, -4, name, -8, folder);
          const sp = R.sp;
          R.sp = u32(B - 0xc);
          try { r.eax = u32(R.call(0x009750a0, F, folder, name, B, 0, 0, 0)); } finally { R.sp = sp; }
          c.esp = u32(E - 0x470);
          open = (r.eax & 0xff) !== 0;
        }
      }
      if (!open) { m.w8(STATE, 1); c.A(0x00401170, F); return texts(0); }
      h('8d74');                                                              // untested from here
      let got = 0;
      if (c.a(0x00974730, F) === 0) {
        r.esi = u32(out);
        do {
          if (got !== 0) break;
          c.A(0x00974840, F);
          if (c.x(F, 4) === 0) {
            c.A(0x009754e0, F, S1);
            c.A(0x009754e0, F, S2);
            c.A(0x0097bcd0, S2);
            if (c.a(0x0097a7e0, key, S1) !== 0) { c.A(0x0097ab00, out, S2); got = 1; r.ebx = low(ebx, 1); }
          }
        } while (c.a(0x00974730, F) === 0);
      }
      c.A(0x00975390, F);
      m.w8(STATE, 1);
      c.A(0x00401170, F);
      return texts(got);
    });
  });

  // 00440300 (thiscall on the game): command 4 from the settings file when
  // its first key is there (al 1); without one only the mark +0x108 cleared
  def(0x00440300, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), Q = u32(E - 0x48), CF = u32(E - 0x68), V = u32(E - 0x60), K = u32(E - 0x54);
    t = u32(t);
    return guarded(R, E, 0x00a43968, E - 0x78, (c, r) => {
      save(R, u32(E - 0x70), 'ebx', 'esi');
      r.esi = t;
      const q = c.A(0x00981770, Q, 0x00add7fc), ebx = r.ebx;
      m.w32(STATE, 0);
      c.A(0x00998b70, CF, q);
      m.w8(STATE, 2);
      m.w32(Q, 0x00ab534c);
      c.A(0x0097ac30, V);
      m.w8(STATE, 3);
      let state = 3;
      // a key's value into V; the value searched for a word: whether so
      const text = (word, f) => {
        c.A(0x0097cd70, K, word);
        m.w8(STATE, ++state);
        const v = f();
        r.ebx = low(ebx, v ? 1 : 0);
        m.w8(STATE, 3);
        c.A(0x0097acb0, K);
        return v;
      };
      const get = key => text(key, () => c.a(0x00998c60, CF, K, V) !== 0);
      const has = word => text(word, () => i32(c.A(0x0097c380, V, K, 0, 0)) > -1);
      const out = v => {
        m.w8(STATE, 2);
        c.A(0x0097acb0, V);
        m.w32(STATE, NONE);
        c.A(0x00998b50, CF);
        return lo(r.eax, v);
      };
      c.A(0x0097cd70, K, 0x00addb9c);
      m.w8(STATE, ++state);
      const none = c.a(0x00998c60, CF, K, V) === 0;
      r.ebx = low(ebx, none ? 1 : 0);
      m.w8(STATE, 3);
      c.A(0x0097acb0, K);
      if (none) { m.w8(u32(t + 0x108), 0); return out(0); }
      h('03a3');                                                              // untested from here
      const YES = 0x00addcdc;
      state = 4;
      for (const [key, off] of [[0x00addce0, 0x10e], [0x00addcd0, 0x10c], [0x00addcc4, 0x119], [0x00addcb4, 0x145]]) {
        if (get(key)) m.w8(u32(t + off), has(YES) ? 1 : 0); else state++;
      }
      if (get(0x00addca8)) {
        for (const [word, v] of [[0x00addca4, 0], [0x00addc9c, 1], [0x00addc90, 3], [0x00addc88, 2], [0x00addc80, 4]]) {
          if (has(word)) { m.w8(u32(t + 0x167), v); break; }
        }
        c.A(0x00436750, t);
      }
      if (c.a(0x0043f750, t, 1) !== 0) return out(1);
      return no(0x00989390);                                                  // (a message box)
    });
  });

  // 004efef0 (cdecl; a game's file record, a date, a text): the season's start
  // from the day its files were made: 2003, or 2004 up to May
  def(0x004efef0, 3, 'u32', (R, _, x, date, out) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), A = u32(E - 0x14), B = u32(E - 0x1c), C = u32(E - 0x24);
    x = u32(x); date = u32(date); out = u32(out);
    return guarded(R, E, 0x00a535b8, E - 0x34, (c, r) => {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      r.esi = x;
      const a = c.A(0x004028a0, x, A);
      m.w32(STATE, 0);
      const early = i8(c.A(0x00976160, a)) <= 5;
      if (early) h('ff3b');
      const k = early ? 1 : 4;
      const p = r.edi = c.A(0x004028a0, x, A);
      m.w32(STATE, k);
      const q = r.ebx = c.A(0x004028a0, x, B);
      const s = r.ebp = c.A(0x004028a0, x, C);
      m.w8(STATE, k + 2);
      c.push(c.A(0x00976090, p), early ? 0x7d4 : 0x7d3);
      c.push(c.A(0x00976160, q));
      const day = c.A(0x00976110, s);
      r.edi = date;
      const [month, year, last] = [0, 4, 8].map(o => m.u32(u32(c.esp + o)));
      c.pop(3);
      c.A(0x009773e0, date, day, month, year, last);
      if (!early) { m.w32(C, DATE_VT); m.w32(B, DATE_VT); m.w32(A, DATE_VT); }
      m.w32(STATE, NONE);
      const e = c.A(0x009762d0, date, m.i8(u32(m.u32(u32(x + 0x28)) + 0x14)) & 0xffff);
      r.esi = out;
      m.w16(u32(date + 6), m.u16(u32(e + 6)));
      m.w16(u32(date + 4), m.u16(u32(e + 4)));
      c.A(0x00977690, out, 0x00aea7b8, 0);
      return c.A(0x00979650, out, 1, date, NONE);
    });
  });

  // 0043f4e0 (thiscall on the game): al 1 when a game was started from the
  // settings file (+0x108)
  def(0x0043f4e0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), Q = u32(E - 0x48), S1 = u32(E - 0x60), S2 = u32(E - 0x6c), S3 = u32(E - 0x78), CF = u32(E - 0x80);
    t = u32(t);
    return guarded(R, E, 0x00a43763, E - 0x98, (c, r) => {
      save(R, u32(E - 0x8c), 'ebx', 'esi', 'edi');
      r.esi = t;
      r.edi = c.A(0x009824d0, null, m.u8(0x00d0d30c));
      c.A(0x0097ac30, S1);
      r.ebx = 0;
      m.w32(STATE, 0);
      c.A(0x0097ac30, S2);
      m.w8(STATE, 1);
      c.A(0x0097ac30, S3);
      m.w32(S3, 0x00ab53f8);
      m.w8(STATE, 2);
      const q = c.A(0x00981770, Q, 0x00add7fc);
      m.w8(STATE, 3);
      c.A(0x00998b70, CF, q);
      m.w8(STATE, 5);
      m.w32(Q, 0x00ab534c);
      m.w32(u32(E - 0x8c), 0);
      if (m.u8(u32(t + 0x108)) !== 0) { h('f58e'); no(0x007aedc0); }           // untested
      m.w8(STATE, 2);
      c.A(0x00998b50, CF);
      m.w8(STATE, 1);
      c.A(0x00401290, S3);
      m.w8(STATE, 0);
      c.A(0x0097acb0, S2);
      m.w32(STATE, NONE);
      c.A(0x0097acb0, S1);
      return lo(r.eax, 0);
    });
  });

  // 0043f750 (thiscall on the game; a flag; ret 4): command 4: the database
  // read and corrected, the competitions' settings; al 1. With the flag only
  // what a waiting window needs
  def(0x0043f750, 1, 'u32', (R, t, flag) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), W = u32(E - 0x38), F = u32(E - 0x24), S = u32(E - 0x18);
    t = u32(t);
    return guarded(R, E, 0x00a437a0, E - 0x48, (c, r) => {
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      r.edi = 0; r.esi = t;
      m.w32(W, 0);
      const screen = c.A(0x009824d0, null, 2);
      m.w32(u32(E - 0x34), screen);
      c.esp = u32(E - 0x4c);
      const rules = r.ebp = c.A(0x009824d0, null, m.u8(0x00d0d30c));
      c.esp = u32(E - 0x48);
      const open = (all, cb) => {
        const f = c.A(0x009800e0, F, 0x00eee4f4);
        m.w32(STATE, all ? 4 : 0);
        const got = c.a(0x0074a2f0, DB, f, 1, all, W, cb);
        r.edi = NONE;
        if (!all) r.ebx = got === 0 ? low(r.ebx, 1) : low(r.ebx, 0);
        m.w32(STATE, NONE);
        c.A(0x0097f700, F);
        return got;
      };
      if ((flag & 0xff) !== 0) {
        h('f79d');
        r.ebx = 5;
        m.w8(u32(t + 0x128), 4);
        m.w8(u32(t + 0x17a), 5);
        open(1, 0);
        c.A(0x0097cd70, S, 0x00ab6849);
        m.w32(STATE, 5);
        c.A(0x00437d30, t, 7, S, 0, m.i16(W));
        m.w32(STATE, NONE);
        c.A(0x0097acb0, S);
        return lo(r.eax, 1);
      }
      if (open(0, 0x00437c70) === 0) { h('f880'); no(0x00989390); }            // untested: a message box
      c.A(0x007356d0, DB);
      c.A(0x007aff50, rules, 0);
      const d = c.A(0x00436900, F, 0, 1, 0, 0x7d3, 0);
      m.w16(0x00d54f9e, m.u16(u32(d + 6)));
      m.w16(0x00d54f9c, m.u16(u32(d + 4)));
      m.w8(0x00d54fa0, m.u8(u32(d + 8)));
      c.A(0x00437c90, t);
      if (c.a(0x0043f4e0, t) !== 0) { h('f994'); return lo(r.eax, 1); }        // untested
      const L = u32(m.u32(u32(E - 0x34)) + 0x24);
      const x = m.i32(u32(L + 8)) > 0 ? c.X(L, 0x24, 0) : 0;
      // the leagues' screen; without a window the original reads through 0: left out
      if (x !== 0) { h('f9b0'); c.A(0x0048e180, m.u32(u32(x + 0x14))); }       // untested
      return lo(r.eax, 1);
    });
  });

  // ---- the database's files (0074a2f0) -------------------------------------------------

  // 00748240 (thiscall on a list; the stream, the database, read, a mark; ret
  // 0x10): its things made by their kinds and read: [size, the exception
  // state, the constructor, whether a person]
  const THINGS = [[0x30, null, 0x0072bcb0, false], [0x100, 0, 0x00791550, true], [0x16c, 1, 0x0076e5f0, true], [0x1a4, 2, 0x0079a2f0, true],
    [0xe0, 3, 0x00798010, true], [0x38, 4, 0x00721ef0, false], [0x20, null, 0x00723220, true], [0x30, null, 0x00401680, true], [0xf0, 5, 0x00726de0, true],
    [0x2a4, 6, 0x00771c90, true], [0xd0, 7, 0x00752240, false], [0xe8, 8, 0x0078c840, false], [0x144, 9, 0x007a1b80, false]];
  def(0x00748240, 4, 'u32', (R, t, s, db, read, again) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), N = u32(E - 0x10), KIND = u32(E - 0x11), MARK = u32(E - 0x12);
    t = u32(t); s = u32(s); db = u32(db);
    return guarded(R, E, 0x00a75d51, E - 0x1c, (c, r) => {
      const L = () => m.u32(t);
      save(R, u32(E - 0x14), 'esi', 'edi');
      r.edi = t;
      m.w8(MARK, 0);
      c.A(0x00974210, s, N);
      const n = m.i32(N);
      if (n > 0 && m.i32(u32(L() + 8)) < n) c.X(L(), 0xc, 0, n - 1, 1);
      r.esi = 0;
      if (m.i32(N) <= 0) { h('empty'); return lo(r.eax, 1); }                 // untested
      save(R, u32(E - 0x1c), 'ebx', 'ebp');
      c.esp = u32(E - 0x24);
      r.ebx = u32(read); r.ebp = db;
      for (let i = 0; i < m.i32(N); r.esi = ++i) {
        if ((again & 0xff) !== 0) {                                           // untested
          h('82a9');
          if (i < m.i32(u32(L() + 8)) && c.X(L(), 0x24, i) === NONE) { c.X(L(), 0xc, 0, i, 0); m.w8(MARK, 0); } else m.w8(MARK, 1);
        }
        c.A(0x009741a0, s, KIND);
        const k = m.i8(KIND);
        if (k >= 0 && k <= 0xc) {
          h('kind' + k);                                                      // (untested: all but 0)
          const [size, state, make, person] = THINGS[k];
          let x = c.A(POOL_NEW, null, size);
          if (state !== null) { m.w32(u32(E + 8), x); m.w32(STATE, state); }
          if (x !== 0) x = person ? c.A(make, x, 1) : c.A(make, x);
          if (state !== null || !person) m.w32(STATE, NONE);
          if (x !== 0) c.X(person ? vb(m, x) : x, 0xc, s, 1, db, m.u32(u32(t + 8)), i, read);
        }
        if (m.u8(MARK) !== 0) c.X(L(), 0xc, 0, i, 1);                         // untested
      }
      return lo(r.eax, 1);
    });
  });

  // 0074a2f0 (thiscall on the database; the folder, whether whole, whether
  // only counted, a counter, a function to call after each part; ret 0x14):
  // its file opened and the parts read one after another; al 1 when done.
  // [the parts of a step: reader, the list's offset, from version, only when
  // whole]
  const FILES = [
    [[0x00742600, 0xc], [0x00743220, 0x10]],
    [[0x00742e10, 0x14]],
    [[0x00743620, 0x18], [0x00743a20, 0x1c], [0x00743e20, 0x20], [0x00744220, 0x24, 0x25], [0x00744620, 0x28]],
    [[0x00744a20, 0x2c], [0x00744e30, 0x3c], [0x00744e30, 0x40], [0x00744e30, 0x44], [0x00745640, 0x50]],
    [[0x00745a40, 0x54], [0x00745e40, 0x58], [0x00747a40, 0x5c], [0x00746240, 0x60], [0x00746a40, 0x64, 0, true], [0x00747e40, 0x68], [0x00745230, 0x48, 0x53]],
  ];
  const MORE = [[0x00748240, 0x74], [0x00746640, 0x6c]];
  const NEWER = [[0x00748630, 0x78], [0x00748a20, 0x7c], [0x00748e10, 0x80], [0x00749200, 0x84], [0x00749610, 0x88]];
  def(0x0074a2f0, 5, 'u32', (R, t, folder, whole, dry, counter, cb) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), F = u32(E - 0x448), Q = u32(E - 0x494), B = u32(E - 0x4c4);
    t = u32(t); folder = u32(folder); counter = u32(counter); cb = u32(cb);
    const all = (whole & 0xff) !== 0;
    dry = (dry & 0xff) !== 0;
    return guarded(R, E, 0x00a75e01, E - 0x4a8, (c, r) => {
      save(R, u32(E - 0x498), 'ebx', 'ebp', 'esi', 'edi');
      const S = c.esp;
      r.esi = t;
      c.A(0x00401110, F);
      r.edi = 0;
      m.w32(STATE, 0);
      c.A(0x00981770, Q, 0x00ab6849);
      m.w8(STATE, 1);
      r.ebp = cb; r.ebx = u32(whole);
      const begin = () => { if (m.u8(u32(t + 8)) !== 0) m.w8(u32(t + 8), 1); };
      const done = () => { if (cb !== 0) c.A(cb, null); };
      const tick = () => { if (counter !== 0) m.w16(counter, m.u16(counter) + 1); };
      const version = () => m.u16(u32(t + 0xae));
      const close = v => {
        m.w32(Q, 0x00ab534c);
        m.w32(STATE, NONE);
        c.A(0x00401170, F);
        return lo(r.eax, v);
      };
      const read = list => list.every(([f, off, from = 0, only = false]) =>
        version() < from || (only && !all) || c.a(f, m.u32(u32(t + off)), F, t, whole, 0) !== 0);
      if (!dry) {
        begin();
        const old = m.u32(u32(t + 0xcc));
        if (old !== 0) { h('a36b'); c.X(vb(m, old), 0, 1); }                   // untested
        const x = c.A(POOL_NEW, null, 0x100);
        m.w32(u32(E - 0x498), x);
        m.w8(STATE, 2);
        const p = x === 0 ? 0 : c.A(0x00791550, x, 1);
        m.w8(STATE, 1);
        m.w32(u32(t + 0xcc), p);
        c.A(0x00740ef0, t);
        m.w8(u32(t + 0xac), whole);
        c.A(0x00981560, Q, all ? 0x00c0d880 : 0x00c0d874);
        wr(m, B, 0x18, 0, 0x14, 0, 0x10, 3, 0, 0x00ab534c);                   // the file's type, by value
        m.w32(u32(E - 0x498), B);
        m.w32(B, 0x00ab60ac);
        c.esp = B;
        c.A(0x00401090, B, 0x00adda74);
        wr(m, B, -4, Q, -8, folder);
        const sp = R.sp;
        R.sp = u32(B - 0xc);
        try { r.eax = u32(R.call(0x009750a0, F, folder, Q, B, 3, 0, 0)); } finally { R.sp = sp; }
        c.esp = S;
        if ((r.eax & 0xff) === 0) { h('a419'); no(0x00989390); }               // untested: a message box
        const v = m.u16(u32(E - 0x1e));
        m.w16(u32(t + 0xae), v);
        if (v === 0x60) { h('a48f'); m.w16(u32(t + 0xae), 0x5e); }             // untested
        if (c.a(0x0072be60, t, F, whole) === 0) { h('fail'); return close(0); }   // untested
        done();
      }
      r.ebp = counter;
      tick();
      const step = list => {
        if (!dry) {
          begin();
          if (!read(list)) return false;
          done();
        }
        tick();
        return true;
      };
      for (const list of FILES) if (!step(list)) { h('fail'); return close(0); }   // untested
      if (all) {
        if (!dry) {
          begin();
          if (!read(MORE)) { h('fail'); return close(0); }                    // untested
          if (version() >= 0x49) {
            if (!read(NEWER)) { h('fail'); return close(0); }                 // untested
            done();
          }
        }
        tick();
        if (!dry) {
          begin();
          if (c.a(0x007856d0, m.u32(u32(t + 0xec)), F) === 0) { h('a8bd'); return close(0); }   // untested
          c.A(0x00975390, F);
          done();
        }
        tick();
      }
      if (!dry) { begin(); c.A(0x007350f0, t, 1); }
      tick();
      if (!dry) {
        begin();
        if (c.a(0x0072fce0, t, folder) === 0) { h('fail'); return close(0); }   // untested
        c.push(folder);
        m.w32(u32(t + 0xa4), 0);
        const lang = c.A(0x004043e0, m.u32(u32(t + 0x28)), 8);
        c.pop(1);
        c.A(0x0072e070, t, lang, folder);
        c.A(0x00790b10, m.u32(u32(t + 0xcc)));
        done();
      }
      tick();
      if (m.u16(0x00d54f76) < 0x33) {
        const L = () => m.u32(m.u32(u32(t + 0x34)));
        for (let i = 0; i < m.i32(u32(L() + 8)); r.edi = ++i) {               // untested
          h('a9a0');
          const x = r.ebp = item(c, m, L(), i);
          if (x === 0 || c.X(x, 0x60) === 0) continue;
          const y = u32(c.X(x, 0x60) + 0xcc);
          m.w32(y, m.u32(y) + 1);
        }
      }
      if (!dry && !all) {                                                     // untested
        h('a9f4');
        const X = u32(E - 0x458);
        c.A(0x0097b010, null, X);
        m.w8(STATE, 4);
        c.A(0x007306d0, t, X, folder);
        m.w8(STATE, 1);
        c.A(0x0097acb0, X);
      }
      return close(1);
    });
  });

  // 007356d0 (thiscall on the database): what is put right in it: links of
  // contests, two languages and a text, rivals, tips on people, a club of
  // one kept record, the clubs' two marks (from their reputation), a deal
  def(0x007356d0, 0, 'u32', (R, t) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), LISTS = 0x00d54f2c;
    t = u32(t);
    return guarded(R, E, 0x00a73ee0, E - 0x28, (c, r) => {
      const { pairs, tips, one } = numbers();
      save(R, u32(E - 0x24), 'esi');
      r.esi = t;
      const club = id => c.A(0x0040f330, m.u32(u32(t + 0x14)), id);
      if (club(one[0x007356ee]) !== 0) { h('6226'); return r.eax; }            // (made before) untested
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'edi');
      c.esp = u32(E - 0x34);
      r.ebx = 0; r.ebp = 0;
      const people = () => m.u32(m.u32(u32(t + 0x34)));
      for (let i = 0; i < m.i32(u32(people() + 8)); r.ebp = ++i) {             // untested
        h('5713');
        const x = r.edi = item(c, m, people(), i);
        if (x === 0 || c.a(0x00722660, null, c.X(x, 0x9c)) === 0) continue;
        const n = c.X(x, 0x60);
        if (n === 0) continue;
        c.push(c.X(n, 8));
        const id = c.X(x, 8);
        c.pop(1);
        c.A(0x00730950, t, id, m.u32(u32(c.esp - 4)));
      }
      if (m.u8(u32(t + 0xac)) !== 0) {
        const n = r.edi = m.i32(u32(m.u32(m.u32(LISTS)) + 8)), BIG = u32(E - 0x24);
        m.w32(u32(E - 0x1c), n);
        m.w32(BIG, c.A(0x00404230, m.u32(0x00d54ee0), one[0x0073578d]));
        r.ebp = 0;
        for (let i = 0; i < n; r.ebp = ++i) {
          const x = r.edi = pick(c, m, LISTS, i);
          const f = k => m.u32(u32(x + k));
          if (x !== 0) {
            if (f(0x30) === 0 && c.A(0x0074d2f0, x) !== 0 && c.X(c.A(0x0074d2f0, x), 8) === 0x186 && f(0x20) === 0 && m.u8(u32(x + 0x24)) === 0
              && c.a(0x00754430, c.A(0x0074d2e0, x)) === 0) { h('5836'); m.w32(u32(x + 0x30), m.u32(BIG)); }
            if (f(0x20) === 0x10 && c.A(0x0074d2f0, x) !== 0 && c.X(c.A(0x0074d2f0, x), 8) === 0x310) { h('5863'); m.w32(u32(x + 0x20), 1); }
          }
          if (f(0x40) !== 0 && (c.X(f(0x40), 8) === 0x1a || c.X(f(0x40), 8) === 0x1b)) { h('5888'); m.w32(u32(x + 0x40), 0); }
        }
      }
      for (const v of [0x0073589b, 0x007358b0]) {
        const x = c.A(0x0072eeb0, m.u32(u32(t + 0xc)), one[v]);
        if (x !== 0) m.w8(u32(x + 0x4c), 5);
      }
      const a = c.A(0x004043e0, m.u32(0x00d54ef0), one[0x007358c8]);
      if (a !== 0) c.A(0x0097cef0, u32(a + 0x10), 0x00c0cc64);
      for (const [x, y, kind] of pairs) c.A(0x007309b0, t, x, y, kind);
      c.A(0x0072e500, t, 0, 0x00c0d88c, 0x00c0d894);
      for (const [who, where, v] of tips) {
        const p = r.edi = c.A(0x004d48e0, m.u32(u32(t + 0x34)), who);
        r.ebx = 3;
        if (p === 0) continue;
        h('5c9b');                                                            // untested
        const k = c.A(0x0044de60, m.u32(u32(t + 0x64)), where);
        if (k === 0 || m.u32(u32(k + 0x1c)) === 0) continue;
        const X = u32(E - 0x1c);
        m.w8(X, 0xe);
        m.w32(u32(X + 4), p);
        m.w8(u32(X + 1), 3);
        m.w8(u32(X + 2), v);
        m.w8(u32(X + 3), 0);
        c.A(0x00752700, m.u32(u32(k + 0x1c)), X);
      }
      c.A(0x00730a30, t, 0x28, one[0x00735fcc]);
      const x = r.edi = club(one[0x00735fdd]);
      for (let k = 4; k <= 8; k++) c.A(0x00753300, x, k);
      const clubs = () => m.u32(m.u32(u32(t + 0x14)));
      r.ebp = 0;
      for (let i = 0; i < m.i32(u32(clubs() + 8)); r.ebp = ++i) {
        const y = r.edi = item(c, m, clubs(), i);
        if (c.A(0x00755a80, y) !== 0 && c.X(y, 8) !== 0x2e2) m.w32(u32(c.A(0x00755a80, y) + 0x3c), y);
        const rep = n => Math.trunc(i16(c.A(0x00754570, y)) / n);
        for (const off of [0xa0, 0xa1]) {
          const M = u32(y + off);
          if (m.i8(M) <= 0 || m.i8(M) > 0x14) m.w8(M, rep(0x3e8));
          if (m.i8(M) > rep(0xfa)) m.w8(M, rep(0xfa));
        }
      }
      const TO = u32(E - 0x14), FROM = u32(E - 0x24);
      r.edi = DATE_VT;
      m.w32(TO, DATE_VT);
      c.A(0x009773e0, TO, 1, 4, 0x7d6, 0);
      m.w32(STATE, 0);
      m.w32(FROM, DATE_VT);
      c.A(0x009773e0, FROM, 1, 0, 0x7d1, 0);
      m.w8(STATE, 1);
      c.A(0x00730860, t, one[0x007361b4], one[0x007361af], NONE, FROM, TO, one[0x0073619e], 2, NONE);
      m.w32(FROM, DATE_VT);
      m.w32(TO, DATE_VT);
      const G = r.edi = m.u32(0x00d54f28), g = m.u32(G);
      m.w32(STATE, NONE);
      if (m.u32(u32(g + 4)) !== 0 && m.i32(u32(g + 8)) >= 2) c.A(QSORT, null, m.u32(u32(g + 4)), m.u32(u32(g + 8)), 4, 0x0071d170);
      r.esi = 0;
      for (let i = 0; i < m.i32(u32(m.u32(G) + 8)); r.esi = ++i) m.w32(u32(c.X(m.u32(G), 0x24, i) + 8), i);
      return m.u32(u32(m.u32(G) + 8));
    });
  });

  // ---- command 5 --------------------------------------------------------------------

  // 007b0580 (thiscall on the rules; the first settings to look at; ret 4):
  // the competitions' rules made, the settings of others that use a chosen
  // nation's taken too, all handed over; al 1
  def(0x007b0580, 1, 'u32', (R, t, first) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), LIST = u32(E - 0x18), I = u32(E + 4), J = u32(E - 0x1c), L = u32(t + 0xc);
    t = u32(t);
    return guarded(R, E, 0x00a79983, E - 0x28, (c, r) => {
      save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi');
      const ebx = r.ebx, n = () => m.i8(u32(t + 0x14));
      r.esi = 0; r.ebp = t;
      wr(m, LIST, 0, 0x00aeb9f0, 4, 0, 8, 0);
      m.w32(STATE, 0);
      const x = c.A(NEW, null, 0x3530);
      m.w32(J, x);
      m.w8(STATE, 1);
      m.w32(u32(t + 8), x === 0 ? 0 : c.A(0x007d5000, x, m.u32(I)));
      m.w8(STATE, 0);
      m.w8(I, 0);
      if (n() > 0) {
        const edi = r.edi;
        save(R, u32(E - 0x28), 'edi');
        c.esp = u32(E - 0x2c);
        r.edi = L;
        const next = M => { const v = i8(m.u8(M) + 1); m.w8(M, v); return v; };
        do {
          const g = r.esi = c.X(L, 0x24, m.u32(I));
          const of = () => m.u32(u32(g + 0x10));
          if (m.u32(u32(g + 0xc)) === 0) {
            if (of() === 0) { h('061c'); c.A(0x007a6d40, g, 1); } else {
              r.ebx = low(ebx, 0);
              m.w8(J, 0);
              let j = 0;
              if (n() > 0) do {
                const e = c.X(L, 0x24, m.u32(J)), z = m.u32(u32(e + 0xc));
                if (z !== 0 && m.u8(u32(e + 0x14)) !== 0
                  && (m.u32(u32(z + 0x88)) === of() || (c.X(z, 8) === 0x17b && c.X(of(), 8) === 6))) { h('0672'); c.A(0x007a6d40, g, 1); }
                r.ebx = low(ebx, ++j);
                m.w8(J, j);
              } while (i8(j) < n());
            }
          }
        } while (next(I) < n());
        r.edi = edi;
        c.esp = u32(E - 0x28);
      }
      r.ebx = low(ebx, 0);
      m.w8(I, 0);
      if (n() > 0) {
        r.esi = L;
        let j = 0;
        do {
          const g = c.X(L, 0x24, m.u32(I));
          if (m.u8(u32(g + 0x14)) !== 0) { h('06c3'); c.A(0x007a6990, g, LIST); }
          r.ebx = low(ebx, ++j);
          m.w8(I, j);
        } while (i8(j) < n());
      }
      c.A(0x007ce3f0, m.u32(u32(t + 8)), LIST, 0);
      c.A(0x00730ae0, DB, LIST, 1);
      const p = r.eax = m.u32(u32(LIST + 4));
      m.w32(LIST, 0x00aeb9f0);
      Object.assign(r, { ebx: c.r0.ebx, ebp: c.r0.ebp, esi: c.r0.esi });
      c.esp = u32(E - 0x1c);
      if (p !== 0) { h('070f'); c.A(FREE, null, p); }
      return lo(r.eax, 1);
    });
  });

  // 00736290 (thiscall on the database; the generator, not used, and where the
  // contests' count goes; ret 8): every club and contest gets its number
  // (+8) in the smaller database, or -1: out. The clubs that stay: the best
  // of each nation (how many: by its rank +0xa7 and its region), those that
  // people work or play for, those of the agreed fixtures, and with places
  // left the first hundred others. Gives back the clubs' count, 0 when
  // there is no memory.
  const REGIONS = { 1: 5, 2: 5, 3: 0xa, 4: 7, 5: 4, 6: 9 };
  def(0x00736290, 2, 'u32', (R, t, _, out) => run(R, R.sp - 0x2c, (c, r, m) => {
    const E = R.sp;
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x24), 'esi', 'edi');
    r.esi = t; r.edi = 0;
    wr(m, E, -0x20, t, -0x10, 0, -4, 0);
    const z4 = c.A(0x004570d0, m.u32(u32(t + 0x1c)), 4);
    m.w32(u32(E - 0xc), z4);
    const z6 = c.A(0x004570d0, m.u32(u32(t + 0x1c)), 6);
    m.w32(u32(E - 8), z6);
    m.w32(out, 0);
    const mode = () => m.u8(u32(t + 0x100));
    const usual = mode() <= 1 ? 1 : 0;                                        // (untested: 1, 2)
    m.w8(u32(E - 0x22), usual);
    const size = list => m.i32(u32(m.u32(m.u32(list)) + 8));
    const ALLOC = 0x005df5a0;
    const M = c.A(ALLOC, HEAP, size(CLUBS), 1);
    m.w32(u32(E - 0x1c), M);
    if (M === 0) { h('6324'); return 0; }                                     // untested
    const T = c.A(ALLOC, HEAP, Math.imul(size(NATIONS), 0xd0), 1);
    m.w32(u32(E - 0x14), T);
    if (T === 0) { h('6324'); return 0; }                                     // untested
    save(R, u32(E - 0x2c), 'ebx', 'ebp');
    c.esp = u32(E - 0x34);
    const mark = x => m.w8(u32(M + m.u32(u32(x + 8))), 1);
    const rep = x => i16(c.A(0x00754570, x));
    const region = n => m.u32(u32(n + 0x88));
    const wide = z => m.u8(u32(z + 0x5c)) !== 0;

    // how many clubs a nation has at most
    const most = (n, small) => {
      const v = m.i8(u32(n + 0xa7)), k = mode();
      if (small) {
        if (k === 2) { h('645d'); return v > 0xa ? 5 : 3; }                    // untested
        if (k === 1) { h('6480'); return v > 0xe ? 5 : v > 6 ? 3 : 1; }        // untested
        if (v > 0xe) { h('64a2'); return v > 0x10 ? 5 : 3; }                   // untested
        return v > 0xa ? 1 : 0;
      }
      const by = (a, b, d) => (k === 2 ? a : k === 1 ? b : d);                // (untested: a, b)
      if (v > 0x10) { h('64d6'); return by(0x14, 0xf, 0xa); }
      if (v > 0xe) { h('6505'); return by(0xf, 0xa, 8); }
      if (v > 0xa) { h('652e'); return by(0xa, 8, 5); }
      if (v > 6) { h('6557'); return by(8, 5, 3); }
      return by(3, 2, 0);
    };
    m.w32(u32(E - 0x18), 0);
    for (let i = 0; i < size(CLUBS); m.w32(u32(E - 0x18), ++i)) {
      r.esi = u32(i);
      const x = r.edi = pick(c, m, CLUBS, i);
      if (c.X(x, 8) === 0x4dfbf1) { h('6382'); mark(x); }
      const n = m.u32(u32(x + 0x9c));
      if (n === 0) { h('noland'); continue; }
      const row = r.ebp = u32(T + Math.imul(m.u32(u32(n + 8)), 0xd0));
      const small = region(n) === 0 || !wide(region(n));
      m.w8(u32(E - 0x21), small ? 1 : 0);
      if (m.u8(u32(n + 0xbf)) === 0) {
        r.ebx = 0;
        for (let k = 0; k < m.i8(u32(x + 0x60)); r.ebx = ++k) {
          r.esi = M;
          const p = c.X(u32(x + 0x58), 0x24, k);
          for (const off of [0x30, 0x40]) {
            const a = m.u32(u32(p + off)), b = a === 0 ? 0 : m.u32(u32(a + 0x4c));
            if (b !== 0 && m.u8(u32(b + 0xbf)) !== 0) { h('640e'); mark(x); break; }   // untested
          }
        }
      }
      let max = r.esi = most(n, small);
      r.ebx = z4;
      const z = region(n);
      // (two regions of which one is marked, the nation in the other)
      const swap = z4 !== 0 && z6 !== 0 && z !== 0 && !wide(z) && ((wide(z4) && z === z6) || (wide(z6) && z === z4));
      if (swap) h('65c5');                                                    // untested
      if (swap || (z !== 0 && wide(z))) {
        const k = REGIONS[c.X(z, 8)];
        if (k !== undefined) { h('region' + k); max = r.esi = k; }             // (untested: all but 10)
      }
      const N = u32(row + 0xc8), LOW = u32(row + 0xcc), slot = k => u32(row + 4 * k);
      const worst = () => pick(c, m, CLUBS, m.u32(slot(m.i32(LOW))));
      const cnt = m.i32(N);
      if (cnt < max) {
        m.w32(slot(cnt), m.u32(u32(x + 8)));
        let less = m.i32(N) === 0;
        if (!less) { const v = rep(worst()); r.esi = lo16(r.esi, v); less = rep(x) < v; }
        if (less) { h('6683'); m.w32(LOW, m.u32(N)); }
        m.w32(N, m.u32(N) + 1);
        continue;
      }
      const v = rep(worst());
      r.esi = lo16(r.esi, v);
      if (rep(x) <= v) { h('66e5'); continue; }
      h('66eb');
      m.w32(slot(m.i32(LOW)), m.u32(u32(x + 8)));
      for (let k = r.edi = 0; k < m.i32(N); r.edi = ++k) {
        if (k !== 0) {
          const y = r.esi = pick(c, m, CLUBS, m.u32(slot(k)));
          const w = rep(worst());
          r.ebx = lo16(r.ebx, w);
          if (rep(y) >= w) continue;
        }
        m.w32(LOW, k);
      }
    }
    for (let i = 0; i < size(NATIONS); i++) {
      const row = u32(T + 0xd0 * i);
      for (let k = 0; k < m.i32(u32(row + 0xc8)); k++) m.w8(u32(M + m.u32(u32(row + 4 * k))), 1);
    }
    r.ebx = M;
    c.A(FREE, null, T);
    for (let i = 0; i < size(PEOPLE); i++) {
      r.esi = u32(i);
      const x = r.edi = pick(c, m, PEOPLE, i);
      if (c.X(x, 0x90) !== 0) mark(m.u32(u32(c.X(x, 0x90) + 0x1c)));
    }
    const FIXED = 0x00d54f34, AGREED = 0x00d54f38;
    const clubOf = y => c.A(0x0074d2e0, y);
    for (let i = 0; i < size(FIXED); i++) {
      r.edi = u32(i);
      const x = r.esi = pick(c, m, FIXED, i), a = m.u32(u32(x + 0x10)), b = a === 0 ? 0 : m.u32(u32(a + 0x4c));
      if (b !== 0 && m.u8(u32(b + 0xbf)) === 0) continue;
      for (const off of [0x18, 0x1c, 0x20]) {
        const y = m.u32(u32(x + off));
        if (y !== 0 && clubOf(y) !== 0) { h('68f8:' + off.toString(16)); mark(clubOf(y)); }
      }
    }
    if (usual === 0) {                                                        // untested
      h('6965');
      for (let i = 0; i < size(AGREED); i++) {
        r.edi = u32(i);
        const x = r.esi = pick(c, m, AGREED, i), y = m.u32(u32(x + 0x18));
        if (y === 0 || clubOf(y) === 0) continue;
        const p = () => m.u32(u32(x + 0x10));
        if (p() === 0 || c.X(p(), 0x60) === 0 || m.u8(u32(c.X(p(), 0x60) + 0xbf)) === 0) continue;
        mark(clubOf(m.u32(u32(x + 0x18))));
      }
    }
    let kept = r.ebp = 0, more = r.ebx = 0;
    for (let i = 0; i < size(CLUBS); i++) {
      r.edi = u32(i);
      const x = r.esi = pick(c, m, CLUBS, i);
      const stay = () => { m.w32(u32(x + 8), kept); r.ebp = ++kept; };
      if (c.A(0x00755b40, x) !== 0 || c.A(0x00755b10, x) !== 0 || m.u8(u32(M + m.u32(u32(x + 8)))) !== 0
        || c.x(x, 0x1c) !== 0 || c.a(0x00754430, x) !== 0) { stay(); continue; }
      const n = m.u32(u32(x + 0x9c));
      let drop = n === 0 || m.u8(u32(n + 0xbf)) === 0;
      if (!drop) {
        if (c.a(0x007a1f70, m.u32(u32(t + 0xfc)), x) !== 0) { h('6aae'); stay(); continue; }   // untested
        if (usual !== 0) {
          drop = more >= 0x64;
          if (drop) h('6abd');
          else if (c.X(m.u32(u32(x + 0x9c)), 8) === 0x2fd) { h('6ad1'); drop = m.u8(u32(x + 0xa3)) === 3 && rep(x) <= 0x1f4; }   // untested
        }
      }
      if (drop) { m.w32(u32(x + 8), NONE); continue; }
      stay();
      r.ebx = ++more;
    }
    r.ebx = out;
    const CONTESTS = 0x00d54f2c;
    for (let i = 0; i < size(CONTESTS); i++) {
      r.edi = u32(i);
      const x = r.esi = pick(c, m, CONTESTS, i);
      m.w32(u32(x + 8), NONE);
      if (clubOf(x) !== 0 && m.u32(u32(clubOf(x) + 8)) === NONE) { h('6b71'); continue; }
      m.w32(u32(x + 8), m.u32(out));
      m.w32(out, m.u32(out) + 1);
    }
    c.A(FREE, null, M);
    return kept;
  }));

  // 0073ddb0 (thiscall on the database; the generator; ret 4): the lists of
  // clubs and contests made anew with those that stay (00736290), the clubs
  // of each nation counted, and what names one that is gone put right
  def(0x0073ddb0, 1, 'u32', (R, t, g) => run(R, R.sp - 0x1c, (c, r, m) => {
    const E = R.sp, OUT = u32(E + 4);
    t = u32(t);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    r.ebp = t;
    m.w32(u32(E - 8), t);
    const n = r.edi = c.A(0x00736290, t, g, OUT);
    const list = off => u32(m.u32(u32(t + off)));
    const fresh = vt => {
      const x = c.A(NEW, null, 0x10);
      if (x !== 0) wr(m, x, 4, 0, 8, 0, 0xc, 0, 0, vt);
      return x;
    };
    // room for k things, when there is not so much
    const grow = (L, k, alloc) => {
      if (m.i32(u32(L + 8)) > k) { h('room'); return; }                       // untested
      if (k === 0) { h('de0f'); c.X(L, 0x18, 1, 1); return; }                 // untested
      m.w32(u32(L + 0xc), k);
      m.w32(u32(L + 4), alloc(m.u32(u32(L + 4)), u32(4 * k)));
    };
    const old = r.ebx = m.u32(list(0x14));
    m.w32(u32(E - 4), old);
    m.w32(list(0x14), fresh(0x00c0e00c));
    r.esi = m.u32(list(0x14));
    grow(r.esi, i32(n), (p, k) => c.A(REALLOC, HEAP, p, k));
    const each = (off, f) => {
      for (let i = r.esi = 0; i < m.i32(u32(m.u32(list(off)) + 8)); r.esi = ++i) f(item(c, m, m.u32(list(off)), i));
    };
    r.edi = 0;
    each(0x2c, x => m.w16(u32(x + 0xc4), 0));
    r.esi = r.edi = 0;
    for (let i = 0; i < m.i32(u32(old + 8)); r.edi = ++i) {
      const x = r.esi = c.X(old, 0x24, i);
      if (neg(m, x)) continue;
      c.X(m.u32(list(0x14)), 0xc, x, m.u32(u32(x + 8)), 1);
      c.X(old, 0xc, 0, i, 0);
      const nation = m.u32(u32(x + 0x9c));
      if (nation !== 0) { r.esi = nation; m.w16(u32(nation + 0xc4), m.u16(u32(nation + 0xc4)) + 1); }
    }
    r.esi = 0;
    const old2 = r.edi = m.u32(list(0x64));
    m.w32(u32(E - 0xc), old2);
    m.w32(list(0x64), fresh(0x00c0e03c));
    // (the clubs' list again, not the new one)
    const L = r.ebx = m.u32(list(0x14));
    grow(L, m.i32(OUT), (p, k) => {
      Object.assign(r, { edi: p, ebp: m.u32(0x00ab51d8), esi: k });
      wr(m, c.esp, -4, k, -8, p);
      const q = u32(R.realloc(p, k));
      if (q === 0 && k !== 0) no(0x00973fe0);
      Object.assign(r, { edi: old2, ebp: t });
      return q;
    });
    r.esi = 0;
    for (let i = 0; i < m.i32(u32(old2 + 8)); r.esi = ++i) {
      const x = c.X(old2, 0x24, i);
      if (neg(m, x)) continue;
      r.ebx = m.u32(m.u32(list(0x64)));
      c.X(m.u32(list(0x64)), 0xc, x, m.u32(u32(x + 8)), 1);
      c.X(old2, 0xc, 0, i, 0);
    }
    for (const [L2, slot] of [[CLUBS, 0x28], [PEOPLE, 0x54]]) {
      for (let i = r.esi = 0; i < m.i32(u32(m.u32(m.u32(L2)) + 8)); r.esi = ++i) c.X(pick(c, m, L2, i), slot);
    }
    for (const [off, f] of [[0x70, 0x0079ccb0], [0x58, 0x007934e0], [0x6c, 0x0079cfe0], [0x78, 0x007a1840], [0x84, 0x007a1840], [0x88, 0x007a1a20], [0x5c, 0x007a1a20]]) each(off, x => c.A(f, x));
    c.X(m.u32(u32(E - 4)), 0, 1);
    return c.X(old2, 0, 1);
  }));

  // 0073b7c0 (thiscall on the database; a nation, the generator, a club or
  // the nation he will work for; ret 0xc): somebody made for a job; 0 when
  // there is no memory
  def(0x0073b7c0, 3, 'u32', (R, t, nation, g, where) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), YEAR = u32(E - 0x14);
    t = u32(t); g = u32(g); where = u32(where);
    return guarded(R, E, 0x00a7448d, E - 0x20, (c, r) => {
      save(R, u32(E - 0x14), 'ebx', 'esi', 'edi');
      const year = (m.u16(0x00d54f9e) - 0x3c) & 0xffff;
      r.edi = t;
      m.w32(YEAR, year);
      const o = c.A(POOL_NEW, null, 0x100);
      m.w32(u32(E - 0x10), o);
      r.ebx = 0;
      m.w32(STATE, 0);
      const p = r.esi = o === 0 ? 0 : c.A(0x00791550, o, 1);
      m.w32(STATE, NONE);
      if (p === 0) { h('b823'); return 0; }                                   // untested
      save(R, u32(E - 0x20), 'ebp');
      c.esp = u32(E - 0x24);
      const P4 = () => vb(m, p), P8 = () => vb(m, p, 8);
      c.X(P8(), 0);
      const id = m.u32(0x00d54f70);
      r.ebp = u32(nation);
      m.w32(0x00d54f70, id + 1);
      m.w32(u32(P4() + 4), id);
      m.w32(u32(P8() + 0x20), nation);
      m.w32(u32(P8() + 8), c.A(0x00732280, t, nation, 0xf, 1, g));
      m.w32(u32(P8() + 0xc), c.A(0x00732280, t, nation, 0x10, 1, g));
      let born = u32(c.rnd(g, 0x1a) + year);
      if ((born & 0xffff) < 0x785) { h('b8bf'); born = 0x794; }                // untested
      r.ebp = born;
      const day = u32(c.rnd(g, 0x1b) + 1);
      c.push(0xb);
      m.w32(u32(E + 4), day);
      c.pop(1);
      m.w8(u32(E + 8), c.rnd(g, 0xb));                                        // (its other bytes: the generator's address)
      c.A(0x009773e0, u32(P8() + 0x14), day, m.u32(u32(E + 8)), born, 0);
      const bytes = x => { for (let k = 0x13; k >= 0xc; k--) m.w8(u32(x + k), 0); };
      const a = c.A(POOL_NEW, null, 0x14);
      if (a !== 0) { m.w32(a, 0x00bfcb10); bytes(a); }
      m.w32(u32(P8() + 0x7c), a);
      if (a === 0) { h('b93f'); return 0; }                                   // untested
      bytes(a);
      m.w32(u32(a + 4), m.u32(u32(P4() + 4)));
      r.ebp = a;
      m.w32(u32(a + 8), c.X(m.u32(m.u32(u32(t + 0x38))), 4, a));
      const b = c.A(POOL_NEW, null, 0x28);
      if (b !== 0) m.w32(b, 0x00c0c660);
      m.w32(u32(p + 0x30), b);
      if (b === 0) { h('b93f'); return 0; }                                   // untested
      for (let k = 0xc; k < 0x28; k += 4) m.w32(u32(b + k), 0);
      m.w32(u32(b + 4), m.u32(u32(P4() + 4)));
      r.ebp = b;
      m.w32(u32(b + 8), c.X(m.u32(m.u32(u32(t + 0x30))), 4, b));
      const who = r.ebp = P4();
      r.edi = m.u32(u32(t + 0x34));
      m.w32(u32(who + 8), c.X(m.u32(r.edi), 4, who));
      const n = c.A(NEW, null, 0x68);
      m.w32(u32(E + 8), n);
      m.w32(STATE, 1);
      const k = n === 0 ? 0 : c.A(0x00522ca0, n);
      m.w32(STATE, NONE);
      if (k !== 0) {                                                          // his contract
        r.edi = where;
        m.w32(u32(k + 8), where);
        m.w8(u32(k + 0xc), m.u8(u32(where + 0x10)));
        for (const [off, v] of [[0x25, 2], [0x35, 2], [0x3a, 1], [0x30, 0], [0x24, 0x19], [0x3b, 0]]) m.w8(u32(k + off), v);
        m.w16(u32(k + 0x38), 0);
        c.X(u32(P8() + 0x48), 4, k);
      }
      return p;
    });
  });

  // 0073e360 (thiscall on the database): people made for the clubs of the
  // leagues that play (three kinds of staff, one to six each by the club's
  // reputation) and for the nations without a manager
  def(0x0073e360, 0, 'u32', (R, t) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    r.ebp = t;
    const clubs = () => m.u32(m.u32(u32(t + 0x14))), nations = () => m.u32(m.u32(u32(t + 0x2c)));
    const rep = x => i16(c.A(0x00754570, x));
    // a new person into the job
    const hire = (x, p, job, reg) => {
      r[reg] = m.u32(x);
      c.push(0, NONE, 0, 0, job);
      const who = c.A(0x007ce5c0, vb(m, p));
      c.pop(5);
      c.X(x, 0x2c, who, job, 0, 0, NONE, 0);
    };
    m.w32(u32(E - 4), 0);
    r.esi = m.u32(u32(clubs() + 8));
    for (let i = 0; i < m.i32(u32(clubs() + 8)); m.w32(u32(E - 4), ++i)) {
      const x = r.esi = item(c, m, clubs(), i);
      if (c.x(x, 0x1c) !== 0) continue;
      const n = m.u32(u32(x + 0x9c));
      if (n === 0 || m.u32(u32(n + 0x88)) === 0) continue;
      if (c.X(n, 8) === 0x2fd && rep(x) <= 0x1f4) { h('e3d7'); continue; }
      if (c.X(x, 0x34) === 0 || c.x(c.X(x, 0x34), 0x1c, 0) === 0) continue;
      for (const [have, job] of [[0x00756be0, 2], [0x007563e0, 0xe], [0x00756e00, 0xc]]) {
        const q = i8(Math.trunc((rep(x) + 0x1f4) * 6 / 10000));
        r.ebx = q <= 1 ? low(r.ebx, 1) : u32(Math.min(q, 6));
        const most = q <= 1 ? 1 : Math.min(q, 6);
        while (i8(c.A(have, x)) < most) {
          h('hire' + job);
          c.push(x, RNG);
          const nation = c.A(0x007597d0, x);
          c.pop(2);
          const p = c.A(0x0073b7c0, t, nation, RNG, x);
          if (p === 0) { h('e64b'); return r.eax; }                           // untested
          hire(x, p, job, 'edi');
        }
      }
    }
    for (let i = r.edi = 0; i < m.i32(u32(nations() + 8)); r.edi = ++i) {
      const x = r.esi = item(c, m, nations(), i);
      if (c.A(0x00753030, x) !== 0 || m.u32(u32(x + 0x88)) === 0) continue;
      h('hire16');
      hire(x, c.A(0x0073b7c0, t, x, RNG, x), 0x10, 'ebx');
    }
    return m.u32(u32(t + 0x2c));
  }));

  // 0043e360 (thiscall on the game; a flag; ret 4): command 5: the game made
  // from the database, every manager's part in turn, then the days up to the
  // start; al 1. With the flag only what a waiting window needs
  def(0x0043e360, 1, 'u32', (R, t, flag) => {
    const E = R.sp, m = R.m, STATE = u32(E - 4), S = u32(E - 0x1a4);
    t = u32(t);
    return guarded(R, E, 0x00a436f3, S, (c, r) => {
      const at_ = k => u32(S + k), TEXT = at_(0x10), START = at_(0x1c), DAY = at_(0x9c), NOW = 0x00d54f98;
      save(R, u32(E - 0x194), 'ebx', 'ebp', 'esi', 'edi');
      r.esi = t;
      // the managers: [the number's address (or the number), where kept]
      const get = list => {
        for (const [k, slot] of list) {
          const v = c.A(0x009824d0, null, k > 0xff ? m.u8(k) : k);
          c.esp = u32(c.esp - 4);
          if (typeof slot === 'string') r[slot] = v; else if (slot !== null) m.w32(at_(slot), v);
        }
      };
      get([[0x00d0d30c, 'ebx'], [0x00d0d30f, 0x88], [0x00d0d312, 0x50], [0x00d0d310, 0x28], [0x00d0d311, 0x54], [0x00d0d313, 0x5c], [0x00d0d314, 0x98],
        [0x00d0d315, null], [0x00d0d316, 0x84], [0x00d0d318, 0x64], [0x00d0d319, null], [1, null], [0x00d0d317, 0x74], [0x00d0d31a, 0x8c], [0x00d0d31c, 0x58], [0x00d0d31d, 0x94]]);
      c.esp = S;
      get([[0x00d0d31f, 0x60], [0x00d0d320, 0x7c], [0x00d0d325, 0x44], [0x00d0d31e, 0x68], [2, 0x2c], [0, 'ebp'], [0x00d0d323, 0x80], [0x00d0d324, 0x70],
        [0x00d0d326, 0x6c], [0x00d0d32d, 0x4c], [0x00d0d327, 0x90]]);
      c.A(0x0065ce30, null);
      get([[0x00d0d328, 0x48], [0x00d0d329, 0x78], [0x00d0d32b, 0x30]]);
      c.esp = S;
      const man = k => m.u32(at_(k)), rules = r.ebx;
      m.w16(at_(0xa0), m.u16(0x00d54f9c));
      m.w16(at_(0xa2), m.u16(0x00d54f9e));
      m.w32(DAY, 0x00add61c);
      m.w8(at_(0xa4), m.u8(0x00d54fa0));
      const from = r.edi = u32(t + 0xc);
      m.w32(STATE, 0);
      c.push(0, m.u16(u32(t + 0x12)));
      c.push(c.A(0x00976160, from));
      const day = c.A(0x00976110, from), month = m.u32(c.esp);
      c.pop(3);
      c.A(0x00436900, START, 0x384, day, month, m.u16(u32(t + 0x12)), 0);
      m.w8(STATE, 1);
      c.A(0x00981f20, at_(0xc0));
      m.w8(STATE, 2);
      c.A(0x0097ac30, at_(0x38));
      m.w32(at_(0x38), 0x00ab53f8);
      m.w8(STATE, 3);
      const app = r.edi = c.A(0x00a40114, null, r.ebp, 0, 0x00d0c4cc, 0x00d0d2e8, 0);
      const end = () => {
        m.w8(STATE, 2);
        c.A(0x00401290, at_(0x38));
        m.w8(STATE, 1);
        c.A(0x0097f180, at_(0xc0));
        return lo(r.eax, 1);
      };
      // a step told to the window: (its state, kind, two numbers)
      const tell = (state, kind, a, b) => {
        c.A(0x0097cd70, TEXT, 0x00ab6849);
        m.w8(STATE, state);
        c.A(0x00437d30, t, kind, TEXT, a, b);
        m.w8(STATE, 3);
        c.A(0x0097acb0, TEXT);
      };
      if (app === 0 || m.u8(u32(t + 9)) !== 0) { h('eeee'); return end(); }     // untested
      if ((flag & 0xff) !== 0) {
        h('ed0d');
        tell(6, 2, 0, 0x1e);
        m.w8(u32(t + 0x128), 5);
        m.w8(u32(t + 0x17a), 5);
        return end();
      }
      const more = () => c.A(0x00437ba0, t);
      const mark = () => { if (m.u8(u32(t + 8)) !== 0) m.w8(u32(t + 8), 1); };
      const next = () => { more(); mark(); };
      const get2 = off => m.u8(u32(t + off));
      more();
      c.rnd(RNG, 0x989680);
      const seed = c.rnd(RNG, 0x989680);
      c.push(seed);
      m.w32(u32(t + 0x18), seed);
      const gen = c.A(0x006dc560, null);
      c.pop(1);
      c.A(0x00436ae0, gen, seed);
      m.w16(0x00d54fa8, m.u16(at_(0x20)));
      m.w16(0x00d54faa, m.u16(at_(0x22)));
      m.w8(0x00d54fac, m.u8(at_(0x24)));
      c.A(0x009800e0, TEXT, 0x00eee4e0);
      m.w8(STATE, 4);
      c.A(0x00981eb0, TEXT);
      mark();
      m.w8(STATE, 3);
      c.A(0x0097f700, TEXT);
      c.A(0x007b0580, rules, get2(0x10d));
      more();
      const f = c.A(0x009800e0, at_(0xa8), 0x00eee4f4);
      m.w8(STATE, 5);
      c.A(0x0074aa70, DB, f, 1);
      m.w8(STATE, 3);
      c.A(0x0097f700, at_(0xa8));
      next();
      c.A(0x0073ddb0, DB, RNG);
      more();
      if (get2(0x145) === 0) { h('e792'); c.A(0x0073bab0, DB, RNG); c.A(0x0072c470, DB); more(); }   // untested
      if (get2(0x179) !== 0 && get2(0x145) !== 0) { h('e7c6'); c.A(0x00736bd0, DB, 1); }   // untested
      c.A(0x0073e360, DB);
      next();
      c.A(0x0072ea00, DB, START, RNG);
      more();
      c.A(0x007af0a0, rules, START);
      next();
      c.A(0x008ef950, null);
      next();
      c.A(0x00406560, DB);
      next();
      c.A(0x005d9d20, man(0x88), RNG);
      next();
      c.A(0x006dba50, man(0x50));
      next();
      c.A(0x005e5de0, man(0x5c));
      next();
      c.A(0x006b3a50, man(0x64));
      more();
      c.A(0x00656e30, man(0x6c));
      next();
      c.A(0x006a8590, man(0x74));
      next();
      c.A(0x00660bd0, man(0x8c), get2(0x110));
      next();
      r.ebx = man(0x98);
      c.A(0x00611a60, r.ebx);
      c.A(0x00612a40, r.ebx);
      next();
      c.A(0x00606530, man(0x30));
      c.A(0x006df140, man(0x84));
      next();
      c.A(0x005ed650, man(0x58));
      next();
      c.A(0x0060eab0, man(0x94));
      next();
      c.A(0x006bf800, man(0x60));
      more();
      c.A(0x005d81f0, man(0x7c));
      next();
      c.A(0x0066dd30, man(0x68));
      more();
      c.A(0x006506d0, man(0x80));
      next();
      c.A(0x005eccf0, man(0x70));
      more();
      c.A(0x005d5a50, man(0x44));
      next();
      c.A(0x006a5330, man(0x78));
      more();
      c.A(0x006535e0, man(0x90));
      next();
      c.A(0x005e02e0, man(0x48));
      more();
      c.A(0x0061dda0, man(0x4c));
      more();
      // the days from the start date to today's, one after another
      const days = r.ebp = c.A(0x00975ee0, START, NOW);
      tell(7, 1, 0, days);
      m.w16(u32(t + 0xea), m.u16(at_(0x22)));
      m.w16(u32(t + 0xe8), m.u16(at_(0x20)));
      m.w8(u32(t + 0xec), m.u8(at_(0x24)));
      if (get2(0xe0) !== 1) m.w8(u32(t + 0xe0), 1);
      m.w32(u32(t + 0x100), 0);
      while (get2(0xe0) !== 0) {
        const part = m.i8(0x00d54fa0), k = part - 1;
        if (part === 0 || ((Math.trunc(k / 4) + 6) * 0x64 + (k % 4) * 0xf & 0xffff) === 0) {
          r.ebx = c.A(0x00975ee0, NOW, DAY);
          if (i32(r.ebx) % 0xa === 0) tell(8, 1, r.ebx, days);
        }
        c.X(t, 0xc);
        c.X(man(0x54), 0xc);
      }
      r.ebx = 0;
      c.A(0x0041acf0, null, 3, 0);
      tell(0xa, 1, days, days);
      c.A(0x006a3e70, man(0x28), get2(0x10c));
      m.w32(u32(t + 0x100), 0);
      c.A(0x00436750, t);
      m.w32(u32(t + 0xb0), 0);
      m.w32(u32(t + 0xb4), Math.floor(c.A(0x00994c90, null) / 0x3e8));
      m.w16(u32(t + 0xbe), 0x76c);
      m.w16(u32(t + 0xbc), 0);
      m.w8(u32(t + 0xc0), 0);
      m.w8(u32(t + 9), 1);
      m.w8(0x00d54fb0, 1);
      c.A(0x00996260, app, 0);
      const win = r.ebx = man(0x2c), first = () => (m.i32(u32(win + 0x2c)) > 0 ? c.X(u32(win + 0x24), 0x24, 0) : 0);
      if (win !== 0 && first() !== 0) { h('ec81'); c.A(0x009997d0, c.A(0x00436be0, win, 0)); }   // untested
      c.A(0x00437c90, t);
      if (get2(0x169) !== 0) {                                                // untested
        h('eca6');
        if (c.a(0x009970b0, app, 0x2386, u32(t + 0x12c), u32(t + 0x138), 0) === 0) no(0x00989390);   // (a message box)
      }
      const v = first();                                                      // (as in 0043f750)
      if (v !== 0) { h('ed6f'); c.A(0x004966d0, m.u32(u32(v + 0x14))); }       // untested
      if (get2(0x108) !== 0) { h('ed85'); no(0x0043cda0); }                    // untested
      m.w8(u32(t + 0x58), 1);
      return end();
    });
  });

  const api = { PORTS: P, SPEC, HIT, setExe, fixedNumbers: numbers };
  if (node) module.exports = api;
  else root.CMGameNewN1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
