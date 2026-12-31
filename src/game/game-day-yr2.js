// W2C: the change of season (day 179 of 2004 on), the clubs' yearly money
// and names of the leagues' closing: what a club spends on its ground, its
// youth and its coaches, what it borrows and pays back, the reputation and
// the crowds after a season, the desks of a country cleared, the prize list
// of a finished competition, what a club does when a new manager comes. Ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 28).
//
// Conventions as in game-day-yr1.js.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
  const { u32, i32, i16, i8, lo, lo16, div, vb, caller, regs, seh, f64, w64, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const RNG = 0x00eee510, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, KEY = 0x00d0d30e;
  const RAND = 0x00982790, PART = 0x009824d0, NEW = 0x009740c0, FREE = 0x00a3ff52;
  const MSG = 0x0074b770, POST = 0x0064fe90, REP = 0x00754570, GROUND = 0x00755a80;
  const TEAMS = 0x00d54edc;
  // the slots of a frame
  const frame = (m, S) => ({
    w: (o, v) => m.w32(u32(S + o), u32(v)), h: (o, v) => m.w16(u32(S + o), v & 0xffff), b: (o, v) => m.w8(u32(S + o), v & 0xff),
    u: o => m.u32(u32(S + o)), i: o => m.i32(u32(S + o)), y: o => m.u8(u32(S + o)), at: o => u32(S + o),
  });
  // a message put away: its vtables back to those of its bases
  const gone = (F, o) => { F.w(o + 0xc, DATE_VT); F.w(o + 4, 0x00ab5e84); F.w(o, 0x00ab534c); };

  // ---- a list of dated entries let go ---------------------------------------------------

  // 004f4c60 (thiscall on an entry): its date let go
  def(0x004f4c60, 0, 'none', (R, t) => { R.m.w32(u32(t + 0xc), DATE_VT); });
  // 005e9a50 (thiscall on the list; the place of an entry in it; ret 4): that
  // entry deleted
  def(0x005e9a50, 1, 'none', (R, _, at0) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at0));
    save(R, E, 'esi', 'edi');
    if (x === 0) return;                                                    // untested
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at0) }));
    c.A(0x004f4c60, x);
    c.A(0x009740b0, null, x);
    m.w32(u32(at0), 0);
  });

  // ---- the prize list of a competition that is over ------------------------------------

  // 007b6340 (thiscall on a competition; a list; ret 4): the first of its
  // parts that says it is the one gives its entries
  def(0x007b6340, 1, 'u16', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x14), r), L = u32(t + 0x70);
    m.w8(u32(E - 4), 0);
    r.ebx = lo(r.ebx, 0);
    if (m.i8(u32(t + 0x78)) > 0) {
      r.edi = L;
      for (let i = 0; ;) {
        const x = r.esi = c.X(L, 0x24, m.u32(u32(E - 4)));
        if (x !== 0) {
          if (c.x(x, 0x40) !== 0) return c.A(0x007e3220, x, u32(out)) & 0xffff;
          if (c.x(x, 0x44) !== 0) { h('63ab'); return c.A(0x00819780, x, u32(out)) & 0xffff; }
        }
        r.ebx = lo(r.ebx, ++i);
        m.w8(u32(E - 4), i);
        if (i8(i) >= m.i8(u32(t + 0x78))) break;
      }
    }
    h('638c');
    return 0;
  });

  // 00819780 (thiscall on a round of several leagues; a list; ret 4)
  def(0x00819780, 1, 'u16', (R, t, out) => {
    const m = R.m, E = R.sp, n = m.u8(u32(u32(t) + 0x30));
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'edi');
    const r = regs(R, { edi: 0 }), S = u32(E - 0x18), c = caller(R, S, r);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E - 5), n); m.w8(u32(E - 4), 0);
    if (i8(n) > 0) {
      save(R, u32(E - 0x10), 'ebp', 'esi');
      r.ebp = u32(out); r.esi = u32(t + 0x28);
      for (let i = 0; ;) {
        const x = c.under([u32(out)], () => c.X(u32(t + 0x28), 0x24, m.u32(u32(E - 4))));
        r.edi = u32(r.edi + c.A(0x007e3220, x, u32(out)));
        r.ebx = lo(r.ebx, ++i);
        m.w8(u32(E - 4), i);
        if (i8(i) >= m.i8(u32(E - 5))) break;
      }
    }
    return r.edi & 0xffff;
  });

  // 007e3220 (thiscall on a league; a list; ret 4): for each of its rules of
  // kind 1 or 2 the teams of that mark, as entries of 16 bytes; the teams'
  // rows let go of what they held at +0x34
  def(0x007e3220, 1, 'u16', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x14), 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), S = u32(E - 0x24), F = frame(m, S), c = caller(R, S, r);
    const rules = () => m.u32(u32(t + 0x24)), teams = () => m.i8(u32(rules() + 0xb));
    F.w(0x1c, 0); F.b(0x13, 0); F.b(0x18, 0);
    if (m.i8(u32(rules() + 0x60)) > 0) {
      save(R, u32(E - 0x20), 'ebp');
      for (let j = 0; ;) {
        const x = r.esi = c.X(u32(rules() + 0x58), 0x24, F.u(0x18));
        if (c.x(x, 0xc) === 1 || c.x(x, 0xc) === 2) {
          const kind = c.x(x, 0xc) === 1 ? 1 : 4;
          r.ebx = lo(r.ebx, kind);
          F.w(0x14, m.u32(u32(x + 4)));
          F.w(0x20, 0);
          const add = who => {
            const e = r.esi = c.A(NEW, null, 0x10);
            return who(e);
          };
          for (let i = 0; i16(i) < teams(); i = F.u(0x20) + 1, F.w(0x20, i)) {
            const o = r.ebp = u32(i16(i) * 0x48);
            if (m.u8(u32(m.u32(u32(t + 0x1c)) + o + 0x40)) !== kind) continue;
            add(e => {
              r.ebp = m.u8(0x00d54f74) !== 0 ? m.u32(u32(m.u32(u32(t + 0x1c)) + o)) : 0;
              m.w32(e, r.ebp);
              m.w32(u32(e + 4), c.X(t, 0x34));
              m.w32(u32(e + 8), F.u(0x14));
              m.w8(u32(e + 0xc), kind === 1 ? 1 : 0);
              if (kind === 4) F.b(0x13, 1);
              c.X(out, 4, e);
              F.w(0x1c, F.u(0x1c) + 1);
            });
          }
          if (kind === 4 && F.y(0x13) === 0) {
            h('3329');
            add(e => {
              m.w32(e, 0);
              const v = c.X(t, 0x34);
              m.w32(u32(e + 8), F.u(0x14)); m.w32(u32(e + 4), v); m.w8(u32(e + 0xc), 0);
              c.X(out, 4, e);
            });
          }
        }
        j = (F.y(0x18) + 1) & 0xff;
        F.b(0x18, j);
        if (i8(j) >= m.i8(u32(rules() + 0x60))) break;
      }
    }
    const rows = m.u32(u32(t + 0x1c));
    for (let i = 0; i16(i) < teams(); i++) {
      const o = m.u32(u32(rows + i16(i) * 0x48));
      if (o !== 0) m.w32(u32(o + 0x34), 0);
    }
    return F.u(0x1c) & 0xffff;
  });

  // 0088a1f0 (thiscall on a competition; a team; ret 4): the money of a
  // season's television by the team's name and, for a big club, its crowds.
  // The steps are read from the code
  def(0x0088a1f0, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    team = u32(team);
    save(R, E, 'esi');
    const r = regs(R, { esi: team }), c = caller(R, u32(E - 4), r), OF = 0x0074d2e0;
    let v = m.i16(u32(team + 0x48));
    if (c.A(OF, team) !== 0 && m.u32(u32(c.A(OF, team) + 0xa8)) !== 0) {
      save(R, u32(E - 4), 'edi');
      r.edi = lo16(r.edi, v);
      c.esp = u32(E - 8);
      v = i32(div(m.i32(u32(c.A(OF, team) + 0xb0)), 0x55) + v);
    }
    const K = 0x0088a200;
    for (const [a, b] of [[0x41, 0x49], [0x51, 0x58], [0x60, 0x67], [0x6f, 0x76], [0x7e, 0x85], [0x8d, 0x94], [0x9c, 0xa3], [0xab, 0xb2],
      [0xba, 0xc1], [0xc9, 0xd0], [0xd8, 0xdf], [0xe7, 0xee]]) if (v > i32(imm(K + a, 4))) return u32(imm(K + b, 4));
    return u32((v > i32(imm(K + 0xf8, 4)) ? imm(K + 0x102, 4) : 0) + imm(K + 0x108, 4));
  });

  // ---- a country's desks cleared -------------------------------------------------------

  // 0040e200 (thiscall on a list's holder; a country; ret 4): its entries
  // without a club, or with one of the country, taken out
  def(0x0040e200, 1, 'none', (R, t, land) => {
    const m = R.m, E = R.sp;
    t = u32(t); land = u32(land);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { ebx: land, edi: t });
    if (land === 0) return;
    save(R, u32(E - 8), 'esi');
    const c = caller(R, u32(E - 0xc), r);
    for (let i = m.i32(u32(m.u32(t) + 8)) - 1; i > -1; i--) {
      r.esi = u32(i);
      const o = m.u32(u32(c.X(m.u32(t), 0x24, i) + 4));
      if (o === 0 || m.u32(u32(o + 0x9c)) === land) { if (o === 0) h('e227'); c.X(m.u32(t), 0x10, i, 1, 1); }
    }
  });

  // 005d1760 (thiscall on a list's holder; a country; ret 4): vf +0x18 of
  // each entry
  def(0x005d1760, 1, 'none', (R, t, land) => {
    const m = R.m, E = R.sp;
    t = u32(t); land = u32(land);
    save(R, E, 'ebx', 'ebp');
    const r = regs(R, { ebx: t, ebp: land });
    if (land === 0) return;
    save(R, u32(E - 8), 'esi');
    r.esi = 0;
    if (m.i16(u32(t + 0x10)) <= 0) return;
    save(R, u32(E - 0xc), 'edi');
    r.edi = u32(t + 8);
    const c = caller(R, u32(E - 0x10), r);
    do {
      const x = c.X(u32(t + 8), 0x24, r.esi);
      if (x !== 0) c.X(x, 0x18, land);
      r.esi = u32(r.esi + 1);
    } while (i16(r.esi) < m.i16(u32(t + 0x10)));
  });

  // 006cac50 (a season's state; ret 4): each team's entries whose vf +0x18
  // says so taken out
  def(0x006cac50, 1, 'none', (R, _, s) => {
    const m = R.m, E = R.sp, n = m.i32(u32(m.u32(m.u32(TEAMS)) + 8));
    save(R, E, 'ebp');
    if (m.u32(u32(u32(s) + 0xc)) === 0) return;
    save(R, u32(E - 4), 'ebx');
    if (n <= 0) return;
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { ebp: u32(n), ebx: 0 }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n; i++) {
      r.ebx = i;
      const L = m.u32(TEAMS);
      const x = i < m.i32(u32(L + 0x14)) ? c.X(u32(L + 0xc), 0x24, i) : i < m.i32(u32(m.u32(L) + 8)) ? c.X(m.u32(L), 0x24, i) : 0;
      let k = (m.u16(u32(x + 0xe4)) - 1) & 0xffff;
      for (r.esi = k; i16(k) >= 0; r.esi = k = (k - 1) & 0xffff) {
        const l = r.edi = u32(x + 0xdc);
        if (c.x(c.X(l, 0x24, k), 0x18) !== 0) c.X(l, 0x10, k, 1, 1);
      }
    }
  });

  // 00611ad0 (thiscall on the clubs' records; a country; ret 4): the year's
  // end of each club of the country, then its list cleared
  def(0x00611ad0, 1, 'none', (R, t, land) => {
    const m = R.m, E = R.sp;
    t = u32(t); land = u32(land);
    const done = seh(R, E, 0x00a67858);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi');
      const r = regs(R, { ebx: 0, ebp: land, esi: t }), c = caller(R, u32(E - 0x28), r);
      if (m.i32(u32(t + 0xc)) > 0) {
        save(R, u32(E - 0x24), 'edi');
        r.edi = 0;
        for (let i = 0; i < m.i32(u32(t + 0xc)); i++) {
          r.ebx = i; r.edi = u32(i * 0x44);
          const o = u32(m.u32(u32(t + 8)) + r.edi), club = m.u32(o);
          if ((club !== 0 ? m.u32(u32(club + 0x9c)) : 0) === land) c.A(0x00426450, o);
        }
        r.ebx = m.u32(u32(t + 0xc));
        r.edi = (R.regs || {}).edi;
      }
      c.esp = u32(E - 0x24);
      c.A(0x0040e200, u32(t + 0x20), land);
      if (m.u8(0x00d2434a) === 0) no(0x00611b3c);                         // (a message box)
    } finally { done(); }
  });

  // ---- a club's name and crowds after a season --------------------------------------------

  // 00420e30 (thiscall on six numbers): each drawn back by its share
  def(0x00420e30, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, K = 0x00ab6d28;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r), v0 = m.u16(t);
    r.edi = lo16(r.edi, v0);
    const step = (ra, v, k) => { m.w32(u32(E - 4), v); return (r.eax = u32(c.ftol(ra, v * f64(m, k)))); };
    const back = step(0x00420e55, 0x1e46 - i16(v0), 0x00adb330);
    r.edi = u32(r.edi - back);
    const second = m.i16(u32(t + 2));
    m.w16(t, r.edi);
    m.w16(u32(t + 2), step(0x00420e71, second, K));
    m.w16(u32(t + 4), step(0x00420e8c, m.i16(u32(t + 4)), K));
    m.w16(u32(t + 6), step(0x00420ea7, m.i16(u32(t + 6)), K));
    m.w16(u32(t + 8), step(0x00420ec2, m.i16(u32(t + 8)), K));
    m.w16(u32(t + 0xa), step(0x00420edd, m.i16(u32(t + 0xa)), K));
  });

  // 00421220, 00421280 (thiscall): the message with a text, made and put away
  def(0x00421220, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a41e98);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      c.A(MSG, t);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00adb50c); m.w32(u32(t + 4), 0x00adb500);
      c.A(0x0041e050, u32(t + 0x20));
      return t;
    } finally { done(); }
  });
  def(0x00421280, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a41e98);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      m.w32(t, 0x00adb50c); m.w32(u32(t + 4), 0x00adb500);
      m.w32(u32(E - 4), 0);
      c.A(0x00420ef0, u32(t + 0x20));
      gone(frame(m, t), 0);
    } finally { done(); }
  });
  // 0055ee00 (thiscall on it; the text, a byte; ret 8)
  def(0x0055ee00, 2, 'none', (R, t, text, b) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0041f1f0, u32(t + 0x20), u32(text));
    R.m.w8(u32(t + 0x108), b);
  });

  // 00426450 (thiscall on a club's record)
  def(0x00426450, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a42084);
    try {
      save(R, u32(E - 0x20c), 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x21c), F = frame(m, S), r = regs(R, { esi: t }), c = caller(R, S, r);
      const club = () => m.u32(t), UP = 0x00755b40, UP2 = 0x00755b10;
      const rep = () => i16(c.A(REP, club()));
      c.A(0x00421220, u32(S + 0x104));
      r.ebp = 0; r.ebx = 1;
      F.w(0x218, 0);
      if ((m.u8(0x00d4a30c) & 1) === 0) {
        m.w32(0x00d4a30c, m.u32(0x00d4a30c) | 1);
        F.b(0x218, 1);
        m.w32(0x00d4a308, c.A(PART, null, m.u8(KEY)));
        F.b(0x218, 0);
      }
      c.A(0x0041e050, u32(S + 0x1c));
      F.b(0x218, 2);
      work();
      F.b(0x218, 0);
      c.A(0x00420ef0, u32(S + 0x1c));
      F.w(0x218, NONE);
      c.A(0x00421280, u32(S + 0x104));

      function work() {
        if (club() === 0 || c.x(club(), 0x1c) !== 0) return;
        const name = r.edi = u32(t + 8);
        c.A(0x00420e30, name);
        c.A(0x00420e30, u32(t + 0x18));
        if (c.A(UP, club()) !== 0 || c.A(UP2, club()) !== 0) {
          if (m.i16(name) < 0x1964) m.w16(name, 0x1c52); else { h('651c'); c.A(0x00421710, name, 0x2ee); }
        }
        const v = m.i32(u32(t + 0x38));
        for (const o of [0x30, 0x31, 0x32, 0x33, 0x34]) m.w8(u32(t + o), 0);
        m.w32(u32(t + 0x38), c.ftol(0x0042654a, v * f64(m, 0x00ab5ec8)));
        const a = rep();
        F.w(0x10, a);
        w64(m, u32(S + 0x14), a);
        const b = rep();
        F.w(0x10, b);
        m.w32(u32(t + 0x3c), c.ftol(0x00426584, b * a * f64(m, 0x00ab6c28)));
        const lg = c.X(club(), 0x34);
        if (lg !== 0 && c.x(lg, 0x1c, 1) !== 0) {
          const said = c.a(0x00425580, t, u32(S + 0x1c), 0, 1);
          r.ebx = lo(1, said);
          const q = c.a(0x004219b0, t);
          if (q !== 0) F.b(0x10, m.u8(u32(t + 0x14)));
          if (said === 0 || q === 0) return;
          c.A(0x0055ee00, u32(S + 0x104), u32(S + 0x1c), F.u(0x10));
          c.A(POST, m.u32(0x00d4a308), u32(S + 0x104), club(), 0);
        }
        if (club() !== 0) {
          const board = m.u32(u32(club() + 0xd0));
          m.w8(u32(t + 0x40), board !== 0 ? c.X(board, 0x18) : 0);
        }
        c.A(0x00422cb0, t);
        if (club() === 0 || rep() <= 0x186a) return;
        h('663b');
        r.edi = 0;
        const o = c.A(UP, club()) || c.A(UP2, club()) || c.A(UP2, club());
        if (o !== 0) r.ebp = u32(m.i16(u32(o + 0x60)) * 0x32);
        const l = c.X(club(), 0x34);
        if (l !== 0) {
          r.edi = u32(m.i16(u32(l + 0x60)) * 0x1f4);
          if (i16(r.edi) > 0x2134) r.edi = 0x2134;
        }
        r.edi = u32(i16(r.edi) > i16(r.ebp) * 0xf ? r.edi + r.ebp * 2 : (r.ebp * 5 + 0xfa) * 2);
        const crowd = m.i32(u32(club() + 0xa8)), d = i16(r.edi);
        if (crowd > 0xa604 && d < 0x1f40) r.edi = 0x1f40;
        else if (crowd <= 0xa604 && crowd > 0x88b8 && d < 0x1d4c) r.edi = 0x1d4c;
        else if (d < 0x186a) r.edi = 0x186a;
        else if (d > 0x2710) r.edi = 0x2710;
        if (rep() <= i16(r.edi)) return;
        h('66fb');
        const less = i16(r.edi) - rep();
        F.w(0x10, less);
        r.edi = c.ftol(0x0042671d, less * f64(m, 0x00adb6f8)) & 0xffff;
        const now = c.A(REP, club());
        c.A(0x007545a0, club(), u32(now - r.edi));
      }
    } finally { done(); }
  });

  // 00422cb0 (thiscall on a club's record): its crowds (+0xa8 of the club)
  // after the season, by its place
  def(0x00422cb0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0x18), 'ebp', 'edi');
    const S = u32(E - 0x28), F = frame(m, S), r = regs(R, { ebp: t, edi: 0 }), c = caller(R, u32(E - 0x24), r);
    const club = () => m.u32(t), more = () => m.i8(u32(club() + 0x110)), crowd = () => m.i32(u32(club() + 0xa8));
    const rep = () => i16(c.A(REP, club()));
    const rand = n => c.A(RAND, RNG, u32(n));
    F.w(0x1c, t); F.w(0x18, 0); F.w(0x14, 0xf4240);
    if (m.i8(u32(club() + 0x60)) <= 0) return;
    save(R, u32(E - 0x20), 'ebx');
    const team = r.ebx = c.X(u32(club() + 0x58), 0x24, 0);
    if (team === 0) return;
    save(R, u32(E - 0x24), 'esi');
    c.esp = S;
    const lg = r.esi = c.X(club(), 0x34);
    if (lg === 0 || c.x(lg, 0x1c, 1) === 0) return;
    F.w(0x20, c.X(lg, 0x128));
    F.w(0x24, c.X(lg, 0x12c));
    const st = c.X(lg, 0x110, team);
    if (st === 0) return;
    const row = r.ebx = c.A(0x007c3e50, st, team, 0);
    if (row === 0) return;
    c.X(lg, 0xcc, NONE, 0, u32(S + 0x13));
    const at = m.i8(u32(row + 9)), size = m.i16(u32(lg + 0x60));
    r.ebx = lo(r.ebx, at);
    F.b(0x12, at);
    r.edi = u32(change());
    let v = i32(crowd() + r.edi);
    if (v < F.i(0x18)) v = F.i(0x18); else if (v > F.i(0x14)) v = F.i(0x14);
    if (v < 0x1f4) v = 0x1f4;
    const low = m.i32(u32(club() + 0xac)), top = m.i32(u32(club() + 0xb0));
    if (v < low) v = low; else if (v > top) v = top;
    m.w32(u32(club() + 0xa8), v);

    function change() {
      // the first of a top league; one that won something, high up
      const by = (n, a, b) => {
        r.ebx = lo16(r.ebx, n < 0 ? 0 : n);
        return (size + Math.max(n, 0)) * (c.A(GROUND, club()) !== 0 ? a : b);
      };
      if (at === 0 && i8(c.X(lg, 0x60)) <= 0) { h('2d84'); return by(more(), 0xc8, 0x64); }
      if ((c.A(0x00755b40, club()) !== 0 || c.A(0x00755b10, club()) !== 0) && at < 3) { h('2ddd'); return by(more() + 1, 0x7d, 0x41); }
      if (c.a(0x007b6240, lg, 0) !== 0 && at <= i8(c.A(0x007b6240, lg, 0))) {
        h('2e39');                                                        // going up
        const up = r.ebx = F.u(0x20);
        if (up === 0) return 0;
        const n = r.esi = Math.max(more(), 1), a = rep();
        F.w(0x20, n);
        const k = r.esi = u32(Math.max(i32(c.ftol(0x00422e83, a * n * f64(m, 0x00adb5f0))), 0x64));
        const d = c.A(GROUND, club()) !== 0 ? u32(rand(k) + k) : k;
        r.edi = d;
        const w = m.i16(u32(up + 0x60));
        if (w < 5) { if (crowd() < w * 0xfa) F.w(0x18, w * 0xfa); return d; }
        const b = (w - 4) * 0x2ee;
        F.w(0x20, b);
        if (crowd() < i32(c.ftol(0x00422ef6, b) + 0x3e8)) F.w(0x18, c.ftol(0x00422f17, b + f64(m, 0x00adb5e8)));
        return d;
      }
      if (c.a(0x007b62c0, lg, 0) !== 0) {
        const k = c.a(0x007b62c0, lg, 0);
        r.ebx = lo(r.ebx, k);
        if (at > i8(c.A(0x00402870, lg) - k)) {
          h('2f51');                                                      // going down
          const down = r.ebx = F.u(0x24);
          if (down === 0) return 0;
          const n = r.esi = Math.max(more(), 1), a = rep();
          F.w(0x24, n);
          let v = r.esi = u32(Math.min(i32(c.ftol(0x00422f9b, a * n * f64(m, 0x00ab6eb0))), -0x64));
          const q = rand(0x2ee);
          v = r.esi = u32(v * 2 - 0xfa - q);
          const d = r.edi = u32(rand(v) + v);
          const w = m.i16(u32(down + 0x60));
          if (w > 7) { if (crowd() > w * 0xbb8) F.w(0x14, w * 0xbb8); else if (crowd() > w * 0x7d0) F.w(0x14, w * 0x7d0); }
          return d;
        }
      }
      const n = i16(more() + 1);
      r.edi = lo16(r.edi, n);
      let ten = n > 0;
      if (!ten) { r.ebx = lo16(r.ebx, size); ten = rep() > i16(size * 0x1f4); }
      if (ten) ten = c.A(GROUND, club()) !== 0;
      let d = r.edi = rand(size * n * (ten ? 0xa : 5));
      const now = crowd(), most = now * f64(m, 0x00adb5e0);
      F.w(0x24, now); F.w(0x20, d);
      r.ebp = u32(now);
      if (i32(d) > most) d = r.edi = u32(c.ftol(0x0042309f, most));
      if (size < 5) { if (now < size * 0xfa) F.w(0x18, size * 0xfa); }
      else if (now < size * 0x2ee - 0x7d0) {
        F.w(0x24, size * 0x2ee);
        F.w(0x18, c.ftol(0x004230ed, size * 0x2ee + f64(m, 0x00adb5e8)));
      }
      if (size > 0xc) { if (now > size * 0x1388) F.w(0x14, size * 0x1388); else if (now > size * 0xbb8) F.w(0x14, size * 0xbb8); }
      r.ebp = t;
      return d;
    }
  });

  // ---- small parts of the clubs' money --------------------------------------------------------

  // 0054ca00, 0054cbd0, 0054b980, 0054c180: the fields of its messages
  def(0x0054ca00, 2, 'none', (R, t, a, b) => { R.m.w8(u32(u32(t) + 0x20), a); R.m.w8(u32(u32(t) + 0x21), b); });
  def(0x0054cbd0, 3, 'none', (R, t, club, sum, all) => {
    const F = frame(R.m, u32(t));
    F.w(0x20, club); F.w(0x28, sum); F.b(0x24, all);
  });
  def(0x0054b980, 6, 'none', (R, t, club, a, b, x, y, z) => {
    const E = R.sp, F = frame(R.m, u32(t));
    save(R, E, 'esi');
    F.w(0x20, club); F.w(0x28, b); F.b(0x2e, z); F.w(0x24, a); F.b(0x2c, x); F.b(0x2d, y);
    F.h(0x30, u32(club) !== 0 ? caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(REP, u32(club)) : 0);
  });
  def(0x0054c180, 6, 'none', (R, t, club, kind, n, months, host, x) => {
    const m = R.m, E = R.sp, F = frame(m, u32(t));
    save(R, E, 'esi');
    F.w(0x20, club); F.b(0x28, kind); F.w(0x2c, n);
    F.w(0x24, u32(club) !== 0 ? caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(GROUND, u32(club)) : 0);
    F.w(0x30, months); F.w(0x34, host); F.w(0x38, x & 0xff);
    F.w(0x3c, u32(host) !== 0 ? m.u32(u32(u32(host) + 0x3c)) : 0);
  });
  // 005e2030, 005e1f60: two messages made
  def(0x005e2030, 0, 'u32', (R, t) => {
    const E = R.sp, F = frame(R.m, u32(t));
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(MSG, u32(t));
    F.w(0x20, 0); F.w(0x24, 0); F.w(0x28, 0); F.b(0x2c, 0); F.b(0x2d, 0);
    F.w(0, 0x00bee35c); F.w(4, 0x00bee350);
    return u32(t);
  });
  def(0x005e1f60, 0, 'u32', (R, t) => {
    const E = R.sp, F = frame(R.m, u32(t));
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(MSG, u32(t));
    F.w(0x20, 0); F.w(0x24, 0); F.w(0x28, 0); F.w(0x2c, 0);
    F.w(0, 0x00bee20c); F.w(4, 0x00bee1fc); F.w(0x30, 0x64);
    return u32(t);
  });
  // 00753fd0 (thiscall on a club; a level; ret 4)
  def(0x00753fd0, 1, 'none', (R, t, v) => { for (const o of [0xa0, 0xa1, 0xa4]) R.m.w8(u32(u32(t) + o), v); });
  // 005e2260, 005e22a0 (thiscall on a ground; a number; ret 4): seats, and
  // standing places, more or fewer
  def(0x005e2260, 1, 'none', (R, t, n) => {
    const m = R.m, E = R.sp, all = u32(u32(t) + 0x28), seats = u32(u32(t) + 0x2c);
    n = i32(n);
    if (n <= 0) { n = Math.min(n, m.i32(seats)); save(R, E, 'esi'); }
    m.w32(all, m.u32(all) + n); m.w32(seats, m.u32(seats) + n);
  });
  def(0x005e22a0, 1, 'none', (R, t, n) => {
    const m = R.m, E = R.sp, all = u32(u32(t) + 0x28);
    n = i32(n);
    if (n <= 0) { save(R, E, 'esi', 'edi'); n = Math.min(n, i32(m.i32(all) - m.i32(u32(u32(t) + 0x2c)))); }
    m.w32(all, m.u32(all) + n);
  });
  // 005e4280 (thiscall on the money's manager; one of its debts; ret 4)
  def(0x005e4280, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp, L = () => m.u32(u32(u32(t) + 0x1c));
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: u32(t), esi: 0 }), c = caller(R, u32(E - 0xc), r);
    if (m.i32(u32(L() + 8)) <= 0) return;
    save(R, u32(E - 8), 'ebx');
    r.ebx = u32(x);
    for (let i = 0; i < m.i32(u32(L() + 8)); i++) {
      r.esi = i;
      if (c.X(L(), 0x24, i) === u32(x)) { c.X(L(), 0x10, i, 1, 1); return; }
    }
  });
  // 005e3810 (thiscall): a work on a ground, made
  def(0x005e3810, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a6298b), F = frame(m, t);
    try {
      save(R, u32(E - 0x18), 'ebx', 'esi');
      const S = u32(E - 0x20), c = caller(R, S, regs(R, { ebx: 0, esi: t }));
      m.w32(u32(S + 8), t);
      F.w(0xc, DATE_VT); F.h(0x12, 0x76c); F.h(0x10, 0);
      m.w32(u32(E - 4), 0);
      F.w(0x14, 0); F.w(0x28, 0); F.w(0, 0); F.w(4, 0); F.b(9, 0); F.b(0xa, 0);
      m.w32(u32(S + 0xc), DATE_VT);
      c.A(0x009773e0, u32(S + 0xc), 0x17, 6, 0x7b3, 0);
      F.h(0x12, m.u16(u32(S + 0x12))); F.h(0x10, m.u16(u32(S + 0x10)));
      F.b(8, 0); F.b(0x1c, 0); F.w(0x20, 0); F.w(0x24, 0); F.w(0x2c, 0);
      return t;
    } finally { done(); }
  });
  // 0077ad50 (thiscall on a club's money): the sponsor's sum; 1 with a new
  // contract
  def(0x0077ad50, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    const club = m.u32(u32(t + 8)), r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    if (club === 0) return 0;
    save(R, u32(E - 4), 'esi');
    const s = r.esi = m.u32(u32(club + 0xd4));
    if (s === 0) return 0;
    const y = m.u16(u32(s + 0xe)), now = m.u16(u32(DATE + 6));
    const old = y < now || (y === now && m.i16(u32(s + 0xc)) < m.i16(u32(DATE + 4)));
    if (old) c.A(0x007a55c0, s, club, DATE);
    c.X(t, 0x90, m.u32(u32(s + 4)));
    return old ? 1 : 0;
  });
  // 0077caf0 (thiscall on a club's money): the next level of its youth
  def(0x0077caf0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'edi');
    const club = m.u32(u32(t + 8)), n = m.i8(u32(club + 0xa4));
    if (n === 0x14 || club === 0) return;
    save(R, u32(E - 8), 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xc), r);
    const to = n < 6 ? [0xa, 0xc350] : n < 0xa ? [0xf, 0x186a0] : n < 0xf ? [0x13, 0x3d090] : n < 0x14 ? [0x14, 0x7a120] : null;
    if (to) { r.esi = to[1]; c.A(0x00753fd0, club, to[0]); } else { h('cb7a'); r.esi = t; }      // untested: (what lay there)
    c.X(t, 0x68, r.esi);
  });
  // 00755a50 (thiscall on a club; a ground; ret 4): its first team plays there
  def(0x00755a50, 1, 'none', (R, t, g) => {
    const m = R.m, E = R.sp, n = m.i8(u32(u32(t) + 0x60)), r = regs(R, {}), c = caller(R, E, r);
    if (n === 0) return;
    const x = n > 0 ? c.X(u32(u32(t) + 0x58), 0x24, 0) : 0;
    c.esp = u32(E + 8);
    c.A(0x0074f1a0, x, u32(g));
  });

  // 005e5040 (thiscall on the money's manager; a club; ret 4): the ground of
  // another club that suits it best meanwhile
  def(0x005e5040, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'edi');
    const S = u32(E - 0x18), F = frame(m, S), r = regs(R, { ebx: 0, ebp: club, edi: 0 }), c = caller(R, S, r);
    F.w(0x10, t); F.w(0xc, 0);
    F.w(0x1c, c.A(GROUND, club));
    if (c.A(0x00755a00, club) === 0) { h('5088'); return 0; }
    const L = m.u32(0x00d54f20);
    F.w(0x14, L);
    if (L === 0) no(0x005e5079);
    if (m.i32(u32(m.u32(L) + 8)) > 0) {
      save(R, S, 'esi');
      c.esp = u32(S - 4);
      for (let i = 0; i < m.i32(u32(m.u32(L) + 8)); i++) {
        r.edi = i;
        const g = r.esi = c.X(m.u32(L), 0x24, i);
        if (g === 0) no(0x005e50c6);
        if (g === F.u(0x1c)) continue;
        const v = c.A(0x005e2c70, u32(t), g, club);
        if (i32(v) > i32(r.ebx)) { F.w(0xc, g); r.ebx = v; }
      }
    }
    return F.u(0xc);
  });
  // 005e2c70 (a ground, a club; ret 8): how well it suits: its size for the
  // club's name, the way there, a rival's
  def(0x005e2c70, 2, 'u32', (R, t, g, club) => {
    const m = R.m, E = R.sp;
    g = u32(g); club = u32(club);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'esi', 'edi');
    m.w8(u32(E - 1), 0); m.w8(u32(E - 2), 0);
    if (g === 0 || club === 0) return 0;
    save(R, u32(E - 0xc), 'ebp');
    const r = regs(R, { esi: g, edi: club, ebp: m.u32(u32(club + 0x9c)) }), c = caller(R, u32(E - 0x10), r);
    if (c.A(0x007935a0, g) !== r.ebp) return 0;
    save(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x14);
    const home = c.A(0x00755a00, club), there = r.ebp = m.u32(u32(g + 0x20));
    r.ebx = home;
    if (there === 0) return 0;
    const same = home === there;
    if (same) m.w8(u32(E - 1), 1);
    const owner = m.u32(u32(g + 0x3c)), rival = owner !== 0 && c.a(0x007558c0, club, owner) !== 0;
    if (rival) m.w8(u32(E - 2), 1);
    const rep = () => i16(c.A(REP, club)), size = () => m.i32(u32(g + 0x28)), K = 0x00adb5c8;
    const far = (ra, v, f) => { r.esi = u32(v); m.w32(u32(E + 4), v); return i32(c.ftol(ra, f(v * f64(m, K)))); };
    let v;
    if (rep() > 0x1a5e) {
      v = size();
      if (v < 0x61a8) v = 0; else if (v > 0x9c40) v = far(0x005e2d36, v - 0x9c40, x => f64(m, 0x00bee880) - x);
    } else if (rep() > 0x128e) {
      v = size();
      if (v < 0x3a98) v = 0;
      else if (v > 0x88b8) v = far(0x005e2d83, v - 0x88b8, x => f64(m, 0x00bee878) - x);
      else if (v > 0x4e20) v = far(0x005e2dae, v - 0x4e20, x => x + f64(m, 0x00bee870));
    } else {
      const better = rep() > 0xbb8;
      v = size();
      if (v > (better ? 0x4e20 : 0x3a98)) v = 0; else if (v > (better ? 0x3a98 : 0x2710)) v = better ? 0x3a98 : 0x2710;
    }
    r.esi = u32(v);
    m.w32(u32(E + 4), v);
    const by = (ra, k) => { v = i32(c.ftol(ra, v * f64(m, k))); r.esi = u32(v); };
    if (same && !rival) { by(0x005e2e21, 0x00adb650); return u32(v); }
    if (same) { h('2e0e'); by(0x005e2e60, 0x00ab6d30); m.w32(u32(E + 4), v); }
    else {
      const d = i32(c.A(0x00781960, home, there));
      if (d > 0x14) { v = 0; r.esi = 0; } else if (d > 0xa) by(0x005e2e60, 0x00ab5ec8); else if (d > 0) by(0x005e2e60, 0x00ab6d28);
      if (d > 0) m.w32(u32(E + 4), v);
    }
    if (rival) by(0x005e2e7d, 0x00ab6c28);
    return u32(v);
  });

  // 005e5100 (thiscall on the money's manager; a club, seats more, standing
  // places more, three marks; ret 0x18): works on its ground begun, a ground
  // for the time being, the news of it
  def(0x005e5100, 6, 'u8', (R, t, club, seats, stand, x9, xa, x8) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a62a49);
    try {
      save(R, u32(E - 0x70), 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x80), F = frame(m, S), r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      F.w(0x18, t); F.w(0x20, DATE_VT); F.h(0x26, 0x76c); F.h(0x24, 0);
      F.w(0x7c, 0);
      c.A(MSG, u32(S + 0x34));
      F.w(0x34, 0x00bee5fc); F.w(0x38, 0x00bee5f0);
      F.b(0x7c, 1);
      if ((m.u8(0x00d515e0) & 1) === 0) {
        m.w32(0x00d515e0, m.u32(0x00d515e0) | 1);
        F.b(0x7c, 2);
        m.w32(0x00d515dc, c.A(PART, null, m.u8(KEY)));
        F.b(0x7c, 1);
      }
      r.ebp = club;
      F.b(0x10, 0); F.w(0x14, 0);
      const g = r.edi = c.A(GROUND, club);
      if (g === 0) { h('56f7'); return 0; }
      const p = c.A(NEW, null, 0x30);
      F.w(0x1c, p); F.b(0x7c, 3);
      const o = r.esi = p !== 0 ? c.A(0x005e3810, p) : 0;
      F.b(0x7c, 1);
      if (o === 0) return 0;
      const O = frame(m, o), G = frame(m, g), total = i32(i32(seats) + i32(stand));
      O.w(0, seats); O.w(0x18, 0);
      r.ebx = lo(0, x8);
      O.b(9, x9);
      F.w(0x90, total);
      O.w(4, stand); O.w(0x14, club); O.w(0x28, g); O.b(0xa, xa); O.b(8, x8);
      const size = G.i(0x28), rand = n => c.A(RAND, RNG, n);
      // room lost while the works go on: of the seats, of the rest
      const less = (ra1, ra2) => {
        const part = (n, ra) => {
          const q = rand(0xf);
          F.w(0x90, q);
          return u32(c.ftol(ra, i32(n) * (q * f64(m, 0x00be8af8) + f64(m, 0x00adb640))));
        };
        if (G.u(0x2c) !== 0) {
          const v = part(G.u(0x2c), ra1);
          O.w(0x24, v);
          r.ebx = lo(r.ebx, 1);
          F.b(0x10, 1);
          c.A(0x005e2260, g, u32(-v));
        } else { O.w(0x20, 0); r.ebx = lo(r.ebx, 1); }
        const d = u32(G.u(0x28) - G.u(0x2c));
        F.w(0x94, d);
        if (d === 0) { O.w(0x20, 0); return; }
        const v = part(d, ra2);
        O.w(0x20, v);
        F.b(0x10, 1);
        c.A(0x005e22a0, g, u32(-v));
      };
      let days;
      const host = () => { r.ebp = days; const a = c.A(0x005e5040, t, club); F.w(0x14, a); return a; };
      if (total > size * f64(m, 0x00ab5ec8)) {
        h('5241');
        days = rand(0x96) + 0xaf;
        const a = host();
        if (a === 0) less(0x005e52ab, 0x005e530c);
        else {
          h('532e');
          r.edi = club; r.ebx = lo(r.ebx, 1);
          O.b(0x1c, 1);
          O.w(0x28, c.A(GROUND, club));
          c.A(0x00755a50, club, a);
        }
      } else if (total > size * f64(m, 0x00ab6c28)) {
        h('536c');
        r.ebp = days = rand(0x3c) + 0x96;
        less(0x005e53b6, 0x005e541b);
      } else if (total > size * f64(m, 0x00adb5d8)) {
        h('544c');
        r.ebp = days = rand(0x3c) + 0x64;
        less(0x005e548f, 0x005e54f4);
      } else if ((xa & 0xff) !== 0) {
        h('5512');
        days = rand(0x96) + 0x145;
        r.ebx = lo(r.ebx, 1);
        O.b(0x1c, 1);
        if (host() === 0) less(0x005e557d, 0x005e55de);
      } else {
        h('55f1');
        days = rand(0x2d) + 0x1e;
        r.ebx = lo(r.ebx, 1);
      }
      r.ebp = days = Math.max(days, 0x1e);
      const months = r.edi = div(days, 0x1e);
      const d = c.A(0x00995c20, DATE, u32(S + 0x28), days);
      const y = m.u16(u32(d + 6)), w = m.u16(u32(d + 4));
      F.h(0x24, w); O.h(0x12, y); O.h(0x10, w); F.h(0x26, y);
      let n;
      if (O.y(0xa) !== 0) { F.b(0x90, 9); n = 0; }
      else if (O.y(9) !== 0) { F.b(0x90, 6); n = 0; }
      else if (O.y(8) !== 0) { n = O.u(0); F.b(0x90, 3); }
      else if ((n = O.u(0)) !== 0) F.b(0x90, 1);
      else if ((n = O.u(4)) !== 0) F.b(0x90, 2);
      else { r.ebp = 0; h('5691'); return 0; }                            // untested
      r.ebp = n;
      c.X(m.u32(u32(t + 0x18)), 4, o);
      r.esi = club;
      c.A(0x0054c180, u32(S + 0x34), club, F.u(0x90), n, months, F.u(0x14), F.u(0x10));
      c.A(POST, m.u32(0x00d515dc), u32(S + 0x34), club, 0);
      return 1;
    } finally { done(); }
  });

  // ---- a club's year ---------------------------------------------------------------------------

  // 005e6500 (thiscall on the money's manager; a club; ret 4): what the
  // board does with the money at a season's end: its youth and training, its
  // ground, its debts, its owner's share. T: esp after the push of ebx
  def(0x005e6500, 1, 'none', (R, t, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a62b17);
    try {
      save(R, u32(E - 0xf4), 'ebp', 'esi', 'edi');
      const S = u32(E - 0x100), T = u32(S - 4), F = frame(m, T);
      const r = regs(R, { ebp: 0 }), c = caller(R, S, r);
      const MSG1 = u32(T + 0x78), MSG2 = u32(T + 0x54), MSG3 = u32(T + 0xcc), MSG4 = u32(T + 0x9c), LIST = u32(T + 0x28);
      const post = msg => c.A(POST, m.u32(0x00d515e4), msg, club, 0);
      F.w(0x38, t); F.w(0x40, 0);
      c.A(MSG, MSG1);
      F.w(0x78, 0x00bee66c); F.w(0x7c, 0x00bee660);
      F.w(0x100, 0); F.b(0x48, 0); F.b(0x4c, 0); F.w(0x24, 0);
      c.A(MSG, MSG2);
      F.w(0x54, 0x00bee6dc); F.w(0x58, 0x00bee6d0);
      F.b(0x100, 1);
      c.A(MSG, MSG3);
      F.w(0xcc, 0x00bee7bc); F.w(0xd0, 0x00bee7b0);
      if ((m.u8(0x00d515e8) & 1) === 0) {
        m.w32(0x00d515e8, m.u32(0x00d515e8) | 1);
        F.b(0x100, 3);
        m.w32(0x00d515e4, c.A(PART, null, m.u8(KEY)));
      }
      F.b(0x50, 0); F.w(0x2c, 0); F.w(0x30, 0); F.w(0x28, 0x00bec2b0); F.w(0x34, 0);
      const f = r.esi = m.u32(u32(club + 0xd0));
      r.edi = club;
      F.b(0x100, 4); F.b(0x1f, 0);
      if (c.x(f, 0x14) !== 1) { h('7382'); F.w(0x30, 0); F.w(0x34, 0); F.w(0x28, 0x00bec284); return; }
      const man0 = m.u32(u32(club + 0xb4));
      if (man0 !== 0) F.w(0x40, c.A(0x00722010, vb(m, man0, 4)));
      save(R, S, 'ebx');
      c.esp = T;
      const cash = () => i32(c.X(f, 0x44)), rep = () => i16(c.A(REP, club)), level = () => i8(c.A(0x00754060, club));
      const pay = v => c.X(f, 0x68, u32(v)), rand = n => c.A(RAND, RNG, n);
      const g = r.ebx = c.A(GROUND, club), G = frame(m, g);
      F.w(0x14, g);
      const full = c.x(f, 0xdc);
      F.b(0x13, full);
      if (full !== 0) c.X(f, 0xe4);
      if (g !== 0 && mayBuild()) ground();
      youth();
      owner();
      const p = F.u(0x2c);
      r.esi = 0;
      F.w(0x28, 0x00bec2b0);
      c.esp = S;
      if (p !== 0) { c.A(FREE, null, p); F.w(0x2c, 0); }
      F.w(0x30, 0); F.w(0x34, 0); F.w(0x28, 0x00bec284);

      function mayBuild() {
        const OK = 0x00757250;
        if (c.a(OK, club) === 0 && c.X(club, 0x34) !== 0) { c.X(f, 0x44); return false; }
        return c.a(OK, club) !== 0 && c.X(club, 0x34) !== 0;
      }

      // its training ground, then more seats or a new ground
      function ground() {
        if (cash() > 0xb71b0 && i8(c.A(0x0077c090, f)) > 0xa) {
          h('66b0');
          pay(0xa - i8(c.A(0x0077c090, f)) * 0x2710);
          c.A(0x0077c060, f, 0xa);
        }
        training();
        r.ebx = g;
        if (cash() > 0x7270e0 && rep() > 0x128e && G.i(0x28) > 0x61a8 && ((G.y(0x38) >> 1) & 1) === 0) {
          h('68a7');
          F.b(0x4c, 1);
          pay(0x16e360);
          return works();
        }
        if (cash() > 0x47868c0 && rep() > 0x2422 && G.i(0x28) > 0xe09c && level() === 0x14 && (G.y(0x38) & 1) === 0) {
          h('68f2');
          F.b(0x48, 1);
          pay(0x7270e0);
          return works();
        }
        if (full === 0) {
          const OWN = 0x00755ab0;
          if (c.A(OWN, club) === 0 || c.x(vb(m, c.A(OWN, club), 4), 0x140) === 0 || cash() <= 0x7270e0) return;
          r.ebx = u32(rep() * 0x3e8);
          r.ebx = u32(r.ebx + c.X(f, 0x44));
          if (i32(r.ebx) <= 0xbebc20) return;
          h('6977');
          r.ebx = g;
        }
        F.w(0x3c, 0);
        const crowd = crowds(), size = G.i(0x28);
        F.w(0x14, crowd);
        F.w(0x18, size);
        if (size > 0x1e848 && size === G.i(0x2c)) { h('6a39'); return tell(); }
        if (full === 0 && !(size * f64(m, 0x00beeb88) < fild20(size, crowd)) && !crowded(size, crowd)) return seated(size, crowd);
        return m.u8(u32(club + 0xa3)) === 1 ? sitting(size) : wider(size);
      }
      function fild20(size, crowd) { F.w(0x20, size); return crowd; }
      function crowded(size, crowd) {
        const v = rep();
        F.w(0x20, v);
        if (i32(c.ftol(0x005e6a87, v * f64(m, 0x00bee8e8))) <= size || rep() <= 0x109a) return false;
        h('6a9a');
        F.w(0x18, size);
        return crowd > i32(c.ftol(0x005e6ab0, size * f64(m, 0x00ab6d28)));
      }
      // the crowds of a season, by its league's row
      function crowds() {
        const team = c.A(0x004027f0, club);
        F.w(0x20, team);
        const lg = c.X(club, 0x34);
        F.w(0x14, lg);
        if (team === 0 || lg === 0 || c.x(lg, 0x1c, 1) === 0) return 0x30d4;
        F.w(0x3c, lg);
        const st = c.X(lg, 0x110, team), row = st !== 0 ? c.A(0x007c3e50, st, team, 0) : 0;
        if (row === 0) return 0x30d4;
        const n = m.i8(u32(row + 0xb));
        if (n !== 0) return div(m.i32(u32(row + 0xc)), n);
        h('69f7');
        const v = rep();
        F.w(0x20, v);
        return i32(c.ftol(0x005e6a1a, v * f64(m, 0x00ab6d20) + f64(m, 0x00ab6d18)));
      }
      function training() {
        const OWN = 0x00755ab0;
        if (c.A(OWN, club) === 0 || c.x(vb(m, c.A(OWN, club), 4), 0x140) !== 0 || level() >= 0x14) return;
        const v = rep();
        F.w(0x20, v);
        r.ebx = u32(i8(c.ftol(0x005e6734, v * f64(m, 0x00beeb90))) + 8);
        if (level() >= i32(r.ebx) || cash() <= 0x225510) return;
        r.ebx = u32(i8(c.X(c.A(OWN, club), 0x50)));
        if (i32(r.ebx) <= i32(rand(0x28))) return;
        h('6783');
        r.ebx = u32(level() * 0xc350 + 0x124f8);
        const UP = 0x00753ff0;
        if (level() < 0x14) c.A(UP, club, 1);
        pay(r.ebx);
        if ((level() < 0x14 && rep() > 0x203a) || (level() < 0x14 && cash() > 0xe4e1c0)) {
          h('67e6');
          r.ebx = Math.max(0x44aa20 - level() * 0x30d40, 0xf4240);
          c.A(0x00753fd0, club, 0x14);
          pay(r.ebx);
        } else if ((level() < 0x10 && rep() > 0x1482) || (level() < 0x14 && rep() > 0x1c52)) {
          h('684d');
          r.ebx = u32(level() * 0xc350 + 0x124f8);
          c.A(UP, club, 1);
          pay(r.ebx);
        }
      }
      // the works begun, or the news that nothing comes of it
      function works() {
        if (c.a(0x005e5100, t, club, r.ebp, F.u(0x24), F.u(0x4c), F.u(0x48), F.u(0x50)) === 0) tell();
      }
      function tell() { c.A(0x0054ca00, MSG2, 2, 0); post(MSG2); }
      const FIVE = v => div(v, 0x1f4) * 0x1f4;
      // standing places made into seats
      function seated(size, crowd) {
        const lg = F.u(0x3c);
        if (lg === 0 || cash() <= 0x4c4b40) return;
        F.w(0x18, size);
        if (crowd <= i32(c.ftol(0x005e6aee, size * f64(m, 0x00ab6d28))) || i8(c.X(lg, 0x60)) > 0) return;
        r.ebp = lo16(r.ebp, m.u16(u32(lg + 0x60)));
        if (i32(rand(0x14)) + 5 >= i16(r.ebp)) return;
        const rest = i32(G.i(0x28) - G.i(0x2c));
        if (rest <= 0) return;
        h('6b39');
        const v = cash();
        F.w(0x18, v);
        const n = Math.min(FIVE(div(i32(c.ftol(0x005e6b53, v * f64(m, 0x00ab6eb0))), 0x4b)), rest);
        r.ebp = u32(n);
        if (n < 0x1f4) {
          if (G.i(0x28) >= 0xafc8) return;
          h('6bde');
          G.w(0x34, G.u(0x34) + 0x5dc);
          return tell();
        }
        pay((div(n, 0x3e8) + 1) * 0xc350 + n * 0x4b);
        F.b(0x50, 1);
        works();
      }
      // more places to stand
      function wider(size) {
        let n = 0x5208;
        if (cash() <= 0x1312d00) {
          const v = cash();
          F.w(0x18, v);
          n = div(i32(c.ftol(0x005e6c26, v * f64(m, 0x00ab6eb0))), 0x32);
        }
        n = FIVE(n);
        F.w(0x24, n);
        if (size + n > G.i(0x34)) { n = Math.max(G.i(0x34) - size, 0); F.w(0x24, n); }
        const half = Math.min(div(size, 2), 0x4e20);
        if (n > half) { n = half; F.w(0x24, n); }
        if (n >= 0x3e8) {
          h('6c9b');
          r.ebx = u32(n);
          pay(((div(n, 0x3e8) + 1) * 0x3e8 + n) * 0x32);
          return works();
        }
        if (size < 0xa604) {
          h('6daf');
          const v = G.i(0x34) + 0x5dc;
          G.w(0x34, v);
          if (size > v) G.w(0x34, v - size + v);
        }
        if (full !== 0) tell();
      }
      // more seats
      function sitting(size) {
        let n = 0x3e80;
        if (cash() <= 0x1312d00) {
          const v = cash();
          F.w(0x18, v);
          n = div(i32(c.ftol(0x005e6e18, v * f64(m, 0x00adb5f0))), 0x7d);
        }
        n = FIVE(n);
        if (size + n > G.i(0x34)) n = Math.max(G.i(0x34) - size, 0);
        n = Math.min(n, Math.max(Math.min(div(size, 2), 0x4e20), 0x3e8));
        r.ebp = u32(n);
        if (n >= 0x3e8) {
          h('6ea0');
          pay(((div(n, 0x3e8) + 1) * 0x1770 + n) * 0x7d);
          return works();
        }
        if (size < 0xafc8) {
          h('6ed3');
          const v = G.i(0x34) + 0xbb8;
          G.w(0x34, v);
          if (size > v) G.w(0x34, v - size + v + 0xbb8);
        }
        if (full !== 0) tell();
      }

      // its youth
      function youth() {
        if (c.x(f, 0xf4) === 0) return;
        h('6d1e');
        c.X(f, 0x100);
        const v = rep();
        r.ebx = u32((0x1f4 - v) * 0x1f4);
        if (i32(c.X(f, 0x28)) > i32(r.ebx)) {
          c.A(MSG, MSG4);
          F.w(0x9c, 0x00bee58c); F.w(0xa0, 0x00bee580);
          F.b(0x100, 5);
          c.A(0x0077caf0, f);
          c.A(0x0054c670, MSG4, club, 8, NONE);
        } else {
          h('6f27');
          c.A(MSG, MSG4);
          F.w(0x9c, 0x00bee6dc); F.w(0xa0, 0x00bee6d0);
          F.b(0x100, 6);
          c.A(0x0054ca00, MSG4, 8, 1);
        }
        post(MSG4);
        F.b(0x100, 4);
      }

      // what is left: debts paid back, else a share taken out
      function owner() {
        r.ebx = u32(Math.max(rep() * 0x1f40, 0x7a120));
        if (cash() > i32(r.ebx) && (m.u8(u32(club + 0xa5)) & 1) !== 0) {
          h('6fb1');
          const k = rep() < 0xfa0 ? 0x5dc : 0x7d0;
          r.ebp = u32(rand(0x1f5) + k);
          r.ebp = u32(Math.max(i32(r.ebp) * rep(), 0xc350));
          return debts();
        }
        const man = F.u(0x40);
        r.ebx = man;
        let v;
        if (man !== 0) {
          h('70ea');
          v = (7 - i8(c.X(vb(m, man, 4), 0x16c))) * 3;
          r.ebp = u32(v);
          v = (v - i8(c.X(man, 0x4c))) * 5;
          r.ebp = u32(v);
          v = Math.max(v + rep(), 0x1f4);
        } else v = rep();
        r.ebp = u32(v);
        if (cash() > v * 0x1770) {
          h('7157');
          const k = rep() < 0xfa0 ? 0x3e8 : 0x5dc;
          r.ebp = u32(rand(0x1f5) + k);
          r.ebp = u32(i32(r.ebp) * rep());
          return share(0x005e71df);
        }
        const now = cash();
        r.ebp = u32(v * 0xbb8);
        if (now <= i32(r.ebp)) return;
        h('7224');
        const k = rep() < 0xfa0 ? 0x1f4 : 0x2ee;
        r.ebp = u32(rep() * k);
        debts();
      }
      function debts() {
        c.A(0x005e4200, t, club, LIST);
        if (F.u(0x30) !== 0) {
          let sum = r.ebx = 0;
          F.w(0x14, 0);
          for (let i = 0; i < F.i(0x30); F.w(0x14, ++i)) {
            const x = c.X(LIST, 0x24, i), v = i32(m.i32(u32(x + 4)) + sum);
            if (v >= i32(r.ebp)) continue;
            r.ebx = u32(sum = v);
            F.b(0x1f, 1);
            c.A(0x005e4280, t, x);
          }
          if (F.y(0x1f) !== 0) {
            h('7073');
            F.b(0x20, F.u(0x30) !== 0 ? 1 : 0);
            c.X(f, 0x50, sum);
            c.A(0x0054cbd0, MSG3, club, sum, F.u(0x20));
            post(MSG3);
            return;
          }
        }
        share(0x005e7325);
      }
      function share(ra) {
        const v = i32(c.A(0x005e1ef0, u32(f + 0x13c)));
        F.w(0x18, v);
        w64(m, u32(T + 0x40), v);
        const n = rand(0x19) + 1;
        F.w(0x18, n);
        const s = Math.min(i32(c.ftol(ra, n * f64(m, 0x00be8af8) * v)), i32(r.ebp));
        r.ebp = u32(s);
        if (s <= 0) return;
        h('7331');
        c.X(f, 0x5c, s);
        c.A(0x007852e0, MSG1, s);
        post(MSG1);
      }
    } finally { done(); }
  });

  // 005e9560 (thiscall on the money's manager; a country; ret 4): the year of
  // each of its clubs, then the news of a new sponsor and of the money
  def(0x005e9560, 1, 'none', (R, t, land) => {
    const m = R.m, E = R.sp;
    t = u32(t); land = u32(land);
    const done = seh(R, E, 0x00a62c20);
    try {
      const S = u32(E - 0xa0), F = frame(m, S), clubs = () => m.u32(m.u32(u32(t + 8)));
      F.w(0x10, 0); F.w(0x14, 0);
      const n = m.i32(u32(clubs() + 8));
      save(R, u32(E - 0x90), 'ebx');
      const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
      F.w(0x1c, t); F.w(0x20, n); F.w(0x18, 0);
      if (n <= 0) return;
      save(R, u32(E - 0x94), 'ebp', 'esi', 'edi');
      for (let i = 0; i < n; F.w(0x18, ++i)) one(i);

      function one(i) {
        if (i >= m.i32(u32(clubs() + 8))) return;
        const x = r.esi = c.X(clubs(), 0x24, i);
        if (x === 0 || m.u32(u32(x + 0x9c)) !== land) return;
        const f = r.edi = m.u32(u32(x + 0xd0));
        r.ebp = f !== 0 && c.x(f, 0x14) === 1 ? f : 0;
        if (f === 0) return;
        const sums = () => c.X(f, 0xd0, u32(S + 0x10), u32(S + 0x14));
        if (r.ebp === 0) { h('96ff'); sums(); return; }
        const first = () => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0);
        const reads = () => c.a(0x00649430, r.ebx, first()) !== 0;
        c.A(0x005e6500, t, x);
        sums();
        const fresh = c.a(0x0077ad50, f) !== 0;
        if (fresh && r.ebx !== 0 && reads()) {
          h('9664');
          c.A(0x005e2030, u32(S + 0x28));
          const s = m.u32(u32(x + 0xd4));
          F.b(0x24, m.u8(u32(s + 0x10)));
          F.w(0x9c, 1);
          c.A(0x0054b980, u32(S + 0x28), x, m.u32(u32(s + 4)), 0, 6, 0, F.u(0x24));
          c.A(POST, r.ebx, u32(S + 0x28), x, 0);
          F.w(0x9c, NONE);
          gone(F, 0x28);
        }
        r.ebx = c.A(PART, null, m.u8(KEY));
        if (r.ebx === 0 || !reads()) return;
        h('9726');
        c.A(0x005e1f60, u32(S + 0x5c));
        F.w(0x9c, 2);
        const o = c.A(0x00755ab0, x), man = o !== 0 ? vb(m, o, 4) : 0;
        const v = c.under([F.u(0x14), F.u(0x10), man], () => c.X(f, 0x104));
        c.A(0x0054b530, u32(S + 0x5c), x, v, F.u(0x14), F.u(0x10), man);
        c.A(POST, r.ebx, u32(S + 0x5c), x, 0);
        F.w(0x9c, NONE);
        gone(F, 0x5c);
      }
    } finally { done(); }
  });

  // 005e2ec0 (thiscall on the money's manager; a work; ret 4): the work done
  def(0x005e2ec0, 1, 'none', (R, t, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const done = seh(R, E, 0x00a62956);
    try {
      save(R, u32(E - 0x40), 'ebx', 'esi', 'edi');
      const S = u32(E - 0x4c), F = frame(m, S), M = u32(S + 0x10), X = frame(m, x);
      const r = regs(R, {}), c = caller(R, S, r);
      c.A(MSG, M);
      F.w(0x10, 0x00bee58c); F.w(0x14, 0x00bee580);
      r.ebx = 0;
      F.w(0x48, 0);
      if ((m.u8(0x00d515cc) & 1) === 0) {
        m.w32(0x00d515cc, m.u32(0x00d515cc) | 1);
        F.b(0x48, 1);
        m.w32(0x00d515c8, c.A(PART, null, m.u8(KEY)));
        F.b(0x48, 0);
      }
      r.esi = x;
      const g = r.edi = X.u(0x28);
      if (g === 0) return;
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const club = X.u(0x14), team = r.ebp = X.u(0x18), G = frame(m, g);
      F.w(0x50, club);
      if (club === 0 && team === 0) return;
      if (X.y(0x1c) !== 0) c.A(0x00755a50, club, g);
      const kind = k => F.b(0xc, k), MORE = 0x005e2260, ALL = 0x005e22a0;
      // the room lost for the time of the works given back
      const back = () => {
        if (X.i(0x24) > 0) c.A(MORE, g, X.u(0x24));
        r.esi = X.u(0x20);
        if (i32(r.esi) > 0) c.A(ALL, g, r.esi);
      };
      const to = X.u(0x2c);
      if (to !== 0) {
        h('2f66');
        if (club !== 0) c.A(0x00755a50, club, to); else if (team !== 0) c.A(0x0074f1a0, team, to);
        r.esi = to;
        const v = m.i32(u32(to + 0x28));
        if (v < 0) m.w32(u32(to + 0x28), -v);
        if (club !== 0) {
          const a = c.A(REP, club);
          r.esi = club;
          c.A(0x007545a0, club, u32(a + 0x2ee));
          const top = i16(c.ftol(0x005e2fbc, m.i32(u32(club + 0xb0)) * f64(m, 0x00adb5c8)));
          m.w32(u32(club + 0xb0), Math.max(top, 0x3a98));
        }
        kind(0xa);
      } else if (X.y(0xa) !== 0) { h('2fe5'); kind(9); G.b(0x38, G.y(0x38) | 1); }
      else if (X.y(9) !== 0) { h('2ffe'); kind(6); G.b(0x38, G.y(0x38) | 2); }
      else if (X.y(8) !== 0) {
        h('3017');
        r.ebx = X.u(0);
        kind(3);
        back();
        c.A(MORE, g, r.ebx);
        r.ebx = u32(Math.min(i32(r.ebx), i32(G.i(0x28) - G.i(0x2c))));
        c.A(ALL, g, u32(-r.ebx));
      } else if (X.u(0) !== 0) { h('305d'); r.ebx = X.u(0); kind(1); back(); c.A(MORE, g, r.ebx); }
      else if (X.u(4) !== 0) { h('3093'); r.ebx = X.u(4); kind(2); back(); c.A(ALL, g, r.ebx); }
      else return;                                                        // untested
      if (club === 0) return;
      c.A(0x0054c670, M, club, F.u(0xc), r.ebx);
      c.A(POST, m.u32(0x00d515c8), M, club, 0);
    } finally { done(); }
  });

  // 0077ac00, 0077ace0 (vf +0xd0 of a club's money; where to put two sums;
  // ret 8): the year's books put by and begun anew, the money of the new
  // year; a club with much money, or of the leagues' first five, is marked
  function newYear(R, t, a, b, main) {
    const m = R.m, E = R.sp, S = u32(E - (main ? 0xc : 4)), NAME = 0x34;
    t = u32(t);
    if (main) save(R, E, 'ebx', 'esi', 'edi'); else save(R, E, 'esi');
    const books = u32(t + 0x13c), r = regs(R, main ? { esi: books, edi: t } : { esi: t }), c = caller(R, S, r);
    if (main) {
      c.A(0x00776390, u32(t + 0x190), books);
      r.ebx = 0;
      for (let o = 4; o <= 0x50; o += 4) m.w32(u32(books + o), 0);
    }
    c.X(t, 0xbc);
    const v = c.X(t, 0xb8, u32(a), u32(b));
    if (main) {
      m.w32(u32(t + 0x88), m.u32(0x00ab5ee0)); m.w32(u32(t + 0x8c), m.u32(0x00ab5ee4));
      m.w32(u32(t + 0x84), 0);
      m.w32(u32(t + 0x10), v);
      r.ebx = 1;
    } else m.w32(u32(t + 4), v);
    const club = () => m.u32(u32(t + 8));
    if (m.u8(u32(club() + 0xa3)) === 1) return;
    if (i32(c.X(t, 0x44)) <= 0x6ea050
      && (c.X(club(), NAME) === 0 || c.a(0x0072aee0, c.X(club(), NAME)) === 0)) return;
    h('acc7');
    m.w8(u32(club() + 0xa3), 1);
  }
  def(0x0077ac00, 2, 'none', (R, t, a, b) => newYear(R, t, a, b, true));
  def(0x0077ace0, 2, 'none', (R, t, a, b) => newYear(R, t, a, b, false));
  // 0072aee0 (thiscall on a league): is it one of the five first of that name
  def(0x0072aee0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), o = m.u32(u32(t + 0x4c));
    return o !== 0 && c.X(o, 8) === 0x2fd && i8(c.X(t, 0x60)) > -1 && i8(c.X(t, 0x60)) < 5 ? 1 : 0;
  });

  // 0088a380 (vf of a competition): 2 in the first season, else 0
  def(0x0088a380, 0, 'u32', (R, t) => (R.m.u16(u32(u32(t) + 0x7c)) === 0x7d3 ? 2 : 0));

  // 007337c0 (thiscall on a list of teams; 1 to free it; ret 4), 008b5640
  // (thiscall on a list of numbers): put away
  def(0x007337c0, 1, 'u32', (R, t, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), p = m.u32(u32(t + 4));
    m.w32(t, 0x00c0c954);
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w32(u32(t + 8), 0);
    if (flag & 1) c.A(0x009740b0, null, t);
    return t;
  });
  def(0x008b5640, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: 0, esi: t, edi: m.u32(0x00ab51dc) })), p = m.u32(u32(t + 4));
    m.w32(t, 0x00c41180);
    if (p !== 0) { c.A(FREE, null, p); m.w32(u32(t + 4), 0); }
    m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
    m.w32(t, 0x00ab5fa4);
  });

  // 00404aa0 (vf +0x18 of a prize; a country; ret 4): one of that country's
  // competitions: emptied for the new season
  def(0x00404aa0, 1, 'none', (R, t, land) => {
    const m = R.m, E = R.sp;
    t = u32(t); land = u32(land);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: land })), of = () => m.u32(u32(t + 4));
    if (land === 0) return;
    const from = x => m.u32(u32(x + 0x34)), part = x => m.u32(u32(x + 0x38)), its = p => m.u32(u32(p + 0x4c));
    let x = of();
    if (x !== 0 && (from(x) !== 0 ? from(x) === land : part(x) !== 0 && (its(part(x)) === land || its(part(x)) === 0))) c.A(0x004032c0, t);
    x = of();
    if (x === 0 || !(from(x) === land || (part(x) !== 0 && its(part(x)) === land))) return;
    if (m.u8(u32(x + 0x4b)) === 2) { h('4b07'); c.X(t, 0xc); }
  });

  // 00779160 (vf +0xb8 of a club's money; two sums it does not use; ret 8):
  // the money of the new year out of what it has and what it would have
  def(0x00779160, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp, own = u32(u32(t) + 4);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    if (m.u32(u32(t + 8)) === 0) return 0;
    save(R, u32(E - 0xc), 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r);
    const would = i32(c.X(t, 0xac));
    let has = r.edi = m.u32(own);
    m.w32(u32(E - 4), would); m.w32(u32(E - 8), has);
    let a = 0x00ab62b8, b = 0x00ab62b8;
    if (i32(has) >= i32(c.X(t, 0xa8))) {
      has = r.edi = m.u32(own);
      m.w32(u32(E - 8), has);
      a = i32(has) > i32(c.X(t, 0xb4)) ? 0x00ab6c28 : 0x00bee848;
      b = 0x00ab6d10;
    } else h('919a');
    m.w32(own, c.ftol(0x007791e4, i32(has) * f64(m, b) + would * f64(m, a)));
    c.X(t, 0xf0);
    return m.u32(own);
  });
  // 00779200 (vf +0xbc of it): the number kept for its players' wages
  def(0x00779200, 0, 'u32', (R, t) => {
    const E = R.sp;
    save(R, E, 'esi');
    const v = caller(R, u32(E - 4), regs(R, { esi: u32(t) })).X(u32(t), 0xb0);
    R.m.w32(u32(u32(t) + 0x6c), v);
    return v;
  });

  // 007b7390 (vf of a competition): what its first part of the one kind, or
  // of the other, answers; entered in this one's place
  def(0x007b7390, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: u32(t + 0x70) }), c = caller(R, u32(E - 0x14), r);
    m.w8(u32(E - 4), 0);
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x78));) {
      const x = r.esi = c.X(u32(t + 0x70), 0x24, m.u32(u32(E - 4)));
      const slot = x === 0 ? 0 : c.x(x, 0x40) !== 0 ? 0xa4 : c.x(x, 0x44) !== 0 ? 0x80 : 0;
      if (slot !== 0) return caller(R, u32(E + 4), regs(R, {})).X(x, slot);
      r.ebx = lo(r.ebx, ++i);
      m.w8(u32(E - 4), i);
    }
    h('73dc');
    return 0;
  });

  // 0041b1f0 (thiscall on a year's entry of a prize), 0041b280 (its vf +0;
  // 1 to free it; ret 4): put away
  def(0x0041b1f0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a41bd8);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
      m.w32(t, 0x00acedc0);
      m.w32(u32(E - 4), 0);
      for (const o of [4, 8, 0xc]) {
        const p = m.u32(u32(t + o));
        if (p === 0) continue;
        m.w32(u32(p + 0x1c), DATE_VT);
        c.A(0x009740b0, null, p);
      }
      m.w8(u32(t + 0x10), 0); m.w16(u32(t + 0x12), 0x7d0);
      m.w32(t, 0x00ab534c);
    } finally { done(); }
  });
  def(0x0041b280, 1, 'u32', (R, t, flag) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    c.A(0x0041b1f0, t);
    if (flag & 1) c.A(0x009740b0, null, t);
    return t;
  });

  // ---- a new manager at a club ------------------------------------------------------------

  // 00614220 (thiscall on the staff's desk; a club, a byte: why; ret 8): what
  // a club does when its manager comes: old lists put away, its bans lifted,
  // the shares of its board anew
  def(0x00614220, 2, 'none', (R, t, club, why) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a679e0);
    try {
      const S = u32(E - 0x3c), F = frame(m, S);
      save(R, u32(E - 0x2c), 'ebp', 'edi');
      const r = regs(R, { ebp: 0, edi: club }), c = caller(R, S, r);
      F.w(0x10, t);
      if (club === 0) return;                                               // untested
      save(R, u32(E - 0x34), 'ebx', 'esi');
      const him = () => c.A(0x00753030, club), man = () => vb(m, him(), 4);
      if (him() !== 0 && c.x(man(), 0x140) !== 0) {
        h('427e');                                                          // untested (a human)
        c.A(0x0072c470, c.A(0x00722090, man()));
        F.w(0x24, 0x00afc27c); F.w(0x28, 0); F.h(0x2c, 0);
        F.w(0x38, 0);
        c.A(0x007593a0, club, F.at(0x24));
        for (let i = 0; i < i16(F.u(0x2c)); i++) {
          r.ebx = i;
          const x = r.esi = c.X(F.at(0x24), 0x24, i);
          if (x !== 0 && c.A(0x00722050, x) !== 0) c.A(0x00760b60, vb(m, c.A(0x00722050, x), 8), club);
        }
        F.w(0x38, NONE);
        F.w(0x24, 0x00afc27c);
        if (F.u(0x28) !== 0) c.A(FREE, null, F.u(0x28));
      }
      c.A(0x0067b060, club);
      c.A(0x0067b0a0, club);
      const id = m.i32(u32(club + 8)), all = m.u32(u32(t + 8));
      const desk = r.esi = id >= 0 && id <= m.i32(u32(m.u32(m.u32(u32(t + 0x14))) + 8)) && all !== 0 ? u32(all + id * 0x44) : 0;
      m.w8(u32(desk + 0x34), 1);
      const x0 = him();
      c.A(0x00426290, desk, x0 !== 0 ? vb(m, x0, 4) : 0, lo16(x0 !== 0 ? m.u32(u32(x0 + 4)) : club, i8(why)));
      const key = a => m.u8(a);
      r.ebx = c.A(PART, null, key(0x00d0d326));
      c.under([key(0x00d0d326)], () => {
        F.w(0x44, c.A(PART, null, key(0x00d0d318)));
        c.under([key(0x00d0d318)], () => F.w(0x40, c.A(PART, null, key(0x00d0d31f))));
      });
      // his contract, told to three desks
      const tell = (addr, desk_) => {
        r.esi = him();
        r.ebp = him();
        const v = c.under([1], () => c.X(vb(m, r.esi, 4), 0x90));
        const q = c.under([v, 1], () => c.A(0x007ce5c0, vb(m, r.ebp, 4)));
        c.A(addr, desk_(), q, v, 1);
      };
      tell(0x00659030, () => r.ebx);
      tell(0x006b5440, () => F.u(0x44));
      tell(0x006beff0, () => F.u(0x40));
      const x1 = him();
      r.ebx = 0;
      const who = c.under([club, 0], () => c.A(0x00722090, vb(m, x1, 4)));
      c.A(0x006a6450, c.under([who, club, 0], () => c.A(0x006a6000, null)), who, club, 0);
      // the bans and marks of its players that go with the old one
      F.w(0x18, 0x00ab5f4c); F.w(0x1c, 0); F.h(0x20, 0);
      F.w(0x38, 1);
      c.A(0x00752c70, club, F.at(0x18));
      for (let i = 0; i < i16(F.u(0x20)); i++) {
        r.ebp = i;
        const p = r.esi = c.X(F.at(0x18), 0x24, i);
        if (p === 0 || c.A(0x00722030, vb(m, p, 4)) === 0) continue;
        const k = r.esi = c.X(vb(m, p, 4), 0xdc);
        if (k === 0) continue;
        const l = () => m.u32(u32(k + 0x28)), hi = () => m.u32(u32(k + 0x2c));
        for (const b of [8, 0x200, 0x400, 0x2000, 0x8000000, 0x10000000]) {
          F.w(0x14, hi());
          if ((l() & b) !== 0) { h('453e:' + b); c.A(0x007630c0, k, b, 0); }
        }
        for (const b of [8, 0x20000]) {
          F.w(0x10, l());
          if ((hi() & b) !== 0) { h('4605:' + b); c.A(0x007630c0, k, 0, b); }
        }
      }
      F.w(0x38, NONE);
      F.w(0x18, 0x00ab5f4c);
      if (F.u(0x1c) !== 0) { c.A(FREE, null, F.u(0x1c)); F.w(0x1c, 0); }
      const board = r.esi = m.u32(u32(club + 0xd0));
      F.h(0x20, 0);
      if (board !== 0 && c.x(board, 0x14) === 1) { h('467c'); m.w32(u32(board + 0x6c), c.X(board, 0xb0)); }
      if (him() !== 0 && c.A(0x00722010, man()) !== 0) {
        const e = c.A(0x00654f30, c.A(0x00722010, man()));
        if (e !== 0) { h('46cf'); for (const o of [0xcc, 0xe0, 0xd0]) m.w32(u32(e + o), 0); }
      }
    } finally { done(); }
  });
  // 00426290 (thiscall on a club's desk of the board; its new manager, a word:
  // why; ret 8): the board's trust begun again, and the news of him
  def(0x00426290, 2, 'none', (R, t, man, why) => {
    const m = R.m, E = R.sp;
    t = u32(t); man = u32(man);
    const done = seh(R, E, 0x00a42056);
    try {
      const S = u32(E - 0x214), F = frame(m, S), OBJ = F.at(0x120), MS = F.at(0x10);
      save(R, u32(E - 0x204), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r), club = () => m.u32(t);
      const news = c.A(PART, null, m.u8(KEY));
      r.ebp = news;
      c.A(0x00420fe0, MS);
      r.ebx = 0;
      F.w(0x210, 0);
      c.A(0x0041e050, OBJ);
      F.b(0x210, 1);
      const list = r.edi = c.A(PART, null, m.u8(0x00d0d324));
      const lg = c.X(club(), 0x34);
      if (lg !== 0 && c.x(lg, 0x1c, 1) !== 0) {
        if (list !== 0) c.A(0x005ea010, list, club());
        c.A(0x004219b0, t);
        r.edi = man;
        m.w8(u32(t + 0x33), 0); m.w8(u32(t + 0x32), 0); m.w8(u32(t + 0x34), 1);
        m.w16(u32(t + 8), 0x1c52); m.w16(u32(t + 0x18), 0x1c52);
        let told = false;
        if (man !== 0) {
          if (c.x(man, 0x140) !== 0) no(0x00426365);                       // a human manager
          const o = r.edi = c.A(0x00722010, man);
          if (news !== 0) {
            h('6384');
            told = true;
            c.A(0x00425580, t, OBJ, 1, 0);
            const x = r.edi = vb(m, o, 4), v1 = c.X(x, 0x9c), v2 = c.under([v1], () => c.X(x, 0x9c));
            c.A(0x0055e850, MS, OBJ, why, v2, v1);
            c.A(0x006500c0, news, MS, club(), 0xa);
            c.A(0x0064fb60, news, MS);
          }
        }
        if (!told) h('63f1');                                               // untested
        const board = m.u32(u32(club() + 0xd0));
        m.w8(u32(t + 0x40), board !== 0 ? c.X(board, 0x18) : 0);
      }
      F.b(0x210, 0);
      c.A(0x00420ef0, OBJ);
      F.w(0x210, NONE);
      c.A(0x00421040, MS);
    } finally { done(); }
  });
  // 0055e850 (thiscall on that news; the board's view, why, his work now and
  // before; ret 0x10)
  def(0x0055e850, 4, 'none', (R, t, view, why, now, was) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    m.w16(u32(t + 0x10a), why); m.w8(u32(t + 0x10c), now); m.w8(u32(t + 0x10d), was);
    c.A(0x0041f1f0, u32(t + 0x20), view);
    m.w8(u32(t + 0x10e), c.A(0x007a7570, m.u32(u32(t + 0x24))));
  });
  // 00421040 (thiscall on that news): put away
  def(0x00421040, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, F = frame(m, u32(t));
    t = u32(t);
    const done = seh(R, E, 0x00a41e98);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'esi');
      F.w(0, 0x00adb3bc); F.w(4, 0x00adb3b0);
      m.w32(u32(E - 4), 0);
      caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x00420ef0, u32(t + 0x20));
      gone(F, 0);
    } finally { done(); }
  });
  // 005ea010 (thiscall on a desk with a byte for each club; a club; ret 4)
  def(0x005ea010, 1, 'none', (R, t, club) => {
    const m = R.m;
    if (u32(club) !== 0) m.w8(u32(m.u32(u32(u32(t) + 0x14)) + m.u32(u32(u32(club) + 8))), 0);
  });
  // 0072c470 (thiscall): the list +0x90 emptied
  def(0x0072c470, 0, 'u32', (R, t) => caller(R, R.sp, regs(R, {})).X(u32(u32(t) + 0x90), 0x18, 1, 1));
  // 00752c70 (thiscall on a club; a list; ret 4): the players of all its teams
  def(0x00752c70, 1, 'u16', (R, t, out) => {
    const m = R.m, E = R.sp, I = u32(E - 0xc);
    t = u32(t); out = u32(out);
    save(R, u32(E - 0xc), 'ebx', 'ebp');
    m.w32(u32(E - 4), t);
    const r = regs(R, { ebx: out, ebp: t }), c = caller(R, u32(E - 0x14), r);
    c.X(out, 0x18, 1, 1);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x60)) > 0) {
      save(R, u32(E - 0x14), 'esi', 'edi');
      c.esp = u32(E - 0x1c);
      for (let k = 0; ;) {
        const x = r.edi = c.X(u32(t + 0x58), 0x24, m.u32(I));
        if (x !== 0) {
          for (let i = 0; i < m.i16(u32(x + 0x64)); r.esi = ++i) {
            r.esi = i; r.ebp = u32(x + 0x5c);
            m.w32(u32(E - 8), m.u32(out));
            c.X(out, 4, c.X(u32(x + 0x5c), 0x24, i));
          }
          r.ebp = t;
        }
        m.w8(I, ++k);
        if (i8(k) >= m.i8(u32(t + 0x60))) break;
      }
    }
    return m.u16(u32(out + 8));
  });
  // 007593a0 (thiscall on a club; a list; ret 4): the people it has a word
  // with (the ids in its list +0x100)
  def(0x007593a0, 1, 'none', (R, t, out) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x100), n = () => m.i16(u32(u32(t) + 0x108));
    out = u32(out);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), esi: 0, edi: out }), c = caller(R, u32(E - 0xc), r);
    c.X(out, 0x18, 1, 1);
    if (n() <= 0) return;
    h('93bf');                                                              // untested
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    r.ebp = L;
    for (let i = 0; i < n(); i++) {
      r.esi = i;
      const id = c.X(L, 0x24, i), all = m.u32(0x00d54efc);
      let x = 0;
      if (id !== NONE) {
        if (i32(id) < m.i32(u32(all + 0x14))) x = c.X(u32(all + 0xc), 0x24, id);
        else if (i32(id) < m.i32(u32(m.u32(all) + 8))) x = c.X(m.u32(all), 0x24, id);
      }
      c.X(out, 4, x);
    }
  });
  // 00650d70 (thiscall on the desk of the shortlists; one of the staff; ret
  // 4): his own list emptied
  def(0x00650d70, 1, 'none', (R, t, who) => {
    const E = R.sp, L = u32(u32(t) + 8);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: L }));
    const i = c.A(0x0042d4d0, L, who);
    if (i16(i) < 0) return;
    h('0d85');
    const x = c.X(L, 0x24, i);
    if (x !== 0) c.X(x, 0x18, 1, 1);
  });
  // 0042d4d0 (thiscall on that list; one of the staff; ret 4): his place in it
  def(0x0042d4d0, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: who, edi: t }), c = caller(R, u32(E - 0xc), r);
    let i = (m.u16(u32(t + 8)) - 1) & 0xffff;
    for (; i16(i) >= 0; i = (i - 1) & 0xffff) {
      r.esi = i;
      if (m.u32(u32(m.u32(u32(c.X(t, 0x24, i) + 0x10)) + 8)) === m.u32(u32(who + 8))) break;
    }
    return lo16(r.eax, i);
  });

  const API = { PORTS: P, SPEC, HIT };
  if (node) module.exports = API;
  else root.CMGameDayYr2 = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
