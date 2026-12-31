// W2C-S3: the first season of a new game (2003, nobody at the keyboard), from
// day 257 on, most of it after day 309: what the walk stopped at, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 24).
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
  const RB = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm, imms, immsAt } = node ? require('./game-mem.js') : root.CMGameMem;
  const { u32, i32, i16, i8, lo, lo16, div, C, vb, caller, regs, seh, f64, f32, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const SAME = 0x007ce5c0, PART = 0x009824d0, NEW = 0x009740c0, FREE = 0x00a3ff52, REALLOC = 0x00a3ff4c, GROW = 0x00401050;
  const QSORT = 0x00a4010e, CLUBS = 0x00d54ec8, LANDS = 0x00d54ef4;

  // ---- the draws of the qualifying competitions -----------------------------------

  // a list of pointers in a stack frame: its methods at a, data +4, number +8
  // (word), room +0xc (word), grown by 0x1e
  function vec(R, c, a, step = 0x1e, vt = 0x00af7590) {
    const m = R.m, at = o => u32(a + o), data = () => m.u32(at(4)), n = () => m.i16(at(8));
    m.w32(at(4), 0); m.w16(at(8), 0); m.w32(a, vt); m.w16(at(0xc), 0);
    return {
      a, n, data,
      // `big`: through 00401050 (tries again when there is no memory)
      push(x, big = true) {
        if (n() === m.i16(at(0xc))) {
          const room = i16(m.u16(at(0xc)) + step), old = data();
          m.w16(at(0xc), room);
          m.w32(at(4), big ? c.A(GROW, 0x00eecc70, old, u32(room * 4)) : c.A(REALLOC, null, old, u32(room * 4)));
        }
        m.w32(u32(data() + 4 * n()), x);
        m.w16(at(8), n() + 1);
      },
      has(x) {
        for (let i = 0; data() !== 0 && i < n(); i++) if (m.u32(u32(data() + 4 * i)) === u32(x)) return true;
        return false;
      },
      sort(from, k, by) { if (data() !== 0) c.A(QSORT, null, u32(data() + 4 * from), k, 4, by); },
      free() {
        c.r.esi = m.u32(0x00ab51dc);
        if (data() !== 0) { c.A(FREE, null, data()); m.w32(at(4), 0); }
        m.w16(at(8), 0); m.w16(at(0xc), 0); m.w32(a, 0x00af2bc0);
      },
    };
  }
  // a country's first team (its list +0x58, number +0x60), 0 without one
  const first = (m, c, land) => (m.i8(u32(land + 0x60)) > 0 ? c.X(u32(land + 0x58), 0x24, 0) : 0);
  const team = (m, c, id) => first(m, c, c.A(0x00418180, m.u32(LANDS), id));
  // the list drawn into groups or pairs, and the draw put into the competition:
  // state is the frame's exception state
  function draw(m, c, t, state, size, make) {
    const p = c.A(NEW, null, size);
    m.w8(state, 1);
    const o = p !== 0 ? make(p) : 0;
    m.w8(state, 0);
    c.A(0x007b5cb0, t, o, 1);
  }

  // 0074ef30 (qsort's comparator; two teams): the better country (+0xd0,
  // small) first; no country: 1000
  def(0x0074ef30, 2, 'u32', (R, _, a, b) => {                                // untested
    const m = R.m, E = R.sp, x = m.u32(a), y = m.u32(b);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: y }));
    const rank = q => (c.A(0x0074d2f0, q) === 0 ? 0x3e8 : m.i16(u32(c.A(0x0074d2f0, q) + 0xd0)));
    const p = rank(x);
    return u32(p - rank(y));
  });
  // 007ce550 (the same; two teams): by the word +0x48, the greater first
  def(0x007ce550, 2, 'u32', (R, _, a, b) => u32(R.m.i16(u32(R.m.u32(b) + 0x48)) - R.m.i16(u32(R.m.u32(a) + 0x48))));   // untested
  // 006aa760 (thiscall on a list; two places; ret 0xc): those from the one to
  // the other taken out
  def(0x006aa760, 3, 'none', (R, t, from, to) => {                           // untested
    const m = R.m, d = m.u32(u32(t + 4)), n = i16(to - from), N = () => m.i16(u32(t + 8));
    for (let i = i16(from); i < N() - n; i++) m.w32(u32(d + 4 * i), m.u32(u32(d + 4 * (i + n) + 4)));
    m.w16(u32(t + 8), m.u16(u32(t + 8)) - 1 - (to - from));
  });

  // 008a20f0, 008a3af0 (thiscall on a qualifying competition): those that go
  // on (+0xec) in groups, sixteen of them, the holders of a kind (+4 = 2)
  // apart; where they are fewer, the first teams of these countries (the one:
  // in the season 2004 only)
  const OTHERS = [
    [0x008a20f0, 0x7d4, () => [...imms(0x008a2225, 8, 10, 4), ...immsAt([0x008a2211, 0x008a2279, 0x008a2281, 0x008a2289, 0x008a2291, 0x008a2299, 0x008a22a4, 0x008a22af], 4)]],
    [0x008a3af0, 0, () => [...imms(0x008a3c19, 8, 16, 4), ...immsAt([0x008a3c9c, 0x008a3ca7], 4)]],
  ];
  for (const [addr, year, ids] of OTHERS) {
    def(addr, 0, 'none', (R, t) => {                                         // untested
      const m = R.m, E = R.sp, B = u32((E - 4) & ~7), S = u32(B - 0x98), at0 = o => u32(S + o);
      t = u32(t);
      save(R, E, 'ebp');
      const done = seh(R, B, 0x00a855e3);
      try {
        save(R, u32(B - 0x88), 'ebx');
        m.w32(u32(B - 0x90), u32(E - 4));
        save(R, u32(B - 0x90), 'esi', 'edi');
        const r = regs(R, { esi: t, edi: 0, ebp: 0 }), c = caller(R, S, r);
        m.w32(at0(0x14), t);
        const L = vec(R, c, at0(0x20));
        m.w32(at0(0x94), 0);
        const N = () => m.i16(u32(t + 0xf4));
        if (N() > 0) r.ebx = m.u32(0x00ab51d8);
        for (let i = 0; i < N(); r.ebp = ++i) {
          const e = c.X(u32(t + 0xec), 0x24, i), who = m.u32(e);
          m.w32(at0(0x10), e); m.w32(at0(0x18), who);
          L.push(who, false);
          if (i < 0x10) m.w8(at0(0x30 + i), m.u8(u32(e + 4)) === 2 ? 2 : 1);
          r.esi = t;
        }
        r.ebp = 0x10;
        if (L.n() < 0x10 && (year === 0 || m.u16(u32(t + 0x7c)) === year)) {
          h(addr.toString(16) + ':others');
          const lands = ids();
          lands.forEach((id, k) => m.w32(at0(0x40 + 4 * k), id));
          for (let k = 0; k < lands.length && L.n() < 0x10; k++) {
            r.ebx = lo(r.ebx || 0, k);
            const x = team(m, c, lands[k]);
            m.w32(at0(0x10), x); m.w32(at0(0x18), 0x00af2fa4); m.w32(at0(0x1c), at0(0x10));
            if (!L.has(x)) { r.esi = x; L.push(x); }
            r.esi = t;
          }
        }
        draw(m, c, t, at0(0x94), 0x34, p => c.A(0x0081dbe0, p, 0, L.a, at0(0x30)));
        L.free();
      } finally { done(); }
    });
  }
  // 008a4680 (thiscall on a competition of nations): the eight of it. In 2003
  // these countries; later the first two of last time (007b4c00), the winners
  // of these competitions (the second one where the winner is in already),
  // and the best countries for the places left; and the draw
  def(0x008a4680, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, B = u32((E - 4) & ~7), S = u32(B - 0x88), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v);
    t = u32(t);
    save(R, E, 'ebp');
    const done = seh(R, B, 0x00a8567b), st = u32(B - 4);
    try {
      save(R, u32(B - 0x78), 'ebx');
      m.w32(u32(B - 0x80), u32(E - 4));
      save(R, u32(B - 0x80), 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), esi: t, edi: 0 }), c = caller(R, S, r);
      w(0x1c, t);
      const L = vec(R, c, at0(0x28));
      m.w32(st, 0);
      const ids = imms(0x008a46d3, 8, 16, 4);
      ids.forEach((v, i) => w(0x38 + 4 * i, v));
      const look = x => {
        const d = L.data(), n = L.n();
        if (d === 0) return false;
        r.edi = u32(n - 1);
        for (r.esi = 0; r.esi < n; r.esi++) if (m.u32(u32(d + 4 * r.esi)) === u32(x)) return true;
        return false;
      };
      if (m.u16(u32(t + 0x7c)) === 0x7d3) {
        h('a4751');                                                         // untested
        for (let i = 0; i < 8; r.edi = ++i) { const x = r.esi = team(m, c, ids[i]); L.push(x); }
      } else {
        const last = () => c.A(0x007b4c00, t, 0);
        if (last() !== 0) {
          c.A(0x0052ffe0, L.a, first(m, c, m.u32(u32(last() + 4))));
          if (m.u32(u32(last() + 8)) !== 0) c.A(0x0052ffe0, L.a, first(m, c, m.u32(u32(last() + 8))));
        }
        for (let i = 8; ids[i] !== NONE && L.n() < 8; i++) {
          r.ebx = at0(0x38 + 4 * i);
          const x = r.ebp = c.A(0x00404230, m.u32(0x00d54ee0), ids[i]);
          if (x === 0 || m.u32(u32(x + 0x10)) === 0) { h('a4931'); continue; }
          w(0x10, m.u32(u32(m.u32(u32(x + 0x10)) + 0x18))); w(0x14, 0x00af2fa4); w(0x18, at0(0x10));
          if (look(m.u32(at0(0x10)))) {
            h('a48cd');
            w(0x10, m.u32(u32(m.u32(u32(x + 0x10)) + 0x1c))); w(0x20, 0x00af2fa4); w(0x24, at0(0x10));
            if (look(m.u32(at0(0x10)))) { h('a491e'); continue; }
          }
          c.A(0x0052ffe0, L.a, m.u32(at0(0x10)));
        }
        if (L.n() < 8) {
          h('a494c');
          const M = vec(R, c, at0(0x38)), all = () => m.u32(LANDS), many = () => m.i32(u32(m.u32(all()) + 8));
          const land = i => (i < m.i32(u32(all() + 0x14)) ? c.X(u32(all() + 0xc), 0x24, i) : i < many() ? c.X(m.u32(all()), 0x24, i) : 0);
          m.w8(st, 1);
          r.edi = 0;
          for (let i = 0; i < many(); r.edi = ++i) {
            if (m.u32(u32(land(i) + 0x88)) === 0) continue;
            r.ebx = first(m, c, land(i));
            M.push(r.ebx, false);
          }
          r.edi = 0;
          if (M.n() >= 2) M.sort(0, M.n(), 0x0074ef30);
          r.ebx = 0;
          w(0x14, 0);
          for (let k = 0; k < M.n() && L.n() < 8; r.ebx = ++k, w(0x14, k)) {
            const x = c.X(M.a, 0x24, k);
            w(0x10, x); w(0x20, 0x00af2fa4); w(0x24, at0(0x10));
            if (look(x)) continue;
            r.ebp = x;
            L.push(x, false);
          }
          m.w8(st, 0);
          M.free();
        }
      }
      const p = c.A(NEW, null, 0x34);
      w(0x14, p);
      r.esi = 0;
      m.w8(st, 2);
      const o = p !== 0 ? c.A(0x0081dbe0, p, 0, L.a, 0) : 0;
      m.w8(st, 0);
      c.A(0x007b5cb0, t, o, 1);
      L.free();
    } finally { done(); }
  });
  // 008a3e30, 008a2620 (the same): eight places nobody is known for yet
  // drawn in pairs; the second also tells the table (007b98b0, 007b9b70)
  for (const [addr, handler] of [[0x008a3e30, 0x00a85603], [0x008a2620, 0x00a854f3]]) {
    def(addr, 0, 'none', (R, t) => {                                         // untested
      const m = R.m, E = R.sp, S = u32(E - 0x34), at0 = o => u32(S + o);
      t = u32(t);
      const done = seh(R, E, handler);
      try {
        save(R, u32(E - 0x24), 'ebx', 'ebp', 'esi', 'edi');
        const r = regs(R, { ebx: 0, ebp: m.u32(0x00ab51d8), esi: t }), c = caller(R, S, r);
        m.w32(at0(0x14), t);
        const L = vec(R, c, at0(0x18));
        m.w32(at0(0x30), 0);
        for (let k = 8; k > 0; k--) { m.w32(at0(0x10), k); L.push(0, false); }
        m.w32(at0(0x10), 0);
        draw(m, c, t, at0(0x30), 0x30, p => c.A(0x00815cd0, p, 1, L.a, 0, 0));
        if (addr === 0x008a2620) {
          c.A(0x007b98b0, t, L.a, NONE, NONE, NONE);
          c.A(0x007b9b70, t);
        }
        L.free();
      } finally { done(); }
    });
  }
  // 008a2430 (the same): sixteen in groups, the kinds four and four; the list
  // cut or filled to sixteen first (007bafe0)
  def(0x008a2430, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x40), at0 = o => u32(S + o);
    t = u32(t);
    const done = seh(R, E, 0x00a854d3);
    try {
      save(R, u32(E - 0x38), 'ebp', 'esi');
      const r = regs(R, { ebp: 0, esi: t }), c = caller(R, S, r);
      m.w32(at0(8), t);
      const L = vec(R, c, at0(0x14));
      for (let k = 0; k < 16; k++) m.w8(at0(0x24 + k), (k >> 2) + 1);
      m.w32(at0(0x3c), 0);
      const N = () => m.i16(u32(t + 0xf4));
      if (N() > 0) {
        save(R, S, 'ebx', 'edi');
        r.ebx = m.u32(0x00ab51d8);
        c.esp = at0(-8);
        for (let i = 0; i < N(); r.ebp = ++i) {
          const e = c.X(u32(t + 0xec), 0x24, i), who = m.u32(e);
          m.w32(at0(0xc), e); m.w32(at0(0x10), who);
          L.push(who, false);
          if (i < 0x10) m.w8(at0(0x24 + i), m.u8(u32(e + 4)) === 2 ? 2 : 1);
        }
        c.esp = S;
        r.ebp = 0;
      }
      c.A(0x007bafe0, t, L.a, 0x10);
      draw(m, c, t, at0(0x3c), 0x34, p => c.A(0x0081dbe0, p, 0, L.a, at0(0x24)));
      L.free();
    } finally { done(); }
  });
  // 007bafe0 (thiscall on a competition; a list of teams, a number; ret 8): it
  // cut to that many, or filled with teams of the competition's kind (007ba030)
  def(0x007bafe0, 2, 'none', (R, t, L, k) => {                               // untested
    const m = R.m, E = R.sp, n = m.u16(u32(L + 8));
    t = u32(t); L = u32(L); k = u32(k);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: n, ebp: L, esi: t, edi: k }), c = caller(R, u32(E - 0x10), r);
    if (i16(n) > i16(k)) { h('aff9'); r.ebx = n - 1; c.X(L, 0x14, k, n - 1, 1); } else if (i16(n) < i16(k)) {
      h('b00f');
      const area = [m.u32(u32(t + 0x48)), m.u32(u32(t + 0x4c))], kind = c.under(area, () => c.X(t, 0x44));
      r.edi = u32(k - n);
      c.A(0x007ba030, t, L, u32(k - n), kind, ...area);
    }
  });
  // 007ba030 (thiscall; a list, how many, a kind (byte), a continent or 0, a
  // country or 0; ret 0x14): that many teams more on the list, the greatest
  // (+0x48) first: national teams (+0x20 = 0) of the kind and of the place
  def(0x007ba030, 5, 'none', (R, _, L, k, kind, area, land) => {             // untested
    const m = R.m, E = R.sp, B = u32((E - 4) & ~7), S = u32(B - 0x40), at0 = o => u32(S + o);
    L = u32(L); area = u32(area); land = u32(land);
    save(R, E, 'ebp');
    const done = seh(R, B, 0x00a79d98);
    try {
      save(R, u32(B - 0x34), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), edi: 0 }), c = caller(R, S, r), of = e => c.A(0x0074d2f0, e);
      const V = vec(R, c, at0(0x20)), N = r.ebx = m.i32(u32(m.u32(m.u32(0x00d54f2c)) + 8));
      m.w32(at0(0x3c), 0);
      for (let i = 0; i < N; r.edi = ++i) {
        const e = r.esi = c.A(0x00732240, CLUBS, i);
        if (m.u32(u32(e + 0x20)) !== 0 || (m.u8(u32(e + 0x24)) === 1 ? 1 : 0) !== (kind & 0xff)) continue;
        if (area !== 0 && (of(e) === 0 || m.u32(u32(of(e) + 0x88)) !== area)) continue;
        if (land !== 0 && of(e) !== land) continue;
        V.push(e);
      }
      if (V.data() !== 0 && V.n() >= 2) V.sort(0, V.n(), 0x007ce550);
      m.w32(at0(0x14), 0);
      r.edi = L;
      for (let i = 0; i < V.n(); m.w32(at0(0x14), ++i)) {
        const x = c.X(V.a, 0x24, i);
        m.w32(at0(0x10), x); m.w32(at0(0x1c), at0(0x10)); m.w32(at0(0x18), 0x00af2fa4);
        let there = false;
        for (let j = 0, d = m.u32(u32(L + 4)); d !== 0 && j < m.i16(u32(L + 8)); j++) if (m.u32(u32(d + 4 * j)) === x) { there = true; break; }
        if (there) continue;
        c.X(L, 4, x);
        m.w32(u32(E + 8), --k);
        if (i16(k) <= 0) break;
      }
      V.free();
    } finally { done(); }
  });

  // 008a04f0 (thiscall on a competition): which country holds it: every
  // fourth season one, else two others
  def(0x008a04f0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x30), at0 = o => u32(S + o);
    t = u32(t);
    const done = seh(R, E, 0x00a85460);
    try {
      save(R, u32(E - 0x2c), 'esi');
      const c = caller(R, S, regs(R, { esi: t })), one = (m.u16(u32(t + 0x7c)) - 0x7d2) % 4 === 0;
      h(one ? '053e' : '0526');
      const x = one ? c.A(0x007ee530, at0(0x14), 0x59b, NONE) : c.A(0x007ee530, at0(4), 0x59e, NONE);
      m.w32(at0(0x2c), one ? 0 : 1);
      c.A(0x007b52b0, t, x);
    } finally { done(); }
  });
  // 007ee530 (thiscall on the holders, 0x10 bytes; two countries by number,
  // the second or -1; ret 8): made
  def(0x007ee530, 2, 'u32', (R, t, a, b) => {                                // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7c608);
    try {
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      m.w32(u32(E - 0x10), t);
      m.w32(t, 0x00ae4b14);
      m.w32(u32(E - 4), 0);
      m.w32(u32(t + 4), c.A(0x00418180, m.u32(LANDS), a));
      m.w32(u32(t + 8), u32(b) !== NONE ? c.A(0x00418180, m.u32(LANDS), b) : 0);
      m.w8(u32(t + 0xc), 1);
      return t;
    } finally { done(); }
  });
  // 007b52b0 (thiscall on a competition; holders; ret 4): its own (+0x9c)
  // made if need be, and these copied into them
  def(0x007b52b0, 1, 'none', (R, t, x) => {                                  // untested
    const m = R.m, E = R.sp, H = u32(u32(t) + 0x9c);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    if (m.u32(H) === 0) {
      const p = c.A(NEW, null, 0x10);
      if (p !== 0) { m.w32(p, 0x00ae4b14); m.w32(u32(p + 8), 0); m.w32(u32(p + 4), 0); m.w8(u32(p + 0xc), 1); }
      m.w32(H, p);
    }
    c.A(0x007edec0, m.u32(H), x);
  });
  // 008a2bb0 (thiscall on a competition): eight teams in two groups: two by
  // name and the best three of five, then one and the best three of five
  // others... each time the last two left out by their countries' rank
  def(0x008a2bb0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x34), at0 = o => u32(S + o);
    t = u32(t);
    const done = seh(R, E, 0x00a85533);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), L = vec(R, c, at0(0x18));
      m.w32(at0(0x30), 0);
      for (let k = 0; k < 8; k++) m.w8(at0(0x10 + k), k < 2 ? 1 : 2);
      const add = ids => { for (const id of ids) { const x = r.esi = team(m, c, id); L.push(x); } };
      add([imm(0x008a2bee, 4), ...imms(0x008a2c78, 0x65, 6, 4)]);
      save(R, S, 'edi');
      r.edi = m.u32(0x00ab51ec);
      c.esp = at0(-4);
      L.sort(2, 5, 0x0074ef30);
      c.A(0x006aa760, L.a, 5, 6, 1);
      add([imm(0x008a2f06, 4), ...imms(0x008a2f6b, 0x65, 4, 4)]);
      L.sort(5, 5, 0x0074ef30);
      c.A(0x006aa760, L.a, 8, 9, 1);
      const p = c.A(NEW, null, 0x34);
      m.w32(at0(0xc), p);
      m.w8(at0(0x30), 1);
      r.edi = m.u32(at0(-4));
      c.esp = S;
      const o = p !== 0 ? c.A(0x0081dbe0, p, 0, L.a, at0(0x10)) : 0;
      m.w8(at0(0x30), 0);
      c.A(0x007b5cb0, t, o, 1);
      L.free();
    } finally { done(); }
  });
  // the i-th country (its own list +0xc first, then the shared one)
  const land = (m, c, i) => {
    const D = m.u32(LANDS), l = m.u32(D);
    return i < m.i32(u32(D + 0x14)) ? c.X(u32(D + 0xc), 0x24, i) : i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : 0;
  };
  // 008a4f20 (the same): the first teams of a continent (kind 6), two more by
  // name and the hosts of the finals (if of kind 4), up to twelve
  def(0x008a4f20, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, B = u32((E - 4) & ~7), S = u32(B - 0x48), at0 = o => u32(S + o);
    t = u32(t);
    save(R, E, 'ebp');
    const done = seh(R, B, 0x00a856a3);
    try {
      save(R, u32(B - 0x38), 'ebx');
      m.w32(u32(B - 0x40), u32(E - 4));
      save(R, u32(B - 0x40), 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: 0, ebp: u32(E - 4) }), c = caller(R, S, r);
      m.w32(at0(0x1c), t);
      const L = vec(R, c, at0(0x28)), of = x => c.A(0x0074d2f0, x), full = () => L.n() >= 0xc;
      m.w32(at0(0x44), 0);
      const N = () => m.i32(u32(m.u32(m.u32(LANDS)) + 8));
      for (let i = 0; i < N(); r.edi = ++i) {
        const x = r.esi = land(m, c, i), area = m.u32(u32(x + 0x88));
        if (area !== 0 && c.X(area, 8) === 6) L.push(r.esi = first(m, c, x));
      }
      // one by name, if not there yet
      const one = id => {
        const x = team(m, c, id);
        m.w32(at0(0x10), x);
        if (!L.has(x)) { r.esi = x; L.push(x); }
      };
      if (!full()) { h('a502a'); one(0x17b); }
      const cup = r.esi = c.A(0x00404230, m.u32(0x00d54ee0), 0x23865), hosts = cup !== 0 ? m.u32(u32(cup + 0x10)) : 0;
      if (hosts !== 0) {
        const near = x => of(x) !== 0 && m.u32(u32(of(x) + 0x88)) !== 0 && c.X(m.u32(u32(of(x) + 0x88)), 8) === 4;
        for (const o of [0x18, 0x1c]) {
          if (full()) break;
          const x = m.u32(u32(hosts + o));
          m.w32(at0(0x14), x); m.w32(at0(0x20), 0x00af2fa4); m.w32(at0(0x24), at0(0x14));
          if (L.has(x) || x === 0 || (o === 0x1c && x === m.u32(u32(hosts + 0x18)))) continue;
          if (near(x)) { h('a519a'); c.A(0x0052ffe0, L.a, x); }
        }
      }
      if (!full()) { h('a526a'); one(0x186); }
      draw(m, c, t, at0(0x44), 0x34, p => c.A(0x0081dbe0, p, 0, L.a, 0));
      L.free();
    } finally { done(); }
  });
  // 008a53b0 (the same): the eight of the first stage's rule 0x12 drawn in
  // pairs, crosswise
  def(0x008a53b0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x4c), at0 = o => u32(S + o);
    t = u32(t);
    const done = seh(R, E, 0x00a855c3);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: 0x00af7590, edi: 0 }), c = caller(R, S, r), st = v => m.w8(at0(0x48), v);
      const L = vec(R, c, at0(0x20));
      m.w32(at0(0x48), 0);
      const Q = vec(R, c, at0(0x30));
      st(1);
      const s = c.A(0x007b60b0, t, 0);
      m.w32(at0(0x14), 0x00c267d8); m.w32(at0(0x18), 0x12); m.w32(at0(0x1c), NONE);
      st(2);
      c.A(0x0081ada0, s, at0(0x14), Q.a, NONE);
      st(1);
      for (const k of [0, ...imms(0x008a5490, 0x4f, 5), ...imms(0x008a561b, 0x4f, 2)]) L.push(r.esi = c.X(Q.a, 0x24, k));
      const p = c.A(NEW, null, 0x30);
      m.w32(at0(0x10), p);
      st(3);
      const o = p !== 0 ? c.A(0x00815cd0, p, 1, L.a, 0, 0) : 0;
      st(1);
      c.A(0x007b5cb0, t, o, 1);
      Q.free();
      L.free();
    } finally { done(); }
  });
  // 008a5f30 (the same): the holders and the best of each continent, up to
  // sixteen; 008a5b70 (thiscall; a continent's kind, a list, how many (byte);
  // ret 0xc): that many of its countries' youth teams (kind 9) more on it, by
  // their countries' rank
  def(0x008a5f30, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x28), at0 = o => u32(S + o);
    t = u32(t);
    const done = seh(R, E, 0x00a854f3);
    try {
      save(R, u32(E - 0x20), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), L = vec(R, c, at0(0xc));
      m.w32(at0(0x24), 0);
      const last = () => c.A(0x007b4c00, t, 0), young = () => { const l = c.under([9], last); return c.A(0x00752b10, m.u32(u32(l + 4)), 9); };
      if (last() !== 0 && m.u32(u32(last() + 4)) !== 0 && young() !== 0) { h('5f95'); c.A(0x0052ffe0, L.a, young()); }
      for (let i = 0; i < 6; i++) c.A(0x008a5b70, t, imm(0x008a5fb9 + 0x10 * i), L.a, imm(0x008a5fb2 + 0x10 * i));
      if (L.n() > 0x10) { h('6019'); c.A(0x006aa760, L.a, 0x10, u32(m.u32(at0(0x14)) - 1), 1); }
      draw(m, c, t, at0(0x24), 0x34, p => c.A(0x0081dbe0, p, 0, L.a, 0));
      L.free();
    } finally { done(); }
  });
  def(0x008a5b70, 3, 'none', (R, _, kind, to, k) => {                        // untested
    const m = R.m, E = R.sp, B = u32((E - 4) & ~7), S = u32(B - 0x40), at0 = o => u32(S + o);
    kind = u32(kind); to = u32(to);
    save(R, E, 'ebp');
    const done = seh(R, B, 0x00a856b8);
    try {
      save(R, u32(B - 0x34), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), edi: 0 }), c = caller(R, S, r), L = vec(R, c, at0(0x20));
      const N = r.ebx = m.i32(u32(m.u32(m.u32(LANDS)) + 8));
      m.w32(at0(0x3c), 0);
      for (let i = 0; i < N; r.edi = ++i) {
        const x = r.esi = land(m, c, i);
        if (c.a(0x0075b980, x) === 0) continue;
        const area = m.u32(u32(x + 0x88));
        if (area !== 0 && c.X(area, 8) === kind) L.push(r.esi = c.A(0x00752b10, x, 9));
      }
      if (L.data() !== 0 && L.n() >= 2) L.sort(0, L.n(), 0x0074ef30);
      m.w32(at0(0x10), 0);
      r.edi = to;
      for (let i = 0; i16(i) < L.n() && m.u8(u32(E + 0xc)) !== 0; m.w32(at0(0x10), ++i)) {
        const x = c.X(L.a, 0x24, i), d = m.u32(u32(to + 4));
        m.w32(at0(0x14), x); m.w32(at0(0x18), 0x00af2fa4); m.w32(at0(0x1c), at0(0x14));
        let j = 0;
        while (d !== 0 && j < m.i16(u32(to + 8)) && m.u32(u32(d + 4 * j)) !== x) j++;
        if (d !== 0 && j < m.i16(u32(to + 8))) continue;
        c.X(to, 4, c.X(L.a, 0x24, i));
        m.w8(u32(E + 0xc), m.u8(u32(E + 0xc)) - 1);
      }
      L.free();
    } finally { done(); }
  });
  // (thiscall on the competition; a stage; ret 4) what is drawn on its day
  // (vf +0x78), or when a stage is over (+0x84)
  for (const [addr, one, two] of [[0x008a5db0, 0x008a20f0, 0x008a3e30], [0x008a5dd0, 0x008a2430, 0x008a2620],
    [0x008a5e80, 0x008a04f0, 0x008a2bb0], [0x008a5eb0, 0x008a3af0, 0x008a3e30]]) {
    def(addr, 1, 'none', (R, t) => {                                         // untested
      save(R, R.sp, 'esi');
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) }));
      c.A(one, t);
      c.A(two, t);
      if (addr === 0x008a5dd0) c.A(0x007b4ab0, t, 0xf, 4, 1);
    });
  }
  for (const [addr, f] of [[0x008a5f10, 0x008a4680], [0x008a5f20, 0x008a4f20], [0x008a69b0, 0x008a5f30]]) def(addr, 1, 'none', (R, t) => { caller(R, R.sp, regs(R, {})).A(f, t); });   // untested
  def(0x008a5780, 1, 'none', (R, t, stage) => {                              // untested
    if (R.m.u8(u32(stage + 8)) === 0) caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x008a53b0, t);
  });
  // (thiscall; a place's number (byte), its entry of 10 bytes or 0, a byte for
  // how many or 0; ret 0xc): how it goes on from each place (vf +0xcc): a
  // word, a rule's number, two bytes
  // (where each stands: how many places, then by place the word (0: 1), the
  // rule and the byte (0: 1, -1: 0))
  const WAYS = {
    0x0089db60: [0x0089db6c, [0, 0x0089db97, -1], [0, 0x0089dbab, 0], [0, 0x0089dbbf, 0], [0, 0x0089dbbf, 0], [0x0089dbda, 0x0089dbd0, 0],
      [0x0089dbf1, 0x0089dbe6, 0x0089dbed], [0x0089dbf1, 0x0089dbe6, 0x0089dbed]],
    0x0085b1d0: [0x0085b1dc, [0, 0x0085b207, -1], [0, 0x0085b21b, 0], [0x0085b22c, 0x0085b231, 0], [0x0085b24c, 0x0085b242, 0],
      [0x0085b263, 0x0085b258, 0x0085b25f], [0x0085b263, 0x0085b258, 0x0085b25f]],
    0x008a16e0: [0x008a16ec, [0, 0x008a171b, -1], [0, 0x008a172f, 0], [0, 0x008a1743, 0], [0, 0x008a1743, 0], [0x008a1754, 0x008a1759, 0],
      [0, 0x008a1770, 0], [0x008a177e, 0x008a1787, 0x008a1783]],
    0x0089d520: [0x0089d52c, [0x0089d549, 0x0089d552, 0x0089d54e], [0x0089d561, 0x0089d571, 0x0089d56d], [0x0089d561, 0x0089d571, 0x0089d56d],
      [0x0089d568, 0x0089d571, 0x0089d56d]],
  };
  for (const [addr, [n, ...rows]] of Object.entries(WAYS)) {
    def(Number(addr), 3, 'u8', (R, t, k, out, num) => {                      // untested
      const m = R.m;
      if (u32(num) !== 0) m.w8(num, imm(n));
      if (u32(out) === 0) return 1;
      const w = rows[i8(k)];
      if (w === undefined) return 0;
      m.w16(out, w[0] ? imm(w[0], 2) : 1); m.w32(u32(out + 4), imm(w[1], 4)); m.w8(u32(out + 8), w[2] > 0 ? imm(w[2]) : w[2] + 1); m.w8(u32(out + 9), 0);
      return 1;
    });
  }
  // 0089dc20 (thiscall on a competition; a team; ret 4): the pot of its
  // country in the season 2004
  // (its switch: a byte by country at 0089dc78, a jump by that at 0089dc64, to
  // a mov of al or to none)
  const pot = id => {
    const k = u32(id + imm(0x0089dc3a));
    if (k > imm(0x0089dc3d)) return 0;
    const to = imm(0x0089dc64 + 4 * imm(0x0089dc78 + k), 4);
    return (imm(to) & 0xff) === 0xb0 ? imm(to + 1) : 0;
  };
  def(0x0089dc20, 1, 'u8', (R, t, who) => {                                  // untested
    if (R.m.u16(u32(t + 0x7c)) !== 0x7d4) return 0;
    const c = caller(R, R.sp, regs(R, {}));
    return pot(c.X(c.A(0x0074d2f0, who), 8));
  });
  // 0089cdf0 (thiscall; an entry, one more; ret 8): the competition it leads
  // to, by its number
  def(0x0089cdf0, 2, 'u8', (R, t, e) => {                                    // untested
    R.m.w32(u32(e + 8), caller(R, R.sp, regs(R, {})).A(0x00547fb0, R.m.u32(0x00d54f20), 0x190a9));
    return 1;
  });
  // 0089e2d0 (thiscall on a competition; a file; ret 4): its byte +0x11c put out
  def(0x0089e2d0, 1, 'u8', (R, t, s) => {                                    // untested
    caller(R, R.sp, regs(R, {})).A(0x00974400, s, R.m.u8(u32(t + 0x11c)));
    return 1;
  });
  // 008a45b0 (thiscall on a competition; a match, one more; ret 8): the
  // country it is played in: the first of the group the home side is in
  def(0x008a45b0, 2, 'u8', (R, t, g) => {                                    // untested
    const m = R.m, E = R.sp, S = u32(E - 0x1c), L = u32(S + 4);
    g = u32(g);
    const done = seh(R, E, 0x00a85648);
    try {
      save(R, u32(E - 0x18), 'esi');
      const c = caller(R, S, regs(R, { esi: g }));
      if (m.u32(u32(g + 0x40)) === 0) return 0;
      m.w32(L, 0x00af2bc0); m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0);
      m.w32(u32(E - 4), 0);
      const p = c.A(0x00819e50, c.A(0x007b7bc0, t, 0, NONE), m.u32(u32(g + 0x10)));
      c.X(p, 0x1c, L);
      m.w32(u32(g + 8), m.u32(u32(m.u32(u32(c.X(L, 0x24, 0) + 0x1c)) + 0xc0)));
      const d = m.u32(u32(L + 4));
      if (d !== 0) c.A(FREE, null, d);
      return 1;
    } finally { done(); }
  });
  // 00819e50 (thiscall on a stage; a team; ret 4): its part the team is in
  // (vf +0x88), or 0
  def(0x00819e50, 1, 'u32', (R, t, who) => {                                 // untested
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, u32(E - 0x14), regs(R, { ebx: u32(who), ebp: t, esi: u32(t + 0x28) })), l = u32(t + 0x28);
    m.w8(I, 0);
    for (let i = 0; i < m.i8(u32(t + 0x30)); m.w8(I, ++i)) {
      const k = c.r.edi = m.u32(I);
      if (c.X(c.X(l, 0x24, k), 0x88, who) !== 0) return c.X(l, 0x24, k);
    }
    return 0;
  });

  // ---- days 338 of 2003 to 1 of 2004 -------------------------------------------------

  // 00652bb0 (cdecl-like, ret 8; two of the third table of the database): the
  // first entry of it that is neither
  def(0x00652bb0, 2, 'u32', (R, _, a, b) => {                                // untested
    const m = R.m, E = R.sp;
    a = u32(a); b = u32(b);
    if (a === 0 || b === 0) return 0;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const D = () => m.u32(0x00d54ee4), n = m.i32(u32(m.u32(D()) + 8));
    const r = regs(R, { ebx: b, ebp: a, esi: 0, edi: n }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n; r.esi = ++i) {
      const l = m.u32(D());
      const x = i < m.i32(u32(D() + 0x14)) ? c.X(u32(D() + 0xc), 0x24, i) : i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : 0;
      if (x !== a && x !== b) return x;
    }
    return 0;
  });
  // 007d09e0 (thiscall on a chain of blocks): emptied: each block's data and
  // the block itself given back
  def(0x007d09e0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, H = u32(u32(t) + 4), DEL = 0x009740b0;
    t = u32(t);
    save(R, E, 'esi');
    if (m.u32(H) !== 0) {
      save(R, u32(E - 4), 'ebp', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
      for (let e = m.u32(H); e !== 0; e = r.ebp) {
        r.edi = e;
        r.ebp = m.u32(u32(e + 4));
        c.A(DEL, null, m.u32(e));
        c.under([m.u32(e)], () => c.A(DEL, null, e));
        m.w32(H, r.ebp);
      }
    }
    m.w8(t, 0); m.w32(H, 0); m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
  });
  // 00655710 (cdecl): the year's end: every person's playing record's +0xcc
  // handed to 005ee270 (a jump to 005ee0a0) and set to nothing
  def(0x005ee270, 2, 'none', (R, t, who, x) => { C(R, R.sp, R.regs || {}, 0x005ee0a0, t, who, x); });   // untested
  def(0x00655710, 0, 'none', (R) => {                                        // untested
    const m = R.m, E = R.sp, D = () => m.u32(0x00d54efc), N = () => m.i32(u32(m.u32(D()) + 8));
    save(R, E, 'ebx', 'ebp');
    const r = regs(R, {}), c = caller(R, u32(E - 8), r);
    r.ebp = c.A(0x005edaf0, null);
    r.ebx = 0;
    if (N() <= 0) return;
    save(R, u32(E - 8), 'esi', 'edi');
    c.esp = u32(E - 0x10);
    for (let i = 0; i < N(); r.ebx = ++i) {
      const x = r.edi = i < m.i32(u32(D() + 0x14)) ? c.X(u32(D() + 0xc), 0x24, i) : c.X(m.u32(D()), 0x24, i);
      if (x === 0 || c.A(0x00722010, x) === 0) continue;
      const p = r.esi = c.A(0x00654f30, c.A(0x00722010, x));
      if (p === 0) continue;
      c.A(0x005ee270, r.ebp, x, m.u32(u32(p + 0xcc)));
      m.w32(u32(p + 0xcc), 0);
    }
  });
  // 007b9700 (thiscall on a competition; a club, a fixture; ret 8): asked of
  // the stage the fixture is of (+0x48; its vf +0x50)
  def(0x007b9700, 2, 'u32', (R, t, club, e) => {                             // untested
    const m = R.m, E = R.sp;
    e = u32(e);
    save(R, E, 'esi');
    if (e === 0) return 0;
    const k = m.i8(u32(e + 0x48));
    if (k < 0 || k >= m.i8(u32(t + 0x78))) return 0;
    m.w8(u32(E + 8), k);
    const c = caller(R, u32(E - 4), regs(R, { esi: e }));
    return c.X(c.X(u32(t + 0x70), 0x24, m.u32(u32(E + 8))), 0x50, club, e);
  });
  // 00620cd0 (thiscall; a club, a kind (byte); ret 8): has the club's list of
  // happenings (+0x1c) one of the kind
  def(0x00620cd0, 2, 'u8', (R, t, club, kind) => {                           // untested
    const m = R.m, E = R.sp, I = u32(E - 4), l = () => m.u32(u32(club + 0x1c));
    m.w32(I, t);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { esi: u32(club) }), c = caller(R, u32(E - 0xc), r), n = () => i8(c.A(0x00535bd0, l()));
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    for (let i = 0; i < n(); m.w8(I, ++i)) {
      if (m.u8(c.A(0x007530c0, l(), m.u32(I))) === (kind & 0xff)) return 1;
      r.ebx = lo(r.ebx, i + 1);
    }
    return 0;
  });
  // 004c48f0 (thiscall on a match's record, 0x3c bytes; another; ret 4): copied
  def(0x004c48f0, 1, 'u32', (R, t, from) => {                                // untested
    const m = R.m, E = R.sp;
    t = u32(t); from = u32(from);
    m.w32(t, 0x00af2e54);
    save(R, E, 'esi', 'edi');
    m.w32(u32(t + 4), 0x00ab53bc);
    for (const o of [8, 0xa]) m.w16(u32(t + o), m.u16(u32(from + o)));
    m.w32(u32(t + 0xc), m.u32(u32(from + 0xc)));
    caller(R, u32(E - 8), regs(R, { esi: t, edi: from })).A(0x004c1950, u32(t + 0x10), u32(from + 0x10));
    m.w8(u32(t + 0x28), m.u8(u32(from + 0x28)));
    for (const o of [0x2c, 0x30, 0x38]) m.w32(u32(t + o), m.u32(u32(from + o)));
    for (const o of [0x34, 0x35]) m.w8(u32(t + o), m.u8(u32(from + o)));
    return t;
  });
  // 006287d0 (thiscall on the news; a club, which run it is, its length, the
  // match's record by value; ret 0x48): a club's run of matches: won (2),
  // lost (4), not lost (1), not won (3), and what ends one (5, 6); one a week
  def(0x006287d0, 18, 'none', (R, t, club, how, n) => {                      // untested
    const m = R.m, E = R.sp, S = u32(E - 0x1b8), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), d = o => m.u32(at0(o));
    const VT = 0x00ab53bc, LAST = 0x00d51a18, NOW = 0x00d54f9c, YEAR = 0x00d54f9e, REC = u32(E + 0x10), N = at0(0x38), M = at0(0xc4);
    club = u32(club); how = u32(how);
    const done = seh(R, E, 0x00a68814);
    try {
      save(R, u32(E - 0x1a8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r), st = v => m.w8(u32(E - 4), v), kind = how & 0xff;
      w(0x20, t);
      m.w32(u32(E - 4), 0);
      w(0x34, c.A(PART, null, m.u8(0x00d0d30e)));
      c.A(0x00621a20, N);
      st(1);
      r.esi = VT;
      if ((m.u8(0x00d51a20) & 1) === 0) {
        // the day of the last one: made at the first call, given back at the end
        h('882f');
        m.w32(0x00d51a20, m.u32(0x00d51a20) | 1);
        m.w32(LAST, VT); m.w16(LAST + 6, 0x76c); m.w16(LAST + 4, 0);
      }
      r.edi = club;
      const next = club !== 0 ? c.A(0x009761a0, LAST, 7) : 0;
      if (club === 0 || m.u16(u32(next + 6)) > m.u16(YEAR) || (m.u16(u32(next + 6)) === m.u16(YEAR) && m.i16(u32(next + 4)) > m.i16(NOW))) {
        h('889c');
        c.A(0x0061e4b0, N);
        return;
      }
      m.w16(LAST + 4, m.u16(NOW)); m.w16(LAST + 6, m.u16(YEAR));
      c.A(0x0041e050, M);
      st(2);
      c.A(0x0041c5c0, M, club);
      m.w8(at0(0x30), m.u8(at0(0xff))); m.w8(at0(0x2c), m.u8(at0(0xfe)));
      const CODE = [0, ...immsAt([0x00628991, 0x00628998, 0x0062898a, 0x006289a4])];
      const area = () => { const x = c.A(0x0074d2f0, club); return x === 0 ? 0 : m.u32(u32(c.A(0x0074d2f0, club) + 0x88)); };
      const tell = () => {
        if (c.A(0x0074d2e0, club) === 0 || c.A(0x0074f5b0, club, 1) === 0) return;
        const lg = r.ebp = m.u32(u32(club + 0x30));
        if (lg === 0 || c.x(lg, 0x1c, 1) === 0 || m.i8(at0(0x100)) <= 5 || m.i8(u32(lg + 0x78)) > 1) return;
        const of = c.A(0x004064a0, CLUBS, m.u32(u32(REC + 0xc)));
        if (of === 0 || of !== lg) return;
        h('8966');
        r.ebx = how;
        if (CODE[kind]) { m.w8(at0(0x10), CODE[kind]); if (c.a(0x00620cd0, d(0x20), club, d(0x10)) !== 0) return; }
        if (m.u8(at0(0x2c)) === 0xa || m.u8(at0(0x30)) === 0xa) {
          h('89cc');
          const a = area();
          if (a !== 0 && c.X(m.u32(u32(c.A(0x0074d2f0, club) + 0x88)), 8) !== 3) return;
          if (m.u32(u32(club + 0x88)) !== 0) return;
        }
        const s = c.a(0x007b6e70, lg, 1);
        m.w8(at0(0x20), s);
        if (s === 4) return;
        if (c.x(lg, 0x1c, 1) !== 0) {
          h('8a38');
          w(0x24, VT); m.w16(at0(0x28), m.u16(NOW)); m.w16(at0(0x2a), m.u16(YEAR));
          st(3);
          const x = c.A(0x009761a0, at0(0x24), 1);
          w(0x10, VT); m.w16(at0(0x14), m.u16(u32(x + 4))); m.w16(at0(0x16), m.u16(u32(x + 6)));
          st(4);
          const rest = [at0(0x24), at0(0x10), club, 0, lg, 0];
          const e = r.esi = c.A(0x007d71c0, c.under(rest, () => c.A(SAME, c.A(0x007ce490, at0(0x10)))), ...rest);
          if (e !== 0 && c.x(e, 0) !== 0 && c.a(0x007b9700, lg, club, e) !== 0) { h('8ac4'); w(0x10, VT); w(0x24, VT); return; }
          st(2);
        }
        h('8ade');
        const g = m.i8(u32(REC + 0x34)), a = m.i8(u32(REC + 0x35));
        m.w8(at0(0x10), g > a ? (g - a <= 2 ? 2 : 1) : g < a ? (a - g > 2 ? 5 : 4) : 3);
        m.w8(at0(0x24), m.u8(u32(REC + 0x28)) === 1 ? 0 : 1);
        r.esi = 0;
        const last = [d(0x20), d(0x30), d(0x2c), 0, 0, 0, 0], V = at0(-0x34);
        c.under([...new Array(6).fill(undefined), ...last], () => { w(0x20, V); c.A(0x004c1950, V, u32(REC + 0x10)); });
        const by = [0, 1, 2, 3, 4, 5].map(i => m.u32(u32(V + 4 * i)));
        c.A(0x0057f960, N, club, m.u32(u32(REC + 0x30)), m.u32(u32(REC + 0x34)), m.u32(u32(REC + 0x35)), d(0x24), d(0x10), how, n, ...by, ...last);
        c.A(0x006501d0, d(0x34), N, lg, 5);
        for (const o of [0x1b, 0x1a, 0x19]) m.w8(at0(o), 0);
        w(0x1c, 0); m.w8(at0(0x18), 0xff);
        if (!CODE[kind]) return;
        m.w8(at0(0x18), CODE[kind]);
        r.edi = m.u32(u32(club + 0x1c));
        m.w8(at0(0x1a), 0x1e);
        c.A(0x00752700, r.edi, at0(0x18));
      };
      tell();
      st(1);
      c.A(0x00420ef0, M);
      c.A(0x0061e4b0, N);
      c.A(0x004c18a0, REC);
    } finally { done(); }
  });

  // 005832c0 (thiscall on a piece of news): its picture's number: by which of
  // two clubs its own is, and the mark +0x3c
  def(0x005832c0, 0, 'u8', (R, t) => {                                       // untested
    const m = R.m, a = m.u32(u32(t + 0x2c)), k = m.u8(u32(t + 0x3c));
    if (a === m.u32(u32(t + 0x24)) && k === 0) return 0x26;
    return a === m.u32(u32(t + 0x28)) && k === 0 ? 0x25 : 0x27;
  });

  // ---- a player's way back from a loan (008b2b10) ------------------------------

  // 0074f1a0 (thiscall on a squad; a man; ret 4): he is its own (+0x44); his
  // worth, if below 0, made positive
  def(0x0074f1a0, 1, 'none', (R, t, man) => {                                // untested
    const m = R.m;
    man = u32(man);
    if (man === 0) return;
    m.w32(u32(t + 0x44), man);
    const v = m.i32(u32(man + 0x28));
    if (v < 0) m.w32(u32(man + 0x28), -v);
    m.w8(u32(man + 0x41), 0);
  });
  // 0054c670 (thiscall on a message; a team, a kind (byte), a dword; ret 0xc)
  def(0x0054c670, 3, 'none', (R, t, team, kind, x) => {                      // untested
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    save(R, E, 'esi');
    m.w32(u32(t + 0x20), team);
    m.w32(u32(t + 0x2c), x);
    m.w8(u32(t + 0x28), kind);
    m.w32(u32(t + 0x24), team === 0 ? 0 : caller(R, u32(E - 4), regs(R, { esi: t })).A(0x00755a80, team));
  });

  // ---- a table --------------------------------------------------------------------

  // 007e3e10 (thiscall on a table; two clubs; ret 8): the match between two
  // neighbours decided by hand: the first goes above the second when that one
  // stood right before it, their places (+4, +0x42, +0x43) made certain; one
  // match less to play (+0x29)
  def(0x007e3e10, 2, 'none', (R, t, one, two) => {                           // untested
    const m = R.m, E = R.sp;
    t = u32(t); one = u32(one); two = u32(two);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 8), r), n = m.i8(u32(t + 0x20));
    const row = i => u32(m.u32(u32(t + 0x1c)) + i * 0x48), b = (x, o) => m.u8(u32(x + o)), wb = (x, o, v) => m.w8(u32(x + o), v);
    r.ebx = u32((r.ebx & ~0xff) | (n & 0xff));
    if (n > 0) {
      save(R, u32(E - 8), 'edi', 'ebp');
      c.esp = u32(E - 0x10);
      r.edi = one;
      let i = 0;
      while (i < n && m.u32(row(i)) !== one) i++;
      const sure = x => { wb(x, 0x43, b(x, 4)); wb(x, 0x42, b(x, 0x43)); };
      if (i < n) {
        let other = -1;
        if (i > 0) r.ebp = two;
        if (i > 0 && m.u32(row(i - 1)) === two) {
          h('3e62');
          other = i - 1;
          wb(row(i), 4, i - 1); wb(row(i - 1), 4, i);
        } else if (i < n - 1) { h('3ec7'); other = i + 1; }
        if (other >= 0) {
          r.edi = u32(i * 0x48);
          sure(row(i)); sure(row(other));
          c.A(0x007e3a20, t, row(i));
          c.A(0x007e3a20, t, row(other));
        }
      }
    }
    c.esp = u32(E - 8);
    m.w8(u32(t + 0x29), m.u8(u32(t + 0x29)) - 1);
    c.X(t, 0x70, 0, 0, 0, 0);
    m.w8(u32(t + 0x2a), 1);
  });

  // 008197e0 (thiscall on a stage): how many of its parts (+0x28, +0x30) are
  // not over (vf +8)
  def(0x008197e0, 0, 'u8', (R, t) => {                                       // untested
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    save(R, E - 8, 'ebx', 'edi');
    const r = regs(R, { edi: t });
    let left = 0;
    r.ebx = u32((r.ebx & ~0xff));
    m.w8(u32(E - 5), 0); m.w8(I, 0);
    if (m.i8(u32(t + 0x30)) <= 0) return 0;
    save(R, u32(E - 0x10), 'esi');
    r.esi = u32(t + 0x28);
    const c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i < m.i8(u32(t + 0x30));) {
      if (c.x(c.X(u32(t + 0x28), 0x24, m.u32(I)), 8, 0) === 0) m.w8(u32(E - 5), ++left);
      r.ebx = u32((r.ebx & ~0xff) | (++i & 0xff));
      m.w8(I, i);
    }
    return left & 0xff;
  });

  // ---- a club through to a competition (007b4e00) -----------------------------------

  // 006a6420 (thiscall on the managers' part; a man, a dword; ret 8): his
  // entry of it, if any, told
  def(0x006a6420, 2, 'none', (R, t, man, x) => {                             // untested
    if (u32(man) === 0) return;
    const c = caller(R, R.sp, regs(R, { eax: u32(man) })), e = c.A(0x006a6370, t, man, 0);
    if (e !== 0) c.A(0x0041bd60, e, x);
  });
  // 00611db0 (thiscall on the board's part; a competition, a club; ret 8): its
  // manager answers for the club's going through or out: praised (and the
  // news of it), or the news alone
  def(0x00611db0, 2, 'none', (R, t, comp, club) => {                         // untested
    const m = R.m, E = R.sp, S = u32(E - 0x90), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v);
    comp = u32(comp); club = u32(club);
    const done = seh(R, E, 0x00a67880);
    try {
      save(R, u32(E - 0x80), 'ebx', 'ebp', 'edi');
      const r = regs(R, { ebx: u32(t) }), c = caller(R, u32(E - 0x8c), r), k = a => m.u8(a);
      const news = c.A(PART, null, k(0x00d0d30e));
      w(0x14, news);
      const men = c.under([k(0x00d0d30e)], () => c.A(PART, null, k(0x00d0d310)));
      r.ebp = men;
      const press = c.under([k(0x00d0d310), k(0x00d0d30e)], () => c.A(PART, null, k(0x00d0d326)));
      r.edi = comp;
      w(0x18, press);
      if (comp === 0) return;
      save(R, u32(E - 0x8c), 'esi');
      c.esp = S;
      r.esi = club;
      const boss = () => c.A(0x0074f5b0, club, 1), man = () => vb(m, boss(), 4), he = () => c.A(SAME, man());
      if (club === 0 || boss() === 0) return;
      m.w8(at0(0x10), c.A(0x007b5470, comp, club));
      const figure = () => m.u32(u32(comp + 0xb0)), who = () => { const b = boss(); return b === 0 ? 0 : vb(m, b, 4); };
      const how = [club, comp];
      if (c.a(0x00611d00, t, club, m.u32(at0(0x10))) !== 0 && boss() !== 0) {
        h('1e65');
        if (boss() !== 0 && he() !== 0 && men !== 0) {
          const x = man();
          c.A(0x00679e40, men, c.under([club], () => c.A(SAME, x)), club);
        }
        r.ebx = news;
        if (news !== 0 && figure() !== 0) {
          h('1ecd');
          const M = at0(0x1c);
          c.A(0x00611990, M);
          m.w32(u32(E - 4), 0);
          c.A(0x0055fb10, M, who(), ...how, figure(), m.u32(at0(0x10)));
          c.A(0x00650040, news, M, club, 0xa);
          if (boss() !== 0 && he() !== 0) {
            r.edi = press;
            if (press !== 0) {
              const x = man();
              c.A(0x00659030, press, c.under([club, 0], () => c.A(SAME, x)), club, 0);
            }
          }
          m.w32(u32(E - 4), NONE);
        }
        c.A(0x0074eac0, club);
        if (he() === 0 || c.x(he(), 0x140) !== 0) return;
        h('1fd3');
        const x = man(), v = c.under([0], () => c.A(0x00722090, c.A(SAME, x)));
        c.A(0x006a6420, c.under([v, 0], () => c.A(0x006a6000, null)), v, 0);
      } else {
        r.ebx = news;
        if (news === 0 || figure() === 0) return;
        h('2015');
        const M = at0(0x50);
        c.A(0x00611960, M);
        m.w32(u32(E - 4), 1);
        c.A(0x0055f800, M, who(), ...how, figure(), m.u32(at0(0x10)));
        c.A(0x0064fd50, news, M, club, 0);
      }
    } finally { done(); }
  });

  // ---- a stage over, and what follows it -------------------------------------------

  const DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, RAND = 0x00982790, RNG = 0x00eee510;
  // _ftol (00a40030) called at esp, returning to ra
  function ftolAt(R, esp, ra, x) {
    return RB.ftolAt(R, u32(esp), ra, x);
  }
  const bits = u => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, u); return d.getFloat32(0); };
  // a list of pointers at `a` as the constructors leave it
  function bare(m, a) { m.w32(u32(a + 4), 0); m.w16(u32(a + 8), 0); m.w32(a, 0x00af7590); m.w16(u32(a + 0xc), 0); }

  // 00750160 (thiscall on a list; another; ret 4): the other's put after it
  def(0x00750160, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, esi: 0, edi: o }), c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < m.i16(u32(o + 8)); r.esi = ++i) c.X(t, 4, m.u32(c.X(o, 0x1c, i)));
  });
  // 0071afd0 (thiscall on a list of records; a first word; ret 4): the record
  // that begins with it taken out; was there one
  def(0x0071afd0, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i < m.i16(u32(t + 8)); r.edi = ++i) {
      r.ebx = u32(x);
      if (m.u32(c.X(t, 0x24, i)) !== u32(x)) continue;
      h('affc');
      c.X(t, 0x10, i, 1, 1);
      return 1;
    }
    return 0;
  });
  // 007b58e0 (thiscall on a competition; a club; ret 4): its entry in the
  // list +0xec when that one counts (+5), or 0
  def(0x007b58e0, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp, L = u32(t + 0xec);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), esi: 0 }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < m.i16(u32(t + 0xf4)); r.esi = ++i) {
      r.ebp = u32(club); r.edi = L;
      const e = c.X(L, 0x24, i);
      if (m.u32(e) === u32(club) && m.u8(u32(e + 5)) !== 0) return e;
    }
    return 0;
  });
  // 00801bd0 (thiscall on a cup; the sides through, 8 or 16; ret 4): put into
  // the order of the draw, one of two by a toss
  def(0x00801bd0, 1, 'none', (R, t, list) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c), done = seh(R, E, 0x00a7d9e8);
    list = u32(list);
    try {
      save(R, u32(E - 0x1c), 'esi', 'edi');
      const r = regs(R, { esi: list, edi: 0 }), c = caller(R, u32(E - 0x24), r);
      bare(m, L);
      m.w32(u32(E - 4), 0);
      const n = m.u16(u32(list + 8));
      if (n !== 8 && n !== 0x10) { h('1c1a'); c.A(0x004fd420, L); return; }   // untested
      const toss = c.A(RAND, RNG, 2) !== 0;
      h(toss ? '1c4f' : '1d65');
      const order = [0, ...imms(toss ? 0x00801c5f : 0x00801d75, 0x13, 7)];
      if (n === 0x10) order.push(...(toss ? [...imms(0x00801cef, 0x13, 6), imm(0x00801d5f)] : [...imms(0x00801e05, 0x13, 6), imm(0x00801e75)]), imm(0x00801e8c));
      for (const k of order) c.A(0x0052ffe0, L, c.X(list, 0x24, k));
      c.X(list, 0x18, 1, 1);
      c.A(0x00750160, list, L);
      drop(m, c, L);
    } finally { done(); }
  });
  // the list at `a` thrown away
  function drop(m, c, a) {
    const p = m.u32(u32(a + 4));
    c.r.esi = m.u32(0x00ab51dc);
    m.w32(a, 0x00af7590);
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(a + 4), 0); }
    m.w16(u32(a + 8), 0); m.w16(u32(a + 0xc), 0);
    m.w32(a, 0x00af2bc0);
  }
  // 008032c0 (thiscall on a cup): its next stage: the sides through from the
  // one before (0081ada0 by the key 7), in order, two matches a tie
  def(0x008032c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c), K = u32(E - 0x28), state = u32(E - 4), done = seh(R, E, 0x00a7d8eb);
    t = u32(t);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, u32(E - 0x34), r);
      bare(m, L);
      m.w32(state, 0);
      m.w32(K, 0x00c267d8); m.w32(u32(K + 4), 7); m.w32(u32(K + 8), NONE);
      m.w8(state, 1);
      const from = c.under([K, L, NONE], () => c.A(0x007b7bc0, t, 1, NONE));
      c.A(0x0081ada0, from, K, L, NONE);
      m.w8(state, 0);
      c.A(0x00801bd0, t, L);
      const p = c.A(NEW, null, 0x30);
      m.w32(u32(E - 0x2c), p);
      m.w8(state, 2);
      const o = p !== 0 ? c.A(0x00815cd0, p, 2, L, 0, 0) : 0;
      m.w8(state, 0);
      c.A(0x007b5cb0, t, o, 1);
      drop(m, c, L);
    } finally { done(); }
  });
  // 00801f10 (thiscall on a cup): the money for its winners: by the country's
  // standing (+0xa7), less by the way they came in, a half for the small ones
  def(0x00801f10, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, L = u32(E - 0x1c), done = seh(R, E, 0x00a7d9e8);
    t = u32(t);
    try {
      save(R, u32(E - 0x24), 'ebx', 'ebp');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, u32(E - 0x2c), r);
      bare(m, L);
      m.w32(u32(E - 4), 0);
      const from = c.A(0x007b60b0, t, 1), n = () => m.i16(u32(L + 8));
      m.w32(u32(E - 0x20), from);
      if (from === 0) { h('1f57'); c.A(0x004fd420, L); return; }            // untested
      save(R, u32(E - 0x2c), 'esi');
      c.esp = u32(E - 0x30);
      c.X(from, 0x1c, L);
      if (n() > 0) {
        save(R, u32(E - 0x30), 'edi');
        c.esp = u32(E - 0x34);
        for (let i = 0; i < n(); r.ebx = ++i) {
          const x = r.edi = c.X(L, 0x24, i);
          const over = k => m.i8(u32(c.A(0x0074d2f0, x) + 0xa7)) > k;
          const top = over(0x11) ? 0x1c9c380 : over(0xe) ? 0x1312d00 : over(0xa) ? 0x989680 : over(5) ? 0x4c4b40 : 0x1e8480;
          let v = r.esi = c.A(0x0098b2c0, null, top, 0, 0x16, 0);
          m.w32(u32(E - 0x24), v);
          const e = c.A(0x007b58e0, t, x), by = e === 0 ? 0 : ({ 5: 0x00bfe1b0, 6: 0x00c286c0, 3: 0x00beaea8 })[m.u8(u32(e + 4))] || 0;
          if (by !== 0) { h('2062:' + by.toString(16)); v = r.esi = ftolAt(R, c.esp, 0x00802067, i32(v) * f64(m, by)); }
          const g = c.A(0x007c3e50, c.under([x, 0], () => c.X(t, 0x114)), x, 0);
          if (g !== 0 && m.i8(u32(g + 9)) > 5) { h('2088'); v = r.esi = u32(Math.trunc(i32(v) / 2)); }
          c.A(0x007b4ae0, t, x, v, 8, m.u32(u32(E - 0x20)));
        }
        c.esp = u32(E - 0x30);
      }
      drop(m, c, L);
    } finally { done(); }
  });
  // 00606b90 (thiscall on 0x64 bytes; a match; ret 4): a copy of it
  def(0x00606b90, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(t + o), v), done = seh(R, E, 0x00a66e96);
    t = u32(t);
    save(R, u32(E - 0x10), 'esi');
    w(0, 0x00ae4b00);
    m.w32(u32(E - 0x10), t);
    for (const [o, vt] of [[0x24, 0x00add61c], [0x30, DATE_VT]]) { m.w16(u32(t + o + 6), 0x76c); m.w16(u32(t + o + 4), 0); w(o, vt); }
    m.w8(u32(t + 0x2c), 0);
    m.w32(u32(E - 4), 0);
    m.w8(u32(E - 4), 1);
    w(0x54, 0x1d4c); w(0x58, 0x186a); w(0x5c, 0x4e2);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x007b16d0, t, x);
    done();
    return t;
  });

  // ---- the transfers of last year put away -------------------------------------------

  // 006c8600 (thiscall on a transfer kept; a file; ret 4): written
  def(0x006c8600, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, at = o => u32(t + o);
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r), id = m.u32(t);
    let who = 0;
    if (id !== NONE) {
      const L = m.u32(0x00d54efc);
      if (i32(id) < m.i32(u32(L + 0x14))) who = c.X(u32(L + 0xc), 0x24, id);
      else { h('8622'); const l = m.u32(L); if (i32(id) < m.i32(u32(l + 8))) who = c.X(l, 0x24, id); }
    }
    r.esi = f;
    return c.a(0x0072c4d0, CLUBS, who, f, 0) !== 0
      && c.a(0x007388a0, CLUBS, m.u32(at(4)), f, 0, 0) !== 0 && c.a(0x007388a0, CLUBS, m.u32(at(8)), f, 0, 0) !== 0
      && c.a(0x00974440, f, m.u32(at(0xc))) !== 0 && c.a(0x00974400, f, m.u8(at(0x10))) !== 0
      && c.x(at(0x14), 0xc, f) !== 0 && c.a(0x00974400, f, m.u8(at(0x1c))) !== 0 ? 1 : 0;
  });
  // 006ca5f0 (thiscall on the transfers kept): those older than fifty-two
  // weeks added to their years' files and taken out of memory
  def(0x006ca5f0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x4bc), F = u32(S + 0x74), DIR = u32(S + 0x1c), NAME = u32(S + 0x38), D = u32(S + 0x14);
    const state = u32(E - 4), done = seh(R, E, 0x00a6ce12), L = u32(t + 0x28);
    t = u32(t);
    try {
      save(R, u32(E - 0x4ac), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: 0, esi: t }), c = caller(R, S, r);
      const from = c.A(0x005e9c60, DATE, u32(S + 0x2c), 0x34);
      m.w32(D, DATE_VT); m.w16(u32(D + 4), m.u16(u32(from + 4))); m.w16(u32(D + 6), m.u16(u32(from + 6)));
      m.w32(u32(S + 0x2c), DATE_VT);
      m.w32(state, 0);
      c.A(0x009800e0, DIR, 0x00eee4e0);
      m.w8(state, 1);
      c.A(0x00401110, F);
      m.w8(state, 2);
      c.A(0x00981770, NAME, 0x00ab6849);
      m.w8(state, 3);
      let n = 0, year = 0, ok = true;
      const shut = () => { if (m.u32(u32(F + 0xc)) !== 0) c.A(0x00975390, F); };
      m.w32(u32(S + 0x10), 0);
      r.edi = 0;
      for (let i = 0; i < m.i32(u32(t + 0x30)); r.ebx = ++i) {
        const e = r.edi = c.X(L, 0x24, i), y = m.u16(u32(e + 0x1a)), y0 = m.u16(u32(D + 6));
        if (y > y0 || (y === y0 && m.i16(u32(e + 0x18)) >= m.i16(u32(D + 4)))) break;
        h('a6d4');
        if (y !== year) {
          h('a6df');
          year = r.ebp = y;
          shut();
          c.A(0x006c2230, t, y, NAME);
          const O = u32(S - 0x1c);
          c.under([undefined, undefined, undefined, undefined, 4, 1, 0], () => {
            m.w32(u32(S + 0x28), O);
            m.w32(O, 0x00ab60ac);
            c.A(0x00401090, O, 0x00ab6258);
          });
          if (!opened(R, c, F, DIR, NAME, 4)) { h('a7e4'); ok = false; break; }   // untested
        }
        c.A(0x006c8600, e, F);
        m.w32(u32(S + 0x10), ++n);
      }
      if (ok) {
        r.edi = n;
        shut();
        if (n !== 0) { h('a782'); r.edi = n - 1; c.X(L, 0x14, 0, n - 1, 1); }
      }
      m.w32(NAME, 0x00ab534c); m.w32(F, 0x00ab5384);
      m.w8(state, ok ? 5 : 4);
      c.A(0x00975390, F);
      m.w8(state, 0);
      m.w32(F, 0x00ab535c);
      c.A(0x0097f700, DIR);
    } finally { done(); }
  });
  // 009750a0 with a filter's record by value (as openAt in game-day-s08.js)
  function opened(R, c, F, dir, name, mode) {
    const m = R.m, S = c.esp, V = u32(S - 0x1c);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), mode);
    m.w32(u32(S - 0x20), name); m.w32(u32(S - 0x24), dir);
    return (raw(R, c, u32(S - 0x28), 0x009750a0, F, dir, name, V, mode, 1, 0) & 0xff) !== 0;
  }
  // a call whose arguments are in the frame already, entered at `sp`
  function raw(R, c, sp, a, ecx, ...args) {
    const was = R.sp, regs0 = R.regs;
    R.sp = sp; R.regs = Object.assign({}, c.r);
    try { return (c.r.eax = u32(R.call(a, ecx, ...args))); } finally { R.sp = was; R.regs = regs0; }
  }

  // ---- offers ------------------------------------------------------------------------

  // 0061f510 (on the news about players; a person; ret 4): has something of
  // kind 0x55 happened to this one
  def(0x0061f510, 1, 'u8', (R, t, q) => {
    const m = R.m, E = R.sp;
    q = u32(q);
    save(R, E, 'esi');
    const r = regs(R, { esi: q }), c = caller(R, u32(E - 4), r);
    if (q === 0 || c.A(0x00722030, q) === 0) return 0;                      // untested
    save(R, u32(E - 4), 'ebx');
    c.esp = u32(E - 8);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 4), 0);
    for (let i = 0; i < i8(c.X(q, 0xa8));) {
      const e = c.X(q, 0xa4, m.u32(u32(E + 4)));
      if (e !== 0 && m.u8(e) === 0x55) { h('f573'); return 1; }
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E + 4), i);
    }
    return 0;
  });
  // 00644050 (a player, the contract; ret 8): the offer was refused: how
  // pleased the player is with the contract (+0x30), and, when it is a big
  // name, the young ones who look up to this one are upset too
  def(0x00644050, 2, 'none', (R, _, p, con) => {
    const m = R.m, E = R.sp, L = u32(E - 0x24), IT = u32(E - 0x18), flag = u32(E + 8), state = u32(E - 4), done = seh(R, E, 0x00a68c40);
    p = u32(p); con = u32(con);
    try {
      save(R, u32(E - 0x30), 'ebp');
      const r = regs(R, {}), c = caller(R, u32(E - 0x34), r);
      const reg = c.A(PART, null, m.u8(0x00d0d310));
      m.w32(u32(E - 0x2c), reg);
      c.esp = u32(E - 0x38);
      const news = c.A(PART, null, m.u8(0x00d0d315));
      c.esp = u32(E - 0x34);
      r.ebp = p;
      m.w32(u32(E - 0x28), news);
      if (p === 0) return;                                                  // untested
      save(R, u32(E - 0x34), 'edi');
      c.esp = u32(E - 0x38);
      r.edi = con;
      if (con === 0) return;                                                // untested
      m.w8(flag, 0);
      const own = o => c.X(vb(m, p, 4), o), club = own(0x98);
      m.w32(u32(E - 0x30), club);
      if (club === 0) return;                                               // untested
      save(R, u32(E - 0x38), 'ebx', 'esi');
      c.esp = u32(E - 0x40);
      const was = m.i8(u32(con + 0x30));
      r.ebx = lo(r.ebx, was);
      let v = r.esi = was - i8(own(0x16c));
      if (i8(own(0x17c)) < 6) { h('4106'); v -= 0x19; if (v > 0) v = 0; }
      else if (v > 0 && i8(c.X(p, 0x19c)) > 0x28) { h('4126'); v -= 0xa; }  // untested
      m.w8(u32(con + 0x30), Math.max(-0x64, Math.min(0x64, v)));
      const word = o => i16(c.X(p, o));
      let big = word(0x10) > 0x1388;
      if (!big) { r.edi = club; big = i16(c.A(0x00754570, club)) > 0x1770; }
      if (big) { h('4166'); c.A(0x00691f00, m.u32(u32(E - 0x2c)), p, 0, NONE, NONE, 0); }
      r.edi = club;
      if (word(0x10) <= 0xcb2 || word(4) <= 0x64 || c.A(0x00753030, club) === 0 || m.u32(u32(E - 0x28)) === 0) return;
      h('41bd');
      r.esi = 0;
      if (c.a(0x0061f510, news, vb(m, p, 4)) !== 0) return;
      if (c.a(0x00754400, club) === 0xfe || c.a(0x00754400, club) === 0xff) { h('41eb'); m.w8(flag, 1); }
      m.w32(L, 0x00bf8b7c); m.w32(u32(L + 4), 0); m.w8(u32(L + 8), 0);
      m.w32(state, 0);
      c.A(0x00724ee0, vb(m, p, 4), L);
      if (m.u8(u32(L + 8)) !== 0) {
        m.w8(u32(E - 0x2c), 0);
        if (m.i8(u32(L + 8)) > 0) {
          for (let i = 0; i < m.i8(u32(L + 8)); m.w8(u32(E - 0x2c), ++i)) {
            c.A(0x006315f0, L, IT, m.u32(u32(E - 0x2c)));
            const q = r.esi = m.u32(u32(IT + 4));
            m.w8(state, 1);
            upset(q);
            m.w8(state, 0);
            m.w32(IT, 0x00bf6760);
          }
        }
      }
      c.A(0x00636a80, L);
      function upset(q) {
        r.edi = club;
        const pt = () => c.A(0x00722050, q), fig = o => i8(c.X(vb(m, pt(), 4), o));
        if (q === 0 || pt() === 0) return;
        const age = i8(c.X(vb(m, pt(), 4), 0x28, 0));
        if (age < 0x13 || (age < 0x15 && i16(c.X(pt(), 0xc)) < 0xcb2)) return;
        const rel = c.a(0x00769960, c.under([club], pt), club);
        r.ebx = lo(r.ebx, rel);
        if (pt() === p) return;
        h('42bf');
        if (fig(0x16c) < 0xa || fig(0x174) > 0xc) {
          if (rel !== 1 && rel !== 2 && rel !== 3) return;
          h('430c');                                                        // untested
          if (fig(0x164) < 0xa) return;
          const a = r.edi = u32(fig(0x174)), b = r.ebp = c.A(RAND, RNG, 6);
          const x = i32(c.A(RAND, RNG, a));
          r.ebp = p;
          if (x >= i32(b) + 7) return;
        }
        const his = r.edi = c.X(vb(m, pt(), 4), 0xdc);
        if (his === 0) return;
        if (m.u8(flag) !== 0) {
          h('4398');                                                        // untested
          c.A(0x00764ef0, his, 0, 0x40000);
          if (c.A(RAND, RNG, u32(fig(0x170))) === 0) c.A(0x00764ef0, his, 0x800000, 0);
        } else if (rel !== 7 && rel !== 6 && rel !== 5) { h('43e8'); c.A(0x00764ef0, his, 0x400, 0); }
      }
    } finally { done(); }
  });
  // 00693010 (thiscall on the transfer market; a player, a club, a sum asked,
  // money more; ret 0x10): would the club rather have this one than those its
  // plans name: 0 yes (its plan is set to him), or why not (1 .. 7)
  def(0x00693010, 4, 'u32', (R, t, p, club, sum, more) => {                 // untested
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); club = u32(club); sum = i32(sum); more = i32(more);
    save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebp: p, esi: 0 }), c = caller(R, u32(E - 0x40), r);
    const out = v => lo16(r.eax, v);
    m.w32(u32(E - 0x28), t);
    if (p === 0) return out(0);
    r.ebx = club;
    const team0 = () => c.A(0x00723c90, vb(m, p, 4));
    if (club === 0 || team0() === 0 || team0() === club) return out(0);
    if (c.x(p, 0x20) !== 0) {
      const x = c.A(0x007690e0, p, 0);
      if (x !== 0 && i16(c.A(0x007724a0, x, 0)) > 0x1e) { h('3088'); return out(1); }
    }
    save(R, u32(E - 0x40), 'edi');
    c.esp = u32(E - 0x44);
    const PLACE = u32(E - 0x10), TMP = u32(E - 8), took = u32(E + 8);
    m.w16(u32(PLACE + 4), 0); m.w32(PLACE, 0x00ab5410);
    m.w32(u32(E - 0x24), 0); m.w32(u32(E - 0x1c), 0);
    m.w8(took, 0);
    let paid = 0, less = 0, badly = 0, half = 0, dear = 0;
    r.esi = vb(m, p, 4);
    if (c.X(vb(m, p, 4), 0xe4, team0()) === 0) return out(0);
    const land = r.edi = c.A(0x0074d2e0, club);
    if (land === 0 || c.X(p, 0x80) === 0) return out(0);
    const pl = m.u16(u32(c.A(0x0071e9d0, c.under([TMP], () => c.X(p, 0x80)), TMP) + 4));
    m.w16(u32(PLACE + 4), pl);
    if (pl === 0) return out(0);
    const worth = i32(c.X(p, 0x1c));
    const f = x => Math.fround(x);
    let k;
    if (sum === 0) k = worth !== 0 ? f(1.2) : f(1.3);
    else if (worth === 0) k = f(1.4);
    else {
      const q = f(worth / sum);
      // where the bounds (doubles of .rdata) and what each gives stand
      const steps = [[0x00adb608, 0x006931b7], [0x00ab5ec0, 0x006931d5], [0x00bfdca0, 0x006931f3], [0x00beebd8, 0x00693211], [0x00adb570, 0x0069322f],
        [0x00ab62b8, 0x0069324d], [0x00bfdd00, 0x0069326b], [0x00bfe068, 0x00693286], [0x00beaea8, 0x006932a1], [0x00ab5ec8, 0x006932bc], [0x00bfc698, 0x006932ca]];
      const step = steps.find(([a]) => q >= f64(m, a));
      k = bits(imm(worth / sum >= 5 ? 0x00693199 : step ? step[1] : 0x006932df, 4));
    }
    const row = c.A(0x00678470, t, m.u32(u32(land + 8)));
    if (row === 0) return out(0);
    for (let i = 0; i < m.i8(u32(row + 1)); i++) {
      const e = r.esi = u32(m.u32(u32(row + 4)) + 0x28 * i), d = o => m.u32(u32(e + o));
      if (e === 0 || c.a(0x00722540, null, m.u8(e)) !== 0) continue;
      if (i32(c.A(0x0068b4b0, p, land, 0, m.u8(u32(e + 0x26)), 0, 0)) < -5000) { dear = 1; continue; }
      const w = m.u16(u32(e + 2));
      m.w32(TMP, 0x00ab5410); m.w16(u32(TMP + 4), w);
      if (c.a(0x0071d670, PLACE, TMP) === 0) continue;
      if (d(0x1c) === d(0x14)) continue;
      if (sum > i32(u32(d(0xc)) + more) * 0.5 && sum > 0x1388) { paid = 1; continue; }
      m.w8(took, 1);
      const how = r.edi = c.A(0x00678210, t, club, e);
      const value = q => {
        const z = [0, 0, 0, 0, 0, 0, 0, 0, 0], mgr = c.under(z, () => c.A(0x0074f5b0, club, 1));
        return i32(c.A(0x006861d0, q, w, how, club, mgr, ...z));
      };
      const other = id => {
        if (i32(id) <= -1) return null;
        const x = c.A(0x00404730, m.u32(u32(t + 0x60)), id);
        const q = x !== 0 ? c.A(0x00722050, x) : 0;
        return q !== 0 ? value(q) : null;
      };
      // (a man found keeps his figure for the plans after)
      const a = other(d(0x1c));
      if (a !== null) m.w32(u32(E - 0x24), a);
      const b = other(d(0x14));
      if (b !== null) m.w32(u32(E - 0x1c), b);
      const v1 = m.i32(u32(E - 0x24)), v2 = m.i32(u32(E - 0x1c)), v0 = value(p);
      const mine = () => { m.w32(u32(e + 0x14), m.u32(u32(vb(m, p, 4) + 8))); m.w32(u32(e + 0xc), d(0xc) + more); };
      if (v1 > 0) {
        if (v0 >= k * v1) { h('353c'); mine(); break; }
        if (v0 < f(1.2) * v1) badly = 1; else less = 1;
      } else {
        if (f(0.8) * v2 <= v0) { h('355b'); mine(); break; }
        half = 1;
      }
    }
    const did = m.u8(took) !== 0;
    if (paid) return out(7);
    if (less) return out(3);
    if (badly) return out(4);
    if (half) return out(5);
    if (dear) return out(did ? 6 : 2);
    return out(did ? 0 : 2);
  });

  // ---- the qualifying of a continent, its next year --------------------------------------

  // 008af080 (thiscall on a competition; -; ret 4): how many of its places the
  // cup before it (+0xb0) fills, then its draw
  def(0x008af080, 1, 'none', (R, t) => {
    const m = R.m, E = R.sp, cup = m.u32(u32(t + 0xb0));
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: cup, edi: t }), c = caller(R, u32(E - 0xc), r);
    const n = k => { const v = c.A(0x008ab5f0, cup, 4, k); r.ebx = lo(r.ebx, v); return v; };
    const has = cup !== 0 && c.x(cup, 0x1c, 1) !== 0;
    h(has ? 'f09e' : 'f0eb');
    m.w8(u32(t + 0x11c), has ? n(0xc) + n(3) : 0);
    m.w8(u32(t + 0x11d), has ? n(9) + n(4) : 0);
    c.A(0x008ad070, t);
  });
  // 008ad070 (thiscall on the same): its countries' first teams, those of one
  // continent's cups in the list +0x120 and the others in +0x130 (35 at most);
  // the best of each drawn, 24 and 6 less the places filled
  const notThem = () => {
    const lo = imm(0x008ad151, 4), up = lo + imm(0x008ad15d);
    return new Set([lo, up, up + imm(0x008ad166), ...immsAt([0x008ad144, 0x008ad16a, 0x008ad175], 4)]);
  };
  def(0x008ad070, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), state = u32(E - 4), done = seh(R, E, 0x00a85aae), at = o => u32(t + o);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, edi: t }), c = caller(R, S, r);
      m.w32(u32(S + 0x18), t);
      const V = vec(R, c, u32(S + 0x1c), 0x23, 0x00c40ab0);
      m.w32(state, 0);
      c.X(at(0x120), 0x18, 1, 1);
      c.X(at(0x130), 0x18, 1, 1);
      const cup = m.u32(at(0xb0));
      const not = notThem();
      let got = 0;
      for (let i = r.ebx = 0; got < 0x23; r.ebx = ++i) {
        const W = m.u32(LANDS), all = m.u32(W);
        if (i >= m.i32(u32(all + 8))) break;
        const land = r.esi = i < m.i32(u32(W + 0x14)) ? c.X(u32(W + 0xc), 0x24, i) : c.X(all, 0x24, i);
        const part = m.u32(u32(land + 0x88));
        if (part === 0 || c.X(part, 8) !== 4 || not.has(c.X(land, 8))) continue;
        if (cup !== 0 && c.x(cup, 0x1c, 1) !== 0 && c.a(0x0089dda0, cup, first(m, c, land)) !== 0) { h('d1ac'); continue; }
        const q = m.u32(u32(land + 0x8c));
        const near = q !== 0 && (c.X(q, 8) === 3 || c.X(q, 8) === 0xc);
        c.X(at(near ? 0x120 : 0x130), 4, first(m, c, land));
        m.w32(u32(S + 0x10), ++got);
      }
      r.esi = at(0x120); r.ebx = m.u32(0x00ab51ec);
      for (const L of [at(0x120), at(0x130)]) {
        const d = m.u32(u32(L + 4)), n = m.i16(u32(L + 8));
        if (L !== at(0x120)) r.ebp = L;
        if (d !== 0 && n >= 2) c.A(QSORT, null, d, n, 4, 0x0074ef10);
      }
      c.A(0x007b98b0, t, at(0x120), NONE, NONE, NONE);
      c.A(0x007b98b0, t, at(0x130), NONE, NONE, NONE);
      r.ebp = m.u32(0x00ab51d8);
      const take = (L, most, filled) => {
        for (let i = r.ebx = 0; i < i8(most - m.u8(at(filled))); r.ebx = ++i) {
          V.push(c.X(L, 0x24, 0), false);
          r.esi = L;
          c.X(L, 0x10, 0, 1, 1);
        }
      };
      const put = (size, k, make) => {
        const p = c.A(NEW, null, size);
        m.w8(state, k);
        const o = p !== 0 ? make(p) : 0;
        m.w8(state, 0);
        c.A(0x007b5cb0, t, o, 1);
      };
      take(at(0x120), 0x18, 0x11c);
      r.esi = 0;
      put(0x30, 1, p => c.A(0x00815cd0, p, 0, V.a, 0, 0));
      if (V.data() !== 0) { c.A(FREE, null, V.data()); m.w32(u32(V.a + 4), 0); }
      m.w16(u32(V.a + 8), 0); m.w16(u32(V.a + 0xc), 0);
      take(at(0x130), 6, 0x11d);
      r.esi = 0;
      put(0x34, 2, p => c.A(0x0081dbe0, p, 1, V.a, 0));
      if (V.data() !== 0) { c.A(FREE, null, V.data()); m.w32(u32(V.a + 4), 0); }
      m.w16(u32(V.a + 8), 0); m.w16(u32(V.a + 0xc), 0); m.w32(V.a, 0x00af2bc0);
    } finally { done(); }
  });
  // 008aa6f0 (thiscall on the same; a place of the table, where what it brings
  // goes, where how many places there are; ret 0xc)
  def(0x008aa6f0, 3, 'u8', (R, t, k, out, num) => {
    const m = R.m, filled = m.i8(u32(t + 0x11d)) + m.i8(u32(t + 0x11c));
    out = u32(out); k = i8(k);
    if (u32(num) !== 0) m.w8(u32(num), imm(0x008aa6fd));
    if (out === 0) return 1;                                                // untested
    if (k < 0 || k > 0xa) { h('a7de'); return 0; }                          // untested
    const [w, d, b] = k <= 5 ? [1, imm(0x008aa750, 4), k < 3 && k < 3 - filled ? imm(0x008aa75e) : 1] : k <= 7 ? [imm(0x008aa78a, 2), imm(0x008aa78f, 4), imm(0x008aa796)]
      : k <= 9 ? [0, 0, imm(0x008aa7a9)] : [imm(0x008aa7bf, 4) - filled, imm(0x008aa7c9, 4), imm(0x008aa7d2)];
    m.w8(u32(out + 9), 0); m.w16(out, w); m.w32(u32(out + 4), d); m.w8(u32(out + 8), b);
    return 1;
  });

  // ---- the stages of the cups of nations ------------------------------------------

  const u8 = v => v & 0xff;
  const NODATE = 0x00ab53bc, KEY = 0x00c267d8, KEY0 = 0x00ab534c;
  // the locals by their distance from the esp S of the body
  const framed = (m, S) => ({
    w: (o, v) => m.w32(u32(S + o), v), b: (o, v) => m.w8(u32(S + o), v), d: o => m.u32(u32(S + o)), at: o => u32(S + o),
    row: (o, ...v) => v.forEach((x, i) => m.w8(u32(S + o + i), x)),
  });
  // one stage's rule being made: its fields and its calls by one name each
  const making = (m, c, D) => {
    const w = (o, v) => m.w16(u32(D + o), v), b = (o, v) => m.w8(u32(D + o), v), g = a => (...x) => c.A(a, D, ...x);
    const slot = g(0x0080f5b0);
    return {
      w, b, begin: g(0x00818220), name: g(0x00815700), day: g(0x00811a50), date: g(0x00811c60), after: g(0x00811b40),
      money: g(0x0080f560), at: g(0x0080f580), pick: g(0x00811e10), first: g(0x0080f4e0), side: g(0x008120b0), from: g(0x00812140), done: g(0x008183b0),
      cal: (...x) => c.A(0x00811f10, null, D, ...x),
      size: (x, y, z) => { w(0x26, x); w(0x28, y); w(0x2a, z); },
      slots: (a, z) => { slot(0, ...a); slot(1, ...z); },
      legs: (x, y) => { b(0x4d, x); b(0x4e, y); },
      end: state => { m.w32(state, NONE); m.w32(u32(D + 0x84), NODATE); m.w32(u32(D + 0x7c), NODATE); c.A(0x00804210, D); },
    };
  };
  const NO2 = [NONE, NONE];
  // the eight places of the first round: a group each, the first or the second of it
  const eight = k => immsAt([0x008a6d35, 0x008a6d52, 0x008a6d61, 0x008a6d73, 0x008a6d81, 0x008a6d8f, 0x008a6d9e, 0x008a6dac])
    .forEach((group, i) => k.side(i, group, (i + 1 >> 1) & 1));
  // a rule's fields that are the same in all of these
  const table = (m, s, kinds, places, more = 0) => {
    for (const [o, v] of [[0x11, kinds], [0x12, places], [0x13, 0], [0x14, 0], [0x29, 9], [0x2a, more], [0x2b, 0], [0x15, 3], [0x18, 1]]) m.w8(u32(s + o), v);
  };
  // a key { its methods, a number, -1 } in the frame, given to 007e4c60
  const keyed = (F, c, st, k, s, o, id, how) => {
    F.w(o, KEY); F.w(o + 4, id); F.w(o + 8, NONE);
    F.b(st, k);
    c.A(0x007e4c60, s, how, F.at(o));
  };
  // 008a7540, 008a69c0, 008a88a0, 008a8ee0, 008a9560 (thiscall on the
  // competition; which stage, a place; ret 8): 0 its groups of four, each
  // with its days; 1 the knock-out stage; anything else 0. `d` says where the
  // frame keeps things (S the body's esp, st the exception state) and what
  // the groups are
  function stages(addr, handler, down, d, cup) {
    def(addr, 2, 'u32', (R, t, stage) => {
      const m = R.m, E = R.sp, S = u32(E - down), F = framed(m, S), done = seh(R, E, handler), st = down - 4;
      t = u32(t); stage = u8(stage);
      try {
        save(R, u32(E - down + 0x10), 'ebx', 'ebp', 'esi', 'edi');
        const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
        if (d.own !== undefined) F.w(d.own, t); else r.ebp = t;
        if (stage === 1) {
          const p = c.A(NEW, null, 0x48);
          F.w(d.rule, p);
          if (d.sides) { r.edi = 4; r.ebp = NONE; }
          F.w(st, 4);
          const s = r.esi = p !== 0 ? c.A(0x00817520, p) : 0;
          F.w(st, NONE);
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), d.sides || 8);
          const k = making(m, c, F.at(d.D));
          k.begin(d.year, t, s);
          F.w(st, 5);
          cup(k);
          k.end(F.at(st));
          return s;
        }
        if (stage !== 0) { h(addr.toString(16) + ':other'); return 0; }     // untested
        for (const [o, v] of d.rows) F.row(o, ...v());
        const q = c.A(NEW, null, 0x24);
        F.w(0x10, q);
        F.w(st, 0);
        const set = r.esi = q !== 0 ? c.A(0x0081eac0, q) : 0;
        F.w(d.set, set);
        F.w(st, NONE);
        m.w8(u32(set + 8), d.n); m.w8(u32(set + 9), 0);
        c.A(0x007f1660, set, 0x49);
        m.w8(u32(set + 0xa), d.how(m, t));
        if (d.also) d.also(c, set);
        const next = () => m.i8(u32(set + 8));
        F.b(d.k, 0);
        for (let i = 0; i < next(); F.b(d.k, ++i)) {
          const p = c.A(NEW, null, 0x84);
          F.w(d.rule, p);
          F.w(st, 1);
          const s = r.esi = p !== 0 ? c.A(0x007ed870, p) : 0, Y = F.at(d.Y);
          F.w(st, NONE);
          c.A(0x007ecb70, Y, d.year, t, s);
          const on = r.edi = u32(s + 0x1c);
          F.w(st, 2);
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 1); m.w8(u32(s + 0xb), 4);
          for (const v of [0, 1, 3]) c.X(on, 4, v);
          m.w16(u32(s + 0xc), 4);
          table(m, s, 2, 0);
          if (d.sides) m.w8(u32(s + 0x29), 5);
          c.A(0x007e1e20, s, ...d.rows.map(x => F.at(x[0])));
          keyed(F, c, st, 3, s, d.key, d.id, 5);
          F.b(st, 2);
          F.w(d.key, KEY0);
          d.days({ m, c, F, S, s, t, set, Y }, i);
          c.esp = S;
          c.A(0x00818f50, set, F.d(d.k), s);
          F.w(st, NONE);
          m.w32(u32(Y + 0x20), NODATE); m.w32(u32(Y + 0x18), NODATE);
          c.A(0x007ec810, u32(Y + 8));
        }
        return set;
      } finally { done(); }
    });
  }
  // the groups' days by the calendar (007ecc60): six, two and two
  const byCalendar = (o, how, from) => {
    [[0, 1], [2, 3], [4, 5]].forEach(([a, b], k) => { o.c.esp = u32(o.S - from - 0x14 * k); o.c.A(0x007ecc60, null, o.Y, how, a, b, NONE); });
  };
  // two teams go on from each (the competition's vf 8 of 1), and the days
  // under the group's own name
  const twoOn = o => {
    const { c, s, t, S, F, m, set } = o;
    for (const k of [0, 1]) c.A(0x007e4db0, s, k, c.under([1], () => c.X(t, 8)), 1);
    const how = c.r.edi = c.A(0x00819080, null, F.d(0x10), m.u8(u32(set + 9)));
    byCalendar(o, how, 8);
  };
  // the groups' days as dates of June or July 2000: 007e1a50, then three of
  // 007e8aa0 (day, month, year, hour, day of the week, kind)
  const byDate = (month, sets) => (o, i) => {
    // where the hour, the kind and the days of the week stand, the day of the
    // month 0xe bytes after the last
    const [hour, kind, ...days] = sets[Math.min(i, sets.length - 1)];
    o.c.A(0x007e1a50, o.Y, 0, 0x76c, imm(hour));
    for (const a of days) o.c.A(0x007e8aa0, o.Y, imm(a + 0xe), month, 0x7d0, 0x5dc, imm(a), imm(kind));
  };
  // three rows of four; the last whole in the code at `first`
  const rows = (at, first) => {
    const last = () => imms(first, 5, 4), other = () => [0, 0, ...last().slice(2)];
    return [[at[0], other], [at[1], other], [at[2], last]];
  };
  // (008a7540 of game-day-r4.js has its knock-out stage)
  const WIDE = { own: 0x24, set: 0x10, k: 0x18, rule: 0x28 };
  const start = (k, w20, w22) => { k.b(0x3e, 0); k.w(0x20, w20); k.w(0x22, w22); k.b(0x25, 9); };
  stages(0x008a69c0, 0x00a857c8, 0xfc, { n: 4, how: () => 3, year: 0x7ce, set: 0x14, k: 0x10, rule: 0x24, rows: rows([0x18, 0x1c, 0x20], 0x008a6a07),
    Y: 0xc4, key: 0x28, id: 7, D: 0x34, days: twoOn }, k => {
    start(k, 4, 0x403);
    k.w(0x2e, 0); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 1); k.legs(0xff, 0xfe);
    k.money(0, 0, 0);
    k.name(0x11); k.day(0x4b0, 1, 0, 0x7ce, 6); k.cal(0x11, 0, 1, 2, 3, NONE);
    k.size(8, 4, 8);
    eight(k);
    k.slots([0, 2, 0], [3, ...NO2]); k.done();
    k.name(0x12); k.day(0x4b0, 1, 0, 0x7ce, 6); k.cal(0x12, 0, 1, NONE);
    k.size(4, 2, 0); k.from(0, 0, 3); k.from(1, 1, 2);
    k.slots([0, 1, 0], [2, ...NO2]); k.done();
    k.name(0x14); k.day(0x4b0, 1, 0, 0x7ce, 6); k.pick(0x14, NONE, NONE, NONE);
    k.b(0x34, 1); k.size(2, 1, 0); k.from(0, 0, 1);
    k.slots([0, ...NO2], [1, ...NO2]); k.done();
  });
  stages(0x008a9560, 0x00a859a5, 0xfc, { n: 4, how: (m, t) => (m.u16(u32(t + 0x7c)) === 0x7d4 ? 9 : 3), year: 0x7d0, set: 0x14, k: 0x10, rule: 0x24,
    rows: rows([0x18, 0x1c, 0x20], 0x008a95a7), Y: 0xc4, key: 0xb8, id: 0x11, D: 0x28, days: twoOn }, k => {
    start(k, 4, 3);
    k.w(0x2e, 0); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 1); k.legs(0xff, 0xfe);
    k.money(0, 0, 0);
    k.name(0x11); k.day(0x4b0, 1, 0, 0x7d0, 6); k.cal(0x11, 0, 1, 2, 3, NONE);
    k.size(8, 4, 8);
    eight(k);
    k.slots([0, 3, 0], [4, ...NO2]); k.done();
    k.name(0x12); k.after(0x7d0, 0x11, 0); k.cal(0x12, 0, 1, NONE);
    k.size(4, 2, 0); k.from(0, 0, 3); k.from(1, 1, 2);
    k.slots([0, 1, 0], [2, 3, 2]); k.legs(3, 2); k.done();
    k.name(0x13); k.after(0x7d0, 0x12, 0); k.pick(0x13, NONE, NONE, NONE);
    k.w(0x26, 2); k.w(0x28, 1);
    k.slots([2, ...NO2], [3, ...NO2]); k.legs(0xfe, 0xfe); k.done();
    k.name(0x14); k.pick(0x14, NONE, NONE, NONE);
    k.slots([0, ...NO2], [1, ...NO2]); k.done();
  });
  stages(0x008a88a0, 0x00a858e8, 0x100, Object.assign({}, WIDE, { n: 3, how: () => 0xa, year: 0x7d0, rows: rows([0x14, 0x1c, 0x20], 0x008a88fe),
    Y: 0xc8, key: 0x2c, id: 0x12, D: 0x38, also: (c, set) => c.A(0x0081afd0, set, 2, NONE, 0, NONE, 1),
    days: byDate(6, [[0x008a8a7b, 0x008a8a88, 0x008a8a8a, 0x008a8aa8, 0x008a8ac6], [0x008a8adf, 0x008a8aec, 0x008a8aee, 0x008a8b0c, 0x008a8b2a],
      [0x008a8b3c, 0x008a8b49, 0x008a8b4b, 0x008a8b69, 0x008a8b87]]) }), k => {
    start(k, 0, 0x23);
    k.b(0x33, 0); k.b(0x34, 1);
    k.name(0x11); k.first(0x00d54f98); k.date(0x78a, 0x17, 6, 0x7d0, 1, 0);
    k.at(0, 0x5dc, 8); k.at(1, 0x5dc, 6); k.at(1, 0x76c, 9);
    k.size(8, 4, 8); k.b(0x32, 7);
    k.slots([0, 3, 0], [4, ...NO2]); k.done();
    k.name(0x12); k.after(0x834, 0x11, 0); k.date(0x78a, 0x1a, 6, 0x7d0, 4, 0); k.at(0, 0x5dc, 6);
    k.size(4, 2, 0); k.legs(3, 2);
    k.slots([0, 1, 0], [2, 3, 2]); k.done();
    k.name(0x13); k.after(0x834, 0x12, 0); k.date(0x5dc, 0x1d, 6, 0x7d0, 7, 0);
    k.size(2, 1, 0); k.legs(0xfe, 0xfe);
    k.slots([2, ...NO2], [3, ...NO2]); k.b(0x32, 7); k.done();
    k.name(0x14); k.after(0x834, 0x12, 0); k.date(0x76c, 0x1d, 6, 0x7d0, 7, 0);
    k.slots([0, ...NO2], [1, ...NO2]); k.b(0x32, 6); k.done();
  });
  stages(0x008a8ee0, 0x00a8594b, 0x100, Object.assign({}, WIDE, { n: 4, how: () => 0xa, year: 0x7d0, rows: rows([0x14, 0x1c, 0x20], 0x008a8f3e),
    Y: 0x2c, key: 0x58, id: 0x11, D: 0x64,
    days: byDate(7, [[0x008a90a7, 0x008a90b4, 0x008a90b6, 0x008a90d1, 0x008a9188], [0x008a90f5, 0x008a9102, 0x008a9104, 0x008a911f, 0x008a91df],
      [0x008a9143, 0x008a9150, 0x008a9152, 0x008a916d, 0x008a9188], [0x008a919a, 0x008a91a7, 0x008a91a9, 0x008a91c4, 0x008a91df]]) }), k => {
    start(k, 4, 3);
    k.b(0x33, 0); k.b(0x34, 1);
    k.name(0x11); k.day(0x4b0, 0x11, 7, 0x7d0, 5); k.date(0x78a, 0x13, 7, 0x7d0, 7, 0);
    k.at(0, 0x5dc, 8); k.at(0, 0x5dc, 6); k.at(0, 0x76c, 9);
    k.size(8, 4, 8);
    k.slots([0, 3, 0], [4, ...NO2]); k.b(0x32, 7); k.done();
    k.name(0x12); k.after(0x834, 0x11, 0); k.date(0x78a, 0x16, 7, 0x7d0, 3, 0); k.at(0, 0x5dc, 6);
    k.size(4, 2, 0); k.legs(3, 2);
    k.slots([0, 1, 0], [2, 3, 2]); k.done();
    k.name(0x13); k.after(0x834, 0x12, 0); k.date(0x78a, 0x1a, 7, 0x7d0, 6, 0); k.b(0x32, 7);
    k.size(2, 1, 0); k.legs(0xfe, 0xfe);
    k.slots([2, ...NO2], [3, ...NO2]); k.done();
    k.name(0x14); k.after(0x834, 0x12, 0); k.date(0x78a, 0x1b, 7, 0x7d0, 7, 0); k.b(0x32, 6);
    k.slots([0, ...NO2], [1, ...NO2]); k.done();
  });
  // 008a8430 (the same of the eight of 008a4680): two groups, then the last
  // four sides
  stages(0x008a8430, 0x00a85888, 0x100, { own: 0x28, set: 0x14, k: 0x20, rule: 0x10, n: 2, sides: 4, how: () => 0xa, year: 0x7d0, rows: rows([0x24, 0x18, 0x1c], 0x008a848e),
    Y: 0xc8, key: 0x2c, id: 0x12, D: 0x38, days: (o, i) => {
      for (let k = 0; k < 3; k++) {
        o.c.r.edi = 2 * k;
        o.F.w(0x10, 3 - k);
        o.c.A(0x007ecc60, null, o.Y, 0x4c + i, 2 * k, 2 * k + 1, NONE);
      }
      o.c.r.edi = 6;
      o.F.w(0x10, 0);
    } }, k => {
    start(k, 4, 0x23);
    k.b(0x33, 0); k.b(0x34, 1);
    k.name(0x12); k.day(0x76c, 0x1a, 5, 0x7d0, 2); k.cal(0x12, 0, 1, NONE);
    k.size(4, 2, 4); k.legs(2, 1);
    k.slots([0, 1, 0], [2, 3, 2]); k.done();
    k.name(0x13); k.after(0x834, 0x12, 0); k.pick(0x13, NONE, NONE, NONE);
    k.size(2, 1, 0); k.legs(0xfe, 0xfe);
    k.slots([2, ...NO2], [3, ...NO2]); k.done();
    k.name(0x14); k.after(0x834, 0x12, 0); k.pick(0x14, NONE, NONE, NONE);
    k.slots([0, ...NO2], [1, ...NO2]); k.done();
  });
  // the first stage of 008a7540, whose second is in game-day-r4.js: two
  // groups, their days under one number each
  stages(0x008a7540, 0x00a858e8, 0x100, Object.assign({}, WIDE, { n: 2, how: () => 3, year: 0x7d4, rows: rows([0x14, 0x1c, 0x20], 0x008a759e),
    Y: 0xc8, key: 0x2c, id: 0x12, days: (o, i) => byCalendar(o, i === 0 ? 0x4c : 0x4d, 0) }), null);
  const twoGroups = P[0x008a7540];
  delete P[0x008a7540]; delete SPEC[0x008a7540];

  // 008afe70 (thiscall on the January continent's cup; which part, a place;
  // ret 8): 0 its three early rounds, for as many as the two numbers +0x11c,
  // +0x11d leave; 1 the two first groups; 2 the round between; 3 the three
  // last groups; 4 the table of six; else 0
  def(0x008afe70, 2, 'u32', (R, t, part) => {
    const m = R.m, E = R.sp, S = u32(E - 0x138), F = framed(m, S), done = seh(R, E, 0x00a85dad), st = 0x134;
    t = u32(t); part = u8(part);
    try {
      save(R, u32(E - 0x128), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), here = () => m.i8(u32(t + 0x11c)), were = () => m.i8(u32(t + 0x11d));
      const make = (size, state, ctor, slot = 0x1c) => {
        const p = c.A(NEW, null, size);
        F.w(slot, p);
        F.w(st, state);
        return p !== 0 ? c.A(ctor, p) : 0;
      };
      const key = (o, id) => { F.w(o, KEY); F.w(o + 4, id); F.w(o + 8, NONE); };
      const rounds = (kinds, days) => {
        k.b(0x3e, 0); k.w(0x20, 0); k.w(0x22, 0); k.b(0x25, 9); k.w(0x2e, 0xf); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 2); k.w(0x36, kinds); k.w(0x38, 0x78a);
        k.legs(0xff, 0xfe);
        k.money(0, 0, 0);
        k.b(0x64, 1);
        days();
      };
      const k = making(m, c, F.at(0x44));
      const closed = Y => {
        F.w(st, NONE);
        m.w32(u32(Y + 0x20), NODATE); m.w32(u32(Y + 0x18), NODATE);
        c.A(0x007ec810, u32(Y + 8));
      };
      if (part === 0) {
        const s = r.esi = make(0x48, 0, 0x00817520);
        r.edi = NONE;
        F.w(st, NONE);
        c.A(0x007f1660, s, 0x40);
        m.w16(u32(s + 8), i8(0x18 - here()));
        k.begin(0x7d0, t, s);
        F.w(st, 1);
        rounds(3, () => {
          k.name(6); k.day(0x4b0, 1, 1, 0x7d0, 6); k.date(0x5dc, 4, 2, 0x7d0, 7, 0);
        });
        const n = 0xc - here();
        k.b(0x3a, 0xe); k.size(2 * n, n, 2 * n); k.w(0x3c, 0x5dc);
        k.slots([0, 9, 0], [0xa, ...NO2]); k.done();
        k.name(7); k.after(0x4b0, 6, 1); k.date(0x5dc, 2, 3, 0x7d0, 7, 0);
        k.size(0xc, 6, here());
        k.slots([0, 8, 0], [9, ...NO2]); k.done();
        k.name(8); k.after(0x4b0, 7, 1); k.date(0x5dc, 7, 4, 0x7d0, 1, 0);
        k.size(6, 3, 0);
        k.slots([0, 7, 0], [8, ...NO2]); k.done();
        r.ebp = KEY;
        key(0x2c, 0x12);
        F.b(st, 2);
        c.A(0x008152d0, s, 8, 0, F.at(0x2c));
        key(0x2c, 0x2a);
        F.b(st, 3);
        c.A(0x008152d0, s, 8, 1, F.at(0x2c));
        k.end(F.at(st));
        return s;
      }
      if (part === 2) {
        const s = r.esi = make(0x48, 9, 0x00817520);
        r.edi = 6;
        F.w(st, NONE);
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 6);
        k.begin(0x7d0, t, s);
        F.w(st, 0xa);
        rounds(4, () => { k.name(0x2a); k.day(0x4b0, 0x14, 4, 0x7d0, 2); k.date(0x5dc, 3, 5, 0x7d0, 7, 0); });
        k.size(6, 3, 6); k.b(0x3a, 0xe); k.w(0x3c, 0x5dc);
        k.slots([0, 7, 0], [8, ...NO2]);
        r.edi = NONE;
        k.done();
        key(0x2c, 0x12);
        F.b(st, 0xb);
        c.A(0x008152d0, s, 0x2a, 0, F.at(0x2c));
        k.end(F.at(st));
        return s;
      }
      if (part === 1 || part === 3) {
        const one = part === 1, SET = one ? 0x18 : 0x24, K = one ? 0x14 : 0x28, Y = F.at(0xd4);
        if (one) { F.row(0x20, 0, 1, imm(0x008b0158)); F.row(0x24, 0, 0, imm(0x008b0165)); F.row(0x28, ...imms(0x008b016a, 5, 3)); } else {
          F.row(0x20, 0, 0, ...imms(0x008b0604, 5, 2)); F.row(0x14, 0, 0, ...imms(0x008b0616, 5, 2)); F.row(0x18, ...imms(0x008b0620, 5, 4));
        }
        const set = r.esi = make(0x24, one ? 4 : 0xc, 0x0081eac0);
        F.w(SET, set);
        F.w(st, NONE);
        m.w8(u32(set + 8), one ? 2 : 3); m.w8(u32(set + 9), 1);
        c.A(0x007f1660, set, one ? 0x41 : 0x12);
        m.w8(u32(set + 0xa), one ? 0 : 0xa);
        F.b(K, 0);
        for (let i = 0; i < m.i8(u32(set + 8)); F.b(K, ++i)) {
          const s = r.esi = make(0x84, one ? 5 : 0xd, 0x007ed870), on = u32(s + 0x1c);
          F.w(st, NONE);
          const full = were() >= (i === 0 ? 2 : 1);
          if (one) F.b(0x13, full ? 2 : 6);
          c.A(0x007ecb70, Y, 0x7d0, t, s);
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2);
          F.w(st, one ? 6 : 0xe);
          m.w8(u32(s + 0xb), one ? (full ? 2 : 3) : 4);
          r.edi = on;
          c.X(on, 4, 0); c.X(on, 4, 1);
          m.w16(u32(s + 0xc), 4);
          table(m, s, one ? 1 : 2, one ? 1 : 0);
          if (one) {
            c.A(0x007e1e20, s, F.at(0x20), F.at(0x24), F.at(0x28));
            keyed(F, c, st, 7, s, 0x2c, 0x12, 5);
            r.edi = KEY0;
            F.w(0x2c, KEY0);
            keyed(F, c, st, 8, s, 0x38, 0x2a, 2);
            F.b(st, 6);
            F.w(0x38, KEY0);
            for (const a of [0x008b0330, 0x008b035a, 0x008b037f, 0x008b039d, 0x008b03bb, 0x008b03d9].slice(0, full ? 2 : 6)) c.A(0x007e8aa0, Y, imm(a + 2), imm(a), 0x7d0, 0x5dc, 1, 1);
          } else {
            c.A(0x007e1e20, s, F.at(0x20), F.at(0x14), F.at(0x18));
            keyed(F, c, st, 0xf, s, 0x38, 0x14, 5);
            F.b(st, 0xe);
            F.w(0x38, KEY0);
            F.w(0x1c, 6);
            for (let j = r.edi = 0; j < 6; r.edi = ++j, F.w(0x1c, 6 - j)) c.A(0x007e8d10, Y, 0x12, j, NONE);
          }
          c.A(0x00818f50, set, F.d(K), s);
          closed(Y);
        }
        return set;
      }
      if (part === 4) {
        const s = r.esi = make(0x84, 0x10, 0x007ed870), Y = F.at(0x100), on = u32(s + 0x1c);
        F.w(st, NONE);
        c.A(0x007ecb70, Y, 0x7d0, t, s);
        F.w(st, 0x11);
        c.A(0x007f1660, s, 0x14);
        r.edi = on;
        m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2); m.w8(u32(s + 0xb), 6);
        c.X(on, 4, 0); c.X(on, 4, 1);
        m.w16(u32(s + 0xc), 4);
        table(m, s, u8(3 - were() - here()), 1);
        c.A(0x007e4e50, s, 5, 0x0013db89);
        r.ebp = NONE;
        keyed(F, c, st, 0x12, s, 0x38, 0x15, 2);
        F.b(st, 0x11);
        F.w(0x38, KEY0);
        r.edi = 0xa;
        for (let j = 0; j < 0xa; r.ebx = ++j, r.edi = 0xa - j) c.A(0x007e8d10, Y, 0x14, j, NONE);
        closed(Y);
        return s;
      }
      h('b0951');                                                           // untested
      return 0;
    } finally { done(); }
  });

  // 0081afd0 (thiscall on a set of stages; five bytes; ret 0x14): a record of
  // them at +0x20, made by 00818f80
  def(0x00818f80, 0, 'u32', (R, o) => { R.m.w32(u32(o), 0x00c28e08); return u32(o); });
  def(0x0081afd0, 5, 'none', (R, t, ...v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), p = c.A(NEW, null, 0xc), o = p !== 0 ? c.A(0x00818f80, p) : 0;
    m.w32(u32(t + 0x20), o);
    v.forEach((x, i) => m.w8(u32(o + 4 + i), x));
  });
  // 0080f580 (thiscall on a rule being made; days after, a time, an hour;
  // ret 0xc), 007e1a50 (thiscall on what 007ecb70 made; the same three; ret
  // 008129e0 (thiscall on a list of entries of 16 bytes; a number): the entry,
  // or 0
  def(0x008129e0, 1, 'u32', (R, t, n) => {                                   // untested
    const k = i16(n);
    return k < 0 || k >= R.m.i16(u32(t + 8)) ? 0 : u32(R.m.u32(u32(t + 4)) + 16 * k);
  });
  // 0xc): one more { hour, after, time } on its list
  def(0x0080f580, 3, 'none', (R, t, after, time, hour) => {
    const m = R.m, A = u32(R.sp + 4), c = caller(R, R.sp, regs(R));
    m.w8(u32(A + 1), after); m.w16(u32(A + 2), time); m.w8(A, hour);
    c.X(u32(t + 0x58), 4, m.u32(A));
  });
  def(0x007e1a50, 3, 'none', (R, t, after, time, hour) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) })), p = c.A(NEW, null, 4);
    m.w8(u32(p + 1), after); m.w8(p, hour); m.w16(u32(p + 2), time);
    c.X(u32(t + 8), 4, p);
  });
  // 00819980 (thiscall on a set of stages; where the date goes; ret 4): the
  // last day (vf 0x30) of the stages in its list +0x28
  def(0x00819980, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x3c), F = framed(m, S), done = seh(R, E, 0x00a7e570);
    t = u32(t); out = u32(out);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'edi');
      const r = regs(R, { ebx: 0, edi: 0x76c }), c = caller(R, S, r);
      F.w(0x14, t); F.w(0x10, 0);
      F.w(0x18, NODATE); m.w16(F.at(0x1c), 0); m.w16(F.at(0x1e), 0x76c);
      F.w(0x38, 0);
      F.w(0x20, NODATE); m.w16(F.at(0x26), 0x76c); m.w16(F.at(0x24), 0);
      F.b(0x38, 1); F.b(0x10, 0);
      let year = 0x76c, day = 0;
      const n = () => m.i8(u32(t + 0x30));
      if (n() > 0) {
        save(R, u32(E - 0x34), 'ebp', 'esi');
        r.ebp = u32(t + 0x28);
        for (let i = 0; i < n(); F.b(0x10, ++i)) {
          const d = c.X(c.X(u32(t + 0x28), 0x24, F.d(0x10)), 0x30, F.at(0x28));
          const y = m.u16(u32(d + 6)), k = m.i16(u32(d + 4));
          r.esi = u32(k);
          m.w16(F.at(0x26), y); m.w16(F.at(0x24), k);
          F.w(0x28, NODATE);
          if (y === 0x76c && k === 0) continue;
          if (!(year === 0x76c && day === 0) && (y < year || (y === year && k <= day))) continue;
          year = y; day = k;
          r.edi = lo16(r.edi, y);
          m.w16(F.at(0x1e), y); m.w16(F.at(0x1c), k);
        }
      }
      m.w16(u32(out + 4), day); m.w16(u32(out + 6), year); m.w32(out, NODATE);
      return out;
    } finally { done(); }
  });
  // 0080bb00 (qsort's comparator; two places holding dates): the later first
  def(0x0080bb00, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    a = m.u32(u32(a)); b = m.u32(u32(b));
    const d = m.u16(u32(a + 0xa)) - m.u16(u32(b + 0xa)) || m.i16(u32(a + 8)) - m.i16(u32(b + 8));
    return d > 0 ? NONE : d < 0 ? 1 : 0;
  });
  // 007e3c60 (thiscall on a table; a club, a match of its; ret 8): whether
  // that result (007e30f0) puts the club out of all the others' reach: their
  // points and what is left to play for
  def(0x007e30f0, 2, 'u8', (R, t, club, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); g = u32(g);
    save(R, u32(E - 8), 'esi', 'edi');
    const c = caller(R, u32(E - 0x10), regs(R, { esi: t, edi: g }));
    c.A(0x007b1c20, g, u32(E - 8), u32(E - 4), u32(E + 8), 0);
    return c.A(0x007e0ae0, t, m.u32(u32(E + 4)), g, m.u32(u32(E - 8)), m.u32(u32(E + 8)));
  });
  def(0x007e3c60, 2, 'u8', (R, t, club, g) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); g = u32(g);
    const rule = () => m.u32(u32(t + 0x24)), win = m.u8(u32(rule() + 0x15)) + ((m.u8(u32(rule() + 0xd)) & 8) !== 0 ? 2 : 0);
    m.w8(u32(E - 1), win);
    save(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r), no0 = () => lo(r.eax, 0);
    if ((m.u8(u32(rule() + 0xc)) & 0x81) === 0) { h('3c85'); return no0(); }   // untested
    save(R, u32(E - 8), 'ebx', 'edi');
    r.ebx = club;
    const x = r.edi = c.X(t, 0x88, club);
    if (x === 0) { h('3ca3'); return no0(); }                               // untested
    save(R, u32(E - 0x10), 'ebp');
    c.esp = u32(E - 0x14);
    const had = m.u16(u32(x + 0x1e));
    r.ebp = lo16(r.ebp, had);
    const now = i16(i8(c.a(0x007e30f0, t, club, g)) + had);
    if (now === i16(had)) return no0();
    h('3cc9');
    if ((m.u8(u32(x + 0x44)) & 2) !== 0 || [4, 3, 6].includes(m.u8(u32(x + 0x40))) || m.i8(u32(x + 0x42)) > 0) return no0();
    for (let i = 0; i < m.i8(u32(t + 0x20)); i++) {
      const e = u32(m.u32(u32(t + 0x1c)) + 72 * i);
      if (e === x) continue;
      if (i16((m.i8(u32(rule() + 0xe)) - m.i8(u32(e + 0x14))) * i8(win) + m.u16(u32(e + 0x1e))) >= now) return no0();
    }
    h('3d2a');                                                              // untested
    return lo(r.eax, 1);
  });

  // ---- the first half of the next year --------------------------------------------

  // the n-th country: the table's own ones first (+0xc, number +0x14), then
  // the list behind it
  const landsOf = (m, c) => {
    const T = () => m.u32(LANDS);
    return {
      n: () => m.i32(u32(m.u32(T()) + 8)),
      at: i => (i < m.i32(u32(T() + 0x14)) ? c.X(u32(T() + 0xc), 0x24, i) : i < m.i32(u32(m.u32(T()) + 8)) ? c.X(m.u32(T()), 0x24, i) : 0),
    };
  };
  // the first teams of the countries whose part of the world (+0x88) is the
  // k-th, but for those that are in the cup `cup` already; `each` is told of
  // every one put in
  function partTeams(m, c, L, k, cup, each) {
    const T = landsOf(m, c);
    for (let i = 0; i < T.n(); i++) {
      const land = T.at(i), part = m.u32(u32(land + 0x88));
      if (part === 0 || c.X(part, 8) !== k) continue;
      if (cup !== 0 && c.x(cup, 0x1c, 1) !== 0 && c.a(0x0089dda0, cup, first(m, c, land)) !== 0) continue;
      L.push(first(m, c, land));
      if (each) each(land);
    }
  }
  // the entry i of a list taken out, those behind it one up
  const cut = (m, L, i) => {
    for (let k = i; k < L.n() - 1; k++) m.w32(u32(L.data() + 4 * k), m.u32(u32(L.data() + 4 * k + 4)));
    m.w16(u32(L.a + 8), L.n() - 1);
  };

  // 008aed10 (thiscall on a qualifying competition; not read; ret 4): how many
  // go on by themselves (+0x11c), its stages, its draw
  def(0x008aed10, 1, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t })), n = () => m.u8(u32(t + 0x11c));
    c.X(u32(t + 0x120), 0x18, 1, 1);
    const cup = c.r.edi = m.u32(u32(t + 0xb0));
    m.w8(u32(t + 0x11c), cup !== 0 && c.x(cup, 0x1c, 1) !== 0 ? c.A(0x008ab5f0, cup, 1, NONE) : 0);
    c.A(0x007b4c20, t, n() === 2 || n() === 3 ? 3 : 2);
    c.A(0x008ac570, t);
  });
  // 008ac570 (thiscall on the same): the teams of the first part of the
  // world by rank; the best five (one more where one goes on by itself) are
  // left out; as many as its table has room for are drawn, the others kept
  // (+0x120)
  def(0x008ac570, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x30), done = seh(R, E, 0x00a85a03);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t, edi: 0 }), c = caller(R, S, r), L = vec(R, c, u32(S + 0x14), 0x14, 0x00c40a84);
      const own = () => m.u8(u32(t + 0x11c));
      m.w32(u32(S + 0x10), t);
      m.w32(u32(E - 4), 0);
      const cup = r.ebp = c.A(0x00404230, m.u32(0x00d54ee0), 0x13db89);
      partTeams(m, c, L, 1, cup);
      if (L.n() >= 2) L.sort(0, L.n(), 0x0074ef10);
      for (let k = 0; k < 5; k++) cut(m, L, 0);
      if (own() === 1) cut(m, L, 0);
      c.A(0x007b98b0, t, L.a, NONE, NONE, NONE);
      for (;;) {
        const k = i16(L.n() - 1);
        if (k < (own() === 0 ? 0x32 : i8(own()) < 3 ? 0x30 : 0x2e)) break;
        h('c798');
        c.X(u32(t + 0x120), 4, c.X(L.a, 0x24, u32(k)));
        cut(m, L, k);
      }
      draw(m, c, t, u32(E - 4), 0x30, p => c.A(0x00815cd0, p, 0, L.a, 0, 0));
      L.free();
    } finally { done(); }
  });
  // 008a9db0 (thiscall on the same; a round, where it goes, where their
  // number goes; ret 0xc): how many matches, when and how
  def(0x008a9db0, 3, 'u8', (R, t, k, out, num) => {                          // untested
    const m = R.m, own = m.i8(u32(u32(t) + 0x11c)), late = own === 2 || own === 3;
    k = i8(k); out = u32(out); num = u32(num);
    if (num !== 0) m.w8(num, late ? 5 : 6);
    if (out === 0) return 1;
    const room = own === 0 ? 0x32 : own < 3 ? 0x30 : 0x2e, legs = own === 0 ? 5 : own === 1 || own === 3 ? 4 : 6;
    const few = own === 2 ? 6 : own === 3 ? 4 : 0;
    const row = late
      ? [[few >> 1, 0x008a9dfa, 0x008a9e01], [few >> 1, 0x008a9e0f, 0x008a9e16], [imm(legs === 4 ? 0x008a9e36 : 0x008a9e42, 2), 0x008a9e2d, 0x008a9e29],
        [imm(legs === 4 ? 0x008a9e42 : 0x008a9e65, 2), 0x008a9e5c, 0x008a9e58], [room >> 1, 0x008a9f54, 0x008a9f5b]][k]
      : [[legs, 0x008a9eae, 0x008a9eb5], [legs, 0x008a9f1a, 0x008a9f21], [legs, 0x008a9ecf, 0x008a9ed6], [legs, 0x008a9ef0, 0x008a9ef7],
        [legs === 5 ? legs : 2 * legs, 0x008a9f38, 0x008a9f3f], [room >> 1, 0x008a9f54, 0x008a9f5b]][k];
    if (k < 0 || row === undefined) return 0;
    h('a9db0:' + (late ? 'l' : 'e') + k);
    m.w16(out, row[0]); m.w32(u32(out + 4), imm(row[1], 4)); m.w8(u32(out + 8), imm(row[2])); m.w8(u32(out + 9), 0);
    return 1;
  });

  // 0088d090 (thiscall on a competition; a stage; ret 4): in the season 2003,
  // with the first stage decided, the second is drawn
  def(0x0088d090, 1, 'none', (R, t, stage) => {                              // untested
    const m = R.m, E = R.sp;
    t = u32(t); stage = u32(stage);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (m.u16(u32(t + 0x7c)) !== 0x7d3 || m.u8(u32(stage + 8)) !== 0 || m.u8(u32(t + 0x78)) !== 1) return;
    if (c.x(stage, 8, 0) === 2) c.A(0x0088b1d0, t);
  });
  // 004c9550 (thiscall on a list): let go
  def(0x004c9550, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, p = m.u32(u32(t + 4));
    save(R, E, 'esi');
    m.w32(t, 0x00af2bc0);
    if (p !== 0) { caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0);
  });
  // 0088b1d0 (thiscall on a competition): its second stage: those who won the
  // first, and the winners of the other competition (0x21), or, while that is
  // not played here, the best of its teams (007b9270)
  def(0x0088b1d0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x38), L = u32(S + 0x14), key = u32(S + 0x20), done = seh(R, E, 0x00a8478b);
    t = u32(t);
    try {
      save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), st = v => m.w8(u32(E - 4), v);
      c.A(0x007b7c20, t, 0, NONE);
      m.w32(L, 0x00af2bc0); m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0);
      m.w32(u32(E - 4), 0);
      const x = r.edi = c.A(0x00404230, m.u32(0x00d54ee0), 0x21);
      const from = (who, id, k) => {
        m.w32(key, KEY); m.w32(u32(key + 4), id); m.w32(u32(key + 8), NONE);
        const a = [key, L, NONE];
        st(k);
        c.A(0x007ebf20, c.under(a, () => c.A(0x007b7c20, who, 0, NONE)), ...a);
        st(0);
      };
      if (c.A(0x007b7ca0, t, 1) === 0) {
        let go = true;
        if (c.x(x, 0x1c, 1) !== 0) {
          h('b23f');
          if (m.u8(u32(x + 0x78)) === 0) go = false;
          else if (c.x(c.A(0x007b7bc0, x, 0, NONE), 8, 0) !== 2) { c.A(0x004c9550, L); return; }
          else { from(x, 0x75, 1); from(t, 0x6f, 2); }
        } else { h('b2f6'); from(t, 0x6f, 3); c.A(0x007b9270, t, 0x21, 1, 5, L); }
        if (go) draw(m, c, t, u32(E - 4), 0x30, p => c.A(0x00815cd0, p, 1, L, 0, 0));
      }
      const p = m.u32(u32(L + 4));
      m.w32(L, 0x00af2bc0);
      if (p !== 0) c.A(FREE, null, p);
    } finally { done(); }
  });
  // 007b9270 (thiscall on a competition; another's number, how many for the
  // list, how many kept (+0xc4), the list; ret 0x10): the best teams of a
  // competition not played here, shaken a little
  def(0x007b9270, 4, 'none', (R, t, id, n1, n2, out) => {                    // untested
    const m = R.m, E = R.sp, S = u32(E - 0x30), done = seh(R, E, 0x00a79d38);
    t = u32(t); out = u32(out);
    try {
      save(R, u32(E - 0x24), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0 }), c = caller(R, S, r), L = vec(R, c, u32(S + 0x14), 0, 0x00c21588);
      m.w32(u32(S + 0x10), t);
      const all = i8(n1 + n2);
      m.w8(u32(S + 0xf), all);
      m.w32(u32(E - 4), 0);
      c.A(0x007b8e80, null, id, L.a, NONE, 1, 1);
      if (L.n() >= 2) L.sort(0, L.n(), 0x0074ef10);
      save(R, S, 'ebx');
      c.esp = u32(S - 4);
      for (let i = 0; i < all; i++) {
        const d = i8(c.A(RAND, RNG, 5) - 2), a = L.n() - 1 - i, b = i16(a + d);
        if (b >= L.n() || b < 0 || d === 0) continue;
        h('933e');
        const p = u32(L.data() + 4 * i16(a)), q = u32(L.data() + 4 * b), was = m.u32(p);
        m.w32(p, m.u32(q)); m.w32(q, was);
      }
      for (let i = 0; i < i8(n2); i++) c.X(u32(t + 0xc4), 4, c.X(L.a, 0x24, u32(L.n() - 1 - i)));
      for (let i = 0; i < i8(n1); i++) c.X(out, 4, c.X(L.a, 0x24, u32(L.n() - 1 - i - i8(n2))));
      c.esp = S;
      L.free();
    } finally { done(); }
  });
  // 006b23e0 (thiscall on a record; a file; ret 4): its number and what
  // follows it written
  def(0x006b23e0, 1, 'u8', (R, t, f) => {                                    // untested
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    return c.a(0x00974410, f, m.u16(u32(t + 4))) !== 0 && c.a(0x006b1410, u32(t + 8), f, NONE) !== 0 ? 1 : 0;
  });

  // 008af230 (thiscall on a qualifying competition; whether another waits for
  // it; ret 4), 008adec0: the teams of the fifth part of the world, two apart
  // (by their countries' numbers, or the two the competition 0x1fbc2 names)
  def(0x008af230, 1, 'none', (R, t, k) => {                                  // untested
    const E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    if ((k & 0xff) !== 0) c.A(0x007b7ba0, t, 0x13db89);
    c.A(0x008adec0, t);
  });
  // 00618900 (thiscall on a list; where an entry is, two flags; ret 0xc):
  // every one like it taken out, from the end
  def(0x00618900, 3, 'none', (R, t, px, a, b) => {                           // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), n = m.i16(u32(t + 8));
    if (n <= 0) return;
    save(R, u32(E - 8), 'ebx', 'ebp');
    const c = caller(R, u32(E - 0x10), r);
    for (let i = r.esi = n - 1; i > -1; r.esi = u32(--i)) {
      if (m.u32(u32(m.u32(u32(t + 4)) + 4 * i)) === m.u32(px)) c.X(t, 0x10, i, a, b);
    }
  });
  def(0x008adec0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x40), A = u32(E - 0x30), B2 = u32(E - 0x34), X1 = u32(E - 0x2c), X2 = u32(E - 0x28);
    const done = seh(R, E, 0x00a85b83);
    t = u32(t);
    try {
      save(R, u32(E - 0x38), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), L = vec(R, c, u32(E - 0x1c));
      m.w32(u32(E - 0x20), t);
      m.w32(u32(E - 4), 0);
      m.w32(B2, 0); m.w32(A, 0);
      const k = c.A(0x00404230, m.u32(0x00d54ee0), 0x1fbc2), w = m.u32(u32(k + 0x10));
      if (w !== 0) { h('df1f'); m.w32(X1, m.u32(u32(w + 0x18))); m.w32(X2, m.u32(u32(w + 0x1c))); }
      m.w8(u32(E - 0x35), w !== 0 ? 0 : 1);
      save(R, S, 'ebp', 'edi');
      c.esp = u32(S - 8);
      partTeams(m, c, L, 5, m.u32(u32(t + 0xb0)), w !== 0 ? undefined : land => {
        const id = c.X(land, 8);
        if (id === 0x59b) m.w32(A, c.X(L.a, 0x24, u32(L.n() - 1)));
        else if (c.X(land, 8) === 0x59e) m.w32(B2, c.X(L.a, 0x24, u32(L.n() - 1)));
      });
      if (L.n() >= 2) L.sort(0, L.n(), 0x0074ef30);
      if (L.n() > 0xc) {
        h('e0ca');
        const d = L.data(), gone = L.n() - 0xd;
        for (let i = 0xc; i < L.n() - gone; i++) m.w32(u32(d + 4 * i), m.u32(u32(d + 4 * (i + gone) + 4)));
        m.w16(u32(L.a + 8), L.n() - 1 - gone);
      }
      c.A(0x007b98b0, t, L.a, NONE, NONE, NONE);
      c.esp = S;
      const two = w !== 0 ? [X1, X2] : [B2, A];
      for (const p of two) c.A(0x00618900, L.a, p, 1, 1);
      for (const p of two) c.A(0x007b5ae0, t, m.u32(p), 3, 1, 0);
      c.A(0x006a4bb0, L.a, 0, u32(L.n() - 1));
      draw(m, c, t, u32(E - 4), 0x34, p => c.A(0x0081dbe0, p, 0, L.a, 0));
      L.free();
    } finally { done(); }
  });
  // 008ab060 (thiscall on a competition; a round, where it goes, where their
  // number goes; ret 0xc): nine rounds
  def(0x008ab060, 3, 'u8', (R, t, k, out, num) => {                          // untested
    const m = R.m;
    k = i8(k); out = u32(out); num = u32(num);
    if (num !== 0) m.w8(num, 9);
    if (out === 0) return 1;
    if (k < 0 || k > 8) return 0;
    const [n, days, how, more] = k === 0 ? [imm(0x008ab090, 2), imm(0x008ab095, 4), imm(0x008ab09c), 0]
      : k < 6 ? [imm(0x008ab0a8, 2), imm(0x008ab0ad, 4), imm(0x008ab0b4), imm(0x008ab0b8)] : [imm(0x008ab0c1, 2), imm(0x008ab0c6, 4), imm(0x008ab0cd), 0];
    m.w16(out, n); m.w32(u32(out + 4), days); m.w8(u32(out + 8), how); m.w8(u32(out + 9), more);
    return 1;
  });
  // 0075da00 (thiscall on a list of floats; one, its place, not read; ret
  // 0xc): put there; the list made longer where it ends before it
  def(0x0075da00, 3, 'none', (R, t, x, i) => {                               // untested
    const m = R.m, E = R.sp;
    t = u32(t); i &= 0xff;
    save(R, E, 'ebx', 'esi');
    if (i < m.u8(u32(t + 8))) { m.w32(u32(m.u32(u32(t + 4)) + 4 * i), x); return; }
    h('da1f');
    const r = regs(R, { esi: t });
    r.ebx = lo(r.ebx, i + 1);
    caller(R, u32(E - 8), r).A(0x0075d660, t, r.ebx, 1);
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i), x);
    m.w8(u32(t + 8), i + 1);
  });
  // 007e0b60 (thiscall on a stage; a team or 0; ret 4): its vf 0x94 with the
  // team's number, -1 for none
  def(0x007e0b60, 1, 'u32', (R, t, o) => {                                   // untested
    const E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    return c.X(t, 0x94, u32(o) !== 0 ? c.X(o, 8) : NONE);
  });

  // 00753ff0 (thiscall on a club; how much; ret 4): three marks of it raised
  // (+0xa4, +0xa0, +0xa1), what goes over 20 into the next
  def(0x00753ff0, 1, 'none', (R, t, n) => {                                  // untested
    let over = 0;
    for (const o of [0xa4, 0xa0, 0xa1]) {
      const v = i8(R.m.u8(u32(u32(t) + o)) + over + n);
      R.m.w8(u32(u32(t) + o), v > 0x14 ? 0x14 : v);
      over = v > 0x14 ? v - 0x14 : 0;
    }
  });

  // ---- a division's stage and its places --------------------------------------------

  // 007e3f50 (thiscall on the rules of the places; two rows of the table, the
  // stage's rules; ret 0xc): do they stand the same
  def(0x007e3f50, 3, 'u8', (R, t, p, q, o) => {                              // untested
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); q = u32(q); o = u32(o);
    save(R, u32(E - 4), 'esi', 'edi');
    if (m.u16(u32(p + 0x1e)) !== m.u16(u32(q + 0x1e))) return 0;
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    const c = caller(R, u32(E - 0x14), regs(R, { esi: p, edi: q, ebp: o }));
    const by = (k, x) => (k === 0 ? m.u16(u32(x + 0x1a)) - m.u16(u32(x + 0x1c)) : k === 1 ? m.u16(u32(x + 0x1a)) : m.i8(u32(x + 0x16))) & 0xffff;
    for (let i = 0; i < m.i8(u32(t + 8)) && i < m.i8(u32(o + 0x24)); i++) {
      const k = c.x(u32(o + 0x1c), 0x24, i);
      if (k <= 2 && by(k, p) !== by(k, q)) return 0;
      if (k === 6 && m.u8(u32(q + 0x47)) !== m.u8(u32(p + 0x47))) return 0;
    }
    return 1;
  });
  // 008d6df0 (vf 4 of a list of pointers; what; ret 4): put at its end, the
  // room grown by 0x28; its place
  def(0x008d6df0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, to = o => u32(t + o), n = () => m.i16(to(8));
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (m.u16(to(8)) === m.u16(to(0xc))) {
      const room = i16(m.u16(to(0xc)) + 0x28);
      m.w16(to(0xc), room);
      m.w32(to(4), c.A(GROW, 0x00eecc70, m.u32(to(4)), u32(room * 4)));
    }
    m.w32(u32(m.u32(to(4)) + 4 * n()), x);
    m.w16(to(8), n() + 1);
    return u32(n() - 1);
  });
  // 007b67f0 (thiscall on a competition): its list +0x84 (+0x18, how many
  // +0x20): each team gets the competition (+0x38) and its place + 1 (+0x3c)
  def(0x007b67f0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, of = () => m.u32(u32(t + 0x84));
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { eax: of(), edi: t, esi: 0 }), c = caller(R, u32(E - 8), r);
    for (let i = 0; i < m.i16(u32(of() + 0x20)); r.esi = ++i) {
      const e = c.X(u32(of() + 0x18), 0x24, i);
      m.w32(u32(m.u32(e) + 0x38), t);
      m.w8(u32(m.u32(e) + 0x3c), m.u8(u32(e + 9)) + 1);
    }
  });
  // 007e7fc0 (thiscall on a stage; a row of its table; ret 4): how many stand
  // like it; the first of them and it told to its vf 0x70
  def(0x007e7fc0, 1, 'u8', (R, t, row) => {
    const m = R.m, E = R.sp, FROM = u32(E - 5), N = u32(E - 4);
    t = u32(t); row = u32(row);
    save(R, u32(E - 8), 'esi', 'edi');
    const x = m.u32(u32(m.u32(u32(t + 0x24)) + 0x80));
    m.w8(FROM, 0xff); m.w8(N, 0);
    if (x === 0) return 0;
    save(R, u32(E - 0x10), 'ebx');
    const r = regs(R, { esi: t, edi: x }), c = caller(R, u32(E - 0x14), r), at = i => u32(m.u32(u32(t + 0x1c)) + 72 * i);
    if (m.i8(u32(t + 0x20)) > 0) {
      save(R, u32(E - 0x14), 'ebp');
      const ebp = r.ebp;
      r.ebp = row; c.esp = u32(E - 0x18);
      for (let i = 0; i < m.i8(u32(t + 0x20)); i++) {
        r.ebx = lo(r.ebx, i);
        if (c.a(0x007e3f50, x, at(i), row, m.u32(u32(t + 0x24))) === 0) continue;
        if (m.u8(FROM) === 0xff) m.w8(FROM, i);
        m.w8(N, m.u8(N) + 1);
      }
      r.ebx = lo(r.ebx, m.u8(u32(t + 0x20)));
      r.ebp = ebp; c.esp = u32(E - 0x14);
    }
    // the count goes over as the whole word it stands in
    c.X(t, 0x70, 0, 0, at(m.i8(FROM)), m.u32(N));
    return m.u8(N);
  });
  // 004c9580 (thiscall on a list; where an entry is, two places; ret 0xc):
  // where the list has it
  def(0x004c9580, 3, 'u32', (R, t, px, a, b) => {                            // untested
    const m = R.m, E = R.sp, S = u32(E - 8);
    m.w32(u32(S + 4), px); m.w32(S, 0x00af2fa4);
    return caller(R, S, regs(R, { eax: u32(px) })).A(0x004c45b0, t, S, a, b);
  });
  // 007eac10 (thiscall on a stage; a place, a list, a match or 0; ret 0xc):
  // does the place have to be played for: the two teams at it, level or near
  // enough, put into the list
  def(0x007eac10, 3, 'u8', (R, t, i, list, last) => {                        // untested
    const m = R.m, E = R.sp, own = u32(E + 4), rules = () => m.u32(u32(t + 0x24));
    t = u32(t); i = i8(i); list = u32(list); last = u32(last);
    save(R, E, 'ebx', 'esi', 'edi');
    const x = m.u32(u32(rules() + 0x80)), r = regs(R, { edi: t, esi: x }), c = caller(R, u32(E - 0xc), r);
    if (x === 0) return 0;
    if (i < 0 || i > m.i8(u32(t + 0x20)) - 2) { h('ae41'); c.A(0x00981500, null, 1, 0x00c26ca8, 0); return 0; }
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    const row = k => u32(m.u32(u32(t + 0x1c)) + 72 * (i + k)), b = o => m.u8(u32(o));
    let gap = 0, level = false;
    if (i8(c.a(0x007e7fc0, t, row(0))) > 1) level = c.a(0x007e3f50, x, row(0), row(1), rules()) !== 0;
    else if (b(x + 5) !== 0) gap = i8(b(row(0) + 0x1e) - b(row(1) + 0x1e));
    if (!level && gap >= i8(b(x + 0xc))) return 0;
    h('ac99');
    if ((b(row(0) + 0x44) & 0x80) !== 0 || (b(row(1) + 0x44) & 0x80) !== 0) return 0;
    const who = k => (b(0x00d54f74) !== 0 ? m.u32(row(k)) : 0);
    if (last !== 0) {
      h('acc6');
      for (const k of [0, 1]) for (const o of [0x90, 0x88]) {
        const y = m.u32(u32(who(k) + o));
        if (y !== 0 && m.i16(u32(y + 0x60)) >= m.i16(u32(last + 0x60))) return 0;
      }
    }
    for (const k of [0, 1]) { m.w32(own, who(k)); if (c.A(0x004c9580, list, own, NONE, NONE) !== NONE) return 0; }
    for (const k of [0, 1]) c.X(list, 4, who(k));
    for (const k of [0, 1]) m.w16(u32(row(k) + 0x44), m.u16(u32(row(k) + 0x44)) & 0x80);
    return 1;
  });
  // 008b7950 (thiscall on a list of competitions; a season; ret 4): is every
  // one of that season over
  def(0x008b7950, 1, 'u8', (R, t, year) => {                                 // untested
    const m = R.m, E = R.sp;
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, u32(E - 0x14), regs(R, { esi: u32(t) }));
    for (let i = 0; i < i8(c.X(t, 0x14)); i++) {
      if (m.u16(u32(c.X(t, 0x18, i) + 0x7c)) === (year & 0xffff) && c.x(c.X(t, 0x18, i), 0xe4, 1, 0, NONE, 1) === 0) return 0;
    }
    return 1;
  });
  // 007e7d60 (thiscall on a stage; the list; ret 4): the matches for the
  // places made, two by two, on the next fourth or seventh day of the week
  def(0x007e7d60, 1, 'none', (R, t, list) => {                               // untested
    const m = R.m, E = R.sp, S = u32(E - 0x94), F = framed(m, S), done = seh(R, E, 0x00a7c048), Y = F.at(0x24), DAY = F.at(0x48);
    t = u32(t); list = u32(list);
    try {
      save(R, u32(E - 0x88), 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, ebp: 0 }), c = caller(R, S, r), w16 = (o, v) => m.w16(u32(S + o), v), b = a => m.u8(u32(a)), o = () => m.u32(u32(t + 0x24));
      c.A(0x007b24f0, Y);
      F.w(0x90, 0);
      const game = c.A(0x00428120, null), world = c.A(0x008b24f0, null);
      F.w(0x14, game); F.w(0x10, world);
      const x = r.edi = m.u32(u32(o() + 0x80));
      F.w(0xc, x);
      c.A(0x007b1650, Y);
      F.w(0x28, m.u32(u32(t + 0x18)));
      w16(0x5c, m.u16(u32(c.X(t, 0x34) + 0x7c)));
      F.w(0x60, m.u32(u32(o() + 4)));
      F.w(0x64, c.A(0x00466d50, m.u32(0x00d54f28), 0x15));
      const up = m.u32(u32(t + 4));
      F.b(0x6c, up !== 0 ? b(up + 8) : b(t + 8));
      F.b(0x6d, up !== 0 ? b(t + 8) : 0xff);
      w16(0x70, m.u16(u32(x + 0xa)));
      F.b(0x73, 5); F.b(0x74, b(o() + 0x2a)); F.b(0x75, b(o() + 0x7c));
      w16(0x84, m.u16(u32(c.X(t, 0x34) + 0xd2)));
      const on = (d, n) => {
        const e = c.A(0x00995c20, d, F.at(0x18), n);
        w16(0x4e, m.u16(u32(e + 6))); w16(0x4c, m.u16(u32(e + 4))); F.b(0x50, b(e + 8));
      };
      const wday = () => c.A(0x00976090, DAY) & 0xffff;
      on(DATE, 3);
      if (wday() !== 4) while (wday() !== 7) { on(DAY, 1); F.w(0x18, DATE_VT); if (wday() === 4) break; }
      const cal = () => c.X(c.X(t, 0x34), 0x100);
      if (cal() !== 0 && m.u32(u32(cal() + 0x28)) !== 0) {
        const y = r.edi = m.u32(u32(cal() + 0x28));
        F.b(0x50, c.A(0x007a6590, y, c.A(0x00976090, DAY)));
      } else F.b(0x50, 0x25);
      r.edi = list;
      if (m.i16(u32(list + 8)) <= 0) return;
      save(R, S, 'ebx');
      c.esp = u32(S - 4);
      for (let i = 0; i < m.i16(u32(list + 8)); r.ebp = i += 2) {
        const p = c.A(NEW, null, 0x64), g = r.ebx = p !== 0 ? c.A(0x007e66e0, p, Y) : 0;
        m.w32(u32(g + 0x10), c.X(list, 0x24, i));
        m.w32(u32(g + 0x18), c.X(list, 0x24, i + 1));
        c.A(0x008b41e0, world, g, b(x + 9));
        c.A(0x007da4a0, game, g, 5);
        m.w8(u32(t + 0x29), b(t + 0x29) + 1);
      }
    } finally { done(); }
  });
  // the rest of 007ec360 (game-day-tre.js) once its stage is over: which
  // places have to be played for (rules x), the list of who plays in the
  // frame at S + 0x1c; 1 when nobody has to
  function decide(R, c, r, t, a, b, third, x, S) {                           // untested
    const m = R.m, F = framed(m, S), L = F.at(0x1c), X = o => m.u8(u32(x + o)), d = q => m.u32(u32(q)), o = () => d(t + 0x24);
    const p = () => c.X(t, 0x10);
    let cups = 0;
    if (p() !== 0 && d(p() + 0x48) !== 0 && d(d(p() + 0x48) + 0x70) !== 0) {
      cups = d(d(d(p() + 0x48) + 0x70) + 0x28);
      if (cups !== 0) cups = d(cups + 0x50);
    }
    r.ebp = cups;
    a = i8(a); b = i8(b);
    if (a === -1 && b === -1) { a = i8(X(0xd)); b = i8(X(0xe)); }
    const ask = () => X(2) !== 0 || X(3) !== 0;
    const play = (i, last) => c.A(0x007eac10, t, u32(i), L, last);
    if (ask() && a !== -1) {
      h('c46a');
      if (c.a(0x008b7950, cups, m.u16(u32(c.X(t, 0x34) + 0x7c))) !== 0) {
        for (const k of [0, 1]) F.w(0x10 + 4 * k, d(d(c.X(cups, 0x18, k) + 0x10) + 0x18));
      }
    } else if (X(0) === 0 && X(1) === 0 && X(4) === 0) { h('c5f7'); c.A(0x004c9550, L); return 1; }
    if (X(6) !== 4) c.X(u32(o() + 0x1c), 8, X(6), 0);
    c.X(u32(o() + 0x1c), 4, 4);
    if (X(0) !== 0) { play(0, 0); m.w8(x, 0); }
    if (X(1) !== 0) { play((m.u8(u32(o() + 0x11)) - 1) & 0xff, 0); m.w8(u32(x + 1), 0); }
    if (ask() && a > -1) {
      h('c526');
      const mine = k => { const q = F.d(k); return q !== 0 && c.A(0x0074d2f0, q) === d(d(t + 0x18) + 0x4c); };
      const has = (from, to, q) => { for (let i = from; i < to; i++) if (d(d(t + 0x1c) + 72 * i8(i)) === q) return true; return false; };
      // a cup's winner of this country among the places: one more place
      if (mine(0x10) && has(0, i8(a + 1), F.d(0x10))) a = i8(a + 1);
      if (mine(0x14) && has(a, a + i8(b + 1), F.d(0x14))) b = i8(b + 1);
      play((a - 1) & 0xff, c.X(cups, 0x18, 0));
      a = i8(a + b);
      play((a - 1) & 0xff, c.X(cups, 0x18, 1));
      if (X(2) !== 0) { h('c664'); const q = c.X(cups, 0x18, 2); play((a + third - 1) & 0xff, q); }
      m.w8(u32(x + 2), 0); m.w8(u32(x + 3), 0);
    }
    if (X(4) !== 0) { h('c691'); play((m.u8(u32(t + 0x20)) - m.u8(u32(o() + 0x14)) - 1) & 0xff, 0); m.w8(u32(x + 4), 0); }
    if (X(5) !== 0) m.w8(u32(x + 5), 0);
    const some = m.u16(u32(L + 8)) !== 0;
    if (some) { h('c722'); m.w8(u32(t + 9), 0); c.A(0x007e7d60, t, L); }
    else if (X(0) !== 0 || X(1) !== 0 || X(2) !== 0 || X(4) !== 0) m.w8(u32(t + 9), 0);
    else { h('c6e6'); m.w8(u32(t + 0x2a), 1); c.A(0x007e9ea0, t); }
    const q = m.u32(u32(L + 4));
    m.w32(L, 0x00af2bc0);
    if (q !== 0) c.A(FREE, null, q);
    return some ? 0 : 1;
  }

  // 007b5090 (thiscall on a competition; a club, a number (changed), a list;
  // ret 0xc): as many of its best teams as asked for (below 0: from the
  // eighth on) go to the club
  def(0x007b5090, 3, 'u8', (R, t, club, pn, out) => {                        // untested
    const m = R.m, E = R.sp, own = u32(E - 1), b = o => m.u8(u32(t + o));
    t = u32(t); pn = u32(pn);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r), kind = b(0x8d), list = () => m.u32(u32(t + 0x84));
    if (kind === 0) {
      save(R, u32(E - 0xc), 'edi');
      c.esp = u32(E - 0x10);
      r.edi = pn; r.ebx = 1;
      let ok = 1;
      if (b(0x88) !== 0 || m.i8(pn) < 0 || c.x(t, 0xe4, 1, 0, 0xc, 1) !== 0) {
        h('50ca');
        if (m.i8(pn) > -1) m.w8(u32(t + 0xd0), 1);
        ok = c.a(0x007c1550, list(), club, pn, u32(-3), out, 4);
      }
      m.w8(pn, 0);
      return ok;
    }
    if (kind !== 2 && kind !== 3) return 1;
    m.w8(own, 1);
    if (b(0x99) === 1) return 1;
    if (b(0x88) === 0) { m.w8(pn, m.u8(pn) - 1); return 1; }
    h('512b');
    m.w8(u32(t + 0xd0), 1);
    const ok = c.a(0x007c1550, list(), club, own, u32(kind === 2 ? -2 : -4), out, b(0x99));
    if (m.u8(own) === 0) m.w8(pn, m.u8(pn) - 1);
    return ok;
  });
  // 007c1550 (thiscall on a competition's table; a club, a number (counted
  // down), a mark, a list or 0, which; ret 0x14): the first teams by the
  // table that are free, or go lower than the club, given to it
  def(0x007c1550, 5, 'u8', (R, t, club, pn, mark, out, which) => {           // untested
    const m = R.m, E = R.sp, ok = u32(E - 9), n = () => m.i16(u32(t + 0x20));
    t = u32(t); club = u32(club); pn = u32(pn); out = u32(out); which &= 0xff;
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebp: t, edi: pn }), c = caller(R, u32(E - 0x18), r);
    let i = 0;
    m.w8(ok, 1);
    if (m.i8(pn) < 0) { m.w8(pn, -m.i8(pn)); i = 8; }
    if (which === 1) return 1;
    m.w8(0x00d24b2c, 3);
    if (m.u32(u32(t + 0x1c)) !== 0 && n() >= 2) c.A(QSORT, null, m.u32(u32(t + 0x1c)), n(), 4, 0x007bd1a0);
    const most = which === 0 ? 1 : which === 2 || which === 3 ? 2 : n();
    if (i >= n()) return m.u8(ok);
    save(R, u32(E - 0x18), 'esi');
    c.esp = u32(E - 0x1c);
    r.esi = out; r.ebx = club;
    do {
      if (m.i8(pn) <= 0 || i >= most) break;
      const e = r.ebp = c.X(u32(t + 0x18), 0x24, i), q = m.u32(e), f = o => m.u32(u32(q + o));
      const less = () => m.w8(pn, m.u8(pn) - 1), add = () => { if (out !== 0) c.X(out, 4, m.u32(e)); };
      if (f(0x20) !== 0) continue;
      if (f(0x88) !== 0 && m.u16(u32(f(0x88) + 0x7c)) > m.u16(u32(m.u32(u32(t + 4)) + 0x7c))) continue;
      const has = f(0x90);
      if (has === 0) { c.A(0x0074eca0, q, club, mark); less(); add(); }
      else if (has === club && m.u8(u32(q + 0x94)) === (mark & 0xff)) { h('16a1'); add(); less(); }
      else if (m.i16(u32(has + 0x60)) < m.i16(u32(club + 0x60))) {
        h('16bb');
        if (m.u8(u32(q + 0x94)) === 0xff) m.w8(ok, 0);
        c.A(0x0074eca0, q, club, mark); less(); add();
      }
    } while (++i < n());
    return m.u8(ok);
  });

  // ---- money from outside for a club ------------------------------------------------

  // the club's own word on it (+8: its standing by 00754570; +4 what it has);
  // x how likely it is, halved while the last (+0xd4) is not over
  const purse = (R, c, f) => {
    const m = R.m, club = () => m.u32(u32(f + 8)), son = m.u32(u32(club() + 0xb4));
    return {
      club, bal: () => m.i32(u32(f + 4)), rep: () => i16(c.A(0x00754570, club())),
      boss: son !== 0 ? c.A(0x00722010, vb(m, son, 4)) : 0,
      half: x => (m.i32(u32(f + 0xd4)) > 0 ? x * f64(m, 0x00ab5ec8) : x),
      flagged: () => (m.u8(u32(club() + 0xa5)) & 1) !== 0,
      rnd: n => c.A(RAND, RNG, u32(n)),
      whole: x => ftolAt(R, c.esp, 0, x),
      // paid out (vf 0x84) and told
      give(sum, out, kind) {
        c.X(f, 0x84, sum);
        m.w32(out, club()); m.w32(u32(out + 4), sum); m.w32(u32(out + 8), kind === 4 ? 0 : m.u32(u32(f + 0xc))); m.w8(u32(out + 0xc), kind);
      },
      // three quarters of what is left of it put to the rest (+0xc)
      rest(sum) {
        const b = m.i32(u32(f + 4)), v = ftolAt(R, c.esp, 0, (b < 0 ? i32(b + sum) : sum) * f64(m, 0x00ab6d28));
        m.w32(u32(f + 0xc), m.u32(u32(f + 0xc)) + v);
      },
    };
  };
  // 0077adc0 (thiscall on a club's money; what is told; ret 4): a sum for a
  // club in need, more the deeper it is in debt
  def(0x0077adc0, 1, 'u8', (R, f, out) => {                                  // untested
    const m = R.m, E = R.sp;
    f = u32(f); out = u32(out);
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: f }), c = caller(R, u32(E - 0x14), r);
    if (m.u32(u32(f + 8)) === 0) return 0;
    const P0 = purse(R, c, f), { rep, bal, rnd } = P0, boss = r.edi = P0.boss;
    const state = c.x(f, 0x18), T = f64(m, 0x00bee850), D2 = f64(m, 0x00ab5ec0);
    let x;
    if (state === 0xfe) x = D2;
    else if (state === 8) {
      if (rep() > 0xdac || bal() >= Math.imul(rep(), 0x19)) return 0;
      x = T;
    } else if (state === 0x10) x = rep() < 0xdac ? D2 : T;
    else return 0;
    x = P0.half(x);
    if (rep() >= i32(rnd(0x1b58) + 0xdac)) return 0;
    const luck = rnd(P0.whole(f64(m, 0x00c17548) / x));
    if (luck !== 0) return 0;
    if (rnd(boss !== 0 ? i8(c.X(boss, 0x4c)) : 0xa) === 0) return 0;
    h('adc0:' + (boss !== 0));
    let by = 0x96;
    if (rep() > 0x6d6 && bal() < Math.imul(rep(), -450)) by = imm(0x0077af67 - 0x10 * Math.min(rnd(4), 3), 4);
    else if (bal() < Math.imul(rep(), -300)) by = 0x12c;
    P0.give(Math.max(Math.imul(rep(), by), 0x61a8), out, 4);
    return 1;
  });
  // 0077b860 (the same): a big sum, by the ambition of who gives it; not in
  // three countries
  def(0x0077b860, 1, 'u8', (R, f, out) => {                                  // untested
    const m = R.m, E = R.sp;
    f = u32(f); out = u32(out);
    save(R, u32(E - 0x10), 'ebp', 'esi');
    const r = regs(R, { esi: f, ebp: 0 }), c = caller(R, u32(E - 0x20), r);
    if (m.u32(u32(f + 8)) === 0) return 0;
    const P0 = purse(R, c, f), { rep, bal, rnd, club } = P0;
    if (rep() < 0x128e || P0.flagged()) return 0;
    const land = m.u32(u32(club() + 0x9c));
    if (land !== 0 && immsAt([0x0077b8ae, 0x0077b8c3, 0x0077b8d8], 4).includes(c.X(land, 8))) return 0;
    const boss = r.ebp = P0.boss, state = c.x(f, 0x18);
    const x = P0.half(f64(m, state === 0x10 ? 0x00adb5f0 : state === 0x20 ? 0x00ab6c28 : 0x00bea778));
    const cap = sum => {
      if (bal() < 0) sum = i32(sum - bal());
      const sq = Math.imul(rep(), rep());
      const top = rep() < 0x7d0 ? i32(sq + 0x16e360) : 0x3d0900 + (sq * f64(m, 0x00ab6c28) < sum ? 1 : 0);
      return Math.min(sum, top);
    };
    const pay = sum => { P0.rest(sum); P0.give(sum, out, 3); m.w8(u32(f + 0x69), 0); };
    if (boss !== 0 && !P0.flagged()) {
      const k = i32(rnd(P0.whole(f64(m, 0x00c17558) / x)));
      if (i8(c.X(boss, 0x24)) <= k) return 0;
      if (i8(c.X(boss, 0x4c)) <= i32(rnd(5) + 0xa)) return 0;
      h('b9a5');
      const who = i8(c.X(m.u32(u32(club() + 0xb4)), 0x4c));
      pay(cap(i32(Math.imul(who * 20 + 0x96, rep()) + 0xb71b0)));
      return 1;
    }
    if (rnd(P0.whole(f64(m, 0x00bfc7a8) / x)) !== 0 || P0.flagged()) return 0;
    h('bb51');
    pay(cap(Math.imul(rep() + 0xbb8, 0xfa)));
    m.w32(u32(f + 0x6c), c.X(f, 0xb0));
    return 1;
  });
  // 0077bcd0 (the same): a sum by what the club has beside its first team
  def(0x0077bcd0, 1, 'u8', (R, f, out) => {                                  // untested
    const m = R.m, E = R.sp, S = u32(((E - 4) & ~7) - 0x14);
    f = u32(f); out = u32(out);
    save(R, E, 'ebp');
    save(R, S, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: f, ebp: u32(E - 4) }), c = caller(R, u32(S - 0xc), r);
    if (m.u32(u32(f + 8)) === 0) return 0;
    const P0 = purse(R, c, f), { rep, bal, rnd, club } = P0, boss = r.ebx = P0.boss, state = c.x(f, 0x18);
    const big = () => rep() > 0x109a;
    const x = P0.half(f64(m, state === 0x10 ? (big() ? 0x00ab6eb0 : 0x00adb640) : state === 0x20 ? (big() ? 0x00bee850 : 0x00ab6c28) : 0x00bea778));
    let g = f64(m, 0x00ab5ec8);
    if (c.X(club(), 0x34) !== 0) {
      const room = m.i16(u32(c.X(club(), 0x34) + 0x60));
      g = rep() * f64(m, 0x00beeb90) / room;
      if (g < f64(m, 0x00ab6d28)) g = f64(m, 0x00ab6d28);
    }
    if (rnd(boss !== 0 ? i8(c.X(boss, 0x38)) : 0x14) !== 0) return 0;
    g = rep() * g;
    if (!(i32(rnd(P0.whole(f64(m, 0x00bfe078) / x))) < g)) return 0;
    h('be45:' + (boss !== 0));
    let sum = Math.imul(rep() + 0x3e8, 0x3e8);
    if (bal() < 0) {
      sum = i32(sum - bal());
      if (sum > 0x17d7840 && rep() < i32(rnd(0x9c4) + 0x7d0)) sum = i32(-bal());
    }
    P0.rest(sum);
    P0.give(sum, out, 2);
    m.w8(u32(f + 0x69), 0);
    if (boss === 0) m.w32(u32(f + 0x6c), c.X(f, 0xb0));
    return 1;
  });

  // 0077b100 (the same): a sum by the ambition of who gives it, or, with
  // nobody there, by luck; what it is told as (1, 3, 5, 6, 7) by luck too; not
  // in seven countries
  def(0x0077b100, 1, 'u8', (R, f, out) => {                                  // untested
    const m = R.m, E = R.sp;
    f = u32(f); out = u32(out);
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { esi: f, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    if (m.u32(u32(f + 8)) === 0) return 0;
    const land = () => { const x = m.u32(u32(m.u32(u32(f + 8)) + 0x9c)); return x !== 0 ? c.X(x, 8) : 0; };
    if (m.u32(u32(m.u32(u32(f + 8)) + 0x9c)) !== 0) {
      if ([imm(0x0077b128, 4), ...imms(0x0077b141, 0x15, 6, 4)].includes(land())) return 0;
      if ([2, 3].includes(m.u8(u32(m.u32(u32(f + 8)) + 0xa3)))) return 0;
    }
    const P0 = purse(R, c, f), { rep, bal, rnd, club, whole } = P0, boss = r.edi = P0.boss, state = c.x(f, 0x18);
    const keen = () => boss !== 0 && i8(c.X(boss, 0x4c)) > 0xf && i8(c.X(vb(m, boss, 4), 0x164)) > 0xf;
    let at = 0x00bea778;
    if (state === 8) at = rep() > 0x109a ? (rep() < 0x186a && keen() ? 0x00adb640 : 0x00b054f0) : keen() ? 0x00bfddc8 : 0x00c17560;
    else if (state === 0x10) at = rep() > 0x1482 ? 0x00adb5f0 : rep() > 0xcb2 ? 0x00adb5e0 : 0x00b054f0;
    else if (state === 0x20) at = rep() > 0xea6 ? 0x00be8f98 : 0x00adb5e0;
    const x = P0.half(f64(m, at)), cheap = () => imms(0x0077b435, 0x15, 3, 4).includes(land());
    save(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x14);
    let sum;
    if (boss !== 0) {
      const a = i32(r.ebx = rnd(i8(c.X(boss, 0x24)))), much = () => i8(c.X(boss, 0x4c));
      if (a <= i32(rnd(whole(f64(m, 0x00c17558) / x)))) return 0;
      if (i32(rnd(Math.imul(much(), 0xf4240))) <= i32(-bal())) return 0;
      if (rep() >= much() * 0x2ee) return 0;
      h('b38a');
      sum = i32(Math.imul(much() * much() + 0xfa, rep()) * 3 + 0xf4240);
      if (bal() < 0) sum = i32(sum - bal());
      if (rep() < 0x7d0) sum = Math.min(sum, i32(Math.imul(rep(), rep()) + 0x16e360));
      if (cheap()) sum = whole(sum * f64(m, 0x00c17550));
    } else {
      if (rep() <= i32(rnd(whole(f64(m, 0x00bfe078) / x)))) return 0;
      if (rnd(8) !== 0) return 0;
      h('b680');
      sum = Math.imul(rep() + 0x3e8, 0x3e8);
      if (cheap()) sum = whole(sum * f64(m, 0x00bfdbd8));
      if (bal() < 0) sum = i32(sum - bal());
    }
    P0.rest(sum);
    c.X(f, 0x84, sum);
    m.w8(u32(f + 0x69), 0);
    m.w32(u32(f + 0x6c), c.X(f, 0xb0));
    let kind = 1;
    if (m.i32(u32(f + 0xc)) <= 0 && !P0.flagged()) kind = 3;
    else if (P0.flagged() && rnd(4) === 0) kind = 5;
    else if (rnd(4) === 0 && (boss === 0 || (sum < whole(Math.imul(rep(), rep()) * f64(m, 0x00ae5260)) && sum > 0xc350))) kind = 6;
    else if (!P0.flagged() && rep() > 0x128e && rnd(4) === 0 && (boss === 0 || (land() !== 0 && land() !== 0x308))) {
      kind = 7;
      m.w8(u32(club() + 0xa5), m.u8(u32(club() + 0xa5)) | 1);
    }
    h('b100:' + kind + (boss !== 0));
    m.w32(out, club()); m.w32(u32(out + 4), sum); m.w32(u32(out + 8), m.u32(u32(f + 0xc))); m.w8(u32(out + 0xc), kind);
    return 1;
  });

  // ---- a player both clubs of a deal want, asked again --------------------------------

  // the person of a number: the table's own ones first (+0xc), then the list
  const personOf = (m, c, id) => {
    const T = m.u32(0x00d54efc);
    if (i32(id) < m.i32(u32(T + 0x14))) return c.X(u32(T + 0xc), 0x24, id);
    return i32(id) < m.i32(u32(m.u32(T) + 8)) ? c.X(m.u32(T), 0x24, id) : 0;
  };
  // 00580030 (thiscall on a record; who; ret 4): who said no, the first, the
  // second
  def(0x00580030, 1, 'none', (R, t, x) => {                                  // untested
    t = u32(t);
    R.m.w32(u32(t + (R.m.u32(u32(t + 0x18)) !== 0 ? 0x1c : 0x18)), x);
  });
  // 00769ed0 (thiscall on a player; a club, a deal; ret 8): what the club
  // would give (00759420)
  def(0x00769ed0, 2, 'u32', (R, t, club, deal) => {                          // untested
    if (u32(club) === 0 || u32(deal) === 0) return 0;
    // (jumped to with his own arguments' room: +4 is him now)
    return u32(C(R, R.sp, regs(R, {}), 0x00759420, u32(club), u32(t), u32(deal)));
  });
  // 00588f30 (thiscall on a message; a player, a club, whether again; ret
  // 0xc): the first teams of the club and of the two clubs of his deal
  def(0x00588f30, 3, 'none', (R, t, p, club, again) => {                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x10), A = u32(S + 8), B2 = u32(S + 0xc), d = (o, v) => m.w32(u32(t + o), v);
    t = u32(t); p = u32(p); club = u32(club);
    save(R, u32(E - 8), 'esi', 'edi');
    const c = caller(R, S, regs(R, { esi: p, edi: t }));
    m.w32(A, 0); m.w32(B2, 0);
    c.X(p, 0x50, A, B2);
    d(0x20, c.A(SAME, vb(m, p, 4)));
    d(0x24, first(m, c, club)); d(0x28, first(m, c, m.u32(A))); d(0x2c, first(m, c, m.u32(B2)));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w8(u32(t + 0x30), again); m.w8(u32(t + 0x1c), 0xfe); m.w8(u32(t + 0x1d), 2);
  });
  // 006d7700 (thiscall on the squads; a club, the other, the record; ret
  // 0xc): the club's answer: a sum of it (0 when it will not say), or no
  def(0x006d7700, 3, 'none', (R, t, club, other, rec) => {                   // untested
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a6dca8);
    t = u32(t); club = u32(club); other = u32(other); rec = u32(rec);
    try {
      m.w32(u32(E - 0x14), t);
      const id = m.u32(rec);
      if (id === NONE) return;
      save(R, u32(E - 0x18), 'ebp');
      const r = regs(R, {}), c = caller(R, u32(E - 0x1c), r), d = a => m.u32(u32(a));
      const p = r.ebp = personOf(m, c, id);
      m.w32(u32(E - 0x18), p);
      if (p === 0) return;
      save(R, u32(E - 0x1c), 'ebx');
      c.esp = u32(E - 0x20);
      const pl = r.ebx = c.A(0x00722050, p);
      m.w32(u32(E - 0x10), pl);
      if (pl === 0) return;
      save(R, u32(E - 0x20), 'esi');
      c.esp = u32(E - 0x24);
      r.esi = club;
      if (first(m, c, club) === 0) return;
      save(R, u32(E - 0x24), 'edi');
      c.esp = u32(E - 0x28);
      const market = r.edi = c.A(PART, null, m.u8(0x00d0d310)), most = () => m.i32(u32(rec + 0x10));
      const bid = () => c.A(0x0067b570, market, club, p, 0), known = v => { const k = m.u8(u32(v + 0x26)); return k >= 1 && k <= 4; };
      const state = v => m.w32(u32(E - 4), v);
      const offer = sum => {
        const q = c.A(NEW, null, 0x54);
        state(0);
        const o = r.edi = q !== 0 ? c.A(0x00719e40, q) : 0;
        state(NONE);
        if (o === 0) return;
        const to = c.A(0x004027f0, other), from = c.A(0x004027f0, club);
        c.X(o, 0, p, from, sum, to);
        c.A(0x006d6700, t, o, 0);
      };
      const never = () => c.A(0x00580030, rec, c.A(0x004027f0, club));
      // half of what the club thinks of him, as far as its money goes
      const half = (v, money) => {
        h('79c2');
        const x = div2(c.A(0x00769ed0, c.A(0x00722050, p), club, v));
        offer(money >= x ? x : money > 0 ? money : 0);
      };
      const wants = m.i8(u32(rec + 4)) > 0, boss = d(club + 0xd0), open = () => most() < 0 && c.A(0x00722050, p) !== 0;
      if (c.X(vb(m, pl, 4), 0x98) === club) {
        // his own club
        h('77cd');
        const mood = boss !== 0 ? c.a(0x00754400, club) : 0;
        if (wants) {
          if (mood === 0xfe || mood === 0xff) { never(); return; }
          const v = bid();
          if (v === 0 || d(v + 0x1c) !== d(v + 0x14) || !known(v)) { never(); return; }
          const money = i32(c.X(boss, 0x30));
          if (open() || money < most() || c.A(RAND, RNG, 3) !== 0) { never(); return; }
          h('787f');
          offer(most());
          return;
        }
        const v = bid();
        if (v === 0 || (d(v + 0x1c) !== d(v + 0x14) && m.i32(u32(v + 0x14)) >= 0) || !known(v)) { offer(0); return; }
        const money = i32(c.X(boss, 0x30));
        if (open()) half(v, money);
        else offer(money >= most() ? most() : money);
        return;
      }
      h('7ab1');
      if (boss !== 0) c.A(0x00754400, club);
      let v = bid(), money = 0;
      const had = v !== 0;
      if (!had) {
        h('7d77');
        if (d(club + 0xd0) !== 0) c.A(0x00754400, club);
        money = i32(c.X(d(club + 0xd0), 0x30));
        const sum = most();
        c.A(0x00693010, market, pl, c.A(0x004027f0, club), sum, 0);
        v = bid();
      }
      if (v === 0 || !known(v)) { offer(0); return; }
      if (had) money = i32(c.X(boss, 0x30));
      const room = () => m.i32(u32(v + 0xc));
      if (wants) {
        if ((had ? open() : most() < 0) || room() < most() || c.A(RAND, RNG, 3) !== 0) { never(); return; }
        h('7e42');
        offer(most());
      } else if (open()) half(v, money);
      else offer(room() > 0 ? Math.min(room(), most()) : 0);
    } finally { done(); }
  });
  const div2 = v => Math.trunc(i32(v) / 2);
  // 006d8590 (thiscall on the squads; a record, whether again; ret 8): both
  // clubs of his deal asked, those of a user by a message
  def(0x006d8590, 2, 'none', (R, t, rec, again) => {                         // untested
    const m = R.m, E = R.sp, S = u32(E - 0x5c), F = framed(m, S), done = seh(R, E, 0x00a6dd18);
    t = u32(t); rec = u32(rec);
    try {
      save(R, u32(E - 0x54), 'ebx', 'edi');
      F.w(0x18, t);
      const r = regs(R, { ebx: 0, edi: rec }), c = caller(R, S, r);
      if (rec === 0 || m.u32(rec) === NONE) return;
      const man = personOf(m, c, m.u32(rec));
      if (man === 0) return;
      const pl = c.A(0x00722050, man);
      F.w(0x14, pl);
      if (pl === 0) return;
      F.w(0xc, 0); F.w(0x10, 0);
      if (c.x(pl, 0x50, F.at(0xc), F.at(0x10)) === 0) return;
      h('862b');
      m.w8(u32(rec + 4), m.u8(u32(rec + 4)) - 1); m.w8(u32(rec + 0x14), 1);
      m.w32(u32(rec + 0x1c), 0); m.w32(u32(rec + 0x18), 0);
      save(R, S, 'ebp', 'esi');
      c.esp = u32(S - 8);
      for (let i = 0; i < 2; i++) {
        F.b(0xb, i);
        const club = r.esi = F.d(i === 0 ? 0xc : 0x10), other = r.ebp = F.d(i === 0 ? 0x10 : 0xc), M0 = F.at(0x1c);
        if (first(m, c, club) !== 0 && c.a(0x0074ecf0, first(m, c, club), 1) !== 0) {
          h('86ac');
          c.A(0x0074b770, M0);
          m.w32(M0, 0x00bf9e3c); m.w32(u32(M0 + 4), 0x00bf9e2c);
          F.w(0x58, 0);
          c.A(0x00588f30, M0, pl, club, again);
          c.A(0x0064fe90, c.under([M0, club, 1], () => c.A(PART, null, m.u8(0x00d0d30e))), M0, club, 1);
          F.w(0x58, NONE);
          m.w32(u32(M0 + 0xc), NODATE); m.w32(u32(M0 + 4), 0x00ab5e84); m.w32(M0, KEY0);
          r.edi = rec;
        } else c.A(0x006d7700, t, club, other, rec);
      }
    } finally { done(); }
  });

  // ---- a poll or a prize given out ---------------------------------------------------

  // 00401560 (thiscall on the votes of one): emptied
  def(0x00401560, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.X(u32(t + 4), 0x18, 1, 1);
    c.X(u32(t + 0x14), 0x18, 1, 1);
    m.w16(u32(t + 0x24), 0); m.w32(u32(t + 0x28), 0);
  });
  // 0040af90 (thiscall on its message): let go
  def(0x0040af90, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a41708);
    t = u32(t);
    try {
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 0x10), t);
      m.w32(t, 0x00ab6a8c); m.w32(u32(t + 4), 0x00ab6a80);
      m.w32(u32(E - 4), 0);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x0040ad20, u32(t + 0x20));
      m.w32(u32(t + 0xc), NODATE); m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, KEY0);
    } finally { done(); }
  });
  // 0040d210 (thiscall on a record of the winners; their list; ret 4): the
  // year, and the first three: who, his club, three of his figures' words, and
  // his votes or his mark
  def(0x0040d210, 1, 'none', (R, t, list) => {                               // untested
    const m = R.m, E = R.sp;
    t = u32(t); list = u32(list);
    m.w16(u32(t + 0x58), m.u16(0x00d54f9e));
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i < 3; i++) {
      const at = o => u32(t + 8 + 0x1c * i + o);
      r.esi = at(4);
      for (const o of [0, 4, 8, 0xc, 0x10, 0x14]) m.w32(at(o), 0);
      if (i >= m.i16(u32(list + 8))) continue;
      const e = r.edi = c.X(list, 0x24, i), who = () => m.u32(u32(e + 4));
      if (e === 0 || who() === 0) continue;
      m.w32(at(0), who()); m.w32(at(0x10), m.u32(u32(e + 8)));
      for (const [o, slot] of [[4, 0x30], [8, 0x34], [0xc, 0x38]]) m.w32(at(o), c.X(who(), slot, 0));
      const kind = m.u32(u32(t + 0x5c)), k = kind !== 0 ? m.u8(u32(kind + 0x4a)) : 0;
      m.w32(at(0x14), k === 4 ? m.i16(u32(e + 0x1c)) : k === 0x1e ? m.i16(u32(e + 0x1e)) : 0);
    }
  });
  // 005d4c70 (thiscall on the record files; a record, its place; ret 8): kept
  def(0x005d4c70, 2, 'none', (R, t, x, place) => {                           // untested
    const o = R.m.u32(u32(u32(t) + 0x40));
    if (u32(x) !== 0 && o !== 0) caller(R, R.sp, regs(R, {})).A(0x005d4250, o, place, x, 0);
  });
  // 007c5060 (thiscall on a table of figures; which; ret 4): put in order by it
  def(0x007c5060, 1, 'none', (R, t, k) => {                                  // untested
    const m = R.m;
    t = u32(t);
    m.w32(0x00d553a8, t); m.w8(u32(t + 0x43), k);
    const p = m.u32(u32(t + 0xc)), n = m.i32(u32(t + 0x10));
    if (p !== 0 && n >= 2) caller(R, R.sp, regs(R, {})).A(QSORT, null, p, n, 4, 0x007c4780);
  });
  // 006546d0 (thiscall on a note; a club, what for, a word, two bytes; ret
  // 0x14): of today
  def(0x006546d0, 5, 'none', (R, t, club, what, w, a, b) => {                // untested
    const m = R.m, d = (o, v) => m.w32(u32(u32(t) + o), v);
    what = u32(what);
    m.w16(u32(t + 0xa), m.u16(0x00d54f9e)); m.w16(u32(t + 8), m.u16(0x00d54f9c)); m.w8(u32(t + 0xc), m.u8(0x00d54fa0));
    m.w8(u32(t + 0x10), 0x20);
    d(0x14, club); d(0x24, what); d(0x20, what !== 0 ? m.u32(u32(what + 0x38)) : 0);
    d(0x28, w & 0xffff); d(0x2c, i8(a)); d(0x30, i8(b));
  });
  // 00576a10 (thiscall on a message; a man, a club, a third, a byte; ret 0x10)
  def(0x00576a10, 4, 'none', (R, t, who, club, what, k) => {                 // untested
    const m = R.m, E = R.sp, d = (o, v) => m.w32(u32(t + o), v);
    t = u32(t); who = u32(who); club = u32(club);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    d(0x2c, what); d(0x20, who); d(0x28, club);
    if (club !== 0) { const x = c.A(0x0074f5b0, club, 1); d(0x24, x !== 0 ? vb(m, x, 4) : 0); }
    if (who !== 0) {
      save(R, u32(E - 4), 'edi');
      c.esp = u32(E - 8);
      const day = m.i16(0x00d54f9c);
      d(0x30, c.X(who, 8) + day);
    } else d(0x30, 7);
    m.w8(u32(t + 0x34), k);
  });
  // 0065b740 (thiscall on the players' notes; a man, his club, the prize, a
  // word, a byte, his place; ret 0x18): noted; the winner, long at his club,
  // may take a liking to his manager, or lose it
  def(0x0065b740, 6, 'none', (R, t, who, club, prize, w, a, place) => {      // untested
    const m = R.m, E = R.sp, S = u32(E - 0x90), N = u32(E - 0x44), M0 = u32(E - 0x78), done = seh(R, E, 0x00a69f18);
    who = u32(who); club = u32(club); prize = u32(prize);
    try {
      save(R, u32(E - 0x80), 'ebx', 'ebp', 'esi');
      const r = regs(R, { ebp: u32(t) }), c = caller(R, u32(E - 0x8c), r);
      c.A(0x0074b770, N);
      r.ebx = 0;
      m.w32(N, 0x00bfa774); m.w32(u32(N + 4), 0x00bfa768);
      for (const o of [0x20, 0x24, 0x28, 0x2c]) m.w32(u32(N + o), 0);
      r.esi = who;
      m.w32(u32(E - 4), 0);
      if (who === 0) return;
      save(R, u32(E - 0x8c), 'edi');
      c.esp = S;
      r.edi = prize;
      if (prize === 0) return;
      const part = id => c.A(PART, null, m.u8(id)), q = (slot, ...x) => c.x(who, slot, ...x);
      c.A(0x00654280, M0);
      r.edi = club;
      m.w8(u32(E - 4), 1);
      c.A(0x006546d0, M0, club, prize, w, a, place);
      c.A(0x00657b40, t, who, M0);
      if ((q(0x9c) & 0x10) !== 0 || (q(0x9c) & 0x11) === 0x11 || (q(0x88) & 0x10) !== 0 || (q(0x88) & 0x11) === 0x11) {
        h('babd');
        if (c.A(0x00722010, who) === 0) return;
        const z = c.A(0x00654f30, c.A(0x00722010, who));
        if (z !== 0) m.w16(u32(z + 0xac), m.u16(u32(z + 0xac)) + 1);
        return;
      }
      if (club === 0 || c.A(0x0074d2e0, club) === 0) return;
      const deal = r.ebx = c.X(who, 0xe4, club);
      if (deal === 0) return;
      if (i32(c.A(0x00975770, DATE, c.A(0x004c4610, deal, u32(S + 0x10)))) > 0x12c) {
        h('b8a1');
        const buy = r.ebp = part(0x00d0d310);
        part(0x00d0d30f);
        const v = c.A(0x0067b570, buy, c.under([who, 0], () => c.A(0x0074d2e0, club)), who, 0);
        if (v !== 0 && m.u32(u32(v + 0x1c)) === m.u32(u32(v + 0x14))) {
          h('b8e0');
          const rest = [0, m.u32(0x00ab62b8), m.u32(0x00ab62bc), 0, 0, 0, 0];
          c.X(who, 0x1d8, c.under(rest, () => c.A(0x0074d2e0, club)), ...rest);
        }
      }
      if ((place & 0xff) !== 1 || c.X(who, 0x90) === 0) return;
      const boss = () => c.A(0x0074f5b0, c.under([1], () => c.X(who, 0x90)), 1), him = b => (b !== 0 ? vb(m, b, 4) : 0);
      if (boss() === 0) return;
      if (q(0x1a4, him(boss())) !== 0) return;
      if (i32(c.X(who, 0x1cc, 0)) <= 0x12c || (m.u32(u32(deal + 0x28)) | m.u32(u32(deal + 0x2c))) !== 0) return;
      if (i8(q(0x16c)) <= 0xe || i8(q(0x174)) <= 0xa) return;
      if (i32(c.A(RAND, RNG, u32(i8(q(0x16c))))) <= 5) return;
      h('b9df');
      const news = r.ebp = part(0x00d0d30e);
      c.A(0x00576a10, N, who, club, prize, 0);
      c.A(0x0064fd50, news, N, club, 0);
      if (q(0x1a4, him(boss())) !== 0) c.X(who, 0x1c4, him(boss()));
      else c.X(who, 0x1bc, him(boss()), 0x32, 0);
    } finally { done(); }
  });
  // 0040c470 (thiscall on a prize; a flag, not read; ret 8): the first three
  // chosen (its own vf 0x20, or a competition's figures by goals or by marks),
  // told, kept in the record files and with each of the three
  def(0x0040c470, 2, 'none', (R, t, go) => {                                 // untested
    const m = R.m, E = R.sp, S = u32(E - 0x100), F = framed(m, S), done = seh(R, E, 0x00a4187c), L = F.at(0x14), M0 = F.at(0x84), W = F.at(0x24);
    t = u32(t);
    try {
      save(R, u32(E - 0xf0), 'esi', 'edi');
      if (u32(go) === 0) return;
      save(R, u32(E - 0xf8), 'ebx', 'ebp');
      const r = regs(R, { esi: 0, edi: t }), c = caller(R, S, r), d = a => m.u32(u32(a)), n = () => m.i16(u32(L + 8));
      const prize = () => d(t + 4), comp = () => d(prize() + 0x38), b = a => m.u8(u32(a)), part = id => c.A(PART, null, m.u8(id));
      F.w(0x14, 0x00ab5ef4); F.w(0x18, 0); m.w16(F.at(0x1c), 0);
      F.w(0xfc, 0); F.w(0x10, 0);
      const figures = prize() !== 0 && (b(prize() + 0x4a) === 4 || b(prize() + 0x4a) === 0x1e) && comp() !== 0
        && c.x(comp(), 0x1c, 1) !== 0 && c.X(comp(), 0x114) !== 0;
      if (figures) {
        h('c509');
        const g = r.ebx = c.X(comp(), 0x114);
        if (g !== 0) {
          c.A(0x007c5060, g, b(prize() + 0x4a) === 4 ? 2 : 5);
          const all = m.i32(u32(g + 0x10));
          F.w(0x20, all);
          for (let i = 0; i < all && i < 3; F.w(0x10, ++i)) {
            const e = r.ebp = c.X(u32(g + 8), 0x24, i);
            if (e === 0) continue;
            const p = c.A(NEW, null, 0x30), x = r.esi = p !== 0 ? c.A(0x00402dc0, p) : 0;
            if (x === 0) continue;
            const who = c.A(0x004047b0, CLUBS, d(e));
            if (who === 0) continue;
            c.A(0x00401b60, x, who, prize());
            const fig = (k, ra) => ftolAt(R, c.esp, ra, C(R, u32(c.esp - 0xc), r, 0x007c43b0, g, e, k));
            m.w16(u32(x + 0x1c), fig(2, 0x0040c5b1));
            m.w16(u32(x + 0x1e), fig(5, 0x0040c5c4));
            c.A(0x00403fd0, L, x);
          }
          F.w(0x10, u32(-F.d(0x1c)));
        }
      } else F.w(0x10, c.X(t, 0x20, L));
      const man = r.ebp = n() > 0 && c.X(L, 0x24, 0) !== 0 ? d(c.X(L, 0x24, 0) + 4) : 0;
      if (man !== 0) {
        h('c645');
        let club = r.ebx = c.X(man, 0x90);
        if (club !== 0 && d(club + 0x1c) !== 0) club = r.ebx = c.A(0x00752b10, d(club + 0x1c), 0);
        c.A(0x0040aeb0, M0);
        F.b(0xfc, 1);
        c.A(0x005483d0, M0, L, prize(), club, 1);
        F.b(0xc4, 0);
        const news = r.esi = part(0x00d0d30e), land = () => d(prize() + 0x34);
        if (comp() === 0 && land() === 0 && d(prize() + 0x30) === 0) { h('c6c8'); c.A(0x0064fc70, news, M0); } else if (comp() === 0 && land() !== 0) {
          h('c6fa');
          c.A(0x0064f990, news, M0, land(), NONE, NONE, 0);
          if (c.A(0x00753030, land()) !== 0 && c.x(vb(m, c.A(0x00753030, land()), 4), 0x140) !== 0) {
            const z = c.A(0x00722090, vb(m, c.A(0x00753030, land()), 4));
            c.A(0x0064f8d0, news, M0, z, 0xa, 0);
          }
        } else if (comp() !== 0 && c.x(comp(), 0x1c, 1) !== 0) {
          h('c78f');
          c.A(c.x(comp(), 0x30) !== 0 ? 0x006501d0 : 0x00650290, news, M0, comp(), NONE);
        } else if (c.a(0x0074be30, prize()) !== 0) { h('c7ef'); c.A(0x0064fc70, news, M0); } else if (club !== 0) { h('c808'); c.A(0x0064fd50, news, M0, club, 0); } else { h('c818'); c.A(0x0064ffd0, news, M0, man, 5, 0); }
        const book = r.esi = part(0x00d0d325);
        c.A(0x00402b20, W);
        F.b(0xfc, 2);
        F.w(0x80, prize());
        c.A(0x0040d210, W, L);
        c.A(0x005d4c70, book, W, u32(t + 0xc));
        if ((b(0x00d4a23c) & 1) === 0) {
          h('c87d');
          m.w32(0x00d4a23c, m.u32(0x00d4a23c) | 1);
          F.b(0xfc, 3);
          m.w32(0x00d4a238, part(0x00d0d326));
          F.b(0xfc, 2);
        }
        for (const [k, a, z] of [[1, 0x2c, 0x3c], [2, 0x48, 0x58], [3, 0x64, 0x74]]) c.A(0x0065b740, m.u32(0x00d4a238), F.d(a), F.d(z), F.d(0x80), F.d(0x7c), 0, k);
        c.A(0x005d13f0, book, man, prize());
        if (d(t + 0x34) !== 0) c.A(0x00401560, d(t + 0x34));
        if (b(prize() + 0x4b) === 4) { h('c93c'); c.X(u32(t + 0x20), 0x18, 1, 1); }
        // those made here are let go
        const k = r.edi = i16(F.d(0x10));
        for (let i = 0; i < -k; r.esi = ++i) if (c.X(L, 0x24, i) !== 0) { const x = c.X(L, 0x24, i); if (x !== 0) c.X(x, 0, 1); }
        F.b(0xfc, 1);
        c.A(0x004019e0, W);
        F.b(0xfc, 0);
        c.A(0x0040af90, M0);
      }
      const p = F.d(0x18);
      F.w(0x14, 0x00ab5ef4);
      if (p !== 0) c.A(FREE, null, p);
    } finally { done(); }
  });

  // 006ab110 (thiscall on a club's record of what it has won and lost;
  // another; ret 4): the same as the other, member by member (bytes between
  // them stay)
  const RECORD = [[4, [0, 4, 8, 0xc, 0x10, 0x14, 0x18, 0x58, 0x98, 0xd8, 0xdc, 0x20c, 0x220, 0x234, 0x248, 0x25c, 0x260, 0x264, 0x268, 0x26c,
    0x270, 0x278, 0x2b8, 0x2bc, 0x2c0, 0x2c4, 0x2c8, 0x2cc, 0x2d0, 0x2d4, 0x2d8, 0x2dc, 0x2e0, 0x2e4, 0x2e8, 0x2ec, 0x2f0, 0x2f4, 0x300, 0x348,
    0x388, 0x38c, 0x390, 0x394, 0x398, 0x3a8, 0x3ac, 0x3b0, 0x3c0, 0x3c4, 0x3c8, 0x3cc, 0x3d0, 0x3d4]],
  [2, [0x214, 0x216, 0x21c, 0x21e, 0x228, 0x22a, 0x230, 0x232, 0x23c, 0x23e, 0x244, 0x246, 0x250, 0x252, 0x258, 0x25a, 0x2fc, 0x2fe, 0x344, 0x346,
    0x3a0, 0x3a2, 0x3b8, 0x3ba]], [1, [0x274, 0x3a4, 0x3bc]]];
  const MATCHES = [0x1c, 0x5c, 0x9c, 0xe0, 0x11c, 0x158, 0x194, 0x1d0, 0x27c, 0x304, 0x34c];
  def(0x006ab110, 1, 'u32', (R, t, x) => {                                   // untested
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: x }));
    for (const [n, at] of RECORD) for (const o of at) m[n === 4 ? 'w32' : n === 2 ? 'w16' : 'w8'](u32(t + o), m[n === 4 ? 'u32' : n === 2 ? 'u16' : 'u8'](u32(x + o)));
    for (const o of MATCHES) c.A(0x004c4830, u32(t + o), u32(x + o));
    return t;
  });

  // ---- the second layer: what the code above and in older files calls ----------------

  // 007b7410 (thiscall on a round's parts, +0x70): the fixture of the first
  // that has one: vf 0xa8 when vf 0x40 says so, else vf 0x84 when vf 0x44 does
  def(0x007b7410, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, u32(E - 0x14), regs(R, { ebp: t }));
    for (let i = 0; i < m.i8(u32(t + 0x78)); i++) {
      const e = c.X(u32(t + 0x70), 0x24, i);
      if (e === 0) continue;
      const slot = c.x(e, 0x40) !== 0 ? 0xa8 : c.x(e, 0x44) !== 0 ? 0x84 : 0;
      if (slot !== 0) return caller(R, u32(E + 4), regs(R, {})).X(e, slot);
    }
    return 0;
  });
  // 007ff080 (thiscall on a competition; a stage; ret 4): the stage over, the
  // first club of its table that isn't kept (its row's byte +6) and whose
  // (+0x90) isn't above this one's rank (+0x60) is given this competition
  def(0x007ff080, 1, 'none', (R, t, stage) => {
    const m = R.m, E = R.sp;
    t = u32(t); stage = u32(stage);
    save(R, E, 'ebx', 'esi');
    if (m.u8(u32(stage + 8)) !== 0) return;
    const r = regs(R, { ebx: t, esi: stage, edi: 0 }), c = caller(R, u32(E - 0xc), r);
    save(R, u32(E - 8), 'edi');
    for (let i = 0; i16(i) < i16(c.X(stage, 0x80)); r.edi = ++i) {
      const row = c.X(stage, 0x84, i);
      if (m.u8(u32(row + 6)) !== 0) continue;
      const its = m.u32(u32(m.u32(row) + 0x90));
      if (its !== 0 && m.i16(u32(its + 0x60)) > m.i16(u32(t + 0x60))) continue;
      h('f0df');
      c.A(0x0074eca0, m.u32(row), t, NONE);
      return;
    }
  });
  // 00815360 (thiscall on a record of two parts): its vtables set back;
  // 00815340 (thiscall; flags; ret 4): the scalar deleting destructor
  def(0x00815360, 0, 'none', (R, t) => { R.m.w32(u32(t + 0xc), 0x00ab534c); R.m.w32(u32(t), 0x00ab534c); });
  def(0x00815340, 1, 'u32', (R, t, flags) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x00815360, t);
    if ((flags & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });
  // 007ff1d0 (thiscall on a knock-out's record; which; ret 4)
  def(0x007ff1d0, 1, 'u32', (R, t, k) => (i8(k) >= 0 && i8(k) <= 2 ? R.m.u32(u32(t + 0x50 + 4 * i8(k))) : 0));   // untested
  // 0042a440 (a list of bytes with a count of one byte; a byte, its place; ret
  // 8): put in at the place, the later ones moved up
  def(0x0042a440, 2, 'none', (R, t, v, place) => {                           // untested
    const m = R.m, E = R.sp, k = i8(place);
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t }));
    m.w32(u32(t + 4), c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(i8(m.u8(u32(t + 8)) + 1))));
    const n = m.i8(u32(t + 8)), p = m.u32(u32(t + 4));
    if (n > k) save(R, u32(E - 8), 'edi');
    for (let i = n; i > k; i--) m.w8(u32(p + i), m.u8(u32(p + i - 1)));
    m.w8(u32(p + k), v);
    m.w8(u32(t + 8), n + 1);
  });
  // 007a65c0 (thiscall on a club's plan): is it below its aim
  def(0x007a65c0, 0, 'u8', (R, t) => {                                       // untested
    const m = R.m, k = m.u8(u32(t + 0x2d));
    return k === 0 || k === 1 ? 0 : m.i16(u32(t + 0x4c)) < m.i16(u32(t + 0x44)) ? 1 : 0;
  });
  // 0065cd00 (thiscall on the players' notes; a man, his club, a word, a
  // byte; ret 0x10): noted; he may take to his manager
  def(0x0065cd00, 4, 'none', (R, t, who, club, w, a) => {                    // untested
    const m = R.m, E = R.sp, S = u32(E - 0x4c), F = framed(m, S), done = seh(R, E, 0x00a69f58), M0 = F.at(0xc);
    t = u32(t); who = u32(who); club = u32(club);
    try {
      save(R, u32(E - 0x40), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: t }), c = caller(R, S, r);
      c.A(0x00654280, M0);
      m.w16(F.at(0x14), m.u16(0x00d54f9c)); m.w16(F.at(0x16), m.u16(0x00d54f9e)); F.b(0x18, m.u8(0x00d54fa0));
      r.esi = who; r.edi = club;
      F.w(0x38, a & 0xff); F.w(0x48, 0); F.b(0x1c, 0x21); F.w(0x20, club); F.w(0x34, w & 0xffff);
      c.A(0x00657b40, t, who, M0);
      const land = () => m.u32(u32(club + 0x1c));
      if (c.A(0x0074d2e0, club) === 0 || land() === 0) return;
      const x = r.ebx = c.A(RAND, RNG, u32(0x15 - i8(c.x(who, 0x16c))));
      if (i32(x) >= i32(c.A(RAND, RNG, 0xa))) return;
      h('cdc6');
      r.ebx = m.u32(who);
      c.X(who, 0x1b4, c.under([0x32, 0], () => c.A(0x0074d2e0, club)), 0x32, 0);
      const z = c.A(0x007531b0, land(), 1, who);
      if (z !== 0) m.w8(u32(z + 2), 0x64); else c.A(0x007526c0, land(), 1, 0x32, 3, who);
    } finally { done(); }
  });
  // 0072aa00 (thiscall on three names; the file; ret 4): written
  def(0x0072aa00, 1, 'u32', (R, t, f) => {                                   // untested
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: u32(f) }));
    return [0, 4, 8].every(o => c.a(0x009ad430, u32(t + o), f) !== 0) ? 1 : 0;
  });
  // 007387f0 (thiscall on the clubs; a competition, the file; ret 8): what
  // names it written
  def(0x007387f0, 2, 'u8', (R, g, x, f) => {                                 // untested
    const m = R.m, E = R.sp, b = o => m.u8(u32(x + o));
    g = u32(g); x = u32(x); f = u32(f);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: x, ebx: g, edi: f }));
    if (c.a(0x00974410, f, x !== 0 ? m.u32(u32(x + 8)) : NONE) === 0) return 0;
    if (x === 0) return 1;
    if (c.a(0x00974400, f, b(0x4a)) === 0 || c.a(0x00974400, f, m.u8(u32(g + 0xac))) === 0) return 0;
    if (m.u8(u32(g + 0xac)) === 0) return 1;
    if (c.a(0x00974440, f, m.u32(u32(x + 4))) === 0) return 0;
    if (b(0x4a) !== 0xf) return 1;
    return c.a(0x00974400, f, b(0x4b)) !== 0 && c.a(0x00738360, CLUBS, m.u32(u32(x + 0x38)), f) !== 0 && c.a(0x0072aa00, u32(x + 0x3c), f) !== 0 ? 1 : 0;
  });
  // 005549b0 (a news message; the file; ret 4): what is theirs written
  def(0x005549b0, 1, 'u8', (R, t, f) => {                                    // untested
    const m = R.m, E = R.sp;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f }));
    if (c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 0x20)), f, 0) === 0 || c.a(0x007388a0, CLUBS, m.u32(u32(t + 0x24)), f, 0, 0) === 0) return 0;
    return [0x28, 0x29, 0x2a].every(o => c.a(0x00974400, f, m.u8(u32(t + o))) !== 0) ? 1 : 0;
  });
  // 005546d0 (thiscall on such a message; a player, a club, a sum; ret 0xc):
  // filled in, with what kind he is
  def(0x005546d0, 3, 'none', (R, t, p, club, sum) => {                       // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(u32(t + 0x20), p); m.w32(u32(t + 0x24), club); m.w32(u32(t + 0x28), sum);
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    m.w8(u32(t + 0x2c), c.A(0x00722520, null, c.X(p, 0x9c)));
  });
  // 006bfb40 (thiscall on a message; a player, a club, a sum; ret 0xc): made
  def(0x006bfb40, 3, 'u32', (R, t, p, club, sum) => {                        // untested
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a6ca78);
    t = u32(t);
    try {
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 0x10), t);
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      c.A(0x0074b770, t);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00bf9f24); m.w32(u32(t + 4), 0x00bf9f18);
      c.A(0x005546d0, t, p, club, sum);
    } finally { done(); }
    return t;
  });
  // 00648d60 (thiscall on a message): a new one, empty
  def(0x00648d60, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    for (const o of [0x20, 0x28, 0x24]) m.w32(u32(t + o), 0);
    m.w32(t, 0x00bf9b6c); m.w32(u32(t + 4), 0x00bf9b5c);
    return t;
  });
  // 00585db0 (thiscall on such a message; an agreement, a second, a flag; ret
  // 0xc)
  def(0x00585db0, 3, 'none', (R, t, a, second, flag) => {                    // untested
    const m = R.m, E = R.sp, ONE = u32(E + 4), TWO = u32(E - 4), d = (o, v) => m.w32(u32(t + o), v);
    t = u32(t); a = u32(a); second = u32(second); flag = u32(flag);
    save(R, u32(E - 4), 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t, edi: a }));
    d(0x20, m.u32(u32(a + 4))); d(0x24, m.u32(u32(a + 8)));
    d(0x2c, c.X(a, 0x30, 0, 0));
    d(0x28, c.A(0x00719ff0, a));
    m.w8(u32(t + 0x30), 0);
    m.w32(ONE, 0); m.w32(TWO, 0);
    const him = () => c.A(0x007220f0, m.u32(u32(t + 0x20)));
    if (him() !== 0 && c.x(him(), 0x50, ONE, TWO) !== 0) {
      m.w8(u32(t + 0x30), flag !== 0 ? 3 : c.A(0x0074d2e0, m.u32(u32(t + 0x24))) !== m.u32(ONE) ? 2 : 1);
    }
    d(0x34, second !== 0 ? c.X(second, 0x30, 0, 0) : NONE);
  });
  // the agreements of a man (vf 0xfc), by the table of them (+8, +0x10)
  function* dealsOf(m, c, t, man, keep) {
    const L = c.X(man, 0xfc);
    keep(L);
    if (L === 0) return;
    m.w32(u32(L + 0xc), m.u32(u32(L + 4)));
    for (;;) {
      const node = m.u32(u32(L + 0xc));
      if (node === 0) return;
      const x = m.u32(node);
      m.w32(u32(L + 0xc), m.u32(u32(node + 4)));
      if (x === 0) return;
      const id = m.i32(x);
      if (id < 0 || id >= m.i32(u32(t + 0x10))) continue;
      const e = c.X(u32(t + 8), 0x24, id);
      if (e !== 0) yield e;
    }
  }
  // 006c7690 (thiscall on the agreements; a man, two places; ret 0xc): the
  // best of his offers of kind 0x17 and the one after it (the clubs' standing,
  // or one of his own club)
  def(0x006c7690, 3, 'u32', (R, t, man, A, B) => {                           // untested
    const m = R.m, E = R.sp;
    t = u32(t); man = u32(man); A = u32(A); B = u32(B);
    save(R, u32(E - 4), 'ebx', 'ebp');
    m.w32(B, 0); m.w32(u32(E - 4), t); m.w32(A, 0);
    save(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebx: man, ebp: A }), c = caller(R, u32(E - 0x10), r);
    const keep = L => { m.w32(u32(E + 8), L); r.edi = L; if (L !== 0) { save(R, u32(E - 0x10), 'esi'); c.esp = u32(E - 0x14); } };
    for (const e of dealsOf(m, c, t, man, keep)) {
      r.esi = e;
      if (c.a(0x00719d10, e) !== 0 || m.u8(u32(e + 0x24)) !== 0x17) continue;
      const cur = m.u32(A);
      if (cur !== 0) {
        const a = m.i32(u32(cur + 0x14)), b = m.i32(u32(e + 0x14));
        if (a > b) { h('776a'); m.w32(B, e); continue; }
        if (a === b) {
          h('772e');
          if (c.X(man, 0x90) === 0) continue;
          if (m.u32(u32(m.u32(u32(e + 8)) + 0x1c)) !== m.u32(u32(c.X(man, 0x90) + 0x1c))) continue;
        }
      }
      h('775c');
      m.w32(B, m.u32(A)); m.w32(A, e);
    }
    return m.u32(A) !== 0 ? 1 : 0;
  });
  // 006cdfd0 (thiscall on the agreements; a man, his record; ret 8): his
  // others ended, their clubs told but the two of the record
  def(0x006cdfd0, 2, 'none', (R, t, man, q) => {                             // untested
    const m = R.m, E = R.sp, S = u32(E - 0x54), F = framed(m, S), done = seh(R, E, 0x00a6d178), M0 = F.at(0x10);
    t = u32(t); q = u32(q);
    try {
      save(R, u32(E - 0x44), 'ebp', 'edi');
      const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x4c), r);
      const keep = L => { m.w32(u32(E + 4), L); r.edi = 0; if (L !== 0) { save(R, u32(E - 0x4c), 'ebx', 'esi'); c.esp = S; r.ebx = q; } };
      for (const e of dealsOf(m, c, t, u32(man), keep)) {
        r.esi = e;
        if (c.a(0x007199a0, e) === 0) continue;
        const club = m.u32(u32(e + 8)), a = m.u32(u32(q + 0x18));
        if (a !== club && m.u32(u32(q + 0x1c)) !== club) {
          h('e06e');
          c.A(0x0074b770, M0);
          m.w32(M0, 0x00bf9b6c); m.w32(u32(M0 + 4), 0x00bf9b5c);
          for (const o of [0x20, 0x28, 0x24]) m.w32(u32(M0 + o), 0);
          F.w(0x50, 0);
          c.A(0x00585db0, M0, e, 0, a);
          c.A(0x0064fd50, c.A(PART, null, m.u8(0x00d0d30e)), M0, m.u32(u32(e + 8)), 0);
          F.w(0x50, NONE);
          m.w32(u32(M0 + 0xc), NODATE); m.w32(u32(M0 + 4), 0x00ab5e84); m.w32(M0, KEY0);
        }
        c.A(0x00719d40, e, 0x14);
        c.A(0x006cabb0, t, e, 0xa, 0);
      }
    } finally { done(); }
  });
  // 006d1a50 (thiscall on the agreements; one whose day has come; ret 4): the
  // man's best offer taken: he goes, the others are told
  def(0x006d1a50, 1, 'none', (R, t, rec) => {                                // untested
    const m = R.m, E = R.sp, S = u32(E - 0x78), F = framed(m, S), done = seh(R, E, 0x00a6d5c0), M0 = F.at(0x34), L = F.at(0x28);
    t = u32(t); rec = u32(rec);
    try {
      save(R, u32(E - 0x68), 'ebx', 'ebp', 'esi', 'edi');
      const man = m.u32(u32(rec + 4));
      const r = regs(R, { ebx: rec, ebp: man, esi: t, edi: 0 }), c = caller(R, S, r);
      F.w(0x1c, 0); F.w(0x18, 0);
      const shirts = c.A(PART, null, m.u8(0x00d0d317));
      F.w(0x14, shirts);
      c.esp = u32(S - 4);
      const market = c.A(PART, null, m.u8(0x00d0d310));
      F.w(0x20, market);
      c.esp = S;
      const his = () => c.A(0x006c47b0, t, m.u32(u32(rec + 4)));
      let q = his();
      if (q !== 0 && m.u8(u32(q + 0x14)) !== 0) {
        q = his();
        if ((m.u32(u32(q + 0x18)) | m.u32(u32(q + 0x1c))) !== 0) { h('1ad0'); c.A(0x006cdfd0, t, m.u32(u32(rec + 4)), q); return; }
      }
      const none = () => { h('1d92'); c.A(0x00719d40, rec, 0x14); c.A(0x006cabb0, t, rec, 1, 0); };
      if (c.a(0x006c7690, t, m.u32(u32(rec + 4)), F.at(0x1c), F.at(0x18)) === 0 || F.d(0x1c) === 0) return none();
      const a = r.edi = F.d(0x1c), him = () => c.A(0x007220f0, man);
      F.w(0x7c, 0); F.w(0x10, 0);
      if (him() === 0 || c.x(him(), 0x50, F.at(0x7c), F.at(0x10)) === 0) return none();
      h('1b56');
      c.A(0x006cdb60, t, a);
      const club = r.ebx = m.u32(u32(a + 8));
      c.A(0x006c47f0, t, man, club, c.under([a], () => c.A(0x00719ff0, a)), a);
      c.A(0x00648d60, M0);
      const second = r.ebx = F.d(0x18);
      F.w(0x74, 0);
      c.A(0x00585db0, M0, a, second, 0);
      c.A(0x006c1d20, t, a, M0, 0);
      const own = () => F.d(0x7c), other = () => F.d(0x10);
      // out of the club's shirts
      const out = who => {
        if (him() === 0) return;
        c.A(0x006a6e90, shirts, who(), c.under([u32(-10)], him), u32(-10));
        c.A(0x006a6a40, shirts, who(), him());
      };
      if (own() !== 0 && c.A(0x0074d2e0, m.u32(u32(a + 8))) === own()) {
        h('1bbd');
        out(other);
        c.X(other(), 0x30, man, 1, 0, 1, 1);
      } else {
        h('1c0a');
        out(own);
        c.X(own(), 0x30, man, 1, 0, 1, 1);
        r.ebx = m.u32(man);
        c.X(man, 0x1e4, c.A(0x00752ef0, other(), c.under([1], him), 1));
        r.ebx = second;
      }
      const x = c.A(0x00a40114, null, c.under([0, 0x00d15d18, 0x00d15dc0, 0], () => c.X(man, 0xdc)), 0, 0x00d15d18, 0x00d15dc0, 0);
      if (x !== 0) m.w8(u32(x + 0x3c), m.u8(u32(x + 0x3c)) & 0xfe);
      c.A(0x006a3270, market, a, c.A(0x00719ff0, a));
      c.A(0x00719d40, a, 0x14);
      c.A(0x006cabb0, t, a, 2, 0);
      r.edi = 0;
      if (second !== 0) { h('1cd2'); c.A(0x00719d40, second, 0x14); c.A(0x006cabb0, t, second, 2, 0); }
      q = c.A(0x006c47b0, t, man);
      F.w(0x24, q);
      if (q !== 0) c.A(0x006c96e0, u32(t + 0x490), F.at(0x24), 1, 1);
      m.w32(L, 0x00af2b94); m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0);
      F.b(0x74, 1);
      c.A(0x006c98a0, t, man, L);
      for (let i = r.ebp = 0; i < m.i16(u32(L + 8)); r.ebp = ++i) {
        const e = r.ebx = c.X(L, 0x24, i);
        if (c.a(0x00719d10, e) === 0) c.A(0x006d13f0, t, e, 0, 0, 0, 1);
      }
      const p = m.u32(u32(L + 4));
      m.w32(L, 0x00af2b94);
      if (p !== 0) c.A(FREE, null, p);
    } finally { done(); }
  });

  // ---- the prizes of the year: who is thought of -------------------------------------

  // 00402690 (thiscall on an entry for a prize; who, for what; ret 8): a new
  // one
  def(0x00402690, 2, 'u32', (R, t, who, prize) => {                          // untested
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a407a8);
    t = u32(t);
    try {
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 0x10), t);
      m.w32(u32(t + 0x28), m.u32(0x00ab5ee0)); m.w32(u32(t + 0x2c), m.u32(0x00ab5ee4));
      m.w32(u32(E - 4), 0);
      for (const o of [4, 8, 0xc]) m.w32(u32(t + o), 0);
      m.w8(u32(t + 0x10), 0); m.w8(u32(t + 0x11), 0);
      for (let o = 0x12; o < 0x24; o += 2) m.w16(u32(t + o), 0);
      m.w32(t, 0x00ab60bc);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x00401b60, t, who, prize);
    } finally { done(); }
    return t;
  });
  // 00409800 (thiscall on a list with a count of one byte): let go
  def(0x00409800, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const c = caller(R, u32(E - 8), regs(R, { ebx: 0, esi: t }));
    m.w32(t, 0x00ab6908);
    const p = m.u32(u32(t + 4));
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
    m.w32(t, 0x00ab6028);
  });
  // 00653c90 (cdecl, for qsort): two managers' records by the figure 3 of
  // their clubs in the league's table, then by +0xe4
  def(0x00653c90, 2, 'u32', (R, _, pa, pb) => {                              // untested
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const a = m.u32(u32(pa)), b = m.u32(u32(pb)), r = regs(R, { edi: a, ebx: b }), c = caller(R, u32(E - 0x10), r);
    m.w32(u32(E + 8), 0); m.w32(u32(E + 4), 0);
    const mark = q => {
      const his = () => c.X(m.u32(u32(q + 0x94)), 0x90);
      if (m.u32(u32(q + 0x94)) === 0 || his() === 0) return 0;
      const league = r.esi = m.u32(u32(his() + 0x30));
      if (league === 0 || c.x(league, 0x1c, 1) === 0) return 0;
      const club = his(), table = r.esi = c.X(league, 0x110, club);
      if (table === 0) return 0;
      const row = c.A(0x007c3e50, table, c.under([0], his), 0);
      return row === 0 ? 0 : Math.fround(C(R, u32(c.esp - 0xc), r, 0x007bd1c0, table, row, 3));
    };
    const x = mark(a); wf32(m, u32(E + 8), x);
    const y = mark(b); wf32(m, u32(E + 4), y);
    if (x !== y) return u32(ftolAt(R, u32(E + 4), m.u32(E), y - x));
    return u32(m.u32(u32(b + 0xe4)) - m.u32(u32(a + 0xe4)));
  });
  const wf32 = (m, a, x) => { const v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, x, true); m.w32(a, v.getUint32(0, true)); };
  // 00653df0 (cdecl, for qsort): the same by +0xd0
  def(0x00653df0, 2, 'u32', (R, _, a, b) => u32(R.m.u32(u32(R.m.u32(u32(b)) + 0xd0)) - R.m.u32(u32(R.m.u32(u32(a)) + 0xd0))));   // untested
  // 0040a030 (thiscall, its own not read; a list, a prize, how, how many; ret
  // 0x10): the managers of the prize's clubs two weeks in their place, the
  // best of them put in the list
  def(0x0040a030, 4, 'u32', (R, _, out, prize, how, most) => {               // untested
    const m = R.m, E = R.sp, S = u32(E - 0x2c), L = u32(S + 0x10), done = seh(R, E, 0x00a41628), d = a => m.u32(u32(a));
    out = u32(out); prize = u32(prize);
    try {
      save(R, u32(E - 0x1c), 'ebp', 'esi');
      if (prize === 0) return 0xff;
      save(R, u32(E - 0x24), 'ebx', 'edi');
      const r = regs(R, { ebp: prize, esi: 0 }), c = caller(R, S, r), n = () => m.i16(u32(L + 8));
      m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0); m.w32(L, 0x00ab6934); m.w16(u32(L + 0xc), 0);
      m.w32(u32(E - 4), 0);
      const look = club => {
        const x = r.esi = c.A(0x0074f5b0, club, 1);
        if (x === 0) return;
        const him = r.edi = c.A(0x00722010, vb(m, x, 4));
        if (him === 0) return;
        if (i32(c.A(0x00975770, DATE, c.X(vb(m, him, 4), 0xa0))) < 0xe) return;
        const boss = () => c.A(0x00722090, vb(m, x, 4));
        if (c.x(vb(m, x, 4), 0x140) !== 0 && boss() !== 0 && c.a(0x00401a60, boss()) !== 0) return;
        const z = r.esi = c.A(0x00654f30, him);
        if (z === 0) return;
        if (d(z + 0x94) === 0) m.w32(u32(z + 0x94), c.A(SAME, vb(m, him, 4)));
        c.A(0x005cdab0, L, z);
      };
      const sort = by => { if (d(L + 4) !== 0 && n() >= 2) c.A(QSORT, null, d(L + 4), n(), 4, by); };
      const sorted = () => { const k = how & 0xff; if (k === 1) sort(0x00653c90); else if (k === 2) sort(0x00653df0); };
      const comp = d(prize + 0x38), land = d(prize + 0x34);
      const every = f => { for (let i = r.ebx = 0; i < m.i32(u32(d(d(0x00d54f2c)) + 8)); r.ebx = ++i) { const x = r.esi = c.A(0x00732240, CLUBS, i); if (x !== 0 && f(x)) look(x); } };
      if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) {
        h('a0a4');
        r.ebx = comp;
        for (let i = r.ebp = 0; ; r.ebp = ++i) {
          const all = c.X(comp, 0x114) !== 0 ? m.i16(u32(c.X(comp, 0x114) + 0x20)) : 0;
          if (i >= all) break;
          const club = d(c.X(u32(c.X(comp, 0x114) + 0x18), 0x24, i));
          if (club !== 0) look(club);
        }
        sorted();
      } else if (comp === 0 && land !== 0) {
        h('a24a');
        every(x => { r.edi = land; return c.A(0x0074d2f0, x) === land; });
        sorted();
      } else if (c.a(0x0074be30, prize) !== 0 && d(prize + 0x30) !== 0) {
        h('a3da');
        every(x => c.A(0x0074d2f0, x) !== 0 && d(x + 0x30) !== 0 && d(d(x + 0x30) + 0x48) === d(prize + 0x30) && d(x + 0x20) === 0);
        sort(0x00653c90);
      }
      r.edi = out;
      c.X(out, 0x18, 1, 1);
      r.ebx = i8(most);
      for (let i = r.esi = 0; i < i8(most) && i < n(); r.esi = ++i) {
        if (c.X(L, 0x24, i) !== 0) c.X(out, 4, d(c.X(L, 0x24, i) + 0x94));
      }
      const p = d(L + 4), k = m.u8(u32(out + 8));
      m.w32(L, 0x00ab6934);
      if (p !== 0) { c.A(FREE, null, p); m.w32(u32(L + 4), 0); }
      m.w16(u32(L + 8), 0); m.w16(u32(L + 0xc), 0); m.w32(L, 0x00ab6054);
      return lo(r.eax, k);
    } finally { done(); }
  });
  // 0040c100 (a prize's vf 0x20; a list; ret 4): those thought of put in the
  // list: how many (less than 0: entries made here), -1 for nobody
  def(0x0040c100, 1, 'u32', (R, t, out) => {                                 // untested
    const m = R.m, E = R.sp, S = u32(E - 0x74), F = framed(m, S), done = seh(R, E, 0x00a4183b), L1 = F.at(0x14), L2 = F.at(0x20), Q = F.at(0x30);
    t = u32(t); out = u32(out);
    try {
      save(R, u32(E - 0x64), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: t, ebp: 0, edi: NONE }), c = caller(R, S, r), d = a => m.u32(u32(a)), prize = d(t + 4);
      for (const o of [0x30, 0x34, 0x3c, 0x40, 0x44, 0x48, 0x4c, 0x50, 0x54, 0x58]) F.w(o, NONE);
      F.b(0x38, 0xff); F.b(0x5c, 0); F.w(0x60, 0); F.b(0x64, 3); F.b(0x65, 2);
      const book = r.esi = c.A(PART, null, m.u8(0x00d0d325));
      F.w(0x14, 0x00ab5ef4); F.w(0x18, 0); m.w16(F.at(0x1c), 0);
      F.w(0x70, 0);
      const drop = () => { const p = F.d(0x18); F.w(0x14, 0x00ab5ef4); if (p !== 0) c.A(FREE, null, p); };
      const kind = m.u8(u32(prize + 0x4b)), comp = d(prize + 0x38);
      let from;
      if (kind === 3) from = u32(book + 0x2c);
      else if (kind === 5) from = u32(book + 0x18);
      else if (kind === 4) from = m.u16(u32(t + 0x28)) !== 0 ? u32(t + 0x20) : u32(book + (comp !== 0 ? 0x2c : 0x18));
      else if (kind === 6) {
        from = u32(book + 0x18);
        if (c.a(0x00976160, DATE) !== 0xb) from = u32(book + 0x2c);
        else if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0 && c.a(0x007b6e70, comp, 0) === 3) from = u32(book + 0x2c);
      } else { drop(); return lo16(r.eax, 0xffff); }
      h('c22d:' + kind);
      r.ebp = from;
      c.A(0x00402b80, Q, prize);
      let v;
      if ([3, 0x17].includes(m.u8(u32(prize + 0x4a)))) {
        h('c24e');
        F.w(0x24, 0); F.b(0x28, 0); F.w(0x20, 0x00ab6908); F.b(0x2c, 0);
        F.b(0x70, 1);
        const n = i8(c.A(0x0040a030, from, L2, prize, 2, 3));
        r.edi = u32(n);
        const none = () => { h('c34d'); c.A(0x00409800, L2); drop(); return lo16(r.eax, 0xffff); };
        if (m.i8(F.at(0x28)) <= 0) return none();
        r.ebp = out;
        F.b(0x10, 0);
        for (let i = 0; i < n; F.b(0x10, ++i)) {
          const o = r.esi = c.A(NEW, null, 0x30);
          F.w(0x78, o);
          F.b(0x70, 2);
          const e = o !== 0 ? c.A(0x00402690, o, c.under([0], () => c.X(L2, 0x24, F.d(0x10))), 0) : 0;
          F.b(0x70, 1);
          if (e === 0 || d(e + 4) === 0) return none();
          c.X(out, 4, e);
        }
        v = -m.i16(u32(out + 8));
        const p = F.d(0x24);
        F.w(0x20, 0x00ab6908);
        if (p !== 0) { c.A(FREE, null, p); F.w(0x24, 0); }
        F.b(0x28, 0); F.b(0x2c, 0); F.w(0x20, 0x00ab6028);
      } else {
        h('c388');
        const q = [];
        for (let o = 0; o < 0x38; o += 4) q.push(F.d(0x30 + o));
        c.A(0x0040a5f0, from, L1, 0xa, prize, ...q);
        const votes = d(t + 0x34);
        r.ebx = votes;
        if (votes !== 0) c.A(0x00401560, votes);
        r.esi = out;
        c.X(out, 0x18, 1, 1);
        for (let i = r.edi = 0; i < m.i16(F.at(0x1c)); r.edi = ++i) c.X(out, 4, d(c.X(L1, 0x1c, i)));
        v = m.i16(u32(out + 8));
      }
      drop();
      return lo16(r.eax, v & 0xffff);
    } finally { done(); }
  });

  // 008b1b70 (as `stages`, on a competition of 46 to 50 clubs, its size by
  // +0x11c): 0 the first round, 1 the groups, 2 the last matches, else 0
  def(0x008b1b70, 2, 'u32', (R, t, stage) => {                               // untested
    const m = R.m, E = R.sp, S = u32(E - 0x1cc), F = framed(m, S), done = seh(R, E, 0x00a85f5c), st = 0x1c8;
    t = u32(t); stage = u8(stage);
    try {
      save(R, u32(E - 0x1bc), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t, edi: 0 }), c = caller(R, S, r), kind = m.u8(u32(t + 0x11c)), high = kind === 2 || kind === 3;
      const made = (size, slot, k, ctor) => {
        const p = c.A(NEW, null, size);
        F.w(slot, p); F.w(st, k);
        const x = r.esi = p !== 0 ? c.A(ctor, p) : 0;
        F.w(st, NONE);
        return x;
      };
      // a knock-out round: its rule at D
      const cup = (slot, k0, n, k1, D, name, day, slots) => {
        const s = made(0x48, slot, k0, 0x00817520), k = making(m, c, F.at(D));
        r.ebx = NONE;
        m.w32(u32(s + 4), 0); m.w16(u32(s + 8), n);
        k.begin(0x7d0, t, s);
        F.w(st, k1);
        start(k, 0, 0);
        k.w(0x2e, 0xf); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 2); k.legs(0xff, 0xfe);
        k.money(0, 0, 0);
        k.b(0x64, 1); k.name(name);
        k.day(0x4b0, ...day, 6);
        c.A(0x00811ef0, F.at(D), name);
        k.size(n, n >> 1, n);
        k.slots(...slots);
        k.done();
        return [s, k];
      };
      if (stage === 0) {
        h('1b9d:' + kind);
        const [s, k] = cup(0x14, 0, kind === 0 ? 0x32 : i8(kind) < 3 ? 0x30 : 0x2e, 1, 0x74, 6, [0x19, 1, 0x7d0], high ? [[0, 0, 3], [4, ...NO2]] : [[0, 0, 4], [5, ...NO2]]);
        F.w(0x64, KEY); F.w(0x68, 7); F.w(0x6c, NONE);
        F.b(st, 2);
        c.A(0x008152d0, s, 6, 0, F.at(0x64));
        k.end(F.at(st));
        return s;
      }
      if (stage === 1) {
        h('1d81:' + kind);
        const teams = kind === 0 ? 5 : kind === 1 || kind === 3 ? 6 : 4;
        F.b(0x13, 2 * teams - 2);
        [0x3c, 0x4c, 0x2c, 0x44, 0x34, 0x24, 0x5c, 0x1c, 0x54].forEach((o, i) => F.row(o, ...imms(0x008b1da9 + 0x1e * i, 5, 6)));
        const set = made(0x24, 0x14, 3, 0x0081eac0);
        F.w(0x18, set);
        m.w8(u32(set + 8), kind === 0 ? 5 : kind === 1 || kind === 3 ? 4 : 6); m.w8(u32(set + 9), 1);
        c.A(0x007f1660, set, 7);
        m.w8(u32(set + 0xa), 0);
        F.b(0x14, 0);
        for (let i = 0; i < m.i8(u32(set + 8)); F.b(0x14, ++i)) {
          const s = made(0x84, 0x70, 4, 0x007ed870), Y = F.at(0x194);
          c.A(0x007ecb70, Y, 0x7d0, t, s);
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2);
          F.w(st, 5);
          m.w8(u32(s + 0xb), teams);
          const on = r.edi = u32(s + 0x1c);
          for (const v of [0, 1]) c.X(on, 4, v);
          m.w16(u32(s + 0xc), 4);
          table(m, s, high ? 0 : 1, high ? 1 : 0);
          c.A(0x007e1e20, s, ...(kind === 2 ? [0x44, 0x34, 0x24] : kind === 3 ? [0x5c, 0x1c, 0x54] : [0x3c, 0x4c, 0x2c]).map(F.at));
          if (high) { keyed(F, c, st, 6, s, 0x64, 0x14, 2); F.b(st, 5); F.w(0x64, KEY0); } else c.A(0x007e4e50, s, 5, 0x0013db89);
          for (let k = 0; k < 0xa; k++) {
            if (m.u8(F.at(0x13)) === 6 && k < 8 && (k & 1) !== 0) continue;
            r.edi = k;
            c.A(0x007e8d10, Y, 7, k, NONE);
          }
          c.A(0x00818f50, set, F.d(0x14), s);
          r.esi = set;
          F.w(st, NONE);
          m.w32(u32(Y + 0x20), NODATE); m.w32(u32(Y + 0x18), NODATE);
          c.A(0x007ec810, u32(Y + 8));
        }
        return set;
      }
      if (stage !== 2) return 0;
      h('213a:' + kind);
      const [s, k] = cup(0x70, 7, kind === 2 ? 6 : kind === 3 ? 4 : 0, 8, 0x104, 0x14, [1, 5, 0x7d1], [[0, ...NO2], [1, ...NO2]]);
      for (const [i, v] of [[0, 5], [1, 6]]) c.A(0x00816350, s, 0x14, i, c.under([0, 1, v], () => c.X(t, 8)), 0, 1, v);
      c.A(0x00815430, s, 0x14, 0, 0x0013db89, 1);
      k.end(F.at(st));
      return s;
    } finally { done(); }
  });
  // 008b0ee0 (the same): 0 two groups of five, 1 one stage of six, 2 the last
  // match, else 0
  def(0x008b0ee0, 2, 'u32', (R, t, stage) => {                               // untested
    const m = R.m, E = R.sp, S = u32(E - 0x108), F = framed(m, S), done = seh(R, E, 0x00a85e8f), st = 0x104, Y = F.at(0x40);
    t = u32(t); stage = u8(stage);
    try {
      save(R, u32(E - 0xf8), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r);
      F.w(0x3c, t);
      const made = (size, slot, k, ctor) => {
        const p = c.A(NEW, null, size);
        F.w(slot, p); F.w(st, k);
        const x = p !== 0 ? c.A(ctor, p) : 0;
        F.w(st, NONE);
        return x;
      };
      // a round of all against all: its days in Y
      const round = (k0, k1, name, how, teams) => {
        const s = r.esi = made(0x84, 0x2c, k0, 0x007ed870);
        c.A(0x007ecb70, Y, 0x7d0, t, s);
        F.w(st, k1);
        if (name !== 0) c.A(0x007f1660, s, name); else m.w32(u32(s + 4), 0);
        m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), how); m.w8(u32(s + 0xb), teams);
        const on = r.edi = u32(s + 0x1c);
        for (const v of [0, 1, 3]) c.X(on, 4, v);
        m.w16(u32(s + 0xc), 4);
        return s;
      };
      const over = () => { F.w(st, NONE); m.w32(u32(Y + 0x20), NODATE); m.w32(u32(Y + 0x18), NODATE); c.A(0x007ec810, u32(Y + 8)); };
      if (stage === 0) {
        h('0f16');
        F.row(0x1c, 0, 0, ...imms(0x008b0f24, 5, 3)); F.row(0x14, 0, 0, ...imms(0x008b0f3b, 5, 3)); F.row(0x24, ...imms(0x008b0f4a, 5, 5));
        const set = r.ebp = made(0x24, 0x10, 0, 0x0081eac0);
        m.w8(u32(set + 8), 2); m.w8(u32(set + 9), 0);
        c.A(0x007f1660, set, 0x49);
        m.w8(u32(set + 0xa), 0);
        F.b(0x10, 0);
        for (let i = 0; i < m.i8(u32(set + 8)); F.b(0x10, ++i)) {
          const s = round(1, 2, 0, 1, 5);
          table(m, s, 2, 0);
          c.A(0x007e1e20, s, F.at(0x1c), F.at(0x14), F.at(0x24));
          r.edi = NONE;
          keyed(F, c, st, 3, s, 0x30, 0x14, 5);
          F.b(st, 2); F.w(0x30, KEY0);
          for (let k = 0; k < 5; k++) {
            c.esp = u32(S - 0x14 * (k % 4));
            c.A(0x007ecc60, null, Y, 0x49, 2 * k, 2 * k + 1, NONE);
          }
          c.esp = S;
          c.A(0x00818f50, set, F.d(0x10), s);
          over();
        }
        return set;
      }
      if (stage === 1) {
        h('1157');
        r.ebp = NONE;
        const s = round(4, 5, 0x14, 2, 6);
        table(m, s, 1, 0);
        keyed(F, c, st, 6, s, 0x30, 0x15, 5);
        F.b(st, 5);
        for (let i = 0; i < 0xa; i++) { r.ebx = i; r.edi = 0xa - i; c.A(0x007e8d10, Y, 0x14, i, NONE); }
        over();
        return s;
      }
      if (stage !== 2) return 0;
      h('1275');
      const s = r.esi = made(0x48, 0x2c, 7, 0x00817520), D = F.at(0x6c), k = making(m, c, D);
      m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 2);
      r.ebp = 2;
      k.begin(0x7d0, t, s);
      F.w(st, 8);
      start(k, 0, 0);
      k.w(0x2e, 0xf); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 2); k.legs(0xff, 0xfe);
      k.money(0, 0, 0);
      k.b(0x64, 1); k.name(0x15);
      k.day(0x4b0, 0x17, 0xa, 0x7d1, 5);
      c.A(0x00811ef0, D, 0x15);
      k.size(2, 1, 2);
      k.slots([0, ...NO2], [1, ...NO2]);
      c.A(0x008121e0, D, 0, 3, NONE, NONE); c.A(0x008121e0, D, 1, 5, NONE, NONE);
      k.done();
      c.A(0x00815430, s, 0x15, 0, 0x0013db89, 1);
      k.end(F.at(st));
      return s;
    } finally { done(); }
  });

  // 008af5a0 (as 008b1b70; +0x11c says how many the groups leave out): 0 ten
  // groups, 1 the two groups after, 2 and 3 the last matches, else 0
  // 008b0970 (the same): 0 nine groups, 1 the round after, 2 the last
  // matches, else 0
  function parts(addr, handler, down, f) {
    def(addr, 2, 'u32', (R, t, stage) => {                                   // untested
      const m = R.m, E = R.sp, S = u32(E - down), F = framed(m, S), done = seh(R, E, handler), st = down - 4;
      t = u32(t);
      try {
        save(R, u32(E - down + 0x10), 'ebx', 'ebp', 'esi', 'edi');
        const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r);
        const made = (size, k, ctor) => {
          const p = c.A(NEW, null, size);
          F.w(0x10, p); F.w(st, k);
          const x = r.esi = p !== 0 ? c.A(ctor, p) : 0;
          F.w(st, NONE);
          return x;
        };
        const fields = (s, kind, places) => { m.w16(u32(s + 0xc), 4); table(m, s, kind, places); };
        // groups by one rule each: n of them under a name, how the set goes on
        const groups = (k0, n, name, how, Y, vf, teams, rest) => {
          const set = made(0x24, k0, 0x0081eac0);
          F.w(0x14, set);
          m.w8(u32(set + 8), n); m.w8(u32(set + 9), 1);
          c.A(0x007f1660, set, name);
          m.w8(u32(set + 0xa), how);
          F.b(0x18, 0);
          for (let i = 0; i < m.i8(u32(set + 8)); F.b(0x18, ++i)) {
            const s = made(0x84, k0 + 1, 0x007ed870);
            c.A(0x007ecb70, F.at(Y), 0x7d0, t, s);
            m.w32(u32(s + 4), 0); m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2); m.w8(u32(s + 0xb), teams(i));
            const on = r.edi = u32(s + 0x1c);
            F.w(st, k0 + 2);
            for (const v of vf) c.X(on, 4, v);
            const days = rest(s);
            for (let j = 0; j < days; j++) {
              r.edi = j; F.w(0x10, days - j);
              c.A(0x007e8d10, F.at(Y), name, j, NONE);
            }
            r.edi = days; F.w(0x10, 0);
            r.esi = set;
            c.A(0x00818f50, set, F.d(0x18), s);
            F.w(st, NONE);
            m.w32(F.at(Y + 0x20), NODATE); m.w32(F.at(Y + 0x18), NODATE);
            c.A(0x007ec810, F.at(Y + 8));
          }
          return set;
        };
        // a knock-out round of n under a name: its rule at D, up to its days
        const cup = (k0, D, name, n, w2e, more) => {
          const s = made(0x48, k0, 0x00817520), k = making(m, c, F.at(D));
          r.edi = NONE;
          m.w32(u32(s + 4), 0); m.w16(u32(s + 8), n);
          k.begin(0x7d0, t, s);
          F.w(st, k0 + 1);
          start(k, 0, 0);
          k.w(0x2e, w2e); k.w(0x30, 0); k.b(0x33, 0); k.b(0x34, 2); k.legs(0xff, 0xfe);
          k.money(0, 0, 0);
          k.b(0x64, 1); if (more) k.b(0x32, 1);
          k.name(name);
          k.day(0x4b0, 1, 5, 0x7d1, 6);
          c.A(0x00811ef0, F.at(D), name);
          k.size(n, n >> 1, n);
          return [s, k];
        };
        // a side of it: the competition's number (its vf 8), a part, a place
        const side = (s, name, i, part, place) => c.A(0x00816350, s, name, i, c.under([0, part, place], () => c.X(t, 8)), 0, part, place);
        return f({ m, c, r, F, S, t, st, n: m.i8(u32(t + 0x11c)), made, fields, groups, cup, side }, u8(stage));
      } finally { done(); }
    });
  }
  const NAME = 0x0013db89;
  parts(0x008af5a0, 0x00a85cbc, 0x1b0, ({ m, c, F, t, st, n, fields, groups, cup, side }, stage) => {
    if (stage === 0) {
      h('f5cf');
      F.row(0x24, 0, ...imms(0x008af5d9, 5, 3)); F.row(0x1c, 0, ...imms(0x008af5ec, 5, 3)); F.row(0x2c, ...imms(0x008af5fb, 5, 4));
      return groups(0, 0xa, 6, 0xa, 0x58, [0, 1], i => (i < 0xa - n ? 4 : 3), s => {
        fields(s, 1, 0);
        c.A(0x007e1e20, s, F.at(0x24), F.at(0x1c), F.at(0x2c));
        keyed(F, c, st, 3, s, 0x34, 7, 5);
        F.b(st, 2); F.w(0x34, KEY0);
        return 6;
      });
    }
    if (stage === 1) {
      h('f7e6' + (n === 0 ? ':0' : ''));
      for (const [o, a] of [[0x48, 0x008af7f8], [0x50, 0x008af80e], [0x40, 0x008af824]]) F.row(o, 0, 0, 1, ...imms(a, 5, 2));
      F.row(0x2c, 0, 1, ...imms(0x008af836, 5, 3)); F.row(0x1c, 0, 1, ...imms(0x008af84d, 5, 3)); F.row(0x24, 0, ...imms(0x008af860, 5, 4));
      return groups(4, 2, 7, 0xa, 0x58, [0, 1], () => 5, s => {
        fields(s, n === 0 ? 2 : 1, 1);
        c.A(0x007e1e20, s, ...(n === 0 ? [0x48, 0x50, 0x40] : [0x2c, 0x1c, 0x24]).map(F.at));
        c.A(0x007e4e50, s, 5, NAME);
        keyed(F, c, st, 7, s, 0x34, 8, 2);
        F.b(st, 6); F.w(0x34, KEY0);
        return 0xa;
      });
    }
    if (stage !== 2 && stage !== 3) return 0;
    const last = stage === 3, name = last ? 0x15 : 8;
    h(last ? 'fc95' : 'fa70' + (n === 1 ? ':1' : ''));
    const [s, k] = cup(last ? 0xc : 8, last ? 0x114 : 0x84, name, 2, 0xf, !last);
    k.slots([1, ...NO2], [2, ...NO2]); k.done();
    if (last) {
      side(s, name, 1, 1, 6); side(s, name, 0, 1, 5);
      c.A(0x00815430, s, name, 0, NAME, 1);
    } else {
      if (n === 1) { side(s, name, 0, 1, 5); c.A(0x00815430, s, name, 0, NAME, 1); } else side(s, name, 1, 1, 6);
      F.w(0x34, KEY); F.w(0x38, 0x15); F.w(0x3c, NONE);
      F.b(st, n === 1 ? 0xa : 0xb);
      c.A(0x008152d0, s, name, n === 1 ? 1 : 0, F.at(0x34));
    }
    k.end(F.at(st));
    return s;
  });
  parts(0x008b0970, 0x00a85e16, 0x100, ({ m, c, r, F, t, st, n, made, fields, groups, cup, side }, stage) => {
    if (stage === 0) {
      h('099f');
      F.row(0x2c, 0, ...imms(0x008b09a9, 5, 5)); F.row(0x24, 0, ...imms(0x008b09c6, 5, 5)); F.row(0x1c, 0, ...imms(0x008b09e3, 5, 5));
      const set = groups(0, 9, 0x49, 3, 0xc8, [3, 0, 1], i => (i < i8(7 - n) ? 6 : 5), s => {
        fields(s, 1, 0);
        c.A(0x007e1e20, s, F.at(0x2c), F.at(0x24), F.at(0x1c));
        c.A(0x007e4e50, s, 5, NAME);
        return 0xa;
      });
      m.w8(u32(set + 0x18), 1);
      c.A(0x0081af70, set, 1, 1, 4);
      return set;
    }
    if (stage === 1) {
      h('0bcd');
      const s = made(0x84, 3, 0x007ed870);
      c.A(0x007f1660, s, 0x3f);
      const on = r.edi = u32(s + 0x1c);
      m.w16(u32(s + 8), 0); m.w8(u32(s + 0xa), 2); m.w8(u32(s + 0xe), 6); m.w8(u32(s + 0xb), 9);
      for (const v of [0, 1]) c.X(on, 4, v);
      r.edi = NONE;
      table(m, s, n === 0 ? 1 : 0, n < 2 ? 8 : 6);
      m.w8(u32(s + 0x28), 0); m.w8(u32(s + 0x47), 2); m.w16(u32(s + 0xc), 0x204);
      F.w(0x2c, KEY); F.w(0x30, 0x15); F.w(0x34, NONE);
      F.w(st, 4);
      c.A(0x007e4c60, s, 2, F.at(0x2c));
      F.w(st, NONE);
      for (const k of [2, 5]) c.A(0x007e4d10, s, k, c.under([0, 0, k], () => c.X(t, 8)), 0, 0, k);
      c.A(0x007e4e50, s, 5, NAME);
      return s;
    }
    if (stage !== 2) return 0;
    h('0cf5');
    const [s, k] = cup(5, 0x38, 0x15, n < 2 ? 8 : 6, 0x40f, false);
    k.slots([2, ...NO2], [3, ...NO2]); k.done();
    for (const place of [5, 6]) for (const part of [0, 1]) side(s, 0x15, place - 5, part, place);
    c.A(0x00815430, s, 0x15, 0, NAME, 1);
    k.end(F.at(st));
    return s;
  });

  // ---- the prizes given at a season's end --------------------------------------------

  // 005d3650 (thiscall, its own not read; a prize; ret 4): the prize of kind
  // 0xf of the same competition, or 0
  def(0x005d3650, 1, 'u32', (R, _, prize) => {                               // untested
    const m = R.m, E = R.sp, T = () => m.u32(0x00d54ed4);
    prize = u32(prize);
    if (prize === 0) return 0;
    save(R, E, 'edi', 'esi');
    const r = regs(R, { edi: prize, esi: 0 }), c = caller(R, u32(E - 8), r);
    for (let i = 0; i < m.i32(u32(m.u32(T()) + 8)); r.esi = ++i) {
      const x = i < m.i32(u32(T() + 0x14)) ? c.X(u32(T() + 0xc), 0x24, i) : c.X(m.u32(T()), 0x24, i);
      if (x !== 0 && m.u8(u32(x + 0x4b)) === 2 && m.u32(u32(x + 0x38)) === m.u32(u32(prize + 0x38)) && m.u8(u32(x + 0x4a)) === 0xf) return x;
    }
    return 0;
  });
  // 005d1fe0 (thiscall on the record files; a prize; ret 4): its record
  def(0x005d1fe0, 1, 'u32', (R, t, prize) => {                               // untested
    const m = R.m, E = R.sp;
    t = u32(t); prize = u32(prize);
    if (prize === 0) no(0x005d1fec);
    const n = m.i16(u32(t + 0x10));
    save(R, E, 'ebp', 'esi', 'ebx', 'edi');
    m.w32(u32(E + 4), 0);
    const r = regs(R, { ebp: prize, esi: 0, edi: u32(t + 8), ebx: n }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n; r.esi = ++i) {
      if (m.u32(u32(c.X(u32(t + 8), 0x24, i) + 4)) !== prize) continue;
      const e = c.X(u32(t + 8), 0x24, i);
      m.w32(u32(E + 4), e);
      return e;
    }
    return 0;
  });
  // one winner's record: the fields of another
  const winner = (m, to, from) => {
    m.w16(u32(to + 0x22), m.u16(u32(from + 0x22))); m.w16(u32(to + 0x20), m.u16(u32(from + 0x20))); m.w8(u32(to + 4), m.u8(u32(from + 4)));
    for (const o of [0x18, 0x14, 0, 0x10, 8, 0xc]) m.w32(u32(to + o), m.u32(u32(from + o)));
  };
  // 00405740 (thiscall on a prize of a season; two words, not read; ret 8):
  // the winners of its months put in order, the first three kept and told, a
  // new record of the year
  def(0x00405740, 2, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x154), F = framed(m, S), done = seh(R, E, 0x00a40974), M0 = F.at(0x28), st = 0x150;
    t = u32(t);
    try {
      save(R, u32(E - 0x144), 'ebx', 'ebp', 'esi', 'edi');
      const L = u32(t + 0x20), prize = m.u32(u32(t + 4)), r = regs(R, { ebx: 0, edi: t, esi: 0 }), c = caller(R, S, r);
      F.w(0x24, t);
      const book = r.ebp = c.A(PART, null, m.u8(0x00d0d325));
      F.w(0x1c, book);
      let x = 0;
      if (book !== 0) { x = r.esi = c.A(0x005d3650, book, prize); if (x === 0) return; }
      const y = r.esi = c.A(0x005d1fe0, book, x);
      F.w(0x20, y);
      if (y === 0 || m.u8(u32(y + 8)) !== 3) return;
      h('57b9');
      r.edi = L;
      c.X(L, 0x18, 1, 1);
      const n = m.i16(u32(y + 0x38)), has = () => m.i16(u32(t + 0x28));
      F.w(0x18, n & 0xffff);
      for (let i = r.ebp = 0; i < n; r.ebp = ++i) {
        const e = r.esi = c.X(u32(y + 0x30), 0x24, i);
        if (e === 0) continue;
        for (const k of [4, 8, 0xc]) {
          const p = c.A(NEW, null, 0x24), o = p !== 0 ? c.A(0x00402720, p) : 0;
          if (o === 0) continue;
          winner(m, o, m.u32(u32(e + k)));
          c.X(L, 4, o);
        }
      }
      if (m.u32(u32(L + 4)) !== 0 && has() >= 2) c.A(QSORT, null, m.u32(u32(L + 4)), has(), 4, 0x00402340);
      r.ebp = t;
      if (has() > 3) {
        h('594a');
        for (let i = r.esi = 3; i < has(); r.esi = ++i) {
          const e = c.X(L, 0x24, i);
          if (e === 0) continue;
          F.w(0x18, u32(S - 0xc));
          c.A(0x005d30f0, book, m.u32(u32(e + 0xc)), NODATE, m.u16(u32(e + 0x20)) | m.u16(u32(e + 0x22)) << 16, m.u32(e));
        }
        if (has() > 3) c.X(L, 0x14, 3, has() - 1, 1);
      }
      if (has() === 0) return;
      h('59bf');
      c.A(0x0074b770, M0);
      F.w(0x28, 0x00ab61b4); F.w(0x2c, 0x00ab61a8);
      for (const o of [0x4c, 0xa0, 0xf4]) c.A(0x00402940, F.at(o));
      F.w(0x48, 0);
      F.w(st, 0);
      c.A(0x00547c20, M0, L, prize);
      c.A(0x006501d0, c.A(PART, null, m.u8(0x00d0d30e)), M0, m.u32(u32(prize + 0x38)), NONE);
      if (has() >= 3) {
        h('5a42');
        const p = c.A(NEW, null, 0x14);
        F.w(0x1c, p);
        F.b(st, 1);
        const rec = r.ebp = p !== 0 ? c.A(0x0041b020, p) : 0;
        F.b(st, 0);
        for (const k of [0, 1, 2]) {
          const o = r.esi = c.A(NEW, null, 0x24);
          if (o === 0) continue;
          m.w32(u32(o + 0x1c), NODATE);
          winner(m, o, c.X(L, 0x24, k));
          m.w32(u32(rec + 4 + 4 * k), o);
        }
        F.w(0x10, NODATE); m.w16(F.at(0x14), m.u16(0x00d54f9c)); m.w16(F.at(0x16), m.u16(0x00d54f9e));
        F.b(st, 2);
        const d = c.A(0x009762d0, F.at(0x10), 1);
        const year = m.u16(u32(d + 6));
        m.w16(F.at(0x16), year); m.w16(F.at(0x14), m.u16(u32(d + 4)));
        m.w8(u32(rec + 0x10), 0xff);
        m.w16(u32(rec + 0x12), year);
        c.X(u32(t + 0x30), 4, rec);
        F.b(st, 0);
      }
      c.X(L, 0x18, 1, 1);
      c.X(u32(y + 0x20), 0x18, 1, 1);
      c.A(0x00401980, M0);
    } finally { done(); }
  });
  // 007e5a50 (thiscall on a stage): what the first part of kind 2 (vf 0xc) of
  // its competition's list holds
  def(0x007e5a50, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp, L = () => m.u32(u32(u32(t) + 0x24));
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0x10), regs(R, { edi: u32(t) }));
    for (let i = 0; i < m.i8(u32(L() + 0x60)); i++) {
      const e = c.X(u32(L() + 0x58), 0x24, i);
      if (c.x(e, 0xc) === 2) return m.u32(u32(e + 4));
    }
    return 0;
  });

  // ---- the later stages of the qualifying competitions (spring of 2004) ------------

  // Their draws share one shape: a list in the frame, what a stage says of its
  // teams (a key with a kind) put into it, the draw made of it.
  // What each works with: the frame's list at E - 0x1c, its key at E - 0x28
  // (E: the entry esp), the exception state at E - 4
  function stageDraw(R, t, handler, S0, keep, body, list = 0x1c, step = 0x1e, vt = 0x00af7590) {
    const m = R.m, E = R.sp, S = u32(E - S0), done = seh(R, E, handler);
    t = u32(t);
    try {
      save(R, u32(S + 4 * keep.length), ...keep);
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), L = vec(R, c, u32(E - list), step, vt);
      m.w32(u32(E - 4), 0);
      const st = v => m.w8(u32(E - 4), v), key = u32(E - 0x28);
      body({
        m, E, S, r, c, L, t, st,
        // f told the kind and the list (and -1), the stage asked for while they are pushed
        ask(f, id, stage, k, last = true) {
          m.w32(key, KEY); m.w32(u32(key + 4), id); m.w32(u32(key + 8), NONE);
          const a = last ? [key, L.a, NONE] : [key, L.a];
          st(k);
          c.A(f, c.under(a, stage), ...a);
          st(0);
        },
        // the draw itself, put into the competition
        make(size, k, f) {
          const p = c.A(NEW, null, size);
          st(k);
          const o = p !== 0 ? f(p) : 0;
          st(0);
          c.A(0x007b5cb0, t, o, 1);
          return o;
        },
        pairs: k => p => c.A(0x00815cd0, p, k, L.a, 0, 0),
        groups: (k, pots = 0) => p => c.A(0x0081dbe0, p, k, L.a, pots),
        league: k => p => c.A(0x007ed030, p, k, L.a, 0),
        stage: (i, who = t) => c.A(0x007b7bc0, who, i, NONE),
        // all of another list put into this one
        all(from) {
          const was = c.esp;
          for (let i = 0; i < m.i16(u32(from + 8)); i++) L.push(c.X(from, 0x24, u32(i)), false);
          c.esp = was;
        },
      });
    } finally { done(); }
  }
  // 008ac870 (thiscall on a qualifying competition): the winners of its first
  // stage and those kept back (+0x120) in groups
  def(0x008ac870, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x3c, ['ebx', 'esi', 'edi'], D => {   // untested
    const { m, c, S, L } = D, more = u32(D.t + 0x120);
    m.w32(u32(S + 0xc), D.t);
    D.r.edi = 0;
    D.ask(0x00810620, 7, () => D.stage(0), 1, false);
    if (m.i16(u32(more + 8)) > 0) {
      save(R, S, 'ebp');
      D.r.ebp = m.u32(0x00ab51d8);
      c.esp = u32(S - 4);
      D.all(more);
      c.esp = S;
    }
    c.X(more, 0x18, 1, 1);
    D.make(0x34, 2, D.groups(1));
    L.free();
  }));
  // 008aca30, 008ad940, 008ae250: the best of a stage's groups in pairs, or in
  // a league of their own; the last: with teams that have no place yet, six in all
  def(0x008aca30, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x34, ['ebx', 'esi'], D => {   // untested
    D.ask(0x0081ada0, 0x14, () => D.stage(1), 1);
    D.make(0x30, 2, D.pairs(2));
    D.L.free();
  }));
  def(0x008ad940, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x34, ['ebx', 'esi'], D => {   // untested
    D.ask(0x0081ada0, 0x14, () => D.stage(3), 1);
    D.make(0x54, 2, D.league(4));
    D.L.free();
  }));
  def(0x008ae250, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x34, ['ebx', 'esi'], D => {   // untested
    const { m, c, L, S } = D;
    D.ask(0x0081ada0, 0x14, () => D.stage(0), 1);
    c.A(0x007b8d20, D.t, NONE, L.a, 2, 0);
    if (L.n() < 6) {
      h('e2df');
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      const all = () => c.X(D.t, 0x114);
      for (let i = D.r.edi = 0; i16(i) < m.i16(u32(all() + 0x20)) && L.n() < 6; D.r.edi = ++i) {
        const x = c.X(u32(all() + 0x18), 0x24, i);
        if (x !== 0 && m.u8(u32(x + 0xa)) === 0) c.A(0x0052ffe0, L.a, m.u32(x));
      }
      c.esp = S;
    }
    D.make(0x54, 2, D.league(1));
    L.free();
  }));
  // 008addf0 (the same): the losers of the second stage in pairs
  def(0x008addf0, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x34, ['ebx', 'esi'], D => {   // untested
    const s = D.stage(1);
    if (s !== 0) {
      h('de35');
      D.ask(0x007ebf20, 0x15, () => s, 1);
      D.make(0x30, 2, D.pairs(2));
    }
    D.c.A(0x004fd420, D.L.a);
  }));
  // 008ad500 (the same): the first of the list +0x130 and those the first two
  // stages left, in pairs
  def(0x008ad500, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85ae3, 0x3c, ['ebx', 'ebp', 'esi', 'edi'], D => {   // untested
    const { c, L } = D, one = u32(D.t + 0x130);
    D.r.edi = D.t; D.r.esi = one;
    const x = D.r.ebp = c.X(one, 0x24, 0);
    L.push(x);
    c.X(one, 0x10, 0, 1, 1);
    D.r.ebp = 0x2a; D.r.esi = NONE;
    D.ask(0x00810620, 0x2a, () => D.stage(0), 1, false);
    D.ask(0x0081ada0, 0x2a, () => D.stage(1), 2);
    D.make(0x30, 3, D.pairs(2));
    L.free();
  }));
  // 008ad690 (the same): those the first three stages say of, and both lists
  // of teams kept, in groups
  def(0x008ad690, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85b1b, 0x40, ['ebx', 'ebp', 'esi', 'edi'], D => {   // untested
    const { m, L } = D;
    D.r.edi = D.t; D.r.ebp = KEY; D.r.ebx = 0x12; D.r.esi = NONE;
    D.ask(0x00810620, 0x12, () => D.stage(0), 1, false);
    D.ask(0x0081ada0, 0x12, () => D.stage(1), 2);
    D.ask(0x00810620, 0x12, () => D.stage(2), 3, false);
    D.r.ebx = m.u32(0x00ab51d8);
    D.all(u32(D.t + 0x130));
    D.all(u32(D.t + 0x120));
    D.r.ebx = 0;
    D.make(0x34, 4, D.groups(3));
    L.free();
  }));
  // 008acb30 (the same): the teams of the second part of the world by rank,
  // forty less the places filled, in groups
  def(0x008acb30, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a53, 0x30, ['ebx', 'ebp', 'esi', 'edi'], D => {   // untested
    const { m, c, L, S } = D;
    m.w32(u32(S + 0x10), D.t);
    const cup = D.r.ebp = m.u32(u32(D.t + 0xb0));
    partTeams(m, c, L, 2, cup);
    if (L.n() >= 2) L.sort(0, L.n(), 0x0074ef10);
    D.r.esi = D.t;
    while (L.n() > 0x28 - m.i8(u32(D.t + 0x11c))) cut(m, L, 0);
    D.make(0x34, 1, D.groups(0));
    L.free();
  }, 0x1c, 0x28, 0x00c21588));
  // 008adb20 (the same): fifty-two teams of the third part, by rank, in pots
  // of nine from the best on, in groups
  def(0x008adb20, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85b63, 0x6c, ['ebx', 'ebp', 'esi', 'edi'], D => {   // untested
    const { m, c, L, S } = D;
    m.w32(u32(S + 0x18), D.t);
    let pot = 1;
    m.w8(u32(S + 0x13), pot);
    const cup = D.r.ebp = c.A(0x00404230, m.u32(0x00d54ee0), 0x13db89), T = landsOf(m, c);
    m.w32(u32(S + 0x14), 0);
    for (let i = 0, got = 0; got < 0x34 && i < T.n(); i++) {
      const land = D.r.esi = T.at(i), part = m.u32(u32(land + 0x88));
      if (part === 0 || c.X(part, 8) !== 3) continue;
      if (cup !== 0 && c.x(cup, 0x1c, 1) !== 0 && c.a(0x0089dda0, cup, first(m, c, land)) !== 0) continue;
      c.A(0x008a1c60, L.a, first(m, c, land));
      m.w32(u32(S + 0x14), ++got);
    }
    if (L.n() >= 2) L.sort(0, L.n(), 0x0074ef10);
    for (let i = L.n() - 1, k = 0; i >= 0; i--, k++) {
      if (k >= 9) { k = 0; m.w8(u32(S + 0x13), ++pot); }
      m.w8(u32(S + 0x2c + i), pot);
    }
    D.make(0x34, 1, D.groups(0, u32(S + 0x2c)));
    L.free();
  }, 0x50, 0x34, 0x00c4034c));
  // 008add10 (the same): the best nine of the first stage's groups' firsts in
  // a league
  def(0x008add10, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85b83, 0x28, ['ebx', 'esi'], D => {   // untested
    D.c.A(0x0081d800, D.stage(0), 1, 1, 9, D.L.a);
    D.make(0x54, 1, D.league(1));
    D.L.free();
  }));
  // 008ada40 (thiscall on a competition): the one team its fifth stage leaves, or 0
  def(0x008ada40, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp, S = u32(E - 0x30), done = seh(R, E, 0x00a85b40), key = u32(S + 8);
    try {
      save(R, u32(E - 0x28), 'ebx', 'esi');
      const r = regs(R, {}), c = caller(R, S, r), x = r.esi = c.A(0x007b7c20, u32(t), 4, NONE), L = vec(R, c, u32(S + 0x14));
      r.ebx = 0;
      m.w32(u32(E - 4), 0);
      let y = 0;
      if (x !== 0 && c.x(x, 8, 0) !== 0) {
        h('da91');
        m.w32(key, KEY); m.w32(u32(key + 4), 0x15); m.w32(u32(key + 8), NONE);
        m.w8(u32(E - 4), 1);
        c.A(0x007ebf20, x, key, L.a, NONE);
        m.w8(u32(E - 4), 0);
        if (L.n() === 1) y = r.esi = c.X(L.a, 0x24, 0);
      }
      c.A(0x004fd420, L.a);
      return y;
    } finally { done(); }
  });
  // 008aee30 (the same; competition 0x18706): its third stage's losers and the
  // one of competition 0x18705, in pairs, in both of them
  def(0x008aee30, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85a2b, 0x34, ['ebx', 'esi'], D => {   // untested
    const { m, c, L, S } = D, at0 = m.i8(u32(D.t + 0x78));
    if (at0 !== 4) {
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const other = D.r.ebp = c.A(0x00404230, m.u32(0x00d54ee0), 0x18705);
      if (at0 > 2) {
        h('eebd');
        const s = D.stage(2);
        D.ask(0x00810620, 0x15, () => s, 1, false);
        const x = c.A(0x008ada40, other);
        if (x !== 0) {
          h('ef09');
          save(R, u32(S - 4), 'edi');
          c.esp = u32(S - 8);
          c.A(0x0052ffe0, L.a, x);
          const o = D.r.edi = D.make(0x30, 2, D.pairs(3));
          c.A(0x007b7a40, other, o, NONE);
        }
      }
    }
    c.A(0x004fd420, L.a);
  }));
  // 008ae3c0 (the same): once the first stage of competition 0x18707 and its
  // own second are over, what they leave in pairs, in both of them
  def(0x008ae3c0, 0, 'none', (R, t) => stageDraw(R, t, 0x00a85ae3, 0x38, ['ebx', 'esi', 'edi'], D => {   // untested
    const { m, c, L, S } = D, other = D.r.edi = c.A(0x00404230, m.u32(0x00d54ee0), 0x18707);
    if (c.x(D.stage(0, other), 8, 0) !== 0 && c.x(D.stage(1), 8, 0) !== 0) {
      h('e453');
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      D.r.ebp = 0x15;
      D.ask(0x007ebf20, 0x15, () => c.A(0x007b7c20, D.t, 1, NONE), 1);
      D.ask(0x007ebf20, 0x15, () => c.A(0x007b7c20, other, 0, NONE), 2);
      const o = D.r.ebp = D.make(0x30, 3, D.pairs(2));
      c.A(0x007b7a40, other, o, NONE);
    }
    c.A(0x004fd420, L.a);
  }));

  // 008aed90, 008af110, 008af210, 008af250 (thiscall on a qualifying
  // competition; a stage that is over; ret 4): what is drawn next
  const nextStage = (addr, f) => def(addr, 1, 'none', (R, t, stage) => {     // untested
    const c = caller(R, R.sp, regs(R, {}));
    f(R, c, u32(t), R.m.u8(u32(u32(stage) + 8)));
  });
  nextStage(0x008aed90, (R, c, t, k) => {
    const own = R.m.u8(u32(t + 0x11c));
    if (k === 0) { h('ed9b'); c.A(0x008ac870, t); } else if (k === 1 && (own === 2 || own === 3)) { h('edb5'); c.A(0x008aca30, t); }
  });
  nextStage(0x008af210, (R, c, t, k) => { if (k === 0) c.A(0x008addf0, t); });
  nextStage(0x008af250, (R, c, t, k) => { if (k === 0) c.A(0x008ae250, t); else if (k === 1) { h('f267'); c.A(0x008ae3c0, t); } });
  nextStage(0x008af110, (R, c, t, k) => {
    save(R, R.sp, 'esi');
    c.esp = u32(R.sp - 4); c.r.esi = t;
    const over = i => c.x(c.A(0x007b7bc0, t, i, NONE), 8, 0) !== 0;
    h('f110:' + k);
    if (k <= 1) { if (over(0) && over(1)) { h('f18d'); c.A(0x008ad500, t); } }
    else if (k === 2) c.A(0x008ad690, t);
    else if (k === 3) c.A(0x008ad940, t);
    else if (k === 4) c.A(0x008aee30, c.A(0x00404230, R.m.u32(0x00d54ee0), 0x18706));
  });
  // 008aedc0, 008af1a0 (the same; whether another waits for it, read by the
  // second; ret 4): how many go on by themselves, the stages, the first draws
  const filled = (R, c, t, k) => {
    const cup = c.r.edi = R.m.u32(u32(t + 0xb0));
    R.m.w8(u32(t + 0x11c), cup !== 0 && c.x(cup, 0x1c, 1) !== 0 ? c.A(0x008ab5f0, cup, k, NONE) : 0);
  };
  def(0x008aedc0, 1, 'none', (R, t) => {                                     // untested
    t = u32(t);
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t }));
    filled(R, c, t, 2);
    c.A(0x007b4c20, t, R.m.u8(u32(t + 0x11c)) !== 0 ? 4 : 3);
    c.A(0x008acb30, t);
  });
  def(0x008af1a0, 1, 'none', (R, t, k) => {                                  // untested
    t = u32(t);
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t }));
    if ((k & 0xff) !== 0) c.A(0x007b7ba0, t, 0x13db89);
    R.m.w32(u32(t + 0x120), 0);
    filled(R, c, t, 3);
    c.A(0x007b4c20, t, 3);
    c.A(0x008adb20, t);
    c.A(0x008add10, t);
  });
  // 008aa380, 008aabc0 (the same; a round, where it goes, where their number
  // goes; ret 0xc): seven rounds: how many matches, days, how
  const rounds = (addr, row) => def(addr, 3, 'u8', (R, t, k, out, num) => {  // untested
    const m = R.m;
    k = i8(k); out = u32(out);
    if (u32(num) !== 0) m.w8(u32(num), 7);
    if (out === 0) return 1;
    if (k < 0 || k > 6) return 0;
    const [n, days, how] = row(k, m.i8(u32(u32(t) + 0x11c)));
    m.w16(out, n); m.w32(u32(out + 4), days); m.w8(u32(out + 8), how); m.w8(u32(out + 9), 0);
    return 1;
  });
  rounds(0x008aa380, (k, own) => {
    const week = imm(0x008aa38a, 4), row = (n, days, how) => [imm(n, 2), days, imm(how)], last = [imm(0x008aa47a, 4), imm(0x008aa481)];
    if (k > 3) return [k === 6 && own !== 0 ? imm(0x008aa469) - own : imm(0x008aa464, 2), ...last];
    if (own === 0) return k === 0 ? row(0x008aa3ca, week, 0x008aa3cf) : row(0x008aa3e0, week, 0x008aa3e5);
    return k === 0 ? row(0x008aa40b, week, 0x008aa410) : k === 1 ? row(0x008aa423, imm(0x008aa418, 4), 0x008aa418)
      : k === 2 ? row(0x008aa438, imm(0x008aa43d, 4), 0x008aa444) : row(0x008aa455, week, 0x008aa45a);
  });
  rounds(0x008aabc0, (k, own) => {
    const n = own < 2 ? 4 : 3;
    if (k === 0) return [imm(0x008aabf6, 2), imm(0x008aabff, 4), imm(0x008aabfb)];
    if (k === 1) return [n, imm(0x008aac1a, 4), imm(0x008aac21)];
    if (k === 2) return [imm(0x008aac43, 4) - n, imm(0x008aac4d, 4), imm(0x008aac54)];
    return [k === 6 ? imm(0x008aac7b) - own : imm(0x008aac70, 2), imm(0x008aac8c, 4), imm(0x008aac88)];
  });

  // 0081d800 (thiscall on a stage of groups; the best place, the worst (-1:
  // any), how many, a list; ret 0x10): of the teams at those places the best
  // by points, goal difference and goals
  def(0x0081d800, 4, 'u8', (R, t, lo_, hi, n, out) => {                      // untested
    const m = R.m, E = R.sp, S = u32(E - 0x44), A = u32(S + 0x28), B = u32(S + 0x1c), done = seh(R, E, 0x00a7e790);
    t = u32(t); out = u32(out);
    try {
      save(R, u32(E - 0x38), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r), G = u32(S + 0xc), I = u32(S + 0x10);
      const count = L => m.i8(u32(L + 8)), data = L => m.u32(u32(L + 4));
      m.w32(u32(A + 4), 0); m.w8(u32(A + 8), 0); m.w32(A, 0x00c28fc0); m.w8(u32(A + 0xc), 0);
      m.w32(u32(E - 4), 0);
      m.w32(B, 0x00adb898); m.w32(u32(B + 4), 0); m.w8(u32(B + 8), 0);
      m.w8(u32(E - 4), 1);
      // the figures compared: the kinds 0 and 1
      for (let i = 0; i < 2; i++) {
        m.w32(u32(B + 4), c.A(GROW, 0x00eecc70, data(B), i + 1));
        m.w8(u32(data(B) + i), i);
        m.w8(u32(B + 8), i + 1);
      }
      m.w8(G, 0);
      if (i8(c.X(t, 0x70)) > 0) {
        r.ebx = m.u32(0x00ab51d8);
        save(R, S, 'ebp');
        c.esp = u32(S - 4);
        do {
          const g = r.ebp = m.u32(G), tab = c.X(t, 0x74, g);
          m.w32(u32(S + 0x18), tab);
          m.w8(I, 0);
          if (m.i8(u32(tab + 0x20)) > 0) do {
            const row = () => { const o = c.X(t, 0x74, g); r.esi = m.u32(I); return c.X(o, 0x8c, m.u32(I)); };
            const at_ = m.i8(u32(row() + 4));
            if (at_ >= i8(lo_) && (at_ <= i8(hi) || i8(hi) === -1)) {
              const e = row();
              m.w32(u32(S + 0x14), e);
              if (count(A) === m.i8(u32(A + 0xc))) {
                const room = i8(m.u8(u32(A + 0xc)) + 1);
                m.w8(u32(A + 0xc), room);
                r.esi = u32(4 * room);
                r.ebp = data(A);
                m.w32(u32(A + 4), c.A(REALLOC, null, data(A), u32(4 * room)));
                r.ebp = g;
              }
              m.w32(u32(data(A) + 4 * count(A)), e);
              m.w8(u32(A + 8), count(A) + 1);
            }
            m.w8(I, m.u8(I) + 1);
          } while (m.i8(I) < m.i8(u32(tab + 0x20)));
          m.w8(G, m.u8(G) + 1);
        } while (m.i8(G) < i8(c.X(t, 0x70)));
        c.esp = S;
      }
      c.A(0x007e7d00, null, A, B, NONE, NONE);
      r.ebx = lo(r.ebx, 0);
      m.w8(G, 0);
      if (i8(n) > 0) {
        r.esi = out;
        do {
          r.edi = m.u32(out);
          c.X(out, 4, c.A(0x007e16e0, c.X(A, 0x24, m.u32(G))));
          m.w8(G, m.u8(G) + 1);
          r.ebx = lo(r.ebx, m.u8(G));
        } while (m.i8(G) < i8(n));
      }
      r.esi = m.u32(0x00ab51dc);
      m.w32(B, 0x00adb898);
      if (data(B) !== 0) { c.A(FREE, null, data(B)); m.w32(u32(B + 4), 0); }
      m.w8(u32(B + 8), 0);
      m.w32(A, 0x00c28fc0);
      if (data(A) !== 0) { c.A(FREE, null, data(A)); m.w32(u32(A + 4), 0); }
      m.w8(u32(A + 8), 0); m.w8(u32(A + 0xc), 0); m.w32(A, 0x00c28eac);
      return 1;
    } finally { done(); }
  });
  // 007e7d00 (rows of tables, the figures to compare, from and to), 007e6350
  // (thiscall on a list; a comparator, from, to, -1 both: all of it; ret 0xc),
  // 007e4300 (qsort's comparator; two rows): the most points first (+0x1e),
  // then the figures of the list 00d55510 names
  const FIGURES = 0x00d55510;
  def(0x007e7d00, 4, 'none', (R, _, rows, by, from, to) => {                 // untested
    const m = R.m;
    m.w32(FIGURES, by);
    caller(R, R.sp, regs(R, {})).A(0x007e6350, u32(rows), 0x007e4300, u32(i8(from)), u32(i8(to)));
    m.w32(FIGURES, 0);
  });
  def(0x007e6350, 3, 'none', (R, t, cmp, from, to) => {                      // untested
    const m = R.m, d = m.u32(u32(t + 4)), n = m.i8(u32(t + 8)), some = u32(from) !== NONE && u32(to) !== NONE;
    save(R, R.sp, 'esi');
    if (d === 0) return;
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: d })), k = some ? i32(to - from) + 1 : n;
    if (k >= 2) c.A(QSORT, null, some ? u32(d + 4 * from) : d, k, 4, cmp);
  });
  def(0x007e4300, 2, 'u32', (R, _, a, b) => {                                // untested
    const m = R.m, E = R.sp, p = m.u32(a), q = m.u32(b), I = u32(E + 4), w = (x, o) => m.i16(u32(x + o));
    save(R, E, 'esi', 'edi');
    const d = w(q, 0x1e) - w(p, 0x1e);
    if (d !== 0) return u32(d);
    save(R, u32(E - 8), 'ebx');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: p, edi: q }));
    const figure = (x, k) => (k === 0 ? i16(w(x, 0x1a) - w(x, 0x1c)) : k === 1 || k === 5 ? w(x, 0x1a) : k === 2 ? m.i8(u32(x + 0x16)) : 0);
    m.w8(I, 0);
    for (let i = 0, L; (L = m.u32(FIGURES)) !== 0 && i < m.i8(u32(L + 8)); m.w8(I, ++i)) {
      c.r.ebx = lo(c.r.ebx, i);
      const k = i8(c.X(L, 0x24, m.u32(I))), v = figure(q, k) - figure(p, k);
      if (v !== 0) return u32(v);
    }
    return 0;
  });
  // 007b8d20 (thiscall on a competition; a country's number or -1, a list, how
  // many, whether each once; ret 0x10): its teams (+0xec) marked at +5
  def(0x007b8d20, 4, 'u32', (R, t, id, out, most, once) => {                 // untested
    const m = R.m, E = R.sp, S = u32(((E - 4) & ~7) - 0x20);
    t = u32(t); id = u32(id); out = u32(out);
    save(R, E, 'ebp');
    save(R, u32(S + 0xc), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: u32(E - 4) }), c = caller(R, S, r), F = u32(S + 0x18);
    m.w32(u32(S + 0x14), t); m.w32(u32(S + 0xc), 0); m.w32(u32(S + 0x10), 0);
    let got = 0;
    for (let i = 0; i16(i) < m.i16(u32(t + 0xf4)); m.w32(u32(S + 0x10), ++i)) {
      const x = r.ebx = c.X(u32(t + 0xec), 0x24, i);
      if (m.u8(u32(x + 5)) === 0) continue;
      const land = () => c.A(0x0074d2f0, m.u32(x));
      if (id !== NONE) {
        r.esi = id;
        if (m.u32(x) === 0 || land() === 0 || c.X(land(), 8) !== id) continue;
      }
      if ((once & 0xff) !== 0) {
        h('8da1');
        m.w32(F, 0x00af2fa4); m.w32(u32(F + 4), x);
        const n = m.i16(u32(out + 8)) - 1;
        let k = 0;
        if (m.u32(u32(out + 4)) !== 0 && n >= 0) for (r.edi = u32(n); k <= n; k++) { r.esi = k; if (c.x(F, 0, u32(m.u32(u32(out + 4)) + 4 * k)) !== 0) break; }
        else k = n + 1;
        if (k <= n) continue;
      }
      c.X(out, 4, m.u32(x));
      m.w32(u32(S + 0xc), ++got);
      if (i16(got) === i8(most)) break;
    }
    return u32(got);
  });
  // 007b7a40 (thiscall on a competition; a draw, a day or -1; ret 8): another
  // competition's stage put into this one as well (its kind by the vf 0x3c, 0x40)
  def(0x007b7a40, 2, 'u8', (R, t, o, k) => {                                 // untested
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a79cd1);
    t = u32(t); o = u32(o); k = u32(k);
    try {
      save(R, u32(E - 0xc), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: o, ebx: t }), c = caller(R, u32(E - 0x18), r);
      const i = c.x(o, 0x3c) !== 0 ? 0 : c.x(o, 0x40) !== 0 ? 1 : 2;
      const [size, ctor, at_] = [[0x3c, 0x008b4b10, 0x38], [0x60, 0x008b47d0, 0x5c], [0x40, 0x008b4450, 0x3c]][i];
      h('7a40:' + i);
      const p = c.A(NEW, null, size);
      m.w32(u32(E + 4), p);
      m.w32(u32(E - 4), i);
      const x = r.esi = p !== 0 ? c.A(ctor, p, o) : 0;
      m.w32(u32(E - 4), NONE);
      m.w32(u32(x + at_), k === NONE ? 0 : c.A(0x00466d50, m.u32(0x00d54f28), k));
      m.w8(u32(x + 8), m.u8(u32(t + 0x78)));
      c.X(u32(t + 0x70), 4, x);
      c.X(u32(o + 0xc), 4, t);
      return 1;
    } finally { done(); }
  });
  // 008b4450, 008b47d0, 008b4b10 (thiscall; a draw; ret 4): such a stage made:
  // over the one of its kind, its rounds taken from the draw
  for (const [addr, handler, base, args, vt, of, no8_, zero] of [
    [0x008b4450, 0x00a860c8, 0x0081dd20, [], 0x00c40ee4, 0x38, 0x34, [[4, 0x20], [2, 0x24], [4, 0x1c]]],
    [0x008b47d0, 0x00a860e8, 0x0046de10, [], 0x00c40f7c, 0x58, 0x54, [[4, 0x1c], [1, 0x20], [4, 0x24]]],
    [0x008b4b10, 0x00a86108, 0x007f16b0, [0, 0], 0x00c4103c, 0x34, 0x30, [[4, 0x1c], [4, 0x20], [2, 0x24], [4, 0x28]]]]) {
    def(addr, 1, 'u32', (R, t, o) => {                                       // untested
      const m = R.m, E = R.sp, done = seh(R, E, handler);
      t = u32(t); o = u32(o);
      try {
        save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
        const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x1c), r);
        m.w32(u32(E - 0x10), t);
        c.A(base, t, ...args);
        r.edi = o; r.ebx = 0;
        m.w32(t, vt);
        m.w32(u32(E - 4), 0);
        m.w32(u32(t + 0x18), c.X(o, 0x10));
        m.w32(u32(t + of), o);
        m.w8(u32(t + no8_), m.u8(u32(o + 8)));
        for (const [n, at_] of zero) (n === 4 ? m.w32 : n === 2 ? m.w16 : m.w8).call(m, u32(t + at_), 0);
        return t;
      } finally { done(); }
    });
  }
  // 007b7230 (thiscall on a competition; a day; ret 4): 007b7140, entered in its place
  def(0x007b7230, 1, 'u8', (R, t, day) => caller(R, u32(R.sp + 8), regs(R, {})).a(0x007b7140, u32(t), day));   // untested
  // 00775140 (thiscall on a key): the competition of its number (+8), or 0
  def(0x00775140, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, id = m.u32(u32(t + 8)), W = m.u32(0x00d54ee0), c = caller(R, R.sp, regs(R, {}));
    if (id === NONE) return 0;
    if (i32(id) < m.i32(u32(W + 0x14))) return c.X(u32(W + 0xc), 0x24, id);
    return i32(id) < m.i32(u32(m.u32(W) + 8)) ? c.X(m.u32(W), 0x24, id) : 0;
  });
  // 0076a650 (thiscall on a player's figures): the figure of vf 0x100 one
  // up (+0x90: +0x49), 1 to 0x14
  def(0x0076a650, 0, 'none', (R, t) => {                                     // untested
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'esi');
    const v = i8(caller(R, u32(R.sp - 4), regs(R, { esi: t })).X(t, 0x100, 1)), n = v < 0x14 ? v + 1 : v;
    m.w8(u32(m.u32(u32(t + 0x90)) + 0x49), n < 1 ? 1 : n > 0x14 ? 0x14 : n);
  });
  // 00653fb0 (thiscall on a day's key): its end; 00654320 (whether it is let
  // go; ret 4)
  def(0x00653fb0, 0, 'none', (R, t) => { R.m.w32(u32(t + 4), 0x00ab53bc); R.m.w32(t, 0x00ab534c); });   // untested
  def(0x00654320, 1, 'u32', (R, t, free) => {                                // untested
    t = u32(t);
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
    c.A(0x00653fb0, t);
    if ((free & 1) !== 0) c.A(0x009740b0, null, t);
    return t;
  });

  // ---- a player told of his chance of a game ---------------------------------------
  // three numbers out of 100 (day 66 of 2004 on)

  // 0061e360, 00448300: the message's number, and none
  def(0x0061e360, 0, 'u16', () => 0x197);
  def(0x00448300, 0, 'u16', () => 0xffff);                                   // untested
  // 00613a30 (thiscall on a team; ax): the word +0x18 of its record in the
  // table of the part 00d0d314
  def(0x00613a30, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const part = caller(R, u32(E - 4), regs(R, { esi: t })).A(PART, null, m.u8(0x00d0d314));
    if (part === 0) { h('3a79'); return 0x1964; }                            // untested
    const i = t !== 0 ? m.i32(u32(t + 8)) : -1, tab = m.u32(u32(part + 8));
    if (i < 0 || i > m.i32(u32(m.u32(m.u32(u32(part + 0x14))) + 8)) || tab === 0) { h('3a72'); return 0x128e; }   // untested
    return lo16(tab, m.u16(u32(tab + 0x44 * i + 0x18)));
  });
  // 005676f0 (thiscall on the message; a club, the player, who it is about,
  // the kind, the three numbers, what goes to +0x44, a mark; ret 0x24)
  def(0x005676f0, 9, 'none', (R, t, club, p, x, kind, n1, n2, n3, what, mark) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: club }));
    const td = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    if (club !== 0) td(0x24, club);
    if (u32(x) !== 0) td(0x28, x);
    if (u32(p) !== 0) td(0x2c, p);
    if (club !== 0) {
      const man = () => c.A(0x0074f5b0, club, 1), him = () => c.A(SAME, vb(m, man(), 4));
      if (man() !== 0 && him() !== 0) td(0x30, him());
    }
    [n1, n2, n3].forEach((n, k) => { if (i8(n) >= 0) b(0x34 + k, n); });
    if ((kind & 0xff) !== 0) m.w16(u32(t + 0x38), i8(kind));
    if (u32(what) !== 0) { h('7796'); td(0x44, what); }                      // untested
    if ((mark & 0xff) !== 0) { h('77a1'); b(0x1e, m.u8(u32(t + 0x1e)) | 8); b(0x1c, 0xfe); b(0x1d, 2); }   // untested
    const part = c.A(PART, null, m.u8(0x00d0d315)), a = u32(E + 0xc), z = u32(E + 4);
    m.w32(a, 0); m.w32(z, 0);
    b(0x40, c.A(0x006285f0, part, 0x40, m.u32(u32(t + 0x24)), a, z, u32(t + 0x3c)));
  });
  // 00624390 (thiscall; a person of a country's staff, where the three
  // numbers go; ret 0x10): by his team's word above and how far its two
  // ratings (00754570, 00754740) are apart
  def(0x00624390, 4, 'none', (R, _, p, a, b, d) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    const r = regs(R, {}), c = caller(R, E, r);
    if (c.A(PART, null, m.u8(0x00d0d314)) === 0) return;                     // untested
    save(R, E, 'esi');
    c.esp = u32(E - 4);
    r.esi = p;
    if (p === 0) return;                                                     // untested
    const him = () => c.A(0x00722010, p), his = () => c.X(vb(m, him(), 4), 0x98);
    if (him() === 0 || his() === 0) return;                                  // untested
    const team = r.esi = his();
    if (team === 0 || c.A(0x004027d0, team, 0) === 0) return;                // untested
    save(R, u32(E - 4), 'ebx', 'edi');
    c.esp = u32(E - 0xc);
    c.A(0x004027d0, team, 0);
    const v = r.ebx = c.A(0x00613a30, team), w = r.edi = c.A(0x00754740, team), q = c.A(0x00754570, team);
    let n = r.ebx = u32(div(i16(v), 100));
    if (i16(q) < i16(w)) {
      h('4458');
      m.w32(u32(E + 4), i16(w));
      n = r.ebx = u32(n - 0xa - c.ftol(0x00624479, i16(q) / i16(w) * f32(m, 0x00bf6000)));
    }
    const mid = i16(n) >= 0x1e && i16(n) <= 0x37;
    h(mid ? '448e' : '449f');
    const z = c.A(RAND, RNG, mid ? 8 : 6) + (mid ? 8 : 4);
    m.w8(u32(a), n);
    m.w8(u32(b), 0x64 - z - n);
    m.w8(u32(d), z);
  });
  // a rating s with the difference d of two figures weighed in (each a
  // figure of 007c5150's): what is added
  const weighed = (c, m, ra, s, d, f, at) => {
    const x = div(i16(div(i16(s), 5)), 40);
    m.w32(at, x);
    return c.ftol(ra, d * f * x);
  };
  const MOST = 0x00bf6004;                                                   // above it the first figure counts as 20
  // 0071ec50 (thiscall on a player's places, two bytes; another's; ret 4):
  // has he one in common with the other: both the first bit, or one of the
  // sides (bits 7 to 11) and one of the lines (bits 0 to 6)
  def(0x0071ec50, 1, 'u8', (R, t, o) => {
    const m = R.m, a = m.u16(u32(t + 4)), b = m.u16(u32(o + 4)), both = a & b;
    if ((both & 1) !== 0) return 1;
    m.w16(u32(R.sp - 4), both);
    return (both & 0xf80) !== 0 && (both & 0x7f) !== 0 ? 1 : 0;
  });
  // 006244d0 (thiscall; a player, his club, his rating, where the best
  // other rating and how many are better go; ret 0x14): the club's others
  // who can play in his place
  def(0x006244d0, 5, 'none', (R, _, p, club, mine, best, many) => {
    const m = R.m, E = R.sp, l = o => u32(E - o), D = (ecx, a, ...x) => C(R, u32(c.esp - 4 - 4 * x.length), r, a, ecx, ...x);
    p = u32(p); club = u32(club);
    save(R, l(0x30), 'ebp', 'edi');
    const r = regs(R, { ebp: 1, edi: club }), c = caller(R, l(0x38), r);
    m.w32(l(0x2c), 1);
    m.w8(l(0x2e), 0); m.w8(l(0x2d), 0);
    if (c.x(m.u32(u32(club + 0x30)), 0x1c, 1) === 0) return;                 // untested
    save(R, l(0x38), 'esi');
    c.esp = l(0x3c);
    const lg = r.esi = m.u32(u32(club + 0x30));
    if (lg === 0 || c.x(lg, 0x30) === 0) return;                             // untested
    save(R, l(0x3c), 'ebx');
    c.esp = l(0x40);
    const fig = r.ebx = c.X(lg, 0x110, club);
    if (fig === 0) return;                                                   // untested
    const part = r.esi = c.A(PART, null, m.u8(0x00d0d30c)), all = () => c.A(0x007ce5f0, m.u32(u32(part + 8)));
    if (part === 0 || m.u32(u32(part + 8)) === 0 || all() === 0) return;     // untested
    wf32(m, l(0x1c), c.under([1], () => D(all(), 0x007cb100, 1), 1));
    const placed = (o, at) => { const q = o(); return c.A(0x0071e9d0, c.under([at], () => c.X(q, 0x80)), at); };
    placed(() => c.A(0x007220f0, p), l(0x18));
    if ((m.u8(l(0x13)) & 2) !== 0) { h('459d'); m.w8(l(0x2d), 1); }
    let top = 1;
    m.w32(l(0x24), 0);
    if (m.i16(u32(club + 0x64)) > 0) {
      let i = 0;
      do {
        r.edi = club;
        const o = r.esi = c.X(u32(club + 0x5c), 0x24, i);
        if (o !== 0 && c.X(o, 0x80) !== 0 && m.u32(u32(vb(m, o, 4) + 8)) !== m.u32(u32(p + 8))) {
          const his = placed(() => c.A(0x007220f0, p), l(0x10));
          const its = c.under([his], () => placed(() => o, l(8)));
          if (c.a(0x0071ec50, its, his) !== 0 && c.x(vb(m, o, 4), 0x154) === 0) {
            h('4653');
            const pl = () => c.A(0x00722050, vb(m, o, 4));
            if (pl() === 0) return;                                          // untested
            let s = c.under([0], () => c.A(0x0076a060, pl(), 0));
            r.edi = s;
            const f = k => D(fig, 0x007c5150, c.under([k], () => c.A(SAME, vb(m, o, 4))), k);
            wf32(m, l(0x28), f(1));
            const g = f(0x11);
            if (f32(m, l(0x28)) > f32(m, MOST)) { h('46cb'); m.w32(l(0x28), 0x41a00000); }
            s = r.edi = u32(s + weighed(c, m, 0x00624713, s, g - f32(m, l(0x1c)), f32(m, l(0x28)), l(0x20)));
            if (i16(s) > i16(top)) { h('471a'); m.w32(l(0x2c), top); top = r.ebp = s; } else if (i16(s) > m.i16(l(0x2c))) { h('4729'); m.w32(l(0x2c), s); }
            r.edi = club;
            m.w32(l(0x20), i16(mine));
            if (i16(mine) * f64(m, 0x00adc648) < i16(s)) { h('4758'); m.w8(l(0x2e), m.u8(l(0x2e)) + 1); }
          }
        }
        m.w32(l(0x24), ++i);
      } while (i16(i) < m.i16(u32(club + 0x64)));
    }
    const second = m.u8(l(0x2d)) !== 0;
    if (second) h('4777');
    m.w16(u32(best), second ? m.u16(l(0x2c)) : top);
    m.w8(u32(many), m.u8(l(0x2e)));
  });
  // 00626e90 (thiscall; a player, where the three numbers go; ret 0x10):
  // his rating against the best of the club's others in his place
  def(0x00626e90, 4, 'none', (R, t, p, a, b, d) => {
    const m = R.m, E = R.sp, l = o => u32(E - o), D = (ecx, fn, ...x) => C(R, u32(c.esp - 4 - 4 * x.length), r, fn, ecx, ...x);
    p = u32(p);
    save(R, l(0x18), 'edi');
    m.w32(l(4), t);
    const r = regs(R, { edi: p }), c = caller(R, l(0x1c), r);
    if (p === 0) return;                                                     // untested
    const pl = () => c.A(0x00722050, p), his = () => c.X(vb(m, pl(), 4), 0x98);
    if (pl() === 0 || his() === 0) return;                                   // untested
    save(R, l(0x1c), 'esi');
    c.esp = l(0x20);
    const team = r.esi = his();
    if (team === 0 || m.i8(u32(team + 0x60)) <= 0 || c.X(u32(team + 0x58), 0x24, 0) === 0) return;   // untested
    save(R, l(0x20), 'ebp');
    c.esp = l(0x24);
    const club = r.ebp = c.A(0x004027d0, team, 0);
    if (club === 0) return;                                                  // untested
    const LG = () => m.u32(u32(club + 0x30));
    if (LG() === 0 || c.x(LG(), 0x1c, 1) === 0) return;                      // untested
    const lg = r.esi = LG();
    if (lg === 0 || c.x(lg, 0x30) === 0) return;                             // untested
    save(R, l(0x24), 'ebx');
    c.esp = l(0x28);
    const fig = r.ebx = c.X(lg, 0x110, club);
    if (fig === 0) return;                                                   // untested
    const S4 = u32(E + 4), part = c.A(PART, null, m.u8(0x00d0d30c)), all = () => c.A(0x007ce5f0, m.u32(u32(part + 8)));
    m.w32(S4, part);
    if (part === 0 || m.u32(u32(part + 8)) === 0 || all() === 0) return;     // untested
    const deal = r.esi = c.X(p, 0xe4, club);
    if (deal === 0 || (c.x(deal, 0x20) !== 3 && c.x(deal, 0x20) !== 1 && c.x(deal, 0x20) !== 2)) return;   // untested
    wf32(m, l(0x14), D(fig, 0x007c5150, p, 1));
    wf32(m, l(0xc), D(fig, 0x007c5150, p, 0x11));
    wf32(m, l(8), c.under([1], () => D(all(), 0x007cb100, 1), 1));
    m.w32(l(0x18), 0);
    m.w8(S4, 0);
    if (pl() === 0) return;                                                  // untested
    let s = c.under([0], () => c.A(0x0076a060, pl(), 0));
    r.esi = s;
    if (f32(m, l(0x14)) > f32(m, MOST)) { h('7057'); m.w32(l(0x14), 0x41a00000); }
    s = r.esi = u32(s + weighed(c, m, 0x006270a1, s, f32(m, l(0xc)) - f32(m, l(8)), f32(m, l(0x14)), l(0x10)));
    c.A(0x006244d0, t, p, club, s, l(0x18), S4);
    let q = m.u32(l(0x18)), di = r.edi = 0, bp = r.ebp = 0, z;
    if (i16(q) === 0) { h('70c6'); q = u32(div(i16(s), 2)); }
    const x = i16(q), y = i16(s), one = f32(m, 0x00beea68), rnd = n => c.A(RAND, RNG, u32(n));
    m.w32(l(0x14), y); m.w32(l(0x18), x);
    const some = v => { const k = i16(v) >= 0x1e && i16(v) <= 0x37; h(k ? '7197' : '7200'); return k ? rnd(8) + 8 : rnd(6) + 4; };
    const ended = () => { if (i16(bp) === 0) bp = 0x64 - z - di; else di = 0x64 - z - bp; };
    const byDi = () => {
      r.edi = u32(di);
      if (i16(di) >= 0x5a) { h('7216'); z = rnd(0x64 - i16(di)); bp = 0x64 - z - di; } else { z = some(di); ended(); }
    };
    const half = (ra, v) => div(i16(0x64 - c.ftol(ra, (one - v) * f32(m, 0x00bf6030))), 2);
    if (x > f64(m, 0x00afbe08) * y && x < f64(m, 0x00adc648) * y) {
      h('7110');
      const n = m.u8(S4);
      di = div(0x64, i8(n === 0 ? 1 : n) + 1);
      r.edi = u32(di);
      di = i32(di + c.ftol(0x00627152, (one - (x > y ? y / x : x / y)) * f32(m, 0x00ae521c)));
      byDi();
    } else if (y < x) {
      h('7161');
      bp = half(0x0062717a, y / x);
      r.ebp = u32(bp);
      if (i16(bp) >= 0x5a) { h('7236'); z = rnd(0x64 - i16(bp)); } else z = some(bp);
      ended();
    } else if (y === x) { h('715c'); z = rnd(6) + 4; ended(); } else {       // 715c: untested
      h('71ad');
      di = half(0x006271c6, x / y);
      byDi();
    }
    [[a, di], [b, bp], [d, z]].forEach(([to, v]) => m.w8(u32(to), Math.max(0, Math.min(0x64, i16(v)))));
  });
  // 0062a520 (thiscall on the managers' plans; a player, packed bytes, the
  // club's man it is about, a number; ret 0x10): the message made and sent
  def(0x0062a520, 4, 'none', (R, t, p, bits, x, n) => {
    const m = R.m, E = R.sp, l = o => u32(E - o);
    t = u32(t); p = u32(p); x = u32(x);
    const done = seh(R, E, 0x00a68908);
    try {
      save(R, l(0x68), 'ebx', 'esi');
      const r = regs(R, { ebx: 0 }), c = caller(R, l(0x70), r), MSG = l(0x54);
      m.w32(l(0x5c), t);
      m.w8(l(0x60), 0); m.w8(l(0x64), 0); m.w8(l(0x68), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(l(0x58), news);
      c.A(0x0074b770, MSG);
      const td = (o, v) => m.w32(u32(MSG + o), v), b = (o, v) => m.w8(u32(MSG + o), v);
      b(0x20, 0);
      td(0, 0x00bf4ed4); td(4, 0x00bf4ec8);
      for (const o of [0x24, 0x28, 0x2c, 0x30, 0x44, 0x3c]) td(o, 0);
      for (const o of [0x34, 0x35, 0x36, 0x40]) b(o, 0);
      m.w32(l(4), 0);
      r.esi = p;
      const four = m.u8(u32(E + 9)) === 4, who = () => c.A(0x00722030, p);
      if (four) { save(R, l(0x70), 'ebp'); c.esp = l(0x74); }
      who();
      c.A(0x007616d0, c.under([n], who), n);
      if (!four) { h('a71a'); return; }
      r.ebp = x;
      if (x === 0 || c.A(0x0074d2e0, x) === 0) return;                       // untested
      save(R, l(0x74), 'edi');
      c.esp = l(0x78);
      const club = r.edi = c.X(p, 0x90);
      if (club === 0) return;                                                // untested
      const tm = c.A(0x0074d2e0, club);
      if (tm === 0 || m.u32(u32(tm + 0x9c)) === 0) return;                   // untested
      c.A(0x0074ecf0, c.under([0], () => c.A(0x004027d0, tm, 0)), 0);
      const k = m.u8(u32(E + 0xa)), kind = k === 1 ? 0x7d : k === 0xa ? 0x7b : k === 5 ? 0x7c : 0;
      if (kind === 0) { h('a69f'); return; }                                 // untested
      h('a' + (k === 1 ? '63f' : k === 0xa ? '671' : '6a3'));
      c.A(k === 5 ? 0x00626e90 : 0x00624390, t, p, l(0x60), l(0x64), l(0x68));
      c.A(0x005676f0, MSG, club, p, x, kind, m.u32(l(0x60)), m.u32(l(0x64)), m.u32(l(0x68)), 0, 0);
      r.esi = news;
      b(0x20, 1);
      c.A(0x0064fd50, news, MSG, club, 0);
      b(0x20, 0);
      c.A(0x00650040, news, MSG, club, 5);
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT, twoGroups, decide };
  if (node) module.exports = api;
  else root.CMGameDaySe3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
