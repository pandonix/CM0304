// W2-S07: stops of save 2007-205's own week (days 205 to 212, run by our
// code alone with tools/game-oracle/w2b_chain.js), ported from cm0304.exe
// 4.1.5 by the disassembly (docs/game-day.md, section 59): the numbers of a
// squad on a set day, the board's word to the press after bad results, a
// knock-out stage made and drawn on its day.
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

  // the branches taken (labels; read by src/test/game-day-s07.test.js)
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
  // the same called at esp, returning to ra, with what it leaves below: the
  // return address, its saved ebp, and in its frame (aligned to 16) the
  // number as a float (+0x18), the nearest whole number (+0x10, 8 bytes) and,
  // when that is not 0, the difference as a float (+0). 00609ae0 later copies
  // three of those bytes into its table 00d516e0
  function ftolAt(R, esp, ra, x) {
    const m = R.m, F = u32((esp - 0x28) & ~0xf);
    m.w32(u32(esp - 4), ra);
    saveReg(R, u32(esp - 8), 'ebp');
    if (Number.isFinite(x) && Math.abs(x) < 4503599627370496) {
      const f = Math.floor(x), d = x - f, n = d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
      const big = BigInt(n);
      wf32(m, u32(F + 0x18), x);
      m.w32(u32(F + 0x10), Number(BigInt.asUintN(32, big)));
      m.w32(u32(F + 0x14), Number(BigInt.asUintN(32, big >> 32n)));
      if (n !== 0) wf32(m, F, x - n);
    }
    return ftol(x);
  }

  const NEW = 0x009740c0, FREE = 0x00a3ff52, ALLOC = 0x00a401f0, QSORT = 0x00a4010e, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc;
  const STR_VT = 0x00adb57c, PART = 0x009824d0, RNG = 0x00eee510;
  const RAND = 0x00982790, DAYS = 0x00975770;
  // a call's arguments with zeros after them
  const zeros = n => new Array(n).fill(0);
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  const NONE = 0xffffffff;

  const DELETE = 0x009740b0, PEOPLE = 0x00d54efc, HOLD_CLUB = 0x004027d0, CLUBS = 0x00d54ec8;
  const CLUBS2 = 0x00d54edc;
  const no8 = r => lo(r, 0);
  // the object of a number in a two-list container (the first numbers in the
  // second list); r.eax is 0 when there is none
  function byId(c, m, all, id) {
    const L = m.u32(all);
    if (i32(id) < m.i32(u32(L + 0x14))) { h('id:low'); return c.X(u32(L + 0xc), 0x24, id); }
    const l = m.u32(L);
    return i32(id) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : (c.r.eax = 0);
  }

  const HEAP = 0x00eecc70, REALLOC = 0x00401050;
  const HOLD = 0x0074f5b0, HIS = 0x0074d2e0, CHIEF = 0x0074d2f0, NEWS = 0x00d0d30e;

  // ---- squad numbers on a set day ----------------------------------------------------

  // 007dd150 (thiscall on the squad numbers; an entry of the list of set
  // days; ret 4): the competition's (vf +0x114) clubs, last first; one no
  // manager of his own leaves out (+0x20) gets its numbers (007dc310), or
  // its manager is asked for them (a message, 0064fd50)
  def(0x007dd150, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), MSG = u32(S + 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a7b918);
    try {
      save(R, E - 0x34, 'ebx', 'ebp');
      const r = regs(R, { ebx: t }), c = caller(R, E - 0x3c, r);
      const l = c.X(m.u32(u32(x)), 0x114);
      r.ebp = 0;
      if (l === 0) { h('d26e'); return; }                                   // untested
      save(R, E - 0x3c, 'edi');
      let i = r.edi = u32(m.u16(u32(l + 0x20)) - 1);
      m.w32(u32(E + 4), i);
      if (i16(i) <= -1) { h('d26d'); return; }                              // untested
      save(R, E - 0x40, 'esi');
      c.esp = S;
      const L = u32(l + 0x18);
      m.w32(u32(S + 0x10), L);
      do {
        const team = r.esi = m.u32(c.X(L, 0x24, i));
        if (team !== 0 && m.u32(u32(team + 0x20)) === 0) {
          if (c.a(0x0074ecf0, team, 0) !== 0) {
            h('d1d7');
            const news = r.edi = c.A(PART, null, m.u8(NEWS));
            c.A(0x007db5a0, t, team);
            c.A(0x0074b770, MSG);
            m.w32(MSG, 0x00bf9794);
            m.w32(u32(MSG + 4), 0x00bf9788);
            m.w32(u32(MSG + 0x20), 0);
            m.w32(u32(E - 4), 0);
            c.A(0x0054f6a0, MSG, team);
            c.A(0x0064fd50, news, MSG, team, 0);
            r.edi = m.u32(u32(E + 4));
            m.w32(u32(E - 4), NONE);
            m.w32(u32(MSG + 0xc), DATE_VT);
            m.w32(u32(MSG + 4), 0x00ab5e84);
            m.w32(MSG, 0x00ab534c);
          } else { h('d250'); c.A(0x007dc310, t, team, 1, 0, NONE); }
        }
        i = r.edi = u32(r.edi - 1);
        m.w32(u32(E + 4), i);
      } while (i16(i) > -1);
    } finally { done(); }
  });
  // 0054f6a0 (thiscall on the message; a team; ret 4)
  def(0x0054f6a0, 1, 'u32', (R, t, team) => {
    const m = R.m;
    t = u32(t);
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w32(u32(t + 0x20), team);
    m.w8(u32(t + 0x1c), 0xfe);
    m.w8(u32(t + 0x1d), 2);
    return u32(team);
  });
  // 007db5a0 (thiscall; a team; ret 4): the numbers its men have (vf +0x78)
  // turned into wishes (0xfe less the number, vf +0x7c)
  def(0x007db5a0, 1, 'none', (R, t, team) => {
    const m = R.m, E = R.sp, N = u32(E - 4);
    team = u32(team);
    m.w32(N, t);
    save(R, E - 4, 'ebx', 'edi');
    const k = m.u32(u32(team + 0x1c));
    const r = regs(R, { edi: team });
    r.ebx = lo(r.ebx, 0);
    m.w8(N, 0);
    if (m.i8(u32(k + 0x60)) <= 0) return;                                   // untested
    save(R, E - 0xc, 'ebp', 'esi');
    const c = caller(R, E - 0x14, r);
    const cnt = () => m.i8(u32(m.u32(u32(team + 0x1c)) + 0x60));
    let i = 0;
    do {
      let l = 0;
      if (i < cnt()) l = c.X(u32(m.u32(u32(team + 0x1c)) + 0x58), 0x24, m.u32(N));
      m.w32(u32(E + 4), l);
      r.ebp = 0;
      if (m.i16(u32(l + 0x64)) > 0) {
        const L = r.ebx = u32(l + 0x5c);
        for (let j = 0; i16(j) < m.i16(u32(m.u32(u32(E + 4)) + 0x64)); r.ebp = ++j) {
          const p = r.esi = c.X(L, 0x24, j);
          if (c.x(vb(m, p, 4), 0x144) !== 0) { h('b62f'); continue; }
          const n = i8(c.x(p, 0x78, team, 1));
          if (n > -1) { h('b620'); c.X(p, 0x7c, team, (0xfe - n) & 0xff); }
        }
        r.ebx = m.u32(N);
      }
      r.ebx = lo(r.ebx, ++i);
      m.w8(N, i);
    } while (i < cnt());
  });

  // ---- the board and the press after bad results ----------------------------------------------

  // 006500c0 (thiscall on the news; a message, a club, how far it is
  // spread; ret 0xc): told by the club's first team (00650040)
  def(0x006500c0, 3, 'u32', (R, t, msg, club, far) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: u32(t), eax: club }));
    const n = club !== 0 ? m.i8(u32(club + 0x60)) : 0;
    if (n === 0) { h('00f8'); return lo(c.r.eax, 0); }                      // untested
    const first = n > 0 ? c.X(u32(club + 0x58), 0x24, 0) : (c.r.eax = 0);
    return c.A(0x00650040, t, msg, first, far);
  });
  // 00650040 (thiscall; a message, a team, how far; ret 0xc): to the team
  // (0064fd50), and to every one of the persons in play (+0xc) who minds
  // the team (006498e0) enough
  def(0x00650040, 3, 'u32', (R, t, msg, team, far) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10), ANY = u32(E - 1);
    t = u32(t); msg = u32(msg); team = u32(team);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebx: team, edi: t }), c = caller(R, S, r);
    m.w8(ANY, 0);
    c.A(0x0064fd50, t, msg, team, 0);
    r.ebp = 0;
    if (team !== 0) {
      save(R, S, 'esi');
      c.esp = u32(S - 4);
      for (let i = 0; ; r.ebp = ++i) {
        const l = m.u32(u32(t + 0xc));
        r.eax = l;
        if (i16(i) >= m.i16(u32(l + 0x10))) break;
        const who = r.esi = c.X(u32(l + 8), 0x24, i);
        const n = i8(c.A(0x006498e0, t, who, team) + (far & 0xff) - 0xa);
        m.w8(u32(E + 8), n);
        if (n > 0) { h('0092'); c.A(0x0064f8d0, t, msg, who, m.u32(u32(E + 8)), 0); m.w8(ANY, 1); }
      }
    }
    return lo(r.eax, m.u8(ANY));
  });
  // 006498e0 (a person in play, a team; ret 8): how much news of the team
  // means to him, 0 to 10: his own team or country's 10; one of his
  // division by its standing; the rest by its standing, how he likes it,
  // and its nation
  def(0x006498e0, 2, 'u32', (R, t, who, team) => {
    const m = R.m, E = R.sp;
    who = u32(who); team = u32(team);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: team }), c = caller(R, E - 0x10, r);
    const known = m.u16(u32(team + 0x48));
    r.ebx = lo16(r.ebx, known);
    const nat = () => c.A(CHIEF, team), his = k => c.X(vb(m, who, 4), k);
    let v;
    const n0 = nat();
    r.esi = who;
    if (n0 !== 0) {
      const w = m.i8(u32(nat() + 0xa7)), n = i16(known), most = Math.max(w, 5), v4 = vb(m, who, 4);
      m.w8(u32(E + 8), most);
      r.ebx = m.u32(v4); r.ebp = v4;
      m.w32(u32(E + 4), n);
      v = Math.imul(i8(c.X(v4, 0x1b0, c.A(HIS, team))), 0x32) + Math.imul(div(n, 0x28), most) + div(n, 2) | 0;
      r.ebp = u32(v);
      r.ebx = m.u32(v4);
      v = v - Math.imul(i8(c.X(v4, 0x1ac, c.A(HIS, team))), 0x32) | 0;
    } else { h('999b'); v = div(i16(known), 2); }                           // untested
    r.ebp = u32(v);
    const ten = () => { h('9a0d'); return lo(r.eax, 0xa); };
    if (his(0x90) !== 0 && m.u32(u32(his(0x90) + 0x1c)) === m.u32(u32(team + 0x1c))) return ten();
    if (his(0x84) !== 0 && m.u32(u32(his(0x84) + 0x1c)) === m.u32(u32(team + 0x1c))) return ten();
    if (m.u32(u32(team + 0x20)) !== 0) { h('9a1d'); return lo(m.u32(u32(team + 0x20)), 0); }   // untested
    const near = least => {
      h('9aec:' + least);
      const k = div(m.i16(u32(team + 0x48)), 0x3e8);
      return u32(k >= least ? k : least);
    };
    if (m.u8(u32(team + 0x24)) === 1) {
      const x = r.ebx = his(0x60);
      if (nat() === x) return near(7);
    }
    if (m.u32(u32(team + 0x30)) !== 0 && his(0x90) !== 0 && m.u32(u32(his(0x90) + 0x30)) === m.u32(u32(team + 0x30))) return near(7);
    if (nat() !== 0 && his(0x90) !== 0) {
      const x = r.ebx = c.A(CHIEF, his(0x90));
      if (nat() === x) {
        const lg = m.u32(u32(team + 0x30));
        return near(lg !== 0 && c.x(lg, 0x60) === 0 ? 7 : 4);
      }
    }
    if (nat() !== 0 && his(0x60) !== 0) {
      const x = r.esi = m.u32(u32(his(0x60) + 0x88));
      if (m.u32(u32(nat() + 0x88)) !== x) {
        const far = m.u32(u32(nat() + 0x88)) !== 0 && c.X(m.u32(u32(nat() + 0x88)), 8) === 3;
        h('9b86:' + far);
        v = v - (far ? 0x1f4 : 0x7d0) | 0;
        r.ebp = u32(v);
      }
    }
    if (i16(v) > 0x2328) { h('9bc3'); return lo(r.eax, 7); }                // untested
    return u32(Math.max(div(i16(v), 0x3e8) - 5, 0));
  });

  // the message at MSG with its vtables, two dwords and a byte
  const blank = (c, m, MSG, v0, v4) => {
    c.A(0x0074b770, MSG);
    m.w32(MSG, v0); m.w32(u32(MSG + 4), v4);
    m.w32(u32(MSG + 0x20), 0); m.w32(u32(MSG + 0x24), 0); m.w8(u32(MSG + 0x28), 0);
  };
  // 006132d0 (thiscall on the boards; a club, its manager; ret 8): the
  // board backs him, once (+0x32), and says so
  def(0x006132d0, 2, 'none', (R, t, club, who) => {
    const m = R.m, E = R.sp, MSG = u32(E - 0x40);
    t = u32(t); club = u32(club); who = u32(who);
    const done = seh(R, E, 0x00a67998);
    try {
      save(R, E - 0x40, 'ebx', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, E - 0x4c, r);
      blank(c, m, MSG, 0x00bf3b2c, 0x00bf3b20);
      r.ebx = 0; r.edi = club;
      m.w32(u32(E - 4), 0);
      if (club === 0) return;                                               // untested
      save(R, E - 0x4c, 'ebp');
      c.esp = u32(E - 0x50);
      r.ebp = who;
      if (who === 0) { h('3389'); return; }                                 // untested
      const id = m.i32(u32(club + 8)), l = m.u32(u32(t + 8));
      if (id < 0 || id > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8)) || l === 0) return;
      const mind = u32(Math.imul(id, 0x44) + l);
      if (mind === 0 || m.u8(u32(mind + 0x32)) !== 0) return;
      h('334f');
      c.A(0x00421550, mind);
      const news = r.esi = c.A(PART, null, m.u8(NEWS));
      if (news === 0) return;                                               // untested
      c.A(0x0055f130, MSG, club, who, 0, 0, 0);
      c.A(0x006500c0, news, MSG, club, 6);
    } finally { done(); }
  });
  def(0x00421550, 0, 'none', (R, t) => R.m.w8(u32(t + 0x32), 1));
  def(0x0055f130, 5, 'u32', (R, t, a, b, d, e, f) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x20), a); m.w32(u32(t + 0x24), b); m.w8(u32(t + 0x28), d); m.w32(u32(t + 0x2c), e); m.w32(u32(t + 0x30), f);
    return u32(f);
  });
  // 00614160 (thiscall on the boards; a club, its manager; ret 8): the
  // board will not say it is content with him (006133a0: 1 to 3)
  def(0x00614160, 2, 'none', (R, t, club, who) => {
    const m = R.m, E = R.sp, MSG = u32(E - 0x3c);
    t = u32(t); club = u32(club); who = u32(who);
    const done = seh(R, E, 0x00a679f8);
    try {
      save(R, E - 0x40, 'ebx', 'esi');
      m.w32(u32(E - 0x40), t);
      const r = regs(R, {}), c = caller(R, E - 0x48, r);
      blank(c, m, MSG, 0x00bf3abc, 0x00bf3aac);
      r.ebx = 0; r.esi = club;
      m.w32(u32(E - 4), 0);
      if (club === 0) return;                                               // untested
      save(R, E - 0x48, 'ebp');
      r.ebp = who;
      if (who === 0) { h('41ff'); return; }                                 // untested
      save(R, E - 0x4c, 'edi');
      c.esp = u32(E - 0x50);
      const news = r.edi = c.A(PART, null, m.u8(NEWS));
      if (news === 0) return;                                               // untested
      h('41d1');
      m.w8(u32(E + 4), c.A(0x006133a0, t, club));
      c.A(0x0055ead0, MSG, club, who, m.u32(u32(E + 4)));
      c.A(0x006500c0, news, MSG, club, 6);
    } finally { done(); }
  });
  def(0x006133a0, 1, 'u8', (R, t, club) => {
    const m = R.m, id = club ? m.i32(u32(u32(club) + 8)) : -1, l = m.u32(u32(t + 8));
    if (id < 0 || id > m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8)) || l === 0) return 3;
    const x = u32(Math.imul(id, 0x44) + l);
    if (x === 0) return 3;                                                  // untested
    const now = m.i16(u32(x + 0x18)), was = m.i16(u32(x + 8));
    if (now > was) return 3;
    if (now < was) return now >= 0xdac ? 3 : 1;
    h('33e3');                                                              // untested
    return caller(R, R.sp, regs(R, {})).A(RAND, RNG, 0x19) !== 0 ? 3 : 2;
  });
  def(0x0055ead0, 3, 'u32', (R, t, club, who, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    if (u32(club) !== 0) m.w32(u32(t + 0x20), club);
    if (who !== 0) m.w32(u32(t + 0x24), who);
    m.w8(u32(t + 0x28), k);
    r.edi = m.u32(0x00d54f9c);
    const v = u32(c.X(who, 8) + i16(r.edi));
    m.w32(u32(t + 0x2c), v);
    return v;
  });
  // 00611920 (the message of a manager in danger), 0055f2d0 (filled in: a
  // club, its manager, a kind, another; ret 0x10)
  def(0x00611920, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    caller(R, R.sp - 4, regs(R, { esi: t })).A(0x0074b770, t);
    for (const k of [0x20, 0x24, 0x28]) m.w32(u32(t + k), 0);
    m.w16(u32(t + 0x2c), 0);
    m.w32(t, 0x00bf3b9c); m.w32(u32(t + 4), 0x00bf3b90);
    return t;
  });
  def(0x0055f2d0, 4, 'u32', (R, t, club, who, kind, other) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x20), club); m.w32(u32(t + 0x24), who); m.w32(u32(t + 0x28), other); m.w8(u32(t + 0x2c), kind);
    return u32(other);
  });

  // ---- a knock-out stage made on its day ----------------------------------------------------

  const VEC = 0x00af7590, VEC_BASE = 0x00af2bc0;
  // a list of pointers on the frame (vtable, data, count, room): added to
  function push(c, m, L, x) {
    const n = m.u16(u32(L + 8));
    let room = m.u16(u32(L + 0xc));
    if (n === room) {
      room = (room + 0x1e) & 0xffff;
      m.w16(u32(L + 0xc), room);
      m.w32(u32(L + 4), c.A(REALLOC, HEAP, m.u32(u32(L + 4)), 4 * i16(room)));
    }
    m.w32(u32(m.u32(u32(L + 4)) + 4 * i16(n)), x);
    m.w16(u32(L + 8), n + 1);
  }
  function drop(c, m, L) {
    m.w32(L, VEC);
    if (m.u32(u32(L + 4)) !== 0) { c.A(FREE, null, m.u32(u32(L + 4))); m.w32(u32(L + 4), 0); }
    m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0);
    m.w32(L, VEC_BASE);
  }

  // 008a3ad0 (thiscall on the competition; a stage over; ret 4): after the
  // first, 008a57a0
  def(0x008a3ad0, 1, 'none', (R, t, stage) => {
    if (R.m.u8(u32(stage + 8)) !== 0) { h('3ae0'); return; }
    caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x008a57a0, t);
  });
  // 008a57a0 (thiscall on the competition): the sides that are through from
  // its first stage (kind 0x11; 0081ada0) put in the order of the pairs (0
  // 3, 2 1, 4 7, 6 5), a knock-out stage made of them (00815cd0) and added
  def(0x008a57a0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c), L = u32(S + 0x20), Q = u32(S + 0x30), W = u32(S + 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a855c3);
    try {
      save(R, E - 0x3c, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: VEC, edi: 0 }), c = caller(R, S, r);
      const st = k => m.w8(u32(E - 4), k);
      const empty = l => { m.w32(u32(l + 4), 0); m.w16(u32(l + 8), 0); m.w32(l, VEC); m.w16(u32(l + 0xc), 0); };
      empty(L);
      m.w32(u32(E - 4), 0);
      empty(Q);
      st(1);
      const first = c.A(0x007b60b0, t, 0);
      m.w32(W, 0x00c267d8); m.w32(u32(W + 4), 0x11); m.w32(u32(W + 8), NONE);
      st(2);
      c.A(0x0081ada0, first, W, Q, NONE);
      st(1);
      for (const k of [0, 3, 2, 1, 4, 7, 6, 5]) { const x = r.esi = c.X(Q, 0x24, k); push(c, m, L, x); }
      const o = c.A(NEW, null, 0x30);
      m.w32(u32(S + 0x10), o);
      st(3);
      const s = o !== 0 ? c.A(0x00815cd0, o, 1, L, 0, 0) : 0;
      st(1);
      c.A(0x007b5cb0, t, s, 1);
      r.esi = m.u32(0x00ab51dc);
      drop(c, m, Q);
      r.ebx = VEC_BASE;
      drop(c, m, L);
    } finally { done(); }
  });
  // 0081ada0 (thiscall on a group stage; a place's kind, a list, which or
  // -1; ret 0xc): 007ebf20 of each of its groups; ax: how many
  def(0x0081ada0, 3, 'u32', (R, t, kind, out, which) => {
    const m = R.m, E = R.sp, N = u32(E - 4);
    t = u32(t);
    m.w32(N, t);
    save(R, E - 4, 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebp: 0, edi: t });
    r.ebx = lo(r.ebx, 0);
    m.w8(N, 0);
    let n = 0;
    if (m.i8(u32(t + 0x30)) > 0) {
      save(R, E - 0x10, 'esi');
      const c = caller(R, E - 0x14, r);
      r.esi = u32(t + 0x28);
      let i = 0;
      do {
        n = u32(n + c.A(0x007ebf20, c.X(u32(t + 0x28), 0x24, m.u32(N)), kind, out, which));
        r.ebp = n;
        r.ebx = lo(r.ebx, ++i);
        m.w8(N, i);
      } while (i < m.i8(u32(t + 0x30)));
    }
    return lo16(r.eax, n);
  });
  def(0x008b5ee0, 1, 'u32', (R, t, x) => (R.m.u32(u32(t + 4)) === R.m.u32(u32(x + 4)) && R.m.u32(u32(t + 8)) === R.m.u32(u32(x + 8)) ? 1 : 0));
  // 007ebf20 (thiscall on a table; a place's kind, a list, which of them or
  // -1; ret 0xc): the teams on the places its rules (+0x24) give that
  // meaning, added to the list; ax: how many
  def(0x007ebf20, 3, 'u32', (R, t, kind, out, which) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), IX = u32(E - 4), CNT = u32(E - 8), NTH = u32(E - 9);
    t = u32(t); out = u32(out); which &= 0xff;
    save(R, E - 0xc, 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebp: t, esi: 0 }), c = caller(R, S, r);
    let nth = 0xff;
    r.ebx = lo(r.ebx, nth);
    m.w32(CNT, 0);
    m.w8(NTH, nth);
    const rules = () => m.u32(u32(t + 0x24));
    if ((m.u8(u32(rules() + 0xd)) & 1) !== 0) c.A(0x007e9ea0, t);
    m.w8(IX, 0);
    const add = team => { c.X(out, 4, team); m.w32(CNT, m.u32(CNT) + 1); };
    const any = m.u8(0x00d54f74) !== 0;
    if (m.i8(u32(rules() + 0x60)) > 0) {
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      let i = 0;
      do {
        const e = r.esi = c.X(u32(rules() + 0x58), 0x24, m.u32(IX));
        const way = c.x(e, 0xc) === 3 || c.x(e, 0xc) === 4 ? 3 : c.x(e, 0xc) === 5 ? 5 : 0;
        if (way !== 0 && c.a(0x008b5ee0, u32(e + 8), kind) !== 0) {
          if (way === 5) {
            // the places from +4 to +5
            h('bfb2');
            let k = m.i8(u32(e + 4));
            if (k <= m.i8(u32(e + 5))) {
              do {
                r.edi = u32(k);
                nth = (nth + 1) & 0xff;
                r.ebx = lo(r.ebx, nth);
                if (which === 0xff || which === nth) add(any ? m.u32(u32(m.u32(u32(t + 0x1c)) + 72 * k)) : 0);
                k++;
              } while (k <= m.i8(u32(e + 5)));
              m.w8(NTH, nth);
            }
          } else {
            h('c023');
            const its = c.x(e, 0x14);
            r.ebx = lo(r.ebx, its);
            for (let k = 0; k < m.i8(u32(rules() + 0xb)); k++) {
              r.edi = k;
              const l = u32(m.u32(u32(t + 0x1c)) + 72 * k);
              if (m.u8(u32(l + 0x40)) !== m.u8(u32(e + 4))) continue;
              nth = (nth + 1) & 0xff;
              m.w8(NTH, nth);
              if ((its === 0xff || its === nth) && (which === 0xff || which === nth)) add(any ? m.u32(l) : 0);
            }
            r.ebx = lo(r.ebx, nth);
          }
        }
        m.w8(IX, ++i);
      } while (i < m.i8(u32(rules() + 0x60)));
      return lo16(rules(), m.u16(CNT));
    }
    h('c0cb');                                                              // untested
    return lo16(rules(), 0);
  });

  // 00815cd0 (thiscall, a constructor; the number, the teams, their pairs of
  // bytes or 0, a flag; ret 0x10): a knock-out stage (0x30 bytes)
  def(0x00815cd0, 4, 'u32', (R, t, k, teams, pairs, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7e288);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi');
      const c = caller(R, E - 0x14, regs(R, { esi: t }));
      c.A(0x007f16b0, t, k, 0);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00c215e4);
      c.A(0x00810010, t, teams, pairs, flag);
      m.w8(u32(t + 0x2c), 0);
      return t;
    } finally { done(); }
  });
  // 00810010 (thiscall on a stage; the teams, their pairs or 0, a flag; ret
  // 0xc): its entries (+0x20, 8 bytes each: the team, two bytes, -1)
  def(0x00810010, 3, 'none', (R, t, teams, pairs, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), SEEDED = u32(S + 0x13);
    t = u32(t); pairs = u32(pairs);
    save(R, E - 0x10, 'ebx', 'ebp', 'esi', 'edi');
    const n = m.u16(u32(u32(teams) + 8));
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    m.w8(SEEDED, 0);
    m.w16(u32(t + 0x24), n);
    m.w32(u32(t + 0x20), c.A(NEW, null, u32(i16(n) * 8)));
    // (dead bytes that 00804b60's fixtures copy: new's own call of malloc, and
    // the return address below)
    m.w32(u32(S - 0x18), 0x009740d3); m.w32(u32(S - 0x14), u32(i16(n) * 8));
    saveReg(R, u32(S - 0x10), 'edi');
    m.w32(u32(S - 0xc), t);
    r.ebp = 0;
    const cnt = () => m.i16(u32(t + 0x24)), at0 = i => u32(m.u32(u32(t + 0x20)) + 8 * i);
    if (cnt() > 0) {
      r.ebx = pairs;
      for (let i = 0; i < cnt(); r.ebp = ++i) {
        r.edi = i;
        const x = c.X(teams, 0x24, i);
        c.ra(0x0081005d, 1);
        m.w32(at0(i), x);
        const a = pairs !== 0 ? m.u8(u32(pairs + 2 * i)) : 0, b = pairs !== 0 ? m.u8(u32(pairs + 2 * i + 1)) : 0;
        m.w8(u32(at0(i) + 4), a);
        m.w8(u32(at0(i) + 5), b);
        if (b !== 0) m.w8(SEEDED, 1);
        m.w8(u32(at0(i) + 6), 0xff);
      }
      if (m.u8(SEEDED) !== 0) { h('00b5'); c.A(QSORT, null, m.u32(u32(t + 0x20)), cnt(), 8, 0x0080fb60); }   // untested
    }
    if ((flag & 0xff) !== 0) no(0x008100da);
  });
  // 0080fb60 (a comparator): by the byte +5
  def(0x0080fb60, 2, 'u32', (R, _, a, b) => u32(R.m.i8(u32(a + 5)) - R.m.i8(u32(b + 5))));

  // 007b5cb0 (thiscall on a competition; a stage, a flag; ret 8): the stage
  // put into its list (+0x70): with the flag before the first that is
  // waiting (vf +0x48; those from there on count one up), else at its own
  // number; then the stage's vf +0x5c
  def(0x007b5cb0, 2, 'u32', (R, t, stage, flag) => {
    const m = R.m, E = R.sp, WHERE = u32(E - 4), IX = u32(E + 8);
    t = u32(t); stage = u32(stage);
    m.w32(WHERE, t);
    save(R, E - 4, 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: stage, edi: t }), c = caller(R, E - 0x10, r);
    const L = u32(t + 0x70), cnt = () => m.u8(u32(t + 0x78));
    m.w8(WHERE, 0xff);
    m.w32(u32(stage + 0x18), t);
    // the return address stays below: a later rule's frame copies it (008176b0)
    const end = ra => { m.w32(u32(E - 0x14), ra); return lo(c.X(stage, 0x5c), 1); };
    if ((flag & 0xff) !== 0) {
      if (c.x(stage, 0x48) !== 0) {
        h('5d72');                                                          // untested
        m.w8(u32(stage + 8), cnt());
        c.X(L, 4, stage);
        return end(0x007b5d8a);
      }
      m.w8(IX, 0);
      if (i8(cnt()) > 0) {
        r.esi = L;
        save(R, E - 0x10, 'ebx');
        c.esp = u32(E - 0x14);
        let i = 0;
        do {
          const k = r.ebx = m.u32(IX);
          if (c.X(L, 0x24, k) !== 0 && c.x(c.X(L, 0x24, k), 0x48) !== 0) {
            h('5d13');                                                      // untested
            if (m.u8(WHERE) === 0xff) m.w8(WHERE, i);
            const N = u32(c.X(L, 0x24, k) + 8);
            m.w8(N, m.u8(N) + 1);
          }
          m.w8(IX, ++i);
        } while (i < i8(cnt()));
        r.ebx = R.regs && R.regs.ebx;
        c.esp = u32(E - 0x10);
      }
      if (m.u8(WHERE) === 0xff) m.w8(WHERE, cnt());
      c.X(L, 8, stage, m.u32(WHERE));
      return end(0x007b5d69);
    }
    h('5d93');                                                              // untested
    const own = m.u8(u32(stage + 8));
    if (i8(own) < i8(cnt())) {
      m.w8(IX, own);
      r.esi = L;
      if (c.X(L, 0x24, m.u32(IX)) !== 0) { c.X(L, 8, stage, own); return end(0x007b5dc9); }
    }
    c.X(L, 0xc, stage, own, 1);
    return end(0x007b5dec);
  });
  // 00815e00 (vf +0x5c of a knock-out stage): its rounds made by the
  // competition's rules (vf +0x80), the draw (008131a0), the prize of the
  // final (00811460); then vf +0x64
  def(0x00815e00, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r), RS = u32(t + 0x1c);
    m.w8(0x00d557a1, 1);
    const y = c.X(t, 0x34);
    m.w32(RS, c.X(y, 0x80, m.u8(u32(t + 8)), u32(t + 0x24)));
    m.w8(0x00d557a1, 0);
    const l = () => u32(m.u32(RS) + 0xc);
    if (m.u8(u32(m.u32(RS) + 0x14)) !== 0 && c.X(l(), 0x24, 0) !== 0 && m.u8(u32(c.X(l(), 0x24, 0) + 0x4f)) === 0xff) {
      h('5e5a');
      c.A(0x00811670, m.u32(RS), 0, 0);
    }
    c.A(0x008131a0, t);
    c.A(0x00811460, t);
    r.esi = R.regs && R.regs.esi;
    c.esp = u32(E + 4);
    return c.X(t, 0x64);
  });
  // 00811460 (thiscall on the stage): the prize of its last round (+0x40)
  // when nothing gives it one, by how many sides the competition has
  def(0x00811460, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    if (m.u8(u32(c.X(t, 0x34) + 0xd4)) !== 1) { h('1524'); return; }
    if (m.u8(u32(c.X(t, 0x34) + 0x8d)) === 5) return;
    if (c.x(c.X(t, 0x34), 0x58) !== 0) return;
    const s = m.u32(u32(t + 0x1c)), n = m.u8(u32(s + 0x14));
    if (n === 0) return;                                                    // untested
    const x = c.X(u32(s + 0xc), 0x24, (n - 1) & 0xff);
    if (m.u8(u32(x + 0x4f)) !== 0 && m.u8(u32(x + 0x50)) !== 1) return;
    if (m.i32(u32(x + 0x40)) > 0 || m.i32(u32(x + 0x48)) > 0) return;
    const k = m.i16(u32(m.u32(u32(t + 0x18)) + 0x60));
    h('14d7');
    m.w32(u32(x + 0x40), k >= 0x10 ? 0xf4240 : k >= 0xc ? 0x7a120 : k >= 8 ? 0x186a0 : k >= 4 ? 0x7530 : 0x2710);
  });

  // 008131a0 (thiscall on a knock-out stage): the draw. Every round k has
  // its ties (+0x28: 0x46 bytes each; the two sides of a tie as {round +2 /
  // +0xa, tie +4 / +0xc} or the entry's number +0 / +8; +0x14, +6 for each
  // of the two ways out: the tie it leads to, its side, its round). For the
  // winners, then the losers, of each round: its ties in an order by chance
  // put into the ties of the round they go to; the rules' fixed ones (+0x30)
  // first. Then the entries, in turn, into the places left.
  def(0x008131a0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    t = u32(t);
    const done = seh(R, E, 0x00a7e1d8);
    const at0 = k => u32(S + k), d = k => m.u32(at0(k)), w = (k, v) => m.w32(at0(k), v), b = k => m.u8(at0(k)), wb = (k, v) => m.w8(at0(k), v);
    const wd = (k, v) => m.w16(at0(k), v), hw = k => m.u16(at0(k));
    const u16 = v => v & 0xffff, T = 0x46;
    try {
      save(R, E - 0x30, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      const rounds = () => i8(c.X(t, 0x70, 0));
      const part = () => m.u32(u32(t + 0x1c));
      const round = k => c.X(u32(part() + 0xc), 0x24, k);
      const rnd = n => c.A(RAND, RNG, u32(n));
      const ties = k => m.u32(u32(m.u32(u32(t + 0x28)) + 4 * i8(k)));       // round k's
      const tie = (k, i) => u32(ties(k) + Math.imul(i16(i), T));
      const none = a => m.u16(u32(a)) === 0xffff;
      const flags = x => m.u8(u32(x + 0x20)), size = x => m.i16(u32(x + 0x28));
      const bl = v => { r.ebx = lo(r.ebx, v); };

      w(0x30, 0);
      m.w32(u32(t + 0x28), c.A(NEW, null, u32(4 * rounds())));
      bl(0);
      wb(0x2c, 0);
      if (rounds() > 0) {
        let k = 0;
        do {
          const n = size(round(d(0x2c)));
          r.edi = u32(n);
          const l = c.A(NEW, null, u32(Math.imul(n, T)));
          r.ebp = l;
          if (l !== 0) for (let i = 0; i < n; i++) { r.edi = n - i; c.A(0x0080f670, u32(l + Math.imul(i, T))); }
          m.w32(u32(m.u32(u32(t + 0x28)) + 4 * i8(k)), l);
          const ix = r.ebp = d(0x2c);
          const x = round(ix), first = hw(0x30);
          r.edi = lo16(r.edi, first);
          m.w16(u32(x + 0x2c), first);
          const next = u16(first + m.u16(u32(round(ix) + 0x2a)));
          r.edi = lo16(r.edi, next);
          bl(++k);
          wd(0x30, next);
          wb(0x2c, k);
        } while (k < rounds());
      }

      for (let way = 0; way <= 1; way++) {
        bl(way);
        wb(0x13, way);
        wb(0x14, 0);
        const way6 = 6 * way;
        let k = 0;
        for (let n = rounds(); k < n; bl(++k), wb(0x14, k), n = rounds()) {
          r.edi = way;
          const kd = r.ebp = d(0x14);
          const x = round(kd);
          w(0x28, x);
          const to = m.u8(u32(round(kd) + way + 0x4d));                     // the round they go to
          bl(to);
          wb(0x1c, to);
          if (i8(to) >= rounds()) { h('32e7'); m.w8(u32(round(kd) + way + 0x4d), 0xff); continue; }       // untested
          if (to === 0xff) { h('3301'); continue; }
          r.ebp = x;
          const n0 = m.u16(u32(x + 0x28));
          const tab = n0 !== 0 ? c.A(NEW, null, u32(2 * i16(n0))) : 0;
          w(0x2c, tab);
          for (let i = 0; i < size(x); i++) m.w16(u32(tab + 2 * i), i);
          r.ebp = lo16(x, n0);
          if (size(round(d(0x1c))) < div(i16(n0), 2)) {
            // more than two for a tie: shuffled
            h('3369');
            w(0x18, 0);
            let cnt = n0;
            for (let j = 0; i16(j) < i16(cnt); cnt = m.u16(u32(x + 0x28)), r.ebp = cnt, w(0x18, ++j)) {
              const p = rnd(i16(cnt));
              r.ebp = p;
              const q = rnd(size(x));
              const A = u32(tab + 2 * i16(p)), Z = u32(tab + 2 * i16(q)), v = m.u16(A);
              m.w16(A, m.u16(Z));
              m.w16(Z, v);
            }
          }
          r.ebp = 0;
          w(0x28, 0);
          // a tie's side (0 the first, 8 the second) taken by the tie q of
          // this round; what q leads to
          const take = (into, i, side, q) => {
            const a = tie(into, i);
            m.w16(u32(a + side + 4), q);
            m.w8(u32(a + side + 2), k);
            const y = u32(tie(k, q) + way6);
            m.w16(u32(y + 0x14), i);
            m.w8(u32(y + 0x16), side === 0 ? 1 : 0);
            m.w8(u32(y + 0x12), into);
          };
          let j = 0;
          if (size(round(d(0x14))) > 0) do {
            r.ebp = j;
            placeOne(j);
            r.ebp = ++j;
            w(0x28, j);
          } while (i16(j) < size(round(d(0x14))));
          bl(to);
          c.A(DELETE, null, d(0x2c));

          function placeOne(q) {
            const P0 = part();
            w(0x20, P0);
            w(0x24, 0);
            // the rules' own pairs
            for (let i = 0; i16(i) < m.i16(u32(d(0x20) + 0x38)); w(0x24, ++i)) {
              const e = c.X(u32(d(0x20) + 0x30), 0x1c, d(0x24));
              w(0x18, e);
              if (m.u8(u32(e + 4)) !== to || (m.u16(u32(e + 8)) !== u16(q) && m.u16(u32(e + 0xa)) !== u16(q))) continue;
              const i1 = m.u16(u32(e + 6));
              w(0x24, i1);
              if (m.u16(u32(e + 8)) === u16(q) && none(tie(to, i1) + 4)) {
                h('3590');
                take(to, i1, 0, q);
                w(0x18, way6);
                w(0x20, Math.imul(i16(q), T));
                return;
              }
              if (m.u16(u32(e + 0xa)) === u16(q) && none(tie(to, i1) + 0xc)) {
                h('3632');
                take(to, i1, 8, q);
                w(0x18, way6);
                return;
              }
              break;
            }
            const mine = m.u16(u32(d(0x2c) + 2 * i16(q)));
            wd(0x18, mine);
            let i;
            if ((flags(round(d(0x1c))) & 4) !== 0) {
              h('347d');
              i = div(i16(hw(0x18)), 2);
              r.ebp = u32(i);
              w(0x24, i);
            } else {
              i = rnd(size(round(d(0x1c))));
              r.ebp = i;
              const x2 = round(d(0x1c));
              w(0x24, i);
              if ((flags(x2) & 2) !== 0) {
                // one still empty, from there on
                h('36cf');
                w(0x20, 4 * i8(to));
                for (;;) {
                  const a = tie(to, i);
                  if (none(a + 4) && none(a + 0xc)) { w(0x24, i); break; }
                  i = u32(i + 1);
                  r.ebp = i;
                  if (i16(i) >= size(round(d(0x1c)))) { i = 0; r.ebp = 0; }
                  if (u16(i) === hw(0x24)) break;
                }
              }
            }
            for (;;) {
              const second = (flags(round(d(0x1c))) & 0x20) === 0 && rnd(2) === 0;
              const a = tie(to, i);
              const side = second ? (none(a + 0xc) ? 8 : none(a + 4) ? 0 : -1) : none(a + 4) ? 0 : none(a + 0xc) ? 8 : -1;
              if (side >= 0) {
                h((second ? '34bf:' : '372c:') + side);
                const q1 = hw(0x18);
                take(to, i, side, q1);
                w(0x18, way6);
                w(0x24, Math.imul(i16(q1), T));
                w(0x20, u32(tie(k, q1)));
                return;
              }
              if (i16(i) < size(round(d(0x1c))) - 1) i = u32(i + 1); else i = 0;
              r.ebp = i;
              if (hw(0x24) !== u16(i)) continue;
              // that round is full: into the one after it
              h('3781');
              const on = (b(0x1c) + 1) & 0xff;
              wb(0x30, on);
              const from = rnd(size(round(on)));
              let z = r.ebx = from;
              r.ebp = u32(4 * i8(b(0x1c)));
              w(0x24, from);
              const nxt = i8(b(0x1c)) + 1;
              for (;;) {
                const a2 = tie(nxt, z), s2 = none(a2 + 4) ? 0 : none(a2 + 0xc) ? 8 : -1;
                if (s2 >= 0) {
                  h('397a:' + s2);
                  take(nxt, z, s2, hw(0x18));
                  r.ebx = lo(m.u32(u32(t + 0x28)), to);
                  return;
                }
                if (i16(z) < size(round(d(0x30))) - 1) z = u32(z + 1); else z = 0;
                r.ebx = z;
                if (u16(z) === hw(0x24)) no(0x00813b97);
              }
            }
          }
        }
        bl(way);
      }

      c.X(u32(part() + 0x30), 0x18, 1, 1);
      wb(0x14, 0);
      let k = 0;
      for (let n = rounds(); k < n; bl(++k), wb(0x14, k), n = rounds()) {
        const kd = r.ebx = d(0x14);
        w(0x18, 0);
        if (m.i16(u32(round(kd) + 0x2a)) <= 0) { h('3db7'); continue; }
        do {
          let i;
          if ((flags(round(kd)) & 4) !== 0) { h('3afb'); i = 0; r.edi = 0; w(0x24, 0); } else {
            i = r.edi = rnd(size(round(kd)));
            const x = round(kd);
            w(0x24, i);
            if ((flags(x) & 2) !== 0) {
              h('3c21');
              r.ebp = 4 * k;
              for (;;) {
                const a = tie(k, i);
                if (none(a) && none(a + 8)) { w(0x24, i); break; }
                i = r.edi = u32(i + 1);
                if (i16(i) >= size(round(kd))) i = r.edi = 0;
                if (u16(i) === hw(0x24)) break;
              }
            }
          }
          for (;;) {
            const second = (flags(round(kd)) & 0x20) === 0 && rnd(2) === 0;
            const a = tie(k, i), f1 = none(a) && none(a + 4), f2 = none(a + 8) && none(a + 0xc);
            r.ebp = u32(i16(i));
            const side = second ? (f2 ? 8 : f1 ? 0 : -1) : f1 ? 0 : f2 ? 8 : -1;
            if (side >= 0) {
              h((second ? '3b2c:' : '3c73:') + side);
              r.ebp = k;
              const v = u16(m.u16(u32(round(kd) + 0x2c)) + hw(0x18));
              m.w16(u32(tie(k, i) + side), v);
              break;
            }
            if (i16(i) < size(round(kd)) - 1) i = u32(i + 1); else i = 0;
            r.edi = i;
            if (hw(0x24) !== u16(i)) continue;
            // no place left: one more for the next round
            h('3cd0');
            r.ebp = k;
            r.ebx = k;
            if (k + 1 >= m.i8(u32(part() + 0x14))) return;                  // untested
            r.ebx = k + 1;
            const more = u32(round(k + 1) + 0x2a);
            m.w16(more, m.u16(more) + 1);
            const less = u32(round(k + 1) + 0x2c);
            r.ebx = kd;
            m.w16(less, m.u16(less) - 1);
            break;
          }
          // (two sides of one nation: the original writes both back as they were)
          if (c.X(m.u32(u32(t + 0x18)), 0x64) !== 0) {
            const off = r.edi = u32(Math.imul(i16(i), T)), a = u32(ties(k) + off), one = m.u16(a), two = m.i16(u32(a + 8));
            w(0x28, two);
            w(0x2c, one);
            if (one !== 0xffff && u16(two) !== 0xffff) {
              const club = m.u32(u32(m.u32(u32(t + 0x20)) + 8 * two));
              w(0x30, club);
              if (club !== 0) {
                const nat = r.ebx = c.X(m.u32(u32(t + 0x18)), 0x64);
                c.A(0x0074f9c0, club);
                r.ebx = kd;
                h('3d5d:' + (r.eax === nat));
              }
            }
          }
          const cnt = u32(d(0x18) + 1);
          r.edi = cnt;
          w(0x18, cnt);
        } while (i16(d(0x18)) < m.i16(u32(round(kd) + 0x2a)));
      }
    } finally { done(); }
  });


  // ---- a player's marks after a season -------------------------------------------------

  const core = (file, name) => (node ? require('../core/' + file + '.js') : root[name]);
  const CP = core('crt-pow', 'CMCrtPow');

  // 006b64d0 (this unused; a mark, a change, the least, the most; ret 0x10):
  // the mark after the change, kept in the limits
  def(0x006b64d0, 4, 'u32', (R, t, v, d, least, most) => {
    // only the low halves are set: the high ones stay those of eax and this
    const s = u32(lo16(eaxIn(R), i8(v)) + lo16(u32(t), i8(d)));
    if (i16(s) < i8(least)) return lo16(s, i8(least));
    if (i16(s) > i8(most)) return lo16(s, i8(most));
    return s;
  });

  // a mark of the player's record [t+0x90], kept from 1 to 0x14 (ret 4)
  const mark = (addr, off) => def(addr, 1, 'u32', (R, t, v) => {
    const m = R.m, x = i8(v) < 1 ? 1 : i8(v) > 0x14 ? 0x14 : i8(v);
    m.w8(u32(m.u32(u32(t + 0x90)) + off), x);
    return x;
  });
  mark(0x006b5c20, 0x45);
  mark(0x006b5c60, 0x4a);
  mark(0x0065dc50, 0x43);

  // the bias +0x4e of a player's places added to the marks it bears on
  // (0071eb70) or taken off them (0071ebe0)
  function bias(m, t, k) {
    const g = o => m.i8(u32(t + o)), n = k * g(0x4e);
    const add = (o, x) => m.w8(u32(t + o), (g(o) + x) & 0xff);
    if (g(0x12) > 0xe || g(0x11) > 0xe) { h('71eb7f'); add(0x1e, n); add(0x22, n); }
    if (g(0xe) > 0xe || g(0xf) > 0xe || g(0xd) > 0xe || g(0x13) > 0xe) { h('71eb9c'); add(0x2c, n); add(0x1d, n); }
    if (g(0xc) > 0xe) { h('71ebaa'); add(0x25, n); add(0x26, n); }
    add(0x2a, n); add(0x29, n); add(0x2d, -n);
  }
  def(0x0071eb70, 0, 'none', (R, t) => { saveReg(R, u32(R.sp - 4), 'ebx'); bias(R.m, u32(t), 1); });
  def(0x0071ebe0, 0, 'none', (R, t) => { saveReg(R, u32(R.sp - 4), 'ebx'); bias(R.m, u32(t), -1); });
  // 0071eec0 (ret 4): the bias changed by v
  def(0x0071eec0, 1, 'none', (R, t, v) => {
    const m = R.m, E = R.sp;
    C(R, E - 4, regs(R, {}), 0x0071ebe0, t);
    m.w8(u32(t + 0x4e), (m.u8(u32(t + 0x4e)) + v) & 0xff);
    C(R, E - 4, regs(R, {}), 0x0071eb70, t);
  });

  // 005e37b0 (cdecl): a to the power b in whole numbers; 005e37f0: the same
  // as a float
  def(0x005e37b0, 2, 'u32', (R, _, a, b) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    let n = Math.abs(i32(b)), p = i32(a), out = 1;
    for (;;) {
      if (n & 1) out = Math.imul(out, p);
      n >>>= 1;
      if (n === 0) break;
      p = Math.imul(p, p);
    }
    return i32(b) < 0 ? u32(div(1, out)) : u32(out);                         // (< 0: untested)
  });
  def(0x005e37f0, 2, 'f64', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 8), b);
    m.w32(u32(E - 0xc), a);
    const v = C(R, E - 0x10, regs(R, {}), 0x005e37b0, null, a, b);
    m.w32(u32(E - 4), v);
    return i32(v);
  });

  // 006b6380 (this unused; the player; ret 4): his notes about others: one
  // of kind 1 (by chance, the person's vf +0x16c) and every one of kind 2
  // has its count drawn anew below what it was; one that comes to 0 goes
  // (007616d0)
  def(0x006b6380, 1, 'none', (R, t, w) => {
    const m = R.m, E = R.sp, I = u32(E + 4);
    w = u32(w);
    save(R, E, 'esi');
    if (w === 0) { h('b64c7'); return; }                                     // untested
    save(R, E - 4, 'ebx', 'ebp', 'edi');
    const r = regs(R, { esi: w }), c = caller(R, E - 0x10, r), p = vb(m, w, 4);
    for (const kind of [1, 2]) {
      let i = 0;
      r.ebx = lo(r.ebx, 0);
      m.w8(I, 0);
      if (i8(c.x(p, 0xa8)) <= 0) { h('b6440'); if (kind === 1) continue; return; }
      do {
        r.ebp = m.u32(I);
        const e = r.edi = c.X(p, 0xa4, r.ebp);
        if (m.u8(e) === kind && (kind === 2 || c.A(RAND, RNG, u32(i8(c.x(p, 0x16c)))) === 0)) {
          const n = c.a(RAND, RNG, u32(m.i8(u32(e + 2))));
          m.w8(u32(e + 2), n);
          h('b63f8:' + kind);
          if (n === 0) { h('b640e:' + kind); c.A(0x007616d0, vb(m, w, 8), r.ebp); }
        }
        i = (i + 1) & 0xff;
        r.ebx = lo(r.ebx, i);
        m.w8(I, i);
      } while (i8(i) < i8(c.x(p, 0xa8)));
    }
  });

  // 006ba080 (cdecl; two rows of a value and a nation's number): the rows
  // by the nation, all whose +0xcc is below 0x32 as one; then by value
  def(0x006ba080, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    save(R, E - 8, 'ebp');
    const r = regs(R, {}), va = r.ebp = m.u32(a);
    save(R, E - 0xc, 'esi');
    let x = r.esi = m.u32(u32(a + 4));
    save(R, E - 0x10, 'edi');
    const y = r.edi = m.u32(u32(b + 4)), vb2 = m.u32(b), c = caller(R, E - 0x14, r);
    m.w32(u32(E - 8), vb2);
    const few = id => m.i32(u32((id === NONE ? 0 : byId(c, m, 0x00d54ef4, id)) + 0xcc)) < 0x32;
    if (few(x)) { h('ba0dd'); x = r.esi = 0x2710; }
    const k = few(y) ? 0x2710 : y;
    if (k === x) { h('ba11c'); return u32(i16(vb2) - i16(va)); }
    return u32(k - x);
  });

  // 006ba820 (thiscall): the players behind +0x3c as sorted rows (+0x44: value
  // and number; +0x4c: the players; +0x48: how many), made when their number
  // is not that of the list behind 00d54f14; al: done
  def(0x006ba820, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    const f = o => m.u32(u32(t + o)), all = () => m.i32(u32(m.u32(m.u32(0x00d54f14)) + 8));
    if (m.i32(u32(t + 0x48)) === all()) { h('ba9d3'); return 1; }
    const fresh = (o, size) => {
      if (f(o) !== 0) { h('ba83e'); c.A(FREE, null, f(o)); }
      const n = r.edi = u32(all() * size);
      const p = c.A(0x00a401f6, null, n, 1);
      if (p === 0 && n !== 0) no(0x00973fe0);
      m.w32(u32(t + o), p);
      return p !== 0;
    };
    if (!fresh(0x44, 8) || !fresh(0x4c, 4)) { h('ba8be'); return 0; }        // untested
    m.w32(u32(t + 0x48), 0);
    const list = () => m.u32(f(0x3c)), size = () => m.i32(u32(list() + 8));
    r.edi = 0;
    if (size() > 0) {
      save(R, E - 8, 'ebx');
      c.esp = u32(E - 0xc);
      const at1 = i => (i < size() ? c.X(list(), 0x24, i) : 0);
      for (let i = 0; i < size(); i++) {
        r.edi = i;
        if (i >= size() || c.X(list(), 0x24, i) === 0) { h('ba9aa'); continue; }     // untested
        if (c.A(0x00722050, at1(i)) === 0) { h('ba9aa:2'); continue; }       // untested
        if (c.X(at1(i), 0x60) === 0) { h('ba9aa:3'); continue; }             // untested
        const w = c.A(0x00722050, at1(i));
        const p = r.ebx = w === 0 ? 0 : vb(m, w, 4);
        const v = c.X(c.A(0x00722050, p), 4);
        m.w16(u32(f(0x44) + 8 * f(0x48)), v & 0xffff);
        const id = m.u32(u32(c.X(p, 0x60) + 8));
        m.w32(u32(f(0x44) + 8 * f(0x48) + 4), id);
        const w2 = c.A(0x00722050, p);
        m.w32(u32(f(0x4c) + 4 * f(0x48)), w2);
        m.w32(u32(t + 0x48), u32(f(0x48) + 1));
      }
      c.esp = u32(E - 8);
      r.ebx = regs(R, {}).ebx;
      r.edi = u32(size());
    }
    c.A(QSORT, null, f(0x44), f(0x48), 8, 0x006ba080);
    return 1;
  });

  // 006bae60 (thiscall; the player; whether the squad's rows must stand;
  // ret 8): the player's marks and hidden marks moved at the season's end by
  // his age, what he played and how, and where; al: whether his figure moved
  def(0x006bae60, 2, 'u8', (R, t, w, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x84);
    t = u32(t);
    w = u32(w);
    const done = seh(R, E, 0x00a6c830);
    try {
      const b = o => m.i8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v & 0xff);
      const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
      const q = o => f64(m, S + o), wq = (o, v) => w64(m, u32(S + o), v), K = a => f64(m, a);
      save(R, E - 0x74, 'ebx', 'edi');
      const r = regs(R, { eax: m.u8(0x00d0d30c), ebx: t }), c = caller(R, E - 0x7c, r);
      c.D = (addr, ecx, ...a) => C(R, c.esp - 4 - 4 * a.length, r, addr, ecx, ...a);
      const F = (ra, x) => (r.eax = u32(ftolAt(R, c.esp, ra, x)));
      const rnd = n => c.A(RAND, RNG, u32(n));
      const ild = (o, v) => { wd(o, v); return i32(v); };
      const nil = () => lo(r.eax, 0);

      wd(0x24, t);
      wb(0x1c, 0);
      wb(0x13, 0);
      const season = r.edi = c.A(PART, null, m.u8(0x00d0d30c));
      wd(0x20, 0);
      if (season === 0 || m.u32(u32(season + 8)) === 0) { h('bea30'); return nil(); }     // untested
      if (c.A(0x007ce5f0, m.u32(u32(season + 8))) === 0) { h('bea30:2'); return nil(); }  // untested
      save(R, E - 0x7c, 'esi');
      c.esp = u32(E - 0x80);
      r.esi = w;
      if (w === 0) { h('baed0'); return nil(); }                             // untested
      const all = r.edi = c.A(0x007ce5f0, m.u32(u32(season + 8)));
      const p = vb(m, w, 4), VP = m.u32(p), VW = m.u32(w);
      const px = (slot, ...a) => i8(c.X(p, slot, ...a)), wx = (slot, ...a) => i8(c.X(w, slot, ...a));
      const ww = slot => i16(c.X(w, slot));
      const young = () => c.a(0x00411dd0, w) !== 0;
      if (c.X(p, 0x90) !== 0 && c.A(HIS, c.X(p, 0x90)) !== 0) { h('baf25'); wd(0x20, c.A(HIS, c.X(p, 0x90))); }
      if ((flag & 0xff) !== 0 && c.a(0x006ba820, t) === 0) { h('baed0:2'); return nil(); }  // untested
      save(R, E - 0x80, 'ebp');
      c.esp = S;
      wq(0x58, c.D(0x007cb100, all, 1));
      wq(0x30, (c.D(0x007cb100, all, 0) + q(0x58)) * K(0x00ab5ec8));
      const past = r.ebp = c.A(0x007cb1f0, w);
      if (past === 0) { h('baf90'); return nil(); }                          // untested
      if (c.X(w, 0x80) === 0) { h('baf90:2'); return nil(); }                // untested

      // the age he is at his best, by his places
      wb(0x8c, c.x(p, 0x28, 0));
      wb(0x88, 0x1d);
      if (wx(0x9c) >= 0xf) { h('bafe5'); wb(0x88, 0x1c); }
      else if (wx(0x98) >= 0xf) { h('baffd'); wb(0x88, 0x1c); }
      else if (wx(0x94) >= 0xf || wx(0x90) >= 0xf) { h('bb023'); wb(0x88, 0x1d); }
      if (wx(0x84) === 0x14) { h('bb039'); wb(0x88, 0x21); }
      else if (wx(0x88) >= 0xf || wx(0x8c) >= 0xf) { h('bb05f'); wb(0x88, 0x1d); }
      if (young()) {
        h('bb072');
        r.ebx = p;
        r.edi = u32(px(0x174));
        r.edi = u32(i32(r.edi) + px(0x174));
      } else {
        h('bb0b5');
        r.ebx = p;
        r.edi = u32(wx(0x11c));
        r.edi = u32(i32(r.edi) + px(0x174));
      }
      r.eax = u32(div(r.edi, 0x14));
      wb(0x12, r.eax + b(0x88));
      const age = b(0x8c);
      if (rnd(0xa) === 0) drift(age);
      r.ebx = lo(r.ebx, age);

      // the change of his figure (+0x40)
      let x;
      change: {
        if (age > b(0x12)) { h('bb803'); x = ild(0x88, b(0x12) - age); }
        else if (age < b(0x88)) { h('bb8d2'); x = ild(0x88, b(0x88) - age); }
        else { h('bb8ed'); wq(0x40, K(0x00ab5ee0)); break change; }
        wq(0x40, x);
        if (x > K(0x00ab5ee0)) { h('bb82a'); x *= K(0x00ab6c28); wq(0x40, x); }
        if (!(x < K(0x00ab5ee0))) { h('bbb59'); break change; }
        if (age < 0x24 && i32(rnd(wx(0x11c))) > 0xe) {
          h('bb867');
          wq(0x40, ild(0x88, rnd(F(0x006bb876, q(0x40) * K(0x00adb7d8)))) * K(0x00adb5f0));
        }
        if (age > 0x2d) { h('bb89e'); c.X(w, 0x184, 1); c.X(w, 0x18c, 1); c.X(w, 0x188, 1); break change; }  // untested
        const cut = (get, set, k, ra) => {
          r.edi = VW;
          c.X(w, set, F(ra, ild(0x88, ww(get)) * K(k)));
        };
        if (age > 0x29) {
          h('bb901');
          cut(0x10, 0x184, 0x00beaea0, 0x006bb924);
          cut(0x14, 0x18c, 0x00beaea0, 0x006bb950);
          cut(0xc, 0x188, 0x00ab6d28, 0x006bbb50);
        } else if (age > 0x24) {
          h('bb981');
          cut(0x10, 0x184, 0x00bee860, 0x006bb9a4);
          cut(0x14, 0x18c, 0x00bee860, 0x006bb9d0);
          cut(0xc, 0x188, 0x00c01950, 0x006bbb50);
        } else if (age > 0x22) {
          h('bba01');
          cut(0x10, 0x184, 0x00c01948, 0x006bba24);
          cut(0x14, 0x18c, 0x00c01948, 0x006bba50);
          cut(0xc, 0x188, 0x00bee860, 0x006bbb50);
        } else if (age > 0x20) {
          if (c.a(0x00411e70, w) === 0 && (c.a(0x00411ed0, w) !== 0 || c.a(0x00411e50, w) === 0)) { h('bbb59:2'); break change; }
          if (ww(0x10) > 0x1676) { h('bbabb'); cut(0x10, 0x184, 0x00c01948, 0x006bbade); }
          if (ww(0x14) > 0x186a) { h('bbaf4'); cut(0x14, 0x18c, 0x00c01948, 0x006bbb17); }
          if (ww(0xc) > 0x1482) { h('bbb2d'); cut(0xc, 0x188, 0x00bee8d0, 0x006bbb50); }  // untested
        }
      }

      // what he played (+0x50, +0x48) and how (+0x38)
      const figure = (kind, which) => c.D(0x007c97a0, past, kind, which, m.u32(0x00ab6e90), m.u32(0x00ab6e94));
      wq(0x50, figure(0, 5));
      wq(0x38, figure(0x1f, 5));
      wq(0x28, figure(0x1f, 0));
      let games = figure(0, 0);
      const zero = K(0x00ab5ee0);
      {
        const k = q(0x40) * K(0x00ab5ed0);
        wq(0x58, k);
        games = (k + K(0x00adc678)) * K(0x00be8af8) * games;
        const most = K(0x00adb7d0);
        if (!(most < games) && zero > games) { h('bbbff'); games = zero; }
        else if (most < games) { h('bbc18'); games = most; }                 // untested
      }
      wq(0x48, games);
      const sum = q(0x48) + q(0x50);
      wq(0x14, sum);
      if (sum === zero) { h('bbc43'); wq(0x38, q(0x30) - K(0x00ab6c28)); }
      else {
        let v = (q(0x48) * q(0x28) + q(0x38) * q(0x50)) / sum;
        if (sum < K(0x00beda48)) { h('bbc74'); v = (v * sum + (K(0x00beda48) - sum) * q(0x30)) * K(0x00adb640); }
        wq(0x38, v);
      }
      const p170 = () => ild(0x88, px(0x170)), same = () => wq(0x38, q(0x30));
      if (age < 0x17 && q(0x38) < q(0x30)) {
        if (q(0x50) > zero && p170() * K(0x00ab5ec8) > q(0x50)) {
          if (p170() * K(0x00ab6c28) > q(0x50) && ww(4) < 0x5f && ww(8) > 0x87) { h('bbd4f'); wq(0x38, q(0x30) + K(0x00adb5f0)); }
          else { h('bbeae'); same(); }
        } else if (q(0x48) > zero && p170() > q(0x48)) { h('bbdab'); same(); }
      } else if (age > 0x16 && age < 0x1c && q(0x38) < q(0x30)) {
        r.edi = lo16(r.edi, F(0x006bbe02, ild(0x88, ww(8)) * K(0x00ab6d28)));
        if (ww(4) < i16(r.edi)) {
          if (px(0x174) > 0xa && px(0x170) > 0xa) { h('bbe45'); same(); }
          else if ((wx(0x108) > 0xe || wx(0x15c) > 0xe || px(0x174) > 0xe || px(0x170) > 0xe) && rnd(4) !== 0) { h('bbeae:2'); same(); }
          else if (px(0x170) > 5) {
            h('bbed3');
            const v = q(0x30) - K(0x00ab6c28);
            if (q(0x38) < v) { h('bbeea'); wq(0x38, v); }                    // untested
          }
        } else if (ww(8) > 0x7d) {
          h('bbefd');
          r.edi = lo16(r.edi, F(0x006bbf20, ild(0x88, ww(8)) * K(0x00ab5ec8)));
          if (ww(4) < i16(r.edi)) { h('bbf2f'); wq(0x38, q(0x30) + K(0x00adb5f0)); }  // untested
        }
      }
      if (young() && ww(8) > 0x7d && age > 0x15 && age < 0x22) { h('bbf63'); wq(0x38, q(0x38) + K(0x00adb640)); }
      if (q(0x40) > zero) {
        h('bbf86');
        wq(0x38, q(0x50) * q(0x40) * K(0x00be8af8) + q(0x38));
        wq(0x48, q(0x48) * K(0x00ab5ec8) + q(0x50));
        if (ild(0x88, rnd(0xa) + 5) < q(0x48)) { h('bbfd6'); wb(0x1c, 1); }  // untested
        if (q(0x50) !== zero && px(0x174) > 5) {
          r.edi = u32(px(0x174));
          if (i32(r.edi) > i32(rnd(0x1a))) {
            const n = wx(0x13c);
            if (n < 0xa || (age < 0x15 && q(0x50) > K(0x00becc58) && wx(0x13c) < 0xf)) { h('bc05f'); wb(0x1c, b(0x1c) + 1); }
          }
        }
      }
      if (age < 0x16) {
        const much = q(0x14) > K(0x00becc58), k = much ? 0x00beddb8 : 0x00bfe2d8;
        h(much ? 'bc081' : 'bc0c9');
        r.edi = VW;
        c.X(w, 0x184, F(much ? 0x006bc0a0 : 0x006bc0e8, ild(0x88, ww(0x10)) * K(k)));
        r.edi = VW;
        c.X(w, 0x18c, F(0x006bc114, ild(0x88, ww(0x14)) * K(k)));
      }

      // the row of the table 00d1d6d8 for the change now (+0x14) and at least (+0x28)
      wq(0x30, (q(0x38) - q(0x30)) * K(0x00c01940));
      wq(0x48, ild(0x88, rnd(0xa)) * K(0x00adb640));
      wq(0x48, q(0x48) - ild(0x88, rnd(0xa)) * K(0x00adb640));
      let up = zero;
      if (q(0x40) > zero) {
        h('bc18c');
        const n = ild(0x88, ww(8));
        wq(0x38, n);
        up = CP.ciPow(n, K(0x00ab5ec0)) * K(0x00c01938);
      }
      const row = v => (i16(v) > 0xc ? 0xc : i16(v) < 0 ? 0 : i16(v));
      r.edi = F(0x006bc1d8, up + q(0x48) + q(0x30) + q(0x40) + K(0x00ab6eb8));
      const first = row(r.edi);
      r.edi = i16(r.edi) > 0xc ? 0xc : i16(r.edi) < 0 ? 0 : r.edi;
      const second = row(F(0x006bc1ed, q(0x48) + q(0x40) + K(0x00ab6e90)));
      const least = m.u16(u32(0x00d1d6d8 + 2 * second));
      r.eax = least;
      r.ebx = m.u16(u32(0x00d1d6d8 + 2 * first));
      wd(0x28, 0xfffffff8);
      wd(0x14, r.ebx);
      if (i16(least) >= -8) { h('bc23f'); wd(0x28, r.eax); }
      r.edi = u32(-500 - rnd(0x3e8));
      if (ww(0x16c) < i32(r.edi)) {
        if (age > 0x1c) { h('bc275'); wb(0x1c, b(0x1c) - rnd(3)); }
        else if (age > 0x18) { h('bc292'); wb(0x1c, b(0x1c) - rnd(2)); }
      } else {
        r.edi = u32(ww(0x16c));
        if (i32(r.edi) > i32(rnd(0x2ee)) + 0x2ee) {
          h('bc2bf');                                                       // untested
          if (q(0x40) > K(0x00ab5ee0)) {
            r.edi = u32(ww(0x16c));
            if (i32(r.edi) > i32(rnd(0xc8)) + 0x3e8) {
              h('bc2f9');                                                   // untested
              const low = v => { if (i16(r.ebx) < v) { r.ebx = u32(v); wd(0x14, r.ebx); } };
              r.ebx = u32(r.ebx - rnd(F(0x006bc302, q(0x58))));
              wd(0x14, r.ebx);
              low(age < 0x13 ? -8 : age < 0x17 ? -5 : age < 0x1e ? -3 : -0x14);
            }
          }
          wb(0x1c, 0);
          if (ww(0x16c) > 0x3e8 && wx(0x100, 1) < 0x14 && (age < 0x17 || age > 0x22) && q(0x50) > K(0x00adb7d8)) {
            h('bc3b5');                                                     // untested
            const more = age < 0x11 ? 1 : age >= 0x13 && ww(0x24) <= 0 ? (age < 0x15 ? 5 : 8) : 3;
            if (rnd(wx(0x100, 1) + more) === 0) { h('bc42c'); c.A(0x0076a650, w); }   // untested
          }
        }
      }
      if (i32(rnd(ww(0x24))) > 0x1e) {
        h('bc44d');
        r.ebx = rnd(-5);
        wd(0x14, r.ebx);
        if (rnd(0xa) === 0) { h('bc46f'); wb(0x1c, b(0x1c) - rnd(2)); }      // untested
        wb(0x13, 1);
      }
      if (i16(r.ebx) > 0) club();
      limits();
      if (age < 0x1e && b(0x13) === 0 && d(0x20) !== 0 && ww(0x16c) > 0x41a) no(0x006bcca0);

      // the new figure (vf +0x17c)
      r.ebx = c.X(w, 4);
      c.X(w, 0x17c, u32(rnd(i16(d(0x14))) + r.ebx));
      const eased = (ra, most) => {
        wd(0x88, u32(most));
        const v = ild(0x8c, u32(ww(4) - most)), n = F(ra, v * K(0x00ab6eb0) + i32(most));
        c.X(w, 0x17c, i16(n) < i16(r.ebx) ? r.ebx : r.eax);
      };
      if (age < 0x14) {
        r.edi = age < 0xf ? 0x69 : age < 0x11 ? 0x78 : age >= 0x13 ? 0xa0 : 0x87;
        if (ww(4) > i16(r.edi)) { h('bcdb5'); eased(0x006bcdeb, r.edi); }    // untested
      }
      small: {
        const his = d(0x20);
        if (his === 0 || c.A(HOLD_CLUB, his, 0) === 0 || m.u32(u32(c.A(HOLD_CLUB, his, 0) + 0x30)) === 0) break small;
        const level = () => m.u16(u32(m.u32(u32(c.A(HOLD_CLUB, his, 0) + 0x30)) + 0x60));
        r.eax = level();
        r.edi = lo16(r.edi, r.eax);
        if (i16(c.A(0x00754570, his)) + i16(r.edi) * 0x1f4 >= 0x2ee0) { h('bcf51'); break small; }
        if (ww(4) <= 0x87 || ww(4) <= i16(r.ebx) || rnd(5) === 0) { h('bcf51:2'); break small; }
        h('bce9b');
        r.edi = his;
        const n = i16(level());
        wq(0x58, c.D(0x005e37f0, null, u32(n), 2) * K(0x00adc678));
        r.edi = F(0x006bceee, (ild(0x8c, i16(c.A(0x00754570, his))) + q(0x58)) * K(0x00be8af8));
        if (i16(r.edi) < 0x87) { h('bcef7'); r.edi = 0x87; }
        if (ww(4) > i16(r.edi)) { h('bcf08'); r.edi = u32(i16(r.edi)); eased(0x006bcf3e, r.edi); }
      }

      marks();
      ageing();
      c.A(0x006b6380, r.ebp, w);
      return lo(r.eax, i16(d(0x14)) !== 0 ? 1 : 0);

      // 006bb10b: one time in ten: the hidden marks a step up or down
      function drift(n) {
        r.ebx = lo(r.ebx, n);
        const step = (get, set, by) => { r.edi = VP; c.X(p, set, lo(c.X(p, get), i8(r.eax) + by)); };
        const turn = () => (rnd(4) !== 0 ? 0 : rnd(2) === 0 ? 1 : -1);
        if (n < 0x19) { if (px(0x164) < 0x14 && rnd(3) === 0) { h('bb13f'); step(0x164, 0x184, 1); } }
        else if (n > 0x19 && px(0x164) > 1 && rnd(3) === 0) { h('bb197'); step(0x164, 0x184, -1); }
        let k = turn();
        if (k === 1) {
          if (px(0x16c) < 0x14) { h('bb206'); step(0x16c, 0x18c, 1); }
          else { h('bb235'); c.X(p, 0x1b4, d(0x20), 0x32, 0); }              // untested
        } else if (k === -1) {
          if (px(0x16c) > 1) { h('bb26c'); step(0x16c, 0x18c, -1); }
          else { h('bb29a'); c.A(0x0075ed50, vb(m, w, 8), d(0x20)); }        // untested
        }
        k = turn();
        if (k === 1) { if (px(0x168) < 0x14) { h('bb2e7'); step(0x168, 0x188, 1); } }
        else if (k === -1 && px(0x168) > 1) { h('bb320'); step(0x168, 0x188, -1); }
        k = turn();
        if (k === 1) {
          if (px(0x170) < 0x14) {
            if (c.A(0x00722050, p) !== 0 && n > 0x16 && wx(0x19c) > 0x32 && px(0x174) > 0xa && px(0x170) < 0xa
                && i16(c.X(c.A(0x00722050, p), 0x10)) > 0x1a5e) { h('bb40a'); step(0x170, 0x190, 2); }  // untested
            else if (wx(0x19c) > 0x23 && px(0x174) > 5) { h('bb45c'); step(0x170, 0x190, 1); }
          }
        } else if (k === -1 && px(0x170) > 1) {
          if (px(0x170) > 2 && n < 0x15 && c.A(0x00722050, p) !== 0
              && i16(c.X(c.A(0x00722050, p), 0x10)) > 0x1482) { h('bb4da'); step(0x170, 0x190, -2); }   // untested
          else if (n > 0x17 && wx(0x19c) < -0x19 && px(0x174) < 0xa) { h('bb526'); step(0x170, 0x190, -1); }  // untested
        }
        k = turn();
        if (k === 1) {
          if (px(0x174) < 0x14) {
            if (px(0x174) < 0xa && n > 0x1c) { h('bb5b3'); step(0x174, 0x194, 2); }      // untested
            else { h('bb5d7'); step(0x174, 0x194, 1); }
          }
        } else if (k === -1 && px(0x174) > 1) {
          const his = r.edi = d(0x20);
          let two = false;
          if (his !== 0 && px(0x174) > 2 && n < 0x17 && ww(0x10) > 0x109a) {  // untested
            const v = c.X(w, 0x10);
            m.w16(u32(S + 0x14), v & 0xffff);
            two = i16(c.A(0x00754570, his)) < i16(v);
          }
          if (two) { h('bb654'); step(0x174, 0x194, -2); }                   // untested
          else if (px(0x174) > 5 && n < 0x1b) { h('bb692'); step(0x174, 0x194, -1); }
        }
        k = turn();
        if (k === 1) { if (px(0x17c) < 0x14) { h('bb6fe'); step(0x17c, 0x19c, 1); } }
        else if (k === -1 && px(0x17c) > 1) { h('bb729'); step(0x17c, 0x19c, -1); }
        k = turn();
        if (k === 1) { if (px(0x178) < 0x14) { h('bb795'); step(0x178, 0x198, 1); } }
        else if (k === -1 && px(0x178) > 1) { h('bb7c0'); step(0x178, 0x198, -1); }
      }

      // 006bc48d: a rise weighed by the club: its name, its ground, the
      // coaches of his place
      function club() {
        const his = r.ebp = d(0x20);
        if (his === 0) {
          h('bc495');                                                        // untested
          r.ebx = F(0x006bc4b1, ild(0x88, i16(r.ebx)) * K(0x00ab6eb0));
          wd(0x14, r.ebx);
          return;
        }
        const own = m.i8(u32(his + 0xa4));
        let v = own !== 0 ? ild(0x88, own) * K(0x00c01930) : ild(0x88, i16(c.A(0x00754570, his))) * K(0x00c01928);
        wq(0x48, (v + K(0x00ab6d28)) * K(0x00ab5ec8));
        const sup = 0x00753030;
        if (c.A(HOLD_CLUB, his, 0) !== 0
            && c.a(0x0074ecf0, c.under([0], () => c.A(HOLD_CLUB, his, 0)), 0) === 0
            && c.A(sup, his) !== 0 && c.X(c.A(sup, his), 0x1c) !== 0) {
          h('bc54d');
          v = (ild(0x88, i8(c.X(c.A(sup, his), 0x50))) * K(0x00c01930) + K(0x00ab6d28)) * q(0x48);
        } else { h('bc57e'); v = q(0x48) * K(0x00c01920); }
        r.ebx = 0;
        wq(0x48, v);
        r.edi = STR_VT;
        const A = u32(S + 0x6c), B = u32(S + 0x60);
        m.w32(A, STR_VT);
        wd(0x70, 0);
        wb(0x74, 0);
        wd(0x80, 0);
        c.A(0x00756cb0, his, A);
        m.w32(B, STR_VT);
        wd(0x64, 0);
        wb(0x68, 0);
        wb(0x80, 1);
        c.A(0x00756c30, his, B);
        const n = b(0x68);
        r.eax = lo(r.eax, n);
        r.ebx = lo(r.ebx, 0xff);
        wb(0x88, n);
        wb(0x30, 0xff);
        if (n > -1) {
          do {
            coach(i8(r.ebx));
            r.ebx = lo(r.ebx, b(0x30) + 1);
            wb(0x30, r.ebx);
          } while (i8(r.ebx) < b(0x88));
        }
        if (c.A(HOLD_CLUB, his, 0) !== 0 && m.u32(u32(c.A(HOLD_CLUB, his, 0) + 0x30)) !== 0) {
          h('bc861');
          v = ild(0x88, m.i16(u32(m.u32(u32(c.A(HOLD_CLUB, his, 0) + 0x30)) + 0x60))) * K(0x00c01910);
        } else { h('bc887'); v = ild(0x88, i16(c.A(0x00754570, his))) * K(0x00c01908); }   // untested
        v += K(0x00ab5ec8);
        if (v > K(0x00ab62b8)) { h('bc8b8'); v = K(0x00ab62b8); }
        wq(0x48, v * q(0x48));
        if (rnd(4) === 0) { h('bc8d8'); v = K(0x00ab62b8); }
        else {
          v = q(0x48);
          if (v < K(0x00adb5f0)) { h('bc8f1'); v = K(0x00adb5f0); }          // untested
          else if (v > K(0x00adb608)) { h('bc908'); v = K(0x00adb608); }
        }
        const base = i16(d(0x14));
        r.ebx = u32(base);
        const got = i16(F(0x006bc92a, ild(0x88, base) * v));
        r.edi = u32(got < base - 5 ? base - 5 : got > base + 5 ? base + 5 : got);
        // the nearer he is to his best the less
        r.ebx = lo16(r.ebx, c.X(w, 8));
        r.ebx = u32(r.ebx - c.X(w, 4));
        const room = i16(r.ebx), rise = i16(r.edi);
        const [far, by] = age < 0x12 ? [0x32, 50] : age === 0x12 ? [0x3c, 60] : age === 0x13 ? [0x4b, 75] : [0x7fff, 1];
        if (room > far && rise > 0) { h('bc96b:' + by); r.edi = u32(div(Math.imul(room, rise), by)); }
        if (i16(r.edi) < 2) { h('bc9e7'); wd(0x14, 2); }
        else { wd(0x14, 0x19); if (i16(r.edi) <= 0x19) { h('bc9ff'); wd(0x14, r.edi); } }
        c.A(0x00425230, B);
        wd(0x80, NONE);
        c.A(0x00425230, A);
        r.ebx = d(0x14);
      }
      // 006bc5f2: one coach (-1: the list at +0x6c; others: number i of +0x60)
      function coach(i) {
        let e;
        if (i === -1) {
          if (b(0x74) === 0) { h('bc82f'); return; }
          if (c.X(u32(S + 0x6c), 0x24, 0) === 0) { h('bc82f:2'); return; }   // untested
          e = c.X(u32(S + 0x6c), 0x24, 0);
        } else {
          if (i < 0 || b(0x68) === 0) { h('bc82f:3'); return; }
          const k = r.edi = d(0x30);
          if (c.X(u32(S + 0x60), 0x24, k) === 0) { h('bc82f:4'); return; }   // untested
          e = c.X(u32(S + 0x60), 0x24, k);
        }
        if (e === 0) { h('bc82f:5'); return; }                               // untested
        const man = r.edi = vb(m, e, 4);
        const job = () => c.A(0x00722010, man), jx = slot => i8(c.X(job(), slot));
        if (man === 0 || job() === 0) { h('bc82f:6'); return; }              // untested
        const bl = v => { r.ebx = lo(r.ebx, v); };
        if (c.A(0x00722050, p) !== 0) {
          const keeper = i8(c.X(c.A(0x00722050, p), 0x84)) === 0x14;
          h(keeper ? 'bc6b7' : 'bc6c5');
          bl(jx(keeper ? 0x58 : 0x54));
          if (jx(0x68) > 0xf) { h('bc6e5'); bl(rnd(3) + r.ebx); }
          if (px(0x174) < 6) {
            if (jx(0x30) < 6) { h('bc71d'); bl(-1 - rnd(5) + r.ebx); }
            else if (jx(0x30) < 0xf) { h('bc744'); bl(r.ebx - 1); }
          }
          if (px(0x170) < 6 && jx(0x30) > 0xa) {
            if (jx(0x64) < 6) { h('bc782'); bl(-1 - rnd(5) + r.ebx); }       // untested
            else if (jx(0x64) < 0xf) { h('bc7a9'); bl(r.ebx - 1); }
          }
        } else { h('bc7ad'); bl(5); }                                        // untested
        let v;
        if (age < 0x14) { h('bc7ba'); v = ild(0x38, 2 * jx(0x50) + i8(r.ebx)) * K(0x00bfc698); }
        else if (age < 0x17) { h('bc7e5'); v = ild(0x38, jx(0x50) + 2 * i8(r.ebx)) * K(0x00bfc698); }
        else { h('bc80c'); v = ild(0x38, i8(r.ebx)); }
        wq(0x48, (v * K(0x00c01918) + K(0x00beaea0)) * q(0x48));
      }

      // 006bca24: a fall or a rise by chance for the age, his number deciding
      // the year it begins
      function limits() {
        const year = m.i32(u32(p + 8)) % 4;
        r.edi = u32(age);
        if (age < year + 0x18 && i16(r.ebx) < 0) {
          if (rnd(px(0x174)) !== 0) {
            h('bca77');
            r.ebx = rnd(i16(r.ebx));
            r.ebp = d(0x24);
            wd(0x14, r.ebx);
            return;
          }
          h('bca90');                                                        // untested
        }
        if (age < 0x1e && age > 0x13 && px(0x174) > 0xa) {
          r.ebp = rnd(px(0x174));
          if (i32(r.ebp) > i32(rnd(0xc8))) {
            h('bcaf6');
            const n = i8(rnd(0x14) + r.ebx);
            r.ebp = d(0x24);
            r.ebx = u32(i16(r.ebx));
            if (i32(r.ebx) <= Math.min(n, 0x19)) {
              if (n > 0x19) { h('bcb23'); r.ebx = 0x19; }                    // untested
              else { h('bcb2d'); r.ebx = lo16(r.ebx, n); }
            }
            wd(0x14, r.ebx);
            return;
          }
        }
        r.ebp = d(0x24);
        const idle = () => rnd(px(0x174) + 5) === 0;
        if ((age > year + 0x1a && px(0x174) < 6 && idle() && idle())
            || (age > year + 0x1e && !young() && px(0x174) < 6 && idle())) {
          h('bcc2e');                                                        // untested
          const n = i8(r.ebx - rnd(0x14));
          r.ebx = u32(i16(r.ebx));
          if (i32(r.ebx) >= Math.max(-0x19, n)) r.ebx = n < -0x19 ? 0xffffffe7 : lo16(r.ebx, n);
          wd(0x14, r.ebx);
        }
      }

      // a mark (vf get) changed by v and kept in 1..0x14; 1 and 0x14 are
      // pushed already
      function put(get, set, v) {
        const n = c.under([v, 1, 0x14], () => {
          c.X(w, get);
          c.esp = u32(c.esp + 0xc);
          const out = c.A(0x006b64d0, r.ebp, r.eax, v, 1, 0x14);
          c.esp = u32(c.esp - 0xc);
          return out;
        });
        c.A(set, w, n);
      }
      // the draw comes with 1 and 0x14 pushed
      function held(f) { return c.under([1, 0x14], f); }

      // 006bcf51: his marks
      function marks() {
        let v = q(0x40);
        if (v > K(0x00c01900)) { h('bcf62'); v = ild(0x8c, rnd(F(0x006bcf67, v))); }
        if (v < zero) { h('bcf91'); worse(); }
        else if (v > K(0x00ab62b8)) { h('bd28a'); better(); }
        else { h('bda85'); steady(); }
      }
      function worse() {
        let k = (ild(0x8c, wx(0x11c)) * K(0x00bee850) + K(0x00bfc7a8)) * K(0x00adc678) * K(0x00be8af8);
        if (k < K(0x00ab62b8)) { h('bcfd3'); k = K(0x00ab62b8); }            // untested
        r.edi = u32(i16(d(0x28)));
        wq(0x50, K(0x00ab62b8) / k);
        for (const [get, set, ra, extra] of [
          [0xb8, 0x00607e70, 0x006bd014], [0xc0, 0x00607ef0, 0x006bd055], [0x104, 0x0065dbd0, 0x006bd096],
          [0x11c, 0x0065dcd0, 0x006bd0d7], [0x124, 0x00607eb0, 0x006bd118], [0x13c, 0x0065db90, 0x006bd16e, 1],
          [0x140, 0x0065db50, 0x006bd1af]]) {
          put(get, set, held(() => {
            let n = ild(0x8c, rnd(r.edi));
            if (extra) n = n * q(0x50) + ild(0x8c, b(0x1c)); else n *= q(0x50);
            return F(ra, n);
          }));
        }
        if (c.X(w, 0x80) === 0) { h('bdf08'); return; }                      // untested
        let n;
        const late = () => { r.edi = u32(wx(0x15c)); return i32(r.edi) > i32(rnd(5)) + 0xa; };
        if (px(0x174) > 0xe && late()) { h('bd214'); n = lo(rnd(3), r.eax + 1); }
        else n = rnd(px(0x174) > 0xa ? 3 : 2);
        r.eax = n;
        wb(0x8c, n);
        if ((n & 0xff) !== 0) {
          h('bd25b');
          const a = d(0x8c);
          c.under([a], () => { c.X(w, 0x80); });
          c.A(0x0071eec0, r.eax, a);
        }
      }
      // where the k-th of what he likes is kept: k is pushed before vf +0x1d4,
      // which takes nothing, and is 0078c970's
      function liking(k) { return c.A(0x0078c970, u32(c.under([k], () => c.X(p, 0x1d4)) + 8), k); }
      function tenth(n) { return u32(div(n, 10)); }
      // the marks of the mind: how many points his nature may add (+0x88)
      function better() {
        r.edi = u32(i16(d(0x28)));
        r.ebx = u32(3 * i32(r.edi));
        const e = i32(r.edi), n3 = r.ebx;
        put(0xd0, 0x006b5c20, held(() => tenth(rnd(n3))));
        put(0x108, 0x0065dc10, held(() => tenth(rnd(Math.imul(rnd(2) + 2, e)))));
        put(0x154, 0x006b5c60, held(() => tenth(rnd(n3))));
        put(0xfc, 0x0065dc90, held(() => tenth(rnd(n3))));
        if (young() && wx(0xc0) < 0xf && px(0x174) > 6) { h('bd3c9'); wb(0x88, 1); }
        else if (wx(0xc0) < 0xf && px(0x174) > 0xa) { h('bd3f9'); wb(0x88, 1); }
        else {
          let k = 0;
          if (wx(0xc0) < 0xa) { const z = px(0x174); wb(0x88, 1); if (z > 6) k = 1; }
          h('bd431:' + k);
          wb(0x88, k);
        }
        const more = () => wb(0x88, b(0x88) + 1);
        const taste = k => m.i8(liking(k));
        const fame = () => {
          wb(0x8c, m.u8(u32(r.edi + 0xa4)));
          if (b(0x8c) > i32(rnd(0x1f))) { h('bd4c4'); more(); }
        };
        let z = taste(1);
        r.eax = lo(r.eax, z);
        wb(0x8c, z);
        if (z > 0) {
          h('bd46a');
          if (b(0x8c) > i32(rnd(4)) + 3) { h('bd485'); more(); }             // untested
          const y = young();
          r.edi = d(0x20);
          if (!y) {
            if (r.edi !== 0) fame();
            if (wx(0xc0) < 6 || wx(0xc8) < 6) { h('bd4e7'); more(); }
          }
        } else { h('bd4f0'); r.edi = d(0x20); }
        z = taste(8);
        wb(0x8c, z);
        if (z > 0) {
          h('bd521');
          if (b(0x8c) > i32(rnd(4)) + 3) { h('bd53c'); more(); }             // untested
          if (young()) {
            if (r.edi !== 0) fame();
            if (wx(0xc0) < 0xf) { h('bd58c'); more(); }                      // untested
          }
        }
        if (b(0x88) !== 0 && young() && wx(0xc0) > 0xf) { h('bd5b7'); wb(0x88, rnd(b(0x88) + 1)); }  // untested
        const share = () => held(() => {
          const n = i32(rnd(n3));
          r.edi = u32((5 - b(0x88)) * 2);
          return u32(div(n, i32(r.edi)));
        });
        for (const [get, set] of [[0xc0, 0x00607ef0], [0xc8, 0x0065dc50]]) {
          if (wx(get) >= 0x14) { h('bd652:' + get); continue; }
          let ok = young();
          if (!ok) { r.edi = u32(rnd(0x15) + b(0x88)); ok = wx(get) < i32(r.edi); }
          if (ok) { h('bd614:' + get); put(get, set, share()); }
        }
        if (wx(0x104) < 0x14 && rnd(wx(0x140) + 1) !== 0) {
          r.edi = u32(b(0x88));
          r.ebp = u32(rnd(0x15) + r.edi);
          if (wx(0x104) < i32(r.ebp)) {
            h('bd72a');
            const n = held(() => u32(div(rnd(n3), (5 - i32(r.edi)) * 2)));
            const got = c.under([n, 1, 0x14], () => c.X(w, 0x104));
            r.ebp = d(0x24);
            c.A(0x0065dbd0, w, c.A(0x006b64d0, r.ebp, got, n, 1, 0x14));
          } else { h('bd766'); r.ebp = d(0x24); }
        }
        r.edi = liking(0);
        const much = m.i8(r.edi) > i32(rnd(4)) + 1;
        // the points for his play (+0x1c)
        const keen = () => c.a(0x00411e10, w) !== 0 && wx(0x15c) > 0xa && px(0x174) > 0xa;
        const strong = () => px(0x174) > 0xf || c.a(0x00411df0, w) !== 0;
        if (much) { const k = strong() || keen(); h('bd7a0:' + k); wb(0x1c, b(0x1c) + (k ? 3 : 2)); }
        else if (taste(0) > 0) { const k = strong() || keen(); h('bd82f:' + k); wb(0x1c, b(0x1c) + (k ? 2 : 1)); }
        else if (taste(0) === 0 && (strong() || keen())) { h('bd913'); wb(0x1c, b(0x1c) + 1); }
        let set0 = false;
        if (d(0x20) !== 0) {
          wb(0x8c, m.u8(u32(d(0x20) + 0xa4)));
          if (b(0x8c) > i32(rnd(0x1f)) && b(0x1c) < 0) { h('bd952'); wb(0x1c, 0); set0 = true; }  // untested
        }
        if (!set0 && b(0x1c) > 3) { h('bd960'); wb(0x1c, 3); }               // untested
        const part = (low, get, set) => {
          const n = i32(rnd(n3));
          if (low) { r.edi = u32((4 - b(0x1c)) * 2); r.eax = u32(div(n, i32(r.edi))); }
          else r.eax = u32(div(n, (5 - b(0x1c)) * 2));
          h('bd99e:' + low);
          wb(0x8c, r.eax);
          if (i8(r.eax) > 3) { h('bd9d7'); wb(0x8c, 3); }                    // untested
          put(get, set, d(0x8c));
        };
        r.edi = u32(wx(0x11c) + 5);
        if (wx(0x13c) < i32(r.edi)) { h('bd98a'); part(wx(0x13c) < 0xe, 0x13c, 0x0065db90); }
        part(wx(0x140) < 0xa, 0x140, 0x0065db50);
      }
      function steady() {
        const taste = k => liking(k);
        const more = by => wb(0x88, b(0x88) + by);
        c.under([1], () => wb(0x88, 0));
        r.edi = taste(1);
        if (m.i8(r.edi) > i32(rnd(4)) + 3) { h('bdac5'); wb(0x88, 1); }      // untested
        else if (!young() && wx(0xc0) > 0xf && m.u8(taste(1)) === 0) { h('bdb0d'); wb(0x88, 0xff); }
        r.edi = taste(8);
        if (m.i8(r.edi) > i32(rnd(4)) + 3) { h('bdb4d'); more(1); }          // untested
        else if (wx(0xc0) > 0xa && m.u8(taste(8)) === 0 && young()) { h('bdb96'); more(-1); }
        if (d(0x20) !== 0) {
          const f = m.i8(u32(d(0x20) + 0xa4));
          r.ebx = lo(r.ebx, f);
          if (f > i32(rnd(0x1f))) { h('bdbc7'); more(1); }
        }
        if (young()) {
          r.edi = u32(px(0x174));
          if (i32(r.edi) > i32(rnd(0x15))) { h('bdc00'); more(1); }
        }
        if (wx(0xc0) > 0xf || wx(0xc8) > 0xf) { h('bdc23'); wb(0x88, rnd(b(0x88) + 1)); }
        const by = b(0x88);
        r.ebx = lo(r.ebx, by);
        if (by !== 0) {
          h('bdc4d');
          const now = wx(0xc0);
          r.edi = d(0x88);
          const add = r.edi;
          if (now !== 0x14) {
            let ok = young();
            if (!ok) { const n = u32(rnd(0x15) + by); wd(0x8c, n); ok = wx(0xc0) < i32(n); }
            if (ok) { h('bdc9d'); put(0xc0, 0x00607ef0, add); }
          }
          if (wx(0xc8) !== 0x14) {
            let ok = young();
            if (!ok) { r.ebx = u32(rnd(0x15) + b(0x88)); ok = wx(0xc8) < i32(r.ebx); }
            if (ok) { h('bdcfe'); put(0xc8, 0x0065dc50, add); }
          }
        }
        let k = b(0x1c);
        r.ebx = lo(r.ebx, k);
        let more2 = true;
        if (k < 0) {
          r.edi = u32(wx(0x13c) + 2);
          if (wx(0x11c) > i32(r.edi)) { h('bdd46'); wb(0x1c, 0); more2 = false; }
          else {
            h('bdd4d');                                                      // untested
            r.edi = rnd(wx(0x11c));
            if (i32(r.edi) > i32(rnd(0x14))) { wb(0x1c, 0); more2 = false; }
            else { k = i8(rnd(k + 1) + k); r.ebx = lo(r.ebx, k); wb(0x1c, k); }
          }
        }
        if (more2 && k > 0 && wx(0x13c) > 0xf) { h('bdda5'); wb(0x1c, rnd(k)); }  // untested
        put(0x13c, 0x0065db90, d(0x1c));
        r.edi = u32(wx(0x11c) + 5);
        if (wx(0x13c) > i32(r.edi) && rnd(px(0x174)) === 0) {
          h('bde21');
          r.ebx = u32(wx(0x13c) & 0xff);
          r.ebx = lo(r.ebx, r.ebx - rnd(2));
          c.A(0x0065db90, w, r.ebx);
        }
        const n2 = r.edi = u32(2 * i16(d(0x28)));
        put(0xd0, 0x006b5c20, held(() => tenth(rnd(n2))));
        put(0x108, 0x0065dc10, held(() => { r.ebx = rnd(n2); return u32(div(r.ebx, i32(rnd(6)) + 0xa)); }));
        put(0x154, 0x006b5c60, held(() => tenth(rnd(n2))));
      }

      // 006bdf08: from thirty on
      function ageing() {
        const old = () => i8(c.X(p, 0x28, 0));
        if (old() < 0x1e) { h('bea0a'); return; }
        const oldest = old() > 0x25;
        const minus = (get, set) => { c.A(set, w, lo(c.X(w, get), r.eax - 1)); };
        const draw = (get, set, n, by) => {
          r.ebx = u32(wx(get) & 0xff);
          r.ebx = lo(r.ebx, r.ebx - rnd(n) - by);
          c.A(set, w, r.ebx);
        };
        const third = () => rnd(3) === 0;
        // the figure itself
        const figureDown = (n, by) => {
          r.edi = VW;
          r.ebx = u32(c.X(w, 4) & 0xffff);
          r.ebx = u32(r.ebx - rnd(n) - by);
          c.X(w, 0x17c, r.ebx);
        };
        const worn = k => {
          r.edi = p;
          r.ebx = rnd(ww(4));
          const n = ild(0x8c, wx(0x13c));
          return i32(r.ebx) > n + px(0x174) + k;
        };
        if (oldest) {
          // thirty-eight and more
          h('bdf3e');
          if (wx(0x98) === 0x14 || wx(0x9c) === 0x14) {
            if (ww(4) > 0x32 && (ww(4) > 0x64 || worn(0xa))) { h('be089'); figureDown(0x14, 0); }   // untested
          } else if (wx(0x8c) === 0x14 || wx(0x94) === 0x14 || wx(0x88) === 0x14 || wx(0x90) === 0x14) {
            if (ww(4) > 0x32 && (ww(4) > 0x8c || worn(0))) { h('be00f'); figureDown(0xa, 0); }
          }
          if (wx(0x104) > 0xf) { h('be0bc'); draw(0x104, 0x0065dbd0, 3, 0); }                      // untested
          else if (wx(0x104) > 5 && third()) { h('be0e4'); draw(0x104, 0x0065dbd0, 2, 0); }
          if (wx(0xb8) > 8) { h('be116'); draw(0xb8, 0x00607e70, 3, 1); }
          if (wx(0xb8) > 4 && third()) { h('be15a'); minus(0xb8, 0x00607e70); }
          if (wx(0x124) > 8) { h('be17c'); draw(0x124, 0x00607eb0, 3, 1); }
          // (the original puts the same figure back: no dec before 006be1cc)
          if (wx(0x124) > 4 && third()) { h('be1c0'); c.X(w, 0x124); c.A(0x00607eb0, w, r.eax); }  // untested
          if (wx(0xc0) > 0xa && third()) { h('be1f0'); minus(0xc0, 0x00607ef0); }
          if (wx(0x11c) > 4 && third()) { h('be222'); minus(0x11c, 0x0065dcd0); }
          if (wx(0x13c) > 7) { h('be246'); draw(0x13c, 0x0065db90, 3, 0); }
          else if (wx(0x13c) > 4 && third()) { h('be27f'); minus(0x13c, 0x0065db90); }             // untested
          // (the one figure is tested, the other is what is lowered: 006be2a5)
          if (wx(0x140) > 7) { h('be2a3'); draw(0x13c, 0x0065db50, 3, 0); }
          else if (wx(0x140) > 4 && third()) { h('be2d4'); minus(0x140, 0x0065db50); }
        } else if (old() > 0x22) {
          if (wx(0x98) === 0x14 || wx(0x9c) === 0x14) {
            if (ww(4) > 0x32 && (ww(4) > 0x8c || worn(0xa))) { h('be45a'); figureDown(0xa, 1); }
          } else if (wx(0x8c) === 0x14 || wx(0x94) === 0x14 || wx(0x88) === 0x14 || wx(0x90) === 0x14) {
            if (ww(4) > 0x8c && worn(0)) { h('be3cc'); figureDown(0xa, 0); }
          }
          if (wx(0x104) > 0x11 || (wx(0x104) > 0xa && third())) { h('be4ac'); draw(0x104, 0x0065dbd0, 2, 0); }
          for (const [get, set, a1, by, b1, c1] of [
            [0xb8, 0x00607e70, 0xf, 1, 0xa, 5], [0x124, 0x00607eb0, 0xf, 1, 0xa, 5],
            [0xc0, 0x00607ef0, 0x7f, 0, 0x7f, 0xa], [0x11c, 0x0065dcd0, 0x7f, 0, 0x7f, 8],
            [0x13c, 0x0065db90, 0x12, 1, 0xf, 8]]) {
            if (a1 === 0x7f) { if (wx(get) > c1 && third()) { h('be600:' + get); minus(get, set); } }
            else if (wx(get) > a1) { h('be4de:' + get); draw(get, set, 2, by); }
            else if (wx(get) > b1) { h('be50b:' + get); draw(get, set, 3, 0); }
            else if (wx(get) > c1 && third()) { h('be544:' + get); minus(get, set); }
          }
          if (wx(0x140) > 0xf) { h('be6e0'); draw(0x140, 0x0065db50, 3, 0); }
          else if (wx(0x140) > 0xa && third()) { h('be72b'); minus(0x140, 0x0065db50); }
        } else if (old() > 0x20) {
          if ((wx(0x98) === 0x14 || wx(0x9c) === 0x14) && ww(4) > 0x64 && worn(0x32)) { h('be7dd'); figureDown(6, 0); }  // untested
          for (const [get, set] of [[0xb8, 0x00607e70], [0x124, 0x00607eb0]]) {
            if (wx(get) > 0xf) { h('be810:' + get); draw(get, set, 2, 0); }
            else if (wx(get) > 0xa && third()) { h('be849:' + get); minus(get, set); }
          }
          if (wx(0xc0) === 0x14 && third()) { h('be8d8'); minus(0xc0, 0x00607ef0); }
          if (wx(0x11c) > 0xf && third()) { h('be90a'); minus(0x11c, 0x0065dcd0); }     // untested
          if (wx(0x13c) > 0x12 && third()) { h('be93c'); minus(0x13c, 0x0065db90); }
          if (wx(0x140) === 0x14 && !third()) { h('be976'); minus(0x140, 0x0065db50); }  // two times in three, unlike the others; untested
        } else if (old() > 0x1d) {
          if (wx(0xb8) > 0x12 && third()) { h('be9c4'); minus(0xb8, 0x00607e70); }      // untested
          if (wx(0x124) > 0x12 && third()) { h('be9f6'); minus(0x124, 0x00607eb0); }
        }
      }
    } finally { done(); }
  });

  // ---- a competition's player without an entry yet ------------------------------------

  // 007bc4b0 (thiscall on new memory; the player; ret 4): an empty entry
  def(0x007bc4b0, 1, 'u32', (R, t, p) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, m.u32(u32(p + 8)));
    m.w32(u32(t + 4), 0);
    for (let o = 8; o <= 0x15; o++) m.w8(u32(t + o), 0);
    m.w16(u32(t + 0x16), 0);
    m.w8(u32(t + 0x18), 0);                                                  // (+0x19 is left as it was)
    for (let o = 0x1a; o <= 0x24; o += 2) m.w16(u32(t + o), 0);
    m.w32(u32(t + 0x28), 0);
    return t;
  });
  // 007bc880 (on the competition's players; the player; ret 4): his entry
  // made and added; the order (+0x43) counts as lost
  def(0x007bc880, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const x = c.A(NEW, null, 0x2c);
    if (x === 0) { h('c8a4'); return 0; }                                    // untested
    r.esi = c.A(0x007bc4b0, x, p);
    c.X(u32(t + 8), 4, r.esi);
    m.w8(u32(t + 0x43), 0xfe);
    return r.esi;
  });

  // ---- a match of a tie: its day ------------------------------------------------------------

  // 00810be0 (on a cup's stage; a match, its tie's entry; ret 8): what the
  // match makes of a tie of more than one: 3 the first side goes on, 4 the
  // other, 1 level. Goals of a match given away (+0x6d, +0x73 are 0xa) are
  // set or raised by three
  def(0x00810be0, 2, 'u32', (R, t, x, e) => {
    const m = R.m, i = m.i16(u32(e));
    t = u32(t); x = u32(x);
    const g = o => m.u8(u32(x + o)), put = (o, v) => m.w8(u32(x + o), v & 0xff);
    const first = (i === -1 ? 0 : m.u32(u32(m.u32(u32(t + 0x20)) + 8 * i))) === m.u32(u32(x + 0x10));
    // the side of the entry, or the other
    const same = () => (first ? 3 : 4), other = () => (first ? 4 : 3);
    const how = g(0x4e);
    if (how === 1) {
      if (g(0x6d) === 0xa) { h('0c12'); put(0x1c, 0xfd); return other(); }   // untested
      h('0c25');                                                             // untested
      put(0x14, 0xfd);
      return same();
    }
    if (how === 2) {
      h('0c3a');                                                             // untested
      if (g(0x6d) === 0xa) put(0x1c, g(0x1c) + 3);
      else if (g(0x73) === 0xa) put(0x14, g(0x14) + 3);
      else { put(0x14, g(0x14) + 1); put(0x1c, g(0x1c) + 1); }
      return i8(g(0x14)) <= i8(g(0x1c)) ? other() : same();
    }
    if (g(0x6d) === 0xa) { h('0c7b'); return other(); }
    if (g(0x73) === 0xa) { h('0c8f'); return same(); }
    h('0c99');                                                               // untested
    return 1;
  });

  // 0074f1d0 (on a club): the hour the matches of some clubs (by their
  // number, vf +8) begin, or 0
  def(0x0074f1d0, 0, 'u32', (R, t) => {
    const k = caller(R, R.sp, regs(R, {})).X(t, 8);
    if (i32(k) > 0x7a2) {
      if (k === 0x7a3 || k === 0x7a5) { h('f201'); return 0x7d0; }           // untested
      return lo16(k - 0x7a5, 0);
    }
    if (k === 0x7a2 || k === 0xbc) { h('f1ec'); return lo16(k, 0x78a); }     // untested
    if (k === 0x7a0) { h('f201:2'); return lo16(0, 0x7d0); }                 // untested
    return lo16(k - 0x7a0, 0);
  });
  // 007a7150 (on a nation's hours; a match; ret 4): the hour of its matches:
  // by its own list (+0x4c), else by the weekday
  def(0x007a7150, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: x })), l = m.u32(u32(t + 0x4c));
    if (l !== 0) { const v = c.X(l, 4, x); if ((v & 0xffff) !== 0xffff) { h('7189'); return v; } }
    m.w32(u32(E - 0xc), 0x007a7173);                                        // the return address: 0080bce0's next call has bytes of it
    const day = c.A(0x00976090, u32(x + 0x24)), w = o => m.u16(u32(t + o));
    if ((day & 0xffff) === 1) { h('7179'); return w(0x12) !== 0xffff ? w(0x12) : w(0x10); }
    if ((day & 0xffff) === 7) { h('7185'); return lo16(day, w(0x10)); }
    h('7194');
    return lo16(day, w(0xe));
  });
  // 007b4400 (on a match; the weekday it is on; ret 4): its day and hour as
  // the home club likes them (its weekday +0x4a), when its nation allows
  def(0x007b4400, 1, 'none', (R, t, day) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t);
    const done = seh(R, E, 0x00a79b28);
    try {
      save(R, E - 0x18, 'ebx', 'ebp', 'esi', 'edi');
      const D = u32(t + 0x24), was = [m.u16(u32(D + 4)), m.u16(u32(D + 6)), m.u8(u32(D + 8))];
      const r0 = R.regs || {}, r = regs(R, { esi: t, edi: D, ebp: lo16(r0.ebp || 0, was[0]), ebx: lo16(r0.ebx || 0, was[1]) });
      const c = caller(R, S, r);
      m.w16(u32(S + 0x14), was[0]); m.w16(u32(S + 0x16), was[1]);
      m.w32(u32(S + 0x10), 0x00add61c);
      m.w8(u32(S + 0x18), was[2]);
      m.w32(u32(E - 4), 0);
      const club = o => m.u32(u32(t + o)), id = o => c.X(club(o), 8), comp = () => m.u32(u32(t + 4));
      const hour = () => c.A(0x0074f1d0, club(0x10)), set = v => c.A(0x00616590, D, v);
      if ((hour() & 0xffff) !== 0) {
        const month = () => c.A(0x00976160, D) & 0xff;
        if ((c.X(comp(), 8) === 0x204e1 && (month() === 7 || month() === 8 || month() === 4 || month() === 5))
            || c.X(comp(), 8) !== 0x204e1) { h('44a1'); set(hour()); }       // untested
      }
      if ((id(0x10) === 0x7a0 || id(0x10) === 0x7a3) && (id(0x18) === 0x7a0 || id(0x10) === 0x7a3)) {
        h('45e1');                                                           // untested
        m.w8(u32(t + 0x2c), 0x39);
        return;
      }
      const likes = m.i8(u32(club(0x10) + 0x4a));
      r.eax = lo16(r.eax, likes);
      if (likes === 0) { h('45e5'); return; }
      if (likes !== i16(day)) {
        if (likes !== 7 && likes !== 1 && likes !== 6) { h('45e5:2'); return; }
        h('4556');
        c.A(0x00977310, D, r.eax);
        const hours = () => m.u32(u32(c.X(comp(), 0x100) + 0x28));
        if (c.a(0x007a6db0, hours(), D, t) === 0) {
          h('4579');
          m.w16(u32(D + 6), was[1]); m.w16(u32(D + 4), was[0]); m.w8(u32(D + 8), was[2]);
          return;
        }
        if ((hour() & 0xffff) === 0) { h('45ae'); set(c.A(0x007a7150, hours(), t)); return; }
      } else if ((hour() & 0xffff) === 0) { h('45e5:3'); return; }
      h('451b');                                                             // untested
      set(hour());
    } finally { done(); }
  });

  // ---- a cup stage of a nation's clubs made anew -------------------------------------------

  const CLUBLIST = 0x00d54f2c;
  // 007b7600 (cdecl; the number of a division, a level or -1, a list): the
  // clubs of the division that had that place (+0x88, +0x8c) added; ax: how
  // many
  def(0x007b7600, 3, 'u32', (R, _, id, level, out) => {
    const m = R.m, E = R.sp, CNT = u32(E - 8);
    save(R, E - 8, 'ebp');
    const L = m.u32(CLUBLIST), n = m.i32(u32(m.u32(L) + 8));
    save(R, E - 0xc, 'edi');
    m.w32(CNT, 0);
    m.w32(u32(E - 4), n);
    if (n <= 0) return 0;                                                    // untested
    save(R, E - 0x10, 'ebx', 'esi');
    const r = regs(R, { ebp: L, ebx: u32(out) }), c = caller(R, E - 0x18, r);
    level &= 0xff;
    for (let i = 0; i < n; i++) {
      r.edi = i;
      const l = m.u32(L), x = r.esi = i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : 0;
      if (c.A(CHIEF, x) === 0) continue;
      const d = m.u32(u32(x + 0x88));
      if (d === 0 || c.X(d, 8) !== u32(id)) continue;
      if (m.u8(u32(x + 0x8c)) !== level && level !== 0xff) continue;
      h('766b');
      c.X(out, 4, x);
      m.w32(CNT, m.u32(CNT) + 1);
    }
    return lo16(n, m.u16(CNT));
  });
  // 007ffc90 (on a list of pointers; one; ret 4): put at its end, by 0x38
  // more when it is full
  def(0x007ffc90, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    let room = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === room) {
      h('fc9f');
      room = (room + 0x38) & 0xffff;
      m.w16(u32(t + 0xc), room);
      m.w32(u32(t + 4), c.A(REALLOC, HEAP, m.u32(u32(t + 4)), 4 * i16(room)));
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), x);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });
  // 007b5a20 (on a competition; a club, a kind, which of its stages, two
  // more; ret 0x14): the club handed on to that stage (+0x70), by its class
  def(0x007b5a20, 5, 'u8', (R, t, club, kind, n, a4, a5) => {                // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const x = r.esi = c.X(u32(t + 0x70), 0x24, n);
    if (x !== 0) {
      if (c.x(x, 0x40) !== 0) return c.A(0x007e9ba0, x, club, a4, a5) & 0xff;
      if (c.x(x, 0x44) !== 0) { h('5a69'); return c.A(0x00819da0, x, club, a4, a5) & 0xff; }
    }
    h('5a84');
    c.X(t, 8);
    return 0;
  });
  // 007e9ba0 (on a stage; a club, its new state +0x40 or -1 (then only the
  // bit 2 of +0x44), a byte; ret 0xc): the state of the club's row (+0x1c,
  // 0x48 each, number +0x20) set and what follows from it; 0 when the club is
  // not in it or its state is 4 already
  def(0x007e9ba0, 3, 'u8', (R, t, club, state, b2) => {                      // untested
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); state = state & 0xff;
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x10), r), L = () => m.u32(u32(t + 0x1c));
    m.w8(u32(E - 4), 0);
    const n = m.i8(u32(t + 0x20));
    let i = 0;
    if (n > 0) r.esi = club;
    while (i < n && m.u32(u32(L() + 0x48 * i)) !== club) i++;
    if (i >= n) return 0;
    const o = r.esi = 0x48 * i, was = m.u8(u32(L() + o + 0x40));
    m.w8(u32(E + 4), was);
    if (was === 4) { h('9bd4'); return 0; }
    r.ebx = lo(r.ebx, state);
    if (state === 0xff) { h('9c00'); const f = u32(L() + o + 0x44); m.w8(f, m.u8(f) | 2); m.w8(u32(E - 4), 1); }
    else { m.w8(u32(L() + o + 0x40), state); m.w8(u32(L() + o + 0x41), b2); }
    c.A(0x007e7190, t, u32(L() + o), NONE, m.u32(u32(E - 4)), 1);
    const comp = () => c.X(t, 0x34), shown = () => m.u8(0x00d54f74) !== 0;
    if (state === 1 || state === 6) {
      if (state === 1) {
        h('9c70');
        const who = shown() ? m.u32(u32(L() + o)) : 0;
        c.A(0x007b4ee0, c.under([who], comp), who);
      } else h('9cad');
      c.A(0x007e3c10, t, u32(L() + o));
      return 1;
    }
    if (state === 4) {
      h('9c38');
      const who = r.esi = shown() ? m.u32(u32(L() + o)) : 0;
      c.A(0x007b4f60, c.under([who], comp), who);
    }
    if ((state === 4 || state === 3) && (was === 5 || was === 1 || was === 2)) { h('9cd8'); m.w8(u32(t + 0x2a), 1); m.w8(u32(t + 0xa), 1); }
    return 1;
  });
  // 007e3c10 (on a stage; a club's row; ret 4): its bit 0x40 of +0x44 set, the
  // first time told to the competition (007b5000)
  def(0x007e3c10, 1, 'none', (R, t, row) => {                                // untested
    const m = R.m, f = u32(row + 0x44), was = m.u16(f);
    if ((was & 0x40) !== 0) return;
    m.w16(f, was | 0x40);
    const c = caller(R, R.sp, regs(R)), who = m.u8(0x00d54f74) !== 0 ? m.u32(row) : 0;
    c.A(0x007b5000, c.under([who], () => c.X(t, 0x34)), who);
  });
  // 00819da0 (on a stage of groups; the same three; ret 0xc): the group
  // (+0x28, number +0x30) that has the club
  def(0x00819da0, 3, 'u8', (R, t, club, state, b2) => {                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const L = u32(t + 0x28), r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r);
    m.w8(u32(E - 4), 0);
    if (m.i8(u32(t + 0x30)) > 0) { r.ebp = u32(club); r.ebx = u32(state); r.esi = L; }
    for (let i = 0; i < m.i8(u32(t + 0x30)); m.w8(u32(E - 4), ++i)) {
      const g = c.under([club, state, b2], () => c.X(L, 0x24, m.u32(u32(E - 4))));
      if ((c.A(0x007e9ba0, g, club, state, b2) & 0xff) !== 0) return 1;
    }
    return 0;
  });
  // 007b5ae0 (on a competition; a club, a kind, a second, whether it may be
  // there twice; ret 0x10): the club to the list +0xec
  def(0x007b5ae0, 4, 'none', (R, t, x, kind, k2, twice) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: x, ebp: t }), c = caller(R, E - 0x10, r), L = u32(t + 0xec);
    if ((twice & 0xff) === 0) {
      r.edi = 0;
      for (let i = 0; i16(i) < m.i16(u32(t + 0xf4)); r.edi = ++i) {
        r.esi = L;
        if (m.u32(c.X(L, 0x24, i)) === x && m.u8(u32(c.X(L, 0x24, i) + 5)) === (k2 & 0xff)) { h('5b6d'); return; }   // untested
      }
    }
    // operator new saves esi and edi (the places looked through): the round
    // made next copies three bytes of that slot it never set
    if (r.esi !== undefined && r.esi !== null) m.w32(u32(E - 0x1c), r.esi);
    if (r.edi !== undefined && r.edi !== null) m.w32(u32(E - 0x20), r.edi);
    const e = c.A(NEW, null, 8);
    if (e !== 0) { m.w8(u32(e + 5), k2); m.w32(e, x); m.w8(u32(e + 4), kind); }
    c.X(L, 4, e);
  });
  // 007ff2a0 (on a competition; a list of clubs; ret 4): each to its list by
  // the place it had (+0x8c): kinds 4 to 6
  def(0x007ff2a0, 1, 'none', (R, t, l) => {
    const m = R.m, E = R.sp;
    t = u32(t); l = u32(l);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const n = m.u16(u32(l + 8)), r = regs(R, { ebp: t, edi: l, esi: 0 }), c = caller(R, E - 0x10, r);
    r.ebx = lo16(r.ebx, n);
    for (let i = 0; i < i16(n); r.esi = ++i) {
      const x = c.X(l, 0x24, i), k = m.u8(u32(x + 0x8c));
      if (k > 2) { h('f2f5'); continue; }                                    // untested
      m.w8(u32(E + 4), 4 + k);
      c.A(0x007b5ae0, t, x, m.u32(u32(E + 4)), 1, 0);
    }
  });
  // 0080ee00 (on a stage; a team, its entry or -1; ret 8): the team of the
  // entry, or of the first without one
  def(0x0080ee00, 2, 'none', (R, t, x, i) => {
    const m = R.m, n = m.i16(u32(t + 0x24)), l = m.u32(u32(t + 0x20));
    if (i16(i) >= 0 && i16(i) < n) { h('ee10'); m.w32(u32(l + 8 * i16(i)), x); return; }
    h('ee20');                                                               // untested
    if (n > 0) saveReg(R, u32(R.sp - 4), 'esi');
    for (let k = 0; k < n; k++) if (m.u32(u32(l + 8 * k)) === 0) { m.w32(u32(l + 8 * k), x); return; }
  });
  // 007b5170 (on a competition): how many sides its groups have (vf +0xcc);
  // in ax
  def(0x007b5170, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, G = u32(E - 0x11), IX = u32(E - 0x10), N = u32(E - 0xc);
    t = u32(t);
    save(R, E - 0x14, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, E - 0x20, r);
    c.X(t, 0xcc, NONE, 0, G);
    r.ebx = lo(r.ebx, 0);
    m.w8(IX, 0);
    let i = 0;
    if (m.i8(G) > 0) {
      do {
        c.X(t, 0xcc, m.u32(IX), N, 0);
        r.edi = u32(r.edi + m.u32(N));
        r.ebx = lo(r.ebx, ++i);
        m.w8(IX, i);
      } while (i < m.i8(G));
    }
    return lo16(r.eax, r.edi);
  });
  // 007b98b0 (on a competition; a list of clubs or 0 for its first stage's;
  // three marks; ret 0x10): its clubs' ratings (+0x84, made when there are
  // none): each club's standing, moved by where it was in the last season
  def(0x007b98b0, 4, 'none', (R, t, clubs, k1, k2, k3) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c), I = u32(E + 4), KEPT = u32(E - 0x20);
    t = u32(t); clubs = u32(clubs);
    const done = seh(R, E, 0x00a79d63);
    try {
      save(R, E - 0x24, 'ebp', 'esi');
      const r = regs(R, { ebp: t, esi: 0 }), c = caller(R, E - 0x2c, r);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, VEC); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      const S84 = u32(t + 0x84);
      if (m.u32(S84) === 0) {
        h('98f0');
        const p = c.A(NEW, null, 0x644);
        m.w32(KEPT, p);
        m.w8(u32(E - 4), 1);
        const o = p !== 0 ? c.A(0x007c5190, p, t) : 0;
        m.w8(u32(E - 4), 0);
        m.w32(S84, o);
        if (o === 0) { c.A(0x004fd420, L); return; }                         // untested
      }
      save(R, E - 0x2c, 'edi');
      c.esp = u32(E - 0x30);
      let l = r.edi = clubs;
      if (l === 0) {
        l = r.edi = L;
        if (m.u8(u32(t + 0x78)) === 0) { h('9955'); c.A(0x004fd420, L); return; }   // untested
        h('9972');
        c.X(c.X(u32(t + 0x70), 0x24, 0), 0x1c, L);
      }
      save(R, E - 0x30, 'ebx');
      c.esp = u32(E - 0x34);
      const cnt = () => m.i16(u32(l + 8));
      r.ebx = 0;
      m.w32(I, 0);
      for (let i = 0; i16(i) < cnt(); r.ebx = ++i, m.w32(I, i)) {
        const x = r.esi = c.X(l, 0x24, i);
        if (x === 0) { h('9a4d'); continue; }                                // untested
        const e = c.A(0x007c3e50, m.u32(S84), x, 1);
        let v = m.u16(u32(x + 0x48));
        r.ebx = lo16(i, v);
        m.w32(KEPT, e);
        if (c.x(t, 0x38) !== 0 && m.u32(u32(x + 0x38)) !== 0) {
          const o = m.u32(u32(x + 0x38)), n = cnt(), lv = m.i16(u32(t + 0x60));
          if (o === t) {
            h('99df');
            const up = div(n, 2) - m.i8(u32(x + 0x3c)) | 0;
            m.w32(u32(E - 0x24), up);
            v += Math.imul(up, div(lv * 200, n));
          } else {
            const higher = m.i16(u32(o + 0x60)) > lv;
            h('9a0d:' + higher);
            v += Math.imul(div(higher ? lv * 200 : -lv * 200, n), div(n, 4));
          }
        }
        m.w16(u32(e + 4), v & 0xffff);
      }
      r.esi = 0;
      const have = m.u16(u32(m.u32(S84) + 0x20));
      r.edi = lo16(l, have);
      const need = c.A(0x007b5170, t) & 0xffff;
      if (have !== need && (k1 & 0xffff) !== 0xffff && i16(have) < i16(need)) {
        // the empty places: rows without a club, rated from k2 over k1 to k3
        h('9a93');
        let left = i16(need) - i16(have), v = u32(k2), j = 0;
        const half = div(left, 2), step = i16(half) || 1;
        m.w32(u32(E - 0x20), half); m.w32(u32(E + 4), u32(i16(k1))); m.w32(u32(E + 8), 0);
        r.esi = u32(left);
        for (let n = left & 0xffff; n > 0; n--) {
          r.ebx = v; r.edi = n;
          m.w16(u32(c.A(0x007c3b50, m.u32(S84), 0) + 4), v);
          v = u32(v + div(j < left ? i16(k1) - i16(k2) : i16(k3) - i16(k1), step));
          left--;
          r.esi = u32(left);
          m.w32(u32(E + 8), ++j);
        }
        r.ebx = v;
        r.esi = 0;
      }
      r.edi = m.u32(0x00ab51dc);
      drop(c, m, L);
    } finally { done(); }
  });
  // 007b9b70 (on a competition): the ratings of its first stage's clubs, in
  // order; each is given its group (+6)
  def(0x007b9b70, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, G = u32(E - 0x11), IX = u32(E - 0x10), N = u32(E - 0xc);
    t = u32(t);
    save(R, E - 0x14, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x18, r), all = () => m.u32(u32(t + 0x84));
    c.A(0x007b98b0, t, 0, NONE, NONE, NONE);
    if (all() === 0) return;                                                 // untested
    const l = m.u32(u32(all() + 0x1c)), n = m.i16(u32(all() + 0x20));
    if (l !== 0 && n >= 2) c.A(QSORT, null, l, n, 4, 0x007bd150);
    save(R, E - 0x18, 'ebx', 'edi');
    c.esp = u32(E - 0x20);
    const have = m.u16(u32(all() + 0x20));
    r.edi = lo16(r.edi, have);
    const need = r.ebx = c.A(0x007b5170, t);
    c.X(t, 0xcc, NONE, 0, G);
    if (i16(have) < i16(need)) { h('9c43'); return; }                        // untested
    r.ebx = lo(need, 0);
    r.edi = 0;
    m.w8(IX, 0);
    if (m.i8(G) <= 0) return;                                                // untested
    save(R, E - 0x20, 'ebp');
    c.esp = u32(E - 0x24);
    let g = 0;
    do {
      c.X(t, 0xcc, m.u32(IX), N, 0);
      r.ebp = 0;
      for (let j = 0; i16(j) < m.i16(N); r.ebp = ++j, r.edi = u32(r.edi + 1)) {
        const e = c.X(u32(all() + 0x18), 0x24, r.edi);
        if (e !== 0) m.w8(u32(e + 6), g);
      }
      r.ebx = lo(r.ebx, ++g);
      m.w8(IX, g);
    } while (g < m.i8(G));
    return m.u8(G);                                                         // (what al holds)
  });
  // 008017b0 (on a competition; the stage filled, the one that asks; ret 8): the entries of its stage
  // of 0x1e: the clubs that had places 3, 2 and 1 of its division, filled up
  // to 0x38 with clubs of the nation without one; their ratings
  def(0x008017b0, 2, 'none', (R, t, to, stage) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c);
    t = u32(t); to = u32(to); stage = u32(stage);
    const done = seh(R, E, 0x00a7d7c8);
    try {
      save(R, E - 0x1c, 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, edi: t }), c = caller(R, E - 0x28, r), VT = 0x00c285dc;
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, VT); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      if (c.X(m.u32(u32(stage + 0x1c)), 8) === 0x1e) {
        save(R, E - 0x28, 'ebx');
        c.esp = u32(E - 0x2c);
        for (const k of [3, 2, 1]) c.A(0x007b7600, null, c.under([k, L], () => c.X(t, 8)), k, L);
        const cnt = () => m.i16(u32(L + 8)), all = () => m.i32(u32(m.u32(m.u32(CLUBLIST)) + 8));
        if (cnt() < 0x38) {
          h('1850');
          r.ebx = 0;
          for (let i = 0; i < all() && cnt() < 0x38; r.ebx = ++i) {
            const x = r.esi = c.A(0x00732240, CLUBS, i);
            if (c.A(CHIEF, x) === 0 || c.A(HIS, x) === 0) continue;
            if (m.u32(u32(c.A(CHIEF, x) + 0x88)) !== m.u32(u32(t + 0x48))) continue;
            if (m.u32(u32(x + 0x88)) !== 0 || m.u32(u32(x + 0x90)) !== 0) continue;
            h('18ad');
            c.A(0x007ffc90, L, x);
            c.A(0x0074ec80, x, t);
            c.A(0x0074ec90, x, 3);
          }
        }
        c.A(0x007ff2a0, t, L);
        r.esi = 0;
        if (cnt() > 0) {
          r.ebx = to;
          for (let i = 0; i < cnt(); r.esi = ++i) c.A(0x0080ee00, to, c.under([i], () => c.X(L, 0x24, i)), i);
        }
        c.A(0x007b98b0, t, L, NONE, NONE, NONE);
        c.A(0x007b9b70, t);
        r.ebx = regs(R, {}).ebx;
        c.esp = u32(E - 0x28);
      } else h('1927');                                                      // untested
      r.esi = m.u32(0x00ab51dc);
      m.w32(L, VT);
      if (m.u32(u32(L + 4)) !== 0) { c.A(FREE, null, m.u32(u32(L + 4))); m.w32(u32(L + 4), 0); }
      m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0);
      m.w32(L, VEC_BASE);
    } finally { done(); }
  });
  // 007bd150 (a comparator): by the rating +4, the highest first
  def(0x007bd150, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    return u32(m.i16(u32(m.u32(u32(b)) + 4)) - m.i16(u32(m.u32(u32(a)) + 4)));
  });
  // 00722e30 (a comparator): by the byte vf +0x170, the lowest first
  def(0x00722e30, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi', 'edi');
    const x = m.u32(u32(a)), y = m.u32(u32(b)), r = regs(R, { esi: y, ebx: 0, edi: 0 }), c = caller(R, E - 0xc, r);
    if (x !== 0) r.ebx = u32(i8(c.X(x, 0x170)) & 0xffff);
    const v = y !== 0 ? i8(c.X(y, 0x170)) : 0;
    return u32(i16(r.ebx) - v);
  });

  // ---- an injured player's treatment, the players' positions ------------------------------

  // 007852c0, 007852d0 (on an injury): its +0x10, its byte +0x14
  def(0x007852c0, 1, 'u32', (R, t, v) => { R.m.w32(u32(t + 0x10), v); return u32(v); });
  def(0x007852d0, 1, 'u8', (R, t, v) => { R.m.w8(u32(t + 0x14), v); return lo(eaxIn(R), v); });
  // 0055c220 (on a news message; ret 0x10): its four values +0x20 .. +0x29
  def(0x0055c220, 4, 'none', (R, t, a, b, c1, d) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x20), a); m.w32(u32(t + 0x24), b);
    m.w8(u32(t + 0x28), c1); m.w8(u32(t + 0x29), d);
  });
  // 005d5fd0 (cdecl): the part of the byte 00d0d320
  def(0x005d5fd0, 0, 'u32', R => caller(R, R.sp, regs(R, {})).A(PART, null, R.m.u8(0x00d0d320)));
  // 005d5dc0 (on a news message): it made
  def(0x005d5dc0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, E - 4, regs(R, { esi: t })).A(0x004b3380, t);
    m.w32(t, 0x00bed32c); m.w32(u32(t + 4), 0x00bed320);
    m.w16(u32(t + 0x78), 0); m.w32(u32(t + 0x74), 0x00ab5410);
    for (const o of [0x58, 0x5c, 0x60, 0x6c, 0x64]) m.w32(u32(t + o), 0);
    m.w8(u32(t + 0x68), 0); m.w16(u32(t + 0x6a), 0);
    return t;
  });
  // 00549ef0 (on that message; a person, his team, a kind, days, a value;
  // ret 0x14): filled in
  def(0x00549ef0, 5, 'none', (R, t, x, team, kind, days, v) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    t = u32(t); x = u32(x); team = u32(team);
    save(R, E - 8, 'esi');
    const c = caller(R, S, regs(R, { esi: t })), d = (o, w) => m.w32(u32(t + o), w);
    d(0x58, team); d(0x5c, x); d(0x60, v);
    d(0x64, team !== 0 ? m.u32(u32(team + 0x9c)) : 0);
    const born = c.X(x, 0x60);
    m.w16(u32(t + 0x6a), days);
    d(0x7c, born);
    m.w8(u32(t + 0x68), kind);
    d(0x6c, m.u32(u32(x + 8)));
    const his = () => c.A(0x007220f0, x);
    if (his() !== 0 && c.X(his(), 0x80) !== 0) {
      h('9f72');
      const w = his(), D = c.under([u32(E - 8)], () => c.X(w, 0x80));
      m.w16(u32(t + 0x78), m.u16(u32(c.A(0x0071e9d0, D, u32(E - 8)) + 4)));
    } else h('9fa0');
    c.A(0x0042e010, u32(t + 0x20), t, m.u32(u32(t + 0x5c)), 0x64697370);
  });
  // 005d6070 (on the holidays; a person, 4 or another kind; ret 8): a player
  // sent away: three of his marks a little down, the day he is back noted,
  // news of it
  def(0x005d6070, 2, 'none', (R, t, s, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0xb8), MSG = u32(S + 0x2c);
    s = u32(s);
    const done = seh(R, E, 0x00a61e8b);
    try {
      save(R, E - 0xa8, 'ebp');
      const w = (o, v) => m.w32(u32(S + o), v), g = o => m.u32(u32(S + o));
      w(0x24, t);
      const r = regs(R, {}), c = caller(R, E - 0xac, r);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.ebp = 0;
      w(0x28, news);
      if (news === 0) return;                                                // untested
      const o = c.A(NEW, null, 0xc);
      w(0x20, o);
      if (o === 0) return;                                                   // untested
      save(R, E - 0xac, 'esi', 'edi');
      c.esp = u32(E - 0xb4);
      r.esi = s; r.edi = u32(o + 4);
      m.w32(u32(o + 4), DATE_VT); m.w16(u32(o + 0xa), 0x76c); m.w16(u32(o + 8), 0);
      if (s === 0 || c.x(s, 0x144) !== 0) { h('63a1'); return; }             // untested
      const p = r.esi = c.A(0x00722050, s);
      if (p === 0) return;                                                   // untested
      const VB = (slot, ...a) => c.X(vb(m, p, 4), slot, ...a);
      if ((VB(0xcc) & 0xff) !== 0 || VB(0x90) === 0) { h('63a1:2'); return; }   // untested
      const team = c.A(0x0074d2e0, VB(0x90));
      w(0x14, team);
      if (team === 0) return;                                                // untested
      const boss = c.A(0x00753030, team);
      if (boss !== 0) { h('6175'); r.ebp = vb(m, boss, 4); }
      save(R, E - 0xb4, 'ebx');
      c.esp = S;
      r.ebx = u32(kind);
      const four = (kind & 0xff) === 4;
      h('618c:' + four);
      c.X(p, 0x1ac, four ? 4 : 1);
      for (const [get, put, ra] of [[0x10, 0x184, 0x005d61e3], [0x14, 0x18c, 0x005d622d], [0xc, 0x188, 0x005d6277]]) {
        const n = c.A(RAND, RNG, 0x29);
        w(0x10, n);
        w64(m, S + 0x18, f64(m, 0x00ab62b8) - i32(n) * f64(m, 0x00be8af8));
        const v = i16(c.X(p, get));
        w(0x10, v);
        c.X(p, put, r.eax = u32(ftolAt(R, S, ra, v * f64(m, S + 0x18))));
      }
      if (r.ebp !== 0) { h('6286'); VB(0x1c0, r.ebp, 0x32, 0); }
      m.w32(o, m.u32(u32(s + 8)));
      m.w16(u32(o + 0xa), m.u16(0x00d54f9e)); m.w16(u32(o + 8), m.u16(0x00d54f9c));
      const days = r.ebp = u32(four ? c.A(RAND, RNG, 0x1f) + 2 : c.A(RAND, RNG, 0x96) + 0x15);
      const to = c.A(0x009761a0, u32(o + 4), days);
      m.w16(u32(o + 0xa), m.u16(u32(to + 6))); m.w16(u32(o + 8), m.u16(u32(to + 4)));
      c.X(m.u32(u32(g(0x24) + 0xc)), 4, o);
      c.A(0x005d5dc0, MSG);
      m.w32(u32(E - 4), 0);
      if (four) c.A(0x00549ef0, MSG, vb(m, p, 4), team, 4, NONE, 0);
      else c.A(0x00549ef0, MSG, vb(m, p, 4), team, r.ebx, days, 0);
      const who = c.under([9, 0], () => c.A(0x007ce5c0, vb(m, p, 4)));
      c.A(0x0064ffd0, news, MSG, who, 9, 0);
      m.w32(u32(E - 4), NONE);
      m.w32(MSG, 0x00bed32c); m.w32(u32(MSG + 4), 0x00bed320);
      c.A(0x004b33e0, MSG);
    } finally { done(); }
  });

  // 00608840 (on the injuries; a player, one with its kind at +4; ret 8):
  // how he takes one of the kinds 0x4f, 0x50 (his injury's length) and 0x52
  // (his wishes to leave, his marks), with news of it
  def(0x00608840, 2, 'none', (R, t, s, inj) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c), MSG = u32(S + 0x14);
    s = u32(s); inj = u32(inj);
    const done = seh(R, E, 0x00a67088);
    try {
      save(R, E - 0x3c, 'ebx', 'esi');
      if (s === 0 || inj === 0) return;                                      // untested
      save(R, E - 0x44, 'ebp');
      const kind = m.u32(u32(inj + 4));
      m.w32(u32(E + 8), kind);
      if (kind === 0) return;                                                // untested
      save(R, E - 0x48, 'edi');
      const r = regs(R, { ebx: 0, esi: s, ebp: kind }), c = caller(R, S, r);
      const wd = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v);
      const G = u32(S + 0x54 - 4);
      c.A(0x0074b770, MSG);
      wd(0x14, 0x00bf3204); wd(0x18, 0x00bf31f8); wd(0x38, 0); wd(0x34, 0);
      b(0x3c, 0); b(0x3d, 0); wd(0x48, 0); m.w8(G, 0); b(0x10, 0);
      const cur = r.edi = c.A(0x00769100, s);
      if (cur === 0) return;                                                 // untested
      const rnd = n => c.A(RAND, RNG, n), VB = (slot, ...a) => c.X(vb(m, s, 4), slot, ...a);
      const mark = slot => i8(VB(slot));
      // his manager, a person: told, by the kind of message
      const chief = () => (VB(0x98) === 0 ? 0 : c.A(0x00753030, r.eax));
      const chiefVb = () => { const w = c.A(0x00753030, VB(0x98)); return w === 0 ? 0 : vb(m, w, 4); };
      const angry = () => {
        if (chief() !== 0 && i32(rnd(mark(0x16c))) > 5) { h('8b45'); VB(0x1bc, chiefVb(), 0x32, 0); }
      };
      const step = (slot, set, by) => {
        const v = VB(slot);
        r.edi = m.u32(vb(m, s, 4));
        VB(set, lo(v, v + by));
      };
      const own = () => { if (i8(c.X(s, 0x15c)) > 1) { h('8cf4'); const v = c.X(s, 0x15c); c.A(0x005d5d80, s, lo(v, v - 1)); } };
      if (m.u8(u32(kind + 0x2d)) === 0xc) {
        const v = r.ebx = rnd(0x7d00), length = n => c.A(0x007852d0, cur, n);
        const what = () => c.X(kind, 8);
        if (what() === 0x52) {
          r.ebx = lo(v, 0);
          const d = r.edi = VB(0xdc);
          if (d === 0) { h('8f04'); b(0x10, 1); m.w8(G, 0); } else {
            for (const f of [0x20000, 0x20, 0x40]) {
              if ((m.u32(u32(d + 0x28)) & f) === 0) continue;
              const n = r.ebp = rnd(mark(0x174));
              if (i32(n) > i32(rnd(0x19))) { h('8959:' + f); c.A(0x007630c0, d, f, 0); r.ebx = lo(r.ebx, 1); }
            }
            const less = r.ebx & 0xff;
            if (less !== 0 || rnd(mark(0x174)) !== 0) { h('8a33'); c.A(0x0052c560, d, 0xf); }
            if (less !== 0) {
              const old = m.u32(u32(d + 0x28)) & 0x2000;
              m.w8(G, 2);
              if (old !== 0) {
                h('8a5b');
                c.A(0x007630c0, d, 0x2000, 0);
                if (chief() !== 0) { h('8a9f'); VB(0x1c4, chiefVb()); }
              }
              angry();
            } else {
              let away = false;
              if ((VB(0xcc) & 0xff) !== 0 && mark(0x16c) < 0xc) {
                const n = r.edi = rnd(mark(0x16c));
                away = i32(n) < i32(rnd(5));
              }
              if (away) {
                h('8bee');
                const who = c.under([4], () => c.A(0x007ce5c0, vb(m, s, 4)));
                const hol = c.under([who, 4], () => c.A(0x005d5fd0, null));
                c.A(0x005d6070, hol, who, 4);
                m.w8(G, 3);
              } else { h('8c13'); m.w8(G, 0); }
            }
            // his marks after it
            const V4 = r.ebp = vb(m, s, 4);
            b(0x10, 1);
            r.edi = lo16(r.edi, mark(0x16c));
            r.edi = u32(r.edi + lo16(V4, i8(c.X(V4, 0x174))));
            if (i16(c.X(s, 0x10)) > 0x1c52) { h('8c5c'); r.edi = u32(r.edi - 5); }
            const n = r.edi = rnd(i16(r.edi));
            if (i32(n) < i32(rnd(0x14))) {
              const k = rnd(4);
              h('8c83:' + Math.min(k, 2));
              if (k === 0) {
                if (mark(0x164) < 0x14) step(0x164, 0x184, 1);
                if (mark(0x17c) > 1) step(0x17c, 0x19c, -1);
                own();
                if (mark(0x16c) > 1) step(0x16c, 0x18c, -1);
              } else if (k === 1) {
                if (mark(0x164) < 0x14) step(0x164, 0x184, 1);
                if (mark(0x16c) > 1) step(0x16c, 0x18c, -1);
              } else {
                if (mark(0x17c) > 1) step(0x17c, 0x19c, -1);
                own();
              }
            }
            r.ebp = kind;
          }
          if (chief() !== 0) { h('8de0'); VB(0x1c4, chiefVb()); }
          angry();
        } else if (what() === 0x50) {
          if (i16(v) < 0x7530) { h('8f27'); c.A(0x007852c0, cur, NONE); length(0); m.w8(G, 2); }
          else if (rnd(5) === 0) { h('8f53'); m.w8(G, 3); const n = rnd(4); length(lo(n, n + 1)); }
          else { h('8fae'); m.w8(G, 1); length(0); }
        } else if (what() === 0x4f) {
          if (i16(v) < 0x733c) { h('8f8b'); m.w8(G, 2); c.A(0x007852c0, cur, NONE); length(0); }
          else if (i16(v) < 0x7530) { h('8fae:2'); m.w8(G, 1); length(0); }  // untested
          else { h('8fc1'); m.w8(G, 0); }
        }
      }
      const news = r.edi = c.A(PART, null, m.u8(0x00d0d30e));
      const rest = [kind, m.u32(G), m.u32(u32(S + 0x10))];
      c.A(0x0055c220, MSG, c.under(rest, () => c.A(0x007ce5c0, vb(m, s, 4))), ...rest);
      c.A(0x0064ffd0, news, MSG, c.under([1, 0], () => c.A(0x007ce5c0, vb(m, s, 4))), 1, 0);
    } finally { done(); }
  });

  // 0067d5e0 (on the lists of players by position; whether the loading bar
  // moves; ret 4): sixteen lists of (number, club, wage, nation, -) made anew:
  // one by each mask of positions, the last for those who are staff
  // (the order they are asked for in)
  const ASK = [0, 1, 2, 3, 4, 5, 7, 6, 8, 10, 9, 11, 13, 12, 14];
  let given = null;
  const masks = () => {
    if (given) return given;
    const asked = [imm(0x0067d70c), imm(0x0067d71c), ...imms(0x0067d72c, 0x13, 12, 4), imm(0x0067d810)];
    return given = ASK.map((_, k) => asked[ASK.indexOf(k)]);
  };
  def(0x0067d5e0, 1, 'none', (R, t, bar) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50);
    t = u32(t);
    const done = seh(R, E, 0x00a6b230);
    try {
      save(R, E - 0x40, 'ebx', 'ebp', 'esi', 'edi');
      const w = (o, v) => m.w32(u32(S + o), v), g = o => m.u32(u32(S + o));
      const r = regs(R, { esi: t, edi: 0 }), c = caller(R, S, r);
      const at_ = k => u32(t + 0xc + 4 * k), inc = k => m.w32(at_(k), m.u32(at_(k)) + 1);
      w(0x1c, 0);
      w(0x20, c.A(PART, null, m.u8(0x00d0d309)));
      const L = r.ebx = m.u32(PEOPLE);
      w(0x18, L);
      if (L === 0) no(0x0067d626);
      const all = () => m.i32(u32(m.u32(L) + 8));
      const staff = x => {
        if (x === 0) return false;
        const V4 = vb(m, x, 4);
        return c.a(0x00722560, null, c.under([0], () => c.X(V4, 0x9c)), 0) === 0 && c.a(0x00722550, null, c.X(V4, 0x9c)) === 0;
      };
      for (let k = 0; k < 16; k++) m.w32(at_(k), 0);
      w(0x14, 0);
      for (let i = 0; i < all(); w(0x14, ++i)) {
        const x = r.ebp = c.X(m.u32(L), 0x24, i);
        if (x === 0 || c.x(x, 0x144) !== 0) { h('d81f'); continue; }
        const f = r.ebx = c.A(0x00722010, x);
        if (staff(f)) { h('d6f7'); inc(15); }
        const p = r.ebx = c.A(0x00722050, x);
        if (p === 0) continue;
        for (const k of ASK) if (c.a(0x00728920, p, masks()[k]) !== 0) inc(k);
      }
      r.ebp = m.u32(at_(8));
      let total = 0;
      for (let k = 0; k < 16; k++) total = u32(total + m.u32(at_(k)));
      const size = r.ebx = u32(total * 20 + 0x40), tab = c.A(ALLOC, null, size);
      if (tab === 0) no(0x0067d89e);
      m.w32(u32(t + 0x4c), tab);
      let sum = 0;
      for (let k = 0; k < 16; k++) {
        m.w32(u32(tab + 4 * k), tab + 0x40 + 20 * sum);
        r.ebp = m.u32(at_(k));
        sum = u32(sum + r.ebp);
        m.w32(at_(k), 0);
      }
      r.ebx = sum;
      const show = (at0, i, state) => {
        c.A(0x0097cd70, at0, 0x00ab6849);
        const n = m.u32(u32(m.u32(L) + 8));
        m.w32(u32(E - 4), state);
        c.A(0x00437d30, g(0x20), 5, at0, i, n);
        m.w32(u32(E - 4), NONE);
        c.A(0x0097acb0, at0);
      };
      if ((bar & 0xff) !== 0) { h('d914'); show(u32(S + 0x24), 0, 0); }      // untested
      w(0x14, 0);
      for (let i = 0; i < all(); r.edi = ++i, w(0x14, i)) {
        const x = c.X(m.u32(L), 0x24, i);
        w(0x1c, x);
        let skip = false;
        if (x !== 0 && c.x(x, 0x144) === 0 && c.x(x, 0x148) === 0) {
          r.edi = x;
          const cl = c.X(x, 0x90);
          r.ebp = 0; r.ebx = 0;
          const team = cl !== 0 ? (r.ebx = c.A(0x0074d2e0, cl)) : 0;
          w(0x2c, 0);
          m.w8(u32(S + 0x34), 0);
          if (c.X(x, 0x60) === 0) { h('de69'); skip = true; }                // untested
          else {
            const p = c.A(0x00722050, x);
            w(0x10, p);
            w(0x2c, p !== 0 && team !== 0 ? c.X(p, 0x1c) : 0);
            r.ebx = x;
            const born = r.edi = m.u32(u32(c.X(x, 0x60) + 8));
            const nat = c.A(0x00401870, x), id = r.ebx = m.u32(u32(x + 8));
            r.ebp = nat;
            const put = k => {
              const o = u32(m.u32(u32(m.u32(u32(t + 0x4c)) + 4 * k)) + 20 * m.u32(at_(k)));
              m.w32(o, id); m.w32(u32(o + 4), born); m.w32(u32(o + 8), g(0x2c)); m.w32(u32(o + 0xc), nat); m.w32(u32(o + 0x10), g(0x34));
              inc(k);
            };
            const f = c.A(0x00722010, x);
            w(0x1c, f);
            if (staff(f)) { h('da6d'); put(15); }
            if (p !== 0) for (const k of ASK) if (c.a(0x00728920, p, masks()[k]) !== 0) put(k);
          }
        } else h('ddfb');
        if (!skip && (i % 0x32 === 0 || i === all() - 1) && (bar & 0xff) !== 0) { h('de23'); r.edi = 0x32; show(u32(S + 0x38), i, 1); }   // untested
      }
    } finally { done(); }
  });

  // ---- a competition over: its winners, its records, the prizes ----------------------------

  const RATINGS = 0x00d553a8;
  // the ratings (+0x1c, +0x20 of them) put in the order of a kind
  const sorted = (c, m, t, kind) => {
    m.w32(RATINGS, t);
    m.w8(u32(t + 0x42), kind);
    const p = m.u32(u32(t + 0x1c)), n = m.i16(u32(t + 0x20));
    if (p !== 0 && n >= 2) c.A(QSORT, null, p, n, 4, 0x007bd430);
  };
  // 007e16e0 (on a place in a stage): its club, when 00d54f74 is set
  def(0x007e16e0, 0, 'u32', (R, t) => (R.m.u8(0x00d54f74) !== 0 ? R.m.u32(u32(t)) : 0));
  // 0072e3f0 (on the lists; a record; ret 4): added to the list +0x6c, given its number
  def(0x0072e3f0, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp, c = caller(R, E - 4, regs(R, { esi: u32(x) }));
    save(R, E, 'esi');
    const n = c.X(m.u32(m.u32(u32(t + 0x6c))), 4, x);
    m.w32(u32(x + 8), n);
    return lo(n, 1);
  });
  // 007d3bd0 (on the past seasons; a competition, the year, its first three
  // clubs, its best player; ret 0x18): the season's line of it
  def(0x007d3bd0, 6, 'none', (R, t, comp, year, a, b, c3, best) => {
    const m = R.m, E = R.sp;
    comp = u32(comp);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: comp })), its = () => m.u32(u32(comp + 0x10));
    if (its() !== 0) { h('3bdc'); c.A(0x007d2c90, u32(t + 0x33d8), u32(comp + 0x14), its(), 0); }
    else {
      h('3bf0');
      const o = c.A(0x0071d440, null, 0x28);
      if (o === 0) return;                                                   // untested
      m.w32(o, 0x00c0c588); m.w32(u32(o + 0xc), 0x00c0c578);
      m.w32(u32(comp + 0x10), o);
      c.A(0x0072e3f0, CLUBS, o);
    }
    m.w32(u32(its() + 0x10), comp);
    m.w16(u32(its() + 0x14), year);
    m.w32(u32(its() + 0x18), a); m.w32(u32(its() + 0x1c), b);
    m.w32(u32(its() + 0x20), c3); m.w32(u32(its() + 0x24), best);
  });
  // 007bf3c0 (on the ratings; three places; ret 0xc): the clubs marked 0, 1
  // and 2 (+8); whether there is one of each of the first two
  def(0x007bf3c0, 3, 'u8', (R, t, a, b, d) => {
    const m = R.m, E = R.sp, once = u32(E - 1);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t, edi: u32(d), esi: 0 }), c = caller(R, E - 0x14, r), n = () => m.i16(u32(t + 0x20));
    for (const x of [d, b, a]) m.w32(u32(x), 0);
    m.w8(once, 1);
    if (n() <= 0) return lo(r.eax, 0);                                       // untested
    r.ebp = u32(t + 0x18);
    let i = 0;
    do {
      const e = c.X(u32(t + 0x18), 0x24, i), k = m.u8(u32(e + 8));
      if (k < 2) {
        h('f40e:' + k);
        const to = u32(k === 0 ? a : b);
        if (m.u32(to) !== 0) return lo(r.eax, 0);                            // untested
        m.w32(to, m.u32(e));
      } else if (k === 2 && m.u8(once) !== 0) {
        h('f435');
        if (m.u32(u32(d)) !== 0) { m.w32(u32(d), 0); m.w8(once, 0); } else m.w32(u32(d), m.u32(e));
      }
      r.esi = ++i;
    } while (i16(i) < n());
    return lo(r.eax, m.u32(u32(a)) !== 0 && m.u32(u32(b)) !== 0 ? 1 : 0);
  });
  // 007b8360 (on a competition): its first three clubs to the past seasons
  def(0x007b8360, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, W1 = u32(E - 0x10), W2 = u32(E - 8), W3 = u32(E - 0xc);
    t = u32(t);
    save(R, E - 0x10, 'ebx', 'edi');
    const r = regs(R, { ebx: 0, edi: t }), c = caller(R, E - 0x18, r);
    m.w32(W1, 0); m.w32(W2, 0); m.w32(W3, 0);
    const past = c.A(PART, null, m.u8(0x00d0d30c));
    m.w32(u32(E - 4), past);
    if (m.u32(u32(t + 0x84)) === 0 || c.x(t, 0x58) !== 0 || c.x(t, 0x48) !== 0) { h('8510'); return; }
    save(R, E - 0x18, 'esi');
    c.esp = u32(E - 0x1c);
    if (c.x(t, 0xc4, W1, W2, W3) === 0 && c.a(0x007bf3c0, m.u32(u32(t + 0x84)), W1, W2, W3) === 0) {
      h('83f9');
      if (c.x(t, 0x30) === 0 || m.i8(u32(t + 0x78)) <= 0) return;
      const s = r.esi = c.X(u32(t + 0x70), 0x24, 0);
      if (s === 0 || c.x(s, 0x3c) !== 0 || c.x(s, 0x44) !== 0 || c.x(s, 0x40) === 0 || i8(c.X(s, 0x80)) <= 2) return;
      h('8464');
      [W1, W2, W3].forEach((w, i) => m.w32(w, c.A(0x007e16e0, c.X(s, 0x8c, i))));
    }
    if (m.u32(W1) !== 0) { h('84ae'); c.A(0x0062c070, c.A(PART, null, m.u8(0x00d0d315)), m.u32(W1), t); }
    const l = m.u32(u32(t + 0x9c));
    if (l !== 0 && m.i8(u32(m.u32(u32(l + 4)) + 0x60)) > 0) { h('84dd'); r.ebx = c.X(u32(m.u32(u32(l + 4)) + 0x58), 0x24, 0); }
    c.A(0x007d3bd0, m.u32(u32(past + 8)), t, m.u16(0x00d54f9e), m.u32(W1), m.u32(W2), m.u32(W3), r.ebx);
  });

  // 007c14d0 (on the ratings; a kind; ret 4): put in its order
  def(0x007c14d0, 1, 'none', (R, t, kind) => sorted(caller(R, R.sp, regs(R, {})), R.m, u32(t), kind));
  // 007c1db0 (on the ratings): the best attendance (+0xc over +0xb matches)
  // to +0x3c0
  def(0x007c1db0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 4, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    if (m.u8(u32(t + 0x42)) !== 2) { h('1dc0'); sorted(c, m, t, 2); }
    if (m.u16(u32(t + 0x20)) === 0) return lo(r.eax, 0);                     // untested
    save(R, E - 8, 'edi');
    c.esp = u32(E - 0xc);
    const e = r.edi = c.X(u32(t + 0x18), 0x24, 0), n = m.i8(u32(e + 0xb));
    if (n !== 0) m.w32(u32(E - 4), n);
    h('1e0f:' + (n !== 0));
    const v = ftolAt(R, c.esp, 0x007c1e2c, n !== 0 ? m.i32(u32(e + 0xc)) / n : f64(m, 0x00ab5ee0));
    m.w32(u32(t + 0x3c0), v);
    m.w32(u32(t + 0x3c4), m.u32(u32(m.u32(e) + 8)));
    m.w16(u32(t + 0x3c8), 0);
    return lo(v, 1);
  });
  // 007c53c0 (on the ratings): the best of the players' averages (+0x16 over
  // +8) to +0x508
  def(0x007c53c0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 4, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r), many = m.u32(u32(t + 0x10));
    if (many !== 0) {
      if (m.u8(u32(t + 0x43)) !== 0x11) {
        h('53d5');
        if (m.u8(u32(t + 0x42)) !== 0xff) { h('53db'); c.A(0x007c14d0, t, NONE); }
        m.w32(RATINGS, t);
        m.w8(u32(t + 0x43), 0x11);
        const p = m.u32(u32(t + 0xc)), n = m.i32(u32(t + 0x10));
        if (p !== 0 && n >= 2) c.A(QSORT, null, p, n, 4, 0x007c4780);
      }
      const e = c.X(u32(t + 8), 0x24, 0), n = m.i8(u32(e + 8)), d = o => u32(t + o);
      if (n !== 0) {
        h('5421');
        saveReg(R, u32(E - 0xc), 'edi');
        const q = div(m.i16(u32(e + 0x16)), n);
        m.w32(u32(E - 4), q);
        wf32(m, d(0x508), q);
      } else { h('5437'); m.w32(d(0x508), m.u32(0x00adb660)); }              // untested
      m.w8(d(0x510), n);
      m.w32(d(0x50c), m.u32(e));
      m.w32(d(0x514), m.u32(u32(e + 4)));
      m.w16(d(0x518), 0);
    } else h('5466');                                                        // untested
    return lo(r.eax, 1);
  });
  // 007c7b00 (on the ratings): its records looked at after the season
  def(0x007c7b00, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    const has = k => c.a(0x007bd040, t, k) !== 0, g = o => m.i32(u32(t + o)), b = o => m.w8(u32(t + o), 1);
    const league = () => c.x(m.u32(u32(t + 4)), 0x30) !== 0, seasons = () => m.i16(u32(t + 0x40));
    const stamp = o => m.w16(u32(t + o), m.u16(u32(m.u32(u32(t + 4)) + 0x7c)));
    if (has(0) && c.a(0x007c3cc0, t) !== 0 && m.i8(u32(t + 0x44)) >= 5) { h('7b1f'); b(0x29); b(0x3f); }
    if (has(7)) {
      if (g(0x3c0) === -1) { h('7b3d'); c.A(0x007c1db0, t); }
      if (g(0x3c0) > -1 && (g(0xfc) === -1 || g(0x3c0) > g(0xfc))) {
        h('7b5e');
        for (const o of [0, 4, 8]) m.w32(u32(t + 0xfc + o), g(0x3c0 + o));
        stamp(0x104);
        if (seasons() >= 3 && league()) { h('7ba0'); b(0x30); b(0x3f); }
      }
    }
    if (has(0x11)) {
      const none = f64(m, 0x00ae4f30), f = o => f32(m, u32(t + o));
      if (f(0x508) === none) { h('7bce'); c.A(0x007c53c0, t); }
      if (f(0x508) > none && (f(0x244) === none || f(0x508) > f(0x244))) {
        h('7c14');
        for (let o = 0; o < 0x14; o += 4) m.w32(u32(t + 0x244 + o), g(0x508 + o));
        stamp(0x254);
        if (seasons() >= 3 && league() && m.i8(u32(t + 0x24c)) > 3) { h('7c77'); b(0x3a); b(0x3f); }
      }
    }
    m.w16(u32(t + 0x40), m.u16(u32(t + 0x40)) + 1);
  });

  // 0054f3f0 (on a news message; a club, money, a value, a competition, a
  // kind, a value; ret 0x18): filled in
  def(0x0054f3f0, 6, 'none', (R, t, club, money, v, comp, kind, more) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    m.w32(u32(t + 0x20), club); m.w32(u32(t + 0x24), more); m.w32(u32(t + 0x40), money);
    c.A(0x00775000, u32(t + 0x28), v);
    m.w32(u32(t + 0x34), u32(comp) !== 0 ? c.X(comp, 0xc) : 0);
    m.w8(u32(t + 0x44), kind);
  });
  // 007b5f60 (on a competition): the prize of each club of its ratings by
  // its place (+9), paid and told
  def(0x007b5f60, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, MSG = u32(E - 0x54), GRP = u32(E - 0x60), PL = u32(E - 0x5c);
    t = u32(t);
    const done = seh(R, E, 0x00a79b88);
    try {
      save(R, E - 0x60, 'ebx', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, E - 0x68, r), d = (o, v) => m.w32(u32(MSG + o), v);
      c.A(0x0074b770, MSG);
      r.edi = 0;
      d(0, 0x00bf9724); d(4, 0x00bf9718); d(0x28, 0x00ae0f88); d(0x2c, 0x00ae0f78); d(0x30, NONE);
      for (const o of [0x34, 0x38, 0x3c, 0x20, 0x24]) d(o, 0);
      m.w32(u32(E - 4), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(E - 0x58), news);
      const all = () => m.u32(u32(t + 0x84));
      if (all() === 0) { h('609b'); return; }                                // untested
      save(R, E - 0x68, 'ebp');
      c.esp = u32(E - 0x6c);
      c.X(t, 0xcc, 0, 0, GRP);
      r.ebp = 0;
      if (m.i16(u32(all() + 0x20)) <= 0) return;                             // untested
      save(R, E - 0x6c, 'esi');
      c.esp = u32(E - 0x70);
      let i = 0;
      do {
        const e = r.esi = c.X(u32(all() + 0x18), 0x24, i), club = () => m.u32(e);
        if (club() !== 0 && c.A(0x0074d2e0, club()) !== 0) {
          m.w8(PL, m.u8(u32(e + 9)));
          const v = r.edi = c.X(t, 0x90, m.u32(PL), m.u32(GRP));
          if (i32(v) > 0) {
            h('604c');
            c.X(m.u32(u32(c.A(0x0074d2e0, club()) + 0xd0)), 0x7c, v);
            c.A(0x0054f3f0, MSG, club(), v, t, 0, 6, 0);
            c.A(0x0064fd50, news, MSG, club(), 0);
          }
          r.edi = 0;
        } else h('6088');
        r.ebp = ++i;
      } while (i16(i) < m.i16(u32(all() + 0x20)));
    } finally { done(); }
  });

  // 007b9e10 (on a competition): it is over: what comes of it, once (+0xd5)
  def(0x007b9e10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0xc, r), b = o => m.u8(u32(t + o));
    const [p1, p2, p3, p4] = [0x00d0d30c, 0x00d0d315, 0x00d0d318, 0x00d0d314].map(a => m.u8(a));
    c.A(PART, null, p1);
    c.under([p1], () => c.A(PART, null, p2));
    const rec = r.edi = c.under([p2, p1], () => c.A(PART, null, p3));
    const prizes = r.ebp = c.under([p3, p2, p1], () => c.A(PART, null, p4));
    if (b(0xd5) !== 0) { h('9f6f'); return; }
    const up = () => c.X(t, 0x104);
    if (up() !== 0 && m.u8(u32(up() + 0xd4)) !== 0) { h('9e82'); if (c.x(up(), 0xe4, 1, 0, NONE, 1) === 0) return; }
    let o = m.u32(u32(t + 0x48));
    for (const k of [0x70, 0x28, 0x50]) if (o !== 0) o = m.u32(u32(o + k));
    if (o !== 0) {
      const rules = m.u32(u32(t + 0x80));
      if ((m.u8(u32(rules + 0x2d)) === 9 || c.a(0x007a6120, rules) !== 0) && b(0xd0) === 0) {
        h('9ee1');
        c.X(o, 0xc, t);
        if (c.x(t, 0xe4, 1, 0, NONE, 0) === 0) return;
        m.w8(u32(t + 0xd0), 1);
      }
    }
    if (c.x(t, 0xa4) !== 0) { h('9f26'); c.A(0x007b8360, t); }
    c.A(0x006b54e0, rec, t);
    if (m.u32(u32(t + 0x84)) !== 0) { h('9f3f'); c.A(0x007c7b00, m.u32(u32(t + 0x84))); }
    c.A(0x007b5f60, t);
    c.X(t, 0xa8);
    if (c.x(t, 0x4c) !== 0) { h('9f60'); c.A(0x00615d60, prizes, t); }
    m.w8(u32(t + 0xd5), 1);
  });

  const D8 = (R, c, a, ...x) => C(R, u32(c.esp - 4 - 4 * x.length), c.r, a, ...x);
  // 007bd430 (a comparator of clubs' ratings): by the figure of the kind
  // +0x42, some of them the lowest first; then the club's number
  def(0x007bd430, 2, 'i32', (R, _, p, q) => {
    const m = R.m, E = R.sp, L = m.u32(RATINGS);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const a = m.u32(u32(p)), b = m.u32(u32(q)), kind = m.u8(u32(L + 0x42));
    const c = caller(R, E - 0x10, regs(R, { ebx: kind, ebp: a, esi: L, edi: b }));
    if (kind !== 0xff) {
      const f = [a, b].map((e, i) => { wf32(m, u32(E + 4 + 4 * i), D8(R, c, 0x007bd1c0, L, e, kind)); return f32(m, u32(E + 4 + 4 * i)); });
      const up = kind === 0xb || (kind >= 0x12 && kind <= 0x15);
      if (f[0] < f[1]) { h('d49' + (up ? 'a' : 'c')); return up ? -1 : 1; }
      if (f[0] > f[1]) { h('d4a' + (up ? 'a' : 'c')); return up ? 1 : -1; }
    }
    h('d4d7');
    const x = m.u32(a), y = m.u32(b);
    if (x === 0) return y !== 0 ? 1 : 0;                                     // untested
    if (y === 0) return -1;                                                  // untested
    const i = m.i32(u32(x + 8)), j = m.i32(u32(y + 8));
    return i > j ? 1 : i === j ? 0 : -1;
  });
  // 007c3ee0 (on the ratings; a club, a kind; ret 8): its figure, or 0
  def(0x007c3ee0, 2, 'f64', (R, t, club, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    if (u32(club) !== 0) { const e = c.A(0x007c3e50, t, club, 0); if (e !== 0) return D8(R, c, 0x007bd1c0, t, e, kind); }
    h('3f08');                                                               // untested
    return f32(m, 0x00adb660);
  });
  // 007c43b0 (on the ratings; a player's entry, a kind; ret 8): the figure
  // of the kind; the averages only for one who played enough of his club's
  // matches
  def(0x007c43b0, 2, 'f64', (R, t, e, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10), A2 = u32(E + 8);
    t = u32(t); e = u32(e);
    save(R, E - 8, 'esi', 'edi');
    const c = caller(R, S, regs(R, { esi: e, edi: t })), none = () => f32(m, 0x00adb660);
    const k = i8(kind), by = o => m.i8(u32(e + o));
    if (e === 0 || k < 1 || k > 0x12) { h('472a'); return none(); }          // untested
    if (k <= 0xc) { const v = by([8, 0xa, 0xb, 0xd, 0xe, 0xf, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15][k - 1]); m.w32(A2, v); return v; }
    if (k === 0x12) {
      h('4704');                                                             // untested
      if (by(8) === 0) return none();
      m.w32(A2, by(8));
      return by(0xb) / by(8);
    }
    if (k !== 0x11) no([0x007c4532, 0x007c45b7, 0x007c461d, 0x007c4683][k - 0xd]);
    save(R, S, 'ebx');
    c.esp = u32(S - 4);
    const club = c.r.ebx = c.A(0x00732240, CLUBS, m.u32(u32(e + 4)));
    const played = D8(R, c, 0x007c43b0, t, e, 1);
    w64(m, S + 8, played);
    if (D8(R, c, 0x007c3ee0, t, club, 1) * f64(m, 0x00ab5ec8) > played || by(8) === 0) { h('472a:2'); return none(); }
    h('4513');
    m.w32(A2, by(8));
    return m.i16(u32(e + 0x16)) / by(8);
  });

  // ---- the clubs of its stages: their figures, their managers ------------------------------

  // 006129c0 (on an array of bytes that grows; a byte, its place, -; ret 0xc)
  def(0x006129c0, 3, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp, g = o => m.i32(u32(t + o));
    t = u32(t); i = i32(i);
    save(R, E, 'ebp', 'esi');
    if (i >= g(8)) {
      if (i >= g(0xc)) {
        h('29e3');
        save(R, E - 8, 'edi', 'ebx');
        const cap = i + 1, c = caller(R, E - 0x10, regs(R, { ebp: u32(i), esi: t, edi: u32(cap) }));
        m.w32(u32(t + 0xc), cap);
        const p = c.A(0x00401050, HEAP, m.u32(u32(t + 4)), cap);
        m.w32(u32(t + 4), p);
        for (let k = g(8); k < cap; k++) m.w8(u32(p + k), 0);
      }
      m.w32(u32(t + 8), i + 1);
    }
    m.w8(u32(m.u32(u32(t + 4)) + i), v);
  });
  // 007b7ca0 (on a competition; the number of a stage; ret 4): it, when it
  // is of the one kind (vf +0x3c), else 0
  def(0x007b7ca0, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (i8(k) >= m.i8(u32(t + 0x78))) return 0;                              // untested
    save(R, E, 'esi');
    if (i8(k) < 0) return 0;                                                 // untested
    const r = regs(R, {}), c = caller(R, E - 4, r), s = r.esi = c.X(u32(t + 0x70), 0x24, k);
    if (s === 0 || c.x(s, 0x3c) === 0) { h('7ce9'); return 0; }              // untested
    h('7cce');
    return c.A(0x00a40114, null, s, 0, 0x00d10c74, 0x00d248bc, 0);
  });
  // the rest of 0062c070 when a manager of the club gets it: how the club's
  // level compares with the competition's, how often it won it before, how
  // its players' marks were; a message of its own
  function wonNews(R, c, E, club, comp) {
    const m = R.m, r = c.r, at = o => u32(E - o), LIST = 0x00d51a28, AT = 0x00d51a24;
    save(R, at(0x174), 'ebx');
    c.esp = at(0x178);
    const k = c.A(0x0074f5b0, club, 1);
    m.w32(at(0x140), c.A(0x007ce5c0, u32(k + 4 + m.u32(u32(m.u32(u32(k + 4)) + 4)))));
    const country = m.u8(u32(club + 0x24)) === 1;
    if (country) h('c157');
    // the club's level by its reputation, half way to its nation's
    const q = Math.trunc(m.i16(u32(club + 0x48)) / 500), nat = country ? 0 : m.u32(u32(club + 0x30));
    let level = i8(q);
    if (nat !== 0) level = i8(level - Math.trunc(i8(level - m.u8(u32(nat + 0x60))) / 2));
    r.ebx = lo(u32(q), level);
    m.w8(at(0x166), level);
    if (c.x(comp, 0x34) !== 0) { h('c1a5'); m.w8(at(0x167), 4); }
    else if (c.x(comp, 0x30) !== 0) { h('c1b7'); m.w8(at(0x167), 3); }
    else if (c.x(comp, 0x4c) !== 0) { h('c1c9'); m.w8(at(0x167), 2); } else {
      if (c.x(comp, 0x40) === 0) {                                           // untested
        h('c62a');
        m.w32(at(4), 0xffffffff);
        c.A(0x00420ef0, at(0xf4));
        return;
      }
      m.w8(at(0x167), 1);
    }
    // the years it was won in, latest first: the club's in a row
    let L = m.u32(LIST), n = 0;
    if (L === 0) {
      L = c.A(0x007d4590, comp);
      m.w32(LIST, L);
      if (L === 0) m.w16(AT, 0); else {                                      // (0: untested)
        m.w16(AT, m.u16(L));
        m.w32(u32(L + 0xc), m.u32(u32(L + 8)));
      }
    }
    while (L !== 0) {
      const x = m.u32(u32(L + 0xc));
      if (x === 0) break;
      const e = r.esi = m.u32(x);
      m.w32(u32(L + 0xc), m.u32(u32(x + 8)));
      if (e === 0) break;
      if (m.u32(u32(e + 0x18)) !== club) {
        if (m.u16(at(0x154)) !== 0) break;                                  // untested
        r.ebp = ++n;
        continue;
      }
      if (i16(n) === 0) { h('c257'); m.w32(at(0x154), m.u32(at(0x154)) + 1); continue; }   // untested
      m.w8(at(0x165), 1);
      m.w16(at(0x158), m.u16(u32(e + 0x14)));
      break;
    }
    r.esi = L;
    if (L !== 0) {
      c.A(0x004ca380, L);
      c.A(0x009740b0, null, L);
    }
    m.w32(LIST, 0);
    m.w16(AT, 0);
    if (i16(n) >= 5 && m.u8(at(0x165)) !== 0) {
      m.w8(at(0x148), 3);
      m.w32(at(0x14c), m.u32(at(0x158)));
    } else {
      h('c2b7');
      const again = m.u32(at(0x154));
      if ((again & 0xffff) !== 0) { m.w8(at(0x148), 2); m.w32(at(0x14c), again + 1); }     // untested
      else m.w8(at(0x148), 1);
    }
    r.ebp = NONE;
    // its mark by its players' marks (the cups and leagues), or for a
    // continent's cup by how far it was thought to get; null: no message;
    // 0: the three marks stay as they are
    const cupMark = () => {
      let age = r.esi = c.A(0x00402870, comp);
      if (i16(age) > 0x1e) { h('c41b'); age = r.esi = 0x1e; }               // untested
      let last = i8(c.A(0x007b5390, comp, club));
      r.ebx = lo(r.ebx, last);
      if (last === 0) { h('c435'); r.ebx = lo(r.ebx, level); return 1; }
      m.w8(at(0x167), 0);
      m.w8(at(0x165), 0);
      c.X(comp, 0xcc, 0, 0, at(0x167));
      if (last > m.i8(at(0x167))) { h('c472'); last = m.i8(at(0x167)); r.ebx = lo(r.ebx, last); }     // untested
      m.w8(at(0x154), 0);
      for (let i = 0; last >= 0 && i <= last;) {
        c.X(comp, 0xcc, m.u32(at(0x154)), at(0x13c), at(0x167));
        m.w8(at(0x165), m.u8(at(0x165)) + m.u8(at(0x13c)));
        m.w8(at(0x154), ++i);
      }
      m.w32(at(0x158), i16(age));
      const int = (ra, x) => i8(r.eax = u32(ftolAt(R, c.esp, ra, x)));
      const lowest = int(0x0062c4cd, f64(m, 0x00ab6eb0) * i16(age)), most = int(0x0062c4da, i16(age) * f64(m, 0x00af0f60));
      const sum = m.i8(at(0x165));
      r.ebx = lo(r.ebx, level);
      return sum <= lowest ? 2 : sum <= most ? 3 : 4;
    };
    const farMark = () => {                                                 // untested
      h('c2e0');
      c.A(0x0041c5c0, at(0xf4), club);
      const k = m.i8(at(0xb9)) >>> 0, SET = [1, null, null, 2, 3, 4, 4, 3, null, undefined, 2, 2];
      if (k > 0xb) return 0;
      if (SET[k] !== undefined) return SET[k];
      const cp = () => m.u32(at(0xe8)), st = () => c.A(0x007b7c20, cp(), 0, NONE);
      if (cp() === 0 || c.x(cp(), 0x1c, 1) === 0 || st() === 0) return null;
      const row = c.X(st(), 0x98);
      if (row === 0 || m.i8(u32(c.X(st(), 0x98) + 0xb)) <= 0) return null;
      const s = st(), place = m.i8(at(0xb0));
      m.w32(at(0x158), place);
      w64(m, at(0x154), place);
      const n = m.i8(u32(c.X(s, 0x98) + 0xb));
      m.w32(at(0x158), n);
      return n * f64(m, 0x00ae87d8) <= place ? 3 : null;
    };
    const mark = m.u8(at(0x167)) === 3 ? farMark() : cupMark();
    h('c4da:' + mark);                                                      // 3: untested
    if (mark === null) {
      m.w32(at(4), NONE);
      c.A(0x00420ef0, at(0xf4));
      return;
    }
    if (mark) for (const o of [0x15c, 0x160, 0x164]) m.w8(at(o), mark);
    // above or below the competition's level: its two marks lower or higher
    const by = i8(level - m.u8(u32(comp + 0x60)));
    r.ebx = lo(r.ebx, by);
    const add = by >= 8 ? -3 : by >= 6 ? -2 : by >= 2 ? -1 : by > -2 ? 0 : 1;
    h('c50e:' + add);                                                       // -2, -1, 1: untested
    for (const o of [0x160, 0x164]) m.w8(at(o), Math.min(4, i8(m.u8(at(o)) + add)));
    if (m.i8(at(0x164)) < 1 || m.i8(at(0x160)) < 1) {
      h('c621');
      m.w32(at(4), NONE);
      c.A(0x00420ef0, at(0xf4));
      return;
    }
    if (country) m.w8(at(0x164), 0);                                        // untested
    r.esi = club;
    const MSG = at(0x130), d = o => m.u32(at(o));
    c.A(0x0061e530, MSG);
    m.w8(at(4), 1);
    c.A(0x0057fcf0, MSG, club, comp, d(0x140), d(0x148), d(0x15c), d(0x160), d(0x164), d(0x14c));
    c.A(0x0064fd50, d(0x144), MSG, club, 0);
    m.w32(at(0x124), DATE_VT);
    m.w32(at(0x12c), 0x00ab5e84);
    m.w32(at(0x130), 0x00ab534c);
    m.w32(at(4), NONE);
    c.A(0x00420ef0, at(0xf4));
  }
  // 0062c070 (on the managers' news; a club, a competition it won; ret 8)
  def(0x0062c070, 2, 'none', (R, t, club, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x174), MSG = u32(S + 0x80);
    club = u32(club); comp = u32(comp);
    const done = seh(R, E, 0x00a689f6);
    try {
      save(R, E - 0x168, 'ebp', 'esi');
      if (club === 0) return;                                                // untested
      save(R, E - 0x170, 'edi');
      if (comp === 0) return;                                                // untested
      const c = caller(R, S, regs(R, { ebp: 0, esi: club, edi: comp }));
      for (const o of [0x18, 0x14, 0x10, 0xf]) m.w8(u32(S + o), 0);
      for (const o of [0x20, 0x28, 0x1c]) m.w32(u32(S + o), 0);
      c.A(0x0041e050, MSG);
      m.w32(u32(E - 4), 0);
      m.w32(u32(S + 0x30), c.A(PART, null, m.u8(0x00d0d30e)));
      if (c.x(comp, 0x1c, 1) !== 0 && c.A(0x0074f5b0, club, 1) !== 0) { h('c12b'); wonNews(R, c, E, club, comp); return; }
      h('c102');
      m.w32(u32(E - 4), NONE);
      c.A(0x00420ef0, MSG);
    } finally { done(); }
  });

  // the clubs of a competition's stages, last stage first: `group` for one
  // of a table (the club, its place, the stage's table and it), `cup` for
  // one of a tie (the club, the entry, the match, the stage); BIT is the
  // array of the clubs seen; st, g, i, k, j the slots of its counters
  function stages(R, c, comp, o, group, cup) {
    const m = R.m, r = c.r, rd = a => m.u32(a), b = a => m.i8(a);
    const seen = club => c.x(o.BIT, 0x24, m.u32(u32(club + 8))) !== 0 || m.u32(u32(club + 0x20)) !== 0;
    const mark = club => c.A(0x006129c0, o.BIT, 1, m.u32(u32(club + 8)), 1);
    m.w8(o.K, m.i8(u32(comp + 0x78)) - 1);
    for (; b(o.K) > -1; m.w8(o.K, b(o.K) - 1)) {
      r[o.k] = rd(o.K);
      let st = c.A(0x007b7c20, comp, rd(o.K), NONE), g = 0;
      r[o.s] = st;
      if (o.ST) m.w32(o.ST, st);
      if (st === 0) { g = c.A(0x007b60b0, comp, rd(o.K)); m.w32(o.G, g); }
      if (st === 0 && g === 0) {
        const s = r[o.s] = c.A(0x007b7ca0, comp, rd(o.K));
        if (s !== 0) {
          h('cup');
          const n = () => i16(c.X(s, 0x80));
          m.w32(o.I, 0);
          r[o.i] = 0;
          for (let i = 0; i16(i) < n(); r[o.i] = ++i, m.w32(o.I, i)) {
            const e = r[o.e] = c.X(s, 0x84, i), club = m.u32(e);
            if (o.ent) m.w32(o.ent, e);
            if (club === 0 || seen(club)) { h('cup:next'); continue; }
            r[o.k2 || o.e] = o.k2 ? club : e;
            const mt = c.X(s, 0x8c, m.u8(u32(e + 6)));
            if (mt === 0) continue;                                          // untested
            cup(club, e, mt, s);
            mark(m.u32(e));
          }
          if (o.e === 'ebp') r.ebp = 0;
        }
      } else {
        m.w8(o.J, 0);
        for (;; m.w8(o.J, b(o.J) + 1)) {
          g = r[o.gr] = rd(o.G);
          const n = g !== 0 ? i8(c.X(g, 0x70)) : 1;
          if (b(o.J) >= n) break;
          if (g !== 0) { h('table'); st = c.X(g, 0x74, rd(o.J)); r[o.s] = st; if (o.ST) m.w32(o.ST, st); }
          m.w8(o.H, 0);
          if (i8(c.X(st, 0x80)) <= 0) continue;                              // untested
          do {
            if (o.hr) r[o.hr] = rd(o.H);
            const club = r[o.c] = c.A(0x007e16e0, c.X(st, 0x8c, rd(o.H)));
            if (!(o.none && club === 0) && !seen(club)) { group(club, st, rd(o.H)); r[o.s] = st; mark(club); if (o.none) r.ebp = 0; } else h('table:next');
            m.w8(o.H, b(o.H) + 1);
          } while (b(o.H) < i8(c.X(st, 0x80)));
        }
      }
    }
  }
  // the array of the clubs seen, at a: made (n places), given back
  const bits = (m, a) => { m.w32(u32(a + 4), 0); m.w32(u32(a + 8), 0); m.w32(a, 0x00bf470c); m.w32(u32(a + 0xc), 0); };
  const unbits = (c, m, a) => {
    m.w32(a, 0x00bf470c);
    const p = m.u32(u32(a + 4));
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(a + 4), 0); }
    m.w32(u32(a + 8), 0); m.w32(u32(a + 0xc), 0);
    m.w32(a, 0x00aecb50);
  };

  // 006b4040 (on the records; a stage or a group; ret 4): its table written
  // to its clubs' own records, then to the competition's
  def(0x006b4040, 1, 'none', (R, t, st) => {
    const m = R.m, E = R.sp, L = u32(E - 0x28), I = u32(E + 4);
    t = u32(t); st = u32(st);
    const done = seh(R, E, 0x00a6c278);
    try {
      save(R, E - 0x28, 'ebx', 'ebp', 'esi');
      const r = regs(R, { ebx: 0, ebp: t, esi: st }), c = caller(R, E - 0x34, r);
      m.w32(L, 0x00bf3ce0); m.w32(u32(L + 4), 0); m.w32(u32(L + 0xc), 0);
      for (const o of [0x14, 0x13, 0x12, 0x11, 0x10]) m.w8(u32(L + o), 0);
      for (const o of [0x1a, 0x18, 0x16]) m.w16(u32(L + o), 0);
      m.w32(u32(E - 4), 0);
      c.X(st, 0x70, 0, 0, 0, 0);
      m.w8(I, 0);
      const n = () => i8(c.X(st, 0x80));
      if (n() > 0) {
        h('40bb');
        save(R, E - 0x34, 'edi');
        c.esp = u32(E - 0x38);
        let i = 0;
        do {
          const row = r.edi = c.X(st, 0x8c, m.u32(I));
          if (m.u32(u32(c.A(0x007e16e0, row) + 0x20)) === 0) {
            m.w32(u32(L + 4), c.X(st, 0x10));
            m.w8(u32(L + 0xa), m.u8(u32(row + 4)));
            m.w16(u32(L + 8), m.u16(u32(c.X(st, 0x34) + 0x7c)));
            for (const o of [0, 4, 8, 0xc]) m.w32(u32(L + 0xc + o), m.u32(u32(row + 0x10 + o)));
            const q = m.u32(u32(m.u32(u32(c.A(0x007e16e0, row) + 0x1c)) + 0x54));
            if (q !== 0) { h('412e'); c.A(0x006b2ef0, m.u32(u32(t + 0x20)), u32(q + 4), L, 0); }
          } else h('4140');
          m.w8(I, ++i);
        } while (i8(i) < n());
        c.esp = u32(E - 0x34);
      }
      c.A(0x006aff90, t, st, 1);
    } finally { done(); }
  });
  // 006b54e0 (on the records; a competition; ret 4): each club's place in it
  // written to the club's own records
  def(0x006b54e0, 1, 'u8', (R, t, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x54), BIT = u32(S + 0x24), REC = u32(S + 0x34);
    t = u32(t); comp = u32(comp);
    const done = seh(R, E, 0x00a6c4c0);
    try {
      save(R, E - 0x44, 'ebx', 'ebp', 'edi');
      const w = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v);
      const r = regs(R, { ebx: comp, ebp: 0, edi: 0 }), c = caller(R, E - 0x50, r);
      w(0x14, t); w(0x10, 0);
      w(0x34, 0x00bf3cf0); w(0x38, 0); w(0x44, 0); w(0x40, 0); b(0x3f, 0xff);
      m.w32(u32(E - 4), 0);
      if (comp === 0 || c.x(comp, 0x58) !== 0) { h('5537'); return lo(r.eax, 0); }   // untested
      save(R, E - 0x50, 'esi');
      c.esp = S;
      if (c.x(comp, 0x30) !== 0) {
        // one of tables: each stage's, and each group's of a stage
        h('555d');
        const I = u32(E + 4), J = u32(S + 0x10);
        const tell = g => { if (g !== 0 && c.x(g, 0xb0) !== 0) c.A(0x006b4040, t, g); };
        m.w8(I, 0);
        for (let i = 0; i < m.i8(u32(comp + 0x78)); m.w8(I, ++i)) {
          const k = r.edi = m.u32(I);
          tell(r.esi = c.A(0x007b7c20, comp, k, NONE));
          const st = r.esi = c.A(0x007b60b0, comp, k);
          if (st === 0) continue;
          m.w8(J, 0);
          for (let j = 0; j < i8(c.X(st, 0x70)); m.w8(J, ++j)) tell(r.edi = c.X(st, 0x74, m.u32(J)));
        }
        return lo(r.eax, 1);
      }
      bits(m, BIT);
      const n = m.u32(u32(m.u32(m.u32(CLUBLIST)) + 8));
      m.w8(u32(E - 4), 1);
      c.A(0x006129c0, BIT, 0, n, 1);
      const book = q => { if (q !== 0) { h('book'); c.A(0x006b2ef0, m.u32(u32(t + 0x24)), u32(q + 8), REC, 0); } };
      const head = () => { m.w16(u32(S + 0x3c), m.u16(u32(comp + 0x7c))); w(0x38, comp); };
      stages(R, c, comp, { BIT, K: u32(E + 4), G: u32(S + 0x10), I: u32(S + 0x20), J: u32(S + 0x1c), H: u32(S + 0x18), k: 'ebp', s: 'esi', i: 'edi', e: 'edi', c: 'ebp', gr: 'edi', hr: 'edi' },
        (club, st, j) => {
          head();
          b(0x3e, m.u8(u32(c.X(st, 0x8c, j) + 0x40)));
          b(0x3f, 0xff);
          const g = m.u32(u32(S + 0x10));
          if (g !== 0) { w(0x40, c.X(g, 0xc)); w(0x44, c.X(st, 0xc)); } else { h('58cc'); w(0x40, c.X(st, 0xc)); w(0x44, 0); }   // untested: else
          book(m.u32(u32(m.u32(u32(club + 0x1c)) + 0x54)));
        },
        (club, e, mt, s) => {
          r.ebp = mt;
          head();
          b(0x3e, 0xff);
          w(0x40, c.X(s, 0xc));
          w(0x44, m.u32(u32(mt + 0x1c)));
          b(0x3f, m.u8(u32(mt + 0x4f)) !== m.u8(u32(e + 6)) ? 1 : 0);
          book(m.u32(u32(m.u32(u32(m.u32(e) + 0x1c)) + 0x54)));
        });
      unbits(c, m, BIT);
      return lo(r.eax, 1);
    } finally { done(); }
  });

  // 007b5470 (on a competition; a club; ret 4): how its season in it went:
  // by the kinds of its place (+9) and of the one it was given (+6)
  def(0x007b5470, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, OUT = u32(E - 0xc), one = u32(E - 0x11);
    t = u32(t); club = u32(club);
    save(R, E - 0x14, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x18, r);
    const all = c.x(t, 0x44) !== 0 ? c.X(t, 0x114) : 0;
    if (all === 0) { h('548d'); return lo(r.eax, 0); }                       // untested
    save(R, E - 0x18, 'edi');
    c.esp = u32(E - 0x1c);
    const e = r.edi = c.A(0x007c3e50, all, club, 0);
    if (e === 0) { h('54ab'); return lo(r.eax, 0xff); }                      // untested
    save(R, E - 0x1c, 'ebx', 'ebp');
    c.esp = u32(E - 0x24);
    c.X(t, 0xcc, m.u8(u32(e + 6)), OUT, one);
    const was = m.i8(u32(E - 4)), top = r.ebx = m.u32(OUT);
    m.w32(u32(E - 0x10), was);
    c.X(t, 0xcc, m.u8(u32(e + 9)), OUT, one);
    const now = m.i8(u32(E - 4)), low = m.u32(OUT);
    r.edi = u32(now); r.ebp = low;
    const v = x => lo(r.eax, x);
    if (c.x(t, 0x48) !== 0) {
      h('550c');                                                             // untested
      if (now === 8) return v(1);
      if (now === 1) return v(was !== 1 ? 3 : 2);
      return v(m.i16(u32(club + 0x48)) > 0x128e || was === 1 ? 2 : 3);
    }
    if (c.x(t, 0x4c) === 0) return v(6);                                     // untested
    if (now === 0) { h('5574'); return v(4); }
    if (i16(low) < i16(top)) { h('5585'); return v(5); }
    if (i16(low) === i16(top)) { h('55ac'); return v(6); }
    h('5593');
    return lo(club, m.i16(u32(club + 0x48)) > 0x1676 ? 8 : 7);
  });
  // 00611d00 (on the board; a club, how its season went; ret 8): is the
  // manager to go, by his standing there
  def(0x00611d00, 2, 'u8', (R, t, club, how) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    const r = regs(R, { esi: club }), c = caller(R, E - 4, r);
    const boss = club !== 0 ? c.A(0x0074f5b0, club, 1) : 0;
    if (boss === 0) { h('1d16'); return lo(r.eax, 0); }
    const v = i32(c.X(vb(m, boss, 4), 0x1d0, 0)), k = i8(how), big = m.i16(u32(club + 0x48));
    const act = k >= 0 && k <= 8 ? [0, 3, 1, 2, 3, 3, 2, 1, 0][k] : 3;
    h('1d3e:' + act);
    const go = act === 0 ? true                                              // untested: 0, 1
      : act === 1 ? v > 0x16d && big > 0x109a
        : act === 2 ? v > (big > 0x1c52 ? 0x320 : big > 0x109a ? 0x5b4 : 0x721) : false;
    return lo(v, go ? 1 : 0);
  });
  // 00679e40 (on the job lists; a person, a club; ret 8): noted with him
  def(0x00679e40, 2, 'none', (R, t, who, club) => {
    const m = R.m, E = R.sp, S = u32(E - 8);
    if (u32(who) === 0 || u32(club) === 0) return;                           // untested
    m.w32(u32(S + 4), club);
    m.w8(u32(S + 3), 0); m.w8(S, 0x34); m.w8(u32(S + 2), 0x64); m.w8(u32(S + 1), 4);
    const c = caller(R, S, regs(R, {}));
    c.A(0x00761e90, c.under([S], () => c.A(0x00722030, who)), S);
  });
  // 0055fb10, 0055f800 (on a news message; ret 0x14): the person, his club,
  // the competition, its division, how it went
  def(0x0055fb10, 5, 'none', (R, t, a, b, comp, div_, how) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v);
    w(0x24, b); w(0x20, a); w(0x28, comp); w(0x2c, div_);
    if (u32(div_) === 0) { h('fb30'); w(0x2c, comp); }
    m.w8(u32(t + 0x30), how);
  });
  def(0x0055f800, 5, 'none', (R, t, a, b, comp, div_, how) => {
    const m = R.m, w = (o, v) => m.w32(u32(t + o), v);
    w(0x24, b); w(0x20, a); w(0x28, comp); w(0x2c, div_);
    m.w8(u32(t + 0x30), how);
  });
  // 00611960 (on a news message): it made
  def(0x00611960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    caller(R, E - 4, regs(R, { esi: u32(t) })).A(0x0074b770, t);
    m.w32(u32(t), 0x00bf3c0c); m.w32(u32(t + 4), 0x00bf3c00);
    return u32(t);
  });
  // 0074eac0 (on a club): its manager gone: his contract there ended
  def(0x0074eac0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t })), his = () => vb(m, m.u32(u32(t + 0x4c)), 4);
    if (m.u32(u32(t + 0x4c)) === 0) { h('eb85'); return; }                   // untested
    const con = c.X(his(), 0xe4, t);
    if (con !== 0) { h('eae5'); c.X(his(), 0xec, con); }                     // untested
    if (c.A(0x00722030, his()) !== 0) {
      const old = () => c.A(0x00761720, c.under([0], () => c.A(0x00722030, his())), 0);
      if (old() !== 0) { h('eb30'); c.A(0x0079a830, old()); }
    }
    if (m.u8(u32(t + 0x24)) === 1) { h('eb69'); c.X(his(), 0x1dc, 0); } else { h('eb78'); c.X(his(), 0x1e4, 0); }   // untested: else
    m.w32(u32(t + 0x4c), 0);
  });
  // 00659030 (on the press; a person, his club, a kind; ret 0xc): he is out
  // of it
  def(0x00659030, 3, 'none', (R, t, who, club, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x90), MSG = u32(S + 0x1c);
    who = u32(who); club = u32(club);
    const done = seh(R, E, 0x00a69eb0);
    try {
      save(R, E - 0x80, 'ebp', 'esi');
      m.w32(u32(S + 0x18), t);
      if (club === 0 || who === 0) no(0x0065938b);
      save(R, E - 0x88, 'ebx', 'edi');
      const r = regs(R, { ebp: club, esi: who, ebx: u32(kind) }), c = caller(R, S, r);
      if (m.u8(u32(club + 0x24)) !== 1) {
        // a club: his pages about it closed on this day, a new one begun
        h('9078');
        const n = r.esi = c.A(0x00654f30, c.A(0x00722010, who)), at = u32(n + 0x44), T = u32(E - 0x80);
        if (n === 0) no(0x0065918d);
        const g = c.A(PART, null, m.u8(0x00d0d309));
        if (g !== 0 && c.a(0x006e02b0, g) === 0) { h('90ad'); return; }        // untested
        const day = (o, from) => c.A(0x00435240, u32(n + o), from);
        r.edi = at;
        const TODAY = 0x00d54f98, on = k => m.u32(u32(n + k));
        // how long he was at the club he leaves, against a stay kept before
        const longer = (from, to) => {
          r.ebx = u32(n + (from === 0x7c ? to : from)); r.ebp = u32(n + (from === 0x7c ? from : to));
          const a = i32(c.A(0x00975ee0, TODAY, at));
          m.w32(T, a);
          return a - i32(c.A(0x00975ee0, u32(n + to), u32(n + from)));
        };
        if (on(0x78) === 0 || on(0x40) === 0) { m.w32(u32(n + 0x78), on(0x40)); day(0x7c, at); day(0x88, TODAY); }
        else if (on(0x78) === on(0x40) && c.a(0x0048ca30, u32(n + 0x7c), at) !== 0) { h('9324'); day(0x88, TODAY); }
        else {
          h('90e1');
          if (longer(0x7c, 0x88) < 0) { h('910c'); m.w32(u32(n + 0x78), on(0x40)); day(0x7c, at); day(0x88, TODAY); }
        }
        r.ebp = club;
        if (on(0x5c) === 0 || on(0x40) === 0) { m.w32(u32(n + 0x5c), on(0x40)); day(0x60, at); day(0x6c, TODAY); }
        else {
          h('9147');
          if (longer(0x60, 0x6c) > 0) { h('916c'); m.w32(u32(n + 0x5c), on(0x40)); day(0x60, at); day(0x6c, u32(n + 0x50)); }
          r.ebp = club;
        }
        m.w32(u32(n + 0x40), 0);
        m.w32(T, 0x00ab53bc); m.w16(u32(T + 4), 0); m.w16(u32(T + 6), 0x76c);
        m.w32(u32(E - 4), 0);
        c.A(0x009957d0, at, T);
        m.w32(u32(E - 4), NONE);
        r.ebx = u32(kind);
        if ((kind & 0xff) === 1) {
          h('91d3');
          m.w32(u32(n + 0x40), club);
          m.w16(u32(at + 6), m.u16(0x00d54f9e)); m.w16(u32(at + 4), m.u16(0x00d54f9c)); m.w8(u32(at + 8), m.u8(0x00d54fa0));
          m.w32(T, 0x00ab53bc); m.w16(u32(T + 4), 0); m.w16(u32(T + 6), 0x76c);
          m.w32(u32(E - 4), 1);
          c.A(0x009957d0, u32(n + 0x50), T);
          m.w32(u32(E - 4), NONE);
          m.w8(u32(n + 0xc8), m.u8(u32(n + 0xc8)) + 1);
        }
        r.esi = who;
      } else if ((kind & 0xff) === 1) {
        h('936a');
        const n = c.A(0x00654f30, c.A(0x00722010, who));
        if (n !== 0) { h('9380'); m.w8(u32(n + 0xc9), m.u8(u32(n + 0xc9)) + 1); }
      }
      c.A(0x00654280, MSG);
      m.w16(u32(S + 0x24), m.u16(0x00d54f9c)); m.w16(u32(S + 0x26), m.u16(0x00d54f9e));
      m.w8(u32(S + 0x28), m.u8(0x00d54fa0));
      r.edi = u32(t);
      m.w32(u32(E - 4), 2);
      m.w8(u32(S + 0x2c), 0x5a);
      m.w32(u32(S + 0x30), club);
      m.w32(u32(S + 0x44), i8(kind));
      c.A(0x00657b40, t, who, MSG);
      if (c.A(0x0074d2e0, club) !== 0 && m.u32(u32(c.A(0x0074d2e0, club) + 0xb4)) !== 0) {
        h('92b4');
        const M2 = u32(S + 0x50);
        c.A(0x00654280, M2);
        m.w8(u32(E - 4), 3);
        c.A(0x006545d0, M2, club, u32(kind), who);
        const q = m.u32(u32(c.A(0x0074d2e0, club) + 0xb4));
        c.A(0x00657b40, t, c.under([M2], () => c.A(0x007ce5c0, vb(m, q, 4))), M2);
      }
    } finally { done(); }
  });

  // 00615d60 (on the board; a competition that is over; ret 4): each club's
  // season in it: the manager goes, or the board says what it thinks
  def(0x00615d60, 1, 'none', (R, t, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0x158), BIT = u32(S + 0x20), state = u32(E - 4);
    comp = u32(comp);
    const done = seh(R, E, 0x00a67a77);
    try {
      save(R, E - 0x148, 'ebp', 'edi');
      // (S: the stack pointer with ebx, esi saved too)
      const w = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v), g = o => m.u32(u32(S + o));
      const r = regs(R, { ebp: 0 }), c = caller(R, E - 0x150, r);
      w(0x3c, t); w(0x40, 0);
      w(0x4c, 0x00bf3ce0); w(0x50, 0); w(0x58, 0);
      for (const o of [0x60, 0x5f, 0x5e, 0x5d, 0x5c]) b(o, 0);
      for (const o of [0x66, 0x64, 0x62]) m.w16(u32(S + o), 0);
      m.w32(state, 0);
      w(0x68, 0x00bf3cf0); w(0x6c, 0); w(0x78, 0); w(0x74, 0); b(0x73, 0xff);
      m.w8(state, 1);
      const k1 = m.u8(0x00d0d30e), k2 = m.u8(0x00d0d310), k3 = m.u8(0x00d0d326);
      const news = c.A(PART, null, k1);
      w(0x10, news);
      const jobs = c.under([k1], () => c.A(PART, null, k2));
      w(0x38, jobs);
      const press = c.under([k2, k1], () => c.A(PART, null, k3));
      r.edi = comp;
      w(0x44, press);
      if (comp === 0 || c.x(comp, 0x58) !== 0) { h('61f9'); return; }        // untested
      bits(m, BIT);
      const n = m.u32(u32(m.u32(m.u32(CLUBLIST)) + 8));
      m.w8(state, 2);
      c.A(0x006129c0, BIT, 0, n, 1);
      const k = m.i8(u32(comp + 0x78)) - 1;
      b(0x34, k);
      if (k > -1) {
        save(R, E - 0x150, 'ebx', 'esi');
        c.esp = S;
        const boss = club => c.A(0x0074f5b0, club, 1);
        const bossVb = club => { const x = boss(club); return x === 0 ? 0 : vb(m, x, 4); };
        const how = club => { b(0x30, c.a(0x007b5470, comp, club)); r.ebp = g(0x30); return c.a(0x00611d00, g(0x3c), club, r.ebp) !== 0; };
        const undone = o => { m.w8(state, 2); w(o + 0xc, DATE_VT); w(o + 4, 0x00ab5e84); w(o, 0x00ab534c); };
        // what the board thinks
        const said = (club, o, kind, make) => {
          if (news === 0) return;                                            // untested
          make(u32(S + o));
          m.w8(state, kind);
          c.A(0x0055f800, u32(S + o), bossVb(club), club, comp, m.u32(u32(comp + 0xb0)), r.ebp);
          c.A(0x0064fd50, news, u32(S + o), club, 0);
          undone(o);
        };
        stages(R, c, comp, { BIT, K: u32(S + 0x34), G: u32(S + 0x40), ST: u32(S + 0x14), I: u32(S + 0x14), J: u32(S + 0x18), H: u32(S + 0x1c), ent: u32(S + 0x48), k: 'esi', s: 'ebx', i: 'esi', e: 'ebp', k2: 'esi', c: 'esi', gr: 'esi', none: true },
          club => {
            if (!how(club) || boss(club) === 0) {
              h('64ba');
              said(club, 0x7c, 4, M => { c.A(0x0074b770, M); m.w32(M, 0x00bf3c0c); m.w32(u32(M + 4), 0x00bf3c00); });
              return;
            }
            h('62e4');
            const him = () => c.A(0x007ce5c0, vb(m, boss(club), 4));
            if (boss(club) !== 0 && him() !== 0 && (r.ebx = jobs) !== 0) {
              h('6315');
              const b4 = vb(m, boss(club), 4);
              c.A(0x00679e40, jobs, c.under([club], () => c.A(0x007ce5c0, b4)), club);
            }
            r.ebx = news;
            if (news !== 0) {
              h('6342');
              const M = u32(S + 0xb0);
              c.A(0x0074b770, M);
              m.w32(M, 0x00bf3c7c); m.w32(u32(M + 4), 0x00bf3c70);
              m.w8(state, 3);
              c.A(0x0055fb10, M, bossVb(club), club, comp, m.u32(u32(comp + 0xb0)), r.ebp);
              c.A(0x00650040, news, M, club, 0xa);
              if (boss(club) !== 0 && him() !== 0 && (r.ebp = press) !== 0) {
                h('63e1');
                const b4 = vb(m, boss(club), 4);
                c.A(0x00659030, press, c.under([club, 0], () => c.A(0x007ce5c0, b4)), club, 0);
              }
              undone(0xb0);
            }
            if (boss(club) !== 0 && him() !== 0 && c.x(him(), 0x140) !== 0) no(0x0061647c);
            c.A(0x0074eac0, club);
          },
          club => {
            if (how(club) && boss(club) !== 0) {
              // its manager goes
              h('5f6d');
              const him = () => c.A(0x007ce5c0, vb(m, boss(club), 4));
              if (boss(club) !== 0 && him() !== 0 && jobs !== 0) {
                h('5f9e');
                const b4 = vb(m, boss(club), 4);
                c.A(0x00679e40, jobs, c.under([club], () => c.A(0x007ce5c0, b4)), club);
              }
              if (news !== 0) {
                h('5fcd');
                const M = u32(S + 0xe4);
                c.A(0x00611990, M);
                m.w8(state, 5);
                c.A(0x0055fb10, M, bossVb(club), club, comp, m.u32(u32(comp + 0xb0)), r.ebp);
                c.A(0x00650040, news, M, club, 0xa);
                undone(0xe4);
              }
              c.A(0x0074eac0, club);
              if (boss(club) !== 0) no(0x00616068);
              return;
            }
            h('60e5');
            said(club, 0x118, 6, M => c.A(0x00611960, M));
          });
        r.ebx = regs(R, {}).ebx; r.esi = regs(R, {}).esi;
        c.esp = u32(E - 0x150);
      }
      unbits(c, m, BIT);
    } finally { done(); }
  });

  // ---- small ones the next stops asked for ------------------------------------------------

  // 00401620 (a slot that answers no; ret 0xc)
  def(0x00401620, 3, 'u8', R => lo(eaxIn(R), 0));
  // 0054db90, 0055d280 (news messages; the file; ret 4): what is theirs
  // written
  def(0x0054db90, 1, 'u8', (R, t, f) => caller(R, R.sp, regs(R, {})).A(0x007388a0, CLUBS, R.m.u32(u32(t + 0x20)), f, 0, 0));
  def(0x0055d280, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: f, edi: t }), c = caller(R, E - 8, r), g = o => m.u32(u32(t + o));
    if (c.a(0x0072c4d0, CLUBS, g(0x20), f, 0) === 0) return lo(r.eax, 0);    // untested
    const x = g(0x24);
    h('d2a9:' + (m.u8(u32(f + 8)) === 0));
    const ok = m.u8(u32(f + 8)) === 0 ? c.a(0x00414530, CLUBS, x, f)
      : c.a(0x00974410, f, x !== 0 ? m.u32(u32(x + 8)) : NONE);              // untested
    if (ok === 0 || c.a(0x00974400, f, m.u8(u32(t + 0x28))) === 0) return lo(r.eax, 0);   // untested
    return lo(r.eax, c.a(0x00974400, f, m.u8(u32(t + 0x29))) !== 0 ? 1 : 0);
  });
  // 0076de10 (a player as another of his bases; ret 0xc): 00761d10: an
  // offer for him put with his contract, when there is one
  def(0x0076de10, 3, 'u8', (R, t, a, b, d) => withRegs(R, regs(R, {}), () => at(R, R.sp, 0x00761d10, u32(t - R.m.u32(u32(t - 4)) + 0xcc), a, b, d)));
  def(0x00761d10, 3, 'u8', (R, t, a, b, d) => {
    const E = R.sp;
    save(R, E, 'esi');
    const s = u32(t - 0xb4), r = regs(R, { esi: s }), c = caller(R, E - 4, r);
    if (c.A(0x00761720, s, 1) !== 0) { h('1d24'); c.A(0x0079b030, c.under([a, b, d], () => c.A(0x00761720, s, 0)), a, b, d); }
    return lo(r.eax, 1);
  });
  // 008b3330 (on the grounds' register; a club, the day; ret 8): its ground
  def(0x008b3330, 2, 'u32', (R, t, club, day) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(club), esi: u32(t) }), c = caller(R, E - 0xc, r), g = r.edi = c.A(0x0074f9c0, club);
    if (g === 0) { h('3346'); return 0; }                                   // no ground
    if ((m.u8(u32(g + 0x38)) & 0xc) === 0) return g;
    // a ground two clubs share: the other one while the note's days last
    h('3352');
    const e = r.esi = c.A(0x008b2e00, t, g);
    if (e === 0 || m.u32(u32(e + 0xc)) !== u32(club)) return g;
    r.ebx = u32(day);
    if (c.a(0x00420d80, u32(e + 0x18), day) !== 0) { h('3395'); return g; }
    if (c.a(0x00420d80, u32(e + 0x20), day) !== 0) { h('3383'); return m.u32(u32(e + 0x30)); }
    h('338c');
    return m.u32(u32(e + 0x14)) || g;
  });
  // 008b37b0 (the same; a match, where another kind goes, where a place
  // goes; ret 0xc): the home club's ground for it (+8)
  def(0x008b37b0, 3, 'u8', (R, t, x, kind, place) => {
    const m = R.m, E = R.sp, g = o => m.u32(u32(x + o));
    x = u32(x);
    save(R, E, 'esi');
    const r = regs(R, { esi: x }), c = caller(R, E - 4, r);
    m.w32(u32(x + 8), c.A(0x008b3330, t, g(0x10), u32(x + 0x24)));
    if (m.u16(u32(x + 0x38)) === 0x7d3 && g(4) !== 0 && c.X(g(4), 8) === 0x13db94 && c.X(g(0x10), 8) === 0xa9) {
      h('37ef');                                                            // (a club that plays that one elsewhere)
      m.w32(u32(x + 8), c.A(0x00547fb0, m.u32(0x00d54f20), 0x2f5));
    }
    if (g(4) !== 0 && c.x(g(4), 0x58) !== 0 && m.u8(u32(g(0x10) + 0x24)) === 1 && c.X(g(0x10), 8) === 0x17b) {
      h('3827');
      m.w8(kind, 3);
      m.w32(place, c.A(0x00418180, m.u32(0x00d54ef4), 0x186));
      return lo(r.eax, 0);
    }
    if (m.u8(u32(g(0x10) + 0x24)) === 1) {
      // a nation: its home is no fixed ground in some of them
      h('3853');
      const nat = g(0x10);
      let none = m.u32(u32(nat + 0x20)) !== 0;
      if (!none) {
        const id = c.X(nat, 8);
        if (id === 0x319 || id === 0x303 || id === 0x308 || id === 0x673) {
          h('387f');
          const a = m.i16(u32(g(0x18) + 0x48));
          none = a + 0x7d0 < m.i16(u32(nat + 0x48)) && a < 0x1388;
        }
      }
      if (none) m.w32(u32(x + 8), 0);
      if (g(8) === 0) {
        h('38ae');
        m.w8(kind, 3);
        m.w32(place, c.A(0x0074d2f0, nat));
        return lo(r.eax, 0);
      }
    }
    h('38c9');
    return lo(r.eax, 1);
  });

  // ---- slots and small helpers behind the recorded calls ----------------------------------

  const word = v => (R => lo16(eaxIn(R), v));
  def(0x00648b80, 0, 'u16', word(0xf));
  def(0x00608050, 0, 'u16', word(0x387));
  def(0x006d0e90, 1, 'u16', word(0xffff));
  def(0x007b8c90, 0, 'u16', (R, t) => lo16(eaxIn(R), R.m.u16(u32(t + 0x24))));
  // 0076d6a0: what the object says of 0x3e (its vf +0x18)
  def(0x0076d6a0, 0, 'u32', (R, t) => caller(R, R.sp, regs(R, {})).X(t, 0x18, 0x3e));
  // 0076de60 (a player as another of his bases; whether by 00975770; ret 4):
  // 0075ed20: today and the day kept 0x84 before, compared or counted
  def(0x0076de60, 1, 'u32', (R, t, k) => withRegs(R, regs(R, {}), () => at(R, R.sp, 0x0075ed20, u32(t - R.m.u32(u32(t - 4)) + 0xcc), k)));
  def(0x0075ed20, 1, 'u32', (R, t, k) => withRegs(R, regs(R, {}), () => at(R, R.sp, (k & 0xff) !== 0 ? 0x00975770 : 0x00975ee0, 0x00d54f98, u32(t - 0x84))));
  // 0075ed50 (ret 4), 0079b440 (on its +0x80; ret 4): a point more of kind 3
  def(0x0075ed50, 1, 'u8', (R, t, v) => {
    const x = R.m.u32(u32(t + 0x80));
    if (x === 0) { h('ed5a'); return 0; }                                    // untested
    return lo(caller(R, R.sp, regs(R, {})).A(0x0079b440, x, v), 1);
  });
  def(0x0079b440, 1, 'none', (R, t, v) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: u32(t) }));
    const k = c.a(0x0079ab20, t, 3, v);
    m.w8(u32(E + 4), k);
    if (i8(k) >= 0) { h('b457'); c.X(t, 0x10, m.u32(u32(E + 4)), 1, 1); }
  });
  def(0x007b8cd0, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x20)));
  // 00660b60 (a list of bytes; a number; ret 4): the byte
  def(0x00660b60, 1, 'u8', (R, t, k) => {
    const m = R.m;
    if (i32(k) < 0 || i32(k) >= m.i32(u32(t + 8))) no(0x00981500);
    return lo(k, m.u8(u32(m.u32(u32(t + 4)) + k)));
  });
  // 007ff0f0 (a competition; a club; ret 4): its league's year before this
  // one's or past 0xd2
  def(0x007ff0f0, 1, 'u8', (R, t, club) => {
    const m = R.m, y = m.i16(u32(m.u32(u32(club + 0x28)) + 0xa));
    return y < m.i16(u32(t + 0x1c)) || y > 0xd2 ? 1 : 0;
  });
  // 0042eca0 (where it goes, the file, a two-list container; ret 0xc): an
  // object read back by its place and its number
  def(0x0042eca0, 3, 'u8', (R, t, out, f, all) => {
    const m = R.m, E = R.sp, I = u32(E + 4), N = u32(E + 8);
    out = u32(out); f = u32(f); all = u32(all);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), esi: f, edi: out }), c = caller(R, E - 0xc, r);
    const put = v => { m.w32(out, v); return v; }, is = x => c.X(x, 8) === m.u32(N);
    put(0);
    if (c.a(0x009741b0, f, I) === 0) { h('ed54'); return 0; }                // untested
    if (m.u16(I) === 0xffff) { h('ed82'); return 1; }
    if (c.a(0x00974210, f, N) === 0 || m.i16(I) < 0) { h('ed54:2'); return 0; }     // untested
    r.esi = all;
    const list = u32(all + 0xc);
    if (m.i16(I) < m.i32(u32(all + 0x14))) {
      const x = put(c.X(list, 0x24, m.i16(I)));
      if (x !== 0 && is(x)) { h('ed82:2'); return 1; }
    }
    const l = m.u32(all);
    let x = put(m.i16(I) < m.i32(u32(l + 8)) ? c.X(l, 0x24, m.i16(I)) : 0);
    if (x === 0) { h('ed54:3'); return 0; }                                  // untested
    if (is(x)) { h('ed8a'); return put(c.A(0x00404730, all, m.i16(I))) !== 0 ? 1 : 0; }
    x = put(c.A(0x0042eaf0, all, m.u32(N)));
    if (x === 0) { h('ed54:4'); return 0; }                                  // untested
    if (m.u8(u32(u32(t) + 0xac)) === 0) {
      h('ed66');                                                             // untested
      r.esi = u32(m.i16(I));
      c.X(list, 0xc, x, m.i16(I), 1);
      m.w32(u32(m.u32(out) + 8), m.i16(I));
    }
    return 1;
  });
  // 00895aa0 (this unused; a kind, where its rule goes, where 6 goes; ret
  // 0xc): the rule of kinds 0 to 5: +0 a word, +4 a number, +8 and +9
  // (where they stand; the word 0: 1, the byte 0: 1, -1: 0)
  const RULES = [[0, 0x00895ad7, -1], [0, 0x00895aeb, 0], [0, 0x00895aff, 0], [0, 0x00895aff, 0], [0x00895b1a, 0x00895b10, 0], [0x00895b31, 0x00895b26, 0x00895b2d]];
  def(0x00895aa0, 3, 'u8', (R, t, kind, out, six) => {
    const m = R.m, k = i8(kind);
    if (six !== 0) m.w8(u32(six), 6);
    if (out === 0) { h('5ab5'); return lo(six, 1); }
    save(R, R.sp, 'esi');
    if (k < 0 || k > 5) { h('5b3a'); return lo(six, 0); }                    // untested
    const [a, b, d] = RULES[k];
    m.w16(u32(out), a ? imm(a, 2) : 1); m.w32(u32(out + 4), imm(b, 4)); m.w8(u32(out + 8), d > 0 ? imm(d) : d + 1); m.w8(u32(out + 9), 0);
    return 1;
  });
  // 0079cf40 (on an offer's record; the file; ret 4): its club, day and four
  // more objects by their numbers
  def(0x0079cf40, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, id = o => { const x = m.u32(u32(t + o)); return x !== 0 ? m.u32(u32(x + 8)) : NONE; };
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: f }), c = caller(R, E - 8, r);
    c.A(0x00974440, f, id(4));
    c.A(0x00974410, f, m.u16(u32(t + 8)));
    for (const o of [0xc, 0x10, 0x14]) c.A(0x00974440, f, id(o));
    const last = r.esi = id(0x18);
    return lo(c.A(0x00974440, f, last), 1);
  });
  // 0080edc0 (a list of rows of 8; another list; ret 4): each row's object
  // put in the other (vf +4); ax: how many rows
  def(0x0080edc0, 1, 'u16', (R, t, to) => {
    const m = R.m, E = R.sp, n = () => m.i16(u32(t + 0x24));
    t = u32(t); to = u32(to);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 });
    if (n() > 0) {
      save(R, E - 8, 'ebx');
      r.ebx = to;
      const c = caller(R, E - 0xc, r);
      for (let i = 0; i < n(); r.edi = ++i) {
        const x = r.eax = m.u32(u32(m.u32(u32(t + 0x20)) + 8 * i));
        if (x !== 0) c.X(to, 4, x);
      }
    }
    return lo16(r.eax, n());
  });
  // 008b79d0 (thiscall; a match; ret 4): told to the season's rows of its
  // competition whose club is this one's: vf +0x28 where vf +0x24 says so,
  // vf +0x2c where not
  def(0x008b79d0, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, I = u32(E + 4);
    t = u32(t); x = u32(x);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'ebp', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 0x10, r);
    const part = r.ebx = c.A(PART, null, m.u8(0x00d0d30c));
    r.ebp = x;
    m.w32(u32(E - 4), part);
    const comp = () => m.u32(u32(x + 0x4c));
    if (comp() !== 0 && [1, 4, 5].includes(m.u8(u32(x + 0x8d)))) { h('7a87'); return; }
    m.w8(I, 0);
    if (m.i8(u32(part + 0x14)) <= 0) { h('7a87:2'); return; }
    r.ebx = u32(part + 0xc);
    save(R, E - 0x10, 'esi');
    c.esp = u32(E - 0x14);
    do {
      const row = r.esi = c.X(r.ebx, 0x24, m.u32(I));
      const club = m.u32(u32(row + 0xc));
      if (m.u8(u32(row + 0x14)) !== 0 && (comp() === 0 || club === comp())
          && club !== 0 && m.u32(u32(club + 0x88)) === m.u32(u32(t + 0x14))) {
        if (c.x(t, 0x24, row) !== 0) { h('7a62'); c.X(t, 0x28, row, x); } else { h('7a6b'); c.X(t, 0x2c, row); }
      }
      m.w8(I, m.u8(I) + 1);
    } while (m.i8(I) < m.i8(u32(part + 0x14)));
  });
  // 00820170 (a list of numbers with a count of one byte; a number, its
  // place; ret 8): put in at the place, the later ones moved up
  def(0x00820170, 2, 'none', (R, t, v, place) => {
    const m = R.m, E = R.sp, k = i8(place);
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t }));
    m.w32(u32(E - 0x14), 0x0082018e);     // (kept: a message copies it)
    m.w32(u32(t + 4), c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(4 * i8(m.u8(u32(t + 8)) + 1))));
    const n = m.i8(u32(t + 8)), p = m.u32(u32(t + 4));
    if (n > k) save(R, E - 8, 'ebx');
    for (let i = n; i > k; i--) m.w32(u32(p + 4 * i), m.u32(u32(p + 4 * i - 4)));
    m.w32(u32(p + 4 * k), v);
    m.w8(u32(t + 8), n + 1);
  });
  // 0055fd30 (a news message; the file; ret 4): what is theirs written
  def(0x0055fd30, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, g = o => m.u32(u32(t + o));
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: f }), c = caller(R, E - 8, r);
    const ok = c.a(0x0072c4d0, CLUBS, g(0x20), f, 0) !== 0 && c.a(0x007388a0, CLUBS, g(0x24), f, 0, 0) !== 0
      && c.a(0x00738360, CLUBS, g(0x28), f) !== 0 && c.a(0x00974400, f, m.u8(u32(t + 0x30))) !== 0;
    if (!ok) { h('fd4d'); return lo(r.eax, 0); }                             // untested
    return lo(r.eax, c.a(0x00738360, CLUBS, g(0x2c), f) !== 0 ? 1 : 0);
  });

  // 007d7770 (on the fixtures; a match, its kind of day; ret 8): the other
  // match of the two sides, of the same stage and with a tie rule 3 or 4,
  // looked for from 0xe days before to 0x1c after that; the earlier of the
  // two gets the rule 3, the later the rule 4
  def(0x007d7770, 2, 'none', (R, t, o, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), VT = 0x00ab53bc;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a7b498);
    try {
      save(R, E - 0x2c, 'ebx');
      m.w32(u32(E - 0x2c), t);
      const r = regs(R, { ebx: t }), c = caller(R, E - 0x30, r);
      if (m.u8(u32(t + 0x5bc)) === 0) { h('7799'); c.A(0x007d7770, m.u32(u32(t + 0x5c0)), o, kind); return; }   // untested
      save(R, E - 0x30, 'esi', 'edi');
      c.esp = S;
      r.edi = o;
      const date = (at_, from) => {
        const y = m.u16(u32(from + 6));
        m.w16(u32(S + at_ + 4), m.u16(u32(from + 4)));
        m.w16(u32(S + at_ + 6), y);
      };
      let d = c.A(0x00995b80, u32(o + 0x24), u32(S + 0x20), 0xe);
      r.esi = VT;
      m.w32(u32(S + 0x18), VT);
      date(0x18, d);
      m.w32(u32(E - 4), 0);
      m.w32(u32(S + 0x20), VT);
      d = c.A(0x009761a0, u32(S + 0x18), 0x1c);
      m.w32(u32(S + 0x20), VT);
      date(0x20, d);
      m.w32(u32(S + 0x10), VT);
      m.w8(u32(E - 4), 2);
      date(0x10, u32(S + 0x18));
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const w16 = k => m.u16(u32(S + k)), tie = x => m.u32(u32(x + 0x44)), g = (x, k) => m.u32(u32(x + k));
      const rule = x => c.X(tie(x), 8);
      let other = 0;
      while (!other) {
        if (w16(0x16) > w16(0x26) || (w16(0x16) === w16(0x26) && i16(w16(0x14)) > i16(w16(0x24)))) { h('799e'); return; }
        const list = r.ebx = c.A(0x007d7150, t, u32(S + 0x10), m.u32(u32(E + 8)));
        m.w32(u32(E + 4), m.u16(u32(list + 8)));
        r.ebp = 0;
        for (let i = 0; i < i16(m.u16(u32(E + 4))); r.ebp = ++i) {
          const x = r.esi = c.X(list, 0x24, i);
          if (g(x, 0x10) === g(o, 0x18) && g(x, 0x18) === g(o, 0x10) && tie(x) !== tie(o) && g(x, 4) === g(o, 4)
              && m.u16(u32(x + 0x48)) === m.u16(u32(o + 0x48)) && tie(x) !== 0 && (rule(x) === 3 || rule(x) === 4)) { other = x; break; }
        }
        if (other) break;
        d = c.A(0x009761a0, u32(S + 0x10), 1);
        r.ebx = t;
        date(0x10, d);
      }
      const give = (x, k) => { if (rule(x) !== k) { h('7922:' + k); m.w32(u32(x + 0x44), c.A(0x00466d50, m.u32(0x00d54f28), k)); } };
      const before = c.a(0x00435070, u32(o + 0x24), u32(other + 0x24)) !== 0;
      h('7905:' + before);
      give(before ? o : other, 3);
      give(before ? other : o, 4);
    } finally { done(); }
  });

  // 00810cf0 (on a stage's draw; a side's number; ret 4): the match both of
  // whose marks of one side (+0x51 and +0x53, or +0x52 and +0x54) are that
  // number; 0 for none and for -1
  def(0x00810cf0, 1, 'u32', (R, t, side) => {
    const m = R.m, E = R.sp, I = u32(E + 4), n = side & 0xff;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    if (n === 0xff) { h('0d45'); return 0; }
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r), rows = () => m.u32(u32(t + 0x1c));
    r.ebx = lo(r.ebx, n);
    m.w8(I, 0);
    if (m.i8(u32(rows() + 0x14)) <= 0) { h('0d45:2'); return 0; }            // untested
    do {
      const x = c.X(u32(rows() + 0xc), 0x24, m.u32(I)), is = o => m.u8(u32(x + o)) === n;
      if ((is(0x51) && is(0x53)) || (is(0x52) && is(0x54))) return x;
      m.w8(I, m.u8(I) + 1);
    } while (m.i8(I) < m.i8(u32(rows() + 0x14)));
    return 0;
  });

  def(0x0046de80, 0, 'u32', (R, t) => { const x = R.m.u32(u32(t + 0x24)); return x !== 0 ? u32(R.m.i8(u32(x + 0xb))) : 0; });

  // 007b85f0 (a competition not finished yet): its first stage told by its
  // kind (vf +0x40: 007e34a0; vf +0x44: 00819e10)
  def(0x007b85f0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (m.u8(u32(t + 0xd5)) !== 0 || m.i8(u32(t + 0x78)) <= 0) { h('8638'); return; }
    save(R, E, 'esi');
    const r = regs(R, {}), c = caller(R, E - 4, r), old = r.esi;
    const x = r.esi = c.X(u32(t + 0x70), 0x24, 0);
    if (x === 0) { h('8637'); return; }                                      // untested
    const to = c.x(x, 0x40) !== 0 ? 0x007e34a0 : c.x(x, 0x44) !== 0 ? 0x00819e10 : 0;
    if (to === 0) { h('8637:2'); return; }                                   // untested
    r.esi = old;
    withRegs(R, r, () => at(R, E, to, x));
  });
  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayS07 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
