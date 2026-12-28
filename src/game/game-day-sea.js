// W2C-S1: the first season of a new game (2003, nobody at the keyboard):
// what our own run from the end of the new game stopped at and the recorded
// saves never reached, ported from cm0304.exe 4.1.5 by the disassembly
// (docs/game-w2c.md, section 22).
//
// Conventions as in game-day-s08.js, whose helpers it uses: a port is
// fn(R, ecx, ...stack arguments); E is its entry esp; callees are entered at
// the original's esp for the call with the callee-saved registers the
// original holds then (R.regs). Labels h(...): the block's address. Blocks
// no confirmed pass has run are marked untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, lo16, div, C, vb, caller, regs, seh, f64, f32, wf32, w64, save, person, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const NEW = 0x009740c0, QSORT = 0x00a4010e, RAND = 0x00982790, RNG = 0x00eee510, PART = 0x009824d0;
  const DATE = 0x00d54f98, YEAR = 0x00d54f9e, DATE_VT = 0x00ab53bc, DAYS = 0x00975770, SETDATE = 0x009773e0, ADD = 0x009761a0;
  const PEOPLE = 0x00d54efc, ROW = 0x0074d2e0, STAFF = 0x00722050, PLAYER = 0x007220f0, SAME = 0x007ce5c0;

  // ---- who gives up at the end of his career (the regeneration manager's ----
  // ---- day once a year, 00668060) ---------------------------------------------

  // 0065dae0 (thiscall on a note): empty
  def(0x0065dae0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    m.w32(t, NONE); m.w32(u32(t + 4), NONE);
    c.A(SETDATE, u32(t + 8), 1, 0, 0, 0);
    c.A(SETDATE, u32(t + 0x10), 1, 1, 1, 0);
    m.w8(u32(t + 0x18), 0);
    m.w32(u32(t + 0x1c), NONE);
  });
  // 00722660 (cdecl; a kind of job): 0x16 or 0x17
  def(0x00722660, 1, 'u32', (R, _, k) => ((k & 0xfe) === 0x16 ? 1 : 0));
  // 0065e880 (thiscall on a note; another; ret 4): it copied but for the date at +8
  def(0x0065e880, 1, 'u32', (R, t, o) => {
    const m = R.m;
    t = u32(t); o = u32(o);
    for (const k of [0, 4]) m.w32(u32(t + k), m.u32(u32(o + k)));
    for (const k of [0xe, 0xc, 0x16, 0x14]) m.w16(u32(t + k), m.u16(u32(o + k)));
    m.w8(u32(t + 0x18), m.u8(u32(o + 0x18)));
    m.w32(u32(t + 0x1c), m.u32(u32(o + 0x1c)));
    return t;
  });
  // 0065e9b0 (stdcall; a person, a note; ret 8): no
  def(0x0065e9b0, 2, 'u8', (R, t, p, o) => {
    if (u32(p) !== 0 && u32(o) !== 0) caller(R, R.sp, regs(R, {})).X(u32(p), 0x13c);
    return 0;
  });
  // 00660390 / 00660440 (thiscall; a person; ret 4): his entry in the lists
  // +0xc and +0x1c (his number first), +0x3c and +0x4c (it second)
  for (const [addr, A, Z, at] of [[0x00660390, 0xc, 0x1c, 0], [0x00660440, 0x3c, 0x4c, 4]]) {
    def(addr, 1, 'u32', (R, t, p) => {
      const m = R.m, E = R.sp;
      t = u32(t); p = u32(p);
      save(R, E, 'ebx', 'ebp', 'edi');
      if (p === 0) return 0;                                                // untested
      save(R, u32(E - 0xc), 'esi');
      const r = regs(R, { ebx: t, ebp: p, edi: 0, eax: p }), c = caller(R, u32(E - 0x10), r);
      m.w32(u32(E + 4), 0);
      for (const l of [A, Z]) {
        const L = u32(t + l);
        for (let i = 0; i < m.i16(u32(L + 8)); r.edi = ++i) {
          r.esi = L;
          const e = c.X(L, 0x24, i);
          if (e === 0 || m.u32(u32(c.X(L, 0x24, i) + at)) !== m.u32(u32(p + 8))) continue;
          h('found:' + l);
          const x = c.X(L, 0x24, i);
          m.w32(u32(E + 4), x);
          if (x !== 0 || l === Z) return x;
        }
        r.edi = 0;
      }
      return m.u32(u32(E + 4));
    });
  }

  // 0071a2b0 (thiscall on an offer; a date's place; ret 4): so many weeks
  // (+0x54) from today
  def(0x0071a2b0, 1, 'u32', (R, t, out) => {                                // untested
    const m = R.m, E = R.sp;
    out = u32(out);
    m.w32(u32(E - 4), 0);
    const c = caller(R, u32(E - 4), regs(R, {}));
    const d = c.A(ADD, DATE, u32(Math.imul(lo16(eaxNow(R), m.i8(u32(u32(t) + 0x54))), 7)));
    m.w32(out, DATE_VT);
    m.w16(u32(out + 4), m.u16(u32(d + 4)));
    m.w16(u32(out + 6), m.u16(u32(d + 6)));
    return out;
  });
  // 005610c0 (thiscall on a message; a person, a club; ret 8): its two
  // subjects, the club's standing and what of its competitions is under way
  def(0x005610c0, 2, 'none', (R, t, who, club) => {
    const m = R.m, E = R.sp, I = u32(E - 0x14), K = u32(E - 0x10), OUT = u32(E - 0xc), S = u32(E - 0x24);
    t = u32(t); club = u32(club);
    const w = (k, v) => m.w32(u32(t + k), v), g = k => m.u32(u32(t + k));
    save(R, u32(E - 0x14), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: club, esi: t, edi: 0 }), c = caller(R, u32(E - 0x20), r);
    w(0x24, club); w(0x20, u32(who)); w(0x28, 0); w(0x2c, 0);
    if (club !== 0) {
      m.w16(u32(t + 0x38), m.u16(u32(club + 0x48)));
      m.w8(I, 0);
      const n = () => m.i8(u32(club + 0xc8));
      if (n() > 0) {
        save(R, u32(E - 0x20), 'ebp');
        c.esp = S;
        const L = r.ebx = u32(club + 0xc0);
        for (let i = 0; i8(i) < n(); m.w8(I, ++i)) {
          w(0x34, 0);
          const e = r.ebp = c.X(L, 0x1c, m.u32(I)), comp = r.edi = m.u32(e);
          if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) {
            h('1135');
            w(0x28, comp);
            const s = r.ebp = m.u32(u32(e + 4));
            if (s !== 0) {
              m.w8(K, m.u8(u32(s + 6)));
              if (m.u8(u32(s + 7)) !== m.u8(u32(s + 8))) {
                h('114e');
                w(0x2c, m.u32(u32(comp + 0xb0)));
                c.X(comp, 0xcc, m.u32(K), OUT, u32(E + 4));
                const id = m.u32(u32(OUT + 4));
                w(0x30, m.i8(u32(OUT + 8)));
                w(0x34, id === NONE ? 0 : c.A(0x00466d50, m.u32(0x00d54f28), id));
              }
            }
          }
          r.edi = 0;
        }
        c.esp = u32(E - 0x20);
      }
    }
    if (g(0x28) === 0) { w(0x30, 0); w(0x34, 0); }
    m.w8(u32(t + 0x3b), 0);
    if (g(0x28) !== 0 && m.u8(u32(t + 0x3a)) !== 0 && c.x(g(0x28), 0x1c, 1) !== 0
      && g(0x28) !== 0 && c.a(0x007b6e70, g(0x28), 0) === 1) { h('11f1'); m.w8(u32(t + 0x3b), 1); }
  });

  // 00561200 (thiscall on such a message; a stream; ret 4): written out
  def(0x00561200, 1, 'u8', (R, t, f) => {
    const m = R.m, E = R.sp, IO = 0x00d54ec8;
    t = u32(t); f = u32(f);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: f })), g = k => m.u32(u32(t + k));
    return c.a(0x0072c4d0, IO, g(0x20), f, 0) !== 0 && c.a(0x007388a0, IO, g(0x24), f, 0, 0) !== 0
      && c.a(0x00738360, IO, g(0x28), f) !== 0 && c.a(0x00738360, IO, g(0x2c), f) !== 0
      && c.a(0x00974440, f, g(0x30)) !== 0 && c.a(0x00548270, IO, g(0x34), f) !== 0
      && c.a(0x00974410, f, m.u16(u32(t + 0x38))) !== 0 && c.a(0x00974400, f, m.u8(u32(t + 0x3a))) !== 0
      && c.a(0x00974400, f, m.u8(u32(t + 0x3b))) !== 0 ? 1 : 0;
  });

  // 0067b060 / 0067b0a0 (thiscall on a club's thing): its entries of kind
  // 0x32 / 0x33 taken out of the list +0x64, from the last on
  for (const [addr, kind] of [[0x0067b060, 0x32], [0x0067b0a0, 0x33]]) {
    def(addr, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp, I = u32(E - 4);
      t = u32(t);
      m.w32(I, t);
      save(R, I, 'ebx');
      const r = regs(R, {});
      let n = i8(m.u8(u32(t + 0x6c)) - 1);
      m.w8(I, n);
      if (n < 0) return;
      save(R, u32(E - 8), 'esi', 'edi');
      const L = r.esi = u32(t + 0x64), c = caller(R, u32(E - 0x10), r);
      for (; n >= 0; m.w8(I, --n)) {
        r.ebx = lo(r.ebx || 0, n);
        r.edi = m.u32(I);
        if (m.u8(c.X(L, 0x1c, r.edi)) === kind) { h(kind.toString(16) + ':out'); c.X(L, 0x10, r.edi, 1, 1); }
      }
    });
  }

  // 006545d0 (thiscall on a page's message; a club, a kind, a person; ret
  // 0xc): of today, of kind 0x5b
  def(0x006545d0, 3, 'u32', (R, t, club, kind, who) => {
    const m = R.m, at = k => u32(u32(t) + k);
    m.w16(at(0xa), m.u16(YEAR)); m.w16(at(8), m.u16(0x00d54f9c)); m.w8(at(0xc), m.u8(0x00d54fa0));
    m.w32(at(0x14), club); m.w8(at(0x10), 0x5b); m.w32(at(0x1c), who); m.w32(at(0x28), i8(kind));
    return u32(who);
  });
  // 0048ca30 (thiscall on a time; another; ret 4): the same day and period
  def(0x0048ca30, 1, 'u32', (R, t, o) => {
    const m = R.m, a = u32(t), b = u32(o);
    return m.u8(u32(a + 8)) === m.u8(u32(b + 8)) && m.u16(u32(a + 4)) === m.u16(u32(b + 4)) && m.u16(u32(a + 6)) === m.u16(u32(b + 6)) ? 1 : 0;
  });

  // 007555b0 (thiscall on a club's money; an amount; ret 4): more of it, and
  // more of what is his to spend; the switches after it
  def(0x007555b0, 1, 'u32', (R, t, v) => {
    const m = R.m;
    for (const k of [0x10, 0xc]) m.w32(u32(t + k), m.u32(u32(t + k)) + u32(v));
    return u32(v);
  });
  for (const [a, k, v] of [[0x007555d0, 0x90, 1], [0x007555e0, 0x90, 0], [0x00755600, 0x91, 1], [0x00755620, 0x91, 0],
    [0x00755640, 0x92, 1], [0x00755650, 0x92, 0], [0x00755670, 0x1e5, 1], [0x00755680, 0x1e5, 0]]) {
    def(a, 0, 'none', (R, t) => { R.m.w8(u32(t + k), v); });                // untested
  }
  def(0x00755610, 1, 'u8', (R, t, v) => { R.m.w8(u32(t + 0x91), v); return lo(eaxNow(R), v); });     // untested

  // 0064acd0 (thiscall, this unused; a person of the staff, a club; ret 8):
  // what he has open (+0x38) that waits for that club is told
  def(0x0064acd0, 2, 'none', (R, t, p, club) => {                           // untested
    const m = R.m, E = R.sp;
    p = u32(p); club = u32(club);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp');
    if (p === 0 || club === 0) return;
    save(R, u32(E - 8), 'edi');
    const n = m.u16(u32(p + 0x40)), L = u32(p + 0x38);
    m.w32(u32(E - 4), n);
    if (i16(n) <= 0) return;
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebp: L, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < i16(n); r.edi = ++i) {
      const e = r.esi = c.X(L, 0x24, i), is = v => c.x(e, 0x34) === v;
      if (!is(0xfe) && !is(0xfd)) continue;
      const g = c.X(e, 0x44);
      if (g === NONE || g === 0 || m.u32(u32(g + 0x1c)) !== m.u32(u32(club + 0x1c))) continue;
      if (is(0xfd)) { m.w8(u32(e + 0x1e), m.u8(u32(e + 0x1e)) | 8); m.w8(u32(e + 0x1c), 0xff); m.w8(u32(e + 0x1d), 2); } else c.X(e, 0x50, p);
    }
  });
  // 00722670 (cdecl; where a job is, one more): the two in one, if they go
  // together; whether they did
  def(0x00722670, 2, 'u8', (R, _, at, more) => {
    const m = R.m, k = more & 0xff;
    if (k === 0) return 0;
    const was = m.u8(u32(at));
    let v = -1;
    if (k === was) v = -1;
    else if (was === 0) v = k;
    else if (k === 1) v = was | 1;
    else if (was === 1) v = k === 2 ? 3 : k === 0x14 ? 0x15 : k === 0x10 ? 0x11 : -1;
    if (v < 0) return 0;
    h('722670:' + k.toString(16));
    m.w8(u32(at), v);
    return 1;
  });

  // 0062cc00 (thiscall, this unused; a player; ret 4): his first note of
  // kind 0x3d counts down; run out, it goes: then 1
  def(0x0062cc00, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), K = u32(E - 8);
    p = u32(p);
    const r = regs(R, { esi: p }), c = caller(R, S, r);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const part = c.A(PART, null, m.u8(0x00d0d315));
    m.w32(u32(E - 4), part);
    const me = () => vb(m, p, 4);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(K, 0);
    for (let n = 0; n < i8(c.X(me(), 0xa8)); m.w8(K, ++n), r.ebx = lo(r.ebx, n)) {
      r.ebp = m.u32(K);
      const e = r.edi = c.X(me(), 0xa4, r.ebp);
      if (m.u8(e) !== 0x3d) continue;
      const left = m.u8(u32(e + 2));
      if (left !== 0) {
        h('cc91');
        m.w8(u32(e + 2), left - 1);
        if (left !== 1) return 0;
      }
      h('ccae');
      c.A(0x0061f690, part, c.under([r.ebp], () => c.A(0x007ce5c0, me())), r.ebp);
      return m.u8(e);
    }
    return 0;
  });
  // 004280a0 (thiscall on a player's figures): 007c97a0 of kind 0x1f
  def(0x004280a0, 0, 'f64', (R, f) => C(R, u32(R.sp - 0x14), regs(R, {}), 0x007c97a0, f, 0x1f, 5, R.m.u32(0x00ab6e90), R.m.u32(0x00ab6e94)));

  // 0065fcb0 (thiscall, this unused; a person, a note; ret 8): its two dates,
  // +0xc when he stops, +0x14 when he says so
  def(0x0065fcb0, 2, 'none', (R, t, p, o) => {
    const m = R.m, E = R.sp, F = u32((E - 4) & ~7), S = u32(F - 0x40), st = u32(F - 4);
    p = u32(p); o = u32(o);
    B.saveReg(R, u32(E - 4), 'ebp');
    const done = seh(R, F, 0x00a6a230);
    try {
      save(R, u32(F - 0x34), 'ebx', 'esi', 'edi');
      if (p === 0 || o === 0) return;                                       // untested
      const at = k => u32(S + k), g = k => m.u16(at(k)), w = (k, v) => m.w16(at(k), v);
      const r = regs(R, { esi: p, edi: 0, ebp: u32(E - 4) }), c = caller(R, S, r);
      const rnd = n => c.A(RAND, RNG, n), to = (d, k) => { w(d + 4, m.u16(u32(k + 4))); w(d + 6, m.u16(u32(k + 6))); };
      let club;
      if (c.X(p, 0x90) !== 0) club = c.X(p, 0x90);
      else if (c.X(p, 0x84) !== 0) club = c.X(p, 0x84);
      else if (c.X(p, 0x60) !== 0) { h('fd24'); club = c.A(0x00752b10, c.under([0], () => c.X(p, 0x60)), 0); } else club = 0;
      r.edi = club;
      if (club !== 0) c.X(p, 0xe4, club);
      // S+0x24: a day this season; S+0x10: the day; S+0x18: another
      m.w32(at(0x24), DATE_VT); w(0x2a, 0x76c); w(0x28, 0);
      m.w32(st, 0);
      m.w32(at(0x10), DATE_VT); w(0x16, 0x76c); w(0x14, 0);
      m.w8(st, 1);
      r.ebx = DATE_VT;
      const season = () => {
        const y = m.u16(YEAR);
        m.w32(at(0x18), DATE_VT);
        c.A(SETDATE, at(0x18), 1, 7, y, 0);
        const dy = g(0x1e), dd = g(0x1c), y2 = (m.u16(YEAR) + 1) & 0xffff;
        c.under([0], () => { w(0x2a, dy); w(0x28, dd); });
        m.w32(at(0x18), DATE_VT);
        c.A(SETDATE, at(0x18), 0x15, 5, y2, 0);
      };
      if (club !== 0 && m.u32(u32(club + 0x1c)) !== 0 && c.X(p, 0x60) !== 0) {
        h('fd96');
        const his = () => c.A(0x007a73c0, m.u32(u32(club + 0x1c)), at(0x18));
        let d = c.under([DATE], () => 0);
        d = his();
        m.w8(st, 2);
        let n = r.ebx = c.A(DAYS, d, DATE);
        m.w8(st, 1);
        let k;
        if (i32(n) < 0) { h('fdc4'); k = rnd(0xf); } else { n = r.ebx = u32(div(n, 2)); k = rnd(n); }
        d = c.A(0x00995c20, DATE, at(0x18), k);
        const year = m.u16(u32(d + 6));
        w(0x2a, year);
        w(0x28, m.u16(u32(d + 4)));
        m.w32(at(0xc), m.u32(at(0x2a)));
        const day = c.A(0x007a6630, c.X(p, 0x60));
        w(0x1c, day);
        m.w32(at(0x18), DATE_VT);
        w(0x1e, year);
        m.w8(st, 3);
        let q = i32(c.A(DAYS, at(0x18), at(0x24)));
        m.w8(st, 1);
        if (q < 0 || i32(n) < 0) { h('fe51'); q += 0x16d; }
        d = c.A(ADD, at(0x24), u32(q));
        w(0x14, m.u16(u32(d + 4)));
        const y = m.u16(u32(d + 6));
        k = rnd(0xf);
        w(0x16, y);
        to(0x10, c.A(ADD, at(0x10), k));
        if (c.a(0x00461390, at(0x10), his()) !== 0) { h('feb9'); to(0x10, his()); }
        r.ebx = DATE_VT;
      } else if (c.X(p, 0x60) !== 0) {
        h('fef1');
        const his = () => c.A(0x007a73c0, c.under([at(0x18)], () => c.X(p, 0x60)), at(0x18));
        let d = his();
        m.w8(st, 4);
        const n = u32(div(c.A(DAYS, d, DATE), 2));
        m.w8(st, 1);
        d = c.A(0x00995c20, DATE, at(0x18), rnd(n));
        const year = r.edi = lo16(r.edi, m.u16(u32(d + 6)));
        w(0x28, m.u16(u32(d + 4)));
        w(0x2a, year);
        const day = c.A(0x007a6630, c.X(p, 0x60));
        m.w32(at(0x18), DATE_VT);
        w(0x1c, day);
        w(0x1e, year);
        m.w8(st, 5);
        let q = i32(c.A(DAYS, at(0x18), at(0x24)));
        m.w8(st, 1);
        if (q < 0) { h('ff84'); q += 0x16d; }
        d = c.A(ADD, at(0x24), u32(q));
        w(0x14, m.u16(u32(d + 4)));
        const y = m.u16(u32(d + 6));
        const k = c.under([0x14], () => { w(0x16, y); return 0; }) || rnd(0x14);
        to(0x10, c.A(ADD, at(0x10), k));
        if (c.a(0x00461390, at(0x10), his()) !== 0) { h('fff2'); to(0x10, his()); }
      } else {
        h('0019');
        season();
        w(0x16, g(0x1e)); w(0x14, g(0x1c));
      }
      let day = g(0x14), year = g(0x16);
      let said = g(0x2a);
      if (said > year || (said === year && m.i16(at(0x28)) > i16(day))) { h('00a4'); year = (year + 1) & 0xffff; w(0x16, year); }
      if (said < 0x7d0) {                                                   // untested
        h('00b2');
        season();
        year = g(0x1e); day = g(0x1c); said = g(0x2a);
      }
      m.w16(u32(o + 0xc), day);
      m.w16(u32(o + 0xe), year);
      m.w16(u32(o + 0x16), said);
      m.w16(u32(o + 0x14), g(0x28));
    } finally { done(); }
  });
  // the note of p put on o: his number, his club's (or none), its dates
  function noteOf(m, c, t, p, club, o) {
    m.w32(o, m.u32(u32(p + 8)));
    m.w32(u32(o + 4), club !== 0 ? m.u32(u32(club + 8)) : NONE);
    c.A(0x0065fcb0, t, p, o);
  }

  // 00661b70 (thiscall; a player, a note; ret 8): does he give up, and how
  // (+0x18: 1 for good, 2 for a job on the staff, 3 for one elsewhere)
  def(0x00661b70, 2, 'u8', (R, t, p, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x54), at = k => u32(S + k);
    p = u32(p); o = u32(o); t = u32(t);
    const done = seh(R, E, 0x00a6a392);
    try {
      save(R, u32(E - 0x44), 'ebx', 'edi');
      m.w32(at(0x34), t);
      m.w32(at(0x24), 0);
      if (p === 0) return 0;                                                // untested
      save(R, u32(E - 0x4c), 'esi');
      if (o === 0) return 0;                                                // untested
      const r = regs(R, { ebx: p, edi: 0, esi: o }), c = caller(R, u32(E - 0x50), r);
      if (c.x(p, 0x138) === 0) return 0;                                    // untested
      c.A(0x0065dae0, o);
      const y = r.esi = c.A(PLAYER, p);
      if (y === 0) return 0;                                                // untested
      save(R, u32(E - 0x50), 'ebp');
      c.esp = S;
      const its = () => vb(m, y, 4), num = (x, slot, ...a) => i8(c.X(x, slot, ...a)), rnd = n => c.A(RAND, RNG, n);
      const club = r.ebp = c.X(p, 0x90);
      m.w32(at(0x20), club);
      let row = 0, con = 0;
      if (club !== 0) {
        row = c.A(0x0074d2f0, club);
        m.w32(at(0x2c), row);
        con = c.X(p, 0xe4, club);
      } else m.w32(at(0x2c), 0);
      r.ebp = con;
      c.under([0], () => m.w32(at(0x18), con));
      const age = num(p, 0x28, 0);
      m.w8(at(0x13), age);
      // how much the club needs him, by his contract's kind
      let need = -0x64;
      if (con !== 0) {
        need = m.i8(u32(con + 0x24));
        r.ebx = lo(r.ebx, need);
        m.w8(at(0x12), need);
        const k = num(con, 0x20);
        if (k === 3) { if (need > 0x4b) need = 0x4b; } else if (k === 4 || k === 5) { if (need > 0x19) need = 0x19; } else if (k === 6) { if (need > 0) need = 0; } else if (k < 1 || k > 6) need = -0x64;
      }
      m.w8(at(0x12), need);
      // the age he may do it from
      let lim;
      if (num(y, 0x84) >= 0xf) { h('1c90'); lim = 0x22; } else if (c.a(0x00411df0, y) !== 0 || c.a(0x0052f080, y) !== 0 || c.a(0x00411e10, y) !== 0) lim = 0x21;
      else if (c.a(0x00411e70, y) !== 0 || c.a(0x00411e50, y) !== 0) lim = 0x1f;
      else lim = 0x20;
      const move = d => { lim += d; r.ebx = lo(r.ebx, lim); };
      move(0);
      if (age < lim) return 0;
      if (age > 0x21) {
        h('1ce9');
        if (con === 0) {
          if (num(y, 0x15c) > 0xa && num(y, 0x13c) > 0xa) move(-1); else move(-2);
          if (age > 0x24) move(-1);
        } else {
          if ((m.u32(u32(con + 0x28)) | m.u32(u32(con + 0x2c))) !== 0) move(-1);
          if (need < 0) move(-1);
          if (num(con, 0x20) === 7) move(-1);
        }
        if (c.a(0x00411dd0, y) === 0) {
          if (age < 0x24 && i16(c.X(y, 4)) > 0x64 && num(y, 0x13c) > 0xa && num(y, 0x15c) > 0xf) { h('1d7a'); move(1); } else {
            r.edi = its();
            let sum = r.ebp = u32(num(y, 0x15c));
            sum = r.ebp = u32(sum + num(y, 0x13c));
            sum = i32(sum + num(r.edi, 0x174));
            r.ebp = con;
            if (sum < 0x23) { h('1dbc'); move(-1); }
          }
          if (c.a(0x00411e50, y) !== 0 || c.a(0x00411e30, y) !== 0) {
            if (num(y, 0x124) < 0xf && c.a(0x00411ed0, y) === 0) { h('1ded'); move(-1); }
          }
        }
        if (c.x(its(), 0x68) > 0x32 && i16(c.X(y, 4)) < 0x64) {
          const k = r.edi = u32(i32(c.X(its(), 8)) % 6);
          if (num(y, 0x15c) - i32(k) < 0xa) { h('1e40'); move(-1); }
        }
        if (num(y, 0x100, 1) === 0x14) { h('1e52'); move(-2); } else if (num(y, 0x100, 1) > 0xf) { h('1e67'); move(-1); }
      }
      m.w32(at(0x18), age);
      r.edi = u32(lim);
      m.w32(at(0x28), lim);
      const f = 1 - (age - lim) * f32(m, 0x00bfcb8c);
      wf32(m, at(0x14), f);
      if (f > 1) wf32(m, at(0x14), 1);
      else if (f32(m, at(0x14)) < f64(m, 0x00beda90)) m.w32(at(0x14), 0x3ba3d70a);
      const part = (slot, k, ra) => {
        const v = i16(c.X(y, slot));
        m.w32(at(k), v);
        return r.eax = u32(B.ftolAt(R, S, ra, v * f32(m, at(0x14))));
      };
      const ab = part(0x10, 0x28, 0x00661edc);
      c.X(y, 4);
      m.w32(at(0x28), ab);
      const v4 = i16(r.eax);
      m.w32(at(0x30), v4);
      const now = u32(B.ftolAt(R, S, 0x00661efb, v4 * f32(m, at(0x14))));
      r.ebx = lo(r.ebx, age);
      m.w32(at(0x14), now);
      const abil = i16(ab);
      // the rest of 00662375: o's kind (0: nobody gives up)
      const end = k => {
        if (k !== null) m.w8(u32(o + 0x18), k);
        if (m.u8(u32(o + 0x18)) === 0) { h('237e'); return 0; }
        h('end:' + m.u8(u32(o + 0x18)));
        noteOf(m, c, m.u32(at(0x34)), p, m.u32(at(0x20)), o);
        return 1;
      };
      if (age > 0x2d) return end(1);
      const idle = () => c.A(DAYS, DATE, c.X(its(), 0xa0));
      if (age > 0x22 && c.X(its(), 0x90) === 0 && i32(idle()) > 0x3c) { h('1f56'); return end(1); }
      if (c.X(its(), 0x90) === 0 && i32(idle()) > 0xb4) { h('1fa1'); return end(1); }
      // is he past it by more than he was at his best
      const past = () => {
        const u = i16(c.X(y, 4));
        m.w32(at(0x30), u);
        w64(m, at(0x38), u);
        const v = i16(c.X(y, 8));
        m.w32(at(0x30), v);
        return v * f64(m, 0x00ab6d10) > u;
      };
      const top = u32(lim + 3);
      let go = false;
      if (con !== 0) {
        if (age > lim + 2 && age > 0x1f && m.i8(u32(con + 0x33)) > 5) { h('1fc8'); return end(1); }
        r.edi = top;
        if (age > lim + 3) {
          if (m.i8(u32(con + 0x24)) < 0x23) { h('2000'); return end(1); }
          if (abil < 0xdac) {
            h('2017');
            const d = c.A(0x00547b90, con, at(0x40));
            r.ebx = 1;
            c.under([DATE], () => { m.w32(u32(E - 4), 0); m.w32(at(0x24), 1); });
            const n = i32(c.A(0x00975ee0, d, DATE));
            if (n < 0x16d && age > 0x22 && m.i8(u32(con + 0x33)) > 1) { h('2053'); go = past(); }
            m.w32(u32(E - 4), NONE);
            r.ebx = 0;
          }
        }
      } else {
        r.edi = top;
        if (age > lim + 3) { h('1fe4'); return end(1); }
      }
      if (go) { h('20aa'); return end(1); }
      if (con !== 0 && age > lim + 3) {
        h('20c9');
        const d = c.A(0x00547b90, con, at(0x18));
        r.ebx = u32(r.ebx | 2);
        c.under([DATE], () => { m.w32(u32(E - 4), 1); m.w32(at(0x24), r.ebx); });
        const n = i32(c.A(0x00975ee0, d, DATE));
        if (n < 0x12c && need < 0x41) {
          r.edi = p;
          let yes = c.x(p, 0x13c) !== 0;
          if (!yes) { const x = num(p, 0x164); r.edi = u32(x); yes = x < i32(rnd(0x1e)); }
          if (yes) { h('212d'); go = past(); }
        }
        m.w32(u32(E - 4), NONE);
        m.w32(at(0x18), DATE_VT);
      } else m.w32(u32(E - 4), NONE);
      if (go) { h('2185'); return end(1); }
      if (i16(now) > 0xaa) return 0;
      r.edi = club;
      if (club !== 0 && ((age > 0x1f && rnd(4) === 0) || age >= 0x22) && con !== 0
        && i16(c.A(0x00762880, con, DATE, 1)) < 0x16d) {
        h('21ed');
        let staff = num(its(), 0x164) > 0xf && num(y, 0x108) > 0xf && num(its(), 0x174) > 0xf;
        if (!staff) {
          const u = r.ebx = u32(i16(c.X(y, 4)) * 0x23);
          staff = i16(c.X(y, 0x10)) >= i32(u);
        }
        if (staff && c.X(its(), 0x84) === 0) {
          h('225e');
          r.ebx = m.u32(its());
          let yes = c.x(its(), 0x1b0, c.A(ROW, club)) !== 0;
          if (!yes) { r.edi = lo16(r.edi, m.u16(u32(club + 0x48))); yes = i16(r.edi) > i16(c.X(y, 0x10)); }
          if (yes) return end(2);
        }
      }
      r.edi = ab;
      if (abil > 0x1b58) return 0;
      if (con !== 0 && (m.u32(u32(club + 0x30)) === 0 || (row !== 0 && m.u8(u32(row + 0xbf)) === 0))) {
        h('22d5');
        if (rnd(3) === 0) return end(1);
        if (need < 0) { h('22f1'); return end(1); }
        return end(abil < 0xdac ? 1 : null);
      }
      h('230c');
      if (i16(c.X(y, 4)) < 0xa) return end(1);
      if (abil < 0x5dc) { h('232a'); return end(1); }
      if (con === 0) return rnd(u32(num(y, 0x13c) * 0x19)) === 0 ? end(3) : 0;
      if (need < 0) { h('236d'); return end(1); }
      return 0;
    } finally { done(); }
  });

  // 00662410 (thiscall; a person who plays no more, a note; ret 8)
  def(0x00662410, 2, 'u8', (R, t, p, o) => {
    const m = R.m, E = R.sp, flag = u32(E + 4), kind = u32(E - 5);
    t = u32(t); p = u32(p); o = u32(o);
    save(R, u32(E - 8), 'esi');
    m.w32(u32(E - 4), t);
    if (p === 0) return 0;                                                  // untested
    save(R, u32(E - 0xc), 'ebp');
    if (o === 0) return 0;                                                  // untested
    const r = regs(R, { esi: p, ebp: o }), c = caller(R, u32(E - 0x10), r);
    if (c.x(p, 0x138) !== 0) return 0;
    save(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x14);
    const w = r.ebx = c.A(STAFF, p);
    if (w === 0) return 0;                                                  // untested
    if (i8(c.X(vb(m, w, 4), 0x20)) > 0) return 0;
    c.under([], () => { m.w8(flag, 0); m.w8(kind, 0); });
    if (c.x(p, 0x13c) === 0 && c.x(p, 0x138) === 0) { h('249e'); m.w8(flag, 1); }
    save(R, u32(E - 0x14), 'edi');
    c.esp = u32(E - 0x18);
    r.edi = m.u32(p);
    c.X(p, 0xe4, c.X(p, 0x90));
    c.X(p, 0xe4, c.X(p, 0x84));
    const RD = n => c.A(RAND, RNG, n);
    let yes = false;
    if (c.x(p, 0x13c) !== 0) {
      if (c.X(p, 0x84) === 0 && c.X(p, 0x90) === 0 && i16(c.X(c.A(0x007220b0, p), 0xc)) < 0x32 && RD(5) !== 0) yes = true;
    } else if (c.x(p, 0x138) !== 0) no(0x00662545);                         // (never: it ended above)
    if (yes) { h('2528'); m.w8(kind, 0x40); m.w8(flag, 1); }
    if (m.u8(flag) === 0) return 0;
    h('260b');
    m.w32(o, m.u32(u32(p + 8)));
    m.w8(u32(o + 0x18), m.u8(kind));
    m.w32(u32(o + 4), c.X(p, 0x90) !== 0 ? m.u32(u32(c.X(p, 0x90) + 8)) : NONE);
    c.A(0x0065fcb0, m.u32(u32(E - 4)), p, o);
    return m.u8(flag);
  });

  // 00662660 (thiscall; one of a staff, a note; ret 8): by his age and job
  def(0x00662660, 2, 'u8', (R, t, p, o) => {
    const m = R.m, E = R.sp, JOB = u32(E - 8), AGE = u32(E + 4);
    t = u32(t); p = u32(p); o = u32(o);
    save(R, u32(E - 8), 'esi');
    m.w32(u32(E - 4), t);
    if (p === 0) return 0;                                                  // untested
    save(R, u32(E - 0xc), 'edi');
    if (o === 0) return 0;                                                  // untested
    const r = regs(R, { esi: p, edi: o }), c = caller(R, u32(E - 0x10), r);
    if (c.x(p, 0x13c) === 0 || c.x(p, 0x138) !== 0) return 0;               // untested
    const is = (a, k, ...x) => c.a(a, null, k, ...x) !== 0;
    if (is(0x00722560, c.under([0], () => c.X(p, 0x9c)), 0)) return 0;
    for (const a of [0x007225a0, 0x00722590, 0x00722550, 0x007225b0]) if (is(a, c.X(p, 0x9c))) return 0;
    if (c.x(p, 0x150) !== 0) return 0;
    save(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x14);
    c.A(0x0065dae0, o);
    let job = c.x(p, 0x9c);
    r.ebx = lo(r.ebx, job);
    m.w8(JOB, job);
    if (job === 0 && c.X(p, 0x84) === 0) { h('2761'); job = c.x(p, 0x88); r.ebx = lo(r.ebx, job); m.w8(JOB, job); }
    save(R, u32(E - 0x14), 'ebp');
    c.esp = u32(E - 0x18);
    const age = i8(c.X(p, 0x28, 0));
    m.w8(AGE, age);
    let club = c.X(p, 0x90);
    r.ebp = club;
    const since = i32(c.X(p, 0x1cc, 1));
    r.edi = u32(since);
    if (job === 0) return age > 0x41 ? 1 : 0;
    let k = r.ebx = m.u32(JOB);
    if (is(0x007225e0, k)) return 0;
    let done = false;
    if (club === 0) {
      club = r.ebp = c.X(p, 0x84);
      if (club !== 0) { h('27e1'); m.w8(JOB, c.X(p, 0x88)); k = r.ebx = m.u32(JOB); } else if (age > 0x28 && c.A(RAND, RNG, 2) === 0
        && since >= (is(0x007225c0, k) ? 0x2d0 : 0xb4)) {
        // out of work for long, and not well known: he leaves the game
        h('2861');
        done = true;
        if (c.A(0x00722010, p) !== 0) {
          const most = r.edi = u32(Math.min(since * 0xc + 0x3e8, 0x1b58));
          if (i16(c.X(c.A(0x00722010, p), 8)) >= i32(most)) done = false;
        }
        if (done && c.A(0x00722030, p) !== 0 && u32(c.A(0x00722030, p) + 0x54) !== 0 && m.u8(u32(c.A(0x00722030, p) + 0x54)) !== 0) done = false;
        if (done) { h('28c6'); m.w8(u32(o + 0x18), 0x40); }
      }
    }
    if (!done) {
      const has = () => club !== 0 && c.X(p, 0xe4, club) !== 0;
      const past = (n, least) => { if (age > i32(c.A(RAND, RNG, n)) + least) m.w8(u32(o + 0x18), 1); };
      if (is(0x00722640, k)) { h('2804'); if (has()) past(5, 0x3c); else past(0xa, 0x37); } else if (is(0x00722650, k)) { h('28e0'); if (has()) past(5, 0x37); else past(0xa, 0x37); } else if (is(0x00722620, k)) { h('291b'); if (has()) past(5, 0x3c); else past(0xa, 0x37); } else if (is(0x00722560, k, 0) || is(0x00722550, k)) { h('29f5'); if (has()) past(0xa, 0x41); else past(0xa, 0x37); } else if (is(0x007225c0, k) || is(0x00722600, k)) { h('29af'); if (has()) past(5, 0x3d); else past(5, 0x37); } else if (is(0x00722660, k)) { h('299e'); past(0xa, 0x41); } else return 0;
    }
    if (m.u8(u32(o + 0x18)) === 0) return 0;
    h('2a55');
    noteOf(m, c, m.u32(u32(E - 4)), p, club, o);
    return 1;
  });

  // 0067b450 (thiscall on the staff manager; one of a staff's part; ret 4):
  // would his club give him a new contract at once
  def(0x0067b450, 1, 'u8', (R, t, w) => {
    const m = R.m, E = R.sp, A = u32(E + 4);
    t = u32(t); w = u32(w);
    save(R, u32(E - 8), 'ebp', 'esi');
    if (w === 0) return 0;                                                  // untested
    save(R, u32(E - 0x10), 'ebx');
    const r = regs(R, { ebp: t, esi: w }), c = caller(R, u32(E - 0x14), r);
    const who = r.ebx = c.A(SAME, vb(m, w, 4));
    if (i8(c.X(vb(m, w, 4), 0x28, 0)) > 0x25 || who === 0) return 0;
    save(R, u32(E - 0x14), 'edi');
    c.esp = u32(E - 0x18);
    const row = r.edi = c.X(vb(m, w, 4), 0x98);
    if (row === 0) return 0;                                                // untested
    let q = c.A(0x00678470, t, m.u32(u32(row + 8)));
    if (q === 0) return 0;
    q = c.A(0x00678670, t, q, who);
    if (q === 0 || m.u32(u32(q + 0x1c)) !== m.u32(u32(q + 0x14))) return 0;
    h('b4ec');
    const v = i16(c.X(w, 0x10));
    m.w32(A, v);
    w64(m, u32(E - 8), v);
    const f = i16(c.A(0x00754570, row));
    m.w32(A, f);
    if (f * f64(m, 0x00ae87d8) > v) return 0;
    h('b525');
    const x = r.edi = vb(m, w, 4), a = i8(c.X(x, 0x16c));
    r.ebx = lo(r.ebx, a);
    const b = i8(a + c.X(x, 0x174));
    r.ebx = lo(r.ebx, b);
    return b >= i32(c.A(RAND, RNG, 0xa)) + 0x14 ? 1 : 0;
  });

  // 00662e00 (thiscall; a person who gives up; ret 4): he may be talked out
  // of it, by numbers from a generator seeded with two of his marks; the
  // news of it
  def(0x00662e00, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), at = k => u32(S + k), st = u32(E - 4), GEN = 0x00d51ce8, ONCE = 0x00d526bc;
    t = u32(t); p = u32(p);
    const done = seh(R, E, 0x00a6a3f6);
    try {
      save(R, u32(E - 0x4c), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(at(0x18), t);
      if (p === 0 || (m.u8(u32(p + 0x10)) & 1) === 0) return 0xff;          // untested
      const r = regs(R, { esi: p }), c = caller(R, S, r);
      if (c.X(p, 0x90) === 0) return 0xff;                                  // untested
      const w = r.esi = c.A(STAFF, p);
      if (w === 0) return 0xff;                                             // untested
      let n = c.A(NEW, null, 0x14);
      if (n === 0) return 0xff;                                             // untested
      n = c.A(0x0065f0b0, n);
      m.w32(at(0x14), n);
      if (n === 0) return 0xff;                                             // untested
      if ((m.u8(ONCE) & 1) === 0) {
        h('2e87');
        m.w32(ONCE, m.u32(ONCE) | 1);
        m.w32(st, 0);
        c.A(0x00982870, GEN);
        m.w32(u32(S - 4), 0x00aaf430); m.w32(u32(S - 8), 0x00662eaa);
        m.u32(0x00f94ea8);                  // 00a40140 atexit: the stand-in of game-util.js
        m.w32(st, NONE);
      }
      const his = () => vb(m, w, 4);
      const b = r.edi = u32(i8(c.X(his(), 0x16c))), a = i8(c.X(his(), 0x174));
      m.w32(u32(S - 8), a);
      m.w32(at(0x1c), u32(S - 0xc));
      c.A(0x00982980, GEN, 0x00add728, a, b);
      const rnd = k => c.A(RAND, GEN, k), pick = (x, z) => c.A(0x00461360, GEN, x, z);
      c.under([0], () => m.w8(at(0x13), 0xff));
      let mark = 0xff;
      const well = () => {
        if (i8(c.X(his(), 0x28, 0)) > 0x26) return false;
        let k = r.edi = pick(0x1d4c, 0x1f40);
        if (i16(c.X(w, 0x10)) < i16(k)) return false;
        for (const slot of [0x16c, 0x174, 0x164]) {
          k = c.under([0xf], () => { r.edi = his(); return 0; }) || (r.ebx = pick(0xd, 0xf));
          if (i8(c.X(r.edi, slot)) < i8(k)) return false;
        }
        k = r.ebx = pick(0xd, 0xf);
        return i8(c.X(w, 0x11c)) >= i8(k);
      };
      if (!well()) { h('311c'); mark = 0; } else {
        h('2ff2');
        const club = () => c.X(his(), 0x90);
        if (club() !== 0 && m.u32(u32(club() + 0x20)) !== 0 && rnd(0xa) === 0) mark = 1;
        r.ebx = lo(r.ebx, mark);
        if (club() !== 0 && m.u32(u32(club() + 0x20)) === 0) {
          r.edi = m.u32(his());
          const x = club(), k = i8(c.X(his(), 0x158, x));
          if (rnd(imm(k >= 1 && k <= 4 ? 0x006630b4 + 0x14 * (k - 1) : 0x00663104)) === 0) { h('30c3'); mark = 1; }
        }
        if (mark === 0xff) mark = 0;
      }
      r.ebx = lo(r.ebx, mark);
      const d = c.A(ADD, DATE, pick(5, 0x15));
      let day = m.u16(u32(d + 4)), year = m.u16(u32(d + 6));
      r.ebp = lo16(r.ebp, day); r.edi = lo16(r.edi, year);
      m.w32(at(0x20), DATE_VT); m.w16(at(0x24), day); m.w16(at(0x26), year);
      const x = his();
      c.under([x], () => m.w32(st, 1));
      const e = c.A(0x00660390, m.u32(at(0x18)), x);
      if (e !== 0) {
        c.under([u32(e + 8)], () => m.w32(at(0x1c), u32(e + 8)));
        if (c.a(0x004aebb0, at(0x20), u32(e + 8)) !== 0) {
          h('3186');
          year = m.u16(u32(e + 0xe));
          day = (m.u16(u32(e + 0xc)) - 1) & 0xffff;
          r.edi = lo16(r.edi, year); r.ebp = u32(m.u16(u32(e + 0xc)) - 1);
          m.w16(at(0x26), year); m.w16(at(0x24), day);
        }
      }
      m.w8(u32(n + 0x10), mark);
      m.w16(u32(n + 0xe), year);
      m.w16(u32(n + 0xc), day);
      m.w32(u32(n + 4), m.u32(u32(p + 8)));
      c.X(u32(m.u32(at(0x18)) + 0x3c), 4, n);
      const news = r.edi = c.A(PART, null, m.u8(0x00d0d30e)), M = at(0x28);
      if (news === 0) return 0xff;                                          // untested
      const club = () => c.X(his(), 0x90);
      if (club() !== 0 && c.A(ROW, club()) !== 0 && c.a(0x006604f0, his()) !== 0 && rnd(0xa) !== 0) {
        h('3251');
        c.A(0x00649110, M);
        c.under([n, GEN], () => m.w8(st, 2));
        c.A(0x00578250, M, n, GEN);
        const y = c.under([3, 2], () => c.A(SAME, his()));
        c.A(0x0064ffd0, news, M, y, 3, 2);
      } else if (club() !== 0 && c.a(0x0074ecf0, c.under([0], club), 0) !== 0) {     // untested
        h('32cd');
        c.A(0x00649150, M);
        c.under([n, GEN], () => m.w8(st, 3));
        c.A(0x005782b0, M, n, GEN);
        r.esi = his();
        const x2 = c.under([0], () => c.X(r.esi, 0x90));
        c.A(0x0064fd50, news, M, x2, 0);
      }
      return mark;
    } finally { done(); }
  });
  // 00649110 / 00649150 (thiscall): the messages of the two, new
  for (const [a, v1, v2] of [[0x00649110, 0x00bfa234, 0x00bfa228], [0x00649150, 0x00bfa2a4, 0x00bfa298]]) {
    def(a, 0, 'u32', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      save(R, E, 'esi');
      caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
      m.w32(u32(t + 0x20), 0);
      if (a === 0x00649110) m.w32(u32(t + 0x24), 0);
      m.w32(t, v1); m.w32(u32(t + 4), v2);
      return t;
    });
  }
  // 00578250 (thiscall on a message; the note, -; ret 8): the person, his row
  def(0x00578250, 2, 'none', (R, t, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = u32(n);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), id = m.u32(u32(n + 4));
    const x = id === NONE ? 0 : person(c, m, id);
    m.w32(u32(t + 0x20), x);
    m.w32(u32(t + 0x24), x === 0 ? 0 : c.X(x, 0x98));
  });
  // 005782b0 (thiscall on a message; the note, -; ret 8): the person, the days left
  def(0x005782b0, 2, 'none', (R, t, n) => {                                 // untested
    const m = R.m, E = R.sp, D = u32(E - 0x14);
    t = u32(t); n = u32(n);
    m.w32(u32(E - 4), NONE); m.w32(u32(E - 8), 0x00a5aba8);
    const done = seh(R, E, 0x00a5aba8);
    try {
      save(R, u32(E - 0x14), 'esi', 'edi');
      const c = caller(R, u32(E - 0x1c), regs(R, { esi: t, edi: n })), id = m.u32(u32(n + 4));
      m.w32(u32(t + 0x20), id === NONE ? 0 : person(c, m, id));
      m.w32(D, DATE_VT);
      m.w16(u32(D + 4), m.u16(DATE + 4)); m.w16(u32(D + 6), m.u16(YEAR));
      m.w32(u32(E - 4), 0);
      m.w32(u32(t + 0x24), c.A(0x00975ee0, u32(n + 8), D));
    } finally { done(); }
  });

  // 00664f90 (thiscall; a person, a note; ret 8): does he give up (+0x10 bit 0)
  def(0x00664f90, 2, 'u8', (R, t, p, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); o = u32(o);
    save(R, E, 'ebp', 'esi', 'edi');
    if (p === 0 || o === 0) return 0;                                       // untested
    const r = regs(R, { ebp: t, esi: p, edi: o }), c = caller(R, u32(E - 0xc), r);
    if (c.A(0x00722030, p) === 0) return 0;                                 // untested
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    const player = c.x(p, 0x138) !== 0;
    r.ebx = 1;
    let yes = false;
    if (player) yes = c.a(0x00661b70, t, p, o) !== 0 || c.a(0x00662410, t, p, o) !== 0;
    else if (c.x(p, 0x13c) !== 0) {
      if (c.a(0x00722550, null, c.X(p, 0x9c)) !== 0) return 0;
      yes = c.a(0x00662660, t, p, o) !== 0 || c.a(0x0065e9b0, t, p, o) !== 0;
    }
    const F = u32(p + 0x10);
    if (yes) { h('5030'); m.w8(F, m.u8(F) | 1); }
    const row = () => c.A(ROW, c.X(p, 0x90)), team = () => c.A(0x004027f0, row());
    if ((m.u8(F) & 1) !== 0 && c.X(p, 0x90) !== 0 && row() !== 0 && team() !== 0
      && c.a(0x0074ecf0, c.under([0], team), 0) === 0) {
      const part = r.edi = c.A(PART, null, m.u8(0x00d0d310));
      if (part !== 0 && c.A(STAFF, p) !== 0 && i8(c.X(p, 0x28, 0)) < 0x28 && c.a(0x0067b450, part, c.A(STAFF, p)) !== 0) {
        h('50ea');
        c.A(0x00662e00, t, p);
      }
    }
    return m.u8(F) & 1;
  });

  // 00668060 (thiscall on the regeneration manager): everybody is asked
  def(0x00668060, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), N = u32(S + 0x18), st = u32(E - 4);
    t = u32(t);
    const done = seh(R, E, 0x00a6a5a3);
    try {
      save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
      m.w32(u32(S + 0x10), t);
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      c.A(0x0065ed40, N);
      m.w32(st, 0);
      const num = () => m.i32(u32(m.u32(m.u32(PEOPLE)) + 8));
      for (let i = 0; r.ebx = i, i < num(); i++) {
        const p = r.esi = person(c, m, i);
        if (p === 0) continue;
        let team = 0;
        if (c.X(p, 0x98) !== 0) {
          const row = c.X(p, 0x98);
          if (m.i8(u32(row + 0x60)) > 0) team = c.X(u32(row + 0x58), 0x24, 0);
        }
        r.edi = team;
        const nat = r.ebp = team !== 0 ? m.u32(u32(team + 0x30)) : 0;
        if (i8(c.X(p, 0x28, 0)) < 0x1e && nat !== 0 && c.x(nat, 0x1c, 1) !== 0) continue;
        if (c.x(p, 0x140) !== 0) continue;
        c.X(p, 0xe4, team);
        const F = u32(p + 0x10), marked = (m.u8(F) & 1) !== 0;
        r.edi = t;
        if (marked) {
          h('815c');
          if (c.A(0x00660390, t, p) !== 0) continue;
          m.w8(F, m.u8(F) & 0xfe);
        }
        if (c.x(p, 0x148) !== 0) continue;
        if ((m.u8(F) & 1) !== 0) {                                          // untested
          h('8188');
          const x = c.A(PART, null, m.u8(0x00d0d31a));
          if (x !== 0 && c.A(0x00660440, x, p) !== 0) continue;
        }
        if (c.a(0x00664f90, t, p, N) === 0) continue;
        h('81be');
        let n = c.A(NEW, null, 0x20);
        m.w32(u32(S + 0x14), n);
        m.w8(st, 1);
        if (n !== 0) n = c.A(0x0065ed40, n);
        r.esi = n;
        m.w8(st, 0);
        if (n === 0) return;                                                // untested
        c.A(0x0065e880, n, N);
        // the ones who say so before they stop
        if (c.a(0x00461390, u32(S + 0x28), u32(S + 0x20)) !== 0) { h('820e'); c.X(u32(t + 0xc), 4, n); } else { h('8219'); c.X(u32(t + 0x1c), 4, n); }
      }
      r.esi = t;
      for (const [l, by] of [[0x20, 0x0065fad0], [0x10, 0x0065f8f0]]) {
        const a = m.u32(u32(t + l)), k = m.i16(u32(t + l + 4));
        if (a !== 0 && k >= 2) c.A(QSORT, null, a, u32(k), 4, by);
      }
    } finally { done(); }
  });

  // ---- one-instruction methods ------------------------------------------------------------
  // Methods of the vtables that only go on to another function or give a
  // number, those no other file has. A row: the kind, two numbers, the
  // addresses. jump p q a>b: this less [this - p] (p 0: not), plus q, then b;
  // held p q: the method at vtable slot q of the object at +p; abs p: the
  // dword at p; lea p: this + p; u8 u16 u32 p: the field at +p; al ax eax p:
  // p. Read off the exe by a script; src/test/game-day-sea.test.js decodes
  // them again. Few have been run.
  const SMALL = [
    'abs d1fbc0 0 401880',
    'abs d21dd0 0 402900',
    'abs d21ddc 0 4029e0',
    'abs d21dec 0 72cbe0',
    'abs d22b28 0 42e300',
    'abs d22b2c 0 449820',
    'abs d22b48 0 775e30',
    'abs d22b8c 0 4614b0',
    'abs d22d88 0 4b3320',
    'abs d22fc4 0 4e0910',
    'abs d23018 0 793370',
    'abs d2301c 0 5522a0',
    'abs d232e4 0 621890',
    'abs d233c0 0 72bd50',
    'abs d233c4 0 72bdd0',
    'abs d4493c 0 41c5a0',
    'al 0 0 401480 759af0 759b00',
    'al b 0 7e4ba0',
    'al c 0 7e7d50',
    'al d 0 7f0cd0',
    'al 16 0 8a0990',
    'al 32 0 401660',
    'al 34 0 8152c0',
    'al 37 0 811660',
    'ax 1 0 649ed0',
    'ax 2 0 6489d0',
    'ax 3 0 648a00',
    'ax 5 0 648a70',
    'ax 6 0 649ff0',
    'ax 9 0 64c530',
    'ax a 0 64aea0',
    'ax b 0 64a280',
    'ax c 0 648c20',
    'ax 11 0 648bd0',
    'ax 12 0 64be40',
    'ax 13 0 64bf20',
    'ax 14 0 523630',
    'ax 15 0 528ac0',
    'ax 16 0 530f70',
    'ax 17 0 5296e0',
    'ax 18 0 52bda0',
    'ax 19 0 4ac6d0',
    'ax 1a 0 5e03d0',
    'ax 1b 0 52c0f0',
    'ax 1c 0 52c2d0',
    'ax 1d 0 528370',
    'ax 64 0 4ea0a0',
    'ax 65 0 648c50',
    'ax ce 0 64c070',
    'ax d1 0 648dd0',
    'ax d5 0 648e60',
    'ax d6 0 5d5e20',
    'ax d7 0 5d5e90',
    'ax d8 0 648d10',
    'ax d9 0 649e30',
    'ax da 0 648ec0',
    'ax db 0 585b70',
    'ax dc 0 648d90',
    'ax dd 0 648f10',
    'ax 12c 0 64a4f0',
    'ax 12e 0 5d8560',
    'ax 12f 0 5d8530',
    'ax 130 0 648f70',
    'ax 131 0 648f40',
    'ax 132 0 5db9f0',
    'ax 133 0 648fb0',
    'ax 134 0 5d8500',
    'ax 191 0 62c860',
    'ax 192 0 61e2f0',
    'ax 193 0 621770',
    'ax 197 0 61e360',
    'ax 19b 0 631670',
    'ax 19d 0 61e4a0',
    'ax 19e 0 621a10',
    'ax 19f 0 627ea0',
    'ax 1a2 0 61e3b0',
    'ax 1a3 0 61e500',
    'ax 1a4 0 61e570',
    'ax 1a5 0 627d80',
    'ax 1a6 0 6492c0',
    'ax 1b2 0 528320',
    'ax 1b4 0 6493c0',
    'ax 1b5 0 649400',
    'ax 1b6 0 6492f0',
    'ax 1b7 0 648ff0',
    'ax 1f6 0 4210b0',
    'ax 1f7 0 421110',
    'ax 1f8 0 6118d0',
    'ax 1fa 0 40d430',
    'ax 1fb 0 523440',
    'ax 1fc 0 611910',
    'ax 1fd 0 649030',
    'ax 1fe 0 6490b0',
    'ax 1ff 0 522810',
    'ax 200 0 611980',
    'ax 201 0 6119b0',
    'ax 202 0 40d470',
    'ax 203 0 5df620',
    'ax 204 0 649100',
    'ax 25a 0 5e1f90',
    'ax 25b 0 5e2020',
    'ax 25c 0 5e2060',
    'ax 25d 0 5e20a0',
    'ax 25e 0 5e20d0',
    'ax 25f 0 5e2100',
    'ax 260 0 5e2130',
    'ax 261 0 5e21c0',
    'ax 262 0 5e21f0',
    'ax 263 0 4212f0',
    'ax 264 0 5e2190',
    'ax 265 0 5e2160',
    'ax 266 0 5e1fe0',
    'ax 267 0 611950',
    'ax 268 0 649070',
    'ax 269 0 5e2220',
    'ax 26a 0 5e2250',
    'ax 2bd 0 4352e0',
    'ax 2be 0 64c470',
    'ax 2bf 0 6491a0',
    'ax 2c0 0 649170',
    'ax 2c1 0 649140',
    'ax 2c2 0 649210',
    'ax 320 0 64a620',
    'ax 321 0 64a750',
    'ax 322 0 649250',
    'ax 323 0 649290',
    'ax 386 0 607ff0',
    'ax 3e8 0 649320',
    'ax 3e9 0 649350',
    'ax 3ea 0 649380',
    'ax 3eb 0 64a820',
    'ax 3ec 0 64cb90',
    'ax 44d 0 4b3580',
    'ax 44e 0 4b34c0',
    'ax 4b0 0 64a910',
    'ax 515 0 5ea180',
    'ax 516 0 5e9d30',
    'ax 517 0 5e9da0',
    'ax 578 0 40af70',
    'ax 579 0 402a70',
    'ax 57a 0 402ac0',
    'eax 0 0 401600 429500',
    'eax 3 0 983b10',
    'eax 4 0 983c40',
    'eax 5 0 983b60',
    'eax 6 0 983450',
    'eax 7 0 983ac0',
    'eax 8 0 983c20',
    'eax 9 0 983c00',
    'eax a 0 983c60',
    'eax b 0 983c80',
    'eax c 0 983be0',
    'eax e 0 983570',
    'eax 3e8 0 85aef0',
    'eax 9c4 0 85ae30',
    'eax fa0 0 753ef0',
    'eax 1770 0 85ad60',
    'eax 2710 0 82d240',
    'eax 61a8 0 776ab0 855280',
    'eax 9c40 0 824820',
    'eax c350 0 824f20',
    'eax ea60 0 8804d0',
    'eax ee30 0 86d810',
    'eax 107ac 0 753ea0',
    'eax 124f8 0 870020',
    'eax 186a0 0 826330',
    'eax 249f0 0 879ab0',
    'eax 26548 0 831060',
    'eax 30d40 0 85f1c0',
    'eax 39210 0 8910b0',
    'eax 3d090 0 880350',
    'eax 43238 0 85f050',
    'eax 493e0 0 885eb0',
    'eax 49f98 0 890fd0',
    'eax 5b8d8 0 830fa0',
    'eax 155cc0 0 8612c0',
    'eax 16e360 0 845cd0',
    'eax 225510 0 874c90',
    'eax 7a1200 0 874bd0',
    'eax b71b00 0 890f60',
    'eax d454f8 0 982d90',
    'eax d4cad8 0 58ca90',
    'eax d4ccc0 0 58d930',
    'eax d4d918 0 58db60',
    'eax d4db00 0 58dc10',
    'eax d4e7a0 0 58f0a0',
    'eax d4e988 0 58fa20',
    'eax d4eb50 0 58fb50',
    'eax d4fd90 0 592470',
    'eax d54dd0 0 401460',
    'eax eedc3c 0 982d80',
    'eax eeefe4 0 982dc0',
    'eax eef380 0 982de0',
    'eax eef4b0 0 99c540',
    'eax f8c110 0 448cc0',
    'eax f8c2d8 0 448ce0',
    'eax f8c498 0 448cf0',
    'eax f8c660 0 448cd0',
    'eax f8c898 0 4494d0',
    'eax f8de78 0 44e1d0',
    'eax f91944 0 982da0',
    'eax f91948 0 982db0',
    'eax 2faf080 0 753eb0 753ec0',
    'eax 62617365 0 4527a0',
    'eax 636e6672 0 6e0010',
    'eax 6d63746c 0 59e300',
    'eax 6e61746e 0 6e0300',
    'eax 6e636672 0 6e0b00',
    'eax 6e636c72 0 6e0cb0',
    'eax 6e636f72 0 6e0f50',
    'eax 6e657773 0 6e1150',
    'eax 6e6f7465 0 6e1730',
    'eax 6e736672 0 6e1440',
    'eax 6e746672 0 6e1780',
    'eax 70657273 0 4bd340',
    'eax 70736672 0 6e1920',
    'eax 73637263 0 99b180',
    'eax 736d706e 0 6e1ce0',
    'eax 736e6672 0 6e1ec0',
    'eax 73716164 0 6e22c0',
    'eax 73716672 0 6e2420',
    'eax 76706672 0 6e0120',
    'held c 8 52c2e0',
    'held 10 8 52c2f0',
    'held 34 10 8b4c50',
    'held 34 34 8b4c40',
    'held 34 70 8b4c00',
    'held 34 74 8b4c10',
    'held 34 78 8b4c20',
    'held 34 7c 8b4c30',
    'held 34 80 8b4cc0',
    'held 34 84 8b4cd0',
    'held 34 88 8b4ce0',
    'held 34 8c 8b4c60',
    'held 34 90 8b4c70',
    'held 34 94 8b4c80',
    'held 34 98 8b4c90',
    'held 34 9c 8b4ca0',
    'held 34 a0 8b4cb0',
    'held 34 a4 8b4cf0',
    'held 34 a8 8b4d00',
    'held 38 10 8b4620',
    'held 38 34 8b4610',
    'held 38 70 8b4590',
    'held 38 74 8b45a0',
    'held 38 78 8b45e0',
    'held 38 7c 8b45d0',
    'held 38 80 8b45f0',
    'held 38 84 8b4600',
    'held 38 88 8b45b0',
    'held 38 8c 8b45c0',
    'held 58 10 8b4950',
    'held 58 28 8b48c0',
    'held 58 34 8b4960',
    'held 58 70 8b48d0',
    'held 58 74 8b4940',
    'held 58 78 8b4910',
    'held 58 7c 8b4920',
    'held 58 80 8b48f0',
    'held 58 84 8b48e0',
    'held 58 88 8b4990',
    'held 58 8c 8b4900',
    'held 58 90 8b4980',
    'held 58 94 8b4970',
    'held 58 98 8b4930',
    'held 58 9c 8b49c0',
    'held 58 a0 8b49d0',
    'held 58 a4 8b49e0',
    'held 58 a8 8b49f0',
    'held 58 ac 8b49b0',
    'held 58 b0 8b49a0',
    'held 58 b4 8b4a00',
    'jump 0 -1c 9983c0>9986d0',
    'jump 0 -14 448390>98cab0 4483b0>448350 448870>448820 448980>448930 448ac0>448a70 449440>448530 449850>4498b0',
    'jump 0 -14 44a390>449740 44b1a0>44b840 44b210>44b3c0 44b930>44b900 44e200>44e210 452840>4536b0 452ef0>452ec0',
    'jump 0 -14 459d90>45a350 45cca0>45cdc0 45ee00>45f830 45fc30>49f6d0 460e50>4610b0 46e460>46f290 471fe0>472260',
    'jump 0 -14 478ff0>4794e0 479ca0>47a1b0 480fd0>481540 483150>483240 483e20>4843e0 4889c0>4892d0 48c720>48c9a0',
    'jump 0 -14 48f950>48f960 49b690>49b8a0 49c4e0>49c540 49cc00>49cc60 49dc70>49def0 49e340>49e4d0 49f080>49f2c0',
    'jump 0 -14 4a1870>4a20d0 4a3c00>4a3ee0 4a4460>4a4590 4a4f10>4a5830 4a8780>4a8860 4a9c50>4a9f20 4ae640>4ae840',
    'jump 0 -14 4b0f30>4b1840 4b30f0>4b3100 4c1600>4c1800 4cfa10>4cfc70 4e2110>4e2b40 4e5d80>4e6040 4e81a0>4e85c0',
    'jump 0 -14 4e9b50>4e9f80 4ea9f0>4eaba0 4ef730>4ef940 4f28f0>4f2ce0 4f4330>4f4aa0 503d10>504db0 508070>5080e0',
    'jump 0 -14 510e50>511c00 519e70>51c1f0 51f040>51f220 522660>522750 539390>5394e0 539fb0>53a050 53a3a0>53a3b0',
    'jump 0 -14 53cb00>53da20 53e290>53e2a0 58cba0>58cbb0 58cf90>58cfa0 58daf0>58db00 58dc30>58dc40 58e480>58e490',
    'jump 0 -14 58e760>58e770 58e8b0>58e8c0 58ee40>58ee50 58f020>58f030 58f180>58f190 58f2c0>58f2d0 58fa40>58fa50',
    'jump 0 -14 590750>590760 5919a0>591a90 591a80>591a30 591c60>591c70 592490>5924a0 5925f0>9f65c0 5926d0>5926e0',
    'jump 0 -14 5928b0>592ce0 592ed0>592ee0 593110>593120 5934c0>99c550 5a7610>5a7620 5ab5d0>5ab9d0 5b2550>594210',
    'jump 0 -14 5b53c0>5b5580 5b9fa0>5ba430 5be700>5bff30 6e9200>6e9210 6ec120>710300 6f3bf0>6f3c00 6f63c0>6f63d0',
    'jump 0 -14 6f8e10>6f94c0 6f96d0>99c5e0 701600>701610 98ed00>98ee10',
    'jump 0 -10 4483a0>448350 448860>448820 448970>448930 448ab0>448a70 449430>448530 449840>4498b0 44a380>449740',
    'jump 0 -10 44b190>44b840 44b200>44b3c0 44b920>44b900 44e1f0>44e210 452830>4536b0 452ee0>452ec0 459d80>45a350',
    'jump 0 -10 45cc90>45cdc0 45edf0>45f830 45fc20>49f6d0 460e40>4610b0 46e450>46f290 471fd0>472260 478fe0>4794e0',
    'jump 0 -10 479c90>47a1b0 480fc0>481540 483140>483240 483e10>4843e0 4889b0>4892d0 48c710>48c9a0 48f940>48f960',
    'jump 0 -10 49b680>49b8a0 49bef0>49c1c0 49c4d0>49c540 49cbf0>49cc60 49dc60>49def0 49e330>49e4d0 49f070>49f2c0',
    'jump 0 -10 4a1860>4a20d0 4a3bf0>4a3ee0 4a4450>4a4590 4a4f00>4a5830 4a8770>4a8860 4a9c40>4a9f20 4ae630>4ae840',
    'jump 0 -10 4b0f20>4b1840 4b30e0>4b3100 4c15f0>4c1800 4cfa00>4cfc70 4e2100>4e2b40 4e5d70>4e6040 4e8190>4e85c0',
    'jump 0 -10 4e9b40>4e9f80 4ea9e0>4eaba0 4ef720>4ef940 4f28e0>4f2ce0 4f4320>4f4aa0 503d00>504db0 508060>5080e0',
    'jump 0 -10 510e40>511c00 519e60>51c1f0 51f030>51f220 522650>522750 539380>5394e0 539fa0>53a050 53a390>53a3b0',
    'jump 0 -10 53caf0>53da20 53e280>53e2a0 58cb90>58cbb0 58cf80>58cfa0 58dae0>58db00 58dc20>58dc40 58e470>58e490',
    'jump 0 -10 58e750>58e770 58e8a0>58e8c0 58ee30>58ee50 58f010>58f030 58f170>58f190 58f2b0>58f2d0 58fa30>58fa50',
    'jump 0 -10 590740>590760 591990>591a90 591a70>591a30 591c50>591c70 592480>5924a0 5925e0>9f65c0 5926c0>5926e0',
    'jump 0 -10 5928a0>592ce0 592ec0>592ee0 593100>593120 5934b0>99c550 5a7600>5a7620 5ab5c0>5ab9d0 5b2540>594210',
    'jump 0 -10 5b53b0>5b5580 5b9f90>5ba430 5be6f0>5bff30 6e91f0>6e9210 6ec110>710300 6f3be0>6f3c00 6f63b0>6f63d0',
    'jump 0 -10 6f8e00>6f94c0 6f96c0>99c5e0 7015f0>701610 98ecf0>98ee10',
    'jump 0 -c 72cb20>72cc30 72cb30>72cc50 72cb40>72cc10 97f4a0>97f570 982210>982220',
    'jump 0 -4 402910>402920 4029f0>402a00 402af0>402ad0 40af80>40b000 421690>421200 4216a0>4210c0 4216b0>421300',
    'jump 0 -4 449860>449870 44d2e0>44d2c0 4b4490>4b3590 4b44a0>4b4590 4b44b0>4b34d0 4ea580>4ea0b0 5d5ff0>5d5ea0',
    'jump 0 -4 5d6000>5d5e30 5dba00>5dc2b0 5dc1c0>5ddf90 5ea090>5e9d40 5ea0a0>5e9db0 5ea190>5ea1c0 6092a0>607f60',
    'jump 0 -4 6092b0>608000 6216e0>61e300 6216f0>4352f0 621700>61e450 621710>61e510 6218a0>6218b0 6278f0>627940',
    'jump 0 -4 627a20>627a70 627b90>627c00 627ca0>627d00 627d90>627e50 627eb0>627f10 627f90>628030 649e40>64a080',
    'jump 0 -4 649e50>648a80 649e60>64a1b0 649f50>649ee0 64a070>64a000 64a140>64a150 64a290>64aeb0 64a410>64a3a0',
    'jump 0 -4 64a470>64a480 64a570>64a520 64a630>64a640 64a7e0>64a770 64a8a0>64a830 64a920>64a930 64bca0>64bcb0',
    'jump 0 -4 64bd80>64bd90 64be50>64be60 64bf30>64c9c0 64bfa0>64bfb0 64c080>64c090 64c150>64caf0 64c1c0>64c1d0',
    'jump 0 -4 64c2b0>64c2c0 64c3a0>64c3b0 64c480>64c490 64c540>64c550 64cba0>64cbb0 64ce60>64f220',
    'jump 0 0 435aa0>4934d0 4482f0>9a4780 448340>4419f0 4484b0>441c00 448520>441f50 4485b0>441fc0 448620>4420a0',
    'jump 0 0 448690>442110 448700>442180 448790>4421f0 448810>442670 4488f0>4427b0 448a30>442820 448b60>443fa0',
    'jump 0 0 448bd0>444010 448c40>444080 448d00>4445a0 448d70>444750 4493b0>441ee0 449420>442030 4494e0>442900',
    'jump 0 0 449630>442970 4496b0>4429e0 449730>442a50 449830>442b90 4499a0>444160 449a60>4441d0 449ae0>444320',
    'jump 0 0 449b80>444390 449c30>444610 449cb0>445460 44a2f0>4408a0 44a370>442890 44a450>443de0 44a4f0>443e50',
    'jump 0 0 44a5f0>443ec0 44a6c0>443f30 44a740>4440f0 44a890>444240 44a930>4442b0 44a9d0>444890 44aa70>440830',
    'jump 0 0 44ab80>440df0 44ac20>4411c0 44acc0>441230 44ad60>445810 44b180>440e60 44b7c0>440ed0 44b830>440f40',
    'jump 0 0 44b8f0>440fb0 44d230>493af0 44e1c0>44c0a0 44f000>44f010 4527b0>4527c0 45fb80>499990 474870>4748a6',
    'jump 0 0 483600>44d330 489370>497320 49be70>49be80 49e320>98f070 4fd880>4f4c70 524a60>524920 535c70>534190',
    'jump 0 0 538680>441980 539cd0>441080 53a070>9a1200 53a380>442600 53bff0>442740 53dc30>440d80 53e080>9a1f00',
    'jump 0 0 560020>56005f 560044>56005f 58ca80>53daa0 58caa0>9ae9e0 58cab0>9aea30 58cac0>9af8b0 58cb80>4413d0',
    'jump 0 0 58cf70>440be0 58d920>443210 58dad0>443480 58db50>4432e0 58db90>58dba0 58e460>443960 58e740>443a30',
    'jump 0 0 58e890>442b20 58ee20>443bd0 58efe0>442e00 58f160>4414a0 58f2a0>442c60 58f660>443550 58fa10>443070',
    'jump 0 0 58fb40>443140 590730>443890 5916a0>4433b0 591980>9d8000 591a20>591050 591c40>4436f0 591f80>443ca0',
    'jump 0 0 5921f0>443620 592460>4437c0 5925d0>442fa0 5926b0>442d30 592890>443b00 592eb0>441300 5930f0>442ed0',
    'jump 0 0 5933c0>5933d0 593460>443d70 594040>442460 59eb60>441ac0 5a1120>441b90 5a1e60>442530 5a7140>441da0',
    'jump 0 0 5a9320>4422c0 5a9360>9a2e90 5a95c0>442390 5b20f0>441cd0 5b4900>4417e0 5b5160>444e40 5b5170>9d89b0',
    'jump 0 0 5b9f80>444bd0 5ba940>444ca0 5bb250>444d70 5c1650>444a30 5c24a0>874dc0 5c7290>444f10 5c8210>444b00',
    'jump 0 0 610d30>610620 657ba0>657780 65aec0>3ce39900 65f0a0>65e820 669eb0>669f62 66a230>66a242',
    'jump 0 0 67d210>67d23c 6a5d90>6a5c90 6b4970>6b3870 6e02f0>441150 6e07f0>6e04f0',
    'jump 0 0 6e1110>4457a0 6e15f0>446030 6e1c60>6e1c70 6e1fa0>445c20 6e2990>4418b0 6e3e20>441640 6e4b50>441710',
    'jump 0 0 6e54d0>445530 6e91e0>440970 6e97d0>6dfce0 6e9e00>461650 6eb320>445600 6ec100>4456d0 6f0730>4446e0',
    'jump 0 0 6f3bd0>440cb0 6f3f60>445e90 6f4200>9a2f30 6f4a00>441570 6f52e0>4f4d40 6f6220>440a40 6f8df0>441e70',
    'jump 0 0 6f96b0>445f60 6f9ef0>4458e0 6fa340>445b50 6fa9b0>445a80 6faa90>9a3830 6fab80>4459b0 700430>446100',
    'jump 0 0 700a60>444fe0 700cd0>444530 701ea0>444460 70a1b0>445dc0 70ade0>6e1e30 70b300>445cf0 70fc00>444820',
    'jump 0 0 712eb0>4450b0 712fb0>445180 7130b0>445250 7131b0>445320 7132b0>4453f0 713600>444960 75b940>752e30',
    'jump 0 0 7aedb0>7aa650 846cc0>7b5c00 895ef0>895750 895f00>895c00 99c530>99c380 99c5d0>440b10',
    'jump 0 c 44e100>9a0cb0',
    'jump 0 14 448310>9a0cb0',
    'jump 0 20 7a5290>79c830 7a52a0>79c7a0 7a52b0>79c740 7a52c0>79c6f0',
    'jump 0 28 7f33a0>97ab00',
    'jump 0 130 847370>846b40 847380>846bf0',
    'jump 0 164 4e74b0>4e65c0',
    'jump 0 168 4a4270>59de90',
    'jump 0 184 4a5a10>529180',
    'jump 0 1d8 473000>523b80',
    'jump 4 -1a4 7714e0>790920 771510>771520 771540>78fec0 771550>7909e0',
    'jump 4 -38 79a490>76aed0 79a4a0>76af20 79a4b0>76af50 79a4c0>7cd900 79a4e0>76dad0 79a550>76c360',
    'jump 4 -1c 726f60>7602c0 726f70>760410 726f80>726440 726f90>75ee40 726fa0>75ebe0 726fb0>7264e0 726fc0>726500',
    'jump 4 -1c 726fd0>726520 726fe0>726540 726ff0>726560 727000>75f590 727010>75f5e0 727020>7265a0 727030>7265e0',
    'jump 4 -1c 727040>75f0d0 727050>726610 727060>726630 727070>726650 727080>726670 727090>401860 7270a0>726690',
    'jump 4 -1c 7270b0>7266b0 7270c0>7266d0 7270d0>7266f0 7270e0>75f010 7270f0>726720 727100>726740 727110>75f8d0',
    'jump 4 -1c 727120>75f8f0 727130>726780 727140>75f240 727150>75f200 727160>75f130 727170>75f020 727180>75f040',
    'jump 4 -1c 727190>75f050 7271a0>7608c0 7271c0>75f530 7271d0>75f880 7271e0>75f6b0 7271f0>75f730 727200>75f7f0',
    'jump 4 -1c 727210>75f790 727220>761e40 727230>761e00 727240>726890 727250>7268b0 727260>7268d0 727270>7268f0',
    'jump 4 -1c 727280>726910 727290>726930 7272a0>726950 7272b0>65db20 7272c0>65db30 7272d0>7269a0 7272e0>7269d0',
    'jump 4 -1c 727300>6c8910 727310>75f0f0 727320>982d40 727330>75f390 727340>75f3a0 727350>75f3b0 727360>75f3c0',
    'jump 4 -1c 727370>75f3d0 727380>75f3e0 727390>75f3f0 7273a0>75f400 7273b0>75f420 7273c0>75f440 7273d0>75f460',
    'jump 4 -1c 7273e0>75f480 7273f0>75f4a0 727400>75f4c0 727410>75f2e0 727420>75f2c0 727430>75f2a0 727440>75f280',
    'jump 4 -1c 727450>761c90 727460>761cd0 727470>761d10 727480>761d50 727490>75ede0 7274a0>75ecf0 7274b0>75ed20',
    'jump 4 -1c 7274c0>69ca50 7274d0>75f000 7274e0>726bc0 7274f0>75eff0 727500>726bf0 727510>5ea7b0 727570>726c60',
    'jump 4 -1c 7275e0>726c80 7275f0>726dd0',
    'jump 4 -18 798170>760410 798180>726440 7981a0>75ebe0 7981e0>7264e0 7981f0>726500 798200>726520 798210>726540',
    'jump 4 -18 798220>726560 798230>75f590 798290>726630 7982a0>726650 7982b0>726670 7982c0>401860 7982f0>7266d0',
    'jump 4 -18 798340>75f8d0 798370>75f240 798380>75f200 798390>75f130 7983a0>75f020 7983b0>75f040 7983c0>75f050',
    'jump 4 -18 7983d0>7608c0 7983e0>75f530 7983f0>75f880 798420>75f7f0 798430>75f790 798440>761e40 798450>761e00',
    'jump 4 -18 798460>726890 798470>7268b0 798480>7268d0 7984b0>726930 7984c0>726950 7984e0>65db30 7984f0>7269a0',
    'jump 4 -18 798500>7269d0 798510>6c8910 798520>75f0f0 798530>982d40 798540>75f390 7985b0>75f400 7985c0>75f420',
    'jump 4 -18 7985d0>75f440 7985e0>75f460 7985f0>75f480 798600>75f4a0 798610>75f4c0 798620>75f2e0 798630>75f2c0',
    'jump 4 -18 798640>75f2a0 798650>75f280 798660>761c90 798670>761cd0 798680>761d10 798690>761d50 7986a0>75ede0',
    'jump 4 -18 7986b0>75ecf0 7986c0>75ed20 7986d0>69ca50 7986e0>75f000 798700>75eff0 798720>5ea7b0 798730>726c60',
    'jump 4 -18 798790>726c80 7987a0>726dd0',
    'jump 4 -4 79a590>78fec0',
    'jump 4 0 723130>799af0 723140>72bdc0 723150>799b30 7232b0>723170 7232d0>79c4d0 7232e0>79c520 7232f0>982d70',
    'jump 4 0 723300>79c540 723310>401870 723320>401860 723330>982d40 7263d0>726c10 7263e0>761770 7263f0>75fd90',
    'jump 4 0 726400>75fec0 726410>7602c0 726420>760410 726430>726440 726450>75ee40 726460>75ebe0 726470>726480',
    'jump 4 0 726490>7264a0 7264b0>7264c0 7264d0>7264e0 7264f0>726500 726510>726520 726530>726540 726550>726560',
    'jump 4 0 726570>75f590 726590>7265a0 7265d0>7265e0 7265f0>75f0d0 726600>726610 726620>726630 726640>726650',
    'jump 4 0 726660>726670 726680>726690 7266a0>7266b0 7266c0>7266d0 7266e0>7266f0 726700>75f010 726710>726720',
    'jump 4 0 726730>726740 726750>75f8d0 726760>75f8f0 726770>726780 726790>75f240 7267a0>75f200 7267b0>75f130',
    'jump 4 0 7267c0>75f020 7267d0>75f040 7267e0>75f050 7267f0>7608c0 726800>75f530 726810>75f880 726820>75f6b0',
    'jump 4 0 726830>75f730 726840>75f7f0 726850>75f790 726860>761e40 726870>761e00 726880>726890 7268a0>7268b0',
    'jump 4 0 7268c0>7268d0 7268e0>7268f0 726900>726910 726920>726930 726940>726950 726970>65db20 726980>65db30',
    'jump 4 0 726990>7269a0 7269c0>7269d0 7269e0>6c8910 7269f0>75f0f0 726a00>75f390 726a10>75f3a0 726a20>75f3b0',
    'jump 4 0 726a30>75f3c0 726a40>75f3d0 726a50>75f3e0 726a60>75f3f0 726a70>75f400 726a80>75f420 726a90>75f440',
    'jump 4 0 726aa0>75f460 726ab0>75f480 726ac0>75f4a0 726ad0>75f4c0 726ae0>75f2e0 726af0>75f2c0 726b00>75f2a0',
    'jump 4 0 726b10>75f280 726b20>761c90 726b30>761cd0 726b40>761d10 726b50>761d50 726b60>75ede0 726b70>75ecf0',
    'jump 4 0 726b80>75ed20 726b90>69ca50 726ba0>75f000 726bb0>726bc0 726bd0>75eff0 726be0>726bf0 726c00>5ea7b0',
    'jump 4 0 726c50>726c60 726c70>726c80 726dc0>726dd0 726f20>727580 726f40>79c930 726f50>79c980 727520>5229e0',
    'jump 4 0 727530>727540 727550>79c9f0 727560>874dc0 76d950>76aed0 76d960>76af20 76d970>76af50 76d9c0>7cd900',
    'jump 4 0 76dac0>76dad0 76def0>76afe0 76df10>76c360 76df30>76c7c0 7714c0>771fe0 771560>76fc50 790aa0>790020',
    'jump 4 0 790ab0>790920 798150>797c70 79a450>79a1a0 79a470>79a480',
    'jump 4 24 7271b0>401860 7272f0>7ed390',
    'jump 4 cc 76d830>75ebe0 76d870>7264e0 76d880>726500 76d890>726520 76d8a0>726540 76d8c0>75f590 76da50>75f130',
    'jump 4 cc 76da60>75f020 76da80>75f050 76dbf0>7269a0 76dc40>982d40 76de30>75ede0 76dee0>5ea7b0 7714f0>401860',
    'lea 20 0 7a52d0',
    'lea 60 0 537c40',
    'lea 168 0 4a8760',
    'lea 174 0 4a8750',
    'lea 184 0 4ee0c0',
    'lea 198 0 4ee0b0',
    'lea 1a0 0 478fd0',
    'lea 204 0 519e50',
    'u16 20 0 440810',
    'u16 22 0 440820',
    'u16 64 0 455210',
    'u16 90 0 986a10',
    'u16 92 0 986a20',
    'u32 4 0 753e50',
    'u32 10 0 5227d0',
    'u32 18 0 7a5270',
    'u32 1c 0 7a5280',
    'u32 5c 0 64a760',
    'u32 12c 0 8b8710',
    'u32 164 0 478fc0',
    'u8 3c 0 677140',
    'u8 3d 0 677150',
    'u8 68 0 537c60',
    'u8 2f95 0 4a4130',
  ];
  const eaxNow = R => (R.regs && R.regs.eax ? u32(R.regs.eax) : 0);
  const KINDS = {
    abs: p => R => R.m.u32(p),
    lea: p => (R, t) => u32(t + p),
    u8: p => (R, t) => lo(eaxNow(R), R.m.u8(u32(t + p))),
    u16: p => (R, t) => lo16(eaxNow(R), R.m.u16(u32(t + p))),
    u32: p => (R, t) => R.m.u32(u32(t + p)),
    al: p => R => lo(eaxNow(R), p),
    ax: p => R => lo16(eaxNow(R), p),
    eax: p => () => u32(p),
    held: (p, q) => (R, t, ...a) => R.vcall(R.m.u32(u32(t + p)), q, ...a),
    jump: (p, q, b) => (R, t, ...a) => R.call(b, u32(t - (p ? R.m.u32(u32(t - p)) : 0) + q), ...a),
  };
  const RET = { u8: 'u8', al: 'u8', u16: 'u16', ax: 'u16' };
  for (const row of SMALL) {
    const [kind, p, q, ...list] = row.split(' ');
    for (const x of list) {
      const [a, b] = x.split('>').map(v => parseInt(v, 16));
      if (!P[a]) def(a, 0, RET[kind] || 'u32', KINDS[kind](parseInt(p, 16), parseInt(q, 16), b));
    }
  }

  const api = { PORTS: P, SPEC, SMALL, HIT };
  if (node) module.exports = api;
  else root.CMGameDaySea = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
