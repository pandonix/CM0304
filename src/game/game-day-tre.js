// W2-TRE: what the match days of the W2b samples and of save 222's month
// stop at, ported from cm0304.exe 4.1.5 by the disassembly (docs/game-day.md,
// section 58).
//
// - new players of the regeneration (0066bd10, 00665110, 00668750) and what
//   they get: a favourite club (006cbba0, 00799ee0), languages (00785f60), a
//   contract (0078f650, 00767540), the news of it (00664df0, 005784a0);
// - a cup stage after a match (00816940, 008101c0, 00810aa0): who goes through,
//   the next round (00814000, 008149e0), the news of it (0080f090) and the
//   money (00802530);
// - a division's season after a match (007c5470), its table's messages
//   (007e7190), the nations' coefficients (008b8fb0), the news of a national
//   match (006256d0);
// - small functions the earlier ports (game-day-qkm.js, -clb.js, -med.js,
//   -sm1.js, -mdx.js) call in the blocks completed with this file.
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

  // the branches taken (labels; read by src/test/game-day-tre.test.js)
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

  // ---- small functions of a player -------------------------------------------------------

  // one attribute put in, held to a range: a byte of [ptr] + off
  const put8 = (addr, ptr, off, min, max) => def(addr, 1, 'u32', (R, t, v) => {
    const m = R.m, k = i8(v), n = u32(k < min ? min : k > max ? max : k);
    m.w8(u32(m.u32(u32(t + ptr)) + off), n);
    return n;
  });
  for (const [a, o] of [[0x005d5d80, 0x36], [0x0065db50, 0x3d], [0x0065db90, 0x3e], [0x0065dbd0, 0x40], [0x0065dc10, 0x41], [0x0065dc90, 0x48],
    [0x0065dcd0, 0x4b]]) put8(a, 0x90, o, 1, 0x14);
  // (a goalkeeper's: none was recorded)
  for (const [a, o] of [[0x0065dd10, 0xd], [0x0065dd50, 0xf], [0x0065dd90, 0x10], [0x0065ddd0, 0x12], [0x0065de10, 0x15], [0x0065de50, 0x17]]) put8(a, 0x30, o, 1, 0x14);
  for (const [a, o] of [[0x0065de90, 0x20], [0x0065ded0, 0x21]]) put8(a, 0x30, o, -0x7d, 0x7d);
  for (const [a, o] of [[0x0065df10, 0x24], [0x0065df50, 0x25]]) put8(a, 0x30, o, -0x7d, 0x7d);
  // a word of his figures, held to a range
  for (const [a, o, max] of [[0x0076d6d0, 0x14, 0xc8], [0x0076e7e0, 0xe, 0x2710], [0x0076e810, 0x10, 0x2710], [0x0076e840, 0xc, 0x2710],
    [0x0076e870, 0xa, 0x2710], [0x0076e8a0, 8, 0x2710]]) {
    def(a, 1, 'u32', (R, t, v) => {
      const k = i16(v), n = u32(k < 0 ? 0 : k > max ? max : k);
      R.m.w16(u32(t + o), n);
      return n;
    });
  }
  def(0x004f6860, 0, 'none', (R, t) => { R.m.w32(u32(t + 0x14), DATE_VT); });
  def(0x0076d550, 0, 'u8', (R, t) => V(R, u32(R.sp - 8), regs(R), u32(t), 0x18, 0x3c));
  def(0x00790940, 1, 'u32', (R, t, v) => { if (u32(v) !== 0) R.m.w32(u32(t + 0x30), v); return u32(v); });
  // two tail calls from the second base of an object
  for (const [a, to] of [[0x007982e0, 0x007266b0], [0x00798320, 0x00726720]]) {
    def(a, 0, 'u32', (R, t) => C(R, R.sp, regs(R), to, u32(t - R.m.u32(u32(t - 4)) - 0x18)));
  }
  def(0x007cb630, 1, 'none', (R, t, p) => { if (u32(p) !== 0) C(R, R.sp, regs(R), 0x007cb160, t, p); });
  def(0x00722110, 0, 'u32', (R, t) => C(R, u32(R.sp - 0x18), regs(R), 0x00a40114, null, t, 0, 0x00d0b6d4, 0x00d1f888, 0));
  // the entry of a number in three of the lists behind 00d54ec8 (the first
  // numbers in the second list); a tail call
  for (const [a, o] of [[0x00660b90, 0x10], [0x006649a0, 0x30], [0x006649e0, 0x4c]]) {
    def(a, 1, 'u32', (R, t, id) => {
      const m = R.m, L = m.u32(u32(t + o));
      if (u32(id) === NONE) return 0;
      if (i32(id) < m.i32(u32(L + 0x14))) return V(R, R.sp, regs(R), u32(L + 0xc), 0x24, id);   // untested
      return i32(id) < m.i32(u32(m.u32(L) + 8)) ? V(R, R.sp, regs(R), m.u32(L), 0x24, id) : 0;
    });
  }
  // 0072ca90, 0072e3d0 (thiscall; an entry; ret 4): put into a list, its
  // number kept in it
  for (const [a, L] of [[0x0072ca90, (m, t) => m.u32(t)], [0x0072e3d0, (m, t) => m.u32(m.u32(u32(t + 0x34)))]]) {
    def(a, 1, 'u8', (R, t, x) => {
      const m = R.m, E = R.sp;
      saveReg(R, u32(E - 4), 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: u32(x) }));
      m.w32(u32(x + 8), c.X(L(m, u32(t)), 4, x));
      return 1;
    });
  }
  // 00461360 (thiscall on the generator; two bounds; ret 8): a number from
  // the lower one on
  def(0x00461360, 2, 'u32', (R, t, a, b) => {
    const l = Math.min(i32(a), i32(b)), n = Math.max(i32(a), i32(b)) - l;
    saveReg(R, u32(R.sp - 4), 'esi');
    return u32(C(R, u32(R.sp - 0xc), regs(R, { esi: u32(l) }), RAND, t, n) + l);
  });
  // 00752790 (thiscall on a club or a nation): its standing
  def(0x00752790, 0, 'u8', (R, t) => {
    const m = R.m;
    t = u32(t);
    saveReg(R, u32(R.sp - 4), 'esi');
    let n = t;
    if (caller(R, u32(R.sp - 4), regs(R, { esi: t })).x(t, 0x18) !== 0) { h('279c'); n = m.u32(u32(t + 0x9c)); }   // untested
    return n !== 0 && m.i16(u32(n + 0xbc)) >= 0x1f40 ? 1 : 0;
  });
  // 00754060 (thiscall on a club): a figure of three of its bytes
  def(0x00754060, 0, 'u8', (R, t) => {
    const m = R.m, b = o => m.i8(u32(t + o));
    save(R, R.sp, 'ebx', 'esi');
    const min = Math.min(b(0xa4), b(0xa0), b(0xa1)), mean = i8(div(b(0xa0) + b(0xa1) + b(0xa4), 3));
    return (div(min, 2) + div(mean, 2)) & 0xff;
  });
  // 00724d70 (thiscall on a person): is he of neither of two nations
  def(0x00724d70, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    const of = n => c.under([0, 1], () => c.A(0x00418180, m.u32(NATIONS), n));
    return c.a(0x00723440, t, of(0x6e), 0, 1) !== 0 && c.a(0x00723440, t, of(0x86), 0, 1) !== 0 ? 0 : 1;
  });
  // 0065dfb0 (thiscall): 24 counts at 0
  def(0x0065dfb0, 0, 'none', (R, t) => { for (let i = 0; i < 0x60; i += 4) R.m.w32(u32(t + i), 0); });
  // 0065ee10 (thiscall): the marks a player gets with his number
  def(0x0065ee10, 0, 'u32', (R, t) => {
    t = u32(t);
    R.m.w32(t, 0x00bfcb10);
    for (let o = 0x13; o >= 0xc; o--) R.m.w8(u32(t + o), 0);
    return t;
  });
  // 0064c4b0 (thiscall on the message of a new player): done with
  def(0x0064c4b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    m.w32(t, 0x00bfb424); m.w32(u32(t + 4), 0x00bfb414);
    const p = m.u32(u32(t + 0x34));
    m.w32(u32(t + 0x30), 0x00ab6028);
    if (p !== 0) { caller(R, u32(E - 4), regs(R, { esi: t })).A(FREE, null, p); m.w32(u32(t + 0x34), 0); }
    m.w8(u32(t + 0x38), 0);
    m.w32(u32(t + 4), 0x00ab5e90); m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, 0x00ab534c);
  });
  // 00578110 (thiscall on that message; a file; ret 4): written out
  def(0x00578110, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 8), r);
    const d = o => m.u32(u32(t + o));
    if (c.a(0x0072c4d0, CLUBS, d(0x20), s, 0) === 0) return 0;              // untested
    c.A(0x00974410, s, m.u16(u32(t + 0x28)));
    m.w8(u32(E + 4), m.u8(u32(t + 0x38)));
    if (c.a(0x00974400, s, m.u32(u32(E + 4))) === 0) return 0;              // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    r.ebx = 0;
    if (m.i8(u32(t + 0x38)) > 0) {
      r.ebp = u32(t + 0x30);
      do {
        const p = c.under([s, 0], () => c.X(r.ebp, 0x24, r.ebx));
        if (c.a(0x0072c4d0, CLUBS, p, s, 0) === 0) return 0;                // untested
        r.ebx++;
      } while (i16(r.ebx) < m.i8(u32(t + 0x38)));
    }
    if (c.a(0x007388a0, CLUBS, d(0x2c), s, 0, 0) === 0 || c.a(0x0072c4d0, CLUBS, d(0x40), s, 0) === 0) return 0;   // untested
    return c.a(0x0072c4d0, CLUBS, d(0x3c), s, 0) !== 0 ? 1 : 0;
  });
  // 005e9c60 (thiscall on a date; where to, weeks; ret 8): a date so many
  // weeks on
  def(0x005e9c60, 2, 'u32', (R, t, out, weeks) => {
    const m = R.m, E = R.sp;
    out = u32(out);
    m.w32(u32(E - 4), 0);
    saveReg(R, u32(E - 8), 'esi');
    caller(R, u32(E - 8), regs(R, { esi: out })).A(0x00995b80, t, out, (weeks & 0xff) * 7);
    return out;
  });
  // 00785ba0 (thiscall): two lists given back (the import at 00ab51dc)
  def(0x00785ba0, 0, 'none', (R, t) => {                                    // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t, ebx: 0, edi: m.u32(0x00ab51dc) }));
    const drop = () => { const p = m.u32(u32(t + 4)); if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 4), 0); } };
    m.w32(t, 0x00c1a8c8);
    drop();
    m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
    m.w32(t, 0x00af2c9c);
    drop();
    m.w8(u32(t + 8), 0);
  });
  // 004c7560 (thiscall on a short list; a number, a byte; ret 4): where the
  // entry is
  def(0x004c7560, 1, 'u32', (R, t, i) => {
    const m = R.m, k = i8(i);
    return k < 0 || k >= m.i8(u32(t + 8)) ? 0 : u32(m.u32(u32(t + 4)) + 4 * k);
  });

  // ---- a new player for one who gave up the game --------------------------------------------

  // the person of a number (code of its own in each caller: 0 for -1)
  const who = (c, m, id) => (id === NONE ? 0 : person(c, m, id));

  // 0066bd10 (thiscall on the regeneration manager; an entry of its third
  // list, -; ret 8): a new player or a new other person, and the news of him
  def(0x0066bd10, 2, 'u8', (R, t, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    save(R, E, 'ebx', 'edi');
    if (e === 0) return 0;                                                  // untested
    const r = regs(R, { ebx: t, edi: e });
    saveReg(R, u32(E - 0xc), 'esi');
    const c = caller(R, u32(E - 0xc), r);
    const p = who(c, m, m.u32(e));
    if (p === 0) return 0;                                                  // untested
    r.esi = p;
    const kind = m.u8(u32(e + 0x10));
    if (c.x(p, 0x148) === 0) {
      h('bd6f');                                                            // untested
      if (c.x(p, 0x13c) === 0 && (kind & 2) === 0) return 0;
    }
    let ok;
    if ((kind & 2) !== 0) {
      if (m.i16(u32(t + 0x74)) <= 0) return 0;                              // untested
      ok = c.a(0x00668750, t, e, 0);
    } else if ((kind & 1) !== 0) {
      if (m.i16(u32(t + 0x64)) <= 0) return 0;                              // untested
      ok = c.a(0x00665110, t, e, 0);
    } else return 0;                                                        // untested
    if (ok !== 0) {
      c.A(0x00664df0, t, e);
      m.w32(u32(c.A(PART, null, m.u8(0x00d0d31f)) + 0x48), NONE);
    }
    return 1;
  });

  // 00664df0 (an entry; ret 4): the news of a new player to his club
  def(0x00664df0, 1, 'none', (R, t, e) => {
    const m = R.m, E = R.sp, M = u32(E - 0x50), L = u32(E - 0x5c);
    e = u32(e);
    const done = seh(R, E, 0x00a6a480);
    try {
      save(R, u32(E - 0x60), 'ebx', 'edi');
      const r = regs(R), c = caller(R, u32(E - 0x68), r);
      const part = c.A(PART, null, m.u8(0x00d0d30e));
      r.edi = e; r.ebx = 0;
      m.w32(u32(E - 0x60), part);
      if (e === 0) return;                                                  // untested
      saveReg(R, u32(E - 0x6c), 'esi');
      c.esp = u32(E - 0x6c);
      const w = (o, v) => m.w32(u32(M + o), v);
      c.A(0x0074b770, M);
      w(0, 0x00bfb424); w(4, 0x00bfb414); w(0x24, 0x00ab5410); m.w16(u32(M + 0x28), 0);
      w(0x30, 0x00ab6028); w(0x34, 0); m.w8(u32(M + 0x38), 0);
      w(0x20, 0); w(0x2c, 0); w(0x40, 0); w(0x3c, 0);
      m.w32(u32(E - 4), 0);
      const p = r.esi = who(c, m, m.u32(e));
      const tell = () => {
        if (p === 0 || (m.u8(u32(e + 0x10)) & 2) === 0) return;
        if (c.X(p, 0x98) === 0 || m.i8(u32(c.X(p, 0x98) + 0x60)) < 1) return;
        h('4ee9');
        const n = u32(m.i8(u32(c.X(p, 0x98) + 0x60)) - 1);
        const tm = c.under([n], () => c.X(p, 0x98));
        const side = r.edi = c.A(0x004027d0, tm, n);
        m.w32(L, 0x00ab6028); m.w32(u32(L + 4), 0); m.w8(u32(L + 8), 0);
        m.w8(u32(E - 4), 1);
        c.A(0x0074ff40, L, p);
        c.A(0x005784a0, M, p, L, side);
        if (c.X(p, 0x90) !== 0) {
          h('4f4a');
          const club = c.under([0], () => c.X(p, 0x90));
          c.A(0x0064fd50, m.u32(u32(E - 0x60)), M, club, 0);
        }
        c.A(0x00406050, L);
      };
      tell();
      c.A(0x0064c4b0, M);
    } finally { done(); }
  });

  // 005784a0 (thiscall on the message; a player, his coaches, his club's side;
  // ret 0xc): what it says of him
  def(0x005784a0, 3, 'none', (R, t, p, L, side) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); L = u32(L); side = u32(side);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x18), r);
    m.w32(u32(t + 0x20), p);
    if (p !== 0) {
      const o = c.A(0x007220f0, p), x = c.under([u32(E - 8)], () => c.X(o, 0x80));
      m.w16(u32(t + 0x28), m.u16(u32(c.A(0x0071edd0, x, u32(E - 8)) + 4)));
    }
    m.w32(u32(t + 0x2c), side);
    const list = r.ebp = u32(t + 0x30);
    c.X(list, 0x18, 1, 1);
    r.esi = L;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(u32(E + 4), 0);
    for (let i = 0; i8(i) < m.i8(u32(L + 8));) {
      c.X(list, 4, m.u32(c.X(L, 0x1c, m.u32(u32(E + 4)))));
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E + 4), i);
    }
    let him = r.ebp = 0;
    const best = u32(E + 4), who2 = u32(E + 8);
    m.w32(best, 0); m.w32(who2, 0);
    const club = () => m.u32(u32(t + 0x2c));
    const team = () => c.A(0x0074d2e0, club());
    // his club's first person, if it has one
    const one = x => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0);
    if (club() !== 0 && team() !== 0) {
      const x = team();
      if (m.i8(u32(x + 0x60)) > 0 && c.X(u32(x + 0x58), 0x24, 0) !== 0 && c.A(0x0074f6c0, one(team())) !== 0) {
        h('8598');                                                          // untested
        const o = c.A(0x0074f6c0, one(team()));
        if (c.A(0x00722010, vb(m, o, 4)) !== 0) {
          const of = () => vb(m, c.A(0x0074f6c0, c.A(0x004027f0, team())), 4);
          him = r.ebp = c.A(0x00722010, of());
          m.w32(u32(t + 0x3c), c.A(0x007ce5c0, of()));
        }
      }
    }
    m.w8(u32(E + 0xc), 0);
    const pct = sh => div(i16(c.A(0x00754570, team())), sh);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x38)); m.w8(u32(E + 0xc), ++i)) {
      const q = c.X(u32(t + 0x30), 0x24, m.u32(u32(E + 0xc)));
      m.w32(u32(E - 8), q);
      if (q === 0) continue;                                                // untested
      const s = r.esi = c.A(0x00722050, q);
      if (s === 0 || him === 0) continue;
      h('8664');                                                            // untested
      const v = k => { const a = c.X(s, 0x10); return c.A(0x00723970, vb(m, him, 4), s, k, a); };
      const y = r.ebx = v(2), x = r.esi = v(1);
      let took = false;
      if (i16(x) > m.i16(best)) {
        const bar = () => div(i16(c.A(0x00754570, team())) > 0x8c ? 0x8c : i16(c.A(0x00754570, team())), 0x32);
        const lim = bar() > 0x5a ? bar() : 0x5a;
        if (i16(x) >= lim) {
          m.w32(best, x);
          if (i16(x) > 0x96) m.w32(best, u32(2 * x - 0x96));
          m.w32(who2, m.u32(u32(E - 8)));
          took = true;
        }
      }
      if (!took && i16(y) > m.i16(best) && i16(y) >= pct(0x64) + 0x32) { m.w32(best, y); m.w32(who2, m.u32(u32(E - 8))); }
    }
    const w = r.esi = m.u32(who2);
    if (w === 0 || club() === 0) return;
    h('87c3');                                                              // untested
    if (team() === 0) return;
    const x = team();
    if (m.i8(u32(x + 0x60)) <= 0 || c.X(u32(x + 0x58), 0x24, 0) === 0) return;
    const man = () => c.A(0x0074f6c0, one(team()));
    if (man() === 0 || c.A(0x007ce5c0, vb(m, man(), 4)) === 0) return;
    m.w32(u32(t + 0x3c), c.A(0x007ce5c0, vb(m, man(), 4)));
    m.w32(u32(t + 0x40), w);
  });

  // what both kinds of a new person begin with: a number and a birthplace.
  // pl: the object; its person at pl + 4 + [[pl+4]+4], the second one at
  // [[pl+4]+8]
  const COUNTER = 0x00d54f70, CITIES = 0x00d54ed8;
  function born(c, m, pl, e, before, after) {
    const r = c.r, pb = () => vb(m, pl, 4);
    const n = m.u32(COUNTER);
    m.w32(COUNTER, u32(n + 1));
    m.w32(u32(pb() + 4), n);
    c.A(0x0072e3d0, CLUBS, pb());
    m.w32(e, m.u32(u32(pb() + 8)));
    m.w32(u32(e + 4), NONE);
    before();
    c.X(pb(), 0x10c, 0);
    c.X(pb(), 0x110, 0);
    after();
    let nat = r.edi = c.A(0x00406520, CLUBS, m.u32(u32(e + 8)));
    if (nat === 0) { h('nation'); nat = r.edi = c.A(0x00418180, m.u32(NATIONS), 0x312); }   // untested
    if (nat !== 0) {
      // a city of it, taken two times in three
      r.ebp = 0;
      for (let i = 0; i < m.i32(u32(m.u32(m.u32(CITIES)) + 8)); r.ebp = ++i) {
        const x = r.ebx = c.A(0x00660b90, CLUBS, i);
        if (x === 0 || m.u32(u32(x + 0x20)) === 0 || m.u32(u32(x + 0x20)) !== nat || c.A(RAND, RNG, 3) === 0) continue;
        h('city');
        m.w32(u32(vb(m, pl, 8) + 0x1c), x);
        break;
      }
      r.ebx = e;
    }
    return nat;
  }
  // a word of the name lists (00732280) of his nation, given him by vf slot
  function name(c, m, pl, kind, slot) {
    const r = c.r, pb = () => vb(m, pl, 4);
    const n = c.X(pb(), 0x60);
    const vt = m.u32(pb());
    if (slot === 0x11c) r.edi = vt; else r[c.nameReg] = vt;
    const w = c.A(0x00732280, CLUBS, n, kind, 1, 0);
    c.X(pb(), slot, w);
  }
  // his birthday: a day of the year so many years ago (the year is the word
  // at `from`), at D
  function birthday(c, m, pl, D, from, bl, state) {
    const day = c.A(RAND, RNG, 0x16d);
    m.w32(D, DATE_VT);
    m.w16(u32(D + 4), day);
    m.w16(u32(D + 6), m.u32(from) - i8(bl));
    m.w32(state, 1);
    c.X(vb(m, pl, 4), 0x120, D);
    m.w32(state, NONE);
  }
  // the end of both: his person's flags
  const flags = (m, pb) => { m.w8(u32(pb + 0x10), m.u8(u32(pb + 0x10)) & 0xfe); m.w8(u32(pb + 0x10), m.u8(u32(pb + 0x10)) | 8); };
  const speak = (c, m, pl) => {
    const v = c.A(0x007ce5c0, vb(m, pl, 4));
    c.A(0x00785f60, c.under([v], () => c.A(0x00785590, null)), v);
  };

  // which places are short of people: [offset in the counts, what it is
  // called], in the order asked
  const PLACES = [[0x38, 0x10], [0x48, 0x14], [0x40, 0x12], [8, 2], [0x28, 0xc], [0x30, 0xe], [0x20, 0xa], [0x10, 6], [0x18, 8], [0x50, 4]];
  const SECOND = [[0x3c, 0x10], [0x4c, 0x14], [0x44, 0x12], [0xc, 2], [0x2c, 0xc], [0x34, 0xe], [0x24, 0xa], [0x14, 6], [0x1c, 8], [0x54, 4]];
  // how old one of a place is: [a draw, from]
  const AGES = { 2: [8, 0x1f], 6: [0xc, 0x26], 8: [0xc, 0x26], 0xa: [0xc, 0x26], 0x18: [0xc, 0x26], 0xc: [0xc, 0x23], 0xe: [8, 0x25],
    0x10: [8, 0x23], 0x12: [8, 0x23], 0x14: [8, 0x23], 0x16: [0xf, 0x26] };

  // 00665110 (thiscall on the manager; an entry, which of the list +0x5c; ret
  // 8): a new person who is no player
  def(0x00665110, 2, 'u8', (R, t, e, idx) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    const done = seh(R, E, 0x00a6a4aa);
    try {
      save(R, u32(E - 0x18), 'ebx', 'edi');
      const r = regs(R, { ebx: e, edi: t }), c = caller(R, u32(E - 0x24), r);
      m.w32(u32(E - 0x18), t);
      if (e === 0 || i16(idx) < 0 || i16(idx) >= m.i16(u32(t + 0x64))) return 0;   // untested
      saveReg(R, u32(E - 0x24), 'esi');
      const p = who(c, m, m.u32(e));
      if (p === 0) return 0;                                                // untested
      r.esi = p;
      if (c.x(p, 0x138) !== 0 && c.x(p, 0x148) === 0) return 0;             // untested
      if (c.A(0x00722110, p) === 0 || m.i16(u32(t + 0x64)) <= 0x14) return 0;   // untested
      saveReg(R, u32(E - 0x28), 'ebp');
      c.esp = u32(E - 0x28);
      const want = r.ebp = m.u32(u32(e + 0x20));
      r.esi = 0;
      const S8 = u32(E + 8);
      if (i32(want) < 0 || i32(want) >= m.i32(u32(m.u32(m.u32(0x00d54ef8)) + 8))) return 0;   // untested
      const job = c.A(0x006649a0, CLUBS, want);
      m.w32(u32(E - 0x10), job);
      if (job === 0) return 0;                                              // untested
      m.w32(S8, 0);
      const list = u32(t + 0x5c);
      if (m.i16(u32(t + 0x64)) > 0) {
        r.edi = list;
        for (let i = 0; i16(i) < m.i16(u32(t + 0x64)); r.esi = ++i) {
          const x = c.A(0x006649a0, CLUBS, c.X(list, 0x24, i));
          if (x !== 0 && m.u32(u32(x + 8)) === want) { m.w32(S8, i); break; }
        }
        r.edi = t;
      }
      c.X(list, 0x10, m.u32(S8), 1, 1);
      const mem = c.A(0x0071d440, null, 0x100);
      m.w32(S8, mem);
      m.w32(u32(E - 4), 0);
      const pl = r.esi = mem !== 0 ? c.A(0x00791550, mem, 1) : 0;
      m.w32(u32(E - 4), NONE);
      if (pl === 0) return 0;                                               // untested
      c.nameReg = 'edi';
      const pb = () => vb(m, pl, 4);
      c.X(pl, 0xbc, m.u32(u32(E - 0x10)));
      const nat = born(c, m, pl, e, () => {}, () => {});
      r.ebp = t;
      c.X(pb(), 0x124, nat);
      r.edi = m.u32(pb());
      c.X(pb(), 0x128, c.A(0x00406520, CLUBS, m.u32(u32(e + 0xc))));
      name(c, m, pl, 0xf, 0x114);
      name(c, m, pl, 0x10, 0x118);
      c.X(pb(), 0x11c, 0);
      c.X(pl, 0xa4, m.u16(u32(e + 0x1c)));

      const rnd = n => c.A(RAND, RNG, n);
      const x = o => c.X(pl, o), w = o => i16(c.X(pl, o));
      const vt = () => { r.edi = m.u32(pl); };
      if (w(4) < 1 || w(4) > 0xc8) {
        h('54bc');                                                          // untested
        c.X(pl, 0xa4, rnd(0x32) !== 0 ? u32(rnd(0x50) + 0x3c) : u32(rnd(0x73) + 0x55));
      }
      const own = vb(m, pl, 8);
      m.w16(u32(own + 0x46), m.u16(YEAR));
      m.w16(u32(own + 0x44), m.u16(0x00d54f9c));
      vt();
      let v = w(4);
      m.w32(S8, v);
      c.X(pl, 0xa0, u32(rnd(c.ftol(0x0066552f, v * f64(m, 0x00ab6d28))) + 1));
      v = w(0);
      m.w32(S8, v);
      wf32(m, u32(E - 0x10), v);
      v = w(4);
      m.w32(S8, v);
      if (v * f32(m, 0x00adb630) > f32(m, u32(E - 0x10))) {
        h('557c');
        vt();
        c.X(pl, 0xa0, div(w(4), 2));
      }
      vt();
      r.ebx = Math.imul(x(0) & 0xffff, 0x19);
      c.X(pl, 0xb0, u32(r.ebx + rnd(0x2ee) + 1));
      vt();
      r.ebx = Math.imul(x(0) & 0xffff, 0xf);
      c.X(pl, 0xa8, u32(r.ebx + rnd(0xc8) + 1));
      r.edi = lo16(r.edi, x(0x10));
      if (i16(r.edi) < w(8)) {
        h('55fe');                                                          // untested
        vt();
        c.X(pl, 0xb0, u32(x(8) + 0xa));
        c.X(pl, 0xa8, 1);
      }
      vt();
      r.ebx = x(0x10) & 0xffff;
      r.ebx = u32(r.ebx + rnd(0x32));
      c.X(pl, 0xac, r.ebx);

      const T = r.edi = u32(t + 0xf0);
      c.A(0x0065ee50, T);
      const low = o => m.i32(u32(T + o)) < m.i32(u32(t + 0x90 + o));
      const pick = (l, last) => { const k = l.find(([o]) => low(o)); return k ? k[1] : last(); };
      const a = pick(PLACES, () => (low(0x58) ? 0x18 : 2));
      r.ebx = lo(r.ebx, a);
      m.w8(S8, a);
      const b = pick(SECOND, () => { r.edi = m.u32(u32(T + 0x5c)); return low(0x5c) ? 0x18 : 0; });
      h('place:' + a);
      m.w8(u32(E - 0x18), b);
      c.X(pb(), 0x1e8, m.u32(S8));
      c.X(pb(), 0x1e0, m.u32(u32(E - 0x18)));
      const fav = r.edi = c.A(0x00799ee0, pl, 0);
      if (fav !== 0) { h('5828'); m.w32(u32(m.u32(u32(E + 4)) + 4), m.u32(u32(fav + 8))); }
      let age;
      if (a === 4) {
        h('584f');                                                          // untested
        keeper(c, m, pl, fav, S8);
        age = lo(r.ebx, m.u8(S8));
      } else if (AGES[a]) {
        const [n, from] = AGES[a];
        age = rnd(n);
        age = lo(age, age + from);
      } else age = lo(r.ebx, 0x28);                                         // untested
      r.ebx = age;
      m.w16(S8, m.u16(YEAR));
      // (his birthday by the year's word with what is above it)
      const D = u32(E - 0x18);
      const day = rnd(0x16d);
      r.edi = DATE_VT;
      m.w32(D, DATE_VT);
      m.w16(u32(D + 4), day);
      m.w16(u32(D + 6), m.u32(S8) - i8(age));
      m.w32(u32(E - 4), 1);
      c.X(pb(), 0x120, D);
      m.w32(u32(E - 4), NONE);
      m.w32(D, DATE_VT);
      c.A(0x0065e9d0, t, pl);
      speak(c, m, pl);
      const mark = r.edi = c.A(0x0071d440, null, 0x14);
      if (mark === 0) return 0;                                             // untested
      m.w32(mark, 0x00bfcb10);
      for (let o = 0x13; o >= 0xc; o--) m.w8(u32(mark + o), 0);
      c.X(pb(), 0x134, mark);
      c.A(0x00760c50, vb(m, pl, 8), DATE, RNG);
      m.w32(u32(mark + 8), c.X(m.u32(m.u32(0x00d54f00)), 4, mark));
      flags(m, pb());
      return 1;
    } finally { done(); }
  });

  // 0066584f (in 00665110): what a goalkeepers' coach is good at, by the
  // standing of the club he likes
  function keeper(c, m, pl, club, S8) {                                     // untested
    const r = c.r;
    const rnd = n => c.A(RAND, RNG, n);
    const plus = (n, k) => { const v = rnd(n); return lo(v, v + k); };
    const put = (addr, v) => c.A(addr, pl, v);
    m.w8(S8, plus(0xc, 0x26));
    const four = f => {
      put(0x0065dd10, f());
      for (const a of [0x0065dd50, 0x0065dd90, 0x0065ddd0]) put(a, plus(0x14, 1));
    };
    const gap = addr => { r.ebx = rnd(0x64); r.ebx = lo(r.ebx, r.ebx - rnd(0x64)); put(addr, r.ebx); };
    const any = () => plus(0x14, 1);
    if (club !== 0 && i16(c.A(0x00754570, club)) > 0x186a) {
      const top = (m.u8(u32(club + 0xa5)) & 1) !== 0;
      four(top ? () => plus(0xb, 0xa) : any);
      gap(0x0065df10);
      put(0x0065de10, any());
      put(0x0065df50, any());
      put(0x0065de50, top ? plus(0xf, 6) : plus(0xb, 0xa));
    } else if (club !== 0 && i16(c.A(0x00754570, club)) > 0xcb2) {
      four(any);
      gap(0x0065df10);
      put(0x0065de10, rnd(5) !== 0 ? plus(0x10, 5) : any());
      put(0x0065df50, any());
      put(0x0065de50, rnd(0xa) !== 0 ? plus(0xf, 1) : plus(0xf, 6));
    } else {
      four(any);
      gap(0x0065df10);
      put(0x0065de10, rnd(0xa) !== 0 ? plus(0xf, 6) : any());
      gap(0x0065df50);
      put(0x0065de50, rnd(0x64) !== 0 ? plus(0xf, 6) : plus(0xa, 1));
    }
  }
  // 0065e9d0 (a new person; ret 4): one of his figures drawn (vf +0xb4)
  def(0x0065e9d0, 1, 'u8', (R, t, pl) => {
    const m = R.m, E = R.sp;
    pl = u32(pl);
    const r = regs(R), c = caller(R, E, r);
    const rnd = n => c.A(RAND, RNG, n);
    const v = i8(rnd(0x82));                                                // (128 and 129 below 0)
    let k = [0x22, 0x28, 0x3c, 0x5a, 0x5e, 0x60, 0x6c, 0x6f, 0x79, 0x7d].findIndex(x => v < x);
    if (k < 0) {
      h('eacf');                                                            // untested
      const draws = [0x14, 0x14, 0x14, 0x14, 0x14, 0x3e8, 0x14, 0x64, 0x14, 0x14, 0x14];
      k = 0;
      for (let i = 0; i < draws.length; i++) if (rnd(draws[i]) === 0) { k = 0xa + i; break; }
    }
    return V(R, E, r, pl, 0xb4, k);
  });
  // 0065ee50 (thiscall on the counts): the people without a club by place,
  // his first and his second
  def(0x0065ee50, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x18), r);
    c.A(0x0065dfb0, t);
    const n = r.ebx = m.u32(u32(m.u32(m.u32(PEOPLE)) + 8));
    m.w32(u32(E - 4), n); m.w32(u32(E - 8), 0);
    r.edi = 0;
    if (i32(n) <= 0) return;                                                // untested
    saveReg(R, u32(E - 0x1c), 'ebp');
    c.esp = u32(E - 0x1c);
    const F = u32(E - 0xc);
    const add = o => m.w32(u32(t + o), u32(m.u32(u32(t + o)) + 1));
    for (let id = 0; id < i32(n); m.w32(u32(E - 8), ++id)) {
      r.edi = id; r.ebx = n;
      const p = r.ebp = who(c, m, id);
      if (p === 0 || c.A(0x00722030, p) === 0) continue;
      for (let k = 0; k < 2; k++) {
        r.ebx = lo(r.ebx, k);
        m.w8(F, k === 0 ? c.X(p, 0x9c) : c.X(p, 0x88));
        if (m.u8(F) === 0 && k === 0) {
          if (c.A(0x00722050, p) !== 0) { h('eef8'); m.w8(F, 1); c.X(p, 0x1e8, 1); }   // untested
          else if (c.A(0x00722010, p) !== 0) { h('f079'); m.w8(F, 2); c.X(p, 0x1e8, 2); }
        }
        if (m.u8(F) === 0) continue;
        const f = r.edi = m.u32(F);
        const o = 4 * k;
        const is = (a, off, ...x) => { if (c.a(a, null, f, ...x) !== 0) add(off + o); };
        is(0x00722520, 0); is(0x00722550, 0x50); is(0x00722560, 0x10, 0); is(0x00722590, 0x20); is(0x007225b0, 0x58); is(0x007225a0, 0x18);
        is(0x007225c0, 0x38); is(0x00722600, 0x48); is(0x00722620, 8); is(0x00722640, 0x30); is(0x00722650, 0x28);
        r.edi = id;
      }
    }
  });

  // 00668750 (thiscall on the manager; an entry, which of the list +0x6c; ret
  // 8): a new player. The recorded calls make three of them; what the draws
  // would else have chosen is marked untested by its label
  def(0x00668750, 2, 'u8', (R, t, e, idx) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    const done = seh(R, E, 0x00a6a605);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi');
      if (e === 0) return 0;                                                // untested
      const r = regs(R, { ebx: e, esi: t }), c = caller(R, u32(E - 0x30), r);
      saveReg(R, u32(E - 0x2c), 'ebp');
      r.ebp = u32(idx);
      if (i16(idx) < 0 || i16(idx) >= m.i16(u32(t + 0x74))) return 0;       // untested
      saveReg(R, u32(E - 0x30), 'edi');
      const old = who(c, m, m.u32(e));
      if (old === 0) return 0;                                              // untested
      r.edi = old;
      if (c.x(old, 0x138) !== 0 && c.x(old, 0x148) === 0) return 0;         // untested
      if (m.i16(u32(t + 0x74)) <= 0) return 0;                              // untested
      const list = r.esi = u32(t + 0x6c);
      const place = r.edi = c.A(0x006649e0, CLUBS, c.X(list, 0x24, idx));
      if (place === 0) return 0;                                            // untested
      c.X(list, 0x10, idx, 1, 1);
      const S4 = u32(E - 4), S8 = u32(E + 8), I = u32(E - 0x20), Q = u32(E - 0x14);
      const mem = c.A(0x0071d440, null, 0x16c);
      m.w32(S8, mem);
      m.w32(S4, 0);
      const pl = r.esi = mem !== 0 ? c.A(0x0076e5f0, mem, 1) : 0;
      r.ebp = NONE;
      m.w32(S4, NONE);
      if (pl === 0) return 0;                                               // untested
      c.nameReg = 'ebx';
      const pb = () => vb(m, pl, 4);
      const nat = () => c.X(pb(), 0x60);
      const rnd = n => c.A(RAND, RNG, n);
      const plus = (n, k) => { const v = rnd(n); return lo(v, v + k); };
      const w = o => i16(c.X(pl, o));
      const b = o => i8(c.X(pl, o));
      const vt = () => { r.edi = m.u32(pl); };

      c.X(pb(), 0x1e8, 1);
      const city = born(c, m, pl, e, () => c.X(pl, 0x194, place), () => c.X(pb(), 0x1e4, 0));
      c.X(pb(), 0x124, city);
      r.ebx = m.u32(pb());
      c.X(pb(), 0x128, c.A(0x00406520, CLUBS, m.u32(u32(e + 0xc))));
      const BIG = 0x1bf46;
      const have = nat() !== 0;
      r.ebp = BIG;
      if (have && c.X(nat(), 8) === 0x31c && c.X(pb(), 0x64) === 0 && rnd(6) === 0) {
        h('8a4f');                                                          // untested
        const L = m.u32(NATIONS);
        const x = m.i32(u32(L + 0x14)) > BIG ? c.X(u32(L + 0xc), 0x24, BIG) : m.i32(u32(m.u32(L) + 8)) > BIG ? c.X(m.u32(L), 0x24, BIG) : 0;
        c.X(pb(), 0x128, x);
      }
      if (city !== 0 && m.i32(u32(city + 0xc8)) < 0x4b && rnd(4) === 0) {
        h('8aad');                                                          // untested
        const x = r.ebx = c.A(0x00406520, CLUBS, rnd(m.u32(u32(m.u32(m.u32(NATIONS)) + 8))));
        if (x !== 0 && m.u32(u32(x + 0x88)) !== 0 && c.X(pb(), 0x64) !== x && m.i32(u32(x + 0xc8)) < 0x4b) c.X(pb(), 0x124, x);
      }
      if (c.X(pb(), 0x64) !== 0) {
        h('8b29');                                                          // untested
        if (c.X(c.X(pb(), 0x64), 8) !== BIG && rnd(3) !== 0) c.X(pb(), 0x128, 0);
        else {
          r.ebx = pb();
          r.ebp = nat();
          if (c.X(pb(), 0x64) === r.ebp) c.X(pb(), 0x128, 0);
        }
      }
      name(c, m, pl, 0xf, 0x114);
      name(c, m, pl, 0x10, 0x118);
      let short = false;
      if (city !== 0) {
        if ((c.X(city, 8) === 0x671 || c.X(city, 8) === 0x673) && rnd(5) === 0) { h('8c58'); short = true; }   // untested
        else {
          const x = r.edi = m.u32(u32(city + 0x88));
          if (x !== 0 && c.X(x, 8) === 6 && rnd(0xa) === 0) { h('8cbd'); short = true; }   // untested
        }
      }
      if (short) name(c, m, pl, 0x11, 0x11c);                               // untested
      else c.X(pb(), 0x11c, 0);

      // how good he is and may get
      c.X(pl, 0x180, m.i16(u32(e + 0x1c)));
      if (w(8) < 1 || w(8) > 0xc8) {
        h('8d13');                                                          // untested
        c.X(pl, 0x180, rnd(0x32) !== 0 ? c.A(0x00461360, RNG, 0x3c, 0x91) : c.A(0x00461360, RNG, 0x55, 0xc8));
      }
      const K = a => f64(m, a);
      // a part of a figure of his, kept in the local `at`: vf +o times k
      const part = (at, v, k, ra) => { m.w32(at, v); return c.ftol(ra, v * K(k)); };
      const set = (o, get, k, ra) => { vt(); c.X(pl, o, part(I, w(get), k, ra)); };
      // so much of his best (vf +8): up to k1 of it by a draw, and k2 of it
      const share = (at, v, k1, ra, k2) => {
        const d = rnd(part(at, v, k1, ra));
        m.w32(at, d);
        w64(m, Q, i32(d));
        const x = w(8);
        m.w32(at, x);
        return x * K(k2) + K(Q);
      };
      let bl;                                                               // his age
      if (nat() !== 0 && m.u8(u32(nat() + 0xbf)) === 0 && m.i32(u32(nat() + 0xc8)) < 0x15e) {
        r.edi = rnd(m.u32(u32(nat() + 0xc8)));
        if (i32(r.edi) < i32(rnd(0x3e8))) { r.ebx = plus(3, 0x14); m.w8(S8, r.ebx); }
        else { const v = rnd(5) + 0xe; m.w8(S8, v); r.ebx = lo(r.ebx, v); }   // untested
        bl = i8(r.ebx);
        vt();
        const [k1, ra, k2] = bl < 0x14 ? [0x00bfcde0, 0x00668e20, 0x00ab6c28] : bl < 0x17 ? [0x00beaeb0, 0x00668e73, 0x00bfcdd8]
          : bl < 0x1a ? [0x00ab6eb0, 0x00668ec3, 0x00af0f60] : [0x00af0f60, 0x00668f0b, 0x00ab6c28];
        h('age:' + (bl < 0x14 ? 0 : bl < 0x17 ? 1 : bl < 0x1a ? 2 : 3));     // (1 only)
        c.X(pl, 0x17c, c.ftol(0x00668f43, share(I, w(8), k1, ra, k2)));
        vt();
        r.ebp = Math.imul(c.X(pl, 4) & 0xffff, 0x1e);
        c.X(pl, 0x18c, u32(rnd(0x2ee) + r.ebp + 0xfa));
        if (w(8) > 0x8c && w(4) > 0x64) {
          h('8f94');                                                        // untested
          if (w(0x14) < 0x1964 && bl > 0x12 && bl < 0x16 && rnd(4) !== 0) set(0x18c, 0x14, 0x00adb570, 0x00668fdc);
        }
        if (bl > 0x12) {
          let v;
          if (w(4) < 0x78) {
            vt();
            r.ebp = Math.imul(c.X(pl, 4) & 0xffff, 0xf);
            v = u32(rnd(0xc8) + r.ebp + 1);
          } else if (bl > 0x15 && w(4) > 0x78) {
            h('9034');                                                      // untested
            vt();
            r.ebp = Math.imul((c.X(pl, 4) & 0xffff) + 0xa, 0x19);
            v = r.ebp = u32(r.ebp + rnd(0xc8));
          } else {
            h('905d');                                                      // untested
            const few = w(4) < 0x8c;
            vt();
            r.ebp = Math.imul(c.X(pl, 4), 5);
            v = u32(rnd(0xc8) + r.ebp * 4 + (few ? 1 : 0xfa));
          }
          c.X(pl, 0x188, v);
        } else {
          h('90a9');                                                        // untested
          if (w(4) < 0x8c) c.X(pl, 0x188, 1);
          else {
            vt();
            r.ebp = Math.imul(c.X(pl, 4), 5);
            c.X(pl, 0x188, u32(rnd(0xc8) + r.ebp * 2 + 1));
          }
        }
        if (w(0x14) < 0x8ca) {
          h('90f5');                                                        // untested
          if (w(0xc) > 5) { vt(); c.X(pl, 0x188, u32(rnd(5) + 1)); }
        }
        r.edi = lo16(r.edi, c.X(pl, 0x14));
        if (i16(r.edi) < w(0xc)) { h('9130'); c.X(pl, 0x188, 1); c.X(pl, 0x18c, 0xb); }   // untested
        vt();
        r.ebp = c.X(pl, 0x14) & 0xffff;
        r.ebp = u32(r.ebp + rnd(0x32));
        c.X(pl, 0x184, r.ebp);
        // no more now than a part of his best
        const cap = (k, ra1, ra2) => {
          m.w32(I, w(8));
          r.edi = lo16(r.edi, c.ftol(ra1, m.i32(I) * K(k)));
          if (w(4) >= i16(r.edi)) return;
          h('cap');                                                         // untested
          if (rnd(4) !== 0) set(0x17c, 8, k, ra2);
        };
        if (bl > 0x17) {
          h('9178');                                                        // untested
          if (w(0x14) < 0x1770) set(0x18c, 0x14, 0x00bfcdd0, 0x0066919e);
          if (w(0x10) < 0x1770) set(0x184, 0x10, 0x00bfcdd0, 0x006691d1);
          cap(0x00adb628, 0x006691f7, 0x0066923b);
        } else if (bl < 0x14) {
          h('9252');                                                        // untested
          cap(0x00ab5ec8, 0x0066926b, 0x006692a7);
          if (w(4) > 0x78 && rnd(bl < 0x12 ? 0x96 : 0x32) !== 0) c.X(pl, 0x17c, 0x78);
        } else {
          if (w(0x14) < 0x1676) set(0x18c, 0x14, 0x00adb5c8, 0x00669343);
          if (w(0x10) < 0x1676) set(0x184, 0x10, 0x00adb5c8, 0x00669376);
          cap(0x00af0f60, 0x0066939c, 0x006693d8);
          if (w(4) > 0x8c) { h('93f2'); if (rnd(0x32) !== 0) c.X(pl, 0x17c, 0x8c); }   // untested
        }
      } else {
        h('941a');                                                          // untested
        const is = a => c.a(a, pl) !== 0;
        const [k1, ra, k2] = is(0x00411e70) ? [0x00af0f60, 0x00669442, 0x00ae5260]
          : is(0x00411df0) || is(0x0052f080) ? [0x00bfcde0, 0x00669561, 0x00ab6c28]
            : is(0x00411dd0) ? [0x00ab5ec8, 0x006694be, 0x00ab6c28] : [0x00af0f60, 0x0066950f, 0x00ab6c28];
        vt();
        c.X(pl, 0x17c, c.ftol(0x00669599, share(S8, w(8), k1, ra, k2)));
        const some = rnd(0xfa) !== 0;
        vt();
        if (some) {
          r.ebx = Math.imul(c.X(pl, 4), 5);
          c.X(pl, 0x18c, u32(rnd(0x2ee) + r.ebx * 4 + 0xfa));
          vt();
          r.ebx = Math.imul(c.X(pl, 4), 5);
          c.X(pl, 0x188, u32(r.ebx + rnd(0x14) + 1));
        } else {
          r.ebx = Math.imul(c.X(pl, 4) & 0xffff, 0xf);
          c.X(pl, 0x18c, u32(r.ebx + rnd(0x2ee) + 0x7d));
          c.X(pl, 0x188, 1);
        }
        r.edi = lo16(r.edi, c.X(pl, 0x14));
        if (i16(r.edi) < w(0xc)) { vt(); c.X(pl, 0x18c, u32(c.X(pl, 0xc) + 0xa)); c.X(pl, 0x188, 1); }
        vt();
        r.ebx = c.X(pl, 0x14) & 0xffff;
        r.ebx = u32(r.ebx + rnd(0x32));
        c.X(pl, 0x184, r.ebx);
        const held = (max, n) => { if (w(4) > max && rnd(n) !== 0) c.X(pl, 0x17c, max); };
        const d = i32(rnd(0x2710));
        const old1 = (n, k) => { const v = i8(rnd(n) + k); m.w8(S8, v); return v; };
        if (d < 0x64) { if (old1(3, 0xe) === 0xf) held(0x50, 0xfa); else held(0x64, 0x96); }
        else if (d < 0x1388) { if (old1(3, 0xf) >= 0x12) held(0x64, 0x96); else held(0x50, 0xfa); }
        else if (d > 0x26f7) old1(5, 0x13);
        else if (old1(4, 0xf) === 0x11) held(0x5a, 0xfa); else held(0x6e, 0x96);
        r.ebx = lo(r.ebx, m.u8(S8));
        bl = i8(r.ebx);
      }

      if (c.a(0x00752790, nat()) === 0) {
        if (bl < 0x19 && w(4) < 0x78) c.X(pl, 0x188, 0x64);
        else { h('97da'); set(0x188, 0xc, 0x00adb628, 0x006697f7); }        // untested
      }
      m.w16(I, m.u16(YEAR));
      birthday(c, m, pl, Q, I, bl, S4);

      // what he is like. draw: a number of 0 .. n-1 more, less than vf +o
      const more = (addr, o, n) => { r.ebx = rnd(n); r.ebx = lo(r.ebx, r.ebx + c.X(pl, o)); c.A(addr, pl, r.ebx); };
      const less = (addr, o, n) => { r.ebx = rnd(n); const v = c.X(pl, o); c.A(addr, pl, lo(v, v - r.ebx)); };
      const put = (addr, v) => c.A(addr, pl, v);
      const is = a => c.a(a, pl) !== 0;
      const some = (n, a, z) => (rnd(n) !== 0 ? plus(...a) : plus(...z));
      let v;
      if (w(8) > 0x64 && (is(0x00411e70) || is(0x00411e50))) {
        h('9883');
        v = rnd(3) !== 0 ? plus(0xb, 0xa) : some(3, [0x10, 5], [7, 0xe]);
      } else if (w(8) > 0x64 && rnd(3) === 0) v = plus(7, 0xe);
      else v = some(4, [0xa, 9], [0x10, 5]);
      put(0x00607e70, v);
      if (b(0xb8) > 0xf) { h('992a'); less(0x00607e70, 0xb8, 5); }           // untested
      else if (b(0xb8) < 5) { h('9955'); more(0x00607e70, 0xb8, 0xa); }      // untested
      else if (b(0xb8) < 0xa) more(0x00607e70, 0xb8, 8);
      if (b(0xb8) > 0xf) { h('9997'); v = plus(0xb, 0xa); }                  // untested
      else if (b(0xb8) > 0xa) v = plus(0xa, 8);
      else { h('99c5'); v = b(0xb8) < 5 ? plus(7, 4) : some(4, [8, 8], [0xb, 5]); }   // untested
      put(0x00607eb0, v);
      const c0 = [0x00607ef0, 0xc0];
      if (b(0x84) >= 0xf && (h('9a1d'), rnd(5) !== 0)) {                     // untested
        r.edi = u32(rnd(0x14) + 0x64);
        put(c0[0], w(8) > i32(r.edi) ? plus(0xb, 0xa) : plus(0x10, 5));
        if (b(0xc0) < 0xa) more(...c0, 6);
      } else {
        if (is(0x00411df0)) v = plus(0xe, 7);
        else v = is(0x00411e30) ? plus(0x10, 5) : (h('9ad2'), plus(0x12, 3));
        put(c0[0], v);
        if (b(0xc0) < 8) more(...c0, 6);
        if (b(0xc0) < 0xa) {
          if (w(8) > 0x78) more(...c0, 6);
          else if (h('9b32'), w(8) > 0x50) more(...c0, 5);                   // untested
        }
      }
      r.ebx = lo(r.ebx, 0xfb);
      if (b(0x8c) >= 0xf) {
        r.ebx = lo(r.ebx, 0);
        if (is(0x00411ed0)) r.ebx = lo(r.ebx, 5);
      } else {
        let k = 2;
        if (!is(0x00411e30)) {
          h('9b8b');                                                        // untested
          if (!is(0x00411e10)) k = is(0x00411dd0) ? 3 : is(0x00411e70) ? 2 : 0;
        }
        if (k === 2) { r.ebx = lo(r.ebx, 0xfe); if (is(0x00411ed0)) k = 3; }
        if (k === 3) r.ebx = lo(r.ebx, 3);
      }
      r.ebx = rnd(u32(Math.imul(i8(r.ebx), 3)));
      r.ebx = lo(r.ebx, r.ebx + rnd(0x14));
      m.w8(I, r.ebx);
      const sp = () => i8(r.ebx);
      let fixed = false;
      const fix = k => { m.w8(I, k); fixed = true; };
      if (b(0x8c) >= 0xf && is(0x00411ed0)) {
        if (sp() < 8) { h('9bfe'); r.ebx = lo(r.ebx, 8); m.w8(I, 8); }       // untested
        if (sp() < 0xe && w(8) > 0x87) { h('9c18'); fix(0xe); }              // untested
      } else if (is(0x00411dd0)) { h('9c2a'); if (sp() < 5) fix(5); }        // untested
      else if (is(0x00411e30) && is(0x00411ed0) && sp() < 5) { h('9c51'); fix(5); }   // untested
      if (!fixed) {
        if (sp() < 1) { h('9c5d'); m.w8(I, 1); }                            // untested
        else if (sp() > 0x14) { h('9c69'); m.w8(I, 0x14); }                 // untested
      }
      put(0x0065dbd0, m.u32(I));
      const four = [0x0065dcd0, 0x11c];
      if ((b(0x8c) >= 0xf || is(0x00411e10)) && rnd(4) !== 0) put(four[0], plus(0xe, 7));
      put(four[0], some(4, [0x10, 5], [0x14, 1]));
      if (b(0x11c) > 0x10) less(...four, 5);
      else if (b(0x11c) < 8) more(...four, 0xa);
      const five = [0x005d5d80, 0x15c];
      if ((b(0x8c) >= 0xf || is(0x00411e10)) && rnd(4) !== 0) v = plus(0xb, 9);
      else if (rnd(4) !== 0) { h('9d8e'); v = plus(0x10, 5); }              // untested
      else v = is(0x00411e70) || is(0x00411e50) ? plus(0x14, 1) : (h('9db4'), plus(0x12, 3));
      put(five[0], v);
      if (b(0x15c) > 0x10 && (h('9de8'), rnd(3) === 0)) less(...five, 5);    // untested
      else if (b(0x15c) < 5) { h('9e23'); more(...five, 0xa); }             // untested
      else if (b(0x15c) < 0xa) more(...five, 5);

      // by his age: less of what is high, more of what is low
      const age = m.i8(S8), band = age < 0x12 ? 0 : age < 0x18 ? 1 : 2;
      h('band:' + band);                                                    // (1 only)
      const level = (addr, o, high, low, mid) => {
        if (b(o) > 0xf) less(addr, o, high);
        else if (b(o) < 5) more(addr, o, low);
        else if (mid && b(o) < 0xa) more(addr, o, mid);
      };
      put(0x0065db90, [() => plus(0x14, 1), () => plus(0x12, 3), () => plus(0xf, 6)][band]());
      level(0x0065db90, 0x13c, [8, 5, 0xf][band], [8, 0xa, 3][band], [6, 5, 8][band]);
      if (b(0x13c) < 0xa && b(0x15c) > 0xf) { h('9f9e'); more(0x0065db90, 0x13c, 5); }   // untested
      put(0x0065db50, plus(0x14, 1));
      level(0x0065db50, 0x140, [0xa, 8, 5][band], [6, 8, 0xa][band], 0);
      if ((b(0x8c) >= 0xf || is(0x00411e10)) && b(0x140) < 0xa) { h('a0d1'); more(0x0065db50, 0x140, 5); }   // untested
      if (b(0x104) > 0xf && (h('a101'), b(0x140) < 0xa)) more(0x0065db50, 0x140, 5);   // untested
      r.ebx = lo(r.ebx, age);
      if (age < 0x18 && rnd(0xa) !== 0) { r.ebx = rnd(0x14); r.ebx = lo(r.ebx, r.ebx + 1); }
      else {
        h('a15c');                                                          // untested
        const old1 = age >= 0x1c && rnd(0xc8) !== 0;
        r.ebx = rnd(old1 ? 0xf : 0x11);
        r.ebx = lo(r.ebx, r.ebx + (old1 ? 6 : 4));
      }
      m.w8(I, r.ebx);
      if ((b(0x84) >= 0xf || is(0x00411df0)) && sp() < 0xa) { h('a1ba'); r.ebx = lo(r.ebx, r.ebx + rnd(4)); m.w8(I, r.ebx); }   // untested
      if (age > 0x19 && (h('a1d3'), sp() < 0xb) && w(4) > 0x87) { r.ebx = lo(r.ebx, r.ebx + rnd(6)); m.w8(I, r.ebx); }   // untested
      c.X(pb(), 0x194, m.u32(I));
      const fc = [0x0065dc90, 0xfc], x108 = [0x0065dc10, 0x108];
      if (band < 2) {
        if (band === 0) {
          if (b(0xfc) > 0xf) less(...fc, 8); else if (b(0xfc) > 0xa) less(...fc, 5);
          if (b(0x108) > 0xf) less(...x108, 0xa); else if (b(0x108) > 0xa) less(...x108, 8);
        } else {
          if (b(0xfc) > 0xf) less(...fc, 5);
          if (b(0x108) > 0xf) less(...x108, 8); else if (b(0x108) > 0xa) less(...x108, 5);
        }
        if (b(0x108) > 0xf) { h('a306'); less(...x108, 8); }                // untested
      } else if (age > 0x19 && age < 0x1d) {
        h('a31b');                                                          // untested
        if (b(0x140) < 5) more(0x0065db50, 0x140, 8);
        if (b(0x13c) < 5) more(0x0065db90, 0x13c, 8);
        if (b(0xfc) < 5) more(...fc, 8);
        if (b(0x108) > 0xf) less(...x108, 5); else if (b(0x108) > 0xa) less(...x108, 3);
      }
      if (club(R, c, pl, e, age, E) < 0) return 0;                          // untested
      if (c.X(pb(), 0x98) === 0 && age < 0x14) {
        h('a61b');                                                          // untested
        if (w(0x10) > 0x4e2) c.X(pl, 0x184, 0x4e2);
        if (w(0x14) > 0x4e2) c.X(pl, 0x18c, 0x4e2);
        c.X(pl, 0x188, 1);
      }
      const mark0 = c.A(0x0071d440, null, 0x14);
      if (mark0 === 0) return 0;                                            // untested
      const mark = r.edi = c.A(0x0065ee10, mark0);
      if (mark === 0) return 0;                                             // untested
      c.X(pb(), 0x134, mark);
      c.A(0x00760c50, vb(m, pl, 8), DATE, RNG);
      c.A(0x0072ca90, m.u32(0x00d54f00), mark);
      m.w8(u32(pb() + 0x10), m.u8(u32(pb() + 0x10)) & 0xfe);
      const f = m.u8(u32(pb() + 0x10)) | 8;
      r.ebx = lo(r.ebx, f);
      m.w8(u32(pb() + 0x10), f);
      c.A(0x007cb630, c.under([pl], () => c.A(0x007caf70, null)), pl);
      speak(c, m, pl);
      return 1;
    } finally { done(); }
  });

  // 0066a3ef (in 00668750): a club for him where his nation has some, with a
  // contract of its own; -1: 00668750 gives up there
  function club(R, c, pl, e, age, E) {
    const m = R.m, r = c.r, pb = () => vb(m, pl, 4), own = () => vb(m, pl, 8);
    const nat = () => c.X(pb(), 0x60);
    const D1 = u32(E - 0x14), D2 = u32(E - 0x1c), I = u32(E - 0x20), S4 = u32(E - 4);
    if (nat() === 0 || m.u8(u32(nat() + 0xbf)) !== 0) return 0;
    const x = r.ebx = c.A(0x006cbba0, pl, 0);
    if (x === 0 || i16(c.A(0x00755de0, x, 0)) > 0x64 || c.x(x, 0x2c, pb(), 1, 0, DATE, NONE, 0) === 0) return 0;
    h('a474');
    r.ebp = 0x76c;
    m.w32(D1, DATE_VT); m.w16(u32(D1 + 6), 0x76c); m.w16(u32(D1 + 4), 0);
    m.w32(S4, 2);
    const mem = c.A(NEW, null, 0x68);
    m.w32(I, mem);
    m.w8(S4, 3);
    const k = r.edi = mem !== 0 ? c.A(0x00522ca0, mem) : 0;
    m.w8(S4, 2);
    if (k === 0) return -1;                                                 // untested
    m.w32(u32(k + 8), x);
    c.A(0x006c29f0, m.u32(u32(x + 0x9c)));
    const put = () => { m.w16(u32(k + 0x22), m.u16(u32(D2 + 6))); m.w16(u32(k + 0x20), m.u16(u32(D2 + 4))); };
    m.w32(D2, DATE_VT); m.w16(u32(D2 + 4), 1); m.w16(u32(D2 + 6), 0x76c);
    put();
    m.w8(S4, 4);
    c.X(k, 0x60, own());
    if (age >= 0x11 && c.x(k, 0x14) !== 0) {
      h('a51e');
      const of = m.u32(u32(x + 0x9c));
      m.w8(I, of !== 0 ? c.A(0x006c29f0, of) : 6);
      c.A(0x009773e0, D2, 1, m.u32(I), (m.u16(YEAR) + 1) & 0xffff, 0);
      put();
    }
    if (c.X(x, 0x34) !== 0 && (m.u8(u32(c.X(x, 0x34) + 0x62)) & 1) !== 0) return -1;   // untested
    c.A(0x0075ef70, own(), k);
    m.w32(u32(e + 4), m.u32(u32(x + 8)));
    if (c.a(0x007541e0, x, 1) !== 0) {
      h('a5ab');                                                            // untested
      if (c.x(pb(), 0xb0, 0x1bf46) === 0) {
        const n = c.under([9, 0xf], () => c.A(0x00418180, m.u32(NATIONS), 0x1bf46));
        c.A(0x00761d90, own(), n, 9, 0xf);
      }
    }
    m.w32(D2, DATE_VT);
    m.w32(S4, NONE);
    return 0;
  }

  // ---- what a new player gets: a club, languages, a contract ----------------------------------

  // 00754470 (thiscall on a club; a person, a place; ret 8): may he play
  // there
  def(0x00754470, 2, 'u8', (R, t, p, pos) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); pos = u32(pos);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    const goal = () => c.a(0x00722520, null, pos) !== 0;
    const k = c.a(0x007541e0, t, 0);
    r.edi = p; r.ebp = pos;
    if (k !== 0 && goal() && c.a(0x007227f0, p) === 0) { h('449e'); return 0; }
    if (c.a(0x007541e0, t, 1) !== 0 && goal()) {
      saveReg(R, u32(E - 0x10), 'ebx');
      const b0 = r.ebx;
      c.esp = u32(E - 0x10);
      r.ebx = m.u32(u32(t + 0x9c));
      const same = c.X(p, 0x60) === r.ebx;
      r.ebx = b0;
      c.esp = u32(E - 0xc);
      if (same && c.a(0x007227f0, p) === 0 && i8(c.X(p, 0xd4)) < 2) { h('44e8'); return 0; }
    }
    if (c.X(t, 8) === 0x55de9f) { h('44f8'); if (goal() && c.a(0x00724d70, p) === 0) return 0; }   // untested
    if (c.X(t, 8) === 0x770855) { h('451e'); if (goal()) return 0; }        // untested
    return !goal() || c.x(p, 0x138) !== 0 ? 1 : 0;
  });

  // 006cbba0 (thiscall on a player; are only some nations' clubs wanted; ret
  // 4): the club that suits him best (00728f70)
  // 00799ee0: the same for a new person who is no player (00799b60)
  const clubs = (addr, body) => def(addr, 1, 'u32', (R, t, some) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    return body(R, m, E, t, () => m.u8(u32(E + 4)) !== 0);
  });
  // the clubs of the list 00d54edc one after another
  const all = (c, m, f) => {
    const n = () => m.u32(m.u32(CLUBS2));
    for (let i = 0; i < m.i32(u32(n() + 8)); ++i) {
      c.r.edi = i;
      const L = m.u32(CLUBS2);
      const x = i < m.i32(u32(L + 0x14)) ? c.X(u32(L + 0xc), 0x24, i) : c.X(n(), 0x24, i);
      c.r.esi = x;
      if (x !== 0) f(x);
    }
  };
  clubs(0x006cbba0, (R, m, E, t, some) => {
    const best = u32(E - 4), pb = () => vb(m, t, 4);
    saveReg(R, u32(E - 8), 'ebp');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 8), r);
    m.w32(best, t);
    if (c.X(pb(), 0x60) === 0) return 0;                                    // untested
    save(R, u32(E - 8), 'ebx', 'edi');
    c.esp = u32(E - 0x10);
    let top = -0x61a8;
    r.edi = 0; r.ebx = u32(top);
    m.w32(best, 0);
    c.A(PART, null, m.u8(0x00d0d312));
    if (m.i32(u32(m.u32(m.u32(CLUBS2)) + 8)) <= 0) return 0;                // untested
    saveReg(R, u32(E - 0x14), 'esi');
    c.esp = u32(E - 0x14);
    all(c, m, x => {
      if (m.u32(u32(x + 0x9c)) === 0 || c.x(x, 0x1c) !== 0 || c.a(0x00754430, x) !== 0 || i16(c.A(0x00755de0, x, 0)) > 0x64) return;
      if (some() && m.u8(u32(m.u32(u32(x + 0x9c)) + 0xbf)) === 0) return;   // untested
      if (c.X(x, 0x34) !== 0 && (m.u8(u32(c.X(x, 0x34) + 0x62)) & 1) !== 0) return;
      if (c.a(0x00723690, pb(), x, 0, 1) !== 0) return;
      if (c.a(0x007227f0, pb()) !== 0) { h('bcbf'); if (c.a(0x007541e0, x, 1) === 0) return; }   // untested
      if (c.A(0x004027f0, x) === 0) return;
      const pos = c.under([1], () => c.A(0x007ce5c0, pb()));
      if (c.a(0x00754470, x, pos, 1) === 0) return;
      const v = i32(c.A(0x00728f70, t, x, RNG));
      if (v > top) { m.w32(best, x); top = v; r.ebx = u32(v); }
    });
    return m.u32(best);
  });
  clubs(0x00799ee0, (R, m, E, t, some) => {
    const best = u32(E - 4), pb = () => vb(m, t, 4);
    m.w32(best, t);
    saveReg(R, u32(E - 8), 'ebx');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 8), r);
    if (c.X(pb(), 0x60) === 0) return 0;                                    // untested
    save(R, u32(E - 8), 'ebp', 'edi');
    let top = -0x61a8;
    r.ebp = u32(top);
    m.w32(best, 0);
    if (m.i32(u32(m.u32(m.u32(CLUBS2)) + 8)) <= 0) return 0;                // untested
    saveReg(R, u32(E - 0x14), 'esi');
    c.esp = u32(E - 0x14);
    all(c, m, x => {
      const n = m.u32(u32(x + 0x9c));
      if (some() && (n === 0 || m.u8(u32(n + 0xbf)) === 0)) return;         // untested
      if (n === 0 || c.a(0x00723690, pb(), x, 1, 1) !== 0) return;
      const v = i32(c.A(0x00799b60, t, x, RNG));
      if (v > top) { m.w32(best, x); top = v; r.ebp = u32(v); }
    });
    return m.u32(best);
  });

  // the size of a 16-bit difference, as the original takes it
  const gap = (a, b) => i16(Math.abs(a - b));

  // 00728f70 (thiscall on a player; a club, the generator; ret 8): how well
  // they suit
  def(0x00728f70, 2, 'u32', (R, t, x, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x); g = u32(g);
    save(R, u32(E - 8), 'esi', 'edi');
    if (x === 0) return 0;                                                  // untested
    save(R, u32(E - 0x10), 'ebx', 'ebp');
    const r = regs(R, { esi: t, edi: x }), c = caller(R, u32(E - 0x18), r);
    const w = o => i16(c.X(t, o)), rep = () => i16(c.A(0x00754570, x)), b = o => m.i8(u32(x + o));
    const rnd = n => i32(c.A(RAND, g, n)), pb = () => vb(m, t, 4);
    const f0 = i16(c.A(0x00755de0, x, 0));
    m.w32(u32(E - 8), f0);
    c.X(t, 0x10); rep(); c.X(t, 8); rep();
    let k = r.ebx = i16(Math.imul(c.X(t, 4), 0x32));
    r.ebx = u32(k = k - rep());
    let s = gap(k, 0);
    const add = v => { s += v; r.ebp = u32(s); };
    r.ebp = u32(s);
    add(rep());
    r.ebx = u32(w(8));
    if (i32(r.ebx) > rnd(0x14) + 0x64) {
      if (i8(c.A(0x00754060, x)) >= 0x14) { h('900d'); add(i16((rep() >> 1) + 0x1b58)); }   // untested
      else {
        r.ebx = g;
        const d = rnd(u32(b(0xa4)));
        m.w32(u32(E + 4), d);
        if (d > rnd(0x14)) {
          h('9046');
          r.ebx = lo(r.ebx, b(0xa4));
          add(i16((rep() >> 1) + (b(0xa4) + 0x64) * 0x32));
        }
      }
    }
    const land = () => m.u32(u32(x + 0x9c));
    if (w(8) > 0x32 && land() !== 0 && m.u8(u32(land() + 0xbf)) !== 0) {
      h('9094');                                                            // untested
      if (c.a(0x00755950, x, 0) !== 0 && w(8) > 0x78) { if (b(0x110) < 0) add(0x1f4); else if (b(0x110) === 0) add(0xfa); }
      const n = () => i16(c.A(0x00752b60, x, 1));
      if (rep() > 0x1676) add(n() < 0x28 ? 0x2710 : n() < 0x2d ? 0x2ee : 0xfa);
      else add(rep() <= 0x109a ? 0xfa : n() < 0x23 ? 0x2ee : n() < 0x28 ? 0x1f4 : 0xfa);
    }
    const boss = () => c.A(0x00753030, x);
    if (boss() !== 0 && c.a(0x00755950, x, 0) === 0) {
      add(i16((i8(c.X(boss(), 0x50)) - 0xa) * 0x1e));
      r.ebx = u32(w(8));
      if (i32(r.ebx) > rnd(0x4b) + 0x64) { h('919b'); add(i16((i8(c.X(boss(), 0x60)) - 0xa) * 0x3c)); }
      const o = r.ebx = boss(), o2 = boss();
      m.w8(u32(E + 4), b(0xa4));
      m.w32(u32(E - 4), i8(c.X(o2, 0x60)));
      if (i8(c.X(o, 0x50)) + m.i32(u32(E - 4)) + m.i8(u32(E + 4)) > 0x28 && rep() > 0x109a && w(8) > 0x50) {
        h('9220');
        if (s < rep()) { h('922c'); s = 0; add(rep()); } else add(0xfa);     // 922c untested
      }
    } else if (c.a(0x00755950, x, 0) !== 0) {
      h('924d');                                                            // untested
      add(0xc8);
      if (w(8) > 0x78) {
        if (i8(c.A(0x00754060, x)) >= 0x14 && s < rep()) { s = 0; add(rep()); }
        add(i16(b(0xa4) * 0x19));
      }
    }
    const nat = () => c.X(pb(), 0x60);
    r.ebx = nat();
    if (r.ebx === c.A(0x007597d0, x)) { h('92b1'); add(0x3e8); }
    if ([0x2d4, 0x271, 0x2e5].some(k => c.X(x, 8) === k)) {
      h('92e1');                                                            // untested
      if (nat() !== 0) { if (c.X(nat(), 8) === 0x321) add(0x3e8); else if (c.X(nat(), 8) === 0x2fd) add(-0x2ee); }
    }
    if (land() !== 0 && c.X(land(), 8) === 0x319) {
      h('9360');                                                            // untested
      if (nat() !== 0) {
        if (c.X(nat(), 8) === 0x321 || c.X(nat(), 8) === 0x2fd) add(-0x2ee);
        else if (c.X(nat(), 8) === 0x319) add(0x3e8);
      }
    }
    if (rep() > 0x1388 && m.i32(u32(E - 8)) < 0x14) { h('93fc'); add(div(rep(), 2)); }
    else if (m.i32(u32(E - 8)) > 0x64) { h('9416'); s = 0; add(-0x3e8); }    // untested
    return u32(rnd(0x3e8) + s - 0x1f4);
  });
  // 00799b60 (thiscall on a person who is no player; a club, -; ret 8)
  def(0x00799b60, 2, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S4 = u32(E + 4);
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: x }), c = caller(R, u32(E - 8), r), pb = () => vb(m, t, 4);
    if (x === 0 || c.x(pb(), 0x9c) === 0) return 0;                         // untested
    if (c.a(0x00757180, x, c.under([0], () => c.X(pb(), 0x9c)), 0) === 0) return 0;
    h('9bad');
    saveReg(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0xc);
    const rep = () => i16(c.A(0x00754570, x)), w = o => i16(c.X(t, o));
    c.X(t, 0xc); rep(); c.X(t, 4); rep();
    let s = i16(Math.imul(c.X(t, 0), 0x32));
    r.ebx = u32(s);
    s = s - rep();
    r.ebx = u32(s);
    s = gap(s, 0);
    r.ebx = u32(s);
    const set = v => { s = v; r.ebx = u32(s); m.w32(S4, s); };
    set(s + rep());
    const land = m.u32(u32(x + 0x9c));
    if (w(4) > 0x32 && land !== 0 && m.u8(u32(land + 0xbf)) !== 0) {
      h('9c1d');                                                            // untested
      if (c.a(0x00755950, x, 0) !== 0 && w(4) > 0x78) {
        const b = m.i8(u32(x + 0x110));
        if (b < 0) set(s + 0x1f4); else if (b === 0) set(s + 0xfa);
      }
    }
    r.edi = land;
    if (c.X(pb(), 0x60) === land) { h('9c70'); set(s + 0x3e8); }
    r.edi = u32(s);
    const half = r.esi = u32(c.ftol(0x00799c8b, s * f32(m, 0x00adb630)));
    let a = i32(half), z = s;
    if (s < a) { h('9c91'); z = a; a = s; r.edi = u32(z); r.esi = u32(a); }   // untested
    return u32(c.A(RAND, RNG, u32(z - a)) + a);
  });
  // 00757180 (thiscall on a club; a place, one of its teams or 0; ret 8): is
  // it short of someone for it
  def(0x00757180, 2, 'u8', (R, t, pos, side) => {
    const m = R.m, E = R.sp;
    t = u32(t); pos = u32(pos); side = u32(side);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t, esi: side }), c = caller(R, u32(E - 0xc), r);
    if (side === 0) side = r.esi = m.i8(u32(t + 0x60)) > 0 ? c.X(u32(t + 0x58), 0x24, 0) : 0;
    r.ebx = pos;
    const is = (a, ...x) => c.a(a, null, pos, ...x) !== 0;
    if (is(0x00722550) && (h('71b7'), m.u32(u32(t + 0xb4)) === 0)) return 1;   // untested
    if (is(0x00722560, 1)) return 1;
    if (side !== 0) {
      if (is(0x007225c0) && c.A(0x0074f5b0, side, 1) === 0) { h('71c1'); return 1; }
      if (is(0x00722600) && (h('7203'), c.A(0x0074f6c0, side) === 0)) return 1;   // untested
    }
    return is(0x00722620) || is(0x00722640) || is(0x00722650) || is(0x00722520) ? 1 : 0;
  });

  // 00760c50 (thiscall on a player's second base; a date, the generator; ret
  // 8): what is missing in him put in
  def(0x00760c50, 2, 'none', (R, t, date, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
    const d = o => m.u32(u32(t + o)), w = (o, v) => m.w32(u32(t + o), v);
    const pb = () => vb(m, t, 4);
    if (d(0x38) !== 0 && m.u8(u32(t + 0x3c)) === 0) { h('0c62'); w(0x38, 0); c.X(u32(t + 0x48), 0x18, 1, 1); }   // untested
    const now = (y, n) => { m.w16(u32(t + 0x46), y); m.w16(u32(t + 0x44), n); };
    let known = false;
    if (m.u16(u32(t + 0x46)) < 0x7b2) {
      h('0c7e');                                                            // untested
      known = true;
      if (d(0x38) !== 0) c.A(0x009773e0, u32(t + 0x40), 1, 0, 0x7d0, 0);
      else now(m.u16(YEAR), m.u16(0x00d54f9c));
    }
    if (!known && later(m, u32(t + 0x44), u32(date + 4))) { h('0cd0'); now(m.u16(u32(date + 6)), m.u16(u32(date + 4))); }   // untested
    const nation = a => c.A(0x0074d2f0, a);
    if (d(0x38) !== 0) { const v = nation(d(0x38)); if (v === 0) { h('0cec'); w(0x38, v); } }   // untested
    if (d(0x28) !== 0) {
      h('0cf6');                                                            // untested
      if (nation(d(0x28)) === 0 || m.u32(u32(nation(d(0x28)) + 0x88)) === 0) w(0x28, 0);
    }
    if (d(0x20) === 0) {
      h('0d1f');                                                            // untested
      let v;
      if (d(0x28) !== 0) v = nation(d(0x28));
      else if (d(0x38) !== 0) v = nation(d(0x38));
      else v = c.A(0x00406520, CLUBS, c.A(RAND, g, m.u32(u32(m.u32(m.u32(NATIONS)) + 8))));
      w(0x20, v);
    }
    // 00760d82: his place told to his nation, then another one
    const moved = x => {                                                    // untested
      const k = m.u8(u32(t + 0x3c)), S4 = u32(E + 4);
      r.ebp = x;
      saveReg(R, u32(E - 0x10), 'edi');
      c.esp = u32(E - 0x10);
      const goal = c.a(0x00722520, null, k);
      let o = r.edi = m.u32(u32(x + 0x1c));
      m.w8(S4, goal);
      m.w32(u32(E - 4), m.u32(o));
      const place = (...a) => c.under(a, () => c.A(0x007ce5c0, pb()));
      c.X(o, 0x30, place(k, d(0x38), 0, 1), k, d(0x38), 0, 1);
      const to = m.u8(S4) !== 0 ? 3 : 2;
      m.w8(u32(t + 0x3c), to);
      o = r.edi = m.u32(u32(x + 0x1c));
      r.ebp = m.u32(o);
      c.X(o, 0x2c, place(to, d(0x38), 0, NONE, 0), to, d(0x38), 0, NONE, 0);
      r.edi = (R.regs || {}).edi; r.ebp = (R.regs || {}).ebp;
      c.esp = u32(E - 8);
    };
    if (c.a(0x007225c0, null, m.u8(u32(t + 0x3c))) !== 0) {
      saveReg(R, u32(E - 0xc), 'ebp');
      const x = d(0x38);
      if (x !== 0) { h('0d7b'); if (m.u32(u32(x + 0x20)) !== 0) moved(x); }   // untested
    }
    if (d(0x7c) !== 0) {
      const n = c.X(pb(), 0x60);
      if (c.a(0x00798850, d(0x7c), m.u32(u32(n + 0x8c)), g) === 0) { h('0e2a'); m.w32(u32(d(0x7c) + 8), NONE); }   // untested
    }
    c.X(pb(), 0x18);
  });
  // 00798850 (thiscall on what he is like; a part of the world or 0, the
  // generator; ret 8): seven bytes, those not given yet drawn
  def(0x00798850, 2, 'u8', (R, t, x, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x); g = u32(g);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: g }), c = caller(R, u32(E - 0xc), r);
    const rnd = n => c.A(RAND, g, n), b = o => m.i8(u32(t + o)), put = (o, v) => m.w8(u32(t + o), v);
    for (let o = 0xc; o <= 0x12; o++) {
      const v = b(o), last = o === 0x12;
      if (v >= 1 && v <= 0x14) continue;
      if (v === -1) { h('86a:' + o); put(o, last ? rnd(0xb) + 0xa : rnd(0x10) + 5); }   // untested
      else if (v === 0) put(o, rnd(0x14) !== 0 ? rnd(0xa) + 5 : rnd(0x14) + 1);
      else {
        h('8a5:' + o);                                                      // untested
        const a = r.ebx = last ? rnd(0xb) + 5 : rnd(0x14) + 1, z = last ? rnd(0xb) + 5 : rnd(0x14) + 1;
        put(o, o === 0xc || o === 0xe || o === 0x11 ? Math.min(a, z) : div(a + z, 2));
      }
    }
    const n = x === 0 ? -1 : c.X(x, 8);
    // some parts of the world have more or less of the last two
    if (n === 4 || n === 0xc) { h('8b71'); put(0x11, b(0x11) - rnd(0xf)); put(0x12, b(0x12) - rnd(0xf)); }   // untested
    else if (n === 6 || n === 8) { h('8b63'); put(0x11, b(0x11) - rnd(0xa)); }   // untested
    else if (n === 0xb) { h('8b7e'); const v = rnd(8); r.ebx = lo(r.ebx, b(0x11) + v); put(0x11, r.ebx); put(0x12, b(0x12) + rnd(8)); }   // untested
    else if (n === 0xd) { h('8b9f'); put(0x11, b(0x11) - rnd(5)); put(0x12, b(0x12) - rnd(5)); }   // untested
    if (x === 0) return 1;                                                  // untested
    for (const o of [0x11, 0x12]) if (b(o) > 0x14) { h('8bc8'); put(o, 0x14); } else if (b(o) < 1) { h('8bd2'); put(o, 1); }   // untested
    return 1;
  });

  // 00785f60 (thiscall on the languages' book; a person; ret 4): what he
  // speaks of his nations' languages
  def(0x00785f60, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp, N = u32(E - 9), K = u32(E + 4), H = u32(E - 8);
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(E - 4), t);
    if (p === 0) return;                                                    // untested
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: p }), c = caller(R, u32(E - 0x1c), r);
    const mind = i8(c.X(p, 0x160));
    m.w8(N, 0);
    const least = (0x14 - mind) * 0xa;
    r.ebx = u32(least);
    const tongue = (n, k) => c.X(u32(n + 0x94), 0x24, k);
    for (let which = 0; which < 2; m.w8(N, ++which)) {
      const nat = r.edi = c.X(p, which === 0 ? 0x60 : 0x64);
      if (nat === 0) continue;
      m.w8(K, 0);
      for (let k = 0; k < 3; m.w8(K, ++k)) {
        if (m.u8(u32(nat + 0x9c)) <= k) continue;
        const l = r.esi = tongue(nat, k);
        if (l === 0) continue;                                              // untested
        if (c.X(p, 0x60) !== 0) {
          const n = c.X(p, 0x60);
          if (l === (m.u8(u32(n + 0x9c)) !== 0 ? tongue(n, 0) : 0)) continue;
        }
        const v = i16(c.A(0x00785c10, m.u32(u32(E - 4)), p, l));
        if (v === 0 || v <= i16(least)) continue;
        h('605f');
        const q = div(v - i16(least), 0x4b);
        m.w8(H, 0xa);
        if (q <= 0xa) m.w8(H, q);
        c.A(0x00785800, m.u32(u32(E - 4)), p, l, m.u32(H), 1);
      }
    }
  });
  // 00785c10 (a person, a language; ret 8): how well he speaks it
  def(0x00785c10, 2, 'u16', (R, t, p, lang) => {
    const m = R.m, E = R.sp;
    p = u32(p); lang = u32(lang);
    const done = seh(R, E, 0x00a77268);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'esi', 'edi');
      const r = regs(R, { esi: p }), c = caller(R, u32(E - 0x28), r);
      const nat = () => c.X(p, 0x60), code = () => c.X(nat(), 8), of = () => c.X(lang, 8);
      const S4 = u32(E + 4);
      if (nat() === 0) return 0;                                            // untested
      r.edi = lang; r.ebx = 0;
      if (lang === 0) return 0;                                             // untested
      saveReg(R, u32(E - 0x2c), 'ebp');
      c.esp = u32(E - 0x2c);
      let home = 0;
      if (c.X(p, 0x90) !== 0) home = c.A(0x0074d310, c.X(p, 0x90));
      else { h('5c70'); if (c.X(p, 0x84) !== 0) home = m.u32(u32(c.X(p, 0x84) + 0x1c)); }   // untested
      r.ebp = home;
      if (home !== 0 && (m.u8(u32(home + 0x9c)) !== 0 ? c.X(u32(home + 0x94), 0x24, 0) : 0) === lang) {
        h('5cb3');                                                          // untested
        if (nat() !== 0 && c.x(p, 0x13c) !== 0) {
          const a = c.A(0x0053e400, nat());
          m.w32(S4, a);
          if (c.A(0x0053e400, home) !== a) return 0x3e8;
        }
      }
      // (all below untested but the two marked)
      if (code() === 0x31d) { h('5d1b'); if (of() === 0x16 || of() === 0x20) return 0x1f4; }
      else if (code() === 0x312) { h('5d65'); if (of() === 0x1e || of() === 0x20) return 0x1f4; }
      else if (code() === 0x2fc) { h('5d86'); if (of() === 0x16 || of() === 0x1e) return 0x1f4; }
      else if (code() === 0x2f5) { h('5db3'); if (of() === 7) return 0x3e8; }
      if (c.A(0x0053e420, nat()) === lang) { h('5d37'); return 0x1f4; }      // tested
      h('5dd9');
      if (c.A(0x0053e440, nat()) === lang) return 0x12c;
      const by = n => c.x(p, 0xb0, n) !== 0;
      if (by(0x31d)) { if (of() === 0x16 || of() === 0x20) return 0x12c; }
      else if (by(0x312)) { if (of() === 0x1e || of() === 0x20) return 0x12c; }
      else if (by(0x2fc)) { if (of() === 0x16 || of() === 0x1e) return 0x12c; }
      else if (by(0x2f5)) { if (of() === 7) return 0x1f4; }
      const L = u32(E - 0x1c), N = u32(L + 8);
      m.w32(u32(L + 4), 0); m.w8(N, 0); m.w32(L, 0x00c1a8c8); m.w8(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      c.X(p, 0xb8, L);
      let found = false;
      r.ebx = 0;
      m.w8(S4, 0);
      for (let i = 0; !found && i8(i) < m.i8(N);) {
        const x = c.X(L, 0x24, m.u32(S4));
        if (x !== 0 && m.u8(u32(x + 1)) === 2 && m.u32(u32(x + 4)) !== 0 && c.A(0x0053e400, m.u32(u32(x + 4))) === lang) found = true;
        else { r.ebx = lo(r.ebx, ++i); m.w8(S4, i); }
      }
      c.A(0x00785ba0, L);
      return found ? 0x1f4 : 0;
    } finally { done(); }
  });

  // 0078f650 (thiscall on a contract to be; a person; ret 4): its terms for
  // him, from what he asks (00767540) on
  def(0x0078f650, 1, 'none', (R, t, pl) => {
    const m = R.m, E = R.sp, S4 = u32(E + 4), T = u32(E - 4);
    t = u32(t); pl = u32(pl);
    m.w32(T, t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t, ebx: 0 }), c = caller(R, u32(E - 0x14), r);
    const d = o => m.u32(u32(t + o)), w = (o, v) => m.w32(u32(t + o), v), pb = () => vb(m, pl, 4);
    m.w32(T, 0);
    let club, job;
    if (d(8) !== 0) {
      club = r.ebp = c.A(0x00752b10, d(8), 0);
      const own = c.x(d(8), 0x18) !== 0;
      r.edi = pl;
      job = c.X(pb(), own ? 0x9c : 0x88);
    } else {
      h('f690');                                                            // untested
      r.edi = pl;
      const o = c.X(pb(), 0x90) !== 0 ? 0x90 : c.X(pb(), 0x84) !== 0 ? 0x84 : 0;
      if (o === 0) no(0x0078f6dc);
      club = r.ebp = c.X(pb(), o);
      job = c.X(pb(), o === 0x90 ? 0x9c : 0x88);
    }
    m.w8(u32(t + 0x45), job);
    if (club !== 0 && d(8) === 0) { h('f712'); w(8, m.u32(u32(club + 0x1c))); m.w32(T, c.A(0x0074d2e0, club)); }   // untested
    m.w8(u32(t + 0xc), m.u8(u32(d(8) + 0x10)));
    if (c.A(0x00722050, pb()) !== 0 && c.x(d(8), 0x18) !== 0) {
      const to = d(8);
      const q = c.under([to, 1, NONE, 0], () => c.A(0x00722050, pb()));
      m.w32(S4, c.A(0x0067e930, q, to, 1, NONE, 0));
    } else { h('f770'); m.w32(S4, 0); }                                     // untested
    m.w8(u32(t + 0x3a), 1); m.w8(u32(t + 0x3b), 0); m.w16(u32(t + 0x38), 0);
    for (const o of [0x48, 0x4c, 0x50, 0x54]) w(o, 0);
    c.A(0x00767540, t, pl);
    const tm = r.ebp = m.u32(T);
    let quiet = 0;
    r.ebx = 0;
    if (tm !== 0) {
      h('f79e');                                                            // untested
      if (c.X(tm, 0x34) !== 0 && c.X(c.X(tm, 0x34), 8) === 0x28) { quiet = 1; r.ebx = 1; }
    }
    m.w32(0x00d55128, d(0x10));
    const q = r.edi = pb();
    m.w32(0x00d5512c, c.A(0x00722030, q));
    m.w32(0x00d55130, c.A(0x00722050, q));
    m.w32(0x00d55140, m.u32(S4));
    w64(m, 0x00d55138, m.i32(u32(q + 8)) / m.i32(u32(m.u32(m.u32(PEOPLE)) + 8)));
    m.w32(0x00d55144, NONE);
    w(0x10, m.u32(0x00d55128));
    c.A(0x0078e6e0, t, 0, 0);
    r.edi = 0;
    c.A(0x0078d7f0, t, 0, 0, 0);
    for (const a of [0x0078d2a0, 0x0078d460, 0x0078d5a0, 0x0078d700]) c.A(a, t, 0);
    if (quiet === 0) {
      c.A(0x0078eee0, t, 0, 0, 1);
      c.A(0x0078eb30, t, 0, 0);
      c.A(0x0078ed50, t, 0, 0);
      c.A(0x0078f060, t, 0, 0, 0, 0);
    }
    m.w32(0x00d5512c, 0); m.w32(0x00d55130, 0);
  });

  // by his standing: more to a figure of his, and what byte +0x24 gets
  const MORE = { 1: [0x28, 0x46], 2: [0x19, 0x37], 3: [0xf, 0x19], 4: [0xa, 0], 5: [0xa, 0], 6: [5, 0xe7], 7: [0, 0xec] };
  // 00767540 (thiscall on such a contract; a person; ret 4): what he is paid
  // and until when, and his standing in the club (byte +0x25)
  def(0x00767540, 1, 'none', (R, t, pl) => {
    const m = R.m, E = R.sp;
    t = u32(t); pl = u32(pl);
    save(R, u32(E - 0x1c), 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t, esi: pl, ebx: 0 }), c = caller(R, u32(E - 0x28), r);
    const d = o => m.u32(u32(t + o)), pb = () => vb(m, pl, 4);
    const F = u32(E - 0x1c), HE = u32(E - 0x18), TEAM = u32(E - 0x14), CLUB = u32(E - 0x10), S4 = u32(E + 4), D = u32(E - 0xc);
    const f = () => f32(m, F), K = a => f64(m, a), k32 = a => f32(m, a);
    const age = () => i8(c.X(pb(), 0x28, 0));
    m.w32(CLUB, 0); m.w32(TEAM, 0);
    let tm = 0, had = true;
    if (d(8) !== 0) tm = c.A(0x00752b10, d(8), 0);
    else {
      h('7565');                                                            // untested
      if (c.X(pb(), 0x90) !== 0) tm = c.X(pb(), 0x90);
      else if (c.X(pb(), 0x84) !== 0) tm = c.X(pb(), 0x84);
      else had = false;
    }
    if (had) {
      m.w32(TEAM, tm);
      if (tm !== 0 && d(8) === 0) m.w32(u32(t + 8), m.u32(u32(tm + 0x1c)));   // untested
    }
    m.w8(u32(t + 0xc), m.u8(u32(d(8) + 0x10)));
    if (c.x(d(8), 0x18) !== 0) m.w32(CLUB, d(8));
    saveReg(R, u32(E - 0x2c), 'ebp');
    c.esp = u32(E - 0x2c);
    const he = r.ebp = c.A(0x00722050, pb());
    m.w32(HE, he);
    const other = r.ebx = c.A(0x00722010, pb());
    let base;
    if (he !== 0) base = c.X(he, 0x10);
    else base = other !== 0 ? c.X(other, 0xc) : m.u32(S4);                  // untested
    const paid = m.u32(u32(t + 0x10));
    m.w32(S4, paid);
    // the sum of 00765ce0 for him in a role
    const ask = (slot, kind) => {
      const v = c.under([kind, 1], () => { r.ebx = pb(); return c.X(pb(), slot); });
      const n = c.A(0x00765ce0, t, r.ebx, d(8), NONE, 0, v, kind, 1);
      m.w32(S4, n);
      wf32(m, F, i32(n));
    };
    let from = 'asked';
    if (paid !== 0 && i32(paid) <= i16(base) * 0xf) { h('7638'); wf32(m, F, i32(paid)); from = 'set'; }   // untested
    else if (he === 0 && other === 0) { h('764d'); m.w32(F, 0xbf800000); from = 'set'; }   // untested
    else if (other !== 0 && (h('765e'), c.x(pb(), 0x88) !== 0)) ask(0x88, 0);   // untested
    else {
      const long = () => c.X(vb(m, he, 4), 0x1cc, 1);
      if (he !== 0 && i32(c.X(he, 0x1c)) > 0xbebc20 && (h('76ca'), i32(long()) < 0x1c2)) ask(0x9c, 1);   // untested
      else if (he !== 0 && i32(c.X(he, 0x1c)) > 0x81b320 && (h('7735'), i32(long()) < 0x2a3)) ask(0x9c, 2);   // untested
      else ask(0x9c, 0);
    }
    if (from === 'asked') {
      if (he !== 0) {
        const a = age();
        r.ebx = lo(r.ebx, a);
        const w = o => i16(c.X(he, o));
        let done = false;
        const by = k => { wf32(m, F, f() * k); done = true; };
        if (m.u32(TEAM) !== 0 && w(0xc) > 0x109a) {
          h('77fd');                                                        // untested
          const q = m.i16(u32(m.u32(TEAM) + 0x48));
          r.ebp = lo16(r.ebp, q);
          if (w(0x10) + 0x1f4 > q) { done = true; if (a < 0x1c) by(K(0x00ac3710)); else if (a < 0x22) by(K(0x00adb5f8)); }
          else r.ebp = he;
        }
        if (!done) {
          if (a > 0x22) { h('785a'); by(K(0x00ab6d28)); }                   // untested
          else if (a > 0x1c) { h('7872'); m.w32(S4, a - 0x1c); r.ebx = lo(r.ebx, a - 0x1c); by(K(0x00ab62b8) - (a - 0x1c) * k32(0x00c13d40)); }   // untested
          else if (f() > k32(0x00c13d3c) && a < 0x18) {
            h('78b3');
            m.w8(S4, 0x18 - a);
            const low = w(0x10) <= 0x128e && w(4) <= 0x78;
            if (!low) h('78ec');                                            // untested
            m.w32(S4, m.i8(S4));
            let x = K(0x00ab62b8) - m.i32(S4) * k32(low ? 0x00adc664 : 0x00bfddf8);
            if (x < K(0x00ab6c28)) { h('7912'); x = k32(0x00adb658); }       // untested
            wf32(m, F, (f() - k32(0x00c13d3c)) * x + k32(0x00c13d3c));
          }
        }
      }
      if (i32(c.X(pb(), 0x1cc, 1)) > 0x16d) { h('7953'); share(); }          // untested
      r.ebp = he;
    }
    // 00767953: more for a side of its division's better half
    function share() {
      const n = m.u32(u32(t + 8));
      if (n === 0 || m.i8(u32(n + 0x60)) <= 0 || c.X(u32(n + 0x58), 0x24, 0) === 0) return;
      const s = m.i8(u32(d(8) + 0x60)) > 0 ? c.X(u32(d(8) + 0x58), 0x24, 0) : 0;
      if (m.u32(u32(s + 0x30)) === 0) return;
      const q = o => m.u32(u32(c.A(0x004027d0, d(8), 0) + o));
      if (q(0x38) === 0) return;
      const a = r.ebx = q(0x38);
      if (a === q(0x30)) return;
      const z = m.i16(u32(q(0x38) + 0x60));
      r.ebx = lo16(r.ebx, z);
      if (z >= m.i16(u32(q(0x30) + 0x60))) return;
      const y = m.u8(u32(q(0x30) + 0x60));
      r.ebx = lo(r.ebx, y);
      const v = i8(div(m.i16(u32(c.A(0x004027d0, d(8), 0) + 0x48)), 0x1f4) - y);
      m.w32(S4, v);
      wf32(m, F, (v * k32(0x00adc664) + K(0x00ab62b8)) * f());
    }

    // until when
    const at0 = u32(t + 0x14);
    r.ebx = at0;
    const put = x => { m.w16(u32(at0 + 6), m.u16(u32(x + 6))); m.w16(u32(at0 + 4), m.u16(u32(x + 4))); };
    if (m.u16(u32(t + 0x1a)) === 0x76c && m.u16(u32(t + 0x18)) === 0) {
      if (m.u32(CLUB) === 0) h('7a87');                                     // untested
      put(c.X(pb(), m.u32(CLUB) !== 0 ? 0xa0 : 0x8c));
    } else {
      h('7aa9');                                                            // untested
      const first = () => { m.w32(D, DATE_VT); c.A(0x009773e0, D, 0x14, 5, 0x7d3, 0); };
      first();
      if (later(m, u32(at0 + 4), u32(D + 4))) { first(); put(D); }
    }
    let days = 0x721;
    if (he !== 0) {
      const w = o => i16(c.X(he, o));
      const l = m.u32(TEAM) !== 0 ? m.u32(u32(m.u32(TEAM) + 0x30)) : 0;
      if (l !== 0 && c.X(l, 8) === 0x28) { h('7b34'); if (f() > k32(0x00c13d38)) m.w32(F, 0x451c4000); }   // untested
      if (m.u32(CLUB) !== 0 && i16(c.A(0x00754570, m.u32(CLUB))) > 0x1c52 && w(0xc) > 0x1e46) { h('7b70'); days = 0x2da; }   // untested
      else if (w(0xc) > 0x1482) { h('7b85'); days = 0x447; }                // untested
      else days = w(0xc) <= 0xea6 ? 0x721 : 0x5b4;
    } else h('7baf');                                                       // untested
    r.ebp = days;
    if (i32(c.A(DAYS, DATE, at0)) > days) {
      h('7bc7');                                                            // untested
      let weeks;
      if (age() < 0x15) weeks = 0x34;
      else if (age() > 0x1c) weeks = 0x68;
      else { r.ebp = he; weeks = he !== 0 && i16(c.X(he, 0xc)) > 0x1676 ? 0x68 : 0x9c; }
      put(c.A(0x005e9c60, DATE, D, weeks));
      r.ebp = he;
      if (later(m, u32(c.X(pb(), 0xa0) + 4), u32(at0 + 4))) put(c.X(pb(), 0xa0));
    }
    r.ebp = he;
    m.w8(u32(t + 0x24), 0);
    if (he !== 0) c.X(vb(m, he, 4), 8);
    m.w8(u32(t + 0x26), 4);
    const q = r.ebp = pb();
    m.w32(S4, q);
    let b = 0xa - c.X(q, 0x164);
    r.ebx = lo(0, b);
    b += c.X(q, 0x16c);
    r.ebx = lo(r.ebx, b);
    b += c.X(q, 0x174);
    m.w8(u32(t + 0x30), b);
    r.ebp = (R.regs || {}).ebp;
    c.esp = u32(E - 0x28);
    const now = m.i8(u32(t + 0x25)), more = MORE[now];
    m.w8(u32(t + 0x24), 0);
    if (more) {
      h('7d2a');                                                            // untested
      m.w8(u32(t + 0x24), more[1]);
      if (more[0]) m.w8(u32(t + 0x30), b + more[0]);
    }
    const x = r.ebx = m.u32(CLUB);
    if (x !== 0 && m.u8(u32(x + 0xa3)) === 1) {
      const rep = () => i16(c.A(0x00754570, x));
      const to = v => m.w8(u32(t + 0x25), v);
      const young = k => { r.esi = pb(); to(4 + (age() < 0x18 ? k : 0)); };   // untested
      if (rep() > 0x1482) {
        if (now === 1) { h('7d94'); if (f() < k32(0x00c13d34)) young(1); else if (f() < k32(0x00c13d30)) to(2); }   // untested
        else if (now === 2) { h('7dfa'); if (f() < k32(0x00c12398)) young(1); else if (f() < k32(0x00c13d2c)) to(3); }   // untested
        else if (now === 3) { h('7e1a'); if (f() < k32(0x00c13d28)) young(2); else if (f() < k32(0x00adb6dc)) young(1); }   // untested
        else if (f() > k32(0x00c13d2c)) { h('7e97'); young(1); }            // untested
      } else if (h('7e9c'), rep() > 0xcb2) {                                // untested
        if (now === 1 || now === 2) { if (f() < k32(0x00adb6e0)) young(2); else if (f() < k32(0x00c13d28)) young(1); else if (f() < k32(0x00c13d24)) to(3); }
        else if (now === 3) { if (f() < k32(0x00adb6e0)) young(2); else if (f() < k32(0x00c13d28)) young(1); }
        else if (f() > k32(0x00c13d28)) young(1);
      }
    }
    if (m.u32(u32(t + 0x10)) === 0) m.w32(u32(t + 0x10), c.ftol(0x00767f89, f()));
    m.w8(u32(t + 0x34), 0);
  });

  // ---- a cup's match after it: who goes on, the money, the news ---------------------------------

  // 008b5f10, 008b5f20 (on a time or place kept by number): the text of its
  // two halves (00466d50)
  for (const [a, o] of [[0x008b5f10, 4], [0x008b5f20, 8]]) {
    def(a, 0, 'u32', (R, t) => caller(R, R.sp, regs(R, {})).A(0x00466d50, R.m.u32(0x00d54f28), R.m.u32(u32(t + o))));
  }
  def(0x00811630, 0, 'u8', () => 0x36);
  // 0080e9e0 (ret 4): six bytes copied
  def(0x0080e9e0, 1, 'u32', (R, t, x) => { for (let i = 0; i < 6; i++) R.m.w8(u32(t + i), R.m.u8(u32(x + i))); return u32(t); });
  // 00762820 (ret 4): the byte +0x24 moved by so much, between -100 and 100
  def(0x00762820, 1, 'none', (R, t, n) => {
    const m = R.m, a = u32(t + 0x24);
    save(R, R.sp, 'ebx', 'esi');
    m.w8(a, Math.max(-0x64, Math.min(0x64, m.i8(a) + i8(n))));
  });
  // 00762860 (ret 4): the same byte set
  def(0x00762860, 1, 'none', (R, t, n) => R.m.w8(u32(t + 0x24), Math.max(-0x64, Math.min(0x64, i8(n)))));
  // 00783490 (on a result): 3 won, 2 a draw with goals, 1 one without, 0
  // lost
  def(0x00783490, 0, 'u8', (R, t) => {
    const a = R.m.i8(u32(t + 0x34)), b = R.m.i8(u32(t + 0x35));
    return a > b ? 3 : a !== b ? 0 : a > 0 ? 2 : 1;
  });
  // is one result better than another: 00783670 the higher win, 007836c0 the
  // higher defeat, 00783710 more goals
  const side = (addr, a, b) => def(addr, 1, 'u8', (R, t, x) => {
    const m = R.m, g = (p, o) => m.i8(u32(p + o));
    x = u32(x);
    if (x === 0) { h('3678'); return 0; }                                   // untested
    const f = g(t, a), s = g(t, b);
    saveReg(R, u32(R.sp - 4), 'ebx');
    if (a === 0x35) m.w8(u32(R.sp + 4), f);
    if (f <= s) return 0;
    saveReg(R, u32(R.sp - 8), 'esi');
    const mine = f - s, his = g(x, a) - g(x, b);
    return mine > his || (mine === his && f > g(x, a)) ? 1 : 0;
  });
  side(0x00783670, 0x34, 0x35);
  side(0x007836c0, 0x35, 0x34);
  def(0x00783710, 1, 'u8', (R, t, x) => {
    const m = R.m, g = (p, o) => m.i8(u32(p + o));
    x = u32(x);
    saveReg(R, u32(R.sp - 4), 'esi');
    if (x === 0) { h('3719'); return 0; }                                   // untested
    saveReg(R, u32(R.sp - 8), 'edi');
    const mine = g(t, 0x34) + g(x, 0x35);
    // the first test adds this one's goals for to the other's against
    if (mine === 0) return 0;
    return g(t, 0x34) + g(t, 0x35) > g(x, 0x34) + g(x, 0x35) ? 1 : 0;
  });
  // 00551a60, 005519a0 (thiscall; a file; ret 4): records written to it
  const written = (R, E, r, list) => {
    const c = caller(R, u32(E - 8), r);
    return list.every(f => f(c) !== 0) ? 1 : 0;
  };
  def(0x00551a60, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o)), b = o => c => c.a(0x00974400, f, m.u8(u32(t + o)));
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    return written(R, E, regs(R, { esi: t, edi: f }), [
      c => c.a(0x007388a0, CLUBS, d(0x20), f, 0, 0), c => c.a(0x007388a0, CLUBS, d(0x24), f, 0, 0),
      c => c.x(u32(t + 0x2c), 4, f), c => c.x(u32(t + 0x44), 4, f),
      b(0x58), b(0x59), b(0x5a), b(0x5b), c => c.a(0x00548270, CLUBS, d(0x5c), f), b(0x60), b(0x61), b(0x62)]);
  });
  def(0x005519a0, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o));
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const at3 = o => c => c.a(0x00548270, CLUBS, d(o), f);
    return written(R, E, regs(R, { esi: f, edi: t }), [
      c => c.a(0x007388a0, CLUBS, d(0x20), f, 0, 0), c => c.a(0x00738360, CLUBS, d(0x24), f),
      c => {
        if (m.u8(u32(f + 8)) === 0) return c.a(0x00414530, CLUBS, d(0x28), f);
        h('19f1');                                                          // untested
        return c.a(0x00974410, f, d(0x28) !== 0 ? m.u32(u32(d(0x28) + 8)) : NONE);
      },
      at3(0x2c), at3(0x30), at3(0x34), c => c.a(0x00974400, f, m.u8(u32(t + 0x38)))]);
  });
  // 00648aa0 (a message's end): its strings' and dates' vftables put back
  def(0x00648aa0, 0, 'none', (R, t) => {
    const w = (o, v) => R.m.w32(u32(t + o), v);
    w(0x44, 0x00ab534c); w(0x2c, 0x00ab534c); w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
  });
  // 00654610, 00654670 (a club, a competition, what for, against whom; ret
  // 0x10): a message of kind 3 or 4 filled
  for (const [a, k] of [[0x00654610, 3], [0x00654670, 4]]) {
    def(a, 4, 'none', (R, t, club, comp, x, y) => {
      const m = R.m, at0 = o => u32(t + o), id = p => (p === 0 ? NONE : m.u32(u32(p + 8)));
      m.w16(at0(0xa), m.u16(YEAR)); m.w16(at0(8), m.u16(0x00d54f9c)); m.w8(at0(0xc), m.u8(0x00d54fa0));
      m.w32(at0(0x20), comp); m.w8(at0(0x10), k); m.w32(at0(0x14), club);
      m.w32(at0(0x28), id(u32(x)));
      m.w32(at0(0x2c), id(u32(y)));
    });
  }
  // 0065b500, 0065b680 (on the news 00d0d326; a club, the competition, what
  // for, whom it met, a byte; ret 0x14): the club goes on, with what the
  // board thinks of it; 0065b680 (the last not read): it is out
  const news = (addr, fill, after) => def(addr, 5, 'none', (R, t, club, comp, x, y) => {
    const m = R.m, E = R.sp, L = u32(E - 0x40);
    club = u32(club); comp = u32(comp);
    const done = seh(R, E, 0x00a69f58);
    try {
      if (club === 0) no(u32(addr + 0x24));
      save(R, L, 'esi', 'edi');
      const wins = after !== undefined;
      const r = regs(R, wins ? { esi: u32(t), edi: club } : { esi: club, edi: u32(t) });
      if (wins) saveReg(R, u32(E - 0x4c), 'ebx');
      const c = caller(R, u32(E - (wins ? 0x4c : 0x48)), r);
      c.A(0x00654280, L);
      if (wins) r.ebx = comp;
      m.w32(u32(E - 4), 0);
      c.A(fill, L, club, comp, x, y);
      const p = () => c.A(0x0074f5b0, club, 1);
      const tell = () => { const b = vb(m, p(), 4); c.A(0x00657b40, u32(t), c.under([L], () => c.A(0x007ce5c0, b)), L); };
      if (p() === 0) return;
      if (!wins) { h('b6fe'); tell(); return; }                             // untested
      if (c.A(0x00722010, vb(m, p(), 4)) === 0) return;
      tell();
      const d = c.A(0x00654f30, c.A(0x00722010, vb(m, p(), 4)));
      r.esi = d;
      if (d !== 0) after(m, E, c, club, comp, d);
    } finally { done(); }
  });
  news(0x0065b500, 0x00654610, (m, E, c, club, comp, d) => {
    const s = m.i16(u32(comp + 0x60)), n = m.i8(u32(E + 0x14));
    m.w32(u32(E + 4), s);
    m.w32(u32(E + 0x14), n);
    // _CIpow(s, 2.0) (00a40170)
    const v = c.ftol(0x0065b618, s * s * n), add = o => m.w32(u32(d + o), m.u32(u32(d + o)) + v);
    add(0xcc); add(0xe0);
    if (m.u8(u32(club + 0x24)) === 1) { h('b63a'); add(0xd4); } else add(0xd0);   // untested
  });
  news(0x0065b680, 0x00654670);

  // 007b17a0 (on a match; a record, a flag; ret 8): the record of it
  def(0x007b17a0, 2, 'none', (R, t, d, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); d = u32(d);
    save(R, E, 'esi', 'edi');
    caller(R, u32(E - 8), regs(R, { esi: t, edi: d })).A(0x00775000, d, m.u32(u32(t + 4)));
    m.w32(u32(d + 0xc), m.u32(u32(t + 0x3c)));
    m.w32(u32(d + 0x10), m.u32(u32(t + 0x40)));
    if ((flag & 0xff) === 0) h('17d3');                                     // untested
    m.w32(u32(d + 0x14), (flag & 0xff) !== 0 ? 0 : m.u32(u32(t + 0x44)));
  });
  // 007b7c20 (thiscall on a competition; a stage, a round; ret 8): that
  // round of it, or 0
  def(0x007b7c20, 2, 'u32', (R, t, i, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (i8(i) < 0 || i8(i) >= m.i8(u32(t + 0x78))) { h('7c93'); return 0; }   // untested
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R), c = caller(R, u32(E - 4), r);
    const x = c.X(u32(t + 0x70), 0x24, i);
    r.esi = x;
    if (x === 0 || c.x(x, 0x3c) !== 0) return 0;
    if (c.x(x, 0x44) === 0) { h('7c7c'); return c.x(x, 0x40) !== 0 ? x : 0; }
    saveReg(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 8);
    r.ebx = m.u32(u32(E + 8));
    if (i8(k) < 0 || i8(k) >= i8(c.X(x, 0x70))) { h('7c75'); return 0; }     // untested
    return c.X(x, 0x74, r.ebx);
  });
  // 007b9cd0 (the same; ret 8): are there more than eight in it
  def(0x007b9cd0, 2, 'u8', (R, t, i, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(i), edi: t }), c = caller(R, u32(E - 0xc), r);
    let x = r.esi = c.A(0x007b7c20, t, i, k);
    if (x === 0) {
      x = r.esi = c.A(0x007b60b0, t, i);
      if (x === 0) return 0;
      h('9cf8');                                                            // untested
      if (c.x(x, 0x70) === 0) return 0;
      x = r.esi = c.X(x, 0x74, 0);
      if (x === 0) return 0;
    }
    return c.X(x, 0x98) !== 0 && m.i8(u32(c.X(x, 0x98) + 0xe)) > 8 ? 1 : 0;
  });
  def(0x007bb710, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u32(u32(t + 0x4c)) === 0) return 0;
    h('b717');                                                              // untested
    return m.u8(u32(t + 0x8d)) === 0xe ? 1 : 0;
  });
  // 007c8870 (a number below six; ret 4): the dword at +0xc
  def(0x007c8870, 1, 'u32', (R, t, i) => (i8(i) >= 0 && i8(i) < 6 ? R.m.u32(u32(t + 0xc + 4 * i8(i))) : 0));
  // 007c4780 (cdecl; two entries): the order of a competition's players:
  // by their numbers while its byte +0x43 is -1
  def(0x007c4780, 2, 'i32', (R, ecx, p, q) => {
    const m = R.m, E = R.sp, L = m.u32(0x00d553a8);
    if (typeof ecx === 'number') m.w32(u32(E - 4), ecx);
    save(R, u32(E - 4), 'ebx', 'edi');
    const kind = m.u8(u32(L + 0x43));
    if (kind !== 0xff) {
      // by the figure of the kind; an average only for one who played
      // enough of his club's matches
      if (kind >= 0xd && kind <= 0x10) no(0x007c48ac);
      h('47a2');
      save(R, u32(E - 0xc), 'esi');
      const es = [m.u32(u32(p)), m.u32(u32(q))], r = regs(R, { edi: es[0], ebx: es[1] }), S = u32(E - 0x10), c = caller(R, S, r);
      const fig = (addr, e, k) => C(R, u32(S - 0xc), r, addr, L, e, k);
      const at_ = i => u32(E + 4 + 4 * i);
      es.forEach((e, i) => wf32(m, at_(i), fig(0x007c43b0, e, kind)));
      if (kind === 0x11) es.forEach((e, i) => {
        const club = c.A(0x00732240, 0x00d54ec8, m.u32(u32(e + 4)));
        r.esi = L;
        const x = club !== 0 ? c.A(0x007c3e50, L, club, 0) : 0;
        if (x !== 0) wf32(m, u32(E - 4), fig(0x007bd1c0, x, 1)); else m.w32(u32(E - 4), 0);
        const played = fig(0x007c43b0, e, 1);
        if (f32(m, u32(E - 4)) * f64(m, 0x00ab5ec8) > played) { h('4833'); m.w32(at_(i), 0); }
      });
      const a = f32(m, at_(0)), b = f32(m, at_(1)), up = kind === 0x12;
      if (a < b) return up ? -1 : 1;
      if (a > b) return up ? 1 : -1;
    }
    const a = m.i32(m.u32(u32(p))), b = m.i32(m.u32(u32(q)));
    return a > b ? 1 : a === b ? 0 : -1;
  });
  // 007c50a0 (on that list; a player, is one wanted; ret 8): his entry
  def(0x007c50a0, 2, 'u32', (R, t, p, want) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), KEY = u32(S + 0xc);
    t = u32(t); p = u32(p);
    save(R, u32(E - 0x30), 'esi', 'edi');
    m.w32(u32(S + 8), KEY);
    if (p === 0) { h('50b7'); return 0; }                                   // untested
    const r = regs(R, { esi: t, edi: p }), c = caller(R, S, r);
    const base = () => m.u32(u32(t + 0xc)), n = () => m.i32(u32(t + 0x10));
    if (m.u8(u32(t + 0x43)) !== 0xff) {
      m.w8(u32(t + 0x43), 0xff);
      m.w32(0x00d553a8, t);
      if (base() !== 0 && n() >= 2) c.A(QSORT, null, base(), n(), 4, 0x007c4780);
    }
    m.w32(0x00d553a8, t);
    m.w32(KEY, m.u32(u32(p + 8)));
    if (base() !== 0) {
      const at1 = c.A(0x00a400a6, null, u32(S + 8), base(), n(), 4, 0x007c4780);
      if (at1 !== 0) return m.u32(at1);
    }
    h('5126');                                                              // untested
    if ((want & 0xff) === 0) return 0;
    return c.A(0x007bc880, t, p);
  });

  // 005d9040 (-, what a result does, whose, the match's numbers; ret 0x10)
  def(0x005d9040, 4, 'none', (R, t, _x, o, d, e) => {
    const m = R.m, E = R.sp;
    o = u32(o); d = u32(d); e = u32(e);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: o, edi: d }), c = caller(R, u32(E - 0x10), r);
    if (c.X(o, 0x2c) !== 0) { h('9057'); c.X(d, 0x60, c.X(o, 0x2c)); }       // untested
    r.ebx = e;
    for (const [v, b] of [[0x30, 0xe], [0x34, 0x14], [0x38, 0xf]]) {
      if (c.X(o, v) === 0 || m.u8(u32(e + b)) === 0) continue;
      h('9040:' + b);                                                       // 0xe, 0xf untested
      r.ebp = m.u32(d);
      c.X(d, 0x60, Math.imul(c.X(o, v), m.u8(u32(e + b))));
    }
  });
  // 007faff0 (who, a match, -; ret 0xc): the first of his that this match
  // serves, one given for the match itself left out (007fb0c5)
  def(0x007faff0, 3, 'none', (R, t, who, x) => {
    const m = R.m, E = R.sp, D = u32(E - 0x14), I = u32(E + 8);
    t = u32(t); who = u32(who); x = u32(x);
    const done = seh(R, E, 0x00a7d468);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp');
      m.w32(u32(E - 0x20), t);
      m.w32(u32(E - 0x1c), 0);
      saveReg(R, u32(E - 0x2c), 'edi');
      const C2 = u32(E - 0x1c);
      m.w32(D, DATE_VT);
      if (x === 0) h('b039');                                               // untested
      m.w16(u32(E - 0x10), x !== 0 ? m.u16(u32(x + 0x28)) : 0);
      m.w16(u32(E - 0xe), x !== 0 ? m.u16(u32(x + 0x2a)) : 0x76c);
      m.w32(C2, DATE_VT);
      m.w16(u32(E - 0x18), m.u16(u32(E - 0x10))); m.w16(u32(E - 0x16), m.u16(u32(E - 0xe)));
      m.w32(u32(E - 4), 0);
      m.w8(I, 0);
      const r = regs(R, { edi: who, ebp: x }), c = caller(R, u32(E - 0x2c), r);
      r.ebx = 0;
      if (i8(c.A(0x0076bec0, who)) <= 0) return;
      h('b080');                                                            // untested
      saveReg(R, u32(E - 0x30), 'esi');
      c.esp = u32(E - 0x30);
      let i = 0;
      do {
        const p = r.esi = c.A(0x00769350, who, m.u32(I));
        if (p !== 0) {
          const d = c.A(0x005584f0, p, D);
          const same = m.u16(u32(d + 6)) === m.u16(u32(E - 0x16)) && m.u16(u32(d + 4)) === m.u16(u32(E - 0x18));
          m.w32(D, DATE_VT);
          if (!same && c.a(0x007f9f70, t, p, m.u32(u32(x + 4)), u32(x + 0x24)) !== 0) {
            if (c.a(0x007f8430, null, who, p) !== 0) { h('be70'); c.A(0x0076be70, who, p); }
            return;
          }
        }
        r.ebx = ++i;
        m.w8(I, i);
      } while (i8(i) < i8(c.A(0x0076bec0, who)));
    } finally { done(); }
  });

  // 007ff310 (on a table of nations; a nation; ret 4): its entry
  def(0x007ff310, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x30);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: u32(x), edi: L, esi: 0 }), c = caller(R, u32(E - 0x10), r);
    const n = m.i16(u32(u32(t) + 0x38));
    r.ebx = lo16(r.ebx, n);
    for (let i = 0; i < n; i++) {
      r.esi = i;
      if (m.u32(c.X(L, 0x24, i)) === u32(x)) return c.X(L, 0x24, i);
    }
    h('f338');                                                              // untested
    return 0;
  });
  const more = (m, e, v) => m.w16(u32(e + 0x14), m.u16(u32(e + 0x14)) + v);
  // 00800580 (the same; a club, points as a float; ret 8): twice that to its
  // nation's entry
  def(0x00800580, 2, 'none', (R, t, club, f) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: u32(t) }), c = caller(R, u32(E - 4), r);
    const e = r.esi = c.A(0x007ff310, u32(t), c.A(0x0074d2f0, u32(club)));
    const x = f32(m, u32(E + 8));
    if (e !== 0) more(m, e, c.ftol(0x008005a5, x + x));
  });
  // 00802530 (the same; a match; ret 4): what a European match gives the two
  // nations
  def(0x00802530, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, V8 = u32(E - 8);
    t = u32(t); x = u32(x);
    save(R, V8, 'ebx', 'ebp', 'esi');
    const r = regs(R, { esi: x, ebp: t }), c = caller(R, u32(E - 0x14), r);
    r.ebx = lo(r.ebx, 0);
    const comp = () => m.u32(u32(x + 4)), b = o => m.u8(u32(x + o)), home = () => m.u32(u32(x + 0x10)), away = () => m.u32(u32(x + 0x18));
    if (c.X(comp(), 8) === 0x13db96) return;
    const cup = c.X(comp(), 8) === 0x13db92;
    if (!cup) h('2565');                                                    // untested
    // half of it in the first rounds
    const half = b(cup ? 0x48 : 0x49) === 0;
    if (half) r.ebx = lo(r.ebx, 1);
    const p = v => (half ? v / 2 : v);
    if (!half) h('2584');                                                   // untested
    saveReg(R, u32(E - 0x18), 'edi');
    c.esp = u32(E - 0x18);
    const flt = v => { dv.setFloat32(0, v, true); return dv.getUint32(0, true); };
    const give = (club, v) => c.A(0x00800580, t, club, flt(v));
    const entry = club => (r.edi = c.A(0x007ff310, t, c.A(0x0074d2f0, club)));
    if (b(0x73) === 0xa) {
      w64(m, V8, p(2));
      const e = entry(home());
      if (e !== 0) more(m, e, c.ftol(0x008025af, p(2) + p(2)));
    } else if (b(0x6d) === 0xa) give(away(), p(2));
    else { h('25de'); give(home(), p(1)); give(away(), p(1)); }             // untested
    const stage = m.u32(u32(x + 0x40));
    if (stage !== 0 && [0x11, 0x12, 0x14].some(k => c.X(m.u32(u32(x + 0x40)), 8) === k)) {
      h('264b');                                                            // untested
      const y = m.u32(u32(x + 0x44));
      if (y === 0 || c.X(y, 8) === 3) for (const k of [home, away]) { const e = entry(k()); if (e !== 0) more(m, e, 2); }
    }
    if (c.X(comp(), 8) === 0x13db92 && b(0x48) === 1) {
      h('26a7');                                                            // untested
      c.esp = u32(E - 0x14);
      if (b(0x4a) === 0) { give(home(), 1); give(away(), 1); }
    }
  });

  // 004052c0 is the rest of 004052a0 (game-day-clb.js)

  // 00628c60 (on the club news; two clubs of one competition; ret 8): is
  // there more to say of the two (0 on the recorded matches)
  def(0x00628c60, 2, 'u8', (R, t, a, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1f8), A1 = u32(S + 0x104), B1 = u32(S + 0x1c), F = u32(S + 0x12);
    t = u32(t); a = u32(a); b = u32(b);
    const done = seh(R, E, 0x00a68836);
    try {
      save(R, u32(E - 0x1e8), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(S + 0x18), t);
      if (a === 0 || b === 0) return 0;                                     // untested
      const r = regs(R, { ebp: a, edi: b }), c = caller(R, S, r);
      const part = c.A(PART, null, m.u8(0x00d0d314));
      r.esi = part;
      const state = v => m.w32(u32(E - 4), v), stateB = v => m.w8(u32(E - 4), v);
      c.A(0x0041e050, A1); state(0); c.A(0x0041c5c0, A1, a);
      c.A(0x0041e050, B1); stateB(1); c.A(0x0041c5c0, B1, b);
      const talk = () => {
        const nat = x => c.A(0x0074d2e0, x);
        if (part === 0 || nat(a) === 0 || nat(b) === 0) return;
        const p = r.ebx = c.A(0x00612b10, part, nat(a)), q = r.esi = c.A(0x00612b10, part, nat(b));
        if (p === 0 || q === 0) return;
        if (m.u32(u32(a + 0x30)) !== m.u32(u32(b + 0x30))) return;
        const k = m.i8(u32(S + 0x13f));
        const kind = k >= 0 && k <= 0xb ? [0, 2, 2, 0, 2, 1, 1, 2, 2, 2, 2, 0][k] : 2;
        const asked = (who, k, o) => i8(c.A(0x0041c840, who, k, m.u32(u32(S + o))));
        const on = () => {
          const comp = () => m.u32(u32(a + 0x30));
          if (comp() === 0 || c.x(comp(), 0x1c, 1) === 0) return 0;
          const g = c.a(0x007b6e70, comp(), 0);
          let how = 0;
          r.ebx = lo(p, g);
          m.w8(u32(S + 0x13), g);
          m.w8(u32(S + 0x14), c.A(0x007b7030, comp()));
          if (g !== 1) {
            h('8ed7');
            const j = m.u8(u32(S + 0x13e)), l = m.u8(u32(S + 0x56));
            how = [0, 3, 0xb].includes(j) ? ([0, 3, 0xb].includes(l) ? 1 : 0) : j === 5 || j === 6 ? (l === 5 || l === 6 ? 2 : 0) : 0;
            r.ebx = lo(r.ebx, how);
            if (g === 2 && how !== m.u8(F)) {
              // two answers: what each of the two would have said
              h('8f5f');
              const copy = u32(S - 0xec), st = m.u32(u32(S + 0x14));
              const says = x => {
                m.w32(u32(S - 4), st); m.w32(u32(S + 0x14), copy);
                c.esp = copy;
                c.A(0x00624c40, copy, x);
                const v = c.a(0x0061e9d0, t);
                c.esp = S;
                return v;
              };
              r.esi = st;
              const v = says(A1);
              r.edi = t; r.ebx = lo(r.ebx, v);
              return says(B1) === v ? v : 0;
            }
          }
          if (g === 3 || g === 4) { h('8fd6'); return how; }
          return g === 1 || g === 2 ? m.u8(F) : 0;
        };
        if (kind === 2) { h('8e97'); m.w8(F, 0); return on(); }
        if (kind === 1) {
          h('8e26');
          const x = m.u8(u32(S + 0x57));
          m.w8(F, x === 5 || x === 6 ? 2 : 0);
          return asked(p, 5, 0x13c) !== 0 && asked(p, 5, 0x13d) >= 0 && asked(q, 5, 0x54) !== 0 && asked(q, 5, 0x55) >= 0 ? on() : 0;
        }
        const l = m.u8(u32(S + 0x57));
        if (l === 0 || l === 0xb) m.w8(F, 1);
        else { h('8d7d'); m.w8(F, l === 3 ? 1 : 0); }                       // untested
        return asked(p, 0, 0x13c) <= 0 && asked(p, 0, 0x13d) !== 0 && asked(q, 0, 0x54) <= 0 && asked(q, 0, 0x55) !== 0 ? on() : 0;
      };
      const got = talk() || 0;
      stateB(0); c.A(0x00420ef0, B1); state(NONE); c.A(0x00420ef0, A1);
      return got;
    } finally { done(); }
  });
  // the rest of 00636df0 (its frame S; the club, its team, what is thought of
  // it): the first of its players who is much better or worse than before is
  // spoken of, his spirits changed (00621f90)
  const fig8 = (R, c, a, x) => C(R, u32(c.esp - 4), c.r, a, x);
  function aboutPlayer(R, m, S, c, r, club, tm, view) {
    const d = o => m.u32(u32(S + o)), w = (o, v) => m.w32(u32(S + o), v), b = o => m.i8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
    const F = o => f32(m, u32(S + o)), wF = (o, v) => wf32(m, u32(S + o), v);
    const lately = fn => i8(ftolAt(R, S, fn[1], fig8(R, c, fn[0], r.edi)));
    const a = c.a(0x00421850, view, 0, 0);
    wb(0x48, a);
    if (a === 1) return;
    h('709c');
    let pl = 0, P = null, kind = 0;
    for (let i = 0; w(0x2c, i), i16(i) < m.i16(u32(club + 0x64)); i++) {
      const e = c.X(u32(club + 0x5c), 0x24, i);
      if (e === 0) continue;
      const he = r.edi = c.A(0x007ce5c0, vb(m, e, 4));
      w(0x4c, he);
      if (he === 0 || c.A(0x00722050, he) === 0) continue;
      pl = r.esi = c.A(0x00722050, he);
      wb(0x13, 0);
      if (i16(c.X(pl, 0xc)) < 0xcb2) continue;
      const than = m.i16(u32(club + 0x48));
      r.ebx = u32((r.ebx & ~0xffff) | (than & 0xffff));
      if (i16(c.X(pl, 0xc)) + 0x6d6 < than) continue;
      if (c.x(pl, 0x20) !== 0) continue;
      P = () => vb(m, pl, 4);
      if (c.X(P(), 0x90) !== 0) {
        r.ebx = m.u32(u32(c.X(P(), 0x90) + 0x1c));
        if (c.A(0x00722d10, P()) !== r.ebx) continue;
      }
      r.ebx = d(0x30);
      if (c.X(he, 0x60) !== 0) c.X(he, 0x60);
      if (c.X(P(), 0xe4, club) !== 0) { r.ebx = c.X(P(), 0xe4, club); w(0x30, r.ebx); }
      const con = r.ebx;
      if (con === 0) continue;
      c.A(0x00419a40, u32(S + 0x50), he, 0, 0);
      w(0x3c, d(0x90));
      wb(0x23, c.X(con, 0x20));
      const fig = r.edi = c.A(0x007cb1f0, pl);
      if (fig !== 0) {
        h('7207');
        wb(0x12, lately([0x0062c790, 0x00637213]));
        fig8(R, c, 0x0062c7f0, fig);
        const by = (fn, t) => { const v = lately(fn); w(0x1c, b(0x12)); if (t(v / b(0x12))) wb(0x13, 1); };
        if (c.a(0x00411dd0, pl) !== 0) { h('722b'); by([0x0062c7d0, 0x00637237], x => x < f32(m, 0x00bf958c)); }
        if (c.a(0x00411e70, pl) !== 0) { h('726c'); by([0x0062c7b0, 0x00637278], x => x > f32(m, 0x00adb630)); }
      }
      if (b(0x12) < 5 || m.u8(u32(con + 0x33)) !== 0) continue;
      if (c.a(0x007225c0, null, c.X(P(), 0x9c)) !== 0) continue;
      const k = b(0x23) - 1;
      if (k < 0 || k > 4) continue;
      h('72ec:' + k);
      const [top, low] = [[0x40f33333, 0x40d9999a], [0x40f00000, 0x40d66666], [0x40eccccd, 0x40d33333], [0x40e9999a, 0x40d00000]][Math.min(k, 3)];
      w(0x18, top); w(0x14, low);
      const known = d(0x40), boss = d(0x28), few = f32(m, 0x00adc664), more = f32(m, 0x00aea7f4);
      const asked = f => { const y = tm(); r.ebx = known; return c.a(f, known, y); };
      const hard = () => { h('hard'); wF(0x14, F(0x14) + (i8(c.X(boss, 0x170)) < 0xa ? more : few)); };
      const soft = () => {
        h('soft');
        const o = c.A(0x00722010, boss);
        wF(0x18, F(0x18) - (o !== 0 && i8(c.X(c.A(0x00722010, boss), 0x64)) > 0xa ? more : few));
      };
      if (asked(0x00613c20) !== 0) { r.edi = boss; hard(); } else { const y = asked(0x00613be0); r.edi = boss; if (y !== 0) soft(); }
      if (asked(0x00613ba0) !== 0) hard(); else if (asked(0x00613b60) !== 0) soft();
      const v = i8(c.X(boss, 0x174));
      wF(0x1c, v * f32(m, 0x00bf9588));
      const luck = r.edi = u32(i8(c.X(pl, 0x108)));
      r.ebx = c.A(0x00982790, 0x00eee510, 0xc8);
      if (i32(c.A(0x00982790, 0x00eee510, luck)) <= i32(r.ebx)) continue;
      h('74a1');
      if (!(F(0x14) - F(0x1c) < F(0x3c)) && b(0x13) === 0) { kind = 2; break; }
      if (!(F(0x3c) < F(0x18))) { kind = 1; break; }
    }
    if (kind === 0) return;
    h('74ef:' + kind);
    wb(0x2c, kind);
    const NEWS = u32(S + 0x100), said = r.ebx = d(0x2c), to = d(0x38);
    wb(0x11e, m.u8(u32(S + 0x11e)) | 8);
    wb(0x120, 1); wb(0x11c, 0xff); wb(0x11d, 2);
    c.A(0x0056eaa0, NEWS, club, d(0x28), d(0x34), d(0x4c), said, d(0x24), d(0x48), 0);
    if (c.X(P(), 0x90) !== 0) {
      const y = c.under([0], () => c.X(P(), 0x90));
      r.edi = to;
      c.A(0x0064fd50, to, NEWS, y, 0);
      c.A(0x0064fed0, to, NEWS, P(), 0xffffffff);
    }
    r.edi = to;
    if (c.X(P(), 0x90) !== 0 && m.u32(u32(c.X(P(), 0x90) + 0x30)) !== 0) {
      const y = c.under([club], () => c.A(0x007ce5c0, P()));
      if (c.a(0x00679590, d(0x44), y, club) !== 0) { h('75f1'); c.A(0x006501d0, to, NEWS, m.u32(u32(c.X(P(), 0x90) + 0x30)), 0xffffffff); }
    }
    const part = c.A(PART, null, m.u8(0x00d0d315));
    if (part !== 0) { r.esi = P(); c.A(0x00621f90, part, r.esi, club, 0x2a, said, 0); }
  }
  // 00636df0 (on the news; a club; ret 4): what is said of its board or its
  // manager
  def(0x00636df0, 1, 'none', (R, t, club) => {
    const m = R.m, E = R.sp, S = u32(E - 0x234);
    club = u32(club);
    const done = seh(R, E, 0x00a68b16);
    try {
      save(R, u32(E - 0x224), 'ebx', 'ebp');
      const r = regs(R, { ebx: 0, ebp: club }), c = caller(R, u32(E - 0x22c), r);
      if (club === 0 || m.u32(u32(club + 0x20)) !== 0 || c.a(0x0074ecf0, club, 1) !== 0) return;
      const nat = m.u32(u32(club + 0x1c));
      if (nat !== 0 && c.a(0x007a7420, nat) !== 0) return;
      if (m.u8(u32(club + 0x24)) === 1) return;
      save(R, u32(E - 0x22c), 'esi', 'edi');
      c.esp = S;
      const k = a => m.u8(a);
      const k1 = k(0x00d0d30e), p1 = r.esi = c.A(PART, null, k1);
      m.w32(u32(S + 0x38), p1);
      const [p2, p3] = c.under([k1], () => {
        const k2 = k(0x00d0d314), a = r.edi = c.A(PART, null, k2);
        m.w32(u32(S + 0x40), a);
        return [a, c.under([k2], () => c.A(PART, null, k(0x00d0d310)))];
      });
      m.w32(u32(S + 0x44), p3);
      c.A(0x00627960, u32(S + 0x100));
      m.w32(u32(E - 4), 0); m.w32(u32(S + 0x28), 0); m.w32(u32(S + 0x34), 0);
      c.A(0x004191a0, u32(S + 0x50));
      m.w8(u32(E - 4), 1); m.w8(u32(S + 0x12), 0); m.w32(u32(S + 0x30), 0);
      if (p1 !== 0 && p2 !== 0) {
        const n = () => c.A(0x0074d2e0, club);
        if (n() !== 0 && m.u32(u32(n() + 0xb4)) !== 0) {
          h('6efd');
          const he = () => c.A(0x007ce5c0, vb(m, m.u32(u32(n() + 0xb4)), 4));
          if (he() !== 0) m.w32(u32(S + 0x34), he());
        }
        if (n() !== 0 && c.A(0x00753030, n()) !== 0) {
          h('6f5a');
          const he = () => c.A(0x007ce5c0, vb(m, c.A(0x00753030, n()), 4));
          if (he() !== 0) { r.ebx = he(); m.w32(u32(S + 0x28), r.ebx); }
        }
        if (c.A(0x0074d2f0, club) !== 0) c.A(0x0074d2f0, club);
        if (r.ebx !== 0 && c.A(0x00612b10, p2, n()) !== 0) {
          h('6fcf');
          r.esi = c.A(0x00612b10, p2, n());
          // how he stands with the board: nothing to say between -7 and 3
          const mood = () => m.i8(u32(n() + 0x110));
          if (r.esi !== 0 && n() !== 0) {
            let lvl = mood() >= 7 ? 6 : mood() >= 5 ? 5 : 0;
            if (lvl === 0) {
              r.ebx = lo(r.ebx, 3);
              lvl = mood() >= 3 ? 4 : mood() <= -3 ? 3 : mood() <= -5 ? 2 : mood() <= -7 ? 1 : 0;
            }
            if (lvl !== 0) { h('7085:' + lvl); m.w8(u32(S + 0x24), lvl); aboutPlayer(R, m, S, c, r, club, n, r.esi); }
          }
        }
      }
      c.A(0x004ca3c0, u32(S + 0x50));
      c.A(0x00627a30, u32(S + 0x100));
    } finally { done(); }
  });

  // 0080f090 (on a cup; a club that goes on, its match, what it is in now or
  // 0, two bytes; ret 0x14): the news of it, by how likely it was
  def(0x0080f090, 5, 'none', (R, t, club, x, o, b1, b2) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1350);
    club = u32(club); x = u32(x); o = u32(o);
    const done = seh(R, E, 0x00a7e0d6);
    m.w32(u32(E - 0x10), 0x0080f0af); m.w32(u32(E - 0x14), t);              // (its stack probe's)
    try {
      const at0 = k => u32(S + k), w8 = (k, v) => m.w8(at0(k), v), w32 = (k, v) => m.w32(at0(k), v), d = k => m.u32(u32(x + k));
      save(R, u32(E - 0x1340), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r), L = at0(0x24);
      const part = c.A(PART, null, m.u8(0x00d0d30e));
      w32(0x20, part);
      c.A(0x00648a10, L);
      r.esi = x;
      w32(0x134c, 0);
      let bl = 0;
      const put = v => { bl = i8(v); r.ebx = lo(r.ebx, v); };
      put(0);
      w8(0x10, 0);
      // which side it is
      const a = club === d(0x10) ? 0 : 1, z = 1 - a;
      w8(0x14, a); w8(0x18, z);
      w32(0x44, club);
      const goals = () => c.a(0x007b1be0, x, m.u32(at0(0x14)), 1, 1), his = () => c.a(0x007b1be0, x, m.u32(at0(0x18)), 1, 1);
      const S8 = s => u32(x + 6 * s + 0x6d);
      const v1 = goals();
      r.edi = z;
      w8(0x7c, v1);
      w32(0x1c, S8(a));
      w8(0x7e, m.u8(S8(a)));
      w32(0x48, d(0x10 + 8 * z));
      w8(0x7d, his());
      w8(0x7f, m.u8(S8(z)));
      w32(0x80, d(8));
      c.A(0x007b17a0, x, at0(0x64), 1);
      r.ebp = o;
      w8(0x86, 0); w8(0x87, m.u8(u32(x + 0x6c)) !== 0xff ? 1 : 0); w8(0x84, b1); w8(0x85, b2);
      if (o !== 0) { w32(0x58, c.A(0x008b5f10, o)); w32(0x5c, c.A(0x008b5f20, o)); w8(0x86, 1); }
      const f = m.u8(u32(E + 0x10)), s1 = m.u8(at0(0x7e)), s2 = m.u8(at0(0x7f));
      if ((s1 === 6 || s2 === 6 || s1 === 0xb || s2 === 0xb) && f !== 4 && f !== 2) {
        h('f203');                                                          // untested
        const v = c.a(0x007b1be0, x, m.u32(at0(0x14)), 0, 1);
        w8(0x7c, v);
        w8(0x7d, c.a(0x007b1be0, x, m.u32(at0(0x18)), 0, 1));
      }
      const comp = () => d(4), size = () => m.i16(u32(comp() + 0x60));
      const rank = () => {
        if ((f & 6) !== 0) { h('f241'); return 0xa; }                       // untested
        if ((f & 1) !== 0) {
          h('f24c');                                                        // untested
          const k = m.u8(u32(comp() + 0x8d));
          if (k === 2 || k === 3 || c.x(comp(), 0x40) !== 0) return 0xa;
          const n = i8(div(size(), 2));
          return n > 5 ? n : 5;
        }
        const part2 = { 5: 4, 7: 3, 0xa: 2 }[m.u8(u32(x + 0x4f))];
        if (part2) { h('f297:' + part2); put(div(size(), part2)); w8(0x10, bl); }   // untested
        const st = () => d(0x40);
        if (!(st() !== 0 && c.X(st(), 8) === 0x14)) {
          const semi = st() !== 0 && c.X(st(), 8) === 0x12;
          if (semi) h('f2f6');                                              // untested
          put(div(bl, semi ? 2 : 3));
          w8(0x10, bl);
        }
        const mine = d(0x10 + 8 * a), other = d(0x10 + 8 * z);
        const nat = k => c.A(0x0074d2f0, k);
        if (m.u8(S8(a)) === 0xa) {
          r.edi = other;
          const n = r.ebp = nat(mine);
          if (nat(other) === n) { h('f33f'); return 0; }                    // untested
          if (bl >= 3) { h('f348'); return 3; }                             // untested
          return bl;
        }
        r.ebp = other;
        const n = nat(mine);
        w32(0x18, n);
        if (nat(other) !== n) return null;
        h('f368');                                                          // untested
        const p = m.i16(u32(other + 0x48)), q = m.i16(u32(mine + 0x48));
        return p > q ? bl + div(p - q, 0x3e8) : null;
      };
      const v = rank();
      if (v !== null) { put(v); w8(0x10, bl); }
      r.ebp = club; r.edi = part;
      c.A(0x0064fd50, part, L, club, 0);
      const big = () => {
        if (comp() !== 0 && c.x(comp(), 0x1c, 1) !== 0 && c.x(comp(), 0x58) !== 0) return;
        if (bl >= 0xa) {
          h('f3e3');
          c.A(0x00650040, part, L, club, m.u32(at0(0x10)));
          c.A(0x00650290, part, L, comp(), m.u32(at0(0x10)));
        }
        const p = m.u32(at0(0x44)), q = m.u32(at0(0x48));
        if (p !== 0 && q !== 0 && bl < 0xa && m.u32(u32(p + 0x30)) === m.u32(u32(q + 0x30))) return;
        if (m.u8(S8(a)) === 0xa || bl < 4) return;
        h('f439');                                                          // untested
        if (c.a(0x007b1b30, x) !== 0 || m.u8(at0(0x87)) !== 0) return;
        h('f44f');
        const F = at0(0x88);
        c.A(0x008c4360, F);
        m.w8(u32(E - 4), 1);
        if (c.a(0x007a6680, x, F) !== 0) {
          const p2 = c.A(PART, null, m.u8(0x00d0d315));
          if (p2 !== 0) c.A(0x006236a0, p2, F, m.u32(at0(0x10)));
        }
        m.w8(u32(E - 4), 0);
        c.A(0x008c3660, F);
      };
      big();
      c.A(0x00648aa0, L);
    } finally { done(); }
  });

  // 00814000 (on a cup's stage; a club, its tie, did it win; ret 0xc): the
  // two sums and the place it gets for it, and the news
  def(0x00814000, 3, 'none', (R, t, club, x, win) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), ST = u32(E - 4), PARTS = 0x00d557d8;
    t = u32(t); club = u32(club); x = u32(x);
    const done = seh(R, E, 0x00a7e1fe);
    try {
      save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      if ((m.u8(0x00d557dc) & 1) === 0) {
        m.w32(0x00d557dc, m.u32(0x00d557dc) | 1);
        const k = m.u8(0x00d0d326);
        m.w32(ST, 0);
        m.w32(PARTS, c.A(PART, null, k));
        m.w32(ST, NONE);
      }
      r.ebx = club;
      const p = r.ebp = c.A(0x007f1430, t, club);
      const comp = () => c.X(t, 0x34);
      // only asked, nothing done with it
      const quiet = () => {
        h('4062');                                                          // untested
        if (c.x(comp(), 0x38) !== 0) { const l = m.u32(u32(club + 0x30)); if (l === 0 || c.x(l, 0x1c, 1) === 0) return; }
        if (c.x(comp(), 0x3c) === 0) return;
        const l = m.u32(u32(club + 0x40));
        if (l !== 0) c.X(l, 0x1c, 1);
      };
      if (p === 0) { quiet(); return; }
      const e = r.edi = c.A(0x007c3e50, p, club, 0);
      if (e === 0) { if (c.x(comp(), 0x30) !== 0) quiet(); return; }        // untested
      const mine = m.u32(u32(t + 0x18)), its = m.u32(u32(p + 4));
      if (its !== mine && (h('4172'), c.X(its, 0x104) !== m.u32(u32(t + 0x18)))) no(0x0081418c);   // untested
      const s = i8(win), give = (k, v) => c.A(0x007bd520, p, e, k, v);
      r.ebx = x;
      if (s !== 0 && s !== 1) {
        h('4252');                                                          // untested
        give(3, m.u8(u32(x + 0x50))); give(1, m.u8(u32(x + 0x51))); give(2, m.u8(u32(x + 0x54)));
        return;
      }
      const q = u32(x + s);
      m.w32(u32(E + 8), q);
      give(3, u32(m.i8(u32(q + 0x4f)))); give(1, m.u8(u32(q + 0x51))); give(2, m.u8(u32(q + 0x53)));
      const say = addr => {
        const met = r.ebx = m.u32(u32(x + 0x1c));
        const what = c.under([met, 0], () => c.X(t, 0xc));
        c.A(addr, m.u32(PARTS), club, m.u32(u32(t + 0x18)), what, met, 0);
      };
      if (m.u8(u32(q + 0x51)) !== m.u8(u32(q + 0x53))) { say(0x0065b500); return; }
      c.X(comp(), 0xd4, m.u32(e));
      if ((win & 0xff) !== 1) return;
      const k = m.i8(u32(x + 0x52));
      if (k <= 2) { h('4308'); if (k !== 2 || m.i16(u32(x + 0x28)) <= 1) return; }   // untested
      say(0x0065b680);
    } finally { done(); }
  });

  // 008149e0 (the same; the club's entry, which of the two, the tie, its
  // match, is the news to be told; ret 0x14): what the stage does with it
  def(0x008149e0, 5, 'none', (R, t, e, n, x, match, tell) => {
    const m = R.m, E = R.sp, S = u32(E - 0x12e4), I = u32(S + 0x14);
    t = u32(t); e = u32(e); x = u32(x); match = u32(match);
    const done = seh(R, E, 0x00a7e26b);
    m.w32(u32(E - 0x10), 0x008149ff); m.w32(u32(E - 0x14), t);              // (its stack probe's)
    try {
      save(R, u32(E - 0x12d4), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: x, edi: e, esi: t }), c = caller(R, S, r);
      const o = () => m.u32(u32(t + 0x1c));
      let i = 0;
      r.ebx = lo(r.ebx, 0);
      m.w32(u32(S + 0x10), t);
      m.w8(I, 0);
      const club = () => m.u32(e), place = () => m.u8(u32(e + 6));
      while (i8(i) < m.i8(u32(o() + 0x20))) {
        const y = r.esi = c.X(u32(o() + 0x18), 0x24, m.u32(I));
        const b = k => m.u8(u32(y + k)), fits = () => b(8) === 0xff || b(8) === place();
        if (b(4) === m.u8(x) && (b(5) === 2 || b(5) === (n & 0xff))) {
          const kind = () => c.x(y, 0xc);
          if (kind() === 0x34) {                                             // untested
            h('4a70');
            const it = () => m.u32(u32(y + 0xc)), stage = () => c.X(t, 0x34);
            const tell34 = () => { const who = club(); c.A(0x007b9d40, c.under([who], stage), who); };
            // the list's competition itself, or the one a competition of a club's (vf 0x24) belongs to; the
            // second time too it is the first (+0x30) that is asked for its vf 0x24
            const its = (one, o) => one === it() || (c.x(m.u32(u32(club() + 0x30)), 0x24) !== 0 && c.X(m.u32(u32(club() + o)), 0x104) === it());
            if (c.x(it(), 0x1c, 1) !== 0) {
              h('4b39');
              if (fits()) c.X(it(), 0xbc, club(), b(0x10), b(0x11), b(0x12), 1);
            } else {
              const one = () => m.u32(u32(club() + 0x30)), two = () => m.u32(u32(club() + 0x40));
              if (c.x(stage(), 0x38) !== 0 && b(0x12) === 1 && one() !== 0 && its(one(), 0x30)) { h('4ac5'); tell34(); }
              else if (c.x(stage(), 0x3c) !== 0 && b(0x12) === 1 && two() !== 0 && its(two(), 0x40)) { h('4ac5:2'); tell34(); }
            }
          } else if (kind() === 0x35) { h('4b7b'); if (fits()) c.A(0x007b5aa0, m.u32(u32(y + 0xc)), club(), m.u8(u32(y + 0x10))); }
          else if (kind() === 0x36) { if (fits()) c.A(0x0074ec80, club(), m.u32(u32(y + 0xc))); }
          else if (kind() === 0x33) {
            h('4be0');                                                      // untested
            if (fits() && (tell & 0xff) !== 0) { m.w8(u32(E + 0x14), 0); c.A(0x0080f090, t, club(), match, u32(y + 0xc), 0, 0); }
          } else if (kind() === 0x37) {
            h('4c1c');                                                      // untested
            if (fits()) c.A(0x007b5ae0, m.u32(u32(y + 0xc)), club(), 2, b(0x10), 0);
          }
        }
        r.ebx = lo(r.ebx, ++i);
        m.w8(I, i);
      }
      r.esi = t;
      const row = c.A(0x0074fa80, club(), m.u32(u32(t + 0x18)));
      const l = row !== 0 ? m.u8(u32(row + 8)) : 0x64;
      r.ebx = lo(r.ebx, l);
      const comp = () => c.X(t, 0x34);
      if (c.x(comp(), 0x58) === 0 && c.x(comp(), 0x30) === 0 && i8(place()) > -1 && i8(place()) < 3) {
        // the news of the match and what the club thinks of it
        // (game-day-s08.js), by how far it came
        h('4cac');
        const key = m.u8(0x00d0d326), news = c.A(PART, null, key), M = u32(E - 0x12c8);
        r.esi = news;
        const part = r.ebp = c.under([key], () => c.A(PART, null, m.u8(0x00d0d318)));
        c.A(0x008c4360, M);
        m.w32(u32(E - 4), 0);
        c.A(0x007a6680, match, M);
        const say = (one, two) => { c.A(one, news, club(), match, M); c.A(two, part, club(), match); };
        if (place() === 0 && l === 0) say(0x00659c20, 0x006b5080);
        else if (place() === 1 && l === 1) { h('4d31'); say(0x0065a710, 0x006b5120); }
        else if (place() === 2 && l === 2) {
          h('4d64');
          if (m.u16(u32(x + 0x28)) === 1) { h('4d72'); say(0x0065ae50, 0x006b51c0); }
        }
        m.w32(u32(E - 4), NONE);
        c.A(0x008c3660, M);
        r.ebp = x; r.esi = t;
      }
      if (m.u8(u32(E + 0x14)) === 0) return;
      if (place() === 0 && m.u16(u32(x + 0x28)) === 1 && l === 0) {
        // the final won: is the club in this competition's own list
        h('4de7');
        const real = m.u8(u32(club() + 0x24));
        let of = 1;
        m.w8(u32(S + 0x14), 1);
        r.ebx = lo(r.ebx, 1);
        if (real === 0) {
          const row = c.A(0x0074d2e0, club());
          if (c.X(row, 0x20, 1) !== 0) {
            // the kinds of competition whose winner's manager is told of it
            h('4e11');
            r.esi = match;
            const cp = () => m.u32(u32(match + 4)), kind = m.u8(u32(cp() + 0x8d));
            // how many of the season's great ones it has now: this one and
            // those of its country (the k-th of a kind) or by number, whose
            // table (vf 0x114) has it in the first place
            const has = o => {
              if (o === 0 || o === cp()) return false;
              const T = r.esi = c.X(o, 0x114);
              if (T === 0 || c.A(0x007c3e50, T, club(), 0) === 0) return false;
              return m.u8(u32(c.A(0x007c3e50, T, club(), 0) + 8)) === 0;
            };
            const nth = k => c.A(0x007a6d70, c.under([k], () => c.X(c.A(0x0074d2e0, club()), 0x20, 1)), k);
            const cast = o => c.A(0x00a40114, null, o, 0, 0x00d0b73c, 0x00d102a4, 0);
            const numbered = id => { const rest = [0, 0x00d0b73c, 0x00d102a4, 0]; return c.under(rest, () => { const o = c.A(0x00404230, m.u32(0x00d54ee0), id); c.esp = u32(c.esp + 0x10); try { return cast(o); } finally { c.esp = u32(c.esp - 0x10); } }); };
            let n = 1;
            const more = k => { n = k; r.ebx = lo(r.ebx, n); };
            if (kind === 2 || c.X(cp(), 8) === 0x13db94 || c.X(cp(), 8) === 0x13db92) {
              h('4fd0');
              if (has(nth(0))) {
                h('5040');
                more(2);
                const third = nth(3);
                r.ebp = match;
                if (has(third)) { h('509e'); more(3); }
                if (has(nth(2))) { h('50f5'); more(n + 1); }
                if (has(numbered(0x13db92))) { h('515a'); more(n + 1); }
                if (has(numbered(0x13db94))) { h('51bf'); more(n + 1); }
              }
            } else if (kind === 3) {
              h('4e5b');                                                     // untested
              if (has(nth(0))) {
                if (has(nth(2))) { h('4f22'); more(3); }
                const o = r.esi = cast(m.u32(u32(club() + 0x88)));
                if (o !== 0 && (c.X(o, 8) === 0x13db92 || c.X(o, 8) === 0x13db94) && has(o)) { h('4fbc'); n = n + 1 <= 3 ? 3 : n + 1; }
              }
            }
            of = n === 3 ? 4 : n === 2 ? 2 : 1;
          }
        }
        m.w8(u32(S + 0x18), of);
        r.esi = match;
        const its = m.u32(u32(match + 4));
        if (its === 0) { h('51ea'); c.A(0x0080f090, t, club(), match, 0, m.u32(u32(S + 0x18)), 0); return; }   // untested
        const L = c.A(0x007d4590, its);
        if (L !== 0) {
          h('5204');
          const q = m.u32(u32(L + 8));
          m.w32(u32(L + 0xc), q);
          if (m.u16(L) !== 0 && q !== 0) {
            h('5214');
            // its earlier wins, one after the other
            let y = m.u32(q);
            m.w32(u32(L + 0xc), m.u32(u32(q + 8)));
            while (y !== 0 && m.u32(u32(y + 0x18)) === club()) {
              h('5227');
              if (m.i16(u32(y + 0x14)) < m.u16(0x00d54f9e)) { h('5236'); m.w8(u32(S + 0x14), m.u8(u32(S + 0x14)) + 1); }
              const e = m.u32(u32(L + 0xc));
              if (e === 0) break;
              y = m.u32(e);
              m.w32(u32(L + 0xc), m.u32(u32(e + 8)));
            }
          }
        }
        c.A(0x0080f090, t, club(), match, 0, m.u32(u32(S + 0x18)), m.u32(u32(S + 0x14)));
        return;
      }
      c.A(0x0080f090, t, club(), match, 0, 0, 0);
    } finally { done(); }
  });

  // 008101c0 (the same; a round, a match, where its number goes or 0; ret
  // 0xc): the tie the match belongs to
  def(0x008101c0, 3, 'u32', (R, t, round, x, to) => {
    const m = R.m, E = R.sp;
    t = u32(t); round = u32(round); x = u32(x); to = u32(to);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const n = m.i16(u32(round + 0x28));
    m.w32(u32(E - 4), n);
    if (n > 0) {
      const home = m.u32(u32(x + 0x10)), away = m.u32(u32(x + 0x18));
      m.w32(u32(E + 4), home);
      const list = m.u32(u32(m.u32(u32(t + 0x28)) + 4 * m.i8(round)));
      const who = a => { const k = m.i16(a); return k === -1 ? 0 : m.u32(u32(m.u32(u32(t + 0x20)) + 8 * k)); };
      for (let i = 0; i < n; i++) {
        const e = u32(list + 0x46 * i), a = who(e);
        if ((a === home && who(u32(e + 8)) === away) || (a === away && who(u32(e + 8)) === home)) {
          if (a === home) h('0218');                                        // untested
          if (to !== 0) { h('029d'); m.w16(to, i); }                        // untested
          return e;
        }
      }
    }
    h('027e');                                                              // untested
    if (to !== 0) m.w16(to, 0xffff);
    return 0;
  });

  // 00810aa0 (the same; a match, its tie; ret 8): how it stands after it: 0
  // open, 2 to be played on, 3 the first of the two through, 4 the second
  def(0x00810aa0, 2, 'u8', (R, t, x, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x); e = u32(e);
    saveReg(R, u32(E - 4), 'ebx');
    const k = m.i16(e), b = o => m.u8(u32(x + o)), w = (o, v) => m.w8(u32(x + o), v);
    const same = (k === -1 ? 0 : m.u32(u32(m.u32(u32(t + 0x20)) + 8 * k))) === m.u32(u32(x + 0x10));
    const home = () => (same ? 4 : 3), away = () => (same ? 3 : 4), kind = b(0x4e);
    if (m.u8(u32(e + 0x20)) === 0) {
      h('0acc');                                                            // untested
      if (kind === 1) w(b(0x6d) === 0xa ? 0x1c : 0x14, 0xfe);
      else if (kind === 2) {
        if (b(0x6d) === 0xa) w(0x1c, 3);
        else if (b(0x73) === 0xa) w(0x14, 3);
        else { w(0x14, 1); w(0x1c, 1); }
      }
      return 0;
    }
    if (kind === 1) {
      h('0b29');                                                            // untested
      const o = b(0x6d) === 0xa ? 0x1c : 0x14;
      if (b(o) !== 0xfe) { w(o, 0xfe); return 2; }
      w(o, 0xfd);
      return o === 0x1c ? home() : away();
    }
    if (kind === 2) {
      h('0b77');                                                            // untested
      if (b(0x6d) === 0xa) w(0x1c, b(0x1c) + 3);
      else if (b(0x73) === 0xa) w(0x14, b(0x14) + 3);
      else { w(0x14, b(0x14) + 1); w(0x1c, b(0x1c) + 1); }
      if (i8(b(0x14)) > 5) return away();
      return i8(b(0x1c)) <= 5 ? 2 : home();
    }
    if (b(0x6d) === 0xa) return home();
    if (b(0x73) === 0xa) return away();
    h('0bcb');                                                              // untested
    return 2;
  });

  // 00816940 (on a cup's stage; a match, two bytes and two words to be set;
  // ret 0x14): the tie after its match: who goes on and where to
  def(0x00816940, 5, 'none', (R, t, x, p1, p2, p3, p4) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44);
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7e3a6);
    try {
      const at0 = k => u32(S + k), w32 = (k, v) => m.w32(at0(k), v), d = k => m.u32(u32(t + k));
      save(R, u32(E - 0x34), 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x3c), r);
      const pc = c.A(0x007ce5c0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
      r.edi = x;
      m.w8(u32(t + 0xa), 1);
      m.w8(u32(p1), 0); m.w8(u32(p2), 0);
      m.w32(u32(E - 0x30), pc);
      m.w16(u32(p3), 0); m.w16(u32(p4), 0);
      const o = () => d(0x1c), k = m.u8(u32(x + 0x4a));
      m.w8(u32(E + 4), k);
      if (i8(k) >= m.i8(u32(o() + 0x14))) return;
      save(R, u32(E - 0x3c), 'ebx', 'ebp');
      c.esp = S;
      const rd = r.ebp = c.X(u32(o() + 0xc), 0x24, m.u32(u32(E + 4)));
      c.esp = S;
      const e = r.ebx = c.A(0x008101c0, t, rd, x, 0);
      const b = a => m.u8(u32(a)), RD = a => b(rd + a);
      w32(0x18, e);
      if (e === 0) return;                                                  // untested
      const n = i8(b(e + 0x1e) + b(e + 0x20));
      m.w8(at0(0x48), n);
      if (n >= 3) return;                                                   // untested
      const how = c.A(RD(0x34) === 2 && n < 2 ? 0x00810aa0 : 0x00810be0, t, x, e) & 0xff;
      m.w8(at0(0x13), how);
      const lk = m.i8(u32(o() + 0xa));
      if (lk >= 0) {
        h('6a1c');                                                          // untested
        if (lk < m.i8(u32(c.X(t, 0x34) + 0x78))) {
          const q = c.A(0x007b7bc0, c.under([u32(lk), NONE], () => c.X(t, 0x34)), u32(lk), NONE);
          c.X(q, 4, x, p1, p2, p3, p4);
        }
      }
      const who = a => { const i = m.i16(u32(a)); return i === -1 ? 0 : m.u32(u32(d(0x20) + 8 * i)); };
      const leg = u32(e + 12 * n), first = who(e) === m.u32(u32(x + 0x10));
      w32(0x58, leg);
      const home = u32(x + 0x68), away = u32(x + 0x6e);
      if (first) {
        h('6a8a');                                                          // untested
        w32(0x50, home); c.A(0x0080e9e0, u32(leg + 0x21), home);
        w32(0x54, away); c.A(0x0080e9e0, u32(leg + 0x27), away);
      } else {
        w32(0x54, away); c.A(0x0080e9e0, u32(leg + 0x21), away);
        w32(0x50, home); c.A(0x0080e9e0, u32(leg + 0x27), home);
      }
      m.w8(u32(e + 6), b(x + (first ? 0x14 : 0x1c)));
      m.w8(u32(e + 0xe), b(x + (first ? 0x1c : 0x14)));
      if (how === 0) {
        // open still: a match at the other's ground, the round's days (+0x36)
        // after this one but no earlier than the day after
        h('6af5');
        const D1 = at0(0x20), D2 = at0(0x18), D3 = at0(0x2c), base = u32(x + 0x24);
        const day = (to, from) => { m.w16(u32(to + 6), m.u16(u32(from + 6))); m.w16(u32(to + 4), m.u16(u32(from + 4))); };
        for (const a of [D1, D2]) { m.w32(a, 0x00ab53bc); m.w16(u32(a + 6), 0x76c); m.w16(u32(a + 4), 0); }
        m.w32(u32(E - 4), 0);
        m.w8(u32(e + 0x20), 1);
        r.ebx = base;
        m.w32(D3, 0x00ab53bc);
        day(D3, base);
        m.w8(u32(E - 4), 2);
        day(D1, c.A(0x009761a0, D3, 1));
        m.w8(u32(E - 4), 1);
        const wait = m.u16(u32(rd + 0x36)), start = c.under([wait], () => c.A(0x009761a0, D1, 0x3c));
        day(D2, c.A(0x009761a0, start, wait));
        if ((c.A(0x00420d80, D1, base) & 0xff) === 0) { h('6b9e'); day(D1, c.A(0x00995c20, base, D3, 1)); }
        const c1 = m.u32(u32(x + 0x10)), c2 = r.ebx = m.u32(u32(x + 0x18));
        w32(0x58, c1);
        const own = c.under([0], () => c.X(t, 0x34));
        const g = c.A(0x007d71c0, m.u32(u32(E - 0x30)), D1, D2, c1, c2, own, 0);
        if (g === 0) { h('6bef'); c.A(0x00981500, null, 1, 0x00c28c88, 0); return; }   // untested
        if ((b(x + 0x4e) & 3) === 0) { h('6c1a'); m.w8(u32(g + 0x14), b(m.u32(at0(0x54)))); m.w8(u32(g + 0x1c), b(m.u32(at0(0x50)))); }
        else { h('6c49'); m.w8(u32(g + 0x14), b(x + 0x1c)); m.w8(u32(g + 0x1c), b(x + 0x14)); }
        m.w16(u32(g + 0x4c), m.u16(u32(rd + 0x2e)));
        return;
      }
      if (how === 1 || how === 2) {
        // to be played again (1: at the other's ground), or once more: a copy
        // of the match on its new day
        h(how === 1 ? '6c7a' : '6da3');
        const grounds = c.A(0x008b24f0, null), p = c.A(NEW, null, 0x64);
        w32(0x58, grounds); w32(0x54, p);
        m.w32(u32(E - 4), how === 1 ? 3 : 4);
        const g = r.edi = p !== 0 ? c.A(0x00606b90, p, x) : 0, G = u32(g + 0x24), D = at0(0x20), W = k => m.u16(u32(rd + k));
        m.w32(u32(E - 4), NONE);
        const move = (from, days) => c.A(0x00435240, G, c.A(0x00995c20, from, D, days));
        const again = u32(e + 0x1e);
        if (how === 1) {
          if (b(again) === 0) {
            move(u32(rd + 0x10), W(0x36) !== 0 ? W(0x36) : (c.A(0x00977160, G) & 0xff) !== 0 ? 4 : 7);
            if (m.i16(u32(rd + 0x38)) > 0) { h('6d05'); c.A(0x00616590, G, W(0x38)); }
            else { h('6d10'); c.A(0x007a7150, m.u32(u32(c.X(m.u32(u32(g + 4)), 0x100) + 0x28)), g); }
          }
          m.w8(again, b(again) + 1);
          m.w32(u32(g + 0x44), c.A(0x00466d50, m.u32(0x00d54f28), b(again) === 1 ? 1 : 2));
        } else {
          if (RD(0x3a) !== 0) { h('6de6'); move(u32(rd + 0x10), u32(i8(RD(0x3a)) + W(0x36)) & 0xffff); }
          else move(G, (c.A(0x00977160, u32(rd + 0x10)) & 0xff) !== 0 ? 4 : 7);
          if (m.i16(u32(rd + 0x3c)) > 0) { h('6e26'); c.A(0x00616590, G, W(0x3c)); }
          m.w8(again, b(again) + 1);
          m.w32(u32(g + 0x44), c.A(0x00466d50, m.u32(0x00d54f28), RD(0x33) !== 0 ? 1 : 5));
        }
        if (how === 1 || (b(g + 0x4e) & 2) === 0) {
          const q = m.u32(u32(g + 0x10));
          m.w32(u32(g + 0x10), m.u32(u32(g + 0x18))); m.w32(u32(g + 0x18), q);
        }
        c.A(0x008b41e0, m.u32(at0(0x58)), g, RD(0x32));
        if (how === 2) { m.w16(u32(g + 0x4c), W(0x30)); m.w8(u32(g + 0x4e), b(g + 0x4e) & 0xfb); }
        else {
          const k2 = m.u8(at0(0x48));
          if (k2 === 0) m.w16(u32(g + 0x4c), W(0x2e)); else if (k2 === 1) m.w16(u32(g + 0x4c), W(0x30));
          if (k2 === 1 || (k2 === 0 && i8(RD(0x33)) > 1)) m.w8(u32(g + 0x4e), b(g + 0x4e) & 0xfb);
        }
        c.A(0x007da4a0, m.u32(at0(0x14)), g, 5);
      }
      if (how === 3 || how === 4) {
        // the winner's entry, the loser's
        const win = m.u16(u32(e + (how === 3 ? 0 : 8))), out = m.u16(u32(e + (how === 3 ? 8 : 0)));
        m.w8(u32(e + 0x10), how === 3 ? 0 : 1);
        const entry = i => u32(d(0x20) + 8 * i16(i));
        m.w16(at0(0x50), win); m.w16(at0(0x52), out);
        const w = entry(win), l = entry(out);
        w32(0x54, w); w32(0x58, l);
        c.A(0x00814000, t, m.u32(w), rd, 0);
        c.A(0x00814000, t, m.u32(l), rd, 1);
        if (m.i32(u32(rd + 0x48)) > 0) {
          h('6ef6');
          for (const y of [w, l]) c.A(0x0080ee60, t, m.u32(y), rd, 0, m.u32(u32(rd + 0x48)), 3);
        }
        if (m.i32(u32(rd + 0x40)) > 0) { h('6f28'); c.A(0x0080ee60, t, m.u32(w), rd, m.u32(l), m.u32(u32(rd + 0x40)), 4); }
        if (m.i32(u32(rd + 0x44)) > 0) { h('6f48'); c.A(0x0080ee60, t, m.u32(l), rd, m.u32(w), m.u32(u32(rd + 0x44)), 5); }
        if (RD(0x4d) === 0xff && (h('6f67'), RD(0x4e) === 0xff)) {          // untested
          m.w8(u32(w + 6), RD(0x4f)); m.w8(u32(l + 6), RD(0x50));
          c.A(0x008149e0, t, w, 0, rd, x, 1);
          c.A(0x008149e0, t, l, 1, rd, x, 1);
          return;
        }
        let to = u32(e + 0x12), num = at0(0x50), pl = u32(rd + 0x4f);
        w32(0x4c, 0); w32(0x54, num); w32(0x48, pl); w32(0x58, to);
        for (let i = 0; i < 2; i++) {
          r.ebx = to;
          const g = b(to);
          m.w8(at0(0x14), 1);
          const who1 = m.u16(num);
          r.ebx = lo16(r.ebx, who1);
          if (g === 0xff) m.w8(u32(entry(who1) + 6), b(pl));
          else {
            const q = c.X(t, 0x74, g);
            w32(0x20, q);
            r.ebx = lo16(to, who1);
            const slot = u32(m.u32(u32(d(0x28) + 4 * i8(g))) + 0x46 * m.i16(u32(to + 2)));
            m.w16(u32(slot + (b(to + 4) !== 0 ? 0 : 8)), who1);
            const v = m.u32(u32(q + 0x1c));
            if (v !== 0) {
              const id = c.X(v, 8);
              w32(0x2c, 0x00c267d8); w32(0x30, id); w32(0x34, NONE);
              m.w32(u32(E - 4), 5);
              c.A(0x0080f090, t, m.u32(entry(who1)), x, at0(0x2c), 0, 0);
              m.w32(u32(E - 4), NONE);
              w32(0x2c, 0x00ab534c);
              m.w8(at0(0x14), 0);
            }
          }
          c.A(0x008149e0, t, entry(who1), m.u32(at0(0x4c)), rd, x, m.u32(at0(0x14)));
          to = u32(to + 6); num = u32(num + 2); pl = u32(pl + 1);
          w32(0x4c, i + 1); w32(0x58, to); w32(0x48, pl); w32(0x54, num);
        }
      }
      // the rounds the two are in now
      let to = u32(e + 0x14);
      for (let left = 2; left > 0; left--, to = u32(to + 6)) {
        r.ebx = to;
        w32(0x58, left);
        const g = b(to - 2);
        if (g === 0xff) continue;
        const q = r.edi = c.X(t, 0x74, g);
        const i = m.i16(to), row = u32(m.u32(u32(d(0x28) + 4 * m.i8(q))) + 0x46 * i);
        if (b(row + 0x1f) !== 2) continue;
        h('714c');                                                          // untested
        if (m.i16(row) === -1 || m.i16(u32(row + 8)) === -1) { h('7172'); c.A(0x00815fb0, t, q, row); continue; }
        c.A(0x00810f80, t, q, u32(i));
        c.A(0x00814360, t, q, m.u16(to));
      }
      w32(0x58, 0);
    } finally { done(); }
  });

  // ---- a division after a match day ---------------------------------------------------------------

  def(0x0046de90, 0, 'u32', (R, t) => { const o = R.m.u32(u32(t + 0x24)); return o === 0 ? 0 : R.m.u32(u32(o + 4)); });
  // 0046deb0 (a place; ret 4): its row of a table
  def(0x0046deb0, 1, 'u32', (R, t, i) => u32(R.m.u32(u32(t + 0x1c)) + 0x48 * i8(i)));
  // 0062c760 (ret 4): the byte +0x28 raised by so much, 0 to 20
  def(0x0062c760, 1, 'u32', (R, t, n) => {
    const a = u32(t + 0x28), v = Math.max(0, Math.min(0x14, i8(R.m.i8(a) + i8(n))));
    R.m.w8(a, v);
    return v;
  });
  // 0076bf70 (a day; ret 4): the days a word's sixteen bits stand for moved
  // on to it, its bit set
  def(0x0076bf70, 1, 'none', (R, t, w) => {
    const m = R.m, a = u32(t + 0x34), n = i16(w - m.u16(u32(t + 0x36)));
    if (n >= 0x10) { h('bf84'); m.w16(a, 0); }                              // untested
    else if (n !== 0) m.w16(a, n & 0x1f ? ((n & 0x1f) < 32 ? m.u16(a) << (n & 0x1f) : 0) : m.u16(a));
    m.w8(a, m.u8(a) | 1);
    m.w16(u32(t + 0x36), w);
  });
  // 0075bac0 (on a nation; a byte, a date; ret 8): four bytes of them to its
  // list +0xe4
  def(0x0075bac0, 2, 'none', (R, t, n, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 8), r);
    const p = r.esi = c.A(NEW, null, 4);
    if (p === 0) return;                                                    // untested
    saveReg(R, u32(E - 0xc), 'edi');
    c.esp = u32(E - 0xc);
    r.edi = date;
    m.w8(p, n);
    m.w8(u32(p + 1), c.A(0x00976160, date));
    m.w16(u32(p + 2), m.u16(u32(date + 6)));
    c.X(u32(t + 0xe4), 4, p);
  });
  // 007b1b90 (on a match; a club; ret 4): may its result count
  def(0x007b1b90, 1, 'u8', (R, t, x) => {
    const m = R.m;
    if (m.u32(u32(x + 0x20)) === 0) return 1;
    h('1b9b');                                                              // untested
    const l = m.u32(u32(t + 4));
    if (m.u8(u32(x + 0x24)) !== 1 || l === 0) return 0;
    return caller(R, R.sp, regs(R, {})).x(l, 0x58) === 0 ? 1 : 0;
  });
  // 007bd040 (on a division's records; which; ret 4): is that one kept
  def(0x007bd040, 1, 'u8', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), l = () => m.u32(u32(t + 4));
    if (c.x(l(), 0x58) !== 0) { h('d081'); return 0; }                      // untested
    if (i8(k) === 1) { h('d087'); return c.x(l(), 0x30) !== 0 ? 1 : 0; }    // untested
    if (i8(k) !== 7) return 1;
    h('d05c');                                                              // untested
    if (c.X(l(), 0x100) === 0) return 1;
    return m.u8(u32(c.X(l(), 0x100) + 0x2d)) <= 1 ? 0 : 1;
  });
  // 007e3d40 (on a division's stage): is its day's news not to be told
  def(0x007e3d40, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), o = () => m.u32(u32(t + 0x24));
    const k = m.u8(u32(o() + 0x47));
    if (k === 1) { h('3d4d'); return 1; }                                   // untested
    if (k === 2 || c.x(c.X(t, 0x34), 0x30) === 0) return 0;
    h('3d65');                                                              // untested
    return c.x(t, 0x28) === 0 && m.i8(u32(o() + 0x50)) > 9 ? 1 : 0;
  });
  // 007e0e50 (the same; a number of points; ret 4): can a club still reach
  // more than it
  def(0x007e0e50, 1, 'u8', (R, t, v) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi', 'edi');
    const o = m.u32(u32(t + 0x24));
    let win = m.u8(u32(o + 0x15));
    if ((m.u8(u32(o + 0xd)) & 8) !== 0) { h('0e62'); win += 2; }            // untested
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, win);
    win = i8(win);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x20)) > 0) r.edi = lo16(r.edi, v);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x20)); m.w8(I, ++i)) {
      const x = c.X(t, 0x8c, m.u32(I));
      const p = m.i16(u32(x + 0x1e)), n = m.i8(u32(x + 0x14)), all = m.i8(u32(m.u32(u32(t + 0x24)) + 0xe));
      if (p < i16(v) && n < all && i16((all - n) * win + p) >= i16(v)) return 1;
    }
    return 0;
  });
  // 0081e6c0 (on a competition's season): the end of a day of it
  def(0x0081e6c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x30)) > 0) {
      saveReg(R, u32(E - 0x10), 'edi');
      c.esp = u32(E - 0x10);
      const e0 = r.edi;
      r.edi = u32(t + 0x28);
      for (let i = 0; i8(i) < m.i8(u32(t + 0x30));) {
        c.X(c.X(u32(t + 0x28), 0x24, m.u32(I)), 0x68);
        r.ebx = lo(r.ebx, ++i);
        m.w8(I, i);
      }
      r.edi = e0;
      c.esp = u32(E - 0xc);
    }
    if (m.u32(u32(m.u32(u32(t + 0x1c)) + 0x1c)) !== 0) { h('e701'); c.A(0x0081b540, t); }
    if (c.x(t, 8, 0) !== 0) {
      h('e715');
      if (m.u32(u32(m.u32(u32(t + 0x1c)) + 0x20)) !== 0) { h('e721'); caller(R, u32(E + 4), regs(R)).A(0x0081d690, t); }
    }
  });
  // 0052a740 (on a list of bytes; a place; ret 4): where that one is, or 0
  def(0x0052a740, 1, 'u32', (R, t, i) => (i8(i) < 0 || i8(i) >= R.m.i8(u32(t + 8)) ? 0 : u32(R.m.u32(u32(t + 4)) + i8(i))));
  // 007e14f0 (on a row of a table; another; ret 4): its lists let go, all
  // the rest taken over from the other
  def(0x007e14f0, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: t }));
    for (const o of [0xc, 8]) if (m.u32(u32(t + o)) !== 0) c.A(0x009740b0, null, m.u32(u32(t + o)));
    for (let o = 0; o < 0x48; o += 4) m.w32(u32(t + o), m.u32(u32(x + o)));
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 0xc), 0);
  });
  // 0046dea0 (on a table): the word its rule has at +8
  def(0x0046dea0, 0, 'u32', (R, t) => { const o = R.m.u32(u32(t + 0x24)); return o === 0 ? 0 : R.m.u16(u32(o + 8)); });
  // 008b2340, 008b2360 (a table of some of the sides): let go; the rule is
  // not its own
  def(0x008b2340, 0, 'u32', (R, t) => {
    t = u32(t);
    R.m.w32(t, 0x00c40dac);
    R.m.w32(u32(t + 0x24), 0);
    return caller(R, u32(R.sp + 4), regs(R, {})).A(0x007ed150, t);
  });
  def(0x008b2360, 1, 'u32', (R, t, how) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x008b2340, t);
    if ((how & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });
  // 008b2380 (the same; a list of matches; ret 4): those between two of its
  // sides counted, and the order
  def(0x008b2380, 1, 'none', (R, t, l) => {
    const m = R.m, E = R.sp;
    t = u32(t); l = u32(l);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: l, edi: t }), c = caller(R, u32(E - 0x10), r);
    m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
    r.ebx = lo(r.ebx, 0xff);
    for (let e; (e = m.u32(u32(l + 0xc))) !== 0;) {
      const x = r.esi = m.u32(e);
      m.w32(u32(l + 0xc), m.u32(u32(e + 4)));
      if (x === 0) break;
      if (m.i8(u32(x + 0x6b)) > -1) { h('23ab'); m.w8(u32(x + 0x6b), 0xff); m.w8(u32(x + 0x71), 0xff); }
      if (m.i8(u32(x + 0x6c)) > -1) { h('23b6'); m.w8(u32(x + 0x6c), 0xff); m.w8(u32(x + 0x72), 0xff); }
      c.A(0x007b1a80, x);
      if (c.X(t, 0x88, m.u32(u32(x + 0x10))) === 0 || c.X(t, 0x88, m.u32(u32(x + 0x18))) === 0) continue;
      h('23e7');
      c.X(t, 4, x, 0, 0, 0, 0);
    }
    c.X(t, 0x70, 0, 0, 0, 0);
  });
  // 008b2410 (the same; its sides, its rule, the matches; ret 0xc): made
  def(0x008b2410, 3, 'u32', (R, t, who, rule, l) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a85f83), S = u32(E - 0x24);
    t = u32(t); who = u32(who); rule = u32(rule);
    try {
      save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      m.w32(u32(S + 0x10), t);
      c.A(0x0046de10, t);
      m.w32(t, 0x00c40dac);
      const n = m.i8(u32(rule + 0xb));
      r.edi = u32(n); r.ebx = 0;
      m.w32(u32(E - 4), 0);
      m.w8(u32(t + 0x20), n);
      const p = c.A(NEW, null, u32(0x48 * n + 4));
      m.w32(u32(S + 0x14), p);
      m.w8(u32(E - 4), 1);
      if (p === 0) no(0x008b248a);
      const rows = r.ebp = u32(p + 4);
      m.w32(p, n);
      c.A(0x00a400ac, null, rows, 0x48, n, 0x007e1450, 0x007e14c0);
      m.w8(u32(E - 4), 0);
      m.w32(u32(t + 0x1c), rows);
      for (let i = 0; i < n; i++) { r.ebx = rows; r.edi = u32(9 * i); m.w32(u32(rows + 0x48 * i), m.u32(u32(who + 4 * i))); }
      m.w32(u32(t + 0x24), rule);
      c.A(0x007e6550, t);
      c.A(0x008b2380, t, l);
      return t;
    } finally { done(); }
  });
  // 0081b540 (on a competition's season): the table of those of one place in
  // its groups (its rule +0x1c: the stage it is kept in, the place, how many
  // of each group count; negative: all the matches do); by the matches among
  // the first so many of a group only, each group has a table of its own made
  // for a while and that side's row taken from it
  def(0x0081b540, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc0), L = u32(E - 0x90), st0 = u32(E - 4);
    t = u32(t);
    const w = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v), d = o => m.u32(u32(S + o));
    const rule = () => m.u32(u32(m.u32(u32(t + 0x1c)) + 0x1c)), groups = u32(t + 0x28), many = () => m.i8(u32(t + 0x30));
    const done = seh(R, E, 0x00a7e5d9);
    try {
      save(R, u32(E - 0xb0), 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xb4), r);
      c.A(0x007ed870, L);
      m.w32(st0, 0);
      b(0x13, 1);
      const over = () => { m.w32(st0, NONE); c.A(0x007ed280, L); };
      if (rule() === 0) { h('b581'); over(); return; }                      // untested
      save(R, u32(E - 0xb4), 'ebx', 'esi');
      c.esp = u32(E - 0xbc);
      r.ebx = NONE;
      const k0 = m.u8(u32(rule() + 4));
      const st = r.esi = c.A(0x007b7bc0, c.under([k0, NONE], () => c.X(t, 0x34)), k0, NONE);
      w(0x1c, st);
      if (st === 0 || c.x(st, 0x40) === 0) { h('b93e'); over(); return; }
      save(R, u32(E - 0xbc), 'ebp');
      c.esp = S;
      if (m.i8(u32(rule() + 6)) < 0) {
        h('b5f4');
        r.ebx = lo(r.ebx, 0);
        b(0x14, 0);
        for (let i = 0; i8(i) < many();) {
          r.ebp = groups;
          const row = r.esi = c.X(st, 0x8c, d(0x14));
          const g = c.X(groups, 0x24, d(0x14));
          c.A(0x007e14f0, row, c.X(g, 0x8c, m.i8(u32(rule() + 5))));
          m.w8(u32(row + 0x40), 0); m.w8(u32(row + 0x42), 0); m.w8(u32(row + 0x43), many() - 1);
          r.esi = st;
          r.ebx = lo(r.ebx, ++i);
          b(0x14, i);
        }
        b(0x13, c.x(t, 8, 0) !== 0 ? 1 : 0);
      } else {
        h('b675');
        const arr = c.A(NEW, null, u32(4 * m.i8(u32(rule() + 6))));
        w(0x20, arr);
        if (arr === 0) no(0x0081b68c);
        b(0x14, 0);
        for (let i = 0; i8(i) < many(); b(0x14, ++i)) {
          const g = r.esi = c.X(groups, 0x24, d(0x14)), of = () => c.X(g, 0x98);
          const him = c.A(0x007e16e0, c.X(g, 0x8c, m.u8(u32(rule() + 5))));
          w(0x28, him);
          if (i === 0) {
            const M = u32(L + 0x1c);
            m.w8(u32(L + 0xb), m.u8(u32(rule() + 6)));
            for (const o of [0xa, 0x15, 0x18]) m.w8(u32(L + o), m.u8(u32(of() + o)));
            const from = r.ebp = u32(of() + 0x1c);
            c.X(M, 0x18, 1, 1);
            r.ebx = lo(r.ebx, 0);
            b(0x24, 0);
            for (let j = 0; i8(j) < m.i8(u32(from + 8)); r.ebx = lo(r.ebx, ++j), b(0x24, j)) c.X(M, 4, m.u8(c.X(from, 0x1c, d(0x24))));
          }
          r.ebx = lo(r.ebx, 0);
          b(0x18, 0);
          for (let j = 0; i8(j) < m.i8(u32(rule() + 6)); r.ebx = lo(r.ebx, ++j), b(0x18, j)) {
            r.ebp = d(0x18);
            m.w32(u32(arr + 4 * i8(j)), c.A(0x007e16e0, c.X(g, 0x8c, d(0x18))));
            const row = r.ebp = c.X(g, 0x8c, d(0x18));
            if (m.i8(u32(row + 0x14)) < m.i8(u32(of() + 0xe))) { h('b7ef'); b(0x13, 0); }
          }
          const o = r.esi = c.A(NEW, null, 0x54);
          w(0x2c, o);
          m.w8(st0, 1);
          if (o === 0) no(0x0081b845);
          const s = r.esi = c.A(0x008b2410, o, arr, L, u32(c.X(t, 0x34) + 0xa0));
          m.w8(st0, 0);
          r.ebx = lo(r.ebx, 0);
          b(0x18, 0);
          for (let j = 0; i8(j) < i8(c.X(s, 0x80)); r.ebx = lo(r.ebx, ++j), b(0x18, j)) {
            const row = r.ebp = c.X(s, 0x8c, d(0x18));
            if (c.A(0x007e16e0, row) === d(0x28)) c.A(0x007e14f0, c.under([row], () => c.X(st, 0x8c, d(0x14))), row);
          }
          c.X(s, 0, 1);
        }
        r.esi = st;
        c.A(0x009740b0, null, arr);
      }
      const all = m.u8(u32(S + 0x13)) !== 0;
      if (all) c.X(st, 0x6c, 1); else { h('b912'); c.X(st, 0x70, 0, 0, 0, 0); }
      const y = u32(c.X(st, 0x98) + 0xd);
      m.w8(y, all ? m.u8(y) & 0xfe : m.u8(y) | 1);
      over();
    } finally { done(); }
  });
  // 0081d690 (the same): the clubs of its groups that go on by their place,
  // the best of them first (its rule +0x20: how many, which place, what they
  // go on to)
  def(0x0081d690, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t);
    const done = seh(R, E, 0x00a7e768);
    try {
      save(R, u32(E - 0x24), 'esi', 'edi');
      const w = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v), d = o => m.u32(u32(S + o));
      const r = regs(R, { esi: t, edi: 0 }), c = caller(R, S, r), rule = () => m.u32(u32(m.u32(u32(t + 0x1c)) + 0x20));
      w(0x14, 0); b(0x18, 0); w(0x10, 0x00c28f94); b(0x1c, 0);
      w(0x28, 0);
      if (rule() === 0) return;                                             // untested
      c.A(0x00819640, t, u32(S + 0x10));
      const n = m.i8(u32(S + 0x18));
      if (d(0x14) !== 0 && n >= 2) { c.ra(0x0081d703, 4); c.A(QSORT, null, d(0x14), n, 8, 0x008192d0); }
      save(R, S, 'ebx');
      c.esp = u32(S - 4);
      r.ebx = lo(r.ebx, 0);
      b(8, 0);
      if (m.i8(u32(rule() + 4)) > 0) {
        save(R, u32(S - 4), 'ebp');
        c.esp = u32(S - 8);
        r.ebp = u32(t + 0x28);
        for (let i = 0; ;) {
          const x = r.edi = c.X(u32(S + 0x10), 0x1c, d(8));
          b(0xc, m.u8(u32(x + 4)));
          const st = c.X(u32(t + 0x28), 0x24, d(0xc));
          const a = u32(m.u32(u32(st + 0x24)) + m.i8(u32(rule() + 6)) + 0x11);
          m.w8(a, m.u8(a) + 1);
          const k = m.u8(u32(rule() + 6)), row = m.u32(x);
          if (k === 0) { h('d76c'); m.w8(u32(row + 0x40), 5); } else if (k === 1) { h('d780'); m.w8(u32(row + 0x40), 2); }
          c.A(0x007e7190, st, row, NONE, 0, 0);
          r.ebx = lo(r.ebx, ++i);
          b(8, i);
          if (i8(i) >= m.i8(u32(rule() + 4))) break;
        }
        c.esp = u32(S - 4);
      }
      r.esi = m.u32(0x00ab51dc);
      w(0x10, 0x00c28f94);
      c.esp = S;
      if (d(0x14) !== 0) { c.ra(0x0081d7c8, 1); c.A(0x00a3ff52, null, d(0x14)); w(0x14, 0); }
      b(0x18, 0); b(0x1c, 0);
      w(0x10, 0x00c28e80);
    } finally { done(); }
  });
  // 00819640 (the same; a list; ret 4): the rows of that place in its groups
  // (only those of the size asked for), each with its group's number
  def(0x00819640, 1, 'none', (R, t, out) => {
    const m = R.m, E = R.sp, b = (o, v) => m.w8(u32(E + o), v), I = u32(E - 0x14), J = u32(E - 0x10), G = u32(E - 4);
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x18), 'ebx', 'edi');
    const o = m.u32(u32(m.u32(u32(t + 0x1c)) + 0x20)), which = m.u8(u32(o + 5)), size = m.u8(u32(o + 7)), place = m.u8(u32(o + 8));
    m.w32(u32(E - 0xc), t);
    b(-0x16, which); b(-0x17, size); b(-0x15, place); b(-0x14, 0);
    if (m.i8(u32(t + 0x30)) <= 0) return;                                   // untested
    save(R, u32(E - 0x20), 'ebp', 'esi');
    const r = regs(R, { edi: t, ebp: out }), c = caller(R, u32(E - 0x28), r);
    r.ebx = lo(r.ebx, which);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x30)); m.w8(I, ++i)) {
      const st = r.esi = c.X(u32(t + 0x28), 0x24, m.u32(I));
      if (i8(size) > 0 && c.x(st, 0x80) !== size) { h('96a6'); continue; }
      const ru = m.u32(u32(st + 0x24)), P = k => m.u8(u32(ru + k));
      let from = 0, to = 0;
      if (which === 0xff) {
        h('96de');
        r.edi = ru;
        from = (P(0x12) + P(0x11)) & 0xff;
        b(4, from);
        to = c.x(st, 0x80) - P(0x14) - P(0x13);
        r.edi = t;
      } else if (which === 0) { h('96d1'); to = P(0x11); b(4, 0); }
      else if (which === 1) { h('96c0'); from = P(0x11); to = P(0x12) + from; b(4, from); }
      else h('96ba');                                                       // untested
      if (place !== 0xff) { h('9716'); to = from + place; }
      r.ebx = lo(r.ebx, to);
      m.w8(J, from);
      if (i8(from) < i8(to)) {
        m.w8(G, m.u8(I));
        r.edi = m.u32(G);
        for (let j = i8(from); ;) {
          c.X(out, 4, c.X(st, 0x8c, m.u32(J)), r.edi);
          m.w8(J, ++j);
          if (i8(j) >= i8(to)) break;
        }
        r.edi = t;
      }
      r.ebx = lo(r.ebx, which);
    }
  });
  // 00500280 (thiscall on a list of pairs; a pair; ret 8): the pair at its
  // end; the place it got
  def(0x00500280, 2, 'u32', (R, t, x, y) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (m.u8(u32(t + 8)) === m.u8(u32(t + 0xc))) {
      const n = (m.u8(u32(t + 0xc)) + 0xa) & 0xff;
      m.w8(u32(t + 0xc), n);
      m.w32(u32(t + 4), c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(i8(n) * 8)));
    }
    const p = u32(m.u32(u32(t + 4)) + m.i8(u32(t + 8)) * 8);
    m.w32(p, x);
    m.w32(u32(p + 4), y);
    const n = (m.u8(u32(t + 8)) + 1) & 0xff;
    m.w8(u32(t + 8), n);
    return u32(n - 1);
  });
  // 008192d0 (cdecl; two of those entries): by their row in one group, else by
  // points, goal difference, goals and row
  def(0x008192d0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b)), H = (p, o) => m.i16(u32(p + o)), at4 = p => m.i8(u32(p + 4));
    if (m.u8(u32(a + 4)) === m.u8(u32(b + 4))) return u32(at4(x) - at4(y));
    const gd = p => i16(H(p, 0x1a) - H(p, 0x1c));
    return u32((H(y, 0x1e) - H(x, 0x1e)) || (gd(y) - gd(x)) || (H(y, 0x1a) - H(x, 0x1a)) || (at4(x) - at4(y)));
  });
  // 007ec0e0 (on a division's stage): the end of a match day
  def(0x007ec0e0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), o = () => m.u32(u32(t + 0x24));
    if (m.u16(u32(t + 0x38)) !== 0) no(0x007ec0f2);
    const k = m.i8(u32(o() + 0x35));
    if (m.u8(u32(o() + 0x34)) !== 0 && k >= 0) {
      h('c1b4');                                                            // untested
      if (k < m.i8(u32(c.X(t, 0x34) + 0x78))) c.X(c.A(0x007b7bc0, c.under([u32(k), NONE], () => c.X(t, 0x34)), u32(k), NONE), 0x68);
    }
    if (m.u8(u32(t + 0xa)) === 0) return;
    if ((m.u8(u32(o() + 0xd)) & 1) === 0) c.A(0x007e9ea0, t);
    else { h('c1ff'); c.X(t, 0x70, 0, 0, 0, 0); }                           // untested
    if (c.x(t, 0xb0) !== 0) { h('c21a'); c.A(0x006aff90, c.A(PART, null, m.u8(0x00d0d318)), t, 0); }
  });
  // 007ec360 (the same; ret 0x10): its places given out; nothing without a
  // list at +0x80 of its rules
  def(0x007ec360, 4, 'u8', (R, t, a, b, third) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34);
    t = u32(t);
    const done = seh(R, E, 0x00a7c2c8);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: 0, esi: t }), c = caller(R, S, r);
      const w = (o, v) => m.w32(u32(S + o), v);
      w(0x1c, 0x00af2bc0); w(0x20, 0); m.w16(u32(S + 0x24), 0); w(0x30, 0); w(0x10, 0); w(0x14, 0);
      const p = () => c.X(t, 0x10), d = a => m.u32(u32(a));
      if (p() !== 0 && d(p() + 0x48) !== 0 && d(d(p() + 0x48) + 0x70) !== 0) p();
      const x = r.edi = d(d(t + 0x24) + 0x80);
      if (x !== 0) {
        h('c3f6');
        if (c.x(t, 8, 0) !== 0) return (node ? require('./game-day-se3.js') : root.CMGameDaySe3).decide(R, c, r, t, a, b, third, x, S);
        if ((m.u8(u32(x + 2)) !== 0 || m.u8(u32(x + 3)) !== 0) && (i8(a) > -1 || i8(b) > -1)) { h('c421'); m.w8(u32(x + 0xd), a); m.w8(u32(x + 0xe), b); }
        w(0x1c, 0x00af2bc0);
        if (d(u32(S + 0x20)) !== 0) no(0x007ec742);
        return 0;
      }
      return 1;
    } finally { done(); }
  });

  // 008b89d0 (on the world's table; a match; ret 4): how much it counts
  def(0x008b89d0, 1, 'f64', (R, t, x) => {
    const m = R.m, E = R.sp, W = u32(E - 4), G = u32(E - 8);
    x = u32(x);
    m.w32(W, 0x3f800000); m.w32(G, 0x3f800000);
    save(R, G, 'ebx', 'esi', 'edi');
    const home = m.u32(u32(x + 0x10)), away = m.u32(u32(x + 0x18));
    const r = regs(R, { ebx: away, esi: x, edi: home }), c = caller(R, u32(E - 0x14), r);
    const nat = a => c.A(0x0074d2f0, a), part = a => m.u32(u32(nat(a) + 0x88)), k = a => f32(m, a);
    let same = false;
    if (nat(home) !== 0 && nat(away) !== 0 && part(home) !== 0) {
      saveReg(R, u32(E - 0x18), 'ebp');
      c.esp = u32(E - 0x18);
      const b0 = r.ebp, a = r.ebp = part(home);
      same = a === part(away);
      r.ebp = b0;
      c.esp = u32(E - 0x14);
    }
    if (same) m.w32(W, m.u32(u32(part(home) + 0x58)));
    else {
      h('8a4b');                                                            // untested
      if (nat(home) !== 0 && nat(away) !== 0) {
        m.w32(u32(E + 4), m.u32(u32(part(home) + 0x58)));
        wf32(m, W, (k(u32(E + 4)) + k(u32(part(away) + 0x58))) * k(0x00adb630));
      }
    }
    const comp = m.u32(u32(x + 4)), all = () => k(G) * k(W);
    if (comp === 0) return all();                                           // untested
    if (c.X(comp, 8) === 0x13db89) { h('8aa6'); return k(0x00adb65c) * k(W); }   // untested
    const small = by => {
      h('8ad6');                                                            // untested
      m.w32(G, 0x3fc00000);
      const f = () => m.i16(u32(nat(m.u32(u32(x + 0x10))) + 0xbc)) < 0x7d0;
      return f() || f() ? k(by) * k(W) : all();
    };
    const q = m.u32(u32(comp + 0xb0)), kind = m.u8(u32(comp + 0x8d));
    if (q !== 0 && c.X(q, 8) === 0x13db89) return small(0x00adb5bc);        // untested
    if (kind === 0xa) return k(0x00c41544) * k(W);
    if (kind === 0xb) return small(0x00adb5bc);                             // untested
    return c.x(comp, 0x4c) !== 0 ? small(0x00c41540) : all();               // untested
  });
  // 008b8bb0 (a match; ret 4): the difference between the two nations'
  // classes: 0, 1 more than one, 2, 3 one, 4 none
  def(0x008b8bb0, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: x }), c = caller(R, u32(E - 8), r);
    const h1 = r.esi = c.A(0x0074d2f0, m.u32(u32(x + 0x10))), a1 = c.A(0x0074d2f0, m.u32(u32(x + 0x18)));
    const cls = n => {
      const v = n === 0 ? 0x7fff : m.i16(u32(n + 0xd0));
      const k = v < 0x15 ? 0 : v < 0x3d ? 1 : v < 0x65 ? 2 : 3;
      if (n === 0 || k < 2) h('8bcc:' + (n === 0 ? 'none' : k));            // untested
      return k;
    };
    const a = cls(h1), b = cls(a1);
    if (a + 1 < b) { h('8c2e'); return 0; }                                 // untested
    if (b + 1 < a) { h('8c3a'); return 1; }                                 // untested
    if (b > a) { h('8c45'); return 2; }                                     // untested
    return b === a ? 4 : 3;
  });
  // 008b8fb0 (the same table; a match's record; ret 4): what the two
  // nations get for it
  const TOLD = {
    1: [[0x00c415c4, 0x41a00000], [0x00c415c8, 0x41500000], [0x00c415cc, 0x40400000], '91ad'],
    3: [[0x00c415b8, 0x41a80000], [0x00c415bc, 0x41300000], [0x00c415c0, 0x3f800000], '91ec'],
    0: [[0x00adb600, 0x41880000], [0x00c415e0, 0x40e00000], [0x00c415dc, 0xc0400000], '9034'],
    2: [[0x00beea68, 0x41980000], [0x00c415d8, 0x41100000], [0x00c415d4, 0xbf800000], '906a'],
    4: [[0, 0x41a00000], [0x00c415d0, 0x41200000], [0x00bf6004, 0], '90a0'],
  };
  def(0x008b8fb0, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), Q = u32(S + 0x10), P1 = u32(S + 0x14), W = u32(S + 0x18), S4 = u32(E + 4);
    t = u32(t); x = u32(x);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, S, r), f = u32(x + 4);
    m.w32(Q, 0); m.w32(P1, 0);
    c.A(0x00435a80, t);
    r.esi = f;
    const n1 = r.ebp = c.A(0x0074d2f0, m.u32(u32(x + 0x14))), n2 = c.A(0x0074d2f0, m.u32(u32(f + 0x18)));
    m.w32(u32(S + 0x1c), n2);
    wf32(m, W, withRegs(R, r, () => at(R, u32(S - 8), 0x008b89d0, t, f)));
    const k = c.A(0x008b8bb0, t, f) & 0xff;
    m.w8(S4, k);
    let a = i8(c.A(0x007b1be0, f, 0, 1, 0)), b;
    r.ebx = lo(r.ebx, a);
    b = i8(c.A(0x007b1be0, f, 1, 1, 0));
    let p = 0;
    if (k <= 4) {
      const T = TOLD[k];
      const w = a > b ? 0 : a === b ? 1 : 2;
      if (k < 3 || w !== 0) h(T[3] + ':' + w);                            // untested
      m.w32(Q, T[w][1]);
      if (T[w][0] !== 0) p = f32(m, T[w][0]);
    }
    if (a > 5) { h('90b9'); a = 5; }                                        // untested
    if (b > 5) { h('90bf'); b = 5; }                                        // untested
    m.w32(S4, b);
    const g = v => v * f64(m, 0x00ab6eb0) * f64(m, 0x00c17548), A = g(a), B1 = g(b);
    wf32(m, P1, p - A + B1);
    const q = A + f32(m, Q) - B1;
    const l = m.u32(u32(f + 8)), l2 = l !== 0 ? m.u32(u32(l + 0x20)) : 0;
    if (l2 !== 0 && m.u32(u32(l2 + 0x20)) === n1) { h('9112'); wf32(m, P1, f32(m, P1) + f32(m, 0x00adb600)); }   // untested
    let v = q * f32(m, W);
    wf32(m, P1, f32(m, W) * f32(m, P1));
    const none = f32(m, 0x00adb660);
    if (v < none) v = none;
    if (f32(m, P1) < none) m.w32(P1, 0);
    const date = r.esi = u32(f + 0x24);
    const give = (n, ra, y) => { const s = c.under([date], () => c.ftol(ra, y)); c.A(0x0075bac0, n, s, date); };
    give(n1, 0x008b9167, v);
    give(n2, 0x008b9179, f32(m, P1));
  });

  // 007e7190 (on a division's stage; a club's row, a place or -1, a byte,
  // is it about the season's end; ret 0x10): the news its rules want told
  def(0x007e7190, 4, 'none', (R, t, row, place, k, end) => {
    const m = R.m, E = R.sp, S = u32(E - 0xd0), L = u32(S + 0x58), I = u32(S + 0x14);
    t = u32(t); row = u32(row);
    const done = seh(R, E, 0x00a7c036);
    try {
      const at0 = o => u32(S + o), w32 = (o, v) => m.w32(at0(o), v);
      save(R, u32(E - 0xc0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      w32(0x24, t);
      const u = a => m.u8(a), k1 = u(0x00d0d30e), k2 = u(0x00d0d326);
      const part = c.A(PART, null, k1);
      w32(0x20, part);
      c.under([k1], () => {
        w32(0x1c, c.A(PART, null, k2));
        c.under([k2], () => w32(0x18, c.A(PART, null, u(0x00d0d318))));
      });
      const o = () => m.u32(u32(t + 0x24)), W18 = () => m.u32(u32(t + 0x18)), club = () => (m.u8(0x00d54f74) !== 0 ? m.u32(row) : 0);
      const LAND = 0x0074d2e0, b8 = (x, v) => m.w8(at0(x), v);
      if ((k & 1) !== 0) {
        // the champion: how many of the country's cups are won with it, and
        // how many times in a row
        h('71fc');                                                          // untested
        const lg = r.ebp = W18(), me = m.u32(row);
        let n = 1, first = false;
        r.ebx = lo(part, 1);
        b8(0x13, 0);
        c.A(0x0074b770, at0(0x28));
        w32(0x28, 0x00bf95d4); w32(0x2c, 0x00bf95c4);
        r.esi = row;
        w32(0x4c, lg); w32(0xcc, 0); w32(0x48, me);
        b8(0x51, 1); b8(0x52, m.u8(u32(row + 0x40)));
        w32(0x54, 0);
        const lost = q => {                                                 // a cup of theirs not lost
          if (q === 0 || q === lg) return false;
          const st = r.edi = c.X(q, 0x114);
          return st !== 0 && c.A(0x007c3e50, st, me, 0) !== 0 && m.u8(u32(c.A(0x007c3e50, st, me, 0) + 8)) === 0;
        };
        if (m.u8(u32(me + 0x24)) === 0 && c.X(c.A(LAND, me), 0x20, 1) !== 0 && m.u8(u32(lg + 0x8d)) === 0) {
          h('727a');
          const cup = k => { const o = c.A(LAND, me); return c.A(0x007a6d70, c.under([k], () => c.X(o, 0x20, 1)), k); };
          if (lost(cup(3))) { first = true; b8(0x13, 1); n = 2; r.ebx = lo(r.ebx, n); }
          if (lost(cup(2))) r.ebx = lo(r.ebx, ++n);
          for (const id of [0x13db92, 0x13db94]) {
            const q = r.edi = c.A(0x00404230, m.u32(0x00d54ee0), id);
            if (q !== 0 && c.x(q, 0x1c, 1) !== 0 && lost(q)) r.ebx = lo(r.ebx, ++n);
          }
          if (n === 3) m.w8(u32(E + 0xc), 4); else if (n === 2 && !first) m.w8(u32(E + 0xc), 2);
        }
        r.edi = t;
        b8(0x50, m.u8(u32(E + 0xc)));
        const l = W18() !== 0 ? c.A(0x007d4590, W18()) : 0;
        if (l !== 0) {
          m.w32(u32(l + 0xc), m.u32(u32(l + 8)));
          for (;;) {
            const q = m.u32(u32(l + 0xc));
            if (q === 0) break;
            const e = m.u32(q);
            m.w32(u32(l + 0xc), m.u32(u32(q + 8)));
            if (e === 0 || m.u32(u32(e + 0x18)) !== me) break;
            if (m.i16(u32(e + 0x14)) < m.u16(YEAR)) b8(0x51, m.u8(at0(0x51)) + 1);
          }
        }
        c.A(0x00650040, part, at0(0x28), club(), 0xa);
        if (c.A(LAND, me) === 0) return;
        c.A(0x00657bb0, m.u32(at0(0x1c)), club(), W18());
        c.A(0x006b5260, m.u32(at0(0x18)), club(), W18());
        return;
      }
      m.w8(I, 0);
      if (m.i8(u32(o() + 0x60)) <= 0) return;
      r.edi = row; r.ebx = part; r.ebp = t;
      for (let i = 0; i8(i) < m.i8(u32(o() + 0x60)); m.w8(I, ++i)) {
        const x = r.esi = c.X(u32(o() + 0x58), 0x24, m.u32(I));
        const kind = () => c.x(x, 0xc);
        if ((place & 0xff) !== 0xff) {
          const p = i8(place), X = q => m.i8(u32(x + q));
          if (kind() === 8) {
            if (p >= X(4) && p <= X(5)) { h('799d'); c.A(0x0074ec80, club(), m.u32(u32(x + 8))); }
          } else if (kind() === 9) {
            if (p === X(4)) {
              h('79dd');                                                    // untested
              c.A(0x00815ed0, c.A(0x007b7bc0, m.u32(u32(x + 8)), m.u8(u32(x + 0xc)), NONE), club(), place, t);
            }
          } else if (kind() === 0xa && X(4) !== -1 && p === X(4)) {
            h('7965');                                                      // untested
            c.A(0x007b5aa0, m.u32(u32(x + 8)), club(), m.u8(u32(x + 0xc)));
          }
          continue;
        }
        const g = m.u8(u32(row + 0x40)), now = (end & 0xff) === 0, xd = q => m.u32(u32(x + q)), xb = q => m.u8(u32(x + q));
        if (kind() === 6 && now) {
          if (g !== xb(4)) continue;
          h('7547');                                                        // untested
          if (c.x(xd(8), 0x1c, 1) !== 0) c.X(xd(8), 0xbc, club(), xb(0xc), xb(0xd), xb(0xe), 1);
          else if (c.x(c.X(t, 0x34), 0x30) !== 0 && xb(0xe) === 1) {
            h('7576');
            const q = club();
            c.A(0x007b9d40, c.under([q], () => c.X(t, 0x34)), q);
          }
          continue;
        }
        if (kind() === 0xb && now) {
          if (g === xb(4)) { h('75f4'); c.A(0x007b5ae0, xd(8), club(), 2, 1, 0); }   // untested
          continue;
        }
        let of = kind() === 3;
        if (!of) { h('7633'); of = kind() === 4; }
        if (!of || !now) {
          const k = kind();
          if (k === 1) {
            if (g !== 1 || m.u8(u32(t + 8)) !== 0) continue;
            h('7765');                                                      // untested
            c.A(0x0074b770, at0(0x28));
            w32(0x28, 0x00bf95d4); w32(0x2c, 0x00bf95c4);
            b8(0x52, g); w32(0x48, m.u32(row)); w32(0x4c, W18()); w32(0x54, xd(4));
            w32(0xcc, 2);
            b8(0x50, 0); b8(0x51, 0);
            c.A(0x00650040, part, at0(0x28), club(), 0xa);
            if (c.A(LAND, m.u32(row)) !== 0) {
              c.A(0x00658700, m.u32(at0(0x1c)), club(), W18(), xd(4), 0x64);
              c.A(0x006b5300, m.u32(at0(0x18)), club(), W18());
            }
            w32(0xcc, NONE);
            w32(0x34, DATE_VT); w32(0x2c, 0x00ab5e84); w32(0x28, 0x00ab534c);
          } else if (kind() === 2) {
            if (g !== 4 || m.u8(u32(t + 8)) !== 0) continue;
            h('7860');                                                      // untested
            c.A(0x006489b0, at0(0x94));
            w32(0xb8, W18()); b8(0xbe, g); b8(0xbc, m.u8(u32(E + 0xc))); w32(0xb4, m.u32(row)); w32(0xc0, xd(4));
            w32(0xcc, 3);
            b8(0xbd, 0);
            c.A(0x00650040, part, at0(0x94), club(), 0xa);
            if (m.u32(row) !== 0) {
              c.A(0x006593b0, m.u32(at0(0x1c)), club(), W18());
              c.A(0x006b53a0, m.u32(at0(0x18)), club(), W18());
            }
            w32(0xcc, NONE);
            w32(0xa0, DATE_VT); w32(0x98, 0x00ab5e84); w32(0x94, 0x00ab534c);
          } else if (kind() === 0xa && xb(4) === 0xff && g === xb(5)) {
            h('7965');                                                      // untested
            c.A(0x007b5aa0, xd(8), club(), xb(0xc));
          }
          continue;
        }
        if (g !== xb(4) || g !== 5) continue;
        c.A(0x0074b770, L);
        w32(0x58, 0x00bf9644); w32(0x5c, 0x00bf9638);
        w32(0x78, m.u32(row));
        w32(0xcc, 1);
        w32(0x7c, m.u32(u32(t + 0x18)));
        m.w8(at0(0x90), 1);
        const q = m.u32(u32(t + 4));
        if (q !== 0) { w32(0x80, c.X(q, 0xc)); w32(0x84, c.X(t, 0xc)); }
        else { h('76c2'); w32(0x80, c.X(t, 0xc)); w32(0x84, 0); }           // untested
        const y = r.esi = u32(x + 8);
        w32(0x88, c.A(0x008b5f10, y));
        w32(0x8c, c.A(0x008b5f20, y));
        c.A(0x0064fd50, part, L, m.u8(0x00d54f74) !== 0 ? m.u32(row) : 0, 0);
        w32(0xcc, NONE);
        w32(0x64, DATE_VT); w32(0x5c, 0x00ab5e84); w32(0x58, 0x00ab534c);
      }
    } finally { done(); }
  });

  // ---- 007c5470: a match put into its division's records -------------------------------------------

  // the fields of a result kept in a record (0x3c bytes, without its
  // vftables)
  const KEPT = [[8, 2], [0xa, 2], [0xc, 4], [0x18, 4], [0x1c, 4], [0x20, 4], [0x24, 4], [0x28, 1], [0x2c, 4], [0x30, 4], [0x34, 1], [0x35, 1], [0x38, 4]];
  // 007c5470 (thiscall on a division's records; the match's record, the two
  // clubs' crowds; ret 0xc)
  def(0x007c5470, 3, 'none', (R, t, M, crowd1, crowd2) => {
    const m = R.m, E = R.sp, B0 = u32((E - 4) & ~7), S = u32(B0 - 0xc0), D = u32(S + 0x28), ST = u32(B0 - 4), FL = u32(S + 0x10);
    t = u32(t); M = u32(M);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, B0, 0x00a7a585);
    try {
      save(R, u32(B0 - 0xb4), 'ebx', 'esi', 'edi');
      const at0 = o => u32(S + o), w32 = (o, v) => m.w32(at0(o), v), T = o => u32(t + o);
      const d = a => m.u32(u32(a)), b = a => m.u8(u32(a)), s = a => m.i8(u32(a)), w = a => m.i16(u32(a));
      const r = regs(R, { esi: t, edi: 0, ebp: u32(E - 4) }), c = caller(R, S, r);
      m.w32(FL, 0);
      w32(0x28, 0x00af2e54); w32(0x2c, DATE_VT); m.w16(at0(0x32), 0x76c); m.w16(at0(0x30), 0);
      w32(0x38, 0x00ae0f88); w32(0x3c, 0x00ae0f78); w32(0x40, NONE);
      for (const o of [0x44, 0x48, 0x4c, 0x58, 0x54]) w32(o, 0);
      w32(0x34, NONE);
      m.w32(ST, 0);
      if ((b(0x00d553d8) & 1) === 0) {
        m.w32(0x00d553d8, d(0x00d553d8) | 1);
        m.w8(ST, 1);
        m.w32(0x00d553d4, c.A(PART, null, b(0x00d0d309)));
        m.w8(ST, 0);
      }
      const played = b(M + 0xe0) === 0;
      const whole = (c.A(0x004359c0, d(0x00d553d4)) & 0xff) === (played ? 0 : 1);
      m.w8(at0(0x67), whole ? 1 : 0);
      if (whole) { h('5553'); m.w32(T(0x640), d(T(0x640)) + 1); }           // untested

      const comp = () => d(T(4)), lone = () => c.x(comp(), 0x58) !== 0, year = () => m.u16(u32(comp() + 0x7c));
      const none = o => d(T(o)) === NONE;
      const mark = o => { m.w8(T(o), 1); m.w8(T(0x3f), 1); };
      const put = (to, from) => { for (const [o, n] of KEPT) { const a = u32(to + o), x = u32(from + o); if (n === 4) m.w32(a, m.u32(x)); else if (n === 2) m.w16(a, m.u16(x)); else m.w8(a, m.u8(x)); } };
      const copy = (to, from, l) => { for (const [o, n] of l) { if (n === 4) m.w32(T(to + o), m.u32(T(from + o))); else m.w16(T(to + o), m.u16(T(from + o))); } };
      // a form string of five moved on by one
      const shift = (a, v) => { for (let i = 0; i < 4; i++) m.w8(u32(a - i), m.u8(u32(a - i - 1))); m.w8(u32(a - 4), v); };
      const today = a => { m.w16(u32(a + 2), m.u16(YEAR)); m.w16(a, m.u16(0x00d54f9c)); };
      const nat = x => c.A(0x0074d2f0, x), shown = x => x !== 0 && nat(x) !== 0 && m.u8(u32(nat(x) + 0xbf)) !== 0;
      // (told to the board of news: which run it is, and its length)
      const TOLD = { 0x007c5f18: [5, 0x5c, 0], 0x007c5fa4: [2, 0x20, 0], 0x007c61f3: [6, 0x48, 1], 0x007c6280: [4, 0x34, 0], 0x007c64d3: [1, 0x48, 0], 0x007c6689: [3, 0x5c, 0] };
      const told = (x, stop, row) => {
        const p = c.A(PART, null, b(0x00d0d315));
        w32(0x14, p);
        if (p === 0 || !shown(x)) return;
        const [how, o, add] = TOLD[stop];
        h('told:' + how);
        if (c.a(0x0061edb0, p, x, how, u32(d(row + o) + add)) === 0) return;
        // news of it, the match's record handed over by value
        h('news:' + how);                                                   // untested
        const V = u32(S - 0x3c);
        c.under(new Array(15).fill(undefined), () => { w32(0x18, V); c.A(0x004c48f0, V, at0(0x28)); });
        c.A(0x006287d0, d(at0(0x14)), x, how, u32(d(row + o) + (how === 5 || how === 6 ? 1 : 0)), ...Array.from({ length: 15 }, (_, i) => m.u32(u32(V + 4 * i))));
      };

      for (let side = 0; side < 2; side++) {
        w32(0x68, side);
        const club = d(M + 8 * side + 0x14), P0 = u32(M + 0x688 * side), id = () => d(club + 8);
        r.ebx = u32(side); r.edi = club;
        w32(0x1c, club);
        c.A(0x007b2290, u32(M + 4), club, D);
        if (c.x(comp(), 0x38) !== 0) { h('558a'); if (d(club + 0x30) !== comp()) continue; }   // untested
        if (c.x(comp(), 0x3c) !== 0) { h('55a6'); if (d(club + 0x40) !== comp()) continue; }   // untested
        r.ebx = u32(0x688 * side);
        w32(0x6c, 0x688 * side);
        const row = c.A(0x0074fa80, club, comp());
        r.edi = row;
        if (row === 0) {
          h('55cf');                                                        // untested
          for (let i = 0; i < w(t + 0x20); i++) if (d(c.X(T(0x18), 0x24, u32(i))) === 0) break;
          continue;
        }
        const inc = (o, n) => m.w8(u32(row + o), b(row + o) + (n === undefined ? 1 : n));
        inc(0xa);
        const how = c.A(0x00783490, D) & 0xff, kind = b(at0(0x50));
        m.w8(at0(0x23), how);
        if (whole) {
          h('5619');                                                        // untested
          const add = (o, v) => m.w32(T(o), d(T(o)) + v), at5 = o => u32(P0 + o);
          for (const [o, x] of [[0x5e0, 0x5be], [0x5e4, 0x5c0], [0x5ec, 0x5c2], [0x5f0, 0x5c4], [0x624, 0x5ca]]) add(o, w(at5(x)));
          for (const [o, x] of [[0x5f8, 0x5b1], [0x5fc, 0x5b2], [0x600, 0x5a9], [0x628, 0x5b7], [0x62c, 0x5b6], [0x638, 0x5b8], [0x63c, 0x5b9]]) add(o, b(at5(x)));
          if (kind === 1 || kind === 2) for (const [o, x] of [[0x604, 0x5b1], [0x608, 0x5b2], [0x60c, 0x5a9]]) add(o + 0xc * (kind - 1), b(at5(x)));
          let sum = 0, n = 0;
          for (let i = 0; i < 0x17; i++) {
            const e = u32(P0 + 0x687 + 0x40 * i);
            if (d(e - 0x1b) === NONE || (i > 0xa && b(e) === 0)) continue;
            for (const [o, x] of [[0x5e8, 0x15], [0x5f4, 0x18], [0x61c, -0xb], [0x620, -0xa], [0x630, -8]]) add(o, b(e + x));
            sum += b(e + 3); n++;
          }
          w32(0x24, n);
          if (n !== 0) add(0x634, div(sum, n));
        }
        const cr = () => i32(d(M + 0xc8));
        // the highest and the lowest crowd
        const crowd = (o, to, f, sign) => {
          const v = cr();
          if (v <= 0 || !(none(o) || sign * v > sign * i32(d(T(o))))) return;
          m.w32(T(o), v);
          put(T(o + 4), D);
          if (!(none(to) || sign * v > sign * i32(d(T(to))))) return;
          h('5941:' + to);                                                  // untested
          if (year() >= 0x7d6 && c.x(comp(), 0x30) !== 0) mark(f);
          m.w32(T(to), d(T(o)));
          put(T(to + 4), T(o + 4));
        };
        if (kind === 1) {
          inc(0xb);
          m.w32(u32(row + 0xc), d(row + 0xc) + d(M + 0xc8));
          shift(u32(row + 0x19), how);
          r.ebx = M;
          if (!lone()) crowd(0x340, 0x7c, 0x2e, 1);
          if (!lone()) crowd(0x380, 0xbc, 0x2f, -1);
        } else if (kind === 3) {
          if (side === 0) {
            r.ebx = M;
            if (c.a(0x007bd040, t, 5) !== 0) crowd(0x340, 0x7c, 0x2e, 1);
            if (c.a(0x007bd040, t, 6) !== 0) crowd(0x380, 0xbc, 0x2f, -1);
          }
        } else if (kind === 2) shift(u32(row + 0x1e), how);
        shift(u32(row + 0x14), how);
        const g = s(at0(0x5c)), a = s(at0(0x5d));

        // a run of matches: its length, first and last day; the division's
        // longest of the season (o) and of all (to)
        const run = (at1, o, to, f, least, stop1, stop2) => {
          const n = d(row + at1) + 1;
          m.w32(u32(row + at1), n);
          if (n === 1) {
            today(u32(row + at1 + 8));
            if (stop1) { told(club, stop1, row); r.ebx = club; }
          }
          today(u32(row + at1 + 0x10));
          told(club, stop2, row);
          r.ebx = club;
          if (lone()) return;
          if (!(none(o) || i32(n) > i32(d(T(o))))) return;
          m.w32(T(o), d(row + at1));
          for (const k of [8, 0x10]) { m.w16(T(o + k + 2), w(row + at1 + k + 2)); m.w16(T(o + k), w(row + at1 + k)); }
          m.w32(T(o + 0x14), id());
          if (!(none(to) || i32(n) > i32(d(T(to))))) return;
          if (i32(n) >= least) {
            h('6333:' + to);                                                // untested
            if (w(row + at1 + 0xa) !== w(T(to + 0xa)) || w(row + at1 + 8) !== w(T(to + 8)) || id() !== d(T(to + 0x14))) mark(f);
          }
          copy(to, o, [[0, 4], [0xa, 2], [8, 2], [0x12, 2], [0x10, 2], [0x14, 4]]);
        };
        // in its own division: numbers drawn, nothing done with them
        const chance = (o, again) => {
          if (d(club + 0x30) === 0 || d(M + 8) !== d(club + 0x30) || !shown(club)) return;
          h('6110');                                                        // untested
          if (c.A(0x0074f5b0, club, 1) === 0 || (again && d(M + 8) !== d(club + 0x30))) return;
          const n = i32(d(row + o));
          w32(0x14, n);
          if (n <= i32(c.A(RAND, RNG, 0xa)) + 0xa || s(row + 0xa) < n) return;
          const q = w(club + 0x48);
          m.w16(at0(0x18), q);
          if (q > i32(c.A(RAND, RNG, 0x2710))) c.A(RAND, RNG, 3);
        };
        const better = (o, k) => none(o + 0xc) || c.a(k, D, T(o)) !== 0;
        if (g > a) {
          if (!lone() && better(0x3cc, 0x00783670)) {
            h('5d55');                                                      // untested
            put(T(0x3cc), D);
            if (better(0x108, 0x00783670)) { if (g - a >= 8) mark(0x31); put(T(0x108), T(0x3cc)); }
          }
          run(0x20, 0x444, 0x180, 0x33, 0xc, 0x007c5f18, 0x007c5fa4);
          w32(0x18, u32(M + 4));
          chance(0x5c, true);
          m.w32(u32(row + 0x34), 0); m.w32(u32(row + 0x5c), 0);
        } else if (g < a) {
          run(0x34, 0x45c, 0x198, 0x34, 0xc, 0x007c61f3, 0x007c6280);
          chance(0x48, false);
          m.w32(u32(row + 0x20), 0); m.w32(u32(row + 0x48), 0);
        }
        if (g >= a) { run(0x48, 0x474, 0x1b0, 0x35, 0x18, 0, 0x007c64d3); m.w32(u32(row + 0x34), 0); }
        if (g <= a) { run(0x5c, 0x48c, 0x1c8, 0x36, 0x18, 0, 0x007c6689); m.w32(u32(row + 0x20), 0); }

        // a record of 0xc bytes (its value first, whose, the year)
        const same = (yr, who, k) => w(T(yr)) === year() && d(T(who)) === k;
        const small = (from, to, n, f, who, k, big) => {
          h('6900:' + to);
          const y = 4 * (n - 1);
          if (year() >= 0x7d6) {
            h('690d:' + to);                                                // untested
            if (big && !same(to + y, to + who, k) && c.x(comp(), 0x30) !== 0) mark(f);
          }
          for (let i = 0; i < n; i++) m.w32(T(to + 4 * i), d(T(from + 4 * i)));
          m.w16(T(to + y), year());
        };
        const x = side === 0 ? crowd1 : crowd2;
        r.ebx = u32(x);
        if (!lone() && c.x(comp(), 0x30) !== 0) {
          h('67ee');                                                        // untested
          if (i16(x) > 0 && (none(0x314) || i16(x) > w(T(0x310)))) {
            m.w16(T(0x310), x); m.w32(T(0x314), id()); m.w16(T(0x318), 0);
            if (w(T(0x4c)) === -1 || i16(x) > w(T(0x4c))) small(0x310, 0x4c, 3, 0x2a, 4, id(), true);
          }
        }
        for (const [k, o, from, to, f] of [[g, 0x70, 0x31c, 0x58, 0x2b], [a, 0x71, 0x328, 0x64, 0x2c]]) {
          if (k === 0) continue;
          inc(o, k);
          if (lone() || !(none(from + 4) || s(row + o) > w(T(from)))) continue;
          r.ebx = club;
          m.w16(T(from), s(row + o)); m.w32(T(from + 4), id()); m.w16(T(from + 8), 0);
          if (w(T(to)) === -1 || s(row + o) > w(T(to))) small(from, to, 3, f, 4, id(), true);
        }
        r.ebx = club;
        for (let i = 0; i < 5; i++) inc(0x72 + i, b(P0 + 0x5ac + i));
        // cards: a red one is three yellow ones
        const cards = a1 => i16(s(a1 + 1) * 3 + s(a1));
        if (b(P0 + 0x5b8) !== 0 || b(P0 + 0x5b9) !== 0) {
          inc(0x77, b(P0 + 0x5b8)); inc(0x78, b(P0 + 0x5b9));
          const v = cards(row + 0x77);
          if (!lone() && (none(0x338) || v > cards(T(0x334)))) {
            m.w8(T(0x334), b(row + 0x77)); m.w8(T(0x335), b(row + 0x78)); m.w32(T(0x338), id()); m.w16(T(0x33c), 0);
            if (b(T(0x70)) === 0xff || v > cards(T(0x70))) small(0x334, 0x70, 3, 0x2d, 4, id(), s(row + 0x77) >= 2 && s(row + 0x78) >= 2);
          }
        }
        if (!lone() && side === 0 && g + a > 0) {
          r.edi = NONE;
          if (better(0x408, 0x00783710)) {
            put(T(0x408), D);
            if (better(0x144, 0x00783710)) { h('6c7a'); if (g + a >= 0xa) mark(0x32); put(T(0x144), T(0x408)); }   // untested
          }
        }

        // its players
        for (let i = 0; i < 0x17; i++) {
          w32(0x14, i);
          const e = u32(P0 + 0x668 + 0x40 * i), pid = d(e + 4), E1 = o => b(e + o);
          w32(0x24, e);
          if (pid === NONE || (i > 0xa && E1(0x1f) === 0)) continue;
          const pl = person(c, m, pid);
          r.ebx = pl;
          if (c.x(pl, 0x144) !== 0) continue;
          const q = c.A(0x007c50a0, t, pl, 1), Q = o => u32(q + o), qi = (o, n) => m.w8(Q(o), b(Q(o)) + n), qw = (o, n) => m.w16(Q(o), m.u16(Q(o)) + n);
          r.edi = q;
          m.w32(Q(4), id());
          m.w8(Q(0x18), b(M + 0x4e));
          qi(8, 1);
          if (i > 0xa) { h('6de5'); qi(9, 1); }                             // untested
          const who = d(pl + 8);
          // the most of one kind in the season (o), of all (to)
          const most = (at1, o, to, f) => {
            if (lone() || !(none(o + 8) || s(Q(at1)) > s(T(o)))) return;
            m.w8(T(o), b(Q(at1))); m.w32(T(o + 4), who); m.w32(T(o + 8), id()); m.w16(T(o + 0xc), 0);
            if (b(T(to)) === 0xff || s(Q(at1)) > s(T(to))) small(o, to, 4, f, 4, who, true);
          };
          if (E1(0xe) !== 0) {
            qi(0xa, E1(0xe));
            most(0xa, 0x4a4, 0x1e0, 0x37);
            if (!lone() && (none(0x4b8) || E1(0xe) > s(T(0x4b4)))) {
              m.w8(T(0x4b4), E1(0xe)); m.w32(T(0x4b8), who);
              put(T(0x4bc), D);
              if (b(T(0x1f0)) === 0xff || E1(0xe) > s(T(0x1f0))) {
                if (E1(0xe) >= 5) { h('6fb6'); mark(0x38); }                // untested
                m.w8(T(0x1f0), b(T(0x4b4))); m.w32(T(0x1f4), d(T(0x4b8)));
                put(T(0x1f8), T(0x4bc));
              }
            }
          }
          qi(0xb, E1(0xf)); qi(0xc, E1(0x10)); qi(0xd, E1(0x11));
          if (E1(0x14) !== 0) { qi(0xe, E1(0x14)); most(0xe, 0x4f8, 0x234, 0x39); }
          qi(0xf, g); qi(0x10, a);
          if (g > a) qi(0x11, 1); else if (g < a) qi(0x12, 1);
          if (E1(0x19) !== 0 || E1(0x1a) !== 0) {
            h('71c5');                                                      // untested
            qi(0x13, E1(0x19)); qi(0x14, E1(0x1a));
            const v = cards(Q(0x13));
            m.w16(at0(0x18), v);
            if (!lone() && (none(0x534) || v > cards(T(0x52c)))) {
              m.w8(T(0x52c), b(Q(0x13))); m.w8(T(0x52d), b(Q(0x14))); m.w32(T(0x530), who); m.w32(T(0x534), id()); m.w16(T(0x538), 0);
              if (b(T(0x268)) === 0xff || v > cards(T(0x268))) small(0x52c, 0x268, 4, 0x3c, 4, who, s(Q(0x13)) >= 2 && s(Q(0x14)) >= 2);
            }
          }
          if (d(e + 4) === d(M + 0xd0)) { qi(0x15, 1); most(0x15, 0x51c, 0x258, 0x3b); }
          for (const [o, y] of [[0x16, 0x22], [0x1a, 0x32], [0x1c, 0x33], [0x1e, 0x36], [0x20, 0x15], [0x22, 0x12], [0x24, 0x13]]) qw(o, E1(y));
          // the minutes he played
          const off = s(e + 0x1f), last = () => (E1(0x1d) !== 0 ? s(e + 0x1d) : w(M + 0xe2));
          let min = 0;
          if (i < 0xb) { if (E1(0x21) !== 0) { h('743e'); min = s(e + 0x21); } else min = last(); }   // untested
          else { h('745e'); if (off !== 0) min = (E1(0x21) !== 0 ? s(e + 0x21) : last()) - off; }   // untested
          m.w32(Q(0x28), d(Q(0x28)) + min);

          // the youngest and the oldest who has played: today against his
          // birthday (vf +0x5c) as the one on record was then
          const born = o => (r.edi = c.X(pl, 0x5c, at0(o)));
          const flag = v => m.w32(FL, d(FL) | v);
          const clear = (o, v) => { m.w32(ST, 0); if ((d(FL) & v) !== 0) { m.w32(FL, d(FL) & ~v); w32(o, DATE_VT); } };
          const age = (rec, o, v, state, sign) => {
            const p = born(o);
            flag(v);
            m.w8(ST, state);
            const was = c.A(0x00975ee0, T(rec + 0x10), T(rec));
            const is = c.under([p], () => { w32(0x18, was); return c.A(0x00975ee0, DATE, p); });
            return sign * i32(is) > sign * i32(was);
          };
          const aged = (o, to, f, sign, L) => {
            let yes = !lone() && (none(o + 0x18) || age(o, L[0], L[1], L[2], sign));
            clear(L[0], L[1]);
            if (!yes) return;
            const p = c.X(pl, 0x5c, at0(L[3]));
            m.w16(T(o + 6), m.u16(u32(p + 6))); m.w16(T(o + 4), m.u16(u32(p + 4)));
            m.w32(T(o + 8), who);
            put(T(o + 0xc), D);
            w32(L[3], DATE_VT);
            yes = none(to + 0x18) || age(to, L[4], L[5], L[6], sign);
            clear(L[4], L[5]);
            if (!yes) return;
            if (year() >= 0x7d6) {
              h('797f:' + to);                                              // untested
              const p1 = c.X(pl, 0x5c, at0(L[7]));
              flag(L[8]);
              const y = m.u16(YEAR) - m.u16(u32(p1 + 6));
              if ((sign < 0 ? y < 0x14 : y > 0x23) && d(T(to + 8)) !== who) mark(f);
              m.w32(FL, d(FL) & ~L[8]);
              w32(L[7], DATE_VT);
            }
            copy(to, o, [[6, 2], [4, 2], [8, 4]]);
            put(T(to + 0xc), T(o + 0xc));
          };
          aged(0x53c, 0x278, 0x3d, -1, [0xa8, 1, 2, 0x70, 0x80, 2, 3, 0xa0, 4]);
          aged(0x584, 0x2c0, 0x3e, 1, [0x90, 8, 4, 0x78, 0x88, 0x10, 5, 0x98, 0x20]);
        }
        w32(0x14, 0x17);
      }
      w32(0x68, 2);
      m.w32(T(0x3c0), NONE);
      m.w32(T(0x508), 0xbf800000);
    } finally { done(); }
  });

  // 007b8c60 (thiscall): the first entry's owner of its list (+0x1c)
  def(0x007b8c60, 0, 'u32', (R, t) => {
    const m = R.m, p = m.u32(u32(u32(t) + 0x1c));
    if (p === 0) { h('8c6b'); return 0; }                        // untested
    return m.u32(u32(p + 4));
  });

  // 007fed20 (thiscall on a fixture list's owner; a fixture; ret 4): the
  // fixture taken out of it, its stage (+0x88) cleared when it is this one
  def(0x007fed20, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: x }));
    if (m.u32(u32(x + 0x88)) === t) { h('ed32'); c.A(0x0074ec80, x, 0); }
    c.A(0x007b4e00, t, x);
  });

  // 006256d0 (thiscall on the news; a match's record, a byte; ret 8): the
  // news of a national match, only when a side's nation is one that counts
  // (its byte +0xbf, or a person at the head of the side)
  // 00625802..00626415 of 006256d0: a match with a side whose players are of
  // clubs: the piece on it
  // (counts: the match of a national side, any with a nation that counts)
  function matchNews(m, R, c, r, E, S, rec, x, part, t, big, known, counts) {
    const D = o => m.u32(u32(S + o)), w32 = (o, v) => m.w32(u32(S + o), v), w8 = (o, v) => m.w8(u32(S + o), v), B = o => m.u8(u32(S + o));
    const one = m.u32(u32(x + 0x10)), two = m.u32(u32(x + 0x18));
    const has = counts || (who => who !== 0 && c.A(0x00753030, m.u32(u32(who + 0x1c))) !== 0
      && c.x(vb(m, c.A(0x00753030, m.u32(u32(who + 0x1c))), 4), 0x140) !== 0);
    const PEOPLE = 0x00d54efc;
    let mine = 0;
    if (known && has(one)) { r.ebp = mine = one; r.ebx = lo(r.ebx, 0); w32(0x14, one); w32(0x38, two); w8(0x70, 0); }
    if (has(two) && mine === 0) { h('588f'); w32(0x38, one); r.ebp = mine = two; r.ebx = lo(r.ebx, 1); w32(0x14, two); w8(0x70, 1); }
    if (mine === 0 || D(0x38) === 0 || c.A(0x0074f5b0, D(0x38), 1) === 0) return;
    if (m.u32(u32(x + 8)) !== 0) w32(0x84, m.u32(u32(x + 8)));
    c.A(0x004613d0, u32(S + 0xa0));
    m.w32(u32(E - 4), 0);
    c.A(0x007b17a0, x, u32(S + 0xa0), 1);
    const side = r.ebx & 0xff, a = u32(rec + side * 0x688), z = u32(rec + (side === 0 ? 0x688 : 0));
    w32(0x18, a); w32(0x54, z);
    const g = m.u8(u32(a + 0x5a9)), g2 = m.u8(u32(z + 0x5a9)), d = i8(g - g2);
    w8(0x8c, g); w8(0x90, g2);
    w8(0x50, d >= 4 ? 7 : d > 1 ? 6 : d === 1 ? 5 : d === 0 ? 4 : d === -1 ? 3 : d > -4 ? 2 : 1);
    // what the repute counts for, by the part of the world
    const LESS = [0, 2, 0, 2, 2, 2, 2, 2, 0, 0, 1, 1, 2, 2, 2, 2, 2, 1];
    const less = (how, v) => u32(v - (how === 0 ? (h('599f'), Math.max(div(i16(v), 2), 0xbb8)) : (h('59b5'), Math.max(div(i16(v) * 2, 3), 0x1388))));   // the first untested
    r.ebx = m.u16(u32(mine + 0x48)); w32(0x3c, r.ebx);
    const area = u32(m.u32(u32(mine + 0x20)) - 1), how = area <= 0x11 ? LESS[area] : 2;
    if (how !== 2) { r.ebx = less(how, r.ebx); w32(0x3c, r.ebx); }
    r.ebx = lo16(r.ebx, m.u16(u32(D(0x38) + 0x48)));
    const area2 = u32(m.u32(u32(D(0x38) + 0x20)) - 1);
    if (area2 <= 0xb && LESS[area2] !== 2) { h('59eb'); r.ebx = less(LESS[area2], r.ebx); }   // untested
    const gap = i16(D(0x3c) - r.ebx), low = i16(r.ebx) < 0x802;
    w8(0x68, gap >= 0xfa0 && low ? 5 : gap >= 0x5dc ? 4 : gap >= -0x5dc ? 3 : gap >= -0xfa0 ? 2 : i16(D(0x3c)) >= 0x802 ? 2 : 1);
    // the original adds the addresses of the two sides' figures
    const pa = u32(a + 0x5cc), pz = u32(z + 0x5cc);
    r.ebp = z;
    w32(0x54, pz); w32(0x18, u32(pz + pa)); w32(0x40, pa);
    r.ebx = lo(r.ebx, m.u8(u32(z + 0x5b1)));
    const ga = m.u8(u32(a + 0x5b1)), q = f64(m, 0x00ab62b8) / i32(pz + pa), ZERO = f64(m, 0x00ab5ee0);
    w8(0x12, r.ebx);
    w64(m, u32(S + 0x94), i32(pz) * q * f64(m, 0x00adb7d0));
    w64(m, u32(S + 0x78), i32(pa) * q * f64(m, 0x00adb7d0) - f64(m, 0x00bf5ff8));
    if (ZERO > f64(m, u32(S + 0x78))) { h('5af9'); w64(m, u32(S + 0x78), ZERO); }
    let v = f64(m, u32(S + 0x94)) - f64(m, 0x00bf5ff8);
    if (ZERO > v) { h('5b1f'); v = ZERO; }
    w32(0x18, i8(ga));
    const n1 = c.ftol(0x00625b3b, i8(ga) + f64(m, u32(S + 0x78)));
    w32(0x18, i8(B(0x12)));
    r.ebx = lo(r.ebx, n1);
    const n2 = c.ftol(0x00625b51, i8(B(0x12)) + v);
    r.ebx = lo(r.ebx, n1 - n2);
    const dd = i8(n1 - n2);
    w8(0x3c, dd >= 0xf ? 1 : dd >= 5 ? 2 : dd >= -5 ? 3 : dd < -0xf ? 5 : 4);
    r.ebp = 0;
    w8(0x18, 0);
    if (i16(c.A(0x00434fe0, u32(x + 0x24))) > 0x6a4) w8(0x18, 1);
    for (const o of [0x60, 0x5c]) w8(o, 0);
    for (const o of [0x4c, 0x64, 0x1c, 0x88]) w32(o, 0);
    for (const o of [0x74, 0x13, 0x12, 0x54, 0x44, 0x11]) w8(o, 0);
    w32(0x6c, u32(rec + 0x5a8)); w32(0x48, r.edi = u32(x + 0x10)); w32(0x9c, u32(0xfffffa58 - rec)); w32(0x40, 2);
    for (let k = 0; k < 2; k++) {
      const who = m.u32(D(0x48)), n = D(0x6c);
      if (who !== 0 && who === D(0x14)) {
        r.ebx = 0;
        for (let i = 0; i < i8(m.u8(n)); r.ebx = ++i) {
          w32(0x94, u32(D(0x9c) + n));
          const p = r.edi = u32(D(0x94) + (i << 6) + rec), id = m.u32(u32(p + 0x66c));
          if (id === NONE) continue;
          const L = m.u32(PEOPLE);
          const l = m.u32(L), man = r.ebp = i32(id) < m.i32(u32(L + 0x14)) ? (h('5c6c'), c.X(u32(L + 0xc), 0x24, id)) : i32(id) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : 0;
          if (man === 0 || c.A(0x007220f0, man) === 0 || c.X(c.A(0x007220f0, man), 0x80) === 0 || c.x(man, 0x144) !== 0) continue;
          m.w32(u32(S - 4), m.u16(u32(rec + 0xe2))); m.w8(u32(S - 8), i < 0xb ? 1 : 0);
          const F = u32(S - 0x48);
          w32(0x78, F);
          c.esp = F;
          c.A(0x00620240, F, u32(p + 0x668));
          c.esp = S;
          const by = [];
          for (let j = 0; j < 18; j++) by.push(m.u32(u32(F + 4 * j)));
          if (i8(c.A(0x00623650, t, ...by)) < 0x50) continue;
          w8(0x11, B(0x11) + 1);
          const mark = m.u8(u32(p + 0x68a));
          if (mark < D(0x88)) continue;
          w32(0x88, mark); w32(0x1c, man); w8(0x13, mark); w8(0x12, m.u8(u32(p + 0x676)));
        }
      }
      w32(0x48, u32(D(0x48) + 8)); w32(0x6c, u32(n + 0x688)); w32(0x40, 1 - k);
    }
    if ((big & 0xff) === 0 && i8(B(0x11)) < 3) return;
    const best = D(0x1c);
    if (best !== 0) {
      h('5d93');
      const mark = i8(B(0x13));
      w8(0x74, mark); w8(0x54, B(0x12));
      if (i8(B(0x12)) > 1) w8(0x44, 2);
      if (mark > 9) w8(0x74, 9); else if (mark < 5) w8(0x74, 5);
    }
    const count = () => i8(m.u8(u32(rec + 0x59c)));
    if (count() > 0 && best !== 0 && B(0x44) === 0) {
      const at = i => u32(rec + i * 24 + 0xec), sideOf = o => m.u32(u32(rec + 0x14 + i8(B(o)) * 8)), A = u32(S - 0x1c);
      r.ebx = lo(r.ebx, 0); r.ebp = 0x00ab534c;
      for (let i = 0; i < count(); r.ebx = lo(r.ebx, ++i)) {
        c.A(0x00620200, u32(S + 0x20), at(i));
        m.w32(u32(S - 4), rec);
        w32(0x78, A);
        m.w8(u32(E - 4), 1);
        c.esp = A;
        c.A(0x00620200, A, u32(S + 0x20));
        c.esp = S;
        r.edi = c.A(0x00620360, t, ...[0, 1, 2, 3, 4, 5].map(j => m.u32(u32(A + 4 * j))), rec);
        c.A(0x00620200, u32(S + 0xb8), u32(S + 0x20));
        w32(0xb8, 0x00ab534c);
        if (r.edi === best && sideOf(0xbc) === D(0x14) && B(0x26) === 0xf) {
          h('5e95');                                                        // untested
          w8(0x5c, B(0x2c)); w8(0x60, 0xf); w32(0x4c, D(0x30)); w32(0x64, D(0x34)); w8(0x44, 4);
        }
        m.w8(u32(E - 4), 0);
        w32(0x20, 0x00ab534c);
      }
      // the same twice more, the copies made in place
      const copy = (to, from) => {
        m.w32(to, 0x00bf5168);
        for (const o of [4, 5, 6, 0xc]) m.w8(u32(to + o), m.u8(u32(from + o)));
        for (const o of [8, 0x10, 0x14]) m.w32(u32(to + o), m.u32(u32(from + o)));
      };
      for (const [state, kind] of [[2, 6], [3, 1]]) {
        w8(0x11, 0);
        for (let i = 0; i < count(); w8(0x11, ++i)) {
          const f = at(i);
          r.ebx = lo(r.ebx, m.u8(u32(f + 0xc))); r.edi = m.u32(u32(f + 0x10)); r.ebp = m.u32(u32(f + 0x14));
          copy(u32(S + 0x20), f);
          m.w32(u32(S - 4), rec);
          copy(A, f);
          m.w8(u32(E - 4), state);
          w32(0x78, A);
          const man = c.A(0x00620360, t, ...[0, 1, 2, 3, 4, 5].map(j => m.u32(u32(A + 4 * j))), rec);
          if (man === best && sideOf(0x24) === D(0x14) && B(0x26) === kind) {
            h(kind === 6 ? '5fb5' : '60d6');                                // the first untested
            w8(0x5c, r.ebx); w8(0x60, kind); w32(0x4c, r.edi); w32(0x64, r.ebp); w8(0x44, kind === 6 ? 3 : 1);
          }
          m.w8(u32(E - 4), 0);
          w32(0x20, 0x00ab534c);
        }
      }
    }
    if (B(0x44) === 2 && best !== 0) {
      // (his goals looked for: the last of them would be kept, but the figure
      // compared is still 0 and none is)
      h('612d');                                                            // untested
      const A = u32(S - 0x1c);
      w32(0x48, 0); w32(0x40, 0); w8(0x12, 0); w8(0x13, 0); w8(0x11, 0);
      for (let i = 0; i < count(); w8(0x11, ++i)) {
        const f = u32(rec + i * 24 + 0xec);
        r.ebx = lo(r.ebx, m.u8(u32(f + 4))); r.edi = m.u32(u32(f + 0x10)); r.ebp = m.u32(u32(f + 0x14));
        for (const to of [u32(S + 0x20), A]) {
          m.w32(to, 0x00bf5168);
          for (const o of [4, 5, 6, 0xc]) m.w8(u32(to + o), m.u8(u32(f + o)));
          for (const o of [8, 0x10, 0x14]) m.w32(u32(to + o), m.u32(u32(f + o)));
        }
        m.w32(u32(S - 4), rec);
        m.w8(u32(E - 4), 4);
        w32(0x78, A);
        c.esp = A;
        const man = c.A(0x00620360, t, ...[0, 1, 2, 3, 4, 5].map(j => m.u32(u32(A + 4 * j))), rec);
        c.esp = S;
        if (man === best && m.u32(u32(rec + 0x14 + i8(m.u8(u32(f + 4))) * 8)) === D(0x14) && B(0x26) === 1 && i32(D(0x4c)) > i32(D(0x48))) {
          h('6214');
          w8(0x12, B(0x2c)); w8(0x13, 1); w32(0x48, r.edi); w32(0x40, r.ebp);
        }
        m.w8(u32(E - 4), 0);
        w32(0x20, 0x00ab534c);
      }
      w8(0x5c, B(0x12)); w8(0x60, B(0x13)); w32(0x4c, D(0x48)); w32(0x64, D(0x40));
    }
    r.esi = D(0x14);
    c.A(0x006218d0, u32(S + 0xd0));
    r.ebx = u32(big);
    w32(0x78, u32(S - 0x54));
    m.w8(u32(E - 4), 5);
    c.A(0x00565cb0, u32(S + 0xd0), ...[0x14, 0x38, 0x8c, 0x90, 0x70, 0x50, 0x68, 0x3c, 0x84].map(D), 0x00ae0f88, 0x00ae0f78, ...[0xa8, 0xac, 0xb0, 0xb4, 0x18].map(D), 0, 0,
      ...[0x60, 0x5c, 0x4c, 0x64].map(D), 0, u32(big), ...[0x1c, 0x74, 0x54, 0x44].map(D), NONE, NONE);
    if ((big & 0xff) === 0) { c.A(0x0064fd50, part, u32(S + 0xd0), r.esi, 0); return; }
    h('637a');                                                              // untested
    const land = c.under([NONE, NONE, 0], () => c.A(0x0074d2f0, r.esi));
    r.edi = part;
    c.A(0x0064f990, part, u32(S + 0xd0), land, NONE, NONE, 0);
    const boss = () => c.A(0x0074f5b0, r.esi, 1);
    if (c.a(0x0074ecf0, r.esi, 1) === 0 || boss() === 0 || c.A(0x00722090, vb(m, boss(), 4)) === 0) return;
    c.A(0x0064f8d0, part, u32(S + 0xd0), c.A(0x00722090, vb(m, boss(), 4)), 0xa, 0);
  }
  def(0x006256d0, 2, 'none', (R, t, rec, big) => {
    const m = R.m, E = R.sp, S = u32(E - 0x178), PART = 0x009824d0, LAND = 0x0074d2f0;
    t = u32(t); rec = u32(rec);
    const done = seh(R, E, 0x00a686e2);
    try {
      const w32 = (o, v) => m.w32(u32(S + o), v);
      save(R, u32(E - 0x168), 'ebx', 'ebp', 'esi', 'edi');
      w32(0x58, t);
      if (rec === 0) return;                                                // untested
      const x = u32(rec + 4), r = regs(R, { esi: rec, edi: x, ebp: 0 }), c = caller(R, S, r);
      r.ebx = lo(r.ebx, 0xff);
      w32(0x14, 0); w32(0x38, 0); m.w8(u32(S + 0x70), 0xff); w32(0x84, 0);
      const k = m.u8(0x00d0d30e), part = c.A(PART, null, k);
      w32(0x80, part);
      const p = c.under([k], () => c.A(PART, null, m.u8(0x00d0d30c)));
      const who = p !== 0 ? m.u32(u32(p + 8)) : 0;
      const known = who !== 0 && c.A(0x007ce5f0, who) !== 0;
      if (!known) h('57ab');                                                // untested
      if ((big & 0xff) === 0) {
        matchNews(m, R, c, r, E, S, rec, x, part, t, big, known);
        return;
      }
      const counts = side => side !== 0 && c.A(LAND, side) !== 0
        && (m.u8(u32(c.A(LAND, side) + 0xbf)) !== 0 || c.a(0x0074ecf0, side, 1) !== 0);
      matchNews(m, R, c, r, E, S, rec, x, part, t, big, known, counts);
    } finally { done(); }
  });

  // 008a1550 (cdecl; a kind; its figures, the number of kinds; ret 0xc): a
  // table of six
  // (kinds of two words, a number and two bytes)
  const SIX = [[1, 0x14, 0], [1, 0x14, 1], [1, 0x12, 1], [1, 0x12, 1], [2, 0x49, 9], [2, 0x49, 9]];
  def(0x008a1550, 3, 'u8', (R, _, k, out, count) => {
    const m = R.m;
    out = u32(out);
    if (u32(count) !== 0) m.w8(u32(count), 6);
    if (out === 0) return 1;
    saveReg(R, u32(R.sp - 4), 'esi');
    const q = SIX[i8(k)];
    if (!q) { h('15d4'); return 0; }                                        // untested
    m.w16(out, q[0]); m.w32(u32(out + 4), q[1]); m.w8(u32(out + 8), q[2]); m.w8(u32(out + 9), 0);
    return lo(0, 1);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayTre = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
