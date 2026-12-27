// W2C-N6: a new game's awards (005d5a50), its smaller managers, two
// competitions' rules (008a7ea0, 008b1430) and the end of the build
// (006a3e70, 0041acf0). Ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 20).
//
// Conventions as in game-new-n10.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Branches the recorded calls do not take are marked untested
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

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
  // the branches taken (labels; read by src/test/game-new-n6.test.js)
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
  const YEAR = 0x00d54f9e, DAY = 0x00d54f9c, NODATE = 0x00ab53bc;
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
  const DB_PEOPLE = 0x00d54efc, DB_CLUBS = 0x00d54edc, DB_COMPS = 0x00d54ed4;

  const MALLOC = 0x00a401f0, DB = 0x00d54ec8;
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }

  // ---- figures read from the code ----------------------------------------------------------------
  // 00677410 is written out as stores of constants, and 00755870 compares
  // clubs' numbers: both are read from the user's exe at run time and not
  // kept here. setExe(bytes) gives the exe in a web page.
  const FLAGS = [0x00677410, 0x00677ff4], KEPT = [0x00755870, 0x007558bf];
  let own = null;
  function setExe(exe) {
    const secs = GM.peSections(exe), t = secs.find(s => s.va <= FLAGS[0] && KEPT[1] <= s.va + s.vsize), b = t.bytes;
    const at8 = v => b[v - t.va], at16 = v => at8(v) | at8(v + 1) << 8, at32 = v => u32(at16(v) | at16(v + 2) << 16);
    const odd = v => new Error('unexpected instruction at ' + hx(v));
    // the stores from `v` to the function's end, ebx being `bx`: [offset in
    // the entry's block, width, value]; and what eax is there: the entry
    // ('rec') or its block ('block')
    const stores = (v, bx) => {
      const g = [REC, null, null, bx, null, null, null, null], out = [];
      const byte = k => (k < 4 && typeof g[k] === 'number' ? g[k] & 0xff : null);
      for (let n = 0; n < 1000; n++) {
        if (v < FLAGS[0] || v >= FLAGS[1]) throw odd(v);
        const word = at8(v) === 0x66 ? 1 : 0, o = at8(v + word), p = v + word + 1;
        if (o >= 0xb8 && o <= 0xbf && !word) { g[o - 0xb8] = at32(p); v += 5; continue; }
        if (o >= 0xb0 && o <= 0xb3 && !word) { g[o - 0xb0] = typeof g[o - 0xb0] === 'number' ? lo(g[o - 0xb0], at8(p)) : at8(p); v += 2; continue; }
        if (o >= 0x58 && o <= 0x5f && !word) { v += 1; continue; }
        if (o === 0xe9 && !word) { v = u32(v + 5 + at32(p)); continue; }
        if (o === 0xeb && !word) { v = v + 2 + i8(at8(p)); continue; }
        if (o === 0xc2 && !word) return { out, eax: g[0] };
        const mr = at8(p), mod = mr >> 6, reg = mr >> 3 & 7, rm = mr & 7;
        if ((mod !== 1 && mod !== 2) || rm === 4) throw odd(v);
        const off = mod === 1 ? i8(at8(p + 1)) : i32(at32(p + 1)), q = p + (mod === 1 ? 2 : 5);
        if (o === 0x8b && !word) {
          if (g[rm] !== REC || off !== 4) throw odd(v);
          g[reg] = BLOCK; v = q;
          continue;
        }
        if (g[rm] !== BLOCK) throw odd(v);
        let x, size;
        if (o === 0xc7 && word && reg === 0) { x = at16(q); size = 2; v = q + 2; } else if (o === 0xc6 && !word && reg === 0) { x = at8(q); size = 1; v = q + 1; } else if (o === 0x89 && word) { x = typeof g[reg] === 'number' ? g[reg] & 0xffff : null; size = 2; v = q; } else if (o === 0x88 && !word) { x = byte(reg); size = 1; v = q; } else throw odd(v);
        if (x === null) throw odd(v);
        out.push([off, size, x]);
      }
      throw odd(v);
    };
    const flags = { 4: stores(0x00677429, 4), 0xb: stores(0x00677456, 4), 0x15: stores(0x006774dc, 4), kinds: [], other: stores(0x00677d99, 4) };
    for (let k = 0; k < 9; k++) flags.kinds.push(stores(at32(0x00677fd0 + 4 * k), 4));
    // the operands of 00755870's comparisons (3d: cmp eax, imm32)
    const cmp = v => { if (at8(v) !== 0x3d) throw odd(v); return i32(at32(v + 1)); };
    const kept = [0x00755878, 0x00755886, 0x0075588d, 0x00755894, 0x0075589b, 0x007558a2, 0x007558a9, 0x007558b4].map(cmp);
    own = { flags, kept };
  }
  const REC = 'rec', BLOCK = 'block';
  function figures() {
    if (own === null) {
      if (!node) throw new Error(hx(FLAGS[0]) + ': its code is not set (setExe)');
      setExe(GM.readExe());
    }
    return own;
  }

  // ---- small ones ------------------------------------------------------------------------------------

  // 00a40158, 00a4016a: jumps to the C library's fgetc and fclose
  def(0x00a40158, 1, 'u32', (R, _, f) => u32(R.env.fgetc(u32(f))));
  def(0x00a4016a, 1, 'u32', (R, _, f) => u32(R.fclose(u32(f)) | 0));
  // 00982dd0 (thiscall; two arguments nobody reads; ret 8): the empty list
  def(0x00982dd0, 2, 'u32', () => 0x00f8e4d4);
  // 009831d0 (thiscall): what its reader (+8) gives for it (vf 0x38)
  def(0x009831d0, 0, 'u32', (R, t) => caller(R, R.sp, regs(R, { eax: u32(t) })).X(R.m.u32(u32(t + 8)), 0x38, u32(t), 0));
  // 007984d0: a thunk to 0065db20 for a base of the object
  def(0x007984d0, 1, 'u32', (R, t, x) => {
    t = u32(t);
    return at(R, R.sp, 0x0065db20, u32(t - R.m.u32(u32(t - 4)) - 0x18), x);
  });
  // 006506d0 (thiscall): today's date kept in +0x1c
  def(0x006506d0, 0, 'u32', (R, t) => {
    const m = R.m, y = m.u16(YEAR);
    m.w16(u32(t + 0x1e), y); m.w16(u32(t + 0x1c), m.u16(DAY));
    return lo16(eaxIn(R), y);
  });
  // 0066dd30 (thiscall): room for 180, then 300 in the list +0x4c (vf 4)
  def(0x0066dd30, 0, 'u32', (R, t) => {
    const E = R.sp, L = u32(t + 0x4c);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { eax: R.m.u32(L), esi: L }));
    c.X(L, 4, 0xb4);
    return c.X(L, 4, 0x12c);
  });
  // a new list of nothing (0x10 bytes); `long` when its counts are dwords
  function empty(c, m, vt, stop, long) {
    const p = c.A(NEW, null, 0x10);
    if (p === 0) no(stop);
    m.w32(u32(p + 4), 0);
    if (long) { m.w32(u32(p + 8), 0); m.w32(u32(p + 0xc), 0); } else { m.w16(u32(p + 8), 0); m.w16(u32(p + 0xc), 0); }
    m.w32(p, vt);
    return p;
  }
  // 005e02e0 (thiscall): the list +8 made
  def(0x005e02e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) })), p = empty(c, m, 0x00bedfa8, 0x005e0307, true);
    m.w32(u32(t + 8), p);
    return p;
  });
  // 005d81f0 (thiscall): the people's table and three lists; al 1
  def(0x005d81f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(DB_PEOPLE);
    t = u32(t);
    save(R, E, 'esi', 'edi');
    m.w32(u32(t + 8), all);
    if (all === 0) no(0x005d8202);                                            // an error report
    const c = caller(R, u32(E - 8), regs(R, { eax: all, esi: 0, edi: t }));
    let p = 0;
    [0x00bed7b4, 0x00bed7e4, 0x00bed814].forEach((vt, k) => { p = empty(c, m, vt, 0x005d8237); m.w32(u32(t + 0xc + 4 * k), p); });
    return lo(p, 1);
  });
  // 005eccf0 (thiscall): the same with two lists and a byte for each club
  def(0x005eccf0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(DB_PEOPLE), n = () => m.i32(u32(m.u32(m.u32(DB_CLUBS)) + 8));
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    m.w32(u32(t + 8), all);
    if (all === 0) no(0x005ecd02);                                            // an error report
    const c = caller(R, u32(E - 8), regs(R, { eax: all, ebx: 0, esi: t }));
    m.w32(u32(t + 0xc), empty(c, m, 0x00bef14c, 0x005ecd32));
    m.w32(u32(t + 0x10), empty(c, m, 0x00bef17c, 0x005ecd58));
    m.w32(u32(t + 0x14), c.A(NEW, null, u32(n())));
    let i = 0;
    for (; i < n(); i++) m.w8(u32(m.u32(u32(t + 0x14)) + i), 0);
    m.w8(u32(t + 0x18), 0);
    return i;
  });
  // 005ed650 (thiscall): with its byte +8 set, what the part's list has
  def(0x005ed650, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp');
    if (m.u8(u32(t + 8)) === 0) { h('d69e'); return lo(eaxIn(R), 0); }        // untested
    save(R, u32(E - 4), 'ebx', 'esi');
    const p = caller(R, u32(E - 0xc), regs(R, { ebp: t })).A(PART, null, m.u8(0x00d0d30d));
    if (m.i16(u32(p + 0x10)) > 0) no(0x005ed676);
    return p;
  });
  // 006a5040 (thiscall; flag 1: its memory back too; ret 4)
  def(0x006a5040, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x006a5060, t);
    if (flag & 1) c.A(DELETE, null, t);
    return t;
  });
  // 006df140 (thiscall): four bytes for each of the list: three sums of two
  // draws below 100, halved, and a draw below 3
  def(0x006df140, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, L = () => m.u32(u32(t + 8)), n = () => m.i32(u32(m.u32(L()) + 8));
    t = u32(t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: u32(n() * 4), edi: t }), c = caller(R, u32(E - 0xc), r);
    const p = c.A(MALLOC, null, r.esi);
    if (p === 0) no(0x006df15d);
    m.w32(u32(t + 0x18), p);
    r.esi = 0;
    if (n() <= 0) { h('f249'); return m.u32(L()); }                           // untested
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    for (let i = 0; i < n(); r.esi = ++i) {
      const to = k => u32(m.u32(u32(t + 0x18)) + 4 * i + k);
      [0x006df1b2, 0x006df1e7, 0x006df21d].forEach((ra, k) => {
        r.ebx = c.A(RAND, RNG, 0x64);
        r.ebx = u32(r.ebx + c.A(RAND, RNG, 0x64));
        m.w32(u32(E - 4), r.ebx);
        m.w8(to(k), c.ftol(ra, i32(r.ebx) * f64(m, 0x00ab5ec8)));
      });
      m.w8(to(3), c.A(RAND, RNG, 3));
    }
    return u32(n());
  });

  // ---- the awards ------------------------------------------------------------------------------------------

  // 005d4f60 (thiscall on 0x498 bytes; its competition; ret 4): the award of
  // a team, as 00459740 with one
  def(0x005d4f60, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), st = u32(E - 4), done = seh(R, E, 0x00a61c42);
    t = u32(t);
    try {
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 0x10), t);
      const c = caller(R, S, regs(R, { eax: u32(x), esi: t }));
      c.A(0x00403070, t, 2, x);
      m.w32(t, 0x00ae3ddc);
      m.w32(st, 0);
      for (const o of [0x20, 0x28]) { m.w32(u32(t + o), NODATE); m.w16(u32(t + o + 6), 0x76c); m.w16(u32(t + o + 4), 0); }
      m.w8(st, 2);
      c.A(0x00a400ac, 0, u32(t + 0x30), 0x30, 0x17, 0x00402dc0, 0x0081afc0);
      m.w8(st, 3);
      c.A(0x0040ae20, u32(t + 0x480));
      m.w8(st, 4);
      c.A(0x00402090, t);
      return t;
    } finally { done(); }
  });
  // 005d5010, 005d5150 (thiscall on 0x40 bytes; its competition; ret 4): the
  // two awards for goals
  for (const [a, kind, vt, reset] of [[0x005d5010, 3, 0x00bed1c0, 0x00402360], [0x005d5150, 4, 0x00bed1ec, 0x0095b240]]) {
    def(a, 1, 'u32', (R, t, x) => {
      const m = R.m, E = R.sp, st = u32(E - 4), done = seh(R, E, 0x00a61c6e);
      t = u32(t);
      try {
        save(R, u32(E - 0x10), 'esi');
        m.w32(u32(E - 0x10), t);
        const c = caller(R, u32(E - 0x14), regs(R, { eax: u32(x), esi: t }));
        c.A(0x00403070, t, kind, x);
        m.w32(t, vt);
        m.w32(st, 0);
        for (const [o, v] of [[0x20, 0x00bed00c], [0x30, 0x00bed03c]]) {
          m.w32(u32(t + o + 4), 0); m.w16(u32(t + o + 8), 0); m.w16(u32(t + o + 0xc), 0); m.w32(u32(t + o), v);
        }
        m.w8(st, 2);
        c.A(reset, t);
        return t;
      } finally { done(); }
    });
  }
  // 0040ccb0 (thiscall on 0x38 bytes; its competition; ret 4): the award of a
  // year, with a list of its own (0040cb30) unless the competition's +0x2d is 1
  def(0x0040ccb0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, st = u32(E - 4), done = seh(R, E, 0x00a4191e);
    t = u32(t); x = u32(x);
    try {
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      m.w32(u32(E - 0x10), t);
      m.w32(u32(t + 0xc), NONE);
      for (const o of [0x10, 0x18]) { m.w32(u32(t + o), NODATE); m.w16(u32(t + o + 6), 0x76c); m.w16(u32(t + o + 4), 0); }
      m.w8(u32(t + 8), 1); m.w32(u32(t + 4), x);
      m.w32(st, 0);
      m.w32(t, 0x00ab6af0);
      const c = caller(R, u32(E - 0x1c), regs(R, { eax: 0x76c, ebx: 0, esi: t, edi: x }));
      c.A(0x0040ae20, u32(t + 0x20));
      m.w8(st, 1);
      m.w32(u32(t + 0x34), 0);
      if (x !== 0 && m.u8(u32(x + 0x2d)) !== 0 && m.u8(u32(x + 0x2d)) !== 1) {
        const p = c.A(NEW, null, 0x2c);
        m.w32(u32(E + 4), p);
        m.w8(st, 2);
        if (p === 0) no(0x0040cd4f);
        m.w32(u32(t + 0x34), c.A(0x0040cb30, p, x, 0xa));
      } else h('cd54');
      return t;
    } finally { done(); }
  });
  // 004032c0 (thiscall on an award): its first day (+0x10) and its last
  // (+0x18), two days after its competition's; one of a nation's year: the
  // year itself; else a year from today
  def(0x004032c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), F = frame(m, S), done = seh(R, E, 0x00a408a0);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'ebp', 'esi');
      const x = m.u32(u32(t + 4));
      if (x === 0) { h('3547'); return 0; }                                   // untested
      save(R, u32(E - 0x30), 'ebx', 'edi');
      const date = o => { F.w(o, NODATE); F.s(o + 6, 0x76c); F.s(o + 4, 0); };
      date(0x14); F.w(0x34, 0); date(0x1c);
      F.b(0x34, 1);
      const r = regs(R, { eax: x, ebx: 1, ebp: t, esi: 0 }), c = caller(R, S, r);
      const set = (to, from) => { m.w16(u32(to + 4), m.u16(u32(from + 4))); m.w16(u32(to + 6), m.u16(u32(from + 6))); };
      // `n` days on: ax is the last word copied
      const on = (to, n) => { r.esi = to; const d = c.A(0x009761a0, to, n); set(to, d); r.eax = lo16(d, m.u16(u32(d + 4))); };
      const comp = m.u32(u32(x + 0x38));
      let year = false;
      if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) {
        r.esi = m.u32(u32(x + 0x38));
        if (c.x(r.esi, 0x20) === 0 && c.x(r.esi, 0x24) !== 0) {
          h('3353');                                                          // untested
          if (c.X(r.esi, 0x104) === 0) return 0;
          r.esi = c.X(r.esi, 0x104);
        }
        F.b(0x13, c.x(r.esi, 0xe8, F.at(0x14), NONE));
        r.ebx = lo(1, c.x(r.esi, 0xec, F.at(0x1c), NONE));
        if (F.ub(0x13) === 0 || u8(r.ebx) === 0) { h('3545'); return lo(r.eax, F.ub(0x13)); }   // untested
      } else if (m.u32(u32(x + 0x34)) !== 0) {
        h('33be');                                                            // untested
        const y = m.u32(u32(x + 0x34));
        set(F.at(0x14), c.A(0x007a7360, y, F.at(0x24)));
        set(F.at(0x1c), c.A(0x007a73c0, y, F.at(0x24)));
      } else if (m.u32(u32(x + 0x30)) !== 0 && m.u8(u32(x + 0x4b)) !== 5) {
        h('3419');                                                            // untested
        const y = r.edi = m.u32(u32(m.u32(u32(x + 0x30)) + 0x70));
        if (y !== 0) {
          set(F.at(0x14), c.A(0x004028a0, y, F.at(0x24)));
          set(F.at(0x1c), c.A(0x004028d0, y, F.at(0x24)));
        } else year = true;
      } else if (m.u8(u32(x + 0x4b)) === 5) {
        c.A(0x009773e0, F.at(0x14), 1, 0, m.u16(YEAR), 0);
        c.A(0x009773e0, F.at(0x1c), 0x1f, 0xb, m.u16(YEAR), 0);
      } else year = true;
      if (year) {
        h('34fa');                                                            // untested
        m.w16(u32(t + 0x16), m.u16(YEAR)); m.w16(u32(t + 0x14), m.u16(DAY));
        m.w16(u32(t + 0x1e), m.u16(YEAR)); m.w16(u32(t + 0x1c), m.u16(DAY));
        on(u32(t + 0x18), 0x16d);
        return r.eax;
      }
      set(u32(t + 0x10), F.at(0x14));
      on(u32(t + 0x10), 2);
      set(u32(t + 0x18), F.at(0x1c));
      on(u32(t + 0x18), 2);
      return r.eax;
    } finally { done(); }
  });
  // 005d5380 (thiscall; a competition of the awards' table; ret 4): the award
  // made for it by its kind (+0x4a, +0x4b), with its days; 0 for none
  def(0x005d5380, 1, 'u32', (R, _, x) => {
    const m = R.m, E = R.sp, st = u32(E - 4), done = seh(R, E, 0x00a61cfd);
    x = u32(x);
    try {
      save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
      if (x === 0) no(0x005d53a0);                                            // an error report
      const kind = m.i8(u32(x + 0x4a)), of = m.i8(u32(x + 0x4b));
      if (kind === -1) { h('53b0'); return 0; }
      const r = regs(R, { ebx: NONE, esi: 0, edi: x }), c = caller(R, u32(E - 0x18), r);
      let size, state, ctor;
      if (kind === 1) [size, state, ctor] = [0x498, 0, 0x005d4f60];
      else if (kind === 0xf) [size, state, ctor] = of === 2 ? [0x40, 1, 0x005d5010] : [0x40, 2, 0x005d5150];
      else if (of >= 3 && of <= 5) [size, state, ctor] = [0x38, 4, 0x0040ccb0];
      else if (of === 6) { h('5503'); [size, state, ctor] = [0x38, 6, 0x0040ccb0]; }   // untested
      else if (of === 1 && kind !== 6) { h('54df'); return 0; }               // untested
      else no(of === 1 ? 0x005d54e8 : of === 2 ? 0x005d548a : 0x005d551b);    // 005d4a50; an error report
      const p = c.A(NEW, null, size);
      m.w32(u32(E + 4), p);
      m.w32(st, state);
      if (p === 0) no(0x005d542a);
      r.esi = c.A(ctor, p, x);
      m.w32(st, NONE);
      c.A(0x004032c0, r.esi);
      return r.esi;
    } finally { done(); }
  });
  // 005d5a50 (thiscall on the awards' manager): its two files' objects (+0x40,
  // +0x44) and an award for each competition of its table that has one and
  // whose nation or division plays; then its two short lists emptied
  def(0x005d5a50, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), F = frame(m, S), done = seh(R, E, 0x00a61e6e);
    t = u32(t);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'esi', 'edi');
      F.w(0x14, t);
      const r = regs(R, { ebx: t }), c = caller(R, S, r);
      c.A(0x005d3f00, t);
      c.A(0x009800e0, F.at(0x24), 0x00eee4e0);
      F.w(0x38, 0);
      // a file's object: its name (0x3c bytes) and its type (0x10) by value
      for (const [to, keep, type, name, text, s0, ctor] of [
        [0x40, 0x1c, 0x18, 0x20, 0x00bed2b0, 1, 0x005d3940], [0x44, 0x20, 0x1c, 0x18, 0x00bed2a0, 3, 0x005d3af0]]) {
        const p = r.esi = c.A(NEW, null, 0xac);
        F.w(keep, p);
        F.b(0x38, 0);
        if (p === 0) no(0x005d5af4);
        const T = u32(S - 0x10), N = u32(S - 0x4c);
        F.w(type, T);
        m.w32(T, 0x00ab60ac);
        c.esp = T;
        c.A(0x00401090, T, 0x00ab6258);
        F.w(name, N);
        F.b(0x38, s0 + 1);
        c.esp = N;
        c.A(0x00981770, N, text);
        F.b(0x38, s0);
        const o = c.A(ctor, p, F.at(0x24));
        c.esp = S;
        F.b(0x38, 0);
        m.w32(u32(t + to), o);
      }
      const all = () => m.u32(DB_COMPS), n = () => m.i32(u32(m.u32(all()) + 8));
      F.w(0x18, 0);
      r.esi = 0;
      for (let i = 0; i < n(); r.esi = ++i, F.w(0x18, i)) {
        if (i < m.i32(u32(all() + 0x14))) no(0x005d5b9e);
        const x = r.edi = c.X(m.u32(all()), 0x24, i);
        if (x === 0) continue;
        c.X(x, 8);
        const land = m.u32(u32(x + 0x34)), comp = m.u32(u32(x + 0x38));
        if (land !== 0 && m.u8(u32(land + 0xbf)) === 0) continue;
        if (comp !== 0 && c.x(comp, 0x1c, 1) === 0) continue;
        if (m.u8(u32(x + 0x2d)) === 0 || m.u8(u32(x + 0x4a)) === 0 || m.u8(u32(x + 0x4b)) === 0) continue;
        if (c.a(0x0074be30, x) !== 0 && m.u32(u32(x + 0x30)) !== 0) {
          // one of its competitions is played
          const y = r.ebp = m.u32(u32(x + 0x30)), some = () => m.u32(u32(y + 0x70));
          const k = some() !== 0 ? m.i8(u32(some() + 8)) : 0;
          F.b(0x13, k);
          r.ebx = lo(t, 0);
          F.b(0x1c, 0);
          let plays = false;
          for (let j = 0; j < k && !plays; r.ebx = lo(t, ++j), F.b(0x1c, j)) {
            const o = r.esi = c.X(some(), 0x24, F.d(0x1c));
            plays = o !== 0 && c.x(o, 0x1c, 1) !== 0 && [0x40, 0x50, 0x34, 0x30].some(v => c.x(o, v) !== 0);
            if (plays) break;
          }
          r.ebx = t; r.esi = i;
          if (!plays) continue;
        }
        const a = c.A(0x005d5380, t, x);
        if (a !== 0) c.X(u32(t + 8), 4, a);
      }
      c.X(u32(t + 0x18), 0x18, 1, 1);
      c.X(u32(t + 0x2c), 0x18, 1, 1);
      m.w16(u32(t + 0x28), 1); m.w16(u32(t + 0x3c), 0xb4);
      F.w(0x38, NONE);
      c.A(0x0097f700, F.at(0x24));
      return r.eax;
    } finally { done(); }
  });

  // ---- the simulated clubs, the officials, the news -------------------------------------------------

  // 006a5330 (thiscall): the first teams and the reserves of the clubs that
  // no league here plays, in two lists by reputation, shared out sixteen to a
  // group (+0x1c, +0x20 the groups, +0x10 and +0xc how many)
  def(0x006a5330, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S);
    t = u32(t);
    save(R, u32(E - 0x10), 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x1c), r);
    const part = r.esi = c.A(PART, null, m.u8(0x00d0d309));
    r.edi = 0;
    c.esp = u32(E - 0x20);                                  // (its argument is still there)
    m.w32(u32(t + 0x1c), empty(c, m, 0x00bfe560, 0x006a536a));
    c.esp = u32(E - 0x1c);
    m.w32(u32(t + 0x20), empty(c, m, 0x00bfe560, 0x006a53aa));
    save(R, u32(E - 0x1c), 'ebx');
    c.esp = S;
    const high = r.ebx = empty(c, m, 0x00bfe4d4, 0x006a5560);
    F.w(0x18, high);
    const low = r.edi = empty(c, m, 0x00bfe4d4, 0x006a5577);
    F.w(0x10, low);
    if (c.a(0x00435a60, part) === 0) { h('5855'); return r.eax; }             // untested
    const L = r.esi = m.u32(DB_CLUBS), n = () => m.i32(u32(m.u32(L) + 8));
    F.w(0x1c, L);
    if (L === 0) no(0x006a543b);                                              // an error report
    F.w(0x14, 0);
    // the reputation the club's nation has for it (vf 0x20, its +0x28)
    const rank = x => m.i16(u32(m.u32(u32(c.X(x, 0x20, 1) + 0x28)) + 0xa));
    // the club's first team; false when its reserves are not looked at either
    const first = x => {
      const y = r.edi = c.X(u32(x + 0x58), 0x24, 0);
      if (y === 0 || m.u8(u32(y + 0x24)) === 1 || c.A(0x0074d2f0, y) === 0) return false;
      if (c.A(0x0074d2e0, y) !== 0) {
        if (c.a(0x00754430, c.A(0x0074d2e0, y)) !== 0) return false;
        if (c.x(c.A(0x0074d2e0, y), 0x1c) !== 0) return false;
      }
      const z = m.u32(u32(y + 0x30));
      if (z !== 0 && c.x(z, 0x1c, 1) !== 0) return true;
      const none = c.X(x, 0x20, 1) !== 0 && rank(x) === -1;
      const up = !none && rank(x) >= 0x5a && rank(x) <= 0x12c;
      c.X(up ? high : F.d(0x10), 4, y);
      return true;
    };
    const second = x => {
      if (m.i8(u32(x + 0x60)) <= 1) return;
      const y = r.edi = c.A(0x00752b10, x, 3), z = () => m.u32(u32(y + 0x30));
      if (y === 0) return;
      if (z() !== 0 && c.x(z(), 0x28) !== 0) return;
      if (z() !== 0 && c.x(z(), 0x1c, 1) !== 0) return;
      if (m.u8(u32(y + 0x24)) === 1 || c.A(0x0074d2f0, y) === 0 || m.u16(u32(y + 0x64)) === 0) return;
      const none = c.X(x, 0x20, 1) !== 0 && rank(x) === -1;
      if (!none && rank(x) >= 0x8c) c.X(F.d(0x10), 4, y);
      else { h('562c'); c.X(high, 4, y); }                                    // untested
    };
    for (let i = 0; i < n(); F.w(0x14, ++i)) {
      const x = r.esi = c.X(m.u32(L), 0x24, i);
      if (x === 0) no(0x006a5478);                                            // an error report
      if (m.i8(u32(x + 0x60)) <= 0) continue;
      if (first(x)) second(x);
    }
    r.edi = low;
    const many = l => m.i16(u32(l + 8)), sixteens = l => Math.trunc(many(l) / 16) + (many(l) % 16 !== 0 ? 1 : 0);
    m.w32(u32(t + 0x10), sixteens(high));
    m.w32(u32(t + 0xc), sixteens(low));
    for (const l of [high, low]) {
      if (many(l) === 0) continue;
      const buf = m.u32(u32(l + 4));
      if (buf !== 0 && many(l) >= 2) c.A(QSORT, null, buf, u32(many(l)), 4, 0x0074ef10);
      c.A(0x006a4bb0, l, 0, u32(many(l) - 1));
    }
    for (const [l, at0, groups, last, slot] of [[high, 0x10, 0x1c, 0x14, 0x18], [low, 0xc, 0x20, 0x18, 0x10]]) {
      const g = () => m.i32(u32(t + at0));
      r.edi = 0; r.esi = 0;
      for (let i = 0; i < g(); r.esi = ++i) {
        const p = c.A(NEW, null, 0x10);
        if (p === 0) no(0x006a5748);
        m.w32(u32(p + 4), 0); m.w8(u32(p + 8), 0); m.w32(p, 0x00bfdd10); m.w8(u32(p + 0xc), 0);
        m.w32(u32(t + last), p);
        c.X(m.u32(u32(t + groups)), 4, p);
      }
      for (let k = r.edi = 0; k < many(l);) {
        r.esi = 0;
        for (let i = 0; i < g() && k !== many(l); r.esi = ++i, r.edi = ++k) {
          const id = m.u32(u32(c.X(F.d(slot), 0x24, k) + 8));
          r.ebx = id;
          c.X(c.X(m.u32(u32(t + groups)), 0x24, i), 4, id);
          if (l === high) r.ebx = high;
        }
      }
      c.X(l, 0, 1);
    }
    return r.eax;
  });
  // 00651760 (thiscall on the officials; a nation; ret 4): a new one of it, his
  // names drawn from the nation's, 40 and more years old
  def(0x00651760, 1, 'u32', (R, _, nat) => {
    const m = R.m, E = R.sp, st = u32(E - 4), done = seh(R, E, 0x00a697da);
    nat = u32(nat);
    try {
      save(R, u32(E - 0x14), 'ebx', 'edi');
      const r = regs(R, { edi: nat });
      const born = r.ebx = lo16(r.ebx || 0, m.u16(YEAR) - 0x28);
      if (nat === 0) no(0x0065178d);                                          // an error report
      save(R, u32(E - 0x1c), 'esi');
      const c = caller(R, u32(E - 0x20), r), p = c.A(0x0071d440, null, 0xe0);
      m.w32(u32(E + 4), p);
      m.w32(st, 0);
      if (p === 0) no(0x006517cd);
      const o = r.esi = c.A(0x00798010, p, 1), man = () => u32(o + 4 + m.u32(u32(m.u32(u32(o + 4)) + 4)));
      m.w32(st, NONE);
      if (o === 0) no(0x006517db);                                            // an error report
      const id = m.u32(0x00d54f70);
      m.w32(0x00d54f70, id + 1);
      m.w32(u32(man() + 4), id);
      save(R, u32(E - 0x20), 'ebp');
      c.esp = u32(E - 0x24);
      c.X(man(), 0x124, nat);
      for (const [slot, kind] of [[0x114, 0xf], [0x118, 0x10]]) {
        r.ebp = m.u32(man());
        c.X(man(), slot, c.A(0x00732280, DB, nat, kind, 1, RNG));
      }
      const D = u32(E - 0x14), date = r.edi = c.X(man(), 0x5c, D);
      let year, month, day;
      c.under([0], () => {
        m.w32(st, 1);
        year = u32(c.A(RAND, RNG, 0x1a) + born);
        c.under([year], () => {
          month = c.A(RAND, RNG, 0xb);
          c.under([month], () => { day = u32(c.A(RAND, RNG, 0x1b) + 1); });
        });
      });
      c.A(0x009773e0, date, day, month, year, 0);
      m.w32(st, NONE);
      m.w32(D, NODATE);
      c.A(0x00797e00, o, 0x00d54f98, RNG);
      m.w32(u32(o + 0xb0), 0);
      c.A(0x0072e3d0, DB, man());
      return o;
    } finally { done(); }
  });
  // lists let go, one class within another: [address, handler, vftable, the
  // next one's destructor or, for the last, its vftable]
  for (const [a, handler, vt, base, last] of [
    [0x0047a400, 0x00a49198, 0x00aeb8bc, 0x0047a310], [0x0047a310, 0x00a49178, 0x00aeb88c, 0x0047a1d0], [0x0047a1d0, 0x00a49158, 0x00aeb85c, 0x00aeb6dc, true]]) {
    def(a, 0, 'u32', (R, t) => {
      const m = R.m, E = R.sp, done = seh(R, E, handler);
      t = u32(t);
      try {
        save(R, u32(E - 0x10), 'ebp', 'esi');
        m.w32(u32(E - 0x10), t);
        m.w32(t, vt);
        m.w32(u32(E - 4), 0);
        if (m.u32(u32(t + 4)) !== 0) no(u32(a + 0x31));                       // its things
        m.w16(u32(t + 8), 0);
        if (last) { m.w32(t, base); return 0; }
        m.w16(u32(t + 0xc), 0);
        m.w32(u32(E - 4), NONE);
        return caller(R, u32(E - 0x18), regs(R, { eax: 0, ebp: 0, esi: t })).A(base, t);
      } finally { done(); }
    });
  }
  // 009be3d0 (thiscall on 0x10 bytes; another list; ret 4): a copy of it;
  // 009be0e0: the other's things put behind its own
  def(0x009be3d0, 1, 'u32', (R, t, from) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a8ed68);
    t = u32(t);
    try {
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 0x10), t);
      m.w32(u32(t + 4), 0); m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00aeb8ec);
      caller(R, u32(E - 0x14), regs(R, { eax: u32(from), esi: t })).A(0x009be0e0, t, from);
      return t;
    } finally { done(); }
  });
  def(0x009be0e0, 1, 'u32', (R, t, from) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a8ed1b), n = m.u16(u32(u32(from) + 8));
    try {
      m.w32(u32(E - 0x10), u32(t));
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi');
      m.w32(u32(E + 4), n);
      if (i16(n) > 0) no(0x009be110);
      return n;
    } finally { done(); }
  });
  // 009c1310, 009c1020 (cdecl; a name, a resource stream, a flag): the
  // reader for the kind of file it is; none for this one. 009c0bb0: the one
  // for one kind
  def(0x009c0bb0, 3, 'u32', (R, _, out, name) => {
    const m = R.m, E = R.sp;
    save(R, u32(E - 4), 'esi');
    m.w32(u32(E - 4), 0);
    void name;
    if (caller(R, u32(E - 8), regs(R, { esi: 0 })).a(0x00992c00, u32(E + 8), 0x2e786d6c) !== 0) no(0x009c0bce);
    m.w32(u32(out), 0);
    return u32(out);
  });
  def(0x009c1020, 3, 'u32', (R, _, name, stream, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64), done = seh(R, E, 0x00a8f198);
    try {
      save(R, u32(E - 0x5c), 'esi', 'edi');
      const c = caller(R, S, regs(R));
      if (c.a(0x00992c00, u32(E + 4), 0x70726f70) !== 0) no(0x009c104c);
      const X = u32(S + 8);
      m.w32(X, u32(S - 8));
      c.A(0x009c0bb0, null, X, m.u32(u32(E + 4)), flag);
      m.w32(u32(E - 4), 0);
      if (m.u32(X) !== 0) no(0x009c10ba);
      m.w32(u32(E - 4), NONE);
      return X;
    } finally { done(); }
  });
  def(0x009c1310, 3, 'u32', (R, _, text, stream, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 4), c = caller(R, S, regs(R, { eax: u32(text) }));
    c.A(0x00982be0, S, text);
    const A = u32(S - 0xc);
    c.under([flag, stream, flag], () => c.A(0x00992850, A, S));
    return c.A(0x009c1020, null, m.u32(A), stream, flag);
  });
  // 0061dda0 (thiscall): the news' texts read from a resource; there are none
  def(0x0061dda0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xd0), F = frame(m, S), done = seh(R, E, 0x00a684d7);
    try {
      F.w(0x24, u32(t));
      save(R, u32(E - 0xcc), 'edi');
      const r = regs(R), c = caller(R, S, r);
      c.A(0x00986410, F.at(0xa4));
      r.edi = 0;
      F.w(0xcc, 0);
      c.A(0x0097ac30, F.at(0xb8));
      F.b(0xcc, 1);
      const name = c.A(0x0097cd70, F.at(0x3c), 0x00bf4e38);
      F.b(0xcc, 2);
      c.A(0x009c1310, null, name, F.at(0xa4), 1);
      F.b(0xcc, 1);
      c.A(0x0097acb0, F.at(0x3c));
      const all = c.A(0x009831d0, c.A(0x00985840, F.at(0xa4), 0x6c726c73));
      c.A(0x009be3d0, F.at(0x48), all);
      const n = F.sw(0x50);
      F.b(0xcc, 3);
      F.w(0x20, u32(n));
      if (n > 0) no(0x0061de5e);
      F.b(0xcc, 1);
      c.A(0x0047a400, F.at(0x48));
      F.b(0xcc, 0);
      c.A(0x0097acb0, F.at(0xb8));
      F.w(0xcc, NONE);
      return c.A(0x00986400, F.at(0xa4));
    } finally { done(); }
  });

  // ---- competitions' rules --------------------------------------------------------------------------------

  // 007e4db0 (thiscall on a stage's rule; three words; ret 0xc): one more
  // (008b75a0) in its list +0x58
  def(0x007e4db0, 3, 'u32', (R, t, a, b, x) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r), p = c.A(NEW, null, 0x10);
    if (p === 0) no(0x007e4dcd);
    r.esi = c.A(0x007e4b20, p);
    c.A(0x008b75a0, r.esi, a, b, x);
    return c.X(u32(t + 0x58), 4, r.esi);
  });
  // 00812b80 (thiscall on a list of 12-byte things; for how many, whether
  // the new ones are cleared; ret 8): its block's size
  def(0x00812b80, 2, 'u32', (R, t, n, clear) => {
    const m = R.m, E = R.sp, k = i16(n);
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { eax: u32(12 * k), esi: u32(k), edi: t }));
    const p = c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(12 * k));
    m.w32(u32(t + 4), p);
    if (u8(clear) === 0) return lo(p, 0);
    h('2bac');                                                                // untested
    const from = m.i16(u32(t + 8));
    if (k === from) return lo(p, clear);
    for (let i = u32(12 * from); i < u32(12 * k); i++) m.w8(u32(p + i), 0);
    return 0;
  });
  // 00812b00 (thiscall on such a list; 12 bytes by value; ret 0xc): one more
  // behind the last, its first word left as it is; its place
  def(0x00812b00, 3, 'u32', (R, t) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7e1b8), n = () => m.i16(u32(t + 8));
    t = u32(t);
    try {
      save(R, u32(E - 0xc), 'esi');
      m.w32(u32(E - 4), 0);
      const to = u16(n() + 1);
      caller(R, u32(E - 0x10), regs(R, { eax: to, esi: t })).A(0x00812b80, t, to, 0);
      const p = u32(m.u32(u32(t + 4)) + 12 * n());
      m.w8(u32(p + 4), m.u8(u32(E + 8)));
      for (const o of [6, 8, 0xa]) m.w16(u32(p + o), m.u16(u32(E + 4 + o)));
      m.w16(u32(t + 8), n() + 1);
      return u32(n() - 1);
    } finally { done(); }
  });
  // 008120b0 (thiscall on a round being made; a match's number, which other
  // round's, a side; ret 0xc): where its sides come from, in the list +0x24
  // of its rule
  def(0x008120b0, 3, 'u32', (R, t, k, id, side) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), A = u32(S - 0x10), done = seh(R, E, 0x00a7e178);
    t = u32(t); id = u32(id);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'esi');
      const r = regs(R, { esi: id });
      r.ebx = r.ebx === undefined || r.ebx === null ? r.ebx : lo(r.ebx, side);
      const L = u32(m.u32(u32(t + 0x74)) + 0x24);
      for (const p of [A, u32(S + 8)]) { m.w32(p, 0x00c28994); m.w16(u32(p + 4), k); m.w32(u32(p + 8), id); m.w8(u32(p + 0xc), side); }
      m.w32(u32(E - 4), 0);
      m.w32(u32(E + 0xc), A);
      return caller(R, S, r).X(L, 4, ...[0, 4, 8, 0xc].map(o => m.u32(u32(A + o))));
    } finally { done(); }
  });
  // 00812140 (thiscall on the same; three words; ret 0xc): a match between
  // the winners of two others, in the list +0x30, with the round's number
  def(0x00812140, 3, 'u32', (R, t, k, a, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), A = u32(S - 0xc), done = seh(R, E, 0x00a7e198);
    t = u32(t);
    try {
      save(R, u32(E - 0x18), 'esi');
      const r = regs(R), rule0 = m.u32(u32(t + 0x74)), round = m.u8(u32(rule0 + 0x14));
      r.esi = r.esi === undefined || r.esi === null ? r.esi : lo16(r.esi, k);
      for (const p of [A, u32(S + 4)]) { m.w32(p, 0x00c289a4); m.w8(u32(p + 4), round); m.w16(u32(p + 6), k); m.w16(u32(p + 8), a); m.w16(u32(p + 0xa), b); }
      m.w32(u32(E - 4), 0);
      m.w32(u32(E + 4), A);
      return caller(R, S, r).X(u32(rule0 + 0x30), 4, ...[0, 4, 8].map(o => m.u32(u32(A + o))));
    } finally { done(); }
  });
  // 00819ac0 (thiscall on a set of rules; where to; ret 4): the first day of
  // its rounds (vf 0x10 of each)
  def(0x00819ac0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), F = frame(m, S), done = seh(R, E, 0x00a7e590);
    t = u32(t); out = u32(out);
    try {
      save(R, u32(E - 0x2c), 'ebp', 'esi', 'edi');
      const low16 = (v, w) => (v === undefined || v === null ? v : lo16(v, w));
      const r = regs(R, { esi: t, edi: 0x76c });
      let year = 0x76c, day = 0;
      F.w(0x14, t); F.w(0x10, 0);
      F.w(0x20, NODATE); F.s(0x26, year); F.s(0x24, 0);
      F.w(0x38, 0);
      F.w(0x18, NODATE); F.s(0x1e, year); F.s(0x1c, 0);
      F.b(0x38, 1);
      const n = () => m.i8(u32(t + 0x14));
      if (n() === 0) h('9b20');                                               // untested
      else {
        save(R, u32(E - 0x38), 'ebx');
        r.ebx = r.ebx === undefined || r.ebx === null ? r.ebx : lo(r.ebx, 0);
        r.ebp = low16(r.ebp, 0);
        const L = u32(t + 0xc), c = caller(R, S, r);
        for (let i = 0; i < n(); F.b(0x10, ++i)) {
          r.esi = L;
          if (r.ebx !== undefined && r.ebx !== null) r.ebx = lo(r.ebx, i);
          const o = c.X(L, 0x24, F.d(0x10)), d = c.X(o, 0x10, F.at(0x28)), y = m.u16(u32(d + 6)), w = m.u16(u32(d + 4));
          F.s(0x1e, y); F.s(0x1c, w); F.w(0x28, NODATE);
          if (i === 0 || y < year || (y === year && i16(w) < i16(day))) {
            year = y; day = w;
            r.edi = lo16(r.edi, y); r.ebp = low16(r.ebp, w);
            F.s(0x26, y); F.s(0x24, w);
          }
        }
      }
      m.w32(out, NODATE); m.w16(u32(out + 4), day); m.w16(u32(out + 6), year);
      return out;
    } finally { done(); }
  });

  // 008a7ea0, 008b1430 (thiscall on a competition; which part of it, a word
  // nobody reads; ret 8): part 0 the rules of its groups of four, each side
  // twice; part 1 those of its rounds after them; else none
  function groups(R, c, F, m, t, o) {
    const r = c.r, row = (at0, v) => v.forEach((x, i) => F.b(at0 + i, x));
    row(0x18, o.rows[0]); row(0x1c, o.rows[1]); row(0x20, o.rows[2]);
    const p = c.A(NEW, null, 0x24);
    F.w(0x10, p);
    F.w(0xf8, 0);
    if (p === 0) no(o.stop);
    const set = r.esi = c.A(0x0081eac0, p);
    F.w(0x14, set);
    F.w(0xf8, NONE);
    m.w8(u32(set + 8), o.n); m.w8(u32(set + 9), 0);
    c.A(0x007f1660, set, 0x49);
    m.w8(u32(set + 0xa), 3);
    F.b(0x10, 0);
    const S = c.esp, Y = F.at(0xc4);
    do {
      const q = c.A(NEW, null, 0x84);
      F.w(o.ptr, q);
      F.w(0xf8, 1);
      if (q === 0) no(o.stop2);
      const s = r.esi = c.A(0x007ed870, q), b = (a, v) => m.w8(u32(s + a), v);
      F.w(0xf8, NONE);
      c.A(0x007ecb70, Y, o.year, t, s);
      F.w(0xf8, 2);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 1); b(0xb, 4);
      const on = r.edi = u32(s + 0x1c);
      for (const v of [0, 1, 3]) c.X(on, 4, v);
      m.w16(u32(s + 0xc), 4);
      for (const [a, v] of [[0x11, 2], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(a, v);
      c.A(0x007e1e20, s, ...o.args.map(F.at));
      F.w(o.key, 0x00c267d8); F.w(o.key + 4, o.id); F.w(o.key + 8, NONE);
      F.b(0xf8, 3);
      c.A(0x007e4c60, s, 5, F.at(o.key));
      F.b(0xf8, 2);
      F.w(o.key, 0x00ab534c);
      for (const k of [0, 1]) {
        const id = c.under([1], () => c.X(t, 8));
        c.A(0x007e4db0, s, k, id, 1);
      }
      // the days of its matches: the calls' arguments stay pushed until the last
      const which = r.edi = c.A(0x00819080, F.d(0x14), F.d(0x10), m.u8(u32(F.d(0x14) + 9)));
      for (const k of [0, 1, 2]) {
        c.esp = u32(S - 8 - 0x14 * k);
        c.A(0x007ecc60, null, Y, which, 2 * k, 2 * k + 1, NONE);
      }
      c.esp = S;
      c.A(0x00818f50, F.d(0x14), F.d(0x10), s);
      F.w(0xf8, NONE);
      F.w(0xe4, NODATE); F.w(0xdc, NODATE);
      c.A(0x007ec810, F.at(0xcc));
      F.b(0x10, F.ub(0x10) + 1);
    } while (F.sb(0x10) < o.n);
    return F.d(0x14);
  }
  // part 1: a set of rounds (0x48 bytes) of `n` sides, made with the maker at
  // S + D; fill(g, w, b) has the maker's calls, words and bytes
  function rounds(R, c, F, m, t, o, fill) {
    const r = c.r, p = c.A(NEW, null, 0x48);
    F.w(o.ptr, p);
    F.w(0xf8, 4);
    if (p === 0) no(o.stop3);
    const s = r.esi = c.A(0x00817520, p), D = F.at(o.D);
    r.edi = o.sides;
    F.w(0xf8, NONE);
    m.w32(u32(s + 4), 0); m.w16(u32(s + 8), o.sides);
    c.A(0x00818220, D, o.year, t, s);
    F.w(0xf8, 5);
    r.ebp = 4;
    const g = (a, ...x) => c.A(a, D, ...x), w = (a, v) => m.w16(u32(D + a), v), b = (a, v) => m.w8(u32(D + a), v);
    b(0x3e, 0); w(0x20, 4); w(0x22, o.days); b(0x25, 9); w(0x2e, 0); w(0x30, 0); b(0x33, 0); b(0x34, 1); b(0x4d, 0xff); b(0x4e, 0xfe);
    g(0x0080f560, 0, 0, 0);
    fill({
      r, b, g,
      begin: (id, time) => { g(0x00815700, id); if (time) g(0x00811a50, 0x4b0, 1, 0, o.year, 6); },
      days: (...x) => c.A(0x00811f10, null, D, ...x, NONE),
      day: id => g(0x00811e10, id, NONE, NONE, NONE),
      teams: (x, y, z) => { w(0x26, x); w(0x28, y); w(0x2a, z); },
      from: (...x) => g(0x008120b0, ...x),
      pair: (...x) => g(0x00812140, ...x),
      money: (...x) => g(0x0080f5b0, ...x),
      end: () => g(0x008183b0),
    });
    F.w(0xf8, NONE);
    m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE);
    g(0x00804210);
    return s;
  }
  for (const [a, handler, o, fill] of [
    [0x008a7ea0, 0x00a857c8, { rows: [[0, 0, 5, 6], [0, 0, 5, 6], [4, 4, 5, 6]], args: [0x18, 0x1c, 0x20], n: 4, ptr: 0x24, year: 0x7d0, key: 0x28, id: 0x11,
      D: 0x34, sides: 8, days: 0x23, stop: 0x008a7f2f, stop2: 0x008a7f8b, stop3: 0x008a815b }, q => {
      q.begin(0x11, true);
      q.days(0x11, 0, 1, 2, 3);
      q.teams(8, 4, 8);
      q.from(0, 0x4c, 0); q.from(1, 0x4d, 1);
      q.r.edi = 2;
      q.from(2, 0x4c, 1); q.from(3, 0x4d, 0); q.from(4, 0x4e, 0); q.from(5, 0x4f, 1); q.from(6, 0x4e, 1); q.from(7, 0x4f, 0);
      q.money(0, 0, 3, 0); q.money(1, 4, NONE, NONE);
      q.end();
      q.begin(0x12);
      q.days(0x12, 0, 1);
      q.teams(4, 2, 0);
      q.pair(0, 0, 2); q.pair(1, 1, 3);
      q.money(0, 0, 1, 0); q.money(1, 2, 3, 2);
      q.b(0x4d, 3); q.b(0x4e, 2);
      q.end();
      q.begin(0x13);
      q.day(0x13);
      q.teams(2, 1, 0);
      q.money(0, 2, NONE, NONE); q.money(1, 3, NONE, NONE);
      q.b(0x4d, 0xfe); q.b(0x4e, 0xfe);
      q.end();
      q.begin(0x14);
      q.day(0x14);
      q.money(0, 0, NONE, NONE); q.money(1, 1, NONE, NONE);
      q.end();
    }],
    [0x008b1430, 0x00a85edf, { rows: [[0, 0, 6, 7], [5, 5, 6, 7], [0, 0, 6, 7]], args: [0x18, 0x20, 0x1c], n: 8, ptr: 0xb4, year: 0x7ce, key: 0xb8, id: 7,
      D: 0x24, sides: 0x10, days: 0x403, stop: 0x008b14bf, stop2: 0x008b151e, stop3: 0x008b1700 }, q => {
      q.begin(7, true);
      q.days(7, 0, 1, 2, 3, 4, 5, 6, 7);
      q.teams(0x10, 8, 0x10);
      q.from(0, 0x4c, 0); q.from(1, 0x4d, 1);
      q.r.edi = 2;
      q.from(2, 0x4c, 1); q.from(3, 0x4d, 0); q.from(4, 0x4e, 0); q.from(5, 0x4f, 1); q.from(6, 0x4e, 1); q.from(7, 0x4f, 0);
      q.from(8, 0x50, 0); q.from(9, 0x51, 1); q.from(0xa, 0x50, 1); q.from(0xb, 0x51, 0); q.from(0xc, 0x52, 0); q.from(0xd, 0x53, 1); q.from(0xe, 0x52, 1); q.from(0xf, 0x53, 0);
      q.money(0, 0, 4, 0); q.money(1, 5, NONE, NONE);
      q.end();
      q.begin(0x11, true);
      q.days(0x11, 0, 1, 2, 3);
      q.teams(8, 4, 0);
      q.pair(0, 0, 3); q.pair(1, 1, 2); q.pair(2, 4, 7); q.pair(3, 5, 6);
      q.money(0, 0, 3, 0); q.money(1, 4, NONE, NONE);
      q.end();
      q.begin(0x12, true);
      q.days(0x12, 0, 1);
      q.teams(4, 2, 0);
      q.pair(0, 0, 3);
      q.r.ebp = 1;
      q.pair(1, 1, 2);
      q.b(0x4d, 4); q.b(0x4e, 3);
      q.money(0, 0, 1, 0); q.money(1, 2, 3, 2);
      q.end();
      q.begin(0x13, true);
      q.day(0x13);
      q.teams(2, 1, 0);
      q.pair(0, 0, 3); q.pair(1, 1, 2);
      q.b(0x4d, 0xfe); q.b(0x4e, 0xfe);
      q.money(0, 2, NONE, NONE); q.money(1, 3, NONE, NONE);
      q.end();
      q.begin(0x14, true);
      q.day(0x14);
      q.b(0x34, 1);
      q.teams(2, 1, 0);
      q.pair(0, 0, 1);
      q.money(0, 0, NONE, NONE); q.money(1, 1, NONE, NONE);
      q.end();
    }]]) {
    def(a, 2, 'u32', (R, t, part) => {
      const m = R.m, E = R.sp, S = u32(E - 0xfc), F = frame(m, S), done = seh(R, E, handler);
      t = u32(t);
      try {
        save(R, u32(E - 0xec), 'ebx', 'ebp', 'esi', 'edi');
        const c = caller(R, S, regs(R, { ebx: 0, ebp: t }));
        if (u8(part) === 0) return groups(R, c, F, m, t, o);
        if (u8(part) === 1) return rounds(R, c, F, m, t, o, fill);
        h('none');                                                            // untested
        return 0;
      } finally { done(); }
    });
  }

  // ---- the end of the build -----------------------------------------------------------------------------------

  // 0041acf0 (cdecl; what of it to do, all of it): the commands of a text
  // file, one after another (0041abd0) until its end; al 0 when there is none
  def(0x0041acf0, 2, 'u32', (R, _, what, all) => {
    const m = R.m, E = R.sp, S = u32(E - 0x450), F = frame(m, S), done = seh(R, E, 0x00a41bc1);
    try {
      save(R, u32(E - 0x44c), 'esi');
      const r = regs(R), c = caller(R, S, r);
      c.A(0x00981770, F.at(0x20), 0x00aceda0);
      F.w(0x44c, 0);
      c.A(0x009800e0, F.at(4), 0x00eee4cc);
      F.w(0x10, 0x00ab60ac);
      c.A(0x00401090, F.at(0x10), 0x00aced9c);
      F.b(0x44c, 2);
      const f = r.esi = c.A(0x009891b0, null, F.at(4), F.at(0x20), F.at(0x10), 0x00aced98);
      F.b(0x44c, 1);
      if (f === 0) {
        h('ad7b');                                                            // untested
        F.b(0x44c, 0);
        return lo(c.A(0x0097f700, F.at(4)), 0);
      }
      save(R, S, 'ebp', 'edi');
      r.ebp = u32(all); r.edi = u32(what);
      c.esp = u32(S - 8);
      do r.eax = F.at(0x5c); while (c.a(0x0041abd0, null, f, what, all) !== 0);
      c.A(0x00a4016a, null, f);
      F.b(0x44c, 0);
      return lo(c.A(0x0097f700, F.at(4)), 1);
    } finally { done(); }
  });
  // 0041abd0 (eax: room for a line; a file, what of it to do, all of it): the
  // next command; al 0 at the end of the file
  def(0x0041abd0, 3, 'u32', (R, _, f) => {
    const E = R.sp, line = eaxIn(R);
    save(R, u32(E - 0x64), 'esi', 'edi');
    const r = regs(R, { esi: line }), c = caller(R, u32(E - 0x6c), r);
    const p = c.A(PART, null, R.m.u8(0x00d0d309));
    r.edi = p;
    c.esp = u32(E - 0x70);                                  // (its argument is still there)
    if (c.a(0x0041a3a0, null, f, line) !== 0) no(0x0041abfe);
    return r.eax;
  });
  // 0041a3a0 (cdecl; a file, where to): the next word of it; al 0 for none
  def(0x0041a3a0, 2, 'u32', (R, _, f, to) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    if (u32(f) === 0) { h('a3ac'); return lo(eaxIn(R), 0); }                  // untested
    save(R, u32(E - 8), 'ebx');
    if (caller(R, u32(E - 0xc), regs(R, { esi: 0, edi: u32(f) })).a(0x00a40158, null, f) !== 0xff) no(0x0041a3c3);
    R.m.w8(u32(to), 0);
    return 0;
  });
  // 0045eb90 (thiscall on where a list is; whether one goes in, an order; ret
  // 8): a new list of the same things; 00493450: a list filled so
  def(0x0045eb90, 2, 'u32', (R, t, test, order) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const p = r.esi = empty(c, m, 0x00ae4614, 0x0045ebd0, true);
    c.A(0x00493450, p, m.u32(t), test, order);
    return p;
  });
  def(0x00493450, 3, 'u32', (R, t, from, test, order) => {
    const m = R.m, E = R.sp, n = () => m.i32(u32(from + 8));
    t = u32(t); from = u32(from); test = u32(test); order = u32(order);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0xc), r);
    c.X(t, 0x18, 1, 1);
    r.esi = from; r.edi = 0;
    r.eax = u32(n());
    if (n() > 0) {
      save(R, u32(E - 0xc), 'ebx');
      const ebx = r.ebx;
      c.esp = u32(E - 0x10);
      for (let i = 0; i < n(); r.edi = ++i) {
        const x = r.ebx = c.X(from, 0x1c, i);
        if (test !== 0) {
          h('3482');                                                          // untested
          if (c.a(test, null, m.u32(x)) === 0) continue;
        }
        c.X(t, 4, m.u32(x));
      }
      r.eax = u32(n());
      r.ebx = ebx;
      c.esp = u32(E - 0xc);
    } else h('34a2');                                                         // untested
    if (order !== 0) {
      h('34aa');                                                              // untested
      r.eax = m.u32(u32(t + 4));
      if (r.eax !== 0 && m.i32(u32(t + 8)) >= 2) c.A(QSORT, null, r.eax, m.u32(u32(t + 8)), 4, order);
    }
    return r.eax;
  });
  // 006a3e70 (thiscall on the short lists; whether they are filled; ret 4):
  // laid out for every club, and the list of the lists by reputation (+0x68)
  def(0x006a3e70, 1, 'u32', (R, t, fill) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(PART, null, m.u8(0x00d0d309));
    m.w8(u32(t + 0x59), fill);
    c.A(0x0067d5e0, t, 1);
    if (m.u8(u32(t + 0x59)) !== 0) c.A(0x006a36b0, t);
    const L = m.u32(u32(t + 0x64));
    m.w8(u32(t + 0x58), 1);
    if (m.u32(u32(m.u32(L) + 8)) === 0) { h('3efa'); return 0; }              // untested
    const p = c.A(0x0045eb90, L, 0, 0);
    m.w32(u32(t + 0x68), p);
    if (p === 0) no(0x006a3ec1);                                              // an error report
    c.A(0x0067d560, p, 0, u32(m.u32(u32(p + 8)) - 1));
    return m.u32(u32(t + 0x68));
  });
  // 00755870 (thiscall on a club): al 0 for a few by their number
  def(0x00755870, 0, 'u32', (R, t) => {
    const E = R.sp, k = figures().kept;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    if (i32(c.X(t, 8)) === k[0]) { h('58b0'); return lo(r.eax, 0); }
    const v = i32(c.X(t, 8));
    const out = v > k[1] ? v === k[7] : v >= k[2] || (v <= k[3] && v >= k[4]) || (v <= k[3] && v >= k[5] && v <= k[6]);
    if (out) h('58b0');
    return lo(r.eax, out ? 0 : 1);
  });
  // 006a2820 (thiscall; a club's place, its team, whether a second time; ret
  // 0xc): its entry of the short lists filled (0069de10); one that cannot be:
  // emptied
  def(0x006a2820, 3, 'none', (R, t, i, team, again) => {
    const m = R.m, E = R.sp, n = m.i32(u32(t + 0x54));
    t = u32(t);
    save(R, E, 'esi');
    if (n < 0 || i32(i) >= n) no(0x006a283b);
    const e = u32(m.u32(u32(t + 0x50)) + 20 * i32(i));
    if (m.u8(e) === 0xff) { h('2895'); return 0; }                            // untested
    if (m.u8(u32(e + 1)) === 0) { h('2895b'); return 0; }                     // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: e }));
    if (c.a(0x0069de10, t, e, team, u8(again) !== 0 ? 0x43 : 0xa3, NONE) !== 0) return c.r.eax;
    h('2870');                                                                // untested
    const p = m.u32(u32(e + 4));
    m.w32(u32(e + 8), NONE); m.w8(e, 0xff);
    if (p !== 0) c.A(FREE, null, p);
    m.w32(u32(e + 4), 0); m.w8(u32(e + 1), 0);
    return c.r.eax;
  });
  // 006a36b0 (thiscall): an entry of 0x14 bytes for each club: how many places
  // its two short lists have (+0, +1: 39, 21, 11 or 5 and 4, by how good it
  // and its team are) and the block of them (+4, 0x28 bytes each); then all
  // of them filled, twice
  def(0x006a36b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x60), F = frame(m, S);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a6b6f0);
    try {
      const r = regs(R, { ebp: u32(E - 4) }), c = caller(R, S, r);
      saveReg(R, u32(S + 0xc), 'ebx');
      m.w32(u32(S + 8), u32(E - 4));
      saveReg(R, u32(S + 4), 'esi'); saveReg(R, S, 'edi');
      r.esi = t;
      const part = r.edi = c.A(PART, null, m.u8(0x00d0d309)), L = () => m.u32(m.u32(u32(t + 0x64)));
      F.w(0x34, part);
      if (m.u32(u32(t + 0x64)) === 0) { h('3e50'); return 0; }                // untested
      const n = () => m.i32(u32(t + 0x54));
      m.w32(u32(t + 0x54), m.u32(u32(L() + 8)));
      c.A(0x0097cd70, F.at(0x20), 0x00ab6849);
      F.w(0x5c, 0);
      c.A(0x00437d30, part, 3, F.at(0x20), 0, 0x64);
      F.w(0x5c, NONE);
      c.A(0x0097acb0, F.at(0x20));
      const block = (size, stop) => { const p = c.A(MALLOC, null, size); if (p === 0) no(stop); return p; };
      r.edi = u32(n() * 20);
      m.w32(u32(t + 0x50), block(r.edi, 0x006a374d));
      F.b(0x18, 0);
      const e = i => u32(m.u32(u32(t + 0x50)) + 20 * i);
      const nothing = i => { m.w32(u32(e(i) + 8), NONE); m.w8(e(i), 0xff); m.w32(u32(e(i) + 4), 0); m.w8(u32(e(i) + 1), 0); };
      const sizes = (i, a, b) => { m.w8(e(i), a); m.w8(u32(e(i) + 1), b); };
      const places = (i, stop) => { r.ebp = u32(m.i8(u32(e(i) + 1)) * 0x28); m.w32(u32(e(i) + 4), block(r.ebp, stop)); };
      // by the club's reputation and its team's and league's points: `least`
      // of the team's needed; more than the double at `than`: `big`, else `small`
      const byPoints = (i, x, y, least, than, big, small, stop) => {
        m.w32(u32(e(i) + 8), m.u32(u32(x + 8)));
        const of = m.i16(u32(m.u32(u32(y + 0x30)) + 0x60));
        if (least === 0x10) F.s(0x30, of); else r.ebx = lo16(x, of);
        const pts = i16(c.A(0x0074fe00, y)) - least;
        if (least === 0x10) F.w(0x20, pts); else F.w(0x30, pts);
        F.w(0x30, of);
        w64(m, F.at(0x20), pts * f64(m, 0x00adb640) + of * f64(m, 0x00adb640));
        for (const k of [0, 1]) {
          const v = i16(c.A(0x00754570, x));
          F.w(0x30, v);
          m.w8(u32(e(i) + k), v * f64(m, F.at(0x20)) > f64(m, than) ? big : small);
        }
        places(i, stop);
      };
      const layout = (i, x, y) => {
        const land = () => m.u32(u32(x + 0x9c)), own = () => m.u32(u32(y + 0x30));
        r.edi = u32(20 * i);
        m.w8(u32(e(i) + 0xc), 3);
        if (y === 0) { h('37f8'); nothing(i); }                               // untested
        if (c.a(0x00755870, x) === 0) { h('3824'); return nothing(i); }
        if (y === 0) { h('3cb6'); return nothing(i); }                        // untested
        if (own() !== 0 && c.x(own(), 0x1c, 1) !== 0 && land() !== 0) {
          const id = r.ebx = m.u32(u32(x + 8));
          m.w32(u32(e(i) + 8), id);
          sizes(i, 0x27, 0x27);
          return places(i, 0x006a38b1);
        }
        if (own() !== 0 && i16(c.A(0x0074fe00, y)) > 0x10) return byPoints(i, x, y, 0x10, 0x00bfe3a8, 0x27, 0x15, 0x006a39b2);
        if (land() !== 0 && c.A(0x0074d2f0, y) !== 0 && own() !== 0 && i16(c.A(0x0074fe00, y)) > 0xa) return byPoints(i, x, y, 0xa, 0x00bfcd08, 0x15, 0xb, 0x006a3ad1);
        if (c.A(0x0074d2f0, y) !== 0 && land() !== 0 && own() !== 0 && c.x(own(), 0x1c, 1) === 0 && m.i16(u32(y + 0x48)) > 0x1770) {
          m.w32(u32(e(i) + 8), m.u32(u32(x + 8)));
          sizes(i, 5, 4);
          return places(i, 0x006a3b54);
        }
        if (c.A(0x0074d2f0, y) === 0 || land() === 0) return nothing(i);
        if (c.X(c.A(0x0074d2f0, y), 0x20, 1) === 0 || own() === 0) return nothing(i);
        const q = c.X(c.A(0x0074d2f0, y), 0x20, 1);
        if (q === 0 || m.u32(u32(q + 0xc)) === 0 || m.u8(u32(q + 0x14)) === 0 || m.u32(u32(q + 0x28)) === 0) return nothing(i);
        F.b(0x13, m.u8(u32(m.u32(u32(q + 0x28)) + 6)));
        r.ebp = own();
        if (i8(c.X(r.ebp, 0x60)) !== F.sb(0x13) + 1) return nothing(i);
        h('3c24');                                                            // untested
        r.ebx = m.u32(u32(x + 8));
        m.w32(u32(e(i) + 8), r.ebx);
        sizes(i, 0xb, 0xb);
        return places(i, 0x006a3c5d);
      };
      do {
        F.w(0x14, 0);
        for (let i = 0; i < n(); F.w(0x14, ++i)) {
          if (i >= m.i32(u32(L() + 8))) no(0x006a37b9);
          const x = r.ebx = c.X(L(), 0x24, i), first = () => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0);
          F.w(0x1c, x);
          if (x === 0) no(0x006a37bf);
          const y = r.ebp = first();
          if (i32(c.X(x, 8)) !== 0x29b) c.X(x, 8);
          else h('37cd');
          if (F.ub(0x18) === 0) layout(i, x, y);
          const b = r.edi = m.u32(u32(e(i) + 4)), k = m.u8(u32(e(i) + 1));
          if (b !== 0 && k !== 0) {
            if (F.ub(0x18) === 0) {
              for (let j = 0; j < i8(k); j++) {
                const p = u32(b + 0x28 * j);
                m.w8(p, 1); m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); m.w32(u32(p + 0xc), 0); m.w16(u32(p + 0x10), 0xffff);
                for (const o of [0x14, 0x18, 0x1c, 0x20]) m.w32(u32(p + o), NONE);
                m.w8(u32(p + 0x24), 0); m.w8(u32(p + 0x27), 0);
              }
              if (i8(k) > 0) { r.edi = NONE; r.ebx = 0; r.ebp = u32(i8(k)); }
            }
            const team = first();
            r.ebx = i;
            c.A(0x006a2820, t, i, team, F.d(0x18));
          }
          r.ebx = i;
          if (i % 0x32 === 0 || i === n() - 1) {
            const q = r.edi = u32(Math.trunc(i32(Math.imul(Math.imul(F.sb(0x18), n()) + i, 0x64)) / i32(2 * n())));
            c.A(0x0097ef40, F.at(0x38), q);
            r.ebp = 0x00ab53f8;
            F.w(0x38, 0x00ab53f8);
            F.w(0x5c, 1);
            c.A(0x0097bdb0, F.at(0x38), 0x00bfe388);
            c.A(0x0097cd70, F.at(0x44), 0x00ab6849);
            F.b(0x5c, 2);
            c.A(0x00437d30, F.d(0x34), 3, F.at(0x44), q, 0x64);
            F.b(0x5c, 1);
            c.A(0x0097acb0, F.at(0x44));
            F.w(0x38, 0x00ab53f8);
            F.w(0x5c, 3);
            c.A(0x009c58d0, F.at(0x38));
            F.w(0x5c, NONE);
            c.A(0x0097acb0, F.at(0x38));
          }
        }
        F.b(0x18, F.ub(0x18) + 1);
      } while (F.sb(0x18) < 2);
      return lo(n(), 2);
    } finally { done(); }
  });
  // 00677410 (thiscall; a club's entry; ret 4): what its places are for: a
  // word of flags (+2) and more for each, by how many there are (+1) and, of
  // 39, by the club's way of playing (+0xc)
  def(0x00677410, 1, 'u32', (R, _, rec) => {
    const m = R.m, E = R.sp, k = m.u8(u32(u32(rec) + 1));
    rec = u32(rec);
    if (k === 0) { h('7fcb'); return rec; }                                   // untested
    save(R, E, 'ebx');
    if (k !== 4 && k !== 0xb) save(R, u32(E - 4), 'esi');
    if (k === 0x27) save(R, u32(E - 8), 'ebp', 'edi');
    if (![4, 0xb, 0x15, 0x27].includes(k)) { h('7fc9'); return rec; }         // untested
    const f = figures().flags, way = u32(m.i8(u32(rec + 0xc)) - 1);
    const { out, eax } = k !== 0x27 ? f[k] : way > 8 ? f.other : f.kinds[way];
    if (k === 0x27) h('way:' + (way > 8 ? 'other' : way));
    const b = m.u32(u32(rec + 4));
    for (const [o, size, v] of out) if (size === 2) m.w16(u32(b + o), v); else m.w8(u32(b + o), v);
    return eax === REC ? rec : b;
  });

  const api = { PORTS: P, SPEC, HIT, setExe };
  if (node) module.exports = api;
  else root.CMGameNewN6 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
