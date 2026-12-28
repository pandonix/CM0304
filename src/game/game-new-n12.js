// W2C-N12: the days of a new game (command 5's loop): a competition's next
// season (the clubs in its first stage, its rules by stage) and the reserve
// leagues made by where the grounds are (00820b80, 008bafe0). Ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 19).
//
// Conventions as in game-new-n10.js: a port is fn(R, ecx, ...stack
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

  // the branches taken (labels; read by src/test/game-new-n12.test.js)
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
      ub: o => m.u8(u32(S + o)), sb: o => m.i8(u32(S + o)), i32: o => m.i32(u32(S + o)), at: o => u32(S + o),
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

  const DB = 0x00d54ec8, FREEP = 0x00ab51dc, REALLOCP = 0x00ab51d8;
  const PLUS = 0x0052ffe0, CLUB = 0x0074d2f0, OF = 0x0074d2e0, ADD = 0x007b5cb0;
  // a dword of the code or .rdata as a float; a float stored
  function putf(m, a, x) { dv.setFloat32(0, x, true); m.w32(u32(a), dv.getUint32(0, true)); }
  function putd(m, a, x) { dv.setFloat64(0, x, true); m.w32(u32(a), dv.getUint32(0, true)); m.w32(u32(a + 4), dv.getUint32(4, true)); }
  // realloc called through its import; the original asks again while it fails
  function again(c, R, buf, size, stop) {
    const p = c.under([buf, size], () => u32(R.realloc(buf, size)));
    if (p === 0 && size !== 0) no(stop);
    return p;
  }

  // ---- lists ------------------------------------------------------------------------------------------

  // 0042a4a0 (thiscall on a list of bytes: +4 the block, +8 how many; a
  // value, a place, one nobody reads; ret 0xc): put there, the list made
  // longer with zeros when it ends before
  def(0x0042a4a0, 3, 'u32', (R, t, v, place) => {
    const m = R.m, E = R.sp, k = i8(place), n = m.i8(u32(t + 8));
    t = u32(t);
    save(R, E, 'ebx', 'ebp');
    if (k >= n) {
      h('a4bf');                                                              // untested
      const c = caller(R, u32(E - 0x10), regs(R, { ebp: t }));
      const size = i8(k + 1);
      c.r.ebx = lo(c.r.ebx, k + 1);
      save(R, u32(E - 8), 'esi', 'edi');
      c.r.esi = u32(size);
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(size)));
      for (let i = n; i < size; i++) m.w8(u32(m.u32(u32(t + 4)) + i), 0);
      m.w8(u32(t + 8), k + 1);
    }
    m.w8(u32(m.u32(u32(t + 4)) + k), v);
    return u32(k);
  });
  // 0075d8a0 (the same of a list of dwords, made longer by 007a78a0; Ghidra
  // lists it nowhere)
  def(0x0075d8a0, 3, 'none', (R, t, v, place) => {
    const m = R.m, E = R.sp, k = i8(place);
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const more = k >= m.i8(u32(t + 8));
    if (more) {
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
      r.ebx = lo(r.ebx, k + 1);
      c.A(0x007a78a0, t, r.ebx, 1);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), v);
    if (more) m.w8(u32(t + 8), k + 1);
  });
  // 0042b150 (thiscall on the same; a flag; ret 4): let go, and with the flag
  // its own memory too
  def(0x0042b150, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    m.w32(t, 0x00adb898);
    if (m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w8(u32(t + 8), 0);
    if ((flag & 1) !== 0) c.A(DELETE, null, t);
    return t;
  });
  // 0075da50 (thiscall on a list: +4 the block of dwords, +8 how many, a byte;
  // a place, one nobody reads, whether the order is kept; ret 0xc): taken out
  def(0x0075da50, 3, 'none', (R, t, place, _, keep) => {
    const m = R.m, E = R.sp, n = m.u8(u32(t + 8)), k = u8(place);
    t = u32(t);
    save(R, E, 'esi');
    if (u8(keep) === 0) {
      h('da5f');                                                              // untested
      save(R, u32(E - 4), 'edi');
      if (k !== n - 1) {
        const c = caller(R, u32(E - 4), regs(R, { esi: t }));
        c.A(0x0075dac0, t, place, u8(n - 1));
        c.X(t, 0x10, u8(m.u8(u32(t + 8)) - 1), 1, 1);
        return;
      }
    }
    const buf = m.u32(u32(t + 4));
    for (let i = k; i < n - 1; i++) m.w32(u32(buf + 4 * i), m.u32(u32(buf + 4 * i + 4)));
    m.w8(u32(t + 8), n - 1);
  });
  // 007ffce0 (thiscall on a list of clubs; one; ret 4): put behind the last,
  // with room for 61 more when it is full; its place
  def(0x007ffce0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const cap = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === cap) {
      const n = u16(cap + 0x3d);
      m.w16(u32(t + 0xc), n);
      const c = caller(R, u32(E - 4), regs(R, { eax: i16(n) * 4, esi: t }));
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), u32(i16(n) * 4)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), v);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });
  // 0080d210 (thiscall on a list of pointers): let go
  def(0x0080d210, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: m.u32(FREEP), esi: t, edi: 0 }));
    m.w32(t, 0x00c28968);
    if (m.u32(u32(t + 4)) !== 0) { h('d22a'); c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }   // untested
    m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
    m.w32(t, 0x00ab5f4c);
    return 0;
  });

  // ---- small ones -------------------------------------------------------------------------------------

  // 00611990 (thiscall): an object of two tables made on 0074b770
  def(0x00611990, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bf3c7c); m.w32(u32(t + 4), 0x00bf3c70);
    return t;
  });
  // 007a1ab0, 007a1a90 (thiscall on a transfer's news; the second: a flag; ret
  // 4): its dates and table put back, and its memory given back
  def(0x007a1ab0, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(u32(t + 0x20), NODATE); m.w32(u32(t + 0x18), NODATE); m.w32(u32(t), 0x00ab53dc);
    return NODATE;
  });
  def(0x007a1a90, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x007a1ab0, t);
    if ((flag & 1) !== 0) {
      c.ra(0x007a1aa7, 2);                  // (a message's byte +0x1d, never set, takes its low byte along)
      c.A(0x0071d2d0, null, t, 0x34);
    }
    return t;
  });
  // 007b4ab0 (thiscall on a competition; a day, a month, how many years on;
  // ret 0xc): its day +0xe4
  def(0x007b4ab0, 3, 'none', (R, t, day, month, on) => {
    const m = R.m, year = lo16(eaxIn(R), i8(on) + m.u16(YEAR));
    return caller(R, R.sp, regs(R, { eax: year })).A(0x009773e0, u32(t + 0xe4), day, month, year, 0);
  });
  // 0080c690 (thiscall on the calendar of the draws; a competition, a day;
  // ret 8): an entry of it 0xe days before the day, put in its sorted list
  // (+0x14, order 0080bb00)
  def(0x0080c690, 2, 'none', (R, t, comp, day) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0xc), 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r);
    const p = c.A(NEW, null, 0xc);
    if (p === 0) no(0x0080c6ba);
    m.w16(u32(p + 8), 0); m.w32(u32(p + 4), 0x00ab53bc); m.w16(u32(p + 0xa), 0x76c);
    r.esi = p;
    m.w32(p, u32(comp));
    const d = c.A(0x00995b80, u32(day), u32(E - 0xc), 0xe);
    m.w16(u32(p + 0xa), m.u16(u32(d + 6)));
    m.w16(u32(p + 8), m.u16(u32(d + 4)));
    const list = r.edi = u32(t + 0x14);
    c.X(list, 8, p, c.A(0x007db300, list, p, 0x0080bb00));
  });
  // 007b6a10 (thiscall on a competition): each of its parts (vf 0x100) that
  // waits for it (+0xb0, +0x78) and is not over (vf 0xe4) is marked (+0x88)
  def(0x007b6a10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, I, 'ebp', 'edi');
    const r = regs(R, { eax: m.u32(t), ebp: t }), c = caller(R, u32(E - 0xc), r);
    const parts = r.edi = c.X(t, 0x100), n = () => m.i8(u32(parts + 8));
    if (parts === 0) return;                                                  // untested
    save(R, u32(E - 0xc), 'ebx');
    m.w8(I, 0);
    r.ebx = lo(r.ebx, 0);
    if (n() <= 0) return;                                                     // untested
    save(R, u32(E - 0x10), 'esi');
    c.esp = u32(E - 0x14);
    for (let i = 0; i < n(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
      const p = r.esi = c.X(parts, 0x24, m.u32(I));
      if (p === 0 || m.u32(u32(p + 0xb0)) !== t || m.u8(u32(p + 0x78)) === 0) continue;
      if (c.x(p, 0xe4, 1, 0, NONE, 1) === 0) { h('6a6a'); m.w8(u32(p + 0x88), 1); }
    }
  });
  // 007ce220 (six arguments; ret 0x18): nothing
  def(0x007ce220, 6, 'none', () => undefined);
  // 007ffe80, 0088b020 (thiscall on a competition; a record, a byte; ret 8):
  // the club (00547fb0 by its number) that goes into the record's +8; the
  // second in 2003 only
  def(0x007ffe80, 2, 'u32', (R, _, out) => {
    const v = caller(R, R.sp, regs(R)).A(0x00547fb0, R.m.u32(0x00d54f20), 0x39e);
    R.m.w32(u32(out + 8), v);
    return lo(v, 1);
  });
  def(0x0088b020, 2, 'u32', (R, t, out, no_) => {
    const m = R.m;
    if (m.u16(u32(t + 0x7c)) !== 0x7d3) { h('b044'); m.w8(u32(no_), 1); return lo(eaxIn(R), 0); }   // untested
    const v = caller(R, R.sp, regs(R)).A(0x00547fb0, m.u32(0x00d54f20), 0x54a);
    m.w32(u32(out + 8), v);
    return lo(v, 1);
  });
  // 0080f4e0 (thiscall on a rule being made; a date; ret 4): its +8 is as many
  // days (+0x8c) after the date
  def(0x0080f4e0, 1, 'u32', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0xc), 'esi');
    const n = m.u16(u32(t + 0x8c));
    const p = caller(R, u32(E - 0x10), regs(R, { eax: n, esi: t })).A(0x00995c20, date, u32(E - 0xc), n);
    m.w16(u32(t + 0xa), m.u16(u32(p + 6)));
    m.w16(u32(t + 8), m.u16(u32(p + 4)));
    m.w8(u32(t + 0xc), m.u8(u32(p + 8)));
    return p;
  });
  // 008b9a90, 008b9b60 (thiscall on an entry of who goes on; a round's record,
  // a place, then the competition by its number and a byte, or a key of three
  // words; ret 0x10, 0xc); 00815370, 008152d0 (thiscall on a set of stages;
  // the round's name first): one made and put into the list +0x18
  def(0x008b9a90, 4, 'u32', (R, t, round, place, id, on) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w8(u32(t + 8), 0xff);
    const v = caller(R, u32(E - 4), regs(R, { eax: u32(id), esi: t })).A(0x008b5f30, t, id);
    m.w8(u32(t + 0x10), on);
    m.w32(u32(t + 0xc), v);
    m.w8(u32(t + 4), m.u8(u32(round)));
    m.w8(u32(t + 5), place);
    return lo(v, m.u8(u32(round)));
  });
  def(0x008b9b60, 3, 'u32', (R, t, round, place, key) => {
    const m = R.m, v = m.u32(u32(key + 8));
    m.w8(u32(t + 8), 0xff);
    m.w32(u32(t + 0x10), m.u32(u32(key + 4)));
    m.w32(u32(t + 0x14), v);
    m.w8(u32(t + 4), m.u8(u32(round)));
    m.w8(u32(t + 5), place);
    return lo(v, m.u8(u32(round)));
  });
  for (const [a, size, fill, ctor] of [[0x008152d0, 0x18, 0x008b9b60, 0], [0x00815370, 0x14, 0x008b9a90, 0x008115e0]]) {
    def(a, ctor ? 4 : 3, 'none', (R, t, name, ...x) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      save(R, E, 'ebx', 'edi');
      const r = regs(R, { eax: u32(name), edi: t }), c = caller(R, u32(E - 8), r);
      const round = r.ebx = c.A(0x00811950, t, name);
      if (round === 0) return;                                                // untested
      save(R, u32(E - 8), 'esi');
      c.esp = u32(E - 0xc);
      const p = c.A(NEW, null, size);
      if (p === 0) no(a);
      if (ctor) r.esi = c.A(ctor, p);
      else {
        r.esi = p;
        m.w32(p, 0x00c28b20); m.w32(u32(p + 0xc), 0x00c267d8); m.w32(u32(p + 0x10), NONE); m.w32(u32(p + 0x14), NONE);
      }
      c.A(fill, r.esi, round, ...x);
      c.X(u32(t + 0x18), 4, r.esi);
    });
  }
  // 008b9b90 (thiscall on a reserve league): 0 before its first year
  def(0x008b9b90, 0, 'u32', (R, t) => (R.m.u16(u32(t + 0x7c)) < R.m.u16(u32(R.m.u32(u32(t + 0x130)) + 0x26)) ? 0 : 1));
  // 008b7760 (stdcall; a club, a count, a competition, its level in it, a
  // land; ret 0x14): the club put in it when it has no nation of its own
  // (+0x88)
  def(0x008b7760, 5, 'u8', (R, _, club, count, comp, level) => {
    const m = R.m, E = R.sp, x = u32(club);
    save(R, E, 'esi');
    if (m.u32(u32(x + 0x88)) !== 0) { h('776f'); return 0; }                  // untested
    const c = caller(R, u32(E - 4), regs(R, { eax: u32(comp), esi: x }));
    c.A(0x0074ec80, x, comp);
    c.A(0x0074ec90, x, level);
    c.A(0x0074eca0, x, 0, 0);
    m.w16(u32(count), m.u16(u32(count)) + 1);
    return lo(u32(count), 1);
  });

  // ---- people as the days go --------------------------------------------------------------------------

  // 00631860, 00631a20, 00631bf0 (thiscall; one, 0 for none; ret 4): of the
  // news kept in 009824d0's manager +0x10, those about him: none here
  const news = (addr, size, both, after) => def(addr, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - size);
    if (addr === 0x00631860) m.w32(u32(E - 8), t);
    if (u32(x) === 0) { h('no one'); return; }                       // untested
    if (addr === 0x00631a20) save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
    else save(R, u32(E - 0x10), 'esi', 'edi');
    const r = regs(R, { esi: 0 }), c = caller(R, S, r), who = m.u8(0x00d0d30d);
    r.eax = who;
    const all = r.edi = c.A(PART, null, who);
    m.w32(u32(E - 4), all);
    if (both) {
      c.esp = u32(S - 4);
      const v = c.A(PART, null, m.u8(0x00d0d315));
      if (addr === 0x00631a20) r.ebx = v; else m.w32(u32(E - 8), v);
    }
    if (m.i16(u32(all + 0x10)) > 0) no(after);
  });
  news(0x00631860, 0x18, false, 0x00631897);
  news(0x00631a20, 0x18, true, 0x00631a64);
  news(0x00631bf0, 0x18, true, 0x00631c35);
  // 005ee0a0 (thiscall; a person, a sum; ret 8): a manager's word on him when
  // his club lets it (vf 0x140); 0 here
  def(0x005ee0a0, 2, 'u8', (R, t, who) => {
    const m = R.m, E = R.sp, p = u32(who), done = seh(R, E, 0x00a63050);
    try {
      save(R, u32(E - 0x24), 'ebx', 'edi');
      if (p === 0) no(0x005ee0c4);
      save(R, u32(E - 0x2c), 'esi');
      const r = regs(R, { ebx: u32(t), edi: p }), c = caller(R, u32(E - 0x30), r);
      const x = r.esi = c.A(0x00722010, p);
      if (x !== 0 && c.x(vb(m, x, 4), 0x140) !== 0) no(0x005ee107);
      return lo(r.eax, 0);
    } finally { done(); }
  });
  // 005dad00 (thiscall; a competition, 0 for none; ret 4): the men on loan in
  // its nations' clubs told of it (nobody is, here)
  def(0x005dad00, 1, 'none', (R, _, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x60), F = frame(m, S), done = seh(R, E, 0x00a62258);
    comp = u32(comp);
    try {
      if (comp === 0) { h('db02d'); return; }                                 // untested
      save(R, u32(E - 0x50), 'edi');
      const all = m.u32(0x00d54edc);
      F.w(0x24, all);
      if (all === 0) no(0x005dad33);
      save(R, u32(E - 0x54), 'esi');
      F.w(0x1c, 0);
      const n = () => m.i32(u32(m.u32(all) + 8));
      if (n() <= 0) return;                                                   // untested
      save(R, u32(E - 0x58), 'ebx', 'ebp');
      const r = regs(R, { esi: 0, edi: all }), c = caller(R, S, r);
      for (let i = 0; i < n(); r.edi = all, r.esi = ++i, F.w(0x1c, i)) {
        const x = r.ebp = c.X(m.u32(all), 0x24, i);
        F.w(0x14, x);
        if (x === 0 || m.u32(u32(x + 0x9c)) !== comp) continue;
        if (c.a(0x00754430, x) !== 0 || c.x(x, 0x1c) !== 0) continue;
        F.b(0x10, 0);
        for (let k = 0; k < m.i8(u32(x + 0x60)); F.b(0x10, ++k)) {
          const team = r.edi = c.X(u32(x + 0x58), 0x24, F.d(0x10));
          F.w(0x20, team);
          if (team === 0) continue;
          r.ebx = 0;
          F.w(0x18, 0);
          for (let j = 0; j < m.i16(u32(team + 0x64)); r.ebx = ++j, F.w(0x18, j)) {
            const p = r.esi = c.X(u32(team + 0x5c), 0x24, j);
            if (p === 0) continue;
            const man = () => vb(m, p, 4);
            if (c.x(man(), 0x144) !== 0 || c.A(0x00722050, man()) === 0 || c.A(0x00722030, man()) === 0) continue;
            if (c.A(0x00723c90, man()) !== 0 && m.u32(u32(c.A(0x00723c90, man()) + 0x1c)) !== m.u32(u32(team + 0x1c))) continue;
            const deal = r.ebp = c.X(man(), 0xe4, team);
            if (deal !== 0 && (m.u8(u32(deal + 0x26)) >> 5 & 1) !== 0) {
              h('aebb');
              const part = id => c.A(PART, null, m.u8(id)), M = F.at(0x28), squad = part(0x00d0d312);
              c.A(0x005d8540, M);
              F.w(0x5c, 0);
              c.under([deal, 1, 1], () => c.A(0x00555f70, M, c.A(0x00722030, man()), deal, 1, 1));
              const news = r.edi = part(0x00d0d30e), from = r.ebp = m.u32(u32(deal + 8));
              c.A(0x0064fd50, news, M, c.under([0], () => c.A(0x004027d0, from, 0)), 0);
              F.b(0x46, F.ub(0x46) | 8); F.b(0x44, 0xff); F.b(0x45, 2);
              c.A(0x0064fed0, news, M, c.A(0x007ce5c0, man()), 3);
              c.A(0x006d6e40, squad, c.A(0x007ce5c0, man()), 1);
              if (i16(c.X(p, 8)) > 0x82 && c.A(0x00982790, 0x00eee510, 5) !== 0) {
                h('af8e');
                const buy = part(0x00d0d310);
                c.A(0x00691f00, buy, c.A(0x00722050, man()), 0, NONE, NONE, 0);
              }
              F.w(0x5c, NONE);
              r.edi = team; r.ebx = j;
            }
            r.ebp = x;
          }
          r.esi = i;
        }
      }
    } finally { done(); }
  });
  // 0065c0d0 (thiscall; a club, a word; ret 8): a piece of news made (00657b40)
  // with the club's marks (vf 0x28, 0x84); for a big one with a manager more
  def(0x0065c0d0, 2, 'none', (R, t, club, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x90), F = frame(m, S), done = seh(R, E, 0x00a69f40);
    club = u32(club);
    try {
      save(R, u32(E - 0x80), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: u32(t) }), c = caller(R, S, r);
      c.A(0x0074b770, F.at(0x44));
      r.ebp = 0;
      F.w(0x44, 0x00bfa7e4); F.w(0x48, 0x00bfa7d8);
      for (const o of [0x64, 0x68, 0x6c, 0x70, 0x74, 0x8c]) F.w(o, 0);
      c.A(0x00654280, F.at(0x10));
      r.esi = club;
      F.b(0x8c, 1);
      const mark = c.X(club, 0x28, 0);
      r.ebx = lo(r.ebx, mark);
      const v = c.X(club, 0x84);
      F.s(0x1a, m.u16(YEAR)); F.b(0x1c, m.u8(0x00d54fa0)); F.w(0x24, v);
      F.s(0x18, m.u16(DAY)); F.b(0x20, 6); F.w(0x28, x); F.w(0x38, i8(mark));
      c.A(0x00657b40, u32(t), club, F.at(0x10));
      if (i8(c.X(club, 0x174)) <= 0xa) return;
      if (i8(c.X(club, 0x164)) <= 0xe) return;
      if (c.X(club, 0xe0) !== 0) return;
      if (c.X(club, 0x60) === 0) return;
      const at0 = c.X(club, 0x60);
      r.edi = 0x109a;
      if (m.i16(u32(at0 + 0xbc)) <= 0x109a) return;
      if (c.X(club, 0x90) === 0) return;
      const boss = () => c.A(0x0074f5b0, c.under([1], () => c.X(club, 0x90)), 1);
      if (boss() === 0) return;
      // a man too good for his club, of whom another club is said to be after
      const he = () => { const b = boss(); return b === 0 ? 0 : vb(m, b, 4); };
      if ((c.X(club, 0x1a4, he()) & 0xff) !== 0) return;
      if (i32(c.X(club, 0x1cc, 0)) <= 0x96) return;
      if (i32(c.A(0x00982790, 0x00eee510, i8(c.X(club, 0x164)))) <= 5) return;
      x = r.ebx = u32(x);
      if (x === 0 || c.A(0x0074d2f0, x) === 0) return;
      h('65c2b2');                                                          // untested from here
      const his = o => i8(c.X(club, o));
      if (m.i16(u32(c.X(club, 0x60) + 0xbc)) > 0x109a && his(0x16c) > 0xe) {
        h('65c2d0');
        r.edi = m.u32(club);
        c.X(club, 0x1b4, c.under([0x32, 0], () => c.X(club, 0x98)), 0x32, 0);
      }
      if (his(0x16c) > 0xa) {
        h('65c2f8');
        if ((c.X(club, 0x1a4, he()) & 0xff) !== 0) c.X(club, 0x1c4, he());
        c.X(club, 0x1bc, he(), 0x32, 0);
      }
      const news = c.A(0x009824d0, null, m.u8(0x00d0d30e));
      r.edi = news;
      const land = c.A(0x0074d2f0, x);
      const now = c.under([land], () => c.X(club, 0x60));
      const from = c.under([now, land], () => c.X(club, 0x90));
      c.A(0x00576c30, F.at(0x44), club, from, now, land);
      c.A(0x0064fd50, news, F.at(0x44), c.under([0], () => c.X(club, 0x90)), 0);
      if (m.i16(u32(c.X(club, 0x90) + 0x48)) >= 0x1d4c || his(0x16c) >= 6 || his(0x164) <= 0xa) return;
      const mark2 = m.i16(u32(c.X(club, 0x90) + 0x48));
      r.edi = lo16(r.edi, mark2);
      if (mark2 >= m.i16(u32(c.X(club, 0x60) + 0xbc)) + 0x2ee) return;
      h('65c434');
      r.edi = m.u32(club);
      const j = c.X(club, 0xe4, c.X(club, 0x90));
      if (j !== 0 && (m.u32(u32(j + 0x28)) & 1) === 0) c.A(0x00764ef0, j, 1, 0);
    } finally { done(); }
  });
  // 006aa0e0 (stdcall; a club; ret 4): who should take the armband of a club
  // without a manager's word (+0x54: +0x10), looked for four times, each time
  // with a lower bar (0.6 down to 0.2): nobody here
  def(0x006aa0e0, 1, 'u32', (R, _, club) => {
    const m = R.m, E = R.sp, S = u32(((E - 4) & ~7) - 0x48), F = frame(m, S);
    club = u32(club);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, u32(S + 0xc), 'ebx', 'esi');
    putd(m, F.at(0x30), f64(m, 0x00af0f60));
    save(R, u32(S + 4), 'edi');
    putd(m, F.at(0x38), f64(m, 0x00ab5ee8));
    const r = regs(R, { ebp: u32(E - 4), esi: 0, edi: club }), c = caller(R, S, r);
    F.w(0x18, 0);
    if (m.i8(u32(club + 0x60)) <= 0) no(0x006aa11e);
    const team = r.ebx = c.X(u32(club + 0x58), 0x24, 0);
    const cap = m.i8(u32(m.u32(u32(club + 0x54)) + 0x10));
    if (cap === 0 && m.i16(u32(team + 0x48)) < 0xbb8) { h('a135'); return 0; }
    if (cap !== 0) h('a140');
    F.w(0x10, cap > 0x1a ? lo16(team, cap) : 0x1a);
    for (;;) {
      F.w(0x14, F.sw(0x10));
      F.w(0x1c, c.ftol(0x006aa170, F.sw(0x10) * f64(m, F.at(0x30))));
      F.w(0x14, 0);
      for (let i = 0; i < m.i16(u32(team + 0x64)); F.w(0x14, ++i)) {
        const p = r.esi = c.X(u32(team + 0x5c), 0x24, i);
        if (p === 0 || c.x(vb(m, p, 4), 0x144) !== 0 || c.x(p, 0x68) !== 0) continue;
        const o = r.edi = c.A(0x007cb1f0, c.A(0x00722050, vb(m, p, 4)));
        if (o === 0 || c.A(0x007c8870, o, 5) === 0) continue;
        // his season: matches enough, and the best of the figures
        const fig = k => C(R, u32(c.esp - 0x14), r, 0x007c97a0, o, k, 5, m.u32(0x00ab6e90), m.u32(0x00ab6e94));
        const n = fig(0x1d), man = () => vb(m, p, 4), at0 = c.A;
        if (!(n >= F.sw(0x1c)) || n === 0) continue;
        h('a24f');
        const goals = fig(2), made = fig(6);
        let x = fig(0x1a) / n + goals * f64(m, 0x00b054f0) + made * f64(m, 0x00bfdce8);
        x = i8(at0(0x00752d70, club, at0(0x007ce5c0, man()))) * f64(m, 0x00beeb90) + x;
        x = x - i8(at0(0x00752dd0, club, at0(0x007ce5c0, man()))) * f64(m, 0x00beda40);
        x = i8(c.X(man(), 0x1b0, at0(0x0074d2e0, team))) * f64(m, 0x00beeb90) + x;
        x = x - i8(c.X(man(), 0x1ac, at0(0x0074d2e0, team))) * f64(m, 0x00bff028);
        r.edi = club;
        if (x > f64(m, F.at(0x38))) { h('a3b7'); putd(m, F.at(0x38), x); F.w(0x18, p); }
      }
      const best = r.esi = F.d(0x18);
      r.edi = club;
      const bar = f64(m, F.at(0x30)) - f64(m, 0x00adb5f0);
      putd(m, F.at(0x30), bar);
      if (best !== 0) {
        h('a404');
        const id = m.u32(u32(vb(m, best, 4) + 8));
        for (const o of [0x50, 0x4c]) m.w32(u32(m.u32(u32(club + o)) + 0x3d0), id);
        return best;
      }
      if (!(bar > f64(m, 0x00ab6eb0))) return 0;
    }
  });
  // 006aaf10 (thiscall; a club; ret 4): whether another takes the penalties
  // (006aae80), for a club whose manager leaves it (+0x54: +0x10); 0 here
  def(0x006aaf10, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, S = u32(((E - 4) & ~7) - 0x20), F = frame(m, S);
    club = u32(club);
    saveReg(R, u32(E - 4), 'ebp');
    save(R, u32(S + 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: u32(E - 4), esi: club, edi: u32(t) }), c = caller(R, S, r);
    if (m.i8(u32(club + 0x60)) <= 0) return 0;                                // untested
    const team = r.ebx = c.X(u32(club + 0x58), 0x24, 0);
    F.w(0x10, team);
    if (team === 0) return 0;                                                 // untested
    const v = m.u32(u32(club + 0x54));
    F.w(0x18, v);
    if (m.u8(u32(v + 0x10)) === 0) return lo(v, 0);
    h('af4b');                                                                // untested
    const rec = r.edi = c.A(0x006aae80, u32(t), club, 0);
    if (rec === 0) return 0;
    // the best average of the season of those who played enough of it
    m.w32(u32(rec + 0x2c4), 0xbf800000);
    F.b(0xf, 0);
    const one = f => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, f); return d.getUint32(0); };
    const real = u => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, u); return d.getFloat32(0); };
    for (let i = 0; i < Math.min(m.i16(u32(team + 0x64)), 0x32); i++) {
      F.w(0x14, i);
      const p = c.X(u32(team + 0x5c), 0x24, i);
      if (p === 0) continue;
      const man = r.esi = vb(m, p, 4), pl = c.A(0x007220f0, man);
      F.w(0x1c, man);
      if (pl === 0 || c.x(man, 0x144) !== 0 || c.X(man, 0x90) !== team) continue;
      const o = r.esi = c.A(0x007cb1f0, c.A(0x00722050, man));
      if (o === 0 || c.A(0x007c8870, o, 5) === 0) continue;
      const fig = k => C(R, u32(c.esp - 0x14), r, 0x007c97a0, o, k, m.u8(u32(team + 0x24)) !== 1 ? 5 : 4, m.u32(0x00ab6e90), m.u32(0x00ab6e94));
      const n = i8(c.ftol(0x006ab053, fig(0)));
      if (n < div(m.i8(u32(v + 0x10)), 2)) continue;
      const x = fig(0x1f), was = real(m.u32(u32(rec + 0x2c4)));
      if (was !== -1 && !(x > was)) continue;
      h('b0b1');
      m.w32(u32(rec + 0x2c4), one(x)); m.w8(u32(rec + 0x2cc), n); m.w32(u32(rec + 0x2c8), m.u32(u32(man + 8))); m.w16(u32(rec + 0x2ce), 0);
      F.b(0xf, 1);
    }
    return F.ub(0xf);
  });
  // 006ab580 (thiscall; a club, a flag; ret 8): its record of what it has won
  // and lost (006aae80) emptied: -1 in each of its marks
  const EMPTY = [[4, [0x4, 0x10, 0x18, 0x58, 0x98, 0xd8, 0xec, 0x128, 0x164, 0x1a0, 0x1dc, 0x20c, 0x220, 0x234, 0x248,
    0x260, 0x26c, 0x278, 0x2bc, 0x2c8, 0x2d4, 0x2e0, 0x2ec, 0x2f4, 0x310, 0x300, 0x358, 0x348, 0x38c, 0x390, 0x394, 0x398,
    0x3a8, 0x3ac, 0x3b0, 0x3c0, 0x3c8, 0x3d0]], [2, [0x2e8, 0x2f0, 0x388]], [1, [0x25c, 0x268, 0x274, 0x2b8, 0x2d0, 0x2dc]]];
  def(0x006ab580, 2, 'u32', (R, t, club, flag) => {
    const m = R.m;
    if (u8(flag) !== 0) no(0x006ab596);
    const p = caller(R, R.sp, regs(R, { eax: u32(club) })).A(0x006aae80, u32(t), club, 0);
    if (p === 0) no(0x006ab5a4);
    for (const o of EMPTY[0][1]) m.w32(u32(p + o), NONE);
    for (const o of EMPTY[1][1]) m.w16(u32(p + o), 0xffff);
    for (const o of EMPTY[2][1]) m.w8(u32(p + o), 0xff);
    m.w32(u32(p + 0x2c4), 0xbf800000);
    return lo(p, 1);
  });
  // 008b2b10 (thiscall; a player, two clubs; ret 0xc): the news of a loan's
  // end; without a player only the manager of it is fetched, once (00d558c8)
  def(0x008b2b10, 3, 'none', (R, t, who, from_, man) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), F = frame(m, S), done = seh(R, E, 0x00a85fa6);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'esi', 'edi');
      const r = regs(R), c = caller(R, S, r);
      c.A(0x0074b770, F.at(0xc));
      F.w(0xc, 0x00bee58c); F.w(0x10, 0x00bee580);
      r.ebx = 1;
      F.w(0x44, 0);
      if ((m.u8(0x00d558cc) & 1) === 0) {
        h('2b5a');
        m.w32(0x00d558cc, m.u32(0x00d558cc) | 1);
        F.b(0x44, 1);
        m.w32(0x00d558c8, c.A(PART, null, m.u8(0x00d0d30e)));
        F.b(0x44, 0);
      }
      // with the three given: a man of no great standing goes to the squad he
      // came from; the club's own figures (+0xa8, +0xb0) and its standing
      // rise for it, and it is told
      who = u32(who); man = u32(man);
      r.edi = who;
      if (who === 0 || u32(from_) === 0) return;
      h('2b96');                                                            // untested, to the end
      save(R, u32(E - 0x48), 'ebp');
      c.esp = u32(E - 0x4c);
      r.ebp = man;
      if (man === 0 || m.i32(u32(man + 0x28)) > 0x186a0) return;
      if (m.u32(u32(who + 0x20)) === 0 && m.u8(u32(who + 0x24)) === 1) m.w32(u32(c.A(0x0074d2f0, who) + 0xc0), man);
      const K = u32(E + 0xc);
      r.ebx = lo(1, 0);
      m.w8(K, 0);
      for (let k = 0; ; ) {
        const club = m.u32(u32(who + 0x1c));
        if (k >= m.i8(u32(club + 0x60))) break;
        const sq = r.esi = c.X(u32(club + 0x58), 0x24, m.u32(K));
        if (c.A(0x0074f9c0, sq) === u32(from_)) {
          c.A(0x0074f1a0, sq, man);
          const team = r.esi = c.A(0x0074d2e0, sq);
          if (team !== 0) {
            const at = o => u32(team + o), k8 = f64(m, 0x00adb5c8), st = () => i16(c.A(0x00754570, team));
            m.w32(u32(man + 0x3c), team);
            c.A(0x007545a0, team, Math.min(st() + 0x2ee, 0x2710));
            let v = r.edi = i32(c.ftol(0x008b2c56, m.i32(at(0xa8)) * k8));
            if (v < st() + 0x30d4) v = r.edi = st() + 0x30d4;
            if (v > 0x186a0) v = r.edi = 0x186a0;
            const was = m.i32(at(0xb0));
            m.w32(at(0xa8), v);
            m.w32(at(0xb0), Math.min(Math.max(i32(c.ftol(0x008b2ca0, was * k8)), 0x61a8, m.i32(at(0xa8))), m.i32(u32(man + 0x28))));
            c.A(0x0054c670, F.at(0xc), team, 0xa, 0);
            c.A(0x0064fe90, m.u32(0x00d558c8), F.at(0xc), team, 0);
            r.edi = who;
          }
        }
        r.ebx = lo(r.ebx, ++k);
        m.w8(K, k);
      }
    } finally { done(); }
  });
  // 008b2f20 (thiscall; a deal to come; ret 4): done on its day: 1 when it can
  // be let go; 008b3460 (thiscall): every deal whose first (+0x1c) or last
  // (+0x24) day is today
  def(0x008b2f20, 1, 'u8', (R, t, deal) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(deal + o)), w = o => m.u16(u32(deal + o));
    t = u32(t); deal = u32(deal);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: deal, edi: t }), c = caller(R, u32(E - 8), r);
    const kind = m.u8(u32(deal + 0x2c)), today = () => w(0x1e) === m.u16(YEAR) && w(0x1c) === m.u16(DAY);
    if (kind !== 1) {
      if (kind !== 2) return 1;
      h('301b');                                                            // untested, to the end
      const on = o => m.w32(u32(d(0x10) + o), d(0x28));
      const loose = o => { const x = u32(d(o) + 0x38); m.w8(x, m.u8(x) & 0xf7); m.w8(x, m.u8(x) & 0xfb); };
      if (today()) {
        if (w(0x26) !== w(0x1e) || w(0x24) !== w(0x1c)) return 0;
        on(0x28); on(0x2c); loose(0x14);
        return 1;
      }
      if (i32(d(0x28)) > -1) { on(0x28); on(0x2c); }
      if (d(0xc) !== 0) c.A(0x008b2b10, t, d(0xc), d(0x30), d(0x10));
      loose(0x10);
      return 1;
    }
    if (d(0xc) !== 0 && c.A(0x0074d2e0, d(0xc)) !== 0 && c.X(c.A(0x0074d2e0, d(0xc)), 8) === 0x61b) {
      // one nation's: a figure of one record put down, once
      h('2f59');                                                            // untested
      const x = c.A(0x00547fb0, m.u32(0x00d54f20), 0x190f6);
      if (x !== 0 && m.i32(u32(x + 0x2c)) > 0x7d0) m.w32(u32(x + 0x2c), m.u32(u32(x + 0x2c)) - 0x5b9);
    }
    if (w(0x1e) === m.u16(YEAR) && w(0x1c) === m.u16(DAY)) {
      if (w(0x26) !== w(0x1e) || w(0x24) !== w(0x1c)) { h('2fc7'); return 0; }   // untested
      c.A(0x008b2b10, t, d(0xc), d(0x10), d(0x14));
      return 1;
    }
    const free = o => {
      const x = u32(d(o) + 0x38), y = u32(d(o) + 0x38);
      m.w8(x, m.u8(x) & 0xf7);
      m.w8(y, m.u8(y) & 0xfb);
    };
    if (d(0x14) !== 0) { h('2fd5'); c.A(0x008b2b10, t, d(0xc), d(0x30), d(0x14)); free(0x14); return 1; }   // untested
    if (d(0x10) === 0) return 1;                                              // untested
    h('3005');
    c.A(0x008b2b10, t, d(0xc), d(0x30), d(0x10));
    free(0x10);
    return 1;
  });
  def(0x008b3460, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(0x00d54f24);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), edi: all }), c = caller(R, u32(E - 0xc), r);
    for (let i = r.esi = u32(m.u32(u32(m.u32(all) + 8)) - 1); (i | 0) >= 0; r.esi = i = u32(i - 1)) {
      if ((i | 0) >= m.i32(u32(m.u32(all) + 8))) no(0x008b3482);
      const x = c.X(m.u32(all), 0x24, i), today = o => m.u16(u32(x + o + 2)) === m.u16(YEAR) && m.u16(u32(x + o)) === m.u16(DAY);
      if (!today(0x1c) && !today(0x24)) continue;
      if (c.a(0x008b2f20, u32(t), x) !== 0) c.X(m.u32(all), 0x10, i, 1, 1);
    }
  });

  // ---- a league rule from another's ---------------------------------------------------------------------

  // 007e4940 (thiscall on a day's record, 0x14 bytes; another; ret 4): made as
  // a copy
  def(0x007e4940, 1, 'u32', (R, t, from_) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7beb8), b = o => m.w8(u32(t + o), m.u8(u32(from_ + o)));
    t = u32(t); from_ = u32(from_);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi');
      m.w32(t, NOTIME);
      m.w16(u32(t + 6), m.u16(u32(from_ + 6)));
      m.w16(u32(t + 4), m.u16(u32(from_ + 4)));
      for (const o of [8, 0x10, 0x11, 0x12, 0x13]) b(o);
      m.w32(u32(E - 4), 0);
      const src = m.u32(u32(from_ + 0xc));
      if (src === 0) { m.w32(u32(t + 0xc), 0); return t; }
      h('49ae');                                                              // untested
      save(R, u32(E - 0x18), 'edi');
      const size = u32(4 * m.i8(u32(t + 0x10)));
      const p = caller(R, u32(E - 0x1c), regs(R, { ebx: t, esi: from_ })).A(NEW, null, size);
      m.w32(u32(t + 0xc), p);
      for (let i = 0; i < size; i++) m.w8(u32(p + i), m.u8(u32(src + i)));
      return t;
    } finally { done(); }
  });
  // 0081f450 (cdecl; a day's record, a reserve league's description): moved to
  // the weekday it wants (+0x14); with none, a day on but for two days of the
  // week, which get the evening's hour
  def(0x0081f450, 2, 'none', (R, _, day, how) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    day = u32(day); how = u32(how);
    save(R, u32(E - 0xc), 'esi', 'edi');
    const k = m.u8(u32(how + 0x14));
    if (k === 0) no(0x0081f464);
    if (k === 1) no(0x0081f535);
    if (k !== 0xff) no(0x0081f50b);
    const c = caller(R, S, regs(R, { esi: day, edi: how }));
    const w = u16(c.A(0x00976090, day));
    if (w === 7 || w === 1) {
      h('f59d');
      c.A(0x00977360, day, 6);
      m.w8(u32(day + 8), 0x39);
      return;
    }
    h('f575');
    c.A(0x00435240, day, c.A(0x00995b80, day, u32(S + 8), 1));
    c.A(0x00616590, day, 0x7d0);
  });
  // 007e6e20 (thiscall on a league rule; another one, a reserve league's
  // description; ret 8): the other's days (+0x48) copied and moved
  def(0x007e6e20, 2, 'none', (R, t, from_, how) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), F = frame(m, S), done = seh(R, E, 0x00a7c53b);
    t = u32(t); from_ = u32(from_);
    try {
      save(R, u32(E - 0x14), 'ebx', 'ebp');
      F.b(0x10, 0);
      if (m.i8(u32(from_ + 0x50)) <= 0) return;                               // untested
      save(R, u32(E - 0x1c), 'esi', 'edi');
      const r = regs(R, { ebp: u32(from_ + 0x48), edi: u32(t + 0x48) }), c = caller(R, S, r);
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i < m.i8(u32(from_ + 0x50)); r.ebx = lo(r.ebx, ++i), F.b(0x10, i)) {
        const x = r.esi = c.X(u32(from_ + 0x48), 0x24, F.d(0x10)), p = c.A(NEW, null, 0x14);
        F.w(0x14, p);
        F.w(0x20, 0);
        if (p === 0) no(0x007e6e88);
        r.esi = c.A(0x007e4940, p, x);
        F.w(0x20, NONE);
        c.A(0x0081f450, null, r.esi, how);
        c.X(u32(t + 0x48), 4, r.esi);
      }
    } finally { done(); }
  });
  // 008b9ea0 (thiscall on a reserve league; which part of it, a word; ret 8):
  // the rule of its one league, with the days of the competition it goes with
  def(0x008b9ea0, 2, 'u32', (R, t, part, ref) => {
    const m = R.m, E = R.sp, S = u32(E - 0x84), F = frame(m, S), T = u32(E - 0x7c), G = frame(m, T), done = seh(R, E, 0x00a864bb);
    t = u32(t); ref = u32(ref);
    try {
      save(R, u32(E - 0x74), 'ebx', 'edi');
      for (const o of [0x38, 0x44]) { G.s(o + 6, 0x76c); G.s(o + 4, 0); G.w(o, NOTIME); G.b(o + 8, 0); }
      for (const [o, vt] of [[0x54, 0x00c29834], [0x60, 0x00c29864]]) { G.w(o + 4, 0); G.b(o + 8, 0); G.w(o, vt); }
      G.b(0x6c, 1);
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, u32(E - 0x80), r);
      m.w32(u32(E - 4), 0);
      if (u8(part) !== 0) no(0x008ba231);
      save(R, u32(E - 0x7c), 'esi');
      const p = c.A(NEW, null, 0x84), own = () => m.u32(u32(t + 0x130));
      m.w32(u32(E + 4), p);
      m.w8(u32(E - 4), 1);
      if (p === 0) no(0x008b9f4b);
      const s = r.esi = c.A(0x007ed870, p), b = (o, v) => m.w8(u32(s + o), v), days = u32(s + 0x1c);
      save(R, u32(E - 0x80), 'ebp');
      c.esp = S;
      r.ebp = days;
      m.w8(u32(E - 4), 0);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0);
      c.X(days, 4, 0);
      c.X(days, 4, 1);
      m.w16(u32(s + 0xc), 1);
      for (const [o, v] of [[0x11, 0], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 1]]) b(o, v);
      b(0x2a, m.u8(u32(own() + 0x23))); b(0x2b, 0);
      for (const [o, q] of [[0x15, 0x20], [0x18, 0x21], [0x19, 0x22]]) b(o, m.u8(u32(own() + q)));
      if (m.u32(u32(own() + 0x1c)) === NONE) no(0x008ba099);
      const cup = r.ebp = c.A(COMP, m.u32(DB_COMPS), m.u32(u32(own() + 0x1c)));
      if (cup === 0 || c.x(cup, 0x1c, 1) === 0) no(0x008ba206);
      const st = r.ebp = c.A(0x007b7c20, cup, 0, NONE);
      if (st === 0 || u16(m.i8(u32(c.X(st, 0x98) + 0xb))) !== m.u16(ref)) no(0x008ba08f);
      b(0xb, m.u8(u32(c.X(st, 0x98) + 0xb)));
      b(0xa, m.u8(u32(c.X(st, 0x98) + 0xa)));
      const how = own();
      c.A(0x007e6e20, s, c.under([how], () => c.X(st, 0x98)), how);
      m.w32(u32(E - 4), NONE);
      c.A(0x00822830, F.at(0x3c));
      return s;
    } finally { done(); }
  });

  // ---- a competition's next season: who is in it --------------------------------------------------------

  // a stage made (the stack as in the competitions' own code: its address
  // kept at S + own, the exception state's byte at S + st from `s0` to s0 + 1
  // and back; NEW called at esp `from_`) and put into competition t; that call's
  // return address is kept: the dates of a transfer rule (00806a10) copy a byte
  // of it (later step 1427)
  function stage(c, F, t, own, st, s0, size, ctor, args, none, ra, from_) {
    const S = c.esp;
    if (from_ !== undefined) c.esp = from_;
    const p = c.A(NEW, null, size);
    c.esp = S;
    F.w(own, p);
    F.b(st, s0 + 1);
    if (p === 0) no(none);
    const s = c.A(ctor, p, ...args);
    F.b(st, s0);
    c.ra(ra, 2);
    c.A(ADD, t, s, 1);
  }
  // zeros put behind a list at S + o until it has `want`: room for `step` more
  // at a time, by realloc's import
  function zeros(c, R, F, o, step, stop) {
    const m = R.m;
    if (F.uw(o + 8) === F.uw(o + 0xc)) {
      const n = u16(F.uw(o + 0xc) + step);
      F.s(o + 0xc, n);
      F.w(o + 4, again(c, R, F.d(o + 4), u32(4 * i16(n)), stop));
    }
    m.w32(u32(F.d(o + 4) + 4 * F.sw(o + 8)), 0);
    F.s(o + 8, F.uw(o + 8) + 1);
  }
  // 008015b0 (thiscall on a competition): 56 places, nobody known yet, and a
  // mark for each: 3 for the first 20, 2 to the 38th, 1 for the others
  def(0x008015b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa4), F = frame(m, S), done = seh(R, E, 0x00a7d7a9), L = F.at(0xc);
    t = u32(t);
    try {
      save(R, u32(E - 0x98), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r);
      F.w(0x1c, t);
      list(F, 0xc, 0x00c285dc);
      F.w(0xa0, 0);
      for (let i = 0; i < 0x38; i++) F.s(0x28 + 2 * i, 0);
      save(R, S, 'ebp');
      const ebp = r.ebp;
      r.ebp = m.u32(REALLOCP);
      c.esp = u32(S - 4);
      F.w(0x24, 0); F.w(0x20, F.at(0x28));
      for (let i = 0; i < 0x38; i++, F.w(0x24, i), F.w(0x20, F.at(0x28 + 2 * i))) {
        r.esi = F.at(0x28 + 2 * i);
        zeros(c, R, F, 0xc, 0x38, 0x00801650);
        F.b(0x28 + 2 * i, i < 0x14 ? 3 : i < 0x26 ? 2 : 1);
      }
      r.esi = F.at(0x28 + 2 * 0x38);
      r.ebp = ebp;
      c.esp = S;
      stage(c, F, t, 0x1c, 0xa0, 0, 0x30, 0x00815cd0, [0, L, 0, 0], 0x008016e2, 0x008016f5, u32(S - 4));
      r.esi = m.u32(FREEP);
      if (F.d(0x10) !== 0) { c.A(FREE, null, F.d(0x10)); F.w(0x10, 0); }
      F.s(0x14, 0); F.s(0x18, 0);
      c.A(0x007b7600, null, c.under([NONE, L], () => c.X(t, 8)), NONE, L);
      c.A(0x007b98b0, t, L, 0x21fc, 0x1770, 0x2710);
      c.A(0x007ff2a0, t, L);
      drop(c, m, F, 0xc, 0x00c285dc);
      return 0;
    } finally { done(); }
  });
  // 00803290 (thiscall on the same; a flag nobody reads; ret 4): three go on;
  // its clubs; the next stage not made (vf 0x118); its day
  def(0x00803290, 1, 'none', (R, t) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x007b4c20, t, 3);
    c.A(0x008015b0, t);
    c.X(t, 0x118, 0xfffffffe);
    return c.A(0x007b4ab0, t, 0xa, 8, 0);
  });
  // 008026e0 (thiscall on a plan of places; which; ret 4): the clubs that have
  // one of its places (+0x48 of them), none here
  def(0x008026e0, 1, 'u32', (R, t, which) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), F = frame(m, S), done = seh(R, E, 0x00a7d810);
    t = u32(t);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'esi', 'edi');
      F.w(0x10, t);
      F.w(0x20, 0x00aca3cc); F.w(0x24, 0); F.b(0x28, 0);
      F.w(0x44, 0); F.w(0x30, 0); F.b(0x34, 0); F.w(0x2c, 0x00aeb528); F.b(0x38, 0);
      F.b(0x44, 1);
      F.w(0x14, 0);
      const r = regs(R, { edi: t }), c = caller(R, u32(S - 4), r), L = u32(t + 0x40), n = () => m.i16(u32(t + 0x48));
      const FREEI = o => { if (F.d(o) !== 0) { c.A(0x00a3ff52, null, F.d(o)); F.w(o, 0); } };
      if (n() > 0) save(R, S, 'ebp');
      for (let i = 0; i < n(); F.w(0x14, ++i)) {
        const e = r.ebx = c.X(L, 0x24, i), comp = m.u32(e);
        F.w(0x18, e);
        if (m.i8(u32(e + 4)) === -1 || comp === 0 || c.X(comp, 8) !== 0x13db96 || m.i8(u32(e + 4)) < i8(which)) continue;
        // all the places of one rule taken together
        h('2788');
        FREEI(0x30);
        F.b(0x34, 0); F.b(0x38, 0);
        let q = 0;
        for (let k = 0; k < n(); k++) {
          q = r.ebp = c.X(L, 0x24, k);
          if (m.u32(u32(q + 8)) !== m.u32(u32(e + 8)) || m.u32(q) !== m.u32(e)) continue;
          const place = m.u8(u32(q + 4));
          if (F.ub(0x34) === F.ub(0x38)) {
            F.b(0x38, F.ub(0x38) + 5);
            F.w(0x30, c.A(0x00401050, 0x00eecc70, F.d(0x30), u32(F.sb(0x38))));
          }
          m.w8(u32(F.d(0x30) + F.sb(0x34)), place);
          F.b(0x34, F.ub(0x34) + 1);
          m.w8(u32(q + 4), 0xff);
        }
        const x = c.A(0x007a6d70, c.under([0], () => c.X(m.u32(u32(q + 8)), 0x20, 1)), 0);
        F.b(0xf, -F.ub(0x34));
        c.A(0x007b5090, x, m.u32(u32(t + 0x58)), F.at(0xf), F.at(0x20));
        for (let k = 0; k < F.sb(0x28); k++) {
          const x2 = r.edi = c.X(F.at(0x20), 0x24, k);
          F.b(0x1c, c.X(F.at(0x2c), 0x24, k));
          c.A(0x0074ec80, x2, m.u32(e));
          c.A(0x0074ec90, x2, F.d(0x1c));
          c.A(0x0074eca0, x2, 0, 0);
        }
        r.edi = t;
        FREEI(0x24);
        F.b(0x28, 0);
      }
      c.esp = S;
      for (let i = i16(m.u16(u32(t + 0x48)) - 1); i >= 0; i--) {
        if (m.u8(u32(c.X(L, 0x24, i) + 4)) === 0xff) { h('2906'); c.X(L, 0x10, i, 1, 1); }
      }
      FREEI(0x30);
      F.w(0x2c, 0x00adb898);
      FREEI(0x24);
      return 0;
    } finally { done(); }
  });
  // 008033d0 (thiscall on a competition): the clubs of its plan, then up to 42
  // of the nations' that are free, then nobody up to 61
  def(0x008033d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), F = frame(m, S), done = seh(R, E, 0x00a7d913), L = F.at(0x10), VT = 0x00c28608;
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: t, edi: 0 }), c = caller(R, S, r);
      list(F, 0x10, VT);
      const who = m.u8(0x00d0d30c);
      F.w(0x28, 0);
      r.eax = who;
      c.A(PART, null, who);
      let plan = m.u32(u32(m.u32(u32(m.u32(u32(t + 0x48)) + 0x70)) + 0x28));
      if (plan !== 0) plan = m.u32(u32(plan + 0x50));
      save(R, S, 'ebp');
      const ebp = r.ebp, n = () => F.sw(0x18);
      c.esp = u32(S - 4);
      c.A(0x008026e0, plan, 2);
      c.A(0x007b7600, null, c.under([2, L], () => c.X(t, 8)), 2, L);
      r.ebp = 0x2a;
      if (n() < 0x2a) {
        h('345e');                                                            // untested
        for (let i = r.edi = 0; i < many(m, DB_TEAMS) && n() < 0x2a; r.edi = ++i) {
          const x = r.esi = c.A(0x00732240, DB, i);
          if (c.A(CLUB, x) === 0 || c.A(OF, x) === 0) continue;
          if (m.u32(u32(c.A(CLUB, x) + 0x88)) !== m.u32(u32(t + 0x48))) continue;
          if (m.u32(u32(x + 0x88)) !== 0 || m.u32(u32(x + 0x90)) !== 0) continue;
          c.A(0x007ffce0, L, x);
          c.A(0x0074ec80, x, t);
          c.A(0x0074ec90, x, 2);
        }
      }
      if (n() < 0x3d) {
        r.ebp = m.u32(REALLOCP);
        let k = u16(0x3d - F.uw(0x18));
        F.w(0xc, k);
        for (; k > 0; F.w(0xc, --k)) zeros(c, R, F, 0x10, 0x3d, 0x00803540);
      }
      r.ebp = ebp;
      c.esp = S;
      stage(c, F, t, 0xc, 0x28, 0, 0x30, 0x00815cd0, [0, L, 0, 0], 0x008035a9, 0x008035ba, u32(S - 4));
      c.A(0x007b98b0, t, L, 0x1770, 0x7d0, 0x1b58);
      drop(c, m, F, 0x10, VT);
      return 0;
    } finally { done(); }
  });
  // 00804280 (thiscall on the same; a flag nobody reads; ret 4)
  def(0x00804280, 1, 'none', (R, t) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x008033d0, t);
    return c.X(t, 0x118, 0xfffffffe);
  });
  // 00802990 (thiscall on a competition): the clubs that say so themselves
  // (+0x90 the one, +0x94 the level) put into it (008b7760): 8, 11 and 42 of
  // them, or nothing is done
  def(0x00802990, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x54), F = frame(m, S), done = seh(R, E, 0x00a7d838);
    try {
      save(R, u32(E - 0x44), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: LIST, edi: 0 }), c = caller(R, S, r);
      F.w(0x14, t);
      list(F, 0x38);
      F.w(0x50, 0);
      list(F, 0x18); list(F, 0x28);
      F.b(0x50, 2);
      F.w(0x10, 0);
      const cup = r.ebp = c.A(COMP, m.u32(DB_COMPS), 0x0013db96);
      r.ebx = 0;
      for (let i = 0; i < many(m, DB_TEAMS); r.ebx = ++i) {
        const x = r.esi = c.A(0x00732240, DB, i);
        if (m.u32(u32(x + 0x90)) !== cup) continue;
        const k = m.u8(u32(x + 0x94));
        if (k === 3) { c.A(PLUS, F.at(0x28), x); continue; }
        if (k !== 1 && k !== 2) continue;
        const o = k === 1 ? 0x38 : 0x18, cap = F.uw(o + 0xc);
        if (F.uw(o + 8) === cap) {
          const n = u16(cap + 0x1e);
          F.s(o + 0xc, n);
          F.w(o + 4, c.A(REALLOC, HEAP, F.d(o + 4), u32(4 * i16(n))));
        }
        m.w32(u32(F.d(o + 4) + 4 * F.sw(o + 8)), x);
        F.s(o + 8, F.uw(o + 8) + 1);
      }
      r.esi = LIST;
      if (F.uw(0x40) !== 8 || F.uw(0x20) !== 0xb || F.uw(0x30) !== 0x2a) no(0x00802b0e);
      [0x38, 0x18, 0x28].forEach((o, level) => {
        r.esi = 0;
        for (let i = 0; i < F.sw(o + 8); r.esi = ++i) {
          const x = r.ebx = c.X(F.at(o), 0x24, i);
          c.A(0x008b7760, F.d(0x14), x, F.at(0x10), cup, level, c.A(CLUB, c.X(F.at(o), 0x24, i)));
        }
      });
      c.X(cup, 0x118, NONE);
      r.ebx = LIST;
      drop(c, m, F, 0x28);
      r.ebp = LIST0;
      drop(c, m, F, 0x18);
      drop(c, m, F, 0x38);
      return 1;
    } finally { done(); }
  });

  // 008a32c0's nations are operands of its own code: read from the user's exe
  // at run time, only their addresses are here (as 0072d110's in
  // game-new-n2.js). setExe(bytes) gives the exe in a web page
  const LANDS = [
    [0x008a333f, 0x008a3381, 0x008a33c3, 0x008a3405, 0x008a3447, 0x008a3489],
    [0x008a34cf, 0x008a3511, 0x008a3553, 0x008a3595, 0x008a35d7, 0x008a3619],
    [0x008a362c, 0x008a3697, 0x008a36fe, 0x008a3765, 0x008a37cc]];
  let lands = null;
  function setExe(exe) {
    const GM = node ? require('./game-mem.js') : root.CMGameMem;
    const t = GM.peSections(exe).find(s => s.va <= 0x008a32c0 && 0x008a3ac4 <= s.va + s.bytes.length);
    if (!t) throw new Error('cm0304.exe: 0x008a32c0 is not in a section');
    const b = v => t.bytes[v - t.va];
    lands = LANDS.map(l => l.map(a => {
      // mov dword ptr [reg + reg*4], number; or push number
      const n = b(a) === 0xc7 && b(a + 1) === 0x04 ? 3 : b(a) === 0x68 ? 1 : 0;
      if (n === 0) throw new Error('008a32c0: unexpected instruction at ' + hx(a));
      return u32(b(a + n) | b(a + n + 1) << 8 | b(a + n + 2) << 16 | b(a + n + 3) << 24);
    }));
  }
  function numbers() {
    if (lands === null) {
      if (!node) throw new Error('008a32c0: its code is not set (setExe)');
      setExe(require('./game-mem.js').readExe());
    }
    return lands;
  }
  // 008a32c0 (thiscall on a competition): the first teams of five nations, of
  // four by lot from one list of six and of three from another, and the draw;
  // 008a5ea0 (a flag nobody reads; ret 4): the same
  def(0x008a32c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), F = frame(m, S), done = seh(R, E, 0x00a85593), L = F.at(0x14);
    const BYTES = 0x00bfdd10, BYTES0 = 0x00ae2990, [one, two, always] = numbers();
    t = u32(t);
    try {
      save(R, u32(E - 0x44), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: 0 }), c = caller(R, S, r);
      F.w(0x10, t);
      list(F, 0x14);
      F.w(0x4c, 0);
      for (const o of [0x34, 0x24]) { F.w(o + 4, 0); F.b(o + 8, 0); F.w(o, BYTES); F.b(o + 0xc, 0); }
      F.b(0x4c, 2);
      const add = (o, id) => {
        if (F.ub(o + 8) === F.ub(o + 0xc)) {
          const n = u8(F.ub(o + 0xc) + 1);
          F.b(o + 0xc, n);
          F.w(o + 4, c.A(REALLOC, HEAP, F.d(o + 4), u32(4 * i8(n))));
        }
        m.w32(u32(F.d(o + 4) + 4 * F.sb(o + 8)), id);
        F.b(o + 8, F.ub(o + 8) + 1);
      };
      for (const id of one) add(0x34, id);
      for (const id of two) add(0x24, id);
      r.ebx = lo(r.ebx, F.ub(0x2c));
      const first = land => { if (land === 0) no(0x008a3873); return team1(c, m, land); };
      for (const id of always) {
        const x = r.esi = first(c.A(0x00418180, m.u32(DB_NATIONS), id)), cap = F.uw(0x20);
        if (F.uw(0x1c) === cap) {
          const n = u16(cap + 0x1e);
          F.s(0x20, n);
          F.w(0x18, c.A(REALLOC, HEAP, F.d(0x18), u32(4 * i16(n))));
        }
        m.w32(u32(F.d(0x18) + 4 * F.sw(0x1c)), x);
        F.s(0x1c, F.uw(0x1c) + 1);
      }
      save(R, S, 'ebp');
      const ebp = r.ebp;
      c.esp = u32(S - 4);
      for (const [o, k, stop] of [[0x34, 4, 0x008a3898], [0x24, 3, 0x008a3958]]) {
        c.A(0x008a1bd0, F.at(o), 0, u32(F.sb(o + 8) - 1));
        r.ebp = m.u32(REALLOCP);
        F.b(0xc, 0);
        for (let i = 0; i < k; F.b(0xc, ++i)) {
          const id = c.X(F.at(o), 0x24, F.d(0xc));
          const x = r.ebx = first(id === NONE ? 0 : c.A(0x00418180, m.u32(DB_NATIONS), id));
          if (F.uw(0x1c) === F.uw(0x20)) no(stop);
          m.w32(u32(F.d(0x18) + 4 * F.sw(0x1c)), x);
          F.s(0x1c, F.uw(0x1c) + 1);
        }
      }
      r.ebp = ebp;
      c.esp = S;
      stage(c, F, t, 0xc, 0x4c, 2, 0x34, 0x0081dbe0, [0, L, 0], 0x008a39e0, 0x008a39f3, u32(S - 4));
      r.esi = m.u32(FREEP);
      for (const o of [0x24, 0x34]) {
        F.w(o, BYTES);
        if (F.d(o + 4) !== 0) { c.A(FREE, null, F.d(o + 4)); F.w(o + 4, 0); }
        r.ebx = 0; r.edi = BYTES0;
        F.b(o + 8, 0); F.b(o + 0xc, 0); F.w(o, BYTES0);
      }
      drop(c, m, F, 0x14);
    } finally { done(); }
  });
  def(0x008a5ea0, 1, 'none', (R, t) => { at(R, u32(R.sp - 4), 0x008a32c0, u32(t)); });

  // 008ab5f0 (thiscall on a competition; another's number, one more; ret 8):
  // how many of its first record's two sides (007b4c00: +4, +8) go into that
  // other by their own nation (+0x88); none here
  def(0x008ab5f0, 2, 'u8', (R, t, id, other) => {
    const m = R.m, E = R.sp, FIRST = 0x007b4c00;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
    r.ebx = lo(r.ebx, 0);
    if (c.A(FIRST, t, 0) === 0) return 0;                                     // untested
    if (m.u32(u32(c.A(FIRST, t, 0) + 4)) === 0) return 0;                     // untested
    if (m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 4)) + 0x88)) === 0) return 0;  // untested
    save(R, u32(E - 8), 'ebp', 'edi');
    c.esp = u32(E - 0x10);
    const its = c.X(m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 4)) + 0x88)), 8);
    r.ebp = u32(id); r.edi = u32(other);
    // the nation's own other number (+0x8c of the first side), or any
    const same = () => {
      if (u32(other) === NONE || m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 4)) + 0x8c)) === 0) return true;
      return c.X(m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 4)) + 0x8c)), 8) === u32(other);
    };
    let n = 0;
    if (its === u32(id)) { h('b658'); if (same()) n = 1; }                    // untested
    r.ebx = lo(r.ebx, n);
    if (m.u32(u32(c.A(FIRST, t, 0) + 8)) !== 0) {                             // untested
      h('b6a0');
      if (m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 8)) + 0x88)) !== 0 &&
        c.X(m.u32(u32(m.u32(u32(c.A(FIRST, t, 0) + 8)) + 0x88)), 8) === u32(id) && same()) n++;
    }
    return n;
  });
  // 008ae570 (thiscall on a competition): the first teams of ten nations of a
  // part of the world, but for those of the last one's two sides (0089dda0),
  // in one league
  def(0x008ae570, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), F = frame(m, S), done = seh(R, E, 0x00a85ba3), L = F.at(0x18);
    t = u32(t);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      F.w(0x14, t);
      list(F, 0x18);
      F.w(0x30, 0);
      const last = r.ebp = c.A(COMP, m.u32(DB_COMPS), 0x0013db89);
      F.w(0x10, 0);
      r.edi = 0;
      for (let i = 0; i < many(m, DB_NATIONS); ) {
        const x = r.esi = pick(c, m, DB_NATIONS, i, 0x008ae5e5), land = m.u32(u32(x + 0x88));
        if (land !== 0 && c.X(land, 8) === 6
          && !(last !== 0 && c.x(last, 0x1c, 1) !== 0 && c.a(0x0089dda0, last, team1(c, m, x)) !== 0)) {
          c.A(PLUS, L, team1(c, m, x));
          F.w(0x10, F.d(0x10) + 1);
        }
        r.edi = ++i;
        if ((F.d(0x10) | 0) >= 0xa) break;
      }
      stage(c, F, t, 0x10, 0x30, 0, 0x54, 0x007ed030, [0, L, 0], 0x008ae69c, 0x008ae6ae);
      drop(c, m, F, 0x18);
      return 0;
    } finally { done(); }
  });
  // 008af270 (thiscall on a competition; whether to look for the last one
  // again; ret 4): how many of that one's sides go into two others (+0x11c,
  // +0x11d), one goes on, and its clubs
  def(0x008af270, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r);
    if (u8(flag) !== 0) c.A(0x007b7ba0, t, 0x0013db89);
    const last = r.edi = m.u32(u32(t + 0xb0));
    if (last !== 0 && c.x(last, 0x1c, 1) !== 0) {
      [6, 5].forEach((id, i) => m.w8(u32(t + 0x11c + i), c.A(0x008ab5f0, last, id, NONE)));
    } else { h('f2c1'); m.w8(u32(t + 0x11c), 0); m.w8(u32(t + 0x11d), 0); }   // untested
    c.A(0x007b4c20, t, 1);
    return c.A(0x008ae570, t);
  });
  // 008b9dc0 (thiscall on a reserve league; a flag nobody reads; ret 4): one
  // goes on; all of its clubs (007b8e80) in one league
  def(0x008b9dc0, 1, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), F = frame(m, S), done = seh(R, E, 0x00a86493), L = F.at(0xc);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r);
      list(F, 0xc);
      F.w(0x24, 0);
      c.A(0x007b4c20, t, 1);
      c.A(0x007b8e80, null, c.under([L, NONE, 0, 1], () => c.X(t, 8)), L, NONE, 0, 1);
      stage(c, F, t, 8, 0x24, 0, 0x54, 0x007ed030, [0, L, 0], 0x008b9e3d, 0x008b9e4d, u32(S - 0x14));
      drop(c, m, F, 0xc);
      return 0;
    } finally { done(); }
  });

  // ---- a competition's next season: its rules -------------------------------------------------------------

  // a rule being made (its fields from D on): g calls, b and w bytes and words
  const maker = (c, m, D) => ({
    g: (a, ...x) => c.A(a, D, ...x), b: (o, v) => m.w8(u32(D + o), v), w: (o, v) => m.w16(u32(D + o), v),
    done: () => { m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE); c.A(0x00804210, D); },
  });
  const NAME = 0x00815700, DRAW = 0x00811b40, DRAWN = 0x00811a50, PLAYED = 0x00811c60, NEXT = 0x008183b0;
  // 008046b0 (thiscall on a competition; two nobody reads; ret 8): the rules
  // of its five rounds of 61 clubs, each drawn and played on days of its own
  def(0x008046b0, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0xb0), D = u32(S + 0x10), done = seh(R, E, 0x00a7daf6);
    t = u32(t);
    try {
      save(R, u32(E - 0xa0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r), { g, b, w, done: end } = maker(c, m, D);
      const p = c.A(NEW, null, 0x48);
      m.w32(u32(E - 0x10), p);
      r.ebx = 0;
      m.w32(u32(E - 4), 0);
      if (p === 0) no(0x008046fa);
      const s = r.esi = c.A(0x00817520, p);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0x3d);
      g(0x00818220, 0x7d0, t, s);
      m.w32(u32(E - 4), 1);
      b(0x3e, 0); w(0x22, 0); b(0x25, 6); w(0x2e, 0x40f); w(0x30, 0); b(0x33, 0); b(0x34, 2);
      // (clubs in it, ties, clubs that come in; the hour, a word)
      const size = (n, ties, more) => { w(0x26, n); w(0x28, ties); w(0x2a, more); };
      const play = (k, at0) => { w(0x36, k); w(0x38, at0); };
      g(NAME, 6);
      w(0x20, 0);
      g(DRAWN, 0x4b0, 0x11, 5, 0x7d0, 7);
      r.ebp = 0x5dc;
      g(PLAYED, 0x5dc, 0x18, 5, 0x7d0, 7, 0);
      r.edi = 8;
      play(8, 0x5dc); size(0x2a, 0x15, 0x2a);
      g(NEXT);
      g(NAME, 7);
      w(0x20, 0);
      g(DRAW, 0x4b0, 6, 1);
      g(PLAYED, 0x5dc, 8, 6, 0x7d0, 7, 0);
      play(8, 0x5dc); size(0x20, 0x10, 0xb);
      g(NEXT);
      g(NAME, 8);
      g(DRAW, 0x4b0, 7, 1);
      g(PLAYED, 0x5dc, 0x16, 6, 0x7d0, 7, 0);
      r.ebp = 0xc;
      play(7, 0x5dc); size(0x18, 0xc, 8);
      g(NEXT);
      g(NAME, 0x12);
      g(DRAW, 0x4b0, 8, 1);
      g(PLAYED, 0x799, 2, 7, 0x7d0, 4, 0);
      r.ebp = 6;
      play(7, 0x799); size(0xc, 6, 0);
      g(NEXT);
      g(NAME, 0x14);
      g(DRAW, 0x4b0, 0x12, 1);
      g(PLAYED, 0x799, 0xf, 7, 0x7d0, 4, 0);
      play(0xe, 0x799); size(6, 3, 0); b(0x65, 1);
      g(NEXT);
      c.A(0x00811670, s, 0, 0);
      for (const k of [6, 7, 8, 0x12, 0x14]) c.A(0x008153d0, s, k, 1, NONE);
      c.A(0x008153d0, s, 0x14, 0, 0x0013db94);
      c.A(0x00815370, s, 0x14, 0, 0x0013db94, 0);
      m.w32(u32(E - 4), NONE);
      end();
      return s;
    } finally { done(); }
  });
  // the marks of a side's place, a byte each, at S + o
  const row = (F, o, ...v) => v.forEach((x, i) => F.b(o + i, x));
  // a league's rule (0x84 bytes) made and begun. L: the frame's places (ptr:
  // the new object, Y: what makes its days, st: the exception state), k the
  // state from here on
  function rule(c, F, comp, L, stop) {
    const r = c.r, p = c.A(NEW, null, 0x84);
    F.w(L.ptr, p);
    F.w(L.st, L.k);
    if (p === 0) no(stop);
    const s = r.esi = c.A(0x007ed870, p);
    F.w(L.st, NONE);
    c.A(0x007ecb70, F.at(L.Y), 0x7d0, comp, s);
    return s;
  }
  // its next: a key of three words at S + o, let go again
  function next(c, F, L, o, s, id, place, k) {
    F.w(o, 0x00c267d8); F.w(o + 4, id); F.w(o + 8, NONE);
    F.b(L.st, k + 1);
    c.A(0x007e4c60, s, place, F.at(o));
    F.b(L.st, k);
    F.w(o, 0x00ab534c);
  }
  // what made its days let go
  function past(c, F, L) {
    F.w(L.st, NONE);
    F.w(L.Y + 0x20, NODATE); F.w(L.Y + 0x18, NODATE);
    c.A(0x007ec810, F.at(L.Y + 8));
  }
  const DAY_ON = 0x007e8d10;
  // 008a79d0 (thiscall on a competition; which part of it, a word nobody
  // reads; ret 8): four groups of three, then the rounds from eight clubs on
  def(0x008a79d0, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x100), F = frame(m, S), done = seh(R, E, 0x00a85888);
    t = u32(t);
    try {
      save(R, u32(E - 0xf0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r), L = { ptr: 0x10, st: 0xfc, Y: 0xc8, k: 1 };
      F.w(0x28, t);
      if (u8(part) === 0) {
        row(F, 0x18, 0, 0, 5); row(F, 0x14, 0, 0, 5); row(F, 0x1c, 4, 4, 5);
        const p = c.A(NEW, null, 0x24);
        F.w(0x10, p);
        F.w(0xfc, 0);
        if (p === 0) no(0x008a7a55);
        const set = r.esi = c.A(0x0081eac0, p);
        F.w(0x20, set);
        r.ebp = NONE;
        F.w(0xfc, NONE);
        m.w8(u32(set + 8), 4); m.w8(u32(set + 9), 0);
        c.A(0x007f1660, set, 0x49);
        m.w8(u32(set + 0xa), 0xa);
        F.b(0x24, 0);
        for (let i = 0; i < m.i8(u32(set + 8)); F.b(0x24, ++i)) {
          const s = rule(c, F, t, L, 0x008a7ab1), b = (o, v) => m.w8(u32(s + o), v), on = r.edi = u32(s + 0x1c);
          F.w(0xfc, 2);
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 1); b(0xb, 3);
          for (const v of [0, 1, 3]) c.X(on, 4, v);
          m.w16(u32(s + 0xc), 4);
          for (const [o, v] of [[0x11, 2], [0x12, 0], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
          c.A(0x007e1e20, s, F.at(0x18), F.at(0x14), F.at(0x1c));
          next(c, F, L, 0x2c, s, 0x11, 5, 2);
          F.w(0x10, 3);
          for (let k = r.edi = 0; k < 3; r.edi = ++k, F.w(0x10, 3 - k)) if (i <= 3) c.A(DAY_ON, F.at(0xc8), 0x4c + i, k, NONE);
          r.esi = set;
          c.A(0x00818f50, set, F.d(0x24), s);
          past(c, F, L);
        }
        return set;
      }
      if (u8(part) !== 1) { h('7e71'); return 0; }                            // untested
      const p = c.A(NEW, null, 0x48), D = F.at(0x38), { g, b, w, done: end } = maker(c, m, D);
      F.w(0x10, p);
      F.w(0xfc, 4);
      if (p === 0) no(0x008a7c52);
      const s = r.esi = c.A(0x00817520, p);
      r.ebp = NONE; r.edi = 8;
      F.w(0xfc, NONE);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 8);
      g(0x00818220, 0x7d0, t, s);
      F.w(0xfc, 5);
      const size = (n, ties, more) => { w(0x26, n); w(0x28, ties); w(0x2a, more); };
      const place = (i, a, b_, x) => g(0x0080f5b0, i, a, b_, x);
      b(0x3e, 0); w(0x20, 4); b(0x25, 9); w(0x22, 3); b(0x33, 0); b(0x34, 1);
      g(NAME, 0x11);
      g(0x0080f4e0, 0x00d54f98);
      c.A(0x00811f10, null, D, 0x11, 0, 1, 2, 3, NONE);
      size(8, 4, 8);
      place(0, 0, 3, 0); place(1, 4, NONE, NONE);
      g(NEXT);
      g(NAME, 0x12);
      g(DRAW, 0x834, 0x11, 0);
      c.A(0x00811f10, null, D, 0x12, 0, 1, NONE);
      r.edi = 2;
      size(4, 2, 0); b(0x4d, 3); b(0x4e, 2);
      place(0, 0, 1, 0); place(1, 2, 3, 2);
      g(NEXT);
      g(NAME, 0x13);
      g(DRAW, 0x834, 0x12, 0);
      g(0x00811e10, 0x13, NONE, NONE, NONE);
      size(2, 1, 0); b(0x4d, 0xfe); b(0x4e, 0xfe);
      place(0, 2, NONE, NONE); place(1, 3, NONE, NONE);
      g(NEXT);
      g(NAME, 0x14);
      g(DRAW, 0x834, 0x12, 0);
      g(0x00811e10, 0x14, NONE, NONE, NONE);
      place(0, 0, NONE, NONE); place(1, 1, NONE, NONE);
      g(NEXT);
      F.w(0xfc, NONE);
      end();
      return s;
    } finally { done(); }
  });
  // 008af340 (thiscall on a competition; which part of it, a word nobody
  // reads; ret 8): one league of ten less the sides that are elsewhere
  // (+0x11c), on 18 days, or 14 of them when two or more are
  def(0x008af340, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x7c), F = frame(m, S), done = seh(R, E, 0x00a85bfb);
    t = u32(t);
    try {
      save(R, u32(E - 0x6c), 'ebx', 'ebp');
      if (u8(part) !== 0) { h('f587'); return 0; }                            // untested
      save(R, u32(E - 0x74), 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), L = { ptr: 0x10, st: 0x78, Y: 0x44, k: 0 };
      const out = () => m.u8(u32(t + 0x11c));
      F.b(0x80, i8(0xa - out()) > 8 ? 0x12 : 0xe);
      for (const o of [0x2c, 0x20, 0x14]) row(F, o, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9);
      const s = rule(c, F, t, L, 0x008af43f), b = (o, v) => m.w8(u32(s + o), v), on = r.edi = u32(s + 0x1c);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); b(0xa, 2); b(0xb, 0xa - out());
      F.w(0x78, 1);
      c.X(on, 4, 0); c.X(on, 4, 1);
      m.w16(u32(s + 0xc), 4);
      for (const [o, v] of [[0x11, 4 - out()], [0x12, 1], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, 0], [0x2b, 0], [0x15, 3], [0x18, 1]]) b(o, v);
      c.A(0x007e1e20, s, F.at(0x2c), F.at(0x20), F.at(0x14));
      r.ebp = NONE;
      next(c, F, L, 0x38, s, 0x15, 2, 1);
      c.A(0x007e4e50, s, 5, 0x0013db89);
      r.edi = 0;
      for (let i = 0; i < 0x12; r.edi = r.ebx = ++i) {
        if (F.ub(0x80) === 0xe && (i === 2 || i === 6 || i === 8 || i === 0xc)) { h('f52d'); continue; }   // untested
        c.A(DAY_ON, F.at(0x44), 0x49, i, NONE);
      }
      past(c, F, L);
      return s;
    } finally { done(); }
  });

  // ---- the reserve leagues -------------------------------------------------------------------------------------

  // 0081fc00 (thiscall; a list of reserve teams, a competition, a list; ret
  // 0xc): those whose club's first team plays in that competition (+0x30) put
  // in the list; how many
  def(0x0081fc00, 3, 'u32', (R, _, from_, comp, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    from_ = u32(from_); out = u32(out);
    save(R, u32(E - 4), 'ebx', 'ebp');
    m.w32(u32(E - 4), 0);
    const n = () => m.i32(u32(from_ + 8));
    if (n() <= 0) return 0;                                                   // untested
    save(R, u32(E - 0xc), 'esi', 'edi');
    const r = regs(R, { ebx: from_, ebp: 0 }), c = caller(R, S, r);
    for (let i = 0; i < n(); r.ebp = ++i) {
      const x = r.edi = c.X(from_, 0x24, i), team = r.esi = team1(c, m, m.u32(u32(x + 0x1c))), its = () => m.u32(u32(team + 0x30));
      if (its() === 0 || c.x(its(), 0x1c, 1) === 0 || c.X(its(), 8) !== u32(comp)) continue;
      c.X(out, 4, x);
      m.w32(u32(E - 4), m.u32(u32(E - 4)) + 1);
    }
    return lo16(n(), m.u16(u32(E - 4)));
  });
  // 0081fc80 (stdcall; a reserve competition, the corners of a map: x0, y0,
  // x1, y1; ret 0x14): each of its leagues' part of the map: cut across the
  // longer side (x counts for three halves of y)
  def(0x0081fc80, 5, 'none', (R, _, comp, x0, y0) => {
    const m = R.m, E = R.sp, I = u32(E - 0xc), F = o => f32(m, u32(E + o));
    comp = u32(comp);
    save(R, u32(E - 0xc), 'ebx', 'esi');
    putf(m, E - 4, F(0x14) - F(0xc));
    save(R, u32(E - 0x14), 'edi');
    m.w8(I, 0);
    putf(m, E - 8, F(0x10) - F(8));
    const dy = f32(m, u32(E - 4)), dx = f32(m, u32(E - 8)), n = () => m.i8(u32(comp + 0x124)), all = u32(comp + 0x11c);
    const wide = Math.abs(dx) * 3 > Math.abs(dy) * 2;
    if (wide) h('fcd3');                                                      // untested
    const r = regs(R, { esi: comp, edi: all }), c = caller(R, u32(E - 0x18), r), J = u32(E + (wide ? 4 : 0xc));
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i < n();) {
      const x = c.X(all, 0x24, m.u32(I)), k = n(), put = (o, v) => putf(m, u32(x + o), v), keep = (o, v) => m.w32(u32(x + o), v);
      const last = (wide ? F(0x10) : F(0x14)) - i * (wide ? dx : dy) / k;
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
      if (wide) {
        put(0x120, last); keep(0x12c, y0); keep(0x128, m.u32(u32(E + 0x14)));
        put(0x124, last - dx / k);
      } else {
        put(0x128, last); keep(0x120, m.u32(u32(E + 0x10))); keep(0x124, x0);
        put(0x12c, last - dy / k);
      }
      m.w32(J, k);
    }
  });
  // 008bbbd0 (thiscall on a reserve league; a reserve team; ret 4): how well
  // its ground lies in the league's part of the map: 0xff without a place, 0
  // (more than five outside) up to 0x64
  def(0x008bbbd0, 1, 'u8', (R, t, team) => {
    const m = R.m, E = R.sp, X = u32(E + 4), f = a => f32(m, a), zero = f(0x00adb660), far = f64(m, 0x00bfe168);
    t = u32(t);
    save(R, u32(E - 4), 'esi');
    const town = caller(R, u32(E - 8), regs(R, { esi: t })).A(0x0074f9c0, team);
    const g = town === 0 ? 0 : m.u32(u32(town + 0x20));
    if (g === 0 || f(u32(g + 0x28)) === zero || f(u32(g + 0x24)) === zero) { h('bdd2'); return 0xff; }   // untested
    const side = o => f(u32(t + o));
    // the nearer of two borders; one that is not set counts as none
    const near = (hi, lo_, at0) => {
      if (side(hi) === far) { h('bc31'); m.w32(X, 0); } else putf(m, X, side(hi) - at0);   // (untested)
      const a = f(X);
      let b = zero;
      if (side(lo_) !== far) b = at0 - side(lo_); else h('bc5d');                 // untested
      return a < b ? a : b;
    };
    putf(m, E - 4, near(0x128, 0x12c, f(u32(g + 0x28))));
    const v = near(0x120, 0x124, f(u32(g + 0x24)));
    if (v < f(u32(E - 4))) putf(m, X, v); else { h('bd01'); m.w32(X, m.u32(u32(E - 4))); }   // untested
    const d = f(X);
    for (const [a, mark] of [[0x00c41a9c, 0], [0x00c415c4, 0xa], [0x00c41a98, 0xf], [0x00c415b8, 0x14], [0x00adb660, 0x1e],
      [0x00beea68, 0x32], [0x00adb65c, 0x46], [0x00adb5d0, 0x50]]) {
      if (d < f(a)) { if (mark !== 0) h('bd23'); return mark; }               // (but for 0: untested)
    }
    return 0x64;
  });
  // 008bafe0 (thiscall; a list of reserve teams, how many each league takes or
  // 0, the leagues; ret 0xc): the teams given to the leagues (+0x30) by where
  // their grounds are (008bbbd0): a bar that starts at 100 and goes down by
  // ten; then two leagues' teams or three's changed over when each is the
  // other's by competition
  def(0x008bafe0, 3, 'none', (R, t, teams, room, parts) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), F = frame(m, S), done = seh(R, E, 0x00a864f8), VT = 0x00aeb9f0;
    const T = u32(teams), n = () => m.i32(u32(T + 8)), OUT = u32(S + 0x2c);
    try {
      save(R, u32(E - 0x34), 'esi');
      F.w(0x2c, VT); F.w(0x30, 0); F.w(0x34, 0);
      m.w32(u32(E - 4), 0);
      F.w(0x14, 0x64); F.b(0x13, 0);
      if (n() === 0) { h('b904'); return; }                                   // untested
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'edi');
      const C = u32(parts);
      if (C === 0) no(0x008bb033);
      const r = regs(R, { ebp: C, edi: u32(room) }), c = caller(R, S, r), k = () => m.i8(u32(C + 8));
      let V = u32(room);
      if (V === 0) {
        // the teams shared out evenly
        V = c.A(NEW, null, 0xc);
        if (V === 0) no(0x008bb068);
        m.w32(u32(V + 4), 0); m.w32(V, 0x00adb898); m.w8(u32(V + 8), 0);
        r.esi = V;
        F.w(0x4c, V); F.b(0x13, 1); F.w(0x20, n()); F.b(0x18, 0);
        r.ebx = lo(r.ebx, 0);
        for (let i = 0; i < k();) {
          const q = div(F.d(0x20), k() - i);
          r.edi = m.u32(V);
          c.X(V, 4, q);
          const got = i8(c.X(V, 0x24, F.d(0x18)));
          F.w(0x20, F.d(0x20) - got);
          r.edi = F.d(0x20);
          r.ebx = lo(r.ebx, ++i);
          F.b(0x18, i);
        }
        r.edi = V;
      } else h('b0d1');                                                       // untested
      const team = i => c.X(T, 0x24, i), given = i => c.X(OUT, 0x24, i);
      // as many places as teams, nobody's yet
      const all = n();
      r.esi = u32(all - 1);
      if (all - 1 < F.d(0x34)) no(0x008bb0e1);
      r.ebx = all;
      F.w(0x30, c.A(REALLOC, HEAP, F.d(0x30), u32(4 * all)));
      for (let i = F.d(0x34); i < all; i++) m.w32(u32(F.d(0x30) + 4 * i), 0);
      F.w(0x34, all);
      for (;;) {
        r.ebx = 0;
        for (let i = 0; i < n(); r.ebx = ++i) {
          r.esi = T; r.edi = V;
          F.w(0x1c, team(i));
          if (given(i) !== 0) continue;
          F.b(0x18, 0);
          for (let j = 0; j < k(); F.b(0x18, ++j)) {
            const at0 = r.edi = F.d(0x18), g = c.X(C, 0x24, at0);
            r.esi = g;
            F.w(0x20, g);
            if (c.x(V, 0x24, at0) === 0) continue;
            if (i8(c.A(0x008bbbd0, g, F.d(0x1c))) < F.sw(0x14)) continue;
            if (i >= F.i32(0x34)) no(0x008bb1d1);
            m.w32(u32(F.d(0x30) + 4 * i), g);
            r.esi = m.u32(V);
            // one place fewer there
            c.under([at0, 1], () => {
              const left = c.X(V, 0x24, at0);
              r.eax = lo(left, left - 1);
            });
            c.X(V, 0xc, r.eax, at0, 1);
            break;
          }
        }
        F.w(0x14, F.d(0x14) - 0xa);
        r.edi = V;
        r.ebx = lo(r.ebx, 0);
        F.b(0x18, 0);
        let i = 0;
        while (i < k() && c.x(V, 0x24, F.d(0x18)) === 0) { r.ebx = lo(r.ebx, ++i); F.b(0x18, i); }
        if (i === k() || F.sw(0x14) < 0) break;
      }
      F.b(0x50, 0);
      for (let p = 0; p < 2; F.b(0x50, ++p)) {
        F.w(0x14, 0);
        for (let i = 0; i < n(); F.w(0x14, ++i)) if (given(F.d(0x14)) === 0) no(0x008bb2e8);
      }
      // two whose leagues would each have the other's team
      const own = x => m.u32(u32(x + 0x30));
      r.ebp = 0;
      F.w(0x14, 0);
      for (let i = 0; i < n() - 1; r.ebp = ++i, F.w(0x14, i)) {
        const x = team(i), a = r.esi = own(x);
        F.w(0x1c, x);
        if (given(i) === a) continue;
        r.edi = i + 1;
        F.w(0x50, i + 1);
        if (i + 1 >= n()) continue;                                           // untested
        let j = i + 1;
        for (; j < n(); r.edi = ++j) {
          const y = r.ebx = team(j), b = r.esi = own(y);
          F.w(0x20, y);
          if (given(j) === b) continue;
          r.ebx = own(y);
          if (r.ebx === given(i)) no(0x008bb486);
        }
        F.w(0x50, j);
      }
      // three
      F.w(0x14, 0);
      for (let i = 0; i < n(); F.w(0x14, ++i)) {
        r.esi = i;
        const x = team(i), a = r.edi = own(x);
        F.w(0x1c, x);
        const same = given(i) === a;
        r.ebx = T;
        if (same) continue;
        r.ebp = 0;
        F.w(0x50, 0);
        for (let j = 0; j < n(); r.ebp = ++j, F.w(0x50, j)) {
          const y = team(j);
          F.w(0x20, y);
          if (i === j) continue;
          const b = r.esi = own(y);
          if (given(j) === b) continue;
          r.edi = 0;
          F.w(0x18, 0);
          let q = 0;
          for (; q < n(); r.edi = ++q) {
            const z = team(q);
            F.w(0x24, z);
            if (q === i || q === j) continue;
            r.esi = own(z);
            if (given(q) === r.esi) continue;
            r.esi = own(F.d(0x20));
            if (given(F.d(0x14)) === r.esi) no(0x008bb6a8);
          }
          F.w(0x18, q);
        }
      }
      r.edi = T; r.esi = 0;
      for (let i = 0; i < n(); r.esi = ++i) {
        const x = r.ebx = team(i);
        m.w32(u32(x + 0x30), given(i));
      }
      c.esp = u32(E - 0x38);
      if (F.ub(0x13) !== 0 && F.d(0x4c) !== 0) c.X(F.d(0x4c), 0, 1);
      F.w(0x2c, VT);
      if (F.d(0x30) !== 0) c.A(FREE, null, F.d(0x30));
    } finally { done(); }
  });
  // 0074fc40 (a comparator of reserve teams; Ghidra lists it nowhere): their
  // first teams' competitions by +0x60, of the same their own reputation
  def(0x0074fc40, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp, x = m.u32(u32(a)), y = m.u32(u32(b));
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: y }), c = caller(R, u32(E - 8), r);
    const p = r.edi = x === 0 ? 0 : team1(c, m, m.u32(u32(x + 0x1c))), q = y === 0 ? 0 : team1(c, m, m.u32(u32(y + 0x1c)));
    const level = o => { const k = m.u32(u32(o + 0x30)); return k !== 0 ? m.i16(u32(k + 0x60)) : 0; };
    const v = level(q) - level(p);
    return u32(v !== 0 ? v : m.i16(u32(q + 0x48)) - m.i16(u32(p + 0x48)));
  });
  // 00820b80 (thiscall; a competition's plan, which kind of side: 0 reserves,
  // 1, 4, 3 and 2 the others; ret 8): the leagues of those sides of one nation
  // (or whatever +0xc is): a competition over them made when there is none
  // (0x12c bytes), its sides taken from all teams, for each group of the plan
  // the leagues (0x138 bytes) made, each its part of the map (0081fc80), its
  // teams (008bafe0), its first day and its first stage
  def(0x00820b80, 2, 'none', (R, t, plan, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x84), F = frame(m, S), done = seh(R, E, 0x00a7ea3c);
    const A = 0x68, B_ = 0x58, G = 0x4c, IDS = 0x00d54f70;
    t = u32(t); plan = u32(plan);
    try {
      const all = m.u32(DB_TEAMS);
      save(R, u32(E - 0x74), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: 0 }), c = caller(R, S, r), free = p => c.A(FREE, null, p);
      F.w(0x1c, t); F.w(0x34, all);
      F.w(A + 4, 0); F.w(A + 8, 0); F.w(A, 0x00afbe98); F.w(A + 0xc, 0);
      F.w(0x80, 0);
      F.w(B_ + 4, 0); F.w(B_ + 8, 0); F.w(B_, 0x00c0d1e4); F.w(B_ + 0xc, 0);
      for (const o of [0x30, 0x2c, 0x28, 0x24]) F.w(o, 0);
      F.w(G, 0x00c2914c); F.w(G + 4, 0); F.b(G + 8, 0);
      F.b(0x80, 2);
      F.w(0x14, 1); F.w(0x20, 0);
      const now = c.A(PART, null, m.u8(0x00d0d309));
      F.w(0x44, now);
      const res = m.u32(u32(m.u32(u32(plan + 0x28)) + 0x30));
      F.w(0x38, res);
      const where = r.ebx = u32(res + 4 * i8(kind) + 0x10), over = () => m.u32(where);
      F.w(0x40, where);
      const id = () => { const v = r.esi = m.u32(IDS); m.w32(IDS, v + 1); return v; };
      if (over() === 0) {
        h('0c4d');
        const p = c.A(0x0071d440, null, 0x12c);
        F.w(0x3c, p);
        F.b(0x80, 3);
        if (p === 0) no(0x00820c9a);
        const v = r.ebp = id(), of = m.u32(u32(plan + 0xc));
        r.esi = u32(v + 1);
        const s = r.esi = c.A(0x008ba260, p, NONE, v, of, F.d(0x8c));
        m.w32(where, s);
        F.b(0x80, 2);
        m.w32(u32(s + 8), c.X(m.u32(m.u32(DB_COMPS)), 4, s));
      }
      const k = F.ub(0x8c), type = k === 1 ? 0xb : k === 4 ? 0x12 : k === 3 ? 0xc : k === 2 ? 0xa : 1;
      F.w(0x14, type);
      F.w(0x18, 0);
      for (let i = 0; i < m.i32(u32(m.u32(all) + 8)); F.w(0x18, ++i)) {
        const x = r.esi = c.X(m.u32(all), 0x24, i), its = () => m.u32(u32(x + 0x30));
        if (m.u32(u32(x + 0x20)) !== type) continue;
        const of = r.ebp = m.u32(u32(plan + 0xc));
        if (c.A(CLUB, x) !== of) continue;
        if (m.u8(u32(x + 0x24)) === 1) continue;
        if (c.A(OF, x) !== 0) {
          if (c.a(0x00754430, c.A(OF, x)) !== 0) continue;
          if (c.x(c.A(OF, x), 0x1c) !== 0) continue;
        }
        if (its() !== 0) {
          h('0d91');                                                          // untested
          if (c.x(its(), 0x1c, 1) !== 0) {
            if (its() !== over()) {
              if (c.x(its(), 0x24) === 0) continue;
              if (c.X(its(), 0x104) !== over()) continue;
            }
            if (c.x(its(), 0xe4, 1, 0, NONE, 1) === 0) no(0x00820ee9);
          }
        }
        m.w32(u32(x + 0x30), 0);
        c.A(0x0073a7f0, F.at(A), x);
      }
      if (F.d(A + 4) !== 0 && F.i32(A + 8) >= 2) c.A(QSORT, null, F.d(A + 4), F.d(A + 8), 4, 0x0074fc40);
      c.X(u32(over() + 0x11c), 0x18, 1, 1);
      r.esi = m.u32(FREEP);
      F.b(0x34, 0);
      for (let i = 0; i < m.i8(u32(res + 0xc)); F.b(0x34, ++i)) {
        const g = c.X(u32(res + 4), 0x24, F.d(0x34)), own = u32(g + 4), size = () => m.i8(u32(g + 0xc));
        F.w(0x18, g);
        if (m.u8(u32(g + 0x19)) !== F.ub(0x8c)) continue;
        r.esi = 0;
        if (F.d(B_ + 4) !== 0) { free(F.d(B_ + 4)); F.w(B_ + 4, 0); }
        F.w(B_ + 8, 0); F.w(B_ + 0xc, 0);
        if (F.d(G + 4) !== 0) { free(F.d(G + 4)); F.w(G + 4, 0); }
        F.b(G + 8, 0);
        const how = m.u8(u32(g));
        if (how === 1) no(0x00820ebc);
        if (how === 2) no(0x00820f1e);
        if (how === 3) F.w(0x20, c.A(0x0081fc00, t, F.at(A), m.u32(u32(g + 0x1c)), F.at(B_)));
        if (F.sw(0x20) < 4) { h('1208'); continue; }
        r.edi = g;
        if (how !== 3) no(0x00820f80);
        F.b(0x13, 1);
        r.ebx = where;
        F.b(0x14, 0);
        if (F.sb(0x13) > 0) F.w(0x3c, own);
        for (let j = 0; j < F.sb(0x13); r.edi = g, F.b(0x14, ++j)) {
          let x;
          if (j < size()) { h('0fca'); x = r.edi = c.X(own, 0x24, F.d(0x14)); }   // untested
          else {
            const p = c.A(0x0071d440, null, 0x138);
            F.w(0x48, p);
            F.b(0x80, 4);
            if (p === 0) no(0x00821027);
            const of = m.u32(u32(plan + 0xc)), v = id();
            x = r.edi = c.A(0x008b9bb0, p, v, of, F.d(0x8c));
            F.b(0x80, 2);
            m.w32(u32(x + 8), c.X(m.u32(m.u32(DB_COMPS)), 4, x));
            c.X(own, 0xc, x, F.d(0x14), 1);
          }
          const buf = r.ebp = F.d(G + 4), bytes = r.esi = u32(4 * i8(F.ub(G + 8) + 1));
          F.w(G + 4, again(c, R, buf, bytes, 0x00821071));
          m.w32(u32(F.d(G + 4) + 4 * F.sb(G + 8)), x);
          F.b(G + 8, F.ub(G + 8) + 1);
          c.A(0x008b9cb0, x, g);
          c.X(u32(over() + 0x11c), 4, x);
          m.w32(u32(x + 0x11c), over());
        }
        c.A(0x0081fc80, t, over(), F.d(0x30), F.d(0x2c), F.d(0x28), F.d(0x24));
        c.A(0x008bafe0, over(), F.at(B_), 0, F.at(G));
        r.ebx = lo(r.ebx, 0);
        F.b(0x14, 0);
        if (F.sb(0x13) > 0) { r.ebp = now; r.edi = own; }
        for (let j = 0; j < F.sb(0x13); r.ebx = lo(r.ebx, ++j), F.b(0x14, j)) {
          const x = r.esi = c.X(own, 0x24, F.d(0x14));
          c.X(x, 0x144);
          const d = c.A(0x004357a0, now), y = m.u16(u32(d + 6)), ty = m.u16(YEAR);
          if (y > ty || (y === ty && m.i16(u32(d + 4)) > m.i16(DAY))) {
            F.w(0x3c, m.u32(x));
            c.X(x, 0x140, c.A(0x004357a0, now));
          } else { h('1193'); c.X(x, 0x140, 0x00d54f98); }                    // untested
          c.X(x, 0x78, 0);
        }
        r.edi = g;
        r.ebx = lo(r.ebx, F.ub(0x13));
        F.b(0x14, F.ub(0x13));
        for (let j = F.sb(0x13); j < size(); r.ebx = lo(r.ebx, ++j), F.b(0x14, j)) {
          h('11cc');                                                          // untested
          r.esi = own;
          c.X(c.X(own, 0x24, F.d(0x14)), 0x118, 0xfffffffd);
        }
      }
      r.esi = m.u32(FREEP); r.edi = 0;
      F.w(G, 0x00c2914c);
      if (F.d(G + 4) !== 0) { free(F.d(G + 4)); F.w(G + 4, 0); }
      F.b(G + 8, 0);
      F.w(B_, 0x00c0d1e4);
      if (F.d(B_ + 4) !== 0) { free(F.d(B_ + 4)); F.w(B_ + 4, 0); }
      F.w(B_ + 8, 0); F.w(B_ + 0xc, 0); F.w(B_, 0x00c0c954);
      F.w(A, 0x00afbe98);
      if (F.d(A + 4) !== 0) { free(F.d(A + 4)); F.w(A + 4, 0); }
      F.w(A + 8, 0); F.w(A + 0xc, 0); F.w(A, 0x00ab5ffc);
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT, setExe, fixedNumbers: numbers };
  if (node) module.exports = api;
  else root.CMGameNewN12 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
