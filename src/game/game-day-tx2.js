// W2D: more words of the player's news (vf 0x18 of a message), and what they
// are put together from: the odds, the reasons of a man who won't sign, a
// match's name. As game-day-txt.js, whose scribe this uses; the long choices
// of a sentence are in game-day-txp.js (docs/game-w2c.md, section 32).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const WG = node ? require('./game-day-wg.js') : root.CMGameDayWg;
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const TXT = node ? require('./game-day-txt.js') : root.CMGameDayTxt;
  const PICK = node ? require('./game-day-txp.js') : root.CMGameDayTxp;
  const { u32, i32, i16, i8, f64, f32, caller, regs } = S08.HELP;
  const { scribe, words, by, pick, FULL, NEW_PARAGRAPH, NONE, FROM, COPY, END } = TXT;

  const P = TXT.PORTS;                                           // (words() defines there)
  const SPEC = TXT.SPEC;
  const def = (addr, args, ret, fn, extra) => { P[addr] = fn; SPEC[addr] = Object.assign({ args, ret }, extra || {}); };
  const h = k => { TXT.HIT.add(k); };
  const CDECL = { cdecl: true }, SHORT = 0x0097ab00, KIND = 0x0097d920;     // copy a string; say, or the special club's way
  const LINE = 0x00ac9c9c;                                       // a new line

  // ---- small ones ----------------------------------------------------------------

  // 009c55b0 (a, b, c, d): *c = a, *d = b + 1
  def(0x009c55b0, 4, 'u32', (R, t, a, b, c, d) => { R.m.w32(u32(c), u32(a)); R.m.w16(u32(d), (b + 1) & 0xffff); return u32(t); });
  // 00436b90 (a competition set's vf 0; free it or not; ret 4)
  def(0x00436b90, 1, 'u32', (R, t, free) => {
    const { c } = scribe(R, 0, 0);
    c.A(0x00986400, u32(t));
    if ((free & 1) !== 0) c.A(0x009740b0, null, u32(t));
    return u32(t);
  });
  def(0x00401360, 0, 'u32', R => R.m.u32(0x00d1f7dc));
  def(0x00401920, 0, 'u32', R => R.m.u32(0x00d0cc4c));
  // 00435220: the kind of the game's own competition set, or -1
  def(0x00435220, 0, 'u32', (R, t) => { const p = R.m.u32(u32(t + 0xa4)); return p === 0 ? NONE : caller(R, R.sp, regs(R, {})).X(p, 8); });

  // 0097bd00 (thiscall on a string's text; a place, a unit; ret 8): one unit set
  def(0x0097bd00, 2, 'none', (R, t, i, v) => {
    const m = R.m, c = caller(R, u32(R.sp - 0x10), regs(R, {}));
    let nd = m.u32(u32(t));
    if (u32(i) < m.u16(u32(nd + 4))) {
      nd = c.A(0x004b1710, nd, m.u16(u32(nd + 4)));
      m.w16(u32(m.u32(u32(nd + 8)) + 2 * i), v & 0xffff);
      c.X(m.u32(0x00d4bd14), 8);
    }
    m.w32(u32(t), nd);
  });
  // 009c5630 (a node; ret 4): put at the end of a list
  def(0x009c5630, 1, 'u32', (R, t, n) => {
    const m = R.m, last = m.u32(u32(t + 8));
    t = u32(t); n = u32(n);
    m.w32(last, n);
    m.w32(u32(n + 0x10), last);
    m.w32(u32(t + 8), u32(n + 0xc));
    m.w32(u32(n + 0xc), 0);
    m.w16(u32(n + 2), m.u16(u32(t + 0xe)));
    const p = u32(m.u32(u32(n + 8)) - 0x10);
    if (m.u32(u32(p + 8)) === 0) m.w32(u32(p + 8), n);
    return n;
  });

  // ---- names in the form asked for ----------------------------------------------------

  const DEFAULT = 0x00ab67c4, filledAt = (m, s) => m.u16(u32(m.u32(u32(s + 4)) + 4)) !== 0;
  const asked = (R, form, lit) => WG.strstr(R, form, lit) !== 0;
  // 00793820 (a string, a form; ret 8)
  def(0x00793820, 2, 'u8', (R, t, out) => { const x = scribe(R, u32(t), u32(out)); x.c.A(SHORT, x.out, u32(x.t + 0x14)); return x.b(0x20); });
  // 00797960 (a string, a form; ret 8): a result, the goals in the order asked for
  def(0x00797960, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out)), f = u32(form), a = x.s(8), b = x.s(9), AS_IS = 0x00c1cecc, TURNED = 0x00c1ceb0;
    const lit = asked(R, f, 0x00d232e8) ? AS_IS : asked(R, f, 0x00d232f4) ? TURNED : asked(R, f, 0x00d23300) ? (a > b ? AS_IS : TURNED)
      : asked(R, f, 0x00d23310) ? (b > a ? AS_IS : TURNED) : 0;
    if (lit) x.say(lit);
    x.num(1, a);
    x.num(2, b);
    return 0;
  });
  // 007760b0 (a string, a form; ret 8): one, short, or many of it
  def(0x007760b0, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out)), f = u32(form);
    let o = 4;
    if (f !== 0 && R.m.u8(f) !== 0 && !asked(R, f, 0x00d22b90)) o = asked(R, f, 0x00d22b98) ? 0x14 : asked(R, f, 0x00d22ba0) ? 0x24 : 4;
    x.c.A(SHORT, x.out, u32(x.t + o));
    return x.b(o + 0xc);
  });
  // 0048f700, 0048f790 (a string, a list of clicks; ret 8): a click on a
  // match's date, on how a goal was scored
  for (const [addr, date, club, n] of [[0x0048f700, 0x10, 0xc, 0], [0x0048f790, 0xc, 8, 0x14]]) {
    def(addr, 2, 'u8', (R, t, L) => {
      const x = scribe(R, u32(t), 0), { c } = x, V = x.S(0);
      const rec = c.A(0x0048e880, null, u32(t + date), x.d(club), n ? x.d(n) : NONE);
      c.A(0x00983dd0, V, rec);
      c.A(0x00986090, u32(L), 0x636c6b65, V);
      c.A(0x00982fd0, V);
      if (rec !== 0) c.X(rec, 0, 1);
      return 1;
    });
  }
  // 00564a60 (cdecl: the flags of a goal, a string, a number): how it was scored
  def(0x00564a60, 3, 'none', (R, t, f, out, n) => {
    const x = scribe(R, 0, u32(out), 4);
    for (const lit of said(u32(f), n | 0)) x.say(lit);
  }, CDECL);
  // (one of the original's cases has no end of its own: the next sentence
  // follows it into the same string, 00564f30)
  const said = (f, n) => { const v = PICK.goal(f, n); return v === 0 ? [] : v === 0x00b49024 ? [v, 0x00b48ff4] : [v]; };
  // 0074ae20 (a string, a form; ret 8): so of the account of a goal
  def(0x0074ae20, 2, 'u8', (R, t, out) => {
    const x = scribe(R, u32(t), u32(out)), s = x.open(x.S(0));
    x.c.A(0x00564a60, null, x.d(0x18), s, x.d(0x14));
    x.c.A(SHORT, x.out, s);
    x.drop(s);
    return 0;
  });
  def(0x00402900, 0, 'u32', R => R.m.u32(0x00d21dd0));
  // 00977b20 (cdecl: a string, a number, small letters or not): up to twenty in words
  def(0x00977b20, 3, 'none', (R, t, out, n, small) => {
    const x = scribe(R, 0, u32(out));
    n = u32(n);
    h('words:' + n);
    if (n > 0x14) x.c.A(0x0097efd0, x.out, n);
    else x.c.A(KIND, x.out, GM.imm(GM.imm(((small & 0xff) !== 0 ? 0x00977e28 : 0x00977e7c) + 4 * n, 4) + 7, 4), 0);
  }, CDECL);
  // 0097efd0 (a number; ret 4)
  def(0x0097efd0, 1, 'u32', (R, t, n) => { scribe(R, 0, 0).c.A(0x0097d840, u32(t), u32(n)); return u32(t); });

  // 0097a280: the number a text begins with, 0 when there is none
  def(0x0097a280, 0, 'u32', (R, t) => {
    const m = R.m, node_ = m.u32(u32(t + 4)), n = m.u16(u32(node_ + 4)), p = m.u32(u32(node_ + 8));
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(m.u16(u32(p + 2 * i)));
    const q = /(-?)([0-9 \t\n\r][^]*)$/.exec(s.slice(Math.max(0, s.search(/-?[0-9 \t\n\r]/))));
    if (!q) return 0;
    const v = parseInt(q[2], 10) || 0;
    return u32(q[1] ? -v : v);
  });
  // 00431980 (a number; ret 4): the word for a kind of player of that number
  def(0x00431980, 1, 'u32', (R, t, k) => {
    const m = R.m, l = m.u32(u32(t)), base = m.u32(u32(l + 4)), n = m.u32(u32(l + 8)), c = caller(R, u32(R.sp - 0x80), regs(R, {}));
    for (let i = 0; base !== 0 && i < n; i++) { const p = m.u32(u32(base + 4 * i)); if (c.X(p, 8) === u32(k)) return p; }
    h('kind:none');
    return 0;
  });
  // 00772e40 (a string, which of its names; ret 8)
  def(0x00772e40, 2, 'u8', (R, t, out, n) => {
    const x = scribe(R, u32(t), u32(out)), { c } = x, k = i8(n);
    if (k > -1 && k < x.s(0x14)) {
      c.A(SHORT, x.out, c.X(u32(x.t + 0xc), 0x24, n & 0xff));
      if (x.filled(x.out)) { h('kind:name'); return x.b(0x1c); }
    }
    const id = u32(c.X(x.t, 8) - 1);
    if (id <= 0x87) {
      const at = GM.imm(0x00773a40 + 4 * id, 4);                 // push 0; push the word
      h('kind:' + id);
      if ((GM.imm(at + 2, 1) & 0xff) === 0x68) x.say(GM.imm(at + 3, 4));
    }
    return x.b(0x1c);
  });
  // 00773c60 (a string, a form; ret 8)
  def(0x00773c60, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out));
    if (x.t === 0) { x.say(DEFAULT); return 0; }
    const T = x.S(0);
    x.c.A(FROM, T, u32(form));
    const n = x.c.A(0x0097a280, T) & 0xff, v = x.c.A(0x00772e40, x.t, x.out, n) & 0xff;
    x.c.A(END, T);
    return v;
  });
  // 00773d00 (cdecl: a number, a string, which)
  def(0x00773d00, 3, 'u8', (R, t, k, out, n) => {
    const x = scribe(R, 0, u32(out)), p = i32(k) === -1 ? 0 : x.c.A(0x00431980, R.m.u32(0x00d54f10), u32(k));
    if (p === 0) { x.say(DEFAULT); return 0; }
    return x.c.A(0x00772e40, p, x.out, n) & 0xff;
  }, CDECL);

  // 00431b40 (a string, a form; ret 8): what is said of a player who is so
  // (two words of flags at +8, +0xc). The order of the questions and the
  // number of each word are in the function itself: it is followed in the
  // user's exe, a chain of tests of one flag each
  const reg4 = v => v & 7;
  function followed(at, first, second) {
    const g = new Array(8).fill(0);                              // eax ecx edx ebx esp ebp esi edi
    const byte = a => GM.imm(a, 1) & 0xff, dword = a => GM.imm(a, 4);
    let zero = true;
    for (let p = at, n = 0, pushed = -1; n < 4000; n++) {
      const op = byte(p), q = byte(p + 1), d = (q >> 3) & 7, s = q & 7;
      if (op === 0x8b && q >= 0xc0) { g[d] = g[s]; p += 2; }
      else if (op === 0x8b && (q & 0xc7) === 0x46) { g[d] = byte(p + 2) === 8 ? first : second; p += 3; }
      else if (op === 0x8b && (q & 0xc7) === 0x44) { g[d] = 0; p += 4; }
      else if (op === 0x33 && q >= 0xc0) { g[d] = u32(g[d] ^ g[s]); p += 2; }
      else if (op === 0x0b && q >= 0xc0) { g[d] = u32(g[d] | g[s]); zero = g[d] === 0; p += 2; }
      else if (op === 0x83 && (q & 0xf8) === 0xe0) { g[s] = u32(g[s] & GM.imm(p + 2, 1)); zero = g[s] === 0; p += 3; }
      else if (op === 0x81 && (q & 0xf8) === 0xe0) { g[s] = u32(g[s] & dword(p + 2)); zero = g[s] === 0; p += 6; }
      else if (op === 0x25) { g[0] = u32(g[0] & dword(p + 1)); zero = g[0] === 0; p += 5; }
      else if (op === 0x74 || op === 0x75) p += (op === 0x74) === zero ? 2 + GM.imm(p + 1, 1) : 2;
      else if (op === 0x0f && (q === 0x84 || q === 0x85)) p += (q === 0x84) === zero ? 6 + i32(dword(p + 2)) : 6;
      else if ((op & 0xf8) === 0x50 && reg4(op) <= 2) p += 1;
      else if (op === 0x6a) { pushed = GM.imm(p + 1, 1); p += 2; }
      else if (op === 0x68) { pushed = i32(dword(p + 1)); p += 5; }
      else if (op === 0xe9) p += 5 + i32(dword(p + 1));
      else if (op === 0xeb) p += 2 + GM.imm(p + 1, 1);
      else if (p === 0x004329a3) return pushed;
      else if (p === 0x004329ba) return -1;
      else throw new Error('00431b40: not followed at ' + p.toString(16));
    }
    throw new Error('00431b40: no end');
  }
  def(0x00431b40, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out)), { c, m } = x, own = c.X(m.u32(0x00d54f6c), 8) === 0x18 ? 1 : 0;
    const k = followed(0x00431b58, x.d(8), x.d(0xc));
    h('flags:' + k);
    return k < 0 ? own : c.A(0x00773c60, c.A(0x00431980, m.u32(0x00d54f10), k), x.out, u32(form)) & 0xff;
  });

  // 00720000 (the places a man plays in, a string, which; ret 0xc): the kind of player
  def(0x00720000, 3, 'u8', (R, t, f, out, n) => {
    const x = scribe(R, 0, u32(out)), is = v => (f & v) !== 0;
    const k = is(1) ? 1 : is(2) ? 2 : is(4) ? (is(0x200) && !is(0x80) && !is(0x800) ? 3 : !is(0x200) ? 4 : 5)
      : is(8) ? (!is(0x200) ? 6 : 8) : is(0x10) && !is(0x20) && is(0x200) ? 8
        : (is(0x10) || is(0x20)) && !is(0x40) ? (is(0x200) ? 9 : is(0x80) && is(0x800) ? 0xa : is(0x80) ? 0xb : 0xc)
          : is(0x20) && is(0x40) ? 0xd : !is(0x20) && is(0x40) && is(0x200) ? 0x88 : 0xf;
    h('place:' + k);
    const v = x.c.A(0x00773d00, null, k, x.out, n) & 0xff;
    if (k === 0xf && !x.filled(x.out)) x.say(DEFAULT);
    return v;
  });
  // 00720240 (a string, a form; ret 8): the places a man plays in, +4: short
  // (GK), medium, long or by their letters only
  const ROLES = {
    keeper: [0x00c0af84, 0x00c0a9a4, 0x00c0af80], sweeper: [0x00c0af70, 0x00c0a99c, 0x00c0af6c], back: [0x00c0af5c, 0x00c0a990, 0x00c0af58],
    low: [0x00c0af3c, 0x00c0a978, 0x00c0af38], high: [0x00c0af1c, 0x00c0a954, 0x00c0af18], middle: [0x00c0af08, 0x00c0a96c, 0x00c0af04],
    striker: [0x00c0aef4, 0x00c0aee8, 0x00c0aef0], forward: [0x00c0aed8, 0x00c0aecc, 0x00c0aed4],
    right: [0x00c0aec0, 0x00c0aeb8, 0x00c0af80], left: [0x00c0aeac, 0x00c0aea4, 0x00c0af6c], centre: [0x00c0ae98, 0x00c0ae90, 0x00c0af58],
  };
  def(0x00720240, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out)), { c } = x, f = u32(form), places = x.w(4), is = v => (places & v) !== 0;
    const A = x.open(x.S(0)), SIDE = x.open(x.S(1)), T = x.S(2);
    const end = v => { x.shut(SIDE); x.shut(A); return v; };
    const some = f !== 0 && R.m.u8(f) !== 0;
    const way = f !== 0 && asked(R, f, 0x00d1f7e0) ? 0 : f !== 0 && asked(R, f, 0x00d1f7e8) ? 1 : !some || asked(R, f, 0x00d1f7f0) ? 2
      : asked(R, f, 0x00d1f7f8) ? 4 : asked(R, f, 0x00d1f804) ? 5 : 3;
    h('places:' + way);
    if (way >= 4) {                                              // in words
      c.A(FROM, T, f);
      const v = c.A(0x00720000, x.t, places & 0xffff, x.out, c.A(0x0097a280, T) & 0xff) & 0xff;
      if (way === 4) c.A(0x0097bf70, x.out, NONE);
      c.A(END, T);
      return end(v);
    }
    const put = (lit, to) => { c.A(FROM, T, lit); x.join(T, to); c.A(END, T); };
    const copy = (from, to) => { c.A(COPY, T, from); x.join(T, to); c.A(END, T); };
    const tell = (l, to, slash) => {
      if (way === 3) { if (!x.filled(to)) put(l[2], to); return; }
      if (slash && x.filled(to)) put(0x00aed62c, to);
      x.say(l[way === 0 ? 0 : 1], A);
      copy(A, to);
    };
    if (is(1)) tell(ROLES.keeper, x.out, true);
    else {
      if (is(2)) tell(ROLES.sweeper, x.out, true);
      if (is(4)) tell(ROLES.back, x.out, true);
      if (is(8)) tell(ROLES.low, x.out, true);
      else if (is(0x20) && (is(0x10) || !is(0x40))) tell(ROLES.high, x.out, true);
      else if (is(0x10)) tell(ROLES.middle, x.out, true);
      if (is(0x40)) tell(is(0xa0) || is(0x1800) ? ROLES.forward : ROLES.striker, x.out, true);
    }
    if (is(0x800)) tell(ROLES.right, SIDE, way !== 0);
    if (is(0x80)) tell(ROLES.left, SIDE, way !== 0);
    if (is(0x700)) tell(ROLES.centre, SIDE, way !== 0);
    if (x.filled(SIDE)) {
      if (way === 2) { put(0x00c07ec8, x.out); copy(SIDE, x.out); put(0x00ae577c, x.out); } else { put(0x00ae2d84, x.out); copy(SIDE, x.out); }
    }
    return end(0);
  });

  // 0048e880 (cdecl: a date, a club, a number; -> the record): what a click on a date does
  def(0x0048e880, 3, 'u32', (R, t, date, club, n) => {
    // its frame as the original's: a record's value has a word never set, copied as it lies
    const x = scribe(R, 0, 0), { c, m } = x, F = u32(x.E - 0x30), tmp = u32(F + 0xc);
    c.esp = F;
    const rec = c.A(0x009740c0, null, 0x1c);
    const put = key => { c.A(0x00986090, rec, key, tmp); c.A(0x00982fd0, tmp); };
    if (rec === 0) return 0;                                     // untested
    c.A(0x00995ed0, rec, 0x6163746e, 0);
    c.A(0x009852a0, tmp, 0x4c494e4b); put(0x6163746e);
    c.A(0x009852a0, tmp, c.X(u32(date), 0x14)); put(0x64617465);
    c.A(0x00985240, tmp, u32(club) !== 0 ? m.u32(u32(club + 8)) : NONE); put(0x7465616d);
    if (i32(n) > -1) { h('date:number'); c.A(0x00985240, tmp, u32(n)); put(0x6d617474); }
    return rec;
  }, CDECL);

  // 004143b0 (-> ax): the kind of match, by what is told of it
  def(0x004143b0, 0, 'u16', (R, t) => {
    const m = R.m, b = o => m.u8(u32(t + o)), n = o => i8(b(o)), rate = f32(m, u32(t + 0x40)), of = n(0x44);
    if (b(0x29) !== 0) {
      if ((b(0x1f) || b(0x22)) && i16(m.u16(u32(t + 0x14))) < 0x1676 && ((n(0x36) > 4 && of > 0xa) || of > 0x19) && rate > f64(m, 0x00aca3c0)) return 1;
      if (of > 5 && b(0x1e)) { if (n(0x36) > 1) return 2; return of >= 0xa || b(0x1f) ? (of >= 0x14 ? 5 : 4) : 3; }
      if (b(0x23)) return 6;
      if (b(0x1e) && !b(0x1f)) return 3;
      return of >= 0xf || (b(0x22) && !b(0x1e)) ? 5 : 2;
    }
    if (b(0x28)) { if (b(0x1e) && rate < f64(m, 0x00ab6eb8)) return 7; if (!b(0x25)) return 8; }
    if (b(0x1e) && ![1, 8, 7, 2].includes(b(0x2a))) return n(0x36) > 1 ? 9 : of <= 0xa ? 0xb : 0xa;
    if ((of > 0x19 && b(0x28)) || of > 0x1e) return 5;
    if (!b(0x22) && b(0x38)) return 0xc;
    if (b(0x23)) return 6;
    return of < 6 ? 0xd : of < 0x14 ? (b(0x22) ? 0xe : 0xf) : 0x10;
  });

  // 007233a0 (cdecl: a list, a string): up to three men by name
  def(0x007233a0, 2, 'none', (R, t, list, out) => {
    const x = scribe(R, u32(list), u32(out)), n = Math.min(x.s(8), 3);
    if (n === 1) x.set(0x00adb7c4); else if (n >= 2) x.say(n === 2 ? 0x00afdfdc : 0x00afdfb0);
    for (let i = 0; i < n; i++) x.bind(i + 1, x.name(x.c.X(x.t, 0x24, i)));
  }, CDECL);

  // the last unit of a string replaced by the end of a sentence
  function endWith(x) {
    x.c.A(0x0097bc80, x.out, (x.m.u16(u32(x.m.u32(u32(x.out + 4)) + 4)) - 1) & 0xffff);
    x.add(0x00bf6260);
  }
  // 006275b0 (cdecl: flags, a string; -> the flag taken off): a match's importance
  const WEIGHT = [[1, 0x00bf6364], [2, 0x00bf62f8], [4, 0x00bf62d0], [0x40, 0x00bf6340], [0x80, 0x00bf6288], [0x100, 0x00bf6264]];
  def(0x006275b0, 2, 'u32', (R, t, flags, out) => {
    const x = scribe(R, 0, u32(out)), v = R.m.u32(u32(flags));
    x.set(FULL);
    const w = WEIGHT.find(q => (v & q[0]) !== 0);
    if (!w) { h('weight:none'); x.set(0x00bf6248); return 0; }
    h('weight:' + w[0]);
    R.m.w32(u32(flags), u32(v & ~w[0]));
    x.say(w[1]);
    endWith(x);
    return w[0];
  }, CDECL);

  // 00635a80 (cdecl: what was done, a string, 64 flags, a man): what the referee saw in it
  const SEEN = {
    1: [0x00bf9554, 0x00bf94f8, 0x00bf94b8, 0x00bf947c, 0x00bf9454, 0x00bf9418, 0x00bf93dc, 0x00bf9398, 0x00bf6e2c],
    4: [0x00bf9338, 0x00bf92fc, 0x00bf92a0, 0x00bf9240, 0x00bf91c8, 0x00bf9170, 0x00bf9170, 0x00bf9100, 0x00bf6bc4],
    8: [0x00bf90b8, 0x00bf9070, 0x00bf9028, 0x00bf8fc0, 0x00bf8f7c, 0x00bf8f48, 0x00bf8f08, 0x00bf8ed0, 0x00bf69c4],
    0x10: [0x00bf8eac, 0x00bf8e98], 0x20: [0x00bf8e60, 0x00bf8e3c], 0x40: [0x00bf8e14, 0x00bf8e00],
  };
  def(0x00635a80, 5, 'none', (R, t, what, out, lo, hi, man) => {
    const x = scribe(R, 0, u32(out)), k = [1, 4, 8, 0x10, 0x20, 0x40].find(q => (what & q) !== 0);
    x.set(FULL);
    if (!k) { h('seen:none'); x.set(0x00bf67fc); return; }
    let i = (lo & 0x40000000) !== 0 ? 0 : [1, 2, 4, 0x10, 0x20, 0x40, 0x80].findIndex(q => (hi & q) !== 0) + 1;
    if (i === 0 && (lo & 0x40000000) === 0) i = 8;
    h('seen:' + k + ':' + i);
    x.say(k >= 0x10 ? SEEN[k][i === 8 ? 1 : 0] : SEEN[k][i]);
    x.bind(1, x.name(u32(man)));
    endWith(x);
  }, CDECL);

  // 00763f30 (cdecl: 64 flags, which, a string): a word on the ground's state
  def(0x00763f30, 4, 'none', (R, t, lo, hi, which, out) => {
    which &= 0xff;
    const l = (lo & 0x101) !== 0 ? [[1, 0x00c12fb0], [2, 0x00c12f40]] : (lo & 2) !== 0 ? [[3, 0x00c13200], [4, 0x00c13190], [5, 0x00c13118]]
      : (lo & 0x14) !== 0 ? [[6, 0x00c13090], [7, 0x00c13010]] : [];
    const lit = by(which, l, 0);
    if (lit) { h('state:' + which); scribe(R, 0, u32(out)).say(lit); }
  }, CDECL);

  // 00621390 (cdecl: what he is, a man, a team, another man, a string): who said it
  const SOURCE = [[1, 0x00bf5684], [2, 0x00bf5668], [3, 0x00bf564c], [4, 0x00bf5630], [5, 0x00bf561c], [6, 0x00bf5684], [7, 0x00bf5684], [8, 0x00bf5604]];
  const ofNation = (x, team) => x.c.A(0x0074d2f0, team);
  def(0x00621390, 5, 'none', (R, t, what, man, team, other, out) => {
    const x = scribe(R, 0, u32(out)), A = x.open(x.S(0)), B = x.open(x.S(1));
    team = u32(team); what &= 0xff;
    const lit = by(what, SOURCE, 0);
    h('source:' + what);
    if (lit) x.say(lit);
    else if (what !== 9 && team !== 0 && ofNation(x, team) !== 0) { x.say(0x00bf55dc); x.bind(1, x.name(ofNation(x, team)), NONE); }
    else x.say(0x00bf55c8);
    for (const r of [u32(man), team, u32(other)]) if (r !== 0) x.bind(1, x.name(r));
    x.str(1, A);
    x.str(2, B);
    x.drop(B);
    x.drop(A);
  }, CDECL);

  // ---- the odds ----------------------------------------------------------------

  // the rows of an odds function, read in the user's exe: below which value,
  // what is said, which place in the order it is
  const ROWS = new Map();
  function rowsOf(at) {
    if (ROWS.has(at)) return ROWS.get(at);
    const rows = [];
    let below = 0, lit = 0;
    for (let p = at; rows.length < 64;) {
      const op = GM.imm(p, 1) & 0xff;
      if (op === 0xdc && GM.imm(p + 1, 1) === 0x1d) { below = GM.imm(p + 2, 4); p += 6; continue; }
      if (op === 0x68) { lit = GM.imm(p + 1, 4); p += 5; continue; }
      if (op === 0xe8) { p += 5; continue; }
      if (op === 0xb0 && (GM.imm(p + 2, 1) & 0xff) === 0xc3) {
        rows.push([below, lit, GM.imm(p + 1, 1)]);
        if (rows[rows.length - 1][2] === 0x64) break;
        below = 0;
        p += 3;
        continue;
      }
      p += 1;
    }
    ROWS.set(at, rows);
    return rows;
  }
  // (cdecl: a float, a string; -> its place, 0x64 none): the odds in words
  for (const at of [0x007bdc80, 0x007be110]) def(at, 2, 'u8', (R, t, bits, out) => {
    const m = R.m, v = f32(m, u32(R.sp + 4)), rows = rowsOf(at), nothing = rows[rows.length - 1];
    const row = v === 0 || v < f32(m, 0x00adb660) ? nothing : rows.find(q => q !== nothing && (q[0] === 0 || v < f64(m, q[0])));
    h('odds:' + at.toString(16) + ':' + row[2]);
    scribe(R, 0, u32(out)).say(row[1]);
    return row[2];
  }, CDECL);
  // (cdecl: flags, a string, a float): what the bookmakers think of the player's team
  function opinion(at, odds, choose) {
    def(at, 3, 'none', (R, t, flags, out, bits) => {
      const x = scribe(R, 0, u32(out)), T = x.open(x.S(0));
      x.c.A(odds, null, u32(bits), T);
      const lit = choose(u32(flags));
      h('opinion:' + lit.toString(16));
      x.say(lit);
      x.str(1, T);
      x.drop(T);
    }, CDECL);
  }
  const first = (v, pairs, other) => { const p = pairs.find(q => (v & q[0]) !== 0); return p ? p[1] : other; };
  opinion(0x007bedd0, 0x007bdc80, v => {
    const four = (v & 4) !== 0;
    if (v & 1) return four ? first(v, [[0x10, 0x00c23168], [0x20, 0x00c23060]], 0x00c22f88) : first(v, [[0x10, 0x00c22e70], [0x20, 0x00c22da0]], 0x00c22ca0);
    if (v & 2) return first(v, [[0x10, 0x00c22be0], [0x20, 0x00c22ac8], [8, 0x00c229b8]], 0x00c228e0);
    if (v & 0x80) return four ? 0x00c227a0 : 0x00c22660;
    if (v & 0x100) return four ? 0x00c22530 : 0x00c22418;
    if (v & 0x200) return four ? 0x00c22318 : 0x00c22228;
    return (v & 8) !== 0 ? 0x00c22150 : 0x00c22038;
  });
  opinion(0x007bf050, 0x007be110, v => first(v, [[1, 0x00c23cf0], [2, 0x00c23c20], [4, 0x00c23b48], [8, 0x00c23a58], [0x10, 0x00c23988]], 0x00c23888));
  opinion(0x007bef70, 0x007be110, v => first(v, [[1, 0x00c23778], [2, 0x00c236a0], [4, 0x00c235d0], [8, 0x00c234b8], [0x10, 0x00c233b0]], 0x00c23278));

  // the odds for a title (13: a league's own, 18: another competition's)
  const TOGETHER = [[0x00b10f9c, 0x00b10f58, 0x00b10f00, 0x00b10e98, 0x00b10e20], [0x00b10de8, 0x00b10d98, 0x00b10d38, 0x00b10cc8, 0x00b10c48]];
  function oddsNews(at, odds, up) {
    words(at, (x, part) => {
      const { c, m, t } = x, [A, B, C, D, E] = [0, 1, 2, 3, 4].map(x.S), one = (x.b(0x30) & 4) !== 0;
      const pair = i => c.X(u32(t + 0x24), 0x1c, i), club = p => x.name(m.u32(p)), value = p => m.u32(u32(p + 4));
      x.open(A);
      x.open(B);
      if (!part) {
        x.open(C);
        c.A(0x00621390, null, x.b(0x39), 0, 0, x.d(0x3c), C);
        const from = x.d(0x3c) !== 0;
        x.say(up && one ? (from ? 0x00b10aa0 : 0x00b10a54) : from ? 0x00b10a70 : 0x00b10a3c);
        x.rec(1, 0x20);
        x.str(1, C);
        for (const s of [C, B, A]) x.shut(s);
        return 1;
      }
      const count = x.s(0x2c), mine = x.s(0x38);
      let best = 0x64, n = 0;                                    // the favourites, of the same odds
      while (n < count) {
        const v = i8(c.A(odds, null, value(pair(n)), A) & 0xff);
        if (v > best) break;
        best = v;
        n++;
      }
      if (best === 0x64) { h('title:none'); x.drop(B); x.drop(A); return 0; }
      x.open(C);
      if (n >= 1 && n <= 5) x.say(TOGETHER[mine > n - 1 ? 1 : 0][n - 1], C);
      h('title:' + (mine > n - 1 ? 'they' : 'you') + ':' + n);
      let last = 0;
      for (let i = 0, k = 1; i < n; i++) {
        const p = pair(i), who = m.u32(p);
        last = value(p);
        if (i !== mine) x.bind(k++, x.name(who), 0, C);
      }
      c.A(odds, null, last, B);
      x.str(1, B, C);
      x.open(D);
      x.set(FULL, A);
      const all = Math.min(count, 6);
      let i = n;
      for (; i < all; i++) {                                     // the others
        const p = pair(i), who = club(p), v = value(p);
        x.say(i === all - 1 && n !== 5 ? 0x00b10c20 : i === all - 2 || i === 5 ? 0x00b10c00 : 0x00b10be0, A);
        x.bind(1, who, 0, A);
        c.A(odds, null, v, B);
        x.str(1, B, A);
        x.join(A, D);
      }
      let own = false;
      if (!up && x.b(0x2c) !== 0) own = m.u8(u32(m.u32(pair(i)) + 0x24)) === 1;
      x.open(E);
      c.A(up ? 0x007bedd0 : own ? 0x007bf050 : 0x007bef70, null, x.w(0x30) & 0xffff, E, x.d(0x34));
      x.say(up && one ? 0x00b10b58 : 0x00b10ad8);
      x.str(1, C);
      x.str(2, D);
      x.rec(1, 0x20);
      x.str(3, E);
      for (const s of [E, D, C, B, A]) x.drop(s);
    });
  }
  oddsNews(0x00550da0, 0x007bdc80, true);
  oddsNews(0x00551340, 0x007be110, false);

  // ---- a man's reasons ----------------------------------------------------------------

  // the sentences a block of the original pushes one after the other, one for
  // each mood a man can be in, the last for all others
  const MOODS = new Map();
  function mooded(at, mood, order = [2, 1, 5, 4]) {
    let l = MOODS.get(at);
    if (!l) {
      l = [];
      for (let p = at; l.length <= order.length; p++) {
        if (GM.imm(p, 1) !== 0x68) continue;
        const v = GM.imm(p + 1, 4);
        if (v >= 0x00ab0000 && v < 0x00d40000) { l.push(v); p += 4; }
      }
      MOODS.set(at, l);
    }
    const i = order.indexOf(mood);
    h('mood:' + at.toString(16) + ':' + mood);
    return l[i < 0 ? order.length : i];
  }
  // up to two reasons put into one string
  function reasons(x, S, n) {
    if (n === 1) x.c.A(SHORT, x.out, S[0]);
    else if (n === 2) { x.say(0x00b12c64); x.str(1, S[0]); x.str(2, S[1]); }
  }
  const FIVE = [0, 1, 2, 3, 4], shutAll = (x, S) => { for (const s of S.slice().reverse()) x.shut(s); };

  // 00580de0 (cdecl: reasons, a string, a mood; -> how many said): what is wrong with a contract
  const TERMS = [[1, 0x00580de0], [2, 0x00580e6a], [4, 0x00580eba, true], [8, 0x00580f1d], [0x10, 0x00580f76], [0x20, 0x00580fcf], [0x40, 0x00581028],
    [0x80, 0x00581081], [0x100, 0x005810da, true], [0x200, 0x00581137], [0x400, 0x00581191], [0x800, 0x005811eb], [0x1000, 0x00581245],
    [0x10000, 0x0058129f], [0x20000, 0x005812fb], [0x40000, 0x00581357]];
  def(0x00580de0, 3, 'u8', (R, t, flags, out, mood) => {
    const x = scribe(R, 0, u32(out)), S = FIVE.map(i => x.open(x.S(i)));
    let n = 0;
    for (const [bit, at, quiet] of TERMS) if (n < 2 && (flags & bit) !== 0 && !(quiet && (flags & 0x201) !== 0)) x.say(mooded(at, mood & 0xff), S[n++]);
    reasons(x, S, n);
    shutAll(x, S);
    return n;
  }, CDECL);

  // 00580360 (cdecl; -> how many said): why a man does not come: from and to
  // which team, whom he likes, the player, reasons, how keen, a league, a
  // string, a mood
  def(0x00580360, 10, 'u8', (R, t, from, to, him, liked, man, f, keen, league, out, mood) => {
    const x = scribe(R, 0, u32(out)), S = FIVE.map(i => x.open(x.S(i))), { m } = x, N = team => ofNation(x, team), of = nation => m.u32(u32(nation + 0x88));
    from = u32(from); to = u32(to); him = u32(him); liked = u32(liked); league = u32(league); mood &= 0xff;
    const has = bit => (f & bit) !== 0, same = to !== 0 && from !== 0 && N(from) === N(to);
    const SOME = [2, 5, 4];
    let n = 0;
    const say = (at, order) => { x.say(mooded(at, mood, order), S[n]); n++; };
    if (has(2) && from) say(0x005803cb, SOME);
    else if (has(0x100000) && from && liked) { say(0x0058041f); x.bind(1, x.name(liked), 0, S[0]); }
    else if (has(0x200000) && from) say(0x00580485, SOME);
    else if (has(0x400000) && to && from) say(0x005804d1);
    else if (has(0x200) && from) say(0x00580525);
    else if (has(0x100) && to && from) say(0x00580572);
    else if (has(8) && from) say(0x005805c3, [1, 5, 4]);
    else if (has(4) && from) say(0x0058060c);
    else if (has(0x40) && from) say(0x00580659);
    else if (has(0x40000)) say(0x005806a6);
    else if (has(0x80) && from) say(0x005806f2, SOME);
    else if (has(0x10) && from) say(0x0058073a);
    else if (has(0x20) && from) say(0x00580778);
    if (has(0x800) && from && league) { say(0x005807c6); x.bind(1, x.name(league), 0, S[n - 1]); }
    if (n < 2) {
      if (has(1) && to && from && N(to) && N(from) && of(N(to)) && of(N(from)) && of(N(to)) !== of(N(from))) say(0x0058083b);
      else if (!same) {
        if (has(1) && to && N(to)) say(0x0058092e);
        else if (has(0x400) && to && N(to)) say(0x0058098d);
      }
    }
    if (n < 2 && him && has(0x1000)) say(0x005809f0);
    if (n < 2) {
      const withMan = at => { say(at); x.bind(1, x.name(u32(man)), 0, S[n - 1]); };
      if (has(0x2000)) withMan(0x00580a55);
      else if (has(0x80000) && !same && to && N(to)) say(0x00580ac7);
      else if (has(0x4000)) withMan(0x00580b39);
      else if (has(0x8000)) say(0x00580b9d);
      else if (has(0x10000)) say(0x00580bec);
      else if (has(0x20000)) say(0x00580c3e);
      else if (him && has(0x800000)) { h('keen:none'); x.say(0x00bd2694); }
    }
    reasons(x, S, n);
    if (n !== 0) {
      if (him) x.bind(1, x.name(him));
      x.bind(1, x.name(from));
      if (to) {
        x.bind(2, x.name(to));
        const nation = N(to);
        if (nation) { x.bind(1, x.name(nation)); if (of(nation)) x.bind(1, x.name(of(nation)), NONE); }
      }
    }
    shutAll(x, S);
    return n;
  }, CDECL);

  // 00581430 (13 values; ret 0x34): why a man would come
  def(0x00581430, 13, 'none', (R, t, to, team, other, third, second, f, keen, league, out, fee, wage, how, mood) => {
    const x = scribe(R, u32(t), u32(out)), { m, c } = x, has = bit => (f & bit) !== 0;
    [to, team, other, third, second, league] = [to, team, other, third, second, league].map(u32);
    mood &= 0xff;
    const v = f32(m, u32(R.sp + 0x1c)), big = v > f64(m, 0x00bd76c8), N = () => ofNation(x, team), say = at => x.say(mooded(at, mood, [5, 4]));
    const kind = () => { const n = N(), l = n ? m.u32(u32(n + 0x88)) : 0; return l ? (c.X(l, 8) === 3 ? 3 : 1) : 0; };
    let at = 0;
    if (to !== 0) {
      const k = has(0x200) ? kind() : 0;
      if (big && k === 3) at = 0x00581430;
      else if (big && k === 1 && league) at = 0x005814df;
      else if (k === 3) at = 0x0058155e;
      else if (k === 1 && league) at = 0x005815c9;
      else if (has(0x1000) && second) at = 0x00581636;
      else if (has(0x8000)) at = 0x00581671;
      else if (has(0x10000)) at = 0x005816a3;
      else if (has(0x40)) at = 0x005816d9;
      else if (has(0x20000)) at = 0x0058170c;
      else if (has(0x40000)) at = 0x00581742;
      else if (has(0x180)) at = 0x0058196e;
      else if (has(0x800) && second) at = 0x00581778;
      else if (has(1) && N()) at = 0x005817c4;
      else if (other && has(0x400)) at = 0x00581802;
      else if (other && has(0x80000)) at = 0x0058183d;
      else if (has(0x2000)) at = 0x00581873;
      else if (has(0x4000)) at = 0x005818a6;
      else if (has(0x28)) at = 0x00581940;
      else if (has(2) && (i32(fee) > 100000 || i32(wage) > 100000) && (how & 0xff) === 1 && !has(4)) at = 0x005818d9;
    } else if (has(0x1000) && second) at = 0x0058199c;
    else if (has(0x800) && second) at = 0x005819ce;
    else if (has(0x10)) at = 0x005819fc;
    if (at) say(at); else h('come:none');
    const some = (k, r, form = 0) => { if (r !== 0) x.bind(k, x.name(r), form); };
    some(2, second);
    some(3, third);
    some(1, to);
    some(2, team);
    some(1, N(), NONE);
    some(1, league);
    some(1, other);
    x.money(1, u32(wage));
  });

  // 00775170 (a string, a form; ret 8): a match's competition, stage and group in words
  const NAMED = { short: [[0, 0x00c17258, 0x00c17270, 0x00c172a0], [0x00ae3a54, 0x00c172e4, 0x00c1730c, 0x00c17348]],
    long: [[0, 0x00ae5948, 0x00c17138, 0x00c17164], [0x00ae4cfc, 0x00c171a4, 0x00c171c8, 0x00c17208]] };
  def(0x00775170, 2, 'u8', (R, t, out, form) => {
    const x = scribe(R, u32(t), u32(out)), { c, m } = x, id = i32(x.d(8)), list = m.u32(0x00d54ee0), found = lit => WG.strstr(R, u32(form), lit) !== 0;
    let comp = 0;
    if (id !== -1) {
      if (id < i32(m.u32(u32(list + 0x14)))) comp = c.X(u32(list + 0xc), 0x24, id);
      else { const l2 = m.u32(list); if (id < i32(m.u32(u32(l2 + 8)))) comp = c.X(l2, 0x24, id); }
    }
    const stage = x.d(0xc), next = x.d(0x10);
    const only = stage !== 0 && next !== 0 && (c.X(stage, 8) === 0x49 || c.X(stage, 8) === 0x89);
    const l = only ? [next] : [stage, next, x.d(0x14)].filter(q => q !== 0);
    if (found(0x00d22b30) && l.length > 0) comp = 0;
    const short = found(0x00d22b38), lit = NAMED[short ? 'short' : 'long'][comp ? 1 : 0][l.length];
    h('named:' + (short ? 's' : 'l') + (comp ? 1 : 0) + l.length);
    if (lit) x.say(lit);
    if (comp) x.bind(1, x.name(comp), NONE);
    l.forEach((r, i) => x.bind(i + 1, x.name(r), NONE));
    const T = x.open(x.S(0)), last = l.length ? l[l.length - 1] : comp;
    const v = last ? c.X(u32(last + 0xc), 0, T, short ? 0x00ab657c : 0x00ab6844) & 0xff : 1;
    x.drop(T);
    return v;
  });
  const compOf = (x, o) => x.name(x.c.A(0x00775140, u32(x.t + o)));      // the competition of a match's name

  // ---- the words ----------------------------------------------------------------

  words(0x0058a350, (x, part) => {                               // what a man says to a contract (202)
    const { c, t } = x, A = x.open(x.S(0)), yes = x.b(0x34) !== 0, mood = x.b(0x3d);
    if (!part) x.say(yes ? 0x00be1084 : 0x00be105c);
    else {
      if (yes) {
        const T = { 2: [0x00be26f0, 0x00be2668, 0x00be25b0, 0x00be24f0, 0x00be2438, 0x00be23a0, 0x00be22f8, 0x00be2288],
          1: [0x00be21e0, 0x00be2168, 0x00be20a8, 0x00be1ff0, 0x00be1f18, 0x00be1e80, 0x00be1da0, 0x00be1d28],
          4: [0x00be1ca8, 0x00be1c48, 0x00be1be0, 0x00be1b78, 0x00be1b08, 0x00be1a90, 0x00be19f8, 0x00be19c0],
          5: [0x00be1940, 0x00be18e0, 0x00be1840, 0x00be17c0, 0x00be1700, 0x00be1678, 0x00be1600, 0x00be15a8],
          0: [0x00be1530, 0x00be14e0, 0x00be1458, 0x00be13f8, 0x00be1388, 0x00be1328, 0x00be1288, 0x00be1248] };
        const l = T[mood] || T[0], B = x.open(x.S(1)), C = x.open(x.S(2)), then = [5, 6, 8, 7, 9].indexOf(x.b(0x3c));
        const some = (c.A(0x00580de0, null, x.d(0x38), B, mood) & 0xff) !== 0;
        h('contract:' + mood + ':' + some + ':' + then);
        x.say(l[some ? 0 : 1]);
        x.str(1, B);
        x.say(l[then < 0 ? 7 : 2 + then], C);
        x.join(C);
        x.shut(C);
        x.shut(B);
      } else x.say(x.d(0x28) !== 0 ? 0x00be11e8 : 0x00be1198);
      const box = c.X(t, 0x34) & 0xff;
      if (box === 1) x.say(yes ? 0x00be1168 : 0x00be113c, A);
      else if (box === 7) x.say(0x00be1104, A);
      else if (box === 0xa || box === 3) x.say(0x00be10b0, A);
      if (x.filled(A)) x.join(A);
      x.must(1, 0x28);
      x.must(2, 0x24);
    }
    x.must(1, 0x20);
    x.drop(A);
  });

  // 0058a8d0 (210): a man and a team's offer
  const TALKS = { 2: [0x00be4b48, 0x00be4ac0, 0x00be49d0, 0x00be4910, 0x00be4878], 1: [0x00be47d0, 0x00be4740, 0x00be4680, 0x00be45b0, 0x00be44d8],
    4: [0x00be4438, 0x00be43a0, 0x00be42d8, 0x00be4240, 0x00be4180], 5: [0x00be40c8, 0x00be4000, 0x00be3f10, 0x00be3e18, 0x00be3d60],
    0: [0x00be18e0, 0x00be3cc8, 0x00be3be0, 0x00be3b40, 0x00be3a80] };
  words(0x0058a8d0, (x, part) => {
    const { c, m, t } = x, kind = x.b(0x38), how = x.b(0x39), team = x.d(0x34), to = x.d(0x30), open = kind !== 2 && x.d(0x48) === 0;
    const special = v => by(v, [[5, 0], [4, 1]], 2);
    if (!part) {
      const id = m.u32(u32(x.d(0x20) + 8));
      if (open) x.say(how === 3 ? 0x00be2850 : i32(id) % 3 === 0 ? 0x00be2824 : 0x00be27f8);
      else x.say(how === 3 ? 0x00be27c0 : (u32(team + 40 * id) !== 0 ? i32(m.u32(u32(team + 8))) : 0) % 3 === 0 ? 0x00be2794 : 0x00b12fb8);
      x.rec(1, 0x20);
      x.rec(1, 0x34);
      return;
    }
    const A = x.open(x.S(0)), B = x.open(x.S(1)), keen = f32(m, u32(t + 0x58)), mood = x.b(0x71);
    h('talks:' + (open ? 'open:' : 'done:') + kind + ':' + how);
    const terms = () => (c.A(0x00580de0, null, x.d(0x60), A, mood) & 0xff) !== 0;
    if (open && kind === 4) {
      const some = terms();
      x.say(to !== 0 ? (some ? 0x00be53f0 : 0x00be5350) : some ? 0x00be52b0 : 0x00be5230);
    } else if (open && kind === 3) {
      if (to === 0) x.say(0x00be14e0);
      else if (how === 3) x.say(keen < f32(m, 0x00be522c) ? 0x00be51b8 : 0x00be5148);
      else if (x.d(0x3c) !== x.d(0x40)) x.say(0x00be5040);
      else if (x.b(0x70) !== 0) {
        const i = [1, 2, 3, 4, 0xa].indexOf(x.b(0x70));
        h('talks:agent:' + mood + ':' + i);
        x.say(i < 0 ? 0x00be3a38 : (TALKS[mood] || TALKS[0])[i]);
      } else if ((c.A(0x00722530, null, x.b(0x78)) & 0xff) === 0) x.say(0x00be14e0);
      else {
        const some = keen < f32(m, 0x00be5038)
          ? (c.A(0x00580360, null, to, team, x.d(0x74), x.d(0x50), x.d(0x54), x.d(0x5c), x.d(0x58), x.d(0x6c), A, mood) & 0xff) !== 0 : terms();
        x.say(mooded(some ? 0x0058aa6c : 0x0058aab9, mood));
      }
    } else if (!open) {
      c.A(0x00581430, t, to, team, x.d(0x74), x.d(0x50), x.d(0x54), x.d(0x64), x.d(0x58), x.d(0x6c), A, x.d(0x40), x.d(0x3c), how, x.b(0x72));
      const big = keen > f64(m, 0x00bd76c8), why = x.filled(A), i = special(x.b(0x72));
      if (to !== 0) {
        if (how === 3) x.say(0x00be39d0);
        else if (how === 4) x.say(0x00be29c8);
        else if (team === to && c.A(0x00435220, 0x00d54ec8) === 8) {
          h('talks:own');
          c.A(KIND, x.out, why ? (big ? [0x00be3928, 0x00be3880, 0x00be37d0] : [0x00be3738, 0x00be3698, 0x00be3600])[i]
            : big ? [0x00be3568, 0x00be34d8, 0x00be3440][i] : 0x00be33c8, 0);
          if (why) x.str(1, A);
        } else {
          x.say((why ? (big ? [0x00be3338, 0x00be32a8, 0x00be3210] : [0x00be3188, 0x00be3100, 0x00be3080])
            : big ? [0x00be3000, 0x00be2f78, 0x00be2ef0] : [0x00be2e68, 0x00be2e00, 0x00be2d98])[i]);
          if (why) x.str(1, A);
        }
      } else {
        x.say((why ? (big ? [0x00be2d28, 0x00be2cb0, 0x00be2c38] : [0x00be2b68, 0x00be2bc8, 0x00be2b68])
          : big ? [0x00be2b18, 0x00be2ac0, 0x00be2a68] : [0x00be29c8, 0x00be2a10, 0x00be29c8])[i]);
        if (why) x.str(1, A);
      }
    }
    x.rec(1, 0x20);
    x.must(2, 0x54);
    x.must(3, 0x50);
    x.must(4, 0x44);
    x.must(1, 0x30);
    x.must(2, 0x34);
    const nation = ofNation(x, team);
    if (nation !== 0) x.bind(1, x.name(nation));
    x.must(1, 0x6c);
    x.money(1, x.d(0x3c));
    x.str(1, A);
    const n = x.s(0x68);                                         // the teams he said no to
    if (n === 1 || n === 2 || n > 2) x.say(n === 1 ? 0x00be2998 : n === 2 ? 0x00be2958 : n === 3 ? 0x00be2908 : 0x00be2890, B);
    x.num(1, n, B);
    for (let i = 0; i < n && i < 3; i++) x.bind(i + 3, x.name(x.at(0x24, i)), 0, B);
    x.join(B);
    x.drop(B);
    x.drop(A);
  });

  words(0x00552b60, (x, part, asker) => {                        // a contract signed, or not (300)
    const { c, m, t } = x, days = c.A(0x00975ee0, u32(t + 0x2c), u32(t + 0x5c)) | 0;
    const years = Math.trunc(days * f64(m, 0x00b13100) + f64(m, 0x00ab5ec8)) | 0;
    let sum = (Math.imul(Math.trunc(days / 7), i32(x.d(0x50))) + i32(x.d(0x54))) | 0;
    if (sum >= 3000000) sum = Math.trunc(sum / 1000000) * 1000000; else if (sum > 1000000) sum = Math.trunc(sum / 500000) * 500000;
    const mine = asker !== 0 && asker === x.d(0x4c), what = x.b(0x66), kind = x.b(0x68), club = x.d(0x4c), f = x.d(0x34);
    const stay = x.b(0x59) === 1 && x.b(0x6a) !== 0, size = x.s(0x69), more = x.b(0x6a) !== 0, long = x.b(0x65) !== 0;
    const three = (a, b, z) => (size === 0 ? a : size === 1 ? b : z);
    h('contract:' + (part ? 1 : 0) + ':' + what + ':' + kind);
    if (!part) {
      if (what === 2) x.say(kind === 2 ? 0x00b130d4 : kind === 1 ? 0x00b130ac : stay ? three(0x00b12fec, 0x00b13020, 0x00b13078) : mine ? 0x00b12f8c : 0x00b12fb8);
      else if (what === 3 || what === 4) {
        x.say(kind === 2 ? 0x00b12f64 : stay ? (long ? 0x00b12f28 : three(0x00b12e6c, 0x00b12ea8, 0x00b12f04)) : mine ? 0x00b12e0c : 0x00b12e38);
      } else return 0;
    } else {
      const T = x.S(5), over = sum > (size + 1) * 1000000;
      if (what === 2 && (kind === 1 || kind === 2)) x.say(kind === 2 ? 0x00b12da0 : 0x00b12d30);
      else if (what === 2) {
        const S = FIVE.map(i => x.open(x.S(i))), wants = (f & 0x100000) !== 0, loves = (f & 0xc) !== 0, id = i32(m.u32(u32(x.d(0x20) + 8)));
        let n = 0;
        x.open(T);
        if (!loves) { if (wants && x.s(0x67) < 0x18 && club !== 0) { x.say(0x00b12ce8, S[0]); x.rec(2, 0x4c, S[0]); n = 1; } }
        else {
          x.say(0x00b12cc8, S[0]);
          n = 1;
          if (wants && club !== 0) { x.say(0x00b12c98, S[1]); x.rec(2, 0x4c, S[1]); n = 2; }
        }
        if (n === 1) c.A(SHORT, T, S[0]);
        else if (n === 2) { x.say(0x00b12c64, T); x.str(1, S[0], T); x.str(2, S[1], T); }
        const signs = x.b(0x64) !== 0, pay = i32(x.d(0x50));
        let lit;
        if (n !== 0) {
          if (signs && wants && club !== 0) lit = over ? 0x00b12b70 : 0x00b12ab8;
          else if (signs) lit = !over ? 0x00b12880 : long ? 0x00b129d0 : 0x00b12900;
          else if (loves && n === 1) {
            if (size === 0) lit = more ? 0x00b12020 : 0x00b11fa0;
            else if (size === 1) lit = sum <= 1000000 ? (more ? 0x00b12110 : 0x00b120a0) : !more ? 0x00b121d0 : long ? 0x00b123a0 : 0x00b122a8;
            else if (!more) lit = id % 10 === 0 && pay >= 8000 ? 0x00b12530 : 0x00b124c0;
            else lit = long ? (years === 1 ? 0x00b127a8 : 0x00b126b0) : years === 1 ? 0x00b12640 : 0x00b125b8;
          } else lit = long && pay >= 5000 ? 0x00b11f08 : 0x00b11ea0;
        } else if (signs && more) lit = 0x00b11e20;
        else if (more) lit = x.s(0x67) < 0x11 ? 0x00b11dd8 : !over ? 0x00b11c08 : size < id % 3 ? 0x00b11c80 : 0x00b11d28;
        else lit = !over ? 0x00b11a58 : size < id % 3 ? 0x00b11ac0 : 0x00b11b68;
        h('contract:lit:' + lit.toString(16));
        x.say(lit);
        x.str(1, T);
        x.shut(T);
        shutAll(x, S);
      } else if (what === 3) {
        x.open(T);
        if (kind === 2) x.say(0x00b11a10);
        else {
          const v = f64(m, u32(t + 0x40)), mood = x.b(0x6c);
          let some;
          if (v < f64(m, 0x00b11a08)) { const q = new DataView(new ArrayBuffer(4)); q.setFloat32(0, v); some = c.A(0x00580360, null, 0, 0, 0, 0, 0, f, q.getUint32(0), 0, T, mood); }
          else some = c.A(0x00580de0, null, x.d(0x38), T, mood);
          some = (some & 0xff) !== 0;
          const who = x.b(0x58), left = x.b(0x6d) === 4;
          if (!mine && who === 1) x.say(some ? three(0x00b11850, 0x00b11658, 0x00b118f0) : left ? 0x00b11758 : 0x00b116e8);
          else if (!mine && who === 2) x.say(some ? three(0x00b11568, 0x00b11658, 0x00b118f0) : left ? 0x00b11758 : 0x00b11500);
          else x.say(some ? 0x00b11490 : 0x00b11448);
          x.str(1, T);
          if (x.w(0x74) !== 0) x.bind(1, t + 0x70, NONE);
        }
        x.shut(T);
      } else if (what === 4) x.say(by(x.b(0x6d), [[1, 0x00b11378], [3, 0x00b112b0], [5, 0x00b11218]], 0x00b111a0));
      x.money(1, sum);
      x.bind(1, t + 0x2c, NONE);
      const box = c.X(t, 0x34) & 0xff;
      if (box === 1 || box === 2) { x.open(T); x.say(box === 1 ? 0x00b11174 : 0x00b1113c, T); x.join(T); x.shut(T); }
    }
    x.rec(1, 0x20);
    x.rec(1, 0x24);
    x.num(1, years);
  });

  words(0x0054fe80, (x, part) => {                               // a team up, or a cup won (5)
    const { R, c, m, t } = x;
    if (!part) {
      x.tell(PICK.promotedHead(x));
      x.rec(1, 0x20);
      x.bind(1, t + 0x40);
      x.bind(1, compOf(x, 0x40));
      return;
    }
    const L = u32(x.E - 0x20), D = u32(x.E - 0x34), V = u32(x.E - 0x2c);   // the original's places: V's rest is copied as it lies
    c.esp = u32(x.E - 0x40);
    S08.HELP.save(R, u32(x.E - 0x6c), 'edi');                        // pushed at 0097d973, in the sentence's own call
    x.tell(PICK.promoted(x));
    c.A(0x00986410, L);
    m.w32(D, 0x00ab53bc);
    m.w16(u32(D + 4), x.w(0x10) & 0xffff);
    m.w16(u32(D + 6), x.w(0x12) & 0xffff);
    c.A(0x00983dd0, V, c.A(0x0048e880, null, D, x.d(0x20), NONE));
    c.A(0x00986090, L, 0x636c6b65, V);
    c.A(0x00982fd0, V);
    x.rec(1, 0x20);
    x.rec(2, 0x24);
    x.bind(1, compOf(x, 0x40));
    const marks = (c.A(0x00985730, L) & 0xffff) !== 0 ? L : TXT.PLAIN, num = (k, v, l) => c.A(0x00979560, x.out, k, u32(v), l);
    num(1, x.s(0x58), marks);
    num(2, x.s(0x59), marks);
    num(3, x.s(0x61), TXT.PLAIN);
    if (x.b(0x62) !== 0) x.bind(1, t + 0x28);
    x.bind(2, t + 0x40);
    x.must(1, 0x5c, x.out, NONE);
    c.A(0x00986400, L);
  });

  words(0x00561b50, (x, part) => {                               // the result of a match (412)
    const { c, t } = x, told = x.b(0x8c) !== 0, F = [0x2c, 0x2d, 0x98, 0x99];
    x.set(FULL);
    if (!part) {
      if (!told) {
        x.say(by(x.b(0x96), [[8, 0x00b32bdc], [7, 0x00b32bb4], [6, 0x00b32b8c], [5, 0x00b32b68]], x.b(0x2e) !== 0 ? 0x00b32b08 : 0x00b32b38));
        x.rec(1, 0x24);
        x.rec(2, 0x28);
        x.must(1, 0x90);
        x.bind(1, t + 0x74);
      } else x.tell(PICK.resultHead(x));
      x.must(1, 0x24);
      x.must(2, 0x28);
      F.forEach((o, i) => x.num(i + 1, x.s(o)));
      x.must(1, 0x38, x.out, NONE);
      x.bind(1, t + 0x3c, NONE);
      x.bind(1, compOf(x, 0x3c));
      x.bind(1, t + 0x74);
      return;
    }
    const [A, B, C, D, E, G, H, I] = [0, 1, 2, 3, 4, 5, 6, 7].map(x.S);
    x.open(A);
    x.open(B);
    c.A(0x00621390, null, x.b(0x32), 0, 0, x.d(0x34), A);
    x.open(C);
    if (told) {
      x.say(x.b(0x2e) !== 0 ? 0x00b467e8 : 0x00b46838, C);
      x.rec(1, 0x24, C);
      x.rec(2, 0x28, C);
      x.bind(1, t + 0x74, 0, C);
      x.bind(1, t + 0x3c, 0, C);
      if (x.b(0x2f) === 8) {
        const home = x.s(0x98) > x.s(0x99);
        x.open(D);
        x.say(home ? 0x00b467a4 : 0x00b46764, D);
        x.rec(1, home ? 0x24 : 0x28, D);
        x.num(1, x.s(0x98), D);
        x.num(2, x.s(0x99), D);
        x.join(D, C);
        x.shut(D);
      }
    }
    x.say(x.b(0x54) !== 0 ? 0x00b4675c : 0x00b46750, B);
    if (told) {
      x.tell(PICK.result(x));
      x.must(1, 0x24);
      x.must(2, 0x28);
      x.bind(1, t + 0x74);
      F.forEach((o, i) => x.num(i + 1, x.s(o)));
      x.str(1, A);
      x.str(2, C);
      x.must(1, 0x38, x.out, NONE);
      x.bind(1, t + 0x3c, NONE);
      x.bind(1, compOf(x, 0x3c));
      x.str(3, B);
      x.must(1, 0x70);
    } else if (x.d(0x90) !== 0) {
      x.set(FULL);
      x.open(E);
      x.tell(PICK.resultMan(x), E);
      x.rec(1, 0x90, E);
      x.rec(1, 0x24, E);
      x.rec(2, 0x28, E);
      x.bind(1, t + 0x74, 0, E);
      x.add(0x00b33130, E);
      if (x.b(0x96) !== 0) {                                     // (what is said of him goes nowhere)
        for (const s of [D, G, H, I]) x.open(s);
        x.tell(PICK.resultWhy(x) || 0, D);
        x.num(3, x.b(0x61), D);
        x.rec(1, 0x90, D);
        x.join(E);
        x.add(0x00ae2d84);
        for (const s of [I, H, G, D]) x.shut(s);
      } else x.join(E);
      x.shut(E);
    }
    for (const s of [C, B, A]) x.shut(s);
  });

  words(0x00567a60, (x, part) => {                               // after a match (408)
    const { c, m, t } = x, A = x.open(x.S(0)), B = x.open(x.S(1));
    if (part) {
      c.A(0x00621390, null, x.b(0x6c), 0, x.d(0x30), x.d(0x70), B);
      x.tell(PICK.after(x));
      if (x.d(0xa4) !== 0) {
        const C = x.S(2), D = x.S(3), flags = x.S(8);
        c.A(FROM, C, NEW_PARAGRAPH);
        c.A(FROM, D, FULL);
        m.w32(flags, x.d(0xa4));
        c.A(0x006275b0, null, flags, D);
        x.join(C);
        x.join(D);
        x.shut(D);
        x.shut(C);
      }
    } else x.tell(PICK.afterHead(x));
    for (const [k, o] of [[1, 0x24], [1, 0x28], [2, 0x2c], [2, 0x30], [3, 0x34], [4, 0x38], [5, 0x3c], [6, 0x40], [3, 0x48], [4, 0x4c], [1, 0x58], [2, 0x5c], [1, 0x90]]) x.must(k, o);
    if (!part) x.must(1, 0x9c);
    for (const [k, o] of [[7, 0x94], [2, 0x9c], [8, 0xa0], [1, 0x50], [2, 0x54]]) x.must(k, o);
    x.bind(1, t + 0x60, NONE);
    x.money(1, x.d(0x68));
    x.str(1, B);
    x.bind(1, t + 0x78, NONE);
    x.num(1, x.s(0x98));
    if (part) { x.money(2, x.d(0xb4)); x.money(3, x.d(0xb8)); x.money(4, x.d(0xb0)); }
    x.must(9, 0xac);
    if (part) x.bind(9, t + 0xc0, NONE);
    x.drop(B);
    x.drop(A);
  });

  words(0x00570ce0, (x, part) => {                               // before a match (409)
    const { c, t } = x, A = x.open(x.S(0)), B = x.open(x.S(1));
    if (part) { c.A(0x00621390, null, x.b(0x42), 0, 0, x.d(0x44), B); x.tell(PICK.before(x)); } else x.tell(PICK.beforeHead(x));
    for (const [k, o] of [[1, 0x24], [1, 0x2c], [2, 0x28], [1, 0x30], [3, 0x34], [2, 0x38], [1, 0x3c]]) x.must(k, o);
    if (part) x.str(1, B);
    x.bind(1, t + 0x48, NONE);
    if (!part) x.must(1, 0x60);
    else {
      x.bind(1, t + 0x130, NONE);
      x.must(2, 0x50);
      x.must(1, 0x60);
      x.num(1, x.s(0x148));
      const C = x.open(x.S(2)), D = x.open(x.S(3)), E = x.S(4), out = x.s(0x6c);
      c.A(0x007233a0, null, u32(t + 0x64), C);
      if (out !== 0) {                                           // who is out
        x.say(out > 3 ? 0x00b7dc18 : out === 1 ? 0x00b7dbc8 : 0x00b7db78, D);
        x.str(1, C, D);
        x.num(1, out, D);
        x.join(D);
      }
      if ((c.X(t, 0x34) & 0xff) === 1 && (x.b(0x70) !== 0 || x.b(0x71) !== 0)) {
        x.open(E);
        if (x.b(0x70) !== 0) c.A(0x00763f30, null, x.d(0x58), x.d(0x5c), x.b(0x128), E);
        else c.A(0x00635a80, null, x.s(0x128) & 0xffff, E, x.d(0x58), x.d(0x5c), x.d(0x2c));
        if (x.filled(E)) { x.add(NEW_PARAGRAPH); x.join(E); }
        x.shut(E);
      }
      x.shut(D);
      x.shut(C);
    }
    x.drop(B);
    x.drop(A);
  });

  words(0x00575150, (x, part) => {                               // who is in form, or out of it (416)
    const { c, m, t } = x, [A, B, L, M, N] = [0, 1, 2, 3, 4].map(x.S), one = x.b(0x34) === 1;
    x.open(A);
    x.open(B);
    x.set(FULL);
    if (!part) {
      x.say(one ? 0x00b918c8 : 0x00b9188c);
      x.num(1, x.s(0x34));
      x.shut(B);
      x.shut(A);
      return;
    }
    const special = () => { const p = m.u32(0x00d54f6c); return p !== 0 && c.X(p, 8) === 8; };
    // the names of a list, one after the other, put into a string
    const names = (list, n, into, s, lits) => {
      for (let j = 0; j < n; j++) {
        x.open(s);
        x.say(j === 0 ? (n === 1 ? lits[0] : 0x00adb7c4) : j === n - 1 ? lits[1] : 0x00b919b8, s);
        x.bind(1, x.name(c.X(list, 0x24, j)), 0, s);
        x.join(s, into);
        x.drop(s);
      }
    };
    const n = x.s(0x30);
    for (let i = 0; i < n; i++) {
      x.open(L);
      const e = c.X(u32(t + 0x28), 0x24, i), E = o => m.u32(u32(e + o)), men = i8(m.u8(u32(e + 0x10)));
      if (n <= 1) {
        const others = i8(m.u8(u32(e + 0x1c))), from = E(4) !== 0;
        h('form:one:' + others);
        if (others >= 1) x.say([0x00ae2ac4, 0x00b914f4, 0x00b914bc, 0x00b92110][Math.min(others, 4) - 1], L);
        for (let j = 0; j < Math.min(others, 4); j++) x.bind(j + 1, x.name(c.X(u32(e + 0x14), 0x24, j)), 0, L);
        c.A(0x007233a0, null, u32(e + 8), B);
        const l = x.d(0x20) !== 0 ? [0x00b92070, 0x00b91fe0, 0x00b91f68, 0x00b91f00, 0x00b91e88, 0x00b91e20] : [0x00b91d78, 0x00b91ce8, 0x00b91c68, 0x00b91c00, 0x00b91b80, 0x00b91b18];
        x.say(l[(men > 3 ? 0 : men === 1 ? 2 : 4) + (from ? 0 : 1)], A);
        x.str(1, B, A);
        x.bind(1, x.name(E(0)), 0, A);
        if (from) x.bind(1, x.name(E(4)), 0, A);
        x.must(1, 0x20, A);
        x.num(1, men, A);
        x.str(2, L, A);
        x.join(A);
        x.add(LINE);
      } else {
        x.open(M);
        if (i === 0) {
          h('form:some');
          if (x.d(0x20) !== 0 && special()) { h('form:own'); c.A(KIND, x.out, one ? 0x00b91ad0 : 0x00b91a80, 0); x.rec(1, 0x20); }
          else x.say(one ? 0x00b91a38 : 0x00b919e8);
          x.num(1, x.s(0x34));
        }
        x.say(0x00b919dc, M);
        x.bind(1, x.name(E(0)), 0, M);
        names(u32(e + 8), men, M, N, [0x00ac9ca0, 0x00b919c8]);
        x.join(M);
        x.drop(M);
      }
      x.drop(L);
    }
    if ((c.X(t, 0x34) & 0xff) === 1) {
      const also = (list, k, lits, line) => {
        x.open(N);
        names(list, k, N, L, [0x00adb7c4, 0x00b919a4]);
        if (line) x.add(LINE);
        x.join(N);
        x.open(M);
        x.say(lits[k === 1 ? 0 : 1], M);
        x.join(M);
        x.drop(M);
        x.drop(N);
      };
      if (x.b(0x40) !== 0) { h('form:up'); also(u32(t + 0x38), x.s(0x40), [0x00b91978, 0x00b9194c], true); }
      if (x.b(0x4c) !== 0) { h('form:down'); also(u32(t + 0x44), x.s(0x4c), [0x00b91924, 0x00b918f0], x.b(0x40) === 0); }
    }
    x.drop(B);
    x.drop(A);
  });

  words(0x0057ae10, (x, part) => {                               // a match played (419)
    const { c, t } = x;
    if (!part) {
      x.tell(PICK.matchHead(x));
      x.must(1, 0x24);
      x.must(2, 0x28);
      x.bind(1, t + 0x5c);
      x.must(1, 0x40, x.out, NONE);
      x.bind(1, t + 0x44, NONE);
      x.num(1, x.d(0x34));
      x.must(1, 0x84);
      return;
    }
    const A = x.open(x.S(0));
    c.A(0x00621390, null, x.b(0x74), 0, 0, x.d(0x3c), A);
    const B = x.open(x.S(1)), C = x.open(x.S(2));
    x.tell(PICK.matchFirst(x), C);
    x.must(1, 0x24, C);
    x.must(2, 0x28, C);
    x.bind(1, t + 0x5c, 0, C);
    x.str(1, A, C);
    x.must(1, 0x40, C, NONE);
    x.bind(1, t + 0x44, NONE, C);
    x.num(1, x.d(0x34), C);
    x.must(2, 0x88, C);
    x.tell(PICK.matchThen(x), B);
    x.must(1, 0x24, B);
    x.must(2, 0x28, B);
    x.str(1, A, B);
    x.must(1, 0x40, B, NONE);
    x.must(1, 0x84, B, NONE);
    if (x.d(0x34) === 0) x.set(FULL, B);
    x.say(0x00b95d4c);
    x.str(1, C);
    x.str(2, B);
    for (const s of [C, B, A]) x.shut(s);
  });

  words(0x005479d0, (x, part) => {                               // the goals of a month (1402)
    if (x.d(0x20) === 0) return 0;                                      // untested
    if (!part) { x.set(0x00afdf78); x.bind(1, x.name(x.d(0x20))); return 1; }
    x.say(0x00afdec8);
    [0x24, 0x78, 0xcc].forEach((o, i) => x.bind(i + 1, x.t + o, NONE));
    return 1;
  });
  // 0074aef0 (the account of a goal, a string, a form; ret 8): one line of it:
  // by two bytes of it (its kind, its place), else by its distance, else by
  // its number
  const GOAL = {
    3: [0x00c10960, 0x00c10830, 0x00c10708, 0x00c105d0, 0x00c104d0],
    2: [0x00c10398, 0x00c10250, 0x00c10100, 0x00c0ffc0, 0x00c0fe80],
    4: [0x00c0fd08, 0x00c0fba0, 0x00c0fa38, 0x00c0f8c0, 0x00c0f798],
    0: [0x00c0f660, 0x00c0f530, 0x00c0f408, 0x00c0f2e0, 0x00c0f1c8],
  };
  def(0x0074aef0, 2, 'u8', (R, t, out) => {
    const x = scribe(R, u32(t), u32(out));
    if (x.b(0x2d) !== 0) {
      const k = x.b(0x2f);
      h('goal:' + x.b(0x2e) + ':' + k);
      x.say((GOAL[x.b(0x2e)] || GOAL[0])[k >= 1 && k <= 4 ? k - 1 : 4]);
    } else if (x.b(0x2c) !== 0) {
      const far = x.d(0x28) | 0;
      h('goal:far');
      x.say(far >= 0x2904 ? 0x00c0f0a8 : far >= 0x1b58 ? 0x00c0efa0 : 0x00c0ee90);
    } else {
      const k = (x.d(0x1c) | 0) % 7;
      h('goal:any');
      x.say(k >= 0 && k <= 5 ? pick(0x0074b150, k) : 0x00c0e5f8);
    }
    x.bind(1, x.t + 0x14, NONE);
    x.rec(1, 0xc);
    x.rec(2, 0x10);
    x.rec(1, 8);
    x.bind(1, x.t + 0x30);
    x.bind(1, x.t + 0x4c, NONE);
    return 0;
  });
  words(0x0055a7b0, (x, part) => {                               // a manager gone (901)
    const { c, m, t } = x, days = x.w(0x64), A = x.S(0), team = x.d(0x60);
    if (x.d(0x58) === 0) return 0;                               // untested
    const long = days >= 0x1e || (days >= 0xe ? x.b(0xbd) || x.b(0x73) || x.b(0x72) : x.b(0x73)) || (days >= 7 && x.d(0xa0) !== 0) ? 1 : 0;
    const special = () => { const p = m.u32(0x00d54f6c); return m.u8(u32(team + 0x2d)) === 0 && p !== 0 && c.X(p, 8) === 8; };
    const both = () => { x.must(2, 0x78); x.must(1, 0x80); x.must(2, 0x7c); };
    const time = () => { x.open(A); c.A(0x00975c70, null, u32(days), A); };
    if (!part) {
      x.tell(PICK.goneHead(x, long));
      if (special()) x.set(0x00b23f14);
      time();
      x.must(1, 0x58);
      both();
      x.must(1, 0x84);
      x.bind(1, t + 0x88, NONE);
      x.str(1, A);
      x.shut(A);
      return;
    }
    time();
    if (m.u8(u32(team + 0x2d)) === 0xc) {
      h('gone:nation');
      const lit = by(c.X(team, 8), [[0x4e, 0x00b23ea8], [0x4f, 0x00b23e38], [0x50, 0x00b23dc8], [0x51, 0x00b23d50], [0x52, 0x00b23cf0]], 0);
      if (lit) x.say(lit);
      x.must(1, 0x58);
      x.str(1, A);
      both();
      x.must(1, 0x84);
      x.bind(1, t + 0x88, NONE);
      x.shut(A);
      return;
    }
    x.tell(PICK.goneWords(x, long));
    if (special()) x.say(0x00b19090);
    const B = x.S(1), C = x.S(2);
    c.A(COPY, B, u32(team + 0x20));
    if (!x.filled(B)) c.A(KIND, B, 0x00b19048, 0);
    x.must(1, 0x58);
    x.str(1, A);
    x.str(2, B);
    x.bind(1, t + 0x68, NONE);
    x.must(1, 0x5c);
    both();
    x.must(1, 0x84, x.out, NONE);
    x.bind(1, t + 0x88, NONE);
    x.must(1, 0xb8);
    x.must(3, 0xa0);
    x.bind(1, t + 0xa8, NONE);
    x.num(1, x.s(0xbf));
    x.must(2, 0xb4, x.out, NONE);
    if ((c.X(t, 0x34) & 0xff) === 1) {
      const lit = by(x.b(0xc0), [[1, 0x00b18fe8], [2, 0x00b18f88], [4, 0x00b18f20]], 0);
      x.open(C);
      if (lit) x.say(lit, C);
      x.join(C);
      x.shut(C);
    }
    c.A(END, B);
    x.shut(A);
  });

  const api = { PORTS: P, SPEC, HIT: TXT.HIT, said };
  if (node) module.exports = api;
  else root.CMGameDayTx2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
