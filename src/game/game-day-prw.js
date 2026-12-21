// W2-PRW: 0067e930, a player's value for a club, and 00765ce0, a person's
// weekly wage there (both called by 0069a510, the terms of a contract
// offer), ported from cm0304.exe 4.1.5 by its disassembly (docs/game-day.md,
// W2-PRW).
//
//   0067e930  thiscall on a player object; the club (or 0), a flag byte (the
//             asking price only), a rating word (0xffff: work it out), a
//             word not read; ret 0x10
//   00765ce0  ecx not read; the person, the team's club, a wage asked (-1:
//             none), the squad status byte (0xff: work it out), the job
//             byte, a byte 0 .. 4 (who is asking), flags (1, 2); ret 0x1c
//   small callees: 0067e030, 00756600, 0076a020, 00728920, 0067a7e0,
//             0067a820, 00401270, 0078ea40, 0076a6f0, 0076d810, 0079a500,
//             0076d420.
//   Not ported: 00777320 (players) and 00776b30 (staff), the club
//   finances' wage scale: 00765ce0 stops there.
//
// Conventions as in game-day-ctr.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp, S its esp after the prologue; callees are
// entered at the original's esp for the call (`at` / `vat`) with the
// callee-saved registers the original holds then (R.regs). x87 runs at
// 53-bit precision (JS doubles; a store to a dword rounds to a float);
// _ftol (00a40030) is inline; constants are read from .rdata by address.
// h(...) labels a branch by its address; those no check reaches are marked
// untested (the value a label ends with: docs/game-day.md, W2-PRW).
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

  const DATE = 0x00d54f98;
  const TEB = 0x0efe0000;

  // the branches taken (labels; read by src/test/game-day-prw.test.js)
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
  function w32f(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    const l = dv.getUint32(0, true), g = dv.getUint32(4, true);
    m.w32(u32(a), l);
    m.w32(u32(a + 4), g);
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  // (out of range or NaN: the integer indefinite, low dword 0)
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot.
  function caller(R, esp, r) {
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };
  // the first team of a club: its +0x58's vf 0x24(0), 0 when it counts none
  const firstTeam = (m, X, c) => (i8(m.u8(u32(c + 0x60))) > 0 ? X(u32(c + 0x58), 0x24, 0) : 0);
  // the competition of a team: +0x34, or +0x30 when that is 0
  const compOf = (m, t) => m.u32(u32(t + 0x34)) || m.u32(u32(t + 0x30));

  // ---- small callees -------------------------------------------------------

  // 0067a7e0 (cdecl; a double, an exponent): the power by squaring, 1 over
  // it for a negative exponent; in st0
  def(0x0067a7e0, 3, 'f64', (R, _, l, g, n) => {
    dv.setUint32(0, u32(l), true);
    dv.setUint32(4, u32(g), true);
    let b = dv.getFloat64(0, true);
    const one = f64(R.m, 0x00ab62b8);
    let k = u32(i32(n) < 0 ? -i32(n) : n), x = one;
    for (;;) {
      if (k & 1) x *= b;
      k >>>= 1;
      if (k === 0) break;
      b *= b;
    }
    if (i32(n) < 0) { h('a812'); return one / x; }                     // untested
    return x;
  });
  // 0067a820 (cdecl): the same
  def(0x0067a820, 3, 'f64', (R, _, l, g, n) => C(R, R.sp - 0x10, {}, 0x0067a7e0, null, l, g, n));

  // 00401270 (thiscall): a message built from text, its vtable 00ab53f8
  def(0x00401270, 1, 'u32', (R, t, text) => {                          // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    C(R, E - 0xc, { esi: t }, 0x0097cd70, t, text);
    m.w32(t, 0x00ab53f8);
    return t;
  });

  // 0076a020 (thiscall on a player): the question 006c2aa0 asked of the
  // nation (or the club's) of the first team at the club of his contract
  // (00723c90); 0 when there is none
  def(0x0076a020, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, {});
    const { A } = caller(R, E - 4, r);
    const x = A(0x00723c90, vb(m, t, 4));
    r.esi = x;
    if (x === 0 || A(0x0074d2f0, x) === 0) { h('a050'); return lo(r.eax, 0); }   // untested
    const n = A(0x0074d2f0, x);
    r.esi = (R.regs || {}).esi;
    return u32(C(R, E, r, 0x006c2aa0, n));                             // a jump: the caller's return address
  });

  // 00728920 (thiscall on a player; position bits): al = 1 when he is at
  // least 15 in every position asked for (0x10: any of three; 0x2000: vf
  // 0xb0 not 0)
  def(0x00728920, 1, 'u32', (R, t, bits) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { ebx: u32(bits), esi: t });
    const { X } = caller(R, E - 8, r);
    const under = slot => i8(X(t, slot)) < 0xf;
    const no = () => lo(r.eax, 0);
    if ((bits & 1) && under(0x84)) return no();
    if ((bits & 2) && under(0x88)) return no();
    if ((bits & 4) && under(0x8c)) return no();
    if ((bits & 8) && under(0x90)) return no();
    if ((bits & 0x10) && under(0x94) && under(0x90) && under(0x98)) return no();
    if ((bits & 0x20) && under(0x98)) return no();
    if ((bits & 0x40) && under(0x9c)) return no();
    if ((bits & 0x80) && under(0xa8)) { h('89df'); return no(); }
    if ((bits & 0x800) && under(0xa4)) { h('89f2'); return no(); }
    if ((bits & 0x700) && under(0xac)) { h('8a05'); return no(); }
    if ((bits & 0x2000) && (X(t, 0xb0) & 0xff) === 0) { h('8a18'); return no(); }
    return lo(r.eax, 1);
  });

  // 0067e030 (thiscall on a player; a team): al = 1 when he belongs there:
  // the team is his (vf 0x84); or it is his other one (vf 0x90), of no kind
  // +0x20, he is 19 or more, no more than the part 00ab6d28 of the team's
  // figure +0x48 above it, not lower than 10 on its list (vf 0xe4), at
  // least 50 in vf 0x19c, and the club's opinion of him (vf 0x158) is 1, or
  // 2 .. 3 with him on the club's list (before the season: 1 .. 3)
  def(0x0067e030, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const r = regs(R, { esi: t });
    const o = caller(R, E - 0xc, r);
    const { A, X } = o;
    const pv = (slot, ...a) => X(vb(m, t, 4), slot, ...a);
    const no = () => lo(r.eax, 0), yes = () => lo(r.eax, 1);
    const mgr = A(0x009824d0, null, m.u8(0x00d0d310));
    r.edi = team;
    r.ebp = mgr;
    if (team === 0) { h('e171:none'); return no(); }   // untested
    if (pv(0x84) === team) { h('e067'); return yes(); }   // untested
    if (pv(0x90) !== team) { h('e085'); return no(); }
    r.eax = m.u32(u32(team + 0x20));
    if (r.eax !== 0) { h('e090'); return no(); }   // untested
    if (i8(pv(0x28, 0)) < 0x13) { h('e0ab'); return no(); }
    saveReg(R, u32(E - 0x10), 'ebx');
    const lim = i16(m.u16(u32(team + 0x48)));
    o.esp = E - 0x10;
    const v = i16(X(t, 0x10));
    o.esp = E - 0xc;
    m.w32(u32(E + 4), v);
    m.w32(u32(E + 4), lim);
    r.eax = lo16(v, v);
    if (lim * f64(m, 0x00ab6d28) > v) { h('e0e1'); return no(); }
    if (pv(0xe4, team) !== 0) {
      const e = pv(0xe4, team);
      if (i8(m.u8(u32(e + 0x30))) < 0xa) { h('e119'); return no(); }   // untested
      h('e119:on');
    }
    if (i8(X(t, 0x19c)) < 0x32) { h('e127'); return no(); }
    r.eax = lo(r.eax, m.u8(0x00d54fb0));
    if ((r.eax & 0xff) !== 0) {
      const k = i8(pv(0x158, team));
      if (k === 1) { h('e149'); return yes(); }
      if (k < 1) { h('e14b'); return no(); }   // untested
      if (k > 3) { h('e14f'); return no(); }
      const p = vb(m, t, 4);
      m.w32(u32(E - 0x10), 1);
      m.w32(u32(E - 0x14), p);
      o.esp = E - 0x14;
      const c = A(0x0074d2e0, team);
      o.esp = E - 0xc;
      const x = A(0x0067b570, mgr, c, p, 1);
      h('e16d:' + (x !== 0));
      return x !== 0 ? yes() : no();
    }
    const k = i8(pv(0x158, team));
    h('e18f:' + (k > 0 && k <= 3));
    return k > 0 && k <= 3 ? yes() : no();
  });

  // 00756600 (thiscall on a club; a player, a kind byte, a value word): the
  // rating the club puts on him: its manager's guess (00723970), or without
  // a manager half his vf 4 (kind 1: vf 8) and a hundredth of the value.
  // The manager: 00753030, the first team's 0074f6c0, or the one at +0xb4.
  def(0x00756600, 3, 'u32', (R, c, p, kind, value) => {
    const m = R.m, E = R.sp;
    c = u32(c); p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    let val = u32(value);
    if (i16(val) > 0x2710) { h('660f'); val = 0x2710; }   // untested
    const r = regs(R, { esi: c, edi: val });
    const { A, X } = caller(R, E - 8, r);
    let who = A(0x00753030, c);
    if (who !== 0) { h('6621'); who = A(0x00753030, c); } else {
      const n = m.u8(u32(c + 0x60));
      if (n !== 0) who = A(0x0074f6c0, firstTeam(m, X, c));
      if (n !== 0 && who !== 0) { h('664b'); who = A(0x0074f6c0, firstTeam(m, X, c)); } else {
        who = m.u32(u32(c + 0xb4));
        r.esi = who;
        h('667a:' + (who !== 0));
      }
    }
    const mgr = who !== 0 ? vb(m, who, 4) : 0;
    if (mgr !== 0) return A(0x00723970, mgr, p, kind, val);
    const x = i16(X(p, (kind & 0xff) === 1 ? 8 : 4));
    h('6692:' + ((kind & 0xff) === 1));
    return u32(div(x, 2) + div(i16(val), 100));
  });

  // 0076d420 (a player's vf 0xa4): the byte +0x4d of +0x90 (eax's upper bytes
  // that pointer's)
  def(0x0076d420, 0, 'u32', (R, t) => { const q = R.m.u32(u32(u32(t) + 0x90)); return lo(q, R.m.u8(u32(q + 0x4d))); });

  // 0079a500: this less the offset kept at this - 4 and 0x30, a jump to
  // 007ed390 (al = 1)
  def(0x0079a500, 0, 'u32', (R, t) => u32(C(R, R.sp, {}, 0x007ed390, u32(u32(t) - R.m.u32(u32(t - 4)) - 0x30))));

  // 0078ea40 (vf 0x54, thiscall on a contract): its clause (+0x58, count
  // +0x60) of kind 0, 9 or 10 with the lowest sum +4, the first of equals; 0
  // when there is none. The index is a byte in the pushed ecx.
  def(0x0078ea40, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    m.w8(u32(E - 4), 0);
    const cnt = () => i8(m.u8(u32(t + 0x60)));
    if (cnt() <= 0) return 0;
    saveReg(R, u32(E - 0x14), 'edi');
    const r = regs(R, { ebp: t, edi: u32(t + 0x58) });
    r.ebx = lo(r.ebx || 0, 0);
    r.esi = 0;
    const { X } = caller(R, E - 0x14, r);
    let best = 0;
    for (let i = 0; i < cnt();) {
      const x = X(u32(t + 0x58), 0x1c, m.u32(u32(E - 4)));
      const k = m.u8(x);
      if ((k === 0 || k === 9 || k === 0xa) && (best === 0 || i32(m.u32(u32(x + 4))) < i32(m.u32(u32(best + 4))))) best = x;
      r.esi = best;
      i = i8(i + 1);
      r.ebx = lo(r.ebx, i);
      m.w8(u32(E - 4), i & 0xff);
    }
    return best;
  });

  // 0076a6f0 (vf 0x24, thiscall on a player's person, his base object at
  // this - 0xa0): al = 0 .. 2 from his word -0x92 (the current ability) with
  // 25 for each of vf 0x164 and 50 for each point vf 0x174 and vf 0x16c are
  // under 11: under 3250: 0; 5750 or more with vf 0x164 over 14 and vf 0x174
  // under 6: 2; else 1
  def(0x0076a6f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: t });
    const { X } = caller(R, E - 8, r);
    const bv = slot => X(u32(t - 0xa0 + m.u32(u32(m.u32(u32(t - 0xa0)) + 4))), slot);
    let w = m.u16(u32(t - 0x92));
    r.edi = lo16(r.edi || 0, w);
    w += i8(bv(0x164)) * 0x19;
    r.edi = lo16(r.edi, w);
    w += (0xb - i8(bv(0x174))) * 0x32;
    r.edi = lo16(r.edi, w);
    const x = bv(0x16c);
    w += (0xb - i8(x)) * 0x32;
    r.edi = lo16(r.edi, w);
    if (i16(w) < 0xcb2) { h('a778'); return lo(lo16(x, i8(x)), 0); }
    if (i16(w) < 0x1676) { h('a7c8'); return lo(lo16(x, i8(x)), 1); }
    const y = bv(0x164);
    if (i8(y) <= 0xe) { h('a7a3'); return lo(y, 1); }
    const z = bv(0x174);
    h('a7c4:' + (i8(z) < 6));
    return lo(z, i8(z) < 6 ? 2 : 1);
  });
  // 0076d810: this less the offset kept at this - 4, a jump to 0076a6f0
  def(0x0076d810, 0, 'u32', (R, t) => C(R, R.sp, {}, 0x0076a6f0, u32(u32(t) - R.m.u32(u32(t - 4)))));

  // ---- 0067e930: a player's value -------------------------------------------

  // Frame: ebp = E-4, S = ((E-4) & ~7) - 0x58: ebx, esi, edi saved at S+8,
  // S+4, S. S+0x13 the best age (byte), S+0x14 his age (byte), S+0x15 a flag
  // byte, S+0x16 the club's standing (00754400; later the date's word),
  // S+0x18 the rating, S+0x1c the club's view of him, S+0x20 / S+0x28 /
  // S+0x30 / S+0x38 scratch, S+0x34 his contract, S+0x44 his club, S+0x48 the
  // value (double), S+0x50 a factor (double), S+0x28 later the club's size.
  def(0x0067e930, 4, 'u32', (R, t, club, only, rating) => {
    const m = R.m, E = R.sp;
    const p = u32(t);
    club = u32(club);
    const S = u32((u32(E - 4) & ~7) - 0x58);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(S + 8), 'ebx');
    saveReg(R, u32(S + 4), 'esi');
    saveReg(R, S, 'edi');
    const r = regs(R, { ebp: u32(E - 4), esi: p });
    const { A, X } = caller(R, S, r);
    const pv = (slot, ...a) => X(vb(m, p, 4), slot, ...a);
    const K = a => f64(m, a);
    const d = o => i32(m.u32(u32(S + o)));
    const wd = (o, v) => m.w32(u32(S + o), v);
    const b = o => m.u8(u32(S + o));
    const wb = (o, v) => m.w8(u32(S + o), v & 0xff);
    const g = o => f64(m, S + o);
    const wg = (o, x) => { w64(m, S + o, x); return x; };
    const team = () => firstTeam(m, X, club);
    const one = K(0x00ab62b8), half = K(0x00ab5ec8), zero = K(0x00ab5ee0);

    wd(0x44, pv(0x98));
    wd(0x34, pv(0xdc));
    r.edi = club;
    wb(0x15, 1);
    if (club !== 0 && m.u32(u32(club + 0xd0)) !== 0) wb(0x16, A(0x00754400, club));
    else wb(0x16, 0);

    // 0067e996: the position's factor and best age, later when he belongs
    // to the first team
    let best;
    {
      const own = f => (club !== 0 && (A(0x0067e030, p, f()) & 0xff) !== 0);
      const t2 = () => A(0x004027f0, club);
      const pos = slot => i8(X(p, slot)) >= 0xf;
      if (pos(0x9c)) { wg(0x48, K(0x00bedad0)); best = own(team) ? 0x1c : 0x1a; h('e9a4:' + best); }
      else if (pos(0x98)) { wg(0x48, K(0x00bedac8)); best = own(team) ? 0x1d : 0x1b; h('e9f2:' + best); }
      else if (pos(0x94)) { wg(0x48, K(0x00bfdc28)); best = own(team) ? 0x1d : 0x1b; h('ea32:' + best); }
      else if (pos(0x90)) { wg(0x48, K(0x00bedac0)); best = own(t2) ? 0x1d : 0x1b; h('ea48:' + best); }
      else if (pos(0x84)) { wg(0x48, K(0x00bedab8)); best = own(t2) ? 0x21 : 0x1f; h('ea5e:' + best); }
      else {
        const wide = (A(0x00411df0, p) & 0xff) !== 0 || (A(0x0052f080, p) & 0xff) !== 0;
        wg(0x48, K(0x00bedab0));
        best = own(t2) ? 0x1d : 0x1b;
        h((wide ? 'eac2:' : 'ea9d:') + best);
      }
    }
    r.ebx = lo(r.ebx || 0, best);

    // 0067eae7: how far from the best age
    let q;
    {
      wb(0x13, best);
      const age = i8(pv(0x28, DATE));
      wb(0x14, age);
      wd(0x30, best);
      wd(0x28, best - age);
      wd(0x20, age);
      let x = best - age;
      if (x > K(0x00becc58)) { h('eb2a'); x = K(0x00aff000) - x * half; }
      q = wg(0x50, one);
      if (x < zero) { h('eb4d'); q = wg(0x50, one - x * x * K(0x00bfdc20)); }
    }
    // 0067eb61: outfield players: five attributes
    if (i8(X(p, 0x84)) < 0xf) {
      h('eb75');
      for (const [slot, off, k] of [[0xe8, 0, 0x00beda90], [0xec, 0xf, 0x00beda98], [0x158, 0, 0x00beda88],
        [0x124, 0xf, 0x00beda98], [0x108, 0xf, 0x00beda98]]) {
        const v = i8(X(p, slot)) - off;
        wd(0x1c, v);
        q = wg(0x50, (v * K(k) + one) * q);
      }
    }
    {
      const x = i8(X(p, 0x100, 0));
      r.ebx = u32(x);
      const v = Math.imul(x, i8(X(p, 0x100, 0)));
      r.ebx = u32(v);
      wd(0x1c, v);
      q = wg(0x50, (K(0x00beda78) - v * K(0x00adb640) * K(0x00beda80)) * q);
      const c = i16(X(p, 0xc));
      wd(0x1c, c);
      let top = c * K(0x00beda70) + K(0x00beda68);
      if (top < K(0x00adc648)) { h('ecb9'); top = K(0x00adc648); }
      if (q < K(0x00be8af8)) { h('ecd2'); q = wg(0x50, K(0x00be8af8)); }
      else if (q > top) { h('eced'); q = wg(0x50, top); }
    }

    // 0067ecf5: the rating S+0x18, 1 .. 12000
    let n;
    if (club === 0) {
      h('ecf9');
      n = i16(X(p, 0x10));
      wd(0x1c, n);
      wd(0x18, n);
    } else {
      n = i16(A(0x007595b0, club, vb(m, p, 4), 1));
      wd(0x1c, n);
      r.ebx = u32(n);
      if (n === 0) { h('ed2d'); n = i16(Math.imul(X(p, 4), 0x32)); r.ebx = u32(n); }   // untested
      let e = u32(rating);
      if ((e & 0xffff) === 0xffff) { h('ed43'); e = A(0x00756600, club, p, 1, u32(n)); }
      e = Math.imul(e, 0x32);
      if (i16(e) < 0) { h('ed56'); e = 0; }
      else if (i8(b(0x14)) < 0x1b && i16(e) > 0x1f40) {
        h('ed6d');
        const k = Math.min(0x1b - d(0x20), 5);
        e = i32(Math.imul(i32(e - 0x1f40), k) + 0x1f40);
      }
      wd(0x18, n);
      if (n >= 0x1388) { h('ed94'); wd(0x18, 0x1388); }
      e = i32(i16(e) + n);
      wd(0x38, e);
      n = ftol((e + d(0x18) * g(0x50)) * K(0x00bfdc18));
      r.ebx = u32(n);
      wd(0x18, n);
      if (n <= 1) { h('edc9'); n = 1; wd(0x18, 1); }
      else if (n > 0x2ee0) { h('edd8'); n = 0x2ee0; wd(0x18, n); }   // untested
    }
    r.ebx = u32(n);
    // 0067ede1: a high potential, not old yet: at least half the rating and
    // the potential less 2500
    if (i16(X(p, 0xc)) > 0x1388 && d(0x20) < d(0x30) + 4) {
      h('ee05');
      const a = div(n, 2);
      wd(0x20, a);
      if (i32(i16(X(p, 0xc)) + a - 0x9c4) > n) {
        h('ee29');
        n = i32(i16(X(p, 0xc)) + a - 0x9c4);
        wd(0x18, n);
        r.ebx = u32(n);
      }
      if (i16(X(p, 0xc)) > 0x1f40 && i8(b(0x14)) <= i8(b(0x13))) {
        const c = div(n, 2);
        wd(0x38, c);
        wg(0x50, c);
        wg(0x20, d(0x18));
        const f = () => {
          const v = i16(X(p, 0xc));
          wd(0x38, v);
          return v * K(0x00adb808) + g(0x50) - K(0x00beda60);
        };
        if (f() > g(0x20)) { h('eea5'); n = ftol(f()); } else { h('eec9'); n = ftol(g(0x20)); }   // untested: eec9
        wd(0x18, n);
        r.ebx = u32(n);
      }
    }
    // 0067eed8: over 9000 only half; the cube of the rating
    if (n > 0x2328) { h('eee0'); wd(0x18, div(n - 0x2328, 2) + 0x2328); }
    {
      const x = d(0x18);
      const v = ftol(x * x * x * g(0x48) * K(0x00bfdc10));
      wd(0x38, v);
      wg(0x48, v);
    }
    // 0067ef29: the age for the table, older with vf 0x68 and the nation's
    // word +0xbc
    {
      let c = b(0x14);
      if ((pv(0x68) & 0xff) !== 0 && pv(0x60) !== 0) {
        const w = i16(m.u16(u32(pv(0x60) + 0xbc)));
        r.ebx = lo16(r.ebx, w);
        const e = div(Math.imul(pv(0x68) & 0xff, w), 18), lim = d(0x28);
        const k = Math.min(e, lim);
        h('ef98:' + (k < 0));
        c = (c + (k < 0 ? 0 : k)) & 0xff;
      }
      const e = i32(i8(c) - d(0x30));
      wd(0x38, e);
      let y = e;
      if (i8(c) > i8(b(0x13))) {
        y = wg(0x50, e + one);
        if (i8(X(p, 0x84)) >= 0xf) { h('efeb'); y *= K(0x00ab6d30); } else h('efe9');
      }
      let k = i8(ftol(K(0x00adb7d8) - y));
      if (k < 0) { h('f004'); k = 0; }
      else if (k >= 0x14) { h('f00c'); k = 0x13; }
      const v = i8(m.u8(u32(0x00d1cd5c + k)));
      wd(0x38, v);
      wg(0x48, v * g(0x48) * K(0x00be8af8));
    }
    // 0067f018: the club's standing -1 or -2 (00754400), its figure under
    // 5250 or not
    if (b(0x16) === 0xff || b(0x16) === 0xfe) {
      const one1 = b(0x16) === 0xff;
      const small = i16(A(0x00754570, club)) < 0x1482;
      h((one1 ? 'f036:' : 'f075:') + small);
      const v = ftol(g(0x48) * K(one1 ? (small ? 0x00ab6d10 : 0x00afbe08) : (small ? 0x00adb628 : 0x00ab6d28)));
      wd(0x38, v);
      wg(0x48, v);
    }

    // 0067f0b2: the club's size S+0x28, from its figure and its competition's
    // (or its nation's) level
    let size = one;
    if (club !== 0) {
      const has = i8(m.u8(u32(club + 0x60))) > 0 && X(u32(club + 0x58), 0x24, 0) !== 0 && X(club, 0x34) !== 0
        && compOf(m, team()) !== 0;
      if (has) {
        let up = 0;
        if (i8(X(compOf(m, team()), 0x60)) > 0) {
          up = 1;
          const his = () => pv(0x98);
          if ((X(p, 0x68) & 0xff) !== 0 && his() !== 0) {
            const x = i16(A(0x00754570, his()));
            r.ebx = lo16(r.ebx, x);
            if (x > i16(A(0x00754570, club)) && A(0x004027f0, his()) !== 0 && compOf(m, A(0x004027f0, his())) !== 0) {
              if (i8(X(compOf(m, A(0x004027f0, his())), 0x60)) <= 0) { h('f20f'); up = 0; } else h('f211');
            }
          }
        }
        wb(0x15, up);
        h('f21d:' + up);
        const nat = m.u32(u32(club + 0x9c));
        if (nat !== 0) {
          let z = i8(m.u8(u32(nat + 0xa4)));
          wd(0x38, z);
          if (z < one || z > K(0x00adb608)) { h('f254'); z = K(0x00adb608); }   // untested
          z = wg(0x50, (z + one) * half);
          const k = i8(m.u8(u32(club + 0xa3)));
          if (k === 2) { h('f287'); wg(0x50, z + z); }
          else if (k === 3) { h('f27b'); wg(0x50, z * K(0x00beda50)); }
          const x = i16(m.u16(u32(X(club, 0x34) + 0x60)));
          r.ebx = lo16(r.ebx, x);
          m.w16(u32(S + 0x38), m.u16(u32(X(club, 0x34) + 0x60)));
          const v = i16(A(0x00754570, club));
          const s = i32(v + Math.imul(Math.imul(i16(m.u16(u32(S + 0x38))), x), 0x19));
          wd(0x38, s);
          size = s / (g(0x50) * K(0x00adb5e8));
        } else h('f225');   // untested
      } else {
        const nat = m.u32(u32(club + 0x9c));
        if (nat !== 0) {
          h('f2ed');
          const z = i8(m.u8(u32(nat + 0xa4)));
          wd(0x38, z);
          wg(0x50, z);
          if (z < one || z > K(0x00adb608)) { h('f31e'); wg(0x50, K(0x00adb608)); }   // untested
          const k = i8(m.u8(u32(club + 0xa3)));
          if (k === 2) { h('f343'); wg(0x50, g(0x50) + g(0x50)); }
          else if (k === 3) { h('f337'); wg(0x50, g(0x50) * K(0x00beda50)); }
          const x = i8(m.u8(u32(m.u32(u32(club + 0x9c)) + 0xa7)));
          r.ebx = lo(r.ebx, x);
          const v = i16(A(0x00754570, club));
          const s = i32(v + Math.imul(Math.imul(x, x), 0x19));
          wd(0x38, s);
          size = s / (g(0x50) * K(0x00adb5e8));
        } else h('f2e7');   // untested
      }
    } else h('f387');
    wg(0x28, size);

    // 0067f391: a factor from the size, at least a figure of his standing
    {
      const z = K(0x00beda48) - g(0x28);
      let y = wg(0x50, one - z * z * K(0x00ab6eb0) * K(0x00beda40));
      if (y < K(0x00adb5f0)) { h('f3c2'); y = wg(0x50, K(0x00adb5f0)); }
      else if (y > K(0x00adc648)) { h('f3d9'); y = wg(0x50, K(0x00adc648)); }   // untested
      const w = K(0x00bede48);
      if (b(0x15) === 0) {
        const v = d(0x1c);
        wd(0x30, v > 0x1f40 ? 0x1f40 : v);
        if (y < d(0x30) * w) {
          h('f41b');
          wd(0x30, v > 0x1f40 ? 0x1f40 : v);
          wg(0x50, d(0x30) * w);
        } else h('f415');
      } else {
        const lev = () => i16(m.u16(u32(X(pv(0x98), 0x34) + 0x60)));
        if (pv(0x98) !== 0 && X(pv(0x98), 0x34) !== 0 && lev() > 8) {
          const f = () => {
            const top = Math.imul(lev() - 4, 0x1f4);
            r.ebx = u32(d(0x1c));
            if (top < d(0x1c)) { h('f4c7'); wd(0x30, Math.imul(lev() - 4, 0x1f4)); } else { h('f4f5'); wd(0x30, d(0x1c)); }
            return d(0x30) * w;
          };
          if (f() > g(0x50)) { h('f50e'); wg(0x50, f()); } else h('f50c');
        }
      }
    }

    // 0067f57a: what he thinks of the club and it of him
    let least;
    if (club !== 0) {
      const w = K(0x00beeba8);
      const f = (v, s) => {
        wd(0x38, i8(v));
        return wg(0x50, s > 0 ? i8(v) * w + g(0x50) : g(0x50) - i8(v) * w);
      };
      f(pv(0x1b0, club), 1);
      f(pv(0x1ac, club), -1);
      f(A(0x00752d70, club, vb(m, p, 4)), 1);
      let y = f(A(0x00752dd0, club, vb(m, p, 4)), -1);
      if (b(0x15) !== 0) {
        let k = wg(0x38, K(0x00ab6c28));
        if (X(club, 0x34) !== 0 && X(X(club, 0x34), 8) === 0xc && i16(X(p, 0x10)) > 0xfa0) {
          const v = i16(X(p, 0x10)) - 0xfa0;
          wd(0x38, v);
          k = K(0x00ab6c28) - v * K(0x00bfdc08);
          h('f677:' + (k > zero));
          if (!(k > zero)) k = zero;
        }
        wg(0x38, g(0x50) * half);
        y = g(0x50) - k;
        if (g(0x38) > y) { h('f6d4'); y = g(0x38); }
      }
      wg(0x48, y * g(0x48));
      // 0067f6e2: a small club: no more than its figure times its size
      if (g(0x28) < K(0x00bea598)) {
        const lim = () => {
          const v = i16(A(0x00754570, club));
          wd(0x38, v);
          return v * g(0x28) * K(0x00bfdc00);
        };
        if (lim() < g(0x48)) { h('f71a'); wg(0x48, lim()); } else h('f718');
      }
      const nat = m.u32(u32(club + 0x9c));
      let k = 0x00adb5e8;
      if (nat !== 0) {
        if ([0x321, 0x315, 0x86, 0x311].some(id => X(nat, 8) === id)) { h('f79c'); k = 0x00adb6e8; }
        else if (m.u8(u32(club + 0xa3)) === 1) { h('f794'); k = 0x00beda28; }
        else h('f7ac');
      } else h('f742');   // untested
      least = g(0x28) * K(k);
    } else least = g(0x28) * K(0x00adb5e8);
    // 0067f7b2: and no less than the size times a figure
    if (g(0x48) < least) { h('f7bf'); wg(0x48, least); }

    // 0067f7c7: the club's nation
    if (g(0x48) !== zero && club !== 0 && m.u32(u32(club + 0x9c)) !== 0) {
      const nat = m.u32(u32(club + 0x9c));
      const is = (...ids) => ids.some(id => X(nat, 8) === id);
      // times a (0: no), then only part b over the limit k
      const over = (tag, a, k, w) => {
        if (a !== 0) wg(0x48, g(0x48) * K(a));
        const x = g(0x48);
        h(tag + ':' + (x > K(k)));
        if (x > K(k)) wg(0x48, (x - K(k)) * K(w) + K(k));
      };
      const x = g(0x48);
      if (is(0x314)) {
        if (x < K(0x00beda20)) {
          h('f811');
          let y = (K(0x00beda18) * x * K(0x00af0f60) + K(0x00ae5260)) * x;
          if (K(0x00beda28) > y) { h('f83a'); y = K(0x00beda28); }   // untested
          wg(0x48, y);
        } else { h('f847'); wg(0x48, x * K(0x00afbe08)); }   // untested
      } else if (is(0x23f, 0x300)) {
        const y = wg(0x48, x * K(0x00ab6d28));
        if (y > K(0x00bfdbb8)) { h('fd67'); wg(0x48, (y - K(0x00bfdbb8)) * K(0x00adb5f0) + K(0x00bfdbb0)); }
        else if (y > K(0x00bfdba8)) { h('fd8c'); wg(0x48, (y - K(0x00bfdba8)) * K(0x00ab6c28) + K(0x00bfdba0)); }
        else if (y > K(0x00bfdbe0)) { h('fdad'); wg(0x48, (y - K(0x00bfdbe0)) * half + K(0x00bfdbe0)); }
        else h('fdab');
      } else if (is(0x17b)) over('f890', 0, 0x00bfdbf8, 0x00beda10);
      else if (is(0x6f)) over('f8d0', 0, 0x00beda28, 0x00adb5f0);
      else if (is(0x301, 0x303)) { h('fd3c'); wg(0x48, x * K(0x00beda10)); }
      else if (is(0x2f6)) over('f93e', 0x00ab5ec8, 0x00bfdbf0, 0x00ab6eb0);
      else if (is(0x86)) over('f98a', 0, 0x00adb5e8, 0x00ab6c28);
      else if (is(0x307)) over('f9cc', 0x00bfdbe8, 0x00bfdbe0, 0x00ab6eb0);
      else if (is(0x305)) over('fa12', 0x00ab5ec8, 0x00bfdbe0, 0x00ab6eb0);
      else if (is(0x321, 0x315, 0x311)) over('fd02', 0x00ab5ec8, 0x00bfdbc0, 0x00adb5f0);
      else if (is(0x304)) {
        h('fa9a');
        const v = ftol(x * K(0x00bfc698));
        wd(0x38, v);
        wg(0x48, v);
      } else if (is(0x316, 0x2fc, 0x312, 0x2f5, 0x2f9, 0x31d)) over('fbd2', 0x00adb628, 0x00bfdbf8, 0x00ab6c28);
      else if (is(0x2d, 0x31a)) over('fcc8', 0x00ab5ec8, 0x00bfdbc8, 0x00ab6c28);
      else if (is(0x87)) over('fb76', 0x00ab5ec8, 0x00bfdbf8, 0x00ab6c28);
      else if (is(0x319)) {
        if (i32(m.u32(u32(club + 0xa8))) >= 0x7530) h('fbcc');
        else over('fbd2:319', 0x00adb628, 0x00bfdbf8, 0x00ab6c28);
      } else if (is(0x6e)) over('fc1c', 0, 0x00beda28, 0x00bfdbd8);
      else if (is(0x2fd, 0x308, 0x31c)) h('fc5c');
      else over('fc8e', 0x00ab6d28, 0x00bfdbd0, 0x00ab5ec8);
    }

    // 0067fdc7: the flag: the price asked for him (contract vf 0x54) when it
    // is lower
    const con = u32(d(0x34));
    if ((only & 0xff) !== 0) {
      if (con !== 0) {
        const x = X(con, 0x54);
        if (x !== 0) {
          const v = i32(m.u32(u32(x + 4)));
          wd(0x38, v);
          if (v < g(0x48) && v > 0) { h('fe09'); return u32(v); }
        }
      }
      h('ff1b:only');
      return u32(ftol(g(0x48)));
    }
    if (con === 0) { h('ff2d'); return u32(ftol(zero)); }
    r.ebx = con;
    // 0067fe20: where 006c2aa0 says so, less in the last year of the contract
    if ((A(0x0076a020, p) & 0xff) !== 0) {
      let e = A(0x00547b90, con, u32(S + 0x50));
      const y0 = m.u16(0x00d54f9e), y1 = m.u16(u32(e + 6));
      r.esi = lo16(p, y1);
      m.w16(u32(S + 0x16), y0);
      e = A(0x00547b90, con, u32(S + 0x50));
      let days = i32(Math.imul(y1 - m.u16(u32(S + 0x16)), 0x16d) + i16(m.u16(u32(e + 4))) - i16(m.u16(0x00d54f9c)));
      r.esi = u32(days);
      wd(0x34, days);
      if (days < 1) { h('fe7f'); return 0; }
      if (club === u32(d(0x44)) && i8(m.u8(u32(con + 0x24))) > 0) {
        if ((X(con, 0x1c) & 0xff) === 0 && (A(0x005237f0, con) & 0xff) === 0) {
          h('fead');
          days = i32(days + i8(m.u8(u32(con + 0x24))) * 7 + 0xc8);
          r.esi = u32(days);
          wd(0x34, days);
        } else { h('fec1'); wg(0x48, g(0x48) * half); }   // untested
      }
      if (days < 0x15e) {
        let z = d(0x34) * K(0x00bfdb98);
        h('fed7:' + (z < K(0x00ab6c28)));
        if (z < K(0x00ab6c28)) z = K(0x00ab6c28);
        wg(0x48, z * g(0x48));
      }
    }
    // 0067fefe: no more than the price asked
    const x = X(con, 0x54);
    if (x !== 0) {
      const v = i32(m.u32(u32(x + 4)));
      if (!(g(0x48) < v)) { h('ff17'); return u32(ftol(v)); }
      h('ff19');
    }
    return u32(ftol(g(0x48)));
  });

  // ---- 00765ce0: the weekly wage --------------------------------------------

  // Frame: S = E-0x50; the SEH frame at S+0x44; ebx, esi, ebp, edi saved at
  // S+0xc, S+8, S+4, S. S+0x13 a flag byte (vf 0x24, not with flag 2), S+0x14
  // the club, S+0x18 its first team, S+0x1c / S+0x2c his club / team, S+0x20
  // the team's level, S+0x24 his contract, S+0x28 a float of his id, S+0x34
  // the club's finances. The argument slots are used again: S+0x54 the
  // person (later the wage for 00777320), S+0x58 his age (byte), S+0x5c the
  // wage asked, S+0x60 the squad status, S+0x64 the wage (float), S+0x68
  // scratch.
  def(0x00765ce0, 7, 'u32', (R, _, person, toClub, asked, status, job, who, flags) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50);
    person = u32(person); toClub = u32(toClub);
    const teb = m.segments.some(s => s.base === TEB);
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), 0x00a769f8);
    if (teb) { m.w32(u32(E - 0xc), m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    const out = v => { if (teb) m.w32(TEB, m.u32(u32(E - 0xc))); return u32(v); };
    saveReg(R, u32(S + 0xc), 'ebx');
    saveReg(R, u32(S + 8), 'esi');
    const r = regs(R, { ebx: person, esi: 0 });
    const o = caller(R, S + 8, r);
    const { A, X } = o;
    const K = a => f64(m, a), k4 = a => f32(m, a);
    const p = x => m.u32(u32(S + x));
    const d = x => i32(m.u32(u32(S + x)));
    const wd = (x, v) => m.w32(u32(S + x), v);
    const b = x => m.u8(u32(S + x));
    const wb = (x, v) => m.w8(u32(S + x), v & 0xff);
    const f = x => f32(m, S + x);
    const wf = (x, v) => w32f(m, S + x, v);
    const half = K(0x00ab5ec8), one = K(0x00ab62b8);

    wd(0x24, 0);
    if (person === 0) { h('5d06'); return out(0); }   // untested
    wb(0x13, (flags & 2) === 0 && (X(person, 0x24) & 0xff) !== 0 ? 1 : 0);
    if (toClub === 0) {
      // the return address of the call of vf 0x24 stays in the frame
      if ((flags & 2) === 0) m.w32(u32(S + 4), 0x00765d1a);
      h('5d2e');
      return out(0);
    }
    saveReg(R, u32(S + 4), 'ebp');
    o.esp = u32(S + 4);
    const team = firstTeam(m, X, toClub);
    r.ebp = team;
    if (i8(m.u8(u32(toClub + 0x60))) > 0) wd(0x18, team);
    if (team === 0) { h('5d50'); return out(0); }   // untested
    const club = A(0x0074d2e0, team);
    wd(0x14, club);
    wd(0x34, club !== 0 ? m.u32(u32(club + 0xd0)) : 0);
    const team0 = X(person, 0x90);
    wd(0x2c, team0);
    const club0 = team0 !== 0 ? A(0x0074d2e0, team0) : 0;
    wd(0x1c, club0);
    saveReg(R, S, 'edi');
    o.esp = S;
    wd(0x58, i32(m.u32(u32(person + 8))) % 0x28);
    wf(0x28, d(0x58));
    const pl = A(0x00722050, person);
    r.esi = pl;
    const staff = A(0x00722010, person);
    r.edi = staff;
    const base = pl !== 0 ? pl : staff;              // his player or staff object
    const pv = (slot, ...a) => X(vb(m, base, 4), slot, ...a);
    const age = i8(X(person, 0x28, DATE));
    wb(0x58, age);
    // 00765dde: the team's level, 1 .. 21, or 1 .. 4 unless the club's kind
    // is 1
    const size = i16(m.u16(u32(team + 0x48)));
    {
      let l = i8(div(size, 500) + 1);
      wd(0x20, l);
      if (club !== 0 && m.u8(u32(club + 0xa3)) !== 1) {
        l--;
        wd(0x20, l);
        if (l < 1) { h('5e1b'); wd(0x20, 1); }
        else if (l > 4) { h('5e2a'); wd(0x20, 4); }
      }
    }
    // 00765e32: his contract (without a team his vf 0xc is read for nothing)
    if (pl !== 0) {
      if (team0 === 0) {
        if (div(i16(X(pl, 0xc)), 500) >= 1) { h('5e5e'); X(pl, 0xc); } else h('5e5c');
      }
      wd(0x24, pv(0xdc));
    } else if (staff !== 0) {
      if (team0 === 0) {
        if (div(i16(X(staff, 8)), 500) >= 1) { h('5ea7'); X(staff, 8); } else h('5ea5');
      }
      wd(0x24, pv(0xdc));
    } else { h('5ecc'); A(0x00981500, null, 0, 0x00c13ce8, 0); }   // untested
    const con = p(0x24);
    wb(0x30, X(person, 0x9c));
    if (b(0x30) === 0) wb(0x30, b(0x64));
    const kind = p(0x30);
    r.ebp = kind;

    if ((A(0x00722520, null, kind) & 0xff) === 0) {
      if ((A(0x00722530, null, kind) & 0xff) !== 0) {
        // 00766b8a: the staff's own rule
        h('6b8a');
        const v = X(staff, 0xc);
        return out(ftol(C(R, S - 0x14, r, 0x00764fd0, null, kind, team0, club, v)));
      }
      h('6bbf');   // untested
      wd(0x64, 0x42f00000);
    } else if (pl === 0) {
      // 00766b2b: a player's job without a player object: a message
      h('6b2b');   // untested
      A(0x00401270, u32(S + 0x38), 0x00c13c40);
      m.w32(u32(E - 4), 0);
      r.ebx = u32(person + 0xc);
      A(0x00979650, u32(S + 0x38), 1, u32(person + 0xc), 0xffffffff);
      m.w32(u32(E - 4), 0xffffffff);
      wf(0x64, k4(0x00c12398) / (f(0x28) * k4(0x00c13c38)));
      A(0x00401290, u32(S + 0x38));
    } else {
      player();
    }
    r.ebp = team;

    function player() {
      // 00765f14: the squad status, worked out from his standing against the
      // team's figure and his age
      let st = b(0x60);
      r.ebx = lo(person, st);
      if (st === 0xff) {
        if (club === 0) { h('5f29'); st = 7; }   // untested
        else {
          r.ebp = team;
          const his = () => i16(X(pl, 0x10));
          const cmp = (v, k) => { wd(0x60, v); wd(0x60, size); return size * K(k) < v; };
          r.edi = lo16(staff, size);
          if (his() > size && age >= 0x18 && age < 0x22) st = 1;
          else if (cmp(his(), 0x00ab6d28) && age >= 0x15) st = 2;
          else if ((cmp(his(), 0x00ab5ec8) && age >= 0x11) || age > 0x18) st = 4;
          else st = cmp(Math.imul(i16(X(pl, 8)), 0x32), 0x00ab6d28) ? 5 : 6;
        }
        h('6009:' + st);
        wb(0x60, st);
        r.ebx = lo(person, st);
      }
      st = i8(st);
      const wp = slot => i8(X(p(0x54), slot));     // the person

      // 0076600d: the top of the scale, S+0x64
      const T = v => wd(0x64, v);
      if (age < 0x11 && con !== 0 && ([1, 2, 3].includes(m.u8(u32(con + 0x25))) || i16(X(pl, 8)) > 0x96)) {
        const k = i8(m.u8(u32(con + 0x25)));
        h('6038:' + (k >= 4 && k <= 5));
        T(k >= 4 && k <= 5 ? 0x461c4000 : 0x451c4000);
        const x = i16(X(pl, 8)), y = i16(X(pl, 8));
        wd(0x30, div(Math.imul(x, y), 10));
        wf(0x64, d(0x30) + f(0x64));
      } else top();
      function top() {
        const w = b(0x68), flag = b(0x13) !== 0;
        if (w === 3) { h('6098'); return T(0x47927c00); }
        if (w === 1) {
          if (wp(0x16c) < 0xf && wp(0x170) > 0xf) { h('60c9'); return T(0x47aae600); }
          h('60d6:' + flag);
          return T(flag ? 0x47927c00 : 0x477de800);
        }
        if (w === 2) { h('60f3'); return T(0x477de800); }
        const j = b(0x64);
        if ((j === 0x15 || j === 3) && age > 0x23) { h('6127'); return T(0x461c4000); }
        if ((st === 6 || st === 5) && i16(X(pl, 0x10)) < 0x9c4) { h('614b'); return T(0x451c4000); }
        if ((st === 6 || st === 5) && i16(X(pl, 0x10)) < 0x186a) { h('616f'); return T(0x459c4000); }
        const at15 = bits => (A(0x00728920, pl, bits) & 0xff) !== 0;
        if (at15(0x40)) {
          if (i16(X(pl, 0x10)) <= 0x1a5e) { h('6249:gk'); return T(0x46c35000); }
          if (wp(0x16c) >= 6 && i16(X(pl, 0xc)) <= 0x1c52) { h('61b7:' + flag); return T(flag ? 0x477de800 : 0x4756d800); }
          h('61d9:' + flag);
          return T(flag ? 0x479c4000 : 0x477de800);
        }
        if (at15(8) || at15(0x20) || at15(0x10)) {
          if (i16(X(pl, 0x10)) <= 0x1c52) { h('6307'); return T(0x469c4000); }
          if (wp(0x16c) >= 6 && i16(X(pl, 0xc)) <= 0x1c52) { h('62d9:' + flag); return T(flag ? 0x47609c00 : 0x472fc800); }
          h('62f5:' + flag);
          return T(flag ? 0x47927c00 : 0x47609c00);
        }
        if (at15(1)) {
          if (i16(X(pl, 0xc)) > 0x1e46 && wp(0x16c) < 3) { h('6249:1'); return T(0x46c35000); }   // untested
          h('6256');
          return T(0x46435000);
        }
        if ((at15(2) || at15(4)) && i16(X(pl, 0xc)) > 0x1d4c && wp(0x16c) < 6) { h('62a5'); return T(0x46ea6000); }
        h('627b');
        return T(0x466a6000);
      }

      // 0076630f: his quality S+0x68: the best of three figures counts four
      // times
      let di = X(pl, 0x10);
      r.edi = di;
      const bp = i16(X(pl, 0x14));
      r.ebp = u32(bp);
      let z;
      if (pv(0x60) !== 0) {
        const v = i8(m.u8(u32(pv(0x60) + 0xa7)));
        wd(0x30, v);
        wd(0x30, bp);
        z = (v * K(0x00c13ce0) + K(0x00beaeb0)) * bp;
      } else { h('636f'); wd(0x30, bp); z = bp * K(0x00adb628); }   // untested
      const bx = ftol(z);
      r.ebx = u32(bx);
      if (i16(bx) > i16(di)) { h('638c'); di = u32(bx); r.edi = di; }
      if (i16(X(pl, 0xc)) > i16(di)) { h('639a'); di = X(pl, 0xc); r.edi = di; }
      const w = b(0x68);
      if (w === 1) { h('63f9:' + (i16(di) < 0x1c52)); if (i16(di) < 0x1c52) di = 0x1c52; }
      else if (w === 2) { h('6412:' + (i16(di) < 0x1a5e)); if (i16(di) < 0x1a5e) di = 0x1a5e; }
      else {
        if (w === 4) { di = u32(di + 0x1f4); h('63ab:' + (i16(di) > 0x2710)); if (i16(di) > 0x2710) di = 0x2710; }
        // 007663bd: from another club, on a contract of kind 7 not long ago
        if (con !== 0 && team0 !== 0 && team0 !== team && m.u8(u32(con + 0x25)) === 7) {
          let days = 0;
          if (m.u16(u32(con + 0x22)) !== 0x76c) days = i16(A(0x00975ee0, u32(con + 0x1c), DATE));
          else h('63f1');
          r.ebp = u32(days);
          if (days < 0x19f - i8(pv(0x170)) * 10 && age < 0x19 && i16(di) < 0x1388) {
            if (age < 0x14 && i16(di) > 0x4e2) { h('6473'); di = u32(di - 0x1f4); }
            else if (age < 0x17) { h('647f:' + (i16(di) > 0x2ee)); if (i16(di) > 0x2ee) di = u32(di - 0xfa); }
            else { h('648e:' + (i16(di) > 0x2ee)); if (i16(di) > 0x2ee) di = u32(di - 0x7d); }
          } else h('6457');
        }
      }
      r.edi = di;
      let q;
      {
        let s = i16(X(pl, 8));
        s = Math.imul(s + i16(X(pl, 4)), 0x32);
        s += i16(X(pl, 0x10));
        s += i16(X(pl, 0xc));
        q = div(s + i16(di) * 4 + i16(bx), 9);
        r.edi = u32(q);
        wd(0x68, q);
      }
      if (i8(pv(0x28, 0)) > 0x24) { h('6500'); q = ftol(q * K(0x00beda10)); wd(0x68, q); }
      else if (i8(pv(0x28, 0)) > 0x21 || i8(pv(0x28, 0)) < 0x14) { h('653a'); q = ftol(q * K(0x00afbe08)); wd(0x68, q); }
      r.edi = u32(q);
      r.ebp = club;

      // 0076654f: clubs of kind 2 and 3 (and in the division of kind 0x28)
      // pay for less, unless he comes from a club of kind 1
      if (club !== 0) {
        r.ebx = club0;
        const div28 = () => {
          if (A(0x004027f0, club) === 0) return false;
          if (compOf(m, A(0x004027f0, club)) === 0) return false;
          return X(compOf(m, A(0x004027f0, club)), 8) === 0x28;
        };
        if (club === club0 || club0 === 0 || div28() || m.u8(u32(club0 + 0xa3)) !== 1) {
          const c = m.u8(u32(club + 0xa3));
          let y = null;
          const x = q;
          if (c === 3 || div28()) {
            if (q > 0xbb8) { h('6654'); y = (x - K(0x00be8df0)) * K(0x00adb5f0) + K(0x00c13cd0); }
            else if (q > 0x5dc) { h('6670'); y = (x - K(0x00bfde18)) * K(0x00ab6c28) + K(0x00be8ae8); }
            else { h('6684:3'); y = x * half; }
          } else if (c === 2) {
            if (q > 0x1194) { h('6618'); y = (x - K(0x00bfccf8)) * K(0x00adb5f0) + K(0x00c13cd8); }
            else if (q > 0x7d0) { h('6634'); y = (x - K(0x00be8df8)) * K(0x00ab6c28) + K(0x00adb5e8); }
            else { h('6684:2'); y = x * half; }
          }
          if (y !== null) q = ftol(y);
        } else h('65ad');
      }
      r.edi = u32(q);
      // 00766691: a little up or down by his id (vf 8 odd / even), 1 .. 10000
      if ((pv(8) & 1) !== 0) {
        q = i32(q + ftol(f(0x28) * k4(0x00c13cc8)));
        wd(0x68, q);
        if (q > 0x2710) { h('66cd'); q = 0x2710; wd(0x68, q); }   // untested
      } else {
        q = i32(q + ftol(f(0x28) * k4(0x00c13cc4)));
        wd(0x68, q);
        if (q < 1) { h('66ea'); q = 1; wd(0x68, q); }
      }
      r.edi = u32(q);
      r.ebx = person;
      // 007666f3: to another part of the world (+0x8c)
      {
        const part = x => m.u32(u32(x + 0x8c));
        const here = () => A(0x0074d2f0, team);
        if (X(person, 0x60) !== 0 && here() !== 0) {
          const a = part(X(person, 0x60));
          r.ebp = a;
          if (a !== part(here())) {
            let far = club0 === 0;
            if (!far) {
              const nat = m.u32(u32(club0 + 0x9c));
              if (nat !== 0) { r.ebp = part(nat); far = part(nat) !== part(here()); }
            }
            if (far) {
              if (q < 0x5dc) { h('675e'); q = 0x5dc; wd(0x68, q); }
              else { h('6765'); q = ftol(d(0x68) * K(0x00adb5f8)); wd(0x68, q); }
            } else h('6754');
          }
        }
      }
      if (q <= 1) { h('677f'); q = 1; wd(0x68, q); }
      r.edi = u32(q);

      // 00766788: the cube of the quality; under 5000 mixed with the square
      wf(0x68, d(0x68));
      {
        const x = f(0x68);
        let y = f(0x64) * K(0x00bfdc10) * x * x * x;
        if (q > 0x1388) { h('67ae'); wf(0x64, y); } else {
          h('67b4');
          const e = div(q, 50);
          const y2 = f(0x64) * K(0x00beda58) * x * x;
          wd(0x64, 0x64 - e);
          wd(0x30, e);
          y = (y2 * d(0x64) + e * y) * k4(0x00bfd98c);
          wf(0x64, y);
        }
        if (y < k4(0x00c13cc0)) { h('680b'); wd(0x64, 0x432f0000); }
      }
      // 00766813: the level of his nation (or of his club's), 1 best
      let lev;
      if (club0 !== 0 && m.u32(u32(club0 + 0x9c)) !== 0) lev = i8(m.u8(u32(m.u32(u32(club0 + 0x9c)) + 0xa4)));
      else if (i16(X(pl, 0x10)) > 0x1676) { h('683a'); lev = 1; }   // untested
      else if (X(person, 0x60) !== 0) { h('6849'); lev = i8(m.u8(u32(X(p(0x54), 0x60) + 0xa4))); }
      else { h('685a'); lev = 3; }   // untested
      r.ebx = lo(person, lev);
      r.ebp = team;
      {
        const n17b = A(0x0074d2f0, team) !== 0 && X(A(0x0074d2f0, team), 8) === 0x17b;
        let k = 0;
        if (n17b) k = lev > 0 && lev <= 2 ? 0 : 0x00adb5bc;
        else k = lev === 1 ? 0 : lev === 2 ? 0x00adb5bc : 0x00adb630;
        h('685c:' + n17b + ':' + k.toString(16));
        if (k !== 0) wf(0x64, f(0x64) * k4(k));
      }
      // 00766897: his standing against the team's figure
      const ts = i16(m.u16(u32(team + 0x48)));
      const l = d(0x20);
      if (ts !== 0) {
        const v = i16(X(pl, 0x10));
        r.edi = u32(l);
        wd(0x68, v);
        let y;
        if (ts < 0x9c4) { h('68ac'); y = v * k4(0x00c13cbc); }
        else { h('68dd'); wd(0x68, Math.imul(l, 0x1f4)); y = v / d(0x68); }
        wf(0x68, y);
        if (y < one) {
          if (i16(X(pl, 0xc)) > 0x1e46) { h('6921'); y = k4(0x00beea68); } else y = f(0x68);
        }
        if (y < K(0x00ab6d10)) { h('693a'); y = k4(0x00c02124); }
        if (y > K(0x00ac3710)) { h('694f'); y = k4(0x00c13cb8); }
        wf(0x64, y * f(0x64));
      } else h('6961');   // untested
      r.edi = u32(l);
      // 00766965: the most for the team's level
      {
        const nat = () => A(0x0074d2f0, team);
        const cap = x => {
          wd(0x68, x);
          h('6a83:' + (f(0x64) > d(0x68)));
          if (f(0x64) > d(0x68)) wf(0x64, d(0x68));
        };
        if (l < 0xa) cap(Math.imul(l, 0x6d6));
        else if (l < 0xf) cap(Math.imul(l, 0xabe));
        else if (nat() !== 0 && [0x2fd, 0x31c, 0x308].some(id => X(nat(), 8) === id)) {
          const k = club !== 0 && (m.u8(u32(club + 0xa5)) & 1) !== 0;
          const x = Math.imul(l, k ? 0xcb2 : 0x1388);
          wd(0x68, x);
          h((k ? '69f8:' : '6a31:') + (x < f(0x64)));
          if (x < f(0x64)) wf(0x64, f(0x64) - x * K(0x00adb5f0) + x);
        } else cap(Math.imul(l, 0xcb2));
      }
      // 00766a9c: over the position's figure only a part
      {
        const at15 = bits => (A(0x00728920, pl, bits) & 0xff) !== 0;
        const k = at15(0x40) ? 0x00c13cb4 : at15(0x20) || at15(0x10) ? 0x00c13ca4 : at15(8) ? 0x00c13cb0
          : at15(4) ? 0x00c13cac : 0x00c13ca8;
        const x = k4(k);
        h('6a9c:' + k.toString(16) + ':' + (f(0x64) > x));
        if (f(0x64) > x) wf(0x64, (f(0x64) - x) * K(0x00ab6eb0) + x);
      }
    }

    // 00766bcf: at least the mean with the club's scale for the squad status
    const w3 = () => f(0x64);
    r.ebx = club;
    if (pl !== 0 && club !== 0) {
      const ts = i16(m.u16(u32(team + 0x48)));
      r.edi = u32(ts);
      let y;
      if (m.u8(u32(club + 0xa3)) !== 1) {
        h('6bec:' + (ts > 0x8ca));
        wd(0x68, ts);
        y = ts * K(ts > 0x8ca ? 0x00c13c30 : 0x00bede48);
      } else { h('6c11'); wd(0x68, ts); y = ts * K(0x00c13c28); }
      dv.setFloat64(0, y, true);
      const a = dv.getUint32(0, true), c = dv.getUint32(4, true);
      let s = C(R, S - 0x10, r, 0x0067a820, null, a, c, 6);
      if (s > one) { h('6c40'); s = one; }
      const n = Math.imul(ts, 3);
      const mean = z => { if (w3() < z) { wf(0x64, (w3() + z) * half); h('6e96'); } };
      const by = (k14, k18, k22, k) => { wd(0x68, n); mean(n * s * K(age < 0x14 ? k14 : age < 0x18 ? k18 : age > 0x22 ? k22 : k)); };
      if (b(0x13) !== 0) {
        const st = i8(b(0x60));
        h('6c63:' + st);
        if (st === 1) by(0x00af0f60, 0x00adb5c8, 0x00ae5260, 0x00ab6d30);
        else if (st === 2) {
          if (age >= 0x18 && age <= 0x22) { wd(0x68, n); mean(n * s); }
          else by(0x00ae5260, 0x00af0f60, 0x00ae5260, 0);
        } else if (st === 3) {
          if (age < 0x14) { h('6d4d'); wd(0x68, n); mean(n * s * K(0x00ab6c28)); }
          by(0x00ae5260, 0x00ae5260, 0x00ab6c28, 0x00af0f60);
        } else if (st === 4) by(0x00adb5f0, 0x00adb5d8, 0x00adb5f0, 0x00ae5260);
        else if (st === 5) { wd(0x68, n); mean(n * s * K(0x00adb640)); }
        else if (st === 6) { wd(0x68, n); mean(n * s * K(0x00beda40)); }
      } else {
        h('6e5a:' + (age < 0x18));
        wd(0x68, n);
        mean(n * s * K(age < 0x18 ? 0x00beda40 : 0x00adb640));
      }
      // 00766ea6: his contract
      r.edi = con;
      if (con !== 0) {
        wd(0x68, m.u32(u32(con + 0x10)));
        if (club !== club0) {
          if ((m.u32(u32(con + 0x28)) & 0x10) !== 0) {
            const st = i8(b(0x60));
            h('6ed7:' + st);
            const k = [0x00c13c20, 0x00c13c20, 0x00ab6d10, 0x00adb650, 0x00ab6d20, 0x00beda50][st - 1];
            if (k !== undefined) wf(0x64, w3() * K(k));
          }
        } else if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) === 0) {
          const x = i8(m.u8(u32(con + 0x24)));
          r.ebx = lo(club, x);
          if (x < i8(pv(0x16c)) + 0x19 && i8(pv(0x28, 0)) < 0x18) {
            const c5 = i8(m.u8(u32(con + 0x35)));
            const v = d(0x68);
            h('6f90:' + (c5 >= 4 && c5 <= 6 ? c5 : 'no') + ':' + (w3() > v));
            if (c5 >= 4 && c5 <= 6 && w3() > v) wf(0x64, (w3() - v) * k4(c5 === 6 ? 0x00adc664 : 0x00aea7f4) + v);
          }
        }
      }
    }
    // 00766ff1: from another club on a contract whose vf 0x20 is 7: no more
    // than there
    if (pl !== 0 && club0 !== 0 && club !== club0 && con !== 0) {
      r.edi = con;
      if ((X(con, 0x20) & 0xff) === 7) {
        const v = i32(m.u32(u32(con + 0x10)));
        h('7012:' + (w3() > v));
        if (w3() > v) wf(0x64, v);
      }
    }
    // 0076702a: within the nation: the finances' own scale
    const fin = p(0x34);
    r.ebp = fin;
    r.ebx = club;
    if (fin !== 0 && club !== 0 && A(0x004027f0, club) !== 0) {
      const nat = m.u32(u32(club + 0x9c));
      r.edi = nat;
      if (nat !== 0 && (club0 !== 0 ? nat === m.u32(u32(club0 + 0x9c)) : nat === X(p(0x54), 0x60))) {
        const v = ftol(w3());
        r.ebx = nat;
        wd(0x54, v);
        wb(0x60, m.u8(u32(club + 0xa3)));
        const comp = compOf(m, A(0x004027f0, club));
        r.edi = comp;
        const x60 = p(0x60);
        m.w32(u32(S - 4), x60);
        o.esp = u32(S - 4);
        const fig = A(0x00754570, club);
        o.esp = S;
        h('70bb:' + (pl !== 0));
        A(pl !== 0 ? 0x00777320 : 0x00776b30, fin, u32(S + 0x54), comp, nat, fig, x60);
        r.ebx = club;
        wf(0x64, d(0x54));
      }
    }
    // 0076710a: the least
    const under = a => w3() < k4(a);
    if (club !== 0 && m.u8(u32(club + 0xa3)) !== 1) {
      const c = i16(m.u16(u32(team + 0x48)));
      if (c < 0xcb2 && age < 0x12 && under(0x00bfcb98)) { h('713e'); wd(0x64, 0x41f00000); }   // untested
      else if (c > 0x8ca && under(0x00c13c18)) { h('7160'); wd(0x64, 0x42960000); }
      else if (under(0x00c13c14)) { h('717b'); wd(0x64, 0x42480000); }   // untested
    } else if (age < 0x14 && under(0x00c13c18)) { h('719d'); wd(0x64, 0x42960000); }
    else if (under(0x00ae521c)) { h('71b8'); wd(0x64, 0x42c80000); }

    // 007671c0: a wage asked for
    if (d(0x5c) > -1) {
      let e = d(0x5c);
      r.edi = u32(e);
      wd(0x68, e);
      // the lower of the mix y and the wage plus 00c13c10
      const mix = y => {
        wf(0x60, w3() + k4(0x00c13c10));
        h('72df:' + (y < f(0x60)));
        if (y < f(0x60)) wf(0x64, y);
        else wd(0x64, p(0x60));
      };
      // no mix: the wage asked for, when it is lower and flag 1 is not set
      const plain = () => {
        if ((b(0x6c) & 1) !== 0) { h('74ca'); return; }
        h('74d0:' + (w3() < d(0x5c)));
        if (!(w3() < d(0x5c))) wf(0x64, d(0x5c));
      };
      if (pl === 0) { h('71d3'); plain(); } else {   // untested
        let old = div(i8(X(pl, 0x84)), 5) + 0x1b;
        r.ebx = u32(age);
        r.ebp = u32(old);
        wd(0x60, age);
        if (age > old && d(0x5c) > w3()) {
          // past his best: only part of the difference
          const k = Math.max(0xa, (old - age + 5) * 20);
          h('7214:' + (k > 0xa));
          const c = ftol(w3());
          e = i32(div(Math.imul(i32(e - c), k), 100) + c);
          r.edi = u32(e);
          wd(0x68, e);
        }
        const good = () => i16(X(pl, 0x10)) > 0x109a && i16(X(pl, 0xc)) > 0x6d6 && i16(X(pl, 4)) > 0x3c;
        const young = () => {
          if (b(0x13) === 0) return false;
          old += 2;
          r.ebp = u32(old);
          return age < old;
        };
        let done = false;
        if (good()) {
          wf(0x60, d(0x68));
          if (w3() < f(0x60) && age > 0x12) {
            done = true;
            if (young()) {
              h('72bc');
              wd(0x60, i32(e + e));
              mix((d(0x60) + w3()) * k4(0x00bedaa8));
            } else { h('72f7'); mix((f(0x60) + w3()) * k4(0x00adb630)); }
          }
        }
        if (!done) {
          r.edi = team;
          if (A(0x0074d2e0, team) !== 0) {
            wf(0x60, d(0x68));
            if (w3() < f(0x60) && age > 0x11 && good() && i8(A(0x00769960, pl, A(0x0074d2e0, team))) <= 4) {
              done = true;
              if (young()) { h('73c5'); mix((f(0x60) + w3()) * k4(0x00adb630)); }
              else { h('7486'); mix((w3() + w3() + f(0x60)) * k4(0x00bedaa8)); }
            }
          }
        }
        if (!done) plain();
      }
    }
    // 007673fc: a foreigner in the nation 0x59b
    if (pl !== 0 && club !== 0 && m.u32(u32(club + 0x9c)) !== 0 && pv(0x60) !== 0
      && X(m.u32(u32(club + 0x9c)), 8) === 0x59b) {
      const a = pv(0x60);
      r.esi = a;
      const c = X(m.u32(u32(club + 0x9c)), 8);
      r.edi = c;
      if (X(a, 8) !== c && under(0x00c13c0c)) { h('7475'); wd(0x64, 0x44228000); } else h('7462');
    }
    return out(ftol(w3()));
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayPrw = api;
})(this);
