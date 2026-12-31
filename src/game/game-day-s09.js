// W2-S09: the competitions of a new season as they are set up, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, section 61).
//
// What is here, in the order of the file: the stages of a cup and their
// dates; the sides of a stage shuffled and its groups drawn; a round robin's
// table of fixtures and the fixtures made from it; money of another currency;
// the news of a draw; small ones.
//
// Conventions as in game-day-clb.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). A block no recorded step reaches stops with its address
// (no(...)).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm, imms, immsAt } = node ? require('./game-mem.js') : root.CMGameMem;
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

  // the branches taken (labels; read by src/test/game-day-s09.test.js)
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

  const u8 = v => v & 0xff;
  const DELETE = 0x009740b0, WORLD = 0x00d54ec8, POOL = 0x00eecc70, REALLOC = 0x00401050;
  const LIST_VT = 0x00af2bc0, NODATE = 0x00ab53bc, CITY = 0x0074f9c0, NATION = 0x0074d2f0;
  // the fields of a frame: w / b / h16 store at E - o, d / ub / sw read there
  function frame(R, E) {
    const m = R.m;
    return {
      w: (o, v) => m.w32(u32(E - o), v), b: (o, v) => m.w8(u32(E - o), v), s: (o, v) => m.w16(u32(E - o), v),
      d: o => m.u32(u32(E - o)), ub: o => m.u8(u32(E - o)), sw: o => m.i16(u32(E - o)), at: o => u32(E - o),
    };
  }
  const cent = (m, a, y, d) => { m.w16(u32(a + 6), y); m.w16(u32(a + 4), d); };
  const copy = (m, to, from, n) => { for (let i = 0; i < n; i++) m.w8(u32(to + i), m.u8(u32(from + i))); };

  // ---- small ones ---------------------------------------------------------------------------

  // two kinds of round and a kind of message, by their number
  def(0x0064bc90, 0, 'u16', R => lo16(eaxIn(R), 4));
  // the kinds of two messages (Ghidra lists neither)
  def(0x00648b50, 0, 'u32', R => lo16(eaxIn(R), 0xe));
  def(0x0064a130, 0, 'u32', R => lo16(eaxIn(R), 0x10));
  def(0x00811600, 0, 'u8', R => lo(eaxIn(R), 0x35));
  // 00818f30 (thiscall on a draw; a side's place, its pot; ret 8)
  def(0x00818f30, 2, 'none', (R, t, i, v) => { R.m.w8(u32(R.m.u32(u32(t + 0x20)) + 12 * i16(i) + 8), v); });
  // 00818f50 (thiscall on a set of stages; a place, a stage; ret 8)
  def(0x00818f50, 2, 'none', (R, t, i, p) => { caller(R, R.sp, regs(R)).X(u32(t + 0xc), 0xc, p, i, 1); });
  // 007e06b0 (thiscall on a stage; its rule; ret 4)
  def(0x007e06b0, 1, 'none', (R, t, v) => { R.m.w32(u32(t + 0x24), v); caller(R, R.sp, regs(R)).X(t, 0x5c); });
  // 007f1660 (thiscall on a rule; a name's number; ret 4)
  def(0x007f1660, 1, 'none', (R, t, id) => {
    save(R, R.sp, 'esi');
    if (u32(id) === NONE) no(0x007f167f);
    const v = caller(R, u32(R.sp - 4), regs(R, { eax: id, esi: u32(t) })).A(0x00466d50, R.m.u32(0x00d54f28), id);
    R.m.w32(u32(t + 4), v);
  });
  // 00819080 (cdecl; a group's place, how they are named): its name's number
  def(0x00819080, 2, 'u32', (R, _, i, how) => {
    if (u8(how) === 1) return i8(i) >= 0 && i8(i) <= 0x13 ? u32(0x2b + i8(i)) : NONE;
    const k = u32(i8(i));
    if (u8(how) === 2) { h('91ae'); return k < 2 ? u32(0x44 + k) : NONE; }
    if (u8(how) === 3) { h('91cb'); return k < 4 ? u32(0x66 + k) : NONE; }     // untested
    if (u8(how) === 4) { h('91f8'); return k === 0 ? 0x70 : k === 1 ? 0x73 : NONE; }   // untested
    if (u8(how) !== 0) return NONE;
    if (k > 0x13) return NONE;
    return k < 0x10 ? u32(0x4c + k) : u32(0x7a + k);
  });
  // 008b4d40 (thiscall on a competition; where to; ret 4): a text of it
  def(0x008b4d40, 1, 'u32', (R, t, out) => {
    const E = R.sp;
    R.m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi');
    R.m.w32(u32(E - 4), 0);
    caller(R, u32(E - 8), regs(R, { esi: u32(out) })).A(0x0097ac50, out, u32(t + 0xd8));
    return u32(out);
  });
  // 007a6d70 (thiscall on the stages; a kind; ret 4): the first of the kind
  def(0x007a6d70, 1, 'u32', (R, t, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    for (let i = 0; i < m.i8(u32(t + 8));) {
      const e = c.X(t, 0x24, m.u32(u32(E - 4)));
      if (m.u8(u32(e + 0x8d)) === u8(kind)) return e;
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
    }
    return 0;
  });
  // 007ff110 (thiscall on places by nation; which cup): how many it gives
  def(0x007ff110, 1, 'u8', (R, t, cup) => {
    const m = R.m, E = R.sp;
    t = u32(t); cup = u32(cup);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: cup, esi: t }), c = caller(R, u32(E - 0xc), r);
    r.ebx = lo(r.ebx, 0);
    let from = 0, n = 0, sum = 0;
    if (c.X(cup, 8) === 0x0013db92) { h('f129'); from = 4; n = 4; }
    else if (c.X(cup, 8) === 0x0013db94) { h('f14d'); from = 8; n = 2; }
    else if (c.X(cup, 8) === 0x0013db96) { h('f171'); from = 0xa; n = 3; }
    for (let i = 0; i < n; i++) sum += m.u8(u32(t + from + i));
    return lo(r.eax, sum);
  });
  // 007c1510 (thiscall; which of the marks; ret 4): a list by that mark
  def(0x007c1510, 1, 'none', (R, t, k) => {
    const m = R.m;
    m.w8(0x00d24b2c, k);
    const p = m.u32(u32(t + 0x1c)), n = m.i16(u32(t + 0x20));
    if (p === 0) return;                                                    // untested
    if (n >= 2) caller(R, R.sp, regs(R)).A(QSORT, null, p, n, 4, 0x007bd1a0);
  });

  // what qsort asks: 007bd1a0 by the mark chosen, 007e1540 clubs by their
  // number, 007e2030 rounds by their number, 007e2050 rounds by date (the
  // later first), 00818f90 sides by pot, then by reputation
  def(0x007bd1a0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, k = m.i8(0x00d24b2c), of = p => m.i8(u32(m.u32(u32(p)) + k + 6));
    return u32(of(a) - of(b));
  });
  def(0x007e1540, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const x = m.u32(u32(a)), y = m.u32(u32(b));
    const r = regs(R, { eax: u32(b), esi: y }), c = caller(R, u32(E - 8), r);
    const p = r.edi = c.X(x, 8);
    return u32(p - c.X(y, 8));
  });
  def(0x007e2030, 2, 'u32', (R, _, a, b) => {
    const m = R.m, of = p => m.i8(u32(m.u32(u32(p)) + 0x11));
    return u32(of(a) - of(b));
  });
  def(0x007e2050, 2, 'u32', (R, _, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b));
    save(R, R.sp, 'ebp', 'esi', 'edi');
    const p = [m.u16(u32(x + 6)), m.i16(u32(x + 4)), m.i8(u32(x + 8))];
    const q = [m.u16(u32(y + 6)), m.i16(u32(y + 4)), m.i8(u32(y + 8))];
    for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return q[i] > p[i] ? NONE : 1;
    return 0;                                                               // untested
  });
  def(0x00818f90, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    a = u32(a); b = u32(b);
    save(R, R.sp, 'esi');
    const d = m.i8(u32(a + 9)) - m.i8(u32(b + 9));
    if (d !== 0) return u32(d);
    return u32(m.i16(u32(m.u32(b) + 0x48)) - m.i16(u32(m.u32(a) + 0x48)));
  });

  // ---- lists given back -------------------------------------------------------------------------

  def(0x004c9d00, 1, 'u32', (R, t, how) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const p = m.u32(u32(t + 4));
    m.w32(t, LIST_VT);
    if (p !== 0) { h('9d10'); c.A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0);
    if ((how & 1) !== 0) { h('9d2d'); c.A(DELETE, null, t); }
    return t;
  });
  // destructors of lists emptied before: [address, handler, own table, base's
  // table, the register that holds 0, how wide the count is, filled: stop]
  for (const [a, hd, v1, v2, zero, wide, full] of [
    [0x007eb7c0, 0x00a7c238, 0x00c26c4c, 0x00c26a80, 'ebp', 4, 0x007eb7f1],
    [0x007eb870, 0x00a7c258, 0x00c26e0c, 0x00c26a54, 'ebx', 1, 0x007eb8a1],
    [0x0081d3d0, 0x00a7e728, 0x00c28f34, 0x00c28e54, 'ebx', 1, 0x0081d401]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, hd);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), zero, 'esi');
      m.w32(t, v1);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) no(full);
      if (wide === 4) m.w32(u32(t + 8), 0); else m.w8(u32(t + 8), 0);
      m.w32(t, v2);
      done();
    });
  }
  // each thing in such a list let go (vf 0x28 with its place), then the block;
  // `other`: the register that holds the place's offset
  // (the lists recorded had all been emptied before: the loop is untested)
  function each(R, c, t, other) {
    const m = R.m, r = c.r, S = c.esp, wide = other === 'ebx', arr = () => m.u32(u32(t + 4)), n = () => (wide ? m.i32(u32(t + 8)) : m.i8(u32(t + 8)));
    const was = { edi: r.edi, [other]: r[other] };
    save(R, S, 'edi');
    if (n() > 0) save(R, u32(S - 4), other);
    c.esp = u32(S - 8);
    for (let i = 0; i < n(); i++) {
      r.edi = i; r[other] = 4 * i;
      c.X(t, 0x28, u32(arr() + 4 * i));
      m.w32(u32(arr() + 4 * i), 0);
    }
    Object.assign(r, was);
    c.esp = S;
    if (arr() !== 0) { c.A(FREE, null, arr()); m.w32(u32(t + 4), 0); }
  }
  // the same with a base of their own to give back after
  for (const [a, hd, vt, zero, base] of [
    [0x007ec770, 0x00a7c2e8, 0x00c26e9c, 'ebp', 0x007eb7c0],
    [0x007ecef0, 0x00a7c3c8, 0x00c26f2c, 'ebp', 0x007ec770],
    [0x007ec810, 0x00a7c308, 0x00c26e3c, null, 0x007eb870]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, hd);
      m.w32(u32(E - 0x10), t);
      const r = regs(R, { esi: t });
      if (zero) save(R, u32(E - 0x10), zero, 'esi'); else save(R, u32(E - 0x10), 'esi');
      if (zero) r[zero] = 0;
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) each(R, caller(R, u32(E - (zero ? 0x18 : 0x14)), r), t, zero ? 'ebx' : 'ebp');
      if (zero) { m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0); } else m.w8(u32(t + 8), 0);
      m.w32(u32(E - 4), NONE);
      caller(R, u32(E - (zero ? 0x18 : 0x14)), r).A(base, t);
      done();
    });
  }
  // 0081ea10 (thiscall): the groups and their list; 0081e9f0: and the object
  def(0x0081ea10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7e858);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x14), r);
      const list = () => m.u32(u32(t + 4));
      m.w32(t, 0x00c2901c);
      m.w32(u32(E - 4), 0);
      if (list() !== 0) {
        save(R, u32(E - 0x14), 'edi');
        r.edi = 0;
        if (m.i8(u32(t + 8)) > 0) {
          save(R, u32(E - 0x18), 'ebp');
          c.esp = u32(E - 0x1c);
          const was = r.ebp;
          for (let i = 0; i < m.i8(u32(t + 8)); r.edi = ++i) {
            r.ebp = 4 * i;
            c.X(t, 0x28, u32(list() + 4 * i));
            m.w32(u32(list() + 4 * i), 0);
          }
          r.ebp = was;
        }
        r.edi = (R.regs || {}).edi;
        if (list() !== 0) { c.esp = u32(E - 0x14); c.A(FREE, null, list()); m.w32(u32(t + 4), 0); }
      }
      m.w8(u32(t + 8), 0);
      m.w32(u32(E - 4), NONE);
      c.esp = u32(E - 0x14);
      c.A(0x0081d3d0, t);
    } finally { done(); }
  });
  def(0x0081e9f0, 1, 'u32', (R, t, how) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x0081ea10, t);
    if ((how & 1) !== 0) { h('e9ff'); c.A(DELETE, null, t); }
    return t;
  });
  // ---- money of another currency ------------------------------------------------------------------

  // 00989680 (cdecl; a currency; 53 of them): its rate, its marks and names
  // in the statics at 00eef138.. (two of them are ported)
  const CURRENCY = {
    0x00: { f8: 0x00ab62b8, rate: 0x00ab62b8, name: 0x00c479d4, mark: 0x00ab6849, f4: 0x2c, f0: 0x2e, last: 0x00c479c0, whole: 0 },
    0x16: { f8: 0x00c479b8, rate: 0x00adb650, name: 0x00ab6849, mark: 0x00c47998, f4: 0x20, f0: 0x2c, last: 0x00c4798c, whole: 1 },
  };
  def(0x00989680, 1, 'u8', (R, _, cur) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx');
    const r = regs(R), c = caller(R, u32(E - 4), r);
    const text = (to, from) => c.A(0x0097d920, to, from, 0);
    m.w8(0x00eef140, 3);
    text(0x00eef23c, 0x00c47edc); text(0x00eef214, 0x00c47eb4); text(0x00eef254, 0x00c47e88); text(0x00eef204, 0x00c47e58);
    const k = u32(i8(cur));
    r.ebx = lo(r.ebx, cur);
    if (k > 0x34) no(0x0098aa68);
    const x = CURRENCY[k];
    if (!x) no(0x009896dc);
    h('cur' + k);
    w64(m, 0x00eef1f8, f64(m, x.f8));
    w64(m, 0x00eef138, f64(m, x.rate));
    w64(m, 0x00eef1e8, f64(m, 0x00ab62b8));
    text(0x00eef230, x.name); text(0x00eef220, x.mark);
    m.w16(0x00eef1f4, x.f4);
    m.w16(0x00eef1f0, x.f0);
    text(0x00eef248, x.last);
    m.w8(0x00d44938, cur);
    m.w8(0x00eef1e0, x.whole);
    return lo(r.eax, 1);
  });
  // 0098b2c0 (cdecl; an amount in 64 bits, its currency, the one wanted)
  def(0x0098b2c0, 4, 'u32', (R, _, low, high, from, to) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a8af38);
    try {
      save(R, u32(E - 0x18), 'esi', 'edi');
      const r = regs(R, { esi: 0 }), c = caller(R, u32(E - 0x20), r);
      m.w8(u32(E - 0x18), m.u8(0x00d44938));
      c.A(0x00989610, u32(E - 0x14), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x00989680, null, from);
      if (u32(low | high) === 0) no(0x0098b30c);
      const x = c.ftol(0x0098b321, (i32(high) * 4294967296 + u32(low)) / f64(m, 0x00eef1f8));
      m.w32(u32(E - 0x10), x);
      c.A(0x00989680, null, to);
      c.esp = u32(E - 0x24);
      const y = i32(x) * f64(m, 0x00eef1f8);
      r.esi = u32(c.ftol(0x0098b33e, y));
      r.edi = u32(Math.floor(Math.trunc(y) / 4294967296));
      c.A(0x00989680, null, m.u32(u32(E - 0x18)));
      return r.esi;
    } finally { done(); }
  });

  // ---- a rule, its stages and dates --------------------------------------------------------------

  // 008b7520, 008b75a0, 008b7710: what a rule does with those it puts through
  def(0x008b7520, 3, 'none', (R, t, a, b, cup) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w8(u32(t + 4), a); m.w8(u32(t + 5), b);
    m.w32(u32(t + 8), u32(cup) === NONE ? 0 : caller(R, u32(E - 4), regs(R, { eax: cup, esi: t })).A(0x008b5f30, t, cup));
  });
  def(0x008b75a0, 3, 'none', (R, t, a, cup, how) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w8(u32(t + 4), a);
    if (u32(cup) === NONE) no(0x008b75c7);
    const v = caller(R, u32(E - 4), regs(R, { eax: cup, esi: t })).A(0x008b5f30, t, cup);
    m.w8(u32(t + 0xc), how);
    m.w32(u32(t + 8), v);
  });
  def(0x008b7710, 2, 'none', (R, t, a, key) => {
    const m = R.m;
    m.w8(u32(t + 4), a);
    m.w32(u32(t + 0xc), m.u32(u32(key + 4)));
    m.w32(u32(t + 0x10), m.u32(u32(key + 8)));
  });
  // 007e4c60, 007e4d60, 007e4e00 (thiscall on a stage's rule): one more of
  // the three put into its list at +0x58
  def(0x007e4c60, 2, 'none', (R, t, a, key) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const p = c.A(NEW, null, 0x14);
    if (p === 0) no(0x007e4c8c);
    m.w32(p, 0x00c26b20); m.w32(u32(p + 8), 0x00c267d8); m.w32(u32(p + 0xc), NONE); m.w32(u32(p + 0x10), NONE);
    r.esi = p;
    c.A(0x008b7710, p, a, key);
    c.X(u32(t + 0x58), 4, p);
  });
  for (const [a, size, make, set, none] of [
    [0x007e4d60, 0xc, 0x007e4af0, 0x008b7520, 0x007e4d7d], [0x007e4e00, 0x10, 0x007e4b50, 0x008b75a0, 0x007e4e1d]]) {
    def(a, 3, 'none', (R, t, x, y, z) => {
      const E = R.sp;
      t = u32(t);
      save(R, E, 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
      const p = c.A(NEW, null, size);
      if (p === 0) no(none);
      const q = r.esi = c.A(make, p);
      c.A(set, q, x, y, z);
      c.X(u32(t + 0x58), 4, q);
    });
  }
  // 007e1e20 (thiscall on a stage's rule; three rows of marks, a byte a
  // side; ret 0xc): kept, once
  def(0x007e1e20, 3, 'none', (R, t, x, y, z) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx');
    const n = () => m.i8(u32(t + 0xb));
    if (m.u32(u32(t + 0x64)) !== 0 || n() < 1 || n() > 0x32) return;        // untested
    if (u32(y) === 0) no(0x007e1e50);
    if (u32(z) === 0) no(0x007e1e5b);
    save(R, u32(E - 4), 'esi', 'ebp', 'edi');
    const r = regs(R, { ebx: t, esi: u32(x), ebp: u32(z) }), c = caller(R, u32(E - 0x10), r);
    for (const o of [0x64, 0x68, 0x6c]) { m.w32(u32(t + o), c.A(NEW, null, u32(n()))); c.esp = u32(c.esp - 4); }
    const to = [0x64, 0x68, 0x6c].map(o => m.u32(u32(t + o)));
    if (to.some(p => p === 0)) return;                                      // untested
    [x, y, z].forEach((p, i) => copy(m, to[i], u32(p), n()));
  });
  // 007e4860 (thiscall; a date, a stage's rule, two marks; ret 0x10): a
  // round's day
  def(0x007e4860, 4, 'u32', (R, t, day, rule, a, b) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7beb8);
    t = u32(t); day = u32(day); rule = u32(rule);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      m.w32(t, 0x00add61c);
      m.w16(u32(t + 6), m.u16(u32(day + 6)));
      m.w16(u32(t + 4), m.u16(u32(day + 4)));
      m.w8(u32(t + 8), m.u8(u32(day + 8)));
      m.w32(u32(E - 4), 0);
      m.w8(u32(t + 0x12), a); m.w8(u32(t + 0x11), b); m.w8(u32(t + 0x13), 5);
      if (rule === 0) no(0x007e48d2);
      const k = m.u8(u32(rule + 8));
      m.w8(u32(t + 0x10), k);
      if (k === 0) { m.w32(u32(t + 0xc), 0); return t; }
      // the hours of the rule's matches, one by one
      h('48db');
      const r = regs(R, { esi: t, edi: rule, ebx: 0 }), c = caller(R, u32(E - 0x1c), r);
      m.w32(u32(t + 0xc), c.A(NEW, null, u32(i8(k) * 4)));
      const I = u32(E + 0xc);
      m.w8(I, 0);
      for (let i = 0; i < m.i8(u32(t + 0x10)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
        const x = c.X(rule, 0x24, m.u32(I));
        c.A(0x007f1300, u32(m.u32(u32(t + 0xc)) + 4 * i), x);
      }
      return t;
    } finally { done(); }
  });
  // 007ecb70 (thiscall; a year, a competition, a rule; ret 0xc): a season's
  // first and last day for the rounds made with it
  def(0x007ecb70, 3, 'u32', (R, t, year, comp, rule) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7c381);
    t = u32(t); comp = u32(comp);
    try {
      m.w32(u32(E - 0x18), t);
      save(R, u32(E - 0x18), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x1c), r), D = u32(E - 0x14);
      m.w32(u32(t + 0xc), 0); m.w8(u32(t + 0x10), 0); m.w32(u32(t + 8), 0x00c26e3c);
      m.w32(u32(E - 4), 0);
      for (const o of [0x18, 0x20]) { m.w32(u32(t + o), NODATE); cent(m, u32(t + o), 0x76c, 0); }
      m.w8(u32(E - 4), 2);
      c.A(PART, null, m.u8(0x00d0d30c));
      m.w16(u32(t + 0x28), year); m.w32(u32(t + 0x14), comp); m.w32(u32(t + 4), rule);
      const day = (o, y) => { const d = c.A(0x007cee40, null, D, y); cent(m, u32(t + o), m.u16(u32(d + 6)), m.u16(u32(d + 4))); };
      c.esp = u32(E - 0x20);
      day(0x18, year);
      c.esp = u32(E - 0x28);
      day(0x20, m.u16(u32(m.u32(u32(t + 0x14)) + 0x7c)));
      return t;
    } finally { done(); }
  });
  // 007e8d10 (thiscall on what 007ecb70 made; a kind of day, its number, a
  // mark; ret 0xc): the day found is a round's of the rule
  def(0x007e8d10, 3, 'none', (R, t, kind, n, mark) => {
    const m = R.m, E = R.sp, D = u32(E - 0x18), done = seh(R, E, 0x00a7c153);
    t = u32(t);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, u32(E - 0x24), r);
      cent(m, D, 0x76c, 0); m.w32(D, 0x00add61c); m.w8(u32(D + 8), 0);
      m.w32(u32(E - 4), 0);
      const all = c.A(PART, null, m.u8(0x00d0d30c));
      if (c.a(0x007cefd0, m.u32(u32(all + 8)), m.u32(u32(t + 0x14)), kind, n, D, u32(E - 0x1c)) === 0) return;   // untested
      const p = c.A(NEW, null, 0x14);
      m.w32(u32(E + 8), p);
      m.w8(u32(E - 4), 1);
      if (p === 0) no(0x007e8db3);
      const q = c.A(0x007e4860, p, D, u32(t + 8), m.u32(u32(E - 0x1c)), mark);
      const rule = r.esi = m.u32(u32(t + 4));
      m.w8(u32(E - 4), 0);
      c.X(u32(rule + 0x48), 4, q);
    } finally { done(); }
  });
  // 0081eac0 (thiscall): an empty set of stages
  def(0x0081eac0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    for (const [o, v] of [[4, 0], [0, 0x00c2911c], [0x10, 0], [0xc, 0x00c2904c], [0x1c, 0], [0x20, 0]]) m.w32(u32(t + o), v);
    for (const o of [0x14, 9, 0x18]) m.w8(u32(t + o), 0);
    return t;
  });
  // 008055d0 (thiscall on a cup; which part of it, where to; ret 8): the
  // rules of the part. Ported: the eight groups of four, with their days,
  // their prizes, who goes on to what
  // (the days of a group: which, a mark, the first four groups and the others:
  // the mark stands 2 bytes before)
  const days = first => (first ? [[0, 0]] : [[imm(0x00805b45), 0]])
    .concat((first ? [0x00805b05, 0x00805b14, 0x00805b23, 0x00805b32, 0x00805b41] : [0x00805b50, 0x00805b5f, 0x00805b6e, 0x00805b7d, 0x00805b8c]).map(a => [imm(a), imm(a - 2)]));
  def(0x008055d0, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, F = frame(R, E), Y = u32(E - 0x158), K = u32(E - 0x170), CUP2 = 0x0013db94;
    t = u32(t);
    const done = seh(R, E, 0x00a7dbcf);
    try {
      save(R, u32(E - 0x184), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 0x194), r);
      r.ebp = t;
      const prize = c.A(0x0098b2c0, null, 0x7a120, 0, 0x16, 0);
      c.esp = u32(E - 0x1a4);
      F.w(0x160, prize);
      F.w(0x164, c.A(0x0098b2c0, null, 0x3d090, 0, 0x16, 0));
      c.esp = u32(E - 0x194);
      if (u8(part) === 0) return early();
      if (u8(part) === 2) {                                                 // the knock-out stage: untested
        h('5be7');
        const p = c.A(NEW, null, 0x48);
        F.w(0x15c, p);
        F.w(4, 7);
        const s = r.esi = p !== 0 ? c.A(0x00817520, p) : 0, D = u32(E - 0x12c), g = (a, ...x) => c.A(a, D, ...x);
        const w = (o, v) => m.w16(u32(D + o), v), b = (o, v) => m.w8(u32(D + o), v);
        const size = (x, y, z) => { w(0x26, x); w(0x28, y); w(0x2a, z); }, prizes = v => c.A(0x0098b2c0, null, v, 0, 0x16, 0);
        F.w(4, NONE);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0x10);
        g(0x00818220, 0x7d0, t, s);
        F.w(4, 8);
        b(0x3e, 0); w(0x22, 0); b(0x25, 7); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2); b(0x4d, 0xff); b(0x4e, 0xfe); b(0x64, 1); b(0x65, 1); w(0x20, 0x2004);
        g(0x00815700, 7);
        g(0x00811a50, 0x4b0, 0xf, 0xb, 0x7d0, 6);
        g(0x00811e10, 7, 3, 7, 4);
        size(0x10, 8, 0x10);
        g(0x008183b0);
        g(0x00815700, 0x11);
        g(0x00811b40, 0x4b0, 7, 2);
        g(0x00811e10, 0x11, 3, 0x11, 4);
        w(0x20, 4);
        size(8, 4, 0);
        g(0x0080f560, 0, 0, prizes(0x3d0900));
        g(0x008183b0);
        g(0x00815700, 0x12);
        g(0x00811b40, 0x4bf, 0x11, 2);
        g(0x00811e10, 0x12, 3, 0x12, 4);
        size(4, 2, 0);
        g(0x0080f560, 0, 0, prizes(0x4c4b40));
        g(0x008183b0);
        g(0x00815700, 0x14);
        g(0x00811b40, 0x7d0, 0x12, 0);
        g(0x00811e10, 0x14, NONE, NONE, NONE);
        b(0x34, 1); w(0x22, 0x403);
        size(2, 1, 0);
        b(0x32, 4);
        const sp = c.esp;
        c.esp = u32(sp - 4);
        const lost = prizes(0x5b8d80);
        c.esp = u32(sp - 8);
        const won = prizes(0x989680);
        c.esp = sp;
        g(0x0080f560, won, lost, 0);
        g(0x008183b0);
        c.A(0x00811670, s, 0, 0);
        immsAt([0x00805e8a, 0x00805e97, 0x00805ea4, 0x00805eb1, 0x00805ebd]).forEach((k, i) => c.A(0x008153d0, s, k, i < 4 ? 1 : 0, NONE));
        F.w(4, NONE);
        m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE);
        g(0x00804210);
        return s;
      }
      if (u8(part) !== 1) return 0;                                         // untested
      [0, 0, ...imms(0x00805934, 5, 2)].forEach((v, i) => { F.b(0x178 - i, v); F.b(0x17c - i, v); });
      imms(0x00805950, 5, 4).forEach((v, i) => F.b(0x174 - i, v));
      const set = c.A(NEW, null, 0x24);
      F.w(0x184, set);
      F.w(4, 3);
      if (set === 0) no(0x0080598a);
      r.esi = c.A(0x0081eac0, set);
      F.w(0x184, set);
      F.w(4, NONE);
      m.w8(u32(set + 8), 8); m.w8(u32(set + 9), 0);
      c.A(0x007f1660, set, 0x49);
      m.w8(u32(set + 0xa), 1);
      F.b(0x180, 0);
      for (let k = 0; k < 8; k++) {
        const p = c.A(NEW, null, 0x84);
        F.w(0x15c, p);
        F.w(4, 4);
        if (p === 0) no(0x008059de);
        const s = r.esi = c.A(0x007ed870, p);
        F.w(4, NONE);
        c.A(0x007ecb70, Y, 0x7d0, t, s);
        const on = r.edi = u32(s + 0x1c);
        F.w(4, 5);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2); m.w8(u32(s + 0xb), 4);
        for (const v of [3, 0, 1]) c.X(on, 4, v);
        m.w32(u32(s + 0x2c), F.d(0x160));
        m.w32(u32(s + 0x30), F.d(0x164));
        m.w16(u32(s + 0xc), 4);
        for (const [o, v] of [[0x11, 2], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 7], [0x2a, 0], [0x2b, 1], [0x15, 3], [0x18, 1]]) m.w8(u32(s + o), v);
        c.A(0x007e1e20, s, F.at(0x178), F.at(0x17c), F.at(0x174));
        r.edi = NONE;
        m.w8(u32(s + 0x7c), 1); m.w8(u32(s + 0x44), 1);
        m.w32(K, 0x00c267d8); m.w32(u32(K + 4), 7); m.w32(u32(K + 8), NONE);
        F.b(4, 6);
        c.A(0x007e4c60, s, 5, K);
        F.b(4, 5);
        m.w32(K, 0x00ab534c);
        c.A(0x007e4d60, s, 3, 3, NONE);
        c.A(0x007e4d60, s, 2, 2, CUP2);
        c.A(0x007e4e00, s, 2, CUP2, 0);
        for (const [n, mark] of days(F.ub(0x180) < 4)) c.A(0x007e8d10, Y, 0x6a, n, mark);
        c.A(0x00818f50, F.d(0x184), F.d(0x180), s);
        F.w(4, NONE);
        F.w(0x138, NODATE); F.w(0x140, NODATE);
        c.A(0x007ec810, u32(E - 0x150));
        F.b(0x180, F.ub(0x180) + 1);
      }
      return F.d(0x184);

      // the three rounds before the groups
      function early() {
        h('5629');
        const q = u32(E - 0x9c), b = (o, v) => m.w8(u32(q + o), v), w = (o, v) => m.w16(u32(q + o), v), g = (a, ...x) => c.A(a, q, ...x);
        const p = c.A(NEW, null, 0x48);
        F.w(0x164, p);
        F.w(4, 0);
        const o = r.esi = p !== 0 ? c.A(0x00817520, p) : 0;
        r.edi = NONE;
        F.w(4, NONE);
        m.w32(u32(o + 4), 0); m.w16(u32(o + 8), 0x38);
        g(0x00818220, 0x7d0, t, o);
        r.ebp = 0xa;
        F.w(4, 1);
        b(0x3e, 0); w(0x20, 0xa); w(0x22, 0); b(0x25, 6); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2); b(0x4d, 0xff); b(0x4e, 0xfe);
        g(0x0080f560, 0, 0, 0);
        g(0x00815700, 0x1e);
        g(0x00811a50, 0x4b0, 0x1c, 5, 0x7d0, 4);
        g(0x00811e10, 0x1e, 3, 0x1e, 4);
        w(0x26, 0x14); w(0x28, 0xa); w(0x2a, 0x14);
        g(0x0080f5b0, 0, 0, 9, 0);
        g(0x0080f5b0, 1, 0xa, NONE, NONE);
        g(0x008183b0);
        g(0x00815700, 0x1f);
        g(0x00811b40, 0x4b0, 0x1e, 2);
        g(0x00811e10, 0x1f, 3, 0x1f, 4);
        r.ebp = 0x12;
        w(0x26, 0x1c); w(0x28, 0xe); w(0x2a, 0x12);
        g(0x0080f5b0, 0, 0, 8, 0);
        g(0x0080f5b0, 1, 9, NONE, NONE);
        g(0x008183b0);
        g(0x00815700, 0x20);
        g(0x00811a50, 0x4b0, 3, 7, 0x7d0, 5);
        g(0x00811e10, 0x20, 3, 0x20, 4);
        w(0x26, 0x20); w(0x28, 0x10); w(0x2a, 0x12);
        g(0x0080f5b0, 0, 0, 7, 0);
        g(0x0080f5b0, 1, 8, NONE, NONE);
        b(0x65, 1);
        g(0x008183b0);
        m.w32(K, 0x00c267d8); m.w32(u32(K + 4), 0x49); m.w32(u32(K + 8), NONE);
        F.b(4, 2);
        c.A(0x008152d0, o, 0x20, 0, K);
        F.b(4, 1);
        c.A(0x008153d0, o, 0x1e, 1, NONE);
        c.A(0x008153d0, o, 0x1f, 1, NONE);
        c.A(0x008153d0, o, 0x20, 1, CUP2);
        c.A(0x00815370, o, 0x20, 1, CUP2, 0);
        F.w(4, NONE);
        m.w32(u32(q + 0x84), NODATE); m.w32(u32(q + 0x7c), NODATE);
        g(0x00804210);
        return o;
      }
    } finally { done(); }
  });
  // ---- a round robin --------------------------------------------------------------------------------

  // 008b61e0 (thiscall on the table; a side, a round; ret 8): its cell
  def(0x008b61e0, 2, 'u32', (R, t, side, round) => {
    const m = R.m, p = m.u32(u32(t)), a = i8(side), b = i8(round);
    save(R, R.sp, 'ebx');
    if (p === 0 || a >= m.i8(u32(t + 5)) || b >= m.i8(u32(t + 4))) no(0x008b6208);
    return u32(m.u32(u32(p + 4 * a)) + b);
  });
  // 008b6210 (thiscall on the table): given back
  def(0x008b6210, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    if (m.u32(t) !== 0) {
      h('6218');
      save(R, u32(E - 4), 'ebx');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
      for (let i = 1; r.ebx = lo(r.ebx, i), i < m.i8(u32(t + 5)); i++) c.A(DELETE, null, m.u32(u32(m.u32(t) + 4 * i)));
      c.A(DELETE, null, m.u32(t));
    }
    m.w32(t, 0);
    m.w8(u32(t + 4), 0);
  });
  // 008b6260 (thiscall on the table; how many sides; ret 4): row i, round j:
  // the one side i meets, below zero when it is away (rows from 1; an odd
  // number has a side more, which is nobody)
  def(0x008b6260, 1, 'none', (R, t, sides) => {
    const m = R.m, E = R.sp, F = frame(R, E);
    t = u32(t);
    save(R, u32(E - 0x10), 'ebx', 'esi');
    if (i8(sides) < 0) no(0x008b6276);
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x18), r);
    const n = i8(sides + (sides & 1));
    r.ebx = u32(n);
    c.A(0x008b6210, t);
    m.w8(u32(t + 5), n + 1);
    const rows = c.A(NEW, null, u32(4 * n + 4));
    m.w32(t, rows);
    if (rows === 0) return;                                                 // untested
    save(R, u32(E - 0x18), 'ebp', 'edi');
    c.esp = u32(E - 0x20);
    m.w8(u32(t + 4), n);
    for (let i = 1; i <= n; i++) {
      r.edi = 4 * i; r.ebp = n - i + 1;
      m.w32(u32(m.u32(t) + 4 * i), c.A(NEW, null, u32(n)));
    }
    const cell = (i, j) => u32(m.u32(u32(m.u32(t) + 4 * i)) + j);
    for (let i = 1; i <= n; i++) for (let j = 1; j < n; j++) m.w8(cell(i, j), 0);
    // the last side's round with each of the others
    let col = n - 1;
    F.b(0xa, n - 1);
    m.w8(u32(E + 4), col);
    F.b(0xe, 1);
    if (n > 1) {
      F.w(8, n >> 1);
      for (let i = 1; i < n; i++) {
        F.b(0xd, -i);
        if (i <= n >> 1) { m.w8(cell(i, col), n); m.w8(cell(n, col), -i); } else { m.w8(cell(i, col), -n); m.w8(cell(n, col), i); }
        col = col === n - 2 ? 1 : col === n - 1 ? 2 : i8(col + 2);
        m.w8(u32(E + 4), col);
        F.b(0xe, i + 1); F.b(0xd, -i - 1);
      }
    }
    // the others among themselves
    for (let k = n - 1; k >= 2; k--) {
      F.b(0xa, k); F.b(0xc, -k); F.w(8, n - k - 1);
      let j = k - 1, home = (n - k - 1) & 1;
      F.b(9, j);
      F.b(0xb, home); F.b(0xe, 1);
      if (n >= 1) F.w(4, n - 1);
      for (let i = 1; i <= n; i++) {
        const p = cell(i, j);
        if (m.u8(p) === 0) {
          m.w8(p, home ? k : -k);
          m.w8(cell(k, j), home ? -i : i);
          home = 1 - home;
          F.b(0xb, home);
        }
        j = j === n - 1 ? 1 : i8(j + 1);
        m.w8(u32(E + 4), j);
        F.b(0xe, i + 1); F.b(0xd, -i - 1);
      }
      F.b(0xa, k - 1); F.w(8, n - k); F.b(0xc, 1 - k);
    }
  });
  // 007e0960 (thiscall on a stage): the table for as many sides as it has
  def(0x007e0960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7c53b);
    t = u32(t);
    try {
      save(R, u32(E - 0x14), 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x1c), r);
      const p = r.esi = c.A(NEW, null, 8);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), 0);
      if (p === 0) return 0;                                                // untested
      m.w8(u32(E - 0x14), m.u8(u32(m.u32(u32(t + 0x24)) + 0xb)));
      m.w8(u32(p + 4), 0);
      m.w32(p, 0);
      c.A(0x008b6260, p, m.u32(u32(E - 0x14)));
      return p;
    } finally { done(); }
  });

  // ---- the sides of a stage in a new order (007e2ba0) ------------------------------------------------

  // 00982910 (thiscall on a source of random numbers; two seeds as an
  // object by value: its table, one, the other; ret 0xc)
  def(0x00982910, 3, 'u32', (R, t, _, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi');
    m.w32(t, 0x00c46604);
    m.w32(u32(t + 0x9c4), 0); m.w32(u32(t + 0x9c8), 0x00add728); m.w32(u32(t + 0x9d0), 0); m.w32(u32(t + 0x9cc), 0);
    if (m.u8(0x00d44420) !== 0) no(0x00982940);
    caller(R, u32(E - 8), regs(R, { eax: 0, esi: t })).A(0x00982810, t, a, b);
    return t;
  });
  // 007e2ba0 (thiscall on a stage): shuffled by numbers of its own (the same
  // for the same game and year); two of one city, or of cities paired, are
  // to stand next to each other (no recorded one has such)
  def(0x007e2ba0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = frame(R, E), OWN = u32(E - 0x9e0), done = seh(R, E, 0x00a7be5b);
    t = u32(t);
    try {
      save(R, u32(E - 0x9f8), 'ebx', 'ebp', 'esi', 'edi');
      const n = m.i8(u32(m.u32(u32(t + 0x24)) + 0xb));
      if (n < 0) no(0x007e2bd7);
      const r = regs(R, { ebp: t, esi: n }), c = caller(R, u32(E - 0xa08), r);
      F.b(0x9f5, n); F.b(0x9f1, n + (n & 1)); F.b(0x9f3, 0);
      const part = r.ebx = c.A(PART, null, m.u8(0x00d0d309));
      if (n === 0) return;                                                  // untested
      const rows = () => m.u32(u32(t + 0x1c)), row = i => u32(rows() + 0x48 * i), club = i => m.u32(row(i));
      F.s(0x9f0, m.u16(u32(c.X(t, 0x34) + 0x7c)));
      const year = m.u16(u32(E - 0x9f0));
      const hi = r.edi = u32(c.A(0x00528490, part) + year);
      const seed = c.A(0x00528490, part);
      F.w(0x9f0, E - 0xa14);
      c.A(0x00982910, OWN, 0x00add728, seed, hi);
      F.w(4, 0);
      c.A(QSORT, null, rows(), n, 0x48, 0x007e1540);
      const order = c.A(0x005df5a0, POOL, 4 * n, 1);
      F.w(0x9e8, order);
      const put = c.A(0x005df5a0, POOL, n, 1);
      F.w(0x9ec, put);
      const taken = c.A(0x005df5a0, POOL, n, 1);
      F.w(0x9e4, taken);
      F.w(0x9f0, n);
      for (let k = n; k > 0; F.w(0x9f0, --k)) {
        const a = c.a(RAND, OWN, n);
        r.ebx = lo(r.ebx, a);
        const b = c.a(RAND, OWN, n);
        const x = r.edi = club(i8(a));
        m.w32(row(i8(a)), club(i8(b)));
        m.w32(row(i8(b)), x);
      }
      if (m.u8(0x00d54f74) === 0) no(0x007e2d61);
      r.esi = n - 1;
      F.w(0x9f0, n - 1);
      const city = i => c.A(CITY, club(i));
      // two of one city: the next place and the one half the table further
      const pair = (i, j) => {
        const k = m.i8(u32(E - 0x9f3)), far = div(m.i8(u32(E - 0x9f1)), 2) + k;
        m.w32(u32(order + 4 * k), club(i));
        r.esi = club(j);
        m.w32(u32(order + 4 * far), r.esi);
        m.w8(u32(taken + far), 1); m.w8(u32(taken + k), 1); m.w8(u32(put + j), 1); m.w8(u32(put + i), 1);
        F.b(0x9f3, k + 1);
      };
      if (n > 1) {
        r.edi = 0;
        for (let i = 0; i < n - 1; r.edi = ++i) {
          F.b(0x9f2, i + 1);
          r.ebx = lo(r.ebx, i + 1);
          if (m.u8(u32(put + i)) === 0) {
            for (let j = i + 1; j < n; j++) {
              F.b(0x9f4, j);
              r.ebx = lo(r.ebx, j);
              r.esi = j;
              if (m.u8(u32(put + j)) !== 0) continue;                       // untested
              if (city(i) === 0) continue;                                  // untested
              if (city(j) === 0) continue;                                  // untested
              r.ebx = club(i);
              r.esi = city(j);
              if (c.A(CITY, r.ebx) === r.esi) { h('2dd5'); pair(i, j); break; }
            }
            if (m.u8(u32(put + i)) === 0) F.b(0x9f4, n);
          }
        }
        F.b(0x9f2, n);
        r.edi = 0;
        for (let i = 0; i < n - 1; r.edi = ++i) {
          F.b(0x9f2, i + 1);
          if (m.u8(u32(put + i)) === 0) {
            let j = i + 1;
            for (; j < n; j++) {
              F.b(0x9f4, j);
              r.esi = j;
              if (m.u8(u32(put + j)) !== 0) continue;                       // untested
              if (city(i) === 0) { h('2ed4'); break; }                      // untested
              if (city(j) === 0) { h('2ef1'); break; }                      // untested
              r.ebx = m.u32(u32(city(i) + 0x24));
              if (city(j) === r.ebx) no(0x007e2f89);
              r.esi = m.u32(u32(city(j) + 0x24));
              if (city(i) === r.esi) no(0x007e2f89);
            }
            if (j === n) F.b(0x9f4, n);
          }
        }
        F.b(0x9f2, n);
      }
      // the rest in their order in the places left
      for (let i = 0; i < n; i++) {
        if (m.u8(u32(put + i)) !== 0) continue;                             // untested
        let k = 0;
        while (m.u8(u32(taken + k)) !== 0) if (++k >= n) no(0x007e3043);
        m.w32(u32(order + 4 * k), club(i));
        m.w8(u32(taken + k), 1);
        m.w8(u32(put + i), 1);
      }
      for (let i = 0; i < n; i++) { r.edi = m.u32(u32(order + 4 * i)); m.w32(row(i), r.edi); }
      r.ebx = lo(order, n);
      r.esi = m.u32(0x00ab51dc);
      for (const p of [taken, put, order]) { c.A(FREE, null, p); c.esp = u32(c.esp - 4); }
      c.esp = u32(E - 0xa08);
      F.w(4, NONE);
      c.A(0x009827a0, OWN);
    } finally { done(); }
  });

  // ---- the groups drawn (0081a090) -----------------------------------------------------------------

  // 0081a090 (thiscall on a draw; the groups' lists, one more that only gives
  // its place; ret 8): sides of one city, then of one nation, are paired; pot
  // by pot each goes to a random half of the groups, a pair's two to
  // different halves, and to the first group of the half with a place for
  // the pot
  def(0x0081a090, 2, 'none', (R, t, out, tries) => {
    const m = R.m, E = R.sp, F = frame(R, E), ROW = 12;
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x48), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, u32(E - 0x58), r);
    F.w(0x40, t);
    const rule = c.X(u32(m.u32(u32(t + 0x1c)) + 0xc), 0x24, 0);
    const G = m.i8(u32(rule + 0xb)), N = m.i8(u32(m.u32(u32(t + 0x1c)) + 8));     // sides a group, groups
    F.b(0x45, N); F.b(0x46, G);
    const cnt = () => m.i16(u32(t + 0x24)), side = i => u32(m.u32(u32(t + 0x20)) + ROW * i);
    const p = r.ebp = c.A(NEW, null, u32(ROW * cnt()));
    F.w(0x3c, p);
    const at_ = i => u32(p + ROW * i);
    for (let i = 0; i < cnt(); i++) {
      m.w32(at_(i), m.u32(u32(side(i) + 4)));
      m.w32(u32(at_(i) + 4), 0);
      m.w8(u32(at_(i) + 8), 0);
      m.w8(u32(at_(i) + 9), m.u8(u32(side(i) + 8)));
    }
    c.A(QSORT, null, p, u32(cnt()), ROW, 0x00818f90);
    F.w(0x38, 0);
    for (const of of [CITY, NATION]) {
      for (let i = 0; i < cnt(); F.w(0x38, ++i)) {
        const a = r.edi = at_(i);
        if (m.u32(u32(a + 4)) !== 0) continue;
        r.esi = i + 1;
        for (let j = i + 1; j < cnt(); r.esi = ++j) {
          const b = at_(j);
          if (m.u32(u32(b + 4)) !== 0) continue;
          r.ebx = c.A(of, m.u32(b));
          if (c.A(of, m.u32(a)) !== r.ebx) continue;
          h('pair');
          m.w32(u32(a + 4), m.u32(b));
          m.w32(u32(b + 4), m.u32(a));
          break;
        }
        r.esi = t;
      }
      F.w(0x38, 0);
    }
    const cells = r.ebx = c.A(NEW, null, u32(4 * cnt()));
    const q = i => u32(cells + 4 * i);
    for (let i = 0; i < cnt(); i++) m.w32(q(i), 0);
    const half = div(N, 2);
    if (G > 0) {
      F.s(0x1c, N); F.w(0x28, half); F.w(0x18, N); F.w(4, ROW * N); F.w(0x10, G);
      r.ebp = u32(p + 8);
      r.edi = u32(r.edi);
      for (let pot = 0; pot < G; pot++) {
        F.w(0x20, p + 8 + ROW * N * pot); F.w(0x38, pot); F.b(0x42, N * pot);
        // how many places of the pot are left in the first groups, in the last
        const set = (a, b) => { F.b(0x43, a); F.b(0x44, b); };
        const first = () => m.i8(u32(E - 0x43)), last = () => m.i8(u32(E - 0x44));
        set(half, half);
        if (N <= 0) continue;                                               // untested
        r.edi = lo16(F.d(0x1c), N);
        for (let i = 0; i < N; i++) {
          const k = m.u8(u32(at_(N * pot + i) + 8));
          if (k === 1) set(first() - 1, last()); else if (k === 2) set(first(), last() - 1);
        }
        for (let left = N; left > 0; F.w(0x14, --left)) {
          F.w(0x14, left);
          r.esi = N;
          let i;
          do {
            i = i8(c.A(RAND, RNG, N) + F.ub(0x42));
            r.edi = p;
          } while (m.u32(at_(i)) === 0);
          r.edi = u32(i);
          const a = r.ebp = at_(i), hf = u32(a + 8);
          F.w(0x30, a);
          let left_ = 0;                                                    // edx's upper half
          if (m.u8(hf) === 0) {
            if (i8(c.A(RAND, RNG, u32(first() + last()))) < first()) { m.w8(hf, 1); set(first() - 1, last()); } else { m.w8(hf, 2); set(first(), last() - 1); }
            const mate = m.u32(u32(a + 4));
            if (mate !== 0) {
              r.esi = lo16(r.esi, cnt());
              let j = 0;
              while (j < cnt() && m.u32(at_(j)) !== mate) j++;
              if (j < cnt()) {
                h('a3e8');
                r.esi = N;
                r.edi = u32(div(i, N));
                let set2 = true;
                if (div(j, N) === div(i, N)) {
                  h('a403');
                  const k = m.u8(hf);
                  if ((k === 1 && last() === 0) || (k === 2 && first() === 0)) { h('a440'); set2 = false; } else if (k === 1) set(first(), last() - 1); else set(first() - 1, last());
                }
                if (set2) m.w8(u32(at_(j) + 8), m.u8(hf) === 1 ? 2 : 1);
              } else { h('a3e2'); left_ = mate; }
            }
          }
          const from = m.u8(hf) === 2 ? 0 : half;
          F.s(8, from); F.w(0x24, lo16(left_, from)); F.w(0x34, from + half);
          F.w(0x2c, G);
          let g = from;
          for (; g < from + half; g++) {
            F.w(0x24, u32((left_ & 0xffff0000) + g));
            if (m.u32(q(g * G + pot)) !== 0) continue;
            F.b(0x41, 0);
            r.edi = u32((g + 1) * G);
            let clash = false;
            for (let k = g * G; k < (g + 1) * G; k++) {
              const x = m.u32(q(k));
              r.esi = u32(k);
              if (x === 0) continue;
              F.w(0xc, c.A(NATION, x));
              if (c.A(NATION, m.u32(a)) === F.d(0xc)) { clash = true; F.b(0x41, 1); }
            }
            r.esi = u32((g + 1) * G);
            if (!clash) break;
            h('a4f3');                                                  // one of his nation is in it
          }
          if (g >= from + half) {
            // no group without one: the first with room
            h('a507');
            F.w(0x24, u32((left_ & 0xffff0000) + g));
            for (g = from; g < from + half && m.u32(q(g * G + pot)) !== 0;) g++;
            if (g >= from + half) { h('a564'); continue; }              // untested
          }
          m.w32(q(g * G + pot), m.u32(a));
          m.w32(a, 0);
        }
      }
      F.b(0x42, N * G); F.w(0x38, G); F.w(0x20, p + 8 + ROW * N * G); F.w(0x10, 0);
      r.ebp = p;
      r.esi = t;
    }
    c.A(DELETE, null, p);
    // two of one nation in a group: meant as a change with a group of the
    // same half that has none of either's nation
    F.b(0x44, 0);
    if (N > 0) {
      F.s(0x30, G); F.w(0x28, half);
      for (let g0 = 0; g0 < N; g0 += half) {
        F.b(0x44, g0);
        for (let slot = 0; slot < G; slot++) {
          F.w(0x38, slot); F.w(0x2c, slot);
          F.w(0x20, g0); F.w(0x34, g0 + half);
          for (let g = g0; g < g0 + half; g++) {
            F.b(0x3c, g);
            r.edi = u32(g);
            F.b(0x43, 0);
            let clash = false;
            for (let k = 0; k < G && !clash; k++) {
              r.ebp = u32(k);
              if (k === slot) continue;
              r.esi = u32(G * g);
              const x = c.A(NATION, m.u32(q(G * g + k)));
              F.w(4, x);
              if (c.A(NATION, m.u32(q(G * g + slot))) === x) { clash = true; F.b(0x43, 1); }
            }
            if (!clash) continue;
            h('a699');
            r.esi = u32(G);
            for (let s = g0; s < g0 + half; s++) {
              F.b(0x42, s);
              // (0081a6b4 leaves out every group BUT its own: compared with
              // itself it always clashes, so nothing is ever changed and the
              // check below draws again)
              if (s !== g) { F.b(0x42, s + 1); continue; }
              let no2 = false;
              F.b(0x43, 0);
              for (let k = 0; k < G && !no2; k++) {
                r.ebp = u32(k);
                const x = c.A(NATION, m.u32(q(G * s + k)));
                F.w(4, x);
                if (c.A(NATION, m.u32(q(G * g + slot))) === x) { no2 = true; F.b(0x43, 1); }
              }
              if (no2) { h('a724'); F.b(0x42, s + 1); continue; }
              h('a73f');                                              // never reached (see above)
              const one = q(G * g + slot), two = q(G * s + slot), v = m.u32(one);
              m.w32(one, m.u32(two));
              m.w32(two, v);
              break;
            }
          }
          F.b(0x3c, g0 + half);
        }
        F.w(0x38, G); F.w(0x2c, G);
      }
      F.b(0x44, div(N, half) * half);
      r.esi = t;
      F.w(0x2c, G);
      F.b(0x3c, 0);
      r.ebp = u32(G);
      for (let g = 0; g < N; g++) {
        F.b(0x3c, g);
        if (G > 1) F.s(0x10, G);
        for (let a = 0; a < G - 1; a++) {
          const base = G * g;
          F.w(0x14, a + 1);
          F.w(4, q(base + a));
          r.esi = u32(base);
          for (let k = a + 1; k < G; k++) {
            r.edi = u32(k);
            const x = r.ebp = c.A(NATION, m.u32(q(base + k)));
            if (c.A(NATION, m.u32(q(base + a))) === x) {
              if (i8(tries) < 5) {
                // still two of one nation somewhere: the draw once more
                // (nothing counts how often)
                h('a91e');
                c.A(DELETE, null, cells);
                return R.port(0x0081a090)(R, t, out, tries);
              }
              h('a845');                                                // untested
              break;
            }
          }
          r.ebp = u32(G); r.edi = a + 1;
        }
      }
      r.esi = t;
    }
    for (let i = 0; i < cnt(); i++) m.w32(u32(side(i) + 4), 0);
    F.b(0x3c, 0);
    if (N > 0) {
      F.s(0x10, G);
      m.w32(u32(E + 8), 0);
      for (let g = 0; g < N; g++) {
        const o = c.X(out, 0x24, F.d(0x3c));
        r.edi = o;
        if (G > 0) {
          r.esi = q(G * g);
          for (let k = 0; k < G; k++) {
            r.ebp = G - k;
            r.esi = q(G * g + k);
            c.X(o, 4, m.u32(r.esi));
          }
          r.esi = q(G * g + G); r.ebp = 0;
        }
        F.b(0x3c, g + 1);
        m.w32(u32(E + 8), g + 1);
      }
    }
    c.A(DELETE, null, cells);
  });
  // 0081e730 (thiscall on a draw): its groups' lists, one empty each, and
  // the draw by its kind (kind 1 is recorded)
  def(0x0081e730, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x20), r);
    const p = c.A(NEW, null, 0xc);
    if (p === 0) no(0x0081e75e);
    r.edi = p; r.ebp = 0;
    m.w32(u32(p + 4), 0); m.w8(u32(p + 8), 0); m.w32(p, 0x00c2901c);
    m.w32(u32(E - 8), p);
    const rules = () => m.u32(u32(t + 0x1c));
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i < m.i8(u32(rules() + 8)); r.ebx = lo(r.ebx, ++i)) {
      const x = c.A(NEW, null, 0xc);
      if (x === 0) no(0x0081e78d);
      m.w32(x, LIST_VT); m.w32(u32(x + 4), 0); m.w16(u32(x + 8), 0);
      c.X(p, 4, x);
    }
    const kind = m.u8(u32(rules() + 0xa));
    if (kind === 0 || kind === 0xc) {
      // the sides in the order they stand in, as many to a group as its rule says
      h('e940');
      let k = 0;
      for (let i = 0; i < m.i8(u32(rules() + 8)); i++) {
        const g = r.ebx = c.X(p, 0x24, i), q = c.X(u32(rules() + 0xc), 0x24, i);
        for (let j = 0; j < m.i8(u32(q + 0xb)); j++, k++) {
          const x = 12 * i16(k) + 4;
          c.X(g, 4, m.u32(u32(m.u32(u32(t + 0x20)) + x)));
          m.w32(u32(m.u32(u32(t + 0x20)) + x), 0);
        }
      }
      return p;
    }
    if ([4, 5, 9, 0xb, 0xd].includes(kind)) { h('e92e'); c.A(0x00819ee0, t, p); return p; }
    if (kind === 0xa) {
      // the pots by the sides' reputation
      h('e82d');
      for (let i = 0; i < m.i16(u32(t + 0x24)); i++) {
        const x = r.ebp = u32(m.u32(u32(t + 0x20)) + 12 * i);
        m.w8(u32(x + 8), div(m.i16(u32(m.u32(u32(x + 4)) + 0x48)), 100));
      }
    }
    if (kind === 3 || kind === 0xa) { h('e863'); c.A(0x0081b9a0, t, p); return p; }
    if (kind !== 1) no(kind === 2 ? 0x0081e7fc : kind === 0xe ? 0x0081e817 : 0x0081e875);
    c.A(0x0081a090, t, p, 0);
    return p;
  });
  // ---- a stage's fixtures ---------------------------------------------------------------------------

  // 007e66e0 (thiscall; a fixture's record; ret 4): a copy
  def(0x007e66e0, 1, 'u32', (R, t, src) => {
    const m = R.m, E = R.sp;
    t = u32(t); src = u32(src);
    save(R, E, 'esi', 'edi');
    const d = o => m.w32(u32(t + o), m.u32(u32(src + o))), s = o => m.w16(u32(t + o), m.u16(u32(src + o))), b = o => m.w8(u32(t + o), m.u8(u32(src + o)));
    m.w32(t, 0x00ae4b00);
    [4, 8].forEach(d); b(0xc);
    [0x10, 0x14, 0x18, 0x1c, 0x20].forEach(d);
    caller(R, u32(E - 8), regs(R, { eax: m.u32(u32(src + 0x1c)), esi: t, edi: src })).A(0x00435e90, u32(t + 0x24), u32(src + 0x24));
    m.w32(u32(t + 0x30), NODATE);
    [0x34, 0x36, 0x38].forEach(s); [0x3c, 0x40, 0x44].forEach(d);
    [0x48, 0x49, 0x4a].forEach(b); s(0x4c); [0x4e, 0x4f, 0x50, 0x51].forEach(b);
    [0x54, 0x58, 0x5c].forEach(d); s(0x60);
    return t;
  });
  // 007e2900 (thiscall on a stage; a record; ret 4): what its fixtures have
  // in common; the stage's day is the latest of its rounds
  def(0x007e2900, 1, 'none', (R, t, rec) => {
    const m = R.m, E = R.sp;
    t = u32(t); rec = u32(rec);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: rec, esi: t, ebp: 0 }), c = caller(R, u32(E - 0x10), r);
    const rule = () => m.u32(u32(t + 0x24)), W = (o, v) => m.w16(u32(rec + o), v), D = (o, v) => m.w32(u32(rec + o), v), Q = (o, v) => m.w8(u32(rec + o), v);
    m.w32(u32(E - 4), 0);
    c.A(0x007b1650, rec);
    D(4, m.u32(u32(t + 0x18)));
    W(0x38, m.u16(u32(c.X(t, 0x34) + 0x7c)));
    const name = m.u32(u32(t + 4));
    if (name === 0) {
      h('2957');
      D(0x3c, m.u32(u32(rule() + 4)));
      if (m.u8(u32(rule() + 0x35)) !== 0xff) no(0x007e2969);
      Q(0x48, m.u8(u32(t + 8)));
      D(0x40, 0);
      Q(0x49, 0xff);
    } else {
      D(0x3c, c.X(name, 0xc));
      Q(0x48, m.u8(u32(m.u32(u32(t + 4)) + 8)));
      D(0x40, m.u32(u32(rule() + 4)));
      Q(0x49, m.u8(u32(t + 8)));
    }
    D(0x44, 0);
    W(0x4c, m.u16(u32(rule() + 8)));
    Q(0x4f, m.u8(u32(rule() + 0x29))); Q(0x50, m.u8(u32(rule() + 0x2a))); Q(0x51, m.u8(u32(rule() + 0x7c)));
    W(0x60, m.u16(u32(c.X(t, 0x34) + 0xd2)));
    r.ebp = 0x76c;
    const year = () => m.u16(u32(t + 0x46)), day = () => m.i16(u32(t + 0x44));
    if (year() === 0x76c && day() === 0) {
      let i = i8(m.u8(u32(rule() + 0x50)) - 1);
      m.w8(u32(E + 4), i);
      if (i > -1) {
        save(R, u32(E - 0x10), 'ebx');
        c.esp = u32(E - 0x14);
        for (; i > -1; m.w8(u32(E + 4), --i)) {
          const e = c.X(u32(rule() + 0x48), 0x24, m.u32(u32(E + 4)));
          const y = m.u16(u32(e + 6)), d = m.i16(u32(e + 4));
          let on = y > year() || (y === year() && d > day());
          if (!on) {
            h('2a1f');
            r.ebx = u32(m.u32(u32(E - 4)) | 1);
            if (year() === 0x76c) no(0x007e2a30);
            m.w32(u32(E - 4), r.ebx & ~1);
          }
          if (on) cent(m, u32(t + 0x40), y, d);
        }
      }
    }
    W(0x36, year());
    W(0x34, day());
  });
  // 007e6280 (thiscall on a chain; where the thing is, whose it is; ret 8):
  // one more at its end
  def(0x007e6280, 2, 'u32', (R, t, p, own) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7bfe6);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      const some = m.u16(t) !== 0, last = u32(t + 8);
      let x = c.A(NEW, null, 0xc);
      m.w32(u32(E - 0x10), x);
      m.w32(u32(E - 4), some ? 1 : 0);
      if (x === 0) no(some ? 0x007e6314 : 0x007e62cc);
      x = c.A(0x007ced80, x, p, own);
      if (!some) { h('62ce'); m.w32(u32(t + 4), x); if (x === 0) no(0x007e62d5); } else {
        m.w32(u32(m.u32(last) + 4), x);
        if (x === 0) no(0x007e62d5);
        m.w32(u32(x + 8), m.u32(last));
      }
      m.w16(t, m.u16(t) + 1);
      m.w32(last, x);
      return m.u32(x);
    } finally { done(); }
  });
  // 007e67c0 (cdecl; a chain of fixtures, the round): the plan gets each
  def(0x007e67c0, 2, 'none', (R, _, list, round) => {
    const m = R.m, E = R.sp;
    list = u32(list); round = u32(round);
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    const r = regs(R), c = caller(R, u32(E - 0x1c), r);
    const plan = c.A(0x007ce5d0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
    r.esi = list; r.edi = round;
    m.w32(u32(E - 0x10), plan);
    const next = u32(list + 0xc);
    m.w32(next, m.u32(u32(list + 4)));
    r.ebx = lo(r.ebx, 0);
    if (m.i8(u32(round + 0x10)) > 0) {
      // the first of the matches take the hours, days and grounds set apart
      h('67fd');
      const was = r.ebp, D = u32(E - 0xc), S = u32(E - 0x20);
      save(R, u32(E - 0x1c), 'ebp');
      c.esp = S;
      for (let i = 0; i < m.i8(u32(round + 0x10)); r.ebx = lo(r.ebx, ++i)) {
        r.edi = round; r.esi = list;
        const p = r.ebp = u32(m.u32(u32(round + 0xc)) + 4 * i), node = m.u32(next);
        if (node === 0) break;                                              // untested
        const q = m.u32(node);
        m.w32(next, m.u32(u32(node + 4)));
        if (q === 0) break;                                                 // untested
        const x = r.edi = m.u32(q), d = r.esi = u32(x + 0x24);
        const e = c.A(0x00995c20, d, D, lo16(node, m.i8(u32(p + 1))));
        m.w16(u32(d + 6), m.u16(u32(e + 6))); m.w16(u32(d + 4), m.u16(u32(e + 4))); m.w8(u32(d + 8), m.u8(u32(e + 8)));
        const time = m.i16(u32(p + 2));
        m.w32(D, DATE_VT);
        let slot = 0;
        if (time >= 0x258) {
          const hour = Math.trunc(time / 100), min = time - 100 * hour;
          r.esi = u32(i8((hour - 6) << 2) + Math.trunc(min / 15));
          slot = r.esi + 1;
        }
        m.w8(u32(x + 0x2c), slot);
        c.A(0x008b41e0, m.u32(u32(E - 0x10)), x, m.u8(p));
      }
      r.edi = round; r.esi = list; r.ebp = was;
      c.esp = u32(E - 0x1c);
    }
    if (m.u32(u32(round + 0xc)) !== 0) {
      h('68c5');
      c.A(DELETE, null, m.u32(u32(round + 0xc)));
      m.w32(u32(round + 0xc), 0); m.w8(u32(round + 0x10), 0);
    }
    for (;;) {
      const node = m.u32(next);
      if (node === 0) break;
      const x = m.u32(node);
      m.w32(next, m.u32(u32(node + 4)));
      if (x === 0) break;                                                   // untested
      c.A(0x008b41e0, m.u32(u32(E - 0x10)), m.u32(x), m.u8(u32(round + 0x12)));
    }
  });
  // 007e8e20 (thiscall on a rule): its rounds by date, how far each may move
  // by the days to the next, and where the first leg is played if not said
  def(0x007e8e20, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, L = u32(t + 0x48);
    t = u32(t);
    save(R, u32(E - 0xc), 'esi', 'edi');
    const r = regs(R, { edi: t, esi: L }), c = caller(R, u32(E - 0x14), r);
    const list = () => m.u32(u32(L + 4)), n = () => m.i8(u32(L + 8));
    m.w32(u32(E - 0xc), t);
    m.w32(u32(E - 8), L);
    if (list() !== 0 && n() >= 2) { h('8e41'); c.A(QSORT, null, list(), n(), 4, 0x007e2050); }
    save(R, u32(E - 0x14), 'ebx');
    const [b0, p0] = [r.ebx, r.ebp];
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    if (n() > 0) {
      save(R, u32(E - 0x18), 'ebp');
      c.esp = u32(E - 0x1c);
      for (let i = 0; i < n(); m.w8(u32(E - 4), i)) {
        const a = c.X(L, 0x24, m.u32(u32(E - 4)));
        r.ebp = i; r.esi = a;
        if (i + 1 < n()) {
          const b = r.edi = c.X(L, 0x24, u8(i + 1));
          // more than two days apart: five; two: three; less: one
          const gap = i8(c.A(0x00975ee0, b, a)), most = gap > 2 ? 5 : gap === 2 ? 3 : 1;
          if (gap <= 2) h('8ec2');
          if (m.i8(u32(a + 0x13)) > most) m.w8(u32(a + 0x13), most);
          m.w8(u32(b + 0x13), most);
          r.edi = t;
        }
        if (m.u8(u32(a + 0x11)) === 0xff) {
          h('8efa');
          m.w8(u32(a + 0x11), i);
          if (m.u8(u32(t + 0x2b)) !== 0) no(0x007e8f38);
          r.ebp = i & 7;
          if (r.ebp === 0) { const v = c.A(RAND, RNG, 3); m.w8(u32(a + 0x11), m.u8(u32(a + 0x11)) + 2 * v - 2); }
          if (m.i8(u32(a + 0x11)) < 0) m.w8(u32(a + 0x11), 0);
        }
        r.esi = L;
        r.ebx = lo(r.ebx, ++i);
      }
    }
    r.ebx = b0; r.ebp = p0;
    c.esp = u32(E - 0x14);
    if (list() !== 0 && n() >= 2) { h('8fc5'); c.A(QSORT, null, list(), n(), 4, 0x007e2030); }
  });
  // 007e93d0 (cdecl; a record, the rounds, the sides, the table, who begins
  // at home, the stage): a fixture for each pair of each round, and the plan
  // told
  def(0x007e93d0, 6, 'none', (R, _, rec, days, sides, table, flip, stage) => {
    const m = R.m, E = R.sp, F = frame(R, E), L = u32(E - 0x1c), done = seh(R, E, 0x00a7c168);
    [rec, days, sides, table, stage] = [rec, days, sides, table, stage].map(u32);
    try {
      save(R, u32(E - 0x40), 'ebp', 'esi', 'edi');
      const r = regs(R), c = caller(R, u32(E - 0x4c), r), was = r.ebx;
      const plan = c.A(0x00428120, null);
      r.ebp = 0; r.edi = 0;
      F.w(0x20, plan); F.w(0x18, 0); F.w(0x14, 0); F.w(0x10, 0); F.s(0x1c, 0);
      r.esi = stage;
      F.w(4, 0);
      if (stage === 0 || m.u32(u32(stage + 0x24)) === 0) no(0x007e9425);
      const rule = m.u32(u32(stage + 0x24));
      F.b(0x3d, m.u8(u32(rule + 0x45)));
      c.A(0x007e8e20, rule);
      const rounds = () => m.i8(u32(days + 8));
      save(R, u32(E - 0x4c), 'ebx');
      c.esp = u32(E - 0x50);
      F.b(0x34, 0);
      if (rounds() > 0) {
        r.edi = table;
        const flag = u8(flip) !== 0;
        for (let i = 0; i < rounds();) {
          const day = c.X(days, 0x24, F.d(0x34)), last = i8(m.u8(u32(table + 4)) - 1);
          r.ebp = day;
          F.w(0x24, day); F.w(0x2c, i);
          const col = i8((i + 1) % last) || last;
          F.b(0x30, col);
          r.esi = rec;
          m.w8(u32(rec + 0x4a), i);
          r.ebx = u32(i + 4);
          if (i + 4 > rounds() && m.u8(u32(rec + 0x4f)) === 2) { h('94a5'); m.w8(u32(rec + 0x4f), 4); }
          c.A(0x007e9370, L);
          m.w16(u32(rec + 0x2a), m.u16(u32(day + 6)));
          m.w16(u32(rec + 0x28), m.u16(u32(day + 4)));
          m.w8(u32(rec + 0x2c), m.u8(u32(day + 8)));
          const n = () => m.i16(u32(sides + 8));
          r.ebx = lo(r.ebx, 1);
          F.b(0x38, 1);
          if (n() >= 1) r.esi = F.d(0x30);
          for (let k = 1; k <= n(); F.b(0x38, k)) {
            r.ebp = F.d(0x38);
            const cell = x => c.A(0x008b61e0, table, x, F.d(0x30));
            const bl = v => { r.ebx = lo(r.ebx, v); };
            if (m.u8(cell(r.ebp)) !== 0) {
              const p = c.A(NEW, null, 0x64);
              if (p === 0) no(0x007e9517);
              F.w(0x3c, c.A(0x007e66e0, p, rec));
              const odd = (Math.trunc(i / last) & 1) !== 0;
              const v = m.i8(cell(r.ebp));
              let home, away, other;
              if (v > 0) {
                bl(k - 1);
                if (odd !== flag) {                                         // the row's side is the second
                  h('mA');
                  away = k - 1; F.b(0x3e, away);
                  home = i8(m.u8(cell(r.ebp)) - 1); bl(home);
                  other = u8(home + 1);
                } else {
                  h('mB');
                  home = k - 1;
                  const w = m.i8(cell(r.ebp));
                  away = i8(w - 1); F.b(0x3e, away);
                  other = u32(w);
                }
              } else if (odd === flag) {
                h('mC');
                home = i8(-1 - m.u8(cell(r.ebp))); bl(home);
                away = k - 1; F.b(0x3e, away);
                other = u8(home + 1);
              } else {
                h('mD');
                away = i8(-1 - m.u8(cell(r.ebp))); F.b(0x3e, away);
                home = k - 1; bl(home);
                other = u8(away + 1);
              }
              m.w8(cell(other), 0);
              // one of them is nobody: no match
              const drop = () => {
                const x = F.d(0x3c);
                h('979f');
                if (x !== 0) {
                  m.w32(u32(x + 0x30), NODATE); m.w32(x, 0x00ae4b00); m.w32(u32(x + 0x24), NODATE);
                  c.A(DELETE, null, x);
                }
                bl(++k);
              };
              if (home < 0 || away < 0) { drop(); continue; }
              r.ebp = sides;
              if (home > n() - 1 || away > n() - 1) {
                r.ebp = 0;
                if (stage !== 0 && (m.u8(u32(m.u32(u32(stage + 0x24)) + 0xc)) & 0x40) !== 0) no(0x007e971e);
                drop();
                continue;
              }
              r.eax = stage;
              if (c.X(m.u32(u32(stage + 0x18)), 0x64) !== 0) no(0x007e9674);
              const f = () => F.d(0x3c);
              m.w32(u32(f() + 0x10), c.X(sides, 0x24, lo16(r.eax, home)));
              m.w32(u32(f() + 0x18), c.X(sides, 0x24, lo16(r.eax, away)));
              c.A(0x007e6280, L, u32(E - 0x3c), 1);
            }
            bl(++k);
          }
          r.ebp = day;
          c.A(0x007e67c0, null, L, day);
          // the last rounds of a league of a country: all at one time, when
          // the day is a Saturday or a Sunday
          if (c.x(c.X(stage, 0x34), 0x30) !== 0 && m.i8(u32(day + 0x11)) < rounds() - i8(m.u8(u32(E - 0x3d)))) {
            h('9821');
            const wd = r.ebx = c.A(0x00976090, day);
            if ((wd & 0xffff) === 7 || (wd & 0xffff) === 1) {
              h('9836');
              for (let q = F.d(0x18); q !== 0;) {
                const x = m.u32(q);
                q = r.esi = m.u32(u32(q + 4));
                F.w(0x10, q);
                if (x === 0) break;                                         // untested
                c.A(0x007b4400, m.u32(x), wd);
              }
            }
          }
          let node = r.esi = F.d(0x18);
          F.w(0x10, node);
          while (node !== 0) {
            const x = m.u32(node);
            node = r.esi = m.u32(u32(node + 4));
            F.w(0x10, node);
            if (x === 0) break;                                             // untested
            if (c.a(0x007da4a0, F.d(0x20), m.u32(x), m.u8(u32(day + 0x13))) === 0) no(0x007e988a);
          }
          F.b(0x34, ++i);
        }
        r.esi = stage;
        r.edi = F.d(0x18);
        r.ebp = 0;
      }
      r.ebx = m.u32(0x00ab51ec);
      if (m.u32(u32(days + 4)) !== 0 && rounds() >= 2) c.A(QSORT, null, m.u32(u32(days + 4)), rounds(), 4, 0x007e2050);
      if (m.u32(u32(stage + 0x34)) !== 0) no(0x007e98e3);
      F.w(4, NONE);
      r.ebx = was;
      for (let node = F.d(0x18); node !== 0;) {
        r.edi = node;
        const next = r.esi = m.u32(u32(node + 4));
        c.esp = u32(E - 0x4c);
        c.A(DELETE, null, m.u32(node));
        c.esp = u32(E - 0x50);
        c.A(DELETE, null, node);
        F.w(0x18, next);
        node = next;
      }
    } finally { done(); }
  });
  // 007e6550 (thiscall on a stage): each side's row in the table of the
  // stage emptied, with room for its matches and for the others
  def(0x007e6550, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x18), r), rule = () => m.u32(u32(t + 0x24)), n = () => m.i8(u32(rule() + 0xb));
    if (m.u8(u32(rule() + 0xe)) === 0xff) { h('6560'); m.w8(u32(rule() + 0xe), (n() - 1) * m.i8(u32(rule() + 0xa))); }
    r.ebx = 0;
    m.w8(u32(E - 5), 0);
    if (n() <= 0) return;                                                   // untested
    save(R, u32(E - 0x10), 'ebp', 'esi');
    for (let i = 0; i < n(); m.w8(u32(E - 5), ++i)) {
      const x = r.esi = u32(m.u32(u32(t + 0x1c)) + 0x48 * i);
      m.w8(u32(x + 4), i);
      m.w32(u32(x + 8), c.A(NEW, null, u32(m.i8(u32(rule() + 0xe)))));
      for (const o of [0x10, 0x20, 0x30]) {
        m.w32(u32(x + o), 0);
        for (let k = 4; k <= 8; k++) m.w8(u32(x + o + k), 0);
        for (const k of [0xa, 0xc, 0xe]) m.w16(u32(x + o + k), 0);
      }
      m.w8(u32(x + 0x40), 0); m.w8(u32(x + 0x41), 0xff); m.w16(u32(x + 0x44), 0); m.w8(u32(x + 0x42), 0);
      m.w8(u32(x + 0x43), n() - 1);
      const q = r.ebp = rule();
      m.w8(u32(E - 4), 0);
      if (m.i8(u32(q + 0x24)) <= 0) continue;                               // untested
      let met = false;
      for (let j = 0; j < m.i8(u32(q + 0x24)); m.w8(u32(E - 4), ++j)) if (c.x(u32(q + 0x1c), 0x24, m.u32(u32(E - 4))) === 3) { met = true; break; }
      if (!met) { h('6647'); continue; }
      m.w32(u32(x + 0xc), c.A(NEW, null, u32((n() - 1) << 4)));
      for (let k = 0; k < n() - 1; k++) {
        const y = u32(m.u32(u32(x + 0xc)) + 0x10 * k);
        m.w32(y, 0);
        for (let j = 4; j <= 8; j++) m.w8(u32(y + j), 0);
        for (const j of [0xa, 0xc, 0xe]) m.w16(u32(y + j), 0);
      }
    }
  });
  // 007ed030 (thiscall; a number, the sides, whose it is; ret 0xc): a stage
  // in which all meet
  def(0x007ed030, 3, 'u32', (R, t, kind, sides, own) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7c434);
    t = u32(t); sides = u32(sides);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { eax: own, esi: t }), c = caller(R, u32(E - 0x20), r);
      c.A(0x007f16b0, t, kind, own);
      r.ebx = 0;
      m.w32(t, 0x00ae5e6c);
      m.w32(u32(E - 4), 0);
      m.w32(u32(t + 0x34), 0); m.w16(u32(t + 0x38), 0); m.w16(u32(t + 0x3c), 0); m.w32(u32(t + 0x30), 0x00ae5c8c);
      m.w32(u32(t + 0x40), NODATE); cent(m, u32(t + 0x40), 0x76c, 0);
      m.w32(u32(t + 0x48), 0x00ae4f44); m.w32(u32(t + 0x4c), 0); m.w8(u32(t + 0x50), 0);
      r.ebp = sides;
      m.w32(u32(t + 0x24), 0); m.w16(u32(t + 0x2c), 0xffff); m.w16(u32(t + 0x2e), 0); m.w8(u32(t + 0x29), 0);
      const n = r.edi = u32(m.i8(u32(sides + 8)));
      m.w8(u32(t + 0x20), n);
      m.w8(u32(E - 4), 3);
      const p = c.A(NEW, null, u32(0x48 * n + 4));
      m.w32(u32(E + 4), p);
      m.w8(u32(E - 4), 4);
      if (p === 0) no(0x007ed102);
      m.w32(p, n);
      const rows = u32(p + 4);
      m.w32(u32(E + 0xc), rows);
      c.A(0x00a400ac, null, rows, 0x48, n, 0x007e1450, 0x007e14c0);
      m.w32(u32(t + 0x1c), rows);
      m.w8(u32(E - 4), 3);
      r.edi = 0;
      for (let i = 0; i < m.i16(u32(sides + 8)); r.edi = ++i) m.w32(u32(m.u32(u32(t + 0x1c)) + 0x48 * i), c.X(sides, 0x24, i));
      return t;
    } finally { done(); }
  });
  // 007ed3e0 (thiscall on a stage; not read here; ret 4): has its
  // competition an order of its own (none recorded)
  def(0x007ed3e0, 1, 'u8', (R, t, v) => {
    const m = R.m, E = R.sp, F = frame(R, E), L = u32(E - 0x12e4), done = seh(R, E, 0x00a7c4e1);
    t = u32(t);
    try {
      F.w(0x10, 0x007ed3ff); F.w(0x14, t);                                  // 00a40180
      save(R, u32(E - 0x12f0), 'ebx', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x12f8), r);
      F.w(0x12cc, c.A(0x00428120, null));
      r.ebx = 0;
      F.w(0x12e0, 0); F.w(0x12dc, 0); F.w(0x12d8, 0);
      m.w32(L, 0x00c26fbc);
      F.w(0x12d4, t); F.w(0x12d0, v);
      F.w(4, 0);
      c.X(c.X(t, 0x34), 0xb0, t, L);
      if (F.d(0x12dc) !== 0) {
        // the matches as the competition gives them, by date
        h('d459');
        const S = u32(E - 0x12f8), D = u32(S + 8), REG = u32(S + 0x30), n = () => m.i32(u32(E - 0x12dc));
        c.A(0x008c4360, REG);
        m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0); m.w32(D, 0x00add61c); m.w8(u32(D + 8), 0);
        m.w8(u32(E - 4), 2);
        const p = F.d(0x12e0);
        if (p !== 0 && n() >= 2) c.A(QSORT, null, p, n(), 4, 0x007b2210);
        save(R, S, 'ebp');
        c.esp = u32(S - 4);
        const wasP = r.ebp, wasS = r.esi;
        r.ebp = 0;
        if (n() > 0) {
          save(R, u32(S - 4), 'esi');
          c.esp = u32(S - 8);
          for (let i = 0; i < n(); r.ebp = ++i) {
            const o = r.esi = c.X(L, 0x24, i);
            c.A(0x0073d1d0, L, 0, i, 0);
            if (m.u8(u32(D + 8)) !== m.u8(u32(o + 0x2c)) || m.u16(u32(D + 4)) !== m.u16(u32(o + 0x28)) || m.u16(u32(D + 6)) !== m.u16(u32(o + 0x2a))) {
              h('d4ee');
              c.X(t, 0x70, 0, 0, 0, 0);
              m.w16(u32(D + 6), m.u16(u32(o + 0x2a))); m.w16(u32(D + 4), m.u16(u32(o + 0x28))); m.w8(u32(D + 8), m.u8(u32(o + 0x2c)));
            }
            if (m.u32(u32(o + 0x18)) === 0) {
              // no second side: only its day goes into the stage's list +0x30
              h('d546');                                                    // untested
              const q = c.A(NEW, null, 0x14);
              if (q === 0) continue;
              m.w32(u32(q + 4), 0x00add61c);
              m.w32(q, m.u32(u32(o + 0x10)));
              m.w16(u32(q + 0xa), m.u16(u32(o + 0x2a))); m.w16(u32(q + 8), m.u16(u32(o + 0x28))); m.w8(u32(q + 0xc), m.u8(u32(o + 0x2c)));
              m.w8(u32(q + 0x10), m.u8(u32(o + 0x4a)));
              c.X(u32(t + 0x30), 4, q);
              continue;
            }
            c.A(0x007da4a0, F.d(0x12cc), o, 3);
            if (c.x(o, 0) === 0) continue;
            h('d52d');
            c.A(0x007b1af0, u32(S + 0x34), o);
            c.X(m.u32(u32(t + 0x18)), 0x18, REG);
          }
          r.esi = wasS;
          c.esp = u32(S - 4);
        }
        c.X(t, 0x70, 0, 0, 0, 0);
        m.w8(u32(E - 4), 0);
        c.A(0x008c3660, REG);
        F.w(4, NONE);
        c.A(0x007ecef0, L);
        r.ebp = wasP;
        return 1;
      }
      F.w(4, NONE);
      c.A(0x007ecef0, L);
      return lo(r.eax, 0);
    } finally { done(); }
  });
  // 007ed610 (thiscall on a stage): its fixtures made
  def(0x007ed610, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = frame(R, E), REC = u32(E - 0x70), L = u32(E - 0x80), done = seh(R, E, 0x00a7c500);
    t = u32(t);
    try {
      save(R, u32(E - 0x84), 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x8c), r);
      c.A(0x007b24f0, REC);
      r.edi = 0;
      F.w(4, 0);
      F.w(0x7c, 0); F.s(0x78, 0); F.w(0x80, 0x00af7590); F.s(0x74, 0);
      const rule = () => m.u32(u32(t + 0x24));
      F.b(4, 1);
      const how = m.i8(u32(rule() + 0x46));
      if (how === 0) no(0x007ed690);
      if (how === 1) no(0x007ed689);
      if (how === 2) {
        const k = m.i8(u32(t + 8));
        if (k < 0) no(0x007ed678);
        F.b(0x84, (k & 1) === 0 ? 1 : 0);
      }
      c.A(0x007e8e20, rule());
      if (c.a(0x007ed3e0, t, 0) !== 0) { h('d6a6'); c.A(0x004fd420, L); return; }
      save(R, u32(E - 0x8c), 'ebp');
      c.esp = u32(E - 0x90);
      const table = r.ebp = c.A(0x007e0960, t);
      if (table === 0) no(0x007ed6d1);
      save(R, u32(E - 0x90), 'ebx');
      c.esp = u32(E - 0x94);
      const was = r.ebx;
      c.A(0x007e2ba0, t);
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i < m.i8(u32(t + 0x20)); r.ebx = lo(r.ebx, ++i)) {
        const club = m.u32(u32(m.u32(u32(t + 0x1c)) + 0x48 * i));
        if (club === 0) continue;                                           // untested
        const x = r.edi = m.u8(0x00d54f74) !== 0 ? club : 0;
        const cap = F.sw(0x74);
        if (F.sw(0x78) === cap) {
          F.s(0x74, cap + 0x1e);
          F.w(0x7c, c.A(REALLOC, POOL, F.d(0x7c), 4 * i16(cap + 0x1e)));
        }
        m.w32(u32(F.d(0x7c) + 4 * F.sw(0x78)), x);
        F.s(0x78, F.sw(0x78) + 1);
        r.edi = 0;
      }
      if (m.u8(u32(c.X(t, 0x34) + 0x8d)) === 8) { h('d77a'); F.b(0x84, (F.d(0x84) & 0xff) === 0 ? 1 : 0); }
      r.ebx = was;
      c.esp = u32(E - 0x90);
      c.A(0x007e2900, t, REC);
      const days = () => u32(rule() + 0x48);
      if (m.u8(u32(rule() + 0x50)) !== 0 && m.u8(u32(c.X(days(), 0x24, 0) + 0x12)) !== 1) { h('d7ad'); m.w8(u32(rule() + 0xd), m.u8(u32(rule() + 0xd)) | 4); }
      c.A(0x007e93d0, null, REC, days(), L, table, F.d(0x84), t);
      c.A(0x008b6210, table);
      c.A(DELETE, null, table);
      const D = r.esi = days(), n = m.i8(u32(D + 8));
      if (m.u32(u32(D + 4)) !== 0 && n >= 2) c.A(QSORT, null, m.u32(u32(D + 4)), n, 4, 0x007e2050);
      r.esi = m.u32(0x00ab51dc);
      F.w(0x80, 0x00af7590);
      if (F.d(0x7c) !== 0) { c.A(FREE, null, F.d(0x7c)); F.w(0x7c, 0); }
      F.s(0x78, 0); F.s(0x74, 0);
      F.w(0x80, LIST_VT);
    } finally { done(); }
  });
  // 007ed960 (thiscall on a stage): it begins: rows, fixtures, and its first
  // day gone by already?
  def(0x007ed960, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = frame(R, E), done = seh(R, E, 0x00a7c518);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x2c), r);
      F.s(0x1e, 0x76c); F.s(0x20, 0); F.w(0x24, 0x00add61c); F.b(0x1c, 0);
      F.w(4, 0);
      F.w(0x28, lo16(m.u32(u32(E - 0xc)), m.i8(u32(t + 0x20))));
      let rule = m.u32(u32(t + 0x24));
      if (rule === 0) {
        h('d9ae');
        const comp = c.X(t, 0x34);
        rule = c.X(comp, 0x80, m.u8(u32(t + 8)), u32(E - 0x28));
        m.w32(u32(t + 0x24), rule);
      }
      c.A(0x007e6550, t);
      if (m.u8(u32(rule + 0x28)) !== 0) {
        save(R, u32(E - 0x2c), 'edi');
        c.esp = u32(E - 0x30);
        const was = r.edi;
        c.A(0x007ed610, t);
        const first = c.under([u32(E - 0x18), 0x15], () => c.X(u32(m.u32(u32(t + 0x24)) + 0x48), 0x24, 0));
        const d = c.A(0x00995b80, first, u32(E - 0x18), 0x15);
        const y = m.u16(u32(d + 6)), day = m.u16(u32(d + 4)), at_ = m.i8(u32(d + 8));
        r.edi = lo16(r.edi, m.u16(DATE + 6));
        F.s(0x1e, y); F.s(0x20, day); F.b(0x1c, at_);
        const now = [m.u16(DATE + 6), m.i16(DATE + 4), m.i8(DATE + 8)], then = [y, i16(day), at_];
        const k = now.findIndex((v, i) => v !== then[i]);
        if (k >= 0 && now[k] < then[k]) { h('da42'); m.w16(u32(t + 0x2c), day); } else c.A(0x007eba30, t);
        r.edi = was;
        c.esp = u32(E - 0x2c);
      }
      m.w8(u32(t + 0x2a), 1);
      c.X(t, 0x70, 0, 0, 0, 0);
    } finally { done(); }
  });
  // 0081dbe0 (thiscall; a kind, the sides, their pots; ret 0xc): a draw
  def(0x0081dbe0, 3, 'u32', (R, t, kind, sides, pots) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7e7f3);
    t = u32(t); sides = u32(sides);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { eax: kind, ebx: 0, esi: t }), c = caller(R, u32(E - 0x20), r);
      c.A(0x007f16b0, t, kind, 0);
      m.w32(t, 0x00c2907c);
      m.w32(u32(E - 4), 0);
      m.w32(u32(t + 0x2c), 0); m.w8(u32(t + 0x30), 0); m.w32(u32(t + 0x28), 0x00c28fec);
      r.ebp = sides;
      m.w32(u32(t + 0x1c), 0);
      const n = r.edi = u32(m.i16(u32(sides + 8)));
      m.w8(u32(E - 4), 1);
      m.w16(u32(t + 0x24), n);
      const p = c.A(NEW, null, u32(12 * n + 4));
      if (p === 0) no(0x0081dc70);
      r.ebx = u32(p + 4);
      m.w32(p, n);
      c.A(0x00a400ac, null, u32(p + 4), 0xc, n, 0x00818ca0, 0x0081afc0);
      r.ebx = 0; r.edi = 0;
      m.w32(u32(t + 0x20), u32(p + 4));
      for (let i = 0; i < m.i16(u32(t + 0x24)); r.edi = ++i) m.w32(u32(m.u32(u32(t + 0x20)) + 12 * i + 4), c.X(sides, 0x24, i));
      if (u32(pots) !== 0) {
        h('dca5');
        for (let i = 0; i < m.i16(u32(t + 0x24)); i++) m.w8(u32(m.u32(u32(t + 0x20)) + 12 * i + 8), m.u8(u32(pots + i)));
      }
      return t;
    } finally { done(); }
  });
  // ---- what is told of it -----------------------------------------------------------------------------

  // 0064bcd0 (thiscall): the message of a group's sides given back
  def(0x0064bcd0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(t, 0x00bfaf94); m.w32(u32(t + 4), 0x00bfaf84); m.w32(u32(t + 0x30), NODATE); m.w32(u32(t + 0x24), 0x00aca3f8);
    const p = m.u32(u32(t + 0x28));
    if (p !== 0) { caller(R, u32(E - 4), regs(R, { eax: p, esi: t })).A(FREE, null, p); m.w32(u32(t + 0x28), 0); }
    m.w8(u32(t + 0x2c), 0);
    m.w32(u32(t + 0xc), NODATE); m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, 0x00ab534c);
  });
  // 00551b80 (thiscall on the same; the file; ret 4): written
  def(0x00551b80, 1, 'u8', (R, t, file) => {
    const m = R.m, E = R.sp, CLUB = 0x007388a0;
    t = u32(t); file = u32(file);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: file }), c = caller(R, u32(E - 8), r);
    const f = o => m.u32(u32(t + o)), n = () => m.i8(u32(t + 0x2c));
    if (c.a(CLUB, WORLD, f(0x20), file, 0, 0) === 0 || c.x(u32(t + 0x30), 0xc, file) === 0 || c.a(0x00738360, WORLD, f(0x38), file) === 0
      || c.a(0x00548270, WORLD, f(0x3c), file) === 0 || c.a(0x00548270, WORLD, f(0x40), file) === 0) no(0x00551bfd);
    m.w8(u32(E + 4), n());
    if (c.a(0x00974400, file, m.u32(u32(E + 4))) === 0) no(0x00551bfd);
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 4), 0);
    r.ebp = u32(t + 0x24);
    for (let i = 0; i < n(); m.w8(u32(E + 4), i)) {
      const x = c.under([file, 0, 0], () => c.X(u32(t + 0x24), 0x24, m.u32(u32(E + 4))));
      if (c.a(CLUB, WORLD, x, file, 0, 0) === 0) no(0x00551c4d);
      r.ebx = lo(r.ebx, ++i);
    }
    return lo(r.eax, 1);
  });
  // 00466f40 (thiscall; where to, the file, a list; ret 0xc): a place and a
  // number read: the entry at the place when it has the number, else the one
  // that has
  def(0x00466f40, 3, 'u8', (R, t, out, file, list) => {
    const m = R.m, E = R.sp;
    out = u32(out); file = u32(file); list = u32(list);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { eax: u32(E + 4), ebx: u32(t), esi: file, edi: out }), c = caller(R, u32(E - 0xc), r);
    m.w32(out, 0);
    if (c.a(0x009741b0, file, u32(E + 4)) === 0) no(0x00466ff4);
    if (m.i16(u32(E + 4)) === -1) return 1;
    if (c.a(0x00974210, file, u32(E + 8)) === 0) no(0x00466ff4);
    const i = m.i16(u32(E + 4));
    if (i < 0) no(0x00466ff4);
    r.esi = list;
    if (i < m.i32(u32(list + 0x14))) no(0x00466f9b);
    const all = m.u32(list);
    if (i >= m.i32(u32(all + 8))) no(0x00466fcf);
    const e = c.X(all, 0x24, i);
    m.w32(out, e);
    if (e === 0) no(0x00466ff4);
    if (c.X(e, 8) !== m.u32(u32(E + 8))) no(0x00466fe6);
    const v = c.A(0x00404730, list, i);
    m.w32(out, v);
    return lo(v, v !== 0 ? 1 : 0);
  });
  // 0054f200 (thiscall on a message; ret 4): what a season's prizes and
  // aims are for the club it is to
  def(0x0054f200, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r), b = o => m.u8(u32(t + o)), club = () => c.A(0x0074d2e0, m.u32(u32(t + 0x20)));
    const all = r.edi = c.A(0x007ce600, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
    const one = [b(0x29), b(0x2a), b(0x2c), 0, u32(t + 0x30)];
    c.A(0x007dcbb0, all, c.under(one, club), ...one);
    const two = [b(0x40), b(0x2c)];
    c.A(0x007dd6b0, all, c.under(two, club), ...two);
    m.w8(u32(t + 0x1e), b(0x1e) | 8);
    m.w8(u32(t + 0x1c), 0xff);
    m.w8(u32(t + 0x1d), 2);
    return lo(r.eax, 1);
  });
  // the message of a cup won (0x3c bytes): 0061e530 its constructor;
  // 0057fcf0 its club, competition, manager, four bytes, a word, and the
  // club's ground (ret 0x20); 0057fd70 (thiscall; a stream; ret 4) written
  def(0x0061e530, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, E - 4, regs(R, { esi: t })).A(0x0074b770, t);
    for (const o of [0x20, 0x30, 0x31, 0x32, 0x33]) m.w8(u32(t + o), 0);
    for (const o of [0x24, 0x28, 0x2c, 0x38]) m.w32(u32(t + o), 0);
    m.w16(u32(t + 0x34), 0);
    m.w32(t, 0x00bf5104);
    m.w32(u32(t + 4), 0x00bf50f8);
    return t;
  });
  def(0x0057fcf0, 8, 'u32', (R, t, club, comp, who, b0, b1, b2, b3, w) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    m.w32(u32(t + 0x28), comp);
    m.w32(u32(t + 0x2c), who);
    [b0, b1, b2, b3].forEach((v, i) => m.w8(u32(t + 0x30 + i), v));
    m.w32(u32(t + 0x24), club);
    m.w16(u32(t + 0x34), w);
    if (club !== 0 && c.A(0x0074d2e0, club) !== 0 && c.A(0x0074f9c0, club) !== 0) m.w32(u32(t + 0x38), c.A(0x0074f9c0, club));
    if (m.u32(u32(t + 0x38)) === 0) { h('fd58'); m.w32(u32(t + 0x38), c.A(0x00547fb0, m.u32(0x00d54f20), 0x00023e56)); }   // untested
    return m.u32(u32(t + 0x38));
  });
  def(0x0057fd70, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); F = u32(F);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: F }), c = caller(R, E - 8, r), g = o => m.u32(u32(t + o));
    c.A(0x007388a0, DB, g(0x24), F, 0, 0);
    c.A(0x00738360, DB, g(0x28), F);
    c.A(0x0072c4d0, DB, g(0x2c), F, 0);
    for (let i = 0; i < 4; i++) c.A(0x00974400, F, m.u8(u32(t + 0x30 + i)));
    c.A(0x00974410, F, m.u16(u32(t + 0x34)));
    if (m.u8(u32(F + 8)) !== 0) no(0x0057fe0a);
    r.esi = g(0x38);
    c.A(0x00414530, DB, r.esi, F);
    return lo(r.eax, 1);
  });
  // 00651ce0 (thiscall on a list of eight-byte entries; a place; ret 4)
  def(0x00651ce0, 1, 'u32', (R, t, i) => {
    const m = R.m;
    if (i32(i) < 0 || i32(i) >= m.i32(u32(t + 8))) no(0x00651cf6);
    return u32(m.u32(u32(t + 4)) + 8 * i32(i));
  });
  // 00651f90 (thiscall on the news; who tells it; ret 4): a man's words not
  // used yet, from a random place among his: the first of one no lower than
  // he is, else the last seen, else one of nobody's
  def(0x00651f90, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp, F = frame(R, E), T = u32(t + 0x20);
    who = u32(who);
    save(R, u32(E - 0x10), 'edi');
    F.w(0x10, 0); F.w(0xc, 0);
    const own = who === 0 ? 0 : m.u32(u32(who + 0x4c));
    if (own === 0) return 0;                                                // untested
    save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi');
    const lang = m.u32(u32(own + 8));
    const r = regs(R, { ebx: lang, edi: 0, esi: T }), c = caller(R, u32(E - 0x20), r);
    const part = () => m.u32(c.X(T, 0x20, lang));
    const n = m.i32(u32(part() + 0x18));
    r.ebp = u32(n);
    const has = i => c.X(u32(part() + 0x10), 0x20, i);
    let k = 0;
    for (; k < n && m.u32(u32(has(k) + 4)) !== who; r.edi = ++k) F.w(0x10, F.d(0x10) + m.i16(has(k)));
    if (k >= n) return 0;                                                   // untested
    const len = m.i16(has(k)), from = i32(F.d(0x10)), end = i32(from + len);
    F.w(8, end);
    const low = Math.min(from, end);
    r.edi = u32(low);
    const start = i32(c.A(RAND, RNG, u32(Math.max(from, end) - low)) + low);
    F.w(4, start);
    let i = start;
    r.ebp = u32(i);
    do {
      const e = r.edi = m.u32(c.X(u32(part() + 0x20), 0x20, i));
      if (e !== 0 && m.u32(e) !== 0 && m.u8(u32(e + 4)) === 0) {
        const x = c.A(0x00797ff0, m.u32(e));
        if (x !== 0 && m.i16(u32(x + 0x60)) >= m.i16(u32(who + 0x60))) { h('2117'); return e; }
        h('20ae');
        F.w(0xc, e);
      }
      if (++i >= end) i = from;
      r.ebp = u32(i);
    } while (i !== start);
    if (F.d(0xc) !== 0) { h('210d'); return F.d(0xc); }
    const all = m.i32(u32(part() + 0x28));
    r.ebp = u32(all);
    for (i = end; r.edi = u32(i), i < all; i++) {
      const e = m.u32(c.X(u32(part() + 0x20), 0x20, i));
      if (e !== 0 && m.u8(u32(e + 4)) === 0) { h('210d:b'); return e; }
    }
    return 0;
  });
  // 007b4ae0 (thiscall on a competition; a side, an amount, a mark, the
  // draw; ret 0x10): the side gets its money and is told
  def(0x007b4ae0, 4, 'none', (R, t, side, sum, how, draw) => {
    const m = R.m, E = R.sp, L = u32(E - 0x54), done = seh(R, E, 0x00a79b88);
    t = u32(t); side = u32(side);
    try {
      save(R, u32(E - 0x58), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x68), r);
      c.A(0x0074b770, L);
      r.ebx = 0;
      for (const [o, v] of [[0, 0x00bf9724], [4, 0x00bf9718], [0x28, 0x00ae0f88], [0x2c, 0x00ae0f78], [0x30, NONE], [0x34, 0], [0x38, 0], [0x3c, 0],
        [0x20, 0], [0x24, 0]]) m.w32(u32(L + o), v);
      m.w32(u32(E - 4), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(E - 0x58), news);
      const prize = u8(how) === 0 || u8(how) === 8;                         // which book it goes into
      if (prize) h('4b86');
      r.esi = side;
      const money = m.u32(u32(c.A(0x0074d2e0, side) + 0xd0));
      r.edi = u32(sum);
      c.X(money, prize ? 0x88 : 0x7c, sum);
      c.A(0x0054f3f0, L, side, sum, t, draw, how, 0);
      c.A(0x0064fd50, news, L, side, 0);
    } finally { done(); }
  });
  // 007b8520 (thiscall on a round; four marks; ret 0x10): its first group
  // asked, when it is of a kind
  def(0x007b8520, 4, 'u8', (R, t, a, b, d, e) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r), x = m.u32(u32(t + 0x48));
    if (x === 0 || c.X(x, 8) !== 3 || m.u8(u32(t + 0x78)) === 0 || c.x(t, 0x30) === 0 || c.x(t, 0x20) !== 0) no(0x007b8575);
    if (m.i8(u32(t + 0x78)) <= 0) no(0x007b8569);
    const g = c.X(u32(t + 0x70), 0x24, 0);
    r.esi = (R.regs || {}).esi;
    c.esp = E;
    return u32(C(R, E, r, 0x007ec360, g, a, b, d, e));
  });
  // 007baf40, 008b56b0 (thiscall): the text of a competition's background,
  // given back and made
  def(0x007baf40, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a79ec8);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      const c = caller(R, u32(E - 0x1c), regs(R, { ebx: 0, esi: t, edi: m.u32(0x00ab51dc) }));
      m.w32(u32(E - 4), 0);
      m.w32(u32(t + 0x30), 0x00c0d8ec);
      if (m.u32(u32(t + 0x34)) !== 0) { h('af79'); c.A(FREE, null, m.u32(u32(t + 0x34))); m.w32(u32(t + 0x34), 0); }
      m.w8(u32(t + 0x38), 0); m.w8(u32(t + 0x3c), 0);
      m.w32(u32(t + 0x30), 0x00c0c718);
      c.A(0x00986400, u32(t + 0x1c));
      m.w32(u32(E - 4), NONE);
      m.w32(t, 0x00bfcfcc);
      c.A(0x0097acb0, u32(t + 8));
    } finally { done(); }
  });
  def(0x008b56b0, 1, 'u32', (R, t, comp) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a861e8);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi');
      const c = caller(R, u32(E - 0x18), regs(R, { ebx: 0, esi: t }));
      m.w32(t, 0x00bfcfcc);
      m.w32(u32(t + 4), 0);
      c.A(0x0097ac30, u32(t + 8));
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00c411ac);
      c.A(0x00986410, u32(t + 0x1c));
      m.w32(u32(t + 0x34), 0); m.w8(u32(t + 0x38), 0); m.w8(u32(t + 0x3c), 0); m.w32(u32(t + 0x30), 0x00c0d8ec);
      m.w32(u32(t + 0x40), comp);
      m.w32(u32(t + 0x18), 0); m.w8(u32(t + 0x14), 0); m.w16(u32(t + 0x16), 0); m.w8(u32(t + 0x15), 0xff);
      m.w32(u32(t + 0x44), 1);
      return t;
    } finally { done(); }
  });
  // 0097ef40 (thiscall on a file's name; a text; ret 4): made of it
  def(0x0097ef40, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a88373);
    t = u32(t);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      m.w32(u32(E - 0x10), t);
      c.A(0x0097abc0, u32(t + 4));
      m.w32(u32(E - 4), 1);
      m.w32(t, 0x00c45cd4);
      m.w32(u32(t + 8), 0);
      c.A(0x0097d840, t, s);
      return t;
    } finally { done(); }
  });
  // 008b5760 (thiscall on the text; ret 4): the files there are for the
  // competition; none has its name: not looked for again
  def(0x008b5760, 1, 'u8', (R, t, file) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a86261), at_ = o => u32(E - o);
    t = u32(t);
    try {
      save(R, u32(E - 0xac), 'ebx', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xb8), r);
      const DIR = at_(0x8c), NAME = at_(0xa8), LIST = at_(0x9c), A = at_(0x80), B_ = at_(0x74), C_ = at_(0x54), D = at_(0x60);
      const st = v => m.w8(at_(4), v), gone = p => c.A(0x0097acb0, p), comp = m.u32(u32(t + 0x40)), len = p => m.u16(u32(m.u32(u32(p + 4)) + 4));
      c.A(0x009800e0, DIR, 0x00eee4cc);
      r.ebx = 0;
      m.w32(at_(4), 0);
      c.A(0x0097ac30, NAME);
      for (const o of [0x98, 0x94, 0x90]) m.w32(at_(o), 0);
      m.w32(LIST, 0x00adda04);
      st(2);
      if (m.u8(u32(comp + 0xd6)) !== 0) {
        c.A(0x00981770, at_(0x48), 0x00c411dc);
        st(3);
        const there = c.a(0x0097f940, DIR, at_(0x48));
        m.w8(at_(0xa9), there === 0 ? 1 : 0);
        st(2);
        if (there === 0) no(0x008b5803);
        const s = c.A(0x008b4d40, comp, A);
        st(4);
        c.A(0x0097ab00, NAME, s);
        st(2);
        gone(A);
        if (len(NAME) !== 0) { h('59e5'); return open(); }
        c.A(0x0097ac30, A);
        st(5);
        const n = r.edi = c.A(0x0097ef40, B_, c.X(comp, 8));
        st(6);
        c.A(0x0097cd70, C_, 0x00bfe7e4);
        st(7);
        const j = c.A(0x0097bba0, C_, D, n);
        st(8);
        c.A(0x0097ab00, A, j);
        st(7); gone(D);
        st(6); gone(C_);
        st(5); gone(B_);
        m.w32(B_, 0x00ab60ac);
        c.A(0x00401090, B_, 0x00c411d4);
        st(9);
        const some = c.a(0x00980200, DIR, B_, LIST, 0, 1);
        m.w8(at_(0xa9), some === 0 ? 1 : 0);
        st(5);
        if (some !== 0) {
          h('595a');
          for (let i = r.edi = 0; i < m.i32(at_(0x94)); r.edi = ++i) {
            c.A(0x0097cf50, NAME, u32(c.X(LIST, 0x24, i) + 0x10));
            const k = c.A(0x0097c380, NAME, A, 0, 1);
            if (k === u32(len(NAME) - len(A)) && k !== NONE) {
              // the file is one of the folder's: its name kept
              h('59b7');
              c.A(0x0097ab00, u32(comp + 0xd8), NAME);
              if (i >= m.i32(at_(0x94))) break;                             // untested
              st(2);
              gone(A);
              return open();
            }
          }
        }
        r.esi = comp;
        m.w8(u32(comp + 0xd6), 0);
        st(2);
        gone(A);
      }
      st(1);
      c.A(0x0043ab80, LIST);
      st(0);
      gone(NAME);
      m.w32(at_(4), NONE);
      c.A(0x0097f700, DIR);
      return lo(r.eax, 0);

      function open() {
        const S = c.esp, V = u32(S - 0x1c), sp = R.sp, P_ = at_(0x48);
        c.A(0x00981850, P_, NAME);
        for (const o of [4, 8, 0xc]) m.w32(u32(S - o), 0);
        m.w32(at_(0x64), V);
        st(0xa);
        m.w32(V, 0x00ab60ac);
        c.esp = V;
        c.A(0x00401090, V, 0x00c411d4);
        c.esp = S;
        m.w32(u32(S - 0x20), P_); m.w32(u32(S - 0x24), DIR);
        R.sp = u32(S - 0x28);
        try { r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, file, DIR, P_, V, 0, 0, 0))); } finally { R.sp = sp; }
        const got = (r.eax & 0xff) !== 0;
        m.w32(P_, 0x00ab534c);
        st(1);
        if (!got) no(0x008b5a57);
        c.A(0x0043ab80, LIST);
        st(0);
        gone(NAME);
        m.w32(at_(4), NONE);
        c.A(0x0097f700, DIR);
        return lo(r.eax, 1);
      }
    } finally { done(); }
  });
  // 008b5ad0 (thiscall on the text; who sees it, two marks; ret 8): the file
  // read, line by line, for the stage's table
  def(0x008b5ad0, 2, 'u8', (R, t, who, stage) => {
    const m = R.m, E = R.sp, F = frame(R, E), done = seh(R, E, 0x00a862b2);
    t = u32(t);
    try {
      save(R, u32(E - 0x474), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x484), r), NAME = u32(E - 0x460), FILE = u32(E - 0x448);
      c.A(0x0097ac30, NAME);
      r.ebp = 0;
      F.w(4, 0);
      c.A(0x00401110, FILE);
      r.edi = 0x00c41180;
      F.w(0x470, 0); F.b(0x46c, 0); F.w(0x474, 0x00c41180); F.b(0x468, 0);
      F.b(4, 2);
      r.ebx = lo(r.ebx, 0);
      if (c.a(0x008b5760, t, FILE) !== 0) return found();
      if (F.d(0x470) !== 0) no(0x008b5b4f);
      r.esi = m.u32(0x00ab51dc);
      F.b(0x46c, 0); F.b(0x468, 0);
      F.w(0x474, 0x00ab5fa4);
      m.w32(FILE, 0x00ab5384);
      F.b(4, 3);
      c.A(0x00975390, FILE);
      m.w32(FILE, 0x00ab535c);
      F.w(4, NONE);
      c.A(0x0097acb0, NAME);
      return lo(r.eax, 0);

      function found() {
        h('5ba6');
        who = r.edi = u32(who);
        const LIST = u32(E - 0x474), rule = () => c.X(who, 0x98);
        const n = c.under([1], () => c.X(who, 0x80));
        c.A(0x008b54b0, LIST, 0, lo(n, n - 1), 1);
        if (c.a(0x00974730, FILE) !== 0) no(0x008b5e22);
        do {
          c.A(0x009754e0, FILE, NAME);
          c.X(t, 4);
          m.w32(u32(t + 0x18), 0);
          c.A(0x00985720, u32(t + 0x1c));
          while (c.a(0x0097a4f0, NAME, t) !== 0 && m.u8(u32(t + 0x38)) !== 0);
          if (m.u32(u32(t + 0x18)) === 4 && m.u8(u32(t + 0x38)) === 0 && m.u8(u32(t + 0x15)) === m.u8(u32(who + 8))
            && m.u16(u32(t + 0x16)) === m.u16(u32(c.X(who, 0x34) + 0x7c))) {
            if (c.a(0x008b4de0, t, m.u32(u32(E + 8)), who, LIST) === 0) no(0x008b5e22);
            r.ebx = lo(r.ebx, 1);
          }
        } while (c.a(0x00974730, FILE) === 0);
        if ((r.ebx & 0xff) === 0) {
          // no table for that season in the file
          h('5e22');
          c.A(0x008b5640, LIST);
          F.b(4, 0);
          c.A(0x00401170, FILE);
          F.w(4, NONE);
          c.A(0x0097acb0, NAME);
          return 0;
        }
        r.ebp = u32(lo16(0, m.i8(u32(rule() + 0xb))) - 1);
        const ax = rule(), all = lo16(ax, m.i8(u32(ax + 0xa)));
        r.ebx = lo(r.ebx, 0);
        F.b(0x464, 0);
        r.ebp = u32(Math.imul(r.ebp, all));
        if (i8(c.x(who, 0x80)) > 0) {
          do {
            if ((c.X(LIST, 0x24, F.d(0x464)) & 0xffff) !== (r.ebp & 0xffff)) no(0x008b5db3);
            r.ebx = lo(r.ebx, r.ebx + 1);
            F.b(0x464, r.ebx);
          } while (i8(r.ebx) < i8(c.x(who, 0x80)));
        }
        if (m.i32(u32(t + 0x44)) < 2) {
          const e = u32(m.i8(u32(rule() + 0xe)));
          const b = c.under([e], () => u32(m.i8(u32(rule() + 0xb))));
          c.A(0x007eb340, u32(stage), b, e);
        }
        c.A(0x00975390, FILE);
        r.esi = m.u32(0x00ab51dc);
        F.w(0x474, 0x00c41180);
        if (F.d(0x470) !== 0) { c.A(FREE, null, F.d(0x470)); F.w(0x470, 0); }
        F.b(0x46c, 0); F.b(0x468, 0);
        F.w(0x474, 0x00ab5fa4);
        m.w32(FILE, 0x00ab5384);
        F.b(4, 5);
        c.A(0x00975390, FILE);
        m.w32(FILE, 0x00ab535c);
        F.w(4, NONE);
        c.A(0x0097acb0, NAME);
        return lo(r.eax, 1);
      }
    } finally { done(); }
  });
  // 007bb360 (thiscall on a competition; two; ret 8): its background drawn,
  // or a plain one
  def(0x007bb360, 2, 'none', (R, t, a, b) => {
    const m = R.m, E = R.sp, L = u32(E - 0x54), done = seh(R, E, 0x00a79f68);
    t = u32(t); b = u32(b);
    try {
      save(R, u32(E - 0x54), 'esi');
      const r = regs(R), c = caller(R, u32(E - 0x58), r);
      c.A(0x008b56b0, L, t);
      r.esi = b;
      m.w32(u32(E - 4), 0);
      if (c.a(0x008b5ad0, L, a, b) === 0) { h('b3a2'); c.X(b, 0x18, 1, 1); }
      m.w32(u32(E - 4), NONE);
      c.A(0x007baf40, L);
    } finally { done(); }
  });
  // 0097b350 (thiscall on a text's own part; a place, letters, how many; ret
  // 0xc): the letters put in
  def(0x0097b350, 3, 'u32', (R, t, pos, from, n) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a883eb);
    t = u32(t); from = u32(from); n = u32(n); pos = u32(pos);
    try {
      save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
      const gap = i32(from - m.u32(u32(t + 8))) >> 1;
      if (u32(gap) < m.u16(u32(t + 6))) no(0x0097b380);
      const r = regs(R, { ebp: u32(gap), esi: t, edi: n }), c = caller(R, u32(E - 0x1c), r);
      const x = r.esi = c.A(0x004b1710, t, u32(m.u16(u32(t + 4)) + n));
      const p = m.u32(u32(x + 8));
      r.ebx = u32(2 * pos);
      c.A(0x0047a710, null, u32(p + 2 * (pos + n)), u32(p + 2 * pos), u32(m.u16(u32(x + 4)) - pos + 1));
      c.esp = u32(E - 0x28);
      c.A(0x009797b0, null, u32(m.u32(u32(x + 8)) + 2 * pos), from, n);
      m.w16(u32(x + 4), m.u16(u32(x + 4)) + n);
      c.esp = u32(E - 0x1c);
      c.X(m.u32(0x00d4bd14), 8);
      return x;
    } finally { done(); }
  });

  // ---- a cup's next part set up ----------------------------------------------------------------------------

  // 00810620 (thiscall on a round of ties; which rule, a list; ret 8): those
  // the rule puts through; how many
  def(0x00810620, 2, 'u16', (R, t, key, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); key = u32(key); out = u32(out);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x1c), r), N = u32(E - 8), rule = () => m.u32(u32(t + 0x1c));
    m.w32(N, 0);
    m.w8(u32(E - 0xc), 0);
    for (let i = 0; i < m.i8(u32(rule() + 0x20)); m.w8(u32(E - 0xc), ++i)) {
      const e = r.edi = c.X(u32(rule() + 0x18), 0x24, m.u32(u32(E - 0xc)));
      if (c.x(e, 0xc) !== 0x33 || c.a(0x008b5ee0, u32(e + 0xc), key) === 0) continue;
      const k = m.i8(u32(e + 4));
      if (k >= m.i8(u32(rule() + 0x14))) { h('0739'); return lo16(r.eax, 0); }   // untested
      m.w8(u32(E - 4), k);
      const s = r.ebx = c.X(t, 0x74, m.u32(u32(E - 4)));
      r.ebp = 0;
      for (let j = 0; j < m.i16(u32(s + 0x28)); r.ebp = ++j) {
        const tie = u32(m.u32(u32(m.u32(u32(t + 0x28)) + 4 * k)) + 0x46 * j), how = m.u8(u32(e + 5));
        // 0 the winners, 1 the losers
        const one = how < 2 && m.u8(u32(tie + 0x10)) === how;
        const id = m.i16(u32(tie + (one ? 0 : 8)));
        h((how === 1 ? '06c3' : '06b7') + (id === -1 ? '.none' : one ? '.06d6' : '.06ef'));
        c.X(out, 4, id === -1 ? 0 : m.u32(u32(m.u32(u32(t + 0x20)) + 8 * id)));
        m.w32(N, m.u32(N) + 1);
      }
    }
    return lo16(r.eax, m.u16(N));
  });
  // 00801980 (thiscall on a cup): its groups: thirty-two sides and more, the
  // draw, the prize for being there
  def(0x00801980, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = frame(R, E), L = u32(E - 0x1c), done = seh(R, E, 0x00a7d8eb);
    t = u32(t);
    try {
      save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, u32(E - 0x40), r);
      F.w(0x18, 0); F.s(0x14, 0); F.w(0x1c, 0x00af7590); F.s(0x10, 0);
      F.w(4, 0);
      F.w(0x30, c.A(0x0098b2c0, null, 0x5b8d80, 0, 0x16, 0));
      const id = c.under([0, L], () => c.X(t, 8));
      c.A(0x007b7600, null, id, 0, L);
      c.A(0x007b98b0, t, L, NONE, NONE, NONE);
      c.A(0x007b9b70, t);
      c.A(0x007ff2a0, t, L);
      const K = u32(E - 0x28), n = () => F.sw(0x14);
      m.w32(K, 0x00c267d8); m.w32(u32(K + 4), 0x49); m.w32(u32(K + 8), NONE);
      F.b(4, 1);
      const from = c.under([K, L], () => c.A(0x007b7bc0, t, 0, NONE));
      c.A(0x00810620, from, K, L);
      F.b(4, 0);
      if (n() < 0x20) no(0x00801a52);
      const p = c.A(NEW, null, 0x34);
      F.w(0x2c, p);
      F.b(4, 2);
      if (p === 0) no(0x00801b03);
      const draw = r.ebp = c.A(0x0081dbe0, p, 1, L, 0);
      r.edi = 0;
      F.b(4, 0);
      for (let i = 0; i < n(); r.edi = ++i) c.A(0x00818f30, draw, i, m.u8(u32(c.X(L, 0x24, i) + 0x8c)));
      c.A(0x007b5cb0, t, draw, 1);
      r.edi = 0;
      for (let i = 0; i < n(); r.edi = ++i) c.A(0x007b4ae0, t, c.X(L, 0x24, i), F.d(0x30), 3, draw);
      r.esi = m.u32(0x00ab51dc);
      m.w32(L, 0x00af7590);
      if (F.d(0x18) !== 0) { c.A(FREE, null, F.d(0x18)); F.w(0x18, 0); }
      F.s(0x14, 0); F.s(0x10, 0);
      m.w32(L, LIST_VT);
    } finally { done(); }
  });
  // 0081eba0 (thiscall on a draw): held: the groups, a stage for each, and
  // every side the news manager asks for is told the others of its group
  def(0x0081eba0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), at_ = o => u32(A - o), w = (o, v) => m.w32(at_(o), v), d = o => m.u32(at_(o));
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a7e8a3);
    try {
      save(R, at_(0x80), 'ebx');
      w(0x88, E - 4);
      save(R, at_(0x88), 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), edi: t }), c = caller(R, at_(0x90), r), MSG = at_(0x58);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      w(0x6c, news);
      m.w32(u32(t + 0x1c), c.X(c.X(t, 0x34), 0x80, m.u8(u32(t + 8)), u32(t + 0x24)));
      const rules = () => m.u32(u32(t + 0x1c));
      const groups = r.esi = c.A(0x0081e730, t);
      w(0x68, groups);
      if ([4, 5, 0xb, 0xc, 0xd].includes(m.u8(u32(rules() + 0xa)))) no(0x0081ee58);
      m.w8(at_(0x74), 0);
      for (let i = 0; i < m.i8(u32(rules() + 8)); m.w8(at_(0x74), ++i)) {
        r.ebx = d(0x74); r.esi = groups;
        const list = c.X(groups, 0x24, r.ebx), n = () => m.i16(u32(list + 8));
        const p = (r.esi = list, c.A(NEW, null, 0x54));
        w(0x64, p);
        w(4, 0);
        if (p === 0) no(0x0081ec7c);
        const s = r.ebp = c.A(0x007ed030, p, r.ebx, list, t);
        w(0x78, s);
        w(4, NONE);
        c.X(u32(t + 0x28), 4, s);
        const rule = c.X(u32(rules() + 0xc), 0x24, r.ebx);
        w(0x70, rule);
        const name = c.A(0x00819080, null, r.ebx, m.u8(u32(rules() + 9)));
        if (name !== NONE) c.A(0x007f1660, rule, name);
        c.A(0x007e06b0, s, rule);
        if (m.u8(u32(rules() + 0xa)) === 6) continue;                       // untested
        w(0x7c, 0);
        for (let j = 0; j < n(); w(0x7c, ++j)) {
          const x = r.ebx = c.X(list, 0x24, d(0x7c));
          w(0x64, x);
          if (c.a(0x00649430, news, x) === 0) continue;
          h('ed17');
          c.A(0x0064bc50, MSG);
          w(4, 1);
          w(0x38, x);
          const day = c.X(d(0x70), 0x10, at_(0x60));
          m.w16(at_(0x22), m.u16(u32(day + 6)));
          m.w16(at_(0x24), m.u16(u32(day + 4)));
          w(0x60, NODATE);
          w(0x20, m.u32(u32(t + 0x18)));
          w(0x1c, c.X(t, 0xc));
          w(0x18, c.X(s, 0xc));
          r.ebp = 0;
          for (let k = 0; k < n(); r.ebp = ++k) {
            if (k === j) continue;
            const y = r.ebx = c.X(list, 0x24, k), have = () => m.i8(at_(0x2c));
            const buf = c.A(REALLOC, POOL, d(0x30), u32(4 * i8(have() + 1)));
            w(0x30, buf);
            m.w32(u32(buf + 4 * have()), y);
            r.ebx = x;
            m.w8(at_(0x2c), have() + 1);
          }
          c.A(0x0064fd50, news, MSG, x, 0);
          w(4, NONE);
          c.A(0x0064bcd0, MSG);
          r.ebp = s;
        }
      }
      r.esi = groups;
      r.edi = rules();
      c.X(u32(r.edi + 0xc), 0x18, 0, 1);
      c.X(groups, 0, 1);
    } finally { done(); }
  });
  // 00800080 (thiscall on the cups' places by nation; a nation's league; ret
  // 4): how many of its places each cup has given, and those to give yet
  def(0x00800080, 1, 'none', (R, t, stage) => {
    const m = R.m, E = R.sp, F = frame(R, E);
    t = u32(t); stage = u32(stage);
    save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: stage, ebp: t, esi: 0 }), c = caller(R, u32(E - 0x40), r), L = u32(t + 0x30);
    const nation = () => m.u32(u32(stage + 0xc)), n = () => m.i16(u32(t + 0x38)), cups = [0x50, 0x54, 0x58].map(o => m.u32(u32(t + o)));
    F.w(8, c.A(0x007a6d70, stage, 0));
    F.w(0x14, c.A(0x007a6d70, stage, 2));
    F.w(0x18, c.A(0x007a6d70, stage, 3));
    F.b(0x2e, 0); F.b(0x2d, 0); F.w(0x28, 0); F.b(0x2f, 0); F.b(0x30, 1);
    if (n() > 0) {
      r.edi = L;
      for (let i = 0; i < n(); r.esi = ++i) {
        const e = c.X(L, 0x24, i);
        F.w(4, e);
        if (m.u32(e) === nation()) break;
      }
    }
    const less = o => F.b(o, F.ub(o) - 1), all = () => m.i32(u32(m.u32(m.u32(0x00d54f2c)) + 8));
    const year = a => m.u16(u32(a + 0x7c)), now = () => m.u16(u32(stage + 0x3c)), cup = k => m.u32(u32(t + 0x50 + 4 * k));
    let top;
    for (;;) {
      F.w(0x20, nation());
      [0x24, 0x2c, 0x1c].forEach((o, k) => {
        F.w(0xc, cups[k]);
        r.esi = 0;
        if (k > 0) r.ebx = nation();
        if (n() > 0) r.edi = L;
        let left = 0;
        for (let i = 0; i < n(); r.esi = ++i) {
          const e = c.X(L, 0x24, i);
          if (m.u32(e) === nation()) { left = c.A(0x007ff110, e, cups[k]); break; }
        }
        F.b(o, left);
      });
      r.ebx = stage;
      F.w(0x20, 0);
      for (let i = 0; i < all(); F.w(0x20, ++i)) {
        const club = c.A(0x00732240, WORLD, i);
        r.edi = nation(); r.esi = club;
        if (c.A(NATION, club) !== nation()) continue;
        const got = m.u32(u32(club + 0x88));
        if (got === cups[0] && F.ub(0x2e) === 0) {
          less(0x24);
          F.b(0x30, 0);
          if (year(cups[0]) === now()) { h('020f'); F.b(0x2e, 1); }
          continue;
        }
        const next = r.edi = m.u32(u32(club + 0x90)), whole = m.u8(u32(club + 0x94)) === 0xff;
        if (next === cups[0] && whole) { h('025f'); less(0x24); continue; }
        if (got === cups[1] && F.ub(0x2d) === 0) {
          less(0x2c);
          F.b(0x30, 0);
          if (year(cups[1]) === now()) { h('0287'); F.b(0x2d, 1); }
          continue;
        }
        if (got === cups[2]) { h('0295'); if (year(cups[2]) > now()) less(0x1c); continue; }
        if (next === cups[1] && whole) { h('02a9'); less(0x2c); }
      }
      // a list for the teams, when a place of this nation is waiting (+0x40)
      r.edi = 0;
      for (let i = 0; i < m.i16(u32(t + 0x48)) && F.d(0x28) === 0; r.edi = ++i) {
        r.esi = nation();
        if (m.u32(u32(c.X(u32(t + 0x40), 0x24, i) + 8)) !== nation()) continue;
        h('0360');
        const p = r.ebx = c.A(NEW, null, 0xc);
        if (p !== 0) { m.w32(p, 0x00aca3cc); m.w32(u32(p + 4), 0); m.w8(u32(p + 8), 0); }
        F.w(0x28, p);
        break;
      }
      r.ebx = F.d(0x28);
      top = r.esi = F.d(8);
      // are the stages of the league over
      let over = false;
      if (c.x(top, 0xe4, 1, 0, 0xc, 1) !== 0) {
        h('031f');
        const two = F.d(0x14);
        if (two === 0 || c.x(two, 0xe4, 1, 0, NONE, 1) !== 0) {
          const three = r.edi = F.d(0x18);
          over = three === 0 || c.x(three, 0xe4, 1, 0, NONE, 1) !== 0;
        }
      }
      r.edi = F.d(0x18);
      F.b(0x10, over ? 1 : 0);
      if (c.a(0x007b8520, top, F.d(0x24), F.d(0x2c), F.d(0x1c), F.d(0x10)) === 0) return;
      h('03c3');
      if (c.a(0x007b5090, top, cup(0), F.at(0x24), r.ebx) !== 0) break;
      h('03d8');                                                            // untested
      r.ebx = stage;
      F.b(0x2f, 1);
    }
    const list = r.ebx, done = () => c.x(top, 0xe4, 1, 0, 0xc, 1) !== 0;
    for (const o of [0x14, 0x18]) {
      if (F.d(o) !== 0 && done()) { h('0404'); c.A(0x007b5090, F.d(o), cup(1), F.at(0x2c), list); }
    }
    c.A(0x007b5090, top, cup(1), F.at(0x2c), list);
    if (F.ub(0x30) !== 0) { h('045b'); c.A(0x007b5090, top, cup(2), F.at(0x1c), list); }
    if (list === 0) return;
    // the teams put in the list: the places waiting are theirs
    h('0474');
    F.w(0x20, 0);
    for (let i = 0; i < m.i8(u32(list + 8)); F.w(0x20, ++i)) {
      const x = r.esi = c.X(list, 0x24, i), give = (a, b) => {
        c.A(0x0074ec80, x, a);
        c.A(0x0074ec90, x, b);
        c.A(0x0074eca0, x, 0, 0);
      };
      if (F.ub(0x2f) !== 0 && m.u32(u32(x + 0x90)) === cup(1)) {
        h('04a2');                                                          // untested
        give(cup(1), 0);
        F.b(0x2f, 0);
        continue;
      }
      F.w(0x18, 0);
      if (m.i16(u32(t + 0x48)) <= 0) continue;
      const wait = r.ebx = u32(t + 0x40);
      for (let k = 0; k < m.i16(u32(t + 0x48)); F.w(0x18, ++k)) {
        const e = r.edi = c.X(wait, 0x24, k);
        if (m.u32(u32(e + 8)) !== nation() || m.u32(e) !== m.u32(u32(x + 0x90))) continue;
        h('0515');
        give(m.u32(e), m.u8(u32(e + 4)));
        c.X(wait, 0x10, k, 1, 1);
        const left = u32(F.d(4) + 0x1a);
        m.w8(left, m.u8(left) - 1);
        break;
      }
      r.ebx = list;
    }
    c.X(list, 0, 1);
  });
  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayS09 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
