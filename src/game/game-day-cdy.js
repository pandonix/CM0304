// W2-CDY: the contract manager's 12:00 processing of a person (005dc790,
// called by 005df060 in game-day-con.js) and the functions it runs, ported
// from cm0304.exe 4.1.5 by their disassembly (docs/game-day.md, W2-CDY).
//
//   005dc790  (thiscall on the manager; a contract, the address of the
//             club's contract object, a byte set to 1 when it is gone;
//             ret 0xc) a contract near or past its end
//   005d92a0  (thiscall; a contract, the same address, a byte; ret 0xc) the
//             club's part of a contract without an end is over
//   005dc340  (thiscall; a contract, a club, a byte for the reason; ret
//             0xc) al: is a young player offered a contract
//   005daba0  (thiscall; a contract; ret 4) the offers to him, every week
//   005d9890  (thiscall; a contract, the other contract object; ret 8) the
//             end of the other one
//   0069ca50  (thiscall on a person's base; ret 0x20) al: his club, or the
//             one given, offers him a new contract
//   007cca30  (thiscall; a person's base, a byte, the address of a word;
//             ret 0xc) the list of a person's seasons, from two files
//             (007cc550, 00761ef0) and the one under way
//
// Conventions as in game-day-trn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// constants are read from .rdata by address. Branches the recorded calls do
// not take are marked untested and listed in the docs section (h(...)
// labels: the block's address).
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

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-cdy.test.js)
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
    const o = { r, esp, m };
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
  const TEB = 0x0efe0000;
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

  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  const DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, NOW = 0x00d54f9c, YEAR = 0x00d54f9e, RNG = 0x00eee510;
  const NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, PART = 0x009824d0;
  // the parts of the game by their number: these bytes hold the numbers
  const P_MSG = 0x00d0d30e, P_TRANSFER = 0x00d0d312, P_309 = 0x00d0d309, P_310 = 0x00d0d310;
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  // ---- 005dc790 ---------------------------------------------------------------

  // 00722590, 007225a0, 007225b0 (cdecl, a kind): is it one of a pair
  for (const [a, k] of [[0x00722590, 0xa], [0x007225a0, 8], [0x007225b0, 0x18]])
    def(a, 1, 'u32', (R, _, v) => ((v & 0xfe) === k ? 1 : 0), { cdecl: true });

  // 005dc1d0 (thiscall): a message with three lists (005dc130 makes it)
  // taken apart
  // (untested: no recorded step calls it)
  def(0x005dc1d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: 0, esi: t });
    const c = caller(R, E - 8, r);
    for (const [o, vt, base] of [[0x4c, 0x00aeb528, 0x00adb898], [0x3c, 0x00af3040, 0x00aca3f8], [0x2c, 0x00af1238, 0x00ab6028]]) {
      const x = u32(t + o);
      const drop = () => {
        const p = r.eax = m.u32(u32(x + 4));
        if (p !== 0) { h('dc:free'); c.A(FREE, null, p); m.w32(u32(x + 4), 0); }   // untested
      };
      r.eax = m.u32(u32(x + 4));
      m.w32(x, vt);
      drop();
      r.eax = m.u32(u32(x + 4));
      m.w8(u32(x + 8), 0);
      m.w8(u32(x + 0xc), 0);
      m.w32(x, base);
      drop();
      m.w8(u32(x + 8), 0);
    }
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    return r.eax;
  });

  // the first team object of a club (its list at +0x58, the count at +0x60)
  const team0 = (c, club, slot) => {
    const m = c.m;
    if (m.i8(u32(club + 0x60)) > 0) return c.X(u32(club + 0x58), slot, 0);
    return 0;
  };

  // 00555390 (thiscall on the message; a contract, the club's object, a
  // byte; ret 0xc): what it is about
  // (untested: no recorded step calls it)
  def(0x00555390, 3, 'u32', (R, t, con, o, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con); o = u32(o);
    save(R, E, 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, E - 4, r);
    m.w32(u32(t + 0x20), c.A(0x007ce5c0, vb(m, con, 4)));
    r.eax = m.u32(u32(o + 8));
    const x = r.eax = team0(c, r.eax, 0x24);
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w32(u32(t + 0x24), x);
    m.w8(u32(t + 0x28), b);
    m.w8(u32(t + 0x1c), 0xfd);
    m.w8(u32(t + 0x1d), 2);
    return lo(x, b);
  });

  def(0x005dc790, 3, 'u32', (R, t, con, px, pf) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con); px = u32(px); pf = u32(pf);
    const A = u32((E - 4) & ~7), S = u32(A - 0xa8);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a62336);
    save(R, A - 0x9c, 'ebx', 'esi', 'edi');
    const l = k => u32(S + k);
    const w = (k, v) => m.w32(l(k), v), d = k => m.u32(l(k)), b = k => m.u8(l(k)), state = v => m.w8(l(0xa4), v);
    const r = regs(R, { esi: con, ebp: u32(E - 4) });
    const c = caller(R, S, r);
    const B = () => vb(m, con, 4), x = () => (r.eax = m.u32(px)), club = () => m.u32(u32(m.u32(px) + 8));
    const age = q => i8(c.x(q, 0x28, 0));
    // the person made to leave / asked about: vf 0x1d8 of his base (the
    // club's nation, 0, a factor, 0, three flags pushed first to last)
    const ask = (team, k, p3, p2, p1) => {
      const f = f64(m, k);
      dv.setFloat64(0, f, true);
      const a = [0, dv.getUint32(0, true), dv.getUint32(4, true), 0, p3, p2, p1];
      const T = c.under(a, () => c.A(0x0074d2e0, team));
      return c.x(B(), 0x1d8, T, ...a);
    };
    const part = at_ => c.A(PART, null, m.u8(at_));
    const gone = () => { m.w8(pf, 1); };
    // a message (005dc130 at S+0x38) to the club and to the person
    const message = (st, kind, keep) => {
      c.A(0x005dc130, l(0x38));
      state(st);
      const M = part(P_MSG);
      keep(M);
      c.A(0x00555390, l(0x38), con, m.u32(px), kind());
      const T = c.under([0], () => c.A(0x004027d0, club(), 0));
      c.A(0x0064fd50, M, l(0x38), T, 0);
      const P0 = c.under([0xffffffff], () => c.A(0x007ce5c0, B()));
      c.A(0x0064fed0, M, l(0x38), P0, 0xffffffff);
      if (st === 4) state(0);
      c.A(0x005dc1d0, l(0x38));
    };

    const body = () => {
      w(0x24, t);
      w(0x30, 0);
      const q = r.edi = c.A(0x00722050, B());
      r.ebx = px;
      if (x() === 0 || club() === 0) return;
      if ((m.u8(u32(m.u32(px) + 0x26)) >>> 5) & 1) return;
      if (age(B()) < 0x11) return;
      const cl0 = r.eax = club();
      w(0x18, team0(c, cl0, 0x24));
      x();
      if (club() !== 0 && c.x(club(), 0x18) !== 0 && q !== 0 && age(vb(m, q, 4)) < 0x18) {
        const cl = r.eax = club();
        w(0x1c, cl);
        if (cl !== 0 && c.A(0x00755b70, cl) !== 0) { h('c882'); w(0x30, c.A(0x00755b70, d(0x1c))); }
      }
      r.eax = d(0x18);
      if (d(0x18) !== 0 && q !== 0 && c.X(vb(m, q, 4), 0xc8, d(0x18), 0) !== 0) return;
      c.A(0x00547b90, m.u32(px), l(0x28));
      w(0xa4, 0);
      m.w8(l(0x14), 0);
      m.w8(l(0x1c), 0);
      if (m.u16(l(0x2e)) === 0x76c) return endless(q);
      if (c.a(0x00420d80, l(0x28), DATE) === 0) { h('cd4e'); c.A(0x005d92a0, d(0x24), con, px, 0); return; }   // untested
      return ending(q);
    };

    // 005dc8ec: a contract without an end
    const endless = q => {
      if (c.a(0x0074ecf0, d(0x18), 0) !== 0 && c.a(0x0075ee80, con) !== 0) { h('c904'); return; }   // untested
      const youth = r.eax = d(0x30);
      if (q !== 0 && youth !== 0) {
        const a = age(vb(m, q, 4));
        r.ebx = lo(px, a);
        if (a <= i8(c.a(0x0074f120, d(0x30)))) return young(q);
      }
      // 005dcb60: his day of the week
      r.edi = m.u32(NOW);
      const n = c.X(B(), 8) | 0, today = i16(m.u16(NOW));
      r.edi = 7;
      r.eax = u32(div(today, 7));
      if (n % 7 !== today % 7) return;
      r.ebx = px;
      if (club() !== 0 && i16(c.A(0x00752b60, club(), 0)) < 0x10) {
        h('cbad');
        r.edi = m.u32(B());
        if (ask(d(0x18), 0x00adc648, 1, 0, 0) !== 0) return;
      } else {
        const T = r.edi = d(0x18);
        const k = i8(c.x(B(), 0x158, T));
        r.eax = u32(k - 1);
        let f = 0;
        if (k === 1 || k === 2 || k === 5) { h('cc19'); f = 0x00adc648; }   // untested
        else if (k === 3) { if (age(B()) < 0x22) { h('cc6f'); f = 0x00adb5f8; } }   // untested
        else if (k === 6) { h('ccab'); f = 0x00ab62b8; }   // untested
        if (f !== 0) {
          w(0x1c, m.u32(B()));
          if (ask(T, f, 1, 0, 0) !== 0) { h('cced'); return; }   // untested
        }
      }
      if (age(B()) <= 0x10) return;
      h('cd0e');
      c.A(0x005d92a0, d(0x24), con, px, 1);
      r.eax = pf;
      gone();
    };

    // 005dc944: a player of the youth team's age
    const young = q => {
      if (c.a(0x005dc340, d(0x24), q, d(0x30), l(0x1c)) === 0) {
        h('cb37');
        c.A(0x00763e70, m.u32(px), 0x61);
        r.eax = pf;
        gone();
        return;
      }
      r.ebx = m.u32(B());
      if (ask(d(0x18), 0x00adc648, 1, d(0x1c), 0) !== 0) {
        if (m.u32(px) === 0) return;
        if (age(vb(m, q, 4)) !== 0x11) return;
        r.eax = lo(r.eax, b(0x1c));
        if (b(0x1c) === 2 || b(0x1c) === 1) { h('c9e0:no'); return; }
        h('c9e0');   // untested
        const a = c.x(vb(m, q, 4), 0x28, 0);
        m.w8(l(0x13), a);
        const n = i8(c.a(0x0074f120, d(0x30)) - a);
        r.ebx = lo(r.ebx, n);
        const d1 = r.esi = c.X(vb(m, q, 4), 0x5c, l(0x1c));
        state(1);
        const d2 = r.edi = c.X(vb(m, q, 4), 0x5c, l(0x30));
        state(2);
        const y = lo16(d2, n + m.u16(YEAR));
        const mo = c.under([y, 0], () => c.A(0x00976160, d1));
        const day = c.under([mo, y, 0], () => c.A(0x00976110, d2));
        c.A(0x009773e0, u32(m.u32(px) + 0x1c), day, mo, y, 0);
        return;
      }
      r.esi = px;
      if (c.x(m.u32(px), 0x20) === 6 || c.x(m.u32(px), 0x20) === 7 || c.x(m.u32(px), 0x20) === 0) {
        h('cb11');   // untested
        c.A(0x00763e70, m.u32(px), 0x61);
        gone();
        return;
      }
      h('caae');   // untested
      month();
      r.eax = d(0x1c);
      c.A(0x009773e0, u32(m.u32(px) + 0x1c), 0x1c, d(0x1c), (m.u16(YEAR) + 1) & 0xffff, 0);
    };
    // the month the season ends in at the club
    const month = () => {
      const cl = club();
      if (c.x(cl, 0x18) !== 0 && m.u32(u32(club() + 0x9c)) !== 0) m.w8(l(0x1c), c.a(0x006c29f0, m.u32(u32(club() + 0x9c))));
      else { h('cad6'); m.w8(l(0x1c), 5); }   // untested
    };

    // 005dcd6e: a contract with an end not past yet
    const ending = q => {
      if (c.a(0x00401200, l(0x28), u32(d(0x24) + 0x1c)) !== 0) { h('cd7f'); m.w8(l(0x14), 1); }   // untested
      else if (c.a(0x00435020, DATE, 0x00d54fa4) !== 0) {
        for (const [o, v] of [[0x24, 2], [0x2c, 3], [0x34, 4], [0x3c, 5], [0x4c, 7], [0x44, 8]])
          if (c.a(0x00401200, l(0x28), u32(d(0x24) + o)) !== 0) { h('cd:' + v); m.w8(l(0x14), v); break; }
      }
      if (q === 0 && m.i8(l(0x14)) > 3) { h('ce54'); m.w8(l(0x14), 0); }
      const y = c.A(0x004c4610, m.u32(px), l(0x1c));
      state(3);
      const y2 = c.under([DATE], () => c.A(0x009761a0, y, 0x46));
      const v = c.a(0x00420d80, y2, DATE);
      state(0);
      if (v !== 0) { h('ce8c'); return; }
      if (q !== 0 && c.x(vb(m, q, 4), 0x154) !== 0) { h('ceac'); return; }
      r.eax = lo(r.eax, b(0x14));
      if (b(0x14) === 0) return;
      if (c.A(0x0074d2e0, d(0x18)) !== 0 && q !== 0 && c.a(0x0074ecf0, d(0x18), 0) === 0 &&
          c.x(B(), 0x140) === 0 && b(0x14) === 4) {
        h('cf11');   // untested
        message(4, () => 4, M => w(0x1c, M));
      }
      if (c.x(m.u32(px), 0x20) === 6) return;
      if (c.x(m.u32(px), 0x20) === 7) { h('cfab'); return; }
      r.eax = d(0x18);
      if (d(0x18) === 0) return;
      const some = () => {
        for (const s of [0x9c, 0x88]) if (c.a(0x00722560, null, c.under([0], () => c.X(B(), s)), 0) !== 0) return true;
        for (const f of [0x00722550, 0x00722590, 0x007225b0, 0x007225a0])
          for (const s of [0x9c, 0x88]) if (c.a(f, null, c.X(B(), s)) !== 0) return true;
        return false;
      };
      m.w8(l(0x13), some() ? 1 : 0);
      if (c.a(0x0074ecf0, d(0x18), 0) !== 0) {
        r.eax = lo(r.eax, b(0x13));
        if (b(0x13) === 0 && c.x(B(), 0x140) === 0 && c.a(0x0075ee80, con) !== 0) {
          const k = b(0x14);
          r.eax = lo(r.eax, k);
          if (k === 5 || k === 8 || k === 7) return;
          h('d193');   // untested
          message(5, () => d(0x14), M => { r.edi = M; });
          return;
        }
      }
      if (c.A(0x0074d2e0, d(0x18)) !== 0 && q !== 0) {
        const T = r.edi = d(0x18);
        const k = i8(c.x(B(), 0x158, T)), n = b(0x14);
        r.eax = lo(k - 1, n);
        const go = (f, p3, p2, p1) => {
          h('k' + k + ':' + n);
          r.ebx = m.u32(B());
          ask(T, f, p3, p2, p1);
        };
        if (k === 1 || k === 2) {
          if (n === 1) go(0x00adc648, 1, 0, 0);
          else if (n === 4) go(0x00adb5f8, 1, 0, 1);
          else go(k === 1 || n === 5 ? 0x00adb5f8 : 0x00ab62b8, 0, 0, 0);
        } else if (k === 5) {
          if (n === 1) go(0x00adc648, 1, 0, 0);
          else if (n === 4) go(0x00adb5f8, 1, 0, 1);
          else if (n === 5) go(0x00adb5f8, 0, 0, 0);
        } else if (k === 3) {
          if (n === 1) go(0x00beddb8, 1, 0, 0);
          else if (n === 3) go(0x00ab62b8, 1, 0, 0);
          else if (n === 4) go(0x00ab62b8, 1, 0, 1);
          else if (n === 5) go(0x00afbe08, 0, 0, 0);
        } else if (k === 4 || k === 6) {
          if (n === 1) go(0x00ab62b8, 1, 0, 0);
          else if (n === 4) go(0x00ab62b8, 1, 0, 1);
        } else r.eax = u32(k - 1);
        return;
      }
      // 005dd416: not a player, or at a club without a nation
      if (c.x(B(), 0x13c) === 0) return;
      if (x() === 0) return;
      h('d43c');   // untested
      month();
      m.w16(l(0x30), m.u16(YEAR));
      const n = c.under([0], () => c.A(0x00982790, RNG, 5));
      const yy = u32(n + d(0x30) + 1), mo = d(0x1c);
      const day = u32(c.under([mo, yy, 0], () => c.A(0x00982790, RNG, 0x1c)) + 1);
      c.A(0x009773e0, u32(m.u32(px) + 0x1c), day, mo, yy, 0);
      const o = r.edi = m.u32(px);
      const me = r.esi = B();
      w(0x1c, me);
      const v2 = c.under([0, 1], () => c.X(me, 0x9c));
      const e = c.A(0x00765ce0, o, d(0x1c), m.u32(u32(o + 8)), 0xffffffff, 0, v2, 0, 1);
      m.w32(u32(m.u32(px) + 0x10), e);
    };

    try { body(); return r.eax; } finally { done(); }
  });

  // ---- 005d92a0 ---------------------------------------------------------------

  // is he injured, banned or the like: any of the kinds of vf 0x9c, 0x88
  const some = (c, B) => {
    for (const s of [0x9c, 0x88]) if (c.a(0x00722560, null, c.under([0], () => c.X(B(), s)), 0) !== 0) return true;
    for (const f of [0x00722550, 0x00722590, 0x007225b0, 0x007225a0])
      for (const s of [0x9c, 0x88]) if (c.a(f, null, c.X(B(), s)) !== 0) return true;
    return false;
  };

  // 005d8540, 005d84e0 (thiscall): two kinds of message made (0074b770 the
  // base's part)
  for (const [a, v0, v1] of [[0x005d8540, 0x00bed9ac, 0x00bed9a0], [0x005d84e0, 0x00bed8cc, 0x00bed8c0]])
    def(a, 0, 'u32', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      save(R, E, 'esi');
      caller(R, E - 4, regs(R, { esi: t })).A(0x0074b770, t);
      m.w32(t, v0);
      m.w32(u32(t + 4), v1);
      return t;
    });

  // 00555f70 (thiscall on the message; a contract or 0, the club's object
  // or 0, two bytes; ret 0x10): what it is about
  def(0x00555f70, 4, 'u32', (R, t, con, o, b1, b2) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con); o = u32(o);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: con, esi: t });
    const c = caller(R, E - 0xc, r);
    m.w32(u32(t + 0x20), con !== 0 ? c.A(0x007ce5c0, vb(m, con, 4)) : 0);
    r.edi = o;
    const club = o !== 0 ? (r.eax = m.u32(u32(o + 8))) : 0;
    m.w32(u32(t + 0x24), club !== 0 ? (r.eax = team0(c, club, 0x24)) : 0);
    r.eax = lo(r.eax, b1);
    m.w8(u32(t + 0x28), b1);
    m.w8(u32(t + 0x29), b2);
    const teen = o !== 0 && con !== 0 && c.x(o, 0x14) === 0 && c.x(vb(m, con, 4), 0x28, 0) === 0x11;
    if (teen) h('56004');   // untested
    m.w8(u32(t + 0x2a), teen ? 1 : 0);
    if (c.x(o, 0x1c) === 5) { h('56019'); m.w32(u32(t + 0x24), m.u32(u32(o + 0x38))); }   // untested
    const a = m.u8(u32(t + 0x28));
    if (a === 0) {
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
      m.w8(u32(t + 0x1c), 0xfd);
      m.w8(u32(t + 0x1d), 2);
    }
    return lo(r.eax, a);
  });

  // 006bfe20 (cdecl; a person's base, a club or 0, a byte): may he go
  def(0x006bfe20, 3, 'u32', (R, _, p, club, b) => {
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club);
    save(R, E, 'ebx', 'ebp', 'esi');
    const r = regs(R, {});
    const c = caller(R, E - 0xc, r);
    const n = m.u8(0x00d0d30a);
    r.ebx = c.A(PART, null, n);
    c.under([n], () => c.A(PART, null, m.u8(P_TRANSFER)));
    r.esi = p;
    const own = c.A(0x007220f0, p);
    r.ebp = own;
    const no0 = () => lo(r.eax, 0);
    if (c.a(0x007225c0, null, c.X(p, 0x9c)) !== 0) { h('bfe67'); return no0(); }   // untested
    save(R, E - 0xc, 'edi');
    c.esp = u32(E - 0x10);
    r.edi = club;
    if (club !== 0) {
      h('bfe76');                                                       // untested
      for (const f of [0x005e0410, 0x005e0440])
        if (c.A(f, r.ebx, club, 0x13, m.u32(u32(p + 8)), 0xffffffff, 0xffffffff, 0) !== 0) return no0();
    }
    if (own !== 0) {
      if (c.x(own, 0x68) !== 0) { h('bfebb'); return no0(); }
      if (c.x(own, 0x50, 0, 0) !== 0) { h('bfecb'); return no0(); }   // untested
    }
    r.eax = lo(r.eax, b);
    if ((b & 0xff) === 0 && i8(c.x(p, 0x28, 0)) < 0x18) { h('bfee0'); return no0(); }   // untested
    if (own !== 0 && c.x(vb(m, own, 4), 0x154) !== 0) { h('bfefc'); return no0(); }   // untested
    return lo(r.eax, 1);
  }, { cdecl: true });

  const MSG = 0x00d514d4;                               // the message part, kept
  def(0x005d92a0, 3, 'u32', (R, t, con, px, force) => {
    const m = R.m, E = R.sp;
    con = u32(con);
    const r = regs(R, {});
    r.eax = m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, E, 0x00a620fe);
    const S = u32(E - 0x7c);
    const l = k => u32(S + k);
    const state = v => m.w32(u32(E - 4), v);
    const c = caller(R, E - 0x74, r);
    save(R, E - 0x6c, 'esi');
    r.esi = con;
    const B = () => vb(m, con, 4), x = () => m.u32(px), club = () => m.u32(u32(x() + 8));

    const body = () => {
      if (con === 0) return;
      save(R, E - 0x70, 'edi');
      if ((m.u8(0x00d514d8) & 1) === 0) {
        h('d92cf');
        m.w32(0x00d514d8, m.u32(0x00d514d8) | 1);
        state(0);
        m.w32(MSG, c.A(PART, null, m.u8(P_MSG)));
        state(0xffffffff);
      }
      save(R, E - 0x74, 'ebx', 'ebp');
      c.esp = S;
      const n0 = m.u8(P_TRANSFER), n1 = m.u8(P_309);
      m.w32(l(0x14), c.A(PART, null, n0));
      const f = r.edi = c.under([n0], () => c.A(PART, null, n1));
      r.ebx = c.under([n1, n0], () => c.A(PART, null, m.u8(P_310)));
      r.ebp = u32(px);
      r.eax = x();
      m.w8(l(0x10), 0);
      if (x() === 0) return;
      m.w16(u32(x() + 0x22), 0x76c);
      m.w16(u32(x() + 0x20), 1);
      if (c.x(B(), 0x140) !== 0) { h('d936a'); return; }   // untested
      if (f !== 0 && c.a(0x006e02b0, f) === 0) { h('d937d'); return; }   // untested
      if (c.x(B(), 0x154) !== 0) { h('d9399'); return; }   // untested
      if (c.A(0x007220f0, B()) !== 0 && c.x(c.A(0x007220f0, B()), 0x50, 0, 0) !== 0) { h('d93ce'); return; }   // untested
      if (some(c, B)) { h('d93f5'); return; }   // untested
      if (c.x(club(), 0x18) === 0) { h('d9557'); return; }   // untested
      const cl = r.edi = club();
      c.A(0x00754570, cl);
      r.eax = m.u32(u32(cl + 0xd0));
      if (r.eax !== 0) { h('d9574'); c.A(0x00754400, cl); }
      const P0 = c.under([0, 1], () => c.A(0x007ce5c0, B()));
      if (c.a(0x006bfe20, null, P0, 0, 1) !== 0 && leaves(cl)) {
        tell(0x18, 1, 1, () => m.u32(l(0x10)));
        const P1 = c.under([0], () => c.A(0x007ce5c0, B()));
        c.A(0x006d6e40, m.u32(l(0x14)), P1, 0);
        m.w32(px, 0);
        return;
      }
      h('d97f5');
      tell(0x44, 2, 0, () => 0);
    };

    // 005d959f: does the club let him go
    const leaves = cl => {
      const e = r.ebx = c.A(0x0067b570, r.ebx, cl, B(), 0);
      let v;
      if (c.A(0x00722050, B()) !== 0) {
        h('d95d2');   // untested
        const k = c.under([0, 0], () => c.X(x(), 0x20));
        const w = c.under([cl, 0, k, 0, 0], () => c.A(0x00722050, B()));
        v = c.A(0x0068b4b0, w, cl, 0, k, 0, 0);
      } else {
        h('d95f1');   // untested
        const k = c.under([0xffffffff, 0xffffffff, 0, 0], () => c.X(x(), 0x18));
        const w = c.under([cl, k, 0xffffffff, 0xffffffff, 0, 0], () => c.A(0x00722010, B()));
        v = c.A(0x00697b00, w, cl, k, 0xffffffff, 0xffffffff, 0, 0);
      }
      m.w8(l(0x80), (v | 0) < 0x1388 ? 1 : 0);
      const kind = () => i8(c.x(x(), 0x20));
      const set = v2 => m.w8(l(0x10), v2);
      const rest = () => {
        if (m.u8(l(0x88)) !== 0) return true;
        return rest2();
      };
      const rest2 = () => m.u8(l(0x80)) !== 0 || m.u8(l(0x10)) !== 0;
      if (c.a(0x00755950, cl, 0) !== 0 && kind() >= 1 && kind() <= 6) {
        h('d9642');   // untested
        const n = c.A(0x00982790, RNG, u32(i8(c.x(B(), 0x16c))));
        set(0);
        return n === 0 ? rest() : rest2();
      }
      if (kind() >= 1 && kind() <= 3 && i8(c.x(B(), 0x28, 0)) < 0x1e) { h('d96a5'); set(0); return rest(); }   // untested
      let go;
      if (e === 0) { h('d96ac:none'); go = true; }   // untested
      else if (c.A(0x00722050, B()) !== 0 && c.x(x(), 0x20) === 7) { h('d96cd'); go = true; }   // untested
      else if (c.A(0x00722050, B()) === 0) { h('d96e0'); go = false; }   // untested
      else {
        const lim = i8(c.x(B(), 0x28, 0)) <= 0x1e ? 3 : 2;
        go = m.i8(u32(e + 0x26)) > lim && m.u32(u32(e + 0x14)) !== m.u32(u32(B() + 8));
        h('d96f8:' + go);
      }
      if (go) set(1);
      return rest();
    };

    // the message made at S+k and sent to the club and to the person
    const tell = (k, st, b1, b2) => {
      const M = l(k);
      c.A(0x005d8540, M);
      state(st);
      c.A(0x00555f70, M, con, x(), b1, b2());
      if (c.a(0x0075ee80, con) !== 0) {
        h('d976d:' + st);
        const T = c.under([0], () => c.A(0x004027d0, club(), 0));
        c.A(0x0064fd50, m.u32(MSG), M, T, 0);
      }
      m.w8(u32(M + 0x1e), m.u8(u32(M + 0x1e)) | 8);
      m.w8(u32(M + 0x1c), 0xff);
      m.w8(u32(M + 0x1d), 2);
      const P0 = c.under([3], () => c.A(0x007ce5c0, B()));
      c.A(0x0064fed0, m.u32(MSG), M, P0, 3);
    };
    try { body(); return r.eax; } finally { done(); }
  });

  // ---- 0075ee80: does his club hear of it -------------------------------------

  def(0x0075ee80, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    if (m.u32(u32(t + 0x38)) === 0) return 0;
    save(R, E - 4, 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, E - 8, r);
    const B = () => vb(m, t, 4), no0 = () => lo(r.eax, 0);
    let club = r.edi = c.A(0x00723c90, B());
    if (club === 0) {
      h('eea4');   // untested
      club = r.edi = c.A(0x00722d30, B());
      if (club === 0) return 0;
    }
    if (c.a(0x0074ecf0, club, 0) === 0) return no0();
    if (c.A(0x0074f5b0, club, 1) === 0) { h('eed6'); return no0(); }   // untested
    if (c.a(0x00722520, null, m.u8(u32(t + 0x3c))) === 0) { h('eee8'); return lo(r.eax, 1); }   // untested
    if (c.x(B(), 0x138) === 0) { h('ef00'); return lo(r.eax, 1); }   // untested
    h('ef02');   // untested
    save(R, E - 8, 'ebx');
    c.esp = u32(E - 0xc);
    const who = c.A(0x0074f5b0, club, 1);
    const human = r.ebx = c.A(0x00722090, vb(m, who, 4));
    if (human === 0) return no0();
    const T = r.edi = m.u32(u32(club + 0x1c));
    const P0 = c.under([1], () => c.A(0x007220f0, B()));
    const k = c.A(0x00752ef0, T, P0, 1);
    if (k === 0) { h('ef45'); return no0(); }   // untested
    const e = c.A(0x007703c0, u32(human + 0xd8), k);
    if (e === 0) { h('ef55'); return no0(); }   // untested
    h('ef57');   // untested
    return lo(e, m.u8(e) === 0 ? 1 : 0);
  });

  // 007703c0 (thiscall; a team, ret 4): the team's entry of three (12 bytes)
  // (untested: no recorded step calls it)
  def(0x007703c0, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const n = i8(caller(R, E - 4, regs(R, { esi: u32(t) })).a(0x004fd760, m.u32(u32(u32(k) + 0x1c)), k));
    return n < 0 || n >= 3 ? 0 : u32(u32(t) + 4 + 12 * n);
  });

  // ---- 005dc340 ---------------------------------------------------------------

  // 007c7d50 (thiscall; an index, ret 4): one of 28 counts, or -1
  def(0x007c7d50, 1, 'u32', (R, t, i) => {
    const k = i8(i);
    return k < 0 || k >= 0x1c ? 0xffffffff : u32(R.m.i16(u32(u32(t) + 4 + 2 * k)));
  });

  // 00756be0 (thiscall on a club): a byte of each of its teams added up
  // (untested: no recorded step calls it)
  def(0x00756be0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const n = m.i8(u32(t + 0x60));
    save(R, E - 8, 'ebx');
    m.w8(u32(E - 5), n);
    m.w8(u32(E - 4), 0);
    const r = regs(R, {});
    r.eax = lo(r.eax, n);
    let sum = 0;
    if (n > 0) {
      save(R, E - 0xc, 'esi');
      r.esi = u32(t + 0x58);
      const c = caller(R, E - 0x10, r);
      let i = 0;
      do {
        r.ebx = lo(r.ebx || 0, sum);
        const x = c.X(r.esi, 0x24, m.u32(u32(E - 4)));
        if (x !== 0) sum = (sum + m.u8(u32(x + 0x74))) & 0xff;
        i = i8(i + 1);
        m.w8(u32(E - 4), i);
      } while (i < n);
    }
    return lo(r.eax, sum);
  });

  def(0x005dc340, 3, 'u32', (R, t, p, club, why) => {
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club); why = u32(why);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: p });
    const c = caller(R, E - 0x10, r);
    const B = () => vb(m, p, 4), no0 = () => lo(r.eax, 0), yes = () => lo(r.eax, 1);
    if (p === 0 || club === 0) { h('c781'); return no0(); }             // untested
    save(R, E - 0xc, 'ebp');
    const T = c.A(0x0074d2e0, club);
    r.ebp = T;
    if (T === 0) { h('c368'); return no0(); }                           // untested
    save(R, E - 0x10, 'edi');
    c.esp = u32(E - 0x14);
    if (c.A(0x00723c90, B()) !== 0) {
      const at0 = () => { r.edi = m.u32(B()); return c.X(B(), 0xe4, c.A(0x00723c90, B())); };
      if (at0() !== 0) {
        const o = r.edi = at0();
        if (o !== 0 && i8(c.x(o, 0x20)) <= 5 && i8(c.x(o, 0x20)) >= 1) { h('c3f8'); return yes(); }   // untested
      }
    }
    if (i16(c.A(0x00752b60, T, 0)) < 0x10) { h('c410'); return yes(); }   // untested
    save(R, E - 0x14, 'ebx');
    c.esp = u32(E - 0x18);
    const A1 = u32(E + 4), A2 = u32(E + 8);
    let boss = r.ebx = c.A(0x00753030, T);
    m.w32(A1, boss);
    let look = boss === 0;
    if (boss !== 0 && c.x(vb(m, boss, 4), 0x140) !== 0) {
      h('c440');   // untested
      if (c.a(0x0075ee80, vb(m, p, 8)) !== 0) return yes();
      look = true;
    }
    if (look) {
      h('c457');   // untested
      if (c.A(0x004027f0, T) === 0) return no0();
      boss = c.A(0x0074f6c0, c.A(0x004027f0, T));
      m.w32(A1, boss);
      if (boss === 0) {
        h('c47c');   // untested
        if (c.a(0x00756be0, T) === 0) return no0();
        const N = c.A(0x004027f0, T);
        if (m.u8(u32(N + 0x74)) === 0) return no0();
        boss = c.X(u32(c.A(0x004027f0, T) + 0x6c), 0x24, 0);
        m.w32(A1, boss);
        if (boss === 0) return no0();
      }
      r.ebx = boss;
    }
    const level = k => c.A(0x00678810, c.under([k, 0], () => c.A(0x004027f0, T)), k, 0);
    const l6 = level(6);
    r.edi = l6;
    const l4 = level(4);
    m.w32(A2, l4);
    const worth = (flags, lim) => {
      const a = [boss, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const N = c.under(a, () => c.A(0x004027f0, T));
      return (c.A(0x006861d0, p, 0, flags, N, ...a) | 0) >= (lim | 0);
    };
    if (i8(c.x(B(), 0x28, 0)) <= 0x11) {
      if (worth(0x5902, l6)) { h('c52f'); m.w8(why, 1); return lo(why, 1); }
    } else if (worth(0x5982, l4)) { h('c55c'); m.w8(why, 1); return yes(); }   // untested
    // his seasons with this club
    const M = r.edi = c.A(0x007caf70, null);
    m.w32(A2, 0);
    const P0 = c.under([1, 0], () => c.A(0x007ce5c0, B()));
    const L = r.edi = c.A(0x007cca30, M, P0, 1, 0);
    if (L !== 0) {
      const n = m.i16(L);
      m.w32(u32(L + 0xc), m.u32(u32(L + 4)));
      if (n > 0) {
        m.w32(u32(E - 8), n);
        do {
          const e = m.u32(u32(L + 0xc));
          if (e !== 0) {
            const x = r.ebx = m.u32(e);
            m.w32(u32(L + 0xc), m.u32(u32(e + 4)));
            if (x !== 0) {
              const k = m.u32(u32(x + 8));
              m.w32(u32(E - 4), k);
              if (k !== 0 && c.A(0x0074d2e0, k) !== 0 && c.A(0x0074d2e0, m.u32(u32(E - 4))) === T)
                m.w32(A2, m.u32(A2) + c.A(0x007c7d50, u32(x + 0x144), 0));
            }
            r.ebx = m.u32(A1);
          }
          m.w32(u32(E - 8), m.u32(u32(E - 8)) - 1);
        } while (m.u32(u32(E - 8)) !== 0);
      }
      c.A(0x004ca380, L);
      c.A(DELETE, null, L);
      if (m.i16(A2) >= 5) { h('c61f'); m.w8(why, 2); return lo(why, 1); }   // untested
    }
    m.w8(A1, 7);
    if (c.x(B(), 0x28, 0) === 0x11) m.w8(A1, 5);
    // four looks at his marks, each skipped by a draw
    const draw = n => c.A(0x00982790, RNG, u32(n)) === 0;
    const low = slot => i8(c.x(B(), slot)) <= m.i8(A1);
    if (draw(i8(c.x(boss, 0x64))) && low(0x17c)) { h('c686'); m.w8(why, 3); return no0(); }   // untested
    if (draw(i8(c.x(boss, 0x64))) && low(0x174)) { h('c6cc'); m.w8(why, 4); return no0(); }   // untested
    if (draw(0x15 - i8(c.x(boss, 0x30))) && low(0x17c)) { h('c719'); m.w8(why, 5); return lo(why, 0); }
    if (draw(0x15 - i8(c.x(boss, 0x30))) && low(0x174)) { h('c76e'); m.w8(why, 6); return lo(why, 0); }   // untested
    h('c68d');
    return no0();
  });

  // ---- what 005df060 calls next -----------------------------------------------

  // 0075b9b0 (thiscall on a team object): a limit of months, by its number
  def(0x0075b9b0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const v = m.u8(u32(t + 0xbe));
    if (v !== 0) { h('b9d5'); return lo(eaxIn(R), v); }
    const k = caller(R, E, regs(R, {})).X(t, 8);
    if (k === 0x87) { h('b9d3'); return lo(k, 0x64); }
    return u32(2 * lo(k, k !== 0x31d ? 1 : 0) + 3);
  });

  // 005d9250 (thiscall; a contract or 0, ret 4): the manager's date entry of
  // a person, or 0
  // (untested: no recorded step calls it)
  def(0x005d9250, 1, 'u32', (R, t, con) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con);
    if (con === 0) return 0;                                            // untested
    save(R, E, 'ebx', 'esi', 'edi');
    const who = m.u32(u32(vb(m, con, 4) + 8));
    const r = regs(R, { ebx: who });
    const c = caller(R, E - 0xc, r);
    let i = r.esi = i32(m.u32(u32(t + 0x10)) - 1);
    if (i > -1) r.edi = u32(t + 8);
    for (; i > -1; i--) {
      r.esi = u32(i);
      if (m.u32(c.X(u32(t + 8), 0x24, i)) === who) { h('928e'); return c.X(u32(t + 8), 0x24, i); }   // untested
    }
    return 0;
  });

  // (untested: no recorded step calls it)
  def(0x005daba0, 1, 'u32', (R, t, con) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con);
    const r = regs(R, {});
    r.eax = m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, E, 0x00a62239);
    try {
      save(R, E - 0x20, 'ebx', 'ebp');
      m.w32(u32(E - 0x1c), t);
      m.w32(u32(E - 0x18), 0);
      m.w8(u32(E - 0x1d), 0);
      const L = con === 0 ? 0 : u32(con + 0x54);
      if (L === 0 || m.u8(L) === 0) return r.eax;
      h('abe7');   // untested
      r.eax = m.u32(u32(L + 4));
      m.w32(u32(L + 0xc), r.eax);
      save(R, E - 0x28, 'esi');
      r.ebx = 0; r.ebp = L;
      const c = caller(R, E - 0x2c, r);
      for (;;) {
        const e = r.eax = m.u32(u32(L + 0xc));
        if (e === 0) break;
        const o = r.esi = m.u32(e);
        m.w32(u32(L + 0xc), m.u32(u32(e + 4)));
        if (o === 0) break;
        const x = m.u32(u32(o + 4));
        let later = false;
        if (x !== 0) {
          const y = c.A(0x004c4610, x, u32(E - 0x14));
          r.ebx = 1;
          m.w32(u32(E - 4), 0);
          m.w32(u32(E - 0x18), 1);
          const z = c.A(0x009761a0, y, 0xe);
          const yy = m.u16(u32(z + 6)), now = m.u16(YEAR);
          if (yy === now) r.eax = lo16(z, m.u16(u32(z + 4)));
          later = yy > now || (yy === now && m.i16(u32(z + 4)) > m.i16(NOW));
        }
        r.eax = lo(r.eax, later ? 1 : 0);
        m.w32(u32(E - 4), 0xffffffff);
        if (r.ebx & 1) { r.ebx = 0; m.w32(u32(E - 0x14), DATE_VT); }
        if (later) { h('ac78'); return r.eax; }   // untested
        if (m.u8(u32(o + 8)) !== 1) continue;
        const k = r.eax = m.u32(u32(o + 0xc));
        if ((k | 0) <= -1) continue;
        const M = c.under([k], () => c.A(0x006c2d60, null));
        const f = c.A(0x006c3330, M, k);
        if (f === 0) continue;
        if (c.a(0x00719d10, f) !== 0) continue;
        h('acb4');   // untested
        m.w8(u32(E - 0x1d), 1);
      }
      r.eax = lo(r.eax, m.u8(u32(E - 0x1d)));
      if (m.u8(u32(E - 0x1d)) !== 0 && c.A(0x005d9250, t, con) === 0) c.A(0x005da7f0, m.u32(u32(E - 0x1c)), con, 0);
      return r.eax;
    } finally { done(); }
  });

  // 00555c30 (thiscall on the message; a contract, a club, a dword; ret
  // 0xc): what it is about
  // (untested: no recorded step calls it)
  def(0x00555c30, 3, 'u32', (R, t, con, club, v) => {
    const m = R.m, E = R.sp;
    t = u32(t); con = u32(con); club = u32(club);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: con });
    const c = caller(R, E - 8, r);
    m.w32(u32(t + 0x20), c.A(0x007ce5c0, vb(m, con, 4)));
    r.eax = club;
    m.w32(u32(t + 0x24), team0(c, club, 0x24));
    const x = c.A(0x00723c90, vb(m, con, 4));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w32(u32(t + 0x28), x);
    m.w32(u32(t + 0x2c), v);
    m.w8(u32(t + 0x1c), 0xff);
    m.w8(u32(t + 0x1d), 2);
    return x;
  });

  def(0x005d9890, 2, 'u32', (R, t, con, o) => {
    const m = R.m, E = R.sp;
    con = u32(con); o = u32(o);
    const r = regs(R, {});
    r.eax = m.segments.some(g => g.base === TEB) ? m.u32(TEB) : 0;
    const done = seh(R, E, 0x00a62128);
    save(R, E - 0x4c, 'edi');
    r.edi = o;
    const c = caller(R, E - 0x50, r);
    const B = () => vb(m, con, 4), push = n => { save(R, c.esp, n); c.esp = u32(c.esp - 4); };
    const part = a => c.A(PART, null, m.u8(a));
    const body = () => {
      if (o === 0) return;
      r.eax = m.u32(u32(o + 8));
      if (r.eax === 0) { h('98ba'); return; }   // untested
      const end = u32(E - 0x44), now = u32(E - 0x4c);
      c.A(0x00547b90, o, end);
      const day = m.u16(NOW), year = m.u16(YEAR);
      m.w32(u32(E - 4), 0);
      m.w32(now, DATE_VT);
      m.w16(u32(now + 4), day);
      m.w16(u32(now + 6), year);
      m.w8(u32(E - 4), 1);
      const ye = m.u16(u32(end + 6));
      if (!(ye > year || (ye === year && m.i16(u32(end + 4)) > i16(day)))) {
        h('9910');   // untested
        c.A(0x006c49a0, part(P_TRANSFER), con, o, 1, 0, 1);
        return;
      }
      if (c.A(0x00975770, end, now) !== 0xa) return;
      push('esi');   // untested
      r.esi = con;
      if (c.X(B(), 0x90) === 0 || c.a(0x0074ecf0, c.under([0], () => c.X(B(), 0x90)), 0) === 0) {
        h('9ad4');   // untested
        if (c.x(o, 0x1c) !== 1) return;
        r.eax = m.u32(u32(o + 0x38));
        if (i32(r.eax) <= 0) return;
        h('9ae6');   // untested
        c.A(0x006d80d0, part(P_TRANSFER), con, o);
        return;
      }
      h('99a3');   // untested
      if (c.x(o, 0x1c) !== 1) return;
      if (c.A(0x00723c90, B()) === 0) return;
      if (m.u32(u32(c.A(0x00723c90, B()) + 0x1c)) === 0) return;
      push('ebx');   // untested
      const T = r.ebx = m.u32(u32(c.A(0x00723c90, B()) + 0x1c));
      if (T === 0) return;
      const chief = () => c.A(0x0074f5b0, c.under([1], () => c.X(B(), 0x90)), 1);
      if (chief() === 0) return;
      if (c.A(0x00722090, vb(m, chief(), 4)) === 0) return;
      h('9a53');   // untested
      const M = u32(c.esp + 0x1c);
      c.A(0x005d84e0, M);
      r.eax = m.u32(u32(o + 0x38));
      m.w8(u32(E - 4), 2);
      c.A(0x00555c30, M, con, T, r.eax);
      const P0 = r.edi = part(P_MSG);
      const human = c.A(0x00722090, vb(m, chief(), 4));
      c.A(0x0064f8d0, P0, M, human, 0xa, 0);
    };
    try { body(); return r.eax; } finally { done(); }
  });

  // ---- 007cca30: a person's seasons -------------------------------------------

  // a record (0x184 bytes): +4 the year, +8 the club, +0xc its nation,
  // +0x10 a dword (-1), +0x14 a byte, +0x18 six counts of 0x3c bytes (28
  // words from +4 on), +0x180 a word

  // 007c9740 (thiscall): the counts empty
  def(0x007c9740, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c25594);
    for (let k = 4; k <= 0x38; k += 4) m.w32(u32(t + k), 0);
    return t;
  });
  // 007c7c90 (thiscall): cleared; 007c8890 (thiscall; another, ret 4):
  // copied
  def(0x007c7c90, 0, 'u32', (R, t) => {
    t = u32(t);
    for (let k = 4; k <= 0x38; k += 4) R.m.w32(u32(t + k), 0);
    return u32(t + 4);
  });
  def(0x007c8890, 1, 'u32', (R, t, from) => {
    const m = R.m;
    t = u32(t); from = u32(from);
    save(R, R.sp, 'esi', 'edi');
    for (let k = 4; k < 0x3c; k += 2) m.w16(u32(t + k), m.u16(u32(from + k)));
    return t;
  });

  // the six counts made (00a400ac; the constructor 007c9740)
  const COUNTS = [0x3c, 6, 0x007c9740, 0x0081afc0];
  // 007ca6c0 (thiscall): an empty record
  def(0x007ca6c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7a5b8);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'ebx', 'esi');
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00c255c4);
      caller(R, E - 0x18, regs(R, { ebx: 0, esi: t })).A(0x00a400ac, null, u32(t + 0x18), ...COUNTS);
      m.w32(u32(t + 8), 0);
      m.w32(u32(t + 0xc), 0);
      m.w8(u32(t + 0x14), 0);
      m.w16(u32(t + 0x180), 0);
      m.w16(u32(t + 4), 0xffff);
      m.w32(u32(t + 0x10), 0xffffffff);
      return t;
    } finally { done(); }
  });
  // 007ca460 (thiscall; an entry of the index, ret 4): a record from it
  def(0x007ca460, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a7a5b8);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi');
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00c255c4);
      caller(R, E - 0x14, regs(R, { esi: t })).A(0x00a400ac, null, u32(t + 0x18), ...COUNTS);
      const b = k => m.u8(u32(x + k));
      m.w16(u32(t + 4), m.u16(u32(x + 0x14)));
      m.w32(u32(t + 8), m.u32(u32(x + 0x18)));
      m.w32(u32(t + 0xc), 0);
      m.w32(u32(t + 0x10), 0xffffffff);
      m.w8(u32(t + 0x14), b(0x1c) !== 0 ? 1 : 0);
      m.w16(u32(t + 0x148), b(0x1d));
      m.w16(u32(t + 0x14c), b(0x1e));
      m.w16(u32(t + 0x58), b(0x1d));
      m.w16(u32(t + 0x5c), b(0x1e));
      return t;
    } finally { done(); }
  });
  // 004c18e0 (thiscall): the destructor; 007ca510 (ret 4): freed too
  def(0x004c18e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a4f788);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi');
      m.w32(u32(E - 4), 0);
      const r = regs(R, { esi: t });
      caller(R, E - 0x14, r).A(0x00a3ffce, null, u32(t + 0x18), 0x3c, 6, 0x0081afc0);
      m.w32(t, 0x00ab534c);
      return r.eax;
    } finally { done(); }
  });
  // 0072cc10 (thiscall, ret 4): an index entry's destructor, given back to
  // its pool
  const deleting = (addr, dtor, free) => def(addr, 1, 'u32', (R, t, f) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(dtor, t);
    if ((f & 1) !== 0) free(c, t);
    return t;
  });
  deleting(0x007ca510, 0x004c18e0, (c, t) => c.A(DELETE, null, t));
  deleting(0x0072cc10, 0x0072cc70, (c, t) => c.A(0x0071d2d0, null, t, 0x20));

  // 007c89f0 (thiscall; another record, ret 4): copied
  def(0x007c89f0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    const w16 = k => m.w16(u32(t + k), m.u16(u32(x + k))), w32 = k => m.w32(u32(t + k), m.u32(u32(x + k)));
    w16(4); w32(8); w32(0xc); w32(0x10); w16(0x180);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    m.w8(u32(t + 0x14), m.u8(u32(x + 0x14)));
    for (let i = 0; i < 6; i++) for (let k = 0; k < 0x38; k += 2) w16(0x1c + 0x3c * i + k);
    m.w32(u32(E + 4), 0);                                // the counter is in the argument's slot
    return t;
  });

  // 007cb3c0, 00735060 (thiscall on a node; an object, a byte; ret 8): the
  // node holds the object, or a copy of it. 007cb950, 0073b4d0 (thiscall on
  // a list, the same arguments): a new node at the end; eax the object
  def(0x007cb3c0, 2, 'u32', (R, t, o, copy) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a7a69b);
    try {
      save(R, E - 0xc, 'esi');
      m.w32(u32(t + 8), 0);
      m.w32(u32(t + 4), 0);
      if ((copy & 0xff) === 0) { m.w32(t, o); return t; }
      const c = caller(R, E - 0x10, regs(R, { esi: t }));
      const p = c.A(NEW, null, 0x184);
      m.w32(u32(E + 8), p);
      m.w32(u32(E - 4), 0);
      const q = p !== 0 ? c.A(0x007ca6c0, p) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      m.w32(t, q);
      if (q !== 0) c.A(0x007c89f0, q, o);
      return t;
    } finally { done(); }
  });
  def(0x00735060, 2, 'u32', (R, t, o, copy) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi');
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 4), 0);
    if ((copy & 0xff) === 0) { m.w32(t, o); return t; }
    h('735079');                                                        // untested
    const p = caller(R, E - 4, regs(R, { esi: t })).A(0x0071d440, null, 0x20);
    if (p !== 0) { m.w32(u32(p + 0xc), 0x00ab534c); m.w32(p, 0x00c0c55c); m.w32(u32(p + 0xc), 0x00c0c54c); }
    m.w32(t, p);
    if (p === 0) return t;
    for (const k of [4, 8, 0x10, 0x18]) m.w32(u32(p + k), m.u32(u32(o + k)));
    m.w16(u32(p + 0x14), m.u16(u32(o + 0x14)));
    for (const k of [0x1c, 0x1d, 0x1e]) m.w8(u32(p + k), m.u8(u32(o + k)));
    return t;
  });
  const append = (addr, handler, node) => def(addr, 2, 'u32', (R, L, o, copy) => {
    const m = R.m, E = R.sp;
    L = u32(L);
    const done = seh(R, E, handler);
    try {
      save(R, E - 0x10, 'esi');
      const c = caller(R, E - 0x14, regs(R, { esi: L }));
      const some_ = m.u16(L) !== 0;
      const p = c.A(NEW, null, 0xc);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), some_ ? 1 : 0);
      let n = p !== 0 ? c.A(node, p, o, copy) : 0;
      if (!some_) {
        m.w32(u32(L + 4), n);
        if (n === 0) return 0;                                          // untested
      } else {
        m.w32(u32(m.u32(u32(L + 8)) + 4), n);
        const last = m.u32(u32(L + 8));
        if (n === 0) return 0;                                          // untested
        m.w32(u32(n + 8), last);
        n = m.u32(u32(m.u32(u32(L + 8)) + 4));
      }
      m.w16(L, m.u16(L) + 1);
      m.w32(u32(L + 8), n);
      return m.u32(n);
    } finally { done(); }
  });
  append(0x007cb950, 0x00a7a726, 0x007cb3c0);
  append(0x0073b4d0, 0x00a74406, 0x00735060);
  append(0x00656d60, 0x00a69cc6, 0x00655840);

  // 005d2fa0 (thiscall on a list; another, ret 4): the other's nodes put at
  // its end
  def(0x005d2fa0, 1, 'u32', (R, L, o) => {
    const m = R.m, E = R.sp;
    L = u32(L); o = u32(o);
    const n = m.u16(o);
    if (n === 0) { h('2ff3'); return lo(o, 1); }                        // untested
    m.w16(L, m.u16(L) + n);
    const last = m.u32(u32(L + 8)), first = m.u32(u32(o + 4));
    if (last !== 0) {
      save(R, E, 'esi');
      m.w32(u32(last + 4), first);
      const x = m.u32(u32(m.u32(u32(L + 8)) + 4));
      if (x !== 0) m.w32(u32(x + 8), last);
    } else { h('2fcd'); m.w32(u32(L + 4), first); }
    m.w32(u32(L + 8), m.u32(u32(o + 8)));
    m.w32(u32(o + 0xc), 0);
    m.w32(u32(o + 8), 0);
    m.w32(u32(o + 4), 0);
    m.w16(o, 0);
    return lo(o, 1);
  });

  // 007c8b30 (vf 8 of a record; a stream, ret 4), al: read
  def(0x007c8b30, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    m.w16(u32(t + 4), 0xffff);
    m.w32(u32(t + 8), 0);
    m.w32(u32(t + 0xc), 0);
    m.w32(u32(t + 0x10), 0xffffffff);
    m.w8(u32(t + 0x14), 0);
    m.w16(u32(t + 0x180), 0);
    const r = regs(R, { ebx: u32(t + 8), ebp: u32(t + 0xc), esi: t, edi: u32(t + 4) });
    const c = caller(R, E - 0x10, r);
    const no0 = () => lo(r.eax, 0), DB = 0x00d54ec8;
    if (c.a(0x009741e0, F, u32(t + 0x180)) === 0) return no0();
    r.edi = F;
    if (c.a(0x009741e0, F, u32(t + 4)) === 0 || c.a(0x0073bf10, DB, u32(t + 8), F) === 0 || c.a(0x0073bbe0, DB, u32(t + 0xc), F) === 0 ||
        c.a(0x00974210, F, u32(t + 0x10)) === 0 || c.a(0x009741a0, F, u32(t + 0x14)) === 0) return no0();
    for (let i = 0; i < 6; i++) {
      r.ebx = i;
      r.esi = u32(t + 0x18 + 0x3c * i);
      if (c.x(r.esi, 8, F) === 0) return no0();
    }
    return lo(r.eax, 1);
  });
  // 0079cdd0 (vf 8 of an index entry's base at +0xc; a stream, ret 4)
  def(0x0079cdd0, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: F });
    const c = caller(R, E - 8, r);
    c.A(0x009741b0, F, u32(t + 8));
    for (const k of [0x10, 0x11, 0x12]) c.A(0x009741a0, F, u32(t + k));
    c.A(0x00974210, F, u32(E + 4));
    m.w32(u32(t + 0xc), c.A(0x0044de60, m.u32(0x00d54f2c), m.u32(u32(E + 4))));
    return lo(r.eax, 1);
  });

  // 0044de60 (thiscall on a table's holder; a number, ret 4): the club with
  // it, or 0 (a key object is built for the search)
  def(0x0044de60, 1, 'u32', (R, t, id) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a453a0);
    try {
      save(R, E - 0x68, 'esi', 'edi');
      const S = u32(E - 0x70), l = k => u32(S + k), KEY = l(0xc);
      const r = regs(R, { edi: t });
      const c = caller(R, S, r);
      c.A(0x0044bab0, KEY);
      m.w32(u32(E - 4), 0);
      c.A(0x00401680, l(0x34), 1);
      m.w8(u32(E - 4), 1);
      if (c.A(0x00a40114, null, KEY, 0, 0x00d0b604, 0x00d0b6d4, 0) !== 0) no(0x0044debf);
      r.esi = 0x0071d170;
      m.w32(l(8), KEY);
      m.w32(l(0x10), id);
      const T = m.u32(t), data = m.u32(u32(T + 4));
      const e = data === 0 ? 0 : c.A(0x00a400a6, null, l(8), data, m.u32(u32(T + 8)), 4, 0x0071d170);
      if (e === 0) h('df9d');
      const x = r.esi = e === 0 ? r.esi : m.u32(e);
      const d = () => m.u32(u32(m.u32(l(0x38)) + 4));
      m.w32(l(0x34), 0x00ab586c);
      m.w32(l(0x38 + d()), 0x00ab5674);
      m.w32(l(0x44 + d()), 0x00ab5660);
      m.w32(l(0x34 + d()), u32(d() - 8));
      m.w32(l(0x5c), 0x00ab544c);
      m.w32(l(0x50), 0x00ab53dc);
      m.w32(u32(E - 4), e === 0 ? 3 : 2);
      c.A(0x0097acb0, l(0x1c));
      return e === 0 ? 0 : x;
    } finally { done(); }
  });

  // 007cc550, 00761ef0 (thiscall on a store of two files; a place in the
  // index or -1, ret 4): the list of the records it names, or 0. The index
  // has the first and the last record's place of each entry; a record ends
  // with the place of the next
  const reader = (addr, handler, own) => def(addr, 1, 'u32', (R, t, idx) => {
    const m = R.m, E = R.sp;
    t = u32(t); idx = u32(idx);
    const S = u32(E - 0x8a8), l = k => u32(S + k);
    const done = seh(R, E, handler);
    const state = (v, whole) => (whole ? m.w32(l(0x8a4), v) : m.w8(l(0x8a4), v));
    const F1 = l(0x460), F2 = l(0x24), KEY = l(0x10), id = (addr & 0xffff).toString(16);
    save(R, E - 0x898, 'ebx', 'ebp', 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, S, r);
    save(R, E - 0x8a4, 'edi');
    const fail = () => {
      h(id + ':fail');                                                  // untested
      m.w32(KEY, 0x00ab534c);
      state(0);
      c.A(0x00401170, F2);
      state(0xffffffff, true);
      c.A(0x00401170, F1);
      return 0;
    };
    // a file opened: its type copied under the arguments
    const FT = u32(S - 0x1c);
    const open = (F, name) => {
      m.w32(u32(S - 0x20), name);
      m.w32(u32(S - 0x24), t);
      const s = R.sp;
      R.sp = u32(S - 0x28);
      try { return (r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, F, t, name, FT, 3, 1, 0)))) & 0xff; } finally { R.sp = s; }
    };
    const flags = () => { m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 3); };
    try {
      c.A(0x00401110, F1);
      r.ebx = 0;
      state(0, true);
      c.A(0x00401110, F2);
      own.start(r, idx);
      m.w32(KEY, 0x00becc2c);
      m.w32(l(0x14), 0xffffffff);
      m.w32(l(0x18), 0xffffffff);
      state(2);
      if (idx === 0xffffffff) {
        h(id + ':none');
        r.esi = 0x00ab5384;
        m.w32(KEY, 0x00ab534c);
        m.w32(F2, 0x00ab5384);
        state(3);
        c.A(0x00975390, F2);
        m.w32(F2, 0x00ab535c);
        m.w32(F1, 0x00ab5384);
        state(4, true);
        c.A(0x00975390, F1);
        return 0;
      }
      own.open(r);
      flags();
      m.w32(FT, 0x00ab60ac);
      m.w32(u32(FT + 4), m.u32(u32(t + 0x88)));
      m.w32(u32(FT + 8), m.u32(u32(t + 0x8c)));
      m.w32(l(0x20), FT);
      m.w16(u32(FT + 0xc), m.u16(u32(t + 0x90)));
      if (open(F1, u32(t + 0xc)) === 0) return fail();
      if (c.a(0x00975440, F1, u32(8 * idx)) === 0) return fail();
      if (c.x(KEY, 8, F1) === 0) return fail();
      c.A(0x00975390, F1);
      if (m.u32(l(0x18)) === 0xffffffff) return fail();
      const L = r.edi = c.A(NEW, null, 0x10);
      if (L === 0) return fail();
      flags();
      m.w32(l(0x20), FT);
      m.w32(u32(L + 4), 0);
      m.w32(u32(L + 8), 0);
      m.w32(u32(L + 0xc), 0);
      m.w16(L, 0);
      const e0 = c.esp;
      c.esp = FT;
      c.A(0x004350e0, FT, u32(t + 0x84));
      c.esp = e0;
      if (open(F2, u32(t + 0x48)) === 0) {
        c.A(0x004ca380, L);
        c.A(DELETE, null, L);
        return fail();
      }
      if (c.a(0x00975440, F2, m.u32(l(0x14))) === 0) return fail();
      const AT = l(0x1c);
      for (let k = 5; ; k = 6) {
        const o = own.make(c, k, state, l, F2);
        if (o === 0) return fail();
        c.A(own.append, L, o, 0);
        const last = m.u32(l(0x18));
        if (k === 6 && m.u32(AT) === last) break;
        if (c.a(0x00974210, F2, AT) === 0) return fail();
        if (k === 5 && m.u32(l(0x14)) === last) break;
        if (m.u32(AT) === 0xffffffff) { h(id + ':end'); break; }        // untested
        h(id + ':next');
        if (c.a(0x00975440, F2, m.u32(AT)) === 0) return fail();
      }
      c.A(0x00975390, F2);
      m.w32(KEY, 0x00ab534c);
      state(0);
      c.A(0x00401170, F2);
      state(0xffffffff, true);
      c.A(0x00401170, F1);
      return L;
    } finally { done(); }
  });
  reader(0x007cc550, 0x00a7a833, {
    start: (r, idx) => { r.ebp = 0xffffffff; r.edi = idx; },
    open: () => {},
    append: 0x007cb950,
    make: (c, k, state, l, F) => {
      const p = c.A(NEW, null, 0x184);
      c.m.w32(l(0x20), p);
      state(k);
      const o = c.r.esi = p !== 0 ? c.A(0x007ca6c0, p) : 0;
      state(2);
      return o !== 0 && c.x(o, 8, F) !== 0 ? o : 0;
    },
  });
  reader(0x00761ef0, 0x00a768a7, {
    start: r => { r.edi = 0xffffffff; },
    open: r => { r.ebp = 0x00ab534c; },
    append: 0x0073b4d0,
    make: (c, k, state, l, F) => {
      const p = c.r.esi = c.A(0x0071d440, null, 0x20), m = c.m;
      if (p === 0) return 0;
      m.w32(u32(p + 0xc), 0x00ab534c);
      m.w32(p, 0x00c0c55c);
      m.w32(u32(p + 0xc), 0x00c0c54c);
      return c.x(u32(p + 0xc), 8, F) !== 0 ? p : 0;
    },
  });
  // 00657430 (thiscall on the news kept of the people): the same of its
  // records (0x34 bytes), 00656d60 its append with the entry 00655840   // untested
  reader(0x00657430, 0x00a69d83, {
    start: (r, idx) => { r.ebp = 0xffffffff; r.edi = idx; },
    open: () => {},
    append: 0x00656d60,
    make: (c, k, state, l, F) => {
      const p = c.A(NEW, null, 0x34);
      c.m.w32(l(0x20), p);
      state(k);
      const o = c.r.esi = p !== 0 ? c.A(0x00654280, p) : 0;
      state(2);
      return o !== 0 && c.x(o, 8, F) !== 0 ? o : 0;
    },
  });
  def(0x00655840, 2, 'u32', (R, t, o, copy) => {                             // untested
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a69b1b);
    try {
      save(R, E - 0xc, 'esi');
      m.w32(u32(t + 8), 0);
      m.w32(u32(t + 4), 0);
      if ((copy & 0xff) === 0) { m.w32(t, o); return t; }
      const c = caller(R, E - 0x10, regs(R, { esi: t }));
      const p = c.A(NEW, null, 0x34);
      m.w32(u32(E + 8), p);
      m.w32(u32(E - 4), 0);
      const q = p !== 0 ? c.A(0x00654280, p) : 0;
      m.w32(t, q);
      if (q === 0) return t;
      for (const k of [8, 0xa]) m.w16(u32(q + k), m.u16(u32(o + k)));
      for (const k of [0xc, 0x10]) m.w8(u32(q + k), m.u8(u32(o + k)));
      for (let k = 0x14; k <= 0x30; k += 4) m.w32(u32(q + k), m.u32(u32(o + k)));
      return t;
    } finally { done(); }
  });
  // 00762310 (thiscall on a person's base): his list in the second store
  def(0x00762310, 0, 'u32', (R, t) => {
    const m = R.m;
    return caller(R, R.sp, regs(R, {})).A(0x00761ef0, m.u32(0x00d54f54), m.u32(u32(u32(t) + 0xac)));
  });

  // 007cca30 (thiscall; a person's base, a byte: this season too, the
  // address of a word or 0 for the first store's number; ret 0xc): the list
  // of his seasons, or 0
  def(0x007cca30, 3, 'u32', (R, t, p, now, pn) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); pn = u32(pn);
    const done = seh(R, E, 0x00a7a876);
    try {
      save(R, E - 0x18, 'ebp', 'esi', 'edi');
      const LAST = u32(E - 0x18), AL = u32(E + 4), AN = u32(E + 8), state = v => m.w32(u32(E - 4), v);
      const r = regs(R, { ebp: 0, edi: pn, esi: p });
      const c = caller(R, E - 0x24, r);
      m.w32(u32(E - 0x14), t);
      m.w32(LAST, 0);
      if (pn !== 0) { h('ca5d'); m.w16(pn, 0); }                        // untested
      let q = 0;
      if (p !== 0 && c.x(p, 0x138) !== 0) q = r.esi = c.A(0x00722050, p);
      if (q === 0) { h('ca83'); return 0; }                             // untested
      save(R, E - 0x24, 'ebx');
      c.esp = u32(E - 0x28);
      const L = r.ebx = c.A(NEW, null, 0x10);
      m.w32(AL, L);
      if (L === 0) return 0;                                            // untested
      m.w32(u32(L + 4), 0);
      m.w32(u32(L + 8), 0);
      m.w32(u32(L + 0xc), 0);
      m.w16(L, 0);
      const H = r.ebp = c.A(0x00762310, vb(m, q, 8));
      if (H !== 0) {
        h('cad7');
        m.w32(u32(H + 0xc), m.u32(u32(H + 4)));
        for (;;) {
          const e = m.u32(u32(H + 0xc));
          if (e === 0) break;
          const x = m.u32(e);
          m.w32(u32(H + 0xc), m.u32(u32(e + 4)));
          if (x === 0) break;
          r.ebx = x;
          const n = c.A(NEW, null, 0x184);
          m.w32(u32(E - 0x10), n);
          r.edi = 0;
          state(0);
          const o = r.edi = n !== 0 ? c.A(0x007ca460, n, x) : 0;
          state(0xffffffff);
          if (o === 0) return 0;                                        // untested
          c.A(0x007cb950, m.u32(AL), o, 0);
          const prev = m.u32(LAST);
          if (prev !== 0) { h('cb3c'); m.w8(u32(prev + 0x14), m.u8(u32(x + 0x1c)) !== 0 ? 1 : 0); m.w8(u32(o + 0x14), 0); }
          r.ebx = m.u32(AL);
          m.w32(LAST, o);
          r.edi = pn;
        }
        r.ebx = L;
        c.A(0x004ca380, H);
        c.A(DELETE, null, H);
      }
      if (pn !== 0) m.w16(pn, m.u16(L));
      const K = r.ebp = c.A(0x007cb1f0, q);
      if (K === 0) { h('cb99'); return L; }                             // untested
      const G = r.edi = c.A(0x007cc550, m.u32(u32(m.u32(u32(E - 0x14)) + 4)), m.u32(u32(K + 8)));
      if (G !== 0) {
        h('cbb5');
        c.A(0x005d2fa0, L, G);
        c.A(0x004ca380, G);
        c.A(DELETE, null, G);
      }
      const B = () => vb(m, q, 4), club = () => c.X(B(), 0x90), nat = () => c.A(0x0074d2f0, club());
      const year = () => c.X(nat(), 0x20, 1);
      if ((m.u8(AN)) !== 0 && club() !== 0 && c.X(B(), 0x98) !== 0 && nat() !== 0 && year() !== 0) {
        h('cc60');
        const n = c.A(NEW, null, 0x184);
        m.w32(AN, n);
        state(1);
        const o = r.edi = n !== 0 ? c.A(0x007ca6c0, n) : 0;
        r.ebx = 0xffffffff;
        state(0xffffffff);
        m.w16(u32(o + 4), m.u16(u32(year() + 0x3c)));
        let nation;
        if (c.x(club(), 0x18) !== 0) {
          h('ccdc');   // untested
          m.w32(u32(o + 8), club());
          nation = m.u32(u32(club() + 0x30));
        } else {
          h('cd0c');
          m.w32(u32(o + 8), c.A(0x004027f0, c.X(B(), 0x98)));
          nation = c.X(c.X(B(), 0x98), 0x34);
        }
        m.w32(u32(o + 0x10), 0xffffffff);
        m.w32(u32(o + 0xc), nation);
        m.w8(u32(o + 0x14), 0);
        r.ebx = u32(o + 0x18);
        r.ebp = u32(K + 0xc);
        m.w32(AN, 6);
        do {
          const x = r.eax = m.u32(r.ebp);
          if (x !== 0) c.A(0x007c8890, r.ebx, x); else c.A(0x007c7c90, r.ebx);
          r.ebp = u32(r.ebp + 4);
          r.ebx = u32(r.ebx + 0x3c);
          m.w32(AN, m.u32(AN) - 1);
        } while (m.u32(AN) !== 0);
        if (c.x(q, 0x68) !== 0) {
          h('cd96');
          const e = m.u32(u32(L + 8));
          m.w32(u32(L + 0xc), e);
          if (e !== 0 && m.u32(e) !== 0) m.w8(u32(m.u32(e) + 0x14), 1);
        }
        c.A(0x007cb950, L, o, 1);
        r.ebx = L;
      }
      // the byte and the dword of each go to the one after it
      m.w32(u32(L + 0xc), m.u32(u32(L + 8)));
      for (let next = 0; ;) {
        const e = m.u32(u32(L + 0xc));
        if (e === 0) break;
        const x = m.u32(e);
        m.w32(u32(L + 0xc), m.u32(u32(e + 8)));
        if (x === 0) break;
        if (next !== 0) {
          m.w8(u32(next + 0x14), m.u8(u32(x + 0x14)));
          m.w32(u32(next + 0x10), m.u32(u32(x + 0x10)));
          m.w8(u32(x + 0x14), 0);
          m.w32(u32(x + 0x10), 0xffffffff);
        }
        next = x;
      }
      return L;
    } finally { done(); }
  });

  // ---- small ones -------------------------------------------------------------

  // 00798400, 00798410: thunks from a base (its place 4 bytes before it) to
  // the person's functions 0075f6b0, 0075f730
  for (const [a, to] of [[0x00798400, 0x0075f6b0], [0x00798410, 0x0075f730]])
    def(a, 0, 'u32', (R, t) => { t = u32(t); return R.port(to)(R, u32(t - R.m.u32(u32(t - 4)) - 0x18)); });

  // ---- 0069ca50: a club's new contract for a person ---------------------------

  // (thiscall on the person's part at +0xb4 of a contract: vf 0x1d8 of a
  // base goes there; a club or 0 for his own, a loan's object or 0, a
  // factor (8 bytes), a byte 1 for one that must end a year on, a byte: he
  // must take it, a byte 1 or 2: of a youth player, a byte; ret 0x20) al:
  // offered. S below: his kind at the club, 1 (best) to 7
  def(0x0069ca50, 8, 'u32', (R, t, a1, loan, f0, f1, a5, a6, a7, a8) => {
    const m = R.m, E = R.sp, S = u32(E - 0x7c);
    t = u32(t); loan = u32(loan);
    const done = seh(R, E, 0x00a6b5be);
    const l = k => u32(S + k), d = k => m.u32(l(k)), w = (k, v) => m.w32(l(k), v), b = k => m.u8(l(k)), wb = (k, v) => m.w8(l(k), v);
    const state = v => w(0x78, v);
    save(R, E - 0x6c, 'ebp', 'esi');
    const con = u32(t - 0xb4), B = () => vb(m, con, 4);
    const r = regs(R, { ebp: t, esi: 0 });
    const c = caller(R, E - 0x78, r);
    const K = a => f64(m, a);
    const X16 = (o, s) => i16(c.X(o, s)), X8 = (o, s, ...a) => i8(c.x(o, s, ...a));
    const FACTOR = u32(E + 0xc), A6 = 0x94, AGE = 0x11, KIND = 0x14, OPEN = 0x12, VAL = 0x18, LIM = 0x24;
    // [S+at] * k, truncated
    const mul = (at_, k) => (r.eax = u32(ftol(m.i32(l(at_)) * k)));

    const body = () => {
      const fail = () => lo(r.eax, 0);
      w(0x30, 0);
      save(R, E - 0x74, 'edi');
      const n0 = m.u8(0x00d0d30f);
      w(0x3c, t);
      w(0x60, c.A(PART, null, n0));
      w(0x38, c.under([n0], () => c.A(PART, null, m.u8(P_310))));
      const q = c.A(0x00722050, B());
      let club = r.edi = m.u32(u32(E + 4));
      w(0x20, q);
      w(0x34, 0);
      wb(OPEN, 0);
      if (club === 0) {
        h('cac7');                                                      // untested
        club = r.edi = c.X(B(), 0x98);
        m.w32(u32(E + 4), club);
        if (club === 0) return fail();
      }
      r.eax = lo(r.eax, m.u8(u32(club + 0x60)));
      save(R, E - 0x78, 'ebx');
      c.esp = S;
      if (m.i8(u32(club + 0x60)) <= 0) return fail();
      const list = r.ebx = u32(club + 0x58);
      const team = () => (m.i8(u32(club + 0x60)) > 0 ? c.X(list, 0x24, 0) : 0);
      if (team() === 0) return fail();
      if ((r.eax = m.u32(u32(team() + 0x1c))) === 0) return fail();
      const T = r.esi = team();
      w(0x58, c.A(0x00756af0, club, 1));
      const k0 = r.edi = c.X(B(), 0xe4, team());
      if (k0 !== 0 && (c.x(k0, 0x1c) === 1 || c.x(k0, 0x1c) === 2)) { h('cba0'); return fail(); }   // untested
      r.edi = club;
      if (c.a(0x0074ecf0, team(), 0) !== 0) { h('cbdb'); return fail(); }   // untested
      const own = c.X(B(), 0x98);
      w(0x40, own);
      const money = r.eax = m.u32(u32(club + 0xd0));
      w(LIM, money);
      if (money === 0) return fail();
      if (c.a(0x005db040, null, c.A(0x007ce5c0, B())) !== 0) { h('cc34'); return fail(); }   // untested
      if (c.x(B(), 0x148) !== 0 || c.x(B(), 0x154) !== 0) { h('cc59'); return fail(); }   // untested
      const age = i8(c.x(B(), 0x28, 0));
      r.ebx = lo(list, age);
      wb(AGE, age);
      w(0x48, m.u32(B()));
      const o = c.X(B(), 0xe4, c.A(0x004027f0, club));
      r.ebp = o;
      w(0x28, o);
      if (o !== 0) { h('cce6'); w(0x34, m.u32(u32(o + 0x10))); }
      r.edi = q;
      if (q !== 0) {
        const e = c.A(0x0067b570, d(0x38), club, vb(m, q, 4), 0);
        if (e !== 0) { h('cd17'); wb(KIND, o !== 0 ? c.x(o, 0x20) : m.u8(u32(e + 0x26))); }
        else {
          if (c.a(0x00411dd0, q) === 0 && age > 0x20) { h('cd40'); return fail(); }   // untested
          if (age > 0x22) { h('cd49'); return fail(); }   // untested
          r.eax = u32(2 * lo(r.eax, age <= 0x17 ? 1 : 0) + 4);
          wb(KIND, r.eax);
        }
      } else { h('cd5f'); wb(KIND, 4); }

      const kind = () => m.i8(l(KIND));
      if (T !== 0 && q !== 0) {
        h('cd78');
        const level = n => c.A(0x00678810, T, n, 0);
        const L1 = level(1) | 0; w(0x50, L1);
        const L2 = level(2) | 0; w(0x38, L2);
        const L3 = level(3) | 0; w(0x4c, L3);
        const L4 = level(4) | 0; w(0x2c, L4);
        const L5 = level(5) | 0; w(0x48, L5);
        const L6 = level(6) | 0; w(0x18, L6);
        // what he is worth to the club now and in two later forms
        const worth = flags => {
          const g = c.A(0x0074f5b0, T, 1) !== 0 ? c.A(0x0074f5b0, T, 1) : c.A(0x00756af0, club, 1);
          r.ebx = q;
          return c.A(0x006861d0, q, 0, flags, T, g, 0, 0, 0, 0, 0, 0, 0, 0, 0) | 0;
        };
        let v1 = worth(0x1005c82); r.ebp = u32(v1);
        let v2 = worth(0x1005d02);
        if (v2 <= v1) { h('ce6a'); v2 = v1; }
        r.edi = u32(v2);
        let v3 = worth(0x1005d82);
        if (v3 <= v2) { h('ceb8'); v3 = v2; }
        r.esi = u32(v3);
        const up = c.a(0x00752d70, club, vb(m, q, 4));
        r.ebx = lo(q, up);
        const more = 20 * i8(up - c.a(0x00752dd0, club, vb(m, q, 4)));
        v1 = i32(v1 + more); v2 = i32(v2 + more); v3 = i32(v3 + more);
        r.ebp = u32(v1); r.edi = u32(v2); r.esi = u32(v3);
        const lim = r.eax = u32(Math.max(L2, 0x3a98));
        let k = kind();
        if (v1 > i32(lim) || v2 > i32(lim) || v3 > i32(lim)) { h('d030'); wb(OPEN, 1); }
        else {
          if (v2 < L5 && age < 0x14) { h('cf61'); k = 6; }
          else if (age < 0x18 && v3 < L4) {
            h('cf77');   // untested
            if (k < 4 || k > 7) k = v2 >= L5 ? 5 : v2 >= L6 ? 6 : k;
          } else if (v1 < L3) {
            h('cfd0');
            if (k >= 1 && k <= 3) k = age < 0x19 && v3 >= L3 ? 3 : 4;
          } else if (v1 < L2) {
            h('cffd');   // untested
            if (k === 1 || k === 2 || (age < 0x19 && v3 >= L3)) k = 3;
          } else if (v1 < L1 && k === 1) { h('d028'); k = 2; }   // untested
          wb(KIND, k);
        }
        r.eax = lo(lim, k);
        r.ebx = lo(r.ebx, age);
        if (own === club && b(OPEN) === 0) {
          if (age < 0x12 || age > 0x22) { h('d071'); if (k === 1 || k === 2) wb(KIND, 3); }
          else if (age < 0x14 || age > 0x1f) { h('d066'); if (k === 1) wb(KIND, 2); }
        }
      }

      // 0069d07e: what he does there
      let role;
      if (loan !== 0) {
        h('d089');                                                      // untested
        r.edi = loan;
        const v = c.X(loan, 0x1c, 1);
        role = m.u8(u32(loan + 0x18));
        r.edi = t;
        w(0x48, v);
      } else {
        r.edi = t;
        w(0x48, 0);
        role = c.x(B(), 0x9c);
        wb(0x2c, role);
        if (role === 0) { h('d0d2'); r.ebx = lo(r.ebx, 0); role = c.x(B(), 0x88); }   // untested
      }
      r.ebx = lo(r.ebx, role);
      wb(0x2c, role);
      r.esi = q;
      if (q !== 0 && kind() === 7) { h('d102'); return fail(); }   // untested
      r.ebp = money;
      wb(0x13, c.x(money, 0xcc));
      r.eax = lo(r.eax, b(A6));
      if (b(A6) === 0) {
        h('d126');
        if (club === own && b(OPEN) === 0) {
          r.eax = lo(r.eax, b(0x13));
          if ((b(0x13) === 2 && kind() > 1) || (b(0x13) === 1 && kind() > 2)) { h('d153'); return fail(); }   // untested
        }
      }
      if (role === 0) { h('d15b'); return fail(); }   // untested
      if (c.A(0x00722050, B()) !== 0 && X16(c.A(0x00722050, B()), 0x10) > 0x1b58) {
        h('d19c');
        c.X(money, 0x20, 0, d(0x2c), d(KIND));
      }
      if (q !== 0) {
        const z = c.A(0x007690e0, q, 0);
        if (z !== 0) {
          h('d1c1');   // untested
          const n = i16(c.A(b(OPEN) !== 0 ? 0x007724a0 : 0x007723d0, z, 0));
          if (n > (b(OPEN) !== 0 ? 0x12c : kind() <= 3 ? 0x78 : 0x46)) { h('d1d8'); return fail(); }   // untested
        }
      }

      // 0069d205: the new contract
      const p0 = c.A(NEW, null, 0x68);
      w(0x50, p0);
      state(0);
      const first = r.esi = p0 !== 0 ? c.A(0x00522ca0, p0) : 0;
      state(0xffffffff);
      let y = r.ebp = first;
      w(0x38, first);
      c.A(0x00763e60, first, d(KIND));
      r.ebx = club;
      const boss = m.u32(u32(c.A(0x004027f0, club) + 0x1c));
      w(0x4c, con);
      c.A(0x0069a510, first, con, boss, 0, d(0x48), d(0x2c));
      r.edi = q;
      if (q !== 0 && c.x(club, 0x1c) !== 0) {
        h('d289');   // untested
        const p = c.A(NEW, null, 0x40);
        w(0x50, p);
        state(1);
        y = p !== 0 ? c.A(0x006770c0, p) : 0;
        state(0xffffffff);
        w(0x38, y);
        c.A(0x00760e50, vb(m, q, 8), y, first);
        if (first !== 0) c.X(first, 0, 1);
        r.ebp = y;
      }
      // a better kind than now: a year from the end of the old one
      r.esi = o;
      let on = false;
      if (o !== 0 && y !== 0 && c.a(0x005237f0, o) === 0) {
        h('d2f3');
        if (c.a(0x005237f0, y) === 0 && c.x(o, 0x1c) === 0 && kind() < 3) {
          h('d310');   // untested
          const e1 = r.esi = c.A(0x00547b90, o, l(0x50));
          const e2 = r.edi = c.A(0x00547b90, y, l(0x18));
          state(3);
          w(0x30, 3);
          if (c.a(0x00461390, e2, c.A(0x009761a0, e1, 0x78)) !== 0) { h('d34e'); on = true; }   // untested
        }
      }
      r.eax = lo(r.eax, on ? 1 : 0);
      const fl = d(0x30);
      if (fl & 2) w(0x30, u32(fl & ~2));
      r.esi = 0xffffffff;
      if (fl & 1) w(0x30, u32(fl & ~3));
      state(0xffffffff);
      if (on) {
        const e = c.A(0x00547b90, y, l(0x50));
        state(4);
        const z = c.A(0x009761a0, e, 0x16d);
        m.w16(u32(y + 0x22), m.u16(u32(z + 6)));
        m.w16(u32(y + 0x20), m.u16(u32(z + 4)));
        state(0xffffffff);
      }

      // 0069d3af: the most the club pays for one of his kind
      r.esi = money;
      const who = c.x(money, 0x14) !== 0 ? 0 : con !== 0 ? B() : 0;
      const lim = i32(c.X(money, 0x20, who, d(0x2c), d(KIND)));
      r.ebx = q;
      w(LIM, lim);
      let val;
      const pay = () => m.u32(u32(y + 0x10));
      const prime = a => age > a && age < 0x20;
      if (q !== 0) {
        if (b(OPEN) !== 0) { h('d423'); val = pay(); }
        else if (X16(q, 0xc) > 0x1a5e && prime(0x12)) { h('d444'); val = pay(); }   // untested
        else {
          const known = X16(q, 0x10) > 0x1a5e;
          h('d44d:' + known);
          w(0x50, pay());
          val = mul(0x50, K(known ? (prime(0x14) ? 0x00bee8d0 : 0x00afbe08) : prime(0x14) ? 0x00ab6d10 : 0x00beda10));
        }
      } else { h('d4ac'); w(0x50, pay()); val = mul(0x50, K(0x00ab6d10)); }
      const set = v => { val = i32(v); r.esi = u32(v); };
      const keep = v => { set(v); w(VAL, val); };
      keep(val);
      const g = r.edi = d(0x58);
      if (g !== 0) {
        if (X8(g, 0x24) > 0xf) { h('d4db'); w(0x58, pay()); keep(mul(0x58, K(0x00bee8d0))); }   // untested
        else if (X8(g, 0x24) < 6 && b(0x13) === 0xff) { h('d500'); w(0x58, pay()); keep(mul(0x58, K(0x00adb5f8))); }   // untested
      }
      // the new contract dropped
      const drop = o2 => { c.X(o2, 0, 1); return fail(); };
      if (q !== 0 && b(OPEN) === 0) {
        const k = kind(), S1 = 0x1f4;
        const plain = () => {
          if (b(A6) === 0) {
            h('d5d4');
            const e = i32(mul(VAL, K(0x00ab6d10)));
            if (e > lim) return false;
            keep(e);
          } else { h('d5f3'); keep(mul(VAL, K(0x00afbe08))); }
          return true;
        };
        if (age > 0x17 && k === 4) {
          h('d53e');
          if (val > S1 && i32(mul(VAL, K(0x00ab6d10))) > lim) { h('d55b'); return drop(y); }   // untested
          keep(mul(VAL, K(0x00ab6d10)));
        } else if (k === 3 && val > S1) {
          h('d58a');   // untested
          if (b(A6) === 0 && X16(q, 0x10) < 0x1a5e) {
            const e = i32(mul(VAL, K(0x00ab6d28)));
            if (e > lim) return drop(y);
            keep(e);
          } else keep(mul(VAL, K(0x00ab6d10)));
        } else if (!plain()) { h('d5e5'); return drop(y); }
      }
      const f = f64(m, FACTOR);
      if (f < K(0x00ab62b8)) {
        h('d618');   // untested
        if (kind() !== 1) keep(mul(VAL, f));
      } else if (q !== 0) {
        if (!(b(A6) !== 0 && X16(q, 0xc) <= 0x1e46)) {
          h('d64d');
          if (kind() === 1 || kind() === 2) {
            const e = i32(mul(VAL, f));
            if (e < lim) keep(e);
          }
        }
      }
      if (b(OPEN) === 0) {
        r.edi = u32(lim);
        if (val > 0x1f4 && val > lim) {
          h('d691');   // untested
          if (b(A6) === 0) return drop(y);
          const e = i32(mul(VAL, K(0x00bee8d0)));
          if (e >= lim) return drop(y);
          set(e);
        }
        r.ebx = club;
        r.eax = q;
        const had = m.i32(l(0x34));
        // (what he had + n times the value) * k
        const mix = (n, k) => { h('mix' + n); w(A6, u32(i32(had + n * val))); set(mul(A6, K(k))); };
        const rare = () => mix(3, 0x00ab6c28), third = () => mix(2, 0x00bfdbe8);
        if (own === club) {
          if (q !== 0 && o !== 0 && had < val) {
            h('d6f0');
            r.ebx = u32(had);
            const Q = () => vb(m, q, 4), forced = b(A6);
            if (forced !== 0 && X16(q, 0x10) < 0x186a && c.x(Q(), 0x20) === 0) { h('d721'); mix(1, 0x00ab5ec8); }   // untested
            else {
              const Q0 = r.edi = Q();
              const n = X8(Q0, 0x20) + 0xe;
              w(0x58, n);
              if (X8(Q0, 0x16c) > n) third();
              else {
                r.edi = q;
                if (X16(q, 0xc) < 0x1c52) third();
                else {
                  let less = false;
                  if (X16(q, 0xc) < 0x186a) {
                    const v = u32(c.A(0x00754570, club) + 0x2ee);
                    w(0x58, v);
                    less = X16(q, 0x10) < i16(v);
                  }
                  if (less || (forced !== 0 && age > 0x1f)) rare();
                }
              }
            }
          }
        } else if (q !== 0) {
          h('d837');   // untested
          r.edi = u32(had);
          if (o !== 0 && had < val) {
            let low = false;
            if (X16(q, 0xc) < 0x186a) {
              const v = u32((c.A(0x00754570, club) & 0xffff) + 0x2ee);
              r.ebx = v;
              low = X16(q, 0x10) < i16(v);
            }
            if (low) { if (c.x(vb(m, q, 4), 0x20) === 0) third(); else rare(); }
            else if (age > 0x1f) { if (kind() === 1) rare(); else third(); }
          } else if (age <= 0x1f && age >= 0x14) rare();
          else third();
        }
        if (val > 0x1f4 && val > lim) { h('d953'); return drop(y); }   // untested
      }

      // 0069d959: signed for that much
      r.ebx = club;
      if (c.a(0x00755950, club, 0) !== 0 && val > lim) { h('d971'); return drop(y); }   // untested
      r.edi = y;
      m.w32(u32(y + 0x10), val);
      r.esi = m.u32(y);
      w(A6, c.X(y, 0x3c));
      c.X(y, 0x40, mul(A6, f64(m, FACTOR)));
      const cl = r.esi = c.X(y, 0x54);
      if (cl !== 0) {
        h('d9b6');   // untested
        let v;
        const sum = i32(d(0x48));
        const line = (from, k, plus) => { w(A6, u32(sum - from)); v = ftol(m.i32(l(A6)) * K(k) + K(plus)); };
        if (loan === 0) v = 0xc350;
        else if (sum > 5000000) line(5000000, 0x00adb5c8, 0x00bfe2d0);
        else if (sum > 1000000) line(1000000, 0x00ab6d30, 0x00bfe2c8);
        else if (sum > 50000) line(50000, 0x00adb650, 0x00bfdbe0);
        else v = 100000;
        if (m.i32(u32(cl + 4)) < v) m.w32(u32(cl + 4), v);
        r.eax = u32(v);
      }
      r.ebp = o;
      if (o !== 0) {
        h('da8a');
        if (c.a(0x005237f0, o) !== 0 && c.a(0x005237f0, y) !== 0) {
          h('daa0');   // untested
          w(A6, m.u32(u32(o + 0x10)));
          w(0x84, m.u32(u32(y + 0x10)));
          if (m.i32(l(0x84)) * K(0x00adc648) <= m.i32(l(A6))) { h('db39'); return drop(y); }   // untested
        }
        const left = (x, st) => {
          const e = c.A(0x00547b90, x, l(0x88));
          state(st);
          return i32(c.A(0x00975770, e, DATE));
        };
        const n1 = left(o, 5);
        r.esi = u32(n1);
        const n2 = left(y, 6);
        state(0xffffffff);
        if (n1 > 0 && n2 > 0 && Math.imul(m.u32(u32(o + 0x10)), n1) >= Math.imul(m.u32(u32(y + 0x10)), n2)) { h('db39b'); return drop(y); }   // untested
        const from = () => m.u32(u32(o + 8));
        if (q !== 0 && from() !== 0 && c.x(from(), 0x18) !== 0 && c.A(0x00755b70, from()) !== 0) {
          h('db76');
          const top = () => i8(c.a(0x0074f120, c.A(0x00755b70, from())));
          if (age < top() && b(0x98) !== 2 && b(0x98) !== 1) {
            h('dba6');
            const n = i8(top() - age);
            r.ebx = lo(club, n);
            const D = l(0x88);
            m.w32(D, DATE_VT);
            m.w16(u32(D + 6), 0x76c);
            m.w16(u32(D + 4), 0);
            r.edi = q;
            state(7);
            const d1 = r.esi = c.X(vb(m, q, 4), 0x5c, l(0x58));
            wb(0x78, 8);
            const d2 = r.edi = c.X(vb(m, q, 4), 0x5c, l(0x50));
            wb(0x78, 9);
            const yy = lo16(d2, n + m.u16(YEAR));
            const mo = c.under([yy, 0], () => c.A(0x00976160, d1));
            const day = c.under([mo, yy, 0], () => c.A(0x00976110, d2));
            c.A(0x009773e0, D, day, mo, yy, 0);
            m.w16(u32(y + 0x22), m.u16(u32(D + 6)));
            m.w16(u32(y + 0x20), m.u16(u32(D + 4)));
            state(0xffffffff);
            r.ebx = club;
            r.edi = y;
          }
        }
      }
      if (c.X(club, 0x34) !== 0 && (m.u8(u32(c.X(club, 0x34) + 0x62)) & 1) !== 0) {
        h('dc97');   // untested
        if (c.a(0x00722520, null, d(0x2c)) !== 0) {
          h('dca8');                                                    // untested
          const p = r.esi = c.A(NEW, null, 0x40);
          w(A6, p);
          state(0xa);
          const z = r.esi = p !== 0 ? c.A(0x006770e0, p, c.under([y], () => c.X(club, 0x34)), y) : 0;
          state(0xffffffff);
          c.X(y, 0, 1);
          y = r.edi = z;
        }
      }
      let ok = true, bits = d(0x30);
      if (b(0x90) !== 0) {
        h('dcfa');                                                      // untested
        ok = false;
        if (o !== 0 && b(0x90) === 1) {
          const e = r.esi = c.A(0x00995c20, DATE, l(0x64), 0x16d);
          const e2 = c.A(0x00547b90, o, l(0x40));
          bits |= 0xc;
          ok = c.a(0x00461390, e2, e) !== 0;
        }
      }
      r.eax = lo(r.eax, ok ? 1 : 0);
      if (bits & 8) w(0x40, DATE_VT);
      if (bits & 4) w(0x64, DATE_VT);
      if (ok) {
        const p = c.A(NEW, null, 0x20);
        w(A6, p);
        state(0xb);
        const x = r.esi = p !== 0 ? c.A(0x0078fc50, p) : 0;
        state(0xffffffff);
        c.A(0x0078fda0, x, y);
        if (!(u32(t - 0x60) !== 0 && m.u8(u32(t - 0x60)) !== 0) && c.x(B(), 0xf8) === 0 && b(0x9c) === 0) { h('dde2'); m.w8(u32(x + 8), 2); }
        c.A(0x005dba10, d(0x60), con, x, 1, 1);
      }
      return lo(r.eax, 1);
    };
    try { return body(); } finally { done(); }
  });

  // 0078fda0 (thiscall on an offer; a contract, ret 4): the offer holds it
  def(0x0078fda0, 1, 'u32', (R, t, y) => {
    const m = R.m, NONE = 0xfffffff5;
    t = u32(t);
    m.w32(u32(t + 4), y);
    m.w8(u32(t + 8), 1);
    m.w32(u32(t + 0xc), 0xffffffff);
    for (const k of [0x14, 0x18, 0x1c]) m.w32(u32(t + k), NONE);
    return NONE;
  });
  // 00522d70 (thiscall, ret 4)
  def(0x00522d70, 1, 'u32', (R, t, v) => { R.m.w32(u32(u32(t) + 0x40), v); return u32(v); });

  // 007265a0 (thiscall on the base +0xcc; a place, ret 4): the date of birth
  // at -0x9c put there; 0076d8e0: its thunk (vf 0x5c)
  const born = (R, t, to) => {
    const m = R.m;
    t = u32(t); to = u32(to);
    m.w32(u32(R.sp - 4), 0);
    m.w32(to, DATE_VT);
    m.w16(u32(to + 4), m.u16(u32(t - 0x9c)));
    m.w16(u32(to + 6), m.u16(u32(t - 0x9a)));
    return to;
  };
  def(0x007265a0, 1, 'u32', born);
  def(0x0076d8e0, 1, 'u32', (R, t, to) => born(R, u32(u32(t) - R.m.u32(u32(u32(t) - 4)) + 0xcc), to));

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCdy = api;
})(this);
