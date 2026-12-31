// W2C-N10: the competitions' own code as a new game is made (0043e360(0)):
// each one's first stage and the clubs in it, the rules of its rounds, the
// national sides' first men (0080d8a0); and one competition's new season in
// the days after (0088bf00). Ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 16).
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

  // the branches taken (labels; read by src/test/game-new-n10.test.js)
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
  const DB_NATIONS = 0x00d54ef4, DB_PEOPLE = 0x00d54efc, DB_TEAMS = 0x00d54f2c, DB_COMPS = 0x00d54ee0;
  const COMP = 0x00404230;                  // a competition by its number
  // a list of pointers (0x10 bytes: the vftable, +4 the block, +8 how many,
  // +0xc room for), empty at S + o; its vftable once it is let go
  const LIST = 0x00af7590, LIST0 = 0x00af2bc0, CLUBS = 0x00c4034c;
  const list = (F, o, vt) => { F.w(o + 4, 0); F.s(o + 8, 0); F.w(o, vt || LIST); F.s(o + 0xc, 0); };
  // let go: esi is the C library's free from here on
  function drop(c, m, F, o, vt) {
    c.r.esi = m.u32(0x00ab51dc);
    F.w(o, vt || LIST);
    if (F.d(o + 4) !== 0) { c.A(FREE, null, F.d(o + 4)); F.w(o + 4, 0); }
    F.s(o + 8, 0); F.s(o + 0xc, 0); F.w(o, LIST0);
  }
  // record i of one of the data base's tables (+0 the added ones, +0xc the
  // first [+0x14]): the table's address is at `at0`
  function pick(c, m, at0, i, stop) {
    const all = m.u32(at0);
    if (i < m.i32(u32(all + 0x14))) no(stop);
    const L = m.u32(all);
    return i < m.i32(u32(L + 8)) ? c.X(L, 0x24, i) : 0;
  }
  const many = (m, at0) => m.i32(u32(m.u32(m.u32(at0)) + 8));
  // the first team of a club or nation (+0x58), 0 for none
  const team1 = (c, m, x) => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0);

  // ---- marks read from the code -----------------------------------------------------------------
  // 0089e4a0, 008a1110 and 008a11e0 are switches over competitions' numbers:
  // which mark a number has is read from the user's exe at run time (a table
  // of bytes, a table of addresses, `mov al, mark` or `xor al, al` there)
  const CODE = [0x0089e4a0, 0x008a1278];
  let code = null;
  function setExe(exe) {
    const GM = node ? require('./game-mem.js') : root.CMGameMem;
    const s = GM.peSections(exe).find(x => x.va <= CODE[0] && CODE[1] <= x.va + x.bytes.length);
    if (!s) throw new Error('cm0304.exe: ' + hx(CODE[0]) + ' is not in a section');
    code = s.bytes.slice(CODE[0] - s.va, CODE[1] - s.va);
  }
  function mark(bytes, jumps, i) {
    if (!code) {
      if (!node) throw new Error(hx(CODE[0]) + ': its code is not set (setExe)');
      setExe(require('./game-mem.js').readExe());
    }
    const b = a => code[a - CODE[0]], j = jumps + 4 * b(bytes + i);
    const to = u32(b(j) | b(j + 1) << 8 | b(j + 2) << 16 | b(j + 3) << 24);
    if (b(to) === 0xb0) return b(to + 1);
    if (b(to) === 0x32 && b(to + 1) === 0xc0) return 0;
    throw new Error(hx(to) + ': not a mark');
  }
  const kind = (R, x) => { const c = caller(R, R.sp, regs(R, { eax: R.m.u32(u32(x)) })); return [c, c.X(u32(x), 8) | 0]; };
  // 0089e4a0, 008a1110, 008a11e0 (thiscall, the object not read; a team; ret
  // 4): its competition's mark from 1, 0 for none; the third: whether it is one
  def(0x0089e4a0, 1, 'u8', (R, _, x) => {
    const [c, id] = kind(R, x), i = u32(id - 0x2f0);
    return lo(c.r.eax, i > 0x32 ? 0 : mark(0x0089e520, 0x0089e4f4, i));
  });
  def(0x008a1110, 1, 'u8', (R, _, x) => {
    const [c, id] = kind(R, x);
    let v = 0;
    if (id > 0x82) {
      if (id > 0x67e) v = id === 0x1ffc4 ? 2 : 0;
      else if (id === 0x67e) v = 1;
      else if (id - 0x84 >= 0 && id - 0x84 <= 0xe) v = mark(0x008a11d0, 0x008a11b8, id - 0x84);
    } else if (id === 0x82) v = 4;
    else if (id - 0x6b >= 0 && id - 0x6b <= 0x16) v = mark(0x008a11a0, 0x008a1184, id - 0x6b);
    return lo(c.r.eax, v);
  });
  def(0x008a11e0, 1, 'u8', (R, _, x) => {
    const [c, id] = kind(R, x);
    let v = 0;
    if (id === 0x7d) v = 1;
    else if (id < 0x7d) v = id >= 0x6b && id <= 0x7b ? mark(0x008a124c, 0x008a1244, id - 0x6b) : 0;
    else if (id > 0x92) v = id === 0x67e || id === 0x1ffc4 ? 1 : 0;
    else if (id >= 0x8e) v = 1;
    else v = id >= 0x7f && id <= 0x8c ? mark(0x008a1268, 0x008a1260, id - 0x7f) : 0;
    return lo(c.r.eax, v);
  });

  // ---- small ones -----------------------------------------------------------------------------------

  // 004fd3a0 (thiscall on a list; one, its place; ret 8): put in there
  def(0x004fd3a0, 2, 'u32', (R, t, v, at0) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    let cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      h('d3af');                                                              // untested
      cap = u16(cap + 0x1e);
      m.w16(u32(t + 0xc), cap);
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(cap) * 4)));
    }
    const n = m.i16(u32(t + 8)), i = i16(at0), buf = m.u32(u32(t + 4));
    if (n > i) save(R, u32(E - 4), 'ebx', 'edi');
    for (let j = n; j > i; j--) m.w32(u32(buf + 4 * j), m.u32(u32(buf + 4 * j - 4)));
    m.w16(u32(t + 8), n + 1);
    m.w32(u32(buf + 4 * i), v);
    return u32(at0);
  });
  // 008a1c60 (thiscall on a list of clubs; one; ret 4): put behind the last,
  // with room for 52 more when it is full; its place
  def(0x008a1c60, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const n = u16(cap + 0x34);
      m.w16(u32(t + 0xc), n);
      const c = caller(R, u32(E - 4), regs(R, { eax: i16(n) * 4, esi: t }));
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(n) * 4)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), v);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });
  // 0074efa0 (a comparator of teams): the level of their competitions (vf
  // 0x60; 0x64 for a team without one), of two of the same their own (+0x3c)
  def(0x0074efa0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    const y = m.u32(u32(b)), x = m.u32(u32(a)), cy = m.u32(u32(y + 0x38)), cx = m.u32(u32(x + 0x38));
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { eax: u32(a), ebp: y, esi: cx, edi: x }), c = caller(R, u32(E - 0x10), r);
    let same = cx === cy;
    if (!same && cx !== 0 && cy !== 0) {
      r.ebx = lo(r.ebx, c.x(cy, 0x60));
      same = c.x(cx, 0x60) === u8(r.ebx);
    }
    if (same) return u32(m.i8(u32(x + 0x3c)) - m.i8(u32(y + 0x3c)));
    h('efe3');                                                                // untested
    r.ebx = lo(r.ebx, cx !== 0 ? c.x(cx, 0x60) : 0x64);
    return u32(i8(r.ebx) - (cy !== 0 ? i8(c.x(cy, 0x60)) : 0x64));
  });
  // 0074ef10 (a comparator of teams; Ghidra lists it nowhere): their reputation
  def(0x0074ef10, 2, 'u32', (R, _, a, b) => {
    const m = R.m, v = p => m.i16(u32(m.u32(u32(p)) + 0x48));
    return u32(v(a) - v(b));
  });
  // 0075dd90 (a comparator of people's numbers; Ghidra lists it nowhere): of
  // two players vf 0x14, the better first; who is no player behind them
  def(0x0075dd90, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp, y = m.i32(u32(b)), x = m.i32(u32(a));
    save(R, E, 'esi', 'edi');
    const r = regs(R, { eax: x, esi: y }), c = caller(R, u32(E - 8), r);
    const man = i => {
      const all = m.u32(DB_PEOPLE);
      let p = 0;
      if (i !== -1) {
        if (i < m.i32(u32(all + 0x14))) p = c.X(u32(all + 0xc), 0x24, i);
        else if (i < m.i32(u32(m.u32(all) + 8))) p = c.X(m.u32(all), 0x24, i);
      }
      return c.A(0x007220f0, p);
    };
    const p = r.edi = man(x), q = man(y);
    if (p === 0) { h('de0a'); return q !== 0 ? 1 : 0; }                       // untested
    if (q === 0) { h('de1a'); return NONE; }                                  // untested
    const v = r.esi = u32(i16(c.X(q, 0x14)));
    return u32(v - i16(c.X(p, 0x14)));
  });
  // 00823a50 (thiscall): +0x11c; 008a0570: whether it is 2004 or later there
  def(0x00823a50, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x11c)));
  def(0x008a0570, 0, 'u32', (R, t) => (R.m.u16(u32(t + 0x7c)) < 0x7d4 ? 0 : 1));
  // 008a16b0 (thiscall): whether it is a season of the finals (every fourth
  // year from 2004)
  def(0x008a16b0, 0, 'u8', (R, t) => {
    const y = R.m.u16(u32(t + 0x7c)), a = lo16(eaxIn(R), y);
    if (y === 0x7d4) return lo(a, 1);
    if (y <= 0x7d7) return lo(a, 0);
    h('16c0');                                                                // untested
    return (y - 0x7d4) % 4 === 0 ? 1 : 0;
  });
  // 008a1060 (thiscall; a place in the group, how many go on, where to; ret
  // 0xc): six of them, and what each place leads to
  def(0x008a1060, 3, 'u8', (R, t, place, out, n) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx');
    out = u32(out); n = u32(n);
    if (n !== 0) m.w8(n, 6);
    if (out === 0) return lo(out, 1);
    const k = i8(place), b = (o, v) => m.w8(u32(out + o), v);
    if (k < 0 || k > 5) { h('10e6'); return lo(out, 0); }                     // untested
    const late = m.u16(u32(t + 0x7c)) !== 0x7d3;
    if (k >= 4 && late) h('10cc');                                            // untested
    b(8, [8, 2, 9][k >> 1]);
    m.w32(u32(out + 4), k < 4 ? 0x49 : 0x1c);
    m.w16(out, k < 4 || late ? 7 : 0);
    b(9, 0);
    return lo(out, 1);
  });
  // 008194f0 (thiscall on a stage of groups): vf 0x60 of each; 0081af10 (one
  // argument; ret 4): vf 0x1c of each with it, the sum of what they give
  def(0x008194f0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4), n = () => m.i8(u32(t + 0x30));
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (n() <= 0) return;                                                     // untested
    save(R, u32(E - 0xc), 'esi');
    r.esi = u32(t + 0x28);
    for (let i = 0; i < n(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) c.X(c.X(u32(t + 0x28), 0x24, m.u32(I)), 0x60);
  });
  def(0x0081af10, 1, 'u16', (R, t, x) => {
    const m = R.m, E = R.sp, I = u32(E - 4), n = () => m.i8(u32(t + 0x30));
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebp: 0, edi: t }), c = caller(R, u32(E - 0x14), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (n() <= 0) return lo16(r.eax, 0);                                      // untested
    save(R, u32(E - 0x10), 'esi');
    r.esi = u32(t + 0x28);
    for (let i = 0; i < n(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      r.ebp = u32(r.ebp + c.X(c.X(u32(t + 0x28), 0x24, m.u32(I)), 0x1c, x));
    }
    return lo16(r.eax, r.ebp);
  });
  // 008baba0 (thiscall on a competition of several parts; a year; ret 4): it
  // is that season's (+0x94), and so is each part (vf 0x118)
  def(0x008baba0, 1, 'none', (R, t, year) => {
    const m = R.m, E = R.sp, I = u32(E + 4), n = () => m.i8(u32(t + 0x124));
    t = u32(t); year = u32(year);
    save(R, E, 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebp: year, esi: t }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    const k = n();
    m.w16(u32(t + 0x94), year);
    m.w8(u32(t + 0x96), 0);
    m.w8(I, 0);
    if (k <= 0) return;                                                       // untested
    save(R, u32(E - 0xc), 'edi');
    r.edi = u32(t + 0x11c);
    for (let i = 0; i < n(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) c.X(c.X(r.edi, 0x24, m.u32(I)), 0x118, year);
  });
  // 008b9580 (thiscall on a manager of the nations' tables; Ghidra lists it
  // nowhere): a quarter of each nation's figure +0xd2 eight times into its
  // list +0xd4, then 008b92b0; 008b9620 jumps there
  def(0x008b9580, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx');
    const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 0x14), r), { ebp, esi, edi } = r;
    if (many(m, DB_NATIONS) > 0) {
      save(R, u32(E - 8), 'ebp', 'esi', 'edi');
      for (let i = 0; i < many(m, DB_NATIONS); r.ebx = ++i) {
        const x = pick(c, m, DB_NATIONS, i, 0x008b95ae);
        const v = r.esi = u32(div(m.i16(u32(x + 0xd2)), 4));
        r.edi = u32(x + 0xd4);
        for (let k = r.ebp = 8; k > 0; r.ebp = --k) c.X(r.edi, 4, v);
      }
      Object.assign(r, { ebp, esi, edi });
    }
    c.esp = u32(E - 8);
    m.w32(u32(E - 0x10), 0x008b9610);
    return c.A(0x008b92b0, t, 1);
  });
  def(0x008b9620, 0, 'none', (R, t) => at(R, R.sp, 0x008b9580, u32(t)));

  // ---- where a competition's clubs come from -------------------------------------------------------------

  // 0089d430, 0089e310 (thiscall on a competition): the one it depends on
  // (+0xb0); 008a0e80: the same, and so many clubs go on (007b4c20)
  const from = id => (R, t) => { at(R, u32(R.sp - 8), 0x007b7ba0, u32(t), id); return R.m.u32(u32(t + 0xb0)); };
  def(0x0089d430, 0, 'u32', from(0x0013db8e));
  def(0x0089e310, 0, 'u32', from(0x0013db8c));
  def(0x008a0e80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (m.u16(u32(t + 0x7c)) !== 0x7d3) h('0e8b');                            // untested
    c.A(0x007b4c20, t, m.u16(u32(t + 0x7c)) === 0x7d3 ? 1 : 2);
    c.A(0x007b7ba0, t, 0x1900e);
    return m.u32(u32(t + 0xb0));
  });
  // 0089dd60 (thiscall on a competition): how many of its first record's two
  // sides are known (007b4c00: +4, +8)
  const FIRST = 0x007b4c00;
  def(0x0089dd60, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: u32(t) }), c = caller(R, u32(E - 8), r);
    r.ebx = lo(r.ebx, 0);
    if (c.A(FIRST, t, 0) !== 0) {
      if (m.u32(u32(c.A(FIRST, t, 0) + 4)) !== 0) r.ebx = lo(r.ebx, 1);
      if (m.u32(u32(c.A(FIRST, t, 0) + 8)) !== 0) { h('dd93'); r.ebx = lo(r.ebx, u8(r.ebx) + 1); }   // untested
    }
    return lo(r.eax, r.ebx);
  });
  // 0089dda0 (thiscall on a competition; a team; ret 4): whether the team's
  // club is one of the two
  def(0x0089dda0, 1, 'u8', (R, t, team) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: u32(t) }), c = caller(R, u32(E - 8), r);
    if (c.A(FIRST, t, 0) === 0) return lo(r.eax, 0);                          // untested
    if (m.u32(u32(c.A(FIRST, t, 0) + 4)) === 0) return lo(r.eax, 0);          // untested
    save(R, u32(E - 8), 'ebx');
    const ebx = r.ebx;
    c.esp = u32(E - 0xc);
    const x = c.A(FIRST, t, 0);
    r.edi = u32(team); r.ebx = x;
    const own = c.A(0x0074d2f0, team);
    c.esp = u32(E - 8);
    r.ebx = ebx;
    if (m.u32(u32(x + 4)) === own) return lo(r.eax, 1);
    const y = r.esi = c.A(FIRST, t, 0);
    return lo(r.eax, m.u32(u32(y + 8)) === c.A(0x0074d2f0, team) ? 1 : 0);
  });
  // 008a1a10, 008a1ab0 (thiscall on a competition): the holders (007b4c00's
  // +4) enter it (007b5ae0), then the first of last season's (+0x10: +0x18)
  // if that is another; the second: last season's other finalist (+0x1c) when
  // it is the same
  const holders = other => (R, t) => {
    const m = R.m, E = R.sp, ENTER = 0x007b5ae0;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r), last = () => m.u32(u32(t + 0x10));
    if (c.A(FIRST, t, 0) === 0) return;                                       // untested
    if (m.u32(u32(c.A(FIRST, t, 0) + 4)) === 0) return;                       // untested
    const own = () => team1(c, m, m.u32(u32(c.A(FIRST, t, 0) + 4)));
    c.A(ENTER, t, own(), 0, 1, 0);
    if (last() === 0) { if (other) no(0x008a1b4d); return; }                  // (it reads address 0x1c there)
    save(R, u32(E - 4), 'edi');
    const edi = r.edi, x = r.edi = m.u32(u32(last() + 0x18));
    c.esp = u32(E - 8);
    const same = x === own();
    r.edi = edi;
    c.esp = u32(E - 4);
    if (!same) c.A(ENTER, t, m.u32(u32(last() + 0x18)), 1, 1, 0);
    else if (other) { h('1b4d'); c.A(ENTER, t, m.u32(u32(last() + 0x1c)), 1, 1, 0); }   // untested
  };
  def(0x008a1a10, 0, 'none', holders(false));
  def(0x008a1ab0, 0, 'none', holders(true));
  // 007b90b0 (cdecl; a competition's number, a list, a least and a most level
  // of a team or 0xff, whether teams of another (+0x20) stay out): the teams
  // that play in it or in what is under it, the best first, put in the list;
  // how many
  def(0x007b90b0, 5, 'u32', (R, _, id, out, least, most, own) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), done = seh(R, E, 0x00a79d18), F = frame(m, S);
    id = u32(id); out = u32(out);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const all = m.u32(DB_TEAMS), n = m.i32(u32(m.u32(all) + 8));
      const r = regs(R, { eax: 0, ebx: u32(n), ebp: all, edi: 0 }), c = caller(R, S, r);
      F.w(0x10, 0); list(F, 0x14); F.w(0x2c, 0);
      for (let i = 0; i < n; r.edi = ++i) {
        if (i >= m.i32(u32(m.u32(all) + 8))) no(0x007b9114);
        const x = r.esi = c.X(m.u32(all), 0x24, i), of = () => m.u32(u32(x + 0x38));
        if (c.A(0x0074d2f0, x) === 0) continue;
        if (of() === 0) continue;
        if (c.X(of(), 8) !== id) {
          if (c.x(of(), 0x1c, 0) === 0 || c.x(of(), 0x24) === 0 || c.X(of(), 0x104) === 0) continue;
          if (c.X(c.X(of(), 0x104), 8) !== id) continue;
        }
        if (u8(own) !== 0 && m.u32(u32(x + 0x20)) !== 0) continue;
        if (u8(least) !== 0xff) {
          h('9194');                                                          // untested
          const k = m.i8(u32(x + 0x3c));
          if (k < i8(least) || k > i8(most)) continue;
        }
        c.A(0x0052ffe0, F.at(0x14), x);
        F.w(0x10, F.d(0x10) + 1);
      }
      if (n > 0 && F.d(0x18) !== 0 && F.sw(0x1c) >= 2) c.A(QSORT, null, F.d(0x18), F.sw(0x1c), 4, 0x0074efa0);
      r.esi = 0;
      if (F.sw(0x1c) > 0) r.edi = out;
      for (let i = 0; i < F.sw(0x1c); r.esi = ++i) c.X(out, 4, m.u32(c.X(F.at(0x14), 0x1c, i)));
      drop(c, m, F, 0x14);
      return F.uw(0x10);
    } finally { done(); }
  });

  // ---- a competition's first stage -------------------------------------------------------------------------

  // a knock-out stage (0x30 bytes, 00815cd0) of the list at S + L, or a draw
  // (0x34, 0081dbe0) with pots or 0, put into competition t; the new object's
  // address is kept at S + own, the exception state's byte at S + st goes from
  // `s0` to s0 + 1 and back
  function stage(c, F, t, own, st, s0, size, ctor, args, none) {
    const o = c.A(NEW, null, size);
    F.w(own, o);
    F.b(st, s0 + 1);
    if (o === 0) no(none);
    const s = c.A(ctor, o, ...args);
    F.b(st, s0);
    c.A(0x007b5cb0, t, s, 1);
  }
  // 00802100, 0088bd00 (thiscall on a competition): the two winners that play
  // for it (of two competitions, +0x10: +0x18; the second one's other finalist
  // when they are the same) in its one tie
  def(0x00802100, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), F = frame(m, S), done = seh(R, E, 0x00a7d7f3), L = F.at(0x14);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r);
      list(F, 0x14);
      F.w(0x2c, 0);
      const past = id => m.u32(u32(c.A(COMP, m.u32(DB_COMPS), id) + 0x10));
      const a = r.edi = m.u32(u32(past(0x0013db94) + 0x18)), q = past(0x0013db92);
      let b = m.u32(u32(q + 0x18));
      if (a === b) { h('216a'); b = m.u32(u32(q + 0x1c)); }                   // untested
      r.esi = b;
      if (a !== 0) c.A(0x0052ffe0, L, a);
      if (b !== 0) c.A(0x0052ffe0, L, b);
      stage(c, F, t, 0x10, 0x2c, 0, 0x30, 0x00815cd0, [0, L, 0, 0], 0x008021b1);
      drop(c, m, F, 0x14);
      return 0;
    } finally { done(); }
  });
  def(0x0088bd00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), F = frame(m, S), done = seh(R, E, 0x00a84973), L = F.at(0x14);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r);
      list(F, 0x14);
      F.w(0x2c, 0);
      const cup = r.edi = c.A(COMP, m.u32(DB_COMPS), 0x0013dba4), p = m.u32(u32(cup + 0x10));
      let b = r.esi = m.u32(u32(p + 0x18));
      const a = m.u32(u32(m.u32(u32(c.A(COMP, m.u32(DB_COMPS), 0x20) + 0x10)) + 0x18));
      if (a === b) { h('bd69'); r.edi = m.u32(u32(cup + 0x10)); b = r.esi = m.u32(u32(r.edi + 0x1c)); }   // untested
      if (a !== 0) c.A(0x0052ffe0, L, a);
      if (b !== 0) c.A(0x0052ffe0, L, b);
      stage(c, F, t, 0x10, 0x2c, 0, 0x30, 0x00815cd0, [0, L, 0, 0], 0x0088bdb3);
      drop(c, m, F, 0x14);
      return 1;
    } finally { done(); }
  });
  // 0088b0f0 (thiscall on a competition): all of its clubs (007b8e80) in one
  // league
  def(0x0088b0f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), F = frame(m, S), done = seh(R, E, 0x00a84973), L = F.at(0xc);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r);
      list(F, 0xc);
      F.w(0x24, 0);
      c.A(0x007b8e80, null, c.under([L, NONE, 0, 1], () => c.X(t, 8)), L, NONE, 0, 1);
      c.esp = u32(S - 0x14);
      const o = c.A(NEW, null, 0x54);
      c.esp = S;
      F.w(8, o);
      F.b(0x24, 1);
      if (o === 0) no(0x0088b164);
      const s = c.A(0x007ed030, o, 0, L, 0);
      F.b(0x24, 0);
      c.A(0x007b5cb0, t, s, 1);
      drop(c, m, F, 0xc);
      return 1;
    } finally { done(); }
  });
  // 0089ce10 (thiscall on a competition): the winners of two others, when
  // those have this season's, in its one tie
  def(0x0089ce10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), F = frame(m, S), done = seh(R, E, 0x00a8540b), L = F.at(0x1c);
    t = u32(t);
    try {
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: 0 }), c = caller(R, S, r);
      F.w(0x10, t);
      list(F, 0x1c);
      F.w(0x44, 0);
      list(F, 0x2c);
      F.b(0x44, 1);
      F.w(0x14, c.A(PART, null, m.u8(0x00d0d309)));
      const a = r.edi = c.A(COMP, m.u32(DB_COMPS), 0x1900f), one = r.ebx = m.u32(u32(m.u32(u32(a + 0x10)) + 0x18));
      const b = r.ebp = c.A(COMP, m.u32(DB_COMPS), 0x0013db92), two = m.u32(u32(m.u32(u32(b + 0x10)) + 0x18));
      const year = m.u16(u32(t + 0x7c)), pa = m.u32(u32(a + 0x10)), pb = m.u32(u32(b + 0x10));
      F.w(0x18, two);
      r.edi = lo16(pa, year);
      if (m.i16(u32(pa + 0x14)) + 1 < year || one === 0) no(0x0089ced9);
      c.A(0x0052ffe0, L, one);
      r.ebp = lo16(pb, m.u16(u32(pb + 0x14))); r.ebx = t;
      if (i16(r.ebp) + 1 < year || two === 0) no(0x0089cfb6);
      c.A(0x0052ffe0, L, two);
      stage(c, F, t, 0x18, 0x44, 1, 0x30, 0x00815cd0, [0, L, 0, 0], 0x0089d0ac);
      r.edi = m.u32(0x00ab51dc); r.ebx = LIST;
      const esi = r.esi;
      F.w(0x2c, LIST); F.s(0x34, 0); F.s(0x38, 0); F.w(0x2c, LIST0);
      r.ebp = LIST0;
      F.w(0x1c, LIST);
      if (F.d(0x20) !== 0) { c.A(FREE, null, F.d(0x20)); F.w(0x20, 0); }
      F.s(0x24, 0); F.s(0x28, 0); F.w(0x1c, LIST0);
      r.esi = esi;
      return 0;
    } finally { done(); }
  });
  // 008a2880 (thiscall on a competition): the first teams of 52 nations of a
  // part of the world, but for those that are in it already (0089dda0 of what
  // it depends on), by reputation in pots of ten or so, and the draw
  def(0x008a2880, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64), F = frame(m, S), done = seh(R, E, 0x00a85513), L = F.at(0x14);
    t = u32(t);
    try {
      save(R, u32(E - 0x5c), 'ebx', 'esi');
      const r = regs(R, { ebx: 0 }), c = caller(R, u32(S - 8), r), { ebp, edi } = r;
      F.w(0x10, t);
      list(F, 0x14, CLUBS);
      F.w(0x60, 0);
      const k = m.u8(u32(t + 0x11c));
      if (k !== 1) h('28cb');                                                 // untested
      F.b(0xb, k === 1 ? 0xa : k !== 2 ? 0xa : 9);
      save(R, S, 'ebp', 'edi');
      const up = r.ebp = m.u32(u32(t + 0xb0));
      F.b(0xa, 1);
      F.w(0xc, 0);
      r.edi = 0;
      for (let i = 0; i < many(m, DB_NATIONS); ) {
        const x = r.esi = pick(c, m, DB_NATIONS, i, 0x008a2910), land = () => m.u32(u32(x + 0x88));
        const skip = () => {
          if (c.X(x, 8) === 0x77 && m.u16(u32(F.d(0x10) + 0x7c)) === 0x7d2) return true;
          if (land() === 0 || c.X(land(), 8) !== 3) return true;
          return up !== 0 && c.x(up, 0x1c, 1) !== 0 && c.a(0x0089dda0, up, team1(c, m, x)) !== 0;
        };
        if (!skip()) {
          c.A(0x008a1c60, L, team1(c, m, x));
          F.w(0xc, F.d(0xc) + 1);
        }
        r.edi = ++i;
        if ((F.d(0xc) | 0) >= 0x34) break;
      }
      r.ebp = ebp; r.edi = edi;
      c.esp = S;
      if (F.d(0x18) !== 0 && F.sw(0x1c) >= 2) c.A(QSORT, null, F.d(0x18), F.sw(0x1c), 4, 0x0074ef10);
      for (let i = F.sw(0x1c) - 1, n = 0; i >= 0; i--, n++) {
        r.esi = u32(F.sb(0xb));
        if (n >= F.sb(0xb)) { n = 0; F.b(0xa, F.ub(0xa) + 1); }
        F.b(0x24 + i, F.ub(0xa));
      }
      stage(c, F, t, 0xc, 0x60, 0, 0x34, 0x0081dbe0, [0, L, F.at(0x24)], 0x008a2a39);
      drop(c, m, F, 0x14, CLUBS);
      return 0;
    } finally { done(); }
  });
  // 008a4430 (thiscall on a competition): the first teams of the nations of
  // another part of the world that are its own (008a11e0), and the draw
  def(0x008a4430, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), F = frame(m, S), done = seh(R, E, 0x00a854f3), L = F.at(0x14);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t, edi: 0 }), c = caller(R, S, r);
      list(F, 0x14);
      F.w(0x2c, 0);
      for (let i = 0; i < many(m, DB_NATIONS); r.edi = ++i) {
        const x = r.esi = pick(c, m, DB_NATIONS, i, 0x008a448e), land = m.u32(u32(x + 0x88));
        if (land === 0 || c.X(land, 8) !== 2) continue;
        if (m.u16(u32(t + 0x7c)) > 0x7d3) { h('44c6'); if (c.X(x, 8) === 0x8d) continue; }   // untested
        if (c.a(0x008a11e0, t, team1(c, m, x)) === 0) continue;
        c.A(0x0052ffe0, L, team1(c, m, x));
      }
      stage(c, F, t, 0x10, 0x2c, 0, 0x34, 0x0081dbe0, [0, L, 0], 0x008a454b);
      drop(c, m, F, 0x14);
      return 0;
    } finally { done(); }
  });
  // 008a1b70 (thiscall on a competition; a team; ret 4): whether it is one of
  // the competition's own (+0xec) that is still in it (its byte +4 not 2)
  def(0x008a1b70, 1, 'u8', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(t + 0xec), r = regs(R, { ebp: t, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    if (m.i16(u32(t + 0xf4)) <= 0) return 0;
    r.ebx = team; r.esi = L;
    for (let i = 0; i < m.i16(u32(t + 0xf4)); r.edi = ++i) {
      if (m.u8(u32(c.X(L, 0x24, i) + 4)) !== 2 && m.u32(c.X(L, 0x24, i)) === team) return 1;
    }
    return 0;
  });
  // 008a1ea0 (thiscall on a competition): the first teams of the nations of
  // its part of the world (+0x48) but for those still in the one it depends
  // on (+0xb0), which are counted (+0x11c); by the better country, at most
  // 49, and the draw
  def(0x008a1ea0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40), F = frame(m, S), done = seh(R, E, 0x00a854ab), L = F.at(0x24);
    t = u32(t);
    try {
      save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r);
      list(F, 0x24);
      F.w(0x3c, 0);
      F.w(0x18, 0x00ae2990); F.w(0x1c, 0); F.b(0x20, 0);
      m.w8(u32(t + 0x11c), 0);
      F.w(0x10, m.u32(u32(t + 0xb0)));
      r.edi = 0;
      F.b(0x3c, 1);
      for (let i = 0; i < many(m, DB_NATIONS); r.edi = ++i) {
        const x = r.esi = pick(c, m, DB_NATIONS, i, 0x008a1f14);
        if (m.u32(u32(x + 0x88)) !== m.u32(u32(t + 0x48))) continue;
        if (c.a(0x008a1b70, F.d(0x10), team1(c, m, x)) !== 0) {
          m.w8(u32(t + 0x11c), m.u8(u32(t + 0x11c)) + 1);
          continue;
        }
        F.w(0x14, c.X(x, 8));
        const team = r.esi = team1(c, m, x);
        if (F.uw(0x2c) === F.uw(0x30)) {
          F.s(0x30, F.uw(0x30) + 0x1e);
          F.w(0x28, c.A(REALLOC, HEAP, F.d(0x28), u32(F.sw(0x30) * 4)));
        }
        m.w32(u32(F.d(0x28) + 4 * F.sw(0x2c)), team);
        F.s(0x2c, F.uw(0x2c) + 1);
      }
      if (F.d(0x28) !== 0 && F.sw(0x2c) >= 2) c.A(QSORT, null, F.d(0x28), F.sw(0x2c), 4, 0x0074ef30);
      if (F.sw(0x2c) > 0x31) {
        h('201d');
        // the last ones taken out: from the 50th on, all but the one behind
        // the end, which the original reads too
        r.esi = u32(F.d(0x2c) - 0x32);
        const d = i16(r.esi), a = F.d(0x28);
        for (let k = 0x31; k < F.sw(0x2c) - d; k++) m.w32(u32(a + 4 * k), m.u32(u32(a + 4 * (d + k) + 4)));
        if (F.sw(0x2c) - d > 0x31) r.edi = u32(F.sw(0x2c) - d);
        F.s(0x2c, F.uw(0x2c) - 1 - r.esi);
      }
      stage(c, F, t, 0x10, 0x3c, 1, 0x34, 0x0081dbe0, [0, L, 0], 0x008a208d);
      drop(c, m, F, 0x24);
    } finally { done(); }
  });
  def(0x008a5da0, 1, 'none', (R, t) => { caller(R, R.sp, regs(R, {})).A(0x008a1ea0, t); });
  // 00803800, 0088d190, 0088d1b0, 0089d160, 0088d050, 008a5df0, 008a5ed0
  // (thiscall on a competition; a flag nobody reads; ret 4): how many go on
  // (007b4c20), and the stage
  for (const [a, k, fn] of [[0x00803800, 1, 0x00802100], [0x0088d190, 1, 0x0088bd00], [0x0088d1b0, 2, 0x0088bf00], [0x0089d160, 1, 0x0089ce10]]) {
    def(a, 1, a === 0x0088d1b0 ? 'none' : 'u32', (R, t) => {
      t = u32(t);
      save(R, R.sp, 'esi');
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
      c.A(0x007b4c20, t, k);
      return c.A(fn, t);
    });
  }
  def(0x0088d050, 1, 'none', (R, t) => {
    const m = R.m, first = () => m.u16(u32(t + 0x7c)) === 0x7d3;
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    if (!first()) h('d05f');                                                  // untested
    c.A(0x007b4c20, t, first() ? 2 : 1);
    c.A(0x0088b0f0, t);
    c.A(0x007b4c20, t, first() ? 2 : 1);
  });
  def(0x008a5df0, 1, 'none', (R, t) => {
    const m = R.m, E = R.sp, K = u32(t + 0x11c);
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const up = m.u32(u32(t + 0xb0)), c = caller(R, u32(E - 8), regs(R, { esi: t, edi: up }));
    if (up !== 0 && c.x(up, 0x1c, 1) !== 0) m.w8(K, c.A(0x0089dd60, up));
    else { h('5e1a'); m.w8(K, 0); }                                           // untested
    if (m.u8(K) !== 1) h('5e30');                                             // untested
    c.A(0x007b4c20, t, m.u8(K) === 1 ? 2 : 3);
    c.A(0x008a2880, t);
    if (m.u8(K) === 2) no(0x008a5e47);
  });
  def(0x008a5ed0, 1, 'u32', (R, t) => {
    if (R.m.u16(u32(t + 0x7c)) !== 0x7d3) no(0x008a5ed8);
    return at(R, u32(R.sp - 4), 0x008a4430, u32(t));
  });

  // 0088bf00 (thiscall on a competition, 2003): a new season's clubs. Those of
  // three competitions by level (007b90b0); last season's first two of a
  // fourth stand before the third's; eight and six and two of the first two go
  // into the lists +0x11c and +0x12c, the others and as many of the third's as
  // make 32 are drawn
  def(0x0088bf00, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0xa8), F = frame(m, S);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a848f9);
    try {
      save(R, u32(A - 0x98), 'ebx');
      m.w32(u32(A - 0xa0), u32(E - 4));
      save(R, u32(A - 0xa0), 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: u32(E - 4), edi: t });
      const c = caller(R, S, r), n = o => F.sw(o + 8), one = u32(t + 0x11c), two = u32(t + 0x12c);
      F.w(0x84, t);
      list(F, 0x1c); F.w(0xa4, 0);
      for (const o of [0x2c, 0x4c, 0x88, 0x3c, 0x74]) list(F, o);
      F.b(0xa4, 5);
      F.w(0x60, 0); F.w(0x5c, 0);
      c.X(one, 0x18, 1, 1);
      c.X(two, 0x18, 1, 1);
      [[0x20, 0x1c], [0x21, 0x2c], [0x23815, 0x4c]].forEach(([id, o], i) => {
        c.esp = u32(S - 0x14 * i);
        c.A(0x007b90b0, null, id, F.at(o), NONE, NONE, 1);
      });
      c.esp = S;
      const cup = r.esi = c.A(COMP, m.u32(DB_COMPS), 0x0013dba5);
      // a later year takes them out only when the third competition is played
      const skip = m.u16(u32(t + 0x7c)) !== 0x7d3 && c.x(cup, 0x1c, 1) === 0;
      if (skip) h('c046');
      if (!skip) {
      const last = m.u32(u32(cup + 0x10));
      F.w(0x60, m.u32(u32(last + 0x18)));
      F.w(0x5c, m.u32(u32(last + 0x1c)));
      r.ebp = 0x00af2fa4;
      // the two taken out of each list (006179c0: is it the one at +4)
      for (const key of [0x60, 0x5c]) {
        for (const o of [0x1c, 0x2c, 0x4c]) {
          F.w(0x14, 0x00af2fa4);
          F.w(0x18, F.at(key));
          r.ebx = 0;
          if (F.d(o + 4) === 0) continue;
          const end = r.edi = n(o) - 1;
          for (let i = r.esi = 0; i <= end; r.esi = ++i) {
            if (c.x(F.at(0x14), 0, u32(F.d(o + 4) + 4 * i)) === 0) continue;
            if (key !== 0x5c || o !== 0x4c) h('c0ad');                        // untested
            const buf = F.d(o + 4);
            for (let k = i; k < n(o) - 1; k++) m.w32(u32(buf + 4 * k), m.u32(u32(buf + 4 * k + 4)));
            F.s(o + 8, n(o) - 1);
            break;
          }
        }
      }
      for (const key of [0x60, 0x5c]) if (F.d(key) !== 0) c.A(0x004fd3a0, F.at(0x4c), F.d(key), 0);
      }
      r.ebx = t;
      // the first k of a list into another; the rest move up (one more is read
      // than there is)
      const move = (o, to, k) => {
        r.edi = to;
        for (let i = r.esi = 0; i < k; r.esi = ++i) {
          r.ebp = m.u32(to);
          c.X(to, 4, c.X(F.at(o), 0x24, i));
        }
        const buf = F.d(o + 4);
        for (let i = 0; i < n(o) - k + 1; i++) m.w32(u32(buf + 4 * i), m.u32(u32(buf + 4 * (i + k))));
        F.s(o + 8, n(o) - k);
      };
      move(0x1c, one, 8);
      move(0x1c, two, 6);
      move(0x2c, two, 2);
      // a whole list behind another
      const all = (from_, cnt, to) => {
        for (let i = r.esi = 0; i < cnt(); r.esi = ++i) c.X(to, 4, m.u32(c.X(from_, 0x1c, i)));
      };
      for (const o of [0x1c, 0x2c]) all(F.at(o), () => n(o), F.at(0x3c));
      r.ebx = 0;
      if (n(0x3c) < 0x20) {
        r.ebp = m.u32(0x00ab51d8);
        do {
          if (i16(r.ebx) >= n(0x4c)) no(0x0088c634);
          const x = c.X(F.at(0x4c), 0x24, r.ebx);
          F.w(0x14, x);
          const cap = F.uw(0x48);
          if (F.uw(0x44) === cap) {
            const k = u16(cap + 0x1e), size = u32(4 * i16(k)), buf = r.edi = F.d(0x40);
            r.esi = size;
            F.s(0x48, k);
            const p = c.under([buf, size], () => u32(R.realloc(buf, size)));
            if (p === 0) no(0x0088c505);
            F.w(0x40, p);
          }
          m.w32(u32(F.d(0x40) + 4 * n(0x3c)), x);
          r.ebx = u32(r.ebx + 1);
          F.s(0x44, n(0x3c) + 1);
        } while (n(0x3c) < 0x20);
      }
      r.ebx = 0;
      list(F, 0x64);
      r.ebp = t;
      F.b(0xa4, 6);
      for (const L of [two, one]) { r.edi = L; all(L, () => m.i16(u32(L + 8)), F.at(0x64)); }
      all(F.at(0x3c), () => n(0x3c), F.at(0x64));
      c.A(0x007b98b0, t, F.at(0x64), NONE, NONE, NONE);
      stage(c, F, t, 0x14, 0xa4, 6, 0x34, 0x0081dbe0, [0, F.at(0x3c), 0], 0x0088c69d);
      r.edi = LIST; r.ebp = LIST0;
      for (const o of [0x64, 0x74, 0x3c, 0x4c, 0x2c, 0x1c]) drop(c, m, F, o);
    } finally { done(); }
  });

  // ---- the rules of its rounds ------------------------------------------------------------------------------

  // 008049f0, 0089d1b0, 0088ea50 (thiscall on a competition; which part of it,
  // a word: 2 when it was -1; ret 8): the rule of a competition of one final
  // (0x48 bytes), with its day and the day of the draw; for the parts after
  // the first none. ends(g): the calls between 00818220 and 00804210
  function final(R, E, t, part, ref, handler, r, S, fill) {
    const m = R.m, D = u32(E - 0x9c), done = seh(R, E, handler), c = caller(R, S, r);
    try {
      const o = c.A(NEW, null, 0x48);
      m.w32(u32(E - 0xa0), o);
      m.w32(u32(E - 4), 0);
      if (o === 0) no(0x00804a5b);
      const s = r.esi = c.A(0x00817520, o);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 2);
      c.A(0x00818220, D, 0x7d0, t, s);
      m.w32(u32(E - 4), 1);
      const b = (o_, v) => m.w8(u32(D + o_), v), w = (o_, v) => m.w16(u32(D + o_), v), g = (a, ...x) => c.A(a, D, ...x);
      b(0x3e, 0); b(0x33, 0); b(0x34, 1); b(0x4d, 0xff); b(0x4e, 0xfe);
      fill(g, b, w);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE);
      g(0x00804210);
      return s;
    } finally { done(); }
  }
  const teams = (b, w) => { w(0x26, 2); w(0x28, 1); w(0x2a, 2); b(0x32, 0x10); };
  for (const [a, handler, fill] of [
    [0x008049f0, 0x00a7dac9, (g, b, w) => {
      w(0x20, 0); b(0x25, 7); w(0x22, 2);
      g(0x0080f560, 0, 0, 0);
      g(0x00815700, NONE);
      g(0x00811a50, 0x4b0, 0x12, 6, 0x7d0, 6);
      g(0x00811c60, 0x7d0, 1, 8, 0x7d0, 6, 0);
      teams(b, w);
      g(0x008183b0);
    }],
    [0x0089d1b0, 0x00a85439, (g, b, w) => {
      w(0x20, 0); b(0x25, 5); w(0x22, 2);
      g(0x00815700, NONE);
      g(0x00811a50, 0x4b0, 0x15, 0xa, 0x7d0, 6);
      g(0x00811c60, 0x7d0, 5, 0xb, 0x7d0, 6, 0);
      teams(b, w);
      g(0x0080f560, 0, 0, 0x11a640);
      g(0x008183b0);
    }]]) {
    def(a, 2, 'u32', (R, t, part, ref) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      save(R, u32(E - 0xa0), 'ebx', 'ebp');
      if (u8(part) !== 0) { h('4a19'); seh(R, E, handler)(); return 0; }      // untested
      save(R, u32(E - 0xa8), 'esi', 'edi');
      if (m.i16(u32(ref)) === -1) { h('4a34'); m.w16(u32(ref), 2); }          // untested
      const r = regs(R, { ebx: 0, ebp: t, edi: 2 });
      return final(R, E, t, part, ref, handler, r, u32(E - 0xb0), (g, b, w) => { r.ebp = 1; fill(g, b, w); });
    });
  }
  def(0x0088ea50, 2, 'u32', (R, t, part, ref) => {
    const m = R.m, E = R.sp, handler = 0x00a84a49;
    t = u32(t);
    save(R, u32(E - 0xa0), 'ebx');
    if (u8(part) !== 0) { h('ea76'); seh(R, E, handler)(); return 0; }        // untested
    if (m.i16(u32(ref)) === -1) { h('ea9d'); m.w16(u32(ref), 2); }            // untested
    save(R, u32(E - 0xa4), 'esi');
    const r = regs(R, { ebx: t });
    return final(R, E, t, part, ref, handler, r, u32(E - 0xa8), (g, b, w) => {
      r.ebx = 1;
      w(0x20, 0x24); w(0x22, 0x403); b(0x25, 3);
      g(0x0080f560, 0, 0, 0);
      g(0x00815700, 0x14);
      g(0x00811a50, 0x4b0, 0xd, 6, 0x7d0, 5);
      g(0x00811c60, 0x7d0, 6, 7, 0x7d0, 1, 0);
      teams(b, w);
      g(0x0080f560, 0x1e8480, 0xf4240, 0);
      g(0x008183b0);
    });
  });
  // 00811c60 (thiscall on a rule being made; an hour as h * 100 + minutes, a
  // day, a month, a year, a day of the week, a flag; ret 0x18): the day of the
  // match (+0x10) as many days on as it is from the season's first, and its
  // quarter of the hour from 06:00 (+0x18)
  def(0x00811c60, 6, 'u32', (R, t, time, day, month, year, wday, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), F = frame(m, S), D = F.at(0xc), done = seh(R, E, 0x00a7e158);
    t = u32(t);
    try {
      save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: t, esi: u32(time), ebp: u32(wday) }), c = caller(R, u32(S - 4), r);
      F.s(0x12, 0x76c); F.s(0x10, 0); F.w(0xc, NOTIME); F.b(0x14, 0);
      F.w(0x2c, 0);
      if (u8(flag) !== 0) no(0x00811ca5);
      save(R, S, 'ebp');
      c.A(0x00995770, D, time, day, month, year, wday);
      const X = u32(E + 0x18);
      m.w32(X, c.A(0x00975ee0, D, u32(t + 0x7c)));
      m.w16(X, m.u16(X) + m.u16(u32(t + 0x8c)));
      c.A(0x009957d0, u32(t + 0x10), c.A(0x009761a0, u32(t + 0x84), m.u32(X)));
      const k = i16(time);
      if (k < 1) no(0x00811d9d);
      let q = 0;
      if (k >= 0x258) q = u32(i8((div(k, 100) - 6) << 2) + div(k % 100, 15) + 1);
      else h('1dbd');                                                         // untested
      m.w8(u32(t + 0x18), q);
      return q;
    } finally { done(); }
  });
  // a stage's rule (0x84 bytes) made and begun: 0088ebf0, 008a62f0, 008a6f30.
  // L: the frame's places (ptr: the new object, Y: what makes its days, st: the
  // exception state) and its next two states
  function rule(c, F, m, comp, L, stop) {
    const r = c.r, p = c.A(NEW, null, 0x84);
    F.w(L.ptr, p);
    F.w(L.st, L.k);
    if (p === 0) no(stop);
    const s = r.esi = c.A(0x007ed870, p);
    F.w(L.st, NONE);
    c.A(0x007ecb70, F.at(L.Y), 0x7d0, comp, s);
    return s;
  }
  const points = (c, s) => { const on = c.r.edi = u32(s + 0x1c); for (const v of [3, 0, 1]) c.X(on, 4, v); };
  // the marks of four sides or more, a byte each, at S + o
  const row = (F, o, ...v) => v.forEach((x, i) => F.b(o + i, x));
  // the rule given to the set, the days' maker let go, the next stage
  function put(c, F, m, L, s, no_, setAt) {
    const at0 = F.d(no_), set = c.r.esi = F.d(setAt);
    c.A(0x00818f50, set, at0, s);
    F.w(L.st, NONE);
    F.w(L.Y + 0x20, NODATE); F.w(L.Y + 0x18, NODATE);
    c.A(0x007ec810, F.at(L.Y + 8));
    F.b(no_, F.ub(no_) + 1);
  }
  // 008152d0's key of three words (007e4c60) made at S + o and let go again
  function next(c, F, m, L, o, s, id, place, k) {
    F.w(o, 0x00c267d8); F.w(o + 4, id); F.w(o + 8, NONE);
    F.b(L.st, k + 1);
    c.A(0x007e4c60, s, place, F.at(o));
    F.b(L.st, k);
    F.w(o, 0x00ab534c);
  }
  const DAY_ON = 0x007e8d10;
  // 0088ebf0 (thiscall on a competition; which part of it, a word nobody reads
  // here; ret 8): the rules of its eight groups of four; the second part
  // (0088ee4d, W2C-S2): the four rounds after them, sixteen sides, each with
  // its day, its draw and its money
  const after = (R, c, F, t, ref) => {
    const m = R.m, r = c.r, D = F.at(0x28), g = (a, ...x) => c.A(a, D, ...x);
    const b = (o, v) => m.w8(u32(D + o), v), w = (o, v) => m.w16(u32(D + o), v);
    if (m.i16(u32(ref)) === -1) { h('ee5a'); m.w16(u32(ref), 0x18); }
    const p = c.A(NEW, null, 0x48);
    F.w(0x24, p);
    r.edi = 4;
    F.w(0xf8, 4);
    const s = r.esi = p !== 0 ? c.A(0x00817520, p) : 0;
    F.w(0xf8, NONE);
    m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0x18);
    c.A(0x00818220, D, 0x7d0, t, s);
    F.w(0xf8, 5);
    const money = v => { g(0x0080f560, v, 0, 0); g(0x008183b0); };
    const day = id => { g(0x00815700, id); g(0x00811a50, 0x4b0, 7, 7, 0x7d0, 2); g(0x00811ef0, id); };
    b(0x3e, 0); w(0x20, 0); w(0x22, 0); b(0x25, 3); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2); b(0x4d, 0xff); b(0x4e, 0xfe);
    g(0x0080f560, 0, 0, 0);
    w(0x20, 4);
    day(6);
    r.edi = 8;
    w(0x26, 0x10); w(0x28, 8); w(0x2a, 0x10);
    money(0x2710);
    w(0x20, 4);
    day(7);
    w(0x26, 0x10); w(0x28, 8); w(0x2a, 8);
    for (let k = 0; k < 8; k++) g(0x00812140, k, NONE, k);
    money(0x4e20);
    w(0x20, 0);
    day(0x11);
    r.edi = 4;
    w(0x26, 8); w(0x28, 4); b(0x25, 5); w(0x2a, 0);
    money(0x186a0);
    day(0x12);
    r.edi = 2;
    w(0x26, 4); w(0x28, 2); w(0x2a, 0);
    money(0x3d090);
    g(0x00815700, 0x14);
    g(0x00811b40, 0x4b0, 0x12, 1);
    g(0x00811e10, 0x14, 3, NONE, NONE);
    const year = m.u16(u32(t + 0x7c)), short = c.a(0x007a8600, c.under([0, year], () => c.X(t, 0x100, 0)), 0, year);
    w(0x38, 0x5dc);
    w(0x36, short !== 0 ? 0x1f : 0x2d);
    w(0x26, 2); w(0x28, 1); b(0x32, 2); w(0x2a, 0);
    money(0xf4240);
    c.A(0x00811670, s, 0, 0);
    F.w(0xf8, NONE);
    m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE);
    g(0x00804210);
    return s;
  };
  def(0x0088ebf0, 2, 'u32', (R, t, part, ref) => {
    const m = R.m, E = R.sp, S = u32(E - 0xfc), F = frame(m, S), done = seh(R, E, 0x00a84aa5);
    t = u32(t);
    try {
      save(R, u32(E - 0xec), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), L = { ptr: 0x24, st: 0xf8, Y: 0xc4, k: 1 };
      row(F, 0x1c, 0, 6, 7, 8); row(F, 0x20, 0, 6, 7, 8); row(F, 0x14, 5, 6, 7, 8);
      if (u8(part) !== 0) return u8(part) === 1 ? after(R, c, F, t, ref) : 0;
      const p = c.A(NEW, null, 0x24);
      F.w(0x10, p);
      F.w(0xf8, 0);
      if (p === 0) no(0x0088ec84);
      const set = r.esi = c.A(0x0081eac0, p);
      F.w(0x18, set);
      F.w(0xf8, NONE);
      m.w8(u32(set + 8), 8); m.w8(u32(set + 9), 0);
      c.A(0x007f1660, set, 0x49);
      m.w8(u32(set + 0xa), 0xa);
      F.b(0x10, 0);
      while (F.sb(0x10) < m.i8(u32(set + 8))) {
        const s = rule(c, F, m, t, L, 0x0088ece1), b = (o, v) => m.w8(u32(s + o), v);
        F.w(0xf8, 2);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 1); b(0xb, 4);
        points(c, s);
        m.w16(u32(s + 0xc), 4);
        for (const [o, v] of [[0x11, 1], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 5], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
        c.A(0x007e1e20, s, F.at(0x1c), F.at(0x20), F.at(0x14));
        r.edi = NONE;
        next(c, F, m, L, 0xb8, s, 6, 5, 2);
        for (const k of [0, 1, 2]) c.A(DAY_ON, F.at(0xc4), 0x49, k, NONE);
        put(c, F, m, L, s, 0x10, 0x18);
      }
      return set;
    } finally { done(); }
  });
  // 008a62f0 (the same of another): seven groups of four, home and away, on
  // the days the plan has for them (007ecc60)
  def(0x008a62f0, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa0), F = frame(m, S), done = seh(R, E, 0x00a8576e);
    t = u32(t);
    try {
      save(R, u32(E - 0x90), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r), L = { ptr: 0x1c, st: 0x9c, Y: 0x68, k: 8 };
      F.w(0x2c, t);
      if (m.u16(u32(t + 0x7c)) !== 0x7d3) no(0x008a6325);
      for (const o of [0x14, 0x24, 0x28]) row(F, o, 0, 1, 2, 3);
      const p = c.A(NEW, null, 0x24);
      F.w(0x10, p);
      F.w(0x9c, 7);
      if (p === 0) no(0x008a67d7);
      const set = c.A(0x0081eac0, p);
      F.w(0x10, set);
      r.ebp = NONE;
      F.w(0x9c, NONE);
      m.w8(u32(set + 8), 7); m.w8(u32(set + 9), 0); m.w32(u32(set + 4), 0); m.w8(u32(set + 0xa), 9);
      F.b(0x18, 0);
      do {
        r.edi = t;
        const s = rule(c, F, m, t, L, 0x008a682b), b = (o, v) => m.w8(u32(s + o), v);
        F.w(0x9c, 9);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 2); b(0xb, 4);
        points(c, s);
        m.w16(u32(s + 0xc), 4);
        for (const [o, v] of [[0x11, 2], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
        c.A(0x007e1e20, s, F.at(0x14), F.at(0x24), F.at(0x28));
        c.A(0x007e4e50, s, 5, 0x1900e);
        for (let k = 0; k < 6; k++) {
          c.esp = u32(S - 0x14 * (k & 3));
          c.A(0x007ecc60, null, F.at(0x68), 0x49, 2 * k, 2 * k + 1, NONE);
        }
        c.esp = S;
        put(c, F, m, L, s, 0x18, 0x10);
      } while (F.sb(0x18) < m.i8(u32(set + 8)));
      return set;
    } finally { done(); }
  });
  // 008a60c0 (the same of another): thirteen groups, ten of four and three of
  // three, six days each; as many of the seconds go on as make three with
  // those still in the one before (+0x11c)
  def(0x008a60c0, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x60), F = frame(m, S), done = seh(R, E, 0x00a856ee);
    t = u32(t);
    try {
      save(R, u32(E - 0x50), 'ebx');
      const r = regs(R, { ebx: 0 }), c = caller(R, u32(S + 0xc), r), L = { ptr: 0x24, st: 0x5c, Y: 0x28, k: 1 };
      F.w(0x20, t);
      if (u8(part) !== 0) return 0;
      for (const o of [0x14, 0x10, 0x64]) row(F, o, 0, 1, 2, 3);
      const p = c.A(NEW, null, 0x24);
      F.w(0x1c, p);
      F.w(0x5c, 0);
      if (p === 0) no(0x008a6147);
      const set = c.A(0x0081eac0, p);
      F.w(0x1c, set);
      save(R, u32(E - 0x54), 'ebp', 'esi', 'edi');
      c.esp = S;
      F.w(0x5c, NONE);
      m.w8(u32(set + 8), 0xd); m.w8(u32(set + 9), 0); m.w32(u32(set + 4), 0); m.w8(u32(set + 0xa), 0xa);
      F.b(0x18, 0);
      do {
        const s = rule(c, F, m, t, L, 0x008a6198), b = (o, v) => m.w8(u32(s + o), v);
        F.w(0x5c, 2);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 2); b(0xb, F.sb(0x18) < 0xa ? 4 : 3);
        points(c, s);
        m.w16(u32(s + 0xc), 4);
        for (const [o, v] of [[0x11, 1], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
        c.A(0x007e1e20, s, F.at(0x14), F.at(0x10), F.at(0x64));
        c.A(0x007e4e50, s, 5, 0x0013db8e);
        for (let k = 0; k < 6; k++) {
          r.edi = k; r.ebp = 6 - k;
          c.A(DAY_ON, F.at(0x28), 0x49, k, NONE);
        }
        r.edi = 6; r.ebp = 0;
        put(c, F, m, L, s, 0x18, 0x1c);
      } while (F.sb(0x18) < m.i8(u32(set + 8)));
      const were = m.u8(u32(t + 0x11c));
      r.ebx = were;
      c.A(0x0081afd0, set, u8(3 - were), NONE, 0, 4, 1);
      return set;
    } finally { done(); }
  });
  // 008a6f30 (the same of another): the groups of 008a2880's nations, nine or
  // ten of five or six sides, ten days each; then (008a721e, W2C-S2) what the
  // seconds of the groups play for: a table of them (when there are nine),
  // and two matches of each pair
  const nines = (m, t) => (m.u8(u32(t + 0x11c)) === 1 ? 0xa : m.u8(u32(t + 0x11c)) === 2 ? 9 : 0xa);
  const seconds = (m, t) => (m.u8(u32(t + 0x11c)) === 1 ? 0xa : m.u8(u32(t + 0x11c)) === 2 ? 8 : 0xa);
  const table = (R, c, F, t) => {                                            // untested
    const m = R.m, r = c.r;
    const p = c.A(NEW, null, 0x84);
    F.w(0x10, p);
    F.w(0x104, 4);
    const s = r.esi = p !== 0 ? c.A(0x007ed870, p) : 0, b = (o, v) => m.w8(u32(s + o), v);
    F.w(0x104, NONE);
    c.A(0x007f1660, s, 0x3f);
    m.w16(u32(s + 8), 0); b(0xa, 2); b(0xe, 6); b(0xb, nines(m, t));
    const l = r.edi = u32(s + 0x1c);
    c.X(l, 4, 0); c.X(l, 4, 1);
    for (const [o, v] of [[0x11, 1], [0x12, seconds(m, t)], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1], [0x28, 0], [0x47, 2]]) b(o, v);
    m.w16(u32(s + 0xc), 0x204);
    c.A(0x007e4e50, s, 5, 0x0013db8c);
    for (const k of [2, 5]) c.A(0x007e4d10, s, k, c.under([0, 0, k], () => c.X(t, 8)), 0, 0, k);
    return s;
  };
  const pairs = (R, c, F, t) => {
    const m = R.m, r = c.r, D = F.at(0x40), g = (a, ...x) => c.A(a, D, ...x);
    const b = (o, v) => m.w8(u32(D + o), v), w = (o, v) => m.w16(u32(D + o), v);
    h('735c');
    const p = c.A(NEW, null, 0x48);
    F.w(0x10, p);
    F.w(0x104, 5);
    const s = r.esi = p !== 0 ? c.A(0x00817520, p) : 0;
    m.w32(u32(s + 4), 0);
    r.edi = NONE;
    F.w(0x104, NONE);
    m.w16(u32(s + 8), seconds(m, t));
    g(0x00818220, 0x7d0, t, s);
    F.w(0x104, 6);
    b(0x3e, 0); w(0x20, 0); w(0x22, 0); b(0x25, 9); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2); b(0x4d, 0xff); b(0x4e, 0xfe);
    g(0x0080f560, 0, 0, 0);
    b(0x64, 1);
    g(0x00815700, 0x15);
    g(0x00811a50, 0x4b0, 1, 5, 0x7d1, 6);
    g(0x00811ef0, 0x15);
    const n = m.i16(u32(s + 8));
    w(0x26, n); w(0x28, div(n, 2)); w(0x2a, n);
    g(0x0080f5b0, 0, 2, NONE, NONE);
    g(0x0080f5b0, 1, 3, NONE, NONE);
    g(0x008183b0);
    const from = (k, group) => c.A(0x00816350, s, 0x15, k, c.under([0, group, 5 + k], () => c.X(t, 8)), 0, group, 5 + k);
    from(0, 0); from(1, 0);
    if (m.u8(u32(t + 0x11c)) === 2) { h('74cc'); from(0, 1); from(1, 1); }  // untested
    c.A(0x00815430, s, 0x15, 0, 0x0013db8c, 1);
    F.w(0x104, NONE);
    m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE);
    g(0x00804210);
    return s;
  };
  def(0x008a6f30, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x108), F = frame(m, S), done = seh(R, E, 0x00a85836);
    t = u32(t);
    try {
      save(R, u32(E - 0xf8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), L = { ptr: 0x10, st: 0x104, Y: 0xd0, k: 1 };
      if (u8(part) !== 0) {
        const k = m.u8(u32(t + 0x11c)), w = u8(part);
        if (w === 1 && k === 2) { h('7234'); return table(R, c, F, t); }
        return (w === 1 && k === 1) || (w === 2 && k === 2) ? pairs(R, c, F, t) : 0;
      }
      row(F, 0x2c, 0, 1, 3, 4, 5, 6); row(F, 0x1c, 0, 1, 3, 4, 5, 6); row(F, 0x24, 0, 2, 3, 4, 5, 6);
      const p = c.A(NEW, null, 0x24);
      F.w(0x10, p);
      F.w(0x104, 0);
      if (p === 0) no(0x008a6fde);
      const set = r.esi = c.A(0x0081eac0, p), known = () => m.u8(u32(t + 0x11c)), late = () => (m.u16(u32(t + 0x7c)) !== 0x7d2 ? 1 : 0);
      F.w(0x14, set);
      F.w(0x104, NONE);
      m.w8(u32(set + 8), nines(m, t)); m.w8(u32(set + 9), 1);
      c.A(0x007f1660, set, 0x49);
      r.edi = 0x7d2;
      m.w8(u32(set + 0xa), late() ? 3 : 9);
      F.b(0x18, 0);
      while (F.sb(0x18) < m.i8(u32(set + 8))) {
        r.edi = 0x7d2;
        const s = rule(c, F, m, t, L, 0x008a706b), b = (o, v) => m.w8(u32(s + o), v);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 2);
        F.w(0x104, 2);
        const big = known() === 1 ? late() : known() === 2 ? late() + 4 : 0;  // two and more: untested
        b(0xb, F.sb(0x18) < big ? 6 : 5);
        points(c, s);
        m.w16(u32(s + 0xc), 4);
        for (const [o, v] of [[0x11, 1], [0x12, known() === 1 ? 1 : 0], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
        c.A(0x007e1e20, s, F.at(0x2c), F.at(0x1c), F.at(0x24));
        c.A(0x007e4e50, s, 5, 0x0013db8c);
        next(c, F, m, L, 0x34, s, 0x15, 2, 2);
        F.w(0x10, 0xa);
        for (let k = r.edi = 0; k < 0xa; r.edi = ++k, F.w(0x10, 0xa - k)) c.A(DAY_ON, F.at(0xd0), 0x49, k, NONE);
        put(c, F, m, L, s, 0x18, 0x14);
      }
      if (known() === 2) { h('7206'); m.w8(u32(set + 0x18), 1); c.A(0x0081af70, set, 1, 1, 4); }   // untested
      return set;
    } finally { done(); }
  });

  // ---- the draw's pots --------------------------------------------------------------------------------------------

  // 00819ee0 (thiscall on a draw; its groups, a list of lists; ret 4): the
  // teams that have a group from the start (vf 0xf4 of its competition) put
  // there, when there is room; the others by lot
  def(0x00819ee0, 1, 'none', (R, t, groups) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S), G = 0x24;    // (G: the argument's slot)
    t = u32(t); groups = u32(groups);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: groups }), c = caller(R, S, r);
    const n = () => m.i16(u32(t + 0x24)), entry = i => u32(m.u32(u32(t + 0x20)) + 12 * i + 4), rules = () => m.u32(u32(t + 0x1c));
    F.w(0x10, 0);
    for (let i = 0; i < n(); F.w(0x10, ++i)) {
      r.ebp = u32(12 * i);
      const x = r.ebx = m.u32(entry(i)), g = c.x(c.X(t, 0x34), 0xf4, x);
      F.b(0x14, g); F.b(G, g);
      if (i8(g) >= m.i8(u32(rules() + 0x14))) { h('9f34'); F.b(0x14, 0); }    // untested
      if (i8(g) < 0 || i8(g) > m.i8(u32(rules() + 8))) continue;              // untested
      F.s(0x18, m.u16(u32(c.X(groups, 0x24, F.d(G)) + 8)));
      const s = c.X(u32(rules() + 0xc), 0x24, F.d(0x14));
      if (F.sw(0x18) + 1 > m.i8(u32(s + 0xb))) continue;                      // untested
      c.X(c.X(groups, 0x24, F.d(G)), 4, x);
      m.w32(entry(i), 0);
    }
    F.w(0x10, 0);
    for (let i = 0; i < n(); F.w(0x10, ++i)) {
      const off = u32(12 * i), x = m.u32(entry(i));
      F.w(0x1c, off);
      F.w(0x18, x);
      if (x !== 0) no(0x00819fe0);
    }
  });

  // 007db930 (thiscall on the days of the season; a competition, a date; ret
  // 8): the two put into its list +0xc, which is by date (007db300, 007db1e0)
  def(0x007db930, 2, 'none', (R, t, comp, date) => {
    const m = R.m, E = R.sp, L = u32(t + 0xc);
    date = u32(date);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: u32(t) }), c = caller(R, u32(E - 8), r);
    const p = c.A(NEW, null, 0xc);
    if (p === 0) no(0x007db971);
    m.w32(u32(p + 4), 0x00ab53bc);
    m.w32(p, comp);
    m.w16(u32(p + 0xa), m.u16(u32(date + 6)));
    m.w16(u32(p + 8), m.u16(u32(date + 4)));
    r.edi = p; r.esi = L;
    c.X(L, 8, p, c.A(0x007db300, L, p, 0x007db1e0));
  });
  // 00818fc0 (cdecl; two sides of a draw): by pot
  def(0x00818fc0, 2, 'u32', (R, _, a, b) => u32(R.m.i8(u32(a + 8)) - R.m.i8(u32(b + 8))));
  // 0081b9a0 (thiscall on a draw; its groups; ret 4): the sides, by pot
  // (qsort, 00818fc0), put one after the other: the first group from a place
  // by lot that holds fewer than the round's number and has room; the round
  // goes up once round the groups, up to 0x32
  def(0x0081b9a0, 1, 'none', (R, t, groups) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), ROUND = u32(E - 9), AT = u32(E - 8), I = u32(E - 4), FROM = u32(E + 4);
    t = u32(t); groups = u32(groups);
    save(R, u32(E - 0xc), 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, S, r);
    const n = () => m.i16(u32(t + 0x24)), rule = () => m.u32(u32(t + 0x1c)), group = () => c.X(groups, 0x24, m.u32(AT));
    c.A(QSORT, null, m.u32(u32(t + 0x20)), n(), 0xc, 0x00818fc0);
    r.ebx = lo(r.ebx, 1);
    m.w32(I, 0);
    m.w8(ROUND, 1);
    if (n() <= 0) { h('b9d3'); return; }                                    // untested
    save(R, S, 'ebp', 'esi');
    c.esp = u32(E - 0x1c);
    r.esi = groups;
    for (let i = 0; ;) {
      const from = u8(c.A(RAND, RNG, m.i8(u32(rule() + 8))));
      m.w8(FROM, from); m.w8(AT, from);
      for (;;) {
        r.ebp = m.u32(AT);
        const bl = i8(r.ebx);
        if (m.i16(u32(group() + 8)) < bl) {
          const have = m.u16(u32(group() + 8));
          r.ebx = lo16(r.ebx, have);
          if (i16(have) < m.i8(u32(c.X(u32(rule() + 0xc), 0x24, r.ebp) + 0xb))) break;
          h('ba39');                                                        // untested
          r.ebx = lo(r.ebx, m.u8(ROUND));
        }
        let next = u8(m.u8(AT) + 1);
        if (i8(next) >= m.i8(u32(rule() + 8))) next = 0;
        m.w8(AT, next);
        if (next === m.u8(FROM)) {
          const k = u8(r.ebx + 1);
          r.ebx = lo(r.ebx, k);
          m.w8(ROUND, k);
          if (i8(k) > 0x32) { h('ba6b'); return; }                          // untested
        }
      }
      const g = group();
      r.ebx = m.u32(I);
      r.ebp = u32(12 * i16(r.ebx));
      const at0 = u32(r.ebp + 4);
      c.X(g, 4, m.u32(u32(m.u32(u32(t + 0x20)) + at0)));
      r.ebx = u32(r.ebx + 1);
      m.w32(u32(m.u32(u32(t + 0x20)) + at0), 0);
      m.w32(I, r.ebx);
      if (i16(r.ebx) >= n()) return;
      r.ebx = lo(r.ebx, m.u8(ROUND));
    }
  });

  // ---- the national sides ----------------------------------------------------------------------------------------------

  // 0080b8b0 (thiscall, the object not read; a man's playing part, a nation;
  // ret 8): whether he is good enough for it: his ability (vf 0x14) over a
  // figure made of the nation's reputation, 1,000 less for one of 21 or under
  def(0x0080b8b0, 2, 'u8', (R, _, man, x) => {
    const m = R.m, E = R.sp, X = u32(E + 8);
    man = u32(man); x = u32(x);
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { edi: x }), c = caller(R, u32(E - 0xc), r), land = () => m.u32(u32(x + 0x88));
    if (m.u8(u32(x + 0xbf)) !== 0) { h('b8c2'); return lo(r.eax, 1); }        // untested
    if (land() !== 0 && c.X(land(), 8) === 5 && m.u8(u32(land() + 0x5c)) !== 0) { h('b8c2:5'); return lo(r.eax, 1); }
    save(R, u32(E - 0xc), 'esi');
    r.esi = man;
    c.esp = u32(E - 0x10);
    const born = m.u16(u32(c.X(vb(m, man, 4), 0x5c, u32(E - 8)) + 6)), rep = m.u16(u32(x + 0xbc));
    r.edi = lo16(r.edi, rep);
    const young = m.u16(YEAR) - 0x16 < born;
    const v = i16(c.X(man, 0x14));
    m.w32(X, v);
    m.w32(X, i16(rep));
    let need = i16(rep) * f64(m, 0x00bfdbd8) + f64(m, 0x00c174f0);
    if (young) need -= f64(m, 0x00adb5e8);
    return lo(r.eax, need < v ? 1 : 0);
  });
  // 0080c610 (thiscall, the object not read; a man, a list of nations; ret 8):
  // the list emptied; his nation (vf 0x60) in it when he is good for its first
  // team (00729440)
  def(0x0080c610, 2, 'none', (R, _, man, out) => {
    const m = R.m, E = R.sp;
    man = u32(man); out = u32(out);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: out }), c = caller(R, u32(E - 8), r);
    c.X(out, 0x18, 0, 0);
    r.esi = man;
    const o = () => vb(m, man, 4);
    if (c.X(o(), 0x60) === 0) return;                                         // untested
    if (c.a(0x00729440, man, team1(c, m, c.X(o(), 0x60))) === 0) return;
    const p = o();
    r.esi = m.u32(out);
    c.X(out, 4, c.X(p, 0x60));
  });
  // 0080d8a0 (thiscall on the manager of national sides): the eight lists of
  // each nation (+0x14c, 0x14 bytes each; +0x10 the least ability in it)
  // emptied; then each player for the nations he is good enough for, by where
  // he plays (0: vf 0x84; 1; 2; 3) and once more, for those up to 21, in the
  // second four: at most 5 or 15 a list, the best stay
  def(0x0080d8a0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), F = frame(m, S), done = seh(R, E, 0x00a7e008), L = F.at(0x34);
    const CMP = 0x0075dd90, VT = 0x00c2893c;
    t = u32(t);
    try {
      save(R, u32(E - 0x40), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      F.w(0x20, t);
      const lands = many(m, DB_NATIONS), men = many(m, DB_PEOPLE);
      F.w(0x24, lands); F.w(0x28, men);
      F.w(0x38, 0); F.b(0x3c, 0); F.w(0x34, VT); F.b(0x40, 0);
      F.w(0x4c, 0);
      row(F, 0x14, 5, 0xf, 0xf, 0xf);
      if (lands > 0) r.ebp = 0x2710;
      for (let i = 0; i < lands; r.ebx = ++i) {
        const x = pick(c, m, DB_NATIONS, i, 0x0080d92a);
        for (let k = 0, p = r.esi = u32(x + 0x14c); k < 4; k++, p = r.esi = u32(p + 0x14)) {
          r.edi = 4 - k;
          c.X(p, 0x18, 1, 1);
          m.w16(u32(p + 0x10), 0x2710);
          c.X(u32(p + 0x50), 0x18, 1, 1);
          m.w16(u32(p + 0x60), 0x2710);
        }
      }
      F.w(0x24, 0);
      for (let i = 0; i < men; F.w(0x24, ++i)) {
        r.ebp = i;
        const x = pick(c, m, DB_PEOPLE, i, 0x0080d9a8);
        if (x === 0) continue;
        r.esi = x;
        const who = r.edi = c.A(0x007220f0, x), part = r.ebx = c.A(0x00722050, x), on = () => vb(m, part, 4);
        F.w(0x18, part);
        if (part === 0) continue;
        // (00722520: cdecl, whether a club or nation there is of a kind)
        const fine = slot => c.a(0x00722520, null, c.X(on(), slot)) !== 0;
        if (!fine(0x9c)) continue;
        if (c.X(on(), 0x84) !== 0 && !fine(0x88)) continue;
        c.A(0x0080c610, t, part, L);
        F.b(0x12, 0);
        for (let half = 0; half < 2; F.b(0x12, ++half)) {
          if (half === 1 && (i8(c.X(vb(m, who, 4), 0x28, 0)) > 0x15 || c.x(vb(m, who, 4), 0x68) > 4)) continue;
          F.b(0x1c, 0);
          for (let j = 0; j < F.sb(0x3c); F.b(0x1c, ++j)) {
            const to = r.esi = c.X(L, 0x24, F.d(0x1c));
            if (to !== 0 && m.i32(u32(to + 0xcc)) < 0x96 && c.a(0x0080b8b0, t, part, to) === 0) continue;
            const good = slot => i8(c.X(part, slot)) >= 0xf;
            const pos = good(0x84) ? 0 : good(0x88) || good(0x8c) ? 1 : good(0x88) || good(0x94) ? 2 : 3;
            const k = 20 * (pos + 4 * half), l = u32(to + 0x14c + k), least = u32(to + 0x15c + k), n = r.ebp = u32(l + 8);
            const max = F.ub(0x14 + pos);
            F.b(0x13, max);
            const id = () => m.u32(u32(vb(m, who, 4) + 8));
            if (m.i8(n) < i8(max)) {
              r.ebx = u32(to + k); r.esi = l;
              c.X(l, 4, id());
              if (i16(c.X(who, 0x14)) < m.i16(least)) m.w16(least, c.X(who, 0x14));
              const buf = m.u32(u32(l + 4));
              if (m.u8(n) === max && buf !== 0 && m.i8(n) >= 2) c.A(QSORT, null, buf, m.i8(n), 4, CMP);
            } else {
              r.esi = u32(to + k);
              F.w(0x30, u32(to + k));
              if (i16(c.X(who, 0x14)) <= m.i16(least)) continue;
              r.esi = l;
              c.X(l, 0x10, u8(m.u8(n) - 1), 1, 1);
              const v = r.ebx = id();
              F.b(0x2c, c.A(0x005268c0, l, v, CMP));
              c.X(l, 8, v, F.d(0x2c));
              m.w16(least, c.X(c.A(0x0075dd20, l, u8(m.u8(n) - 1)), 0x14));
            }
            r.ebx = part;
          }
          r.ebp = i;
        }
      }
      r.esi = m.u32(0x00ab51dc);
      F.w(0x34, VT);
      if (F.d(0x38) !== 0) { c.A(FREE, null, F.d(0x38)); F.w(0x38, 0); }
      F.b(0x3c, 0); F.b(0x40, 0); F.w(0x34, 0x00af2a8c);
      return 0;
    } finally { done(); }
  });
  // 0080e260 (thiscall on the same): 0080d8a0; no days in the nations' teams
  // (+0xd0, +0xd8), what 0080dcf0 does for their first teams (kind 0 or 0xa);
  // the competition 0x1bf7a kept (+0x10); 008b9620 of what is at +0x24
  def(0x0080e260, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 8), r0 = R.regs;
    t = u32(t);
    save(R, u32(E - 8), 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x14), r), ebx = r.ebx;
    m.w32(u32(E - 4), t);
    c.A(0x0080d8a0, t);
    r.ebp = 0; r.edi = 0;
    if (many(m, DB_NATIONS) > 0) {
      save(R, u32(E - 0x14), 'ebx');
      c.esp = u32(E - 0x18);
      for (let i = 0; i < many(m, DB_NATIONS); r.edi = ++i) {
        const x = r.esi = pick(c, m, DB_NATIONS, i, 0x0080e29e), n = () => m.i8(u32(x + 0x60));
        if (m.u32(u32(x + 0x88)) === 0) continue;
        r.ebx = lo(r.ebx, 0);
        m.w8(I, 0);
        for (let k = 0; k < n(); r.ebx = lo(r.ebx, ++k), m.w8(I, k)) {
          const e = c.X(u32(x + 0x58), 0x24, m.u32(I));
          for (const o of [0xd4, 0xdc]) { m.w16(u32(e + o + 2), 0x76c); m.w16(u32(e + o), 0); }
          const of = m.u32(u32(e + 0x20));
          m.w8(u32(e + 0xe0), 0); m.w8(u32(e + 0xe1), 0);
          if (of === 0 || of === 0xa) c.A(0x0080dcf0, t, e, 0, 0, 0);
        }
      }
      c.esp = u32(E - 0x14);
      r.ebx = ebx; r.esi = t;
    }
    const v = c.A(COMP, m.u32(DB_COMPS), 0x1bf7a);
    m.w32(u32(t + 0x10), v);
    return withRegs(R, Object.assign({}, r0, { eax: v }), () => at(R, E, 0x008b9620, u32(t + 0x24)));
  });

  const api = { PORTS: P, SPEC, HIT, setExe };
  if (node) module.exports = api;
  else root.CMGameNewN10 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
