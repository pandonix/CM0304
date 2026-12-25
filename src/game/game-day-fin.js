// W2-FIN: the clubs' accounts at the end of a month, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, W2-FIN).
//
//  - 007814f0 (a club's accounts, its takings): the month's costs and
//    income; 007802a0 (what comes in from supporters), 00780200 (what is
//    paid out by the crowd's days), 00780160 (the days until the club's
//    next date), the account entries 0077a060 .. 0077a310
//  - 005e4520 (the finance manager on a club): the club's money and how the
//    board sees it; 0077c0c0 (its patience), 0077c030, 0077c090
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
    R.m.w32(u32(esp - 4), ra);
    saveReg(R, u32(esp - 8), 'ebp');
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

  const DELETE = 0x009740b0, PEOPLE = 0x00d54efc, CLUBS = 0x00d54ec8;
  const no8 = r => lo(r, 0);
  // the person of a number: the lists behind 00d54efc (the first numbers in
  // the second list); r.eax is 0 when there is none
  function person(c, m, id) {
    const L = m.u32(PEOPLE);
    if (i32(id) < m.i32(u32(L + 0x14))) { h('person:low'); return c.X(u32(L + 0xc), 0x24, id); }   // untested
    const l = m.u32(L);
    return i32(id) < m.i32(u32(l + 8)) ? c.X(l, 0x24, id) : (c.r.eax = 0);
  }

  const i16of = v => i16(v & 0xffff);
  const K = (m, a) => f64(m, a);
  const REP = 0x00754570, OWNER = 0x00755a80;

  // _ftol (00a40030) called at esp, returning to ra: toward zero, the low
  // dword; with what its frame leaves below esp
  const cv = new DataView(new ArrayBuffer(8));
  function ftol(R, esp, ra, ebp, x) {
    const m = R.m;
    m.w32(u32(esp - 4), ra);
    if (ebp !== undefined && ebp !== null) m.w32(u32(esp - 8), ebp);
    const A = u32((esp - 0x28) & ~0xf);
    // fistp: to the nearest, halves to even
    let n = Math.round(x);
    if (Math.abs(x - Math.trunc(x)) === 0.5) n = 2 * Math.round(x / 2);
    const b = BigInt.asUintN(64, BigInt(n));
    m.w32(u32(A + 0x10), Number(b & 0xffffffffn));
    m.w32(u32(A + 0x14), Number(b >> 32n));
    cv.setFloat32(0, x, true);
    m.w32(u32(A + 0x18), cv.getUint32(0, true));
    if (n !== 0) {
      cv.setFloat32(0, x - n, true);
      m.w32(A, cv.getUint32(0, true));
    }
    return Math.trunc(x) | 0;
  }
  // the same from a port: its caller c, the registers' ebp
  const ft = (R, c, ra, x) => (c.r.eax = u32(ftol(R, c.esp, ra, c.r.ebp, x)));

  // ---- the account entries -----------------------------------------------------

  // (thiscall; an amount, its sign not looked at; ret 4): into the balance
  // (+4) and the entry's three columns (the month, the year, the last one)
  const entry = (sign, k) => (R, t, n) => {
    const m = R.m, v = u32(Math.abs(n | 0));
    m.w32(u32(t + 4), m.u32(u32(t + 4)) + sign * v);
    for (const o of [k, k + 0x80, k + 0x128]) m.w32(u32(t + o), m.u32(u32(t + o)) + v);
    return v;
  };
  // money in; money out (0077a100, 0077a290: game-day-qkm.js)
  for (const [a, k] of [[0x0077a060, 0x64], [0x0077a120, 0x44], [0x0077a140, 0x48], [0x0077a160, 0x50],
    [0x0077a180, 0x54], [0x0077a1a0, 0x58], [0x0077a1c0, 0x5c]]) def(a, 1, 'u32', entry(1, k));
  for (const [a, k] of [[0x0077a210, 0x28], [0x0077a230, 0x18], [0x0077a250, 0x1c], [0x0077a270, 0x20],
    [0x0077a2b0, 0x2c], [0x0077a2d0, 0x30], [0x0077a310, 0x3c]]) def(a, 1, 'u32', entry(-1, k));

  // ---- a club's month -----------------------------------------------------------

  // 00780160 (thiscall on the accounts): the days from today back to the
  // club's date (007a7360), 0 when it is ahead or more than 60 ago
  def(0x00780160, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, D = u32(E - 0x1c);
    const done = seh(R, E, 0x00a77178);
    try {
      const c = caller(R, D, regs(R, {}));
      m.w32(D, 0x00ab53bc);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      const club = m.u32(u32(t + 8));
      m.w32(u32(E - 4), 0);
      if (club === 0) { h('019c'); return 0; }                              // untested
      const d = c.A(0x007a7360, club, u32(D + 8));
      m.w16(u32(D + 6), m.u16(u32(d + 6)));
      m.w16(u32(D + 4), m.u16(u32(d + 4)));
      const n = i32(-c.A(0x00975ee0, DATE, D));
      if (n > 0x3c) { h('01dc'); return 0; }
      if (n < 0) { h('01de'); return 0; }
      return u32(n);
    } finally { done(); }
  });

  // 00780200 (thiscall on the accounts): a share of +0x80, more when the
  // club's date is near, paid in as the entry +0x5c (vf +0x8c)
  def(0x00780200, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'edi');
    if (m.u32(u32(t + 8)) === 0) { h('029b'); return 0; }                   // untested
    save(R, u32(E - 0xc), 'ebx', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r);
    const x = m.i32(u32(t + 0x80));
    const base = r.ebx = ft(R, c, 0x00780226, K(m, 0x00bee848) * x);
    let n = r.esi = u32(c.A(RAND, RNG, ft(R, c, 0x00780233, x * K(m, 0x00bfcde0))) + base);
    m.w32(u32(E - 4), n);
    const days = c.A(0x00780160, t);
    m.w32(u32(E - 8), days);
    if (days !== 0) {
      h('0255');
      let k = i32(ft(R, c, 0x00780264, i32(days) * K(m, 0x00bfe180)));
      if (k > 8) { h('0269'); k = 8; } else if (k < 0) k = 0;               // 0269 untested
      n = r.esi = ft(R, c, 0x0078028c, (f64(m, 0x00d22d40 + 8 * k) + K(m, 0x00adb5c8)) * i32(n));
    }
    return c.X(t, 0x8c, n);
  });

  // 007802a0 (thiscall on the accounts; how full (a word), pay it in; ret 8):
  // how many buy a ticket for the season to come (+0x84, their share of the
  // expected ones +0x88), what each pays, by the owner's money, the
  // reputation, the nation and the division
  def(0x007802a0, 2, 'u32', (R, t, full, pay) => {
    const m = R.m, E = R.sp, N = u32(E + 4), Q = u32(E - 0xc);
    t = u32(t);
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { esi: t });
    const club = () => m.u32(u32(t + 8));
    if (club() === 0) { h('06c7'); return r.eax; }                          // untested
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'edi');
    const c = caller(R, u32(E - 0x1c), r);
    const rep = () => i16of(c.A(REP, club()));
    const fild = (a, v) => { m.w32(a, u32(v)); return i32(v); };
    const own = r.edi = c.A(OWNER, club());
    if (own !== 0) {
      if (m.i32(u32(own + 0x28)) < 0x1f4) {
        h('02cb');                                                          // untested
        r.ebx = 0x1f4;
        const v = ft(R, c, 0x007802e9, fild(Q, rep()) * K(m, 0x00adb650));
        m.w32(u32(own + 0x28), i32(v) < 0x1f4 ? 0x1f4 : v);
      }
      r.ebx = 0x1f4;
      r.ebp = m.u32(u32(own + 0x28));
    } else {
      h('02f8');                                                            // untested
      r.ebp = ft(R, c, 0x00780316, fild(Q, rep()) * K(m, 0x00adb650));
    }
    const base = i32(r.ebp);
    fild(Q, base);
    fild(N, i16of(full));
    w64(m, u32(E - 8), base * K(m, 0x00beaea0));
    const between = (x, lo_, hi) => (x > K(m, hi) ? (h('034a'), K(m, hi)) : x < K(m, lo_) ? K(m, lo_) : x);
    let z = between(i16of(full) * K(m, 0x00bede48), 0x00bee848, 0x00ab62b8);
    r.edi = club();
    const room = ft(R, c, 0x00780379, m.i32(u32(r.edi + 0xa8)) * z);
    m.w32(Q, room);
    z = between(fild(N, rep()) * K(m, 0x00bede48), 0x00adb640, 0x00ab62b8);
    let want = r.edi = ft(R, c, 0x007803ce, i32(room) * z);
    const top = ft(R, c, 0x007803e1, f64(m, u32(E - 8)) * K(m, 0x00beaea0));
    if (i32(want) > i32(top)) { h('03e5'); want = r.edi = top; }
    const days = i32(c.A(0x00780160, t));
    want = r.edi = u32(want - m.u32(u32(t + 0x84)));
    m.w32(N, want);
    if (i32(want) <= 0) { h('06c4'); return r.eax; }
    if (i32(want) >= 0x64) {
      h('040d');
      let x;
      if (days !== 0) {
        h('0415');                                                          // untested
        const k = div(days, 7) + 1;
        m.w32(N, k);
        x = i32(want) * K(m, 0x00af0f60) / k;
      } else x = i32(want) * K(m, 0x00ab5ec8);
      m.w32(N, ft(R, c, 0x00780447, x));
    }
    const p = u32(c.A(RAND, RNG, 0xb) + 0x5f);
    m.w32(Q, p);
    let sold = r.ebx = ft(R, c, 0x00780471, i32(p) * m.i32(N) * K(m, 0x00be8af8));
    if (i32(sold) > i32(want)) { h('0477'); sold = r.ebx = want; }          // untested
    m.w32(u32(t + 0x84), m.u32(u32(t + 0x84)) + sold);
    let price = r.edi = ft(R, c, 0x007804b1, (fild(N, rep()) * K(m, 0x00beeb90) + K(m, 0x00bfc7a8)) * K(m, 0x00beda48));
    m.w32(N, price);
    const cut = (k, ra) => { price = r.edi = ft(R, c, ra, m.i32(N) * K(m, k)); };
    if (rep() > 0x1676) {
      const seats = m.i32(u32(club() + 0xa8));
      if (seats > base && seats > 0x61a8) { h('04d9'); cut(0x00adc648, 0x007804e8); m.w32(N, price); }
    }
    if (club() !== 0) {
      const of = k => c.a(0x00754f50, club(), k) !== 0;
      let floor = true;
      if (of(0x319) || of(0x2fd)) h('05c8');
      else if (of(0x86) || of(0x6f) || of(0x59b) || of(0x87)) { h('05b7'); cut(0x00bee868, 0x007805c6); }   // untested
      else if (of(0x317)) { h('0576'); cut(0x00ab6d30, 0x007805c6); }       // untested
      else floor = of(0x321) || of(0x315) || of(0x311);
      if (floor && i32(price) < 0x32) { h('05cd'); price = r.edi = 0x32; }  // untested
    }
    price = r.edi = u32(Math.imul(price, sold));
    m.w32(N, price);
    let q = K(m, 0x00ab62b8) / f64(m, u32(E - 8)) * m.i32(u32(t + 0x84));
    w64(m, u32(t + 0x88), q);
    if (q > K(m, 0x00beaea0)) { h('05fe'); w64(m, u32(t + 0x88), K(m, 0x00beaea0)); }   // untested
    const nat = r.eax = m.u32(u32(club() + 0x9c));
    const kind = nat !== 0 ? m.i8(u32(nat + 0xa4)) : 3;
    if (kind === 1) {
      h('063e');
      if (nat !== 0 && m.i8(u32(nat + 0xa7)) < 0xc && rep() < 0x186a) {
        h('065a');                                                          // untested
        if (c.X(club(), 0x34) !== 0 && m.i16(u32(c.X(club(), 0x34) + 0x60)) < 0xe) cut(0x00ab6d28, 0x00780684);
      }
    } else if (kind === 2) { h('0636'); cut(0x00ab6c28, 0x00780684); }
    else { h('062e'); cut(0x00adb5f0, 0x00780684); }                        // untested
    if ((pay & 0xff) === 0) { h('068c'); return lo(r.eax, 0); }             // untested
    const v = u32(Math.abs(i32(price)));
    for (const o of [4, 0x4c, 0xcc, 0x174]) m.w32(u32(t + o), m.u32(u32(t + o)) + v);
    return v;
  });

  // 007814f0 (thiscall on a club's accounts; how full its ground is; ret 4):
  // the month: the wages (vf +0x58), the season tickets, the running costs
  // (vf +0x68) by what the owner has, interest on what is there (vf +0x80)
  // or on what is owed (vf +0x50), the rest (00780200)
  def(0x007814f0, 1, 'u32', (R, t, full) => {
    const m = R.m, E = R.sp, N = u32(E + 4);
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    c.X(t, 0x58, m.u32(u32(t + 0x74)));
    const club = () => m.u32(u32(t + 8));
    if (club() === 0) { h('1747'); return 0; }                              // untested
    save(R, u32(E - 4), 'ebx', 'edi');
    c.esp = u32(E - 0xc);
    const rep = () => i16of(c.A(REP, club()));
    c.A(0x007802a0, t, full, 1);
    const own = r.ebx = c.A(OWNER, club());
    let cost;
    if (own !== 0) {
      const money = u32(own + 0x28), of = k => c.a(0x00754f50, club(), k) !== 0;
      if (m.i32(money) > 0x4f588) {
        h('1534');                                                          // untested
        if (m.u32(u32(club() + 0x9c)) !== 0 && of(0x2fd)) m.w32(money, 0x14c08);
        else {
          if (m.u32(u32(club() + 0x9c)) !== 0 && !of(0x308)) of(0x31c);     // (its answer is not used)
          m.w32(money, 0x1e848);
        }
      }
      const v = r.eax = m.u32(money);
      m.w32(N, v);
      if (i32(v) > 0x1d4c) {
        h('158b');
        cost = ft(R, c, 0x007815a6, (i32(v) - K(m, 0x00bfcd10)) * K(m, 0x00adb5c8) + K(m, 0x00c17648));
      } else if (i32(v) > 0x4e2) {
        h('15b1');
        cost = ft(R, c, 0x007815cc, (i32(v) - K(m, 0x00c17640)) * K(m, 0x00ab5ec8) + K(m, 0x00bee838));
      } else { h('15d0'); cost = 0x12c; }                                   // untested
    } else { h('15d7'); cost = 0x9c4; }                                     // untested
    cost = i32(cost);
    const put = v => { cost = i32(v); r.edi = u32(v); m.w32(N, cost); };
    put(cost);
    if (c.a(0x00776420, null, club()) !== 0 && cost > 0xfa) {
      h('15f8');
      put(cost - 0xfa);
      put(0xfa - ft(R, c, 0x00781611, cost * K(m, 0x00ab6e98)));
      if (own !== 0 && m.i32(u32(own + 0x28)) > 0x3a98 && cost > 0x3e8 && rep() < 0xdac) {
        h('163f');                                                          // untested
        put(0x3e8 - ft(R, c, 0x00781654, (cost - K(m, 0x00adb5e8)) * K(m, 0x00ab6e98)));
      }
    }
    if (cost > 0x9c4 && rep() < 0xdac) {
      h('1675');                                                            // untested
      put(0x9c4 - ft(R, c, 0x0078168a, (cost - K(m, 0x00adb6f0)) * K(m, 0x00adb6f8)));
    }
    if (i32(c.X(t, 0x44)) < -50000) {
      h('16a3');                                                            // untested
      cost = i32(ft(R, c, 0x007816b2, m.i32(N) * K(m, 0x00ab6d28)));
      r.edi = u32(cost);
    }
    c.X(t, 0x68, u32(cost));
    const has = m.i32(u32(t + 4));
    m.w32(N, has);
    if (has > 0) {
      r.edi = m.u32(t);
      c.X(t, 0x80, ft(R, c, 0x007816d8, has * K(m, 0x00c17568)));
      return c.A(0x00780200, t);
    }
    h('16ee');                                                              // untested
    const how = i8(c.X(t, 0x18));
    let due;
    if (how >= -2 && how < 0) due = ft(R, c, 0x00781736, m.i32(u32(t + 4)) * K(m, 0x00c17568));
    else {
      const most = r.edi = u32(rep() * -500);
      due = i32(c.X(t, 0x44)) > i32(most) ? 0 : ft(R, c, 0x00781736, m.i32(u32(t + 4)) * K(m, 0x00bea778));
    }
    c.X(t, 0x50, due);
    return c.A(0x00780200, t);
  });

  // ---- the finance manager on a club ----------------------------------------------

  // 0077c090 (thiscall on the accounts): the owner's count (+0x40) of bad
  // turns, 0 without one; 0077c030 (a byte; ret 4) adds to it; 0077c060
  // (a byte; ret 4) sets it
  const owner = (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r), club = () => m.u32(u32(t + 8));
    if (club() === 0 || c.A(OWNER, club()) === 0) { h('c0b0'); return 0; }  // untested
    return f(u32(c.A(OWNER, club()) + 0x40), r);
  };
  def(0x0077c090, 0, 'u8', (R, t) => owner(R, t, a => R.m.u8(a)));
  def(0x0077c030, 1, 'none', (R, t, n) => { owner(R, t, a => { R.m.w8(a, R.m.u8(a) + n); return 0; }); });
  def(0x0077c060, 1, 'none', (R, t, n) => { h('c060'); owner(R, t, a => { R.m.w8(a, n); return 0; }); });   // untested

  // 0077c0c0 (thiscall on the accounts): the share (+0x14, percent) the club
  // has to spend, by its state (vf +0x18), balance, reputation, the
  // manager (the club's +0xb4) and whether the wages (+0x6c) are above
  // what is planned (+0x74)
  def(0x0077c0c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, P14 = u32(u32(t) + 0x14);
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const over = m.i32(u32(t + 0x6c)) > m.i32(u32(t + 0x74));
    const club = () => m.u32(u32(t + 8));
    const put = v => m.w32(P14, u32(v)), get = () => m.i32(P14);
    if (club() === 0) { h('c0d9'); put(0x64); return 0x64; }                // untested
    save(R, u32(E - 0xc), 'ebp');
    const boss = m.u32(u32(club() + 0xb4));
    const r = regs(R, { esi: t, edi: 0, ebp: boss });
    r.ebx = lo(r.ebx || 0, over ? 1 : 0);
    const c = caller(R, u32(E - 0x10), r);
    const rep = () => i16of(c.A(REP, club()));
    // the manager's own mark (vf +0x164 of what the cast gave)
    const mark = () => i8(c.X(vb(m, r.edi, 4), 0x164));
    if (boss !== 0) r.edi = c.A(0x00722010, vb(m, boss, 4));
    // down to a multiple of five, at most a hundred
    const five = v => {
      r.edi = 5;
      v = i32(v - (i32(v) % 5));
      put(v);
      if (v > 0x64) { h('c2da'); put(0x64); }
    };
    const state = i8(c.X(t, 0x18));
    h('state:' + state);
    if (state === 2) { r.ebx = over ? 0x5f : 0x64; put(r.ebx); }
    else if (state === 1) { r.ebx = over ? 0x4b : 0x64; put(r.ebx); }
    else if (state === 0) {
      const bal = m.i32(u32(t + 4));
      if (bal < 0) {
        h('c14d');                                                          // untested
        put(rep() < 0xcb2 ? 0x19 : rep() < 0x1676 ? 0x32 : 0x41);
      } else put(bal >= 0xf4240 ? 0x50 : rep() < 0xcb2 ? 0x32 : rep() < 0x1676 ? 0x41 : 0x50);
      if (over) { h('c1c0'); put(get() - 0xa); }
      if (r.edi !== 0) { h('c1c7'); const k = mark(); five(get() + 2 * k); }
      else put(get() - 0xa);
    } else if (state === -1) {
      h('c1f1');                                                            // untested
      put(rep() < 0xcb2 ? 0xf : rep() < 0x1482 ? 0x1e : 0x32);
      if (over) put(get() - 0xf);
      if (boss !== 0) { const k = mark(); five(get() + 2 * k); }
    } else if (state === -2) {
      h('c255');                                                            // untested
      put(rep() < 0xcb2 ? 0 : rep() < 0x1482 ? (over ? 5 : 0xa) : over ? 0xf : 0x19);
      if (boss !== 0) { const k = mark(); five(get() + k); }
    }
    if (c.a(0x00755950, club(), 1) === 0 && get() > 0x5a) { h('c2fc'); put(0x5a); }
    return u32(get());
  });

  // 005e4520 (thiscall on the finance manager; a club, tell and act; ret 8):
  // the club's state (vf +0x18: -2 the worst, 2 the best) decides: money
  // from the board or a new owner (0077adc0, 0077b860, 0077bcd0, 0077b100:
  // nobody ported them, nor the notes 006500c0), a player to buy or sell
  // (005e3dc0), the owner's bad turns counted; then his debts (+0x28)
  def(0x005e4520, 2, 'u8', (R, t, club, act) => {
    const m = R.m, E = R.sp, S = u32(E - 0x128), s = o => u32(S + o);
    t = u32(t); club = u32(club); act &= 0xff;
    const NEWSP = 0x00d515d4, ONCE = 0x00d515d8;
    const done = seh(R, E, 0x00a62a0a);
    try {
      const st = v => m.w8(s(0x124), v);
      save(R, u32(E - 0x11c), 'ebx', 'esi', 'edi');
      const r = regs(R, { esi: 0, edi: 1 }), c = caller(R, S, r);
      m.w32(s(0x10), t);
      if ((m.u8(ONCE) & 1) === 0) {
        h('4552');
        m.w32(ONCE, m.u32(ONCE) | 1);
        m.w32(s(0x124), 0);
        m.w32(NEWSP, c.A(PART, null, m.u8(0x00d0d30e)));
        m.w32(s(0x124), NONE);
      }
      // five messages, each with a kind of its own
      const M1 = s(0x70), M2 = s(0x4c), M3 = s(0xa4), M4 = s(0xc8), M5 = s(0x24), M6 = s(0xe8);
      const msg = (a, vt, vt2) => { c.A(0x0074b770, a); m.w32(a, vt); m.w32(u32(a + 4), vt2); };
      r.ebx = lo(r.ebx || 0, 0);
      msg(M1, 0x00bee3cc, 0x00bee3c0);
      for (const o of [0x20, 0x24, 0x2c]) m.w32(u32(M1 + o), 0);
      m.w8(u32(M1 + 0x28), 0);
      m.w32(s(0x124), 1);
      msg(M2, 0x00bee43c, 0x00bee430);
      m.w32(u32(M2 + 0x20), 0);
      st(2);
      msg(M3, 0x00bee4ac, 0x00bee4a0);
      m.w32(u32(M3 + 0x20), 0);
      st(3);
      msg(M4, 0x00bee51c, 0x00bee510);
      st(4);
      msg(M5, 0x00bee74c, 0x00bee740);
      st(5);
      m.w8(s(0xc), 0);
      if (m.u8(0x00d54fb0) === 0) { h('500b'); return lo(r.eax, 0); }       // untested
      const f = r.esi = m.u32(u32(club + 0xd0));
      r.edi = club;
      if (c.x(f, 0x14) !== 1) { h('4685'); return r.eax; }                  // untested
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const boss = r.ebp = m.u32(u32(club + 0xb4));
      const news = () => m.u32(NEWSP);
      const rep = () => i16of(c.A(REP, club)), mood = () => i8(c.A(0x00754060, club));
      const rnd = n => c.A(RAND, RNG, u32(n));
      const bal = () => i32(c.X(f, 0x44)), LOW = 0xffd9da60 | 0;
      const nat = () => m.u32(u32(club + 0x9c));
      const down = n => c.A(0x00753ff0, club, u32(n));
      const note = (M, k) => c.A(0x006500c0, news(), M, club, k);
      const told = k => { if (news() !== 0) { c.A(0x0054cb50, M5, club, k); note(M5, 7); } };
      // the word the board gave is taken back
      const back = () => { if (c.x(f, 0x120) !== 0) { h('back'); c.X(f, 0x128); told(0); } };   // untested
      const bl = v => { r.ebx = lo(r.ebx, v); return v & 0xff; };
      const deal = s(0x14);                       // a club, a sum, another, a kind (a byte)
      const gift = a => bl(c.a(a, f, deal));
      const end = () => r.eax;

      // money came in: a player bought with it
      const spend = () => {
        if ((r.ebx & 0xff) === 0) return;
        h('4911');                                                          // untested
        if (bal() >= 0) return;
        const kind = m.u8(u32(deal + 0xc));
        if (kind !== 4 && kind !== 3) return;
        const sum = m.i32(u32(deal + 4)), half = i32(-Math.trunc(bal() / 2));
        if (half >= sum || sum <= 0xf4240) return;
        if (c.a(0x005e3180, t, club, sum) !== 0) return;
        if (boss !== 0) {
          if (i8(c.X(vb(m, boss, 4), 0x16c)) >= 6
            && (i8(c.X(boss, 0x4c)) >= 0xf || i32(rnd(i8(c.X(boss, 0x4c)))) >= 5)) { c.X(boss, 0x94); return; }
        } else if (rnd(5) === 0) return;
        const e = c.A(0x005e3dc0, t, club, m.u32(u32(deal + 4)), NONE, NONE);
        if (e !== 0) m.w8(s(0xc), m.u8(u32(e + 0x14)));
        else c.A(0x00981500, null, 0, 0x00bee900, 0);
      };

      c.A(0x0077c0c0, f);
      const state = i8(c.X(f, 0x18));
      h('is:' + state);
      if (state === -1) {
        // untested
        back();
        if (act === 0) return end();
        if (c.a(0x00757250, club) !== 0 && rep() < 0x1482 && bal() < LOW) c.A(0x0077c030, f, 1);
        if (mood() === 0x14 && rep() < 0x1c52 && bal() < LOW && rnd(0xa) === 0) down(-1);
        if (gift(0x0077adc0) === 0 && gift(0x0077b860) === 0) gift(0x0077bcd0);
        spend();
      } else if (state === -2) {
        // untested
        if (c.x(f, 0x1c) !== 1) {
          let ask = true;
          if (c.x(f, 0x120) === 0 && nat() !== 0 && (c.X(nat(), 8) === 0x2fd || c.X(nat(), 8) === 0x319)
            && rep() > 0xcb2 && i32(rnd(rep())) < 0x32) {
            c.X(f, 0x124);
            told(1);
          } else if (i32(rnd(rep())) < 0x1f4) {
            m.w32(u32(f + 0xc), 0);
            m.w32(u32(f + 0x14), 0xf);
            if (news() !== 0) { c.A(0x007852e0, M3, club); note(M3, 0xa); }
            const b = m.u8(u32(club + 0xa5));
            if (b & 1) m.w8(u32(club + 0xa5), b ^ 1);
            m.w8(u32(f + 0x69), 1);
            if (c.A(0x00755ab0, club) === 0) return end();
            c.X(vb(m, c.A(0x00755ab0, club), 4), 0x140);
            return end();
          }
          if (act === 0) return end();
          if (gift(0x0077bcd0) === 0 && gift(0x0077b860) === 0) gift(0x0077b100);
          if (mood() === 0x14 && rep() < 0x1c52 && rnd(0xa) === 0) down(-1);
          if (c.a(0x00757250, club) !== 0 && bal() < LOW) c.A(0x0077c030, f, rep() < 0x1482 ? 3 : 1);
          spend();
        }
      } else {
        const poor = () => { const v = c.x(f, 0x1c); return v === 1 || c.x(f, 0x1c) === 2; };
        if (poor()) {
          h('4a83');                                                        // untested
          if (c.x(f, 0x1c) === 1) {
            if (news() !== 0) { c.A(0x007852e0, M2, club); note(M2, 0xa); }
            if (c.x(f, 0x120) !== 0) c.X(f, 0x128);
          }
          m.w8(u32(f + 0x69), 0);
        }
        back();
        if (act === 0) { h('act:0'); return lo(r.eax, 0); }                 // untested
        if (i8(c.A(0x0077c090, f)) > (state === 1 ? 0 : state === 2 ? 5 : 0xa)) { h('4b2e:' + state); c.A(0x0077c030, f, NONE); }
      }

      if (news() !== 0 && (r.ebx & 0xff) !== 0) {
        h('4d41');                                                          // untested
        c.A(0x005e2030, M6);
        st(6);
        c.A(0x0054b980, M6, club, m.u32(u32(deal + 4)), m.u32(u32(deal + 8)), m.u32(u32(deal + 0xc)), m.u32(s(0xc)), 0);
        c.A(0x0064fe90, news(), M6, club, 0);
        st(5);
      }
      if (act === 0) return lo(r.eax, 0);                                   // untested
      if (c.A(OWNER, club) !== 0) c.A(OWNER, club);
      if (c.X(club, 0x34) === 0) { h('4dc0'); return 0; }                   // untested
      if (i8(c.A(0x0077c090, f)) <= 0x32) return end();
      h('4dd5');                                                            // untested
      const own = r.ebx = c.A(OWNER, club);
      if (own === 0) return end();
      if ((m.u8(u32(own + 0x38)) & 2) !== 0 && rep() < 0x109a) {
        if (news() !== 0) {
          c.A(0x0054bee0, M1, club, own, 0, 0);
          c.A(0x0064fe90, news(), M1, club, 0);
          if (news() !== 0 && rnd(3) === 0) {
            c.A(0x009c58d0, M4);
            c.A(0x0064fe90, news(), M4, club, 0);
            const b = m.u8(u32(own + 0x38));
            if (b & 2) m.w8(u32(own + 0x38), b ^ 2);
          }
        }
        if (mood() === 0x14) down(0xff - (rnd(4) & 0xff));
        else if (mood() > 1 && rnd(mood()) !== 0) down(-1);
        return end();
      }
      const debt = r.ebp = m.u32(u32(own + 0x28));
      if (i32(debt) <= 0xabe) return end();
      if (i32(rnd(rep())) >= i32(debt)) return end();
      const share = ft(R, c, 0x005e4f00, m.i32(u32(c.A(OWNER, club) + 0x28)) * K(m, 0x00adb5f0));
      let pay = i16of(div(share, 10) * 10);
      pay = pay > 0x2710 ? 0x2710 : pay < 0xa ? 0xa : pay;
      r.ebp = u32(pay);
      const say = k => { if (news() !== 0) { c.A(0x0054bee0, M1, club, own, pay, k); c.A(0x0064fe90, news(), M1, club, 0); } };
      if (m.i32(u32(own + 0x2c)) > pay) { c.A(0x005e2260, own, u32(-pay)); say(1); }
      else { say(0); m.w32(u32(own + 0x28), m.u32(u32(own + 0x28)) - pay); }
      c.A(0x0077c060, f, 0x14);
      if (mood() > 0xf) down(0xff - (rnd(5) & 0xff));
      else if (mood() > 7) down(-1);
      else if (mood() > 1 && rnd(mood()) !== 0) down(-1);
      return end();
    } finally { done(); }
  });

  // ---- small ones the same day runs into -----------------------------------------

  // 00754f30 (thiscall on a club): not of the nation of the number 0x673
  def(0x00754f30, 0, 'u32', (R, t) => {
    const m = R.m, nat = m.u32(u32(u32(t) + 0x9c)), c = caller(R, R.sp, regs(R, {}));
    if (nat !== 0 && c.X(nat, 8) === 0x673) { h('4f46'); return lo(c.r.eax, 0); }
    return lo(c.r.eax, 1);
  });
  // 00756f90 (thiscall on a club; a date, a byte; ret 8): the highest mark
  // (+8) of its dates (+0x124) from two days before to two days after (one
  // day for the byte 3)
  def(0x00756f90, 2, 'u8', (R, t, date, k) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), s = o => u32(S + o), I = u32(E + 8);
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a76380);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const n = (k & 0xff) !== 3 ? 2 : 1;
      const r = regs(R, { ebx: t, esi: n, edi: date }), c = caller(R, S, r);
      m.w8(s(0x13), 0);
      const put = (o, d) => { m.w32(s(o), 0x00ab53bc); m.w16(s(o + 4), m.u16(u32(d + 4))); m.w16(s(o + 6), m.u16(u32(d + 6))); };
      put(0x14, c.A(0x009762d0, date, n));
      r.ebp = 0x00ab53bc;
      m.w32(s(0x2c), 0);
      put(0x1c, c.A(0x009761a0, date, n));
      r.esi = lo16(n, m.u16(s(0x20)));
      r.edi = lo16(date, m.u16(s(0x22)));
      m.w8(s(0x2c), 1);
      m.w8(I, 0);
      // a before b
      const before = (a, b) => m.u16(u32(a + 6)) < m.u16(u32(b + 6))
        || (m.u16(u32(a + 6)) === m.u16(u32(b + 6)) && m.i16(u32(a + 4)) < m.i16(u32(b + 4)));
      for (let i = 0; i < m.i8(u32(t + 0x12c)); m.w8(I, ++i)) {
        const l = r.ebp = u32(t + 0x124), e = c.X(l, 0x24, m.u32(I));
        if (before(e, s(0x14)) || before(s(0x1c), e)) continue;
        h('706f');
        if (m.i8(u32(e + 8)) > m.i8(s(0x13))) m.w8(s(0x13), m.u8(u32(e + 8)));
      }
      return m.u8(s(0x13));
    } finally { done(); }
  });
  // 007d9ec0 (thiscall on the fixtures; eight arguments; ret 0x20): what
  // 007d9b40 finds, as a list of its own
  def(0x007d9ec0, 8, 'u32', (R, t, ...a) => {
    const E = R.sp;
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { edi: 0 }));
    const L = c.r.esi = c.A(0x007d9b40, t, ...a);
    if (L === 0) return 0;
    h('9ef7');
    const m = R.m, r = c.r;
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    const n = r.ebx = c.A(0x009740c0, null, 0x10);
    if (n !== 0) { for (const o of [4, 8, 0xc]) m.w32(u32(n + o), 0); m.w16(n, 0); }
    for (let i = 0; i < m.i16(u32(L + 8)); i++) {
      r.edi = i;
      const y = c.under([0], () => c.X(L, 0x24, i));
      c.A(0x007d6770, n, y, 0);                                             // game-day-s08.js
      r.edi = i + 1;
    }
    c.X(L, 0x18, 0, 1);
    c.X(L, 0, 1);
    return n;
  });
  // 007dab20 (thiscall on the fixtures; a club, a date; ret 8): the club's
  // fixtures of that date
  def(0x007dab20, 2, 'u32', (R, t, club, date) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), s = o => u32(S + o);
    t = u32(t); club = u32(club); date = u32(date);
    const done = seh(R, E, 0x00a7b82b);
    try {
      save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t, esi: date }), c = caller(R, S, r);
      m.w32(s(0x10), 0);
      m.w32(s(0x44), 0);
      for (const o of [0x24, 0x18]) {
        m.w16(s(o + 6), 0x76c); m.w16(s(o + 4), 0);
        m.w32(s(o), 0x00add61c); m.w8(s(o + 8), 0);
      }
      m.w8(s(0x44), 1);
      c.A(0x009957d0, s(0x24), date);
      c.A(0x009957d0, s(0x18), date);
      const first = m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
      const l = r.edi = c.A(0x007d9ec0, t, s(0x24), s(0x18), 0, 0, first, 1, NONE, NONE);
      m.w32(u32(E + 4), l);
      if (l === 0) return 0;
      h('abd1');
      const at_ = u32(l + 0xc), word = (x, o) => m.u16(u32(x + o));
      m.w32(at_, m.u32(u32(l + 4)));
      for (let p; (p = m.u32(at_)) !== 0;) {
        const g = r.esi = m.u32(p), comp = () => m.u32(u32(g + 4));
        m.w32(at_, m.u32(u32(p + 4)));
        if (g === 0) break;                                                 // untested
        if (c.x(comp(), 0x58) !== 0 || (c.x(comp(), 0x34) === 0 && c.x(comp(), 0x30) === 0)) continue;
        if (m.u8(u32(g + 0x4f)) >= 4 || c.a(0x007d6f10, t, g, 0) === 0) continue;
        h('ac32');
        const room = c.A(NEW, null, 0x64);
        m.w32(s(0x14), room);
        m.w8(s(0x44), 2);
        const n = r.edi = room === 0 ? 0 : c.A(0x007b24f0, room);
        m.w8(s(0x44), 1);
        c.A(0x007b1b20, n, g);
        m.w8(u32(E + 8), c.A(0x007d9320, t, n, 0, 0));
        let near = false;
        if (m.u8(u32(g + 0x4f)) >= 2) {
          h('ac77');
          const d = c.A(0x00995c20, u32(g + 0x24), s(0x30), 0x1c);
          near = word(g, 0x36) < word(d, 6) || (word(g, 0x36) === word(d, 6) && m.i16(u32(g + 0x34)) < m.i16(u32(d + 4)));
          m.w32(s(0x30), DATE_VT);
        }
        if (near) { h('acc8'); m.w8(u32(g + 0x4f), 4); }                    // untested
        c.A(0x007da4a0, t, n, m.u32(u32(E + 8)));
        r.esi = u32(g + 0x24);
        c.A(0x007da3a0, t, n, 0, r.esi);
        r.edi = l;
      }
      c.A(0x004684b0, l);
      return c.A(DELETE, null, l);
    } finally { done(); }
  });
  // 007b5760 (two places of dates' addresses): the order of the dates (for
  // the qsort at 006d543a)
  def(0x007b5760, 2, 'u32', (R, _, a, b) => {
    const m = R.m, E = R.sp;
    a = m.u32(u32(a)); b = m.u32(u32(b));
    save(R, E, 'esi', 'edi');
    const y = m.u16(u32(a + 6)), z = m.u16(u32(b + 6));
    if (y !== z) return y < z ? NONE : 1;
    return u32(Math.sign(m.i16(u32(a + 4)) - m.i16(u32(b + 4))));
  });

  // 00635ff0 (thiscall on a person; another; ret 4): why he likes the other,
  // as bits: 0 when either is no player, the other is not his friend
  // (00635f60) or has no club
  def(0x00635ff0, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30);
    t = u32(t); who = u32(who);
    m.w32(u32(E - 0x20), 0);
    m.w8(u32(E - 0x21), 0);
    save(R, u32(E - 0x24), 'ebp');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x28), r);
    if (c.A(0x00722050, t) === 0) { h('600c'); return 0; }                  // untested
    save(R, u32(E - 0x28), 'esi', 'edi');
    c.esp = S;
    const a = c.A(0x00722050, t);
    r.edi = who;
    m.w32(u32(S + 0x14), a);
    const p = r.esi = c.A(0x00722050, who);
    if (p === 0 || c.A(0x00635f60, t) !== who) { h('604e'); return 0; }
    const club = c.X(who, 0x90);
    m.w32(u32(E + 4), club);
    if (club === 0) return 0;                                               // untested
    // what the two have in common: their clubs, how good, how old and how
    // well known each is
    h('6059');
    const save4 = v => m.w32(u32(E - 0x20), v), bits = () => m.u32(u32(E - 0x20)), pp = () => vb(m, p, 4);
    save(R, S, 'ebx');
    c.esp = u32(E - 0x34);
    const own = r.ebx = c.X(t, 0x90);
    m.w32(u32(E - 0x14), own);
    if (own === 0) no(0x0063606f);
    const deal = c.X(pp(), 0xe4, own);
    m.w32(u32(E - 0x18), deal);
    if (deal === 0) no(0x0063606f);
    if (own === club) { h('609e'); m.w8(u32(E - 0x21), 1); }
    const age = () => i8(c.X(who, 0x28, 0)), fame = () => i16(c.X(p, 0xc));
    if (i8(c.X(p, 0x108)) > 0xe && i8(c.X(pp(), 0x28, 0)) > 0x19 && i8(c.X(p, 0x19c)) > 0) {
      h('60d6');
      save4(0x10);
      if ((c.a(0x00411df0, p) !== 0 || (c.a(0x00411dd0, p) !== 0 && c.a(0x00411dd0, a) === 0))
          && i8(c.X(p, 0x19c)) > 0x23) { h('610f'); save4(0x810); }             // untested
    }
    const well = () => {
      const w = m.i16(u32(club + 0x48));
      r.ebx = lo16(r.ebx, w);
      return fame() + 0x2ee > w;
    };
    if (i16(c.X(p, 4)) > 0x8c && fame() > 0x1676) {
      h('6131');
      if (well() || fame() > 0x1e46) save4(bits() | 0x20);
    }
    const born = (x, out) => c.under([out], () => c.X(x, 0x80));
    const day = r.ebx = c.A(0x0071e9d0, born(p, u32(E - 0x10)), u32(E - 0x10));
    if (m.u16(u32(day + 4)) === m.u16(u32(c.A(0x0071e9d0, born(a, u32(E - 8)), u32(E - 8)) + 4))) { h('619b'); save4(bits() | 0x200); }
    if (m.u8(u32(E - 0x21)) !== 0) {
      h('61af');
      const long = x => {
        r.ebx = u32((i8(c.X(who, 0x16c)) + 0x1e) * 10);
        return i32(c.X(x, 0x1cc, 0)) > i32(r.ebx);
      };
      if (m.i32(u32(who + 8)) % 2 === m.i32(u32(t + 8)) % 2 && long(who) && long(t)) {
        h('6225');
        const d1 = r.ebx = c.A(0x0071e9d0, born(p, u32(E - 8)), u32(E - 8));
        const d2 = c.A(0x0071e9d0, born(a, u32(E - 0x10)), u32(E - 0x10));
        const same = m.u16(u32(d1 + 4)) === m.u16(u32(d2 + 4));
        if (!same) r.ebx = a;
        if (same || (c.a(0x00411dd0, a) !== 0 && c.a(0x00411df0, p) !== 0)
            || (c.a(0x00411df0, a) !== 0 && c.a(0x00411dd0, p) !== 0)) { h('628f'); save4(bits() | 0x400); }
      }
    }
    if (i16(c.X(p, 4)) > 0x64 && i16(c.X(p, 0x10)) > 0x109a && well() && m.u32(u32(club + 0x20)) === 0
        && m.i8(u32(deal + 0x24)) > 0x19) { h('62e4'); save4(bits() | 4); }
    if (c.x(p, 0x44) !== 0) { h('62f4'); save4(bits() | 0x2000); }           // untested
    if (age() < 0x18 && m.i8(u32(deal + 0x24)) < 0x32) {
      h('6313');                                                            // untested
      r.ebx = u32(i16(c.X(p, 8)));
      if (i32(r.ebx) + i32(c.X(t, 8)) % 0x28 > 0x8c) save4(bits() | 8);
    }
    r.ebx = own;
    if (c.A(0x0074d2f0, own) !== 0 && c.a(0x00723610, who, own, 1, 1) !== 0) {
      h('635b');
      r.ebx = c.X(who, 0x60);
      if (c.X(t, 0x60) === r.ebx) save4(bits() | 0x40);
    }
    let got = r.ebp = bits();
    if (age() > 0x20) { h('638a'); r.ebp = got |= 1; } else if (age() < 0x18) { h('639c'); r.ebp = got |= 2; }
    r.ebx = deal;
    if (i16(c.A(0x00762880, deal, DATE, 0)) < 0xb4) { h('63b7'); got |= 0x1000; }   // untested
    else if (i32(c.X(who, 0x1cc, 0)) < 0xb4) { h('63d2'); got |= 0x4000; }   // untested
    r.ebp = got;
    if (i8(c.X(p, 0x19c)) > 0x23 && (m.i8(u32(deal + 0x32)) > 0 || i8(c.X(p, 0x19c)) > 0x41)) { h('63fb'); got |= 0x80; }
    else if (i8(c.X(p, 0x19c)) < 0 && m.i8(u32(deal + 0x33)) > 0) { h('6422'); got |= 0x100; }   // untested
    return u32(got);
  });

  // a list of persons and why (+4 its entries of 12 bytes, +8 how many)
  // 00518060 (thiscall; a number, a byte; ret 8): room for that many, the
  // new ones cleared when the byte says so
  def(0x00518060, 2, 'u32', (R, t, n, clear) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = i8(n);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: n, edi: t }));
    const p = c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(n * 12));
    m.w32(u32(t + 4), p);
    if ((clear & 0xff) === 0) return lo(p, 0);
    h('808c');                                                              // untested
    const old = m.i8(u32(t + 8));
    for (let i = 12 * old; i < 12 * n; i++) m.w8(u32(p + i), 0);
    return n === old ? lo(p, clear) : 0;
  });
  // 00633270 (thiscall; an entry by value; ret 0xc): put at the end
  def(0x00633270, 3, 'u32', (R, t, vt, who, why) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a68aa8);
    try {
      save(R, u32(E - 0xc), 'esi');
      const c = caller(R, u32(E - 0x10), regs(R, { esi: t }));
      m.w32(u32(E - 4), 0);
      c.A(0x00518060, t, u32((m.u8(u32(t + 8)) + 1) & 0xff), 0);
      const n = m.i8(u32(t + 8)), e = u32(m.u32(u32(t + 4)) + 12 * n);
      m.w32(u32(e + 4), who);
      m.w32(u32(e + 8), why);
      m.w8(u32(t + 8), n + 1);
      return lo(e, n);
    } finally { done(); }
  });
  // 00633640 (thiscall; a place, a number; ret 8): the entry of that number
  // copied to the place; 006315f0 the same through the table (vf +0x24)
  def(0x00633640, 2, 'u32', (R, t, out, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); i = i8(i);
    m.w32(u32(E - 0x10), 0);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x0063367f);
    const e = u32(m.u32(u32(t + 4)) + 12 * i);
    m.w32(out, 0x00bf6760);
    m.w32(u32(out + 4), m.u32(u32(e + 4)));
    m.w32(u32(out + 8), m.u32(u32(e + 8)));
    return out;
  });
  def(0x006315f0, 2, 'u32', (R, t, out, i) => {
    const m = R.m, E = R.sp;
    out = u32(out);
    save(R, u32(E - 4), 'esi');
    m.w32(u32(E - 4), 0);
    caller(R, u32(E - 8), regs(R, { esi: out })).X(u32(t), 0x24, out, i);
    return out;
  });

  // small methods: 00432b00 (ret 4) and 00526620 the dword +8; 00649c00 the
  // table of its date (+8); 005d7d20, 007d3b70 (a place; ret 4) free what is
  // there; 006bfae0, 00677160 (its flags; ret 4) an end
  def(0x00432b00, 1, 'u32', (R, t, v) => { R.m.w32(u32(u32(t) + 8), v); return u32(v); });
  def(0x00526620, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 8)));
  const DATES = 0x00ab53bc;
  def(0x00649c00, 0, 'u32', (R, t) => { R.m.w32(u32(u32(t) + 8), DATES); return eaxIn(R); });
  const freeAt = (keep, end) => (R, _, at_) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at_));
    save(R, E, ...keep);
    const r = regs(R, keep.length === 2 ? { esi: x, edi: u32(at_) } : { esi: u32(at_) });
    r.eax = x;
    const c = caller(R, u32(E - 4 * keep.length), r);
    if (x === 0) { h('free:0'); return 0; }                                 // untested
    end(m, c, x);
    c.A(DELETE, null, x);
    m.w32(u32(at_), 0);
    return r.eax;
  };
  def(0x005d7d20, 1, 'u32', freeAt(['esi', 'edi'], (m, c, x) => c.A(0x00649c00, x)));
  def(0x007d3b70, 1, 'u32', freeAt(['esi'], (m, c, x) => m.w32(x, DATES)));
  def(0x006bfae0, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00afbb7c);
    m.w32(u32(t + 0x1c), DATES);
    m.w32(u32(t + 0x14), DATES);
    return DATES;
  });
  def(0x00677160, 1, 'u32', (R, t, f) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x006bfae0, t);
    if ((f & 1) !== 0) c.A(DELETE, null, t); else h('677178');              // untested
    return t;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayFin = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
