// W2-S10: the last day of the season (save 222's step 2305) and the small
// places the monthly samples still stop at, ported from cm0304.exe 4.1.5 by
// the disassembly (docs/game-day.md, section 62).
//
// Conventions as in game-day-s08.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Branches the recorded calls do not take are marked untested
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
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

  // the branches taken (labels; read by src/test/game-day-s10.test.js)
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
  // 009750a0 (a stream, a folder, a name, the file's type by value: put at
  // esp - 0x1c before; a mode, 1, 0) called from c
  function openAt(R, c, F, dir, name, mode) {
    const m = R.m, S = c.esp, V = u32(S - 0x1c), sp = R.sp;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), mode);
    m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), dir);
    R.sp = u32(S - 0x28);
    try { return ((c.r.eax = u32(withRegs(R, c.r, () => R.call(0x009750a0, F, dir, name, V, mode, 1, 0)))) & 0xff) !== 0; } finally { R.sp = sp; }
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


  const NATIONS = 0x00d54ef4, YEAR = 0x00d54f9e;
  const later = (m, a, b) => m.u16(u32(a + 2)) > m.u16(u32(b + 2)) || (m.u16(u32(a + 2)) === m.u16(u32(b + 2)) && m.i16(u32(a)) > m.i16(u32(b)));

  // ---- the news of a season's rules for a manager's club ------------------------------

  // 00774b20 (thiscall on a small list; another; ret 4): that one's things
  // copied into it, its own let go first
  def(0x00774b20, 1, 'none', (R, t, from) => {
    const m = R.m, E = R.sp;
    t = u32(t); from = u32(from);
    save(R, E, 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: from }), c = caller(R, u32(E - 0xc), r);
    m.w8(u32(t + 0xc), m.u8(u32(from + 0xc)));
    c.X(t, 0x18, 1, 1);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 4), 0);
    if (m.i8(u32(from + 8)) <= 0) { h('4b8a'); return; }                    // untested
    save(R, u32(E - 0xc), 'edi');
    c.esp = u32(E - 0x10);
    let i = 0;
    do {
      const e = r.edi = c.X(from, 0x24, m.u32(u32(E + 4)));
      const x = c.A(NEW, null, 8);
      if (x !== 0) {
        m.w8(x, m.u8(e));
        m.w8(u32(x + 1), m.u8(u32(e + 1)));
        m.w32(u32(x + 4), m.u32(u32(e + 4)));
        c.X(t, 4, x);
      }
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E + 4), i);
    } while (i8(i) < m.i8(u32(from + 8)));
  });
  // 004349a0 and 004348d0 (thiscall): the destructors of that list and of
  // its base: each thing let go (vf 0x28 with its place), then the array
  for (const [a, handler, table, next] of [[0x004349a0, 0x00a42b68, 0x00add4f4, 0x004348d0], [0x004348d0, 0x00a42b48, 0x00add4c4, 0]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      try {
        m.w32(u32(E - 0x10), t);
        if (next === 0) save(R, u32(E - 0x10), 'ebx', 'esi'); else save(R, u32(E - 0x10), 'esi');
        const S = u32(E - (next === 0 ? 0x18 : 0x14));
        const r = regs(R, { esi: t }), c = caller(R, S, r);
        if (next === 0) r.ebx = 0;
        m.w32(t, table);
        m.w32(u32(E - 4), 0);
        const arr = () => m.u32(u32(t + 4));
        if (arr() !== 0) {
          saveReg(R, u32(S - 4), 'edi');
          r.edi = 0;
          c.esp = u32(S - 4);
          if (m.i8(u32(t + 8)) > 0) {
            saveReg(R, u32(S - 8), 'ebp');
            const ebp = r.ebp;
            c.esp = u32(S - 8);
            for (let i = 0; i < m.i8(u32(t + 8)); r.edi = ++i) {
              r.ebp = 4 * i;
              c.X(t, 0x28, u32(arr() + 4 * i));
              m.w32(u32(arr() + 4 * i), 0);
            }
            r.ebp = ebp;
          }
          r.edi = regs(R).edi;
          c.esp = S;
          if (arr() !== 0) { c.A(FREE, null, arr()); m.w32(u32(t + 4), 0); }
        }
        m.w8(u32(t + 8), 0);
        if (next !== 0) { m.w32(u32(E - 4), NONE); c.A(next, t); } else {
          m.w32(t, 0x00adc7cc);
          m.w8(u32(t + 8), 0);
        }
      } finally { done(); }
    });
  }
  // 0064f240 (thiscall on the message): its destructor
  def(0x0064f240, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a69598);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 4), 0);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x004349a0, u32(t + 0x30));
      m.w32(u32(t + 4), 0x00ab5e90);
      m.w32(u32(t + 0xc), 0x00ab53bc);
      m.w32(u32(t + 4), 0x00ab5e84);
      m.w32(t, 0x00ab534c);
    } finally { done(); }
  });
  // 00550c90 (thiscall on the message; the club's row, how the rule is used,
  // the rule; ret 0xc): it filled in, and how many of the club's players the
  // rule names already; al 0 when there is nothing to choose
  def(0x00550c90, 3, 'u8', (R, t, row, how, rule) => {
    const m = R.m, E = R.sp;
    t = u32(t); row = u32(row); how = u32(how); rule = u32(rule);
    const b = (o, v) => m.w8(u32(t + o), v), B8 = o => m.i8(u32(t + o));
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: how }), c = caller(R, u32(E - 0xc), r);
    m.w32(u32(t + 0x20), m.u32(row));
    m.w32(u32(t + 0x24), m.u32(u32(row + 4)));
    b(0x28, m.u8(u32(row + 8)));
    b(0x29, m.u8(how));
    b(0x2a, m.u8(u32(how + 4)));
    b(0x2c, m.u8(u32(rule + 3)));
    const list = m.u32(u32(how + 8));
    if (list !== 0) { h('0cca'); c.A(0x00774b20, u32(t + 0x30), list); }
    b(0x40, m.u8(u32(how + 5)));
    b(0x2b, 0);
    const club = r.ebx = c.A(0x0074d2e0, m.u32(u32(t + 0x20)));
    m.w8(u32(E + 4), 0);
    if (m.i8(u32(club + 0x60)) > 0) {
      saveReg(R, u32(E - 0x10), 'ebp');
      c.esp = u32(E - 0x10);
      let i = 0;
      do {
        const sq = c.X(u32(club + 0x58), 0x24, m.u32(u32(E + 4)));
        m.w32(u32(E + 8), m.u16(u32(sq + 0x64)));
        r.ebp = 0;
        const men = u32(sq + 0x5c);
        if (m.i16(u32(E + 8)) > 0) r.edi = men;
        for (let j = 0; i16(j) < m.i16(u32(E + 8)); r.ebp = ++j) {
          if (c.x(c.X(men, 0x24, j), 0x54, club, m.u8(u32(t + 0x2c)), 0) !== 0) { h('0d3c'); b(0x2b, B8(0x2b) + 1); }
        }
        m.w8(u32(E + 4), ++i);
      } while (i8(i) < m.i8(u32(club + 0x60)));
    }
    const may = B8(0x29), are = B8(0x2b), least = B8(0x2a);
    if (may === are && least === 0) { h('0d6a'); return 0; }
    if (least !== 0 && may > least + are) { h('0d88'); b(0x29, least + are); }
    b(0x1e, m.u8(u32(t + 0x1e)) | 8);
    b(0x1c, 0xfe);
    b(0x1d, 1);
    return 1;
  });
  // 008b2e00 (thiscall; a ground; ret 4): the note of the two clubs that
  // share it, among all the notes
  def(0x008b2e00, 1, 'u32', (R, t, g) => {
    const m = R.m, E = R.sp, top = m.u32(0x00d54f24);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: top, esi: 0 }), c = caller(R, u32(E - 0xc), r);
    const n = () => m.i32(u32(m.u32(top) + 8));
    if (n() <= 0) return 0;                                                 // untested
    r.ebx = u32(g);
    for (let i = 0; i < n(); r.esi = ++i) {
      const e = c.X(m.u32(top), 0x24, i);
      if (m.u32(u32(e + 0x10)) === u32(g)) return e;
    }
    h('2e35');
    return 0;
  });
  // 008115d0: the kind of a round (a number)
  def(0x008115d0, 0, 'u8', R => lo(eaxIn(R), 0x33));
  // 0089c0b0 (thiscall on a competition; a club; ret 4): the club out of it
  def(0x0089c0b0, 1, 'none', (R, t, club) => {
    const E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: club }));
    c.A(0x0074ec80, club, 0);
    c.A(0x007b4e00, t, club);
  });
  // 0064ce50: the message's kind
  def(0x0064ce50, 0, 'u16', R => lo16(eaxIn(R), 8));
  // 0054f280 (thiscall on the message; where it is written; ret 4): what
  // 00550c90 put in it
  def(0x0054f280, 1, 'u8', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: out }), c = caller(R, u32(E - 8), r);
    const byte = o => c.a(0x00974400, out, m.u8(u32(t + o))) !== 0;
    r.esi = t;
    if (c.a(0x007388a0, CLUBS, m.u32(u32(t + 0x20)), out, 0, 0) === 0) return 0;   // untested, as every 0 but the last
    if (c.a(0x00738360, CLUBS, m.u32(u32(t + 0x24)), out) === 0) return 0;
    for (const o of [0x28, 0x29, 0x2a, 0x2b, 0x2c]) if (!byte(o)) return 0;
    if (c.a(0x00774b90, u32(t + 0x30), out) === 0) return 0;
    return byte(0x40) ? 1 : 0;
  });
  // 00774b90 (thiscall on the small list; where; ret 4): the list written,
  // then its byte +0xc
  def(0x00774b90, 1, 'u8', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    const done = seh(R, E, 0x00a77078);
    try {
      save(R, u32(E - 0x14), 'esi', 'edi');
      const r = regs(R, { esi: t, edi: out }), c = caller(R, u32(E - 0x1c), r);
      m.w32(u32(E - 0x14), 0x00afbdf8);
      m.w32(u32(E - 0x10), t);
      m.w32(u32(E - 4), 0);
      if (c.a(m.u32(0x00afbdfc), u32(E - 0x14), out) === 0) return 0;       // untested
      return c.a(0x00974400, out, m.u8(u32(t + 0xc))) !== 0 ? 1 : 0;
    } finally { done(); }
  });
  // 00524040 (thiscall on a view of that list; where; ret 4): how many, and
  // each one's two bytes and number
  def(0x00524040, 1, 'u8', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'edi');
    const list = () => m.u32(u32(t + 4));
    m.w8(u32(E - 4), m.u8(u32(list() + 8)));
    const r = regs(R, { ebp: t, edi: out }), c = caller(R, u32(E - 0xc), r);
    if (c.a(0x00974400, out, m.u32(u32(E - 4))) === 0) return 0;            // untested, as the other failures
    save(R, u32(E - 0xc), 'ebx', 'esi');
    c.esp = u32(E - 0x14);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 4), 0);
    for (let i = 0; i8(i) < m.i8(u32(list() + 8));) {
      const e = r.esi = c.X(list(), 0x24, m.u32(u32(E + 4)));
      if (c.a(0x00974400, out, m.u8(e)) === 0) return 0;
      if (c.a(0x00974400, out, m.u8(u32(e + 1))) === 0) return 0;
      if (c.a(0x00974440, out, m.u32(u32(e + 4))) === 0) return 0;
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E + 4), i);
    }
    return 1;
  });
  // 00804030 (thiscall on a competition; one of its stages; ret 4): the
  // stage is over, the next one made (the first: 00801980)
  def(0x00804030, 1, 'none', (R, t, stage) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7d9e8);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi');
      const k = m.u8(u32(stage + 8));
      const r = regs(R, { ebx: 0, ebp: t, esi: u32(stage) }), c = caller(R, u32(E - 0x28), r);
      if (k === 0) { c.A(0x00801980, t); return; }
      if (k === 1 || k === 0xff) { h('407b'); c.A(0x008032c0, t); return; }
      if (k !== 2) return;                                                  // untested
      h('409e');                                                            // untested
      save(R, u32(E - 0x28), 'edi');
      c.esp = u32(E - 0x2c);
      r.edi = 0;
      for (let i = 0; i < i16(c.X(stage, 0x80)); r.edi = ++i) {
        const x = c.X(stage, 0x84, i);
        if (m.u8(u32(x + 6)) !== 0) continue;
        c.A(0x0074eca0, m.u32(x), t, NONE);
        break;
      }
      c.A(0x00801f10, t);
      const L = u32(E - 0x1c), n = () => m.i16(u32(L + 8)), sp = c.esp;
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00af7590); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x007b7600, null, c.under([NONE, L], () => c.X(t, 8)), NONE, L);
      c.esp = sp - 0xc;
      c.A(0x007b7600, null, 0x13db94, NONE, L);
      c.esp = sp - 0x18;
      c.A(0x007b7600, null, 0x13db96, NONE, L);
      c.esp = sp;
      const one = n() === 1 && m.u16(u32(t + 0x7c)) === 0x7d3 && c.X(c.A(0x0074d2f0, c.X(L, 0x24, 0)), 8) === 0x301;
      if (!one) {
        r.esi = 0;
        for (let i = 0; i < n(); r.esi = ++i) c.A(0x0074ec80, c.under([0], () => c.X(L, 0x24, i)), 0);
      }
      c.A(0x004fd420, L);
    } finally { done(); }
  });
  // ---- small ones ---------------------------------------------------------------

  // 007ff060 (a stage's table slot; -, a round; ret 8): does the round's
  // stage say 8
  def(0x007ff060, 2, 'u32', (R, t, _a, rd) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) })), v = c.X(R.m.u32(u32(rd + 0x1c)), 8);
    if (v !== 8) return v;
    h('f074');
    c.A(0x007b9b70, t);
    return c.r.eax;
  });
  // 0080ef80 (thiscall on a draw; a round, a tie; ret 8): the tie's two sides
  // changed round, and in the ties they come from which side is which
  def(0x0080ef80, 2, 'u32', (R, t, rd, tie) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const rows = m.u32(u32(t + 0x28)), row = k => m.u32(u32(rows + 4 * k));
    const p = u32(row(i8(rd)) + i16(tie) * 0x46);
    let eax = p;
    const a = m.u16(p), b = m.u8(u32(p + 2)), c = m.u16(u32(p + 4));
    m.w16(p, m.u16(u32(p + 8))); m.w8(u32(p + 2), m.u8(u32(p + 0xa))); m.w16(u32(p + 4), m.u16(u32(p + 0xc)));
    m.w16(u32(p + 0xc), c); m.w16(u32(p + 8), a); m.w8(u32(p + 0xa), b);
    for (let s = 0; s < 2; s++) {
      const q = u32(p + 4 + 8 * s), from = m.i8(u32(q - 2));
      if (from <= -1) continue;
      eax = lo16(eax, m.u16(q));
      if (m.i16(q) <= -1) continue;
      eax = u32(m.i16(q) * 0x46 + row(from) + 0x14);
      for (let k = 0; k < 2; k++, eax = u32(eax + 6)) {
        if (m.u8(u32(eax - 2)) === (rd & 0xff) && m.u16(eax) === (tie & 0xffff)) m.w8(u32(eax + 2), s === 0 ? 1 : 0);
      }
    }
    return eax;
  });
  // 0080ee60 (thiscall on a cup's rounds; a club, a round, the club it met, a
  // sum, what for; ret 0x14): the money to the club and the news of it
  def(0x0080ee60, 5, 'none', (R, t, club, a2, a3, a4, a5) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64), M = u32(E - 0x54);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a7e0a8);
    try {
      save(R, u32(E - 0x58), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      c.A(0x0074b770, M);
      r.ebx = 0;
      m.w32(M, 0x00bf9724); m.w32(u32(M + 4), 0x00bf9718);
      m.w32(u32(M + 0x28), 0x00ae0f88); m.w32(u32(M + 0x2c), 0x00ae0f78); m.w32(u32(M + 0x30), NONE);
      for (const o of [0x34, 0x38, 0x3c, 0x20, 0x24]) m.w32(u32(M + o), 0);
      m.w32(u32(E - 4), 0);
      const part = c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = club;
      m.w32(u32(S + 0xc), part);
      if (m.u8(u32(club + 0x24)) !== 0) return;
      saveReg(R, u32(S - 4), 'ebp');
      c.esp = u32(S - 4);
      const row = c.A(0x0074d2e0, club);
      r.ebp = u32(a4);
      c.X(m.u32(u32(row + 0xd0)), 0x7c, a4);
      c.A(0x0054f3f0, M, club, a4, m.u32(u32(t + 0x18)), t, a5, a3);
      c.A(0x0064fd50, part, M, club, 0);
    } finally { done(); }
  });
  // 007b5aa0 (a cup's slot; a match, a club; ret 8): the match that was
  // drawn, with its number
  def(0x007b5aa0, 2, 'u32', (R, t, fx, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); fx = u32(fx);
    saveReg(R, u32(E - 4), 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 4), r);
    const x = c.X(u32(t + 0x70), 0x24, who);
    if (x === 0) return 0;
    saveReg(R, u32(E - 8), 'esi');
    r.esi = fx;
    c.esp = u32(E - 8);
    c.A(0x0080ee00, x, fx, NONE);
    const e = c.A(0x007c3e50, m.u32(u32(t + 0x84)), fx, 1);
    m.w16(u32(e + 4), m.u16(u32(fx + 0x48)));
    return e;
  });
  // 007c1fb0 (thiscall on the fixtures; the address of a list; ret 4): what
  // of it is still to be moved; nothing when there is no list of such
  def(0x007c1fb0, 1, 'none', (R, t, at0) => {
    const m = R.m, E = R.sp, S = u32(E - 0x54);
    const done = seh(R, E, 0x00a7a1b8);
    try {
      save(R, u32(E - 0x4c), 'ebx', 'esi');
      for (const o of [0x1c, 0x28, 0x34, 0x40]) { m.w32(u32(S + o), DATE_VT); m.w16(u32(S + o + 6), 0x76c); m.w16(u32(S + o + 4), 0); }
      m.w32(u32(S + 8), u32(S + 0x14));
      const x = m.u32(u32(at0));
      m.w32(u32(E - 4), 0);
      m.w32(u32(S + 0x14), x);
      if (x === 0) return 0;                                                // untested
      saveReg(R, u32(S - 4), 'edi');
      const L = u32(t + 0x5d0), arr = m.u32(u32(L + 4));
      if (arr === 0) return 0;
      // the row another season kept for the club: its four figures, each with
      // its day and today's; then that row leaves the list
      h('2041');
      const row = u32(at0), r = regs(R, { ebx: 0, esi: row, edi: L }), c = caller(R, u32(S - 4), r), KEPT = u32(E + 4);
      const got = c.A(0x00a400a6, null, u32(S + 8), arr, u32(m.i16(u32(L + 8))), 4, 0x007bf130);
      if (got === 0) return 0;
      const old = m.u32(got);
      m.w32(KEPT, old);
      const TODAY = 0x00d54f98;
      for (let k = 0; k < 4; k++) {
        const o = u32(old + 4 + 0xc * k), n = u32(row + 0x20 + 0x14 * k);
        m.w32(n, u32(m.i16(o)));
        for (const [d, from] of [[8, u32(o + 8)], [0x10, u32(TODAY + 4)]]) { m.w16(u32(n + d + 2), m.u16(u32(from + 2))); m.w16(u32(n + d), m.u16(from)); }
      }
      m.w32(u32(S + 0xc), 0x00c23e98); m.w32(u32(S + 0x10), KEPT);
      if (m.u32(u32(L + 4)) === 0) return 0;                                // untested
      saveReg(R, u32(S - 8), 'ebp');
      c.esp = u32(S - 8);
      const last = r.ebp = u32(m.i16(u32(L + 8)) - 1);
      for (let i = 0; i <= i32(last); i++) {
        r.esi = i;
        if (c.a(0x006179c0, u32(S + 0xc), u32(m.u32(u32(L + 4)) + 4 * i)) === 0) continue;
        c.X(L, 0x10, i, 1, 1);
        break;
      }
      return 0;
    } finally { done(); }
  });
  // 0061e3c0 (a talk's worth, a double)
  def(0x0061e3c0, 0, 'f64', (R, t) => C(R, u32(R.sp - 0x14), regs(R), 0x007c97a0, t, 0, 5, R.m.u32(0x00ab6e90), R.m.u32(0x00ab6e94)));
  // 004c4690, 0065f0d0 (thiscall; free it too): scalar deleting destructors
  for (const [a, dtor] of [[0x004c4690, 0x004c18a0], [0x0065f0d0, 0x0065f0f0]]) {
    def(a, 1, 'u32', (R, t, flag) => {
      const E = R.sp;
      t = u32(t);
      saveReg(R, u32(E - 4), 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: t }));
      c.A(dtor, t);
      if (flag & 1) c.A(DELETE, null, t);
      return t;
    });
  }
  def(0x0065f0f0, 0, 'none', (R, t) => { R.m.w32(u32(t + 8), DATE_VT); R.m.w32(u32(t), 0x00ab534c); });
  // 007506c0 (a holder's destructor)
  def(0x007506c0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    m.w32(t, 0x00c11f14);
    if (m.u32(u32(t + 4)) !== 0) no(0x007506d0);
    m.w16(u32(t + 8), 0);
    return 0;
  });
  // 004025b0 (thiscall; a text; ret 4): a file's type made
  def(0x004025b0, 1, 'u32', (R, t, text) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    R.m.w32(t, 0x00ab60ac);
    caller(R, u32(E - 4), regs(R, { esi: t, eax: u32(text) })).A(0x00401090, t, text);
    return t;
  });
  // the three parts of a message without its last field, copied or let go
  // (0061e3f0 the message of a result, 00449890 and 004c1950 a list of names)
  def(0x0061e3f0, 0, 'u32', (R, t) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v);
    w(0x84, DATE_VT); w(0x78, 0x00ab534c); w(0x40, 0x00ab534c);
    w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
    return u32(t + 0x40);
  });
  def(0x0061e440, 0, 'u32', R => lo16(eaxIn(R), 0x19c));
  def(0x00449890, 0, 'none', (R, t) => { if (u32(t) === 0) no(0x0044989c); R.m.w32(u32(t + 4), 0x00ab534c); });
  const names = (m, t, v) => {
    m.w32(u32(t), 0x00ae0f88); m.w32(u32(t + 4), 0x00ae0f78);
    v.forEach((x, i) => m.w32(u32(t + 8 + 4 * i), x));
    return u32(t);
  };
  def(0x004613d0, 0, 'u32', (R, t) => names(R.m, t, [NONE, 0, 0, 0]));
  def(0x004c1950, 1, 'u32', (R, t, from) => names(R.m, t, [8, 0xc, 0x10, 0x14].map(o => R.m.u32(u32(from + o)))));
  // 00620200 (a moment of a match copied)
  def(0x00620200, 1, 'u32', (R, t, from) => {
    const m = R.m;
    m.w32(u32(t), 0x00bf5168);
    for (const o of [4, 5, 6]) m.w8(u32(t + o), m.u8(u32(from + o)));
    m.w32(u32(t + 8), m.u32(u32(from + 8)));
    m.w8(u32(t + 0xc), m.u8(u32(from + 0xc)));
    for (const o of [0x10, 0x14]) m.w32(u32(t + o), m.u32(u32(from + o)));
    return u32(t);
  });
  // 00620360 (a moment by value, a match; ret 0x1c): the person of it
  def(0x00620360, 7, 'u32', (R, t, _a, who, b, c4, d, e, match) => {
    const E = R.sp;
    const done = seh(R, E, 0x00a68558);
    try {
      R.m.w32(u32(E - 4), 0);
      const side = u32(i8(who) * 0x688 + u32(match));
      return caller(R, u32(E - 0xc), regs(R)).A(0x008c3d00, u32(side + (i8(who >>> 8) << 6) + 0x668));
    } finally { done(); }
  });
  // 0074d670 (cdecl; two holders of a person's row): which comes first
  def(0x0074d670, 2, 'i32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a76070);
    try {
      save(R, u32(E - 0x24), 'esi', 'edi');
      const x = m.u32(u32(a)), y = m.u32(u32(b));
      m.w32(u32(E + 8), m.u32(u32(x + 0x1c)));
      m.w32(u32(E + 4), m.u32(u32(y + 0x1c)));
      const v = caller(R, u32(E - 0x2c), regs(R, { esi: x, edi: y })).A(0x00752760, null, u32(E + 8), u32(E + 4));
      if (v === 0) no(0x0074d6be);
      return i32(v);
    } finally { done(); }
  });
  // 007545e0 (thiscall on a club's row; how much; ret 4): the repute of its
  // club and of the one behind it raised
  def(0x007545e0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
    const x = c.A(0x00752b10, t, 0);
    r.edi = lo16(r.edi, v);
    if (x !== 0) {
      const n = m.i16(u32(x + 0x48)) + i16(v);
      if (n < 1) no(0x00754602);
      if (n > 0x2710) no(0x00754611);
      c.A(0x0074f210, x, u32(n));
    }
    const y = c.A(0x00752b10, t, 2);
    if (y !== 0) no(0x0075462b);
    return y;
  });
  // 00797a20 (a rule's part; a stream; ret 4): written
  def(0x00797a20, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    c.A(0x00974400, s, m.u8(u32(t + 4)));
    c.A(0x00974400, s, m.u8(u32(t + 5)));
    c.A(0x007388a0, CLUBS, m.u32(u32(t + 8)), s, 0, 0);
    return lo(c.X(u32(t + 0xc), 0xc, s), 1);
  });
  // 00457ec0 and 00457280 (a slot for a nation, a stream, the nations; ret
  // 0xc): one read by its place, checked by its number
  def(0x00457ec0, 3, 'u32', (R, t, out, s, list) => {
    const m = R.m, E = R.sp;
    out = u32(out);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(out, 0);
    if (m.u8(u32(s + 8)) !== 0) no(0x00457ee6);
    return caller(R, u32(E - 4), regs(R, { esi: out, eax: u32(s) })).A(0x00457280, t, out, s, list);
  });
  def(0x00457280, 3, 'u32', (R, t, out, s, list) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); list = u32(list);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: s, edi: out, ebx: u32(t) }), c = caller(R, u32(E - 0xc), r);
    m.w32(out, 0);
    if (c.a(0x009741a0, s, u32(E + 4)) === 0) no(0x00457330);
    if (m.u8(u32(E + 4)) === 0xff) return lo(c.r.eax, 1);                     // none
    if (c.a(0x00974210, s, u32(E + 8)) === 0) no(0x00457330);
    const k = m.i8(u32(E + 4));
    if (k < 0) no(0x00457330);
    r.esi = list;
    if (k < m.i32(u32(list + 0x14))) no(0x004572d8);
    const l = m.u32(list);
    if (k >= m.i32(u32(l + 8))) no(0x0045730b);
    const x = c.X(l, 0x24, u32(k));
    m.w32(out, x);
    if (x === 0) no(0x00457330);
    if (c.X(x, 8) !== m.u32(u32(E + 8))) no(0x00457322);
    const v = c.A(0x00404730, list, u32(k));
    m.w32(out, v);
    return lo(v, v !== 0 ? 1 : 0);
  });

  // ---- a result told ------------------------------------------------------------

  // 00565cb0 (thiscall on the message of a result; thirty values; ret 0x78)
  def(0x00565cb0, 30, 'none', (R, t, ...a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5a4b8);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
      const b = (o, k) => m.w8(u32(t + o), a[k - 1]), w = (o, k) => m.w32(u32(t + o), a[k - 1]);
      w(0x24, 1); w(0x28, 2); b(0x2c, 3); b(0x2d, 4); b(0x98, 29); b(0x99, 30); b(0x2e, 5); b(0x2f, 6); b(0x30, 7); b(0x31, 8);
      m.w32(u32(E - 4), 0);
      const part = c.A(PART, null, m.u8(0x00d0d315));
      m.w32(u32(E + 0x10), 0);
      m.w32(u32(E + 0xc), 0);
      m.w8(u32(t + 0x32), c.A(0x006285f0, part, 0x80, a[0], u32(E + 0x10), u32(E + 0xc), u32(t + 0x34)));
      w(0x38, 9);
      if (u32(a[8]) === 0) { h('5d6f'); m.w32(u32(t + 0x38), c.A(0x00547fb0, m.u32(0x00d54f20), 0x00023e56)); }   // untested
      w(0x44, 12); w(0x48, 13); w(0x4c, 14); w(0x50, 15); b(0x54, 16);
      const T = 0x0074f5b0, who = u32(a[1]);
      if (who !== 0 && c.A(T, who, 1) !== 0 && c.A(0x007ce5c0, vb(m, c.A(T, who, 1), 4)) !== 0) {
        m.w32(u32(t + 0x70), c.A(0x007ce5c0, vb(m, c.A(T, who, 1), 4)));
      }
      w(0x58, 17); w(0x5c, 18); b(0x60, 19); b(0x61, 20); w(0x6c, 23); w(0x64, 21); w(0x68, 22); w(0x80, 1);
      const x = m.i8(u32(t + 0x2c)), y = m.i8(u32(t + 0x2d)), away = m.u8(u32(t + 0x2e)) !== 0;
      m.w8(u32(t + 0x7c), away ? y : x); m.w8(u32(t + 0x7d), away ? x : y);
      m.w16(u32(t + 0x8a), m.u16(DATE + 6)); m.w16(u32(t + 0x88), m.u16(DATE + 4));
      w(0x90, 25); b(0x8c, 24); b(0x94, 26); b(0x95, 27); b(0x96, 28);
      m.w8(u32(t + 0x97), x > y ? (x - y <= 2 ? 2 : 1) : x === y ? 3 : y - x > 2 ? 5 : 4);
    } finally { done(); }
  });
  // 00565f10 (that message; a stream; ret 4): written
  def(0x00565f10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    const d = o => m.u32(u32(t + o)), bytes = (...L) => L.forEach(o => c.A(0x00974400, s, m.u8(u32(t + o))));
    const club = o => c.A(0x007388a0, CLUBS, d(o), s, 0, 0), thing = o => c.A(0x0072c4d0, CLUBS, d(o), s, 0);
    const id = o => {
      if (m.u8(u32(s + 8)) === 0) c.A(0x00414530, CLUBS, d(o), s);
      else c.A(0x00974410, s, d(o) !== 0 ? m.u32(u32(d(o) + 8)) : NONE);    // untested
    };
    club(0x24); club(0x28);
    bytes(0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31);
    id(0x34);
    bytes(0x32);
    id(0x38);
    c.X(u32(t + 0x40), 4, s);
    thing(0x70); thing(0x58);
    club(0x5c);
    bytes(0x60, 0x61);
    c.A(0x00974440, s, d(0x64)); c.A(0x00974440, s, d(0x68));
    thing(0x6c);
    c.X(u32(t + 0x78), 4, s);
    bytes(0x8c);
    thing(0x90);
    bytes(0x94, 0x95, 0x96, 0x97, 0x98, 0x99);
    return lo(c.r.eax, 1);
  });
  // 006236a0 (thiscall; a finished match, how much it matters; ret 8): a
  // result told of the side that won the shoot-out, else of the one with the
  // better name: by the goals, the reputes, the shots
  def(0x006236a0, 2, 'none', (R, t, mt, how) => {
    const m = R.m, E = R.sp, S = u32(E - 0x110);
    mt = u32(mt); how = u32(how);
    const done = seh(R, E, 0x00a685f6);
    try {
      save(R, u32(E - 0x100), 'ebx', 'ebp', 'esi', 'edi');
      if (mt === 0) return;                                                 // untested
      const at0 = o => u32(S + o), b = (o, v) => m.w8(at0(o), v), g = o => m.u32(at0(o));
      const fx = u32(mt + 4), r = regs(R, { esi: mt, edi: fx }), c = caller(R, S, r);
      b(0x10, 0);
      m.w32(at0(0x38), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(at0(0x48), news);
      // (home: the side it is told of; other: 1 when that is the second one)
      const pen1 = m.u8(u32(mt + 0x5aa)), pen2 = m.u8(u32(mt + 0xc32));
      let home = m.u32(u32(fx + 0x10)), away = m.u32(u32(fx + 0x18)), other = 0;
      if (pen1 !== 0 || pen2 !== 0) { h('3751'); if (pen1 <= pen2) other = 1; }
      else {
        const rep = x => m.i16(u32(x + 0x48));
        if (home === 0 || away === 0) return;                               // untested
        if (rep(home) < rep(away)) { h('3728'); other = 1; }
      }
      if (other) [home, away] = [away, home];
      r.ebp = home;
      m.w32(at0(0x14), away);
      r.ebx = lo(r.ebx, other);
      b(0x24, other);
      if (home === 0 || away === 0) return;                                 // untested
      if (c.A(0x0074f5b0, home, 1) === 0) return;                           // untested
      if (c.A(0x0074f5b0, away, 1) === 0) return;                           // untested
      if (m.u32(u32(fx + 8)) !== 0) m.w32(at0(0x38), m.u32(u32(fx + 8)));
      const L = at0(0x50);
      c.A(0x004613d0, L);
      m.w32(u32(E - 4), 0);
      c.A(0x007b17a0, fx, L, 1);
      const one = u32(mt + 0x688 * other), two = u32(mt + 0x688 * (1 - other)), B8 = (p, o) => m.u8(u32(p + o));
      r.esi = two;
      b(0x4c, B8(one, 0x5a9)); b(0x3c, B8(one, 0x5aa));
      b(0x44, B8(two, 0x5a9)); b(0x40, B8(two, 0x5aa));
      r.ebx = lo(r.ebx, B8(two, 0x5aa));
      const by = i8(B8(one, 0x5a9) - B8(two, 0x5a9));
      h('by:' + Math.max(-3, Math.min(3, by)));                             // reached: -2
      b(0x10, by >= 3 ? 7 : by === 2 ? 6 : by === 1 ? 5 : by === 0 ? (m.i8(at0(0x3c)) > 0 || m.i8(at0(0x40)) > 0 ? 8 : 4) : by === -1 ? 3 : by === -2 ? 2 : 1);
      const gap = i16(m.u16(u32(home + 0x48)) - m.i16(u32(away + 0x48)));
      const far = gap >= 0xfa0 ? 5 : gap >= 0x5dc ? 4 : gap >= -0x5dc ? 3 : gap >= -0xfa0 ? 2 : 1;
      h('far:' + far);                                                      // reached: 4
      b(0x20, far);
      // (the shares are worked out from the addresses of the two figures, not
      // from the figures)
      const p1 = u32(one + 0x5cc), p2 = u32(two + 0x5cc), K = f64(m, 0x00adb7d0), FIFTY = f64(m, 0x00bf5ff8);
      const q = f64(m, 0x00ab62b8) / i32(p1 + p2);
      m.w32(at0(0x1c), p1);
      b(0x1b, B8(two, 0x5b1));
      const y = i32(p2) * q * K;
      let x = i32(p1) * q * K - FIFTY;
      w64(m, at0(0x30), y);
      w64(m, at0(0x28), x);
      const low = f64(m, 0x00ab5ee0);
      if (!(low <= x)) { h('3931'); x = low; w64(m, at0(0x28), x); }        // untested
      let z = y - FIFTY;
      if (!(low <= z)) { h('3954'); z = low; }                              // untested
      m.w32(at0(0x1c), u32(m.i8(u32(one + 0x5b1))));
      r.ebx = lo(r.ebx, B8(two, 0x5b1));
      const v1 = c.ftol(0x00623970, m.i8(u32(one + 0x5b1)) + x);
      m.w32(at0(0x1c), u32(m.i8(at0(0x1b))));
      r.ebx = lo(r.ebx, v1);
      const v2 = c.ftol(0x00623986, m.i32(at0(0x1c)) + z);
      const d = i8(v1 - v2);
      r.ebx = lo(r.ebx, d);
      const run = d >= 0xf ? 1 : d >= 5 ? 2 : d >= -5 ? 3 : d >= -0xf ? 4 : 5;
      h('run:' + run);                                                      // reached: 3
      b(0x30, run);
      b(0x28, 0);
      if (i16(c.A(0x00434fe0, u32(fx + 0x24))) > 0x6a4) b(0x28, 1);
      const M = at0(0x68), V = u32(S - 0x54);
      c.A(0x006218d0, M);
      const goals = [g(0x3c), g(0x40)], third = g(0x28);
      m.w32(at0(0x40), V);
      m.w8(u32(E - 4), 1);
      c.esp = V;
      c.A(0x004c1950, V, L);
      c.esp = S;
      const list = [0, 1, 2, 3, 4, 5].map(i => m.u32(u32(V + 4 * i)));
      c.A(0x00565cb0, M, home, g(0x14), g(0x4c), g(0x44), g(0x24), g(0x10), g(0x20), g(0x30), g(0x38),
        ...list, third, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, ...goals);
      r.esi = how;
      r.ebx = news;
      c.A(0x00650040, news, M, home, how);
      c.A(0x00650290, news, M, m.u32(u32(fx + 4)), how);
      c.A(0x0061e3f0, M);
      c.A(0x00449890, L);
    } finally { done(); }
  });
  // 00650290 (thiscall on the news; a message, a competition, how much it
  // matters; ret 0xc): the message to the managers who follow that competition; none of
  // the recorded ones does
  def(0x00650290, 3, 'u32', (R, t, msg, comp, mt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); msg = u32(msg); comp = u32(comp);
    save(R, u32(E - 4), 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, S, r);
    r.ebx = lo(r.ebx, 0);
    m.w32(u32(E - 4), 0);
    if (comp === 0) return 0;                                               // untested
    save(R, u32(E - 0xc), 'ebp', 'esi');
    r.ebp = msg;
    const CLUB = 0x60, MAN = 0x98, STAGE = 0x00752b10, HOLDS = 0x0074fa80;
    let i = 0, l, told = 0;
    // one of the people of the list (o): has his club (slot 0x60), or the one
    // he follows (+9c of slot 0x98), to do with the competition
    const side = o => c.X(o, CLUB), other = o => { const x = c.X(o, MAN); return x === 0 ? 0 : m.u32(u32(c.X(o, MAN) + 0x9c)); };
    const again = o => m.u32(u32(c.X(o, MAN) + 0x9c));
    const nation = o => {                                                   // 00650315: the same place (+88 = +48)
      if (side(o) !== 0 && m.u32(u32(side(o) + 0x88)) !== 0 && m.u32(u32(side(o) + 0x88)) === m.u32(u32(comp + 0x48))) return true;
      if (other(o) === 0 || m.u32(u32(again(o) + 0x88)) === 0) return false;
      return m.u32(u32(again(o) + 0x88)) === m.u32(u32(comp + 0x48));
    };
    const plays = o => {                                                    // 00650401: plays in it, by two stages (0, 9)
      for (const k of [0, 9]) {
        if (side(o) === 0 || c.A(STAGE, c.under([k], () => side(o)), k) === 0) continue;
        if (c.A(HOLDS, c.under([comp], () => c.A(STAGE, c.under([k], () => side(o)), k)), comp) !== 0) return true;
      }
      for (const k of [0, 9]) {
        if (other(o) === 0 || c.A(STAGE, again(o), k) === 0) continue;
        const x = again(o);
        if (c.A(HOLDS, c.under([comp], () => c.A(STAGE, x, k)), comp) !== 0) return true;
      }
      return false;
    };
    const watches = o => {                                                  // 006505e9: the first of his own list (+58)
      if (c.X(o, MAN) === 0) return false;
      let x = c.X(o, MAN);
      if (m.i8(u32(x + 0x60)) <= 0 || c.X(u32(x + 0x58), 0x24, 0) === 0) return false;
      x = c.X(o, MAN);
      return c.A(HOLDS, m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0, comp) !== 0;
    };
    for (; i16(i) < m.i16(u32((l = m.u32(u32(t + 0xc))) + 0x10)); m.w32(u32(E - 4), ++i)) {
      const p = r.esi = c.X(u32(l + 8), 0x24, i);
      if (p === 0) continue;                                                // untested
      const k = i32(c.X(comp, 8)), o = vb(m, p, 4);
      let yes = false;
      if (k === 0x13db89) { h('0290:all'); yes = true; } else
      if (k === 0x1900d || k === 0x13db8b) { yes = plays(o); h('0290:plays' + yes); } else
      if (k === 0x1900e || (k > 0x13db8b && k <= 0x13db8e)) { yes = nation(o); h('0290:nation' + yes); }
      if (!yes) { yes = watches(o); if (yes) h('0290:watches'); }
      if (!yes) continue;
      c.A(0x0064f8d0, t, msg, p, 0xa, 0);
      told = 1;
      r.ebx = lo(r.ebx, 1);
    }
    return lo(l, told);
  });
  // 0054f5b0 (a message of money and a match; a stream; ret 4): written
  def(0x0054f5b0, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s })), club = o => c.a(0x007388a0, CLUBS, m.u32(u32(t + o)), s, 0, 0) !== 0;
    return lo(c.r.eax, club(0x20) && club(0x24) && c.x(u32(t + 0x2c), 4, s) !== 0
      && c.a(0x00974440, s, m.u32(u32(t + 0x40))) !== 0 && c.a(0x00974400, s, m.u8(u32(t + 0x44))) !== 0 ? 1 : 0);
  });
  // 00782590 (cdecl; two matches of a club's day): which is the greater, by
  // their clubs: by the places in the same family, or by the order 0074d670 gives
  def(0x00782590, 2, 'i32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp, a = m.u32(u32(m.u32(u32(pa)) + 0x10)), b = m.u32(u32(m.u32(u32(pb)) + 0x10));
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const real = x => m.u8(u32(x + 0x24)) === 0;
    if (real(a) !== real(b)) { h('2607'); return real(a) ? -1 : 1; }
    const r = regs(R, { ebp: a, esi: b, edi: m.u32(u32(pb)) }), c = caller(R, u32(E - 0x10), r), of = x => m.u32(u32(x + 0x1c));
    r.ebx = lo(r.ebx, real(a) ? 1 : 0);
    if (of(a) === of(b)) {
      r.esi = a; r.ebx = of(a);
      const y = r.edi = u32(i8(c.A(0x004fd760, of(b), b)));
      return i8(c.A(0x004fd760, of(a), a)) - i32(y);
    }
    h('25e8');
    m.w32(u32(E + 8), a);
    m.w32(u32(E + 4), b);
    return i32(c.A(0x0074d670, null, u32(E + 8), u32(E + 4)));
  });
  // 0089e390 (thiscall on it; a case, where the rule goes, where its kind
  // goes; ret 0xc): what the board can ask of a club
  def(0x0089e390, 3, 'u8', (R, t, which, out, kind) => {
    const m = R.m, E = R.sp;
    out = u32(out);
    save(R, E, 'ebx', 'esi');
    if (u32(kind) !== 0) m.w8(kind, 7);
    if (out === 0) return 1;
    const c = caller(R, u32(E - 8), regs(R, { ebx: 0, esi: out }));
    const k = i8(which);
    if (k < 0 || k > 6) no(0x0089e47c);
    h('rule:' + k);
    if (k === 2) {
      // what is left of the whole beside the half of case 1
      const half = Math.trunc(i8(c.A(0x0089e370, t)) / 2);
      m.w16(out, i8(c.A(0x0089e320, t)) - half);
    } else {
      const n = i8(c.A(k === 1 ? 0x0089e370 : k === 6 ? 0x0089e340 : 0x0089e320, t));
      m.w16(out, k === 1 ? Math.trunc(n / 2) : n);
    }
    m.w8(u32(out + 9), 0);
    m.w8(u32(out + 8), k === 2 ? 1 : k < 2 ? 8 : 9);
    m.w32(u32(out + 4), k === 1 || k === 2 ? 0x15 : 0x49);
    return 1;
  });
  // 00722070 (thiscall on one of the staff): he as a player's row, or 0
  def(0x00722070, 0, 'u32', (R, o) => caller(R, R.sp, regs(R, {})).A(0x00a40114, null, u32(o), 0, 0x00d0b6d4, 0x00d1f91c, 0));
  // 007526c0 (thiscall on a club's row; three small numbers and a man; ret
  // 0x10): put together in its list at +64
  def(0x007526c0, 4, 'none', (R, t, a, b, d, man) => {
    const m = R.m, S = u32(R.sp - 8);
    [a, d, b, 0].forEach((v, i) => m.w8(u32(S + i), v));
    caller(R, S, regs(R, {})).X(u32(t + 0x64), 4, m.u32(S), man);
  });
  // 0056b910 and 0056b980 (thiscall on a story of a player and his club; the
  // stream; ret 4): written, and read back
  def(0x0056b910, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    save(R, E, 'esi', 'edi');
    t = u32(t); s = u32(s);
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x0072c4d0, DB, m.u32(u32(t + 0x24)), s, 0) === 0 || c.a(0x007388a0, DB, m.u32(u32(t + 0x28)), s, 0, 0) === 0
      || c.a(0x0042f090, u32(t + 0x30), s) === 0) no(0x0056b92d);
    c.A(0x00974410, s, m.u16(u32(t + 0x4c)));
    return c.a(0x00974400, s, m.u8(u32(t + 0x50))) !== 0 ? 1 : 0;
  });
  def(0x0056b980, 1, 'u8', (R, t, s) => {
    const E = R.sp, DB = 0x00d54ec8;
    save(R, E, 'esi', 'edi');
    t = u32(t); s = u32(s);
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x00741360, DB, u32(t + 0x24), s) === 0 || c.a(0x0073bf10, DB, u32(t + 0x28), s) === 0
      || c.a(0x0042f0b0, u32(t + 0x30), s) === 0) no(0x0056b99b);
    c.A(0x009741b0, s, u32(t + 0x4c));
    c.r.esi = u32(t + 0x50);
    return c.a(0x009741a0, s, u32(t + 0x50)) !== 0 ? 1 : 0;
  });
  // 0076a410 (thiscall on a player; ret 0xc): his list, if he has one, gone
  // through by 0079ad80
  def(0x0076a410, 3, 'none', (R, t, a, b, d) => {
    const m = R.m, x = m.u32(u32(u32(t) + m.u32(u32(m.u32(u32(t + 4)) + 8)) + 0x84));
    if (x !== 0) caller(R, u32(R.sp + 0x10), regs(R, {})).A(0x0079ad80, x, a, b, d);
  });
  // 0079ad80 (thiscall on that list; who, a mark, which; ret 0xc): the
  // entries with the mark taken out, from the last
  def(0x0079ad80, 3, 'none', (R, t, who, mark, which) => {
    const m = R.m, E = R.sp, K = u32(E - 4);
    t = u32(t);
    m.w32(K, t);
    save(R, K, 'edi');
    const last = m.u8(u32(t + 8)) - 1;
    m.w8(K, last);
    if (i8(last) < 0) return;
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi');
    const r = regs(R, { edi: t, ebx: u32(who) }), c = caller(R, u32(E - 0x14), r);
    do {
      const k = r.ebp = m.u32(K), e = r.esi = c.X(t, 0x1c, k);
      if (c.a(0x00787ae0, e) !== 0 && m.u8(u32(e + 2)) === (mark & 0xff)) {
        if (u32(who) === 0 || m.u32(u32(e + 4)) === u32(who)) {
          if ((which & 0xff) !== 0xff) m.w8(e, 0x1b);                         // untested
          else { h('adc8'); c.X(t, 0x10, k, 1, 1); }
        }
      }
      m.w8(K, m.u8(K) - 1);
    } while (m.i8(K) >= 0);
  });
  // 007fd6b0 (thiscall on the season's change): what every player and every
  // club had for that mark given up
  def(0x007fd6b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, PEOPLE = 0x00d54efc, CLUBS = 0x00d54edc;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0xc), r);
    for (const [L, one, low] of [[PEOPLE, true, 0x007fd6da], [CLUBS, false, 0x007fd73a]]) {
      const n = r.edi = m.u32(u32(m.u32(m.u32(L)) + 8));
      r.esi = 0;
      for (let i = 0; i < i32(n); r.esi = ++i) {
        const all = m.u32(L);
        if (i < m.i32(u32(all + 0x14))) no(low);
        const l = m.u32(all), x = i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : 0;
        if (one) {
          const p = c.A(0x00722050, x);
          if (p !== 0) c.A(0x0076a410, p, 0, m.u8(u32(t + 3)), NONE);
        } else c.A(0x00757290, x, m.u8(u32(t + 3)));
      }
    }
  });
  // 00559810 (thiscall on the news of a match called off; a flag, the match,
  // four more; ret 0x18): filled in
  def(0x00559810, 6, 'none', (R, t, k, fx, a, b, d, e) => {
    const m = R.m;
    t = u32(t); fx = u32(fx);
    m.w8(u32(t + 0x38), k);
    for (const [o, v] of [[0x30, a], [0x20, b], [0x24, d], [0x34, e]]) m.w32(u32(t + o), v);
    if (fx === 0) h('984c');                                                // no match: no clubs
    m.w32(u32(t + 0x28), fx === 0 ? 0 : m.u32(u32(fx + 0x10)));
    m.w32(u32(t + 0x2c), fx === 0 ? 0 : m.u32(u32(fx + 0x18)));
  });
  // 0055a200 (thiscall on that news; the stream; ret 4): written
  def(0x0055a200, 1, 'u8', (R, t, s) => {
    const E = R.sp, DB = 0x00d54ec8, m = R.m;
    save(R, E, 'esi', 'edi');
    t = u32(t); s = u32(s);
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s })), D = o => m.u32(u32(t + o));
    for (const o of [0x20, 0x24, 0x28, 0x2c]) if (c.a(0x007388a0, DB, D(o), s, 0, 0) === 0) no(0x0055a21f);
    if (c.a(0x00548270, DB, D(0x30), s) === 0 || c.a(0x00738360, DB, D(0x34), s) === 0) no(0x0055a21f);
    return c.a(0x00974400, s, m.u8(u32(t + 0x38))) !== 0 ? 1 : 0;
  });
  // 007f18a0 (thiscall on a competition; a match, the one in its way, three
  // more, whether it is news; ret 0x18): both clubs told that it is called off
  def(0x007f18a0, 6, 'none', (R, t, fx, other, a3, _a4, a5, tell) => {
    const m = R.m, E = R.sp, S = u32(E - 0x58), M = u32(S + 0x10);
    fx = u32(fx); a3 = u32(a3);
    const done = seh(R, E, 0x00a7cbc8);
    try {
      save(R, u32(E - 0x48), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.ebx = news;
      c.A(0x0074b770, M);
      m.w32(M, 0x00bf98ac); m.w32(u32(M + 4), 0x00bf98a0);
      m.w32(u32(E - 4), 0);
      r.ebp = c.A(0x00428120, null);
      r.esi = a3; r.edi = fx;
      const side = o => m.u32(u32(fx + o));
      if ((tell & 0xff) !== 0) {
        if (a3 !== 0) no(0x007f1914);
        c.A(0x00559810, M, lo(side(0x10), u32(a5) !== 0 ? 1 : 0), other, a5, side(0x10), side(0x18), 0);
        c.A(0x0064fd50, news, M, side(0x10), 0);
        c.A(0x0064fd50, news, M, side(0x18), 0);
      }
      if (i16(c.A(0x007b1d30, fx)) > -1 && a3 !== 0) no(0x007f1973);
    } finally { done(); }
  });
  // 0064a5d0 (vf of a kind of news): its number
  def(0x0064a5d0, 0, 'u16', R => lo16(eaxIn(R), 0x1b3));

  // ---- the match of the week and its files ---------------------------------------

  // 00401300, 00401320, 00401340 (an award): is it one of a nation's (its
  // +0x34 without +0x38), of a competition's, of its two kinds 3 and 0x17
  def(0x00401300, 0, 'u32', (R, t) => {
    if (R.m.u32(u32(t + 0x38)) !== 0) return no8(R.m.u32(u32(t + 0x38)));
    return R.m.u32(u32(t + 0x34)) !== 0 ? 1 : 0;
  });
  def(0x00401320, 0, 'u32', (R, t) => { const v = R.m.u32(u32(t + 0x38)); if (v !== 0) return no8(v); const a = R.m.u32(u32(t + 0x34)) || R.m.u32(u32(t + 0x30)); return a !== 0 ? no8(a) : 1; });
  def(0x00401340, 0, 'u32', (R, t) => { const k = R.m.u8(u32(t + 0x4a)); if (k === 3 || k === 0x17) return lo(eaxIn(R), 1); return no8(eaxIn(R)); });
  // 00409380 (an award's vf 0x10; a match, a fixture; ret 8): the match in
  // its list (004052a0, entered in its place)
  def(0x00409380, 2, 'u8', (R, t, mt) => {
    const a = R.m.u32(u32(t + 4));
    R.m.w32(u32(R.sp + 8), a);
    return caller(R, u32(R.sp + 0xc), regs(R)).A(0x004052a0, u32(t + 0x480), mt, a);
  });
  // 0074be60 (an award; a person; ret 4): does the person's club suit it;
  // 0074c060: does his kind
  def(0x0074be60, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp, k = m.i8(u32(t + 0x4c)) - 1;
    t = u32(t); who = u32(who);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
    if (k !== 5 && k >= 0 && k <= 7) {
      const land = u32(m.u32(u32(t + 0x34))), of = () => c.A(0x0074d2f0, c.X(who, 0x90));
      const from = () => c.a(0x00723440, who, land, 1, 1), born = () => c.X(who, 0x60);
      const out = v => lo(r.eax, v), here = () => c.X(who, 0x90) !== 0 && of() === land;
      if (k !== 1) h('be60:' + k);                                           // untested
      if (k === 4) {
        if (land !== 0) return out(from() !== 0 ? 0 : 1);
        if (m.u32(u32(t + 0x30)) === 0) return out(1);
        r.edi = who;
        return out(born() !== 0 && m.u32(u32(born() + 0x88)) === m.u32(u32(t + 0x30)) ? 1 : 0);
      }
      r.edi = who;
      if (k === 0) return out(here() ? 0 : from() !== 0 ? 0 : 1);
      if (k === 2 && from() === 0) return r.eax;
      if (k === 3 && from() !== 0) return out(0);
      if (k === 7) return out(c.X(who, 0x90) !== 0 && of() !== 0 && m.u32(u32(of() + 0x88)) === m.u32(u32(t + 0x30)) ? 1 : 0);
      if (!here()) return out(0);
      if (k === 6 && !(born() !== 0 && m.u32(u32(born() + 0x88)) !== 0 && c.X(m.u32(u32(born() + 0x88)), 8) === 1)) return out(0);
      return out(1);
    }
    return lo(k, 1);
  });
  def(0x0074c060, 1, 'u32', (R, t, who) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: u32(t) }), c = caller(R, u32(E - 8), r), p = r.esi = c.A(0x007220f0, who);
    if (p === 0) return 0;                                                   // untested
    const k = R.m.i8(u32(t + 0x4d));
    if (k >= 1 && k <= 4) {                                                  // untested
      const at = a => c.A(0x0071e9b0, c.under([a], () => c.X(p, 0x80)), a);
      h('c060:' + k);
      if (k !== 4) return at(imm([0, 0x0074c08b, 0x0074c0a5, 0x0074c0bb][k]));
      return (at(0xa) & 0xff) !== 0 || (at(9) & 0xff) !== 0 ? 1 : 0;
    }
    return lo(k, 1);
  });
  // 0074c6d0 (an award; a person, -; ret 8): may he have it
  def(0x0074c6d0, 2, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, u32(E - 8), 'ebx', 'esi');
    const r = regs(R, { ebx: who, esi: t }), c = caller(R, u32(E - 0x10), r);
    if (who === 0 || c.x(who, 0x144) !== 0) return lo(r.eax, 0);             // untested
    saveReg(R, u32(E - 0x14), 'ebp');
    c.esp = u32(E - 0x14);
    const club = r.ebp = c.X(who, 0x90);
    if (club === 0) { m.w32(u32(E + 4), 0); m.w32(u32(E - 8), 0); return 0; }     // untested
    const land = c.A(0x0074d2f0, club);
    m.w32(u32(E + 4), land);
    if (land === 0) { m.w32(u32(E - 8), 0); return 0; }                      // untested
    const x = m.u32(u32(land + 0x88));
    m.w32(u32(E - 8), x);
    if (x === 0) return lo(r.eax, 0);
    if (c.a(0x0074be60, t, who) === 0) return lo(r.eax, 0);
    if (c.a(0x0074c060, t, who) === 0) return lo(r.eax, 0);
    saveReg(R, u32(E - 0x18), 'edi');
    c.esp = u32(E - 0x18);
    const T = o => m.u32(u32(t + o)), out = () => lo(r.eax, 0), yes = () => lo(r.eax, 1);
    const kind = m.u8(u32(t + 0x4a)), old = u32(E + 8), flags = m.u32(old), grade = () => m.i16(u32(club + 0x48));
    if (c.a(0x00401340, t) !== 0) {                                          // untested
      const p = r.edi = c.A(0x007220b0, who);
      if (p === 0) return out();
      if (c.a(0x0074b9b0, t) !== 0) {
        const nat = T(0x34) || (T(0x38) !== 0 ? m.u32(u32(T(0x38) + 0x4c)) : 0);
        if (nat !== 0 && c.a(0x00723440, who, nat, 1, 1) !== 0) return out();
      }
      const w = u32(m.u32(u32(m.u32(u32(p + 4)) + 4)) + p + 4);
      if (c.a(0x007225c0, null, c.X(w, 0x9c)) === 0) return out();
      if (flags & 1) return yes();
      if (T(0x38) !== 0) return (r.eax = T(0x38), m.u32(u32(club + 0x30)) === T(0x38)) ? yes() : out();
      if (c.a(0x00401300, t) !== 0) {
        r.eax = land;
        if (land !== T(0x34)) return out();
        const v = m.i16(u32(land + 0xbc));
        m.w32(old, v);
        r.eax = u32(ftolAt(R, c.esp, 0x0074c81d, v * f64(m, 0x00beda10)));
        return grade() >= i16(r.eax) ? yes() : out();
      }
      if (c.a(0x0074be30, t) === 0) return yes();
      return x === T(0x30) && grade() >= 0x3e8 ? yes() : out();
    }
    if (kind === 1) return lo(r.eax, 1);
    if (!(kind >= 6 && kind <= 0xc)) {
      r.eax = lo(r.eax, kind);
      if (c.a(0x0074b9b0, t) === 0) return yes();
    }
    const p = r.edi = c.A(0x007220f0, who);                                  // untested from here
    if (p === 0) return out();
    r.ebx = flags;
    const body = () => u32(m.u32(u32(m.u32(u32(p + 4)) + 4)) + p + 4);
    if (flags === 0) {
      if (c.a(0x0074b9b0, t) !== 0) {
        if (T(0x34) !== 0 && c.a(0x00723440, body(), T(0x34), 0, 1) === 0) return out();
      } else if (T(0x38) !== 0) {
        if (c.x(T(0x38), 0x30) !== 0) {
          r.eax = T(0x38);
          if (m.u32(u32(club + 0x30)) !== T(0x38) && m.u32(u32(club + 0x88)) !== T(0x38)) return out();
        }
      } else if (c.a(0x00401300, t) !== 0) {
        const comp = m.u32(u32(club + 0x30));
        if (comp === 0) return out();
        r.eax = land;
        if (land !== T(0x34) || c.x(comp, 0x60) !== 0) return out();
      } else if (c.a(0x0074be30, t) !== 0) {
        r.eax = x;
        if (x !== T(0x30) || grade() < 0x3e8) return out();
      }
    }
    if (!(flags & 1) && flags !== 0) return yes();
    let w = c.A(0x00722050, body());
    if (w !== 0) w = c.X(w, 0x80);
    r.eax = lo(w, kind);
    if (!(kind >= 7 && kind <= 0xc) || w === 0) return yes();
    // the positions the person has played in (0071edd0, 0071e9d0: bits), or
    // a rating of at least 0xf there (00411dd0 .. 00411eb0)
    const bits = f => m.u16(u32(c.A(f, w, u32(E - 8)) + 4)), good = f => c.a(f, p) !== 0;
    if (kind === 7) return bits(0x0071edd0) & 1 || good(0x00411dd0) ? yes() : out();
    if (kind === 0xa) return bits(0x0071e9d0) & 4 || good(0x00411df0) ? yes() : out();
    if (kind === 8) return bits(0x0071e9d0) & 4 || good(0x0052f080) ? yes() : out();
    if (kind === 9) {
      if (bits(0x0071e9d0) & 0x884 || good(0x00411df0)) return yes();
      return good(0x00411eb0) && good(0x00411e90) ? yes() : out();
    }
    if (kind === 0xb) return bits(0x0071e9d0) & 0x10 || good(0x00411e30) ? yes() : out();
    return bits(0x0071e9d0) & 0x40 || good(0x00411e70) ? yes() : out();
  });
  // 00411e90, 00411eb0 (a player): is the rating vf 0xa4 / 0xa8 at least 0xf
  // (untested)
  for (const [addr, slot] of [[0x00411e90, 0xa4], [0x00411eb0, 0xa8]]) {
    def(addr, 0, 'u32', (R, t) => { const v = V(R, u32(R.sp - 4), R.regs || {}, u32(t), slot); return i8(v) >= 0xf ? 1 : 0; });
  }
  // 0074b9b0 (an award): is it of the kinds 0xd and 0x17
  def(0x0074b9b0, 0, 'u32', (R, t) => { const k = R.m.u8(u32(t + 0x4a)); return lo(eaxIn(R), k === 0xd || k === 0x17 ? 1 : 0); });

  // 007caa10 (a holder of a person's number): his figure of kind 6
  def(0x007caa10, 0, 'u32', (R, t) => {
    const m = R.m, id = m.u32(u32(t + 4)), c = caller(R, R.sp, regs(R, {}));
    if (id === NONE) no(0x007caa59);
    const L = m.u32(PEOPLE);
    if (i32(id) < m.i32(u32(L + 0x14))) no(0x007caa23);
    const l = m.u32(L);
    if (i32(id) >= m.i32(u32(l + 8))) no(0x007caa3e);
    const p = c.X(l, 0x24, id);
    if (p === 0) no(0x007caa59);
    const q = c.A(0x00722050, p);
    if (q === 0) no(0x007caa59);
    return c.A(0x007680c0, q, 6);
  });
  // 007b7030 (a competition): is today past the middle of its season
  def(0x007b7030, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34);
    t = u32(t);
    const done = seh(R, E, 0x00a79c60);
    try {
      save(R, u32(E - 0x2c), 'esi', 'edi');
      const r = regs(R, { edi: DATE_VT, esi: t }), c = caller(R, S, r);
      const none = o => { m.w32(u32(S + o), DATE_VT); m.w16(u32(S + o + 6), 0x76c); m.w16(u32(S + o + 4), 0); };
      none(8);
      m.w32(u32(E - 4), 0);
      c.X(t, 0xe8, u32(S + 8), NONE);
      none(0x10);
      m.w8(u32(E - 4), 1);
      c.X(t, 0xec, u32(S + 0x10), NONE);
      const n = i32(c.A(DAYS, u32(S + 0x10), u32(S + 8)));
      for (const o of [0x18, 0x20]) { m.w32(u32(S + o), DATE_VT); m.w16(u32(S + o + 4), m.u16(u32(S + 0xc))); m.w16(u32(S + o + 6), m.u16(u32(S + 0xe))); }
      m.w8(u32(E - 4), 3);
      const at0 = c.A(0x009761a0, u32(S + 0x18), u32(div(n, 2)));
      const y = m.u16(u32(at0 + 6));
      r.esi = lo16(r.esi, m.u16(DATE + 4));
      m.w16(u32(S + 0x1e), y);
      const mid = m.u16(u32(at0 + 4)), past = m.u16(YEAR) - y || m.i16(DATE + 4) - i16(mid);
      return lo(lo16(at0, mid), past > 0 ? 1 : 0);
    } finally { done(); }
  });
  // 006aff90 (thiscall on the records; a match, does the club's own table
  // count; ret 8): the highest and the lowest of a team's runs in it
  def(0x006aff90, 2, 'u32', (R, t, mt, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), at0 = o => u32(S + o);
    t = u32(t); mt = u32(mt);
    save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: mt }), c = caller(R, u32(E - 0x2c), r);
    m.w32(at0(0x14), t);
    const cup = c.X(mt, 0x10);
    m.w32(at0(0x1c), cup);
    const id = m.u32(u32(c.X(mt, 0x10) + 8));
    r.ebx = 0;
    m.w32(at0(0x10), id);
    m.w32(at0(0x20), 0);
    if (i8(c.X(mt, 0x80)) <= 0) return lo(r.eax, 1);                        // untested
    saveReg(R, S, 'edi');
    c.esp = S;
    const place = p => c.A(0x004064a0, CLUBS, p);
    let i = 0;
    do {
      r.ebp = t; r.ebx = i;
      if (m.u8(u32(c.X(mt, 0x8c, i) + 0x14)) === 0) continue;
      const e = c.A(0x007e16e0, c.X(mt, 0x8c, i));
      m.w32(at0(0x18), e);
      if (m.u32(u32(e + 0x20)) !== 0) continue;
      const team = m.u32(u32(e + 0x1c));
      if (team === 0) continue;
      r.edi = team;
      const rec = r.ebx = c.A(0x006aae80, t, team, 1);
      const own = r.ebp = c.A(0x006aaed0, t, team, 1);
      m.w32(at0(0x28), m.u32(u32(team + 0x54)));
      m.w16(at0(0x24), m.u16(u32(c.X(c.X(mt, 0x34), 0x100) + 0x3c)));
      const n = m.u8(u32(c.X(mt, 0x8c, i) + 4));
      m.w8(u32(E + 4), n);
      const same = o => m.u32(u32(rec + o));
      const put = o => { m.w8(u32(rec + o), n); m.w32(u32(rec + o + 4), id); m.w16(u32(rec + o + 8), 0); };
      // the club's own table too: with its year, and news of it for a
      // person's club (or one like it) with five seasons in it
      const its = o => m.u32(u32(own + o));
      const mine = (o, which) => {
        const year = m.u16(at0(0x24));
        m.w8(u32(own + o), n); m.w32(u32(own + o + 4), id); m.w16(u32(own + o + 8), year);
        if (c.a(0x0074ecf0, e, 0) === 0 && m.u8(u32(e + 0x24)) !== 1) return;
        if (m.i16(u32(m.u32(at0(0x28)) + 0x68)) < 5) { h('b0150:' + which); return; }
        const who = m.u32(u32(e + 8));
        if (c.a(0x006aa090, t, who, which) === 0) { h('b0169:' + which); c.A(0x006a98d0, t, who, which); }
      };
      if (c.a(0x006aa440, t, 1, team, 1) !== 0) {
        let set = same(4) === NONE;
        if (!set) {
          m.w16(at0(0x2c), m.u16(u32(cup + 0x60)));
          const x = place(same(4));
          set = m.i16(at0(0x2c)) > m.i16(u32(x + 0x60)) || (id === same(4) && i8(n) < m.i8(rec));
        }
        if (set) { h('b00bb'); put(0); }
        if ((flag & 0xff) !== 0) {
          h('b00da');
          let set = its(4) === NONE;
          if (!set) {
            m.w16(at0(0x2c), m.u16(u32(cup + 0x60)));
            const x = place(its(4));
            set = m.i16(at0(0x2c)) > m.i16(u32(x + 0x60)) || (id === its(4) && i8(n) < m.i8(own));
          }
          if (set) { h('b0117'); mine(0, 1); }
        }
      }
      if (c.a(0x006aa440, t, 2, team, 1) !== 0) {
        let set = same(0x10) === NONE;
        if (!set) {
          const k = m.u16(u32(cup + 0x60));
          r.edi = lo16(r.edi, k);
          const x = place(same(0x10));
          set = i16(k) < m.i16(u32(x + 0x60)) || (id === same(0x10) && i8(n) > m.i8(u32(rec + 0xc)));
        }
        if (set) { h('b01c5'); put(0xc); }
        if ((flag & 0xff) !== 0) {
          h('b01e5');
          let set = its(0x10) === NONE;
          if (!set) {
            const k = m.u16(u32(cup + 0x60));
            r.edi = lo16(r.edi, k);
            const x = place(its(0x10));
            set = i16(k) < m.i16(u32(x + 0x60)) || (id === its(0x10) && i8(n) > m.i8(u32(own + 0xc)));
          }
          if (set) { h('b0218'); r.edi = e; mine(0xc, 2); }
        }
      }
    } while ((m.w32(at0(0x20), ++i), r.ebx = i, i < i8(c.X(mt, 0x80))));
    return lo(r.eax, 1);
  });

  // 005d4bf0 (the address of an entry; ret 4): it let go
  def(0x005d4bf0, 1, 'u32', (R, _t, at0) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at0));
    save(R, E, 'esi', 'edi');
    if (x === 0) return eaxIn(R);                                           // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at0) }));
    c.A(0x0041c5b0, x);
    c.A(DELETE, null, x);
    m.w32(u32(at0), 0);
    return c.r.eax;
  });
  // 007dd8d0: the matches' own part, if there is a game
  def(0x007dd8d0, 0, 'u32', (R, t) => {
    const E = R.sp, x = caller(R, E, regs(R, {})).A(0x007ce490, t);
    if (x === 0) no(0x007dd8e0);
    return caller(R, u32(E + 4), regs(R, {})).A(0x007ce5e0, x);
  });

  // 009784b0 (a short text; the address of a wide one's data; ret 4): it
  // narrowed, its length in front
  def(0x009784b0, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    m.w32(t, 0); m.w32(u32(t + 0x808), 0); m.w8(u32(t + 4), 0); m.w32(u32(t + 0x80c), 0x801);
    const d = m.u32(u32(src)), n = m.u16(u32(d + 4)), text = m.u32(u32(d + 8));
    saveReg(R, u32(E - 0xc), 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: n, esi: t, edi: text }));
    const p = c.A(0x009776f0, t, n);
    if (n > 0xff) no(0x009784eb);
    m.w8(p, n);
    c.A(0x009777c0, null, u32(p + 1), text, n);
    m.w32(t, n);
    return t;
  });
  // 00980b40 (a folder; a name, a type; ret 8): is there such a file
  def(0x00980b40, 2, 'u32', (R, t, name, type) => {
    const m = R.m, E = R.sp, S = u32(E - 0x974), P = u32(S + 4), Q = u32(S + 0x10), state = u32(E - 4);
    const done = seh(R, E, 0x00a8a711);
    try {
      saveReg(R, S, 'esi');
      const path = m.u32(u32(t + 4)), r = regs(R, { esi: path }), c = caller(R, S, r);
      if (path === 0) no(0x00980c3b);
      c.A(0x0097cdd0, P, path);
      m.w32(state, 0);
      c.A(0x0097bb50, P, 0x5c);
      for (const [x, k] of [[name, 1], [type, 2]]) {
        const s = c.A(0x0097ce90, Q, x);
        m.w8(state, k);
        c.A(0x0097bb70, P, s !== 0 ? u32(s + 4) : 0);
        m.w8(state, 0);
        c.A(0x0097acb0, Q);
      }
      if (m.u16(path) !== 0) {
        if (c.A(0x00986630, null, path, u32(S + 0x1c)) === NONE) no(0x00980c27);
        if ((m.u8(u32(S + 0x23)) & 0x40) === 0) no(0x00980c27);
      }
      c.A(0x009784b0, u32(S + 0x158), u32(P + 4));
      const far = m.u32(u32(S + 0x960)), sp = R.sp;
      R.sp = u32(S - 8);
      m.w32(u32(S - 4), u32(S + 0x40)); m.w32(u32(S - 8), u32((far !== 0 ? far : u32(S + 0x15c)) + 1));
      let f;
      try { f = u32(R.findfirst(m.u32(u32(S - 8)), u32(S + 0x40))); } finally { R.sp = sp; }
      r.esi = f;
      if (f !== NONE) { m.w32(u32(S - 4), f); R.findclose(f); }
      saveReg(R, u32(S - 4), 'ebx');
      r.ebx = lo(r.ebx, f !== NONE ? 1 : 0);
      if (far !== 0) no(0x00980cab);
      m.w32(state, NONE);
      c.esp = u32(S - 4);
      return lo(c.A(0x0097acb0, P), f !== NONE ? 1 : 0);
    } finally { done(); }
  });
  // 00981850 (a file's name; a text; ret 4) and 009817d0 (the name): it
  // without the signs a name may not have; none had one
  def(0x00981850, 1, 'u32', (R, t, text) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(t, 0x00add63c);
    caller(R, u32(E - 4), regs(R, { esi: t, eax: u32(text) })).A(0x00981600, t, m.u32(u32(m.u32(u32(text + 4)) + 8)));
    return t;
  });
  def(0x009817d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, X = u32(E - 0xc);
    t = u32(t);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 0x10), t);
    const r = regs(R, {}), c = caller(R, u32(E - 0x20), r);
    c.A(0x0097cd70, X, 0x00c46468);
    const d = r.ebp = m.u32(u32(X + 4)), n = m.u16(u32(d + 4)), p = m.u32(u32(d + 8));
    r.ebx = 0;
    for (let i = 0; i < 0x1a; r.ebx = ++i) {
      const ch = m.u16(u32(t + 2 * i + 4));
      r.esi = lo16(r.esi, ch);
      r.edi = u32(t + 2 * i + 4);
      if (ch === 0) break;
      for (let k = 0; k < n; k++) if (m.u16(u32(p + 2 * k)) === ch) no(0x0098182a);
    }
    c.A(0x0097acb0, X);
  });

  // a stream opened (009750a0) in the mode the original asks for
  function openAs(R, c, F, dir, name, mode, x, y) {
    const m = R.m, S = c.esp, V = u32(S - 0x1c), sp = R.sp;
    m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), dir);
    R.sp = u32(S - 0x28);
    try { return ((c.r.eax = u32(withRegs(R, c.r, () => R.call(0x009750a0, F, dir, name, V, mode, x, y)))) & 0xff) !== 0; } finally { R.sp = sp; }
  }
  // 005d20d0 (cdecl-like; a name to make, a club, a day by value, a place;
  // ret 0x14): the name of a kept match's file
  def(0x005d20d0, 5, 'u32', (R, _t, out, who, vt, day, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa0), T = u32(S + 0xc), N = u32(S + 0x1c), state = u32(E - 4);
    out = u32(out); who = u32(who);
    const done = seh(R, E, 0x00a61855);
    try {
      save(R, u32(E - 0x94), 'ebp', 'esi');
      m.w32(u32(S + 0x18), 0);
      m.w32(state, 1);
      if (i32(k) < 0) no(0x005d210b);
      if (day >>> 16 === 0x76c) no(0x005d2131);
      saveReg(R, S, 'edi');
      const r = regs(R, { ebp: u32(k), edi: who }), c = caller(R, S, r);
      if (who === 0) no(0x005d2167);
      c.A(0x0097cd70, T, 0x00ab6849);
      m.w32(T, 0x00ab53f8);
      m.w8(state, 2);
      c.A(0x00981770, N, 0x00ab6849);
      m.w8(state, 3);
      const days = r.esi = c.A(0x00975c20, u32(E + 0xc));
      c.A(0x0097cef0, T, 0x00bece68);
      c.A(0x00979560, T, 1, m.u32(u32(who + 8)), 0x00eeefe4);
      c.A(0x00979560, T, 2, days, 0x00eeefe4);
      c.A(0x00979560, T, 3, k, 0x00eeefe4);
      const s = c.A(0x00981850, u32(S + 0x58), T);
      m.w8(state, 4);
      c.A(0x00981660, N, s);
      m.w8(state, 3);
      c.A(0x009817d0, N);
      for (let i = 0; i < 0xd; i++) m.w32(u32(out + 4 + 4 * i), m.u32(u32(N + 4 + 4 * i)));
      m.w16(u32(out + 0x38), m.u16(u32(N + 0x38)));
      r.ebp = out; r.edi = u32(out + 0x3a); r.esi = u32(N + 0x3a);
      m.w32(out, 0x00add63c);
      m.w32(u32(S + 0x18), 1);
      m.w32(N, 0x00ab534c);
      m.w8(state, 1);
      c.A(0x00401290, T);
      return out;
    } finally { done(); }
  });
  // the day by value and what goes with it for 005d20d0
  function nameOf(R, c, S, keep, out, who, day, k) {
    const m = R.m, V = u32(S - 0xc);
    m.w32(keep, V);
    m.w32(V, DATE_VT);
    m.w32(u32(V + 4), day);
    c.A(0x005d20d0, c.t, out, who, DATE_VT, day, k);
  }
  // 005d30f0 (a club, a day by value, a place; ret 0x10): a kept match's
  // file removed
  def(0x005d30f0, 4, 'none', (R, t, who, _vt, day, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4ac), DIR = u32(S + 0x18), NAME = u32(S + 0x28), F = u32(S + 0x64), TY = u32(S + 8), state = u32(E - 4);
    who = u32(who); day = u32(day);
    const done = seh(R, E, 0x00a618bf);
    try {
      save(R, u32(E - 0x4a4), 'esi', 'edi');
      m.w32(state, 0);
      if (i32(k) < 0 || who === 0) return;                                  // untested
      if (day >>> 16 === 0x76c && (day & 0xffff) === 0) return;             // untested
      const r = regs(R, { edi: who, esi: day >>> 16 }), c = caller(R, S, r);
      nameOf(R, c, S, u32(S + 0x24), NAME, who, day, k);
      m.w8(state, 1);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(state, 2);
      c.A(0x00401110, F);
      r.esi = 0x00ab60ac;
      const type = () => { m.w32(TY, 0x00ab60ac); c.A(0x00401090, TY, 0x00adb99c); };
      type();
      m.w8(state, 4);
      if (c.a(0x00980b40, DIR, NAME, TY) !== 0) {
        type();
        m.w8(state, 5);
        c.A(0x00980720, DIR, NAME, TY);
      }
      m.w8(state, 2);
      c.A(0x00401170, F);
      m.w8(state, 1);
      c.A(0x0097f700, DIR);
    } finally { done(); }
  });
  // 007de030 (thiscall on the matches' part; a number, a fixture; ret 8): the
  // played match read back from its file
  def(0x007de030, 2, 'u32', (R, t, id, fx) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0), NAME = u32(S + 0x1c), DIR = u32(S + 0xc), F = u32(S + 0x58), V = u32(S - 0x1c), state = u32(E - 4);
    fx = u32(fx);
    const done = seh(R, E, 0x00a7bada);
    try {
      save(R, u32(E - 0x494), 'ebx', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      c.A(0x00981770, NAME, 0x00ab6849);
      r.ebx = 0;
      m.w32(state, 0);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(state, 1);
      c.A(0x00401110, F);
      m.w8(state, 2);
      c.A(0x007dd830, null, id, NAME);
      m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0); m.w32(u32(S - 0xc), 3);
      m.w32(u32(S + 0x18), V);
      m.w32(V, 0x00ab60ac);
      c.esp = V;
      c.A(0x00401090, V, 0x00adda88);
      c.esp = S;
      // nothing to give back: the file, the names let go
      const none = () => { m.w8(state, 0); c.A(0x0097f700, DIR); return 0; };
      const shut = () => { m.w8(state, 1); c.A(0x00401170, F); return none(); };
      if (!openAs(R, c, F, DIR, NAME, 3, 0, 0) || m.u16(u32(S + 0x482)) < 0x6e) {
        h('e1ea');
        m.w32(F, 0x00ab5384);
        m.w8(state, 3);
        c.A(0x00975390, F);
        m.w32(F, 0x00ab535c);
        return none();
      }
      let x = c.A(NEW, null, 0xa0f90);
      m.fill(x, 0xa0f90, 0);
      r.edi = u32(x + 0xa0f90);
      m.w32(u32(S + 0x18), x);
      m.w8(state, 4);
      if (x !== 0) x = c.A(0x008e9170, x, 0);
      r.esi = x;
      m.w8(state, 2);
      if (x === 0) return shut();                                           // untested
      if (c.x(x, 8, F) === 0 || m.u16(u32(x + 6)) === 0x6d) { h('e1cf'); c.X(x, 0, 1); return shut(); }   // untested
      const club = o => m.u32(u32(m.u32(u32(m.u32(u32(x + o)) + 0x4a8)) + 8)), of = o => m.u32(u32(m.u32(u32(fx + o)) + 8));
      if (of(0x14) !== club(0x88) || of(0x1c) !== club(0x8c)) { h('e1b4'); c.X(x, 0, 1); return shut(); }   // untested
      m.w8(state, 1);
      c.A(0x00401170, F);
      m.w8(state, 0);
      c.A(0x0097f700, DIR);
      return x;
    } finally { done(); }
  });
  // 005d3250 (thiscall on the awards; a club, a day by value, a fixture's
  // match, the fixture, a place; ret 0x18): the match kept in a file
  def(0x005d3250, 6, 'none', (R, t, who, _vt, day, mt, fx, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4a8), DIR = u32(S + 0x18), NAME = u32(S + 0x24), F = u32(S + 0x60), V = u32(S - 0x1c), state = u32(E - 4);
    t = u32(t); who = u32(who); day = u32(day); mt = u32(mt); fx = u32(fx);
    const done = seh(R, E, 0x00a618f9);
    try {
      save(R, u32(E - 0x498), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(S + 0x10), t);
      m.w32(state, 0);
      if (who === 0) return;                                                // untested
      if (day >>> 16 === 0x76c && (day & 0xffff) === 0) return;             // untested
      if (mt === 0 || fx === 0 || i32(k) < 0) return;                       // untested
      const r = regs(R, { ebx: who, esi: fx, ebp: u32(k) }), c = caller(R, S, r);
      const part = r.edi = c.A(0x007dd8d0, t);
      if (c.x(fx, 0) === 0) return;
      const x = c.A(0x007de030, part, m.u32(u32(fx + 0x64)), mt);
      r.esi = x;
      if (x === 0) return;                                                  // untested
      if (![0x88, 0x8c].some(o => m.u32(u32(m.u32(u32(x + o)) + 0x4a8)) === who)) { h('d3327'); c.X(x, 0, 1); return; }   // untested
      c.t = t;
      nameOf(R, c, S, u32(S + 0x14), NAME, who, day, k);
      r.ebx = 1;
      m.w8(state, 1);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(state, 2);
      c.A(0x00401110, F);
      m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0xe0); m.w32(u32(S - 0xc), 4);
      m.w32(u32(S + 0x14), V);
      m.w8(state, 3);
      c.esp = V;
      c.A(0x004025b0, V, 0x00adb99c);
      c.esp = S;
      if (!openAs(R, c, F, DIR, NAME, 4, 0xe0, 0)) no(0x005d3409);
      c.X(mt, 4, F);
      c.X(x, 4, F);
      c.X(x, 0, 1);
      c.A(0x00975390, F);
      m.w8(state, 2);
      c.A(0x00401170, F);
      m.w8(state, 1);
      c.A(0x0097f700, DIR);
    } finally { done(); }
  });
  // 004054c0 (thiscall on an award's list of matches; the match, what goes
  // with it; ret 8): each performance as good as the third best put in, the
  // list sorted, the ones after the third let go with their files
  def(0x004054c0, 2, 'u32', (R, t, mt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), L = u32(t + 0x20);
    t = u32(t); mt = u32(mt);
    save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: mt, esi: 0, edi: u32((R.regs || {}).edi) }), c = caller(R, S, r);
    m.w32(u32(S + 0x18), t);
    if (mt === 0) no(0x004054d5);
    const num = m.u8(u32(mt + 0x59c));
    m.w8(u32(S + 0x12), num);
    m.w8(u32(S + 0x13), 0);
    const w = m.i16(u32(t + 0x28));
    m.w32(u32(S + 0x14), w > 0 ? m.u32(u32(c.X(L, 0x24, (w - 1) & 0xffff) + 0x14)) : 0);
    const part = c.A(PART, null, m.u8(0x00d0d325));
    m.w32(u32(S + 0x1c), part);
    const fx = u32(mt + 4);
    r.ebp = fx;
    m.w8(u32(E + 4), 0);
    if (i8(num) <= 0) return lo(part, 1);
    const day = e => m.u32(u32(e + 0x20));
    let k = 0, q = u32(mt + 0xfc);
    for (; i8(k) < i8(num); m.w8(u32(E + 4), ++k), q = u32(q + 0x18)) {
      r.edi = q;
      if (i8(k) < 0 || i8(k) >= m.i8(u32(mt + 0x59c)) || m.u8(u32(q - 0xa)) !== 1 || m.i32(q) < m.i32(u32(S + 0x14))) continue;
      const e = c.A(NEW, null, 0x24);
      if (e === 0) no(0x004055bb);
      m.w32(u32(e + 0x1c), DATE_VT);
      for (const o of [8, 0x14, 0, 0xc, 0x10, 0x18]) m.w32(u32(e + o), 0);
      m.w8(u32(e + 4), 0);
      r.esi = e;
      const side = m.i8(u32(q - 0xc)), pl = u32((m.i8(u32(q - 0xb)) << 6) + side * 0x688 + mt + 0x668);
      m.w32(u32(e + 0x14), m.u32(q));
      m.w32(u32(e + 0x18), m.u32(u32(q + 4)));
      m.w32(e, m.u32(u32(q - 8)));
      m.w8(u32(e + 4), m.u8(u32(q - 4)));
      m.w32(u32(e + 8), c.A(0x008c3d00, pl));
      m.w32(u32(e + 0xc), m.u32(u32(fx + side * 8 + 0x10)));
      m.w32(u32(e + 0x10), m.u32(u32(fx + (side === 0 ? 8 : 0) + 0x10)));
      m.w16(u32(e + 0x22), m.u16(u32(fx + 0x2a)));
      m.w16(u32(e + 0x20), m.u16(u32(fx + 0x28)));
      m.w8(u32(S + 0x13), 1);
      c.X(L, 4, e);
      m.w32(u32(S + 0x20), u32(S - 0x14));
      c.A(0x005d3250, part, m.u32(u32(e + 0xc)), DATE_VT, day(e), mt, fx, m.u32(e));
      r.esi = 0;
    }
    r.edi = q;
    if (m.u8(u32(S + 0x13)) === 0) return lo(k, 1);
    r.ebp = t; r.edi = L;
    const arr = m.u32(u32(t + 0x24));
    if (arr !== 0 && m.i16(u32(L + 8)) >= 2) c.A(QSORT, null, arr, u32(m.i16(u32(L + 8))), 4, 0x00402340);
    if (m.i16(u32(L + 8)) > 3) {
      for (let i = 3; i16(i) < m.i16(u32(L + 8)); r.ebx = ++i) {
        r.ebx = i;
        const e = c.X(L, 0x24, i);
        if (e === 0) continue;                                              // untested
        m.w32(u32(E + 4), u32(S - 0xc));
        c.A(0x005d30f0, part, m.u32(u32(e + 0xc)), DATE_VT, day(e), m.u32(e));
      }
    }
    const n = m.u16(u32(L + 8));
    if (i16(n) > 3) c.X(L, 0x14, 3, n - 1, 1);
    return lo(r.eax, 1);
  });
  // ---- a match read back from its file (008e87c0) -----------------------------
  // The fields and their order as src/core/unpack.js has them; here on the
  // game's own stream, heap and people.
  const U8 = 0x009741a0, U16 = 0x009741b0, U32 = 0x00974210, U32B = 0x00974250, U64 = 0x00974330, COLOUR = 0x009ad9f0;
  const DBASE = 0x00d54ec8, PAGE = 0x00429550;
  // [reader, offset...] ... read into t one after the other; false when one fails
  const fields = (c, s, t, list) => {
    for (const [f, ...os] of list) for (const o of os) if (c.a(f, s, u32(t + o)) === 0) return false;
    return true;
  };

  // 008cd8c0: a MATCH_PERSON with the referee's vftable
  def(0x008cd8c0, 0, 'u32', (R, p) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: u32(p) })).A(0x008c55d0, p);
    R.m.w32(u32(p), 0x00c427d8);
    return u32(p);
  });
  // 004368c0 (vf +8 of a RANDOM_SEED; a stream; ret 4)
  def(0x004368c0, 1, 'u8', (R, t, s) => {
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: u32(t), edi: u32(s) }));
    return fields(c, s, u32(t), [[U32B, 4, 8]]) ? 1 : 0;
  });
  // 0095ce30 (vf +8 of a MATCH_RELATIONSHIP; a stream; ret 4)
  def(0x0095ce30, 1, 'u8', (R, t, s) => {
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: u32(t), edi: u32(s) }));
    return fields(c, s, u32(t), [[U8, 7, 6, 5, 4], [U32, 8], [U8, 0xc], [U32, 0x10]]) ? 1 : 0;
  });
  // 008c5d20 (vf +8 of a MATCH_PERSON; a stream; ret 4)
  def(0x008c5d20, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 8), r);
    if (c.a(0x00741360, DBASE, u32(t + 0x788), s) === 0 || !fields(c, s, t, [[U32, 0xc]])) return 0;
    if (c.x(u32(t + 0x78c), 8, s) === 0 || c.x(u32(t + 0x798), 8, s) === 0) return 0;
    if (!fields(c, s, t, [[U32, 0x35c, 0x354, 0x358, 0x360, 0x364, 0x36c, 0x370, 0x37c, 0x380, 0x374, 0x378, 0x384, 8]])) return 0;
    saveReg(R, u32(E - 0xc), 'ebp');
    r.ebp = u32(t + 0x388);
    c.esp = u32(E - 0xc);
    if (!fields(c, s, t, [[U8, 0x388]])) return 0;
    saveReg(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x10);
    for (let i = 0; i < m.i8(u32(t + 0x388)); i++) {
      r.ebx = lo(r.ebx, i);
      if (c.x(u32(t + 0x38c + 0x14 * i), 8, s) === 0) return 0;
    }
    return fields(c, s, t, [[U32, 0x368]]) && c.x(u32(t + 0x7a4), 8, s) !== 0 ? 1 : 0;
  });
  // 00965930 (vf +8 of the MATCH_STADIUM; a stream; ret 4)
  def(0x00965930, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    const k = c.A(0x00a40114, null, s, 0, 0x00d0b594, 0x00d0b5b0, 0);
    c.A(0x00548860, DBASE, u32(t + 4), k === 0 ? s : k, m.u32(0x00d54f20));
    return fields(c, s, t, [[U32, 8, 0xc, 0x10, 0x14, 0x18], [U8, 0x1c], [U32, 0x24, 0x28, 0x2c, 0x20, 0x30], [U8, 0x1d]]) ? 1 : 0;
  });
  // 00787fa0 (thiscall on a manager's attributes; a stream; ret 4)
  def(0x00787fa0, 1, 'u8', (R, t, s) => {
    save(R, R.sp, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(s), edi: u32(t), esi: 0 }), c = caller(R, u32(R.sp - 0xc), r);
    for (let i = 0; i < 0x1c; i++) { r.esi = i; c.A(U8, s, u32(t + 0xc + i)); }
    return 1;
  });
  // 009667d0 (vf +8 of a MATCH_MANAGER; a stream; ret 4)
  def(0x009667d0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), T = u32(S + 0xc);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a87dc8);
    try {
      save(R, u32(E - 0x18), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      c.A(0x0097ac30, T);
      r.esi = s; r.ebx = 0;
      m.w32(u32(E - 4), 0);
      const all = () => {
        if (c.x(u32(t + 0x8f0), 8, s) === 0 || c.x(u32(t + 0xcb8), 8, s) === 0) return false;
        if (!fields(c, s, t, [[U32, 0x878, 0xd2c, 0x808, 0x884]])) return false;
        if (c.a(0x00787fa0, u32(t + 0x7b0), s) === 0) return false;
        if (!fields(c, s, t, [[U32, 0x7e8, 0x7f8], [U16, 0x7d8, 0x7da, 0x7dc, 0x7de, 0x7e0]])) return false;
        saveReg(R, u32(S - 4), 'ebp');
        c.esp = u32(S - 4);
        if (!fields(c, s, t, [[U32, 0x7ec, 0x7f0, 0x7f4]])) return false;
        for (let k = 0; k < 23; k++) if (!fields(c, s, t, [[U16, 0x80c + 2 * k, 0x83a + 2 * k]])) return false;
        return fields(c, s, t, [[U16, 0x7e2], [U8, 0x875], [U16, 0x7e4, 0x7e6]]) && c.a(0x008c5d20, t, s) !== 0;
      };
      const ok = all();
      c.esp = S;
      m.w32(u32(E - 4), NONE);
      c.A(0x0097acb0, T);
      return ok ? 1 : 0;
    } finally { done(); }
  });
  // 0071d620 (thiscall on a player's attributes; a stream; ret 4)
  def(0x0071d620, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { ebx: u32(s), edi: u32(t) }), c = caller(R, u32(E - 8), r);
    if (c.a(U8, s, u32(t + 0x4d)) === 0) return 0;
    saveReg(R, u32(E - 0xc), 'esi');
    c.esp = u32(E - 0xc);
    for (let i = 0; i < 0x41; i++) { r.esi = i; if (c.a(U8, s, u32(t + 0xc + i)) === 0) return 0; }
    return 1;
  });
  // 008f5490 (vf +8 of a MATCH_PLAYER; a stream; ret 4)
  def(0x008f5490, 1, 'u8', (R, t, s) => {
    t = u32(t); s = u32(s);
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x0071d620, u32(t + 0x7b0), s) === 0) return 0;
    if (!fields(c, s, t, [[U8, 0x830], [U16, 0x800, 0x802, 0x804, 0x806, 0x808, 0x80a, 0x80c, 0x810], [U8, 0x818],
      [U32, 0x824, 0x828, 0x82c, 0x820, 0x81c], [U16, 0x882, 0x884], [U8, 0x832, 0x833], [U32, 0xbfc, 0x814],
      [U16, 0x860, 0x870, 0x872], [U8, 0x874, 0x875, 0x876], [U32, 0x878, 0x87c], [U8, 0x880, 0x881],
      [U32, 0x838, 0x83c, 0x840, 0x844, 0x848, 0x84c, 0x850, 0x854], [U16, 0x834], [U64, 0x868], [U32, 0x858, 0x85c]])) return 0;
    return c.a(0x008c5d20, t, s);
  });
  // 00964e10 (vf +8 of a MATCH_TEAM; a stream; ret 4): the manager, the
  // physio and the 23 players made when it has none, then all read
  def(0x00964e10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a87cf1), state = v => m.w32(u32(E - 4), v);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      if (m.u32(u32(t + 0x444)) === 0) {
        h('4e3a');
        const make = (n, ctor, st) => {
          const p = c.A(NEW, null, n);
          if (p === 0) no(0x00964e69);
          m.fill(p, n, 0);
          r.edi = u32(p + n);
          m.w32(u32(S + 0x10), p);
          state(st);
          c.A(ctor, p);
          return p;
        };
        m.w32(u32(t + 0x444), make(0xd70, 0x00964600, 0));
        r.ebp = NONE;
        state(NONE);
        const doctor = r.ebx = make(0x7b0, 0x008c55d0, 1);
        m.w32(doctor, 0x00c45028);
        state(NONE);
        m.w32(u32(t + 0x448), doctor);
        r.ebp = 2;
        for (let i = 0; i < 0x17; i++) {
          r.ebx = lo(doctor, i);
          const p = make(0xcc0, 0x008f44b0, 2);
          state(NONE);
          m.w32(u32(t + 0x44c + 4 * i), p);
        }
      }
      r.edi = s;
      const mt = () => m.u32(u32(t + 0x62c)), own = o => m.u32(u32(t + o));
      m.w32(u32(own(0x448) + 0x68), mt());
      m.w32(u32(own(0x444) + 0x68), mt());
      if (c.a(0x0073bf10, DBASE, u32(t + 0x4a8), s) === 0) return 0;
      if (c.x(own(0x444), 8, s) === 0 || !fields(c, s, t, [[U8, 4], [U32, 8], [U8, 0x630]]) || c.x(own(0x448), 8, s) === 0) return 0;
      for (let k = 0; k < 6; k++) if (c.a(COLOUR, u32(t + 0x4b4 + 4 * k), s) === 0) return 0;
      if (c.x(u32(t + 0xc), 8, s) === 0 || c.x(u32(t + 0x18), 8, s) === 0) return 0;
      if (!fields(c, s, t, [[U16, 0x24], [U8, 0x26], [U32, 0x634], [U8, 0x418, 0x2c, 0x564], [U32, 0x41c, 0x420, 0x424, 0x428]])) return 0;
      r.ebp = u32(t + 0x2d);
      if (!fields(c, s, t, [[U8, 0x2d]])) return 0;
      for (let i = 0; i < m.i8(u32(t + 0x2d)); i++) { r.ebx = lo(r.ebx, i); if (c.x(u32(t + 0x30 + 0x14 * i), 8, s) === 0) return 0; }
      for (let i = 0; i < m.i8(u32(t + 0x564)); i++) {
        r.ebx = lo(r.ebx, i);
        const p = own(0x44c + 4 * i);
        m.w32(u32(p + 0x68), mt());
        if (c.x(p, 8, s) === 0) return 0;
      }
      return fields(c, s, t, [[U8, 0x43f], [U32, 0x440, 0x638, 0x42c, 0x430, 0x438], [U8, 0x434, 0x43d, 0x43c, 0x43e]]) ? 1 : 0;
    } finally { done(); }
  });
  // 0095caf0 (vf +8 of a TACTICS_CHANGE; a stream; ret 4): its head
  def(0x0095caf0, 1, 'u8', (R, t, s) => {
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: u32(t), edi: u32(s) }));
    return fields(c, s, u32(t), [[U8, 4], [U32, 8], [U8, 0xc]]) ? 1 : 0;
  });
  // 008e2610 (thiscall on the MATCH; a stream; ret 4): the changes of
  // tactics, up to the end of the file
  def(0x008e2610, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), K = u32(S + 0x14);
    const done = seh(R, E, 0x00a86d26);
    try {
      save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: NONE, esi: 0 }), c = caller(R, S, r);
      m.w32(u32(S + 0xc), u32(t));
      m.w32(K, 0x00beb514); m.w8(u32(K + 4), 0); m.w32(u32(K + 8), NONE); m.w8(u32(K + 0xc), 0xff);
      m.w32(u32(E - 4), 0);
      while (c.a(0x0095caf0, K, s) !== 0) {
        const kind = m.u8(u32(K + 4)), state = v => m.w8(u32(E - 4), v), CLEAR = { 2: 0x64, 3: 0x20, 4: 0x14, 5: 0x84, 6: 0x14 }[kind];
        let x = r.esi;                                                       // (another kind: the last one again)
        if (CLEAR !== undefined) {
          h('change:' + kind);
          x = r.esi = c.A(0x009740c0, null, CLEAR);
          for (let i = 0; i < CLEAR; i += 4) m.w32(u32(x + i), 0);
          if (kind === 2 || kind === 5) m.w32(u32(S + 0x10), x);
          if (kind !== 5) { m.w8(u32(x + 4), kind); m.w32(u32(x + 8), NONE); m.w8(u32(x + 0xc), 0xff); }
          if (kind === 2) { state(2); m.w32(x, 0x00beb524); c.A(0x008be6c0, u32(x + 0x12)); state(0); }
          if (kind === 3) { m.w32(x, 0x00beb534); m.w32(u32(x + 0x10), 0x00beaf7c); }
          if (kind === 4) m.w32(x, 0x00beb544);
          if (kind === 5) { state(3); c.A(0x005be4f0, x); state(0); }
          if (kind === 6) m.w32(x, 0x00beb554);
        }
        r.edi = u32(s);
        if (c.x(x, 8, s) === 0) { c.X(x, 0, 1); return 0; }                    // untested
        c.A(0x0095cb40, x, K);
        c.X(u32(t + 0x4276c), 4, x);
      }
      return 1;
    } finally { done(); }
  });
  // 008e87c0 (vf +8 of the MATCH; a stream; ret 4)
  def(0x008e87c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a86df3), state = v => m.w32(u32(E - 4), v), own = o => m.u32(u32(t + o));
    try {
      save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, ebp: s }), c = caller(R, S, r);
      m.w8(u32(t + 4), 0); m.w8(u32(t + 0x5ee9), 1);
      const k = r.edi = c.A(0x00a40114, null, s, 0, 0x00d0b594, 0x00d0b5b0, 0);
      const from = k === 0 ? s : k;
      if (k !== 0) { h('8807'); c.X(k, 0x10); r.ebx = u32(t + 0x18); }
      if (c.a(0x0073bbe0, DBASE, u32(t + 0x18), from) === 0 && k !== 0) m.w32(u32(t + 0x18), 0);
      for (const o of [0x24, 0x28, 0x2c]) c.A(0x00468500, DBASE, u32(t + o), from, m.u32(0x00d54f28));
      if (own(0x68) === 0) {
        h('88bb');
        let st = 0;
        // (the block's address goes over the argument)
        const make = (o, n, ctor, by = PAGE) => {
          const p = c.A(by, null, n);
          if (p === 0) no(0x008e8d16);
          if (by === NEW) { m.fill(p, n, 0); r.edi = u32(p + n); }
          if (ctor !== 0) {
            m.w32(u32(S + 0x20), p);
            state(st++);
            c.A(ctor, p);
            r.ebx = NONE;
            state(NONE);
          } else m.w32(p, 0x00c427ec);
          m.w32(u32(t + o), p);
        };
        make(0x68, 0x3f24, 0x00958a60, NEW);
        make(0x6c, 0x3f24, 0x00958a60, NEW);
        make(0x7c, 0x38, 0, NEW);
        make(0x78, 0x7b0, 0x008cd8c0);
        make(0x70, 0x7b0, 0x008cd530);
        make(0x74, 0x7b0, 0x008cd530);
        make(0x80, 0x7b0, 0x008cd900);
        make(0x84, 0x7b0, 0x008cd900);
        make(0x88, 0x63c, 0x00965370);
        make(0x8c, 0x63c, 0x00965370);
      }
      r.edi = u32(t + 6);
      if (c.a(0x009741e0, s, u32(t + 6)) === 0) return 0;
      if (m.u16(u32(t + 6)) < 0xc8) return 0;
      m.w32(u32(own(0x7c) + 0x34), t);
      for (const o of [0x78, 0x74, 0x70]) m.w32(u32(own(o) + 0x68), t);
      for (const o of [0x8c, 0x88]) m.w32(u32(own(o) + 0x62c), t);
      if (c.a(0x005ca270, u32(t + 0x58), s) === 0 || c.x(u32(t + 0xc), 0x10, s) === 0) return 0;
      if (!fields(c, s, t, [[U8, 0x30], [U32, 0x38], [U8, 0x3c], [U32, 0x34], [U8, 0x3d, 0x94], [U16, 0x3e], [U32, 0x40, 0x44]])) return 0;
      for (const o of [0x70, 0x74, 0x78, 0x7c]) if (c.x(own(o), 8, s) === 0) return 0;
      if (c.x(u32(t + 0x427ac), 8, s) === 0 || c.x(u32(own(0x90) + 4), 8, s) === 0 || !fields(c, s, t, [[U8, 8]])) return 0;
      if (c.a(COLOUR, u32(t + 0x6c0), s) === 0 || c.a(COLOUR, u32(t + 0x6c4), s) === 0) return 0;
      if (c.x(own(0x88), 8, s) === 0 || c.x(own(0x8c), 8, s) === 0) return 0;
      if (!fields(c, s, t, [[U32, 0x1c, 0x20]])) return 0;
      if (m.u16(u32(t + 6)) < 0xd2) { h('8d2d'); m.w32(u32(t + 0xa0f50), 0); } else if (!fields(c, s, t, [[U32, 0xa0f50]])) return 0;
      return c.a(0x008e2610, t, s) !== 0 ? 1 : 0;
    } finally { done(); }
  });
  // 00402340 (cdecl; two places of a list of matches): the later-valued (+0x14)
  // first
  def(0x00402340, 2, 'u32', (R, _, a, b) => { const v = p => R.m.u32(u32(R.m.u32(u32(p)) + 0x14)); return u32(v(b) - v(a)); });
  // 00983a10 (vf of a file being written; ret 8): always yes
  def(0x00983a10, 2, 'u8', () => 1);
  // ---- a division made for the new season (save 2007-205-m02, pass 135) ------------------
  // 007a80a0 (thiscall on a list; an entry, how many, keep the order; ret 0xc):
  // the last one left out
  def(0x007a80a0, 3, 'none', (R, t, i, _n, keep) => {
    const m = R.m, n = m.i16(u32(t + 8));
    save(R, R.sp, 'esi', 'edi');
    if ((keep & 0xff) === 0) no(0x007a80b0);
    // the rows after it (of 12 bytes) move up
    if (i16(i) < n - 1) h('80f0');
    for (let k = i16(i); k < n - 1; k++) for (const o of [0, 4, 8]) { const p = u32(m.u32(u32(t + 4)) + 12 * k + o); m.w32(p, m.u32(u32(p + 12))); }
    m.w16(u32(t + 8), n - 1);
  });
  // 007b49f0 (on a competition; ret 4): what it is worth, by its repute; 0
  // for some
  def(0x007b49f0, 1, 'u32', (R, t) => {
    const m = R.m;
    if (m.u8(u32(t + 0x98)) !== 0) return 0;
    h('49ff');
    const v = m.i16(u32(t + 0x60)), sum = a => imm(a, 4);
    if (m.u8(u32(t + 0x8d)) !== 0) return 0;
    if (v >= 0x12) return sum(0x007b4a14);
    if (v >= 0xf) return sum(0x007b4a22);
    return v < 0xa ? 0 : sum(0x007b4a34);
  });
  // 007bb860 (ret 4): its year, still to be done
  def(0x007bb860, 1, 'none', (R, t, y) => { R.m.w16(u32(t + 0x94), y); R.m.w8(u32(t + 0x96), 0); });
  // 007bc840: four dates let go
  def(0x007bc840, 0, 'none', (R, t) => { for (const o of [0x2c, 0x20, 0x14, 8]) R.m.w32(u32(t + o), DATE_VT); });
  // 007bf2f0 (thiscall on 0x7c bytes; a club; ret 4): a row of a season's
  // figures, empty
  def(0x007bf2f0, 1, 'u32', (R, t, club) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v);
    save(R, R.sp, 'ebx', 'esi');
    for (const o of [0x24, 0x2c, 0x38, 0x40, 0x4c, 0x54, 0x60, 0x68]) {
      w(o, DATE_VT);
      m.w16(u32(t + o + 4), 0); m.w16(u32(t + o + 6), 0x76c);
    }
    for (const o of [0x20, 0x34, 0x48, 0x5c, 0xc]) w(o, 0);
    for (let o = 0x10; o < 0x1f; o++) m.w8(u32(t + o), 0xff);
    for (let o = 0x70; o < 0x79; o++) m.w8(u32(t + o), 0);
    w(0, club);
    w(6, NONE);
    m.w8(u32(t + 0xa), 0); m.w8(u32(t + 0xb), 0);
    return u32(t);
  });
  // 007c3b50 (thiscall on a season's figures; a club; ret 4): a row for it
  def(0x007c3b50, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xc), r);
    const p = c.A(NEW, null, 0x7c);
    if (p === 0) no(0x007c3b75);
    r.ebx = club;
    r.esi = c.A(0x007bf2f0, p, club);
    c.A(0x007c1fb0, t, p);
    c.X(u32(t + 0x18), 4, p);
    if (club !== 0) c.A(0x0074ec60, club, m.u32(u32(t + 4)), p);
    return p;
  });
  // 007c4380 (thiscall; where a row's address is; ret 4): that row deleted
  def(0x007c4380, 1, 'none', (R, t, at0) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at0));
    save(R, E, 'esi', 'edi');
    if (x === 0) return;                                                    // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at0) }));
    c.A(0x007bc840, x);
    c.A(0x009740b0, null, x);
    m.w32(u32(at0), 0);
  });
  // 00815e80 (on a stage): every club of it told that it is in
  def(0x00815e80, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: 0, esi: t });
    if (m.i16(u32(t + 0x24)) <= 0) return;                                  // untested
    saveReg(R, u32(E - 0xc), 'edi');
    const c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < m.i16(u32(t + 0x24)); r.ebx = ++i) {
      r.edi = u32(8 * i);
      const club = () => m.u32(u32(m.u32(u32(t + 0x20)) + 8 * i));
      if (club() === 0) continue;                                           // untested
      const x = c.under([2], () => c.X(u32(m.u32(u32(t + 0x1c)) + 0xc), 0x24, 0));
      c.A(0x00814000, t, club(), x, 2);
    }
  });
  // 007b5e00 (on a competition): news of the clubs that gave their place up
  // 
  def(0x007b5e00, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64), M = u32(S + 0x10);
    t = u32(t);
    const done = seh(R, E, 0x00a79b88);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, S, r), w = (o, v) => m.w32(u32(S + o), v);
      c.A(0x0074b770, M);
      w(0x10, 0x00bf9724); w(0x14, 0x00bf9718); w(0x38, 0x00ae0f88); w(0x3c, 0x00ae0f78); w(0x40, NONE);
      for (const o of [0x44, 0x48, 0x4c, 0x30, 0x34]) w(o, 0);
      r.edi = 0;
      m.w32(u32(E - 4), 0);
      const k = m.u8(0x00d0d30e);
      w(0xc, c.A(PART, null, k));
      w(8, c.under([k], () => c.A(PART, null, m.u8(0x00d0d309))));
      const L = () => m.u32(u32(t + 0x84));
      if (L() === 0 || m.u16(u32(t + 0x7c)) === 0x7d3) return;              // untested
      saveReg(R, u32(S - 4), 'ebp');
      r.ebp = 0;
      if (m.i16(u32(L() + 0x20)) <= 0) return;                              // untested
      saveReg(R, u32(S - 8), 'esi');
      c.esp = u32(S - 8);
      for (let i = 0; i16(i) < m.i16(u32(L() + 0x20)); r.ebp = ++i) {
        const e = r.esi = c.X(u32(L() + 0x18), 0x24, i), x = m.u32(e);
        if (x === 0 || c.A(0x0074d2e0, x) === 0) continue;                  // untested
        const got = r.edi = c.X(t, 0x8c, m.u32(e));
        if (got !== 0) {
          h('5ee3');
          c.X(m.u32(u32(c.A(0x0074d2e0, m.u32(e)) + 0xd0)), 0x88, got);
          if (c.a(0x006e02b0, m.u32(u32(S + 8))) !== 0) {
            h('5f06');
            c.A(0x0054f3f0, M, m.u32(e), got, t, 0, 0, 0);
            c.A(0x0064fd50, m.u32(u32(S + 0xc)), M, m.u32(e), 0);
          }
        }
        r.edi = 0;
      }
    } finally { done(); }
  });
  // 007bac80 (vf of a competition; a number; ret 4): made ready for the season
  def(0x007bac80, 1, 'none', (R, t, a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), I = u32(E + 4);
    t = u32(t);
    const done = seh(R, E, 0x00a79ea8);
    try {
      saveReg(R, S, 'esi');
      const r = regs(R, { esi: t }), c = caller(R, S, r), is = (k, stop) => { if (c.x(t, k) !== 0) no(stop); };
      c.X(t, 0x7c);
      c.X(t, 0x78, a);
      if (c.x(t, 0x20) === 0 && m.u8(u32(t + 0xd4)) === 0) no(0x007bacc1);
      c.A(0x007b9b70, t);
      if (c.x(t, 0x54) !== 0) { h('acea'); c.A(0x007b6a10, t); }
      save(R, S, 'ebx', 'edi');
      c.esp = u32(S - 8);
      if (c.x(t, 0x44) !== 0) {
        h('acfe');
        const set = () => m.u32(u32(t + 0x84));
        if (set() !== 0) {
          r.edi = 0;
          for (let i = 0; i < m.i16(u32(set() + 0x20)); r.edi = ++i) m.w32(u32(m.u32(c.X(u32(set() + 0x18), 0x24, i)) + 0x30), t);
        }
      }
      if (c.x(t, 0x4c) !== 0 && m.u8(u32(t + 0x78)) !== 0) {
        // the day of its first stage (vf 0x2c) told to the calendar of the
        // draws (007ce620, 0080c690)
        h('ad3d');
        const Q = u32(S - 8), D = u32(Q + 0x14);
        r.ebx = 0;
        m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0); m.w32(D, 0x00add61c); m.w8(u32(D + 8), 0);
        m.w32(u32(E - 4), 0);
        const now = r.edi = c.A(0x009824d0, null, m.u8(0x00d0d30c));
        const day = c.X(c.X(u32(t + 0x70), 0x24, 0), 0x2c, u32(Q + 0xc));
        m.w8(u32(E - 4), 1);
        c.A(0x009957d0, D, day);
        m.w8(u32(E - 4), 0);
        c.A(0x0080c690, c.under([t, D], () => c.A(0x007ce620, m.u32(u32(now + 8)))), t, D);
        m.w32(u32(E - 4), 0xffffffff);
      }
      if (c.x(t, 0x54) !== 0 && m.u8(u32(t + 0xd4)) !== 0) { h('adc8'); c.A(0x007bab30, t); }
      r.ebx = lo(r.ebx, 0);
      m.w8(I, 0);
      if (m.i8(u32(t + 0x78)) > 0) {
        saveReg(R, u32(S - 0xc), 'ebp');
        const bp = r.ebp;
        r.ebp = u32(t + 0x70);
        c.esp = u32(S - 0xc);
        for (let i = 0; i8(i) < m.i8(u32(t + 0x78));) {
          const e = r.edi = c.X(u32(t + 0x70), 0x24, m.u32(I));
          if (e !== 0 && c.x(e, 0x48) === 0) c.X(e, 0x60);
          r.ebx = lo(r.ebx, ++i);
          m.w8(I, i);
        }
        r.ebp = bp;
        c.esp = u32(S - 8);
      }
      c.A(0x007b5e00, t);
      // its rule's day (+0x80: +0x28, 007a71a0 with +0x69), not before today
      // and four days, told to 007db930
      const last = c.x(t, 0x38);
      c.esp = S;
      if (last === 0 || m.u32(u32(t + 0x80)) === 0) return;
      const day = m.u32(u32(m.u32(u32(t + 0x80)) + 0x28)), k = m.u8(u32(t + 0x69));
      m.w8(I, k);
      if (i8(k) >= m.i8(u32(day + 0x48)) || i8(k) < 0) return;
      const rec = c.A(0x007a71a0, day, m.u32(I));
      if (rec === 0 || m.u8(u32(rec + 1)) === 0) return;
      h('ae71');
      const D = u32(S + 4), put = q => { m.w16(u32(D + 6), m.u16(u32(q + 6))); m.w16(u32(D + 4), m.u16(u32(q + 4))); };
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(u32(E - 4), 2);
      c.X(t, 0xe8, D, NONE);
      put(c.A(0x009762d0, D, 0x15));
      const q = c.A(0x00995c20, DATE, u32(S + 0xc), 4), y = m.u16(u32(D + 6)), qy = m.u16(u32(q + 6));
      if (y < qy || (y === qy && m.i16(u32(D + 4)) < m.i16(u32(q + 4)))) { h('aeee'); put(c.A(0x00995c20, DATE, u32(S + 0xc), 4)); }
      c.A(0x007db930, c.under([t, D], () => c.A(0x007db090, null)), t, D);
    } finally { done(); }
  });
  // 00802220 (on a competition): its clubs of two levels in one list, one more
  // when it has a guest, and 27 empty places: the first stage drawn from it
  def(0x00802220, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), L = u32(S + 0x10);
    t = u32(t);
    const done = seh(R, E, 0x00a7d7f3), w = (o, v) => m.w32(u32(S + o), v), w16 = (o, v) => m.w16(u32(S + o), v);
    try {
      save(R, u32(E - 0x20), 'ebp', 'esi', 'edi');
      w(0x14, 0); w16(0x18, 0); w(0x10, 0x00af7590); w16(0x1c, 0);
      const r = regs(R, { ebp: 0, edi: t }), c = caller(R, S, r), n = () => m.i16(u32(S + 0x18));
      m.w32(u32(E - 4), 0);
      for (const k of [1, 0]) c.A(0x007b7600, null, c.under([k, L], () => c.X(t, 8)), k, L);
      for (let i = 0; i < n(); i++) {
        r.esi = i;
        const x = c.X(L, 0x24, i);
        if (m.u8(u32(x + 0x8c)) === 0) c.A(0x007b5ae0, t, x, 4, 1, 0);
      }
      r.esi = u32(Math.max(n(), 0));
      const g = () => m.u32(u32(m.u32(u32(t + 0x10)) + 0x18));
      if (m.u32(u32(t + 0x10)) !== 0 && g() !== 0 && m.u32(u32(g() + 0x88)) === 0 && n() < 0x76) {
        h('22da');
        c.A(0x0052ffe0, L, g());
        c.A(0x0074ec80, g(), t);
        c.A(0x0074ec90, g(), 0);
        c.A(0x0074eca0, g(), 0, 0);
      }
      saveReg(R, u32(S - 4), 'ebx');
      r.ebx = m.u32(0x00ab51d8);
      for (let k = 0x1b; k > 0;) {
        if (n() === m.i16(u32(S + 0x1c))) {
          const room = i16(n() + 0x1e);
          w16(0x1c, room);
          const p = R.realloc(m.u32(u32(S + 0x14)), 4 * room);
          if (p === 0) no(0x0080234d);
          w(0x14, p);
        }
        m.w32(u32(m.u32(u32(S + 0x14)) + 4 * n()), 0);
        w16(0x18, n() + 1);
        w(0xc, --k);
      }
      if (n() !== 0x91) no(0x0080239f);
      c.esp = u32(S - 4);
      let x = c.A(NEW, null, 0x30);
      r.ebx = regs(R, {}).ebx;                                     // 00802491 (pop ebx)
      c.esp = S;
      w(0xc, x);
      m.w8(u32(E - 4), 1);
      if (x !== 0) x = c.A(0x00815cd0, x, 0, L, 0, 0);
      m.w8(u32(E - 4), 0);
      c.A(0x007b5cb0, t, x, 1);
      c.A(0x007b98b0, t, L, 0x1b58, 0xfa0, 0x2710);
      r.esi = m.u32(0x00ab51dc);
      w(0x10, 0x00af7590);
      if (m.u32(u32(S + 0x14)) !== 0) c.A(FREE, null, m.u32(u32(S + 0x14)));
      w(0x14, 0); w16(0x18, 0); w16(0x1c, 0); w(0x10, 0x00af2bc0);
    } finally { done(); }
  });
  // 00803820 (vf of that competition; ret 4)
  def(0x00803820, 1, 'none', (R, t) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) }));
    c.A(0x00802220, t);
    c.X(t, 0x118, u32(-2));
  });
  // 009f88e0 (vf of a list; -, let its places go; ret 8): emptied
  def(0x009f88e0, 2, 'none', (R, t, _k, free) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi');
    const c = caller(R, u32(E - 8), regs(R, { ebx: 0, esi: u32(t) }));
    if ((free & 0xff) !== 0 && m.u32(u32(t + 4)) !== 0) { h('88ee'); c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0);
  });
  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayS10 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
