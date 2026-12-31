// W2C: news asked, as it comes to a player, what it has to do with him: is it
// about a club of his (vf 0x28), is there still something to answer (vf 0x48),
// whom is it about (vf 0x44). 0064f3a0 asks all three, only for a club
// somebody manages. With the functions these need, and readers nothing else
// uses. Ported from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md,
// section 30). Conventions as in game-day-yr1.js.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, vb, caller, regs, seh, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };
  const PART = 0x009824d0, DB = 0x00d54ec8, QSORT = 0x00a4010e, U8 = 0x009741a0, U16 = 0x009741b0, U32 = 0x00974210;
  const DAY = 0x00d54f9c, YEAR = 0x00d54f9e;

  // ---- is there still something to answer ----------------------------------------------

  // use(address, saved registers, words of its own, body): x has the call c,
  // the message t, its words d(offset), the player and gone(why): the message
  // is closed (+0x1e bit 8, +0x1c why, +0x1d 2)
  function use(addr, saved, own, body) {
    def(addr, 1, 'none', (R, t, player) => {
      const m = R.m, E = R.sp;
      t = u32(t); player = u32(player);
      save(R, u32(E - 4 * own), ...saved);
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 4 * own - 4 * saved.length), r);
      const gone = (why = 0xff) => {
        h((addr & 0xffff).toString(16) + ':' + why);
        m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
        m.w8(u32(t + 0x1c), why);
        m.w8(u32(t + 0x1d), 2);
      };
      const part = a => c.A(PART, null, m.u8(a));
      body({ R, m, E, t, r, c, player, gone, part, d: o => m.u32(u32(t + o)), him: () => vb(m, player, 4), clubOf: () => c.X(vb(m, player, 4), 0x90) });
    });
  }
  const word = (m, a, o) => m.u32(u32(a + o));
  const CONTRACTS = 0x00d0d30a, JOBS = 0x00d0d30f, MARKET = 0x00d0d312;
  // his nation or club set against the one of a record (its +0x1c)
  const same = (x, owner) => x.c.A(0x007220b0, x.him()) === x.c.A(0x00753030, owner);

  use(0x005603f0, [], 0, x => { if (x.d(0x30) === 0) x.gone(); });
  use(0x00569800, [], 0, x => { if (x.d(0x3c) === 0) x.gone(); });
  use(0x00574760, [], 0, x => { if (x.m.u8(u32(x.d(0x24) + 0xe5)) === 0) x.gone(); });
  use(0x0055a6a0, ['esi'], 0, x => { if (x.d(0x20) === 0 || x.c.A(0x00722090, x.d(0x20)) === 0) x.gone(); });
  use(0x00574430, ['esi', 'edi'], 0, x => {
    const { m, t, c, d } = x, was = m.u16(u32(t + 0x34));
    if (c.a(0x0078c690, d(0x20)) !== 0) x.gone();
    const now = c.A(0x0074fe00, d(0x20)) & 0xffff;
    m.w16(u32(t + 0x34), now);
    if (now !== was) m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
  });
  use(0x005698e0, ['esi'], 0, x => {
    const { m, t, d } = x, it = x.c.X(d(0x24), 0xe4, d(0x28));
    if (it === 0) return x.gone();
    const bit = m.u8(u32(it + 0x26)) >> 3 & 1;
    if (m.u8(u32(t + 0x2c)) === 0) { if (bit) x.gone(1); } else if (!bit) x.gone(3);
  });
  // a fixture of a club at a date (+0x20, +0x30)
  const fixture = x => x.c.A(0x007f2900, x.c.A(0x007f1790, x.t), x.d(0x20), u32(x.t + 0x30));
  use(0x00559e60, ['esi'], 1, x => {
    const { m, E, t, c } = x;
    m.w32(u32(E - 4), t);
    const f = fixture(x), k = m.u8(u32(t + 0x46));
    if (f === 0 || i8(k) >= i8(m.u8(u32(f + 0x14)))) return x.gone();
    m.w8(u32(E - 4), k);
    if (c.X(u32(f + 0xc), 0x24, m.u32(u32(E - 4))) === 0) x.gone();
  });
  use(0x0055a320, ['esi', 'edi'], 0, x => {
    const { c, d } = x, f = x.r.edi = fixture(x);
    if (f === 0) return x.gone(3);
    if (c.a(0x0055a2b0, f, d(0x24)) === 0) return x.gone(4);
    if (c.a(0x0080afd0, f, d(0x24)) !== 0) x.gone(1);
  });
  // an offer of a job (+0x20 the man, +0x24 the club)
  use(0x00554000, ['esi', 'edi'], 0, x => {
    const { m, c, d } = x, jobs = x.r.edi = x.part(JOBS);
    if (c.A(0x0074f5b0, d(0x24), 0) !== 0) return x.gone();
    const job = c.A(0x005dab40, jobs, d(0x20), word(m, d(0x24), 0x1c));
    if (job === 0) return x.gone();
    const state = m.u8(u32(job + 8));
    if (state !== 1) x.gone(state === 3 ? 7 : state === 2 ? 0xb : 0xff);
  });
  // a contract a club offers (who: 1 or 2)
  const offer = (x, part, who) => x.c.A(0x005e0440, part, x.player, who, word(x.m, x.d(0x24), 8), word(x.m, x.d(0x20), 8), -1, 0);
  use(0x00553890, ['ebx', 'ebp', 'esi'], 0, x => {
    const { m, c, d, r } = x, part = r.ebp = x.part(CONTRACTS);
    const it = c.X(d(0x20), 0xc8, d(0x24), 0);
    if (it === 0) return x.gone(2);
    if (m.u8(u32(it + 8)) !== 4 || c.A(0x00723c90, d(0x20)) === 0) return x.gone();
    save(x.R, u32(x.E - 0xc), 'edi');
    c.esp = u32(x.E - 0x10);
    r.edi = x.player;
    if (x.player === 0) return h('553996');                                    // untested
    if (x.clubOf() === 0 || word(m, x.clubOf(), 0x1c) !== word(m, d(0x24), 0x1c)) return x.gone();
    r.ebx = 2;
    const o = offer(x, part, 2);
    if (o === 0) return;
    const state = m.u8(u32(o + 0x1ec));
    if (state === 1) x.gone(1); else if (state === 5) x.gone(2);
  });
  use(0x00554ab0, ['esi'], 0, x => {
    const { m, E, c, d, r } = x;
    if (x.player === 0) return x.gone();
    save(x.R, u32(E - 4), 'edi');
    c.esp = u32(E - 8);
    const his = r.edi = c.A(0x007220b0, x.him()), its = c.A(0x0074f5b0, d(0x24), 1);
    c.esp = u32(E - 4);
    if (his !== its) return x.gone();
    const it = c.X(d(0x20), 0xe4, d(0x24));
    if (it === 0 || c.a(0x005237f0, it) === 0) return x.gone();
    if (c.A(0x00722030, d(0x20)) === 0) return;
    if (c.X(vb(m, c.A(0x00722030, d(0x20)), 4), 0xc8, d(0x24), 0) !== 0) x.gone(1);
  });
  use(0x005569c0, ['ebx', 'ebp', 'esi', 'edi'], 0, x => {
    const { m, c, d, r } = x;
    r.ebp = x.player;
    if (x.player === 0 || d(0x20) === 0) return x.gone();
    r.edi = word(m, d(0x24), 0x1c);
    if (!same(x, r.edi)) return x.gone();
    const man = r.edi = c.A(0x00722030, d(0x20));
    if (man === 0) return x.gone();
    if (m.u8(u32(d(0x24) + 0x24)) === 0) {
      const club = r.ebx = word(m, d(0x24), 0x1c);
      if (c.A(0x00722d10, vb(m, man, 4)) !== club) return x.gone();
    } else if (word(m, c.X(vb(m, man, 4), 0x84), 0x1c) !== word(m, d(0x24), 0x1c)) return x.gone();
    // the clubs he will not go to: a list walked with its own place in it (+0x60)
    m.w32(u32(man + 0x60), word(m, man, 0x58));
    for (;;) {
      const at = word(m, man, 0x60);
      if (at === 0) break;
      const entry = m.u32(at);
      m.w32(u32(man + 0x60), word(m, at, 4));
      if (entry === 0) break;                                                  // untested
      const club = word(m, entry, 4);
      if (club === 0 || word(m, club, 8) !== word(m, d(0x24), 0x1c) || m.u8(u32(entry + 8)) !== 1) continue;
      return x.gone();                                                         // untested
    }
    const part = x.part(CONTRACTS);
    if (d(0x20) !== 0 && offer(x, part, 2) !== 0) x.gone();
  });
  use(0x005573d0, ['ebx', 'esi', 'edi'], 1, x => {
    const { m, E, t, c, d, r } = x;
    m.w32(u32(E - 4), 0);
    r.ebx = lo(r.ebx, 2);
    const y = m.u16(u32(t + 0x6a)), day = m.u16(u32(t + 0x68));
    if ((y !== 0x76c || day !== 0) && (y < m.u16(YEAR) || (y === m.u16(YEAR) && i16(day) < i16(m.u16(DAY))))) x.gone(2);
    r.edi = x.player;
    if (x.player === 0 || x.clubOf() === 0) return x.gone();
    const nation = r.edi = c.A(0x0074d2e0, x.clubOf());
    if (nation !== c.A(0x0074d2e0, d(0x5c))) x.gone();
  });
  // a transfer (+0x2c its number, +0x20 the player, +0x24 the club)
  use(0x00581f40, ['ebx', 'esi', 'edi'], 0, x => {
    const { R, m, E, t, c, d, r } = x;
    const market = r.edi = x.part(MARKET);
    c.esp = u32(E - 0x10);
    const deals = x.part(CONTRACTS);
    c.esp = u32(E - 0xc);
    r.ebx = deals;
    const it = c.A(0x006c3330, market, d(0x2c));
    if (it === 0) return x.gone();
    if (word(m, it, 0x20) !== d(0x30)) return x.gone(2);
    const state = m.u8(u32(it + 0x24));
    if (state === 3) return x.gone(3);
    if (state !== 1) return x.gone();
    r.edi = x.player;
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    if (x.player === 0) x.gone();
    else {
      r.ebp = word(m, d(0x24), 0x1c);
      const his = c.A(0x007220b0, x.him());
      m.w32(u32(E + 4), his);
      if (c.A(0x00753030, r.ebp) !== his) x.gone();
    }
    r.ebp = 8;
    const nation = () => c.A(0x0074d2e0, d(0x24));
    if (d(0x24) !== 0 && nation() !== 0 && word(m, nation(), 0xd0) !== 0 && c.x(word(m, nation(), 0xd0), 0x94) === 0) {
      c.X(t, 0x50, x.player);
      if (c.x(t, 0x34) === 3) x.gone(0x13);
    }
    const o = offer(x, deals, 1);
    if (o === 0) return;
    const at = m.u8(u32(o + 0x18));
    if (at === 5) x.gone(2); else if (at === 4) x.gone(3);
  });
  use(0x00584c90, ['ebx', 'ebp', 'esi', 'edi'], 0, x => {
    const { m, E, t, c, d, r } = x;
    const jobs = r.ebx = x.part(JOBS);
    c.esp = u32(E - 0x14);
    const market = x.part(MARKET);
    c.esp = u32(E - 0x10);
    r.ebp = market;
    if (x.player === 0) return x.gone();
    const owner = r.edi = word(m, d(0x24), 0x1c);
    if (owner === 0) return x.gone();
    const his = c.A(0x007220b0, x.him());
    m.w32(u32(E + 4), his);
    if (c.A(0x00753030, owner) !== his) return x.gone();
    const job = c.A(0x005dab40, jobs, d(0x20), word(m, d(0x24), 0x1c));
    if (job === 0 || m.u8(u32(job + 9)) !== m.u8(u32(t + 0x2c))) return x.gone();
    const it = c.A(0x006c3330, market, word(m, job, 0xc));
    if (it !== 0 && c.a(0x00719d10, it) !== 0) x.gone();
  });
  use(0x00585980, ['esi'], 0, x => {
    const { m, t, c, d } = x, it = c.A(0x006c3330, x.part(MARKET), d(0x30));
    if (it === 0) no(0x005859c2);                                              // it reads through 0
    if (word(m, it, 0x20) !== d(0x34)) x.gone();
    if (m.u8(u32(it + 0x24)) !== m.u8(u32(t + 0x2c))) x.gone();
  });
  use(0x00586420, ['esi', 'edi'], 0, x => {
    const { m, c, d, r } = x, market = r.edi = x.part(MARKET), man = c.A(0x00722050, d(0x20));
    if (man === 0 || c.x(man, 0x50, 0, 0) === 0) return x.gone();
    const from = d(0x24), it = c.A(0x006c6060, market, d(0x20), from, from === d(0x28) ? d(0x2c) : d(0x28));
    if (it !== 0 && c.a(0x00719d10, it) === 0) return x.gone(0x15);
    const last = c.A(0x006c47b0, market, d(0x20));
    if (last === 0) return x.gone();
    if (word(m, last, 0x18) === d(0x24) || word(m, last, 0x1c) === d(0x24)) x.gone(0xd);
  });
  use(0x00588c30, ['ebx', 'esi', 'edi'], 0, x => {
    const { m, c, d, r } = x, market = r.ebx = x.part(MARKET);
    r.edi = x.player;
    if (x.player !== 0 && x.clubOf() !== d(0x24)) return x.gone();
    if (c.A(0x0076f250, x.player, 4, 0) === 0) return x.gone();
    const auction = r.edi = c.A(0x006c3ea0, market);
    if (auction === 0 || i16(m.u16(u32(auction + 0x24))) >= i16(m.u16(u32(auction + 0x1c)))) return x.gone();
    if (c.a(0x006c5740, auction, c.A(0x0074d2e0, d(0x24))) !== 0) x.gone();
  });

  // ---- is it about him --------------------------------------------------------------------

  // the league of the club he is with (vf 0x98) or himself, set against the
  // message's word `what`; `flag` keeps the answer (clear: put to 0 first)
  function about(addr, what, flag, { clear = true, zero = false, self = false } = {}) {
    def(addr, 1, 'u8', (R, t, player) => {
      const m = R.m, E = R.sp;
      t = u32(t); player = u32(player);
      save(R, E, 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: t }));
      if (flag && clear) m.w8(u32(t + flag), 0);
      const him = () => vb(m, player, 4);
      if (c.A(0x00722030, him()) === 0) { h((addr & 0xffff).toString(16) + ':0'); return 0; }
      const v = self ? him() : c.X(him(), 0x98);
      if ((zero && v === 0) || v !== m.u32(u32(t + what))) return 0;
      if (flag) m.w8(u32(t + flag), 1);
      return 1;
    });
  }
  about(0x00549c40, 0x58, 0x70);
  about(0x00549ea0, 0x64, 0x6c);
  about(0x00558930, 0x20, 0x2b, { zero: true });
  about(0x0055e800, 0x24, 0x108, { zero: true });
  about(0x0055ef70, 0x20, 0, { zero: true });
  about(0x0055f280, 0x24, 0, { zero: true });
  about(0x0055f4a0, 0x20, 0x2d, { clear: false, zero: true });
  about(0x0055f7c0, 0x20, 0x3a, { self: true });
  about(0x0055fad0, 0x20, 0, { self: true });
  def(0x0054c010, 1, 'u8', (R, t, player) => {
    const m = R.m, E = R.sp;
    t = u32(t); player = u32(player);
    save(R, E, 'edi');
    if (m.u32(u32(t + 0x20)) === 0) return 0;                                  // untested
    save(R, u32(E - 4), 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const man = r.esi = c.A(0x00722030, vb(m, player, 4));
    if (man === 0) return 0;                                                   // untested
    const area = o => m.u32(u32(o + 0x9c)), league = c.X(vb(m, man, 4), 0x98);
    if (league !== 0 && area(league) === area(m.u32(u32(t + 0x20)))) return 1;
    r.edi = area(m.u32(u32(t + 0x20)));
    return c.X(vb(m, man, 4), 0x60) === r.edi ? 1 : 0;
  });

  // ---- whom is it about ---------------------------------------------------------------------

  def(0x0054ae80, 0, 'u32', (R, t) => {
    const m = R.m, l = m.u32(u32(u32(t) + 0x20));
    return i8(m.u8(u32(l + 0x60))) > 0 ? caller(R, R.sp, regs(R, {})).X(u32(l + 0x58), 0x24, 0) : 0;
  });
  def(0x005698a0, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + (R.m.u8(u32(u32(t) + 0xa8)) !== 0 ? 0x30 : 0x24))));
  def(0x00585670, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + (R.m.u8(u32(u32(t) + 0x2c)) === 0x12 ? 0x28 : 0x24))));

  // ---- a fixture at a date --------------------------------------------------------------------

  // 007f2900 (a competition, a date; ret 8): the first of the days' list
  // (+4) that is it; the list sorted when it is not found at first
  def(0x007f2900, 2, 'u32', (R, t, comp, date) => {
    const m = R.m, E = R.sp, list = u32(t + 4);
    m.w32(0x00d55760, comp);
    save(R, E, 'ebx', 'esi');
    m.w16(0x00d5576e, m.u16(u32(date + 6)));
    save(R, u32(E - 8), 'edi');
    m.w16(0x00d5576c, m.u16(u32(date + 4)));
    const r = regs(R, { esi: list }), c = caller(R, u32(E - 0xc), r);
    for (let k = 0; k < 2; k++) {
      const n = i16(m.u16(u32(list + 8)));
      if (k !== 0 && m.u32(u32(list + 4)) !== 0 && n >= 2) c.A(QSORT, null, m.u32(u32(list + 4)), u32(n), 4, 0x00809fd0);
      const at = c.A(0x007f1b50, list, 0x0080a090);
      if (at !== 0) return m.u32(at);
    }
    return 0;
  });
  // 007f1b50 (a function; ret 4): the place in a sorted list it gives 0 for
  def(0x007f1b50, 1, 'u32', (R, t, fn) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'edi');
    const n = m.u16(u32(t + 8));
    if (n === 0) return 0;
    save(R, u32(E - 0xc), 'esi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x10), r);
    for (let a = 0, b = n - 1; i16(a) <= i16(b);) {
      const k = Math.trunc((i16(a) + i16(b)) / 2), at = u32(m.u32(u32(t + 4)) + 4 * i16(k));
      r.ebx = u32(a); r.edi = u32(b); r.esi = u32(k);
      const v = i32(c.A(u32(fn), null, at));
      if (v === 0) return u32(m.u32(u32(t + 4)) + 4 * i16(k));
      if (v < 0) b = k - 1; else a = k + 1;
    }
    return 0;
  });
  // 0080a090 (cdecl; a place in the list): the date asked for against it, and
  // the competition's number
  def(0x0080a090, 1, 'u32', (R, _, at) => {
    const m = R.m, E = R.sp;
    save(R, u32(E - 8), 'esi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: u32(at) }));
    c.X(m.u32(u32(at)), 0x1c, u32(E - 8));
    const y = m.u16(u32(E - 2)), y0 = m.u16(0x00d5576e), d = i16(m.u16(u32(E - 4))), d0 = i16(m.u16(0x00d5576c));
    if (y < y0 || (y === y0 && d < d0)) return 1;
    if (y > y0 || d > d0) return NONE;
    const comp = m.u32(0x00d55760);
    return comp === 0 ? 0 : u32(m.u32(u32(comp + 8)) - m.u32(u32(m.u32(u32(m.u32(u32(at)) + 4)) + 8)));
  });
  // 00809fd0 (cdecl; two places): by the date, then the competition's number
  def(0x00809fd0, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, 0x00a7dcf8);
    save(R, u32(E - 0x1c), 'esi', 'edi');
    const a = m.u32(u32(pa)), b = m.u32(u32(pb));
    const c = caller(R, u32(E - 0x24), regs(R, { esi: a, edi: b }));
    c.X(a, 0x1c, u32(E - 0x1c));
    m.w32(u32(E - 4), 0);
    c.X(b, 0x1c, u32(E - 0x14));
    done();
    const ya = m.u16(u32(E - 0x16)), yb = m.u16(u32(E - 0xe)), da = i16(m.u16(u32(E - 0x18))), db = i16(m.u16(u32(E - 0x10)));
    if (ya < yb || (ya === yb && da < db)) return NONE;
    if (ya > yb || da > db) return 1;
    return u32(m.u32(u32(m.u32(u32(a + 4)) + 8)) - m.u32(u32(m.u32(u32(b + 4)) + 8)));
  });
  // 0055a2b0, 0080afd0 (a club; ret 4): is it one of a day's clubs; and what
  // the second list (+0x18) has in its place
  function among(addr, found) {
    def(addr, 1, 'u8', (R, t, club) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const first = addr === 0x0055a2b0;
      const r = regs(R, { edi: t }), c = caller(R, u32(E - (first && m.u32(u32(t + 0x10)) === 0 ? 0x10 : 0x14)), r);
      if (first) save(R, u32(E - 8), 'esi', 'edi'); else save(R, u32(E - 8), 'ebx', 'esi', 'edi');
      m.w32(u32(E - 4), u32(E + 4));
      m.w32(u32(E - 8), 0x00af2fa4);
      let at = -1;
      if (m.u32(u32(t + 0x10)) !== 0) {
        if (first) save(R, u32(E - 0x10), 'ebx');
        const last = i8(m.u8(u32(t + 0x14))) - 1;
        r.ebx = u32(last);
        for (let k = 0; k <= last; k++) {
          r.esi = k;
          if (c.a(m.u32(0x00af2fa4), u32(E - 8), u32(m.u32(u32(t + 0x10)) + 4 * k)) !== 0) { at = k; break; }
        }
      }
      return found(m, c, t, at);
    });
  }
  among(0x0055a2b0, (m, c, t, at) => (at !== -1 ? 1 : 0));
  among(0x0080afd0, (m, c, t, at) => (at === -1 || at >= i8(m.u8(u32(t + 0x20))) ? 0 : c.x(u32(t + 0x18), 0x24, at)));

  // ---- the market --------------------------------------------------------------------------------

  // 006c3ea0: the first of a list at +0x464, or 0
  def(0x006c3ea0, 0, 'u32', (R, t) => (R.m.u8(u32(t + 0x46c)) === 0 ? 0 : caller(R, R.sp, regs(R, {})).X(u32(t + 0x464), 0x24, 0)));
  // 006c5740 (a nation; ret 4): a byte of its entry, from the last one; 1 without
  def(0x006c5740, 1, 'u8', (R, t, nation) => {
    const m = R.m, E = R.sp, list = u32(t + 0x14);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(nation), edi: list }), c = caller(R, u32(E - 0xc), r);
    for (let k = i16(m.u16(u32(t + 0x1c)) - 1); k > -1; k--) {
      r.esi = k;
      const x = c.X(list, 0x24, k);
      if (m.u32(x) === u32(nation)) return m.u8(u32(x + 0xa));
    }
    return 1;
  });

  // ---- read and written -------------------------------------------------------------------------

  def(0x0079c560, 1, 'u8', (R, _, s) => (caller(R, R.sp, regs(R, {})).a(0x00974400, u32(s), 0) !== 0 ? 1 : 0));
  // 00721f80 (thiscall; a text or 0): the name +0x1c copied into it
  def(0x00721f80, 1, 'u32', (R, t, out) => {
    out = u32(out);
    save(R, R.sp, 'esi');
    if (out !== 0) caller(R, u32(R.sp - 4), regs(R, { esi: out })).A(0x0097ab00, u32(out + 0xc), u32(t + 0x1c));
    return out;
  });
  // 00721fa0: the same with the name at +0x28
  def(0x00721fa0, 1, 'u32', (R, t, out) => {
    out = u32(out);
    save(R, R.sp, 'esi');
    if (out !== 0) caller(R, u32(R.sp - 4), regs(R, { esi: out })).A(0x0097ab00, u32(out + 0xc), u32(t + 0x28));
    return out;
  });
  // 00784ac0 (the stream; ret 4): an agreement written (00784fb0 reads it)
  def(0x00784ac0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: s, edi: t })), d = o => m.u32(u32(t + o));
    const b = o => c.a(0x00974400, s, m.u8(u32(t + o))) !== 0, w = v => c.a(0x00974410, s, v) !== 0;
    const person = o => c.a(0x0072c4d0, DB, d(o), s, 0) !== 0, club = o => c.a(0x0040f610, DB, d(o), s) !== 0;
    const nation = () => {
      const x = d(0x18);
      return m.u8(u32(s + 8)) === 0 ? c.a(0x00414530, DB, x, s) !== 0 : w(x !== 0 ? m.u32(u32(x + 8)) : NONE);
    };
    return w(m.u16(0x00d22da8)) && person(4) && nation() && person(8) && club(0xc) && person(0x2c)
      && c.a(0x00974520, s, d(0x30), d(0x34)) !== 0 && c.a(0x00974440, s, d(0x38)) !== 0
      && c.x(u32(t + 0x3c), 0xc, s) !== 0 && c.x(u32(t + 0x44), 4, s) !== 0 && b(0x26) && b(0x25) && w(m.u16(u32(t + 0x28))) && b(0x80)
      && club(0x10) && club(0x14) && c.a(0x00411d90, u32(t + 0x1c), s) !== 0 && b(0x24) ? 1 : 0;
  });
  // 00793fc0 (the stream; ret 4): a statement written: four lists of persons,
  // three persons and a club, what and when
  def(0x00793fc0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: s, edi: t }), c = caller(R, u32(E - 8), r), d = o => m.u32(u32(t + o));
    const w = v => c.a(0x00974410, s, v) !== 0, b = o => c.a(0x00974400, s, m.u8(u32(t + o))) !== 0;
    const person = o => c.a(0x0072c4d0, DB, d(o), s, 0) !== 0;
    if (!w(m.u16(0x00d23020)) || !w(m.u16(u32(t + 0x34)))) return 0;           // untested
    save(R, u32(E - 8), 'ebx', 'ebp');
    c.esp = u32(E - 0x10);
    for (const o of [0x2c, 0x3c, 0x4c, 0x5c]) {
      if (o !== 0x2c && !w(m.u16(u32(t + o + 8)))) return 0;                   // untested
      r.ebx = 0;
      const n = i16(m.u16(u32(t + o + 8)));
      if (n > 0) r.ebp = u32(t + o);
      for (let k = 0; k < i16(m.u16(u32(t + o + 8))); r.ebx = ++k) {
        if (c.a(0x0072c4d0, DB, c.under([s, 0], () => c.X(u32(t + o), 0x24, k)), s, 0) === 0) return 0;   // untested
      }
    }
    return person(4) && person(8) && c.a(0x007388a0, DB, d(0xc), s, 0, 0) !== 0 && person(0x10) && b(0x14) && b(0x15)
      && c.a(0x00974440, s, d(0x18)) !== 0 && c.x(u32(t + 0x1c), 0xc, s) !== 0 && c.x(u32(t + 0x24), 0xc, s) !== 0 ? 1 : 0;
  });
  // 0055a4e0, 0055a520: a person and two dates
  def(0x0055a4e0, 1, 'u8', (R, t, s) => {
    const m = R.m;
    t = u32(t); s = u32(s);
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t, edi: s }));
    c.A(0x0072c4d0, DB, m.u32(u32(t + 0x20)), s, 0);
    c.X(u32(t + 0x24), 4, s);
    c.X(u32(t + 0x30), 4, s);
    return 1;
  });
  def(0x0055a520, 1, 'u8', (R, t, s) => {
    t = u32(t); s = u32(s);
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t, edi: s }));
    c.A(0x00741360, DB, u32(t + 0x20), s);
    c.X(u32(t + 0x24), 8, s);
    c.X(u32(t + 0x30), 8, s);
    return 1;
  });
  // 00406460 (the database; a place; ret 4): the competition there: of the first
  // list, past its end of the second, else 0
  def(0x00406460, 1, 'u32', (R, t, k) => {
    const m = R.m, l = m.u32(u32(u32(t) + 0xc)), n = k | 0;
    if (n === -1) return 0;
    const own = n < m.i32(u32(l + 0x14)), o = own ? u32(l + 0xc) : m.u32(l);
    if (!own && n >= m.i32(u32(o + 8))) return 0;
    m.w32(u32(R.sp + 4), n);
    return caller(R, u32(R.sp + 8), regs(R, {})).X(o, 0x24, n);
  });
  // 0073bc60 (the database; a place, the stream; ret 8): a competition by its
  // place in the list, checked by its number
  def(0x0073bc60, 2, 'u8', (R, t, out, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out); s = u32(s);
    const done = seh(R, E, 0x00a744af);
    try {
      save(R, u32(E - 0x2c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: out, edi: s, ebx: 0, ebp: t }), c = caller(R, u32(E - 0x3c), r);
      for (const o of [0x18, 0x14, 0x10]) m.w32(u32(E - o), 0);
      m.w32(out, 0);
      if (c.a(U16, s, u32(E - 0x28)) === 0) return 0;                          // untested
      const k = i16(m.u16(u32(E - 0x28)));
      if (k === -1) return 1;
      if (c.a(U8, s, u32(E + 4)) === 0 || c.a(U8, s, u32(E + 8)) === 0) return 0;   // untested
      if (m.u8(u32(E + 8)) === 0) {
        h('bee2');
        const x = c.A(0x00406460, t, k);
        m.w32(out, x);
        return x !== 0 ? 1 : 0;
      }
      if (c.a(U32, s, u32(E - 0x24)) === 0) return 0;                          // untested
      if (m.u8(u32(E + 4)) === 0xf) {                                          // with its name's record and colours: read over
        h('bd03');
        if (c.a(U8, s, u32(E - 0x29)) === 0 || c.a(0x0073bbe0, DB, u32(E - 0x20), s) === 0 || c.a(0x0079cb90, u32(E - 0x18), s) === 0) return 0;
      }
      const id = m.u32(u32(E - 0x24)), list = m.u32(u32(t + 0xc));
      if (k < m.i32(u32(list + 0x14))) {
        const x = c.X(u32(list + 0xc), 0x24, k);
        m.w32(out, x);
        if (x !== 0 && (c.X(x, 8) === id || id === NONE)) return 1;
      }
      const x = c.A(0x00406460, t, k);
      m.w32(out, x);
      if (x !== 0 && c.X(x, 8) === id) return 1;
      return no(0x0073bd9f);                                                   // not the one written: looked for
    } finally { done(); }
  });
  // 004e1e20 (a place, the stream, a list; ret 0xc): a player by his place,
  // checked by his number
  def(0x004e1e20, 3, 'u8', (R, t, out, s, list) => {
    const m = R.m, E = R.sp;
    out = u32(out); s = u32(s); list = u32(list);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: s, edi: out, ebx: u32(t) }), c = caller(R, u32(E - 0xc), r);
    m.w32(out, 0);
    if (c.a(U16, s, u32(E + 4)) === 0) return 0;                               // untested
    const k = i16(m.u16(u32(E + 4)));
    if (k === -1) return 1;
    if (c.a(U32, s, u32(E + 8)) === 0 || k < 0) return 0;                      // untested
    r.esi = list;
    const id = () => m.u32(u32(E + 8));
    if (k < m.i32(u32(list + 0x14))) {
      const x = c.X(u32(list + 0xc), 0x24, k);
      m.w32(out, x);
      if (x !== 0 && c.X(x, 8) === id()) return 1;
    }
    const l = m.u32(list), x = k < m.i32(u32(l + 8)) ? c.X(l, 0x24, k) : 0;
    m.w32(out, x);
    if (x === 0) return 0;                                                     // untested
    if (c.X(x, 8) !== id()) no(0x004e1ec6);                                    // looked for by his number
    const y = c.A(0x00404730, list, k);
    m.w32(out, y);
    return y !== 0 ? 1 : 0;
  });
  // 00784fb0 (the stream; ret 4): an agreement read, by the version its own
  // word at 00d22da8 says
  def(0x00784fb0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, EDITION = 0x00d22da8;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: s }), c = caller(R, u32(E - 8), r);
    const T = o => u32(t + o), num = (fn, o) => c.a(fn, s, T(o)) !== 0, person = o => c.a(0x00741360, DB, T(o), s) !== 0;
    const club = o => c.a(0x0040fb70, DB, T(o), s, m.u32(0x00d54edc)) !== 0;
    if (!(c.a(0x009741e0, s, EDITION) !== 0 && person(4) && c.a(0x00419130, DB, T(0x18), s, m.u32(0x00d54ef4)) !== 0 && person(8) && club(0xc)
      && person(0x2c) && num(0x00974330, 0x30) && num(U32, 0x38) && c.x(T(0x3c), 0x10, s) !== 0 && c.x(T(0x44), 8, s) !== 0)) return 0;   // untested
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    r.ebx = 0;
    const since = v => m.u16(EDITION) >= v;
    if (since(2)) { if (!(num(U8, 0x26) && num(U8, 0x25) && num(U16, 0x28))) return 0; }   // untested
    else { h('50c0'); m.w8(T(0x26), 0x14); m.w8(T(0x25), 0); m.w16(T(0x28), 0x1388); }
    if (since(3)) { if (!num(U8, 0x80)) return 0; } else { h('50ef'); m.w8(T(0x80), 0); }  // untested
    if (since(4)) { if (!(club(0x10) && club(0x14) && num(U16, 0x20) && num(U8, 0x24))) return 0; }   // untested
    else { h('5152'); m.w32(T(0x10), 0); m.w32(T(0x14), 0); m.w16(T(0x20), 0); m.w8(T(0x24), 0); }
    m.w16(EDITION, 4);
    return 1;
  });

  // ---- the names the match screen's box shows ------------------------------------------

  // 00781830 (string, form; ret 8): a city's name, whatever the form
  def(0x00781830, 2, 'u8', (R, t, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); out = u32(out);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0097ab00, out, u32(t + 4));
    return m.u8(u32(t + 0x10));
  });
  // 00793500 (string, form; ret 8): a ground's name; one ground has another
  // name in the code, taken when the string's language has it
  def(0x00793500, 2, 'u8', (R, t, out) => {
    const m = R.m, E = R.sp, OTHER = 0x00be9860, L = u32(E - 0x18);
    t = u32(t); out = u32(out);
    const undo = seh(R, E, 0x00a777c8);
    save(R, u32(E - 0x18), 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x20), r);
    const id = c.X(u32(t - 0xc), 8);
    r.edi = out;
    let other = 0;
    if (id === 0x23e56) {
      h('3530');                                                 // untested
      save(R, u32(E - 0x20), 'ebx');
      c.esp = u32(E - 0x24);
      c.A(0x0097cd70, L, OTHER);
      m.w32(u32(E - 4), 0);
      other = r.ebx = c.A(0x0097a3d0, out, L);
      m.w32(u32(E - 4), NONE);
      c.A(0x0097acb0, L);
      c.esp = u32(E - 0x20);
    }
    if (other !== 0) c.A(0x00977690, out, OTHER, 0); else c.A(0x0097ab00, out, u32(t + 4));
    undo();
    return m.u8(u32(t + 0x10));
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayUse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
