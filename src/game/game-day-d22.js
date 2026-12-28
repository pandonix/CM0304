// W2-D22: what stopped the days 222 and 223 of save 222, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, section 56).
//
// - messages of offers and of terms to agree (00583720, 00583800, 00583a30,
//   00581dc0, 006c7cf0);
// - squad numbers (007dc310, 007db4e0, 007db7a0, 0054f830);
// - a player's yellow cards and the ban for them (cards: the block 007fb905
//   of 007fb8a0; 00558520, 00796f80, 007692b0, 007f82f0), how the message
//   and the match in it are written out (00557170, 00782d00, 00783930);
// - the days a side's players are away on (0080d670, 00756ed0, 0080be80);
// - a club that thinks about its manager (00422390).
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


  // ---- messages of offers and contracts -----------------------------------------

  // what each message is about (vf +7 of its table): 00648c90, 00648d50
  def(0x00648c90, 0, 'u16', R => lo16(eaxIn(R), 0xc9));
  def(0x00648d50, 0, 'u16', R => lo16(eaxIn(R), 0xca));

  // the day (+0x1c), the place (+0x1d) and the flags (+0x1e) a message is
  // left with when it needs no answer any more
  const settled = (m, t, day) => {
    m.w8(u32(t + 0x1c), day);
    m.w8(u32(t + 0x1d), 2);
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
  };

  // 00583720 (thiscall on the message of terms to be agreed; an offer, the
  // person, another offer or 0, a byte; ret 0x10)
  def(0x00583720, 4, 'none', (R, t, o, who, other, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); who = u32(who); other = u32(other);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    const w = (k, v) => m.w32(u32(t + k), v);
    w(0x20, who);
    w(0x2c, m.u32(u32(o + 0x1c)));
    w(0x30, m.u32(u32(o + 0x20)));
    const mine = who === m.u32(u32(o + 4));
    if (!mine) h('374f');                                                           // untested
    w(mine ? 0x24 : 0x28, m.u32(u32(o + 8)));
    w(mine ? 0x28 : 0x24, c.A(0x00719ff0, o));
    m.w8(u32(t + 0x34), other !== 0 ? 1 : 0);
    w(0x38, other !== 0 ? m.u32(u32(other + 0x1c)) : 0);
    m.w8(u32(t + 0x3c), b);
    if (who !== 0 && c.A(0x00722050, who) !== 0) {
      const on = c.x(vb(m, c.A(0x00722050, who), 4), 0x24);
      m.w8(u32(t + 0x3d), on);
      if (on === 0) {
        if (i8(c.x(who, 0x17c)) <= 5) {
          h('37c0');                                                                // untested
          m.w8(u32(t + 0x3d), 5);
        } else m.w8(u32(t + 0x3d), i8(c.x(who, 0x174)) >= 0xf ? 4 : 3);
      } else h('37af');                                                             // untested
    } else h('3788');                                                       // untested
    settled(m, t, 0xfe);
  });

  // 00583a30 (the same message; a file; ret 4): written out
  def(0x00583a30, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    const d = k => m.u32(u32(t + k)), b = k => m.u8(u32(t + k));
    c.A(0x0072c4d0, CLUBS, d(0x20), s, 0);
    c.A(0x007388a0, CLUBS, d(0x24), s, 0, 0);
    c.A(0x007388a0, CLUBS, d(0x28), s, 0, 0);
    c.A(0x00974440, s, d(0x2c));
    c.A(0x00974440, s, d(0x30));
    c.A(0x00974400, s, b(0x34));
    c.A(0x00974440, s, d(0x38));
    c.A(0x00974400, s, b(0x3c));
    c.A(0x00974400, s, b(0x3d));
    return 1;
  });

  // 00583800 (the same message; the person it is for; ret 4): is there still
  // something to agree
  def(0x00583800, 1, 'none', (R, t, man) => {
    const m = R.m, E = R.sp;
    t = u32(t); man = u32(man);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 8), r);
    const d = k => m.u32(u32(t + k));
    const o = c.A(0x006c3330, c.A(PART, null, m.u8(0x00d0d312)), d(0x2c));
    if (o === 0) { h('3823'); settled(m, t, 0xff); return; }                        // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    const old = { ebx: r.ebx, ebp: r.ebp };
    if (r.ebx !== undefined) r.ebx = lo(r.ebx, 2);
    r.ebp = 8;
    const flag = () => m.w16(u32(t + 0x1e), m.u16(u32(t + 0x1e)) | 8);
    if (m.u32(u32(o + 0x20)) !== d(0x30)) {
      h('3845');                                                                    // untested
      m.w8(u32(t + 0x1c), 2);
      flag(); m.w8(u32(t + 0x1d), 2);
    } else if (m.u8(u32(o + 0x24)) === 3) {
      h('3853');                                                                    // untested
      m.w8(u32(t + 0x1c), 3);
      flag(); m.w8(u32(t + 0x1d), 2);
    } else if (c.a(0x00719d10, o) !== 0) {
      h('3863');                                                                    // untested
      settled(m, t, 0xff);
    } else h('386e');
    let gone = true;
    if (man !== 0) {
      save(R, u32(E - 0x10), 'edi');
      const was = r.edi;
      c.esp = u32(E - 0x14);
      const club = r.edi = m.u32(u32(d(0x24) + 0x1c));
      const him = c.A(0x007220b0, vb(m, man, 4));
      m.w32(u32(E - 4), him);
      gone = c.A(0x00753030, club) !== him;
      r.edi = was;
    }
    if (gone) { h('38a0'); settled(m, t, 0xff); }                                   // untested
    Object.assign(r, old);
    c.esp = u32(E - 8);
    const nat = () => c.A(0x0074d2e0, d(0x24));
    if (d(0x24) === 0 || nat() === 0 || m.u32(u32(nat() + 0xd0)) === 0) return;
    if (c.x(m.u32(u32(nat() + 0xd0)), 0x94) === 0 && c.a(0x0048cab0, t) !== 0) { h('38f4'); c.X(t, 0x50, man); }    // untested
  });

  // 00581dc0 (vf +0x20 of the message of an offer; the person it is for;
  // ret 4): how the offer stands
  def(0x00581dc0, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    const all = r.ebx = c.A(PART, null, m.u8(0x00d0d312));
    const o = r.edi = c.A(0x006c3330, all, m.u32(u32(t + 0x34)));
    if (o === 0) { h('1e61'); return 1; }                                           // untested
    c.A(0x006d7620, all, o, 0);
    const k = m.u8(u32(o + 0x24));
    h('1df2:' + k);   // reached: 8
    settled(m, t, k >= 5 && k <= 8 ? 0 : k === 2 ? 5 : k === 1 ? 6 : k === 0 ? 0xd : 0xff);
    return 1;
  });

  // 006c7cf0 (thiscall on the transfer manager; a person, a state; ret 8):
  // his offers in that state that still run are ended
  def(0x006c7cf0, 2, 'none', (R, t, who, state) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); state &= 0xff;
    const done = seh(R, E, 0x00a6d8a8);
    try {
      const D = u32(E - 0x14);
      save(R, D, 'ebx', 'ebp', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, u32(E - 0x20), r);
      const l = c.X(who, 0xfc);
      r.ebp = l; r.ebx = 0;
      if (l === 0) { h('7df6'); return; }                                           // untested
      m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
      saveReg(R, u32(E - 0x24), 'esi');
      c.esp = u32(E - 0x24);
      for (let p; (p = m.u32(u32(l + 0xc))) !== 0;) {
        const at0 = m.u32(p);
        m.w32(u32(l + 0xc), m.u32(u32(p + 4)));
        if (at0 === 0) break;                                               // untested
        const n = m.i32(at0);
        if (n < 0 || n >= m.i32(u32(t + 0x10))) continue;                   // untested
        const e = r.esi = c.X(u32(t + 8), 0x24, n);
        if (e === 0 || m.u8(u32(e + 0x24)) !== state || m.u32(u32(e + 4)) !== who) continue;
        const a = [m.u16(u32(e + 0x36)), m.i16(u32(e + 0x34)), m.i8(u32(e + 0x38))], b = [m.u16(0x00d54f9e), m.i16(0x00d54f9c), m.i8(0x00d54fa0)];
        const i = [0, 1, 2].find(k => a[k] !== b[k]);
        if (i === undefined || b[i] > a[i]) { h('7d30'); continue; }
        h('7db5');                                                                  // untested
        m.w32(D, DATE_VT); m.w16(u32(D + 4), 0); m.w16(u32(D + 6), 0x76c);
        m.w32(u32(E - 4), 0);
        c.A(0x009957d0, u32(e + 0x30), D);
        m.w32(u32(E - 4), NONE);
        m.w32(D, DATE_VT);
        c.A(0x006db8b0, t, e, 0);
      }
    } finally { done(); }
  });

  // ---- squad numbers ---------------------------------------------------------------

  // 007db660 (thiscall on a comparer {table, address of a byte}; the address
  // of a byte; ret 4): the same
  def(0x007db660, 1, 'u8', (R, t, p) => (R.m.u8(u32(p)) === R.m.u8(R.m.u32(u32(u32(t) + 4))) ? 1 : 0));

  // 007db7a0 (thiscall on a byte array: +4 the bytes, +8 their number, +0xc
  // the room; a value, its place, grow; ret 0xc): put in, the room made 100
  // larger until it fits, new places 0
  def(0x007db7a0, 3, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i8(i);
    save(R, E, 'ebx', 'esi');
    if (i < m.i8(u32(t + 8))) { m.w8(u32(m.u32(u32(t + 4)) + i), v); return; }
    let room = m.i8(u32(t + 0xc));
    if (i >= room) {
      do room = i8(room + 0x64); while (i >= room);
      save(R, u32(E - 8), 'ebp', 'edi');
      m.w8(u32(t + 0xc), room);
      const r = regs(R, { esi: t, edi: u32(room) });
      if (r.ebx !== undefined) r.ebx = lo(r.ebx, i);
      const p = caller(R, u32(E - 0x10), r).A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), room);
      m.w32(u32(t + 4), p);
      for (let k = m.i8(u32(t + 8)); k < room; k++) m.w8(u32(p + k), 0);
    }
    m.w8(u32(m.u32(u32(t + 4)) + i), v);
    m.w8(u32(t + 8), i + 1);
  });

  // 007db4e0 (thiscall on the register; a team; ret 4): the numbers given
  // for the time being (-2 - n) made real
  def(0x007db4e0, 1, 'none', (R, t, team) => {
    const m = R.m, E = R.sp;
    team = u32(team);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'edi');
    const club = () => m.u32(u32(team + 0x1c));
    m.w8(u32(E - 4), 0);
    if (m.i8(u32(club() + 0x60)) <= 0) { h('b594'); return; }               // untested
    save(R, u32(E - 0xc), 'ebp', 'esi');
    const r = regs(R, { edi: team });
    const c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i < m.i8(u32(club() + 0x60)); m.w8(u32(E - 4), ++i)) {
      if (r.ebx !== undefined) r.ebx = lo(r.ebx, i);
      const g = c.X(u32(club() + 0x58), 0x24, m.u32(u32(E - 4)));
      m.w32(u32(E + 4), g);
      if (m.i16(u32(g + 0x64)) > 0) r.ebx = u32(g + 0x5c);
      for (let j = r.ebp = 0; j < m.i16(u32(g + 0x64)); r.ebp = ++j) {
        const p = r.esi = c.X(u32(g + 0x5c), 0x24, j);
        if (c.x(vb(m, p, 4), 0x144) !== 0) { h('b56f'); continue; }                 // untested
        const n = i8(c.X(p, 0x78, team, 1));
        if (n < -1) { h('b560'); c.X(p, 0x7c, team, (0xfe - n) & 0xff); }
      }
    }
  });

  // 007dc310 (thiscall on the register; a team, give, for the time being, a
  // place in the team's list or -1; ret 0x10): numbers for the players of a
  // team without one. Give: a number another one has already is taken away;
  // the team's best side gets 1 to 20 by the places it plays in, then the
  // side's others by what they are (a keeper 1 or 13 on, ...), the rest from
  // 12 to 40.
  // Frame: A is ebp aligned to 8; locals at S+x, S = A-0x108: the numbers
  // taken S+0x1c (byte array), the players S+0x40 (array of dwords), the
  // side S+0xa8 (20 dwords), the places to fill S+0x50.
  const places = () => {
    const wing = imm(0x007dc3b0, 4), front = imm(0x007dc399, 4), mid = imm(0x007dc3ab, 4);
    return [1, ...imms(0x007dc3da, 7, 10, 2), wing, 1, mid, front, front, mid, wing, mid, front];
  };
  def(0x007dc310, 4, 'none', (R, t, team, give, later, top) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x108);
    team = u32(team); give &= 0xff; later &= 0xff; top = i8(top);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a7b8e6), state = u32(A - 4);
    try {
      save(R, u32(A - 0xfc), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: u32(E - 4) });
      const c = caller(R, S, r);
      const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k));
      const TAKEN = u32(S + 0x1c), LIST = u32(S + 0x40), num = u32(S + 0x10);
      w(0xa4, t);
      w(0x20, 0); m.w8(u32(S + 0x24), 0); w(0x1c, 0x00c26634); m.w8(u32(S + 0x28), 0);
      m.w32(state, 0);
      m.w8(u32(S + 0xf), 0);
      const reg = c.A(0x006a6000, 0);
      w(0x80, reg);
      w(0x44, 0); m.w16(u32(S + 0x48), 0); w(0x40, 0x00c26660); m.w16(u32(S + 0x4c), 0);
      r.esi = 1;
      m.w8(state, 1);
      const take = (n, v) => c.A(0x007db7a0, TAKEN, v, n, 1);
      take(0x63, 0);
      places().forEach((v, i) => m.w16(u32(S + 0x50 + 2 * i), v));
      r.esi = team;
      const club = () => m.u32(u32(team + 0x1c));
      // (0042a5e0, vf +0x24 of the byte array)
      const taken = () => {
        const n = m.i8(num);
        m.w32(u32(S - 4), m.u32(num));
        if (n < 0 || n >= m.i8(u32(S + 0x24))) return no(0x0042a5f9);
        return m.u8(u32(d(0x20) + n));
      };
      const gone = p => c.x(vb(m, p, 4), 0x144) !== 0;
      const has = p => i8(c.X(p, 0x78, team, 1));
      // the number at S+0x10 given to p, and taken
      const set = p => {
        const n = m.u32(num);
        c.X(p, 0x7c, team, later !== 0 ? (0xfe - (n & 0xff)) & 0xff : n);
        take(n, 1);
      };
      // each player of the club's sides: f(p)
      const each = f => {
        m.w8(u32(S + 0x2c), 0);
        for (let i = 0; i < m.i8(u32(club() + 0x60)); m.w8(u32(S + 0x2c), ++i)) {
          const g = c.X(u32(club() + 0x58), 0x24, d(0x2c));
          w(0x14, g);
          f(g);
        }
      };
      each(g => {
        w(0x18, 0);
        for (let j = 0; j < m.i16(u32(g + 0x64)); w(0x18, ++j)) {
          const p = r.edi = c.X(u32(g + 0x5c), 0x24, j);
          if (gone(p)) { h('c54d'); continue; }                                     // untested
          const n0 = m.u16(u32(S + 0x48));
          if (n0 === m.u16(u32(S + 0x4c))) {
            const room = i16(n0 + 0x28), size = r.esi = u32(room * 4), old = r.ebx;
            m.w16(u32(S + 0x4c), room);
            const q = c.under([old, size], () => u32(R.realloc(old, size)));
            if (q === 0) return no(0x007dc4bc);
            r.esi = team; r.ebx = q;
            w(0x44, q);
          }
          m.w32(u32(r.ebx + 4 * i16(n0)), p);
          m.w16(u32(S + 0x48), n0 + 1);
          const n = has(p);
          m.w8(num, n);
          if (n === -1) continue;
          if (n < -1) { h('c50c'); m.w8(num, 0xfe - n); }
          if (taken() !== 0 || give === 0) { h('c543'); c.X(p, 0x7c, team, NONE); }   // untested
          else { h('c52f'); take(m.u32(num), 1); }
        }
        return undefined;
      });
      const best = c.A(0x0074f5b0, team, 1);
      c.A(0x00727600, null, r.ebx, d(0x48), u32(S + 0x50), 0x14, 0, u32(S + 0xa8), 0x000118c0, team, 0, best, 0, 0, 0, 0, 0, 0, 0, 0);
      const side = u32(S + 0xa8);
      r.edi = side;
      for (let i = 0; i < 0x14; i++) {
        w(0x18, i);
        r.ebx = lo(r.ebx, i + 1);
        m.w8(num, i + 1);
        r.edi = u32(side + 4 * i);
        if (taken() !== 0) { h('c64e:taken'); continue; }
        const p = r.esi = m.u32(r.edi);
        if (p === 0) { h('c64e:none'); continue; }                                  // untested
        if (gone(p) || has(p) !== -1) { h('c64e:has'); continue; }                  // untested
        set(p);
      }
      r.edi = u32(side + 0x50);
      // the first number from a to b nobody has (a comparer at S+at_), or -1
      const EQUAL = 0x00c265c0;
      const free = (at_, a, b) => {
        const F = u32(S + at_);
        w(at_, EQUAL); w(at_ + 4, u32(S + 0xf));
        if (d(0x20) === 0) return -1;                                       // untested
        for (let k = a; k <= b; k++) { r.esi = k; if (c.x(F, 0, u32(d(0x20) + k)) !== 0) return k; }
        return -1;
      };
      const last = () => (r.edi = u32(m.i8(u32(S + 0x24)) - 1)) | 0;
      for (let i = 0; i < 0x14; i++) {
        w(0x14, u32(side + 4 * i)); w(0x18, 0x14 - i);
        r.esi = EQUAL;
        const p = m.u32(u32(side + 4 * i));
        r.ebx = p;
        if (p === 0 || gone(p) || has(p) !== -1) { h('c97b'); continue; }
        let n;
        if (i8(c.x(p, 0x84)) >= 0xf) { h('c6d1'); if ((n = free(0x94, 1, 1)) === -1) n = free(0x78, 0xd, last()); }    // untested
        else if (i8(c.x(p, 0x8c)) >= 0xf) { h('c789'); if ((n = free(0x8c, 2, 6)) === -1) n = free(0x9c, 0xc, last()); }    // untested
        else if (i8(c.x(p, 0x94)) >= 0xf) { h('c863'); if ((n = free(0x84, 6, 8)) === -1) n = free(0x30, 0xc, last()); }    // untested
        else { h('c904'); n = free(0x38, 9, last()); }                              // untested
        m.w8(num, n);
        if (n === -1) { h('c976'); continue; }                              // untested
        r.esi = m.u32(num);
        set(p);
      }
      each(g => {
        r.ebx = 0;
        for (let j = 0; j < m.i16(u32(g + 0x64)); r.ebx = ++j) {
          const p = r.edi = c.X(u32(g + 0x5c), 0x24, j);
          if (gone(p)) { h('cb09:gone'); continue; }                                // untested
          r.esi = team;
          if (has(p) !== -1) { h('cb09:has'); continue; }
          let n;
          const q = top > -1 ? i8(c.A(0x006a7060, reg, team, p, NONE)) : -1;   // (from 0 on: untested)
          if (q > -1 && q < top) { h('ca40'); n = free(0x38, 0xc, 0x63); if (n === -1) n = 0x63; }   // untested
          else { h('ca92'); n = free(0x30, 0xc, 0x28); }
          m.w8(num, n);
          if (n === -1) { h('cb09:none'); continue; }
          r.esi = m.u32(num);
          set(p);
        }
      });
      if (later === 0) c.A(0x007db4e0, t, team);
      else h('cb4a');                                                       // untested
      if (d(0x44) !== 0) R.free(d(0x44));
      w(0x1c, 0x00c26634);
      if (d(0x20) !== 0) { R.free(d(0x20)); w(0x20, 0); }
      m.w8(u32(S + 0x24), 0); m.w8(u32(S + 0x28), 0); w(0x1c, 0x00afc080);
    } finally { done(); }
  });

  // 0054f830 (vf +0x20 of the message that a team wants its numbers; the
  // person it is for; ret 4): given
  def(0x0054f830, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x007dc310, c.A(0x007db090, t), m.u32(u32(t + 0x20)), 1, 0, NONE);
    settled(m, t, 0xff);
    return 1;
  });

  // ---- a player's cards and bans -----------------------------------------------------

  // the item of a number in one of the lists behind the list object L (the
  // first numbers in the second list, the later ones in the first)
  const listed = (c, m, L, n) => {
    if (i32(n) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, n);
    const l = m.u32(L);
    return i32(n) < m.i32(u32(l + 8)) ? c.X(l, 0x24, n) : (c.r.eax = 0);
  };
  // 00406520, 004064e0 (thiscall on the database; a number or -1; ret 4):
  // the entry of its list at +0x2c, +0x1c (a jump, not a call, to the
  // list's vf +0x24)
  const look = off => (R, t, n) => {
    const m = R.m;
    if (n === NONE) return 0;                                               // untested
    return listed(caller(R, u32(R.sp + 8), regs(R, {})), m, m.u32(u32(u32(t) + off)), n);
  };
  def(0x00406520, 1, 'u32', look(0x2c));
  def(0x004064e0, 1, 'u32', look(0x1c));                                    // untested

  // 00420f60 (cdecl): the news
  def(0x00420f60, 0, 'u32', R => caller(R, R.sp, regs(R, {})).A(PART, null, R.m.u8(0x00d0d30e)));

  // what a ban is for (+0 the number of the competition or club, +4 its
  // kind): 007828a0, 007828f0 (it; ret 4), 007828c0 (a kind, it; ret 8),
  // 00782910 (a kind without one; ret 4)
  const about = (m, t, kind, x) => { m.w8(u32(t + 4), kind); m.w32(t, x !== 0 ? m.u32(u32(x + 8)) : NONE); };
  def(0x007828a0, 1, 'none', (R, t, x) => about(R.m, u32(t), 1, u32(x)));
  def(0x007828f0, 1, 'none', (R, t, x) => about(R.m, u32(t), 0xf, u32(x)));   // untested
  def(0x007828c0, 2, 'none', (R, t, kind, x) => { kind &= 0xff; about(R.m, u32(t), kind === 5 || kind === 6 ? kind : 0xa, u32(x)); });
  def(0x00782910, 1, 'none', (R, t, kind) => { kind &= 0xff; about(R.m, u32(t), kind === 0x19 ? kind : 0x14, 0); });   // untested

  // 007f7ea0 (thiscall; a card's kind with its sign, the rule; ret 8): the
  // matches for it by itself
  def(0x007f7ea0, 2, 'u8', (R, t, n) => {
    const k = Math.abs(i8(n));
    if (k <= 0xf) h('7eaf');
    return ({ 0xa: 2, 0xb: 2, 0xc: 0xc, 0xe: 5, 0xf: 1 })[k] || 0;
  });

  // 007f82f0 (thiscall; where, a kind, the rule, the competition, the club;
  // ret 0x14): what the ban counts for
  def(0x007f82f0, 5, 'u8', (R, t, to, kind, rule, comp, club) => {
    const m = R.m, E = R.sp;
    to = u32(to); kind &= 0xff; rule = u32(rule); comp = u32(comp); club = u32(club);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: comp });
    const c = caller(R, u32(E - 8), r);
    if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0 && c.x(comp, 0x5c) !== 0) { h('8312'); comp = r.esi = 0; }   // untested
    r.edi = rule;
    const own = () => m.u32(u32(rule + 4)), its = () => m.u32(u32(own() + 0xc));
    if (kind === 1 || kind === 2) {
      h('83c2:' + kind);   // reached: 2
      if (its() === 0) return 0;
      c.A(0x007828c0, to, kind === 1 ? 5 : 6, its());
      return 1;
    }
    if (kind === 4) { h('8414'); c.A(0x00782910, to, 0x19); return 1; }     // untested
    if (kind !== 0 && kind !== 3) { h('8349'); return 0; }                  // untested
    if (kind === 0) {
      if (comp !== 0 && (club === 0 || m.u32(u32(club + 0x20)) === 0)) { h('8350'); c.A(0x007828a0, to, comp); return 1; }   // untested
      h('8333');                                                                    // untested
      if (c.a(0x007a6120, own()) !== 0 && m.u32(u32(own() + 0x10)) === 0) { h('8349:0'); return 0; }   // untested
    }
    if (its() !== 0) { h('836f'); c.A(0x007828c0, to, 0xa, its()); return 1; }      // untested
    if (c.a(0x007a6120, own()) !== 0) { h('838b'); c.A(0x007828f0, to, m.u32(u32(own() + 0x10))); return 1; }   // untested
    h('83a2');                                                              // untested
    if (m.u8(u32(own() + 0x2d)) > 1) return 0;
    c.A(0x00782910, to, 0x14);
    return 1;
  });

  // 0076c920 (thiscall on a player; a ban; ret 4): where he has one of the
  // same kind, or -1
  const KINDS = [0x00782c60, 0x00782cd0, 0x00782c90];
  def(0x0076c920, 1, 'u8', (R, t, ban) => {
    const m = R.m, E = R.sp;
    t = u32(t); ban = u32(ban);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp');
    if (ban === 0) return 0xff;                                             // untested
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: ban });
    const c = caller(R, u32(E - 0x14), r);
    m.w8(u32(E + 4), 0);
    const all = () => m.u32(u32(t + 0x2c));
    for (let i = 0; all() !== 0 && i < m.i8(u32(all() + 0x18)); m.w8(u32(E + 4), ++i)) {
      h('c958');
      const x = c.A(0x00797130, all(), m.u32(u32(E + 4)));
      if (m.u8(u32(x + 0x1c)) !== m.u8(u32(ban + 0x1c))) continue;
      r.edi = u32(ban + 0x18); r.esi = u32(x + 0x18);
      let like = true;
      for (const [k, f] of KINDS.entries()) {
        const a = c.A(f, u32(ban + 0x18));
        if (k === 2) r.edi = a; else r.ebx = a;
        if (c.A(f, u32(x + 0x18)) !== a) { like = false; break; }
      }
      if (like) { h('c9ba'); return i; }
    }
    return 0xff;
  });

  // 00796f80 (thiscall on a player's bans; a ban, whether it was added to
  // one he has; ret 8): al = 1 when there was none like it
  def(0x00796f80, 2, 'u32', (R, t, ban, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); ban = u32(ban); out = u32(out);
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(E - 4), t);
    if (ban === 0) return 0;                                                // untested (al only)
    m.w8(out, 0);
    let found = 0;
    m.w8(u32(E - 9), 0); m.w8(u32(E - 8), 0);
    const r = regs(R, { ebp: ban });
    const c = caller(R, u32(E - 0x10), r);
    if (m.i8(u32(t + 0x18)) > 0) {
      h('6fb5');                                                                    // untested
      const old = { ebx: r.ebx, esi: r.esi, edi: r.edi };
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      c.esp = u32(E - 0x1c);
      for (let i = 0; i < m.i8(u32(t + 0x18)); m.w8(u32(E - 8), ++i)) {
        const x = r.esi = c.X(u32(t + 0x10), 0x24, m.u32(u32(E - 8)));
        if (m.u8(u32(x + 0x1c)) !== m.u8(u32(ban + 0x1c))) { h('706c'); continue; }    // untested
        r.ebp = u32(ban + 0x18); r.edi = u32(x + 0x18);
        const like = KINDS.every(f => (r.ebx = c.A(f, u32(ban + 0x18))) === c.A(f, u32(x + 0x18)));
        r.ebp = ban;
        if (!like) { h('7068'); continue; }                                         // untested
        h('701e');                                                                  // untested
        found = 1;
        m.w8(u32(E - 9), 1);
        const n = m.i8(u32(x + 5)), y = m.i8(u32(ban + 5));
        if (n > 0 && y > 0) { h('7035'); m.w8(u32(x + 5), n + y); m.w8(out, 1); }    // untested
        else if (m.i16(u32(x + 8)) > 0 && m.u16(u32(ban + 8)) !== 0) { h('7059'); m.w16(u32(x + 8), m.u16(u32(x + 8)) + m.u16(u32(ban + 8))); m.w8(out, 1); }    // untested
      }
      Object.assign(r, old);
      c.esp = u32(E - 0x10);
    }
    if (m.u8(out) === 0) { h('7091'); c.X(u32(t + 0x10), 4, ban); }
    return found === 0 ? 1 : 0;
  });

  // 007692b0 (thiscall on a player; a ban, as above; ret 8): put with his
  // others (the list made first when he has none)
  def(0x007692b0, 2, 'u32', (R, t, ban, out) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a76a5b);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      if (m.u32(u32(t + 0x2c)) === 0) {
        h('92d0');                                                                  // untested
        const p = c.A(NEW, null, 0x1c);
        m.w32(u32(E - 0x10), p);
        m.w32(u32(E - 4), 0);
        const l = p === 0 ? 0 : c.A(0x00797860, p);
        m.w32(u32(E - 4), NONE);
        m.w32(u32(t + 0x2c), l);
      } else h('9300');
      return c.A(0x00796f80, m.u32(u32(t + 0x2c)), ban, out);
    } finally { done(); }
  });

  // 005584f0 (thiscall on a ban; out; ret 4): its day
  def(0x005584f0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    m.w32(u32(E - 4), 0);
    m.w32(out, DATE_VT);
    m.w16(u32(out + 4), m.u16(u32(t + 0x14)));
    m.w16(u32(out + 6), m.u16(u32(t + 0x16)));
    return out;
  });

  // 00558520 (thiscall on the message of a ban; the player, the ban, three
  // bytes, the club, a day or 0, a byte; ret 0x20): filled in
  def(0x00558520, 8, 'none', (R, t, who, ban, now, ask, place, club, day, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), D = u32(E - 8);
    t = u32(t); who = u32(who); ban = u32(ban); club = u32(club); day = u32(day); now &= 0xff; ask &= 0xff;
    save(R, D, 'esi', 'edi');
    if (ban === 0) no(0x0055852f);
    saveReg(R, u32(E - 0x14), 'ebp');
    if (who === 0) no(0x00558550);
    saveReg(R, S, 'ebx');
    const r = regs(R, { esi: t, edi: ban, ebp: who });
    const c = caller(R, S, r);
    const man = r.ebx = c.A(0x00722050, who);
    if (man === 0) no(0x00558577);
    if (m.u32(u32(ban + 0x20)) === 0) no(0x00558598);
    if (club === 0) no(0x005585bb);
    m.w32(u32(t + 0x58), who);
    m.w8(u32(t + 0x60), m.u8(u32(ban + 5)));
    m.w16(u32(t + 0x62), m.u16(u32(ban + 8)));
    const d = c.A(0x005584f0, ban, D);
    m.w16(u32(t + 0x6a), m.u16(u32(d + 6)));
    m.w16(u32(t + 0x68), m.u16(u32(d + 4)));
    m.w32(u32(t + 0x6c), m.u32(u32(ban + 0x18)));
    m.w32(u32(t + 0x70), m.u32(u32(ban + 0x1c)));
    c.A(0x004c4830, u32(t + 0x74), m.u32(u32(ban + 0x20)));
    m.w8(u32(t + 0xb0), now);
    m.w8(u32(t + 0xb1), c.A(0x0076c920, man, ban));
    m.w32(u32(t + 0x5c), club);
    m.w8(u32(t + 0xbc), b);
    if (day === 0) h('8664');                                               // untested
    m.w16(u32(t + 0xba), day !== 0 ? m.u16(u32(day + 6)) : 0x76c);
    m.w16(u32(t + 0xb8), day !== 0 ? m.u16(u32(day + 4)) : 0);
    c.A(0x0042f0d0, u32(t + 0xc0), who);
    if (m.u8(u32(t + 0xb0)) !== 0 && ask !== 0) {
      h('8694');
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
      m.w8(u32(t + 0x1c), 0xfd);
      m.w8(u32(t + 0x1d), place);
    }
  });

  // 0064a790 (the same message): done with
  def(0x0064a790, 0, 'none', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00bfad74); m.w32(u32(t + 4), 0x00bfad68);
    m.w32(u32(t + 0xb4), DATE_VT);
    m.w32(u32(t + 0x88), 0x00ab534c);
    m.w32(u32(t + 0x78), DATE_VT);
    m.w32(u32(t + 0x74), 0x00ab534c);
    m.w32(u32(t + 0x64), DATE_VT);
    caller(R, u32(R.sp + 4), regs(R, {})).A(0x004b33e0, t);
  });

  // 007fabf0 (thiscall; the player, his club, his line of the match, a byte,
  // the match, the rule, a day; ret 0x1c): a card with a ban of its own: the
  // ban, told on a day of the rule's (the list +0x20)
  def(0x007fabf0, 7, 'u8', (R, t, p, club, q, out, x, rule, day) => {
    const m = R.m, E = R.sp;
    t = u32(t); q = u32(q); p = u32(p); club = u32(club); x = u32(x); rule = u32(rule); day = u32(day);
    const done = seh(R, E, 0x00a7d453);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'esi');
      const a = m.i8(u32(q + 0x1b)), b = m.i8(u32(q + 0x1c));
      m.w32(u32(E - 0x18), t);
      m.w8(u32(E + 0xc), Math.max(a, b));
      const r = regs(R, { ebx: rule, esi: t }), c = caller(R, u32(E - 0x24), r);
      const v = c.a(0x007f7ea0, t, m.u32(u32(E + 0xc)), rule);
      m.w8(u32(E + 0xc), v);
      if (v === 0) return 0;
      h('ac52');
      const D = u32(E - 0x14);
      save(R, u32(E - 0x24), 'edi');
      c.esp = u32(E - 0x28);
      c.A(0x007fccf0, rule, u32(E - 0x1c), u32(E + 0x18));
      r.edi = 0;
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x007f7f00, t, m.u32(u32(E - 0x1c)), D);
      if (day !== 0) { m.w16(u32(day + 6), m.u16(u32(D + 6))); m.w16(u32(day + 4), m.u16(u32(D + 4))); }
      const raw = c.A(NEW, null, 0x28);
      m.w32(u32(E + 0x1c), raw);
      m.w8(u32(E - 4), 1);
      const ban = r.esi = raw === 0 ? 0 : c.A(0x00782a40, raw);
      m.w8(u32(E - 4), 0);
      if (ban === 0) return 0;                                              // untested
      m.w8(u32(ban + 5), m.u8(u32(E + 0xc)));
      m.w8(u32(ban + 6), 0);
      m.w8(u32(ban + 0xa), 2);
      m.w16(u32(ban + 0xc), 1);
      m.w16(u32(ban + 0x16), m.u16(u32(D + 6)));
      save(R, u32(E - 0x28), 'ebp');
      c.esp = u32(E - 0x2c);
      m.w16(u32(ban + 0x14), m.u16(u32(D + 4)));
      m.w8(u32(ban + 0x24), 3);
      const raw2 = c.A(NEW, null, 0x3c);
      const rec = raw2 === 0 ? 0 : c.A(0x004c4640, raw2);
      if (rec === 0) return 0;                                              // untested
      r.ebp = rec; r.edi = club;
      c.A(0x007b2290, x, club, rec);
      const was = m.u32(u32(ban + 0x20));
      if (was !== 0) { h('ad60'); c.X(was, 0, 1); }                         // untested
      m.w32(u32(ban + 0x20), rec);
      r.ebp = x;
      const comp = c.x(m.u32(u32(x + 4)), 0x58) !== 0 ? m.u32(u32(club + 0x30)) : m.u32(u32(x + 4));
      m.w8(u32(ban + 4), m.u8(rule));
      const kind = m.u8(u32(rule + 0x1d));
      r.ebx = t;
      c.A(0x007f82f0, t, u32(ban + 0x18), kind, rule, comp, club);
      const n = c.A(NEW, null, 0x14);
      if (n === 0 || c.A(0x007faa90, n, m.u32(u32(vb(m, p, 4) + 8)), ban, club, D) === 0) return 0;   // untested
      c.A(0x007faad0, u32(t + 0x20), n, 0x007f8620);
      return 1;
    } finally { done(); }
  });

  // 007fb8a0's block 007fb905: his yellow cards of a match (E: 007fb8a0's
  // entry esp; the player p, his club, his count e under the rule, his line
  // q, the match x): the matches they cost him, a ban, the news of it
  function cards(R, E, t, p, club, e, q, x, rule) {
    const m = R.m, S = u32(E - 0x148), at0 = k => u32(S + k);
    [t, p, club, e, q, x, rule] = [t, p, club, e, q, x, rule].map(u32);
    save(R, u32(S + 8), 'ebx', 'edi');
    const r = regs(R, { ebp: q, esi: 0, edi: e });
    const c = caller(R, S, r);
    const state = v => m.w8(u32(E - 4), v);
    const kind = m.u8(u32(rule + 0x19)), n = m.u8(u32(q + 0x1a)), had = m.u8(u32(e + 6));
    let cost = 0;
    h('b905:' + kind);   // reached: 0
    if (kind === 0) cost = Math.imul(m.u8(u32(rule + 0x18)), n);
    else if (kind === 3) cost = m.u8(u32(q + 0x19)) === 0 ? 2 : 1;
    else if (kind === 1) for (let i = 0; i < n; i++) cost += i + had + 1 < 3 ? 1 : 2;
    else if (kind === 2) for (let i = 0; i < n; i++) cost += [1, 2, 4][i + had] || 8;
    else return;
    cost = i8(cost);
    if (r.ebx !== undefined) r.ebx = lo(r.ebx, cost);
    const first = m.u8(u32(q + 0x19)) === 0;
    const card = m.i8(u32(q + (first ? 0x1b : 0x1c)));
    m.w8(at0(0x13), card);
    m.w8(at0(0x18), first ? 1 : 0);
    m.w8(u32(e + 6), had + n);
    const D = at0(0x20);
    m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
    r.ebp = p; r.esi = club;
    state(1);
    c.A(0x007fabf0, t, p, club, q, at0(0x12), x, rule, D);
    if (cost === 0) { h('be5e'); return; }                                          // untested
    const MSG = at0(0x64);
    c.A(0x0064a680, MSG);
    state(2);
    const news = c.A(PART, null, m.u8(0x00d0d30e));
    m.w32(at0(0x1c), news);
    m.w8(at0(0x12), 0);
    c.esp = u32(S - 4);                                                     // (0x00420f60's argument not popped yet)
    const raw = c.A(NEW, null, 0x28);
    c.esp = S;
    m.w32(at0(0x28), raw);
    state(3);
    const ban = r.edi = raw === 0 ? 0 : c.A(0x00782a40, raw);
    state(2);
    const end = () => { state(1); c.A(0x0064a790, MSG); };
    if (ban === 0) return end();                                            // untested
    m.w8(u32(ban + 5), cost);
    m.w8(u32(ban + 6), 0);
    m.w8(u32(ban + 0xa), 2);
    m.w16(u32(ban + 0xc), m.u8(u32(q + 0x1a)));
    m.w16(u32(ban + 0x16), m.u16(0x00d54f9e));
    m.w16(u32(ban + 0x14), m.u16(0x00d54f9c));
    m.w8(u32(ban + 0x24), card > 0 ? 3 : 0);
    const raw2 = c.A(NEW, null, 0x3c);
    if (raw2 === 0) return end();                                           // untested
    const rec = r.ebx = c.A(0x004c4640, raw2);
    if (rec === 0) return end();                                            // untested
    c.A(0x007b2290, x, club, rec);
    const was = m.u32(u32(ban + 0x20));
    if (was !== 0) { h('bb08'); c.X(was, 0, 1); }                           // untested
    m.w32(u32(ban + 0x20), rec);
    r.ebx = x;
    let comp = m.u32(u32(x + 4));
    if (c.x(comp, 0x58) !== 0) { h('bb24'); comp = m.u32(u32(club + 0x30)); } else h('bb29');
    m.w8(u32(ban + 4), m.u8(rule));
    c.A(0x007f82f0, t, u32(ban + 0x18), m.u8(u32(rule + 0x1d)), rule, comp, club);
    c.A(0x007692b0, p, ban, at0(0x12));
    const place = m.u32(at0(0x18));
    const who = c.under([ban, 1, place, 2, club, D, 1], () => c.A(0x007ce5c0, vb(m, p, 4)));
    c.A(0x00558520, MSG, who, ban, 1, place, 2, club, D, 1);
    if (club !== 0) c.A(0x0064fd50, c.under([MSG, club, 0], () => c.A(0x00420f60, null)), MSG, club, 0);
    // 007fbbcd: his manager may have a word about a long ban for a card at a
    // club of a good name
    const spoken = () => {
      h('bbcd');                                                            // untested
      const boss = () => vb(m, c.A(0x00753030, team), 4), rnd = n => c.A(0x00982790, 0x00eee510, u32(n)), WORD = at0(0x2c);
      const mood = () => m.i8(u32(team + 0x110)), him = () => vb(m, p, 4);
      if (c.A(0x00753030, team) === 0 || c.a(0x00755950, team, 1) !== 0 || m.u8(at0(0x18)) === 0) return;
      const say = () => {
        if (mood() < -3 && rnd(i8(c.X(boss(), 0x170))) === 0) { h('bc2e'); return [him(), 1, 0xffffffff, m.u16(u32(ban + 8)), 0xffffffff]; }
        if (mood() < -3) {
          const b = boss(), v = mood();
          r.ebx = lo(r.ebx, v);
          if (i8(c.X(b, 0x170)) + v < 0xa) {
            r.ebx = c.A(0x00753030, team);
            const other = boss();
            r.ebx = vb(m, r.ebx, 4);
            const v1 = c.X(other, 0x174), w1 = lo16(v1, i8(v1));
            m.w32(at0(0x14), w1);
            const v2 = c.X(r.ebx, 0x170);
            if (rnd(i16(w1 + i8(v2))) === 0) { h('bcde'); return [him(), 3, 0xffffffff, 0xffffffff, 0xffffffff]; }
          }
        }
        if (mood() < 0 && i8(c.X(boss(), 0x170)) > 0xa && i8(c.X(boss(), 0x164)) > 0xa && rnd(0x14) === 0) { h('bd49'); return [him(), 2, 0xffffffff, 0xffffffff, 0xffffffff]; }
        if (i8(c.X(boss(), 0x170)) > 0xa && i8(c.X(boss(), 0x16c)) > 0xf && rnd(5) === 0) { h('bda9'); return [him(), 0, 0xffffffff, 0xffffffff, 0xffffffff]; }
        return null;
      };
      const words = say();
      if (words !== null) {
        c.A(0x005578d0, WORD, team, ...words);
        if (i16(c.X(p, 0xc)) > 0x1676) { h('bdd3'); c.A(0x00650040, m.u32(at0(0x1c)), WORD, club, 2); }
        else {
          r.ebx = club;
          const nation = m.u32(u32(club + 0x30));
          if (nation !== 0 && i16(c.A(0x00754570, team)) > 0xcb2 && i16(c.X(p, 0x10)) < 0x109a) { h('be16'); c.A(0x006501d0, m.u32(at0(0x1c)), WORD, nation, 2); }
          else { h('be2c'); c.A(0x0064fd50, m.u32(at0(0x1c)), WORD, club, 0); }
        }
      }
      if (m.u8(at0(0x12)) !== 0) { h('be45'); c.X(ban, 0, 1); }
    };
    const team = r.esi = c.A(0x0074d2e0, club);
    if (team === 0) return end();                                           // untested
    if (m.i8(u32(ban + 5)) > 2 && i16(c.A(0x00754570, team)) > 0x1482) spoken();
    h('be4d');
    end();
  }

  // 00782d00 (thiscall on what a ban is for; a file; ret 4): written out
  def(0x00782d00, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s });
    const c = caller(R, u32(E - 8), r);
    if (c.a(0x00974400, s, m.u8(u32(t + 4))) === 0) return 0;               // untested
    const kind = m.u8(u32(t + 4)), n = r.esi = m.u32(t);
    const its = f => (n === NONE ? 0 : c.A(f, CLUBS, n));
    if (kind === 1) { h('2d20'); return c.a(0x00738360, CLUBS, its(0x004064a0), s) !== 0 ? 1 : 0; }   // untested
    if (kind === 0xf) { h('2d5f'); return c.a(0x00457390, CLUBS, its(0x004064e0), s) !== 0 ? 1 : 0; }   // untested
    if (kind !== 0xa && kind !== 5 && kind !== 6) { h('2dd4'); return 1; }  // untested
    const x = its(0x00406520);
    if (m.u8(u32(s + 8)) === 0) { h('2da9'); return c.a(0x00414530, CLUBS, x, s) !== 0 ? 1 : 0; }
    h('2db7');                                                                      // untested
    return c.a(0x00974410, s, x !== 0 ? m.u32(u32(x + 8)) : NONE) !== 0 ? 1 : 0;
  });

  // 00775530 (vf +4 of a match's short name; a file; ret 4): written out
  def(0x00775530, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: s, edi: t }));
    const d = k => m.u32(u32(t + k));
    m.w8(u32(E - 4), (d(4) !== NONE ? 1 : 0) | (d(8) !== 0 ? 2 : 0) | (d(0xc) !== 0 ? 4 : 0) | (d(0x10) !== 0 ? 8 : 0));
    c.A(0x00974400, s, m.u32(u32(E - 4)));
    if (d(4) !== NONE) { h('5581'); c.A(0x00738360, CLUBS, listed(c, m, m.u32(0x00d54ee0), d(4)), s); }
    for (const k of [8, 0xc, 0x10]) {
      if (d(k) === 0) continue;
      h('55e2:' + k);   // untested
      if (m.u8(u32(s + 8)) === 0) c.A(0x00414530, CLUBS, d(k), s);          // untested
      else c.A(0x00974410, s, k === 8 ? m.i16(u32(d(k) + 8)) : m.u16(u32(d(k) + 8)));
    }
    return 1;
  });

  // 00783930 (vf +4 of a match in short; a file; ret 4): written out
  def(0x00783930, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    const d = k => m.u32(u32(t + k)), b = k => m.u8(u32(t + k));
    c.X(u32(t + 4), 0xc, s);
    c.A(0x00738360, CLUBS, d(0xc) === NONE ? 0 : listed(c, m, m.u32(0x00d54ee0), d(0xc)), s);
    c.X(u32(t + 0x14), 4, s);
    c.A(0x00974400, s, b(0x28));
    c.A(0x007388a0, CLUBS, d(0x2c), s, 0, 0);
    c.A(0x007388a0, CLUBS, d(0x30), s, 0, 0);
    c.A(0x00974400, s, b(0x34));
    c.A(0x00974400, s, b(0x35));
    c.A(0x00974440, s, d(0x38));
    return 1;
  });

  // 00557170 (vf +0x22 of the message of a ban; a file; ret 4): written out
  def(0x00557170, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    const d = k => m.u32(u32(t + k)), b = k => m.u8(u32(t + k));
    c.A(0x00576590, t, s);
    return c.a(0x0072c4d0, CLUBS, d(0x58), s, 0) !== 0
      && c.a(0x00974400, s, b(0x60)) !== 0
      && c.x(u32(t + 0x64), 0xc, s) !== 0
      && c.a(0x00782d00, u32(t + 0x6c), s) !== 0
      && c.x(u32(t + 0x74), 4, s) !== 0
      && c.a(0x00974400, s, b(0xb0)) !== 0
      && c.a(0x00974400, s, b(0xb1)) !== 0
      && c.a(0x007388a0, CLUBS, d(0x5c), s, 0, 0) !== 0
      && c.a(0x00974410, s, m.u16(u32(t + 0x62))) !== 0
      && c.x(u32(t + 0xb4), 0xc, s) !== 0
      && c.a(0x00974400, s, b(0xbc)) !== 0
      && c.a(0x0042f090, u32(t + 0xc0), s) !== 0 ? 1 : 0;
  });

  // ---- days a side's players are away on ----------------------------------------------

  // the entry of a date in a list of dates (+8 their number, a byte), or 0;
  // the counter is the byte at `at0`, its other bytes what is there
  const sameDay = (c, m, list, at0, date) => {
    m.w8(at0, 0);
    for (let i = 0; i < m.i8(u32(list + 8)); m.w8(at0, ++i)) {
      if (c.r.ebx !== undefined) c.r.ebx = lo(c.r.ebx, i);
      const e = c.X(list, 0x24, m.u32(at0));
      if (m.u16(u32(e + 6)) === m.u16(u32(date + 6)) && m.u16(u32(e + 4)) === m.u16(u32(date + 4))) return e;
    }
    if (c.r.ebx !== undefined) c.r.ebx = lo(c.r.ebx, Math.max(m.i8(u32(list + 8)), 0));
    return 0;
  };

  // 00756ed0 (thiscall on a club; a date, a number; ret 8): that many of its
  // players away on that day
  def(0x00756ed0, 2, 'none', (R, t, date, n) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x124);
    t = u32(t); date = u32(date);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: date, edi: t });
    const c = caller(R, u32(E - 0x14), r);
    if (m.i8(u32(L + 8)) > 0) r.ebp = L;
    const e = sameDay(c, m, L, u32(E - 4), date);
    if (e !== 0) { h('6f76'); m.w8(u32(e + 8), m.u8(u32(e + 8)) + n); return; }     // untested
    if (m.i8(u32(L + 8)) >= 0x64) { h('6f6e'); return; }                    // untested
    const p = c.A(NEW, null, 0xc);
    if (p === 0) return;                                                    // untested
    h('6f39');
    m.w32(p, DATE_VT);
    m.w16(u32(p + 6), m.u16(u32(date + 6)));
    m.w8(u32(p + 8), n);
    m.w16(u32(p + 4), m.u16(u32(date + 4)));
    c.X(L, 4, p);
  });

  // 0080be80 (thiscall on a stage; a date; ret 4): the entry of that day in
  // its list, made when there is none
  def(0x0080be80, 1, 'u32', (R, t, date) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x28);
    t = u32(t); date = u32(date);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const old = regs(R, {}), r = regs(R, { ebp: t, esi: date });
    const c = caller(R, u32(E - 0x14), r);
    if (m.i8(u32(L + 8)) > 0) r.edi = L;
    const e = sameDay(c, m, L, u32(E - 4), date);
    if (e !== 0) { h('bf09'); return lo16(e, m.u16(u32(e + 4))); }        // (ax: its day)
    const p = c.A(NEW, null, 8);
    if (p !== 0) { h('bedb'); m.w32(p, DATE_VT); m.w16(u32(p + 4), m.u16(u32(date + 4))); m.w16(u32(p + 6), m.u16(u32(date + 6))); }
    // (a jump to vf +4 of the list, with the stage's return address)
    return caller(R, u32(E + 8), old).X(L, 4, p);
  });

  // 0080d670 (thiscall on a stage; a side, its match or 0; ret 8): the
  // side's players by club (sorted), and how many of each club's are away on
  // the day of the match
  def(0x0080d670, 2, 'none', (R, t, side, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), ARR = u32(S + 0x18);
    side = u32(side); x = u32(x);
    const done = seh(R, E, 0x00a7dfe8);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
      const n = m.i16(u32(side + 0x64));
      const r = regs(R, { ebx: n & 0xffff, esi: side, edi: 0, ebp: x });
      const c = caller(R, S, r);
      const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k)), cnt = () => m.i16(u32(S + 0x20));
      m.w8(u32(S + 0x38), 0);
      w(0x1c, 0); m.w16(u32(S + 0x20), 0); w(0x14, n & 0xffff); w(0x18, 0x00c28910); m.w16(u32(S + 0x24), 0);
      m.w32(u32(E - 4), 0);
      w(0x10, 0);
      if (x !== 0 && c.x(m.u32(u32(x + 4)), 0x54) !== 0) { h('d6d9'); w(0x10, m.u32(u32(m.u32(u32(x + 4)) + 0x48))); }    // untested
      if (n > 0) r.ebx = u32(side + 0x5c);
      for (let i = r.ebp = 0; i < n; r.ebp = ++i) {
        const p = r.esi = c.X(u32(side + 0x5c), 0x24, i);
        if (c.x(vb(m, p, 4), 0x144) !== 0) { h('d750'); continue; }                 // untested
        const room = m.u16(u32(S + 0x24));
        if (m.u16(u32(S + 0x20)) === room) {
          m.w16(u32(S + 0x24), room + 1);
          w(0x1c, c.A(0x00401050, 0x00eecc70, d(0x1c), u32(i16(room + 1) * 4)));
        }
        m.w32(u32(d(0x1c) + 4 * cnt()), p);
        m.w16(u32(S + 0x20), cnt() + 1);
      }
      if (d(0x1c) !== 0 && cnt() >= 2) c.A(QSORT, null, d(0x1c), cnt(), 4, 0x007288e0);
      const all = cnt();
      r.ebx = d(0x20);
      if (all > 0) {
        w(0x14, all);
        let club = 0;
        for (let i = 0; i < all; i++) {
          r.esi = u32(i); r.ebp = u32(i + 1);
          r.edi = club;
          const p = c.X(ARR, 0x24, i);
          if (club === 0) { club = r.edi = c.X(vb(m, p, 4), 0x98); m.w8(u32(S + 0x38), 1); }
          else m.w8(u32(S + 0x38), m.u8(u32(S + 0x38)) + 1);
          if (i + 1 < all) {
            const q = c.X(ARR, 0x24, i + 1);
            if (q !== 0 && c.X(vb(m, q, 4), 0x98) === club) { h('d834'); continue; }    // untested
          }
          if (club === 0) { h('d834:none'); continue; }                     // untested
          const comp = d(0x10), its = comp === 0 ? 0 : m.u32(u32(club + 0x9c));
          if (its === 0 || m.u32(u32(its + 0x88)) === comp) { h('d81e'); c.A(0x00756ed0, club, u32(x + 0x24), d(0x38)); }
          else h('d832');                                                           // untested
          club = 0;
        }
      }
      w(0x18, 0x00c28910);
      if (d(0x1c) !== 0) { R.free(d(0x1c)); w(0x1c, 0); }
      m.w16(u32(S + 0x20), 0); m.w16(u32(S + 0x24), 0); w(0x18, 0x00ab5f4c);
    } finally { done(); }
  });

  // 0062b480 (thiscall; the matches of a round or 0, a competition or 0; ret
  // 8): for each manager's club, the players of its nation a side of these
  // matches has called up (only managers without one were found: the message
  // for them is not ported)
  def(0x0062b480, 2, 'none', (R, t, list, comp) => {
    const m = R.m, E = R.sp, S = u32(E - 0xf0);
    list = u32(list); comp = u32(comp);
    const done = seh(R, E, 0x00a689cc);
    try {
      save(R, u32(S + 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const old = R.regs || {};
      const r = regs(R, {});
      const c = caller(R, S, r);
      const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k)), b = (k, v) => m.w8(u32(S + k), v);
      const state = u32(E - 4), gb = k => m.u8(u32(S + k));
      const managers = r.ebx = c.A(PART, null, m.u8(0x00d0d30d));
      r.esi = 0; r.edi = 0; r.ebp = comp;
      w(0x7c, managers); w(0x38, 0);
      w(0x20, 0x00ab6028); w(0x24, 0); b(0x28, 0); m.w32(state, 0);
      w(0x14, 0x00aca3f8); w(0x18, 0); b(0x1c, 0);
      m.w8(state, 1);
      w(0x78, 0);
      if (list === 0 && comp === 0) { h('bc3d'); return; }                  // untested
      const n = m.i16(list !== 0 ? u32(list + 8) : u32(c.X(comp, 0x114) + 0x20));
      m.w16(u32(S + 0x48), n);
      w(0x44, 0);
      for (let i = 0; i < m.i16(u32(managers + 0x10)); w(0x44, ++i)) {
        r.ebx = managers; r.ebp = comp; r.esi = 0;
        const x = c.X(u32(managers + 8), 0x24, i);
        if (x === 0) continue;
        const man = c.A(0x007ce5c0, vb(m, x, 4));
        if (man === 0) continue;
        const team = c.X(man, 0x90);
        w(0x84, team);
        if (team === 0) { h('b580'); continue; }                                    // untested
        const own = c.A(0x0074d2e0, team);
        w(0x80, own);
        if (own === 0) continue;                                            // untested
        h('b59c');
        w(0x2c, 0x00bf5e5c); w(0x30, 0); b(0x34, 0);
        m.w8(state, 2);
        b(0x6c, 0);
        w(0x74, 0);
        for (let j = 0; j < n; w(0x74, ++j)) {
          r.ebx = u32(j); r.ebp = comp; r.esi = 0;
          let match = 0;
          if (list !== 0) { h('b5df'); match = r.edi = c.X(list, 0x24, j); w(0x38, match); }
          else { h('b5ef'); w(0x78, m.u32(c.X(u32(c.X(comp, 0x114) + 0x18), 0x24, j))); }   // untested
          b(0x11, 0);
          w(0x3c, u32(match + 0x10));
          for (let k = 0; k < 2; b(0x11, ++k), w(0x3c, u32(d(0x3c) + 8))) {
            if (match === 0 && k > 0) continue;
            const side = match !== 0 ? m.u32(d(0x3c)) : d(0x78);
            if (match !== 0 && m.u8(u32(side + 0x24)) !== 1) { h('baba'); continue; }    // untested
            r.ebp = side;
            w(0x4c, side);
            const last = c.A(0x009761a0, u32(side + 0xd0), 2);
            const y = m.u16(u32(last + 6)), now = m.u16(0x00d54f9e);
            if (y < now || (y === now && m.i16(u32(last + 4)) < m.i16(0x00d54f9c))) { h('baba:past'); continue; }    // untested
            h('b67d');
            // (never given back when nobody is found)
            const o = c.A(NEW, null, 0x24);
            if (o !== 0) {
              m.w32(u32(o + 8), 0x00ab6028); m.w32(u32(o + 0xc), 0); m.w8(u32(o + 0x10), 0);
              m.w32(u32(o + 0x14), 0x00aca3f8); m.w32(u32(o + 0x18), 0); m.w8(u32(o + 0x1c), 0);
              m.w32(o, 0); m.w32(u32(o + 4), 0); m.w8(u32(o + 0x20), 0);
            }
            w(0x40, o);
            w(0x5c, 0);
            const boss = () => c.A(0x0074f5b0, side, 1);
            if (boss() !== 0 && m.u32(u32(side + 0x20)) === 0) { h('b6d0'); w(0x5c, c.A(0x007ce5c0, vb(m, boss(), 4))); }   // untested
            for (const k of [0x24, 0x18]) if (d(k) !== 0) { h('b6f4'); c.A(FREE, null, d(k)); w(k, 0); }
            b(0x28, 0); b(0x1c, 0); b(0x12, 0); b(0x13, 0);
            for (let q = 0; q < m.i16(u32(side + 0x64)); b(0x13, ++q)) {
              r.ebx = u32(side + 0x5c);
              const p = r.esi = c.X(u32(side + 0x5c), 0x24, q);
              if (p === 0) continue;                                        // untested
              const who = r.edi = c.A(0x007ce5c0, vb(m, p, 4));
              if (who !== 0 && c.X(vb(m, p, 4), 0x98) === own) {
                h('b780');
                const n = i8(gb(0x28)), l = c.A(0x00401050, 0x00eecc70, d(0x24), u32((n + 1) * 4));
                w(0x24, l);
                m.w32(u32(l + 4 * n), who);
                b(0x28, n + 1);
              }
              r.edi = match;
            }
            if (comp === 0 && gb(0x28) !== 0) {
              // whom that side meets within a week, three at the most
              h('b7e6');
              const part = r.esi = c.A(PART, null, m.u8(0x00d0d30c)), FROM = u32(S + 0x50), TO = u32(S + 0x88);
              w(0x50, 0x00add61c);
              m.w8(state, 3);
              if (match === 0) no(0x0062b819);
              m.w16(u32(FROM + 6), m.u16(u32(match + 0x2a)));
              m.w16(u32(FROM + 4), m.u16(u32(match + 0x28)));
              m.w8(u32(FROM + 8), m.u8(u32(match + 0x2c)));
              c.A(0x00995c20, FROM, TO, 7);
              m.w8(state, 4);
              const a = [FROM, TO, 0, 0, side, 0, NONE, NONE];
              const met = c.A(0x007d9ec0, c.under(a, () => c.A(0x007ce5c0, m.u32(u32(part + 8)))), ...a);
              w(0x70, met);
              if (met !== 0) {
                h('b888');
                const at0 = u32(met + 0xc);
                m.w32(at0, m.u32(u32(met + 4)));
                r.esi = met;
                for (let p; gb(0x1c) !== 3 && (p = m.u32(at0)) !== 0;) {
                  const e = m.u32(p);
                  m.w32(at0, m.u32(u32(p + 4)));
                  if (e === 0) break;                                       // untested
                  let foe = r.ebp = m.u32(u32(e + 0x10)) === d(0x4c) ? m.u32(u32(e + 0x18)) : m.u32(u32(e + 0x10));
                  const of = m.u32(u32(e + 4));
                  if (of !== 0 && c.x(of, 0x58) !== 0) { h('b8cd'); b(0x12, 1); b(0x6c, 1); }
                  b(0x68, 0);
                  r.ebx = lo(r.ebx, 0);
                  for (let k = 0; k < i8(gb(0x1c)); b(0x68, ++k), r.ebx = lo(r.ebx, k)) if (c.X(u32(S + 0x14), 0x24, d(0x68)) === foe) { h('b8f9'); foe = r.ebp = 0; }
                  if (foe === 0) continue;
                  const n = i8(gb(0x1c)), was = r.edi = d(0x18), size = r.esi = u32((n + 1) * 4);
                  const l = c.A(0x00a3ff4c, null, was, size);
                  if (l === 0) no(0x0062b927);
                  r.esi = met;
                  w(0x18, l);
                  m.w32(u32(l + 4 * n), foe);
                  b(0x1c, n + 1);
                }
                c.A(0x004684b0, met);
                c.A(DELETE, null, met);
                r.ebp = side; r.edi = match;
              }
              w(0x88, DATE_VT); m.w8(state, 2); w(0x50, DATE_VT);
            }
            if (gb(0x28) !== 0) {
              h('b9a1');
              const n = i8(gb(0x28));
              if (d(0x24) !== 0 && n >= 2) c.A(QSORT, null, d(0x24), n, 4, 0x00722d90);
              r.edi = o;
              m.w32(u32(o + 4), d(0x5c)); m.w32(o, side);
              for (const [to, from, k, count] of [[8, 0x20, 0x64, 0x28], [0x14, 0x14, 0x60, 0x1c]]) {
                const l = r.esi = u32(o + to);
                c.X(l, 0x18, 1, 1);
                r.ebx = lo(r.ebx, 0);
                b(k, 0);
                for (let i = 0; i < i8(gb(count)); b(k, ++i), r.ebx = lo(r.ebx, i)) c.X(l, 4, m.u32(c.X(u32(S + from), 0x1c, d(k))));
              }
              m.w8(u32(o + 0x20), gb(0x12));
              r.ebx = o;
              const j = i8(gb(0x34)), old2 = r.edi = d(0x30), size = r.esi = u32((j + 1) * 4), l = c.A(0x00a3ff4c, null, old2, size);
              if (l === 0) no(0x0062ba88);
              r.edi = match;
              w(0x30, l);
              m.w32(u32(l + 4 * j), o);
              b(0x34, j + 1);
            }
            r.esi = 0;
          }
        }
        if (gb(0x34) !== 0) {
          // the news of it
          h('baf7');
          const part = r.esi = c.A(PART, null, m.u8(0x00d0d30e)), M = u32(S + 0x94);
          r.ebp = 0;
          if (part === 0) no(0x0062bc58);
          c.A(0x00627f30, M);
          r.ebx = d(0x84);
          m.w8(state, 5);
          c.A(0x00575cc0, M, d(0x84), u32(S + 0x2c), comp, d(0x6c));
          c.A(0x0064fd50, part, M, d(0x84), 0);
          for (const [k, count] of [[0x24, 0x28], [0x18, 0x1c], [0x30, 0x34]]) {
            if (d(k) !== 0) { c.A(FREE, null, d(k)); w(k, 0); }
            b(count, 0);
          }
          c.A(0x00627fa0, M);
          r.esi = 0;
        }
        m.w8(state, 1);
        w(0x2c, 0x00bf5e5c);
        if (d(0x30) !== 0) no(0x0062bbd2);
        b(0x34, 0);
      }
      w(0x14, 0x00aca3f8); b(0x1c, 0); w(0x20, 0x00ab6028);
      Object.assign(r, old);
    } finally { done(); }
  });

  // 007288e0 (qsort's comparator; the addresses of two players): by club
  def(0x007288e0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const b = vb(m, m.u32(u32(pb)), 4), a = vb(m, m.u32(u32(pa)), 4);
    const r = regs(R, { esi: b });
    const c = caller(R, u32(E - 8), r);
    const x = r.edi = c.X(a, 0x90);
    return u32(x - c.X(b, 0x90));
  });

  // 00422390 (thiscall on what a club thinks of its manager; a byte; ret 4):
  // what it does about it: 0 nothing, 1 to 4 (the parts marked are not seen in a recording)
  def(0x00422390, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0x18), 'edi');
    m.w32(u32(E - 0xc), 0);
    m.w8(u32(E - 0x17), 0);
    if (m.u32(t) === 0 || m.u8(u32(t + 0x33)) !== 0) { h('23b0'); return 0; }   // untested
    save(R, u32(E - 0x1c), 'esi');
    const r = regs(R, { edi: t });
    const c = caller(R, u32(E - 0x20), r);
    const man = r.esi = c.A(0x00753030, m.u32(t));
    if (man === 0) { h('23c5'); return 0; }                                 // untested
    if (m.u8(u32(t + 0x32)) !== 0) { h('23d6'); return 2; }                 // untested
    if (m.i16(u32(t + 8)) > 0x10b3) { h('23c5:high'); return 0; }
    if (i32(c.X(vb(m, man, 4), 0x1cc, 1)) < 0xb4) { h('23c5:new'); return 0; }      // untested
    // his standing with them is low: a throw of what he has left against his
    // place, his age and his own mind
    h('2405');
    save(R, u32(E - 0x20), 'ebx', 'ebp');
    c.esp = u32(E - 0x28);
    const by = vb(m, man, 4);
    const short = c.a(0x00421580, t, m.u32(t), by);
    r.ebx = lo(r.ebx, short);
    m.w8(u32(E - 0x15), short);
    const own = r.ebp = c.A(0x004027f0, m.u32(t));
    if (own === 0) { h('242b'); return 0; }                                 // untested
    m.w32(u32(E - 8), m.u32(u32(own + 0x88)));
    m.w8(u32(E - 0x18), short !== 0 ? 0xf : 0xa);
    const at_ = r.ebx = c.X(m.u32(t), 0x34);
    m.w32(u32(E - 0x10), at_);
    const comp = () => m.u32(u32(E - 0xc));
    if (at_ !== 0 && c.x(at_, 0x1c, 1) !== 0) {
      h('2469');                                                            // untested
      m.w32(u32(E - 0xc), at_);
      const best = c.a(0x007b5390, at_, own);
      m.w8(u32(E - 0x16), best);
      if (i8(c.a(0x007b5360, at_, own)) < i8(best)) { h('2489'); m.w8(u32(E - 0x17), 1); }   // untested
    }
    if (c.a(0x00421360, t) !== 0) {
      h('2497');                                                            // untested
      if (m.u32(u32(E - 8)) !== 0 || c.A(0x00982790, 0x00eee510, i32(m.i8(u32(E - 0x18)))) !== 0) { h('24b5'); m.w16(u32(t + 8), 0x10b3); return 0; }   // untested
    }
    const left = m.i16(u32(t + 8));
    const W = v => m.w32(u32(E - 0x14), v), w = () => m.i16(u32(E - 0x14));
    if (left > 0xdac) h('24d1');                                            // untested
    W(left > 0xdac ? 0xa : left <= 0xbb8 ? 0x1f4 : 0xc8);
    if (m.u8(u32(t + 0x34)) !== 0) { h('24fc'); W(w()); W(ftolAt(R, u32(c.esp), 0x00422514, w() * f64(m, 0x00ab6c28))); }   // untested
    if (m.u32(u32(E - 8)) !== 0) {
      h('2520');
      m.w32(u32(E - 8), w());
      W(ftolAt(R, u32(c.esp), 0x00422538, w() * f64(m, 0x00ab5ec8)));
    }
    // well known, or a good deal better than the club
    const known = () => i16(c.X(man, 8)) > 0x109a || (i16(c.X(man, 0xc)) > 0xcb2 && i16(c.X(man, 0xc)) + 0x2ee > m.i16(u32(own + 0x48)));
    if (m.u8(u32(E - 0x17)) !== 0) {
      h('2544');                                                            // untested
      m.w32(u32(E - 8), w());
      W(ftolAt(R, u32(c.esp), 0x0042255c, w() * f64(m, 0x00ab6c28)));
      if (known()) return 0;
    }
    const table = at_ !== 0 && comp() !== 0 ? c.X(comp(), 0x110, own) : 0;
    if (table !== 0) {
      // its place there against what it is worth
      h('25c8');                                                            // untested
      r.ebx = table;
      const F1 = u32(E - 4), F2 = u32(E - 0x10), f32 = a => new Float32Array(Uint32Array.of(m.u32(a)).buffer)[0];
      const put = (a, x) => m.w32(a, new Uint32Array(Float32Array.of(x).buffer)[0]);
      const y = c.A(0x007c3e50, table, own, 0);
      if (y !== 0) put(F1, C(R, u32(c.esp - 0xc), r, 0x007bd1c0, table, y, 3));
      const std = m.i16(u32(comp() + 0x60));
      if (std !== 0) {
        const x = m.i16(u32(own + 0x48)) / (std * 0x1f4);
        m.w32(u32(E - 8), std * 0x1f4);
        put(F2, x);
        if (x > f64(m, 0x00adb5c8)) m.w32(F2, 0x3fa00000);
        else if (f32(F2) < f64(m, 0x00ab6d28)) m.w32(F2, 0x3f400000);
      } else m.w32(F2, 0x3f733333);
      const v = c.a(0x00421850, t, m.u32(F1), m.u32(F2));
      if (v === 2 || v === 0) m.w32(F1, w());
      if (v === 2) {
        h('2661');                                                          // untested
        W(ftolAt(R, u32(c.esp), 0x00422679, w() * f64(m, 0x00ab5ec8)));
        if (m.i16(u32(t + 8)) > 0xbb8 && known()) return 0;
      } else if (v === 0) { h('26cd'); W(ftolAt(R, u32(c.esp), 0x004226e5, w() * f64(m, 0x00ab6d30))); }   // untested
    }
    if ((m.u8(u32(by + 0x10)) & 1) !== 0) {
      h('26f6');                                                            // untested
      m.w32(u32(E - 4), w());
      W(ftolAt(R, u32(c.esp), 0x0042270e, w() * f64(m, 0x00ab6c28)));
    }
    r.ebx = lo(r.ebx, short);
    if (short !== 0) {
      h('271a');
      m.w32(u32(E - 4), w());
      W(ftolAt(R, u32(c.esp), 0x00422732, w() * f64(m, 0x00ab5ec8)));
    }
    const n = w();
    if (n < 2) { h('273e'); return 0; }                                     // untested
    const rnd = v => i32(c.A(0x00982790, 0x00eee510, v));
    const place = r.edi = i32(m.i8(u32(E - 0x18)));
    r.ebp = n;
    if (rnd(place) > n) { h('275b'); return 4; }                            // untested
    if (comp() !== 0 && c.a(0x007b7230, comp(), 0x00d54f98) !== 0) {
      h('277d');                                                            // untested
      if (rnd(place + 1) === 0) return 1;
    }
    if (c.x(by, 0x140) === 0 && i8(c.x(by, 0x170)) < 0xf && i8(c.x(by, 0x168)) < 0xf) {
      h('27eb');
      if (rnd(i8(c.x(by, 0x170))) === 0 && rnd(4) === 0 && short === 0) {
        h('2825');                                                          // untested
        const v = r.esi = u32(i8(c.x(by, 0x170)));
        if (i32(v) < rnd(0x15)) return 3;
      }
    }
    if (rnd(place) >= 5) { h('2858'); return 0; }
    h('286c');
    const one = r.esi = rnd(n);
    if (rnd(0x14) >= one) return 0;
    h('288d');
    return 2;
  });

  const api = { PORTS: P, SPEC, HIT, cards };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayD22 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
