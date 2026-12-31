// W2-CLB: what is left of the day's broadcast in the finance, award, absence,
// fine and scout managers, the round of matches the computer plays by itself
// (the reserve and youth sides), and what a played match leaves in the
// persons' figures, ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-day.md, W2-CLB).
//
//  - 005e5a80 (the whole of it; game-day-h1.js has the part before the time
//    body): the finance manager's day at 12:00
//  - 00615b30, 005dfcb0: the 00:00 bodies of the managers' and disputes'
//    managers (their other hours are in game-day-h1.js)
//  - 005d1870, 005d13a0 (awards), 005d70a0 (absences), 005ea500 (fines),
//    00673000, 00676e40, 006764b0, 0066ec60, 004c46b0 (scouts)
//  - 006a4030: the pairs drawn and played
//  - 005d1de0, 004052a0, 00404d40 and their leaves: the award lists' points
//    of those who played
//  - 007cba20, 007cb650, 007ca3e0, 007c8680, 007cb000, 007826b0, 005268c0:
//    a match in the persons' records and careers
//  - 006cf400: a match in the shortlist entries of the persons
//  - 0076bbc0, 007680e0: whole versions (game-day-mov.js has parts of them)
//  - 008c3d00, 009c9670: leaves (more are in game-day-qkm.js: 00428000,
//    007ca970 .. 007caab0, 0072a700 .. 0072a970)
//
// Conventions as in game-day-sm1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). Branches the recorded calls do not take are
// marked untested (h(...) labels: the block's address).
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
    return B.ftolAt(R, u32(esp), ra, x);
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

  // ---- the managers' day -----------------------------------------------------

  // 005e5a80 FINANCE_MANAGER (a, msg; ret 8): at 12:00 (the hour word
  // 0x4b0) each club whose finances ask for it (vf +0x14) keeps their
  // vf +0x18 in its byte +0x134
  def(0x005e5a80, 2, 'none', (R, t, a, msg) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a62b38);
    try {
      save(R, u32(E - 0x24), 'esi', 'edi');
      const r = regs(R, { esi: 0, edi: t });
      const c = caller(R, u32(E - 0x2c), r);
      m.w32(u32(E - 0x18), 0);
      m.w32(u32(E - 0x14), 0);
      m.w32(u32(E - 0x1c), 0x00bec2b0);
      m.w32(u32(E - 0x10), 0);
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(t + 0x14)) === 0) return;                               // untested
      const o = m.u32(u32(t + 0x10));
      if (o === 0 || c.a(0x006e02b0, o) === 0) { c.A(0x005c9ec0, u32(E - 0x1c)); return; }   // untested
      if (u32(a) === 0) {
        c.A(0x009741b0, msg, u32(E + 4));
        if (m.u16(u32(E + 4)) === 0x4b0) {
          h('5afc');
          save(R, u32(E - 0x2c), 'ebx', 'ebp');
          c.esp = u32(E - 0x34);
          const x = r.ebp = c.A(PART, null, m.u8(0x00d0d309));
          m.w32(u32(E - 0x24), x);
          c.A(0x00435a40, x);
          // the works on the grounds that are done by today (the one after such
          // a one, and after one that is not done, waits for the next day)
          const works = () => m.u32(u32(t + 0x18));
          if (m.i32(u32(works() + 8)) > 0) {
            h('5b24');
            let i = 0;
            do {
              r.esi = i;
              const w = r.ebx = c.X(works(), 0x24, i);
              if (w !== 0) {
                if (c.a(0x00461390, u32(w + 0xc), DATE) !== 0) {
                  h('5b41');
                  c.A(0x005e2ec0, t, w);
                  c.X(works(), 0x10, i, 1, 1);
                } else i++;
              }
              i++;
            } while (i < m.i32(u32(works() + 8)));
            r.esi = 0;
          }
          c.A(0x00435a40, x);
          const list = () => m.u32(m.u32(u32(t + 8)));
          if ((c.A(0x00976110, DATE) & 0xffff) === 1) {
            // game-day-s08.js: each club's first of the month (00779530), and
            // what is due of what it pays by the month
            h('5b81');
            const n = r.ebx = m.u32(u32(list() + 8));
            m.w32(u32(E + 8), n);
            c.A(0x00435a40, x);
            r.ebp = 0;
            m.w32(u32(E - 0x20), 0);
            for (let i = 0; i < i32(n); r.ebp = ++i, m.w32(u32(E - 0x20), i)) {
              if (i >= m.i32(u32(list() + 8))) continue;                    // untested
              const club = r.esi = c.X(list(), 0x24, i);
              if (club === 0) continue;                                     // untested
              const f = r.ebx = m.u32(u32(club + 0xd0));
              if (f === 0 || c.x(f, 0x14) !== 1) continue;
              c.A(0x00779530, f);
              const old = m.u32(u32(E - 0x18));
              r.ebp = 0;
              if (old !== 0) { h('5bee'); c.A(0x00a3ff52, null, old); m.w32(u32(E - 0x18), 0); }
              m.w32(u32(E - 0x14), 0);
              m.w32(u32(E - 0x10), 0);
              c.A(0x005e4200, t, club, u32(E - 0x1c));
              for (let j = 0; j < m.i32(u32(E - 0x14)); r.ebp = ++j) {
                const y = r.esi = c.X(u32(E - 0x1c), 0x24, j);
                if (y === 0) continue;                                      // untested
                c.X(f, 0x50, m.u32(u32(y + 8)));
                if (c.a(0x00461390, u32(y + 0xc), DATE) !== 0) no(0x005e5c4e);
              }
            }
            c.A(0x00435a40, m.u32(u32(E - 0x24)));
            r.ebp = x;
            r.esi = 0;
          }
          if ((c.A(0x00976090, DATE) & 0xffff) === 1) {
            // game-day-fin.js: each club's month (007814f0), and what the
            // finance manager makes of it (005e4520)
            h('5c93');
            const n = r.ebx = m.u32(u32(list() + 8));
            m.w32(u32(E + 8), n);
            c.A(0x00435a40, x);
            for (let i = 0; i < i32(n); i++) {
              r.ebp = i;
              if (i >= m.i32(u32(list() + 8))) continue;                    // untested
              const club = r.esi = c.X(list(), 0x24, i);
              if (club === 0) continue;                                     // untested
              const f = r.ebx = m.u32(u32(club + 0xd0));
              if (f === 0 || c.x(f, 0x14) !== 1) continue;
              const full = c.A(0x00612bd0, m.u32(u32(t + 0x14)), club);
              c.A(0x007814f0, f, full);
              c.A(0x005e4520, t, club, 1);
            }
            c.A(0x00435a40, m.u32(u32(E - 0x24)));
            r.ebp = x;
            r.esi = 0;
          }
          const n = r.ebx = m.u32(u32(list() + 8));
          m.w32(u32(E + 8), n);
          c.A(0x00435a40, x);
          for (let i = 0; i < i32(n); i++) {
            r.ebp = i;
            if (i >= m.i32(u32(list() + 8))) continue;                      // untested
            const club = r.ebx = c.X(list(), 0x24, i);
            if (club === 0) continue;                                       // untested
            const f = r.esi = m.u32(u32(club + 0xd0));
            if (f === 0) continue;
            if (c.x(f, 0x14) === 1) { h('5d52'); m.w8(u32(club + 0x134), c.X(f, 0x18)); }
          }
          c.A(0x00435a40, m.u32(u32(E - 0x24)));
        }
      }
      if (m.u32(u32(E - 0x18)) !== 0) no(0x005e5d85);
      m.w32(u32(E - 0x1c), 0x00bec2b0);
      m.w32(u32(E - 0x14), 0);
      m.w32(u32(E - 0x10), 0);
      m.w32(u32(E - 0x1c), 0x00bec284);
    } finally { done(); }
  });

  // 00615b30 MANAGER_MANAGER (a, msg; ret 8): at 00:00, on the first of a
  // week or of a month (by 00976110 and 00976090) something else
  def(0x00615b30, 2, 'u32', (R, t, a, msg) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 4), r);
    const o = m.u32(u32(t + 0x1c));
    if (o === 0) return r.eax;                                              // untested
    if (c.a(0x006e02b0, o) === 0) return r.eax;                             // untested
    if (u32(a) !== 0) return u32(a);
    c.A(0x009741b0, msg, u32(E + 4));
    if (m.u16(u32(E + 4)) !== 0) return r.eax;
    h('5b71');
    save(R, u32(E - 4), 'ebx', 'edi');
    c.esp = u32(E - 0xc);
    if ((c.A(0x00976110, DATE) & 0xffff) === 1) {
      h('5b83');
      r.edi = 0;
      if (m.i32(u32(t + 0xc)) > 0) r.ebx = 0;
      for (let i = 0; i < m.i32(u32(t + 0xc)); r.edi = ++i, r.ebx = i * 0x44) c.A(0x00426780, u32(m.u32(u32(t + 8)) + i * 0x44));
    }
    if ((c.A(0x00976090, DATE) & 0xffff) === 1 && m.i32(u32(t + 0xc)) > 0) {
      // each club's figures of what was thought of its buys (00423680)
      h('5bc6');
      r.ebx = r.edi = 0;
      for (let i = 0; i < m.i32(u32(t + 0xc)); r.ebx = ++i, r.edi = 0x44 * i) {
        const k = i8(c.a(0x00423680, u32(m.u32(u32(t + 8)) + 0x44 * i)));
        if (k < 1 || k > 4) continue;
        const club = () => m.u32(u32(m.u32(u32(t + 8)) + 0x44 * i));
        const boss = () => { const x = club() === 0 ? 0 : c.A(0x00755ab0, club()); return x === 0 ? 0 : vb(m, x, 4); };
        h('5be7:' + k);
        if (k === 1) { const x = boss(); c.A(0x006132d0, t, club(), x); }
        else if (k === 2) c.A(0x00613c60, t, club(), 1, 0, 1);
        else if (k === 3) { const x = boss(); c.A(0x00612c10, t, club(), x, 0); }
        else { const x = boss(); c.A(0x00614160, t, club(), x); }
      }
      return m.u32(u32(t + 0xc));                                           // 00615cc7
    }
    return r.eax;
  });

  // 005dfcb0 DISPUTE_MANAGER (a, msg; ret 8): at 00:00 its list (+8), empty
  def(0x005dfcb0, 2, 'u32', (R, t, a, msg) => {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(E + o), v);
    t = u32(t);
    const done = seh(R, E, 0x00a624f8);
    try {
      save(R, u32(E - 0x48), 'ebx', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, u32(E - 0x50), r);
      w(-0x44, t);
      const key = m.u8(0x00d0d30e);
      w(-0x3c, c.A(PART, null, key));
      w(-0x40, c.under([key], () => c.A(PART, null, m.u8(0x00d0d312))));
      c.A(0x0074b770, u32(E - 0x38));
      r.ebx = 0;
      w(-0x38, 0x00bede8c);
      w(-0x34, 0x00bede80);
      w(-0x18, 0);
      w(-0x14, 0);
      m.w8(u32(E - 0xe), 0);
      w(-4, 0);
      if (u32(a) !== 0) return r.eax;
      c.A(0x009741b0, msg, u32(E - 0x48));
      if (m.u16(u32(E - 0x48)) !== 0 || m.u32(u32(t + 8)) === 0) return r.eax;
      h('5dfd4d');
      c.A(PART, null, m.u8(0x00d0d309));
      const n = m.u32(u32(m.u32(u32(t + 8)) + 8));
      if (i32(n) > 0) no(0x005dfd6b);
      return n;
    } finally { done(); }
  });

  // 005d1870 (thiscall on the award manager; a date; ret 4): the awards due
  // that day (by the kind +0x4b of the competition's award; none was)
  def(0x005d1870, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp, VT = 0x00ab53bc;
    t = u32(t); date = u32(date);
    const done = seh(R, E, 0x00a617aa);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'ebp', 'esi');
      m.w32(u32(E - 0x38), t);
      m.w32(u32(E - 0x3c), 0);
      if (date === 0) return;                                               // untested
      m.w32(u32(E - 0x2c), VT);
      m.w16(u32(E - 0x26), 0x76c);
      m.w16(u32(E - 0x28), 0);
      m.w32(u32(E - 4), 0);
      m.w32(u32(E - 0x24), VT);
      m.w16(u32(E - 0x1e), 0x76c);
      m.w16(u32(E - 0x20), 0);
      m.w32(u32(E - 0x34), VT);
      m.w16(u32(E - 0x30), m.u16(0x00d54fa8));
      m.w16(u32(E - 0x2e), m.u16(0x00d54faa));
      m.w8(u32(E - 4), 2);
      m.w32(u32(E + 4), 0);
      if (m.i16(u32(t + 0x10)) <= 0) return;                                // untested
      saveReg(R, u32(E - 0x4c), 'edi');
      const r = regs(R, { ebx: t, ebp: date });
      const c = caller(R, u32(E - 0x4c), r);
      for (let i = 0; i16(i) < m.i16(u32(t + 0x10)); m.w32(u32(E + 4), ++i)) {
        const e = r.edi = c.X(u32(t + 8), 0x24, i);
        if (e === 0) continue;                                              // untested
        const a = r.esi = m.u32(u32(e + 4));
        if (a === 0) continue;                                              // untested
        const kind = m.i8(u32(a + 0x4b));
        const word = f => c.A(f, date) & 0xffff;
        const S = u32(E - 0x4c), give = x => { h('1b59'); c.X(e, 0x14, date, x); };
        if (kind === 1) {
          h('1929');
          if (word(0x00976090) === 2 && i32(c.A(0x00975770, date, u32(e + 0x10))) >= 7) give(0);
        } else if (kind === 2) {
          h('1963');
          if (word(0x00976110) === 1) {
            h('5d1974');
            if (i32(c.A(0x00975770, date, u32(e + 0x10))) >= 0x14 && i32(c.A(0x00975770, date, u32(e + 0x18))) <= 0xa) give(0);                                                    // untested
          }
        } else if (kind === 5) {
          h('19b1');
          if (m.u16(u32(date + 4)) === 0 && i32(c.A(0x00975770, date, u32(S + 0x18))) >= 0x64) give(u32(t + 0x18));   // untested
        } else if (kind === 3) {
          h('19ea');
          if (c.a(0x00401200, date, u32(e + 0x18)) !== 0) give(u32(t + 0x2c));                                          // untested
        } else if (kind === 4) {
          h('1a1a');
          if (c.a(0x00401200, date, u32(e + 0x18)) !== 0) {
            // at the season's end; a day later while its competition goes on
            h('1a2d');                                                      // untested
            const q = r.esi = m.u32(u32(a + 0x38)), D = r.ebx = u32(e + 0x18);
            if (q !== 0 && c.x(q, 0x1c, 1) !== 0 && m.u32(u32(e + 4)) !== 0 && m.u32(u32(m.u32(u32(e + 4)) + 0x38)) !== 0) {
              if (c.x(m.u32(u32(m.u32(u32(e + 4)) + 0x38)), 0xe4, 1, 0, NONE, 1) !== 0) give(0);
              else {
                h('1a82');
                const y = c.A(0x009761a0, D, 1);
                m.w16(u32(D + 6), m.u16(u32(y + 6))); m.w16(u32(D + 4), m.u16(u32(y + 4)));
              }
            }
            r.ebx = t;
          }
        } else if (kind === 6) {
          h('1ab4');                                                        // untested
          const at0 = o => u32(S + o), f = v => m.w32(at0(0x10), v), g = () => m.u32(at0(0x10));
          const of = (o, bit, state, w, fn) => { const y = c.A(0x005d1340, e, at0(o)); w(at0(0x48), state); f(g() | bit); return c.A(fn, y); };
          const month = of(0x38, 1, 3, (p, v) => m.w8(p, v), 0x00976110) & 0xffff;
          let due = word(0x00976110) === month;
          if (due) {
            const day = of(0x30, 2, 4, (p, v) => m.w32(p, v), 0x00976160) & 0xff;
            due = c.a(0x00976160, date) === day;
          }
          if ((g() & 2) !== 0) { f(g() & ~2); m.w32(at0(0x30), VT); }
          m.w32(at0(0x48), 2);
          if ((g() & 1) !== 0) { f(g() & ~1); m.w32(at0(0x38), VT); }
          if (due) give(0);
        }
      }
    } finally { done(); }
  });
  // 005d13a0 (the same): on the days +0x3c and +0x28 something else
  def(0x005d13a0, 1, 'u8', (R, t, date) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    if (u32(date) === 0) return 0;                                          // untested
    const d = m.u16(u32(date + 4)), c = caller(R, u32(E - 8), regs(R, { esi: u32(t), edi: u32(date) }));
    if (m.u16(u32(t + 0x3c)) === d) { h('13bd'); c.X(u32(t + 0x2c), 0x18, 1, 1); }   // untested
    if (m.u16(u32(t + 0x28)) === d) { h('13d4'); c.X(u32(t + 0x18), 0x18, 1, 1); }   // untested
    return lo(m.u16(u32(t + 0x28)), 1);
  });

  // 005d70a0 (thiscall on the absence manager): its three lists, all empty
  def(0x005d70a0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 0xc), 'esi');
    m.w32(u32(E - 8), t);
    const r = regs(R, { esi: t });
    const c = caller(R, u32(E - 0xc), r);
    if (c.A(PART, null, m.u8(0x00d0d30e)) === 0) return;                    // untested
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'edi');
    for (const [o, stop] of [[0xc, 0x005d70dd], [0x10, 0x005d72e8], [0x14, 0x005d75a0]]) {
      const l = m.u32(u32(t + o));
      if (l !== 0 && m.u16(u32(l + 8)) !== 0) no(stop);
    }
  });

  // 005ea500 (thiscall on the fine manager): its two lists, both empty
  def(0x005ea500, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a62d20);
    try {
      save(R, u32(E - 0x7c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, u32(E - 0x8c), r);
      m.w32(u32(E - 0x74), t);
      c.A(0x004b3380, u32(E - 0x70));
      r.ebx = 0x00beee58;
      m.w32(u32(E - 0x70), 0x00beee64);
      m.w32(u32(E - 0x6c), r.ebx);
      r.ebp = 0;
      m.w32(u32(E - 4), 0);
      m.w32(u32(E - 0x78), c.A(PART, null, m.u8(0x00d0d30e)));
      r.esi = 0;
      if (m.i16(u32(m.u32(u32(t + 0xc)) + 8)) > 0) no(0x005ea567);
      if (m.i16(u32(m.u32(u32(t + 0x10)) + 8)) > 0) no(0x005ea5d3);
      m.w32(u32(E - 0x70), 0x00beee64);
      m.w32(u32(E - 0x6c), 0x00beee58);
      m.w32(u32(E - 4), 3);
      c.A(0x0042df30, u32(E - 0x50));
    } finally { done(); }
  });

  // 004041f0 (a list of words; an index (byte); ret 4)
  def(0x004041f0, 1, 'u32', (R, t, i) => {
    const m = R.m;
    i = i8(i);
    if (i < 0 || i >= m.i8(u32(t + 8))) no(0x0040420a);
    return lo16(u32(i), m.u16(u32(m.u32(u32(t + 4)) + 2 * i)));
  });
  // 0066ec60 (thiscall on the scout manager; a date; ret 4): is that one of
  // the days of the list +0x4c
  def(0x0066ec60, 1, 'u8', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebp');
    if (date === 0) return 0;                                               // untested
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: t, ebx: lo(regs(R).ebx, 0), edi: u32(t + 0x4c) });
    const c = caller(R, u32(E - 0x14), r);
    let i = 0;
    m.w8(u32(E - 4), 0);
    while (i < m.i8(u32(t + 0x54))) {
      const d = m.u16(u32(date + 4));
      r.esi = lo16(r.esi, d);
      if ((c.X(u32(t + 0x4c), 0x24, m.u32(u32(E - 4))) & 0xffff) === d) { h('66ecc0'); return 1; }
      m.w8(u32(E - 4), ++i);
      r.ebx = lo(r.ebx, i);
    }
    return no8(r.eax);
  });

  // 0066dd50 (a scout's report on a man; ret 4): whether it is of no more use:
  // the man in the scout's own club, or a year old and not asked for any more
  def(0x0066dd50, 1, 'u8', (R, t, e) => {                                    // untested
    const m = R.m, E = R.sp, OWN = 0x90;
    e = u32(e);
    save(R, E, 'esi');
    const r = regs(R, { esi: e }), c = caller(R, u32(E - 4), r), man = () => m.u32(u32(e + 4));
    if (man() !== 0 && c.X(man(), OWN) !== 0) {
      const edi = regs(R).edi;
      save(R, u32(E - 4), 'edi');
      const c2 = caller(R, u32(E - 8), r);
      r.edi = m.u32(u32(c2.X(man(), OWN) + 0x1c));
      if (c2.A(0x00722d10, m.u32(u32(e + 8))) === r.edi) return lo(r.eax, 1);
      r.edi = edi;
    }
    if (i32(c.A(0x00975ee0, DATE, u32(e + 0x3c))) < 0x16d) return no8(r.eax);
    const x = c.A(0x0076f250, c.under([0, 0], () => c.A(0x00722090, man())), 0, 0);
    if (x !== 0 && c.A(0x00789f70, x, m.u32(u32(e + 8))) !== 0) return no8(r.eax);
    return lo(r.eax, 1);
  });
  // 0066ecd0 SCOUT_MANAGER: the reports of no more use (+0x2c, number +0x34)
  // taken out, and the searches (+0x1c, number +0x24, a word) of nobody or a
  // year old (+0x1c)
  def(0x0066ecd0, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6acc8);
    try {
      save(R, u32(E - 0x14), 'ebx', 'esi', 'edi');
      const now = u32(E - 0x14), r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x20), r);
      m.w32(now, DATE_VT); m.w16(u32(now + 4), m.u16(u32(DATE + 4))); m.w16(u32(now + 6), m.u16(u32(DATE + 6)));
      r.edi = u32(m.u32(u32(t + 0x34)) - 1);
      m.w32(u32(E - 4), 0);
      const L = u32(t + 0x2c), Q = u32(t + 0x1c);
      if (i32(r.edi) >= 0) r.esi = L;
      for (; i32(r.edi) >= 0; r.edi = u32(r.edi - 1)) {
        const e = c.X(L, 0x24, r.edi);
        if (e === 0) continue;
        if (m.u32(u32(e + 4)) === 0 || m.u32(u32(e + 8)) === 0 || c.a(0x0066dd50, t, e) !== 0) { h('66ed54'); c.X(L, 0x10, r.edi, 1, 1); }
      }
      r.edi = lo16(m.u16(u32(t + 0x24)), m.u16(u32(t + 0x24)) - 1);
      if (i16(r.edi) >= 0) r.esi = Q;
      for (; i16(r.edi) >= 0; r.edi = lo16(r.edi, r.edi - 1)) {
        const e = c.X(Q, 0x24, r.edi);
        if (e === 0) continue;
        if (m.u32(u32(e + 4)) === 0 || i32(c.A(0x00975ee0, now, u32(e + 0x1c))) >= 0x16d) { h('66ed86'); c.X(Q, 0x10, r.edi, 1, 1); }
      }
      return r.eax;
    } finally { done(); }
  });

  // 004c46b0 (a report, 0x84 bytes): made empty
  def(0x004c46b0, 0, 'u32', (R, t) => {
    const m = R.m, d = (o, v) => m.w32(u32(t + o), v), w = (o, v) => m.w16(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    d(0, 0x00af2e64);
    d(0x1c, 0x00ab5410); w(0x20, 0);
    d(0x3c, 0x00ab53bc); w(0x40, 0); w(0x42, 0x76c);
    d(0x44, 0x00af2e54); w(0x4e, 0x76c); d(0x48, 0x00ab53bc); w(0x4c, 0);
    d(0x54, 0x00ae0f88); d(0x58, 0x00ae0f78);
    for (const o of [0x60, 0x64, 0x68, 0x74, 0x70, 0x18, 4, 0x38, 0x30, 0x34, 0x2c, 8, 0xc]) d(o, 0);
    d(0x5c, NONE); d(0x50, NONE);
    b(0x26, 0); b(0x25, 0xff); w(0x28, 0); b(0x80, 0);
    return u32(t);
  });

  // 00673000 (thiscall on the scout manager; a date; ret 4): the reports
  // due (none waits)
  def(0x00673000, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp, VT = 0x00ab53bc, LT = 0x00ab534c;
    t = u32(t);
    const done = seh(R, E, 0x00a6aca7);
    const w = (o, v) => m.w32(u32(E + o), v);
    try {
      save(R, u32(E - 0x18c), 'ebx', 'edi');
      const r = regs(R, { ebx: t, edi: 0 });
      const c = caller(R, u32(E - 0x194), r);
      w(-0x168, t);
      if (u32(date) === 0) return;                                          // untested
      w(-0x184, 0x00acedd0);
      w(-0x180, 0);
      m.w16(u32(E - 0x17c), 0);
      w(-4, 0);
      c.A(0x007925b0, u32(E - 0x154));
      w(-0x164, VT);
      m.w16(u32(E - 0x15e), 0x76c);
      m.w16(u32(E - 0x160), 0);
      m.w8(u32(E - 4), 2);
      const p = c.A(PART, null, m.u8(0x00d0d30c));
      const q = p !== 0 ? m.u32(u32(p + 8)) : 0;
      w(-0x170, q !== 0 ? c.A(0x007ce5c0, q) : 0);
      save(R, u32(E - 0x194), 'ebp', 'esi');
      c.esp = u32(E - 0x19c);
      w(-0x15c, c.A(PART, null, m.u8(0x00d0d30e)));
      c.A(0x004b3380, u32(E - 0xf4));
      w(-0xf4, 0x00bfade4);
      w(-0xf0, 0x00bfadd8);
      c.A(0x004c46b0, u32(E - 0x94));
      m.w8(u32(E - 4), 3);
      w(-0x188, 0);
      if (m.i16(u32(t + 0x44)) > 0) no(0x006730ff);
      if (m.u32(u32(t + 0x40)) !== 0) no(0x00673655);
      r.esi = LT; r.edi = VT;
      w(-0xf4, 0x00bfade4);
      w(-0xf0, 0x00bfadd8);
      w(-0x3c, LT); w(-0x4c, VT); w(-0x50, LT); w(-0x58, VT); w(-0x94, LT);
      m.w8(u32(E - 4), 4);
      c.A(0x0042df30, u32(E - 0xd4));
      w(-0xf4, LT); w(-0x11c, LT); w(-0x130, LT);
      w(-0xe8, VT); w(-0xf0, 0x00ab5e84);
      w(-0x164, VT); w(-0x12c, VT); w(-0x138, VT); w(-0x150, VT);
      w(-0x184, 0x00acedd0);
      if (m.u32(u32(E - 0x180)) !== 0) no(0x00673710);
    } finally { done(); }
  });

  // 006764b0 (thiscall on a scout's assignment; the manager's +0x2c; ret
  // 4): one with nothing asked for finds nothing
  def(0x006764b0, 1, 'u8', (R, t) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o));
    const done = seh(R, E, 0x00a6b078);
    save(R, u32(E - 0x164), 'ebx', 'esi');
    try {
      const x = d(0x44);
      if (x === 0 || m.u8(u32(t + 5)) !== 3) return no8(x);
      if (d(0x30) !== 0 || d(0x38) !== 0 || d(0x3c) !== 0 || m.u8(u32(t + 0x40)) !== 0 || m.u8(u32(t + 0x41)) !== 0 || d(0x34) !== 0) no(0x0067650d);
      return no8(x);
    } finally { done(); }
  });
  // 00676e40 (thiscall on the scout manager; a date; ret 4): every
  // assignment of every manager that is not over (+0xe2, the year)
  def(0x00676e40, 1, 'none', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); date = u32(date);
    saveReg(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 8), t);
    if (date === 0) return;                                                 // untested
    saveReg(R, u32(E - 0x14), 'ebp');
    const r = regs(R, { esi: date });
    const c = caller(R, u32(E - 0x14), r);
    const o = r.ebp = c.A(PART, null, m.u8(0x00d0d30d));
    m.w32(u32(E - 4), o);
    if (o === 0) return;                                                    // untested
    m.w32(u32(E + 4), 0);
    if (m.i16(u32(o + 0x10)) <= 0) return;                                  // untested
    save(R, u32(E - 0x14), 'ebx', 'edi');
    c.esp = u32(E - 0x1c);
    for (let i = 0; i16(i) < m.i16(u32(o + 0x10)); m.w32(u32(E + 4), ++i)) {
      r.ebp = o;
      const x = r.edi = c.X(u32(o + 8), 0x24, i);
      let k = 0;
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(E - 0xc), 0);
      if (m.i8(u32(x + 0x78)) > 0) r.ebp = u32(x + 0x70);
      while (k < m.i8(u32(x + 0x78))) {
        const e = c.X(u32(x + 0x70), 0x24, m.u32(u32(E - 0xc)));
        if (e !== 0) {
          if (m.u16(u32(e + 0xe2)) >= m.u16(u32(date + 6))) no(0x00676ed1);
          c.A(0x006764b0, e, u32(t + 0x2c));
        }
        m.w8(u32(E - 0xc), ++k);
        r.ebx = lo(r.ebx, k);
      }
    }
  });

  // ---- a match in the award lists --------------------------------------------

  // 008c3d00 (a player of a match): the person of his number, or 0
  def(0x008c3d00, 0, 'u32', (R, t) => {
    const m = R.m, id = m.u32(u32(t + 4));
    const c = caller(R, R.sp, regs(R, {}));
    return i32(id) <= -1 ? 0 : person(c, m, id);
  });
  // 0074be30 (an award): is it one of a nation (+0x30) alone
  def(0x0074be30, 0, 'u8', (R, t) => {
    const m = R.m, k = m.i8(u32(t + 0x4c));
    if (k > 0 && (k <= 4 || k === 6)) return 0;
    return m.u32(u32(t + 0x38)) === 0 && m.u32(u32(t + 0x34)) === 0 && m.u32(u32(t + 0x30)) !== 0 ? 1 : 0;
  });
  // 007b1d30 (a fixture): its number of the season, taken from the
  // competition when it is -2
  def(0x007b1d30, 0, 'u16', (R, t) => {
    const m = R.m;
    if (m.i16(u32(t + 0x60)) === -2) { h('1d37'); m.w16(u32(t + 0x60), m.u16(u32(m.u32(u32(t + 4)) + 0xd2))); }   // untested
    return lo16(eaxIn(R), m.u16(u32(t + 0x60)));
  });

  // 00401da0 (cdecl; two places of such a list): the higher total (+0x18)
  // first
  def(0x00401da0, 2, 'u32', (R, _, a, b) => {                               // untested
    const m = R.m, v = p => m.i16(u32(m.u32(u32(p)) + 0x18));
    return u32(v(b) - v(a));
  });

  // 00404d40 (thiscall on an award's list; the match, the side, the place,
  // the fixture, the award; ret 0x14): the player's points and ratings
  // added to his entry, made when he has none
  def(0x00404d40, 5, 'u8', (R, t, match, side, place, fix, award) => {
    const m = R.m, E = R.sp;
    t = u32(t); match = u32(match); fix = u32(fix); award = u32(award);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    m.w8(u32(E - 1), 0);
    side = i8(side); place = i8(place);
    if (fix === 0 || place < 0 || side < 0 || place >= 0x17 || side >= 2) return 0;   // untested
    save(R, u32(E - 0xc), 'ebp', 'edi');
    const pl = u32(match + side * 0x688 + (place << 6) + 0x668);
    const r = regs(R, { ebx: t, esi: fix, edi: pl });
    const c = caller(R, u32(E - 0x14), r);
    const who = r.ebp = c.A(0x008c3d00, pl);
    m.w32(u32(E + 0xc), who);
    if (who === 0) return 0;                                                // untested
    if (m.u32(u32(fix + 4)) === 0 && (c.A(0x007b1d30, fix) & 0xffff) === 0xffff && m.u8(u32(fix + 0x50)) === 0x13) m.w8(u32(E - 1), 1);
    const own = m.u8(u32(E - 1)) !== 0;
    if (award !== 0 && c.A(0x007220f0, who) !== 0 && ![4, 0x1e, 5].includes(m.u8(u32(award + 0x4a)))) {
      h('4deb');
      r.esi = award;
      if (c.a(0x0074be30, award) !== 0) {
        h('4df8');                                                          // untested
        if (i16(c.X(c.A(0x007220f0, who), 0x10)) < 0x1482) return 1;
      } else if (c.a(0x00401320, award) !== 0) {
        h('4e21');                                                          // untested
        if (i16(c.X(c.A(0x007220f0, who), 0xc)) < 0x1482) return 1;
      }
    }
    r.esi = 0;
    let e = 0;
    for (let i = 0; i16(i) < m.i16(u32(t + 8)); i++) {
      r.esi = i; r.ebp = who;
      if (m.u32(u32(c.X(t, 0x24, i) + 4)) === 0) continue;                  // untested
      const p = r.ebp = m.u32(u32(c.X(t, 0x24, i) + 4));
      const id = c.X(who, 8);
      m.w32(u32(E + 8), id);
      if (c.X(p, 8) === id) { e = r.esi = c.X(t, 0x24, i); break; }
    }
    if (e === 0) {
      r.ebp = who;
      // some awards take a new man only if he did what they are for
      const for_ = award !== 0 ? m.u8(u32(award + 0x4a)) : 0;
      if (for_ === 5) { h('4eaa'); if (m.u32(u32(who + 8)) !== m.u32(u32(match + 0xd0))) return 1; }
      else if (for_ === 4) { h('4ec1'); if (m.u8(u32(pl + 0xe)) < 1) return 1; }
      else if (for_ === 0x1e) { h('4ecf'); if (m.u8(u32(pl + 0x14)) < 1) return 1; }
      h('4ed9');
      if (m.i16(u32(t + 8)) >= 0x2710) {                                    // untested
        h('4ee4');
        const l = m.u32(u32(t + 4));
        if (l !== 0) c.A(0x00a4010e, null, l, m.i16(u32(t + 8)), 4, 0x00401da0);
        c.X(t, 0x14, 0x1b58, (m.u16(u32(t + 8)) - 1) & 0xffff, 1);
      }
      e = c.A(NEW, null, 0x30);
      if (e !== 0) e = c.A(0x00402dc0, e);
      if (e === 0) return 0;                                                // untested
      r.esi = e;
      c.A(0x00401b60, e, who, award);
      c.X(t, 4, e);
    }
    // his club's standing against the average
    m.w8(u32(E + 0xc), 0);
    const club = m.u32(u32(e + 8));
    if (own && award === 0 && club !== 0) {
      const n = m.i16(u32(club + 0x48)), q = div(n, 500);
      const v = i8(div(Math.imul(q, q), 20) + div(n - 5000, 1700));
      r.ebx = u32(n);
      m.w8(u32(E + 0xc), v < 1 ? 1 : v > 0x14 ? 0x14 : v);
    } else {
      // the competition's reputation counts too, or the nation's
      const cmp = m.u32(u32(fix + 4)), W = (p, o) => m.i16(u32(p + o));
      let v = null;
      if (cmp !== 0 && club !== 0 && c.a(0x007b1b30, fix) === 0) {
        h('4fcd');
        const n = W(club, 0x48);
        r.ebx = u32(n - 5000);
        v = div(Math.imul(div(n, 500), W(cmp, 0x60)), 20) + div(n - 5000, 1700);
      } else if (c.a(0x007b1b30, fix) !== 0 && c.X(m.u32(u32(e + 4)), 0x60) !== 0) {
        h('502d');
        const k = W(cmp, 0x60);
        r.ebx = lo16(r.ebx, k);
        const n = W(c.X(m.u32(u32(e + 4)), 0x60), 0xbc);
        r.ebp = lo16(r.ebp, n);
        const land = c.X(m.u32(u32(e + 4)), 0x60);
        m.w32(u32(E + 0xc), land);
        v = div(Math.imul(div(n, 500), k), 20) + div(W(land, 0xbc) - 5000, 1700);
      }
      if (v !== null) { v = i8(v); if (v < 1) h('50a9'); m.w8(u32(E + 0xc), v < 1 ? 1 : v > 0x14 ? 0x14 : v); }
    }
    const comp = c.A(0x007af630, fix);
    r.ebx = lo(r.ebx, 0);
    r.ebp = comp;
    m.w8(u32(E + 0x10), 0);
    m.w8(u32(E + 8), 0);
    m.w8(u32(E + 4), 0);
    const p = m.u32(u32(e + 4));
    if (p !== 0 && c.A(0x00722050, p) !== 0 && c.x(c.A(0x00722050, m.u32(u32(e + 4))), 0x84) === 0x14) { h('50fe'); m.w8(u32(E + 4), 1); }
    const x = Math.imul(m.u8(u32(pl + 0x22)), m.i8(u32(E + 0xc)));
    // by the kind of competition: the shares of his mark (+0x16, +0x14)
    const sort = comp !== 0 ? m.u8(u32(comp + 0x2d)) : 0, minor = comp !== 0 && sort <= 1;
    let part = 0, more = 0, count = own;
    if (comp === 0) { if (own) { m.w8(u32(E + 0x10), m.u8(u32(pl + 0x22))); part = i8(div(x, 20)); more = i8(div(x, 40)); } }
    else if (minor) { h('5116'); part = more = i8(div(x, 20)); }
    else if (c.a(0x007a6120, comp) !== 0) { h('5152'); part = i8(div(x, 20)); more = i8(div(x, 40)); m.w8(u32(E + 8), more); }
    else { h('51fc'); m.w8(u32(E + 0x10), m.u8(u32(pl + 0x22))); part = i8(div(x, 60)); more = i8(div(x, 80)); m.w8(u32(E + 8), more); }   // untested
    const P = o => m.u8(u32(pl + o)), add = (o, v) => m.w16(u32(e + o), m.u16(u32(e + o)) + v);
    add(0x18, P(0x22));
    add(0x12, m.i8(u32(E + 0x10)));
    add(0x1a, 1);
    add(0x16, more);
    add(0x14, part);
    add(0x1c, P(0xe));
    add(0x1e, P(0x14));
    add(0x20, P(0x19) + 2 * P(0x1a));
    m.w32(u32(e + 0xc), award);
    if (comp !== 0) count = !minor && c.a(0x007a6120, comp) === 0;
    if (count) w64(m, u32(e + 0x28), f64(m, u32(e + 0x28)) + f64(m, 0x00ab62b8));
    return 1;
  });
  // 004052a0 (thiscall on an award's list; the match, the award; ret 8):
  // everybody who played long enough
  def(0x004052a0, 2, 'u8', (R, t, match, award) => {
    const m = R.m, E = R.sp;
    t = u32(t); match = u32(match); award = u32(award);
    saveReg(R, u32(E - 0x14), 'edi');
    m.w32(u32(E - 4), t);
    if (match === 0) return 0;                                              // untested
    save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi');
    const fix = u32(match + 4), b = (o, v) => m.w8(u32(E + o), v), SIDE = u32(E - 0xc);
    const comp = m.u32(u32(fix + 4));
    const r = regs(R, { edi: match, esi: comp });
    const c = caller(R, u32(E - 0x20), r);
    if (comp !== 0) {
      b(-0xc, m.u8(u32(fix + 0x49))); b(-8, m.u8(u32(fix + 0x48)));
      b(-0xf, c.a(0x007b9cd0, comp, m.u32(u32(E - 8)), m.u32(u32(E - 0xc))));
    } else b(-0xf, 1);
    const sort = comp !== 0 ? m.u8(u32(comp + 0x8d)) : 0;
    b(-0xe, sort >= 2 && sort <= 5 ? 1 : 0);
    r.ebp = award;
    b(-0xd, 0);
    if (comp !== 0 && award !== 0 && m.u32(u32(award + 0x38)) !== 0 && c.x(m.u32(u32(award + 0x38)), 0x20) !== 0) {
      // the award's competition is one of several: is the match in one of them
      h('5339');
      const all = m.u32(u32(award + 0x38)), n = m.i8(u32(all + 0x124)), l = u32(all + 0x11c);
      r.ebx = lo(r.ebx, n);
      b(-0xc, 0);
      if (n > 0) r.edi = l;
      for (let i = 0; i < n; b(-0xc, ++i)) {
        const one = c.X(l, 0x24, m.u32(SIDE));
        if (one === 0) continue;
        const id = r.ebp = c.X(one, 8), its = c.X(comp, 8);
        r.ebp = award;
        if (id === its) { h('5389'); b(-0xd, 1); break; }
      }
      r.edi = match;
    }
    b(8, 0);
    let a = u32(match + 0x5a0);
    m.w32(SIDE, a);
    for (let s = 0; s < 2; s++, b(8, s), a = u32(a + 0x688), m.w32(SIDE, a)) {
      b(4, 0);
      for (let i = 0; i < m.i8(u32(a + 8)); b(4, ++i)) {
        const pl = u32(a + 0xc8 + (i << 6)), P = o => m.i8(u32(pl + o));
        r.ebx = lo(r.ebx, i);
        if (i < 0xb) {
          const off = P(0x1d);
          if (off !== 0 && off < 0x28 && P(0xe) === 0) { h('5401'); continue; }
        } else {
          const on = P(0x1f);
          if (on === 0) continue;
          r.esi = u32(0x5a - on);
          if (0x5a - on < 0x1e && P(0xe) === 0) { h('5401b'); continue; }
        }
        const p = r.esi = c.A(0x008c3d00, pl);
        if (p === 0 || c.A(0x00722050, p) === 0) continue;
        if (award !== 0) {
          h('5422');
          const of = o => m.u32(u32(award + o));
          if (of(0x34) !== 0 && of(0x38) !== 0 && m.u8(u32(E - 0xf)) === 0) { h('543d'); if (m.u8(u32(E - 0xe)) === 0) continue; }
          if (![4, 0x1e].includes(m.u8(u32(award + 0x4a))) && c.a(0x0074c6d0, award, p, 1) === 0) { h('5459'); if (m.u8(u32(E - 0xd)) === 0) continue; }
        }
        c.A(0x00404d40, t, match, m.u32(u32(E + 8)), m.u32(u32(E + 4)), fix, award);
      }
    }
    return 1;
  });
  // 004093c0 (an award's vf +0x10; the match, the fixture; ret 8): one of
  // kind 4 has a list of its own (+0x20)
  def(0x004093c0, 2, 'u8', (R, t, match, fix) => {
    const m = R.m, E = R.sp, a = m.u32(u32(t + 4));
    if (m.u8(u32(a + 0x4b)) !== 4) return no8(a);
    h('93c9');                                                              // untested
    m.w32(u32(E + 8), a);
    return caller(R, u32(E + 0xc), regs(R, {})).A(0x004052a0, u32(t + 0x20), match, a);
  });
  // 005d1de0 (thiscall on the award manager; a match; ret 4): the match in
  // every award that takes it and in the two lists of its own
  def(0x005d1de0, 1, 'u8', (R, t, match) => {
    const m = R.m, E = R.sp;
    t = u32(t); match = u32(match);
    save(R, u32(E - 0x10), 'ebp', 'esi', 'edi');
    m.w32(u32(E - 4), t);
    m.w32(u32(E - 0xc), 0);
    m.w32(u32(E - 0x10), 0);
    if (match === 0) no(0x005d1dfe);
    if (m.u8(0x00d54fb0) === 0) return 0;                                   // untested
    const fix = u32(match + 4);
    if (m.u8(u32(fix + 0x4f)) <= 1) { h('1fcf'); return 1; }
    saveReg(R, u32(E - 0x20), 'ebx');
    const comp = m.u32(u32(fix + 4));
    const r = regs(R, { ebx: comp, ebp: 0, esi: t, edi: match });
    const c = caller(R, u32(E - 0x20), r);
    const LAND = 0x0074be30, U = (p, o) => m.u32(u32(p + o));
    let over = 0;
    if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) {
      m.w32(u32(E - 0xc), comp);
      over = c.X(comp, 0x100);
      m.w32(u32(E - 0x10), over);
      if (c.x(comp, 0x58) !== 0) { h('1fce'); return 1; }
    }
    m.w32(u32(E - 8), 0);
    for (let i = 0; i16(i) < m.i16(u32(t + 0x10)); m.w32(u32(E - 8), ++i)) {
      r.esi = t;
      const e = r.esi = c.X(u32(t + 8), 0x24, i);
      if (e === 0) continue;                                                // untested
      const a = m.u32(u32(e + 4));
      if (a === 0) continue;                                                // untested
      r.ebp = over;
      // a club competition's own award, or one of its division's
      let hit;
      if (over !== 0) {
        hit = c.a(0x007a6120, over) !== 0 && c.a(LAND, a) !== 0 && U(a, 0x30) === U(comp, 0x48) && c.a(LAND, a) !== 0;
        if (hit) h('1f0f');
      } else {
        if (c.a(LAND, a) === 0) continue;
        hit = c.a(LAND, a) !== 0;
      }
      if (!hit) {
        if (comp === 0) continue;                                           // untested
        r.ebp = U(comp, 0x4c);
        if (r.ebp !== 0) { h('1f30'); r.edi = a; if (c.a(0x00401300, a) !== 0) no(0x005d1f3e); r.edi = match; }
        const of = U(a, 0x38);
        if (!(of !== 0 && comp === of)) continue;
        h('1f7f');
      }
      c.X(e, 0x10, match, fix);
    }
    r.esi = t;
    c.A(0x004052a0, u32(t + 0x2c), match, 0);
    c.A(0x004052a0, u32(t + 0x18), match, 0);
    return 1;
  });

  // ---- a match in the persons' records ---------------------------------------

  // 007c8680 (a record's 0x1c words from +4; which, how many; ret 8)
  def(0x007c8680, 2, 'u8', (R, t, k, v) => {
    const m = R.m;
    k = i8(k);
    if (k < 0 || k >= 0x1c) return 0;                                       // untested
    const a = u32(t + 2 * k + 4);
    m.w16(a, m.u16(a) + v);
    return lo(a, 1);
  });
  // 007ca3e0 (a person's season; a figure, which competitions, how many;
  // ret 0xc): the same in the record of those, made when there is none
  def(0x007ca3e0, 3, 'none', (R, t, k, which, v) => {
    const m = R.m, E = R.sp, w = i8(which);
    if (w < 0 || w >= 6) return;                                            // untested
    saveReg(R, u32(E - 4), 'ebx');
    if (i8(k) < 0 || i8(k) >= 0x1c) return;                                 // untested
    saveReg(R, u32(E - 8), 'esi');
    const slot = u32(t + 4 * w + 0xc);
    const c = caller(R, u32(E - 8), regs(R, { ebx: u32(k), esi: slot }));
    if (m.u32(slot) === 0) {
      h('a407');
      const x = c.A(NEW, null, 0x3c);
      if (x === 0) no(0x007ca430);
      m.w32(slot, c.A(0x007c9740, x));
    }
    c.A(0x007c8680, m.u32(slot), k, v);
  });
  // 007cb000 (a fixture; ret 4): which record a match goes to
  def(0x007cb000, 1, 'u8', (R, t, fix) => {
    const m = R.m, E = R.sp;
    fix = u32(fix);
    saveReg(R, u32(E - 4), 'esi');
    if (fix === 0) return 0;                                                // untested
    save(R, u32(E - 4), 'ebx', 'edi');
    const r = regs(R, { esi: fix });
    const c = caller(R, u32(E - 0xc), r);
    const a = c.A(0x0074d2e0, m.u32(u32(fix + 0x10)));
    r.edi = a;
    const b = r.ebx = c.A(0x0074d2e0, m.u32(u32(fix + 0x18)));
    if (a !== 0 && b !== 0 && (c.a(0x00754430, a) !== 0 || c.a(0x00754430, b) !== 0 || c.x(a, 0x1c) !== 0 || c.x(b, 0x1c) !== 0)) {
      h('b059');                                                            // untested
      return lo(r.eax, 0xff);
    }
    if (c.a(0x007b1b30, fix) !== 0) { h('b0cc'); return lo(r.eax, 4); }     // untested
    const comp = m.u32(u32(fix + 4));
    if (comp !== 0) {
      h('b073');
      if (c.x(comp, 0x40) !== 0) return lo(r.eax, 3);                       // untested
      if (c.x(comp, 0x30) !== 0) return lo(r.eax, 1);                       // untested
      return c.x(comp, 0x34) !== 0 ? 2 : 0;
    }
    const k = m.u8(u32(fix + 0x4f));
    return k > 0xa ? 1 : [0, 0, 1, 2, 1, 2, 3, 3, 4, 4, 4][k];
  });

  // 005268c0 (a sorted list; an entry, the comparison; ret 8): where it goes
  def(0x005268c0, 2, 'u8', (R, t, x, cmp) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    let a = 0, z = i8(m.u8(u32(t + 8)) - 1);
    m.w8(u32(E - 2), 0);
    m.w8(u32(E - 1), z);
    if (z < 0) return lo(eaxIn(R), 0);
    h('68d6');                                                              // untested
    const r = regs(R, { esi: t, edi: u32(cmp) });
    const c = caller(R, u32(E - 0x10), r);
    do {
      const mid = i8(div(a + z, 2));
      r.ebx = u32(mid);
      const v = i32(c.A(cmp, null, u32(m.u32(u32(t + 4)) + 4 * mid), u32(E + 4)));
      if (v === 0) return a > z ? a : mid;
      if (v < 0) m.w8(u32(E - 2), a = i8(mid + 1)); else m.w8(u32(E - 1), z = i8(mid - 1));
    } while (a <= z);
    return a & 0xff;
  });
  // 009c9670 (a list of pointers, its number a byte at +8; a value, its
  // place; ret 8): put in, the later ones moved up by one
  def(0x009c9670, 2, 'none', (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i8(i);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const old = m.u32(u32(t + 4)), size = u32(i8(m.u8(u32(t + 8)) + 1) << 2);
    const c = caller(R, u32(E - 0x10), regs(R, { ebx: old, esi: size, edi: t }));
    // (the CRT's realloc, through the import at 00ab51d8)
    const p = c.under([old, size], () => u32(R.realloc(old, size)));
    if (p === 0 && size !== 0) no(0x009c9699);
    const n = m.i8(u32(t + 8));
    m.w32(u32(t + 4), p);
    for (let k = n; k > i; k--) { h('96bc'); m.w32(u32(p + 4 * k), m.u32(u32(p + 4 * k - 4))); }   // untested
    m.w32(u32(p + 4 * i), v);
    m.w8(u32(t + 8), n + 1);
  });
  // 007826b0 (a person's career at clubs; a club, make; ret 8): the entry of
  // that club, or a new one
  def(0x007826b0, 2, 'u32', (R, t, club, make) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: 0, ebp: club, esi: t });
    const c = caller(R, u32(E - 0x10), r);
    m.w8(u32(E - 4), 0);
    for (let i = 0; i < m.i8(u32(t + 8)); m.w8(u32(E - 4), ++i)) {
      const x = c.X(t, 0x24, m.u32(u32(E - 4)));
      if (m.u32(u32(x + 0x10)) === club) { h('2737'); return x; }
    }
    if ((make & 0xff) === 0) return 0;                                      // untested
    h('26ed');
    saveReg(R, u32(E - 0x14), 'edi');
    c.esp = u32(E - 0x14);
    const x = r.edi = c.A(NEW, null, 0x14);
    if (x === 0) return 0;                                                  // untested
    m.w32(u32(x + 4), 0);
    m.w8(u32(x + 8), 0);
    m.w8(u32(x + 0xc), 0);
    m.w32(x, 0x00af3814);
    m.w32(u32(x + 0x10), club);
    m.w8(u32(E + 8), c.A(0x005268c0, t, x, 0x00782590));
    c.X(t, 8, x, m.u32(u32(E + 8)));
    return x;
  });
  // 00782290 (one match of it): destroyed
  def(0x00782290, 0, 'none', (R, t) => {                                    // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a77198);
    saveReg(R, u32(E - 0x14), 'esi');
    m.w32(u32(E - 0x10), t);
    m.w32(u32(E - 4), 0);
    const x = m.u32(u32(t + 0x10));
    if (x !== 0) caller(R, u32(E - 0x14), regs(R, { esi: t })).A(DELETE, null, x);
    m.w32(t, 0x00ab53bc);
    done();
  });

  // 007cb650 (thiscall on the histories; a person whose career is kept, the
  // match, his club, his place, his entry there or 0; ret 0x14): the match
  // in the career, or why he did not play
  const KEPT = [[2, 0xe], [3, 0xf], [4, 0x12], [5, 0x13], [6, 0x14], [7, 0x15], [8, 0x16], [9, 0x17], [0xa, 0x18], [0xb, 0x19], [0xc, 0x1a],
    [0x11, 0x22], [0x1c, -1], [0x12, 0x32], [0x13, 0x33], [0x14, 0x34], [0x15, 0x35], [0x16, 0x36], [0x17, 0x37], [0x18, 0x38], [0x19, 0x39],
    [0x1a, 0x3a], [0x1b, 0x3b], [0xd, 0x1f], [0xe, 0x1d], [0xf, 0x20], [0x10, 0x21]];
  def(0x007cb650, 5, 'none', (R, t, who, match, club, place, entry) => {
    const m = R.m, E = R.sp;
    who = u32(who); match = u32(match); club = u32(club); entry = u32(entry);
    save(R, u32(E - 8), 'ebx', 'esi');
    m.w8(u32(E - 5), 0);
    const r = regs(R, { ebx: 0, esi: who });
    const c = caller(R, u32(E - 0x10), r);
    c.A(0x0076bb20, who);
    if (m.u32(u32(who + 0x30)) === 0) return;                               // untested
    const rec = c.A(0x007826b0, m.u32(u32(who + 0x30)), club, 1);
    m.w32(u32(E - 4), rec);
    if (rec === 0) return;                                                  // untested
    saveReg(R, u32(E - 0x14), 'ebp');
    c.esp = u32(E - 0x14);
    r.ebp = match;
    const n = m.u8(u32(rec + 8));
    if (n !== 0) {
      const last = c.X(rec, 0x24, n - 1);
      if (last !== 0 && c.a(0x00401200, last, u32(match + 0x28)) !== 0) { h('b8b1'); return; }
    }
    saveReg(R, u32(E - 0x18), 'edi');
    c.esp = u32(E - 0x18);
    if (i32(place) > 0xa && entry !== 0 && m.u8(u32(entry + 0x1f)) === 0) { h('b6cd'); m.w8(u32(E - 5), 0xc); entry = 0; }
    r.edi = entry;
    const x = r.esi = c.A(NEW, null, 0x14);
    if (x === 0) return;                                                    // untested
    m.w32(x, 0x00ab53bc);
    m.w32(u32(x + 0x10), 0);
    m.w8(u32(x + 0xc), 0);
    m.w16(u32(x + 6), m.u16(u32(match + 0x2e)));
    m.w16(u32(x + 4), m.u16(u32(match + 0x2c)));
    const home = m.u32(u32(match + 0x14));
    m.w32(u32(x + 8), home === club ? m.u32(u32(match + 0x1c)) : home);
    if (entry !== 0) {
      h('b72f');                                                            // untested
      const y = c.A(NEW, null, 0x1e);
      m.w32(u32(x + 0x10), y);
      if (y === 0) return;
      m.w16(y, m.u16(u32(entry + 0xa)));
      for (const [to, from] of KEPT) m.w8(u32(y + to), from < 0 ? c.A(0x008c1bc0, entry) : m.u8(u32(entry + from)));
    } else {
      if (m.u8(u32(E - 5)) === 0) { r.edi = u32(E - 5); r.ebp = u32(match + 4); }
      if (m.u8(u32(E - 5)) !== 0 || c.x(who, 0x74, club, u32(match + 0x28), u32(match + 4), u32(E - 5), 0) === 0) {
        const why = m.u8(u32(E - 5));
        if (why === 8 || why === 0xb) {
          h('b8a0');                                                        // untested
          c.A(0x00782290, x);
          c.A(DELETE, null, x);
          return;
        }
        m.w8(u32(x + 0xc), why);
      }
    }
    c.X(rec, 4, x);
  });

  // 007cba20 (thiscall on the histories; a match; ret 4): the figures of
  // everybody who played, in his season's records
  def(0x007cba20, 1, 'none', (R, t, match) => {
    const m = R.m, E = R.sp;
    t = u32(t); match = u32(match);
    save(R, u32(E - 0x28), 'ebp', 'edi');
    const w = (o, v) => m.w32(u32(E + o), v), b = (o, v) => m.w8(u32(E + o), v);
    w(-0x1c, t);
    if (match === 0) return;                                                // untested
    const r = regs(R, { ebp: t, edi: match });
    const c = caller(R, u32(E - 0x30), r);
    const kind = c.A(0x007cb000, t, u32(match + 4)) & 0xff;
    save(R, u32(E - 0x30), 'ebx', 'esi');
    c.esp = u32(E - 0x38);
    b(-0x27, kind);
    b(-0x25, 0);
    const u8 = a => m.u8(u32(a));
    for (let side = 0; side < 2; b(-0x25, ++side)) {
      const tm = r.ebx = u32(match + side * 0x688);
      w(-8, tm);
      const other = side === 0 ? u32(match + 0xc28) : u32(tm - 0xe8);
      w(-0x18, other);
      const club = m.u32(u32(match + 8 * side + 0x14));
      w(-0xc, club);
      w(-0x24, 0);
      if (m.i8(u32(tm + 0x5a8)) > 0) { w(-0x20, u32(tm + 0x68a)); w(-0x10, u32(tm + 0x66c)); }
      for (let i = 0; i < m.i8(u32(tm + 0x5a8)); w(-0x10, u32(tm + 0x66c + ((i + 1) << 6))), w(-0x24, ++i), w(-0x20, u32(tm + 0x68a + (i << 6)))) {
        r.edi = match; r.ebx = tm;
        const pl = r.ebp = u32(tm + 0x668 + (i << 6)), id = m.u32(u32(pl + 4)), P = o => m.u8(u32(pl + o));
        if (id === NONE) continue;
        const p = r.esi = person(c, m, id);
        if (p === 0 || c.x(p, 0x144) !== 0 || c.x(p, 0x138) === 0) continue;
        const q = r.esi = c.A(0x00722050, p);
        w(-4, q);
        if (q === 0) continue;                                              // untested
        const s = r.edi = c.A(0x007cb1f0, q);
        if (s === 0) continue;                                              // untested
        if (m.u32(u32(q + 0x30)) !== 0) { h('bb66'); r.esi = t; c.A(0x007cb650, t, q, match, club, i, pl); }
        r.esi = t;
        if (i > 0xa && P(0x1f) === 0) continue;
        const sum = u8(match + 0xe0) !== 0 ? 8 : 0x10;
        if (sum === 8) h('bbc8');                                           // untested
        m.w32(u32(t + sum), m.u32(u32(t + sum)) + P(0x22));
        m.w32(u32(t + sum + 4), m.u32(u32(t + sum + 4)) + 1);
        b(-0x26, 0);
        for (let pass = 0; pass < 2; b(-0x26, ++pass)) {
          b(-0x14, pass === 0 ? kind : 5);
          if ((pass !== 0 || kind === 5) && (kind === 0 || kind === 4)) continue;
          const which = r.esi = m.u32(u32(E - 0x14));
          const K = (k, v) => c.A(0x007ca3e0, s, k, which, v);
          K(0, i <= 0xa ? 1 : 0);
          K(1, i > 0xa ? 1 : 0);
          for (const [k, o] of [[2, 0xe], [3, 0xf], [4, 0x10], [5, 0x11], [6, 0x14]]) K(k, P(o));
          const goals = u8(tm + 0x5a9);
          K(7, goals);
          K(8, u8(tm + 0x5ab));
          if (goals > u8(other + 9)) K(9, 1);
          if (goals < u8(other + 9)) K(0xa, 1);
          K(0xb, P(0x19));
          K(0xc, P(0x1a));
          if (m.u32(u32(match + 0xd0)) === id) { h('bd15'); K(0xd, 1); }
          for (const [k, o] of [[0xe, 0x32], [0xf, 0x33], [0x10, 0x35], [0x11, 0x36], [0x12, 0x38], [0x13, 0x39], [0x14, 0x15], [0x15, 0x16],
            [0x16, 0x17], [0x17, 0x12], [0x18, 0x13], [0x1a, 0x22]]) K(k, P(o));
          // the minutes
          const off = P(0x21) !== 0 ? P(0x21) : P(0x1d), end = off !== 0 ? i8(off) : m.u16(u32(match + 0xe2));
          let min = 0;
          if (i < 0xb) min = end & 0xffff;
          else if (P(0x1f) !== 0) min = (end - i8(P(0x1f))) & 0xffff;
          r.ebx = min;
          K(0x19, min);
          if (min !== 0 && P(0xf) === 0) K(0x1b, 1);
          if (pass === 1) {
            h('be92');
            const f = c.A(0x007680e0, q, 1), add = (o, v) => m.w16(u32(f + o), m.u16(u32(f + o)) + v);
            if (kind === 1) { add(0, P(0xe)); add(6, P(0xe)); add(0xc, 1); add(0xe, 1); }
            add(2, P(0xe)); add(8, P(0xe)); add(4, 1); add(0xa, 1);
          }
          r.ebx = tm;
        }
        // the last five ratings
        for (let k = 0x24; k < 0x28; k++) m.w8(u32(s + k), m.u8(u32(s + k + 1)));
        m.w8(u32(s + 0x28), P(0x22));
      }
      r.ebp = t; r.edi = match; r.ebx = u32(club + 0x5c);
      for (let i = m.i16(u32(club + 0x64)) - 1; i > -1; i--) {
        r.esi = i;
        const q = c.A(0x00722050, vb(m, c.X(u32(club + 0x5c), 0x24, i), 4));
        if (q !== 0 && m.u32(u32(q + 0x30)) !== 0) { h('bf77'); c.A(0x007cb650, t, q, match, club, NONE, 0); }
      }
    }
  });

  // 006cf400 (thiscall on the transfer manager; a match; ret 4): in the
  // entries of the list +0x470 one more match seen (+4), or one more missed
  // (+6) for those who could have played
  def(0x006cf400, 1, 'none', (R, t, match) => {
    const m = R.m, E = R.sp, A = u32((u32(E) - 4) & ~7);
    t = u32(t); match = u32(match);
    saveReg(R, u32(E - 4), 'ebp');
    const w = (o, v) => m.w32(u32(A + o), v), b = (o, v) => m.w8(u32(A + o), v), wd = (o, v) => m.w16(u32(A + o), v);
    const done = seh(R, A, 0x00a6d208);
    try {
      save(R, u32(A - 0x54), 'ebx', 'esi', 'edi');
      const fix = u32(match + 4);
      const r = regs(R, { ebp: u32(E - 4), edi: match });
      const c = caller(R, u32(A - 0x60), r);
      w(-0x3c, t);
      w(-0x1c, 0);
      wd(-0x18, 0);
      w(-0x20, 0x00c0253c);
      wd(-0x14, 0);
      w(-4, 0);
      b(-0x30, c.A(0x007b1b30, fix));
      b(-0x52, 0);
      const seen = () => m.u32(u32(A - 0x1c));
      const free = () => { if (seen() !== 0) c.A(FREE, null, seen()); };
      const entry = who => {
        const i = c.A(0x006c7c00, t, who);
        const e = i32(i) > -1 ? c.X(u32(t + 0x470), 0x24, i) : 0;
        w(-0x50, e);
        return e;
      };
      for (let side = 0; side < 2; b(-0x52, ++side)) {
        r.ebx = side; r.esi = fix;
        const club = m.u32(u32(fix + 0x10 + 8 * side));
        w(-0x4c, club);
        b(-0x48, 0);
        if (c.a(0x007b1bc0, fix) !== 0) { h('f482'); b(-0x48, m.u32(u32(club + 0x20)) === 0 ? 1 : 0); }
        const own = m.u32(u32(fix + 4)) === 0;
        if (own) b(-0x48, 1);
        if (seen() !== 0) { h('f4ab'); free(); w(-0x1c, 0); }
        wd(-0x18, 0);
        wd(-0x14, 0);
        b(-0x53, 0);
        const first = u32(match + 0x66c + side * 0x688);
        w(-0x40, first);
        for (let i = 0; i < 0x17; b(-0x53, ++i), w(-0x40, u32(first + (i << 6)))) {
          const pl = u32(first + (i << 6)), id = m.u32(pl);
          if ((i > 0xa && m.u8(u32(pl + 0x1b)) === 0) || id === NONE) continue;
          const p = r.esi = person(c, m, id);
          w(-0x44, p);
          if (p === 0) continue;                                            // untested
          const q = c.A(0x00722050, p);
          w(-0x2c, q);
          if (q === 0) continue;
          const at_ = r.ebx = c.A(0x00722d10, vb(m, q, 4));
          w(-0x34, at_);
          if (at_ !== 0 && c.x(at_, 0x18) !== 0) {
            const l = u32(at_ + 0xdc);
            for (let k = m.i16(u32(at_ + 0xe4)) - 1; i16(k) > -1; k--) {
              r.edi = lo16(0, k);
              const x = r.esi = c.X(l, 0x24, r.edi);
              r.ebx = m.u32(x);
              const same = c.x(x, 0x24, c.X(p, 8)) !== 0;
              r.ebx = at_;
              // a clause of his move (game-day-mdx.js): out when it is done
              if (same && c.a(0x006cacf0, t, q, x, u32(m.u32(u32(A - 0x40)) - 4), m.u32(u32(A - 0x30)), m.u32(u32(A - 0x48)), club, at_) !== 0) {
                h('6cf5e6');
                c.X(l, 0x10, r.edi, 1, 1);
              }
            }
            r.esi = p;
          }
          if (!own) continue;
          const e = (r.esi = t, entry(p));
          if (e === 0) continue;
          h('f63a');
          m.w16(u32(e + 4), m.u16(u32(e + 4)) + 1);
          const n = m.u16(u32(A - 0x18)), room = m.u16(u32(A - 0x14));
          r.ebx = lo16(r.ebx, n); r.esi = e;
          if (n === room) {
            wd(-0x14, room + 0x14);
            w(-0x1c, c.A(0x00401050, 0x00eecc70, seen(), i16(room + 0x14) << 2));
          }
          m.w32(u32(seen() + 4 * i16(n)), e);
          wd(-0x18, n + 1);
        }
        if (!own) continue;
        const team = m.u32(u32(club + 0x1c)), squads = m.i8(u32(team + 0x60));
        b(-0x38, 0);
        for (let s = 0; s < squads; b(-0x38, ++s)) {
          r.ebx = lo(r.ebx, s);
          const sq = c.X(u32(team + 0x58), 0x24, m.u32(u32(A - 0x38)));
          w(-0x40, sq);
          w(-0x34, 0);
          for (let i = 0; i < m.i16(u32(sq + 0x64)); w(-0x34, ++i)) {
            const q = r.esi = c.A(0x00722050, vb(m, c.X(u32(sq + 0x5c), 0x24, i), 4));
            if (q === 0) continue;
            const who = c.A(0x007ce5c0, vb(m, q, 4));
            r.edi = t;
            const e = entry(who);
            if (e === 0 || c.x(q, 0x74, club, u32(fix + 0x24), fix, u32(A - 0x51), 0) === 0) continue;
            h('f787');
            w(-0x28, 0x00c02120);
            w(-0x24, u32(A - 0x50));
            const list = r.ebx = seen(), n = m.i16(u32(A - 0x18));
            let k = 0;
            if (list !== 0) {
              r.edi = u32(n - 1);
              while (k < n) {
                r.esi = k;
                if (c.a(0x006179c0, u32(A - 0x28), u32(list + 4 * k)) !== 0) break;
                r.ebx = u32(list + 4 * ++k);
              }
            }
            if (list === 0 || k >= n) { h('f7d8'); m.w16(u32(e + 6), m.u16(u32(e + 6)) + 1); }
          }
        }
      }
      free();
    } finally { done(); }
  });

  // ---- the matches the computer plays by itself --------------------------------

  // 006a4030 (thiscall on the reserve manager): every fourteenth day each
  // league's clubs with no match near are ordered by strength, shuffled,
  // paired and play; first the lists +0x1c, then, in the season, +0x20
  def(0x006a4030, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, A = u32((u32(E) - 4) & ~7), S = u32(A - 0xe8), VT = 0x00ab53bc;
    t = u32(t);
    saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, A, 0x00a6b77a);
    const w = (o, v) => m.w32(u32(S + o), v), state = v => m.w8(u32(S + 0xe4), v);
    try {
      save(R, u32(A - 0xd8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t });
      r.ebp = u32(E - 4);
      saveReg({ m, regs: r }, u32(A - 0xe0), 'ebp');
      const c = caller(R, S, r);
      const cal = c.A(0x00428120, t);
      w(0x40, cal);
      w(0xcc, 0x00add728);
      w(0xd0, 0x6bb1);
      w(0xd4, 0x2884);
      r.ebp = 0;
      w(0xe4, 0);
      const ONCE = 0x00d5337c;
      [[1, 0x00d0d312, 0x00d53378], [2, 0x00d0d30f, 0x00d53374], [4, 0x00d0d31d, 0x00d53370]].forEach(([bit, key, to], i) => {
        if (m.u8(ONCE) & bit) return;
        m.w32(ONCE, m.u32(ONCE) | bit);
        state(i + 1);
        m.w32(to, c.A(PART, null, m.u8(key)));
        state(0);
      });
      const names = c.A(0x007ce5f0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
      w(0x3c, names);
      const mgr = c.A(PART, null, m.u8(0x00d0d31b));
      w(0x44, mgr);
      c.A(0x00976160, DATE);
      const IDS = u32(S + 0x88), STR = u32(S + 0x48);
      for (let i = 0; i < 16; i++) { m.w32(u32(IDS + 4 * i), NONE); m.w32(u32(STR + 4 * i), NONE); }
      let fix = c.A(NEW, null, 0x64);
      w(0x28, fix);
      state(4);
      if (fix !== 0) fix = c.A(0x007b24f0, fix);
      r.esi = fix;
      state(0);
      if (fix === 0) return;                                                // untested
      let mt = c.A(NEW, null, 0xa0f90);
      m.fill(mt, 0xa0f90, 0);
      w(0x28, mt);
      state(5);
      if (mt !== 0) mt = c.A(0x008e9170, mt, 0);
      w(0x24, mt);
      state(0);
      if (mt === 0) return;                                                 // untested
      const day = () => m.i16(0x00d54f9c), year = () => m.u16(0x00d54f9e);
      const today = day() % 14;
      w(0x28, today);

      // a round: the leagues of `list`, one in fourteen each day; the slots
      // of its counters and dates; the state byte
      const round = (count, list, IX, JX, FROM, TO, st) => {
        const league = i => c.X(m.u32(u32(t + list)), 0x24, i);
        const size = i => m.i8(u32(league(i) + 8));
        w(IX, 0);
        for (let i = 0; i < m.i32(u32(t + count)); w(IX, ++i)) {
          r.ebp = i;
          if (i % 14 !== today) continue;
          let near = 0;
          w(0x18, 0);
          for (let k = r.edi = 0; k < size(i); r.edi = ++k) {
            const id = c.X(league(i), 0x24, k);
            m.w32(u32(IDS + 4 * k), id);
            for (const [d, plus] of [[FROM, 0], [TO, 14]]) {
              w(d, VT);
              m.w16(u32(S + d + 4), day() + plus);
              m.w16(u32(S + d + 6), year());
            }
            state(st);
            const club = c.under([0, 0, 1], () => c.A(0x00732240, CLUBS, id));
            const busy = c.A(0x007d71c0, cal, u32(S + FROM), u32(S + TO), club, 0, 0, 1);
            const v = busy !== 0 ? -1 : i16(c.A(0x0074fe00, c.A(0x00732240, CLUBS, id)));
            m.w32(u32(STR + 4 * k), u32(v));
            if (v > 0) w(0x18, ++near);
            state(0);
          }
          const n = size(i) - 1;
          const swap = (a, b) => {
            for (const T of [STR, IDS]) {
              const x = m.u32(u32(T + 4 * a));
              m.w32(u32(T + 4 * a), m.u32(u32(T + 4 * b)));
              m.w32(u32(T + 4 * b), x);
            }
          };
          if (n > 0) {
            w(JX, 0);
            w(0x14, 1);
            for (let a = 0; a < n; a++) {
              for (let b = a + 1; b <= n; b++) if (m.i32(u32(STR + 4 * a)) < m.i32(u32(STR + 4 * b))) swap(a, b);
              w(JX, 4 * (a + 1));
              w(0x14, a + 2);
            }
          }
          r.ebp = near;
          w(0x14, 0);
          w(0x18, near * near);
          for (let k = 0; k < near * near && near > 2; w(0x14, ++k)) {
            const a = r.edi = c.A(RAND, RNG, near);
            swap(a, c.A(RAND, RNG, near));
          }
          const clubs = size(i) - 1;
          for (let k = 0; k < clubs; k += 2) {
            r.ebp = k;
            if (m.i32(u32(STR + 4 * k)) <= 0 || m.i32(u32(STR + 4 * k + 4)) <= -1) break;
            const d = (o, v) => m.w32(u32(fix + o), v), hw = (o, v) => m.w16(u32(fix + o), v), by = (o, v) => m.w8(u32(fix + o), v);
            const club = j => c.A(0x00732240, CLUBS, m.u32(u32(IDS + 4 * (k + j))));
            c.A(0x007b1650, fix);
            d(4, 0);
            hw(0x2a, year());
            hw(0x28, day());
            by(0x2c, m.u8(0x00d54fa0));
            by(0x50, 0x13);
            by(0x4f, 2);
            hw(0x4c, 0);
            d(0x10, club(0));
            d(0x18, club(1));
            d(8, c.A(0x0074f9c0, m.u32(u32(fix + 0x10))));
            hw(0x60, 0xffff);
            r.edi = mgr;
            c.A(0x006dd2d0, mgr, m.u32(u32(fix + 0x10)), fix);
            c.A(0x006dd2d0, mgr, m.u32(u32(fix + 0x18)), fix);
            r.edi = mt;
            c.A(0x008e97c0, mt, fix, u32(S + 0xcc), 1, 0);
            c.A(0x008e01d0, mt, 0, 0);
            c.A(0x008ddcf0, mt);
            const g = r.edi = m.u32(u32(mt + 0x90));
            const awards = () => c.under([g], () => c.A(0x005d1740, null));
            c.A(0x005d1de0, awards(), g);
            c.A(0x007cba20, names, g);
            if (c.A(RAND, RNG, 4) !== 0) {
              c.A(0x007cba20, names, g);
              c.A(0x005d1de0, awards(), g);
              c.A(0x006cf400, m.u32(0x00d53378), g);
            }
          }
        }
      };
      if (day() > 0xd2 || day() < 0x8c) round(0x10, 0x1c, 0x20, 0x1c, 0x34, 0x2c, 7);
      if (day() > 0x5a && day() < 0x12c) round(0xc, 0x20, 0x1c, 0x20, 0x2c, 0x34, 9);
      c.X(mt, 0, 1);
      m.w32(fix, 0x00ae4b00);
      m.w32(u32(fix + 0x30), VT);
      m.w32(u32(fix + 0x24), VT);
      c.A(DELETE, null, fix);
    } finally { done(); }
  });

  // ---- two of game-day-mov.js, the whole of them -------------------------------

  // 0076bbc0 (thiscall on a national player; a club, a byte; ret 8): what
  // 0076bc30 left in his entry for the club's nation; -1 without one
  def(0x0076bbc0, 2, 'u32', (R, t, club, f) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); club = u32(club);
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: club }), c = caller(R, u32(E - 0x10), r);
    const x = u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)));
    m.w8(I, 0);
    for (let i = 0; i < m.i8(u32(x + 0x54)); m.w8(I, ++i)) {
      r.ebx = lo(r.ebx || 0, i);
      const e = c.X(u32(x + 0x4c), 0x24, m.u32(I));
      if (e !== 0 && club !== 0 && m.u32(u32(e + 8)) === m.u32(u32(club + 0x1c))) {
        const v = c.A(0x007627f0, e, f);
        return (f & 0xff) !== 0 || i8(v) >= -1 ? lo(e, v) : v;                // (al alone is set)
      }
      h('bbfe');
      r.eax = x;
    }
    return lo(r.eax, 0xff);                                                 // untested
  });
  // 007680e0 (thiscall on a player; a byte; ret 4): his totals (+0x40), made
  // when the byte says so
  def(0x007680e0, 1, 'u32', (R, t, make) => {
    const m = R.m, E = R.sp, slot = u32(u32(t) + 0x40);
    t = u32(t);
    const done = seh(R, E, 0x00a76a1b);
    try {
      saveReg(R, u32(E - 0x10), 'esi');
      if (m.u32(slot) === 0 && (make & 0xff) !== 0) {
        h('8107');
        const c = caller(R, u32(E - 0x10), regs(R, { esi: t }));
        const x = c.A(NEW, null, 0x10);
        m.w32(u32(E + 4), x);
        m.w32(u32(E - 4), 0);
        m.w32(slot, x !== 0 ? c.A(0x007a5a00, x) : 0);
      }
      return m.u32(slot);
    } finally { done(); }
  });

  // ---- leaves -----------------------------------------------------------------

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayClb = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
