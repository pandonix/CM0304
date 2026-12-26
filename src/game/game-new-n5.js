// W2C-N5: a new game's money and training: every club's finances made
// (005e5de0 and under it: the kinds of finance object, the first year's
// budgets 0077ff70, 005e83a0, 0077c3b0, the wealth of a club's owner
// 007a55c0, debts 005e3dc0) and the training regimes read (006bf800 and
// under it), ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 15).
//
// Conventions as in game-new-n3.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp, S the esp of its body; locals are kept
// where the original has them (their offsets from S). Callees are entered at
// the original's esp for the call. Branches the recorded calls do not take
// are marked untested (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const CRT = node ? require('../core/crt.js') : root.CMCrt;
  const { at, vat, saveReg } = B;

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

  // the branches taken (labels; read by src/test/game-new-n5.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const RAND = 0x00982790, RNG = 0x00eee510, NEW = 0x009740c0, DELETE = 0x009740b0;
  const PEOPLE = 0x00d54efc, NATIONS = 0x00d54ef4, TODAY = 0x00d54f98, DATE_VT = 0x00ab53bc;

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
    // _ftol called from here, returning to ra
    c.ftol = (ra, x) => { m.w32(u32(c.esp - 4), ra); saveReg(R, u32(c.esp - 8), 'ebp'); return (r.eax = u32(ftol(x))); };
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

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  function wf32(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  // the locals by their distance from the esp S of the body: w / s / b store
  // a dword, a word, a byte; q a double; d / sw / sb / f read
  const frame = (m, S) => ({
    w: (o, v) => m.w32(u32(S + o), v), s: (o, v) => m.w16(u32(S + o), v), b: (o, v) => m.w8(u32(S + o), v),
    q: (o, v) => w64(m, S + o, v), f: o => f64(m, S + o),
    d: o => m.u32(u32(S + o)), i: o => m.i32(u32(S + o)), sw: o => m.i16(u32(S + o)), ub: o => m.u8(u32(S + o)), at: o => u32(S + o),
  });
  const f32buf = x => { dv.setFloat32(0, x, true); return dv.getUint32(0, true); };
  // _ftol reached by a jump (no return address of this function's own): its
  // own frame lies where this function's was
  function ftolTail(R, E, x) {
    const m = R.m;
    saveReg(R, u32(E - 4), 'ebp');
    const e = u32((E - 0x24) & ~15);
    m.w32(u32(e + 0x18), f32buf(x));
    let n = Math.round(x);                                  // fistp: to the nearest, a half to the even one
    if (Math.abs(x % 1) === 0.5 && n % 2 !== 0) n -= 1;
    const b = BigInt.asUintN(64, BigInt(n));
    m.w32(u32(e + 0x10), Number(b & 0xffffffffn));
    m.w32(u32(e + 0x14), Number(b >> 32n));
    if (Number(b & 0xffffffffn) === 0 && (Number(b >> 32n) & 0x7fffffff) === 0) m.w32(u32(e + 0x18), f32buf(x));
    else m.w32(e, f32buf(x - n));
    return ftol(x);
  }

  const REP = 0x00754570, PART = 0x009824d0, CLUBS = 0x00d54edc, TEXT = 0x00ab53f8, NODATE = DATE_VT;
  const FREE = 0x00a3ff52, QSORT = 0x00a4010e;

  // ---- money: small ones ------------------------------------------------------------------

  // 00753e60, 009c1e30: how much of the income is spent (the plain kinds: all
  // of it, 100; the full one: +0x14); 00753e90: the money set (ret 4)
  def(0x00753e60, 0, 'u32', () => 0x64);
  def(0x009c1e30, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x14)));
  def(0x00753e90, 1, 'u32', (R, t, v) => { R.m.w32(u32(t + 4), v); return u32(v); });
  // 0072eb20 (thiscall on the database): both parts of the list at +0x88
  // made ready
  def(0x0072eb20, 0, 'none', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    save(R, R.sp, 'esi');
    const x = r.esi = m.u32(u32(t + 0x88));
    c.X(m.u32(x), 0x18, 1, 1);
    return c.X(u32(x + 0xc), 0x18, 1, 1);
  }));
  // 0072cea0 (thiscall on a message; delete it too: bit 0; ret 4)
  def(0x0072cea0, 1, 'u32', (R, t, flag) => run(R, R.sp - 4, (c, r) => {
    save(R, R.sp, 'esi');
    r.esi = u32(t);
    c.A(0x0065ee40, t);
    if (flag & 1) c.A(0x0071d2d0, null, t, 0x1c);
    return u32(t);
  }));
  // 0054b530 (thiscall on the message to the boards; the club, two of its
  // finances' numbers, one more, the owner; ret 0x14)
  def(0x0054b530, 5, 'u32', (R, t, club, a, b, k, man) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    m.w32(u32(t + 0x28), a); m.w32(u32(t + 0x20), club);
    m.w32(u32(t + 0x2c), k); m.w32(u32(t + 0x30), b); m.w32(u32(t + 0x24), man);
    if (u32(man) !== 0 && c.A(0x00722010, man) !== 0) {
      const p = c.A(0x00722010, m.u32(u32(t + 0x24)));
      m.w8(u32(t + 0x36), c.X(vb(m, p), 0x164));
      const q = c.A(0x00722010, m.u32(u32(t + 0x24)));
      c.X(q, 0x24);
    } else { h('b591'); r.eax = lo(u32(man) !== 0 ? r.eax : u32(b), 0xa); m.w8(u32(t + 0x36), 0xa); }
    m.w8(u32(t + 0x37), r.eax);
    const of = m.u32(u32(t + 0x20));
    if (of === 0) { h('b5ad'); m.w16(u32(t + 0x34), 0xdac); return r.eax; }      // untested
    m.w16(u32(t + 0x34), c.A(REP, of));
    return r.eax;
  }));
  // 0054cf30 (thiscall on that message; a stream; ret 4): written
  def(0x0054cf30, 1, 'u8', (R, t, s) => run(R, R.sp - 8, (c, r, m) => {
    t = u32(t); s = u32(s);
    save(R, R.sp, 'esi', 'edi');
    r.esi = s; r.edi = t;
    const club = m.u32(u32(t + 0x20)), PUT = 0x00974440;
    let ok;
    if (m.u8(u32(s + 8)) === 0) ok = c.a(0x0040e1a0, 0x00d54ec8, club, s);
    else { h('cf50'); ok = c.a(PUT, s, club !== 0 ? m.u32(u32(club + 8)) : NONE); }
    ok = ok !== 0 && c.a(0x0072c4d0, 0x00d54ec8, m.u32(u32(t + 0x24)), s, 0) !== 0
      && c.a(PUT, s, m.u32(u32(t + 0x28))) !== 0 && c.a(PUT, s, m.u32(u32(t + 0x2c))) !== 0
      && c.a(PUT, s, m.u32(u32(t + 0x30))) !== 0
      && c.a(0x00974400, s, m.u8(u32(t + 0x37))) !== 0 && c.a(0x00974400, s, m.u8(u32(t + 0x36))) !== 0
      && c.a(0x00974410, s, m.u16(u32(t + 0x34))) !== 0;
    return lo(r.eax, ok ? 1 : 0);
  }));
  // 006c3370 (thiscall on the list of moves; a team, a list or 0; ret 8):
  // the moves to or from that team put in the list; how many (ax)
  def(0x006c3370, 2, 'u16', (R, t, team, list) => {
    const E = R.sp;
    return run(R, E - 0x18, (c, r, m) => {
      t = u32(t); team = u32(team); list = u32(list);
      const n = m.i32(u32(t + 0x10));
      save(R, u32(E - 8), 'ebx');
      m.w32(u32(E - 4), t); m.w32(u32(E - 8), 0);
      r.eax = 0; r.ebx = 0;
      if (n <= 0) { h('33f3'); return 0; }                                    // untested
      save(R, u32(E - 0xc), 'ebp', 'esi', 'edi');
      r.edi = list; r.ebp = u32(t + 8);
      let k = 0;
      for (let i = 0; i < m.i32(u32(t + 0x10)); r.ebx = ++i) {
        const e = r.esi = c.X(u32(t + 8), 0x24, i);
        if (e === 0 || c.a(0x00719d10, e) !== 0) continue;
        if (m.u32(u32(e + 8)) !== team && c.A(0x00719ff0, e) !== team) continue;
        if (list !== 0) c.X(list, 4, e);
        m.w32(u32(E - 8), ++k);
      }
      return lo16(m.u32(u32(t + 0x10)), k);
    });
  });

  // 00753ed0 (thiscall on a small finance object; delete it too: bit 0;
  // ret 4): from the list of N1, 00754dc0 needs it
  def(0x00753ed0, 1, 'u32', (R, t, flag) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    m.w32(t, 0x00c12134);
    if (flag & 1) c.A(DELETE, null, t);
    return t;
  }));
  // 00754dc0 (thiscall on a club; the smallest kind wanted; ret 4): its
  // finances made: a small object first (one of two kinds), and unless that
  // says 1 (slot 0x14) the full object in its place
  def(0x00754dc0, 1, 'none', (R, t, flag) => {
    const E = R.sp, done = seh(R, E, 0x00a7635b);
    try {
      return run(R, E - 0x14, (c, r, m) => {
        t = u32(t);
        const F = u32(t + 0xd0);
        save(R, u32(E - 0xc), 'esi', 'edi');
        r.esi = t; r.eax = m.u32(F);
        if (r.eax === 0) {
          const p = c.A(NEW, null, 0xc);
          if ((flag & 0xff) !== 0) {
            h('4ded');
            if (p === 0) no(0x00754e1f);
            m.w32(u32(p + 8), 0); m.w32(p, 0x00c12264); m.w32(F, p);
            return p;
          }
          if (p === 0) no(0x00754e55);
          m.w32(p, 0x00c12134); m.w32(u32(p + 8), 0); m.w32(F, p);
        }
        if (c.x(m.u32(F), 0x14) === 1) return r.eax;
        const money = r.edi = c.X(m.u32(F), 0x98);
        if (m.u32(F) !== 0) c.X(m.u32(F), 0, 1);
        const p = c.A(NEW, null, 0x1e8);
        m.w32(u32(E + 4), p);
        m.w32(u32(E - 4), 0);
        if (p === 0) no(0x00754eb8);
        c.A(0x0077cd10, p, t, money, 0, 0);
        m.w32(u32(E - 4), NONE);
        m.w32(F, p);
        return c.X(p, 4, t);
      });
    } finally { done(); }
  });
  // 0077cd10 (thiscall on a new full object; the club, its money, two nobody
  // reads; ret 0x10): empty (+0x3c is left as it was)
  def(0x0077cd10, 4, 'u32', (R, t, club, money) => {
    const m = R.m, LIST = 0x00c12128;
    t = u32(t);
    const zero = (a, b) => { for (let o = a; o <= b; o += 4) m.w32(u32(t + o), 0); };
    m.w32(t, 0x00c12594); m.w32(u32(t + 4), money); m.w32(u32(t + 8), club);
    zero(0x98, 0xe4); zero(0xec, 0x138); zero(0x140, 0x18c); zero(0x194, 0x1e0);
    for (const o of [0x94, 0xe8, 0x13c, 0x190]) m.w32(u32(t + o), LIST);
    zero(0x88, 0x8c); zero(0xc, 0x10); m.w32(u32(t + 0x14), 0x64); zero(0x18, 0x38);
    zero(0x40, 0x64); zero(0x6c, 0x84);
    for (const o of [0x68, 0x69, 0x90, 0x1e4, 0x1e5]) m.w8(u32(t + o), 0);
    return t;
  });
  // 00755c90 (thiscall on a club): its owner's wealth made anew (+0xd4)
  def(0x00755c90, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    const old = m.u32(u32(t + 0xd4));
    if (old !== 0) { h('5c9d'); m.w32(u32(old + 8), NODATE); c.A(DELETE, null, old); }   // untested
    const p = c.A(NEW, null, 0x14);
    if (p === 0) no(0x00755cd0);
    m.w32(u32(p + 8), NODATE); m.w16(u32(p + 0xe), 0x76c); m.w16(u32(p + 0xc), 0);
    m.w32(u32(t + 0xd4), p);
    return c.A(0x007a55c0, p, t, TODAY);
  }));
  // 007766c0 (thiscall on a small finance object; the club; ret 4)
  def(0x007766c0, 1, 'u32', (R, t, club) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    m.w32(u32(t + 8), club);
    const v = c.X(t, 0xc0, m.u32(u32(t + 4)));
    m.w32(u32(t + 4), v);
    return v;
  }));
  // 007766e0 (thiscall on such an object; its money; ret 4): not above one
  // and a half times the club's reputation squared, nor (what it had) below
  // the same less than nothing
  def(0x007766e0, 1, 'u32', (R, t, v) => {
    const E = R.sp;
    return run(R, E - 0x14, (c, r, m) => {
      t = u32(t); v = i32(v);
      const club = m.u32(u32(t + 8));
      save(R, u32(E - 0xc), 'esi', 'edi');
      r.esi = t;
      const F = frame(m, c.esp);
      const lim = (at0, k, ra) => {
        const a = i16(c.A(REP, club));
        F.w(at0, a); F.q(0xc, a);
        const b = i16(c.A(REP, club));
        F.w(at0, b);
        return c.ftol(ra, b * a * k);
      };
      const top = i32(lim(8, 1.5, 0x00776720));
      r.edi = u32(v);
      if (v > top) { h('672b'); return u32(lim(0x18, 1.5, 0x00776761)); }
      const low = i32(lim(0x18, -1.5, 0x0077679f));
      if (m.i32(u32(t + 4)) < low) { h('67a4'); return u32(lim(0x18, -1.5, 0x007767dd)); }
      return u32(v);
    });
  });
  // 00776800 (thiscall on the full object; its money; ret 4): a debt of more
  // than 35 million taken back to that, less some
  def(0x00776800, 1, 'u32', (R, t, v) => run(R, R.sp, (c, r, m) => {
    const LOW = -35000000;
    if (i32(v) >= LOW) return u32(v);
    h('680b');                                                                // untested
    const x = i32(i32(v) + LOW);
    m.w32(u32(R.sp + 4), x);
    return u32(LOW - i32(c.ftol(0x00776823, x * -0.15)));
  }));
  // 00779210 (thiscall): the club is in neither of two nations (al)
  def(0x00779210, 0, 'u8', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    save(R, R.sp, 'esi');
    r.esi = u32(t);
    const club = m.u32(u32(t + 8));
    r.eax = club;
    if (club === 0) { h('924b'); return lo(r.eax, 1); }                        // untested
    const nat = r.eax = m.u32(u32(club + 0x9c));
    if (nat === 0) { h('924b:n'); return lo(r.eax, 1); }                       // untested
    if (c.X(nat, 8) === 0x301 || c.X(nat, 8) === 0x303) { h('924b:t'); return lo(r.eax, 1); }
    return lo(r.eax, 0);
  }));
  // 00779250 (thiscall): what a club of standing gets for its division
  def(0x00779250, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 8, (c, r, m) => {
      t = u32(t);
      m.w32(u32(E - 4), t);
      save(R, u32(E - 4), 'esi');
      r.esi = t;
      const club = m.u32(u32(t + 8));
      if (club === 0 || i16(c.A(REP, club)) <= 0x1482 || c.X(club, 0x34) === 0) return 0;
      h('9272');
      save(R, u32(E - 8), 'edi');
      c.esp = u32(E - 0xc);
      const k = m.i16(u32(c.X(club, 0x34) + 0x60));
      r.edi = lo16(r.edi || 0, k);
      const v = Math.imul(Math.imul(i16(c.A(REP, club)) - 0x1388, k), 0xc8);
      m.w32(u32(E - 4), v);
      return u32(Math.max(0xc350, i32(c.ftol(0x007792ae, v * 0.058823529411764705))));
    });
  });
  // 007792d0 (thiscall): the most a club may owe, or be let spend
  def(0x007792d0, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 8, (c, r, m) => {
      t = u32(t);
      m.w32(u32(E - 4), t);
      save(R, u32(E - 4), 'esi');
      r.esi = t;
      const club = m.u32(u32(t + 8)), X = u32(E - 4);
      if (club === 0) { h('92db'); return 0xe4e1c0; }                          // untested
      let v = Math.imul(i16(c.A(REP, club)), 0x9c4);
      m.w32(X, v);
      const k = i8(c.X(t, 0x18));
      if (k !== 0) {
        v = i32(c.ftol(0x0077934d, v * (k === 2 ? 1.25 : k === 1 ? 1.05 : k === -1 ? 0.5 : k === -2 ? 0.25 : 0.65)));
        m.w32(X, v);
      }
      save(R, u32(E - 8), 'edi');
      c.esp = u32(E - 0xc);
      const id = c.X(m.u32(u32(club + 0x9c)), 8);
      v = i32(c.ftol(0x007793c3, v * (id === 0x2fd ? 1.1 : id === 0x301 ? 0.75 : id === 0x303 ? 0.8 : id === 0x308 ? 1.2 : id === 0x31c ? 1.15 : 0.95)));
      r.edi = u32(v);
      const money = m.i32(u32(t + 4));
      m.w32(X, v);
      if (v <= money) {
        if (money > 0x5f5e100) { h('94aa'); v = i32(v + money - 0x5f5e100); }
        return u32(v);
      }
      const boss = c.A(0x00753030, club);
      if (boss === 0) { h('94b1'); return u32(v); }
      save(R, c.esp, 'ebx');
      c.esp = u32(E - 0x10);
      const his = r.ebx = c.X(boss, 0xc) & 0xffff;
      const d = i16(c.A(REP, club) - his);
      c.esp = u32(E - 0xc);
      if (d > 0x9c4) { h('9402'); return u32(c.ftol(0x00779411, v * 0.5)); }
      if (d > 0x6d6) { h('941d'); return u32(c.ftol(0x0077942c, v * 0.65)); }
      if (d > 0x3e8) { h('943e'); return u32(c.ftol(0x0077944d, v * 0.8)); }
      if (d > 0x1f4) { h('9459'); return u32(c.ftol(0x00779468, v * 0.85)); }
      if (d > 0) { h('9473'); return u32(c.ftol(0x00779482, v * 0.9)); }
      if (d > -0x1f4) { h('948e'); return u32(c.ftol(0x0077949d, v * 0.95)); }
      h('9488');
      return u32(v);
    });
  });
  // 0077a330 (thiscall): what the season tickets bring: the club, its owner,
  // its nation and its usual crowd
  def(0x0077a330, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 0x10, (c, r, m) => {
      t = u32(t);
      save(R, u32(E - 8), 'ebx', 'edi');
      r.edi = t;
      const club = m.u32(u32(t + 8)), V = u32(E - 8), W = u32(E - 4);
      if (club === 0) { h('a340'); return 0xfa; }                              // untested
      let k = 0xa;
      const boss = m.u32(u32(club + 0xb4));
      r.ebx = lo(r.ebx || 0, k);
      if (boss !== 0) {
        const x = c.A(0x00722010, vb(m, boss));
        if (x !== 0) { k = i8(c.X(x, 0x24)); r.ebx = lo(r.ebx, k); }
      }
      save(R, u32(E - 0x10), 'esi');
      c.esp = u32(E - 0x14);
      let v = i32(i16(c.A(REP, club)) + k * 0x19);
      const nat = r.esi = m.u32(u32(club + 0x9c));
      m.w32(V, v);
      if (nat !== 0) {
        for (const [o, ra] of [[0xa6, 0x0077a3ca], [0xa7, 0x0077a3fe]]) {
          const x = m.i8(u32(nat + o));
          if (x !== 0) { m.w32(W, x); v = i32(c.ftol(ra, x * v * 0.05)); } else { h('a3bb:' + o.toString(16)); v = i32(c.ftol(ra, v * 0.45)); }
          m.w32(V, v);
        }
        const q = m.i8(u32(nat + 0xa4));
        if (q !== 1) v = i32(c.ftol(0x0077a431, v * (q === 2 ? 0.65 : q === 3 ? 0.25 : 0.75)));
      }
      const crowd = m.i32(u32(club + 0xa8));
      c.esp = u32(E - 0x10);
      r.esi = c.r0.esi;
      m.w32(V, crowd);
      const rep = i16(c.A(REP, club));
      m.w32(W, rep);
      r.ebp = c.r0.ebp;
      return u32(ftolTail(R, E, rep * crowd * (v > 0x157c ? 0.000575 : v > 0xfa0 ? 0.000375 : 0.000125)));
    });
  });

  // ---- a debt ---------------------------------------------------------------------------------

  // 005e3dc0 (thiscall on the finance manager; the club, how much, in how
  // many years or -1, of which kind or -1; ret 0x10): a loan: what is to be
  // paid back, by the month, until when
  def(0x005e3dc0, 4, 'u32', (R, t, club, amount, years, kind) => {
    const E = R.sp, done = seh(R, E, 0x00a629a8);
    try {
      return run(R, E - 0x34, (c, r, m) => {
        const F = frame(m, c.esp);
        t = u32(t); club = u32(club); amount = i32(amount); years = i32(years);
        save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
        F.w(0x1c, t); F.w(0x20, NODATE); F.s(0x26, 0x76c); F.s(0x24, 0);
        r.ebp = 0; r.ebx = club;
        F.w(0x30, 0);
        let rep = r.edi = c.A(REP, club);
        const p = r.esi = c.A(NEW, null, 0x18);
        if (p === 0) no(0x005e3e6e);
        m.w32(u32(p + 0xc), NODATE); m.w16(u32(p + 0x12), 0x76c); m.w16(u32(p + 0x10), 0);
        for (const o of [0, 4, 8]) m.w32(u32(p + o), 0);
        m.w8(u32(p + 0x14), 2);
        const fin = r.ebx = m.u32(u32(club + 0xd0));
        if (fin !== 0 && c.x(fin, 0x14) === 1) {
          const k = i8(c.X(fin, 0x18)), x = i16(rep);
          // the greater (the smaller) of two: a part of it, or so much more (less)
          const one = (mul, add, top, ra) => {
            F.w(0x10, x);
            const a = x * mul, b = x + add;
            F.w(0x10, b); F.q(0x10, b);
            rep = c.ftol(ra, (top ? a > b : a < b) ? a : b);
          };
          if (k === 2) { h('3e85'); one(1.5, 0x7d0, true, 0x005e3ebd); }
          else if (k === 1) { h('3ec2'); one(1.25, 0x3e8, true, 0x005e3efa); }
          else if (k === -1) { h('3efc'); one(0.6666666666666666, -0x5dc, false, 0x005e3f34); }
          else if (k === -2) { h('3f36'); rep = Math.min(div(x, 2), x - 0xbb8); }
          r.edi = u32(rep);
        }
        const x = i16(rep);
        let v;
        if (x > 0x1a5e) { h('3f54'); v = i32(Math.imul(x, 0xdac) - 0xa21fe8); }
        else if (x > 0x128e) { h('3f6b'); v = Math.imul(x - 0x60e, 0x9c4); }
        else if (x > 0x5dc) { h('3f80'); v = Math.imul(x - 0x2ee, 0x7d0); }
        else { h('3f8e'); v = Math.imul(x, 0x3e8); }
        F.w(0x10, v);
        const step = Math.imul(Math.max(1, div(x, 2) + 0x9c4), 0xc8);
        const n = Math.max(3, Math.min(div(amount, step), div(x, 0xfa) + 5));
        const y = Math.max(3, Math.min(0x14, div(n, 5) * 5));
        // the factor of the interest, and the years when they are not given
        let f;
        if (amount < 0.5 * v || years === 1) { f = 2.75; if (years === -1) { h('40bb'); years = Math.max(1, y - 0xf); F.w(0x40, years); } }
        else if (amount < v || years < 4) { f = 3; if (years === -1) { h('409f'); years = Math.max(3, y - 0xa); F.w(0x40, years); } }
        else if (amount < 1.25 * v || years < 6) { h('4078'); f = 3.5; }
        else { h('405f'); f = 3.75; }
        F.q(0x10, years);
        const days = r.edi = u32(Math.imul(years, 0x16d));
        const all = i32(c.ftol(0x005e40ed, years * amount * f * 0.01 + amount));
        F.w(0x40, all);
        const month = r.ebx = u32(c.ftol(0x005e4108, all * 0.08333 / years));
        const e = c.A(0x00995c20, TODAY, F.at(0x10), days);
        const year = m.u16(u32(e + 6)), day = m.u16(u32(e + 4));
        r.ebp = year;
        F.s(0x26, year); F.s(0x24, day);
        kind = kind & 0xff;
        if (kind === 0xff) {
          kind = 1;
          const boss = r.edi = m.u32(u32(club + 0xb4));
          if (boss !== 0 && c.rnd(RNG, u32(i8(c.X(boss, 0x4c)))) !== 0) {
            const a = c.rnd(RNG, u32(i8(c.X(vb(m, boss), 0x16c))));
            F.w(0x44, a);
            const b = c.rnd(RNG, u32(i8(c.X(boss, 0x24))));
            if (i32(a) < i32(b)) { h('419e'); kind = 2; }
          }
        }
        m.w32(p, club); m.w32(u32(p + 4), amount); m.w32(u32(p + 8), month);
        m.w16(u32(p + 0x12), year); m.w16(u32(p + 0x10), day); m.w8(u32(p + 0x14), kind);
        c.X(m.u32(u32(t + 0x1c)), 4, p);
        return p;
      });
    } finally { done(); }
  });

  // ---- the owner's wealth ----------------------------------------------------------------------

  // the nations where a great wealth is worth a tenth beyond 12,500
  const POOR = new Set([0x321, 0x59b, 0x6e, 0x300, 0x70, 0x317, 0x86, 0x87, 0x31e, 0x31f, 0x315, 0x311, 0x312, 0x2fc, 0x31d, 0x2f5, 0x313, 0x2f9, 0x307]);
  // 007a55c0 (thiscall on the wealth; the club, a date; ret 8): the money
  // (+4), how many years it lasts (+0x10) and until when (+0xc)
  def(0x007a55c0, 2, 'u32', (R, t, club, date) => {
    const E = R.sp;
    return run(R, E - 0xc, (c, r, m) => {
      t = u32(t); club = u32(club); date = u32(date);
      const F = frame(m, u32(E - 0x14));
      m.w32(u32(E - 4), t);
      save(R, u32(E - 4), 'ebx', 'edi');
      r.edi = club; r.ebx = t;
      if (club === 0) { h('59ef'); return r.eax; }                             // untested
      save(R, u32(E - 0xc), 'ebp');
      c.esp = u32(E - 0x10);
      const rep = i16(c.A(REP, club));
      r.ebp = u32(rep);
      const nat = m.u32(u32(club + 0x9c));
      if (nat === 0) { h('59ee'); return 0; }                                  // untested
      save(R, u32(E - 0x10), 'esi');
      c.esp = u32(E - 0x14);
      let x = m.i8(u32(nat + 0xa7));
      const q = m.i8(u32(nat + 0xa4));
      F.w(0x18, x);
      if (q !== 1) { x = i32(c.ftol(0x007a561a, x * (q === 2 ? 0.75 : 0.5))); F.w(0x18, x); }
      if (x < 1) { h('5625'); x = 1; F.w(0x18, x); }
      r.esi = u32(x);
      let div_ = 5;
      if (c.X(club, 0x34) !== 0) div_ = Math.max(1, m.i16(u32(c.X(club, 0x34) + 0x60)));
      if (rep > x) {
        const v = Math.imul(div(rep, x), div_);
        F.w(0x18, v > 0x14 ? 0x14 : v);
      }
      F.w(0x10, Math.imul(div_, rep));
      x = i32(c.ftol(0x007a5690, F.i(0x10) * F.i(0x18) * 0.0025000000000000005));
      r.esi = u32(x);
      const z = c.rnd(RNG, 4);
      x = i32(x + (z === 0 ? 0x3e8 : z === 1 ? 0x1f4 : -0x1f4));
      if (x > 0x30d4) { h('56c4'); x = 0x30d4; }
      if (x > 0x1c52) x = i32(Math.imul(x, 0x7d0) - 0xb00c5c);
      else if (x > 0x1676) x = i32(Math.imul(x, 0x3e8) - 0x416c0c);
      else if (x > 0x109a) x = Math.imul(x - 0xa0f, 0x1f4);
      else if (x > 0xbb8) x = Math.imul(x - 0x866, 0xfa);
      else if (x > 0x5dc) x = Math.imul(x - 0x36b, 0x64);
      else if (x > 0x1f4) x = Math.imul(x - 0x1c2, 0x32);
      else x = 0x1f4 * 0x19;
      r.esi = u32(x);
      m.w32(u32(t + 4), x);
      const id = c.X(nat, 8);
      let to = null;
      if (id === 0x74) { h('56fe'); to = x * 1.5; }
      else if (id === 0x322) {
        if (x > 0x186a) { h('57b4'); F.w(0x18, x - 0x30d4); to = (x - 0x30d4) * 0.2 + 12500; } else { h('57cc'); F.w(0x18, x); to = x + x; }
      } else if (POOR.has(id) && x > 0x30d4) { h('5965'); F.w(0x18, x - 0x30d4); to = (x - 0x30d4) * 0.1 + 12500; }
      if (to !== null) m.w32(u32(t + 4), c.ftol(0x007a5983, to));
      const Y = u32(t + 0x10);
      r.eax = m.u32(u32(t + 4));
      if (r.eax !== 0) {
        const a = i8(c.rnd(RNG, 4) + 2), v = m.i32(u32(t + 4));
        m.w8(Y, a);
        if (v > 0xe4e1c0 && a < 3) { h('59ad'); m.w8(Y, 3); }
        if (v > 0x4c4b40) { h('59b9'); m.w8(Y, m.u8(Y) + 1); }
      }
      r.eax = date;
      if (date !== 0) {
        const si = lo16(r.esi, m.u16(u32(date + 6))), day = m.u16(u32(date + 4));
        r.esi = si; r.edi = lo16(r.edi, day);
        r.eax = u32(c.rnd(RNG, u32(m.i8(Y))) + si + 1);
        m.w16(u32(t + 0xe), r.eax); m.w16(u32(t + 0xc), day);
      }
      m.w32(t, 0);
      return r.eax;
    });
  });

  // ---- the full finance object ------------------------------------------------------------------

  // 00776830 (thiscall on the full object; its money; ret 4): what a club
  // starts with: by its reputation, its nation's economy and its standing,
  // a little up or down
  def(0x00776830, 1, 'u32', (R, t, money) => {
    const E = R.sp;
    return run(R, E - 0xc, (c, r, m) => {
      t = u32(t);
      m.w32(u32(E - 4), t);
      save(R, u32(E - 4), 'esi', 'edi');
      r.edi = t;
      const F = frame(m, u32(E - 0x10)), club = m.u32(u32(t + 8));
      const rep = () => i16(c.A(REP, club));
      let v;
      if (m.u8(u32(t + 0x1e4)) !== 0) { h('683f'); v = i32(money); m.w8(u32(t + 0x1e4), 0); }
      else {
        v = m.i32(u32(t + 4));
        save(R, u32(E - 0xc), 'ebx');
        c.esp = u32(E - 0x10);
        let near = false;
        if (v !== 0) {
          r.esi = u32(v);
          const a = rep();
          r.ebx = u32(a);
          near = v < Math.imul(Math.imul(a, rep()), 3);
        }
        if (near) {
          const a = c.rnd(RNG, u32(div(v, 0xa)));
          r.ebx = a;
          v = i32(v + c.rnd(RNG, u32(div(m.i32(u32(t + 4)), 0xa))) - a);
        } else {
          let k = i8(div(rep(), 0x1f4) - 1);
          if (k < 0) { h('68df'); k = 0; }
          v = i32(c.ftol(0x007768f0, f64(m, 0x00d22ba8 + 8 * k)));
          r.ebx = club;
          const nat = m.u32(u32(club + 0x9c));
          F.w(0x14, v);
          if (nat === 0) { h('6a8c'); v = 0; }                                 // untested
          else {
            if (v > 0) {
              const x = m.i8(u32(nat + 0xa4));
              F.w(0xc, x);
              const d = Math.max(1, Math.min(3, x)), y = m.i8(u32(nat + 0xa7));
              F.w(0xc, y * y);
              v = i32(c.ftol(0x0077697d, (y * y * 0.05263157894736842) * (v * 0.05 / d)));
              r.esi = u32(v);
              F.w(0x14, v);
              const a = rep();
              r.ebx = u32(a);
              const b = Math.imul(a, rep());
              r.ebx = u32(b);
              F.w(0xc, b);
              const half = i32(c.ftol(0x007769b0, b * 0.5));
              if (v > half) { h('69b4'); v = half; F.w(0x14, v); }
              const s = m.i8(u32(club + 0xa3));
              if (s === 2) v = i32(c.ftol(0x007769df, v * 0.3333333333333333));
              else if (s === 3) v = i32(c.ftol(0x007769df, v * 0.2));
              r.esi = u32(v);
            } else h('69e3');
            if (v < 0 && c.rnd(RNG, 2) !== 0) { h('69f5'); v = 0xc350; }
          }
          r.esi = u32(v);
          const n = r.ebx = u32(div(v, 5));
          save(R, c.esp, 'ebp');
          c.esp = u32(E - 0x14);
          const a = r.ebp = c.rnd(RNG, n);
          v = i32(v + a - c.rnd(RNG, n));
          r.ebp = c.r0.ebp;
        }
        r.ebx = c.r0.ebx;
        c.esp = u32(E - 0xc);
      }
      r.esi = u32(v);
      if (club === 0 || rep() <= 0x186a || m.i32(u32(club + 0xa8)) <= 0x7530) return u32(v);
      const nat = m.u32(u32(club + 0x9c));
      if (nat !== 0 && c.X(nat, 8) === 0x319 && v < rep() * -0xfa) { h('6a75'); return 0; }
      return u32(v);
    });
  });

  // 0077d610 (thiscall on the full object; its club; ret 4): the club's
  // finances made: money, wages, sponsors, the owner's wealth
  def(0x0077d610, 1, 'u32', (R, t, club) => {
    const E = R.sp;
    return run(R, E - 0x10, (c, r, m) => {
      t = u32(t); club = u32(club);
      const at0 = o => u32(t + o), n32 = (o, v) => m.w32(u32(t + o), v);
      save(R, u32(E - 8), 'ebx', 'esi');
      r.esi = t;
      n32(8, club);
      save(R, u32(E - 0x10), 'edi');
      c.esp = u32(E - 0x14);
      if (c.X(club, 0x34) !== 0 && c.x(c.X(club, 0x34), 0x1c, 1) !== 0 && m.u8(u32(club + 0xa3)) === 3) { h('d649'); m.w8(u32(club + 0xa3), 2); }
      const start = c.X(t, 0xc0, m.u32(at0(4)));
      r.edi = 0;
      n32(4, start); m.w8(at0(0x69), 0); n32(0x74, 0); n32(0x78, 0);
      const n = r.ebx = c.A(0x00752b60, club, 1);
      if ((n & 0xffff) === 0) { h('d67e'); return n; }
      save(R, u32(E - 0x14), 'ebp');
      c.esp = u32(E - 0x18);
      const N = i16(n);
      m.w32(u32(E + 4), N);
      r.ebp = u32(4 * N);
      m.w32(u32(c.esp - 4), r.ebp);
      const list = r.edi = r.eax = R.malloc(r.ebp);
      if (list === 0 && r.ebp !== 0) no(0x0077d6b4);
      c.A(0x00752bd0, club, n, list);
      r.ebx = u32(N);
      for (let i = r.ebp = 0; i < N; r.ebp = ++i) {
        const p = m.u32(u32(list + 4 * i));
        if (p === 0) continue;
        const q = c.A(0x00722050, vb(m, p));
        if (q === 0) continue;
        const deal = c.X(vb(m, q), 0xdc);
        if (deal === 0) continue;
        const wage = m.i32(u32(deal + 0x10));
        n32(0x74, m.u32(at0(0x74)) + wage);
        if (m.i32(at0(0x78)) < wage) n32(0x78, wage);
      }
      m.w32(u32(c.esp - 4), list);
      R.free(list);
      n32(0x6c, c.X(t, 0xb0));
      n32(0x80, c.A(0x0077a330, t));
      const rep = () => i16(c.A(REP, club));
      const a = rep();
      r.ebp = c.r0.ebp;
      c.esp = u32(E - 0x14);
      w64(m, t + 0x88, a > 0x1c52 ? 0.25 : rep() > 0x1482 ? 0.2 : rep() > 0xcb2 ? 0.15 : 0.1);
      r.eax = m.u32(at0(0xc));
      if (r.eax === 0) n32(0xc, c.X(t, 0xb8, u32(E - 4), u32(E - 8)));
      n32(0x10, r.eax);
      const money = m.i32(at0(4));
      if (c.A(0x00755a80, club) !== 0) m.w8(u32(c.A(0x00755a80, club) + 0x40), money > 0x2625a0 ? 0 : money > 0 ? 5 : 0xa);
      if (m.u32(u32(club + 0xd4)) === 0) c.A(0x00755c90, club);
      n32(4, c.X(t, 0xc4, m.u32(at0(4))));
      return c.A(0x0077c0c0, t);
    });
  });

  // 0077ff70 (thiscall on the full object; its flags, its budget back;
  // ret 8): the new budget (+0xc), of the old one and what 005e83a0 gives
  def(0x0077ff70, 2, 'u32', (R, t, flags, out) => {
    const E = R.sp;
    return run(R, E - 0x14, (c, r, m) => {
      t = u32(t); flags = u32(flags);
      const club = m.u32(u32(t + 8)), G = o => m.i32(u32(t + o)), put = (o, v) => m.w32(u32(t + o), v);
      save(R, u32(E - 0x10), 'esi');
      r.esi = t;
      if (club === 0) { h('ff7d'); return 0; }                                 // untested
      save(R, u32(E - 0x14), 'edi');
      c.esp = u32(E - 0x18);
      r.edi = flags;
      const more = i32(G(0x1b4) - G(0x1dc));
      m.w8(u32(t + 0x1e4), 0);
      if (more > 0x4c4b40 && more > Math.imul(i16(c.A(REP, club)), 0xabe) && c.A(0x00753030, club) !== 0) {   // untested
        h('ffd1');
        if (i32(c.X(vb(m, c.A(0x00753030, club)), 0x1cc, 0)) > 0x16d) m.w32(flags, m.u32(flags) | 1);
      }
      const k = i8(c.X(t, 0x18));
      if (k >= -2 && k <= 2) m.w32(flags, m.u32(flags) | (k === -2 ? 0x20 : k === -1 ? 0x10 : k === 0 ? 8 : k === 1 ? 4 : 2));
      put(0x7c, m.u32(flags));
      const v = i32(c.X(t, 0xac));
      m.w32(u32(E + 4), v);
      r.edi = c.r0.edi;
      c.esp = u32(E - 0x14);
      const A = u32(E - 0x10), B = u32(E - 8);
      let a, b = 1;
      if (G(0xc) === 0) a = v > 0xbebc20 ? 0.75 : 0.95;
      else if (G(0xc) < i32(c.X(t, 0xa8))) { h('0088'); a = 1; }
      else { a = G(0xc) > i32(c.X(t, 0xb4)) ? 0.25 : 0.35; b = 0.85; }
      w64(m, A, a); w64(m, B, b);
      if (c.x(t, 0x1c) === 1) { h('00d0'); put(0x10, 0); }
      else if (c.x(t, 0x1c) === 2) { h('00e4'); put(0x10, c.X(t, 0xa8)); }
      else put(0x10, c.ftol(0x00780106, G(0xc) * b + v * a));
      const cash = G(4);
      m.w32(u32(E + 4), cash);
      if (cash > 0xc350) {
        const x = i32(c.ftol(0x00780126, cash * 0.1));
        if (G(0x10) < x) { h('012b'); put(0x10, x); }
      }
      put(0xc, G(0x10));
      m.w32(u32(out), c.A(0x0077c0c0, t));
      return m.u32(u32(t + 0xc));
    });
  });

  // 0077c3b0 (thiscall on the full object): the wages the club can pay
  def(0x0077c3b0, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 0x10, (c, r, m) => {
      t = u32(t);
      save(R, u32(E - 0xc), 'esi');
      r.esi = t;
      const club = m.u32(u32(t + 8)), X = u32(E - 4), D = u32(E - 0xc);
      if (club === 0) { h('c3bd'); return 0; }                                 // untested
      save(R, u32(E - 0x10), 'ebx', 'edi');
      c.esp = u32(E - 0x18);
      const rep = () => i16(c.A(REP, club)), ftolOf = (ra, x) => i32(c.ftol(ra, x));
      const boss = m.u32(u32(club + 0xb4));
      let k = 0x12;
      if (boss !== 0) {
        k = i8(c.X(boss, 0x24) + 8);
        r.ebx = lo(r.ebx || 0, k);
        if (i8(c.X(vb(m, boss), 0x164)) > 0xf) k = i8(k + 0xf - c.X(vb(m, boss), 0x164));
      }
      const from = id => c.a(0x00754f50, club, id) !== 0;
      if (from(0x303) || from(0x301)) { h('c440'); k = i8(k + 8); }
      let v = i32(-Math.imul(m.i32(u32(t + 0x74)), k));
      r.ebx = u32(k); r.edi = u32(v);
      m.w32(D, k);
      const add = x => { v = i32(v + x); r.edi = u32(v); };
      if (c.A(0x00755a80, club) === 0) { h('c535'); add(Math.imul(k, -0x9c4)); }
      else {
        const his = () => Math.imul(m.i32(u32(c.A(0x00755a80, club) + 0x28)), k);
        if (c.a(0x00757250, club) !== 0) {
          let y = 0, ra = 0;
          if (rep() > 0x1676) { h('c483'); y = -1.25; ra = 0x0077c4a1; }
          else if (rep() > 0x109a) { h('c4b6'); y = -1.15; ra = 0x0077c4d4; }
          else if (rep() > 0x4e2 && m.u8(u32(club + 0xa3)) === 1) { h('c4ef'); y = -1.05; ra = 0x0077c50d; }
          if (y !== 0) { const x = his(); m.w32(X, x); add(ftolOf(ra, x * y)); } else { h('c511'); add(-his()); }
        } else add(Math.imul(-his(), 2));
      }
      save(R, u32(E - 0x18), 'ebp');
      c.esp = u32(E - 0x1c);
      r.ebp = club;
      const s = m.i8(u32(club + 0xa4));
      const g = s < 6 ? Math.imul(Math.imul(s, k), 0xc8) : s < 0x10 ? Math.imul(s * 0x2ee - 0xabe, k) : Math.imul(Math.imul(s - 0xc, k), 0x7d0);
      m.w32(X, g);
      add(ftolOf(0x0077c5a4, g * -0.25));
      add(Math.imul(Math.imul(rep(), k), -5));
      const crowd = m.i32(u32(club + 0xa8));
      {
        const small = rep() < 0xfa0;
        w64(m, D, k);
        r.ebx = u32(crowd);
        const x = Math.imul(rep(), crowd);
        m.w32(X, x);
        add(ftolOf(0x0077c618, x * k * (small ? 0.0005 : 0.001)));
      }
      if (c.X(club, 0x34) !== 0) {
        const mul = from(0x2fd) || from(0x308) || from(0x31c) ? 0x32 : from(0x303) || from(0x301) ? 0x19 : 0xa;
        let x = 1;
        for (let i = 0; i < 4; i++) {
          const y = m.i16(u32(c.X(club, 0x34) + 0x60));
          if (i === 0) r.ebx = lo16(r.ebx, y); else if (i === 1) r.ebp = lo16(r.ebp, y); else if (i === 2) m.w16(X, y);
          x = Math.imul(x, y);
        }
        add(Math.imul(x, mul));
      }
      const kind = c.x(t, 0x18);
      r.ebp = c.r0.ebp;
      c.esp = u32(E - 0x18);
      if (kind === 0xfe && v >= 0xf4240) { h('c7a2'); v = 0xf4240; }
      if (kind === 0xff && v >= 0x7a120) { h('c793'); v = 0x7a120; }
      r.edi = u32(v);
      const own = c.a(0x00757250, club) !== 0;
      const a = rep();
      r.ebx = u32(a);
      const x = Math.imul(a, rep());
      m.w32(X, x);
      return u32(v + ftolOf(own ? 0x0077c7e3 : 0x0077c81b, x * k * (own ? 0.001 : 0.0005)));
    });
  });

  // 005e83a0 (thiscall on a finance object): the money the club may spend on
  // players
  def(0x005e83a0, 0, 'u32', (R, t) => {
    const E = R.sp, A = u32((E - 4) & ~7);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, u32(A), 0x00a62b80);
    try {
      return run(R, A - 0xa0, (c, r, m) => {
        const S = c.esp, F = frame(m, S);
        t = u32(t);
        const club = m.u32(u32(t + 8));
        r.ebp = u32(E - 4);
        F.q(0x68, 1); F.q(0x48, 1); F.q(0x58, 1);
        save(R, u32(A - 0x90), 'ebx', 'ebp', 'esi', 'edi');
        r.esi = t;
        const Q = (o, x) => { F.q(o, x); return x; };
        const rep = () => i16(c.A(REP, club));
        const moves = r.ebx = c.A(PART, null, m.u8(0x00d0d312));
        r.ebp = 0; r.edi = 0x00af2b94;
        F.w(0x74, 0x00af2b94); F.w(0x78, 0); F.s(0x7c, 0);
        F.w(0x9c, 0);
        const debts = c.A(PART, null, m.u8(0x00d0d313));
        F.w(0x3c, debts); F.w(0x1c, m.u32(u32(t + 4))); F.w(0x14, 0x68);
        F.w(0x84, 0); F.w(0x88, 0); F.w(0x80, 0x00bec2b0); F.w(0x8c, 0);
        F.b(0x9c, 1);
        if (club === 0) no(0x005e8465);
        const nat = m.u32(u32(club + 0x9c));
        F.w(0x28, nat);
        if (nat === 0) no(0x005e848e);
        // the club's first squad
        const squad = () => (m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
        let div_ = 0;
        if (squad() !== 0) { const x = squad(); div_ = m.u32(u32(x + 0x34)) || m.u32(u32(x + 0x30)); }
        F.w(0x30, div_);
        F.w(0x18, c.X(t, 0x2c));
        if (moves !== 0) {
          c.A(0x006c3370, moves, squad(), F.at(0x74));
          F.w(0x20, 0);
          if (F.sw(0x7c) > 0) {
            let v = F.i(0x18);
            r.ebx = u32(v);
            for (let i = 0; i16(i) < F.sw(0x7c); F.w(0x20, ++i)) {
              const e = r.edi = c.X(F.at(0x74), 0x24, i);
              if (c.x(e, 0x2c) !== 1 && c.x(e, 0x2c) !== 2) { h('85f2:k'); continue; }
              if (m.u8(u32(e + 0x24)) !== 0x13) { h('85f2:t'); continue; }
              const to = r.ebp = m.u32(u32(e + 8));
              if (to === squad()) { h('85b0'); v = i32(v - i32(c.X(e, 0x1c, 1))); }
              else {
                const own = r.ebp = squad();
                if (c.A(0x00719ff0, e) === own) { h('85e5'); v = i32(v + i32(c.X(e, 0x18, 0))); }
              }
              r.ebx = u32(v); r.ebp = 0;
            }
            F.w(0x18, v);
          }
        }
        // the nation's economy against the club
        const eco = m.i8(u32(nat + 0xa7));
        r.edi = u32(eco * eco); r.ebx = u32(eco);
        F.w(0x20, eco * eco);
        let e40 = Q(0x40, eco * eco * 0.0025), low = true;
        if (rep() > eco * 0x1f4) {
          const x = rep();
          F.w(0x20, x); F.w(0x20, eco * 0x1f4);
          e40 = Q(0x40, x / (eco * 0x1f4) * e40);
          if (e40 > 0.9) { h('86b2'); e40 = Q(0x40, 0.9); low = false; }
        }
        if (low && e40 < 0.1) { h('86f1'); e40 = Q(0x40, 0.1); }
        else if (c.a(0x00779210, t) !== 0 && e40 > 0.75) { h('86d8'); e40 = Q(0x40, 0.75); }
        else if (e40 > 1) { h('870a'); e40 = Q(0x40, 1); }
        let boss = m.u32(u32(club + 0xb4)), e68 = 1;
        if (boss !== 0 && c.x(vb(m, boss), 0x164) !== 0) {
          const x = i8(c.X(vb(m, boss), 0x164));
          F.w(0x20, x);
          e68 = Q(0x68, x * 0.025 + 0.75);
        }
        // and its other mark
        const fan = m.i8(u32(nat + 0xa6));
        r.edi = nat; r.ebx = lo(r.ebx, fan);
        F.w(0x28, div(fan, 0x14));
        let e20 = Q(0x20, div(fan, 0x14) + 0.25);
        low = true;
        if (rep() > fan * 0x1f4) {
          const x = rep();
          F.w(0x28, x); F.w(0x28, fan);
          e20 = Q(0x20, x / (fan * 500) * e20);
          if (e20 > 1) { h('87f8'); e20 = Q(0x20, 1); low = false; }
        }
        if (low && e20 < 0.2) { h('8837'); e20 = Q(0x20, 0.2); }               // untested
        else if (c.a(0x00779210, t) !== 0 && e20 > 0.75) { h('881e'); e20 = Q(0x20, 0.75); }
        else if (e20 > 1.2) { h('8850'); e20 = Q(0x20, 1.2); }                 // untested
        r.ebx = div_;
        let e50;
        if (div_ !== 0) {
          const y = m.i16(u32(div_ + 0x60));
          r.edi = lo16(r.edi, y);
          F.w(0x30, 1); F.w(0x30, y * y);
          e50 = Q(0x50, y * y * 0.0025);
          if (rep() > y * 0x1f4) {
            const x = rep();
            F.w(0x30, x); F.w(0x30, y);
            e50 = Q(0x50, x / (y * 500) * e50);
          }
          if (e50 < 0.25) { h('8901'); e50 = Q(0x50, 0.25); } else if (e50 > 1) { h('891a'); e50 = Q(0x50, 1); }
        } else { h('8922'); e50 = Q(0x50, 0.7); }
        const k = i8(c.X(t, 0x18));
        let e58 = 1;
        if (k === 2) { h('8945'); F.w(0x14, 0x34); e58 = Q(0x58, 1.5); }
        else if (k === 1) { h('8955'); F.w(0x14, 0x4e); e58 = Q(0x58, 1.1); }
        else if (k === -1) { h('8965'); F.w(0x14, 0x9c); e58 = Q(0x58, 0.5); }
        else if (k === -2) { h('8975'); F.w(0x14, 0xd0); e58 = Q(0x58, 0.1); }
        const id = c.X(nat, 8);
        let e28;
        if (id === 0x2fd) e28 = rep() > 0x1c52 ? 1 : 0.9;
        else if (id === 0x301) e28 = 0.5;
        else if (id === 0x303) e28 = 0.7;
        else if (id === 0x308) e28 = rep() > 0x1e46 ? 1.1 : 0.9;
        else if (id === 0x319) e28 = rep() > 0x1c52 ? 0.75 : 0.6;
        else if (id === 0x31c) e28 = rep() > 0x1e46 ? 1.2 : 1;
        else { const x = m.i16(u32(nat + 0xbc)); e28 = x > 0x186a ? 0.7 : x < 0x109a ? 0.5 : 0.6; }
        F.q(0x28, e28);
        const crowd = i32(m.i32(u32(club + 0xa8)) - 0xc350);
        F.w(0x30, crowd);
        let e60 = Q(0x60, crowd * 2e-05 + 1);
        if (e60 < 0.1) { h('8a76'); e60 = Q(0x60, 0.1); } else if (e60 > 2) { h('8a8d'); e60 = Q(0x60, 2); }
        boss = m.u32(u32(club + 0xb4));
        let e48 = 1;
        if (boss !== 0) {
          const x = i8(c.X(boss, 0x4c));
          F.w(0x30, x);
          e48 = Q(0x48, x * 0.0625);
          const y = rep();
          F.w(0x30, y);
          if (y * 0.0001 > e48) { h('8ae3'); const z = rep(); F.w(0x30, z); e48 = Q(0x48, z * 0.0001); }
          else if (e48 > 1.4) { h('8b0f'); e48 = Q(0x48, 1.4); }               // untested
          else if (e48 < 0.25) { h('8b28'); e48 = Q(0x48, 0.25); }
        }
        const a4 = m.i8(u32(nat + 0xa4));
        const e30 = Q(0x30, a4 === 1 ? 1 : a4 === 2 ? 0.5 : a4 === 3 ? 0.25 : 0.75);
        if (debts !== 0) {
          c.A(0x005e4200, debts, club, F.at(0x80));
          r.ebx = 0;
          for (let i = 0; i < F.i(0x88); r.ebx = ++i) {
            h('8ba0');
            const e = r.edi = c.X(F.at(0x80), 0x24, i);
            const n = Math.min(0x18, div(c.A(0x00975ee0, u32(e + 0xc), TODAY), 0x1e));
            const all = m.i32(u32(e + 4));
            r.ebp = u32(all);
            F.w(0x1c, F.i(0x1c) - Math.min(div(all, 2), i32(Math.imul(m.i32(u32(e + 8)), n) + div(all, 3))));
          }
          if (c.x(t, 0x14) === 1) {
            const wages = m.i32(u32(t + 0x74)), can = m.i32(u32(t + 0x6c));
            if (wages > can) { h('8c3e'); F.w(0x1c, F.i(0x1c) - Math.imul(i32(wages - can), F.i(0x14))); }
          }
        }
        const x = rep();
        F.w(0x3c, x);
        const p = x * e30 * e58 * e48 * e60 * e28 * e50 * e20 * e68 * e40;
        const cost = c.ftol(0x005e8c8f, p * p * -0.125);
        let v = i32(div(F.i(0x1c), 2) - i32(cost));
        if (v < 0) v = 0;
        F.w(0x14, v);
        const ground = c.A(0x00755b40, club);
        if (ground !== 0 && m.i16(u32(ground + 0x60)) > 0xa) {
          const g = m.i16(u32(ground + 0x60));
          F.w(0x3c, g);
          e68 = Q(0x68, g * 0.25);
          let q;
          if (m.u32(u32(club + 0x9c)) !== 0) { const y = Math.imul(rep(), 0x3c); F.w(0x3c, y); q = y * e68; } else { h('8d06'); q = e68 * 10000; }   // untested
          let n = i32(c.ftol(0x005e8d15, q));
          r.edi = u32(n);
          F.w(0x1c, n);
          if (c.A(0x00755b40, club) !== 0 && m.u8(u32(club + 0xa3)) === 1) {
            const from = id_ => c.a(0x00754f50, club, id_) !== 0;
            const any = (...l) => l.some(from);
            if (!any(0x2fd, 0x303, 0x308, 0x301, 0x319, 0x31c)) {
              const y = any(0x310, 0x31d, 0x2f5, 0x314, 0x31f) ? 0.65 : any(0x2fc, 0x312) ? 0.35 : 0.1;
              h('8e4f:' + y);
              n = i32(c.ftol(0x005e8e54, n * y));
              r.edi = u32(n);
            }
            F.w(0x14, F.i(0x14) + n);
          }
        }
        // a manager who came less than a year ago
        let w = F.i(0x18);
        const his = c.A(0x00753030, club);
        const man = his === 0 ? 0 : c.A(0x00722010, vb(m, his));
        if (his !== 0) r.edi = man;
        if (man !== 0) {
          const a = r.ebp = c.X(man, 0xc), b = c.A(REP, club);
          r.ebx = b;
          if (i32(c.X(vb(m, man), 0x1cc, 1)) < 0x16d && i16(b) > 0x8ca) {
            F.w(0x3c, i16(a)); F.w(0x3c, i16(b) + 0x4e2);
            let q = i16(a) / (i16(b) + 0x4e2);
            if (q < 0.25) { h('8ee9'); q = 0.25; }
            if (q < 1) {
              h('8f00');
              F.w(0x14, c.ftol(0x005e8f0b, F.i(0x14) * q));
              if (w < 0) { h('8f1b'); w = i32(c.ftol(0x005e8f26, w / (q * q))); } else { h('8f2c'); w = i32(c.ftol(0x005e8f35, w * q * q)); }
            } else h('8f3b');
          }
        }
        r.edi = u32(w);
        const money = m.i32(u32(t + 4));
        r.ebx = u32(money);
        F.w(0x30, money);
        if (money > rep() * 0x1f4) {
          F.w(0x3c, -money);
          const y = i32(c.ftol(0x005e8f74, -money * 0.75));
          if (w < y) { h('8f78'); w = y; }
          r.edi = u32(w);
        }
        r.ebp = 0;
        F.w(0x14, F.i(0x14) + Math.min(w, 0));
        if (money > 0xf4240) {
          const y = i32(c.ftol(0x005e8fa7, money * 0.1));
          if (F.i(0x14) < y) { h('8fad'); F.w(0x14, y); }
        }
        const least = i32(c.X(t, 0xa8));
        r.edi = F.d(0x14);
        if (F.i(0x14) < least) { h('8fc5'); F.w(0x14, c.X(t, 0xa8)); }
        else if (F.i(0x14) > i32(c.X(t, 0xb4))) { h('8fdb'); F.w(0x14, c.X(t, 0xb4)); }
        // the two lists gone
        F.w(0x80, 0x00bec2b0);
        if (F.d(0x84) !== 0) { c.A(FREE, null, F.d(0x84)); F.w(0x84, 0); }
        F.w(0x88, 0); F.w(0x8c, 0); F.w(0x80, 0x00bec284); F.w(0x88, 0);
        F.w(0x74, 0x00af2b94);
        if (F.d(0x78) !== 0) c.A(FREE, null, F.d(0x78));
        return F.d(0x14);
      });
    } finally { done(); }
  });

  // ---- every club ---------------------------------------------------------------------------------

  // what a nation's clubs live on (+0x114; 2 where not listed) and the part
  // of the television money their first division gets (+0x118; the address of
  // the number)
  const LIVE = { 0x321: 3, 0x315: 3, 0x311: 3, 0x59b: 3, 0x301: 1, 0x2fd: 0, 0x31c: 0, 0x308: 0 };
  const PART_OF = {};
  for (const [a, ...ids] of [[0x00beea68, 0x2fd, 0x308, 0x31c, 0x74], [0x00adb5bc, 0x186], [0x00adb610, 0x303, 0x301, 0x319, 0x310],
    [0x00beea6c, 0x673, 0x671, 0x31d, 0x2f5, 0x314], [0x00beea70, 0x2fc, 0x312, 0x300]]) for (const i of ids) PART_OF[i] = a;

  // 005e5de0 (thiscall on the finance manager): the finances of every club
  // made, with the debts of the database, the nations' ways, and the first
  // budgets
  def(0x005e5de0, 0, 'u32', (R, t) => {
    const E = R.sp, done = seh(R, E, 0x00a62ab8);
    try {
      return run(R, E - 0x5c, (c, r, m) => {
        t = u32(t);
        const S1 = c.esp, MSG = u32(E - 0x44);
        save(R, u32(E - 0x54), 'ebp', 'edi');
        r.edi = t;
        m.w32(u32(S1 + 8), t);
        c.A(0x0074b770, MSG);
        r.ebp = 0;
        m.w32(MSG, 0x00bee20c); m.w32(u32(MSG + 4), 0x00bee1fc);
        for (const o of [0x20, 0x24, 0x28, 0x2c]) m.w32(u32(MSG + o), 0);
        m.w32(u32(MSG + 0x30), 0x64);
        m.w32(u32(E - 4), 0);
        const nations = m.u32(NATIONS), clubs = m.u32(CLUBS);
        m.w32(u32(t + 0xc), nations);
        if (nations === 0) no(0x005e5e43);
        m.w32(u32(t + 8), clubs);
        if (clubs === 0) no(0x005e5e72);
        for (const [a, o, at0] of [[0x00d0d309, 0x10, 0x005e5eaa], [0x00d0d314, 0x14, 0x005e5ed0]]) {
          const p = c.A(PART, null, m.u8(a));
          m.w32(u32(t + o), p);
          if (p === 0) no(at0);
        }
        save(R, S1, 'ebx', 'esi');
        const F = frame(m, u32(E - 0x64));
        const list = m.u32(0x00d54f50);
        F.w(0x14, list);
        c.esp = u32(E - 0x64);
        const rep = club => i16(c.A(REP, club));
        // the finances of a club of a league that is on, one of standing, or
        // (the smallest kind) one that still plays; false: none
        const make = club => {
          if (c.X(club, 0x34) !== 0 && c.x(c.X(club, 0x34), 0x1c, 1) !== 0 && m.u32(u32(club + 0x9c)) !== 0) c.A(0x00754dc0, club, 0);
          else if (rep(club) > 0x186a) c.A(0x00754dc0, club, 0);
          else if (c.x(club, 0x1c) !== 0) c.A(0x00754dc0, club, 1);
          else return false;
          return true;
        };
        // what the database has of a club's money
        for (let i = r.ebp = 0; i < m.i32(u32(m.u32(list) + 8)); r.ebp = ++i) {
          const e = r.edi = c.X(m.u32(list), 0x24, i);
          if (e === 0 || (m.u32(u32(e + 0x10)) === 0 && m.u32(u32(e + 0x18)) === 0)) { h('5fc5'); continue; }
          if (m.u32(u32(e + 0xc)) === 0) { h('5fc5:c'); continue; }
          const club = r.esi = c.A(0x0074d2e0, m.u32(u32(e + 0xc)));
          if (club === 0) { h('5fc5:n'); continue; }
          if (!make(club)) { h('5fc5:m'); continue; }
          const debt = r.ebx = m.u32(u32(e + 0x10));
          if (debt !== 0) c.A(0x005e3dc0, t, club, debt, u32(div(m.i16(u32(e + 0x14)) + 6, 0xc)), m.u8(u32(e + 0x16)));
          const plan = r.edi = m.u32(u32(e + 0x18));
          if (plan !== 0) { h('5fbc'); m.w32(u32(m.u32(u32(club + 0xd0)) + 0xc), plan); }
        }
        r.edi = t;
        c.A(0x0072eb20, 0x00d54ec8);
        // the nations
        const nn = m.i32(u32(m.u32(nations) + 8));
        r.ebp = u32(nn);
        for (let i = r.ebx = 0; i < nn; r.ebx = ++i) {
          const nat = r.esi = c.X(m.u32(nations), 0x24, i);
          const id = c.X(nat, 8);
          if (m.u8(u32(nat + 0x114)) === 0xff) m.w8(u32(nat + 0x114), id in LIVE ? LIVE[id] : 2);
          const X = u32(nat + 0x118);
          if ((m.u32(X) & 0x7fffffff) === 0) m.w32(X, m.u32(m.u8(u32(nat + 0xa4)) === 1 ? PART_OF[id] || 0x00beea74 : 0x00adb658));
        }
        // the clubs
        const n = m.i32(u32(m.u32(clubs) + 8));
        F.w(0x1c, n); F.w(0x14, 0);
        r.eax = u32(n);
        for (let i = r.ebp = 0; i < n; r.eax = F.d(0x1c), r.ebp = ++i, F.w(0x14, i)) {
          r.edi = t;
          const club = r.esi = i < m.i32(u32(m.u32(clubs) + 8)) ? c.X(m.u32(clubs), 0x24, i) : 0;
          if (club === 0) { h('6399'); continue; }                              // untested
          const has = m.u32(u32(club + 0xd0));
          if (has !== 0 && c.x(has, 0x14) !== 1) make(club);
          const fin = r.edi = m.u32(u32(club + 0xd0));
          if (fin === 0) continue;
          c.X(fin, 4, club);
          const money = i32(c.X(fin, 0x98));
          r.ebx = u32(money);
          if (rep(club) > 0x109a && money < rep(club) * -0x3e8) {
            h('63d8');
            F.w(0x18, -money);
            const loan = i32(c.ftol(0x005e63ef, -money * 0.85));
            r.ebp = u32(loan);
            c.X(fin, 0x9c, u32(money + loan));
            c.A(0x005e3dc0, t, club, loan, NONE, NONE);
            r.ebp = F.d(0x14);
          }
          c.A(0x005e4520, t, club, 0);
          const news = r.ebx = c.A(PART, null, m.u8(0x00d0d30e));
          if (news === 0) { h('64cd'); continue; }                              // untested
          m.w8(u32(club + 0x134), c.X(fin, 0x18));
          const boss = c.A(0x00755ab0, club);
          const man = boss === 0 ? 0 : vb(m, boss);
          c.push(man, 0);
          const b = c.X(fin, 0x108);
          c.push(b);
          const a = c.X(fin, 0x104);
          c.pop(3);
          c.A(0x0054b530, MSG, club, a, b, 0, man);
          c.A(0x0064fe90, news, MSG, club, 0);
        }
        return r.eax;
      });
    } finally { done(); }
  });

  // ---- training: small ones ------------------------------------------------------------------------

  // 004384c0, 0050b1f0 (thiscall on a list; which; ret 4): where it is
  for (const [a, out] of [[0x004384c0, 0x004384d6], [0x0050b1f0, 0x0050b206]]) {
    def(a, 1, 'u32', (R, t, i) => {
      const m = R.m;
      if (i32(i) < 0 || i32(i) >= m.i32(u32(t + 8))) no(out);
      return u32(m.u32(u32(t + 4)) + 4 * i);
    });
  }
  // 009776b0 (thiscall on a text; ret 4)
  def(0x009776b0, 1, 'u32', (R, t, k) => run(R, R.sp - 4, (c, r) => {
    save(R, R.sp, 'esi');
    r.esi = u32(t);
    c.A(0x0097c730, t, k);
    return u32(t);
  }));
  // 0097a810 (thiscall on a text; another; ret 4): the two are not the same
  def(0x0097a810, 1, 'u8', (R, t, o) => {
    const m = R.m, of = x => m.u32(u32(m.u32(u32(x + 4)) + 8));
    m.w32(u32(R.sp - 4), of(o)); m.w32(u32(R.sp - 8), of(t));               // (the two arguments of wcscoll)
    return CRT.wcscoll(m, of(t), of(o)) !== 0 ? 1 : 0;
  });
  // 0097bca0 (thiscall on a text): the blanks at its end taken away
  def(0x0097bca0, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    const node = m.u32(u32(t + 4));
    const n = c.A(0x00979c80, node, u32(m.u16(u32(node + 4)) - 1), 0x00c45ce0);
    const p = c.A(0x0097b030, m.u32(u32(t + 4)), u32(n + 1));
    m.w32(u32(t + 4), p);
    return p;
  }));
  // the comparison of two regimes for the qsort of 006bf370: 005125a0 (cdecl;
  // two places) asks the object at 00f8f55c, whose slot 0 (009f3560) goes on
  // to its slot 4 (0071c0f0): by their number (+8)
  def(0x005125a0, 2, 'u32', (R, _, a, b) => {
    const m = R.m, x = m.u32(0x00f8f55c), E = R.sp;
    return u32(at(R, u32(E - 0xc), m.u32(m.u32(x)), x, a, b));
  });
  def(0x009f3560, 2, 'u32', (R, t, a, b) => u32(at(R, R.sp, R.m.u32(u32(R.m.u32(u32(t)) + 4)), t, a, b)));
  def(0x0071c0f0, 2, 'u32', (R, t, a, b) => {
    const m = R.m, no_ = p => m.u32(u32(m.u32(u32(p)) + 8));
    return u32(no_(a) - no_(b));
  });
  // 0071c0d0 (thiscall on a key; a number; ret 4)
  def(0x0071c0d0, 1, 'u32', (R, t, n) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = t;
    m.w32(t, 0x00c0a630);
    c.A(0x0097ac30, u32(t + 4));
    m.w32(u32(t + 0x10), n);
    return t;
  }));
  // 006b6f40, 0071c740 (thiscall on a key; a text; ret 4): a copy of it in
  // the usual writing
  for (const [a, handler, vt] of [[0x006b6f40, 0x00a6c55b, 0x00bffb70], [0x0071c740, 0x00a72e6b, 0x00c0a630]]) {
    def(a, 1, 'u32', (R, t, text) => {
      const E = R.sp, done = seh(R, E, handler);
      try {
        return run(R, E - 0x18, (c, r, m) => {
          t = u32(t);
          const T = u32(t + 4);
          save(R, u32(E - 0x10), 'esi', 'edi');
          r.esi = t; r.edi = T;
          m.w32(u32(E - 0x10), t);
          m.w32(t, vt);
          c.A(0x0097ac30, T);
          m.w32(u32(E - 4), 0);
          c.A(0x0097ab00, T, text);
          c.A(0x0097bf70, T, NONE);
          return t;
        });
      } finally { done(); }
    });
  }
  // 00509110 (thiscall on a regime; where to; ret 4): its name
  def(0x00509110, 1, 'u32', (R, t, out) => {
    const E = R.sp, done = seh(R, E, 0x00a54ff9);
    try {
      return run(R, E - 0x20, (c, r, m) => {
        const F = frame(m, c.esp);
        out = u32(out);
        save(R, u32(E - 0x1c), 'esi');
        F.w(4, 0);
        c.A(0x0097ac50, F.at(8), u32(t + 0xc));
        F.w(8, TEXT); F.w(0x1c, 1);
        const x = c.A(0x009776b0, F.at(8), 0);
        r.esi = out;
        c.A(0x0097ac50, out, x);
        m.w32(out, TEXT);
        F.w(4, 1); F.w(8, TEXT); F.w(0x1c, 2);
        c.A(0x009c58d0, F.at(8));
        F.b(0x1c, 0);
        c.A(0x0097acb0, F.at(8));
        return out;
      });
    } finally { done(); }
  });
  // 006b78c0 (thiscall on a key; a place; ret 4): the regime there has that
  // name (al)
  def(0x006b78c0, 1, 'u8', (R, t, p) => {
    const E = R.sp, done = seh(R, E, 0x00a6c5f8);
    try {
      return run(R, E - 0x28, (c, r, m) => {
        const F = frame(m, c.esp);
        save(R, u32(E - 0x24), 'esi');
        r.esi = u32(t);
        c.A(0x0097ac30, F.at(4));
        F.w(4, TEXT); F.w(0x24, 0);
        const x = c.A(0x0050b2e0, m.u32(u32(p)), F.at(0x10));
        F.b(0x24, 1);
        c.A(0x0097ab00, F.at(4), x);
        F.w(0x10, TEXT); F.b(0x24, 2);
        c.A(0x009c58d0, F.at(0x10));
        F.b(0x24, 0);
        c.A(0x0097acb0, F.at(0x10));
        c.A(0x0097bf70, F.at(4), NONE);
        const same = c.a(0x0097a7e0, u32(t + 4), F.at(4));
        F.w(0x24, NONE);
        r.esi = c.r0.esi;
        c.esp = u32(E - 0x24);
        c.A(0x00401290, F.at(4));
        return lo(r.eax, same !== 0 ? 1 : 0);
      });
    } finally { done(); }
  });
  // 0078c9a0 (cdecl: a number, a table of them ended by -1): the text of the
  // last one with that number
  def(0x0078c9a0, 2, 'u32', (R, _, k, table) => {
    const m = R.m, E = R.sp;
    table = u32(table);
    save(R, E, 'esi', 'edi');
    let x = 0;
    if (m.u8(table) === 0xff) return 0;
    save(R, u32(E - 8), 'ebx');
    for (let i = 0; ; i++) {
      const e = u32(table + 8 * i16(i));
      if (m.u8(e) === 0xff) return x;
      if (m.i8(e) === i16(k)) x = m.u32(u32(e + 4));
    }
  });
  // 0078ca50 (cdecl: where to, a number, from the second table): its text
  def(0x0078ca50, 3, 'u32', (R, _, out, k, other) => {
    const E = R.sp, done = seh(R, E, 0x00a77559);
    try {
      return run(R, E - 0x1c, (c, r, m) => {
        const F = frame(m, c.esp), T = F.at(4);
        out = u32(out);
        F.w(0, 0);
        c.A(0x0097ac30, T);
        F.w(4, TEXT);
        const two = (other & 0xff) !== 0;
        if (two) h('ca92');
        F.w(0x18, 1);
        c.push(0);
        const s = c.A(0x0078c9a0, null, two ? lo16(lo(r.eax, other), i8(k)) : lo16(u32(T), i8(k)), two ? 0x00c1b510 : 0x00c1b4b0);
        c.pop(1);
        c.A(0x00977690, T, s, 0);
        save(R, c.esp, 'esi');
        c.esp = u32(E - 0x20);
        r.esi = out;
        c.A(0x0097ac50, out, T);
        m.w32(out, TEXT);
        F.w(0, 1); F.w(4, TEXT); F.w(0x18, 2);
        c.A(0x009c58d0, T);
        F.b(0x18, 0);
        c.A(0x0097acb0, T);
        return out;
      });
    } finally { done(); }
  });

  // ---- a regime's file -------------------------------------------------------------------------------

  // 0071aac0, 0071cc50 (thiscall; a stream, a word, a text; ret 0xc): the
  // next line, when it begins with the word and an equals sign: the text
  // behind it (al)
  // 0071abb0, 0071cd40 (the same, where a number goes; ret 0xc)
  for (const [a, h1, b, h2] of [[0x0071aac0, 0x00a72bd0, 0x0071abb0, 0x00a72c30], [0x0071cc50, 0x00a72df0, 0x0071cd40, 0x00a72e30]]) {
    def(a, 3, 'u8', (R, t, stream, word, out) => {
      const E = R.sp, done = seh(R, E, h1);
      try {
        return run(R, E - 0x30, (c, r, m) => {
          const F = frame(m, c.esp), SIGN = F.at(0xc), HEAD = F.at(0x18);
          out = u32(out);
          save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
          r.esi = out; r.ebx = 1;
          c.A(0x009754e0, stream, out);
          c.A(0x0097bca0, out);
          c.A(0x0097cd70, SIGN, 0x00af1c3c);
          F.w(0x2c, 0);
          const i = r.edi = c.A(0x0097c380, out, SIGN, 0, 1);
          F.w(0x2c, NONE);
          c.A(0x0097acb0, SIGN);
          if (i32(i) <= 0) { h('ab31'); return lo(r.eax, 0); }                  // untested
          c.A(0x0097d810, out, HEAD, u32(i - 1));
          F.w(0x2c, 1);
          const ok = c.a(0x0097a810, HEAD, word) === 0;
          if (ok) m.w32(u32(out + 4), c.A(0x00481400, m.u32(u32(out + 4)), 0, i)); else { h('ab6d'); r.ebx = 0; }   // untested
          F.w(0x2c, NONE);
          c.A(0x0097acb0, HEAD);
          return lo(r.eax, ok ? 1 : 0);
        });
      } finally { done(); }
    });
    def(b, 3, 'u8', (R, t, stream, word, out) => {
      const E = R.sp, done = seh(R, E, h2);
      try {
        return run(R, E - 0x1c, (c, r, m) => {
          const F = frame(m, c.esp), T = F.at(4);
          save(R, u32(E - 0x18), 'esi');
          r.esi = u32(t);
          c.A(0x0097ac30, T);
          F.w(4, TEXT); F.w(0x18, 0);
          c.A(a, t, stream, word, T);
          m.w32(u32(out), c.A(0x0097a0f0, T));
          F.w(4, TEXT); F.w(0x18, 1);
          c.A(0x009c58d0, T);
          F.w(0x18, NONE);
          c.A(0x0097acb0, T);
          return lo(r.eax, 1);
        });
      } finally { done(); }
    });
  }
  // 0078cc70 (thiscall on a regime's hours; a stream; ret 4): nine lines,
  // each with the name of a kind of work (al)
  def(0x0078cc70, 1, 'u8', (R, t, stream) => {
    const E = R.sp, done = seh(R, E, 0x00a775d8);
    try {
      return run(R, E - 0x50, (c, r, m) => {
        const F = frame(m, c.esp), LINE = F.at(0x14), SIGN = F.at(0x2c), NAME = F.at(0x20), HEAD = F.at(0x38);
        t = u32(t);
        save(R, u32(E - 0x44), 'ebx', 'esi', 'edi');
        r.edi = t;
        F.b(0xf, 1); F.b(0x10, 0);
        c.A(0x0097ac30, LINE);
        F.w(0x4c, 0);
        while (F.ub(0xf) !== 0 && i8(F.ub(0x10)) < 9) {
          c.A(0x009754e0, stream, LINE);
          c.A(0x0097cd70, SIGN, 0x00af1c3c);
          F.b(0x4c, 1);
          const i = r.esi = c.A(0x0097c380, LINE, SIGN, 0, 1);
          F.b(0x4c, 0);
          c.A(0x0097acb0, SIGN);
          if (i32(i) <= 0) { h('cdb7'); F.b(0xf, 0); break; }                   // untested
          c.A(0x0097d810, LINE, HEAD, u32(i - 1));
          F.b(0x4c, 2);
          const s = c.A(0x0078ca50, null, NAME, F.d(0x10), 0);
          F.b(0x4c, 3);
          const bad = c.a(0x0097a810, HEAD, s);
          r.ebx = lo(r.ebx || 0, bad);
          F.w(0x20, TEXT); F.b(0x4c, 4);
          c.A(0x009c58d0, NAME);
          F.b(0x4c, 2);
          c.A(0x0097acb0, NAME);
          if (bad !== 0) { h('cd6a'); F.b(0xf, 0); }                            // untested
          else {
            F.w(0x18, c.A(0x00481400, F.d(0x18), 0, i));
            const v = c.A(0x0097a0f0, LINE), k = F.ub(0x10);
            m.w8(u32(t + 4 + i8(k)), v);
            F.b(0x10, k + 1);
          }
          F.b(0x4c, 0);
          c.A(0x0097acb0, HEAD);
        }
        F.w(0x4c, NONE);
        c.A(0x0097acb0, LINE);
        return lo(r.eax, F.ub(0xf));
      });
    } finally { done(); }
  });
  // 0071ac50 (thiscall on a part of a regime; a stream; ret 4): read (al)
  def(0x0071ac50, 1, 'u8', (R, t, stream) => {
    const E = R.sp, done = seh(R, E, 0x00a72c98);
    try {
      return run(R, E - 0x34, (c, r, m) => {
        const F = frame(m, c.esp), T = F.at(0x10), WORD = F.at(0x1c);
        t = u32(t);
        save(R, u32(E - 0x28), 'ebx', 'esi', 'edi');
        r.esi = t;
        c.A(0x0097ac30, T);
        F.w(0x30, 0);
        r.edi = u32(stream);
        let ok = true;
        for (const [k, word, fn, to] of [[1, 0x00c0a5c4, 0x0071abb0, u32(t + 4)], [2, 0x00c0a5bc, 0x0071aac0, T],
          [3, 0x00c0a5ac, 0x0071aac0, u32(t + 0xc)], [4, 0x00c0a5a0, 0x0071aac0, u32(t + 0x18)]]) {
          c.A(0x0097cd70, WORD, word);
          F.b(0x30, k);
          ok = c.a(fn, t, stream, WORD, to) !== 0;
          r.ebx = lo(r.ebx || 0, ok ? 0 : 1);
          F.b(0x30, 0);
          c.A(0x0097acb0, WORD);
          if (!ok) break;
        }
        ok = ok && c.a(0x0078cc70, u32(t + 0x24), stream) !== 0;
        if (ok) {
          c.A(0x0097bf70, T, NONE);
          c.A(0x00982be0, u32(E + 4), T);
          m.w32(u32(t + 8), m.u32(c.A(0x00992850, F.at(0xc), u32(E + 4))));
        } else h('ad7f');                                                       // untested
        F.w(0x30, NONE);
        c.A(0x0097acb0, T);
        return lo(r.eax, ok ? 1 : 0);
      });
    } finally { done(); }
  });
  // 0071cde0 (thiscall on a regime; a stream; ret 4): the same for the whole
  // of it, its parts last (al)
  def(0x0071cde0, 1, 'u8', (R, t, stream) => {
    const E = R.sp, done = seh(R, E, 0x00a72fb0);
    try {
      return run(R, E - 0x40, (c, r, m) => {
        const F = frame(m, c.esp), T = F.at(0x10);
        t = u32(t);
        save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
        r.esi = t;
        // one line: its word (a text at `at0`), what reads it, where to
        const line = (word, at0, fn, to, state, after) => {
          c.A(0x0097cd70, F.at(at0), word);
          if (after === 2) F.b(0x3c, state); else F.w(0x3c, state);
          r.edi = u32(stream);
          const ok = c.a(fn, t, stream, F.at(at0), to) !== 0;
          r.ebx = lo(r.ebx || 0, ok ? 0 : 1);
          if (after === 2) F.b(0x3c, 2); else F.w(0x3c, NONE);
          c.A(0x0097acb0, F.at(at0));
          return ok;
        };
        const end = v => { F.w(0x3c, NONE); c.A(0x00401290, T); if (!v) h('cf50'); return lo(r.eax, v ? 1 : 0); };
        r.ebp = u32(t + 4);
        if (!line(0x00c0a5c4, 0x1c, 0x0071cd40, u32(t + 4), 0, NONE)) { h('d039'); return lo(r.eax, 0); }   // untested
        if (m.u32(u32(t + 4)) > 1) {
          if (!line(0x00c0a63c, 0x1c, 0x0071cd40, u32(t + 8), 1, NONE)) { h('ce93'); return lo(r.eax, 0); }   // untested
        } else {
          h('ceaa');                                                            // untested
          const n = u32(m.u32(0x00d1f72c) + 1);
          m.w32(0x00d1f72c, n); m.w32(u32(t + 8), n);
        }
        r.ebp = NONE;
        c.A(0x0097ac30, T);
        F.w(0x10, TEXT);
        // (a state of its own while the word is made: 2)
        F.w(0x3c, 2);
        if (!line(0x00c0a5ac, 0x1c, 0x0071cc50, u32(t + 0xc), 3, 2) || !line(0x00c0a5a0, 0x1c, 0x0071cc50, u32(t + 0x18), 4, 2)
          || !line(0x00c0a634, 0x28, 0x0071cc50, T, 5, 2)) return end(false);   // untested
        const n = i32(c.A(0x0097a0f0, T));
        r.ebp = u32(n);
        for (let i = r.ebx = 0; i < n; r.ebx = ++i) {
          r.esi = u32(t + 0x24);
          if (c.a(0x0071ac50, m.u32(c.X(u32(t + 0x24), 0x20, i)), stream) === 0) return end(false);   // untested
        }
        return end(true);
      });
    } finally { done(); }
  });
  // 006b5fe0 (thiscall on the training; a file's name, a word for the new
  // thing; ret 8), 006b5d40 (a name; ret 4): the part, the regime read from
  // it; 0 when there is none
  for (const [a, nargs, size, kind, make, read_] of [[0x006b5fe0, 2, 0x34, 0x00d54d94, 0x0071a800, 0x0071ac50], [0x006b5d40, 1, 0x38, 0x00d54d80, 0x0071cad0, 0x0071cde0]]) {
    def(a, nargs, 'u32', (R, t, name, k) => {
      const E = R.sp, done = seh(R, E, 0x00a6c51f);
      try {
        return run(R, E - 0x45c, (c, r, m) => {
          const S = c.esp, F = frame(m, S), DIR = F.at(8), FILE = F.at(0x14);
          save(R, u32(E - 0x458), 'esi');
          c.A(0x009800e0, DIR, 0x00eee4cc);
          F.w(0x458, 0);
          c.A(0x00401110, FILE);
          F.b(0x458, 1);
          r.esi = 0;
          c.A(0x0097f940, DIR, 0x00d53928);
          // the file's type by value
          const V = u32(S - 0x1c);
          for (const o of [4, 8, 0xc]) m.w32(u32(S - o), 0);
          m.w32(V, 0x00ab60ac);
          m.w32(u32(V + 4), m.u32(kind)); m.w32(u32(V + 8), m.u32(kind + 4)); m.w16(u32(V + 0xc), m.u16(kind + 8));
          F.w(4, V);
          m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), DIR);
          const sp = R.sp;
          R.sp = u32(S - 0x28);
          let ok;
          try { ok = (r.eax = u32(R.call(0x009750a0, FILE, DIR, u32(name), V, 0, 0, 0))) & 0xff; } finally { R.sp = sp; }
          let p = 0;
          if (ok !== 0) {
            p = c.A(NEW, null, size);
            F.w(4, p); F.b(0x458, 2);
            if (p === 0) no(nargs === 2 ? 0x006b60b5 : 0x006b5e0c);
            if (nargs === 2) p = c.A(make, p, u32(i16(k))); else p = c.A(make, p);
            r.esi = p;
            F.b(0x458, 1);
            if (c.a(read_, p, FILE) === 0) { h('60cf'); c.X(p, 0, 1); p = 0; }   // untested
          } else h('60dd');                                                     // untested
          r.esi = p;
          F.w(0x14, 0x00ab5384); F.b(0x458, 3);
          c.A(0x00975390, FILE);
          F.w(0x14, 0x00ab535c); F.w(0x458, NONE);
          c.A(0x0097f700, DIR);
          return p;
        });
      } finally { done(); }
    });
  }

  // ---- the training of the new game -------------------------------------------------------------------

  // 006ba410 (thiscall on the training): every player's own regime taken up
  def(0x006ba410, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 0x10, (c, r, m) => {
      t = u32(t);
      const L = u32(t + 0x3c), list = () => m.u32(m.u32(L));
      saveReg(R, u32(E - 4), 'ebp');
      saveReg(R, u32(E - 8), 'edi');
      r.ebp = t;
      if (m.i32(u32(list() + 8)) <= 0) { h('a46a'); return m.u32(L); }         // untested
      save(R, u32(E - 8), 'ebx', 'esi');
      for (let i = r.edi = 0; i < m.i32(u32(list() + 8)); r.edi = ++i) {
        const p = r.esi = c.X(list(), 0x24, i);
        if (p === 0) continue;
        const q = r.ebx = c.A(0x007220f0, p);
        if (q === 0) continue;
        const x = c.X(p, 0x90);
        if (x !== 0) c.A(0x006b8db0, t, q, x);
      }
      return m.u32(L);
    });
  });
  // 006b7c90 (thiscall on the training): every club's squad
  def(0x006b7c90, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 0xc, (c, r, m) => {
      t = u32(t);
      save(R, E, 'ebx', 'esi', 'edi');
      r.edi = t;
      const list = () => m.u32(m.u32(u32(t + 0x40)));
      r.eax = m.u32(u32(t + 0x40));
      const n = m.i32(u32(list() + 8));
      r.ebx = u32(n);
      for (let i = r.esi = 0; i < n; r.esi = ++i) {
        const club = c.X(list(), 0x24, i);
        c.A(0x007990b0, u32(club + 0xf4), club, 0);
      }
      return r.eax;
    });
  });
  // 006b8d20 (thiscall on the training; a file's name, a word; ret 8): the
  // part in it put in the list at +0x1c
  def(0x006b8d20, 2, 'u32', (R, t, name, k) => {
    const E = R.sp, done = seh(R, E, 0x00a6c6db);
    try {
      return run(R, E - 0x18, (c, r) => {
        t = u32(t);
        save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
        r.ebx = u32(k); r.edi = t;
        const p = r.esi = c.A(0x006b5fe0, t, name, k);
        if (p === 0) no(0x006b8d4f);
        return c.X(u32(t + 0x1c), 4, p);
      });
    } finally { done(); }
  });
  // 006b7170 (thiscall on the training; a file's name, a text, a number;
  // ret 0xc): a regime of that number looked for in the list at +0xc; made
  // when there is none
  def(0x006b7170, 3, 'none', (R, t, name, text, n) => {
    const E = R.sp, done = seh(R, E, 0x00a6c5cb);
    try {
      run(R, E - 0x40, (c, r, m) => {
        const F = frame(m, c.esp), DIR = F.at(0x14), KEY = F.at(0x20), L = u32(t + 0xc);
        save(R, u32(E - 0x30), 'ebx', 'ebp', 'esi', 'edi');
        r.ebx = u32(t);
        c.A(0x009800e0, DIR, 0x00eee4cc);
        r.edi = 0;
        F.w(0x3c, 0);
        c.A(0x0071c0d0, KEY, n);
        r.esi = L;
        F.b(0x3c, 1);
        let found = false;
        if (m.u32(u32(L + 4)) !== 0) {
          const last = m.i16(u32(L + 8)) - 1;
          r.ebp = u32(last);
          for (let i = 0; i <= last && !found; i++) { r.edi = i; found = c.x(KEY, 0, u32(m.u32(u32(L + 4)) + 4 * i)) !== 0; }
        }
        if (!found) no(0x006b71e7);
        F.b(0x3c, 0);
        c.A(0x0097acb0, F.at(0x24));
        F.w(0x3c, NONE);
        c.A(0x0097f700, DIR);
      });
    } finally { done(); }
  });
  // 006bf120 (thiscall on the training; a folder, say when one is there
  // twice; ret 8): every regime's file of the folder read, the last first
  def(0x006bf120, 2, 'none', (R, t, dir, tell) => {
    const E = R.sp, done = seh(R, E, 0x00a6c948);
    try {
      run(R, E - 0x70, (c, r, m) => {
        const S = c.esp, F = frame(m, S), FILES = F.at(0x40), DIR = F.at(0x28), COUNT = u32(E + 4), LEFT = F.at(8);
        t = u32(t);
        save(R, u32(E - 0x68), 'ebp', 'edi');
        r.ebp = 0; r.edi = t;
        F.w(0xc, t);
        for (const o of [0x44, 0x48, 0x4c]) F.w(o, 0);
        F.w(0x40, 0x00adda04); F.w(0x6c, 0);
        c.A(0x00980170, DIR, dir);
        F.b(0x6c, 1);
        const some = c.a(0x0097f9e0, DIR, 0x00d53928, 1) !== 0 && c.a(0x00980200, DIR, 0x00d54d7c, FILES, 0, 0) !== 0;
        const n = some ? i16(F.d(0x48) - 1) : -1;
        if (n >= 0) {
          save(R, S, 'ebx', 'esi');
          m.w32(COUNT, n); m.w32(LEFT, (n + 1) & 0xffff);
          c.esp = u32(S - 8);
          const G = frame(m, c.esp), NAME = G.at(0x24), KEY = G.at(0x58), L = u32(t + 0xc);
          do {
            const file = m.u32(c.X(FILES, 0x20, m.u32(COUNT)));
            const p = r.esi = c.A(0x006b5d40, t, u32(file + 0x10));
            if (p !== 0) {
              const s = c.A(0x00509110, p, NAME);
              G.b(0x74, 2);
              c.A(0x0071c740, KEY, s);
              G.w(0x24, TEXT); G.b(0x74, 5);
              c.A(0x009c58d0, NAME);
              G.b(0x74, 4);
              c.A(0x0097acb0, NAME);
              r.edi = L;
              let found = false;
              if (m.u32(u32(L + 4)) !== 0) {
                const last = m.i16(u32(L + 8)) - 1;
                r.ebx = u32(last);
                for (let i = r.ebp = 0; i <= last && !found; r.ebp = ++i) found = c.x(KEY, 0, u32(m.u32(u32(L + 4)) + 4 * i)) !== 0;
              }
              if (!found) c.X(L, 4, p);
              else if ((tell & 0xff) !== 0) no(0x006bf283);
              else { h('f2fb'); c.X(p, 0, 1); }                                 // untested
              G.b(0x74, 1);
              c.A(0x0097acb0, G.at(0x5c));
              r.edi = t; r.ebp = 0;
            } else h('f317');                                                   // untested
            m.w32(COUNT, m.u32(COUNT) - 1);
            m.w32(LEFT, m.u32(LEFT) - 1);
          } while (m.u32(LEFT) !== 0);
          r.ebx = c.r0.ebx; r.esi = c.r0.esi;
          c.esp = S;
        } else h('f331');                                                       // untested
        F.b(0x6c, 0);
        c.A(0x0097f700, DIR);
        F.w(0x6c, NONE);
        c.A(0x0043ab80, FILES);
      });
    } finally { done(); }
  });
  // 006bf370 (thiscall on the training): the regimes read; the eight the
  // game needs made when they are missing (their names, their numbers); the
  // list in order
  const EIGHT = [[0x00c01b18, 0x00c01b10, 0], [0x00bfd914, 0x00c01b04, 1], [0x00c01aec, 0x00c01ae0, 2], [0x00af48dc, 0x00c01ad4, 3],
    [0x00c01ac8, 0x00c01abc, 4], [0x00c01ab0, 0x00c01aa4, 5], [0x00c01a94, 0x00c01a94, 0x61696877], [0x00c01a84, 0x00c01a84, 0x61697463]];
  def(0x006bf370, 0, 'none', (R, t) => {
    const E = R.sp, done = seh(R, E, 0x00a6c9e8);
    try {
      run(R, E - 0x68, (c, r, m) => {
        const F = frame(m, c.esp), T = F.at(0x14), NAME = F.at(0x20);
        t = u32(t);
        save(R, u32(E - 0x58), 'ebx', 'ebp', 'esi', 'edi');
        r.esi = t;
        const dir = c.A(0x009800e0, T, 0x00eee4cc);
        r.ebp = 0;
        F.w(0x64, 0);
        c.A(0x006bf120, t, dir, 1);
        r.edi = NONE;
        F.w(0x64, NONE);
        c.A(0x0097f700, T);
        EIGHT.forEach(([text, name, n], i) => {
          c.A(0x0097cd70, T, text);
          F.w(0x64, 2 * i + 1);
          c.A(0x00981770, NAME, name);
          F.b(0x64, 2 * i + 2);
          c.A(0x006b7170, t, NAME, T, n);
          r.ebx = 0x00ab534c;
          F.w(0x20, 0x00ab534c);
          F.w(0x64, NONE);
          c.A(0x0097acb0, T);
        });
        m.w32(0x00f8f55c, F.at(0x10));
        const p = m.u32(u32(t + 0x10)), n = m.i16(u32(t + 0x14));
        F.w(0x10, 0x00bffbf8);
        if (p !== 0 && n >= 2) { r.esi = lo16(t, n); c.A(QSORT, null, p, n, 4, 0x005125a0); }
        m.w32(0x00f8f55c, 0);
      });
    } finally { done(); }
  });
  // 006bf680 (thiscall on the training): the parts read
  def(0x006bf680, 0, 'none', (R, t) => {
    const E = R.sp, done = seh(R, E, 0x00a6ca08);
    try {
      run(R, E - 0x1c, (c, r, m) => {
        const F = frame(m, c.esp);
        t = u32(t);
        save(R, u32(E - 0x18), 'esi');
        r.esi = t;
        c.A(0x006b8d20, t, 0x00d538ec, 0);
        const dir = c.A(0x009800e0, F.at(4), 0x00eee4cc);
        F.w(0x18, 0);
        c.A(0x006bedf0, t, dir);
        F.w(0x18, NONE);
        c.A(0x0097f700, F.at(4));
      });
    } finally { done(); }
  });
  // 006bf800 (thiscall on the training): the training of the new game
  def(0x006bf800, 0, 'u32', (R, t) => {
    const E = R.sp;
    return run(R, E - 4, (c, r, m) => {
      t = u32(t);
      save(R, E, 'esi');
      r.esi = t;
      const people = m.u32(PEOPLE), clubs = m.u32(CLUBS);
      m.w32(u32(t + 0x3c), people);
      if (people === 0) no(0x006bf80f);
      m.w32(u32(t + 0x40), clubs);
      if (clubs === 0) no(0x006bf831);
      for (const a of [0x006ba410, 0x006b7c90, 0x006bf680, 0x006bf370]) c.A(a, t);
      r.esi = c.r0.esi;
      c.esp = E;
      const sp = R.sp;
      R.sp = E;
      try { return u32(R.call(0x006bf6f0, t)); } finally {
        R.sp = sp;
        m.w32(u32(E - 4), NONE);                                               // (its exception state, where this one's esi was)
      }
    });
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewN5 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
