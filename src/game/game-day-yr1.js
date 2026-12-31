// W2C: the change of season (day 179 of 2004 on): the new players of a
// country, their clubs, and the places in the leagues given up and taken,
// ported from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md,
// section 28).
//
// Conventions as in game-day-sea.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Labels h(...): the block's address. Blocks no recorded pass has
// run are marked untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
  const { u32, i32, i16, i8, lo, lo16, div, vb, caller, regs, seh, f64, f32, wf32, w64, save, NONE } = S08.HELP;
  const { saveReg } = B;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const RNG = 0x00eee510, DATE = 0x00d54f98, YEAR = 0x00d54f9e, DATE_VT = 0x00ab53bc;
  const RAND = 0x00982790, PART = 0x009824d0, NEW = 0x009740c0, FREE = 0x00a3ff52, REALLOC = 0x00a3ff4c, GROW = 0x00401050;
  const CLUBS = 0x00d54ec8, CITIES = 0x00d54ed8, TEAMS = 0x00d54edc, NATIONS = 0x00d54ef4, PEOPLE = 0x00d54efc;
  const PERSON = 0x00722050, TEAM_OF = 0x0074d2e0, BIG = 0x1bf46;

  // the i-th of a table of the game (its two parts: +0xc for the first
  // [+0x14], then the list at +0), 0 past the end
  function nth(m, c, L, i) {
    if (i32(i) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, i);
    return i32(i) < m.i32(u32(m.u32(L) + 8)) ? c.X(m.u32(L), 0x24, i) : 0;
  }
  // one of a table by a draw
  function any(m, c, table) {
    const L = c.r.edi = m.u32(table);
    const i = c.A(RAND, RNG, m.u32(u32(m.u32(L) + 8)));
    return (c.r.edi = i32(i) < m.i32(u32(m.u32(L) + 8)) ? c.X(m.u32(L), 0x24, i) : 0);
  }

  // ---- how many young players a club wants ------------------------------------------

  // 00757390 (thiscall on a club; a number more, a byte; ret 4): how many
  // under 23 it lacks
  def(0x00757390, 1, 'u8', (R, t, more) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x18), r);
    r.ebx = lo(r.ebx, 0);
    const first = () => (m.i8(u32(t + 0x60)) > 0 ? c.X(u32(t + 0x58), 0x24, 0) : 0);
    let list = 0, own = true;
    for (const a of [0x00755b70, 0x00755c40, 0x00755be0]) {
      if (c.A(a, t) === 0) continue;
      list = c.A(a, t);
      own = a !== 0x00755b70;
      break;
    }
    if (list === 0 && own) list = first();
    r.esi = list; r.edi = 0;
    if (own) r.ebx = lo(r.ebx, 1);
    if (list === 0) return 0;
    let want = 0xc;
    if (i16(c.X(t, 0x38)) >= 0x7d0) { h('740b'); want = lo(0, div(i16(c.X(t, 0x38)), 0x7d0) + 0xc); }
    m.w8(u32(E - 5), want);
    m.w32(u32(E - 4), 0);
    let have = 0;
    if (own) {
      h('743e');
      const n = m.i16(u32(list + 0x64)), l = u32(list + 0x5c);
      r.ebx = lo16(r.ebx, n);
      if (n > 0) r.esi = l;
      for (let i = 0; i < n; i++) {
        r.edi = i;
        if (c.X(l, 0x24, i) === 0) continue;
        if (i8(c.X(vb(m, c.X(l, 0x24, i), 4), 0x28, 0)) < 0x17) m.w32(u32(E - 4), ++have);
      }
    } else { h('7491'); have = c.A(0x0074fe00, list); }
    have = u32(have + i8(more));
    m.w32(u32(E - 4), have);
    if (i16(have) >= i8(want)) return 0;
    if (m.i8(u32(t + 0x60)) <= 0) return 0;
    const l = r.esi = u32(t + 0x58);
    if (c.X(l, 0x24, 0) === 0) return 0;
    if (m.u32(u32(first() + 0x30)) === 0) return 0;
    if (c.x(m.u32(u32(first() + 0x30)), 0x1c, 1) === 0) return 0;
    h('750c');
    return u32(want - have) & 0xff;
  });

  // 00660610 (a club; ret 4): how good a place it is, 0xff for none
  def(0x00660610, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    save(R, E, 'esi');
    if (x === 0) return 0xff;                                               // untested
    save(R, u32(E - 4), 'edi');
    const r = regs(R, { esi: x }), c = caller(R, u32(E - 8), r);
    if (m.i8(u32(x + 0x60)) <= 0) return 0xff;                              // untested
    const l = r.edi = u32(x + 0x58), first = () => c.X(l, 0x24, 0);
    if (first() === 0) return 0xff;                                         // untested
    if (m.u32(u32(first() + 0x30)) === 0) return 0xff;                      // untested
    if (c.x(m.u32(u32(first() + 0x30)), 0x1c, 0) === 0) { h('06f6'); return 0xff; }
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    r.ebx = u32(div(i16(c.X(x, 0x38)), 0x1f4));
    const y = m.u32(u32(first() + 0x30));
    r.ebx = lo(r.ebx, r.ebx + m.u8(u32(y + 0x60)) + m.u8(u32(x + 0xa0)));
    if (i8(r.ebx) <= 0xa) { h('06cc'); return 0xff; }
    h('06d4');
    return (div(i8(c.A(0x00757390, x, 0)), 3) + r.ebx) & 0xff;
  });

  // 00660700 (thiscall on the manager; clubs, how many each wants, a player;
  // ret 0xc): the club for him, one less wanted there
  def(0x00660700, 3, 'u32', (R, t, clubs, wants, y) => {
    const m = R.m, E = R.sp;
    clubs = u32(clubs); wants = u32(wants);
    save(R, u32(E - 0x14), 'ebx');
    m.w32(u32(E - 8), t);
    m.w32(u32(E - 0x10), 0xffffd8f0); m.w32(u32(E - 0xc), 0); m.w32(u32(E - 0x14), 0);
    const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 0x18), r);
    if (u32(y) === 0) return 0;                                             // untested
    const p = c.A(PERSON, y);
    m.w32(u32(E - 4), p);
    if (p === 0) return 0;                                                  // untested
    save(R, u32(E - 0x18), 'ebp', 'esi', 'edi');
    c.esp = u32(E - 0x24);
    r.esi = clubs;
    const I = u32(E + 0xc);
    m.w32(I, 0);
    let best = 0, points = 0, at = 0;
    if (m.i32(u32(clubs + 8)) > 0) r.ebp = wants;
    for (let i = 0; i < m.i32(u32(clubs + 8)); m.w32(I, ++i)) {
      r.ebx = i; r.esi = clubs;
      const x = r.edi = c.X(clubs, 0x24, i);
      if (x === 0 || (c.X(wants, 0x24, i) & 0xff) === 0) continue;
      if (i16(c.A(0x00755de0, x, 0)) > 0x64) { h('0808'); continue; }
      r.esi = u32(i8(c.A(0x00660610, t, x)));
      r.esi = u32(r.esi + c.A(RAND, RNG, 0x50) - 0x28);
      const w = c.X(wants, 0x24, i);
      const level = m.u8(u32(x + 0xa1));
      r.ebx = lo(i, level);
      r.esi = u32(r.esi + i8(w));
      const away = Math.abs(i8(level) - div(i16(c.X(p, 8)), 0xa));
      r.esi = u32(r.esi - away);
      if (best === 0 || i32(r.esi) > points) {
        points = i32(r.esi); best = x; at = i;
        m.w32(u32(E - 0x10), points); m.w32(u32(E - 0x14), best); m.w32(u32(E - 0xc), at);
      }
    }
    r.edi = best;
    if (best === 0) return 0;
    h('0820');
    r.esi = m.u32(wants);
    const w = c.under([at, 1], () => c.X(wants, 0x24, at));
    c.X(wants, 0xc, lo(w, w - 1), at, 1);
    return best;
  });

  // ---- who gives up, and the new player who comes for him ---------------------------------

  // 00667570 (thiscall on the manager; a player, a nation, a flag; ret 0xc):
  // is there a new one for him in this nation
  def(0x00667570, 3, 'u8', (R, t, p, nation, asked) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); nation = u32(nation);
    const done = seh(R, E, 0x00a6a4f8);
    try {
      save(R, u32(E - 0x24), 'ebp', 'esi');
      const yes = u32(E - 0x21);
      m.w32(u32(E - 0x20), t);
      m.w8(yes, 0);
      if (p === 0) return 0;                                                // untested
      save(R, u32(E - 0x2c), 'ebx', 'edi');
      const r = regs(R, { ebp: 0, esi: p }), c = caller(R, u32(E - 0x34), r);
      const pb = () => vb(m, p, 4), q = () => vb(m, p, 8), rnd = n => c.A(RAND, RNG, n), best = () => i16(c.X(p, 8));
      if ((asked & 0xff) === 0) {
        if (c.X(pb(), 0x98) !== 0) return 0;
        if (c.x(pb(), 0x13c) !== 0) return 0;
        const days = r.ebx = c.A(0x00975770, DATE, c.X(pb(), 0xa0));
        const y = m.u16(YEAR) - 0x7d3;
        r.edi = u32(y === 0 ? 0xa : y === 1 ? rnd(u32(best())) + 0xa : y === 2 ? rnd(u32(best() + 0x5a)) : best() + 0x64);
        if (best() > 0x78 && i16(days) < 0x64) {
          h('7688');
          // _CIpow(x, y) (00a40170) on a real PC (D5): x * x exactly
          const square = () => {
            const x = best() - 0x78;
            m.w32(u32(E + 0xc), x); w64(m, u32(E - 0x1c), x);
            if (f64(m, 0x00ab5ec0) !== 2) no(0x006676a7);
            return x * x;
          };
          const top = f64(m, 0x00bee838);
          const v = square() > top ? top : square();
          r.edi = u32(r.edi + c.ftol(0x006676ea, v));
        }
        if (i32(r.edi) >= 0x12c) { h('76f4'); r.edi = 0x12c; }
        const d = i16(days);
        m.w32(u32(E + 4), d);
        if (d < i32(r.edi)) return 0;
        h('7708');
        if (c.A(0x0075ee30, q()) !== 0 && m.u16(u32(c.A(0x0075ee30, q()) + 8)) !== 0) {
          h('7738');
          const V = u32(E - 0x1c), J = u32(E + 0xc);
          m.w32(u32(V + 4), 0); m.w16(u32(V + 8), 0); m.w32(V, 0x00af5db4); m.w16(u32(V + 0xc), 0);
          m.w32(u32(E - 4), 0);
          const part = r.ebx = c.A(PART, null, m.u8(0x00d0d310));
          c.A(0x0067b6f0, part, q(), V, 1);
          m.w32(J, 0);
          for (let i = 0; i16(i) < m.i16(u32(V + 8)); m.w32(J, ++i)) {
            const e = r.ebp = c.X(V, 0x24, i);
            if (e === 0) continue;                                          // untested
            const j = r.edi = c.A(0x0067b570, part, e, pb(), 0);
            if (j === 0) { h('77bd'); c.A(0x0067b830, part, pb(), e); continue; }
            if (i16(c.X(p, 0x10)) >= Math.imul(d, 5)) { h('7808'); continue; }
            h('77e7');
            c.A(0x0067b830, part, pb(), e);
            m.w32(u32(j + 0x14), NONE); m.w32(u32(j + 0xc), 0);
          }
          r.ebp = 0;
          const left = m.u16(u32(c.A(0x0075ee30, q()) + 8));
          if (left === 0) m.w32(u32(E - 4), NONE);
          c.A(0x004ee2f0, V);
          if (left !== 0) { h('7837'); return 0; }
        }
        h('7860');
        if (m.u8(u32(q() + 0x54)) !== 0) return 0;
        if (c.x(pb(), 0x148) !== 0) return 0;
        if ((m.u8(u32(pb() + 0x10)) & 1) !== 0) {
          h('7894');
          if (c.A(0x00660390, t, pb()) !== 0) return 0;
          m.w8(u32(pb() + 0x10), m.u8(u32(pb() + 0x10)) & 0xfe);
        }
        if (c.x(pb(), 0x154) !== 0) return 0;
      }
      h('78d5');
      let take = false;
      const his = c.X(pb(), 0x60);
      r.edi = nation;
      if (his === nation && rnd(0x2ee) !== 0) take = true;
      else if (c.X(pb(), 0x64) === nation && rnd(0x32) === 0) take = true;
      else {
        if (m.u32(u32(c.X(pb(), 0x60) + 0x8c)) === m.u32(u32(nation + 0x8c))) {
          h('7949');
          const b = r.esi = pb();
          const x = r.esi = c.A(0x0053e400, c.X(b, 0x60));
          const z = c.A(0x0053e400, nation);
          r.esi = x !== z ? 0x32 : 5;
          take = rnd(r.esi) === 0;
        }
        if (!take) take = rnd(0x2710) === 0;
      }
      if (take) { h('799a'); m.w8(yes, 1); }
      return m.u8(yes);
    } finally { done(); }
  });

  // 00663340 (thiscall on the manager; a player, a flag; ret 8): a young
  // player made after him
  def(0x00663340, 2, 'u32', (R, t, old, keep) => {
    const m = R.m, E = R.sp;
    t = u32(t); old = u32(old); keep &= 0xff;
    const done = seh(R, E, 0x00a6a41a);
    try {
      save(R, u32(E - 0x2c), 'ebp');
      m.w32(u32(E - 0x20), t);
      if (old === 0) return 0;                                              // untested
      save(R, u32(E - 0x30), 'ebx', 'esi');
      const r = regs(R, { ebp: old }), c = caller(R, u32(E - 0x38), r);
      const S4 = u32(E - 4), I = u32(E - 0x28), J = u32(E - 0x24), D = u32(E - 0x1c), Q = u32(E - 0x14);
      const rnd = n => c.A(RAND, RNG, n);
      const plus = (n, k) => { const v = rnd(n); return lo(v, v + k); };
      const range = (a, b) => c.A(0x00461360, RNG, a, b);
      const age = plus(3, 0xf) & 0xff;
      r.ebx = age;
      m.w8(u32(E - 0x29), age);
      const mem = c.A(0x0071d440, null, 0x16c);
      m.w32(J, mem);
      m.w32(S4, 0);
      const pl = r.esi = mem !== 0 ? c.A(0x0076e5f0, mem, 1) : 0;
      m.w32(S4, NONE);
      if (pl === 0) return 0;                                               // untested
      save(R, u32(E - 0x38), 'edi');
      c.esp = u32(E - 0x3c);
      const ob = () => vb(m, old, 4), pb = () => vb(m, pl, 4), land = () => c.X(ob(), 0x60);
      const w = o => i16(c.X(pl, o)), b = o => i8(c.X(pl, o));
      c.X(pl, 0x194, c.X(old, 0x80));
      if (keep !== 0) {
        h('33fd');
        r.edi = m.u32(pb());
        c.X(pb(), 0x134, c.X(ob(), 0xac));
      } else {
        h('342e');
        const k = r.edi = c.A(0x0071d440, null, 0x14);
        if (k === 0) return 0;                                              // untested
        m.w32(k, 0x00bfcb10);
        for (let o = 0x13; o >= 0xc; o--) m.w8(u32(k + o), 0);
        c.X(pb(), 0x134, k);
        c.A(0x00760c50, vb(m, pl, 8), DATE, RNG);
        m.w32(u32(k + 8), c.X(m.u32(m.u32(0x00d54f00)), 4, k));
      }
      c.X(pb(), 0x1e8, 1);
      c.X(pb(), 0x10c, 0);
      c.X(pb(), 0x110, 0);
      c.A(0x00769f00, pl, 0);
      m.w16(I, m.u16(YEAR));
      const day = rnd(0x16d);
      m.w16(u32(D + 4), day);
      r.edi = DATE_VT;
      m.w32(D, DATE_VT);
      m.w16(J, i8(age));
      m.w16(u32(D + 6), m.u32(I) - i8(age));
      m.w32(S4, 1);
      c.X(pb(), 0x120, D);
      m.w32(S4, NONE);
      m.w32(D, DATE_VT);

      // how good he may get, by the size and the standing of his country
      const low = () => { const v = range(0x3c, 0x8c); if (i16(v) > i16(r.edi)) { h('385e'); r.edi = v; } };
      if (land() !== 0 && m.u8(u32(land() + 0xbf)) === 0) {
        h('3594');
        const size = r.ebx = m.u32(u32(land() + 0xcc));
        m.w32(I, div(i32(size), 0x1c2));
        wf32(m, I, m.i32(I));
        if (m.i8(u32(land() + 0xa7)) > 0) {
          h('35e5');
          const n = m.i8(u32(land() + 0xa7));
          const x = f32(m, I) * f64(m, 0x00adb7d8);
          m.w32(I, n);
          wf32(m, I, x / n);
        } else { h('3628'); wf32(m, I, f32(m, I) * f64(m, 0x00becc58)); }
        if (f32(m, I) < f64(m, 0x00ab62b8)) { h('3647'); wf32(m, I, 1); }
        else if (f32(m, I) > f64(m, 0x00adb7d8)) { h('3662'); wf32(m, I, 10); }
        const rare = (k, ra) => rnd(c.ftol(ra, f32(m, I) * f32(m, k))) === 0;
        if (rare(0x00bfcb9c, 0x00663679)) { h('3688'); r.edi = range(0xb4, 0xc8); }
        else if (rare(0x00ae521c, 0x006636a6)) { h('36b5'); r.edi = range(0xa0, 0xb4); }
        else if (rare(0x00bfcb98, 0x006636d0)) { h('36df'); r.edi = range(0x78, 0xb4); }
        else if (rare(0x00adb5d0, 0x006636f7)) { h('370b'); r.edi = range(0x78, 0xa0); }
        else if (rnd(0xa) === 0) { h('3724'); r.edi = range(0x64, 0xa0); }
        else { h('372d'); r.edi = range(rnd(5) === 0 ? 0x3c : 0xa, 0x78); }
        if (i16(r.edi) < 0x64 && i32(size) < 0xfa) { h('3848'); low(); }
      } else {
        h('3761');
        if (rnd(0x6c) === 0) { h('3776'); r.edi = u32(rnd(0x14) + 0xb4); }
        else if (rnd(0x2d) === 0) { h('379a'); r.edi = range(0xa0, 0xb4); }
        else if (rnd(0xf) === 0) { h('37b6'); r.edi = range(0x78, 0xb4); }
        else if (rnd(0xa) === 0) { h('37cf'); r.edi = range(0x78, 0xa0); }
        else if (rnd(5) === 0) { h('37e8'); r.edi = range(0x64, 0xa0); }
        else { h('37f1'); r.edi = range(rnd(3) === 0 ? 0x64 : 0xa, 0x78); }
        if (i16(r.edi) < 0x64 && land() !== 0 && m.i32(u32(land() + 0xcc)) < 0xfa) { h('3848b'); low(); }
      }
      c.X(pl, 0x180, r.edi);
      c.X(pb(), 0x1e4, 0);

      // how good he is now: a part of it, by a draw; no more than half of it
      // (00adb638), nor than ten for each year over five
      r.ebx = lo(r.ebx, rnd(0xa));
      if (land() !== 0 && m.u8(u32(land() + 0xbf)) === 0 && i8(r.ebx) > 5) { h('38c4'); r.ebx = lo(r.ebx, 5); }
      const part = (k, ra) => { const v = w(8); m.w32(I, v); return c.ftol(ra, v * f64(m, k)); };
      const k = u32(i8(r.ebx)), go = k > 8 ? 0x00663984 : imm(0x006645f0 + 4 * k, 4);
      h('now:' + go.toString(16));
      if (go === 0x006638d9) r.edi = range(1, u32(w(8)));
      else if (go === 0x006638f7) r.edi = range(1, part(0x00ab6d28, 0x00663914));
      else if (go === 0x00663928) r.edi = range(1, part(0x00adb628, 0x00663945));
      else if (go === 0x00663956) r.edi = range(1, part(0x00ab5ec8, 0x00663973));
      else {
        const v = i32(part(0x00adb638, 0x006639a1));
        r.ebx = u32(Math.min(v, 1));
        r.edi = u32(rnd(u32(Math.max(v, 1) - i32(r.ebx))) + r.ebx);
      }
      const now = r.ebx = u32(i16(r.edi));
      m.w32(I, now);
      w64(m, Q, i32(now));
      const top = w(8);
      m.w32(I, top);
      if (top * f64(m, 0x00adb638) > i32(now)) { h('39f4'); r.edi = part(0x00adb638, 0x00663a11); }
      else if (i32(now) > (i8(age) - 5) * 10) { h('3a26'); r.edi = u32(Math.imul(m.u32(J), 5) - 0x19 << 1); }
      c.X(pl, 0x17c, r.edi);
      r.ebx = m.u32(pl);
      const have = r.edi = u32(i16(r.edi));
      for (const [slot, ra] of [[0x18c, 0x00663a5d], [0x184, 0x00663a85]]) {
        r.ebx = m.u32(pl);
        const v = w(8) + i32(have);
        m.w32(J, v);
        c.X(pl, slot, c.ftol(ra, v * f64(m, 0x00bfcb90)));
      }
      c.X(pl, 0x188, 1);
      const id = m.u32(0x00d54f70);
      m.w32(0x00d54f70, id + 1);
      m.w32(u32(pb() + 4), id);
      c.A(0x0072e3d0, CLUBS, pb());
      const vt = () => { r.edi = m.u32(pb()); };
      vt(); c.X(pb(), 0x124, land());
      vt(); c.X(pb(), 0x128, c.X(ob(), 0x64));
      for (const [kind, slot] of [[0xf, 0x114], [0x10, 0x118]]) {
        const n = c.X(pb(), 0x60);
        vt();
        c.X(pb(), slot, c.A(0x00732280, CLUBS, n, kind, 1, 0));
      }
      c.X(pb(), 0x11c, 0);

      // what he is like
      const is = a => c.a(a, pl) !== 0, put = (a, v) => c.A(a, pl, v);
      const more = (a, o, n) => { r.ebx = c.X(pl, o) & 0xff; r.ebx = (r.ebx + rnd(n)) & 0xff; put(a, r.ebx); };
      const less = (a, o, n) => { r.ebx = c.X(pl, o) & 0xff; r.ebx = (r.ebx - rnd(n)) & 0xff; put(a, r.ebx); };
      let v;
      if (w(8) > 0x64 && (b(0x9c) >= 0xf || b(0x98) >= 0xf)) {
        h('3bd3');
        v = rnd(3) !== 0 ? plus(0xb, 0xa) : rnd(3) !== 0 ? plus(0x10, 5) : plus(7, 0xe);
      } else v = rnd(4) !== 0 ? plus(0xb, 8) : plus(0x10, 5);
      put(0x00607e70, v);
      if (b(0xb8) > 0xf) less(0x00607e70, 0xb8, 4);
      else if (b(0xb8) < 5) more(0x00607e70, 0xb8, 0xa);
      else if (b(0xb8) < 0xa) more(0x00607e70, 0xb8, 8);
      if (b(0xb8) > 0x12) v = plus(7, 0xe);
      else if (b(0xb8) > 0xf) v = plus(0xa, 0xb);
      else if (b(0xb8) > 0xa) v = plus(0xa, 8);
      else if (b(0xb8) < 5) v = plus(8, 3);
      else if (rnd(4) !== 0) v = plus(7, 8);
      else v = rnd(4) !== 0 ? plus(0x10, 5) : plus(0xb, 5);
      put(0x00607eb0, v);
      const C0 = 0x00607ef0;
      if (b(0x84) >= 0xf && rnd(5) !== 0) {
        h('3d8e');
        r.edi = u32(w(8));
        put(C0, i32(r.edi) > i32(rnd(0x14) + 0x64) ? plus(0xb, 0xa) : plus(0x10, 5));
      } else {
        if (b(0x8c) >= 0xf) v = rnd(0xa) !== 0 ? plus(0xb, 0xa) : plus(0xd, 8);
        else v = b(0x94) >= 0xf && rnd(0xa) !== 0 ? plus(0xd, 8) : plus(0x10, 5);
        put(C0, v);
        if (b(0xc0) < 8) more(C0, 0xc0, 0xa);
        if (b(0xc0) < 0xa) {
          if (w(8) > 0x78) { h('3e8a'); more(C0, 0xc0, 6); }
          else if (w(8) > 0x50) { h('3ea1'); more(C0, 0xc0, 5); }
        }
      }
      const held = x => { m.w8(I, i8(x) < 1 ? 1 : i8(x) > 0x14 ? 0x14 : x); };
      r.ebx = rnd(5);
      r.ebx = lo(r.ebx, r.ebx - rnd(5));
      r.ebx = lo(r.ebx, r.ebx + c.X(pl, 0xc0));
      held(r.ebx);
      put(0x0065dc50, m.u32(I));
      let to = 0xfb;
      const mark = x => { to = x; r.ebx = lo(r.ebx, x); };
      mark(0xfb);
      if (b(0x8c) >= 0xf) { mark(0); if (b(0xac) >= 0xf) mark(5); }
      else if (b(0x94) >= 0xf || b(0x90) >= 0xf) { mark(0xfe); if (b(0xac) >= 0xf) mark(3); }
      else if (is(0x00411dd0)) mark(3);
      else if (is(0x00411e70)) { mark(0xfe); if (is(0x00411ed0)) mark(3); }
      h('to:' + to);
      r.ebx = rnd(u32(i8(to) * 3));
      r.ebx = lo(r.ebx, r.ebx + rnd(0x14));
      m.w8(I, r.ebx);
      const speed = i8(r.ebx);
      const least = b(0x8c) >= 0xf && b(0xac) >= 0xf ? 8 : b(0x84) >= 0xf ? 5 : b(0x94) >= 0xf && b(0xac) >= 0xf ? 5 : 1;
      h('least:' + least);
      if (speed < least) m.w8(I, least); else held(speed);
      put(0x0065dbd0, m.u32(I));
      const X11C = 0x0065dcd0, X15C = 0x005d5d80, X13C = 0x0065db90, X140 = 0x0065db50;
      if ((b(0x90) >= 0xf || b(0x8c) >= 0xf) && rnd(4) !== 0) v = plus(0xe, 7);
      else v = rnd(4) !== 0 ? plus(0x10, 5) : plus(0x14, 1);
      put(X11C, v);
      if (b(0x11c) > 0xf) less(X11C, 0x11c, 5);
      else if (b(0x11c) < 8) more(X11C, 0x11c, 0xa);
      if ((b(0x8c) >= 0xf || b(0x90) >= 0xf) && rnd(4) !== 0) v = plus(0xb, 9);
      else if (rnd(4) !== 0) v = plus(0x10, 5);
      else v = b(0x9c) >= 0xf || is(0x00411e50) ? plus(0x14, 1) : plus(0x12, 3);
      put(X15C, v);
      if (b(0x15c) > 0xf && rnd(3) === 0) less(X15C, 0x15c, 4);
      else if (b(0x15c) < 6) more(X15C, 0x15c, 0xa);
      else if (b(0x15c) < 0xa) more(X15C, 0x15c, 5);
      put(X13C, plus(0x14, 1));
      if (b(0x13c) > 0xf) less(X13C, 0x13c, 8);
      else if (b(0x13c) < 5) more(X13C, 0x13c, 8);
      else if (b(0x13c) < 0xa) more(X13C, 0x13c, 6);
      if (b(0x13c) < 0xa && b(0x15c) > 0xf) { h('42cd'); more(X13C, 0x13c, 5); }
      put(X140, plus(0x14, 1));
      if (b(0x140) > 0xf) less(X140, 0x140, 0xa);
      else if (b(0x140) < 5) more(X140, 0x140, 6);
      if ((b(0x8c) >= 0xf || b(0x90) >= 0xf) && b(0x140) < 0xa) { h('438d'); more(X140, 0x140, 5); }
      if (b(0x104) > 0xf && b(0x140) < 0xa) { h('43cd'); more(X140, 0x140, 5); }
      if (b(0xfc) > 0xf) less(0x0065dc90, 0xfc, 8);
      else if (b(0xfc) > 0xa) less(0x0065dc90, 0xfc, 5);
      if (b(0x108) > 0xf) less(0x0065dc10, 0x108, 0xa);
      else if (b(0x108) > 0xa) less(0x0065dc10, 0x108, 8);
      if (b(0x108) > 0xf) less(0x0065dc10, 0x108, 8);
      c.A(0x007cb630, c.under([pl], () => c.A(0x007caf70, null)), pl);
      const him = c.A(0x007ce5c0, pb());
      c.A(0x00785f60, c.under([him], () => c.A(0x00785590, null)), him);
      // a town of his country
      if (c.X(pb(), 0x60) !== 0) {
        for (let i = 0; ; i++) {
          const L = m.u32(CITIES);
          if (i >= m.i32(u32(m.u32(L) + 8))) break;
          r.edi = i;
          const x = r.ebx = nth(m, c, L, i);
          if (x === 0) continue;                                            // untested
          const of = r.ebp = m.u32(u32(x + 0x20));
          if (of === 0 || c.X(pb(), 0x60) !== of || rnd(3) === 0) continue;
          h('4578');
          m.w32(u32(vb(m, pl, 8) + 0x1c), x);
          break;
        }
      }
      m.w8(u32(pb() + 0x10), m.u8(u32(pb() + 0x10)) & 0xfe);
      m.w8(u32(pb() + 0x10), m.u8(u32(pb() + 0x10)) | 8);
      if (keep !== 0) c.A(0x00660d00, t, vb(m, m.u32(u32(E + 4)), 4), 1);
      return c.A(0x007ce5c0, pb());
    } finally { done(); }
  });

  // 0066a720 (thiscall on the manager; a new player, his club; ret 8): the
  // contract, and the clubs and the town he likes
  def(0x0066a720, 2, 'none', (R, t, p, club) => {
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club);
    const done = seh(R, E, 0x00a6a643);
    try {
      save(R, u32(E - 0x34), 'ebp', 'esi');
      if (p === 0) return;                                                  // untested
      save(R, u32(E - 0x3c), 'ebx', 'edi');
      const r = regs(R, { ebp: 0, esi: p, edi: DATE_VT }), c = caller(R, u32(E - 0x44), r);
      const S4 = u32(E - 4), D = u32(E - 0x28), Y = u32(E - 0x34), I = u32(E + 4), K = u32(E - 0x2c);
      const pb = () => vb(m, p, 4), q = () => vb(m, p, 8), rnd = n => c.A(RAND, RNG, n), nat = () => c.X(pb(), 0x60);
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      m.w32(S4, 0); m.w32(K, 0);
      const x0 = c.A(0x00995b80, DATE, u32(E - 0x18), 0x16d);
      m.w32(Y, DATE_VT);
      m.w16(u32(Y + 4), m.u16(u32(x0 + 4))); m.w16(u32(Y + 6), m.u16(u32(x0 + 6)));
      m.w8(S4, 2);
      c.X(pb(), 0x12c, Y);
      m.w8(S4, 0);
      const likes = c.A(0x00761720, q(), 1);
      r.ebx = club;
      m.w32(Y, likes);
      const love = (x, v) => c.A(0x0079adf0, likes, x, v, 0), hate = (x, v) => c.A(0x0079af10, likes, x, v, 0);

      // a town of either of his countries, drawn a hundred times
      const his = x => {
        r.ebx = m.u32(u32(x + 0x20));
        if (r.ebx === nat()) return true;
        r.ebx = m.u32(u32(x + 0x20));
        return r.ebx === c.X(pb(), 0x64);
      };
      const town = x => m.w32(u32(q() + 0x1c), x);
      // a club that may be a favourite: one of a few draws, the nearer to his
      // town the likelier. few: how the draw is made; at: where its weight is
      const fits = (x, by, draws, at) => {
        if (c.A(0x00755a00, x) === 0) return false;
        let big = false;
        if (c.a(0x0075baa0, m.u32(u32(x + 0x9c)), pb()) === 0) {
          r.ebx = u32(rnd(0x2710) + 0x1770);
          big = i16(c.A(0x00754570, x)) > i32(r.ebx);
        }
        if (!big) {
          for (let k = 0; k < 2; k++) {
            r.ebx = m.u32(u32(x + 0x9c));
            if (r.ebx !== nat()) return false;
          }
        }
        r.ebx = m.u32(u32(q() + 0x1c));
        r.ebx = c.A(0x00781960, r.ebx, c.A(0x00755a00, x));
        r.ebp = m.u32(u32(q() + 0x1c));
        if (c.A(0x00755a00, x) !== r.ebp) {
          let v = u32(div(i16(c.A(0x00754570, x)), by));
          for (let k = 0; k < draws; k++) v = rnd(v);
          if (i32(r.ebx) >= i32(v)) return false;
        }
        m.w8(at, rnd(0x33) + 0x32);
        return c.x(pb(), 0x1b0, x) === 0;
      };
      const favourite = (times, by, draws, at) => {
        for (let i = 0; i < times; i++) {
          m.w32(I, i);
          const x = any(m, c, TEAMS);
          if (!fits(x, by, draws, at)) continue;
          h('love:' + times + ':' + draws);
          love(x, m.u32(at));
          return;
        }
        m.w32(I, times);
        h('none:' + times + ':' + draws);
      };

      if (club === 0) {
        h('b121');
        m.w32(I, 0);
        for (let i = 0; ; i++, m.w32(I, i)) {
          if (i === 0x64) return;
          const x = any(m, c, CITIES);
          if (his(x)) { town(x); break; }
        }
        favourite(0x64, 0x14, 2, u32(E + 8));
        return;
      }
      r.edi = pb();
      m.w32(I, m.u32(club));
      const of = c.under([DATE, NONE, 0], () => c.A(0x00755b70, club));
      c.X(club, 0x2c, r.edi, 1, of, DATE, NONE, 0);
      const mem = c.A(NEW, null, 0x68);
      m.w32(I, mem);
      m.w8(S4, 3);
      const k = r.edi = mem !== 0 ? c.A(0x00522ca0, mem) : 0;
      m.w8(S4, 0);
      if (k === 0) return;                                                  // untested
      m.w32(u32(k + 8), club);
      c.A(0x00763e60, k, 6);
      if (i8(c.X(pb(), 0x28, 0)) < 0x11) { h('a855'); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 1); }
      else {
        h('a865');
        const d1 = r.ebp = c.X(pb(), 0x5c, u32(E - 0x20));
        m.w8(S4, 4);
        const d2 = c.X(pb(), 0x5c, u32(E - 0x18));
        m.w32(I, d2);
        const y = (m.u16(YEAR) + 1) & 0xffff;
        m.w8(S4, 5);
        const v1 = c.under([y, 0], () => c.A(0x00976160, d1));
        const v2 = c.under([v1, y, 0], () => c.A(0x00976110, d2));
        c.A(0x009773e0, D, v2, v1, y, 0);
        m.w8(S4, 0);
      }
      c.X(k, 0x60, q());
      m.w16(u32(k + 0x22), m.u16(u32(D + 6))); m.w16(u32(k + 0x20), m.u16(u32(D + 4)));
      c.A(0x0075ef70, q(), k);
      m.w32(u32(p + 0x8c), c.X(club, 8));
      const strict = c.a(0x007541e0, club, 1) !== 0;
      r.edi = BIG;
      if (strict && c.a(0x007227f0, pb()) === 0) { h('a934'); c.X(pb(), 0x128, nth(m, c, m.u32(NATIONS), BIG)); }
      r.edi = m.u32(u32(club + 0x9c));

      const picks = () => {
        const id = c.X(nat(), 8);
        const pair = (a, z) => {
          const get = n => c.A(0x0040f330, m.u32(TEAMS), n);
          const x = c.under([0x64, 0], () => get(a));
          r.ebx = likes;
          love(x, 0x64);
          r.edi = get(z);
          hate(r.edi, c.under([0], () => rnd(0x64)));
        };
        if (id === 0x315 && rnd(3) === 0) { h('aaeb'); pair(0x621, 0x622); return; }
        if (c.X(nat(), 8) === 0x311 && rnd(5) === 0) { h('ab67'); pair(0x622, 0x621); return; }
        if (rnd(3) !== 0) return;
        r.edi = club;
        r.ebx = rnd(u32(i16(c.A(0x00754570, club))));
        if (i32(r.ebx) > i32(rnd(0xbb8))) {
          // his own club, and one it does not like
          h('abd3');
          const v = lo(0, rnd(0x33) + 0x32);
          r.ebx = v;
          m.w8(I, v);
          const by = r.ebp = m.u32(I);
          love(club, by);
          r.ebx = u32(i8(v) * 10);
          for (let i = 0; m.w32(I, i), i < i32(r.ebx); i++) {
            const x = any(m, c, TEAMS);
            if (c.a(0x00752d10, x, club) === 0 && c.a(0x00752d10, club, x) === 0) continue;
            if (c.x(pb(), 0x1ac, x) !== 0) continue;
            h('ac72');
            hate(x, by);
            if (rnd(2) !== 0) return;
          }
          return;
        }
        r.ebp = 0;
        if (m.u32(u32(q() + 0x1c)) !== 0) { h('acbd'); favourite(0x3e8, 0x19, 3, K); return; }
        h('aea0');
        for (let i = 0; i < 0xa; i++) {
          r.ebp = i;
          const x = any(m, c, TEAMS);
          r.ebx = m.u32(u32(x + 0x9c));
          if (r.ebx !== nat() && r.ebx !== nat()) continue;
          m.w8(I, rnd(0x65));
          if (c.x(pb(), 0x1b0, x) !== 0) continue;
          h('af38');
          love(x, m.u32(I));
          return;
        }
      };
      if (nat() === r.edi) {
        if (c.A(0x00755a00, club) !== 0) {
          if (rnd(3) !== 0) { h('a9ac'); town(c.A(0x00755a00, club)); }
          else {
            h('a9c2');
            r.ebp = m.u32(K);
            for (let i = 0x64; i > 0; i--) {
              m.w32(I, i);
              const x = any(m, c, CITIES);
              if (his(x)) r.ebp = x;
            }
            m.w32(I, 0);
            if (r.ebp !== 0) town(r.ebp);
          }
        } else {
          h('aa46');
          for (let i = 0; i < 0x64; i++) {
            r.ebp = i;
            const x = any(m, c, CITIES);
            if (his(x)) { town(x); break; }
          }
        }
        picks();
      } else {
        h('af43');
        for (let i = 0; i < 0x64; i++) {
          r.ebp = i;
          const x = any(m, c, CITIES);
          if (!his(x)) continue;
          town(x);
          favourite(0x64, 0x14, 2, K);
          break;
        }
      }
      if (c.a(0x007541e0, club, 1) !== 0 && c.x(pb(), 0xb0, BIG) === 0) {
        h('ae65');
        const n = c.under([9, 0xf], () => c.A(0x00418180, m.u32(NATIONS), BIG));
        c.A(0x00761d90, q(), n, 9, 0xf);
      }
    } finally { done(); }
  });

  // 0066be00 (thiscall on the manager; a nation; ret 4): the new players of a
  // country for a new season
  def(0x0066be00, 1, 'none', (R, t, nation) => {
    const m = R.m, E = R.sp;
    t = u32(t); nation = u32(nation);
    const done = seh(R, E, 0x00a6a78b);
    try {
      save(R, u32(E - 0x218), 'edi');
      m.w32(u32(E - 0x218), t);
      if (nation === 0) return;                                             // untested
      save(R, u32(E - 0x21c), 'ebp', 'esi');
      const r = regs(R, { edi: 0 }), c = caller(R, u32(E - 0x224), r);
      const S4 = u32(E - 4), rnd = n => c.A(RAND, RNG, n);
      const O = u32(E - 0x17c);                                             // a player of its own, never in the game
      c.A(0x0076e5f0, O, 1);
      m.w32(S4, 0);
      // lists: a table, the data, how many
      const list = (o, vt, size) => {
        const a = u32(E + o), at = u32(a + 8);
        m.w32(a, vt); m.w32(u32(a + 4), 0);
        if (size === 1) m.w8(at, 0); else m.w32(at, 0);
        return {
          a, vt, small: size === 1,
          get n() { return size === 1 ? m.i8(at) : m.i32(at); },
          set n(v) { if (size === 1) m.w8(at, v); else m.w32(at, v); },
          get data() { return m.u32(u32(a + 4)); },
          set data(v) { m.w32(u32(a + 4), v); },
        };
      };
      const fresh = list(-0x1fc, 0x00aeb96c, 4), short = list(-0x1e0, 0x00ae4450, 4), to = list(-0x214, 0x00ae4450, 4);
      const told = list(-0x208, 0x00ab6028, 1), wants = list(-0x1ec, 0x00bfca34, 4);
      const people = r.ebp = m.u32(PEOPLE);
      r.esi = 0x00ab6028;
      m.w8(S4, 5);
      if (people === 0) no(0x0066beab);
      save(R, u32(E - 0x224), 'ebx');
      c.esp = u32(E - 0x228);
      const teams = r.ebx = m.u32(TEAMS);
      if (teams === 0) no(0x0066bf0b);
      const CL = u32(E - 0x1d4), LANDS = u32(E - 0x1d0), IX = u32(E - 0x1f0);
      m.w32(CL, teams);
      m.w32(LANDS, m.u32(NATIONS));
      if (m.u32(NATIONS) === 0) no(0x0066bf51);
      const d = c.A(0x00995b80, DATE, u32(E - 0x188), 0x1f4);
      m.w16(u32(vb(m, O, 8) + 0x46), m.u16(u32(d + 6))); m.w16(u32(vb(m, O, 8) + 0x44), m.u16(u32(d + 4)));

      // the countries of a new one, and him on the list
      const settle = y => {
        if (c.X(y, 0x60) !== nation) {
          const v = rnd(0x32);
          h('c06c:' + Math.min(v, 2));
          if (v > 1) c.X(y, 0x124, nation);
          else if (c.X(y, 0x64) === 0) {
            if (v === 0) {
              r.edi = m.u32(y);
              c.X(y, 0x128, c.X(y, 0x60));
              c.X(y, 0x124, nation);
              r.edi = 0;
            } else c.X(y, 0x128, nation);
          }
        }
        if (c.X(y, 0x60) !== 0 && c.X(c.X(y, 0x60), 8) === 0x31c && c.X(y, 0x64) === 0 && rnd(6) === 0) {
          h('c10e');
          c.X(y, 0x128, nth(m, c, m.u32(NATIONS), BIG));
        }
        c.A(0x00453180, fresh.a, y);
      };
      for (let i = 0; ; i++) {
        const L = m.u32(people);
        if (i >= m.i32(u32(L + 8))) break;
        r.ebx = i;
        const x = r.esi = c.X(L, 0x24, i);
        if (x === 0 || c.x(x, 0x144) !== 0) continue;
        const p = r.esi = c.A(PERSON, x);
        if (p === 0 || c.a(0x00667570, t, p, nation, 0) === 0) continue;
        const y = r.esi = c.A(0x00663340, t, p, 1);
        if (y !== 0) settle(y);
      }
      // and of those who gave up before
      const gone = r.ebp = u32(t + 0x2c), names = u32(t + 0x6c);
      for (let i = m.i16(u32(t + 0x34)) - 1; m.w32(IX, i), i >= 0; i--) {
        if (i < 0) break;
        const e = r.esi = c.X(gone, 0x24, i);
        if ((m.u8(u32(e + 0x10)) & 2) === 0 || m.u32(e) === NONE) continue;
        if (nth(m, c, m.u32(PEOPLE), m.u32(e)) === 0) continue;
        const land = o => {
          const id = m.i32(u32(e + o)), L = m.u32(m.u32(LANDS));
          return id > -1 && id < m.i32(u32(L + 8)) ? c.X(L, 0x24, id) : 0;
        };
        m.w32(u32(vb(m, O, 8) + 0x20), land(8));
        land(0xc);
        r.esi = t;
        if (c.a(0x00667570, t, O, nation, 1) === 0) continue;
        h('c248');
        if (m.i16(u32(t + 0x74)) <= 0) continue;
        r.ebx = names;
        const place = c.A(0x006649e0, CLUBS, c.X(names, 0x24, 0));
        if (place === 0) continue;                                          // untested
        c.A(0x00769fc0, O, place);
        const y = r.esi = c.A(0x00663340, t, O, 0);
        if (y === 0) continue;                                              // untested
        h('c29a');
        settle(y);
        c.X(gone, 0x10, i, 1, 1);
        c.X(names, 0x10, 0, 1, 1);
      }

      // the clubs that want some
      r.ebp = 0;
      for (let i = 0; ; i++) {
        const L = m.u32(teams);
        if (i >= m.i32(u32(L + 8))) break;
        r.edi = i; r.ebx = nation;
        const x = r.esi = c.X(L, 0x24, i);
        if (x === 0) continue;                                              // untested
        const of = c.A(0x007597d0, x) !== 0 ? c.A(0x007597d0, x) : m.u32(u32(x + 0x9c));
        if (of !== nation || c.a(0x00757390, x, 0) === 0) continue;
        h('c42f');
        short.data = c.A(GROW, 0x00eecc70, short.data, u32(short.n * 4 + 4));
        m.w32(u32(short.data + short.n * 4), x);
        short.n++;
        const v = c.A(0x00757390, x, 0);
        r.ebx = lo(r.ebx, v);
        wants.data = c.A(GROW, 0x00eecc70, wants.data, u32(wants.n + 1));
        m.w8(u32(wants.data + wants.n), v);
        wants.n++;
      }
      const push = (l, x) => {
        const v = c.A(REALLOC, null, l.data, u32(l.n * 4 + 4));
        if (v === 0) no(0x0066c4f9);
        l.data = v;
        m.w32(u32(v + l.n * 4), x);
      };
      // a club for each
      for (let i = 0; i < fresh.n; i++) {
        r.ebx = i;
        const y = c.X(fresh.a, 0x24, i);
        const x = r.ebp = c.A(0x00660700, t, short.a, wants.a, y);
        r.esi = u32(to.n * 4 + 4); r.edi = to.data;
        push(to, x);
        to.n++;
      }
      // the contracts, and one piece of news for each club
      r.ebp = 0;
      const join = (y, club) => c.A(0x0066a720, t, c.under([club], () => c.A(PERSON, y)), club);
      const cut = (l, i) => {
        const a = l.data;
        for (let k = i; k < l.n - 1; k++) m.w32(u32(a + 4 * k), m.u32(u32(a + 4 * k + 4)));
        l.n--;
      };
      for (let i = 0; m.w32(IX, i), i < to.n; i++) {
        r.edi = i;
        const club = r.esi = c.X(to.a, 0x24, i);
        m.w32(CL, club);
        const y = r.ebx = c.X(fresh.a, 0x24, i);
        if (club === 0) { h('c830'); join(y, 0); continue; }
        if (told.data !== 0) { h('c574'); c.A(FREE, null, told.data); told.data = 0; }
        told.n = 0;
        r.edi = 0;
        push(told, y);
        told.n++;
        join(y, club);
        for (let k = i + 1; k < to.n; k++) {
          r.edi = k;
          if (c.X(to.a, 0x24, k) !== club) continue;
          h('c606');
          const z = r.ebp = c.X(fresh.a, 0x24, k);
          r.esi = u32((told.n + 1) * 4);
          r.ebx = told.data;
          push(told, z);
          told.n++;
          join(z, club);
          cut(fresh, k); cut(to, k);
          r.esi = club; r.ebp = 0;
          k--;
        }
        if ((m.u8(0x00d530a0) & 1) === 0) {
          h('c6ef');
          m.w32(0x00d530a0, m.u32(0x00d530a0) | 1);
          m.w8(S4, 6);
          m.w32(0x00d5309c, c.A(PART, null, m.u8(0x00d0d30e)));
          m.w8(S4, 5);
        }
        const M = u32(E - 0x1cc), mw = (o, v) => m.w32(u32(M + o), v);
        c.A(0x0074b770, M);
        r.ebx = 0x00bfb414; r.edi = 0x00ab6028;
        mw(0, 0x00bfb424); mw(4, 0x00bfb414); mw(0x24, 0x00ab5410); m.w16(u32(M + 0x28), 0);
        mw(0x30, 0x00ab6028); mw(0x34, 0); m.w8(u32(M + 0x38), 0);
        for (const o of [0x20, 0x2c, 0x40, 0x3c]) mw(o, 0);
        m.w8(S4, 7);
        const n = m.i8(u32(club + 0x60));
        if (n >= 1 && told.n >= 1) {
          h('c793');
          m.w8(LANDS, n - 1);
          const side = r.esi = i8(n - 1) < n ? c.X(u32(club + 0x58), 0x24, m.u32(LANDS)) : 0;
          c.A(0x005784a0, M, 0, told.a, side);
          c.A(0x0064fd50, m.u32(0x00d5309c), M, side, 0);
        }
        m.w8(S4, 5);
        mw(0, 0x00bfb424); mw(4, 0x00bfb414); mw(0x30, 0x00ab6028);
        if (m.u32(u32(M + 0x34)) !== 0) { h('c7fe'); c.A(FREE, null, m.u32(u32(M + 0x34))); mw(0x34, 0); }
        m.w8(u32(M + 0x38), 0);
        mw(0xc, DATE_VT); mw(4, 0x00ab5e84); mw(0, 0x00ab534c);
      }
      const last = c.A(PART, null, m.u8(0x00d0d31f));
      r.edi = NONE;
      m.w32(u32(last + 0x48), NONE);
      for (const l of [wants, told, to, short, fresh]) {
        m.w32(l.a, l.vt);
        if (l.small) l.n = 0;
        if (l === to) r.esi = 0x00ae4450;
        if (l.data !== 0) { c.A(FREE, null, l.data); l.data = 0; }
        l.n = 0;
      }
      m.w32(S4, NONE);
      c.A(0x0076d1c0, u32(E - 0xd8));
      c.A(0x00762330, u32(E - 0xc));
    } finally { done(); }
  });

  // ---- the clubs that go up and down -----------------------------------------------

  // 007d0270 (thiscall on the rules; an owner; ret 4): each team's division
  // noted as its last, where it is one of the owner's
  def(0x007d0270, 1, 'none', (R, t, owner) => {
    const m = R.m, E = R.sp;
    owner = u32(owner);
    save(R, E, 'edi');
    let i = m.i32(u32(m.u32(m.u32(0x00d54f2c)) + 8)) - 1;
    if (i <= -1) return;                                                    // untested
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { ebx: owner }), c = caller(R, u32(E - 0xc), r);
    for (; i !== -1; i--) {
      r.edi = i;
      const x = r.esi = c.A(0x00732240, CLUBS, i);
      if (x === 0) continue;                                                // untested
      const s = m.u32(u32(x + 0x30));
      if (s === 0 || c.x(s, 0x1c, 1) !== 0) continue;
      const now = m.u32(u32(x + 0x30));
      if (m.u32(u32(now + 0x4c)) === owner) { h('02bb'); m.w32(u32(x + 0x38), now); }
    }
  });

  // 007d5470 (thiscall on the rules; a set of competitions; ret 4): the
  // change of the season for them; 0 when one is not over
  def(0x007d5470, 1, 'u8', (R, t, set) => {
    const m = R.m, E = R.sp;
    t = u32(t); set = u32(set);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: set }), c = caller(R, u32(E - 0x14), r);
    const I = u32(E - 4);
    if (m.u8(0x00d2434a) !== 0) m.w8(0x00d2434a, 1);
    const each = f => {
      for (let i = 0; m.w8(I, i), r.ebx = lo(r.ebx, i), i < m.i8(u32(set + 8)); i++) {
        const x = r.esi = c.X(set, 0x24, m.u32(I));
        if (c.x(x, 0x1c, 1) !== 0 && f(x)) return true;
      }
      return false;
    };
    const open = each(x => {
      const kind = m.u8(u32(x + 0x8d));
      if (kind > 1 || c.x(x, 0xe4, 1, 0, NONE, 1) !== 0) return false;
      h('554f');                                                            // untested
      if (c.X(x, 0x114) !== 0 && m.i16(u32(c.X(x, 0x114) + 0x20)) > 0) c.X(u32(c.X(x, 0x114) + 0x18), 0x24, 0);
      return true;
    });
    if (open) return 0;                                                     // untested
    if (m.u32(u32(set + 0xc)) !== 0) { h('54eb'); c.A(0x007d0270, t, m.u32(u32(set + 0xc))); }
    c.A(0x007d3fe0, t, set);
    each(x => { if (c.x(x, 0x20) !== 0) c.X(x, 0x15c); return false; });
    return 1;
  });

  // 007d3fe0 (thiscall on the rules; a set of competitions; ret 4): who goes
  // where: every move told by the competitions, taken two divisions at a time
  def(0x007d3fe0, 1, 'none', (R, t, set) => {
    const m = R.m, E = R.sp;
    t = u32(t); set = u32(set);
    const done = seh(R, E, 0x00a7afe8);
    try {
      save(R, u32(E - 0x48), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, edi: set }), c = caller(R, u32(E - 0x58), r);
      const S4 = u32(E - 4), at = o => u32(E - 0x58 + o);
      const V = at(0x20), UP = at(0x2c), DOWN = at(0x3c), J = u32(E + 4), OTHER = at(0x10);
      m.w32(at(0x1c), t);
      m.w32(u32(V + 4), 0); m.w16(u32(V + 8), 0); m.w32(V, 0x00c25f1c);
      m.w32(S4, 0);
      m.w32(at(0x18), 0); m.w32(OTHER, 0);
      for (const l of [DOWN, UP]) { m.w32(u32(l + 4), 0); m.w32(u32(l + 8), 0); m.w32(u32(l + 0xc), 0); m.w16(l, 0); }
      m.w8(S4, 2);
      const I = at(0x14), n = () => m.i16(u32(V + 8)), get = i => c.X(V, 0x24, i);
      for (let i = 0; m.w8(I, i), r.ebx = lo(r.ebx, i), i < m.i8(u32(set + 8)); i++) {
        const x = r.esi = c.X(set, 0x24, m.u32(I));
        if (c.x(x, 0x1c, 1) === 0) continue;
        const kind = m.u8(u32(x + 0x8d));
        if (kind === 0 || kind === 1 || kind === 0xe) c.X(x, 0x120, V);
      }
      // the same team for the same place told twice: once is enough
      for (let i = 0; i < n() - 1; i++) {
        r.ebp = i;
        r.esi = u32(m.u32(u32(V + 8)) - 1);
        for (r.ebx = u32(i16(r.esi)); i16(r.esi) > i; r.esi = u32(r.esi - 1), r.ebx = u32(r.ebx - 1)) {
          const k = i32(r.ebx);
          const a = r.edi = get(i);
          if (m.u32(get(r.esi)) !== m.u32(a)) continue;
          const z = r.edi = get(i);
          if (m.u32(u32(get(r.esi) + 8)) !== m.u32(u32(z + 8))) continue;
          h('4103');
          const d = () => m.u32(u32(V + 4));
          c.X(V, 0x28, u32(d() + 4 * k));
          for (let j = k; j < n() - 1; j++) m.w32(u32(d() + 4 * j), m.u32(u32(d() + 4 * j + 4)));
          m.w16(u32(V + 8), n() - 1);
        }
      }
      if (m.u8(0x00d2434a) !== 0) m.w8(0x00d2434a, 1);
      // a chain of a list from its head: f on what each holds; where it ends
      const walk = (l, f, cur) => {
        let p = m.u32(u32(l + 4));
        if (cur) m.w32(u32(l + 0xc), p);
        while (p !== 0) {
          const it = m.u32(p);
          p = m.u32(u32(p + 4));
          if (cur === 2) m.w32(u32(l + 0xc), p);
          if (it === 0) break;                                              // untested
          f(m.u32(it));
        }
        return p;
      };
      const parent = x => c.X(x, 0x104);
      while (n() > 0) {
        r.edi = m.u32(at(0x18)); r.ebx = m.u32(OTHER); r.ebp = 0;
        const top = x => { r.edi = x; if (parent(x) !== 0 && c.x(parent(x), 0x158) !== 0) { h('41ff'); r.edi = parent(x); } };
        for (let j = 0; m.w32(J, j), j < n(); j++) {
          const e = r.esi = get(j);
          const from = m.u32(u32(e + 4));
          if (from === 0) continue;
          let l;
          if (m.u8(u32(e + 0xc)) === 0) {
            if (r.edi !== 0) { if (r.edi !== from && r.edi !== parent(from)) continue; }
            else {
              top(from);
              r.ebx = m.u32(u32(e + 8));
              if (c.x(r.ebx, 0x1c, 1) !== 0 && parent(r.ebx) !== 0) r.ebx = parent(r.ebx);
            }
            l = UP;
          } else {
            const into = m.u32(u32(e + 8));
            if (r.edi !== 0) {
              if (r.edi !== into && (c.x(into, 0x1c, 1) === 0 || r.edi !== parent(m.u32(u32(e + 8))))) continue;
            } else {
              h('426d');
              top(into);
              r.ebx = m.u32(u32(e + 4));
              if (parent(r.ebx) !== 0) r.ebx = parent(r.ebx);
            }
            l = DOWN;
          }
          c.A(0x007cfb40, l, e, 1);
          m.w32(u32(e + 4), 0);
        }
        const one = r.edi, two = r.ebx;
        m.w32(OTHER, two);
        if (one === 0) break;
        const kind = m.u8(u32(one + 0x8d));
        if (c.x(two, 0x1c, 1) === 0 && kind !== 0xe) {
          h('430c');
          const part = r.ebp = c.A(PART, null, m.u8(0x00d0d314));
          walk(UP, x => {
            if (x === 0) return;                                            // untested
            if (c.A(0x0074f5b0, x, 1) === 0) return;
            if (c.x(vb(m, c.A(0x0074f5b0, x, 1), 4), 0x140) === 0) return;
            h('4367');                                                      // untested
            if (m.u32(u32(x + 0x20)) !== 0) return;
            c.A(0x00613c60, part, c.under([1, 0, 1], () => c.A(TEAM_OF, x)), 1, 0, 1);
          }, 2);
        }
        let end;
        if (m.u16(DOWN) === 0 && c.x(two, 0x1c, 1) === 0) {
          h('43a4');
          r.ebx = m.u32(u32(UP + 4));
          r.esi = 0;
          const stop = walk(UP, x => { if (x !== 0) r.esi++; }, 1);
          m.w32(at(0x38), stop);
          if (c.x(one, 0xb8) !== 0) { h('43d7'); r.esi = 0; }
          const v = c.under([one, two], () => c.X(one, 0x9c));
          c.A(0x007d2030, t, u32(lo16(v, i8(v)) + r.esi), one, two);
          end = walk(UP, x => { if (x !== 0) m.w32(u32(x + (kind === 0xe ? 0x40 : 0x30)), two); }, 1);
        } else {
          h('4432');
          const v = i8(c.X(one, 0x9c));
          r.esi = 0;
          m.w32(at(0x38), walk(UP, x => { if (x !== 0) r.esi++; }, 1));
          if (m.i16(DOWN) !== i16(r.esi) + v) { h('4470'); c.A(0x007e9370, DOWN); c.A(0x007e9370, UP); }
          m.w32(at(0x48), walk(DOWN, x => m.w32(u32(x + 0x30), one), 1));
          end = walk(UP, x => { if (x !== 0) m.w32(u32(x + 0x30), two); }, 1);
        }
        m.w32(at(0x38), end);
        c.A(0x007e9370, DOWN);
        c.A(0x007e9370, UP);
        m.w32(at(0x18), 0); m.w32(OTHER, 0);
      }
      const drop = l => {
        for (let p = r.esi = m.u32(u32(l + 4)); p !== 0; p = r.esi = r.edi) {
          h('4500');                                                        // untested
          const it = m.u32(p);
          r.edi = m.u32(u32(p + 4));
          c.A(0x009740b0, null, it);
          c.under([it], () => c.A(0x009740b0, null, p));
        }
      };
      m.w8(S4, 1); drop(UP);
      m.w8(S4, 0); drop(DOWN);
      m.w32(S4, NONE);
      c.A(0x007d2a80, V);
    } finally { done(); }
  });

  // 007d2030 (thiscall on the rules; how many, a competition, where from;
  // ret 0xc): teams found for the empty places
  def(0x007d2030, 3, 'none', (R, t, count, comp, from) => {
    const m = R.m, E = R.sp;
    comp = u32(comp);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: comp }), c = caller(R, u32(E - 0x14), r);
    const N = u32(E + 4), I = u32(E - 4), F = u32(E + 0xc);
    const second = () => m.u8(u32(comp + 0x8d)) === 0xe;
    for (;;) {
      let l;
      if (m.i16(u32(comp + 0xcc)) >= m.i16(N)) {
        h('2052');
        const mem = c.A(NEW, null, 0xc);
        r.edi = 0;
        if (mem !== 0) { m.w32(u32(mem + 4), 0); m.w32(u32(mem + 8), 0); m.w32(mem, 0x00c0c954); r.edi = mem; }
        l = r.edi;
        m.w32(I, l);
        for (let i = m.i16(u32(comp + 0xcc)) - 1; i >= 0; i--) {
          r.esi = i; r.ebp = u32(comp + 0xc4); r.ebx = m.u32(l);
          c.X(l, 4, c.X(r.ebp, 0x24, i));
        }
        r.ebx = comp;
      } else {
        h('20f8');
        r.esi = m.u32(F);
        m.w32(0x00d55410, m.u32(u32(comp + 0x4c)));
        m.w32(0x00d5540c, r.esi);
        l = c.A(0x007d1c50, m.u32(0x00d54f2c), second() ? 0x007ce500 : 0x007ce4b0, 0x007ce550);
      }
      r.ebp = l; r.esi = m.u32(F);
      if (l !== 0) {
        c.X(comp, 0xb4, l);
        m.w32(I, 0);
        for (let i = 0; i < m.i32(u32(l + 8)); m.w32(I, ++i)) {
          r.edi = i;
          const x = r.esi = c.X(l, 0x24, i);
          if (c.A(0x0074f490, x) !== 0) continue;
          h('20ea');
          if (second()) m.w32(u32(x + 0x40), comp);
          else { m.w32(u32(x + 0x30), comp); m.w32(u32(x + 0x38), m.u32(F)); }
          const club = () => c.A(TEAM_OF, x), money = () => m.u32(u32(club() + 0xd0));
          if (club() !== 0 && money() !== 0 && c.x(money(), 0x14) === 0) {
            h('217c');
            c.A(0x00754dc0, c.under([0], club), 0);
            if (i32(c.X(money(), 0x98)) < 0x61a8) { h('21a8'); c.X(money(), 0x9c, 0x61a8); }
          }
          const part = r.edi = c.A(PART, null, m.u8(0x00d0d310));
          c.A(0x006a3510, part, club());
          m.w32(N, m.u32(N) - 1);
          if (m.u16(N) === 0) break;
        }
        r.esi = m.u32(F);
        c.X(l, 0, 1);
      }
      if (m.u16(N) === 0) return;
      const other = id => m.w32(F, c.A(0x00404230, m.u32(0x00d54ee0), id));
      if (r.esi !== 0) {
        h('221e');
        if (c.X(r.esi, 8) !== 0x13dbb8) other(0x13dbb8);
        else { c.X(r.esi, 8); m.w32(F, 0); }
        continue;
      }
      h('2260');
      if (c.X(m.u32(u32(c.X(comp, 0x100) + 0xc)), 8) !== 0x322) return;
      other(0x204e3);
    }
  });

  // 007d1c50 (thiscall on a table; which of it, the order; ret 8): a new list
  // of some of a table
  def(0x007d1c50, 2, 'u32', (R, t, which, order) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const l = r.esi = c.A(NEW, null, 0x10);
    if (l === 0) return 0;                                                  // untested
    for (const o of [4, 8, 0xc]) m.w32(u32(l + o), 0);
    m.w32(l, 0x00c25e30);
    c.A(0x007cfc10, l, m.u32(t), which, order);
    return l;
  });
  // 007cfc10 (thiscall on a list; the table, which of it, the order; ret 0xc)
  def(0x007cfc10, 3, 'none', (R, t, src, which, order) => {
    const m = R.m, E = R.sp;
    t = u32(t); src = u32(src);
    save(R, E, 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0xc), r);
    c.X(t, 0x18, 1, 1);
    r.esi = src; r.edi = 0;
    if (m.i32(u32(src + 8)) > 0) {
      save(R, u32(E - 0xc), 'ebx');
      c.esp = u32(E - 0x10);
      for (let i = 0; i < m.i32(u32(src + 8)); i++) {
        r.edi = i;
        const q = r.ebx = c.X(src, 0x1c, i);
        if (u32(which) !== 0 && c.a(u32(which), null, m.u32(q)) === 0) continue;
        c.X(t, 4, m.u32(q));
      }
      c.esp = u32(E - 0xc);
      r.edi = m.i32(u32(src + 8));
    }
    if (u32(order) === 0 || m.u32(u32(t + 4)) === 0) return;                // untested
    const n = r.ebp = m.u32(u32(t + 8));
    if (i32(n) >= 2) c.A(0x00a4010e, null, m.u32(u32(t + 4)), n, 4, order);
  });

  // 007ce4b0, 007ce500 (one of the table's teams; cdecl): of the owner looked
  // for (00d55410) and from the competition looked for (00d5540c), by its
  // first or its second place
  for (const [addr, place] of [[0x007ce4b0, 0x30], [0x007ce500, 0x40]]) {
    def(addr, 1, 'u8', (R, _, a) => {
      const m = R.m, E = R.sp, x = u32(a);
      save(R, E, 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: x }));
      if (m.u8(u32(x + 0x24)) === 1 || c.A(0x0074d2f0, x) !== m.u32(0x00d55410)) return 0;
      const at = m.u32(u32(x + place)), from = m.u32(0x00d5540c);
      if (at === from) return 1;
      if (at === 0 || c.x(at, 0x24) === 0) return 0;
      return c.X(m.u32(u32(x + place)), 0x104) === m.u32(0x00d5540c) ? 1 : 0;
    });
  }

  // 007d2a80, 007d16e0 (thiscall): a list of moves emptied and its table put
  // back, for each of its two classes
  function empty(R, c, t) {
    const m = R.m, r = c.r, d = () => m.u32(u32(t + 4)), esp = c.esp;
    if (d() === 0) return;
    r.edi = 0;
    saveReg(R, u32(esp - 4), 'edi');
    c.esp = u32(esp - 4);
    if (m.i16(u32(t + 8)) > 0) {
      saveReg(R, u32(esp - 8), 'ebx');
      c.esp = u32(esp - 8);
      for (let i = 0; i < m.i16(u32(t + 8)); i++) {
        r.edi = i; r.ebx = 4 * i;
        c.X(t, 0x28, u32(d() + 4 * i));
        m.w32(u32(d() + 4 * i), 0);
      }
    }
    c.esp = esp;
    if (d() !== 0) { c.A(FREE, null, d()); m.w32(u32(t + 4), 0); }
  }
  def(0x007d2a80, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7aec8);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x14), r);
      m.w32(t, 0x00c25f1c);
      m.w32(u32(E - 4), 0);
      empty(R, c, t);
      m.w16(u32(t + 8), 0);
      m.w32(u32(E - 4), NONE);
      c.A(0x007d16e0, t);
    } finally { done(); }
  });
  def(0x007d16e0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7acb8);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      const r = regs(R, { ebp: 0, esi: t }), c = caller(R, u32(E - 0x18), r);
      m.w32(t, 0x00c25eec);
      m.w32(u32(E - 4), 0);
      empty(R, c, t);
      m.w16(u32(t + 8), 0);
      m.w32(t, 0x00c25a38);
    } finally { done(); }
  });

  // 006a3510 (thiscall on the clubs' plans; a club; ret 4): its page made new
  def(0x006a3510, 1, 'none', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'ebx', 'esi', 'edi');
    if (club === 0 || m.u32(u32(t + 0x50)) === 0) return;                   // untested
    const page = () => u32(m.u32(u32(t + 0x50)) + Math.imul(m.u32(u32(club + 8)), 0x14));
    save(R, u32(E - 0xc), 'ebp');
    const r = regs(R, { ebx: 0, esi: t, edi: club }), c = caller(R, u32(E - 0x10), r);
    const a = page(), n = 0x27;
    m.w32(u32(a + 8), m.u32(u32(club + 8)));
    m.w8(a, n); m.w8(u32(a + 1), n);
    r.ebp = n * 0x28;
    const data = c.A(0x00a401f0, null, r.ebp);
    if (data === 0) no(0x006a3581);
    m.w32(u32(a + 4), data);
    for (let i = 0; i < n; i++) {
      const e = u32(data + i * 0x28);
      m.w8(e, 1); m.w32(u32(e + 4), 0); m.w32(u32(e + 0xc), 0); m.w16(u32(e + 0x10), 0xffff);
      for (const o of [0x14, 0x18, 0x1c, 0x20]) m.w32(u32(e + o), NONE);
      m.w8(u32(e + 0x24), 0); m.w8(u32(e + 0x27), 0); m.w32(u32(e + 8), 0);
    }
    r.ebp = data;
    const side = m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
    r.ebp = a;
    if (m.u8(a) !== 0xff && m.u8(u32(a + 1)) !== 0 && c.a(0x0069de10, t, a, side, 0xa3, NONE) === 0) {
      h('366f');
      const old = m.u32(u32(a + 4));
      m.w32(u32(a + 8), NONE); m.w8(a, 0xff);
      if (old !== 0) c.A(FREE, null, old);
      m.w32(u32(a + 4), 0); m.w8(u32(a + 1), 0);
    }
    c.A(0x006a1840, t, m.u32(u32(club + 8)), NONE, 0x12, NONE);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayYr1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
