// W2-CTR: 0069a510, the terms (wage, length, clauses) a club puts in a
// contract offer for a person (called below 005ddfb0 and 006cd820), ported
// from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md, W2-CTR).
//
//   0069a510  fills an offer object (thiscall; the person's contract
//             object, the club, a flags word, an asking price or 0 / -1, a
//             kind byte; ret 0x14)
//   00769960  how a club rates a player (kinds 1 .. 8)
//   0078cf60 .. 0078f510  the offer's fields and clauses, one by one; each
//             takes an address first (0 here: set the field; else: the
//             worth of another value)
//   small callees: 0076a4d0, 0078d210, 0078dd00, 0078e9d0, 00765500,
//             0078e930, 00401610, 0076d760, 007b5360, 007b53c0,
//             007b53f0, 007b6150, 007b87d0, 007b6e70, 007b76d0, 006c0380, 006c29f0, 006c3bf0, 007a7340, 008087d0,
//             00807b90.
//   Not ported: 0077d910 / 0077e0d0 (the club finances' vf 0x20, the wage
//   limit), 0067e930 (a player's value), 00765ce0 (the weekly wage) and,
//   for a human manager's club, 00696780: the port stops there.
//
// The functions share globals: 00d5512c / 00d55130 the person's contract
// object and player object, 00d55128 the wage being built, 00d55138 a
// factor (double), 00d55140 the player's value, 00d55144 the asking price.
//
// Conventions as in game-day-sco.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// _ftol (00a40030) is inline; constants are read from .rdata by address.
// Branches the recorded calls do not take are listed in the docs section
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (the compiler's multiply-and-shift forms)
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

  const DATE = 0x00d54f98, DATE_VT = 0x00ab53bc;
  const TEB = 0x0efe0000;
  const PER = 0x00d5512c, PLY = 0x00d55130, WAGE = 0x00d55128, FACT = 0x00d55138, VALUE = 0x00d55140, ASK = 0x00d55144;

  // the branches taken (labels; read by src/test/game-day-ctr.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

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
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return u32(t);
    return Number(BigInt.asUintN(32, BigInt(t)));
  }
  // the same called at esp, returning to ra: the call and _ftol's saved ebp
  // stay below esp, where a later clause's kind dword is built (0078eee0)
  function ftolAt(R, esp, ra, x) {
    R.m.w32(u32(esp - 4), ra);
    saveReg(R, u32(esp - 8), 'ebp');
    return ftol(x);
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // the SEH frame (E-4 the state, E-8 the handler, E-0xc the old fs:[0])
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // One port's calls: esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot. pv, qv, qb: the person (contract
  // object's base), the player object, the player's base, read from the
  // globals again each time as the original does.
  function caller(R, esp, r) {
    const m = R.m;
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    o.ply = () => m.u32(PLY);
    o.pb = () => vb(m, m.u32(PER), 4);
    o.pv = (slot, ...a) => o.X(o.pb(), slot, ...a);
    o.qv = (slot, ...a) => o.X(m.u32(PLY), slot, ...a);
    o.qb = (slot, ...a) => o.X(vb(m, m.u32(PLY), 4), slot, ...a);
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };

  // ---- small callees -------------------------------------------------------

  // 0076a4d0 (thiscall on a player): al = 1 when the player is old for the
  // position (vf 0x84 at least 15: over 35; vf 0x8c: over 34; vf 0x9c: over
  // 32; else over 33). esi saved at E-4.
  def(0x0076a4d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const o = caller(R, E - 4, regs(R, { esi: t }));
    const lim = i8(o.X(t, 0x84)) >= 0xf ? 0x23 : i8(o.X(t, 0x8c)) >= 0xf ? 0x22 : i8(o.X(t, 0x9c)) >= 0xf ? 0x20 : 0x21;
    h('a4d0:' + lim.toString(16));
    const age = o.X(vb(m, t, 4), 0x28, 0);
    return lo(age, i8(age) > lim ? 1 : 0);
  });

  // 007a7340 (thiscall on a nation): ax = the word +0x2c of [[t+0x108]+0x28]
  // or 0
  def(0x007a7340, 0, 'u32', (R, t) => {
    const m = R.m;
    const a = m.u32(u32(u32(t) + 0x108));
    const x = a !== 0 ? m.u32(u32(a + 0x28)) : 0;
    if (x === 0) { h('7340:none'); return 0; }   // untested
    return lo16(x, m.u16(u32(x + 0x2c)));
  });

  // 0078d210 (cdecl): the length kind (a bit) as years 1 .. 5
  def(0x0078d210, 1, 'u32', (R, _, k) => ({ 4: 2, 8: 3, 0x10: 4, 0x20: 5, 0x40: 5 }[i8(k)] || 1), { cdecl: true });

  // 0078dd00 (an offer; two clause kinds; ret 8): al = 1 when they exclude
  // each other
  const EXCL = { 0: [0, 1, 2, 0xc, 0xe, 0xf], 1: [0, 1, 2], 2: [0, 1, 2], 3: [3], 4: [4], 5: [5],
    0xc: [0, 0xc], 0xd: [0, 0xd], 0xe: [0, 0xe, 0xf], 0xf: [0, 0xe, 0xf] };
  def(0x0078dd00, 2, 'u32', (R, _, a, b) => {
    const x = EXCL[i8(a)];
    return lo(i8(a), x && x.includes(i8(b)) ? 1 : 0);
  });

  // 00401610 (a vf 0x2c that says no; ret 8): al = 0
  def(0x00401610, 2, 'u32', R => lo(eaxIn(R), 0));

  // 0076d760 (a player's vf 0x1c): the pointer +0x1c; eax goes over the
  // base's +0x38 first
  def(0x0076d760, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x1c)));

  // 007b5360, 007b53c0, 007b53f0 (thiscall on a competition; a team; ret 4;
  // as 007b5390): al = the byte +9 / +7 / +8 of the team's row in the table
  // vf 0x114 gives (007c3e50), or 0xff
  for (const [addr, off] of [[0x007b5360, 9], [0x007b53c0, 7], [0x007b53f0, 8]]) {
    def(addr, 1, 'u32', (R, c, t) => {
      const m = R.m;
      const o = caller(R, R.sp, regs(R, {}));
      const x = o.X(u32(c), 0x114);
      if (x === 0) return u32(x | 0xff);                      // untested
      const y = o.A(0x007c3e50, x, u32(t), 0);
      if (y === 0) { h('b5360:none'); return u32(y | 0xff); }   // untested
      return lo(y, m.u8(u32(y + off)));
    });
  }

  // 007b87d0 (thiscall on a competition, its vf 0xec; a date's address; a
  // stage byte, -1 the last; ret 8): the date (words +4, +6) the stage ends:
  // the last stage's from the copy kept today (+0x110 .. +0x11a), else from
  // the stage object (list +0x70, vf 0x30) or a temporary one (vf 0x80,
  // vf 0x14); an empty date gives the stage before. al = 1 when there is
  // one. The frame: a dword at E-0xc, a date at E-8; ebx, esi, ebp, edi.
  def(0x007b87d0, 2, 'u32', (R, c, out, k) => {
    const m = R.m, E = R.sp;
    c = u32(c); out = u32(out);
    const w16 = n => m.u16(u32(c + n));
    const DAY = 0x00d54f9c, YEAR = 0x00d54f9e;
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'esi');
    m.w32(u32(E - 0xc), 0);
    const r = regs(R, { esi: c });
    const o = caller(R, E - 0x14, r);
    let i = i8(k);
    const last = () => i8(i8(m.u8(u32(c + 0xd4))) - 1);
    if (i === -1) { i = last(); m.w8(u32(E + 8), i); }
    r.ebx = lo(r.ebx || 0, i);
    const isLast = i === i8(m.u8(u32(c + 0xd4))) - 1;
    const none = () => i16(m.u16(u32(out + 4))) === 0 && m.u16(u32(out + 6)) === 0x76c;
    if (isLast && w16(0x112) === m.u16(YEAR) && w16(0x110) === m.u16(DAY)) {
      h('b87d0:kept');
      m.w16(u32(out + 6), w16(0x11a));
      m.w16(u32(out + 4), w16(0x118));
      return none() ? 0 : 1;
    }
    let x = 0;
    if (i === -1) { h('b87d0:empty'); i = 0; r.ebx = lo(r.ebx, 0); m.w8(u32(E + 8), 0); }     // untested
    if (i >= 0 && i < i8(m.u8(u32(c + 0x78)))) x = o.X(u32(c + 0x70), 0x24, m.u32(u32(E + 8)));
    saveReg(R, u32(E - 0x18), 'ebp');
    saveReg(R, u32(E - 0x1c), 'edi');
    o.esp = u32(E - 0x1c);
    m.w32(u32(E - 0xc), 0xffffffff);
    const put = d => {
      r.edi = out;
      m.w16(u32(out + 6), m.u16(u32(d + 6)));
      m.w16(u32(out + 4), m.u16(u32(d + 4)));
    };
    if (x !== 0) { h('b87d0:stage'); put(o.X(x, 0x30, u32(E - 8))); }   // untested
    else {
      const y = o.X(c, 0x80, m.u32(u32(E + 8)), u32(E - 0xc));
      r.ebp = y;
      if (y === 0) { h('b87d0:no-stage'); return 0; }   // untested
      h('b87d0:made');   // untested
      put(o.X(y, 0x14, u32(E - 8)));
      o.X(y, 0, 1);
    }
    if (none() && i > 0) {
      h('b87d0:before');   // untested
      r.ebx = lo(r.ebx, i - 1);
      return o.X(c, 0xec, out, r.ebx);
    }
    if (i === i8(m.u8(u32(c + 0xd4))) - 1) {
      m.w16(u32(c + 0x112), m.u16(YEAR));
      m.w16(u32(c + 0x110), m.u16(DAY));
      m.w16(u32(c + 0x11a), m.u16(u32(out + 6)));
      m.w16(u32(c + 0x118), m.u16(u32(out + 4)));
    }
    return none() ? 0 : 1;
  });

  // 007b6e70 (thiscall on a competition; a flag byte; ret 4): al = the part
  // of the season today is in: 1 / 2 the first / second third (from the
  // first date, vf 0xe8(-1), to the last, vf 0xec(-1)), then 3; with the
  // flag 4 when the last date is less than 30 days off. Dates at T+0xc ..
  // T+0x2c, T = E-0x40.
  def(0x007b6e70, 1, 'u32', (R, c, f) => {
    const m = R.m, E = R.sp, T = u32(E - 0x40);
    c = u32(c);
    const w16 = n => m.u16(u32(T + n));
    const date = (n, d, y) => { m.w32(u32(T + n), DATE_VT); m.w16(u32(T + n + 6), y); m.w16(u32(T + n + 4), d); };
    const state = v => m.w8(u32(E - 4), v);
    const done = seh(R, E, 0x00a79c28);
    saveReg(R, u32(T + 8), 'ebp');
    saveReg(R, u32(T + 4), 'esi');
    saveReg(R, T, 'edi');
    const r = regs(R, { ebp: 0x76c, esi: c, edi: DATE_VT });
    const o = caller(R, T, r);
    date(0x14, 0, 0x76c);
    m.w32(u32(E - 4), 0);
    o.X(c, 0xe8, u32(T + 0x14), 0xffffffff);
    date(0x24, 0, 0x76c);
    state(1);
    o.X(c, 0xec, u32(T + 0x24), 0xffffffff);
    const n = div(o.A(0x00975770, u32(T + 0x24), u32(T + 0x14)), 3);
    const d0 = w16(0x18), y0 = w16(0x1a);
    date(0xc, d0, y0);
    date(0x1c, d0, y0);
    state(3);
    r.esi = u32(2 * n);
    let x = o.A(0x009761a0, u32(T + 0xc), u32(n));
    const y1 = m.u16(u32(x + 6)), d1 = m.u16(u32(x + 4));
    m.w16(u32(T + 0x12), y1);
    r.eax = lo16(x, d1);
    m.w16(u32(T + 0x10), d1);
    x = o.A(0x009761a0, u32(T + 0x1c), u32(2 * n));
    const y2 = m.u16(u32(x + 6)), d2 = m.u16(u32(x + 4));
    const day = m.u16(0x00d54f9c), year = m.u16(0x00d54f9e);
    m.w16(u32(T + 0x22), y2);
    m.w16(u32(T + 0x20), d2);
    date(0x2c, day, year);
    state(4);
    r.ebp = lo16(0x76c, y2);
    r.esi = lo16(u32(2 * n), day);
    let eax = lo16(x, d2), k;
    const before = (y, d) => year < y || (year === y && i16(day) < i16(d));
    if (before(y1, d1)) k = 1;
    else if (before(y2, d2)) k = 2;
    else if ((f & 0xff) !== 0) { eax = o.A(0x00975770, u32(T + 0x24), u32(T + 0x2c)); k = (eax | 0) < 0x1e ? 4 : 3; }
    else k = 3;
    h('6e70:' + k + ((f & 0xff) !== 0 ? 'f' : ''));
    done();
    return lo(eax, k);
  });

  // 007b6150 (thiscall on a competition, its vf 0x108; a byte's address or
  // 0; ret 4): ax = how many rows of the table (+0x84, list +0x18) have no
  // team, or one without an object +0x20, less the word +0xc0; the byte
  // set when that word is 0. 0 when +0xb4 or the table is not set.
  def(0x007b6150, 1, 'u32', (R, c, out) => {
    const m = R.m, E = R.sp;
    c = u32(c); out = u32(out);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    if (out !== 0) m.w8(out, 0);                              // untested
    let eax = lo(eaxIn(R), m.u8(u32(c + 0xb4)));
    const table = () => m.u32(u32(c + 0x84));
    if ((eax & 0xff) !== 0) eax = table();
    if (m.u8(u32(c + 0xb4)) === 0 || eax === 0) { h('6150:none'); return lo16(eax, 0); }   // untested
    saveReg(R, u32(E - 0x10), 'esi');
    const r = regs(R, { ebx: out, ebp: 0, edi: c, esi: 0, eax });
    const o = caller(R, E - 0x10, r);
    let n = 0;
    for (let i = 0; i16(i) < i16(m.u16(u32(table() + 0x20))); i++) {
      r.esi = i;
      r.ebp = n;
      const x = m.u32(o.X(u32(table() + 0x18), 0x24, i));
      if (x === 0 || m.u32(u32(x + 0x20)) === 0) n++;
    }
    eax = table();
    if (out !== 0) m.w8(out, m.u16(u32(c + 0xc0)) === 0 ? 1 : 0);
    h('6150:count');
    return lo16(eax, n - m.u16(u32(c + 0xc0)));
  });

  // 007b76d0 (thiscall on a competition, its vf 0x2c; two teams; ret 8):
  // al = 1 when the two are rivals for a place: their expected places (the
  // row's bytes +6 .. +9 weighed by the part of the season) times the
  // competition's size, with half their reputations, are close; without a
  // table (+0x84) when both reputations are high and within 1000. The
  // frame: 16 bytes of locals, ebx, esi, edi, ebp (T = E-0x20).
  def(0x007b76d0, 2, 'u32', (R, c, a, b) => {
    const m = R.m, E = R.sp, T = u32(E - 0x20);
    c = u32(c); a = u32(a); b = u32(b);
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'esi');
    saveReg(R, u32(E - 0x1c), 'edi');
    if (a === 0 || b === 0) return lo(eaxIn(R), 0);           // untested
    const r = regs(R, { ebx: b, esi: c, edi: a });
    const o = caller(R, E - 0x1c, r);
    if ((o.X(c, 0x30) & 0xff) === 0) { h('76d0:no'); return lo(r.eax, 0); }   // untested
    saveReg(R, T, 'ebp');
    o.esp = T;
    const sb = (n, v) => m.w8(u32(T + n), v);
    const b8 = n => i8(m.u8(u32(T + n)));
    const size = () => i16(m.u16(u32(c + 0x60)));
    const rep = t => i16(m.u16(u32(t + 0x48)));
    const table = () => m.u32(u32(c + 0x84));
    let ra = 0, rb = 0;
    if (table() !== 0) {
      ra = o.A(0x007c3e50, table(), a, 0);
      r.ebp = ra;
      rb = o.A(0x007c3e50, table(), b, 0);
      m.w32(u32(T + 0x1c), rb);
    }
    if (ra === 0 || rb === 0) {
      const t = div(size() << 2, 5), x = rep(a), y = rep(b);
      h('76d0:rep');
      if (x <= t || y <= t) return lo(u32(x), 0);
      const d = Math.abs(x - y);
      return lo(d, d > 0x3e8 ? 0 : 1);
    }
    const n = o.X(c, 0x108, 0);
    m.w32(u32(T + 0x14), n);
    const n10 = Math.max(0xa, i16(n));
    const sq = u32(Math.imul(10, Math.imul(size(), size()))) | 0;
    m.w32(u32(T + 0x18), sq > 0x3e8 ? Math.imul(10, Math.imul(m.u16(u32(c + 0x60)), m.u16(u32(c + 0x60)))) : 0x3e8);
    const place = (part, l, v9, v6, row) => {
      h('76d0:' + l + part + (part === 1 && m.u8(u32(row + 0xa)) === 0 ? 'z' : ''));
      if (part === 1) return m.u8(u32(row + 0xa)) === 0 ? null : div(v6 * 9 + v9, 10);
      if (part === 2) return div(v6 + v9, 2);
      return part === 3 ? div(v9 * 9 + v6, 10) : null;
    };
    // half of (500 times the size, less the place's share), and of the
    // reputation
    const mark = (x, t) => {
      const q = div(Math.imul(m.u32(u32(T + 0x18)) | 0, x), Math.max(n10, x));
      return div(i16(Math.imul(size(), 0x1f4) - q), 2) + div(rep(t), 2);
    };
    sb(0x24, o.A(0x007b5390, c, a));
    r.ebx = lo(r.ebx, o.A(0x007b53c0, c, a));
    sb(0x12, o.A(0x007b53f0, c, a));
    sb(0x11, o.A(0x007b5360, c, a));
    let v = place(i8(o.A(0x007b6e70, c, 0)), 'a', b8(0x11), b8(0x24), ra);
    if (v !== null) sb(0x24, v < i8(r.ebx) ? r.ebx : v <= b8(0x12) ? v : b8(0x12));
    m.w32(u32(T + 0x18), i16(m.u16(u32(T + 0x18))));
    const pa = mark(b8(0x24), a);
    r.ebp = u32(pa);
    r.edi = b;
    r.ebx = lo(r.ebx, o.A(0x007b5390, c, b));
    sb(0x11, o.A(0x007b53c0, c, b));
    sb(0x13, o.A(0x007b53f0, c, b));
    sb(0x12, o.A(0x007b5360, c, b));
    let bl = i8(r.ebx);
    v = place(i8(o.A(0x007b6e70, c, 0)), 'b', b8(0x12), bl, rb);
    if (v !== null) bl = v < b8(0x11) ? b8(0x11) : v <= b8(0x13) ? i8(v) : b8(0x13);
    const pb = mark(bl, b);
    const al = b8(0x24);
    const hi = Math.max(al, bl), low = Math.min(al, bl);
    sb(0x28, hi);
    const near = div(Math.abs(low - div(i16(n), 2)) * 40, n10);
    const lim = Math.imul(i8(near - hi + 0x32), size());
    const d = Math.abs(i16(pa) - i16(pb));
    h('76d0:' + (d > lim ? 'far' : 'near'));
    return lo(d, d > lim ? 0 : 1);
  });

  // 0078e930 (an offer's vf 0x4c; a clause kind; ret 4): the clause of that
  // kind in the list +0x58 (byte +0x60), or 0. The index byte at E-4.
  def(0x0078e930, 1, 'u32', (R, s, k) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(s + 0x60))) <= 0) return 0;
    const r = regs(R, { esi: u32(s + 0x58), edi: s });
    const o = caller(R, E - 0x10, r);
    for (let i = 0; ;) {
      r.ebx = lo(r.ebx || 0, i);
      const x = o.X(r.esi, 0x1c, m.u32(u32(E - 4)));
      if (m.u8(x) === (k & 0xff)) { h('e930:found'); return x; }
      i = (i + 1) & 0xff;
      m.w8(u32(E - 4), i);
      if (!(i8(i) < i8(m.u8(u32(s + 0x60))))) { h('e930:none'); return 0; }
    }
  });

  // 0078e9d0 (thiscall on an offer; a clause kind; ret 4): al = 1 when none
  // of the offer's clauses (byte +0x60, the list +0x58) is or excludes it.
  // The index byte sits in the low byte of the saved ecx at E-4.
  def(0x0078e9d0, 1, 'u32', (R, s, k) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    m.w32(u32(E - 4), s);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    const r = regs(R, { esi: s });
    r.eax = lo(r.eax, m.u8(u32(s + 0x60)));
    saveReg(R, u32(E - 0x10), 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(r.eax) > 0) {
      r.ebx = u32(k); r.edi = u32(s + 0x58);
      const o = caller(R, E - 0x10, r);
      for (;;) {
        const x = u32(i8(m.u8(o.X(r.edi, 0x1c, m.u32(u32(E - 4))))));
        r.eax = x;
        if ((x & 0xff) === (k & 0xff)) { h('e9d0:same'); return lo(x, 0); }   // untested
        if ((o.A(0x0078dd00, s, u32(k), x) & 0xff) !== 0) { h('e9d0:excl'); return lo(r.eax, 0); }
        const i = (m.u8(u32(E - 4)) + 1) & 0xff;
        r.eax = lo(r.eax, i);
        m.w8(u32(E - 4), i);
        if (!(i8(i) < i8(m.u8(u32(s + 0x60))))) break;
      }
    }
    return lo(r.eax, 1);
  });

  // 008087d0 (thiscall on a nation's transfer rules): the byte +0x38, the
  // month of the end of the season; when 0xff worked out first: 5, or the
  // month (00976160) of the day 15 after the first word of the first window
  // (byte +0xc, list +4) whose byte +0xc is 5 (009761a0 of the year date at
  // 00d55744). SEH; a date at E-0x14; ebx, esi, edi at E-0x18 .. E-0x20.
  def(0x008087d0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7dc78);
    try {
      saveReg(R, u32(E - 0x18), 'ebx');
      saveReg(R, u32(E - 0x1c), 'esi');
      saveReg(R, u32(E - 0x20), 'edi');
      const r = regs(R, { esi: t });
      r.eax = m.u32(u32(E - 0xc));
      if (m.u8(u32(t + 0x38)) === 0xff) {
        const n = m.u8(u32(t + 0xc));
        r.eax = lo(r.eax, n);
        m.w8(u32(E - 0x14), 0);
        r.ebx = lo(r.ebx || 0, 0);
        let found = 0;
        if (i8(n) > 0) {
          r.edi = u32(t + 4);
          const o = caller(R, E - 0x20, r);
          for (;;) {
            const x = o.X(r.edi, 0x24, m.u32(u32(E - 0x14)));
            if (m.u8(u32(x + 0xc)) === 5) { found = x; break; }
            const i = (r.ebx + 1) & 0xff;
            r.ebx = lo(r.ebx, i);
            r.eax = lo(r.eax, m.u8(u32(t + 0xc)));
            m.w8(u32(E - 0x14), i);
            if (!(i8(i) < i8(r.eax))) break;
          }
          if (found !== 0) {
            h('87d0:window');
            m.w32(u32(E - 0x14), DATE_VT);
            m.w16(u32(E - 0xe), 0x76c);
            m.w16(u32(E - 0x10), 0);
            m.w32(u32(E - 4), 0);
            const d = o.A(0x009761a0, 0x00d55744, (m.u16(found) + 0xf) & 0xffff);
            m.w16(u32(E - 0xe), m.u16(u32(d + 6)));
            m.w16(u32(E - 0x10), m.u16(u32(d + 4)));
            o.A(0x00976160, u32(E - 0x14));
            m.w8(u32(t + 0x38), r.eax & 0xff);
            return r.eax;
          }
        }
        h('87d0:none');   // untested
        m.w8(u32(t + 0x38), 5);
      } else h('87d0:known');
      return lo(r.eax, m.u8(u32(t + 0x38)));
    } finally { done(); }
  });

  // 00807b90 (thiscall): the first item of the list +0x10 (byte +0x18) whose
  // byte 0 is 0 and byte +4 is 5, or 0. The index byte at E-4 (saved ecx).
  def(0x00807b90, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    m.w8(u32(E - 4), 0);
    if (i8(m.u8(u32(t + 0x18))) > 0) {
      const r = regs(R, { esi: u32(t + 0x10), edi: t });
      const o = caller(R, E - 0x10, r);
      for (let i = 0; ;) {
        r.ebx = lo(r.ebx || 0, i);
        const x = o.X(r.esi, 0x24, m.u32(u32(E - 4)));
        if (m.u8(x) === 0 && m.u8(u32(x + 4)) === 5) { h('7b90:found'); return x; }
        i = (i + 1) & 0xff;
        m.w8(u32(E - 4), i);
        if (!(i8(i) < i8(m.u8(u32(t + 0x18))))) break;
      }
    }
    h('7b90:none');
    return 0;
  });

  // 006c29f0 (thiscall on a nation): al = the month its season ends
  // (008087d0 of [[vf 0x20(1) + 0x28] + 0x4c]), or 5. The first call fills
  // the look-up 00d53e28 (guard 00d53e2c). SEH; esi at E-0x10.
  def(0x006c29f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6cade);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      const o = caller(R, E - 0x10, regs(R, { esi: t }));
      if ((m.u8(0x00d53e2c) & 1) === 0) {
        h('29f0:first');
        m.w32(0x00d53e2c, m.u32(0x00d53e2c) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(0x00d53e28, o.A(0x009824d0, null, m.u8(0x00d0d312)));
        m.w32(u32(E - 4), 0xffffffff);
      }
      if (o.X(t, 0x20, 1) !== 0 && m.u32(u32(o.X(t, 0x20, 1) + 0x28)) !== 0) {
        const x = m.u32(u32(m.u32(u32(o.X(t, 0x20, 1) + 0x28)) + 0x4c));
        o.r.eax = m.u32(u32(o.r.eax + 0x28));
        if (x !== 0) return o.A(0x008087d0, x);
        h('29f0:no-rules');   // untested
      } else h('29f0:none');   // untested
      return lo(o.r.eax, 5);
    } finally { done(); }
  });

  // 00765500 (cdecl): the date a contract of a length kind ends (out; the
  // start date d; the season's last month; the kind): kind 1 the month of d
  // a year on, else the last month 1, 2, 3, 4, 5, 5 years on (kinds 2, 4,
  // 8, 0x10, 0x20, 0x40): the last day of that month (009770e0); another
  // kind: no date. SEH; a date at E-0x14; esi, edi at E-0x18, E-0x1c; the
  // month goes in the low byte of the last argument.
  def(0x00765500, 4, 'u32', (R, _, out, d, mon, kind) => {
    const m = R.m, E = R.sp;
    out = u32(out); d = u32(d);
    const done = seh(R, E, 0x00a769a8);
    try {
      saveReg(R, u32(E - 0x18), 'esi');
      saveReg(R, u32(E - 0x1c), 'edi');
      m.w32(u32(E - 0x14), DATE_VT);
      m.w16(u32(E - 0xe), 0x76c);
      m.w16(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      const r = regs(R, {});
      const o = caller(R, E - 0x1c, r);
      const k = kind & 0xff;
      let esi;
      if (k === 1) {
        r.esi = d;
        m.w8(u32(E + 0x10), o.A(0x00976160, d) & 0xff);
        esi = lo16(d, m.u16(u32(d + 6)) + 1);
      } else {
        m.w8(u32(E + 0x10), m.u8(u32(E + 0xc)));
        const y = { 2: 1, 4: 2, 8: 3, 0x10: 4, 0x20: 5, 0x40: 5 }[k];
        esi = y === undefined ? 0 : lo16(r.esi || 0, m.u16(u32(d + 6)) + y);
      }
      h('5500:' + k.toString(16));
      const mo = m.u32(u32(E + 0x10));
      r.esi = esi; r.edi = mo;
      r.eax = o.A(0x009770e0, null, mo, esi);
      r.eax = lo16(r.eax, i8(r.eax));
      if ((esi & 0xffff) !== 0) {
        o.A(0x009773e0, u32(E - 0x14), r.eax, mo, esi, 0);
        m.w16(u32(out + 4), m.u16(u32(E - 0x10)));
        m.w16(u32(out + 6), m.u16(u32(E - 0xe)));
      } else {
        h('5500:no-year');   // untested
        m.w16(u32(out + 4), 1);
        m.w16(u32(out + 6), 0x76c);
      }
      m.w32(out, DATE_VT);
      return out;
    } finally { done(); }
  }, { cdecl: true });

  // 006c3bf0 (a club; a player; ret 8): the fee per match kind (0 when the
  // player is under 17 or the club's nation has no such rule: 00807b90 of
  // [[vf 0x20(1) + 0x28] + 0x4c]): five times the player's vf 0x1c when he
  // has one or a contract, else twenty times his value (0067e930). ebx, esi,
  // edi saved at E-4 .. E-0xc.
  def(0x006c3bf0, 2, 'u32', (R, _, x, p) => {
    const m = R.m, E = R.sp;
    x = u32(x); p = u32(p);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    if (p === 0) { h('3bf0:none'); return 0; }   // untested
    const r = regs(R, { ebx: p });
    const o = caller(R, E - 0xc, r);
    if (i8(o.X(vb(m, p, 4), 0x28, 0)) < 0x11) { h('3bf0:young'); return 0; }
    r.esi = x;
    if (x === 0 || i8(m.u8(u32(x + 0x60))) <= 0) { h('3bf0:no-club'); return 0; }   // untested
    r.edi = u32(x + 0x58);
    if (o.X(r.edi, 0x24, 0) === 0) { h('3bf0:no-team'); return 0; }   // untested
    const t0 = i8(m.u8(u32(x + 0x60))) > 0 ? o.X(r.edi, 0x24, 0) : 0;
    if (o.A(0x0074d2f0, t0) === 0) { h('3bf0:no-nation'); return 0; }   // untested
    const rule = () => o.X(o.A(0x0074d2f0, o.A(0x004027d0, x, 0)), 0x20, 1);
    if (rule() === 0) { h('3bf0:no-20'); return 0; }   // untested
    if (m.u32(u32(rule() + 0x28)) === 0) { h('3bf0:no-28'); return 0; }   // untested
    if (m.u32(u32(m.u32(u32(rule() + 0x28)) + 0x4c)) === 0) { h('3bf0:no-4c'); return 0; }   // untested
    if (o.A(0x00807b90, m.u32(u32(m.u32(u32(rule() + 0x28)) + 0x4c))) === 0) { h('3bf0:no-item'); return 0; }
    if (o.X(p, 0x1c) !== 0 || o.X(vb(m, p, 4), 0xdc) !== 0) {
      h('3bf0:fee');
      return u32(5 * o.X(p, 0x1c));
    }
    h('3bf0:value');   // untested
    m.w32(u32(E - 0x10), 0); m.w32(u32(E - 0x14), 0xffffffff); m.w32(u32(E - 0x18), 1);
    o.esp = u32(E - 0x18);
    const c = o.A(0x0074d2e0, o.A(0x004027d0, x, 0));
    o.esp = u32(E - 0xc);
    return u32(Math.imul(o.A(0x0067e930, p, c, 1, 0xffffffff, 0), 20));
  });

  // 006c0380 (thiscall on an offer; a flag not read; ret 4): the release
  // clause's sum for the person at the offer's club (+8): the player's value
  // raised by the factor, and by half and more when the person would ask for
  // much (ambition and ability against the club's standing); at least the
  // asking price's size and 150000; 0 for a person close to the club. The
  // frame (from E): -0x18 this, -0x1d the club's level byte, -0x1e a flag,
  // -0x1c the sum, -0x10, -0x14 scratch, -8 a double; ebx, ebp, edi, esi at
  // -0x24 .. -0x30.
  def(0x006c0380, 1, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const r0 = R.regs || {};
    const K = a => f64(m, a);
    const b = a => i8(m.u8(u32(a)));
    const d = a => m.u32(u32(a)) | 0;
    saveReg(R, u32(E - 0x24), 'ebx');
    saveReg(R, u32(E - 0x28), 'ebp');
    saveReg(R, u32(E - 0x2c), 'edi');
    const r = regs(R, { ebx: lo(r0.ebx || 0, 0xa), ebp: s, edi: 0 });
    const o = caller(R, E - 0x2c, r);
    m.w32(u32(E - 0x18), s);
    m.w8(u32(E - 0x1d), 0xa);
    m.w32(u32(E - 0x1c), 0);
    m.w8(u32(E - 0x1e), 0);
    const club = () => m.u32(u32(s + 8));
    let sum = 0;
    if ((o.X(club(), 0x18) & 0xff) !== 0) {
      saveReg(R, u32(E - 0x30), 'esi');
      o.esp = u32(E - 0x30);
      const con = o.pv(0xdc);
      r.esi = con;
      m.w32(u32(E - 0x10), con);
      if ((o.X(club(), 0x18) & 0xff) !== 0) {
        r.ebx = u32(div(i16(o.A(0x00754570, club())), 500));
        r.ebx = lo(r.ebx, r.ebx + 1);
        m.w8(u32(E - 0x1d), r.ebx & 0xff);
      } else h('0380:no-level');   // untested
      const listed = () => con !== 0 && (m.u32(u32(con + 0x28)) & 1) !== 0;
      // 1: the sum plain, 2: raised, 0: none
      const kind = () => {
        if (con !== 0 && m.u32(u32(con + 8)) === club() && listed()) { h('c0613:own'); return 1; }   // untested
        if (i16(o.qv(0x10)) > 0x4e2 && i16(o.qv(4)) > 0x50 && (con === 0 || i8(r.ebx) < 0x11)) {
          const pb = o.pb(), qb = vb(m, m.u32(PLY), 4);
          r.esi = pb; r.edi = pb; r.ebp = qb;
          r.ebx = u32(i8(o.X(pb, 0x164)));
          r.ebx = u32(div(i16(o.qv(0x10)), 50) + 4 * r.ebx);
          r.ebx = u32(r.ebx - 3 * i8(o.X(pb, 0x16c)));
          r.ebx = u32(r.ebx - i8(o.X(pb, 0x28, 0)));
          m.w32(u32(E - 0x14), r.ebx);
          w64(m, E - 8, (r.ebx | 0) + f64(m, FACT) * K(0x00adb7d8));
          const x = i8(o.X(qb, 0x16c));
          r.ebx = lo(r.ebx, m.u8(u32(E - 0x1d)));
          r.ebp = s;
          const y = x + 10 * i8(r.ebx);
          m.w32(u32(E - 0x14), y);
          if (y < f64(m, E - 8)) { h('c060e:wants'); return 2; }
          r.esi = con; r.edi = 0;
        }
        if (i8(o.pv(0x28, 0)) >= 0x18) { h('c0759:age'); return 0; }
        if (i16(o.qv(4)) <= 0x50) { h('c0759:able'); return 0; }
        if (!listed() && i8(o.qb(0x16c)) >= 6) { h('c0759:loyal'); return 0; }
        const pb = o.pb();
        r.esi = pb; r.edi = pb;
        r.ebp = u32(i16(o.qv(8)));
        r.ebp = u32(r.ebp + i16(o.qv(4)));
        m.w32(u32(E - 0x10), r.ebp);
        r.ebp = u32(i16(ftol((r.ebp | 0) * K(0x00ab5ec8))));
        r.ebp = u32(r.ebp - 3 * i8(o.X(pb, 0x16c)));
        r.ebp = u32(r.ebp + 2 * i8(o.X(pb, 0x164)));
        const more = (r.ebp | 0) > i8(r.ebx) * 0xf;
        r.ebp = s;
        h('c05e4:' + (more ? 1 : 0));
        return more ? 2 : 0;
      };
      const k = kind();
      if (k !== 0) {
        if (k === 2) m.w8(u32(E - 0x1e), 1);
        if ((o.X(club(), 0x18) & 0xff) !== 0) {
          const n = m.u32(u32(club() + 0x9c));
          if (n !== 0 && o.X(n, 8) === 0x2fd) { h('c0638'); o.pv(0x68); }   // untested
        }
        const v = d(VALUE);
        let edi = ftol(f64(m, FACT) * v * K(0x00ab6c28) + v);
        m.w32(u32(E - 0x1c), edi);
        r.edi = edi;
        if (b(E - 0x1e) !== 0) {
          const x = (edi | 0) * K(0x00bee8d0) + K(0x00c01ca0);
          const y = u32(edi + edi) | 0;
          w64(m, E - 0x10, y);
          let a = ftol(x > y ? x : y);
          m.w32(u32(E - 0x10), a);
          if ((a | 0) > 0x2625a0) { h('c06bb'); a = ftol((a | 0) * K(0x00c01c98) - K(0x00bfe160) + K(0x00bfe160)); }
          edi = u32(edi + a);
          r.edi = edi;
          const l = i8(o.pv(0x1b0, club()));
          if (l !== 0) { h('c06f9'); edi = u32(edi + div(Math.imul(l, edi), 100)); }   // untested
        }
        const ask = d(ASK);
        if (ask > -1 && ask > 0x2625a0 && (edi | 0) < ask) {
          h('c0729');   // untested
          const a = ftol(ask * K(0x00adb570));
          edi = u32(ask + 0xb71b0);
          if ((edi | 0) <= (a | 0)) edi = a;
        }
        if ((edi | 0) < 0x249f0) { h('c074e'); edi = 0x249f0; }   // untested
        sum = edi;
      }
      r.esi = r0.esi;
      o.esp = u32(E - 0x2c);
    } else h('c075a:no-club');   // untested
    r.edi = sum;
    if ((o.pv(0x1b0, club()) & 0xff) !== 0) {
      if (i8(o.pv(0x28, 0)) < 0x14) { h('c07b0:young'); return 0; }   // untested
      if (i8(o.pv(0x16c)) > 0xa) { h('c07b0:loyal'); return 0; }   // untested
    }
    return sum;
  });

  // 00769960 (thiscall on a player t; a club; ret 4): al = how the club
  // rates the player, 1 (a key player) .. 7 (not needed), 8 (on loan, vf
  // 0x1c of the contract 2); at the own club by the present kind (vf 0x20 of
  // the contract) and its morale byte +0x24, elsewhere by the abilities
  // against the club's reputation. The frame: esi, edi, ebx, ebp at E-0x14
  // .. E-0x20, doubles at E-0x10, E-8; the argument is scratch. fnstsw
  // leaves the comparison's flags in ah.
  def(0x00769960, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const K = a => f64(m, a);
    saveReg(R, u32(E - 0x14), 'esi');
    saveReg(R, u32(E - 0x18), 'edi');
    const r = regs(R, { esi: t });
    const o = caller(R, E - 0x18, r);
    const pb = vb(m, t, 4);
    const ret = (k, l) => { h('9960:' + l); return lo(r.eax, k); };
    let con = 0;
    if (!((o.X(t, 0x68) & 0xff) !== 0 && o.X(pb, 0x98) === club)) {
      con = o.X(pb, 0xdc);
      r.edi = con;
      if (con !== 0 && (o.X(con, 0x1c) & 0xff) === 2) return ret(8, '9a08');
    }
    r.edi = con;
    saveReg(R, u32(E - 0x1c), 'ebx');
    saveReg(R, u32(E - 0x20), 'ebp');
    o.esp = u32(E - 0x20);
    const age = i8(o.X(pb, 0x28, 0));
    r.ebx = lo(r.ebx || 0, age);
    // the return address of a call without arguments stays at E-0x24: a later
    // message (008176b0) copies two bytes of that slot
    const X = (ra, p, slot) => { m.w32(u32(E - 0x24), ra); return o.X(p, slot); };
    if (con !== 0 && X(0x007699bf, pb, 0x98) === club) {
      const k = i8(X(0x007699d0, con, 0x20));
      r.eax = u32(k);
      const mo = i8(m.u8(u32(con + 0x24)));
      const low = (lim, l) => ret(mo <= lim ? 7 : 4, l);
      switch (u32(k)) {
        case 0:
          if (age > 0x15) return mo > 0x4b ? ret(1, '0a') : mo >= 0x28 ? ret(2, '0b') : mo >= 0xa ? ret(3, '0c') : low(-30, '0d');
          if (mo > 0) return ret(5, '0e');
          if (mo > -30) return ret(6, '0f');
          return i8(X(0x00769c24, pb, 0x164)) > 5 ? ret(6, '0g') : ret(7, '0h');
        case 1: return mo > 0x2d ? ret(1, '1a') : ret(mo <= 0x19 ? 3 : 2, '1b');
        case 2:
          if (mo > 0x4b) {
            const a = 10 * i8(X(0x00769a4f, pb, 0x16c));
            m.w32(u32(E + 4), a);
            r.ebp = u32(i8(X(0x00769a66, pb, 0x164)) * 0x19 - a);
            r.ebp = u32(r.ebp + i16(X(0x00769a79, t, 0xc)));
            if ((r.ebp | 0) > 0x186a && age > 0x17 && age < 0x22) return ret(1, '2a');
          }
          return mo > 0x19 ? ret(2, '2b') : ret(mo <= 0 ? 4 : 3, '2c');
        case 3: return mo > 0x37 && age > 0x17 && age < 0x22 ? ret(2, '3a') : ret(mo <= 0 ? 4 : 3, '3b');
        case 4:
          if (mo > 0x41 && age > 0x17) return ret(age > 0x22 ? 3 : 2, '4a');
          return mo > -30 ? ret(4, '4b') : ret(age >= 0x18 ? 7 : 5, '4c');
        case 5:
          if (age <= 0x18) return i8(X(0x00769b48, pb, 0x164)) > 5 && i16(X(0x00769b57, t, 0x10)) > 0x4e2 ? ret(5, '5a') : ret(6, '5b');
          if (age > 0x22) return ret(4, '5c');
          return mo > 0x4b ? ret(2, '5d') : mo <= 0 ? low(-30, '5e') : ret(3, '5f');
        case 6:
          if (age <= 0x17) return i16(X(0x00769ba9, t, 0x10)) > 0x4e2 && i8(X(0x00769bc7, pb, 0x164)) > 0xf ? ret(5, '6a') : ret(6, '6b');
          return mo > 0x4b ? ret(1, '6c') : mo > 0x1e ? ret(2, '6d') : mo > 0 ? ret(3, '6e') : low(-50, '6f');
        default: return ret(7, '7');
      }
    }
    r.edi = u32(i16(X(0x00769c3f, t, 4)) * 0x32);
    const pot = r.edi | 0;
    m.w32(u32(E - 8), pot);
    const now = i16(X(0x00769c50, t, 0x10));
    // the two getters above load ax only: the high half is the table's
    r.eax = lo16(m.u32(t), now);
    r.ebp = u32(now);
    m.w32(u32(E - 0x10), now);
    if (pot > 0x1f40) return ret(1, 'pot');
    r.edi = club;
    w64(m, E - 0x10, now);
    // the club's reputation times a factor below x (fcomp, fnstsw ax)
    const below = (k, x, own, ra) => {
      m.w32(u32(E - 0x24), ra);
      const v = i16(o.A(0x00754570, club));
      m.w32(u32(E + 4), v);
      if (own) r.eax = u32(v);
      const a = v * K(k);
      r.eax = lo16(r.eax, a < x ? 0x100 : a === x ? 0x4000 : 0);
      return a < x;
    };
    if (below(0x00adb5c8, now, true, 0x00769c76) && now > 0x109a) return ret(1, 'now');
    w64(m, E - 8, pot);
    if (below(0x00bfdca0, pot, false, 0x00769cad)) return ret(1, 'pot1');
    if (below(0x00afbe08, pot, false, 0x00769cd4)) return ret(2, 'pot2');
    if (below(0x00ae87d8, pot, true, 0x00769d03)) return ret(3, 'pot3');
    if (age >= 0x16) return ret(4, 'old');
    r.eax = u32(i16(X(0x00769d37, t, 8)) * 0x32);
    const fut = r.eax | 0;
    m.w32(u32(E + 4), fut);
    if (fut > 0x1b58) return ret(5, 'fut');
    w64(m, E - 8, fut);
    return below(0x00adc648, fut, true, 0x00769d5b) ? ret(5, 'fut5') : ret(6, 'fut6');
  });

  // 0078eae0 (cdecl; a person's base p or 0; the value): sets the shared
  // globals: the contract object (00722030), the player object (00722050),
  // the value and the factor ([p+8] over [[00d54efc]] + 8). esi at E-4.
  def(0x0078eae0, 2, 'u32', (R, _, p, v) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    if (p === 0) { m.w32(PER, 0); m.w32(PLY, 0); return 0; }
    const o = caller(R, E - 4, regs(R, { esi: p, eax: 0 }));
    m.w32(PER, o.A(0x00722030, p));
    m.w32(PLY, o.A(0x00722050, p));
    const x = m.u32(0x00d54efc);
    const f = (m.u32(u32(p + 8)) | 0) / (m.u32(u32(m.u32(x) + 8)) | 0);
    m.w32(VALUE, u32(v));
    w64(m, FACT, f);
    return x;
  }, { cdecl: true });

  // The offer's fields. Each is a method of the offer s; its first argument
  // is an address of another value (then eax = what the difference is worth
  // against the wage +0x10) or 0 (then the field is set). 0069a510 passes 0;
  // the other halves (labels with ':ask') run from 0078d210 (below 0078f8b0).
  const pay = (m, s, k) => ftol((m.u32(u32(s + 0x10)) | 0) * f64(m, k));

  // 0078cf60 (the job byte +0x45): the person's vf 0x9c, corrected by
  // 00722910 with the club's vf 0x18, 00722520, 00722530, vf 0x13c, 0x138.
  // esi, edi at E-4, E-8.
  def(0x0078cf60, 1, 'u32', (R, s, a) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: s, edi: a });
    const o = caller(R, E - 8, r);
    const job = () => m.u8(u32(s + 0x45));
    if (a !== 0) {
      h('cf60:ask');
      if (m.u8(a) === job()) return 0;
      if ((o.A(0x00722520, null, job()) & 0xff) === 0 || (o.A(0x00722520, null, m.u8(a)) & 0xff) === 0) return pay(m, s, 0x00bf3388);
      if (m.u32(PLY) !== 0 && i8(o.qb(0x28, 0)) > 0x1e) return pay(m, s, 0x00bee828);
      return pay(m, s, 0x00ab6e98);
    }
    const set = v => m.w8(u32(s + 0x45), v);
    set(o.pv(0x9c));
    const c = o.X(m.u32(u32(s + 8)), 0x18);
    r.eax = job();
    if ((o.A(0x00722910, null, job(), c) & 0xff) === 0) { h('cf60:d029'); set(m.u32(PLY) === 0 ? 2 : 1); }   // untested
    if ((o.A(0x00722520, null, job()) & 0xff) !== 0 && m.u32(PLY) === 0) { h('cf60:d054'); set(2); }   // untested
    if ((o.A(0x00722530, null, job()) & 0xff) !== 0 && (o.pv(0x13c) & 0xff) === 0) { h('cf60:d085'); set(1); }   // untested
    if (job() === 0) { h('cf60:d090'); set((o.pv(0x138) & 0xff) === 0 ? 2 : 1); }   // untested
    return 0;
  });

  // 0078d0c0 (the squad kind +0x25): 00769960 at the club, 0xff without
  // one. esi at E-4.
  def(0x0078d0c0, 1, 'u32', (R, s, a) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    const q = m.u32(PLY);
    saveReg(R, u32(E - 4), 'esi');
    if (q === 0) { h('d0c0:none'); return 0; }   // untested
    const o = caller(R, E - 4, regs(R, { esi: s }));
    if (a !== 0) {
      h('d0c0:ask');
      const x = i8(m.u8(a)), k = i8(m.u8(u32(s + 0x25)));
      if (x === k) return 0;
      if (x < k) return i8(o.pv(0x164)) <= 0xf ? 0 : pay(m, s, 0x00adb640);
      if (k === 1 || k === 2 || k === 3) return pay(m, s, x === k + 1 ? 0x00adb6f8 : 0x00c1b880);
      if (k === 4) return pay(m, s, x === 5 ? 0x00ab6e98 : 0x00adb6f8);
      if (k === 5) return pay(m, s, x === 6 ? 0x00adb6f8 : 0x00bf3388);
      return pay(m, s, k === 6 ? 0x00bf3388 : 0x00c1b880);
    }
    if ((o.X(m.u32(u32(s + 8)), 0x18) & 0xff) === 0) { h('d0c0:no-club'); m.w8(u32(s + 0x25), 0xff); return 0xffffffff; }   // untested
    const k = o.A(0x00769960, q, m.u32(u32(s + 8)));
    m.w8(u32(s + 0x25), k & 0xff);
    return u32(i8(k));
  });

  // 0078d1f0 (the wage +0x10): 00d55128
  def(0x0078d1f0, 1, 'u32', (R, s, a) => {
    const m = R.m;
    s = u32(s); a = u32(a);
    if (a !== 0) { h('d1f0:ask'); return u32(m.u32(a) - m.u32(u32(s + 0x10))); }   // untested
    m.w32(u32(s + 0x10), m.u32(WAGE));
    return 0;
  });

  // 0078d2a0 (the appearance fee +0x48): for the squad kinds 4, 5, 6 a share
  // of the wage by the person's vf 0x170, 0x164, 0x16c. esi at E-4.
  def(0x0078d2a0, 1, 'u32', (R, s, a) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    saveReg(R, u32(E - 4), 'esi');
    const set = v => { m.w32(u32(s + 0x48), v); return u32(v); };
    if (m.u32(PLY) === 0) { h('d2a0:none'); return set(0); }   // untested
    const k = m.u8(u32(s + 0x25));
    if (a !== 0) {
      h('d2a0:ask');
      if (k !== 4 && k !== 5 && k !== 6) return 0;
      m.w32(u32(E + 4), m.u32(a) - m.u32(u32(s + 0x48)));
      return ftol((m.u32(u32(E + 4)) | 0) * f64(m, k === 4 ? 0x00beda10 : 0x00ab5ec8));
    }
    if (k !== 4 && k !== 5 && k !== 6) return set(0);
    const o = caller(R, E - 4, regs(R, { esi: s }));
    if (i8(o.pv(0x170)) > 0xa || i8(o.pv(0x164)) > 0xa) { h('d2a0:high-' + (k === 4 ? 4 : 5)); return set(pay(m, s, k === 4 ? 0x00adb5d8 : 0x00ab5ec8)); }
    const low = i8(o.pv(0x16c)) < 6;
    h('d2a0:' + (low ? 'low-' : 'mid-') + (k === 4 ? 4 : 5));
    return set(pay(m, s, k === 4 ? (low ? 0x00adb640 : 0x00adb5f0) : (low ? 0x00ab6c28 : 0x00adb638)));
  });

  // The three bonuses: a share of the wage with the factor 00d55138, at
  // most a share of it and 5000, for a player one of whose attributes (vf
  // slots `has`) is at least 15. esi saved at E-4, `reg` at E-8.
  function bonus(R, s, a, off, tag, reg, has, k, d1, d2, ra, worth) {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    const slot = u32(s + off);
    saveReg(R, u32(E - 4), 'esi');
    if (m.u32(PLY) === 0) { h(tag + ':none'); m.w32(slot, 0); return 0; }
    saveReg(R, u32(E - 8), reg);
    const o = caller(R, E - 8, regs(R, { esi: s, [reg]: a }));
    if (a !== 0) {
      const f = worth(o);
      h(tag + ':ask-' + f.toString(16));
      m.w32(u32(E + 4), m.u32(a) - m.u32(slot));
      return ftol((m.u32(u32(E + 4)) | 0) * f64(m, f));
    }
    if (!has.some(v => i8(o.qv(v)) >= 0xf)) { h(tag + ':no'); m.w32(slot, 0); return 0; }
    h(tag + ':yes');
    const w = m.u32(WAGE) | 0;
    const t = div(w, d1);
    m.w32(u32(E + 4), t);
    let v = ftolAt(R, E - 8, ra, w * f64(m, FACT) * f64(m, k) + f64(m, 0x00ab5ed0) + t) | 0;
    if (v > div(w, d2)) { h(tag + ':share'); v = div(w, d2); }
    if (v > 0x1388) { h(tag + ':5000'); v = 0x1388; }
    m.w32(slot, v);
    return 0;
  }
  const worth4 = (k1, k2, k3, k4) => o => (i8(o.qv(0x9c)) >= 0xf ? 0x00ab5ec8 : i8(o.qv(0x98)) >= 0xf ? k1
    : i8(o.qv(0x94)) >= 0xf ? k2 : (o.A(0x00411dd0, o.ply()) & 0xff) !== 0 ? k3 : k4);
  // 0078d460 (+0x4c, vf 0x9c), 0078d5a0 (+0x50, vf 0x94, 0x98 or 0x9c),
  // 0078d700 (+0x54, vf 0x84)
  def(0x0078d460, 1, 'u32', (R, s, a) => bonus(R, s, a, 0x4c, 'd460', 'ebx', [0x9c], 0x00adb640, 20, 10, 0x0078d54f,
    worth4(0x00ae5260, 0x00ab6eb0, 0x00ab5ee0, 0x00bf8d40)));
  def(0x0078d5a0, 1, 'u32', (R, s, a) => bonus(R, s, a, 0x50, 'd5a0', 'edi', [0x94, 0x98, 0x9c], 0x00b054f0, 40, 20, 0x0078d6c1,
    worth4(0x00bee850, 0x00ae5260, 0x00ab5ee0, 0x00adb5f0)));
  def(0x0078d700, 1, 'u32', (R, s, a) => bonus(R, s, a, 0x54, 'd700', 'edi', [0x84], 0x00b054f0, 40, 20, 0x0078d7a0,
    o => (i8(o.qv(0x84)) >= 0xf ? 0x00ae5260 : 0x00ab5ee0)));

  // 0078d7f0 (the signing-on fee +0x40; a, two dates when a is set; ret
  // 0xc): a tenth of the player's value, at least 3 to 5 times the present
  // contract's wage, scaled by the player's level and the club's, then (at
  // the own club) by age, ambition and the squad kind +0x25. ebp, esi, edi,
  // ebx at E-0xc .. E-0x18; a double at E-8; the arguments are scratch.
  def(0x0078d7f0, 3, 'u32', (R, s, a, d1, d2) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    const K = x => f64(m, x);
    const fee = u32(s + 0x40);
    const v = () => m.u32(fee) | 0;
    const scale = k => { r.eax = ftol(v() * K(k)); m.w32(fee, r.eax); return r.eax | 0; };
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    const r = regs(R, { ebp: 0, esi: s });
    const o = caller(R, E - 0x10, r);
    if (m.u32(PLY) === 0 || (o.X(s, 0x1c) & 0xff) === 5) { h('d7f0:none'); m.w32(fee, 0); return 0; }   // untested
    saveReg(R, u32(E - 0x14), 'edi');
    o.esp = u32(E - 0x14);
    r.edi = a;
    if (a !== 0) {
      h('d7f0:ask');
      w64(m, E - 8, v());
      let n = o.A(0x00975770, u32(s + 0x1c), u32(s + 0x14)) | 0;
      m.w32(u32(E + 4), n);
      const x = ftol(f64(m, E - 8) / (n * K(0x00bfe180)));
      r.esi = x;
      w64(m, E - 8, m.u32(a) | 0);
      n = o.A(0x00975770, u32(d2), u32(d1)) | 0;
      m.w32(u32(E + 4), n);
      return u32(ftol(f64(m, E - 8) / (n * K(0x00bfe180))) - x);
    }
    if (v() < 0) { h('d7f0:d88a'); m.w32(fee, 0); }   // untested
    const club = m.u32(u32(s + 8));
    if ((o.X(club, 0x18) & 0xff) === 0) { h('d7f0:no-club'); return 0; }   // untested
    m.w32(fee, div(m.u32(VALUE), 10));
    r.edi = club;
    saveReg(R, u32(E - 0x18), 'ebx');
    o.esp = u32(E - 0x18);
    const age = i8(o.pv(0x28, 0));
    r.ebx = lo(r.ebx || 0, age);
    const lev = () => i16(o.qv(0x10));
    const rep = c => i16(o.A(0x00754570, c));
    if (i16(o.qv(0xc)) > 0x109a && age > 0x15 && o.pv(0xdc) !== 0) {
      const w = m.u32(u32(o.pv(0xdc) + 0x10)) | 0;
      const n = age >= 0x1e && w >= 0x88b8 ? (w >= 0xc350 ? 3 : 4) : 5;
      const x = u32(Math.imul(w, n)) | 0;
      h('d7f0:wage-' + n);
      if (v() < x) { h('d7f0:d949'); m.w32(fee, x); }
    }
    // cut by k, what is over the limit once more
    const cut = (k, lim, k2, add) => {
      const x = scale(k);
      if (x <= lim) return;
      h('d7f0:over-' + lim.toString(16));
      m.w32(u32(E + 4), x - lim);
      m.w32(fee, ftol((x - lim) * K(k2) + K(add)));
    };
    if (o.pv(0xdc) === 0 && lev() < 0xabe && rep(club) < 0x109a) { h('d7f0:d985'); cut(0x00ab6c28, 0x1388, 0x00adb5f0, 0x00beda28); }
    else if (lev() < 0x109a) { h('d7f0:d9d0'); cut(0x00ab5ec8, 0xc350, 0x00ab6c28, 0x00bfdbf0); }
    else if (lev() < 0x1676) { h('d7f0:da14'); cut(0x00ab6d28, 0x186a0, 0x00ab6c28, 0x00bfdbe0); }
    let own = 0;
    if (o.pv(0xdc) !== 0 && (o.X(m.u32(u32(o.pv(0xdc) + 8)), 0x18) & 0xff) !== 0) own = m.u32(u32(o.pv(0xdc) + 8));
    r.ebp = own;
    if (own === club && club !== 0) {
      let k = 0;
      if (age < 0x13 && lev() < 0xea6) { h('d7f0:dacb'); m.w32(fee, 0); }   // untested
      else {
        if (age < 0x15) {
          const x = (i8(o.qb(0x16c)) + 0x55) * 0x32;
          r.ebp = u32(x);
          if (lev() < x) {
            if (lev() < 0xcb2 && i8(o.pv(0x170)) < 0xf) k = 0x00ab6c28;
            else k = i8(o.pv(0x170)) < 0xa ? 0x00adb638 : 0x00ab5ec8;
          }
        }
        if (k === 0) {
          if (lev() < 0xdac && rep(club) < 0x109a) k = 0x00bee850;
          else if (age > 0x16 && age < 0x20 && i8(o.pv(0x16c)) > 0xf) k = 0x00ab6d28;
          else k = i8(o.pv(0x16c)) < 6 ? 0x00adb5f8 : 0x00afbe08;
        }
        h('d7f0:own-' + k.toString(16));
        scale(k);
      }
      const q = i8(m.u8(u32(s + 0x25)));
      h('d7f0:kind-' + (q >= 1 && q <= 4 ? q : 0));
      scale({ 1: 0x00adc648, 2: 0x00ab6d10, 3: 0x00ab6d28, 4: 0x00adb638 }[q] || 0x00ab6c28);
      return 0;
    }
    if (own !== 0) {
      if (rep(own) < 0x109a) { h('d7f0:dca7'); scale(0x00ab5ec8); }
      const n = m.u32(u32(own + 0x9c));
      if (n !== 0 && i8(m.u8(u32(n + 0xa7))) < 0xc) { h('d7f0:dccb'); scale(0x00ab6c28); }
    }
    return 0;
  });

  // 0078df70 (the length +0x44, a bit 1 .. 0x40, and the end date +0x1c; a,
  // the present contract c; ret 8). ebx, ebp, esi, edi at E-0xc .. E-0x18;
  // a date at E-0x10 .. E-8 (cleared at E-8 first); E+4, E+8 scratch.
  def(0x0078df70, 2, 'u32', (R, s, a, c) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a); c = u32(c);
    for (const [i, x] of [[0xc, 'ebx'], [0x10, 'ebp'], [0x14, 'esi'], [0x18, 'edi']]) saveReg(R, u32(E - i), x);
    m.w32(u32(E - 8), 0);
    const r = regs(R, { esi: s });
    const o = caller(R, E - 0x18, r);
    const kind = () => m.u8(u32(s + 0x44));
    const setk = v => m.w8(u32(s + 0x44), v);
    if (a !== 0) {
      // the worth of another length than the one the person would take
      const w = (k, l) => { h('df70:ask-' + l); return pay(m, s, k); };
      const no = l => { h('df70:ask-' + l); return 0; };
      const x = o.A(0x0078d210, null, i8(m.u8(a))) | 0;
      r.ebx = u32(x);
      o.esp = u32(E - 0x18);
      o.A(0x0078df70, s, 0, 0);
      const y = o.A(0x0078d210, null, kind()) | 0;
      r.ebp = u32(y);
      m.w32(u32(E + 4), y);
      const age = i8(o.pv(0x28, 0));
      m.w32(u32(E + 8), age);
      const q = o.A(0x00722050, o.pb());
      r.edi = q;
      if (q === 0 || age < 0x11) return no('none');
      const opt = bit => (m.u32(u32(s + 0x28)) & bit) !== 0;
      const e06a = () => (i8(o.pv(0x170)) > 0xf && i16(o.X(q, 0x10)) > 0x109a ? w(0x00ab6e98, 'e09a') : no('e06a'));
      const shorter = () => {                                 // 0078e24a
        if (x >= y) return no('same');
        if (opt(1)) return w(0x00adb5f0, 'e052a');
        return i8(o.pv(0x170)) < 6 ? w(0x00bee828, 'e0cd') : e06a();
      };
      if (age < 0x17) {
        if (x <= y) return shorter();
        if (opt(1)) return w(0x00bf3398, 'e01f');
        return i8(o.pv(0x170)) < 6 ? w(0x00adb5f0, 'e052') : e06a();
      }
      if (age < 0x1e) {
        const pb = vb(m, q, 4);
        r.ebp = o.X(q, 0xc);
        r.ebp = u32(r.ebp - i8(o.X(pb, 0x16c)) * 0x19);
        r.ebp = u32(r.ebp + i8(o.X(pb, 0x164)) * 0x32);
        r.ebp = u32(r.ebp + i8(o.X(pb, 0x170)) * 0x19);
        const lv = i16(r.ebp);
        if (x <= y) return shorter();
        if (opt(1)) return w(0x00adb6f8, 'e162');
        if (i8(o.pv(0x170)) < 6 && lv < 0x1482) return w(0x00ab6eb0, 'e19e');
        if (i8(o.pv(0x170)) > 0xf && i8(o.pv(0x16c)) < 0xa && i16(o.X(q, 0x10)) > 0x109a) {
          return lv >= 0x1676 ? w(0x00ab6e98, 'e09d') : w(0x00adb6f8, 'e207');
        }
        return x - y === 1 ? no('one') : w(0x00bee828, 'e232');
      }
      if (x === y) return no('same-30');
      if (x > y) {
        if (opt(0x10)) return w(0x00ab6e98, 'e09a-30');
        if (age > 0x20 || i8(o.X(vb(m, q, 4), 0x170)) < 0xa) return w(0x00ab6eb0, 'e19e-30');
        return w(0x00adb5f0, 'e052-30');
      }
      if (age >= 0x21 || i8(o.X(vb(m, q, 4), 0x170)) <= 5) return no('e2a9');
      return w(0x00bee828, 'e2ce');
    }
    const age = i8(o.pv(0x28, 0));
    r.ebx = lo(r.ebx || 0, age);
    if (age < 0x11) {
      h('df70:young');
      setk(0);
      m.w16(u32(s + 0x22), 0x76c);
      m.w16(u32(s + 0x20), 1);
      return 0;
    }
    const kd = (k, l) => { h('df70:' + l); setk(k); };
    if (m.u8(u32(s + 0x3a)) === 0) kd(2, 'e326');
    else if (age < 0x14) {
      if (i8(o.pv(0x170)) > 0xf && i16(o.qv(4)) > 0x78) kd(2, 'e360');
      else if (i8(o.pv(0x16c)) > 0xf) kd(0x10, 'e388');
      else kd(8, 'e439a');
    } else if (age < 0x1c) {
      const q = m.u8(u32(s + 0x25));
      if (q === 1 || q === 2) {
        if (i8(o.pv(0x16c)) > 0xf) kd(0x10, 'e3e4');
        if (i8(o.pv(0x170)) > 0xf && i8(o.pv(0x164)) > 0xf && i8(o.pv(0x16c)) < 6) kd(4, 'e460a');
        else kd(8, 'e439b');
      } else if (i8(o.pv(0x16c)) > 0xa) kd(0x10, 'e3c0');
      else kd(8, 'e439c');
    } else if (i8(o.pv(0x170)) >= 0xf) kd(4, 'e460b');
    else kd(8, 'e45a');
    m.w8(u32(E + 4), 6);
    const club = () => m.u32(u32(s + 8));
    if ((o.X(club(), 0x18) & 0xff) !== 0) {
      r.edi = club();
      if (m.u32(u32(r.edi + 0x9c)) !== 0) {
        if (i16(o.A(0x00754570, r.edi)) < 0x109a && kind() === 0x10 && age > 0x17) { h('df70:e49a'); setk(8); }
        m.w8(u32(E + 4), o.A(0x006c29f0, m.u32(u32(r.edi + 0x9c))));
      } else h('df70:no-nation');   // untested
    } else h('df70:no-club');   // untested
    const from = u32(s + 0x14), to = u32(s + 0x1c), tmp = u32(E - 8);
    r.ebp = from;
    const copy = d => { m.w16(u32(to + 6), m.u16(u32(d + 6))); m.w16(u32(to + 4), m.u16(u32(d + 4))); };
    copy(o.A(0x00765500, null, tmp, from, m.u32(u32(E + 4)), kind()));
    r.edi = to;
    if (kind() === 2 && (o.A(0x00975770, to, from) | 0) < 0x16d) {
      h('df70:e4f2');
      setk(1);
      m.w8(u32(E + 4), 6);
      if ((o.X(club(), 0x18) & 0xff) !== 0) {
        const n = m.u32(u32(club() + 0x9c));
        if (n !== 0) m.w8(u32(E + 4), o.A(0x006c29f0, n));
      }
      copy(o.A(0x00765500, null, tmp, from, m.u32(u32(E + 4)), kind()));
    }
    r.ebp = c;
    if (c === 0) return 0;
    if ((o.A(0x00420d80, o.A(0x00547b90, c, tmp), to) & 0xff) === 0) { h('df70:later'); return 0; }
    // the present contract runs longer: its end is kept, unless a good
    // player with a clause, unhappy there and hardly loyal, is of the age
    if ((m.u32(u32(c + 0x28)) | m.u32(u32(c + 0x2c))) !== 0) {
      const mo = i8(m.u8(u32(c + 0x30)));
      r.ebx = lo(r.ebx, mo);
      const free = () => {
        if (i8(o.pv(0x16c)) + mo > -0x19) return false;
        if (i8(o.pv(0x16c)) > 5) return false;
        if (club() !== 0 && o.A(0x004027d0, club(), 0) !== 0) {
          r.ebx = m.u32(o.pb());
          const t = o.A(0x004027d0, club(), 0);
          if ((o.pv(0x158, t) & 0xff) !== 1) { h('df70:e605'); return false; }   // untested
        }
        if (i16(o.qv(0xc)) < 0x186a) return false;
        if (i8(o.pv(0x28, 0)) < 0x18) return false;
        if (i8(o.pv(0x28, 0)) > 0x1c) return false;
        const m2 = i8(m.u8(u32(c + 0x24)));
        r.ebx = lo(r.ebx, m2);
        if (i8(o.pv(0x170)) + m2 < 0x3c) return false;
        const q = o.A(0x00722050, o.pb());
        return q === 0 || i16(o.X(o.A(0x00722050, o.pb()), 4)) >= 0x50;
      };
      if (free()) { h('df70:free'); return 0; }   // untested
      h('df70:clause');   // untested
    }
    h('df70:e6b6');
    copy(o.A(0x00547b90, c, tmp));
    return 0;
  });

  // 0078e6e0 (professional terms, the byte +0x3a; a, a wage's address; ret
  // 8): 1, or 0 for a person under 17, or low wages (00d55128 at most 1000)
  // at a small club, where the wage is then cut (at least 50). ebx, esi at
  // E-4, E-8; E+4 scratch.
  def(0x0078e6e0, 2, 'u32', (R, s, a, p) => {
    const m = R.m, E = R.sp;
    s = u32(s); a = u32(a);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const flag = u32(s + 0x3a);
    const wage = m.u32(u32(s + 0x10)) | 0;
    if (a !== 0) {
      const x = m.u8(flag), y = m.u8(a);
      if (x === y || y === 1) { h('e6e0:ask-0'); return 0; }
      if (x !== 0) { h('e6e0:ask-1'); return u32(-wage << 1); }   // untested
      h('e6e0:ask-2');   // untested
      return ftol((m.u32(u32(p)) | 0) - wage * f64(m, 0x00adb5c8));
    }
    const r = regs(R, { ebx: 0, esi: s });
    const o = caller(R, E - 8, r);
    const yes = l => { h('e6e0:' + l); m.w8(flag, 1); return 0; };
    const no = l => { h('e6e0:' + l); m.w8(flag, 0); return 0; };
    const club = () => m.u32(u32(s + 8));
    const team = () => o.A(0x004027d0, club(), 0);
    if (m.u32(PER) !== 0 && o.A(0x00722010, o.pb()) !== 0 && wage < 0x7d) return no('e74b');
    const c = club();
    if (c === 0) return no('e756');
    const list = u32(c + 0x58);
    if (i8(m.u8(u32(c + 0x60))) <= 0 || o.X(list, 0x24, 0) === 0) return yes('no-team');
    if (o.A(0x0074d2e0, i8(m.u8(u32(c + 0x60))) > 0 ? o.X(list, 0x24, 0) : 0) === 0) return yes('no-club');
    if (m.u32(PLY) !== 0 && i8(o.qb(0x28, 0)) < 0x11) return no('young');
    if ((m.u32(WAGE) | 0) > 0x3e8) return yes('wage');
    if (m.u32(PLY) !== 0 && i16(o.qv(0x10)) > 0xfa0) return yes('able');
    if (i16(m.u16(u32(team() + 0x48))) > 0x7d0) return yes('team');
    if (i8(m.u8(u32(s + 0x25))) <= 3 && i16(m.u16(u32(team() + 0x48))) > 0x5dc) return yes('team-3');
    if ((m.u32(WAGE) | 0) > 0x1db) {
      const nat = () => m.u32(u32(o.A(0x0074d2e0, team()) + 0x9c));
      if (nat() !== 0) {
        for (const k of [0x321, 0x315, 0x86, 0x311]) if (o.X(nat(), 8) === k) return yes('nation');
      }
    }
    m.w8(flag, 0);
    let w = m.u32(WAGE) | 0;
    if (w > 0xaf) {
      h('e6e0:e8e5');
      m.w32(u32(E + 4), w - 0xaf);
      w = (0xaf - ftol((w - 0xaf) * f64(m, 0x00bf3388))) | 0;
      m.w32(WAGE, w);
    }
    if (w < 0x32) { h('e6e0:e910'); m.w32(WAGE, 0x32); }   // untested
    h('e6e0:part-time');
    return 0;
  });

  // The clauses. Each looks (b a flag byte set, c the clause of another
  // offer or 0) at what its own clause (vf 0x4c(kind) of the offer) is worth
  // against the wage, or (b 0) adds it to the list +0x58 (vf 4: kind dword,
  // amount) when the person would ask for it. The kind goes in the low byte
  // of the local at E-8.
  const add = (R, o, s, kind, v) => {
    R.m.w8(u32(R.sp - 8), kind);
    o.X(u32(s + 0x58), 4, R.m.u32(u32(R.sp - 8)), v);
  };
  // the person's side would take it up: 0078e9d0, and the manager (+0x30 of
  // the club's first team) agrees (vf 0x1c(1))
  const asks = (o, s, team, kind, m) => {
    if ((o.A(0x0078e9d0, s, kind) & 0xff) === 0) return false;
    const g = m.u32(u32(team + 0x30));
    return g !== 0 && (o.X(g, 0x1c, 1) & 0xff) !== 0;
  };

  // 0078eee0 (kind 0; b, c, a dword; ret 0xc): 006c0380's sum, or
  // 006c3bf0's. esi at E-0xc.
  def(0x0078eee0, 3, 'u32', (R, s, b, c, d) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u32(PLY) === 0 || m.u32(PER) === 0) { h('eee0:none'); return 0; }   // untested
    const o = caller(R, E - 0xc, regs(R, { esi: s }));
    if ((b & 0xff) !== 0) {
      const x = o.X(s, 0x4c, 0);
      h('eee0:ask-' + (x !== 0 ? 1 : 0) + (c !== 0 ? 1 : 0));
      if (x === 0) return c === 0 ? 0 : pay(m, s, 0x00adb5f0);
      const v = m.u32(u32(x + 4)) | 0;
      if (c === 0) return pay(m, s, v < 0x7a120 ? 0x00ab6e98 : 0x00adb6f8);
      // (0078ef66 .. 0078ef9e cannot be reached: the difference is <= 0)
      return ((v - m.u32(u32(c + 4))) | 0) > 0 ? pay(m, s, 0x00adb5f0) : pay(m, s, 0x00ab6e98);
    }
    const club = m.u32(u32(s + 8));
    if ((o.X(club, 0x18) & 0xff) === 0) { h('eee0:no-club'); return 0; }   // untested
    if (i8(m.u8(u32(club + 0x60))) > 0) o.X(u32(club + 0x58), 0x24, 0);
    let v = 0;
    if (i16(o.qv(0x10)) >= 0xabe) {
      const x = o.A(0x0078e9d0, s, 0) & 0xff;
      m.w8(u32(E - 8), 0);
      if (x !== 0) v = o.A(0x006c0380, s, u32(d));
      h('eee0:sum-' + (v !== 0 ? 1 : 0));
    } else { h('eee0:low'); m.w8(u32(E - 8), 0); }
    if (v === 0) v = o.A(0x006c3bf0, s, club, m.u32(PLY));
    if (v !== 0) { h('eee0:add'); add(R, o, s, 0, v); }
    return 0;
  });

  // 0078eb30 (kind 1; b, c; ret 8). esi, edi, ebx at E-0xc .. E-0x14.
  def(0x0078eb30, 2, 'u32', (R, s, b, c) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u32(PLY) === 0) { h('eb30:none'); return 0; }   // untested
    const r = regs(R, { esi: s });
    const o = caller(R, E - 0xc, r);
    const club = () => m.u32(u32(s + 8));
    if ((o.X(club(), 0x18) & 0xff) === 0) { h('eb30:no-club'); return 0; }   // untested
    saveReg(R, u32(E - 0x10), 'edi');
    o.esp = u32(E - 0x10);
    if ((b & 0xff) !== 0) {
      const x = o.X(s, 0x4c, 1);
      h('eb30:ask-' + (x !== 0 ? 1 : 0) + (c !== 0 ? 1 : 0));
      if (x === 0) return c === 0 ? 0 : pay(m, s, (m.u32(u32(c + 4)) | 0) >= 0xf4240 ? 0x00b054f0 : 0x00adb640);
      const v = m.u32(u32(x + 4)) | 0;
      if (c === 0) return pay(m, s, v >= 0xf4240 ? 0x00bf3398 : 0x00ab6e98);
      m.w32(u32(E + 4), v);
      const d = (v - m.u32(u32(c + 4))) | 0;
      if (d < 0) return pay(m, s, 0x00b054f0);
      const w = -(m.u32(u32(s + 0x10)) | 0) | 0;
      for (const [k, l] of [[0x00ab6c28, 0x00adb5d8], [0x00adb5f0, 0x00adb640], [0x00adb640, 0x00b054f0]]) {
        if (d > (ftol(f64(m, k) * v) | 0)) {
          h('eb30:over-' + k.toString(16));
          m.w32(u32(E + 4), w);
          return ftol(w * f64(m, l));
        }
      }
      return 0;
    }
    o.X(club(), 0x18);
    const t = o.A(0x004027d0, club(), 0);
    r.edi = t;
    if (i16(o.qv(0x10)) < 0x6d6) { h('eb30:low'); return 0; }
    if (!asks(o, s, t, 1, m)) { h('eb30:no'); return 0; }
    saveReg(R, u32(E - 0x14), 'ebx');
    o.esp = u32(E - 0x14);
    const ebx = r.ebx;
    r.ebx = m.u32(u32(t + 0x30));
    r.edi = u32(i16(o.A(0x007a7340, o.A(0x0074d2f0, t))));
    const n = i8(o.X(r.ebx, 0x60)) + 1;
    r.ebx = ebx;
    o.esp = u32(E - 0x10);
    if (n < (r.edi | 0)) { h('eb30:level'); return 0; }
    m.w8(u32(E - 8), 1);
    const v = o.A(0x006c0380, s, 0);
    if (v !== 0) { h('eb30:add'); add(R, o, s, 1, v); }   // untested
    return 0;
  });

  // 0078ed50 (kind 2; b, c; ret 8). esi, edi at E-0xc, E-0x10.
  def(0x0078ed50, 2, 'u32', (R, s, b, c) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u32(PLY) === 0) { h('ed50:none'); return 0; }   // untested
    const r = regs(R, { esi: s });
    const o = caller(R, E - 0xc, r);
    const club = () => m.u32(u32(s + 8));
    if ((o.X(club(), 0x18) & 0xff) === 0) { h('ed50:no-club'); return 0; }   // untested
    saveReg(R, u32(E - 0x10), 'edi');
    o.esp = u32(E - 0x10);
    if ((b & 0xff) !== 0) {
      const x = o.X(s, 0x4c, 2);
      h('ed50:ask-' + (x !== 0 ? 1 : 0) + (c !== 0 ? 1 : 0));
      if (x === 0) return c === 0 ? 0 : pay(m, s, 0x00adb640);
      const v = m.u32(u32(x + 4)) | 0;
      if (c === 0) return pay(m, s, v < 0x7a120 ? 0x00bf3398 : v < 0x2625a0 ? 0x00bf8d20 : 0x00c1b880);
      if (((v - m.u32(u32(c + 4))) | 0) < 0x7a120) return pay(m, s, 0x00bee828);
      return pay(m, s, v >= 0x2625a0 ? 0x00bf3398 : 0x00ab6e98);
    }
    o.X(club(), 0x18);
    const t = o.A(0x004027d0, club(), 0);
    r.edi = t;
    if (i16(o.qv(0x10)) < 0xabe) { h('ed50:low'); return 0; }
    if (!asks(o, s, t, 2, m)) { h('ed50:no'); return 0; }
    if (i8(o.X(m.u32(u32(t + 0x30)), 0x60)) <= 0) { h('ed50:level'); return 0; }
    m.w8(u32(E - 8), 2);
    const v = o.A(0x006c0380, s, 0);
    if (v !== 0) { h('ed50:add'); add(R, o, s, 2, v); }   // untested
    return 0;
  });

  // the worth of a clause by the length +0x44 of the offer
  const byLen = (m, s, two, three) => {
    const k = i8(m.u8(u32(s + 0x44)));
    return k === 1 || k === 2 ? 0 : k === 4 ? 0x00c17510 : k === 8 ? two : k === 0x10 ? three : 0x00ab6e98;
  };
  const oneTwo = (m, e) => { const k = i8(m.u8(u32(e))); return k > 0 && k <= 2; };

  // 0078f060 (kind 3, a yearly rise in percent; b, c, p, e; ret 0x10). edi,
  // ebx, esi at E-0xc .. E-0x14.
  def(0x0078f060, 4, 'u32', (R, s, b, c, p, e) => {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    saveReg(R, u32(E - 0xc), 'edi');
    if (m.u32(PLY) === 0) { h('f060:none'); return 0; }   // untested
    const r = regs(R, { edi: s });
    const o = caller(R, E - 0xc, r);
    if ((b & 0xff) !== 0) {
      const x = o.X(s, 0x4c, 3);
      h('f060:ask-' + (x !== 0 ? 1 : 0) + (c !== 0 ? 1 : 0));
      if (x === 0) return c === 0 ? 0 : pay(m, s, oneTwo(m, e) ? 0x00c17510 : 0x00b054f0);
      if (c !== 0) {
        const v = m.u32(u32(x + 4)) | 0, w = m.u32(u32(c + 4)) | 0;
        return v > w ? pay(m, s, 0x00bee828) : v < w ? pay(m, s, 0x00b054f0) : 0;
      }
      const k = byLen(m, s, 0x00bee828, 0x00c1b888);
      return k === 0 ? 0 : pay(m, s, k);
    }
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'esi');
    o.esp = u32(E - 0x14);
    r.esi = 0;
    const age = i8(o.pv(0x28, 0));
    r.ebx = lo(r.ebx || 0, age);
    const len = m.u8(u32(s + 0x44));
    if (len === 1 || len === 2) { h('f060:short'); return 0; }
    if (m.u8(u32(s + 0x25)) === 1 && i8(o.pv(0x16c)) < 0xa && i8(o.pv(0x164)) > 0xc) { h('f060:f1bc'); r.esi = 0xa; }
    const amb = () => i8(o.pv(0x170));
    if (age < 0x12) {
      if (amb() > 0xf || i16(o.qv(8)) > 0x8c) r.esi = 0x19;
      else r.esi = amb() < 6 ? 5 : amb() >= 0xa ? 0xf : 0xa;
      h('f060:18-' + r.esi);
    } else if (age < 0x18) {
      if (amb() > 0xf || i16(o.qv(8)) > 0x8c) r.esi = 0xf;
      else r.esi = amb() >= 6 ? 0xa : 5;
      h('f060:24-' + r.esi);
    }
    if ((o.A(0x0078e9d0, s, 3) & 0xff) !== 0 && r.esi !== 0) { h('f060:add'); add(R, o, s, 3, r.esi); }
    return 0;
  });

  // 0078f300 (kind 4), 0078f510 (kind 5): 10 for a key player hardly loyal
  // and ambitious, on more than two years; b, c, p (a wage's address), e;
  // ret 0x10. esi at E-0xc, edi (kind 4) at E-0x10.
  function ten(R, s, b, c, p, e, kind) {
    const m = R.m, E = R.sp;
    s = u32(s); c = u32(c);
    const tag = kind === 4 ? 'f300' : 'f510';
    saveReg(R, u32(E - 0xc), 'esi');
    if (m.u32(PLY) === 0) { h(tag + ':none'); return 0; }
    const r = regs(R, { esi: s });
    const o = caller(R, E - 0xc, r);
    if ((b & 0xff) !== 0) {
      const w = k => ftol((m.u32(u32(p)) | 0) * f64(m, k));
      const x = o.X(s, 0x4c, kind);
      h(tag + ':ask-' + (x !== 0 ? 1 : 0) + (c !== 0 ? 1 : 0));
      if (x === 0) return c === 0 ? 0 : w(oneTwo(m, e) ? 0x00c17510 : 0x00b054f0);
      if (c !== 0) {
        const v = m.u32(u32(x + 4)) | 0, y = m.u32(u32(c + 4)) | 0;
        return v > y ? w(0x00bf3388) : v < y ? w(0x00ab6c28) : 0;
      }
      const k = kind === 5 ? 0 : byLen(m, s, 0x00bf3388, 0x00c1b888);
      return k === 0 ? 0 : w(k);
    }
    const len = m.u8(u32(s + 0x44));
    if (len === 1 || len === 2) { h(tag + ':short'); return 0; }
    if (m.u8(u32(s + 0x25)) !== 1) { h(tag + ':not-key'); return 0; }
    let t = 0;
    if (kind === 4) {
      saveReg(R, u32(E - 0x10), 'edi');
      o.esp = u32(E - 0x10);
      t = o.A(0x004027d0, m.u32(u32(s + 8)), 0);
      r.edi = t;
    }
    if (i8(o.qb(0x16c)) > 0xa || i8(o.qb(0x164)) < 0xc) { h(tag + ':no'); return 0; }
    if (kind === 4) {
      if (!asks(o, s, t, 4, m)) { h('f300:refused'); return 0; }
      if (i8(o.X(m.u32(u32(t + 0x30)), 0x60)) <= 0) { h('f300:level'); return 0; }   // untested
    } else if ((o.A(0x0078e9d0, s, 5) & 0xff) === 0) { h('f510:refused'); return 0; }   // untested
    h(tag + ':add');
    r.eax = 0xa;
    add(R, o, s, kind, 0xa);
    return 0;
  }
  def(0x0078f300, 4, 'u32', (R, s, b, c, p, e) => ten(R, s, b, c, p, e, 4));
  def(0x0078f510, 4, 'u32', (R, s, b, c, p, e) => ten(R, s, b, c, p, e, 5));
  // ---- 0069a510 ------------------------------------------------------------

  // 0069a510 (thiscall on an offer object s; the person's contract object
  // c; a club; flags; an asking price; a kind byte; ret 0x14). ebx, ebp,
  // esi, edi saved at E-0x58 .. E-0x64 (= S). Locals (S + n):
  //   13 a byte: the person is not wanted; 14 the first team's club, 18 the
  //   person's contract (vf 0xdc) or 0, 1c days since it began (00762880),
  //   20 the club's wage limit (vf 0x20 of the finances +0xd0), 24 a word
  //   (0075fcc0: the offers open), 28 a kind byte (then a wage), 2c this,
  //   30 the squad kind byte (then a double), 38 the finances, 3c the team
  //   (then scratch), 44 the wage's factor (double), 4c / 50 the contract's
  //   flag words, 54 a weight (double), 5c 0068b4b0's score (double), 68 the
  //   age byte, 6c the club's level byte (00754400), 70 the flags, 74 the
  //   asking price (then scratch), 78 the kind byte (then scratch).
  def(0x0069a510, 5, 'u32', (R, s, c, club, flags, ask, kind) => {
    const m = R.m, E = R.sp, S = u32(E - 0x64);
    s = u32(s); c = u32(c); club = u32(club);
    const r0 = R.regs || {};
    const K = a => f64(m, a);
    const d = n => m.u32(u32(S + n)) | 0;      // a dword local, signed
    const p = n => m.u32(u32(S + n));          // the same as an address
    const wd = (n, v) => m.w32(u32(S + n), v);
    const w = n => i16(m.u16(u32(S + n)));
    const b = n => i8(m.u8(u32(S + n)));
    const wb = (n, v) => m.w8(u32(S + n), v);
    const g = n => f64(m, S + n);              // a double local
    const wg = (n, x) => w64(m, S + n, x);
    const st = (n, v) => { wd(n, u32(v)); return v | 0; };   // a scratch integer
    const wage = () => m.u32(WAGE) | 0;
    const setw = v => m.w32(WAGE, u32(v));

    saveReg(R, u32(E - 0x58), 'ebx');
    wd(0x3c, 0);
    wg(0x5c, K(0x00ab5ee0));
    saveReg(R, u32(E - 0x5c), 'ebp');
    saveReg(R, u32(E - 0x60), 'esi');
    wg(0x54, K(0x00ab5ee0));
    wg(0x44, K(0x00ab62b8));
    wd(0x2c, s);
    wb(0x28, 0);
    wb(0x13, 0);
    if (c === 0) { h('c008'); return eaxIn(R); }              // untested
    saveReg(R, S, 'edi');
    if (club === 0) { h('c007'); return eaxIn(R); }           // untested
    const r = regs(R, { ebx: 0, ebp: s, esi: c, edi: club });
    const o = caller(R, S, r);
    const { A, X } = o;
    const cb = vb(m, c, 4);                    // the person's base
    const cv = (slot, ...a) => X(cb, slot, ...a);

    // 0069a561: the offer's head: the club, dates, the interest byte +0x30
    wb(0x68, cv(0x28, 0));
    const age = b(0x68);
    m.w32(u32(s + 8), club);
    m.w8(u32(s + 0xc), m.u8(u32(club + 0x10)));
    m.w16(u32(s + 0x1a), m.u16(0x00d54f9e));
    m.w16(u32(s + 0x18), m.u16(0x00d54f9c));
    m.w8(u32(s + 0x24), 0);
    m.w8(u32(s + 0x26), 0);
    r.ebx = cb;
    wb(0x6c, (cv(0x16c) + 0x14) << 1);
    m.w8(u32(s + 0x30), cv(0x174) + b(0x6c));
    m.w8(u32(s + 0x31), 0xff);
    m.w16(u32(s + 0x38), 0);
    X(u32(s + 0x58), 0x18, 1, 1);
    r.eax = lo(r.eax, m.u8(u32(club + 0x60)));
    if (i8(r.eax) <= 0) { h('a5f0'); return r.eax; }          // untested
    r.edi = u32(club + 0x58);
    const team = X(r.edi, 0x24, 0);
    wd(0x3c, team);
    if (team === 0) { h('a609'); return 0; }                  // untested
    const cl = A(0x0074d2e0, team);
    wd(0x14, cl);
    if (cl === 0) { h('a61c'); return 0; }                    // untested
    const con = cv(0xdc);
    r.ebx = p(0x78);
    wd(0x18, con);
    const fin = m.u32(u32(cl + 0xd0));
    r.edi = fin;
    wd(0x38, fin);
    const kb = kind & 0xff;

    // 0069a654: the squad kind +0x25 and the club's limit for it
    const none = k => k === 0xff || k === 0 || k === 7;
    const sq = u32(s + 0x25);
    if (fin !== 0) {
      r.eax = cl;
      wb(0x6c, A(0x00754400, cl));
      // the kind as a human manager's side has it (00696780), or the
      // club's view of the player (00769960)
      const rate = () => {
        if ((d(0x70) & 1) === 0 && A(0x004027f0, cl) !== 0 && A(0x0074f6c0, A(0x004027f0, cl)) !== 0 &&
            A(0x00722010, vb(m, A(0x0074f6c0, A(0x004027f0, cl)), 4)) !== 0) {
          h('a6e4');                                          // untested
          if (kb === 0) wd(0x78, cb); else r.ebx = cb;
          const g1 = A(0x0074f6c0, A(0x004027f0, cl));
          r.edi = g1;
          const t = A(0x004027f0, cl);
          m.w32(u32(S - 4), t);
          m.w32(u32(S - 8), cb);
          o.esp = u32(S - 8);
          const x = A(0x00722010, vb(m, g1, 4));
          o.esp = S;
          A(0x00696780, x, cb, t);
        } else {
          m.w32(u32(S - 4), cl);
          o.esp = u32(S - 4);
          const x = A(0x00722050, cb);
          o.esp = S;
          A(0x00769960, x, cl);
        }
        m.w8(sq, r.eax & 0xff);
        return r.eax;
      };
      const limit = (a1, k) => { r.edi = fin; r.ebx = u32(kind); return X(fin, 0x20, cb, a1, k); };
      const k0 = m.u8(sq);
      let v;
      if (kb === 0) {
        r.eax = lo(r.eax, k0);
        if (none(k0) && A(0x00722050, cb) !== 0) { h('a691'); rate(); r.edi = fin; }   // untested
        v = A(0x00722050, cb) !== 0 ? limit(1, m.u8(sq)) : limit(2, m.u8(sq));
      } else if (!none(k0)) { h('a79e'); v = limit(u32(kind), lo(r.eax, k0)); }
      else if (con !== 0 && m.u32(u32(con + 8)) === cl) { h('a7cc'); v = limit(u32(kind), i8(m.u8(u32(con + 0x25)))); }   // untested
      else if (A(0x00722050, cb) !== 0) { h('a808'); v = limit(u32(kind), rate()); }
      else { h('a8fd'); v = limit(u32(kind), age < 0x17 ? 6 : 4); }   // untested
      wd(0x20, v);
    } else {
      h('a92d');   // untested
      wb(0x6c, 0);
      wd(0x20, 0x445c);
    }

    // 0069a93a: the player object, his value, the shared globals
    const q = A(0x00722050, cb);
    r.edi = q;
    const qb = q !== 0 ? vb(m, q, 4) : 0;
    const qv = (slot, ...a) => X(q, slot, ...a);
    const pv = (slot, ...a) => X(qb, slot, ...a);
    let val = 0;
    if (q !== 0) {
      wb(0x30, A(0x00769960, q, cl));
      if (none(m.u8(u32(S + 0x30)))) { h('a96b'); wb(0x30, age <= 0x17 ? 6 : 4); }   // untested
      val = A(0x0067e930, q, m.u32(u32(s + 8)), 1, 0xffffffff, 0);
    } else { h('a98e'); wb(0x30, 4); }   // untested
    A(0x0078eae0, null, cb, val);
    m.w32(ASK, p(0x74));
    m.w8(u32(s + 0x45), kb);
    if (kb === 0) { h('a9ba'); A(0x0078cf60, s, 0); }
    A(0x0078d0c0, s, 0);
    m.w8(u32(s + 0x24), { 1: 0x46, 2: 0x37, 3: 0x19, 4: 0, 5: 0, 6: 0xe7 }[m.u8(sq)] ?? 0x9c);
    h('a9d6:' + i8(m.u8(sq)));
    r.ebx = con;
    if (con !== 0) {
      wd(0x1c, i16(A(0x00762880, con, DATE, 0)));
      wd(0x4c, m.u32(u32(con + 0x28)));
      wd(0x50, m.u32(u32(con + 0x2c)));
    } else { h('aa2f'); wd(0x1c, 0); wd(0x4c, 0); wd(0x50, 0); }
    if (q !== 0) {
      r.eax = m.u32(u32(q + 4));
      wd(0x24, A(0x0075fcc0, vb(m, q, 8), 0));
      if (w(0x24) === 0 && pv(0x98) !== cl) { h('aa72'); wd(0x24, 1); }
    } else wd(0x24, 0);
    // the club he is at
    let cur = 0;
    if (A(0x00723c90, cb) !== 0 && A(0x0074d2e0, A(0x00723c90, cb)) !== 0) cur = A(0x0074d2e0, A(0x00723c90, cb));
    else h('aac7');
    r.ebx = cur;
    wd(0x78, cur);

    const flg = () => (d(0x4c) | d(0x50)) !== 0;
    const rep = x => i16(A(0x00754570, x));
    if (q !== 0) {
      // 0069aad5: how keen the club is (the byte 28)
      const keen = () => {
        const a = d(0x74);
        if (a === 0) {
          if (i16(qv(0xc)) > 0x1a5e) {
            if (con !== 0 && i16(A(0x00762880, con, DATE, 0)) === 0) return 3;
            if (cv(0x98) === 0) return 3;
          }
        } else if (a > 0x10b0760) return 1;                   // untested
        else if (a > 0x7270e0) return 2;
        if (cl !== cur && cur !== 0 && rep(cl) > 0x109a) {
          const x = rep(cur) + 0x1f4;
          r.ebx = u32(x);
          const y = rep(cl);
          r.ebx = cur;
          if (y > x) return 4;
        }
        if (d(0x1c) > 0x16d && cur !== 0 && rep(cur) > 0x128e && i16(qv(0xc)) > 0x1676) { h('aba8'); return 4; }
        return 0;
      };
      const kn = keen();
      h('keen:' + kn);
      if (kn !== 0) wb(0x28, kn);

      // 0069abad: at his own club, too soon for a new contract: the flags
      // lose bit 0 and get bit 2
      if (cl === cur && (qv(0x68) & 0xff) === 0 && (qv(0x6c) & 0xff) === 0) {
        r.ebx = p(0x70);
        const fl = p(0x70), since = d(0x1c);
        const lev = () => i16(qv(0x10));
        const early = () => {
          if ((fl & 2) !== 0 && since < (0x1e - i8(cv(0x170))) * 24) {
            r.ebx = u32(0x1482 - i16(i8(pv(0x16c)) * 0x19));
            if (lev() < (r.ebx | 0)) return 'ac3f';
            r.ebx = fl;
          }
          let ck = w(0x24) === 0;
          if (ck && b(0x6c) < 1 && lev() < 0x186a) {
            r.ebx = u32(rep(cl) + 0x2ee);
            if (lev() < (r.ebx | 0) || lev() < 0x109a) {
              const x = (0x1e - i8(cv(0x170))) * 24;
              r.ebx = fl;
              if (since < x && !flg()) return 'acd0';
            }
            r.ebx = fl;
          }
          if (ck && lev() < 0x1c52 && !flg() && since < i8(cv(0x16c)) * 12 + 0xb6) return 'ad21';
          if (i8(pv(0x170)) < 6 && i8(pv(0x28, 0)) < 0x18 && (qv(0x44) & 0xff) === 0 && lev() < 0xcb2) {
            m.w16(u32(S + 0x78), m.u16(u32(p(0x3c) + 0x48)));
            const x = lev();
            if (x < i16(d(0x78) + 0xfa) && since < 0xc8 - i8(pv(0x170))) return 'adb3';
          }
          wd(0x3c, d(0x4c) & 0x161a8);
          if (d(0x3c) === 0 && since < ((pv(8) | 0) % 0x23) + 0x14 && w(0x24) === 0) {
            wd(0x78, qb);
            r.ebx = u32(5 * i8(pv(0x164)));
            r.ebx = u32(lev() + 4 * r.ebx);
            const x = (i8(pv(0x16c)) + 0xaa) * 0x19;
            if ((r.ebx | 0) < x) { r.ebx = fl; return 'ae45'; }
            r.ebx = fl;
          }
          if ((since < 0xb4 && i8(pv(0x16c)) > 0x12) || lev() < 0x1482) {
            if (since < (0x2d - i8(pv(0x170))) * 10 && w(0x24) === 0 && i16(qv(0xc)) < 0x109a) {
              if (!flg()) return 'aec2';
              if (d(0x3c) === 0) return 'aed0';
              if (i8(pv(0x170)) < 0xa) return 'aeec';
            }
          }
          if ((A(0x0076a4d0, q) & 0xff) !== 0 && w(0x24) === 0 && i16(qv(0xc)) < 0x1a5e && !flg() && i8(pv(0x170)) < 0x10 &&
              since < 0x16d - i8(pv(0x170)) * 10) return 'af59';
          return null;
        };
        const why = early();
        r.ebx = fl;
        if (why !== null) {
          h('early:' + why);
          r.ebx = u32((fl & 1 ? fl ^ 1 : fl) | 4);
          wd(0x70, r.ebx);
        } else h('early:no');
      } else { h('af6a'); r.ebx = p(0x70); }

      // 0069af6e: the wage (00765ce0), and the value at the club
      setw(A(0x00765ce0, s, cb, m.u32(u32(s + 8)), p(0x20), p(0x30), m.u8(u32(s + 0x45)), p(0x28), p(0x70)));
      if ((X(m.u32(u32(s + 8)), 0x18) & 0xff) !== 0) m.w32(VALUE, A(0x0067e930, q, m.u32(u32(s + 8)), 1, 0xffffffff, 0));
      else { h('aff6'); m.w32(VALUE, 0); }   // untested
    } else {
      h('afc3');   // untested
      setw(A(0x00765ce0, s, cb, m.u32(u32(s + 8)), p(0x20), m.u8(sq), m.u8(u32(s + 0x45)), 0, p(0x70)));
      m.w32(VALUE, 0);
    }

    const lim1 = K(0x00ab62b8);                               // 1.0
    if (q !== 0) {
      // 0069b008: what the person thinks of the club (0068b4b0) as a factor
      r.ebx = cl;
      let f = st(0x78, A(0x0068b4b0, q, cl, 0, m.u8(sq), 0, 0));
      wg(0x5c, f);
      if (f > K(0x00bfe2c0)) {
        if (f > K(0x00bfe078)) { h('b04a'); f = K(0x00bfe078); wg(0x5c, f); }
        wg(0x44, (K(0x00beda28) - f) * K(0x00bfe1b8) + lim1);
        if (f < K(0x00ab5ee0)) {
          h('b07b');
          const x = st(0x78, i16(-ftol(f)));
          wg(0x44, x * f32(m, 0x00bfe2b8) + g(0x44));
          if (cv(0x98) === 0) { h('b0b3'); wb(0x13, 1); }   // untested
        } else { h('b0ba'); wb(0x13, 1); }
      } else { h('b0c3'); wg(0x44, f * K(0x00bfe2b0) + K(0x00ab5ec8) + K(0x00ab6d30)); }
      if (cv(0x98) !== 0 && cv(0x98) !== cl && (A(0x007558c0, cl, cv(0x98)) & 0xff) !== 0) {
        // the clubs are rivals
        if (i8(cv(0x16c)) > 4) { h('b145'); wg(0x44, st(0x78, i8(cv(0x16c))) * K(0x00bfddc8) + g(0x44)); }
        else { h('b170'); wg(0x44, g(0x44) + K(0x00adb640)); }   // untested
      }
      if (w(0x24) > 1) {
        r.ebx = u32(w(0x24));
        if (i8(pv(0x16c)) < w(0x24) + 5) { h('b1a7'); wg(0x44, g(0x44) * K(0x00adb570)); }
        else if (i8(pv(0x16c)) < w(0x24) + 0xa) { h('b1d1'); wg(0x44, g(0x44) * K(0x00adc648)); }
        else h('b1f7');
      } else if (i8(pv(0x170)) < 6) { h('b1e9'); wg(0x44, g(0x44) * K(0x00bee8d0)); }

      // 0069b1f7: at his own club the factor has a floor or a cap by the
      // contract's flags, the squad kind, the age and the wage; then the
      // wage times the factor (by), or a gentler rise (more)
      let more = null;
      const cap = (k, l) => {                                 // the factor at most K(k)
        h('cap:' + l);
        if (!(g(0x44) > K(k))) return null;
        wg(0x44, K(k));
        return true;
      };
      if (cv(0x98) === cl) {
        r.ebx = qb;
        const x = st(0x78, i8(pv(0x174)));
        if (x + i8(pv(0x16c)) + i8(m.u8(u32(s + 0x30))) < 0) {
          h('b253');   // untested
          wg(0x3c, st(0x78, div(i8(pv(0x174)), 200)));
          const y = st(0x78, i8(pv(0x16c)));
          const z = st(0x78, i8(m.u8(u32(s + 0x30))));
          wg(0x44, (y + g(0x3c) + z + lim1) * g(0x44));
        }
        const lo_ = p(0x4c), hi = p(0x50);
        r.ebx = lo_;
        if ((lo_ | hi) !== 0) {
          if ((lo_ & 2) !== 0 || (lo_ === 0x10 && hi === 0 && i16(qv(0x10)) < 0x109a && age < 0x16)) cap(0x00adb570, 'b2ff');
          if ((lo_ & 0x8400) !== 0) more = cap(0x00ab6d30, 'b327');
          else if ((lo_ & 1) !== 0) more = cap(0x00bee868, 'b35a');
          else h('b354');   // untested
        } else {
          wb(0x78, ((pv(8) | 0) % 5) + 0xa);
          r.ebx = qb;
          if (i8(pv(0x16c)) > b(0x78) && d(0x1c) < 0x1e) more = cap(0x00adb5c8, 'b3c1');
          else if (age < 0x13 || age > 0x22) {
            const k = i8(A(0x00769960, q, cl));
            more = cap(k === 1 ? 0x00ab5ec0 : k === 2 ? 0x00bfcdd0 : k >= 3 && k <= 5 ? 0x00adb5c8 : 0x00ac3710, 'b3f1-' + k);
          } else if (age < 0x15 || age > 0x1f) {
            const k = i8(A(0x00769960, q, cl));
            more = cap(k === 1 ? 0x00ab5ec0 : k === 2 ? 0x00ab6d30 : k >= 3 && k <= 5 ? 0x00bfcdd0 : 0x00ac3710, 'b441-' + k);
          } else {
            const v = wage();
            more = v > 0x61a8 ? cap(0x00ab6d30, 'b4d5') : v > 0x2710 ? cap(0x00bfe2a8, 'b500')
              : v > 0x1388 ? cap(0x00bfd308, 'b527') : cap(0x00ab5ec0, 'b461');
          }
        }
      } else h('b20f');
      if (more === null) {                                    // 0069b543
        if (g(0x44) < K(0x00ab5ec8)) { h('b554'); wg(0x44, K(0x00ab5ec8)); more = false; }   // untested
        else if (g(0x44) > K(0x00bfc7a8)) { h('b5dd'); wg(0x44, K(0x00bfc7a8)); more = true; }
        else more = !(g(0x44) < lim1);
      }
      if (more && wage() >= 0xc80) {                          // 0069b60e
        const v = wage(), k = g(0x44);
        wg(0x3c, v);
        const a = v * k, x = k * K(0x00adb6e8) + v;
        wg(0x30, x);
        const top = a > x ? a : x;
        const y = k * K(0x00bede38) + v;
        wg(0x3c, y);
        h('b651:' + (y < top ? 'c' : a > x ? 'a' : 'b'));
        setw(ftol(y < top ? y : top));
      } else { h('b55e'); setw(ftol(wage() * g(0x44))); }
    } else h('b002');   // untested

    // 0069b572: never below the present wage at another club; at his own
    // the two are weighed
    if (con !== 0 && m.u16(u32(A(0x00547b90, con, u32(S + 0x3c)) + 6)) !== 0x76c) {
      const at_ = cv(0x98);
      r.ebx = cl;
      const old = m.u32(u32(con + 0x10)) | 0;
      if (at_ !== cl) {
        if (old > wage()) { h('b7bd'); setw(old); } else h('b5c1');
      } else if (old > wage() && !flg() && q !== 0) {
        const i = b(0x6c) + 2;
        const k = [0x00ab5ec8, 0x00adb638, 0x00ab6eb0, 0x00adb5f0, 0x00ab5ee0][i];
        h('b6bb:' + (k === undefined ? 'x' : i));
        if (k !== undefined) wg(0x54, K(k));
        wg(0x54, st(0x78, i8(pv(0x16c))) * K(0x00be8af8) + g(0x54));
        wg(0x54, st(0x78, i8(pv(0x1b0, cl))) * K(0x00beda90) + g(0x54));
        let x = g(0x54) - st(0x78, i8(pv(0x1ac, cl))) * K(0x00beda90);
        if (x < K(0x00ab5ee0)) { h('b77e'); x = K(0x00ab5ee0); }   // untested
        else if (x > lim1) { h('b795'); x = lim1; }   // untested
        setw(ftol(wage() * x + (lim1 - x) * old));
      } else h('b7c2');
    } else h('b7c2-none');

    // 0069b7c2: more than the club's limit for a person it does not want:
    // the wage drawn towards the limit by a percentage (30)
    if (m.u8(u32(S + 0x13)) !== 0 && wage() > d(0x20)) {
      wg(0x30, K(0x00ab5ee0));
      const lim = d(0x20);
      r.ebx = u32(lim);
      wd(0x28, lim);
      wd(0x74, 0);
      if (g(0x44) < lim1) { h('b807'); wd(0x28, ftol(lim * g(0x44))); }
      let z;
      if (cv(0x98) !== cl) {
        {
          const x = g(0x5c) * K(0x00bea778);
          wg(0x30, K(0x00adb7d8) < x ? K(0x00adb7d8) : x);
        }
        if ((d(0x4c) & 0x100) !== 0) { h('b86a'); wg(0x30, g(0x30) + K(0x00adb7d8)); }   // untested
        r.ebx = con;
        if (con !== 0 && cv(0x98) !== 0) {
          const low = () => i16(qv(0x10)) < 0x1482;
          if (q !== 0 && (qv(0x44) & 0xff) !== 0 && low()) { h('b8bc'); wg(0x30, g(0x30) + K(0x00adb7d8)); }
          else if ((X(con, 0x20) & 0xff) === 7) {
            if (q !== 0 && low()) { h('b8e4'); wg(0x30, g(0x30) + K(0x00adb7d8)); }
            else { h('b8f0'); wg(0x30, g(0x30) + K(0x00becc58)); }
          }
          const v = i16(qv(0xc));
          r.ebp = con;
          if (v < 0x1482) {
            wb(0x78, m.u8(u32(con + 0x30)));
            r.ebx = qb;
            const a = st(0x3c, i8(pv(0x16c)));
            if (a + i8(pv(0x170)) + b(0x78) < -0x41 && (m.u32(u32(con + 0x10)) | 0) > 0x9c40) {
              h('b961');   // untested
              wg(0x30, st(0x78, m.u32(u32(con + 0x10)) - 0x9c40) * K(0x00bfdc40) + g(0x30));
            }
          }
          const mo = i8(m.u8(u32(con + 0x24)));
          if (mo < 0) { h('b983'); wg(0x30, g(0x30) - st(0x78, mo) * K(0x00ab6eb0)); }   // untested
          if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0) {
            h('b9a8');   // untested
            wg(0x30, g(0x30) - st(0x78, i8(m.u8(u32(con + 0x30)))) * K(0x00ab6eb0));
          }
        } else {
          const n = cv(0x1cc, 1) | 0;
          wd(0x74, n < 0 ? 0 : n);
          const caps = () => cv(0x68) & 0xff;
          const more1 = caps() > 1;
          r.ebx = lo(r.ebx, age);
          if (more1 && age > 0x15 && age < 0x22) { h('ba0a'); wd(0x74, ftol(d(0x74) * K(0x00ab5ec8))); }
          const plus = (l, k1, k2) => { h(l); wg(0x30, d(0x74) * K(k1) + K(k2) + g(0x30)); };
          if (caps() > 0x14 && age < 0x22) plus('ba37', 0x00bfe2a0, 0x00ab5ec8);
          else if (caps() > 0xf) plus('ba65', 0x00bfe298, 0x00ab62b8);
          else if (caps() > 0) plus('ba90', 0x00bf38d8, 0x00adb650);
          else if (q !== 0 && i16(qv(0x10)) > 0x1482) plus('bab7', 0x00beda90, 0x00becc58);
          else { h('bacd'); wg(0x30, d(0x74) * K(0x00be8af8) + g(0x30) + K(0x00adb7d8)); }
        }
        let a = age;
        r.ebx = lo(r.ebx, a);
        if (i16(qv(0xc)) > 0x1c52) { h('baf6'); a = i8(a - 2); }
        else if (i16(qv(0xc)) > 0x1676) { h('bb08'); a = i8(a - 1); }
        r.ebp = s;
        r.ebx = lo(r.ebx, a);
        z = g(0x30);
        if (a > 0x1c) { h('bb17'); const x = st(0x78, a - 0x1c); z = x + x + z; }
      } else {
        h('bb30');
        if (con !== 0) wd(0x28, Math.max(lim, m.u32(u32(con + 0x10)) | 0));
        z = g(0x30);
        if (d(0x1c) < 0x168 && q !== 0) {
          r.ebx = lo(r.ebx, age);
          z = st(0x78, Math.trunc(div(0x168 - d(0x1c), 10) / (w(0x24) + 1)));
          wg(0x30, z);
          if (age > 0x1c) { h('bb94'); const x = st(0x78, age - 0x1c); z = z + (x + x); wg(0x30, z); }   // untested
          else if (age < 0x14 && i16(qv(0xc)) < 0xcb2) { h('bbc0'); const x = st(0x78, 0x15 - age); z = x + x + g(0x30); wg(0x30, z); }   // untested
        } else h('bbde');   // untested
        if (con !== 0 && q !== 0 && age > 0x13) {
          z = g(0x30);
          if (m.u16(u32(A(0x00547b90, con, u32(S + 0x5c)) + 6)) === 0x76c) {
            h('bc0d');   // untested
            z = st(0x78, (4 - i16(A(0x0075fcc0, vb(m, q, 8), 0))) * 5) + g(0x30);
          }
        }
      }
      if (z < K(0x00ab5ee0)) { h('bc4a'); z = K(0x00ab5ee0); }   // untested
      else if (z > K(0x00beda48)) { h('bc61'); z = K(0x00beda48); }
      const v = wage();
      const least = ftol(v / (d(0x74) * K(0x00bfde30) + v * K(0x00beebe8) + K(0x00adb608))) | 0;
      if (!(d(0x28) > least)) { h('bc98'); wd(0x28, least); }
      if (z > K(0x00ab5ee0) && v > d(0x28)) {
        h('bcb5');
        setw(ftol(((K(0x00beda48) - z) * v + d(0x28) * z) * K(0x00adb640)));
      } else h('bcd7');   // untested
    }

    // 0069bcdb: at his own club never below the present wage there, or a
    // part of the way to it (by the days since)
    r.ebx = 0;
    if (p(0x38) !== 0 && cv(0x98) === cl && b(0x6c) !== -2) {
      r.edi = m.u32(cb);
      const c2 = cv(0xe4, A(0x00723c90, cb));
      r.edi = c2;
      const old = () => m.u32(u32(c2 + 0x10)) | 0;
      if (c2 !== 0 && m.u16(u32(A(0x00547b90, c2, u32(S + 0x5c)) + 6)) !== 0x76c && old() > wage()) {
        const since = d(0x1c);
        if (A(0x00722050, cb) !== 0) {
          const n = i8(A(0x0075fcc0, vb(m, A(0x00722050, cb), 8), 0));
          const a1 = m.u32(u32(c2 + 0x28)), a2 = m.u32(u32(c2 + 0x2c));
          r.ebx = a1; r.ebp = a2;
          wb(0x78, n);
          const mo = i8(m.u8(u32(c2 + 0x30)));
          wb(0x70, mo);
          const ag = i8(cv(0x28, 0));
          r.esi = cb;
          wb(0x74, ag);
          const loy = i8(cv(0x16c));
          if ((a1 | a2) === 0 && mo > 0 && n < 3 && since <= 0x1f4 && loy > 6) {
            const x = Math.max(0x19, Math.min(0x23, ag));
            let y = i16((x - 0x26) * 0x1e + (4 - n) * 0x32 + mo + loy * 20);
            y = y < 0x64 ? 0x64 : y > 0x1f4 ? 0x1f4 : y;
            wd(0x70, 0);
            h('be60:' + (since > y ? 'all' : 'part'));
            r.edi = u32(old());                                         // (0078eb30 and 0078ed50 push it; a clause's kind lies over it)
            if (since > y) setw(old());
            else setw(wage() + Math.trunc(Math.imul(old() - wage(), since) / y));
          } else { h('be9b'); setw(old()); wd(0x70, 0); }   // untested
        } else if (A(0x00722010, cb) !== 0) {
          const v = wage();
          wd(0x70, 0);
          r.edi = u32(old());
          if (old() > (u32(v + v) | 0) && since < 0x64) { h('bede'); setw(v + div(Math.imul(old() - v, since), 100)); }   // untested
          else { h('bf02'); setw(old()); }   // untested
        } else h('bec3');   // untested
      } else h('bd66');
    }

    // 0069bf0c: the club's limit
    {
      const a = d(0x70);
      if (!((a & 1) !== 0 && (a & 4) === 0) && (a & 0xffff) !== 0 && wage() >= d(0x20)) { h('bf29'); setw(d(0x20)); }   // untested
    }
    // 0069bf2e: the fields, one by one; no clauses in the division of kind
    // 0x28
    r.esi = cl;
    r.ebp = s;
    r.ebx = 0;
    if (X(cl, 0x34) !== 0 && X(X(cl, 0x34), 8) === 0x28) { h('bf52'); r.ebx = 1; }   // untested
    A(0x0078d1f0, s, 0);
    A(0x0078e6e0, s, 0, 0);
    A(0x0078df70, s, 0, p(0x18));
    A(0x0078d2a0, s, 0);
    A(0x0078d460, s, 0);
    A(0x0078d5a0, s, 0);
    A(0x0078d700, s, 0);
    A(0x0078d7f0, s, 0, 0, 0);
    if (r.ebx === 0) {
      A(0x0078eee0, s, 0, 0, 1);
      A(0x0078eb30, s, 0, 0);
      A(0x0078ed50, s, 0, 0);
      A(0x0078f060, s, 0, 0, 0, 0);
      A(0x0078f300, s, 0, 0, 0, 0);
      A(0x0078f510, s, 0, 0, 0, 0);
    }
    return A(0x0078eae0, null, 0, 0);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayCtr = api;
})(this);
