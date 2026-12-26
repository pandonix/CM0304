// W2C-N3: a new game's people completed (what the database leaves empty:
// 0072ea00 and under it), the managers' choices for their squads (00612a40),
// the days new players appear (00660bd0) and the injuries (0060eab0), ported
// from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 11).
//
// Conventions as in game-day-s10.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Locals are kept where the original has them. Branches the
// recorded calls do not take are marked untested (h(...) labels: the block's
// address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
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

  // the branches taken (labels; read by src/test/game-new-n3.test.js)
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

  // the thing of number n in a double list (at `list`: its first part up to
  // the count at +0x14, then the list it points to); 0 when there is none
  function pick(c, m, list, n) {
    const L = m.u32(list);
    if (i32(n) === -1) return (c.r.eax = 0);
    if (i32(n) < m.i32(u32(L + 0x14))) { h('pick:low'); return c.X(u32(L + 0xc), 0x24, n); } // untested
    const l = m.u32(L);
    return i32(n) < m.i32(u32(l + 8)) ? c.X(l, 0x24, n) : (c.r.eax = 0);
  }
  const inside = (v, a, b) => v >= a && v <= b;

  // ---- small ones ---------------------------------------------------------------

  // 0071e840, 00788720 (thiscall on a person's marks; the ability; ret 4):
  // the marks kept as numbers of their own against the ability
  for (const [a, first, n] of [[0x0071e840, 0x18, 25], [0x00788720, 0x20, 8]]) {
    def(a, 1, 'u32', (R, t, ca) => {
      const m = R.m;
      save(R, R.sp, 'esi', 'edi');
      let eax = 0;
      for (let i = 0; i < n; i++) {
        const p = u32(t + first + i);
        eax = div(Math.max(-0xc8, Math.min(0xc8, i16(m.i8(p) * 10 - ca))), 2);
        m.w8(p, eax);
      }
      return u32(eax);
    });
  }
  // 0071e890 (the number of a mark; ret 4): one of the places
  def(0x0071e890, 1, 'u32', (R, t, k) => lo(R.regs && R.regs.eax ? R.regs.eax : 0, inside(i8(k), 0x17, 0x1c) ? 1 : 0));

  // 0071e8b0 (thiscall on a player's marks; two players; ret 8): how far
  // apart the two are
  def(0x0071e8b0, 2, 'u32', (R, t, a, b) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp;
    t = u32(t); a = u32(a); b = u32(b);
    save(R, E, 'ebp', 'esi', 'edi');
    r.esi = b; r.ebp = t;
    const q = r.edi = c.X(b, 0x80);
    if (a === 0) { h('e99a'); return 0; }                                   // untested
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    const va = i16(c.X(a, 4));
    r.ebx = u32(va);
    const d = Math.abs(va - i16(c.X(b, 4)));
    m.w32(u32(E + 8), d);
    r.ebx = u32(va - i16(r.eax));
    let sum = i32(c.ftol(0x0071e900, d * f64(m, 0x00adb650)));
    const gk = m.u8(u32(t + 0xc));
    m.w8(u32(E + 8), gk);
    if (gk === 0x14 && m.u8(u32(q + 0xc)) === gk) { h('e913'); return 0; }
    for (let i = 0; i < 0x41; i++) {
      const y = m.i8(u32(q + 0xc + i));
      if (!inside(y, 1, 0x14)) { sum += 0x64; continue; }
      const x = m.i8(u32(t + 0xc + i));
      if (inside(x, 1, 0x14)) sum += Math.abs(x - y) * (i === 0 ? 0x3e8 : i <= 0xb ? 0x19 : 0x10);
    }
    return u32(sum);
  }));
  // 00788770 (the same for people who are not players)
  def(0x00788770, 2, 'u32', (R, t, a, b) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp;
    t = u32(t); a = u32(a); b = u32(b);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    r.esi = b; r.edi = t;
    const q = r.ebx = c.X(b, 0x1c);
    const va = i16(c.X(a, 0));
    r.ebp = u32(va);
    const d = Math.abs(va - i16(c.X(b, 0)));
    m.w32(u32(E + 8), d);
    r.ebp = u32(va - i16(r.eax));
    let sum = i32(c.ftol(0x007887b3, d * f64(m, 0x00adb650)));
    for (let i = 0; i < 0x1c; i++) {
      const y = m.i8(u32(q + 0xc + i));
      if (!inside(y, 1, 0x14)) { sum += 0x64; continue; }
      const x = m.i8(u32(t + 0xc + i));
      if (inside(x, 1, 0x14)) sum += Math.abs(x - y) << 4;
    }
    return u32(sum);
  }));
  // 007559d0 (thiscall on a club): its first squad's +0x38
  def(0x007559d0, 0, 'u32', (R, t) => run(R, R.sp - 4, (c, r, m) => {
    t = u32(t);
    save(R, R.sp, 'esi');
    r.esi = 0;
    if (m.i8(u32(t + 0x60)) <= 0) return 0;                                 // untested
    const x = c.X(u32(t + 0x58), 0x24, 0);
    return x === 0 ? 0 : m.u32(u32(x + 0x38));
  }));
  // 00798160, 007986f0, 00798710 (thiscall on a part of a person): passed on
  // to the whole
  const whole = (R, t) => u32(t - R.m.u32(u32(t - 4)) - 0x18);
  def(0x00798160, 0, 'u32', (R, t) => R.port(0x007602c0)(R, whole(R, t)));
  for (const [a, to] of [[0x007986f0, 0x00726bc0], [0x00798710, 0x00726bf0]]) {
    def(a, 1, 'u32', (R, t, v) => {                                         // (a byte put there: al keeps it)
      R.port(to)(R, whole(R, t), v);
      return lo((R.regs && R.regs.eax) || 0, v);
    });
  }

  // ---- people who are not players ---------------------------------------------------

  // 00788820 (thiscall on the marks; the person; ret 4): the eight marks
  // that depend on the ability evened out, twice
  def(0x00788820, 1, 'u32', (R, t, p) => run(R, R.sp - 0x74, (c, r, m) => {
    const E = R.sp, S = c.esp, FL = u32(S + 0x20), W = u32(S + 0x3c);
    t = u32(t); p = u32(p);
    const w = i => m.i16(u32(W + 2 * i)), ww = (i, v) => m.w16(u32(W + 2 * i), v);
    const f = i => m.u8(u32(FL + i)), wf = (i, v) => m.w8(u32(FL + i), v);
    for (let i = 0; i < 7; i++) m.w32(u32(FL + 4 * i), 0);
    m.w32(u32(S + 0x1c), u32(t + 0xc));
    save(R, u32(E - 0x64), 'esi', 'ebx', 'ebp', 'edi');
    for (let i = 0; i < 0x1c; i++) ww(i, m.i8(u32(t + 0xc + i)));
    for (let k = 2; k > 0; m.w32(u32(S + 0x18), --k)) {
      m.w32(u32(S + 0x18), k);
      m.w32(u32(S + 0x14), 0x28);
      let sum, cnt, best;
      for (;;) {
        const lim = m.i16(u32(S + 0x14));
        sum = 0; cnt = 0; best = NONE & 0xff;
        for (let i = 0x14; i <= 0x1b; i++) {
          if (Math.abs(w(i)) <= lim) { sum += w(i); cnt++; wf(i, 1); continue; }
          wf(i, 0);
          if (i === 0x1a) best = 0x1a;
        }
        m.w8(u32(S + 0x13), cnt);
        m.w8(u32(S + 0x12), best);
        if (cnt >= 6) break;
        m.w32(u32(S + 0x14), u32(m.u32(u32(S + 0x14)) + 0xa));
      }
      if (i8(best) > -1) { h('88fe'); wf(best, 1); }
      const add = -5 - div(sum, cnt);
      r.ebp = u32(add);
      for (let i = 0x14; i <= 0x1b; i++) {
        if (i === best) continue;
        r.ebx = lo(r.ebx, i); r.esi = i;
        if (f(i) !== 0) ww(i, Math.max(-0x7d, Math.min(0x7d, i16(w(i) + add)))); else wf(i, 1);
        r.edi = p;
        const kind = slot => { const v = c.X(vb(m, p), slot); return c.A(0x00722650, null, v) & 0xff; };
        if (kind(0x9c) === 0 && kind(0x88) === 0) continue;
        if (i === 0x1a) ww(i, Math.max(w(i), 0)); else ww(i, Math.min(w(i), -0x50));
      }
      // (00788a00: a third step whose count is always 0)
    }
    for (let i = 0; i < 0x1c; i++) m.w8(u32(t + 0xc + i), m.u8(u32(W + 2 * i)));
    return u32(W + 0x38);
  }));

  // 00788b10 (thiscall on the marks; the person, the generator; ret 8): the
  // marks not known filled in, from the person of 250 taken at random most
  // like this one
  def(0x00788b10, 2, 'u32', (R, t, p, g) => run(R, R.sp - 0x1c, (c, r, m) => {
    const E = R.sp, S = c.esp;
    t = u32(t); p = u32(p); g = u32(g);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const b = o => m.i8(u32(t + o)), wb = (o, v) => m.w8(u32(t + o), v);
    const rnd = n => c.rnd(g, n);
    r.ebp = t; r.edi = g;
    const people = m.u32(u32(m.u32(m.u32(PEOPLE)) + 8));
    m.w32(u32(S + 0x14), people);
    m.w32(u32(S + 0x10), 0);
    if (b(0xf) === 0) {
      const nat = r.esi = c.X(vb(m, p), 0x60);
      if (nat !== 0) {
        const zone = m.u32(u32(nat + 0x8c));
        let v;
        if ((zone !== 0 && c.X(zone, 8) === 0xe) || c.X(nat, 8) === 0x312) { h('8b75'); v = 0xd - rnd(0xe); r.ebx = lo(r.eax, v); v += rnd(8); } else { h('8b84'); v = 5 - rnd(5); r.ebx = lo(r.eax, v); v += rnd(7); }
        r.ebx = lo(r.ebx, v);
        wb(0xf, v);
      }
    }
    // one mark from an ability: kept in 1 .. 20
    const put = (a, v) => {
      v = i8(v);
      r.ebx = lo(r.ebx, v);
      if (v < 1) m.w8(a, rnd(8) + 1); else m.w8(a, Math.min(v, 0x14));
    };
    let some = false;
    for (let i = 0; i < 0x1c && !some; i++) some = b(0xc + i) !== 0;
    if (some) {
      let like = r.ebx = 0;
      for (let k = 0xfa; k > 0; k--) {
        m.w32(u32(E + 8), k);
        const x = pick(c, m, PEOPLE, rnd(people));
        const q = r.esi = c.A(0x00722010, x);
        if (q === 0 || i16(c.X(q, 0)) < 1 || i16(c.X(q, 0)) > 0xc8) continue;
        const d = c.A(0x00788770, t, p, q);
        if (i32(d) < m.i32(u32(S + 0x10)) || like === 0) { like = r.ebx = q; m.w32(u32(S + 0x10), d); }
      }
      m.w32(u32(E + 8), like);
      if (like !== 0) {
        h('8c56');
        const q = r.ebx = c.X(like, 0x1c);
        r.eax = m.u32(p);
        let mine = c.X(p, 0);
        if (!inside(i16(mine), 1, 0xc8)) { h('8c7a'); m.w32(u32(S + 0x10), mine); mine = u32(rnd(0x64) + 1); } // untested
        r.esi = mine;
        m.w32(u32(S + 0x10), mine);
        let his = c.X(like, 0);
        if (!inside(i16(his), 1, 0xc8)) his = mine;                         // untested
        m.w32(u32(E + 8), his);
        m.w32(u32(S + 0x18), u32(q - t));
        for (let i = 0; i < 0x1c; i++) {
          const a = r.esi = u32(t + 0xc + i);
          m.w32(u32(S + 0x14), 0x1c - i);
          if (inside(m.i8(a), 1, 0x14)) continue;
          const y = m.i8(u32(q + 0xc + i));
          let v;
          if (inside(y, 1, 0x14)) { h('8cdf'); v = div(i16(mine) - i16(his), 10) + y; } else { h('8d0d'); v = div(i16(c.X(p, 0)), 10) - 3; }
          r.ebx = u32(v);
          v += rnd(6);
          if (inside(y, 1, 0x14)) v -= 3;
          put(a, v);
        }
        m.w32(u32(S + 0x14), 0);
      } else {
        h('8d6b');                                                          // untested
        for (let i = 0; i < 0x1c; i++) {
          const a = r.esi = u32(t + 0xc + i);
          m.w32(u32(E + 8), 0x1c - i);
          if (inside(m.i8(a), 1, 0x14)) continue;
          const v = div(i16(c.X(p, 0)), 10) - 3;
          r.ebx = u32(v);
          put(a, v + rnd(7));
        }
        m.w32(u32(E + 8), 0);
      }
    }
    // the marks of those who do one thing
    r.esi = p;
    const kind = f => { const v = c.X(vb(m, p), 0x9c); return (c.A(f, null, v) & 0xff) !== 0 && rnd(0x64) !== 0; };
    // a mark over the limit made anew
    const cap = (o, lim, n) => { if (b(o) > lim) wb(o, rnd(n) + 1); };
    let last = false;
    if (kind(0x00722640)) {
      h('8e12');
      const low = b(0x22) < 5;
      wb(0xd, 1); wb(0x26, 1);
      if (low) wb(0x22, rnd(5) + 4);
      if (b(0x23) < 4) wb(0x23, rnd(5) + 3);
      cap(0x20, 8, 8); cap(0x21, 8, 8); cap(0xe, 5, 5); cap(0xf, 5, 5);
      last = true;
    } else if (kind(0x00722620)) {
      h('8ec9');
      wb(0xd, 1); wb(0x26, 1);
    } else if (kind(0x00722650)) {
      h('8f0c');
      const low = b(0x26) < 5;
      wb(0xd, 1);
      if (low) wb(0x26, rnd(0xa) + 4);
      for (const o of [0x20, 0x21, 0xe, 0xf, 0x22, 0x23]) cap(o, 5, 5);
      last = true;
    }
    if (last) cap(0x13, 5, 5);
    // one person has two marks of his own; nine others are looked for too,
    // and nothing is done for them (00788fdc .. 007890d2)
    const id = c.X(vb(m, p), 8);
    if (id === 0x1ed3bf) { h('8fc8'); wb(0xf, 7); wb(0xc, 0x11); }          // untested
    return lo(id, 1);
  }));

  // what the three kinds of people begin with (thiscall; a date, a
  // generator): the job, when there is none (the same part of 00768150 and
  // 00790300)
  function job(c, m, t, none) {
    const p = () => vb(m, t);
    if (c.x(p(), 0x9c) !== 0) return;
    if (c.x(p(), 0x88) !== 0) {
      h('job:88');
      c.r.edi = m.u32(p());
      c.X(p(), 0x1e8, c.X(p(), 0x88));
    } else { h('job:none'); c.X(p(), 0x1e8, none); }
  }

  // 00790300 (thiscall on a person's part; a date, the generator; ret 8)
  def(0x00790300, 2, 'u32', (R, t, date, g) => run(R, R.sp - 0x10, (c, r, m) => {
    const E = R.sp, TMP = u32(E + 4);
    t = u32(t); date = u32(date); g = u32(g);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const p = () => vb(m, t), rnd = n => c.rnd(g, n);
    const w = o => m.i16(u32(t + o)), ww = (o, v) => m.w16(u32(t + o), v);
    const rep = slot => m.i16(u32(c.X(p(), slot) + 0x48));
    r.esi = t;
    job(c, m, t, 2);
    r.edi = date;
    const age = i8(c.X(p(), 0x28, date));
    r.ebp = g;
    if (!inside(age, 0x15, 0x55)) {
      h('038e');
      r.edi = lo16(r.edi, m.u16(u32(date + 6)));
      r.edi = u32(r.edi - rnd(0x19));
      r.edi = u32(r.edi - 0x23);
      const day = rnd(0x16d), b = vb(m, t, 8);
      m.w16(u32(b + 0x18), day);
      m.w16(u32(b + 0x1a), r.edi);
    }
    for (const o of [0xa, 0xc, 8]) ww(o, w(o) * 0x32);
    r.ebx = 1;
    const ok = o => inside(w(o), 1, 0x2710);
    const clamp = o => ww(o, Math.max(1, Math.min(0x2710, w(o))));
    const part = (ra, v, k) => { m.w32(TMP, v); return c.ftol(ra, v * f64(m, k)); };
    // the first figure (+0xa): another one, the club's, the nation's
    if (!ok(0xa)) {
      if (ok(8)) { h('0402'); ww(0xa, w(8)); } else if (ok(0xc)) { h('0417'); ww(0xa, w(0xc)); } else if (c.X(p(), 0x90) !== 0) { h('0435'); ww(0xa, rep(0x90)); } else if (c.X(p(), 0x84) !== 0) { h('046b'); ww(0xa, rep(0x84)); } else { h('0489'); ww(0xa, 1); }
      clamp(0xa);
    }
    if (!ok(8)) {
      if (ok(0xa)) { h('04d7'); ww(8, w(0xa)); } else if (ok(0xc)) { h('04ef'); ww(8, w(0xc)); /* untested */ } else if (c.X(p(), 0x90) !== 0) { h('0510'); ww(8, part(0x0079053b, rep(0x90), 0x00afbe08)); /* untested */ } else if (c.X(p(), 0x84) !== 0) { h('0559'); ww(8, part(0x00790584, rep(0x84), 0x00adb570)); /* untested */ } else { h('058a'); ww(8, 1); /* untested */ }
      clamp(8);
    }
    if (!ok(0xc)) {
      if (ok(0xa)) { h('05d8'); ww(0xc, part(0x007905ee, w(0xa), 0x00ab5ec8)); } else if (ok(8)) { h('0606'); ww(0xc, part(0x0079061c, w(8), 0x00ab5ec8)); /* untested */ } else if (c.X(p(), 0x90) !== 0) { h('063d'); ww(0xc, part(0x00790668, rep(0x90), 0x00ab6d28)); /* untested */ } else if (c.X(p(), 0x84) !== 0) { h('0686'); ww(0xc, rep(0x84)); /* untested */ } else { h('06a4'); ww(0xc, 1); /* untested */ }
      clamp(0xc);
    }
    let same = true;
    if (c.X(p(), 0x90) !== 0) {
      const b = r.edi = p();
      const home = c.A(0x0074d2f0, c.X(b, 0x90));
      m.w32(TMP, home);
      same = c.X(b, 0x60) === home;
    }
    if (same) { h('071e'); ww(8, w(0xa)); }
    // the ability, and what it can become
    if (!inside(w(0xe), 1, 0xc8)) {
      if (c.X(p(), 0x90) !== 0) { h('0751'); ww(0xe, div(rep(0x90), 0x32)); } else if (c.X(p(), 0x84) !== 0) { h('0798'); ww(0xe, div(rep(0x84), 0x32)); } else { h('07c3'); ww(0xe, rnd(0x64) + 1); }
    }
    if (!inside(w(0x10), 1, 0xc8)) {
      h('07e0');
      const v = rnd(0xc8) + 1;
      ww(0x10, w(0xe) > i16(v) ? w(0xe) : v);
    }
    const marks = () => m.u32(u32(t + 0x30));
    const got = c.a(0x00788b10, marks(), t, g);
    r.edi = NONE;
    if (got === 0) m.w32(u32(marks() + 8), NONE);                           // (it always gives 1)
    if (c.x(p(), 0x9c) === 0 && c.x(p(), 0x88) === 0) {
      // the job looked for: from the marks
      h('084d'); // untested
      const player = c.A(0x00722050, p()) !== 0, at0 = u32(vb(m, t, 8) + 0x3c), q = marks(), b = o => m.i8(u32(q + o));
      if (player) { h('0860'); m.w8(at0, 1); } else if (m.u32(u32(q + 8)) === NONE) { h('0877'); m.w8(at0, 2); } else { // untested
        const v = b(0x27) > 0xa && b(0x25) > 0xa ? 0x10 : b(0x20) > 6 || b(0x21) > 6 ? 2 : b(0x26) > 0xa ? 0xc : 0xe;
        h('job:' + v);
        m.w8(at0, v);
      }
    }
    c.A(0x00788720, marks(), m.u16(u32(t + 0xe)));
    return c.A(0x00788820, marks(), t);
  }));

  // 00797e00 (thiscall on a person's part; a date, the generator; ret 8):
  // the third kind
  def(0x00797e00, 2, 'u32', (R, t, date, g) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp;
    t = u32(t); date = u32(date); g = u32(g);
    save(R, E, 'ebx', 'esi', 'edi');
    r.esi = t;
    const p = () => vb(m, t), rnd = n => c.rnd(g, n);
    c.X(p(), 0x1e8, 0x20);
    c.X(p(), 0x1e0, 0x20);
    r.edi = date;
    const age = i8(c.X(p(), 0x28, date));
    r.ebx = g;
    if (!inside(age, 0x1c, 0x46)) {
      h('7e53');
      r.edi = lo16(r.edi, m.u16(u32(date + 6)));
      r.edi = u32(r.edi - rnd(0x16));
      r.edi = u32(r.edi - 0x21);
      m.w16(u32(t + 0x18), rnd(0x16d));
      m.w16(u32(t + 0x1a), r.edi);
    }
    // eax as the original leaves it: a word loaded, or a number and one more
    const word = (o, k, max, n) => {
      const v = i16(m.i16(u32(t + o)) * k);
      r.eax = lo16(r.eax, v);
      m.w16(u32(t + o), v);
      if (!inside(v, 1, max)) { h('w' + o.toString(16)); rnd(n); r.eax = u32(r.eax + 1); m.w16(u32(t + o), r.eax); }
    };
    word(0xb8, 0x32, 0x2710, 0xbb8);
    word(0xb4, 1, 0xc8, 0x64);
    word(0xb6, 1, 0xc8, 0x64);
    for (let o = 0xba; o <= 0xc0; o++) {
      const v = m.i8(u32(t + o));
      r.eax = lo(r.eax, v);
      if (!inside(v, 1, 0x14)) { rnd(0x14); r.eax = lo(r.eax, r.eax + 1); m.w8(u32(t + o), r.eax); }
    }
    return r.eax;
  }));

  // ---- players --------------------------------------------------------------------

  // 006b6ba0 (thiscall on a player's marks; the player; ret 4): the marks
  // that depend on the ability evened out, twice
  def(0x006b6ba0, 1, 'u32', (R, t, p) => run(R, R.sp - 0xf8, (c, r, m) => {
    const E = R.sp, S = u32(E - 0xfc), FL = u32(S + 0x34), W = u32(S + 0x78);
    t = u32(t); p = u32(p);
    const w = i => m.i16(u32(W + 2 * i)), ww = (i, v) => m.w16(u32(W + 2 * i), v);
    const f = i => m.u8(u32(FL + i)), wf = (i, v) => m.w8(u32(FL + i), v);
    save(R, u32(E - 0xec), 'ebx', 'esi', 'edi');
    r.esi = p; r.edi = t;
    m.w32(u32(S + 0x14), t);
    const q = c.X(vb(m, p), 0x1d4);
    r.ebx = 0;
    m.w32(u32(S + 0x30), q);
    if (q !== 0) { h('6bd4'); c.A(0x007997d0, q, vb(m, p), u32(q + 8)); }
    for (let i = 0; i < 0x40; i += 4) m.w32(u32(FL + i), 0);
    m.w8(u32(FL + 0x40), 0);
    for (let i = 0; i < 0x41; i++) ww(i, m.i8(u32(t + 0xc + i)));
    save(R, u32(E - 0xf8), 'ebp');
    c.esp = S;
    const N = u32(S + 0x18), SUM = u32(S + 0x1c), LIM = u32(S + 0x20);
    for (let k = 0; k < 2; k++) {
      m.w8(u32(S + 0x11), k);
      let n = 0, more = 0, sum, cnt, best;
      m.w32(LIM, 0x1e);
      for (;;) {
        const lim = m.i16(LIM);
        sum = 0; cnt = 0; best = -1;
        for (let i = 0xc; i < 0x25; i++) {
          if (Math.abs(w(i)) <= lim) { sum += w(i); cnt++; wf(i, 1); continue; }
          wf(i, 0);
          if (best === -1 || w(i) > w(best)) best = i;
        }
        m.w32(u32(S + 0x28), sum);
        m.w8(u32(S + 0x13), cnt);
        m.w8(u32(S + 0x12), best);
        if (cnt >= 0xc) break;
        m.w32(LIM, u32(m.u32(LIM) + 5));
      }
      if (best > -1) wf(best, 1);
      const add = -15 - div(sum, cnt);
      const field = m.i16(W) < 0xf;
      for (let i = 0xc; i < 0x25; i++) {
        m.w8(u32(S + 0x2c), i);
        if (i === best) continue;
        const v = w(i);
        if (f(i) !== 0) ww(i, Math.max(-0x7d, Math.min(0x7d, i16(v + add)))); else if (k === 0 && v > 0 && field) {
          n++;
          if (i === 0xd || i === 0xe) { h('6d62'); m.w32(u32(S + 0x24), v); more += ftol(v * f64(m, 0x00bee868)); } else more += v;
        } else wf(i, 1);
        if (field) {
          r.eax = m.u32(u32(S + 0x2c));
          if (c.a(0x0071e890, t, r.eax) !== 0) ww(i, 0xff88);
        }
      }
      m.w8(u32(S + 0x2c), 0x25);
      m.w32(N, n);
      m.w32(SUM, more);
      if (n > 1 && more > 0x5e) {
        h('6de9');
        for (let i = 0xc; i < 0x25; i++) if (f(i) === 0) ww(i, Math.max(0, i16(w(i) - div(more - 0x5e, n))));
      }
    }
    m.w8(u32(S + 0x11), 2);
    c.esp = u32(E - 0xf8);
    for (let i = 0xc; i < 0x25; i++) m.w8(u32(t + 0xc + i), m.u8(u32(W + 2 * i)));
    let eax = u32(t + 0xc);
    if (m.u8(eax) === 0x14) {
      h('6e6e');
      const b = o => m.i8(u32(t + o));
      const less = (n, ...l) => { eax = u32(div(l.reduce((s, o) => s + b(o), 0), n)); for (const o of l) m.w8(u32(t + o), b(o) - eax); };
      less(2, 0x23, 0x2d);
      less(3, 0x29, 0x2a, 0x2c);
      m.w8(u32(E - 0xeb), b(0x24));
      less(3, 0x24, 0x25, 0x26);
    }
    if (q === 0) return eax;
    c.esp = u32(E - 0xec);
    Object.assign(r, { ebx: c.r0.ebx, esi: c.r0.esi, edi: c.r0.edi });
    return c.A(0x007995c0, q, vb(m, p), u32(q + 8));
  }));

  // 0071eee0 (thiscall on a player's marks; the player, the age, the
  // generator; ret 0xc): where he plays, his feet, then the marks not known,
  // from the player of 250 taken at random most like this one
  // the places (words 0 .. 0xb): the first is the goalkeeper's; NEAR: the
  // marks that count little in a goalkeeper (the original's three tables)
  const NEAR = new Set([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 36, 39, 40, 41, 42]);
  def(0x0071eee0, 3, 'u32', (R, t, p, age, g) => run(R, R.sp - 0xb0, (c, r, m) => {
    const E = R.sp, S = c.esp, W = u32(S + 0x20);
    t = u32(t); p = u32(p); g = u32(g);
    save(R, u32(E - 0xa0), 'ebx', 'ebp', 'esi', 'edi');
    const w = i => m.i16(u32(W + 2 * i)), ww = (i, v) => m.w16(u32(W + 2 * i), v);
    const rnd = n => c.rnd(g, n), a = o => m.i8(u32(t + o));
    const ok = v => inside(v, 1, 0x14);
    m.w32(u32(S + 0x1c), t);
    const people = m.u32(u32(m.u32(m.u32(PEOPLE)) + 8));
    m.w32(u32(S + 0xa4), people);
    m.w32(u32(S + 0x14), 0);
    for (let i = 0; i < 0x41; i++) ww(i, a(0xc + i));
    r.esi = g;
    // the places. d3, d4: the registers that hold the 4th and the 5th
    let d3, d4;
    const keeper = () => { for (const i of [1, 2, 3, 5, 6, 10, 11, 9]) ww(i, 1); ww(0, 0x14); d4 = 1; };
    const some = () => i8(rnd(0xf) + 6);                                    // 6 .. 20
    // what is left to do after the first choice: 0 from 0071f3fd on, 1 from
    // 0071f694 on, 2 from 0071f6b0 on, 3 from 0071f409 on
    const first = () => {
      if (w(0) >= 0xf) { h('ef3b'); keeper(); ww(4, 1); d3 = 1; } else { d4 = w(4); d3 = w(3); }
      let best = -1;
      for (let i = 0; i <= 7; i++) {
        const v = w(i);
        if (v === 0x14) {
          h('efe7:' + i);
          if (i === 7 || i === 3) d4 = 0x14; else if (i === 5) { if (d4 < w(6)) ww(6, 0x14); else d4 = 0x14; }
          return 0;
        }
        if (v > 5 && v < 0x14 && (best === -1 || v > w(best))) best = i;
      }
      if (best > -1) {
        ww(best, 0x14);
        d4 = w(4);
        if (best === 7) { h('efd9'); if (d4 !== 1) d4 = 0x14; else if (w(2) !== 1) ww(2, 0x14); } // untested
        return 0;
      }
      if (rnd(0x14) === 0 && w(0) !== 1) { h('f041'); keeper(); return 2; } // untested
      const n = i16(rnd(w(6) === 1 ? 0x8e : 0xb6));
      const [v1, v2, v5, v6, v7] = [w(1), w(2), w(5), w(6), w(7)].map(v => v !== 1);
      const v3 = d3 !== 1, v4 = d4 !== 1;
      if (n < 1 && v1) { h('f0a1'); ww(1, 0x14); return 0; }                // untested
      if (n < 7 && v2 && v1) { h('f0c2'); ww(1, some()); ww(2, 0x14); return 0; } // untested
      if (n < 0xb && v1 && v3 && v2) { h('f0f7'); ww(1, some()); ww(3, some()); ww(2, 0x14); return 0; } // untested
      if (n < 0xf && v1 && v7 && v2) { h('f142'); ww(1, some()); ww(7, some()); ww(2, 0x14); return 0; } // untested
      if (n < 0x10 && v1 && v3 && v4) { h('f18b'); ww(1, some()); ww(3, some()); some(); d4 = 0x14; return 0; } // untested
      if (n < 0x11 && v1 && v7 && v4 && v2) { h('f1e0'); ww(1, some()); ww(7, some()); d4 = some(); ww(2, 0x14); return 0; } // untested
      if (n < 0x25 && v2) { h('f233'); ww(2, 0x14); return 0; } // untested
      if (n < 0x31 && v3 && v2) { h('f24f'); ww(3, some()); ww(2, 0x14); return 0; }
      if (n < 0x3d && v7 && v2) { h('f27f'); ww(7, some()); ww(2, 0x14); return 0; } // untested
      if (n < 0x49 && v7 && v4 && v2) { h('f2b4'); ww(7, some()); d4 = some(); ww(2, 0x14); return 0; }
      if (n < 0x55 && v3 && v4 && v2) { h('f2f8'); ww(3, some()); d4 = some(); ww(2, 0x14); return 0; }
      if (n < 0x56 && v6 && v2) { h('f328'); ww(6, some()); ww(2, 0x14); return 0; } // untested
      if (n < 0x65 && v3 && v4) { h('f358'); ww(3, some()); d4 = 0x14; return 0; }
      if (n < 0x67 && v3 && v5 && v4) { h('f38b'); ww(3, some()); ww(5, some()); d4 = 0x14; return 0; } // untested
      if (n < 0x6a && v7 && v5 && v4) { h('f3d1'); ww(7, some()); ww(5, some()); d4 = 0x14; return 0; } // untested
      if (n < 0x7e && v4) { h('f437'); d4 = 0x14; return 0; }
      if (n < 0x8c && v5 && v4) { h('f44c'); ww(5, some()); d4 = 0x14; return 0; } // untested
      if (n < 0x8e && v6 && v5 && v4) { h('f477'); ww(6, some()); ww(5, some()); d4 = 0x14; return 0; } // untested
      if (n < 0x8f && v6 && v4) { h('f4a0'); ww(6, some()); d4 = 0x14; return 0; } // untested
      if (n < 0x95 && v4 && v5) { h('f4c9'); d4 = 0x14; ww(5, 0x14); return 0; } // untested
      if (n < 0x9b && v5 && v6) { h('f4e8'); ww(5, 0x14); ww(6, some()); return 0; }
      if (n < 0xa1 && v6 && v5) { h('f518'); ww(6, 0x14); ww(5, some()); return 0; }
      if (v2) { h('f217'); ww(2, 0x14); return 0; } // untested
      if (v4) { h('f543'); d4 = 0x14; return 0; } // untested
      if (v6) { h('f551'); ww(6, 0x14); return 0; } // untested
      if (w(0) !== 1) { h('f564'); ww(0, 0x14); return 1; } // untested
      h('f570'); // untested
      d4 = 0x14;
      return 3;
    };
    // the sides (words 9, 0xa, 0xb)
    const sides = () => {
      if (w(1) >= 0xf) { h('f419'); ww(0xb, Math.max(w(0xb), 0xf)); } else if (w(7) >= 0xf && w(9) < 0xf && w(0xa) < 0xf) {
        h('f595');
        if (i32(rnd(0xa)) >= 3) { ww(9, 0x14); return; }
        ww(0xa, 0x14);
      }
      if (w(9) === 1) { if (w(0xa) === 1 && w(0xb) === 1) { h('f5cb'); ww(0xb, 0); } } else if (w(9) >= 0x14) return; // untested
      for (;;) {
        if (w(0xa) >= 0x14 || w(0xb) >= 0x14) return;
        let v = w(0xb);
        if (v !== 1 && (i32(rnd(0xb)) < 4 || i32(rnd(v)) > 5)) ww(0xb, 0x14);
        v = w(0xa);
        if (v !== 1 && (i32(rnd(0xb)) > 8 || i32(rnd(v)) > 5)) ww(0xa, 0x14);
        v = w(9);
        if (v !== 1 && (i32(rnd(0xb)) < 4 || i32(rnd(v)) > 5)) { ww(9, 0x14); return; }
        if (v >= 0x14) return;                                              // untested
      }
    };
    const go = first();
    if (go !== 2) {
      if (go === 3 || (go === 0 && w(0) !== 0x14)) sides();
      if (w(5) >= 0xf && d4 < 0xf && w(0xb) < 0xf) { h('f6ad'); d4 = w(5); }
    }
    const five = w(5);
    d4 = i8(Math.max(d4, div(five, 2)));
    ww(4, d4);
    const back = i8(Math.max(w(2), div(w(1), 2)));
    ww(2, back);
    if (w(1) === 0x14 && w(3) < 0x14 && d4 < 0x14 && back < 0x14) { h('f70a'); ww(2, 0x14); }
    if (w(6) >= 0xf && w(0xb) < 0xf) {
      h('f71f');
      const x = i8(rnd(0xb) + 0xa), y = i8(rnd(7) + 0xe);
      ww(5, y > w(5) ? y : i8(five));
      ww(4, x > d4 ? x : i8(d4));
    }
    // the feet (words 0x25 and 0x26)
    const foot = () => i8(rnd(rnd(0xf)) + 1);
    const RIGHT = 0x26, LEFT = 0x25;
    const feet = () => {
      const both = () => {                                                  // 0071f7ec
        if (!ok(w(LEFT))) { h('f7f7'); ww(LEFT, foot()); }
        if (w(LEFT) === 0x14 || w(RIGHT) === 0x14) return;
        if (rnd(4) === 0) { h('f88b'); ww(LEFT, 0x14); } else { h('f82a'); ww(RIGHT, 0x14); } // untested
      };
      const right = () => { if (!ok(w(RIGHT))) { h('f7d0'); ww(RIGHT, foot()); } both(); };   // 0071f7c5
      const x = w(LEFT), y = w(RIGHT);
      if (x === 0x14 || y === 0x14) return right();
      if (ok(x) && ok(y)) { h('f798'); if (y <= x) { ww(LEFT, 0x14); return right(); } ww(RIGHT, 0x14); return both(); }
      if (ok(y)) { h('f7ad'); ww(RIGHT, 0x14); return both(); }
      if (ok(x)) { h('f7bd'); ww(LEFT, 0x14); return right(); }
      if (w(0xa) > w(9)) { h('f841'); ww(LEFT, 0x14); ww(RIGHT, foot()); return right(); }
      h('f866');
      ww(RIGHT, 0x14);
      ww(LEFT, foot());
      return both();
    };
    feet();
    if (!ok(w(0x2b))) ww(0x2b, rnd(0xa) + 1);
    if (!ok(w(0x14))) { h('f8bf'); ww(0x14, rnd(w(6) === 0x14 || w(5) === 0x14 ? 0x14 : w(4) === 0x14 ? 0xf : 0xa) + 1); }

    // the others
    let some0 = false;
    for (let i = 0xc; i < 0x41 && !some0; i++) some0 = !ok(w(i));
    // a mark kept in 1 .. 20
    const put = (i, v) => { v = i8(v); if (v < 1) ww(i, i8(rnd(8) + 1)); else ww(i, Math.min(v, 0x14)); };
    // half of two throws
    const mean = ra => {
      const x = rnd(0x14), y = rnd(0x14), v = i32(x + y + 2);
      m.w32(u32(S + 0xa8), v);
      return c.ftol(ra, v * f64(m, 0x00ab5ec8));
    };
    // the marks that are low: a goalkeeper's NEAR ones, others' keeping
    const low = i => (w(0) >= 0xf ? NEAR.has(i) : inside(i, 0x17, 0x1c));
    if (some0) {
      if (m.u8(u32(t + 0xc)) === 0x14) {
        // (written to the marks themselves, which are written again below)
        h('f919');
        if (!ok(w(0x3b))) m.w8(u32(t + 0x47), rnd(0xc) + 8);
        if (!ok(w(0x34))) m.w8(u32(t + 0x40), rnd(0xc) + 8);
      }
      r.ebp = p;
      let like = r.ebx = 0;
      for (let k = 0xfa; k > 0; k--) {
        m.w32(u32(S + 0x18), k);
        const x = pick(c, m, PEOPLE, rnd(people));
        const q = r.edi = c.A(0x00722050, x);
        if (q === 0 || i16(c.X(q, 4)) < 1 || i16(c.X(q, 4)) > 0xc8) continue;
        const d = c.A(0x0071e8b0, t, p, q);
        if (i32(d) < m.i32(u32(S + 0x14)) || like === 0) { like = r.ebx = q; m.w32(u32(S + 0x14), d); }
      }
      m.w32(u32(S + 0x18), 0);
      if (like !== 0) {
        const q = c.X(like, 0x80);
        m.w32(u32(S + 0xac), q);
        let mine = r.edi = c.X(p, 4);
        m.w32(u32(S + 0xa4), mine);
        if (!inside(i16(mine), 1, 0xc8)) { h('fa2f'); mine = r.edi = u32(rnd(0x64) + 1); m.w32(u32(S + 0xa4), mine); }   // untested
        r.eax = m.u32(like);
        let his = c.X(like, 4);
        m.w32(u32(S + 0x18), his);
        if (!inside(i16(his), 1, 0xc8)) { his = mine; m.w32(u32(S + 0x18), his); }                                       // untested
        for (let i = 0xc; i < 0x41; i++) {
          m.w8(u32(S + 0x13), i);
          m.w32(u32(S + 0x14), i);
          if (ok(w(i))) {
            if (low(i)) ww(i, i8(Math.max(w(i) - 0xa, 1)));
            continue;
          }
          const y = m.i8(u32(q + 0xc + i));
          let v;
          if (ok(y)) {
            if (i < 0x25) v = div(i16(mine) - i16(his), 0xa) + y; else if (y <= 5) v = y + rnd(5); else if (y < 0xf) v = y; else v = y - rnd(4);
            v += rnd(6) - 3;
          } else if (i <= 0x25) { h('fbd6'); v = div(i16(c.X(p, 4)), 0xa) - 5; v += rnd(0xb); } else if (rnd(4) === 0) { h('fb95'); v = mean(0x0071fbc4); } else { h('fbc8'); v = rnd(0xb) + 5; }
          put(i, v);
          if (i === 0x2a || i === 0x3f) {
            const x = w(i);
            if (x < 0xc) ww(i, i8(rnd(0xd - x)) + x);
          } else if (i === 0x31 || i === 0x32 || i === 0x35) {
            if (i8(age) < 0x16 && w(i) > 0xf) { h('fcff'); ww(i, w(i) - i8(rnd(5))); }
          } else if (i === 0x3b && i8(age) < 0x1e && w(0x3b) < 8) {
            if (i16(c.X(p, 8)) > 0x64) { h('fc98'); ww(0x3b, i8(rnd(6) + 7)); } else {
              h('fcb6');
              ww(0x3b, i8(rnd(5) + w(0x3b)));
              if (i8(age) < 0x19 && w(0x3b) < 5) ww(0x3b, 5);
            }
          }
          if (low(i)) ww(i, i8(rnd(0xa) + 1));
        }
        m.w8(u32(S + 0x13), 0x41);
      } else {
        h('fda8');                                                          // untested
        for (let i = 0xc; i < 0x41; i++) {
          m.w8(u32(S + 0x13), i);
          if (ok(w(i))) continue;
          let v;
          if (i > 0x25) v = rnd(4) === 0 ? mean(0x0071fe0f) : rnd(0xb) + 5; else if (i === 0x22) v = rnd(0xc) + 1; else { v = div(i16(c.X(p, 4)), 0xa) - 3; v += rnd(7); }
          put(i, v);
          if (low(i)) ww(i, i8(rnd(5) + 1));
        }
        m.w8(u32(S + 0x13), 0x41);
      }
    }
    for (let i = 0; i < 0x41; i++) m.w8(u32(t + 0xc + i), m.u8(u32(W + 2 * i)));
    let eax = u32(W + 0x82);
    if (a(0xc) === 0x14 && a(0x40) < 4) { h('ff1b'); eax = rnd(6) + 5; m.w8(u32(t + 0x40), eax); }
    if ([0xc, 0xf, 0x10, 0x11, 0x12].every(o => a(0xe) >= a(o)) && a(0x17) >= a(0x15) && a(0x17) >= a(0x16)) { h('ff5a'); m.w8(u32(t + 0x4d), 1); }
    return lo(eax, 1);
  }));

  // 00768150 (thiscall on a player's part; a date, the generator; ret 8)
  def(0x00768150, 2, 'u32', (R, t, date, g) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp, TMP = u32(E - 4), S = u32(E - 0x14), REP = u32(E + 8);
    t = u32(t); date = u32(date); g = u32(g);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi', 'ebp');
    const p = () => vb(m, t), rnd = n => c.rnd(g, n);
    const w = o => m.i16(u32(t + o)), uw = o => m.u16(u32(t + o)), ww = (o, v) => m.w16(u32(t + o), v);
    const rep = () => m.i16(u32(c.X(p(), 0x90) + 0x48));
    const club = () => c.X(p(), 0x90) !== 0;
    const part = (ra, v, k) => { m.w32(TMP, v); return c.ftol(ra, v * f64(m, k)); };
    const D4 = 0x00bee850;
    r.esi = t;
    job(c, m, t, 1);
    c.esp = u32(E - 0x10);
    // what he can become: a few in thousands get one of the special values
    const young = i8(c.X(p(), 0x28, 0)) < 0x19;
    r.ebp = g;
    if (young && w(0x16) < 0x96) {
      if (rnd(0x7d0) === 0) { h('81ef'); ww(0x16, -2); } else if (rnd(0x2ee) === 0) { h('8207'); ww(0x16, -1); } else if (rnd(0x3e8) === 0) { h('821f'); ww(0x16, 0); }
    }
    const o8 = vb(m, t, 8);
    // (the day and the year the wrong way round, as in the original)
    if (m.u16(u32(o8 + 0x46)) < 0x7b7) { h('8235'); m.w16(u32(o8 + 0x46), 0x59); m.w16(u32(o8 + 0x44), 0x7cd); } // untested
    m.w8(u32(t + 0x28), 0xa);
    save(R, u32(E - 0x10), 'ebx');
    c.esp = S;
    let bl = 0;
    if (c.X(p(), 0x60) !== 0) bl = i8(div(m.i16(u32(c.X(p(), 0x60) + 0xbc)), 0x1f4));
    if (bl === 0) { h('8288'); bl = i8(rnd(0xa) + 1); }
    let al = club() ? i8(div(rep(), 0x1f4)) : i8(rnd(2) + 1);
    if (al === 0) { h('82e7'); al = i8(rnd(4) + 1); }
    m.w32(REP, al);
    const usual = Math.min(((al * 3 + bl) >> 2) * 0xa, 0x50);
    r.ebx = u32(usual);
    const ok = o => inside(w(o), 1, 0xc8);
    const clamp = o => ww(o, Math.max(1, Math.min(0xc8, w(o))));
    // the club he is at his nation's? (as 0074d2f0 gives it)
    const home = () => {
      const b = r.edi = p();
      const x = c.A(0x0074d2f0, c.X(b, 0x90));
      return [b, x];
    };
    if (!ok(0x10)) {
      let done = false;
      if (ok(0xe) && club()) {
        const [b, x] = home();
        m.w32(TMP, x);
        if (c.X(b, 0x60) === x) {
          h('8392');
          done = true;
          const v = uw(0xe) - i32(rnd(0xa));
          ww(0x10, i32(rnd(0xa)) + v);
          clamp(0x10);
        }
      }
      if (done) ; else if (ok(0x12)) {
        if (w(0x12) >= 0xb4) { h('840e'); ww(0x10, rnd(0xa) + 0xaa); } else { h('83f4'); ww(0x10, uw(0x12) - rnd(0xa) + 0x14); } // untested: 840e
      } else if (w(0x16) === -1 && w(0x14) > 0x64) { h('8428'); ww(0x10, rnd(0x28) + 0x3c); } else if (ok(0x14)) {
        if (w(0x14) > 0x4b) { h('844d'); ww(0x10, uw(0x14) - rnd(0x32)); } else { h('8461'); ww(0x10, rnd(0x19) + 1); }
      } else { h('846b'); ww(0x10, rnd(usual) + 1); if (w(0x10) > 0x19) ww(0x10, 0x19); }
      if (!club()) { h('84a7'); ww(0x10, part(0x007684be, w(0x10), D4)); }
      clamp(0x10);
    }
    if (!ok(0xe)) {
      if (ok(0x10)) {
        if (w(0x10) < 0xa) { h('8519'); ww(0xe, rnd(5) + 1); } else if (w(0x10) > 0xbe) { h('852e'); ww(0xe, rnd(0xa) + 0xb9); } else { h('853d'); const v = uw(0x10) - i32(rnd(0xa)); r.edi = u32(v); ww(0xe, v + i32(rnd(0xa))); } // untested: 852e
      } else if (ok(0x12)) {
        h('8568');                                                          // untested (+0x10 is in 1 .. 200 by now), as the next three
        if (w(0x12) > 0xb4) ww(0xe, rnd(0xa) + 0xb4); else ww(0xe, uw(0x12) - rnd(0xa) + 0x14);
      } else if (w(0x16) === -1) ww(0xe, rnd(0x14) + 0x50); else if (ok(0x14)) {
        if (w(0x14) > 0x32) ww(0xe, uw(0x14) - rnd(0x32)); else ww(0xe, rnd(0x19) + 1);
      } else ww(0xe, Math.max(i16(rnd(usual) + 1), 0x19));
      if (!club()) { h('8624'); ww(0xe, part(0x0076863b, w(0xe), D4)); }
      clamp(0xe);
    }
    if (!ok(0x12)) {
      // (+0xe is in 1 .. 200 by now: the ways from +0x10 on are untested)
      if (ok(0xe)) {
        if (w(0xe) > 0x64) { h('8694'); ww(0x12, part(0x007686aa, w(0xe), 0x00ab6c28)); } else { h('86af'); ww(0x12, rnd(3) + 1); }
      } else if (ok(0x10)) ww(0x12, w(0x10) < 0xaf ? part(0x007686e9, w(0x10), 0x00adb5d8) : part(0x00768701, w(0x10), 0x00ab6c28)); else if (ok(0x14)) ww(0x12, rnd(rnd(part(0x00768728, w(0x14), 0x00ab6c28))) + 1); else ww(0x12, Math.max(div(usual, 3), 5));
      if (!club()) { h('877c'); ww(0x12, part(0x00768793, w(0x12), D4)); }
      if (w(0x10) < 0x32 && w(0xe) < 0x32) { h('87a8'); ww(0x12, 1); } else if (club() && rep() < 0x1e46 && w(0x12) > 0xf && m.u8(u32(vb(m, t, 8) + 0x24)) < 2) {
        h('8807');
        if (rep() < 0xea6) { h('8820'); ww(0x12, 1); } else {
          const k = rep() < 0x1676 ? 0x00ab6c28 : 0x00ab5ec8, F = 0x00ab5ed8;
          h(k === 0x00ab6c28 ? '8844' : '885e');
          m.w32(TMP, w(0x12));
          ww(0x12, c.ftol(0x00768881, (w(0x12) - f64(m, F)) * f64(m, k) + f64(m, F)));
        }
      }
      clamp(0x12);
    }
    let same = true;
    if (club()) { const [b, x] = home(); r.ebx = x; same = c.X(b, 0x60) === x; }
    if (same) { h('88fa'); ww(0xe, w(0x10)); }
    // his age: a day of birth when it is not one a player can have
    r.edi = date;
    const ageR = c.X(p(), 0x28, date), age = i8(ageR);
    r.ebx = lo(r.ebx, age);
    m.w8(u32(E + 4), age);
    if (!inside(age, 0xd, 0x32)) {
      const year = m.u16(u32(date + 6));
      let y = null;
      if (c.x(p(), 0x13c) !== 0) { h('8944'); y = year - rnd(8) - 0x1f; } else if (age < 0xd && age > 8) {
        h('8965');                                                          // untested
        m.w16(u32(vb(m, t, 8) + 0x1a), year - 0xf);
      } else if (c.X(p(), 0x60) !== 0 && m.i32(u32(c.X(p(), 0x60) + 0xc8)) > 0xfa) { h('89b6'); y = year - rnd(4) - 0x11; } else { h('89ca'); y = year - rnd(0xf) - 0x12; } // untested
      if (y !== null) {
        r.edi = u32(y);
        const day = rnd(0x16d), b = vb(m, t, 8);
        m.w16(u32(b + 0x18), day);
        m.w16(u32(b + 0x1a), y);
      }
    }
    // what he can become (+0x16; -1 and -2: unusually much)
    {
      let v = w(0x16), n = null;                                            // n: +0x16 before the last look
      const most = () => {                                                  // 00768b52
        if (rnd(3) !== 0) { h('8b61'); return rnd(0x29) + 0x78; }
        if (rnd(0x14) !== 0) { h('8b72'); return rnd(0x3d) + 0x78; }
        h('8b76');
        return rnd(0x51) + 0x78;
      };
      if (v === -2) {
        if (rnd(0xa) !== 0) { h('8a13'); n = rnd(0x15) + 0xa0; } else { h('8a24'); n = rnd(0x29) + 0xa0; }
      } else if (v === -1) { h('8a35'); n = most(); } else if (v > 0x8c && age < i8(rnd(0x1e)) && w(0x14) < 0xaa && rnd(0x271a - m.i32(REP)) === 0) { h('8a5a'); n = most(); }
      const last = x => ww(0x16, Math.max(0xa, Math.min(0xc8, i16(x))));
      if (n !== null) {
        ww(0x16, n);
        last(w(0x14) > w(0x16) ? w(0x14) : w(0x16));
      } else if (!inside(v, 1, 0xc8) || (age < 0x19 && rnd(0x19) === 0)) {
        // from a table by a number that is mostly between 4 and 11
        h('8a9f');
        let k;
        if (rnd(0x64) === 0) { h('8aae'); k = i8(rnd(0x15)); } else if (rnd(2) === 0) { h('8ac6'); k = i8(rnd(6) + 6); } else if (rnd(0x7d0) === 0) { h('8ae4'); k = i8(rnd(0x14) + 1); } else { h('8af1'); k = i8(rnd(7) + 4); }
        if (!inside(k, 1, 0x14)) { h('8b07'); k = i8(rnd(0xa) + 3); }
        r.ebx = lo(r.ebx, k);
        const x = i16(i32(rnd(0x3c)) + m.u16(u32(0x00d22614 + 2 * k)) - 0x1e);
        last(w(0x14) > x ? w(0x14) : x);
      }
    }
    // what he can do now (+0x14)
    if (!ok(0x14)) {
      h('8bc1');
      const near = i8(rnd(0xa) + 0x14);
      r.ebx = lo(r.eax, near);
      const x = Math.max(5, i16(rnd(w(0x16))));
      const y = i32(rnd(div(Math.imul(w(0x16) >> 2, x), 0xc8)));
      r.edi = u32(y);
      const z = i16(y + 2 * div(0x2710 - m.i32(REP), 0xc8) + 3);
      const less = i16(div(Math.imul(z, Math.max(3, Math.abs(near - m.i8(u32(E + 4))))), 5));
      ww(0x14, Math.max(1, i16(Math.min(0xc8, w(0x16) - less))));
      if (w(0x14) === 1 && rnd(0xa) !== 0) { h('8c9e'); ww(0x14, rnd(div(w(0x16), 5)) + 1); }
    }
    const none = !club();
    r.ebx = c.r0.ebx;
    c.esp = u32(E - 0x10);
    if (none) {
      ww(0x14, w(0x14) - rnd(0xa));
      clamp(0x14);
      const v = w(0x14);
      if (v < 0x96) {
        h('8d17');
        for (const [o, x] of [[0x10, v], [0xe, v], [0x12, div(v, 2)]]) ww(o, Math.min(w(o), x));
      }
    }
    if (w(0x14) > w(0x16)) {
      h('8d59');
      ww(0x14, w(0x16) - rnd(0x28));
      if (w(0x14) < 1) { h('8d73'); ww(0x14, rnd(5) + 1); } // untested
    }
    for (const o of [0x10, 0xe, 0x12]) ww(o, w(o) * 0x32);
    m.w8(u32(t + 0x84), 0x9c);
    const marks = () => m.u32(u32(t + 0x90));
    const got = c.a(0x0071eee0, marks(), t, m.u32(u32(E + 4)), g);
    r.ebp = c.r0.ebp;
    c.esp = u32(E - 0xc);
    if (got === 0) m.w32(u32(marks() + 8), NONE);                           // (it always gives 1)
    c.A(0x0071e840, marks(), uw(0x14));
    return c.A(0x006b6ba0, marks(), t);
  }));

  // 0072ea00 (thiscall on the database; a date, a generator; ret 8):
  // everybody completed, by what he is
  def(0x0072ea00, 2, 'u32', (R, t, date, g) => run(R, R.sp - 0x18, (c, r, m) => {
    const E = R.sp;
    t = u32(t); date = u32(date); g = u32(g);
    save(R, u32(E - 8), 'ebp');
    const list = () => m.u32(m.u32(u32(t + 0x34)));
    const n = m.i32(u32(list() + 8));
    m.w32(u32(E - 8), t);
    m.w32(u32(E - 4), n);
    if (n <= 0) return u32(n);                                              // untested
    save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
    r.ebx = date; r.edi = g;
    for (let i = 0; i < n; i++) {
      r.ebp = i;
      const x = r.esi = i < m.i32(u32(list() + 8)) ? c.X(list(), 0x24, i) : 0;
      for (const [as, f] of [[0x00722030, 0x00760c50], [0x00722050, 0x00768150], [0x00722010, 0x00790300], [0x007220d0, 0x00797e00]]) {
        const q = c.A(as, x);
        if (q !== 0) c.A(f, q, date, g);
      }
      if (c.x(x, 0x9c) === 0) { h('eaa4'); c.X(x, 0x1e8, 2); } // untested
    }
    return u32(n);
  }));

  // ---- the managers' choices ---------------------------------------------------------

  // the kinds of chairman's figure (vf 0x18 of the club's +0xd0) that change
  // the two choices below; the others are one kind
  const KINDS = { 2: 'a', 4: 'b', 0x10: 'c', 0x20: 'd' };

  // 004219b0 (thiscall on a club's record): the places in the table the club
  // is to reach, the least and the most
  // (al: every way out sets it alone, and its callers look at no more)
  def(0x004219b0, 0, 'u8', (R, t) => run(R, R.sp - 0x34, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x3c), HALF = 0x00ab5ec8, TMP = u32(S + 0x2c), COUNT = u32(S + 0x13), OUT = u32(S + 0x30);
    t = u32(t);
    save(R, u32(E - 0x2c), 'ebp', 'esi');
    r.esi = t;
    const wb = (o, v) => m.w8(u32(t + o), v), at8 = (o, v) => m.w8(u32(S + o), v), b8 = o => m.i8(u32(S + o));
    for (const o of [0x14, 0x15, 0x16, 0x24, 0x25, 0x26]) wb(o, 0);
    r.ebp = 0;
    at8(0x14, 0xff);
    for (const o of [0x1c, 0x24, 0x28]) m.w32(u32(S + o), 0);
    at8(0x11, 0); at8(0x16, 0); at8(0x38, 0);
    wb(4, 0);
    const club = m.u32(t);
    r.eax = club;
    const squad = () => (m.i8(u32(club + 0x60)) <= 0 ? 0 : c.X(u32(club + 0x58), 0x24, 0));
    const none = () => lo(r.eax, 0);
    if (club === 0) return none();                                          // untested
    const q0 = squad();
    if (q0 === 0) { h('1a12'); return none(); }                             // untested
    at8(0x17, m.u8(u32(q0 + 0x3c)));
    const old = m.u32(u32(club + 0xb4));
    if (old !== 0) { h('1a2d'); m.w32(u32(S + 0x1c), c.A(0x00722010, vb(m, old))); }
    const lead = c.A(0x00753030, club);
    if (lead !== 0) { h('1a4b'); m.w32(u32(S + 0x24), c.A(0x00722010, vb(m, lead))); }
    save(R, u32(E - 0x34), 'edi');
    c.esp = u32(E - 0x38);
    const own = r.edi = m.u32(u32(club + 0xd0));
    if (c.x(own, 0x14) === 1) m.w32(u32(S + 0x28), own);
    const sq = r.edi = squad();
    if (sq === 0) return none();                                            // untested
    save(R, u32(E - 0x38), 'ebx');
    c.esp = S;
    const comp = r.ebx = c.X(club, 0x34);
    m.w32(u32(S + 0x20), comp);
    if (comp === 0 || c.x(comp, 0x1c, 1) === 0) { h('21fc'); return none(); }
    c.X(comp, 0xcc, NONE, 0, COUNT);
    const table = c.X(comp, 0x110, sq);
    if (table === 0) return none();                                         // untested
    const row = r.edi = c.A(0x007c3e50, table, sq, 0);
    if (row === 0) return none();                                           // untested
    const last = r.ebp = c.A(0x007559d0, club);
    const rep = () => i16(c.A(0x00754570, club));
    const level = x => m.i16(u32(x + 0x60));
    if (last !== 0) {
      if (level(last) < level(comp)) { h('1b11'); at8(0x11, 1); } else if (level(last) > level(comp)) { h('1b1a'); at8(0x16, 1); } // untested: 1b1a
    }
    const up = () => b8(0x11) !== 0, down = () => b8(0x16) !== 0;
    const half = (ra, v) => { m.w32(TMP, v); return i8(c.ftol(ra, v * f64(m, HALF))); };
    // x: the place as the original has it in bl; keep: its slot; put: the
    // record's +4 too
    let x = m.i8(u32(row + 6));
    const keep = v => { x = i8(v); r.ebx = lo(r.ebx, x); at8(0x18, x); }, put = v => { keep(v); wb(4, x); };
    const n = b8(0x13);
    put(x);
    let top = m.i8(u32(row + 8));
    at8(0x15, m.u8(u32(row + 7)));
    if (top < 0 || top >= n) { h('1b43'); top = i8(n - 1); } // untested
    at8(0x12, top);
    if (b8(0x15) < 0 || b8(0x15) >= n) { h('1b53'); at8(0x15, half(0x00421b6b, n)); } // untested
    const boss = m.u32(u32(S + 0x1c)), chief = m.u32(u32(S + 0x24)), purse = m.u32(u32(S + 0x28));
    const cash = m.i32(u32(club + 0xa8));
    const kind = () => KINDS[i8(c.X(purse, 0x18))];
    const mark = (q, slot) => i8(c.X(vb(m, q), slot));                      // (of his whole self)
    if (n > 0xb) {
      if (m.i8(u32(row + 0xa)) > 8) {
        h('1b82'); // untested
        put(half(0x00421b9f, top + x));
        if (x < b8(0x15)) { h('1bb0'); put(b8(0x15)); } // untested
        if (x > top) { h('1bc5'); put(top); } // untested
      } else if (last === comp) {
        const was = b8(0x17);
        if (was !== 0 && was < x - 1 && rep() > 0x109a) {
          h('1bfb');
          m.w16(TMP, level(comp));
          if (rep() > i16(m.u32(TMP) + 0x2ee) || rep() > 0x1c52) { h('1c2b'); at8(0x14, half(0x00421c42, x + was - 1)); }
        }
        if (cash > 0xafc8 && rep() > 0x1c52) { h('1c5f'); put(x - 1); } else if (cash < 0x1388) { h('1c72'); put(x + 3); } else if (cash < 0x2710) { h('1c7e'); put(x + 2); } else if (cash < 0x3a98) { h('1c8a'); put(x + 1); } // untested: 1c72, 1c8a
      }
      if (rep() > 0x128e && level(comp) * 0x1f4 < rep()) { h('1cbf'); put(x - 1); }
      if (up()) {
        if (rep() < 0x109a) { h('1cdd'); put(x + 2); } else if (rep() < 0x1c52) { h('1cef'); put(x + 1); } // untested: 1cdd
      } else if (down()) { h('1cfb'); put(x - 5); } // untested
      if (m.i8(u32(t + 4)) < 0) wb(4, 0);
      if (boss !== 0) {
        r.edi = boss;
        const drive = () => i8(c.X(boss, 0x44));
        if (drive() < 6 && b8(0x14) !== -1) { h('1d2f'); keep(b8(0x14)); } // untested
        if (drive() === 1) { h('1d40'); keep(x - 2); } else if (drive() < 6) { h('1d50'); keep(x - 1); } else if (drive() > 0xe) { h('1d5f'); keep(x + 1); }
        if (chief !== 0) {
          let v = r.edi = c.X(vb(m, chief), 0x1cc, 1);
          r.ebp = boss;
          const d1 = drive();
          m.w32(TMP, d1);
          v = i32(v + 0x190 - d1 * drive());
          r.edi = u32(v);
          for (const [k, add] of [[0x203a, 0x7d], [0x1c52, 0x4b], [0x186a, 0x32], [0x1482, 0x19]]) if (rep() > k) { h('v' + add); v += add; break; }
          const far = i16(c.X(chief, 0xc)) - rep();
          if (far < -0x5dc) { h('1e1b'); v += 0x64; } else if (far < -0x1f4) { h('1e28'); v += 0x32; } else if (far > 0x5dc) { h('1e35'); v -= 0x32; } // untested: 1e1b
          let next = false;                                                 // straight to his mark (0x164)
          if (v < 0x78) { h('1e3d'); keep(x + 2); } else if (v < 0x16d) { h('1e7e'); keep(x + 1); } else if (v > 0x5b4 && !up()) { h('1e92'); keep(x - 1); next = true; }
          if (next || !up()) {
            if (mark(boss, 0x164) === 0x14) { h('1e6c'); keep(x > 3 ? x - 2 : x - 1); } else if (mark(boss, 0x164) > 0xf) { h('1eb2'); if (x > 5) keep(x - 1); } else if (mark(boss, 0x164) < 6) { h('1ed3'); keep(x + 1); }
          } else if (!down()) { h('1f0f'); keep(mark(boss, 0x164) >= 6 ? x + 1 : x + 2); }
        }
      }
      if (purse !== 0) {
        const k = kind();
        h('1ee5:' + k + (boss !== 0 ? 1 : 0));
        const mild = () => i8(c.X(boss, 0x24));
        if (k === 'a') {
          if (boss !== 0 && mild() > 0xa) { if (x > 5) keep(x - 1); } else keep(x <= 5 ? x - 1 : x - 2);
        } else if (k === 'b') { if ((boss === 0 || mild() < 0xa) && x > 5) keep(x - 1); } else keep(x + (k === 'c' ? 2 : k === 'd' ? 3 : 1));
      }
      const lv = level(comp), gap = r.edi = rep() - lv * 0x1f4;
      if (gap < -0x5dc) { h('1fbf'); keep(x + 2); } else if (gap < -0x2ee) { h('1fcc'); keep(x + 1); } else if (rep() > 0x128e) {
        if (gap > 0x3e8) { h('1fe5'); keep(x - 3); } else if (gap > 0xfa) { h('1ff2'); keep(x - 2); } else if (gap > -0xfa) { h('1fff'); keep(x - 1); } // untested: 1fe5
      }
    }
    if (x < 0) { h('2009'); keep(0); } else if (x > top) { h('2015'); keep(top); }
    // what that place is worth; then the same for the best place
    r.edi = comp;
    const worth = () => { c.X(comp, 0xcc, m.u32(u32(S + 0x18)), OUT, COUNT); return m.u8(u32(S + 0x38)); };
    wb(0x16, x);
    wb(0x14, worth());
    keep(m.i8(u32(t + 4)));
    if (b8(0x14) !== -1) keep(b8(0x14));
    if (b8(0x13) > 9) {
      if (chief !== 0 && !up()) {
        const v = i32(c.X(vb(m, chief), 0x1cc, 1));
        if (v > 0x6bd) { h('208d'); keep(x - 3); } else if (v > 0x550) { h('2099'); keep(x - 2); } else if (v > 0x40b || (v > 0x2da && rep() > 0x1a5e)) { h('20b9'); keep(x - 1); } // untested: 208d, 2099
      }
      if (cash > 0xcd14) { h('20ce'); keep(x > 5 && rep() > 0x1a5e ? x - 3 : x - 2); } else if (cash > 0x9c40) { h('20ea'); keep(x > 5 && rep() > 0x1a5e ? x - 2 : x - 1); } else if (cash < 0xdac) { h('210a'); keep(x + 2); } else if (cash < 0x30d4) { h('2116'); keep(x + 1); } // untested: 210a
      if (up()) { h('2124'); keep(x < 5 ? x + 2 : x + 1); }
      if (purse !== 0) {
        const k = kind();
        h('2134:' + k);
        if (k === 'a') keep(x <= 5 ? x - 1 : x - 2); else if (k === 'b') { if (x > 5) keep(x - 1); } else if (k === 'c') keep(x + 1); else if (k === 'd') keep(x + 2); else if (level(comp) > 8 && x < half(0x00422191, top)) { h('2195'); keep(x + 1); }
      }
    }
    if (x < 0) { h('219f'); keep(0); } else if (x > top) { h('21ab'); keep(top); }
    wb(0x26, x);
    wb(4, x);
    wb(0x24, worth());
    for (const o of [0x31, 0x30, 0x32, 0x33, 0x34]) wb(o, 0);
    m.w32(u32(t + 0x38), 0);
    return lo(r.eax, 1);
  }));

  // 00425d50 (thiscall on a club's record; the club; ret 4): it made (eax:
  // no result; al is what is left there, the rest is compared with nothing)
  def(0x00425d50, 1, 'u8', (R, t, club) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp, TMP = u32(E + 4), OTHER = u32(E - 8);
    t = u32(t); club = u32(club);
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const wb = (o, v) => m.w8(u32(t + o), v), ww = (o, v) => m.w16(u32(t + o), v), k = a => f64(m, a);
    m.w32(t, club);
    Object.assign(r, { ebx: 0, esi: t, edi: 0 });
    if (c.x(club, 0x1c) !== 0) { h('5fde'); return r.eax; }
    wb(4, 0xff);
    ww(6, 0xffff);
    for (const o of [0x17, 0x14, 0x15, 0x16, 0x27, 0x24, 0x25, 0x26]) wb(o, 0);
    for (const o of [0xa, 0xc, 0xe, 0x10, 0x12, 0x1a, 0x1c, 0x1e, 0x20, 0x22]) ww(o, 0);
    ww(8, 0x1388);
    ww(0x18, 0x1388);
    const rep = () => i16(c.A(0x00754570, club));
    const boss = c.A(0x00753030, club);
    const him = r.edi = boss !== 0 ? c.A(0x00722010, vb(m, boss)) : 0;
    if (him !== 0) {
      h('5df6');
      // his name against the club's: 5750 .. 9500
      let v = i16(c.X(him, 0xc));
      wf32(m, TMP, v);
      let own = rep();
      m.w32(OTHER, own);
      if (own * k(0x00ab6d28) > v) { h('5e2f'); own = rep(); v = Math.fround(own * k(0x00ab6d28)); wf32(m, TMP, v); }
      own = rep();
      m.w32(OTHER, own);
      let x = own * k(0x00ab5ec8) + k(0x00adb6f0);
      if (x === 0) x = v * k(0x00ab6d30); else if (x < k(0x00adb6e8)) x = 500;                                                // untested
      x = v / x * 7500;
      x = i16(c.ftol(0x00425ed8, x < 5750 ? 5750 : x > 9500 ? 9500 : x));
      h(x === 5750 ? 'x:low' : x === 9500 ? 'x:high' : 'x');
      ww(8, x);
      ww(0x18, x);
    }
    m.w32(u32(t + 0x28), NONE);
    for (const o of [0x2c, 0x33, 0x32, 0x31, 0x30]) wb(o, 0);
    m.w32(u32(t + 0x38), 0);
    const a = rep();
    m.w32(TMP, a);
    w64(m, OTHER, a);
    const b = rep();
    m.w32(TMP, b);
    m.w32(u32(t + 0x3c), c.ftol(0x00425f55, b * a * k(0x00ab6c28)));
    const own = m.u32(u32(club + 0xd0));
    wb(0x40, own !== 0 ? c.x(own, 0x18) : 0);
    c.A(0x004219b0, t);
    if (him === 0) { wb(0x34, 0); return r.eax; }
    const days = () => i32(c.X(vb(m, him), 0x1cc, 1));
    if (c.a(0x004252a0, t) !== 1 && days() < 0x2da) { h('5fa4'); wb(0x34, 1); return r.eax; }
    const few = days() < 0x16d ? 1 : 0;
    h('5fb1:' + few);
    wb(0x34, few);
    return lo(r.eax, few);
  }));

  // 00612a40 (thiscall on the managers' part): a record for each club
  def(0x00612a40, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6794b);
    try {
      return run(R, E - 0x1c, (c, r, m) => {
        save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
        const list = () => m.u32(m.u32(u32(t + 0x14)));
        const n = m.u32(u32(list() + 8));
        r.esi = t; r.edi = n;
        m.w32(u32(t + 0xc), n);
        if (n === 0) m.w32(u32(t + 8), 0);                                  // untested
        else {
          const x = c.A(NEW, null, u32(n * 0x44 + 4));
          m.w32(u32(E - 0x10), x);
          m.w32(u32(E - 4), 0);
          if (x === 0) no(0x00612ab0);
          m.w32(x, n);
          r.ebx = u32(x + 4);
          c.A(0x00a400ac, null, u32(x + 4), 0x44, n, 0x00611ac0, 0x009c58d0);
          m.w32(u32(E - 4), NONE);
          m.w32(u32(t + 8), u32(x + 4));
        }
        for (let i = 0; i < m.i32(u32(t + 0xc)); i++) {
          r.edi = i; r.ebx = i * 0x44;
          const x = i < m.i32(u32(list() + 8)) ? c.X(list(), 0x24, i) : 0;
          c.A(0x00425d50, u32(m.u32(u32(t + 8)) + i * 0x44), x);
        }
        return m.u32(u32(t + 0xc));
      });
    } finally { done(); }
  });

  // ---- new players ----------------------------------------------------------------

  // 00660bd0 (thiscall on that part): each nation's day put in the list, and
  // the place in it that comes next
  def(0x00660bd0, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6a268);
    try {
      return run(R, E - 0x1c, (c, r, m) => {
        const S = u32(E - 0x24), DAY = u32(S + 0x10), LIST = u32(t + 0x7c), NEXT = u32(t + 0x8c);
        save(R, u32(E - 0x14), 'ebp', 'edi');
        r.edi = t;
        m.w8(u32(t + 8), 1);
        c.A(0x0065e820, t);
        c.A(0x0065ee50, u32(t + 0x90));
        const count = () => m.i32(u32(m.u32(m.u32(NATIONS)) + 8));
        r.ebp = 0;
        if (count() > 0) {
          save(R, u32(E - 0x1c), 'ebx', 'esi');
          c.esp = S;
          for (let i = 0; i < count(); r.ebp = ++i) {
            r.ebx = NONE;
            const x = pick(c, m, NATIONS, i);
            if (x === 0 || m.u8(u32(x + 0xbf)) === 0) continue;
            const day = i16(m.u16(u32(c.A(0x007a73c0, x, DAY) + 4)));
            r.esi = LIST;
            m.w32(u32(E - 4), 0);
            c.X(LIST, 4, day);
            m.w32(u32(E - 4), NONE);
            m.w32(DAY, DATE_VT);
            if (m.u16(NEXT) !== 0xffff) continue;
            r.ebx = m.u32(0x00d54fa8);
            const last = m.u16(u32(t + 0x84)) - 1;
            if (i16(c.X(LIST, 0x24, last)) >= i16(r.ebx)) { h('0cae'); m.w16(NEXT, m.u16(u32(t + 0x84)) - 1); } // untested
          }
        }
        if (m.u16(NEXT) === 0xffff) { h('0cde'); m.w16(NEXT, 0); }
        return u32(count());
      });
    } finally { done(); }
  });

  // ---- the injuries ------------------------------------------------------------------

  // is the day at a before the one at b (each: +4 the day, +6 the year)
  const before = (m, a, b) => {
    const x = m.u16(u32(a + 6)), y = m.u16(u32(b + 6));
    return x < y || (x === y && m.i16(u32(a + 4)) < m.i16(u32(b + 4)));
  };

  // 00772170 (thiscall; a line of the injuries' file; ret 4): an injury made
  // from it; +4 is 0 when it is not one of today
  def(0x00772170, 1, 'u32', (R, t, from) => {
    const E = R.sp;
    t = u32(t); from = u32(from);
    const done = seh(R, E, 0x00a76f76);
    try {
      return run(R, E - 0x20, (c, r, m) => {
        const w = (o, v) => m.w32(u32(t + o), v), w16 = (o, v) => m.w16(u32(t + o), v);
        save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
        w(8, 0x00af2e54);
        w16(0x10, 0); w(0xc, DATE_VT); w16(0x12, 0x76c);
        w(0x18, 0x00ae0f88); w(0x1c, 0x00ae0f78); w(0x20, NONE);
        for (const o of [0x24, 0x28, 0x2c, 0x38, 0x34]) w(o, 0);
        w(0x14, NONE);
        m.w32(u32(E - 0x10), t);
        m.w32(u32(E - 4), 0);
        w(0x44, DATE_VT); w16(0x4a, 0x76c); w16(0x48, 0);
        w(4, m.u32(u32(from + 0x10)));
        m.w8(u32(t + 0x51), 0);
        m.w8(u32(E - 4), 1);
        const start = u32(from + 0x14), end = u32(from + 0x1c);
        Object.assign(r, { ebx: 0, ebp: m.u16(0x00d54faa), esi: t, edi: start });
        if (before(m, end, 0x00d54fa4) || before(m, 0x00d54fa4, start)) { h('223c'); w(4, 0); return t; }
        const days = c.A(0x00975770, end, start);
        w16(0x4e, days);
        const share = m.i8(u32(m.u32(u32(t + 4)) + 0x34));
        m.w32(u32(E + 4), i16(days));
        w16(0x4c, c.ftol(0x00772272, share * f64(m, 0x00be8af8) * i16(days)));
        w16(0x4a, m.u16(u32(start + 6)));
        w16(0x48, m.u16(u32(start + 4)));
        m.w8(u32(t + 0x50), 0);
        return t;
      });
    } finally { done(); }
  });

  // 0060cb60 (thiscall on the injuries): the lines of the database's
  // injuries: who is hurt now, and who is easily hurt
  def(0x0060cb60, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a67303);
    try {
      return run(R, E - 0x7c, (c, r, m) => {
        const S = u32(E - 0x84), EMPTY = u32(E - 0x60);
        save(R, u32(E - 0x78), 'esi');
        const L = r.esi = m.u32(0x00d54f44);
        m.w32(u32(E - 0x6c), t);
        m.w32(u32(E - 0x74), L);
        if (L === 0) { h('cdab'); return 0; }                                 // untested
        save(R, u32(E - 0x7c), 'edi');
        c.esp = u32(E - 0x80);
        const n = r.edi = m.u32(u32(m.u32(L) + 8));
        m.w32(u32(E - 0x68), n);
        c.A(0x00609300, EMPTY);
        m.w32(u32(E - 4), 0);
        m.w32(u32(E - 0x78), 0);
        if (i32(n) > 0) {
          save(R, u32(E - 0x80), 'ebp');
          c.esp = S;
          const line = i => {                                               // false: no more
            if (i >= m.i32(u32(m.u32(L) + 8))) return true;                 // untested
            const x = r.esi = c.X(m.u32(L), 0x24, i);
            if (x === 0) return true;                                       // untested
            const who = () => m.u32(u32(x + 0xc));
            if (who() === 0 || c.A(0x00722050, who()) === 0) { h('cd83'); return true; }
            // (his number is asked for up to three times, for nothing)
            if (c.X(who(), 8) !== 0x1e967c && c.X(who(), 8) !== 0x1e9272) c.X(who(), 8);
            if (!before(m, u32(x + 0x14), 0x00d54fa4)) return true;
            let hurt = r.ebp = 0;
            if (!(m.u16(u32(x + 0x1a)) === 0x76c && m.u16(u32(x + 0x18)) === 0)) {
              h('cc67');
              const y = c.A(NEW, null, 0x54);
              m.w32(u32(E - 0x64), y);
              m.w8(u32(E - 4), 1);
              if (y === 0) no(0x0060cc8d);
              hurt = c.A(0x00772170, y, x);
              m.w8(u32(E - 4), 0);
              r.ebp = r.edi = hurt;
              if (m.u32(u32(hurt + 4)) === 0) { h('cca8'); c.A(0x00772030, hurt); c.A(DELETE, null, hurt); return true; }
            }
            const him = r.edi = c.A(0x00769100, c.A(0x00722050, who()));
            if (him === 0) return true;                                     // untested
            const often = m.u8(u32(x + 0x24));
            if (m.u8(u32(x + 0x25)) !== 0 || often !== 0) {
              h('ccdc');
              c.A(0x007852c0, him, m.u32(u32(m.u32(u32(x + 0x10)) + 8)));
              if (often !== 0) {
                const v = m.i8(u32(x + 0x26));
                if (v < 0 && c.rnd(RNG, div(v, 0xa)) === 0) { h('cd1b'); c.A(0x007852d0, him, 1); } else { h('cd1f'); m.w8(u32(E - 0x70), v); c.A(0x007852d0, him, m.u32(u32(E - 0x70))); }
              }
            }
            if (hurt === 0) return true;
            if (often === 0) {
              h('cd3d');
              c.push(hurt);
              const a = c.A(0x00722050, who());
              c.pop(1);
              c.A(0x00769040, a, hurt);
              c.push(2);
              const b = c.A(0x00722050, who());
              c.pop(1);
              c.A(0x00609ae0, b, 2);
              c.push(hurt);
              const d = c.A(0x00722050, who());
              c.pop(1);
              c.A(0x0060c3e0, t, d, hurt);
            } else { h('cd73'); c.A(0x00772030, hurt); c.A(DELETE, null, hurt); } // untested
            return true;
          };
          for (let i = 0; i < i32(n);) { line(i); m.w32(u32(E - 0x78), ++i); }
          r.ebp = c.r0.ebp;
          c.esp = u32(E - 0x80);
        }
        m.w32(u32(E - 4), NONE);
        c.A(0x00772030, EMPTY);
        return u32(EMPTY + 0x1c);                                           // (what 00772030 leaves in eax)
      });
    } finally { done(); }
  });

  // 0060bda0 (none; the frame aligned to 8): each player rested: how long he
  // has been away, and when his contract or his nation's season began
  def(0x0060bda0, 0, 'u32', R => {
    const E = R.sp, A = u32((E - 4) & ~7);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a672a0);
    try {
      return run(R, A - 0x68, (c, r, m) => {
        const S = c.esp, STATE = u32(A - 4);
        r.ebp = u32(E - 4);
        save(R, u32(A - 0x58), 'ebx', 'ebp', 'esi', 'edi');
        const n = m.i32(u32(m.u32(m.u32(PEOPLE)) + 8));
        r.ebx = 0;
        m.w32(u32(S + 0x14), n);
        if (n <= 0) return u32(n);                                          // untested
        r.ebp = NONE; r.edi = DATE_VT;
        // f with v already pushed, then the call that takes it
        const late = (v, f, fn) => { c.push(v); const x = f(); c.pop(1); return c.A(fn, x, v); };
        for (let i = 0; i < n; r.ebx = ++i) {
          const x = pick(c, m, PEOPLE, i);
          if (x === 0) continue;                                            // untested
          const q = r.esi = c.A(0x00722050, x);
          if (q === 0) continue;
          c.A(0x00609ae0, q, 1);
          const p = () => vb(m, q), rest = () => c.A(0x00769100, q);
          const away = c.X(p(), 0x98) !== 0 && m.u32(u32(c.X(p(), 0x98) + 0x9c)) !== 0;
          let slot, o;
          if (away) {
            h('be7a');
            m.w16(u32(q + 0xc), 0);
            c.A(0x0076aa30, q, 0x2710);
            c.A(0x0076aa60, q, 0x2710);
            slot = 0x98; o = { a: 0x28, b: 0x30, c: 0x38, d: 0x18, s: 0 };
          } else {
            h('bfb7');
            m.w16(u32(q + 0xc), 0xfc18);
            c.A(0x0076aa30, q, 0x1b58);
            c.A(0x0076aa60, q, 0x1388);
            slot = 0x60; o = { a: 0x40, b: 0x48, c: 0x50, d: 0x20, s: 4 };
          }
          const club = () => c.X(p(), slot);
          if (!away && club() === 0) { h('bfea'); late(TODAY, rest, 0x007852a0); late(0x5a, rest, 0x007852f0); continue; } // untested
          const first = late(u32(S + o.a), club, 0x007a7360);
          const past = before(m, first, 0x00d54fa4);
          m.w32(u32(S + o.a), DATE_VT);
          if (past) {
            h('past:' + o.s);
            const day = late(u32(S + o.b), club, 0x007a7360);
            c.push(day);
            m.w32(STATE, o.s);
            const x1 = rest();
            c.pop(1);
            c.A(0x007852a0, x1, day);
            m.w32(u32(S + o.b), DATE_VT);
            m.w32(STATE, NONE);
            late(0x5a, rest, 0x007852f0);
          } else {
            h('next:' + o.s);
            const end = late(u32(S + o.c), club, 0x007a73c0);
            c.push(0x16d);
            m.w32(STATE, o.s + 1);
            c.pop(1);
            const y = c.A(0x009762d0, end, 0x16d), D = u32(S + o.d);
            m.w32(D, DATE_VT);
            m.w16(u32(D + 4), m.u16(u32(y + 4)));
            m.w16(u32(D + 6), m.u16(u32(y + 6)));
            c.push(D);
            m.w8(STATE, o.s + 3);
            m.w32(u32(S + o.c), DATE_VT);
            const x1 = rest();
            c.pop(1);
            c.A(0x007852a0, x1, D);
            late(0x5a, rest, 0x007852f0);
            m.w32(D, DATE_VT);
            m.w32(STATE, NONE);
          }
        }
        return u32(n);
      });
    } finally { done(); }
  });

  // 0060eab0 (thiscall on the injuries): their file, then the two above
  def(0x0060eab0, 0, 'u32', (R, t) => {
    const E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a674a4);
    try {
      return run(R, E - 0x30, (c, r, m) => {
        const S = c.esp, STATE = u32(E - 4), DIR = u32(S + 0x18), TYPE = u32(S - 0x10), NAME = u32(S - 0x4c);
        save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
        r.ebx = 0; r.edi = t;
        m.w32(u32(S + 0xc), 0);
        const x = r.esi = c.A(NEW, null, 0xac);
        m.w32(u32(S + 0x10), x);
        m.w32(STATE, 0);
        if (x === 0) no(0x0060eb53);
        // a file type and a name by value, and the folder
        m.w32(u32(S + 0xc), TYPE);
        m.w32(TYPE, 0x00ab60ac);
        c.esp = TYPE;
        c.A(0x00401090, TYPE, 0x00ab6258);
        m.w32(u32(S + 0x14), NAME);
        m.w8(STATE, 1);
        c.esp = NAME;
        c.A(0x00981770, NAME, 0x00bf38bc);
        m.w8(STATE, 2);
        const dir = c.A(0x009800e0, DIR, 0x00eee4e0);
        r.ebx = 1;
        m.w32(u32(S + 0xc), 1);
        m.w32(STATE, 4);
        const file = c.A(0x0060e770, x, dir);
        c.esp = S;
        m.w32(u32(t + 0x18), file);
        m.w32(STATE, NONE);
        c.A(0x0097f700, DIR);
        r.eax = m.u32(u32(t + 0x18));
        if (r.eax !== 0) { c.A(0x0060cb60, t); c.A(0x0060bda0, t); }
        return r.eax;
      });
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewN3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
