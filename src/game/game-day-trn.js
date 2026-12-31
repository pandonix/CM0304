// W2-TRN: what a contract offer is worth to a person (0078f8b0) and the
// transfer offers of the TRANSFER_MANAGER (006da2c0, 006db8b0, 006dc310
// and the functions they run), ported from cm0304.exe 4.1.5 by their
// disassembly (docs/game-day.md, W2-TRN).
//
//   0078f8b0  (thiscall on an offer; the person's contract object or 0, the
//             other offer, a dword or 0 the clauses that fall short are
//             marked in, a dword or 0 set to 0; ret 0x14) how much better
//             (+) or worse (-) the other offer is
//   006da2c0  (thiscall on the manager; a person, a club, the club's
//             shortlist entry of him, a fee or -1; ret 0x10) the club's
//             offer for a person: eax its index, -1 without one
//   006d6700  (thiscall; an offer object, a byte; ret 8) a new offer put
//             into the manager's list
//   006db8b0  (thiscall; an offer, a byte; ret 8) an offer's step of the day
//   006dc310  (thiscall; 0 or a pass, the time message; ret 8) the
//             manager's time message
//
// Conventions as in game-day-med.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// _ftol (00a40030) is inline; constants are read from .rdata by address.
// Branches the recorded calls do not take are marked untested and listed
// in the docs section (h(...) labels: the block's address).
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

  // the branches taken (labels; read by src/test/game-day-trn.test.js)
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

  const FREE = 0x00a3ff52, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, NOW = 0x00d54f9c, YEAR = 0x00d54f9e;
  const NEW = 0x009740c0, DELETE = 0x009740b0, PART = 0x009824d0;
  // an offer: +4 the person, +8 the club, +0x14 the fee, +0x18 the kind,
  // +0x1c its index, +0x20 its number, +0x24 its state
  const KIND = 0x2c, COUNT = 0x38, ITEM = 0x3c;           // its vtable slots

  // ---- 0078f8b0: another offer against this one ------------------------------

  // each field's part comes from the offer's own functions 0078cf60 ..
  // 0078f510 (game-day-ctr.js), given the other offer's value; a part
  // below the limit (a share of the wage, -100 .. -2500) sets its bit
  def(0x0078f8b0, 5, 'u32', (R, s, who, other, _, marks, out) => {
    const m = R.m, E = R.sp;
    s = u32(s); who = u32(who); other = u32(other);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    marks = u32(marks); out = u32(out);
    const TMP = u32(E + 4), B0 = u32(E + 0x14);
    if (marks !== 0) m.w32(marks, 0);
    if (out !== 0) m.w32(out, 0);
    const pay = i32(-m.i32(u32(s + 0x10)));
    m.w32(B0, pay);
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const r = regs(R, { ebx: 0, ebp: s });
    const c = caller(R, E - 0x14, r);
    const raw = withRegs(R, r, () => ftolAt(R, E - 0x14, 0x0078f8e5, pay * f32(m, 0x00adc664)));
    m.w32(u32(E - 4), raw);
    const lim = raw < -2500 ? -2500 : raw > -100 ? -100 : raw;
    r.edi = u32(lim);
    const p = who !== 0 ? vb(m, who, 4) : 0;
    if (p !== 0) {
      h('f91a');
      r.esi = p;
      m.w32(0x00d5512c, c.A(0x00722030, p));
      m.w32(0x00d55130, c.A(0x00722050, p));
      const all = m.u32(m.u32(0x00d54efc));
      m.w32(0x00d55140, 0);
      w64(m, 0x00d55138, m.i32(u32(p + 8)) / m.i32(u32(all + 8)));
    } else {
      h('f94d');                                                        // untested
      m.w32(0x00d5512c, 0);
      m.w32(0x00d55130, 0);
    }
    r.esi = other;
    m.w32(0x00d55144, 0);
    let sum = 0;
    const add = (v, bit) => {
      v = i32(v);
      sum = i32(sum + v);
      r.ebx = u32(sum);
      if (v < lim && bit !== 0 && marks !== 0) m.w32(marks, m.u32(marks) | bit);
      return v;
    };
    const val = slot => { m.w32(TMP, c.X(other, slot)); return TMP; };
    const byte = (a, slot) => { m.w8(a, c.x(other, slot)); return a; };
    const WAGE = u32(other + 0x10);
    add(c.A(0x0078cf60, s, byte(B0, 0x18)), 1);
    if (WAGE !== 0) add(m.i32(WAGE) - m.i32(u32(s + 0x10)), 2);
    else { h('f999'); m.w32(u32(s + 0x10), m.u32(0x00d55128)); add(0, 2); }   // untested
    add(c.A(0x0078d0c0, s, u32(other + 0x25)), 4);
    add(c.A(0x0078df70, s, byte(B0, 0x24), 0), 8);
    add(c.A(0x0078d2a0, s, val(0x2c)), 0x10);
    add(c.A(0x0078d460, s, val(0x30)), 0x20);
    add(c.A(0x0078d5a0, s, val(0x34)), 0x40);
    add(c.A(0x0078d700, s, val(0x38)), 0x80);
    add(c.A(0x0078d7f0, s, val(0x3c), u32(other + 0x14), u32(other + 0x1c)), 0x100);
    add(c.A(0x0078e6e0, s, byte(TMP, 0x14), WAGE), 0x200);
    // the clauses (vf 0x4c: the clause of a kind, or 0)
    const cl = k => c.X(other, 0x4c, k);
    const k0 = cl(0);
    m.w32(TMP, k0);
    add(c.A(0x0078eee0, s, 1, k0, 0), k0 === 0 ? 0x400 : 0);
    add(c.A(0x0078eb30, s, 1, cl(1)), 0x800);
    add(c.A(0x0078ed50, s, 1, cl(2)), 0x1000);
    const under = (k, addr) => {
      const x = c.under([WAGE, B0], () => cl(k));
      return add(c.A(addr, s, 1, x, WAGE, B0), 0);
    };
    if (under(3, 0x0078f060) < lim) {
      if (cl(3) === 0 && marks !== 0) { h('fbb6'); m.w32(marks, m.u32(marks) | 0x10000); }
    }
    if (under(4, 0x0078f300) < lim && marks !== 0) { h('fbe6'); m.w32(marks, m.u32(marks) | 0x20000); }
    if (under(5, 0x0078f510) < lim && marks !== 0) { h('fc18'); m.w32(marks, m.u32(marks) | 0x40000); }
    if (marks !== 0 && m.u32(marks) === 0) { h('fc27'); m.w32(marks, 2); }
    if (sum < 0 && sum > raw) { h('fc37'); return 0; }
    return u32(sum);
  });

  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  // is the date at a (its day +4, year +6) before (-1), at (0) or after
  // (1) the day (d, y)
  const cmpDay = (m, a, d, y) => {
    const yy = m.u16(u32(a + 6));
    if (yy !== y) return yy < y ? -1 : 1;
    return Math.sign(m.i16(u32(a + 4)) - i16(d));
  };
  // a date's day and year copied (not its table)
  const copyDay = (m, to, from) => { m.w16(u32(to + 6), m.u16(u32(from + 6))); m.w16(u32(to + 4), m.u16(u32(from + 4))); };

  // ---- lists -----------------------------------------------------------------

  // 004959b0 (vf 0xc of a pointer array: +4 the data, +8 the length, +0xc
  // the room; ret 0xc): entry i set; past the end the room grown by 100s,
  // what is between cleared
  def(0x004959b0, 3, 'u32', (R, a, v, i) => {
    const m = R.m, E = R.sp;
    a = u32(a); i = i32(i);
    save(R, E, 'ebx', 'esi');
    const data = m.u32(u32(a + 4));
    if (i < m.i32(u32(a + 8))) { m.w32(u32(data + 4 * i), v); return data; }
    h('59cc');                                                          // untested
    const room = m.i32(u32(a + 0xc));
    if (i >= room) {
      let n = room;
      do n = i32(n + 100); while (i >= n);
      save(R, E - 8, 'edi', 'ebp');
      m.w32(u32(a + 0xc), n);
      const p = C(R, E - 0x1c, { ebx: u32(i), esi: a, edi: u32(n) }, 0x00401050, 0x00eecc70, data, u32(4 * n));
      m.w32(u32(a + 4), p);
      for (let k = m.i32(u32(a + 8)); k !== n; k++) m.w32(u32(p + 4 * k), 0);
    }
    const p = m.u32(u32(a + 4));
    m.w32(u32(p + 4 * i), v);
    m.w32(u32(a + 8), i + 1);
    return p;
  });

  // the first entry not below the key: the C library's bsearch, then back
  // over the entries that are equal (0 when none is). 00436850 has a dword
  // count at +8, 00616a90 a word
  function lower(addr, count) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 2, 'u32', (R, a, key, cmp) => {
      const m = R.m, E = R.sp;
      a = u32(a); key = u32(key); cmp = u32(cmp);
      save(R, E, 'edi');
      const r = regs(R, { edi: a });
      const data = () => m.u32(u32(a + 4));
      r.eax = data();
      if (r.eax === 0) { h(id + ':none'); return 0; }                   // untested
      save(R, E - 4, 'ebx', 'ebp', 'esi');
      r.ebx = cmp; r.ebp = key;
      const c = caller(R, E - 0x10, r);
      let p = r.esi = c.A(0x00a400a6, null, key, data(), count(m, a), 4, cmp);
      if (p === 0) { h(id + ':no'); return 0; }
      h(id + ':found');
      while (p > data()) {
        p = r.esi = u32(p - 4);
        if (c.A(cmp, null, key, p) !== 0) { p = u32(p + 4); break; }
      }
      return p;
    });
  }
  lower(0x00436850, (m, a) => m.u32(u32(a + 8)));
  lower(0x00616a90, (m, a) => u32(m.i16(u32(a + 8))));

  // a node taken off a linked list (+4 the first, +8 the last, +0xc the
  // cursor; a node: what it holds, the next, the one before)
  function unlink(m, t, n) {
    const next = m.u32(u32(n + 4)), prev = m.u32(u32(n + 8));
    if (n === m.u32(u32(t + 4))) m.w32(u32(t + 4), next); else m.w32(u32(prev + 4), next);
    if (n === m.u32(u32(t + 8))) m.w32(u32(t + 8), prev); else m.w32(u32(m.u32(u32(n + 4)) + 8), prev);
  }
  const cursorOff = (m, t, n) => {
    const x = m.u32(u32(t + 0xc));
    if (n === x) m.w32(u32(t + 0xc), m.u32(u32(x + 4)));
  };
  // 006c95e0 (a word count at +0) / 006c9730 (a byte): the node whose
  // object starts with the dword at `key` taken off and freed with it
  function dropNode(addr, n, dec) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 1, 'u32', (R, t, key) => {
      const m = R.m, E = R.sp;
      t = u32(t); key = u32(key);
      const first = m.u32(u32(t + 4));
      if (n === 3) save(R, E, 'ebx', 'esi', 'edi'); else save(R, E, 'esi', 'edi');
      let p = first;
      while (p !== 0 && m.u32(m.u32(p)) !== m.u32(key)) p = m.u32(u32(p + 4));
      if (p === 0) { h(id + ':none'); return lo(first, 0); }            // untested
      h(id + ':off');
      unlink(m, t, p);
      dec(m, t);
      cursorOff(m, t, p);
      const r = regs(R, { esi: p, edi: m.u32(m.u32(p)) });
      if (n === 3) r.ebx = lo(regs(R, {}).ebx || 0, m.u8(t));
      const c = caller(R, E - 4 * n, r);
      const o = m.u32(p);
      c.A(DELETE, null, o);
      return lo(c.under([o], () => c.A(DELETE, null, p)), 1);
    });
  }
  dropNode(0x006c95e0, 2, (m, t) => m.w16(t, m.u16(t) - 1));
  dropNode(0x006c9730, 3, (m, t) => m.w8(t, m.u8(t) - 1));
  // 00726dd0 (vf 0x104, thiscall on a person's base): an offer's index off
  // the person's list
  def(0x00726dd0, 1, 'u32', (R, p) => C(R, R.sp - 8, null, 0x006c9730, u32(p - 0x30), u32(R.sp + 4)));

  // 0078fc80 (thiscall on an item of 00401b60's kind): its object deleted
  def(0x0078fc80, 0, 'u32', (R, o) => {
    const m = R.m;
    m.w32(u32(o), 0x00c1b894);
    const x = m.u32(u32(o + 4));
    if (x === 0) { h('fc93'); return eaxIn(R); }                        // untested
    return u32(V(R, R.sp - 8, { eax: m.u32(x) }, x, 0, 1));
  });
  // 005db860 (thiscall on a list with a byte count): the node whose object
  // equals the eight dwords at `key`, taken off and freed
  def(0x005db860, 1, 'u32', (R, t, key) => {
    const m = R.m, E = R.sp;
    t = u32(t); key = u32(key);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    let p = m.u32(u32(t + 4));
    const same = o => { for (let k = 0; k < 32; k += 4) if (m.u32(u32(o + k)) !== m.u32(u32(key + k))) return false; return true; };
    while (p !== 0 && !same(m.u32(p))) p = m.u32(u32(p + 4));
    if (p === 0) { h('b887'); return lo(t, 0); }                        // untested
    unlink(m, t, p);
    m.w8(t, m.u8(t) - 1);
    cursorOff(m, t, p);
    const o = m.u32(p);
    const r = regs(R, { ebx: p, ebp: 0, esi: o, edi: u32(key + 32), eax: t });
    const c = caller(R, E - 0x10, r);
    if (o !== 0) { h('b8cb'); c.A(0x0078fc80, o); c.A(DELETE, null, o); }
    return lo(c.A(DELETE, null, p), 1);
  });

  // ---- 006dc310: the time message --------------------------------------------

  const DUE = 0x43c;                                     // the manager's list of the offers due today
  // 006dc310 (thiscall on the manager; 0 the time message, 1 another; the
  // message; ret 8). The slot E+4 takes the time (minutes of the day).
  def(0x006dc310, 2, 'u32', (R, t, kind, msg) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 4, 'ebx', 'edi');
    const FLAG = u32(E - 4), TIME = u32(E + 4), due = u32(t + DUE), AT = u32(t + 0x44c), N = u32(t + 0x444);
    m.w32(FLAG, 0);
    const r = regs(R, { ebx: 0, edi: t, eax: u32(kind) });
    const c = caller(R, E - 0xc, r);
    if (u32(kind) !== 0) {                                              // untested
      h('c515');
      if (u32(kind) === 1 && (c.A(0x00741360, 0x00d54ec8, u32(E + 8), m.u32(u32(E + 8))) & 0xff) !== 0) {
        const o = r.eax = m.u32(u32(E + 8));
        if ((m.u32(u32(o + 0x10)) >>> 2) & 1) c.A(0x006ca5b0, t, o);
      }
      return r.eax;
    }
    c.A(PART, null, m.u8(0x00d0d309));
    c.A(0x009741b0, u32(msg), TIME);
    const time = () => m.u16(TIME);
    if (time() === 0 && (m.u16(u32(t + 0x43a)) !== m.u16(YEAR) || m.u16(u32(t + 0x438)) !== m.u16(NOW))) { h('c36c'); c.A(0x006c8bd0, t); }
    save(R, E - 0xc, 'esi');
    c.esp = E - 0x10;
    if (m.i32(AT) < m.i32(N)) {
      save(R, E - 0x10, 'ebp');
      const ebp0 = r.ebp;
      r.ebp = due;
      c.esp = E - 0x14;
      do {
        const o = r.esi = c.X(due, 0x24, m.u32(AT));
        // an offer without a date (day 0 of 1900) or done just now is passed over
        let skip = true;
        if (o !== 0 && o !== r.ebx) {
          m.w32(FLAG, m.u32(FLAG) | 1);
          skip = m.u16(u32(o + 0x36)) === 0x76c && m.u16(u32(o + 0x34)) === 0;
        }
        if (m.u32(FLAG) & 1) m.w32(FLAG, m.u32(FLAG) & ~1);
        if (!skip) {
          const d = cmpDay(m, u32(o + 0x30), m.u16(NOW), m.u16(YEAR));
          if (d > 0 || (d === 0 && m.i8(u32(o + 0x38)) >= m.i8(0x00d54fa0))) { h('c445'); break; }
          h('c40d');
          c.A(0x006db8b0, t, o, 1);
          const i = m.u32(AT);
          r.ebx = o;
          c.X(due, 0xc, 0, i, 1);
        } else h('c42c');
        m.w32(AT, m.u32(AT) + 1);
      } while (m.i32(AT) < m.i32(N));
      r.ebp = ebp0;
      c.esp = E - 0x10;
    }
    c.A(0x006dc250, t, m.u32(TIME));
    if (time() === 0x384) {
      h('c45b');
      c.A(0x006d53e0, t);
      c.A(0x006da090, t, 1);
      c.A(0x006da090, t, 0);
      c.A(0x006d9f40, t);
      if (i16(c.A(0x00976110, DATE)) === 1) { h('c48b'); c.A(0x006ca480, t); }   // untested
    }
    const n = () => m.i8(u32(t + 0x46c));
    r.eax = lo(r.eax, n());
    if (n() !== 0 && time() === 0x640) {                                // untested
      h('c4a5');
      const l = r.ebx = u32(t + 0x464);
      for (let i = 0; i < n(); i++) { r.esi = i; c.A(0x006cecf0, t, c.X(l, 0x24, i)); }
      c.X(l, 0x18, 1, 1);
    }
    r.esi = R.regs ? R.regs.esi : undefined;
    c.esp = E - 0xc;
    if (time() === 0) {
      h('c4eb');
      c.A(0x006d2790, t, 0, 0);
      if (time() === 0 && m.u16(NOW) === 0) { h('c508'); c.A(0x006ca5f0, t); }   // untested
    }
    return r.eax;
  });

  // 006dc250 (thiscall; the time, a word): the entries of the list +0x454
  // (a time, a day, a year) due now, taken off
  def(0x006dc250, 1, 'u32', (R, t, time) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 4, 'ebx', 'ebp');
    m.w32(u32(E - 4), t);
    const n = () => m.u16(u32(t + 0x45c));
    let i = (n() - 1) & 0xffff;
    const r = regs(R, { ebx: i, ebp: 0 });
    if (i16(i) < 0) return r.eax;
    save(R, E - 0xc, 'edi', 'esi');
    const l = r.edi = u32(t + 0x454);
    const c = caller(R, E - 0x14, r);
    let done = 0;
    for (; i16(i) >= 0; i = (i - 1) & 0xffff) {
      r.ebx = i;
      const e = r.esi = c.X(l, 0x24, i);
      if (m.u16(e) !== (time & 0xffff) || m.u16(u32(e + 2)) !== m.u16(NOW) || m.u16(u32(e + 4)) !== m.u16(YEAR)) continue;
      h('c2a3');                                                        // untested
      c.A(0x006dbf70, t, e);
      m.w16(u32(e + 4), 0x76c);
      r.ebp = ++done;
    }
    for (let k = done; i16(done) > 0 && k > 0; k--) {                   // untested
      r.ebx = k;
      for (let j = (n() - 1) & 0xffff; i16(j) >= 0; j = (j - 1) & 0xffff) {
        r.esi = j;
        if (m.u16(u32(c.X(l, 0x24, j) + 4)) === 0x76c) { h('c2ee'); c.X(l, 0x10, j, 1, 1); break; }
      }
    }
    return r.eax;
  });

  // 006d53e0 (thiscall): the entries of the list +0x38 (sorted by date)
  // whose date is here. Its frame is aligned to 8 bytes (A).
  def(0x006d53e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp');
    const A = u32((E - 4) & ~7);
    const done = seh(R, A, 0x00a6d8eb);
    try {
      const S = u32(A - 0xb8);
      save(R, A - 0xa8, 'ebx');
      m.w32(u32(A - 0xb0), u32(E - 4));
      save(R, A - 0xb0, 'esi', 'edi');
      m.w32(u32(S + 0x14), 0);
      m.w8(u32(S + 0x1c), 0);
      m.w8(u32(S + 0x1d), 0);
      m.w32(u32(S + 0x20), 0);
      const r = regs(R, { esi: 0, edi: t, ebp: u32(E - 4) });
      const c = caller(R, S, r);
      const n = () => m.i32(u32(t + 0x40));
      if (m.u8(u32(t + 0x48)) !== 0) {
        h('5422');                                                      // untested
        const p = m.u32(u32(t + 0x3c));
        if (p !== 0 && n() >= 2) c.A(0x00a4010e, null, p, n(), 4, 0x007b5760);
        m.w8(u32(t + 0x48), 0);
      }
      m.w32(u32(S + 0x24), 0);
      r.eax = 0;
      if (n() > 0) {
        h('5457');
        const l = r.ebx = u32(t + 0x38);
        const OUT = u32(S + 0x18), B2 = u32(S + 0x1c), MSG = u32(S + 0x28), at_ = u32(S + 0x14);
        for (let i = 0; i < n(); m.w32(u32(S + 0x24), ++i)) {
          const e = c.X(l, 0x24, i);
          // the entries from here on are later than today
          if (cmpDay(m, e, m.u16(NOW), m.u16(YEAR)) > 0) break;
          h('5494');
          m.w32(at_, m.u32(at_) + 1);
          const id = m.i32(u32(e + 8));
          if (id < 0 || id >= m.i32(u32(t + 0x10))) continue;            // untested
          const o = r.esi = c.X(u32(t + 8), 0x24, id);
          if (o === 0 || m.u8(u32(o + 0x24)) !== 0x13) { h('54c9'); continue; }
          h('54cf');                                                    // untested
          const st = m.u8(u32(o + 0x3e));
          if (st === 4 || st === 0x20) m.w8(u32(o + 0x3e), 1);
          const from = r.ebp = c.A(0x00719ff0, o), club = m.u32(u32(o + 8));
          const barred = cl => {
            if (c.a(0x006c63a0, t, o, cl, OUT, B2) === 0) return false;
            c.A(0x006d13f0, t, o, cl, m.u32(OUT), B2, 1);
            return true;
          };
          if (barred(club) || (from !== 0 && barred(from))) continue;
          if (c.a(0x007225c0, null, m.u8(u32(o + 0x18))) === 0) {
            c.A(0x0064c250, MSG);
            m.w32(u32(A - 4), 0);
            c.A(0x00587cd0, MSG, o);
            c.A(0x006c1d20, t, o, MSG, 0);
            m.w32(u32(A - 4), 0xffffffff);
            c.A(0x0064c2e0, MSG);
          }
          c.A(0x006cabb0, t, o, 0xa, 0);
          c.A(0x006d4ab0, t, o);
        }
        r.eax = m.u32(at_);
        if (i32(r.eax) > 0) { h('55d3'); c.X(l, 0x14, 0, u32(m.u32(at_) - 1), 1); }
      } else h('55e0');                                                 // untested
      return r.eax;
    } finally {
      done();
    }
  });

  // 006da090 (thiscall; a flag; ret 4): the entries of the array +0x490
  // for a date (yesterday or today; then a year later) gone through. Their
  // first entries are searched for with a key at E-0x2c, whose address is
  // at E-0x34.
  def(0x006da090, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6de28);
    try {
      save(R, E - 0x38, 'ebx', 'ebp', 'esi', 'edi');
      const KEY = u32(E - 0x34), D = u32(E - 0x24), arr = u32(t + 0x490);
      m.w32(u32(E - 0x30), t);
      m.w32(D, DATE_VT);
      m.w32(u32(E - 0x10), 0);
      m.w32(u32(E - 0x14), 0);
      m.w8(u32(E - 0x18), 0);
      m.w32(KEY, u32(E - 0x2c));
      m.w32(u32(E - 4), 0);
      m.w8(u32(E - 0x35), 0);
      m.w16(u32(D + 6), m.u16(YEAR));
      m.w16(u32(D + 4), m.u16(NOW));
      const r = regs(R, { ebx: 0, ebp: t, eax: u32(E - 0x2c) });
      const c = caller(R, E - 0x48, r);
      const back = () => copyDay(m, D, c.A(0x009762d0, D, 1));
      if ((flag & 0xff) === 0) { h('a0f6'); back(); } else h('a113');
      r.ebp = arr;
      // from the entry p on, those of the same day as the key: with the flag
      // told (006d8590), else taken out (the first time) or marked (+0x14)
      const GONE = u32(E - 0x35), day = u32(m.u32(KEY) + 0xc);
      const from = (p, again) => {
        for (;;) {
          h(again ? 'a200' : 'a130');
          const e = m.u32(p);
          r.esi = p;
          if ((flag & 0xff) !== 0) c.A(0x006d8590, t, e, again);           // untested
          else if (again) m.w8(u32(e + 0x14), 0);
          else { m.w32(e, 0xffffffff); m.w8(GONE, 1); }
          p = r.esi = u32(p + 4);
          r.eax = m.u32(u32(arr + 8));
          if (p > u32(m.u32(u32(arr + 4)) + 4 * r.eax - 4)) return;
          const q = r.eax = m.u32(p), y = m.u16(u32(q + 0xe)), a = m.i16(day), b = m.i16(u32(q + 0xc));
          r.edi = lo16(r.edi || 0, y);
          if (m.u16(u32(day + 2)) !== y || a < b) return;
          r.eax = lo(q, a > b ? 1 : 0);
          if (a > b) return;
        }
      };
      const first = c.A(0x00436850, arr, KEY, 0x006c3130);
      if (first !== 0) from(first, 0);
      r.esi = 0;
      copyDay(m, D, c.A(0x009761a0, D, 0x16c));
      if ((flag & 0xff) === 0) back();
      const later = c.A(0x00436850, arr, KEY, 0x006c3130);
      if (later !== 0) from(later, 1);
      if (m.u8(GONE) !== 0) {
        h('a274');
        for (let i = m.i32(u32(t + 0x498)) - 1; i > -1; i--) {
          r.esi = u32(i);
          if (m.u32(m.u32(c.X(arr, 0x20, i))) === 0xffffffff) c.X(arr, 0x10, i, 1, 1);
        }
      }
      return r.eax;
    } finally {
      done();
    }
  });

  // 006d9f40 (thiscall): from 2005 on, the entries of a list for today
  def(0x006d9f40, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a6de08);
    try {
      save(R, E - 0x28, 'ebp');
      const D = u32(E - 0x20), y = m.u16(YEAR);
      m.w32(D, DATE_VT);
      m.w32(u32(E - 0x28), D);
      m.w32(u32(E - 4), 0);
      m.w16(u32(D + 6), y);
      m.w16(u32(D + 4), m.u16(NOW));
      if (y >= 0x7d5) {
        // the entries from today's first one on (a binary search in +0x4c)
        const r = regs(R, { ebp: t }), c = caller(R, E - 0x2c, r);
        save(R, E - 0x2c, 'edi');
        c.esp = E - 0x30;
        let p = r.edi = c.A(0x00616a90, u32(t + 0x4c), u32(E - 0x28), 0x006c2b50);
        if (p === 0) { h('9fab'); return 0; }                           // untested
        h('9fb1');
        save(R, E - 0x30, 'ebx', 'esi');
        c.esp = E - 0x38;
        r.ebx = D;
        for (;;) {
          const e = r.esi = m.u32(p), x = m.u32(u32(e + 0xc)), k = m.u8(u32(e + 8));
          if (x !== 0 && m.u8(u32(x + 0x14)) !== 0 && (k === 2 || k === 3)) no(0x006d9fd4);
          const n = m.i16(u32(t + 0x54));
          p = r.edi = u32(p + 4);
          if (p > u32(m.u32(u32(t + 0x50)) + 4 * n - 4)) { h('a036'); return u32(n); }
          const q = m.u32(p);
          if (q === 0) { h('a044'); return 0; }                         // untested
          const a = m.u16(u32(D + 6)), b = m.u16(u32(q + 6));
          r.esi = lo16(r.esi, b);
          if (a < b) { h('a051'); return q; }                           // untested
          if (a === b && m.i16(u32(D + 4)) < m.i16(u32(q + 4))) { h('a062'); return q; }
          if (a > b) { h('a067'); return q; }                           // untested
          if (m.i16(u32(D + 4)) > m.i16(u32(q + 4))) { h('a076'); return lo(q, 1); }   // untested
          h('a076:same');                                               // untested
        }
      }
      return lo16(D, y);
    } finally {
      done();
    }
  });

  // ---- the lists by day ------------------------------------------------------

  // The three comparators of the searches and sorts (cdecl; the addresses
  // of two entries). 006c2b50: two dates (objects), 0 last
  def(0x006c2b50, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, sp = R.sp - 0x10;
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, R.sp, 'esi', 'edi');
    if (a === 0) { h('2b62'); return b !== 0 ? 1 : 0; }                 // untested
    if (b === 0 || (C(R, sp, null, 0x00461390, a, b) & 0xff) !== 0) return 0xffffffff;
    return (C(R, sp, null, 0x00420d80, a, b) & 0xff) !== 0 ? 1 : 0;
  });
  // 006c3130: two entries by the date at +8
  def(0x006c3130, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, R.sp, 'esi');
    return u32(cmpDay(m, u32(a + 8), m.u16(u32(b + 0xc)), m.u16(u32(b + 0xe))));
  });
  // 006c2650: two offers by the date and time at +0x30, then by address
  def(0x006c2650, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, E, 'ebp', 'esi');
    if (a === 0) { h('2662'); return b !== 0 ? 0xffffffff : 0; }        // untested
    if (b === 0) { h('266f'); return 1; }                               // untested
    save(R, E - 8, 'ebx', 'edi');
    if ((C(R, E - 0x18, null, 0x00435070, u32(a + 0x30), u32(b + 0x30)) & 0xff) !== 0) return 0xffffffff;
    if ((C(R, E - 0x18, null, 0x00435020, u32(a + 0x30), u32(b + 0x30)) & 0xff) !== 0) return 1;
    return u32(a - b);
  });

  // 006c8bd0 (thiscall): the list of the day's offers made: from the list
  // of the next of the manager's sixty days (+0x70 + 16 i, i the byte
  // +0x430), sorted by their dates
  def(0x006c8bd0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const day = u32(t + 0x430), due = u32(t + DUE);
    let k = (m.u8(day) + 1) & 0xff;
    if (i8(k) >= 0x3c) { h('8beb'); k = 0; }                            // untested
    m.w8(day, k);
    m.w16(u32(t + 0x43a), m.u16(YEAR));
    m.w16(u32(t + 0x438), m.u16(NOW));
    const r = regs(R, { ebx: 0, ebp: due, esi: t });
    const c = caller(R, E - 0x10, r);
    c.X(due, 0x18, 1, 1);
    const l = r.edi = u32(t + ((i8(k) + 7) << 4)), CUR = u32(l + 0xc);
    m.w32(CUR, m.u32(u32(l + 4)));
    for (;;) {
      const n = m.u32(CUR);
      if (n === 0) break;
      const x = m.u32(n);
      m.w32(CUR, m.u32(u32(n + 4)));
      if (x === 0) { h('8c49'); break; }                                // untested
      const id = m.u32(x);
      if (i32(id) >= m.i32(u32(t + 0x10))) { h('8c50'); continue; }     // untested
      const o = c.X(u32(t + 8), 0x24, id);
      if (o !== 0) c.X(due, 4, o); else h('8c5e');
    }
    const p = r.eax = m.u32(u32(due + 4)), n = m.i32(u32(due + 8));
    if (p !== 0 && n >= 2) {
      h('8c7b');
      r.ebp = u32(n);
      const o = caller(R, E - 0xc, r);
      o.A(0x00a4010e, null, p, n, 4, 0x006c2650);
      m.w32(u32(E - 0x20), 0x006c8c89);       // read later: 006d2790's message, its byte +0x1d
    } else h('8c8c');
    m.w32(u32(t + 0x44c), 0);
    return r.eax;
  });

  // 0064f990 (thiscall on the news sender; a message, a nation, the lowest
  // and highest division or 0xff, a flag; ret 0x14): the message to the
  // managers of a nation's clubs; al = one was told
  def(0x0064f990, 5, 'u32', (R, t, msg, nation, least, most, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); msg = u32(msg);
    const done = seh(R, E, 0x00a69648);
    try {
      save(R, E - 0x34, 'ebx', 'ebp', 'edi');
      const BUF = u32(E - 0x30), ANY = u32(E - 0x31);
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x40, r);
      c.A(0x00981f20, BUF);
      r.ebp = msg; r.ebx = 0;
      m.w32(u32(E - 4), 0);
      m.w8(ANY, 0);
      if (m.u32(u32(msg + 0x18)) === 0) {
        m.w32(u32(msg + 0x18), m.u32(u32(t + 8)));
        m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
      } else h('f9d4');                                                 // untested
      if (c.x(msg, 4, BUF) === 0) {                                     // untested
        h('f9e5');
        m.w32(u32(E - 4), 0xffffffff);
        return lo(c.A(0x0097f180, BUF), 0);
      }
      if (u32(nation) !== 0) {
        save(R, E - 0x40, 'esi');
        c.esp = E - 0x44;
        for (let i = 0; ; i++) {
          const x = m.u32(u32(t + 0xc));
          if (i16(i) >= m.i16(u32(x + 0x10))) break;
          r.ebx = i;
          const p = r.esi = c.X(u32(x + 8), 0x24, i);
          const club = () => c.X(vb(m, p, 4), 0x90);
          if (club() === 0 || c.A(0x0074d2f0, club()) !== u32(nation)) continue;
          h('fa7a');                                                    // untested
          const comp = () => m.u32(u32(club() + 0x30));
          if ((least & 0xff) !== 0xff && comp() !== 0 && i8(c.X(comp(), 0x60)) < i8(least)) continue;
          if ((most & 0xff) !== 0xff && comp() !== 0 && i8(c.X(comp(), 0x60)) > i8(most)) continue;
          c.A(0x0064f3a0, t, c.under([BUF, p, u32(flag)], () => c.X(msg, 0x1c)), BUF, p, u32(flag));
          m.w8(ANY, 1);
        }
        c.esp = E - 0x40;
      } else h('fb29');                                                 // untested
      m.w32(u32(E - 4), 0xffffffff);
      c.A(0x0097f180, BUF);
      return lo(r.eax, m.u8(ANY));
    } finally {
      done();
    }
  });

  // 00589170 (vf 4 of the message of a transfer window; a text state): its
  // nation and four bytes written; eax = 1 when all went in
  def(0x00589170, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: st, edi: t });
    const c = caller(R, E - 8, r);
    const x = m.u32(u32(t + 0x20));
    let ok;
    if (m.u8(u32(st + 8)) === 0) ok = c.a(0x00414530, 0x00d54ec8, x, st);
    else { h('9190'); ok = c.a(0x00974410, st, x !== 0 ? m.u32(u32(x + 8)) : -1); }   // untested
    for (const [k, ra] of [[0x24, 0x005891b5], [0x25, 0x005891c6], [0x26, 0x005891d7], [0x27, 0x005891e8]]) {
      if (ok === 0) { h('91f6'); return 0; }                            // untested
      c.ra(ra, 1);
      ok = c.a(0x00974400, st, m.u8(u32(t + k)));
    }
    return ok !== 0 ? 1 : 0;
  });

  const WINDOW_VT = 0x00bf9c5c, WINDOW_VT4 = 0x00bf9c4c;   // that message's tables
  // 006c1c60 (thiscall; a competition's entry, one of its windows or 0, two
  // bytes, a flag, a message or 0; ret 0x18): the message of a transfer
  // window that opens or closes, told to the nation's clubs without the flag
  def(0x006c1c60, 6, 'u32', (R, t, entry, win, b1, b2, quiet, msg) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a6ca98);
    try {
      const OWN = u32(E - 0x34);
      const r = regs(R, {});
      const c = caller(R, E - 0x34, r);
      c.A(0x0074b770, OWN);
      m.w32(OWN, WINDOW_VT);
      m.w32(u32(OWN + 4), WINDOW_VT4);
      m.w32(u32(E - 0x14), 0);
      m.w32(u32(E - 4), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      msg = u32(msg) !== 0 ? u32(msg) : OWN;
      entry = u32(entry); win = u32(win);
      save(R, E - 0x34, 'esi', 'edi');
      r.esi = win; r.edi = entry;
      c.esp = E - 0x3c;
      m.w8(u32(msg + 0x24), m.u8(u32(win + 0xc)));
      m.w8(u32(msg + 0x25), b1 & 0xff);
      m.w8(u32(msg + 0x26), b2 & 0xff);
      m.w32(u32(msg + 0x20), m.u32(u32(m.u32(u32(entry + 0xc)) + 0xc)));
      m.w8(u32(msg + 0x27), m.u8(u32(entry + 8)) === 1 ? 1 : 0);
      if ((quiet & 0xff) !== 0) { h('1d0d'); return r.eax; }            // untested
      return c.A(0x0064f990, news, msg, m.u32(u32(msg + 0x20)), m.u8(u32(win + 0xd)), m.u8(u32(win + 0xe)), 1);
    } finally {
      done();
    }
  });

  // 006ce540 (thiscall; a competition's entry, a window; ret 8): the offers
  // for the players of the nation's clubs that the window lets go on
  def(0x006ce540, 2, 'u32', (R, t, entry, win) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6d198);
    try {
      save(R, E - 0x3c, 'ebp', 'edi');
      const nation = m.u32(u32(m.u32(u32(u32(entry) + 0xc)) + 0xc)), I = u32(E + 4);
      m.w32(u32(E - 0x3c), nation);
      m.w32(I, 0);
      const r = regs(R, { ebp: 0, edi: t });
      r.eax = m.u32(u32(t + 0x10));
      if (i32(r.eax) > 0) {
        save(R, E - 0x44, 'esi');
        const c = caller(R, E - 0x48, r);
        let rules = 0;
        for (let i = 0; i < m.i32(u32(t + 0x10)); i++, r.eax = u32(i), m.w32(I, i)) {
          const o = r.esi = c.X(u32(t + 8), 0x24, i);
          if (o === 0 || c.a(0x00719d10, o) !== 0) continue;
          if (c.A(0x0074d2f0, m.u32(u32(o + 8))) !== nation) {
            if (c.x(o, COUNT) === 0) continue;
            const club = c.A(0x00723c90, m.u32(u32(o + 4)));
            if (club !== 0 && c.A(0x0074d2f0, c.A(0x00723c90, m.u32(u32(o + 4)))) !== nation) continue;
          }
          h('e5e9');                                                    // untested, to the end of the loop
          const who = m.u32(u32(o + 4));
          if (rules === 0) rules = r.ebp = c.A(0x006c02f0, t, m.u32(u32(o + 8)));
          if (c.a(0x00806460, rules, u32(win), m.u32(u32(o + 8)), who) === 0) continue;
          const k = m.u8(u32(o + 0x18));
          if (k !== 0 ? c.a(0x00722520, null, k) === 0 : c.x(who, 0x138) === 0) continue;
          if (m.u8(u32(o + 0x3e)) !== 1 || m.u8(u32(o + 0x24)) === 0x13) continue;
          if (c.X(who, 0xdc) === 0 || c.x(o, KIND) === 7) continue;
          c.A(0x00719d40, o, 0x10);
          c.A(0x006cd740, t, o);
          c.A(0x006cabb0, t, o, 0xa, 0);
          const MSG = u32(E - 0x38);
          c.A(0x00648e10, MSG);
          m.w32(u32(E - 4), 0);
          c.A(0x00584ed0, MSG, o);
          c.A(0x006c1d20, t, o, MSG, 0);
          m.w32(u32(E - 4), 0xffffffff);
          m.w32(u32(E - 0x2c), DATE_VT);
          m.w32(u32(E - 0x34), 0x00ab5e84);
          m.w32(MSG, 0x00ab534c);
        }
      } else h('e6f4');                                                 // untested
      return r.eax;
    } finally {
      done();
    }
  });

  // 006d2790 (thiscall; a date or 0, unused; ret 8): the transfer windows:
  // those that open or close yesterday (or the day before the date) told
  // and acted on, then those of today and in a week told. The array +0x4c
  // of entries (+4 the date, +8 the kind, +0xc the competition, +0x10
  // which of its windows) is sorted by date.
  def(0x006d2790, 2, 'u32', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a6d5e0);
    try {
      save(R, E - 0x78, 'ebx', 'ebp', 'esi', 'edi');
      const D = u32(E - 0x48), KEY = u32(E - 0x74), MSG = u32(E - 0x34), K = u32(E - 0x75), TMP = u32(E - 0x6c);
      const all = u32(t + 0x4c);
      m.w32(u32(E - 0x70), t);
      m.w32(TMP, 0);
      m.w32(D, DATE_VT);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(u32(E - 4), 0);
      m.w32(KEY, D);
      const r = regs(R, { esi: 0, eax: D });
      const c = caller(R, E - 0x88, r);
      c.A(0x0074b770, MSG);
      m.w32(MSG, WINDOW_VT);
      m.w32(u32(MSG + 4), WINDOW_VT4);
      m.w32(u32(MSG + 0x20), 0);
      m.w8(u32(E - 4), 1);
      const find = () => (r.ebp = c.A(0x00616a90, all, KEY, 0x006c2b50));
      const more = p => p <= u32(m.u32(u32(all + 4)) + 4 * m.i16(u32(all + 8)) - 4);
      // is the entry of the same date as the key
      const same = p => { const e = r.eax = m.u32(p); return e !== 0 && cmpDay(m, D, m.u16(u32(e + 4)), m.u16(u32(e + 6))) === 0; };
      // the window the entry is of: SLOT takes its number's byte
      const windowOf = (e, SLOT) => {
        const x = m.u32(u32(e + 0xc)), y = x !== 0 ? m.u32(u32(x + 0x28)) : 0, l = y !== 0 ? m.u32(u32(y + 0x4c)) : 0;
        const k = m.u8(u32(e + 0x10));
        if (l === 0 || i8(k) >= m.i8(u32(l + 0xc))) { h('291c'); return 0; }   // untested
        m.w8(SLOT, k);
        return c.X(u32(l + 4), 0x24, m.u32(SLOT));
      };
      m.w8(K, 0);
      if (date !== 0) { h('2825'); copyDay(m, D, c.A(0x009762d0, date, 1)); }   // untested
      else {
        const OUT = u32(E - 0x60);
        copyDay(m, D, c.A(0x00995b80, DATE, OUT, 1));
        m.w32(OUT, DATE_VT);
      }
      r.ebx = lo(r.ebx || 0, 0);
      for (let p = find(); p !== 0; ) {
        const e = r.edi = m.u32(p);
        if (m.u8(u32(e + 8)) === 1) {
          h('28ea');
          const w = r.esi = windowOf(e, u32(E - 0x68));
          r.ebx = t;
          c.A(0x006c1c60, t, e, w, 0, 1, lo(r.eax, date !== 0 ? 1 : 0), 0);
          if (date === 0) c.A(0x006ce540, t, e, w);
        } else h('28c8');                                               // untested
        p = r.ebp = u32(p + 4);
        if (!more(p) || !same(p)) break;
      }
      m.w8(K, 1);
      r.edi = t;
      for (let j = 0; j < 2; j++) {
        r.ebx = lo(r.ebx || 0, j);
        if (date !== 0) {                                               // untested
          h('29de');
          if (j !== 0) c.A(0x009761a0, date, 7); else r.eax = date;
          copyDay(m, D, r.eax);
        } else if (j === 0) copyDay(m, D, DATE);
        else {
          const OUT = u32(E - 0x54);
          copyDay(m, D, c.A(0x00995c20, DATE, OUT, 7));
          m.w32(TMP, m.u32(TMP) & ~1);
          m.w32(OUT, DATE_VT);
        }
        for (let p = find(); p !== 0; ) {
          const e = r.esi = m.u32(p), k = m.u8(u32(e + 8));
          if ((k === 0 && j === 0) || k === 1) {
            h('2a9f');                                                  // untested
            const w = windowOf(e, u32(E - 0x64));
            if (m.u8(0x00d54fb0) !== 0) {
              r.eax = w;
              c.A(0x006c1c60, t, e, w, j === 0 ? 0 : 7, 0, date !== 0 ? 1 : 0, k === 0 ? MSG : 0);
            }
          } else h('2a8a');
          p = r.ebp = u32(p + 4);
          if (!more(p) || !same(p)) break;
          r.edi = t;
        }
      }
      m.w8(K, 2);
      return lo(r.eax, 2);
    } finally {
      done();
    }
  });

  // ---- small ones ------------------------------------------------------------

  // 00719b00 (vf 0x64? of an offer): its state is 5 or more
  def(0x00719b00, 0, 'u32', (R, o) => lo(eaxIn(R), R.m.i8(u32(u32(o) + 0x24)) >= 5 ? 1 : 0));
  // 00719fa0 (thiscall on an offer): the fee the club would ask (006c6100)
  // compared with it by 00719b10
  def(0x00719fa0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: o });
    const c = caller(R, E - 0xc, r);
    const reg = c.A(PART, null, m.u8(0x00d0d312));
    if (c.a(0x006c6100, reg, m.u32(u32(o + 4)), m.u32(u32(o + 8)), u32(E - 5), u32(E - 4)) === 0) { h('9fd3'); return r.eax; }
    h('9fd8');
    return c.A(0x00719b10, null, o, 0, m.u32(u32(E - 4)));
  });
  // 006604f0 (thiscall on a person's record): al = 0 without the mark +0x10
  def(0x006604f0, 0, 'u32', (R, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    save(R, E - 8, 'esi');
    if ((m.u8(u32(p + 0x10)) & 1) === 0) return lo(eaxIn(R), 0);
    // he gives up: is the day after the one he says so on
    h('04fc');
    const c = caller(R, E - 0xc, regs(R, { esi: p })), t = c.A(PART, null, m.u8(0x00d0d31a));
    const e = t !== 0 ? c.A(0x00660390, t, p) : 0;
    if (e === 0) return lo(e, 0);
    const D = u32(E - 8);
    m.w16(u32(D + 4), m.u16(0x00d54f9c));
    m.w32(D, 0x00ab53bc);
    m.w16(u32(D + 6), m.u16(0x00d54f9e));
    return c.A(0x004aebb0, D, u32(e + 0x10));
  });
  // 007680c0 (thiscall on a player object; a kind; ret 4): the word of the
  // kind in the array +0x40
  def(0x007680c0, 1, 'u32', (R, p, k) => {
    const m = R.m, a = m.u32(u32(u32(p) + 0x40));
    if (a === 0) { h('80c7'); return 0; }
    return lo16(a, m.u16(u32(a + 2 * i8(k))));
  });

  // ---- an offer turned down, its message ---------------------------------------

  // 0064a9d0 (thiscall on the news sender; a message, a club; ret 8): the
  // message's number kept at the club's human manager
  def(0x0064a9d0, 2, 'u32', (R, t, msg, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); msg = u32(msg); club = u32(club);
    save(R, E, 'edi');
    if (club === 0) return 0;
    save(R, E - 4, 'esi');
    const r = regs(R, { edi: t, eax: club });
    const c = caller(R, E - 8, r);
    const boss = r.esi = c.A(0x00753030, m.u32(u32(club + 0x1c)));
    if (boss === 0 || c.x(vb(m, boss, 4), 0x140) === 0) return r.eax;
    h('aa00');
    const p = c.A(0x00722090, vb(m, boss, 4));
    if (m.u32(u32(msg + 0x18)) === 0) {
      h('aa1c');                                                        // untested
      m.w32(u32(msg + 0x18), m.u32(u32(t + 8)));
      m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
    }
    if (p !== 0) m.w32(u32(p + 0xd4), m.u32(u32(msg + 0x18)));
    return p;
  });

  // 005dab40 (thiscall, this unused; a person, a club's number; ret 8): the
  // offer's item of the club in the person's list +0x54, or 0
  def(0x005dab40, 2, 'u32', (R, _, who, id) => {
    const m = R.m, E = R.sp;
    who = u32(who);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: who }));
    if (c.A(0x00722030, who) === 0) { h('ab50'); return 0; }            // untested
    const l = u32(c.A(0x00722030, who) + 0x54), CUR = u32(l + 0xc);
    m.w32(CUR, m.u32(u32(l + 4)));
    for (;;) {
      const n = m.u32(CUR);
      if (n === 0) return 0;
      const o = m.u32(n);
      m.w32(CUR, m.u32(u32(n + 4)));
      if (o === 0) { h('ab81'); return 0; }                             // untested
      const x = m.u32(u32(o + 4));
      if (x !== 0 && m.u32(u32(x + 8)) === u32(id)) { h('ab8f'); return o; }
    }
  });

  // 006cd740 (thiscall; an offer; ret 4): the items of the offer's club
  // with its persons marked 5; and the other offer that waits on this one
  // (006c6f70) set to the state 0x18
  def(0x006cd740, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 4, 'esi', 'edi');
    m.w32(u32(E - 4), t);
    const r = regs(R, {});
    const c = caller(R, E - 0xc, r);
    const reg = r.edi = c.A(PART, null, m.u8(0x00d0d30f));
    r.esi = o;
    const mark = x => { if (x !== 0 && m.u8(u32(x + 8)) !== 3) { h('d779'); m.w8(u32(x + 8), 5); } };   // untested
    mark(c.A(0x005dab40, reg, m.u32(u32(o + 4)), m.u32(u32(m.u32(u32(o + 8)) + 0x1c))));
    save(R, E - 0xc, 'ebx', 'ebp');
    const o2 = { ebx: r.ebx, ebp: r.ebp };
    c.esp = E - 0x14;
    const club = r.ebp = c.A(0x00723c90, m.u32(u32(o + 4)));
    const I = u32(E + 4);
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (i8(c.x(o, COUNT)) > 0) {
      do {
        if (club === 0) { h('d7a2'); break; }                           // untested
        h('d7a4');                                                      // untested
        const e = c.X(o, ITEM, m.u32(I));
        mark(c.A(0x005dab40, reg, m.u32(e), m.u32(u32(club + 0x1c))));
        i++;
        r.ebx = lo(r.ebx, i);
        m.w8(I, i);
      } while (i8(i) < i8(c.x(o, COUNT)));
    }
    const linked = c.a(0x00719a80, o);
    Object.assign(r, o2);
    c.esp = E - 0xc;
    if (linked !== 0) {
      h('d7ea');
      r.edi = t;
      const x = r.esi = c.A(0x006c6f70, t, o);
      if (x !== 0) {
        h('d7fc');
        c.A(0x00719d40, x, 0x18);
        c.A(0x006cabb0, t, x, 7, 0);
      }
    }
    return r.eax;
  });

  // 005824c0 (thiscall on an offer's message; an offer, a word, a byte;
  // ret 0xc): what the message says of the offer
  def(0x005824c0, 3, 'u32', (R, t, o, w, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o });
    const c = caller(R, E - 8, r);
    const kind = c.x(o, KIND);
    m.w8(u32(t + 0x3e), kind === 2 ? 1 : kind);
    m.w32(u32(t + 0x20), m.u32(u32(o + 4)));
    m.w32(u32(t + 0x24), m.u32(u32(o + 8)));
    m.w8(u32(t + 0x3d), m.u8(u32(o + 0x24)));
    save(R, E - 8, 'ebx');
    c.esp = E - 0xc;
    const some = i8(c.x(o, COUNT)) > 0 ? 1 : 0;
    m.w16(u32(t + 0x38), w & 0xffff);
    m.w8(u32(t + 0x3c), some);
    m.w32(u32(t + 0x2c), c.X(o, 0x30, 0, 0));
    m.w8(u32(t + 0x3a), k & 0xff);
    const own = () => c.A(0x0074d2e0, m.u32(u32(t + 0x24)));
    if (m.u8(u32(t + 0x3e)) === 7 && own() !== 0) {
      // of kind 7: is the club after the person already (0067b570), or does
      // its manager want them (0066df40)
      h('2534');                                                        // untested
      const was = r.ebp;
      save(R, E - 0xc, 'ebp');
      c.esp = E - 0x10;
      const k1 = m.u8(0x00d0d310), a1 = r.ebp = c.A(PART, null, k1);
      r.ebx = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d31e)));
      const x = m.u32(u32(t + 0x20));
      m.w8(u32(t + 0x3b), m.u8(u32(o + 0x54)));
      const v = c.A(0x0067b570, a1, c.under([x, 0], own), x, 0) !== 0 ? 1 : 0;
      m.w8(u32(t + 0x3f), v);
      r.ebp = was;
      c.esp = E - 0xc;
      if (v === 0 && c.a(0x00755950, c.under([1], own), 1) !== 0) {
        h('259a');                                                      // untested
        const boss = () => c.A(0x00753030, own()), man = () => c.A(0x00722090, vb(m, boss(), 4));
        if (boss() !== 0 && man() !== 0 && c.a(0x0066df40, r.ebx, m.u32(u32(t + 0x20)), man()) !== 0) {
          h('25fd');                                                    // untested
          m.w8(u32(t + 0x3f), 1);
        }
      }
    } else {
      m.w8(u32(t + 0x3b), 0);
      m.w8(u32(t + 0x3f), 0);
    }
    const club = c.A(0x00719ff0, o);
    m.w32(u32(t + 0x28), club);
    if (club !== 0 && c.x(m.u32(u32(club + 0x1c)), 0x1c) !== 0) {
      h('2628');                                                        // untested
      m.w32(u32(t + 0x34), c.A(0x00722d60, m.u32(u32(t + 0x20))));
    } else m.w32(u32(t + 0x34), 0);
    r.eax = club !== 0 ? m.u32(u32(club + 0x30)) : 0;
    if (club === 0) h('2659');                                          // untested
    m.w32(u32(t + 0x30), r.eax);
    const last = m.u8(u32(o + 0x3f)) === 0 ? 1 : 0;
    m.w8(u32(t + 0x40), last);
    return lo(r.eax, last);
  });
  // 00582670 (its vf 0x20): whom it is told to (bits)
  def(0x00582670, 0, 'u32', (R, t) => {
    const m = R.m, eax = eaxIn(R);
    t = u32(t);
    if (m.u8(u32(t + 0x3d)) !== 3) return lo(eax, m.u8(u32(t + 0x40)) === 0 ? 1 : 0x25);
    if (m.u8(u32(t + 0x3a)) !== 0) { h('267d'); return lo(eax, 2); }
    h('2680');
    const x = lo(eax, m.u8(u32(t + 0x3e)) !== 7 ? 1 : 0);
    return u32(2 * x + 2);
  });
  const DB = 0x00d54ec8;
  // 00582ff0 (its vf 4; a text state): its fields written; al = 1 when all
  // went in
  def(0x00582ff0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: st }));
    const f = k => m.u32(u32(t + k)), b = k => c.a(0x00974400, st, m.u8(u32(t + k)));
    const ok = c.a(0x0072c4d0, DB, f(0x20), st, 0) !== 0
      && c.a(0x007388a0, DB, f(0x24), st, 0, 0) !== 0
      && c.a(0x007388a0, DB, f(0x28), st, 0, 0) !== 0
      && c.a(0x00738360, DB, f(0x30), st) !== 0
      && b(0x3d) !== 0 && b(0x3e) !== 0 && b(0x3c) !== 0
      && c.a(0x00974410, st, m.u16(u32(t + 0x38))) !== 0
      && c.a(0x00974440, st, f(0x2c)) !== 0
      && b(0x3a) !== 0 && b(0x3b) !== 0
      && c.a(0x00738360, DB, f(0x34), st) !== 0
      && b(0x3f) !== 0 && b(0x40) !== 0;
    if (!ok) h('300d');                                                 // untested
    return lo(c.r.eax, ok ? 1 : 0);
  });

  // 006c1d20 (thiscall; an offer, a message, a club or 0; ret 0xc): an
  // offer's message told to those its bits (vf 0x20) name: 1 the club that
  // offers, 2 the person's club, 4 the clubs' supporters and the person's
  // friends, 0x20 / 0x40 the managers of the nation and the competition.
  // E-0x10 the club, E-0x14 the person's, E-0xc how important it is (a
  // byte; above it, the message's table), E-8 the offer is of today (a
  // byte), E-0x15 one was told
  def(0x006c1d20, 3, 'u32', (R, t, o, msg, who) => {
    const m = R.m, E = R.sp;
    o = u32(o); msg = u32(msg);
    save(R, E - 0x18, 'ebx', 'ebp', 'esi', 'edi');
    const per = m.u32(u32(o + 4));
    const CLUB = u32(E - 0x10), FROM = u32(E - 0x14), RANK = u32(E - 0xc), TODAY = u32(E - 8), TOLD = u32(E - 0x15);
    const BITS = u32(E + 0xc), B2 = u32(E + 8);
    const r = regs(R, { ebx: o, ebp: per });
    const c = caller(R, E - 0x28, r);
    m.w32(CLUB, m.u32(u32(o + 8)));
    const n1 = m.u8(0x00d0d30e);
    const news = r.edi = c.A(PART, null, n1);
    m.w32(u32(E - 4), c.under([n1], () => c.A(PART, null, m.u8(0x00d0d310))));
    m.w8(TOLD, 0);
    m.w8(TODAY, m.u16(u32(o + 0x4a)) === m.u16(YEAR) && m.u16(u32(o + 0x48)) === m.u16(NOW) ? 1 : 0);
    m.w32(FROM, c.A(0x00719ff0, o));
    r.esi = msg;
    const club = () => m.u32(CLUB), from = () => m.u32(FROM);
    c.A(0x0064a9d0, news, msg, u32(who));
    m.w8(BITS, c.x(msg, 0x20));
    m.w8(B2, m.u8(u32(o + 0x18)));
    m.w32(RANK, m.u32(msg));
    const k = c.X(o, KIND), b2 = m.u32(B2);
    const s = c.under([b2, k], () => c.X(per, 0x9c));
    m.w8(RANK, c.X(msg, 0x60, s, b2, k));
    const today = r.ebx = m.u32(TODAY);
    const bit = x => (m.u8(BITS) & x) !== 0;
    const tell = (x, y) => c.a(0x0064fd50, news, msg, x, y);
    if (bit(1)) { h('1de8'); m.w8(TOLD, tell(club(), today)); }
    m.w8(B2, bit(2) ? 2 : 0);
    const also = v => { m.w8(TOLD, v !== 0 || m.u8(TOLD) !== 0 ? 1 : 0); };
    if (bit(2) && from() !== 0) { h('1e12'); also(tell(from(), today)); }
    if (from() !== 0 && m.u8(B2) !== 0 && c.x(m.u32(u32(from() + 0x1c)), 0x1c) !== 0) {
      h('1e56');                                                        // untested
      if (c.X(per, 0x90) !== 0) also(tell(c.under([today], () => c.X(per, 0x90)), today));
      if (c.A(0x00722d30, per) !== 0) also(tell(c.under([today], () => c.A(0x00722d30, per)), today));
    }
    c.A(0x0064a9d0, news, msg, club());
    c.A(0x0064a9d0, news, msg, from());
    r.ebx = lo(today, m.u8(BITS));
    if (bit(0x10)) { h('1ee5'); c.A(0x0064fc70, news, msg); }           // untested
    if (bit(8)) {                                                       // untested
      h('1ef2');
      if (i32(c.X(m.u32(u32(E + 4)), 0x30, 0, 0)) < 0x2dc6c0) c.A(0x0064ffd0, news, msg, per, m.u32(RANK), 0);
      else c.A(0x0064fc70, news, msg);
    }
    const rank = r.ebx = m.u32(RANK);
    if (bit(4)) {
      h('1f21');
      if (from() !== 0 && c.X(per, 0x90) !== 0 && club() !== 0) {
        const id = r.ebx = m.u32(u32(from() + 0x1c));
        if (id !== m.u32(u32(club() + 0x1c)) && id !== m.u32(u32(c.X(per, 0x90) + 0x1c))) {
          h('1f5e');                                                    // untested
          const x = c.under([0], () => c.X(per, 0x90));
          c.A(0x0064fd50, news, msg, x, 0);
        }
        r.ebx = rank;
      }
      c.A(0x0064fed0, news, msg, per, rank);
      const A1 = u32(E + 4), A2 = u32(E + 8);
      m.w32(A1, 0);
      m.w32(A2, 0);
      if (c.A(0x00722050, per) !== 0 && c.x(c.A(0x00722050, per), 0x50, A1, A2) !== 0) {
        h('1fb3');                                                      // untested
        c.A(0x0064fe90, news, msg, m.u32(A1), 0);
        c.A(0x0064fe90, news, msg, m.u32(A2), 0);
      }
    }
    if (c.x(per, 0x138) !== 0) {
      if (bit(0x20)) {                                                  // untested
        h('1feb');
        for (const x of [from(), club()]) {
          if (x === 0) continue;
          const nation = c.under([rank], () => c.A(0x0074d2e0, x));
          c.A(0x00650100, news, msg, nation, rank);
        }
      }
      if (bit(0x40)) {
        h('2020');
        for (const x of [from(), club()]) {
          if (x === 0 || m.u32(u32(x + 0x30)) === 0) continue;
          if (c.a(0x00679590, m.u32(u32(E - 4)), per, x) === 0) continue;
          h('203e');
          c.A(0x006501d0, news, msg, m.u32(u32(x + 0x30)), -1);
        }
      }
      if (bit(0x80)) {                                                  // untested
        h('2088');
        for (const x of [from(), club()]) {
          if (x === 0) continue;
          const nation = c.under([rank, -1, 0], () => c.A(0x0074d2f0, x));
          c.A(0x0064f990, news, msg, nation, rank, -1, 0);
        }
      }
    } else h('20be');
    return lo(r.eax, m.u8(TOLD));
  });

  // 006d1310 (thiscall; an offer, a word, a byte; ret 0xc): the offer
  // turned down (state 3), looked at again in ten days; with the byte its
  // message told twice (to the person's club, then to the others)
  def(0x006d1310, 3, 'u32', (R, t, o, w, tell) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d538);
    try {
      save(R, E - 0x50, 'ebx', 'esi', 'edi');
      const MSG = u32(E - 0x50);
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x5c, r);
      c.A(0x0074b770, MSG);
      m.w32(MSG, 0x00bf9a04);
      m.w32(u32(MSG + 4), 0x00bf99f4);
      for (const k of [0x20, 0x24, 0x28, 0x30]) m.w32(u32(MSG + k), 0);
      m.w8(u32(MSG + 0x40), 0);
      m.w32(u32(E - 4), 0);
      r.ebx = 0;
      c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = o;
      c.A(0x00719d40, o, 3);
      c.A(0x006cabb0, t, o, 0xa, 0);
      c.A(0x006cd740, t, o);
      if ((tell & 0xff) !== 0) {
        h('1396');
        save(R, E - 0x5c, 'ebp');
        c.esp = E - 0x60;
        r.ebp = u32(w);
        for (const k of [1, 0]) {
          c.A(0x005824c0, MSG, o, u32(w), k);
          c.A(0x006c1d20, t, o, MSG, 0);
        }
      } else h('13d1');                                                 // untested
      return r.eax;
    } finally {
      done();
    }
  });

  // ---- 00713f30: an offer's worth ----------------------------------------------

  const ERROR = 0x00981500;
  // 00713f30 (vf 0x1c of an offer; a byte: the players in exchange counted
  // too; ret 4): what the offer is worth to the club: the fee, by how
  // welcome the club is (00754400), its later parts at a half, a share of
  // the person's worth to his club and that of the players given
  def(0x00713f30, 1, 'u32', (R, o, swaps) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E - 0x18, 'esi', 'edi');
    const f = k => m.i32(u32(o + k));
    const SUM = u32(E - 0x14), I = u32(E - 0x10), OUT = u32(E - 0xc), RANK = u32(E - 0x15);
    m.w32(SUM, f(0x14));
    const r = regs(R, { esi: o });
    const c = caller(R, E - 0x20, r);
    c.A(PART, null, m.u8(0x00d0d310));
    const p = r.edi = c.A(0x00722050, f(4));
    if (p === 0) { h('3f5d'); return 0; }                               // untested
    if (f(0x14) > 0x0bebc200) { h('3f71'); m.w32(u32(o + 0x14), 0x0bebc200); }   // untested
    const comp = m.u32(u32(f(8) + 0x30));
    if (comp !== 0) c.X(comp, 0x1c, 1);
    save(R, E - 0x20, 'ebx');
    c.esp = E - 0x24;
    c.X(vb(m, p, 4), 0x28, 0);
    const nation = r.ebx = c.A(0x0074d2e0, f(8));
    if (m.u32(u32(nation + 0xd0)) === 0) { h('3fad'); c.A(ERROR, null, 1, 0x00c09f68, 0); return 0; }   // untested
    save(R, E - 0x24, 'ebp');
    c.esp = E - 0x28;
    m.w8(RANK, c.a(0x00754400, nation));
    const want = c.A(0x007595b0, nation, vb(m, p, 4), 1);
    const x = c.A(0x00756600, nation, p, 1, want);
    c.ra(0x00714001, 4);
    const worth = r.ebp = c.A(0x0067e930, p, nation, 1, x, 0);
    const k = i8(m.u8(RANK)) + 2;
    if (k >= 0 && k <= 4) {
      h('4017:' + k);
      const by = [0x00beebd8, 0x00ae8850, 0x00adb570, 0x00adc648][k];
      m.w32(SUM, by === undefined ? f(0x14) : withRegs(R, r, () => ftolAt(R, E - 0x28, 0x0071404b, f(0x14) * f64(m, by))));
    }
    const add = v => m.w32(SUM, m.i32(SUM) + v);
    const some = (v, l) => { if (v !== 0) { h(l); add(div(v, 2)); } };
    if (f(0x84) !== 0) { h('4059'); add(f(0x84)); }
    some(f(0x60), '4064');                                              // untested
    some(f(0x70) !== 0 ? Math.imul(m.i8(u32(o + 0x74)), f(0x70)) : 0, '407a');   // untested
    some(f(0x68), '4097');                                              // untested
    some(f(0x78), '40ad');
    const share = m.i8(u32(o + 0x88));
    if (share !== 0) { h('40c6'); add(div(div(Math.imul(share, worth), 100), 3)); }
    some(f(0x94), '40ff');                                              // untested
    if (f(0x8c) !== 0) { h('4118'); c.A(0x006604f0, vb(m, p, 4)); }     // untested
    m.w8(I, 0);
    const l = u32(o + 0x54);
    for (let i = 0; i8(i) < m.i8(u32(o + 0x5c)) && (m.u8(u32(E + 4)) !== 0); i++, m.w8(I, i)) {
      h('413b');
      c.X(l, 0x24, OUT, m.u32(I));
      const q = r.ebp = c.A(0x00722050, m.u32(OUT));
      if (q === 0) { h('4184'); continue; }                             // untested
      const club = c.under([0, 1, 1], () => c.X(vb(m, p, 4), 0x98));
      add(i32(c.A(0x00680150, q, nation, club, 0, 1, 1)));
    }
    return m.u32(SUM);
  });

  // 006daa40 (thiscall; an offer, a byte: a new one; ret 8): the answer to
  // an offer the club had to think about: worth less than the entry of the
  // shortlist says, it is turned down; else a better one is made (state 0)
  def(0x006daa40, 2, 'u32', (R, t, o, fresh) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6deb1);
    try {
      save(R, E - 0x24, 'ebx', 'esi', 'edi');
      const RANK = u32(E + 4), LIM = u32(E + 8), SUM = u32(E - 0x14);
      const r = regs(R, { ebx: t, edi: o });
      const c = caller(R, E - 0x30, r);
      m.w32(u32(E - 0x20), t);
      m.w32(SUM, 0);
      m.w8(RANK, c.a(0x00754400, c.A(0x0074d2e0, m.u32(u32(o + 8)))));
      let was = o;                                                      // the offer it answers
      if (m.u8(u32(E + 8)) === 0) {
        const k = m.i32(u32(o + 0x28));
        was = k >= 0 && k < m.i32(u32(t + 0x20)) ? c.X(u32(t + 0x18), 0x24, k) : 0;
        r.esi = was;
        if (was === 0) { h('ab46'); return c.A(0x006d1310, t, o, 0, 1); }   // untested
      } else h('aa8c');                                                 // untested
      r.esi = was;
      save(R, E - 0x30, 'ebp');
      c.esp = E - 0x34;
      const reg = r.ebp = c.A(PART, null, m.u8(0x00d0d310));
      const who = m.u32(u32(o + 4));
      const nation = c.under([who, 0], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
      const e = r.ebx = c.A(0x0067b570, reg, nation, who, 0);
      m.w32(u32(E - 0x18), e);
      const turnDown = () => c.A(0x006d1310, t, o, 0, 1);
      if (e === 0) {                                                    // untested
        h('aac5');
        if (c.x(o, KIND) !== 7 || m.u8(u32(o + 0x54)) === 0) return turnDown();
        const n = r.esi = c.A(0x00691730, reg, o);
        if (n === 0) return turnDown();
        m.w32(u32(n + 0x14), m.u32(u32(m.u32(u32(o + 4)) + 8)));
        const i = c.A(0x006da2c0, t, m.u32(u32(o + 4)), m.u32(u32(o + 8)), n, -1);
        m.w32(u32(n + 0x20), i);
        return i;
      }
      if (m.u8(u32(E + 8)) !== 0) { h('b028'); return r.eax; }          // untested
      if (c.x(was, KIND) === 3) no(0x006dab81);
      let more;
      if (c.x(was, COUNT) !== 0) { h('af1d'); more = c.X(was, 0x24); } else { h('af28'); more = m.u32(SUM); }
      r.ebp = more;
      const person = m.u32(u32(was + 4));
      const pl = c.under([e], () => c.A(0x00722050, person));
      const has = c.A(0x00759420, c.under([pl, e], () => c.A(0x0074d2e0, m.u32(u32(was + 8)))), pl, e);
      const cap = i32(m.u32(u32(e + 0xc)) + more);
      m.w32(LIM, i32(has) < cap ? has : cap);
      const val = c.X(was, 0x1c, 1);
      m.w32(SUM, val);
      const how = c.a(0x006797e0, null, e), k = i8(m.u8(RANK));
      let f = 0x00ab62b8;
      if (how === 2) { h('af70:' + k); f = { '-1': 0x00adb5f8, 0: 0x00adb570, 1: 0x00bfcdd0, 2: 0x00ab6d30 }[k] || f; }
      else if (how === 1) { h('af8a:' + k); f = { 0: 0x00adb5f8, 1: 0x00adb570, 2: 0x00bfcdd0 }[k] || f; }
      else h('afb6');
      if (m.i32(LIM) * f64(m, f) < i32(val)) { h('ae6a'); return turnDown(); }
      h('afd5');
      const p = c.A(NEW, null, 0x98);
      m.w32(LIM, p);
      m.w32(u32(E - 4), 2);
      const n = r.edi = p !== 0 ? c.A(0x00715560, p) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      r.ebx = 0xffffffff;
      c.X(n, 0x14, was);
      m.w8(u32(n + 0x41), 3);
      m.w32(u32(n + 0x28), -1);
      m.w32(u32(n + 0x1c), -1);
      m.w8(u32(n + 0x24), 0);
      return c.A(0x006d6700, t, n, 0);
    } finally {
      done();
    }
  });

  // ---- small ones -------------------------------------------------------------

  // 00580280 (thiscall, this unused; two kinds, a byte; ret 0xc): the kind
  // between the two: 4 (one of 00722520), 7 (007225c0) or 1
  def(0x00580280, 3, 'u32', (R, t, a, b, k) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), t);
    if ((a & 0xff) === 0) { h('0289'); return lo(a, 1); }               // untested
    if ((b & 0xff) === 0) { h('0297'); m.w8(u32(E + 8), a); }
    save(R, E - 4, 'ebx', 'esi');
    const y = m.u32(u32(E + 8));
    const c = caller(R, E - 0xc, regs(R, { esi: y }));
    c.r.ebx = lo(c.r.ebx || 0, 1);
    m.w8(u32(E - 1), 1);
    const of = v => (c.a(0x00722520, null, v) !== 0 ? 4 : c.a(0x007225c0, null, v) !== 0 ? 7 : (c.A(0x00722530, null, v), 1));
    const p = of(y);
    c.r.ebx = lo(c.r.ebx, p);
    if ((y & 0xff) === (a & 0xff)) return lo(a, p);
    h('02ea');                                                          // untested
    const q = of(a);
    m.w8(u32(E - 1), q);
    const v = Math.abs(div(p + q, 2));
    return (k & 0xff) === 4 || (k & 0xff) === 3 ? lo(v, v - 2) : v;
  });
  // fields: 007555c0 +0x90 of a nation, 00522d50 +0x44 of a contract offer
  def(0x007555c0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x90))));
  def(0x00522d50, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x44))));
  def(0x007555f0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x91))));
  def(0x00522cf0, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x48)));
  def(0x00522d20, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x54)));
  def(0x0064bf90, 0, 'u32', R => lo16(eaxIn(R), 0xc8));
  def(0x00522cd0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x3a))));
  def(0x00537c50, 1, 'u32', (R, t, i) => R.vcall(u32(u32(t) + 0x54), 0x1c, i));
  def(0x00522d30, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x40)));
  def(0x00531a60, 1, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x14)));
  // 004f02c0 (thiscall on a list; the answer's place, an index; ret 8): the
  // 12-byte entry copied
  def(0x004f02c0, 2, 'u32', (R, t, out, i) => {
    const m = R.m, k = i8(i);
    t = u32(t); out = u32(out);
    save(R, R.sp, 'esi');
    if (k < 0 || k >= m.i8(u32(t + 8))) {                               // untested
      h('02f4');
      caller(R, R.sp - 4, regs(R, {})).A(0x00981500, null, 1, 0x00ab6298, 0);
      for (const d of [0, 4, 8]) m.w32(u32(out + d), 0);
      return out;
    }
    const e = u32(m.u32(u32(t + 4)) + 12 * k);
    for (const d of [0, 4, 8]) m.w32(u32(out + d), m.u32(u32(e + d)));
    return out;
  });
  def(0x00522d10, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x50)));
  def(0x00522d00, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x4c)));
  def(0x00535be0, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x70)));
  def(0x007e4ae0, 0, 'u32', R => lo(eaxIn(R), 7));
  // 00535b90 (vf 0x40 of an offer): its players in exchange
  def(0x00535b90, 0, 'u32', (R, o) => u32(u32(o) + 0x54));
  // 00726dd0 (vf 0x104, thiscall on a person's base): an offer's index off
  // his list
  // 0076df00, 0076df40 (thunks of a virtual base): 00726c60, 00726dd0
  const outer = (m, x) => u32(x - m.u32(u32(x - 4)) + 0xcc);
  def(0x00726c60, 0, 'u32', (R, p) => lo(eaxIn(R), R.m.u8(u32(u32(p) - 0x30))));
  def(0x0076df00, 0, 'u32', (R, p) => lo(eaxIn(R), R.m.u8(u32(outer(R.m, u32(p)) - 0x30))));
  def(0x0076df20, 1, 'u32', (R, p, i) => R.port(0x00726c80)(R, outer(R.m, u32(p)), i));
  def(0x0076df40, 1, 'u32', (R, p, i) => R.port(0x00726dd0)(R, outer(R.m, u32(p)), i));
  def(0x0064c1b0, 0, 'u32', R => lo16(eaxIn(R), 0xcc));

  // ---- the answer to an offer ------------------------------------------------

  // 006d7620 (thiscall; an offer, a byte; ret 8): a new offer looked at by
  // its kind
  def(0x006d7620, 2, 'u32', (R, t, o, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: o, edi: t });
    const c = caller(R, E - 0xc, r);
    const p = r.ebx = c.A(0x00722050, m.u32(u32(o + 4)));
    // the cast's count of the player class's bases (msvcr71.dll 7c35a214, the
    // loop of 7c35a15a) stays there: 006d3960 builds its message over it and
    // never sets the byte +0x1d, which goes into the stream (0074b440)
    if (p !== 0) m.w32(u32(E - 0xa8), 8);
    if (p === 0 || c.A(0x00723c90, vb(m, p, 4)) === 0) {
      h('764a');                                                        // untested
      return (flag & 0xff) !== 0 ? r.eax : c.A(0x006d3960, t, o, 0);
    }
    if (c.x(m.u32(u32(o + 4)), 0x154) !== 0) { h('7675'); return c.A(0x006d1140, t, o, 0); }   // untested
    if (c.x(o, KIND) === 3) { h('7690'); return c.A(0x006d4540, t, p, o); }   // untested
    if (c.x(o, KIND) === 6) { h('76aa'); return c.A(0x006d46d0, t, p, o); }
    if (c.x(o, KIND) === 4) { h('76c4'); return c.A(0x006d4890, t, p, o); }   // untested
    if (c.x(o, KIND) === 9) { h('76e0'); return c.A(0x006d3ca0, t, p, o); }   // untested
    h('76ed');
    return c.A(0x006d3d60, t, p, o, u32(flag));
  });

  const REG = 0x00d0d310;                                // the slot of the clubs' shortlists
  // 006cf120 (thiscall; a club, a person, an offer, a byte; ret 0x10): a
  // contract offer (a new object of 0x68 bytes, filled by 0069a510) of the
  // club for the person, put with the person's items (005dba10)
  def(0x006cf120, 4, 'u32', (R, t, club, who, o, more) => {
    const m = R.m, E = R.sp;
    club = u32(club); who = u32(who);
    const done = seh(R, E, 0x00a6d1ee);
    try {
      save(R, E - 0x20, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x30), NEXT = u32(E - 0x1c);
      const r = regs(R, {});
      const c = caller(R, S, r);
      const k1 = m.u8(REG), k2 = m.u8(0x00d0d30f);
      const reg = c.A(PART, null, k1);
      m.w32(u32(E - 0x20), reg);
      const items = c.under([k1], () => c.A(PART, null, k2));
      m.w32(u32(E - 0x18), items);
      const p = c.under([k2, k1], () => c.A(NEW, null, 0x20));
      m.w32(NEXT, p);
      r.ebx = 0;
      m.w32(u32(E - 4), 0);
      const it = r.esi = p !== 0 ? c.A(0x0078fc50, p) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      r.ebp = 0xffffffff;
      const x = r.edi = c.A(NEW, null, 0x68);
      m.w32(NEXT, x);
      m.w32(u32(E - 4), 1);
      if (x !== 0) {
        c.A(0x00764e20, x);
        m.w32(x, 0x00afbcbc);
        m.w32(u32(x + 0x5c), 0);
        m.w8(u32(x + 0x60), 0);
        m.w32(u32(x + 0x58), 0x00afbc8c);
        for (const k of [0x64, 0x45, 0x30, 0x3c]) m.w8(u32(x + k), 0);
      }
      m.w32(u32(it + 4), x);
      for (const k of [0x48, 0x4c, 0x50, 0x54, 0x40]) m.w32(u32(x + k), 0);
      m.w16(u32(x + 0x38), 0);
      o = r.edi = u32(o);
      m.w32(u32(E - 4), 0xffffffff);
      const k = m.u8(u32(o + 0x18));
      if (k !== 0) { h('f207'); c.X(x, 0x64, k); r.ebp = who; } else {
        h('f216');
        r.ebp = who;
        c.X(x, 0x64, c.x(who, 0x138) !== 0 ? 1 : 2);
      }
      m.w32(u32(it + 0xc), m.u32(u32(o + 0x1c)));
      m.w32(NEXT, c.X(o, 0x30, 0, 0));
      const own = m.u32(u32(o + 8));
      if (own !== 0 && c.A(0x0074d2e0, own) !== 0) {
        const q = c.A(0x00722030, who), b = q !== 0 ? vb(m, q, 4) : 0;
        const nation = c.under([b, 0], () => c.A(0x0074d2e0, own));
        const e = c.A(0x0067b570, reg, nation, b, 0);
        if (e === 0) h('f29f');                                         // untested
        c.A(0x00763e60, x, e !== 0 ? m.i8(u32(e + 0x26)) : 4);
      } else {
        h('f2a8');                                                      // untested
        c.A(0x00763e60, x, 1);
        const D = u32(E - 0x14);
        r.ebp = DATE_VT;
        m.w32(D, DATE_VT);
        m.w16(u32(D + 4), m.u16(NOW));
        m.w16(u32(D + 6), m.u16(YEAR));
        m.w32(u32(E - 4), 2);
        copyDay(m, u32(x + 0x1c), c.A(0x009761a0, D, 0x5b4));
        m.w32(u32(E - 4), 0xffffffff);
        m.w32(D, DATE_VT);
      }
      const how = m.u8(u32(o + 0x4c)) === 0 && m.u8(u32(o + 0x4d)) !== 0 ? 1 : 3;
      if (how === 1) h('f31f');                                         // untested
      r.ebp = club;
      const id = m.u32(u32(club + 0x1c)), KIND_AT = u32(E + 0xc);
      m.w32(u32(x + 8), id);
      m.w8(KIND_AT, m.u8(u32(o + 0x18)));
      const kind = m.u32(KIND_AT), fee = m.u32(NEXT);
      const con = c.under([id, how, fee, kind], () => c.A(0x00722030, who));
      c.A(0x0069a510, x, con, id, how, fee, kind);
      if (who === m.u32(u32(o + 4))) { h('f35d'); m.w8(u32(o + 0x18), c.x(m.u32(u32(it + 4)), 0x18)); } else h('f368');   // untested
      if ((more & 0xff) !== 0 && c.A(0x0074d2e0, club) !== 0
        && m.u32(u32(c.A(0x0074d2e0, club) + 0xd0)) !== 0) {
        // no more a week than his club's money (+0xd0, vf +0x20) lets it
        const cash = m.u32(u32(c.A(0x0074d2e0, club) + 0xd0));
        if (cash !== 0) {
          h('f399');
          r.ebp = cash;
          r.ebx = m.u32(cash);
          const now = c.X(m.u32(u32(it + 4)), 0x20);
          const most = i32(c.X(cash, 0x20, who, m.u8(u32(o + 0x18)), now)), AT = u32(m.u32(u32(it + 4)) + 0x10);
          m.w32(AT, Math.min(most, m.i32(AT)));
          r.ebx = 0;
        }
      }
      const per = c.under([it, 1, 0], () => c.A(0x00722030, who));
      return c.A(0x005dba10, items, per, it, 1, 0);
    } finally {
      done();
    }
  });

  // 006d3960 (thiscall; an offer, a word; ret 8): the offer accepted by the
  // person's club (state 5), its message told; the person gets a contract
  // offer (006cf120), looked at in seven days. Of two offers that hang
  // together (00719a80) the first accepted waits (state 0x18)
  def(0x006d3960, 2, 'u32', (R, t, o, w) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d86b);
    try {
      save(R, E - 0x90, 'ebx', 'ebp', 'esi', 'edi');
      const MSG = u32(E - 0x84);
      const r = regs(R, { ebp: t, esi: o });
      const c = caller(R, E - 0xa0, r);
      m.w32(u32(E - 0x90), t);
      c.A(0x0074b770, MSG);
      r.ebx = 0;
      m.w32(MSG, 0x00bf998c);
      m.w32(u32(MSG + 4), 0x00bf9980);
      for (const k of [0x20, 0x24, 0x28]) m.w32(u32(MSG + k), 0);
      m.w8(u32(MSG + 0x34), 0);
      m.w32(u32(E - 4), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(E - 0x88), news);
      r.edi = 0;
      const again = (x, a, b) => c.A(0x006cabb0, t, x, a, b);
      if (c.a(0x00719d10, o) !== 0) { h('3c7d'); return r.eax; }        // untested
      m.w8(u32(o + 0x3f), 1);
      c.A(0x00719d40, o, 5);
      if (c.x(o, KIND) !== 8 && c.a(0x005822e0, MSG, o, u32(w)) !== 0) { h('3a11'); c.A(0x006c1d20, t, o, MSG, 0); }
      if (c.x(o, 0x28) !== 0) { h('3a2a'); return c.A(0x006c3f30, t, o); }   // untested
      if (c.a(0x007199a0, o) !== 0) { h('3a44'); c.A(0x00719d40, o, 0x17); return again(o, 1, 0); }   // untested
      if (c.x(o, KIND) === 5) { h('3a5c'); return c.A(0x006d19a0, t, o); }   // untested
      if (c.a(0x00719a80, o) !== 0) {
        h('3a74');
        const x = r.ebp = c.A(0x006c6f70, t, o);
        if (x === 0 || c.a(0x00719b00, x) === 0) {
          h('3b3d');
          c.A(0x00719d40, o, 0x18);
          return again(o, 0x1c, 0);
        }
        h('3a95');
        c.A(0x00719d40, x, 5);
        again(x, 7, 0);
        const who = r.ebx = m.u32(u32(o + 4));
        const club = c.A(0x00719ff0, x);
        m.w32(u32(E - 0x8c), club);
        const his = c.A(0x00723c90, who);
        r.ebx = 0;
        if (club === his) { h('3aca'); o = r.esi = x; }
        r.ebp = t;
      }
      const boss = () => c.A(0x00753030, m.u32(u32(m.u32(u32(o + 8)) + 0x1c)));
      if (boss() !== 0 && c.x(vb(m, boss(), 4), 0x140) !== 0) {
        h('3b00');                                                      // untested
        const M2 = u32(E - 0x4c);
        c.A(0x00648d20, M2);
        m.w8(u32(E - 4), 1);
        c.A(0x00583720, M2, o, m.u32(u32(o + 4)), 0, 0);
        c.A(0x0064fd50, news, M2, m.u32(u32(o + 8)), 0);
        m.w8(u32(E - 4), 0);
      } else c.A(0x006cf120, t, m.u32(u32(o + 8)), m.u32(u32(o + 4)), o, 0);
      m.w8(u32(E - 0x8c), 0);
      if (i8(c.x(o, COUNT)) > 0) {
        // the persons given in exchange: each is offered terms by the club of
        // the first (a player's club, else his team)
        h('3b76');
        const M2 = u32(E - 0x4c), N = u32(E - 0x8c), mov = m.u32(u32(o + 4));
        let to = 0;
        do {
          const e = r.ebp = c.X(o, 0x3c, m.u32(N));
          if (to === 0) {
            to = r.edi = c.A(0x00722d30, mov);
            if (to === 0) { h('3b96'); to = r.edi = c.A(0x00723c90, mov); }
          }
          const chief = () => c.A(0x00753030, m.u32(u32(to + 0x1c)));
          if (to !== 0 && m.u32(u32(to + 0x1c)) !== 0 && chief() !== 0 && c.x(vb(m, chief(), 4), 0x140) !== 0) {
            h('3bde');                                                      // untested
            c.A(0x00648d20, M2);
            m.w8(u32(E - 4), 2);
            c.A(0x00583720, M2, o, m.u32(e), 0, 0);
            const man = c.A(0x00722090, vb(m, chief(), 4));
            c.A(0x0064f8d0, news, M2, man, 0xa, 0);
            m.w8(u32(E - 4), 0);
            m.w32(u32(M2 + 0xc), DATE_VT); m.w32(u32(M2 + 4), 0x00ab5e84); m.w32(M2, 0x00ab534c);
          } else { h('3c49'); c.A(0x006cf120, t, to, m.u32(e), o, 0); }
          m.w8(N, m.u8(N) + 1);
        } while (m.i8(N) < i8(c.x(o, COUNT)));
        r.ebp = t;
      }
      return again(o, 7, 0);
    } finally {
      done();
    }
  });

  // the message of an offer turned down, built at MSG
  function refusal(R, c, MSG) {
    const m = R.m;
    c.A(0x0074b770, MSG);
    m.w32(MSG, 0x00bf9a04);
    m.w32(u32(MSG + 4), 0x00bf99f4);
    for (const k of [0x20, 0x24, 0x28, 0x30]) m.w32(u32(MSG + k), 0);
    m.w8(u32(MSG + 0x40), 0);
  }

  // 006d1140 (thiscall; an offer, a word; ret 8): the offer turned down by
  // the person's club (state 2), looked at again in 25 days
  def(0x006d1140, 2, 'u32', (R, t, o, w) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d538);
    try {
      save(R, E - 0x50, 'ebx', 'ebp', 'esi', 'edi');
      const MSG = u32(E - 0x50);
      const r = regs(R, { ebx: t });
      const c = caller(R, E - 0x60, r);
      refusal(R, c, MSG);
      m.w32(u32(E - 4), 0);
      r.esi = o;
      const club = r.ebp = c.A(0x00719ff0, o);
      const fees = c.A(PART, null, m.u8(0x00d0d319));
      m.w32(u32(E + 4), fees);
      const x = r.edi = c.X(u32(t + 8), 0x24, m.u32(u32(o + 0x1c)));
      if (x === 0 || c.a(0x00719d10, x) !== 0) { h('12f7'); return r.eax; }   // untested
      if (club !== 0 && c.A(0x0074f5b0, club, 1) !== 0 && c.x(vb(m, c.A(0x0074f5b0, club, 1), 4), 0x140) !== 0
        && m.u8(u32(x + 0x41)) === 3) {
        h('120e');                                                      // untested
        const boss = vb(m, c.A(0x0074f5b0, club, 1), 4);
        c.A(0x0076edb0, c.under([2], () => c.A(0x00722090, boss)), 2);
      }
      c.A(0x00719d40, x, 2);
      m.w8(u32(o + 0x3f), 1);
      c.A(0x006cd740, t, x);
      const buyer = m.u32(u32(o + 8));
      if (club !== 0 && buyer !== 0) {
        h('124f');
        const news = r.ebp = c.A(PART, null, m.u8(0x00d0d30e));
        c.A(0x005824c0, MSG, x, u32(w), 1);
        c.A(0x0064fd50, news, MSG, m.u32(u32(o + 8)), 0);
      } else h('1284');                                                 // untested
      c.A(0x005824c0, MSG, x, u32(w), 0);
      c.A(0x006c1d20, t, x, MSG, 0);
      const fee = r.ebp = c.X(o, 0x30, 0, 0);
      if (c.A(0x00719ff0, o) !== 0) {
        h('12bc');
        const first = m.u8(u32(o + 0x3f)) === 0 ? 1 : 0;
        const n1 = c.under([first, fee], () => c.A(0x0074d2e0, c.A(0x00719ff0, o)));
        const n2 = c.under([n1, first, fee], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
        c.A(0x00640630, fees, m.u32(u32(o + 4)), n2, n1, first, fee);
      } else h('12eb');                                                 // untested
      return c.A(0x006cabb0, t, x, 0x19, 0);
    } finally {
      done();
    }
  });

  // 006d46d0 (thiscall; a player object, an offer of the kind 6 (a loan?);
  // ret 8): accepted when the fee, and what is paid later, are above a
  // half of his worth and his contract is longer than the offer's years
  def(0x006d46d0, 2, 'u32', (R, t, p, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); o = u32(o);
    const done = seh(R, E, 0x00a6d8a8);
    try {
      save(R, E - 0x14, 'ebp', 'esi');
      const r = regs(R, { ebp: t, esi: o });
      let c = caller(R, E - 0x1c, r);
      const club = c.A(0x00719ff0, o);
      if (club === 0 || c.A(0x0074d2e0, club) === 0 || m.u32(u32(o + 8)) === 0 || c.A(0x0074d2e0, m.u32(u32(o + 8))) === 0) {
        h('4877');                                                      // untested
        return r.eax;
      }
      save(R, E - 0x1c, 'ebx', 'edi');
      const keep = { ebx: r.ebx, edi: r.edi };
      const V = u32(E + 8), S = u32(E - 0x24), OUT = u32(E - 0x14);
      const part = f64(m, 0x00adc648);
      c = caller(R, S, r);
      r.edi = p;
      m.w32(V, div(c.A(0x0076aa90, p, 1), 2));
      const less = ra => m.w32(V, withRegs(R, r, () => ftolAt(R, S, ra, m.i32(V) * part)));
      const years = m.i8(u32(o + 0x5c));
      if (m.u8(u32(o + 0x54)) !== 0) { h('4745'); less(0x006d4754); }
      if (m.u8(u32(o + 0x5c)) === 1) { h('475e'); less(0x006d476d); }
      r.ebx = lo(r.ebx || 0, 0);
      const con = r.edi = c.X(vb(m, p, 4), 0xdc);
      let left = 0;
      if (con !== 0 && m.u16(u32(c.A(0x00547b90, con, OUT) + 6)) > m.u16(YEAR)) {
        h('47ab');
        const d = c.A(0x00547b90, con, OUT);
        m.w32(u32(E - 4), 0);
        left = r.ebx = u32(div(c.A(0x00975ee0, d, DATE), 365));
        m.w32(u32(E - 4), 0xffffffff);
        m.w32(OUT, DATE_VT);
      } else h('47f0');                                                 // untested
      Object.assign(r, keep);
      c = caller(R, E - 0x1c, r);
      const worth = m.i32(V);
      if (years + 1 > i8(left) || !(m.i32(u32(o + 0x14)) * part > worth)) { h('486b'); return c.A(0x006d1140, t, o, 0); }   // untested
      const later = m.i32(u32(o + 0x58));
      m.w32(V, later);
      if (later < 0) h('4851');                                         // untested
      if (later < 0 || later * part > worth) { h('4839'); return c.A(0x006d3960, t, o, 0); }
      h('4872');                                                        // untested
      return c.A(0x006d1140, t, o, 0);
    } finally {
      done();
    }
  });

  // 006d3d60 (thiscall; a player object, an offer, a word; ret 0xc): the
  // person's club looks at the offer against its asking price (00680150):
  // accepted from nearly all of it on, turned down when it is far below
  // (by the squad status of his contract), else another price is named (a
  // new offer: 007141c0, 006ccf10). Its frame is aligned to 8 bytes (A).
  def(0x006d3d60, 3, 'u32', (R, t, p, o, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); o = u32(o);
    save(R, E, 'ebp');
    const A = u32((E - 4) & ~7);
    const done = seh(R, A, 0x00a6d896);
    try {
      const S = u32(A - 0x48);
      save(R, A - 0x3c, 'ebx', 'esi', 'edi');
      m.w32(u32(S + 0x18), t);
      const r = regs(R, { ebx: p, ebp: u32(E - 4) });
      const c = caller(R, S, r);
      const con = c.X(vb(m, p, 4), 0xdc);
      let f = f64(m, 0x00adb5f0);
      r.edi = o;
      w64(m, u32(S + 0x30), f);
      m.w32(u32(S + 0x1c), con);
      m.w8(u32(S + 0x13), 0);
      const turnDown = () => c.A(0x006d1140, t, o, 0);
      const from = r.esi = c.A(0x00719ff0, o);
      if (from === 0 || c.A(0x0074d2e0, from) === 0) { h('3dca'); turnDown(); }   // untested
      const nation = r.esi = c.A(0x0074d2e0, from);
      if (c.A(0x00753030, nation) !== 0 && c.A(0x00722090, vb(m, c.A(0x00753030, nation), 4)) !== 0) {
        h('3e04');                                                      // untested
        const boss = () => c.A(0x00722090, vb(m, c.A(0x00753030, nation), 4));
        const b = boss();
        if ((m.u8(u32(b + 0xa2)) !== 0 || m.i16(u32(b + 0xa0)) === -2) && (m.u8(u32(boss() + 0xb4)) & 8) !== 0
          && c.x(o, COUNT) !== 0) return turnDown();
      }
      const buyer = c.under([0, 1, 1], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
      const ask = i32(c.A(0x00680150, p, nation, buyer, 0, 1, 1));
      m.w32(u32(S + 0x14), ask);
      const rich = nation !== 0 ? m.u32(u32(nation + 0xd0)) : 0;
      if (rich !== 0 && c.x(rich, 0x94) === 0) no(0x006d3e9d);
      if (c.x(o, KIND) === 7) no(0x006d3f47);
      if (c.x(o, KIND) === 5) no(0x006d4167);
      const accept = () => c.A(0x006d3960, t, o, 0);
      const quiet = (flag & 0xff) !== 0;
      if (c.a(0x00719fa0, o) !== 0 || m.u8(u32(o + 0x41)) === 3) {
        h('4333');
        return quiet ? r.eax : accept();
      }
      const off = r.esi = i32(c.X(o, 0x18, 0));
      w64(m, u32(S + 0x20), off);
      w64(m, u32(S + 0x28), ask);
      const near = !(off < ask * f64(m, 0x00bee8d0)) || i32(ask - off) <= 0x3e8;
      if (near && !quiet) { h('433e'); return accept(); }
      if (con !== 0) {
        const k = i8(c.x(con, 0x20));
        const two = { 1: [0x00af0f60, 0x00afbe08], 2: [0x00ab5ec8, 0x00beda10], 3: [0x00bee850, 0x00ae87d8],
          4: [0x00ab6eb0, 0x00ab5ec8], 5: [0x00bee850, 0x00af0f60], 6: [0x00ab6eb0, 0x00ab5ec8] }[k];
        h('43c1:' + k);
        if (two || k === 7) {
          f = f64(m, two ? two[c.x(p, 0x44) !== 0 ? 0 : 1] : 0x00adb5f0);
          w64(m, u32(S + 0x30), f);
        }
      } else h('4449');                                                 // untested
      if (c.x(o, KIND) === 9) { h('44e7:9'); return turnDown(); }       // untested
      if (ask * f > off && i32(off + 0x186a0) < ask) { h('44e7'); return turnDown(); }
      if (m.u8(u32(o + 0x41)) !== 0) { h('4479'); return turnDown(); }
      if (quiet) { h('44f3'); return r.eax; }                           // untested
      h('4487');
      const q = c.A(NEW, null, 0x98);
      m.w32(u32(S + 0x28), q);
      m.w32(u32(A - 4), 1);
      const n = r.esi = q !== 0 ? c.A(0x00715560, q) : 0;
      m.w32(u32(A - 4), 0xffffffff);
      c.X(n, 0x14, o);
      c.A(0x007141c0, n);
      return c.A(0x006ccf10, t, o, n);
    } finally {
      done();
    }
  });

  // 005dba10 (thiscall on the contract items' registry; a person's record,
  // an item, a byte, a byte; ret 0x10): the item put into the person's
  // list +0x54, in the place of one of the same club
  def(0x005dba10, 4, 'u32', (R, t, per, it, tell, last) => {
    const m = R.m, E = R.sp;
    t = u32(t); per = u32(per); it = u32(it);
    const done = seh(R, E, 0x00a622a8);
    try {
      save(R, E - 0x58, 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(E - 0x54), t);
      const D = u32(E - 0x44);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), 0);
      m.w32(u32(E - 4), 0);
      const r = regs(R, { ebp: 0 });
      const c = caller(R, E - 0x68, r);
      const reg = c.A(PART, null, m.u8(0x00d0d312));
      r.edi = it;
      m.w32(u32(E - 0x58), reg);
      const k = m.i32(u32(it + 0xc));
      if (k > -1) r.ebp = c.A(0x006c3330, reg, k); else h('ba79');      // untested
      r.esi = per;
      const l = r.ebx = u32(per + 0x54);
      if (m.i8(l) > 0x78) no(0x005dba8b);
      if (c.x(vb(m, per, 4), 0x140) !== 0) no(0x005dbb36);
      const CUR = u32(l + 0xc);
      m.w32(CUR, m.u32(u32(l + 4)));
      for (;;) {
        const n = m.u32(CUR);
        if (n === 0) break;
        const x = m.u32(n);
        m.w32(CUR, m.u32(u32(n + 4)));
        if (x === 0) { h('bbaf'); break; }                              // untested
        const con = m.u32(u32(x + 4));
        if (con === 0 || m.u32(u32(con + 8)) !== m.u32(u32(m.u32(u32(it + 4)) + 8))) continue;
        h('bbcb');                                                      // untested
        c.A(0x005db860, l, x);
        break;
      }
      c.A(0x005db8f0, l, it, 0);
      if (c.x(vb(m, per, 4), 0x140) !== 0) no(0x005dbbf9);
      r.ebx = lo(l, tell);
      if ((tell & 0xff) !== 0) {
        c.A(0x005da7f0, t, per, m.u32(u32(E + 0x10)));
        c.A(0x006c7050, reg, vb(m, per, 4), it);
      } else h('bc9c');                                                 // untested
      return r.eax;
    } finally {
      done();
    }
  });

  // 006c7050 (thiscall on the manager; a person, a contract item; ret 8):
  // the offer the item is of goes on to its next state
  def(0x006c7050, 2, 'u32', (R, t, who, it) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); it = u32(it);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { ebx: t, edi: it });
    const k = r.eax = m.u32(u32(it + 0xc));
    if (i32(k) <= -1 || i32(k) >= m.i32(u32(t + 0x10))) { h('7132'); return k; }   // untested
    save(R, E - 8, 'esi');
    const c = caller(R, E - 0xc, r);
    const o = r.esi = c.X(u32(t + 8), 0x24, k);
    if (o === 0) { h('7131'); return 0; }                               // untested
    const con = () => c.A(0x00a40114, null, m.u32(u32(it + 4)), 0, 0x00d15d18, 0x00d15dc0, 0);
    if (c.a(0x00719a80, o) !== 0) {
      h('708d');
      const x = con();
      if (x !== 0) m.w8(u32(x + 0x3c), m.u8(u32(x + 0x3c)) & 0xfe);
    }
    if (c.x(o, KIND) === 6) {
      h('70ba');
      const x = con();
      if (x !== 0) m.w8(u32(x + 0x3c), m.u8(u32(x + 0x3c)) | 1);
    }
    if (who !== m.u32(u32(o + 4))) { h('70e3'); return r.eax; }         // untested
    const st = m.u8(u32(o + 0x24));
    if (st === 5) c.A(0x00719d40, o, 7);
    else if (st === 6) { h('70f4'); c.A(0x00719d40, o, 8); }            // untested
    if (c.x(o, COUNT) === 0) { h('7108'); c.A(0x00719d40, o, 8); } else h('7111');   // untested
    if (c.a(0x00719a80, o) !== 0) {
      const x = c.A(0x006c6f70, t, o);
      if (x !== 0) { h('7128'); c.A(0x00719d40, x, 8); }
    }
    return r.eax;
  });

  // 005822e0 (thiscall on the message of an offer accepted; an offer, a
  // word; ret 8); al = 1
  def(0x005822e0, 2, 'u32', (R, t, o, w) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o });
    const c = caller(R, E - 8, r);
    m.w32(u32(t + 0x20), m.u32(u32(o + 4)));
    m.w32(u32(t + 0x24), m.u32(u32(o + 8)));
    const kind = c.x(o, KIND);
    m.w8(u32(t + 0x2c), kind === 2 ? 1 : kind);
    m.w16(u32(t + 0x2e), w & 0xffff);
    const club = c.A(0x00719ff0, o);
    m.w32(u32(t + 0x28), club);
    if (club !== 0 && c.x(m.u32(u32(club + 0x1c)), 0x1c) !== 0) {
      h('232b');                                                        // untested
      m.w32(u32(t + 0x30), c.A(0x00722d60, m.u32(u32(t + 0x20))));
    } else m.w32(u32(t + 0x30), 0);
    if (m.u32(u32(t + 0x28)) === 0 && m.u32(u32(t + 0x30)) === 0) { h('234d'); return 0; }   // untested
    m.w8(u32(t + 0x34), m.u8(u32(o + 0x3f)) === 0 ? 1 : 0);
    return lo(club, 1);
  });
  // 00582370 (its vf 4; a text state)
  def(0x00582370, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: st }));
    const f = k => m.u32(u32(t + k)), b = k => c.a(0x00974400, st, m.u8(u32(t + k)));
    const ok = c.a(0x0072c4d0, DB, f(0x20), st, 0) !== 0
      && c.a(0x007388a0, DB, f(0x24), st, 0, 0) !== 0
      && c.a(0x007388a0, DB, f(0x28), st, 0, 0) !== 0
      && b(0x2c) !== 0
      && c.a(0x00974410, st, m.u16(u32(t + 0x2e))) !== 0
      && c.a(0x00738360, DB, f(0x30), st) !== 0
      && b(0x34) !== 0;
    if (!ok) h('238d');                                                 // untested
    return lo(c.r.eax, ok ? 1 : 0);
  });
  // 005824b0 (its vf 0x20)
  def(0x005824b0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x34)) === 0 ? 1 : 0x25));
  // 00522d60 (vf 0x64 of a contract offer; ret 4): its kind +0x45
  def(0x00522d60, 1, 'u32', (R, t, k) => { R.m.w8(u32(u32(t) + 0x45), k & 0xff); return lo(eaxIn(R), k); });

  // ---- an offer copied, a new offer --------------------------------------------

  // 007153b0 (thiscall on a list of players in exchange; another, a filter
  // or 0, an order or 0; ret 0xc): its entries (three dwords) taken over
  def(0x007153b0, 3, 'u32', (R, t, src, pick, order) => {
    const m = R.m, E = R.sp;
    t = u32(t); src = u32(src);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t });
    const c = caller(R, E - 0x14, r);
    c.X(t, 0x18, 1, 1);
    r.edi = src;
    const I = u32(E - 4);
    m.w8(I, 0);
    if (m.i8(u32(src + 8)) > 0) {
      r.ebx = u32(pick);
      let i = 0;
      do {
        const e = r.esi = c.X(src, 0x1c, m.u32(I));
        const v = [0, 4, 8].map(k => m.u32(u32(e + k)));
        if (u32(pick) === 0 || (h('53e7'), (c.A(u32(pick), null, ...v) & 0xff) !== 0)) c.X(t, 4, ...v);   // untested: a filter
        m.w8(I, ++i);
        r.eax = lo(r.eax, i);
      } while (i8(i) < m.i8(u32(src + 8)));
    }
    if (u32(order) !== 0) {                                             // untested
      h('543d');
      const p = m.u32(u32(t + 4)), n = m.i8(u32(t + 8));
      if (p !== 0 && n >= 2) c.A(0x00a4010e, null, p, n, 0xc, u32(order));
    }
    return r.eax;
  });
  // 00719a10 (thiscall on an offer; another; ret 4): its fields taken over
  def(0x00719a10, 1, 'u32', (R, t, o) => {
    const m = R.m;
    t = u32(t); o = u32(o);
    for (const k of [4, 8, 0xc, 0x14, 0x1c, 0x20, 0x28]) m.w32(u32(t + k), m.u32(u32(o + k)));
    for (const k of [0x18, 0x24, 0x2c, 0x3c, 0x3d, 0x3e, 0x3f, 0x40, 0x41]) m.w8(u32(t + k), m.u8(u32(o + k)));
    return t;
  });
  // 00715470 (vf 0x14 of an offer with clauses; another offer; ret 4): it
  // and its clauses taken over
  def(0x00715470, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: o, edi: t }));
    c.A(0x00719a10, t, o);
    if (c.X(o, 0x40) !== 0) c.A(0x007153b0, u32(t + 0x54), c.under([0, 0], () => c.X(o, 0x40)), 0, 0);
    else h('549d');                                                     // untested
    for (const [slot, k, n] of [[0x48, 0x60, 4], [0x4c, 0x64, 1], [0x50, 0x68, 4], [0x54, 0x6c, 1], [0x58, 0x70, 4], [0x5c, 0x74, 1],
      [0x60, 0x78, 4], [0x64, 0x7c, 1], [0x68, 0x80, 1], [0x6c, 0x84, 4], [0x70, 0x88, 1], [0x74, 0x8c, 4], [0x78, 0x94, 4],
      [0x80, 0x90, 1], [0x84, 0x91, 1]]) {
      const v = c.X(o, slot);
      if (n === 4) m.w32(u32(t + k), v); else m.w8(u32(t + k), v & 0xff);
    }
    return t;
  });

  // 00726c80 (vf 0x100, thiscall on a person's base): an offer's index
  // onto the person's list
  def(0x00726c80, 1, 'u32', (R, p) => C(R, R.sp - 0xc, null, 0x00726ca0, u32(p - 0x30), u32(R.sp + 4), 1));

  // 00581b10 (vf 0x20 of the message of a new offer): whom it is told to
  def(0x00581b10, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u8(u32(u32(t) + 0x70)) !== 0) { h('1b17'); return lo(eaxIn(R), m.u8(u32(u32(t) + 0x71)) === 0 ? 0x26 : 6); }   // untested
    return lo(eaxIn(R), 6);
  });

  // 00586770 (thiscall on the message of a new offer; an offer, a byte, a
  // byte; ret 0xc): what it says of the offer
  def(0x00586770, 3, 'u32', (R, t, o, own, back) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 0xc, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o });
    const c = caller(R, E - 0x18, r);
    const f = k => m.u32(u32(t + k)), F = (k, v) => m.w32(u32(t + k), v);
    const b = k => m.u8(u32(t + k)), B8 = (k, v) => m.w8(u32(t + k), v & 0xff);
    B8(0x6e, 0);
    const kind = c.x(o, KIND);
    B8(0x20, kind);
    F(0x24, m.u32(u32(o + 4)));
    F(0x28, m.u32(u32(o + 8)));
    F(0x34, m.u32(u32(o + 0x1c)));
    F(0x38, m.u32(u32(o + 0x20)));
    B8(0x44, own);
    F(0x3c, m.u32(u32(o + 0x14)));
    B8(0x45, m.u8(u32(o + 0x18)));
    const swap = m.u8(u32(o + 0x3c));
    r.ebx = lo(r.ebx || 0, swap);
    B8(0x46, swap !== 0 ? 1 : 0);
    B8(0x47, m.u8(u32(o + 0x3d)));
    B8(0x70, m.u8(u32(o + 0x3f)) === 0 ? 1 : 0);
    B8(0x48, 0);
    if (kind === 3) h('67d9');                                          // untested
    r.eax = kind === 3 ? u32(m.i16(u32(o + 0x54))) : 0;
    save(R, E - 0x18, 'ebp');
    const ebp0 = r.ebp;
    r.ebp = 0;
    c.esp = E - 0x1c;
    m.w16(u32(t + 0x6a), r.eax & 0xffff);
    m.w16(u32(t + 0x6c), 0);
    const HALF = u32(E + 8);
    let small = 1;
    if (c.x(f(0x24), 0x138) !== 0 && f(0x28) !== 0 && c.A(0x0074d2e0, f(0x28)) !== 0) {
      const boss = () => c.A(0x00753030, c.A(0x0074d2e0, f(0x28)));
      if (boss() !== 0) {
        const q = boss(), who = r.ebp = q !== 0 ? vb(m, q, 4) : 0;
        const per = c.A(0x00722030, f(0x24));
        r.ebx = per;
        const w = i16(c.A(0x00754570, c.A(0x0074d2e0, f(0x28))));
        const half = div(w, 2);
        m.w32(HALF, half);
        r.eax = u32(half);
        if (i16(c.A(0x007237a0, vb(m, per, 4), who, 1)) >= half) { h('6881'); small = 0; } else h('6885');
      } else h('6820');                                                 // untested
    } else h('67f9');                                                   // untested
    B8(0x71, small);
    const club = c.A(0x00719ff0, o);
    F(0x2c, club);
    if (club !== 0 && c.x(m.u32(u32(club + 0x1c)), 0x1c) !== 0) {
      h('68a9');                                                        // untested
      F(0x30, m.u32(u32(m.u32(u32(f(0x2c) + 0x1c)) + 0x138)));
    } else F(0x30, 0);
    if (b(0x20) === 5) {                                                // untested
      h('68c9');
      r.ebx = m.u32(u32(o + 0x14));
      F(0x40, c.A(0x00522d20, o) + r.ebx);
    } else F(0x40, c.X(o, 0x30, u32(t + 0x6e), 1));
    let i = 0;
    r.ebx = lo(r.ebx, 0);
    m.w8(HALF, 0);
    if (i8(c.x(o, COUNT)) > 0) {
      h('68f4');
      const l = r.ebp = u32(t + 0x54);
      do {
        const e = c.X(o, ITEM, m.u32(HALF));
        c.X(l, 4, m.u32(e));
        i++;
        r.ebx = lo(r.ebx, i);
        m.w8(HALF, i);
      } while (i8(i) < i8(c.x(o, COUNT)));
    }
    r.ebp = ebp0;
    c.esp = E - 0x18;
    B8(0x1e, b(0x1e) | 8);
    if (b(0x44) !== 0 && b(0x46) === 0) {
      if (b(0x20) === 7) h('6939');                                     // untested
      B8(0x1c, b(0x20) === 7 ? 0xfd : 0xfe);
      B8(0x1d, back);
    } else {
      B8(0x1c, 0xff);
      B8(0x1d, 0);
    }
    r.ebx = 0;
    if (b(0x46) !== 0 && f(0x2c) !== 0 && c.a(0x00722520, null, c.X(f(0x24), 0x9c)) !== 0) {
      const con = r.edi = c.X(f(0x24), 0xe4, f(0x2c)), OUT = u32(E - 8);
      const until = () => c.A(0x00547b90, con, OUT);
      let e = con !== 0 ? until() : 0;
      if (e !== 0 && cmpDay(m, NOW - 4, m.u16(u32(e + 4)), m.u16(u32(e + 6))) < 0) {
        h('69d2');
        e = until();
        m.w16(u32(t + 0x52), m.u16(u32(e + 6)));
        m.w16(u32(t + 0x50), m.u16(u32(e + 4)));
      } else {
        h('69f0');
        m.w16(u32(t + 0x52), 0x76c);
        m.w16(u32(t + 0x50), 0);
      }
    }
    B8(0x60, 0);
    F(0x64, 0);
    if (c.X(f(0x24), 0x84) !== 0 && m.u32(u32(c.X(f(0x24), 0x84) + 0x20)) === 0xa) {
      h('6a21');                                                        // untested
      B8(0x60, b(0x60) | 1);
      F(0x64, c.A(0x0074d2f0, c.X(f(0x24), 0x84)));
    }
    B8(0x6f, 0);
    F(0x74, 0);
    const X1 = u32(E + 4), X2 = u32(E - 0xc);
    m.w32(X1, 0);
    m.w32(X2, 0);
    if (f(0x2c) !== 0 && c.A(0x007220f0, f(0x24)) !== 0 && c.x(c.A(0x007220f0, f(0x24)), 0x50, X1, X2) !== 0) {
      h('6a83');
      const team = k => c.A(0x0074d2e0, f(k));
      B8(0x6f, team(0x28) === m.u32(X1) ? 1 : team(0x28) !== m.u32(X2) ? 4 : 2);
      const l = team(0x2c) === m.u32(X1) ? m.u32(X2) : m.u32(X1);
      F(0x74, m.i8(u32(l + 0x60)) > 0 ? c.X(u32(l + 0x58), 0x24, 0) : 0);
      return f(0x74);
    }
    return r.eax;
  });

  // ---- an offer's state, its place in the lists -----------------------------------

  const w16 = (m, a) => m.u16(u32(a));
  // a date with its time of the day (+8): copied, compared
  const copyTime = (m, to, from) => {
    const v = [m.u16(u32(from + 6)), m.u16(u32(from + 4)), m.u8(u32(from + 8))];
    m.w16(u32(to + 6), v[0]);
    m.w16(u32(to + 4), v[1]);
    m.w8(u32(to + 8), v[2]);
  };
  const cmpTime = (m, a, b) => Math.sign(m.u16(u32(a + 6)) - m.u16(u32(b + 6)))
    || Math.sign(m.i16(u32(a + 4)) - m.i16(u32(b + 4))) || Math.sign(m.i8(u32(a + 8)) - m.i8(u32(b + 8)));
  // 00719d40 (thiscall on an offer; a state; ret 4): the state set; the end
  // of an offer (2, 3, 0xf, 0x10) also told to the club's shortlist
  def(0x00719d40, 1, 'u32', (R, o, st) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a72b5e);
    try {
      save(R, E - 0xc, 'ebx', 'esi');
      const r = regs(R, { esi: o, eax: 1 });
      const c = caller(R, E - 0x14, r);
      let reg;
      if ((m.u8(0x00d54cd8) & 1) === 0) {
        h('9d68');                                                      // untested
        m.w32(0x00d54cd8, m.u32(0x00d54cd8) | 1);
        m.w32(u32(E - 4), 0);
        reg = c.A(PART, null, m.u8(REG));
        m.w32(0x00d54cd4, reg);
        m.w32(u32(E - 4), 0xffffffff);
      } else reg = m.u32(0x00d54cd4);
      st &= 0xff;
      r.ebx = lo(r.ebx || 0, st);
      if (st === 0x14) { h('9dee'); m.w8(u32(E + 4), m.u8(u32(o + 0x24))); }   // untested
      if (st === 0x10) { h('9dd2'); c.A(0x0067e1a0, reg, o); }          // untested
      if (st === 2 || st === 3 || st === 0xf) {
        const was = m.u8(u32(o + 0x24));
        if (was !== 0xf && was !== 2 && was !== 3 && was !== 0x14) { h('9dbb'); c.A(0x0067e1a0, reg, o); } else h('9dd8');   // untested
      }
      m.w8(u32(o + 0x24), st);
      return r.eax;
    } finally {
      done();
    }
  });
  // 0067e1a0 (thiscall on the clubs' shortlists; an offer; ret 4): the
  // club's entry of the person is free of the offer
  def(0x0067e1a0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebp', 'edi');
    const r = regs(R, { ebp: t, edi: o });
    const c = caller(R, E - 8, r);
    if (o === 0) { h('e1aa'); return r.eax; }                           // untested
    if (c.x(o, KIND) === 7 && m.u8(u32(o + 0x54)) !== 0) { h('e1b7'); return r.eax; }   // untested
    save(R, E - 8, 'ebx');
    const club = r.ebx = m.u32(u32(o + 8));
    if (club === 0) { h('e1c4'); return r.eax; }                        // untested
    save(R, E - 0xc, 'esi');
    c.esp = E - 0x10;
    const n = r.esi = c.A(0x0074d2e0, club);
    const who = m.u32(u32(o + 4));
    if (n === 0) { h('e1d2'); return n; }                               // untested
    r.edi = who;
    if (who === 0) { h('e1d9'); return n; }                             // untested
    const e = c.A(0x0067b570, t, n, who, 0);
    if (e === 0) {
      h('e1ea');                                                        // untested
      c.A(0x0074ecf0, club, 1);
      return c.A(0x0067b830, t, who, n);
    }
    m.w32(u32(e + 0x20), 0xffffffff);
    m.w32(u32(e + 0x14), 0xffffffff);
    m.w8(u32(e + 0x27), 0);
    m.w8(u32(e + 0x24), 0);
    c.A(0x0067b830, t, who, n);
    m.w8(u32(n + 0xa5), m.u8(u32(n + 0xa5)) | 4);
    return r.eax;
  });

  // the two clubs a person of two clubs belongs to (vf 0x50 of 007220f0),
  // written at a and b; 0 when there are none
  function twoClubs(R, c, who, a, b) {
    return c.x(c.A(0x007220f0, who), 0x50, a, b) !== 0;
  }
  // 00719a80 (thiscall on an offer): al = 1 for an offer of a third club
  // for a person who belongs to two
  def(0x00719a80, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: o });
    const c = caller(R, E - 0xc, r);
    const A = u32(E - 8), B1 = u32(E - 4), who = m.u32(u32(o + 4));
    m.w32(A, 0);
    m.w32(B1, 0);
    if (who === 0) { h('9a9b'); return lo(r.eax, 0); }                  // untested
    if (c.A(0x007220f0, who) === 0) return 0;
    if (!twoClubs(R, c, who, A, B1)) return lo(r.eax, 0);
    const club = () => m.u32(u32(o + 8));
    if (club() === 0) { h('9ae3'); return lo(r.eax, 1); }               // untested
    if (c.A(0x0074d2e0, club()) === m.u32(A)) { h('9ad3'); return lo(r.eax, 0); }
    if (c.A(0x0074d2e0, club()) === m.u32(B1)) { h('9ae1'); return lo(r.eax, 0); }
    h('9ae3');
    return lo(r.eax, 1);
  });
  // 007199a0 (thiscall on an offer): al = 1 when the club that offers is
  // one of the person's two
  def(0x007199a0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: o });
    const c = caller(R, E - 0xc, r);
    const A = u32(E - 8), B1 = u32(E - 4);
    const q = c.A(0x007220f0, m.u32(u32(o + 4)));
    m.w32(A, 0);
    m.w32(B1, 0);
    if (q === 0) return 0;
    if (c.x(q, 0x50, A, B1) === 0) return lo(r.eax, 0);
    const club = () => m.u32(u32(o + 8));
    if (club() === 0) { h('99dc'); return lo(r.eax, 0); }               // untested
    if (c.A(0x0074d2e0, club()) === m.u32(A) || c.A(0x0074d2e0, club()) === m.u32(B1)) { h('99f7'); return lo(r.eax, 1); }   // untested
    return lo(r.eax, 0);
  });
  // 006c6f70 (thiscall on the manager; an offer; ret 4): the person's other
  // club's part of the same transfer, or 0
  def(0x006c6f70, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 8, 'ebx', 'esi');
    const r = regs(R, { ebx: t, esi: o });
    const c = caller(R, E - 0x10, r);
    const A = u32(E - 4), B1 = u32(E - 8);
    m.w32(A, 0);
    m.w32(B1, 0);
    if (o === 0) return 0;
    const who = m.u32(u32(o + 4));
    if (who === 0 || c.A(0x007220f0, who) === 0 || !twoClubs(R, c, who, A, B1)) { h('7044'); return 0; }   // untested
    save(R, E - 0x10, 'edi');
    c.esp = E - 0x14;
    const from = () => c.A(0x00719ff0, o);
    let other;
    if (from() !== 0 && c.A(0x0074d2e0, from()) === m.u32(B1)) other = A;
    else if (from() !== 0 && c.A(0x0074d2e0, from()) === m.u32(A)) { h('7031'); other = B1; }
    else { h('7039'); return 0; }                                       // untested
    const buyer = r.edi = m.u32(u32(o + 8));
    r.esi = who;
    const a = c.A(0x004027d0, m.u32(other), 0);
    return c.A(0x006c6060, t, who, buyer, a);
  });

  // 006cab10 (thiscall, this unused; an offer, a person or 0; ret 8): the
  // offer's index off its person's list and off the club's
  def(0x006cab10, 2, 'u32', (R, _, o, who) => {
    const m = R.m, E = R.sp;
    o = u32(o); who = u32(who);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: o, edi: who });
    const c = caller(R, E - 8, r);
    const I = u32(E + 8);
    if (who !== 0) h('ab1e');                                           // untested
    if (who === 0 || m.u32(u32(o + 4)) === who) {
      c.X(m.u32(u32(o + 4)), 0x104, m.u32(u32(o + 0x1c)));
      const club = m.u32(u32(o + 8));
      if (m.u8(u32(club + 0x24)) === 0) {
        m.w32(I, m.u32(u32(o + 0x1c)));
        c.A(0x006c95e0, u32(c.A(0x0074d2e0, club) + 0x114), I);
      } else h('ab58');                                                 // untested
      if (m.u32(u32(o + 4)) === who) { h('aba4'); return r.eax; }       // untested
    }
    save(R, E - 8, 'ebx');
    c.esp = E - 0xc;
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (i8(c.x(o, COUNT)) <= 0) return r.eax;
    h('ab6f');                                                          // untested
    do {
      const e = c.X(o, ITEM, m.u32(I));
      if (who === 0 || m.u32(e) === who) c.X(m.u32(e), 0x104, m.u32(u32(o + 0x1c)));
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
    } while (i8(i) < i8(c.x(o, COUNT)));
    return r.eax;
  });
  // 006c7e10 (thiscall, this unused; an offer; ret 4): the offer's index
  // onto the lists of its person, its club and the persons in exchange
  def(0x006c7e10, 1, 'u32', (R, _, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: o });
    const c = caller(R, E - 8, r);
    const I = u32(E + 4);
    c.X(m.u32(u32(o + 4)), 0x100, m.u32(u32(o + 0x1c)));
    const club = m.u32(u32(o + 8));
    if (m.u8(u32(club + 0x24)) === 0) {
      m.w32(I, m.u32(u32(o + 0x1c)));
      c.A(0x006c5840, u32(c.A(0x0074d2e0, club) + 0x114), I, 1);
    } else h('7e4d');                                                   // untested
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (i8(c.x(o, COUNT)) <= 0) return r.eax;
    h('7e60');
    do {
      const e = c.X(o, ITEM, m.u32(I));
      c.X(m.u32(e), 0x100, m.u32(u32(o + 0x1c)));
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
    } while (i8(i) < i8(c.x(o, COUNT)));
    return r.eax;
  });
  // 006cee80 (thiscall; an offer; ret 4): the offer taken out of all lists
  // of the manager, then deleted (vf 0xc of the list with the last byte 1)
  def(0x006cee80, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, esi: o });
    const c = caller(R, E - 0xc, r);
    const k = m.i32(u32(o + 0x28));
    if (k >= 0 && k < m.i32(u32(t + 0x20))) {
      const l = r.edi = u32(t + 0x18);
      const x = c.X(l, 0x24, k);
      if (x !== 0 && m.u32(u32(x + 4)) === m.u32(u32(o + 4)) && m.u32(u32(x + 8)) === m.u32(u32(o + 8))) {
        h('eeba');
        c.X(l, 0xc, 0, m.u32(u32(o + 0x28)), 1);
      } else h('eec9');                                                 // untested
    }
    save(R, E - 0xc, 'ebx');
    c.esp = E - 0x10;
    r.ebx = 0;
    for (let i = 0; i < i8(c.x(o, COUNT)); r.ebx = ++i) {
      // the men offered with him: this offer out of what each has on him
      h('eed7');
      const e = r.edi = c.X(o, 0x3c, i);
      const his = () => c.A(0x00722030, m.u32(e));
      if (e === 0 || m.u32(e) === 0 || his() === 0) { h('ef27'); continue; }
      const l = u32(his() + 0x54), CUR = u32(l + 0xc);
      m.w32(CUR, m.u32(u32(l + 4)));
      for (let n; (n = m.u32(CUR)) !== 0;) {
        const x = m.u32(n);
        m.w32(CUR, m.u32(u32(n + 4)));
        if (x === 0) break;                                             // untested
        if (m.u32(u32(x + 0xc)) !== m.u32(u32(o + 0x1c))) continue;
        h('ef1f');
        c.A(0x005db860, l, x);
        break;
      }
    }
    const N = u32(t + 0x444);
    r.eax = m.u32(N);
    if (m.i32(N) > 0) {
      const l = r.edi = u32(t + 0x43c);
      let i = 0;
      do {
        if (c.X(l, 0x24, i) === o) { h('ef54'); c.X(l, 0xc, 0, i, 1); }
        r.ebx = ++i;
        r.eax = m.u32(N);
      } while (i < m.i32(N));
    }
    const per = c.A(0x00722030, m.u32(u32(o + 4)));
    r.ebx = (R.regs || {}).ebx;
    c.esp = E - 0xc;
    if (per !== 0) {
      const l = u32(c.A(0x00722030, m.u32(u32(o + 4))) + 0x54), CUR = u32(l + 0xc);
      m.w32(CUR, m.u32(u32(l + 4)));
      for (;;) {
        const n = m.u32(CUR);
        if (n === 0) break;
        const x = m.u32(n);
        m.w32(CUR, m.u32(u32(n + 4)));
        if (x === 0) { h('efa1'); break; }                              // untested
        if (m.u32(u32(x + 0xc)) !== m.u32(u32(o + 0x1c))) continue;
        h('efab');
        c.A(0x005db860, l, x);
        break;
      }
    } else h('ef76');                                                   // untested
    c.A(0x006cab10, t, o, 0);
    const id = m.u32(u32(o + 0x1c));
    m.w32(u32(o + 4), 0);
    c.X(u32(t + 8), 0xc, 0, id, 1);
    // eax: the list's array, left by its set (0073a6d0 / 0079e770)
    return m.u32(u32(t + 0xc));
  });

  // 006c59b0 (thiscall on a list of pointers; an order, first, last or -1;
  // ret 0xc): the entries sorted (qsort)
  def(0x006c59b0, 3, 'u32', (R, l, order, a, b) => {
    const m = R.m, E = R.sp;
    l = u32(l);
    save(R, E, 'esi');
    const p = m.u32(u32(l + 4)), c = caller(R, E - 4, regs(R, { esi: p }));
    if (p === 0) { h('59b6'); return c.r.eax; }                         // untested
    const part = i32(a) !== -1 && i32(b) !== -1;
    const n = part ? i32(b - a + 1) : m.i32(u32(l + 8));
    if (n < 2) return u32(n);
    h('59d2');                                                          // untested
    return c.A(0x00a4010e, null, part ? u32(p + 4 * a) : p, n, 4, u32(order));
  });
  // 006c7e90 (thiscall on the manager; an offer, a date; ret 8): the offer
  // looked at again on the date: into the list of its day (sixty lists of
  // 16 bytes from +0x70), and into today's when it is of today
  def(0x006c7e90, 2, 'u32', (R, t, o, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); date = u32(date);
    save(R, E - 4, 'esi', 'edi');
    m.w32(u32(E - 4), t);
    const r = regs(R, { esi: t, edi: o });
    const c = caller(R, E - 0xc, r);
    if (m.u32(u32(o + 0x1c)) === 0xffffffff) { h('7ea1'); return r.eax; }   // untested
    const Y = u32(t + 0x43a), DY = u32(t + 0x438);
    if (m.u16(Y) === 0x76c && m.u16(DY) === 0) { h('7eb2'); return r.eax; }   // untested
    save(R, E - 0xc, 'ebx', 'ebp');
    c.esp = E - 0x14;
    r.eax = lo16(r.eax, m.u16(u32(o + 0x36)));
    const at0 = r.ebp = u32(o + 0x30), l = u32(t + 0x43c), N = u32(t + 0x444);
    if (m.u16(u32(o + 0x36)) === m.u16(Y) && m.u16(u32(o + 0x34)) === m.u16(DY)) {
      let i = m.i32(u32(t + 0x44c));
      if (i < m.i32(N)) {
        h('7eed');
        r.esi = l;
        do {
          r.edi = u32(i);
          const x = r.ebx = c.X(l, 0x24, i);
          if (x === o) { h('7f03'); c.X(l, 0xc, 0, i, 1); }
          if (x !== 0 && c.a(0x00435020, u32(x + 0x30), at0) !== 0) { h('7f2f'); break; }
          i++;
        } while (i < m.i32(N));
        r.esi = t;
      }
      r.edi = o;
    }
    copyTime(m, at0, date);
    const base = m.u8(u32(t + 0x430));
    const d = c.A(0x00975ee0, at0, u32(t + 0x434));
    let k = i8(d + base);
    if (k >= 0x3c) { h('7f6e'); k = i8(k - 60 * Math.trunc((k & 0xff) / 60)); }
    if (k < 0) { h('7f87'); k = 0; }                                    // untested
    r.ebx = lo(d, k);
    c.A(0x006c5840, u32(t + 16 * (k + 7)), u32(o + 0x1c), 1);
    if ((k & 0xff) === m.u8(u32(t + 0x430))) {
      h('7fa7');
      r.ebx = l;
      c.X(l, 4, o);
      c.A(0x006c59b0, l, 0x006c2650, m.u32(u32(t + 0x44c)), i32(m.i32(N) - 1));
    }
    return r.eax;
  });
  // 006cabb0 (thiscall; an offer, days, further days; ret 0xc): the offer
  // looked at again after so many days
  def(0x006cabb0, 3, 'u32', (R, t, o, days, more) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6ce28);
    try {
      save(R, E - 0x24, 'esi');
      const D = u32(E - 0x24);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), 0);
      m.w32(u32(E - 4), 0);
      const c = caller(R, E - 0x28, regs(R, { esi: t }));
      const x = c.A(0x00995c20, DATE, u32(E - 0x18), i8(days) & 0xffff);
      copyTime(m, D, x);
      c.A(0x00995cc0, D, u32(more));
      return c.A(0x006c7e90, t, u32(o), D);
    } finally {
      done();
    }
  });

  // ---- a new offer: when it starts, when it is answered -----------------------------

  // 006c3d60 (thiscall; an out date, an offer; ret 8): the day the
  // person's nations let the transfer go through
  def(0x006c3d60, 2, 'u32', (R, t, out, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); o = u32(o);
    const done = seh(R, E, 0x00a6cbd0);
    try {
      save(R, E - 0x34, 'ebx', 'ebp', 'esi', 'edi');
      const D1 = u32(E - 0x24), D2 = u32(E - 0x30), X = u32(E - 0x18);
      m.w32(u32(E - 0x34), 0);
      for (const d of [D1, D2]) {
        m.w16(u32(d + 6), 0x76c);
        m.w16(u32(d + 4), 0);
        m.w32(d, 0x00add61c);
        m.w8(u32(d + 8), 0);
      }
      m.w32(u32(E - 4), 0);
      const r = regs(R, { ebx: 0, ebp: t, esi: o, edi: 0x76c });
      const c = caller(R, E - 0x44, r);
      m.w8(u32(E - 4), 1);
      if (c.x(o, COUNT) !== 0) {
        h('3dca');
        const q = r.edi = c.A(0x006c02f0, t, c.A(0x00719ff0, o));
        const w = m.u32(c.X(o, ITEM, 0));
        const from = c.under([w, 0], () => c.A(0x00719ff0, o));
        const d = c.A(0x00807160, q, X, from, w, 0);
        r.edi = m.u16(u32(d + 6));
        copyTime(m, D2, d);
        r.ebx = lo16(0, m.u16(u32(D2 + 4)));
      }
      const q = c.A(0x006c02f0, t, m.u32(u32(o + 8)));
      const d = c.A(0x00807160, q, X, m.u32(u32(o + 8)), m.u32(u32(o + 4)), 0);
      const later = w16(m, D2 + 6) !== 0x76c || w16(m, D2 + 4) !== 0;
      const src = later && cmpTime(m, d, D2) > 0 ? (h('3e65'), D2) : d;  // untested: the first is the earlier
      const v = [m.u16(u32(src + 4)), m.u16(u32(src + 6)), m.u8(u32(src + 8))];
      m.w16(u32(out + 4), v[0]);
      m.w16(u32(out + 6), v[1]);
      m.w32(out, 0x00add61c);
      m.w8(u32(out + 8), v[2]);
      return out;
    } finally {
      done();
    }
  });
  const RNG = 0x00eee510;
  // 006c6980 (thiscall; an out date, an offer, a byte or 0 written; ret
  // 0xc): when the offer is answered: later than the person's other offers
  // on the table, or a few days (minutes: units of 15) from now
  def(0x006c6980, 3, 'u32', (R, t, out, o, res) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); o = u32(o); res = u32(res);
    const done = seh(R, E, 0x00a6ce28);
    try {
      save(R, E - 0x2c, 'ebx', 'ebp', 'edi');
      const D = u32(E - 0x24), FIRST = u32(E + 8);
      m.w32(u32(E - 0x2c), t);
      m.w32(u32(E - 0x28), 0);
      m.w16(u32(D + 4), m.u16(NOW));
      m.w16(u32(D + 6), m.u16(YEAR));
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), m.u8(0x00d54fa0));
      m.w32(u32(E - 4), 0);
      const r = regs(R, { ebp: o });
      const c = caller(R, E - 0x38, r);
      let left = i32(c.A(0x00975ee0, u32(o + 0x44), DATE));
      r.ebx = u32(left);
      m.w8(FIRST, 1);
      const l = r.edi = c.X(m.u32(u32(o + 4)), 0xfc), CUR = u32(l + 0xc);
      m.w32(CUR, m.u32(u32(l + 4)));
      save(R, E - 0x38, 'esi');
      const esi0 = r.esi;
      c.esp = E - 0x3c;
      for (;;) {
        const n = m.u32(CUR);
        if (n === 0) break;
        const x = m.u32(n);
        m.w32(CUR, m.u32(u32(n + 4)));
        if (x === 0) { h('6a15'); break; }                              // untested
        const k = m.i32(x);
        let a = 0;
        if (k >= 0 && k < m.i32(u32(t + 0x10))) a = c.X(u32(t + 8), 0x24, k); else h('6a38');   // untested
        r.esi = a;
        if (a === o || a === 0 || c.a(0x00719d10, a) !== 0) continue;
        if (cmpTime(m, u32(a + 0x30), DATE) <= 0) { h('6a7e'); continue; }
        if (m.u32(u32(a + 8)) === m.u32(u32(o + 8))) continue;
        if (m.u8(u32(o + 0x24)) === 0) {
          const s = m.i8(u32(a + 0x24));
          if (s === 0) { h('6a9a'); copyTime(m, D, u32(a + 0x30)); m.w8(FIRST, 0); }
          else if (s >= 5) { h('6ab9'); c.A(0x00995cc0, D, 0x1e); m.w8(FIRST, 0); }
        } else h('6ac9');                                               // untested
        const d = i32(c.A(0x00975ee0, u32(a + 0x44), DATE));
        if (d < left) { h('6ade'); left = d; r.ebx = u32(d); }          // untested
      }
      r.esi = esi0;
      c.esp = E - 0x38;
      const rnd = n => c.A(0x00982790, RNG, n);
      const mark = v => { if (res !== 0) m.w8(res, v); };
      const T = u32(E - 0x18);
      const next = () => { const x = c.A(0x00995c20, D, T, 1); m.w16(u32(D + 6), m.u16(u32(x + 6))); m.w16(u32(D + 4), m.u16(u32(x + 4))); return x; };
      if (m.u8(u32(o + 0x40)) !== 0) { h('6aed'); c.A(0x00995cc0, D, i16((rnd(3) + 1) * 15)); mark(1); }   // untested
      else if (left < 1) { h('6b23'); c.A(0x00995cc0, D, i16((rnd(3) + 1) * 15)); mark(0); }   // untested
      else if (left < 2) { h('6b59'); c.A(0x00995cc0, D, i16((rnd(7) + 4) * 15)); mark(1); }   // untested
      else if (left < 5) { h('6b76'); next(); m.w8(u32(D + 8), 0xd); mark(1); }   // untested
      else if (left < 8) {                                              // untested
        h('6ba7');
        m.w8(u32(D + 8), m.u8(u32(next() + 8)));
        c.A(0x00616590, D, (rnd(0x11) + 0x50) * 15);
        mark(1);
      } else {
        if (res !== 0) m.w8(res, 2);
        if (m.u8(FIRST) !== 0) { h('6c04'); c.A(0x00995cc0, D, (rnd(0x49) + 0x92) * 15); } else h('6c22');
      }
      copyTime(m, out, D);
      m.w32(out, 0x00add61c);
      return out;
    } finally {
      done();
    }
  });

  // 006c50e0 (thiscall; a new offer; ret 4): its byte +0x3e: 2 when the
  // nations' transfer days are still to come, else 1; al = 1
  def(0x006c50e0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6cc28);
    try {
      save(R, E - 0x1c, 'ebp', 'esi');
      const D = u32(E - 0x1c), X = u32(E - 0x14);
      m.w32(D, DATE_VT);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      const r = regs(R, { ebp: t, esi: o });
      const c = caller(R, E - 0x24, r);
      m.w32(u32(E - 4), 0);
      const put = v => { m.w8(u32(o + 0x3e), v); return lo(r.eax, 1); };
      if (c.x(o, KIND) === 4) { h('5129'); return put(1); }             // untested
      save(R, E - 0x24, 'edi');
      c.esp = E - 0x28;
      const day = x => {
        m.w16(u32(D + 6), m.u16(u32(x + 6)));
        m.w16(u32(D + 4), m.u16(u32(x + 4)));
      };
      const after = () => m.u16(u32(D + 6)) > m.u16(YEAR) || (m.u16(u32(D + 6)) === m.u16(YEAR) && m.i16(u32(D + 4)) > m.i16(NOW));
      const q = r.edi = c.A(0x006c02f0, t, m.u32(u32(o + 8)));
      if (q !== 0) {
        const loan = c.x(o, KIND) === 3 || c.x(o, KIND) === 4;
        if (loan) h('516e');                                            // untested
        day(c.A(0x00806b70, q, X, m.u32(u32(o + 8)), m.u32(u32(o + 4)), loan ? 1 : lo(r.eax, 0), 0, 0, 0));
        if (after()) { h('5227'); return put(2); }
      } else h('5152');                                                 // untested
      if (c.x(o, COUNT) !== 0) {
        h('51c6');
        const q2 = r.edi = c.A(0x006c02f0, t, c.A(0x00719ff0, o));
        if (q2 !== 0) {
          const w = m.u32(c.X(o, ITEM, 0));
          const from = c.under([w, 0, 0, 0, 0], () => c.A(0x00719ff0, o));
          day(c.A(0x00806b70, q2, X, from, w, 0, 0, 0, 0));
          if (c.a(0x00420d80, D, DATE) !== 0) { h('5227b'); return put(2); }   // untested
        } else h('51d9');                                               // untested
      }
      h('522d');
      return put(1);
    } finally {
      done();
    }
  });

  // 006c97b0 (thiscall; an offer, a byte; ret 8): the messages of a new
  // offer (to the person's club, then to the club that offers)
  def(0x006c97b0, 2, 'u32', (R, t, o, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6cd7b);
    try {
      save(R, E - 0x84, 'ebx', 'ebp', 'esi', 'edi');
      const MSG = u32(E - 0x84);
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x94, r);
      c.A(0x0074b770, MSG);
      m.w32(MSG, 0x00bfb154);
      m.w32(u32(MSG + 4), 0x00bfb148);
      m.w32(u32(MSG + 0x4c), DATE_VT);
      m.w16(u32(MSG + 0x52), 0x76c);
      m.w16(u32(MSG + 0x50), 0);
      m.w32(u32(MSG + 0x54), 0x00ab6028);
      m.w32(u32(MSG + 0x58), 0);
      m.w8(u32(MSG + 0x5c), 0);
      for (const k of [0x24, 0x2c, 0x28, 0x64]) m.w32(u32(MSG + k), 0);
      m.w8(u32(MSG + 0x70), 0);
      m.w8(u32(MSG + 0x71), 0);
      m.w32(u32(E - 4), 0);
      r.ebx = 0;
      r.ebp = u32(b);
      r.esi = o;
      c.A(0x00586770, MSG, o, 1, u32(b));
      c.A(0x006c1d20, t, o, MSG, 0);
      c.A(0x00586770, MSG, o, 0, u32(b));
      c.A(0x006c1d20, t, o, MSG, 0);
      return c.A(0x0064bfd0, MSG);
    } finally {
      done();
    }
  });
  // the end of a message with a list of persons (at +0x54, when list)
  function endMessage(R, t, vt, vt4, day) {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(t, vt);
    m.w32(u32(t + 4), vt4);
    const l = day ? 0x54 : 0x44;
    const p = m.u32(u32(t + l + 4));
    m.w32(u32(t + l), 0x00ab6028);
    if (p !== 0) {
      caller(R, E - 4, regs(R, { esi: t })).A(FREE, null, p);
      m.w32(u32(t + l + 4), 0);
    }
    m.w8(u32(t + l + 8), 0);
    if (day) m.w32(u32(t + 0x4c), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e90);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    return DATE_VT;
  }
  // 0064bfd0 (thiscall): the end of the message of a new offer
  def(0x0064bfd0, 0, 'u32', (R, t) => endMessage(R, t, 0x00bfb154, 0x00bfb148, true));

  // 00589ed0 (vf 4 of the message of a new offer; a text state)
  def(0x00589ed0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: st });
    const c = caller(R, E - 8, r);
    const f = k => m.u32(u32(t + k)), b = k => c.a(0x00974400, st, m.u8(u32(t + k)));
    const w = k => c.a(0x00974410, st, m.u16(u32(t + k))), d = k => c.a(0x00974440, st, f(k));
    const I = u32(E + 4);
    const bad = () => { h('9ee9'); return lo(r.eax, 0); };              // untested
    if (!(b(0x20) !== 0
      && c.a(0x0072c4d0, DB, f(0x24), st, 0) !== 0
      && c.a(0x007388a0, DB, f(0x28), st, 0, 0) !== 0
      && c.a(0x007388a0, DB, f(0x2c), st, 0, 0) !== 0
      && c.a(0x00738360, DB, f(0x30), st) !== 0
      && d(0x34) !== 0 && d(0x38) !== 0 && d(0x3c) !== 0 && d(0x40) !== 0
      && b(0x44) !== 0 && b(0x45) !== 0 && b(0x46) !== 0 && b(0x47) !== 0 && b(0x48) !== 0
      && c.x(u32(t + 0x4c), 0xc, st) !== 0)) return bad();
    m.w8(I, m.u8(u32(t + 0x5c)));
    if (c.a(0x00974400, st, m.u32(I)) === 0) return bad();
    save(R, E - 8, 'ebx', 'ebp');
    c.esp = E - 0x10;
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x5c)) > 0) {
      h('a02f');
      const l = r.ebp = u32(t + 0x54);
      do {
        const x = c.under([st, 0], () => c.X(l, 0x24, m.u32(I)));
        if (c.a(0x0072c4d0, DB, x, st, 0) === 0) return bad();
        r.ebx = lo(r.ebx, ++i);
        m.w8(I, i);
      } while (i8(i) < m.i8(u32(t + 0x5c)));
    }
    if (!(b(0x60) !== 0
      && c.a(0x00548270, DB, f(0x64), st) !== 0
      && b(0x68) !== 0 && w(0x6a) !== 0 && w(0x6c) !== 0
      && b(0x6e) !== 0 && b(0x6f) !== 0 && b(0x70) !== 0 && b(0x71) !== 0)) return bad();
    const v = c.a(0x007388a0, DB, f(0x74), st, 0, 0);
    return lo(r.eax, v !== 0 ? 1 : 0);
  });

  // 006cec00.. of an offer without a list: 00719570 (thiscall): its dates'
  // tables, its base's table
  def(0x00719570, 0, 'u32', (R, o) => {
    const m = R.m;
    o = u32(o);
    m.w32(o, 0x00c0a47c);
    m.w32(u32(o + 0x44), DATE_VT);
    m.w32(u32(o + 0x30), DATE_VT);
    return DATE_VT;
  });

  // the clauses of an offer (vf 0x48 .. 0x78)
  for (const [a, k, n] of [[0x00535ba0, 0x60, 4], [0x00535bc0, 0x68, 4], 
    [0x00535bf0, 0x74, 1], [0x00535c00, 0x78, 4], [0x00535c10, 0x7c, 1],
    [0x00535c20, 0x80, 1], [0x00535c30, 0x88, 1], [0x00535c40, 0x8c, 4], [0x00535c50, 0x94, 4]]) {
    def(a, 0, 'u32', (R, o) => {
      const p = u32(u32(o) + k);
      return n === 4 ? R.m.u32(p) : lo(eaxIn(R), R.m.u8(p));
    });
  }

  // 006d6700 (thiscall on the manager; an offer object, a byte; ret 8): a
  // new offer: put into the list at a free index or in the place of the
  // club's last one (-1: none), its day, the answer's day, its messages.
  // E-0x38 the person's club, E-0x34 the answer's date, E-0x28 a date,
  // E-0x1c an empty list; the argument slots hold the shortlists' object
  // (E+4) and the kind of answer (a byte at E+8)
  def(0x006d6700, 2, 'u32', (R, t, o, only) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6db40);
    try {
      save(R, E - 0x38, 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x44, r);
      c.A(PART, null, m.u8(0x00d0d30e));
      const D = u32(E - 0x34), LIST = u32(E - 0x1c), T = u32(E - 0x28), KEEP = u32(E + 8);
      r.ebx = 0;
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), 0);
      r.esi = o;
      m.w32(u32(E - 4), 0);
      const club = c.A(0x00719ff0, o);
      m.w32(u32(E - 0x38), club);
      m.w32(u32(LIST + 4), 0);
      m.w16(u32(LIST + 8), 0);
      m.w32(LIST, 0x00af5db4);
      m.w16(u32(LIST + 0xc), 0);
      m.w8(u32(E - 4), 1);
      const reg = c.A(PART, null, m.u8(REG));
      m.w32(u32(E + 4), reg);
      c.A(0x00719ff0, o);
      if (m.i32(u32(o + 0x14)) < 0) { h('6796'); c.X(o, KIND); m.w32(u32(o + 0x14), 0); }   // untested
      // clauses below 0 set to 0 (untested)
      for (const [slot, k, n] of [[0x50, 0x68, 4], [0x54, 0x6c, 1], [0x48, 0x60, 4], [0x4c, 0x64, 1], [0x60, 0x78, 4], [0x64, 0x7c, 1],
        [0x58, 0x70, 4], [0x5c, 0x74, 1]]) {
        const v = c.X(o, slot);
        if (n === 4 ? i32(v) < 0 : i8(v) < 0) {
          h('67ab');
          if (n === 4) m.w32(u32(o + k), 0); else m.w8(u32(o + k), 0);
        }
      }
      if (c.x(o, KIND) === 2 && (i8(c.x(o, 0x68)) > 0x18 || (i8(c.x(o, 0x68)) > 0 && i8(c.x(o, 0x68)) % 6 !== 0))) {
        h('684b');                                                      // untested
        c.X(o, 0x6c);
        m.w8(u32(o + 0x80), 0x18);
      }
      if (m.u32(u32(o + 0x28)) !== 0xffffffff) no(0x006d685f);
      const who = m.u32(u32(o + 4));
      if (c.X(who, 8) === 0xffffffff || c.x(who, 0x154) !== 0) {
        h('688b');                                                      // untested
        c.A(0x004ee2f0, LIST);
        return 0xffffffff;
      }
      r.ebx = who;
      save(R, E - 0x44, 'ebp');
      c.esp = E - 0x48;
      const buyer = r.ebp = m.u32(u32(o + 8));
      const last = r.ebx = c.A(0x006c6060, t, who, buyer, c.A(0x00719ff0, o));
      if (c.x(o, KIND) === 8 && (last === 0 || c.a(0x00719d10, last) !== 0)) { h('68df'); c.A(0x006cec00, t, o); }   // untested
      const l = u32(t + 8), N = u32(t + 0x10);
      let id = 0;
      if (last === 0) {
        r.eax = m.u32(N);
        r.ebp = 0;
        for (; id < m.i32(N); id++) {
          r.ebx = l;
          r.ebp = id;
          if (c.X(l, 0x24, id) === 0) break;
        }
      } else { h('690d'); id = m.i32(u32(last + 0x1c)); }
      if (id === -1) { h('6915'); id = m.i32(N); }                      // untested
      r.ebp = u32(id);
      if (id < m.i32(N)) {
        r.ebx = l;
        if (c.X(l, 0x24, id) !== 0) { h('692d'); c.A(0x006cee80, t, c.X(l, 0x24, id)); }
      }
      c.X(l, 0xc, o, id, 1);
      r.ebx = 0;
      c.A(0x00719d40, o, 0);
      m.w32(u32(o + 0x20), m.u32(u32(t + 0x6c)));
      m.w32(u32(t + 0x6c), m.u32(u32(t + 0x6c)) + 1);
      m.w32(u32(o + 0x1c), u32(id));
      c.A(0x006c7e10, t, o);
      const d1 = c.A(0x006c3d60, t, T, o);
      m.w16(u32(o + 0x4a), m.u16(u32(d1 + 6)));
      m.w16(u32(o + 0x48), m.u16(u32(d1 + 4)));
      const end = () => {
        const p = m.u32(u32(LIST + 4));
        r.esi = m.u32(u32(o + 0x1c));
        m.w32(LIST, 0x00af5db4);
        if (p !== 0) { h('6da6'); c.A(FREE, null, p); m.w32(u32(LIST + 4), 0); }
        m.w16(u32(LIST + 8), 0);
        m.w16(u32(LIST + 0xc), 0);
        m.w32(LIST, 0x00ab5f78);
        return r.esi;
      };
      if (m.u8(KEEP) !== 0) { h('698d'); return end(); }
      if (c.a(0x007199a0, o) !== 0) {
        h('69cb');                                                      // untested
        const x = c.A(0x006c47b0, t, m.u32(u32(o + 4)));
        if (x !== 0 && m.u8(u32(x + 0x14)) !== 0) {
          c.A(0x00719d40, o, 0x17);
          c.A(0x006cabb0, t, o, 0, 0xf);
          r.esi = m.u32(u32(o + 0x1c));
          c.A(0x004ee2f0, LIST);
          return r.esi;
        }
      }
      copyTime(m, D, c.A(0x006c6980, t, T, o, KEEP));
      if (c.x(m.u32(u32(o + 4)), 0x140) === 0 && c.x(o, KIND) !== 8) { h('6a4b'); c.A(0x006c97b0, t, o, m.u32(KEEP)); } else h('6a58');
      if (m.u32(u32(o + 8)) !== 0 && c.A(0x0074d2e0, m.u32(u32(o + 8))) !== 0) {
        const p1 = m.u32(u32(o + 4));
        const nation = c.under([p1, 0], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
        const e = r.ebp = c.A(0x0067b570, reg, nation, p1, 0);
        if (e === 0) {
          h('6b29');
          if (c.a(0x0074ecf0, m.u32(u32(o + 8)), 1) !== 0) no(0x006d6b37);
          m.w32(u32(o + 0x50), 0);
        } else if (m.u8(e) !== 1 || c.A(0x00722050, m.u32(u32(o + 4))) === 0) {
          h('6aea');
          const other = () => c.A(0x00722010, m.u32(u32(o + 4)));
          if (other() === 0) { h('6b9c'); m.w32(u32(o + 0x50), 0xffffd8f0); } else {   // 6b9c untested
            m.w8(KEEP, m.u8(u32(o + 0x18)));
            const w = [m.u32(KEEP), 0xffffffff, 0xffffffff, 0, 0];
            const n2 = c.under(w, () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
            const p = c.under([n2, ...w], other);
            m.w32(u32(o + 0x50), c.A(0x00697b00, p, n2, ...w));
          }
        } else {
          const loan = c.x(o, KIND) === 3 || c.x(o, KIND) === 4;
          if (loan) h('6abd');                                            // untested
          const f = loan ? 1 : lo(r.eax, 0), k = m.u8(u32(e + 0x26));
          const n2 = c.under([f, k, 0, 0], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
          const p = c.under([n2, f, k, 0, 0], () => c.A(0x00722050, m.u32(u32(o + 4))));
          m.w32(u32(o + 0x50), c.A(0x0068b4b0, p, n2, f, k, 0, 0));
        }
      } else { h('6ba5'); m.w32(u32(o + 0x50), 0); }                     // untested
      if (m.u8(u32(o + 0x3c)) !== 0) {
        h('6bb3');
        c.A(0x00719d40, o, 5);
        const p = r.ebp = c.A(0x00722050, m.u32(u32(o + 4)));
        if (p !== 0 && c.A(0x00723c90, vb(m, p, 4)) !== 0) {
          h('6be5');
          const now = () => c.A(0x00723c90, vb(m, p, 4));
          if (c.a(0x0074ecf0, c.under([0], now), 0) === 0 && m.i32(u32(o + 0x50)) > -5000) {
            r.ebx = m.u32(vb(m, p, 4));
            if (c.x(vb(m, p, 4), 0x158, now()) !== 7) {
              h('6c43');
              const one = [m.u32(0x00adc648), m.u32(0x00adc64c)], A = [0, ...one, 0, 0, 0, 0];
              r.ebx = m.u32(vb(m, p, 4));
              const nation = c.under(A, () => c.A(0x0074d2e0, now()));
              c.X(vb(m, p, 4), 0x1d8, nation, ...A);
            }
          }
        }
      } else if (club !== 0 && c.a(0x0074ecf0, club, 0) !== 0) {
        if (c.x(o, KIND) === 7) { h('6ca8'); c.A(0x006cabb0, t, o, 2, 0); } else h('6cc3');   // untested
      } else { h('6cb6'); c.A(0x006c7e90, t, o, D); }
      if (c.x(o, KIND) === 8) { h('6cce'); c.A(0x006d3960, t, o, 0); }  // untested
      const per = () => m.u32(u32(o + 4));
      if (c.x(per(), 0x24) !== 0 && c.A(0x00722050, per()) !== 0 && i16(c.X(c.A(0x00722050, per()), 0x10)) > 0x1b58) {
        h('6d05');
        const p = c.under([0, -1, -1, 0], () => c.A(0x00722050, per()));
        r.ebx = reg;
        c.A(0x00691f00, reg, p, 0, -1, -1, 0);
      }
      r.ebx = reg;
      const p30 = c.under([LIST, 1], () => c.A(0x00722030, per()));
      c.A(0x0067b6f0, reg, p30, LIST, 1);
      let i = 0;
      r.ebp = 0;
      while (i < m.i16(u32(LIST + 8))) {
        const n = r.edi = c.X(LIST, 0x24, i);
        if (n !== 0 && n !== c.A(0x0074d2e0, m.u32(u32(o + 8)))) {
          h('6d65');
          const e = c.A(0x0067b570, reg, n, per(), 0);
          if (e !== 0 && m.u32(u32(e + 0x20)) === 0xffffffff && m.u8(u32(e + 0x25)) !== 2) { h('6d83'); m.w16(u32(e + 0x10), 0); }
        }
        r.ebp = ++i;
      }
      r.edi = 0;
      return end();
    } finally {
      done();
    }
  });

  // 006d9060 (thiscall; a person, a club, a byte, the shortlist entry, a
  // byte, a fee; ret 0x18): a plain offer (0x54 bytes) for a person who may
  // go: accepted already; a contract offered at once (006cf120)
  def(0x006d9060, 6, 'u32', (R, t, who, club, b, entry, now, fee) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); entry = u32(entry);
    const done = seh(R, E, 0x00a6dd5b);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t });
      const c = caller(R, E - 0x20, r);
      const p = c.A(NEW, null, 0x54);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), 0);
      const x = r.esi = p !== 0 ? c.A(0x00719e40, p) : 0;
      r.ebx = who;
      m.w32(u32(x + 0x14), fee);
      m.w32(u32(x + 8), club);
      m.w32(u32(x + 4), who);
      m.w8(u32(x + 0x18), m.u8(entry));
      m.w8(u32(x + 0x3c), b & 0xff);
      m.w32(u32(E - 4), 0xffffffff);
      m.w8(u32(x + 0x3d), 1);
      m.w8(u32(x + 0x3f), 1);
      m.w8(u32(x + 0x40), 0);
      if ((now & 0xff) === 0) h('90da');                                // untested
      m.w8(u32(x + 0x3e), (now & 0xff) === 0 ? 8 : 1);
      const id = r.edi = c.A(0x006d6700, t, x, 0);
      if (id === 0xffffffff) { h('9101'); return id; }                  // untested
      c.A(0x006cf120, t, club, who, x, 0);
      return id;
    } finally {
      done();
    }
  });

  // an offer with clauses (0x98 bytes) deleted
  function dropOffer(R, c, x) {
    const m = R.m;
    m.w32(x, 0x00afcc4c);
    const p = m.u32(u32(x + 0x58));
    m.w32(u32(x + 0x54), 0x00afcc20);
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(x + 0x58), 0); }
    m.w8(u32(x + 0x5c), 0);
    c.A(0x00719570, x);
    c.A(DELETE, null, x);
  }
  // 006da2c0: see the head. E-0x2c the manager, E-0x28 a price, E-0x24 the
  // shortlists, E-0x20 a date (unused); the argument slots are reused as
  // out-parameters and for the new objects
  def(0x006da2c0, 4, 'u32', (R, t, who, club, entry, fee) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); entry = u32(entry);
    const done = seh(R, E, 0x00a6de7c);
    try {
      save(R, E - 0x2c, 'ebx', 'ebp', 'esi', 'edi');
      const PRICE = u32(E - 0x28), D = u32(E - 0x20), A1 = u32(E + 4), A2 = u32(E + 8), A3 = u32(E + 0xc), A4 = u32(E + 0x10);
      const NONE = 0xffffffff;
      const r = regs(R, { ebx: 0, ebp: t });
      const c = caller(R, E - 0x3c, r);
      m.w32(u32(E - 0x2c), t);
      m.w32(PRICE, 0);
      m.w32(D, DATE_VT);
      m.w16(u32(D + 6), 0x76c);
      m.w16(u32(D + 4), 0);
      m.w32(u32(E - 4), 0);
      const reg = c.A(PART, null, m.u8(REG));
      r.edi = who;
      m.w32(u32(E - 0x24), reg);
      const base = () => vb(m, c.A(0x00722030, who), 4);
      if (c.X(base(), 0x98) !== 0) c.X(c.X(base(), 0x98), 8); else h('a355');
      r.esi = entry;
      if (c.x(who, 0x148) !== 0) { h('a369'); return NONE; }
      if ((m.u8(u32(who + 0x10)) & 1) !== 0) {
        h('a375');
        if (c.A(0x00722050, who) === 0 || entry === 0 || c.a(0x00722530, null, m.u8(entry)) === 0) { h('a39b'); return NONE; }   // untested
      }
      if (i8(c.x(who, 0xf8)) > 0x32) no(0x006da3af);
      const own = c.X(who, 0x90);
      r.ebx = club;
      if (own === 0 || c.a(0x00722540, null, m.u8(entry)) !== 0) {
        if (c.a(0x006c0820, t, who, club, 0, PRICE, 0) !== 0) {
          h('aa18');
          return c.A(0x006d9060, t, who, club, 3, entry, 1, m.u32(PRICE));
        }
        h('a447');                                                      // untested
        m.w32(PRICE, NONE);
      }
      let a = -1, b = -1;
      if (c.a(0x006c6d40, t, who, club, A2, D, A1) !== 0) { h('a470'); a = m.i32(A1); }   // untested
      r.esi = u32(a);
      if (c.a(0x006c0820, t, who, club, A1, PRICE, 0) !== 0) { h('a496'); b = m.i32(PRICE); } else m.w32(PRICE, NONE);
      r.ebp = u32(b);
      const top = m.i32(u32(m.u32(A3) + 0xc));
      if (a > top) { h('a4a5'); a = -1; r.esi = NONE; }                 // untested
      if (b > top) { h('a4aa'); return NONE; }
      const more = v => (m.i32(A4) > -1 && m.i32(A4) > v) || m.u8(u32(m.u32(A3) + 0x25)) === 5;
      let rent = a === -1;
      if (a !== -1 && b !== -1) {
        h('a4ba');                                                      // untested
        const k = c.a(0x006797e0, null, m.u32(A3));
        if (k === 2) b = div(b, 2); else if (k === 1) b = ftolAt(R, E - 0x3c, 0x006da4e7, m.i32(PRICE) * f64(m, 0x00c025c8));
        r.ebp = u32(b);
        if (b < a) { a = -1; r.esi = NONE; rent = true; }
      }
      if (rent && b > -1) {
        h('a4f5');                                                      // untested
        if (more(b)) return c.A(0x006d9060, t, who, club, m.u32(A1), m.u32(A3), 1, b);
      } else if (a > -1) {
        h('a527');                                                      // untested
        if (more(a)) return c.A(0x006d9060, t, who, club, m.u32(A2), m.u32(A3), 0, a);
      }
      if (c.a(0x006caf50, null, club, who, 1, 1) === 0) { h('a564'); return NONE; }
      if (c.a(0x00722540, null, c.X(who, 0x9c)) !== 0) {
        h('a585');                                                      // untested
        const p = c.A(NEW, null, 0x54);
        m.w32(A4, p);
        m.w8(u32(E - 4), 2);
        const x = r.esi = p !== 0 ? c.A(0x00719e40, p) : 0;
        m.w8(u32(E - 4), 0);
        m.w32(u32(x + 4), who);
        m.w32(u32(x + 8), club);
        const q = c.A(0x007220f0, who);
        r.edi = t;
        const v = q !== 0 ? c.A(0x006ca800, t, x, m.u32(A3)) : 0;
        m.w32(u32(x + 0x14), v);
        if (v !== NONE) {
          m.w8(u32(x + 0x18), m.u8(m.u32(A3)));
          if (c.a(0x006c50e0, t, x) !== 0) return c.A(0x006d6700, t, x, 0);
        }
        c.A(0x00719570, x);
        c.A(DELETE, null, x);
        return NONE;
      }
      const his = c.A(0x00723c90, who) !== 0 ? m.u32(u32(c.A(0x00723c90, who) + 0x30)) : 0;
      if (his !== 0) {
        const comp = m.u32(u32(c.A(0x00723c90, who) + 0x30));
        if (c.X(comp, 8) === 0x28 && club !== 0 && m.u32(u32(club + 0x30)) !== 0 && c.X(m.u32(u32(club + 0x30)), 8) === 0x28) no(0x006da672);
      } else h('a768');                                                 // untested
      r.ebp = 0;
      const p = c.A(NEW, null, 0x98);
      m.w32(A1, p);
      m.w8(u32(E - 4), 4);
      const x = r.esi = p !== 0 ? c.A(0x00715560, p) : 0;
      m.w8(u32(E - 4), 0);
      const from = c.A(0x00723c90, who);
      if (c.a(0x007155d0, x, club, m.u32(A3), m.u32(A4), from) === 0) {
        h('a7b4');                                                      // untested
        if (x !== 0) dropOffer(R, c, x);
        return NONE;
      }
      let y = 0;
      if (c.a(0x00719a80, x) !== 0) {
        h('a81b');                                                      // untested
        m.w32(A2, 0);
        m.w32(A4, 0);
        if (c.A(0x007220f0, who) === 0 || !twoClubs(R, c, who, A2, A4)) {
          if (x !== 0) dropOffer(R, c, x);
          return NONE;
        }
        const p2 = c.A(NEW, null, 0x98);
        m.w32(A1, p2);
        m.w8(u32(E - 4), 5);
        y = p2 !== 0 ? c.A(0x00715560, p2) : 0;
        const other = m.u32(A4);
        m.w32(A1, y);
        m.w8(u32(E - 4), 0);
        r.ebp = y;
        const o2 = c.A(0x004027d0, other, 0);
        c.A(0x007155d0, y, club, m.u32(A3), -1, o2);
      }
      r.ebx = t;
      if (c.a(0x006c50e0, t, x) === 0) {
        h('a8b3');                                                      // untested
        if (x !== 0) dropOffer(R, c, x);
        if (y !== 0) dropOffer(R, c, y);
        return NONE;
      }
      const id = c.A(0x006d6700, t, x, 0);
      m.w32(A4, id);
      if (y !== 0) c.A(0x006d6700, t, y, 0);
      let i = 0;
      r.ebx = lo(t, 0);
      m.w8(A3, 0);
      if (i8(c.x(x, COUNT)) > 0) {
        h('a9b8');
        r.ebp = reg;
        do {
          const w = m.u32(c.X(x, ITEM, m.u32(A3)));
          const n = c.under([w, 0], () => c.X(who, 0x98));
          const e = c.A(0x0067b570, reg, n, w, 0);
          if (e !== 0) { h('a9e7'); m.w32(u32(e + 0x20), m.u32(A4)); }  // untested
          r.ebx = lo(r.ebx, ++i);
          m.w8(A3, i);
        } while (i8(i) < i8(c.x(x, COUNT)));
      }
      return m.u32(A4);
    } finally {
      done();
    }
  });

  // 006db8b0 (thiscall on the manager; an offer, a byte; ret 8): the
  // offer's step by its state +0x24
  def(0x006db8b0, 2, 'u32', (R, t, o, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: o, edi: t });
    const c = caller(R, E - 8, r);
    const st = () => m.u8(u32(o + 0x24));
    // (the last call's return address stays on the dead stack: a message made
    // later there keeps a byte of it, 006d2790's +0x1d)
    if (st() === 0 && c.A(0x00719ff0, o) !== 0
      && c.a(0x0074ecf0, c.under([0], () => c.A(0x00719ff0, o)), 0) !== 0 && c.x(o, KIND) === 7) {
      h('b8e9');                                                        // untested
      c.A(0x00719d40, o, 0x10);
    }
    if (st() === 0) {
      c.ra(0x006db903, 2);
      c.A(0x006d7620, t, o, 0);
      if (st() === 5 && (flag & 0xff) !== 0) { h('b919'); c.ra(0x006db926, 2); c.A(0x006c7cf0, t, m.u32(u32(o + 4)), 0); }   // untested
      return r.eax;
    }
    let s = st();
    if (s === 1) {
      if (c.x(o, KIND) === 7 && m.u8(u32(o + 0x54)) !== 0) { h('b941'); c.ra(0x006db949, 1); return c.A(0x006db050, t, o); }
      h('b94e');
      c.ra(0x006db958, 2);
      return c.A(0x006daa40, t, o, 0);
    }
    if (s === 0x12 || s === 0x11) {
      h('b9a4');                                                        // untested
      c.A(0x00719d40, o, 0);
      if (m.u8(u32(o + 0x2c)) !== 0) { c.ra(0x006db9c2, 2); c.A(0x006d9be0, t, o, 1); }
      return r.eax;
    }
    if (s !== 5 && s !== 6 && s !== 7) {
      if (s === 0x18 || c.a(0x00719d10, o) !== 0) {
        h('b997');
        c.ra(0x006db99f, 1);
        return c.A(0x006cee80, t, o);
      }
      h('b980');                                                        // untested
      if (st() !== 0x17) return r.eax;
      c.ra(0x006db992, 1);
      return c.A(0x006d1a50, t, o);
    }
    h('b9c7');                                                          // untested
    if (s !== 7) c.A(0x006cf120, t, m.u32(u32(o + 8)), m.u32(u32(o + 4)), o, 0);
    if (c.x(o, COUNT) === 0) return r.eax;
    s = st();
    if (s !== 5 && s !== 7) return r.eax;
    save(R, E - 8, 'ebx');
    c.esp = E - 0xc;
    const I = u32(E + 8);
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (i8(c.x(o, COUNT)) <= 0) return r.eax;
    do {
      const e = c.X(o, ITEM, m.u32(I));
      if (m.u8(u32(e + 8)) === 0) {
        const w = m.u32(e);
        const club = c.under([w, o, 0], () => c.A(0x00723c90, m.u32(u32(o + 4))));
        c.A(0x006cf120, t, club, w, o, 0);
      }
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
    } while (i8(i) < i8(c.x(o, COUNT)));
    return r.eax;
  });

  // ---- another price named --------------------------------------------------------

  // 006ccf10 (thiscall; an offer, the new one in answer to it; ret 8): the
  // offer's state 1, the new one kept in the manager's second list (+0x18,
  // the index +0x28 of both), its message told
  def(0x006ccf10, 2, 'u32', (R, t, o, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); n = u32(n);
    const done = seh(R, E, 0x00a6d098);
    try {
      save(R, E - 0x60, 'ebx', 'ebp', 'edi');
      const MSG = u32(E - 0x60);
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x6c, r);
      c.A(0x0074b770, MSG);
      r.ebx = 0;
      m.w32(MSG, 0x00bfb1cc);
      m.w32(u32(MSG + 4), 0x00bfb1bc);
      m.w32(u32(MSG + 0x44), 0x00ab6028);
      m.w32(u32(MSG + 0x48), 0);
      m.w8(u32(MSG + 0x4c), 0);
      for (const k of [0x20, 0x28, 0x24]) m.w32(u32(MSG + k), 0);
      m.w8(u32(MSG + 0x50), 0);
      r.ebp = n;
      m.w32(u32(E - 4), 0);
      const none = () => { h('cf74'); c.A(0x0064c0b0, MSG); return 0xffffffff; };   // untested
      if (n === 0) return none();
      save(R, E - 0x6c, 'esi');
      c.esp = E - 0x70;
      r.esi = o;
      if (o === 0) return none();
      if (c.x(n, KIND) === 2 && (i8(c.x(n, 0x68)) > 0x18 || (i8(c.x(n, 0x68)) > 0 && i8(c.x(n, 0x68)) % 6 !== 0))) {
        h('cff9');                                                      // untested
        m.w8(u32(n + 0x80), 0x18);
      }
      if (c.a(0x00719d10, o) !== 0) return none();
      const who = () => m.u32(u32(o + 4));
      const boss = () => c.A(0x0074f5b0, c.under([1], () => c.X(who(), 0x90)), 1);
      if (who() !== 0 && c.X(who(), 0x90) !== 0 && boss() !== 0 && c.x(vb(m, boss(), 4), 0x140) !== 0) {
        h('d064');                                                      // untested
        if (m.u8(u32(o + 0x41)) === 3) {
          const b = vb(m, boss(), 4);
          c.A(0x0076edb0, c.under([1], () => c.A(0x00722090, b)), 1);
        }
      }
      const K = u32(o + 0x28), l = u32(t + 0x18), N = u32(t + 0x20);
      if (m.i32(K) > -1) {
        h('d09e');                                                      // untested
        const x = c.A(0x006c3350, t, m.u32(K));
        if (x !== 0 && !(m.u32(u32(x + 4)) === who() && m.u32(u32(x + 8)) === m.u32(u32(o + 8)))) m.w32(K, 0xffffffff);
      }
      if (m.i32(K) === -1) {
        for (let i = 0; i < m.i32(N); i++) {
          r.ebx = i;
          if (c.X(l, 0x24, i) === 0) { m.w32(K, i); break; }
        }
        r.ebx = 0;
        if (m.i32(K) === -1) { h('d0f5'); m.w32(K, m.u32(N)); }
      }
      c.A(0x00719d40, o, 1);
      m.w32(u32(n + 0x1c), m.u32(u32(o + 0x1c)));
      m.w32(u32(n + 0x20), m.u32(u32(t + 0x6c)));
      m.w32(u32(t + 0x6c), m.u32(u32(t + 0x6c)) + 1);
      m.w32(u32(n + 0x28), m.u32(K));
      c.X(l, 0xc, n, m.u32(K), 1);
      c.A(0x00581e70, MSG, o, n);
      c.A(0x006c1d20, t, o, MSG, 0);
      c.A(0x006cabb0, t, o, 2, 0);
      r.ebp = m.u32(u32(n + 0x1c));
      c.A(0x0064c0b0, MSG);
      return r.ebp;
    } finally {
      done();
    }
  });
  // 0064c0b0 (thiscall): the end of that message
  def(0x0064c0b0, 0, 'u32', (R, t) => endMessage(R, t, 0x00bfb1cc, 0x00bfb1bc, false));

  // 006c6100 (thiscall; a person, a club, a byte out, a dword out; ret
  // 0x10): a price the person may leave for (his contract's, one agreed
  // with the club ...) with its kind; al = 1 when there is one
  def(0x006c6100, 4, 'u32', (R, t, who, club, pk, pv) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); pk = u32(pk); pv = u32(pv);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, edi: who });
    const c = caller(R, E - 0xc, r);
    m.w32(pv, 0xffffffff);
    m.w8(pk, 0xff);
    const con = r.esi = c.X(who, 0xdc);
    if (con === 0) { h('612a'); return lo(r.eax, 0); }                  // untested
    save(R, E - 0xc, 'ebp');
    c.esp = E - 0x10;
    const two = c.x(con, 0x58);
    r.ebp = club;
    const A = u32(E + 4), B1 = u32(E + 8);
    if (two !== 0) {
      h('6142');
      m.w32(A, 0);
      m.w32(B1, 0);
      const pl = c.A(0x007220f0, who);
      // the cast leaves the person there (msvcr71.dll 7c35a312): 006d3960, after
      // 00719fa0, builds its message over it and never sets the byte +0x1d
      if (pl !== 0) m.w32(u32(E - 0x50), who);
      if (pl !== 0 && twoClubs(R, c, who, A, B1) && club !== 0
        && (c.A(0x0074d2e0, club) === m.u32(A) || c.A(0x0074d2e0, club) === m.u32(B1))) {
        const x = c.A(0x006c47b0, t, who);
        if (x !== 0) {
          h('6196');                                                    // untested
          if (m.i32(u32(x + 0x10)) <= -1) return lo(x, 0);
          m.w8(pk, 0xf);
          m.w32(pv, m.u32(u32(x + 0x10)));
          return lo(m.u32(u32(x + 0x10)), 1);
        }
      }
    }
    const p = c.X(con, 0x54);
    if (p !== 0) { h('61c9'); m.w32(pv, m.u32(u32(p + 4))); m.w8(pk, m.u8(p)); }
    const have = () => (m.i32(pv) > -1 ? 1 : 0);
    const x = r.ebx = c.X(who, 0xe4, club);
    if (x !== 0 && c.x(x, 0x1c) === 1) {
      h('61f6');                                                        // untested
      const v = m.i32(u32(x + 0x38));
      if (v > -1 && (v < m.i32(pv) || m.i32(pv) === -1)) { m.w8(pk, 0xc); m.w32(pv, v); }
      return have();
    }
    const comp = () => m.u32(u32(con + 8));
    for (const [f, k] of [[0x007563f0, 0xd], [0x007564a0, 0xe]]) {
      if (comp() === 0 || c.x(comp(), 0x18) === 0) continue;
      if (f === 0x007564a0) r.esi = comp();
      c.ra(f === 0x007564a0 ? 0x006c6289 : 0x006c6250, 2);
      const y = c.A(f, comp(), who, club);
      if (y === 0) continue;
      h('6254');                                                        // untested
      if (m.i32(pv) !== -1 && m.i32(u32(y + 8)) >= m.i32(pv)) return have();
      m.w8(pk, k);
      m.w32(pv, m.u32(u32(y + 8)));
      return have();
    }
    return have();
  });
  // 007564a0 (thiscall on a club's nation; a person, a club or 0; ret 8):
  // its entry of the kind 7 for the person, or 0
  def(0x007564a0, 2, 'u32', (R, t, who, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t });
    const c = caller(R, E - 0x10, r);
    const l = u32(t + 0xdc);
    for (let i = 0; i < m.i16(u32(t + 0xe4)); i = i16(i + 1)) {
      r.ebx = l;
      r.edi = u32(i);
      const x = r.esi = c.X(l, 0x24, i);
      if (c.x(x, 0x10) !== 7) continue;
      h('64cc');                                                        // untested
      if (c.A(0x00796b40, x) === who && (club === 0 || m.u32(u32(x + 0xc)) === m.u32(u32(club + 0x1c)))) return x;
    }
    return 0;
  });

  // 00722540 (cdecl; a kind): al = 1 for an even kind
  def(0x00722540, 1, 'u32', (R, _, k) => lo(eaxIn(R), (~k & 0xff) & 1));

  // 00581e70 (thiscall on the message of another price; the offer, the new
  // one; ret 8)
  def(0x00581e70, 2, 'u32', (R, t, o, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); n = u32(n);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t + 0x40), ebp: o, edi: t });
    const c = caller(R, E - 0x10, r);
    const F = (k, v) => m.w32(u32(t + k), v);
    m.w8(u32(t + 0x40), 0);
    F(0x20, m.u32(u32(o + 4)));
    F(0x24, m.u32(u32(o + 8)));
    const from = c.A(0x00719ff0, o);
    r.esi = n;
    F(0x28, from);
    F(0x2c, m.u32(u32(o + 0x1c)));
    F(0x30, m.u32(u32(o + 0x20)));
    F(0x34, m.u32(u32(n + 0x20)));
    F(0x38, m.u32(u32(n + 0x14)));
    F(0x3c, c.X(n, 0x30, u32(t + 0x40), 0));
    m.w8(u32(t + 0x51), c.x(n, KIND));
    const I = u32(E + 4);
    let i = 0;
    r.ebx = lo(r.ebx, 0);
    m.w8(I, 0);
    if (i8(c.x(n, COUNT)) > 0) {
      h('1ee0');                                                        // untested
      do {
        const e = c.X(n, ITEM, m.u32(I));
        c.X(u32(t + 0x44), 4, m.u32(e));
        r.ebx = lo(r.ebx, ++i);
        m.w8(I, i);
      } while (i8(i) < i8(c.x(n, COUNT)));
    }
    if (c.x(o, KIND) === 7) { h('1f15'); m.w8(u32(t + 0x50), m.u8(u32(o + 0x54))); }
    const b = m.u8(u32(t + 0x50));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x1d), 2);
    m.w8(u32(t + 0x1c), b !== 0 ? 0xfd : 0xfe);
    return lo(r.eax, b);
  });
  // 005870c0 (its vf 4; a text state)
  def(0x005870c0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: st });
    const c = caller(R, E - 8, r);
    const f = k => m.u32(u32(t + k)), b = k => c.a(0x00974400, st, m.u8(u32(t + k)));
    const d = k => c.a(0x00974440, st, f(k));
    const I = u32(E + 4);
    const bad = () => { h('70dd'); return lo(r.eax, 0); };              // untested
    if (!(c.a(0x0072c4d0, DB, f(0x20), st, 0) !== 0
      && c.a(0x007388a0, DB, f(0x24), st, 0, 0) !== 0
      && c.a(0x007388a0, DB, f(0x28), st, 0, 0) !== 0
      && d(0x2c) !== 0 && d(0x30) !== 0 && d(0x34) !== 0 && d(0x38) !== 0 && d(0x3c) !== 0)) return bad();
    m.w8(I, m.u8(u32(t + 0x4c)));
    if (c.a(0x00974400, st, m.u32(I)) === 0) return bad();
    save(R, E - 8, 'ebx', 'ebp');
    c.esp = E - 0x10;
    let i = 0;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x4c)) > 0) {
      h('7187');                                                        // untested
      const l = r.ebp = u32(t + 0x44);
      do {
        const x = c.under([st, 0], () => c.X(l, 0x24, m.u32(I)));
        if (c.a(0x0072c4d0, DB, x, st, 0) === 0) return bad();
        r.ebx = lo(r.ebx, ++i);
        m.w8(I, i);
      } while (i8(i) < m.i8(u32(t + 0x4c)));
    }
    if (!(b(0x50) !== 0 && b(0x51) !== 0)) return bad();
    const v = b(0x40);
    return lo(r.eax, v !== 0 ? 1 : 0);
  });

  // 00640630 (thiscall; a person, two nations, a byte, a fee; ret 0x14): the
  // news of an offer turned down (only for a big club, or by chance)
  def(0x00640630, 5, 'u32', (R, t, who, n2, n1, first, price) => {
    const m = R.m, E = R.sp;
    who = u32(who); n2 = u32(n2); n1 = u32(n1);
    save(R, E - 4, 'edi');
    m.w32(u32(E - 4), t);
    const r = regs(R, { edi: who });
    if (who === 0) { h('0787'); return r.eax; }                         // untested
    save(R, E - 8, 'ebx');
    if (n2 === 0) { h('0786'); return r.eax; }                          // untested
    save(R, E - 0xc, 'ebp', 'esi');
    r.ebx = n2;
    r.ebp = n1;
    if (n1 === 0) { h('0785'); return r.eax; }                          // untested
    const c = caller(R, E - 0x14, r);
    if ((first & 0xff) === 0) {
      const lim = r.esi = u32(c.A(0x00982790, RNG, 0x1676));
      r.esi = u32(lim + 0x109a);
      if (i16(c.A(0x00754570, n2)) < i32(r.esi)) { h('0784'); return u32(i16(r.eax)); }
    }
    // the news of a big offer for a known player
    const quit = l => { h(l); return r.eax; };
    if (c.A(0x00722050, who) === 0) return quit('0697');                // untested
    const p = r.esi = c.A(0x00722050, who);
    if (p === 0) return quit('06a8');                                   // untested
    const need = r.edi = u32((i8(c.x(vb(m, p, 4), 0x16c)) + 3) * 10);
    if (i32(c.X(vb(m, p, 4), 0x1cc, 0)) < i32(need)) return quit('06e5');
    r.ebx = c.A(0x004027d0, n2, 0);
    if (r.ebx === 0) return quit('06f8');                               // untested
    const cl = c.X(vb(m, p, 4), 0x90);
    if (cl === 0) return quit('0714');                                  // untested
    r.edi = c.X(vb(m, p, 4), 0xe4, cl);
    if (r.edi === 0) return quit('072d');                               // untested
    r.ebp = c.A(0x004027d0, n1, 0);
    if (r.ebp === 0) return quit('073c');                               // untested
    const worth = c.X(p, 0x1c);
    m.w32(u32(E + 0x10), worth);
    r.eax = u32(withRegs(R, r, () => ftolAt(R, E - 0x14, 0x00640758, i32(worth) * f64(m, 0x00beda10))));
    if (i32(price) < i32(r.eax)) return quit('075c');
    if (c.a(0x00634ca0, t, p, r.edi, r.ebx, 0x80000, 0) !== 0) return quit('0773');
    h('0775');
    return c.A(0x0063fe30, t, p, r.edi, r.ebp, r.ebx, 1);
  });

  // ---- the money's rounding ---------------------------------------------------------

  let EDX = 0;                                            // the high dword 0098af30 returns in edx
  // 00989610 (thiscall on an amount; a number; ret 4): it set; the table of
  // powers of ten made at first use
  def(0x00989610, 1, 'u32', (R, t, v) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'ebx');
    m.w32(t, 0x00acef04);
    m.w32(u32(t + 4), v);
    if (m.u8(0x00eef200) === 0) {
      h('9629');                                                        // untested
      save(R, R.sp - 4, 'esi', 'edi');
      m.w8(0x00eef200, 1);
      let x = 1n;
      for (let i = 0; i <= 0x12; i++, x *= 10n) {
        m.w32(0x00eef148 + 8 * i, Number(x & 0xffffffffn));
        m.w32(0x00eef14c + 8 * i, Number((x >> 32n) & 0xffffffffn));
      }
    }
    return t;
  });
  const RATE = 0x00eef1f8, UNIT = 0x00eef1e8;
  // the 64-bit integer _ftol leaves in edx:eax
  const ftol64 = x => (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808 ? -(1n << 63n) : BigInt(Math.trunc(x)));
  // 0098abb0 (cdecl; an amount (64 bits), flags, the rate): the step the
  // amount is rounded to, by its size (edx:eax)
  def(0x0098abb0, 5, 'u32', (R, _, a, b, flags) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebp');
    const S = u32(((E - 4) & ~7) - 0x20);
    const out = v => { R.edx = EDX = Number((v >> 32n) & 0xffffffffn); return Number(v & 0xffffffffn); };
    if ((flags & 4) === 0) no(0x0098acfe);
    const v = Number((BigInt(b | 0) << 32n) | BigInt(u32(a))), unit = f64(m, UNIT);
    const k = p => unit * f64(m, p);
    const L10 = k(0x00bede38);
    w64(m, u32(S + 0x10), L10);
    if (v <= L10) { h('abe2'); return out(ftol64(k(0x00adb5e8))); }     // untested
    if (v <= k(0x00bd76c8)) { h('ac10'); return out(ftol64(k(0x00be8df8))); }
    const L0 = k(0x00bfdbe0);
    w64(m, S, L0);
    if (v <= L0) { h('ac40'); return out(ftol64(k(0x00beda28))); }
    const L8 = k(0x00bfdba8);
    w64(m, u32(S + 8), L8);
    if (v <= L8) { h('ac72'); return out(ftol64(L10)); }
    const L2 = k(0x00bfe168);
    w64(m, u32(S + 0x10), L2);
    if (v > L2) {
      const step = (l, x) => { h(l); return out(ftol64(x)); };
      if (v <= k(0x00bfdbd0)) return step('aebc', L0);
      if (v <= k(0x00c47f08)) return step('aee1', L8);                  // untested
      if (v <= k(0x00c47f00)) return step('af0b', k(0x00bfdbc8));       // untested
      return step('acf1', L2);                                          // untested
    }
    h('ae8e');
    return out(ftol64(k(0x00bee878)));
  });
  // 0098af30 (thiscall on an amount; flags; ret 4): the amount at the rate
  // of the currency, rounded (edx:eax)
  def(0x0098af30, 1, 'u32', (R, t, flags) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'ebp');
    const v = ftol64(m.i32(u32(u32(t) + 4)) * f64(m, RATE));
    const w = x => [Number(x & 0xffffffffn), Number((x >> 32n) & 0xffffffffn)];
    const [a, b] = w(BigInt.asUintN(64, v));
    if ((flags & 0x20) !== 0) { h('af91'); R.edx = EDX = b; return a; }   // untested
    save(R, E - 8, 'esi', 'edi');
    const D = u32(E - 0x18);
    w64(m, D, f64(m, RATE));
    const c = caller(R, E - 0x18, regs(R, { ebx: a, ebp: b }));
    const lo32 = c.A(0x0098abb0, null, a, b, u32(flags), m.u32(D), m.u32(u32(D + 4)));
    const step = BigInt.asIntN(64, (BigInt(EDX) << 32n) | BigInt(lo32));
    // half a step on top (step * 2 / 4 ... : 00a40480 with 2), cut to a step
    const half = step / 2n;
    const q = BigInt.asIntN(64, half + v) / step;
    const [x, y] = w(BigInt.asUintN(64, q * step));
    // what the last three calls (00a40480 twice, 00a40530) leave below the
    // two registers: the arguments, 00a40530's return address, what
    // 00a40480 saves (E-0x28: 00a40530's ebx, when a high word is not 0)
    const [sl, sh] = w(BigInt.asUintN(64, step)), [ql, qh] = w(BigInt.asUintN(64, q));
    [sh, sl, qh, ql, 0x0098af8a, (qh | sh) !== 0 ? a : sh, sl, a].forEach((v_, i) => m.w32(u32(E - 0x14 - 4 * i), v_));
    R.edx = EDX = y;                                                      // (R.edx: for game-day-mov.js)
    return x;
  });
  // 00719b10 (cdecl; an offer, a dword, a price; no arguments popped):
  // al = 0 for an offer with more than a fee, or whose fee is below the
  // price when both are rounded
  def(0x00719b10, 3, 'u32', (R, _, o, q, price) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a72b40);
    try {
      save(R, E - 0x1c, 'esi');
      const r = regs(R, { esi: o });
      const c = caller(R, E - 0x20, r);
      if (o === 0) no(0x00719c03);
      const b = m.u8(u32(o + 0x3e));
      if (b === 4 || b === 0x20 || c.x(o, 0x80) !== 0 || c.x(o, 0x84) !== 0 || c.x(o, COUNT) !== 0
        || i32(c.X(o, 0x74)) > 0 || i8(c.x(o, 0x68)) > 0) { h('9b7d'); return lo(r.eax, 0); }
      save(R, E - 0x20, 'ebx', 'edi');
      c.esp = E - 0x28;
      const x = r.esi = c.A(0x00989610, u32(E - 0x1c), m.u32(u32(o + 0x14)));
      m.w32(u32(E - 4), 0);
      const y = c.A(0x00989610, u32(E - 0x14), u32(price));
      m.w8(u32(E - 4), 1);
      const want = r.ebx = c.A(0x0098af30, y, 4), wh = r.edi = EDX | 0;
      const got = c.A(0x0098af30, x, 4), gh = EDX | 0;
      if (gh < wh || (gh === wh && got < want)) { h('9bef'); return lo(got, 0); }
      h('9bdb');                                                        // untested
      return lo(got, 1);
    } finally {
      done();
    }
  });

  // ---- what an offer is worth to the club -----------------------------------------------

  // 00716ef0 (thiscall on an offer with clauses; a byte: the clauses that
  // do not count set to 0; ret 4): its fee, instalments and clauses as one
  // price, by the club's standing. S: esp with four registers saved.
  // S+0x14 the price, S+0x1c the weight of what is paid later, S+0x24 a
  // number, S+0x10 / S+0x38 two more, S+0x4c a contract
  def(0x00716ef0, 1, 'u32', (R, o, clear) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a72a28);
    try {
      const S = u32(E - 0xc0), CON = u32(E - 0x74);
      save(R, E - 0xb0, 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: o });
      const c = caller(R, E - 0xbc, r);
      const ONE = 0x00ab62b8;
      const F = k => m.u32(u32(o + k)), one = f64(m, ONE);
      w64(m, u32(E - 0xa4), one);
      const FEE = u32(S + 0x14), N1 = u32(S + 0x10), N2 = u32(S + 0x38), N3 = u32(S + 0x24), LATER = u32(E - 0x8c);
      m.w32(FEE, F(0x14));
      m.w8(u32(E - 0x8d), 0);
      m.w32(u32(E - 0x80), 0);
      const reg = c.A(PART, null, m.u8(REG));
      m.w32(u32(E - 0x7c), reg);
      c.A(0x00764e20, CON);
      m.w32(CON, 0x00afbcbc);
      m.w32(u32(CON + 0x5c), 0);
      m.w8(u32(CON + 0x60), 0);
      m.w32(u32(CON + 0x58), 0x00afbc8c);
      for (const k of [0x64, 0x45, 0x30, 0x3c]) m.w8(u32(CON + k), 0);
      m.w32(u32(E - 4), 0);
      const p = r.esi = c.A(0x00722050, F(4));
      if (p === 0) no(0x00716f98);
      const comp = () => m.u32(u32(F(8) + 0x30));
      if (comp() !== 0 && c.x(comp(), 0x1c, 1) !== 0) { h('6fcd'); m.w32(u32(E - 0x80), comp()); }   // untested
      save(R, E - 0xbc, 'ebp');
      c.esp = S;
      const who = vb(m, p, 4);
      const age = i8(c.x(who, 0x28, 0));
      m.w8(u32(S + 0x1b), age);
      const club = r.ebp = c.X(who, 0x98);
      m.w32(u32(S + 0x48), club);
      const end = v => { c.A(0x00522dc0, CON); return u32(v); };
      if (club === 0) { h('7024'); return end(0); }
      if (m.u32(u32(club + 0xd0)) === 0) no(0x00717014);
      const rep = i8(c.A(0x00754400, club));
      r.ebx = lo(0, rep);
      c.under([who, 1], () => m.w8(u32(E - 0x81), rep));
      const pay = c.A(0x007595b0, club, who, 1);
      const nth = c.A(0x00756600, club, p, 1, pay);
      m.w32(N2, nth);
      const worth = c.A(0x0067e930, p, club, 1, nth, 0);
      m.w32(LATER, worth);
      const k = r.ebx = u32(rep + 2);
      const cut = (ra, by, w) => {
        m.w32(FEE, withRegs(R, r, () => ftolAt(R, S, ra, m.i32(u32(o + 0x14)) * f64(m, by))));
        w64(m, u32(S + 0x1c), f64(m, w));
      };
      if (k <= 4) h('7080:' + k);
      if (k === 0) cut(0x007170e6, 0x00beebd8, 0x00beda10);             // untested
      else if (k === 1) cut(0x007170d0, 0x00ae8850, 0x00afbe08);        // untested
      else if (k === 2) cut(0x007170ba, 0x00adb570, 0x00ab62b8);
      else if (k === 3) cut(0x007170a4, 0x00adc648, 0x00adc648);
      else if (k === 4) { m.w32(FEE, F(0x14)); w64(m, u32(S + 0x1c), f64(m, 0x00adb570)); }   // untested
      if (F(0x84) !== 0) {
        const each = r.ebp = u32(div(m.i32(u32(o + 0x84)), m.i8(u32(o + 0x80))));
        let run = 0xc;
        if (c.A(0x0074d2f0, F(8)) === 0 || c.X(m.u32(u32(c.A(0x0074d2f0, F(8)) + 0x8c)), 8) === 0xe) {
          h('7134');                                                    // untested
          run = m.i8(u32(E - 0x8d));
        }
        if (k <= 4) {
          const lim = run + [0, 6, 0xc, 0x12, 0x24][k], n = m.i8(u32(o + 0x80));
          h('7141:' + k + (n > lim ? '>' : ''));
          if (n <= lim) m.w32(FEE, m.i32(FEE) + m.i32(u32(o + 0x84)));
          else m.w32(FEE, m.i32(FEE) + Math.imul(lim, each) + div(Math.imul(n - lim, each), 2));   // untested
        }
      }
      r.ebx = 0;
      const free = () => c.a(0x006604f0, vb(m, p, 4)) === 0;
      const drop = (a, b) => { if ((clear & 0xff) !== 0) { m.w32(u32(o + a), 0); m.w8(u32(o + b), 0); } };
      if (F(0x60) !== 0 && free()) {
        h('7243');
        const ca = i16(c.X(p, 0x10));
        const std = r.ebp = u32(m.u16(u32(F(8) + 0x48)));
        const d = div(ca - i16(std), 50);
        m.w32(N1, d);
        const LOW = f64(m, 0x00adb7d8);
        let g = d + f64(m, 0x00adc678);
        if (g < LOW) g = LOW; else if (g > f64(m, 0x00adb7d0)) g = f64(m, 0x00adb7d0);
        m.w32(N1, m.i8(u32(o + 0x64)));
        g = m.i32(N1) / g + one;
        if (g < f64(m, 0x00ab6d30)) g = f64(m, 0x00ab6d30); else if (g > LOW) g = LOW;
        m.w32(FEE, m.i32(FEE) + withRegs(R, r, () => ftolAt(R, S, 0x007172ee, m.i32(u32(o + 0x60)) / g)));
      } else drop(0x60, 0x64);
      if (F(0x70) !== 0 && free()) {
        const cl = c.X(vb(m, p, 4), 0x90);
        r.ebp = m.u32(vb(m, p, 4));
        const lv = i8(c.x(vb(m, p, 4), 0x158, cl)) - 1;
        h('735f:' + lv);
        const [a, b, d] = { 0: [0x00beeba8, 0, 0x00bea778], 4: [0x00beeba8, 0, 0x00bea778],
          3: [0x00bfddc8, 0x00adb5f0, 0x00beda90], 5: [0x00bfddc8, 0x00adb5f0, 0x00beda90],
          6: [0x00b054f0, 0x00adb5f0, 0x00be8af8] }[lv] || [0x00beda90, 0x00adb5f0, 0x00beeb90];
        const num = v => { m.w32(N1, v); return i32(v); };
        let v = num(i8(c.x(p, 0x100, 1))) * f64(m, a);
        if (b !== 0) v += f64(m, b);
        w64(m, N3, v);
        if (i16(c.X(p, 0x28)) !== 0) { h('739d'); v = num(i16(c.X(p, 0x28))) * f64(m, d) + v; }
        v *= f64(m, u32(S + 0x1c));
        if (v < f64(m, 0x00ab5ee0)) v = f64(m, 0x00ab5ee0); else if (v > one) v = one;
        const n = num(m.i8(u32(o + 0x74))) * m.i32(u32(o + 0x70));
        m.w32(FEE, m.i32(FEE) + withRegs(R, r, () => ftolAt(R, S, 0x007174fc, n * v)));
      } else drop(0x70, 0x74);
      if (F(0x68) !== 0 && free() && c.x(p, 0x64) === 0 && c.x(vb(m, p, 4), 0x68) < m.i8(u32(o + 0x6c))) {
        const w = () => vb(m, p, 4);
        h('7565');
        // so much for each cap, by those he may still get: a part of it
        const caps = c.x(w(), 0x68) !== 0;
        let on = age < 0x1e, by = 0x32, top = 0x00ab5ed8, ra = 0x00717b44;
        if (c.X(w(), 0x84) !== 0) {
          const small = m.u32(u32(c.X(w(), 0x84) + 0x20)) === 0;
          h('781b:' + (caps ? 'caps' : 'none') + (small ? ':20' : ''));
          if (caps) { by = small ? 0xa : 0x1e; ra = small ? 0x007176b0 : 0x007177cb; } else if (small) { by = 0x14; ra = 0x00717923; }
          if (small) top = 0x00adb7d8;
        } else if (!caps) {
          on = i16(m.u32(N2)) > div(m.i16(u32(c.X(w(), 0x60) + 0xbc)), 50) && age < 0x1e;
          ra = 0x00717bfc;
        }
        if (on) {
          h('75c3');
          if (ra !== 0x00717bfc) r.ebp = u32(age);
          const left = 0x1e - m.i8(u32(o + 0x6c)) - age + (ra === 0x00717bfc ? 0 : c.x(w(), 0x68));
          m.w32(N1, left);
          const least = f64(m, 0x00ab5ee0), most = f64(m, top);
          let v = left * f64(m, u32(S + 0x1c));
          if (v < least) v = least; else if (most < v) v = most;
          const n = withRegs(R, r, () => ftolAt(R, S, ra, v));
          m.w32(FEE, m.i32(FEE) + div(Math.imul(n, m.i32(u32(o + 0x68))), by));
        } else drop(0x68, 0x6c);
      } else drop(0x68, 0x6c);
      let paid = false;
      if (F(0x78) !== 0) {
        h('7c3a');
        if (free() && c.a(0x00411e70, p) !== 0 && age < 0x21) {
          h('7c6b');
          const a = r.ebp = c.A(0x007680c0, p, 7);
          c.A(0x007680c0, p, 3);
          if (i16(a) !== 0) {
            // the money after so many games for his country, by how many of
            // them he has had goals or not in: at most all of it
            const g = i16(r.eax), sum = m.i32(u32(o + 0x78)), least = () => Math.max(m.i8(u32(o + 0x7c)), 0xa);
            const num = v => { m.w32(N3, v); return i32(v); };
            let v;
            r.ebx = 0xa;
            if (m.i8(u32(S + 0x1b)) < 0x1b) {
              h('7c95');
              v = num(g) / num(i16(a)) * sum * f64(m, u32(S + 0x1c)) * f64(m, 0x00beda48);
            } else {
              h('7d18');
              r.ebx = lo(0, m.u8(u32(o + 0x7c)));
              const y = m.i8(u32(S + 0x1b)) - 0x1b;
              const w = num(0x14 - div(Math.imul(y, y), 2));
              v = w * (num(g) / num(i16(a))) * sum * f64(m, u32(S + 0x1c));
            }
            m.w32(N1, least());
            w64(m, N3, v);
            v /= m.i32(N1);
            if (sum < v) { h('7d08:all'); v = sum; }
            const ra = m.i8(u32(S + 0x1b)) < 0x1b ? 0x00717d0d : 0x00717daf;
            m.w32(FEE, m.i32(FEE) + withRegs(R, r, () => ftolAt(R, S, ra, v)));
            r.ebx = 0;
            paid = true;
          }
        }
      }
      if (!paid) drop(0x78, 0x7c);
      let added = false;
      if (m.u8(u32(o + 0x88)) !== 0 && free() && age < 0x1e) {
        h('7dfa');
        const num = v => { m.w32(N3, v); return i32(v); };
        let v = num(0x1e - age) * f64(m, 0x00adb640);
        const pos = i16(nth);
        if (pos < 0x6e) v /= num(0x6e - pos) * f64(m, 0x00adb5f0) + one;
        else { h('7e3e'); v *= num(pos - 0x6e) * f64(m, 0x00be8af8) + one; }
        const std = m.i16(u32(F(8) + 0x48));
        if (std < 0x1f40) v *= num(0x1f40 - std) * f64(m, 0x00bfde38) + one;
        else { h('7e86'); v /= num(std - 0x1f40) * f64(m, 0x00beda88) + one; }   // untested
        const q = div(std, 50);
        if (pos > q) { h('7eb7'); v *= num(pos - q) * f64(m, 0x00beda40) + one; } else { h('7ed1'); v /= num(q - pos) * f64(m, 0x00adb5f0) + one; }
        v *= f64(m, u32(S + 0x1c));
        const ask = m.i32(u32(o + 0x14)), top = r.ebp = 0x2710;
        const a = Math.max(ask, top), b = Math.max(i32(worth), top);
        m.w32(N2, a);
        m.w32(N1, b);
        const x = f64(m, 0x00becc58) - a * f64(m, 0x00adb7d8) / b;
        if (x < one) v /= one; else { h('7f3a'); v /= x; }
        if (v < f64(m, 0x00ab5ee0)) { h('7f75'); v = f64(m, 0x00ab5ee0); } else if (v > f64(m, 0x00ab5ec0)) { h('7f8c'); v = f64(m, 0x00ab5ec0); }   // untested
        v = num(m.i8(u32(o + 0x88))) * m.i32(LATER) * v;
        if (m.i32(FEE) * f64(m, 0x00adb5f0) < f64(m, 0x00be8af8) * v) {
          h('7fc4');
          added = true;
          m.w32(FEE, m.i32(FEE) + withRegs(R, r, () => ftolAt(R, S, 0x00717fcf, v * f64(m, 0x00be8af8))));
        } else h('7fd5');
      } else if (m.u8(u32(o + 0x88)) !== 0) h('7fd7');
      if ((clear & 0xff) !== 0 && !added) m.w8(u32(o + 0x88), 0);
      if (F(0x94) !== 0) no(0x00717ff5);
      if (F(0x8c) !== 0) { h('8160'); c.A(0x006604f0, vb(m, p, 4)); }   // untested
      let fee = r.ebx = m.u32(FEE);
      const I = u32(S + 0x34), sco = u32(S + 0x44);
      m.w8(I, 0);
      // the players given in exchange: what each is worth to the club
      while (m.i8(I) < m.i8(u32(o + 0x5c))) {
        h('8183');
        const cl = r.ebp = m.u32(u32(S + 0x48));
        c.X(u32(o + 0x54), 0x24, u32(S + 0x24), m.u32(I));
        const q = r.esi = c.A(0x00722050, m.u32(u32(S + 0x24)));
        const t0 = m.i8(u32(cl + 0x60)) > 0 ? c.X(u32(cl + 0x58), 0x24, 0) : 0;
        c.A(0x00691f00, m.u32(sco), q, t0, 0xffffffff, 0xffffffff, 0);
        const e = c.A(0x0067b570, m.u32(sco), cl, q !== 0 ? vb(m, q, 4) : 0, 0);
        if (e !== 0 && m.u8(u32(S + 0x3f)) !== 0xfe) {
          h('81f8');
          fee = r.ebx = u32(fee + c.A(0x00759420, cl, q, e));
        } else {
          h('8205');                                                    // untested
          c.A(0x0069a510, CON, q !== 0 ? vb(m, q, 8) : 0, cl, 1, 0xffffffff, 0);
          fee = r.ebx = u32(fee + Math.imul(m.i32(u32(CON + 0x10)), -0x9c));
          if ((clear & 0xff) !== 0) { c.X(o, 0x44, m.u32(I)); m.w8(I, m.u8(I) - 1); }
          c.A(0x00760b60, vb(m, q, 8), cl);
        }
        m.w8(I, m.u8(I) + 1);
      }
      return end(fee);
    } finally {
      done();
    }
  });

  // 007141c0 (thiscall on an offer with clauses): the club's own price: the
  // offer raised (fee, instalments, a share of the next fee, a player)
  // until it is worth the asking price (00680150), in three rounds at
  // most. Its frame is aligned to 8 bytes (A); S: esp with the registers
  // saved
  def(0x007141c0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E, 'ebp');
    const A = u32((E - 4) & ~7), S = u32(A - 0x380);
    save(R, A - 0x370, 'ebx', 'ebp', 'esi');
    // (the ebp saved second is the frame's own)
    m.w32(u32(A - 0x378), u32(E - 4));
    const F = k => m.u32(u32(o + k)), W = (k, v) => m.w32(u32(o + k), v);
    const sh = m.i8(u32(o + 0x88)) > 0 ? 1 : 0, inst = m.i32(u32(o + 0x84)) > 0 ? 1 : 0;
    m.w8(u32(A - 0x354), sh);
    m.w8(u32(A - 0x352), inst);
    save(R, A - 0x37c, 'edi');
    const TRY = u32(S + 0x17), MIN = u32(S + 0x1c), DIV = u32(S + 0x3c), RATIO = u32(S + 0x20), GAP = u32(S + 0x48), X18 = u32(S + 0x18);
    m.w8(TRY, 0);
    const r = regs(R, { esi: o, ebp: m.u32(u32(o + 0x84)) });
    const c = caller(R, S, r);
    const n1 = m.u8(REG);
    const reg = c.A(PART, null, n1);
    m.w32(u32(S + 0x4c), reg);
    const man = c.under([n1], () => c.A(PART, null, m.u8(0x00d0d312)));
    m.w32(u32(S + 0x50), man);
    const p = r.ebx = c.A(0x00722050, F(4));
    m.w32(u32(S + 0x44), p);
    if (p === 0) no(0x0071422b);
    const who = vb(m, p, 4);
    const age = i8(c.x(who, 0x28, 0));
    m.w8(u32(S + 0x2f), age);
    const club = r.ebp = c.X(who, 0x98);
    m.w32(u32(S + 0x38), club);
    if (club === 0) { h('4e7c'); return 0; }
    if (m.u32(u32(club + 0xd0)) === 0) no(0x00714283);
    const buyer = c.A(0x0074d2e0, F(8));
    m.w32(u32(S + 0x30), buyer);
    if (buyer === 0) no(0x007142ac);
    if (m.u32(u32(buyer + 0xd0)) === 0) no(0x007142ce);
    const comp = m.u32(u32(F(8) + 0x30));
    if (comp !== 0) c.X(comp, 0x1c, 1); else h('42f8');                 // untested
    const ask = r.edi = i32(c.A(0x00680150, p, club, buyer, 0, 1, 1));
    m.w32(u32(S + 0x40), ask);
    let need = i32(ask - c.X(o, 0x18, 1));
    m.w32(GAP, need);
    r.edi = u32(need);
    if (c.x(p, 0x50, 0, 0) !== 0) { h('432f'); W(0x14, ask); return r.eax; }   // untested
    if (need < 0) { h('4e7c:0'); return r.eax; }
    const K = 0x3e8;
    const ratioOf = (a, b) => { const x = a / b; w64(m, RATIO, x); return x; };
    m.w32(MIN, Math.max(need, K));
    m.w32(DIV, Math.max(ask, K));
    let ratio = ratioOf(m.i32(MIN), m.i32(DIV));
    const LOW = f64(m, 0x00adb5f0), TOP = f64(m, 0x00ab6d28), one = f64(m, 0x00ab62b8), HALF = f64(m, 0x00ab5ec8);
    if (ratio < LOW) { h('4380'); ratio = LOW; w64(m, RATIO, ratio); } else if (ratio > TOP) { h('4397'); ratio = TOP; w64(m, RATIO, ratio); }   // untested
    const least = ask * f64(m, 0x00adb650);
    w64(m, u32(S + 0x58), least);
    const int = (ra, x) => withRegs(R, r, () => ftolAt(R, S, ra, x));
    const num = v => { m.w32(X18, v); return i32(v); };
    const round = () => {
      const abs = v => i8(Math.abs(i8(v)));
      if (m.i32(u32(o + 0x84)) >= 0x1388) {
        let k = abs(m.u8(u32(o + 0x80)));
        if (k < 6) { h('4966'); k = 6; } else if (k > 0x18) { h('4977'); k = 0x18; }   // untested
        m.w8(u32(o + 0x80), k);
        r.eax = k;
      } else {
        W(0x84, 0);
        m.w8(u32(o + 0x80), 0);
      }
    };
    const share = k => {                                  // the share of the next fee: tens, 10 to 50
      m.w8(u32(o + 0x88), k);
      let q = div(i8(k), 5) * 5;
      if (q < 0xa) { h('4b65'); q = 0xa; } else if (q > 0x32) { h('4b71'); q = 0x32; }
      m.w8(u32(o + 0x88), q);
      m.w8(u32(o + 0x88), Math.abs(div(q, 10)) * 10);
    };
    for (;;) {
      const half = div(need, 2), fee = m.i32(u32(o + 0x14));
      W(0x14, fee > half ? fee : half);
      const first = m.u8(TRY) === 0;
      if (first) m.w32(DIV, c.A(0x00752bd0, m.u32(u32(F(8) + 0x1c)), 0xc8, u32(S + 0x60)));
      m.w32(MIN, 0);
      let i = 0;
      while (i16(i) < m.i16(DIV)) {
        const x = m.u32(u32(S + 0x60 + 4 * i16(i)));
        const q = r.edi = c.A(0x00722050, vb(m, x, 4));
        const next = () => { m.w32(MIN, ++i); r.eax = i; };
        if (q === 0 || c.x(o, 0x88, vb(m, q, 4)) !== 0) { h('4626'); next(); continue; }
        if (first) {
          r.ebx = buyer;
          if (c.A(0x004027f0, buyer) !== 0 && c.a(0x0074ecf0, c.under([0], () => c.A(0x004027f0, buyer)), 0) === 0) {
            h('446a');
            const sum = i32(m.i32(u32(o + 0x14)) + m.i32(GAP) + m.i32(u32(o + 0x84)));
            r.ebp = m.u32(GAP);
            r.ebx = F(0x84);
            const a = c.under([sum, -1, 0], () => c.A(0x004027f0, club));
            c.A(0x00691f00, reg, q, a, sum, -1, 0);
          } else h('4494');
        }
        const e = r.ebp = c.A(0x0067b570, reg, club, vb(m, q, 4), 0);
        const kind = e !== 0 ? m.u8(u32(e + 0x25)) : 0;
        if (e === 0 || (kind !== 4 && (h('44c0'), kind !== 1))) { next(); continue; }
        h('44c8');
        r.ebx = club;
        const v = c.A(0x00680150, q, buyer, club, 0, 1, 1);
        c.under([q, e], () => m.w32(u32(S + 0x34), v));
        const w = r.ebx = c.A(0x00759420, club, q, e);
        const C = f64(m, 0x00bfe1b0);
        const sum = i32(m.i32(u32(o + 0x14)) + m.i32(GAP) + m.i32(u32(o + 0x84)));
        m.w32(u32(S + 0x34), sum);
        m.w32(X18, w);
        if (sum < i32(v) * C) { h('4624'); next(); continue; }
        if (i32(v) * f64(m, 0x00ae87d8) > i32(w)) { h('4537'); next(); continue; }
        if (c.x(o, 0x7c, vb(m, q, 4)) === 0) { h('4551'); next(); continue; }
        // he is in: the price less by what he is worth (the later part first)
        h('4557');
        if (i8(c.x(o, 0x38)) >= 1 && c.A(0x00982790, 0x00eee510, 2) === 0) { h('4570'); next(); continue; }
        c.X(o, 4, vb(m, q, 4));
        m.w32(u32(e + 0x20), m.u32(u32(o + 0x1c)));
        const LATER = u32(o + 0x84), NOW = u32(o + 0x14);
        let over;
        if (m.u32(LATER) !== 0) {
          h('4598');
          over = i32(m.u32(LATER) - w);
          m.w32(LATER, over);
          if (over >= 0) { next(); continue; }
          over = i32(m.u32(NOW) + over);
          m.w32(NOW, over);
          m.w32(LATER, 0);
        } else { h('45c1'); over = i32(m.u32(NOW) - w); m.w32(NOW, over); }
        if (over >= 0) { next(); continue; }
        h('45c6');
        m.w32(NOW, 0);
        break;
      }
      r.ebp = club;
      r.ebx = p;
      const PK = u32(S + 0x2d), PV = u32(S + 0x54);
      m.w8(PK, 0);
      m.w32(PV, 0);
      if (c.a(0x006c6100, man, F(4), F(8), PK, PV) === 0) {
        const by = (n, consts, label, ra) => {
          const k = u32(i8(c.A(0x00754400, n)) + 2);
          if (k > 4) return;
          h(label + ':' + k);
          let f = ratio * HALF + f64(m, consts[k]);
          if (one > f) { h(label + ':1'); f = one; }                    // untested
          W(0x14, int(ra, m.i32(u32(o + 0x14)) * f));
        };
        const T5 = [0x00ab6d28, 0x00afbe08, 0x00ab62b8, 0x00adb5f8, 0x00adc648];
        by(buyer, T5, '461d', 0x007146b5);
        by(club, T5.slice().reverse(), '46d0', 0x00714750);
      } else h('4755');
      const later = num(F(0x84));
      let rest = null;                                    // what is asked for in instalments
      if (later !== 0) {
        h('4767');
        let f = ratio + f64(m, 0x00beda10);
        if (f64(m, 0x00adb5f8) > f) f = f64(m, 0x00adb5f8); else h('4788');
        W(0x84, int(0x00714793, later * f));
        const n = m.i8(u32(o + 0x80));
        if (n > 0xc) {
          h('47a9');
          m.w8(u32(o + 0x80), div(i8(div(n, 2)), 6) * 6);
          if (i8(c.A(0x00754400, club)) < 0) {
            h('47dd');                                                  // untested
            W(0x14, m.i32(u32(o + 0x14)) + Math.imul(div(m.i32(u32(o + 0x84)), n), m.i8(u32(o + 0x80))));
          }
        }
      } else if (m.u8(TRY) === 0 && inst === 0 && i8(c.A(0x00754400, club)) >= 0) {
        const k = i8(c.A(0x00754400, buyer));
        h('4823:' + k);
        if (k === -2 || k === -1) no(0x00714888);
        if (k === 0 && ratio > f64(m, 0x00bee850)) {
          h('4851');
          const n = div(i8(int(0x00714860, ratio * f64(m, 0x00bea578))), 6) * 6;
          m.w8(u32(o + 0x80), n);
          rest = num(i8(n));
        }
      }
      if (rest !== null) {
        const fee1 = m.i32(u32(o + 0x14));
        m.w32(MIN, fee1);
        const v = int(0x00714923, (rest * f64(m, 0x00be8af8) + ratio + HALF) * fee1);
        W(0x84, v);
        const left = i32(fee1 - div(v, 2));
        W(0x14, left);
        W(0x14, left <= 0 ? 0 : left);
      }
      round();
      // more of a fee that comes later, by at most a constant; its number of
      // matches (over 20: half of it and 15) in fives
      const more = (k, ra) => {
        const f = ratio + f64(m, 0x00beda10), top = f64(m, 0x00adb5f8);
        if (!(top > f)) h('4acc:' + k.toString(16));                    // untested
        W(k, int(ra, m.i32(X18) * (top > f ? top : f)));
      };
      const fives = (k, ra) => {
        more(k, ra);
        const n = m.i8(u32(o + k + 4));
        if (n > 0x14) { h('4afa:' + k.toString(16)); m.w8(u32(o + k + 4), div(i8(div(n, 2) + 0xf), 5) * 5); }
      };
      if (num(F(0x60)) !== 0) { h('49ab'); fives(0x60, 0x007149d7); }   // untested
      if (num(F(0x70)) !== 0) { h('4a12'); W(0x70, int(0x00714a25, (ratio + f64(m, 0x00beda10)) * m.i32(X18))); }   // untested
      if (num(F(0x68)) !== 0) {                                         // untested
        h('4a37');
        more(0x68, 0x00714a63);
        const n = m.i8(u32(o + 0x6c));
        if (n > 1) {
          const x = i8(int(0x00714a91, num(n) / (ratio * f64(m, 0x00adb7d8) + f64(m, 0x00ab5ec0))));
          m.w8(u32(o + 0x6c), Math.max(div(x, 5) * 5, 1));
        }
      }
      if (num(F(0x78)) !== 0) { h('4ac2'); fives(0x78, 0x00714aee); }
      const b88 = m.i8(u32(o + 0x88));
      if (b88 !== 0) {
        h('4b28');
        num(b88);
        share(int(0x00714b44, b88 * (ratio + one)));
      } else if (m.u8(TRY) === 0 && sh === 0 && age < 0x1b) {
        h('4ba9');                                                      // untested
        const lim = i16(c.A(0x00754570, club)) + K;
        r.edi = u32(lim);
        if (i16(c.A(0x00754570, buyer)) > lim) share(int(0x00714b44, ratio * f64(m, 0x00adb7d0)));
      }
      if (F(0x8c) !== 0) { h('4c08'); c.A(0x006604f0, vb(m, p, 4)); }   // untested
      const d = num(i32(ask - c.X(o, 0x18, 0)));
      if (!(d < least)) h('4c39');                                      // untested
      need = int(0x00714c44, d < least ? d : least);
      r.edi = u32(need);
      m.w32(GAP, need);
      m.w32(MIN, Math.max(need, K));
      m.w32(u32(S + 0x34), Math.max(ask, K));
      const n = i8(m.u8(TRY) + 1);
      m.w8(TRY, n);
      ratio = ratioOf(m.i32(MIN), m.i32(u32(S + 0x34)));
      if (n >= 3 || !(ratio > LOW)) break;
      h('43b0');
    }
    round();
    r.edi = F(0x60);
    // the later fees' numbers of matches into their limits, in tens; a fee
    // below 500 falls away
    const limits = (k, lo_, hi_) => {
      if (m.i32(u32(o + k)) <= 0) return;
      h('4d07:' + k.toString(16));                                      // (60, 68, 70 untested)
      const n = Math.abs(m.i8(u32(o + k + 4)));
      r.eax = n;
      const q = n < lo_ ? lo_ : n > hi_ ? hi_ : n;
      if (m.i32(u32(o + k)) < 0x1f4) { h('4d35'); m.w32(u32(o + k), 0); m.w8(u32(o + k + 4), 0); return; }   // untested
      m.w8(u32(o + k + 4), q);
      if (q > lo_) { r.eax = div(q, 10); m.w8(u32(o + k + 4), Math.max(q - q % 10, lo_)); }
    };
    limits(0x60, 1, 0x32);
    r.ebx = 0;
    limits(0x68, 1, 0x14);
    limits(0x70, 0xa, 0x32);
    limits(0x78, 0xa, 0x32);
    return r.eax;
  });

  // ---- players in exchange, the answer by the rules, the fee paid -------------------

  // 00722d60 (thiscall on a person): the club at +0x138 of the thing its
  // contract points at (+8), or 0
  def(0x00722d60, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const r = regs(R, {}), c = caller(R, E - 4, r);
    const con = r.esi = c.X(t, 0xd8);
    if (con === 0) return 0;
    const x = m.u32(u32(con + 8));
    if (x === 0 || c.x(x, 0x1c) === 0) { h('2d8a'); return 0; }         // untested
    h('2d7f');                                                          // untested
    return m.u32(u32(m.u32(u32(con + 8)) + 0x138));
  });
  // 00719ec0 (cdecl; a person, a club or 0, a byte): the club the offer is
  // made to
  def(0x00719ec0, 3, 'u32', (R, _, who, club, k) => {
    const m = R.m, E = R.sp;
    who = u32(who); club = u32(club);
    save(R, E - 4, 'edi');
    const r = regs(R, { edi: who }), c = caller(R, E - 0xc, r);
    if (who === 0) { h('9eca'); return 0; }                             // untested
    save(R, E - 8, 'esi');
    r.esi = club;
    const x = c.A(0x00722d60, who);
    if (x !== 0) {                                                      // untested
      h('9edf');
      if ((k & 0xff) === 3 || (club !== 0 && m.u32(u32(club + 0x30)) === x)) return c.A(0x00722d30, who);
    }
    const A = u32(E + 4), Bx = u32(E - 4);
    const l = c.A(0x007220f0, who);
    if (l !== 0) {
      m.w32(A, 0);
      m.w32(Bx, 0);
      if (c.x(l, 0x50, A, Bx) !== 0) {                                  // untested
        h('9f30');
        if (club !== 0 && c.A(0x0074d2e0, club) !== m.u32(Bx) && c.A(0x0074d2e0, club) === m.u32(A)) return c.A(0x004027f0, m.u32(Bx));
        return c.A(0x004027f0, m.u32(A));
      }
    }
    if (club !== 0 && m.u8(u32(club + 0x24)) === 1 && c.x(who, 0x140) !== 0) { h('9f80'); return 0; }   // untested
    return c.A(0x00723c90, who);
  });

  // 00714f80 (thiscall on an offer): what the players in exchange are worth
  def(0x00714f80, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E - 0x10, 'ebx', 'ebp', 'esi');
    const I = u32(E - 0x10), OUT = u32(E - 0xc);
    m.w8(I, 0);
    const r = regs(R, { esi: o, ebp: 0 }), c = caller(R, E - 0x20, r);
    if (r.ebx !== undefined && r.ebx !== null) r.ebx = lo(r.ebx, 0);
    if (m.i8(u32(o + 0x5c)) <= 0) return 0;
    save(R, E - 0x1c, 'edi');
    let sum = 0;
    for (let i = 0; i8(i) < m.i8(u32(o + 0x5c)); i++, m.w8(I, i)) {
      if (c.A(0x00722050, m.u32(u32(o + 4))) === 0) { h('4fa2'); break; }   // untested
      if (r.ebx !== undefined && r.ebx !== null) r.ebx = lo(r.ebx, i);
      c.X(u32(o + 0x54), 0x24, OUT, m.u32(I));
      const q = c.A(0x00722050, m.u32(OUT));
      const p = c.A(0x00722050, m.u32(u32(o + 4)));
      r.edi = q;
      const club = c.under([0, 1, 1], () => c.X(vb(m, p, 4), 0x98));
      const nation = c.under([club, 0, 1, 1], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
      sum = r.ebp = u32(sum + c.A(0x00680150, q, nation, club, 0, 1, 1));
    }
    return sum;
  });

  // 006cb450 (thiscall on the manager; a club, a person of it, another
  // club, a person; ret 0x10): al = 1 when he can be part of the exchange
  def(0x006cb450, 4, 'u32', (R, t, buyer, who, to, person) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); to = u32(to);
    save(R, E, 'ebx', 'ebp');
    const r = regs(R, { ebx: t, ebp: who }), c = caller(R, E - 8, r);
    const bad = l => { h(l); return lo(r.eax, 0); };
    if (c.A(0x00722050, who) === 0) return bad('b461');                 // untested
    if (c.A(0x00723c90, who) !== u32(buyer)) return bad('b46e');        // untested
    if (c.a(0x006c23d0, null, who, to, 0) !== 0) return bad('b482');    // untested
    if (c.x(c.A(0x007220f0, who), 0x50, 0, 0) !== 0) return bad('b498');   // untested
    save(R, E - 8, 'esi');
    c.esp = E - 0xc;
    const l = r.esi = c.X(who, 0xfc);
    if (l !== 0) {
      const KEEP = u32(E + 4), FOUND = u32(E + 8), next = u32(l + 0xc);
      m.w8(FOUND, 0);
      m.w32(KEEP, m.u32(next));
      m.w32(next, m.u32(u32(l + 4)));
      save(R, E - 0xc, 'edi');
      c.esp = E - 0x10;
      for (;;) {
        const n = r.eax = m.u32(next);
        if (n === 0) break;
        const x = m.u32(n);
        m.w32(next, m.u32(u32(n + 4)));
        if (x === 0) { h('b4d7'); break; }                              // untested
        const id = m.i32(x);
        if (id < 0 || id >= m.i32(u32(t + 0x10))) { h('b4e2'); continue; }   // untested
        const e = r.edi = c.X(u32(t + 8), 0x24, id);
        if (e === 0) { h('b4f2'); continue; }                           // untested
        if (c.a(0x00719d10, e) !== 0) { h('b4fd'); continue; }
        r.eax = m.u32(u32(e + 4));
        if (r.eax !== u32(person)) { h('b508'); m.w8(FOUND, 1); }
        break;
      }
      m.w32(next, m.u32(KEEP));
      c.esp = E - 0xc;
      if (m.u8(FOUND) !== 0) return bad('b57a');
    }
    if (c.x(who, 0x154) !== 0) return bad('b52a');                      // untested
    if (c.x(c.A(0x00722050, who), 0x68) !== 0) return bad('b53c');      // untested
    if (c.x(c.A(0x00722050, who), 0x6c) !== 0) return bad('b54e');      // untested
    if (c.a(0x0076b550, c.A(0x00722050, who)) !== 0) return bad('b560');   // untested
    return c.A(0x006caf50, null, to, who, 1, 0);
  });
  // 00715010 (thiscall on an offer; a person; ret 4): al = 1 when the club
  // can offer him in exchange
  def(0x00715010, 1, 'u32', (R, o, who) => {
    const m = R.m, E = R.sp;
    o = u32(o); who = u32(who);
    const done = seh(R, E, 0x00a729f0);
    try {
      save(R, E - 0x28, 'ebx', 'ebp', 'esi', 'edi');
      const D1 = u32(E - 0x24), D2 = u32(E - 0x1c), BUF = u32(E - 0x14);
      const r = regs(R, { ebx: m.u8(0x00d0d312), esi: o }), c = caller(R, E - 0x38, r);
      r.ebx = 0;
      const mgr = c.A(PART, null, m.u8(0x00d0d312));
      m.w32(u32(E - 0x28), mgr);
      m.w32(D1, DATE_VT); m.w16(u32(D1 + 6), 0x76c); m.w16(u32(D1 + 4), 0);
      m.w32(u32(E - 4), 0);
      m.w32(D2, DATE_VT); m.w16(u32(D2 + 6), 0x76c); m.w16(u32(D2 + 4), 0);
      m.w8(u32(E - 4), 1);
      const x = c.A(0x006c02f0, mgr, m.u32(u32(o + 8)));
      r.ebp = who;
      r.edi = x;
      const bad = l => { h(l); return lo(r.eax, 0); };
      if (who === 0) return bad('5086');                                // untested
      const days = (D, p) => {
        const e = c.A(0x00806b70, x, BUF, m.u32(u32(o + 8)), p, 0, 0, 0, 0);
        m.w16(u32(D + 6), m.u16(u32(e + 6)));
        m.w16(u32(D + 4), m.u16(u32(e + 4)));
        return c.A(0x00975770, D, DATE);
      };
      const a = r.ebx = days(D1, who);
      const b = days(D2, m.u32(u32(o + 4)));
      if (i16(a) > i16(b) + 10) return bad('510a');
      const club = c.A(0x00723c90, m.u32(u32(o + 4)));
      if (club === 0) return bad('5116');                               // untested
      if (c.a(0x006cb450, mgr, m.u32(u32(o + 8)), who, club, m.u32(u32(o + 4))) === 0) return bad('512d');
      const I = u32(E + 4);
      m.w8(I, 0);
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i8(i) < m.i8(u32(o + 0x5c)); i++, m.w8(I, i)) {   // untested
        h('513c');
        r.edi = u32(o + 0x54);
        if (m.u32(c.X(u32(o + 0x54), 0x1c, m.u32(I))) === who) return bad('514e');
      }
      h('515d');
      return lo(r.eax, 1);
    } finally { done(); }
  });

  // 00678470 (thiscall; an index; ret 4): the 0x14-byte entry, or 0
  def(0x00678470, 1, 'u32', (R, t, i) => {
    const m = R.m, n = m.i32(u32(u32(t) + 0x54));
    if (n < 0 || i32(i) >= n) { h('848b'); return 0; }                  // untested
    return u32(m.u32(u32(u32(t) + 0x50)) + Math.imul(i32(i), 20));
  });

  // 006859b0 (thiscall on the shortlists; a club's list, its money, the
  // first entry; ret 0xc): the money shared out again between the entries:
  // those with a player get what their offers cost, the open ones a share
  // by how they stand; eax what the open ones got
  def(0x006859b0, 3, 'u32', (R, t, row, cash, from) => {
    const m = R.m, E = R.sp;
    t = u32(t); row = u32(row);
    const done = seh(R, E, 0x00a6b2f8);
    try {
      save(R, E - 0x2c, 'ebx', 'edi');
      const r = regs(R, { edi: row }), c = caller(R, E - 0x34, r);
      const TOT = u32(E - 0x24);
      m.w32(u32(E - 0x20), t);
      const id = m.i32(u32(row + 8));
      let club = 0;
      if (id !== -1) {
        const db = m.u32(0x00d54edc);
        if (id < m.i32(u32(db + 0x14))) { h('59e9'); club = c.X(u32(db + 0xc), 0x24, id); }   // untested
        else if (id < m.i32(u32(m.u32(db) + 8))) club = c.X(m.u32(db), 0x24, id);
      } else h('59da');                                                 // untested
      r.ebx = club;
      m.w32(TOT, 0);
      if (club === 0) { h('5a12'); return 0; }                          // untested
      save(R, E - 0x34, 'esi');
      c.esp = E - 0x38;
      const ARR = u32(E - 0x18), CNT = u32(E - 0x14), CAP = u32(E - 0x10), OBJ = u32(E - 0x1c);
      const SUM = u32(E - 0x28), I = u32(E - 0x29), CASH = u32(E + 8);
      m.w32(ARR, 0); m.w8(CNT, 0); m.w32(OBJ, 0x00bfdd10); m.w8(CAP, 0);
      m.w32(u32(E - 4), 0);
      m.w32(SUM, 0);
      m.w8(I, from);
      const items = u32(row + 4), last = u32(row + 1);
      const put = v => {
        if (m.u8(CNT) === m.u8(CAP)) {
          const n = i8(m.u8(CAP) + 1);
          m.w8(CAP, n);
          m.w32(ARR, c.A(0x00401050, 0x00eecc70, m.u32(ARR), u32(n << 2)));
        }
        m.w32(u32(m.u32(ARR) + 4 * m.i8(CNT)), v);
        m.w8(CNT, m.u8(CNT) + 1);
      };
      let k = i8(from);
      if (k < m.i8(last)) {
        save(R, E - 0x38, 'ebp');
        c.esp = E - 0x3c;
        let left = r.ebp = i32(cash);
        const spend = v => { left = i32(left - i32(v)); if (left <= 0) left = 0; r.ebp = left; };
        for (; k < m.i8(last); k = i8(k + 1), m.w8(I, k)) {
          const e = r.esi = u32(m.u32(items) + 40 * k), f = x => m.i32(u32(e + x));
          if (m.u8(e) !== 1) continue;
          if (f(0x14) > -1) {
            const his = () => {
              const who = c.A(0x004047b0, 0x00d54ec8, f(0x14));
              return c.A(0x00759420, club, c.under([e], () => c.A(0x00722050, who)), e);
            };
            if (f(0x20) > -1) {
              const o = r.edi = c.A(0x006c3330, m.u32(u32(t + 0x6c)), f(0x20));
              if (o === 0) h('5a9e');                                   // untested
              else if (c.a(0x00719d10, o) !== 0) { h('5aab'); m.w32(u32(e + 0x20), 0xffffffff); }   // untested
              else spend(c.X(o, 0x1c, 1));
              r.edi = row;
            } else if (f(0x14) === f(0x1c)) h('5b0f');
            else if (m.u8(u32(e + 0x25)) === 4) {
              h('5b17');
              const v = Math.min(i32(his()), f(0xc));
              m.w32(u32(e + 0xc), v);
              spend(v);
            } else if (m.u8(u32(e + 0x24)) === 1) {
              h('5b59');
              const v = Math.min(div(his(), 4), f(0xc));
              m.w32(u32(e + 0xc), v);
              spend(v);
            }
            put(0);
          } else {
            if (f(0x1c) === -1) { h('5ba0'); m.w32(u32(e + 8), -f(4)); }   // untested
            const s = u32(m.i8(u32(e + 0x26)) - 1), flags = m.u16(u32(e + 2));
            const part = by => div(Math.imul(f(8), by), Math.max(f(4), 1000));
            let v = 0;
            const cut = a => { v = ftol(v * f64(m, a)); };
            if (s <= 4) h('5bb6:' + s);
            if (s <= 3) {
              v = part(s <= 1 ? -100 : s === 2 ? -75 : -10);
              m.w32(CASH, v);
              if (flags & 1) cut(0x00adb650);
              else if (s !== 3 && (flags & 4)) cut(0x00ab6d28);
            } else if (s === 4) v = part(-10);
            if (v < 0) { h('5c8e'); v = 0; }                            // untested
            m.w32(SUM, m.i32(SUM) + v);
            put(v);
          }
        }
        m.w32(CASH, left);
        c.esp = E - 0x38;
      }
      k = i8(from);
      if (k < m.i8(last)) {
        const J = u32(E + 0xc), N = u32(E - 0x20), DIV = u32(E + 4);
        m.w8(J, 0);
        for (; k < m.i8(last); k = i8(k + 1), m.w8(J, m.u8(J) + 1)) {
          const e = u32(m.u32(items) + 40 * k);
          if (m.u8(e) !== 1 || m.i32(u32(e + 0x14)) !== -1) continue;
          h('5d2a');
          m.w32(DIV, Math.max(m.i32(SUM), 1));
          m.w32(N, c.X(OBJ, 0x24, m.u32(J)));
          const v = ftol(m.i32(CASH) * (m.i32(N) / m.i32(DIV)));
          m.w32(u32(m.u32(items) + 40 * k + 0xc), v);
          m.w32(TOT, m.i32(TOT) + v);
        }
      }
      m.w32(OBJ, 0x00bfdd10);
      c.esp = E - 0x34;
      if (m.u32(ARR) !== 0) {
        c.esp = E - 0x34;
        c.A(FREE, null, m.u32(ARR));
        m.w32(ARR, 0);
      }
      m.w8(CNT, 0); m.w8(CAP, 0);
      m.w32(OBJ, 0x00ae2990);
      return m.u32(TOT);
    } finally { done(); }
  });

  // 006c1210 (a club's nation entry, a person, an offer; ret 0xc): al = 1
  // when a club says yes: the fee against his worth to it (more for one on
  // high wages), what comes later (+0x58) and the share paid at once (+0x5d)
  def(0x006c1210, 3, 'u32', (R, t, nation, p, o) => {
    const m = R.m, E = R.sp;
    nation = u32(nation); p = u32(p); o = u32(o);
    save(R, E - 8, 'edi');
    if (nation === 0) { h('121c'); return lo(eaxIn(R), 0); }            // untested
    save(R, E - 0xc, 'esi');
    if (p === 0) { h('122e'); return lo(eaxIn(R), 0); }                 // untested
    save(R, E - 0x10, 'ebp');
    if (o === 0) { h('1241'); return lo(eaxIn(R), 0); }                 // untested
    save(R, E - 0x14, 'ebx');
    const CON = u32(E - 8), X = u32(E - 4), FEE = u32(E + 4), WAGE = u32(E + 8), CAP = u32(E + 0xc);
    const r = regs(R, { esi: p, ebp: o }), c = caller(R, E - 0x18, r);
    const con = c.X(vb(m, p, 4), 0xdc);
    const money = r.edi = m.u32(u32(nation + 0xd0));
    r.ebx = m.u32(money);
    m.w32(CON, con);
    m.w32(WAGE, 0);
    const kind = c.under([1, 1], () => c.A(0x007ce5c0, vb(m, p, 4)));
    const cap = r.ebx = Math.max(i32(c.X(money, 0x20, kind, 1, 1)), 100);
    m.w32(CAP, cap);
    if (con !== 0) m.w32(WAGE, m.u32(u32(con + 0x10)));
    const f = k => m.i32(u32(o + k)), rank = m.i8(u32(o + 0x5d));
    const dear = () => cap * f64(m, 0x00beda10) <= m.i32(WAGE);
    const ans = (l, v) => { h(l); return lo(r.eax, v ? 1 : 0); };
    if (f(0x14) <= 0) return ans('1433', dear() && rank >= 0x32);
    const club = c.under([0, 1, 1], () => c.A(0x0074d2e0, m.u32(u32(o + 8))));
    let v = i32(c.A(0x00680150, p, nation, club, 0, 1, 1));
    r.edi = v;
    m.w32(X, v);
    const val = i32(c.X(p, 0x1c));
    if (val < v) { h('12e8'); v = val; m.w32(X, v); }
    if (m.i32(WAGE) !== 0) {
      const w = m.i32(u32(con + 0x10));
      m.w32(FEE, w);
      if (w > cap) {
        h('1305');
        if (w >= 2 * cap) m.w32(FEE, 2 * cap);
        v = i32(v - withRegs(R, r, () => ftolAt(R, E - 0x18, 0x006c1326, (m.i32(FEE) / m.i32(CAP) - f64(m, 0x00ab62b8)) * m.i32(X))));
      }
    }
    const q = div(Math.max(v, 0), 4), fee = f(0x14);
    m.w32(X, q);
    m.w32(FEE, fee);
    if (fee > -1 && q * f64(m, 0x00bee8d0) <= fee) {
      const later = f(0x58);
      if (later > -1) {
        if (later >= 3 * q) return ans('137e', rank >= 0x32 || cap * f64(m, 0x00beda10) >= m.i32(WAGE));
        return ans('13b6', later >= 2 * q && dear() && rank >= 0x64);
      }
      return ans('13dc', dear() && rank >= 0x32);
    }
    if (fee > -1 && !(q * f64(m, 0x00ae87d8) < fee)) return ans('1454', false);
    return ans('1417', dear() && rank >= 0x32);
  });
  // 006c0e30 (a buying club, the club, a person, his entry of the shortlist,
  // the share paid at once; ret 0x14): al = 1 when an offer without money
  // can go on
  def(0x006c0e30, 5, 'u32', (R, t, buyer, club, p, entry, share) => {
    const m = R.m, E = R.sp;
    buyer = u32(buyer); club = u32(club); p = u32(p);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const SCORE = u32(E + 0xc);
    const r = regs(R, { esi: p }), c = caller(R, E - 0x14, r);
    const con = c.X(vb(m, p, 4), 0xdc);
    r.edi = 0;
    m.w32(u32(E - 4), con);
    m.w32(SCORE, 0);
    const bad = l => { h(l); return lo(r.eax, 0); };
    if (con === 0 || (m.u8(u32(con + 0x26)) & 0x40) !== 0) return bad('0e59');
    r.ebx = buyer;
    if (buyer === 0) return bad('0e6f');                                // untested
    r.ebp = club;
    if (club === 0) return bad('0e7b');
    const N = x => c.A(0x0074d2e0, x);
    if (N(buyer) === 0 || N(club) === 0) return bad('0e97');            // untested
    if (c.X(N(buyer), 0x34) === 0 || c.X(N(club), 0x34) === 0) return bad('0ec5');   // untested
    if (c.a(0x00722530, null, c.X(vb(m, p, 4), 0x9c)) !== 0) return bad('0eea');
    const comp = c.A(0x0074d2f0, club);
    share = i8(share);
    if (comp !== 0 && c.X(c.A(0x0074d2f0, club), 8) === 0x308 && share < 0x64) return bad('0f17');
    // 006c0f1d: a score, 0 or more to go on
    const more = n => m.w32(SCORE, m.u32(SCORE) + n);
    const id = x => c.X(c.A(0x0074d2f0, x), 8);
    const f26 = m.u8(u32(con + 0x26));
    const half = div(share, 2);
    r.ebx = lo(buyer, share);
    const theirs = N(buyer);
    c.under([theirs], () => N(club));
    if (c.a(0x007558c0, r.eax, theirs) !== 0) { h('0f39'); more(-0xc8); r.edi = m.u32(SCORE); }
    if (f26 & 2) { h('0f4f'); more(share); more(0xc8); }
    else {
      if (c.A(0x0074d2f0, club) !== 0 && id(club) === 0x31d) { h('0f82'); more(-0x4b); r.edi = m.u32(SCORE); }
      if (f26 & 1) { h('10cb'); more(2 * share); }
      else {
        h('0f97');
        r.ebx = u32(share);
        r.edi = u32(half);
        more(half - 0x64);
        const kind = i8(c.X(vb(m, p, 4), 0x158, club));
        if (kind > 0 && kind <= 3) return bad('0fc6');
        if (kind === 4) { h('0fd2'); more(half - 0x32); }
        else {
          h('0fdf');
          more(share);
          if (c.A(0x0074d2f0, club) !== 0 && (id(club) === 0x308 || id(club) === 0x322)) {
            r.edi = buyer;
            if (c.A(0x0074d2f0, buyer) !== 0) {
              h('1039');
              let same;
              if (id(club) === 0x308) {
                same = id(buyer) === 0x308;
                if (!same && m.i16(u32(buyer + 0x48)) > 0x128e) { h('106b'); more(0x19); }
              } else same = id(club) === 0x322 && id(buyer) === 0x322;
              if (same) { h('10a5'); more(i8(c.X(vb(m, p, 4), 0x28, 0)) >= 0x15 ? 0x4b : 0x96); }
            }
          }
        }
      }
    }
    if (m.u32(u32(con + 0x28)) & 0x10) { h('10e5'); more(0x32); }
    if (u32(entry) !== 0) {
      const k = m.i8(u32(u32(entry) + 0x26));
      if (k >= 1 && k <= 3) { h('110a'); more(0x64); }
      else if (k >= 5 && k <= 7) return bad('11e3');
    }
    if (c.x(p, 0x44) === 0) {
      h('111e');
      const K1 = r.edi = N(buyer);
      const K2 = r.ebx = N(club);
      const rank = K => m.u16(u32(c.X(K, 0x34) + 0x60));
      r.edi = lo16(K1, rank(K1));
      m.w16(u32(E + 8), rank(K2));
      r.ebx = buyer;
      m.w16(u32(E + 0x14), rank(N(buyer)));
      const x10 = c.X(p, 0x10);
      c.under([p, 2, x10], () => N(club));
      const v = i16(c.A(0x00756600, r.eax, p, 2, x10));
      r.esi = u32(v);
      const w = div(i16(c.A(0x00754570, N(buyer))), -100) - 5 * m.i16(u32(E + 0x14));
      more(10 * (i16(r.edi) - m.i16(u32(E + 8))) - Math.abs(v + w));
    }
    const all = m.i32(SCORE);
    return lo(u32(all), all >= 0 ? 1 : 0);
  });
  // 006c1460 (the club, a buying club, a person, his entry, the share paid
  // at once, the fee, what comes later or -1; ret 0x1c): al = 1 when the
  // fee is enough
  def(0x006c1460, 7, 'u32', (R, t, club, buyer, p, entry, share, fee, later) => {
    const m = R.m, E = R.sp;
    club = u32(club); buyer = u32(buyer); p = u32(p);
    save(R, E - 8, 'esi');
    if (buyer === 0) { h('146c'); return lo(eaxIn(R), 0); }             // untested
    save(R, E - 0xc, 'ebx', 'ebp', 'edi');
    const r = regs(R, { edi: p }), c = caller(R, E - 0x18, r);
    const FEE = u32(E + 0x18);
    const con = r.ebx = c.X(vb(m, p, 4), 0xdc);
    const bad = l => { h(l); return lo(r.eax, 0); };
    const n1 = r.esi = c.A(0x0074d2e0, buyer);
    if (n1 === 0) return bad('149d');                                   // untested
    r.ebp = club;
    if (c.A(0x0074d2e0, club) === 0) return bad('14b0');                // untested
    const rank = i8(c.A(0x00754400, n1));
    m.w8(u32(E + 0xc), rank);
    const lim = rank === -2 || rank === -1 ? 0x50 : rank === 0 ? 0x46 : rank === 1 ? 0x3c : rank === 2 ? 0x32 : 0x64;
    m.w8(u32(E + 8), 0x64);
    m.w8(u32(E + 8), lim);
    m.w32(u32(E - 4), m.u32(u32(con + 0x2c)));
    fee = i32(fee); later = i32(later);
    const enough = by => {
      const n2 = c.under([0, 1, 1], () => c.A(0x0074d2e0, club));
      const v = i32(c.A(0x00680150, p, n1, n2, 0, 1, 1)), K = f64(m, 0x00bee8d0), q = div(v, by);
      m.w32(u32(E + 4), v);
      m.w32(u32(E + 0xc), q);
      if (q * K > fee) return false;
      if (later <= -1) { h('18f9'); return true; }                      // untested
      m.w32(FEE, fee + later);
      return !(v * K > m.i32(FEE));
    };
    const good = () => { h('1647'); return lo(r.eax, i8(share) >= m.i8(u32(E + 8)) ? 1 : 0); };
    if ((m.u32(u32(con + 0x28)) & 0x14) !== 0 || m.i8(u32(con + 0x30)) <= -30 || (m.u8(u32(con + 0x26)) & 3) !== 0) {
      return enough(4) ? good() : bad('1881');
    }
    if (!enough(rank === -2 ? 5 : 4)) return bad('1655');
    const big = i16(c.A(0x00754570, n1)) > 0x1770;
    const is = k => c.x(con, 0x20) === k;
    if (rank === -2) { h('162f'); if (big && is(1)) return bad('1645'); }   // untested
    else if (rank === -1) { h('16de'); if (is(1) || (big && is(2))) return bad('16f8'); }   // untested
    else if (is(1) || is(2) || (big && is(3))) return bad('17df');
    return good();
  });
  // 006d4540 (thiscall on the manager; a person, an offer for him; ret 8):
  // his club's answer to it: on (006d3960) or no (006d1140)
  def(0x006d4540, 2, 'u32', (R, t, p, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); o = u32(o);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const T = u32(E - 4), BUY = u32(E + 8), ENT = u32(E + 4);
    const r = regs(R, { ebx: t }), c = caller(R, E - 0x14, r);
    const reg = c.A(PART, null, m.u8(0x00d0d310));
    r.esi = o;
    const buyer = m.u32(u32(o + 8));
    m.w32(BUY, buyer);
    m.w32(T, reg);
    const club = c.A(0x00719ff0, o);
    r.edi = p;
    r.ebp = club;
    c.X(vb(m, p, 4), 0xdc);
    const who = vb(m, p, 4);
    const nation = c.under([who, 0], () => c.A(0x0074d2e0, buyer));
    const e = c.A(0x0067b570, m.u32(T), nation, who, 0);
    m.w32(ENT, e);
    const end = yes => c.A((yes & 0xff) !== 0 ? 0x006d3960 : 0x006d1140, t, o, 0);
    if (c.x(o, KIND) !== 3) { h('45b6'); c.A(ERROR, null, 1, 0x00c02a78, 0); return end(0); }   // untested
    const N = x => c.A(0x0074d2e0, x);
    if (club !== 0 && N(club) !== 0 && m.u32(u32(N(club) + 0xd0)) !== 0 && c.x(m.u32(u32(N(club) + 0xd0)), 0x94) === 0) {
      h('4612');
      const n = c.under([p, o], () => N(club));
      return end(c.A(0x006c1210, t, n, p, o));
    }
    const small = !(m.i32(u32(o + 0x58)) > -1) && !(e !== 0 && m.u8(u32(e + 0x24)) === 4)
      && !(c.a(0x0074ecf0, m.u32(BUY), 0) !== 0 && m.i32(u32(o + 0x14)) > 0);
    m.w8(T, m.u8(u32(o + 0x5d)));
    h(small ? '4663' : '4684');
    if (small) return end(c.A(0x006c0e30, t, m.u32(BUY), club, p, m.u32(ENT), m.u32(T)));
    return end(c.A(0x006c1460, t, m.u32(BUY), club, p, m.u32(ENT), m.u32(T), m.u32(u32(o + 0x14)), m.u32(u32(o + 0x58))));
  });

  // 006db050 (thiscall on the manager; an offer; ret 4): a better offer
  // asked for: the money shared out again (006859b0), then 006da2c0 with
  // the entry's new sum, or the offer is given up (006d1310)
  def(0x006db050, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 8, 'ebx', 'esi', 'edi');
    const T = u32(E - 8), SUM = u32(E - 4), REG4 = u32(E + 4);
    const r = regs(R, { esi: t, edi: o }), c = caller(R, E - 0x14, r);
    m.w32(T, t);
    const nation = r.ebx = c.A(0x0074d2e0, m.u32(u32(o + 8)));
    const reg = c.A(PART, null, m.u8(0x00d0d310));
    m.w32(REG4, reg);
    const k = m.i32(u32(o + 0x28));
    if (k < 0 || k >= m.i32(u32(t + 0x20))) { h('b083'); return r.eax; }   // untested
    save(R, E - 0x14, 'ebp');
    c.esp = E - 0x18;
    const was = r.ebp = c.X(u32(t + 0x18), 0x24, k);
    if (was === 0) { h('b0a1'); return 0; }                             // untested
    const drop = (l, b) => { h(l); return c.A(0x006d1310, t, o, 0, b); };
    if (c.A(0x00753030, nation) !== 0 && c.x(vb(m, c.A(0x00753030, nation), 4), 0x140) !== 0) return drop('b105', 0);   // untested
    const club = () => c.A(0x00723c90, m.u32(u32(o + 4)));
    if (m.u32(u32(o + 4)) !== 0 && club() !== 0 && c.A(0x0074d2e0, club()) !== 0 && c.A(0x0074d2e0, club()) === nation) return drop('b105', 0);   // untested
    const row = r.esi = c.A(0x00678470, reg, m.u32(u32(nation + 8)));
    if (row === 0) return drop('b2a1', 0);                              // untested
    const cash = c.under([0], () => c.X(m.u32(u32(nation + 0xd0)), 0x30));
    r.esi = reg;
    const more = c.A(0x006859b0, reg, row, cash, 0);
    m.w32(SUM, more);
    let e = r.esi = c.A(0x0067b570, reg, nation, m.u32(u32(was + 4)), 1);
    if (e === 0) {
      h('b164');
      if (c.A(0x00722050, m.u32(u32(was + 4))) === 0) return drop('b29f', 1);
      const fee = m.u32(u32(was + 0x14));
      const buyer = c.under([fee, more], () => c.A(0x004027f0, nation));
      const him = c.under([buyer, fee, more], () => c.A(0x00722050, m.u32(u32(o + 4))));
      r.esi = reg;
      const v = c.A(0x00693010, reg, him, buyer, fee, more);
      m.w32(REG4, v);
      e = r.esi = c.A(0x0067b570, reg, nation, m.u32(u32(was + 4)), 0);
      if (e === 0) { h('b1b1'); return c.A(0x006d1310, t, o, v, 1); }
      if (m.u32(u32(e + 0x14)) !== m.u32(u32(m.u32(u32(was + 4)) + 8))) return drop('b29f', 1);
      h('b1db');
    }
    if (m.i32(u32(e + 0x14)) === -1) { h('b1e3'); c.A(ERROR, null, 1, 0x00c02bf8, 0); return drop('b29f', 1); }   // untested
    const p = c.A(0x00404730, m.u32(0x00d54efc), m.u32(u32(e + 0x14)));
    m.w32(REG4, p);
    if (p === 0 || c.x(p, 0x144) !== 0) { h('b28e'); c.A(ERROR, null, 1, 0x00c02bb0, 0); return drop('b29f', 1); }   // untested
    if (c.x(p, 0x148) !== 0) return drop('b29f', 1);                    // untested
    m.w32(u32(e + 0xc), m.u32(u32(e + 0xc)) + more);
    if (c.x(was, KIND) === 3) {                                         // untested
      if (m.u8(u32(e + 0x24)) === 0) return drop('b29f', 1);
      const buyer = c.under([e], () => c.A(0x004027f0, nation));
      return c.A(0x006d8760, t, m.u32(u32(was + 4)), buyer, e);
    }
    if (m.i32(u32(e + 0x14)) === -1) return drop('b29f', 1);            // untested
    h('b26a');
    const fee = m.u32(u32(was + 0x14));
    const buyer = c.under([e, fee], () => c.A(0x004027f0, nation));
    return c.A(0x006da2c0, t, m.u32(u32(was + 4)), buyer, e, fee);
  });

  // 006c3f30 (thiscall on the manager; an offer that ends; ret 4): the
  // person's standing after it (005dba10 with 1, 0) when it says who he is
  // (vf 8)
  def(0x006c3f30, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a6d8a8);
    try {
      save(R, E - 0x14, 'esi', 'edi');
      const D = u32(E - 0x14), r = regs(R, {}), c = caller(R, E - 0x1c, r);
      const mgr = r.edi = c.A(PART, null, m.u8(0x00d0d30f));
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      r.esi = o;
      m.w32(u32(E - 4), 0);
      const x = c.X(o, 8);
      if (x === 0) { h('3f9e'); return 0; }                             // untested
      const per = c.under([x, 1, 0], () => c.A(0x00722030, m.u32(u32(o + 4))));
      return c.A(0x005dba10, mgr, per, x, 1, 0);
    } finally { done(); }
  });

  // 00769420 (thiscall on a player): the most (007724a0) one of the entries
  // of his list at +0x2c has, ax; -1 when he has none (vf 0x20)
  def(0x00769420, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    if (c.x(t, 0x20) === 0) return u32(r.eax | 0xffff);
    h('9434');
    const l = () => m.u32(u32(t + 0x2c)), I = u32(E - 4);
    const first = l();
    save(R, E - 8, 'ebx', 'ebp', 'esi');
    c.esp = E - 0x14;
    r.ebp = 0;
    if (first !== 0) c.A(0x00797330, first, 0);
    let best = 0;
    for (let i = 0; ; i = i8(i + 1)) {
      r.ebx = lo(r.ebx || 0, i);
      m.w8(I, i);
      if (i >= (c.x(t, 0x20) !== 0 ? i8(c.A(0x00522880, l())) : 0)) break;
      if (l() === 0) continue;                                          // untested
      const e = r.esi = c.A(0x00797330, l(), m.u32(I));
      if (e === 0 || i16(c.A(0x007724a0, e, 0)) <= i16(best)) { h('949a'); continue; }
      best = r.ebp = c.A(0x007724a0, e, 0);
    }
    return lo16(r.eax, best);
  });

  // ---- a person who answers himself, the end of a deal ------------------------------

  const MSG_VT = 0x00bfb244, MSG_VT4 = 0x00bfb234, LIST_VT = 0x00aca3f8;
  // the 0x7c-byte message of 006db410 / 006dba70, built at O (0074b770)
  function offerMsg(R, c, O) {
    const m = R.m;
    c.A(0x0074b770, O);
    m.w32(O, MSG_VT); m.w32(u32(O + 4), MSG_VT4);
    m.w32(u32(O + 0x24), LIST_VT); m.w32(u32(O + 0x28), 0); m.w8(u32(O + 0x2c), 0);
    m.w32(u32(O + 0x6c), 0);
    for (const [k, v] of [[0x70, 0], [0x71, 0], [0x72, 3], [0x78, 1], [0x79, 0], [0x7a, 0]]) m.w8(u32(O + k), v);
  }
  // 0064cb10 (thiscall on that message): its end
  def(0x0064cb10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r);
    const p = r.eax = m.u32(u32(t + 0x28));
    m.w32(u32(t + 0x24), LIST_VT);
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 0x28), 0); }
    m.w8(u32(t + 0x2c), 0);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    return r.eax;
  });

  // 00587200 (thiscall on that message; a person, an offer, his contract
  // item, another item or 0, a list or 0, a byte; ret 0x18): it filled in;
  // al 0 for an item without a contract
  def(0x00587200, 6, 'u32', (R, t, who, o, item, item2, list, last) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); o = u32(o); item = u32(item); item2 = u32(item2); list = u32(list);
    save(R, E - 4, 'ebp');
    const F = k => m.u32(u32(t + k)), W = (k, v) => m.w32(u32(t + k), v);
    const B8 = (k, v) => m.w8(u32(t + k), v);
    const fee = m.u32(u32(o + 0x14));
    save(R, E - 8, 'esi');
    const r = regs(R, { ebp: o, esi: t, eax: fee });
    m.w32(u32(E - 4), fee);
    const con = m.u32(u32(item + 4));
    if (con === 0) { h('721b'); return 0; }                             // untested
    save(R, E - 0xc, 'ebx');
    r.ebx = item2;
    if (item2 !== 0 && m.u32(u32(item2 + 4)) === 0) { h('7233'); return 0; }   // untested
    save(R, E - 0x10, 'edi');
    const c = caller(R, E - 0x14, r);
    const L = r.edi = u32(t + 0x24), I = u32(E + 8);
    c.X(L, 0x18, 1, 1);
    const n = list !== 0 ? m.u8(u32(list + 8)) : 0;
    B8(0x68, n);
    m.w8(I, 0);
    if (i8(n) > 0) {
      let i = 0;
      do {
        r.ebx = m.u32(L);
        const x = c.X(list, 0x24, m.u32(I));
        c.X(L, 4, x);
        m.w8(I, ++i);
      } while (i8(i) < m.i8(u32(t + 0x68)));
      r.ebx = item2;
    }
    W(0x20, who);
    r.edi = item;
    // the club a contract is with: the first of its nation's list
    const first = k => {
      const y = m.u32(u32(k + 8));
      return m.i8(u32(y + 0x60)) > 0 ? c.X(u32(y + 0x58), 0x24, 0) : 0;
    };
    W(0x34, first(con));
    B8(0x38, m.u8(u32(item + 8)));
    B8(0x39, c.x(o, KIND));
    W(0x3c, m.u32(u32(E - 4)));
    W(0x40, m.u32(u32(o + 0x14)));
    W(0x44, m.u32(u32(o + 4)));
    W(0x48, item2 !== 0 ? first(m.u32(u32(item2 + 4))) : 0);
    if (item2 !== 0) h('7310');                                         // untested
    B8(0x4c, item2 !== 0 ? c.x(m.u32(u32(item2 + 4)), 0x1c) : 0xff);
    W(0x5c, 0x80000000);
    W(0x64, 0x80000000);
    r.ebx = u32(t + 0x5c);
    W(0x60, m.u32(u32(item + 0x1c)));
    W(0x58, 0);
    B8(0x70, last);
    W(0x74, 0);
    B8(0x78, m.u8(u32(o + 0x18)));
    B8(0x79, m.u8(u32(o + 0x3f)) === 0 ? 1 : 0);
    const N = () => c.A(0x0074d2e0, F(0x34));
    let small = 1;
    if (c.x(who, 0x138) !== 0 && F(0x34) !== 0 && N() !== 0 && c.A(0x00753030, N()) !== 0) {
      h('7398');
      const q = c.A(0x00753030, N()), boss = r.ebp = q !== 0 ? vb(m, q, 4) : 0;
      const per = r.edi = c.A(0x00722030, who);
      const half = div(i16(c.A(0x00754570, N())), 2);
      m.w32(u32(E + 0x18), half);
      small = i16(c.A(0x007237a0, vb(m, per, 4), boss, 1)) < half ? 1 : 0;
      r.edi = item;
    }
    B8(0x7a, small);
    const pl = () => c.A(0x00722050, who);
    if (who !== 0 && pl() !== 0) B8(0x71, c.x(vb(m, pl(), 4), 0x24));
    const age = k => {
      if (i8(c.x(who, 0x17c)) <= 5 && pl() !== 0 && i16(c.X(pl(), 0x10)) > 0x186a) {   // untested
        h('746c');
        if (c.x(who, 0x28, 0) !== 0) { B8(k, 5); return; }
      }
      B8(k, (i8(c.x(who, 0x174)) >= 0xf ? 1 : 0) + 3);
    };
    if (m.u8(u32(t + 0x71)) === 0) { h('743c'); age(0x71); }
    age(0x72);
    if (m.u32(u32(item + 4)) !== 0 && c.x(m.u32(u32(item + 4)), 0x1c) === 5) { h('74fe'); W(0x34, m.u32(u32(m.u32(u32(item + 4)) + 0x38))); }   // untested
    r.ebp = item2;
    if (item2 !== 0 && m.u32(u32(item2 + 4)) !== 0 && c.x(m.u32(u32(item2 + 4)), 0x1c) === 5) { h('751f'); W(0x48, m.u32(u32(m.u32(u32(item2 + 4)) + 0x38))); }   // untested
    W(0x30, c.A(0x00722d30, who));
    if (F(0x30) === 0) W(0x30, c.A(0x00723c90, who));
    const own = k => {
      const z = F(k) !== 0 ? c.A(0x0074f5b0, F(k), 1) : 0;
      if (z === 0) h('75' + k.toString(16));                            // untested
      return z !== 0 ? vb(m, z, 4) : 0;
    };
    W(0x50, own(0x30));
    const p = pl(), it = item2 !== 0 ? item2 : item;
    if (p !== 0) {
      const o1 = u32(t + 0x64), o2 = u32(t + 0x5c);
      const how = c.under([o2, o1], () => c.X(m.u32(u32(it + 4)), 0x20));
      const v = c.under([o2, o1, how], () => c.A(0x0078fdd0, it));
      const nation = c.under([o2, o1, how, v], () => c.A(0x0074d2e0, F(item2 !== 0 ? 0x48 : 0x34)));
      const val = c.A(0x0068b4b0, c.under([o2, o1, how, v, nation], () => pl()), nation, v, how, o1, o2);
      m.w32(u32(E + 0x18), val);
      wf32(m, u32(t + 0x58), i32(val));
    } else {                                                            // untested
      h('760f');
      W(0x5c, m.u32(u32(item + 0x14)));
      W(0x64, 0);
    }
    if (item2 !== 0) {                                                  // untested
      if (F(0x64) & 0x200) { h('75c5'); const x = m.u32(u32(F(0x34) + 0x90)); if (x !== 0) W(0x6c, x); }
    } else if (F(0x5c) & 0x800) {                                       // untested
      h('7622');
      if (F(0x30) === 0) W(0x5c, F(0x5c) - 0x800);
      else { const x = m.u32(u32(F(0x30) + 0x90)); if (x !== 0) W(0x6c, x); }
    }
    c.esp = E - 0x10;
    r.edi = (R.regs || {}).edi;
    const k = m.u8(u32(t + 0x38));
    if (k === 2 || F(0x48) !== 0) {
      if (F(0x48) !== 0) {                                              // untested
        h('767a');
        W(0x34, F(0x48));
        if (c.A(0x0074f9c0, F(0x34)) !== 0) W(0x74, m.u32(u32(c.A(0x0074f9c0, F(0x34)) + 0x20)));
        const x = m.u8(u32(t + 0x4c));
        B8(0x39, x === 1 ? 3 : x === 2 ? 4 : 1);
      }
    } else if (k === 3 && F(0x30) !== 0 && c.A(0x0074f9c0, F(0x30)) !== 0) {   // untested
      h('7663');
      W(0x74, m.u32(u32(c.A(0x0074f9c0, F(0x30)) + 0x20)));
    }
    const z = own(0x34);
    W(0x54, z);
    return lo(z, 1);
  });

  // 006db750 (thiscall on the manager; a person, an offer; ret 8): the
  // person is out of the offer: his own ends (state 0xf); one he is only in
  // exchange for goes on without him
  def(0x006db750, 2, 'u32', (R, t, who, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); o = u32(o);
    save(R, E - 8, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, esi: o }), c = caller(R, E - 0x14, r);
    m.w32(u32(E - 8), t);
    const from = c.A(0x00719ff0, o);
    m.w32(u32(E - 4), from);
    r.edi = who;
    c.X(o, 0x9c, who, 3);
    c.X(who, 0x104, m.u32(u32(o + 0x1c)));
    if (m.u32(u32(o + 4)) === who) {
      c.A(0x00719d40, o, 0xf);
      c.A(0x006cabb0, t, o, 0xa, 0);
      const x = c.X(who, 0xc8, m.u32(u32(o + 8)), 0);
      if (x !== 0 && m.u8(u32(x + 8)) !== 3) { h('b7c6'); m.w8(u32(x + 8), 5); }   // untested
      return x;
    }
    h('b7d3');                                                          // untested
    const I = u32(E + 8);
    save(R, E - 0x14, 'ebp');
    c.esp = E - 0x18;
    m.w8(I, 0);
    for (let i = 0; i8(i) < i8(c.x(o, COUNT)); m.w8(I, ++i)) {
      if (m.u32(c.X(o, ITEM, m.u32(I))) !== who) continue;
      c.X(o, 0x44, m.u32(I));
      if (from !== 0 && c.a(0x0074ecf0, from, 0) === 0) {
        c.A(0x006d7620, t, o, 1);
        if (c.a(0x00719d10, o) !== 0) return r.eax;
      }
      if (c.a(0x0074ecf0, m.u32(u32(o + 8)), 0) === 0) {
        c.A(0x006daa40, t, o, 1);
        if (c.a(0x00719d10, o) !== 0) return r.eax;
      }
      break;
    }
    return c.X(who, 0xf4, from !== 0 ? m.u32(u32(from + 0x1c)) : 0);
  });

  // 006dba70 (thiscall on the manager; a person, his item, the item he took
  // or 0, a list; ret 0x10): he says no to the offer the item is of: he is out of
  // it, the ones in exchange too, it ends
  def(0x006dba70, 4, 'u32', (R, t, who, item, won, list) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); item = u32(item); won = u32(won);
    const done = seh(R, E, 0x00a6df36);
    try {
      save(R, E - 0x110, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x120), MSG = u32(S + 0x20), I = u32(S + 0x10);
      const r = regs(R, { ebx: 0, ebp: t, edi: who }), c = caller(R, S, r);
      m.w32(u32(S + 0x18), t);
      m.w32(u32(S + 0x14), 0);
      c.A(0x00722030, who);
      offerMsg(R, c, MSG);
      m.w32(u32(E - 4), 0);
      m.w32(I, c.A(PART, null, m.u8(0x00d0d30e)));
      r.esi = item;
      const id = m.i32(u32(item + 0xc));
      if (id === -1) {
        // a contract with his own club: the message (00554f10), the item goes
        h('bb33');
        const O = u32(S + 0x9c);
        c.A(0x0074b770, O);
        m.w32(O, 0x00bfac24); m.w32(u32(O + 4), 0x00bfac14);
        for (const k of [0x2c, 0x5c]) { m.w32(u32(O + k), DATE_VT); m.w16(u32(O + k + 6), 0x76c); m.w16(u32(O + k + 4), 0); }
        m.w32(u32(O + 0x70), 0x00ab5410); m.w16(u32(O + 0x74), 0);
        const from = m.u32(u32(m.u32(u32(item + 4)) + 8));
        m.w8(u32(E - 4), 1);
        const cl = r.ebp = m.i8(u32(from + 0x60)) > 0 ? c.X(u32(from + 0x58), 0x24, 0) : 0;
        const p = c.A(0x00722030, who);
        c.under([who, item], () => m.w32(u32(S + 0x14), p));
        c.A(0x00554f10, O, who, item);
        if (c.a(0x0074ecf0, cl, 0) !== 0 && p !== 0 && c.a(0x0075ee80, p) !== 0) { h('bbf9'); c.A(0x0064fd50, m.u32(I), O, cl, 0); }
        c.A(0x0064fed0, m.u32(I), O, who, 3);
        c.X(who, 0xf0, item);
        for (const k of [0x5c, 0x2c, 0xc]) m.w32(u32(O + k), DATE_VT);
        m.w32(u32(O + 4), 0x00ab5e84); m.w32(O, 0x00ab534c);
        const l = m.u32(u32(MSG + 0x28));
        m.w32(u32(MSG + 0x24), LIST_VT);
        return l !== 0 ? c.A(FREE, null, l) : l;
      }
      const end = l => { if (l) h(l); const x = c.A(0x0064cb10, MSG); return x; };
      if (id < 0 || id >= m.i32(u32(t + 0x10))) return end('bc7f');     // untested
      const o = r.esi = c.X(u32(t + 8), 0x24, id);
      if (o === 0) return end('bc9c');                                  // untested
      let other = 0;
      if (c.a(0x00719a80, o) !== 0) { h('bcad'); other = c.A(0x006c6f70, t, o); m.w32(u32(S + 0x14), other); }   // untested
      if (m.u32(u32(o + 4)) !== who) {
        // one of those in exchange: the offer is off
        h('bed0');                                                      // untested
        c.A(0x00587200, MSG, who, o, item, won, 0, 0);
        c.A(0x006c1d20, t, o, MSG, 0);
        c.A(0x006d13f0, t, o, 0, 0, 0, 1);
        return end();
      }
      c.A(0x006db750, t, who, o);
      if (other !== 0) c.A(0x006db750, t, who, other);
      const self = c.x(m.u32(u32(o + 4)), 0x140);
      r.ebp = won;
      if (self === 0 && (won === 0 || m.i32(u32(won + 0xc)) === -1)) {
        // the message; to the club he stays with as well
        h('bcfc');
        c.A(0x00587200, MSG, who, o, item, won, 0, list);
        const own = won !== 0 && m.i32(u32(won + 0xc)) === -1 && m.u32(u32(won + 4)) !== 0 ? m.u32(u32(m.u32(u32(won + 4)) + 8)) : 0;
        if (own !== 0 && c.A(0x004027d0, own, 0) !== 0) { h('bd3d'); c.A(0x006c1d20, t, o, MSG, c.A(0x004027d0, own, 0)); }
        else { h('bd51'); c.A(0x006c1d20, t, o, MSG, 0); }
      }
      if (won === 0) {
        // no better offer: by how much the bidder is the bigger club his
        // spirits (+0x10 of 00722050's object) go up
        h('bd69');
        if (c.a(0x0074ecf0, m.u32(u32(o + 8)), 0) !== 0 && c.x(o, KIND) !== 1) c.x(o, KIND);
        const to = r.edi = m.u32(u32(o + 8)), from = r.ebp = c.A(0x00719ff0, o);
        const p = c.A(0x00722050, m.u32(u32(o + 4)));
        m.w32(u32(S + 0x1c), p);
        const std = x => m.i16(u32(x + 0x48));
        if (to !== 0 && from !== 0 && p !== 0 && std(to) > std(from)) {
          const by = r.ebp = u32(m.u16(u32(to + 0x48)) - m.u16(u32(from + 0x48)));
          let k;
          if (std(to) > 0x1e46 && i16(c.X(p, 0x10)) < 0x128e) { h('bdea'); k = 0x00adb5e0; }
          else if (std(to) > 0x109a) { h('be6f'); k = 0x00adb640; } else { h('be82'); k = 0x00b054f0; }
          m.w32(I, i16(by));
          c.A(0x006bfb00, p, withRegs(R, r, () => ftolAt(R, S, 0x006dbe98, m.i32(I) * f64(m, k))));
        } else h('bea2');
      } else m.w8(I, 0);
      if (won !== 0) for (let i = 0; i8(i) < i8(c.x(o, COUNT)); m.w8(I, ++i)) {
        const e = c.X(o, ITEM, m.u32(I));
        const per = c.A(0x00722030, m.u32(e));
        if (per === 0) { h('be28'); continue; }                         // untested
        const l = u32(per + 0x54), CUR = u32(l + 0xc);
        m.w32(CUR, m.u32(u32(l + 4)));
        for (;;) {
          const n = m.u32(CUR);
          if (n === 0) break;
          const x = m.u32(n);
          m.w32(CUR, m.u32(u32(n + 4)));
          if (x === 0) { h('be44'); break; }                            // untested
          if (m.u32(u32(x + 0xc)) !== m.u32(u32(o + 0x1c))) continue;
          h('be4e');
          c.A(0x005db860, l, x);
          break;
        }
      }
      r.edi = t;
      c.A(0x006cabb0, t, o, 0xa, 0);
      if (other !== 0) c.A(0x006cabb0, t, other, 0xa, 0);
      c.A(0x006d9be0, t, o, 1);
      return end();
    } finally { done(); }
  });

  // 006db410 (thiscall on the manager; a person, his item, a list; ret 0xc):
  // he says yes: the message about it (00587200, 006c1d20), his other open
  // offers are out (state 0xf), the deal is done (006d9be0)
  def(0x006db410, 3, 'u32', (R, t, who, item, list) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); item = u32(item); list = u32(list);
    const done = seh(R, E, 0x00a6df13);
    try {
      save(R, E - 0xd4, 'ebx', 'esi', 'edi');
      const S = u32(E - 0xe0), MSG = u32(S + 0x1c);
      const r = regs(R, { ebx: t, esi: 0 }), c = caller(R, S, r);
      m.w32(u32(S + 0xc), t);
      m.w32(u32(S + 0x10), 0);
      offerMsg(R, c, MSG);
      m.w32(u32(E - 4), 0);
      m.w32(u32(S + 0x14), c.A(PART, null, m.u8(0x00d0d30e)));
      r.edi = item;
      const id = m.i32(u32(item + 0xc));
      const end = l => { if (l) h(l); return c.A(0x0064cb10, MSG); };
      if (id <= -1) {
        // a contract with his own club: room for him, money for him, signed
        r.esi = who;
        if (c.a(0x006c3fc0, t, who, item) !== 0 && c.a(0x006c4170, t, who, item) !== 0) { h('b717'); c.A(0x006d1640, t, who, item); }
        return end('b6f6');
      }
      if (id >= m.i32(u32(t + 0x10))) return end('b4c9');               // untested
      const o = r.ebx = c.X(u32(t + 8), 0x24, id);
      if (o === 0) return end('b4e0');                                  // untested
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const con = () => m.u32(u32(item + 4)), k1 = c.x(o, KIND);
      r.ebp = who;
      const club = () => (con() !== 0 ? m.u32(u32(con() + 8)) : 0);
      if (k1 !== 5 && c.x(o, KIND) !== 8 && c.x(m.u32(u32(o + 4)), 0x140) === 0 && club() !== 0 && c.x(club(), 0x18) !== 0) {
        h('b52c');
        c.A(0x00587200, MSG, who, o, item, 0, list, 0);
        c.A(0x006c1d20, t, o, MSG, 0);
      } else if (club() !== 0 && c.x(club(), 0x18) === 0) {
        // his new club is not of the kind that hears of it so: its manager does
        h('b56d');
        const M2 = u32(S + 0x98);
        const man = r.esi = c.A(0x004027d0, club(), 0);
        c.A(0x005227f0, M2);
        m.w8(u32(E - 4), 1);
        c.A(0x005610c0, M2, who, man);
        c.A(0x00650040, m.u32(u32(S + 0x14)), M2, man, 0xa);
        r.esi = m.u32(u32(S + 0x10));
        m.w8(u32(E - 4), 0);
      }
      else h('b5c0');                                                   // untested
      let other = 0;
      if (c.a(0x00719a80, o) !== 0) { h('b5cb'); other = r.esi = c.A(0x006c6f70, t, o); m.w32(u32(S + 0x10), other); }   // untested
      c.X(o, 0x9c, who, 2);
      if (other !== 0) c.X(other, 0x9c, who, 2);
      if (who === m.u32(u32(o + 4))) {
        const b = c.x(con(), 0x18);
        m.w8(u32(o + 0x18), b);
        if (other !== 0) m.w8(u32(other + 0x18), b);
        const four = c.x(o, KIND) === 4;
        if (four || c.x(o, KIND) === 3) {                               // untested
          h('b626');
          const d = c.A(c.x(o, KIND) === 4 ? 0x0071a2b0 : 0x007193b0, o, u32(S + 0x14)), to = u32(con() + 0x1c);
          m.w16(u32(to + 6), m.u16(u32(d + 6)));
          m.w16(u32(to + 4), m.u16(u32(d + 4)));
        }
      }
      const l = r.ebp = c.X(who, 0xfc);
      if (l !== 0) {
        const CUR = u32(l + 0xc);
        m.w32(CUR, m.u32(u32(l + 4)));
        for (;;) {
          const n = m.u32(CUR);
          if (n === 0) break;
          const x = m.u32(n);
          m.w32(CUR, m.u32(u32(n + 4)));
          if (x === 0) { h('b682'); break; }                            // untested
          const i = m.i32(x);
          if (i === m.i32(u32(item + 0xc)) || i < 0 || i >= m.i32(u32(t + 0x10))) continue;
          const e = r.esi = c.X(u32(t + 8), 0x24, i);
          if (e === 0 || e === other) { h('b6a4'); continue; }          // untested
          if (![0, 1, 5, 6].includes(m.u8(u32(e + 0x24)))) { h('b6bd'); continue; }
          h('b6c1');                                                    // untested
          const keep = r.edi = m.u32(CUR);
          c.A(0x00719d40, e, 0xf);
          c.A(0x006cabb0, t, e, 0xa, 0);
          m.w32(CUR, keep);
          r.edi = item;
        }
      }
      c.A(0x006d9be0, t, o, 1);
      c.esp = S;
      return end();
    } finally { done(); }
  });

  // ---- a loan's item ------------------------------------------------------------------

  // 00719260 (cdecl; the answer's place, a kind of days, a club): the date
  // a loan ends
  def(0x00719260, 3, 'u32', (R, _, out, days, club) => {
    const m = R.m, E = R.sp;
    out = u32(out); club = u32(club);
    const done = seh(R, E, 0x00a72ae8);
    try {
      m.w32(u32(E - 0x18), 0);
      const r = regs(R, {}), c = caller(R, E - 0x18, r);
      const reg = c.A(PART, null, m.u8(0x00d0d312));
      if ((days & 0xffff) === 0x1000) {
        save(R, E - 0x18, 'esi');
        c.esp = E - 0x1c;
        r.esi = club;
        const x = club !== 0 ? c.A(0x006c02f0, reg, club) : 0, D = u32(E - 0x14);
        if (x !== 0) {
          h('92e3');
          c.A(0x00807360, x, D, club, 0, 0, 1);
          m.w32(u32(E - 4), 0);
          let day = m.u16(u32(D + 4));
          if (i32(c.A(0x00975ee0, D, DATE)) < 0xe) {
            h('9311');
            const d = c.A(0x009761a0, D, 0x16c);
            m.w16(u32(D + 6), m.u16(u32(d + 6)));
            day = m.u16(u32(d + 4));
          }
          m.w16(u32(out + 4), day);
          m.w32(out, DATE_VT);
          m.w16(u32(out + 6), m.u16(u32(D + 6)));
          return out;
        }
        h('92b3');                                                      // untested
        m.w32(out, DATE_VT);
        m.w16(u32(out + 4), m.u16(NOW));
        m.w16(u32(out + 6), m.u16(YEAR));
        return out;
      }
      const n = i8(c.A(0x007190d0, null, days));
      m.w32(u32(E + 8), n);
      const k = withRegs(R, r, () => ftolAt(R, E - 0x18, 0x00719379, n * f64(m, 0x00c0a470)));
      const d = c.A(0x009761a0, DATE, u32(k));
      m.w32(out, DATE_VT);
      m.w16(u32(out + 4), m.u16(u32(d + 4)));
      m.w16(u32(out + 6), m.u16(u32(d + 6)));
      return out;
    } finally { done(); }
  });
  // 007193b0 (thiscall on an offer; the answer's place; ret 4): the same for
  // its days (+0x54) and club
  def(0x007193b0, 1, 'u32', (R, o, out) => {
    const m = R.m, E = R.sp;
    save(R, E - 4, 'esi');
    m.w32(u32(E - 4), 0);
    caller(R, E - 8, regs(R, { esi: u32(out) })).A(0x00719260, null, out, u32(m.i16(u32(u32(o) + 0x54))), m.u32(u32(u32(o) + 8)));
    return u32(out);
  });
  // 007193e0 (thiscall on an offer): the item its person gets (0x20 bytes),
  // with the loan's contract (0x40 bytes) at +4; 0 without memory
  def(0x007193e0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    const done = seh(R, E, 0x00a72b1e);
    try {
      save(R, E - 0x1c, 'ebx', 'ebp', 'edi');
      const D = u32(E - 0x14), X = u32(E - 0x1c), ST = u32(E - 4);
      const r = regs(R, { ebx: 0, edi: o }), c = caller(R, E - 0x28, r);
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(ST, 0);
      const a = c.A(NEW, null, 0x20);
      m.w32(X, a);
      m.w8(ST, 1);
      const it = r.ebp = a !== 0 ? c.A(0x0078fc50, a) : 0;
      m.w8(ST, 0);
      if (it === 0) { h('9444'); return 0; }                            // untested
      save(R, E - 0x28, 'esi');
      c.esp = E - 0x2c;
      const q = r.esi = c.A(NEW, null, 0x40);
      m.w32(X, q);
      m.w8(ST, 2);
      if (q !== 0) {
        c.A(0x00764e20, q);
        m.w32(q, 0x00c01c2c);
        m.w32(u32(q + 0x38), 0xffffffff);
        m.w8(u32(q + 0x3c), 3);
        m.w16(u32(q + 0x3e), 4);
      }
      m.w8(ST, 0);
      if (q === 0) { h('949d'); return 0; }                             // untested
      const W = (k, v) => m.w32(u32(q + k), v), H = (k, v) => m.w16(u32(q + k), v);
      m.w32(u32(it + 4), q);
      const d = c.A(0x007193b0, o, X);
      const day = m.u16(u32(d + 4)), year = m.u16(u32(d + 6));
      r.ebx = year;
      W(0x10, 0);
      m.w16(u32(D + 4), day);
      m.w16(u32(D + 6), year);
      const con = c.X(m.u32(u32(o + 4)), 0xdc);
      if (con !== 0) W(0x10, div(Math.imul(m.i8(u32(o + 0x5d)), m.i32(u32(con + 0x10))), 100));
      W(8, m.u32(u32(m.u32(u32(o + 8)) + 0x1c)));
      H(0x22, year); H(0x20, day);
      H(0x1a, m.u16(YEAR)); H(0x18, m.u16(NOW));
      W(0x38, m.u32(u32(o + 0x58)));
      m.w8(u32(q + 0x3c), m.u8(u32(o + 0x5c)));
      H(0x3e, m.u16(u32(o + 0x54)));
      m.w8(u32(it + 8), 1);
      m.w32(u32(it + 0xc), m.u32(u32(o + 0x1c)));
      return it;
    } finally { done(); }
  });

  // 006d9be0 (thiscall on the manager; an offer, a byte; ret 8): the deal
  // done when everyone has said yes (+0x2c = 2): state 0xb, then 006d7270 (the
  // move itself, game-day-mov.js) for the club that takes him and the one he
  // leaves, then the message to the managers of both (0064c160, 00583b70)
  def(0x006d9be0, 2, 'u32', (R, t, o, both) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6ddf3);
    try {
      save(R, E - 0xf0, 'ebp', 'esi', 'edi');
      const S = u32(E - 0xfc), r = regs(R, { edi: t }), c = caller(R, S, r);
      m.w32(u32(S + 0x18), t);
      m.w32(u32(S + 0x1c), c.A(PART, null, m.u8(0x00d0d30e)));
      r.esi = o;
      r.ebp = 0;
      m.w8(u32(S + 0x10), 0); m.w8(u32(S + 0x11), 0);
      m.w32(u32(S + 0x14), 0);
      if ((both & 0xff) !== 0) {
        const x = c.A(0x006c6f70, t, o);
        if (x !== 0) { h('9c46'); c.A(0x006d9be0, t, x, 0); }           // untested
      } else h('9c4f');                                                 // untested
      if (m.u8(u32(o + 0x2c)) !== 2) return r.eax;
      save(R, S, 'ebx');
      c.esp = u32(S - 4);
      const OUT = u32(S + 0xc), B2 = u32(S + 0x10);
      const from = r.ebx = c.A(0x00719ff0, o), club = r.edi = m.u32(u32(o + 8));
      const x = c.X(m.u32(u32(o + 4)), 0xc8, club, 0);
      if (x !== 0 && m.u8(u32(x + 9)) === 0x40) { h('9c7b'); return r.eax; }
      for (let i = r.ebp = 0, n = i8(c.x(o, COUNT)); i < n; r.ebp = ++i, n = i8(c.x(o, COUNT))) {
        // the players given in exchange have to agree too
        h('9c90');
        if (m.u8(u32(c.X(o, ITEM, i) + 8)) !== 2) { h('9c9c'); return r.eax; }   // untested
        const y = c.X(m.u32(u32(o + 4)), 0xc8, from, 0);
        if (y !== 0 && m.u8(u32(y + 9)) === 0x40) return r.eax;          // untested
      }
      const kind = () => c.x(o, KIND);
      let k = kind();
      if (k !== 5) k = kind();
      if (k !== 5 && k !== 8) k = kind();
      r.ebp = t;
      if (k !== 5 && k !== 8 && k !== 9 && c.a(0x006ca520, t, o) !== 0) { h('9cfe'); return r.eax; }
      c.A(0x00719d40, o, 0xb);
      const move = (cl, other) => {
        if (c.a(0x006c63a0, t, o, cl, OUT, B2) !== 0) {                 // untested
          h('9d42');
          c.A(0x006d13f0, t, o, other, m.u32(OUT), B2, 1);
          return true;
        }
        c.A(0x006d7270, t, o, cl);
        return false;
      };
      if (c.a(0x0074ecf0, club, 0) === 0 || kind() === 8) { if (move(club, club)) return r.eax; } else h('9d29');
      if (from === 0 || c.a(0x0074ecf0, from, 0) === 0 || m.u8(u32(o + 0x3c)) !== 0 || kind() === 5 || c.a(0x00719fa0, o) !== 0) {
        if (from !== 0) { if (move(from, club)) return r.eax; } else c.A(0x006d7270, t, o, 0);
      } else h('9d91');
      const per = m.u32(u32(o + 4));
      if (per !== 0 && c.x(per, 0x140) !== 0) no(0x006d9de0);
      if (kind() === 8) { h('9e45'); return r.eax; }
      const reg = r.ebp = m.u32(u32(S + 0x1c));
      if (c.a(0x00649430, reg, from) === 0 && c.a(0x00649430, reg, club) === 0) return r.eax;
      const tell = (MSG, cl, state) => {
        c.A(0x0064c160, MSG);
        if (state === 0) m.w32(u32(E - 4), 0); else m.w8(u32(E - 4), state);
        c.A(0x00583b70, MSG, o);
        m.w32(u32(MSG + 0x2c), cl);
        if (cl !== 0) c.A(0x0064fd50, reg, MSG, cl, 0);
      };
      const told = () => { const x = c.A(0x00719ff0, o); return x !== 0 && c.x(m.u32(u32(x + 0x1c)), 0x1c) !== 0; };
      const M1 = u32(S + 0x20), M2 = u32(S + 0x88);
      tell(M1, club, 0);
      if (m.u8(u32(o + 0x3c)) === 0 && c.a(0x00719fa0, o) === 0 && kind() !== 5 && !told()) {
        tell(M2, from, 1);
        c.A(0x0064c1f0, M2);
      }
      c.A(0x0064c1f0, M1);
      return r.eax;
    } finally { done(); }
  });
  // 007190d0 (cdecl; a flag): its number 1 .. 12, 0 for another
  def(0x007190d0, 1, 'u32', (R, _, f) => {
    f = i16(f);
    if (f === 0x40) return 7;
    const k = { 1: 1, 2: 2, 4: 3, 8: 4, 0x10: 5, 0x20: 6, 0x80: 8, 0x100: 9, 0x200: 0xa, 0x400: 0xb, 0x800: 0xc }[f] || 0;
    return lo(u32(f), k);
  });

  // 00583b50 (thiscall on the message): its number: 3, 7 or 0x27
  def(0x00583b50, 0, 'u32', (R, t) => {
    const m = R.m, b = k => m.u8(u32(u32(t) + k));
    return lo(eaxIn(R), b(0x38) === 3 ? 3 : b(0x79) !== 0 && b(0x7a) === 0 ? 0x27 : 7);
  });
  // 00719e20 (thiscall on an offer; a person, a state; ret 8): the state
  // (+0x2c) set when he is the offer's own
  def(0x00719e20, 2, 'u32', (R, o, who, st) => {
    const m = R.m;
    o = u32(o);
    if (u32(who) !== m.u32(u32(o + 4))) { h('9e35'); return lo(who, 0); }
    m.w8(u32(o + 0x2c), st);
    return lo(who, 1);
  });
  // 007151f0 (the same for an offer with players in exchange)
  def(0x007151f0, 2, 'u32', (R, o, who, st) => {
    const m = R.m, E = R.sp;
    o = u32(o); who = u32(who);
    save(R, E, 'ebp', 'edi');
    const r = regs(R, { ebp: who, edi: o }), c = caller(R, E - 8, r);
    if (c.a(0x00719e20, o, who, st) !== 0) return lo(r.eax, 1);
    save(R, E - 8, 'ebx', 'esi');
    c.esp = E - 0x10;
    const I = u32(E + 4), l = r.esi = u32(o + 0x54);
    m.w8(I, 0);
    r.ebx = lo(r.ebx || 0, 0);
    for (let i = 0; i8(i) < m.i8(u32(o + 0x5c)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      const x = c.X(l, 0x1c, m.u32(I));
      if (m.u32(x) === who) { m.w8(u32(x + 8), st); return lo(x, 1); }
    }
    h('523d');                                                          // untested
    return lo(r.eax, 0);
  });
  // 00807360 (thiscall on a club's fixtures; the answer's place, a club, a
  // person, a byte, a byte; ret 0x14): the date the season ends for it (the
  // entries of kind 5), the next one from today
  def(0x00807360, 5, 'u32', (R, t, out, club, a3, a4, a5) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    const done = seh(R, E, 0x00a7dc78);
    try {
      save(R, E - 0x20, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x30), D = u32(S + 0x1c), I = u32(S + 0x14);
      const r = regs(R, { edi: 0, esi: t, ebp: 0 }), c = caller(R, S, r);
      m.w32(I, 0);
      m.w32(u32(S + 0x10), t);
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(u32(E - 4), 0);
      const y = m.u16(YEAR), Y0 = 0x00d55740, FIRST = 0x00d55744;
      if (y !== m.u16(Y0)) {
        h('73b3');
        m.w16(Y0, y);
        const d = c.A(0x007cee40, null, u32(S + 0x18), y);
        m.w16(u32(FIRST + 6), m.u16(u32(d + 6)));
        m.w16(u32(FIRST + 4), m.u16(u32(d + 4)));
      }
      let n = c.A(0x00975ee0, DATE, FIRST);
      if (i16(n) > 0x16c) { h('73f5'); n = i32(n - 0x16c * (Math.trunc(((n - 0x16d) & 0xffff) / 0x16c) + 1)); }
      r.ebx = u32(n);
      m.w8(I, 0);
      let best = 0, di = 0;
      for (let i = 0; i8(i) < m.i8(u32(t + 0xc)); m.w8(I, ++i)) {
        const x = r.esi = c.X(u32(t + 4), 0x24, m.u32(I));
        if (m.u8(u32(x + 0xc)) !== 5) continue;
        const v = c.under([u32(n), DATE, 0], () => {
          const s = u32(c.esp - 8);
          m.w32(s, m.u32(x));
          m.w16(u32(s + 4), m.u16(u32(x + 4)));
          return [m.u32(s), m.u32(u32(s + 4))];
        });
        const k = c.A(0x00806350, t, v[0], v[1], u32(n), DATE, 0), a = i16(k), b = i16(di);
        if (best === 0 || (b > 0 && a < b) || (b < 0 && (a > 0 || a < b))) { best = r.ebp = x; di = r.edi = k; }
      }
      if (best === 0) {                                                 // untested
        h('74a4');
        m.w32(out, DATE_VT);
        m.w16(u32(out + 4), m.u16(NOW)); m.w16(u32(out + 6), m.u16(YEAR));
        return out;
      }
      let d = c.A(0x009761a0, DATE, di);
      for (;;) {
        m.w16(u32(D + 6), m.u16(u32(d + 6)));
        m.w16(u32(D + 4), m.u16(u32(d + 4)));
        if (cmpDay(m, D, m.u16(NOW), m.u16(YEAR)) >= 0) break;
        h('7512');
        d = c.A(0x009761a0, D, 0x16c);
      }
      if ((a3 & 0xff) !== 0 && (a5 & 0xff) !== 0) {                     // untested
        h('752d');
        c.A(0x00806b70, t, out, club, a4, 0, D, 0, 0);
        return out;
      }
      m.w16(u32(out + 6), m.u16(u32(D + 6)));
      m.w16(u32(out + 4), m.u16(u32(D + 4)));
      m.w32(out, DATE_VT);
      return out;
    } finally { done(); }
  });

  // 0058b270 (thiscall on the message of an offer; a stream; ret 4): the
  // message written; false at the first write that fails
  def(0x0058b270, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, I = u32(E + 4);
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: f }), c = caller(R, E - 8, r);
    const d = k => m.u32(u32(t + k)), b = k => m.u8(u32(t + k));
    const obj = k => c.a(0x0072c4d0, DB, d(k), f, 0);
    const per = x => c.a(0x007388a0, DB, x, f, 0, 0);
    const w1 = k => c.a(0x00974400, f, b(k));
    const w4 = k => c.a(0x00974440, f, d(k));
    const wf = k => c.a(0x00974490, f, d(k));
    const bad = () => { h('b28d'); return lo(r.eax, 0); };              // untested
    if (!(obj(0x20) && per(d(0x30)) && per(d(0x34)) && w1(0x38) && w1(0x39) && w4(0x3c) && w4(0x40) &&
      obj(0x44) && per(d(0x48)) && w1(0x4c) && obj(0x50) && obj(0x54) && w4(0x5c) && w4(0x60) && wf(0x58) &&
      w4(0x64) && wf(0x58) && w1(0x68) && c.a(0x00738360, DB, d(0x6c), f))) return bad();
    m.w8(I, b(0x2c));
    if (!c.a(0x00974400, f, m.u32(I))) return bad();
    save(R, E - 8, 'ebx', 'ebp');
    c.esp = E - 0x10;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x2c)); m.w8(I, i)) {
      const l = r.ebp = u32(t + 0x24);
      const x = c.under([0, 0, f], () => c.X(l, 0x24, m.u32(I)));
      if (!per(x)) return bad();
      r.ebx = lo(r.ebx, ++i);
    }
    if (!(w1(0x70) && w1(0x71) && w1(0x72) && c.a(0x00548270, DB, d(0x74), f) && w1(0x78) && w1(0x79))) return bad();
    const v = c.a(0x00974400, f, b(0x7a));
    return lo(r.eax, v !== 0 ? 1 : 0);
  });
  // 00522da0 (thiscall; a byte; ret 4): the deleting destructor of 00522dc0
  def(0x00522da0, 1, 'u32', (R, t, how) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(0x00522dc0, t);
    if ((how & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });

  // 006ca520 (thiscall on the manager; an offer): the persons of it that go
  // at a later date (006c7910): true when there is one
  def(0x006ca520, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp, I = u32(E - 4), N = u32(E + 4);
    t = u32(t); o = u32(o);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    m.w32(I, t);
    const r = regs(R, { edi: t, esi: o }), c = caller(R, E - 0x14, r);
    const who = m.u32(u32(o + 4)), to = r.ebp = c.A(0x00723c90, who);
    m.w8(N, 0);
    if (c.a(0x006c7910, t, m.u32(u32(o + 4)), m.u32(u32(o + 8)), 0, o, 0) !== 0) m.w8(N, 1);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    for (let i = 0, k = i8(c.x(o, COUNT)); i < k; k = i8(c.x(o, COUNT))) {
      h('a568');
      if (c.a(0x006c7910, t, m.u32(c.X(o, ITEM, m.u32(I))), to, 0, o, 0) !== 0) m.w8(N, m.u8(N) + 1);
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
    }
    const n = m.u8(N);
    return lo(r.eax, n !== 0 ? 1 : 0);
  });
  // 00649430 (thiscall; a club; ret 4): its manager is a human player
  def(0x00649430, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    const r = regs(R, { esi: club }), c = caller(R, E - 4, r);
    if (club === 0) return lo(r.eax, 0);
    const con = () => c.A(0x00753030, m.u32(u32(club + 0x1c)));
    if (con() === 0) return 0;
    const x = con();
    return c.x(vb(m, x, 4), 0x140) !== 0 ? 1 : 0;
  });
  // 0064c140 (thiscall): the number of the message's kind
  def(0x0064c140, 0, 'u32', R => lo16(eaxIn(R), 0xd2));

  // 00401960 (thiscall on a message with a date): its destructor
  def(0x00401960, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0x28), DATE_VT);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    return DATE_VT;
  });
  // 00584700 (thiscall on such a message; a person, a club, a date; ret
  // 0xc): filled; +0x30 0 when he is at least half as well known as the
  // club that a human player manages, else 1
  def(0x00584700, 3, 'u32', (R, t, who, club, day) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); day = u32(day);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r);
    m.w32(u32(t + 0x20), who); m.w32(u32(t + 0x24), club);
    m.w16(u32(t + 0x2e), m.u16(u32(day + 6)));
    m.w16(u32(t + 0x2c), m.u16(u32(day + 4)));
    const out = v => { m.w8(u32(t + 0x30), v); return v; };
    if (c.x(who, 0x138) === 0 || club === 0 || c.A(0x00753030, club) === 0) return out(1);
    save(R, E - 4, 'edi');
    c.esp = E - 8;
    const con = c.A(0x00753030, club), b = r.edi = con !== 0 ? vb(m, con, 4) : 0;
    const p = c.A(0x00722030, who);
    const k = i16(c.A(0x007237a0, vb(m, p, 4), b, 1));
    r.edi = u32(k);
    if (k >= div(i16(c.A(0x00754570, club)), 2)) { h('4791'); return out(0); }   // untested
    return out(1);
  });
  // 006c2120 (thiscall on the manager; a club, a date, a byte; ret 0xc): a
  // game of the club's fixtures on that date set (00809400)
  def(0x006c2120, 3, 'u32', (R, t, club, day, b) => {
    const c = caller(R, R.sp, regs(R, {}));
    const x = c.A(0x006c02f0, t, club);
    return x === 0 ? 0 : c.A(0x00809400, x, day, b);
  });
  // 006c4c70 (thiscall on the manager; a person, an entry; ret 8): the
  // entry's marks: 1 not in the club's list, 8, 0x10 and 0x22 the windows
  // 0, 3 and 1 the club has
  def(0x006c4c70, 2, 'u32', (R, t, who, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); x = u32(x);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: x, ebx: t }), c = caller(R, E - 0x14, r);
    const F = u32(x + 9), B = u32(E - 1);
    const or = v => m.w8(F, m.u8(F) | v);
    m.w8(B, 0);
    const lead = () => {
      const l = m.u32(u32(m.u32(u32(x + 4)) + 8));
      return m.i8(u32(l + 0x60)) > 0 ? c.X(u32(l + 0x58), 0x24, 0) : 0;
    };
    r.eax = m.u32(u32(m.u32(u32(x + 4)) + 8));
    const g = r.esi = lead();
    r.ebp = who;
    const f = c.A(0x007220f0, who) !== 0 ? c.A(0x006c02f0, t, g) : 0;
    let y = 0;
    if (f !== 0 && c.a(0x00807590, f, who) !== 0) y = r.esi = c.A(0x006c02f0, t, lead());
    if (y === 0) { h('4cef'); m.w8(F, 1); return r.eax; }
    const a = c.A(0x00807be0, y, 0);
    r.ebx = 1;
    if (a !== 0) { or(8); m.w8(B, 1); }
    if (c.A(0x00807be0, y, 3) !== 0) { or(0x10); m.w8(B, 1); }
    if (c.A(0x00807be0, y, 1) !== 0) { or(0x20); or(2); return lo(r.eax, m.u8(F)); }
    h('4d4b');                                                          // untested
    if (m.u8(B) !== 0) or(2);
    return lo(r.eax, m.u8(B));
  });
  // 006c7910 (thiscall on the manager; a person, the club that takes him, a
  // dword not read, an offer, a byte; ret 0x14): the club's squad list is
  // closed: the move is put off to the next date it opens and the human
  // player told (the byte); false when the move can go on
  def(0x006c7910, 5, 'u32', (R, t, who, club, a3, o, tell) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); o = u32(o);
    const done = seh(R, E, 0x00a6ccc8);
    try {
      save(R, E - 0x6c, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x7c), r = regs(R, { ebp: t }), c = caller(R, S, r);
      const D = u32(S + 0x24), MSG = u32(S + 0x3c), FLAG = u32(S + 0x90);
      m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(D, 0x00add61c);
      m.w8(u32(D + 8), 0);
      m.w32(u32(E - 4), 0);
      const reg = c.A(PART, null, m.u8(0x00d0d30f));
      r.esi = club; r.ebx = who;
      const x = r.edi = c.A(0x005dab40, reg, who, m.u32(u32(club + 0x1c)));
      const none = () => lo(r.eax, 0);
      if (x === 0 || m.u32(u32(x + 4)) === 0) { h('7b6a'); return none(); }
      const F = u32(x + 9), put = u32(m.u32(u32(x + 4)));
      r.eax = put;
      if (m.u8(F) === 0) c.A(0x006c4c70, t, who, x);
      const f = m.u8(F);
      if ((f & 5) !== 0) { h('79a0'); return none(); }
      if ((f & 0x40) !== 0) { h('79b0'); return lo(r.eax, 1); }
      if ((m.u8(FLAG)) === 0 && (f & 0x10) === 0) { h('79c3'); return lo(r.eax, 1); }
      c.A(0x006c2120, t, club, D, m.u32(FLAG));
      r.ebx = o;
      m.w8(F, m.u8(F) | 0x40);
      if (o !== 0) c.A(0x00719d40, o, 0xa);
      const e = r.esi = c.A(0x009740c0, null, 0x10);
      if (e === 0) return none();                                       // untested
      let k = c.x(o, KIND);
      if (k !== 4) k = c.x(o, KIND) === 3 ? 4 : 0;
      if (k === 4) {                                                    // untested
        h('7aae');
        c.A(0x009957d0, D, c.A(0x009761a0, DATE, 1));
        m.w8(F, m.u8(F) & 0xdf);
      } else if (c.a(0x00461390, u32(o + 0x44), D) !== 0) {
        // four days on from the offer's date, tomorrow when that has gone
        h('7a3b');
        const d = u32(D - 0x14);
        let y = c.A(0x009762d0, u32(o + 0x44), 4);
        m.w32(d, 0x00ab53bc);
        m.w16(u32(d + 4), m.u16(u32(y + 4))); m.w16(u32(d + 6), m.u16(u32(y + 6)));
        m.w8(u32(E - 4), 1);
        if (c.a(0x00420d80, d, DATE) === 0) {
          h('7a76');
          y = c.A(0x00995c20, DATE, u32(D - 0xc), 1);
          m.w16(u32(d + 6), m.u16(u32(y + 6))); m.w16(u32(d + 4), m.u16(u32(y + 4)));
        }
        c.A(0x009957d0, D, d);
        m.w8(u32(E - 4), 0);
      }
      m.w16(e, c.A(0x00434fe0, D));
      m.w16(u32(e + 2), m.u16(u32(D + 4)));
      m.w16(u32(e + 4), m.u16(u32(D + 6)));
      m.w32(u32(e + 8), who);
      r.edi = m.u32(u32(m.u32(u32(x + 4)) + 8));
      m.w32(u32(e + 0xc), r.edi);
      c.X(u32(t + 0x454), 4, e);
      if (m.u8(FLAG) !== 0) {
        c.A(0x0064a420, MSG);
        m.w8(u32(E - 4), 2);
        c.A(0x00584700, MSG, who, m.u32(u32(e + 0xc)), D);
        c.A(0x006c1d20, t, o, MSG, 0);
        c.A(0x00401960, MSG);
      } else h('7b0e');
      return lo(r.eax, 1);
    } finally { done(); }
  });

  // 00719c40 (thiscall on an offer): what it costs in all: the fee and what
  // comes later
  def(0x00719c40, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: o, edi: m.u32(u32(o + 0x14)) }), c = caller(R, E - 8, r);
    const add = slot => { r.edi = u32(r.edi + c.X(o, slot)); };
    if (i8(c.x(o, 0x4c)) > 0 && i32(c.X(o, 0x48)) > 0) { h('9c5b'); add(0x48); }
    if (i8(c.x(o, 0x54)) > 0 && i32(c.X(o, 0x50)) > 0) { h('9c7a'); add(0x50); }   // untested
    if (i8(c.x(o, 0x5c)) > 0 && i32(c.X(o, 0x58)) > 0) {
      h('9c99');                                                        // untested
      save(R, E - 8, 'ebx');
      const old = r.ebx;
      c.esp = u32(E - 0xc);
      const k = r.ebx = u32(i8(c.x(o, 0x5c)));
      r.edi = u32(r.edi + Math.imul(k, c.X(o, 0x58)));
      r.ebx = old;
      c.esp = u32(E - 8);
    }
    if (i8(c.x(o, 0x64)) > 0 && i32(c.X(o, 0x60)) > 0) { h('9cc7'); add(0x60); }
    if (i32(c.X(o, 0x6c)) > 0 && i8(c.x(o, 0x68)) > 0) { h('9ce6'); add(0x6c); }
    if (i32(c.X(o, 0x78)) > 0) { h('9cfa'); add(0x78); }                // untested
    return r.edi;
  });
  // 005ed400 (thiscall; a person's base; ret 4)
  def(0x005ed400, 1, 'u32', (R, t, x) => {
    const m = R.m;
    save(R, R.sp, 'esi');
    if (u32(x) !== 0 && m.u8(u32(u32(t) + 8)) !== 0) no(0x005ed412);
    return 0;
  });

  // 007155d0 (thiscall on an offer being made; the club that bids, the
  // item of the list, a limit or -1, a dword kept; ret 0x10): how much the
  // club offers for the person and how it pays: now (+0x14), in parts
  // (+0x80 of them, +0x84 each), after games (+0x60, +0x64), after he
  // played for his country (+0x78, +0x7c) and of the next sale (+0x88);
  // false when it does not bid
  //
  // S: the stack with the registers saved. Its locals: +0x13 he can go for
  // nothing, +0x14 what is not paid now, +0x1a his age, +0x1b a sum the
  // club has at hand, +0x1c his standing, +0x20 the manager, +0x34 his
  // club, +0x38 / +0x40 what is paid now and later, +0x48 his price for the
  // club, +0x4c what he is worth to his own, +0x50 / +0x6c how rich each is,
  // +0x58 the bidder's team, +0x98 an item of its own, +0x12c the team
  def(0x007155d0, 4, 'u32', (R, t, club, it, limit, a4) => {
    const m = R.m, E = R.sp, S = u32(E - 0x458);
    t = u32(t); club = u32(club); it = u32(it); limit = i32(limit);
    const done = seh(R, E, 0x00a72a0b);
    try {
      save(R, E - 0x448, 'esi');
      const r = regs(R, { esi: t }), c = caller(R, S + 0xc, r);
      const at0 = k => u32(S + k), d = k => m.i32(at0(k)), w = (k, v) => m.w32(at0(k), v);
      const b = k => m.u8(at0(k)), wb = (k, v) => m.w8(at0(k), v);
      const td = k => m.i32(u32(t + k)), tw = (k, v) => m.w32(u32(t + k), v);
      const tb = k => m.i8(u32(t + k)), twb = (k, v) => m.w8(u32(t + k), v);
      const F = k => f64(m, at0(k)), wF = (k, x) => w64(m, at0(k), x), K = a => f64(m, a);
      const toInt = (ra, x) => ftolAt(R, S, ra, x);
      const base = x => vb(m, x, 4);
      const out = v => lo(r.eax, v);
      const n1 = m.u8(0x00d0d310), n2 = m.u8(0x00d0d31e), n3 = m.u8(0x00d0d312);
      w(0x20, c.A(PART, null, n1));
      w(0x8c, c.under([n1], () => c.A(PART, null, n2)));
      c.under([n2, n1], () => c.A(PART, null, n3));
      w(0x94, c.under([n3, n2, n1], () => c.A(PART, null, m.u8(0x00d0d31c))));
      tw(8, club); tw(0xc, a4);
      const ix = m.i32(u32(it + 0x14));
      wb(0x13, 0); wb(0x3f, 0);
      if (ix === -1) no(0x00715666);
      const list = m.u32(m.u32(0x00d54efc));
      const who = ix < m.i32(u32(list + 8)) ? c.X(list, 0x24, ix) : 0;
      tw(4, who);
      if (who === 0 || c.x(who, 0x144) !== 0) no(0x00716e6c);
      if (c.A(0x007220f0, who) !== 0 && c.x(c.A(0x007220f0, who), 0x50, 0, 0) !== 0) { h('56e8'); wb(0x13, 1); }
      save(R, S + 0xc, 'ebx');
      c.esp = u32(S + 8);
      wb(0x1a, c.x(who, 0x28, 0));
      const pl = r.ebx = c.A(0x00722050, who);
      w(0x44, pl);
      if (pl === 0) no(0x0071570e);
      save(R, S + 8, 'edi');
      c.esp = u32(S + 4);
      c.X(base(pl), 0xdc);
      const team = r.edi = c.A(0x0074d2e0, club);
      w(0x58, team);
      if (team === 0) { h('576a'); return out(0); }                     // untested
      const mind = m.u32(u32(team + 0xd0));
      w(0x24, mind);
      if (mind === 0) no(0x0071575a);
      save(R, S + 4, 'ebp');
      c.esp = S;
      const his = r.ebp = c.X(base(pl), 0x98);
      w(0x34, his);
      if (his === 0) { h('57ab'); return out(0); }
      const mind2 = m.u32(u32(his + 0xd0));
      w(0x74, mind2);
      if (mind2 === 0) no(0x0071579b);
      const gr = m.u32(u32(club + 0x30));
      if (gr !== 0) c.X(gr, 0x1c, 1);

      // how rich a team is
      const rich = (k, x) => {
        wF(k, K(0x00ab62b8));
        const v = i8(c.a(0x00754400, x)) + 2;
        const a = v === 0 ? 0x00ab5ec8 : v === 1 ? 0x00bee8f8 : v === 3 || v === 4 ? 0x00ab5ec0 : 0;
        h('rich' + k + ':' + v);
        if (a !== 0) wF(k, K(a));
      };
      rich(0x50, team);
      rich(0x6c, his);
      w(0x48, c.A(0x00759420, team, pl, it));
      const own = () => c.A(0x004027f0, his);
      if (limit > -1) {
        h('586d');
        w(0x4c, limit);
        if (limit < d(0x48)) { h('587b'); w(0x48, limit); }             // untested
      } else {
        let v;
        if (c.a(0x0074ecf0, club, 1) !== 0) { h('588f'); v = c.A(0x0076aa90, pl, 1); }   // untested
        else if (own() !== 0 && c.a(0x0074ecf0, c.under([1], own), 1) !== 0) { h('58b9'); v = c.A(0x0076aa90, pl, 1); }
        else v = c.A(0x00680150, pl, his, team, 0, 1, 1);
        r.edi = v;
        w(0x4c, v);
      }
      const worth = r.edi = u32(d(0x4c)), W = i32(worth);
      c.under([0], () => w(0x80, 0));
      if (c.a(0x00755950, his, 0) !== 0) {
        wb(0x3f, 1);
        const con = () => c.A(0x00753030, his);
        if (con() !== 0 && c.x(base(con()), 0x140) !== 0) { h('5924'); w(0x80, c.A(0x00722090, base(con()))); }
      }
      w(0x1c, c.A(0x00756600, team, pl, 1, c.X(pl, 0x10)));
      const price = d(0x48);
      if (W < price) { h('5961'); tw(0x14, W); wF(0x78, price / d(0x4c)); } else { wF(0x78, K(0x00ab62b8)); tw(0x14, price); }
      const cap = W < price ? W : price;
      w(0x38, cap);
      if (m.u8(u32(it + 0x25)) !== 1) {
        h('598e');
        const p = td(0x14), a = m.i32(u32(it + 0xc));
        const e = i32(a - p);
        w(0x40, e < 0 ? 0 : e);
        const v = p < a ? p : a;
        w(0x38, v); tw(0x14, v);
      } else {
        const e = i32(W - cap);
        w(0x40, div(e < 0 ? 0 : e, 2));
      }
      w(0x14, i32(W - d(0x38)));
      if (W === 0) { h('59dc'); return out(0); }
      w(0x24, c.X(mind, 0x104));
      wb(0x1b, 0);
      {
        const p = td(0x14), q = p > price ? p : price;
        w(0x5c, q);
        if (d(0x24) * K(0x00ab6eb0) > d(0x5c) && q >= 0xc350) { h('5a2f'); wb(0x1b, 1); }
      }

      // another of the bidder's team the club would take: his price is taken
      // off; true at the first that makes up for it
      const swap = i => {
        const con = m.u32(at0(0x12c + 4 * i));
        const p = r.edi = c.A(0x00722050, base(con));
        if (p === 0) return false;
        r.ebp = team;
        if (c.A(0x00753030, team) !== 0) {
          const q = base(c.A(0x00753030, team)), pb = r.ebp = base(p);
          w(0x24, c.X(q, 8));
          if (c.X(pb, 8) === m.u32(at0(0x24))) { h('5af6'); return false; }
        }
        const deal = () => c.X(base(p), 0xdc);
        const dl = deal() !== 0 ? (r.ebp = deal()) : 0;
        if (dl !== 0) {
          if (c.x(dl, 0x20) === 1) { h('5b40'); return false; }
          if (c.x(dl, 0x20) === 2) { h('5b50'); return false; }
          if (b(0x3f) !== 0) {
            r.ebx = m.u32(mind2);
            const q = c.under([1, 1], () => c.A(0x007ce5c0, base(p)));
            w(0x68, c.X(mind2, 0x20, q, 1, 1));
            w(0x24, m.u32(u32(dl + 0x10)));
            if (d(0x68) * K(0x00ab6d30) < d(0x24)) { h('5ba3'); return false; }
            const man = r.ebx = m.u32(at0(0x80));
            if (man !== 0) {
              const reg = r.ebp = m.u32(at0(0x94));
              if (reg !== 0 && c.A(0x005ed400, reg, c.A(0x007ce5c0, base(man))) !== 0) no(0x00715bda);
              h('5c10');
            }
            r.ebx = pl;
          }
        }
        w(0x68, c.A(0x00680150, p, team, his, 0, 1, 1));
        const now = () => { const a = i32(td(0x14) + d(0x14)); return d(0x48) < a ? d(0x48) : a; };
        w(0x24, now());
        wF(0x84, d(0x68));
        if (d(0x68) > d(0x24) * K(0x00bfdf08)) { h('5c66'); return false; }
        r.ebp = his;
        if (own() !== 0 && c.a(0x0074ecf0, c.under([0], own), 0) === 0) {
          h('5c8f');
          const v = now();
          c.A(0x00691f00, m.u32(at0(0x20)), p, c.under([v, -1, 0], own), v, -1, 0);
        }
        let x = r.ebp = c.A(0x0067b570, m.u32(at0(0x20)), his, base(p), 0);
        const OWN = at0(0x98), MSG = at0(0xc4);
        if (x === 0) {
          const con2 = () => c.A(0x00753030, his);
          if (con2() === 0 || c.A(0x00722090, base(con2())) === 0) { h('5d09'); return false; }
          r.ebp = his;
          w(0xa4, 0);
          wb(0x98, 1);
          w(0xac, m.u32(u32(base(p) + 8)));
          wb(0xbc, 0); wb(0xbd, 4);
          m.w16(at0(0x9a), 0);
          wb(0xbe, c.A(0x00769960, p, his));
          const kd = m.u32(at0(0xbe));
          w(0x9c, c.A(0x00678810, c.under([kd, 0], own), kd, 0));
          w(0xb8, -1);
          w(0xa0, 0xffffec78);
          const m2 = con2(), pb = r.ebp = base(p);
          if (c.a(0x0066df40, m.u32(at0(0x8c)), pb, c.A(0x00722090, base(m2))) !== 0) {   // untested
            h('5dc2');
            x = r.ebp = OWN;
          } else {
            r.ebp = team;
            const reg = () => c.A(0x004027f0, team);
            const v = c.A(0x0074f5b0, c.under([1], reg), 1) !== 0 ? c.A(0x0074f5b0, c.under([1], reg), 1)
              : (h('5df8'), c.A(0x00756af0, team, 1));                  // (untested)
            const g = c.under([v, 0, 0, 0, 0, 0, 0, 0, 0, 0], reg);
            const have = i32(c.A(0x006861d0, pl, 0, 0x5d82, g, v, 0, 0, 0, 0, 0, 0, 0, 0, 0));
            if (have <= d(0x9c)) { h('5e2d'); return false; }
            if (b(0x2b) !== 0) { h('5e39'); return false; }
            if (i32(c.A(0x0068b4b0, pl, his, 0, m.u32(at0(0xbe)), 0, 0)) <= 0) { h('5e5b'); return false; }
            c.A(0x00522ca0, MSG);
            const k2 = r.ebp = m.u32(at0(0xbe));
            c.under([base(pl), 1, k2], () => m.w32(u32(E - 4), 0));
            w(0x60, c.X(mind2, 0x20, base(pl), 1, k2));
            c.A(0x00763e60, MSG, m.u32(at0(0xbe)));
            c.A(0x0069a510, MSG, vb(m, pl, 8), his, 1, -1, 0);
            const wage = r.ebp = m.u32(at0(0xd4)), W2 = i32(wage);
            w(0x24, wage);
            const top = i32(c.A(0x00754ef0, his));
            const end = () => { m.w32(u32(E - 4), 0xffffffff); c.A(0x00522dc0, MSG); };
            if (W2 > top && top !== -1) { h('5eed'); end(); return false; }   // untested
            let q = K(0x00ab6d10);
            if (W2 < 0x2710) { h('5f17'); q = K(0x00ab6d10) - (K(0x00bee850) - d(0x24) * K(0x00bfe1b8)); }   // untested
            if (d(0x60) < d(0x24) * q) { h('5f56'); end(); return false; }    // untested
            x = r.ebp = OWN;
            wb(0x2b, 1);
            end();
          }
        }
        const st = m.u8(u32(x + 0x25));
        if (st !== 4 && st !== 1) { h('5f7a'); return false; }
        w(0x60, c.A(0x00759420, his, p, x));
        if (x !== OWN && F(0x84) * K(0x00ae87d8) > d(0x60)) { h('5fb2'); return false; }
        r.ebx = m.u32(t);
        if (c.x(t, 0x7c, c.A(0x007ce5c0, base(p))) === 0) { h('5fd1'); r.ebx = pl; return false; }
        const y = c.under([0], () => c.A(0x004027d0, his, 0));
        if (c.a(0x006c23d0, null, c.under([y, 0], () => c.A(0x007ce5c0, base(p))), y, 0) !== 0) { h('5fff'); r.ebx = pl; return false; }
        if (i8(c.x(t, 0x38)) >= 1) {
          h('6010');
          const k = r.ebx = i8(m.u8(at0(0x2b))) + 1;
          const per = i32(Math.imul(i8(c.x(t, 0x38)), k)) >= 1 ? Math.imul(i8(c.x(t, 0x38)), k) : 1;
          const one = r.ebx = c.A(0x00982790, 0x00eee510, u32(div(Math.imul(d(0x68), 10), per)));
          if (i32(one) < i32(c.A(0x00982790, 0x00eee510, u32(d(0x14))))) { r.ebx = pl; return false; }
        }
        const pb = r.edi = base(p);
        c.X(t, 4, pb);
        const v = d(0x68);
        m.w32(u32(x + 0x20), 0x186a0);
        if (v > td(0x14)) { h('608e'); w(0x14, d(0x14) + i32(td(0x14) - v)); }
        const e = i32(v - d(0x14)), left = i32(td(0x14) - (e < 0 ? 0 : e));
        r.edi = u32(d(0x14));
        r.ebx = pl;
        tw(0x14, left);
        const l2 = left < 0 ? 0 : left;
        w(0x60, l2);
        tw(0x14, l2);
        if (d(0x38) * K(0x00adb5f0) < l2) { h('60e4'); return false; }  // untested
        return true;
      };
      if (b(0x13) === 0 && c.a(0x00754400, his) !== 0xfe && b(0x1b) === 0) {
        const e = m.u32(u32(club + 0x1c));
        c.under([0xc8, at0(0x12c)], () => wb(0x2b, 0));
        const n = c.A(0x00752bd0, e, 0xc8, at0(0x12c));
        w(0x5c, 0);
        w(0x2c, n);
        if (i16(n) > 0) do { if (swap(i16(m.u32(at0(0x5c))))) break; w(0x5c, d(0x5c) + 1); } while (i16(m.u32(at0(0x5c))) < i16(m.u32(at0(0x2c))));
      }

      // now, or in parts
      r.ebx = pl;
      const caps = r.edi = u32(i8(c.x(pl, 0x100, 0))), CAPS = i32(caps);
      w(0x2c, CAPS - 0xa);
      w(0x60, CAPS);
      wF(0x8c, d(0x2c) * K(0x00adb640) + K(0x00ab62b8));
      const g1 = i16(r.ebp = c.X(pl, 0x28)), g2 = i16(c.X(pl, 0x24));
      const age = m.i8(at0(0x1a));
      if (b(0x13) === 0) {
        const lim = 0x2d - CAPS;
        w(0x2c, age);
        if (age > lim || g1 > 0x64 || g2 > 0x64) {
          h('616f');
          let x = F(0x78) / F(0x50) * F(0x6c) * K(0x00ab5ec8) * d(0x2c) * K(0x00b054f0) * d(0x60) * K(0x00ab6eb0);
          if (g1 > 0xa) { h('619b'); w(0x2c, g1); x = x * g1 * K(0x00adb5f0); }
          else if (g2 > 0xa) { h('61ae'); w(0x2c, div(g2, 2) + 5); x = x * d(0x2c) * K(0x00adb5f0); }
          if (!(x < K(0x00ab5ee0))) {
            h('61da');
            let go = true;
            if (x > K(0x00adb570)) x = K(0x00adb570);
            else go = x > K(0x00ab62b8);                                // untested
            if (go && b(0x1b) === 0) {
              // a part of it (+0x70) for each of so many games (+0x74)
              const k = m.u8(u32(m.u32(at0(0x460)) + 0x26));
              h('6206:' + k);
              twb(0x74, k === 1 || k === 2 || k === 3 ? 0x1e : 0xa);
              const now = td(0x14);
              w(0x2c, now);
              const v = toInt(0x00716242, x * K(0x00adb5f0) * now * K(0x00adb5f0));
              const all = Math.imul(tb(0x74), v);
              w(0x2c, all);
              tw(0x70, v);
              const off = toInt(0x0071625f, all * K(0x00ab6d28));
              r.edi = u32(now - (off < 0 ? 0 : off));
              tw(0x14, r.edi);
            }
          }
        }
      }
      wF(0x60, K(0x00ab62b8) / F(0x50));
      { const x = F(0x60) * F(0x6c); wF(0x50, x + x); }
      let rest = r.ebp = d(0x14);
      r.edi = 0x3e8;
      if (rest > 0) {
        h('6297');
        let a = rest;
        if (a < 0x1e8480) { a = div(a, 1000); a = div(Math.imul(a, a), 2); }
        const e = i32(d(0x4c) - a);
        w(0x20, e < 0x3e8 ? 0x3e8 : e);
        w(0x24, d(0x4c) < 0x3e8 ? 0x3e8 : d(0x4c));
        wF(0x50, d(0x20) / d(0x24) * F(0x50));
      }
      let lim = K(0x00ab62b8);
      wF(0x84, lim);
      {
        const n = () => c.A(0x0074d2f0, club);
        if (n() !== 0 && c.X(m.u32(u32(n() + 0x8c)), 8) === 0xe) { h('631b'); lim = K(0x00ab5ec0); }   // untested
        else if (n() !== 0 && c.X(n(), 8) === 0x308) { h('6345'); lim = K(0x00ab6d28); }
      }
      if (b(0x13) === 0 && F(0x50) > lim && b(0x1b) === 0) {
        h('637f');
        const x = F(0x50), v = toInt(0x0071638f, td(0x14) / (x + x));
        r.edi = u32(v);
        tw(0x14, v);
        const k = i8(toInt(0x007163a3, x * K(0x00bfdde0)));
        let q = i8(Math.imul(div(k, 6), 6));
        if (q < 6) { h('63c1'); q = 6; }                                // untested
        twb(0x80, q);
        if (q > 0x18) { h('63d0'); q = 0x18; }                          // untested
        twb(0x80, q);
        const e = i32(d(0x38) - v);
        tw(0x84, e);
        r.eax = u32(div(e, 8));
        rest = r.ebp = i32(rest + div(e, 8));
        w(0x14, rest);
      }
      const abs8 = v => i8(v < 0 ? -v : v);
      const parts = () => {
        let q = abs8(tb(0x80));
        twb(0x80, q);
        if (q < 6) { h('6421'); q = 6; } else if (q > 0x18) { h('6432'); q = 0x18; }   // untested
        r.eax = u32(q);
        twb(0x80, q);
      };
      if (td(0x84) >= 0x1388) parts(); else { tw(0x84, 0); twb(0x80, 0); }

      // after so many games
      let x = F(0x8c) * F(0x78) * F(0x78) * F(0x6c) * K(0x00ab6d30) * F(0x60);
      if (age > 0x1c) {
        h('6480');
        w(0x2c, age);
        const y = K(0x00c0a140) / d(0x2c);
        x *= y * y * y;
      }
      const kind = m.i8(u32(it + 0x26));
      {
        const a = kind === 1 || kind === 2 ? 0x00bee8f8 : kind === 4 ? 0x00ab6d30 : kind === 5 ? 0x00adb650 : kind === 6 ? 0x00bfc7a8 : 0;
        h('64ac:' + kind);
        if (a !== 0) x *= K(a);
      }
      r.eax = u32(kind - 1);
      let more = b(0x13) === 0;
      if (more) {
        const l = r.ebp = d(0x40);
        if (i32(l) > div(d(0x4c), 10) && x > K(0x00ab62b8) && m.u32(u32(club + 0x30)) !== 0 && b(0x1b) === 0 && d(0x14) > 0xc350) {
          h('6535');
          const v = toInt(0x00716546, d(0x38) * x * K(0x00adb5f0));
          tw(0x60, v);
          const e = i32(l) < v ? i32(l) : v;
          r.edi = u32(e);
          x *= K(0x00ab5ed0);
          tw(0x60, e);
          r.ebp = i32(l - e);
          w(0x40, r.ebp);
          const q = i8(Math.imul(i8(toInt(0x0071656b, x * K(0x00adb5f0))), 0xa));
          twb(0x64, q);
          if (q < 0x32) {
            h('6576');
            const y = div(Math.imul(q, r.ebp), 50);
            tw(0x60, y < e ? y : e);
          }
          if (d(0x14) > 0) { h('65a1'); w(0x14, d(0x14) - div(td(0x60), 2)); } else {
            h('65b0');
            const y = i32(td(0x60) + d(0x14)), z = i32(td(0x14) - (y < 0 ? 0 : y));
            r.edi = z < 0 ? 0 : u32(z);
            tw(0x14, r.edi);
          }
        }
      }
      wF(0x2c, F(0x60) * F(0x78) * F(0x6c));
      // 00716654: a young player on his way up, a club of a good division:
      // money once he has played for his country, off the price
      const worthMore = () => {
        const div30 = m.u32(u32(club + 0x30));
        if (div30 === 0 || (m.i16(u32(div30 + 0x60)) <= 0xe && m.i16(u32(club + 0x48)) <= 0x1b58)) { h('6672'); return false; }
        r.edi = 0x1b58;
        const nat = () => m.i16(u32(c.X(base(pl), 0x60) + 0xbc));
        if (nat() <= 0x1b58) { h('6690'); return false; }
        const y = nat(), dv = m.i16(u32(m.u32(u32(club + 0x30)) + 0x60)), later = r.edi = d(0x38);
        w(0x1c, y);
        const f = dv * K(0x00bfd940);
        wF(0x2c, y * F(0x2c) * K(0x00c0a138) * f * f * f);
        if (d(0x14) > 0) {
          w(0x20, later < 0x2710 ? 0x2710 : later);
          const x = d(0x14) / d(0x20) * K(0x00becc58);
          if (x > K(0x00becc58)) h('671e');
          wF(0x2c, (x > K(0x00becc58) ? K(0x00becc58) : x) * F(0x2c));
        } else h('6746');
        const kind = m.i8(u32(it + 0x26)) - 1;
        h('6757:' + kind);
        if (kind === 0 || kind === 1) wF(0x2c, F(0x2c) * K(0x00ab5ec8));
        else if (kind === 3 || kind === 5) wF(0x2c, F(0x2c) * K(0x00ab6d30));
        else if (kind === 4) wF(0x2c, F(0x2c) + F(0x2c));
        const up = i16(r.ebp) - div(nat(), 50);
        w(0x1c, up);
        const x = (up * K(0x00beda40) + K(0x00ab6d28)) * F(0x2c);
        if (!(x > K(0x00ab62b8))) { h('6892'); return false; }
        const l = d(0x40);
        r.ebp = u32(l);
        if (l === 0) { h('6892:none'); return false; }                  // untested
        w(0x20, Math.max(later, d(0x14)));
        const v = toInt(0x00716804, d(0x20) * x * K(0x00bfd958));
        const e = l < v ? l : v;
        h(l < v ? '6811' : '680f');
        r.edi = u32(e);
        w(0x40, l - e);
        tw(0x68, e);
        if (x > K(0x00bfc7a8)) { h('682b'); twb(0x6c, 1); }
        else twb(0x6c, Math.imul(i8(toInt(0x00716844, x * K(0x00becc58) * K(0x00ab6eb0))), 5));
        const rest = d(0x14);
        if (rest > 0) w(0x14, rest - div(e, 2));
        else {
          h('6864');
          const n = Math.max(e + rest | 0, 0), left = td(0x14) - n | 0;
          tw(0x14, left < 0 ? 0 : left);
          r.edi = u32(td(0x14));
        }
        return true;
      };
      if (more) {
        if (c.x(base(pl), 0x68) === 0 && c.x(pl, 0x64) === 0 && (age < 0x1a || (age < 0x1e && c.x(pl, 0x84) === 0x14))) {
          h('6645');
          r.ebp = u32(d(0x1c));
          if (i16(d(0x1c)) > 0x96 && worthMore()) h('6654');
        }
        // after so many games for his country
        if (c.a(0x00411e70, pl) !== 0 && kind < 4 && d(0x40) !== 0) {
          h('68c0');
          wF(0x84, F(0x60) * F(0x78) * F(0x78) * F(0x6c) * K(0x00ab6d30));
          w(0x1c, i8(c.x(pl, 0xe8)));
          c.under([7], () => wF(0x50, d(0x1c) * K(0x00b054f0)));
          const a = r.edi = c.A(0x007680c0, pl, 7);
          const g = i16(c.A(0x007680c0, pl, 3)), n = i16(a);
          let y = F(0x50);
          if (n > 0x32) { h('691b'); w(0x1c, n); y = g / n; }
          else if (n !== 0) { h('6935'); w(0x1c, g); y = ((0x32 - n) * y + g) * K(0x00beda40); }   // untested
          y = y * F(0x84) * K(0x00adb650);
          rest = r.ebp = d(0x14);
          if (rest > 0) {
            w(0x20, d(0x38) < 0x2710 ? 0x2710 : d(0x38));
            let z = d(0x14) / d(0x20) * K(0x00becc58);
            if (z < K(0x00ab62b8)) z = K(0x00ab62b8); else h('69b5');   // untested
            y *= z;
          }
          if (y > K(0x00ab62b8)) {
            h('69da');
            const v = toInt(0x007169eb, d(0x38) * y * K(0x00adb5f0));
            tw(0x78, v);
            const l = d(0x40), e = l < v ? l : v;
            r.edi = u32(e);
            tw(0x78, e);
            const q = i8(Math.imul(i8(toInt(0x00716a0c, y * K(0x00adb7d8) * K(0x00adb5f0))), 0xa));
            twb(0x7c, q);
            if (rest > 0) {
              rest = r.ebp = i32(rest - div(e, 2));
              w(0x14, rest);
            } else {
              h('6a28');
              const x = i32(e + rest), z = i32(td(0x14) - (x < 0 ? 0 : x));
              r.edi = z < 0 ? 0 : u32(z);
              tw(0x14, r.edi);
            }
          }
        }
        // a part of the next sale
        sale();
      }
      function sale() {
        if (d(0x4c) * K(0x00afbe08) < td(0x14)) { h('6a6c'); return; }
        const know = x => i16(c.A(0x00754570, x));
        let go = kind === 5;
        rest = d(0x14);
        if (!go) {
          r.edi = team;
          if (age < 0x1b) {
            const v = c.A(0x007595b0, team, base(pl), 1);
            const s = i16(c.A(0x00756600, team, pl, 1, v));
            r.ebp = u32(s);
            go = s > div(know(team), 50);
          }
          if (!go) {
            const bp = base(pl);
            r.ebp = m.u32(bp);
            go = c.x(bp, 0x158, c.X(bp, 0x90)) === 5;
          }
          if (!go) {
            r.ebx = lo(r.ebx, age);
            r.ebp = rest;
            if (age < 0x1c) {
              if (rest > 0 && know(team) < 0x1f40) {
                w(0x1c, know(his) + 0x3e8);
                go = know(team) > d(0x1c);
              }
              if (!go) { const a = div(d(0x38), 2); go = rest > (a < 0x4c4b40 ? 0x4c4b40 : a); }
            }
            if (!go && (age >= 0x19 || rest <= 0)) { h('6c7d'); return; }
          }
        }
        h('6b79');
        r.ebp = rest;
        let q = i8(Math.imul(i8(toInt(0x00716b8c, F(0x60) * F(0x6c) * K(0x00bfc7a8))), 5));
        twb(0x88, q);
        let n = q;
        if (q < 0xa) { h('6b9a'); n = 0xa; } else if (q > 0x28) n = 0x28;   // (6b9a untested)
        r.ebx = u32(n);
        twb(0x88, n);
        if (rest < 0) {
          h('6bb7');
          w(0x1c, n);
          const v = i32(td(0x14) + toInt(0x00716bd3, d(0x14) / (K(0x00adc678) / d(0x1c))));
          r.ebp = u32(v);
          tw(0x14, v);
          tw(0x14, v <= 0 ? 0 : v);
        } else {
          h('6bec');
          const a = div(d(0x38), 2), l = a < 0x2710 ? 0x2710 : a;
          let k = i32(Math.imul(div(rest, l), 10));
          if (k > 0x32) { h('6c15'); k = 0x32; }                        // untested
          twb(0x88, k + n);
        }
        q = tb(0x88);
        q = q < 0xa ? 0xa : q > 0x32 ? 0x32 : q;
        twb(0x88, Math.imul(abs8(div(q, 10)), 10));
      }

      // the parts brought into their limits
      tw(0x8c, 0); twb(0x90, 0); twb(0x91, 0);
      r.eax = u32(td(0x84));
      if (td(0x84) >= 0x1388) parts(); else { tw(0x84, 0); twb(0x80, 0); }
      const tens = (k, q) => {
        if (q > (k === 0x64 ? 1 : 0xa)) {
          q = i8(q - q % 10);
          twb(k, q);
          if (q < 0xa) { h('6d46'); twb(k, 0xa); }                      // untested
        }
      };
      if (td(0x60) > 0) {
        h('6cf1');
        let q = abs8(tb(0x64));
        twb(0x64, q);
        q = q < 1 ? 1 : q > 0x32 ? 0x32 : q;
        twb(0x64, q);
        if (td(0x60) < 0x1f4) { h('6d1f'); tw(0x60, 0); twb(0x64, 0); }   // untested
        else tens(0x64, q);
      }
      if (td(0x68) > 0) {
        h('6d53');
        let q = abs8(tb(0x6c));
        twb(0x6c, q);
        q = q < 1 ? 1 : q > 0x14 ? 0x14 : q;
        twb(0x6c, q);
        if (td(0x68) < 0x1f4) { h('6d81'); tw(0x68, 0); twb(0x6c, 0); }   // untested
        else if (q > 1) { q -= q % 10; twb(0x6c, q < 1 ? 1 : q); }
      }
      if (td(0x70) > 0) {                                               // untested
        h('6daf');
        let q = abs8(tb(0x74));
        twb(0x74, q);
        q = q < 0xa ? 0xa : q > 0x32 ? 0x32 : q;
        twb(0x74, q);
        if (td(0x70) < 0x1f4) { tw(0x70, 0); twb(0x74, 0); } else tens(0x74, q);
      }
      if (td(0x78) > 0) {
        h('6e0b');
        let q = abs8(tb(0x7c));
        twb(0x7c, q);
        q = q < 0xa ? 0xa : q > 0x32 ? 0x32 : q;
        twb(0x7c, q);
        if (td(0x78) < 0x1f4) { h('6e39'); tw(0x78, 0); twb(0x7c, 0); return out(1); }   // untested
        tens(0x7c, q);
      }
      return out(1);
    } finally { done(); }
  });
  // 0079b270 / 0076a7d0 (thiscall): a player's record has the mark 0xa
  def(0x0079b270, 0, 'u32', (R, t) => (caller(R, R.sp, regs(R, {})).A(0x0079aa40, t, 0xa) !== 0 ? 1 : 0));
  def(0x0076a7d0, 0, 'u32', (R, t) => {
    const x = R.m.u32(u32(vb(R.m, t, 8) + 0x80));
    return x !== 0 && caller(R, R.sp, regs(R, {})).a(0x0079b270, x) !== 0 ? 1 : 0;
  });
  // 00755580 (thiscall on a club): its +0x10, not less than 0
  def(0x00755580, 0, 'u32', (R, t) => { const v = R.m.i32(u32(u32(t) + 0x10)); return v < 0 ? 0 : u32(v); });
  // 00807f90 (thiscall on a club's fixtures; an entry, two more; ret 0xc):
  // nothing when neither list has a game for it
  def(0x00807f90, 3, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: x, esi: u32(t) }), c = caller(R, E - 0xc, r);
    const a = r.ebx = c.A(0x00807910, t, m.u32(u32(x + 0x30)));
    const b = r.esi = c.A(0x008079d0, t, m.u32(u32(x + 0x30)));
    if (a !== 0) no(0x00807fc1);
    if (b !== 0) no(0x00808020);
    return lo(r.eax, 0);
  });
  // 00713d20 (thiscall on an offer with players in exchange; a person; ret
  // 4): one more in its list (+0x54): the person, 0 and a zero byte
  def(0x00713d20, 1, 'u32', (R, o, who) => {
    const m = R.m, E = R.sp;
    save(R, E - 0xc, 'esi', 'edi');
    m.w8(u32(E - 4), 0);
    const c = caller(R, E - 0x14, regs(R, {}));
    return c.X(u32(u32(o) + 0x54), 4, u32(who), 0, m.u32(u32(E - 4)));
  });
  // 0064fe90 (thiscall on the news; a message, a team, a byte; ret 0xc):
  // told (0064fd50) to the first of the team's managers
  def(0x0064fe90, 3, 'u32', (R, t, msg, team, b) => {
    const m = R.m, E = R.sp;
    team = u32(team);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: u32(t) }));
    const n = team !== 0 ? m.i8(u32(team + 0x60)) : 0;
    if (n === 0) { h('fec8'); return lo(team, 0); }                     // untested
    return c.A(0x0064fd50, t, msg, n > 0 ? c.X(u32(team + 0x58), 0x24, 0) : 0, b);
  });
  // 00584300 (thiscall on a message): the number of its kind: 1 for the
  // kind 8, else 0x47
  def(0x00584300, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r), club = m.u32(u32(t + 0x24));
    if (m.u8(u32(t + 0x30)) === 8) { h('4309'); return lo(r.eax, 1); }   // untested
    if (club !== 0 && c.a(0x0074ecf0, club, 1) !== 0) {
      h('431f');
      return lo(r.eax, c.a(0x00722520, null, m.u8(u32(t + 0x70))) !== 0 ? 0x17 : 0x47);
    }
    return lo(r.eax, 0x47);
  });
  // 00585e70 (thiscall on a message): the same, for one about a co-owned
  // player: 0x17 where the club is a man's own, else 0x47
  def(0x00585e70, 0, 'u32', (R, t) => {
    const club = R.m.u32(u32(u32(t) + 0x24));
    if (club === 0) return lo(eaxIn(R), 0x47);                             // untested
    const c = caller(R, R.sp, regs(R, {})), v = c.A(0x0074ecf0, club, 1);
    h('5e80:' + ((v & 0xff) !== 0 ? 1 : 0));
    return lo(v, (v & 0xff) !== 0 ? 0x17 : 0x47);
  });
  // 0076de90 (a person's virtual function; 8 dwords): the thunk of 0069ca50
  // (not ported): this moved by its own offset (this - 4) and 0xcc
  def(0x0076de90, 8, 'u32', (R, t, ...a) => {
    const x = u32(u32(t) - R.m.u32(u32(u32(t) - 4)) + 0xcc);
    return R.port(0x0069ca50)(R, x, ...a.slice(0, 8));
  });

  // 005d8670 (thiscall; a person, a club, a byte, his standing or -1; ret
  // 0x10): what the person is worth to the club by his age, his marks, his
  // standing and the club's division
  def(0x005d8670, 4, 'u32', (R, t, who, club, a3, a4) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x48);
    who = u32(who); club = u32(club);
    save(R, E, 'ebp');
    save(R, A - 0x3c, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: u32(E - 4) }), c = caller(R, S, r);
    const at0 = k => u32(S + k), d = k => m.i32(at0(k)), w = (k, v) => m.w32(at0(k), v);
    const F = k => f64(m, at0(k)), wF = (k, x) => w64(m, at0(k), x), K = a => f64(m, a), G = k => f32(m, at0(k));
    const ONE = K(0x00ab62b8), THIRD = f32(m, 0x00bedaa8);
    const x = c.A(0x00752b10, club, 0);
    w(0x1c, x);
    if (x === 0 || who === 0) no(0x005d8f49);
    r.ebx = who;
    const deal = c.X(who, 0xdc);
    w(0x24, deal);
    if (deal === 0) no(0x005d8f49);
    const base = m.u32(u32(deal + 8));
    w(0x28, base);
    const pl = r.esi = c.A(0x007220f0, who);
    if (pl === 0) no(0x005d8f49);
    const at = r.edi = c.X(pl, 0x80), q = k => m.i8(u32(at + k));
    const mark = k => c.a(0x0071e9b0, at, k) !== 0;
    let peak = 0x1d;
    if (mark(6)) { h('86e4'); peak = 0x1c; wF(0x40, K(0x00bedad0)); } else if (mark(5) || mark(4)) wF(0x40, K(0x00bedac8));
    else if (mark(3)) { h('8728'); wF(0x40, K(0x00bedac0)); }
    else if (mark(0)) { h('873d'); peak = 0x21; wF(0x40, K(0x00bedab8)); } else { h('874a'); wF(0x40, K(0x00bedab0)); }
    m.w8(at0(0x12), peak);
    const age = i8(c.X(who, 0x28, DATE));
    m.w8(at0(0x13), age);
    w(0x30, peak); w(0x20, peak - age); w(0x3c, age);
    let y = peak - age;
    if (y > K(0x00becc58)) { h('8790'); y = K(0x00aff000) - y * f32(m, 0x00adb630); }
    w(0x18, Math.abs(ftolAt(R, S, 0x005d87a3, y)));
    const y2 = d(0x18) * y * THIRD * K(0x00bedaa0) + ONE;
    c.under([0], () => wf32(m, at0(0x14), y2));
    let p;
    if (!mark(0)) {
      const B98 = K(0x00beda98);
      const f = (q(0x33) - 0xf) * B98 + ONE, g = q(0x1a) * K(0x00beda90) + ONE;
      p = f * (g * G(0x14));
      const u = q(0x22) * K(0x00beda88) + ONE;
      p *= u;
      p *= (q(0x3f) - 0xf) * B98 + ONE;
      const l = (q(0x41) - 0xf) * B98 + ONE;
      wf32(m, at0(0x18), l);
      p *= l;
    } else { h('887a'); p = G(0x14); }                                  // untested
    const s2 = Math.imul(q(0x49), q(0x49));
    w(0x18, s2);
    wf32(m, at0(0x14), (K(0x00beda78) - s2 * K(0x00adb640) * K(0x00beda80)) * p);
    const form = i16(c.X(pl, 0x14));
    w(0x18, form);
    let z = form * K(0x00beda70) + K(0x00beda68);
    if (z < K(0x00adc648)) { h('88d4'); z = K(0x00adc648); }
    if (G(0x14) < K(0x00be8af8)) { h('88ed'); z = K(0x00be8af8); }      // untested
    else if (!(G(0x14) > z)) { h('8904'); z = G(0x14); }
    wf32(m, at0(0x14), z);
    let v;
    if (base === 0) { h('8918'); v = i16(c.X(pl, 0x10)); }              // untested
    else {
      const s = i16(c.X(pl, 0x10));
      let k = i16(a4);
      w(0x18, s);
      if (k === -1) {
        h('893a');
        const o = m.i32(u32(vb(m, pl, 4) + 8)), o2 = r.edi = m.u32(u32(base + 8));
        w(0x28, o);
        k = i32((c.X(pl, 8) & 0xffff) + (i32(o2) % 100) + (o % 100));
        k = div(i16(k), 2);
      }
      k = i16(Math.imul(k, 0x32));
      if (k < 0) { h('8980'); k = 0; }                                  // untested
      if (s >= 0x1388) { h('898e'); w(0x18, 0x1388); }                  // untested
      w(0x28, k + s);
      v = ftolAt(R, S, 0x005d89b8, (d(0x28) + d(0x18) * G(0x14)) * THIRD);
      w(0x18, v);
      if (v <= 1) { h('89c3'); v = 1; } else if (v > 0x2ee0) { h('89d2'); v = 0x2ee0; }   // untested
    }
    w(0x18, v);
    r.edi = u32(v);
    if (i16(c.X(pl, 0xc)) > 0x1388 && age < peak + 4) {
      const half = div(v, 2);
      w(0x14, half);
      if (i16(c.X(pl, 0xc)) + half - 0x9c4 > v) {
        h('8a23');
        v = i16(c.X(pl, 0xc)) + half - 0x9c4 | 0;
        r.edi = u32(v);
        w(0x18, v);
      }
      if (i16(c.X(pl, 0xc)) > 0x1f40 && age <= peak) {
        // for the best known: half of it and half his standing, if more
        h('8a4d');
        w(0x3c, div(v, 2));
        wF(0x30, d(0x3c));
        wF(0x28, d(0x18));
        const most = () => { w(0x3c, i16(c.X(pl, 0xc))); return d(0x3c) * K(0x00adb808) + F(0x30) - K(0x00beda60); };
        v = ftolAt(R, S, 0x005d8acc, most() > F(0x28) ? most() : F(0x28));
        r.edi = u32(v);
      }
    }
    w(0x3c, Math.imul(v, v));
    wF(0x40, d(0x3c) * F(0x40) * K(0x00beda58));
    let older = age;
    if (c.x(who, 0x68) !== 0 && c.X(who, 0x60) !== 0) {
      const y_ = m.i16(u32(c.X(who, 0x60) + 0xbc));
      r.esi = lo16(pl, y_);
      const q_ = i16(div(Math.imul(c.x(who, 0x68), y_), 0x12)), left = peak - age;
      h(Math.min(q_, left) < 0 ? '8b41' : '8b45');
      older = age + Math.max(Math.min(q_, left), 0);
      m.w8(at0(0x13), older);
    }
    let n = i8(peak - older + 0xa);
    if (n < 0) { h('8b5b'); n = 0; } else if (n >= 0x14) n = 0x13;      // (8b5b untested)
    r.edi = club;
    w(0x3c, m.i8(u32(0x00d18eb4 + n)));
    wF(0x40, d(0x3c) * F(0x40) * K(0x00be8af8));
    if (club === 0) no(0x005d8d1d);
    if (c.x(club, 0x18) === 0) no(0x005d8d06);
    r.esi = x;
    const nat = () => c.A(0x0074d2f0, x);
    if (m.u32(u32(x + 0x30)) === 0) no(0x005d8c53);
    if (nat() === 0) no(0x005d8c48);
    w(0x3c, m.i8(u32(nat() + 0xa4)));
    let u = d(0x3c);
    if (u < ONE || u > K(0x00adb608)) { h('8bed'); u = K(0x00adb608); }   // untested
    u = (u + ONE) * K(0x00ab5ec8);
    const lv = m.i8(u32(club + 0xa3)) - 2;
    if (lv === 0) { h('8c18'); u += u; } else if (lv === 1) { h('8c10'); u *= K(0x00beda50); }   // (8c10 untested)
    const dv2 = m.i16(u32(m.u32(u32(x + 0x30)) + 0x60));
    w(0x3c, Math.imul(Math.imul(dv2, dv2), 0x19) + m.i16(u32(x + 0x48)));
    u = d(0x3c) / (u * K(0x00adb5e8));
    let e = K(0x00beda48) - u;
    e = ONE - e * e * K(0x00ab6eb0) * K(0x00beda40);
    if (e < K(0x00adb5f0)) { h('8d50'); e = K(0x00adb5f0); } else if (e > K(0x00adc648)) { h('8d67'); e = K(0x00adc648); }   // (8d67 untested)
    wF(0x40, e * F(0x40));
    const uu = u * u;
    if (K(0x00beda38) * uu < F(0x40)) { h('8d8e'); wF(0x40, uu * K(0x00beda30) + F(0x40) * K(0x00ab6c28)); }   // untested
    const least = u * K(0x00beda28);
    if (F(0x40) < least) { h('8dbd'); wF(0x40, least); }                // untested
    if ((a3 & 0xff) !== 0) no(0x005d8dd0);
    if (F(0x40) !== K(0x00ab5ee0) && nat() !== 0 && c.X(nat(), 8) === 0x314) no(0x005d8e9e);
    if (nat() !== 0 && c.X(nat(), 8) === 0x301) { h('8f06'); wF(0x40, F(0x40) * K(0x00beda10)); }   // untested
    const most = c.X(deal, 0x54);
    if (most !== 0) {                                                   // (no more than the clause in his contract)
      const v = m.i32(u32(most + 4));
      h(F(0x40) < v ? '8f35' : '8f3b');
      return u32(ftolAt(R, S, 0x005d8f40, F(0x40) < v ? F(0x40) : v));
    }
    return u32(ftolAt(R, S, 0x005d8e62, F(0x40)));
  });

  // 0076f980 (thiscall on a human player; a tag): the entry of the list at
  // +0x48 with that tag, or 0
  def(0x0076f980, 1, 'u32', (R, t, tag) => {
    const m = R.m, E = R.sp, O = u32(E - 8);
    t = u32(t);
    save(R, O, 'ebp', 'edi');
    const l = m.u32(u32(t + 0x48));
    if (l === 0) return 0;                                              // untested
    m.w32(O, 0x00c14394);
    m.w32(u32(E - 4), tag);
    save(R, E - 0x10, 'ebx', 'esi');
    const r = regs(R, { ebp: t, edi: l }), c = caller(R, E - 0x18, r);
    const n = m.i32(u32(l + 8));
    if (m.u32(u32(l + 4)) === 0) return 0;                              // untested
    r.ebx = u32(n - 1);
    for (let i = 0; i < n; i++) {
      r.esi = i;
      if (c.x(O, 0, u32(m.u32(u32(l + 4)) + 4 * i)) !== 0) return c.X(l, 0x24, i);
    }
    h('f9ce');                                                          // untested
    return 0;
  });
  // 00437710 (thiscall; a number, a packed message, a human player; ret
  // 0xc): sent to the other machines: none here
  def(0x00437710, 3, 'u32', (R, t, k, buf, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), L = u32(S + 8);
    t = u32(t); who = u32(who);
    const done = seh(R, E, 0x00a42c88);
    try {
      save(R, E - 0x34, 'esi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      c.A(0x00981f20, L);
      m.w32(u32(E - 4), 0);
      m.w8(u32(S + 7), 0);
      const id = who !== 0 ? m.u16(u32(who + 0xa0)) : 0xfffe;
      if (id === 0xfffe || m.u8(u32(who + 0xa2)) !== 0) {               // untested
        h('7766');
        m.w32(u32(E - 4), 0xffffffff);
        return lo(c.A(0x0097f180, L), 0);
      }
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      const n = i32(m.u32(u32(t + 0xd4)) - 1);
      r.edi = u32(n);
      if (n > -1) no(0x0043779e);
      m.w32(u32(E - 4), 0xffffffff);
      return lo(c.A(0x0097f180, L), m.u8(u32(S + 7)));
    } finally { done(); }
  });
  // 00437850 (thiscall; a human player, a message; ret 8): the message put
  // in a game's log of that player and sent
  def(0x00437850, 2, 'u32', (R, t, who, msg) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), L = u32(S + 0x14), O = u32(S + 0xc);
    t = u32(t); who = u32(who); msg = u32(msg);
    const done = seh(R, E, 0x00a42e80);
    try {
      save(R, E - 0x38, 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, S, r);
      c.A(0x00981f20, L);
      r.esi = who;
      m.w32(u32(E - 4), 0);
      const own = c.A(0x007ce5c0, vb(m, who, 4));
      m.w32(O, 0x00add748);
      m.w32(u32(O + 4), own);
      const T = [0, 0x00d0d078, 0x00d0d094, 0];
      const e = c.under(T, () => { m.w8(u32(E - 4), 1); return c.A(0x0076f980, who, 0x6e6c7374); });
      const l = c.A(0x00a40114, null, e, ...T);
      r.edi = msg;
      const pass = () => {
        if (l === 0) return true;
        const i = m.i32(u32(l + 0x18));
        if (i < 0) return true;
        const y = c.X(l, 0x24, i);
        if (y === 0) return true;
        save(R, S, 'ebp');
        c.esp = u32(S - 4);
        const ok = c.x(y, 0x30, msg !== 0 ? u32(msg + 4) : 0, O) !== 0;
        c.esp = S;
        return ok;
      };
      if (pass()) {
        h('78fe');
        if (c.a(0x0072c4d0, 0x00d54ec8, vb(m, who, 4), L, 0) !== 0 && c.a(0x00974410, L, c.X(msg, 0x1c)) !== 0
          && c.x(msg, 4, L) !== 0) c.A(0x00437710, t, 0xfffffc1f, L, who);
      }
      m.w32(O, 0x00add598);
      m.w32(u32(E - 4), 0xffffffff);
      return c.A(0x0097f180, L);
    } finally { done(); }
  });
  // 0064f3a0 (thiscall on the news; a message's number, the message packed,
  // a human player, a byte; ret 0x10): the message built again from the
  // buffer and given to the player
  def(0x0064f3a0, 4, 'u32', (R, t, id, buf, who, quiet) => {
    const m = R.m, E = R.sp, S0 = u32(E - 0x434);
    t = u32(t); buf = u32(buf); who = u32(who);
    const done = seh(R, E, 0x00a695e6);
    try {
      save(R, E - 0x42c, 'ebx', 'ebp');
      m.w32(u32(S0 + 0xc), t);
      const r = regs(R, {}), c = caller(R, S0, r);
      const reg = c.A(PART, null, m.u8(0x00d0d309));
      m.w32(u32(S0 + 8), reg);
      r.ebp = who; r.ebx = 0;
      if (who === 0) { h('f3e2'); return lo(r.eax, 0); }                // untested
      save(R, S0, 'esi');
      c.esp = u32(S0 - 4);
      const x = r.esi = c.A(0x0064ce90, null, id);
      if (x === 0) { h('f3fd'); return 0; }                             // untested
      save(R, S0 - 4, 'edi');
      c.esp = u32(S0 - 8);
      r.edi = buf;
      c.X(buf, 8, 0);
      const none = () => { h('f430'); return lo(r.eax, 0); };
      if (c.x(x, 8, buf) === 0) return none();
      if (m.u32(u32(who + 0xd4)) === m.u32(u32(x + 0x18))) { h('f428'); c.X(x, 0, 1); return none(); }
      m.w16(u32(x + 0x12), m.u16(YEAR));
      m.w16(u32(x + 0x10), m.u16(NOW));
      m.w8(u32(x + 0x14), m.u8(0x00d54fa0));
      c.X(x, 0x28, who);
      if (c.a(0x0076f1f0, who, x, 1) === 0) return none();
      r.edi = reg;
      if (c.a(0x00435a10, reg) !== 0) no(0x0064f494);
      const kind = () => c.x(x, 0x34);
      if (kind() !== 0xff) c.X(x, 0x48, who);
      c.A(0x00437850, reg, who, x);
      if (kind() === 0xfe || kind() === 0xfd) { h('f5e1'); c.X(x, 0x44); c.A(0x0064c5c0, t, x, who); }
      if (c.a(0x00435780, reg) !== 0) m.w8(u32(who + 0x4c), 1);
      if (m.u8(u32(E + 0x10)) !== 0 && c.a(0x00401a60, who) === 0) { h('f616'); m.w8(u32(t + 0x21), 1); }   // untested
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // 00435a10 (thiscall): its byte +0x113
  def(0x00435a10, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x113))));
  // 007259d0, 00725690, 007252e0 (thiscall on a list of dwords, each the
  // base of the one before): the destructors; the lists seen are empty
  const listEnd = (a, handler, vt, full, next) => def(a, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, handler);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'ebx', 'esi');
      const r = regs(R, { esi: t, ebx: 0 }), c = caller(R, E - 0x18, r);
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 4)) !== 0) {
        if (a !== 0x007259d0) no(full);
        h('725a01');
        saveReg(R, u32(E - 0x1c), 'edi');
        const n = m.i8(u32(t + 8));
        if (n > 0) saveReg(R, u32(E - 0x20), 'ebp');
        for (let i = 0; i < m.i8(u32(t + 8)); i++) {
          const q = caller(R, u32(E - 0x20), regs(R, { esi: t, ebx: 0, edi: i, ebp: 4 * i }));
          q.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
          m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
        }
        c.A(0x00a3ff52, null, m.u32(u32(t + 4)));
        m.w32(u32(t + 4), 0);
      }
      m.w8(u32(t + 8), 0);
      if (next === 0) { m.w32(t, 0x00c0b6dc); return 0; }
      m.w8(u32(t + 0xc), 0);
      m.w32(u32(E - 4), 0xffffffff);
      return c.A(next, t);
    } finally { done(); }
  });
  listEnd(0x007259d0, 0x00a73428, 0x00c0be24, 0x00725a01, 0x00725690);
  listEnd(0x00725690, 0x00a733c8, 0x00c0bdc4, 0x007256c1, 0x007252e0);
  listEnd(0x007252e0, 0x00a73388, 0x00c0bd08, 0x00725311, 0);

  // ---- a person read from a stream by its type ----------------------------------

  // 0040f510 (out, stream, holder; ret 0xc): a person by index and id; al 1
  // when there is one
  def(0x0040f510, 3, 'u32', (R, t, out, s, tbl) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); tbl = u32(tbl);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, E - 0xc, regs(R, { ebx: u32(t), esi: s, edi: out })), r = c.r;
    const IDX = u32(E + 4), ID = u32(E + 8);
    const got = x => { m.w32(out, x); return x; };
    got(0);
    if (c.a(0x00974210, s, IDX) === 0) { h('f531'); return lo(r.eax, 0); }          // untested
    if (m.u32(IDX) === 0xffffffff) { h('f5e4'); return lo(0xffffffff, 1); }
    if (c.a(0x00974210, s, ID) === 0) { h('f550'); return lo(r.eax, 0); }           // untested
    const i = m.i32(IDX);
    if (i < 0) { h('f558'); return lo(i, 0); }                                      // untested
    r.esi = tbl;
    if (i < m.i32(u32(tbl + 0x14))) no(0x0040f563);
    const l = m.u32(tbl);
    let x = 0;
    if (i < m.i32(u32(l + 8))) x = c.X(l, 0x24, i); else h('f593');                 // untested
    if (got(x) === 0) return lo(0, 0);
    if (c.X(x, 8) !== m.u32(ID)) no(0x0040f5aa);
    const y = got(c.A(0x00404730, tbl, m.u32(IDX)));
    return lo(y, y !== 0 ? 1 : 0);
  });

  // 00738930 (thiscall on the database; out, stream; ret 8): the same with
  // the club's side of it read first
  def(0x00738930, 2, 'u32', (R, t, out, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); s = u32(s);
    const done = seh(R, E, 0x00a73f6f);
    try {
      save(R, E - 0x1c, 'ebx', 'ebp', 'esi', 'edi');
      const c = caller(R, E - 0x2c, regs(R, { ebx: 0, ebp: t, esi: out, edi: s })), r = c.r;
      const IDX = u32(E - 0x18), ID = u32(E - 0x14), WHO = u32(E - 0x10), TYPE = u32(E - 0x19);
      const fail = () => lo(r.eax, 0);
      m.w32(out, 0);
      if (c.a(0x00974210, s, IDX) === 0) return fail();                 // untested
      if (m.u32(IDX) === 0xffffffff) { h('8973'); return lo(r.eax, 1); }
      if (c.a(0x00974210, s, ID) === 0) return fail();                  // untested
      for (const p of [u32(E + 8), u32(E + 4), TYPE]) if (c.a(0x009741a0, s, p) === 0) return fail();
      const kind = m.u8(TYPE);
      m.w32(WHO, 0);
      if (kind === 0) no(0x007389d5);
      if (kind !== 0x32) {
        h('8a08');
        if (c.a(0x00419130, 0x00d54ec8, WHO, s, m.u32(0x00d54ef4)) === 0) return fail();                    // untested
      } else if (c.a(0x0040f510, 0x00d54ec8, WHO, s, m.u32(u32(t + 0x14))) === 0) { h('8a20'); return fail(); }   // untested
      const i = r.eax = m.u32(IDX);
      r.edi = m.u32(WHO);
      if (i32(i) < 0) { h('8a30'); return fail(); }                     // untested
      const tbl = m.u32(u32(t + 0x64));
      if (i32(i) < m.i32(u32(tbl + 0x14))) no(0x00738a3e);
      if (m.u8(u32(t + 0xac)) === 0) no(0x00738a90);
      const x = c.A(0x00404730, tbl, i);
      m.w32(out, x);
      if (x === 0) { h('8adb'); return fail(); }                        // untested
      const flag = m.u8(u32(E + 4));
      if (flag !== 0xff) { h('8aea'); m.w8(u32(x + 0x26), flag !== 0 ? 1 : 0); }                             // untested
      return lo(x, 1);
    } finally { done(); }
  });

  // 007383a0 (thiscall on the database; out, stream; ret 8): a person of
  // the staff read the same way; only 'none' (the number -1) is ported
  def(0x007383a0, 2, 'u32', (R, t, out, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); s = u32(s);
    const done = seh(R, E, 0x00a73f4f);
    try {
      save(R, E - 0x34, 'ebx', 'ebp', 'esi', 'edi');
      const c = caller(R, E - 0x44, regs(R, { ebp: 0xffffffff, edi: t })), r = c.r;
      const A = u32(E - 0x18), B0 = u32(E - 0x24), NUM = u32(E - 0x30), AT = u32(E - 4);
      m.w32(u32(E - 0x2c), 0xffffffff);
      c.A(0x0097ac30, A);
      m.w32(AT, 0);
      c.A(0x0097ac30, B0);
      r.ebx = s;
      r.esi = out;
      m.w8(AT, 1);
      m.w32(out, 0);
      if (c.a(0x009741b0, s, NUM) === 0) no(0x007384c5);
      if (m.u16(NUM) !== 0xffff) no(0x00738411);
      m.w8(AT, 0);
      c.A(0x0097acb0, B0);
      m.w32(AT, 0xffffffff);
      return lo(c.A(0x0097acb0, A), 1);
    } finally { done(); }
  });

  // 00418370, 004b7920 (out, stream, holder; ret 0xc): a club or the like
  // by its number; only 'none' (-1) is ported
  for (const [a, next] of [[0x00418370, 0x004183a3], [0x004b7920, 0x004b7953]]) {
    def(a, 3, 'u32', (R, t, out, s) => {
      const m = R.m, E = R.sp;
      out = u32(out); s = u32(s);
      save(R, E, 'ebx', 'esi', 'edi');
      const c = caller(R, E - 0xc, regs(R, { ebx: u32(t), esi: s, edi: out }));
      m.w32(out, 0);
      if (c.a(0x009741b0, s, u32(E + 4)) === 0) return lo(c.r.eax, 0);   // untested
      if (m.u16(u32(E + 4)) !== 0xffff) no(next);
      return lo(c.r.eax, 1);
    });
  }

  // 0076eeb0 (a reference to an object; ret 4): 1 when it has this number
  def(0x0076eeb0, 1, 'u32', (R, t, a) => {
    const x = R.m.u32(u32(a));
    if (x === 0) { h('eeba'); return 0; }                               // untested
    return R.m.u32(u32(u32(t) + 4)) === R.m.u32(u32(x + 0x14)) ? 1 : 0;
  });

  // 009b0cb0 (thiscall on a dialog; two dwords; ret 8): 1 when its list is
  // empty; the walk over a list is not ported
  def(0x009b0cb0, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E - 4, 'ebx', 'esi', 'edi');
    const n = m.u32(u32(m.u32(u32(u32(t) + 0x24)) + 8));
    m.w32(u32(E - 4), n);
    if (n !== 0) no(0x009b0ccb);
    return 1;
  });

  def(0x009b8160, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x2c)));

  // its deleting destructor
  def(0x0064bfb0, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(0x0064bfd0, t);
    if ((flag & 1) !== 0) c.A(DELETE, null, t); else h('bfc8');         // untested
    return t;
  });

  // 006d8e10 (thiscall on the manager; a person, a club, the shortlist's
  // entry; ret 0xc): the offer to take a young player for a time: its
  // index, or -1
  def(0x006d8e10, 3, 'u32', (R, t, who, club, entry) => {
    const m = R.m, E = R.sp, NONE = 0xffffffff;
    t = u32(t); who = u32(who); club = u32(club); entry = u32(entry);
    const done = seh(R, E, 0x00a6dd43);
    try {
      save(R, E - 0x1c, 'ebx', 'ebp');
      const c = caller(R, E - 0x24, regs(R, { ebp: who })), r = c.r;
      m.w32(u32(E - 0x18), t);
      if (c.A(0x00722050, who) === 0) { h('8e3b'); return NONE; }       // untested
      r.ebx = club;
      if (c.A(0x0074d2e0, club) === 0) { h('8e4e'); return NONE; }      // untested
      if (c.a(0x006caf50, null, club, who, 6, 1) === 0) { h('8e64'); return NONE; }
      save(R, E - 0x24, 'edi');
      c.esp = u32(E - 0x28);
      const o = r.edi = c.A(NEW, null, 0x60);
      m.w32(u32(E + 4), o);
      m.w32(u32(E - 4), 0);
      if (o !== 0) { c.A(0x00719e40, o); m.w32(o, 0x00afc96c); }
      save(R, E - 0x28, 'esi');
      c.esp = u32(E - 0x2c);
      m.w32(u32(E - 4), NONE);
      const pay = c.A(0x0076aa90, c.under([1], () => c.A(0x00722050, who)), 1);
      m.w32(u32(E + 4), pay);
      const own = r.esi = u32(withRegs(R, r, () => ftolAt(R, E - 0x2c, 0x006d8ec4, i32(pay) * f64(m, 0x00c01cc0))));
      const p = c.under([entry], () => c.A(0x00722050, who));
      const team = c.under([p, entry], () => c.A(0x0074d2e0, club));
      let fee = Math.min(i32(own), div(c.A(0x00759420, team, p, entry), 2));
      fee = Math.min(fee, m.i32(u32(entry + 0xc)));
      r.ebx = u32(fee);
      if (fee <= 0) { h('8eff'); return NONE; }
      const con = r.esi = c.X(who, 0xdc), D = u32(E - 0x14);
      if (con === 0) { h('8f26'); return NONE; }                        // untested
      if (m.u16(u32(c.A(0x00547b90, con, D) + 6)) <= m.u16(YEAR)) { h('8f44'); return NONE; }
      const till = c.A(0x00547b90, con, D);
      m.w32(u32(E - 4), 1);
      const years = i8(div(c.A(0x00975ee0, till, DATE), 365));
      m.w32(u32(E - 4), NONE);
      m.w32(D, DATE_VT);
      if (years < 2) { h('8f96'); return NONE; }
      m.w8(u32(E + 4), years === 2 ? 1 : 2);
      h('8f8d:' + (years === 2));
      let up = 0;
      if (c.X(who, 0x98) !== 0) {
        r.esi = club;
        if (c.A(0x0074d2e0, club) !== 0) {
          const a = c.A(0x00754570, c.X(who, 0x98));
          m.w16(u32(E - 0x1a), a);
          up = i16(a) >= i16(c.A(0x00754570, c.A(0x0074d2e0, club))) ? 1 : 0;
        }
      }
      h('8fee:' + up);
      m.w8(u32(o + 0x54), up);
      m.w32(u32(o + 4), who);
      m.w32(u32(o + 8), club);
      m.w32(u32(o + 0x14), fee);
      const two = i32(2 * fee);
      m.w32(u32(o + 0x58), m.i32(u32(entry + 0xc)) >= two ? two : NONE);
      m.w8(u32(o + 0x5c), m.u8(u32(E + 4)));
      return c.A(0x006d6700, t, o, 0);
    } finally { done(); }
  });

  // 00807c20 (thiscall on a club's list of wishes; a person, his item, a
  // kind; ret 0xc): al 1 when what was asked for came true
  def(0x00807c20, 3, 'u32', (R, t, who, item, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); item = u32(item);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: who, edi: t })), r = c.r;
    if (c.a(0x00807590, t, who) === 0) { h('7c32'); return lo(r.eax, 1); }                  // untested
    save(R, E - 8, 'ebx');
    c.esp = u32(E - 0xc);
    const w = r.ebx = c.A(0x00807be0, t, kind);
    const none = () => lo(r.eax, 0);
    if (w === 0) { h('7e51'); return none(); }                          // untested
    const k = m.u8(u32(w + 2));
    if (k < 3) {
      // his age or the like (0076bed0), a sum of the item, how well he is known
      h('7c50:' + k);                                                   // 1, 2: untested
      const least = m.i32(u32(w + 4));
      if (k === 1) {
        if (item === 0 || m.u32(u32(item + 4)) === 0) { r.eax = 0; return none(); }
        return lo(least, m.i32(u32(m.u32(u32(item + 4)) + 0x10)) >= least ? 1 : 0);
      }
      const p = c.A(0x00722050, who);
      if (p === 0) return lo(p, k === 0 ? 1 : 0);
      if (k === 0) return lo(least, i8(c.A(0x0076bed0, p)) >= least ? 1 : 0);
      const v = i16(c.X(p, 8));
      return lo(v, v >= least ? 1 : 0);
    }
    if (k !== 3) {
      // a figure of his own (vf +0x68), or what his other record (vf +0x60) tells
      if (k !== 4) { h('7d63'); return none(); }                        // untested
      const p = r.esi = c.A(0x00722050, who), his = () => c.X(vb(m, p, 4), 0x60);
      if (p === 0 || his() === 0) { h('7d8d'); return none(); }         // untested
      const yes = () => lo(r.eax, 1);
      r.eax = c.x(vb(m, p, 4), 0x68);
      if ((r.eax | 0) >= m.i32(u32(w + 4))) { h('7dac'); return yes(); }
      if (i16(m.u16(u32(his() + 0xd0))) <= 0xa) { h('7dcb'); return yes(); }                // untested
      h('7dd1');
      for (const [o, n] of [[0x88, 5], [0x8c, 0xe]]) {
        if (m.u32(u32(his() + o)) !== 0 && c.X(m.u32(u32(his() + o)), 8) === n) { h('7e0b:' + n); return yes(); }   // untested
      }
      return none();
    }
    const reg = c.A(PART, null, m.u8(0x00d0d312));
    const own = c.A(0x004c47a0, reg, who);
    r.edi = item;
    r.esi = own;
    if (item === 0 || m.u32(u32(item + 4)) === 0) { h('7d02'); return none(); }             // untested
    if (c.x(m.u32(u32(m.u32(u32(item + 4)) + 8)), 0x18) === 0) { h('7d1f'); return none(); }
    if (own === 0) { h('7d27'); return none(); }
    // enough of the players from there (in a hundred) already
    if (c.a(0x006c2bd0, own, m.u32(u32(m.u32(u32(m.u32(u32(item + 4)) + 8)) + 0x9c))) === 0) { h('7e51:other'); return none(); }   // untested
    h('7d49');
    const many = i8(c.a(0x006c2c80, own)), most = m.i32(u32(w + 4));
    return lo(most, many >= most ? 1 : 0);
  });

  // 006dbf70 (thiscall on the manager; an item of a club; ret 4): what a
  // person's item of the same club waited for has come
  def(0x006dbf70, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6df48);
    try {
      save(R, E - 0x48, 'ebp', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, E - 0x50, r), S = u32(E - 0x58);
      m.w32(u32(E - 0x48), t);
      const team = r.ebp = c.A(0x00722030, m.u32(u32(o + 8)));
      if (team === 0) { h('bfa0'); return r.eax; }                      // untested
      const l = u32(team + 0x54), CUR = u32(team + 0x60);
      m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
      save(R, E - 0x50, 'ebx', 'esi');
      c.esp = S;
      for (;;) {
        const n = m.u32(CUR);
        if (n === 0) return r.eax;
        const it = r.esi = m.u32(n);
        m.w32(CUR, m.u32(u32(n + 4)));
        if (it === 0) { h('bfd5'); return r.eax; }                      // untested
        const f = m.u8(u32(it + 9));
        if ((f & 0x40) === 0) continue;
        const e = m.u32(u32(it + 4));
        if (e === 0 || m.u32(u32(e + 8)) !== m.u32(u32(o + 0xc))) continue;
        m.w8(u32(it + 9), f & 0xbf);
        const [k, bit] = (f & 8) !== 0 ? [0, 8] : (f & 0x10) !== 0 ? [3, 0x10] : [1, 0x20];
        h('c01b:' + k);                                                 // 1, 3: untested
        m.w8(u32(S + 0x14), k);
        r.ebx = lo(r.ebx, bit);
        m.w8(u32(S + 0x18), bit);
        const i = m.i32(u32(it + 0xc));
        m.w8(u32(it + 9), f & 0xbf & ~bit);
        let x = 0;
        if (i !== -1 && i >= 0 && i < m.i32(u32(t + 0x10))) {
          h('c039');
          x = r.edi = c.X(u32(t + 8), 0x24, i);
          if (x !== 0 && c.a(0x00719d10, x) !== 0) { h('c054'); r.edi = t; continue; }      // untested
        }
        r.edi = x;
        const p = m.u32(u32(o + 0xc));
        const club = m.i8(u32(p + 0x60)) > 0 ? c.X(u32(p + 0x58), 0x24, 0) : 0;
        const list = c.A(0x006c02f0, t, club);
        const who = vb(m, team, 4);
        const put = c.a(0x00807c20, list, who, it, m.u32(u32(S + 0x14))) !== 0;
        if (put) { h('c0a2'); m.w8(u32(it + 9), m.u8(u32(it + 9)) | 4); }
        if (put || bit !== 8) {
          // told (the message of 00584890, to the market 006c1d20)
          h('c0a6');
          const L = u32(S + 0x1c), mark = () => m.u8(u32(it + 9)), first = () => (m.i8(u32(p + 0x60)) > 0 ? c.X(u32(p + 0x58), 0x24, 0) : 0);
          c.A(0x0074b770, L);
          m.w32(L, 0x00bf9be4); m.w32(u32(L + 4), 0x00bf9bd4);
          for (const q of [0x20, 0x28, 0x24]) m.w32(u32(L + q), 0);
          m.w8(u32(L + 0x2f), 1);
          m.w32(u32(E - 4), 0);
          r.ebx = who;
          const cl = first();
          c.A(0x00584890, L, who, cl, mark(), m.u32(u32(S + 0x18)), 0);
          r.ebx = t;
          c.A(0x006c1d20, t, x, L, 0);
          if ((mark() & 4) === 0) {
            h('c173');                                                      // untested
            const his = c.a(0x0074ecf0, first(), 0) !== 0;
            if (!his && (mark() & 0x20) !== 0) {
              r.esi = who;
              return c.A(0x006c7910, t, who, c.under([0, x, 1], () => c.A(0x004027d0, p, 0)), 0, x, 1);
            }
            if (!his) {
              r.ebp = who;
              return c.A(0x006db880, t, who, c.under([x, it], () => c.A(0x004027d0, p, 0)), x, it);
            }
            if ((mark() & 0x20) === 0) { r.ebp = who; c.A(0x006db750, t, who, x); }
          }
          h('c224');
          return c.A(0x006d9be0, t, x, 1);
        }
        r.esi = who;
        const to = c.under([0, x, 3], () => c.A(0x004027d0, p, 0));
        return c.A(0x006c7910, t, who, to, 0, x, 3);
      }
    } finally { done(); }
  });
  // the message of 00584700: its kind (vf 0x34), and written to a stream
  def(0x005847b0, 0, 'u32', (R, t) => lo(eaxIn(R), R.m.u8(u32(u32(t) + 0x30)) === 0 ? 0x27 : 7));
  def(0x00589200, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: st, edi: t }));
    if (c.a(0x0072c4d0, DB, m.u32(u32(t + 0x20)), st, 0) === 0) { h('9276'); return 0; }     // untested
    const x = m.u32(u32(t + 0x24));
    let ok;
    if (m.u8(u32(st + 8)) === 0) ok = c.a(0x0040e1a0, DB, x, st);
    else { h('9235'); ok = c.a(0x00974440, st, x !== 0 ? m.u32(u32(x + 8)) : 0xffffffff); }  // untested
    if (ok === 0 || c.x(u32(t + 0x28), 0xc, st) === 0) { h('924b'); return 0; }              // untested
    return c.a(0x00974400, st, m.u8(u32(t + 0x30))) !== 0 ? 1 : 0;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayTrn = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
