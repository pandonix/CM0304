// W2-MDX: match-day stops of the days in the W2b samples, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, section 55).
//
// - a tie's place in its groups (0081bcf0, 0081ac40, 0081ace0), the year of
//   the fixtures (007d6e50, 007d6030);
// - a national side's player hurt (0080bb60, 0080d2c0) and one who may give
//   up the game (00662a80, 00665e10, 006682a0, 00661680, 00675400);
// - seeding (007ff680, 007ff750, 007ff580, 008b7b50, 008042a0), a season's
//   stages (00804b60), the ties of a knock-out round and the days and grounds
//   of their matches (00810f80, 008171a0, 00814360, 007da4a0, 008b41e0);
// - league tables: a result put in (007e6910), the orders of the rows
//   (007e20d0, 007e22d0, 007e4070), what can still be reached (007e9ea0);
// - a player's view of his club and the news of it (00418480, 00419a40,
//   0062e860, 0062f040, 00638110), what he tells the press (0062a230);
// - functions edited into earlier ports call due, due2, hurt and seeding.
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
  const { imm, immsAt } = node ? require('./game-mem.js') : root.CMGameMem;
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


  // ---- a competition stage's groups ---------------------------------------------

  // 0081bcf0 (GROUP_STAGE vf +4; a match, four words; ret 0x14): the match
  // told to the group it is of (the byte +0x49 of the match; -1: by the
  // round's place among all groups, 0081ac40, or to every group)
  def(0x0081bcf0, 5, 'none', (R, t, x, a, b, d, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp', 'esi');
    const r = regs(R, { esi: t, ebp: x });
    const c = caller(R, u32(E - 0xc), r);
    m.w8(u32(t + 0xa), 1);
    const k = m.u8(u32(x + 0x49)), list = u32(t + 0x28), n = () => m.i8(u32(t + 0x30));
    const slot = () => m.u32(u32(E + 4));
    if (k !== 0xff) {
      h('bd69');
      m.w8(u32(E + 4), k);
      c.X(c.X(list, 0x24, slot()), 4, x, a, b, d, e);
    } else if (m.u8(u32(m.u32(u32(t + 0x1c)) + 0xa)) === 6) {
      h('bd0d');
      const g = c.A(0x0081ac40, t, m.u8(u32(x + 0x4a)));
      if (g !== 0) c.X(g, 4, x, a, b, d, e);
    } else {
      h('bd20');
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(E + 4), 0);
      if (n() > 0) {
        saveReg(R, u32(E - 0x10), 'edi');
        r.edi = list;
        c.esp = u32(E - 0x10);
        for (let i = 0; i < n();) {
          c.X(c.X(list, 0x24, slot()), 4, x, a, b, d, e);
          r.ebx = lo(r.ebx, ++i);
          m.w8(u32(E + 4), i);
        }
        r.edi = (R.regs || {}).edi;
        c.esp = u32(E - 0xc);
      }
    }
    if (m.u8(u32(m.u32(u32(t + 0x1c)) + 0x18)) !== 0) { h('bda1'); c.A(0x007b9f80, c.X(t, 0x34, x), x); }
  });
  // 0081ac40 (thiscall; the place of a match in its round; ret 4): the group
  // it is of, by how many matches each has a round (+0xe of vf +0x98); 0
  def(0x0081ac40, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const list = u32(t + 0x28), r = regs(R, { ebx: t, edi: 0 });
    const c = caller(R, u32(E - 0x18), r);
    m.w32(u32(E - 8), 0);
    m.w8(u32(E - 4), 0);
    let from = 0, to = 0;
    for (let i = 0; i < m.i8(u32(t + 0x30)); m.w8(u32(E - 4), ++i)) {
      r.ebp = list;
      const g = r.esi = c.X(list, 0x24, m.u32(u32(E - 4)));
      const size = () => { const x = c.X(g, 0x98); return lo16(x, m.i8(u32(x + 0xe))); };
      to = u32(to + size());
      m.w32(u32(E - 8), to);
      const p = i8(k);
      if (p >= i16(from) && p < i16(to)) { h('acc6'); return g; }
      from = r.edi = u32(from + size());
    }
    return 0;                                                               // untested
  });
  // 0081ace0 (GROUP_STAGE vf +0x6c; a mark; ret 4): kept (+0xa); without it
  // every group is told the same
  def(0x0081ace0, 1, 'none', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'edi');
    m.w8(u32(t + 0xa), v);
    if ((v & 0xff) !== 0) { h('ad24'); return; }                            // untested
    save(R, u32(E - 4), 'ebx');
    m.w8(u32(E + 4), 0);
    if (m.i8(u32(t + 0x30)) <= 0) return;                                   // untested
    saveReg(R, u32(E - 0xc), 'esi');
    const list = u32(t + 0x28), r = regs(R, { edi: t, esi: list });
    const c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < m.i8(u32(t + 0x30)); m.w8(u32(E + 4), ++i)) {
      r.ebx = lo(r.ebx, i);
      c.X(c.X(list, 0x24, m.u32(u32(E + 4))), 0x6c, 0);
    }
  });
  // 007b9f80 (thiscall on a competition; a match; ret 4): one more entry of
  // its list +0xa0 (0x74 bytes, 007b24f0, its marks all -1), for the match
  def(0x007b9f80, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a79d7b);
    try {
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, u32(E - 0x1c), r);
      const e = r.esi = c.A(NEW, null, 0x74);
      m.w32(u32(E - 0x10), e);
      r.ebx = NONE;
      m.w32(u32(E - 4), 0);
      if (e !== 0) {
        c.A(0x007b24f0, e);
        m.w32(e, 0x00beeff8);
        for (let i = 0x68; i < 0x74; i++) m.w8(u32(e + i), i === 0x6d || i === 0x73 ? 0 : 0xff);
        m.w32(u32(e + 0x64), NONE);
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x007b1a50, e, x);
      c.A(0x007b04b0, u32(t + 0xa0), e, 0);
    } finally { done(); }
  });

  // 007b1a50 (thiscall on such an entry; another; ret 4): made like it
  def(0x007b1a50, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: x })).A(0x007b16d0, t, x);
    for (const o of [0x64, 0x68, 0x6c, 0x70]) m.w32(u32(t + o), m.u32(u32(x + o)));
    return m.u32(u32(x + 0x6c));
  });

  // ---- small ones ------------------------------------------------------------------

  // 00620bb0 (thiscall; one of the staff, a byte; ret 8): has one of his
  // entries (vf +0xa4, +0xa8 of them) the byte
  def(0x00620bb0, 2, 'u8', (R, t, s, b) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    m.w8(u32(E - 4), 0);
    const r = regs(R, { esi: s });
    r.ebx = lo(r.ebx, 0);
    const c = caller(R, u32(E - 0xc), r);
    const p = () => vb(m, s, 4);
    let n = i8(c.X(p(), 0xa8));
    for (let i = 0; i < n;) {
      if (m.u8(c.X(p(), 0xa4, m.u32(u32(E - 4)))) === (b & 0xff)) { h('0c1c'); return lo(r.eax, 1); }
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
      n = i8(c.X(p(), 0xa8));
    }
    return lo(r.eax, 0);
  });
  // 0061ffc0 (one of a table of stories; a person, a word with a mark in its
  // high byte, -, one of his entries; ret 0x10): the entry taken off
  // (007616d0); the mark 4: told by 00638110 as well
  def(0x0061ffc0, 4, 'none', (R, t, p, k, w, n) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const r = regs(R, {});
    const c = caller(R, u32(E - 8), r);
    const part = r.edi = c.A(PART, null, m.u8(0x00d0d319));
    p = r.esi = m.u32(u32(E + 4));
    const all = m.u8(u32(E + 9)) === 4;
    c.A(0x00722030, p);
    n = m.u32(u32(E + 0x10));
    c.A(0x007616d0, c.under([n], () => c.A(0x00722030, p)), n);
    if (!all) return;
    const v = m.u32(u32(E + 0xc));
    if (v !== 0 && part !== 0) { h('0023'); c.A(0x00638110, part, p, v, m.u32(u32(E + 0xa))); }
  });

  // ---- the fixtures of another year ---------------------------------------------------

  // 007d6e50 (thiscall on the fixtures; a year; ret 4): the year held is
  // written to its file (007d6030), and the days emptied and read for the
  // new one (007d5c20); the next year's fixtures (+0x5c0) go one ahead
  def(0x007d6e50, 1, 'none', (R, t, year) => {
    const m = R.m, E = R.sp;
    t = u32(t); year = u32(year);
    save(R, E, 'ebx', 'esi');
    const y = year & 0xffff;
    if (m.u16(u32(t + 0x5ba)) === y) return;                                // untested
    const r = regs(R, { ebx: t, esi: year });
    const c = caller(R, u32(E - 8), r);
    if (c.a(0x007d6030, t, 0) === 0) return no(0x007d6e70);
    const next = m.u32(u32(t + 0x5c0));
    if (m.u8(u32(t + 0x5bc)) !== 0 && next !== 0 && m.u16(u32(next + 0x5ba)) === y) { h('6e9e'); c.A(0x007d6e50, next, u32(year + 1)); }
    save(R, u32(E - 8), 'ebp', 'edi');
    m.w16(u32(t + 0x5ba), y);
    c.esp = u32(E - 0x10);
    for (let d = 0; d < 0x16e; d++) {
      r.edi = u32(t + 4 * d); r.ebp = 0x16e - d;
      for (let k = r.esi = 0; k < m.i8(0x00d55468); r.esi = ++k) c.X(m.u32(u32(m.u32(u32(t + 4 * d)) + 4 * k)), 0x18, 1, 1);
    }
    r.edi = u32(t + 4 * 0x16e); r.ebp = 0;
    if (c.a(0x007d5c20, t, 0) === 0) return no(0x007d6ef5);
  });
  // msvcr71's sprintf (narrow) with one unsigned number, %d
  function sprintf1(m, out, fmt, v) {
    const b = [];
    for (let i = 0, k; (k = m.u8(u32(fmt + i))) !== 0; i++) {
      if (k !== 0x25) { b.push(k); continue; }
      if (m.u8(u32(fmt + ++i)) !== 0x64) throw new Error('sprintf: only %d here');
      for (const x of String(v | 0)) b.push(x.charCodeAt(0));
    }
    b.push(0);
    b.forEach((x, i) => m.w8(u32(out + i), x));
  }
  def(0x00528490, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x18)));
  // 007d6030 (thiscall on the fixtures; the next year's too; ret 4): the
  // days' fixtures written to the file of their year
  def(0x007d6030, 1, 'u8', (R, t, both) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c4), state = u32(E - 4);
    t = u32(t);
    const DIR = u32(S + 0x18), NAME = u32(S + 0x40), F = u32(S + 0x7c), TXT = u32(S + 0x2c), V = u32(S - 0x1c);
    const done = seh(R, E, 0x00a7b3cd);
    try {
      save(R, u32(E - 0x4b4), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x28), t);
      const part = c.A(PART, null, m.u8(0x00d0d309));
      r.esi = part;
      c.A(0x00981770, NAME, 0x00ab6849);
      r.edi = 0;
      m.w32(state, 0);
      c.A(0x00401110, F);
      m.w8(state, 1);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(state, 2);
      m.w32(u32(S + 0x10), 0);
      const end = (k, ok) => {
        m.w8(state, 1);
        c.A(0x0097f700, DIR);
        m.w32(F, 0x00ab5384);
        m.w8(state, k);
        return lo(c.A(0x00975390, F), ok);
      };
      const bad = () => {                                                   // untested
        h('6286');
        m.w8(state, 1);
        c.A(0x0097f700, DIR);
        m.w8(state, 0);
        return lo(c.A(0x00401170, F), 0);
      };
      const b1 = v => c.a(0x00974400, F, v) !== 0, b4 = v => c.a(0x00974440, F, v) !== 0;
      if (m.u8(u32(t + 0x5b8)) !== 0) {
        h('60b7');
        sprintf1(m, TXT, 0x00c263f0, m.u16(u32(t + 0x5ba)));
        c.A(0x00981560, NAME, TXT);
        // (the file's type goes by value)
        m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 2); m.w32(u32(S - 0xc), 4);
        m.w32(u32(S + 0x14), V);
        m.w32(V, 0x00ab60ac);
        const s = c.esp;
        c.esp = V;
        c.A(0x00401090, V, 0x00ab6258);
        c.esp = s;
        m.w32(u32(S - 0x20), NAME); m.w32(u32(S - 0x24), DIR);
        const sp = R.sp;
        R.sp = u32(S - 0x28);
        let v;
        try { v = r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, F, DIR, NAME, V, 4, 2, 0))); } finally { R.sp = sp; }
        if ((v & 0xff) === 0) return bad();
        if (!b1(m.u8(0x00d55468)) || !b4(c.A(0x00528490, part))) return bad();
        for (let d = 0; d < 0x16e; m.w32(u32(S + 0x14), ++d)) {
          if (d === 0) m.w32(u32(S + 0x14), 0);
          const day = r.ebx = u32(t + 4 * d);
          m.w8(u32(S + 0x24), 0);
          for (let k = 0; k < m.i8(0x00d55468); m.w8(u32(S + 0x24), ++k)) {
            r.edi = 4 * k; r.esi = 0;
            const list = () => m.u32(u32(m.u32(day) + 4 * k));
            for (let i = 0; i < m.i16(u32(list() + 8)); r.esi = ++i) {
              const x = r.ebp = c.X(list(), 0x24, i);
              if (!b1(m.u32(u32(S + 0x24)))) return end(3, 0);              // untested
              if (!b1(c.X(x, 0))) return end(4, 0);                         // untested
              if (c.x(x, 4, F, 0) === 0) return end(5, 0);                  // untested
              m.w32(u32(S + 0x10), m.u32(u32(S + 0x10)) + 1);
            }
            r.ebp = t;
          }
        }
        if (!b1(NONE) || !b4(m.u32(u32(S + 0x10)))) return bad();
        c.A(0x00975390, F);
        r.edi = 0;
      }
      if ((both & 0xff) !== 0 && m.u8(u32(t + 0x5bc)) !== 0 && m.u32(u32(t + 0x5c0)) !== 0) {
        h('6278');                                                          // untested
        if (c.a(0x007d6030, m.u32(u32(t + 0x5c0)), 0) === 0) return bad();
      }
      return end(6, 1);
    } finally { done(); }
  });

  // ---- a national side's player is hurt --------------------------------------------

  // is a date (day, year at +4, +6) after today
  const later = (m, d) => {
    const y = m.u16(u32(d + 6)), now = m.u16(DATE + 6);
    return y > now || (y === now && m.i16(u32(d + 4)) > m.i16(DATE + 4));
  };
  // 0080bb60 (thiscall; a side; ret 4): is one of its competitions (+0xc0,
  // +0xc8 of them) being played now: its first day (vf +0xe8) within five
  // days, its last (vf +0xec) not two days gone
  def(0x0080bb60, 1, 'u8', (R, t, side) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x30), state = u32(A - 4);
    side = u32(side);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a7de40);
    try {
      save(R, u32(A - 0x24), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: u32(E - 4) });
      const c = caller(R, S, r);
      const n = () => m.i8(u32(side + 0xc8));
      m.w8(u32(S + 0xc), 0);
      if (n() > 0) r.edi = DATE_VT;
      for (let i = 0; i < n(); m.w8(u32(S + 0xc), ++i)) {
        const e = r.esi = c.X(u32(side + 0xc0), 0x1c, m.u32(u32(S + 0xc)));
        const x = e === 0 ? 0 : m.u32(e);
        if (x === 0 || c.x(x, 0x1c, 1) === 0 || c.x(m.u32(e), 0x54) === 0) continue;
        h('bbe9');
        const from = u32(S + 0x18), to = u32(S + 0x10);
        m.w32(from, DATE_VT); m.w16(u32(from + 6), 0x76c); m.w16(u32(from + 4), 0);
        m.w32(state, 0);
        m.w32(to, DATE_VT); m.w16(u32(to + 6), 0x76c); m.w16(u32(to + 4), 0);
        r.esi = m.u32(e);
        m.w8(state, 1);
        c.X(r.esi, 0xe8, from, NONE);
        if (!later(m, c.A(0x009762d0, from, 5))) {
          h('bc55');
          c.X(r.esi, 0xec, to, NONE);
          if (c.a(0x00461390, c.under([DATE], () => c.A(0x009761a0, to, 2)), DATE) === 0) { h('bcc2'); return 1; }
        }
        m.w32(to, DATE_VT);
        m.w32(state, NONE);
        m.w32(from, DATE_VT);
      }
      return 0;
    } finally { done(); }
  });
  // 0080b840 (thiscall; one of the staff; ret 4): where he plays, by his
  // figures: 0 (vf +0x84), 1 (+0x88 or +0x8c), 2 (+0x94), 3
  def(0x0080b840, 1, 'u8', (R, t, s) => {
    s = u32(s);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: s }));
    const good = k => i8(c.x(s, k)) >= 0xf;
    if (good(0x84)) { h('b853'); return lo(c.r.eax, 0); }
    if (good(0x88) || good(0x8c)) { h('b89d'); return lo(c.r.eax, 1); }
    if (good(0x88) || good(0x94)) { h('b897'); return lo(c.r.eax, 2); }
    h('b891');
    return lo(c.r.eax, 3);
  });
  // messages: 006492a0 (a new one), 00574600 (one of the staff, his side,
  // the injury, where he plays), 005747b0 (a person, a side)
  def(0x006492a0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bfa544);
    m.w32(u32(t + 4), 0x00bfa538);
    return t;
  });
  def(0x00574600, 4, 'none', (R, t, s, side, inj, k) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    const p = caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x007ce5c0, vb(m, u32(s), 4));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w32(u32(t + 0x20), p);
    m.w32(u32(t + 0x24), side);
    m.w32(u32(t + 0x28), inj);
    m.w8(u32(t + 0x2c), k);
    m.w8(u32(t + 0x1c), 0xfe);
    m.w8(u32(t + 0x1d), 2);
  });
  // 0080d2c0 (thiscall; a side, where he played; ret 8): someone else asked
  // into the side: the first one fit for it (0080c220) who plays there, is
  // not of it and is free
  def(0x0080d2c0, 2, 'none', (R, t, side, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), L = u32(S + 0x14);
    t = u32(t); side = u32(side);
    const done = seh(R, E, 0x00a7dfa8);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: 0, edi: side });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00ab62c4); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x0080c220, t, L, 0x32, side, 0);
      for (let i = 0; i < m.i16(u32(L + 8)); r.ebp = ++i) {
        const s = r.esi = c.A(0x00722050, vb(m, c.X(L, 0x24, i), 4));
        const p = () => vb(m, s, 4), his = () => c.X(p(), 0x84);
        if (s === 0 || his() === side || c.a(0x0080b840, t, s) !== (k & 0xff) || c.x(s, 0x20) !== 0) continue;
        if (his() !== 0) {
          h('d3f0');
          const club = r.ebp = c.A(0x0074d2f0, his());
          r.ebx = m.u32(club);
          const old = c.under([1, 1], his);
          c.X(club, 0x30, c.under([1, old, 1, 1], () => c.A(0x007ce5c0, p())), 1, old, 1, 1);
        }
        h('d440');
        const club = r.ebp = c.A(0x0074d2f0, side);
        r.ebx = m.u32(club);
        const tail = [1, side, 0, NONE, 0];
        c.X(club, 0x2c, c.under(tail, () => c.A(0x007ce5c0, p())), ...tail);
        c.A(0x0080b5a0, t, c.under([side], () => c.A(0x007ce5c0, p())), side);
        c.A(0x00405e40, L);
        return;
      }
      h('d373');
      r.ebp = 0;
      const n = m.u8(u32(side + 0xe5));
      if (i8(n) > 0) m.w8(u32(side + 0xe5), n - 1);
      const x = m.u32(u32(L + 4));
      r.esi = m.u32(0x00ab51dc);
      m.w32(L, 0x00ab62c4);
      if (x !== 0) { c.A(FREE, null, x); m.w32(u32(L + 4), 0); }
      m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0);
      m.w32(L, 0x00ab5f4c);
    } finally { done(); }
  });
  def(0x005747b0, 2, 'none', (R, t, p, side) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x24), p);
    m.w32(u32(t + 0x20), side);
  });
  // 0080b5a0 (thiscall; a person, a side; ret 8): the news of it told at his
  // club (vf +0x90) and to 00723c90's; one less wanted (+0xe5)
  def(0x0080b5a0, 2, 'none', (R, t, p, side) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), M = u32(S + 8);
    p = u32(p); side = u32(side);
    const done = seh(R, E, 0x00a7de18);
    try {
      save(R, u32(E - 0x34), 'esi', 'edi');
      const r = regs(R, {});
      const c = caller(R, S, r);
      c.A(0x0074b770, M);
      m.w32(M, 0x00bfa5b4); m.w32(u32(M + 4), 0x00bfa5a8);
      r.edi = side; r.esi = p;
      m.w32(u32(E - 4), 0);
      c.A(0x005747b0, M, p, side);
      if (p !== 0) {
        saveReg(R, u32(S - 4), 'ebx');
        c.esp = u32(S - 4);
        for (const who of [() => c.X(p, 0x90), () => c.A(0x00723c90, p)]) {
          if (who() === 0) continue;
          h('b605');
          const part = r.ebx = c.A(PART, null, m.u8(0x00d0d30e));
          c.A(0x0064fd50, part, M, c.under([0], who), 0);
        }
      }
      m.w8(u32(side + 0xe5), m.u8(u32(side + 0xe5)) - 1);
    } finally { done(); }
  });
  // 00405e40 (thiscall on a list of pointers): its destructor
  def(0x00405e40, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: 0 }));
    for (const vt of [0x00ab62c4, 0x00ab5f4c]) {
      m.w32(t, vt);
      const x = m.u32(u32(t + 4));
      if (x !== 0) { c.A(FREE, null, x); m.w32(u32(t + 4), 0); }
      m.w16(u32(t + 8), 0);
      if (vt === 0x00ab62c4) m.w16(u32(t + 0xc), 0);
    }
  });

  // ---- a career that may end -----------------------------------------------------------

  // 007a6630 (thiscall on a competition or nation): the day its season
  // starts (+0xa of its season's +0x28; without one the 21st of the month 5)
  def(0x007a6630, 0, 'u16', (R, t) => {
    const m = R.m, E = R.sp, D = u32(E - 8);
    t = u32(t);
    const c = caller(R, D, regs(R, {}));
    const s = c.X(t, 0x20, 1);
    const x = s === 0 ? 0 : m.u32(u32(s + 0x28));
    if (x !== 0) { h('6645'); return lo16(x, m.u16(u32(x + 0xa))); }
    h('664d');
    m.w32(D, DATE_VT);
    const y = m.u16(DATE + 6);
    c.A(0x009773e0, D, 0x15, 5, y, 0);
    return lo16(c.r.eax, m.u16(u32(D + 4)));
  });
  // 0040d3b0 (thiscall on a date; a day, a month, a year, a mark; ret 0x10):
  // set (009773e0)
  def(0x0040d3b0, 4, 'u32', (R, t, a, b, y, k) => {
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    R.m.w32(t, DATE_VT);
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x009773e0, t, a, b, y, k);
    return t;
  });
  // 006602e0 (thiscall on the regeneration manager; a person; ret 4): his
  // entry in its first two lists taken out, his mark +0x10 bit 0 cleared
  def(0x006602e0, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'ebx', 'ebp');
    if (p === 0) return;                                                    // untested
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: p });
    const c = caller(R, u32(E - 0x10), r);
    for (const k of [0xc, 0x1c]) {
      const list = u32(t + k);
      r.edi = 0;
      for (let i = 0; i < m.i16(u32(list + 8)); r.edi = ++i) {
        r.esi = list;
        if (c.X(list, 0x24, i) === 0 || m.u32(c.X(list, 0x24, i)) !== m.u32(u32(p + 8))) continue;
        h('02e0:' + k);
        c.X(list, 0x10, i, 1, 1);
        break;
      }
    }
    m.w8(u32(p + 0x10), m.u8(u32(p + 0x10)) & 0xfe);
  });
  // 00662a80 (thiscall on the regeneration manager; a person, how long he is
  // out; ret 8): an entry for him in its first list: the day he may be told,
  // up to half of that ahead
  def(0x00662a80, 2, 'none', (R, t, p, days) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), D = u32(S + 0x14), D2 = u32(S + 0x1c), state = u32(E - 4);
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a6a3c3);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi');
      m.w32(u32(S + 0x10), t);
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(state, 0);
      if (p === 0) return;                                                  // untested
      saveReg(R, S, 'edi');
      const n = i16(days);
      const r = regs(R, { ebx: t, ebp: 0, esi: p });
      r.edi = lo16(r.edi, n);
      const c = caller(R, S, r);
      if (n < 0 || c.A(0x00722030, p) === 0) return;                        // untested
      let e = c.A(NEW, null, 0x20);
      m.w32(u32(E + 8), e);
      m.w8(state, 1);
      if (e !== 0) e = r.ebp = c.A(0x0065ed40, e);
      m.w8(state, 0);
      if (e === 0) return;                                                  // untested
      if ((m.u8(u32(p + 0x10)) & 1) !== 0) { h('2b18'); c.A(0x006602e0, t, p); }
      m.w32(e, m.u32(u32(p + 8)));
      const club = () => c.X(p, 0x90), nat = () => c.X(p, 0x60);
      m.w32(u32(e + 4), club() !== 0 ? m.u32(u32(club() + 8)) : NONE);
      const day = u32(e + 0x10);
      const put = (to, x) => { m.w16(u32(to + 4), m.u16(u32(x + 4))); m.w16(u32(to + 6), m.u16(u32(x + 6))); };
      r.edi = lo16((R.regs || {}).edi || 0, n);
      const x = c.A(0x00995c20, DATE, D2, c.A(RAND, RNG, n >> 1));
      r.edi = day;
      put(day, x);
      // the season's first day after that one, a few days more
      const season = (year, k, more) => {
        r.ebx = lo16(r.ebx, year);
        const v = c.A(0x007a6630, nat());
        m.w32(D2, DATE_VT); m.w16(u32(D2 + 4), v); m.w16(u32(D2 + 6), year);
        m.w8(state, k);
        let w = i32(c.A(0x00975770, D2, day));
        m.w8(state, 0);
        if (w < 0) { h('2bf1'); w += 0x16d; }
        put(D, c.A(0x009761a0, day, w));
        put(D, c.A(0x009761a0, D, c.A(RAND, RNG, more)));
      };
      if (club() !== 0 && m.u32(u32(club() + 0x1c)) !== 0 && nat() !== 0) {
        h('2bb2');
        season(m.u16(DATE + 6), 2, 0xf);
        const last = () => c.A(0x007a73c0, m.u32(u32(club() + 0x1c)), D2);
        if (c.a(0x00461390, D, last()) !== 0) { h('2c63'); put(D, last()); }
      } else if (nat() !== 0) {
        h('2ca0');
        season(m.u16(u32(e + 0x16)), 3, 0x14);
        const last = () => c.A(0x007a73c0, c.under([D2], nat), D2);
        if (c.a(0x00461390, D, last()) !== 0) { h('2d44'); put(D, last()); }
      } else {
        h('2d59');                                                          // untested
        put(D, c.A(0x0040d3b0, D2, 0x15, 5, (m.u16(u32(e + 0x16)) + 1) & 0xffff, 0));
      }
      if (c.a(0x00420d80, day, D) !== 0) { h('2d93'); m.w16(u32(D + 6), m.u16(u32(D + 6)) + 1); }
      if (m.u16(u32(e + 0x16)) < 0x7d0) {                                   // untested
        h('2da0');
        put(D, c.A(0x0040d3b0, D2, 0x15, 5, (m.u16(DATE + 6) + 1) & 0xffff, 0));
      }
      m.w8(u32(e + 0x18), 4);
      m.w8(u32(p + 0x10), m.u8(u32(p + 0x10)) | 1);
      c.X(u32(t + 0xc), 4, e);
    } finally { done(); }
  });

  // ---- the prizes' and the appearances' counts --------------------------------------------

  // 005852f0 (thiscall on a message; a clause, a person's number of what; ret
  // 8): the clause's figures in it, told to both clubs
  def(0x005852f0, 2, 'none', (R, t, x, a) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    const part = c.A(PART, null, m.u8(0x00d0d30e));
    r.edi = x; r.ebx = part;
    const v = c.A(0x00796b40, x);
    m.w32(u32(t + 0x20), v);
    m.w32(u32(t + 0x24), a);
    m.w32(u32(t + 0x28), m.u32(u32(x + 8)));
    m.w32(u32(t + 0x2c), m.u32(u32(x + 0xc)));
    m.w8(u32(t + 0x30), m.u8(u32(x + 0x10)));
    m.w8(u32(t + 0x31), m.u8(u32(x + 0x12)));
    c.A(0x0064fe90, part, t, v, 0);
    c.A(0x0064fe90, part, t, m.u32(u32(t + 0x28)), 0);
  });
  // 006cacf0 (thiscall on the match-day manager; a player, a clause of his
  // move, his entry of the match, two marks, a club, his own club; ret
  // 0x1c): what the clause counts (+0x12: 1 for the country, 0 matches, 2
  // each match, 3 goals) one up (+0x11); at its number (+0x10) the sum is
  // paid (006ca200) and told (005852f0); al = 1 when the clause is done
  def(0x006cacf0, 7, 'u8', (R, t, q, x, pl, own, on, cl, his) => {
    const m = R.m, E = R.sp, S = u32(E - 0x84), M = u32(S + 0x10), state = u32(E - 4);
    t = u32(t); q = u32(q); x = u32(x); his = u32(his);
    const done = seh(R, E, 0x00a6ce60);
    try {
      save(R, u32(E - 0x74), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t });
      const c = caller(R, S, r);
      const n = () => m.u8(u32(x + 0x11)), need = () => m.u8(u32(x + 0x10));
      const up = k => m.w8(u32(x + 0x11), n() + k);
      const pay = k => {
        const tail = [k, 0, 1, 0];
        const p = c.under(tail, () => c.A(0x007ce5c0, vb(m, q, 4)));
        if (k === 8 || k === 4) r.edi = his;
        c.A(0x006ca200, t, m.u32(u32(x + 0xc)), his, m.u32(u32(x + 8)), p, ...tail);
      };
      const tell = M_ => { c.A(0x005852f0, M_, x, his); return 1; };
      if ((own & 0xff) !== 0) {
        r.esi = x;
        if (m.u8(u32(x + 0x12)) !== 1) return 0;
        up(1);
        if (n() !== need()) return 0;
        h('ad3c');
        c.A(0x0074b770, M);
        m.w32(M, 0x00bfa854); m.w32(u32(M + 4), 0x00bfa848);
        m.w32(state, 0);
        pay(8);
        return tell(M);
      }
      if ((on & 0xff) === 0) return 0;
      r.edi = q;
      if (c.x(q, 0x68) !== 0) return 0;
      r.esi = x;
      const kind = m.u8(u32(x + 0x12));
      if (kind === 0) {
        up(1);
        if (n() === need()) {
          h('add3');
          c.A(0x00649e10, M);
          m.w32(state, 1);
          pay(4);
          return tell(M);
        }
      }
      r.ebp = his;
      if (kind === 2) {
        h('ae43');
        up(1);
        pay(0x20);
        if (n() === need()) {
          h('ae7b');
          c.A(0x00649e10, M);
          m.w32(state, 2);
          return tell(M);
        }
      }
      if (m.u8(u32(x + 0x12)) !== 3) return 0;
      const goals = m.u8(u32(pl + 0xe));
      if (goals === 0) return 0;
      up(goals);
      if (i8(n()) < i8(need())) { h('aed4'); return 0; }
      h('aed6');
      const M2 = u32(S + 0x44);
      c.A(0x00649e10, M2);
      m.w32(state, 3);
      pay(0x10);
      return tell(M2);
    } finally { done(); }
  });

  // ---- a person's new season in the histories ------------------------------------------------

  // 007ca360 (thiscall on a history; a figure 0 .. 0x1b, a table 0 .. 5, a
  // value; ret 0xc): kept (007c8650), its table made when there is none
  def(0x007ca360, 3, 'u8', (R, t, k, j, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (i8(j) < 0 || i8(j) >= 6) { h('a3cc'); return 0; }                   // untested
    saveReg(R, u32(E - 4), 'ebx');
    if (i8(k) < 0 || i8(k) >= 0x1c) { h('a3c6'); return 0; }                // untested
    saveReg(R, u32(E - 8), 'esi');
    const p = u32(t + 4 * i8(j) + 0xc);
    const c = caller(R, u32(E - 8), regs(R, { ebx: k, esi: p }));
    if (m.u32(p) === 0) {
      h('a387');
      const x = c.A(NEW, null, 0x3c);
      m.w32(p, x !== 0 ? c.A(0x007c9740, x) : 0);
    }
    return c.A(0x007c8650, m.u32(p), k, v);
  });
  def(0x007c8650, 2, 'u8', (R, t, k, v) => {
    k = i8(k);
    if (k < 0 || k >= 0x1c) return lo(k, 0);                                // untested
    R.m.w16(u32(t + 2 * k + 4), v);
    return lo(k, 1);
  });
  // 007cb160 (thiscall on the histories; one of the staff; ret 4): a new
  // history for him (007ca740), in the list and at his +0x3c
  def(0x007cb160, 1, 'none', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a7a64b);
    try {
      save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: t, esi: 0, edi: s });
      const c = caller(R, u32(E - 0x18), r);
      if (s === 0) return no(0x007cb184);
      let x = c.A(NEW, null, 0x2c);
      m.w32(u32(E + 4), x);
      m.w32(u32(E - 4), 0);
      if (x !== 0) x = r.esi = c.A(0x007ca740, x, s);
      m.w32(u32(E - 4), NONE);
      c.X(m.u32(t), 4, x);
      m.w32(u32(s + 0x3c), x);
    } finally { done(); }
  });

  // ---- bodies of ports in game-day-sm1.js ----------------------------------------------------

  // 0080e3f7: he is in a side that goes on to play while he is out: out of
  // it (vf +0x30 of its squad), and his place told (a human's side) or
  // filled (0080d2c0). S: 0080e380's frame
  function hurt(R, c, t, s, side, S, E) {
    const m = R.m, r = c.r, p = () => vb(m, s, 4);
    h('e3f7');
    if (later(m, c.A(0x009762d0, u32(side + 0xd8), m.u32(u32(E + 0xc)))) || c.a(0x0080bb60, t, side) !== 0) return;
    h('e443');
    const team = r.ebx = m.u32(u32(c.X(p(), 0x84) + 0x1c));
    c.A(0x006a6e90, r.ebp, team, c.under([u32(-0xa)], () => c.A(0x007220f0, p())), u32(-0xa));
    r.ebx = p();
    c.X(m.u32(u32(c.X(p(), 0x84) + 0x1c)), 0x30, p(), 1, 0, 1, 1);
    const n = m.u8(u32(side + 0xe5)) + 1;
    r.ebx = lo(r.ebx, n);
    m.w8(u32(side + 0xe5), n);
    if (c.a(0x0074ecf0, side, 1) !== 0) {
      h('e4bb');
      const M = u32(S + 0x18);
      c.A(0x006492a0, M);
      m.w32(u32(E - 4), 0);
      const k = c.A(0x0080b840, t, s);
      c.A(0x00574600, M, s, side, m.u32(u32(E + 8)), k);
      c.A(0x0064fd50, m.u32(u32(S + 0x14)), M, side, 0);
    } else {
      h('e50d');
      r.esi = t;
      c.A(0x0080d2c0, t, side, c.A(0x0080b840, t, s));
    }
  }

  // the date (day, year) at a against the one at b: after it, the same
  const after = (m, a, b) => m.u16(u32(a + 2)) > m.u16(u32(b + 2)) || (m.u16(u32(a + 2)) === m.u16(u32(b + 2)) && m.i16(u32(a)) > m.i16(u32(b)));
  const same = (m, a, b) => m.u32(u32(a)) === m.u32(u32(b));
  // the person of a number, 0 for -1 or one too high
  const who = (c, m, id) => (id === NONE ? 0 : person(c, m, id));

  // 0066ba95 .. 0066bcf9 (in 0066ba30, frame S): the entries of the second
  // list up to the day; each one of the day itself decided by 006682a0, or
  // his club told he may give up; all of them taken out
  function due(R, c, t, date, S, E) {
    const m = R.m, r = c.r, w = (o, v) => m.w32(u32(S + o), v), state = u32(E - 4), FLAGS = 0x00d53098, GEN = 0x00d526c0;
    const list = u32(t + 0x1c), L = u32(S + 0x28);
    for (let i = 0; i < m.i16(u32(t + 0x24)); w(0x18, ++i)) {
      r.edi = i; r.esi = 0;
      const e = r.ebx = c.X(list, 0x24, i);
      if (e === 0) { h('bcbc'); continue; }                                 // untested
      const p = r.esi = who(c, m, m.u32(e));
      if (p === 0) continue;                                                // untested
      if (after(m, u32(e + 0xc), u32(date + 4))) break;
      if (same(m, u32(e + 0xc), u32(date + 4)) && c.a(0x006682a0, t, e, i) === 0) {
        h('bb44');
        m.w8(u32(p + 0x10), m.u8(u32(p + 0x10)) & 0xfe);
        if (c.X(p, 0x90) === 0) { h('bb54'); break; }
        if ((m.u8(FLAGS) & 1) === 0) {
          h('bb63');
          m.w32(FLAGS, m.u32(FLAGS) | 1);
          m.w8(state, 1);
          m.w32(0x00d53094, c.A(PART, null, m.u8(0x00d0d30e)));
          m.w8(state, 0);
        }
        let x = c.A(NEW, null, 0x14);
        if (x === 0) break;                                                 // untested
        x = r.edi = c.A(0x0065f0b0, x);
        if ((m.u8(FLAGS) & 2) === 0) {
          h('bbb5');
          m.w32(FLAGS, m.u32(FLAGS) | 2);
          m.w8(state, 2);
          c.A(0x00982870, GEN);
          m.w32(u32(S - 4), 0x00aaf420); m.w32(u32(S - 8), 0x0066bbd5);
          m.u32(0x00f94ea8);            // 00a40140 atexit: the stand-in of game-util.js
          m.w8(state, 0);
        }
        const a = r.ebp = u32(i8(c.X(p, 0x16c))), b = i8(c.X(p, 0x174));
        // the range goes by value: three words
        m.w32(u32(S - 8), b);
        m.w32(u32(S + 0x24), u32(S - 0xc));
        c.A(0x00982980, GEN, 0x00add728, b, a);
        const M = u32(S + 0x38);
        c.A(0x00649180, M);
        m.w8(u32(x + 0x10), 1);
        m.w16(u32(x + 0xe), m.u16(DATE + 6));
        m.w16(u32(x + 0xc), m.u16(DATE + 4));
        m.w8(state, 3);
        m.w32(u32(x + 4), m.u32(u32(p + 8)));
        c.A(0x00578350, M, x, GEN);
        c.A(0x0064fd50, m.u32(0x00d53094), M, c.under([0], () => c.X(p, 0x90)), 0);
        r.edi = i; r.ebp = t;
        m.w8(state, 0);
        w(0x44, DATE_VT); w(0x3c, 0x00ab5e84); w(0x38, 0x00ab534c);
      }
      if (m.i16(u32(S + 0x14)) < 0) w(0x14, i);
      if (i > m.i16(u32(S + 0x10))) w(0x10, i);
      c.A(0x006ddf90, L, e);
    }
    if (m.i16(u32(L + 8)) > 0) { h('bcd3'); c.X(list, 0x14, m.u32(u32(S + 0x14)), m.u32(u32(S + 0x10)), 1); }
    if (m.u32(u32(L + 4)) !== 0) c.A(FREE, null, m.u32(u32(L + 4)));
  }
  def(0x0065f0b0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00bfcb2c);
    m.w32(u32(t + 8), DATE_VT);
    m.w16(u32(t + 0xe), 0x76c);
    m.w16(u32(t + 0xc), 0);
    return t;
  });
  // 00649180 (thiscall): a new message; 00578350 (an entry, -; ret 8): its
  // person and kind put in
  def(0x00649180, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bfa314);
    m.w32(u32(t + 4), 0x00bfa308);
    m.w32(u32(t + 0x20), 0);
    return t;
  });
  def(0x00578350, 2, 'none', (R, t, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: e }));
    m.w32(u32(t + 0x20), who(c, m, m.u32(u32(e + 4))));
    m.w8(u32(t + 0x24), m.u8(u32(e + 0x10)));
  });

  // 0066cfeb .. 0066d10e (in 0066cf90, whose frame is at E): the same for its
  // third list; the entries of the day: 0066bd10
  function due2(R, t, date, E) {
    const m = R.m, list = u32(t + 0x2c), at0 = o => u32(E - o);
    saveReg(R, at0(0x3c), 'esi');
    const r = regs(R, { ebx: 0, edi: 0 });
    r.ebp = lo16(r.ebp || 0, 0);
    const c = caller(R, at0(0x3c), r);
    m.w32(at0(0x20), list);
    let n = 0;
    for (let i = 0; i < m.i16(u32(t + 0x34)); r.edi = ++i) {
      const e = r.esi = c.X(list, 0x24, i);
      who(c, m, m.u32(e));
      if (after(m, u32(e + 0x18), u32(date + 4))) break;
      if (same(m, u32(e + 0x18), u32(date + 4))) { h('d080'); c.A(0x0066bd10, t, e, i); }
      if (m.i16(at0(0x28)) < 0) m.w32(at0(0x28), i);
      if (i > m.i16(at0(0x2c))) m.w32(at0(0x2c), i);
      const room = m.u16(at0(0x10));
      if (n === room) {
        m.w16(at0(0x10), room + 0x64);
        r.ebx = c.A(0x00401050, 0x00eecc70, r.ebx, i16(room + 0x64) << 2);
        m.w32(at0(0x18), r.ebx);
      }
      m.w32(u32(r.ebx + 4 * i16(n)), e);
      r.ebp = lo16(r.ebp, ++n);
      m.w16(at0(0x14), n);
    }
    c.esp = at0(0x38);
    r.esi = (R.regs || {}).esi;
    if (i16(n) > 0) { h('d0ef'); c.X(list, 0x14, m.u32(at0(0x28)), m.u32(at0(0x2c)), 1); }
    if (r.ebx !== 0) c.A(FREE, null, r.ebx);
  }

  // 008050d6 (in 008050c0): the seeds of the European competitions: the next
  // years' places given out on their days (007ff680, 008042a0; 007ff750)
  function seeding(R, t) {
    const m = R.m, E = R.sp, D = u32(E - 0xc);
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    const past = o => {                                                     // not after now, by the hour as well
      const y = m.u16(u32(o + 2)), Y = m.u16(DATE + 6);
      if (y !== Y) return y < Y;
      const d = m.i16(u32(o)), T = m.i16(DATE + 4);
      return d !== T ? d < T : m.i8(u32(o + 4)) <= m.i8(DATE + 8);
    };
    const next = (o, day) => {
      const x = c.A(0x00436900, D, 0, day, 5, (m.u16(u32(t + o + 2)) + 1) & 0xffff, 0);
      m.w16(u32(t + o + 2), m.u16(u32(x + 6)));
      m.w16(u32(t + o), m.u16(u32(x + 4)));
      m.w8(u32(t + o + 4), m.u8(u32(x + 8)));
    };
    if (past(u32(t + 0x1c))) {
      h('50fa');
      c.A(0x007ff680, t, 0);
      c.A(0x008042a0, t);
      next(0x1c, 0xf);
    }
    if (past(u32(t + 0x28))) {
      h('516d');
      const list = m.u32(u32(t + 0x34)), n = m.i16(u32(t + 0x38));
      if (list !== 0 && n >= 2) c.A(QSORT, null, list, n, 4, 0x007ff190);
      c.A(0x007ff750, t, 0);
      next(0x28, 0x1e);
    }
  }

  // ---- the seeds of the European competitions -------------------------------------------------

  // small ones: 0074eca0, 0074ec80, 0074ec90 (a team's place in a
  // competition), 0075b950, 0075cf70 (a nation's five years of points)
  def(0x0074eca0, 2, 'u32', (R, t, x, k) => { R.m.w32(u32(t + 0x90), x); R.m.w8(u32(t + 0x94), k); return u32(x); });
  def(0x0074ec80, 1, 'u32', (R, t, x) => { R.m.w32(u32(t + 0x88), x); return u32(x); });
  def(0x0074ec90, 1, 'u8', (R, t, k) => { R.m.w8(u32(t + 0x8c), k); return k & 0xff; });
  def(0x0075b950, 0, 'none', (R, t) => {
    const x = u32(t + 0xfc);
    saveReg(R, u32(R.sp - 4), 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: x }));
    c.X(x, 0x10, 0, 1, 1);
    c.X(x, 4, 0);
  });
  def(0x0075cf70, 1, 'none', (R, t, f) => {
    const n = R.m.u8(u32(t + 0x104));
    if (n === 0) { h('cf95'); return; }                                     // untested
    caller(R, R.sp, regs(R, {})).X(u32(t + 0xfc), 0xc, f, (n - 1) & 0xff, 1);
  });
  // the comparators: nations by their points (+0x10), high to low; clubs by
  // their nation, the round they come in at (+0x90's +0x60, +0x94), place
  def(0x007ff190, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, a = f32(m, m.u32(u32(pa)) + 0x10), b = f32(m, m.u32(u32(pb)) + 0x10);
    return a > b ? NONE : a < b ? 1 : 0;
  });
  def(0x008b7800, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    let d = m.u32(u32(m.u32(u32(a + 4)) + 8)) - m.u32(u32(m.u32(u32(b + 4)) + 8)) | 0;
    if (d !== 0) return u32(d);
    const pla = m.u16(u32(a + 8)), plb = m.u16(u32(b + 8));
    if (pla === 0xffff || plb === 0xffff) return 0;
    const ta = m.u32(a), tb = m.u32(b), ca = m.u32(u32(ta + 0x90)), cb = m.u32(u32(tb + 0x90));
    const round = x => (x !== 0 && m.u32(u32(x + 0x4c)) === 0 ? m.i16(u32(x + 0x60)) : -1);
    if ((d = round(cb) - round(ca)) !== 0) return u32(d);
    if (ca === cb && ca !== 0 && m.u32(u32(ca + 0x4c)) === 0 && (d = m.i8(u32(ta + 0x94)) - m.i8(u32(tb + 0x94))) !== 0) return u32(d);
    if ((d = m.i16(u32(b + 0xa)) - m.i16(u32(a + 0xa))) !== 0) return u32(d);
    if ((d = m.i8(u32(a + 0xc)) - m.i8(u32(b + 0xc))) !== 0) return u32(d);
    return u32(i16(plb) - i16(pla));                                        // (008b7834, 008b7847: each in the other's argument)
  });
  // 007ff680 (thiscall; a mark; ret 4): each nation's year of points begun
  // (its matches' points by its clubs), and the sum of its five (+0x10)
  def(0x007ff680, 1, 'none', (R, t, mark) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 0x10), 'edi');
    m.w32(u32(E - 4), t);
    if (m.i16(u32(t + 0x38)) <= 0) return;                                  // untested
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi');
    const list = u32(t + 0x30), r = regs(R, { ebp: list, edi: 0 });
    const c = caller(R, u32(E - 0x1c), r);
    for (let i = 0; i < m.i16(u32(t + 0x38)); r.edi = ++i) {
      const e = r.esi = c.X(list, 0x24, i);
      if ((mark & 0xff) === 0) {
        if (m.u16(DATE + 6) !== 0x7d3) {
          h('f6be');
          const k = m.u8(u32(e + 0x16));
          if (k !== 0) { m.w32(u32(E - 0xc), 2 * i8(k)); wf32(m, u32(E - 0xc), m.i16(u32(e + 0x14)) / (2 * i8(k))); } else m.w32(u32(E - 0xc), 0);
          c.A(0x0075cf70, m.u32(e), m.u32(u32(E - 0xc)));
        }
        c.A(0x0075b950, m.u32(e));
      }
      m.w32(u32(e + 0x10), 0);
      for (let k = 0; k < 5;) {
        r.ebx = lo(r.ebx, k);
        m.w8(u32(E - 8), k);
        wf32(m, u32(e + 0x10), V(R, u32(c.esp - 8), r, u32(m.u32(e) + 0xfc), 0x24, m.u32(u32(E - 8))) + f32(m, u32(e + 0x10)));
        k++;
      }
      r.ebx = lo(r.ebx, 5);
      m.w8(u32(E - 8), 5);
    }
  });
  // 007ff750 (thiscall; a mark; ret 4): the places of the nations in their
  // order: of the first cup (+4 .. +7), the second (+8, +9), the third
  // (+0xa .. +0xc)
  const FIRST = [[3, [2, 2, 0, 0]], [6, [2, 1, 0, 0]], [9, [1, 1, 0, 0]], [0xa, [1, 0, 1, 0]], [0xf, [0, 1, 1, 0]], [0x10, [0, 1, 0, 0]],
    [0x1c, [0, 0, 1, 0]], [0x7fff, [0, 0, 0, 1]]];
  const SECOND = [[6, [3, 0]], [8, [4, 0]], [0xf, [1, 1]], [0x12, [1, 2]], [0x15, [0, 3]], [0x30, [0, 2]], [0x33, [0, 1]], [0x7fff, [0, 0]]];
  const THIRD = [[8, [1, 1, 0]], [0xa, [0, 2, 0]], [0x12, [0, 0, 2]], [0x2b, [0, 0, 1]], [0x7fff, [0, 0, 0]]];
  // (in the first season; these take no place in the order)
  const THIRD1 = { 0x2fd: [0, 0, 0], 0x31f: [0, 0, 0], 0x301: [2, 1, 0], 0x303: [2, 1, 0], 0x307: [0, 0, 1] };
  def(0x007ff750, 1, 'none', (R, t, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0x78);
    t = u32(t);
    save(R, u32(E - 0x68), 'ebx', 'ebp', 'esi', 'edi');
    const marked = (mark & 0xff) !== 0;
    const r = regs(R, { ebx: 0, ebp: 0, edi: 0 });
    const c = caller(R, S, r);
    const pick = (T, n) => T.find(x => n < x[0])[1];
    let a = 0, b = 0, d = 0;
    for (let i = 0; i < m.i16(u32(t + 0x38)); i++) {
      const e = r.esi = c.X(u32(t + 0x30), 0x24, i);
      const id = c.X(m.u32(e), 8);
      const none = id === 0x2f4 || id === 0x2f1 || id === 0x318 || id === 0x30a;
      const f = none ? [0, 0, 0, 0] : pick(FIRST, a++);
      f.forEach((x, k) => m.w8(u32(e + 4 + k), x));
      r.edi = a;
      (id === 0x2f4 ? [0, 0] : pick(SECOND, b++)).forEach((x, k) => m.w8(u32(e + 8 + k), x));
      r.ebp = b;
      if (marked) {
        // the first season: by the nations themselves
        h('f9fd');
        const k = c.X(m.u32(e), 8);
        if (k === 0x2fc || k === 0x2fd || k === 0x301) m.w8(u32(e + 9), m.u8(u32(e + 9)) + 1);
      } else if (a === 3) m.w8(u32(e + 8), m.u8(u32(e + 8)) + 1);
      else if (a === 5 || a === 8) m.w8(u32(e + 9), m.u8(u32(e + 9)) + 1);
      const k3 = c.X(m.u32(e), 8);
      const own = k3 === 0x2f4 || k3 === 0x319 || k3 === 0x320 ? [0, 0, 0] : marked ? THIRD1[k3] : undefined;
      (own || pick(THIRD, d++)).forEach((x, k) => m.w8(u32(e + 0xa + k), x));
    }
  });
  // 008b77b0 (thiscall on an entry of 0x10 bytes; a team; ret 4)
  def(0x008b77b0, 1, 'u32', (R, t, q) => {
    const m = R.m;
    t = u32(t); q = u32(q);
    saveReg(R, u32(R.sp - 4), 'esi');
    m.w32(t, q);
    m.w32(u32(t + 4), caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074d2f0, q));
    m.w16(u32(t + 8), m.u16(u32(q + 0x48)));
    const x = m.u32(u32(q + 0x38));
    if (x !== 0) { h('77d2'); m.w16(u32(t + 0xa), m.u16(u32(x + 0x60))); m.w8(u32(t + 0xc), m.u8(u32(q + 0x3c))); } else {
      h('77e6');
      m.w16(u32(t + 0xa), 0xffff);
      m.w8(u32(t + 0xc), 0x7f);
    }
    return t;
  });
  // 007ff580 (thiscall; a team, how many (a word), a competition, a kind, a
  // nation's entry; ret 0x14): a place given to the team, or (no team) to
  // the nation, by a new entry of the list +0x40
  def(0x007ff580, 5, 'u8', (R, t, q, n, comp, k, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); q = u32(q); n = u32(n); e = u32(e);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi');
    const r = regs(R, { ebp: t });
    const c = caller(R, u32(E - 0xc), r);
    if (q === 0) {
      h('f591');
      r.esi = e;
      const nat = m.u32(e);
      if (nat === 0 || m.u8(u32(nat + 0xbf)) === 0) return no(0x007ff5ea);
      const x = c.A(NEW, null, 0xc);
      if (x !== 0) { m.w32(x, comp); m.w8(u32(x + 4), k); m.w32(u32(x + 8), m.u32(e)); }
      c.X(u32(t + 0x40), 4, x);
      m.w8(u32(e + 0x1a), m.u8(u32(e + 0x1a)) + 1);
      m.w16(n, m.u16(n) + 1);
      return 1;
    }
    r.esi = q;
    if (m.u32(u32(q + 0x88)) !== 0) { h('f5fb'); return 0; }
    saveReg(R, u32(E - 0x10), 'edi');
    c.esp = u32(E - 0x10);
    c.A(0x0074ec80, q, comp);
    c.A(0x0074ec90, q, k);
    c.A(0x0074eca0, q, 0, 0);
    m.w16(n, m.u16(n) + 1);
    r.edi = e;
    if (e === 0) {
      h('f640');
      saveReg(R, u32(E - 0x14), 'ebx');
      c.esp = u32(E - 0x14);
      r.ebp = u32(t + 0x30);
      for (let i = r.ebx = 0; i < m.i16(u32(t + 0x38)); r.ebx = ++i) {
        e = c.X(u32(t + 0x30), 0x24, i);
        r.edi = e;
        if (m.u32(e) === c.A(0x0074d2f0, q)) break;
      }
    }
    m.w8(u32(e + 0x16), m.u8(u32(e + 0x16)) + 1);
    return 1;
  });
  // 008b7b50 (thiscall; a nation, how many to pass over, a mark, a
  // competition, a mark; ret 0x14): the nation's next team in the list +4
  // (sorted by 008b7800); with the first mark those placed already are
  // passed over, and those of a higher round
  def(0x008b7b50, 5, 'u32', (R, t, nat, skip, mark, comp, now) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), CMP = 0x008b7800, KEY = u32(S + 0x24);
    t = u32(t); nat = u32(nat); comp = u32(comp);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const list = u32(t + 4), r = regs(R, { ebx: nat, edi: list });
    const c = caller(R, S, r);
    m.w32(u32(S + 0x14), nat);
    m.w16(u32(S + 0x18), 0xffff);
    m.w32(KEY, u32(S + 0x10));
    let p = c.A(0x007cec30, list, KEY, CMP);
    // the one after p while it is of the nation
    const next = () => {
      const q = r.esi = u32(p + 4);
      if (q > u32(m.u32(u32(list + 4)) + 4 * m.i16(u32(list + 8)) - 4)) return 0;
      return c.A(CMP, null, KEY, q) !== 0 ? 0 : q;
    };
    while (p !== 0) {
      const x = r.ebp = m.u32(p), q = m.u32(x);
      if ((mark & 0xff) !== 0) {
        const at_ = m.u32(u32(q + 0x90));
        if (m.u32(u32(q + 0x88)) !== 0) { h('7ba7'); p = next(); continue; }
        if (at_ !== 0) {
          r.esi = comp;
          if (m.i16(u32(at_ + 0x60)) >= m.i16(u32(comp + 0x60)) && m.u8(u32(q + 0x94)) === 0xff) { h('7be6'); p = next(); continue; }
        }
      }
      if (m.i8(u32(E + 8)) > 0) {                                           // untested
        h('7c16');
        p = next();
        m.w8(u32(E + 8), m.u8(u32(E + 8)) - 1);
        continue;
      }
      if ((now & 0xff) !== 0 && m.u16(DATE + 6) !== 0x7d3 && m.u32(u32(q + 0x90)) !== comp && m.u8(u32(nat + 0xbf)) !== 0) {
        h('7c84');
        const s = () => c.X(nat, 0x20, 1);
        if (s() !== 0 && m.u32(u32(s() + 0x28)) !== 0) {
          h('7ca1');
          r.esi = lo16(r.esi, m.u16(DATE + 6));
          if (m.u16(DATE + 6) > m.u16(u32(m.u32(u32(s() + 0x28)) + 8))) return 0;
        }
      }
      return m.u32(x);
    }
    return 0;
  });
  // is a nation's season one of the summer (its first day before the month
  // 4 or its last after 7)? S: the frame; the places of the flags, of the
  // mark (0: no season), of the two dates
  function summer(c, m, e, S, flags, use, d1, d2, state) {
    const r = c.r, s = () => c.X(m.u32(e), 0x20, 1);
    const wf = v => { r.ebx = v; m.w32(u32(S + flags), v); };
    let al = 0;
    if (s() === 0 || m.u8(u32(s() + 0x14)) === 0) { h('sum:0'); m.w8(u32(S + use), 0); } else {
      m.w8(u32(S + use), 1);
      if (m.u32(u32(s() + 0x28)) !== 0) {
        const d = x => c.A(0x004028d0, c.under([u32(S + x)], s), u32(S + x));
        const x = d(d1);
        m.w32(state, 0);
        wf(r.ebx | 1);
        if (i8(c.A(0x00976160, x)) < 4) al = 1; else {
          const y = d(d2);
          m.w32(state, 1);
          wf(r.ebx | 2);
          if (i8(c.A(0x00976160, y)) > 7) al = 1;
        }
        h('sum:' + al);
      }
    }
    if ((r.ebx & 2) !== 0) { wf(r.ebx & ~2); m.w32(u32(S + d2), DATE_VT); }
    m.w32(state, NONE);
    if ((r.ebx & 1) !== 0) { wf(r.ebx & ~1); m.w32(u32(S + d1), DATE_VT); }
    if (al !== 0) m.w8(u32(S + use), 0);
  }
  // 008005b0, 00800890, 00803840 (thiscall): the teams of the three cups,
  // nation by nation: by the places it has at each round (+4, +8, +0xa of
  // its entry) as long as the round has any (the numbers below); a place
  // without a team goes to the next round
  const CUPS = [
    { fn: 0x008005b0, handler: 0x00a7d742, size: 0x44, id: 0x0013db92, room: [0x10, 0x12, 0x12, 0x14], at: 4,
      flags: 0x1c, use: 0x20, d1: 0x48, d2: 0x40, got: 0x24, holder: 0x30, count: 0x34, i: 0x28, b: 0x38, me: 0x3c, comp: 0x2c, done: 0x17 },
    { fn: 0x00800890, handler: 0x00a7d782, size: 0x44, id: 0x0013db94, room: [0x24, 0x52], at: 8,
      flags: 0x20, use: 0x24, d1: 0x48, d2: 0x40, got: 0x1c, holder: 0x2c, count: 0x30, i: 0x28, b: 0x34, me: 0x3c, comp: 0, done: 0x17 },
    { fn: 0x00803840, handler: 0x00a7d952, size: 0x3c, id: 0x0013db96, room: [8, 0xb, 0x2a], at: 0xa,
      flags: 0x1c, use: 0x20, d1: 0x40, d2: 0x38, got: 0x18, holder: 0, count: 0x34, i: 0x28, b: 0x24, me: 0x30, comp: 0x2c, done: 0x13 }];
  for (const K of CUPS) {
    def(K.fn, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0xc - K.size - 0x10), state = u32(A - 4), n = K.room.length;
      const third = K.fn === 0x00803840, second = K.fn === 0x00800890;
      t = u32(t);
      saveReg(R, u32(E - 4), 'ebp');
      const done = seh(R, A, K.handler);
      try {
        save(R, u32(A - 0xc - K.size), 'ebx', 'ebp', 'esi', 'edi');
        m.w32(u32(S + 8), u32(E - 4));                                    // (the ebp pushed there is the frame's)
        const r = regs(R, { ebx: 0, ebp: t, esi: 0 });
        const c = caller(R, S, r);
        const w = (o, v) => m.w32(u32(S + o), v), wb = (o, v) => m.w8(u32(S + o), v), b = o => m.u8(u32(S + o)), d = o => m.u32(u32(S + o));
        w(K.flags, 0);
        w(K.me, t);
        w(K.count, 0);
        if (K.holder) w(K.holder, 0);
        K.room.forEach((v, i) => wb(0x18 - (third ? 4 : 0) + i, v));
        const room = 0x18 - (third ? 4 : 0);
        if (third) {
          r.edi = 0;
          if (m.u16(DATE + 6) === 0x7d3) { h('388e'); if (c.a(0x00802990, t) !== 0) return; }
        }
        const comp = c.A(0x00404230, m.u32(0x00d54ee0), K.id);
        if (K.comp) w(K.comp, comp);
        r.edi = comp;
        if (!third) {
          // last year's winner first
          const x = m.u32(u32(comp + 0x10)), q = x === 0 ? 0 : m.u32(u32(x + 0x18));
          r.esi = q;
          if (q !== 0 && c.a(0x007ff580, t, q, u32(S + K.count), comp, 0, 0) !== 0) {
            h('win' + n);
            if (second) { c.A(0x0074eca0, q, comp, NONE); c.A(0x0074ec80, q, 0); }
            wb(room, K.room[0] - 1);
            w(K.holder, c.A(0x0074d2f0, q));
          }
        }
        w(K.i, 0);
        for (let i = 0; i < m.i16(u32(t + 0x38)); w(K.i, ++i)) {
          r.ebx = d(K.flags);
          if (third) r.edi = 0;
          const e = r.esi = c.X(u32(t + 0x30), 0x24, i), nat = m.u32(e);
          const places = k => u32(e + K.at + k);
          summer(c, m, e, S, K.flags, K.use, K.d1, K.d2, state);
          for (let k = 0; k < (third ? 3 : n); k++) wb(K.got + k, 0);
          wb(K.done, 0);
          if (K.holder && d(K.holder) === nat) {
            h('holder' + n);
            let k = n - 1;
            while (k >= 0 && m.u8(places(k)) === 0) k--;
            if (k >= 0) m.w8(places(k), m.u8(places(k)) - 1);
            m.w8(places(0), m.u8(places(0)) + 1);
            wb(K.got, 1);
          }
          if (!second) r.edi = d(K.use);
          for (;;) {
            let again = false;
            for (let k = 0; k < n; k++) {
              r.ebx = lo(r.ebx, k);
              if (!third) wb(K.b, k);
              const cnt = m.u8(places(k));
              if (i8(b(K.got + k)) >= i8(cnt)) {
                if (k === n - 1) wb(K.done, 1);
                continue;
              }
              if (b(room + k) === 0) {
                // the round is full: a place in the next one instead
                h('next' + n);
                if (k + 1 < n) m.w8(places(k + 1), m.u8(places(k + 1)) + 1);
                m.w8(places(k), cnt - 1);
                continue;
              }
              if (third) wb(K.b, k);
              const q = c.A(0x008b7b50, t, nat, 0, 1, comp, d(K.use));
              const ok = c.a(0x007ff580, t, q, u32(S + K.count), comp, d(K.b), e) !== 0;
              if (ok) wb(room + k, b(room + k) - 1);
              if (!ok && !third) { h('none' + n); continue; }
              wb(K.got + k, b(K.got + k) + 1);
              again = true;
              break;
            }
            if (third && !again) wb(K.b, n);
            if (b(K.done) !== 0) break;
          }
        }
        if (second) {
          const D = u32(S + 0x34);
          m.w32(D, DATE_VT);
          c.A(0x009773e0, D, 1, 7, 0x7d0, 0);
          m.w16(u32(comp + 0x94), m.u16(u32(D + 4)));
          m.w8(u32(comp + 0x96), 0);
        } else c.X(comp, 0x118, NONE);
      } finally { done(); }
    });
  }
  // 008042a0 (thiscall): the year's seeds: every team without a competition
  // cleared, the others in the list +4 in their order; the nations' counts;
  // then the three cups' teams
  def(0x008042a0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t);
    const done = seh(R, E, 0x00a7da3b);
    try {
      save(R, u32(E - 0x14), 'ebx', 'ebp');
      const G = m.u32(CLUBS2), all = () => m.u32(G);
      m.w32(u32(S + 0x10), t);
      save(R, u32(E - 0x1c), 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: G, edi: 0 });
      const c = caller(R, S, r);
      const list = u32(t + 4);
      for (let i = 0; i < m.i32(u32(all() + 8)); r.edi = ++i) {
        const club = r.esi = c.X(all(), 0x24, i);
        const g = m.u32(u32(club + 0x9c)), first = () => (m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
        if (g === 0) {
          if (m.u8(u32(club + 0x60)) === 0) continue;                       // untested
          h('42fd');
          const q = r.esi = first();
          c.A(0x0074eca0, q, 0, 0);
          c.A(0x0074ec80, q, 0);
          continue;
        }
        const x = m.u32(u32(g + 0x88));
        if (x === 0 || c.X(x, 8) !== 3) continue;
        h('4338');
        const q = r.esi = first();
        const n = c.A(NEW, null, 0x10);
        m.w32(u32(S + 0x14), n);
        m.w32(u32(E - 4), 0);
        const y = n !== 0 ? c.A(0x008b77b0, n, q) : 0;
        m.w32(u32(E - 4), NONE);
        c.X(list, 4, y);
      }
      r.ebp = list;
      const base = m.u32(u32(t + 8)), cnt = m.i16(u32(t + 0xc));
      if (base !== 0 && cnt >= 2) c.A(QSORT, null, base, cnt, 4, 0x008b7800);
      r.edi = u32(t + 0x30); r.esi = 0;
      for (let i = 0; i < m.i16(u32(t + 0x38)); r.esi = ++i) {
        const e = c.X(u32(t + 0x30), 0x24, i);
        m.w8(u32(e + 0x16), 0);
        m.w16(u32(e + 0x14), 0);
      }
      c.A(0x008005b0, t);
      r.edi = t;
      c.A(0x00800890, t);
      c.A(0x00803840, t);
      if (m.u16(DATE + 6) === 0x7d3) {
        h('4410');
        r.esi = 0;
        for (let i = 0; i < m.i16(u32(t + 0xc)); r.esi = ++i) {
          const x = m.u32(c.X(list, 0x24, i));
          if (m.u32(u32(x + 0x90)) !== 0) c.A(0x0074eca0, x, 0, 0);
        }
      }
      c.X(list, 0x18, 1, 1);
    } finally { done(); }
  });

  // ---- names in a message, and league tables ---------------------------------------------

  // 0075e880: the count at 00d2245c
  def(0x0075e880, 0, 'u32', R => R.m.u32(0x00d2245c));
  // 0075ce60 (thiscall on a stadium; the string to fill, a word; ret 8): the
  // word replaced: its own two are untested, the others by 00753c40
  def(0x0075ce60, 2, 'u8', (R, t, out, word) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); word = u32(word);
    save(R, E, 'ebx', 'esi', 'edi');
    const G = 0x00d55034, KEY = 0x00d22460, ALL = 0x00d2246c;
    const str = a => { let s = ''; for (let b; (b = m.u8(a)) !== 0; a = u32(a + 1)) s += String.fromCharCode(b); return s; };
    const key = str(KEY);
    if ((m.u8(G) & 1) === 0) { h('ce6e'); m.w32(G, m.u32(G) | 1); m.w8(0x00d55032, key.length); }
    const w = str(word);
    if (w.includes(str(ALL))) no(0x0075cea7);
    if (w.includes(key)) {
      // its own name (+0x70)
      h('cecb');
      if (((m.i8(u32(word + w.indexOf(key) + m.i8(0x00d55032))) - 0x31) >>> 0) <= 5) no(0x0075cede);
      caller(R, u32(E - 0xc), regs(R, { ebx: t + 0x70, esi: word, edi: m.u32(0x00ab5208) })).A(0x0097ab00, out, u32(t + 0x70));
      return 0;
    }
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: t, esi: word, edi: m.u32(0x00ab5208) }));
    return c.A(0x00753c40, t, out, word) & 0xff;
  });
  // 007e0c20 (thiscall on a table; a club's number; ret 4): its row
  def(0x007e0c20, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp;
    t = u32(t); id = u32(id);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: id });
    const c = caller(R, u32(E - 0xc), r);
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i < m.i8(u32(t + 0x20)); r.ebx = lo(r.ebx, ++i)) {
      const row = u32(m.u32(u32(t + 0x1c)) + i * 0x48);
      if (m.u32(row) !== 0 && c.X(m.u32(row), 8) === id) return u32(m.u32(u32(t + 0x1c)) + i * 0x48);
    }
    return 0;                                                               // untested
  });
  // 007e0a20 (thiscall on a table; a club, two more; ret 0xc): the club may
  // be there: by its row's +0x42 and the table's places up and down
  def(0x007e0a20, 3, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: m.u32(t) }));
    const row = c.X(t, 0x94, c.X(club, 8));
    if (row === 0) return 0;                                                // untested
    const k = m.i8(u32(row + 0x42));
    if (k === 0) return 1;
    const q = m.u32(u32(t + 0x24));
    if (k < m.i8(u32(q + 0x12)) + m.i8(u32(q + 0x11))) return 1;
    // (among the last ones: when there is a stage below)
    h('0a5e');                                                              // untested
    if (m.i8(u32(row + 0x43)) >= m.i8(u32(t + 0x20)) - m.i8(u32(q + 0x14)) - m.i8(u32(q + 0x13))) return 1;
    return m.u32(u32(c.X(t, 0x34) + 0x90)) !== 0 ? 1 : 0;
  });

  // small leaves
  def(0x00401670, 0, 'u8', () => 0xce);
  def(0x0076d7b0, 0, 'u8', (R, t) => R.m.u8(u32(t + 0x84)));
  def(0x007ce610, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x5f0)));
  def(0x007f1790, 0, 'u32', R => {
    const m = R.m;
    return m.u32(u32(m.u32(u32(caller(R, R.sp, regs(R, {})).A(PART, null, m.u8(0x00d0d30c)) + 8)) + 0x5f0));
  });
  // 007935e0 (thiscall on a nation; another; ret 4): both there and the same
  def(0x007935e0, 1, 'u8', (R, t, x) => (u32(t) !== 0 && u32(x) !== 0 && u32(t) === u32(x) ? 1 : 0));
  // 007b2120 (cdecl; a round's kind): the number of its kind of name
  def(0x007b2120, 1, 'u8', (R, _, k) => {
    k = i8(k);
    if (k < 0 || k === 16 || k === 17 || k === 20 || k > 22) return 5;      // untested
    if (k === 9) return 7;                                                  // untested
    if (k === 18) return 0xc;                                               // untested
    if (k === 19) return 0;                                                 // untested
    if (k === 21) return 4;                                                 // untested
    return 3;
  });
  // 007b4c00 (thiscall on a competition; a mark; ret 4): its +0x9c; with the
  // mark only one whose byte +0xc is set
  def(0x007b4c00, 1, 'u32', (R, t, k) => {
    const m = R.m, x = m.u32(u32(t + 0x9c));
    return x !== 0 && ((k & 0xff) === 0 || m.u8(u32(x + 0xc)) !== 0) ? x : 0;
  });
  // 0042a5e0 (thiscall on a byte list; a number; ret 4): that byte
  def(0x0042a5e0, 1, 'u8', (R, t, i) => {
    const m = R.m; i = i8(i);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x0042a5f9);
    return m.u8(u32(m.u32(u32(t + 4)) + i));
  });
  def(0x0046def0, 0, 'u8', (R, t) => R.m.u8(u32(R.m.u32(u32(t + 0x24)) + 0x24)));
  def(0x0046df00, 1, 'u8', (R, t, i) => V(R, R.sp, regs(R, {}), u32(R.m.u32(u32(t + 0x24)) + 0x1c), 0x24, i) & 0xff);
  def(0x007e1420, 0, 'u8', (R, t) => {
    const q = R.m.u32(u32(t + 0x24));
    return q !== 0 && R.m.u8(u32(q + 0x34)) === 1 ? 1 : 0;
  });
  def(0x007e0e30, 0, 'u32', (R, t) => { R.m.w8(u32(t), 0xff); R.m.w8(u32(t + 1), 1); return u32(t); });
  // 004018b0 (stdcall; an array, a size, a number, a constructor; ret 0x10):
  // the constructor on each
  def(0x004018b0, 4, 'none', (R, _, p, size, n, f) => {
    const E = R.sp;
    if (i32(n) <= 0) return;                                                // untested
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(f), ebp: u32(size), esi: u32(p), edi: u32(n) });
    const c = caller(R, u32(E - 0x10), r);
    for (; r.edi !== 0; r.edi = u32(r.edi - 1)) { c.A(f, r.esi); r.esi = u32(r.esi + r.ebp); }
  });

  // what a table's rows are ordered by, the kinds 0, 1 and 2: the goals'
  // difference, the goals, the matches won
  const TAB = 0x00d5550c;
  const figure = (m, row, k) => (k === 0 ? i16(m.u16(u32(row + 0x1a)) - m.u16(u32(row + 0x1c)))
    : k === 1 ? m.i16(u32(row + 0x1a)) : m.i8(u32(row + 0x16)));
  // 007e20d0 (cdecl, two rows): qsort's order of rows level on points
  // against each other
  def(0x007e20d0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    save(R, E, 'esi', 'edi');
    const r = regs(R, {});
    const c = caller(R, u32(E - 8), r);
    const o = c.x(m.u32(TAB), 0x74);
    r.esi = a; r.edi = b;
    const at0 = u32(i8(o) * 16 + 0x1e);
    const d = m.i16(u32(b + at0)) - m.i16(u32(a + at0));
    if (d !== 0) return u32(d);
    saveReg(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0xc);
    m.w8(u32(E + 4), 0);
    let n = i8(c.x(m.u32(TAB), 0x78));
    for (let i = 0; i < n;) {
      const k = i8(c.x(m.u32(TAB), 0x7c, m.u32(u32(E + 4))));
      r.ebx = lo(r.ebx, k);
      let v = 0;
      if (k === 0 || k === 1 || k === 2) { h('2140:' + k); v = figure(m, b, k) - figure(m, a, k); }
      else if (k === 6) { h('219c'); v = m.i8(u32(b + 0x47)) - m.i8(u32(a + 0x47)); }   // untested
      if (v !== 0) return u32(v);
      m.w8(u32(E + 4), ++i);
      r.ebx = lo(r.ebx, i);
      n = i8(c.x(m.u32(TAB), 0x78));
    }
    return 0;
  });
  // 007e22d0 (cdecl, two rows): qsort's order of the whole table
  def(0x007e22d0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    const done = seh(R, E, 0x00a7bdf0);
    try {
      save(R, u32(E - 0x24), 'ebp', 'esi', 'edi');
      const r = regs(R, {});
      const c = caller(R, u32(E - 0x30), r);
      const o = u32(i8(c.x(m.u32(TAB), 0x74)) * 16);
      r.ebp = b; r.edi = a; r.esi = o;
      const d = m.i16(u32(b + o + 0x1e)) - m.i16(u32(a + o + 0x1e));
      if (d !== 0) return u32(d);
      m.w8(u32(E + 8), 0);
      let n = i8(c.x(m.u32(TAB), 0x78));
      for (let i = 0; i < n;) {
        const k = i8(c.x(m.u32(TAB), 0x7c, m.u32(u32(E + 8))));
        let v = 0;
        if (k === 0 || k === 1 || k === 2) { h('237d:' + k); v = figure(m, u32(b + o), k) - figure(m, u32(a + o), k); }
        else if (k === 6) { h('2350'); v = m.i8(u32(b + 0x47)) - m.i8(u32(a + 0x47)); }   // untested
        else if (k === 3) { h('2363'); v = m.i8(u32(b + 0x46)) - m.i8(u32(a + 0x46)); }   // untested
        else if (k === 5) { h('2371'); v = m.i16(u32(b + 0x3a)) - m.i16(u32(a + 0x3a)); } // untested
        if (v !== 0) return u32(v);
        m.w8(u32(E + 8), ++i);
        n = i8(c.x(m.u32(TAB), 0x78));
      }
      if (m.u32(a) === 0 || m.u32(b) === 0) return 0;                       // untested
      // by name
      h('2412');
      return byName(R, c, r, a, b, u32(E - 0x18), u32(E - 0x24), 0x0097cd70, u32(E - 4));
    } finally { done(); }
  });
  // 007e4070 (cdecl; the rows, how many): the rows level on points ordered
  // by the matches among them: their +0x46 numbered downwards, the same for
  // rows nothing parts
  // the names of two rows' clubs, two strings on the stack compared
  function byName(R, c, r, a, b, A, B, make, state, row = 0) {
    const m = R.m, add = (s, row) => { const x = m.u32(row); c.A(0x00979650, s, 1, x !== 0 ? u32(x + 0xc) : 0, NONE); };
    c.A(make, A, 0x00ae2ac4);
    if (row === 0) r.esi = 0x00ab53f8;
    if (make === 0x0097cd70) m.w32(A, 0x00ab53f8);
    m.w32(state, row);
    c.A(make, B, 0x00ae2ac4);
    if (make === 0x0097cd70) m.w32(B, 0x00ab53f8);
    m.w8(state, row + 1);
    if (make !== 0x0097cd70 || row !== 0) r.esi = m.u32(a);
    add(A, a);
    if (make !== 0x0097cd70 || row !== 0) r.edi = m.u32(b);
    add(B, b);
    const v = r.esi = c.A(0x0097a3d0, A, B);
    m.w8(state, row);
    c.A(0x00401290, B);
    m.w32(state, NONE);
    c.A(0x00401290, A);
    return v;
  }
  // 007e2200 (cdecl; two rows): the first is before the second by the points
  // alone, or neither has played
  def(0x007e2200, 2, 'u8', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    save(R, E, 'ebp', 'edi');
    const o = u32(i8(caller(R, u32(E - 8), regs(R, {})).x(m.u32(TAB), 0x74)) * 16);
    if (m.i16(u32(o + b + 0x1e)) !== m.i16(u32(o + a + 0x1e))) return 1;
    if (m.u8(u32(o + a + 0x14)) === 0 && m.u8(u32(o + b + 0x14)) === 0) return 1;
    h('223e');
    save(R, u32(E - 8), 'ebx', 'esi');
    const r = regs(R, { edi: a, ebp: b }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    // the games between the two: is a ahead of b in them
    const last = () => i8(c.x(m.u32(TAB), 0x80)) - 1;
    let n = last();
    for (let i = 0; i < n; n = last()) {
      const g = r.esi = i * 16;
      if (m.u32(u32(m.u32(u32(a + 0xc)) + g)) === m.u32(b)) {
        const p = u32(m.u32(u32(a + 0xc)) + i * 16);
        if (p === 0) return 1;
        if (m.i8(u32(p + 6)) !== m.i8(u32(p + 8))) return 0;
        return m.i16(u32(p + 0xa)) === m.i16(u32(p + 0xc)) ? 1 : 0;
      }
      r.ebx = lo(r.ebx, ++i);
      r.esi = i;
    }
    return 1;
  });
  // 007e2510 (qsort's comparator; two rows): where nobody has played, by name
  def(0x007e2510, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    const done = seh(R, E, 0x00a7be20);
    try {
      save(R, u32(E - 0x3c), 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, u32(E - 0x44), r);
      const o = u32(i8(c.x(m.u32(TAB), 0x74)) * 16);
      r.esi = a;
      if (m.u32(a) === 0) return 0;                                         // untested
      r.edi = b;
      if (m.u32(b) === 0) return 0;                                         // untested
      if (m.u16(u32(o + a + 0x1e)) !== m.u16(u32(o + b + 0x1e))) { h('2564'); return u32(m.i16(u32(o + b + 0x1e)) - m.i16(u32(o + a + 0x1e))); }
      if (m.u8(u32(o + a + 0x14)) !== 0 || m.u8(u32(o + b + 0x14)) !== 0) {
        h('2636');
        const d = m.i8(u32(b + 0x46)) - m.i8(u32(a + 0x46));
        if (d !== 0) return u32(d);
        return byName(R, c, r, a, b, u32(E - 0x30), u32(E - 0x3c), 0x0097cd70, u32(E - 4), 2);
      }
      return byName(R, c, r, a, b, u32(E - 0x18), u32(E - 0x24), 0x00401270, u32(E - 4));
    } finally { done(); }
  });
  def(0x007e4070, 2, 'none', (R, _, rows, num) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), G = 0x48;
    rows = u32(rows);
    const n = i8(num);
    const done = seh(R, E, 0x00a7c53b);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {});
      r.ebx = lo(r.ebx, n);
      const c = caller(R, S, r);
      m.w8(u32(S + 0x11), n);
      const o = c.x(m.u32(TAB), 0x74);
      m.w8(u32(S + 0x13), o);
      m.w32(u32(S + 0x1c), n);
      r.edi = u32(n);
      const p = c.A(NEW, null, u32(n * G + 4));
      m.w32(u32(S + 0x20), p);
      m.w32(u32(E - 4), 0);
      if (p === 0) no(0x007e40e9);
      const T = r.esi = u32(p + 4);
      m.w32(p, n);
      c.A(0x00a400ac, null, T, G, n, 0x007e1450, 0x007e14c0);
      m.w32(u32(S + 0x14), T);
      r.ebp = rows;
      m.w32(u32(E - 4), NONE);
      m.w8(u32(S + 0x10), 0);
      if (n > 0) {
        const pts = u32(i8(o) * 16 + 0x1e);
        m.w32(u32(S + 0x20), 0);
        for (let i = 0; i < n; i++) {
          const a = u32(rows + i * G), q = u32(T + i * G);
          m.w32(q, m.u32(a));
          m.w8(u32(S + 0x12), 0);
          m.w32(u32(S + 0x18), 0);
          for (let j = 0; j < n; j++) {
            const b = u32(rows + j * G);
            if (i !== j && m.u16(u32(a + pts)) === m.u16(u32(b + pts)) && n - 1 > 0) {
              const list = m.u32(u32(a + 0xc)), id = m.u32(b);
              let k = 0;
              while (k < n - 1 && m.u32(u32(list + k * 16)) !== id) k++;
              r.ebx = k === 0 ? u32(j * G) : u32(n - 1);
              if (k < n - 1) {
                h('4198');
                const x = u32(list + k * 16);
                const a8 = (to, from) => m.w8(u32(q + to), m.u8(u32(q + to)) + m.u8(u32(x + from)));
                const a16 = (to, from) => m.w16(u32(q + to), m.u16(u32(q + to)) + m.u16(u32(x + from)));
                a8(0x14, 4); a8(0x16, 6); a8(0x17, 7); a8(0x18, 8);
                a16(0x1a, 0xa); a16(0x1c, 0xc); a16(0x1e, 0xe);
              } else h('4196');
              r.ebx = lo(r.ebx, n);
            }
            m.w8(u32(S + 0x12), j + 1);
            m.w32(u32(S + 0x18), (j + 1) * G);
          }
          m.w8(u32(S + 0x10), i + 1);
          m.w32(u32(S + 0x20), (i + 1) * G);
        }
        r.esi = u32(rows - T);
      }
      c.A(QSORT, null, T, n, G, 0x007e20d0);
      if (n > 0) {
        m.w32(u32(E + 8), n);
        r.edi = 1;
        for (let i = 0; i < n; i++) {
          const q = r.esi = u32(T + i * G), id = m.u32(q);
          let k = 0;
          while (k < n && m.u32(u32(rows + k * G)) !== id) k++;
          if (k < n) m.w8(u32(rows + k * G + 0x46), m.u8(u32(S + 0x11)));
          if (r.edi < n && c.A(0x007e20d0, null, q, u32(q + G)) !== 0) { h('42ad'); m.w8(u32(S + 0x11), m.u8(u32(S + 0x11)) - 1); }
          m.w32(u32(E + 8), n - 1 - i);
          r.edi = i + 2;
        }
      }
      r.esi = p;
      c.A(0x00a3ffce, null, T, G, m.u32(p), 0x007e14c0);
      c.A(DELETE, null, p);
      // left below by the library's two (00a400ac, 00a3ffce): a later round
      // built there (00818220) has gaps that keep them, and 008176b0 copies it
      m.w32(u32(S - 0x14), 0x007e42dc); m.w32(u32(S - 0x20), 0x00c5b168); m.w32(u32(S - 0x2c), u32(E - 0xc));
    } finally { done(); }
  });
  // 007e2710 (qsort's comparator; two rows): by the place
  def(0x007e2710, 2, 'u32', (R, _, a, b) => u32(R.m.i8(u32(u32(a) + 4)) - R.m.i8(u32(u32(b) + 4))));   // untested
  // 007e7a90 (thiscall on a table; three marks and a word; ret 0x10): its
  // rows ordered by the rules' list +0x1c, and their places written
  def(0x007e7a90, 4, 'none', (R, t, a, b, d, dn) => {
    const m = R.m, E = R.sp, F = u32((E - 4) & ~7), S = u32(F - 0x60);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, u32(F - 0x54), 'ebx', 'esi', 'edi');
    let n = m.i8(u32(t + 0x20)), rows = m.u32(u32(t + 0x1c));
    const r = regs(R, { ebx: t, ebp: u32(E - 4), edi: rows });
    const c = caller(R, S, r);
    m.w8(u32(S + 0xf), 0); m.w8(u32(S + 0x14), n); m.w8(u32(S + 0xe), 1);
    const q = m.u32(u32(t + 0x24)), split = () => m.i8(u32(m.u32(u32(t + 0x24)) + 0xf));
    if (u32(d) !== 0) {
      // rows of another place, how many
      h('7ab9');                                                            // untested
      rows = r.edi = u32(d); n = i8(dn);
      m.w8(u32(S + 0xe), 0); m.w8(u32(S + 0x14), n);
    } else {
      r.esi = q;
      if (split() !== -1) {
        // the table in two parts, the upper of +0xf rows: only one of them
        h('7ad0');                                                          // untested
        if ((b & 0xff) === 0) n = split();
        else { rows = r.edi = u32(rows + split() * 0x48); n = i8(n - split()); }
        m.w8(u32(S + 0x14), n);
      }
    }
    m.w8(u32(t + 0x28), a);
    m.w32(TAB, t);
    m.w8(u32(S + 0x10), 0);
    if (m.i8(u32(q + 0x24)) > 0) r.esi = m.u32(u32(S + 0x14));
    let placed = false;
    for (let i = 0; i < m.i8(u32(m.u32(u32(t + 0x24)) + 0x24));) {
      const k = c.x(u32(m.u32(u32(t + 0x24)) + 0x1c), 0x24, m.u32(u32(S + 0x10)));
      if ((a & 0xff) === 0 && k === 4) {
        h('7b2e');                                                          // untested
        if (u32(d) === 0) { c.A(QSORT, null, rows, n, 0x48, 0x007e2710); placed = true; break; }
      } else if (k === 3) {
        if (i === 0) m.w8(u32(S + 0xf), 1);
        h('7b8c');
        c.A(0x007e4070, null, rows, r.esi);
      }
      m.w8(u32(S + 0x10), ++i);
    }
    if (placed) h('7b4d');                                                  // untested
    else if (m.u8(u32(S + 0xf)) !== 0) {
      // the games between them count first: the rest put in order again
      // until nothing changes
      h('7bba');
      c.A(QSORT, null, rows, n, 0x48, 0x007e2510);
      do {
        const last = () => m.i8(u32(t + 0x20)) - 1;
        m.w8(u32(S + 0xf), 0); m.w8(u32(S + 0x10), 0);
        for (let i = 0; i < last();) {
          const o = r.esi = u32(i * 0x48), a1 = () => u32(m.u32(u32(t + 0x1c)) + o);
          m.w32(u32(S + 0x14), o);
          if (c.a(0x007e2200, null, a1(), u32(a1() + 0x48)) !== 0 && i32(c.A(0x007e22d0, null, a1(), u32(a1() + 0x48))) > 0) {
            h('7c27');
            const x = a1(), T = u32(S + 0x18);
            m.copy(T, x, 0x48); m.copy(x, u32(x + 0x48), 0x48); m.copy(u32(x + 0x48), T, 0x48);
            m.w8(u32(S + 0xf), 1);
          }
          m.w8(u32(S + 0x10), ++i);
        }
      } while (m.u8(u32(S + 0xf)) !== 0);
    } else c.A(QSORT, null, rows, n, 0x48, 0x007e22d0);
    if ((b & 0xff) !== 0) return;                                           // untested
    if (split() !== -1) { h('7b65'); c.X(t, 0x70, a, 1, 0, 0); }            // untested
    if (m.u8(u32(t + 0x28)) !== 0) return;                                  // untested
    h('7cb2');
    for (let i = 0; i < m.i8(u32(t + 0x20)); i++) {
      const row = u32(m.u32(u32(t + 0x1c)) + i * 0x48);
      m.w8(u32(row + 4), i);
      const L = m.u32(u32(row + 8)), k = m.i8(u32(row + 0x15));
      if (L !== 0 && k > 0 && k <= m.i8(u32(m.u32(u32(t + 0x24)) + 0xe))) m.w8(u32(L + k - 1), i);
    }
  });

  // 007f1430 (thiscall on a table; a club; ret 4): the competition its place
  // counts for
  def(0x007f1430, 1, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    const whole = () => c.X(t, 0x34), who = () => m.u32(u32(E + 4)), own = () => m.u32(u32(t + 0x18));
    if (whole() !== 0 && c.x(whole(), 0x30) !== 0) {
      // a cup's table: the club's own league has another list
      h('1454');
      const o = m.u8(u32(whole() + 0x8d)) === 0xe ? 0x40 : 0x30, q = m.u32(u32(who() + o));
      if (o === 0x40) { h('1467'); r.edi = who(); }                         // untested
      if (q !== own()) {
        h('149d');                                                          // untested
        if (q === 0 || c.x(q, 0x1c, 1) === 0) return 0;
        return c.X(m.u32(u32(who() + o)), 0x114);
      }
    }
    r.edi = m.u32(u32(E + 4));
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    c.esp = u32(E - 0x14);
    // (its return addresses stay below: a date copied later on this stack, 007e6550,
    // takes the upper half of one along)
    const last = () => { c.ra(0x007f14f6, 0); const o = whole(); c.ra(0x007f1500, 0); return c.X(o, 0x114); };
    const up = m.u32(u32(t + 4));
    if (m.u8(u32(t + 0x14)) !== 0 || (up !== 0 && m.u8(u32(up + 0x14)) !== 0)) {
      // several tables: the whole's list if he is in it, or that of the part
      // (+0xc, then those of the table above) he is in
      h('1508');                                                            // untested
      const I = u32(E - 4), list = o => c.X(o, 0x114), in_ = o => c.A(0x007c3e50, c.under([who(), 0], () => list(o)), who(), 0) !== 0;
      if (own() === 0 || list(whole()) === 0 || !in_(whole())) {
        for (const x of [t, 0]) {
          const up2 = x || m.u32(u32(t + 4));
          if (up2 === 0) break;
          if (x) r.ebp = u32(t + 0xc);
          m.w8(I, 0);
          for (let i = 0; i8(i) < m.i8(u32(up2 + 0x14)); m.w8(I, ++i)) {
            r.ebx = lo(r.ebx, i);
            const e = r.edi = c.X(u32(up2 + 0xc), 0x24, m.u32(I));
            if (list(e) !== 0 && in_(e)) { h('1605'); return list(e); }
          }
        }
        return 0;
      }
      return last();
    }
    if (own() === 0) return 0;                                              // untested
    return last();
  });
  // 007bd520 (thiscall on a club's list; its entry, a figure's number, the
  // figure; ret 0xc): the figure in it
  def(0x007bd520, 3, 'none', (R, t, x, k, v) => {
    const m = R.m, E = R.sp;
    x = u32(x); k = i8(k); v = i8(v);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const part = caller(R, u32(E - 0x10), regs(R, { ebp: u32(t) })).A(PART, null, m.u8(0x00d0d313));
    if (k === 2 && m.i8(u32(x + 0xa)) > 0xc && v + 4 < m.i8(u32(x + 6)) && v + 4 < m.i8(u32(x + 8))
      && part !== 0 && m.u32(x) !== 0) no(0x007bd572);
    m.w8(u32(x + 6 + k), v);
  });
  // 007e3a20 (thiscall on a table; a row; ret 4): the figures of the club's
  // place, the best and the worst it can still reach in its list's entry;
  // the season's last one tells the competition
  def(0x007e3a20, 1, 'none', (R, t, row) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); row = u32(row);
    saveReg(R, u32(E - 0x10), 'esi');
    let q = m.u32(u32(t + 0x24));
    if ((m.u8(u32(q + 0xd)) & 2) !== 0) return;                             // untested
    const mode = () => m.u8(0x00d54f74) !== 0;
    const club = () => (mode() ? m.u32(row) : 0);
    saveReg(R, u32(E - 0x14), 'ebp');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0x14), r);
    const k = r.ebp = c.A(0x007f1430, t, club());
    if (k === 0) { h('3a55'); c.X(c.X(t, 0x34), 0x5c); return; }
    saveReg(R, u32(E - 0x18), 'ebx');
    const of = m.u32(u32(k + 4));
    c.esp = u32(E - 0x18);
    let l = 0x64;
    if (of !== m.u32(u32(t + 0x18)) && c.X(of, 0x104) !== m.u32(u32(t + 0x18))) { h('3a81'); l = 0x70; }   // untested
    q = m.u32(u32(t + 0x24));
    r.ebx = m.u32(u32(q + l));
    m.w32(u32(S + 0x10), m.u32(u32(q + l + 4)));
    m.w32(u32(S + 0x14), m.u32(u32(q + l + 8)));
    saveReg(R, S, 'edi');
    c.esp = S;
    const x = r.edi = c.A(0x007c3e50, k, club(), 0);
    if (x === 0) {
      // not in it: only the argument's own slot changes
      h('3ac7');                                                            // untested
      if (c.x(c.X(t, 0x34), 0x38) !== 0 && m.u32(u32(club() + 0x30)) !== m.u32(u32(t + 0x18))) return;
      if (c.x(c.X(t, 0x34), 0x3c) !== 0) m.w32(u32(E + 4), club());
      return;
    }
    // (without a list the row's own number)
    const pick = (list, off) => (list !== 0 ? m.u8(u32(list + m.i8(u32(row + off)))) : m.u8(u32(row + off)));
    m.w8(u32(S + 0x18), pick(r.ebx, 4));
    m.w8(u32(S + 0x10), pick(m.u32(u32(S + 0x10)), 0x42));
    const last = pick(m.u32(u32(S + 0x14)), 0x43);
    r.ebx = lo(r.ebx, last);
    m.w8(u32(S + 0x14), last);
    // (their return addresses stay on the stack: a later message copies a byte)
    c.ra(0x007e3ba2, 3);
    c.A(0x007bd520, k, x, 3, m.u32(u32(S + 0x18)));
    c.ra(0x007e3bb1, 3);
    c.A(0x007bd520, k, x, 1, m.u32(u32(S + 0x10)));
    c.ra(0x007e3bc0, 3);
    c.A(0x007bd520, k, x, 2, m.u32(u32(S + 0x14)));
    if (m.u8(u32(S + 0x10)) !== last || m.u8(u32(row + 0x14)) !== m.u8(u32(m.u32(u32(t + 0x24)) + 0xe))) return;
    h('3bd5');
    r.edi = row;
    const o = c.X(t, 0x34), who = club();
    r.esi = m.u32(o);
    c.X(o, 0xd4, who);
  });
  // 007e9ea0 (thiscall on a table): after a round, what each row can still
  // reach: only the part a table with no places to share out takes
  def(0x007e9ea0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, B0 = u32((E - 4) & ~7), S = u32(B0 - 0x60);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, B0, 0x00a7c18b);
    try {
      save(R, u32(B0 - 0x50), 'ebx');
      R.m.w32(u32(B0 - 0x58), u32(E - 4));
      save(R, u32(B0 - 0x58), 'esi', 'edi');
      const s8 = (o, v) => m.w8(u32(S + o), v), g8 = o => m.i8(u32(S + o));
      let q = m.u32(u32(t + 0x24));
      const n = m.i8(u32(q + 0xb));
      const r = regs(R, { edi: t, ebp: u32(E - 4) });
      r.ebx = lo(r.ebx, n);
      const c = caller(R, S, r);
      m.w32(u32(S + 0x28), t);
      s8(0x1e, 0xff); s8(0x17, n); s8(0x19, m.u8(u32(q + 0x15)));
      if ((m.u8(u32(q + 0xd)) & 8) !== 0) { h('9ee4'); s8(0x19, g8(0x19) + 2); }   // untested
      s8(0x1f, m.u8(u32(q + 0x14)));
      s8(0x1a, m.u8(u32(q + 0xe))); s8(0x1c, 1); s8(0x1d, 0);
      if (m.u8(u32(t + 0x2a)) === 0) return;                                // untested
      c.X(t, 0x70, 0, 0, 0, 0);
      r.ebp = u32(n);
      m.w32(u32(S + 0x44), n);
      const P2 = r.esi = c.A(NEW, null, u32(2 * n));
      m.w32(u32(S + 0x40), P2);
      m.w32(u32(B0 - 4), 0);
      if (P2 !== 0) c.A(0x004018b0, null, P2, 2, n, 0x007e0e30);
      m.w32(u32(S + 0x24), P2);
      m.w32(u32(B0 - 4), NONE);
      if (P2 === 0) return;                                                 // untested
      q = m.u32(u32(t + 0x24));
      m.w32(u32(S + 0x20), m.u32(u32(q + 0x11)));
      const row = i => u32(m.u32(u32(t + 0x1c)) + i * 0x48);
      if (n > 0) m.w32(u32(S + 0x30), 0);
      for (let i = 0; i < n; i++) {
        const w = m.u16(u32(row(i) + 0x44));
        if ((w & 0x20) !== 0) { h('9f94'); m.w16(u32(row(i) + 0x44), (w - 0x20) | 1); }   // untested
        else if ((w & 8) !== 0) {
          // sure to go down
          h('9fac');                                                        // untested
          m.w16(u32(row(i) + 0x44), w - 8);
          m.w8(u32(row(i) + 0x40), 4); m.w8(u32(row(i) + 0x41), 3);
          r.esi = u32(i * 0x48);
          const club = m.u8(0x00d54f74) !== 0 ? m.u32(row(i)) : 0;
          c.A(0x007b4f60, c.under([club], () => c.X(t, 0x34)), club);
        }
      }
      if ((m.u8(u32(q + 0xc)) & 0x20) !== 0) {
        h('9ffa');                                                          // untested
        const f = m.u8(u32(q + 0x35));
        s8(0x21, g8(0x21) - c.a(0x008197e0, c.A(0x007b7bc0, c.under([f, NONE], () => c.X(t, 0x34)), f, NONE)));
      }
      for (let i = 0; i < n; i++) {
        const x = row(i), k = m.i8(u32(x + 0x40)), p = u32(P2 + 2 * i);
        if (k === 1 || k === 5 || k === 2) {
          h('a043:' + k);
          if (k === 2) { s8(0x21, g8(0x21) - 1); m.w8(p, 1); } else { s8(0x20, g8(0x20) - 1); m.w8(p, 0); }
          m.w8(u32(p + 1), m.u8(u32(x + 0x41)) === 0 ? 1 : 0);
        }
        m.w32(u32(S + 0x34), p);
        if (m.i8(u32(x + 0x14)) < g8(0x1a)) { h('a06b'); s8(0x1d, 1); }     // untested
      }
      const o = m.u32(u32(q + 0x80));
      s8(0x1b, o !== 0 && [0, 1, 2, 4].some(i => m.u8(u32(o + i)) !== 0) ? 1 : 0);
      if ((m.u8(u32(q + 0xc)) & 0x81) !== 0) { h('a0bf'); s8(0x1e, 0); }    // untested
      s8(0x18, 0); s8(0x16, 0);
      if (n > 0) {
        // the places of each kind given out from the top: idx goes on from one
        // kind to the next
        let idx = 0;
        for (let k = 0; k <= 1 && idx < n;) {
          m.w32(u32(S + 0x2c), u32(S + 0x20 + k));
          while (g8(0x20 + k) > 0 && idx < n) {
            const x = r.ebp = row(idx), kind = m.i8(u32(x + 0x40)), w = m.u16(u32(x + 0x44));
            const own = kind >= 1 && kind <= 5 ? (kind - 1) % 4 : 4;
            const give = v => { m.w8(u32(P2 + 2 * idx), v); m.w8(u32(P2 + 2 * idx + 1), 1); };
            if (own <= k) h('a144');
            else if (kind === 2 && k === 0) {
              h('a15a');                                                    // untested
              s8(0x21, g8(0x21) + 1); give(0); s8(0x20, g8(0x20) - 1);
            } else if ((w & 1) === 0 && kind === 0) {
              if ((w & 0x10) === 0) { h('a19f:' + k); give(k); s8(0x20 + k, g8(0x20 + k) - 1); }
              else if (g8(0x1d) !== 0) { h('a1af'); s8(0x20 + k, g8(0x20 + k) - 1); }   // untested
            }
            s8(0x18, ++idx);
          }
          s8(0x16, ++k);
        }
      }
      if (g8(0x23) === 0) s8(0x1c, 0);
      if (n > 0) {
        let d = g8(0x23);
        for (let i = 0; i < n; i++) {
          const f = m.u8(u32(row(i) + 0x44));
          if (m.u8(u32(row(i) + 0x40)) !== 4 && (f & 4) === 0) continue;
          h('a20b');                                                        // untested
          if ((f & 4) !== 0) s8(0x1c, 0);
          d = i8(d - 1);
        }
        s8(0x23, d);
      }
      if (g8(0x23) < 0) { h('a225'); s8(0x23, 0); }                         // untested
      s8(0x16, 3);
      if (n > 0) {
        // and from the bottom
        let idx = n - 1;
        for (let k = 3; k >= 2 && idx >= 0;) {
          while (g8(0x20 + k) !== 0 && idx >= 0) {
            const kind = m.u8(u32(row(idx) + 0x40));
            if (kind !== 1 && kind !== 2 && kind !== 4) {
              h('a26f');                                                    // untested
              m.w8(u32(P2 + 2 * idx), k); m.w8(u32(P2 + 2 * idx + 1), 1);
              s8(0x20 + k, g8(0x20 + k) - 1);
            }
            idx--;
          }
          s8(0x16, --k);
        }
      }
      s8(0x18, 0);
      if (n > 0) {
        for (let i = 0; i < n; i++) {
          r.ebp = row(i);
          if (m.u8(u32(r.ebp + 0x42)) !== m.u8(u32(r.ebp + 0x43))) {
            // the best (+0x42) and the worst place (+0x43) he can still have:
            // with the points of all the matches left
            const x = r.ebp, lim = g8(0x1a), win = g8(0x19), I8 = (p, o) => m.i8(u32(p + o)), pts = p => m.i16(u32(p + 0x1e));
            const played = I8(x, 0x14) >= lim, tie = g8(0x1b) !== 0;
            const best = i16(Math.imul(lim - I8(x, 0x14), win) + pts(x));
            m.w16(u32(S + 0x38), lim); m.w16(u32(S + 0x3c), win);
            m.w8(u32(x + 0x42), i);
            for (let j = 0; j < i; j++) {
              const y = row(j), done_ = I8(y, 0x14) >= lim;
              const over = !played && !done_ ? best >= pts(y) : !done_ ? best === pts(y) : !played ? best >= pts(y) : best === pts(y) && tie;
              if (over) { h('a35a:' + (played ? 2 : 0) + (done_ ? 1 : 0)); m.w8(u32(x + 0x42), I8(x, 0x42) - 1); }
              m.w32(u32(S + 0x2c), i - 1 - j);
            }
            m.w8(u32(x + 0x43), i);
            for (let j = i + 1; j < n; j++) {
              m.w32(u32(S + 0x2c), j * 0x48); m.w32(u32(S + 0x34), n - j);
              const y = row(j), si = i16(Math.imul(lim - I8(y, 0x14), win) + pts(y));
              let over;
              if (I8(y, 0x14) < lim) over = si >= pts(x);
              else if (!played) over = si === pts(x);
              else {
                const l = u32(m.u32(u32(t + 0x24)) + 0x1c);
                let found = false;
                s8(0x1d, 3);
                m.w32(u32(S + 0x4c), u32(S + 0x1d)); m.w32(u32(S + 0x48), 0x00adb9a8);
                if (m.u32(u32(l + 4)) !== 0) {
                  const top = m.i8(u32(l + 8)) - 1;
                  m.w32(u32(S + 0x40), top);
                  for (let e = 0; e <= top && !found; e++) found = c.x(u32(S + 0x48), 0, u32(m.u32(u32(l + 4)) + e)) !== 0;
                }
                over = found && c.A(0x007e0e50, t, u32(si)) !== 0;
                if (!over) over = si === pts(x) && tie;
              }
              if (over) { h('a460:' + (played ? 2 : 0) + (I8(y, 0x14) < lim ? 0 : 1)); m.w8(u32(x + 0x43), I8(x, 0x43) + 1); }
            }
            r.edi = t;
            if (m.u8(u32(x + 0x43)) === m.u8(u32(x + 0x42))) { h('a489'); c.A(0x007e7190, t, x, m.u8(u32(x + 0x42)), 0, 0); }
          }
          s8(0x18, i + 1);
          m.w32(u32(S + 0x20), i + 1);
          m.w32(u32(S + 0x30), (i + 1) * 0x48);
        }
      }
      r.ebx = P2;
      if (n > 0) { m.w32(u32(S + 0x30), 0); m.w32(u32(S + 0x34), n); }
      for (let i = 0; i < n; i++) {
        const x = r.esi = row(i);
        q = m.u32(u32(t + 0x24));
        if (m.u8(u32(x + 0x43)) === (g8(0x1e) & 0xff)) {                    // untested
          const w = m.u16(u32(x + 0x44));
          if ((w & 0x102) === 0) {
            h('a507');
            if ((m.u8(u32(q + 0xc)) & 1) !== 0) { h('a513'); m.w16(u32(x + 0x44), w | 2); c.A(0x007e7190, t, x, NONE, 1, 0); }
            else if ((m.u8(u32(q + 0xc)) & 0x80) !== 0) m.w16(u32(x + 0x44), w | 0x100);
          }
        }
        const pair = off => { const p = u32(P2 + 2 * m.i8(u32(x + off))); return m.u8(u32(p + 1)) !== 0 ? m.u8(p) : 0xff; };
        const k = m.u8(u32(x + 0x40)), f = m.u8(u32(x + 0x44));
        const a = pair(0x43);
        // (what is certain now: marked, told; the club too, once)
        const club = () => (m.u8(0x00d54f74) !== 0 ? m.u32(x) : 0), whole = () => c.X(t, 0x34);
        const sure = v => { m.w8(u32(x + 0x40), v); m.w8(u32(x + 0x41), 0); c.A(0x007e7190, t, x, NONE, 0, 0); };
        const tell = f => { const o = club(); c.A(f, c.under([o], whole), o); };
        const once = () => {
          const w = m.u16(u32(x + 0x44));
          if ((w & 0x40) !== 0) return;
          m.w16(u32(x + 0x44), w | 0x40);
          tell(0x007b5000);
        };
        if (a === 0) { if ((k === 0 || k === 2) && (f & 0x11) === 0) {
            const w = m.u16(u32(q + 0xc));
            if ((w & 2) !== 0) { h('a57d'); sure(1); tell(0x007b4ee0); once(); }   // untested
            else if ((w & 4) !== 0 && k !== 5) { h('a5f8'); m.w8(u32(x + 0x40), 5); m.w8(u32(x + 0x41), 0); c.A(0x007e7190, t, x, NONE, 0, 0); }
          } }
        else if (a === 1) { if (k === 0 && (f & 0x11) === 0) { h('a63e'); sure(2); once(); } }   // untested
        else {
          const b = pair(0x42);
          if (b === 3) { if (k === 0 || k === 3) { h('a6bf'); sure(4); tell(0x007b4f60); } }   // untested
          else if (b === 2 && k === 0) { h('a717'); m.w8(u32(x + 0x40), 3); m.w8(u32(x + 0x41), 0); c.A(0x007e7190, t, x, NONE, 0, 0); }   // untested
        }
        r.ebp = c.A(0x0074f520, m.u8(0x00d54f74) !== 0 ? m.u32(x) : 0);
        let safe = (m.u8(u32(m.u32(u32(t + 0x24)) + 0xc)) & 8) !== 0;
        if (!safe && r.ebp !== 0 && m.u32(u32(r.ebp + 0x30)) !== 0 && c.x(m.u32(u32(r.ebp + 0x30)), 0x1c, 1) !== 0) {
          h('a76e');                                                        // untested
          r.ebp = m.u32(u32(r.ebp + 0x30));
          safe = c.x(r.ebp, 0x5c) === 0;
        }
        if (safe) {
          // neither up nor down any more, whatever comes
          h('a781');                                                        // untested
          q = m.u32(u32(t + 0x24));
          const hi = m.i8(u32(x + 0x42)), low = m.i8(u32(x + 0x43));
          if (hi + 1 > m.i8(u32(q + 0x12)) + m.i8(u32(q + 0x11)) && low + 1 <= n - m.i8(u32(q + 0x14)) - m.i8(u32(q + 0x13))) {
            let j = hi;
            while (j <= low && m.u8(u32(P2 + 2 * j)) === 0xff) j++;
            if (j > low && m.u8(u32(x + 0x40)) === 0 && (g8(0x1c) !== 0 || g8(0x1f) === 0)) { h('a7e9'); sure(6); once(); }
          }
        }
        if (c.x(t, 0x28) === 0) c.A(0x007e3a20, t, x);
        m.w32(u32(S + 0x30), (i + 1) * 0x48);
        m.w32(u32(S + 0x34), n - 1 - i);
      }
      c.A(DELETE, null, P2);
      if (m.u8(u32(t + 9)) !== 0) m.w8(u32(t + 0x2a), 0);
    } finally { done(); }
  });

  // 0074fcc0 (thiscall on a nation; a number; ret 4): its list's +0xa8 entry
  // with that word +0x10, the last one first
  def(0x0074fcc0, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0xa8);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: L });
    r.ebx = lo16(r.ebx, id);
    const c = caller(R, u32(E - 0xc), r);
    for (let i = m.u16(u32(u32(t) + 0xb0)) - 1; i16(i) > -1; i--) {
      r.esi = u32(i);
      if (m.u16(u32(c.X(L, 0x24, i) + 0x10)) === (id & 0xffff)) return c.X(L, 0x24, i);
    }
    return 0;                                                               // untested
  });
  // 007b4e00 (thiscall on a competition; a club; ret 4): the club's entry of
  // it dated tomorrow
  def(0x007b4e00, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, D = u32(E - 0xc);
    t = u32(t); x = u32(x);
    saveReg(R, u32(E - 0x10), 'ebx');
    const id = m.u16(u32(t + 0xd2));
    if (i16(id) <= -1) return;                                              // untested
    save(R, u32(E - 0x10), 'esi', 'edi');
    const r = regs(R, { ebx: t, edi: x });
    const c = caller(R, u32(E - 0x18), r);
    const e = r.esi = c.A(0x0074fcc0, x, id);
    if (e === 0) return;                                                    // untested
    const tomorrow = () => {
      const d = c.A(0x00995c20, DATE, D, 1);
      m.w16(u32(e + 0xe), m.u16(u32(d + 6))); m.w16(u32(e + 0xc), m.u16(u32(d + 4)));
    };
    if (m.u8(u32(x + 0x24)) !== 1) { h('4eb4'); tomorrow(); return; }       // untested
    if (m.u16(u32(x + 0xde)) === m.u16(u32(e + 0xe)) && m.u16(u32(x + 0xdc)) === m.u16(u32(e + 0xc))) {
      h('4e51');
      tomorrow();
      m.w16(u32(x + 0xde), m.u16(u32(e + 0xe))); m.w16(u32(x + 0xdc), m.u16(u32(e + 0xc)));
    }
    if (c.x(t, 0x48) !== 0) { h('4e92'); c.A(0x00611db0, c.A(PART, null, m.u8(0x00d0d314)), t, x); }                // untested
  });

  // ---- a result put into a table -----------------------------------------------------------

  // 007e0ae0 (thiscall on a table; a club, a match, who won it or 0, how;
  // ret 0x10): the points the club gets
  def(0x007e0ae0, 4, 'u8', (R, t, club, g, win, how) => {
    const m = R.m, q = m.u32(u32(t + 0x24)), b = o => m.u8(u32(q + o)), k = how & 0xff;
    if (u32(club) === u32(win)) {
      const o = k === 2 || k === 6 || k === 0xb ? 0x16 : k === 3 || k === 4 ? 0x17 : 0x15;
      if (o !== 0x15) h('0afb:' + o);                                       // untested
      return b(o) !== 0 ? b(o) : b(0x15);
    }
    if (u32(win) === 0) return b(0x18);
    return b(0x1a) !== 0 && m.u8(u32(g + 0x6b)) !== 0xff ? b(0x1a) : b(0x19);
  });
  // 007e0fe0 (thiscall on a table; two rows, their match, who won it or 0;
  // ret 0x10): it in each one's list of matches against the other
  def(0x007e0fe0, 4, 'none', (R, t, a, b, g, win) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a); b = u32(b); win = u32(win);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'edi');
    if (a === 0) return;                                                    // untested
    save(R, u32(E - 8), 'ebx');
    if (b === 0) return;                                                    // untested
    save(R, u32(E - 0xc), 'ebp', 'esi');
    const q = m.u32(u32(t + 0x24)), n = m.i8(u32(q + 0xb)) - 1;
    const r = regs(R, { ebx: b, edi: a });
    const c = caller(R, u32(E - 0x14), r);
    [[a, b, u32(g), 0], [b, a, u32(n), 1]].forEach(([me, other, ebp, side]) => {
      const list = m.u32(u32(me + 0xc));
      let i = 0, free = -1;
      for (; i < n; i++) {
        const id = m.u32(u32(list + i * 16));
        if (id === m.u32(other)) break;
        if (id === 0 && free === -1) free = i;
      }
      if (i >= n) { h('1048'); i = free; m.w32(u32(list + i * 16), m.u32(other)); }
      if (i === -1) return;                                                 // untested
      const x = u32(list + i * 16);
      const b8 = o => m.w8(u32(x + o), m.u8(u32(x + o)) + 1);
      const w16 = (o, v) => m.w16(u32(x + o), m.u16(u32(x + o)) + i8(v));
      b8(4); b8(5);
      if (m.u32(me) === win) { b8(6); w16(0xe, m.u8(u32(q + 0x15))); } else if (win === 0) { b8(7); w16(0xe, m.u8(u32(q + 0x18))); } else b8(8);
      r.esi = u32(i * 16); r.ebp = ebp;
      if (side === 1) r.edi = u32(g);
      w16(0xa, c.A(0x007b1be0, g, side, 1, 0));
      w16(0xc, c.A(0x007b1be0, g, 1 - side, 1, 0));
    });
  });
  // 007e2a80 (thiscall on a table; a match; ret 4): where two matches decide,
  // the second one's day after the first
  def(0x007e2a80, 1, 'none', (R, t, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); g = u32(g);
    const done = seh(R, E, 0x00a7be40);
    try {
      save(R, u32(E - 0x28), 'esi');
      if ((m.u8(u32(m.u32(u32(t + 0x24)) + 0xd)) & 8) === 0) return;
      h('2aa8');
      save(R, u32(E - 0x2c), 'edi');
      const c = caller(R, u32(E - 0x30), regs(R, { esi: t, edi: g }));
      if (c.x(g, 0) !== 0 && m.i8(u32(g + 0x6c)) <= -1) {
        h('2ac5');                                                          // untested
        const S = u32(E - 0x38), D = u32(S + 0x10), NOW = u32(S + 0x18);
        save(R, u32(E - 0x30), 'ebx', 'ebp');
        c.esp = S;
        let d = c.A(0x00995c20, DATE, u32(S + 0x20), 1);
        m.w32(NOW, DATE_VT);
        m.w16(u32(NOW + 4), m.u16(u32(d + 4))); m.w16(u32(NOW + 6), m.u16(u32(d + 6)));
        m.w32(u32(E - 4), 0);
        m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
        m.w8(u32(E - 4), 1);
        c.X(c.X(t, 0x34), 0xec, D, NONE);
        d = c.A(0x009761a0, D, 0x1c);
        c.r.ebx = m.u32(u32(g + 0x18)); c.r.ebp = m.u32(u32(g + 0x10));
        m.w16(u32(D + 6), m.u16(u32(d + 6))); m.w16(u32(D + 4), m.u16(u32(d + 4)));
        const rest = [NOW, D, c.r.ebp, c.r.ebx, c.under([1], () => c.X(t, 0x34)), 1];
        const e = c.A(0x007d71c0, c.under(rest, () => c.A(0x00428120, NOW)), ...rest);
        if (e !== 0) {
          m.w8(u32(e + 0x14), m.u8(u32(g + 0x6e))); m.w8(u32(e + 0x1c), m.u8(u32(g + 0x68)));
          m.w16(u32(e + 0x4c), 2);
        }
      }
    } finally { done(); }
  });
  // 007e6910 (thiscall on a table; a match; places for the points and the
  // sums of both clubs, or 0; ret 0x14): its result put in
  def(0x007e6910, 5, 'none', (R, t, g, pa, pb, pc, pd) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); g = u32(g); pa = u32(pa); pb = u32(pb); pc = u32(pc); pd = u32(pd);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
    m.w8(u32(t + 0xa), 1);
    const at0 = o => m.u32(u32(S + o)), Q = () => m.u32(u32(t + 0x24));
    m.w32(u32(S + 0x24), 0); m.w32(u32(S + 0x28), 0); m.w8(u32(S + 0x14), 0); m.w8(u32(S + 0x15), 0);
    const r = regs(R, { ebx: g, ebp: t, esi: 0 });
    const c = caller(R, S, r);
    const two = (m.u8(u32(Q() + 0xd)) & 8) !== 0;
    const who = k => c.A(0x007b1c20, g, u32(S + 0x18), u32(S + 0x20), u32(S + 0x1c), k);
    who(two ? 1 : 0);
    const st = m.u32(u32(g + 0x40));
    if (st !== 0 && c.X(st, 8) === 0x15 && m.u32(u32(Q() + 0x80)) !== 0) {
      r.edi = st;
      if (c.X(t, 0xc) !== st && m.u32(u32(Q() + 0x80)) !== 0) {
        h('6991');                                                          // untested
        c.A(0x007e3e10, t, at0(0x18), at0(0x20));
        return;
      }
    }
    m.w8(u32(S + 0x13), 0);
    for (let i = 0; i < m.i8(u32(Q() + 0xb));) {
      const row = u32(m.u32(u32(t + 0x1c)) + i * 0x48), id = m.u32(row);
      const k = m.u32(u32(g + 0x10)) === id ? 0 : m.u32(u32(g + 0x18)) === id ? 1 : -1;
      if (k !== -1) m.w32(u32(S + 0x24 + 4 * k), row);
      if (at0(0x24) !== 0 && at0(0x28) !== 0) break;
      m.w8(u32(S + 0x13), ++i);
    }
    r.esi = at0(0x24); r.edi = at0(0x28);
    const goals = side => c.A(0x007b1be0, g, side, 1, 0);
    const inc = (x, o) => m.w8(u32(x + o), m.u8(u32(x + o)) + 1);
    const add = (x, o, v) => m.w16(u32(x + o), m.u16(u32(x + o)) + i8(v));
    [[at0(0x24), 0x20, 0], [at0(0x28), 0x30, 1]].forEach(([x, o, side]) => {
      if (x === 0) { h('6a7a'); return; }                                   // untested
      inc(x, o + 4); inc(x, o + 5);
      add(x, o + 0xa, goals(side)); add(x, o + 0xc, goals(1 - side));
      inc(x, 0x14); inc(x, 0x15);
      add(x, 0x1a, goals(side)); add(x, 0x1c, goals(1 - side));
    });
    for (let k = 0; k <= 1; k++) {
      m.w8(u32(S + 0x13), k);
      r.ebx = lo(r.ebx, k + 1);
      r.edi = k;
      const x = r.esi = at0(0x24 + 4 * k);
      if (x === 0) continue;                                                // untested
      const v = c.A(0x007e0ae0, t, m.u32(x), g, at0(0x18), at0(0x1c)), half = u32(x + (k + 1) * 16);
      m.w8(u32(S + 0x14 + k), v);
      add(half, 0x1e, v); add(x, 0x1e, v);
      const win = at0(0x18);
      // (the money a win or a draw is worth, by the rules)
      const paid = (o, draw) => {
        const n = m.u32(u32(Q() + o)), all = m.u8(0x00d54f74) !== 0, y = at0(k === 0 ? 0x28 : 0x24);
        if (n === 0) return;
        h('6b77:' + draw);
        r.esi = all ? m.u32(x) : 0;
        c.A(0x007e0ee0, t, r.esi, n, draw, all && y !== 0 ? m.u32(y) : 0);
        r.esi = x;
      };
      r.ebx = m.u32(u32(g + 0x10 + 8 * k));
      const each = o => { inc(half, o); inc(x, o); };
      if (r.ebx === win) {
        h('6b41');
        each(m.i8(u32(g + 0x6b)) > -1 ? 0x17 : 0x16);
        paid(0x2c, 0);
      } else if (win === 0) {
        h('6bb4');
        each(0x17);
        paid(0x30, 1);
      } else each(0x18);
    }
    m.w8(u32(S + 0x13), 2);
    r.ebx = g;
    if ((m.u8(u32(Q() + 0xd)) & 8) !== 0 && m.i8(u32(g + 0x6c)) > -1) {
      h('6c3b');
      who(0);
      const win = at0(0x18);
      if (win === m.u32(u32(g + 0x10))) add(at0(0x24), 0x1e, 2);
      else if (win === m.u32(u32(g + 0x18))) add(at0(0x28), 0x1e, 2);
    }
    const A = r.esi = at0(0x24), B2 = at0(0x28);
    if (m.u32(u32(m.u32(u32(t + 0x1c)) + 0xc)) !== 0) { h('6c85'); c.A(0x007e0fe0, t, A, B2, g, at0(0x18)); }
    if (pa !== 0 && A !== 0) m.w8(pa, m.u8(u32(S + 0x14)));
    if (pb !== 0 && B2 !== 0) m.w8(pb, m.u8(u32(S + 0x15)));
    const top = (p, x) => { if (p !== 0 && x !== 0 && m.i16(p) <= m.i16(u32(x + 0x1e))) m.w16(p, m.u16(u32(x + 0x1e))); };
    r.edi = pc; top(pc, A);
    r.esi = pd; top(pd, B2);
    const next = m.i8(u32(Q() + 0x35));
    if (next >= 0) {
      h('6d0c');
      const up = m.u32(u32(t + 4));
      if (next < m.i8(u32(c.X(t, 0x34) + 0x78)) && !(up !== 0 && m.u8(u32(g + 0x49)) === 0xff && m.i8(u32(t + 8)) > 0)) {
        h('6d33');
        const k = lo(Q(), next);
        const s = c.A(0x007b7bc0, c.under([k, NONE], () => c.X(t, 0x34)), k, NONE);
        c.X(s, 4, g, pa, pb, pc, pd);
      }
    }
    c.A(0x007e2a80, t, g);
  });

  // ---- a stage's dates, and when a tie is played -------------------------------------------

  // 00804b60 (thiscall on a competition; two words; ret 8): its season's
  // stages made: the rounds with their days, how many clubs come in and
  // what each pays
  def(0x00804b60, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xb0), D = u32(S + 0x10), state = u32(E - 4);
    t = u32(t);
    const done = seh(R, E, 0x00a7daf6);
    try {
      save(R, u32(E - 0xa0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      const p = c.A(NEW, null, 0x48);
      m.w32(u32(S + 0xa0), p);
      m.w32(state, 0);
      if (p === 0) no(0x00804baa);
      r.ebx = 0;
      const s = r.esi = c.A(0x00817520, p);
      m.w32(state, NONE);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0x91);
      c.A(0x00818220, D, 0x7d0, t, s);
      m.w32(state, 1);
      const w = (o, v) => m.w16(u32(D + o), v), b = (o, v) => m.w8(u32(D + o), v);
      b(0x3e, 0); w(0x22, 0); b(0x25, 6); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2);
      c.A(0x00815700, D, 0x1b);
      w(0x20, 0xa);
      c.A(0x00811a50, D, 0x4b0, 0x1c, 6, 0x7d0, 6);
      c.A(0x00811ef0, D, 0x1b);
      const clubs = (x, y, z) => { w(0x26, x); w(0x28, y); w(0x2a, z); };
      const end = money => { c.A(0x0080f560, D, money, 0, 0); c.A(0x008183b0, D); };
      const round = (k, last) => { c.A(0x00815700, D, k); r.edi = 8; c.A(0x00811b40, D, 0x4b0, last, 1); c.A(0x00811ef0, D, k); };
      clubs(0x52, 0x29, 0x52); end(0x4e20);
      c.A(0x00815700, D, 6);
      r.edi = 8; w(0x20, 8);
      c.A(0x00811b40, D, 0x4b0, 0x1b, 1); c.A(0x00811ef0, D, 6);
      r.ebp = 0x30; clubs(0x60, 0x30, 0x37); end(0x7530);
      round(7, 6);
      clubs(0x30, 0x18, 0); end(0xea60);
      c.A(0x00815700, D, 8);
      w(0x20, 0);
      c.A(0x00811b40, D, 0x4b0, 7, 1); c.A(0x00811ef0, D, 8);
      r.ebp = 0x10; clubs(0x20, 0x10, 8); end(0x186a0);
      round(9, 8);
      clubs(0x10, 8, 0); end(0x30d40);
      round(0x11, 9);
      r.ebp = 4; clubs(8, 4, 0); end(0x55730);
      round(0x12, 0x11);
      r.ebp = 2; clubs(4, 2, 0); end(0xaae60);
      c.A(0x00815700, D, 0x14); c.A(0x00811b40, D, 0x4b0, 0x12, 1);
      c.A(0x00811e10, D, 0x14, NONE, NONE, NONE);
      w(0x22, 0x403); b(0x34, 1); clubs(2, 1, 0); b(0x32, 4); end(0x16e360);
      c.A(0x00811670, s, 0, 0);
      for (const k of [0x1b, 6, 7, 8, 9, 0x11, 0x12, 0x14]) c.A(0x008153d0, s, k, 1, NONE);
      c.A(0x008153d0, s, 0x14, 0, NONE);
      m.w32(state, NONE);
      m.w32(u32(S + 0x94), DATE_VT); m.w32(u32(S + 0x8c), DATE_VT);
      c.A(0x00804210, D);
      return s;
    } finally { done(); }
  });
  // 00811670 (thiscall on a season's stages; two bytes; ret 8): each stage's
  // turn, from the first and from the last
  def(0x00811670, 2, 'none', (R, t, a, b) => {
    const m = R.m, E = R.sp, L = u32(t + 0xc);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    m.w8(u32(E - 4), 0);
    const n = () => m.i8(u32(t + 0x14));
    if (n() <= 0) return;                                                   // untested
    saveReg(R, u32(E - 0x10), 'edi');
    const r = regs(R, { esi: t, edi: L });
    const c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i < n();) {
      const x = c.X(L, 0x24, m.u32(u32(E - 4)));
      m.w8(u32(x + 0x51), b); m.w8(u32(x + 0x4f), b);
      m.w8(u32(x + 0x53), a - i + n() - 1);
      for (const o of [0x54, 0x52, 0x50]) m.w8(u32(x + o), a - i + n());
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
    }
  });
  // 00811b40 (thiscall on a stage being made; a time as hours and minutes, a
  // stage's number, days; ret 0xc): its draw so many days after that stage
  def(0x00811b40, 3, 'none', (R, D, time, key, days) => {
    const m = R.m, E = R.sp, T = u32(E - 0xc);
    D = u32(D);
    save(R, u32(E - 0x10), 'ebx', 'ebp');
    const g = m.u32(u32(D + 0x74)), n = i8(m.u8(u32(g + 0x14)) - 1);
    m.w8(u32(E - 0x10), n);
    if (n < 0) return;                                                      // untested
    save(R, u32(E - 0x18), 'edi', 'esi');
    const r = regs(R, { ebp: D, edi: u32(key) });
    r.ebx = lo(r.ebx, n);
    const c = caller(R, u32(E - 0x20), r);
    // from the last back to the first one of that kind
    let x;
    for (let i = n; ; ) {
      x = r.esi = c.X(u32(g + 0xc), 0x24, m.u32(u32(E - 0x10)));
      if (u32(key) === NONE) break;
      const k = m.u32(u32(x + 0x1c));
      if (k !== 0 && c.X(k, 8) === u32(key)) break;
      h('1b8a');
      i--;
      r.ebx = lo(r.ebx, i); m.w8(u32(E - 0x10), i);
      if (i8(i) < 0) no(0x00811b92);
    }
    const day = r.edi = u32(D + 4);
    const put = (y, d, p) => { m.w16(u32(day + 6), y); m.w16(u32(day + 4), d); m.w8(u32(day + 8), p); };
    const from = z => put(m.u16(u32(z + 6)), m.u16(u32(z + 4)), m.u8(u32(z + 8)));
    put(m.u16(u32(x + 0x16)), m.u16(u32(x + 0x14)), m.u8(u32(x + 0x18)));
    if (m.u8(u32(x + 0x34)) === 2) { h('1bbb'); from(c.A(0x00995c20, day, T, m.u16(u32(x + 0x36)))); }
    from(c.A(0x00995c20, day, T, days));
    const at0 = i16(time);
    if (at0 < 0x258) no(0x00811c16);
    m.w8(u32(D + 0xc), div(at0 % 100, 15) + i8((div(at0, 100) - 6) << 2) + 1);
  });
  // 008153d0 (thiscall on a season's stages; a stage's number, a byte, a
  // word; ret 0xc): a link to that stage in the list +0x18
  def(0x008153d0, 3, 'none', (R, t, k, b, w) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 8), r);
    const x = r.ebx = c.A(0x00811950, t, k);
    if (x === 0) return;                                                    // untested
    saveReg(R, u32(E - 0xc), 'esi');
    c.esp = u32(E - 0xc);
    const p = c.A(NEW, null, 0x10);
    if (p === 0) no(0x008153fe);
    const e = r.esi = c.A(0x00811610, p);
    c.A(0x008b9ac0, e, x, b, w);
    c.X(u32(t + 0x18), 4, e);
  });
  // 008b9ac0 (thiscall on a link; a stage, a byte, a word; ret 0xc): filled
  def(0x008b9ac0, 3, 'none', (R, t, x, b, w) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 4), 'esi');
    m.w8(u32(t + 8), 0xff);
    let cup = 0;
    if (u32(w) !== NONE) { h('9ad0'); cup = caller(R, u32(R.sp - 4), regs(R, { eax: w, esi: t })).A(0x008b5f30, t, w); }
    m.w32(u32(t + 0xc), cup);
    m.w8(u32(t + 4), m.u8(u32(x)));
    m.w8(u32(t + 5), b);
  });

  // the day of a round put off by one (its date at +4; `tmp`: where the new
  // one is made)
  function tomorrow(m, c, x, tmp) {
    const d = c.r.esi = u32(x + 4), n = c.A(0x00995c20, d, tmp, 1);
    m.w16(u32(d + 6), m.u16(u32(n + 6))); m.w16(u32(d + 4), m.u16(u32(n + 4))); m.w8(u32(d + 8), m.u8(u32(n + 8)));
  }
  // 00818850 (thiscall on a knock-out stage; a round; ret 4): with both
  // clubs of every tie known, vf +0xa8
  def(0x00818850, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, u32(E - 0xc), 'ebx', 'esi', 'edi', 'ebp');
    const r = regs(R, { esi: t, edi: x });
    r.ebx = lo(r.ebx, m.u8(x));
    if ((m.u8(u32(x + 0x4c)) & 1) !== 0) {
      // drawn first; is its day still to come then
      h('8864');
      caller(R, u32(E - 0x18), r).A(0x008184a0, t, x);
      const y = m.u16(u32(x + 0xa)), y0 = m.u16(u32(DATE + 6)), d = m.i16(u32(x + 8)), d0 = m.i16(u32(DATE + 4));
      if (y !== y0 ? y > y0 : d !== d0 ? d > d0 : m.i8(u32(x + 0xc)) > m.i8(u32(DATE + 8))) { h('891c'); return; }
    }
    const n = m.i16(u32(x + 0x28));
    if (m.u16(u32(m.u32(u32(t + 0x1c)) + 0x2c)) === 0 && n > 0) {
      const clubs = m.u32(u32(t + 0x20));
      r.ebx = m.u32(u32(m.u32(u32(t + 0x28)) + m.i8(x) * 4));
      for (let i = 0; i < n; i++) {
        const row = u32(r.ebx + i * 0x46), a = m.i16(row), b = m.i16(u32(row + 8));
        const open = () => { h('8925'); tomorrow(m, caller(R, u32(E - 0x1c), r), x, u32(E - 0xc)); };
        if (a !== -1) { r.ebp = clubs; if (m.u32(u32(clubs + a * 8)) === 0) return open(); }
        if (b !== -1 && m.u32(u32(clubs + b * 8)) === 0) return open();
      }
    }
    caller(R, u32(E - 0x1c), r).X(t, 0xa8, x, 1);
  });
  // 008184a0 (thiscall on a knock-out stage; a round; ret 4): once its draw
  // is due and both clubs of every tie are known: its clubs told
  def(0x008184a0, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7e530);
    try {
      save(R, u32(E - 0x70), 'ebx', 'esi');
      const r = regs(R, { ebx: x, esi: t });
      const c = caller(R, u32(E - 0x78), r);
      const f = m.u8(u32(x + 0x4c));
      if ((f & 1) === 0) return;                                            // untested
      if ((f & 8) === 0) {
        h('84cf');
        c.X(c.X(t, 0x34), 0xe0, t, x);
        if (c.a(0x00435070, DATE, u32(x + 4)) !== 0) { h('84f0'); return; }
        m.w8(u32(x + 0x4c), m.u8(u32(x + 0x4c)) | 8);
      }
      save(R, u32(E - 0x78), 'ebp', 'edi');
      c.esp = u32(E - 0x80);
      r.ebp = 0;
      const n = () => m.i16(u32(x + 0x28));
      if (m.u16(u32(m.u32(u32(t + 0x1c)) + 0x2c)) === 0) {
        m.w32(u32(E + 4), 0);
        const clubs = m.u32(u32(t + 0x20));
        for (let i = 0; i < n();) {
          const row = r.edi = u32(m.u32(u32(m.u32(u32(t + 0x28)) + m.i8(x) * 4)) + i * 0x46);
          const a = m.i16(row), b = m.i16(u32(row + 8));
          if ([a, b].some(k => k !== -1 && m.u32(u32(clubs + k * 8)) === 0)) { h('8673'); tomorrow(m, c, x, u32(E - 0x64)); return; }
          if (a === -1 || b === -1) {
            // a place still open: what the round makes of it (vf +0x7c)
            h('8581');
            const L = u32(E - 0x58);
            for (const o of [4, 8, 0xc]) m.w32(u32(L + o), 0);
            m.w16(L, 0);
            m.w32(u32(E - 4), 0);
            if (a === -1) c.X(t, 0x7c, row, 0, L);
            if (m.i16(u32(row + 8)) === -1) { h('85b1'); c.X(t, 0x7c, row, 1, L); }
            for (let q = m.u32(u32(L + 4)), y; m.w32(u32(L + 0xc), q), q !== 0;) {
              h('85cc');
              y = m.u32(q); q = m.u32(u32(q + 4));
              m.w32(u32(L + 0xc), q);
              if (y === 0) break;
              if (m.u32(y) === 0) {
                h('85dd');                                                  // untested
                tomorrow(m, c, x, u32(E - 0x70));
                m.w32(u32(E - 0x70), DATE_VT);
                m.w32(u32(E - 4), NONE);
                c.A(0x00724ea0, L);
                return;
              }
            }
            m.w32(u32(E - 4), NONE);
            c.A(0x00724ea0, L);
          }
          m.w32(u32(E + 4), ++i);
        }
      }
      // game-day-s08.js: the round drawn, or its places filled as they stand
      if ((m.u16(u32(x + 0x20)) & 0x80a) !== 0) { h('8669'); c.A(0x00817ad0, t, x); }
      else if ((m.u16(u32(x + 0x20)) & 4) === 0) { h('86b3'); c.A(0x00818000, t, x); }
      c.A(0x00810f80, t, x, NONE);
      m.w8(u32(x + 0x4c), 0xa);
      if (n() < 2) return;
      // is a club of somebody's in it, and is it the first round shown
      h('86d4');
      if ((m.u16(u32(x + 0x20)) & 0x2004) === 4) { h('86dc'); return; }
      if (c.x(c.X(t, 0x34), 0x4c) !== 0 || c.x(c.X(t, 0x34), 0x58) !== 0) { h('86f5'); return; }
      c.A(0x00648b90, u32(E - 0x48));
      m.w32(u32(E - 4), 1);
      const part = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(E + 4), part);
      r.ebp = part;
      const open = i => {
        r.edi = u32(i);
        const y = c.X(t, 0x84, i);
        return y !== 0 && m.u8(u32(y + 6)) === 0xff && m.u32(y) !== 0 ? y : 0;
      };
      for (let i = i16(m.u16(u32(x + 0x2a)) + m.u16(u32(x + 0x2c)) - 1); i > -1; i--) {
        const y = open(i);
        if (y === 0) continue;
        h('876e');
        r.ebp = y;
        if (c.a(0x00649430, part, m.u32(y)) === 0) continue;
        // somebody's club: told whom it meets
        h('877f');
        if (c.a(0x0054fba0, u32(E - 0x48), m.u32(u32(t + 0x18)), t, x) === 0) continue;
        h('8792');
        c.A(0x0064fd50, part, u32(E - 0x48), m.u32(y), 1);
      }
      r.ebp = part;
      for (let i = i16(m.u16(u32(x + 0x2c)) - 1); i > -1; i--) {
        const y = open(i);
        if (y === 0) continue;
        h('87e0');
        if (c.a(0x00649430, part, m.u32(y)) !== 0) return;
      }
      r.edi = 0;
      for (let i = 0; i < i8(c.x(t, 0x70, 0)); r.edi = ++i) {
        const y = c.X(t, 0x74, i);
        if (y === x) return;
        h('880d');
        const f = m.u8(u32(y + 0x4c));
        if ((f & 2) !== 0 && (f & 4) === 0) { h('881a'); c.X(t, 0xa8, y, 1); }
      }
    } finally { done(); }
  });
  // 00810f80 (thiscall on a knock-out stage; a round, a tie or -1 for all of
  // them; ret 8): the ties whose clubs may not meet as drawn set right
  def(0x00810f80, 2, 'none', (R, t, x, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: x, ebp: u32(k), edi: t });
    const c = caller(R, u32(E - 0x18), r);
    const n = () => m.i16(u32(x + 0x28)), f = m.u16(u32(x + 0x20));
    if (i16(k) > -1) {
      m.w8(u32(E - 4), m.u8(x));
      if ((f & 0x20) !== 0) return;                                         // untested
      for (const [bit, a] of [[1, 0x008110b8], [0x1000, 0x0081115b], [0x80, 0x00811221], [0x40, 0x008112a1], [0x200, 0x0081130c],
        [0x400, 0x0081137b]]) if ((f & bit) !== 0) no(a);
      return;
    }
    r.esi = 0;
    for (let i = 0; i < n(); r.esi = ++i) c.A(0x00810f80, t, x, i);
    if ((m.u16(u32(x + 0x20)) & 0x16e1) !== 0) return;                      // untested
    m.w32(u32(E + 8), 0);
    for (let i = 0; i < n();) {
      const a = m.i16(u32(m.u32(u32(m.u32(u32(t + 0x28)) + m.i8(x) * 4)) + i * 0x46));
      if (a !== -1) {
        const y = m.u32(u32(m.u32(u32(t + 0x20)) + a * 8));
        m.w32(u32(E - 4), y);
        r.ebp = y; r.esi = u32(i);
        if (y !== 0 && c.A(0x0074f9c0, y) !== 0) {
          // nor may two of these meet
          for (let j = i + 1; r.esi = u32(j), j < n(); j++) {
            h('102d');
            const b = m.i16(u32(m.u32(u32(m.u32(u32(t + 0x28)) + m.i8(x) * 4)) + j * 0x46));
            const z = b === -1 ? 0 : m.u32(u32(m.u32(u32(t + 0x20)) + b * 8));
            if (z === 0) continue;
            m.w32(u32(E + 4), c.A(0x0074f9c0, z));
            // the tie's sides changed round when they would
            if (c.A(0x0074f9c0, y) === m.u32(u32(E + 4))) { h('107a'); c.A(0x0080ef80, t, m.u8(x), j); break; }
          }
        }
      }
      m.w32(u32(E + 8), ++i);
    }
  });
  // 008171a0 (thiscall on a knock-out stage; a round, a mark; ret 8): the
  // matches of its ties made
  def(0x008171a0, 2, 'u8', (R, t, x, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: x });
    const c = caller(R, u32(E - 0x10), r);
    const n = () => m.i16(u32(x + 0x28));
    if (n() > 0) m.w32(u32(E + 4), m.i8(x) * 4);
    for (let i = 0; i < n(); i++) {
      r.ebx = lo(r.ebx, i);
      const rows = m.u32(u32(m.u32(u32(t + 0x28)) + m.i32(u32(E + 4)))), y = r.esi = u32(rows + i * 0x46);
      if (m.u8(u32(y + 0x1f)) === 0) {
        m.w8(u32(y + 0x1f), 1);
        if ((k & 0xff) === 0) no(0x00817237);
      }
      if (m.u8(u32(y + 0x1f)) !== 1) continue;                              // untested
      m.w8(u32(y + 0x1f), 2);
      if (c.a(0x00814360, t, x, lo16(rows, i)) === 0) { h('71fd'); c.A(0x00815fb0, t, x, y); }
      if ((k & 0xff) === 0) no(0x0081722b);
    }
    m.w8(u32(x + 0x4c), 0xe);
    return 1;
  });
  // 00812240 (thiscall on a round; a tie; ret 4): its replayed one, if any
  def(0x00812240, 1, 'u32', (R, x, i) => (i16(i) < R.m.i8(u32(x + 0x60)) ? caller(R, u32(R.sp + 8), regs(R, {})).X(u32(x + 0x58), 0x1c, i) : 0));
  // 00811420 (thiscall on a stage; a round, a weekday; ret 8): the weekday
  // must be moved
  def(0x00811420, 2, 'u8', (R, t, x, day) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: x }));
    if (m.u8(u32(x + 0x60)) === 0) { h('142c'); if (c.x(c.X(t, 0x34), 0x44) === 0 && m.u8(u32(x + 0x32)) === 1 && (i16(day) === 7 || i16(day) === 1)) { h('1459'); return 1; } }
    return 0;
  });
  // 00649f00 (thiscall on a message): its end
  def(0x00649f00, 0, 'none', (R, t) => {
    const m = R.m;
    for (const o of [0x48, 0xc]) m.w32(u32(t + o), DATE_VT);
    m.w32(u32(t + 0x24), 0x00ab534c); m.w32(u32(t + 4), 0x00ab5e84); m.w32(u32(t), 0x00ab534c);
  });

  // 00814360 (thiscall on a knock-out stage; a round, a tie; ret 8): the
  // tie's match: made, its ground and day found, put in the day's list
  def(0x00814360, 2, 'u8', (R, t, x, i) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa8), state = u32(E - 4), G = 0x00d557e8;
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7e24a);
    try {
      save(R, u32(E - 0x98), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x30), t);
      const part = r.esi = c.A(PART, null, m.u8(0x00d0d30c));
      m.w32(u32(S + 0x2c), c.A(0x007ce5c0, m.u32(u32(part + 8))));
      m.w32(u32(S + 0x28), c.A(0x007ce5d0, m.u32(u32(part + 8))));
      r.ebx = NONE;
      for (const [bit, to, k] of [[1, 0x00d557e4, 3], [2, 0x00d557e0, 4]]) {
        if ((m.u8(G) & bit) !== 0) continue;
        h('43bb:' + bit);
        m.w32(G, m.u32(G) | bit);
        m.w32(state, bit - 1);
        m.w32(to, c.A(0x00466d50, m.u32(0x00d54f28), k));
        m.w32(state, NONE);
      }
      r.ebp = x;
      m.w8(u32(S + 0x20), m.u8(u32(x + 0x32)));
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(S + 0x24), news);
      c.A(0x00649e70, u32(S + 0x44));
      const row = u32(m.u32(u32(m.u32(u32(t + 0x28)) + m.i8(x) * 4)) + i16(i) * 0x46);
      m.w32(state, 2);
      m.w32(u32(S + 0x14), 0);
      // the round it leads to: the match two days before that one's
      const lead = m.i8(u32(row + 0x12)) > -1 ? m.u8(u32(row + 0x12)) : m.i8(u32(row + 0x18)) > -1 ? m.u8(u32(row + 0x18)) : -1;
      if (lead !== -1) { h('4480'); m.w32(u32(S + 0x14), c.X(t, 0x74, lead)); }
      const a = m.i16(row), b = m.i16(u32(row + 8));
      if (a === -1 || b === -1) { h('4885'); return 0; }                    // untested
      const A = u32(m.u32(u32(t + 0x20)) + a * 8), B2 = u32(m.u32(u32(t + 0x20)) + b * 8);
      m.w32(u32(S + 0x18), A); m.w32(u32(S + 0x1c), B2);
      r.esi = lo16(row, b); r.ebx = B2;
      const end = () => { c.A(0x00649f00, u32(S + 0x44)); return 1; };
      if (m.u32(A) === 0 || m.u32(B2) === 0) { h('4878'); return end(); }   // untested
      const p = c.A(NEW, null, 0x64);
      m.w32(u32(S + 0x34), p);
      m.w8(state, 3);
      if (p === 0) no(0x00814512);
      const o = r.esi = c.A(0x007b24f0, p);
      m.w8(state, 2);
      c.A(0x007b1650, o);
      const w = (k, v) => m.w16(u32(o + k), v), y = (k, v) => m.w8(u32(o + k), v), d = (k, v) => m.w32(u32(o + k), v);
      d(4, m.u32(u32(t + 0x18)));
      w(0x38, m.u16(u32(c.X(t, 0x34) + 0x7c)));
      d(0x3c, m.u32(u32(m.u32(u32(t + 0x1c)) + 4)));
      y(0x48, m.u8(u32(t + 8)));
      d(0x40, m.u32(u32(x + 0x1c)));
      y(0x49, m.u8(x)); y(0x4a, m.u8(x));
      w(0x4c, m.u16(u32(x + 0x22)));
      y(0x4e, m.u8(u32(x + 0x24))); y(0x4f, m.u8(u32(x + 0x25))); y(0x50, m.u8(u32(x + 0x3e)));
      d(0x10, m.u32(A)); d(0x18, m.u32(B2));
      w(0x2a, m.u16(u32(x + 0x16))); w(0x28, m.u16(u32(x + 0x14)));
      r.ebx = u32(o + 0x24);
      y(0x2c, m.u8(u32(x + 0x18)));
      y(0x51, m.u8(u32(x + 0x64)));
      w(0x60, m.u16(u32(c.X(t, 0x34) + 0xd2)));
      y(0x15, m.u8(u32(A + 4))); y(0x1d, m.u8(u32(B2 + 4)));
      const to = m.u32(u32(S + 0x14));
      const later7 = to !== 0 ? c.A(0x00995b80, u32(to + 0x10), u32(S + 0x38), 2) : c.A(0x00995c20, u32(x + 0x10), u32(S + 0x38), 7);
      w(0x36, m.u16(u32(later7 + 6))); w(0x34, m.u16(u32(later7 + 4)));
      const again = c.A(0x00812240, x, i);
      m.w32(u32(S + 0x14), again);
      if (again !== 0) {
        h('4615');
        c.A(0x00435240, r.ebx, c.A(0x00995c20, r.ebx, u32(S + 0x38), m.i8(u32(again + 1))));
        c.A(0x00616590, r.ebx, m.u16(u32(again + 2)));
        m.w8(u32(S + 0x20), m.u8(again));
      }
      if (m.u8(u32(x + 0x33)) !== 0) { h('4652'); y(0x4e, m.u8(u32(o + 0x4e)) | 4); }
      if (m.u8(u32(x + 0x34)) === 2) { h('465c'); d(0x44, m.u32(0x00d557e4)); }
      if (c.a(0x00811420, t, x, c.A(0x00976090, u32(o + 0x24))) !== 0) { h('4679'); c.A(0x007b4400, o, c.A(0x00976090, u32(o + 0x24))); }
      c.A(0x008b41e0, m.u32(u32(S + 0x28)), o, m.u32(u32(S + 0x20)));
      if (c.a(0x007da4a0, m.u32(u32(S + 0x2c)), o, 5) === 0) { h('46a5'); return end(); }   // untested
      m.w8(u32(S + 0x13), 0);
      for (let j = 0; j <= 1;) {
        r.edi = u32(o + 0x10 + 8 * j);
        if (c.a(0x00649430, news, m.u32(r.edi)) !== 0) {
          // a club of a person in play: told of it
          h('46c7');
          c.A(0x007b17a0, o, u32(S + 0x64), 0);
          const D = u32(o + 0x24), sw = (k, v) => m.w16(u32(S + k), v), sb = (k, v) => m.w8(u32(S + k), v), sd = (k, v) => m.w32(u32(S + k), v);
          sd(0x7c, m.u32(u32(o + 8)));
          sb(0x80, m.i8(u32(x + 0x34)) > 1 ? 1 : 0);
          sd(0x84, m.u32(r.edi));
          sd(0x88, m.u32(u32(o + 0x10 + (m.u8(u32(S + 0x13)) === 0 ? 8 : 0))));
          sw(0x92, m.u16(u32(D + 6))); sw(0x90, m.u16(u32(D + 4)));
          sb(0x94, m.u8(u32(D + 8)));
          sb(0x98, m.i16(u32(x + 0x28)) > 1 ? 1 : 0);
          sd(0x78, 0);
          c.A(0x0064fd50, news, u32(S + 0x44), m.u32(r.edi), 0);
        }
        m.w8(u32(S + 0x13), ++j);
      }
      r.edi = u32(o + 0x20);
      if (m.u8(u32(x + 0x34)) === 2) {
        // the second match, the sides the other way round
        h('4774');
        const p2 = c.A(NEW, null, 0x64);
        m.w32(u32(S + 0x34), p2);
        m.w8(state, 4);
        const o2 = p2 !== 0 ? c.A(0x007b24f0, p2) : 0, D = u32(o2 + 0x24);
        m.w32(u32(S + 0x14), o2);
        for (let k = 0; k < 0x64; k += 4) m.w32(u32(o2 + k), m.u32(u32(o + k)));
        r.esi = u32(o + 0x64); r.edi = u32(o2 + 0x64);
        m.w32(u32(o2 + 0x44), m.u32(0x00d557e0));
        m.w8(state, 2);
        const day = c.A(0x00995c20, u32(o + 0x24), u32(S + 0x38), m.u16(u32(x + 0x36)));
        r.edi = o2; r.esi = D;
        m.w16(u32(D + 6), m.u16(u32(day + 6))); m.w16(u32(D + 4), m.u16(u32(day + 4)));
        m.w8(u32(D + 8), m.u8(u32(day + 8)));
        if (m.i16(u32(x + 0x38)) > 0) { h('47fc'); c.A(0x00616590, D, m.u16(u32(x + 0x38))); }
        else { h('4806'); c.A(0x007a7150, m.u32(u32(c.X(m.u32(u32(o2 + 4)), 0x100) + 0x28)), o2); }
        m.w32(u32(o2 + 0x10), m.u32(B2)); m.w8(u32(o2 + 0x15), m.u8(u32(B2 + 4)));
        m.w32(u32(o2 + 0x18), m.u32(A)); m.w8(u32(o2 + 0x1d), m.u8(u32(A + 4)));
        if (c.a(0x00811420, t, x, c.A(0x00976090, D)) !== 0) { h('484e'); c.A(0x007b4400, o2, c.A(0x00976090, D)); }
        c.A(0x008b41e0, m.u32(u32(S + 0x28)), o2, m.u32(u32(S + 0x20)));
        c.A(0x007da4a0, m.u32(u32(S + 0x2c)), o2, 5);
      }
      return end();
    } finally { done(); }
  });

  // 008b2720 (thiscall on a sorted list; a key, a comparator; ret 8): the
  // place of the first of the entries equal to it
  def(0x008b2720, 2, 'u32', (R, t, key, cmp) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'edi');
    const base = m.u32(u32(t + 4));
    if (base === 0) { h('272a'); return 0; }                             // untested
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: u32(cmp), ebp: u32(key), edi: u32(t) });
    const c = caller(R, u32(E - 0x10), r);
    let p = r.esi = c.A(0x00a400a6, null, key, base, m.u32(u32(t + 8)), 4, cmp);
    if (p === 0) { h('2751'); return 0; }                                // untested
    while (p > base) {
      p = r.esi = u32(p - 4);
      m.w32(u32(E - 0x1c), 0x008b2767);                                     // (its return address: 007f18a0 has a byte of it)
      if (c.A(cmp, null, key, p) !== 0) return u32(p + 4);
    }
    return p;
  });
  // 008b2da0 (thiscall on the grounds' register; a ground, a date; ret 8): a
  // booking, in its place in the list +0x18
  def(0x008b2da0, 2, 'none', (R, t, x, d) => {
    const m = R.m, E = R.sp, L = u32(t + 0x18);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: u32(t) });
    const c = caller(R, u32(E - 8), r);
    const e = r.esi = c.A(NEW, null, 0xc);
    if (e === 0) return;                                                    // untested
    m.w32(u32(e + 4), DATE_VT);
    m.w32(e, x);
    m.w16(u32(e + 0xa), m.u16(u32(d + 6))); m.w16(u32(e + 8), m.u16(u32(d + 4)));
    r.edi = L;
    c.X(L, 8, e, c.A(0x009dd8c0, L, e, 0x008b26a0));
  });
  // 008b25f0 (two towns; ret 8): how far apart they are, by their places
  // (+0x24, +0x28)
  def(0x008b25f0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, by = o => Math.abs(f32(m, u32(a + o)) - f32(m, u32(b + o))), x = by(0x24), y = by(0x28);
    return u32(ftolAt(R, R.sp, 0x008b261f, Math.sqrt(y * y + x * x) * f64(m, 0x00c40e78)));
  });
  // 008b2830 (thiscall on the grounds' register; a match, a ground, is how
  // far the two sides have to go looked at, is its size; ret 0x10): how good
  // it is for the match, 0 for a ground of one of the two
  def(0x008b2830, 4, 'u32', (R, t, o, g, near, size) => {
    const m = R.m, E = R.sp, l = k => u32(E - k), SCORE = l(0x14), CAP = l(0x10);
    t = u32(t); o = u32(o); g = u32(g);
    save(R, l(0x14), 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebx: 0, ebp: t, edi: o }), c = caller(R, l(0x20), r);
    const one = () => m.u32(u32(o + 0x10)), two = () => m.u32(u32(o + 0x18)), own = x => c.A(0x0074f9c0, x);
    m.w32(l(0xc), t); m.w32(SCORE, 0x186a0); m.w32(CAP, 0);
    if ((one() !== 0 && own(one()) === g) || (two() !== 0 && own(two()) === g)) { h('2872'); return 0; }
    save(R, l(0x20), 'esi');
    c.esp = l(0x24);
    if ((near & 0xff) !== 0) {
      const g1 = r.esi = own(one()), g2 = own(two());
      const a = r.ebx = g1 !== 0 ? m.u32(u32(g1 + 0x20)) : 0, b = r.edi = g2 !== 0 ? m.u32(u32(g2 + 0x20)) : 0;
      const w = r.esi = m.u32(u32(g + 0x20));
      if (a !== 0 && b !== 0 && w !== 0) {
        const far = (x, y) => c.A(0x008b25f0, t, x, y);
        const d = i32(far(a, b));
        r.ebx = t; r.ebp = u32(d);
        m.w32(l(8), d);
        const d1 = i32(far(a, w));
        m.w32(u32(E + 0xc), d1);
        const d2 = i32(far(b, w)), top = Math.max(d1, d2);
        m.w32(l(0xc), d2);
        if (d < 0x1e) {
          const k = [0xf, 0x1e, 0x32, 0x64].findIndex(v => top < v);
          h('28ff:' + k);
          m.w32(SCORE, k < 0 ? 0x2710 : [0x30d40, 0x2bf20, 0x13880, 0x9c40][k]);
        } else if (top < f64(m, 0x00c01cc0) * d) { h('2992'); m.w32(SCORE, 0x30d40); } else {
          const lim = d * f64(m, 0x00bfe1b0);
          w64(m, l(8), lim);
          if (!(top < lim)) { h('29c4'); m.w32(SCORE, 0xc350); } else h('29cc');
        }
      } else h('28b7');                                                      // untested
    }
    if ((size & 0xff) === 0) { h('2aff'); return m.u32(SCORE); }             // untested
    if (one() !== 0 && two() !== 0) {
      r.esi = o;
      const land = x => m.u32(u32(x + 0x1c));
      if (c.x(land(one()), 0x18) !== 0 && c.x(land(two()), 0x18) !== 0) {
        const n = i32(m.u32(u32(land(two()) + 0xa8)) + m.u32(u32(land(one()) + 0xa8)));
        h(n < 0x1388 ? '2a2a' : '2a28');
        m.w32(CAP, n < 0x1388 ? 0x1388 : n);
      } else { h('2a34'); m.w32(CAP, 0xea60); }
    } else h('29e1');                                                        // untested
    const v = m.i32(u32(g + 0x28)), cap = m.i32(CAP), s = m.i32(SCORE);
    m.w32(u32(E + 0xc), v);
    if (v > cap) { h('2a4d'); m.w32(SCORE, 2 * s); return u32(2 * s); }
    const k = [[0x00ae5260, 0x00beda40], [0x00ab5ec8, 0x00adb5d8], [0x00ae87d8, 0x00ae87d8], [0x00afbe08, 0x00afbe08]]
      .find(q => v < f64(m, q[0]) * cap);
    h('2a64:' + (k ? k[0].toString(16) : ''));
    if (k) m.w32(SCORE, withRegs(R, r, () => ftolAt(R, c.esp, 0x008b2afb, s * f64(m, k[1]))));
    return m.u32(SCORE);
  });
  // 008b3940 (thiscall on the grounds' register; a match, a town, which one;
  // ret 0xc): that town's so-many-th ground for it
  def(0x008b3940, 3, 'none', (R, t, o, k, n) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44);
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a86048);
    try {
      save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, edi: o, ebx: 0 });
      const c = caller(R, S, r);
      const w = (a, v) => m.w32(u32(S + a), v);
      w(0x14, t); w(0x2c, 0x00c40e68); w(0x40, 0); w(0x20, u32(S + 0x2c)); w(0x1c, 0); w(0x24, 0);
      m.w8(u32(S + 0x28), 0); m.w8(u32(S + 0x13), 0);
      const comp = m.u32(u32(o + 4));
      let best = false;
      if (comp !== 0 && c.A(0x007b4c00, comp, 0) === 0) {
        h('399d');
        if (m.u8(u32(m.u32(u32(o + 0x10)) + 0x24)) === 1) { best = true; m.w8(u32(S + 0x13), 1); }
      }
      r.ebp = c.A(0x0074d2f0, m.u32(u32(o + 0x18)));
      if (c.A(0x0074d2f0, m.u32(u32(o + 0x10))) === r.ebp) { h('39c1'); m.w8(u32(S + 0x28), 1); }
      w(0x34, k);
      let p = c.A(0x008b2720, t, u32(S + 0x20), 0x008b2680);
      m.w32(u32(E + 8), p);
      w(0x18, 0);
      // is a ground out of use that day (closed, or its works on)
      const shut = g => {
        const f = m.u8(u32(g + 0x38)), closed = m.u8(u32(g + 0x41)) !== 0;
        if (!closed && (f & 0xc) === 0) return false;
        h('3a0a');
        const G = r.edi = m.u32(0x00d54f24), L = m.u32(G), cnt = () => m.i32(u32(L + 8));
        r.esi = 0;
        for (let i = 0; i < cnt(); r.esi = ++i) {
          const w = c.X(L, 0x24, i);
          if (m.u32(u32(w + 0x10)) !== g) continue;
          const y = m.u16(u32(o + 0x2a)), day = m.i16(u32(o + 0x28)), at = (f & 4) !== 0 ? 0x24 : 0x1c;
          const y2 = m.u16(u32(w + at + 2)), day2 = m.i16(u32(w + at));
          h('3a45:' + at);
          return at === 0x24 ? (y !== y2 ? y < y2 : day < day2) : (y !== y2 ? y > y2 : day > day2);
        }
        if (!closed) { h('3a3f'); return (f & 4) !== 0; }
        return true;
      };
      const next = () => {
        const q = u32(p + 4);
        return q > u32(m.u32(u32(t + 4)) + m.u32(u32(t + 8)) * 4 - 4) || m.u32(u32(m.u32(q) + 8)) !== u32(k) ? 0 : q;
      };
      for (let i = 0; p !== 0; w(0x18, ++i)) {
        const y = r.ebx = m.u32(p), g = r.ebp = m.u32(u32(y + 4));
        const out = shut(g);
        r.edi = o; r.esi = t;
        if (out) {
          h('3a97');
          w(0x18, --i);
          p = next();
          if (p === 0) h('3ad8');
        } else {
          if (best) {
            h('3af5');
            const v = c.A(0x008b2510, t, o, g);
            if (i32(v) > m.i32(u32(S + 0x1c))) { h('3b33'); w(0x24, g); w(0x1c, v); }
          } else {
            if (i8(n) === i) { m.w32(u32(o + 8), g); return; }
            if (i8(n) === -1) {
              h('3b1a');
              const v = c.A(0x008b2830, t, o, g, m.u32(u32(S + 0x28)), 1);
              if (i32(v) > m.i32(u32(S + 0x1c))) { w(0x24, g); w(0x1c, v); }
            }
          }
          p = next();
          if (p === 0) h('3b65');
        }
        m.w32(u32(E + 8), p);
      }
      h('3b82');
      m.w32(u32(o + 8), m.u32(u32(S + 0x24)));
    } finally { done(); }
  });
  // 008b41e0 (thiscall on the grounds' register; a match, a kind of ground;
  // ret 8): the ground of a match on neutral soil
  def(0x008b41e0, 2, 'none', (R, t, o, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); o = u32(o);
    save(R, u32(E - 8), 'ebp', 'esi', 'edi');
    m.w32(u32(S + 0x10), 0); m.w8(u32(S + 0xc), 0xff);
    if (o === 0) return;                                                    // untested
    m.w32(u32(o + 8), 0);
    let k = kind & 0xff;
    if (k === 0x11) return;                                                 // untested
    const r = regs(R, { ebp: t, esi: o, edi: 0 });
    const c = caller(R, S, r);
    const comp = m.u32(u32(o + 4));
    const kindNow = () => m.u8(u32(E + 8)), asked = v => m.w8(u32(S + 0xc), v);
    if (k === 0x10) {
      // the competition chooses it
      h('4212');
      if (c.x(comp, 0xa0, o, u32(E + 8)) !== 0) return;
      k = kindNow();                                                        // untested from here
      if (k === 0x10) { k = 1; m.w8(u32(E + 8), 1); }
    }
    if (k === 0x12 || k === 0x13) { h('442d'); c.A(0x007b89c0, comp, o, m.u32(u32(E + 8))); return; }
    if (k === 1) {
      h('424e');
      if (c.a(0x008b37b0, t, o, u32(E + 8), u32(S + 0x10)) !== 0) return;
      h('4268');
      r.edi = m.u32(u32(S + 0x10));
      k = kindNow();
    }
    if (k === 4) {                                                          // untested
      const g = c.X(comp, 0x64);
      m.w32(u32(o + 8), g);
      if (g !== 0) return;
      k = 7;
      m.w8(u32(E + 8), 7);
    }
    if (k === 2 || k === 5) {
      // the competition's place, or the home side's own nation
      h('4297');
      if (comp !== 0 && c.A(0x007b4c00, comp, 0) !== 0) { h('42a9'); r.edi = m.u32(u32(c.A(0x007b4c00, comp, 0) + 4)); }   // untested
      else r.edi = c.A(0x0074d2f0, m.u32(u32(o + 0x10)));
      if (kindNow() === 2) { h('42c9'); m.w32(u32(o + 8), c.A(0x008b38d0, t, r.edi, u32(o + 0x24), o)); }                  // untested
      const g = m.u32(u32(o + 8));
      if (g !== 0) { r.esi = u32(o + 0x24); c.A(0x008b2da0, t, g, r.esi); return; }                                         // untested
      m.w8(u32(E + 8), 3);
    } else if (k !== 3) {
      if (r.edi !== 0) { h('43e6'); asked(k - 6); } else {                  // untested
        const x = c.A(0x007b4c00, comp, 0), n = kindNow();
        const two = x === 0 ? 0 : m.u32(u32(x + 8));
        if (x === 0) { h('43d3'); r.edi = m.u32(u32(comp + 0x4c)); asked(n - 6); }   // untested
        else if (two === 0) { r.edi = m.u32(u32(x + 4)); asked(n - 6); } else {
          // a competition of two places: the even kinds the one, the odd the other
          h('4325');                                                        // untested
          const odd = n === 7 || n === 9 || n === 0xb || n === 0xd || n === 0xf;
          r.edi = odd ? two : m.u32(u32(x + 4));
          if (odd) asked((n - 7) >> 1);
          else if (n === 6 || n === 8 || n === 0xa || n === 0xc || n === 0xe) asked((n - 6) >> 1);
        }
      }
      m.w8(u32(E + 8), 3);
    }
    if (r.edi === 0) { h('43f5'); r.edi = c.A(0x0074d2f0, m.u32(u32(o + 0x10))); }   // untested
    c.A(0x008b3940, t, o, r.edi, m.u32(u32(S + 0xc)));
    if (m.u32(u32(o + 8)) !== 0) { h('4414'); c.A(0x008b2da0, t, m.u32(u32(o + 8)), u32(o + 0x24)); }
    m.w8(u32(o + 0xc), 1);
  });

  // ---- a match put in the days' list --------------------------------------------------------

  // 004684b0 (thiscall on a list on the stack): its end
  def(0x004684b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'edi');
    if (m.u32(u32(t + 4)) === 0) return;
    h('84ba');
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x10), r);
    for (let q = m.u32(u32(t + 4)); q !== 0; m.w32(u32(t + 4), q)) {
      const at_ = r.esi = q, y = r.ebx = m.u32(q);
      q = r.ebp = m.u32(u32(q + 4));
      if (y !== 0) { c.A(0x00461420, y); c.A(DELETE, null, y); }
      c.A(DELETE, null, at_);
    }
  });
  // 0074f170 (thiscall on a club; a year; ret 4): the years it has matches
  def(0x0074f170, 1, 'none', (R, t, y) => {
    const m = R.m;
    if ((y & 0xffff) < m.u16(u32(t + 0xb8))) m.w16(u32(t + 0xb8), y);
    if ((y & 0xffff) > m.u16(u32(t + 0xba))) m.w16(u32(t + 0xba), y);
  });
  // 007b16a0 (thiscall on a match)
  def(0x007b16a0, 0, 'none', (R, t) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    const m = R.m, x = m.u32(u32(t + 0x3c));
    if (x !== 0 && caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) })).X(x, 8) === 0x49) {
      h('16b4');
      if (m.u32(u32(t + 0x40)) === 0) no(0x007b16bb);
    }
  });
  // a time of day (quarters of an hour from six o'clock, 1 the first) as
  // hours and minutes
  const clock = b => { const x = i8(b) - 1; return i16((div(x, 4) + 6) * 100 + (x % 4) * 15); };
  // 007da4a0 (thiscall on the fixtures; a match, how many days it may be
  // moved to; ret 8): put in the list, on its day when no club of it is busy
  def(0x007da4a0, 2, 'u8', (R, t, o, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), state = u32(E - 4), G = 0x00d554b4, FX = 0x00d554b0;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a7b7d9);
    try {
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: 0 });
      const c = caller(R, S, r);
      const w = (a, v) => m.w32(u32(S + a), v);
      w(0x10, t); w(0x30, 0); w(0x34, 0); w(0x38, 0); m.w16(u32(S + 0x2c), 0); m.w32(state, 0);
      if ((m.u8(G) & 1) === 0) {
        h('a4e2');
        m.w32(G, m.u32(G) | 1); m.w8(state, 1);
        m.w32(FX, c.A(PART, null, m.u8(0x00d0d30c)));
      }
      w(0x14, 0x00c11f14); w(0x18, 0); m.w16(u32(S + 0x1c), 0);
      r.esi = o;
      m.w8(state, 2);
      c.A(0x007b16a0, o);
      r.edi = u32(o + 0x24);
      const y = m.u16(u32(o + 0x2a)), now = m.u16(DATE + 6);
      // a day that is gone: only a match of a kind that may be (slot 0)
      if (!(y > now || (y === now && m.i16(u32(o + 0x28)) > m.i16(DATE + 4))) && c.x(o, 0) === 0) {
        // three days from now, at the hour of its nation
        h('a555');                                                          // untested
        const day = c.A(0x00995c20, DATE, u32(S + 0x20), 3), f = u32(o + 0x24);
        m.w16(u32(f + 6), m.u16(u32(day + 6))); m.w16(u32(f + 4), m.u16(u32(day + 4))); m.w8(u32(f + 8), m.u8(u32(day + 8)));
        w(0x20, DATE_VT);
        const own = () => c.A(0x007af630, o);
        if (own() !== 0 && m.u32(u32(own() + 0x28)) !== 0) c.A(0x00616590, f, c.A(0x007a7150, m.u32(u32(own() + 0x28)), o));
      }
      const timed = () => m.u8(u32(o + 0x2c)) !== 0 && clock(m.u8(u32(o + 0x2c))) !== 0;
      if (!timed()) {
        // no time of day yet: the competition's, or three in the afternoon
        h('a5e8');
        const comp = m.u32(u32(o + 4)), plan = () => c.X(m.u32(u32(o + 4)), 0x100);
        if (comp !== 0 && plan() !== 0 && m.u32(u32(plan() + 0x28)) !== 0) c.A(0x007a7150, m.u32(u32(plan() + 0x28)), o);
        if (!timed()) m.w8(u32(o + 0x2c), 0x25);
      }
      const got = c.A(0x007d90c0, t, o, u32(S + 0x2c), k, u32(S + 0x14), u32(E + 4)) & 0xff;
      r.ebx = lo(t, got);
      if (got !== 0 && m.u8(u32(E + 4)) !== 0 && m.u8(u32(E + 8)) !== 0) {
        h('a68a');
        if (c.a(0x007dad20, t, o, u32(S + 0x2c)) !== 0) {
          h('a69d');
          c.A(0x007506c0, u32(S + 0x14));
          m.w32(state, NONE);
          m.w32(u32(S - 4), 0x007da9a8);                                    // (as at the end)
          c.A(0x004684b0, u32(S + 0x2c));
          return 1;
        }
      }
      if (got >= m.u8(u32(o + 0x4f)) && m.u8(u32(E + 8)) !== 0) {
        // no day for it: given back to its competition, with the first match in its way
        h('a6c0');
        const q = m.u32(u32(S + 0x30));
        w(0x38, q);
        if (q !== 0) { w(0x38, m.u32(u32(q + 4))); r.ebp = m.u32(q); }
        if (c.x(m.u32(u32(o + 4)), 0x58) === 0) {
          // a competition that takes none back: put on another day
          h('a76b');                                                        // untested
          r.edi = t;
          m.w8(u32(E + 8), c.A(0x007d9320, t, o, r.ebp, 0));
          const v = c.A(0x007da4a0, t, o, m.u32(u32(E + 8))) & 0xff;
          r.ebx = lo(r.ebx, v);
          r.esi = 0;
          w(0x14, 0x00c11f14);
          if (m.u32(u32(S + 0x18)) !== 0) { c.A(FREE, null, m.u32(u32(S + 0x18))); w(0x18, 0); }
          m.w16(u32(S + 0x1c), 0);
          m.w32(state, NONE);
          c.A(0x004684b0, u32(S + 0x2c));
          return v;
        }
        r.ebx = 0;
        const home = m.u32(u32(o + 0x10));
        c.X(m.u32(u32(o + 4)), 0xf0, o, r.ebp, 0, 0, 0, lo(home, m.u8(u32(home + 0x24)) === 1 ? 1 : 0));
        m.w32(o, 0x00ae4b00); m.w32(u32(o + 0x30), DATE_VT); m.w32(u32(o + 0x24), DATE_VT);
        c.A(DELETE, null, o);
        w(0x14, 0x00c11f14);
        if (m.u32(u32(S + 0x18)) !== 0) { c.A(FREE, null, m.u32(u32(S + 0x18))); w(0x18, 0); }
        m.w16(u32(S + 0x1c), 0);
        m.w32(state, NONE);
        c.A(0x004684b0, u32(S + 0x2c));
        return 0;
      }
      r.edi = t;
      c.A(0x007d8a20, t, o);
      const seasons = () => c.A(0x007ce620, m.u32(u32(m.u32(FX) + 8)));
      if (c.a(0x007b1b30, o) !== 0 && c.x(o, 0) === 0) {
        h('a7fb');
        c.A(0x0080bce0, c.under([o], seasons), o);
        c.A(0x007f1d50, c.under([o], () => c.A(0x007f1790, null)), o);
      }
      if (m.u8(u32(m.u32(u32(o + 0x10)) + 0x24)) === 1) c.A(0x0080e680, c.under([o, 0], seasons), o, 0);
      c.A(0x007d79c0, t, o);
      if (m.u16(u32(S + 0x2c)) !== 0) {
        // those it puts out: each found another day, as a match of its own
        // (game-day-s08.js)
        h('a857');
        w(0x38, m.u32(u32(S + 0x30)));
        for (;;) {
          const q = m.u32(u32(S + 0x38));
          r.ebp = 0;
          if (q === 0) break;
          const y = r.ebp = m.u32(q);
          w(0x38, m.u32(u32(q + 4)));
          if (y === 0) break;                                               // untested
          r.ebx = c.A(0x007b1d30, y);
          r.edi = 0;
          if (m.i16(u32(S + 0x1c)) > 0) no(0x007da892);
          if (c.a(0x007d6f10, t, y, 0) === 0) continue;
          h('a8bc');
          if (c.x(m.u32(u32(y + 4)), 0x58) !== 0) { h('a8c8'); c.X(m.u32(u32(y + 4)), 0xf0, y, o, 0, 0, 0, 1); continue; }
          const p = c.A(0x009740c0, null, 0x64);
          m.w32(u32(E + 4), p);
          m.w8(state, 3);
          const n = r.edi = p !== 0 ? c.A(0x007b24f0, p) : 0;
          m.w8(state, 2);
          c.A(0x007b1b20, n, y);
          r.ebx = t;
          m.w8(u32(E + 8), c.A(0x007d9320, t, n, o, 0));
          c.A(0x007da4a0, t, n, m.u32(u32(E + 8)));
          c.A(0x007da3a0, t, n, o, 0);
        }
        r.ebp = 0;
      }
      if (m.u16(u32(S + 0x1c)) !== 0) no(0x007da94c);
      w(0x14, 0x00c11f14);
      if (m.u32(u32(S + 0x18)) !== 0) no(0x007da984);
      m.w16(u32(S + 0x1c), 0);
      m.w32(state, NONE);
      m.w32(u32(S - 4), 0x007da9a8);                                        // (left on the dead stack)
      c.A(0x004684b0, u32(S + 0x2c));
      return 1;
    } finally { done(); }
  });
  // 007d8a20 (thiscall on the fixtures; a match; ret 4): put in its day's
  // list of this year
  def(0x007d8a20, 1, 'u8', (R, t, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), state = u32(E - 4);
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a7b568);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
      for (const a of [0x14, 0x18, 0x1c]) m.w32(u32(S + a), 0);
      m.w16(u32(S + 0x10), 0);
      const y = m.u16(u32(o + 0x2a));
      const r = regs(R, { ebx: t, ebp: 0, esi: o, edi: y });
      const c = caller(R, S, r);
      m.w32(state, 0);
      c.A(0x0074f170, m.u32(u32(o + 0x10)), y);
      c.A(0x0074f170, m.u32(u32(o + 0x18)), y);
      if (y !== m.u16(u32(t + 0x5ba))) {
        // a match of the other year: the other list's
        h('8b1e');
        const other = m.u32(u32(t + 0x5c0));
        if (m.u16(u32(other + 0x5ba)) !== y) no(0x007d8b2d);
        const v = c.A(0x007d8a20, other, o);
        r.ebx = lo(t, v);
        m.w32(state, NONE);
        c.A(0x004684b0, u32(S + 0x10));
        return v & 0xff;
      }
      // the list of its kind of day: another one by what 007af630 gives
      const k = c.x(m.u32(u32(m.u32(u32(o + 0x10)) + 0x1c)), 0x18) !== 0
        ? m.u8(u32(c.A(0x007af630, o) + 0x2c)) : m.u8(0x00d25c34);
      m.w8(u32(E + 4), k);
      c.X(m.u32(u32(m.u32(u32(t + m.i16(u32(o + 0x28)) * 4)) + i8(k) * 4)), 4, o);
      const tie = () => m.u32(u32(o + 0x44));
      if (tie() !== 0 && (c.X(tie(), 8) === 3 || c.X(tie(), 8) === 4)) c.A(0x007d7770, t, o, m.u32(u32(E + 4)));
      m.w8(u32(t + 0x5b8), 1);
      m.w32(state, NONE);
      c.A(0x004684b0, u32(S + 0x10));
      return 1;
    } finally { done(); }
  });
  // 007d79c0 (thiscall on the fixtures; a match; ret 4)
  def(0x007d79c0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a7b4d0);
    try {
      save(R, u32(E - 0x3c), 'esi', 'edi');
      const r = regs(R, { esi: o, edi: NONE }), c = caller(R, u32(E - 0x44), r);
      if (c.x(m.u32(u32(o + 4)), 0x54) !== 0 || i16(c.A(0x007b1d30, o)) > -1) return;
      save(R, u32(E - 0x44), 'ebx', 'ebp');
      // a country's team: the days round the match kept in its calendar,
      // under a number of their own that both sides share (+0x60)
      c.esp = u32(E - 0x4c);
      const day = u32(o + 0x24), COUNT = 0x00d5546c, state = u32(E - 4);
      const take = () => { r.edi = m.u32(COUNT); m.w16(COUNT, m.u16(COUNT) + 1); };
      if (m.u8(u32(m.u32(u32(o + 0x10)) + 0x24)) === 1) {
        h('7a0d');
        take();
        r.ebp = day;
        m.w16(u32(o + 0x60), r.edi);
        const to = r.ebx = c.A(0x00995c20, day, u32(E - 0x3c), 1);
        m.w32(state, 0);
        const from = c.A(0x00995b80, day, u32(E - 0x30), 1);
        const comp = r.ebp = m.u32(u32(o + 4));
        m.w8(u32(E + 4), m.u8(u32(comp + 0x8d)));
        m.w8(state, 1);
        c.A(0x007d7030, null, m.u32(u32(o + 0x10)), from, to, 3, r.edi, m.u32(u32(E + 4)));
        m.w32(state, NONE);
      }
      if (m.u8(u32(m.u32(u32(o + 0x18)) + 0x24)) === 1) {
        h('7a80');
        if (i16(r.edi) < 0) take();                                          // untested
        r.ebx = day;
        m.w16(u32(o + 0x60), r.edi);
        const to = r.ebp = c.A(0x00995c20, day, u32(E - 0x24), 1);
        m.w32(state, 2);
        const from = c.A(0x00995b80, day, u32(E - 0x18), 1);
        const k = m.u8(u32(m.u32(u32(o + 4)) + 0x8d));
        m.w8(state, 3);
        c.A(0x007d7030, null, m.u32(u32(o + 0x18)), from, to, 3, r.edi, k);
      }
    } finally { done(); }
  });
  // 0080bce0 (thiscall on the seasons' part; a match; ret 4)
  def(0x0080bce0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, G = 0x00d55778;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a7de69);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 1, ebp: t });
      const c = caller(R, u32(E - 0x28), r);
      if ((m.u8(G) & 1) === 0) {
        h('bd0c');
        m.w32(G, m.u32(G) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d55774, c.A(PART, null, m.u8(0x00d0d30c)));
        m.w32(u32(E - 4), NONE);
      }
      r.edi = o;
      if (c.x(m.u32(u32(o + 4)), 0x54) !== 0) return;
      // two countries: a match of their young teams the day after
      h('bd4b');
      const p = c.A(NEW, null, 0x64);
      m.w32(u32(E + 4), p);
      m.w32(u32(E - 4), 1);
      const n = r.esi = p !== 0 ? c.A(0x007b24f0, p) : 0;
      m.w32(u32(E - 4), NONE);
      if (n === 0) return;                                                  // untested
      c.A(0x007b1650, n);
      m.w32(u32(n + 0x10), c.A(0x00752b10, m.u32(u32(m.u32(u32(o + 0x10)) + 0x1c)), 0xa));
      m.w32(u32(n + 0x18), c.A(0x00752b10, m.u32(u32(m.u32(u32(o + 0x18)) + 0x1c)), 0xa));
      m.w8(u32(n + 0x50), 9);
      m.w32(u32(n + 4), m.u32(u32(t + 0x10)));
      m.w8(u32(n + 0x4f), 1);
      const d = c.A(0x00995b80, u32(o + 0x24), u32(E - 0x18), 1), at_ = r.edi = u32(n + 0x24);
      m.w16(u32(at_ + 6), m.u16(u32(d + 6))); m.w16(u32(at_ + 4), m.u16(u32(d + 4))); m.w8(u32(at_ + 8), m.u8(u32(d + 8)));
      r.ebx = DATE_VT;
      m.w32(u32(E - 0x18), DATE_VT);
      c.A(0x00616590, at_, c.A(0x007a7150, m.u32(u32(c.A(0x007af630, n) + 0x28)), n));
      if (m.u32(u32(n + 0x10)) === 0 || m.u32(u32(n + 0x18)) === 0) no(0x0080be4f);
      const who = a => c.under([n, 5], () => c.A(a, m.u32(u32(m.u32(0x00d55774) + 8))));
      c.A(0x008b41e0, who(0x007ce5d0), n, 5);
      c.A(0x007da4a0, who(0x007ce5c0), n, 5);
    } finally { done(); }
  });
  // 007f1d50 (thiscall on a part; a match; ret 4)
  def(0x007f1d50, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7cf9b);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi', 'edi');
      const a = m.u32(u32(o + 0x10)), b = m.u32(u32(o + 0x18));
      if (m.u8(u32(a + 0x24)) === 1 && m.u8(u32(b + 0x24)) === 1 && m.u32(u32(a + 0x20)) === 0 && m.u32(u32(b + 0x20)) === 0
        && m.i16(u32(t + 0x58)) <= 0x7d0) {
        h('1d9b');
        const r = regs(R, { ebp: u32(o), esi: a, edi: b });
        saveReg(R, u32(E - 0x20), 'ebx');
        const c = caller(R, u32(E - 0x20), r);
        const p = r.ebx = c.A(NEW, null, 0xc);
        m.w32(u32(E + 4), p);
        m.w32(u32(E - 4), 0);
        const day = m.u16(u32(o + 0x2a));
        const x = p === 0 ? 0 : c.A(0x007f1a50, p, ...(() => {
          const y = c.under([day], () => c.A(0x0074d2f0, b));
          return [c.under([y, day], () => c.A(0x0074d2f0, a)), y, day];
        })());
        m.w32(u32(E - 4), NONE);
        c.X(u32(t + 0x50), 4, x);
      }
    } finally { done(); }
  });
  // 007d57b0 (thiscall on the fixtures; a match, a number; ret 8): it is
  // moved further when its competition is of two kinds
  def(0x007d57b0, 2, 'u8', (R, t, o, k) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: o }));
    const x = m.u32(u32(o + 4));
    if (c.x(x, 0x34) === 0 && c.x(x, 0x30) === 0) return 0;
    h('57d1');
    save(R, u32(E - 4), 'ebx', 'edi');
    c.esp = u32(E - 0xc);
    for (const [i, a] of [0x10, 0x18].entries()) {
      const club = m.u32(u32(o + a));
      const team = c.A(0x0074d2e0, club);
      c.r.ebx = u32(k); c.r.edi = team;
      if (team === 0 || c.a(0x00754f30, team) === 0 || m.u32(u32(club + 0x20)) !== 0) continue;
      h('57fa:' + i);
      if (i === 1) c.r.esi = u32(o + 0x24);
      if (i8(c.A(0x00756f90, team, u32(o + 0x24), k)) > 2) { h('583d'); return 1; }
    }
    return 0;
  });
  // 007d90c0 (thiscall on the fixtures; a match, a list, how many days to
  // try, a list of them, a mark or 0; ret 0x14): the days about its own
  // looked at, how good the best of them is
  def(0x007d90c0, 5, 'u8', (R, t, o, clash, k, more, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc8);
    t = u32(t); o = u32(o); mark = u32(mark);
    const done = seh(R, E, 0x00a7b63b);
    try {
      save(R, u32(E - 0xb8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t, edi: mark });
      r.ebx = lo(r.ebx, 0);
      const c = caller(R, S, r);
      const b = (a, v) => m.w8(u32(S + a), v), w = (a, v) => m.w16(u32(S + a), v);
      w(0x1a, 0x76c); w(0x18, 0); m.w32(u32(S + 0x14), 0x00add61c); b(0x1c, 0);
      m.w32(u32(E - 4), 0); b(0x11, 0);
      if (mark !== 0) m.w8(mark, 1);
      r.esi = o;
      b(0x24, c.A(0x007d6480, t, u32(S + 0x58), 0, o, 0));
      b(0x12, 0);
      if (i8(k) > 0) { r.ebx = u32(more); r.edi = DATE_VT; }
      for (let i = 0; i < i8(k);) {
        const take = (x, p) => { w(0x1a, m.u16(u32(x + 6))); w(0x18, m.u16(u32(x + 4))); b(0x1c, m.u8(u32(x + 8))); if (p) m.w32(u32(S + p), DATE_VT); };
        if (i === 0) { take(u32(o + 0x24), 0); b(0x20, 0); }
        else if (i <= 4) {
          h('9150:' + i);
          const p = [0, 0x4c, 0x28, 0x34, 0x40][i], n = i < 3 ? 1 : 2;
          take(c.A((i & 1) !== 0 ? 0x00995b80 : 0x00995c20, u32(o + 0x24), u32(S + p), n), p);
          b(0x20, n);
        }
        const v = c.A(0x007d7dd0, t, u32(S + 0x14), m.u32(u32(S + 0x20)), o, clash, u32(S + 0x58), m.u32(u32(S + 0x24)), more, u32(S + 0x13)) & 0xff;
        if (m.u8(u32(S + 0x13)) === 0 && mark !== 0) { h('928a'); m.w8(mark, 0); }
        if (v > m.u8(u32(S + 0x11))) {
          h('9293');
          b(0x11, v);
          if (v >= m.u8(u32(o + 0x4f))) return v;
        }
        b(0x12, ++i);
      }
      r.edi = mark;
      const best = m.u8(u32(S + 0x11));
      r.ebx = lo(r.ebx, best);
      if (best < m.u8(u32(o + 0x4f)) && c.a(0x007d57b0, t, o, k) !== 0) { h('92d9'); b(0x11, 9); return 9; }
      if (best === 0 && mark !== 0) m.w8(mark, 0);
      return best;
    } finally { done(); }
  });
  // 007d7dd0 (thiscall on the fixtures; a date, how far from its own day, a
  // match, two lists, the first of them and how many, a list, a mark; ret
  // 0x20): how good that day is for the match
  def(0x007d7dd0, 8, 'u8', (R, t, d, far, o, clash, days, num, more, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); d = u32(d); o = u32(o); days = u32(days);
    const done = seh(R, E, 0x00a7b7fb);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: o, esi: u32(out), edi: t });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x14), t);
      m.w8(u32(S + 0x13), 0); m.w8(u32(S + 0x12), 0);
      if (u32(out) !== 0) m.w8(u32(out), 1);
      if ((far & 0xff) === 0) {
        h('7e17');
        const free = m.u32(u32(o + 4)) === 0;
        if (free) h('7e56');
        const x = free ? 0 : m.u32(u32(c.A(0x007af630, o) + 0x28));
        r.ebx = d;
        if (!free && c.a(0x007a6db0, x, d, o) === 0) { h('7e39'); if (u32(out) !== 0) m.w8(u32(out), 0); return 0xa; }
        r.esi = u32(more);
        for (const a of [0x10, 0x18]) {
          if (c.a(0x007d6390, t, m.u32(u32(o + a)), o, d, more, u32(S + 0x12), NONE) !== 0) {
            h(a === 0x10 ? '7e77' : '7ea7');
            if (u32(out) !== 0) m.w8(u32(out), 0);
            if (m.u8(u32(S + 0x12)) !== 0) { h('8141'); return 0xa; }
          }
        }
      }
      // the match e stands in the way (a club of it, or the same ground at
      // the same time): kept in the list `clash` when it counts for less, or
      // -1; else how much it counts
      const busy = (e, near) => {
        h('7fe9');
        if (c.x(e, 0) !== 0) no(0x007d8136);
        r.esi = u32(e + 0x24);
        const y = m.u16(u32(e + 0x2a)), now = m.u16(DATE + 6);
        if (y < now || (y === now && m.i16(u32(e + 0x28)) <= m.i16(DATE + 4))) no(0x007d8136);
        const mine = m.u8(u32(o + 0x4f));
        if (m.u8(u32(e + 0x4f)) === 1 && mine === 1) {
          h('8032');
          if ((far & 0xff) !== 0) return -1;
          if (near !== 0) {
            const a = r.ebx = u32(i16(c.A(0x00434fe0, u32(o + 0x24))));
            if (Math.abs(i16(c.A(0x00434fe0, u32(e + 0x24))) - i32(a)) > 0x12c) { h('8063'); return -1; }
          }
        }
        r.esi = 0;
        if (u32(out) !== 0 && m.u8(u32(S + 0x12)) !== 0) { h('8077'); m.w8(u32(out), 0); }
        if (m.u8(u32(e + 0x4f)) > mine) { h('811e'); return m.u8(u32(e + 0x4f)); }
        if (u32(clash) !== 0) {
          h('808e');
          r.ebx = u32(clash);
          const p = c.A(0x009740c0, null, 0x64);
          m.w32(u32(S + 0x1c), p);
          m.w32(u32(E - 4), 0);
          const n = r.esi = p !== 0 ? c.A(0x007b24f0, p) : 0;
          m.w32(u32(E - 4), NONE);
          c.A(0x007b1b20, n, e);
          c.A(0x007d6770, clash, n, 0);
        }
        if (m.u8(u32(e + 0x4f)) > m.u8(u32(S + 0x13))) m.w8(u32(S + 0x13), m.u8(u32(e + 0x4f)));
        return -1;
      };
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(S + 0x38), 0);
      for (let i = 0; i < i8(num);) {
        const L = c.A(0x007d7150, t, d, m.u8(u32(days + i)));
        m.w32(u32(S + 0x18), L);
        m.w32(u32(S + 0x48), 0);
        for (let j = 0; j < m.i16(u32(L + 8));) {
          const e = c.X(L, 0x24, j);
          r.ebx = u32(far); r.edi = e;
          let near = 0;
          m.w8(u32(S + 0x12), c.A(0x007d5730, t, e, o, far));
          if (m.u32(u32(e + 8)) !== 0 && m.u32(u32(o + 8)) !== 0 && c.a(0x007935e0, m.u32(u32(e + 8)), m.u32(u32(o + 8))) !== 0
            && (far & 0xff) === 0) {
            h('7f4a');
            if ((m.u8(u32(e + 0x4f)) !== 1 || m.u8(u32(o + 0x4f)) !== 1) && m.u32(u32(e + 4)) !== m.u32(u32(o + 4))) near = 1;
            else {
              if (m.u8(u32(e + 0x2c)) === 0) no(0x007d7f69);
              r.esi = u32(clock(m.u8(u32(e + 0x2c))));
              if (m.u8(u32(o + 0x2c)) === 0) no(0x007d7fa0);
              if (i16(r.esi) === clock(m.u8(u32(o + 0x2c)))) { h('7fd3'); near = 1; }
            }
          }
          r.ebx = lo(r.ebx, near);
          if (m.u8(u32(S + 0x12)) !== 0 || near !== 0) {
            const v = busy(e, near);
            if (v >= 0) return v;
          }
          m.w32(u32(S + 0x48), ++j);
          if (j >= m.i16(u32(L + 8))) r.edi = t;
        }
        r.ebx = lo(r.ebx, ++i);
        m.w8(u32(S + 0x38), i);
      }
      return m.u8(u32(S + 0x13));
    } finally { done(); }
  });
  // 007d5730 (thiscall on the fixtures; two matches, a number; ret 0xc): a
  // club of one plays in the other
  def(0x007d5730, 3, 'u8', (R, t, e, o, far) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi', 'edi');
    const both = x => [m.u32(u32(x + 0x10)), m.u32(u32(x + 0x18))];
    if (!both(e).some(x => both(o).includes(x))) return 0;
    h('5757');
    const k = i8(far), same = m.u32(u32(e + 4)) === m.u32(u32(o + 4));
    if (k === 0) return 1;
    if (m.u8(u32(e + 0x4f)) === 1 || m.u8(u32(o + 0x4f)) === 1) return 0;
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: lo(m.u32(u32(o + 0x18)), k), esi: e, edi: o }));
    if (k >= 2 && same) { h('5778'); if (c.A(0x007b4c00, m.u32(u32(e + 4)), 0) !== 0) return 0; }
    if (same) { h('578b'); if (i8(c.X(m.u32(u32(e + 4)), 0xd0)) <= k) return 0; }
    return 1;
  });
  // 007d6390 (thiscall on the fixtures; a club, a match, a date, a list, a
  // byte to fill, a number; ret 0x18): the club has another match then
  def(0x007d6390, 6, 'u8', (R, t, club, o, d, more, out, k) => {
    const m = R.m, E = R.sp, D = u32(E - 0x14);
    club = u32(club); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    if (club === 0) {
      // a side not known yet
      h('63a4');
      const x = m.u32(u32(o + 4));
      if (x !== 0 && m.u32(u32(x + 0x4c)) !== 0) no(0x007d63ba);
      return 0;
    }
    m.w32(D, DATE_VT);
    m.w16(u32(D + 4), m.u16(u32(d + 4))); m.w16(u32(D + 6), m.u16(u32(d + 6)));
    const r = regs(R, { esi: o });
    r.ebx = lo(r.ebx, k);
    r.edi = lo16(r.edi, m.u16(u32(d + 4)));
    m.w32(u32(E + 0x18), D);
    const x = caller(R, u32(E - 0xc), r).A(0x0074fd10, club, m.u32(D), m.u32(u32(D + 4)));
    if (x === 0) return 0;
    if ((k & 0xff) !== 0xff) no(0x007d6415);
    if (o === 0 || m.u16(u32(x + 0x10)) !== m.u16(u32(o + 0x60))) {
      h('6428');
      const k9 = m.u8(u32(x + 0x13));
      if ((k9 !== 9 && k9 !== 0xd) || o === 0 || m.u8(u32(o + 0x4f)) <= 1) {
        h('644e');
        if (u32(more) !== 0) caller(R, u32(E - 0xc), r).X(more, 4, x);
        m.w8(u32(out), 1);
        return 1;
      }
      m.w8(u32(out), 0);
      return 1;
    }
    return 0;
  });

  // 007a6db0 (thiscall on a nation; a date, a match or 0; ret 8): matches
  // may be played that day: not at Christmas, on new year's eve, or on the
  // two church feasts of spring
  def(0x007a6db0, 2, 'u8', (R, t, d, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), G = 0x00d552ac, YEAR = 0x00d55280;
    const DAY = [0x00d552a4, 0x00d5529c, 0x00d55294, 0x00d5528c, 0x00d55284];
    t = u32(t); d = u32(d); o = u32(o);
    const done = seh(R, E, 0x00a78a18);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: d, esi: 0x76c, edi: DATE_VT });
      const c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      const empty = x => { m.w32(x, DATE_VT); m.w16(u32(x + 6), 0x76c); m.w16(u32(x + 4), 0); };
      DAY.forEach((x, i) => {
        if ((m.u8(G) & (1 << i)) !== 0) return;
        h('6de5');
        m.w32(G, m.u32(G) | (1 << i));
        empty(x);
        m.u32(0x00f94ea8);            // 00a40140 atexit: the stand-in of game-util.js
      });
      empty(u32(S + 0x14));
      m.w32(u32(E - 4), 0);
      const y = m.u16(u32(d + 6));
      if (y !== m.u16(YEAR)) {
        h('6f32');
        m.w16(YEAR, y);
        c.A(0x009773e0, DAY[0], 0x19, 0xb, y, 0);
        c.A(0x009773e0, DAY[1], 0x1f, 0xb, y, 0);
        r.edi = t;
        c.A(0x007a6220, t, DAY[2], y);
        c.A(0x007a6380, t, DAY[3], y, 0);
        c.A(0x007a6380, t, DAY[4], y, 1);
      }
      r.edi = t; r.esi = o;
      const comp = o !== 0 ? m.u32(u32(o + 4)) : 0;
      if (comp !== 0) {
        if (c.x(comp, 0xc8) === 0) {
          h('6fcd');
          const day = m.i16(u32(d + 4)), at1 = i => m.i16(u32(DAY[i] + 4));
          if (day === at1(0) || day === at1(0) - 1 || day === at1(1) || day === at1(2)) { h('70ed'); return 0; }
        }
        const of = m.u32(u32(m.u32(u32(o + 4)) + 0x4c));
        if (of !== 0) { h('7018'); if (c.X(of, 8) === 0x307) no(0x007a7026); }
      }
      m.w8(u32(E + 4), 0);
      // the days its own list keeps free
      for (let i = 0; i < m.i8(u32(t + 0x20)); m.w8(u32(E + 4), ++i)) {
        h('706c');
        const l = r.edi = u32(t + 0x18), e = r.esi = c.X(l, 0x1c, m.u32(u32(E + 4)));
        if (m.u16(e) === 0xffff) no(0x007a7084);
        c.A(0x009773e0, u32(E - 0x14), m.u16(e), m.u8(u32(e + 2)), m.u16(u32(d + 6)), m.u16(u32(e + 4)));
        if (m.u16(u32(d + 4)) === m.u16(u32(E - 0x10))) return 0;
      }
      return 1;
    } finally { done(); }
  });
  // 007a6220 (thiscall; a date to fill, a year; ret 8): Easter Sunday of the
  // year, by the usual rule of the Gregorian calendar
  def(0x007a6220, 2, 'none', (R, t, D, year) => {
    const m = R.m, E = R.sp, y = year & 0xffff;
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const c = div(y, 100), g = y % 19, c4 = div(c, 4);
    m.w32(u32(E - 8), g); m.w32(u32(E - 4), c4);
    const a = (g * 19 - div(c - div(c - 17, 25), 3) - c4 + c + 15) % 30;
    const q = div(a, 28), z = div(29, a + 1) * div(21 - g, 11) * q;
    const i = a - (1 - z) * q;
    const s = (y >> 2) - c + c4 + y + i + 2;
    const l = div(s, 7) * 7 - s + i;
    const month = i8(div(l + 40, 44) + 3);
    const r = regs(R, { ebx: u32(c4), ebp: u32(z), esi: u32(i), edi: u32(s) });
    caller(R, u32(E - 0x18), r).A(0x009773e0, D, l + 28 - div(month, 4) * 31, (month - 1) & 0xff, year, 0);
  });
  // 007a6380 (thiscall; a date to fill, a year, a mark; ret 0xc): the Jewish
  // new year of the year (Gauss's rule, with its days put off); with the
  // mark the feast of spring counted from it
  def(0x007a6380, 3, 'none', (R, t, D, year, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), y = year & 0xffff;
    D = u32(D);
    saveReg(R, u32(E - 0xc), 'ebx');
    if (y < 0x76c || y > 0x833) no(0x007a64e7);
    save(R, u32(E - 0xc), 'esi', 'edi');
    const n = y - 0x76c, g = ((y % 19 + 1) * 12) % 19, q = n % 4;
    const r = regs(R, { ebx: u32(year), esi: u32(q), edi: u32(g) });
    const c = caller(R, S, r);
    m.w32(u32(S + 0xc), n);
    m.w32(u32(E + 8), g);
    const x = q * f64(m, 0x00ab6c28) + g * f64(m, 0x00c1ec58) + f64(m, 0x00c1ec50) - n * f64(m, 0x00c1ec48);
    const day = ftolAt(R, S, 0x007a6433, x);
    r.esi = D;
    m.w32(u32(E + 8), i16(day));
    w64(m, u32(S + 0xc), x - i16(day));
    c.A(0x009773e0, D, day, 8, year, 0);
    const k = i16(c.A(0x00976090, D));
    if (k === 2) no(0x007a646e);
    if (k === 3) { h('6489'); if (f64(m, u32(S + 0xc)) >= f64(m, 0x00c1ec38)) no(0x007a649a); }
    if (k === 1 || k === 4 || k === 6) { h('6485'); c.A(0x009761a0, D, 1); }
    if ((mark & 0xff) === 0) return;
    r.edi = c.A(0x00976110, D);
    if (c.a(0x00976160, D) === 9) no(0x007a64c5);
    c.A(0x009773e0, D, 0x15, 2, year, 0);
    c.A(0x009761a0, D, r.edi);
  });
  // 00819840 (thiscall on a season's stages; a date to fill; ret 4): the
  // first of its stages' days
  def(0x00819840, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, A = u32(E - 0x24), B2 = u32(E - 0x1c), C2 = u32(E - 0x14), L = u32(t + 0x28);
    t = u32(t); out = u32(out);
    const done = seh(R, E, 0x00a7e570);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'edi');
      const r = regs(R, { ebx: 0, ebp: L, edi: 0x76c });
      const c = caller(R, u32(E - 0x3c), r);
      m.w32(u32(E - 0x28), t);
      m.w32(u32(E - 0x2c), 0);
      for (const x of [A, B2]) { m.w32(x, DATE_VT); m.w16(u32(x + 4), 0); m.w16(u32(x + 6), 0x76c); }
      m.w32(u32(E - 4), 0); m.w8(u32(E - 4), 1);
      if (m.i8(u32(t + 0x30)) > 0) save(R, u32(E - 0x34), 'ebp', 'esi');
      for (let i = 0; i < m.i8(u32(t + 0x30));) {
        const y = c.X(c.X(L, 0x24, m.u32(u32(E - 0x2c))), 0x2c, C2);
        const yy = m.u16(u32(y + 6)), dd = m.u16(u32(y + 4)), ay = m.u16(u32(A + 6)), ad = m.u16(u32(A + 4));
        m.w16(u32(B2 + 6), yy); m.w16(u32(B2 + 4), dd);
        m.w32(C2, DATE_VT);
        r.esi = lo16(r.esi, dd);
        const empty = (q, d) => q === 0x76c && d === 0;
        if (!empty(yy, dd) && (empty(ay, ad) || yy < ay || (yy === ay && i16(dd) < i16(ad)))) {
          h('990e');
          m.w16(u32(A + 6), yy); m.w16(u32(A + 4), dd);
          r.edi = lo16(r.edi, yy);
        }
        m.w8(u32(E - 0x2c), ++i);
      }
      m.w16(u32(out + 4), m.u16(u32(A + 4)));
      m.w16(u32(out + 6), m.u16(u32(A + 6)));
      m.w32(out, DATE_VT);
      return out;
    } finally { done(); }
  });

  // 008b2680 (cdecl; two list places): by the number of the grounds' town
  def(0x008b2680, 2, 'u32', (R, _, a, b) => u32(R.m.u32(u32(R.m.u32(u32(a)) + 8)) - R.m.u32(u32(R.m.u32(u32(b)) + 8))));
  // 008b26a0 (cdecl; two places of bookings): by their dates
  def(0x008b26a0, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    a = m.u32(u32(a)); b = m.u32(u32(b));
    saveReg(R, u32(R.sp - 4), 'esi');
    const d = m.u16(u32(a + 0xa)) - m.u16(u32(b + 0xa)) || m.i16(u32(a + 8)) - m.i16(u32(b + 8));
    if (d !== 0) return d > 0 ? 1 : NONE;
    const x = m.u32(a), y = m.u32(b);
    if (x === 0) return y !== 0 ? NONE : 0;                                 // untested
    if (y === 0) return 1;                                                  // untested
    saveReg(R, u32(R.sp - 8), 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: x }));
    const n = c.r.edi = c.X(y, 8);
    return u32(c.X(x, 8) - n);
  });

  // ---- a player who may give up the game -----------------------------------------------------

  // 00665e10 (thiscall on the regeneration manager; a person; ret 4): only
  // where nothing waits in its list (word +0x64)
  def(0x00665e10, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp, F = u32((E - 4) & ~7), S = u32(F - 0x68);
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, F, 0x00a6a4da);
    try {
      save(R, u32(F - 0x5c), 'ebx', 'esi', 'edi');
      m.w32(u32(S + 0x24), t);
      const r = regs(R, { ebx: t, ebp: u32(E - 4), esi: p }), c = caller(R, S, r);
      if (p === 0 || c.x(p, 0x138) === 0) return 0;
      if (c.x(p, 0x138) !== 0 && c.x(p, 0x13c) !== 0) return 0;
      if (m.i16(u32(t + 0x64)) <= 0) return 0;
      // the first of the list goes, and with him what is noted about him
      h('5e7f');
      const l = r.edi = u32(t + 0x5c), OLD = u32(S + 0x18), TMP = u32(S + 0x28), KIND = u32(S + 0x14), state = u32(F - 4);
      const old = c.A(0x006649a0, 0x00d54ec8, c.X(l, 0x24, 0));
      m.w32(OLD, old);
      c.X(l, 0x10, 0, 1, 1);
      if (old === 0) return 0;                                              // untested
      let i = r.edi = u32(m.u16(u32(t + 0x34)) - 1);
      m.w8(KIND, 0);
      if (i16(i) >= 0) {
        const due = r.ebx = u32(t + 0x2c);
        m.w32(TMP, due);
        let e;
        do {
          e = c.X(due, 0x24, i);
          if (e !== 0 && (m.u8(u32(e + 0x10)) & 1) !== 0 && m.u32(u32(e + 0x20)) === m.u32(u32(old + 8))) break;
          i = r.edi = u32(i - 1);
        } while (i16(i) >= 0);
        if (e !== 0) {
          h('5efc');
          const who = r.ebx = c.A(0x004047b0, 0x00d54ec8, m.u32(e));
          if (who !== 0 && c.A(0x00722110, who) !== 0) m.w8(KIND, m.u8(u32(c.A(0x00722110, who) + 0x34)));
          if (i16(i) >= 0 && i16(i) < m.i16(u32(t + 0x34))) c.X(due, 0x10, i, 1, 1);
        }
      }
      // a new person who trains, by what the player was
      const n = c.A(0x0071d440, null, 0x1a4);                               // (from the pool of people)
      m.w32(TMP, n);
      m.w32(state, 0);
      const x = r.edi = n !== 0 ? c.A(0x0079a2f0, n, 1) : 0;
      m.w32(state, NONE);
      if (x === 0) return 0;                                                // untested
      const flag = (m.u8(u32(p + 0x10)) >>> 3) & 1;
      m.w8(u32(S + 0x13), flag);
      r.ebx = m.u32(vb(m, x, 8));
      c.X(vb(m, x, 8), 4, c.A(0x00722030, p));
      c.X(x, 0x198, m.u32(u32(c.X(c.A(0x00722050, p), 0x80) + 8)));
      c.X(u32(x + 0xa0), 0xbc, m.u32(OLD));
      c.A(0x0072e590, 0x00d54ec8, vb(m, x, 4), m.u32(u32(p + 8)));
      const was = slot => c.X(c.A(0x007220f0, p), slot), coach = () => c.A(0x007220b0, vb(m, x, 4));
      if (i8(was(0x84)) >= 0xf) {
        // a good one of that sort: the two figures change places, and three
        // times in four the first is drawn anew
        h('6016');
        const one = r.ebx = coach(), two = coach(), v = c.X(two, 0x58) & 0xff;
        m.w8(u32(S + 0x12), v);
        if (i8(c.X(one, 0x54)) > i8(v)) {
          h('6050');
          const y = r.ebx = u32(x + 0xa0);
          m.w8(TMP, c.X(y, 0x78));
          c.A(0x0065ded0, y, c.X(y, 0x74));
          c.A(0x0065de90, y, m.u32(TMP));
          if (c.A(RAND, RNG, 4) !== 0) { h('6090'); const q = c.A(RAND, RNG, 0x32); c.A(0x0065ded0, y, lo(q, q + 0x32)); }
        }
      }
      const strong = i16(was(0x10)) > 0x1d4c;
      // his age, squared as _CIpow does it (exact)
      const age2 = () => { const a = c.x(p, 0x68); m.w32(TMP, a); w64(m, TMP, a); return a * a; };
      const part = (slot, k) => { const v = i16(was(slot)); m.w32(TMP, v); return v * k; };
      // nine tenths of a figure, not under the age's square nor over 7500 (under the square, the square)
      const figure = (slot, put, ra) => {
        const once = () => {
          const q = r.ebx = c.A(0x007220f0, p), a = age2();
          w64(m, OLD, a);
          const v = i16(c.X(q, slot));
          m.w32(TMP, v);
          return v * 0.9 < a ? age2() : part(slot, 0.9);
        };
        let y = once();
        if (y >= 7500) y = 7500; else { h('6430'); y = once(); }
        w64(m, OLD, y);
        const q = coach();
        r.ebx = m.u32(q);
        m.w32(TMP, q);
        c.X(q, put, ftolAt(R, S, ra, y));
      };
      // the same with another share and limit: under the square, the square
      const under = (slot, k, lim, put, ra) => {
        const once = () => {
          const q = r.ebx = c.A(0x007220f0, p), a = age2();
          w64(m, OLD, a);
          const v = i16(c.X(q, slot));
          m.w32(TMP, v);
          return v * k < a ? age2() : part(slot, k);
        };
        const y = once() < lim ? once() : lim;
        w64(m, OLD, y);
        const q = coach();
        r.ebx = m.u32(q);
        m.w32(TMP, q);
        c.X(q, put, ftolAt(R, S, ra, y));
      };
      if (strong) {
        figure(0x10, 0xac, 0x0066621b);
        figure(0x14, 0xb0, 0x00666383);
        figure(0xc, 0xa8, 0x006664eb);
      } else if (c.A(RAND, RNG, i8(c.X(p, 0x164))) !== 0) {
        h('6514');                                                          // untested
        const k = f64(m, 0x00ab6d28);
        under(0x10, k, f64(m, 0x00bfcd08), 0xac, 0x0066666f);
        under(0x14, k, f64(m, 0x00bfcd08), 0xb0, 0x006667d7);
        under(0xc, k, f64(m, 0x00bfcd00), 0xa8, 0x0066693f);
      } else {
        h('6948');                                                          // untested
        const k = f64(m, 0x00ab5ec8);
        under(0x10, k, f64(m, 0x00bfccf8), 0xac, 0x00666aa3);
        under(0x14, k, f64(m, 0x00bfccf8), 0xb0, 0x00666c0b);
        under(0xc, k, f64(m, 0x00ab62b8), 0xa8, 0x00666d73);
      }
      const high = i16(was(4)) > 0x96;
      if (high) h('6d94');                                                  // untested
      // a part of a figure, not under the age's square nor over a limit
      const some = (k, lim) => {
        const once = () => {
          const q = r.ebx = c.A(0x007220f0, p), a = age2();
          w64(m, OLD, a);
          const v = i16(c.X(q, 4));
          m.w32(TMP, v);
          if (v * k < a) return age2();
          h('6f7f');
          return part(4, k);
        };
        if (once() >= lim) return lim;
        h('6fa9');
        return once();
      };
      const less = !high && c.A(RAND, RNG, i8(c.X(p, 0x164))) === 0;
      if (less) h('7062');
      const y0 = high ? some(f64(m, 0x00afbe08), f64(m, 0x00adb7e8)) : less ? some(f64(m, 0x00ab5ec8), f64(m, 0x00bfcce8)) : some(f64(m, 0x00ab6d28), f64(m, 0x00bfccf0));
      w64(m, TMP, y0);
      const him = r.esi = coach();
      r.ebx = m.u32(him);
      c.X(him, 0xa0, ftolAt(R, S, 0x006671bb, y0));
      const first = () => c.X(coach(), 0);
      let more = r.esi = u32(c.A(RAND, RNG, i16(0xb4 - first())) + 0x14);
      if (i16(more) < i16(first())) { h('720d'); more = r.esi = u32((first() & 0xffff) + 0x14); }
      if (i16(more) > 0xc8) { h('7231'); more = r.esi = 0xc8; }              // untested
      c.X(coach(), 0xa4, more);
      r.ebx = t;
      c.A(0x0065e9d0, t, u32(x + 0xa0));
      const now = r.esi = u32(t + 0xf0);
      c.A(0x0065ee50, now);
      // the kind of place there are fewer of now than there were
      const few = o => m.i32(u32(now + o)) < m.i32(u32(t + 0x90 + o));
      // the first of the places, in this order, with fewer; a place k's two
      // counts are at o(k), o(k) + 4
      const o = k => (k === 2 ? 8 : k === 4 ? 0x50 : k === 0x18 ? 0x58 : 4 * k - 8);
      const place = (d, none) => { const k = [0x10, 0x14, 0x12, 2, 0xc, 0xe, 0xa, 6, 8, 4, 0x18].find(k => few(o(k) + d)); return k === undefined ? none : k; };
      if (m.u8(KIND) === 0) { const k = place(0, 2); h('727b:' + k); m.w8(KIND, k); }
      const job = place(4, 0);
      h('7353:' + job);
      m.w8(OLD, job);
      const his = r.esi = u32(x + 0xa0), me = vb(m, x, 4);
      c.X(his, 0xc8, m.u32(KIND));
      c.X(his, 0xcc, m.u32(OLD));
      if (flag !== 0) h('745e');
      m.w8(u32(me + 0x10), flag !== 0 ? m.u8(u32(me + 0x10)) | 8 : m.u8(u32(me + 0x10)) & 0xf7);
      if (c.X(me, 0x90) === 0 || c.X(me, 0x60) === 0) return 1;
      h('749e');
      const news = r.esi = c.A(PART, null, m.u8(0x00d0d30e)), M = u32(S + 0x30);
      if (news === 0) return 0;                                             // untested
      c.A(0x006491f0, M);
      r.ebx = me;
      m.w32(state, 1);
      c.A(0x00577b20, M, me, c.X(c.A(0x00722010, me), 0));
      c.A(0x0064fd50, news, M, c.under([0], () => c.X(me, 0x90)), 0);
      c.A(0x0064ffd0, news, M, me, NONE, 0);
      r.edi = me;
      c.A(0x0064fed0, news, M, me, NONE);
      return 1;
    } finally { done(); }
  });
  // 006682a0 (thiscall on the regeneration manager; an entry, a mark; ret
  // 8): what a player of a certain age does next
  def(0x006682a0, 2, 'u8', (R, t, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    const done = seh(R, E, 0x00a6a5b8);
    try {
      saveReg(R, u32(E - 0x4c), 'ebp');
      m.w32(u32(E - 0x48), t);
      if (e === 0) no(0x006682c7);
      save(R, u32(E - 0x4c), 'esi', 'edi');
      const r = regs(R, { ebp: 0, edi: NONE });
      const c = caller(R, u32(E - 0x54), r);
      const id = m.u32(e);
      if (id === NONE) no(0x006682e6);
      if (i32(id) < m.i32(u32(m.u32(PEOPLE) + 0x14))) no(0x006682f5);
      const p = r.esi = person(c, m, id);
      m.w32(u32(E - 0x1c), DATE_VT); m.w16(u32(E - 0x16), 0x76c); m.w16(u32(E - 0x18), 0);
      for (const a of [0x30, 0x2c, 0x28, 0x24, 0x10]) m.w32(u32(E - a), NONE);
      m.w8(u32(E - 0x20), 0); m.w16(u32(E - 0x14), 0);
      m.w32(u32(E - 4), 0);
      if (p === 0) no(0x0066834e);
      saveReg(R, u32(E - 0x58), 'ebx');
      c.esp = u32(E - 0x58);
      const age = c.x(p, 0x28, 0);
      m.w8(u32(E - 0x3c), age);
      const pl = r.ebx = c.A(0x00722050, p);
      const club = r.edi = c.X(p, 0x90);
      m.w32(u32(E - 0x38), club);
      m.w32(u32(E - 0x44), club !== 0 ? (h('838e'), c.X(p, 0xe4, club)) : 0);
      r.ebp = c.A(0x006c2d60, 0);
      if (r.ebp === 0) { h('840e'); return 0; }
      if (c.A(0x00722030, p) !== 0) {
        const x = r.edi = u32(c.A(0x00722030, p) + 0x54);
        if (x !== 0) {
          // an offer of his that waits and is not his last word: he stays
          m.w32(u32(x + 0xc), m.u32(u32(x + 4)));
          for (let q; (q = m.u32(u32(x + 0xc))) !== 0;) {
            h('83d7');
            const o = m.u32(q);
            m.w32(u32(x + 0xc), m.u32(u32(q + 4)));
            if (o === 0) break;
            const id = m.i32(u32(o + 0xc));
            if (id < 0) continue;
            const of = c.A(0x006c3330, r.ebp, id);
            if (of === 0 || c.a(0x00719d10, of) !== 0 || i8(c.X(p, 0x28, 0)) >= 0x28) continue;
            h('840e');
            return 0;
          }
        }
        r.edi = club;
      }
      if (m.u32(u32(E - 0x44)) === 0 && m.u32(u32(e + 4)) !== NONE) { h('843f'); m.w32(u32(e + 4), NONE); }
      // 0066860c: he gives up; the entries of his in two more lists go
      const gives = () => {
        h('860c');
        r.edi = t; r.ebp = 0;
        const w = (o, v) => m.w32(u32(E - o), v), d = o => m.u32(u32(E - o));
        const v = c.X(p, 0x1cc, 0);
        w(0x34, v); w(0x40, 0); w(0x44, 0);
        const fig = () => c.A(0x007cb1f0, pl);
        if (pl !== 0 && fig() !== 0) { h('862d'); w(0x40, c.A(0x007ca920, fig())); w(0x44, c.A(0x007ca970, fig())); }   // untested
        const al = c.x(p, 0x138) !== 0 ? (h('866c'), c.a(0x00660d00, t, p, 0)) : c.a(0x00661680, t, p);
        m.w8(u32(E + 4), al);
        if (al === 0) return al;                                            // untested
        r.ebx = t;
        for (const [n, l] of [[0x44, 0x3c], [0x54, 0x4c]]) {
          const list = u32(t + l);
          for (let i = i16(m.u16(u32(t + n)) - 1); i >= 0; i--) {
            h('86a0:' + l);
            r.ebp = list; r.edi = i;
            if (c.X(list, 0x24, i) === 0 || m.u32(u32(c.X(list, 0x24, i) + 4)) !== m.u32(u32(p + 8))) continue;
            h('86be:' + l);
            c.X(list, 0x10, i, 1, 1);
          }
        }
        c.A(0x0065e8c0, t, p, club, d(0x3c), d(0x34), d(0x40), d(0x44));
        return m.u8(u32(E + 4));
      };
      if (pl === 0 || c.x(p, 0x13c) !== 0) return gives();
      const rnd = n => i32(c.A(RAND, RNG, n));
      if (i8(c.x(p, 0x174)) <= 0xf) {
        h('846a');
        const a = rnd(i8(c.x(p, 0x174)));
        r.ebp = u32(a);
        if (a <= rnd(0x32)) {
          h('8494');
          const b = r.ebp = c.x(p, 0x68);
          if (b <= rnd(0x14)) return gives();
        }
      }
      // the same throw as above, by two more of what he is
      const tired = v => {
        const a = rnd(i8(v()));
        r.ebp = u32(a);
        if (a > rnd(0x32)) return false;
        const b = r.ebp = c.x(p, 0x68);
        return b <= rnd(0x14);
      };
      if (i8(c.x(p, 0x164)) <= 0xf) { h('84c0'); if (tired(() => c.x(p, 0x164))) return gives(); }
      const mind = () => c.x(c.A(0x007220f0, p), 0x108);
      if (i8(mind()) <= 0xf) { h('851d'); if (tired(mind)) return gives(); }
      if (i16(c.X(pl, 0xc)) < 0x1770) {
        // not well known: only where football is played for a living
        h('8579');
        const own = () => c.X(vb(m, pl, 4), 0x60);
        if (own() === 0 || m.u8(u32(own() + 0xbf)) === 0) {
          h('85a9');
          if (club === 0 || c.A(0x0074d2f0, club) === 0 || m.u8(u32(c.A(0x0074d2f0, club) + 0xbf)) === 0) return gives();
        }
      }
      r.edi = t;
      if (c.a(0x00665e10, t, p) !== 0) { h('85d7'); return 0; }
      if (i8(age) >= rnd(5) + 0x24) no(0x00668610);
      return 0;
    } finally { done(); }
  });

  // ---- two who don't get on ----------------------------------------------------------------

  // 00643410 (thiscall on a person; another; ret 4): what may be behind it,
  // one bit each; 0 when either isn't a player or the other isn't the one
  // 00643390 finds
  def(0x00643410, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp, F0 = u32(E - 4), S = u32((F0 & ~7) - 0x38);
    t = u32(t); o = u32(o);
    save(R, E, 'ebp');
    save(R, u32(S + 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, ebp: F0 });
    const c = caller(R, S, r);
    const D = (a, ...x) => C(R, u32(c.esp - 4 - 4 * x.length), r, a, ...x);
    const set = v => m.w32(u32(S + 0x10), m.u32(u32(S + 0x10)) | v);
    m.w32(u32(S + 0x10), 0);
    const part = r.edi = c.A(PART, null, m.u8(0x00d0d30c));
    if (part === 0 || m.u32(u32(part + 8)) === 0) return 0;                 // untested
    const hist = () => c.A(0x007ce5f0, m.u32(u32(part + 8)));
    if (hist() === 0) return 0;                                             // untested
    const all = hist();
    m.w32(u32(S + 0x18), all);
    if (all === 0) return 0;                                                // untested
    const pl = x => c.A(0x00722050, x);
    if (pl(t) === 0) return 0;
    r.ebx = o;
    const op = r.edi = pl(o);
    if (op === 0) return 0;                                                 // untested
    if (c.A(0x00643390, t) !== o) return 0;                                 // untested
    const club = c.X(t, 0x90);
    if (club === 0) return 0;                                               // untested
    const deal = c.X(vb(m, op, 4), 0xe4, club);
    m.w32(u32(S + 0x14), deal);
    if (deal === 0) return 0;
    h('6434cf');
    const mine = pl(t);
    m.w32(u32(S + 0x1c), mine);
    const born = (x, at) => c.under([u32(S + at)], () => c.X(x, 0x80));
    const d1 = c.A(0x0071e9d0, born(op, 0x28), u32(S + 0x28));
    m.w32(u32(S + 0x20), d1);
    const d2 = c.A(0x0071e9d0, born(mine, 0x30), u32(S + 0x30));
    if (m.u16(u32(d1 + 4)) === m.u16(u32(d2 + 4))) m.w32(u32(S + 0x10), 0x200);
    if (c.x(op, 0x44) !== 0) set(0x2000);
    const age = () => i8(c.X(o, 0x28, 0));
    if (age() < 0x18 && i16(c.X(op, 8)) > 0x8c) set(8);
    if (age() > 0x22) set(1); else if (age() < 0x18) set(2);
    if (i16(c.A(0x00762880, deal, DATE, 0)) < 0xb4) set(0x1000);
    else if (i32(c.X(o, 0x1cc, 0)) < 0xb4) set(0x4000);
    if (i8(c.X(op, 0x19c)) > 0x32 && m.i8(u32(deal + 0x32)) > 0) set(0x80);
    else if (i8(c.X(op, 0x19c)) < 0x14 && m.i8(u32(deal + 0x33)) > 0) set(0x100);
    const own = () => { r.edi = m.u32(t); return m.i8(u32(c.X(t, 0xe4, c.X(t, 0x90)) + 0x32)); };
    if (i8(c.X(pl(t), 0x19c)) > 0x32 && own() > 0) set(0x100000);
    else if (i8(c.X(pl(t), 0x19c)) < 0x14 && own() > 0) set(0x200000);
    const lo_ = m.u32(0x00ab6e90), hi = m.u32(0x00ab6e94);
    const few = f32(m, 0x00adb5d0), bit = f64(m, 0x00ab6eb0);
    // his figures of the season against the average of all
    const season = (sign) => {
      const fig = r.edi = c.A(0x007cb1f0, pl(o));
      if (fig === 0) return -1;                                             // untested
      wf32(m, u32(S + 0x20), D(0x007c97a0, fig, 0, 5, lo_, hi));
      const x = D(0x007c97a0, fig, 0x1f, 5, lo_, hi);
      if (!(f32(m, u32(S + 0x20)) > few)) return 0;
      h('6436de' + sign);
      w64(m, u32(S + 0x20), x);
      const mean = D(0x007cb100, m.u32(u32(S + 0x18)), 1);
      const v = f64(m, u32(S + 0x20));
      return (sign > 0 ? v > bit + mean : v < mean - bit) ? 1 : 0;
    };
    const good = season(1);
    if (good < 0) return 0;
    if (good) set(0x80000);
    const bad = season(-1);
    if (bad < 0) return 0;
    let f = m.u32(u32(S + 0x10));
    if (bad && (f & 0x80000) !== 0) f |= 0x40000;                           // untested (never both)
    r.edi = f;
    const q = (x, slot) => i8(c.X(x, slot));
    if (q(t, 0x168) >= 0xe && q(pl(t), 0x15c) >= 0xe && q(pl(t), 0xec) <= 8 && q(pl(t), 0xe4) <= 8
      && q(o, 0x168) <= 8 && q(pl(o), 0x15c) <= 8 && q(pl(o), 0xec) >= 0xe && q(pl(o), 0xe4) >= 0xe) { h('643849'); f |= 0x20000; r.edi = f; }
    if (q(t, 0x174) >= 0xf && q(t, 0x17c) <= 8 && q(o, 0x174) <= 8 && q(o, 0x17c) <= 8
      && c.x(t, 0x1a4, o) === 0) { h('643896'); f |= 0x10000; r.edi = f; }
    if (q(t, 0x174) <= 8 && q(t, 0x17c) <= 8 && q(o, 0x174) >= 0xf && q(o, 0x17c) <= 8
      && c.x(t, 0x1a4, o) === 0) { h('6438e3'); f |= 0x8000; }
    return u32(f);
  });
  // 007e8de0: the number of a kind of stage
  def(0x007e8de0, 0, 'u8', () => 4);

  // ---- how a player stands, as a page of the news shows it -------------------------------

  const K90 = m => [m.u32(0x00ab6e90), m.u32(0x00ab6e94)];
  const D8 = (R, c, a, ...x) => C(R, u32(c.esp - 4 - 4 * x.length), c.r, a, ...x);
  // the figure (007c97a0) of a kind for a sort of matches
  const fig97 = (R, c, f, kind, which) => D8(R, c, 0x007c97a0, f, kind, which, ...K90(R.m));
  for (const [a, k, w] of [[0x00413f50, 0x1d, 5], [0x0062c790, 0x1d, 6], [0x0062c7f0, 0x1f, 6]]) {
    def(a, 0, 'f64', (R, f) => C(R, u32(R.sp - 0x14), regs(R), 0x007c97a0, f, k, w, ...K90(R.m)));
  }
  // 007c87f0 (thiscall on a player's figures): the mean of three of its bytes
  def(0x007c87f0, 0, 'f64', (R, f) => {
    const m = R.m, E = R.sp;
    let n = 0;
    for (const o of [0x26, 0x27, 0x28]) { const v = m.i8(u32(f + o)); n += v < 1 ? 6 : v; }
    save(R, u32(E - 4), 'esi');
    m.w32(u32(E - 4), i8(n));
    return i8(n) * f64(m, 0x00bfdc18);
  });
  // 007bd1c0 (thiscall on a table; a row or 0, what; ret 8): one figure of it
  def(0x007bd1c0, 2, 'f64', (R, t, row, what) => {
    const m = R.m, at = u32(R.sp + 8), b = o => m.i8(u32(row + o));
    const k = i8(what);
    const put = v => { m.w32(at, v); return v; };
    if (u32(row) === 0 || k < 1 || k > 0x13) return f32(m, 0x00adb660);     // untested
    if (k === 1) return put(b(0xa));
    if (k === 2) return b(0xb) <= 0 ? f32(m, 0x00adb660) : m.i32(u32(row + 0xc)) / put(b(0xb));   // untested
    if (k <= 5) {
      let n = 0;
      for (let i = 0; i < 5; i++) { const v = b([0x10, 0x15, 0x1a][k - 3] + i); if (v !== -1) n += v; }
      return put(n);
    }
    h('d320');                                                              // untested
    if (k <= 9) return m.i32(u32(row + [0x20, 0x34, 0x48, 0x5c][k - 6]));
    return put(b([0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78, 6, 6][k - 0xa]));
  });
  // 004ca3c0 (thiscall): its five lists given back
  def(0x004ca3c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: t, ebx: 0 });
    const c = caller(R, u32(E - 8), r);
    const drop = (o, vt) => {
      const p = m.u32(u32(t + o + 4));
      m.w32(u32(t + o), vt);
      if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + o + 4), 0); }
      m.w8(u32(t + o + 8), 0);
    };
    drop(0x88, 0x00aca3f8);
    saveReg(R, u32(E - 0xc), 'edi');
    r.edi = 0x00ab6028;
    c.esp = u32(E - 0xc);
    for (const o of [0x78, 0x6c, 0x60]) drop(o, 0x00ab6028);
    r.edi = (R.regs || {}).edi;
    c.esp = u32(E - 8);
    drop(0x54, 0x00ab6028);
  });
  // 00627a30, 00627900 (thiscall on a message): done with
  const closing = (addr, v0, v4, lists) => def(addr, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    let first = true;
    for (const o of lists) {
      if (first) { m.w32(t, v0); m.w32(u32(t + 4), v4); first = false; }
      c.A(0x004ca3c0, u32(t + o));
    }
    m.w32(u32(t + 4), 0x00ab5e90); m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, 0x00ab534c);
  });
  closing(0x00627a30, 0x00bf642c, 0x00bf6420, [0x78]);
  closing(0x00627900, 0x00bf63bc, 0x00bf63ac, [0x108, 0x48]);

  // 0040f610 (thiscall on a store; a club's team, a file; ret 8)
  def(0x0040f610, 2, 'u8', (R, t, x, s) => {
    if (R.m.u8(u32(s + 8)) !== 0) no(0x0040f624);
    return C(R, R.sp, R.regs, 0x0040e1a0, t, x, s);
  });
  // 00410300 (thiscall; a file; ret 4): a double's two halves
  def(0x00410300, 1, 'u8', (R, t, s) => C(R, u32(R.sp - 0xc), regs(R), 0x00974520, s, R.m.u32(u32(t)), R.m.u32(u32(t + 4))));

  // 00418480 (thiscall on such a view; a file; ret 4): written out
  def(0x00418480, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s });
    const c = caller(R, u32(E - 0xc), r);
    const B = (...l) => l.every(o => c.a(0x00974400, s, m.u8(u32(t + o))) !== 0);
    const W = o => c.a(0x00974410, s, m.u16(u32(t + o))) !== 0;
    const obj = (a, v, ...more) => c.a(a, CLUBS, v, s, ...more) !== 0;
    const d = o => m.u32(u32(t + o));
    if (!(B(0x19, 0x1b, 0x1a, 0x1c, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x29) && W(0x10)
      && B(0x2a, 0x2b, 0x2c, 0x2d) && W(0x12) && B(0x16, 0x17, 0x18) && W(0x14) && B(0x30, 0x34, 0x36, 0x37)
      && obj(0x0040f610, d(0xc)) && B(0x31, 0x32, 0x38, 0x3a, 0x39, 0x3b, 0x1d, 0x3e) && obj(0x00548270, d(8)) && B(0x50, 0x51))) return 0;   // untested
    const idx = u32(E + 4);
    // a list: how many (kept in a local first), then each
    const list = (o, local, a, more) => {
      m.w8(local, m.u8(u32(t + o + 8)));
      if (c.a(0x00974400, s, m.u32(local)) === 0) return false;             // untested
      if (o === 0x6c) {
        save(R, u32(E - 0xc), 'ebx', 'ebp');
        c.esp = u32(E - 0x14);
      }
      let i = 0;
      r.ebx = lo(r.ebx, 0);
      m.w8(idx, 0);
      if (m.i8(u32(t + o + 8)) > 0) r.ebp = u32(t + o);
      while (i8(i) < m.i8(u32(t + o + 8))) {
        const x = c.under([s, ...more], () => c.X(u32(t + o), 0x24, m.u32(idx)));
        if (!obj(a, x, ...more)) return false;                              // untested
        r.ebx = lo(r.ebx, ++i);
        m.w8(idx, i);
      }
      return true;
    };
    const L = u32(E - 4);
    if (!list(0x6c, idx, 0x0072c4d0, [0]) || !list(0x54, L, 0x0072c4d0, [0]) || !list(0x60, L, 0x0072c4d0, [0])
      || !list(0x78, L, 0x0072c4d0, [0]) || !B(0x84) || c.a(0x00410300, t, s) === 0 || !B(0x2e, 0x33)
      || c.a(0x00974490, s, d(0x40)) === 0 || c.a(0x009744e0, s, d(0x48), d(0x4c)) === 0 || !B(0x3c, 0x44, 0x85)
      || c.a(0x00974400, s, 0x4b) === 0 || !B(0x3d, 0x86, 0x87, 0x2f) || !list(0x88, L, 0x007388a0, [0, 0])
      || !B(0x94, 0x95) || !obj(0x0072c4d0, d(0x98), 0) || c.a(0x00974440, s, d(0x9c)) === 0 || !B(0x35)
      || !obj(0x0072c4d0, d(0xa0), 0) || c.a(0x00974440, s, d(0xa4)) === 0 || !B(0xa8)) return 0;   // untested
    return B(0xa9) ? 1 : 0;
  });

  // 00613a80 (thiscall on a club): is its place in the table of all below a mark
  def(0x00613a80, 0, 'u8', (R, club) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: club });
    const c = caller(R, u32(E - 8), r);
    const part = r.esi = c.A(PART, null, m.u8(0x00d0d314));
    if (part === 0) return 0;                                               // untested
    const tm = c.A(0x0074d2e0, club);
    if (tm === 0) return 0;                                                 // untested
    const id = m.i32(u32(tm + 8)), all = m.u32(u32(part + 8));
    if (id < 0 || id > m.i32(u32(m.u32(m.u32(u32(part + 0x14))) + 8)) || all === 0) return 0;   // untested
    return m.i16(u32(all + Math.imul(id, 0x44) + 8)) < 0x1964 ? 1 : 0;
  });
  // 00763680 (thiscall on a contract; a person or 0; ret 4): signed lately
  def(0x00763680, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t, esi: 0 });
    const c = caller(R, u32(E - 8), r);
    if (u32(p) !== 0) r.esi = u32(i8(c.X(p, 0x170)) * 5);
    const days = m.u16(u32(t + 0x22)) === 0x76c ? 0 : i16(c.A(0x00975ee0, u32(t + 0x1c), DATE));
    return days < 0xb4 - i32(r.esi) ? 1 : 0;
  });
  // 00765810, 00765930, 00765a50, 00765b70 (thiscall on a contract; a
  // player's side of a person, a list; ret 8): the ones an item of his names
  for (const [addr, kind] of [[0x00765810, 0x13], [0x00765930, 0x16], [0x00765a50, 0x14], [0x00765b70, 0x10]]) {
    def(addr, 2, 'u8', (R, t, pl, list) => {
      const m = R.m, E = R.sp, b70 = addr === 0x00765b70, at = b70 ? u32(E - 4) : E;
      pl = u32(pl); list = u32(list);
      if (b70) m.w32(u32(E - 4), t);
      save(R, at, 'esi');
      const r = regs(R, { esi: pl });
      const c = caller(R, u32(at - 4), r);
      if (pl === 0) return 0;                                               // untested
      const P = () => vb(m, pl, 4);
      if (c.X(P(), 0x90) === 0) return 0;                                   // untested
      save(R, u32(at - 4), 'ebx');
      if (!b70) save(R, u32(at - 8), 'ebp');
      c.esp = u32(at - (b70 ? 8 : 0xc));
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(E + 4), 0);
      let i = 0;
      const n = () => i8(c.X(P(), 0xa8));
      const any = n() > 0;
      if (!b70) r.ebp = list;
      if (any) {
        if (b70) { save(R, u32(at - 8), 'ebp', 'edi'); c.esp = u32(at - 0x10); } else { save(R, u32(at - 0xc), 'edi'); c.esp = u32(at - 0x10); }
        do {
          const x = c.X(P(), 0xa4, m.u32(u32(E + 4)));
          if (x !== 0 && m.u8(x) === kind) {
            if (addr !== 0x00765930) no(u32(addr + (b70 ? 0x7a : 0x74)));
            const o = m.u8(u32(x + 1)) === 3 ? m.u32(u32(x + 4)) : 0;
            if (o !== 0) {
              h('59a4');
              r.edi = o;
              if (c.a(0x00722520, null, c.X(o, 0x9c)) !== 0 && c.X(o, 0x90) !== 0 && c.A(0x0074d2e0, c.X(o, 0x90)) !== 0) c.X(list, 4, o);
            }
          }
          r.ebx = lo(r.ebx, ++i);
          m.w8(u32(E + 4), i);
        } while (i8(i) < n());
        c.esp = u32(at - (b70 ? 8 : 0xc));
      }
      if (m.i8(u32(list + 8)) >= 2 && m.u32(u32(list + 4)) !== 0) no(u32(addr + (b70 ? 0x144 : 0xfa)));
      return 1;
    });
  }

  // 0076a060 (thiscall on a player; a flag; ret 4): how he counts among the others
  def(0x0076a060, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t);
    save(R, u32(E - 0x14), 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0x18), r);
    const P = () => vb(m, t, 4), k = a => f64(m, a);
    if (c.X(P(), 0x98) === 0) return 0;                                     // untested
    save(R, u32(E - 0x18), 'ebx', 'edi');
    c.esp = S;
    const w = (o, v) => m.w32(u32(S + o), v), mul = u32(S + 0x18);
    const a = i16(c.X(t, 0x10));
    w(0xc, a);
    const days = i32(r.edi = c.X(P(), 0x1cc, 1));
    w64(m, mul, k(0x00ab62b8));
    const age = n => i8(c.X(P(), 0x28, 0)) > n;
    if (days > 0x721 && age(0x19)) { h('a0d6'); w64(m, mul, k(0x00bfcdd0)); }   // untested
    else if (days > 0x447 && age(0x17)) { h('a0fd'); w64(m, mul, k(0x00adb5c8)); }
    else if (days > 0x16d && age(0x15)) { h('a124'); w64(m, mul, k(0x00adb5f8)); }
    else if (days < 0xb6) { h('a134'); w64(m, mul, k(0x00ab6d28)); }
    const n = i16(i8(c.X(t, 0x19c)) + 0x64);
    w(0x10, n);
    const x = n * k(0x00be8af8);
    const y = i16(ftolAt(R, S, 0x0076a16d, a * f64(m, mul)));
    w(0x10, y);
    let v = i16(ftolAt(R, S, 0x0076a17f, x * y));
    const put = z => { v = i16(z); r.ebx = u32(v); };
    put(v); w(0xc, v);
    if (c.X(t, 0x80) !== 0) {
      const born = o => c.A(0x0071e9d0, c.under([u32(S + o)], () => c.X(t, 0x80)), u32(S + o));
      if (m.u16(u32(born(0x18) + 4)) !== 0) {
        h('a1b9');
        w64(m, mul, k(0x00ab62b8));
        const b = m.u16(u32(born(0x10) + 4));
        const l = [[1, 0x00ab62b8], [2, 0x00beddb8], [4, 0x00adb5f8], [8, 0x00c13d48], [0x10, 0x00adc648], [0x20, 0x00bfdcb8], [0x40, 0x00ac3710]]
          .find(([bit]) => (b & bit) !== 0);
        h('a1d9:' + (l ? l[0] : 0));
        put(ftolAt(R, S, 0x0076a240, i32(m.u32(u32(S + 0xc))) * (l ? k(l[1]) : f64(m, mul))));
        w(0xc, v);
      }
    }
    const mood = () => i8(c.X(t, 0x19c));
    const f = mood() < 0 ? 0x00afbe08 : mood() < 0x19 ? 0x00bee8d0 : mood() < 0x32 ? 0x00c01948 : 0;
    if (f !== 0) { h('a295'); put(ftolAt(R, S, 0x0076a29a, i32(m.u32(u32(S + 0xc))) * k(f))); }
    if ((flag & 0xff) !== 0) no(0x0076a2a9);
    return u32(v);
  });
  // 0076a580 (thiscall on a player): is the least his side asks more than he has
  def(0x0076a580, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 });
    const c = caller(R, u32(E - 0x10), r);
    const P = () => vb(m, t, 4);
    const x = r.ebx = c.X(P(), 0xdc), tm = c.X(P(), 0x98);
    const y = tm !== 0 ? (r.edi = m.u32(u32(tm + 0xd0))) : 0;
    if (x === 0 || tm === 0 || y === 0) return 0;
    h('a5c8');
    const have = m.i32(u32(x + 0x10));
    r.ebx = u32(have);
    const v = c.X(y, 0xc8);
    m.w32(u32(E - 4), v);
    return have < ftolAt(R, u32(E - 0x10), 0x0076a5e8, i32(v) * f64(m, 0x00afbe08)) ? 1 : 0;
  });
  // 0076bfb0 (thiscall on a player; a flag; ret 4): his place among those of
  // his own sort in all the squads of his team
  def(0x0076bfb0, 1, 'u16', (R, t, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t);
    save(R, u32(E - 0x10), 'edi');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 0x14), r);
    const tm = () => c.X(vb(m, t, 4), 0x98), who = p => c.A(0x00722050, p);
    if (tm() === 0) return 0xffff;                                          // untested
    save(R, u32(E - 0x14), 'ebx');
    c.esp = u32(E - 0x18);
    const n = u32(E - 0xc), at = u32(E - 0x10);
    m.w32(n, 1);
    m.w32(u32(E - 4), c.A(0x0076a060, t, flag));
    r.ebx = lo(r.ebx, 0);
    m.w8(at, 0);
    if (m.i8(u32(tm() + 0x60)) !== 0) {
      save(R, u32(E - 0x18), 'ebp', 'esi');
      c.esp = S;
      for (let b = 0; ;) {
        const squad = () => { const x = tm(); return i8(b) < m.i8(u32(x + 0x60)) ? c.X(u32(x + 0x58), 0x24, r.esi) : 0; };
        const x0 = tm();
        if (i8(b) < m.i8(u32(x0 + 0x60))) {
          r.esi = m.u32(at);
          if (c.X(u32(x0 + 0x58), 0x24, r.esi) !== 0) {
            r.ebp = 0;
            for (let j = 0; ; ) {
              m.w32(u32(E - 8), j);
              if (i16(j) >= m.i16(u32(squad() + 0x64))) break;
              const e = r.esi = c.X(u32(squad() + 0x5c), 0x24, j);
              if (e !== 0 && who(vb(m, e, 4)) !== 0) {
                const p = r.ebp = who(vb(m, e, 4));
                if (p !== who(vb(m, t, 4)) && i32(c.A(0x0076a060, c.under([flag], () => who(vb(m, e, 4))), flag)) > m.i32(u32(E - 4))
                  && who(vb(m, e, 4)) !== t && c.x(e, 0x68) === 0 && c.x(e, 0x6c) === 0) {
                  h('c144');
                  m.w32(n, m.u32(n) + 1);
                }
              }
              j = m.u32(u32(E - 8)) + 1;
              r.ebp = u32(j);
              r.esi = m.u32(at);
            }
          }
        }
        r.ebx = lo(r.ebx, ++b);
        m.w8(at, b);
        if (i8(b) >= m.i8(u32(tm() + 0x60))) break;
      }
    }
    return m.u16(n);
  });

  // 0062fcb0 (thiscall on the players' part of the news; a person; ret 4):
  // what could be said of a move for him, 1 .. 6, 0 for nothing
  def(0x0062fcb0, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    save(R, E, 'esi');
    const r = regs(R, { esi: p });
    const c = caller(R, u32(E - 4), r);
    if (p === 0) return 0;                                                  // untested
    const pl = () => c.A(0x00722050, p), club = () => c.A(0x00723c90, p), X = (s, ...a) => c.X(p, s, ...a), tm = () => X(0x98);
    if (pl() === 0 || tm() === 0) return 0;                                 // untested
    save(R, u32(E - 4), 'edi');
    c.esp = u32(E - 8);
    if (club() === 0) return 0;                                             // untested
    const deal = () => { r.edi = m.u32(p); return X(0xe4, club()); };
    if (deal() === 0) return 0;                                             // untested
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    const con = deal();
    r.edi = con;
    const mine = r.ebx = c.A(0x0074d2e0, club());
    if (mine !== tm()) { h('fd35'); return 0; }                             // untested
    if (con !== 0 && (m.u32(u32(con + 0x28)) & 2) !== 0) { h('fd35:2'); return 0; }   // untested
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    const paid = c.under([0, 0], () => c.X(con, 0x20));
    const T0 = c.under([0, paid, 0, 0], tm);
    const v = i32(c.A(0x0068b4b0, c.under([T0, 0, paid, 0, 0], pl), T0, 0, paid, 0, 0));
    r.ebp = u32(v);
    m.w8(u32(E + 4), 0);
    let low = false;
    if (tm() !== 0 && i8(c.A(0x00754400, tm())) === -2) { h('fd9f'); low = true; m.w8(u32(E + 4), 1); }   // untested
    const left = i16(c.A(0x00762880, con, DATE, 0));
    r.ebx = u32(left);
    const more = () => left > (0x57 - i8(X(0x170))) * 5;
    if (v < -2000) {                                                        // untested
      h('fdbd');
      if (i16(c.X(pl(), 0xc)) > 0x109a) {
        if (more()) return 1;
        if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0) return 2;
        return low && i8(X(0x16c)) < 6 ? 3 : 4;
      }
    }
    if (v > 0x1388) { h('fe36'); return low && i8(X(0x16c)) > 0xa ? 5 : 6; }   // untested
    if (i16(c.X(pl(), 0x10)) > 0xcb2 && i8(X(0x28, 0)) > 0x14 && more()) { h('fe98'); return 1; }   // untested
    return 0;
  });

  // 00419a40 (thiscall on a view; a person or 0, someone who asks or 0, a
  // contract or 0; ret 0xc): the view filled in
  def(0x00419a40, 3, 'none', (R, t, p, boss, deal) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c);
    t = u32(t); p = u32(p); boss = u32(boss);
    const done = seh(R, E, 0x00a41b38);
    const w = (o, v) => m.w32(u32(S + o), v), d = o => m.u32(u32(S + o));
    const b = (o, v) => m.w8(u32(t + o), v), tw = (o, v) => m.w16(u32(t + o), v), td = (o, v) => m.w32(u32(t + o), v);
    try {
      save(R, u32(E - 0x3c), 'esi', 'edi');
      w(0x20, 0x00aca3cc); w(0x24, 0); m.w8(u32(S + 0x28), 0);
      m.w32(u32(E - 4), 0);
      if (p === 0) return;
      save(R, u32(E - 0x44), 'ebx', 'ebp');
      const r = regs(R, { esi: t, edi: p });
      const c = caller(R, S, r);
      const X = (s, ...a) => c.X(p, s, ...a), q = s => i8(X(s)), who = () => c.A(0x00722050, p), team = x => c.A(0x0074d2e0, x);
      td(8, X(0x60));
      const pl = who();
      w(0x14, pl);
      c.A(0x00722010, p);
      const days = i32(r.ebp = X(0x1cc, 1));
      const calm = q(0x170);
      r.ebx = u32(calm);
      if (days < q(0x16c) - calm + 0x5a) { h('9acd'); b(0x19, 1); b(0x1a, 0); b(0x1b, 0); } else {
        b(0x19, 0);
        b(0x1a, days > 0xb4 ? 1 : 0);
        b(0x1b, days > 0x258 ? 1 : 0);
      }
      const club = r.ebp = X(0x90);
      w(0x10, club);
      c.A(0x00723c90, p);
      if (club !== 0 && d(0x58) === 0) w(0x58, X(0xe4, club));
      r.ebx = pl;
      if (pl !== 0 && club !== 0) {
        const lvl = m.i16(u32(club + 0x48));
        r.ebp = lo16(club, lvl);
        b(0x1c, i16(c.X(pl, 0xc)) > lvl ? 1 : 0);
      } else b(0x1c, 0);
      r.ebp = boss;
      if (boss !== 0 && club !== 0 && m.u32(u32(club + 0x1c)) !== 0 && c.A(0x00753030, m.u32(u32(club + 0x1c))) === boss) { h('9b79'); b(0x84, 1); }   // untested
      if (q(0x170) < 6) { h('9b8e'); b(0x1e, 0); }
      // very high, very low
      const ends = (s, hi, low) => {
        if (q(s) > 0xe) { b(hi, 1); b(low, 0); } else { b(hi, 0); b(low, q(s) < 6 ? 1 : 0); }
      };
      ends(0x164, 0x1f, 0x21);
      if (q(0x174) < 0xa && q(0x17c) < 6 && q(0x170) > 5) { h('9bd6'); b(0x20, 1); }
      if (q(0x168) > 0xe) b(0x50, 1);
      if (q(0x17c) > 0xe) b(0x51, 1);
      ends(0x174, 0x22, 0x23);
      b(0x24, q(0x17c) < 6 ? 1 : 0);
      ends(0x16c, 0x25, 0x26);
      if (pl !== 0) { b(0x27, 1); tw(0x12, c.X(pl, 0x10)); } else b(0x27, 0);
      const age = i8(X(0x28, 0));
      m.w8(u32(E + 4), age);
      let fig = 0;
      if (pl !== 0) {
        const gk = i8(c.X(pl, 0x84)) >= 0xf;
        if (age > (gk ? 0x23 : 0x21)) { b(0x28, 1); b(0x29, 0); } else if (age < (gk ? 0x19 : 0x18)) { b(0x28, 0); b(0x29, 1); }
        b(0x1d, c.x(pl, 0x20) !== 0 && i16(c.X(pl, 0x28)) > 7 ? 1 : 0);
        b(0x37, c.A(0x007a7460, pl));
        b(0x38, c.A(0x0076a580, pl));
        fig = r.ebp = c.A(0x007cb1f0, pl);
      } else {                                                              // untested
        h('9dfd');
        b(0x37, 0);
        if (age > 0x3c) { b(0x28, 1); b(0x29, 0); } else { b(0x28, 0); b(0x29, age >= 0x23 ? 0 : 1); }
        b(0x1d, 0); b(0x38, 0);
      }
      if (fig !== 0) {
        b(0x3e, c.A(0x007c96c0, null, u32(fig + 0x24)));
        wf32(m, u32(t + 0x40), D8(R, c, 0x007c87f0, fig));
        const at = u32(S + 0x18);
        w64(m, at, fig97(R, c, fig, 0xc, 5));
        const y = fig97(R, c, fig, 0xb, 5), x = f64(m, at);
        w64(m, at, x + x + y);
        if (f64(m, at) !== f64(m, 0x00ab5ee0) && fig97(R, c, fig, 0x1d, 5) !== f64(m, 0x00ab5ee0)) {
          h('9dce');
          w64(m, u32(t + 0x48), f64(m, at) / D8(R, c, 0x00413f50, fig));
        }
        b(0x44, ftolAt(R, S, 0x00419df8, fig97(R, c, fig, 0x1d, 1)));
      } else {
        h('9e19');                                                          // untested
        b(0x3e, 0x23); td(0x48, 0); td(0x4c, 0); td(0x40, 0x40d9999a); b(0x44, 0);
      }
      r.ebp = club;
      b(0x45, 0x4b);
      if (club !== 0) {
        if (boss !== 0) {                                                   // untested
          h('9e49');
          const side = () => c.X(vb(m, boss, 4), 0x98);
          if (side() !== 0 && team(club) !== 0) {
            const x = r.ebx = side();
            if (x === team(club)) b(0x85, 1);
          }
        }
        const con = r.ebx = d(0x58);
        if (con !== 0) {
          const f = m.u8(u32(con + 0x26));
          td(0, m.u32(u32(con + 0x28))); td(4, m.u32(u32(con + 0x2c)));
          tw(0x10, m.i8(u32(con + 0x30)));
          b(0x2a, m.u8(u32(con + 0x35)));
          b(0x2b, f & 1); b(0x2c, f >>> 3 & 1); b(0x2d, f >>> 1 & 1);
          b(0x18, c.A(0x00763680, con, p));
          b(0x36, m.u8(u32(con + 0x32)));
          b(0x94, m.u8(u32(con + 0x26)) >>> 5 & 1);
          r.ebp = con;
          if (who() !== 0) {
            r.ebp = club;
            for (const [o, a] of [[0x6c, 0x00765b70], [0x54, 0x00765810], [0x60, 0x00765a50], [0x78, 0x00765930]]) {
              const x = c.under([u32(t + o)], who);
              r.ebp = con;
              c.A(a, con, x, u32(t + o));
            }
            const names = u32(S + 0x20);
            c.A(0x00760950, vb(m, who(), 8), names, 0);
            r.ebx = lo(r.ebx, 0);
            m.w8(u32(E + 8), 0);
            if (m.i8(u32(names + 8)) > 0) {
              h('9f90');
              const l = r.ebp = u32(t + 0x88);
              for (let i = 0; i8(i) < m.i8(u32(names + 8));) {
                w(0x18, m.u32(l));
                c.X(l, 4, c.X(names, 0x24, d(0x54)));
                r.ebx = lo(r.ebx, ++i);
                m.w8(u32(E + 8), i);
              }
              r.ebp = d(0x58);
            }
          }
          const late = m.u8(u32(E + 4)) === 0x11 && (r.ebx = club, team(club) !== 0) && m.u8(u32(team(club) + 0xa3)) === 1 && c.x(con, 0x14) === 0;
          if (late) h('9ffb');                                              // untested
          b(0x87, late ? 1 : 0);
          const part = c.A(PART, null, m.u8(0x00d0d319));
          if (part !== 0) b(0x95, c.A(0x0062fcb0, part, p));
        }
      }
      b(0x17, m.u8(u32(p + 0x10)) & 1);
      b(0x16, X(0x154));
      const cl = r.ebp = X(0x90);
      r.ebx = 0;
      w(0x58, cl);
      let row = 0;
      if (cl === 0) {
        h('a218');                                                          // untested
        tw(0x14, 0); b(0x30, 0); td(0xc, 0); b(0x31, 0); b(0x32, 0); b(0x2f, 1);
      } else {
        tw(0x14, m.u16(u32(cl + 0x48)));
        b(0x30, c.A(0x00613a80, cl));
        const tm = team(cl);
        td(0xc, tm);
        if (tm === 0) { h('a093'); return; }                                // untested (the list as it is)
        b(0x3d, m.u8(u32(tm + 0x110)));
        const mgr = r.ebp = c.A(0x0074f5b0, cl, 1);
        if (mgr !== 0) {
          const lvl = m.i16(u32(cl + 0x48));
          w(0x54, lvl);
          const n = i8(ftolAt(R, S, 0x0041a0d5, lvl * f32(m, 0x00aced2c))) + 6;
          r.ebx = u32(n);
          b(0x31, i8(c.X(mgr, 0x70)) < n ? 1 : 0);
          b(0x32, i8(c.X(mgr, 0x5c)) < n ? 1 : 0);
          const own = m.i16(u32(club + 0x48));
          const lvl2 = () => { r.ebx = lo16(r.ebx, own); return i16(c.X(mgr, 0xc)); };
          if (club !== 0 && lvl2() > own + 0x2ee) { h('a127'); b(0x34, 1); }
          const time = () => i32(c.X(vb(m, mgr, 4), 0x1cc, 1));
          if (time() < 0x5a) { h('a146'); b(0x2e, 1); } else if (time() > 0x258) { h('a169'); b(0xa9, 1); }
          if (club !== 0 && lvl2() < own - 0x4e2) { h('a194'); b(0x33, 1); }
          b(0x2f, 0);
        } else { h('a19e'); b(0x2f, 1); b(0x31, 0); b(0x32, 0); }
        const lg = r.ebx = c.X(tm, 0x34);
        if (lg !== 0 && c.x(lg, 0x1c, 1) !== 0) {
          const tab = c.X(lg, 0x114);
          if (tab !== 0) { r.ebp = cl; row = r.ebx = c.A(0x007c3e50, tab, cl, 0); }
        }
      }
      r.ebp = cl;
      if (row !== 0) {
        const n = m.u8(u32(row + 0xa));
        if (i8(n) > 8) {
          h('a1ee');
          b(0x3a, m.u8(u32(row + 9))); b(0x39, m.u8(u32(row + 6)));
          b(0x3b, m.u8(c.A(0x00414590, row, u32(S + 0x2c))));
          b(0x3c, m.u8(u32(row + 0xa)));
        } else { h('a213'); b(0x3c, n); }
      } else { h('a233'); b(0x3a, 0xff); b(0x39, 0xff); b(0x3b, 0); b(0x3c, 0); }
      r.ebx = pl;
      b(0x86, pl !== 0 && cl !== 0 && c.X(vb(m, pl, 4), 0xc8, cl, 1) !== 0 ? 1 : 0);
      const friend = c.A(0x00635f60, p);
      td(0x98, friend);
      if (friend !== 0) { h('a28b'); td(0x9c, c.A(0x00635ff0, p, friend)); }
      const foe = c.A(0x00643390, p);
      td(0xa0, foe);
      if (foe !== 0) { h('a2aa'); td(0xa4, c.A(0x00643410, p, foe)); }
      const tm2 = m.u32(u32(t + 0xc));
      let first = 0;
      if (cl !== 0 && tm2 !== 0) {
        const k = m.i8(u32(tm2 + 0x60));
        first = (k > 0 ? c.X(u32(tm2 + 0x58), 0x24, 0) : 0) === cl ? 1 : 0;
      }
      b(0x35, first);
      if (pl !== 0) b(0xa8, c.A(0x0075fcc0, vb(m, pl, 8), 0));
      const mem = d(0x24);
      w(0x20, 0x00aca3cc);
      if (mem !== 0) c.A(FREE, null, mem);
    } finally { done(); }
  });

  // 0056eaa0 (thiscall on a message of the news; the club, someone, someone,
  // the person, its kind, two marks, a last one or 0; ret 0x20)
  def(0x0056eaa0, 8, 'none', (R, t, club, a2, a3, p, kind, x, y, last) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); club = u32(club); p = u32(p); kind = i8(kind);
    save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: t, edi: club });
    const c = caller(R, S, r);
    const td = (o, v) => m.w32(u32(t + o), v), d = o => m.u32(u32(t + o));
    if (club !== 0) {
      td(0x24, club);
      if (c.A(0x0074d2f0, club) !== 0) td(0x3c, c.A(0x0074d2f0, d(0x24)));
      const v = c.A(0x0074f9c0, club);
      td(0x70, v);
      if (v === 0) { h('ead9'); td(0x70, c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56)); }   // untested
    }
    if (u32(a2) !== 0) td(0x28, a2);
    if (u32(a3) !== 0) td(0x2c, a3);
    if (u32(last) !== 0) td(0x74, last);                                    // untested
    if (p !== 0) {
      td(0x30, p);
      if (c.X(p, 0x60) !== 0) {
        td(0x38, c.X(d(0x30), 0x60));
        const g = c.A(0x00753030, c.X(d(0x30), 0x60));
        td(0x68, g === 0 ? 0 : vb(m, g, 4));
      }
      const pl = () => c.A(0x007220f0, d(0x30));
      if (pl() !== 0 && c.X(pl(), 0x80) !== 0) {
        const q = pl();
        m.w16(u32(t + 0x44), m.u16(u32(c.A(0x0071e9d0, c.under([u32(S + 0x10)], () => c.X(q, 0x80)), u32(S + 0x10)) + 4)));
      }
      c.A(0x00419a40, u32(t + 0x78), d(0x30), 0, 0);
    }
    if (kind !== 0) m.w16(u32(t + 0x34), kind);
    const part = c.A(PART, null, m.u8(0x00d0d315));
    m.w32(u32(S + 0xc), 0); m.w32(u32(S + 0x1c), 0);
    m.w8(u32(t + 0x48), c.A(0x006285f0, part, 0x80, d(0x24), u32(S + 0xc), u32(S + 0x1c), u32(t + 0x4c)));
    if (d(0x30) !== 0 && d(0x24) !== 0 && c.A(0x0074d2e0, d(0x24)) !== 0) c.A(0x0042f0d0, u32(t + 0x50), d(0x30));
    m.w8(u32(t + 0x6c), x); m.w8(u32(t + 0x6d), y);
    if ([0xb, 0xc, 0xd, 0xe, 0x16].includes(m.i16(u32(t + 0x34)))) {
      h('ec44');                                                            // untested
      const o = u32(S + 0x10);
      m.w32(o, 0x003c0055); m.w32(u32(o + 4), 0);
      c.A(0x00761e90, c.under([o], () => c.A(0x00722030, d(0x30))), o);
    }
  });
  // 0056ec80 (thiscall on such a message; a file; ret 4): written out
  def(0x0056ec80, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    const d = o => m.u32(u32(t + o));
    const obj = o => c.A(0x0072c4d0, CLUBS, d(o), s, 0);
    const txt = o => { if (m.u8(u32(s + 8)) !== 0) no(0x0056ecf4); c.A(0x00414530, CLUBS, d(o), s); };
    const B = o => c.A(0x00974400, s, m.u8(u32(t + o))), W = o => c.A(0x00974410, s, m.u16(u32(t + o)));
    c.A(0x007388a0, CLUBS, d(0x24), s, 0, 0);
    obj(0x28); obj(0x2c); obj(0x30);
    W(0x34); txt(0x38); txt(0x3c); W(0x44); txt(0x4c); B(0x48);
    c.A(0x0042f090, u32(t + 0x50), s);
    obj(0x68); B(0x6c); B(0x6d); txt(0x70); obj(0x74);
    c.A(0x00418480, u32(t + 0x78), s);
    return 1;
  });

  // 00421850 (thiscall on a board's opinion; a factor, another or 0; ret 8):
  // where the club stands against what was hoped, 0 .. 2
  def(0x00421850, 2, 'u8', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0x10), r);
    const A = u32(E + 4), B = u32(E + 8);
    if (f32(m, B) === f64(m, 0x00ab5ee0)) {
      const club = m.u32(t);
      if (club === 0 || m.i8(u32(club + 0x60)) <= 0) return 1;              // untested
      const sq = r.ebp = c.X(u32(club + 0x58), 0x24, 0);
      if (sq === 0) return 1;                                               // untested
      const lg = r.esi = c.X(m.u32(t), 0x34);
      if (lg === 0 || c.x(lg, 0x1c, 1) === 0) return 1;                     // untested
      const st = r.edi = c.X(lg, 0x110, sq);
      if (st === 0) return 1;                                               // untested
      const row = r.ebx = c.A(0x007c3e50, st, sq, 0);
      if (row === 0) return 1;                                              // untested
      wf32(m, A, D8(R, c, 0x007bd1c0, st, row, 3));
      if (D8(R, c, 0x007bd1c0, st, row, 1) < f32(m, 0x00adb5d0)) return 1;  // untested
      const n = m.i16(u32(lg + 0x60));
      let k = 0x00adb5b8;
      if (n !== 0) {
        m.w32(B, m.i16(u32(sq + 0x48)));
        const x = m.i32(B);
        m.w32(B, Math.imul(n, 0x1f4));
        const y = x / m.i32(B);
        k = y > f64(m, 0x00adb5c8) ? 0x00adb5c0 : y < f64(m, 0x00ab6d28) ? 0x00adb5bc : 0;
        if (k === 0) wf32(m, B, y);
      } else h('195f');                                                     // untested
      if (k !== 0) wf32(m, B, f32(m, k));
    } else h('1969');                                                       // untested
    const z = f32(m, A) * f32(m, B);
    if (z > f64(m, 0x00adb5b0)) { h('197e'); return 2; }                    // untested
    if (z < f64(m, 0x00adb5a8)) { h('1996'); return 0; }
    return 1;                                                               // untested
  });
  // 0062f040 (thiscall; a player, a club, his contract, why, how, another
  // mark, a last one; ret 0x1c): what his club does, a number or 0
  def(0x0062f040, 7, 'u8', (R, t, p, club, con, a4, a5, a6, a7) => {
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: club });
    const c = caller(R, u32(E - 8), r);
    const tm = () => c.A(0x0074d2e0, club), b = o => m.i8(u32(E + o));
    if (p === 0 || club === 0 || (a4 & 0xff) === 0 || u32(con) === 0) return 0;   // untested
    let n = i8(a6);
    r.ebx = lo(r.ebx, n);
    if (n === 0 || tm() === 0) return 0;                                    // untested
    save(R, u32(E - 8), 'ebp', 'edi');
    c.esp = u32(E - 0x10);
    r.ebp = 0;
    const part = r.edi = c.A(PART, null, m.u8(0x00d0d314));
    m.w8(u32(E + 0x18), 0); m.w8(u32(E + 8), 0);
    const mgr = () => c.A(0x0074f5b0, club, 1);
    if (mgr() !== 0 && c.A(0x00722010, vb(m, mgr(), 4)) !== 0) c.A(0x00722010, vb(m, mgr(), 4));
    if (c.A(0x00612b10, part, tm()) !== 0) r.ebp = c.A(0x00612b10, part, tm());
    const mood = () => m.i8(u32(tm() + 0x110));
    const [add, lvl] = mood() >= 7 ? [3, 6] : mood() >= 5 ? [2, 5] : mood() >= -2 ? [1, 4] : mood() <= -3 ? [-1, 3] : mood() <= -5 ? [-2, 2]
      : mood() <= -7 ? [-3, 1] : [0, 0];
    h('f120:' + lvl);
    n = i8(n + add);
    r.ebx = lo(r.ebx, n);
    if (lvl !== 0) m.w8(u32(E + 0x18), lvl);
    if (i16(c.A(0x0076bfb0, m.u32(u32(E + 4)), 0)) <= 3) { h('f1bb'); n = i8(n + 2); r.ebx = lo(r.ebx, n); m.w8(u32(E + 8), 1); }   // untested
    c.A(0x00422320, r.ebp, Math.imul(n, 0x19), 3);
    const v = c.a(0x00421850, r.ebp, 0, 0);
    if (n < -0xa) return 0;                                                 // untested
    const why = i8(a4), how = i8(a5), end = i8(a7), up = b(8) !== 0;
    if (why === 1) {
      h('f1f3');
      if (end !== 2) return 0;                                              // untested
      return how === 5 && v === 0 && b(0x18) >= 4 ? 0x18 : 0x19;
    }
    h('f217');                                                              // untested
    if (why !== 3 || end !== 1) return 0;
    if (how !== 1) return up ? 0x1b : 0x1d;
    if (v === 2 && b(0x18) <= 3) return up ? 0x1a : 0x1c;
    return up ? 0x1b : 0x1d;
  });
  // a person's own figures moved, each with a chance of one half: [the
  // method that reads it (0: the byte +0x14b), the one that sets it, by how
  // much], 1 .. 20; the new one in the byte at `cell`
  function moved(m, c, q, cell, by) {
    for (const [get, set, add] of by) {
      let v = get === 0 ? m.i8(u32(q + 0x14b)) : i8(c.X(vb(m, q, 4), get));
      if (c.A(0x00982790, RNG, 2) === 0) v = i8(v + add);
      v = Math.min(Math.max(v, 1), 0x14);
      if (get === 0) { m.w8(u32(q + 0x14b), v); continue; }
      m.w8(cell, v);
      c.X(vb(m, q, 4), set, m.u32(cell));
    }
  }
  // 0062e860, 0062e030 (thiscall; a player, a club, his contract, how hard it
  // hits him (1 .. 4), a mark; ret 0x14): his spirits after bad news, and
  // after good news. By how hard: his temper (+0x190), the contract's
  // pleasure (when the mark is this one's), the share of his morale, what he
  // thinks of the manager, and the manager's own figures
  const SPIRITS = [
    // (where the numbers stand in the code; 1, 0 and -1 are themselves)
    [0x0062e860, 2, -1, 0x1c0, {
      4: [0x0062e8a7, 0x0062e8b9, 0x00ae5260, 0x0062e964, [0x0062e9ff, 0x0062ea4b, 0x0062ea90, 0x0062ec85]],
      3: [0x0062eaa9, 0x0062eabb, 0x00ab6eb0, 0, [0x0062eb9f, 0x0062ebeb, -1, 0x0062ec85]],
      2: [1, 0x0062ecbe, 0x00adb5f0, 0, [0x0062ed6b, 0x0062edb7, -1, -1]], 1: [0, 0x0062ee74, 0x00adb640, 0, [-1, -1, -1, -1]] }],
    [0x0062e030, 1, 1, 0x1bc, {
      4: [0x0062e077, 0x0062e089, 0x00ae5260, 0x0062e0fb, [0x0062e194, 0x0062e1e0, 0x0062e21f, 0x0062e27b]],
      3: [0x0062e2a2, 0x0062e2b4, 0x00ab6eb0, 0x0062e326, [1, 0x0062e40c, 0x0062e44b, 1]],
      2: [1, 0x0062e4df, 0x00adb5f0, 0, [1, 0x0062e5d5, 1, 1]], 1: [0, 0x0062e692, 0x00adb640, 0, [1, 1, 1, 1]] }],
  ];
  const there = v => (v > 0xffff ? imm(v) : v);
  for (const [addr, its, sign, says, by] of SPIRITS) {
    def(addr, 5, 'none', (R, t, p, club, con, k, mark) => {
      const m = R.m, E = R.sp, S = u32(E - 0x10), cell = u32(E + 0x14);
      p = u32(p); club = u32(club); con = u32(con);
      if (p === 0 || club === 0 || (k & 0xff) === 0 || con === 0) return;   // untested
      save(R, E, 'esi', 'edi', 'ebp', 'ebx');
      const r = regs(R, { esi: p, edi: club, ebp: con });
      const c = caller(R, S, r), row = by[i8(k)];
      if (row === undefined) return;                                        // untested
      const temper = sign * there(row[0]), joy = there(row[1]), share = row[2], word = there(row[3]), own = row[4].map(there), bad = sign < 0;
      if (temper !== 0) { h(addr.toString(16) + ':' + i8(k)); const v = c.X(p, 0x174); c.X(p, 0x190, lo(v, v + temper)); }   // untested
      if ((mark & 0xff) === its) { h(addr.toString(16) + ':con'); c.A(0x0052c560, con, u32(joy)); }
      const v = i16(c.X(p, 4));
      m.w32(cell, v);
      c.A(0x0076a8c0, p, ftolAt(R, S, 0x0062ee9b, sign * (v * f64(m, share))));
      if (bad && i8(k) >= 3) {
        const n = r.ebx = c.A(0x00982790, RNG, 6);
        if (i8(c.X(vb(m, p, 4), 0x17c)) < i32(n)) { h('e911'); c.A(0x00764ef0, con, 0x80000, 0); }   // untested
      }
      const mgr = () => c.A(0x0074f5b0, club, 1), him = x => c.A(0x007ce5c0, vb(m, x, 4));
      if (word !== 0 && mgr() !== 0 && him(mgr()) !== 0) {
        h(addr.toString(16) + ':word');                                     // untested
        c.X(vb(m, p, 4), says, c.under([word, 0], () => him(mgr())), word, 0);
      }
      if (mgr() === 0 || c.x(vb(m, mgr(), 4), 0x140) === 0) return;
      h(addr.toString(16) + ':own');                                        // untested
      const q = r.esi = c.A(0x00722090, vb(m, mgr(), 4));
      if (q !== 0) moved(m, c, q, cell, [[0x174, 0x194, own[0]], [0, 0, own[1]], [0x16c, 0x18c, own[2]], [0x17c, 0x19c, own[3]]]);
    });
  }
  // 0062f2a0 (thiscall; a player, a club, his contract, why (1, 3), what came
  // of it, a figure, whose word (1, 2); ret 0x1c): the board's trust in the
  // manager moved, and the number of what is said about it, or 0
  def(0x0062f2a0, 7, 'u8', (R, t, p, club, con, why, how, n, end) => {      // untested
    const m = R.m, E = R.sp, b = o => m.u8(u32(E + o)), N = u32(E + 0x18), UP = u32(E + 8);
    p = u32(p); club = u32(club);
    save(R, E, 'esi');
    if (p === 0) return 0;
    const r = regs(R, { esi: club }), c = caller(R, u32(E - 4), r), tm = () => c.A(0x0074d2e0, club);
    if (club === 0 || (why & 0xff) === 0 || u32(con) === 0 || (n & 0xff) === 0 || tm() === 0) return 0;
    save(R, u32(E - 4), 'ebx', 'ebp', 'edi');
    c.esp = u32(E - 0x10);
    r.ebp = 0;
    const part = r.edi = c.A(PART, null, m.u8(0x00d0d314));
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(UP, 0);
    const mgr = () => c.A(0x0074f5b0, club, 1);
    if (mgr() !== 0 && c.A(0x00722010, vb(m, mgr(), 4)) !== 0) c.A(0x00722010, vb(m, mgr(), 4));
    if (c.A(0x00612b10, part, tm()) !== 0) r.ebp = c.A(0x00612b10, part, tm());
    const o = r.ebp, mood = () => m.i8(u32(tm() + 0x110));
    const [add, lvl] = mood() >= 7 ? [-3, 6] : mood() >= 5 ? [-2, 5] : mood() >= -2 ? [-1, 4] : mood() <= -3 ? [1, 3] : [0, 0];
    r.ebx = lo(r.ebx, lvl);
    m.w8(N, m.u8(N) + add);
    if (i16(c.A(0x0076bfb0, m.u32(u32(E + 4)), 0)) <= 3) { h('f420'); m.w8(N, m.u8(N) + 2); m.w8(UP, 1); }
    c.A(0x00422320, o, Math.imul(m.i8(N), -0x19), 3);
    c.A(0x00421850, o, 0, 0);
    if (m.i8(N) < -0xa) return 0;
    const seen = () => c.a(0x00425470, o), whose = b(0x1c), came = b(0x14), first = came === 0 || came === 3;
    let base, last = false;
    if (b(0x10) === 3 && whose === 2 && first) base = immsAt([0x0062f4d1, 0x0062f4fb, 0x0062f51d, 0x0062f4a4]);
    else if (b(0x10) === 3 && whose === 2 && (came === 1 || came === 2)) base = immsAt([0x0062f59b, 0x0062f5c5, 0x0062f5e7, 0x0062f56e]);
    else if (b(0x10) === 1 && whose === 1 && first) { base = immsAt([0x0062f67f, 0x0062f6cf, 0x0062f717, 0x0062f648]); last = true; } else if (b(0x10) === 1 && whose === 1 && (came === 4 || came === 5)) base = immsAt([0x0062f7b1, 0x0062f7db, 0x0062f7fd, 0x0062f784]);
    else return 0;
    h('f47c:' + base[0]);
    const known = seen() === 2 || seen() === 1, kind = m.u8(u32(o + 0x2c));
    const v = base[!known ? 3 : kind === 1 ? 0 : kind === 2 ? 1 : 2] + (b(8) !== 0 ? 0 : 2);
    if (last && known) return v + (lvl <= 3 && seen() === 2 ? 0 : 1);
    return v + (lvl > 3 ? 1 : 0);
  });

  // 00638110 (thiscall on the news of clubs; a person, a club, what; ret
  // 0xc): a word from the club about one who isn't happy there
  def(0x00638110, 3, 'none', (R, t, p, club, what) => {
    const m = R.m, E = R.sp, S = u32(E - 0x22c), state = u32(E - 4);
    t = u32(t); p = u32(p); club = u32(club);
    const done = seh(R, E, 0x00a68b16);
    try {
      save(R, u32(E - 0x21c), 'ebx', 'ebp');
      if (p === 0) return;                                                  // untested
      saveReg(R, u32(E - 0x228), 'edi');
      if (club === 0) return;                                               // untested
      saveReg(R, S, 'esi');
      const r = regs(R, { ebx: t, ebp: 0, edi: club });
      const c = caller(R, S, r);
      const w = (o, v) => m.w32(u32(S + o), v), d = o => m.u32(u32(S + o));
      const b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
      const F = o => f32(m, u32(S + o)), wF = (o, v) => wf32(m, u32(S + o), v);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = news;
      w(0x44, news);
      const boards = c.under([m.u8(0x00d0d30e)], () => c.A(PART, null, m.u8(0x00d0d314)));
      w(0x3c, boards);
      w(0x40, c.under([m.u8(0x00d0d314), m.u8(0x00d0d30e)], () => c.A(PART, null, m.u8(0x00d0d310))));
      const msg = u32(S + 0xf8), view = u32(S + 0x48);
      c.A(0x00627960, msg);
      m.w32(state, 0); w(0x24, 0); w(0x38, 0);
      c.A(0x004191a0, view);
      m.w8(state, 1);
      wb(0x14, 0); w(0x34, 0); wb(0x23, 0); wb(0x22, 3);
      const speak = () => {
        if (news === 0 || boards === 0) return false;                       // untested
        const tm = () => c.A(0x0074d2e0, club), name = x => c.A(0x007ce5c0, vb(m, x, 4));
        const owner = () => m.u32(u32(tm() + 0xb4)), mgr = () => c.A(0x00753030, tm());
        if (tm() !== 0 && owner() !== 0 && name(owner()) !== 0) w(0x38, name(owner()));
        if (tm() !== 0 && mgr() !== 0 && name(mgr()) !== 0) w(0x24, name(mgr()));
        if (c.A(0x00722050, p) === 0) return false;                         // untested
        const pl = r.esi = c.A(0x00722050, p);
        if (c.x(pl, 0x20) !== 0) return false;                              // untested
        const P = () => vb(m, pl, 4);
        if (c.X(P(), 0x90) !== 0) {
          w(0x18, m.u32(u32(c.X(P(), 0x90) + 0x1c)));
          if (c.A(0x00722d10, P()) !== d(0x18)) return false;               // untested
        }
        if (c.X(p, 0x60) !== 0) c.X(p, 0x60);
        if (c.A(0x0074d2f0, club) !== 0) c.A(0x0074d2f0, club);
        const deal = () => c.X(P(), 0xe4, club);
        const con = deal() !== 0 ? deal() : 0;
        r.ebp = con;
        c.A(0x00419a40, view, p, 0, 0);
        w(0x18, d(0x88));
        if (con !== 0) wb(0x22, c.X(con, 0x20));
        const fig = c.A(0x007cb1f0, pl);
        w(0x10, fig);
        if (fig !== 0) {
          wb(0x23, ftolAt(R, S, 0x006383b8, D8(R, c, 0x0062c790, fig)));
          wF(0x34, D8(R, c, 0x0062c7f0, d(0x10)));
        }
        const k = u32(i8(b(0x22)) - 1);
        h('83d4:' + Math.min(k, 6));
        const [hi, low] = [[0x40e33333, 0x40dccccd], [0x40e00000, 0x40d9999a], [0x40dccccd, 0x40d66666], [0x40d9999a, 0x40d33333],
          [0x40d9999a, 0x40d33333], [0x40d66666, 0x40d00000], [0x40d33333, 0x40cccccd]][Math.min(k, 6)];
        w(0x2c, hi); w(0x30, low);
        const u = f32(m, 0x00bf9590);
        let v = i8(c.X(P(), 0x174));
        w(0x10, v);
        wF(0x28, v * u);
        v = i8(c.X(P(), 0x168));
        w(0x10, v);
        const x = v * u + F(0x28);
        wF(0x2c, F(0x2c) + x);
        wF(0x30, x + F(0x30));
        const how = what & 0xff;
        const good = (k, w2) => c.A(0x0062e030, t, pl, club, con, k, w2), ill = (k, w2) => c.A(0x0062e860, t, pl, club, con, k, w2);
        const one = (...a) => c.A(0x0062f040, t, pl, club, con, ...a), two = (...a) => c.A(0x0062f2a0, t, pl, club, con, ...a);
        // the club's word put down; true: something is said
        const say = a => { wb(0x14, a); return b(0x14) !== 0; };
        // the manager remembers it (a happening of kind 0x56) when nothing
        // but this is said
        const keep = (code, k, days = 0xa) => {
          h('keep:' + code);                                                // untested
          if (code !== 0) wb(0x14, code);
          if (c.A(0x00722050, P()) === 0 || d(0x24) === 0) return;
          wb(0x1b, k); wb(0x1a, days); wb(0x18, 0x56); w(0x1c, d(0x24)); wb(0x19, 3);
          c.A(0x00761e90, c.A(0x00722030, P()), u32(S + 0x18));
        };
        const patient = () => i8(c.X(P(), 0x168)) >= 0xf;
        // his figures against the two bounds: does he want more, or less
        const choose = () => {
          const poor = i8(b(0x23)) < 8, full = F(0x34) >= F(0x2c), under = F(0x34) <= F(0x30);
          if (!(F(0x18) < F(0x2c))) {
            h('88f7:' + how);                                               // untested
            if (how === 1) {
              if (poor) { good(2, 1); return say(one(3, 0, 2, 1)); }
              if (full) { good(1, 1); return say(one(3, 3, 1, 1)); }
              if (!under) { good(2, 1); return say(one(3, 2, 2, 1)); }
              good(3, 1);
              if (!say(one(3, 1, 3, 1))) keep(0xa, 6);
              return true;
            }
            if (how !== 2) return false;
            if (!poor && full) { ill(2, 2); return say(two(3, 3, 2, 2)); }
            const [k, came, code] = poor ? [3, 0, 0xb] : under ? [4, 1, 0xc] : [3, 2, 0xd];
            ill(k, 2);
            if (!say(two(3, came, k, 2))) keep(code, 4);
            return true;
          }
          if (!(F(0x18) > F(0x30))) {
            if (how === 1) {
              h('8b0e');                                                    // untested
              if (poor) { ill(1, 1); return say(two(1, 0, 3, 1)); }
              if (under) { ill(2, 1); return say(two(1, 3, 3, 1)); }
              if (!full) { ill(2, 1); return say(two(1, 4, 3, 1)); }
              ill(3, 1);
              if (!say(two(1, 5, 4, 1))) keep(0xe, 5);
              return true;
            }
            if (how !== 2) return false;                                    // untested
            // [what came of it, the figure, good news for a patient one and
            // for others (0: nothing is kept), the codes]
            const [came, n, g1, g2, c1, c2] = poor ? [0, 2, 4, 3, 0xf, 0x10] : under ? [3, 2, 3, 2, 0x11, 0] : full ? [5, 3, 4, 3, 0x12, 0x13] : [4, 2, 3, 2, 0x14, 0];
            h('8d80:' + came);                                              // 3: tested, the others not
            if (b(0x99) !== 0) ill(1, 2);
            else {
              h('8da6');                                                    // untested
              const pt = patient();
              good(pt ? g1 : g2, 2);
              if (pt || c2 !== 0) keep(pt ? c1 : c2, 3);
            }
            const a = one(1, came, n, 2);
            return b(0x14) !== 0 || say(a);
          }
          h('90a7:' + how);                                                 // untested
          if (how !== 1 && how !== 2) return false;
          if (poor) { good(how === 1 ? (patient() ? 2 : 1) : patient() ? 3 : 2, how); return false; }
          if (under) {
            if (how === 1) { if (patient()) { good(3, 1); keep(0x15, 6); } else good(2, 1); } else if (patient()) ill(2, 2); else { ill(3, 2); keep(0x16, 4); }
            const a = one(2, 2, how, how);
            return b(0x14) !== 0 || say(a);
          }
          if (full) {
            if (how === 1) { ill(patient() ? 1 : 2, 1); return say(two(2, 4, 1, 1)); }
            if (patient()) { good(3, 2); keep(0x17, 3); } else good(2, 2);
            const a = one(2, 4, 2, 2);
            return b(0x14) !== 0 || say(a);
          }
          if (i8(c.X(P(), 0x168)) >= (how === 1 ? 0xf : 0xa)) good(1, how); else ill(1, how);
          return false;
        };
        if (i8(b(0x23)) <= 2 || (con !== 0 && m.i8(u32(con + 0x33)) >= 2)) {
          // nobody could be content: it is said whatever else
          h('84c2:' + how);                                                 // untested
          const [k, w2] = how === 1 ? [3, 1] : [4, m.u32(u32(E + 0xc))];
          wb(0x14, how === 1 ? 0x5f : 0x5e);
          two(1, 1, k, w2);
          ill(k, w2);
          const q = c.x(d(0x24), 0x140) !== 0 ? c.A(0x00722090, d(0x24)) : 0;
          if (q !== 0) {
            w(0x28, q);
            const T = u32(S + 0x10), a = how === 1 ? [-2, -2, 1, -1, 1] : [-2, -2, -2, -3, -2];
            moved(m, c, q, T, [[0x174, 0x194, a[0]], [0, 0, a[1]], [0x16c, 0x18c, a[2]], [0x170, 0x190, a[3]], [0x17c, 0x19c, a[4]]]);
          }
        } else if (con === 0) return false;                                 // untested
        if (b(0x14) === 0 && (con === 0 || !choose())) return false;
        h('8b49');
        r.ebp = 0; r.ebx = boards;
        if (c.A(0x00612b10, boards, tm()) !== 0) {
          const o = r.ebx = c.A(0x00612b10, boards, tm());
          if (o !== 0 && (c.a(0x00425470, o) === 2 || c.a(0x00425470, o) === 1) && m.i32(u32(o + 0x28)) > -1) {
            h('8b9b');                                                      // untested
            r.ebp = c.A(0x004d4a90, CLUBS, m.u32(u32(o + 0x28)));
          }
        }
        wb(0x116, b(0x116) | 8);
        wb(0x118, 1); wb(0x114, 0xff); wb(0x115, 2);
        c.A(0x0056eaa0, msg, club, d(0x24), d(0x38), P(), d(0x14), 0, 0, r.ebp);
        r.ebx = d(0x44);
        c.A(0x0064fd50, r.ebx, msg, club, 0);
        c.A(0x0064fed0, r.ebx, msg, c.under([5], () => name(pl)), 5);
        if (m.u32(u32(club + 0x30)) === 0) return false;
        const nm = c.under([club], () => name(pl));
        if (c.a(0x00679590, d(0x40), nm, club) === 0) return false;
        h('8c50');
        c.A(0x006501d0, r.ebx, msg, m.u32(u32(club + 0x30)), NONE);
        return true;
      };
      speak();
      c.A(0x004ca3c0, view);
      c.A(0x00627a30, msg);
    } finally { done(); }
  });
  // 00425470 (thiscall on a board's opinion): how long the club's first man
  // of the kind 00756d20 looks for has been there, 1 .. 4
  def(0x00425470, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, L = u32(E - 0x18);
    const done = seh(R, E, 0x00a41fe8);
    try {
      const c = caller(R, L, regs(R));
      m.w32(L, 0x00adb57c); m.w32(u32(L + 4), 0); m.w8(u32(L + 8), 0);
      const club = m.u32(u32(t));
      m.w32(u32(E - 4), 0);
      if (club === 0) return 3;                                             // untested
      c.A(0x00756d20, club, L);
      const e = m.u8(u32(L + 8)) !== 0 ? c.X(L, 0x24, 0) : 0;
      if (e === 0) {                                                        // untested
        h('54cf');
        const p = m.u32(u32(L + 4));
        m.w32(L, 0x00adb57c);
        if (p !== 0) c.A(FREE, null, p);
        return 3;
      }
      const days = i32(c.X(vb(m, e, 4), 0x1cc, 1));
      c.A(0x00425230, L);
      return days < 0xe ? 1 : days < 0x5a ? 2 : days > 0x6d6 ? 4 : 3;
    } finally { done(); }
  });
  // 004216c0, 00421760 (untested both), 004217b0 (an opinion; v): as
  // 00421710, with another long one
  for (const [a, o] of [[0x004216c0, 2], [0x00421760, 6], [0x004217b0, 8]]) {
    def(a, 1, 'none', (R, t, v) => {
      const m = R.m;
      const put = (o2, low) => {
        const x = i16(m.u16(u32(t + o2)) + i32(v));
        m.w16(u32(t + o2), x > 0x2710 ? 0x2710 : x < low ? low : x);
      };
      put(0, 0); put(o, -0x2710);
    });
  }
  // 00627a10, 006278e0: the numbers of two kinds of message
  for (const [a, n] of [[0x00627a10, 0x1a1], [0x006278e0, 0x190]]) def(a, 0, 'u16', () => n);

  // ---- a player with something to say to the press ---------------------------------------

  // 00620130, 00620150 (thiscall; - / what he does; ret 4)
  def(0x00620130, 0, 'u8', (R) => (C(R, u32(R.sp - 8), regs(R), RAND, RNG, 3) === 0 ? 1 : 0));
  def(0x00620150, 1, 'u32', (R, t, k) => ([5, 0xa, 0x19].includes(k & 0xff) ? 0x59 : 0));
  // 00622730, 006225b0 (thiscall; the team, a person; ret 8): one who is
  // ambitious (vf +0x164) and over 29, or proud (vf +0x174; untested), now
  // and then has an entry about the team's club put on his list (00761e90)
  const listed = (R, c, who, club, kind, L) => {
    const m = R.m;
    m.w8(L, 0x1f); m.w8(u32(L + 2), kind); m.w32(u32(L + 4), club); m.w8(u32(L + 1), 4); m.w8(u32(L + 3), 0);
    c.A(0x00722030, who);
    c.A(0x00761e90, c.under([L], () => c.A(0x00722030, who)), L);
    return lo(c.r.eax, 1);
  };
  for (const [addr, kind] of [[0x00622730, 0x1e], [0x006225b0, 0x14]]) def(addr, 2, 'u8', (R, t, team, who) => {
    const m = R.m, E = R.sp;
    team = u32(team); who = u32(who);
    save(R, u32(E - 8), 'esi');
    const r = regs(R, { esi: who }), c = caller(R, u32(E - 0xc), r);
    if (kind === 0x1e) {
      if (i8(c.X(who, 0x164)) <= 0xc || i8(c.X(who, 0x28, 0)) <= 0x1d) return lo(r.eax, 0);
    } else if (i8(c.X(who, 0x174)) <= 0xa) return lo(r.eax, 0);             // untested
    if (c.A(RAND, RNG, kind === 0x1e ? 3 : 2) === 0) return lo(r.eax, 0);
    h(kind === 0x1e ? '2763' : '25d6');
    const club = m.i8(u32(team + 0x60)) > 0 ? c.X(u32(team + 0x58), 0x24, 0) : 0;
    return listed(R, c, who, club, kind, u32(E - 8));
  });
  // 006224c0 (untested): the same of a proud one who is not good enough for
  // the team's manager
  def(0x006224c0, 2, 'u8', (R, t, team, who) => {
    const m = R.m, E = R.sp;
    team = u32(team); who = u32(who);
    save(R, u32(E - 8), 'ebx', 'ebp');
    const r = regs(R, { ebp: who }), c = caller(R, u32(E - 0x10), r), was = [r.esi, r.edi];
    if (i8(c.X(who, 0x174)) <= 0xa || c.A(RAND, RNG, 2) === 0 || c.A(0x00722050, who) === 0) return lo(r.eax, 0);
    r.ebx = team;
    if (c.A(0x00753030, team) === 0) return lo(r.eax, 0);
    save(R, u32(E - 0x10), 'esi', 'edi');
    c.esp = u32(E - 0x18);
    const man = r.esi = c.A(0x00753030, team), pl = r.edi = c.A(0x00722050, who);
    const v = r.esi = u32(i16(c.X(man, 0xc)) + 0x2ee), w = i16(c.X(pl, 0x10));
    [r.esi, r.edi] = was;
    c.esp = u32(E - 0x10);
    if (i32(v) <= w || m.u32(u32(team + 0x9c)) === 0 || c.A(0x004027d0, team, 0) === 0) return lo(r.eax, 0);
    m.w8(u32(E - 8), 0x1f); m.w8(u32(E - 6), 0xf);
    return listed(R, c, who, c.A(0x004027d0, team, 0), 0xf, u32(E - 8));
  });
  // 0056c100 (thiscall on a message; the team, its manager, the person,
  // another or 0, the kind, a mark, -, one more mark; ret 0x20)
  def(0x0056c100, 8, 'none', (R, t, tm, man, p, other, kind, mark, x, last) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t);
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    const td = (o, v) => m.w32(u32(t + o), v), d = o => m.u32(u32(t + o)), b = (o, v) => m.w8(u32(t + o), v);
    if (u32(tm) !== 0) td(0x24, tm);
    if (u32(man) !== 0) td(0x28, c.A(0x007ce5c0, vb(m, u32(man), 4)));
    if (u32(p) !== 0) {
      td(0x2c, p);
      const pl = () => c.A(0x007220f0, d(0x2c));
      if (pl() !== 0 && c.X(pl(), 0x80) !== 0) {
        const q = pl(), out = u32(S + 8);
        m.w16(u32(t + 0x104), m.u16(u32(c.A(0x0071e9d0, c.under([out], () => c.X(q, 0x80)), out) + 4)));
      }
    }
    if (u32(other) !== 0) td(0x30, other);
    if ((kind & 0xff) !== 0) m.w16(u32(t + 0x34), i8(kind));
    td(0x38, 0);
    if (d(0x24) !== 0) td(0x38, c.A(0x00755a80, d(0x24)));
    if (d(0x38) === 0) { h('c1b7'); td(0x38, c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56)); }
    b(0x20, mark);
    if (d(0x2c) !== 0 && d(0x28) !== 0) b(0x40, i8(c.X(d(0x2c), 0x1a8, d(0x28))) > 0 ? 1 : 0);
    if ((last & 0xff) !== 0) { b(0x1e, m.u8(u32(t + 0x1e)) | 8); b(0x1c, 0xfe); b(0x1d, 2); }   // untested
    c.A(0x00419a40, u32(t + 0x108), d(0x2c), 0, 0);
    if (d(0x30) !== 0) c.A(0x00419a40, u32(t + 0x48), d(0x30), 0, 0);
    const part = r.edi = c.A(PART, null, m.u8(0x00d0d315));
    const a = u32(E + 8), z = u32(E + 4), T0 = d(0x24);
    m.w32(a, 0); m.w32(z, 0);
    const club = m.i8(u32(T0 + 0x60)) > 0 ? c.X(u32(T0 + 0x58), 0x24, 0) : 0;
    b(0xf8, c.A(0x006285f0, part, 0x80, club, a, z, u32(t + 0xfc)));
  });
  // 0062a230 (thiscall on the managers' plans; a person, packed bytes, what
  // he is asked about, a number; ret 0x10): an answer of his to the press
  def(0x0062a230, 4, 'none', (R, t, p, bits, x, n) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1e0);
    t = u32(t); p = u32(p); x = u32(x);
    const done = seh(R, E, 0x00a688eb);
    try {
      save(R, u32(E - 0x1d0), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(S + 0x14), t);
      const r = regs(R, { ebp: 0 });
      const c = caller(R, S, r);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      const msg = u32(S + 0x1c);
      m.w32(u32(S + 0x18), news);
      c.A(0x00627840, msg);
      m.w32(u32(E - 4), 0);
      const who = () => c.A(0x00722030, p), kind = m.u8(u32(E + 9));
      const speak = () => {
        if (kind === 3) { r.edi = p; r.ebx = x; r.ebp = x; } else if (kind === 4) r.edi = p; else r.esi = p;
        who();
        c.A(0x007616d0, c.under([u32(n)], who), u32(n));
        let tm = 0;
        if (kind === 3) {
          if (x === 0) return;                                              // untested
          const cl = () => c.X(x, 0x90), team = () => c.A(0x0074d2e0, cl());
          if (cl() === 0 && team() === 0) return;                           // untested
          tm = r.esi = team();
          if (c.A(0x00753030, tm) === 0 || cl() === 0) return;              // untested
        } else if (kind === 4) {
          h('a321');                                                        // untested
          if (x === 0) return;
          tm = r.esi = c.A(0x0074d2e0, x);
          if (tm === 0) return;
        } else { h('a4d7'); return; }                                       // untested
        if (m.u32(u32(tm + 0x9c)) === 0) return;                            // untested
        const mask = r.ebx = c.A(0x00620150, t, m.u32(u32(E + 0xa)));
        const first = m.i8(u32(tm + 0x60)) > 0 ? c.X(u32(tm + 0x58), 0x24, 0) : 0;
        const own = c.a(0x0074ecf0, first, 0);
        m.w8(u32(S + 0x13), own);
        const k = m.u8(u32(E + 0xa)), i = [5, 0xa, 0xf, 0x14, 0x19, 0x1e].indexOf(k);
        if (i < 0) return;                                                  // untested
        h('a3a7:' + i);
        const rest = [p, k === 0xa ? r.ebp : 0, 0x1e + i, 1, mask, 0];
        const man = c.under(rest, () => c.A(0x00753030, tm));
        c.A(0x0056c100, msg, tm, man, ...rest);
        const g = () => c.A(0x004027f0, tm);
        if (g() !== 0 && m.u32(u32(g() + 0x30)) !== 0) {
          h('a42d');
          c.A(0x006501d0, news, msg, m.u32(u32(g() + 0x30)), NONE);
        }
        if (own === 0 && (mask & 1) !== 0) { h('a455'); r.ebp = t; if (c.a(0x00620130, t) !== 0) return; }
        r.ebp = t;
        for (const [bit, a] of [[2, 0x006223e0], [4, 0x00625020], [0x40, 0x00622730], [8, 0x006224c0], [0x10, 0x006225b0]]) {
          if ((mask & bit) !== 0 && c.a(a, t, tm, p) !== 0) return;
        }
        if ((mask & 0x20) !== 0) c.A(0x00622640, t, tm, p);
      };
      speak();
      c.A(0x00627900, msg);
    } finally { done(); }
  });
  // 0056c2a0 (thiscall on that message; a file; ret 4): written out
  def(0x0056c2a0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    const d = o => m.u32(u32(t + o));
    const short = (a, o) => { if (m.u8(u32(s + 8)) !== 0) no(0x0056c2c0); c.A(a, CLUBS, d(o), s); };
    const obj = o => c.A(0x0072c4d0, CLUBS, d(o), s, 0);
    const B = o => c.A(0x00974400, s, m.u8(u32(t + o))), W = o => c.A(0x00974410, s, m.u16(u32(t + o)));
    short(0x0040e1a0, 0x24);
    obj(0x28); obj(0x2c); obj(0x30);
    short(0x00414530, 0x38);
    W(0x34); c.A(0x00974440, s, d(0x3c)); B(0x20);
    c.A(0x00418480, u32(t + 0x48), s);
    short(0x00414530, 0xfc);
    B(0xf8); W(0x104);
    c.A(0x00418480, u32(t + 0x108), s);
    return 1;
  });

  // ---- someone who gives up comes back as another ------------------------------------------

  // 0065e870 (thiscall): two dates' tables put back
  def(0x0065e870, 0, 'none', (R, t) => { R.m.w32(u32(t + 0x10), DATE_VT); R.m.w32(u32(t + 8), DATE_VT); });
  // 0066b9d0 (thiscall; a place of an entry; ret 4): the entry given back
  def(0x0066b9d0, 1, 'none', (R, t, at) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const x = m.u32(u32(at));
    if (x === 0) return;                                                    // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at) }));
    c.A(0x0065e870, x);
    c.A(DELETE, null, x);
    m.w32(u32(at), 0);
  });
  // 0065e8c0 (thiscall; a person or 0, another or 0, four words; ret 0x18):
  // the news of it
  def(0x0065e8c0, 6, 'none', (R, t, a, b, ...more) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a6a0a6);
    save(R, u32(E - 0x40), 'esi', 'edi');
    const r = regs(R), c = caller(R, u32(E - 0x48), r);
    if ((m.u8(0x00d51cbc) & 1) === 0) {
      h('e8e3');
      m.w32(0x00d51cbc, m.u32(0x00d51cbc) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(0x00d51cb8, c.A(PART, null, m.u8(0x00d0d30e)));
      m.w32(u32(E - 4), NONE);
    }
    if (u32(a) !== 0 && u32(b) !== 0) {
      // the news of it (game-day-s08.js 00577890), to his club's and his own
      h('e91f');
      r.edi = u32(a); r.esi = u32(b);
      const M = u32(E - 0x40), news = () => m.u32(0x00d51cb8);
      c.A(0x0074b770, M);
      m.w32(M, 0x00add534); m.w32(u32(M + 4), 0x00add524);
      m.w32(u32(E - 0x20), 0); m.w8(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 1);
      c.A(0x00577890, M, a, b, ...more, 0);
      c.A(0x0064fd50, news(), M, b, 0);
      c.A(0x0064ffd0, news(), M, a, 9, 0);
    }
    done();
  });
  // 0065ecc0 (cdecl; two places of such entries): qsort's order, by the day
  // they are due
  def(0x0065ecc0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    if (a === 0) return b !== 0 ? NONE : 0;                                 // untested
    if (b === 0) return 1;                                                  // untested
    save(R, E, 'esi', 'edi');
    const y = u32(m.u32(b) + 0x14), x = u32(m.u32(a) + 0x14);
    const c = caller(R, u32(E - 8), regs(R, { esi: y, edi: x }));
    return c.a(0x00461390, x, y) !== 0 ? NONE : c.a(0x00420d80, x, y) !== 0 ? 1 : 0;
  });
  // 0065ede0 (thiscall): an entry of one who has given up, empty
  def(0x0065ede0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x14), DATE_VT); m.w16(u32(t + 0x1a), 0x76c); m.w16(u32(t + 0x18), 0);
    for (const o of [0, 4, 8, 0xc, 0x20]) m.w32(u32(t + o), NONE);
    m.w8(u32(t + 0x10), 0); m.w16(u32(t + 0x1c), 0);
    return t;
  });
  // 00660140 (thiscall; a person, his entry; ret 8): the day he comes back
  def(0x00660140, 2, 'none', (R, t, p, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    p = u32(p); x = u32(x);
    const done = seh(R, E, 0x00a6a250);
    try {
      save(R, u32(E - 0x14), 'esi');
      if (p === 0) return;                                                  // untested
      save(R, u32(E - 0x18), 'edi');
      if (x === 0) return;                                                  // untested
      const c = caller(R, S, regs(R, { esi: p, edi: x }));
      if (c.X(p, 0x60) !== 0 && m.u8(u32(c.X(p, 0x60) + 0xbf)) !== 0) {
        // a day of his country's calendar, and a hundred more
        h('018e');
        const d = c.A(0x007a73c0, c.under([u32(S + 8)], () => c.X(p, 0x60)), u32(S + 8));
        m.w32(u32(E - 4), 0);
        const v = c.A(0x009761a0, d, 0x64);
        m.w16(u32(x + 0x1a), m.u16(u32(v + 6))); m.w16(u32(x + 0x18), m.u16(u32(v + 4)));
        return;
      }
      let day = m.u16(DATE + 4), year = m.u16(DATE + 6);
      if (i8(c.X(p, 0x28, 0)) >= 0x1e) {
        h('020a');
        m.w32(u32(S + 8), DATE_VT); m.w16(u32(S + 0xe), 0x76c); m.w16(u32(S + 0xc), 0);
        const from = c.r.esi = m.u32(DATE + 4);
        m.w32(u32(E - 4), 1);
        day = c.A(RAND, RNG, 0x41) + from + 1;
        m.w16(u32(S + 0xc), day);
        if (i16(day) > 0x16d) { h('0249'); day = c.A(RAND, RNG, 0x23); year++; }   // untested
      }
      m.w16(u32(x + 0x1a), year); m.w16(u32(x + 0x18), day);
    } finally { done(); }
  });

  // 0079b4d0 (thiscall; a person; ret 4), 0079b500 (thiscall on it; a nation
  // or 0, a club or 0, what it starts from and how it grows with his age,
  // each with its two ends; ret 0x38): how one of the staff would do there
  def(0x0079b4d0, 1, 'u32', (R, t, p) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 4), p); m.w32(t, 0x00c1d660);
    m.w32(u32(t + 0xc), 0); m.w32(u32(t + 8), 0);
    for (const o of [0x10, 0x11, 0x12]) m.w8(u32(t + o), 0);
    return t;
  });
  def(0x0079b500, 14, 'u8', (R, t, nation, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); nation = u32(nation); club = u32(club);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'ebp', 'edi');
    const p = m.u32(u32(t + 4));
    if (p === 0) no(0x0079b50f);
    if (nation === 0 && club === 0) no(0x0079b538);
    save(R, u32(E - 0x10), 'ebx');
    const r = regs(R, { esi: t, ebp: club, edi: nation });
    const c = caller(R, S, r);
    const d = o => m.u32(u32(S + o)), w = (o, v) => m.w32(u32(S + o), v), b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
    const age = i8(c.X(p, 0x28, 0));
    r.ebx = lo(r.ebx, age);
    m.w32(u32(t + 0xc), nation); m.w32(u32(t + 8), club);
    if (nation !== 0 && club !== 0) no(0x0079b569);
    const job = r.esi = c.A(0x00722010, m.u32(u32(t + 4)));
    if (job === 0) no(0x0079b592);
    let A = lo16(club, b(0x20)), B = lo16(nation, b(0x24));
    const first = b(0x28);
    w(0x20, age);
    m.w16(u32(S + 0x18), first);
    r.ebp = A; r.edi = B;
    const part = (f, ra, low, high) => {
      const v = ftolAt(R, S, ra, f32(m, u32(S + f)) * age), l = b(low), g = b(high);
      return v < l ? l : v > g ? g : v;
    };
    A = r.ebp = u32(A + part(0x2c, 0x0079b5d9, 0x38, 0x3c));
    B = r.edi = u32(B + part(0x30, 0x0079b5fa, 0x40, 0x44));
    w(0x3c, B);
    w(0x38, part(0x34, 0x0079b61d, 0x48, 0x4c));
    const x5c = i8(c.X(job, 0x5c) - 0xa);
    r.ebx = lo(r.ebx, x5c);
    wb(0x20, c.X(job, 0x60) - 0xa);
    wb(0x28, c.X(vb(m, job, 4), 0x164) - 0xa);
    wb(0x24, c.X(vb(m, job, 4), 0x168) - 0xa);
    const now = c.X(job, 0x10) & 0xffff;
    const n = o => i8(b(o));
    const G = r.ebx = u32(d(0x3c) + n(0x20) + x5c);
    const rest = r.edi = u32(now - 0x1388);
    // (its upper half, left in the dead slot, is not worked out: the test leaves it out)
    const Z = u32(d(0x18) + n(0x24) + n(0x28) + d(0x38));
    w(0x18, Z);
    const top = i16(c.X(job, 0xc) - 0x1388);
    w(0x20, top);
    const lead = r.esi = ftolAt(R, S, 0x0079b6ef, top * f32(m, 0x00bfd310)) & 0xffff;
    w(0x20, i16(rest));
    A = r.ebp = u32(A + ftolAt(R, S, 0x0079b70a, i16(rest) * f32(m, 0x00bfd314)) - lead);
    const luck = () => i8(c.A(RAND, RNG, 0x1e) - 0xf);
    const g = r.ebx = u32(G + luck());
    A = r.ebp = u32(A + luck());
    const z = u32(d(0x18) + luck());
    const put = (o, v) => { const k = i16(v); m.w8(u32(t + o), k < 1 ? 1 : k > 0xc8 ? 0xc8 : k); };
    put(0x10, g); put(0x11, A); put(0x12, z);
    return 1;
  });
  // 0079b8e0 (thiscall on a manager's wishes; one; ret 4): put in the list
  def(0x0079b8e0, 1, 'none', (R, t, x) => {
    if (u32(x) === 0) no(0x0079b8f5);
    vat(R, R.sp, u32(t + 8), 4, x);
  });
  // 00796da0 (thiscall on one of the staff, new; his birthday, two names;
  // ret 0xc)
  def(0x00796da0, 3, 'u32', (R, t, born, n1, n2) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a77a6e);
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    m.w32(u32(t + 4), born); m.w32(u32(t + 0xc), 0x00ab53ac);
    m.w32(u32(E - 0x10), t);
    m.w8(u32(t + 0x10), 0);
    const a = u32(t + 0x1c), b = u32(t + 0x28);
    const c = caller(R, u32(E - 0x1c), regs(R, { esi: t, edi: a }));
    m.w32(u32(E - 4), 0);
    m.w32(t, 0x00c0b4ac); m.w32(u32(t + 0xc), 0x00c0b498);
    c.A(0x0097ac30, a);
    c.r.ebx = b;
    m.w8(u32(E - 4), 1);
    c.A(0x0097ac30, b);
    m.w8(u32(E - 4), 2);
    c.A(0x0097ab00, a, n1);
    c.A(0x0097ab00, b, n2);
    done();
    return t;
  });
  // 00790ad0 (thiscall on a side of a person): the byte +0x19 of who he is
  def(0x00790ad0, 0, 'u8', (R, t) => {
    const m = R.m, x = u32(t - m.u32(u32(t - 4)));
    return m.u8(u32(m.u32(u32(x - 8)) + 0x19));
  });
  // 00982870 (thiscall): a source of numbers of its own, started by two of
  // the library's
  def(0x00982870, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    m.w32(t, 0x00c46604); m.w32(u32(t + 0x9c4), 0); m.w32(u32(t + 0x9c8), 0x00add728);
    m.w32(u32(t + 0x9d0), 0); m.w32(u32(t + 0x9cc), 0);
    if (m.u8(0x00d44420) !== 0) no(0x009828a1);
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t, edi: m.u32(0x00ab5154) }));
    const n = m.u32(0x00d44428), a = R.env.rnd() % n, b = R.env.rnd() % n;
    c.A(0x00982810, t, b, a);
    return t;
  });

  // 006757f0 (thiscall on the staff's plans; a person, make one or not; ret
  // 8): his entry or 0
  def(0x006757f0, 2, 'u32', (R, t, p, make) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: p, edi: t });
    const c = caller(R, u32(E - 0xc), r);
    if (p === 0 || c.a(0x00722640, null, c.X(p, 0x9c)) === 0 || c.A(0x00722010, p) === 0) { h('5823'); return 0; }   // untested
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    c.esp = u32(E - 0x14);
    const n = m.i16(u32(t + 0x14)), list = u32(t + 0xc);
    r.ebx = lo(r.ebx, 0); r.ebp = lo16(r.ebp, n);
    for (let i = 0; i < n; i++) {
      r.edi = list; r.esi = i;
      const e = c.X(list, 0x24, i);
      if (e !== 0 && m.u32(u32(e + 4)) === p) { h('588d'); return e; }      // untested
    }
    r.edi = t; r.esi = Math.max(n, 0);
    if ((make & 0xff) === 0) return 0;
    return c.A(0x00675400, t, c.A(0x00722010, p));
  });
  // 00675400 (thiscall on them; one of the staff; ret 4): an entry made for
  // him: what he thinks of his nation and of the club he liked
  def(0x00675400, 1, 'u32', (R, t, job) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa04);
    t = u32(t); job = u32(job);
    const done = seh(R, E, 0x00a6afd3);
    try {
      save(R, u32(E - 0x9f4), 'ebx', 'ebp', 'esi', 'edi');
      const w = (o, v) => m.w32(u32(S + o), v);
      w(0x20, t);
      if (job === 0) no(0x00675430);
      const r = regs(R, { esi: job, ebp: 0 });
      const c = caller(R, S, r);
      const P = () => vb(m, job, 4);
      const old = c.A(0x006757f0, t, P(), 0);
      if (old !== 0) return old;                                            // untested
      c.X(P(), 0x28, 0);
      const rng = u32(S + 0x24), state = u32(E - 4);
      c.A(0x00982870, rng);
      m.w32(state, 0);
      const k = r.edi = u32(i8(c.X(P(), 0x164))), age = i8(c.X(P(), 0x28, 0));
      w(0x18, u32(S - 0xc));
      c.A(0x00982980, rng, 0x00add728, age, k);
      const nation = r.ebx = c.X(P(), 0x60);
      const liked = nation !== 0 ? m.u32(u32(nation + 0x8c)) : 0;
      w(0x14, liked);
      // the country and the part of the world of the club he is at
      const at = c.X(P(), 0x98), there = at !== 0 ? m.u32(u32(at + 0x9c)) : 0;
      if (at !== 0) h('54fe');
      const world = there !== 0 ? m.u32(u32(there + 0x8c)) : 0;
      w(0x10, there); w(0x18, world);
      const e = r.edi = c.A(NEW, null, 0x24);
      if (e === 0) no(0x00675756);
      m.w32(e, 0x00bfd5c4); m.w32(u32(e + 0xc), 0); m.w16(u32(e + 0x10), 0); m.w16(u32(e + 0x14), 0);
      m.w32(u32(e + 8), 0x00bfd504); m.w32(u32(e + 0x1c), DATE_VT); m.w16(u32(e + 0x22), 0x76c); m.w16(u32(e + 0x20), 0);
      m.w32(u32(e + 4), 0); m.w32(u32(e + 0x18), 0);
      const y = c.A(0x007220b0, P());
      if (y === 0) no(0x0067557a);
      m.w32(u32(e + 4), vb(m, y, 4));
      const wish = (n, a, cl, one, two) => {
        const q = c.A(NEW, null, 0x14);
        w(0x1c, q);
        m.w8(state, n);
        const o = r[n === 4 ? 'esi' : 'ebp'] = q !== 0 ? c.A(0x0079b4d0, q, P()) : 0;
        m.w8(state, 0);
        if (o === 0) no(0x00675756);
        c.A(0x0079b500, o, a, cl, ...one, ...two, 0, 0x32, 0, 0x32, 0, 0x32);
        c.A(0x0079b8e0, e, o);
        r.ebp = 0;
      };
      if (nation !== 0) wish(1, nation, 0, [0x64, 0x64, 0x50], [0x3f333333, 0x3f333333, 0x3f000000]);
      if (liked !== 0) wish(2, 0, liked, [0x4b, 0x4b, 0x32], [0x3ecccccd, 0x3ecccccd, 0x3e99999a]);
      if (there !== 0 && there !== nation) { h('568b'); wish(3, there, 0, [0x4b, 0x4b, 0x32], [0x3ecccccd, 0x3ecccccd, 0x3e99999a]); }
      r.ebx = world;
      if (world !== 0 && world !== liked) { h('5718'); wish(4, 0, world, [0x4b, 0x4b, 0x32], [0x3ecccccd, 0x3ecccccd, 0x3e99999a]); }
      c.X(u32(t + 0xc), 4, e);
      m.w32(state, NONE);
      c.A(0x009827a0, rng);
      return e;
    } finally { done(); }
  });
  // 00676bc0, 00676be0, 006748d0, 006745d0, 00673fc0 (thiscall): such an
  // entry given back, table by table
  const layer = (addr, handler, vt, next, own) => def(addr, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    save(R, u32(E - 0x10), 'ebp', 'esi');
    m.w32(u32(E - 0x10), t);
    m.w32(t, vt);
    const r = regs(R, { ebp: 0, esi: t }), c = caller(R, u32(E - 0x18), r);
    m.w32(u32(E - 4), 0);
    if (m.u32(u32(t + 4)) !== 0) own(R, c, t, E);
    m.w16(u32(t + 8), 0);
    if (next !== 0) {
      m.w16(u32(t + 0xc), 0);
      m.w32(u32(E - 4), NONE);
      c.A(next, t);
    } else { m.w32(t, 0x00bfd080); m.w16(u32(t + 8), 0); }
    done();
  });
  layer(0x006748d0, 0x00a6ade8, 0x00bfd504, 0x006745d0, (R, c, t, E) => {
    const m = R.m, r = c.r;
    save(R, u32(E - 0x18), 'edi');
    c.esp = u32(E - 0x1c);
    r.edi = 0;
    if (m.i16(u32(t + 8)) > 0) {
      save(R, u32(E - 0x1c), 'ebx');
      c.esp = u32(E - 0x20);
      for (let i = 0; ;) {
        r.ebx = u32(4 * i);
        c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
        m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
        r.edi = ++i;
        if (i >= m.i16(u32(t + 8))) break;
      }
    }
    c.esp = u32(E - 0x18);
    const p = m.u32(u32(t + 4));
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 4), 0); }
  });
  layer(0x006745d0, 0x00a6ad68, 0x00bfd444, 0x00673fc0, () => no(0x00674601));
  layer(0x00673fc0, 0x00a6ace8, 0x00bfd32c, 0, () => no(0x00673ff1));
  def(0x00676be0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6b098);
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 0x10), t);
    m.w32(u32(E - 4), 0);
    m.w32(u32(t + 0x1c), DATE_VT);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x006748d0, u32(t + 8));
    m.w32(t, 0x00ab534c);
    done();
  });
  def(0x00676bc0, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x00676be0, t);
    if ((flag & 1) !== 0) c.A(DELETE, null, t);
    return t;
  });

  // 0066edd0 (thiscall on them; a person; ret 4): one of another list
  def(0x0066edd0, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    const c = caller(R, u32(E - 4), regs(R, { edi: t }));
    if (u32(p) === 0 || c.a(0x00722640, null, c.X(p, 0x9c)) === 0) no(0x0066edf0);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi');
    if (m.i16(u32(t + 0x24)) > 0) no(0x0066ee08);
    return 0;
  });
  // 0066efe0 (thiscall on them; a club's staff, one of the staff; ret 8):
  // what they had for him dropped
  def(0x0066efe0, 2, 'none', (R, t, e, job) => {
    const m = R.m, E = R.sp;
    e = u32(e); job = u32(job);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx');
    if (e === 0 || job === 0) return;                                       // untested
    const r = regs(R, { ebx: e });
    const c = caller(R, u32(E - 0xc), r);
    save(R, u32(E - 8), 'esi');
    const at = u32(E + 4), list = u32(e + 0x70);
    m.w8(at, m.u8(u32(e + 0x78)) - 1);
    if (m.i8(at) >= 0) {
      save(R, u32(E - 0xc), 'ebp', 'edi');
      c.esp = u32(E - 0x14);
      r.esi = list;
      do {
        const i = r.ebp = m.u32(at), o = c.X(list, 0x24, i);
        if (o !== 0 && m.u8(u32(o + 5)) === 3) {
          const q = m.u32(u32(o + 0x44));
          if (q === 0) { h('f02d'); c.X(list, 0x10, i, 1, 1); } else {
            const x = r.edi = vb(m, q, 4);
            m.w32(u32(E - 4), c.X(vb(m, job, 4), 8));
            if (c.X(x, 8) === m.u32(u32(E - 4))) { h('f06b'); c.X(list, 0x10, i, 1, 1); }   // untested
          }
        }
        m.w8(at, m.u8(at) - 1);
      } while (m.i8(at) >= 0);
      r.edi = (R.regs || {}).edi; r.ebp = (R.regs || {}).ebp;
      c.esp = u32(E - 0xc);
    }
    if (c.X(vb(m, e, 4), 0x90) !== 0) {
      h('f097');
      const part = r.esi = c.A(PART, null, m.u8(0x00d0d30a));
      if (c.A(0x005e0440, part, e, 0xc, NONE, NONE, NONE, 0) !== 0 || c.A(0x005e0410, part, e, 0xc, NONE, NONE, NONE, 0) !== 0) no(0x0066f0d5);
    }
  });
  // 00675a10 (thiscall on them; one of the staff; ret 4): he is gone
  def(0x00675a10, 1, 'none', (R, t, job) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); job = u32(job);
    save(R, u32(E - 0xc), 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: job });
    const c = caller(R, u32(E - 0x14), r);
    if (c.a(0x00722640, null, c.X(vb(m, job, 4), 0x9c)) === 0) return;      // untested
    save(R, u32(E - 0x14), 'ebx', 'edi');
    c.esp = S;
    const mine = c.A(0x006757f0, t, vb(m, job, 4), 1);
    m.w32(u32(S + 0x10), mine);
    if (mine !== 0) {
      const list = r.edi = u32(t + 0xc), at = m.u32(u32(t + 0x10));
      m.w32(u32(S + 0x14), 0x00bfd244); m.w32(u32(S + 0x18), u32(S + 0x10));
      if (at !== 0) {
        h('5a78');
        const n = r.ebx = u32(m.i16(u32(list + 8)) - 1);
        for (let i = r.esi = 0; i <= i32(n); r.esi = ++i) {
          if (c.a(m.u32(m.u32(u32(S + 0x14))), u32(S + 0x14), u32(m.u32(u32(list + 4)) + 4 * i)) === 0) continue;
          h('5aa0');
          if (i16(i) >= 0) c.X(list, 0x10, i, 1, 1);
          break;
        }
      }
    }
    const p = r.esi = vb(m, job, 4);
    const other = c.A(0x0066edd0, t, p);
    m.w32(u32(S + 0x10), other);
    if (other !== 0) no(0x00675acf);
    const part = r.ebx = c.A(PART, null, m.u8(0x00d0d30d));
    for (let i = r.esi = 0; i16(i) < m.i16(u32(part + 0x10)); r.esi = ++i) {
      r.edi = u32(part + 8);
      c.A(0x0066efe0, t, c.under([undefined, job], () => c.X(u32(part + 8), 0x24, i)), job);
    }
  });

  // 0071b630 (thiscall on a list of the staff; one; ret 4): taken out of it
  def(0x0071b630, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const n = m.i16(u32(t + 0x14)), list = u32(t + 0xc);
    const r = regs(R, { ebp: u32(p), edi: list });
    r.ebx = lo16(r.ebx, n);
    const c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n; i++) {
      r.esi = i;
      if (m.u32(c.X(list, 0x24, i)) === u32(p)) { h('b661'); c.X(list, 0x10, i, 1, 1); return 1; }   // untested
    }
    return 0;
  });
  // 006b77a0 (thiscall on the youth's part; a club's, one of the staff; ret 8)
  def(0x006b77a0, 2, 'u8', (R, t, e, a) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: u32(e) }));
    const l = c.A(0x006b7270, t, e);
    if (l === 0) no(0x006b77b2);
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    c.r.ebx = a;
    if (c.a(0x0071b630, l, a === 0 ? 0 : vb(m, a, 4)) !== 0) no(0x006b77e4);
    return 0;
  });
  // 006b7cd0 (thiscall on it; a person; ret 4): out of every list there
  def(0x006b7cd0, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), t);
    if (u32(p) === 0) return;                                               // untested
    save(R, u32(E - 4), 'ebp');
    const r = regs(R);
    const c = caller(R, u32(E - 8), r);
    const a = r.ebp = c.A(0x007220b0, p);
    if (a === 0) return;                                                    // untested
    save(R, u32(E - 8), 'ebx', 'esi');
    c.esp = u32(E - 0x10);
    const part = c.A(PART, null, m.u8(0x00d0d30d)), n = m.i16(u32(part + 0x10)), list = u32(part + 8);
    r.ebx = lo16(r.ebx, n);
    if (n > 0) { save(R, u32(E - 0x10), 'edi'); c.esp = u32(E - 0x14); r.edi = list; }
    for (let i = 0; i < n; i++) {
      r.esi = i;
      const e = c.X(list, 0x24, i);
      if (e !== 0) c.A(0x006b77a0, m.u32(u32(E - 4)), e, a);
    }
  });
  // 006cceb0 (thiscall on a list), 006d2bb0 (thiscall on one of the staff):
  // his list emptied
  def(0x006cceb0, 0, 'none', (R, t) => {
    const m = R.m;
    save(R, R.sp, 'edi');
    if (m.u32(u32(t + 4)) !== 0) no(0x006cceba);
    m.w8(u32(t), 0);
    for (const o of [4, 8, 0xc]) m.w32(u32(t + o), 0);
  });
  def(0x006d2bb0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    caller(R, u32(E - 0xc), regs(R, { esi: t })).A(PART, null, m.u8(0x00d0d312));
    m.w32(u32(t + 0x60), m.u32(u32(t + 0x58)));
    if (m.u32(u32(t + 0x60)) !== 0) no(0x006d2bd7);
    C(R, E, R.regs, 0x006cceb0, u32(t + 0x54));
  });
  // 0075fb70 (thiscall on one of the staff): his offers and his places
  def(0x0075fb70, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, S, regs(R, { esi: t }));
    m.w8(u32(S + 0x10), m.u8(u32(t + 0x50)) - 1);
    while (m.i8(u32(S + 0x10)) >= 0) {
      h('fb84');
      const e = c.X(u32(t + 0x48), 0x24, m.u32(u32(S + 0x10)));
      const q = e !== 0 ? m.u32(u32(e + 8)) : 0;
      if (q !== 0) {
        h('fb9d');
        c.r.edi = q; c.r.ebx = m.u32(q); c.r.ebp = vb(m, t, 4);
        c.X(q, 0x30, vb(m, t, 4), c.under([0, 1, 1], () => c.X(e, 0x18)), 0, 1, 1);
      }
      m.w8(u32(S + 0x10), m.u8(u32(S + 0x10)) - 1);
    }
    c.X(u32(t + 0x48), 0x18, 1, 1);
    if (c.X(vb(m, t, 4), 0x84) !== 0) {
      // the one he works for: his place there given up
      h('fbe8');
      const q = c.r.edi = m.u32(u32(c.X(vb(m, t, 4), 0x84) + 0x1c)), who = c.r.ebx = vb(m, t, 4);
      c.r.ebp = m.u32(q);
      const own = c.under([1, 1], () => c.X(who, 0x84)), v = c.under([own, 1, 1], () => c.X(who, 0x88));
      c.X(q, 0x30, c.under([v, own, 1, 1], () => c.A(0x007ce5c0, who)), v, own, 1, 1);
    }
    const n = i8(c.X(vb(m, t, 4), 0xc0) - 1);
    m.w8(u32(S + 0x10), n);
    if (n > -1) no(0x0075fc63);
  });
  // 005ed580 (thiscall on the diaries; a person; ret 4)
  def(0x005ed580, 1, 'none', (R, t, p) => {
    const m = R.m;
    save(R, R.sp, 'ebx', 'ebp');
    if (u32(p) === 0) no(0x005ed58c);
    save(R, u32(R.sp - 8), 'esi');
    if (m.i32(u32(t + 0x14)) > 0) no(0x005ed5ab);
  });
  // 00785590: the list of who is wanted; 00785930 (thiscall on it; a person;
  // ret 4): taken out of it, and it made as long as it needs to be
  def(0x00785590, 0, 'u32', R => R.m.u32(0x00d54fb4));
  def(0x00785930, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'ebx', 'esi');
    if (p === 0) return;                                                    // untested
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { ebx: p, esi: t });
    const c = caller(R, u32(E - 0xc), r);
    let i = m.i32(u32(t + 8)) - 1;
    r.edi = u32(i);
    if (i >= 0) {
      save(R, u32(E - 0xc), 'ebp');
      c.esp = u32(E - 0x10);
      for (; i >= 0; r.edi = u32(--i)) {
        const e = c.X(t, 0x24, i), x = e !== 0 ? m.u32(e) : 0;
        if (x === 0) continue;                                              // untested
        r.ebp = c.X(x, 8);
        if (c.X(p, 8) === r.ebp) { h('596a'); c.X(t, 0x10, i, 1, 1); }      // untested
      }
      r.ebp = (R.regs || {}).ebp;
      c.esp = u32(E - 0xc);
    }
    r.edi = (R.regs || {}).edi;
    c.esp = u32(E - 8);
    const n = m.u32(u32(t + 8));
    if (n === 0) { h('5982'); c.X(t, 0x18, 1, 1); return; }                 // untested
    m.w32(u32(t + 0xc), n);
    m.w32(u32(t + 4), c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(4 * n)));
  });
  // 00685840 (thiscall; one of the staff; ret 4), 00691ed0 the same for one
  // there is
  def(0x00685840, 1, 'none', (R, t, job) => {
    const E = R.sp;
    job = u32(job);
    const done = seh(R, E, 0x00a6b2e0);
    save(R, u32(E - 0x28), 'ebp', 'esi');
    const m = R.m, r = regs(R, { ebp: u32(t), esi: job }), c = caller(R, u32(E - 0x30), r);
    if (c.x(vb(m, job, 4), 0x20) !== 0) {
      // a list of what is said of him, empty
      h('5879');
      saveReg(R, u32(E - 0x34), 'ebx');
      r.ebx = 0;
      c.esp = u32(E - 0x34);
      const L = u32(E - 0x1c);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00af5db4); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x0067b6f0, t, job, L, 1);
      m.w32(u32(E + 4), 0);
      if (m.i16(u32(L + 8)) > 0) {
        h('58b4');
        saveReg(R, u32(E - 0x38), 'edi');
        c.esp = u32(E - 0x38);
        for (let i = 0; i16(i) < m.i16(u32(L + 8)); m.w32(u32(E + 4), ++i)) {
          const x = r.edi = c.X(L, 0x24, m.u32(u32(E + 4)));
          if (x !== 0 && c.A(0x0067b570, t, x, vb(m, job, 4), 0) === 0) no(0x006858e3);
        }
        r.edi = (R.regs || {}).edi;
        c.esp = u32(E - 0x34);
      }
      if (m.u32(u32(L + 4)) !== 0) { h('596c'); c.A(DELETE, null, m.u32(u32(L + 4))); m.w32(u32(L + 4), 0); }
      m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, 0x00ab5f78);
    }
    done();
  });
  def(0x00691ed0, 1, 'none', (R, t, job) => { if (u32(job) === 0) no(0x00691ed8); C(R, R.sp, R.regs, 0x00685840, t, job); });
  // 006556e0, 00654370, 00654100 (thiscall; a person; ret 4): his scouts'
  // reports and his notes given up
  def(0x006556e0, 1, 'none', (R, t, p) => { if (u32(p) === 0) no(0x006556e8); C(R, R.sp, R.regs, 0x00654370, t, p); });
  def(0x00654370, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'esi', 'edi');
    if (p === 0) no(0x0065437c);
    const r = regs(R, { esi: p, edi: t });
    const c = caller(R, u32(E - 8), r);
    if (c.A(0x00722030, p) === 0) return;                                   // untested
    c.A(0x00654100, m.u32(u32(t + 8)), u32(c.A(0x00722030, p) + 0x98));
    if (c.A(0x00722010, p) === 0) return;                                   // untested
    const job = r.edi = c.A(0x00722010, p), x = r.esi = m.u32(u32(job + 0x2c));
    if (x === 0) return;
    h('43cc');
    c.A(0x004c4890, x);
    c.A(DELETE, null, x);
    m.w32(u32(job + 0x2c), 0);
  });
  def(0x00654100, 1, 'none', (R, t, at) => {
    const m = R.m, E = R.sp, S = u32(E - 0x468);
    const done = seh(R, E, 0x00a699e1);
    save(R, u32(E - 0x458), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, S, regs(R, { esi: u32(t) }));
    c.A(0x00401110, u32(S + 0x20));
    c.r.ebx = NONE;
    m.w32(u32(E - 4), 0);
    m.w32(u32(S + 0x10), 0x00becc2c); m.w32(u32(S + 0x14), NONE); m.w32(u32(S + 0x18), NONE);
    c.r.edi = u32(at);
    m.w8(u32(E - 4), 1);
    const id = m.u32(u32(at)), F = u32(S + 0x20);
    if (id !== NONE) {
      // his page in the scouts' file: found (vf +8) and marked free (vf +4)
      h('4184');
      const T = u32(t), n = u32(id * 8), wd = (o, v) => m.w32(u32(S + o), v);
      c.r.ebp = 0x00ab534c;
      wd(0x1c, u32(S - 0x1c));
      wd(-0x1c, 0x00ab60ac); wd(-0x18, m.u32(u32(T + 0x88))); wd(-0x14, m.u32(u32(T + 0x8c))); m.w16(u32(S - 0x10), m.u16(u32(T + 0x90)));
      wd(-4, 0); wd(-8, 1); wd(-0xc, 5); wd(-0x20, u32(T + 0xc)); wd(-0x24, T);
      const sp = R.sp;
      R.sp = u32(S - 0x28);
      let v;
      try { v = c.r.eax = u32(withRegs(R, c.r, () => R.call(0x009750a0, F, T, u32(T + 0xc), u32(S - 0x1c), 5, 1, 0))); } finally { R.sp = sp; }
      if ((v & 0xff) !== 0) {
        h('41cd');
        c.X(u32(T + 0x98), 4, n);
        if (c.a(0x00975440, F, n) !== 0 && c.x(u32(S + 0x10), 8, F) !== 0) {
          h('420d');
          c.r.edi = id;
          wd(0x18, NONE);
          if (c.a(0x00975440, F, n) !== 0 && c.x(u32(S + 0x10), 4, F) !== 0) { h('4240'); c.A(0x00975390, F); }
        }
      }
      wd(0x10, 0x00ab534c);
      m.w32(u32(E - 4), NONE);
      c.A(0x00401170, F);
      return done();
    }
    m.w32(u32(S + 0x10), 0x00ab534c); m.w32(u32(S + 0x20), 0x00ab5384);
    m.w32(u32(E - 4), 2);
    c.A(0x00975390, u32(S + 0x20));
    done();
  });

  // 0072e590 (thiscall on the store of all; one of the staff, his number;
  // ret 8): he takes the place of the one who had it
  def(0x0072e590, 2, 'none', (R, t, x, id) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t); x = u32(x); id = u32(id);
    save(R, u32(E - 0x18), 'ebp', 'esi');
    if (x === 0) return;                                                    // untested
    save(R, u32(E - 0x20), 'edi');
    const all = () => m.u32(m.u32(u32(t + 0x34)));
    if (i32(id) < 0 || i32(id) >= m.i32(u32(all() + 8))) return;            // untested
    const r = regs(R, { ebp: x, esi: t, edi: id });
    const c = caller(R, u32(E - 0x24), r);
    // (who already has the number of a player or a coach stays as he is)
    if (c.A(0x007220f0, x) !== 0 && c.X(c.A(0x007220f0, x), 0x80) === 0) return;       // untested
    if (c.A(0x007220b0, x) !== 0 && c.X(c.A(0x007220b0, x), 0x1c) === 0) return;       // untested
    save(R, u32(E - 0x24), 'ebx');
    c.esp = S;
    const w = (o, v) => m.w32(u32(S + o), v);
    const old = r.ebx = c.X(all(), 0x24, id);
    w(0x14, old);
    m.w32(u32(old + 4), NONE);
    c.X(u32(t + 0xf0), 4, old);
    c.A(0x00775af0, m.u32(u32(t + 0x34)), x, id, 0);
    const club = r.edi = c.X(x, 0x90);
    w(0x10, c.A(0x007220f0, x)); w(0x24, c.A(0x007220f0, old)); w(0x1c, c.A(0x007220b0, x));
    r.ebx = c.A(0x007220b0, old);
    const g = o => m.u32(u32(S + o));
    // his place in the players of a side goes to the new one
    const swap = team => {
      for (let i = 0; i < m.i16(u32(team + 0x64)); i++) {
        r.ebp = i;
        if (g(0x24) === 0 || g(0x10) === 0) continue;
        const l = r.esi = u32(team + 0x5c);
        if (c.X(l, 0x24, i) !== 0 && c.A(0x007ce5c0, vb(m, c.X(l, 0x24, i), 4)) === g(0x14)) { h('e6cd'); c.X(l, 0xc, g(0x10), i, 1); }
      }
    };
    if (club !== 0) {
      h('e686');
      swap(club);
      if (r.ebx !== 0 && c.A(0x0074f5b0, club, 1) === r.ebx) { h('e6f4'); m.w32(u32(club + 0x4c), g(0x1c)); }
      for (let i = 0; i < m.i8(u32(club + 0x74)); i++) {
        r.ebp = i;
        if (r.ebx === 0) continue;
        const l = r.esi = u32(club + 0x6c);
        if (c.X(l, 0x24, i) === r.ebx) { h('e718'); c.X(l, 0xc, g(0x1c), i, 1); }
      }
      r.ebp = x;
    }
    const at0 = c.A(0x00723c90, x), at_ = r.esi = at0 !== 0 ? m.u32(u32(at0 + 0x1c)) : 0;
    w(0x20, at_);
    if (at_ !== 0) {
      h('e741');
      const n0 = m.u8(u32(at_ + 0x60)), I = u32(S + 0x18);
      m.w8(u32(E + 8), n0); m.w8(I, 0);
      for (let k = 0; k < i8(n0); m.w8(I, ++k)) {
        if (k >= m.i8(u32(at_ + 0x60))) continue;                           // untested
        const side = r.ebp = c.X(u32(at_ + 0x58), 0x24, m.u32(I));
        if (side !== 0) {
          for (let i = 0; i < m.i16(u32(side + 0x64)); i++) {
            r.edi = i;
            if (g(0x24) === 0 || g(0x10) === 0) continue;
            const l = r.esi = u32(side + 0x5c);
            if (c.X(l, 0x24, i) !== 0 && c.A(0x007ce5c0, vb(m, c.X(l, 0x24, i), 4)) === g(0x14)) no(0x0072e7dd);
          }
          r.esi = at_;
          if (r.ebx !== 0 && c.A(0x0074f5b0, side, 1) === r.ebx) no(0x0072e808);
          for (let i = 0; i < m.i8(u32(side + 0x74)); i++) {
            r.edi = i;
            if (r.ebx === 0) continue;
            r.esi = u32(side + 0x6c);
            if (c.X(r.esi, 0x24, i) === r.ebx) no(0x0072e82c);
          }
          r.esi = at_;
        }
        r.ebp = x;
      }
    }
    const n = c.x(x, 0xc0);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 8), n); m.w8(u32(S + 0x18), 0);
    if (i8(n) > 0) no(0x0072e881);
    const nat = r.ebp = c.X(m.u32(u32(E + 4)), 0x84);
    if (nat !== 0) {
      h('e919');
      r.ebx = g(0x10);
      if (r.ebx === 0) no(0x0072e989);
      for (let i = 0; i < m.i16(u32(nat + 0x64)); i++) {
        r.edi = i;
        if (g(0x24) === 0) continue;
        const l = r.esi = u32(nat + 0x5c);
        if (c.X(l, 0x24, i) !== 0 && c.A(0x007ce5c0, vb(m, c.X(l, 0x24, i), 4)) === g(0x14)) { h('e96d'); c.X(l, 0xc, r.ebx, i, 1); }
      }
    }
  });

  // 00661680 (thiscall on the regeneration manager; a person; ret 4): one
  // of the staff who has no place any more gives up: everything of his is
  // dropped, someone new takes his number, and an entry says when he is due
  def(0x00661680, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x6c), state = u32(E - 4), B = u32(E + 4);
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a6a349);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'ebp', 'edi');
      const w = (o, v) => m.w32(u32(S + o), v);
      const r = regs(R, { ebx: t, ebp: 0, edi: p });
      const c = caller(R, u32(E - 0x68), r);
      w(0x14, t); w(0x10, 0);
      if (p === 0 || c.x(p, 0x13c) === 0) { h('16bd'); return 0; }          // untested
      save(R, u32(E - 0x68), 'esi');
      c.esp = S;
      const job = r.esi = c.A(0x00722030, p);
      if (job === 0 || c.x(p, 0x138) !== 0) { h('19d2'); return 0; }        // untested
      const club = c.X(p, 0x90);
      w(0x1c, club);
      if (club !== 0) { h('1709'); c.X(p, 0xe4, club); }                    // untested
      const kind = c.x(p, 0x9c);
      m.w8(B, kind);
      // (the table 00661b50: the even kinds up to 0x18 go on as they are)
      const k = i8(kind);
      if (k < 2 || k > 0x18 || (k & 1) !== 0) { h('173b'); m.w8(B, 2); c.X(p, 0x1e8, 2); }   // untested
      const out = u32(S + 0x3c), P = () => vb(m, job, 4), name = () => c.A(0x007ce5c0, P());
      const part = o => c.A(PART, null, m.u8(0x00d0d300 + o));
      c.A(0x0097f4b0, out, 0);
      m.w32(state, 0);
      c.A(0x0072c4d0, CLUBS, p, out, 0);
      c.A(0x00982380, t, 1, out);
      c.A(0x00691ed0, c.under([job], () => part(0x10)), job);
      const a = c.A(0x00722010, P());
      c.A(0x00675a10, c.under([a], () => c.A(0x0066ddd0, null)), a);
      let nm = name();
      c.A(0x006556e0, c.under([nm], () => c.A(0x00653fe0, null)), nm);
      r.ebp = part(0x1c);
      c.A(0x005ed580, r.ebp, name());
      nm = name();
      c.A(0x00785930, c.under([nm], () => c.A(0x00785590, null)), nm);
      r.ebp = part(0x1f);
      c.A(0x006b7cd0, r.ebp, name());
      c.A(0x0075fb70, job);
      c.A(0x006d2bb0, job);
      const old = r.ebx = m.u32(u32(c.X(c.A(0x007220b0, P()), 0x1c) + 8));
      c.under([old], () => { w(0x18, old); });
      c.X(u32(t + 0x5c), 4, old);
      const o = r.ebp = c.A(0x0071d440, null, 0x38);
      w(0x20, o);
      m.w8(state, 1);
      let fresh = 0;
      if (o !== 0) {
        if (c.X(P(), 0x34, 0) === 0) no(0x006618be);
        const n1 = r.ebx = u32(c.X(P(), 0x34, 0) + 0xc);
        if (c.X(P(), 0x30, 0) === 0) no(0x0066190a);
        const n2 = u32(c.X(P(), 0x30, 0) + 0xc);
        fresh = c.A(0x00796da0, o, c.under([n2, n1], () => c.X(P(), 8)), n2, n1);
        r.ebx = old;
      }
      r.ebp = fresh;
      m.w32(state, 4);
      m.w32(state, 0);
      m.w8(u32(fresh + 0x34), m.u8(B));
      c.A(0x0072e590, CLUBS, fresh, m.u32(u32(P() + 8)));
      const mem = c.A(NEW, null, 0x24);
      const x = r.ebp = mem !== 0 ? c.A(0x0065ede0, mem) : 0;
      if (x === 0) no(0x006619c1);
      m.w8(B, 0);
      if (c.x(p, 0x138) !== 0) { h('19fc'); m.w8(B, 2); }                   // untested
      if (c.x(p, 0x13c) !== 0) m.w8(B, m.u8(B) | 1);
      m.w32(x, m.u32(u32(P() + 8)));
      const own = m.u32(u32(S + 0x1c));
      m.w32(u32(x + 4), own !== 0 ? m.u32(u32(own + 8)) : NONE);
      const idOf = s => (c.X(P(), s) !== 0 ? m.u32(u32(c.X(P(), s) + 8)) : NONE);
      m.w32(u32(x + 8), idOf(0x60));
      const last = idOf(0x64);
      r.esi = t;
      m.w8(u32(x + 0x10), m.u8(B)); m.w32(u32(x + 0xc), last); m.w32(u32(x + 0x20), old);
      c.A(0x00660140, t, p, x);
      let v = 0;
      if (c.x(p, 0x138) !== 0) { h('1abd'); v = c.X(c.A(0x007220f0, p), 8); }   // untested
      else if (c.x(p, 0x13c) !== 0) v = c.X(c.A(0x007220b0, p), 4);
      const list = r.esi = u32(t + 0x2c);
      m.w16(u32(x + 0x1c), v);
      c.X(list, 4, x);
      const base = m.u32(u32(list + 4)), n = m.i16(u32(list + 8));
      if (base !== 0 && n >= 2) { r.esi = lo16(r.esi, n); c.A(QSORT, null, base, n, 4, 0x0065ecc0); }
      m.w32(state, NONE);
      c.A(0x0097f180, out);
      return 1;
    } finally { done(); }
  });

  // ---- the same injury again: the message of 00623ad0's block 00623c28 ----------------------

  // 0055d3e0 (thiscall on it; a person, his team or 0, another store entry,
  // two bytes; ret 0x14): the year of his birthday, his team's next match
  def(0x0055d3e0, 5, 'none', (R, t, p, tm, other, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); tm = u32(tm);
    save(R, u32(E - 8), 'esi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t }));
    m.w32(u32(t + 0x24), tm); m.w32(u32(t + 0x28), other); m.w32(u32(t + 0x20), p);
    m.w8(u32(t + 0x2c), b); m.w8(u32(t + 0x2d), a);
    const man = () => c.A(0x007220f0, m.u32(u32(t + 0x20)));
    if (p !== 0 && man() !== 0 && c.X(man(), 0x80) !== 0) {
      h('d42f');
      const d = c.under([u32(E - 8)], () => c.X(man(), 0x80));
      m.w16(u32(t + 0x34), m.u16(u32(c.A(0x0071e9d0, d, u32(E - 8)) + 4)));
    }
    m.w32(u32(t + 0x38), 0);
    if (tm !== 0) {
      const n = () => m.i8(u32(m.u32(u32(t + 0x24)) + 0x60)), side = () => c.X(u32(m.u32(u32(t + 0x24)) + 0x58), 0x24, 0);
      if (n() > 0 && side() !== 0 && c.A(0x0074f9c0, n() > 0 ? side() : 0) !== 0) {
        h('d49b');
        m.w32(u32(t + 0x38), c.A(0x0074f9c0, n() > 0 ? side() : 0));
      }
    }
    if (m.u32(u32(t + 0x38)) === 0) no(0x0055d4c7);
  });
  // 0055d300 (thiscall on it; a file; ret 4): written out
  def(0x0055d300, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    const d = o => m.u32(u32(t + o));
    if (c.a(0x0072c4d0, CLUBS, d(0x20), s, 0) === 0) return 0;              // untested
    const one = (short, long, o) => (m.u8(u32(s + 8)) === 0 ? c.a(short, CLUBS, d(o), s)
      : c.a(long, s, d(o) !== 0 ? m.u32(u32(d(o) + 8)) : NONE));            // untested
    return one(0x0040e1a0, 0x00974440, 0x24) !== 0 && one(0x00414530, 0x00974410, 0x28) !== 0
      && c.a(0x00974400, s, m.u8(u32(t + 0x2c))) !== 0 && c.a(0x00974400, s, m.u8(u32(t + 0x2d))) !== 0
      && c.a(0x00411d90, u32(t + 0x30), s) !== 0 && c.a(0x00548270, CLUBS, d(0x38), s) !== 0 ? 1 : 0;
  });

  const api = { PORTS: P, SPEC, HIT, due, due2, hurt, seeding };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayMdx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
