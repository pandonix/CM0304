// W2-S08: what save 2007-205's month still stops at behind the matches
// played in full, ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-day.md, section 60).
//
// What is here, in the order of the file: a player who gives up the game; one
// who leaves his club for another; a club's own offers of a loan or a sale;
// a club's month's money; the draws of a cup round; cards and bans; what a
// round's draw tells the news; reputations and news after a match; the
// results kept in the season's files; fixtures moved to another day;
// contracts seen and forgotten; the rounds of a stage told to the news; a
// manager who leaves his club; one of the staff made into another; more news;
// small ones.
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
  const { imm, imms } = node ? require('./game-mem.js') : root.CMGameMem;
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

  // the branches taken (labels; read by src/test/game-day-s08.test.js)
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

  // ---- a player of the regeneration gives up (00660d00) ------------------------------------

  const cast50 = 0x00722050, SAME = 0x007ce5c0;
  // the parts of the game by their number (009824d0)
  for (const [a, b] of [[0x004d1b50, 0x00d0d310], [0x00435290, 0x00d0d31c], [0x0065df90, 0x00d0d31f]]) {
    def(a, 0, 'u32', R => caller(R, R.sp, regs(R)).A(PART, null, R.m.u8(b)));
  }
  def(0x007f84d0, 0, 'u32', R => {
    const m = R.m, a = caller(R, R.sp, regs(R)).A(PART, null, m.u8(0x00d0d30c));
    return C(R, R.sp, regs(R, { eax: a }), 0x007ce650, m.u32(u32(a + 8)));
  });
  // two that do nothing for somebody but go on (jumps)
  for (const [a, to, none] of [[0x00691ea0, 0x00685840, 0x00691ea8], [0x007cce10, 0x007cc1e0, 0x007cce18]]) {
    def(a, 1, 'none', (R, t, p) => { if (u32(p) === 0) no(none); C(R, R.sp, regs(R, { eax: u32(p) }), to, t, p); });
  }
  def(0x006b6160, 1, 'none', (R, t, p) => { if (u32(p) === 0) no(0x006b6168); });
  // 00660d00 (thiscall on the regeneration manager; a player, a mark; ret 8)
  def(0x00660d00, 2, 'u8', (R, t, p, mark) => {
    const m = R.m, E = R.sp, S = u32(E - 0x7c);
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a6a2eb);
    try {
      const w = (o, v) => m.w32(u32(E - o), v), st = v => m.w8(u32(E - 4), v);
      w(0x6c, 0); w(0x68, t);
      const r = regs(R), c = caller(R, u32(E - 0x6c), r);
      if (c.A(PART, null, m.u8(0x00d0d317)) === 0) no(0x00660d37);
      save(R, u32(E - 0x6c), 'ebp');
      r.ebp = p;
      c.esp = u32(E - 0x70);
      if (p === 0) no(0x00660d53);
      if (c.x(p, 0x138) === 0) no(0x00660d53);
      save(R, u32(E - 0x70), 'esi');
      c.esp = u32(E - 0x74);
      const s = r.esi = c.A(0x00722030, p);
      if (s === 0) no(0x00660d84);
      save(R, u32(E - 0x74), 'edi');
      c.esp = u32(E - 0x78);
      const him = () => vb(m, s, 4), pl = r.edi = c.A(cast50, him());
      if (pl === 0) no(0x00660daf);
      const a = c.X(vb(m, pl, 4), 0x1d4);
      if (a !== 0) c.A(0x007997d0, a, vb(m, pl, 4), u32(a + 8));
      const b = c.X(pl, 0x80);
      if (b !== 0) c.A(0x0071ebe0, b);
      save(R, u32(E - 0x78), 'ebx');
      c.esp = S;
      const age = c.x(p, 0x9c);
      r.ebx = lo(r.ebx, age);
      c.X(p, 0x88);
      if (c.A(0x00722010, p) === 0 && age !== 1) no(0x00660e31);
      const club = c.X(p, 0x90);
      w(0x64, club);
      if (club !== 0) c.X(p, 0xe4, club);
      const msg = u32(E - 0x30);
      c.A(0x0097f4b0, msg, 0);
      w(4, 0);
      c.A(0x0072c4d0, CLUBS, p, msg, 0);
      c.A(0x00982380, t, 1, msg);
      const plays = c.A(0x00722010, him());
      m.w8(u32(E + 4), plays !== 0 ? 1 : 0);
      c.A(0x00691ea0, c.under([s], () => c.A(0x004d1b50, null)), s);
      // a list of each part he may stand in
      for (const [who, part, to] of [[cast50, 0x00609100, 0x0060d000], [cast50, 0x007caf70, 0x007cce10], [cast50, 0x007f84d0, 0x007faa10],
        [cast50, 0x006a6000, 0x006a70b0], [cast50, 0x005d5fd0, 0x005d63c0], [cast50, 0x0066ddd0, 0x0066f0f0], [SAME, 0x0065df90, 0x006b6160],
        [SAME, 0x00435290, 0x005ed580], [SAME, 0x00785590, 0x00785930]]) {
        const x = c.A(who, him());
        c.A(to, c.under([x], () => c.A(part, null)), x);
      }
      if (m.u8(u32(E + 4)) !== 0) {
        // he played: somebody new (0x100 bytes) takes his number
        h('1096');
        c.A(c.a(0x00722530, null, c.X(him(), 0x9c)) !== 0 ? 0x0075f900 : 0x0075fb70, s);
        const q = c.A(0x00722070, him());
        if (q === 0) { h('10ff'); m.w8(u32(E + 4), 0); m.w8(u32(E - 0x6c), 0); }   // untested
        else {
          r.edi = u32(q + 0xa0);
          m.w8(u32(E + 4), c.X(u32(q + 0xa0), 0xc0));
          m.w8(u32(E - 0x6c), c.X(u32(q + 0xa0), 0xc4));
        }
        r.ebx = t; r.edi = u32(t + 0xf0);
        c.A(0x0065ee50, u32(t + 0xf0));
        if (m.u8(u32(E + 4)) === 0) {
          // the first part of the pitch there are fewer for now than before
          h('1128');
          const row = [[0x38, 0x10], [0x48, 0x14], [0x40, 0x12], [8, 2], [0x28, 0xc], [0x30, 0xe], [0x20, 0xa], [0x10, 6], [0x18, 8], [0x50, 4], [0x58, 0x18]]
            .find(([k]) => m.i32(u32(t + 0xf0 + k)) < m.i32(u32(t + 0x90 + k)));
          m.w8(u32(E + 4), row ? row[1] : 2);
        }
        const o = c.A(0x0071d440, null, 0x100);
        w(0x68, o);
        st(1);
        const n = r.edi = o !== 0 ? c.A(0x00791550, o, 1) : 0;
        st(0);
        if (n === 0) { h('1255'); st(NONE); c.A(0x0097f180, msg); return lo(r.eax, 0); }   // untested
        c.X(vb(m, n, 8), 4, s);
        c.X(vb(m, n, 4), 0x1e8, m.u32(u32(E + 4)));
        c.X(vb(m, n, 4), 0x1e0, m.u32(u32(E - 0x6c)));
        r.edi = vb(m, n, 4);
        c.A(0x0072e590, CLUBS, r.edi, m.u32(u32(him() + 8)));
      } else {
      const x = c.A(SAME, him());
      c.A(0x006556e0, c.under([x], () => c.A(0x00653fe0, null)), x);
      c.A(0x0075fb70, s);
      // his two names
      const text = (to, slot, none) => {
        if (c.X(him(), slot, 0) === 0) no(none);
        c.A(0x0097ac50, u32(E - to), u32(c.X(him(), slot, 0) + 0xc));
      };
      text(0x54, 0x30, 0x00661340);
      w(4, 4);
      text(0x60, 0x34, 0x006613b7);
      w(4, 7);
      const n = r.edi = c.A(0x0071d440, null, 0x38);
      w(-4, n);
      st(8);
      if (n === 0) no(0x0066142f);
      const born = c.under([u32(E - 0x54), u32(E - 0x60)], () => c.X(p, 8));
      const o = c.A(0x00796da0, n, born, u32(E - 0x54), u32(E - 0x60));
      m.w8(u32(o + 0x34), age);
      st(7);
      c.A(0x0072e590, CLUBS, o, m.u32(u32(p + 8)));
      st(4); c.A(0x0097acb0, u32(E - 0x60));
      st(0); c.A(0x0097acb0, u32(E - 0x54));
      }
      r.ebx = t;
      c.A(0x006d2bb0, s);
      c.A(0x006d3580, c.under([p], () => c.A(0x006c2d60, null)), p);
      r.edi = club;
      if (club !== 0 && c.A(0x0074d2e0, club) !== 0) {
        const nat = m.u32(u32(c.A(0x0074d2e0, club) + 0xd0));
        if (nat !== 0) c.X(nat, 0xa4);
      }
      if ((mark & 0xff) === 0) {
        // his record for the day he may come back
        const e = r.edi = c.A(0x0065ede0, c.A(NEW, null, 0x24));
        const id = m.u32(u32(c.X(c.A(0x007220f0, him()), 0x80) + 8));
        w(-4, id);
        c.X(u32(t + 0x6c), 4, id);
        let kind = 0;
        m.w8(u32(E + 8), 0);
        if (c.x(p, 0x138) !== 0) m.w8(u32(E + 8), kind = 2);
        if (c.x(p, 0x13c) !== 0) m.w8(u32(E + 8), kind |= 1);
        m.w32(e, m.u32(u32(him() + 8)));
        m.w32(u32(e + 4), club !== 0 ? m.u32(u32(club + 8)) : NONE);
        if (c.X(him(), 0x60) === 0) no(0x00661582);
        m.w32(u32(e + 8), m.u32(u32(c.X(him(), 0x60) + 8)));
        if (c.X(him(), 0x64) !== 0) no(0x0066159d);
        m.w32(u32(e + 0xc), NONE);
        m.w32(u32(e + 0x20), m.u32(u32(E + 4)));
        m.w8(u32(e + 0x10), kind);
        if (c.x(p, 0x138) === 0) no(0x006615ee);
        m.w16(u32(e + 0x1c), c.X(c.A(0x007220f0, p), 8));
        c.A(0x00660140, t, p, e);
        const list = r.esi = u32(t + 0x2c);
        c.X(list, 4, e);
        const arr = m.u32(u32(list + 4));
        if (arr !== 0) {
          const k = m.i16(u32(list + 8));
          r.esi = lo16(list, k);
          if (k >= 2) c.A(QSORT, null, arr, k, 4, 0x0065ecc0);
        }
      }
      w(4, NONE);
      c.A(0x0097f180, msg);
      return 1;
    } finally { done(); }
  });
  // 0060d000 (thiscall on the staff's records; a player; ret 4)
  def(0x0060d000, 1, 'none', (R, t, p) => {
    const E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'esi', 'edi');
    if (p === 0) no(0x0060d00c);
    const c = caller(R, u32(E - 8), regs(R, { esi: p, edi: t }));
    c.A(0x0060c630, t, p);
    const f = c.A(0x00769100, p);
    if (f !== 0) c.A(0x00609120, R.m.u32(u32(t + 0x18)), u32(f + 0x18));
  });
  // 0060c630 (thiscall; a player; ret 4): his marks taken off, and the
  // entries in two lists that are his
  def(0x0060c630, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi');
    if (p === 0) no(0x0060c63d);
    save(R, u32(E - 0xc), 'ebx', 'edi');
    const r = regs(R, { ebp: t, esi: p }), c = caller(R, u32(E - 0x14), r);
    let b = i8(c.A(0x00769020, p) - 1);
    r.ebx = lo(r.ebx, b);
    m.w8(u32(E - 4), b);
    for (; b >= 0; m.w8(u32(E - 4), --b), r.ebx = lo(r.ebx, b)) c.A(0x007690b0, p, m.u32(u32(E - 4)));
    for (const [n, l] of [[0x24, 0x1c], [0x34, 0x2c]]) {
      const list = u32(t + l);
      let i = m.i32(u32(t + n)) - 1;
      r.ebx = u32(i);
      if (i >= 0) r.edi = list;
      for (; i >= 0; r.ebx = u32(--i)) {
        const x = c.X(list, 0x24, i);
        if (x === 0) continue;
        const id = m.u32(u32(x + 0x14));
        r.esi = i32(id) < 0 ? 0 : person(c, m, id);
        if (r.esi !== c.A(SAME, vb(m, p, 4))) continue;
        h('c6d6:' + l);                                                     // untested for the second
        c.X(list, 0x10, i, 1, 1);
      }
    }
    return 1;
  });
  // 00609120 (thiscall on a list kept in two files; a number; ret 4): that
  // record given up in the file; 007cb240 the same for another list
  for (const [addr, handler, none] of [[0x00609120, 0x00a670c1, 0x0060917b], [0x007cb240, 0x00a7a681, 0x007cb29b]]) {
    def(addr, 1, 'none', (R, t, at0) => {
      const m = R.m, E = R.sp, S = u32(E - 0x468), F = u32(E - 0x448), KEY = u32(E - 0x458), FT = u32(E - 0x484);
      t = u32(t); at0 = u32(at0);
      const done = seh(R, E, handler);
      try {
        save(R, u32(E - 0x458), 'ebx', 'ebp', 'esi', 'edi');
        const r = regs(R, { esi: t }), c = caller(R, S, r);
        c.A(0x00401110, F);
        r.ebx = NONE;
        m.w32(u32(E - 4), 0);
        m.w32(KEY, 0x00becc2c); m.w32(u32(KEY + 4), NONE); m.w32(u32(KEY + 8), NONE);
        r.edi = at0;
        m.w8(u32(E - 4), 1);
        if (m.u32(at0) === NONE) {
          h(hx(none));
          m.w32(KEY, 0x00ab534c); m.w32(F, 0x00ab5384);
          m.w32(u32(E - 4), 2);
          c.A(0x00975390, F);
          return;
        }
        const drop = () => {
          m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 5);
          r.ebp = 0x00ab534c;
          m.w32(FT, 0x00ab60ac);
          m.w32(u32(FT + 4), m.u32(u32(t + 0x88)));
          m.w32(u32(FT + 8), m.u32(u32(t + 0x8c)));
          m.w32(u32(E - 0x44c), FT);
          m.w16(u32(FT + 0xc), m.u16(u32(t + 0x90)));
          m.w32(u32(S - 0x20), u32(t + 0xc));
          m.w32(u32(S - 0x24), t);
          const s = R.sp;
          R.sp = u32(S - 0x28);
          try { if ((withRegs(R, r, () => R.call(0x009750a0, F, t, u32(t + 0xc), FT, 5, 1, 0)) & 0xff) === 0) return; } finally { R.sp = s; }
          c.X(u32(t + 0x98), 4, u32(8 * m.u32(at0)));
          if (c.a(0x00975440, F, u32(8 * m.u32(at0))) === 0) return;
          if (c.x(KEY, 8, F) === 0) return;
          const id = r.edi = m.u32(at0);
          m.w32(u32(KEY + 8), NONE);
          if (c.a(0x00975440, F, u32(8 * id)) === 0) return;
          if (c.x(KEY, 4, F) !== 0) c.A(0x00975390, F);
        };
        drop();
        m.w32(KEY, 0x00ab534c);
        m.w32(u32(E - 4), NONE);
        c.A(0x00401170, F);
      } finally { done(); }
    });
  }
  // 007cc1e0 (thiscall on the scouts' records; a player; ret 4): his record
  // out of the file and out of the list
  def(0x007cc1e0, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, u32(E - 0x10), 'ebx', 'esi');
    m.w32(u32(E - 0xc), t);
    if (p === 0) no(0x007cc1f3);
    save(R, u32(E - 0x18), 'edi');
    if (m.u32(u32(p + 0x3c)) === 0) no(0x007cc213);
    const r = regs(R, { ebx: p, esi: t }), c = caller(R, u32(E - 0x1c), r);
    const q = m.u32(u32(p + 0x3c));
    m.w32(u32(E - 0x10), q);
    m.w32(u32(E + 4), m.u32(u32(q + 8)));
    c.A(0x007cb240, m.u32(u32(t + 4)), u32(E + 4));
    const list = r.edi = m.u32(t);
    m.w32(u32(E - 8), 0x00c256c8);
    m.w32(u32(E - 4), u32(E - 0x10));
    if (m.u32(u32(list + 4)) === 0) return;                                 // untested
    save(R, u32(E - 0x1c), 'ebp');
    c.esp = u32(E - 0x20);
    const last = m.i32(u32(list + 8)) - 1;
    r.ebp = u32(last);
    for (let i = 0; i <= last; i++) {
      r.esi = u32(i);
      if (c.x(u32(E - 8), 0, u32(m.u32(u32(list + 4)) + 4 * i)) === 0) continue;
      c.X(m.u32(m.u32(u32(E - 0xc))), 0x10, i, 1, 0);
      m.w32(u32(p + 0x3c), 0);
      return;
    }
  });
  // 007faa10, 005d63c0 (thiscall; a player; ret 4): his entries taken from
  // the list of changes to bans (+0x10); lists with nothing of his
  def(0x007faa10, 1, 'none', (R, t, p) => {
    save(R, R.sp, 'edi');
    if (u32(p) === 0) no(0x007faa19);
    save(R, u32(R.sp - 4), 'esi');
    const m = R.m, E = R.sp, L = u32(t + 0x10);
    let i = u32(m.u16(u32(t + 0x18)) - 1);
    if (i16(i) < 0) return;
    h('aa3b');                                                              // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    const r = regs(R, { ebx: L, edi: p, esi: i }), c = caller(R, u32(E - 0x10), r), SAME = 0x007ce5c0;
    for (; i16(i) >= 0; r.esi = i = u32(i - 1)) {
      const e = r.ebp = c.X(L, 0x24, i);
      if (c.A(SAME, vb(m, p, 4)) === 0) continue;
      r.ebp = m.u32(u32(e + 4));
      if (r.ebp === m.u32(u32(c.A(SAME, vb(m, p, 4)) + 8))) c.X(L, 0x10, i, 1, 1);
    }
  });
  def(0x005d63c0, 1, 'none', (R, t, p) => {
    const m = R.m;
    save(R, R.sp, 'ebx', 'esi');
    if (u32(p) === 0) no(0x005d63cc);
    save(R, u32(R.sp - 8), 'edi');
    for (const [o, a] of [[0xc, 0x005d63f6], [0x10, 0x005d6438], [0x14, 0x005d647a]]) {
      const l = m.u32(u32(t + o));
      if (l !== 0 && i16(m.u16(u32(l + 8)) - 1) >= 0) no(a);
    }
  });
  // 006a70b0 (thiscall on the shirt numbers; a player; ret 4): any left with
  // his club's sides
  def(0x006a70b0, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    save(R, u32(E - 8), 'ebp');
    const r = regs(R, { ebp: p }), c = caller(R, u32(E - 0xc), r);
    if (p === 0 || c.X(vb(m, p, 4), 0x90) === 0) return;
    save(R, u32(E - 0xc), 'ebx', 'esi');
    c.esp = u32(E - 0x14);
    const L = r.esi = c.A(PART, null, m.u8(0x00d0d30d));
    r.ebx = 0;
    m.w32(u32(E - 4), L);
    m.w32(u32(E + 4), 0);
    if (m.i16(u32(L + 0x10)) <= 0) return;                                  // untested
    save(R, u32(E - 0x14), 'edi');
    c.esp = u32(E - 0x18);
    const reg = () => c.A(PART, null, m.u8(0x00d0d317));
    for (let i = 0; i < m.i16(u32(L + 0x10)); m.w32(u32(E + 4), ++i), r.ebx = u32(i)) {
      r.esi = L;
      const g = r.edi = c.X(u32(L + 8), 0x24, i);
      if (g === 0) continue;
      for (let k = 0; ; k++) {
        r.ebx = u32(k); r.esi = L;
        const x = reg(), e = x !== 0 ? c.A(0x006a6370, x, g, 0) : 0;
        if (k >= (e !== 0 ? i16(c.A(0x00985730, e)) : 0)) break;
        const y = reg(), f = y !== 0 ? c.A(0x006a6370, y, g, 0) : 0, side = f !== 0 ? c.A(0x0041bc30, f, k) : 0;
        if (side === 0) continue;
        r.esi = side;
        const num = c.a(0x008c4fc0, side, m.u32(u32(vb(m, p, 4) + 8)));
        m.w8(u32(E - 8), num);
        if (i8(num) >= 0) no(0x006a71a0);
      }
    }
  });
  // 0066f0f0 (thiscall on the transfer lists; a player; ret 4): off the
  // lists of every division
  def(0x0066f0f0, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    save(R, u32(E - 0xc), 'ebp', 'esi');
    const r = regs(R), c = caller(R, u32(E - 0x14), r);
    const L = r.ebp = c.A(PART, null, m.u8(0x00d0d30d));
    m.w32(u32(E - 4), L);
    m.w32(u32(E - 8), 0);
    if (m.i16(u32(L + 0x10)) <= 0) return;                                  // untested
    r.esi = 0;
    save(R, u32(E - 0x14), 'ebx', 'edi');
    c.esp = u32(E - 0x1c);
    for (let i = 0; i16(i) < m.i16(u32(L + 0x10)); m.w32(u32(E - 8), ++i)) {
      r.esi = u32(i); r.ebp = L;
      const g = r.edi = c.X(u32(L + 8), 0x24, i);
      if (g === 0) continue;
      m.w8(u32(E - 0xc), 0);
      r.ebx = lo(r.ebx, 0);
      for (let k = 0; i8(k) < m.i8(u32(g + 0x78)); m.w8(u32(E - 0xc), ++k), r.ebx = lo(r.ebx, k)) {
        r.ebp = u32(g + 0x70);
        const l = r.esi = c.X(r.ebp, 0x24, m.u32(u32(E - 0xc)));
        if (l !== 0) c.A(0x0078a680, l, c.A(SAME, vb(m, u32(p), 4)));
      }
    }
  });
  // 006d3580 (thiscall on the agreements; a person; ret 4): none of his left
  def(0x006d3580, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'edi');
    const x = caller(R, u32(E - 8), regs(R, { edi: u32(t) })).X(p, 0xfc);
    if (x === 0) return;
    m.w32(u32(x + 0xc), m.u32(u32(x + 4)));
    save(R, u32(E - 8), 'esi');
    if (m.u32(u32(x + 0xc)) !== 0) no(0x006d35a7);
  });
  // 00577890 (thiscall on the news of it; ret 0x1c), 00577720 (a file; ret
  // 4) written out
  def(0x00577890, 7, 'none', (R, t, p, club, kind, a, b, c0, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(u32(t + 0x24), club);
    m.w8(u32(t + 0x28), kind);
    m.w16(u32(t + 0x2a), a); m.w16(u32(t + 0x2c), b);
    m.w32(u32(t + 0x20), p);
    m.w16(u32(t + 0x2e), c0);
    m.w8(u32(t + 0x30), k);
    m.w8(u32(t + 0x31), caller(R, u32(E - 4), regs(R, { esi: t })).x(p, 0x9c));
  });
  def(0x00577720, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 0x20)), s, 0) === 0) return 0; // untested
    if (c.a(0x007388a0, CLUBS, m.u32(u32(t + 0x24)), s, 0, 0) === 0) return 0;   // untested
    if (c.a(0x00974400, s, m.u8(u32(t + 0x28))) === 0) return 0;            // untested
    for (const o of [0x2a, 0x2c, 0x2e]) if (c.a(0x00974410, s, m.u16(u32(t + o))) === 0) return 0;   // untested
    if (c.a(0x00974400, s, m.u8(u32(t + 0x30))) === 0) return 0;            // untested
    return c.a(0x00974400, s, m.u8(u32(t + 0x31))) !== 0 ? 1 : 0;
  });
  // 007c86b0, 007c9780 (a mark): six lists given up
  def(0x007c86b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7a5b8);
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00c24c80);
    m.w32(u32(E - 4), 0);
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x1c), r);
    for (let i = 0; i < 6; i++) {
      const a = r.esi = u32(t + 0xc + 4 * i), x = m.u32(a);
      r.edi = 6 - i;
      if (x !== 0) c.X(x, 0, 1);
      m.w32(a, 0);
    }
    m.w32(t, 0x00ab534c);
    done();
  });
  // an object given up and, with the mark, its memory
  const drops = (addr, body) => def(addr, 1, 'u32', (R, t, mark) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(body, t);
    if ((mark & 1) !== 0) c.A(DELETE, null, t);
    return t;
  });
  drops(0x007c9780, 0x007c86b0);
  // ---- a player leaves his club for another (006d6e40) ----------------------------------------

  // 006bfd90 (cdecl; a person): what a week of his agreement is worth
  def(0x006bfd90, 1, 'u32', (R, _, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    save(R, E, 'esi');
    const r = regs(R, { esi: p }), c = caller(R, u32(E - 4), r);
    if (p === 0) no(0x006bfdc3);
    if (c.A(0x00723c90, p) !== 0 && m.u32(u32(c.A(0x00723c90, p) + 0x30)) !== 0
      && m.u32(u32(m.u32(u32(c.A(0x00723c90, p) + 0x30)) + 0x50)) !== 0) no(0x006bfdc3);
    save(R, u32(E - 4), 'edi');
    c.esp = u32(E - 8);
    const a = r.edi = c.X(p, 0xdc);
    r.esi = 0;
    if (a === 0) return 0;
    const n = i16(c.A(0x00762880, a, DATE, 0));
    return n < 0 || n >= 0xbb8 ? 0 : u32(div(Math.imul(n, m.i32(u32(a + 0x10))), 7));
  });
  // 006d6e40 (thiscall on the agreements; a person, a mark; ret 8)
  def(0x006d6e40, 2, 'none', (R, t, p, mark) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a6db60);
    try {
      save(R, u32(E - 0x6c), 'esi', 'edi');
      m.w32(u32(E - 0x6c), t);
      const r = regs(R, { esi: p }), c = caller(R, u32(E - 0x74), r);
      const club = r.edi = c.A(0x00722d10, p);
      if (club === 0) return;                                               // untested
      save(R, u32(E - 0x74), 'ebx');
      c.esp = u32(E - 0x78);
      c.A(PART, null, m.u8(0x00d0d30a));
      c.esp = u32(E - 0x7c);
      c.A(PART, null, m.u8(0x00d0d312));
      c.esp = u32(E - 0x78);
      const x = r.ebx = c.A(0x007220f0, p);
      if (c.a(0x007225c0, null, c.X(p, 0x9c)) !== 0) return;                // untested
      if (x !== 0) {
        if (c.x(x, 0x68) !== 0 || c.x(x, 0x50, 0, 0) !== 0 || c.x(vb(m, x, 4), 0x154) !== 0) return;   // untested
      }
      save(R, u32(E - 0x78), 'ebp');
      c.esp = u32(E - 0x7c);
      const worth = r.ebp = c.A(0x006bfd90, null, p);
      if (c.A(0x00755ab0, club) !== 0) {
        const boards = r.ebx = c.A(PART, null, m.u8(0x00d0d314));
        if (c.a(0x00613400, boards, p, club, worth, u32(E + 4)) !== 0) no(0x006d6f3f);
        c.A(0x006155a0, boards, p, club);
      }
      const pl = () => c.A(cast50, p);
      const base = () => vb(m, pl(), 4);
      const board = () => c.A(0x00753030, club);
      // how he takes it
      if (pl() !== 0 && i8(c.x(p, 0x174)) < 0xa && c.x(base(), 0x108) === 0 && c.x(base(), 0xcc) === 0
        && (r.ebx = c.A(RAND, RNG, i8(c.x(p, 0x16c))), i32(r.ebx) < i32(c.A(RAND, RNG, 0xa)))) {
        h('70bf');
        c.X(p, 0x1b8, club, 0x32, 0);
        if (board() !== 0) {
          const b = board();
          if (b === 0) no(0x006d70e8);
          c.X(p, 0x1c0, vb(m, b, 4), 0x32, 0);
        }
      } else if (i8(c.x(p, 0x28, 0)) > 0x16 && pl() !== 0 && c.x(base(), 0x108) === 0 && board() !== 0) {
        h('713d');
        const b = board();
        c.X(p, 0x1c0, b !== 0 ? vb(m, b, 4) : 0, 0x19, 0);
      }
      if ((mark & 0xff) !== 0) {                                             // untested
        h('716c');
        const M0 = u32(E - 0x3c);
        c.A(0x006bfb40, M0, p, club, worth);
        m.w32(u32(E - 4), 1);
        c.A(0x0064ffd0, c.under([M0, p, 6, 0], () => c.A(PART, null, m.u8(0x00d0d30e))), M0, p, 6, 0);
        m.w32(u32(E - 4), NONE);
        m.w32(u32(M0 + 0xc), 0x00ab53bc); m.w32(u32(M0 + 4), 0x00ab5e84); m.w32(M0, 0x00ab534c);
      }
      c.A(0x0065cb00, c.A(PART, null, m.u8(0x00d0d326)), p);
      if (c.a(0x00722640, null, c.X(p, 0x9c)) !== 0 && c.A(0x00755ab0, club) !== 0 && c.a(0x00755950, club, 1) !== 0) {   // untested
        h('720d');
        const b = r.ebx = c.A(0x00755ab0, club), y = c.A(0x00722010, p);
        const z = c.under([y], () => c.A(0x00722090, vb(m, b, 4)));
        c.A(0x006759b0, c.under([z, y], () => c.A(0x0066ddd0, null)), z, y);
      }
      r.ebx = t;
      c.A(0x006d3580, t, p);
      c.A(0x006c5e70, t, p, club, worth);
    } finally { done(); }
  });
  // 006c5e70 (thiscall; a person, his club, a sum; ret 0xc): his places at
  // the club given up
  def(0x006c5e70, 3, 'none', (R, t, p, club, sum) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); club = u32(club);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x14), r);
    const scouts = r.ebp = c.A(0x007caf70, null);
    const shirts = c.A(0x006a6000, null);
    m.w32(u32(E - 8), shirts);
    c.A(PART, null, m.u8(0x00d0d30f));
    c.esp = u32(E - 0x18);
    const y = c.A(PART, null, m.u8(0x00d0d31f));
    c.esp = u32(E - 0x14);
    r.esi = p;
    m.w32(u32(E - 4), y);
    const him = () => c.A(0x007220f0, p);
    if (him() !== 0 && c.x(him(), 0x68) !== 0) return;                      // untested
    save(R, u32(E - 0x14), 'edi');
    c.esp = u32(E - 0x18);
    r.edi = club;
    const side = m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
    c.A(0x006c47f0, t, p, 0, side, 0);
    c.A(0x007cda50, scouts, p, 0, NONE, 0, 0, 0, 1, 0, 0);
    c.X(m.u32(u32(club + 0xd0)), 0x58, sum);
    if (him() !== 0) {
      const x = c.under([u32(-10)], him);
      r.ebx = shirts;
      c.A(0x006a6e90, shirts, club, x, u32(-10));
      c.A(0x006a6a40, shirts, club, him());
    }
    c.X(p, 0xf4, club);
    if (c.A(0x007220b0, p) !== 0) {
      h('5f6c');
      const kind = () => c.X(p, 0x9c);
      if ((c.a(0x00722650, null, kind()) !== 0 || c.a(0x00722620, null, kind()) !== 0 || c.a(0x00722600, null, kind()) !== 0)
        && c.a(0x00755950, club, 0) !== 0 && c.A(0x00753030, club) !== 0) {
        h('5fc9');                                                          // untested
        const q = r.ebx = c.A(0x00722090, vb(m, c.A(0x00753030, club), 4));
        if (q !== 0) c.A(0x006b77a0, m.u32(u32(E - 4)), q, c.A(0x007220b0, p));
      }
    }
    r.ebx = m.u32(club);
    const kind = c.under([0, 1, 1], () => c.X(p, 0x9c));
    c.X(club, 0x30, p, kind, 0, 1, 1);
    c.A(0x00756570, club, p);
    const e = c.A(cast50, p);
    r.edi = (R.regs || {}).edi;
    c.esp = u32(E - 0x14);
    if (e === 0) return;
    c.A(0x00769f00, c.under([0], () => c.A(cast50, p)), 0);
    c.A(0x007852e0, c.under([0], () => c.A(cast50, p)), 0);
    c.X(c.A(cast50, p), 0x1b0);
  });
  // 00613400 (thiscall on the boards; a player, his club, a sum, where to;
  // ret 0x10): does his national side matter
  def(0x00613400, 4, 'u8', (R, t, p, club, sum, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); club = u32(club);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: p }), c = caller(R, u32(E - 0x1c), r);
    const x = c.A(cast50, p);
    r.edi = club; r.esi = x;
    m.w32(u32(E - 0xc), c.A(0x00755ab0, club));
    m.w32(u32(E + 8), m.u32(u32(club + 0xb4)));
    const side = m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
    const y = c.X(p, 0xe4, side);
    if (y === 0 || c.a(0x005237f0, y) === 0) no(0x00613464);
    return 0;
  });
  // 006155a0 (thiscall; a person, his club; ret 8), 00613ae0, 00613b20 (a
  // club, two bounds; ret 0xc): the board's mind on it
  for (const [a, to] of [[0x00613ae0, 0x004222b0], [0x00613b20, 0x00422320]]) {
    def(a, 3, 'none', (R, t, club, lower, upper) => {
      const m = R.m;
      if (u32(club) === 0) return;                                          // untested
      const id = m.i32(u32(club + 8));
      if (id < 0 || id > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8))) return;    // untested
      const all = m.u32(u32(t + 8));
      if (all === 0) return;                                                // untested
      const e = u32(Math.imul(id, 0x44) + all);
      if (e === 0) return;                                                  // untested
      caller(R, R.sp, regs(R, { eax: e })).A(to, e, lower, upper);
    });
  }
  def(0x006155a0, 2, 'none', (R, t, p, club) => {
    const E = R.sp;
    t = u32(t); p = u32(p); club = u32(club);
    save(R, E, 'ebx', 'esi');
    if (p === 0) return;                                                    // untested
    save(R, u32(E - 8), 'edi');
    if (club === 0) return;                                                 // untested
    const r = regs(R, { ebx: t, esi: p, edi: club }), c = caller(R, u32(E - 0xc), r);
    if (c.A(0x00753030, club) === 0 || c.A(0x00612b10, t, club) === 0) return;    // untested
    const x = r.esi = c.A(cast50, p);
    if (x === 0) return;
    if (i8(c.x(x, 0x19c)) <= 0xf && c.a(0x00769960, x, club) !== 2 && c.a(0x00769960, x, club) !== 1) return;
    h('55ff');
    c.A(0x00613ae0, t, club, u32(-0x32), 1);
    c.A(0x00613b20, t, club, u32(-0x7d), 1);
  });
  // 0065cb00 (thiscall on the news; a person; ret 4): told to his board and
  // to him
  def(0x0065cb00, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp, M = u32(E - 0x40);
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a69f58);
    try {
      save(R, u32(E - 0x40), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x4c), r);
      c.A(0x00654280, M);
      r.edi = p;
      m.w32(u32(E - 4), 0);
      const club = r.esi = c.X(p, 0x90);
      const today = () => { m.w16(u32(E - 0x36), m.u16(YEAR)); m.w16(u32(E - 0x38), m.u16(0x00d54f9c)); m.w8(u32(E - 0x34), m.u8(0x00d54fa0)); };
      const boss = () => c.A(0x0074f5b0, club, 1);
      if (club !== 0 && boss() !== 0) {
        const who = c.A(SAME, vb(m, boss(), 4));
        if (who !== 0) {
          today();
          m.w8(u32(E - 0x30), 0x40);
          m.w32(u32(E - 0x2c), club);
          m.w32(u32(E - 0x24), p);
          c.A(0x00657b40, t, who, M);
        }
      }
      today();
      m.w8(u32(E - 0x30), 0x3f);
      m.w32(u32(E - 0x2c), club);
      c.A(0x00657b40, t, p, M);
    } finally { done(); }
  });
  // 006ca480 (thiscall on the agreements): the loans with a month less to
  // go; 006c9660 (thiscall on their list; one; ret 4): one over
  def(0x006ca480, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(t + 0x5c), r = regs(R, { ebp: t, edi: L }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 1);
    m.w32(u32(L + 0xc), m.u32(u32(t + 0x60)));
    for (;;) {
      const n = m.u32(u32(L + 0xc));
      if (n === 0) return;
      const x = r.esi = m.u32(n);
      m.w32(u32(L + 0xc), m.u32(u32(n + 4)));
      if (x === 0) return;                                                  // untested
      const id = m.u32(u32(x + 0x10));
      const who = id === NONE ? 0 : person(c, m, id);
      c.A(0x006ca200, t, m.u32(x), m.u32(u32(x + 4)), m.u32(u32(x + 8)), who, 2, 0, m.u8(u32(x + 0xc)) === 1 ? 1 : 0, 0);
      const left = i8(m.u8(u32(x + 0xc)) - 1);
      m.w8(u32(x + 0xc), left);
      if (left < 1) c.A(0x006c9660, L, x);
    }
  });
  def(0x006c9660, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp, d = a => m.u32(u32(a)), w = (a, v) => m.w32(u32(a), v);
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    let n = d(t + 4);
    const same = n => { for (let i = 0; i < 0x14; i += 4) if (d(d(n) + i) !== d(x + i)) return false; return true; };
    while (n !== 0 && !same(n)) n = d(n + 4);
    if (n === 0) no(0x006c9687);
    if (n === d(t + 4)) w(t + 4, d(n + 4)); else w(d(n + 8) + 4, d(n + 4));
    if (n === d(t + 8)) no(0x006c96ab);
    w(d(n + 4) + 8, d(n + 8));
    m.w16(t, m.u16(t) - 1);
    if (n === d(t + 0xc)) no(0x006c96c0);
    const c = caller(R, u32(E - 0x10), regs(R, { ebx: n, ebp: 0 }));
    // (esi and edi: where the comparison ended)
    c.r.esi = c.r.edi = undefined;
    c.A(DELETE, null, d(n));
    c.esp = u32(E - 0x14);
    c.A(DELETE, null, n);
    return 1;
  });
  // 006ca5b0 (thiscall; an offer; ret 4): out of the list of those shown
  def(0x006ca5b0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: o, edi: t }));
    const i = c.A(0x006c7c00, t, o);
    if (i !== NONE) { h('a5c3'); c.X(u32(t + 0x470), 0x10, i, 1, 1); }      // untested
    m.w8(u32(o + 0x10), m.u8(u32(o + 0x10)) & 0xfb);
  });
  // 006557b0: everybody's figures for the press at 0
  def(0x006557b0, 0, 'none', R => {
    const m = R.m, E = R.sp, L = () => m.u32(m.u32(PEOPLE));
    save(R, E, 'ebx', 'esi');
    if (m.i32(u32(L() + 8)) <= 0) return;                                   // untested
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < m.i32(u32(L() + 8)); i++) {
      r.esi = u32(i);
      const p = r.edi = person(c, m, i);
      if (p === 0 || c.A(0x00722010, p) === 0) continue;
      const x = c.A(0x00654f30, c.A(0x00722010, p));
      if (x === 0) continue;
      m.w32(u32(x + 0xe0), 0); m.w32(u32(x + 0xe4), 0);
      m.w8(u32(x + 0xe8), 0); m.w8(u32(x + 0xe9), 0);
    }
  });
  // 0080d610: every club's dates; 007570b0 (thiscall on a club): the ones
  // more than five days old given up
  def(0x0080d610, 0, 'none', R => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const n = m.i32(u32(m.u32(m.u32(CLUBS2)) + 8));
    const r = regs(R, { edi: u32(n) }), c = caller(R, u32(E - 8), r);
    for (let i = 0; i < n; i++) {
      r.esi = u32(i);
      const L = m.u32(CLUBS2), l = m.u32(L);
      if (i < m.i32(u32(L + 0x14))) no(0x0080d63a);
      c.A(0x007570b0, i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : 0);
    }
  });
  def(0x007570b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a76398);
    save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x30), r);
    const d = c.A(0x00995b80, DATE, u32(E - 0x18), 5), day = m.u16(u32(d + 4)), year = m.u16(u32(d + 6));
    r.edi = lo16(r.edi, year);
    m.w32(u32(E - 0x20), DATE_VT); m.w16(u32(E - 0x1c), day); m.w16(u32(E - 0x1a), year);
    let i = i8(m.u8(u32(t + 0x12c)) - 1);
    r.ebx = lo(r.ebx, i);
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 0x18), DATE_VT);
    m.w8(u32(E - 0x24), i);
    if (i > -1) {
      const L = r.esi = u32(t + 0x124);
      save(R, u32(E - 0x30), 'ebp');
      c.esp = u32(E - 0x34);
      for (; i > -1; m.w8(u32(E - 0x24), --i), r.ebx = lo(r.ebx, i)) {
        const k = r.ebp = m.u32(u32(E - 0x24));
        const x = c.X(L, 0x24, k), y = m.u16(u32(x + 6));
        if (y < year || (y === year && m.i16(u32(x + 4)) < i16(day))) c.X(L, 0x10, k, 1, 1);
      }
    }
    done();
  });
  // 00648b90 (thiscall): the news of a cup draw, new
  def(0x00648b90, 0, 'u32', (R, t) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v);
    t = u32(t);
    save(R, R.sp, 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074b770, t);
    w(0, 0x00bf9804); w(4, 0x00bf97f8); w(0x24, 0x00ab534c);
    w(0x2c, 0); w(0x30, 0); w(0x34, 0);
    w(0x20, 0x00ae0f88); w(0x24, 0x00ae0f78); w(0x28, NONE);
    return t;
  });
  // 006b6500 (thiscall; a number, a player; ret 8): one of the three days
  // that are his
  def(0x006b6500, 2, 'u8', (R, t, n, p) => {
    const m = R.m;
    save(R, R.sp, 'ebx', 'ebp', 'esi', 'edi');
    const ten = v => i16(div(v, 10) * 10), a = ten(m.i32(u32(vb(m, u32(p), 4) + 8)) % 0x15e);
    const b = ten((a + 0x78) % 0x15e), d = ten((b + 0x78) % 0x15e);
    for (const [k, x, y] of [[a, 0x006b657d, 0x006b6589], [b, 0x006b6592, 0x006b659e], [d, 0x006b65a7, 0x006b65b2]]) {
      if (k < 0) no(x);
      if (k > 0x15e) no(y);
    }
    return [a, b, d].includes(i16(n)) ? 1 : 0;
  });
  // 006ba9e0 (thiscall on the best players; a day, a number, ...; ret 0x10):
  // their marks of the day, some of them changed about
  def(0x006ba9e0, 4, 'u8', (R, t, day, n) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    const cnt = () => m.i32(u32(t + 0x48)), one = i => m.u32(u32(m.u32(u32(t + 0x4c)) + 4 * i)), mark = i => u32(m.u32(u32(t + 0x44)) + 8 * i);
    c.A(QSORT, null, m.u32(u32(t + 0x4c)), cnt(), 4, 0x006b6ab0);
    r.edi = 0;
    if (cnt() > 0) r.ebp = u32(day);
    for (let i = 0; i < cnt(); i++) {
      r.edi = u32(i);
      if (one(i) === 0) continue;                                           // untested
      const him = () => vb(m, one(i), 4);
      if (c.A(cast50, him()) === 0 || c.X(him(), 0x60) === 0) continue;     // untested
      c.X(him(), 0x60);
      const id = m.u32(u32(mark(i) + 4));
      if (id !== NONE) {
        const L = m.u32(NATIONS), l = m.u32(L);
        if (i32(id) < m.i32(u32(L + 0x14))) no(0x006baa84);
        if (i32(id) < m.i32(u32(l + 8))) c.X(l, 0x24, id);
      }
      if (c.a(0x006b6500, t, day, c.A(cast50, him())) === 0) continue;
      const was = m.i16(mark(i));
      if (Math.abs(i16(c.X(one(i), 4)) - was) > 0xa) { h('aadd'); m.w16(mark(i), c.X(one(i), 4)); }
      c.X(one(i), 0x17c, u32(m.i16(mark(i))));
      const p = r.ebx = one(i), a = c.X(one(i), 4);
      m.w16(u32(E + 4), a);
      if (i16(a) > i16(c.X(p, 8))) {
        h('ab2b');
        const q = one(i);
        r.ebx = m.u32(q);
        c.X(q, 0x17c, c.X(q, 8));
      }
    }
    const rnd = k => c.A(RAND, RNG, k);
    const k = r.ebx = rnd(rnd(rnd(u32(div(n, 5)))));
    if (i32(k) > 0) {
      m.w32(u32(E + 4), k);
      do {
        const a = r.edi = rnd(u32(cnt())), b = rnd(u32(cnt()));
        const va = m.i16(mark(a)), vbb = m.i16(mark(b));
        if (va > -1 && vbb > -1) {
          h('abc4');
          r.ebp = lo16(r.ebp, vbb);
          m.w16(mark(a), vbb); m.w16(mark(b), va);
        }
        m.w32(u32(E + 4), m.u32(u32(E + 4)) - 1);
      } while (m.u32(u32(E + 4)) !== 0);
      c.A(QSORT, null, m.u32(u32(t + 0x44)), cnt(), 8, 0x006ba080);
    }
    return 1;
  });
  // ---- a club's offers of a loan or a sale (00426780) --------------------------------------------

  const I500 = 0x1f4;
  // a fresh date record at `at0`: 0 January 1900
  const noDate = (m, at0) => { m.w32(at0, DATE_VT); m.w16(u32(at0 + 6), 0x76c); m.w16(u32(at0 + 4), 0); };
  const today = (m, at0) => { m.w16(u32(at0 + 4), m.u16(DATE + 4)); m.w16(u32(at0 + 6), m.u16(DATE + 6)); };

  // 00426780 (thiscall on a club's manager's plans; ret): the club's state put
  // together and sent to the news
  def(0x00426780, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, G = u32(E - 0x118), N = u32(E - 0x200), ONCE = 0x00d4a314, HELD = 0x00d4a310;
    t = u32(t);
    const done = seh(R, E, 0x00a420b4);
    save(R, u32(E - 0x200), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x208), r);
    c.A(0x00421120, G);
    r.ebx = 0;
    m.w32(u32(E - 4), 0);
    if ((m.u8(ONCE) & 1) === 0) {
      h('67bd');
      m.w32(ONCE, m.u32(ONCE) | 1);
      m.w8(u32(E - 4), 1);
      m.w32(HELD, c.A(PART, null, m.u8(0x00d0d30e)));
      m.w8(u32(E - 4), 0);
    }
    c.A(0x0041e050, N);
    m.w8(u32(E - 4), 2);
    const club = m.u32(t);
    const x = club !== 0 ? c.A(0x00753030, club) : 0;
    if (x !== 0 && c.x(vb(m, x, 4), 0x140) !== 0) {
      const lg = c.X(m.u32(t), 0x34);
      if (lg !== 0 && c.x(lg, 0x1c, 1) !== 0 && m.u32(HELD) !== 0) {
        h('683e');
        c.A(0x00425580, t, N, 0, 0);
        c.A(0x0055ecc0, G, N);
        c.A(0x0064fe90, m.u32(HELD), G, m.u32(t), 0);
      }
    }
    m.w8(u32(E - 4), 0);
    c.A(0x00420ef0, N);
    m.w32(u32(E - 4), NONE);
    c.A(0x00421180, G);
    done();
  });
  // 00425580 (thiscall on the plans; out, two flags; ret 0xc): how the club
  // stands: its season's table, what it may hope for, the men on offer
  def(0x00425580, 3, 'u8', (R, t, out, b, cc) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    const done = seh(R, E, 0x00a42010);
    try {
      const S0 = u32(E - 0x18), S1 = u32(E - 0x24), P = u32(E - 0x30), N = u32(E - 0x41);
      save(R, u32(E - 0x44), 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x4c), r);
      c.A(0x0097ac30, S0);
      r.esi = 0x00ab53f8;
      m.w32(S0, r.esi);
      m.w32(u32(E - 4), 0);
      c.A(0x0097ac30, S1);
      m.w32(S1, r.esi);
      m.w8(u32(E - 4), 1);
      m.w32(u32(E - 0x3c), 0);
      m.w8(N, 0);
      const club = m.u32(t);
      if (club === 0) return none();                                        // untested
      save(R, u32(E - 0x4c), 'ebx');
      c.esp = u32(E - 0x50);
      if (m.i8(u32(club + 0x60)) <= 0) return none();                       // untested
      const team = r.ebx = c.X(u32(club + 0x58), 0x24, 0);
      m.w32(u32(E - 0x34), team);
      if (team === 0) return none();                                        // untested
      save(R, u32(E - 0x50), 'ebp');
      c.esp = u32(E - 0x54);
      if ((cc & 0xff) !== 0) h('566d');
      const lg = r.ebp = ((cc & 0xff) !== 0 && c.A(0x007559d0, m.u32(t))) || c.X(m.u32(t), 0x34);
      if (lg === 0 || c.x(lg, 0x1c, 1) === 0) return none();
      const st = r.esi = c.X(lg, 0x110, team);
      if (st === 0) return none();
      const row = c.A(0x007c3e50, st, team, 0);
      m.w32(u32(E - 0x38), row);
      if (row !== 0) wf32(m, u32(E - 0x3c), C(R, u32(c.esp - 0xc), r, 0x007bd1c0, st, row, 3));
      const max = m.i16(u32(lg + 0x60)), Q = u32(E - 0x40);
      // the team's name against the league's, within bounds
      if (max === 0) { h('5734'); m.w32(Q, 0x3f733333); }
      else {
        m.w32(Q, max * I500);
        const q = m.i16(u32(team + 0x48)) / (max * I500);
        wf32(m, Q, q);
        if (q > f64(m, 0x00adb5c8)) { h('570f'); m.w32(Q, 0x3fa00000); }
        else if (f32(m, Q) < f64(m, 0x00ab6d28)) { h('572a'); m.w32(Q, 0x3f400000); }
      }
      r.esi = out;
      m.w32(u32(out + 4), m.u32(t));
      m.w32(u32(out + 8), 0);
      m.w32(u32(E + 4), 0);
      const man = c.A(0x0074f5b0, team, 1) !== 0 ? c.A(SAME, vb(m, c.A(0x0074f5b0, team, 1), 4)) : 0;
      m.w32(u32(out + 0x10), man);
      m.w8(u32(out + 0x14), c.A(0x00421850, t, m.u32(u32(E - 0x3c)), m.u32(Q)));
      const own = () => c.X(m.u32(t), 0x34);
      m.w32(u32(out + 0xc), (cc & 0xff) !== 0 && own() !== 0 && c.x(own(), 0x1c, 1) !== 0 ? own() : lg);
      const bd = r.ebx = m.u32(u32(m.u32(t) + 0xd0));
      if (bd === 0) return none();
      m.w8(u32(out + 0x15), c.X(bd, 0x18));
      if ((b & 0xff) !== 0) { h('57e8'); c.X(bd, 0xb8, u32(E + 4), u32(E + 8)); }
      m.w32(u32(out + 0x50), c.X(bd, 0x104));
      const k = i8(c.X(bd, 0xcc)) + 2;
      if (k >= 0 && k <= 4) {
        const up = k >= 3;
        if (up) h('5825');                                                  // untested
        m.w8(u32(out + 0x16), up ? 1 : 0); m.w8(u32(out + 0x17), up ? 0 : 1);
      } else h('583c');                                                     // untested
      const place = i => c.X(lg, 0xcc, i, P, N), at4 = () => m.u32(u32(P + 4)), at8 = () => m.u8(u32(P + 8));
      place(0);
      if (m.i8(u32(out + 0x18)) >= m.i8(N) || (m.u8(N) !== 0 && m.i8(u32(out + 0x18)) < 0)) { h('5862'); m.w8(u32(out + 0x18), m.u8(N) - 1); }
      place(m.u8(u32(out + 0x18)));
      const x = m.u32(u32(E - 0x38));
      const set8 = (o, v) => m.w8(u32(out + o), v);
      if (x === 0) { h('588a'); for (const o of [0x3c, 0x18, 0x28, 0x30]) set8(o, 0); }   // untested
      else {
        set8(0x3c, m.u8(u32(x + 0xa)));
        set8(0x18, m.u8(u32(x + 9)));
        set8(0x28, m.u8(u32(x + 7)));
        set8(0x30, m.u8(u32(x + 8)));
        const n = m.i8(N), w = m.i8(u32(out + 0x30));
        if ((n !== 0 && w < 0) || w >= n) { h('58c0'); set8(0x30, n - 1); }
      }
      m.w16(u32(out + 0x42), m.u16(u32(t + 8)));
      place(m.u8(u32(out + 0x18)));
      m.w32(u32(out + 0x1c), at4());
      set8(0x3a, at8());
      place(m.u8(u32(out + 0x28)));
      set8(0x38, at8());
      m.w32(u32(out + 0x2c), at4());
      place(m.u8(u32(out + 0x30)));
      m.w32(u32(out + 0x34), at4());
      set8(0x39, at8());
      set8(0x45, m.u8(u32(t + 0x14)));
      m.w8(u32(E + 0xc), m.u8(u32(t + 0x16)));
      place(m.u32(u32(E + 0xc)));
      m.w32(u32(out + 0x24), at4());
      set8(0x44, m.u8(u32(t + 0x16)));
      m.w16(u32(out + 0x46), m.u16(u32(t + 0x18)));
      set8(0x48, m.u8(u32(t + 0x26)));
      set8(0x49, m.u8(u32(t + 0x24)));
      set8(0x3d, c.A(0x00425470, t));
      set8(0x3e, c.A(0x004252a0, t));
      m.w16(u32(out + 0x40), c.A(0x00754570, m.u32(t)));
      set8(0x4a, m.u8(u32(t + 0x2c)));
      const na = m.u32(t) !== 0 ? m.u32(u32(m.u32(t) + 0x9c)) : 0, zone = na !== 0 ? m.u32(u32(na + 0x88)) : 0;
      const far = zone !== 0 && c.X(zone, 8) !== 3;
      if (far) h('59db');                                                   // untested
      m.w8(out, far ? 0 : 1);
      c.A(0x00424c20, t, m.u32(u32(E - 0x34)), out);
      m.w8(u32(E - 4), 0);
      c.A(0x00401290, S1);
      m.w32(u32(E - 4), NONE);
      c.A(0x00401290, S0);
      return 1;

      function none() {
        h('5a26');
        m.w8(u32(E - 4), 0);
        c.A(0x00401290, S1);
        m.w32(u32(E - 4), NONE);
        c.A(0x00401290, S0);
        return 0;
      }
    } finally { done(); }
  });
  // 004252a0 (thiscall on the plans): the squad's ability against the club's
  // repute; 2 in every season seen
  def(0x004252a0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, L = u32(E - 0x24);
    t = u32(t);
    const done = seh(R, E, 0x00a41fd0);
    try {
      save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: STR_VT, edi: t }), c = caller(R, u32(E - 0x30), r);
      m.w32(L, STR_VT); m.w32(u32(L + 4), 0); m.w8(u32(L + 8), 0);
      m.w32(u32(E - 4), 0);
      const club = m.u32(t);
      if (club === 0) return 2;                                             // untested
      if (i16(c.A(0x00754570, club)) < 1) no(0x004252e9);
      c.A(0x00756d20, m.u32(t), L);
      if (m.u8(u32(L + 8)) === 0) no(0x00425335);
      const x = r.esi = c.X(L, 0x24, 0);
      if (x !== 0) {
        r.ebx = u32(i16(c.X(x, 8)) * 0x2710);
        const q = div(r.ebx, i16(c.A(0x00754570, m.u32(t))));
        r.ebx = u32(q);
        const says = v => { h('53c0' + v); c.A(0x00425230, L); return v; };
        if (q > 0x33c2 && i16(c.X(x, 0xc)) > 0x1e46) return says(4);
        if (q > 0x30d4 && i16(c.X(x, 0xc)) > 0x186a) return says(3);
        if (q < 0x186a && i16(c.A(0x00754570, m.u32(t))) > 0x109a && i16(c.X(x, 0xc)) < 0x109a) return says(1);
      }
      c.A(0x00425230, L);
      return 2;
    } finally { done(); }
  });
  // 00421360 (thiscall on the plans): has the club a manager too good for it
  def(0x00421360, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const x = m.u32(t) !== 0 ? c.A(0x00753030, m.u32(t)) : 0;
    if (x === 0) no(0x00421373);
    save(R, u32(E - 8), 'esi');
    c.esp = u32(E - 0xc);
    const p = r.esi = c.A(0x00722010, vb(m, x, 4));
    if (p === 0 || i16(c.X(p, 0xc)) <= 0x186a) return 0;
    h('139b');                                                               // untested
    const n = i16(c.A(0x00754570, m.u32(t)));
    m.w32(u32(E - 4), n);
    r.eax = u32(c.ftol(0x004213b8, n * f64(m, 0x00adb570)));
    const q = i16(r.eax);
    r.edi = lo16(r.edi, r.eax);
    return i16(c.X(p, 0xc)) > q ? 1 : 0;
  });
  // 00421180 (thiscall on the news of it): given up
  def(0x00421180, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a41e98);
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00adb49c); m.w32(u32(t + 4), 0x00adb490);
    m.w32(u32(E - 4), 0);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x00420ef0, u32(t + 0x20));
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    done();
  });
  def(0x004211f0, 0, 'u16', R => lo16(eaxIn(R), 0x1f9));

  // fields written to a stream, one call a field; false when one fails.
  // k: 1, 2 or 4 bytes
  const PUT = { 1: 0x00974400, 2: 0x00974410, 4: 0x00974440 };
  const puts = (m, c, s, t, list) => list.every(([k, o]) => {
    const p = u32(t + o);
    return c.a(PUT[k], s, k === 1 ? m.u8(p) : k === 2 ? m.u16(p) : m.u32(p)) !== 0;
  });
  const fields = (k, ...o) => o.map(x => [k, x]);
  // 0041df80 (thiscall on one of its men; a stream; ret 4)
  const MAN = [[1, 0], [4, 4], [4, 0x10], [4, 0x14], [1, 0x18], [1, 0x19]];
  def(0x0041df80, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (!puts(R.m, c, s, t, MAN)) return 0;                                 // untested
    return c.x(u32(t + 0x1c), 0xc, s) !== 0 ? 1 : 0;
  });
  // 0041f3e0 (thiscall on the club's state; a stream; ret 4)
  const STATE = [...fields(1, 0x14, 0x15), [2, 0x42], ...fields(1, 0x44, 0x18, 0x28, 0x30, 0x45, 0x3c, 0x3d, 0x3e),
    ...fields(2, 0x40, 0x46), ...fields(1, 0x48, 0x49, 0x4a), [4, 0x50], ...fields(1, 0x45, 0x3a, 0x38, 0x39, 0x3b),
    ...fields(4, 0x1c, 0x2c, 0x34, 0x24), ...fields(1, 0x4b, 0x54, 0x55)];
  def(0x0041f3e0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: s, edi: t }), c = caller(R, u32(E - 8), r);
    const g = o => m.u32(u32(t + o));
    if (c.a(0x007388a0, CLUBS, g(8), s, 0, 0) === 0) return 0;              // untested
    if (m.u8(u32(s + 8)) !== 0) no(0x0041f41e);
    if (c.a(0x0040e1a0, CLUBS, g(4), s) === 0
      || c.a(0x00738360, CLUBS, g(0xc), s) === 0
      || c.a(0x00738360, CLUBS, g(0x4c), s) === 0
      || c.a(0x0072c4d0, CLUBS, g(0x10), s, 0) === 0) return 0;             // untested
    if (!puts(m, c, s, t, STATE)) return 0;                                 // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    for (let i = 0; i < 2; i++) {
      r.ebp = u32(i);
      const p = r.ebx = u32(t + 0xa0 + 0x24 * i);
      if (c.a(0x0041df80, u32(p - 0x48), s) === 0 || c.a(0x0041df80, p, s) === 0) return 0;   // untested
    }
    r.ebp = 2; r.ebx = u32(t + 0xe8);
    return puts(m, c, s, t, fields(1, 0x16, 0x17, 0)) ? 1 : 0;
  });
  // 0041f1f0 (thiscall on such a state; another; ret 4): copied
  def(0x0041f1f0, 1, 'u32', (R, t, from) => {
    const m = R.m, E = R.sp;
    t = u32(t); from = u32(from);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const d = (...o) => o.forEach(x => m.w32(u32(t + x), m.u32(u32(from + x))));
    const w = (...o) => o.forEach(x => m.w16(u32(t + x), m.u16(u32(from + x))));
    const b = (...o) => o.forEach(x => m.w8(u32(t + x), m.u8(u32(from + x))));
    d(8, 4, 0xc, 0x10);
    b(0x14, 0x15, 0x18, 0x28, 0x30, 0x38, 0x39, 0x3a, 0x3b);
    d(0x1c, 0x2c, 0x34, 0x24);
    b(0x3c, 0x3d, 0x3e);
    w(0x40, 0x42);
    b(0x44, 0x45);
    w(0x46);
    m.w8(u32(t + 0x48), m.u8(u32(from + 0x44)));
    m.w8(u32(t + 0x49), m.u8(u32(from + 0x45)));
    b(0x4a);
    d(0x50);
    b(0x4b);
    d(0x4c);
    b(0x54);
    if (m.i8(u32(from + 0x54)) > 0) no(0x0041f2ca);
    b(0x55);
    if (m.i8(u32(from + 0x55)) > 0) no(0x0041f329);
    b(0x16, 0x17);
    const x = m.u32(u32(t + 4)), na = x !== 0 ? m.u32(u32(x + 0x9c)) : 0, zone = na !== 0 ? m.u32(u32(na + 0x88)) : 0;
    if (zone !== 0) {
      const c = caller(R, u32(E - 0x10), regs(R, { esi: t, ebp: 0 }));
      if (c.X(zone, 8) !== 3) no(0x0041f3bc);
    }
    m.w8(t, 1);
    return t;
  });
  // 0055ecc0 (thiscall on the news; the state; ret 4) and 0055ed70 (a
  // stream; ret 4): put in, written out
  def(0x0055ecc0, 1, 'none', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    caller(R, u32(E - 4), regs(R, { edi: t })).A(0x0041f1f0, u32(t + 0x20), st);
    m.w32(u32(t + 0x108), 0);
    if (m.u32(u32(t + 0x24)) !== 0 && m.u8(u32(t + 0x36)) !== 0) no(0x0055ece8);
  });
  def(0x0055ed70, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x0041f3e0, u32(t + 0x20), s) === 0) return 0;                  // untested
    return puts(R.m, c, s, t, [[4, 0x108]]) ? 1 : 0;
  });

  // 00424c20 (thiscall on the plans; the club's team, its state; ret 8): the
  // year's transfers looked through for the two best buys and sales
  def(0x00424c20, 2, 'none', (R, t, team, st) => {
    const m = R.m, E = R.sp;
    team = u32(team);
    const done = seh(R, E, 0x00a41fa8);
    try {
      const w = (o, v) => m.w16(u32(E - o), v), g = o => m.u16(u32(E - o));
      save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, u32(E - 0x44), r);
      m.w32(u32(E - 0x30), t);
      const part = c.A(PART, null, m.u8(0x00d0d312));
      m.w32(u32(E - 0x34), part);
      r.edi = DATE_VT; r.ebx = 0;
      noDate(m, u32(E - 0x20));
      m.w32(u32(E - 4), 0);
      noDate(m, u32(E - 0x18));
      r.ebp = team;
      m.w8(u32(E - 4), 1);
      if (m.u8(u32(team + 0x24)) === 1) return;                             // untested
      const x = c.A(0x0074f5b0, team, 1);
      r.esi = u32(st);
      if (x !== 0 && c.x(vb(m, c.A(0x0074f5b0, team, 1), 4), 0x140) !== 0) {
        const p = r.ebx = c.A(0x00722090, vb(m, c.A(0x0074f5b0, team, 1), 4));
        if (p !== 0) {
          h('4ced');
          const D = u32(E - 0x2c);
          m.w32(D, DATE_VT);
          today(m, D);
          m.w8(u32(E - 4), 2);
          const d = c.A(0x009762d0, D, 0xa);
          w(0x26, m.u16(u32(d + 6))); w(0x28, m.u16(u32(d + 4)));
          const day = () => u32(g(0x28) | (g(0x26) << 16));
          m.w32(u32(E + 4), u32(E - 0x4c));
          if ((r.edi = c.A(0x0076f530, p, DATE_VT, day())) !== 0) no(0x00424d5a);
          m.w32(u32(E + 4), u32(E - 0x4c));
          if ((r.edi = c.A(0x0076f600, p, DATE_VT, day())) !== 0) no(0x00424e68);
          m.w8(u32(E - 4), 1);
        }
        r.ebx = 0;
      }
      w(0x12, m.u16(YEAR));
      const y = r.edi = m.u32(u32(E - 0x12));
      w(0x14, m.u16(DATE + 4));
      w(0x26, y - 1);
      w(0x1a, y - 1);
      w(0x1c, m.u16(DATE + 4));
      const na = c.under([0], () => c.A(0x0074d2f0, team));
      const d1 = c.under([y, na, 0], () => c.A(0x00976160, u32(E - 0x18)));
      const y0 = m.u32(u32(E - 0x26));
      const d0 = c.under([y0, d1, y, na, 0], () => c.A(0x00976160, u32(E - 0x20)));
      const L = c.A(0x006cd2d0, m.u32(u32(E - 0x34)), d0, y0, d1, y, na, 0);
      m.w32(u32(E + 8), L);
      if (L === 0) return;                                                  // untested
      m.w32(u32(E + 4), 0);
      for (let i = 0; i < m.i32(u32(L + 8)); m.w32(u32(E + 4), ++i)) {
        const x1 = r.edi = c.X(L, 0x24, i);
        if (c.a(0x00422a00, m.u32(u32(E - 0x30)), team, x1) !== 0) no(0x00424fbf);
      }
      c.X(L, 0, 1);
    } finally { done(); }
  });
  // 00422a00 (thiscall on the plans; the team, a transfer; ret 8): is it
  // one to mention
  def(0x00422a00, 2, 'u8', (R, t, who, o) => {
    const m = R.m, E = R.sp;
    who = u32(who); o = u32(o);
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { edi: o }), c = caller(R, u32(E - 0xc), r);
    if ((c.A(0x00402a60, o) & 1) === 0) return 0;
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    m.w8(u32(E + 8), c.A(0x006bfc30, o));
    const pe = c.A(0x006c5d00, o);
    r.ebp = 0;
    if (pe === 0) no(0x00422a35);
    save(R, u32(E - 0x10), 'esi');
    c.esp = u32(E - 0x14);
    const p = r.esi = c.A(0x00722050, pe);
    if (p === 0) return 0;
    const club = at0 => {
      const x = c.A(at0, o);
      return x !== 0 && m.u32(u32(x + 0x1c)) !== 0 ? c.A(0x004027d0, m.u32(u32(x + 0x1c)), 0) : 0;
    };
    const to = club(0x00401230);
    m.w32(u32(E - 8), to);
    const from = r.ebp = club(0x00526620);
    save(R, u32(E - 0x14), 'ebx');
    c.esp = u32(E - 0x18);
    m.w32(u32(E - 4), c.A(0x006bfc20, o));
    const day = r.ebx = c.A(0x006bfc40, o);
    if (i32(c.A(DAYS, DATE, day)) > 0x3c) return 0;
    r.edi = who;
    if (who !== 0 && c.A(0x0074f5b0, who, 1) !== 0) {
      const b = vb(m, c.A(0x0074f5b0, who, 1), 4);
      if (c.a(0x00420d80, c.under([day], () => c.X(b, 0xa0)), day) !== 0) return 0;
    }
    if (m.u8(u32(E + 8)) !== 1) return 0;
    r.ebx = to;
    const rep = () => i16(c.X(p, 0xc)), of = x => i8(c.A(0x00769960, p, c.A(0x0074d2e0, x)));
    if (who === to) {
      h('2b15');
      if (rep() > 0x109a) no(0x00422b22);
      if (c.A(0x0074d2e0, to) === 0) return 0;                              // untested
      if (of(to) === 7) no(0x00422ba0);
      if (of(to) === 4) no(0x00422bf2);
      return 0;
    }
    if (who !== from) return 0;
    if (rep() <= 0x109a) return 0;
    if (of(from) !== 1 && of(from) !== 2) { h('2c56'); return 0; }
    const lim = m.i16(u32(from + 0x48));
    r.edi = lo16(r.edi, lim);
    if (rep() > lim) no(0x00422bab);
    r.ebp = lo16(r.ebp, lim);
    const v = rep();
    m.w32(u32(E + 8), lim);
    if (lim * f64(m, 0x00ab6d28) < v) no(0x00422bcf);
    return 0;
  });
  // 0076f530 and 0076f600 (thiscall on a manager; a date; ret 8): the jobs
  // had since then; none
  for (const [a, none, some] of [[0x0076f530, 0x0076f560, 0x0076f58f], [0x0076f600, 0x0076f630, 0x0076f65f]]) {
    def(a, 2, 'u32', (R, t, vt, day) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, 0x00a76c18);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'edi');
      m.w32(u32(E - 4), 0);
      if ((u32(day) >>> 16) === 0x76c) no(none);
      save(R, u32(E - 0x18), 'ebx', 'esi');
      m.w8(u32(E - 0x10), 0);
      if (m.i8(u32(t + 0x98)) > 0) no(some);
      done();
      return 0;
    });
  }
  def(0x006bfc20, 0, 'u32', (R, t) => R.m.u32(u32(t + 0xc)));
  def(0x006bfc30, 0, 'u8', (R, t) => lo(eaxIn(R), R.m.u8(u32(t + 0x10))));
  def(0x006bfc40, 0, 'u32', (R, t) => u32(t + 0x14));
  // 006cd2d0 (thiscall on the transfers kept; from day and year, to day and
  // year, a nation or 0, a kind; ret 0x18): those between the two days, from
  // the ones in memory and then from the years' files
  def(0x006cd2d0, 6, 'u32', (R, t, d0, y0, d1, y1, na, kind) => {
    const m = R.m, E = R.sp, F = u32(E - 0x448), DIR = u32(E - 0x494), NAME = u32(E - 0x484);
    t = u32(t); na = u32(na);
    const done = seh(R, E, 0x00a6d0f2);
    try {
      save(R, u32(E - 0x498), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x4a8), r);
      m.w32(u32(E - 0x498), t);
      c.A(0x00401110, F);
      r.edi = 0;
      m.w32(u32(E - 4), 0);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(u32(E - 4), 1);
      c.A(0x00981770, NAME, 0x00ab6849);
      m.w8(u32(E - 4), 2);
      const L = r.ebx = c.A(NEW, null, 0x10);
      if (L === 0) no(0x006cd3ef);
      for (const o of [4, 8, 0xc]) m.w32(u32(L + o), 0);
      m.w32(L, 0x00c02598);
      const lo1 = y0 & 0xffff, hi1 = y1 & 0xffff, k = kind & 0xff;
      const year = e => m.u16(u32(e + 0x1a)), day = e => i8(c.A(0x00976160, u32(e + 0x14)));
      const of = e => [4, 8].some(o => m.u32(u32(e + o)) !== 0 && c.A(0x0074d2f0, m.u32(u32(e + o))) === na);
      if (m.i32(u32(t + 0x30)) > 0) {
        r.ebp = u32(t + 0x28);
        for (let i = 0; i < m.i32(u32(t + 0x30)); r.edi = u32(++i)) {
          const e = r.esi = c.X(u32(t + 0x28), 0x24, i);
          if (year(e) > hi1) { h('d37e'); break; }                          // untested
          if (year(e) === hi1 && day(e) > i8(d1)) { h('d395'); break; }     // untested
          if (na !== 0 && !of(e)) continue;
          if (k === 2) no(0x006cd3e3);
          if (k === 1) no(0x006cd42f);
          if (k === 3) no(0x006cd441);
          if (year(e) < lo1 || (year(e) === lo1 && day(e) < i8(d0))) continue;
          const n = c.A(NEW, null, 0x20);
          const x = n !== 0 ? c.A(0x006c56d0, n, e) : 0;
          if (x !== 0) c.X(L, 4, x);
        }
      }
      const rec = r.esi = c.A(NEW, null, 0x20);
      if (rec === 0) no(0x006cd681);
      r.edi = u32(rec + 0x14);
      noDate(m, r.edi);
      const O = u32(E - 0x4c4);
      for (let y = r.ebp = u32(y0); (y & 0xffff) <= hi1; r.ebp = u32(++y)) {
        if (m.u32(u32(E - 0x43c)) !== 0) no(0x006cd4e8);
        c.A(0x006c2230, m.u32(u32(E - 0x498)), y, NAME);
        c.under([undefined, undefined, undefined, undefined, 3, 1, 0], () => {
          m.w32(u32(E - 0x488), O);
          m.w32(O, 0x00ab60ac);
          c.A(0x00401090, O, 0x00ab6258);
        });
        if (!openAt(R, c, F, DIR, NAME, 3)) { h('d6c1'); continue; }
        let more = c.a(0x006c2950, rec, F) !== 0;
        while (more) {
          if (year(rec) > hi1) no(0x006cd6af);
          if (year(rec) === hi1) no(0x006cd577);
          if (na === 0 || of(rec)) {
            if (k === 2) no(0x006cd5d3);
            if ((k === m.u8(u32(rec + 0x10)) || k === 0)
              && (year(rec) > lo1 || (year(rec) === lo1 && day(rec) >= i8(d0)))) no(0x006cd610);
          }
          more = c.a(0x006c2950, rec, F) !== 0;
        }
        c.A(0x00975390, F);
      }
      c.under([rec], () => { m.w32(u32(rec + 0x14), DATE_VT); });
      c.A(DELETE, null, rec);
      m.w32(NAME, 0x00ab534c);
      m.w8(u32(E - 4), 0);
      c.A(0x0097f700, DIR);
      m.w32(F, 0x00ab5384);
      m.w32(u32(E - 4), 5);
      c.A(0x00975390, F);
      return L;
    } finally { done(); }
  });
  // 006c2230 (thiscall; a year, a name; ret 8): the name of the year's file
  def(0x006c2230, 2, 'none', (R, t, y, name) => {
    const m = R.m, E = R.sp, L = u32(E - 0x18);
    const done = seh(R, E, 0x00a6cac0), c = caller(R, L, regs(R));
    c.A(0x0097ac30, L);
    m.w32(L, 0x00ab53f8);
    m.w32(u32(E - 4), 0);
    c.A(0x0097cef0, L, 0x00c01ca8);
    c.A(0x00979560, L, 1, m.u16(u32(E + 4)), 0x00eeefe4);
    c.A(0x009817b0, name, L);
    m.w32(L, 0x00ab53f8);
    m.w32(u32(E - 4), 1);
    c.A(0x009c58d0, L);
    m.w32(u32(E - 4), NONE);
    c.A(0x0097acb0, L);
    done();
  });
  // 006c56d0 (thiscall on a transfer; another; ret 4): copied
  def(0x006c56d0, 1, 'u32', (R, t, from) => {
    const m = R.m;
    t = u32(t); from = u32(from);
    noDate(m, u32(t + 0x14));
    for (const o of [0, 4, 8, 0xc]) m.w32(u32(t + o), m.u32(u32(from + o)));
    m.w8(u32(t + 0x10), m.u8(u32(from + 0x10)));
    m.w16(u32(t + 0x1a), m.u16(u32(from + 0x1a)));
    m.w16(u32(t + 0x18), m.u16(u32(from + 0x18)));
    m.w8(u32(t + 0x1c), m.u8(u32(from + 0x1c)));
    return t;
  });
  // 006b6ab0 (qsort's comparison in 006ba9e0; two pointers): those known
  // least last, then by a number of theirs, then by their ability
  def(0x006b6ab0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    const r = regs(R, { esi: a, edi: b }), c = caller(R, u32(E - 8), r);
    const q = x => c.X(vb(m, x, 4), 0x60);
    if (a === 0 || q(a) === 0) return 1;
    if (b === 0 || q(b) === 0) return NONE;
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    const key = x => (m.i32(u32(q(x) + 0xcc)) < 0x32 ? 0x2710 : m.i32(u32(q(x) + 8)));
    const ka = key(a);
    r.ebx = u32(ka);
    const kb = key(b);
    if (ka !== kb) return u32(kb - ka);
    r.edi = u32(i16(c.X(b, 4)));
    return u32(r.edi - i16(c.X(a, 4)));
  });
  // ---- a club's month's money (00779530) -----------------------------------------------------------

  // 00779530 (thiscall on a club's finances): what comes in and goes out at
  // a month's end
  def(0x00779530, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = u32(((E - 4) & ~7) - 0x18), RD = u32(F + 0xc), DD = u32(F + 0x10);
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, F, 'ebx', 'ebp', 'esi', 'edi');
    // ebp is the frame: what 00779530 saves of it below is E - 4
    m.w32(u32(F - 8), u32(E - 4));
    const r = regs(R, { esi: t, ebp: 0 }), c = caller(R, u32(F - 0x10), r);
    const club = () => m.u32(u32(t + 8)), k = a => f64(m, a), g = o => m.u32(u32(club() + o));
    if (club() === 0) return;
    const rep = () => i16(c.A(0x00754570, club()));
    // an integer put at RD and loaded from there
    const via = (at0, v) => { m.w32(at0, v); return i32(v); };
    const rnd = n => via(RD, c.A(RAND, RNG, n) + 1);
    const hold = v => { w64(m, DD, v); return v; };
    const type = () => m.i8(u32(club() + 0xa4));
    c.X(t, 0x18);
    const bo = g(0xb4) !== 0 ? c.A(0x00722010, vb(m, g(0xb4), 4)) : 0;
    r.ebp = bo;
    let w;
    if (type() < 6) w = type() * 0x190;
    else if (type() < 0x10) w = (type() - 2) * 0x3e8;
    else if (type() >= 0x14 && rep() >= 0x186a) { h('95a8'); w = 0x9c40; } else w = (type() - 0xc) * 0xfa0;
    r.edi = u32(w);
    m.w32(F, w);
    if (g(0x9c) !== 0 && c.X(g(0x9c), 8) === 0x87) {
      h('95df');                                                             // untested
      if (w > 0x1f4) {
        r.edi = u32(w - 0x1f4);
        w = 0x1f4 - c.ftol(0x00779600, via(F, w - 0x1f4) * k(0x00ab6e98));
        r.edi = u32(w);
        m.w32(F, w);
      }
    } else if (c.a(0x00776420, null, club()) !== 0 && w > 0x2ee) {
      h('961f');
      r.edi = u32(w - 0x2ee);
      w = 0x2ee - c.ftol(0x00779638, via(F, w - 0x2ee) * k(0x00ab6e98));
      r.edi = u32(w);
      m.w32(F, w);
    }
    if (i32(c.X(t, 0x44)) < -0xc350 || rep() < 0xdac) {
      w = c.ftol(0x0077966e, m.i32(F) * k(0x00ab6c28));
      r.edi = u32(w);
    }
    c.X(t, 0x68, w);
    let tv = 0x1b58 << (div(rep(), 0x578) & 31);
    m.w32(F, tv);
    if (g(0x9c) !== 0) {
      const z = m.i8(u32(g(0x9c) + 0xa4));
      if (z === 2) { h('96c6'); tv = div(tv, 4); m.w32(F, tv); }
      if (z === 3) { h('96bb'); tv = div(tv, 8); m.w32(F, tv); }             // untested
    }
    const n = bo !== 0 ? (0x1f - i8(c.X(bo, 0x24))) * 0xa : 0x96;
    let d = via(RD, c.A(RAND, RNG, u32(n + 1))) * k(0x00be8af8) + k(0x00ab6d30);
    r.ebx = 1;
    hold(d);
    if (m.u8(u32(club() + 0xa3)) !== 1) d = hold(d * k(0x00ab6c28));
    if (g(0x9c) !== 0 && rep() < 0x109a) {
      h('974e');                                                             // untested
      if ([imm(0x0077975e), imm(0x00779770, 4), imm(0x00779785, 4)].some(id => c.X(g(0x9c), 8) === id)) {
        h('978b');
        d = hold(d * k(m.u8(u32(club() + 0xa3)) === 1 && rep() >= 0xcb2 ? 0x00ab5ec8 : 0x00ab6c28));
      }
    }
    const lim = rep() * 0x1f4;
    r.edi = u32(lim);
    if (i32(c.X(t, 0x44)) < lim) { h('97db'); d *= k(0x00ab6d28); }
    r.edi = m.u32(t);
    c.X(t, 0x4c, c.ftol(0x007797ee, m.i32(F) * d));
    d = hold(rnd(bo !== 0 ? u32(i8(c.X(bo, 0x24)) * 0xa) : 0x64) * k(0x00be8af8) + k(0x00ab6d30));
    let x;
    const first = m.u8(u32(club() + 0xa3)) === 1;
    if (first && rep() >= 0x1388) x = via(RD, rep() + 0x32);
    else {
      h(first ? '985e' : '98a0');                                            // 985e: untested
      const a = via(RD, rep());
      w64(m, F, a);
      x = via(RD, rep()) * a * k(0x00adb618) + k(0x00adc678);
    }
    c.X(t, 0x78, c.ftol(0x007798e0, x * d));
    if ((m.u8(u32(club() + 0xa5)) & 1) !== 0) {
      h('98f7');
      d = hold(rnd(0x64) * k(0x00be8af8) + k(0x00ab6d28));
      let y;
      if (rep() > 0x1388) y = via(RD, rep());
      else {
        h('993f');                                                           // untested
        const a = via(RD, rep());
        w64(m, F, a);
        y = via(RD, rep()) * a * k(0x00adb618) + k(0x00adc678);
      }
      c.X(t, 0x84, c.ftol(0x0077997f, y * d));
    }
    const q = r.ebp = c.A(0x00755a80, club());
    // over 2250 or 250 a week: only a part of what is above
    const above = (v, from, by, ra, left) => { r.edi = u32(v - from); return left - c.ftol(ra, via(RD, v - from) * k(by)); };
    const less = v => {
      if (v > 0x8ca) return above(v, 0x8ca, 0x00c17510, 0x00779e33, 0x1c2);
      if (v <= 0xfa) return v;                                               // untested
      h('9e42');                                                             // untested
      return above(v, 0xfa, 0x00ab6e98, 0x00779e5b, 0xfa);
    };
    let v;
    if (m.u8(u32(club() + 0xa3)) === 1) {
      if (c.a(0x00757250, club()) === 0) {
        h('99ac');
        v = q === 0 ? 0x9c4 : c.ftol(0x007799c2, m.i32(u32(q + 0x28)) * k(0x00ab6d30));
        m.w32(F, v);
      } else if (q === 0) {
        h('9c57');                                                           // untested
        v = 0x9c4;
        m.w32(F, v);
      } else {
        // the factor by his figure's five bounds and, below all, by the
        // club's name: three rows of them (0: none)
        let row = [0x00c17530, 0x00bfdc68, 0x00beeba0, 0x00bfdcb8, 0, 0x00beaea0];
        if (c.x(t, 0x1c) !== 0) {
          const one = c.x(t, 0x1c) === 1;
          h('9a6c:' + one);                                                  // untested
          row = one ? [0x00beeba0, 0x00c17528, 0x00c17518, 0x00c01948, 0x00ab6d10, 0x00bee858] : [0x00bfdc68, 0x00beeba0, 0x00c17528, 0x00beddb8, 0x00afbe08, 0x00c17520];
        }
        v = m.i32(u32(q + 0x28));
        m.w32(F, v);
        let by = row[v > 0x11170 ? 0 : v > 0xc350 ? 1 : v > 0x6b6c ? 2 : v > 0x5208 ? 3 : v > 0x2710 ? 4 : 5];
        if (v <= 0x2710) {
          h('9a4c');
          if (rep() <= 0xdac) { h('9b85'); by = 0x00bfcde0; }                // untested
        }
        if (by !== 0) v = c.ftol(0x00779b90, v * k(by));
        m.w32(F, v);
        if (g(0x9c) !== 0 && c.X(g(0x9c), 8) === 0x303) {
          h('9bad');
          v = c.ftol(0x00779bbc, v * k(0x00beda10));
          m.w32(F, v);
        }
        if (rep() > 0x1c52) v = c.ftol(0x00779bdd, v * k(0x00bfcdd0));
        else if (rep() > 0x1676) v = c.ftol(0x00779c00, v * k(0x00adb5c8));
        else if (rep() > 0x109a) v = c.ftol(0x00779c23, v * k(0x00ac3710));
        else {
          h('9c29');                                                         // untested
          if (rep() > 0xabe && m.u8(u32(club() + 0xa3)) === 1) v = c.ftol(0x00779c51, v * k(0x00adb5f8));
        }
        m.w32(F, v);
      }
      v = c.ftol(0x00779c89, (rnd(0x19) * k(0x00be8af8) + k(0x00ab6d28)) * v);
      r.edi = u32(v);
      m.w32(F, v);
      if (c.a(0x00754f50, club(), 0x87) !== 0) {
        h('9ca4');                                                           // untested
        const big = q !== 0 && i32(g(0xa8) << 1) < m.i32(u32(q + 0x28)) && v > 0xfa;
        if (!big && v > 0x8ca) v = above(v, 0x8ca, 0x00c17510, 0x00779cfc, 0x15e);
        else if (v > 0xfa) v = above(v, 0xfa, 0x00bee828, 0x00779e5b, 0xfa);
        r.edi = u32(v);
        m.w32(F, v);
      } else if (c.a(0x00776420, null, club()) !== 0) {
        v = less(v);
        r.edi = u32(v);
        m.w32(F, v);
      }
    } else {
      h('9d79');
      const main = c.a(0x00757250, club()) !== 0;
      v = q === 0 ? 0x3e8 : m.i32(u32(q + 0x28));                            // none: untested
      if (main && q !== 0) {
        h('9d8f');
        c.X(t, 0x1c);
        v = c.x(t, 0x1c) !== 1 ? c.ftol(0x00779db3, v * k(0x00ab5ec8)) : c.ftol(0x00779dc4, v * k(0x00bee848));
      }
      m.w32(F, v);
      v = c.ftol(0x00779dfc, (rnd(0x19) * k(0x00be8af8) + k(0x00af0f60)) * v);
      r.edi = u32(v);
      m.w32(F, v);
      if (c.a(0x00776420, null, club()) !== 0) {
        v = less(v);
        r.edi = u32(v);
        m.w32(F, v);
      }
    }
    if (i32(c.X(t, 0x44)) < -0xc350) { h('9e74'); v = c.ftol(0x00779e83, m.i32(F) * k(0x00ab6d28)); r.edi = u32(v); }
    c.X(t, 0x68, v);
    r.ebp = 0;
    const has = club() !== 0 && c.X(club(), 0x34) !== 0;
    if (!has || c.x(c.X(club(), 0x34), 0x1c, 1) === 0) {
      h('9eb3');
      const top = rep() < 0xdac ? rep() * 0xfa : rep() < 0x1a5e ? (rep() - 0x6d6) * 0x1f4 : (rep() - 0x109a) * 0x3e8;
      if (m.i32(u32(t + 4)) < top) {
        h('9f0f');
        const a = rep();
        m.w32(u32(t + 4), m.i32(u32(t + 4)) + a * 0x1f4);
      }
    }
    const at4 = o => m.i32(u32(t + o));
    let sum = at4(0x1e0);
    for (let o = 0x1b8; o >= 0x194; o -= 4) sum -= at4(o);
    for (let o = 0x1dc; o >= 0x1bc; o -= 4) sum += at4(o);
    sum |= 0;
    r.ebx = u32(at4(0x1c4)); r.edi = u32(at4(0x1c0));
    if (sum > 0x3d090) {
      h('9fcd');
      r.edi = m.u32(t);
      c.X(t, 0x6c, c.ftol(0x00779ff8, via(RD, div(sum - 0x3d090, 12)) * k(0x00ab6c28)));
    }
    const now = r.edi = u32(t + 0x94);
    c.A(0x00776390, u32(t + 0xe8), now);
    for (let o = 4; o <= 0x50; o += 4) m.w32(u32(now + o), 0);
  });
  // 00757250 (thiscall on a club): does its first team play on its own ground
  def(0x00757250, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const n = m.i8(u32(t + 0x60));
    if (n === 0) return 0;                                                  // untested
    if (n < 0) no(0x00757269);
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const x = c.A(0x0074f9c0, c.X(u32(t + 0x58), 0x24, 0));
    return x !== 0 && m.u32(u32(x + 0x3c)) === t ? 1 : 0;
  });
  // 00776390 (thiscall on a month's sums; another; ret 4): copied
  def(0x00776390, 1, 'none', (R, t, from) => {
    for (let o = 4; o <= 0x50; o += 4) R.m.w32(u32(t + o), R.m.u32(u32(from + o)));
  });
  // ---- a cup round's fixtures (008184a0's two kinds of draw) --------------------------------------

  // lists given up: each entry by the list's own vf +0x28, the memory, the
  // list below it
  const ends = (addr, handler, vt, n16, next, each) => def(addr, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    save(R, u32(E - 0x10), 'ebp', 'esi');
    const r = regs(R, { esi: t, ebp: 0 }), c = caller(R, u32(E - 0x18), r);
    m.w32(u32(E - 0x10), t);
    m.w32(t, vt);
    m.w32(u32(E - 4), 0);
    const zero = o => (n16 ? m.w16(u32(t + o), 0) : m.w32(u32(t + o), 0));
    const p = m.u32(u32(t + 4));
    if (p !== 0) {
      if (each === undefined) no(next[2]);
      const cnt = () => (n16 ? m.i16(u32(t + 8)) : m.i32(u32(t + 8))), edi = r.edi;
      save(R, u32(E - 0x18), 'edi');
      r.edi = 0;
      if (cnt() > 0) {
        const ebx = r.ebx;
        save(R, u32(E - 0x1c), 'ebx');
        c.esp = u32(E - 0x20);
        for (let i = 0; i < cnt(); r.edi = u32(++i)) {
          r.ebx = u32(4 * i);
          c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
          m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
        }
        r.ebx = ebx;
      }
      r.edi = edi;
      c.esp = u32(E - 0x18);
      c.A(FREE, null, m.u32(u32(t + 4)));
      m.w32(u32(t + 4), 0);
    }
    zero(8);
    if (next[0] === 0) m.w32(t, next[1]);
    else {
      zero(0xc);
      m.w32(u32(E - 4), NONE);
      c.A(next[0], t);
    }
    done();
  });
  ends(0x006d10a0, 0x00a6d518, 0x00c02598, false, [0x006ccac0], true);
  ends(0x006ccac0, 0x00a6d078, 0x00c024e0, false, [0x0051e520, 0, 0x006ccaf1]);
  ends(0x0051e520, 0x00a56ca8, 0x00afad38, false, [0, 0x00afabec, 0x0051e551]);
  ends(0x00817790, 0x00a7e498, 0x00c28d88, true, [0x00817450], true);
  ends(0x00817450, 0x00a7e418, 0x00c28d58, true, [0x00816810, 0, 0x00817481]);
  ends(0x00816810, 0x00a7e358, 0x00c28bcc, true, [0, 0x00c28ae0, 0x00816841]);
  drops(0x006d1080, 0x006d10a0);

  // 006a4bb0 (thiscall on a list; its first and last to change; ret 8): so
  // many pairs change places
  def(0x006a4bb0, 2, 'none', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'edi');
    if (u32(a) === NONE) no(0x006a4bbe);
    if (u32(b) === NONE) no(0x006a4bc9);
    const n = (b - a) | 0;
    if (i16(n) < 0) return;                                                 // untested
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebp: t, edi: u32(a), ebx: u32(n) }), c = caller(R, u32(E - 0x10), r);
    const at4 = i => u32(m.u32(u32(t + 4)) + 4 * i16(i));
    m.w32(u32(E + 4), (n + 1) & 0xffff);
    do {
      const i = r.esi = u32(c.A(RAND, RNG, n) + a), k = c.A(RAND, RNG, n) + a;
      if (i16(i) !== i16(k)) {
        const x = r.esi = m.u32(at4(i));
        m.w32(at4(i), m.u32(at4(k)));
        m.w32(at4(k), x);
      }
      m.w32(u32(E + 4), m.u32(u32(E + 4)) - 1);
    } while (m.u32(u32(E + 4)) !== 0);
  });
  // 0080f9b0 (thiscall on a tie; which of its two, the stage; ret 8): the
  // side known to stand there, or the weaker of those that may
  def(0x0080f9b0, 2, 'u32', (R, t, which, stage) => {
    const m = R.m, E = R.sp;
    stage = u32(stage);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: stage, edi: u32(t) }), c = caller(R, u32(E - 8), r);
    const k = i8(which);
    let tie = u32(t);
    if (k !== 2) {
      const e = u32(t + 8 * k), id = m.i16(e);
      if (id > -1) return c.X(stage, 0x84, m.u16(e));
      const from = m.u8(u32(e + 2));
      if (i8(from) <= -1) no(0x0080fa40);
      r.edi = m.u32(stage);
      tie = r.edi = c.X(stage, 0x78, c.under([m.u16(u32(e + 4))], () => c.X(stage, 0x74, from)), m.u16(u32(e + 4)));
      if (tie === 0) no(0x0080fa40);
    }
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    const a = r.ebx = c.A(0x0080f9b0, tie, 0, stage), b = c.A(0x0080f9b0, tie, 1, stage);
    if (a !== 0 && m.u32(a) !== 0 && b !== 0 && m.u32(b) !== 0 && m.i8(u32(a + 4)) >= m.i8(u32(b + 4))) return b;
    return a;                                                               // untested
  });
  // 0080fb80 (thiscall on an entry of the draw; the round, a tie of it,
  // which side, the stage; ret 0x10): who stands there, taken off the tie
  def(0x0080fb80, 4, 'u32', (R, t, rd, i, side, stage) => {
    const m = R.m, E = R.sp;
    t = u32(t); rd = u32(rd); stage = u32(stage);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const tie = u32(m.u32(u32(m.u32(u32(stage + 0x28)) + 4 * m.i8(rd))) + 0x46 * i16(i));
    if ((m.u8(u32(rd + 0x21)) & 8) !== 0) no(0x0080fbae);
    const x = caller(R, u32(E - 0x10), regs(R, { ebx: u32(side), ebp: rd, esi: tie, edi: t })).A(0x0080f9b0, tie, side, stage);
    if (x === 0) { h('fc4d'); m.w16(t, 0xffff); m.w8(u32(t + 8), 0xff); return t; }   // untested
    const e = u32(tie + 8 * i8(side));
    m.w32(t, m.u32(e)); m.w32(u32(t + 4), m.u32(u32(e + 4)));
    m.w8(u32(t + 8), m.u8(u32(x + 4)));
    m.w16(e, 0xfffe);
    if (m.i8(u32(t + 2)) > -1) {
      h('fc06');
      const s = u32(0x46 * m.i16(u32(e + 4)) + m.u32(u32(m.u32(u32(stage + 0x28)) + 4 * m.i8(u32(e + 2)))));
      if (m.u8(u32(s + 0x12)) !== m.u8(rd) || m.u16(u32(s + 0x14)) !== (i & 0xffff)) { h('fc40'); m.w8(u32(t + 9), 1); } else m.w8(u32(t + 9), 0);
    }
    return t;
  });
  // 00810ec0 (thiscall on the stage; a round, a list; ret 8): both sides of
  // all its ties into the list
  def(0x00810ec0, 2, 'none', (R, t, rd, list) => {
    const m = R.m, E = R.sp;
    t = u32(t); rd = u32(rd); list = u32(list);
    const done = seh(R, E, 0x00a7e116);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: rd, ebp: t, esi: 0 }), c = caller(R, u32(E - 0x1c), r);
    const n = () => m.i16(u32(rd + 0x28));
    if (n() > 0) r.edi = list;
    for (let i = 0; i < n(); r.esi = u32(++i)) {
      for (let side = 0; side < 2; side++) {
        const x = c.A(NEW, null, 0xc);
        m.w32(u32(E + 4), x);
        m.w32(u32(E - 4), side);
        const e = x !== 0 ? c.A(0x0080fb80, x, rd, i, side, t) : 0;
        c.under([e], () => m.w32(u32(E - 4), NONE));
        c.X(list, 4, e);
      }
    }
    done();
  });
  // a side put into a tie, and the tie it comes from told so
  function put(m, stage, rd, tie, e, home, num) {
    const o = home ? 0 : 8;
    m.w32(u32(tie + o), m.u32(e)); m.w32(u32(tie + o + 4), m.u32(u32(e + 4)));
    if (m.u8(u32(e + 2)) === 0xff) return;
    h('put:from');
    const s = u32(m.u32(u32(m.u32(u32(stage + 0x28)) + 4 * m.i8(u32(e + 2)))) + 0x46 * m.i16(u32(e + 4)) + 6 * m.i8(u32(e + 9)));
    m.w8(u32(s + 0x12), m.u8(rd));
    m.w16(u32(s + 0x14), num);
    m.w8(u32(s + 0x16), home ? 1 : 0);
  }
  // the list of a round's sides at `at0`, with room for all of them
  function room(m, c, rd, at0, none) {
    const n = m.i16(u32(rd + 0x26));
    if (n < 0) return;                                                      // untested
    if (n === 0) no(none);
    m.w16(u32(at0 + 0xc), n);
    m.w32(u32(at0 + 4), c.A(0x00401050, 0x00eecc70, 0, u32(4 * n)));
  }
  // 00818000 (thiscall on the stage; a round; ret 4): drawn, everybody
  // against everybody
  def(0x00818000, 1, 'none', (R, t, rd) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c);
    t = u32(t); rd = u32(rd);
    const done = seh(R, E, 0x00a7e4d8);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, edi: 0, ebx: rd }), c = caller(R, u32(E - 0x3c), r);
      m.w32(u32(E - 0x24), t);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, 0x00c28d88);
      m.w32(u32(E - 4), 0);
      m.w8(u32(E - 0x29), 0);
      room(m, c, rd, L, 0x00818052);
      c.A(0x00810ec0, t, rd, L);
      c.A(0x006a4bb0, L, 0, u32(m.i16(u32(L + 8)) - 1));
      m.w32(u32(E - 0x28), 0);
      const n = () => m.i16(u32(rd + 0x28));
      let full = false;
      for (let i = 0; !full && i16(i) < m.i16(u32(L + 8)); m.w32(u32(E - 0x28), ++i)) {
        r.esi = t;
        const e = r.edi = c.X(L, 0x24, m.u32(u32(E - 0x28)));
        const from = c.A(RAND, RNG, u32(n()));
        let k = r.ebp = from;
        m.w32(u32(E - 0x20), k);
        const ties = m.u32(u32(m.u32(u32(t + 0x28)) + 4 * m.i8(rd)));
        for (;;) {
          const lap = m.u8(u32(E - 0x29)) !== 0, tie = r.esi = u32(ties + 0x46 * i16(k));
          const free0 = m.i16(tie) === -2, free1 = m.i16(u32(tie + 8)) === -2;
          let home = null;
          if (lap) {
            if (free0) { h('80f8'); m.w8(u32(E + 4), 1); }
            if (free1) {
              if (free0) no(0x008181ec);
              m.w8(u32(E + 4), 0);
              home = false;
            } else if (free0) home = true;
          } else if (free0 && free1) {
            m.w8(u32(E + 4), 1);
            home = c.A(RAND, RNG, 2) !== 0;
            if (!home) m.w8(u32(E + 4), 0);
          }
          if (home !== null) { put(m, t, rd, tie, e, home, k); break; }
          k = r.ebp = u32(k + 1);
          if (i16(k) >= n()) k = r.ebp = 0;
          if (i16(from) !== i16(k)) continue;
          if (lap) { full = true; break; }
          m.w8(u32(E - 0x29), 1);
        }
        if (full) break;
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x00817790, L);
    } finally { done(); }
  });
  // 00817ad0 (thiscall on the stage; a round; ret 4): drawn, those of one
  // nation kept apart when they can be
  def(0x00817ad0, 1, 'none', (R, t, rd) => {
    const m = R.m, E = R.sp, L = u32(E - 0x2c), N = u32(E - 0x1c);
    t = u32(t); rd = u32(rd);
    const done = seh(R, E, 0x00a7e4c0);
    try {
      const b = o => m.u8(u32(E - o)), wb = (o, v) => m.w8(u32(E - o), v), w = (o, v) => m.w32(u32(E - o), v);
      save(R, u32(E - 0x40), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: 0, esi: rd }), c = caller(R, u32(E - 0x50), r);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, 0x00c28d88);
      w(4, 0);
      wb(0x3d, 0);
      m.w32(u32(N + 4), 0); m.w16(u32(N + 8), 0); m.w32(N, 0x00c0bd68); m.w16(u32(N + 0xc), 0);
      wb(0x3f, (m.u8(u32(rd + 0x20)) >> 3) & 1);
      wb(4, 1);
      room(m, c, rd, L, 0x00817b47);
      c.A(0x00810ec0, t, rd, L);
      c.A(0x00723f10, N, 0, u32(m.u32(u32(m.u32(m.u32(NATIONS)) + 8)) - 1), 1);
      const cnt = () => m.i16(u32(L + 8));
      const club = id => m.u32(u32(m.u32(u32(t + 0x20)) + 8 * id));
      const nation = x => c.A(0x0074d2f0, x);
      // how many of each nation, and that number at every side
      r.edi = 0;
      for (let i = 0; i < cnt(); r.edi = u32(++i)) {
        const id = m.i16(c.X(L, 0x24, i));
        if (id <= -1) continue;                                             // untested
        const x = r.esi = club(id);
        if (x === 0 || nation(x) === 0) continue;                           // untested
        const p = c.X(N, 0x20, m.u32(u32(nation(x) + 8)));
        m.w8(p, m.u8(p) + 1);
      }
      for (let i = 0; i < cnt(); i++) {
        r.esi = u32(i);
        const id = m.i16(c.X(L, 0x24, i));
        const x = id <= -1 ? 0 : r.edi = club(id);
        if (x === 0 || nation(x) === 0) { h('7c58'); m.w8(u32(c.X(L, 0x24, i) + 0xa), 0); continue; }   // no nation: 0
        const k = r.edi = m.u32(u32(nation(x) + 8));
        const e = r.ebp = c.X(L, 0x24, i);
        m.w8(u32(e + 0xa), c.X(N, 0x24, k));
        r.ebp = 0;
      }
      r.esi = u32(Math.max(cnt(), 0));
      if (m.u32(u32(L + 4)) !== 0 && cnt() >= 2) c.A(QSORT, null, m.u32(u32(L + 4)), cnt(), 4, 0x0080fc60);
      w(0x38, 0);
      const n = () => m.i16(u32(rd + 0x28));
      // may the side e go against the one at `other`: of two nations (or it
      // is not asked)
      const apart = (e, other, home) => {
        const x = m.i16(e), y = m.i16(other);
        if (b(0x3f) === 0 || x < 0 || y < 0) return true;
        const p = club(x);
        if (!home) r.edi = p;
        if (p === 0) return true;                                           // untested
        const q = club(y);
        if (home) r.edi = q;
        if (q === 0) return true;                                           // untested
        const one = nation(home ? p : q);
        w(0x34, one);
        return one !== nation(home ? q : p);
      };
      for (let i = 0; i16(i) < cnt(); w(0x38, ++i)) {
        const e = r.ebp = c.X(L, 0x24, m.u32(u32(E - 0x38)));
        if (m.u8(u32(e + 8)) === 0xff) { h('7f01'); break; }
        const from = c.A(RAND, RNG, u32(n()));
        let k = r.edi = from;
        w(0x3c, k); w(0x30, k);
        for (;;) {
          const tie = r.esi = u32(m.u32(u32(m.u32(u32(t + 0x28)) + 4 * m.i8(rd))) + 0x46 * i16(k));
          const lap = b(0x3d) !== 0;
          let home = null;
          wb(0x3e, 0);
          if (lap) {
            if (m.i16(tie) === -2) {
              h('7d1c');
              if (apart(e, u32(tie + 8), true)) { wb(0x40, 1); wb(0x3e, 1); home = true; }
            }
            if (m.i16(u32(tie + 8)) === -2) {
              h('7d83');
              if (home !== null) no(0x00817d8b);
              if (apart(e, tie, false)) { wb(0x40, 0); home = false; }
            }
          } else if (m.i16(tie) === -2 && m.i16(u32(tie + 8)) === -2) {
            wb(0x40, 1);
            home = c.A(RAND, RNG, 2) !== 0;
            if (!home) wb(0x40, 0);
          }
          k = r.edi = m.u32(u32(E - 0x3c));
          if (home !== null) { put(m, t, rd, tie, e, home, k); break; }
          k = r.edi = u32(k + 1);
          w(0x3c, k);
          if (i16(k) >= n()) { k = r.edi = 0; w(0x3c, 0); }
          if (i16(from) !== i16(k)) continue;
          if (lap) no(0x00817e7b);
          wb(0x3d, 1);
        }
      }
      r.ebp = 0;
      const p = m.u32(u32(N + 4));
      m.w32(N, 0x00c0bd68);
      r.esi = m.u32(0x00ab51dc);
      if (p !== 0) { c.A(FREE, null, p); m.w32(u32(N + 4), 0); }
      m.w16(u32(N + 8), 0); m.w16(u32(N + 0xc), 0);
      m.w32(N, 0x00af2c44);
      w(4, NONE);
      c.A(0x00817790, L);
    } finally { done(); }
  });
  // 004b76e0 (thiscall on a list; what, its place, a mark; ret 0xc),
  // 0080fae0 (thiscall on a tie; which side, the stage's sides; ret 8)
  def(0x004b76e0, 3, 'none', (R, t, x, i) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    if (i8(i) < m.i8(u32(t + 8))) { h('b76ed'); m.w32(u32(m.u32(u32(t + 4)) + 4 * i8(i)), x); return; }
    const r = regs(R, { esi: t });
    r.ebx = lo(r.ebx, i + 1);
    caller(R, u32(E - 8), r).A(0x006f83f0, t, r.ebx, 1);
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i8(i)), x);
    m.w8(u32(t + 8), i + 1);
  });
  def(0x0080fae0, 2, 'u32', (R, t, which, sides) => {
    const id = R.m.i16(u32(t + 8 * i8(which)));
    if (id === -1) no(0x0080faef);
    return R.m.u32(u32(sides + 8 * id));
  });
  // ---- cards and bans (007fb3a0) ---------------------------------------------------------------------

  // 007fae00 (thiscall on the rules; a rule, a count, how many more, a part
  // of it, two results; ret 0x18): does the count now reach a ban
  def(0x007fae00, 6, 'u8', (R, t, p, n, more, part, days, first) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); days = u32(days); first = u32(first); part = u32(part);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: p, edi: part }), c = caller(R, u32(E - 0x14), r);
    const step = v => c.A(0x007f89e0, r.ebx, m.u8(u32(p + 9)), v, part);
    const a = r.esi = step(n);
    const sum = u32(n + more);
    m.w32(u32(E + 0xc), sum);
    const b = step(sum);
    m.w32(u32(E + 4), b);
    if (i16(a) === i16(b)) return 0;
    let k = u32(a + 1);
    r.edi = k;
    if (i16(k) <= i16(b)) {
      r.esi = days; r.ebx = u32(p + 0xc);
      do {
        const last = m.i8(u32(p + 0x14));
        m.w8(days, c.X(u32(p + 0xc), 0x24, i16(k) >= last ? (last - 1) & 0xff : k) + m.u8(days));
        k = r.edi = u32(k + 1);
      } while (i16(k) <= m.i16(u32(E + 4)));
      r.ebx = t;
    }
    let s = r.esi = sum;
    r.edi = NONE;
    if (i16(s) >= i16(n)) {
      h('aea7');
      for (;;) {
        const x = step(s);
        if (i16(x) !== i16(r.edi) && i16(r.edi) !== -1) break;
        s = r.esi = u32(s - 1);
        r.edi = x;
        if (i16(s) < i16(n)) { h('aecf'); return 1; }                       // untested
      }
      m.w16(first, s + 1);
    }
    return 1;
  });
  // 007f89e0 (thiscall on the rules; the kind of rule, a count, a part; ret
  // 0xc): which of its bans the count has reached, -1 none
  // [below: none yet; below each of these: 0, 1, 2; then f]
  const STEPS = {
    0: [3, [5], (v, n) => n - 4], 1: [2, [], (v, n) => n - 2], 2: [3, [], v => div(v - 3, 3)], 3: [5, [], v => div(v - 5, 5)],
    4: [5, [8], v => div(v - 6, 2)], 5: [0xf, [0x1e], v => div(v - 0x1e, 0xe) + 1], 6: [-0x8000, [], v => div(v, 2) - 1],
    7: [5, [], v => div(v - 5, 3)], 8: [4, [7], v => div(v - 7, 2) + 1], 9: [0x14, [0x20, 0x2a], v => div(v - 0x2a, 9) + 2],
    0xb: [4, [8, 0xb, 0xd], (v, n) => n - 0xb], 0xc: [-0x8000, [], v => div(v, 0x10) - 1], 0xd: [4, [], (v, n) => n - 4],
    0xe: [4, [8, 0xc, 0x10], (v, n) => n - 0xe], 0xf: [5, [], v => div(v - 5, 2)], 0x10: [0x1e, [], v => div(v, 0xf) - 2],
    0x11: [0x15, [0x20], v => div(v - 0x15, 0xb)], 0x12: [4, [7, 0xa, 0xb], (v, n) => n - 9], 0x13: [3, [], v => div(v - 3, 2)],
    0x14: [5, [9, 0xc, 0xe], (v, n) => n - 0xb], 0x15: [4, [], v => div(v - 4, 3)],
  };
  def(0x007f89e0, 3, 'u32', (R, t, kind, n, x) => {
    const m = R.m, E = R.sp, F = u32((E - 4) & ~7), ONCE = 0x00d556b0;
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, F, 0x00a7d358);
    try {
      save(R, u32(F - 0x1c), 'ebx', 'esi', 'edi');
      // its days, made at the first call and given back at the end (atexit)
      [[0x00d556a8, 0x00ab1960], [0x00d556a0, 0x00ab1950], [0x00d55698, 0x00ab1940], [0x00d55690, 0x00ab1930],
        [0x00d55688, 0x00ab1920]].forEach(([d], i) => {
        if ((m.u8(ONCE) & (1 << i)) !== 0) return;
        h('f8:once');
        m.w32(ONCE, m.u32(ONCE) | (1 << i));
        noDate(m, d);
        m.u32(0x00f94ea8);                    // 00a40140 atexit: the stand-in of game-util.js
      });
      const k = i8(kind);
      const v = i16(n);
      if (STEPS[k] !== undefined) {
        h('f8:' + k.toString(16));                                          // reached: 2, 6, 14
        const [none, below, f] = STEPS[k];
        if (v < none) return lo16(n, 0xffff);
        const i = below.findIndex(b => v < b);
        return i >= 0 ? lo16(n, i) : u32(f(v, n));
      }
      if (k !== 0xa || v < 5) return lo16(k, 0xffff);                       // untested
      // by the day of the match: from 1 February or later the count needed
      // is another (007f8d50; 00d556a0 is never set)
      h('f8:a');                                                            // untested
      x = u32(x);
      if (x === 0) return u32(div(v, 5) - 1);
      const T = u32(F - 0x28), D = u32(T + 0x10), SEASON = 0x00d55684, r = regs(R, { ebx: 0, esi: n, edi: x }), c = caller(R, T, r);
      if (m.u16(u32(x + 0x38)) !== m.u16(SEASON)) {
        m.w16(SEASON, m.u16(u32(x + 0x38)));
        c.A(0x009773e0, 0x00d556a8, 1, 2, u32(m.u32(SEASON) + 1), 0);
        c.A(0x0040d3b0, D, 1, 3, u32(m.u32(SEASON) + 1), 0);
        m.w32(u32(F - 4), 0);
        for (let k2 = 0; k2 < 2;) {
          if ((c.A(0x00976090, D) & 0xffff) === 1) r.ebx = ++k2;
          const e = c.A(0x009761a0, D, 1);
          m.w16(u32(D + 6), m.u16(u32(e + 6))); m.w16(u32(D + 4), m.u16(u32(e + 4)));
        }
      }
      r.edi = u32(x + 0x24);
      if (c.a(0x00461390, u32(x + 0x24), 0x00d556a8) !== 0) return u32(div(v, 5) - 1);
      const need = c.a(0x00461390, u32(x + 0x24), 0x00d556a0) !== 0 ? 0xa : 0xf;
      return v < need ? lo16(r.eax, 0xffff) : u32(div(v - need, 5));
    } finally { done(); }
  });
  // 007fb3a0 (thiscall on the rules; the person, their club, their count,
  // what was seen, the match, the rule; ret 0x18)
  def(0x007fb3a0, 6, 'none', (R, t, who, club, count, seen, match, rule) => {
    const m = R.m, E = R.sp, M = u32(E - 0x80);
    t = u32(t); who = u32(who); club = u32(club); count = u32(count); seen = u32(seen); match = u32(match); rule = u32(rule);
    const done = seh(R, E, 0x00a7d496);
    try {
      const wb = (o, v) => m.w8(u32(E - o), v), b = o => m.u8(u32(E - o));
      save(R, u32(E - 0xa0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: seen, esi: 0, edi: t }), c = caller(R, u32(E - 0xb0), r);
      m.w32(u32(E - 0x94), t);
      wb(0x9f, 0); wb(0xa0, 0); wb(0x9e, 0xff);
      m.w32(u32(E - 0x9c), 0);
      const how = m.u8(u32(seen + 0x19));
      wb(0x9d, how <= 1 ? how : 1);
      r.ebx = rule;
      const kind = m.u8(u32(rule + 8));
      const as = type => c.A(0x00a40114, null, count, 0, 0x00d2425c, type, 0), more = b(0x9d);
      if (kind !== 0) {
        h('b3fb:' + kind);                                                  // untested
        if (kind === 3 || kind === 2) {
          if (kind === 3) r.esi = count;
          const e = as(kind === 3 ? 0x00d242e0 : 0x00d242ac);
          if (e === 0 || more === 0) return;
          if (kind === 3) {
            m.w8(u32(e + 8), m.u8(u32(e + 8)) << 1);
            if (c.a(0x007fae00, t, rule, lo16(u32(E - 0xa0), m.u8(u32(count + 5))), i8(more), match, u32(E - 0xa0), u32(E - 0x9c)) !== 0) { wb(0x9f, 1); wb(0x9e, 0); }
            m.w8(u32(count + 5), m.u8(u32(count + 5)) + more);
          } else {
            m.w16(u32(e + 8), (m.u16(u32(e + 8)) << 1) | 1);
            if (i8(c.A(0x007a5d60, e)) < 3) return;
            wb(0x9e, 3); wb(0xa0, 1);
            m.w32(u32(E - 0x9c), 3);
          }
        } else if (kind === 5 || kind === 6 || kind === 4 || kind === 1) {
          const e = r.esi = as(kind === 5 ? 0x00d24314 : 0x00d24280);
          if (e === 0) return;
          const points = r.ebp = c.A(0x007f81b0, t, seen, kind);
          if (c.a(0x007fae00, t, rule, m.u16(u32(e + 8)), points, match, u32(E - 0xa0), u32(E - 0x9c)) !== 0) {
            if (kind === 5) {
              const all = (m.u8(u32(e + 0xc)) + b(0xa0)) & 0xff;
              m.w8(u32(e + 0xc), all);
              wb(0xa0, m.u8(u32(e + 0xb)) + m.u8(u32(e + 0xa)) + all);
            }
            wb(0x9e, 1); wb(0x9f, 1);
          }
          m.w16(u32(e + 8), m.u16(u32(e + 8)) + points);
        } else return;
      } else {
      r.esi = count;
      if (c.a(0x007fae00, t, rule, lo16(u32(E - 0xa0), m.u8(u32(count + 5))), lo16(u32(E - 0x9c), i8(b(0x9d))), match,
        u32(E - 0xa0), u32(E - 0x9c)) !== 0) { h('b516'); wb(0x9f, 1); wb(0x9e, 0); }
      m.w8(u32(count + 5), m.u8(u32(count + 5)) + b(0x9d));
      }
      if (kind !== 2 && b(0x9f) === 0) return;
      r.esi = 0;
      c.A(0x004b3380, M);
      r.ebp = DATE_VT; r.edi = 0x76c;
      m.w32(M, 0x00bfad04); m.w32(u32(M + 4), 0x00bfacf8);
      noDate(m, u32(E - 0x20));
      m.w32(u32(E - 0x14), NONE);
      m.w32(u32(E - 0x28), 0);
      const pn = m.u8(0x00d0d30e);
      m.w32(u32(E - 4), 0);
      m.w32(u32(E - 0x98), c.A(PART, null, pn));
      wb(0x9f, 0);
      const n = c.under([pn], () => c.A(NEW, null, 0x28));
      m.w32(u32(E - 0x84), n);
      wb(4, 1);
      const ban = r.esi = n !== 0 ? c.A(0x00782a40, n) : 0;
      m.w8(u32(ban + 5), b(0xa0));
      m.w8(u32(ban + 6), 0);
      m.w8(u32(ban + 0xa), b(0x9e));
      m.w16(u32(ban + 0xc), m.u16(u32(E - 0x9c)));
      wb(4, 0);
      const wait = m.u8(u32(rule + 0x1c));
      if (wait === 0) { m.w16(u32(ban + 0x16), 0x76c); m.w16(u32(ban + 0x14), 0); }
      else if (wait <= 3) {
        h('b6fc:' + wait);                                                  // untested
        const e = c.A(0x00995c20, DATE, u32(E - 0x90), 7 * wait);
        m.w16(u32(ban + 0x16), m.u16(u32(e + 6))); m.w16(u32(ban + 0x14), m.u16(u32(e + 4)));
        if (wait === 3) m.w32(u32(E - 0x90), DATE_VT);
      }
      r.ebp = club;
      m.w8(u32(ban + 4), m.u8(rule));
      r.edi = u32(ban + 0x18);
      c.A(0x007f82f0, m.u32(u32(E - 0x94)), r.edi, m.u8(u32(rule + 0x1d)), rule, m.u32(u32(match + 4)), club);
      r.ebx = who;
      c.A(0x007692b0, who, ban, u32(E - 0x9f));
      if (club !== 0 && c.a(0x0074ecf0, club, 0) !== 0) {
        h('b7ae');                                                          // untested
        const he = c.A(0x007ce5c0, vb(m, who, 4));
        m.w32(u32(E - 0x28), he);
        m.w8(u32(E - 0x24), b(0xa0));
        m.w16(u32(E - 0x1a), m.u16(u32(ban + 0x16))); m.w16(u32(E - 0x1c), m.u16(u32(ban + 0x14)));
        m.w8(u32(E - 0x18), b(0x9e));
        m.w16(u32(E - 0x16), m.u16(u32(E - 0x9c)));
        m.w32(u32(E - 0x14), m.u32(r.edi)); m.w32(u32(E - 0x10), m.u32(u32(r.edi + 4)));
        c.A(0x0042e010, u32(M + 0x20), M, he, 0x64697370);
        c.A(0x0064fd50, m.u32(u32(E - 0x98)), M, club, 0);
      }
      if (b(0x9f) !== 0) { h('b83f'); c.X(ban, 0, 1); }                     // untested
      m.w32(u32(E - 4), NONE);
      m.w32(M, 0x00bfad04); m.w32(u32(M + 4), 0x00bfacf8);
      m.w32(u32(E - 0x20), DATE_VT);
      c.A(0x004b33e0, M);
    } finally { done(); }
  });
  // 00782760 (thiscall on a ban): given up
  def(0x00782760, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a771c3);
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 0x10), t);
    m.w32(t, 0x00c1766c);
    m.w32(u32(E - 4), 1);
    if (m.u32(u32(t + 0x20)) !== 0) { h('2792'); caller(R, u32(E - 0x14), regs(R, { esi: t })).X(m.u32(u32(t + 0x20)), 0, 1); }
    m.w32(u32(t + 0x10), DATE_VT);
    m.w32(t, 0x00ab534c);
    done();
  });
  drops(0x00782a20, 0x00782760);
  // ---- a cup round's news: who may meet whom (00815fb0) -----------------------------------------

  // 00815fb0 (thiscall on the stage; a round, a tie of it; ret 8): one side
  // known, or none: its possible opponents, and the news to all of them
  def(0x00815fb0, 2, 'none', (R, t, rd, tie) => {
    const m = R.m, E = R.sp, A = u32(E - 0x5c), D = u32(E - 0x68), M = u32(E - 0x50), VT = 0x00aca3cc;
    t = u32(t); rd = u32(rd); tie = u32(tie);
    const done = seh(R, E, 0x00a7e2b8);
    try {
      save(R, u32(E - 0x6c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, u32(E - 0x7c), r);
      m.w32(A, VT); m.w32(u32(A + 4), 0); m.w8(u32(A + 8), 0);
      m.w32(u32(E - 4), 0);
      m.w32(D, VT); m.w32(u32(D + 4), 0); m.w8(u32(D + 8), 0);
      m.w8(u32(E - 4), 1);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.ebp = tie; r.edi = news;
      m.w32(u32(E - 0x6c), news);
      const id = m.i16(tie), at0 = (L, i) => m.u32(c.X(L, 0x20, i));
      // a side nobody can be named for yet: no news
      const nobody = () => { h('60d2'); c.A(0x00419050, D); c.A(0x00419050, A); };
      if ((id === -1 || m.i16(u32(tie + 8)) === -1) && m.i16(u32(rd + 0x28)) >= 2) {
        // the two of the tie a side comes from, at places i and i + 1
        const from = (e, i) => {
          const k = m.u8(u32(e + 2));
          if (k === 0xff) return false;
          const q = c.X(t, 0x74, k);
          if (q === 0) return false;
          const x = r.edi = c.X(t, 0x78, q, m.u16(u32(e + 4)));
          if (x === 0 || m.i16(x) === -1 || m.i16(u32(x + 8)) === -1) return false;
          for (let j = 0; j < 2; j++) {
            const all = m.u32(u32(t + 0x20));
            const who = c.under([i + j, 1], () => c.A(0x0080fae0, x, j, all));
            c.A(0x004b76e0, D, who, i + j, 1);
          }
          if (at0(D, i) === 0 || at0(D, i + 1) === 0) return false;
          r.edi = news;
          return true;
        };
        if (id === -1) { h('6044'); if (!from(tie, 0)) return nobody(); } else {
          c.A(0x004b76e0, A, m.u32(u32(m.u32(u32(t + 0x20)) + 8 * id)), 0, 1);
          if (at0(A, 0) === 0) return nobody();
        }
        if (m.i16(u32(tie + 8)) !== -1) {
          h('6310');
          const all = m.u32(u32(t + 0x20));
          c.A(0x004b76e0, A, c.under([1, 1], () => c.A(0x0080fae0, tie, 1, all)), 1, 1);
          if (at0(A, 1) === 0) return nobody();
        } else if (!from(u32(tie + 8), 2)) return nobody();
        c.A(0x0064bed0, M);
        m.w8(u32(E - 4), 2);
        c.A(0x00551f60, M, t, rd, A, D);
        for (const L of [A, D]) {
          m.w8(u32(E + 4), 0);
          for (let i = 0; i < m.i8(u32(L + 8)); m.w8(u32(E + 4), ++i)) {
            const k = m.u32(u32(E + 4));
            if (L === D) r.esi = k;
            if (at0(L, k) === 0) continue;                                  // untested
            c.A(0x0064fd50, news, M, at0(L, k), 0);
          }
        }
        c.A(0x0064c9e0, M);
      }
      r.esi = m.u32(0x00ab51dc); r.edi = VT;
      const p = m.u32(u32(D + 4));
      m.w32(D, VT);
      if (p !== 0) { c.A(FREE, null, p); m.w32(u32(D + 4), 0); }
      const q = m.u32(u32(A + 4));
      m.w8(u32(D + 8), 0);
      m.w32(A, VT);
      if (q !== 0) c.A(FREE, null, q);
    } finally { done(); }
  });
  // 00551f60 (thiscall on that news; the stage, the round, the side known,
  // the others; ret 0x10): put together
  def(0x00551f60, 4, 'none', (R, t, stage, rd, A, D) => {
    const m = R.m, E = R.sp, L = u32(t + 0x38);
    t = u32(t); A = u32(A); D = u32(D);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x10), r);
    c.A(0x007f1310, stage, u32(t + 0x20));
    r.edi = A; r.esi = D;
    m.w32(u32(t + 0x30), m.u32(u32(rd + 0x1c)));
    const x = (l, i) => m.u32(c.X(l, 0x20, i)), n = l => m.i8(u32(l + 8));
    if (n(A) !== 0 && x(A, 0) !== 0) {
      r.ebp = L;
      c.X(L, 4, x(A, 0));
      c.X(L, 4, 0);
    } else if (n(D) >= 2 && x(D, 0) !== 0 && x(D, 1) !== 0) {
      h('1fd7');
      r.ebp = L;
      c.X(L, 4, x(D, 0));
      c.X(L, 4, x(D, 1));
    }
    if (n(A) >= 2 && x(A, 1) !== 0) {
      h('2016');
      r.esi = L;
      c.X(L, 4, x(A, 1));
      c.X(L, 4, 0);
      return;
    }
    if (n(D) >= 4 && x(D, 2) !== 0 && x(D, 3) !== 0) {
      r.edi = L;
      c.X(L, 4, x(D, 2));
      c.X(L, 4, x(D, 3));
    }
  });
  // 007f1310 (thiscall on a stage; ret 4): what the news says of it
  def(0x007f1310, 1, 'none', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: out }));
    c.A(0x00775000, out, m.u32(u32(t + 0x18)));
    if (m.u32(u32(t + 4)) !== 0) no(0x007f132a);
    m.w32(u32(out + 0xc), c.X(t, 0xc));
    m.w32(u32(out + 0x10), 0); m.w32(u32(out + 0x14), 0);
  });
  // 00552190 (thiscall on that news; a file; ret 4): written out
  def(0x00552190, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, L = u32(t + 0x38);
    t = u32(t); s = u32(s);
    save(R, E, 'ebp', 'edi');
    const r = regs(R, { ebp: s, edi: t }), c = caller(R, u32(E - 8), r);
    const n = () => m.u8(u32(t + 0x40));
    if (c.x(u32(t + 0x24), 4, s) === 0) return 0;                           // untested
    m.w8(u32(E + 4), n());
    if (c.a(0x00974400, s, m.u32(u32(E + 4))) === 0) return 0;              // untested
    save(R, u32(E - 8), 'ebx', 'esi');
    c.esp = u32(E - 0x10);
    m.w8(u32(E + 4), 0);
    for (let i = 0; i < i8(n()); m.w8(u32(E + 4), ++i)) {
      r.ebx = lo(r.ebx, i);
      r.esi = L;
      if (c.a(0x007388a0, CLUBS, m.u32(c.X(L, 0x20, m.u32(u32(E + 4)))), s, 0, 0) === 0) return 0;   // untested
    }
    return 1;
  });
  // 0064c9e0 (thiscall on that news): given up
  def(0x0064c9e0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(t + o), v);
    t = u32(t);
    save(R, E, 'esi');
    const p = m.u32(u32(t + 0x3c));
    w(0x38, 0x00aca3f8);
    if (p !== 0) { caller(R, u32(E - 4), regs(R, { esi: t })).A(FREE, null, p); w(0x3c, 0); }
    m.w8(u32(t + 0x40), 0);
    w(0x24, 0x00ab534c); w(4, 0x00ab5e90); w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
  });
  // 00803630 (thiscall on a round's rules; a stage, a cup; ret 8): the
  // stage's sides from two lists of the cup of the kind 7
  def(0x00803630, 2, 'none', (R, t, a, cup) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7d9e8);
    save(R, u32(E - 0x1c), 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: 0, edi: t }), c = caller(R, u32(E - 0x28), r);
    const LIST0 = u32(E - 0x1c);
    m.w32(u32(E - 0x18), 0); m.w16(u32(E - 0x14), 0);
    m.w32(LIST0, 0x00af7590);
    m.w16(u32(E - 0x10), 0);
    m.w32(u32(E - 4), 0);
    c.A(PART, null, m.u8(0x00d0d30c));
    const x = m.u32(u32(m.u32(u32(m.u32(u32(t + 0x48)) + 0x70)) + 0x28));
    r.esi = x !== 0 ? m.u32(u32(x + 0x50)) : 0;
    if (c.X(m.u32(u32(cup + 0x1c)), 8) === 7) {
      h('369e');
      saveReg(R, u32(E - 0x2c), 'ebx');
      const LIST = u32(E - 0x1c), n = () => m.i16(u32(E - 0x14)), was = r.ebx;
      c.esp = u32(E - 0x2c);
      c.A(0x008026e0, r.esi, 0);
      for (const k of [1, 0]) c.A(0x007b7600, null, c.under([k, LIST], () => c.X(t, 8)), k, LIST);
      if (n() < 0x13) no(0x008036e0);
      r.esi = 0;
      if (n() > 0) r.ebx = u32(a);
      for (let i = 0; i < n(); r.esi = ++i) c.A(0x0080ee00, u32(a), c.under([i + 0x2a], () => c.X(LIST, 0x24, i)), i + 0x2a);
      c.A(0x007b98b0, t, 0, NONE, NONE, NONE);
      c.A(0x007b9b70, t);
      r.ebx = was;
      c.esp = u32(E - 0x28);
    }
    const buf = m.u32(u32(E - 0x18));
    m.w32(LIST0, 0x00af7590);
    r.esi = m.u32(0x00ab51dc);
    if (buf !== 0) { c.A(FREE, null, buf); m.w32(u32(E - 0x18), 0); }
    m.w16(u32(E - 0x14), 0); m.w16(u32(E - 0x10), 0);
    m.w32(u32(E - 0x1c), 0x00af2bc0);
    done();
  });
  // 00813e20 (thiscall on a stage; a tie, a side or 0xff for both, a list;
  // ret 0xc): all who may stand there into the list
  def(0x00813e20, 3, 'u16', (R, t, tie, side, list) => {
    const m = R.m, E = R.sp;
    t = u32(t); tie = u32(tie); list = u32(list);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: list, ebp: tie, esi: t, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    let k = side & 0xff, n = 0;
    if (k === 0xff) { n = r.edi = c.X(t, 0x7c, tie, 0, list); k = 1; }
    const e = u32(tie + 8 * i8(k)), id = m.i16(e);
    if (id !== -1) return lo16(c.A(0x007cfb40, list, u32(m.u32(u32(t + 0x20)) + 8 * id), 1), 1);
    const from = m.u8(u32(e + 2));
    let v = r.eax;
    if (from !== 0xff) {
      const all = r.ebp = m.u32(u32(m.u32(u32(t + 0x28)) + 4 * i8(from)));
      v = c.X(t, 0x7c, u32(0x46 * m.i16(u32(e + 4)) + all), NONE, list);
      n = u32(n + v);
    }
    return lo16(v, n);
  });
  // 007cfb40, 007d9f60, 007d6770 and 007de310 (thiscall on a chain; what, a
  // mark; ret 8): one more at its end
  for (const [a, handler, made, none] of [[0x007cfb40, 0x00a7aac6, 0x007ced80, 0x007cfb95], [0x007d9f60, 0x00a7b3f6, 0x007d9a70, 0x007d9fb5],
    [0x007d6770, 0x00a7b3f6, 0x007d5b80, 0x007d67c5], [0x007de310, 0x00a7bb06, 0x007dda70, 0x007de365]]) {
    def(a, 2, 'u32', (R, t, x, mark) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t })), first = m.u16(t) === 0;
      const n = c.A(NEW, null, 0xc);
      m.w32(u32(E - 0x10), n);
      m.w32(u32(E - 4), first ? 0 : 1);
      if (n === 0) no(none);
      const e = c.A(made, n, x, mark);
      if (first) m.w32(u32(t + 4), e);
      else {
        const last = m.u32(u32(t + 8));
        m.w32(u32(last + 4), e);
        m.w32(u32(e + 8), last);
      }
      m.w16(t, m.u16(t) + 1);
      m.w32(u32(t + 8), e);
      done();
      return m.u32(e);
    });
  }
  // the entry at a place of three kinds of list
  def(0x00418330, 1, 'u32', (R, t, i) => {
    if (i8(i) < 0 || i8(i) >= R.m.i8(u32(t + 8))) no(0x00418349);
    return u32(R.m.u32(u32(t + 4)) + 4 * i8(i));
  });
  def(0x007e61b0, 1, 'u32', (R, t, i) => {
    if (i8(i) < 0 || i8(i) >= R.m.i8(u32(t + 8))) no(0x007e61cc);
    return u32(R.m.u32(u32(t + 4)) + 0xa * i8(i));
  });
  def(0x007b8c70, 2, 'u32', (R, t, p, i) => u32(0x46 * i16(i) + R.m.u32(u32(R.m.u32(u32(t + 0x28)) + 4 * R.m.i8(u32(p))))));
  // 007c5150 (thiscall on a competition's figures; a club, what; ret 8)
  def(0x007c5150, 2, 'f64', (R, t, club, what) => {
    const E = R.sp;
    save(R, E, 'esi');
    const none = () => { h('5178'); return 0; };           // (00adb660: 0)
    if (u32(club) === 0) return none();
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    const x = c.A(0x007c50a0, t, club, 0);
    if (x === 0) return none();
    return C(R, u32(E - 0x10), c.r, 0x007c43b0, t, x, what);
  });
  def(0x004c18a0, 0, 'none', (R, t) => { R.m.w32(u32(t + 0x14), 0x00ab534c); R.m.w32(u32(t + 4), DATE_VT); R.m.w32(u32(t), 0x00ab534c); });
  def(0x007b1b20, 1, 'u32', (R, t, x) => { caller(R, R.sp, regs(R, { eax: u32(x) })).A(0x007b16d0, t, x); return u32(t); });
  def(0x005950b0, 0, 'u32', (R, t) => (R.m.u8(u32(t + 0x8a6)) === 1 ? 1 : 0));
  def(0x00785310, 0, 'u16', (R, t) => lo16(eaxIn(R), R.m.u16(u32(t + 0x26))));
  def(0x009dd450, 0, 'none', (R, t) => C(R, R.sp, regs(R), 0x0097acb0, t));
  def(0x00725970, 1, 'none', (R, t, at0) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at0));
    save(R, E, 'esi', 'edi');
    if (x === 0) return;                                                    // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at0) }));
    c.A(0x009dd450, x);
    c.A(DELETE, null, x);
    m.w32(u32(at0), 0);
  });
  // ---- reputations and news after a match ------------------------------------------------------------

  // 0065a710, 0065ae50 and 00659c20 share their start and their end: the
  // news to all who played for the club (thiscall on the news; a club, the
  // match, the figures; ret 0xc)
  // the news record at M: about the match, of a kind
  function matchNews(m, c, M, kind, who, at4) {
    c.A(0x00654280, M);
    m.w16(u32(M + 0xa), m.u16(DATE + 6)); m.w8(u32(M + 0xc), m.u8(DATE + 8)); m.w16(u32(M + 8), m.u16(DATE + 4));
    m.w8(u32(M + 0x10), kind);
    m.w32(u32(M + 0x14), who); m.w32(u32(M + 0x20), at4);
  }
  // all in the figures `fig` but the manager; the count at `cnt`
  function toAll(m, c, t, M, who, match, fig, cnt, other, side) {
    const r = c.r, base = u32(who !== m.u32(u32(match + 0x10)) ? 0x688 : 0);
    if (side) r.ebp = base; else m.w32(u32(cnt + 8), base);
    m.w32(cnt, 0);
    for (let i = 0; i < 0x17; m.w32(cnt, ++i)) {
      const p = r.edi = u32((i << 6) + base + fig + 0x668), pl = () => c.A(0x008c3d00, p);
      if (m.u32(u32(p + 4)) === NONE || pl() === 0) continue;
      if (c.A(0x0074f5b0, who, 1) !== 0) {
        if (other !== 0) no(other);
        const x = c.A(SAME, vb(m, c.A(0x0074f5b0, who, 1), 4));
        r.ebx = x;
        if (pl() === x) continue;
      }
      if (c.x(pl(), 0x144) !== 0) continue;
      c.A(0x00657b40, t, c.under([M], pl), M);
    }
  }
  // a club's repute in a cup far over its own (`rowsRep`: his row's), before
  // the manager's: is the row's below what the competition asks
  function below(m, c, who, of) {
    if (m.u32(u32(who + 0x20)) !== 0) return false;
    return i16(c.A(0x00754570, c.A(0x0074d2e0, who))) < i16(of) * 0x1f4;
  }
  // a nation's competition (its own at +0x4c): the weights of the three
  // reputes at a and b; less at b for a manager from abroad
  function nation(m, c, who, a, one, b, own) {
    h('nation');
    c.under([1], () => m.w32(a, one));
    const x = c.A(0x0074f5b0, who, 1);
    m.w32(b, (c.A(0x00723610, vb(m, x, 4), who, 1, 1) & 0xff) !== 0 ? one : own);
  }
  // the row's repute goes up to what the competition asks, `most` at a time
  function upTo(m, c, who, need, most) {
    const up = i32(need) > most ? most : need;
    c.A(0x007545e0, c.under([up], () => c.A(0x0074d2e0, who)), up);
  }
  // the one the club's row keeps at +0xb4 (its other man) told as well
  function tellOther(m, c, t, who, M) {
    if (c.A(0x0074d2e0, who) === 0 || m.u32(u32(c.A(0x0074d2e0, who) + 0xb4)) === 0) return;
    h('a3b3');
    const x = m.u32(u32(c.A(0x0074d2e0, who) + 0xb4));
    c.A(0x00657b40, t, c.under([M], () => c.A(SAME, vb(m, x, 4))), M);
  }
  // 0065a710: a match in a cup of the club's: its manager's three reputes
  // move, the news of it
  def(0x0065a710, 3, 'none', (R, t, who, match, fig) => {
    const m = R.m, E = R.sp, M = u32(E - 0x40);
    t = u32(t); who = u32(who); match = u32(match); fig = u32(fig);
    const done = seh(R, E, 0x00a69f58);
    try {
      save(R, u32(E - 0x50), 'esi', 'edi');
      m.w32(u32(E - 0x50), t);
      if (who === 0 || match === 0 || fig === 0) return;                    // untested
      save(R, u32(E - 0x58), 'ebx', 'ebp');
      const cp = m.u32(u32(match + 4)), r = regs(R, { esi: who, edi: match, ebp: cp }), c = caller(R, u32(E - 0x60), r);
      m.w32(u32(E - 0x44), cp);
      if (c.A(0x0074d2e0, who) !== 0 && m.u32(u32(who + 0x20)) === 0) {
        h('a76d');
        r.ebx = lo16(r.ebx, m.u16(u32(cp + 0x60)));
        if (below(m, c, who, m.u16(u32(cp + 0x60)))) {
          h('a792');
          const own = m.i16(u32(who + 0x48));
          r.ebx = u32(own);
          upTo(m, c, who, u32(m.i16(u32(cp + 0x60)) * 0x1f4 - own), 0x15e);
        }
      }
      matchNews(m, c, M, 1, who, cp);
      m.w32(u32(E - 4), 0);
      const man = () => c.A(0x0074f5b0, who, 1);
      let x = man();
      if (x !== 0 && c.X(man(), 0x1c) !== 0 && c.A(SAME, vb(m, man(), 4)) !== 0) {
        h('a863');
        if (m.u32(u32(cp + 0x4c)) !== 0) nation(m, c, who, u32(E - 0x48), 1, u32(E - 0x4c), 3);
        else { m.w32(u32(E - 0x48), 3); m.w32(u32(E - 0x4c), 3); }
        const rep = () => c.A(0x00722010, vb(m, man(), 4)), of = i16(m.u16(u32(cp + 0x60)));
        // one repute: `slot` reads it, `add` moves it
        const move = (slot, at0, ra, add) => {
          const p = rep(), k = slot === 0xc ? 3 : m.i16(u32(E - (slot === 8 ? 0x48 : 0x4c)));
          r.edi = lo16(r.edi, of);
          if (slot === 0x10) r.ebx = u32(k);
          if (slot === 8) r.ebp = u32(k);
          const was = i16(c.X(p, slot));
          r.edi = u32(div(was * (0xa - k) + of * k * 0x1f4, 0xa));
          m.w32(at0, of * k * 0x64);
          let n = u32(c.ftol(ra, of * k * 0x64 * f64(m, 0x00bfc690)));
          if (slot === 8) r.ebp = n; else r.ebx = n;
          if (slot === 0xc) m.w32(at0, n);
          if (i32(n) <= i32(r.edi) - i16(c.X(rep(), slot))) {
            h('less:' + slot);
            n = r.edi = u32(r.edi - i16(c.X(rep(), slot)));
            r[slot === 8 ? 'ebp' : 'ebx'] = n;
            if (slot === 0xc) m.w32(at0, n);
          }
          if (m.u8(u32(who + 0x24)) !== 1 && i32(c.X(vb(m, man(), 4), 0x1cc, 1)) < 0x16d) {
            h('far:' + slot);
            n = r[slot === 8 ? 'ebp' : 'ebx'] = u32(div(Math.imul(c.X(vb(m, man(), 4), 0x1cc, 1), n), 0x16d));
            if (slot === 0xc) m.w32(at0, n);
          }
          c.under([n], () => c.A(add, rep(), n));
          return n;
        };
        move(0xc, u32(E + 4), 0x0065a90a, 0x006165e0);
        const b = move(0x10, u32(E - 0x4c), 0x0065aa5a, 0x00616620);
        const d = move(8, u32(E - 0x44), 0x0065aba2, 0x00616660);
        c.A(0x0074f750, who, m.u32(u32(E + 4)), b, d);
        x = man();
        c.A(0x00657b40, t, c.under([M], () => c.A(SAME, vb(m, x, 4))), M);
        const part = r.edi = c.A(PART, null, m.u8(0x00d0d314));
        const row = c.A(0x0074d2e0, who);
        if (row !== 0 && part !== 0) {
          const rec = r.edi = c.A(0x00612b10, part, row);
          if (rec !== 0) {
            h('acda');
            const f = m.i16(u32(m.u32(u32(match + 4)) + 0x60)), k = r.ebx = u32(f * (f * 0x2ee - 0x1f4 > m.i16(u32(who + 0x48)) ? 0x4b : 0x19));
            c.A(0x004222b0, rec, k, 0);
            c.A(0x00422320, rec, k, 0);
          }
        }
        r.edi = match;
      }
      tellOther(m, c, t, who, M);
      toAll(m, c, t, M, who, match, fig, u32(E + 8), 0, true);
    } finally { done(); }
  });
  // 0065ae50: the same when it is lost
  def(0x0065ae50, 3, 'none', (R, t, who, match, fig) => {
    const m = R.m, E = R.sp, M = u32(E - 0x40);
    t = u32(t); who = u32(who); match = u32(match); fig = u32(fig);
    const done = seh(R, E, 0x00a69f58);
    try {
      save(R, u32(E - 0x50), 'esi', 'edi');
      m.w32(u32(E - 0x50), t);
      if (who === 0 || match === 0 || fig === 0) return;                    // untested
      save(R, u32(E - 0x58), 'ebx', 'ebp');
      const cp = m.u32(u32(match + 4)), r = regs(R, { esi: who, edi: match, ebx: cp }), c = caller(R, u32(E - 0x60), r);
      m.w32(u32(E - 0x44), cp);
      if (c.A(0x0074d2e0, who) !== 0 && m.u32(u32(who + 0x20)) === 0) {
        h('aead');
        const ask = m.i16(u32(cp + 0x60)) * 0x1f4, own = m.i16(u32(who + 0x48));
        r.ebp = u32(own);
        if (own < ask) { h('aec5'); upTo(m, c, who, u32(ask - own), 0xc8); }
      }
      matchNews(m, c, M, 2, who, cp);
      m.w32(u32(E - 4), 0);
      const man = () => c.A(0x0074f5b0, who, 1);
      if (man() !== 0 && c.X(man(), 0x1c) !== 0 && c.A(SAME, vb(m, man(), 4)) !== 0) {
        // its manager's three reputes go down
        h('af8c');
        if (m.u32(u32(cp + 0x4c)) !== 0) nation(m, c, who, u32(E - 0x48), 1, u32(E - 0x4c), 2);
        else { m.w32(u32(E - 0x48), 2); m.w32(u32(E - 0x4c), 2); }
        const rep = () => c.A(0x00722010, vb(m, man(), 4)), of = () => m.i16(u32(cp + 0x60));
        const move = (slot, at0, ra, add) => {
          const p = rep(), k = slot === 0xc ? 2 : m.i16(u32(E - (slot === 8 ? 0x48 : 0x4c)));
          r.edi = lo16(r.edi, of());
          if (slot !== 0xc) r.ebp = u32(k);
          const was = i16(c.X(p, slot));
          r.edi = u32(div(slot === 0xc ? (was + of() * 0x7d) * 8 : was * (0xa - k) + of() * k * 0x1f4, 0xa));
          m.w32(at0, of() * k * 0x64);
          let n = u32(c.ftol(ra, of() * k * 0x64 * f64(m, 0x00bfc690)));
          if (slot === 0x10) r.ebx = n; else r.ebp = n;
          if (slot === 0xc) m.w32(at0, n);
          if (i32(n) <= i32(r.edi) - i16(c.X(rep(), slot))) {
            h('less:' + slot);
            n = r.edi = u32(r.edi - i16(c.X(rep(), slot)));
            r[slot === 0x10 ? 'ebx' : 'ebp'] = n;
            if (slot === 0xc) m.w32(at0, n);
          }
          if (m.u8(u32(who + 0x24)) !== 1 && i32(c.X(vb(m, man(), 4), 0x1cc, 1)) < 0x16d) {
            h('far:' + slot);
            n = r[slot === 0x10 ? 'ebx' : 'ebp'] = u32(div(Math.imul(c.X(vb(m, man(), 4), 0x1cc, 1), n), 0x16d));
            if (slot === 0xc) m.w32(at0, n);
          }
          c.A(add, c.under([n], rep), n);
          return n;
        };
        move(0xc, u32(E + 4), 0x0065b02d, 0x006165e0);
        const b = move(0x10, u32(E - 0x4c), 0x0065b17d, 0x00616620);
        const d = move(8, u32(E - 0x44), 0x0065b2c9, 0x00616660);
        c.A(0x0074f750, who, m.u32(u32(E + 4)), b, d);
        const x = man();
        c.A(0x00657b40, t, x !== 0 ? vb(m, x, 4) : 0, M);
        r.edi = match;
      }
      tellOther(m, c, t, who, M);
      toAll(m, c, t, M, who, match, fig, u32(E + 8), 0, true);
    } finally { done(); }
  });
  // 00659c20: the same when it is won
  def(0x00659c20, 3, 'none', (R, t, who, match, fig) => {
    const m = R.m, E = R.sp, F = u32((E - 4) & ~7), M = u32(F - 0x44);
    t = u32(t); who = u32(who); match = u32(match); fig = u32(fig);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, F, 0x00a69ef0);
    try {
      save(R, u32(F - 0x5c), 'ebx', 'esi', 'edi');
      m.w32(u32(F - 0x4c), t);
      if (who === 0 || match === 0 || fig === 0) return;                    // untested
      const cp = m.u32(u32(match + 4)), r = regs(R, { esi: who, ebx: match, ebp: u32(E - 4) }), c = caller(R, u32(F - 0x68), r);
      m.w32(u32(F - 0x5c), cp);
      const of = m.u16(u32(cp + 0x60)), row = () => c.A(0x0074d2e0, who), S = u32(F - 0x68);
      if (row() !== 0) {
        r.edi = lo16(r.edi, of);
        if (below(m, c, who, of)) {
          // the club's own repute goes up to what the competition asks
          h('9cb0');
          const own = m.i16(u32(who + 0x48)), need = u32(i16(of) * 0x1f4 - own);
          const up = i32(need) > 0x1c2 ? 0x1c2 : need;                      // (0x1c2: untested)
          r.edi = u32(own);
          c.A(0x007545e0, c.under([up], row), up);
          r.edi = lo16(r.edi, of);
          if (i16(c.A(0x00754570, row())) < i16(of) * 0x1f4) {
            // still below: half way to it at once
            h('9d1b');                                                      // untested
            const half = u32(Math.imul((r.edi = lo16(r.edi, of)), 0xfa) + div(i16(c.A(0x00754570, row())), 2));
            r.edi = u32(Math.imul(r.edi, 0xfa));
            c.A(0x007545a0, c.under([half], row), half);
          }
        }
      }
      matchNews(m, c, M, 0, who, cp);
      m.w32(u32(F - 4), 0);
      const man = () => c.A(0x0074f5b0, who, 1), its = () => vb(m, man(), 4);
      if (man() !== 0 && c.X(man(), 0x1c) !== 0 && c.A(SAME, its()) !== 0) {
        h('9ddb');
        r.edi = cp;
        if (m.u32(u32(cp + 0x4c)) !== 0) {
          // a nation's competition: less for a manager from abroad
          h('9de6');
          nation(m, c, who, u32(S + 0x20), 2, u32(S + 0x10), 5);
        } else { m.w32(u32(S + 0x20), 5); m.w32(u32(S + 0x10), 5); }
        // his three reputes: slot 0xc, 0x10, 8; at0 where the sum is kept
        const move = (slot, at0, keep, ra, add) => {
          const k = slot === 0xc ? 5 : m.i16(at0);
          const p = c.A(0x00722010, its());
          r.edi = lo16(r.edi, of);
          if (slot !== 0xc) r.ebx = u32(k);
          const was = i16(c.X(p, slot)), f = i16(of);
          r.edi = u32(div(was * (0xa - k) + f * k * 0x1f4, 0xa));
          m.w32(at0, u32(f * k * 0x64));
          let n = r.ebx = u32(c.ftol(ra, f * k * 0x64 * f64(m, 0x00bfc690)));
          if (keep) m.w32(at0, n);
          if (i32(n) <= i32(r.edi) - i16(c.X(c.A(0x00722010, its()), slot))) {
            h('9eba:' + slot);
            r.edi = u32(r.edi - i16(c.X(c.A(0x00722010, its()), slot)));
            if (keep) m.w32(at0, r.edi);
            n = r.ebx = r.edi;
          }
          if (m.u8(u32(who + 0x24)) !== 1 && i32(c.X(its(), 0x1cc, 1)) < 0x16d) {
            h('9f0e:' + slot);
            n = r.ebx = u32(div(Math.imul(c.X(its(), 0x1cc, 1), n), 0x16d));
            if (keep) m.w32(at0, n);
          }
          c.A(add, c.under([n], () => c.A(0x00722010, its())), n);
          return n;
        };
        move(0xc, u32(S + 0x18), true, 0x00659e8a, 0x006165e0);
        move(0x10, u32(S + 0x10), true, 0x00659fe2, 0x00616620);
        const v = move(8, u32(S + 0x20), false, 0x0065a13a, 0x00616660);
        c.A(0x0074f750, who, m.u32(u32(S + 0x18)), m.u32(u32(S + 0x10)), v);
        r.ebx = match;
      }
      if (man() !== 0 && c.A(SAME, its()) !== 0) {
        const x = man();
        c.A(0x00657b40, t, c.under([M], () => c.A(SAME, vb(m, x, 4))), M);
      }
      if (man() !== 0 && c.A(0x00722010, its()) !== 0) {
        h('a2a3');
        const rec = r.edi = c.A(0x00654f30, c.A(0x00722010, its()));
        if (rec !== 0) {
          m.w16(u32(rec + 0x98), m.u16(u32(rec + 0x98)) + 1);
          m.w32(u32(S + 0x20), u32(i16(of)));
          const pow = (node ? require('../core/crt-pow.js') : root.CMCrtPow).ciPow;
          const n = c.ftol(0x0065a2f4, pow(i16(of), f64(m, 0x00bfc7a8)) * f64(m, 0x00ab5ec8));
          const add = o => m.w32(u32(rec + o), m.u32(u32(rec + o)) + n);
          add(0xcc); add(0xe0);
          add(m.u8(u32(who + 0x24)) === 1 ? 0xd4 : 0xd0);
        }
        const part = r.edi = c.A(PART, null, m.u8(0x00d0d314)), x = row();
        if (part !== 0 && x !== 0) {
          const e = r.ebx = c.A(0x00612b10, part, x);
          if (e !== 0) {
            h('a353');
            const f = i16(of), k = r.edi = u32(f * (f * 0x1f4 + 0xfa > m.i16(u32(who + 0x48)) ? 0x7d : 0x4b));
            c.A(0x004222b0, e, k, 0);
            c.A(0x00422320, e, k, 0);
          }
          r.ebx = match;
        }
      }
      tellOther(m, c, t, who, M);
      toAll(m, c, t, M, who, match, fig, u32(F - 0x50), 0, false);
      if (row() !== 0) squads(m, c, who, S);
    } finally { done(); }
  });
  // a cup won, seen by everybody of the club's squads but the manager: a
  // spirit up by 0x64 at most; one who has been here long talks of a contract
  function squads(m, c, who, S) {
    const r = c.r, row = () => c.A(0x0074d2e0, who);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(S + 0x1c), 0);
    let k = 0;
    while (k < m.i8(u32(row() + 0x60))) {
      const sq = c.X(u32(row() + 0x58), 0x24, m.u32(u32(S + 0x1c)));
      m.w32(u32(S + 0x20), sq);
      if (sq !== 0) {
        m.w32(u32(S + 0x18), 0);
        for (let i = 0; i < m.i16(u32(sq + 0x64)); m.w32(u32(S + 0x18), ++i)) one(sq, i);
      }
      r.ebx = lo(r.ebx, ++k);
      m.w8(u32(S + 0x1c), k);
    }
    function one(sq, i) {
      const e = r.edi = c.X(u32(sq + 0x5c), 0x24, i);
      if (e === 0 || c.x(vb(m, e, 4), 0x144) !== 0) return;
      if (c.A(0x0074f5b0, who, 1) !== 0) {
        r.ebx = c.A(SAME, vb(m, c.A(0x0074f5b0, who, 1), 4));
        if (c.A(SAME, vb(m, e, 4)) === r.ebx) return;
      }
      if (c.a(0x0074ecf0, who, 1) !== 0) return;
      const con = r.ebx = c.X(vb(m, e, 4), 0xe4, sq);
      if (con === 0) return;
      const v = m.i8(u32(con + 0x30)) + 0x64;
      if (v < -0x64) no(0x0065a5af);
      m.w8(u32(con + 0x30), v > 0x64 ? 0x64 : v);
      const kind = i8(c.X(con, 0x20));
      if (kind <= 0 || (kind > 3 && kind !== 5)) return;
      const D = u32(S + 0x10), state = u32(S + 0x64), from = c.A(0x004c4610, con, D);
      m.w8(state, 1);
      const days = i32(c.A(0x00975770, DATE, from));
      m.w8(state, 0);
      m.w32(D, DATE_VT);
      if (days <= 0x12c) return;
      h('a618');
      const a = m.u8(0x00d0d310), part = r.ebx = c.A(PART, null, a);
      m.w32(u32(S - 4), a);
      c.esp = u32(S - 4);
      c.A(PART, null, m.u8(0x00d0d30f));
      c.esp = S;
      const same = c.under([0], () => c.A(SAME, vb(m, e, 4))), own = c.under([same, 0], row);
      const q = c.A(0x0067b570, part, own, same, 0);
      if (q === 0 || m.u32(u32(q + 0x1c)) !== m.u32(u32(q + 0x14))) return;
      h('a666');
      const one = [m.u32(0x00ab62b8), m.u32(0x00ab62bc)], p = vb(m, e, 4);
      r.ebx = m.u32(p);
      c.X(p, 0x1d8, c.under([0, ...one, 0, 0, 0, 0], row), 0, ...one, 0, 0, 0, 0);
    }
  }
  // 006b5080, 006b5120 and 006b51c0 (thiscall on the attendance's figures;
  // a stage's round, the match; ret 8): won, drawn, lost
  for (const [a, kind] of [[0x006b5080, 0], [0x006b5120, 1], [0x006b51c0, 2]]) {
    def(a, 2, 'none', (R, t, rd, match) => {
      const m = R.m, E = R.sp, M = u32(E - 0x2c);
      rd = u32(rd);
      const done = seh(R, E, 0x00a6c498);
      m.w32(M, 0x00bff034); m.w32(u32(M + 4), 0x00add61c); m.w32(u32(M + 0x14), 0);
      m.w16(u32(M + 0xa), m.u16(DATE + 6)); m.w16(u32(M + 8), m.u16(DATE + 4)); m.w8(u32(M + 0xc), m.u8(DATE + 8));
      m.w32(u32(M + 0x18), m.u32(u32(match + 4)));
      m.w32(u32(E - 4), 0);
      m.w8(u32(M + 0x10), kind);
      if (rd !== 0 && m.u32(u32(rd + 0x20)) === 0) {
        h('6b50ec');
        caller(R, M, regs(R)).A(0x006b2ef0, m.u32(u32(t + 0x18)), u32(m.u32(u32(m.u32(u32(rd + 0x1c)) + 0x54)) + 0xc), M, 0);
      }
      done();
    });
  }

  // 0061edb0 (thiscall on the talks about pay; a club, how good an offer, a
  // number; ret 0xc): is it one to talk of. The club's state gives a number
  // drawn: [of how many, from]
  // (where the first stands; the second 0xd bytes on, but once 8)
  const ODDS = [
    null,
    [0x0061ef42, 0x0061ef2e, 0x0061eecb, 0x0061eee4, 0x0061eefd, 0x0061ef1a],
    [0x0061f0d4, 0x0061f0b7, 0x0061ef86, 0x0061ef9f, 0x0061efb8, 0x0061efd5],
    [0x0061f1dc, 0x0061ef1a, 0x0061f014, 0x0061f02d, 0x0061f04a, 0x0061f145],
    [0x0061efd5, 0x0061f0e5, 0x0061f085, 0x0061f09e, 0x0061f0b7, 0x0061f0d4],
    [0x0061f1dc, 0x0061ef1a, 0x0061f126, 0x0061f02d, 0x0061f04a, 0x0061f145],
    [0x0061f145, 0x0061f1f0, 0x0061f197, 0x0061f1ad, 0x0061f1c3, 0x0061f1dc]];
  const odds = a => [imm(a), imm(a + (a === 0x0061f145 ? 8 : 0xd))];
  const KIND = { 0: 0, 3: 0, 0xa: 1, 0xb: 1, 4: 2, 7: 3, 6: 4, 5: 5 };
  def(0x0061edb0, 3, 'u8', (R, t, club, how, sum) => {
    const m = R.m, E = R.sp, M = u32(E - 0xf4);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a684fb);
    try {
      save(R, u32(E - 0xf4), 'ebp', 'esi');
      if (club === 0) no(0x0061edda);
      save(R, u32(E - 0xfc), 'ebx', 'edi');
      const r = regs(R, { esi: club, ebp: t }), c = caller(R, u32(E - 0x104), r);
      const part = r.edi = c.A(PART, null, m.u8(0x00d0d314));
      c.A(0x0041e050, M);
      m.w32(u32(E - 4), 0);
      c.A(0x0041c5c0, M, club);
      const st = m.u8(u32(E - 0xb9)), was = m.u8(u32(E - 0xba)), never = [8, 9, 2, 1];
      r.ebx = lo(r.ebx, st);
      const w = how & 0xff;
      if (!never.includes(st) && !never.includes(was)
        && c.A(0x0074d2e0, club) !== 0 && part !== 0
        && c.A(0x00612b10, part, c.A(0x0074d2e0, club)) !== 0
        && c.a(0x0061e7c0, t, club) !== 0) {
        const k = KIND[st];
        if (k !== undefined && w >= 1 && w <= 6) {
          const o = odds(ODDS[w][k]);
          h('odds:' + w + ':' + k);
          const n = c.A(RAND, RNG, o[0]) + o[1];
          m.w32(u32(E - 4), NONE);
          if (i32(sum) >= i32(n)) { h('f16a'); c.A(0x00420ef0, M); return 1; }
        }
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x00420ef0, M);
      return 0;
    } finally { done(); }
  });
  // 0061e7c0 (thiscall on them; the club; ret 4): has the board a man for
  // what the club's state asks
  const ASKS = { 3: 3, 4: 4, 6: 6, 7: 7, 0xa: 0xa, 0xb: 0xb };
  def(0x0061e7c0, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, M = u32(E - 0xf4);
    club = u32(club);
    const done = seh(R, E, 0x00a684fb);
    try {
      save(R, u32(E - 0xf4), 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, u32(E - 0xfc), r);
      let x = r.esi = c.A(PART, null, m.u8(0x00d0d314));
      c.A(0x0041e050, M);
      r.edi = club;
      m.w32(u32(E - 4), 0);
      c.A(0x0041c5c0, M, club);
      let ok = 0;
      if (x !== 0) {
        x = r.esi = c.A(0x00612b10, x, c.A(0x0074d2e0, club));
        const st = m.u8(u32(E - 0xb9));
        if (x !== 0 && (st === 0 || st === 5)) {
          h('e7:' + st);
          const v = o => i8(c.A(0x0041c840, x, st, m.u32(u32(E - o))));
          if (st === 0) ok = v(0xbc) <= 0 && v(0xbb) !== 0 ? 1 : 0; else ok = v(0xbc) !== 0 && v(0xbb) >= 0 ? 1 : 0;
        }
        if (x !== 0 && ASKS[st] !== undefined) {
          h('e7:' + st);
          const v = o => i8(c.A(0x0041c840, x, ASKS[st], m.u32(u32(E - o))));
          if (v(0xbc) <= 0 && v(0xbb) >= 0) ok = 1;
        }
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x00420ef0, M);
      return ok;
    } finally { done(); }
  });
  // 0061e4b0, 0064a170 and 007824d0's like: news given up, only the tables
  // of its parts put back
  def(0x0061e4b0, 0, 'none', (R, t) => {
    const w = (o, v) => R.m.w32(u32(t + o), v);
    w(0x6c, DATE_VT); w(0x60, 0x00ab534c); w(0x48, 0x00ab534c); w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
  });
  def(0x0064a170, 0, 'none', (R, t) => {
    const w = (o, v) => R.m.w32(u32(t + o), v);
    w(0x54, DATE_VT); w(0x40, DATE_VT); w(0x2c, 0x00ab534c); w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
  });
  drops(0x0064a150, 0x0064a170);

  // 00626470 (thiscall on the news of a match; the match with its figures;
  // ret 4): a player of great repute who played well (his mark, his goals), or
  // else one who played badly, told
  def(0x00626470, 1, 'none', (R, t, a) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a);
    const done = seh(R, E, 0x00a68711);
    try {
      const w = (o, v) => m.w32(u32(E - o), v), wb = (o, v) => m.w8(u32(E - o), v), g = o => m.u32(u32(E - o));
      save(R, u32(E - 0x144), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: a, edi: 0 }), c = caller(R, u32(E - 0x154), r);
      w(0x108, t);
      if (a === 0) return;                                                  // untested
      const mt = r.esi = u32(a + 4), pn = m.u8(0x00d0d30e);
      w(0x118, 0); w(0x114, 0); wb(0x11c, 0xff); w(0xe8, 0);
      const p0 = c.A(PART, null, pn);
      w(0xc4, p0);
      const p1 = c.under([pn], () => c.A(PART, null, m.u8(0x00d0d30c)));
      if (p1 !== 0 && m.u32(u32(p1 + 8)) !== 0 && c.A(0x007ce5f0, m.u32(u32(p1 + 8))) !== 0 && m.u32(u32(mt + 8)) !== 0) {
        w(0xe8, m.u32(u32(mt + 8)));
      }
      const cp = m.u32(u32(mt + 4));
      if (cp === 0 || c.x(cp, 0x58) !== 0) return;                          // untested
      w(0xc0, 0x00ae0f88); w(0xbc, 0x00ae0f78); w(0xb8, NONE); w(0xb4, 0); w(0xb0, 0); w(0xac, 0);
      w(4, 0);
      c.A(0x007b17a0, mt, u32(E - 0xc0), 1);
      w(0xfc, m.u32(0x00ab5ee0)); w(0xf8, m.u32(0x00ab5ee4));
      const cnts = u32(a + 0x5a8), sides = r.esi = u32(mt + 0x10);
      w(0x140, cnts);
      wb(0xf4, 0); wb(0xf0, 0);
      for (const o of [0x10c, 0x104, 0x128, 0xec, 0x12c]) w(o, 0);
      for (const o of [0x130, 0x141, 0x142, 0x144, 0xe4, 0x138, 0x143]) wb(o, 0);
      w(0xc8, sides); w(0x134, sides); w(0x120, u32(0xfffffa58 - a));
      // one of a side's entries: a player of repute, or 0
      const entry = (e, pr, vr) => {
        const id = m.i32(u32(e + 0x66c));
        if (id === -1) return 0;
        const L = m.u32(PEOPLE);
        const l = m.u32(L), own = id < m.i32(u32(L + 0x14));
        if (own) h('6642');                                                 // untested
        const p = r[pr] = own ? c.X(u32(L + 0xc), 0x24, id) : id < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : 0;
        if (p === 0 || c.A(0x007220f0, p) === 0 || c.X(c.A(0x007220f0, p), 0x80) === 0 || c.x(p, 0x144) !== 0
          || c.A(0x00722050, p) === 0) return 0;
        const q = r[vr] = c.A(0x00722050, p);
        if (q === 0 || i16(c.X(q, 0x10)) <= 0x1388) return 0;
        // his figures by value, a flag for the first eleven, the attendance
        const T = u32(E - 0x19c), att = m.u16(u32(a + 0xe2));
        const first = lo(m.u32(q), i16(g(0x13c)) < 0xb ? 1 : 0);
        w(0x100, T);
        c.under([...new Array(16).fill(undefined), first, att], () => c.A(0x00620240, T, u32(e + 0x668)));
        const by = [];
        for (let i = 0; i < 16; i++) by.push(m.u32(u32(T + 4 * i)));
        return i8(c.A(0x00623650, t, ...by, first, att)) < 0x50 ? 0 : p;
      };
      const both = (each, end) => {
        for (let side = 0; side < 2; side++) {
          const s = m.u32(g(0x134));
          w(0x124, s);
          if (s !== 0) {
            w(0x13c, 0);
            const cnt = m.i8(g(0x140));
            if (cnt > 0) {
              w(0x110, u32(g(0x120) + g(0x140)));
              do {
                each(u32((i16(g(0x13c)) << 6) + g(0x110) + a), s);
                w(0x13c, g(0x13c) + 1);
              } while (i16(g(0x13c)) < m.i8(g(0x140)));
            }
          }
          const n = m.u8(u32(E - 0x143)) + 1, x = u32(g(0x134) + 8), y = u32(g(0x140) + 0x688);
          end(x, y);
          wb(0x143, n); w(0x134, x); w(0x140, y);
        }
      };
      // the one the news will be about, his club and the other one
      const by8 = o => m.u8(u32(E - o));
      const kept = (e, p, v) => {
        w(0x128, p);
        w64(m, u32(E - 0xfc), v);
        w(0x118, g(0x124));
        const n = by8(0x143);
        w(0x114, m.u32(u32(a + 0x14 + (n === 0 ? 8 : 0))));
        wb(0x11c, n);
      };
      both(e => {
        r.esi = e;
        if (entry(e, 'edi', 'ebx') === 0) return;
        h('671b');
        r.ebp = m.u8(u32(e + 0x68a));
        if (r.ebp > 8) {
          h('672b');
          r.ebp = u32(r.ebp + m.u8(u32(e + 0x676)));
          const x = c.X(r.edi, 0xe4, g(0x124));
          if (x !== 0 && m.i8(u32(x + 0x32)) >= 4) {
            h('6755');
            const f = r.ebx = c.A(0x007cb1f0, r.ebx), fig = a => C(R, u32(c.esp - 4), r, a, f);
            if (!(fig(0x0061e3c0) < f64(m, 0x00becc58)) && !(fig(0x007c87b0) < f64(m, 0x00aff000))
              && c.A(0x00982790, 0x00eee510, 5) === 0 && i32(r.ebp) >= i32(g(0xec))) {
              h('679c');                                                    // untested
              w(0xec, r.ebp);
              kept(e, r.edi, fig(0x007c87b0));
              wb(0x141, m.u8(u32(e + 0x68a))); wb(0x144, m.u8(u32(e + 0x676)));
            }
          }
        }
      }, (x, y) => { r.edi = x; r.esi = y; });
      if (g(0x128) !== 0) {
        h('683e');                                                          // untested
        const mark = m.i8(u32(E - 0x141)), v = f64(m, u32(E - 0xfc));
        wb(0xe4, by8(0x144));
        wb(0x130, mark);
        wb(0x138, v < f64(m, 0x00bf6028) ? 5 : v < f64(m, 0x00bf6020) ? 6 : v < f64(m, 0x00bf6018) ? 7 : 8);
        if (mark > 9) wb(0x130, 9); else if (mark < 5) wb(0x130, 5);
        tell();
        return;
      }
      wb(0x143, 0); w(0x140, cnts); w(0x134, g(0xc8));
      both((e, s) => {
        r.ebx = e;
        const p = entry(e, 'esi', 'edi');
        if (p === 0) return;
        r.ebp = m.u8(u32(e + 0x68a));
        if (r.ebp > 5) return;
        h('6a1b');
        const x = c.X(p, 0xe4, s);
        if (x !== 0 && m.i8(u32(x + 0x32)) >= 4) {
          h('6a3c');
          const f = r.edi = c.A(0x007cb1f0, r.edi);
          if (!(C(R, u32(c.esp - 4), r, 0x0061e3c0, f) < f64(m, 0x00becc58))
            && !(C(R, u32(c.esp - 4), r, 0x007c87b0, f) > f64(m, 0x00bf6010))
            && c.A(0x00982790, 0x00eee510, 5) === 0 && i32(r.ebp) <= i32(g(0x12c))) {
            h('6a7d');                                                      // untested
            w(0x12c, r.ebp);
            kept(e, p, C(R, u32(c.esp - 4), r, 0x007c87b0, f));
            wb(0x142, m.u8(u32(e + 0x68a)));
          }
        }
      }, x => { r.esi = x; });
      if (g(0x128) === 0) return;
      h('6b1b');                                                            // untested
      if (by8(0x142) !== 0 && g(0x12c) !== 0) {
        wb(0x138, f64(m, u32(E - 0xfc)) > f64(m, 0x00bf6008) ? 9 : 0xa);
        wb(0x130, 5);
      }
      tell();

      function tell() {
        if (by8(0x144) !== 0) {
          // (his goals looked for: one is kept only below 0, so none is)
          h('6b6b');
          const n = () => m.i8(u32(a + 0x59c));
          w(0x12c, 0); w(0x120, 0); wb(0x141, 0); wb(0x142, 0); wb(0x144, 0);
          const A = u32(E - 0x170);
          for (let i = 0; i < n(); wb(0x144, ++i)) {
            const f = u32(a + i * 24 + 0xec);
            for (const to of [u32(E - 0xe0), A]) {
              m.w32(to, 0x00bf5168);
              for (const o of [4, 5, 6, 0xc]) m.w8(u32(to + o), m.u8(u32(f + o)));
              for (const o of [8, 0x10, 0x14]) m.w32(u32(to + o), m.u32(u32(f + o)));
            }
            m.w32(u32(A + 0x18), a);
            wb(4, 1);
            w(0x100, A);
            c.esp = A;
            const p = c.A(0x00620360, t, ...[0, 1, 2, 3, 4, 5].map(j => m.u32(u32(A + 4 * j))), a);
            c.esp = u32(E - 0x154);
            if (p === g(0x128) && m.u32(u32(a + 0x14 + 8 * m.i8(u32(f + 4)))) === g(0x118) && m.u8(u32(f + 6)) === 1 && i32(g(0x12c)) < 0) no(0x00626c74);   // never: +0x12c is 0
            wb(4, 0);
            w(0xe0, 0x00ab534c);
          }
          wb(0xf0, by8(0x141)); wb(0xf4, by8(0x142));
          r.esi = g(0x12c); r.edi = g(0x120);
        } else { h('6cce'); r.esi = g(0x10c); r.edi = g(0x104); }
        const side = m.i8(u32(E - 0x11c));
        wb(0x10c, m.u8(u32(a + side * 0x688 + 0x5a9)));
        wb(0x104, m.u8(u32(a + (side === 0 ? 0x688 : 0) + 0x5a9)));
        const M = u32(E - 0xa8), x1 = r.esi, x2 = r.edi;
        c.A(0x006218d0, M);
        w(0x100, u32(E - 0x1a8));
        wb(4, 2);
        r.esi = g(0x118);
        c.A(0x00565cb0, M, ...[0x118, 0x114, 0x10c, 0x104, 0x11c].map(g), 0, 0, 0, g(0xe8), 0x00ae0f88, 0x00ae0f78, ...[0xb8, 0xb4, 0xb0, 0xac].map(g), 0, 0, 0,
          g(0xf4), g(0xf0), x1, x2, 0, 0, ...[0x128, 0x130, 0xe4, 0x138].map(g), NONE, NONE);
        c.A(0x00650040, g(0xc4), M, r.esi, 0xa);
      }
    } finally { done(); }
  });
  // 00623650 (thiscall; a player's figures by value, two more; ret 0x48)
  def(0x00623650, 18, 'u8', R => {
    const b = o => R.m.u8(u32(R.sp + o));
    const v = b(0x25) || b(0x21) || b(0x48);
    if (b(0x44) !== 0) { if (v !== b(0x48)) h('3692'); return v; }
    h('366f');
    return b(0x23) === 0 ? 0 : (v - b(0x23)) & 0xff;
  });
  // 00620240 (thiscall on a player's figures; others; ret 4): copied, but
  // for the bytes between its fields
  def(0x00620240, 1, 'u32', (R, t, from) => {
    const m = R.m;
    t = u32(t); from = u32(from);
    m.w32(t, 0x00bf5178);
    for (const o of [4, 0x2c]) m.w32(u32(t + o), m.u32(u32(from + o)));
    for (const o of [0xa, 0x24, 0x26, 0x28]) m.w16(u32(t + o), m.u16(u32(from + o)));
    const b = o => m.w8(u32(t + o), m.u8(u32(from + o)));
    b(8); b(9);
    for (let o = 0xc; o <= 0x22; o++) b(o);
    for (let o = 0x30; o <= 0x3c; o++) b(o);
    return t;
  });
  // 00629340 (thiscall on the news; a club, a match, a number and two more;
  // ret 0x14): the league's leader has slipped
  def(0x00629340, 5, 'none', (R, t, club, match, n, a4, rec) => {
    const m = R.m, E = R.sp, N = u32(E - 0x180), D = u32(E - 0x1bc), M = u32(E - 0xf4);
    club = u32(club); match = u32(match);
    const done = seh(R, E, 0x00a68891);
    try {
      save(R, u32(E - 0x1dc), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, u32(E - 0x1ec), r);
      m.w32(u32(E - 0x1dc), t);
      m.w32(u32(E - 0x1c0), c.A(PART, null, m.u8(0x00d0d30e)));
      c.A(0x00621a20, N);
      r.ebx = 0;
      m.w32(u32(E - 4), 0);
      m.w32(D, 0x00af2e54);
      noDate(m, u32(D + 4));
      m.w32(u32(D + 0x10), 0x00ae0f88); m.w32(u32(D + 0x14), 0x00ae0f78); m.w32(u32(D + 0x18), NONE);
      for (const o of [0x1c, 0x20, 0x24, 0x30, 0x2c]) m.w32(u32(D + o), 0);
      m.w32(u32(D + 0xc), NONE);
      r.esi = club;
      m.w8(u32(E - 4), 1);
      if (club === 0) return;                                               // untested
      r.edi = match;
      if (match === 0 || (n & 0xffff) === 0) return;                        // untested
      c.A(0x0041e050, M);
      m.w8(u32(E - 4), 2);
      c.A(0x0041c5c0, M, club);
      m.w8(u32(E - 0x1c8), m.u8(u32(E - 0xb9)));
      m.w8(u32(E - 0x1c4), m.u8(u32(E - 0xba)));
      if (c.A(0x0074d2e0, club) !== 0 && c.A(0x0074f5b0, club, 1) !== 0) {
        const lg = r.ebp = m.u32(u32(club + 0x30));
        if (lg !== 0 && c.x(lg, 0x1c, 1) !== 0) {
          h('947c');
          c.A(0x007b2290, match, club, D);
          const top = m.i32(u32(D + 0xc));
          if (top >= 0) {
            const x = c.A(0x004064a0, CLUBS, u32(top));
            if (x !== 0 && x === lg && c.a(0x0061e7c0, t, club) !== 0) {
              h('94c2');
              const at0 = o => u32(E - 0x1ec + o), d = o => m.u32(at0(o)), st = o => m.u8(at0(o));
              c.A(0x007b2290, match, club, D);
              m.w8(at0(0x18), c.A(0x007b6e70, lg, 0));
              r.edi = 0;
              m.w8(at0(0x14), 0);
              if (m.u32(u32(match + 4)) === lg) {
                h('94ef');
                r.edi = c.A(0x00621e20, t, club, at0(0x14), n);
                if (st(0x28) === 0xa || st(0x24) === 0xa) {
                  h('9518');                                                // untested
                  const org = () => c.A(0x0074d2f0, club);
                  const own = org() !== 0 && m.u32(u32(org() + 0x88)) !== 0 && c.X(m.u32(u32(org() + 0x88)), 8) !== 3;
                  if (own || m.u32(u32(club + 0x88)) !== 0) r.edi = 0;
                }
                if (m.i8(u32(lg + 0x78)) > 1) r.edi = 0;
                if (m.i8(at0(0x134)) <= 5) r.edi = 0;
              }
              m.w32(at0(0x1c), 0);
              m.w8(at0(0x20), 0);
              const who = r.edi === 0 && u32(rec) !== 0 ? c.A(0x006234c0, t, rec, club, at0(0x1c), at0(0x20)) : 0;
              const none = new Array(6).fill(undefined);
              c.under([...none, d(0x18), d(0x24), d(0x28), m.u32(u32(E + 0xc)), who, d(0x1c), d(0x20)], () => {
                const to = u32(c.esp);
                m.w32(at0(0x18), to);
                c.A(0x004c1950, to, u32(D + 0x10));
              });
              const by = [0, 1, 2, 3, 4, 5].map(i => m.u32(u32(E - 0x1ec - 0x34 + 4 * i)));
              const last = [0x18, 0x1c, 0x20, 0x24, 0x28, 0x2c, 0x30].map(o => m.u32(u32(E - 0x1ec - 0x34 + o)));
              c.A(0x0057f960, N, club, d(0x60), d(0x64), d(0x65), a4, 0, d(0x14), r.edi, ...by, ...last);
              c.A(0x0064fd50, d(0x2c), N, club, 0);
            }
          }
        }
      }
      m.w8(u32(E - 4), 1);
      c.A(0x00420ef0, M);
      c.A(0x004c18a0, D);
      c.A(0x0061e4b0, N);
    } finally { done(); }
  });
  // ---- the results kept in the season's files (007a6680) ---------------------------------------------

  // 007a6680 (thiscall on a match; a played one; ret 4): is it the one of
  // that number in the file
  def(0x007a6680, 1, 'u8', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o }), c = caller(R, u32(E - 8), r);
    if (o === 0) no(0x007a66f1);
    const x = c.A(0x007ce5e0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
    if (c.a(0x007dfdf0, x, m.u32(u32(t + 0x64)), o, t) === 0) no(0x007a66f1);
    const g = (p, a) => m.u32(u32(p + a)), w = (p, a) => m.u16(u32(p + a));
    if (m.u8(u32(t + 0x2c)) !== m.u8(u32(o + 0x30)) || w(t, 0x28) !== w(o, 0x2c) || w(t, 0x2a) !== w(o, 0x2e)
      || g(o, 0x14) !== g(t, 0x10) || g(o, 0x1c) !== g(t, 0x18)) no(0x007a66f1);
    c.A(0x007b1af0, u32(o + 4), t);
    return 1;
  });
  // 007dfdf0 (thiscall on the files; a number, where to put it, the match;
  // ret 0xc): read
  def(0x007dfdf0, 3, 'u8', (R, t, k, out, match) => {
    const m = R.m, E = R.sp, none = 0x007dfebf;
    t = u32(t); out = u32(out); match = u32(match);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: u32(k) }), c = caller(R, u32(E - 8), r);
    const g = o => m.u32(u32(t + o));
    if (u32(k) === NONE) no(none);
    if (g(0xa0) === u32(k) && (match === 0 || u32(t + 0x60) === u32(match + 0x24))) no(0x007dfe1b);
    save(R, u32(E - 8), 'ebx');
    // the part of the season's numbers it is in
    let i = 0;
    while (i !== 4 && !(i32(k) < m.i32(u32(t + 0xc + 0xc * i)) && i > 0)) i++;
    const n = r.edi = u32(k - g(0xc * i)), L = u32(t + 0x1308 + 0x10 * (i - 1));
    if (i32(n) >= m.i32(u32(L + 8))) no(none);
    c.X(u32(t + 0x12f8), 0x24, u32(E + 4), c.X(L, 0x24, n));
    const l = r.edi = c.A(0x007df110, g(0x12f4), m.u32(u32(E + 4)));
    if (l === 0) no(none);
    const p = m.u32(u32(l + 4));
    m.w32(u32(l + 0xc), p);
    const rec = r.esi = u32(t + 0x38);
    c.A(0x008c4450, rec, p !== 0 ? m.u32(p) : 0);
    c.A(0x004ca380, l);
    c.A(DELETE, null, l);
    if (rec !== out) c.A(0x008c4450, out, rec);
    return 1;
  });
  // 007df110 (thiscall on a season's two files; a number; ret 4): the match
  // of that number, as a list of one
  def(0x007df110, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp, F1 = u32(E - 0x448), F2 = u32(E - 0x884), X = u32(E - 0x898), O = u32(E - 0x8c4), bad = 0x007df2af;
    t = u32(t);
    const done = seh(R, E, 0x00a7bbf3);
    try {
      save(R, u32(E - 0x898), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x8a8), r);
      const g = o => m.u32(u32(E - o));
      c.A(0x00401110, F1);
      r.ebx = 0;
      m.w32(u32(E - 4), 0);
      c.A(0x00401110, F2);
      r.ebp = NONE;
      m.w32(X, 0x00becc2c); m.w32(u32(X + 4), NONE); m.w32(u32(X + 8), NONE);
      r.edi = u32(k);
      m.w8(u32(E - 4), 2);
      if (u32(k) === NONE) no(0x007df175);
      // a file opened by its folder's and its own name; `name` makes the third
      const open = (F, at0, name) => {
        m.w32(u32(E - 0x888), O);
        c.under([undefined, undefined, undefined, undefined, 3, 1, 0], name);
        return openAt(R, c, F, t, u32(t + at0), 3);
      };
      if (!open(F1, 0xc, () => {
        m.w32(O, 0x00ab60ac);
        m.w32(u32(O + 4), m.u32(u32(t + 0x88))); m.w32(u32(O + 8), m.u32(u32(t + 0x8c))); m.w16(u32(O + 0xc), m.u16(u32(t + 0x90)));
      })) no(bad);
      if (c.a(0x00975440, F1, u32(8 * k)) === 0) no(bad);
      if (c.x(X, 8, F1) === 0) no(bad);
      c.A(0x00975390, F1);
      if (g(0x890) === NONE) no(bad);
      const L = r.edi = c.A(NEW, null, 0x10);
      if (L === 0) no(bad);
      if (!open(F2, 0x48, () => {
        for (const o of [4, 8, 0xc]) m.w32(u32(L + o), 0);
        m.w16(L, 0);
        c.A(0x004350e0, O, u32(t + 0x84));
      })) no(0x007df29f);
      if (c.a(0x00975440, F2, g(0x894)) === 0) no(bad);
      const x = c.A(0x00429550, null, 0x12bc);
      m.w32(u32(E - 0x888), x);
      m.w8(u32(E - 4), 5);
      const rec = r.esi = x !== 0 ? c.A(0x008c4360, x) : 0;
      m.w8(u32(E - 4), 2);
      if (rec === 0) no(0x007df2b3);
      if (c.x(rec, 8, F2) === 0) no(bad);
      c.A(0x007de310, L, rec, 0);
      if (c.a(0x00974210, F2, u32(E - 0x88c)) === 0) no(bad);
      if (g(0x894) !== g(0x890)) no(0x007df366);
      c.A(0x00975390, F2);
      m.w32(X, 0x00ab534c);
      m.w8(u32(E - 4), 0);
      c.A(0x00401170, F2);
      m.w32(u32(E - 4), NONE);
      c.A(0x00401170, F1);
      return L;
    } finally { done(); }
  });

  // fields read from a stream, one call a field; false when one fails
  const GET = { 1: 0x009741a0, 2: 0x009741b0, 4: 0x00974210 };
  const gets = (c, s, t, list) => list.every(([k, o]) => c.a(GET[k], s, u32(t + o)) !== 0);
  const upto = (n, f) => { for (let i = 0; i < n; i++) if (!f(i)) return false; return true; };
  // 008c3320 (thiscall on one line of its list of moments; a stream; ret 4):
  // its seven fields read
  def(0x008c3320, 1, 'u8', (R, t, s) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    for (const [o, f] of [[4, 0x009741a0], [5, 0x009741a0], [6, 0x009741a0], [8, 0x00974210], [0xc, 0x009741a0], [0x10, 0x00974210]]) {
      if (c.a(f, s, u32(t + o)) === 0) no(0x008c3337);
    }
    c.r.esi = u32(t + 0x14);
    return c.a(0x00974210, s, u32(t + 0x14)) !== 0 ? 1 : 0;
  });
  // 008c2310 (thiscall on a played match; a stream; ret 4)
  def(0x008c2310, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: s }), c = caller(R, u32(E - 8), r);
    if (!gets(c, s, t, [[1, 0xe9]]) || c.x(u32(t + 4), 8, s) === 0) return 0;   // untested
    save(R, u32(E - 8), 'ebx', 'edi');
    c.esp = u32(E - 0x10);
    const ok = upto(5, i => {
      r.ebx = u32(i); r.edi = u32(t + 0x8c + 4 * i);
      return gets(c, s, r.edi, fields(4, -0x14, 0, 0x14, 0x28));
    }) && ((r.ebx = 5), (r.edi = u32(t + 0xa0)), gets(c, s, t, fields(4, 0xc8, 0xcc, 0xd0)))
      && upto(3, i => { r.edi = u32(i); r.ebx = u32(t + 0xd4 + 4 * i); return gets(c, s, r.ebx, [[4, 0]]); })
      && ((r.edi = 3), (r.ebx = u32(t + 0xe0)), gets(c, s, t, [[1, 0xe0], ...fields(2, 0xe2, 0xe4, 0xe6), ...fields(1, 0xe8, 0x59c)]))
      && upto(0x32, i => { r.ebx = u32(i); r.edi = u32(t + 0xec + 0x18 * i); return c.x(r.edi, 8, s) !== 0; })
      && upto(2, i => { r.ebx = u32(i); r.edi = u32(t + 0x5a0 + 0x688 * i); return c.x(r.edi, 8, s) !== 0; })
      && ((r.ebx = 2), (r.edi = u32(t + 0x12b0)), gets(c, s, t, [[4, 0x12b8]]))
      && c.a(0x005ca270, u32(t + 0x12b0), s) !== 0
      && gets(c, s, t, [[2, 0x12b4]]);
    if (!ok) return 0;                                                      // untested
    r.ebp = u32(t + 0x12b6);
    return gets(c, s, t, [[2, 0x12b6]]) ? 1 : 0;
  });
  // 005ca270 (thiscall; a stream; ret 4): four bytes
  def(0x005ca270, 1, 'u8', (R, t, s) => {
    save(R, R.sp, 'esi', 'edi');
    const r = regs(R, { esi: u32(t), edi: u32(s) }), c = caller(R, u32(R.sp - 8), r);
    for (let i = 0; i < 4; i++) { if (i === 3) r.esi = u32(t + 3); c.A(GET[1], s, u32(t + i)); }
    return 1;
  });
  // 008c2b50 (thiscall on a side of it; a stream; ret 4)
  const SIDE = [[4, 4]];
  for (let o = 8; o <= 0x19; o++) SIDE.push([1, o]);
  SIDE.push(...fields(2, 0x1e, 0x20, 0x22, 0x24, 0x26, 0x28, 0x2a));
  def(0x008c2b50, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 8), r);
    if (!gets(c, s, t, SIDE)) return 0;                                     // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    const ok = upto(5, i => {
      r.ebp = u32(i); r.ebx = u32(t + 0x40 + 4 * i);
      return gets(c, s, r.ebx, fields(4, -0x14, 0, 0x14, 0x28));
    }) && ((r.ebp = 5), (r.ebx = u32(t + 0x54)), c.a(0x009ad9f0, u32(t + 0x7c), s) !== 0)
      && c.a(0x009ad9f0, u32(t + 0x84), s) !== 0
      && gets(c, s, t, [[1, 0x88]])
      && upto(0xb, i => { r.ebp = u32(i); r.ebx = u32(t + 0xa0 + 2 * i); return gets(c, s, r.ebx, fields(2, -0x16, 0)); })
      && ((r.ebp = 0xb), (r.ebx = u32(t + 0xb6)), gets(c, s, t, [...fields(4, 0xb8, 0xbc), ...fields(2, 0xc0, 0xc2, 0xc4, 0xc6)]));
    if (!ok) return 0;                                                      // untested
    m.w16(u32(t + 0x1a), 0); m.w16(u32(t + 0x1c), 0);
    return upto(0x17, i => {
      const p = r.ebx = u32(t + 0xc8 + 0x40 * i);
      r.ebp = u32(i);
      if (c.x(p, 8, s) === 0) return false;                                 // untested
      m.w16(u32(t + 0x1a), m.u16(u32(t + 0x1a)) + m.u8(u32(p + 0x30)));
      m.w16(u32(t + 0x1c), m.u16(u32(t + 0x1c)) + m.u8(u32(p + 0x31)));
      return true;
    }) ? 1 : 0;
  });

  // ---- a season's fixtures moved (fin's stops) ---------------------------------------------------------

  // a chain's new entry: 007dda70, 007d9a70, 007d5b80 (thiscall; what, a
  // mark; ret 8)
  for (const [a, handler, dep, out] of [[0x007dda70, 0x00a7b9cb, 2, 0x007dda9f], [0x007d9a70, 0x00a7b6cb, 1, 0x007d9a9e],
    [0x007d5b80, 0x00a7b6cb, 1, 0x007d5bae]]) {
    def(a, 2, 'u32', (R, t, x, mark) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      save(R, u32(E - 0xc), ...['esi', 'edi'].slice(0, dep));
      m.w32(u32(t + 8), 0); m.w32(u32(t + 4), 0);
      if ((mark & 0xff) !== 0) no(out);
      m.w32(t, x);
      done();
      return t;
    });
  }
  // 007da3a0 (thiscall on the season; a match, the one it takes the day of,
  // more; ret 0xc): the change noted, once a match
  def(0x007da3a0, 3, 'none', (R, t, a, b, d) => {
    const m = R.m, E = R.sp, L = u32(t + 0x5c4);
    a = u32(a);
    const done = seh(R, E, 0x00a7b79b);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: L, ebp: a }), c = caller(R, u32(E - 0x1c), r);
    m.w32(u32(L + 0xc), m.u32(u32(L + 4)));
    for (let p; (p = m.u32(u32(L + 0xc))) !== 0;) {
      const e = r.esi = m.u32(p);
      m.w32(u32(L + 0xc), m.u32(u32(p + 4)));
      if (e === 0) break;                                                   // untested
      if (m.u32(u32(e + 0x20)) === m.u32(u32(a + 0x10)) && m.u32(u32(e + 0x24)) === m.u32(u32(a + 0x18))) {
        // noted before, for the same competition: only its day
        h('a3f3');                                                          // untested
        const comp = r.edi = m.u32(u32(a + 4));
        if (c.A(0x00775140, u32(e + 0x28)) !== comp) continue;
        h('a402');                                                          // untested
        m.w16(u32(e + 0x46), m.u16(u32(a + 0x2a))); m.w16(u32(e + 0x44), m.u16(u32(a + 0x28)));
        done();
        return;
      }
    }
    const n = c.A(NEW, null, 0x60);
    m.w32(u32(E + 4), n);
    m.w32(u32(E - 4), 0);
    const x = r.esi = n !== 0 ? c.A(0x0064a0d0, n) : 0;
    m.w32(u32(E - 4), NONE);
    if (x !== 0) {
      c.A(0x0054f860, x, a, b, d);
      const w = o => m.u16(u32(x + o));
      if (w(0x5a) !== w(0x46) || w(0x58) !== w(0x44)) c.A(0x007d9f60, L, x, 0);
    }
    done();
  });
  // 0054f860 (thiscall on the note; the match, the other; ret 0xc), 0054fa20
  // (a stream; ret 4): made, written out
  def(0x0054f860, 3, 'none', (R, t, a, b, day) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a); b = u32(b);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: 0, esi: t, edi: a }));
    const d = (o, x, p) => m.w32(u32(t + o), m.u32(u32(x + p))), w = (o, x, p) => m.w16(u32(t + o), m.u16(u32(x + p)));
    d(0x20, a, 0x10); d(0x24, a, 0x18);
    c.A(0x007b17a0, a, u32(t + 0x28), 0);
    w(0x46, a, 0x2a); w(0x44, a, 0x28);
    if (b === 0) {
      h('f8c6');
      for (const o of [0x48, 0x4c, 0x50]) m.w32(u32(t + o), 0);
      m.w8(u32(t + 0x5c), 1);
      w(0x5a, u32(day), 6); w(0x58, u32(day), 4);
      return;
    }
    d(0x48, b, 0x10); d(0x4c, b, 0x18); d(0x50, b, 4);
    w(0x5a, b, 0x2a); w(0x58, b, 0x28);
    m.w8(u32(t + 0x5c), 0);
  });
  def(0x0054fa20, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s })), club = o => c.a(0x007388a0, CLUBS, m.u32(u32(t + o)), s, 0, 0) !== 0;
    return club(0x20) && club(0x24) && c.x(u32(t + 0x2c), 4, s) !== 0 && c.x(u32(t + 0x40), 0xc, s) !== 0
      && club(0x48) && club(0x4c) && c.a(0x00738360, CLUBS, m.u32(u32(t + 0x50)), s) !== 0 && c.x(u32(t + 0x54), 0xc, s) !== 0
      && puts(m, c, s, t, [[1, 0x5c]]) ? 1 : 0;
  });
  // 007dad20 (thiscall on the season; a match, the others of the day; ret
  // 8): may it take the place of a lesser one
  def(0x007dad20, 2, 'u8', (R, t, a, L) => {
    const m = R.m, E = R.sp;
    a = u32(a); L = u32(L);
    const done = seh(R, E, 0x00a7b850);
    save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 0x34), t);
    m.w16(u32(E - 0x2a), 0x76c); m.w16(u32(E - 0x2c), 0); m.w32(u32(E - 0x30), 0x00add61c); m.w8(u32(E - 0x28), 0);
    m.w32(u32(E - 0x24), 0x00add61c);
    m.w16(u32(E - 0x20), m.u16(u32(a + 0x28))); m.w16(u32(E - 0x1e), m.u16(u32(a + 0x2a))); m.w8(u32(E - 0x1c), m.u8(u32(a + 0x2c)));
    m.w32(u32(E - 4), 1);
    if (m.i16(L) <= 1) {
      const p = m.u32(u32(L + 4));
      m.w32(u32(L + 0xc), p);
      if (p === 0) h('addd');                                              // nobody else that day
      const e = p === 0 ? 0 : m.u32(p);
      if (p !== 0) m.w32(u32(L + 0xc), m.u32(u32(p + 4)));
      m.w32(u32(E + 8), e);
      if (e === 0 || m.u8(u32(a + 0x4f)) <= m.u8(u32(e + 0x4f))) {
        // it does: a day of the week for it, by the one it is on
        h('adc2');
        const S = u32(E - 0x44), D = u32(S + 0x14), at24 = u32(a + 0x24), r = regs(R, { ebx: 1, ebp: a, esi: at24, edi: u32(t) }), c = caller(R, S, r);
        const k = i16(c.A(0x00976090, at24)) - 1;
        // two days to try, one after the other
        const two = [[7, 6], [1, 3], [4, 5], [3, 5], [4, 6], [7, 1], [1, 6]][k];
        h('dadd:' + k);                                                     // all but 0 and 3 untested
        if (two) { m.w16(u32(E + 4), two[0]); m.w16(u32(E + 6), two[1]); }
        let i = 0;
        for (; ; ) {
          r.ebx = i;
          m.w16(u32(D + 6), m.u16(u32(a + 0x2a))); m.w16(u32(D + 4), m.u16(u32(a + 0x28))); m.w8(u32(D + 8), m.u8(u32(a + 0x2c)));
          c.A(0x00977310, D, m.u16(u32(E + 4 + 2 * i)));
          const n = i16(c.A(0x007a7150, m.u32(u32(c.A(0x007af630, a) + 0x28)), a));
          if (n < 0x258) h('ae85');                                         // untested
          const time = n < 0x258 ? 0 : div(n % 0x64, 0xf) + 4 * div(n, 0x64) - 0x17;
          m.w8(u32(D + 8), time); m.w8(u32(a + 0x2c), time);
          m.w16(u32(a + 0x2a), m.u16(u32(D + 6))); m.w16(u32(a + 0x28), m.u16(u32(D + 4)));
          const x = c.A(0x00995c20, 0x00d54f98, u32(S + 0x2c), 3);
          // is that day before the third from now
          const y1 = m.u16(u32(D + 6)), y2 = m.u16(u32(x + 6)), d1 = m.i16(u32(D + 4)), d2 = m.i16(u32(x + 4));
          const soon = y1 !== y2 ? y1 < y2 : d1 !== d2 ? d1 < d2 : m.i8(u32(D + 8)) < m.i8(u32(x + 8));
          if (y1 !== y2) h(soon ? 'aeee' : 'aef4');                         // untested
          else if (d1 <= d2) h(d1 < d2 ? 'af06' : 'af10');                  // untested
          m.w32(u32(S + 0x2c), 0x00ab53bc);
          if (!soon && c.a(0x007d90c0, t, a, 0, 5, 0, 0) === 0) break;
          h('af3c');                                                        // untested
          if (++i < 2) continue;
          // neither: its own day again
          h('af47');                                                        // untested
          m.w16(u32(a + 0x2a), m.u16(u32(S + 0x26))); m.w16(u32(a + 0x28), m.u16(u32(S + 0x24))); m.w8(u32(a + 0x2c), m.u8(u32(S + 0x28)));
          done();
          return 0;
        }
        c.A(0x007da4a0, t, a, 5);
        if (c.x(m.u32(u32(a + 4)), 0x5c) === 0) {
          r.esi = e;
          if (e !== 0 && c.x(m.u32(u32(e + 4)), 0x5c) !== 0) { h('afa1'); c.A(0x007da3a0, t, a, e, 0); }   // untested
        }
        done();
        return 1;
      }
    } else h('ad96');
    done();
    return 0;
  });
  // 007d5890 (thiscall on the fixtures; a match; ret 4): the hour of that
  // weekday in its nation (007a7150), in quarters of an hour from six o'clock
  def(0x007d5890, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: o }));
    const v = i16(c.A(0x007a7150, m.u32(u32(c.A(0x007af630, o) + 0x28)), o));
    if (v < 0x258) no(0x007d58ad);
    saveReg(R, u32(E - 8), 'edi');
    m.w8(u32(o + 0x2c), ((div(v, 0x64) - 6) << 2) + div(v % 0x64, 0xf) + 1);
  });
  // 007d9320 (thiscall on the season; a match, the one it met or 0, a mark;
  // ret 0xc): a new day for it: a weekday after the other, from a month on,
  // the first at which nobody is in the way
  def(0x007d9320, 3, 'u8', (R, t, a, met, mark) => {
    const m = R.m, E = R.sp, VT = 0x00add61c;
    t = u32(t); a = u32(a); met = u32(met);
    const done = seh(R, E, 0x00a7b687);
    try {
      const w = (o, v) => m.w16(u32(E - o), v), g = o => m.u16(u32(E - o)), b = (o, v) => m.w8(u32(E - o), v), gb = o => m.u8(u32(E - o));
      const d = (o, v) => m.w32(u32(E - o), v);
      save(R, u32(E - 0xc8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0x76c, esi: t }), c = caller(R, u32(E - 0xd8), r);
      d(0x78, t); d(0xb8, 0);
      [4, 3, 7, 1, 5, 2, 6, 0].forEach((v, i) => w(0x70 - 2 * i, v));       // the weekdays in the order tried
      d(4, 0);
      // days at o: day of the year, year, period
      const day = (o, x) => { w(o - 4, x === 0 ? 0 : m.u16(u32(x + 4))); w(o - 6, x === 0 ? 0x76c : m.u16(u32(x + 6))); b(o - 8, x === 0 ? 0 : m.u8(u32(x + 8))); };
      for (const o of [0xb4, 0xc4, 0xa8, 0x90]) { d(o, VT); day(o, 0); }
      r.ebp = a; r.edi = u32(a + 0x24);
      d(0x84, VT); day(0x84, u32(a + 0x24));
      b(4, 4);
      const off = met !== 0 ? i8(c.A(0x00975ee0, u32(a + 0x24), u32(met + 0x24))) : 0;
      if (Math.abs(off) === 2) {
        // two days off the other: one day more
        h('9438');
        const to = u32(a + 0x24), y = c.A(0x00995c20, to, u32(E - 0x60), off > 0 ? 1 : NONE);
        m.w16(u32(to + 6), m.u16(u32(y + 6))); m.w16(u32(to + 4), m.u16(u32(y + 4))); m.w8(u32(to + 8), m.u8(u32(y + 8)));
        c.A(0x007d5890, t, a);
        const year = m.u16(u32(to + 6)), now = m.u16(u32(DATE + 6));
        if (year > now || (year === now && m.i16(u32(to + 4)) > m.i16(u32(DATE + 4)))) {
          const least = m.u8(u32(a + 0x4f));
          r.ebx = lo(r.ebx, least);
          if (c.a(0x007d90c0, t, a, 0, 5, 0, 0) < least) return 5;
        } else h('94b3');                                                   // untested
        // no better: the day it had, and the search below
        h('94ae');                                                          // untested
        r.ebx = 0x76c;
        m.w16(u32(to + 6), g(0x7e)); m.w16(u32(to + 4), g(0x80)); m.w8(u32(to + 8), gb(0x7c));
      }
      d(0x94, u32(a + 0x30));
      const twice = (mark & 0xff) !== 0, plus = (from, at0, k) => c.A(0x00995c20, from, u32(E - at0), k);
      if (m.u16(u32(a + 0x36)) === 0x76c && m.u16(u32(a + 0x34)) === 0) {
        // no last day: three weeks on
        h('94e1');                                                          // untested
        const z = plus(u32(a + 0x24), 0x60, 0x15);
        m.w16(u32(a + 0x36), m.u16(u32(z + 6))); m.w16(u32(a + 0x34), m.u16(u32(z + 4)));
      }
      const n = r.edi = c.A(DAYS, u32(a + 0x30), DATE);
      d(0x74, n);
      // the second time: the first weekday only, from a week on, a day after the other
      if (twice) { h('951e'); w(0x6e, 0); }                                 // untested
      b(0xc6, 0);
      for (let pass = 0; pass < 3; b(0xc6, ++pass)) {
        if (pass === 2 && !twice) break;
        if (pass > 0) h('953b:' + pass);                                    // untested
        b(0x9c, imm([0x007d9538, 0x007d9544, 0x007d9553][pass]));
        d(0x98, 0x1e);
        if (i16(n) <= 0x1e) { h('9562'); d(0x98, n); }                      // untested
        for (;;) {
          day(0xb4, plus(u32(E - 0x84), 0x54, 1));
          r.esi = DATE_VT;
          d(0x54, DATE_VT);
          day(0xc4, plus(DATE, 0x30, m.u32(u32(E - 0x98))));
          d(0x30, DATE_VT);
          const x = plus(u32(E - 0xb4), 0x18, 0xe);
          r.edi = lo16(r.edi, g(0xbe)); r.ebp = lo16(r.ebp, g(0xc0));
          const over = m.u16(u32(x + 6)) - g(0xbe) || m.i16(u32(x + 4)) - i16(g(0xc0)) || m.i8(u32(x + 8)) - i8(gb(0xbc));
          d(0x18, DATE_VT);
          const till = () => { r.edi = lo16(r.edi, g(0xbe)); r.ebp = lo16(r.ebp, g(0xc0)); };
          if (over > 0) {
            h('962d');
            day(0xc4, plus(u32(E - 0xb4), 0x3c, 0xe));
            till();
            d(0x3c, DATE_VT);
          }
          d(0xb8, m.u32(u32(E - 0xb8)) | 1);
          const y = m.u16(u32(a + 0x36)), last = m.i16(u32(a + 0x34));
          d(0xb8, m.u32(u32(E - 0xb8)) & ~1);
          if (!(y === 0x76c && last === 0) && (y < g(0xbe) || (y === g(0xbe) && last < i16(g(0xc0))))) {
            // no later than its last day
            h('9687');                                                      // untested
            c.A(0x009957d0, u32(E - 0xc4), u32(a + 0x30));
            till();
          }
          if (twice) { h('96bc'); day(0xc4, plus(u32(E - 0xb4), 0x24, 7)); till(); d(0x24, DATE_VT); }   // untested
          b(0xc5, 0);
          r.ebx = 4;
          do {
            let cx = g(0xae), si = g(0xb0), al = gb(0xac);
            w(0xa2, cx); w(0xa4, si);
            for (;;) {
              r.esi = lo16(r.esi, si);
              b(0xa0, al);
              const di = g(0xbe), bp = i16(g(0xc0));
              if (!(di > cx || (di === cx && (bp > i16(si) || (bp === i16(si) && i8(gb(0xbc)) > i8(al)))))) break;
              w(0x8a, cx); w(0x8c, si); b(0x88, al);
              if (!twice) {
                c.A(0x00977310, u32(E - 0x90), r.ebx);
                al = gb(0x88); si = g(0x8c); cx = g(0x8a);
                r.esi = lo16(r.esi, si);
              }
              const from = g(0xae) - cx || i16(g(0xb0)) - i16(si) || i8(gb(0xac)) - i8(al);
              const to = di - cx || bp - i16(si) || i8(gb(0xbc)) - i8(al);
              if (from <= 0 && to >= 0) {
                h('97ca');
                m.w16(u32(a + 0x28), si); m.w16(u32(a + 0x2a), cx); m.w8(u32(a + 0x2c), al);
                r.esi = a;
                const v = i16(c.A(0x007a7150, m.u32(u32(c.A(0x007af630, a) + 0x28)), a));
                if (v < 0x258) { h('97fe'); m.w8(u32(a + 0x2c), 0); } else {   // 97fe: untested
                  const k = u32(i8((div(v, 0x64) - 6) << 2) + div(v % 0x64, 0xf));
                  r.edi = k;
                  m.w8(u32(a + 0x2c), k + 1);
                }
                const z = c.a(0x007d90c0, m.u32(u32(E - 0x78)), a, 0, m.u32(u32(E - 0x9c)), 0, 0);
                if (m.u8(u32(a + 0x4f)) > z) return gb(0x9c);
              }
              const o = twice ? 0x60 : 0x48, p = plus(u32(E - 0xa8), o, twice ? 1 : 7);
              r.ebp = lo16(r.ebp, g(0xc0)); r.edi = lo16(r.edi, g(0xbe));
              cx = m.u16(u32(p + 6)); si = m.u16(u32(p + 4)); al = m.u8(u32(p + 8));
              w(0xa2, cx); w(0xa4, si);
              d(o, DATE_VT);
            }
            const i = u32(gb(0xc5) + 1);
            b(0xc5, i);
            r.ebx = lo16(r.ebx, g(0x70 - 2 * i8(i)));
          } while ((r.ebx & 0xffff) !== 0);
          // none of the weekdays: up to thirty days more, while the last day is off
          h('98ef');                                                        // untested
          const far = m.u32(u32(E - 0x98));
          r.ebx = 0x76c;
          if (i16(far) >= i16(n)) break;
          h('98fc');                                                        // untested
          d(0x98, u32(far + Math.min(i16(n) - i16(far), 0x1e)));
        }
        r.esi = t; r.ebp = a; r.edi = n;
      }
      // none at all: the day it had; and once more the second way
      h('994c');                                                            // untested
      r.esi = t; r.ebp = a;
      m.w16(u32(a + 0x2a), g(0x7e)); m.w16(u32(a + 0x28), g(0x80)); m.w8(u32(a + 0x2c), gb(0x7c));
      return twice ? 0 : c.a(0x007d9320, t, a, met, 1);
    } finally { done(); }
  });
  // 008c2f50 (thiscall on a player of a side; a stream; ret 4)
  const MANS = [[4, 4], [1, 8], [1, 9], [2, 0xa]];
  for (let o = 0xc; o <= 0x22; o++) MANS.push([1, o]);
  MANS.push([4, 0x2c], ...fields(2, 0x24, 0x26, 0x28), ...fields(1, 0x32, 0x33, 0x34, 0x30, 0x31, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a));
  def(0x008c2f50, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: s, edi: t }), c = caller(R, u32(E - 8), r);
    if (m.u8(u32(s + 8)) === 0) c.A(0x00741360, CLUBS, u32(E + 4), s);
    if (!gets(c, s, t, MANS)) return 0;                                     // untested
    r.edi = u32(t + 0x3b);
    return gets(c, s, t, [[1, 0x3b]]) ? 1 : 0;
  });
  // ---- contracts, seen and forgotten ---------------------------------------------------------------------

  // 0079af10, 0079b030 and 0079b150 (thiscall on a man's memory of others;
  // whom, how, 1 more; ret 0xc): a feeling of one kind when there is none
  // of two others
  for (const [a, one, two, k, v, s1, s2] of [[0x0079af10, 4, 3, 4, 1, 0x0079af39, 0x0079afb9],
    [0x0079b030, 1, 2, 1, 3, 0x0079b059, 0x0079b0d9], [0x0079b150, 2, 1, 2, 3, 0x0079b179, 0x0079b1f9]]) {
    def(a, 3, 'u32', (R, t, who, how) => {
      const m = R.m, E = R.sp;
      t = u32(t); who = u32(who);
      save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: who, esi: t }), c = caller(R, u32(E - 0x18), r);
      const x = c.A(0x0079aa80, t, one, who);
      r.ebp = x;
      const y = r.edi = c.A(0x0079aa80, t, two, who);
      const off = z => c.A(0x0079a9e0, t, z), b = z => m.i8(u32(z + 2)), out = () => c.r.eax;
      if (x !== 0) {
        // more of the same; the opposite one is set against it
        h(s1.toString(16));
        const n = i8(Math.min(i16(b(x) + i8(how)), 0x64));
        m.w8(u32(x + 2), n);
        if (y === 0) return out();
        h(s1.toString(16) + ':both');                                       // untested
        if (n === b(y)) { off(x); off(y); }
        else if (n > b(y)) { m.w8(u32(x + 2), n - b(y)); off(y); }
        else { m.w8(u32(y + 2), b(y) - n); off(x); }
        return out();
      }
      if (y !== 0) {
        h(s2.toString(16));
        const n = i8(b(y) - i8(how));
        m.w8(u32(y + 2), n);
        if (n === 0) { off(y); return out(); }
        if (n > 0) return out();
        h(s2.toString(16) + ':less');
        m.w8(u32(E - 5), 0); m.w8(u32(E - 6), -n); m.w8(u32(E - 8), k); m.w8(u32(E - 7), v);
        c.X(t, 4, m.u32(u32(E - 8)), who);
        off(y);
        return out();
      }
      m.w8(u32(E - 5), 0); m.w8(u32(E - 6), how); m.w8(u32(E - 8), k); m.w8(u32(E - 7), v);
      return c.X(t, 4, m.u32(u32(E - 8)), who);
    });
  }
  // 00761cd0 and 00761d50 (thiscall on a part at +0xb4 of a man; the same
  // three; ret 0xc)
  for (const [a, f] of [[0x00761cd0, 0x0079af10], [0x00761d50, 0x0079b150]]) {
    def(a, 3, 'u8', (R, t, x, y, z) => {
      const E = R.sp, p = u32(t - 0xb4);
      save(R, E, 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: p }));
      if (c.A(0x00761720, p, 1) !== 0) c.A(f, c.under([x, y, z], () => c.A(0x00761720, p, 0)), x, y, z);
      return 1;
    });
  }
  def(0x00761e00, 1, 'none', (R, t) => {
    const m = R.m, x = m.u32(u32(t - 0x5c));
    save(R, R.sp, 'esi');
    m.w32(u32(t - 0x54), x);
    if (x !== 0) no(0x00761e17);
  });
  // 0076be70 (thiscall on a man; an offer; ret 4) and 007970b0 (thiscall on
  // his list of them; ret 4): taken off
  def(0x0076be70, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, L = m.u32(u32(t + 0x2c));
    save(R, E, 'edi');
    if (L === 0) return;                                                    // untested
    save(R, u32(E - 4), 'esi');
    caller(R, u32(E - 8), regs(R, { edi: u32(t) })).A(0x007970b0, L, o);
    const l = m.u32(u32(t + 0x2c));
    if (m.u8(u32(l + 0xc)) === 0 && m.u8(u32(l + 0x18)) === 0 && m.u32(l) === 0) no(0x0076be9b);
  });
  def(0x007970b0, 1, 'u8', (R, t, o) => {
    const m = R.m, E = R.sp, L = u32(t + 0x10);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'edi');
    if (u32(o) === 0) { h('70bc'); return 0; }                              // untested
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    r.esi = L;
    for (let i = 0; i < m.i8(u32(t + 0x18)); r.ebx = lo(r.ebx, ++i), m.w8(u32(E - 4), i)) {
      const k = r.ebp = m.u32(u32(E - 4));
      if (c.X(L, 0x24, k) !== u32(o)) { h('70e8'); continue; }
      c.X(L, 0x10, k, 1, 1);
      return 1;
    }
    h('70fb');                                                              // untested
    c.A(0x00981500, null, 1, 0x00c1cdb0, 0);
    return 0;
  });
  // 0075d3b0 (thiscall; a man, a day's kind, his record and two more; ret
  // 0x14)
  def(0x0075d3b0, 5, 'u8', (R, t, who, kind, rec) => {
    const m = R.m, E = R.sp;
    who = u32(who); rec = u32(rec);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { ebx: rec, esi: who }), c = caller(R, u32(E - 0xc), r);
    if (rec === 0) {
      h('d3c3');
      rec = r.ebx = c.X(who, 0x84);
      if (rec === 0) no(0x0075d3d3);
    }
    save(R, u32(E - 0xc), 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    r.edi = u32(kind);
    if (c.a(0x007225c0, null, kind) !== 0) { h('d3ee'); m.w32(u32(rec + 0x4c), 0); }
    if (c.a(0x00722620, null, kind) !== 0 || c.a(0x00722600, null, kind) !== 0) {
      // one of the coaches' list
      h('d40f');
      const l = u32(rec + 0x6c), which = () => m.u32(u32(E + 0xc));
      m.w8(u32(E + 0xc), 0);
      if (m.i8(u32(rec + 0x74)) > 0) {
        r.ebp = l;
        do {
          const he = r.edi = vb(m, c.X(l, 0x24, which()), 4), id = c.X(who, 8);
          m.w32(u32(E + 4), id);
          if (c.X(he, 8) === id) { h('d464'); c.X(l, 0x10, which(), 1, 0); break; }
          m.w8(u32(E + 0xc), which() + 1);                                  // untested
        } while (m.i8(u32(E + 0xc)) < m.i8(u32(rec + 0x74)));
      }
    }
    if (c.a(0x00722650, null, kind) !== 0) no(0x0075d486);
    if (c.a(0x00722520, null, kind) !== 0) {
      // out of the squad
      h('d4f3');
      const l = u32(rec + 0x5c);
      let i = r.edi = u32(m.u16(u32(rec + 0x64)) - 1);
      if (i16(i) > -1) r.ebp = l;
      for (; i16(i) > -1; i = r.edi = u32(i - 1)) {
        const he = r.ebx = vb(m, c.X(l, 0x24, i), 4), id = c.X(who, 8);
        m.w32(u32(E + 8), id);
        if (c.X(he, 8) === id) { h('d53a'); c.X(l, 0x10, i, 1, 0); break; }
      }
    }
    c.X(who, 0x1dc, 0);
    if (c.A(0x00722090, who) !== 0) no(0x0075d560);
    return 1;
  });
  // 008ab420 (thiscall on a match; a place, two results; ret 0xc): what a
  // place on the bench is
  def(0x008ab420, 3, 'u8', (R, t, k, out, left) => {
    const m = R.m, n = () => u32(0xa - m.u8(u32(t + 0x11c)));
    out = u32(out);
    save(R, R.sp, 'ebx');
    if (u32(left) !== 0) m.w8(left, n());
    if (out !== 0) {
      const b = i8(k);
      if (b < 0 || b > 9) no(0x008ab483);
      if (b >= 5 && b >= i8(n())) no(0x008ab483);
      m.w8(u32(out + 8), b < 5 ? 8 : 9);
      m.w16(out, 1); m.w32(u32(out + 4), NONE); m.w8(u32(out + 9), 0);
    }
    return 1;
  });

  // ---- a stage's rounds told to the news (007b85f0's callees) ------------------------------------------

  // 00819e10 (thiscall on a competition; ret): each of its stages
  def(0x00819e10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, L = u32(t + 0x28);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x10), r), n = () => m.i8(u32(t + 0x30));
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    if (n() <= 0) return;                                                   // untested
    save(R, u32(E - 0xc), 'esi');
    r.esi = L;
    let i = 0;
    do {
      c.A(0x007e34a0, c.X(L, 0x24, m.u32(u32(E - 4))));
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
    } while (i8(i) < n());
  });
  // 007e34a0 (thiscall on a stage; ret): each of its clubs
  def(0x007e34a0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, ON = 0x00d54f74;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    const part = r.ebx = c.A(PART, null, m.u8(0x00d0d30f)), n = () => m.i8(u32(t + 0x20));
    m.w8(u32(E - 1), 0);
    if (n() <= 0) return;                                                   // untested
    save(R, u32(E - 0xc), 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    let i = 0;
    do {
      const e = r.edi = u32(m.u32(u32(t + 0x1c)) + 0x48 * i8(i));
      if (m.u8(ON) === 0) no(0x007e34e4);
      const club = m.u32(e);
      if (m.u32(u32(club + 0x20)) === 0) {
        const up = m.u8(u32(e + 0x40)) === 1;                               // 1 going up, 4 going down
        r.ebp = club;
        if (up) h('34f3');
        c.A(up ? 0x005dd530 : 0x005dd560, part, club, c.A(0x007e5a00, t));
        if (m.u8(u32(e + 0x40)) === 4) { h('352f'); r.edi = club; c.A(0x005dd580, part, club, c.X(t, 0x10)); }
      }
      m.w8(u32(E - 1), ++i);
    } while (i8(i) < n());
  });
  // 007e5a00 (thiscall on a stage; ret): the first round of one kind; none
  def(0x007e5a00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, L = () => m.u32(u32(t + 0x24)), n = () => m.i8(u32(L() + 0x60));
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: u32(t) }), c = caller(R, u32(E - 0x10), r);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 4), 0);
    for (let i = 0; i8(i) < n();) {
      const x = r.esi = c.X(u32(L() + 0x58), 0x24, m.u32(u32(E - 4)));
      if (c.x(x, 0xc) === 1) { h('5a47'); return m.u32(u32(x + 4)); }
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
    }
    return 0;
  });
  def(0x005dd560, 2, 'none', (R, t, a, b) => { caller(R, R.sp, regs(R, { eax: u32(b) })).A(0x005dbcc0, t, a, 2, b); });
  // 005dd530 (a club going up; a round; ret 8), 005dd580 (one going down)
  def(0x005dd530, 2, 'none', (R, t, a, b) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { eax: u32(b), edi: u32(a), esi: u32(t) }));
    c.A(0x005dbcc0, t, a, 4, b);
    c.A(0x005d9b20, t, a, 1);
    c.A(0x005d9b20, t, a, 2);
  });
  def(0x005dd580, 2, 'none', (R, t, a, b) => {
    const E = R.sp;
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: u32(a), edi: u32(b), esi: u32(t) }));
    c.A(0x005dbcc0, t, a, 1, b);
    c.A(0x005dbcc0, t, a, 5, b);
  });
  // 005d9b20 (a club, 1 or 2; ret 8): the clause of that kind struck out of
  // its players' contracts
  def(0x005d9b20, 2, 'none', (R, t, club, kind) => {
    const m = R.m, E = R.sp, I = u32(E - 8);
    club = u32(club); kind = u32(kind);
    save(R, u32(E - 8), 'esi');
    const sq = m.u32(u32(club + 0x1c)), n = () => m.i8(u32(sq + 0x60));
    m.w32(u32(E - 4), sq);
    m.w8(I, 0);
    if (n() <= 0) return;                                                   // untested
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'edi');
    const r = regs(R, { esi: sq }), c = caller(R, u32(E - 0x18), r);
    for (let i = 0; i8(i) < n(); m.w8(I, ++i)) {
      const y = r.ebx = c.X(u32(sq + 0x58), 0x24, m.u32(I));
      r.ebp = 0;
      for (let j = 0; i16(j) < m.i16(u32(y + 0x64)); r.ebp = ++j) {
        r.edi = u32(y + 0x5c);
        const p = c.X(u32(y + 0x5c), 0x24, j), con = r.esi = c.X(vb(m, p, 4), 0xe4, club);
        if (con === 0 || c.x(con, 0x1c) !== 0 || c.X(con, 0x4c, kind) === 0) continue;
        const k = i8(kind);
        if (k === 1 || k === 2) { h('9bb1:' + k); c.X(con, 0x50, k); }
      }
      r.esi = sq;
    }
  });
  // 005dbcc0 (thiscall on the news; a club, a kind, a round; ret 0xc): is
  // one of its players away for his country; none is. The clauses of its
  // players' contracts that the kind (1 a rise, 2 a drop, ..) brings about:
  // done with, or the wage up or down by so much in a hundred; a person's
  // club is told of them in one message
  def(0x005dbcc0, 3, 'none', (R, t, club, kind, round) => {
    const m = R.m, E = R.sp;
    club = u32(club); kind = u32(kind); round = u32(round);
    let msg = 0;
    const done = seh(R, E, 0x00a622cb), S = u32(E - 0x18);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
    const sq = m.u32(u32(club + 0x1c)), n = () => m.i8(u32(sq + 0x60));
    const r = regs(R, { ebx: 0, ebp: sq, edi: club }), c = caller(R, u32(E - 0x2c), r);
    m.w32(u32(E - 0x10), sq); m.w32(u32(E - 0x1c), 0);
    if (c.a(0x0074ecf0, club, 1) !== 0) {
      h('bcfa');                                                            // untested
      msg = r.esi = c.A(NEW, null, 0x44);
      m.w32(u32(E - 0x14), msg);
      m.w32(u32(E - 4), 0);
      if (msg !== 0) {
        c.A(0x0074b770, msg);
        m.w32(msg, 0x00bedc64); m.w32(u32(msg + 4), 0x00bedc58); m.w32(u32(msg + 0x30), 0); m.w8(u32(msg + 0x34), 0);
        m.w32(u32(msg + 0x2c), 0x00ab6908); m.w8(u32(msg + 0x38), 0);
      }
      m.w32(u32(E - 4), NONE);
      m.w32(u32(E - 0x1c), msg);
      if (msg !== 0) c.A(0x00554bb0, msg, club, kind, round);
    }
    m.w8(S, 0);
    for (let i = 0; i8(i) < n();) {
      r.ebp = sq;
      const y = c.X(u32(sq + 0x58), 0x24, m.u32(S)), k = () => m.i16(u32(y + 0x64));
      m.w32(u32(E + 0xc), y);
      m.w32(u32(E - 0x14), 0);
      r.ebp = 0;
      for (let j = 0; i16(j) < k();) {
        const p = r.ebx = c.X(u32(y + 0x5c), 0x24, u32(j));
        const con = r.esi = c.X(vb(m, p, 4), 0xe4, club);
        if (con !== 0 && c.x(con, 0x1c) === 0) {
          const e = r.edi = c.X(con, 0x4c, kind), k5 = i8(kind);
          if (e !== 0 && k5 >= 1 && k5 <= 5 && k5 !== 3) {
            h('bdf3.' + k5);
            if (k5 < 3) m.w8(e, k5 === 1 ? 9 : 0xa);
            else {
              const w = m.i32(u32(con + 0x10)), part = Math.trunc(Math.imul(m.i32(u32(e + 4)), w) / 100);
              m.w32(u32(con + 0x10), k5 === 4 ? w + part : w - part);
            }
            if (msg !== 0) c.A(0x00556550, msg, p, e);
          }
          r.edi = club;
        }
        r.ebp = u32(++j);
        m.w32(u32(E - 0x14), j);
      }
      r.ebx = lo(r.ebx, ++i);
      m.w8(S, i);
    }
    if (msg !== 0) {
      r.esi = msg;
      if (m.u8(u32(msg + 0x34)) !== 0) { h('bea0'); c.A(0x0064fd50, c.A(PART, null, m.u8(0x00d0d30e)), msg, club, 0); }
      c.X(msg, 0, 1);
    }
    done();
  });
  // 0076db50, 0076de00, 0076de20 (vf thunks on the same part, 0xcc further
  // from its owner): a tail jump each
  const thunk = (R, t, f, ...a) => withRegs(R, regs(R, {}), () => at(R, R.sp, f, u32(t - R.m.u32(u32(t - 4)) + 0xcc), ...a));
  def(0x0076db50, 1, 'none', (R, t, x) => thunk(R, t, 0x00761e00, x));
  def(0x0076de00, 3, 'u8', (R, t, a, b, d) => thunk(R, t, 0x00761cd0, a, b, d));
  def(0x0076de20, 3, 'u8', (R, t, a, b, d) => thunk(R, t, 0x00761d50, a, b, d));
  // ---- a manager leaves his club for another --------------------------------------------

  const TIME = 0x00d54f9c;
  const firstClub = (m, c, club) => (m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
  // 00613c60 (thiscall on the clubs' managers; a club, a byte, why or 0, is it
  // news; ret 0x10): the manager goes: what it does to the men he has, the
  // papers, his own record and the club's
  def(0x00613c60, 4, 'none', (R, t, club, a, why, news) => {
    const m = R.m, E = R.sp, L = u32(E - 0x18), IDX = u32(E + 4), W = u32(E + 0xc);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a679b8);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'edi');
      const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x38), r);
      const k1 = m.u8(0x00d0d310), jobs = r.edi = c.A(PART, null, k1);
      m.w32(u32(E - 0x1c), jobs);
      const moves = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d312)));
      r.ebx = club;
      m.w32(u32(E - 0x20), moves);
      m.w8(u32(E - 0x29), 0);
      if (club === 0) return;                                               // untested
      saveReg(R, u32(E - 0x3c), 'esi');
      c.esp = u32(E - 0x3c);
      const man = r.esi = c.A(0x00755ab0, club);
      m.w32(u32(E - 0x28), man);
      if (man === 0 || jobs === 0) return;                                  // untested
      const he = () => vb(m, man, 4), list = u32(club + 0x58);
      if (m.i8(u32(club + 0x60)) > 0) {
        r.edi = list;
        if (firstClub(m, c, club) !== 0 && c.a(0x0074ecf0, firstClub(m, c, club), 1) !== 0) { h('3d0f'); m.w8(u32(E - 0x29), 1); }
      }
      if ((why & 0xff) === 0) { h('3d1c'); c.A(0x00612f40, t, club, W); }
      const mind = c.A(0x00612b10, t, club);
      m.w32(u32(E - 0x24), mind);
      if (mind !== 0) {
        h('3d3f');
        // the mark +0x34 of every contract of his players there
        m.w8(IDX, 0);
        for (let i = 0; i < m.i8(u32(club + 0x60)); m.w8(IDX, ++i)) {
          const team = r.edi = c.X(list, 0x24, m.u32(IDX));
          if (team === 0) continue;                                         // untested
          for (let j = 0; j < m.i16(u32(team + 0x64)); j++) {
            r.ebp = j;
            const p = r.esi = c.X(u32(team + 0x5c), 0x24, j);
            if (p === 0 || c.x(vb(m, p, 4), 0x144) !== 0) continue;
            const con = c.X(vb(m, p, 4), 0xe4, team);
            if (con !== 0) m.w8(u32(con + 0x34), 0);
            r.ebp = j + 1;
          }
          r.esi = man;
        }
        c.A(0x00426070, mind, he(), a, m.u32(W), news);
        if (m.u8(u32(E - 0x29)) !== 0) { h('3dfc'); const q = r.edi = c.A(PART, null, m.u8(0x00d0d312)); c.A(0x006d3600, q, firstClub(m, c, club)); }
        const to = firstClub(m, c, club);
        c.A(0x006c47f0, moves, c.under([0, to, 0], () => c.A(0x007ce5c0, he())), 0, to, 0);
        c.A(0x006a1840, jobs, m.u32(u32(club + 8)), m.u32(u32(he() + 8)), 0x12, NONE);
        const k2 = m.u8(0x00d0d326), papers = r.ebp = c.A(PART, null, k2);
        const k3 = m.u8(0x00d0d318), fans = c.under([k2], () => c.A(PART, null, k3));
        m.w32(IDX, fans);
        const men = c.under([k3, k2], () => c.A(PART, null, m.u8(0x00d0d31f)));
        m.w32(u32(E + 0x10), men);
        if (m.i8(u32(club + 0x60)) > 0) {
          r.edi = list;
          if (firstClub(m, c, club) !== 0) {
            h('3ed6');
            for (const [f, part] of [[0x00659030, papers], [0x006b5440, fans], [0x006beff0, men]]) {
              const x = c.under([2], () => firstClub(m, c, club));
              c.A(f, part, c.under([x, 2], () => c.A(0x007ce5c0, he())), x, 2);
            }
          }
        }
        if (c.x(he(), 0x140) !== 0) no(0x00613f86);
      }
      // a line about it
      h('400f');
      c.A(0x0097ac30, L);
      m.w32(L, 0x00ab53f8);
      m.w32(u32(E - 4), 0);
      const said = u32(m.i8(W) - 1);                                        // a line for each of the reasons
      c.A(0x0097cef0, L, imm((said > 0x10 ? 0x006140b5 : imm(0x00614114 + 4 * said, 4)) + 1, 4));
      r.esi = u32(he() + 0xc);
      c.A(0x00979650, L, 1, r.esi, NONE);
      r.ebx = u32(club + 0xc);
      c.A(0x00979650, L, 1, r.ebx, NONE);
      m.w32(u32(E - 4), NONE);
      c.A(0x00401290, L);
    } finally { done(); }
  });
  // 00612c10 (the same; a club, a man, a byte how; ret 0xc): he is the club's
  // manager now: the club's record of him, the parts told, a line about it.
  // No recorded pass calls it or 004268c0 yet: untested
  def(0x00612c10, 3, 'none', (R, t, club, man, how) => {
    const m = R.m, E = R.sp, L = u32(E - 0x18), IDX = u32(E + 4), HUMAN = u32(E - 0x21);
    t = u32(t); club = u32(club); man = u32(man);
    const done = seh(R, E, 0x00a679b8);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp');
      const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x2c), r);
      const jobs = c.A(PART, null, m.u8(0x00d0d310));
      r.ebx = club;
      m.w32(u32(E - 0x1c), jobs);
      m.w8(HUMAN, 0);
      if (club === 0) return;                                               // untested
      saveReg(R, u32(E - 0x30), 'esi');
      r.esi = man;
      if (man === 0 || jobs === 0) { h('2c58'); return; }                   // untested
      saveReg(R, u32(E - 0x34), 'edi');
      c.esp = u32(E - 0x34);
      const list = u32(club + 0x58), one = () => firstClub(m, c, club);
      if (m.i8(u32(club + 0x60)) > 0) {
        r.edi = list;
        if (one() !== 0 && c.a(0x0074ecf0, one(), 1) !== 0) { h('2ca2'); m.w8(HUMAN, 1); }
      }
      const mind = r.edi = c.A(0x00612b10, t, club);
      m.w32(u32(E - 0x20), mind);
      if (mind !== 0) {
        if (c.x(man, 0x140) !== 0) {
          // the mark +0x34 of every contract of his players there
          h('2ccf');
          m.w8(IDX, 0);
          for (let i = 0; i < m.i8(u32(club + 0x60)); m.w8(IDX, ++i)) {
            const team = r.edi = c.X(list, 0x24, m.u32(IDX));
            if (team === 0) continue;
            for (let j = r.ebp = 0; j < m.i16(u32(team + 0x64)); r.ebp = ++j) {
              const p = r.esi = c.X(u32(team + 0x5c), 0x24, j);
              if (p === 0 || c.x(vb(m, p, 4), 0x144) !== 0) continue;
              const con = c.X(vb(m, p, 4), 0xe4, team);
              if (con !== 0) m.w8(u32(con + 0x34), 0);
            }
            r.esi = man;
          }
          r.edi = mind;
        }
        c.A(0x004268c0, mind, man, how);
        if (m.u8(HUMAN) !== 0) {
          h('2d7a');
          const moves = r.edi = c.A(PART, null, m.u8(0x00d0d312));
          c.A(0x006d3600, moves, one());
          const x = one(), who = c.under([x], () => c.A(0x00722090, man));
          c.A(0x006a6420, c.under([who, x], () => c.A(0x006a6000, null)), who, x);
        }
        c.A(0x006a1840, jobs, m.u32(u32(club + 8)), m.u32(u32(man + 8)), 0x12, NONE);
        if (m.i8(u32(club + 0x60)) > 0) {
          r.edi = list;
          if (one() !== 0) {
            h('2e0f');
            const k2 = m.u8(0x00d0d326), papers = c.A(PART, null, k2);
            const k3 = m.u8(0x00d0d318);
            r.ebp = papers;
            const fans = r.esi = c.under([k2], () => c.A(PART, null, k3));
            const men = c.under([k3, k2], () => c.A(PART, null, m.u8(0x00d0d31f)));
            m.w32(IDX, men);
            for (const [f, part] of [[0x00659030, papers], [0x006b5440, fans], [0x006beff0, men]]) {
              const x = one();
              if (f !== 0x00659030) r.ebp = man;
              c.A(f, part, c.under([x, 0], () => c.A(0x007ce5c0, man)), x, 0);
            }
          }
        }
        r.esi = man;
      }
      c.A(0x0097ac30, L);
      m.w32(L, 0x00ab53f8);
      m.w32(u32(E - 4), 0);
      c.A(0x0097cef0, L, 0x00bf4314);
      r.esi = u32(man + 0xc);
      c.A(0x00979650, L, 1, r.esi, NONE);
      r.ebx = u32(club + 0xc);
      c.A(0x00979650, L, 1, r.ebx, NONE);
      m.w32(u32(E - 4), NONE);
      c.A(0x00401290, L);
    } finally { done(); }
  });
  // 004268c0 (thiscall on the club's record of its manager; the man, a byte
  // how; ret 8): it starts again with him, and the news of it; with nobody
  // everything as at the start
  def(0x004268c0, 2, 'none', (R, t, man, how) => {
    const m = R.m, E = R.sp, MSG = u32(E - 0x38);
    t = u32(t); man = u32(man);
    const done = seh(R, E, 0x00a420c8);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'ebp', 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x48), r);
      const k = m.u8(0x00d0d30e), news = c.A(PART, null, k);
      r.ebp = news;
      const past = c.under([k], () => c.A(PART, null, m.u8(0x00d0d315)));
      m.w32(u32(E - 0x3c), past);
      c.A(0x0074b770, MSG);
      r.ebx = 0;
      m.w32(MSG, 0x00adb42c); m.w32(u32(MSG + 4), 0x00adb420);
      m.w32(u32(MSG + 0x20), 0); m.w32(u32(MSG + 0x24), 0); m.w16(u32(MSG + 0x28), 0); m.w8(u32(MSG + 0x2a), 0);
      m.w32(u32(E - 4), 0);
      const club = () => m.u32(t);
      if (club() === 0) { h('6a09'); return; }                              // untested
      saveReg(R, u32(E - 0x4c), 'edi');
      c.esp = u32(E - 0x4c);
      r.edi = man;
      if (man === 0) {
        h('69b1');                                                          // untested
        m.w32(u32(t + 0x28), NONE);
        for (const o of [0x2c, 0x17, 0x14, 0x15, 0x16, 0x27, 0x24, 0x25, 0x26]) m.w8(u32(t + o), 0);
        for (const o of [0xa, 0xc, 0xe, 0x10, 0x12, 0x1a, 0x1c, 0x1e, 0x20, 0x22]) m.w16(u32(t + o), 0);
        m.w16(u32(t + 8), 0x1388); m.w16(u32(t + 0x18), 0x1388);
        return;
      }
      if (c.A(0x00722030, man) !== 0) { h('694d'); const x = c.A(0x00722030, man); c.A(0x00621af0, past, club(), x); }
      c.A(0x00425ff0, t, man);
      c.X(club(), 0x30, man, 0x10, 0, 1, 1);
      c.A(0x0055e9b0, MSG, club(), man, i8(how) & 0xffff, 1);
      if (news === 0) { h('69bb'); return; }                                // untested
      c.A(0x006500c0, news, MSG, club(), 0xa);
      c.A(0x0064fb60, news, MSG);
    } finally { done(); }
  });
  def(0x0055e9b0, 4, 'none', (R, t, club, man, how, k) => {
    const m = R.m;
    t = u32(t);
    if (u32(club) !== 0) m.w32(u32(t + 0x20), club);
    m.w8(u32(t + 0x2a), k);
    if (u32(man) !== 0) m.w32(u32(t + 0x24), man);
    m.w16(u32(t + 0x28), how);
  });
  // 00612f40 (the same; a club, a byte to fill; ret 8): why he goes: 6 when
  // he is too well known for it
  def(0x00612f40, 2, 'none', (R, t, club, out) => {
    const m = R.m, E = R.sp, LIST = u32(E - 0x32c);
    t = u32(t); club = u32(club); out = u32(out);
    const done = seh(R, E, 0x00a67982);
    try {
      save(R, u32(E - 0x358), 'ebx', 'ebp', 'esi');
      m.w32(u32(E - 0x354), 0); m.w8(u32(E - 0x356), 0); m.w8(u32(E - 0x357), 0); m.w8(out, 0);
      if (club === 0) return;                                               // untested
      const id = m.i32(u32(club + 8));
      if (id < 0) return;                                                   // untested
      saveReg(R, u32(E - 0x368), 'edi');
      const all = m.u32(u32(t + 8));
      if (id > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8)) || all === 0) return;       // untested
      const rec = u32(all + id * 0x44);
      m.w32(u32(E - 0x350), rec);
      if (m.i8(u32(club + 0x60)) <= 0) return;                              // untested
      const r = regs(R, { ebx: club, ebp: 0, esi: out }), c = caller(R, u32(E - 0x368), r);
      const team = r.edi = c.X(u32(club + 0x58), 0x24, 0);
      if (team === 0) return;                                               // untested
      const n = i16(c.A(0x00752bd0, m.u32(u32(team + 0x1c)), 0xc8, LIST));
      m.w32(u32(E - 0x34c), n);
      const played = c.a(0x007a7570, club);
      m.w8(u32(E - 0x355), played);
      // the men he can call on: what each thinks of him
      for (let i = 0; i < 0xc8; i++) {
        r.ebp = i;
        const x = i < n ? m.u32(u32(LIST + 4 * i)) : 0;
        if (x === 0) continue;
        const f = r.esi = c.X(vb(m, x, 4), 0xdc);
        if (f !== 0) {
          h('3032');
          const kind = () => c.x(vb(m, x, 4), 0x158, team);
          if (kind() !== 5 && kind() !== 4 && kind() !== 6 && (m.u32(u32(f + 0x28)) | m.u32(u32(f + 0x2c))) !== 0
            && !(m.u32(u32(f + 0x28)) === 0x40000000 && m.u32(u32(f + 0x2c)) === 0)) {
            h('309b');
            m.w32(u32(E - 0x334), m.u32(u32(f + 0x28)));
            m.w8(u32(E - 0x357), m.u8(u32(E - 0x357)) + 1);
            if ((m.u32(u32(f + 0x2c)) & 0x20000) !== 0) { h('30b4'); m.w8(u32(E - 0x356), m.u8(u32(E - 0x356)) + 1); }
          }
        }
        r.esi = out;
      }
      const why = (k, l) => { h(l); m.w8(out, k); };
      if (m.i8(u32(E - 0x356)) > 2) { why(9, '30d3'); return; }
      r.ebp = u32(-0x2ee);
      const cup = () => c.X(club, 0x34);
      if (played !== 0 && cup() !== 0 && c.x(cup(), 0x1c, 1) !== 0) {
        // its row in the table: far down in it, after bad results
        const table = c.X(cup(), 0x110, team);
        if (table === 0) { h('3127'); return; }
        const row = r.esi = c.A(0x007c3e50, table, team, 0), T = u32(E - 0x348), F = u32(E - 0x354);
        if (row === 0) { h('313b'); return; }
        if (m.i8(u32(row + 0xa)) > 0x19) { h('3147'); c.A(0x00414590, row, T); m.w32(F, 1); }
        if ((m.u8(F) & 1) !== 0) m.w32(F, m.u32(F) & ~1);
        let bad = false;
        if (m.i16(u32(rec + 0xc)) < -0x2ee) {
          h('3171');
          const place = m.i32(c.A(0x004232e0, row, T));
          m.w32(u32(E - 4), 0);
          m.w32(F, m.u32(F) | 2);
          bad = place > 1 && c.A(RAND, RNG, 3) === 0;
        }
        m.w32(u32(E - 4), NONE);
        if ((m.u8(F) & 2) !== 0) { m.w32(u32(T + 0xc), 0x00ab53bc); m.w32(u32(T + 4), 0x00ab53bc); }
        if (bad) { why(2, '31d3'); return; }
        r.esi = out;
      }
      r.edi = rec;
      if (played !== 0 && m.u8(u32(rec + 0x31)) !== 0) { why(7, '31f4'); return; }
      if (m.i16(u32(rec + 0x12)) < -0x15e) { why(3, '3208'); return; }
      if (m.i16(u32(rec + 0xa)) < -0x2ee) { why(5, '3216'); return; }
      if (m.i8(u32(E - 0x357)) > 6) { h('3225'); if (c.A(RAND, RNG, 4) !== 0) { why(8, '3235'); return; } }
      if (m.i16(u32(rec + 0x1c)) < -0x2ee) { h('3240'); if (c.A(RAND, RNG, 3) === 0) { why(4, '3250'); return; } }
      const man = c.A(0x00755ab0, club);
      if (man === 0) { why(0, '32a8'); return; }
      const he = r.esi = vb(m, man, 4);
      const far = r.edi = c.A(RAND, RNG, 0x7d0);
      if (i32(c.X(he, 0x1cc, 1)) <= i32(far) + 0x3e8) { r.edi = u32(i32(far) + 0x3e8); why(0, '32a1'); return; }
      r.edi = u32(i32(far) + 0x3e8);
      m.w8(out, 6);
    } finally { done(); }
  });
  // 007a7570 (thiscall on a club): the season of its nation is on today
  // (007a72c0; the date goes by value)
  def(0x007a7570, 0, 'u8', (R, club) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    const done = seh(R, E, 0x00a78998);
    try {
      m.w32(u32(E - 0x10), club);
      saveReg(R, u32(E - 0x14), 'esi');
      if (m.i8(u32(club + 0x60)) <= 0) no(0x007a7628);
      const r = regs(R, {}), c = caller(R, u32(E - 0x14), r);
      const team = r.esi = c.X(u32(club + 0x58), 0x24, 0);
      if (team === 0 || c.A(0x0074d2f0, team) === 0 || c.X(c.A(0x0074d2f0, team), 0x20, 1) === 0) no(0x007a7628);
      const day = u32(m.u16(TIME) | (m.u16(u32(TIME + 2)) << 16));
      m.w32(u32(E - 0x10), u32(E - 0x1c));
      m.w32(u32(E - 4), 0);
      const land = c.under([DATE_VT, day], () => c.A(0x0074d2f0, team));
      m.w32(u32(E - 4), NONE);
      const x = c.under([DATE_VT, day], () => c.X(land, 0x20, 1));
      return c.A(0x007a72c0, x, DATE_VT, day);
    } finally { done(); }
  });
  // 00426070 (thiscall on what a club thinks of its manager; he, a byte, why,
  // is it news; ret 0x10): he is gone: his ties to it taken away and all of
  // it set as for a new one
  def(0x00426070, 4, 'none', (R, t, who, a, why, news) => {
    const m = R.m, E = R.sp, M = u32(E - 0x3c);
    t = u32(t); who = u32(who);
    const done = seh(R, E, 0x00a42028);
    try {
      save(R, u32(E - 0x4c), 'ebx', 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x54), r);
      const k = m.u8(0x00d0d30e), box = c.A(PART, null, k);
      m.w32(u32(E - 0x48), box);
      const part = c.under([k], () => c.A(PART, null, m.u8(0x00d0d315)));
      m.w32(u32(E - 0x4c), part);
      c.A(0x0074b770, M);
      r.ebx = 0;
      m.w32(M, 0x00adb34c); m.w32(u32(M + 4), 0x00adb33c);
      for (const o of [0x1c, 0x18, 0x14]) m.w32(u32(E - o), 0);
      m.w32(u32(E - 4), 0);
      const club = () => m.u32(t);
      if (club() === 0) { h('6271'); return; }                              // untested
      save(R, u32(E - 0x54), 'ebp', 'edi');
      c.esp = u32(E - 0x5c);
      r.edi = who;
      if (c.x(who, 0x140) !== 0) no(0x004260f9);
      const K = u32(E - 0x44);
      m.w32(u32(E - 0x40), who);
      [2, 3, 0x64, 0].forEach((v, i) => m.w8(u32(K + i), v));
      c.A(0x00752700, club(), K);
      if (c.A(0x00722010, who) !== 0 && c.A(0x00722050, who) === 0 && c.A(0x007531b0, club(), 1, who) !== 0) {
        h('617d');
        const y = c.A(0x007531b0, club(), 1, who);
        if (y !== 0) c.A(0x007530f0, club(), y);
      }
      if (c.A(0x00722030, who) !== 0) { h('619e'); c.A(0x00621af0, part, club(), c.A(0x00722030, who)); }
      c.A(0x00425ff0, t, who);
      r.ebp = m.u32(club());
      c.X(club(), 0x30, who, c.under([0, 1, 1], () => c.X(who, 0x9c)), 0, 1, 1);
      if ((news & 0xff) !== 0) {
        h('61da');
        c.A(0x0055e230, M, club(), who, a, why, 3);
        r.edi = box;
        if (box !== 0) { c.A(0x006500c0, box, M, club(), 0xa); c.A(0x0064fb60, box, M); }
      }
      const b = (v, ...o) => o.forEach(x => m.w8(u32(t + x), v)), w = (v, ...o) => o.forEach(x => m.w16(u32(t + x), v));
      w(0, 0xa, 0xc, 0xe, 0x10, 0x12, 0x1a, 0x1c, 0x1e, 0x20, 0x22);
      b(0, 0x17, 0x14, 0x15, 0x16, 0x27, 0x24, 0x25, 0x26, 0x34, 0x32);
      w(0x1388, 8, 0x18);
      b(1, 0x33);
    } finally { done(); }
  });
  // 00425ff0 (the same; he; ret 4): he is kept as the last one, unless he is
  // among those the club would have back
  def(0x00425ff0, 1, 'none', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'esi', 'edi');
    if (who === 0) no(0x00425ffc);
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: who }));
    m.w32(u32(t + 0x28), c.X(who, 8));
    if (m.u32(t) === 0) no(0x00426003);
    if (c.a(0x00752d70, m.u32(t), who) !== 0) no(0x00426026);
    if (c.a(0x00752dd0, m.u32(t), who) === 0) no(0x0042603b);
    m.w8(u32(t + 0x2c), 1);
  });
  // 00752700 (thiscall on a club; a pair of dwords; ret 4): put in +0x64
  def(0x00752700, 1, 'none', (R, t, p) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const b = m.u32(u32(p + 4));
    caller(R, u32(E - 4), regs(R, { esi: b })).X(u32(t + 0x64), 4, m.u32(u32(p)), b);
  });
  // 00621af0 (thiscall on the clubs' plans; a club, its former manager; ret
  // 8): what of the lists of the three is about him; his players' entries of
  // the kinds 0x1e to 0x2e and 0x3c to 0x42 go
  def(0x00621af0, 2, 'none', (R, t, club, man) => {
    const m = R.m, E = R.sp, I = u32(E - 8), J = u32(E + 8);
    club = u32(club); man = u32(man);
    saveReg(R, u32(E - 0xc), 'ebp');
    if (club === 0 || m.i8(u32(club + 0x60)) <= 0) return;                  // untested
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebp: club, esi: u32(club + 0x58) }), c = caller(R, u32(E - 0x10), r);
    if (firstClub(m, c, club) === 0) return;                                // untested
    if (m.u32(u32(firstClub(m, c, club) + 0x1c)) === 0) return;             // untested
    const side = r.esi = m.u32(u32(firstClub(m, c, club) + 0x1c));
    save(R, u32(E - 0x10), 'ebx', 'edi');
    c.esp = u32(E - 0x18);
    // the entries from the last on: f(its kind, its place)
    const each = (count, get, f) => {
      let i = i8(count() - 1);
      m.w8(I, i);
      r.ebx = lo(r.ebx, i);
      while (count() !== 0 && i > -1) {
        const k = r.edi = m.u32(I), e = get(k);
        if (e !== 0) f(m.i8(e), k);
        i = i8(i - 1);
        r.ebx = lo(r.ebx, i);
        m.w8(I, i);
      }
    };
    const none = (...a) => v => { [0x5a, 0x3c, 0x1e].forEach((k, i) => { if (v >= k) no(a[i]); }); };
    each(() => c.a(0x00535bd0, side), k => c.A(0x007530c0, side, k), none(0x00621ba2, 0x00621b9a, 0x00621b92));
    r.esi = man;
    if (man === 0) return;                                                  // untested
    const his = x => [() => c.x(vb(m, x, 4), 0xa8), k => c.X(vb(m, x, 4), 0xa4, k)];
    each(...his(man), none(0x00621c38, 0x00621c30, 0x00621c28));
    r.ebx = lo(r.ebx, 0);
    m.w8(J, 0);
    for (let i = 0; i < m.i8(u32(club + 0x60)); m.w8(J, ++i), r.ebx = lo(r.ebx, i)) {
      const team = r.edi = c.X(u32(club + 0x58), 0x24, m.u32(J));
      m.w32(u32(E - 4), team);
      if (team === 0) continue;                                             // untested
      for (let j = 0; j < m.i16(u32(team + 0x64)); j++) {
        r.ebp = j;
        const y = r.esi = c.X(u32(team + 0x5c), 0x24, j);
        if (y === 0 || c.x(vb(m, y, 4), 0x144) !== 0) continue;
        const p = r.esi = c.A(0x00722030, vb(m, y, 4));
        if (p === 0) continue;                                              // untested
        h('1cec');
        each(...his(p), (v, k) => {
          if (v >= 0x5a) no(0x00621d58);
          if ((v >= 0x1e && v <= 0x2e) || (v >= 0x3c && v <= 0x42)) { h('1d5c'); c.A(0x007616d0, p, k); }
        });
        r.edi = team;
      }
      r.ebp = club;
    }
  });
  // 0055e230 (thiscall on the news of it; the club, a dword, three bytes; ret
  // 0x14)
  def(0x0055e230, 5, 'none', (R, t, club, a, b1, b2, b3) => {
    const m = R.m;
    t = u32(t); club = u32(club);
    const man = club === 0 ? 0 : m.u32(u32(club + 0xb4));
    h(club === 0 ? 'e25d' : man !== 0 ? 'e24e' : 'e247');
    m.w32(u32(t + 0x20), club); m.w32(u32(t + 0x28), man !== 0 ? vb(m, man, 4) : 0); m.w32(u32(t + 0x24), a);
    [b1, b2, b3].forEach((v, i) => m.w8(u32(t + 0x2c + i), v));
  });
  // 005604b0 (its vf +4; a stream; ret 4): written; 0055e170 (its vf 0; one
  // of the staff; ret 4): is it for them: only of a well known club;
  // 00420fd0: its number
  def(0x005604b0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    if (m.u8(u32(s + 8)) !== 0) no(0x005604d0);
    if (c.a(0x0040e1a0, CLUBS, m.u32(u32(t + 0x20)), s) === 0) return 0;    // untested
    for (const o of [0x24, 0x28]) if (c.a(0x0072c4d0, CLUBS, m.u32(u32(t + o)), s, 0) === 0) return 0;   // untested
    return puts(m, c, s, t, fields(1, 0x2c, 0x2d, 0x2e)) ? 1 : 0;
  });
  def(0x0055e170, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: u32(t) }), c = caller(R, u32(E - 8), r);
    r.esi = c.A(0x00722030, vb(m, u32(x), 4));
    if (r.esi === 0) { h('e18d'); return 0; }
    const club = m.u32(u32(u32(t) + 0x20)), known = () => i16(c.A(0x00754570, club));
    if (known() > 0x222e) return 1;
    // a smaller club: for those of its part of the world or its country, or
    // its own
    h('e1a9');
    const p = r.esi, his = () => vb(m, p, 4);
    save(R, u32(E - 8), 'ebp', 'edi');
    c.esp = u32(E - 0x10);
    const own = r.edi = c.X(his(), 0x98);
    if (own === 0) { h('e217'); return own === club ? 1 : 0; }
    if (known() > 0x1c52) {
      const land = r.ebp = m.u32(u32(own + 0x9c));
      if (m.u32(u32(club + 0x9c)) === land) { h('e20e'); return 1; }
      if (c.X(his(), 0x60) === land) { h('e1f7'); return 1; }
    }
    const cup = r.esi = c.X(club, 0x34);
    if (c.X(own, 0x34) === cup) { h('e20c'); return 1; }
    return own === club ? 1 : 0;
  });
  for (const [a, v] of [[0x00420fd0, 0x1f5], [0x00627f80, 0x1a0], [0x0064bd70, 0xd], [0x0064a390, 7]]) def(a, 0, 'u16', R => lo16(eaxIn(R), v));
  // 0064fb60 (thiscall on the news; a message; ret 4): kept for those of the
  // users who have no club
  def(0x0064fb60, 1, 'u8', (R, t, msg) => {
    const m = R.m, E = R.sp, S1 = u32(E - 0x30);
    t = u32(t); msg = u32(msg);
    const done = seh(R, E, 0x00a69648);
    try {
      save(R, u32(E - 0x30), 'ebx', 'ebp', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x3c), r);
      c.A(0x00981f20, S1);
      r.ebx = msg; r.ebp = 0;
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(msg + 0x18)) === 0) {
        h('fb97');
        m.w32(u32(msg + 0x18), m.u32(u32(t + 8)));
        m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
      }
      if (c.x(msg, 4, S1) === 0) {                                          // untested
        h('fbb0');
        m.w32(u32(E - 4), NONE);
        c.A(0x0097f180, S1);
        return 0;
      }
      const users = () => m.u32(u32(t + 0xc));
      if (m.i16(u32(users() + 0x10)) > 0) {
        saveReg(R, u32(E - 0x40), 'esi');
        c.esp = u32(E - 0x40);
        for (let i = 0; i < m.i16(u32(users() + 0x10)); r.ebp = ++i) {
          const y = r.esi = c.X(u32(users() + 8), 0x24, i);
          if (c.X(vb(m, y, 4), 0x90) === 0 || c.X(vb(m, y, 4), 0x98) === 0) { h('fc20'); c.A(0x0064f3a0, t, c.under([S1, y, 0], () => c.X(msg, 0x1c)), S1, y, 0); }
        }
        c.esp = u32(E - 0x3c);
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x0097f180, S1);
      return 1;
    } finally { done(); }
  });
  // 006b5440 (thiscall on the supporters' part; one of the staff, his club, a
  // number; ret 0xc): kept in the club's record as the kind 0x1e
  def(0x006b5440, 3, 'none', (R, t, who, club, n) => {
    const m = R.m, E = R.sp, x = u32(E - 0x2c);
    club = u32(club);
    const done = seh(R, E, 0x00a6c498);
    m.w32(x, 0x00bff034); m.w32(u32(E - 0x28), 0x00add61c);
    m.w32(u32(E - 0x14), 0);
    m.w16(u32(E - 0x22), m.u16(YEAR)); m.w16(u32(E - 0x24), m.u16(TIME)); m.w8(u32(E - 0x20), m.u8(u32(TIME + 4)));
    m.w32(u32(E - 0x18), who);
    m.w32(u32(E - 0x10), i8(n));
    m.w32(u32(E - 4), 0);
    m.w8(u32(E - 0x1c), 0x1e);
    if (club !== 0 && m.u32(u32(club + 0x20)) === 0) {
      h('54b3');
      caller(R, x, regs(R, {})).A(0x006b2ef0, m.u32(u32(t + 0x18)), u32(m.u32(u32(m.u32(u32(club + 0x1c)) + 0x54)) + 0xc), x, 0);
    }
    done();
  });
  // 006beff0 (thiscall on the training manager; one of the staff, a club, a
  // number; ret 0xc), 007990b0 (thiscall on the club's plan; the club, a
  // byte; ret 8): who trains what, set as for nobody
  def(0x006beff0, 3, 'none', (R, t, who, club, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi');
    m.w32(u32(E - 0x10), t);
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x1c), r);
    r.ebp = c.A(0x00722090, who);
    if (r.ebp !== 0) no(0x006bf00b);
    if (club === 0) return;                                                 // untested
    const team = c.A(0x0074d2e0, club);
    if (team !== 0) c.A(0x007990b0, u32(team + 0xf4), team, lo(club, (n & 0xff) !== 1 ? 1 : 0));
  });
  def(0x007990b0, 2, 'none', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xc), r), x = r.esi = c.A(0x00753030, team);
    if (x !== 0) {
      // by its manager's two leanings
      h('90c4');
      const a = i8(c.x(x, 0x30));
      r.ebx = lo16(r.ebx, a);
      const b = i8(c.x(x, 0x54));
      const v = a >= 0x12 && b <= 0xc ? 0x61696877 : a <= 0xc && b >= 0x12 ? 0x61697463 : 0;
      if (v !== 0) { h('90e6'); m.w32(t, v); m.w32(u32(t + 4), v); m.w32(u32(t + 8), 3); return; }
    }
    m.w32(t, 1); m.w32(u32(t + 4), 2); m.w32(u32(t + 8), 3);
  });

  // ---- one of the staff made into another ------------------------------------------------

  // 00760630 (thiscall on a new person; the old one; ret 4): everything of
  // the old one's taken over, his lists too
  def(0x00760630, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, D8 = u32(E - 8), I = u32(E + 4);
    t = u32(t); o = u32(o);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: o, edi: t }), c = caller(R, u32(E - 0x18), r);
    const was = (slot, ...a) => c.X(vb(m, o, 4), slot, ...a), is = vb(m, t, 4);
    const d = (k, v) => m.w32(u32(t + k), v), b = (k, v) => m.w8(u32(t + k), v);
    const day = (k, x) => { m.w16(u32(t + k + 2), m.u16(u32(x + 6))); m.w16(u32(t + k), m.u16(u32(x + 4))); };
    m.w32(u32(is + 4), was(8));
    m.w32(u32(is + 8), m.u32(u32(vb(m, o, 4) + 8)));
    d(8, was(0x30, 0)); d(0xc, was(0x34, 0)); d(0x10, was(0x38, 0));
    day(0x18, was(0x5c, D8));
    d(0x20, was(0x60)); b(0x24, was(0x68)); b(0x26, was(0x6c)); d(0x28, was(0x84)); b(0x2c, was(0x88));
    day(0x34, was(0x8c));
    d(0x38, was(0x90));
    r.ebx = u32(t + 0x3c);
    m.w32(D8, r.ebx);
    b(0x3c, was(0x9c));
    day(0x44, was(0xa0));
    d(0x64, m.u32(u32(o + 0x64)));
    d(0x7c, was(0xac));
    b(0x94, m.u8(u32(o + 0x94)));
    d(0x98, m.u32(u32(o + 0x98)));
    d(0x80, m.u32(u32(o + 0x80)));
    const to = r.ebp = u32(t + 0x48), from = u32(o + 0x48);
    m.w32(u32(o + 0x80), 0);
    r.ebx = from;
    moved(R, c, to, from, I);
    c.A(0x0075fd30, u32(t + 0x54), u32(o + 0x54));
    r.esi = u32(o + 0x84);
    c.A(0x0075fd30, u32(t + 0x84), r.esi);
    if (c.A(0x007220f0, is) === 0) {
      const k = r.esi = u32(t + 0x3c);
      if (c.a(0x00722520, null, m.u8(k)) !== 0) { h('089c'); c.A(0x007226d0, null, k, 1); }
    }
  });
  // the things of a list (their count +8) put in another, emptied first; the
  // place is kept in the byte at I
  function moved(R, c, to, from, I) {
    const m = R.m;
    c.X(to, 0x18, 1, 1);
    m.w8(I, 0);
    for (let i = 0; i < m.i8(u32(from + 8)); m.w8(I, ++i)) c.X(to, 4, m.u32(c.X(from, 0x1c, m.u32(I))));
    c.X(from, 0x18, 0, 1);
  }
  def(0x0075fd30, 1, 'u8', (R, t, x) => {
    const m = R.m, n = m.u8(u32(x));
    t = u32(t); x = u32(x);
    if (n === 0) return 1;
    h('fd3a');                                                              // untested
    m.w8(t, m.u8(t) + n);
    const last = m.u32(u32(t + 8)), head = m.u32(u32(x + 4));
    if (last !== 0) { m.w32(u32(last + 4), head); if (head !== 0) m.w32(u32(head + 8), last); } else m.w32(u32(t + 4), head);
    m.w32(u32(t + 8), m.u32(u32(x + 8)));
    for (const o of [0xc, 8, 4]) m.w32(u32(x + o), 0);
    m.w8(x, 0);
    return 1;
  });
  // 0079a5a0 (thiscall on a part of the new one, its offset in front of it;
  // the old one; ret 4), 0079a130, 0076c7c0: the same for one who plays, from
  // the player's own fields on
  def(0x0079a5a0, 1, 'none', (R, t, o) => R.port(0x0079a130)(R, u32(t - R.m.u32(u32(t - 4))), o));
  def(0x0079a130, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: o, edi: t }), c = caller(R, u32(E - 0xc), r);
    r.ebx = c.A(0x00722050, vb(m, o, 4));
    const coach = c.A(0x00722010, vb(m, o, 4));
    if (r.ebx === 0) no(coach !== 0 ? 0x0079a170 : 0x0079a17e);
    c.A(0x0076c7c0, u32(t - 0x38), o);
  });
  def(0x0076c7c0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); o = u32(o);
    m.w32(I, t);
    save(R, I, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o }), c = caller(R, u32(E - 0xc), r);
    const p = c.A(0x00722050, vb(m, o, 4));
    if (p !== 0) {
      h('c7e0');
      const T = u32(t - 0xb4);
      for (let k = 0; k < 0x10; k += 2) m.w16(u32(T + k), m.u16(u32(p + 8 + k)));
      for (let k = 0x10; k < 0x1c; k += 4) m.w32(u32(T + k), m.u32(u32(p + 8 + k)));
      m.w8(u32(t - 0x94), m.u8(u32(p + 0x28)));
      m.w8(u32(t - 0x38), m.u8(u32(p + 0x84)));
      m.w16(u32(t - 0x88), m.u16(u32(p + 0x34))); m.w16(u32(t - 0x86), m.u16(u32(p + 0x36)));
      m.w8(u32(t - 0x84), m.u8(u32(p + 0x38)));
      m.w32(u32(t - 0x80), m.u32(u32(p + 0x3c)));
      save(R, u32(E - 0xc), 'ebx', 'ebp');
      m.w32(u32(t - 0x2c), m.u32(u32(p + 0x90)));
      m.w32(u32(t - 0x90), m.u32(u32(p + 0x2c)));
      m.w32(u32(p + 0x2c), 0);
      c.esp = u32(E - 0x14);
      r.ebp = u32(t - 0x28); r.edi = u32(p + 0x94);
      moved(R, c, r.ebp, r.edi, I);
      r.edi = o; r.ebp = regs(R, {}).ebp;
      c.esp = u32(E - 0xc);
    }
    const all = u32(t - 0xb8);
    c.A(0x00760630, u32(all + m.u32(u32(m.u32(all) + 8))), o);
  });
  // 0076cd80 (thiscall; a person's number; ret 4): that person in +0x90
  def(0x0076cd80, 1, 'none', (R, t, id) => {
    const m = R.m, L = m.u32(0x00d54f14), l = m.u32(L);
    t = u32(t); id = i32(id);
    saveReg(R, u32(R.sp - 4), 'esi');
    if (id < 0 || id >= m.i32(u32(l + 8))) { h('cdbd'); return; }           // untested
    if (id < m.i32(u32(L + 0x14))) no(0x0076cdae);
    m.w32(u32(t + 0x90), caller(R, u32(R.sp - 4), regs(R, { esi: t })).X(l, 0x24, id));
  });
  // 007505e0 (thiscall on a list of dwords; one, its place, a mark; ret 0xc)
  def(0x007505e0, 3, 'none', (R, t, v, i) => {
    const m = R.m;
    save(R, R.sp, 'ebp', 'esi');
    if (i16(i) >= m.i16(u32(t + 8))) no(0x00750600);
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i16(i)), v);
  });
  // two bytes with their lowest bit never set
  for (const [a, k] of [[0x0079a2e0, 0x35], [0x0079a2d0, 0x34]]) {
    def(a, 1, 'none', (R, t, v) => { if ((v & 1) !== 0 && k === 0x35) no(a + 8); R.m.w8(u32(t + k), v & ~1); });
  }

  // ---- more news -------------------------------------------------------------------------

  // 006491f0 (thiscall): a new one, empty
  def(0x006491f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bfa3f4); m.w32(u32(t + 4), 0x00bfa3e8); m.w32(u32(t + 0x20), 0);
    return t;
  });
  // 00577b20 (thiscall; a person, a word; ret 8): about him, with no number
  // for most nations
  def(0x00577b20, 2, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    if (o === 0) no(0x00577b2c);
    m.w32(u32(t + 0x20), o);
    const c = caller(R, u32(E - 8), regs(R, { esi: o, edi: t })), land = () => c.X(c.X(o, 0x60), 8);
    if (land() === 0x2fd || land() === 0x319) no(0x00577b67);
    m.w16(u32(t + 0x24), 0xffff);
  });
  // the writers of three of them (a stream; ret 4): a person (0072c4d0) and a
  // field; 00574840: a competition (007388a0) and a person
  for (const [a, put] of [[0x00577aa0, [2, 0x24]], [0x005772f0, [1, 0x24]]]) {
    def(a, 1, 'u8', (R, t, s) => {
      const m = R.m, E = R.sp;
      t = u32(t); s = u32(s);
      save(R, E, 'esi', 'edi');
      const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
      if (c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 0x20)), s, 0) === 0) return 0;     // untested
      return puts(m, c, s, t, [put]) ? 1 : 0;
    });
  }
  def(0x00574840, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    if (c.a(0x007388a0, CLUBS, m.u32(u32(t + 0x20)), s, 0, 0) === 0) return 0;    // untested
    return c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 0x24)), s, 0) !== 0 ? 1 : 0;
  });
  // a byte through an argument's slot, as the compiler left it
  const putByte = (R, c, s, slot, v) => { R.m.w8(slot, v); return c.a(0x00974400, s, R.m.u32(slot)) !== 0; };
  // 00551e60 (the same): a competition, pairs of a competition and a dword,
  // and more of it
  def(0x00551e60, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, A = u32(E + 4), Y = u32(E - 4);
    t = u32(t); s = u32(s);
    m.w32(Y, t);
    save(R, Y, 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: s }), c = caller(R, u32(E - 0xc), r);
    if (c.a(0x00738360, CLUBS, m.u32(u32(t + 0x20)), s) === 0) return 0;    // untested
    if (!putByte(R, c, s, A, m.u8(u32(t + 0x2c)))) return 0;                // untested
    save(R, u32(E - 0xc), 'ebx', 'edi');
    c.esp = u32(E - 0x14);
    m.w8(A, 0);
    r.edi = u32(t + 0x24);
    for (let i = 0; r.ebx = lo(r.ebx, i), i < m.i8(u32(t + 0x2c)); m.w8(A, ++i)) {
      const e = c.X(r.edi, 0x1c, m.u32(A)), v = m.u32(u32(e + 4));
      m.w32(Y, v);
      if (c.a(0x007388a0, CLUBS, m.u32(e), s, 0, 0) === 0) return 0;        // untested
      if (c.a(0x00974490, s, v) === 0) return 0;                            // untested
    }
    if (c.a(0x00974410, s, m.u16(u32(t + 0x30))) === 0 || c.a(0x00974490, s, m.u32(u32(t + 0x34))) === 0) return 0;   // untested
    if (!puts(m, c, s, t, fields(1, 0x38, 0x39))) return 0;                 // untested
    return c.a(0x00548270, CLUBS, m.u32(u32(t + 0x3c)), s) !== 0 ? 1 : 0;
  });
  // 005759f0 (the same) and 006247c0 (one entry of its list): who is in a
  // draw
  def(0x005759f0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, A = u32(E + 4), Y = u32(E - 4);
    t = u32(t); s = u32(s);
    m.w32(Y, t);
    save(R, Y, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 0xc), r);
    if (c.a(0x007388a0, CLUBS, m.u32(u32(t + 0x24)), s, 0, 0) === 0) return 0;    // untested
    if (c.a(0x00738360, CLUBS, m.u32(u32(t + 0x20)), s) === 0) return 0;          // untested
    if (!putByte(R, c, s, A, m.u8(u32(t + 0x30)))) return 0;                      // untested
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    c.esp = u32(E - 0x14);
    r.ebx = lo(r.ebx, 0);
    m.w8(A, 0);
    if (m.i8(u32(t + 0x30)) > 0) r.ebp = u32(t + 0x28);
    for (let i = 0; i < m.i8(u32(t + 0x30)); m.w8(A, ++i), r.ebx = lo(r.ebx, i)) {
      c.A(0x006247c0, c.under([s], () => c.X(u32(t + 0x28), 0x24, m.u32(A))), s);
    }
    if (c.a(0x00974400, s, m.u8(u32(t + 0x34))) === 0) return 0;                  // untested
    for (const [n, l, f] of [[0x40, 0x38, 0x00575aab], [0x4c, 0x44, 0x00575b06]]) {
      if (!putByte(R, c, s, Y, m.u8(u32(t + n)))) return 0;                       // untested
      r.ebx = lo(r.ebx, 0);
      m.w8(A, 0);
      if (m.i8(u32(t + n)) > 0) no(f);
    }
    return 1;
  });
  def(0x006247c0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, A = u32(E + 4), Y = u32(E - 4);
    t = u32(t); s = u32(s);
    m.w32(Y, t);
    save(R, Y, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 0xc), r);
    if (c.a(0x007388a0, CLUBS, m.u32(t), s, 0, 0) === 0) return 0;                // untested
    if (c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 4)), s, 0) === 0) return 0;          // untested
    const list = (n, l, two) => {
      if (!putByte(R, c, s, two ? Y : A, m.u8(u32(t + n)))) return false;                   // untested
      if (c.esp === u32(E - 0xc)) { save(R, u32(E - 0xc), 'ebx', 'ebp'); c.esp = u32(E - 0x14); }
      m.w8(A, 0);
      r.ebx = lo(r.ebx, 0);
      if (m.i8(u32(t + n)) > 0) r.ebp = u32(t + l);
      for (let i = 0; i < m.i8(u32(t + n)); m.w8(A, ++i), r.ebx = lo(r.ebx, i)) {
        h('47c0:' + n);
        const x = c.under(two ? [s, 0, 0] : [s, 0], () => c.X(u32(t + l), 0x24, m.u32(A)));
        if ((two ? c.a(0x007388a0, CLUBS, x, s, 0, 0) : c.a(0x0072c4d0, CLUBS, x, s, 0)) === 0) return false;   // untested
      }
      return true;
    };
    if (!list(0x10, 8, false) || !list(0x1c, 0x14, true)) return 0;               // untested
    return c.a(0x00974400, s, m.u8(u32(t + 0x20))) !== 0 ? 1 : 0;
  });
  // 0055ec80 (a message's vf 0; one of the staff; ret 4): is it for him: his
  // vf +0x98 is the message's +0x24
  def(0x0055ec80, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const p = c.A(0x00722030, vb(m, u32(x), 4));
    if (p === 0) return 0;                                                  // untested
    const y = c.X(vb(m, p, 4), 0x98);
    return y !== 0 && y === m.u32(u32(t + 0x24)) ? 1 : 0;
  });
  // 00575cc0 (thiscall; a competition, a list, another number, a mark; ret
  // 0x10): the news of a draw: the list taken over, how many there are in all
  def(0x00575cc0, 4, 'none', (R, t, a, list, o, mark) => {
    const m = R.m, E = R.sp, I = u32(E - 4), J = u32(E + 8);
    t = u32(t); list = u32(list);
    m.w32(I, t);
    save(R, I, 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(t + 0x28), r = regs(R, { edi: t, esi: L }), c = caller(R, u32(E - 0x14), r);
    c.X(L, 0x18, 1, 1);
    r.ebp = list;
    m.w8(I, 0);
    for (let i = 0; r.ebx = lo(r.ebx, i), i < m.i8(u32(list + 8)); m.w8(I, ++i)) c.X(L, 4, m.u32(c.X(list, 0x1c, m.u32(I))));
    m.w32(u32(t + 0x20), o); m.w32(u32(t + 0x24), a);
    m.w8(u32(t + 0x34), 0);
    m.w8(J, 0);
    for (let i = 0; r.ebx = lo(r.ebx, i), i < m.i8(u32(t + 0x30)); m.w8(J, ++i)) {
      const x = c.X(L, 0x24, m.u32(J));
      if (x !== 0) m.w8(u32(t + 0x34), m.u8(u32(t + 0x34)) + m.u8(u32(x + 0x10)));
    }
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x1d), 2);
    m.w8(u32(t + 0x1c), (mark & 0xff) === 0 ? 0xff : 0xfd);
  });
  // 00627fa0 (thiscall): its end
  def(0x00627fa0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(t + o), v);
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    w(0, 0x00bf665c); w(4, 0x00bf6650); w(0x44, 0x00ab6028);
    if (m.u32(u32(t + 0x48)) !== 0) no(0x00627fc1);
    m.w8(u32(t + 0x4c), 0);
    w(0x38, 0x00ab6028);
    if (m.u32(u32(t + 0x3c)) !== 0) no(0x00627fde);
    m.w8(u32(t + 0x40), 0);
    w(0x28, 0x00bf5e5c);
    const x = m.u32(u32(t + 0x2c));
    if (x !== 0) { h('7ffb'); caller(R, u32(E - 8), regs(R, { ebx: 0, esi: t })).A(FREE, null, x); w(0x2c, 0); }
    m.w8(u32(t + 0x30), 0);
    w(0xc, DATE_VT); w(4, 0x00ab5e84); w(0, 0x00ab534c);
  });

  // ---- small ones ------------------------------------------------------------------------

  // qsort's orders: 0080fc60 (two places of ties): by the byte +8, those with
  // none (-1) last, then by +0xa from the greatest down; 00722d90 (two places
  // of persons): from the greater vf +0x10 of the player down
  def(0x0080fc60, 2, 'u32', (R, _, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b)), p = m.i8(u32(x + 8)), q = m.i8(u32(y + 8));
    saveReg(R, u32(R.sp - 4), 'esi');
    if (p === -1) return q === -1 ? 0 : 1;                                  // untested
    if (q === -1) return NONE;                                              // untested
    return p !== q ? u32(p - q) : u32(m.i8(u32(y + 0xa)) - m.i8(u32(x + 0xa)));
  });
  def(0x00722d90, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const x = m.u32(u32(a)), y = m.u32(u32(b));
    const r = regs(R, { ebx: 0, ebp: 0, esi: x, edi: y }), c = caller(R, u32(E - 0x10), r);
    const known = p => {
      const it = () => c.A(0x00a40114, null, p, 0, 0x00d0b6d4, 0x00d0b704, 0);
      return p !== 0 && it() !== 0 ? c.X(it(), 0x10) : 0;
    };
    r.ebp = known(x);
    r.ebx = known(y);
    return u32(i16(r.ebx) - i16(r.ebp));
  });
  // 008c5140 (thiscall; one of 23; ret 4)
  def(0x008c5140, 1, 'u32', (R, t, k) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    if (i8(k) < 0 || i8(k) >= 0x17) no(0x008c514f);
    return R.m.u32(u32(u32(t) + 4 * i8(k) + 4));
  });
  // 0041bcb0 (thiscall on a list of sides): each side's 23 looked at: nobody
  // is in any
  def(0x0041bcb0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 8);
    t = u32(t);
    save(R, I, 'ebp');
    m.w32(u32(E - 4), t);
    if (m.i16(u32(t + 0xc)) <= 0) return;                                   // untested
    save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, {}), c = caller(R, u32(E - 0x18), r);
    for (let i = 0; i < m.i16(u32(t + 0xc)); i++) {
      r.ebp = i;
      const x = r.esi = c.A(0x0041bc30, t, i);
      for (let j = 0; r.ebx = lo(r.ebx, j), m.w8(I, j), j < 0x17; j++) {
        r.edi = m.u32(I);
        const k = i32(c.A(0x008c5140, x, r.edi));
        if (k <= -1) continue;
        const all = m.u32(0x00d54efc);
        if (k < m.i32(u32(all + 0x14))) no(0x0041bcfc);
        const old = m.u32(all);
        if (k >= m.i32(u32(old + 8))) no(0x0041bd17);
        if (c.A(0x00722130, c.X(old, 0x24, u32(k))) !== 0) no(0x0041bd24);
      }
    }
  });
  // 00774ad0 (thiscall on a list): one of the kind 0x11 in it
  def(0x00774ad0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebx', 'esi');
    const r = regs(R, { esi: t });
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 8)) <= 0) no(0x00774b05);
    if (m.u8(caller(R, u32(E - 0xc), r).X(t, 0x24, m.u32(I))) !== 0x11) no(0x00774af4);
    return 1;
  });

  // --- a rule of a competition that leaves men out: whom each side names ---

  // 00757290 (thiscall on a club; a kind; ret 4): its note 0x1d of that kind
  // out of the list +0x64
  def(0x00757290, 1, 'none', (R, t, kind) => {
    const m = R.m, E = R.sp, I = u32(E - 4), list = u32(t + 0x64);
    saveReg(R, u32(E - 8), 'ebx');
    m.w32(I, t);
    let k = i8(m.u8(u32(t + 0x6c)) - 1);
    m.w8(I, k);
    if (k <= -1) return;
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { esi: list }), c = caller(R, u32(E - 0x10), r);
    for (; k > -1; m.w8(I, --k)) {
      r.ebx = lo(r.ebx, k); r.edi = m.u32(I);
      const x = c.X(list, 0x1c, m.u32(I));
      if (m.u8(x) !== 0x1d || m.u8(u32(x + 2)) !== (kind & 0xff)) { h('72bf'); continue; }
      c.X(list, 0x10, m.u32(I), 1, 1);
      return;
    }
  });
  // 00759760 (the same): the note put anew
  def(0x00759760, 1, 'none', (R, t, kind) => {
    const m = R.m, E = R.sp, I = u32(E - 8), list = u32(t + 0x64);
    save(R, u32(E - 8), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    let k = i8(m.u8(u32(t + 0x6c)) - 1);
    r.ebx = lo(r.ebx, k);
    m.w8(I, k);
    if (k > -1) {
      saveReg(R, u32(E - 0x14), 'edi');
      const was = r.edi;
      r.edi = list; c.esp = u32(E - 0x14);
      do { c.X(list, 0x1c, m.u32(I)); r.ebx = lo(r.ebx, --k); m.w8(I, k); } while (k > -1);
      r.edi = was; c.esp = u32(E - 0x10);
    }
    r.ebx = u32(kind);
    c.A(0x00757290, t, kind);
    [0x1d, 0, kind, 0].forEach((v, i) => m.w8(u32(I + i), v));
    c.X(list, 4, m.u32(I), 0);
  });
  // 0075a3e0 (thiscall on a club): what is noted of the third kind: nothing
  def(0x0075a3e0, 0, 'u32', (R, t) => {
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) }));
    const x = c.A(0x00755f60, t, 3, 0, NONE);
    if (x === 0) return 0;
    h('a3f2');                                                              // untested
    return c.A(0x006ac3a0, t, x);
  });
  // 007a60e0 (thiscall on a competition's code; which list, a kind, the list;
  // ret 0xc): filled by the function the code names
  def(0x007a60e0, 3, 'u8', (R, t, which, kind, list) => {
    const c = caller(R, R.sp, regs(R, {}));
    const f = c.A(0x007a6020, t, 0x00c1ec08);
    if (f === 0) return 0;                                                  // untested
    c.A(f, null, which, kind, list, 0x00d54ec8);
    return 1;
  });
  // 007fd7e0 (thiscall on a list of three words an item; ret 0xc): one put at
  // the end; its place
  def(0x007fd7e0, 3, 'u32', (R, t, a, b, d) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    if (m.u16(u32(t + 8)) === m.u16(u32(t + 0xc))) {
      const cap = i16(m.u16(u32(t + 0xc)) + 0x32);
      m.w16(u32(t + 0xc), cap);
      m.w32(u32(t + 4), caller(R, u32(E - 4), regs(R, { esi: t })).A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(cap * 12)));
    }
    const p = u32(m.u32(u32(t + 4)) + 12 * m.i16(u32(t + 8)));
    m.w32(p, a); m.w32(u32(p + 4), b); m.w32(u32(p + 8), d);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });
  // 007ffd30 (cdecl; which, a kind, a list, the database): the nations with a
  // league of three levels, each with its competition and a number
  def(0x007ffd30, 4, 'none', (R, _, which, kind, list, db) => {
    const m = R.m, E = R.sp, N = u32(E - 4);
    db = u32(db); list = u32(list);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    if ((which & 0xff) !== 1) return;                                       // untested
    const r = regs(R, { edi: db }), c = caller(R, u32(E - 0x20), r);
    m.w32(u32(E + 4), c.A(0x00404230, m.u32(u32(db + 0x18)), 0x0013db94));
    const n = m.i32(u32(m.u32(m.u32(u32(db + 0x64))) + 8));
    r.ebp = 0;
    m.w32(u32(E - 0x10), n);
    if (n <= 0) return;                                                     // untested
    const k = m.u8(u32(E + 8));
    r.ebx = lo(r.ebx, k);
    for (let i = 0; i < n; r.ebp = u32(++i)) {
      const land = r.esi = c.A(0x00732240, db, i);
      if (k === 0) m.w8(N, 1);
      if (k === 2) { h('fd8c'); m.w8(N, 3); }
      const own = () => m.u32(u32(land + 0x88));
      if (own() === 0) continue;
      const top = m.u32(u32(own() + 0x48));
      if (top === 0 || c.X(top, 8) !== 3) continue;
      if (k === 0) {
        h('fdbc');
        const how = m.i8(u32(land + 0x8c));
        if (c.X(own(), 8) === 0x0013db92) { if (how <= 0 || how > 3) m.w8(N, 0); } else if (c.X(own(), 8) === 0x0013db94 && how !== 1) m.w8(N, 0);
      }
      if (k === 1) m.w8(N, c.X(own(), 8) !== 0x0013db92 ? 4 : 2);
      let x = r.edi = own();
      if (x !== 0 && c.X(x, 8) === 0x0013db96) { h('fe3d'); x = r.edi = m.u32(u32(E + 4)); }
      const v = m.u32(N);
      r.esi = v;
      c.X(list, 4, land, x, v);
      r.edi = db;
    }
  });
  // 007dd6b0 (thiscall; a side, marks, a kind; ret 0xc): the men without the
  // note let go when the marks say so
  def(0x007dd6b0, 3, 'none', (R, t, side, marks, kind) => {
    if ((marks & 0xc) === 0) return;
    h('d6b8');                                                              // untested
    caller(R, R.sp, regs(R, { eax: kind })).A(0x007dd310, t, side, kind, marks);
  });
  // 007db0d0 (thiscall on a player; a club, a kind; ret 8): may he be left out
  def(0x007db0d0, 2, 'u8', (R, t, club, kind) => {
    const m = R.m, E = R.sp, OUT = u32(E + 8);
    t = u32(t); club = u32(club); kind = u32(kind);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: kind }), c = caller(R, u32(E - 8), r);
    const x = c.A(0x007fd120, null, kind);
    const y = x !== 0 ? m.u32(u32(x + 0x1c)) : 0;
    if (y === 0 || (m.u8(u32(y + 0xc)) & 8) !== 0) return 1;
    r.edi = club;
    if (c.x(t, 0x54, club, kind, OUT) !== 0) return 1;
    const he = vb(m, t, 4), away = () => c.X(he, 0x90) !== 0 && m.u32(u32(c.X(he, 0x90) + 0x1c)) !== club;
    if (c.X(he, 0xdc) !== 0 && m.u32(u32(c.X(he, 0xdc) + 8)) === club && c.x(t, 0x68) !== 0 && away()) return 0;
    if (c.x(t, 0x50, 0, 0) !== 0 && away()) return 0;
    const note = m.u32(OUT);
    return note !== 0 && m.u8(note) === 0x1c ? 0 : 1;
  });
  // 007dcbb0 (thiscall, this not read; a club, how many, a number, a kind,
  // 0, a rule; ret 0x18): the best of the club's men who are not hurt nor
  // away get the note 0x19 of that kind, till there are so many
  def(0x007dcbb0, 6, 'none', (R, t, club, many, num, kind, soft) => {
    const m = R.m, E = R.sp, LEFT = u32(E - 0x171), OUT = u32(E - 0x158), NOTED = u32(E - 0x160), PTR = u32(E - 0x164);
    const HOW = u32(E - 0x16c), N = u32(E - 0x14c), CAP = u32(E - 0x148), IDX = u32(E - 0x170), BEST = u32(E - 0xd4), J = u32(E - 0x144);
    club = u32(club); kind = u32(kind);
    const done = seh(R, E, 0x00a7b906);
    try {
      save(R, u32(E - 0x174), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: 0, ebx: 0 }), c = caller(R, u32(E - 0x184), r);
      m.w8(LEFT, 0); m.w32(u32(E - 0x150), 0); m.w16(N, 0); m.w32(u32(E - 0x154), 0x00ab62c4); m.w16(CAP, 0);
      m.w32(u32(E - 4), 0); m.w32(PTR, 0); m.w8(NOTED, 0); m.w32(u32(E - 0x168), 0x00c2668c); m.w8(u32(E - 0x15c), 0);
      const most = Math.min(i8(many), 0x32);
      m.w8(u32(E - 4), 1);
      m.w8(HOW, most);
      r.ebp = club;
      const list = u32(club + 0x58), teams = () => m.i8(u32(club + 0x60));
      m.w8(IDX, 0);
      for (let k = 0; k < teams(); m.w8(IDX, ++k)) {
        const team = c.X(list, 0x24, m.u32(IDX)), n = m.u16(u32(team + 0x64));
        m.w32(J, 0); m.w32(u32(E - 0x13c), n);
        if (i16(n) <= 0) continue;                                          // untested
        const men = u32(team + 0x5c);
        m.w32(u32(E - 0x140), men);
        for (let j = 0; j < i16(n); m.w32(J, ++j)) {
          const p = r.esi = c.X(men, 0x24, j), he = vb(m, p, 4);
          if (c.x(he, 0x144) !== 0) continue;
          r.edi = kind;
          if (c.x(p, 0x54, club, kind, OUT) !== 0) {
            h('ccbf');
            if (m.u8(m.u32(OUT)) === 0x19) {
              const l = m.i8(NOTED);
              if (l === m.i8(u32(E - 0x15c))) {
                m.w8(u32(E - 0x15c), l + 0x1e);
                m.w32(PTR, c.A(0x00401050, 0x00eecc70, m.u32(PTR), u32(4 * i8(l + 0x1e))));
              }
              m.w32(u32(m.u32(PTR) + 4 * l), p);
              m.w8(NOTED, l + 1);
            }
            m.w8(LEFT, m.u8(LEFT) + 1);
          } else {
            const o = m.u32(OUT);
            if (o !== 0 && m.u8(o) === 0x1b) { h('cd15'); m.w8(u32(E + 0xc), m.u8(u32(E + 0xc)) - 1); continue; }   // untested
            if (c.x(p, 0x5c, club, kind) === 0) continue;
          }
          if (c.X(he, 0xdc) !== 0 && m.u32(u32(c.X(he, 0xdc) + 8)) === club && c.x(p, 0x68) !== 0) {
            h('cd6e');
            if (c.X(he, 0x90) !== 0 && m.u32(u32(c.X(he, 0x90) + 0x1c)) !== club) { h('ce45:a'); continue; }
          }
          if (c.x(p, 0x50, 0, 0) !== 0 && c.X(he, 0x90) !== 0 && m.u32(u32(c.X(he, 0x90) + 0x1c)) !== club) { h('ce45'); continue; }
          const n0 = m.i16(N);
          if (n0 === m.i16(CAP)) {
            const cap = i16(n0 + 0x32), size = r.edi = u32(4 * cap);
            m.w16(CAP, cap);
            const l = c.A(0x00a3ff4c, null, r.ebx, size);
            if (l === 0) no(0x007dce0d);
            m.w32(u32(E - 0x150), l);
            r.ebx = l;
          }
          m.w32(u32(r.ebx + 4 * n0), p);
          m.w16(N, n0 + 1);
        }
        r.esi = 0;
      }
      // the places of a side of so many, and the best for each
      const [half, wing, more, front, deep, mid] = [0x007dce80, 0x007dce8f, 0x007dce9e, 0x007dcead, 0x007dcec1, 0x007dced0].map(a => imm(a, 4));
      [1, 1, ...imms(0x007dceee, 7, 2, 2), half, half, wing, wing, ...imms(0x007dcefc, 7, 2, 2), more, more, front, front, front, deep, deep, mid, mid, mid]
        .forEach((v, i) => m.w16(u32(E - 0x138 + 2 * i), v));
      if (most > 0x14) {
        h('cf07');
        for (let i = 0x14; i < most; i++) m.w16(u32(E - 0x138 + 2 * i), 0);
        r.edi = u32(E - 0x138 + 2 * most);
      }
      if (teams() > 0) r.esi = c.X(list, 0x24, 0);
      const boss = c.A(0x00753030, club);
      c.A(0x00727600, null, r.ebx, m.u32(N), u32(E - 0x138), m.u32(HOW), 0, BEST, 0x5882, r.esi, 0, boss, 0, 0, 0, 0, 0, 0, m.u32(u32(E + 0x18)), 0);
      // those who had the note and are not among the best lose it, as many as
      // may be changed
      let l = m.i8(NOTED) - 1;
      r.ebx = lo(r.ebx, l);
      m.w8(IDX, l);
      for (; l > -1 && m.u8(u32(E + 0xc)) !== 0; r.ebx = lo(r.ebx, --l), m.w8(IDX, l)) {
        const p = c.X(u32(E - 0x168), 0x24, m.u32(IDX));
        let i = m.i8(HOW) - 1;
        for (; i > -1; i--) if (m.u32(u32(BEST + 4 * i)) === p) break;
        if (i > -1) continue;
        h('cfd3');
        const rest = [club, kind, (soft & 0xff) !== 0 ? 0x1b : NONE];
        c.A(0x0076a410, c.under(rest, () => c.A(0x00722050, vb(m, p, 4))), ...rest);
        m.w8(LEFT, m.u8(LEFT) - 1);
        m.w8(u32(E + 0xc), m.u8(u32(E + 0xc)) - 1);
      }
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i < most; r.ebx = lo(r.ebx, ++i)) {
        if (m.i8(LEFT) >= m.i8(u32(E + 8))) break;
        const x = m.u32(u32(BEST + 4 * i));
        if (x === 0) continue;
        const p = r.esi = c.A(0x00722050, vb(m, x, 4));
        if (p === 0) continue;
        r.edi = kind;
        if (c.x(p, 0x54, club, kind, OUT) !== 0) { h('d0c4'); continue; }
        if (m.u32(OUT) !== 0 && m.u8(m.u32(OUT)) === 0x1b) { h('d0a1'); continue; }   // untested
        h((soft & 0xff) !== 0 ? 'd0b3' : 'd0b7');                           // d0b3 untested
        c.A(0x0076cdd0, p, club, kind, (soft & 0xff) !== 0 ? 0x1a : 0x19);
        m.w8(LEFT, m.u8(LEFT) + 1);
      }
      const noted = m.u32(PTR);
      r.esi = m.u32(0x00ab51dc);
      m.w32(u32(E - 0x168), 0x00c2668c);
      if (noted !== 0) { h('d0e4'); c.A(FREE, null, noted); m.w32(PTR, 0); }
      m.w8(NOTED, 0); m.w8(u32(E - 0x15c), 0);
      m.w32(u32(E - 0x168), 0x00c11ebc);
      const all = m.u32(u32(E - 0x150));
      if (all !== 0) c.A(FREE, null, all);
    } finally { done(); }
  });
  // 007fe2e0 (thiscall on a rule; a kind, how it is used, a competition's
  // code; ret 0xc): every side it is for names its men anew
  def(0x007fe2e0, 3, 'none', (R, t, kind, how, code) => {
    const m = R.m, E = R.sp, L = u32(E - 0x60), I = u32(E + 8), N = u32(E + 0xc);
    t = u32(t); how = u32(how); code = u32(code);
    const done = seh(R, E, 0x00a7d6c6);
    try {
      save(R, u32(E - 0x6c), 'ebx', 'ebp', 'edi');
      const r = regs(R, { ebx: t, ebp: 0 }), c = caller(R, u32(E - 0x78), r);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00c27e98); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      const all = c.A(0x007ce600, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
      m.w32(u32(E - 0x68), all);
      const rules = c.A(PART, null, m.u8(0x00d0d309));
      r.edi = how;
      m.w32(u32(E - 0x6c), rules);
      const marks = () => m.u8(u32(how + 5));
      if ((marks() & 1) !== 0) { h('e358'); c.A(0x007fd6b0, t); }
      if ((marks() & 0x20) !== 0) {
        h('e365');                                                          // untested
        if (m.u32(u32(how + 8)) === 0) {
          const raw = c.A(NEW, null, 0x10);
          m.w32(I, raw);
          m.w8(u32(E - 4), 1);
          const x = raw !== 0 ? c.A(0x00434a50, raw) : 0;
          m.w8(u32(E - 4), 0);
          m.w32(u32(t + 0x1c), x);
        }
        if (m.u32(u32(t + 0x1c)) !== 0) c.A(0x00774b20, m.u32(u32(t + 0x1c)), m.u32(u32(how + 8)));
      }
      m.w8(u32(t + 0x20), (marks() >>> 1) & 1);
      if (c.a(0x007a60e0, code, m.u8(t), kind, L) === 0) { h('e3d0'); c.A(0x007fd9c0, L); return; }   // untested
      saveReg(R, u32(E - 0x7c), 'esi');
      c.esp = u32(E - 0x7c);
      const n = m.u32(u32(L + 8));
      m.w32(I, 0); m.w32(N, n);
      for (let i = 0; i < m.i16(N); m.w32(I, ++i)) {
        const x = r.ebp = c.X(L, 0x1c, m.u32(I));
        m.w32(u32(E + 4), x);
        const club = r.esi = c.A(0x0074d2e0, m.u32(x));
        if (club === 0) continue;                                           // untested
        if ((marks() & 2) !== 0) no(0x007fe444);
        c.A(0x0075a3e0, club);
        if ((marks() & 0x10) !== 0) { h('e598'); continue; }
        const k = () => m.u8(u32(t + 3));
        c.A(0x00759760, club, k());
        if (c.a(0x006e02b0, m.u32(u32(E - 0x6c))) === 0 && (marks() & 0xc) !== 0) { h('e4ad'); continue; }
        if (m.u8(u32(x + 8)) === 0) { h('e598:b'); continue; }
        const boss = c.A(0x00753030, club);
        if (boss !== 0 && c.x(vb(m, c.A(0x00753030, club), 4), 0x140) !== 0) {
          // a person's club: he is asked (00550c90 and its message)
          h('e4f0');
          const news = r.ebp = c.A(PART, null, m.u8(0x00d0d30e)), M = u32(E - 0x50);
          c.A(0x0064cdf0, M);
          m.w8(u32(E - 4), 3);
          if (c.a(0x00550c90, M, m.u32(u32(E + 4)), how, t) !== 0) {
            const who = c.A(0x00722090, vb(m, c.A(0x00753030, club), 4));
            c.A(0x0064f8d0, news, M, who, 0xa, 0);
          }
          m.w8(u32(E - 4), 0);
          c.A(0x0064f240, M);
          continue;
        }
        r.ebp = all;
        c.A(0x007dcbb0, all, club, m.u8(how), m.u8(u32(how + 4)), k(), 0, m.u32(u32(how + 8)));
        c.A(0x007dd6b0, all, club, marks(), k());
      }
      r.ebp = 0;
      r.esi = m.u32(0x00ab51dc);
      m.w32(L, 0x00c27e98);
      const p = m.u32(u32(L + 4));
      if (p !== 0) { c.A(FREE, null, p); m.w32(u32(L + 4), 0); }
      m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0);
      m.w32(L, 0x00c27db4);
    } finally { done(); }
  });
  // 008b27d0 (thiscall on a list of dates): those gone by out of it, but the
  // last
  def(0x008b27d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, list = u32(t + 0x18), n = m.i32(u32(t + 0x20));
    save(R, E, 'ebx', 'edi');
    if (n <= 0) return;
    const r = regs(R, { ebx: u32(t), edi: 0 });
    save(R, u32(E - 8), 'esi');
    r.esi = list;
    const c = caller(R, u32(E - 0xc), r);
    let i = 0;
    for (; i < m.i32(u32(t + 0x20)); r.edi = ++i) {
      const e = c.X(list, 0x24, i), y = m.u16(u32(e + 0xa)), now = m.u16(DATE + 6);
      if (y > now || (y === now && m.i16(u32(e + 8)) > m.i16(DATE + 4))) break;
    }
    if (i > 0) { h('281c'); r.edi = i - 1; c.X(list, 0x14, 0, i - 1, 1); }
  });
  // 007a7830 (thiscall on a list of six-byte rows; a place; ret 4): the row
  def(0x007a7830, 1, 'u32', (R, t, i) => {
    const m = R.m, k = i8(i);
    if (k < 0 || k >= m.i8(u32(t + 8))) no(0x007a784c);
    return u32(m.u32(u32(t + 4)) + 6 * k);
  });
  // (HELP: what game-day-sea.js shares)
  const HELP = { u32, i32, i16, i8, lo, lo16, div, C, V, vb, caller, regs, seh, f64, f32, wf32, w64, save, person, NONE };
  const api = { PORTS: P, SPEC, HELP, HIT };
  if (node) module.exports = api;
  else root.CMGameDayS08 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
