// W2b-REC4: what the recordings of saves 2004-005, 2023-017 and 2003-240 up
// to the human club's first match reach and nobody had ported, from
// cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, section 64).
//
// Conventions as in game-day-s10.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). What no recorded call reaches stops: no(address).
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

  // the branches taken (labels; read by src/test/game-day-s10.test.js)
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
    // _ftol called from here, returning to ra
    o.ftol = (ra, x) => withRegs(R, r, () => ftolAt(R, o.esp, ra, x));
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

  const NEW = 0x009740c0, PART = 0x009824d0, RAND = 0x00982790, RNG = 0x00eee510, DB = 0x00d54ec8;
  const NONE = 0xffffffff, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, DAY_VT = 0x00add61c;
  const save = (R, top, ...names) => names.forEach((n, k) => saveReg(R, u32(top - 4 * (k + 1)), n));
  // a time of day (quarters of an hour from six o'clock, 1 the first) as
  // hours and minutes
  const clock = b => { const x = i8(b) - 1; return i16((div(x, 4) + 6) * 100 + (x % 4) * 15); };

  // ---- a cup of nations: its two stages (vf 0x84 of the competition's class) ----

  // 008a7540 (thiscall on the competition; which stage, a place; ret 8): its
  // knock-out stage: the semi-finals from the groups' places, the match for
  // the third place and the final
  def(0x008a7540, 2, 'u32', (R, t, stage) => {
    const m = R.m, E = R.sp, S = u32(E - 0x100), D = u32(S + 0x38), state = u32(E - 4);
    t = u32(t); stage &= 0xff;
    // (its two groups: game-day-se3.js)
    if (stage === 0) { h('7574'); return (node ? require('./game-day-se3.js') : root.CMGameDaySe3).twoGroups(R, t, stage); }   // untested
    const done = seh(R, E, 0x00a858e8);
    try {
      save(R, u32(E - 0xf0), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      m.w32(u32(S + 0x24), t);
      if (stage !== 1) { h('79a6'); return 0; }                              // untested
      const p = c.A(NEW, null, 0x48);
      m.w32(u32(S + 0x28), p);
      r.edi = 4;
      m.w32(state, 4);
      const s = r.esi = p !== 0 ? c.A(0x00817520, p) : 0;
      r.ebp = NONE;
      m.w32(state, NONE);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 4);
      c.A(0x00818220, D, 0x7d4, t, s);
      m.w32(state, 5);
      const w = (o, v) => m.w16(u32(D + o), v), b = (o, v) => m.w8(u32(D + o), v);
      const clubs = (x, y, z) => { w(0x26, x); w(0x28, y); w(0x2a, z); };
      b(0x3e, 0); w(0x20, 4); b(0x25, 9); w(0x22, 0x23); b(0x33, 0); b(0x34, 1); b(0x32, 0x10);
      c.A(0x00815700, D, 0x12);
      c.A(0x00811a50, D, 0x78a, 7, 0, 0x7d4, 4);
      c.A(0x00811f10, null, D, 0x12, 0, 1, NONE);
      clubs(4, 2, 4); b(0x4d, 2); b(0x4e, 1);
      c.A(0x0080f5b0, D, 0, 0, 1, 0);
      c.A(0x0080f5b0, D, 1, 2, 3, 2);
      c.A(0x008183b0, D);
      c.A(0x00815700, D, 0x13);
      c.A(0x00811b40, D, 0x834, 0x12, 0);
      c.A(0x00811e10, D, 0x13, NONE, NONE, NONE);
      clubs(2, 1, 0); b(0x4d, 0xfe); b(0x4e, 0xfe);
      c.A(0x0080f5b0, D, 0, 2, NONE, NONE);
      c.A(0x0080f5b0, D, 1, 3, NONE, NONE);
      c.A(0x008183b0, D);
      c.A(0x00815700, D, 0x14);
      c.A(0x00811b40, D, 0x834, 0x12, 0);
      c.A(0x00811e10, D, 0x14, NONE, NONE, NONE);
      c.A(0x0080f5b0, D, 0, 0, NONE, NONE);
      c.A(0x0080f5b0, D, 1, 1, NONE, NONE);
      c.A(0x008183b0, D);
      m.w32(state, NONE);
      m.w32(u32(D + 0x84), DATE_VT); m.w32(u32(D + 0x7c), DATE_VT);
      c.A(0x00804210, D);
      return s;
    } finally { done(); }
  });
  // 00811f10 (a stage being made, its name, which day of the calendar's, more
  // of them up to -1; the caller takes the arguments off): its first day
  // from the calendar (+0x10, +0x32) and each day's { hour byte, days after
  // the first, time } in the list +0x58
  def(0x00811f10, 5, 'none', (R, _, D) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), Q = u32(S + 0x20), one = u32(S + 0x14);
    D = u32(D);
    const done = seh(R, E, 0x00a7e548);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      m.w16(u32(S + 0x26), 0x76c); m.w16(u32(S + 0x24), 0); m.w32(Q, DAY_VT); m.w8(u32(S + 0x28), 0);
      m.w32(u32(E - 4), 0);
      let k = m.u32(u32(E + 0x10));
      const r = regs(R, { esi: k }), c = caller(R, S, r);
      const cal = m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)), day = r.ebp = u32(D + 0x10);
      r.ebx = D; r.edi = u32(D + 0x32);
      m.w32(u32(S + 0x1c), cal);
      const comp = m.u32(u32(D + 0x78)), key = m.u32(u32(E + 8));
      if (c.a(0x007cefd0, cal, comp, key, m.u32(u32(E + 0xc)), day, r.edi) === 0) no(0x00812094);
      if (m.u8(u32(day + 8)) === 0) no(0x00811f95);
      const put = (hour, after, time) => {
        m.w16(u32(one + 2), time); m.w8(one, hour); m.w8(u32(one + 1), after);
        c.X(u32(D + 0x58), 4, m.u32(one));
      };
      const t0 = clock(m.u8(u32(day + 8))), l0 = m.u8(r.edi);
      r.edi = u32(D + 0x58);
      put(l0, 0, t0);
      if (k === NONE) no(0x00812094);
      m.w32(u32(S + 0x18), u32(E + 0x10));
      for (let p = u32(E + 0x10); k !== NONE;) {
        r.esi = k; r.ebx = D;
        if (c.a(0x007cefd0, cal, comp, key, k, Q, u32(S + 0x13)) === 0) no(0x00812094);
        if (m.u8(u32(S + 0x28)) === 0) no(0x00812029);
        const time = clock(m.u8(u32(S + 0x28)));
        r.esi = u32(time);
        r.ebx = lo(D, m.u8(u32(S + 0x13)));
        put(m.u8(u32(S + 0x13)), c.A(0x00975ee0, Q, day), time);
        p = u32(p + 4);
        k = m.u32(p);
        m.w32(u32(S + 0x18), p);
      }
    } finally { done(); }
  });
  // 008a32a0 (thiscall on the competition; a stage over; ret 4): after the
  // first, 008a31b0
  def(0x008a32a0, 1, 'none', (R, t, stage) => {
    if (R.m.u8(u32(u32(stage) + 8)) === 0) caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x008a31b0, t);
  });
  // 008a31b0 (thiscall on the competition): the sides through from its
  // groups (kind 0x12; 0081ada0), the second and the fourth changed over,
  // in a knock-out stage (00815cd0) added to it
  def(0x008a31b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), L = u32(S + 0x18), W = u32(S + 0xc);
    t = u32(t);
    const done = seh(R, E, 0x00a8555b), st = k => m.w8(u32(E - 4), k);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r);
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00af7590); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      const groups = c.A(0x007b60b0, t, 0);
      if (groups === 0) no(0x008a3277);
      m.w32(W, 0x00c267d8); m.w32(u32(W + 4), 0x12); m.w32(u32(W + 8), NONE);
      st(1);
      c.A(0x0081ada0, groups, W, L, NONE);
      const q = m.u32(u32(L + 4)), b = m.u32(u32(q + 4));
      m.w32(u32(q + 4), m.u32(u32(q + 0xc)));
      m.w32(u32(q + 0xc), b);
      st(0);
      const o = c.A(NEW, null, 0x30);
      m.w32(u32(S + 8), o);
      st(2);
      if (o === 0) no(0x008a3267);
      const s = c.A(0x00815cd0, o, 1, L, 0, 0);
      st(0);
      c.A(0x007b5cb0, t, s, 1);
      c.A(0x004fd420, L);
    } finally { done(); }
  });
  // 008a1cb0 (thiscall on a match of it; two places; ret 8): 2 in the
  // second, and no
  def(0x008a1cb0, 2, 'u8', (R, t, a, b) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(R.sp - 4), r);
    if (c.A(0x007b4c00, t, 0) === 0) no(0x008a1cf5);
    if (m.u32(u32(c.A(0x007b4c00, t, 0) + 4)) === 0) no(0x008a1cf5);
    if (c.X(m.u32(u32(c.A(0x007b4c00, t, 0) + 4)), 8) === 0x59b) no(0x008a1cf5);
    m.w8(u32(b), 2);
    return lo(b, 0);
  });
  // 008b38d0 (thiscall on the grounds' register; a country, a day, a
  // match; ret 0xc): the ground of its first team; for one country without
  // one (a match whose stage is not of kind 1) a certain ground
  def(0x008b38d0, 3, 'u32', (R, t, club, day, match) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: club, edi: t }));
    if (m.i8(u32(club + 0x60)) <= 0) no(0x008b38ec);
    const got = c.A(0x008b3330, t, c.X(u32(club + 0x58), 0x24, 0), day);
    if (got !== 0) return got;
    h('38ff');
    if (c.X(club, 8) !== 0x2fd || m.u8(u32(m.u32(u32(u32(match) + 0x10)) + 0x24)) === 1) return 0;
    h('391a');
    return c.A(0x00547fb0, m.u32(0x00d54f20), 0x19248);
  });
  // 007f1a50 (thiscall on a record; two things, a word; ret 0xc): their
  // numbers and the word
  def(0x007f1a50, 3, 'u32', (R, t, a, b, k) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    m.w32(u32(t + 4), c.X(a, 8));
    m.w32(u32(t + 8), c.X(b, 8));
    m.w16(t, k);
    return t;
  });

  // 007e4a70 (a kind of place): its number
  def(0x007e4a70, 0, 'u8', R => lo(eaxIn(R), 0xff));

  // 00790b00 (thiscall on a part of a staff member who does not play; another;
  // ret 4): what the other is as a coach is copied, then as 00760630
  def(0x00790b00, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t - m.u32(u32(t - 4))); o = u32(o);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: o }));
    const x = c.A(0x00722010, vb(m, o, 4));
    if (x !== 0) {
      for (let k = 0; k < 10; k += 2) m.w16(u32(t - 0x48 + k), m.u16(u32(x + 8 + k)));
      m.w8(u32(t - 0x3e), m.u8(u32(x + 0x12)));
      saveReg(R, u32(E - 0xc), 'ebx');
      for (let k = 0; k < 0x18; k += 4) m.w32(u32(t - 0x3c + k), m.u32(u32(x + 0x14 + k)));
      m.w32(u32(t - 0x20), m.u32(u32(x + 0x30)));
    } else h('0a59');                                                       // untested
    const p = u32(t - 0x4c);
    c.A(0x00760630, u32(p + m.u32(u32(m.u32(p) + 8))), o);
  });

  // ---- which stage a country's cup is held in ------------------------------------

  // 007ee740 (thiscall on the choices; a competition's hosts; ret 4): for
  // each of the next seven years it is held in and has no host for, one is
  // chosen; hosts of years gone by are taken off
  def(0x007ee740, 1, 'none', (R, t, a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), I = u32(S + 0x10), HAS = u32(E + 4), Q = u32(S + 0x20);
    t = u32(t); a = u32(a);
    const done = seh(R, E, 0x00a7c5a8);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'esi', 'edi');
      const year = m.u16(DATE + 6);
      m.w32(u32(S + 0x18), t); m.w16(u32(S + 0x14), year);
      m.w32(Q, 0x00ae4b14); m.w32(u32(Q + 8), 0); m.w32(u32(Q + 4), 0); m.w8(u32(Q + 0xc), 1);
      m.w32(u32(E - 4), 0); m.w32(u32(S + 0x1c), year + 7);
      const r = regs(R, { ebp: 0, esi: a, edi: m.u32(u32(S + 0x14)) }), c = caller(R, S, r);
      const n = () => m.i8(u32(a + 0xc)), list = u32(a + 4);
      for (let y = year; y < year + 7; y++, r.edi = u32(r.edi + 1)) {
        if ((y - m.u16(u32(a + 0x14))) % m.i8(u32(a + 0x16)) !== 0) continue;
        r.ebx = lo(r.ebx, 0);
        m.w8(I, 0); m.w8(HAS, 0);
        if (n() > 0) {
          r.ebp = list;
          for (let i = 0; i < n(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
            const v = m.u16(u32(c.X(list, 0x24, m.u32(I)) + 4));
            if (v === y || v === 0) m.w8(HAS, 1);
          }
          r.ebp = 0;
          if (m.u8(HAS) !== 0) { h('e869'); continue; }
        }
        c.A(0x007ee3c0, t, a, r.edi, Q);
        const p = c.A(NEW, null, 0x18);
        if (p === 0) no(0x007ee83e);
        m.w32(p, 0x00c26ffc); m.w32(u32(p + 8), 0x00ae4b14);
        m.w16(u32(p + 4), y);
        m.w32(u32(p + 0xc), m.u32(u32(Q + 4)));
        m.w32(u32(p + 0x10), m.u32(u32(Q + 8)));
        m.w8(u32(p + 0x14), m.u8(u32(a + 0x1a)));
        c.X(list, 4, p);
      }
      let i = n() - 1;
      r.ebx = lo(r.ebx, i);
      m.w8(I, i);
      if (i >= 0) r.esi = list;
      while (i >= 0) {
        r.edi = m.u32(I);
        const v = m.u16(u32(c.X(list, 0x24, r.edi) + 4));
        if (v !== 0 && v < year) { h('e8a3'); c.X(list, 0x10, r.edi, 1, 1); }
        r.ebx = lo(r.ebx, --i);
        m.w8(I, i);
      }
    } finally { done(); }
  });
  // 007ee3c0 (thiscall on the choices; a competition's hosts, a year, a
  // place; ret 0xc): the candidate with the highest of a random number and
  // a hundred for each year since he last had it
  def(0x007ee3c0, 3, 'none', (R, t, a, y, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), I = u32(S + 0x10), n = m.i16(u32(t + 0x18));
    t = u32(t); a = u32(a); out = u32(out); y &= 0xffff;
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(S + 0x14), t);
    const r = regs(R, { esi: t, ebp: 0, edi: 0 }), c = caller(R, S, r), comp = m.u32(u32(a + 0x10));
    const v = c.x(comp, 0x44), k = v === 0 ? 1 : 0, last = x => u32(x + 2 * k + 0x18);
    r.ebx = lo(r.ebx, k);
    m.w32(I, 0);
    if (n <= 0) no(0x007ee49e);
    for (let i = 0; i < m.i16(u32(t + 0x18)); m.w32(I, ++i)) {
      r.esi = t;
      const x = r.esi = c.X(u32(t + 0x10), 0x24, m.u32(I));
      if (m.i8(u32(x + 4)) > m.i8(u32(a + 0x17))) { h('e481:level'); continue; }
      const part = m.u32(u32(comp + 0x48));
      if (part !== 0) {
        const o = m.u32(u32(x + 0xc));
        if (o !== 0 && m.u32(u32(o + 0x88)) !== part) { h('e481:part'); continue; }
        const w = m.u32(u32(x + 0x10));
        if (w !== 0 && m.u32(u32(w + 0x88)) !== part) { h('e43e'); continue; }
      }
      if (c.x(comp, 0x4c) === 0 && m.u32(u32(x + 0x10)) !== 0) { h('e452'); continue; }
      const got = i32(c.A(RAND, RNG, 0x64) + (y - m.u16(last(x))) * 0x64);
      if (got > i32(r.ebp)) { h('e47d'); r.ebp = u32(got); r.edi = x; }
    }
    const best = r.edi;
    if (best === 0) no(0x007ee49c);
    m.w32(u32(out + 4), m.u32(u32(best + 0xc)));
    m.w32(u32(out + 8), m.u32(u32(best + 0x10)));
    m.w8(u32(out + 0xc), m.u8(u32(a + 0x1a)));
    m.w16(last(best), y);
  });

  // ---- a story about a player and two clubs ----------------------------------------

  // 0061e370 (thiscall on a story): made empty
  def(0x0061e370, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    caller(R, u32(R.sp - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w8(u32(t + 0x20), 0);
    for (const o of [0x24, 0x28, 0x34, 0x3c, 0x40, 0x44, 0x48, 0x4c, 0x50]) m.w32(u32(t + o), 0);
    m.w32(t, 0x00bf4f44); m.w32(u32(t + 4), 0x00bf4f38);
    return t;
  });
  // 0056ee00 (thiscall on the story; a club, his club, the player, a byte, a
  // value; ret 0x14): filled
  def(0x0056ee00, 5, 'none', (R, t, club, his, who, k, v) => {
    const m = R.m;
    t = u32(t); club = u32(club); his = u32(his);
    save(R, R.sp, 'esi');
    const w = (o, x) => m.w32(u32(t + o), x), c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    // a club's manager (at `to`) and its owner
    const about = (x, to) => {
      if (c.A(0x00753030, x) !== 0) w(to, c.A(0x007ce5c0, vb(m, c.A(0x00753030, x), 4)));
      else h('manager:none');
      return c.A(0x00755a80, x);
    };
    if (club === 0) no(0x0056ee76);
    w(0x24, club);
    if (m.i8(u32(club + 0x60)) <= 0) no(0x0056ee23);
    w(0x50, c.X(u32(club + 0x58), 0x24, 0));
    if (m.u32(u32(club + 0x9c)) !== 0) w(0x40, m.u32(u32(club + 0x9c)));
    const owner = about(club, 0x48);
    w(0x2c, owner);
    if (owner === 0) no(0x0056ee76);
    w(0x44, m.u32(u32(owner + 0x20)));
    if (his === 0) no(0x0056eec6);
    w(0x28, his);
    const other = about(his, 0x4c);
    w(0x30, other);
    if (other === 0) no(0x0056eec6);
    if (u32(who) !== 0) w(0x34, who);
    if ((k & 0xff) !== 0) m.w16(u32(t + 0x38), i8(k));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x1c), 0xfd); m.w8(u32(t + 0x1d), 2);
    w(0x3c, v);
  });
  // 0056ef10 (thiscall on the story; a stream; ret 4): written
  def(0x0056ef10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t })), d = o => m.u32(u32(t + o));
    const one = (f, o, bad) => { if (m.u8(u32(s + 8)) !== 0) no(bad); c.A(f, DB, d(o), s); };
    one(0x0040e1a0, 0x24, 0x0056ef30);
    one(0x0040e1a0, 0x28, 0x0056ef5c);
    c.A(0x0072c4d0, DB, d(0x34), s, 0);
    one(0x00414530, 0x30, 0x0056ef99);
    one(0x00414530, 0x2c, 0x0056efc5);
    c.A(0x00974410, s, m.u16(u32(t + 0x38)));
    c.A(0x00974440, s, d(0x3c));
    one(0x00414530, 0x40, 0x0056f00a);
    one(0x00414530, 0x44, 0x0056f036);
    c.A(0x0072c4d0, DB, d(0x48), s, 0);
    c.A(0x0072c4d0, DB, d(0x4c), s, 0);
    c.A(0x007388a0, DB, d(0x50), s, 0, 0);
    return lo(eaxIn(R), 1);
  });
  // 00620040 (a player, a word whose high byte is what happened, a club, his
  // contract; ret 0x10): 4: his contract's note of it (007616d0) and the
  // story for the club
  def(0x00620040, 4, 'none', (R, _, who, k, club, con) => {
    const m = R.m, E = R.sp, M = u32(E - 0x60);
    who = u32(who); club = u32(club);
    const done = seh(R, E, 0x00a68538);
    try {
      save(R, u32(E - 0x60), 'esi');
      if (((k >>> 8) & 0xff) !== 4) no(0x0062006a);
      save(R, u32(E - 0x64), 'edi');
      const r = regs(R, { esi: who }), c = caller(R, u32(E - 0x68), r);
      c.A(0x00722030, who);
      c.A(0x007616d0, c.under([con], () => c.A(0x00722030, who)), con);
      r.edi = club;
      if (club === 0) no(0x00620114);
      save(R, u32(E - 0x68), 'ebx');
      c.esp = u32(E - 0x6c);
      const his = r.ebx = c.X(who, 0x98), team = r.edi = c.A(0x0074d2e0, club);
      if (team === 0) no(0x00620113);
      c.A(0x0061e370, M);
      m.w32(u32(E - 4), 0);
      c.A(0x0056ee00, M, team, his, who, m.u32(u32(E + 0xa)), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      c.A(0x0064fe90, news, M, team, 0);
    } finally { done(); }
  });
  // 0064c3b0 (thiscall on a story; whether to free it; ret 4): its end
  // (0064c3d0)
  def(0x0064c3b0, 1, 'u32', (R, t, free) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    c.A(0x0064c3d0, t);
    if ((free & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });

  // ---- a person who stops playing ---------------------------------------------------

  // 0075f900 (thiscall on a contract's person): what he has coming in told
  // to the clubs concerned
  def(0x0075f900, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), I = u32(S + 0x10), K = u32(S + 0x14);
    t = u32(t);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r), him = () => vb(m, t, 4);
    let i = m.i8(u32(t + 0x50)) - 1;
    m.w8(I, i);
    for (; i >= 0; m.w8(I, --i)) {
      const x = r.edi = c.X(u32(t + 0x48), 0x24, m.u32(I));
      if (c.x(x, 0x1c) === 5) no(0x0075f93f);
      if (c.a(0x00722520, null, c.X(x, 0x18)) === 0) { h('fa4a:kind'); continue; }
      if (m.u32(u32(x + 8)) === 0) { h('fa4a:none'); continue; }
      if (c.a(0x00722530, null, c.X(x, 0x18)) === 0) no(0x0075fa21);
      const club = r.ebp = m.u32(u32(x + 8));
      r.ebx = m.u32(club);
      m.w32(u32(S + 0x1c), him());
      const now = c.under([0, 1], () => c.X(him(), 0x90));
      c.X(club, 0x30, m.u32(u32(S + 0x1c)), 1, now, 0, 1);
      m.w8(K, c.X(x, 0x18));
      if (c.a(0x007226d0, null, K, 1) !== 0) c.X(x, 0x64, m.u32(K));
      else h('fa4a:same');
    }
    if (c.a(0x00722520, null, c.X(him(), 0x88)) !== 0 && c.X(him(), 0x84) !== 0) {
      const club = r.edi = m.u32(u32(c.X(him(), 0x84) + 0x1c));
      r.ebx = m.u32(club);
      const con = c.under([1, 1], () => c.X(him(), 0x84));
      c.X(club, 0x30, c.under([1, con, 1, 1], () => c.A(0x007ce5c0, him())), 1, con, 1, 1);
    }
    const n = i8(c.x(him(), 0xc0) - 1);
    r.ebx = lo(r.ebx, n);
    m.w8(I, n);
    if (n > -1) no(0x0075faf7);
  });
  // 0079a290, 0079a250 (thiscall on the part of a person at +0x9c): a byte of
  // his (vf 0x88, vf 0x9c) kept even at +0x35, +0x34
  for (const [a, o, slot] of [[0x0079a290, 0x35, 0x88], [0x0079a250, 0x34, 0x9c]]) {
    def(a, 0, 'u8', (R, t) => {
      const m = R.m;
      t = u32(t);
      save(R, R.sp, 'esi');
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: t })), base = u32(t - 0x9c);
      if (m.u8(u32(t + o)) === 0) m.w8(u32(t + o), c.x(u32(base + m.u32(u32(m.u32(base) + 4))), slot) & 0xfe);
      return lo(c.r.eax, m.u8(u32(t + o)));
    });
  }

  // 0062c7d0, 0062c7b0 (thiscall on a player's figures): two of the figures
  // (007c97a0), as 0062c790 in game-day-mdx.js
  for (const [a, k] of [[0x0062c7d0, 3], [0x0062c7b0, 2]]) {
    def(a, 0, 'f64', (R, f) => C(R, u32(R.sp - 0x14), regs(R), 0x007c97a0, f, k, 6, R.m.u32(0x00ab6e90), R.m.u32(0x00ab6e94)));
  }

  // 0079a540 (thiscall, the part at +0x38 of a person's; another; ret 4):
  // 0076dd20 on the whole
  def(0x0079a540, 1, 'u32', (R, t, a) => {
    t = u32(t);
    return R.port(0x0076dd20)(R, u32(t - R.m.u32(u32(t - 4)) - 0x38), a);
  });

  // 006d8c00 (thiscall on the offers; a player, a club, the deal; ret 0xc):
  // an offer for him by a third of what he is worth, at most a twentieth of
  // his standing times his standing; -1 without one, or above the deal's
  def(0x006d8c00, 3, 'u32', (R, t, who, club, deal) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); deal = u32(deal);
    const done = seh(R, E, 0x00a6decb), VT = 0x00afca14;
    try {
      saveReg(R, u32(E - 0x18), 'esi');
      m.w32(u32(E - 0x10), t);
      const r = regs(R, { esi: who }), c = caller(R, u32(E - 0x18), r), player = () => c.A(0x007220f0, who);
      if (player() === 0) { h('8c2c'); return NONE; }
      saveReg(R, u32(E - 0x1c), 'ebx');
      r.ebx = club;
      c.esp = u32(E - 0x1c);
      if (c.a(0x006caf50, null, club, who, 5, 1) === 0) { h('8c58'); return NONE; }
      saveReg(R, u32(E - 0x20), 'edi');
      c.esp = u32(E - 0x20);
      const o = r.edi = c.A(NEW, null, 0x5c);
      m.w32(u32(E + 4), o);
      m.w32(u32(E - 4), 0);
      if (o === 0) no(0x006d8c9a);
      c.A(0x00719e40, o);
      m.w32(o, VT);
      saveReg(R, u32(E - 0x24), 'ebp');
      c.esp = u32(E - 0x24);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(o + 4), who); m.w32(u32(o + 8), club);
      const worth = () => {
        const team = c.A(0x0074d2e0, club), him = c.under([team], () => c.A(0x00722050, who));
        return c.A(0x00685e10, c.under([him, team], () => c.X(who, 0x98)), him, team);
      };
      m.w32(u32(o + 0x14), div(i32(worth()), 3));
      // a twentieth of his figure times his figure
      const most = first => {
        const a = r.ebx = player(), b = r.ebp = player();
        if (first) m.w32(u32(E - 0x14), m.u32(u32(o + 0x14)));
        if (!first) r.ebp = u32(r.ebp);
        const k = div(i16(c.X(a, 0xc)), 20);
        if (first) m.w32(u32(E + 4), k); else r.ebx = u32(k);
        return Math.imul(k, i16(c.X(b, 0xc)));
      };
      const own = m.i32(u32(o + 0x14));
      r.ebx = own < most(true) ? u32(own) : u32(most(false));
      m.w32(u32(o + 0x14), r.ebx);
      m.w32(u32(o + 0x54), worth());
      m.w8(u32(o + 0x58), c.A(RAND, RNG, 2) + 2);
      const dear = m.i32(u32(o + 0x14)) > m.i32(u32(deal + 0xc));
      r.ebp = (R.regs || {}).ebp;
      c.esp = u32(E - 0x20);
      if (!dear) return c.A(0x006d6700, t, o, 0);
      h('8dd7');
      m.w32(o, VT);
      c.A(0x00719570, o);
      c.A(0x009740b0, null, o);
      return NONE;
    } finally { done(); }
  });

  // 0056fc80 (thiscall on a message; ret 4): marked when the player it is of
  // is at another club than its own, or has under ten left of his contract
  def(0x0056fc80, 1, 'none', (R, t) => {
    const m = R.m, E = R.sp, who = () => m.u32(u32(t + 0x2c)), club = () => m.u32(u32(t + 0x24));
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    const mark = () => { m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8); m.w8(u32(t + 0x1c), 0xff); m.w8(u32(t + 0x1d), 2); };
    if (who() !== 0 && club() !== 0 && c.X(who(), 0x98) !== club()) { h('fc9e'); mark(); }
    if ((m.u32(u32(t + 0x58)) & 2) === 0 || who() === 0 || c.A(0x00723c90, who()) === 0) return;
    h('fcc6');
    saveReg(R, u32(E - 8), 'ebp');
    c.esp = u32(E - 8);
    r.ebp = m.u32(who());
    if (c.X(who(), 0xe4, c.A(0x00723c90, who())) === 0) return;
    h('fcdf');
    r.ebp = m.u32(who());
    const con = c.under([DATE], () => c.X(who(), 0xe4, c.A(0x00723c90, who())));
    if (i16(c.A(0x007628c0, con, DATE)) < 0xa) { h('fd05'); mark(); }
  });

  // 006d80d0 (thiscall on the transfers; a person, what is asked; ret 8): an
  // offer for him (0x54 bytes) from the club asking, when it knows him and
  // has not all it wants: what its board has, or the sum asked
  def(0x006d80d0, 2, 'none', (R, t, who, ask) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); who = u32(who); ask = u32(ask);
    const done = seh(R, E, 0x00a6dcd6);
    try {
      save(R, u32(E - 0x10), 'edi');
      m.w32(u32(E - 0x10), t);
      const r = regs(R, { edi: who }), c = caller(R, u32(E - 0x14), r), him = () => vb(m, who, 4);
      if (c.A(0x00722050, him()) === 0) return;
      save(R, u32(E - 0x14), 'ebx');
      const club = r.ebx = m.u32(u32(ask + 8));
      if (club === 0) return;
      save(R, u32(E - 0x18), 'ebp', 'esi');
      c.esp = S;
      const reg = c.A(PART, null, m.u8(0x00d0d310)), board = r.ebp = m.u32(u32(club + 0xd0));
      r.esi = reg;
      if (board !== 0) c.A(0x00754400, club);
      const p = c.under([1], () => c.A(0x007ce5c0, him()));
      const k = c.A(0x0067b570, reg, club, p, 1);
      r.esi = 0;
      if (k === 0 || m.u32(u32(k + 0x1c)) !== m.u32(u32(k + 0x14))) return;
      const kind = m.u8(u32(k + 0x26));
      if (kind < 1 || kind > 4) return;                                     // untested
      h('8182');
      const has = c.X(board, 0x30);
      r.ebp = ask;
      const poor = i32(has) < m.i32(u32(ask + 0x38));
      if (poor) { h('81eb'); r.ebp = has; }                                 // untested
      const room = c.A(NEW, null, 0x54);
      m.w32(u32(E + 8), room);
      m.w32(u32(E - 4), poor ? 1 : 0);
      const o = room === 0 ? 0 : c.A(0x00719e40, room);
      r.esi = o;
      m.w32(u32(E - 4), NONE);
      if (o === 0) return;                                                  // untested
      const sum = poor ? has : m.u32(u32(ask + 0x38)), vt = m.u32(o);
      if (poor) m.w32(u32(E + 8), vt); else r.ebp = vt;
      const from = c.under([sum, 0], () => c.A(0x004027f0, club));
      const he = c.under([from, sum, 0], () => c.A(0x007ce5c0, him()));
      c.A(m.u32(vt), o, he, from, sum, 0);
      r.edi = t;
      c.A(0x006c50e0, t, o);
      c.A(0x006d6700, t, o, 0);
    } finally { done(); }
  });

  // 0067aee0 (thiscall, the object not used; a club; ret 4): of the players
  // on offer, those a club may be told of
  def(0x0067aee0, 1, 'none', (R, _, club) => {
    const m = R.m, E = R.sp, I = u32(E - 0x14);
    club = u32(club);
    save(R, I, 'ebx');
    if (club === 0) return;                                                 // untested
    save(R, u32(E - 0x18), 'ebp', 'esi');
    const r = regs(R, { ebx: club, esi: 0 }), c = caller(R, u32(E - 0x20), r);
    m.w32(I, 0);
    const l = r.ebp = c.A(PART, null, m.u8(0x00d0d30d));
    m.w32(u32(E + 4), l);
    if (m.i16(u32(l + 0x10)) <= 0) return;                                  // untested
    saveReg(R, u32(E - 0x24), 'edi');
    c.esp = u32(E - 0x24);
    for (let i = 0; i < m.i16(u32(l + 0x10)); m.w32(I, ++i)) {
      r.esi = i;
      const x = r.esi = c.X(u32(l + 8), 0x24, i);
      if (x === 0) continue;
      const who = r.edi = c.A(0x007ce5c0, vb(m, x, 4));
      if (who === 0) continue;
      if (m.u8(u32(x + 0xa2)) !== 0 || m.u16(u32(x + 0xa0)) === 0xfffe) no(0x0067af65);
    }
  });

  // 00648e10 (thiscall): a message's part made
  def(0x00648e10, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bf9cd4); m.w32(u32(t + 4), 0x00bf9cc4);
    return t;
  });

  // 007d70c0: in each of the base's lists, the entries of days gone by are
  // taken out, from the last
  def(0x007d70c0, 0, 'u32', R => {
    const m = R.m, E = R.sp, many = () => m.u32(u32(m.u32(m.u32(0x00d54f2c)) + 8));
    save(R, E, 'ebx');
    if (i32(many()) <= 0) return many();
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < i32(many()); r.ebx = ++i) {
      const x = c.A(0x00732240, DB, i), l = u32(x + 0xa8);
      let n = r.esi = (m.u16(u32(x + 0xb0)) - 1) & 0xffff;
      if (i16(n) <= -1) continue;
      r.edi = l;
      for (; i16(n) > -1; r.esi = n = (n - 1) & 0xffff) {
        const e = c.X(l, 0x24, n);
        const y = m.u16(u32(e + 0xe)) - m.u16(DATE + 6) || m.i16(u32(e + 0xc)) - m.i16(DATE + 4);
        if (y < 0) { h('7124'); c.X(l, 0x10, n, 1, 1); }
      }
    }
    return many();
  });

  // ---- the leader of a league, told in the news (00629340) ----

  // 00621e20 (thiscall on the news; a club, a place, what happened; ret 0xc):
  // is its run of games lost (8) or won (0x10) one to tell: how long; the
  // place gets 1 or 3
  def(0x00621e20, 3, 'u32', (R, t, club, out, what) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a685b0);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi');
      if (club === 0) return 0;                                             // untested
      save(R, u32(E - 0x28), 'edi');
      const r = regs(R, { ebx: t, esi: club }), c = caller(R, S, r), comp = m.u32(u32(club + 0x30));
      if (comp === 0 || c.x(comp, 0x1c, 1) === 0) return 0;
      r.edi = comp;
      if (c.X(comp, 0x114) === 0) return 0;
      const row = () => c.A(0x007c3e50, c.under([club, 0], () => c.X(comp, 0x114)), club, 0);
      if (row() === 0) return 0;
      const e = r.edi = row();
      if (e === 0) return 0;
      for (const [bit, fn, kind, state] of [[0x800, 0x00423290, 1, 0], [0x1000, 0x004232e0, 3, 1]]) {
        if ((what & bit) === 0) continue;
        const many = () => m.u32(c.A(fn, e, u32(E - 0x20)));
        const n = many();
        m.w32(u32(E - 4), state);
        if (c.a(0x0061f240, t, club, kind, n) === 0) return 0;
        h('1ef9:' + kind);                                                  // untested
        m.w8(u32(out), kind);
        return many();
      }
      return 0;
    } finally { done(); }
  });

  // 0061f240 (thiscall on the news; a club, 1 or 3, how many; ret 0xc): is a
  // run of that many one to tell: more than a number drawn, [of how many,
  // from], by the club's state
  const STATE = { 0: 0, 3: 0, 0xa: 1, 0xb: 1, 4: 2, 7: 3, 6: 4, 5: 5 };
  const RUNS = { 1: [[6, 5], [5, 4], [4, 4], [4, 3], [3, 3], [3, 2]], 3: [[3, 2], [3, 3], [4, 3], [4, 4], [5, 4], [6, 5]] };
  def(0x0061f240, 3, 'u8', (R, t, club, way, n) => {
    const m = R.m, E = R.sp, M = u32(E - 0xf4);
    club = u32(club); way &= 0xff;
    const done = seh(R, E, 0x00a684fb);
    try {
      save(R, u32(E - 0xf8), 'esi');
      if (club === 0) return 0;                                             // untested
      save(R, u32(E - 0xfc), 'ebx', 'edi');
      const r = regs(R, { esi: club }), c = caller(R, u32(E - 0x104), r);
      const part = r.edi = c.A(PART, null, m.u8(0x00d0d314));
      c.A(0x0041e050, M);
      m.w32(u32(E - 4), 0);
      c.A(0x0041c5c0, M, club);
      const st = m.u8(u32(E - 0xb9)), was = m.u8(u32(E - 0xba)), never = [8, 9, 2, 1], team = () => c.A(0x0074d2e0, club);
      r.ebx = lo(r.ebx, st);
      m.w8(u32(E - 0xf8), st);
      let yes = false;
      if (!never.includes(st) && !never.includes(was) && team() !== 0 && part !== 0) {
        const p = c.A(0x00612b10, part, team()), o = RUNS[way] && RUNS[way][STATE[st]];
        if (p !== 0) r.esi = p;
        if (p !== 0 && o !== undefined) {
          h('runs:' + way + ':' + STATE[st]);
          if (i32(n) >= i32(c.A(RAND, RNG, o[0])) + o[1]) {
            h('f3e0');                                                      // untested
            const is = i8(c.A(0x0041c840, p, m.u32(u32(E - 0xf8)), m.u32(u32(E - (way === 1 ? 0xbc : 0xbb)))));
            yes = way === 1 ? is <= 0 : is >= 0;
          }
        }
      }
      m.w32(u32(E - 4), NONE);
      c.A(0x00420ef0, M);
      return yes ? 1 : 0;
    } finally { done(); }
  });

  // 006234c0 (thiscall on the news; a match's record, a club, two places;
  // ret 0x10): who scored its last goal of the match, and when: the minute to
  // the first place, the byte beside it to the second
  def(0x006234c0, 4, 'u32', (R, t, rec, club, at1, at2) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4c), w = (o, v) => m.w32(u32(S + o), v), b = (o, v) => m.w8(u32(S + o), v);
    const g = o => m.u32(u32(S + o)), gb = o => m.u8(u32(S + o));
    t = u32(t); rec = u32(rec); club = u32(club);
    const done = seh(R, E, 0x00a685c8);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'ebp', 'esi', 'edi');
      w(0x18, 0); b(0x13, 0); w(0x1c, 0); b(0x12, 0); w(0x20, t); w(0x14, 0xfffffffe);
      const r = regs(R, {}), c = caller(R, S, r);
      for (let i = 0; i8(i) < m.i8(u32(rec + 0x59c)); b(0x12, ++i)) {
        const e = u32(rec + 0xec + 0x18 * i8(i)), B = o => m.u8(u32(e + o)), D = o => m.u32(u32(e + o));
        r.ebx = lo(r.ebx, B(4)); r.ebp = D(8); r.esi = D(0x10); r.edi = D(0x14);
        // the event copied, and by value for 00620360
        const copy = to => {
          m.w32(to, 0x00bf5168);
          for (const o of [4, 5, 6, 0xc]) m.w8(u32(to + o), B(o));
          for (const o of [8, 0x10, 0x14]) m.w32(u32(to + o), D(o));
        };
        copy(u32(S + 0x28));
        const V = u32(S - 0x1c);
        w(0x24, V);
        w(0x48, 0);
        copy(V);
        const by = [0, 1, 2, 3, 4, 5].map(k => m.u32(u32(V + 4 * k)));
        const who = c.A(0x00620360, t, ...by, rec);
        if (m.u32(u32(rec + 0x14 + 8 * i8(B(4)))) === club && gb(0x2e) === 1 && i32(r.esi) > i32(g(0x14))) {
          h('35d7');
          w(0x1c, who); b(0x13, gb(0x34)); w(0x14, r.esi); w(0x18, r.edi);
        }
        w(0x48, NONE);
        w(0x28, 0x00ab534c);
      }
      m.w8(u32(at2), gb(0x13));
      m.w32(u32(at1), g(0x18));
      return g(0x1c);
    } finally { done(); }
  });

  // 0057f960 (thiscall on the message; ret 0x54): what it tells: the club,
  // another, five bytes, a number, four numbers of names, the club's state,
  // the goal; the manager, his nation's, the plans' word for the club
  def(0x0057f960, 21, 'none', (R, t, club) => {
    const m = R.m, E = R.sp, a = o => m.u32(u32(E + o));
    t = u32(t); club = u32(club);
    const w = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    const done = seh(R, E, 0x00a5acf8);
    try {
      save(R, u32(E - 0xc), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
      w(0x28, a(8));
      [[0x2c, 0xc], [0x2d, 0x10], [0x2e, 0x14], [0x2f, 0x18], [0x30, 0x1c], [0x75, 0x3c], [0x38, 0x40], [0x39, 0x44], [0x80, 0x54]]
        .forEach(([o, k]) => b(o, a(k)));
      w(0x34, a(0x20));
      m.w16(u32(t + 0x76), a(0x48));
      w(0x78, a(0x4c)); w(0x7c, a(0x50));
      m.w32(u32(E - 4), 0);
      w(0x24, club);
      const id = p => c.A(0x007ce5c0, vb(m, p, 4)), team = () => c.A(0x0074d2e0, club);
      w(0x84, id(c.A(0x0074f5b0, club, 1)));
      const part = c.A(PART, null, m.u8(0x00d0d315));
      m.w32(u32(E + 0x10), 0); m.w32(u32(E + 0xc), 0);
      b(0x74, c.A(0x006285f0, part, 0x80, club, u32(E + 0x10), u32(E + 0xc), u32(t + 0x3c)));
      const l = m.u32(u32(club + 0x1c)), first = m.i8(u32(l + 0x60)) > 0 ? c.X(u32(l + 0x58), 0x24, 0) : 0;
      w(0x40, c.A(0x0074f9c0, first));
      if (m.u32(u32(t + 0x40)) === 0) { h('fa75'); w(0x40, c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56)); }   // untested
      for (let i = 0; i < 4; i++) w(0x4c + 4 * i, a(0x2c + 4 * i));
      w(0x68, club);
      const home = m.u8(u32(t + 0x2e)) === 0, g = o => m.u8(u32(t + o));
      b(0x64, g(home ? 0x2c : 0x2d)); b(0x65, g(home ? 0x2d : 0x2c));
      m.w16(u32(t + 0x72), m.u16(DATE + 6)); m.w16(u32(t + 0x70), m.u16(DATE + 4));
      if (club === 0 || team() === 0) return;                               // untested
      const boss = () => m.u32(u32(team() + 0xb4));
      if (boss() !== 0 && id(boss()) !== 0) w(0x88, id(boss()));
    } finally { done(); }
  });
  // 0057fb60 (thiscall on the message; a stream; ret 4): written
  def(0x0057fb60, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o));
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t }));
    const byte = (...l) => l.forEach(o => c.A(0x00974400, s, m.u8(u32(t + o))));
    const place = x => (m.u8(u32(s + 8)) === 0 ? c.A(0x00414530, DB, x, s) : c.A(0x00974410, s, x !== 0 ? m.u32(u32(x + 8)) : NONE));
    const who = o => c.A(0x0072c4d0, DB, d(o), s, 0);
    c.A(0x007388a0, DB, d(0x24), s, 0, 0); c.A(0x007388a0, DB, d(0x28), s, 0, 0);
    byte(0x2c, 0x2d, 0x2e, 0x2f, 0x30);
    c.A(0x00974440, s, d(0x34));
    place(d(0x3c));
    byte(0x74);
    place(d(0x40));
    c.X(u32(t + 0x48), 4, s); c.X(u32(t + 0x60), 4, s);
    byte(0x75, 0x38, 0x39);
    c.A(0x00974410, s, m.u16(u32(t + 0x76)));
    who(0x78);
    c.A(0x00974440, s, d(0x7c));
    byte(0x80);
    who(0x84);
    return lo(who(0x88), 1);
  });

  // ---- small ones ----

  // 0056fea0 (thiscall on a message): the first of its club's own list
  def(0x0056fea0, 0, 'u32', (R, t) => {
    const m = R.m, l = m.u32(u32(u32(t) + 0x24));
    if (l === 0 || m.i8(u32(l + 0x60)) <= 0) return 0;
    return caller(R, R.sp, regs(R)).X(u32(l + 0x58), 0x24, 0);
  });
  // 00584ed0 (thiscall on a message; an offer; ret 4): whom it is of and the
  // two clubs; 00648e30 its number; 00580050, 005800b0 written, read
  def(0x00584ed0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    m.w32(u32(t + 0x20), m.u32(u32(o + 4))); m.w32(u32(t + 0x24), m.u32(u32(o + 8)));
    m.w32(u32(t + 0x28), c.A(0x00719ff0, o));
  });
  def(0x00648e30, 0, 'u32', R => lo16(eaxIn(R), 0xd4));
  def(0x00580050, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o));
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
    return c.a(0x0072c4d0, DB, d(0x20), s, 0) !== 0 && c.a(0x007388a0, DB, d(0x24), s, 0, 0) !== 0
      && c.a(0x007388a0, DB, d(0x28), s, 0, 0) !== 0 ? 1 : 0;
  });
  def(0x005800b0, 1, 'u32', (R, t, s) => {
    const E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 8), r);
    if (c.a(0x00741360, DB, u32(t + 0x20), s) === 0 || c.a(0x0073bf10, DB, u32(t + 0x24), s) === 0) return 0;   // untested
    r.esi = u32(t + 0x28);
    return c.a(0x0073bf10, DB, u32(t + 0x28), s) !== 0 ? 1 : 0;
  });
  // 0058bd40 (thiscall on a message; a stream; ret 4): written
  def(0x0058bd40, 1, 'u32', (R, t, s) => {
    const m = R.m, E = R.sp, d = o => m.u32(u32(t + o)), b = o => m.u8(u32(t + o));
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: s, edi: t }), c = caller(R, u32(E - 8), r);
    const match = x => (m.u8(u32(s + 8)) === 0 ? c.a(0x0040e1a0, DB, x, s) : c.a(0x00974440, s, x !== 0 ? m.u32(u32(x + 8)) : NONE)) !== 0;
    const ok = c.a(0x0072c4d0, DB, d(0x20), s, 0) !== 0 && match(d(0x24)) && match(d(0x28)) && c.a(0x00974440, s, d(0x2c)) !== 0
      && c.a(0x00974400, s, b(0x30)) !== 0 && c.a(0x00974400, s, b(0x31)) !== 0;
    return lo(r.eax, ok ? 1 : 0);
  });
  // 00751a90 (a place; ret 4): the pair of dates there taken away; 00751ac0
  // (thiscall on it) its end
  def(0x00751a90, 1, 'none', (R, _, at) => {
    const m = R.m, E = R.sp, p = m.u32(u32(at));
    save(R, E, 'esi', 'edi');
    if (p === 0) return;
    const c = caller(R, u32(E - 8), regs(R, { esi: p, edi: u32(at) }));
    c.A(0x00751ac0, p);
    c.A(0x009740b0, null, p);
    m.w32(u32(at), 0);
  });
  def(0x00751ac0, 0, 'none', (R, t) => { R.m.w32(u32(u32(t) + 8), DATE_VT); R.m.w32(u32(t), DATE_VT); });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayR4 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
